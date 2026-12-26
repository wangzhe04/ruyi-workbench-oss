'use strict';

// Static regression contract for three UI-thread stalls reported in long/multi-agent turns.
const { readFrontendSrc } = require('./read-frontend-src.js');
const src = readFrontendSrc();
let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail++; console.log('FAIL ' + label); }
};
function fnBody(name, cap = 8000) {
  const i = src.indexOf(`function ${name}(`); if (i < 0) return '';
  const next = src.indexOf('\nfunction ', i + 1);
  return src.slice(i, next > i ? Math.min(next, i + cap) : i + cap);
}

// 正文与思考只添不重画、回来时按段重放、秒表收尾、长答案的纯文本兜底、重放日志的淘汰:unit/turn-while-it-runs.test.js 看着真页面断言。
const deliver = fnBody('deliverAgentRuns');
ok(deliver.includes('if (activeTurns.has(sid)) return;'), 'workflow polling never replaces a live chat message tree');

ok(src.includes('MESSAGE_WINDOW_RENDER_BUDGET') && src.includes('weightedMessageTailStart(msgs'), 'history window is bounded by content weight as well as row count');
const highlight = fnBody('highlightIn') + fnBody('highlightCodeBlock');   // 单块高亮拆成 highlightCodeBlock(长会话屏外懒高亮共用)
ok(highlight.includes('requestIdleCallback') && highlight.includes('block.textContent.length > 16_000'), 'large code highlighting is skipped/batched through idle slices');

if (fail) { console.log(`\nSTREAMING RESPONSIVENESS STATIC E2E: FAIL (${fail})`); process.exitCode = 1; }
else console.log('\nSTREAMING RESPONSIVENESS STATIC E2E: ALL PASS');
