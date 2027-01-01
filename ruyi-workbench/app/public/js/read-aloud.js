'use strict';
// 3.3 · 朗读回答（155 号文 §4.2「听回答」）。回答的操作条上一枚按钮：点一下念，再点一下停。
//
// 边界：
//   ① 只用这台电脑自己的声音。SpeechSynthesisVoice.localService 不是 true 的一律不用（Edge 的「Natural」在线声音会把文字
//      发给服务器）。所以什么都不离开电脑，也什么都不存；隐私保护开着时一样能用。没有本地声音就说清楚，不换别的路。
//   ② 只念看得见的：从画好的那一行里取字，不读 msg.content。思考、工具卡、折叠着的内容、按钮、划掉的字都不念；
//      本机文件的链接也是按钮，但它是正文的一部分，要念文件名。
//      代码块和图表只说一句「这里有一段代码」，长表格只念表头、说有几行。
//   ③ 停得快：再点一下立刻停；这条回答不在屏上了（换线程、切视角、被删掉）最多等一个 WATCH_MS；点麦克风也停，免得录进去。
//   ④ 重画不打断：同一条消息的行被重画（切语言、接着说话）时按 messageDomKey 认回来，新按钮直接是「停止」。
// 上半是纯函数（unit/read-aloud.test.js），下半碰 DOM 和声音（read-aloud.browser.e2e.js）。
import { t } from './i18n.js';
import { firstSentences } from './talk-words.js';
import { el, toast } from './util.js';

export const READ_ALOUD_WATCH_MS = 150;
const PREFS_KEY = 'wcw.readAloud';
const CHUNK_MAX = 160;            // 一次交给系统的字数：太长时停和换句都慢
const TABLE_MAX_ROWS = 8;
const VOICES_WAIT_MS = 1500;      // 第一次问声音清单常常是空的，浏览器随后才给
const START_WAIT_MS = 8000;       // 交出去这么久还没出声，就说念不了
const CHAR_WAIT_MS = 600;         // 出了声以后，每个字最多等这么久（正常约 220）：声音服务卡住时不会永远停在「停止朗读」
const SETTINGS_ID = 'readAloudSettings';
export const READ_ALOUD_RATES = Object.freeze([0.8, 1, 1.2, 1.5, 1.8]);

/* ═══════════════ 纯函数 ═══════════════ */

