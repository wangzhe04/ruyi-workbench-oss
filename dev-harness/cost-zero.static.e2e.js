#!/usr/bin/env node
'use strict';

// 4.0：页面上任何地方都不印金额，也没有按金额的上限、预算与单价（用量只有 token 与回合数）。
// 这条红线从 121 波 K6a 起先锁管家视角与线程头（34 号文 §7.2）；4.0 去掉了「用量」页签与设置里最后几处，于是整张 index.html 一起扫。
//
// 判据：`¥`／`$` 后跟数字／「费用」「花费」／独立词 `cost`（不区分大小写）在这些文件里只允许出现在描述规则本身的
// 注释里（「不印费用」这类）。命中行不在白名单 = 红。`js/steward-board.js` 不扫：它的命中全是同类注释。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'ruyi-workbench', 'app', 'public');
const read = relative => fs.readFileSync(path.join(PUBLIC, ...relative.split('/')), 'utf8');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

// 四类字面量之一命中即算「印钱」候选行。
const MONEY_RE = /¥|\$[0-9]|费用|花费|(?<![A-Za-z])cost(?![A-Za-z])/i;

// 白名单：命中行里只要包含以下任一子串，就判定为「不是真的在印钱」，允许存活。
const ALLOW_SUBSTRINGS = [
  '不印',              // 注释：说明「这里不印费用/金额」
  "case 'steward_cost':",   // 4.0 以前的定时记录里的原因代号，只用来选一句不谈钱的话
];

function scanFile(relativePath, content) {
  const hits = [];
  const lines = content.split(/\r?\n/);
  lines.forEach((line, idx) => {
    if (!MONEY_RE.test(line)) return;
    if (ALLOW_SUBSTRINGS.some(allowed => line.includes(allowed))) return;
    hits.push({ line: idx + 1, text: line.trim().slice(0, 160) });
  });
  return hits;
}

const FILES = [
  ['index.html', read('index.html')],
  ['js/quiet-card.js', read('js/quiet-card.js')],
  ['js/thread-head.js', read('js/thread-head.js')],
  ['js/notify-policy.js', read('js/notify-policy.js')],
  ['js/model-menu.js', read('js/model-menu.js')],
  ['js/steward-drawer.js', read('js/steward-drawer.js')],
  ['js/rail-pocket.js', read('js/rail-pocket.js')],
  ...['usage-dashboard', 'steward-away', 'steward-settings', 'settings-catalog', 'provider-settings', 'look-settings', 'look-settings-lines', 'look-side', 'turn-activity', 'thread-facts']
    .map(name => ['js/' + name + '.js', read('js/' + name + '.js')]),
];

let totalHits = 0;
for (const [name, content] of FILES) {
  const hits = scanFile(name, content);
  totalHits += hits.length;
  ok(hits.length === 0,
    `A ${name} 零白名单外命中` + (hits.length ? `（实测 ${hits.length} 处：${hits.map(h => `L${h.line} "${h.text}"`).join(' | ')}）` : ''));
}
ok(totalHits === 0, `B ${FILES.length} 个文件合计零白名单外命中（哪里都不印金额）`);

// 反向验证的判据本身要能被拉红：往其中一个文件塞一句真的印钱的话，正则必须逮到、且不在白名单里。
const poison = '本条待决预计花费 ¥12.50，请确认';
ok(MONEY_RE.test(poison) && !ALLOW_SUBSTRINGS.some(a => poison.includes(a)),
  'C 判据本身可拉红（毒丸句命中正则且不落在白名单里，用于反向验证：临时把它塞进 thread-head.js 应转红，见交付报告）');

// 两份界面文案里没有带币种符号的字，也没有让人填钱的格子；「用量」页签还在。
for (const lang of ['zh-CN', 'en-US']) {
  const amounts = Object.entries(JSON.parse(read(`locales/${lang}.json`))).filter(([, text]) => /[¥€£]|\$[0-9]|\b(?:USD|CNY)\b/.test(text)).map(([key]) => key);
  ok(amounts.length === 0, `D ${lang} 的文案里没有金额（${amounts.join(',') || '零命中'}）`);
}
ok(read('index.html').includes('<section class="tool-section" id="tab-usage">'), 'E 「用量」页签仍在');

console.log(fail === 0 ? `ALL PASS (${FILES.length + 5} checks)` : `FAIL x${fail}`);
process.exit(fail === 0 ? 0 : 1);
