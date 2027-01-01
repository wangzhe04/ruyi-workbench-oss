'use strict';

// What was done, as one flat list (public/js/look-steps.js): below 「做了 17 步」 in the answer (look-answers.js) and at the right (look-side.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installPage, tick } = require('../lib/page-dom');

const copies = [];
async function cards(page) {
  const { createChatRenderPrimitives } = await page.load('chat-render-primitives.js');
  const { el } = await page.load('util.js'), { icon } = await page.load('icons.js'), { t, tCount, setLocale } = await page.load('i18n.js');
  await setLocale('en-US');
  return createChatRenderPrimitives({ el, icon, t, tCount, humanizeToolName: name => name, copyDisclosure: (_, { localText }) => copies.push(localText()) });
}

test('The reason of a failure is one line, whatever shape the result has', async () => {
  const page = installPage();
  await (await page.load('i18n.js')).setLocale('en-US');
  const { whyFailed } = await page.load('look-steps.js');
  const CODE = 'The service is offline';
  for (const [result, line] of [
    ['File not found: a.txt', 'File not found: a.txt'],
    ['\n\n  First line \nsecond', 'First line'],
    [{ ok: false, error: 'No such file' }, 'No such file'],
    [{ ok: false, error: { message: 'Refused' } }, 'Refused'],
    [{ ok: false, error: true, message: 'Said elsewhere' }, 'Said elsewhere'],
    [{ ok: false, exitCode: 1, stdout: '', stderr: 'Cannot find path\r\nAt line:1' }, 'Cannot find path'],
    [{ ok: false, stderr: '#< CLIXML\n<Objs Version="1.1">…</Objs>\nAccess is denied' }, 'Access is denied'],
    [{ ok: false, stderr: 'Traceback (most recent call last):\n  File "a.py", line 1\nValueError: bad row 7' }, 'ValueError: bad row 7'],
    [{ ok: false, stderr: '\u001b[31mred\u001b[0m words' }, 'red words'],
    [[{ type: 'text', text: 'From a list' }], 'From a list'],
    [[{ type: 'image' }, { type: 'text', text: '{"ok":false,"error":"Inside a text"}' }], 'Inside a text'],
    [{ content: [{ type: 'text', text: 'Deep' }], isError: true }, 'Deep'],
    ['{"ok":false,"error":"Cut off in the mid', 'Cut off in the mid'],
    [`HTTP 503: {"error":{"message":"${CODE}"}}`, 'HTTP 503: ' + CODE],
    [{ ok: false, exitCode: 2, stdout: '', stderr: '' }, ''], [undefined, ''], [null, ''], [7, ''], [{}, ''], [[], ''], ['', ''],
  ]) assert.equal(whyFailed(result), line, JSON.stringify(result));
  const long = whyFailed({ error: '长'.repeat(5000) });
  assert.equal(Array.from(long).length, 241); assert.ok(long.endsWith('…'));
  const deep = {}; deep.error = deep;
  assert.equal(whyFailed(deep), '', 'a result that holds itself does not hang the page');
  const known = whyFailed({ ok: false, error: 'session.not_found' });
  assert.ok(known && known !== 'session.not_found', 'a code that the page has a sentence for: ' + known);
});

test('What a step was about is the file, else what it was told, else the folder', async () => {
  const { aboutStep } = await installPage().load('look-steps.js');
  for (const [input, words] of [[{ path: 'D:\\work\\a.csv', query: 'x' }, 'a.csv'], [{ file_path: '/home/me/b.txt' }, 'b.txt'], [{ command: '\ngit status\ngit diff' }, 'git status'], [{ pattern: 'TODO', root: 'D:\\work' }, 'TODO'],
    [{ root: 'D:\\work\\sales' }, 'sales'], [{ items: [] }, ''], [undefined, '']]) assert.equal(aboutStep(input), words, JSON.stringify(input));
});