// 一段字该用哪种语言的声音念。有几个假名不等于日语（「参考《君の名は》」仍是中文）；谚文同理。
export function spokenLanguage(text) {
  const s = String(text || ''), count = pattern => (s.match(pattern) || []).length;
  const han = count(/[\u3400-\u9fff]/g), kana = count(/[\u3041-\u3096\u30a1-\u30fa]/g), hangul = count(/[\uac00-\ud7af]/g);
  if (kana && kana >= 0.3 * (han + kana)) return 'ja';
  if (hangul && hangul >= 0.3 * (han + hangul)) return 'ko';
  if (han) return 'zh';
  return /[a-z]/i.test(s) ? 'en' : '';
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WORDS = {
  zh: { link: '链接', id: '一串编号', drive: '盘', minus: '负', to: '到', about: '约', yes: '打勾', no: '打叉', up: '上升', down: '下降', stars: '颗星', note: '注意', red: '红灯', green: '绿灯', amber: '黄灯', '≥': '大于等于', '≤': '小于等于', '≠': '不等于', '≈': '约等于', '±': '正负', '×': '乘', '÷': '除以', '<': '小于', '>': '大于', '&': '和' },
  en: { link: 'link', id: 'an identifier', drive: ' drive', minus: 'minus ', to: ' to ', about: 'about ', yes: 'check', no: 'cross', up: 'up ', down: 'down ', stars: 'stars', note: 'note: ', red: 'red', green: 'green', amber: 'amber', '≥': ' at least ', '≤': ' at most ', '≠': ' is not ', '≈': ' about ', '±': ' plus or minus ', '×': ' times ', '÷': ' divided by ', '<': ' less than ', '>': ' greater than ', '&': ' and ' },
};
// 记号自己占一格（表格里、句子末尾）才念；挂在标题前面做装饰的不念。箭头还可以紧挨着数字。
const ALONE = mark => `(?<=^|[\\s，,、：:])${mark}(?=$|\\s*(?:$|[，,、。；;]))`;
const BESIDE = mark => `${mark}\\s?(?=[\\d$€£¥])|(?<=[\\d%％元])\\s?${mark}|${ALONE(mark)}`;
const MARKS = [['[❌✗✘🚫⛔]', 'no'], [ALONE('×'), 'no'], [ALONE('√'), 'yes'], [BESIDE('[⬆↑🔺▲]'), 'up'], [BESIDE('[⬇↓🔻▼]'), 'down'], ['⚠', 'note'], ['🔴', 'red'], ['🟢', 'green'], ['🟡', 'amber']]
  .map(([source, word]) => [new RegExp(source, 'gmu'), word]);
// 币种的写法 → 中文念在数字后面。单个 $ ¥ 前面有字母的（A$、R$）不认，原样交给声音。
const MONEY = [['HK\\$', '港元'], ['US\\$', '美元'], ['NT\\$', '新台币'], ['(?<![A-Za-z])\\$', '美元'], ['€', '欧元'], ['£', '英镑'], ['(?<![A-Za-z])¥', '元']];
const NUMBER = '\\d+(?:\\.\\d+)?', MANY = '(?:\\s?[多余]?(?:[万亿百]|千(?![克米瓦]))+[多余]?|[多余]|[KMBkmb](?![A-Za-z]))?';
const RANGE = '(?:-|\\s?[–—~～]\\s?)', NOT_MONEY = '(?![\\d.])(?!\\s?[%％‰年月日天折号])';
const many = unit => ({ K: '千', M: '百万', B: '十亿' })[String(unit).toUpperCase()] || String(unit || '').trim();
// 短横多半是连接、范围或破折号（张三 - 3 件、方案-1、第3-5行、A-17）。只有紧贴着数、前面又不像名字的才是负号；
// 汉字后面的要更确定：前面是「为、到……」，或者后面是百分数、金额、温度。
const MINUS = /(?<![\dA-Za-z)）\]】%℃\p{Script=Han}\-−])-(?=[\d$€£¥])|(?<=[为是到至从约达在的])-(?=[\d$€£¥])|(?<=(?![日月年号页章元万亿千百])\p{Script=Han})-(?=\d+(?:\.\d+)?\s?(?:[%％‰℃°]|[万亿]?元|[万亿]|个?百分点))|−(?=\s?[\d$€£¥])/gu;
const TILDE_TO = /(?<=\d\s?[\p{Script=Han}%％‰℃]{0,2})\s?[~～]\s?(?=[-−$€£¥]?\d)|(?<=(?:周|星期|礼拜)[一二三四五六日天])\s?[~～]\s?(?=(?:周|星期|礼拜)?[一二三四五六日天])|(?<=(?<![A-Za-z])[A-Za-z])[~～](?=[A-Za-z](?![A-Za-z]))/gu;
const MEASURE = '(?:个?(?:天|日|周|月|年|小时|分钟|秒|季度)|[人个元万亿%‰℃页次岁倍米台件条行份家名度]|公里|days?|weeks?|months?|years?|hours?|minutes?|people|percent)';

