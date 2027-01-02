'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

test('Short, complete opening sentences in both languages', async () => {
  const { openingWords } = await import('../../ruyi-workbench/app/public/js/look-answers.js');
  assert.equal(openingWords('三张表都合好了。下边是明细。'), '三张表都合好了。');
  assert.equal(openingWords('好的。已经写好了。再看一遍。'), '好的。已经写好了。');
  assert.equal(openingWords('Done. I saved 3.2 MB. Details follow.'), 'Done. I saved 3.2 MB.');
  assert.equal(openingWords('Sales rose by 0.4%. More.'), 'Sales rose by 0.4%.');
  assert.equal(openingWords('文'.repeat(29) + '。'), '文'.repeat(29) + '。');
  assert.equal(openingWords('a'.repeat(59) + '.'), 'a'.repeat(59) + '.');
  for (const long of ['文'.repeat(30) + '。', 'a'.repeat(60) + '.', 'Incomplete', '是。未完', 'OK.\nOne more.', '']) assert.equal(openingWords(long), '');
});

test('Opening words stop at a complete sentence including its closing punctuation', async () => {
  const { openingWords } = await import('../../ruyi-workbench/app/public/js/look-answers.js');
  const examples = [
    ['I updated the config (e.g. theme and locale) for you.', 'I updated the config (e.g. theme and locale) for you.'],
    ['Updated the files, e.g. ', ''], // The next node is inline code.
    ['Updated the files, e.g. `app.js` and `next.css`.', ''],
    ['I checked the logs, i.e. both files. More.', 'I checked the logs, i.e. both files.'],
    ['Labels, flags, etc. are ready. More.', 'Labels, flags, etc. are ready.'],
    ['Fixed issue No. 42 in the parser. Next.', 'Fixed issue No. 42 in the parser.'],
    ['Compare local vs. remote files. More.', 'Compare local vs. remote files.'],
    ['Read the field Dr. before saving.', 'Read the field Dr. before saving.'],
    ['The value is A. See the chart.', 'The value is A. See the chart.'],
    ['Done. Fixed No. 42. Next.', 'Done. Fixed No. 42.'],
    ['Checking the logs... found two issues.', 'Checking the logs... found two issues.'],
    ['Checking the logs . . . found two issues.', 'Checking the logs . . . found two issues.'],
    ['Checking the logs...', ''], ['正在检查日志……', ''], ['正在检查日志。。。', ''],
    ['结果是：“已经修复完成。”接下来运行测试。', '结果是：“已经修复完成。”'],
    ['「修正しました。」続けて確認してください。', '「修正しました。」'],
    ['已核对（详见《报告。》）继续。', '已核对（详见《报告。》）'],
    ['The reply was “Ready!” Next.', 'The reply was “Ready!”'],
    ['“All changes saved.” is ', ''],
    ['The reply was "Ready!" but ' + 'x'.repeat(40) + '.', ''],
    ['版本号为 3.5，修复了 No. 42。下一步。', '版本号为 3.5，修复了 No. 42。'],
    ['文'.repeat(29) + '。”', ''], ['A long description, e.g. ' + 'x'.repeat(40) + '.', ''],
  ];
  for (const [text, lead] of examples) assert.equal(openingWords(text), lead, text);
});

for (const claim of ['“All changes saved.” is incorrect.', 'Click “Delete all?” only to erase the entire folder.']) {
  test('Opening words keep the qualification in ' + claim, async () => {
    const { openingWords } = await import('../../ruyi-workbench/app/public/js/look-answers.js');
    assert.equal(openingWords(claim + ' More.'), claim);
  });
}

test('a run of refusals keeps every decision and stops at another command, reason or interruption', async () => {
  const { add, load } = installPage(), { furnishAnswers, quietLive, presentMessage } = await load('look-answers.js'), { createMoves } = await load('look-moves.js');
  const { t, tCount, setLocale } = await load('i18n.js'), { el } = await load('util.js'), { createStateCards } = await load('turn-pieces.js');
  await setLocale('en-US');
  const { narrativeSemanticCard } = createStateCards({ el, t, tCount, humanizeToolName: () => 'Run command' });
  const box = add('div', 'messages', 'messages'), row = add('article', '', 'message assistant', box), main = add('div', '', 'msg-main', row);
  const deny = (command, note = 'denied by user') => main.append(narrativeSemanticCard({ type: 'permission', status: 'denied', toolName: 'run', input: { command }, note, requestId: String(main.children.length) }));
  deny('one'); deny('one'); deny('one'); deny('two'); deny('two', 'permission prompt timed out');
  add('p', '', 'bubble', main); deny('two', 'permission prompt timed out');
  const original = [...main.children], moves = createMoves();
  try {
    row.dataset.turnOf = 'live';
    furnishAnswers(moves); quietLive(main);
    const live = main.querySelector('.look-live-refusals');
    assert.equal(live?.getAttribute('aria-expanded'), 'false');
    assert.equal(main.querySelectorAll('[data-look-refused]').length, 3);
    live.click();
    assert.equal(live.getAttribute('aria-expanded'), 'true');
    assert.equal(main.querySelectorAll('[data-look-refused]').length, 0);
    presentMessage(row);
    assert.equal(main.querySelector('.look-live-refusals'), null);
    const groups = main.querySelectorAll('.look-refusals'); assert.equal(groups.length, 1);
    assert.match(groups[0].querySelector('summary').textContent, /Run command.*refused 3 times/);
    groups[0].open = true;
    assert.deepEqual([...groups[0].querySelectorAll('.narrative-permission')].map(n => n.dataset.segmentKey), ['0','1','2']);
  } finally { moves.back(); }
  assert.ok(original.every((node, i) => main.children[i] === node));
  box.remove();
});