test('Rows stay open and keep the keyboard while the others come, change and go', async () => {
  const page = installPage(), { toolCard } = await cards(page), { createStepList } = await page.load('look-steps.js');
  const list = createStepList(); document.body.append(list.node);
  let drawn = 0;
  const step = (key, state, result, more) => ({ key, verb: 'read', about: key + '.txt', state, signature: state, cards: () => { drawn += 1; return [toolCard({ name: 'read', input: { path: key }, result, ...(state === 'running' ? { status: 'running' } : {}) }).d]; }, ...more });
  list.paint([step('a', 'done', 'all of a'), step('b', 'running')]);
  assert.equal(drawn, 0, 'nothing is drawn that nobody has asked for');
  const second = list.node.children[1], head = second.querySelector('button');
  assert.ok(second.classList.contains('is-running'));
  head.focus(); head.click();
  assert.equal(drawn, 1); assert.equal(head.getAttribute('aria-expanded'), 'true');
  assert.ok(document.getElementById(head.getAttribute('aria-controls')) === second);
  assert.match(second.querySelector('.tc-body').textContent, /"path": "b"/);
  list.paint([step('a', 'done', 'all of a'), step('b', 'done', 'all of b'), step('c', 'error', { error: 'x' }, { why: 'No such file' })]);
  assert.ok(list.node.children[1] === second); assert.ok(document.activeElement === head);
  assert.equal(drawn, 2, 'the card of the open row says how it came out'); assert.match(second.querySelector('.tc-body').textContent, /all of b/);
  assert.equal(second.querySelectorAll('.tool-card').length, 1); assert.equal(second.querySelector('.tool-card').open, true);
  assert.equal(second.classList.contains('is-running'), false);
  assert.match(list.node.children[2].textContent, /read c\.txt.*failed.*No such file/);
  list.paint([step('a', 'done', 'all of a'), step('b', 'done', 'all of b')]);
  assert.equal(drawn, 2); assert.equal(list.node.children.length, 2);
  list.paint([step('b', 'done', 'all of b')]);
  assert.ok(list.node.children[0] === second); assert.equal(head.getAttribute('aria-expanded'), 'true');
  assert.equal(list.escape(list.node), false);
  assert.equal(list.escape(second.querySelector('.copy-code')), true);
  assert.equal(head.getAttribute('aria-expanded'), 'false'); assert.equal(second.querySelector('.tool-card').open, false);
  assert.equal(list.escape(head), false, 'nothing is open any more: the next one is for the list');
});

test('Two steps with the same number are two rows, and a row without a card cannot be pressed', async () => {
  const page = installPage(); await cards(page);
  const { createStepList } = await page.load('look-steps.js'), list = createStepList();
  const same = about => ({ key: 'id call_0', verb: 'read', about, state: 'done', cards: () => [] });
  list.paint([same('one'), same('two'), same('three')]);
  assert.deepEqual(list.node.children.map(row => row.querySelector('span').textContent), ['one', 'two', 'three']);
  list.paint([{ key: 1, verb: 'Permission · write', state: 'quiet', said: 'Allowed', cards: null }]);
  const [row] = list.node.children;
  assert.equal(list.node.children.length, 1); assert.equal(row.querySelector('button').disabled, true); assert.equal(row.querySelector('svg'), null);
  assert.equal(row.querySelector('button').hasAttribute('aria-expanded'), false);
});

test('A very long output shows its beginning, all of it on request, and is copied as a whole', async () => {
  const page = installPage(), { toolCard } = await cards(page), { createStepList } = await page.load('look-steps.js');
  const undo = [], list = createStepList({ later: step => undo.push(step) }), whole = 'row of the table\n'.repeat(40000), card = toolCard({ name: 'run', input: { command: 'x' }, result: whole }).d;
  document.body.append(list.node);
  const pre = card.querySelectorAll('pre')[1];
  assert.equal(pre.textContent.length, whole.length);
  list.paint([{ key: 1, verb: 'run', state: 'done', cards: () => [card] }]);
  list.node.querySelector('.look-step').click();
  assert.ok(pre.textContent.length < 21000, pre.textContent.length + ' letters are laid out');
  copies.length = 0; card.querySelectorAll('.copy-code')[1].click();
  assert.equal(copies[0]?.length, whole.length);
  card.querySelector('.tc-res-more').click();
  assert.equal(pre.textContent, whole); assert.equal(card.querySelector('.tc-res-more'), null);
  const other = toolCard({ name: 'run', input: {}, result: whole }).d;
  list.paint([{ key: 2, verb: 'run', state: 'done', cards: () => [other], open: true }]);
  assert.ok(other.querySelectorAll('pre')[1].textContent.length < 21000);
  while (undo.length) undo.pop()();
  assert.equal(other.querySelectorAll('pre')[1].textContent, whole, 'the look of today gets its card back as it was');
  assert.equal(other.querySelector('.tc-res-more'), null);
});

