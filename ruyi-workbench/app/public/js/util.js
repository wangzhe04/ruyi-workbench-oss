// 如意 Ruyi — client util module (v1.3-FE1 前端模块化 Phase 1)。
//
// 纯搬家:无状态的 DOM / 格式化小工具,从原 app.js 原样搬来。app.js 通过
// `import { $, el, ... } from './js/util.js'` 取回同名绑定,全文件 233×$()/482×el()/95×toast() 等
// 调用点无需改动 —— import 绑定在模块作用域全文件可见,调用时点解析,行为与经典脚本一致。
//
// 依赖:仅浏览器原生 DOM API + 全局 marked/hljs(经典 vendor 脚本先于 module 加载,仍是全局)。
// i18n 为单向依赖：本模块只读取当前 locale，i18n 本身不依赖 util，故无循环。
import { getLocale, t } from './i18n.js';

// 按 id 取元素 / 造元素(全站两大高频 helper)。
// The boxes the user types in are found once and kept. A browser gives the first element of an id in page order, so a second
// one drawn higher up would otherwise be read instead of what the user typed.
const TYPED_IN = new Set(['promptInput', 'stewardComposerInput', 'stewardDrawerInput']);
const typedIn = new Map();
export function elementById(page, id) {
  const kept = typedIn.get(id);
  if (kept && kept.isConnected && kept.ownerDocument === page) return kept;
  const found = page.getElementById(id);
  if (found && TYPED_IN.has(id)) typedIn.set(id, found);
  return found;
}
export const $ = id => elementById(document, id);
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
// Short for the eye, whole for a screen reader: many of them leave out an aria-label on a plain span or div. The hidden words come first, so that
// they stand where the line begins and not behind what the line cuts off.
export function showShort(node, shown, whole) {
  if (shown === whole) { node.textContent = shown; return; }
  const seen = el('span', '', shown), said = el('span', 'sr-only', whole); seen.setAttribute('aria-hidden', 'true');
  said.style.userSelect = 'none';   // somebody who copies the line gets what is seen, once
  node.replaceChildren(said, seen);
}
// Preserve a keyboard user's place across a synchronous list rebuild. Never move
// focus when they were typing or interacting elsewhere.
export function preserveListFocus(list, fallback) {
  const active = list?.ownerDocument?.activeElement;
  if (!active || !list.contains(active)) return () => {};
  const selector = 'button:not([disabled])';
  const before = [...list.querySelectorAll(selector)];
  const index = Math.max(0, before.indexOf(active));
  const key = active.dataset?.focusKey;
  return () => {
    const after = [...list.querySelectorAll(selector)];
    const target = (key && after.find(node => node.dataset.focusKey === key))
      || after[Math.min(index, after.length - 1)] || fallback;
    target?.focus?.({ preventScroll: true });
  };
}
export const fileBasename = pathValue => {
  const value = String(pathValue || '');
  return value.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || value;
};