test('The transcript keeps the journal actions and restores the original nodes when the look is turned off', async () => {
  const page = installPage();
  const { add, load } = page;
  const { furnishAnswers, presentMessage, presentTranscript, openAnswer, placeActivity } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { setLocale, t } = await load('i18n.js');
  await setLocale('en-US');
  const domain = createSessionExperienceDomain({ openChangeDiff() {} });
  const box = add('div', 'messages', 'messages');
  const steward = add('div', 'stewardAbove', 'look-above');
  const above = add('div', '', 'look-above');
  const row = add('article', '', 'message assistant', box);
  const main = add('div', '', 'msg-main', row);
  const tool = add('details', '', 'tool-card', main);
  add('details', '', 'tc-detail', tool).open = true;
  const bubble = add('div', '', 'bubble md', main);
  const p = add('p', '', '', bubble);
  const words = 'The data is ready. More details.';
  p.append(words);
  const link = add('a', '', '', p);
  const card = domain.turnSummaryCard({ turnSeq: 7, commands: 1,
    filesChanged: [
      { path: 'C:/a/old.txt', op: 'modify', revertible: true, entrySeq: 1 },
      { path: 'C:/a/one.txt', op: 'create', revertible: true, entrySeq: 2 },
      { path: 'C:/a/two.xlsx', op: 'create', reverted: true },
      { path: 'C:/a/gone.txt', op: 'delete', revertible: false },
    ] }, 'test');
  main.append(card);
  const bar = add('div', '', 'msg-actions', main);
  add('button', '', '', bar).textContent = 'Copy';
  const plain = add('button', '', '', add('details', '', 'privacy-copy-options', bar));
  plain.textContent = t('privacy.copy.plain');
  let copied = 0;
  plain.onclick = () => copied++;
  const original = card.querySelectorAll('.turn-summary-file');
  const undo = original[1].querySelector('button.ts-undo');
  const moves = createMoves();
  furnishAnswers(moves);
  try {
    presentMessage(row);
    assert.equal(p.textContent, words);
    assert.equal(p.querySelector('.look-lead').textContent, 'The data is ready.');
    assert.equal(p.querySelector('a'), link);
    const steps = main.querySelector('.look-progress button');
    assert.ok('lookStep' in tool.dataset, 'the card of the turn is out of sight');
    assert.equal(main.querySelector('.look-steps'), null, 'the list is only made when somebody asks for it');
    steps.click();
    assert.equal(tool.parentNode.parentNode, main.querySelector('.look-steps'));
    assert.equal(document.getElementById(steps.getAttribute('aria-controls')), main.querySelector('.look-steps'));
    page.fire(steps, 'keydown', { key: 'Escape' });
    assert.equal(main.querySelector('.look-steps').hidden, true);
    assert.equal(document.activeElement, steps);
    assert.equal(main.querySelectorAll('.look-more').length, 1);
    const more = main.querySelector('.look-more');
    more.click();
    const option = document.querySelector('.look-answer-menu button');
    assert.equal(option.textContent, plain.textContent);
    option.click();
    assert.equal(copied, 1);
    assert.equal(document.activeElement, more);
    assert.equal(card.querySelector('.turn-summary-body').hidden, false);
    assert.equal(card.lastElementChild, card.querySelector('.turn-summary-head'));
    assert.equal(card.querySelector('.look-command').textContent, '1 command · ' + t('changes.commandNotRevertible'));
    assert.equal(card.querySelectorAll('.look-made .turn-summary-file').length, 2);
    assert.equal(card.querySelectorAll('.look-changes .turn-summary-file').length, 2);
    assert.equal(card.querySelector('.look-made button.ts-undo'), undo);
    assert.equal(card.querySelector('.look-made .ts-op').textContent, t('changes.create'));
    assert.equal(card.querySelector('.ts-undo-all').textContent, t('look.answer.undoRecorded'));
    assert.equal(original[2].querySelector('.ts-file-action'), null);
    assert.equal(original[3].querySelector('button.ts-undo'), null);
    assert.equal(original[2].querySelector('.look-ext').textContent, 'xlsx');
    assert.ok(original[1].querySelector('.look-file-details .ts-diff'));
    assert.ok(original[0].querySelector('.ts-file-actions .ts-diff'));
    const list = card.querySelector('.look-changes'), name = original[0].querySelector('.look-filename');
    list.open = true;
    name.click();
    page.fire(name, 'keydown', { key: 'Escape' });
    assert.equal(name.getAttribute('aria-expanded'), 'false');
    assert.equal(list.open, true);
    page.fire(name, 'keydown', { key: 'Escape' });
    assert.equal(list.open, false);
    assert.equal(document.activeElement, list.firstElementChild);
    original[1].querySelector('.ts-diff').remove();
    original[1].querySelectorAll('.ts-file-action').forEach(button => button.remove());
    Object.defineProperty(box, 'scrollHeight', { value: 1400 });
    box.clientHeight = 600;
    box.scrollTop = 800;
    page.rect = node => ({ top: node === row ? -780 : node === bubble ? -591 : 0, height: 32 });
    let released = 0;
    assert.equal(openAnswer(box, () => released++), true);
    assert.equal(box.scrollTop, 171);
    assert.equal(released, 1);
    const notice = add('article', '', 'message system', box);
    assert.equal(openAnswer(box, () => released++), false, 'a later folder notice stays in view');
    notice.remove();
    box.clientHeight = 1360;
    page.rect = () => ({ top: 0, height: 32 });
    assert.equal(openAnswer(box, () => released++), true);
    assert.equal(box.scrollTop, 0);
    box.clientHeight = 600;
    page.rect = node => ({ top: node === bubble ? 880 : 0, height: 32 });
    assert.equal(openAnswer(box, () => released++), false);
    for (const [state, label] of [['turn-stopped', 'Stopped after 1 step'], ['error-card', '1 step'], ['state-pending', '1 step'], ['tc-status err', '1 step · 1 did not work']]) {
      const other = add('article', '', 'message assistant', box);
      const host = add('div', '', 'msg-main', other);
      const step = add('details', '', 'tool-card', host);
      add('span', '', state, state.startsWith('tc-') ? step : host);
      presentMessage(other);
      assert.equal(host.querySelector('.look-progress button').textContent, label);
      assert.equal(host.querySelector('[data-mark="done"]'), null);
    }
    const live = add('article', '', 'message assistant live-turn', box);
    const host = add('div', '', 'msg-main', live);
    const activity = add('div', 'turnActivityBar', 'turn-activity', above);
    const dot = add('span', '', 'ta-dot', activity);
    const text = add('span', '', 'ta-text', activity);
    let opens = 0;
    add('button', 'lookProcessBtn').onclick = () => opens++;
    const clock = add('span', '', 'ta-parts', activity);
    const view = { action: 'Writing', text: 'Writing 47s' };
    placeActivity(activity, host, { turnActive: true, turnElapsedMs: 47000, phase: 'calling_tool', stepIndex: 3 }, view);
    assert.equal(host.firstElementChild, activity);
    assert.equal(view.head, 'Step 3 Writing');
    assert.equal(dot.dataset.mark, 'run');
    assert.equal(clock.dataset.elapsed, '47 s', 'as the right side says it');
    activity.querySelector('.look-running').click();
    assert.equal(opens, 1);
    placeActivity(activity, host, { turnActive: true }, { folder: { name: 'work' } });
    assert.equal(text.parentElement, activity);
    assert.equal(activity.querySelector('.look-running'), null);
    placeActivity(activity, host, { turnActive: true }, view);
    assert.equal(activity.querySelectorAll('.look-running').length, 1);
    assert.equal(openAnswer(box, () => released++), false);
    live.remove();
    presentTranscript(box);
    assert.equal(document.getElementById('turnActivityBar'), activity);
    assert.equal(activity.parentNode, above);
    placeActivity(activity, add('div', '', 'msg-main', steward), { turnActive: true }, view);
    assert.equal(activity.parentNode, above);
    assert.equal(text.parentElement, activity);
    assert.equal(clock.dataset.elapsed, undefined);
    const restricted = domain.turnSummaryCard({ turnSeq: 8, filesChanged: [
      { path: 'C:/a/partial.md', op: 'modify', revertible: true, entrySeq: 2 }
    ] }, 'test');
    const limited = restricted.querySelector('.ts-undo-all');
    limited.textContent = 'Only recorded edits';
    const limitedRow = add('article', '', 'message assistant', box);
    add('div', '', 'msg-main', limitedRow).append(restricted);
    presentMessage(limitedRow);
    assert.equal(limited.textContent, 'Only recorded edits');
  } finally { moves.back(); }
  assert.equal(p.textContent, words);
  assert.equal(main.querySelector('.look-more'), null);
  assert.equal(bar.parentNode, main);
  assert.equal(card.firstElementChild, card.querySelector('.turn-summary-head'));
  assert.equal(original[1].querySelector('.ts-file-action, .ts-diff'), null);
  assert.equal(card.querySelector('.turn-summary-body').hidden, true);
  assert.equal(card.querySelector('button.ts-undo-all').textContent, t('changes.revertTurn'));
  assert.ok(original.every((file, i) => file === card.querySelectorAll('.turn-summary-file')[i]));
});

