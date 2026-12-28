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
    assert.equal(tool.dataset.lookStep, 'closed');
    main.querySelector('.look-progress button').click();
    assert.equal(tool.dataset.lookStep, 'open');
    page.fire(main.querySelector('.look-progress button'), 'keydown', { key: 'Escape' });
    assert.equal(tool.dataset.lookStep, 'closed');
    assert.equal(document.activeElement, main.querySelector('.look-progress button'));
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
    assert.equal(card.querySelector('.look-command').textContent, t('look.answer.commands.one'));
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
    assert.equal(clock.dataset.elapsed, '47s');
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