// W7(用户 2026-09-24「如意自己开的工作区,默认不显示在常用工作区中」):这个目录是不是如意自己的 ——
// 落在数据目录里(管家会话自己的目录、子代理的临时工作树、上传与临时文件全在那儿),或者是如意为任务
// 开的、用户还没亲手加进常用的(config.stewardManagedWorkspaces 里 adopted !== true 的那些)。
// 判据与服务端 06i 的 stewardRuyiOwnedPath 同一口径:分隔符两种写法都认、不分大小写、前缀按整段比。
export const workspaceKey = value => String(value == null ? '' : value).replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
// Folders with their rights and the rules for tools go to the server whole (one service goes as providerChange, 06k). A window that has
// been open for a while does not know what another window changed: sent as it is, its list would bring back a folder's old rights or a
// rule that was taken away, and delete what was added. So read the newest settings right before sending; not readable = what is at hand.
export async function newestConfig(api, atHand) {
  try { const fresh = await api('/api/status'); return fresh && fresh.config || atHand || {}; } catch { return atHand || {}; }
}
export const REBASED_SETTINGS = Object.freeze(['workspaces', 'toolAllowRules', 'bridgedToolTiers', 'toolbox']);
// config.toolbox: which components are on, and the tools the user lets run without asking (readOnly: {component: [tool]}).
function rebaseToolbox(mine, base, latest) {
  const before = base || {}, now = latest || {}, list = value => (Array.isArray(value) ? value : []), on = value => value?.autoDiscover !== false;
  const names = (own, old, there) => [...list(there).filter(name => list(own).includes(name) || !list(old).includes(name)), ...list(own).filter(name => !list(old).includes(name) && !list(there).includes(name))];
  const readOnly = {};
  for (const id of new Set([now, mine].flatMap(value => Object.keys(value.readOnly || {})))) readOnly[id] = names(mine.readOnly?.[id], before.readOnly?.[id], now.readOnly?.[id]);
  return { ...now, autoDiscover: on(mine) === on(before) ? on(now) : on(mine), disabled: names(mine.disabled, before.disabled, now.disabled), seen: names(mine.seen, before.seen, now.seen), readOnly };
}
// Puts what this page changed (from `base`, the settings it showed, to `patch`) onto `latest`. Everything else stays as it is there.
export function rebaseSettings(patch, base, latest) {
  const out = { ...patch }, same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const key of ['toolAllowRules', 'bridgedToolTiers']) {
    if (!patch[key]) continue;
    const before = base?.[key] || {}, now = { ...latest?.[key] };
    for (const name of new Set([...Object.keys(before), ...Object.keys(patch[key])])) {
      if (same(before[name], patch[key][name])) continue;
      if (Object.hasOwn(patch[key], name)) now[name] = patch[key][name]; else delete now[name];
    }
    out[key] = now;
  }
  if (patch.toolbox) out.toolbox = rebaseToolbox(patch.toolbox, base?.toolbox, latest?.toolbox);
  if (!Array.isArray(patch.workspaces)) return out;
  const id = row => workspaceKey(row?.path), list = value => (Array.isArray(value) ? value : []), mine = patch.workspaces;
  const had = new Map(list(base?.workspaces).map(row => [id(row), row])), want = new Map(mine.map(row => [id(row), row]));
  const rows = list(latest?.workspaces).filter(row => want.has(id(row)) || !had.has(id(row))).map(row => {
    const own = want.get(id(row)), old = had.get(id(row)), next = { ...row };
    if (own && old) for (const right of ['read', 'write', 'execute']) if ((own[right] !== false) !== (old[right] !== false)) next[right] = own[right] !== false;
    return next;
  });
  // The order counts: the first folder is the default one. Moved here = this order, with the unknown ones after it. The default is the one
  // that was put first here, or else the one that is first in the newest settings.
  const common = from => from.map(id).filter(key => had.has(key) && want.has(key)), first = id(mine[0]), oldFirst = id(list(base?.workspaces)[0]);
  const chosen = first !== oldFirst && (want.has(oldFirst) || !had.has(first)), lead = chosen ? first : first === oldFirst ? id(list(latest?.workspaces)[0]) : '';
  rows.push(...mine.filter(row => (!had.has(id(row)) || chosen && id(row) === first) && !rows.some(other => id(other) === id(row))));
  if (!same(common(mine), common(list(base?.workspaces)))) { const place = row => { const at = mine.findIndex(own => id(own) === id(row)); return at < 0 ? mine.length : at; }; rows.sort((a, b) => place(a) - place(b)); }
  if (lead) rows.sort((a, b) => (id(b) === lead) - (id(a) === lead));
  out.workspaces = rows;
  if (typeof patch.defaultWorkspace === 'string' && rows.length) out.defaultWorkspace = rows[0].path;
  return out;
}
// dataRootAliases:/api/status 给的数据根其它写法(改名迁移后旧位置上的联接;改名前存的工作区写的是旧前缀)。
export function isRuyiOwnedWorkspace(pathValue, { dataRoot = '', dataRootAliases = [], owned = [] } = {}) {
  const target = workspaceKey(pathValue);
  if (!target) return false;
  for (const base of [dataRoot, ...(Array.isArray(dataRootAliases) ? dataRootAliases : [])]) {
    const root = workspaceKey(base);
    if (root && (target === root || target.startsWith(root + '/'))) return true;
  }
  return (Array.isArray(owned) ? owned : []).some(row => row && row.adopted !== true && workspaceKey(row.path) === target);
}
// 「常用工作区」该显示哪几行:config.workspaces 去掉如意自己的。只管【显示】—— 保存时仍用整张表
// (调用方负责),否则藏起来的行会在下一次保存时被删掉。
export function visibleFavoriteWorkspaces(rows, ctx) {
  return (Array.isArray(rows) ? rows : []).filter(row => row && String(row.path || '') && !isRuyiOwnedWorkspace(row.path, ctx));
}
// 首跑向导「选一个工作文件夹」（走查 P1）：当前默认工作区是不是首跑时自动带进来、用户一下都没碰过的「整个用户目录」。
// 几条全满足才算：
//   ① 还在【头一回】走向导：config.onboarding 既没有 completedAt、也没有 skipped（走完／「以后再说」都会写这条记录，
//      与 onboarding-wizard.js 的 shouldShowOnboarding 同一个记录判据）；
//   ② 用户一个文件夹都还没亲手选过：recentWorkspaces 为空（setWorkspace 每选一次都记进去，【只有】它写这个键）；
//   ③ 一条线程都还没有：sessions（＝state.sessions，GET /api/sessions 已滤掉管家会话）必须是【空数组】；
//      不是数组＝不知道，按「有」算；
//   ④ 排第一（＝当前默认）且就是 homeDir；读／写／执行仍是出厂的全开、没写备注。
// ①②③ 合起来就是 shouldShowOnboarding／isFirstRun 认的那个「首跑」（没记录、没选过文件夹、没有线程）。
// 任何一条不满足都当作用户自己的那一行，一个字都不动。①②③ 是两轮审查补上的：设置页「工作区权限」把整个用户目录加回来、
// 设回默认时不写 recentWorkspaces、也不留备注，那一行在 ④ 看来与首跑那一行一模一样 —— 只靠 ④，向导重开（例如删了服务商后
// 从管家「接一个模型」卡进来）再选一次文件夹就会把用户亲手加回来的那一行又删掉。有了 ①②：首跑那一轮选过文件夹（recent 非空）
// 或走完／跳过过向导（记录在），之后清单里的家目录一律当作用户的。③ 管的是从更早的版本升上来的老用户：那时还没有向导记录、
// 也从没用选择器挑过文件夹，家目录那一行是 to:10 迁移种的，可他们一直在里面干活（线程都在）—— 这一行已经是他们在用的，不动。
// 代价只是保守：跳过向导、或已经开过线程、日后再回来换专用文件夹的人，出厂那一行不再自动拿掉（照旧留着，可在设置里自己删），绝不误删。
// 返回那一行或 null。只给向导「换成专用文件夹」那一刻用（把它从清单里拿掉），不是安全判据。路径比较用 workspaceKey。
export function untouchedHomeWorkspace(config, homeDir, sessions) {
  const home = workspaceKey(String(homeDir || '').trim());
  if (!home) return null;
  const c = config && typeof config === 'object' ? config : {};
  const record = c.onboarding && typeof c.onboarding === 'object' ? c.onboarding : {};
  if (record.completedAt || record.skipped === true) return null;
  if (Array.isArray(c.recentWorkspaces) && c.recentWorkspaces.some(p => String(p || '').trim())) return null;
  if (!Array.isArray(sessions) || sessions.length > 0) return null;
  const first = Array.isArray(c.workspaces) ? c.workspaces[0] : null;
  if (!first || typeof first !== 'object' || workspaceKey(String(first.path || '').trim()) !== home) return null;
  if (workspaceKey(String(c.defaultWorkspace || '').trim()) !== home) return null;
  if (first.read === false || first.write === false || first.execute === false) return null;
  if (typeof first.note === 'string' && first.note.trim()) return null;
  return first;
}
// 长路径「中间省略」（走查 P1）：前段放不下就被省略号吃掉，最后一级文件夹名（连同它前面那个分隔符）永远完整。
// 修前设置页的工作区清单从【尾部】截断 —— 同一个父目录下的两个工作区看起来一字不差。切分是纯函数 splitPathTail；
// pathMiddleEllipsis 落成两段 span（样式住 css/views/workspace.css 的 .path-mid），textContent 仍是完整路径，title 也是。
export function splitPathTail(pathValue) {
  const full = String(pathValue == null ? '' : pathValue);
  const body = full.replace(/[\\/]+$/, '');
  const cut = Math.max(body.lastIndexOf('\\'), body.lastIndexOf('/'));
  if (cut <= 0) return { head: '', tail: full };
  return { head: full.slice(0, cut), tail: full.slice(cut) };
}
export function pathMiddleEllipsis(pathValue, cls = '') {
  const full = String(pathValue == null ? '' : pathValue);
  const { head, tail } = splitPathTail(full);
  const box = el('span', 'path-mid' + (cls ? ' ' + cls : ''));
  box.title = full;
  if (head) box.append(el('span', 'path-mid-head', head));
  box.append(el('span', 'path-mid-tail', tail));
  return box;
}
// 配置换新了（任一写口拿回服务端的 config、向导一步一存、/api/status 重拉之后）。依赖 config 的读面听这【一个】事件重判，
// 不再指望别的信号碰巧到来 —— 走查 P0：向导存完服务商只刷了工作台那两面；管家「先接一个模型」那道闸挂在 data-shell-mode
// 的属性变化上，而走完向导时视角本来就是管家（属性没变、观察者不响），输入框一直灰到手动刷新页面。
export const CONFIG_CHANGED_EVENT = 'ruyi:config-changed';
export function announceConfigChanged(source = '') {
  try { globalThis.document?.dispatchEvent(new CustomEvent(CONFIG_CHANGED_EVENT, { detail: { source: String(source || '') } })); }
  catch { /* 无 document／CustomEvent 的宿主（单测）不派 */ }
}