async function answerFixture(context, role = 'assistant', options) {
  const page = installPage(options);
  const { add, load } = page;
  const { furnishAnswers } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const { setLocale, t, tCount } = await load('i18n.js');
  await setLocale('en-US');
  const moves = createMoves(), box = add('div', 'messages', 'messages');
  const main = add('div', '', 'msg-main', add('article', '', 'message ' + role, box));
  context.after(() => moves.back());
  return { ...page, main, box, t, tCount, show: () => furnishAnswers(moves) };
}

test('An abbreviation before inline code leaves the paragraph intact', async context => {
  const { add, main, show } = await answerFixture(context);
  const p = add('p', '', '', add('div', '', 'bubble md', main));
  p.append('Updated the files, e.g. ');
  const code = add('code', '', '', p);
  code.textContent = 'app.js';
  p.append(' and the stylesheet.');
  show();
  assert.equal(Boolean(p.querySelector('.look-lead')), false);
  assert.equal(p.querySelector('code'), code);
  assert.equal(p.textContent, 'Updated the files, e.g. app.js and the stylesheet.');
});

for (const mode of ['pro', 'simple']) test('Escape from tool input returns to a visible heading in ' + mode, async context => {
  const { load, main, show, fire, t, tCount } = await answerFixture(context);
  document.documentElement.dataset.uiMode = mode;
  const { createChatRenderPrimitives } = await load('chat-render-primitives.js');
  const { el } = await load('util.js'), { icon } = await load('icons.js');
  const { toolCard } = createChatRenderPrimitives({ el, icon, t, tCount, humanizeToolName: n => n });
  const card = toolCard({ name: 'file_read', input: { path: 'report.md' }, result: 'ready' }).d;
  main.append(card);
  show();
  const steps = main.querySelector('.look-progress button'), detail = card.querySelector('.tc-detail');
  const escape = () => fire(document.activeElement, 'keydown', { key: 'Escape' });
  steps.click();
  const row = main.querySelector('.look-step');
  assert.equal(row.getAttribute('aria-expanded'), 'true', 'the only step is open at once');
  assert.equal(card.open, true);
  detail.querySelector('.copy-code').focus();
  escape();
  assert.equal(detail.open, true);
  assert.equal(card.open, false);
  assert.equal(row.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, row);
  escape();
  assert.equal(steps.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, steps);
});

test('Opening a thread dismisses More and blocks Retry from the previous thread', async context => {
  const { add, load, main, box, show } = await answerFixture(context, 'user');
  const { createThreadOpening } = await load('thread-opening.js');
  const opening = createThreadOpening({ state: { currentSession: { id: 'a' } }, repaint() {} });
  context.after(() => opening.drop());
  const retry = add('button', '', '', add('div', '', 'msg-actions', main));
  let sends = 0;
  retry.textContent = 'Retry';
  retry.onclick = () => sends++;
  show();
  const more = main.querySelector('.look-more');
  more.click();
  const item = document.querySelector('.look-answer-menu button');
  opening.begin('b', 1);
  assert.equal(box.inert, true);
  assert.equal(more.getAttribute('aria-expanded'), 'false');
  assert.equal(item.isConnected, false);
  item.click();
  assert.equal(sends, 0);
  opening.drop();
  more.click();
  box.inert = true;
  document.querySelector('.look-answer-menu button').click();
  assert.equal(sends, 0);
  box.inert = false;
  more.click();
  retry.remove();
  document.querySelector('.look-answer-menu button').click();
  assert.equal(sends, 0);
});

test('A finished reading cannot restart from a stale Stop in More', async context => {
  const { add, load, main, show, t, button } = await answerFixture(context);
  const { readAloudButton, stopReading } = await load('read-aloud.js');
  const spoken = [];
  context.mock.timers.enable({ apis: ['setTimeout'] });
  globalThis.speechSynthesis = { getVoices: () => [{ voiceURI: 'local', lang: 'en', localService: true }], speak: u => spoken.push(u), cancel() {} };
  globalThis.SpeechSynthesisUtterance = class {};
  context.after(() => { stopReading(); delete globalThis.speechSynthesis; delete globalThis.SpeechSynthesisUtterance; });
  add('div', '', 'bubble plain', main).textContent = 'The report is ready.';
  const read = readAloudButton('answer');
  add('div', '', 'msg-actions', main).append(read);
  show();
  const more = main.querySelector('.look-more');
  more.click();
  button(t('readAloud.start'), document.querySelector('.look-answer-menu')).click();
  await Promise.resolve();
  context.mock.timers.tick(60);
  assert.equal(read.textContent, t('readAloud.stop'));
  more.click();
  spoken[0].onend();
  button(t('readAloud.stop'), document.querySelector('.look-answer-menu'))?.click();
  await Promise.resolve();
  context.mock.timers.tick(60);
  assert.equal(spoken.length, 1);
  assert.equal(read.textContent, t('readAloud.start'));
});

for (const [name, result, selector] of [
  ['powershell', { folderNote: { files: ['draft.txt'] } }, '[data-folder-note]'],
  ['web_fetch', { fromCache: true }, '[data-stale="cache"]'],
]) test('Collapsed steps retain the warning from ' + name, async context => {
  const { load, main, show, t, tCount } = await answerFixture(context);
  const { createChatRenderPrimitives } = await load('chat-render-primitives.js');
  const { el } = await load('util.js'), { icon } = await load('icons.js');
  const { toolCard } = createChatRenderPrimitives({ el, icon, t, tCount, humanizeToolName: n => n });
  const card = toolCard({ name, result }).d;
  main.append(card);
  show();
  await Promise.resolve();
  const warning = card.querySelector(selector);
  assert.ok(warning?.textContent);
  const visible = () => [...main.children].some(node => !node.hidden && !('lookStep' in node.dataset) && node.textContent.includes(warning.textContent));
  assert.ok(visible(), warning.textContent);
  const toggle = main.querySelector('.look-progress button');
  toggle.click();
  toggle.click();
  assert.ok(visible(), 'warning remains after collapsing again');
});

const stoppedStep = 'Stopped after 1 step', failedRun = '1 step · Failed', doneStep = 'Done, 1 step';
for (const [kind, status, expected] of [
  ['plan', 'cancelled', stoppedStep], ['plan', 'rejected', stoppedStep], ['plan', 'approved', doneStep],
  ['subagent', 'error', failedRun], ['subagent', 'cancelled', stoppedStep], ['subagent', 'done', doneStep],
  ['agent_workflow', 'failed', failedRun], ['agent_workflow', 'stopped', stoppedStep],
  ['agent_workflow', 'partial', failedRun],
  ['agent_workflow', 'background', '1 step'], ['agent_workflow', 'succeeded', doneStep],
]) test('The steps agree at turn end and on reopening for ' + kind + ' ' + status, async context => {
  const { add, load, t, box, main, show } = await answerFixture(context);
  const { el } = await load('util.js');
  const saved = add('div', '', 'msg-main', add('article', '', 'message assistant', box));
  const [live, stored] = [main, saved].map(host => {
    const narrative = add('div', '', 'turn-narrative', host);
    add('span', '', 'tc-status ok', add('details', '', 'tool-card', narrative));
    return narrative;
  });
  if (kind === 'plan') {
    const { createPlanCard } = await load('turn-plan.js');
    const card = createPlanCard({ el, t, renderMarkdown: s => s, highlightIn() {} });
    const plan = { planId: 'p', markdown: 'Check', status: 'pending' }, pending = card(plan);
    live.append(pending.card);
    pending.show(status);
    stored.append(card(status === 'cancelled' ? plan : { ...plan, status }, { over: true }).card);
  } else {
    const { createLiveCrew, createStoredCrew } = await load('turn-crew.js');
    const builder = (await load('turn-segments.js')).createTurnSegmentBuilder();
    const crew = createLiveCrew({ el, t }), turn = { narrative: live, helpers: new Map(), crews: new Map() };
    const helper = kind === 'subagent', hear = helper ? crew.handleSubagentEvent : crew.handleAgentWorkflowEvent;
    const start = { type: kind, id: 'a', state: 'start', task: 'Check', background: status === 'background' };
    const end = { type: kind, id: 'a', state: 'end', status, interrupted: status === 'cancelled', ok: status === 'done' };
    if (status === 'partial') Object.assign(end, { status: 'succeeded', succeeded: 1, rejected: 1 });
    for (const event of start.background ? [start] : [start, end]) { hear(event, turn); builder.consume(event); }
    crew.endCrew(turn);
    builder.finalizeAll();
    const copy = createStoredCrew({ el, t }).storedCrew({ segments: builder.snapshot(), records: [], tools: new Map(), over: true });
    stored.append(helper ? copy.helper(copy.flow[0]) : copy.team(copy.flow[0]));
  }
  for (const host of [live, stored]) add('p', '', '', add('div', '', 'bubble md', host)).append('The report is ready.');
  show();
  for (const host of [main, saved]) {
    assert.equal(host.querySelector('.look-progress button').textContent, expected);
    assert.equal(Boolean(host.querySelector('[data-mark="done"]')), expected === doneStep);
    assert.equal(Boolean(host.querySelector('.look-lead')), expected === doneStep);
  }
});