// An answer as the thread has stored it, on a small page.
async function answer(context, message) {
  const page = installPage(), { toolCard, thinkingPanel } = await cards(page);
  const { el } = await page.load('util.js'), { t, tCount } = await page.load('i18n.js'), { createChatStaticRenderer } = await page.load('chat-static-renderer.js');
  const { createTranscriptRows } = await page.load('thread-transcript.js'), { furnishAnswers, presentTranscript } = await page.load('look-answers.js'), { createMoves } = await page.load('look-moves.js');
  const box = page.add('div', 'messages', 'messages'), moves = createMoves();
  const { renderStaticMessage } = createChatStaticRenderer({
    el, t, tCount, toolCard, thinkingPanel, icon: () => el('i'), metaFromMessage: () => null, renderMarkdown: text => text, highlightIn() {}, humanizeToolName: name => name, buildStaticToolGroup: () => null, safeStringify: value => JSON.stringify(value),
    messageShell() { const row = el('article', 'message assistant'), main = el('div', 'msg-main'); row.append(el('div', 'avatar'), main); return { row, main }; },
    msgActions: () => el('div', 'msg-actions'),
  });
  const paint = next => {
    const rows = createTranscriptRows(box, { id: 'session', messages: [next] }, renderStaticMessage);
    rows.put([rows.draw(next, 0)]); presentTranscript(box);
    return box.firstElementChild;
  };
  furnishAnswers(moves); context.after(() => moves.back());
  const row = paint(message);
  return { ...page, row, main: row.querySelector('.msg-main'), paint, moves, t };
}
const long = () => {
  const calls = Array.from({ length: 9 }, (_, i) => ({ id: 'c' + i, name: 'file_read', input: { path: `D:/work/table ${i}.csv` }, result: i === 5 ? { ok: false, error: 'No such file: table 5.csv' } : 'rows of ' + i, isError: i === 5 }));
  const tool = i => ({ type: 'tool', id: 's' + i, toolCallId: 'c' + i, status: i === 5 ? 'error' : 'done' }), text = (id, words) => ({ type: 'text', id, text: words });
  return { id: 'm', role: 'assistant', turnSeq: 1, createdAt: '2027-01-01T08:00:00.000Z', traceId: 't', content: 'The report is ready.', toolCalls: calls,
    segments: [{ type: 'thinking', id: 'h', text: 'Three tables.\nThey differ.' }, ...[0, 1, 2, 3].map(tool), text('x', 'The names of the columns differ.'), ...[4, 5, 6, 7, 8].map(tool), text('y', 'The report is ready.')] };
};

test('Pressing 「N steps」 gives every step in one list; a press more gives what it was given and what came back', async context => {
  const { main } = await answer(context, long());
  const button = main.querySelector('.look-progress button');
  assert.match(button.textContent, /^9 steps/);
  assert.ok(main.querySelectorAll('.tool-group, .narrative-process-group').length > 0, 'the turn itself has folds');
  button.click();
  const list = main.querySelector('.look-steps'), rows = list.children;
  assert.equal(rows.length, 10);
  assert.deepEqual(rows.map(row => row.querySelector('span').textContent), ['Three tables.', ...Array.from({ length: 9 }, (_, i) => `table ${i}.csv`)]);
  assert.equal(rows[6].querySelector('em').textContent, 'No such file: table 5.csv'); assert.equal(list.querySelectorAll('em').length, 1);
  assert.equal(rows[6].querySelector('.rail-mark').dataset.mark, 'fail');
  assert.equal(list.querySelectorAll('.tool-card').length, 0);
  rows[3].querySelector('button').click();
  assert.match(rows[3].querySelector('.tool-card[open] .tc-body').textContent, /table 2\.csv[\s\S]*rows of 2/);
  rows[0].querySelector('button').click();
  assert.match(rows[0].querySelector('.thinking[open] .think-body').textContent, /They differ/);
});