// 工作文件夹路径的两个纯判定（原在 workspace-preferences.js，设置页「添加/默认工作文件夹」要同一口径所以搬到这里）。
// v1.0.2 返修:Windows「复制文件地址」会给路径包上双引号("C:\path"),部分终端复制还带单引号/全角引号——
// 先剥掉成对的包裹引号再校验,否则用户按系统习惯复制的路径全被误拒。只剥【成对且在首尾】的引号,不动路径内部。
export function stripWrappingQuotes(p) {
  let s = String(p || '').trim();
  const pairs = [['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']];
  for (let guard = 0; guard < 3; guard++) { // 最多剥三层(防 ""C:\x"" 类粘贴),够用且防死循环
    const hit = pairs.find(([a, b]) => s.length >= 2 && s.startsWith(a) && s.endsWith(b));
    if (!hit) break;
    s = s.slice(1, -1).trim();
  }
  return s;
}
export function looksAbsolutePath(p) {
  const s = stripWrappingQuotes(p);
  if (!s) return false;
  // Windows 盘符 (C:\ / C:/) 或 UNC (\\server\share) 或 POSIX 绝对 (/foo)。
  return /^[a-zA-Z]:[\\/]/.test(s) || /^\\\\/.test(s) || /^\//.test(s);
}

// HTML 转义(XSS 安全渲染兜底)。
export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[ch]));
}
// 字节数人类可读。
// 进位按【显示出来的那一位小数】判:1048575 B 是 1023.999 KB,toFixed(1) 会印成「1024.0 KB」——取整后够 1024 就升一档(→「1.0 MB」)。
export function fmtBytes(n) {
  if (!Number.isFinite(n)) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let value = n / 1024;
  let unit = 0;
  while (unit < units.length - 1 && Number(value.toFixed(1)) >= 1024) { value /= 1024; unit++; }
  return `${value.toFixed(1)} ${units[unit]}`;
}
// CSV 预览用的切分器(RFC 4180 的够用子集):带引号的字段里的逗号/换行不切,"" 是转义的引号;剥掉 UTF-8 BOM
// (Excel 另存的 CSV 开头都有,不剥的话首个表头单元格带一个看不见的 ﻿);末尾的换行不产生空行。
// 最多取 maxRows 行:多出来的只记 truncated:true、不再往后解析——「恰好 maxRows 行」不算截断。
export function parseCsv(text, maxRows = Infinity) {
  let source = String(text == null ? '' : text);
  if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let truncated = false;
  // 收一行;返回 false 表示已超过 maxRows,调用方停手。
  const endRow = () => {
    row.push(field);
    rows.push(row);
    row = [];
    field = '';
    if (rows.length > maxRows) { rows.length = maxRows; truncated = true; return false; }
    return true;
  };
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (source[i + 1] === '"') { field += '"'; i += 1; }
      else quoted = false;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      if (!endRow()) return { rows, truncated };
    } else field += ch;
  }
  if (field !== '' || row.length) endRow();
  return { rows, truncated };
}
// ISO 时间 → 当前语言的短格式。
// 每种语言一个格式器(toLocaleString 带 options 每次都新建一个;打开长会话时每行都调)。输出与 toLocaleString 相同。
const fmtTimeFormatters = new Map();
export function fmtTime(iso) {
  try {
    const d = new Date(iso);
    const locale = getLocale();
    if (Number.isNaN(d.getTime())) return d.toLocaleString(getLocale());   // 「Invalid Date」:与修前同一个字符串(format() 会抛)
    let f = fmtTimeFormatters.get(locale);
    if (!f) { f = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', month: '2-digit', day: '2-digit' }); fmtTimeFormatters.set(locale, f); }
    return f.format(d);
  } catch { return ''; }
}
// A day that stands without a time zone, as the clock of the computer shows it ("2026-12-31T00:00"): read as local time and written the same way.
// short: without weekday and year, for a button on a telephone; a day that is far away keeps the year.
export function fmtWallDay(until, short = false) {
  const at = new Date(until), near = short && Math.abs(at - Date.now()) < 300 * 86400000;
  return Number.isNaN(at.getTime()) ? String(until) : at.toLocaleString(getLocale(), { ...(near ? {} : { year: 'numeric' }), month: 'short', day: 'numeric', ...(short ? {} : { weekday: 'short' }), hour: '2-digit', minute: '2-digit' });
}
// The model meter and provider settings accept the same window notation.
export function parseContextWindow(input) {
  const value = String(input ?? '').trim();
  if (!value) return 0;
  const match = /^((?:\d+|\d{1,3}(?:[,，]\d{3})+)(?:\.\d+)?)\s*([km]?)$/i.exec(value);
  if (!match) return NaN;
  const scale = { '': 1, k: 1000, m: 1000000 };
  const n = Number(match[1].replace(/[,，]/g, '')) * scale[match[2].toLowerCase()];
  const rounded = Math.round(n);
  return Math.abs(n - rounded) < 1e-8 && rounded >= 8000 && rounded <= 10000000 ? rounded : NaN;
}

// token 数人类可读(K/M,尾零裁剪)。ctx-meter 与各处读数共用。
export function fmtTokens(n) {
  if (!Number.isFinite(n)) return '?';
  // toFixed then trim trailing zeros ONLY after a decimal point (so 150000 -> "150K", not "15K").
  const f = (x, d) => { let s = x.toFixed(d); if (s.indexOf('.') >= 0) s = s.replace(/\.?0+$/, ''); return s; };
  // 999,500–999,999 按 K 取整会进位成「1000K」：取整后够 1000K 的一律升到 M 档（→「1M」）。
  if (n >= 1e6 || Math.round(n / 1e3) >= 1000) return f(n / 1e6, n >= 1e7 ? 0 : 2) + 'M';
  if (n >= 1e3) return f(n / 1e3, n >= 1e5 ? 0 : 1) + 'K';
  return String(n);
}

// 33 号文 §4:标题/任务名截短的【唯一口径】。按码点数([...text])而不是 UTF-16 码元数 —— 直接
// `s.length > N ? s.slice(0, N) + '…'` 会把代理对(emoji)从中间切开,上屏是一个孤立半字。
// 两个壳共用同一份:线程 chip(2.0 顶栏/3.0 抽屉/看板)与 2.0 的工具卡/子代理卡/工作流节点卡。
// STEWARD_TITLE_MAX=24 是线程 chip 的历史宽度,故默认值留在这里;名字带 steward 前缀是历史,不改。
export const STEWARD_TITLE_MAX = 24;
export function stewardShortTitle(title, max = STEWARD_TITLE_MAX) {
  const text = String(title == null ? '' : title).trim();
  const limit = Number(max) > 0 ? Number(max) : STEWARD_TITLE_MAX;
  return [...text].length > limit ? [...text].slice(0, limit).join('') + '…' : text;
}

// 模型写的一句短话当纯文字显示时（管家页的行、敲门条），把 Markdown 的记号拿掉、折成一行。只给模型写的话用：要你点头的那几句里
// 是文件名、命令和路径，人照着它拿主意，一个字都不改。话里夹着的也一样：反引号里的原样留着，__init__.py、*重要*.txt、**kwargs、
// x**2、src/**/*.js 这种认不准是不是记号的都不动；宁可留下一个星号，也不改名字。贴着英文、数字、右括号的（用 React**重写**了、**Kimi**/**Claude**）
// 开头是中文、或者一对接一对的才算。话可能从中间截断过，一行里只有一个 ** 又在中文前头的也拿掉；不成对地拿，会只剩半边。
// 每一段都限了长：一长行横线、一长串星号不会把页面算到停住。
const MARKS = Object.freeze({
  fence: /^[ \t]*```[^\n]*\n([\s\S]*?)(?:^[ \t]*```[ \t]*$|(?![\s\S]))/gm,
  code: /(?<!`)(`{1,2})([^`\n]+)\1(?!`)/g,
  link: /(?<![\w\])])!?\[([^\]\n]{0,200})\]\((?=[^)\n]{0,200}[/.#:])[^)\n]{0,2000}\)(?!\.?\w)/g,
  bold: /(?:(?<![\w*~/\\.)\]])|(?<![*~/\\])(?=(?:\*{2,3}|~~)[\u3400-\u9fff「『（《“])|(?<=\w\*\*\/))(\*{2,3}|~~)(?=[^\s*~/\\.])((?:(?!\*\*|~~)[^\n]){0,400}?[^\s*~/\\])\1(?![\w*~\\]|\.\w|\/(?![\u3400-\u9fff]|\*\*\w))/g,
  under: /(?<=^|[\s，。；：、！？（])__(?=[^\s_])((?:(?!__)[^\n]){0,400}?[^\s_])__(?=$|[\s，。；：、！？）,;!?]|\.(?!\w))/gm,
  slant: /(?<![\w*/\\.)\]])\*(?=[^\s*/\\.])([^*\n]{0,400}?[^\s*/\\])\*(?![\w*/\\]|\.\w)/g,
  cut: /(?<![\w*/\\.)\]])\*\*(?=[^\s\w*/\\.])/,
});
export function plainMarks(text) {
  const kept = [], keep = words => '\0' + (kept.push(words) - 1) + '\0';
  return String(text == null ? '' : text).replace(/\0/g, '')
    .replace(MARKS.fence, (_, words) => keep(words.trim().replace(/\s*\n\s*/g, ' ')) + '\n')
    .replace(/^[ \t]*```.*$/gm, ' ')
    .replace(MARKS.code, (_, tick, words) => keep(words))
    .replace(/^[ \t:|-]+$/gm, line => (line.includes('---') ? ' ' : line))
    .replace(/^[ \t]*(?:#{1,6}|>+|[-*+])[ \t]+/gm, '')
    .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, cells) => cells.split('|').map(cell => cell.trim()).join(' '))
    .replace(MARKS.link, '$1')
    .replace(MARKS.bold, '$2')
    .replace(MARKS.under, (all, words) => (/^[!-~]+$/.test(words) ? all : words))   // __init__、__dirname 是名字
    .replace(MARKS.slant, '$1')
    .split('\n').map(line => (line.indexOf('**') === line.lastIndexOf('**') ? line.replace(MARKS.cut, '') : line)).join('\n')
    .replace(/\s+/g, ' ').trim()
    .replace(/\0(\d+)\0/g, (_, at) => kept[at]);
}

// toast 停留时长。普通提示 3.2 s;err 类常带一整句服务端原因(几十到上百字),3.2 s 读不完且 #toastTray 点不到(pointer-events:none,
// 走查 U13:提示条不能挡下面的按钮,所以没有「悬停暂停」),按字数延长:3200 + 80 ms/字,夹在 [6 s, 15 s]。
export function toastDurationMs(msg, kind = '') {
  if (kind !== 'err') return 3200;
  const length = String(msg == null ? '' : msg).length;
  return Math.min(15000, Math.max(6000, 3200 + length * 80));
}
// toast 通知(依赖同文件 el/$;宿主 #toastTray 在 index.html)。kind 只认 ok / err / warn(见 tool-pane.css 的 .toast.*)。
// action: { label, onClick } puts one button behind the text, a list of them several.
export function toast(msg, kind = '', action = null) {
  const actions = [].concat(action || []), t = el('div', `toast ${kind}`, actions.length ? '' : msg);
  if (actions.length) {
    t.classList.add('has-action');
    t.append(el('span', '', msg));
  }
  for (const { label, onClick } of actions) {
    const go = el('button', 'btn btn-sm', label);
    go.type = 'button';
    go.onclick = () => { t.remove(); onClick(); };
    t.append(go);
  }
  $('toastTray').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 250); }, actions.length ? 9000 : toastDurationMs(msg, kind));
}
// 窄窗口（≤980）里左栏的搜索框不在屏上：从 Ctrl+K「在所有线程里找」留下的词看不见，自己放掉，不然左栏一直少着线程。
// 框看得见时不动它。回 true = 放掉了（框的 input 事件会把左栏重画）。
export const railIsNarrow = () => { const box = $('sessionSearch'); return Boolean(box) && !box.getClientRects().length; };
export function hiddenRailSearch() { const box = $('sessionSearch'); return box?.value && railIsNarrow() ? box : null; }   // 先看有没有词：问它在不在屏上，浏览器就得当场排一次版
export function dropHiddenSearch() {
  const box = hiddenRailSearch();
  if (box) { box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); }
  return Boolean(box);
}
export const checkpointPath = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
export function restoredFileCount(rows, incomplete = []) {
  const key = row => checkpointPath(typeof row === 'string' ? row : row?.path);
  const paths = new Set((rows || []).map(row => key(row) || row));
  for (const row of incomplete) paths.delete(key(row));
  return paths.size;
}
// 撤销拿走的内容可能是用户自己写的,服务端先留了一份(02 journalKeepUndone):说清楚在哪个文件夹。
export function undoRecoveryMessage(failed) {
  const rows = Array.isArray(failed) ? failed : [], paths = rows.flatMap(row => [row?.recoveryPath, row?.stagedPath]).filter(Boolean);
  const notes = rows.filter(row => row?.partial).map(row => t('changes.revert.editOnlyDone', { files: row.path }));
  if (paths.length) notes.unshift(t('changes.revert.reason.recovery', { paths: [...new Set(paths)].join(' · ') }));
  return notes.join(' ');
}
export function toastKeptCopies(reverted, failed) {
  const recovery = undoRecoveryMessage(failed);
  if (recovery) toast(recovery, 'err', { label: t('common.gotIt'), onClick() {} });
  const kept = (Array.isArray(reverted) ? reverted : []).map(row => row?.keptCopy).find(Boolean);
  if (!kept) return;
  const place = String(kept).replace(/[\\/][^\\/]*$/, '');
  toast(t('changes.keptCopies', { place }), '', { label: t('common.gotIt'), onClick() {} });
}
// 键盘等价(a11y):role="button" 的 div/span 没有原生按钮的 Enter/空格 → click,这里补上。
// 只认事件目标就是本节点(行内嵌的真按钮、输入框冒泡上来的按键不算),空格 preventDefault 防页面跟着滚。
// 触发走 node.click(),所以原有的 onclick/addEventListener('click') 一处不用改。
export function bindKeyboardClick(node) {
  if (!node || typeof node.addEventListener !== 'function') return node;
  node.addEventListener('keydown', event => {
    if (event.target !== node || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
    event.preventDefault();
    node.click();
  });
  return node;
}
// 连接状态行（121-K5，34 号文 §13.7 登记⑦）。
// 121-K4 把 #statusLine 从侧栏底部搬进外框顶栏之后只剩一个 sr-only 的藏身处 —— 理由是「§2.2 末条
// 明令顶栏不印模型名，而往这里写的正是『服务商 · 模型』」。K5 把两件事拆开，节点搬进线程头第二行
// 右端那个【真看得见】的位置：
//   · setStatus(text) —— 给人看的那一句【连接状态】。签名一字未改（app.js 两处调用不动）；
//     可选的 tone 只影响那颗点的颜色，不传就是中性。
//   · setStatusDetail(detail) —— 「服务商 · 模型」「引擎: 可执行文件路径」这类【配置事实】
//     只进 title：悬停与读屏问得到，扫一眼线程头看不到（§2.2 不印模型名、§8.1 第 4 条不印路径）。
export function setStatus(text, tone = '') {
  const node = $('statusLine');
  if (!node) return text;
  node.textContent = text;
  node.dataset.tone = String(tone || '');
  return text;
}
export function setStatusDetail(detail) {
  const node = $('statusLine');
  if (node) node.title = String(detail == null ? '' : detail);
  return detail;
}

// composer 文本域自适应高度(≤260px)。
// 量高要先收成一行。那一刻整条输入栏的高先撑住：不撑，上面的对话会跟着长高一下、被浏览器往回拨，打到第四行时在末尾的人就不在末尾了。
const MAX_GROW = 260;
function fitHeight(ta) {
  clearTimeout(ta.__ruyiShrink);
  if (ta.__ruyiFit?.set && ta.style.height && ta.style.height !== ta.__ruyiFit.set) return;   // 右栏那个框的高可以自己拖：拖过就听人的
  const bar = ta.closest?.('.composer, .steward-composer, .steward-drawer-foot'), held = bar && bar.offsetHeight;
  if (held) bar.style.minHeight = held + 'px';
  ta.style.height = 'auto';
  const tall = ta.scrollHeight, border = ta.offsetHeight - ta.clientHeight || 0;
  ta.style.height = Math.min(tall + border, MAX_GROW) + 'px';
  if (held) bar.style.minHeight = '';
  ta.__ruyiFit = { tall, set: ta.style.height, text: String(ta.value || ''), width: ta.clientWidth };
}
export function autoGrow(ta) {
  fitHeight(ta);
  watchGrowWidth(ta);
}
// 三个输入框（工作台、管家、右栏）打字时都走这里。上面那样量一次，浏览器要把整页重排两遍；大多数按键并不多出一行，所以先问要不要量：
//   · 只是多了字：框里的字没有高出上次量的，就不动；已经到顶的也不动；
//   · 删掉一两个字：可能少一行，等手停一下再量（按住退格不会每个字都重排整页）；
//   · 别的（清空、粘贴覆盖、整段换掉、少了换行）：当场量；高被别处收掉了（发出去之后清空的框）也当场量。
// 读 scrollHeight 只重排输入框自己：别的都没有动过。
export function growTyped(ta) {
  const fit = ta.__ruyiFit, text = String(ta.value || '');
  if (!fit || ta.clientWidth !== fit.width || !ta.style.height) { autoGrow(ta); return; }
  const was = fit.text;
  fit.text = text;
  if (onlyAdded(was, text)) {
    if (ta.scrollHeight <= fit.tall) return;
    if (fit.tall >= MAX_GROW) { fit.tall = ta.scrollHeight; return; }
  } else if (text && was.length - text.length <= 2 && was.length > text.length && was.split('\n').length === text.split('\n').length) {
    clearTimeout(ta.__ruyiShrink);
    ta.__ruyiShrink = setTimeout(autoGrow, 120, ta);
    return;
  }
  autoGrow(ta);
}
function onlyAdded(was, text) {
  if (text.startsWith(was)) return true;
  if (text.length < was.length) return false;
  let same = 0;
  while (was[same] === text[same]) same += 1;
  return text.endsWith(was.slice(same));
}
// 对话的框变了大小（窗口拉小、输入框长高、右栏打开）：变之前人就在末尾，toEnd 把他留在末尾；这时没有滚动事件，修前最后几行和它们的按钮留在输入框背后。
// 「变之前在不在末尾」要现量，不能信「上次滚动时在末尾」：点开一段长文字，底下长出一大截而人没有滚动，他正在看的就不是末尾了。
//   · 宽没变（输入框长高）：拿变之前的高算得出来；
//   · 宽变了，字重新折行，算不出来：用最后一次滚动或动手那一刻（按下、敲键、指针离开窗口去拉边框）量的。
// 量出来在末尾就直接去末尾，不再问各自那只「跟不跟」的开关：折行时浏览器会自己把位置往回拨，开关把它当成了人往上翻。
// toEnd 放到下一帧：在通知里当场改版面，浏览器会报「ResizeObserver loop」。
export function keepEndInView(node, toEnd, slack = 40) {
  if (!node || typeof ResizeObserver !== 'function') return;
  const wide = () => node.getBoundingClientRect?.().width || node.clientWidth;   // 不取整：右栏滑进来的最后一步不到一个像素，字照样会重新折行
  let height = node.clientHeight, width = wide(), near = true, going = 0, upAt = -Infinity;
  const leaving = () => performance.now() - upAt < 400;
  const left = tall => node.scrollHeight - node.scrollTop - tall, look = () => { if (height && node.clientHeight === height && wide() === width) near = left(height) < slack && !leaving(); };   // 已经变过的不量：窗口变小把指针甩到外面，「离开」来得比尺寸通知早
  for (const name of ['pointerdown', 'keydown']) document.addEventListener(name, look, { capture: true, passive: true });
  document.documentElement?.addEventListener('mouseleave', look); node.addEventListener('scroll', look, { passive: true });
  // 往上拨滚轮的人就是要走：等着的那一跳不算了，刚动的头几下离末尾还近也不算「在末尾」。
  node.addEventListener('wheel', event => { if (event.deltaY < 0) { upAt = performance.now(); near = false; cancelAnimationFrame(going); } }, { passive: true });
  new ResizeObserver(() => {
    const was = !leaving() && (wide() === width ? left(height) < slack : near);
    height = node.clientHeight; width = wide();
    if (was && height) going = requestAnimationFrame(() => { toEnd(); near = true; });
  }).observe(node);
}
// W2-F4：高度是按【当时的宽度】量的。回合进行中输入框被工具键挤窄时，占位符/长句折成很多行，autoGrow 量到的是窄宽下的高度
// （实测停在 144px）；发送后下拉收起、输入框变宽，但没人再量 —— 高度就卡在那，要等下一次 input。
// 所以每个量过的输入框挂一只 ResizeObserver：每次量高度时记下「按多宽量的」，观察者发现宽度与那个记录不同才重量一次
// （高度变化不触发，免得自己喂自己；记在量的那一刻而不是观察到的那一刻，量完立刻又变宽、观察者没来得及看见窄宽的情形也覆盖）。
// 没有 ResizeObserver（单测桩子、旧环境）就什么都不做；元素不可见（宽 0）时不量，显示出来那一下宽度变了，照样会量。
function watchGrowWidth(ta) {
  if (!ta || typeof ta.clientWidth !== 'number') return;
  ta.__ruyiGrowWidth = ta.clientWidth;
  if (ta.__ruyiGrowWatch || typeof ResizeObserver !== 'function') return;
  const observer = new ResizeObserver(() => {
    const width = ta.clientWidth;
    if (width === ta.__ruyiGrowWidth) return;
    ta.__ruyiGrowWidth = width;
    if (!width) return;
    // 改高放到下一帧:在 ResizeObserver 回调里同步改高,同一帧又冒一次尺寸通知,浏览器会报页面级错误
    // 「ResizeObserver loop completed with undelivered notifications」(Windows CI 1c29e73 composer-voice-stream F1)。
    // 下一帧宽度又变了就不量 —— 观察者会为新宽度再排一次。没有 requestAnimationFrame(Node 单测桩)时照旧同步量。
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (ta.clientWidth === width) fitHeight(ta); });
    else fitHeight(ta);
  });
  try { observer.observe(ta); ta.__ruyiGrowWatch = observer; } catch { /* 观察不了就算了：回到修前行为 */ }
}

// 只做语音的服务商不进【对话】候选（用户 2026-09-21 拍板）。ruyi-toolbox 的本地语音识别组件会被自动接成一个服务商
// （toolbox-<id>），它只有转写接口、没有对话接口：出现在引擎菜单／命令面板／压缩模型／子代理与管家的端点选择里，
// 选中只会换来一个 404；更糟的是新手向导与「取第一个服务商」的兜底会把它当成「已经有对话引擎了」。
// 判据不看 id 前缀（用户自己加一个只放 whisper 的服务商同理）：模型清单非空、且【每一个】模型都带语音识别标记。
// 混用的服务商（百炼那种既有对话模型又标了一个语音模型）不受影响；语音识别自己的选择器另有一套判据，也不受影响。
// 纯函数。住在 util.js 而不是 state.js:管家那几个模块会被静态件在 Node 里直接 import,而 state.js 顶层要 window。
// 133d(真机实拍):asr-stream 组件的流式模型标记是 asr-stream(不是 asr),修前它不算「只做语音」,于是「本地实时语音识别」
// 被列进对话端点候选(基础页主端点、命令面板、压缩器)。两种语音标记都算;服务端 06i stewardChatCapableProvider 同口径。
export function isSpeechOnlyProvider(provider) {
  const models = provider && Array.isArray(provider.models) ? provider.models : [];
  return models.length > 0 && models.every(m => m && typeof m === 'object' && Array.isArray(m.caps) && (m.caps.includes('asr') || m.caps.includes('asr-stream')));
}
export function chatProviders(config) {
  const providers = config && Array.isArray(config.providers) ? config.providers : [];
  return providers.filter(p => p && !isSpeechOnlyProvider(p));
}

// 只限定管家。向量化与语音识别不生成对话回复；音视频输入标记不影响对话能力。
export function stewardNonChatKind(entry) {
  if (!Array.isArray(entry?.caps)) return '';
  if (isSpeechOnlyProvider({ models: [entry] })) return 'speech';
  return entry.caps.includes('embedding') ? 'embedding' : '';
}

export function stewardChatProviders(config) {
  return chatProviders(config).filter(p => !Array.isArray(p.models) || !p.models.length
    || p.models.some(model => !stewardNonChatKind(model)));
}

// 混合端点还要检查实际选中的模型。旧版纯字符串模型和手填名称没有能力标记，不能仅凭名称推断。
export function stewardModelTarget(provider, selected) {
  const models = Array.isArray(provider?.models) ? provider.models : [];
  const first = typeof models[0] === 'string' ? models[0] : models[0]?.id;
  const model = String(selected || '').trim() || String(provider?.model || '').trim() || String(first || '').trim();
  const entry = models.find(row => row?.id === model);
  return { model, nonChat: stewardNonChatKind(entry) };
}

// U14 走查：Provider/Claude 端点预设的 label 是后端 05-claude-engine.js 里的字面量（不过 i18n
// 管线），其中几条带中文描述（"自定义 (OpenAI 兼容 / 内网自建)"／本机模型这几处）
// 在 en-US 下仍会照原样露出。不改后端（硬约束：app/src 之外也不轻易碰它），前端按 preset id 查一份
// 可选的翻译键（provider.preset.<id>.label / claudeEndpoint.preset.<id>.label），命中就替换显示，
// 查不到（没有对应翻译键）就照旧显示服务端给的 label。
// provider-settings.js 与 onboarding-wizard.js 的预设卡片/下拉共用同一份查法。
function camelizePresetId(id) {
  return String(id || '').replace(/[-_](\w)/g, (_, c) => c.toUpperCase());
}
export function presetDisplayLabel(namespace, preset) {
  if (!preset) return '';
  const key = `${namespace}.preset.${camelizePresetId(preset.id)}.label`;
  const translated = t(key);
  return translated === `[${key}]` ? (preset.label || preset.id) : translated;
}

// 内置多智能体工作流模板(08-agent-runs.js 的 BUILTIN_AGENT_WORKFLOWS)的 title/description 是后端
// 字面量中文,不过 i18n 管线,en-US 下原样露出。同 presetDisplayLabel 的查法:只对 tpl.builtin===true
// 的模板按 id 查一份可选翻译键(agentWorkflow.template.<id>.title/.description),查不到就照旧显示服务端
// 给的字符串——个人/项目自建的工作流(source 非 builtin,哪怕 id 恰好撞了内置模板的 id)永远走服务端原文,
// 不会被这份翻译表意外接管。agent-workflows.js 的模板选择器、快速运行弹层、toast 与编辑器载入共用同一份查法。
export function workflowTemplateLabel(tpl) {
  if (!tpl) return { title: '', description: '' };
  if (!tpl.builtin) return { title: tpl.title || tpl.id || '', description: tpl.description || '' };
  const titleKey = `agentWorkflow.template.${tpl.id}.title`;
  const descKey = `agentWorkflow.template.${tpl.id}.description`;
  const translatedTitle = t(titleKey);
  const translatedDesc = t(descKey);
  return {
    title: translatedTitle === `[${titleKey}]` ? (tpl.title || tpl.id || '') : translatedTitle,
    description: translatedDesc === `[${descKey}]` ? (tpl.description || '') : translatedDesc,
  };
}

// W6 设置重组：键序无关的 JSON（两份配置「是不是同一个值」只看内容，不看服务端与浏览器谁先写了哪个键）。
export function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).filter(key => value[key] !== undefined).sort()
      .map(key => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  }
  return value === undefined ? 'null' : JSON.stringify(value);
}

// W6（设置重组，修「草稿过期会回滚」）：服务商卡片的草稿与别处写口的三方合并。纯函数，不改入参。
//   base  = 草稿上一次与配置对齐时的那份 providers；draft = 用户正在编辑的那份；next = 配置的最新值。
// 逐条服务商、逐个字段：用户没动过的字段（draft 与 base 一样）跟着 next 走，动过的留用户的 —— 线程头「设为新任务
// 默认」、推理强度、删模型行、管家改配置这些写口改掉的字段，不会再被一份旧草稿整份盖回去。
//   · 草稿里新加的（base 没有）原样保留；草稿里删掉的（base 有、draft 没有）不再补回来；
//   · 别处删掉的（base 有、next 没有）：用户没动过就跟着删，动过就留着（以用户手上的为准）；
//   · 别处新加的（base 与 draft 都没有）补在末尾；
//   · serverOwned(p) 为真的条目（toolbox- 自动接入的）一律照 next，用户改不了、也撤不掉。
// 返回 { providers, changed }：changed = 合出来的与 draft 不是同一个值。
export function rebaseProvidersDraft(base, draft, next, { serverOwned = () => false } = {}) {
  const list = value => (Array.isArray(value) ? value : []);
  const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
  const same = (a, b) => canonicalJson(a) === canonicalJson(b);
  const byId = value => new Map(list(value).filter(p => p && typeof p === 'object' && p.id).map(p => [String(p.id), p]));
  const baseById = byId(base);
  const nextById = byId(next);
  const out = [];
  const seen = new Set();
  for (const item of list(draft)) {
    if (!item || typeof item !== 'object' || !item.id) { out.push(clone(item)); continue; }
    const id = String(item.id);
    seen.add(id);
    const fresh = nextById.get(id);
    const was = baseById.get(id);
    if (serverOwned(item)) { if (fresh) out.push(clone(fresh)); continue; }
    if (!was) { out.push(clone(item)); continue; }
    if (!fresh) { if (!same(item, was)) out.push(clone(item)); continue; }
    const merged = {};
    for (const key of new Set([...Object.keys(was), ...Object.keys(item), ...Object.keys(fresh)])) {
      // A local picture choice and the snapshot checked on save belong together.
      const edited = key === 'visionNow' ? item.vision !== was.vision : !same(item[key], was[key]);
      let pick = edited ? item[key] : fresh[key];
      // Which levels a model has is said model by model: two windows may each have spoken of another one.
      if (key === 'effortChoices' && edited) {
        const [old, mine, now] = [was[key] || {}, item[key] || {}, fresh[key] || {}], models = new Set([...Object.keys(mine), ...Object.keys(now)]);
        const all = [...models].map(id => [id, same(mine[id], old[id]) ? now[id] : mine[id]]).filter(([, levels]) => levels !== undefined);
        pick = all.length ? Object.fromEntries(all) : undefined;
      }
      if (pick !== undefined) merged[key] = clone(pick);
    }
    out.push(merged);
  }
  for (const [id, fresh] of nextById) {
    if (seen.has(id)) continue;
    if (baseById.has(id) && !serverOwned(fresh)) continue;
    out.push(clone(fresh));
  }
  return { providers: out, changed: !same(out, draft) };
}

// The page is drawn before its settings are there. Whoever saves something that is built from them (a list, a map, a folder) waits
// for settingsRead() first: built from nothing, it would replace what is stored. It gives null when they are there.
// `saved`: a change was saved, and its answer brought all settings. `read`: asks for the status and puts it into the state.
export function createSettingsGate({ state, saved, read, fill }) {
  let reading = null, drawn = false;
  const settingsUnread = () => !state.status?.config && !saved();
  function refreshStatus() {
    const run = read(), done = () => { if (reading === run) reading = null; };
    reading = run; run.then(done, done);
    return run;
  }
  const settingsRead = () => (settingsUnread() ? reading || refreshStatus() : null);
  // A change to one service says which field it is (providerChange), so it takes nothing else along.
  function builtOnNothing(patch) {
    if (!settingsUnread() || !Object.entries(patch).some(([key, value]) => value && typeof value === 'object' && key !== 'providerChange')) return false;
    settingsRead().catch(() => {});   // so that the next attempt goes through
    return true;
  }
  // The fields of the page show the stored settings only once `fill` has drawn them from settings that had been read. A save ends
  // "unread" but draws nothing: fillPageOnce draws then, or a group of fields would still be saved with empty neighbours.
  const pageDrawn = () => { if (!settingsUnread()) drawn = true; };
  // For a group that is about to be saved. Read but never drawn (drawing failed once): draw now; this change is refused, the next goes.
  const pageFilled = () => { if (drawn) return true; if (!settingsUnread()) fillPageOnce(); return false; };
  function fillPageOnce() {
    if (drawn) return;
    try { fill(); } catch (error) { console.warn('[settings] filling the page failed', error); }
  }
  return { settingsUnread, refreshStatus, settingsRead, builtOnNothing, pageDrawn, pageFilled, fillPageOnce };
}

// 体验走查 #12:线程头下面那一行。专业模式照旧印整条工作目录;普通模式只说「在「文件夹名」里干活」——
// 整条路径（常常是一长串临时目录）对非程序员是噪声,留在悬停提示里,要看的人一指就有。
export function paintSessionMeta(node, session) {
  if (!node) return;
  const cwd = session && typeof session.cwd === 'string' ? session.cwd : '';
  const plain = document.documentElement.getAttribute('data-ui-mode') === 'simple';
  const name = cwd ? fileBasename(cwd.replace(/[\\/]+$/, '')) : '';
  node.textContent = plain && name ? t('session.meta.folder', { name }) : cwd;
  node.title = cwd;
}