for (const view of ['live', 'stored']) test('A successful retry keeps the failed attempt in the ' + view + ' answer', async context => {
  const { add, load, t, main, show } = await answerFixture(context);
  const { el } = await load('util.js');
  const { createLiveCrew, createStoredCrew } = await load('turn-crew.js');
  const builder = (await load('turn-segments.js')).createTurnSegmentBuilder();
  const deps = { el, t, wrapPreWithCopy: pre => pre }, crew = createLiveCrew(deps);
  const turn = { narrative: main, helpers: new Map(), crews: new Map() };
  const run = { type: 'agent_workflow', id: 'run' }, task = { type: 'subagent', runId: 'run', agentKey: 'a', task: 'Check' };
  add('span', '', 'tc-status ok', add('details', '', 'tool-card', main));
  for (const event of [
    { ...run, state: 'start', nodeCount: 1 },
    { ...task, state: 'start', id: 'first' }, { ...task, state: 'end', id: 'first', ok: false, result: 'Timed out' },
    { ...run, state: 'node_retry', nodeId: 'a', attempt: 1, maxRetries: 1 },
    { ...task, state: 'start', id: 'second' }, { ...task, state: 'end', id: 'second', ok: true, result: 'Ready' },
    { ...run, state: 'node_end', nodeId: 'a', status: 'succeeded' },
    { ...run, state: 'end', status: 'succeeded', succeeded: 1, failed: 0 },
  ]) {
    if (view === 'stored') builder.consume(event);
    else if (event.type === 'subagent') crew.handleSubagentEvent(event, turn);
    else crew.handleAgentWorkflowEvent(event, turn);
  }
  if (view === 'stored') {
    builder.finalizeAll();
    const copy = createStoredCrew(deps).storedCrew({ segments: builder.snapshot(), records: [], tools: new Map(), over: true });
    main.append(copy.team(copy.flow[0]));
  } else crew.endCrew(turn);
  add('p', '', '', add('div', '', 'bubble md', main)).append('The report is ready.');
  show();
  assert.equal(main.querySelector('.sa-err .sa-result-text').textContent, 'Timed out');
  assert.equal(main.querySelector('.crew-card .sa-ok .sa-result-text').textContent, 'Ready');
  assert.equal(main.querySelector('.look-progress button').textContent, doneStep);
  assert.ok(main.querySelector('[data-mark="done"]'));
  assert.ok(main.querySelector('.look-lead'));
});

test('An expired question counts as a tool failure when the turn continues', async context => {
  const { add, load, t, tCount, main, show } = await answerFixture(context);
  const { el } = await load('util.js'), { icon } = await load('icons.js');
  const { createStateCards } = await load('turn-pieces.js');
  const { createChatRenderPrimitives } = await load('chat-render-primitives.js');
  const { toolCard } = createChatRenderPrimitives({ el, icon, t, tCount, humanizeToolName: n => n });
  const builder = (await load('turn-segments.js')).createTurnSegmentBuilder();
  builder.consume({ type: 'ask_user', questionId: 'q' });
  builder.consume({ type: 'question_answer', questionId: 'q', ok: false });
  main.append(toolCard({ name: 'request_user_input', input: {}, result: 'Timed out', isError: true }).d,
    createStateCards({ el, t }).narrativeQuestionCard(builder.snapshot()[0]),
    toolCard({ name: 'file_read', input: { path: 'report.md' }, result: 'Ready' }).d);
  add('p', '', '', add('div', '', 'bubble md', main)).append('The report is ready.');
  show();
  assert.ok(main.querySelector('.narrative-question .state-cancelled'));
  assert.equal(main.querySelector('.look-progress button').textContent, '2 steps · 1 did not work');
  assert.equal(Boolean(main.querySelector('[data-mark="done"]')), false);
  assert.ok(main.querySelector('.look-lead'), 'what was written after it is the answer');
});

for (const after of ['', 'The report is ready.']) test(`A step that failed ${after ? 'does not break an answer off that was written after it' : 'at the end breaks the answer off'}`, async context => {
  const { add, main, show } = await answerFixture(context);
  const say = words => add('p', '', '', add('div', '', 'bubble md', main)).append(words);
  say('Here is the plan.'); add('span', '', 'tc-status err', add('details', '', 'tool-card', main)); if (after) say(after);
  show();
  assert.equal(main.querySelector('.look-lead')?.textContent || '', after);
});

test('What was said between the steps of a finished turn is a line among the steps, and the answer stands alone', async context => {
  const { add, main, show } = await answerFixture(context);
  const say = (words, tag = 'p') => { const box = add('div', '', 'bubble md', main); add(tag, '', '', box).append(words); return box; };
  const step = () => add('span', '', 'tc-status ok', add('details', '', 'tool-card', main));
  const first = say('Let me look at the folder.'); step();
  const table = say('name | size', 'table'); step();
  const long = say('word '.repeat(40)); step();
  const answer = say('The three tables hold 120 orders, none of them twice, and sales went up by 0.4 percent.'); show();
  const hidden = node => node.hasAttribute('data-look-step');
  assert.deepEqual([first, table, long, answer].map(hidden), [true, false, false, false], 'only short, plain words go among the steps');
  assert.match(main.querySelector('.look-progress button').textContent, /3 steps/, 'they are no steps');
});

test('Without steps nothing that was said is put away', async context => {
  const { add, main, show } = await answerFixture(context);
  const say = words => { const box = add('div', '', 'bubble md', main); add('p', '', '', box).append(words); return box; };
  const first = say('First a short remark.'); say('Then the answer, which is a good deal longer than the remark.'); show();
  assert.equal(first.hasAttribute('data-look-step'), false); assert.equal(Boolean(main.querySelector('.look-progress')), false);
});