test('A message that is drawn anew keeps its list open, the open step and the keyboard; the look of today gets its cards back', async context => {
  const message = long(), { main, row, paint, moves } = await answer(context, message);
  const order = () => main.querySelectorAll('.tool-card').map(card => card.dataset.step);
  main.querySelector('.look-progress button').click();
  const card = () => main.querySelector('.look-steps').children[3];
  card().querySelector('button').focus(); card().querySelector('button').click();
  assert.ok(paint({ ...message, memoryCheck: { at: 1 } }) === row, 'the same row');
  assert.equal(main.querySelectorAll('.look-steps').length, 1);
  assert.equal(main.querySelector('.look-progress button').getAttribute('aria-expanded'), 'true');
  assert.equal(card().querySelector('button').getAttribute('aria-expanded'), 'true');
  assert.ok(document.activeElement === card().querySelector('button'));
  main.querySelector('.look-progress button').click(); main.querySelector('.look-progress button').focus();
  paint({ ...message, memoryCheck: { at: 2 } });
  assert.equal(main.querySelector('.look-progress button').getAttribute('aria-expanded'), 'false', 'what was shut stays shut');
  assert.ok(document.activeElement === main.querySelector('.look-progress button'));
  moves.back();
  assert.equal(main.querySelector('.look-steps, [data-look-step]'), null);
  assert.deepEqual(order(), Array.from({ length: 9 }, (_, i) => 'c' + i));
  assert.ok(main.querySelector('.narrative-process-group .tool-card[data-step="c2"]')?.open);
});

test('The steps at the right open as well, and stay open when the turn ends', async context => {
  const page = installPage(), { toolCard } = await cards(page), { createMoves } = await page.load('look-moves.js'), { furnishSide } = await page.load('look-side.js');
  const moves = createMoves(), pane = page.add('aside', 'toolPane'); context.after(() => moves.back());
  page.add('button', 'lookProcessBtn'); page.add('button', 'lookResultBtn');
  const talk = { id: 'a', messages: [] }, live = { tc: { id: 'one', name: 'read', input: { path: 'C:/a/big.csv' } }, status: 'running', card: {} };
  const acts = { results: () => [], activeTurns: new Map([['a', { startedAt: Date.now(), live: { steps: { all: [live] } } }]]), state: {}, humanizeToolName: name => name, toolCard, sideSnapshot: () => null, api: async () => ({ entries: [], session: talk }), artifactGroupsOf: async () => [],
    switchTab(tab, overview) { pane.dispatchEvent(new CustomEvent('ruyi:side-tab', { detail: { tab, overview } })); } };
  const paint = () => side.paint(true, 'process'), side = furnishSide(moves, { pane, session: () => talk, open: () => true, half: () => 'process', acts: () => acts, paint });
  side.show('process');
  const row = pane.querySelector('.look-steps li'), head = row.querySelector('button'), again = () => document.dispatchEvent(new CustomEvent('ruyi:side-refresh'));
  head.focus(); head.click();
  assert.match(row.querySelector('.tc-body').textContent, /big\.csv/);
  live.status = 'error'; live.card.call = { name: 'read', input: live.tc.input, result: { ok: false, error: 'Locked by Excel' } };
  again();
  assert.ok(pane.querySelector('.look-steps li') === row);
  assert.match(row.querySelector('em').textContent, /Locked by Excel/); assert.match(row.querySelector('.tc-body').textContent, /Locked by Excel/);
  acts.activeTurns.clear();
  talk.messages.push({ role: 'assistant', turnSeq: 1, toolCalls: [{ id: 'one', name: 'read', input: live.tc.input, result: { ok: false, error: 'Locked by Excel' }, isError: true }] });
  again(); await tick();
  assert.ok(pane.querySelector('.look-steps li') === row); assert.equal(head.getAttribute('aria-expanded'), 'true'); assert.ok(document.activeElement === head);
});
