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
  // Stopped by the protection of private things: its sentence, and nothing of what was in it.
  const held = { ok: false, error: { code: 'privacy.source_access_denied', message: 'the letter of Mrs Example' } };
  for (const result of [held, JSON.stringify(held), [{ type: 'text', text: JSON.stringify(held) }], { isError: true, content: [{ type: 'text', text: JSON.stringify(held) }] }, { ok: false, error: 'privacy.some_new_code', message: 'the letter of Mrs Example' }]) {
    const why = whyFailed(result); assert.ok(why && !/Example|privacy\./.test(why), why);
  }
});

test('What a step was about is the file, else what it was told, else the folder', async () => {
  const { aboutStep } = await installPage().load('look-steps.js');
  for (const [input, words] of [[{ path: 'D:\\work\\a.csv', query: 'x' }, 'a.csv'], [{ file_path: '/home/me/b.txt' }, 'b.txt'], [{ command: '\ngit status\ngit diff' }, 'git status'], [{ pattern: 'TODO', root: 'D:\\work' }, 'TODO'],
    [{ root: 'D:\\work\\sales' }, 'sales'], [{ items: [] }, ''], [undefined, ''], [{ path: '.' }, ''], [{ root: '.' }, ''], [{ path: '.', pattern: 'TODO' }, 'TODO']]) assert.equal(aboutStep(input), words, JSON.stringify(input));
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
  // One field of a result, all in one line.
  const field = toolCard({ name: 'run', input: {}, result: { ok: true, stdout: 'x'.repeat(30000) } }).d; list.paint([{ key: 3, verb: 'run', state: 'done', cards: () => [field], open: true }]);
  const text = field.querySelector('.tc-res-text'); assert.ok(text.textContent.length < 21000); field.querySelector('.tc-res-more').click(); assert.equal(text.textContent.length, 30000);
  while (undo.length) undo.pop()(); list.paint([]); list.paint([{ key: 4, verb: 'run', state: 'done', cards: () => [field], open: true }]); assert.equal(text.textContent.length, 30000, 'asked for once, it is not taken back');
});

test('A card that is drawn anew when its step is done gives the person the same place; a part that was shut in it is open here', async () => {
  const page = installPage(), { toolCard } = await cards(page), { createStepList } = await page.load('look-steps.js'), undo = [], list = createStepList({ later: step => undo.push(step) }); document.body.append(list.node);
  const step = (state, result) => [{ key: 'a', verb: 'run', state, signature: state, cards: () => [toolCard({ name: 'run', input: { command: 'x\n'.repeat(90) }, result, ...(state === 'running' ? { status: 'running' } : {}) }).d] }];
  list.paint(step('running')); list.node.querySelector('button').click(); const before = list.node.querySelector('.copy-code'); before.focus();
  list.paint(step('done', 'rows')); const after = list.node.querySelector('.copy-code'); assert.ok(after !== before && document.activeElement === after); assert.match(list.node.textContent, /rows/);
  const much = (state, result) => [{ ...step(state, result)[0], key: 'm', cards: () => [toolCard({ name: 'run', input: { command: 'x'.repeat(30000) }, result, ...(state === 'running' ? { status: 'running' } : {}) }).d] }];
  list.paint(much('running')); list.node.querySelector('button').click(); list.node.querySelector('.tc-res-more').click(); list.paint(much('done', 'rows')); assert.ok(list.node.querySelector('pre').textContent.length > 30000, 'asked for once, it is not taken back'); list.paint([]);
  const shut = toolCard({ name: 'run', input: {}, result: 'x' }).d, inner = shut.querySelector('.tc-detail'); inner.open = false;
  list.paint([{ key: 'b', verb: 'run', state: 'done', cards: () => [shut], open: true }]); assert.equal(inner.open, true); while (undo.length) undo.pop()(); assert.equal(inner.open, false, 'the look of today has it as it was');
});