test('An answered question is read without the colon after its question mark, and nothing else in it is touched', async context => {
  const { load, main, t, show } = await answerFixture(context), { el } = await load('util.js'), { createStateCards } = await load('turn-pieces.js');
  const card = createStateCards({ el, t }).narrativeQuestionCard({ type: 'question', status: 'answered', questionId: 'q', questions: [{ prompt: 'Which day?' }], answerSummary: 'Which day?: as in a?: (?:b)' });
  main.append(card); const note = card.querySelector('.narrative-state-note'); assert.equal(note.textContent, 'Which day?: as in a?: (?:b)', 'the old look has it as it was');
  show(); assert.equal(note.textContent, 'Which day? as in a?: (?:b)');
  const given = createStateCards({ el, t }).narrativeQuestionCard({ type: 'question', status: 'answered', questionId: 'q', questions: [{ prompt: 'Which day?' }], answeredTo: 'Mail' });
  assert.equal(given.querySelector('.is-answer'), null, 'where only the service has the answer, the question stays in sight');
});

test('A cancelled helper with only reasoning to expand is stopped, without a tool count', async context => {
  const { add, load, t, main, show } = await answerFixture(context);
  const { el } = await load('util.js');
  const { createStoredCrew } = await load('turn-crew.js');
  const helper = { type: 'subagent', task: 'Check', status: 'cancelled' };
  const crew = createStoredCrew({ el, t }).storedCrew({ segments: [helper], records: [], over: true });
  add('details', '', 'thinking', main);
  main.append(crew.helper(helper));
  show();
  assert.equal(main.querySelector('.look-progress button').textContent, 'Reasoning · Stopped');
});

test('Refused command calls keep a neutral count and the undo limit', async context => {
  const { add, load, main, show, t, tCount } = await answerFixture(context);
  const { turnSummaryCard } = (await load('session-experience.js')).createSessionExperienceDomain();
  add('span', '', 'tc-status err', add('details', '', 'tool-card', main));
  add('p', '', '', add('div', '', 'bubble md', main)).append('The report is ready.');
  const card = turnSummaryCard({ commands: 2, turnSeq: 3 }, 'refused');
  main.append(card);
  show();
  assert.match(main.querySelector('.look-progress').textContent, /1 did not work/);
  assert.ok(main.querySelector('.look-lead'));
  assert.equal(card.querySelector('.look-command').textContent, tCount('changes.commandCount', 2) + ' · ' + t('changes.commandNotRevertible'));
});

test('Leaving a followed turn on the same thread clears its clock', async () => {
  const { load } = installPage();
  const { createTurnActivity } = await load('turn-activity.js');
  const { createChatStreamRuntime } = await load('chat-stream-runtime.js');
  const activity = createTurnActivity(), state = { currentSession: { id: 'peer' } };
  const runtime = createChatStreamRuntime({ state, createTurnActivity: () => activity, $: () => null, updateJumpLatest() {} });
  runtime.activeTurns.set('peer', { following: true });
  runtime.syncStreamingUi();
  activity.start();
  runtime.syncStreamingUi();
  assert.equal(activity.snapshot().turnActive, true);
  runtime.activeTurns.delete('peer');
  runtime.syncStreamingUi();
  assert.equal(activity.snapshot().turnActive, false);
});

