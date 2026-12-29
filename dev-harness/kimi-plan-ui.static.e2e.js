'use strict';

// UI-only regression: the plan snapshots that Kimi Code left in old threads are still drawn (plan 167: the program itself is not
// started any more). The page's own renderer on a small DOM (lib/answer-page.js), without a browser, a server or credentials.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { functionBlock } = require('./lib/source-slice.js');
const { answerPage } = require('./lib/answer-page.js');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const navigationSource = read('ruyi-workbench/app/public/js/navigation-controls.js');
const zh = JSON.parse(read('ruyi-workbench/app/public/locales/zh-CN.json'));
const en = JSON.parse(read('ruyi-workbench/app/public/locales/en-US.json'));

// ENGINEERING-SPEC §11.1：Kimi 的思考强度候选搬进了前端 Agent CLI 登记表（值在文件末尾按运行时断言）。
// 这里只钉结构：模型菜单的强度下拉按【全局】config.agentCliType 问登记表那一行的 thinkingEfforts。
{
  const effortControl = functionBlock(navigationSource, 'appendEffortControl');
  assert.ok(effortControl.length > 200, 'appendEffortControl sliced');
  assert.match(effortControl, /agentCliMeta\(offeredAgentCli\(state\.config\?\.agentCliType\)\)\.thinkingEfforts/);
}
for (const key of ['plan.kimiSnapshot.heading', 'plan.kimiSnapshot.path', 'narrative.status.snapshot', 'narrative.status.removed']) {
  assert.ok(zh[key] && en[key], `locale key ${key}`);
}

// A plan that waits for the person (three buttons, a line at the input box): unit/turn-while-it-runs.test.js.
(async () => {
  const page = await answerPage(), plan = more => ({ type: 'plan', planId: 'kimi-plan-static', readOnly: true, source: 'kimi-acp', ...more });
  const drawn = (...segments) => page.renderStaticMessage({ role: 'assistant', content: '', segments }, 'message-1', 'sig-1');
  // The thread accepts persisted readOnly Kimi segments, replaces duplicate snapshots, and never marks them pending.
  const row = drawn({ type: 'text', text: 'before' }, plan({ markdown: 'v1', status: 'snapshot', path: 'plan.md' }), plan({ markdown: 'v2', status: 'snapshot', path: 'plan-v2.md' }), plan({ status: 'removed' }));
  const cards = row.querySelectorAll('.kimi-plan-snapshot'), pill = cards[0].querySelector('.narrative-state-pill');
  assert.strictEqual(cards.length, 1, 'static duplicate planId does not stack');
  assert.strictEqual(cards[0].dataset.status, 'removed', 'static replay applies removed state');
  assert.match(pill.className, /state-removed/);
  assert.strictEqual(pill.textContent, zh['narrative.status.removed'], 'never pending');
  assert.strictEqual(cards[0].querySelectorAll('button').length, 0, 'static snapshot has no approval buttons');
  assert.match(cards[0].querySelector('.plan-card-body').textContent, /v2/, 'static removal without markdown preserves snapshot');
  assert.match(cards[0].querySelector('.kimi-plan-snapshot-path').textContent, /plan-v2\.md/, 'static removal without path preserves path');

  const huge = 'x'.repeat(120000), large = drawn(plan({ planId: 'large', markdown: huge, status: 'snapshot' })).querySelector('.plan-card-body');
  assert.ok(large.classList.contains('plain'), 'static large snapshot uses plain-text fallback');
  assert.strictEqual(large.textContent.length, huge.length, 'static large snapshot preserves bounded raw text');

  // 3.4：Kimi Code 停用，没有思考强度可选；它的计划快照照旧画（上面那些）。
  const registry = await page.load('agent-cli-registry.js');
  assert.deepStrictEqual([...registry.agentCliMeta('kimi').thinkingEfforts], [''], 'a retired program offers no thinking effort');
  console.log('KIMI PLAN UI STATIC E2E: ALL PASS');
})().catch(error => { console.error(error); process.exit(1); });
