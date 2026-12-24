'use strict';
// Writing to a member of a working crew with an input method (Chinese, Japanese ...): the crew reports every two seconds,
// and rebuilding the box in the middle of a syllable would break the word off and leave its letters behind.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-in-memory');

const page = installPage();
const { document } = page;
const crew = steps => [{ id: 'run', status: 'running', live: true, title: 'Crew', messages: [], taskPool: [],
  nodes: [{ id: 'writer', status: 'running', engine: 'openai', task: 'Write', progress: [] }, { id: 'reader', status: 'running', engine: 'openai', task: 'Read', iters: steps, maxIters: 90 }] }];
const box = () => document.getElementById('wbSteerInput');
const event = (node, type) => node.dispatchEvent(new page.Event(type, { bubbles: true }));

async function open() {
  document.body.replaceChildren();
  for (const [tag, id] of [['div', 'wbOverview'], ['div', 'wbRunbar'], ['div', 'wbUsage'], ['div', 'wbSide'], ['div', 'workbenchView'], ['button', 'mainViewTabCanvas'], ['div', 'toastTray']]) page.add(tag, id);
  page.add('div', 'wbCanvasWrap', '', page.add('div', '', 'wb-main'));
  const { state } = await page.load('state.js'); state.currentSession = { id: 's' };
  const { createWorkbenchDomain } = await page.load('workbench.js'), i18n = await page.load('i18n.js');
  await i18n.setLocale('en-US'); localStorage.setItem('wcw.mainView', 'canvas');
  const domain = createWorkbenchDomain();
  domain.wbOnRuns(crew(1)); domain.restoreMainView();
  const member = document.querySelector('#wbCanvasWrap [data-node-id="writer"]') || document.querySelectorAll('#wbCanvasWrap .wb-node')[0];
  member.click(); await page.wait(5);
  assert.ok(box(), 'the box for a message to this member is open');
  box().focus();
  return domain;
}

test('a report of the crew does not rebuild the box while a word is being composed; it is drawn afterwards', async () => {
  const domain = await open(), input = box();
  event(input, 'compositionstart'); input.value = 'ni hao'; event(input, 'input');
  domain.wbOnRuns(crew(2)); domain.wbOnRuns(crew(3));
  assert.equal(box(), input, 'the same box, still being written in');
  assert.equal(document.activeElement, input);
  input.value = '你好'; event(input, 'compositionend'); event(input, 'input'); await page.wait(5);
  assert.notEqual(box(), input, 'the report that waited is drawn');
  assert.deepEqual([box().value, document.activeElement], ['你好', box()]);
  const next = box(); domain.wbOnRuns(crew(4));
  assert.notEqual(box(), next, 'without composing it is drawn at once, as before');
  assert.equal(box().value, '你好');
});

test('leaving the box ends the waiting too', async () => {
  const domain = await open(), input = box();
  event(input, 'compositionstart'); domain.wbOnRuns(crew(5));
  assert.equal(box(), input);
  input.blur(); event(input, 'blur'); await page.wait(5);
  assert.notEqual(box(), input);
});