test('Refreshing a saved answer keeps one set of actions bound to the current message', async () => {
  const { add, load } = installPage();
  const { createChatStaticRenderer } = await load('chat-static-renderer.js');
  const { createTranscriptRows } = await load('thread-transcript.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { furnishAnswers, presentTranscript } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const { el } = await load('util.js');
  const { t, tCount, setLocale } = await load('i18n.js');
  await setLocale('en-US');
  const box = add('div', 'messages', 'messages'), moves = createMoves();
  const { renderStaticMessage } = createChatStaticRenderer({
    el, t, tCount, metaFromMessage: () => null, renderMarkdown: text => text, highlightIn() {},
    messageShell() {
      const row = el('article', 'message assistant'), main = el('div', 'msg-main');
      row.append(el('div', 'avatar'), main);
      return { row, main };
    },
    msgActions(message) {
      const bar = el('div', 'msg-actions');
      bar.append(el('button', '', message.content), el('details', 'privacy-copy-options'));
      return bar;
    },
    turnSummaryCard: createSessionExperienceDomain().turnSummaryCard,
    toolCard: () => ({ d: el('details', 'tool-card') }), buildStaticToolGroup: () => null,
  });
  const paint = (content, budgetGuard) => {
    const message = { id: 'saved', role: 'assistant', content, budgetGuard, toolCalls: [{ name: 'file_write' }],
      turnSummary: { turnSeq: 1, filesChanged: [{ path: 'C:/work/test.md', op: 'create' }] } };
    const rows = createTranscriptRows(box, { id: 'session', messages: [message] }, renderStaticMessage);
    rows.put([rows.draw(message, 0)]);
    presentTranscript(box);
    return box.firstElementChild;
  };
  furnishAnswers(moves);
  const row = paint('first'), card = row.querySelector('.turn-summary');
  row.querySelector('.look-more').click();
  assert.equal(paint('corrected'), row);
  assert.equal(row.querySelector('.turn-summary'), card);
  assert.equal(row.querySelectorAll('.msg-actions').length, 1);
  assert.equal(row.querySelector('[data-look-copy]').textContent, 'corrected');
  assert.equal(row.querySelectorAll('.look-progress').length, 1);
  assert.equal(document.querySelector('.look-answer-menu'), null);
  assert.equal(paint('corrected', { state: 'tripped', spent: 90, budget: 100, reserveEstimate: 30 }), row);
  assert.equal(row.querySelector('.look-progress button').textContent, 'Stopped after 1 step');
  moves.back();
  assert.equal(row.querySelector(':scope > .msg-main > .msg-actions').firstElementChild.textContent, 'corrected');
  assert.equal(row.querySelector('.look-files, .look-more, [data-look-step]'), null);
});

test('A stored stop keeps the partial words plain and the resume action in view', async () => {
  const { add, load } = installPage();
  await (await load('i18n.js')).setLocale('en-US');
  const { createMoves } = await load('look-moves.js');
  const { furnishAnswers, openAnswer } = await load('look-answers.js');
  const box = add('div', 'messages', 'messages'), moves = createMoves();
  const row = add('article', '', 'message assistant', box), main = add('div', '', 'msg-main', row);
  add('p', '', '', add('div', '', 'bubble md', main)).append('I will check. The report');
  add('details', '', 'tool-card', main);
  add('div', '', 'turn-stopped', main);
  Object.defineProperty(box, 'scrollHeight', { value: 1500 });
  furnishAnswers(moves);
  try {
    assert.equal(Boolean(main.querySelector('.look-lead')), false);
    assert.equal(openAnswer(box, () => {}), false);
  } finally { moves.back(); }
});

test('A change opens in one press and follows the remaining checkpoints through failure, undo and a thread switch', async context => {
  let reply;
  const { add, load, calls } = installPage({ api: () => reply });
  const { furnishAnswers, presentMessage } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { setLocale, t } = await load('i18n.js');
  await setLocale('en-US');
  add('div', 'toastTray');
  const opened = [];
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const domain = createSessionExperienceDomain({ openChangeDiff: (entry, id) => opened.push([id, entry.turnSeq, entry.entrySeq]) });
  const filesChanged = [1, 2].map(entrySeq => ({ path: 'C:/work/' + entrySeq + '/same.md', op: entrySeq === 1 ? 'delete' : 'modify', entrySeq, revertible: true }));
  const box = add('div', 'messages', 'messages'), moves = createMoves();
  furnishAnswers(moves);
  const show = id => {
    const row = add('article', '', 'message assistant', box);
    const card = domain.turnSummaryCard({ turnSeq: 8, filesChanged }, id);
    add('div', '', 'msg-main', row).append(card);
    presentMessage(row);
    return card;
  };
  try {
    const card = show('one'), action = card.querySelector('.look-first-diff');
    const other = show('two'), before = other.querySelector('.look-changes summary').textContent;
    const [a, b] = card.querySelectorAll('.look-filename');
    assert.notEqual(a.textContent, b.textContent);
    assert.ok(before.includes(a.textContent) && before.includes(b.textContent));
    action.click();
    assert.deepEqual(opened, [['one', 8, 1]]);
    const undo = card.querySelector('button.ts-undo'), label = undo.getAttribute('aria-label');
    reply = { ok: false, error: 'busy' };
    await domain.rollbackTurn(8, 1, undo, 'same.md', 'one');
    assert.equal(undo.disabled, false);
    assert.equal(undo.getAttribute('aria-label'), label);
    reply = { ok: true, reverted: [filesChanged[0]] };
    await domain.rollbackTurn(8, 1, undo, 'same.md', 'one');
    assert.equal(calls.at(-1).body.sessionId, 'one');
    assert.equal(calls.at(-1).body.wholePath, true);
    assert.equal(card.querySelector('.look-changes strong').textContent, t('look.answer.changed.one'));
    assert.equal(card.querySelector('.ts-diff-preview'), null);
    const restored = card.querySelector('.reverted');
    assert.ok(restored.querySelector('[data-mode="open"]').getAttribute('aria-label').includes(filesChanged[0].path));
    assert.ok(restored.querySelector('.look-file-details [data-mode="select"]'));
    action.click();
    assert.deepEqual(opened.at(-1), ['one', 8, 2]);
    reply = { ok: true, reverted: [filesChanged[1]] };
    await domain.rollbackTurn(8, undefined, card.querySelector('button.ts-undo-all'), '', 'one');
    assert.equal(action.hidden, true);
    assert.equal(action.hasAttribute('aria-label'), false);
    assert.ok(card.querySelector('.look-changes summary').textContent.includes(t('changes.revert.done')));
    assert.equal(other.querySelector('.look-changes summary').textContent, before);
    other.querySelector('.look-first-diff').click();
    assert.deepEqual(opened.at(-1), ['two', 8, 1]);
  } finally { moves.back(); }
});

test('Reviewed restore follows partial checkpoints, then advances to the next changed file', async context => {
  const filesChanged = ['a.md', 'b.md'].map((name, i) => ({ path: 'C:/work/' + name, op: 'modify', revertible: true, entrySeq: i + 3 }));
  const turnSummary = { turnSeq: 8, filesChanged };
  let result;
  const { add, main, load, show, calls, t } = await answerFixture(context, 'assistant', {
    api: url => url.includes('/diff?') ? { ok: true, reviewToken: 'fixture', isText: true, before: 'old', after: 'new' } : result,
  });
  const { state } = await load('state.js');
  const tray = add('div', 'toastTray');
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const previous = state.currentSession;
  context.after(() => { state.currentSession = previous; });
  state.currentSession = { id: 'review', messages: [{ turnSummary }] };
  const { openChangeDiff } = (await load('artifact-changes.js')).createArtifactChangesDomain({
    onRollback: (...args) => onRollback(...args),
  });
  let pending;
  const { turnSummaryCard, onRollback } = (await load('session-experience.js')).createSessionExperienceDomain({
    openChangeDiff: (...args) => { pending = openChangeDiff(...args); },
  });
  const card = turnSummaryCard(turnSummary, 'review');
  main.append(card);
  show();
  const compare = card.querySelector('.look-first-diff');
  async function restore(entrySeq, reverted) {
    compare.click();
    await pending;
    assert.equal(new URLSearchParams(calls.at(-1).url.split('?')[1]).get('entrySeq'), String(entrySeq));
    card.querySelector('[data-checkpoint-restore="review"]').click();
    result = { ok: true, reverted: [{ turnSeq: 8, ...reverted }] };
    await card.querySelector('[data-checkpoint-restore="confirm"]').onclick();
    assert.equal(calls.at(-1).body.confirmReviewedRestore, true);
  }
  await restore(3, { ...filesChanged[0], partial: true, remainingEntrySeq: 1 });
  assert.equal(card.querySelectorAll('button.ts-undo').length, 2);
  await restore(1, filesChanged[0]);
  assert.ok(tray.textContent.includes('a.md'));
  assert.equal(card.querySelector('.look-changes strong').textContent, t('look.answer.changed.one'));
  assert.equal(card.querySelectorAll('button.ts-undo').length, 1);
  assert.match(compare.title, /b\.md$/);
  await restore(4, filesChanged[1]);
  assert.equal(compare.hidden, true);
  assert.ok(!card.querySelector('button.ts-undo, button.ts-undo-all, button.ts-diff'));
});

test('Undo completed elsewhere reloads only the thread that is still open', async context => {
  const { add, calls, load } = installPage({ api: () => ({ ok: false, error: { code: 'checkpoint.nothing_left' } }) });
  const { state } = await load('state.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const previous = state.currentSession, domain = createSessionExperienceDomain();
  add('div', 'toastTray');
  context.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    state.currentSession = { id: 'other' };
    await domain.rollbackTurn(8, 1, null, 'data.md', 'one');
    assert.deepEqual(calls.map(call => call.method), ['POST']);
    state.currentSession = { id: 'one' };
    await domain.rollbackTurn(8, 1, null, 'data.md', 'one');
    assert.deepEqual(calls.map(call => call.method), ['POST', 'POST', 'GET']);
    assert.equal(calls.at(-1).url, '/api/sessions/one?view=transcript');
  } finally { state.currentSession = previous; }
});

test('A rollback in another window refreshes an idle thread and ignores a superseded read', async context => {
  const listeners = new Map(), reads = [], activeTurns = new Map();
  const { load } = installPage({ api: () => new Promise(resolve => reads.push(resolve)) });
  const { state } = await load('state.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const previous = state.currentSession;
  context.after(() => { state.currentSession = previous; });
  state.currentSession = { id: 'here', messages: [] };
  createSessionExperienceDomain({ activeTurns, eventStream: { on: (name, fn) => listeners.set(name, fn) } });
  const changed = listeners.get('thread.rollback');
  assert.equal(typeof changed, 'function');
  await changed({ sessionId: 'elsewhere' });
  activeTurns.set('here', {});
  await changed({ sessionId: 'here' });
  assert.equal(reads.length, 0);
  activeTurns.clear();
  const reading = changed({ sessionId: 'here' });
  assert.equal(reads.length, 1);
  const newer = state.currentSession = { id: 'here', messages: [{ turnSeq: 3 }] };
  reads[0]({ ok: true, session: { id: 'here', messages: [] } });
  await reading;
  assert.equal(state.currentSession, newer);
});

test('An idle thread update superseding a rollback read still refreshes the card and Results once', async context => {
  const listeners = new Map(), reads = [], counts = [];
  const { load, add, wait } = installPage({ api: url => url.includes('/api/sessions/')
    ? new Promise(resolve => reads.push(resolve)) : { ok: true, grants: [] } });
  const { state } = await load('state.js');
  const { sideFiles } = await load('look-results.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const previous = state.currentSession, box = add('div', 'messages');
  context.after(() => { state.currentSession = previous; });
  const thread = reverted => ({ id: 'idle', turnSeq: 1, messages: [{ role: 'assistant', content: 'Saved', turnSummary: {
    turnSeq: 1, filesChanged: [{ path: 'C:/work/a.md', op: 'create', entrySeq: 0, revertible: true, reverted }],
  } }] });
  state.currentSession = thread(false);
  const domain = createSessionExperienceDomain({
    eventStream: { on: (name, fn) => listeners.set(name, fn) },
    refreshToolPane: () => counts.push(sideFiles(state.currentSession, []).length),
    renderStaticMessage: message => domain.turnSummaryCard(message.turnSummary, 'idle'),
  });
  box.append(domain.turnSummaryCard(state.currentSession.messages[0].turnSummary, 'idle'));
  assert.ok(box.querySelector('button.ts-undo'));
  const event = { sessionId: 'idle' };
  const rollback = listeners.get('thread.rollback')(event);
  listeners.get('thread.state')(event);
  assert.equal(reads.length, 2);
  reads[1]({ ok: true, session: thread(true) });
  await wait();
  reads[0]({ ok: true, session: thread(true) });
  await rollback;
  assert.deepEqual(counts, [0]);
  assert.ok(box.querySelector('.turn-summary-file.reverted'));
  assert.equal(box.querySelector('button.ts-undo'), null);
  listeners.get('thread.state')(event);
  reads[2]({ ok: true, session: thread(true) });
  await wait();
  assert.deepEqual(counts, [0]);
});

test('A file list folded before changing looks stays folded', async () => {
  const { add, load } = installPage();
  const { createMoves } = await load('look-moves.js');
  const { furnishAnswers } = await load('look-answers.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  await (await load('i18n.js')).setLocale('en-US');
  const box = add('div', 'messages', 'messages'), moves = createMoves();
  const main = add('div', '', 'msg-main', add('article', '', 'message assistant', box));
  const card = createSessionExperienceDomain().turnSummaryCard({ turnSeq: 3, filesChanged: [{ path: 'notes.md' }] }, 'test');
  main.append(card);
  card.querySelector('.ts-toggle').click();
  furnishAnswers(moves);
  try {
    assert.equal(card.querySelector('.turn-summary-body').hidden, true);
    assert.equal(card.querySelector('.look-files button.ts-file-action, .look-files button.ts-undo'), null);
    assert.equal(card.querySelector('.ts-op').textContent, 'Unknown');
  } finally { moves.back(); }
});

test('After a partial undo the comparison and retry use the remaining checkpoint', async context => {
  const file = { path: 'C:/work/data.md', op: 'modify', entrySeq: 5, editOnly: true };
  const summary = { turnSeq: 8, filesChanged: [file] };
  let reply = {
    ok: true, reverted: [{ ...file, turnSeq: 8, partial: true, remainingEntrySeq: 3 }],
    failed: [{ path: file.path, reason: 'workspace_file_changed' }],
  };
  const { add, calls, load } = installPage({ api: () => reply });
  const { state } = await load('state.js');
  const { createMoves } = await load('look-moves.js');
  const { furnishAnswers } = await load('look-answers.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  await (await load('i18n.js')).setLocale('en-US');
  const box = add('div', 'messages', 'messages'), moves = createMoves();
  add('div', 'toastTray');
  const main = add('div', '', 'msg-main', add('article', '', 'message assistant', box));
  const seen = [], domain = createSessionExperienceDomain({ openChangeDiff: entry => seen.push(entry.entrySeq) });
  const previous = state.currentSession;
  context.mock.timers.enable({ apis: ['setTimeout'] });
  state.currentSession = { id: 'test', messages: [{ turnSummary: summary }] };
  const card = domain.turnSummaryCard(summary, 'test');
  main.append(card);
  furnishAnswers(moves);
  try {
    const compare = card.querySelector('.look-first-diff'), undo = card.querySelector('button.ts-undo');
    compare.click();
    await domain.rollbackTurn(8, 5, undo, 'data.md', 'test');
    assert.equal(calls[0].body.entrySeq, 5);
    assert.equal(undo.disabled, false);
    assert.equal(card.querySelector('.reverted, .ts-diff-preview'), null);
    compare.click();
    assert.deepEqual(seen, [5, 3]);
    const all = card.querySelector('button.ts-undo-all');
    reply.reverted = [{ ...file, turnSeq: 8, partial: true, remainingEntrySeq: 1 }];
    await domain.rollbackTurn(8, undefined, all, '', 'test');
    assert.equal(all.disabled, false);
    compare.click();
    assert.equal(seen.at(-1), 1);
    reply = { ok: true, reverted: [], failed: [{ path: file.path, partial: true, reason: 'command_before_edit' }] };
    await domain.rollbackTurn(8, 1, undo, 'data.md', 'test');
    assert.equal(card.querySelector('button.ts-undo, .ts-diff-preview'), null);
    assert.equal(compare.hidden, true);
  } finally { moves.back(); state.currentSession = previous; }
});

test('A partial restore keeps the comparison on the recorded path, including entry zero', async context => {
  const { add, load } = installPage();
  const { state } = await load('state.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const previous = state.currentSession;
  context.after(() => { state.currentSession = previous; });
  const entries = [], domain = createSessionExperienceDomain({ openChangeDiff: file => entries.push(file.entrySeq) });
  const summary = { turnSeq: 4, cwd: 'C:/Reports', filesChanged: [
    { path: 'a.md', op: 'modify', revertible: true, entrySeq: 2 },
    { path: 'other/a.md', op: 'modify', revertible: true, entrySeq: 3 },
  ] };
  state.currentSession = { id: 'one', messages: [{ role: 'assistant', turnSummary: summary }] };
  const card = domain.turnSummaryCard(summary, 'one');
  add('div', 'messages').append(card);
  domain.onRollback('one', 4, { reverted: [{ path: 'C:/reports/A.md', partial: true, remainingEntrySeq: 0 }] });
  for (const button of card.querySelectorAll('.ts-diff')) button.click();
  assert.deepEqual(entries, [0, 3]);
});

test('A restored deletion exposes the remaining edit and a skipped file keeps the undo partial', async context => {
  const { add, load } = installPage();
  const { state } = await load('state.js');
  const { t } = await load('i18n.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const previous = state.currentSession, opened = [];
  context.after(() => { state.currentSession = previous; });
  const domain = createSessionExperienceDomain({ openChangeDiff: file => opened.push([file.op, file.entrySeq]) });
  const gone = { path: 'C:/Reports/gone.md', op: 'delete', revertible: true, entrySeq: 1 };
  const skipped = { path: 'C:/Reports/large.txt', op: 'modify', revertible: false };
  const summary = { turnSeq: 4, filesChanged: [gone, skipped] };
  state.currentSession = { id: 'one', messages: [{ role: 'assistant', turnSummary: summary }] };
  const mount = () => domain.turnSummaryCard(state.currentSession.messages[0].turnSummary, 'one');
  const card = mount();
  add('div', 'messages').append(card);
  domain.onRollback('one', 4, { reverted: [{ ...gone, partial: true, remainingEntrySeq: 0 }] });
  for (const view of [card, mount()]) {
    assert.ok(view.querySelector('.turn-summary-file').querySelector('[data-mode="open"]'));
    view.querySelector('.ts-diff').click();
  }
  assert.deepEqual(opened, [['modify', 0], ['modify', 0]]);
  domain.onRollback('one', 4, { reverted: [{ ...gone, op: 'modify', entrySeq: 0 }], failed: [skipped] });
  for (const view of [card, mount()]) assert.equal(view.querySelector('.ts-undo-all').textContent, t('changes.revert.partialDone'));
});

test('Empty results, a hundred long names and explicit file folding stay local to the turn', async () => {
  const { add, load } = installPage();
  const { furnishAnswers, presentTranscript } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { setLocale } = await load('i18n.js');
  await setLocale('zh-CN');
  const domain = createSessionExperienceDomain();
  assert.equal(domain.turnSummaryCard({}, 'one'), null);
  const box = add('div', 'messages', 'messages'), moves = createMoves();
  furnishAnswers(moves);
  try {
    const row = add('article', '', 'message assistant', box), main = add('div', '', 'msg-main', row);
    const summary = { turnSeq: 1, filesChanged: Array.from({ length: 100 }, (_, i) => ({
      op: 'create', path: 'D:/work/' + '季度'.repeat(80) + '-' + i + '.docx', revertible: false,
    })) };
    const card = domain.turnSummaryCard(summary, 'one');
    main.append(card);
    presentTranscript(box);
    presentTranscript(box);
    assert.equal(card.querySelectorAll('.look-rows .look-filename').length, 100);
    assert.ok(card.querySelectorAll('.look-filename')[99].lastElementChild.textContent.endsWith('-99.docx'));
    assert.equal(card.querySelector('button.ts-undo, button.ts-undo-all, .look-first-diff'), null);
    assert.equal(card.querySelector('.turn-summary-body').hidden, false);
    card.querySelector('.ts-toggle').click();
    const reloaded = domain.turnSummaryCard(summary, 'one');
    add('div', '', 'msg-main', add('article', '', 'message assistant', box)).append(reloaded);
    presentTranscript(box);
    assert.equal(reloaded.querySelector('.turn-summary-body').hidden, true);
  } finally { moves.back(); }
});

test('The grey line says what is known of an answer, and no more', async () => {
  const page = installPage(); await (await page.load('i18n.js')).setLocale('en-US');
  const { signOf } = await page.load('look-answers.js'), now = new Date(2026, 11, 31, 18, 0).getTime(), at = new Date(2026, 11, 31, 14, 32).toISOString();
  const deep = { id: 'deepseek', label: 'DeepSeek', model: 'deepseek-chat', models: [] }, kimi = { id: 'kimi', label: 'Kimi', model: 'kimi-k3', models: [{ id: 'kimi-k3', label: 'Kimi K3' }] };
  const line = (message, ...providers) => signOf({ createdAt: at, ...message }, { providers }, now), by = { engine: 'openai', providerId: 'deepseek', providerLabel: 'DeepSeek', model: 'deepseek-chat' };
  assert.equal(line({ ...by, spent: { durationMs: 42300 } }, deep, kimi), '14:32 · 42s · deepseek-chat · DeepSeek');
  assert.equal(line({ ...by, usage: { durationMs: 180000 } }, deep), '14:32 · 3m · deepseek-chat', 'one service needs no name; an old answer has its time with the use');
  assert.equal(line({ ...by }, deep, { ...kimi, enabled: false }, { id: 'toolbox-asr', label: 'Speech', model: 'x' }), '14:32 · deepseek-chat', 'switched off, or not for talking: not counted');
  assert.equal(line({ ...by, providerLabel: 'Relay' }, kimi), '14:32 · deepseek-chat · Relay', 'a service that is gone is named as the answer kept it');
  assert.equal(line({ engine: 'openai', providerId: 'kimi', model: 'kimi-k3' }, deep, kimi), '14:32 · Kimi K3 · Kimi');
  const twin = (id, host) => ({ ...deep, id, baseUrl: `https://${host}/v1` });
  assert.equal(line({ ...by, providerId: 'b' }, twin('a', 'one.example'), twin('b', 'two.example')), '14:32 · deepseek-chat · DeepSeek (two.example)', 'two services of one name are told apart, as everywhere');
  assert.equal(line({ source: 'provider:deepseek', spent: { durationMs: 100 } }, deep), '14:32', 'an answer of an old version that names nobody');
  assert.equal(line({ engine: 'claude', model: 'sonnet' }, deep), '14:32 · sonnet · Claude Code'); assert.equal(line({ engine: 'claude', agentCliType: 'kimi' }), '14:32 · Kimi Code');
  assert.equal(line({ source: 'fallback' }, deep), '14:32'); assert.equal(line({ createdAt: new Date(2026, 11, 30, 9, 5).toISOString() }, deep), '12/30 9:05'); assert.equal(line({ createdAt: '' }, deep), '');
});

test('Only the same failure of the same message is put together, and only one that left nothing behind', async () => {
  const page = installPage(); await (await page.load('i18n.js')).setLocale('en-US'); const { stackFailures } = await page.load('look-answers.js');
  const tried = (...failures) => {
    const host = page.add('div');
    for (const { raw, words = 'x', summary } of failures) {
      page.add('div', '', 'message user', host).drawn = { message: { role: 'user', content: words } };
      const row = page.add('div', '', 'message assistant', host); row.drawn = { message: { role: 'assistant', segments: [{ type: 'error' }], turnSummary: summary } };
      const card = page.add('div', '', 'error-card', row); card.dataset.kind = 'rejected'; page.add('div', '', 'error-card-title', page.add('div', '', 'error-card-head', card)).textContent = 'refused'; page.add('div', '', 'error-card-raw', card).textContent = raw;
    }
    stackFailures(host); return [host.querySelectorAll('.look-again').length, host.querySelector('.look-tries')?.textContent];
  };
  assert.deepEqual(tried({ raw: 'no such tool' }, { raw: 'no such tool' }), [2, 'Tried 2 times']);
  for (const id of [n => `request id: 20270101-ab${n}`, n => `req_ab12${n}`, n => `8f14e45f-ceea-467f-a0e6-00000000000${n}`, n => `179${n}0000000`]) assert.deepEqual(tried({ raw: `no (${id(1)})` }, { raw: `no (${id(2)})` })[0], 2, 'the number of the request is another one each time: ' + id(1));
  assert.deepEqual(tried({ raw: 'Model gpt-4o-mini unavailable' }, { raw: 'Model gpt-4-turbo unavailable' }), [0, undefined], 'another model');
  assert.deepEqual(tried({ raw: 'no such tool' }, { raw: 'the picture is too large' }), [0, undefined], 'another reason is another failure'); assert.deepEqual(tried({ raw: 'x' }, { raw: 'x', words: 'y' }), [0, undefined]);
  assert.deepEqual(tried({ raw: 'x', summary: { filesChanged: [{ path: 'a.txt' }] } }, { raw: 'x' }), [0, undefined], 'what it did before it failed stays in sight');
});

// Every question to the selection makes the browser lay the whole page out. Beside the steward that took half a second for a thread of 24 rounds.
test('a thread that is opened asks once whether words are chosen, and chosen words are left alone', async () => {
  const { add, load } = installPage();
  const { furnishAnswers, presentTranscript } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const draw = (chosen = null) => {
    let questions = 0; const was = document.getSelection;
    document.body.replaceChildren();
    const box = add('div', 'messages', 'messages'), moves = createMoves(), lines = [];
    for (let i = 0; i < 12; i++) {
      const bubble = add('div', '', 'bubble', add('div', '', 'msg-main', add('article', '', 'message assistant', box))), line = add('p', '', '', bubble);
      line.append(document.createTextNode('第一句说结果。后面是别的话，说得长一些。')); lines.push(line);
    }
    document.getSelection = () => ({ get isCollapsed() { questions += 1; return !chosen; }, containsNode(node) { questions += 1; return node === lines[chosen]; } });
    try { furnishAnswers(moves); return { questions, led: lines.map(line => line.querySelectorAll('.look-lead').length) }; } finally { moves.back(); document.getSelection = was; }
  };
  const plain = draw(), marked = draw(3);
  assert.equal(plain.questions, 1);
  assert.ok(plain.led.every(n => n === 1), 'every answer begins with its first sentence');
  assert.deepEqual(marked.led.map((n, i) => (n ? '' : i)).filter(String), [3], 'the one with the chosen words stays as it is');
});