// 屏上的写法 → 念得顺的写法。只动声音会念错、念丢或念成一串符号的那几种，别的原样交给系统的声音。
export function spokenText(text, language = 'zh') {
  const w = WORDS[language === 'zh' ? 'zh' : 'en'], zh = w === WORDS.zh;
  let s = String(text || '').replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/[\ufe0f\u200d\u20e3\u{1f3fb}-\u{1f3ff}]/gu, '').replace(/￥/g, '¥')
    .replace(/\b(?:https?|ftp|file):\/\/(?:[!#-;=?-~]*[\w/~=&%#+-])?/gi, w.link)                 // 网址只有英文字符，紧跟着的中文是正文
    .replace(/\b([A-Za-z]):\\((?:[^\\/:*?"<>|\s，。；、：（）()]+\\)*)([^\\/:*?"<>|\s，。；、：（）()]*)/g,
      (_all, drive, folders, last) => last || folders.split('\\').filter(Boolean).at(-1) || drive.toUpperCase() + (zh ? ' ' : '') + w.drive)     // 完整路径只念最后一段
    .replace(/(?<![A-Za-z0-9)])<\/?([a-z][a-z0-9-]*)(?:\s+[a-z-]+(?:=(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*\s*\/?>/gi, ' $1 ')      // <div> 只念 div
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, w.id)
    .replace(/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{16,}\b/gi, w.id)
    .replace(/<=/g, '≤').replace(/>=/g, '≥').replace(/!=/g, '≠')
    .replace(/(?<![\d-])(\d{4})-(\d{1,2})-(\d{1,2})(?![\d-])/g, (all, y, m, d) => (+m < 1 || +m > 12 || +d < 1 || +d > 31 ? all
      : zh ? `${y}年${+m}月${+d}日` : `${MONTHS[+m - 1]} ${+d}, ${y}`))
    .replace(/(?<![\w-])((?:19|20)\d{2})-(0[1-9]|1[0-2])(?![\w-])/g, (_all, y, m) => (zh ? `${y}年${+m}月` : `${MONTHS[+m - 1]} ${y}`))
    .replace(/(?<![\d.,])\d{1,3}(?:,\d{3})+(?![\d,])/g, n => n.replace(/,/g, ''));                  // 1,234.50 → 1234.50
  // 两个金额中间的短横是范围，除非它在算式里：等号后面又是一个数，而且算得出这个数、式子里还有加号乘号，或者前面的比后面的大
  // （范围不会倒着写）。「¥100-¥200 = 10积分」算不出来，还是范围。
  const TERM = '(?:US|HK|NT)?[$€£¥]?\\s?\\d[\\d.,]{0,20}\\s?(?:[KMBkmb](?![A-Za-z])|[百千万亿]+)?元?', TIMES = { k: 1e3, m: 1e6, b: 1e9, 百: 1e2, 千: 1e3, 万: 1e4, 亿: 1e8 };
  const worth = term => [...term.replace(/^.*\d/, '').toLowerCase()].reduce((n, c) => n * (TIMES[c] || 1), parseFloat(term.replace(/[^\d.]/g, '')));
  s = s.replace(new RegExp(`(?<![\\w.,])(${TERM}(?:\\s?[-–—−+＋×xX*÷/]\\s?${TERM}){1,12})(?=\\s?[=＝≈][\\s*]*(?:大?约|about|≈)?\\s?(\\([$€£¥\\d.,]+\\)|[-−]?[$€£¥]?[-−]?${TERM})(?![\\d.,]*\\s?[%％]))`, 'g'), (all, left, right, at, whole) => {
    const parts = left.split(/\s?[-–—−]\s?/);
    if (parts.length < 2 || !/[$€£¥]/.test(left)) return all;
    const before = whole.slice(Math.max(0, at - 2), at), mixed = /[−+＋×xX*÷/]/.test(left) || /[+＋×xX*÷/]\s?$/.test(before);
    const total = parts.slice(1).reduce((n, part) => n - worth(part), worth(parts[0]) * (/[-−]$/.test(before) ? -1 : 1)), told = (/[-−(]/.test(right) ? -1 : 1) * worth(right);
    return mixed || Math.abs(total - told) <= .01 * Math.abs(told) || (parts.length === 2 && worth(parts[0]) > worth(parts[1])) ? parts.join(zh ? ' 减 ' : ' minus ') : all;
  });
  if (zh) for (const [sign, unit] of MONEY) {
    s = s.replace(new RegExp(`${sign}\\s?(${NUMBER})(${MANY})${RANGE}(?:${sign})?\\s?(${NUMBER})(${MANY})${NOT_MONEY}(?:\\s?(?:${unit}|元))?`, 'g'),
      (_all, a, au, b, bu) => a + many(au) + w.to + b + many(bu) + unit)
      .replace(new RegExp(`${sign}\\s?([-−])?\\s?(${NUMBER})(${MANY})(?:\\s?(?:${unit}|元))?`, 'g'),
        (_all, minus, n, u) => (minus ? w.minus : '') + n + many(u) + unit);
  }
  // 打头的 ✅ 后面自己有话，不用念；别处的念「打勾」。❌ 永远念出来。几颗星念个数。
  s = s.replace(/^(\s*(?:\d+[、.)]\s*)?)[✅✓✔☑]\s*(?=[\p{L}\p{N}])/gmu, '$1').replace(/[✅✓✔☑]/gu, ` ${w.yes} `)
    .replace(/([⭐★🌟]+)☆*/gu, (all, full) => ([...all].length > 1 ? ` ${[...full].length} ${w.stars} ` : ' '));
  for (const [mark, word] of MARKS) s = s.replace(mark, ` ${w[word]} `);
  s = s.replace(TILDE_TO, w.to).replace(/(?<=约|大概|左右|about )\s?[~～]\s?(?=\d)/g, '').replace(/(?<![\p{L}\p{N}~～])[~～]\s?(?=\d)/gu, w.about).replace(/(?<=\p{L})[~～]+/gu, zh ? '，' : ', ')
    .replace(/(?<=\d\s?[\p{Script=Han}%％‰℃]{0,2})\s?(?:->|=>|[→⇒➜])\s?(?=[-−$€£¥]?\d)/gu, w.to)
    .replace(new RegExp(`(?<![\\w.-])(${NUMBER})-(${NUMBER})(?=\\s?${MEASURE})`, 'g'), `$1${w.to}$2`)
    .replace(/(?<=\d\s?(?:[%℃日月年号元]|[万亿千百]+元?)?)\s?[–—](?![–—])\s?(?=[-−]?[\d$€£¥])/g, w.to)
    .replace(/(?<=\d[%℃日月年号])-(?=\d)/g, w.to)
    .replace(/([$€£¥]\d+(?:\.\d+)?[KMB]?)\s?-\s?(?=[$€£¥]\d)/g, `$1${w.to}`)
    .replace(/(?<=[\p{L}\p{N})])\^(-?\d+)/gu, zh ? '的$1次方' : ' to the power of $1')
    .replace(MINUS, w.minus)
    .replace(/\s*(?:->|=>|[→⇒➜])\s*/g, zh ? '，' : ', ')
    .replace(/(?<=\d)(?!(?<=(?<![\d.])0)x[0-9a-f]{2,}\b)\s?[xX*×]\s?(?=\d)/gi, w['×'])                    // 0x80070005 不是乘法
    // 不留 < > &：Windows 的声音把开头的尖括号当标记，整句会不出声。
    .replace(/[≥≤≠≈±×÷<>]|(?<=[\p{L}\p{N}]\s?)&(?=\s?[\p{L}\p{N}])/gu, c => w[c]).replace(/&/g, ' ')
    .replace(/(?:[▲▼🔺🔻⬆⬇]|\p{Extended_Pictographic}|[\u{1f1e6}-\u{1f1ff}•·▸▪])+/gu, ' ')
    .replace(/(?<![A-Za-z])#|[*|`_~^\\]+/g, ' ');
  return s.replace(/[ \t]+/g, ' ').replace(/ (?=[，。；、！？]|[,.;!?](?:\s|$))/g, '').replace(/([，。；、！？])，/g, '$1').trim();
}

// 切成一句一句。换行必断；句末标点处断；仍然太长的在逗号、空格处断。相邻的短句并在一起，免得一字一顿。
export function speechChunks(text) {
  const out = [];
  for (const line of String(text || '').split(/\n+/)) {
    const language = spokenLanguage(line);
    let rest = '';
    const push = piece => {
      const clean = piece.trim();
      if (/[\p{L}\p{N}]/u.test(clean)) out.push({ text: clean, language });
    };
    for (const sentence of spokenText(line, language || 'zh').match(/[^。！？!?；;.…]+(?:\.(?=\S)[^。！？!?；;.…]*)*[。！？!?；;.…]*["”』」）)]*|[。！？!?；;.…]+/g) || []) {
      if (rest && rest.length + sentence.length > 60) { push(rest); rest = ''; }
      rest += sentence;
      while (rest.length > CHUNK_MAX) {
        const head = rest.slice(0, CHUNK_MAX), at = Math.max(...['，', '、', ',', '：', ':', ' '].map(mark => head.lastIndexOf(mark)));
        const cut = at > 20 ? at + 1 : CHUNK_MAX;
        push(rest.slice(0, cut)); rest = rest.slice(cut);
      }
    }
    push(rest);
  }
  return out;
}

const SILENT = new Set(['BUTTON', 'DEL', 'S', 'SCRIPT', 'STYLE', 'SVG', 'TEMPLATE', 'TEXTAREA', 'INPUT', 'SELECT', 'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME', 'OBJECT', 'NOSCRIPT']);
const BLOCKS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'DL', 'DT', 'DD', 'HR', 'BR', 'DETAILS', 'SUMMARY', 'FIGURE', 'FIGCAPTION']);
const tagOf = node => String(node.tagName || '').toUpperCase();
const classed = (node, name) => (' ' + String(node.getAttribute?.('class') || '') + ' ').includes(` ${name} `);

function unseen(node) {
  if (node.hidden || node.getAttribute?.('aria-hidden') === 'true' || classed(node, 'sr-only') || classed(node, 'hidden')) return true;
  if (typeof node.checkVisibility !== 'function' || node.checkVisibility({ visibilityProperty: true })) return false;
  return globalThis.getComputedStyle?.(node)?.display !== 'contents';   // display:contents 自己没有盒子，里面的字照样看得见
}
const rowsOf = table => {
  const rows = [], walk = node => { for (const child of node.childNodes || []) { if (tagOf(child) === 'TR') rows.push(child); else if (child.nodeType === 1 && tagOf(child) !== 'TABLE') walk(child); } };
  walk(table);
  return rows.map(row => Array.from(row.childNodes).filter(cell => /^T[HD]$/.test(tagOf(cell))).map(cell => visibleText(cell).replace(/\s*\n\s*/g, '，').trim()));
};

// 一块画好的内容里看得见的字。say：代码、图表、长表格各说哪一句。
export function visibleText(root, say = { code: () => '', chart: () => '', table: () => '', image: () => '' }) {
  // 特别长的回答按原文画（没有排版），换行就是换行，引用还带着 >，代码还带着 ``` 。别处的 > 都是大于号，不能去掉。
  if (classed(root, 'plain')) return String(root.textContent || '').replace(/^[ \t]*>+[ \t]?/gm, '').replace(/```[\s\S]*?(?:```|$)/g, () => `\n${say.code()}\n`).replace(/^[ \t|:-]+$/gm, '').replace(/^[ \t]*\||\|[ \t]*$/gm, '').replace(/[ \t]*\|[ \t]*/g, '，').replace(/\n\s*\n+/g, '\n').trim();
  const out = [];
  const walk = node => {
    if (node.nodeType === 3) { out.push(String(node.nodeValue || '').replace(/\s+/g, ' ')); return; }
    if (node.nodeType !== 1) return;
    const tag = tagOf(node);
    if (classed(node, 'chat-image')) { out.push(' ', say.image(String(node.dataset?.alt || '').trim()), ' '); return; }
    if ((SILENT.has(tag) && !classed(node, 'chat-file-link')) || unseen(node) || classed(node, 'privacy-copy-options')) return;
    if (classed(node, 'mermaid-block')) { out.push('\n', say.chart(), '\n'); return; }
    if (tag === 'PRE') { out.push('\n', say.code(), '\n'); return; }
    if (tag === 'TABLE') {
      const [head = [], ...rows] = rowsOf(node);
      if (rows.length > TABLE_MAX_ROWS) out.push('\n', head.filter(Boolean).join('，'), '\n', say.table(rows.length), '\n');
      else for (const row of rows.length ? rows : [head]) out.push('\n', row.map((cell, i) => (rows.length && i && head[i] && cell ? `${head[i]} ${cell}` : cell)).filter(Boolean).join('，'), '\n');
      return;
    }
    const block = BLOCKS.has(tag);
    if (block) out.push('\n');
    let number = tag === 'OL' ? Number(node.getAttribute?.('start')) || 1 : 0;
    for (const child of node.childNodes || []) {
      if (tag === 'DETAILS' && !node.open && tagOf(child) !== 'SUMMARY') continue;
      if (number && tagOf(child) === 'LI') out.push('\n', `${number++}、`);
      walk(child);
    }
    if (block) out.push('\n');
  };
  walk(root);
  // 列表的序号和它的字要在同一行
  return out.join('').replace(/[ \t]*\n[ \t]*/g, '\n').replace(/(^|\n)(\d+、)\n+/g, '$1$2').replace(/\n{2,}/g, '\n').trim();
}

// 只要回答本身：直接画在消息里的，或者带步骤的回合里那几段话。工具卡、思考、插话、报错卡都不在这两处。
export function answerBubbles(row) {
  const main = Array.from(row?.children || []).find(node => classed(node, 'msg-main'));
  const direct = Array.from(main?.children || []);
  const steps = direct.filter(node => classed(node, 'turn-narrative')).flatMap(node => Array.from(node.children));
  return [...steps, ...direct].filter(node => classed(node, 'bubble'));
}

// 本地声音里挑一把。用户选过的只在语言对得上时用；中文先要普通话；没有英文声音时由中文声音念，反过来不行。
export function pickVoice(voices, language, preferred = '') {
  const local = Array.from(voices || []).filter(voice => voice && voice.localService === true);
  const speaks = code => local.filter(voice => String(voice.lang || '').toLowerCase().replace('_', '-').split('-')[0] === code);
  const own = speaks(language || 'zh');
  const chosen = own.find(voice => voice.voiceURI === preferred);
  if (chosen) return chosen;
  const plain = own.find(voice => /^zh[-_](?:hans[-_])?cn$/i.test(voice.lang)) || own.find(voice => voice.default) || own[0];
  if (plain) return plain;
  if (language === 'en' || !language) return (speaks('zh').length ? pickVoice(voices, 'zh', preferred) : null) || (language ? null : local[0]) || null;
  return null;
}

export function readAloudPrefs(storage = globalThis.localStorage) {
  let saved = {};
  try { saved = JSON.parse(storage.getItem(PREFS_KEY) || '{}') || {}; } catch { /* 本机偏好不可用或被改坏：用缺省 */ }
  return { voice: typeof saved.voice === 'string' ? saved.voice : '', rate: READ_ALOUD_RATES.includes(saved.rate) ? saved.rate : 1 };
}
function savePrefs(patch) {
  try { globalThis.localStorage.setItem(PREFS_KEY, JSON.stringify({ ...readAloudPrefs(), ...patch })); } catch { /* 本机偏好不可用时只影响下次 */ }
}

/* ═══════════════ 念 ═══════════════ */

const synth = () => globalThis.speechSynthesis;
let reading = null;   // { key, chunks, index, voices, spoken, watch, late }
let heardLast = { text: '', at: 0 };
// Live talk (js/talk.js) wants to know when the voice begins and ends.
export const readingNews = { changed: () => {} };      // 'soon': asked for, not heard yet. true: it sounds. false

// 这条回答此刻在屏上的那一行（藏起来的视角里那一份不算）。
function rowFor(key) {
  return Array.from(document.querySelectorAll('.read-aloud')).filter(button => button.dataset.key === key).map(button => button.closest('.message')).find(row => row?.getClientRects().length) || null;
}
function paint(button, on) {
  button.textContent = t(on ? 'readAloud.stop' : 'readAloud.start');
  button.classList.toggle('is-reading', on);
  // 念着的时候这一条的按钮一直看得见，不用先把鼠标移上去才找得到「停止」。
  const bar = button.parentElement;
  if (bar) { bar.style.opacity = on ? '1' : ''; bar.style.pointerEvents = on ? 'auto' : ''; if (!on) bar.style.top = ''; }
}
function repaint() {
  for (const button of document.querySelectorAll('.read-aloud')) paint(button, reading?.key === button.dataset.key);
}

export function stopReading() {
  const was = reading;
  if (!was) return;
  reading = null;
  clearInterval(was.watch); clearTimeout(was.late);
  try { synth()?.cancel(); } catch { /* 声音服务已经不在 */ }
  repaint(); readingNews.changed(false);
}
// 念着的时候「停止」一直够得着：这条回答的开头滚出去了，按钮就跟到看得见的地方。
function keepInReach(key) {
  for (const button of document.querySelectorAll('.read-aloud')) {
    const bar = button.parentElement, main = bar?.parentElement, box = main?.closest('#messages');
    if (!box || button.dataset.key !== key) continue;
    const above = box.getBoundingClientRect().top - main.getBoundingClientRect().top;
    bar.style.top = above > 0 ? `${Math.max(0, Math.min(above + 8, main.clientHeight - 40))}px` : '';
  }
}
function failReading(now) {
  if (reading !== now) return;
  stopReading();
  toast(t('readAloud.failed'), 'err');
}

function speakNext(now) {
  if (reading !== now) return;
  const chunk = now.chunks[now.index++];
  if (!chunk) { stopReading(); return; }
  // 交出去之前按清单再认一次：那把声音得还在、而且还是本地的，浏览器才不会悄悄换成别的。
  const voice = voicesNow().find(one => one.voiceURI === now.voices[chunk.language]?.voiceURI && one.localService === true);
  if (!voice) { failReading(now); return; }
  const utterance = new SpeechSynthesisUtterance(chunk.text);
  heardLast = { text: `${now.chunks[now.index - 2]?.text || ''} ${chunk.text}`, at: Date.now() };
  utterance.voice = voice; utterance.lang = voice.lang; utterance.rate = now.rate;
  utterance.onstart = () => { if (reading === now) readingNews.changed(true); clearTimeout(now.late); now.late = setTimeout(() => failReading(now), START_WAIT_MS + chunk.text.length * CHAR_WAIT_MS / now.rate); };
  utterance.onend = () => { clearTimeout(now.late); speakNext(now); };
  utterance.onerror = () => failReading(now);          // 自己停的时候 reading 已经换掉，走不到提示
  now.spoken = utterance;                               // 留着它：没人引用时浏览器会提前回收，onend 不来
  clearTimeout(now.late);
  now.late = setTimeout(() => failReading(now), START_WAIT_MS);
  try { synth().speak(utterance); } catch { failReading(now); }
}

function voicesNow() { try { return Array.from(synth()?.getVoices() || []); } catch { return []; } }
const hasLocal = voices => voices.some(voice => voice.localService === true);
// 等到有本地声音为止（在线的那几百把可能先到），最多等 VOICES_WAIT_MS。
function whenVoices() {
  const have = voicesNow();
  if (hasLocal(have) || !synth()) return Promise.resolve(have);
  return new Promise(resolve => {
    const done = () => { clearTimeout(timer); synth()?.removeEventListener('voiceschanged', look); resolve(voicesNow()); };
    const look = () => { if (hasLocal(voicesNow())) done(); }, timer = setTimeout(done, VOICES_WAIT_MS);
    synth().addEventListener('voiceschanged', look);
  });
}

const say = { code: () => t('readAloud.code'), chart: () => t('readAloud.chart'), image: alt => (alt ? t('readAloud.imageOf', { alt }) : t('readAloud.image')), table: count => t('readAloud.table', { count }) };
const answerText = key => answerBubbles(rowFor(key)).map(node => visibleText(node, say)).join('\n');
// key: the answer it belongs to, its button says "stop" and it ends when the answer is gone from the page. '': words that stand nowhere.
async function startReading(key, words = answerText(key)) {
  stopReading();
  const now = { key, chunks: [], index: 0, voices: {}, rate: 1, spoken: null, watch: 0, late: 0 };
  reading = now;
  repaint();
  now.chunks = speechChunks(words);
  const quit = message => { if (reading === now) { stopReading(); if (key) toast(message, ''); } };   // nobody pressed a button for the words of live talk: they stand on the page as well
  if (!now.chunks.length) return quit(t('readAloud.nothing'));
  const voices = await whenVoices();
  if (reading !== now) return undefined;
  const prefs = readAloudPrefs();
  now.rate = prefs.rate;
  // 只有数字和符号的一句，跟着前一句（没有就后一句）的语言念。
  now.chunks.forEach((chunk, i) => { chunk.language ||= now.chunks[i - 1]?.language || now.chunks.slice(i).find(later => later.language)?.language || 'zh'; });
  for (const { language } of now.chunks) now.voices[language] ??= pickVoice(voices, language, prefs.voice);
  if (!hasLocal(voices)) return quit(t('readAloud.noVoice'));
  const missing = Object.keys(now.voices).filter(language => !now.voices[language]);
  if (missing.length) {
    now.chunks = now.chunks.filter(chunk => now.voices[chunk.language]);
    const message = t('readAloud.noVoiceFor', { language: missing.map(code => t(`readAloud.language.${code}`)).join(t('readAloud.languageJoin')) });
    if (!now.chunks.length) return quit(message);
    toast(message, '');
  }
  proceed(now);
  return undefined;
}
function proceed(now) {
  if (now.key) now.watch = setInterval(() => { if (rowFor(now.key)) keepInReach(now.key); else stopReading(); }, READ_ALOUD_WATCH_MS);
  readingNews.changed('soon');
  // 刚停过上一段就立刻交新的，Windows 上会被一起取消掉：等一拍。
  setTimeout(() => speakNext(now), 60);
}

/* ═══════════════ live talk (4.0, js/talk.js): silent at once, on from there, the first sentences ═══════════════ */
const ECHO_MS = 3000;   // so long after a sentence the microphone may still bring its echo
export const talkReader = Object.freeze({
  reading: () => Boolean(reading),
  // What the loudspeakers have said a moment ago.
  heard: () => (reading || Date.now() - heardLast.at < ECHO_MS ? heardLast.text : ''),
  hush() { const was = reading; if (!was) return null; heardLast.at = Date.now(); stopReading(); return was.chunks.length ? { ...was, index: Math.max(0, was.index - 1) } : null; },
  resume(mark) { if (!mark || mark.key && !rowFor(mark.key)) return; stopReading(); reading = { ...mark, spoken: null, watch: 0, late: 0 }; repaint(); proceed(reading); },
  words: text => { void startReading('', text); },
  answer(key, most) { if (rowFor(key)) void startReading(key, firstSentences(answerText(key), most)); },
  // The last answer on the page.
  last: () => Array.from(document.querySelectorAll('#messages .message .read-aloud')).at(-1)?.dataset.key || '',
});

// 那枚按钮。key 是这条消息的 messageDomKey，重画以后靠它认回来。
export function readAloudButton(key) {
  const button = el('button', 'read-aloud');
  button.type = 'button';
  button.dataset.key = key;
  button.onclick = () => { if (reading?.key === key) stopReading(); else void startReading(key); };
  paint(button, reading?.key === key);
  return button;
}
// 接到消息的操作条上，排在「复制」后面。
export function withReadAloud(bar, key) {
  const button = readAloudButton(key);
  const after = bar.querySelector('.privacy-copy-options');
  if (after) after.after(button); else bar.appendChild(button);
  paint(button, reading?.key === key);
  return bar;
}

/* ═══════════════ 设置 → 基础 → 朗读 ═══════════════ */

export function mountReadAloudSettings() {
  const panel = document.getElementById('stab-basic');
  if (!panel) return;
  const prefs = readAloudPrefs();
  const section = el('section', 'settings-section setcat-section');
  section.id = SETTINGS_ID;
  const heading = el('h4', 'settings-subhead', t('readAloud.settings.title'));
  heading.id = SETTINGS_ID + 'Heading';
  section.setAttribute('aria-labelledby', heading.id);
  const list = el('div', 'setcat-list');
  const row = (id, label, hint, options, value, save) => {
    const line = el('div', 'setcat-row'), text = el('div', 'setcat-text'), name = el('label', 'setcat-label', label);
    name.htmlFor = id;
    text.append(name, el('p', 'setcat-hint', hint));
    const select = el('select');
    select.id = id;
    for (const [key, shown] of options) { const option = el('option', '', shown); option.value = key; select.appendChild(option); }
    select.value = value;
    if (select.selectedIndex < 0) select.selectedIndex = 0;   // 选过的声音已经从电脑上删掉：回到自动
    select.onchange = () => { stopReading(); save(select.value); };
    const cell = el('div', 'setcat-control');
    cell.appendChild(select); line.append(text, cell); list.appendChild(line);
  };
  const local = voicesNow().filter(voice => voice.localService === true);
  row('readAloudVoice', t('readAloud.settings.voice'), t(local.length ? 'readAloud.settings.voiceHint' : 'readAloud.noVoice'),
    [['', t('readAloud.settings.auto')], ...local.map(voice => [voice.voiceURI, voice.name])], prefs.voice, voice => savePrefs({ voice }));
  row('readAloudRate', t('readAloud.settings.rate'), t('readAloud.settings.rateHint'), READ_ALOUD_RATES.map(rate => [String(rate), `${rate}×`]), String(prefs.rate), rate => savePrefs({ rate: Number(rate) }));
  section.append(heading, list);
  const old = document.getElementById(section.id);
  if (old?.contains(document.activeElement)) return;         // 正开着下拉时不换掉它
  if (old) old.replaceWith(section); else panel.appendChild(section);
}

try {
  globalThis.addEventListener?.('pagehide', stopReading);     // 声音属于浏览器，不会跟着页面一起停
  globalThis.document?.addEventListener('click', event => { if (event.target?.closest?.('.composer-voice')) stopReading(); }, true);
  synth()?.addEventListener?.('voiceschanged', () => { if (document.getElementById(SETTINGS_ID)) mountReadAloudSettings(); });
  synth()?.getVoices();                                       // 先问一次，点按钮时清单多半已经在了
} catch { /* 没有窗口的宿主（单测） */ }