const todo = (...states) => ({ name: 'todo_write', input: { items: states.map((status, i) => ({ text: 'Job ' + (i + 1), status })) } }), reach = id => ({ name: 'mission_update', input: { milestones: [{ id, status: 'done' }] } });
test('What is written about the progress is one quiet line in the steps, however many calls it took', async () => {
  const page = installPage(); await cards(page);
  const { quietPlans } = await page.load('look-steps.js'), { tellsPlan } = await page.load('turn-activity.js');
  const step = (call, i) => ({ key: i, verb: call.name, state: 'done', call, plan: tellsPlan(call), signature: 'done', cards: () => [call.name + i] }), read = { name: 'file_read', input: { path: 'a' } };
  const lines = (calls, goals) => quietPlans(calls.map(step), goals).map(row => [row.verb, row.about, row.cards?.().join()]);
  assert.deepEqual(lines([todo('done', 'in_progress', 'pending'), read, todo('done', 'done', 'in_progress'), todo('completed', 'completed', 'done'), read]),
    [['Progress 1/3', 'Job 2', 'todo_write0'], ['file_read', undefined, 'file_read1'], ['Progress 3/3', '', 'todo_write2,todo_write3'], ['file_read', undefined, 'file_read4']], 'without a task what is planned is counted');
  assert.deepEqual(lines([todo('in_progress', 'pending'), reach('m1'), read, reach('m2'), todo('done', 'in_progress')], { done: 2, total: 4 }),
    [['Progress', 'Job 1', 'todo_write0,mission_update1'], ['file_read', undefined, 'file_read2'], ['Progress 2/4', 'Job 2', 'mission_update3,todo_write4']], 'with a task its milestones; only the last number is known');
  assert.deepEqual([{ name: 'mcp__workbench__todo_write' }, { name: 'tool_invoke_edit', input: { name: 'todo_write', arguments: {} } }, { name: 'tool_invoke_edit', input: { name: 'file_edit' } }, { name: 'todo_write_backup' }, {}, null].map(tellsPlan),
    ['todo_write', 'todo_write', '', '', '', '']);
  assert.deepEqual(lines([todo('done'), { name: 'todo_write', input: { items: [] } }]), [['Progress', '', 'todo_write0,todo_write1']], 'the list was cleared: there is no number');
  assert.deepEqual(quietPlans([step(todo('done', 'pending'), 0), { ...step(todo('done', 'done'), 1), state: 'running' }]).map(row => row.verb), ['Progress 1/2'], 'what is not done yet is not said');
  assert.deepEqual(lines([{ name: 'tool_invoke_edit', input: { name: 'todo_write', arguments: todo('done').input } }]), [['Progress 1/1', '', 'tool_invoke_edit0']]);
  const failed = quietPlans([{ ...step(todo('done'), 0), plan: '', state: 'error' }]);
  assert.equal(failed[0].state, 'error', 'a call that failed is a step like any other');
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

const planned = () => {
  const call = (id, one, result = { ok: true }) => ({ id, result, ...one }), tool = id => ({ type: 'tool', id: 's' + id, toolCallId: id, status: 'done' });
  return { id: 'm', role: 'assistant', turnSeq: 1, createdAt: '2027-01-01T08:00:00.000Z', traceId: 't', content: 'Done.', toolCalls: [call('a', todo('in_progress', 'pending')), call('b', reach('m1')), call('c', { name: 'file_read', input: { path: 'D:/x.csv' } }), call('d', todo('done', 'in_progress'))],
    segments: [tool('a'), tool('b'), { type: 'mission', id: 'g', missionId: 'g', completed: 1, total: 4, status: 'updated' }, tool('c'), tool('d'), { type: 'text', id: 'y', text: 'Done.' }] };
};
test('The card of the milestones and the notes of what is planned do not stand in the answer any more, and are no steps of it', async context => {
  const { main, moves } = await answer(context, planned()), card = main.querySelector('.narrative-mission');
  assert.ok('lookStep' in card.dataset); assert.match(main.querySelector('.look-progress button').textContent, /^Done, 1 step/);
  main.querySelector('.look-progress button').click();
  assert.deepEqual(main.querySelector('.look-steps').children.map(row => row.textContent), ['Progress 1/4 Job 1', 'file_read x.csv', 'Progress Job 2']);
  main.querySelector('.look-step').click();
  assert.equal(main.querySelector('.look-steps').firstChild.querySelectorAll('.tool-card[open]').length, 2, 'all that was written can still be read');
  moves.back();
  assert.ok(!('lookStep' in card.dataset)); assert.equal(main.querySelectorAll('.tool-card').length, 4);
});

test('An answer that only tells how far a task is has one line of words, and nothing to press', async context => {
  const { main } = await answer(context, { id: 'm', role: 'assistant', turnSeq: 1, createdAt: '2027-01-01T08:00:00.000Z', content: 'Still waiting.', toolCalls: [], segments: [{ type: 'mission', id: 'g', missionId: 'g', completed: 1, total: 4, status: 'updated' }, { type: 'text', id: 'y', text: 'Still waiting.' }] });
  assert.equal(main.querySelector('.look-progress').textContent, 'Progress 1/4'); assert.equal(main.querySelector('.look-progress button'), null);
});

test('The only step of an answer is open at once; shut by the person it stays shut when the message is drawn anew', async context => {
  const message = { ...planned(), toolCalls: [{ id: 'c', name: 'file_read', input: { path: 'D:/x.csv' }, result: 'rows' }], segments: [{ type: 'tool', id: 'sc', toolCallId: 'c', status: 'done' }, { type: 'text', id: 'y', text: 'Done.' }] }, { main, paint } = await answer(context, message);
  main.querySelector('.look-progress button').click(); const head = () => main.querySelector('.look-step'); assert.equal(head().getAttribute('aria-expanded'), 'true'); head().click();
  paint({ ...message, memoryCheck: { at: 1 } }); assert.equal(head().getAttribute('aria-expanded'), 'false'); head().click(); paint({ ...message, memoryCheck: { at: 2 } }); assert.equal(head().getAttribute('aria-expanded'), 'true');
});

test('While a turn runs, what was said last about the progress is one line in its place; a card that somebody reads is left alone', async context => {
  const { main, box, load, moves } = await answer(context, planned()).then(page => ({ ...page, box: page.main.parentNode.parentNode }));
  const { quietLive, standsAlone } = await load('look-answers.js'), { createStateCards } = await load('turn-pieces.js'), { createLiveSteps } = await load('turn-folds.js'), { el } = await load('util.js'), { t, tCount } = await load('i18n.js'), { toolCard } = await cards({ load });
  const row = el('article', 'message assistant live-turn'), host = el('div', 'msg-main'), narrative = el('div', 'turn-narrative'); row.append(host); host.append(narrative); box.append(row);
  const { narrativeSemanticCard } = createStateCards({ el, t, tCount, humanizeToolName: name => name }), steps = createLiveSteps(narrative, { el, label: count => count + ' done', apart: standsAlone });
  const write = (id, one, status = 'done') => { const card = toolCard({ id, ...one, status: 'running' }); steps.add(id, card.d); card.status.textContent = status; card.status.classList.add(status === 'done' ? 'ok' : 'err'); card.statusbar.className = 'tc-statusbar ok'; steps.settle(id, status); return card.d; };
  const shown = () => narrative.children.map(node => node.dataset.lookPlan ?? node.className.split(' ')[0]);
  const first = write(1, todo('in_progress', 'pending')); quietLive(host);
  assert.deepEqual(shown(), ['Progress 0/2 · Job 1']); assert.equal(first.querySelector('summary').dataset.lookPlan, 'Progress 0/2 · Job 1');
  write(2, reach('m1')); const mission = narrativeSemanticCard({ type: 'mission', missionId: 'g', completed: 1, total: 4, status: 'updated' }); narrative.append(mission); quietLive(host);
  assert.deepEqual(shown(), ['', '', 'Progress 1/4 · Job 1'], 'two notes, then the card of the milestones');
  write(3, { name: 'file_read', input: { path: 'a' } }); write(4, todo('done', 'in_progress')); quietLive(host);
  assert.deepEqual(shown(), ['', '', '', 'tool-card', 'Progress 1/4 · Job 2'], 'the note goes into no fold: the line is where it was said last');
  write(41, todo('done', 'done')); write(42, { name: 'file_read', input: { path: 'b' } }); write(43, { name: 'file_read', input: { path: 'c' } }); quietLive(host);
  assert.deepEqual(shown(), ['', '', '', 'tool-card', '', 'Progress 1/4', 'tool-group']); assert.equal(narrative.lastElementChild.querySelector('.tg-label').textContent, '2 done', 'a fold counts the work');
  narrative.children[3].remove(); const next = toolCard({ id: 45, ...todo('done', 'done', 'done'), result: { ok: true } }); narrative.append(next.d); quietLive(host); assert.equal(next.d.dataset.lookPlan, 'Progress 1/4', 'a turn that is seen as snapshots: as many steps as before, and others'); next.d.remove(); narrative.insertBefore(el('i'), narrative.children[3]); quietLive(host);
  const again = narrativeSemanticCard({ type: 'mission', missionId: 'g', completed: 1, total: 4, status: 'updated' }); mission.replaceWith(again); quietLive(host); assert.equal(again.dataset.lookPlan, '', 'the same card, drawn anew');
  const late = toolCard({ id: 44, ...todo('done', 'done', 'done'), status: 'running' }); steps.add(44, late.d); again.goals = null; again.remove(); quietLive(host); assert.equal(shown().at(-1), 'Progress 2/2', 'it is not written yet'); late.d.remove();
  const lost = write(5, todo('done', 'done'), 'error'); quietLive(host);
  assert.equal(lost.dataset.lookPlan, undefined, 'one that failed is seen as it is');
  narrative.replaceChildren(); const open = write(6, todo('pending')); open.open = true; quietLive(host); write(7, { name: 'file_read', input: {} }, 'error'); write(8, todo('done')); quietLive(host);
  assert.equal(shown()[0], 'Progress 0/1', 'it is open: it stays'); assert.equal(shown().at(-1), 'Progress 1/1');
  moves.back(); assert.equal(box.querySelector('[data-look-plan]'), null, 'the look of today has its cards as they were');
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
  // A copy asks for what is stored: the card that was drawn while the turn ran knows by now where its words come from.
  const { disclosureSourceFor } = await page.load('disclosure-source.js'), { locator, messageSnapshot } = disclosureSourceFor(row.querySelectorAll('pre')[1]);
  assert.deepEqual([locator.sessionId, locator.messageIndex, locator.toolIndex, locator.toolId, locator.slot], ['a', 0, 0, 'one', 'tool-result']); assert.equal(messageSnapshot, JSON.stringify(talk.messages[0]));
  // The next answer read the same file with the same number, and something else came back.
  talk.messages.push({ role: 'assistant', turnSeq: 2, toolCalls: [{ id: 'one', name: 'read', input: { path: 'C:/a/big.csv' }, result: 'new rows' }] }); again();
  assert.match(row.querySelector('.tc-body').textContent, /new rows/); assert.doesNotMatch(row.querySelector('.tc-body').textContent, /Locked/);
  talk.messages.push({ role: 'assistant', turnSeq: 3, toolCalls: [{ id: 'one', name: 'read', input: { path: 'C:/a/big.csv' }, result: { ok: true, quality_gate: 'fail' } }] }); again();
  assert.equal(row.querySelector('.rail-mark').dataset.mark, 'fail'); assert.match(head.textContent, /Quality/i); assert.equal(row.querySelector('em'), null);
  // A call without words, one without a value, and a line of the progress that is shut while another call joins it.
  talk.messages.push({ role: 'assistant', turnSeq: 4, toolCalls: [{ id: 'one', name: 'read', result: null }] }); again();
  assert.equal(disclosureSourceFor(row.querySelectorAll('pre')[1]).document, ''); assert.equal(disclosureSourceFor(row.querySelectorAll('pre')[0]), null);
  const notes = n => Array.from({ length: n }, (_, i) => ({ id: 'n' + i, ...todo('done'), result: { ok: true } })); talk.messages.push({ role: 'assistant', turnSeq: 5, toolCalls: notes(1) }); again();
  const line = pane.querySelector('.look-steps .look-step'); line.click(); line.click(); talk.messages.push({ role: 'assistant', turnSeq: 6, toolCalls: notes(2) }); again(); line.click(); assert.equal(pane.querySelectorAll('.look-steps .tool-card').length, 2);
});
