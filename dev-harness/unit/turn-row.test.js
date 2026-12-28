'use strict';
// What stands on the page takes on what is newer (public/js/turn-row.js): the row of a turn at its end, a turn that is seen as snapshots, a
// thread that is read again. Nothing that says the same is drawn a second time, and what the person is at is left to him. The real page
// modules are driven (lib/two-drawings.js). That the end of a turn looks like its thread that is opened again: unit/turn-parity.test.js.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings, outline, shape } = require('../lib/two-drawings');
const { tick } = require('../lib/page-dom');

let two, t, sources, parsed = [], cards = 0, strips = 0;
before(async () => {
  const bind = name => (...args) => sources?.[name](...args), actions = message => { const bar = document.createElement('div'); bar.className = 'msg-actions'; bar.append(Object.assign(document.createElement('button'), { textContent: 'copy ' + message.content })); return bar; };
  const summary = facts => { if (!facts?.filesChanged?.length) return null; cards += 1; const card = document.createElement('div'); card.className = 'turn-summary'; card.textContent = facts.filesChanged.map(row => row.path + (row.reverted ? ' undone' : '')).join(); return card; };
  two = await openTwoDrawings({ renderMarkdown: text => { parsed.push(text); return String(text); }, bindMermaidDocument: bind('bindDisclosureSource'), turnSummaryCard: summary,
    given: { bindDisclosureSource: bind('bindDisclosureSource'), msgActions: actions, turnSummaryCard: summary, attachmentImageUrl: async () => { strips += 1; return ''; } } });
  ({ t } = two); sources = await two.page.load('disclosure-source.js');
});
beforeEach(() => { parsed = []; cards = strips = 0; });
after(() => two?.close());

const says = text => ({ type: 'assistant_delta', text }), thinks = text => ({ type: 'thinking_delta', text }), STOP = { type: 'STOP' }, AWAY = { type: 'AWAY' }, here = does => ({ type: 'HERE', does });
const uses = (id, name = 'file_read', batchId = id) => ({ type: 'tool_use', id, name, input: { path: id }, batchId }), gets = (id, content = 'ok', isError = false) => ({ type: 'tool_result', id, content, isError }), steps = (...ids) => ids.flatMap(id => [uses(id), gets(id)]);
const PIECES = '.bubble, .thinking, .tool-card, .tool-group, .narrative-process-group, .plan-card, .subagent-card, .narrative-state-card, .narrative-steer', piecesOf = row => row.querySelectorAll(PIECES), main = row => row.querySelector('.msg-main');
const head = node => node.querySelector('summary'), plain = row => shape(main(row));
const mark = node => { if (node) document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, anchorNode: node, focusNode: node, getRangeAt: () => ({ intersectsNode: other => other.contains(node) || node.contains(other) }) }); else delete document.getSelection; document.dispatchEvent({ type: 'selectionchange' }); };
const EVERYTHING = [thinks('想'), says('看。'), ...steps('a', 'b', 'c'), uses('bad'), gets('bad', 'no', true), { type: 'permission_request', requestId: 'r', toolName: 'file_write', tier: 'edit' }, { type: 'permission_decision', requestId: 'r', behavior: 'allow' },
  { type: 'plan', planId: 'p', markdown: 'PLAN: 做' }, { type: 'plan_decision', planId: 'p', decision: 'approve' }, { type: 'steered', text: '快点' }, { type: 'subagent', id: 's', state: 'start', task: '查', toolTier: 'read' }, { type: 'subagent', id: 's', state: 'end', ok: true, result: '结论' }, says('好')];

test('at its end a turn stays the row it is: every piece of it, formatted once; what he has opened and the keyboard as well', async () => {
  let stood, texts;
  const { row, sameRow, live, stored } = await two.turn([...EVERYTHING, here(row => { const [thought] = row.querySelectorAll('.thinking'), step = row.querySelectorAll('.tool-card')[3]; thought.open = step.open = true; head(step).focus(); stood = piecesOf(row).filter(node => !node.classList.contains('stream-cursor')); texts = parsed.length; })]);
  assert.ok(sameRow); assert.equal(stood.length, 12); assert.ok(stood.every(node => row.contains(node)), 'the same nodes'); assert.equal(parsed.length, texts + 1 + 3, 'the last words, and then the thread that is opened again: its three texts');
  const step = row.querySelectorAll('.tool-card')[3]; assert.deepEqual([step.open, document.activeElement === head(step), row.querySelector('.thinking').open], [true, true, true]);
  const alone = lines => lines.filter(line => !/^ *(tool-group|narrative-process-group)/.test(line)).map(line => line.trim().replace(' (open)', '')); assert.deepEqual(alone(live), alone(stored)); document.activeElement.blur();   // the step that he is at lies in no fold
});

test('and it is the stored one: its number, its buttons, and whatever is copied out of it knows where it lies', async () => {
  const { row, message, session } = await two.turn(EVERYTHING), index = session.messages.indexOf(message), where = node => { const { locator, document: text } = sources.disclosureSourceFor(node) || { locator: {} }; return [locator.slot, locator.segmentIndex ?? locator.toolId, locator.messageIndex, text]; };
  assert.ok(row.dataset.messageKey && row.dataset.renderSignature); assert.deepEqual([row.dataset.answer, row.dataset.turnOf, row.dataset.sessionId], [message.traceId, undefined, session.id]);
  const bar = main(row).children.filter(node => node.matches('.msg-actions')); assert.deepEqual([bar.length, bar[0].children[0].textContent, bar[0].querySelector('.read-aloud').dataset.key], [1, 'copy ' + message.content, row.dataset.messageKey]);
  const at = type => message.segments.findIndex(segment => segment.type === type);
  assert.deepEqual(where(bar[0]), ['content', undefined, index, message.content]); assert.deepEqual(where(row.querySelector('.bubble')), ['segment-text', at('text'), index, '看。']); assert.deepEqual(where(row.querySelector('.plan-card-body')), ['segment-markdown', at('plan'), index, 'PLAN: 做']);
  const [input, result] = row.querySelector('.tool-card').querySelectorAll('.tc-detail pre'); assert.deepEqual(where(input).slice(0, 3), ['tool-input', 'a', index]); assert.deepEqual(where(result).slice(0, 3), ['tool-result', 'a', index]);
  assert.equal(row.querySelector('.tool-card').id, two.rowOf(message).querySelector('.tool-card').id, 'the record of the steps finds them under the same number'); assert.equal(row.querySelector('.steered-badge').textContent, t('chat.steer'));
});

test('protected copy immediately uses the saved question, reply and tool result after a stop', async () => {
  const { row, session } = await two.turn([...steps('a'), says('partial'), STOP], { end: 'stop' });
  const calls = [], written = [];
  const api = async (_, options) => {
    const body = JSON.parse(options.body);
    if (body.op === 'validate') return {};
    calls.push(body);
    return { protected: true, content: body.slot, proof: 'p', hash: 'h' };
  };
  const { pageModules } = require('../lib/page-module');
  const load = pageModules({ structuredClone, Blob, TextEncoder, crypto, navigator: { clipboard: { write: async ([item]) => written.push(await (await item.data['text/plain']).text()) } },
    ClipboardItem: class { constructor(data) { this.data = data; } } }, {
    './state.js': { state: { currentSession: session, config: { privacyModeV1: 'enhanced' } } },
    './net.js': { api, apiErrorInfo: error => error }, './i18n.js': { t }, './util.js': { toast() {} },
  });
  Object.assign(load('disclosure-source.js'), { disclosureSourceFor: sources.disclosureSourceFor, assertDisclosureSource: sources.assertDisclosureSource });
  const { copyDisclosureSource } = load('privacy-export.js');
  for (const [node, kind] of [[row.previousElementSibling.querySelector('.msg-actions'), 'message'], [row.querySelector('.msg-actions'), 'message'], [row.querySelectorAll('.tc-detail pre')[1], 'tool']]) {
    assert.ok((await copyDisclosureSource(node, { kind }))?.protected);
  }
  assert.deepEqual(calls.map(call => [call.kind, call.sessionId, call.messageIndex, call.slot]), [
    ['clipboard-source', session.id, 0, 'content'], ['clipboard-source', session.id, 1, 'content'], ['clipboard-source', session.id, 1, 'tool-result'],
  ]);
  assert.deepEqual(written, ['content', 'content', 'tool-result']);
});

test('each sign of an incomplete log forces a stored row, even for a reply without segments', async () => {
  for (const missing of [{ eventHead: 1 }, { dropped: 1 }, { shortened: true }]) {
    const run = await two.begin({ ...says('part'), traceId: 'a' }), old = run.row.closest('.message');
    Object.assign(run.turn, missing);
    const segments = missing.dropped ? [] : [{ type: 'text', text: 'entire answer' }];
    await run.end([{ role: 'user', content: 'Go.', turnSeq: 1 }, { role: 'assistant', traceId: 'a', turnSeq: 1, content: 'entire answer', segments }]);
    const answer = run.box.querySelector('.assistant');
    assert.notEqual(answer, old); assert.equal(answer.querySelector('.bubble').textContent, 'entire answer');
  }
});

test('a stored result takes precedence even with the same call id and status', async () => {
  const { live, stored, sameRow } = await two.turn(steps('a'), { stored(session) { session.messages.at(-1).toolCalls[0].result = 'stored'; } });
  assert.ok(sameRow); assert.deepEqual(live, stored); assert.match(live[0], /stored$/);
});

test('300 steps and the index stay in place without building any of them twice', async () => {
  const ids = Array.from({ length: 300 }, (_, i) => 'c' + i);
  const run = await two.begin(...[...steps(...ids), { type: 'turn_summary', filesChanged: [] }, { type: 'result', ok: true }].map(event => ({ ...event, traceId: 'a' })));
  const cards = run.row.querySelectorAll('.tool-card'), record = run.row.querySelector('.turn-record');
  assert.equal(cards.length, ids.length); record.open = true; head(record).focus();
  const segments = ids.map(id => ({ id, type: 'tool', toolCallId: id, status: 'done' }));
  const toolCalls = ids.map(id => ({ id, name: 'file_read', input: { path: id }, result: 'ok' }));
  const make = document.createElement, built = [];
  document.createElement = function (tag, ...args) { const node = make.call(this, tag, ...args); if (tag === 'details') built.push(node); return node; };
  try { await run.end([{ role: 'user', content: 'Go.', turnSeq: 1 }, { role: 'assistant', traceId: 'a', turnSeq: 1, segments, toolCalls }]); }
  finally { document.createElement = make; }
  assert.deepEqual(built.map(node => node.className), ['narrative-process-group']); assert.ok(run.row.isConnected && run.row.closest('.message').dataset.messageKey);
  assert.ok(cards.every(card => card.isConnected)); assert.ok(record.isConnected && record.open && head(record) === document.activeElement); document.activeElement.blur();
});

test('the sentence of the person becomes the stored one, too: only its buttons change', async () => {
  let said, bubble; const { row, session } = await two.turn([says('好'), here(() => { said = document.querySelector('#messages .message.user'); bubble = said.querySelector('.bubble'); })]);
  const now = document.querySelector('#messages .message.user'); assert.ok(now === said && now.contains(bubble) && row.previousElementSibling === now); assert.equal(now.dataset.messageKey.split(':')[0], session.id); assert.equal(sources.disclosureSourceFor(now.querySelector('button')).locator.messageIndex, 0);
});

test('the starting session corrects a stale turn number before matching a repeated prompt', async () => {
  const prompt = turnSeq => ({ role: 'user', content: 'Go.', turnSeq });
  const messages = [prompt(1), { role: 'assistant', content: 'first', turnSeq: 1 }];
  const run = await two.begin({ type: 'session', session: { id: 'sess_runs', turnSeq: 1, messages } }, { ...says('second'), traceId: 'b' });
  const original = run.box.querySelector('.user');
  await run.end([...messages, prompt(2), { role: 'assistant', content: 'second', turnSeq: 2, traceId: 'b' }]);
  assert.equal(sources.disclosureSourceFor(original)?.locator.messageIndex, 2);
  assert.equal(run.box.querySelectorAll('.user').length, 2);
});

test('stopped at work: the step that was cut off says so, the changes come, and nothing else is touched. What he has marked stays marked', async () => {
  let words, others; const script = [says('我写。'), uses('a', 'file_write'), gets('a', { ok: true }), says('再跑。'), uses('b', 'powershell_run'), here(row => { words = row.querySelector('.bubble'); others = [...row.querySelectorAll('.bubble'), row.querySelector('.tool-card')]; mark(words); }), STOP];
  const { row, sameRow } = await two.turn(script, { end: 'stop' }); assert.ok(sameRow); assert.ok(others.every(node => row.contains(node)));
  assert.deepEqual([row.querySelectorAll('.turn-summary').length, row.querySelectorAll('.turn-stopped').length, row.querySelectorAll('.tool-card').at(-1).querySelector('.tc-status').textContent], [1, 1, t('status.stopped')]); mark(null);
});

test('words that he has marked are not taken from under his hand when the thread has more of them: they follow when he lets go', async () => {
  let words; const { row, stored } = await two.turn([says('说一半'), here(row => { words = row.querySelector('.bubble'); mark(words); }), { type: 'CUT' }, says('说完')]);
  assert.ok(row.contains(words)); assert.equal(words.textContent, '说一半'); mark(null); await tick(3); assert.ok(!row.contains(words)); assert.deepEqual(outline(main(row)), stored);
});

test('a snapshot gives its open thought to its own answer when two turns arrive together', async () => {
  const { createTranscriptRows } = await two.page.load('thread-transcript.js'), box = two.page.add('div');
  const segments = [{ type: 'thinking', id: '1', text: '想' }, { type: 'text', id: '2', text: '好' }];
  const row = two.drawRunning({ segments }), thought = row.querySelector('.thinking');
  row.turnSeq = 1; row.dataset.turnOf = 'snap'; row.drawn = { whole: false, locale: (await two.page.load('i18n.js')).getLocale() };
  box.append(row); thought.open = true;
  try {
    const messages = [1, 2].map(turnSeq => ({ role: 'assistant', turnSeq, segments }));
    const rows = createTranscriptRows(box, { id: 'snap', messages }, two.renderStaticMessage);
    rows.put(messages.map(rows.draw));
    assert.deepEqual(box.querySelectorAll('.thinking').map(node => [node === thought, node.open]), [[true, true], [false, false]]);
  } finally { box.remove(); }
});

test('the selected tail of a snapshot waits for release in the stored row', async () => {
  const { createTranscriptRows } = await two.page.load('thread-transcript.js'), box = two.page.add('div');
  const segment = text => ({ type: 'text', id: 's1', text }), row = two.drawRunning({ segments: [segment('tail')] });
  const message = { role: 'assistant', turnSeq: 1, segments: [segment('whole tail')] };
  row.turnSeq = 1; row.dataset.turnOf = 'snap'; row.drawn = { whole: false, locale: (await two.page.load('i18n.js')).getLocale() };
  box.append(row); const words = row.querySelector('.bubble'); mark(words);
  try {
    two.renderRunningTurn(main(row), { role: 'assistant', segments: [segment('new tail')] });
    const rows = createTranscriptRows(box, { id: 'snap', messages: [message] }, two.renderStaticMessage);
    rows.put([rows.draw(message, 0)]);
    assert.ok(!row.isConnected && words.isConnected); assert.equal(words.textContent, 'tail');
    mark(null); await tick(3); assert.equal(box.querySelector('.bubble').textContent, 'whole tail');
  } finally { mark(null); box.remove(); }
});

test('a turn whose beginning this page has forgotten, and one that was drawn in another language: the row comes from the thread; what says the same is taken along', async () => {
  const long = Array.from({ length: 12 }, (_, i) => [uses('t' + i), gets('t' + i, 'x'.repeat(200000))]).flat(); let step, words;
  const { row, sameRow, live, stored } = await two.turn([...long, AWAY, says('好'), uses('z'), here(row => { step = row.querySelectorAll('.tool-card').at(-2); words = row.querySelector('.bubble'); step.closest('.tool-group').open = step.open = true; head(step).focus(); }), gets('z')]);
  assert.equal(sameRow, false); assert.ok(row.contains(step) && row.contains(words) && step.open && document.activeElement === head(step)); assert.deepEqual(live.map(line => line.replace(' (open)', '')), stored); document.activeElement.blur();
  const { setLocale } = await two.page.load('i18n.js');
  try { const other = await two.turn([...steps('a'), here(async row => { row.querySelector('.tool-card').open = true; await setLocale('en-US'); })]); assert.deepEqual([other.sameRow, other.row.querySelector('.tool-card').open, other.row.querySelector('.tc-status').textContent], [false, true, t('status.done')]); } finally { await setLocale('zh-CN'); }
});

// One stream, several answers (a task that goes on until it is done). The thread has a row for each.
test('a turn of several rounds becomes a row for each answer: the pieces go with them, and what he is at', async () => {
  const of = (traceId, ...events) => events.map(event => ({ ...event, traceId })), round = (traceId, id) => of(traceId, thinks('想' + id), ...steps(id), says('答' + id), { type: 'result', ok: true });
  const run = await two.begin(...round('one', 'a'), ...round('two', 'b')), row = run.turn.main.closest('.message'), stood = piecesOf(row), [, second] = row.querySelectorAll('.tool-card'); second.open = true; head(second).focus(); assert.equal(plain(row), 'tdwtd!w');
  const answer = (traceId, id, turnSeq) => ({ role: 'assistant', traceId, turnSeq, content: '答' + id, createdAt: 'c' + turnSeq, segments: [{ id: 'segment-1', type: 'thinking', text: '想' + id }, { id: 'segment-2', type: 'tool', toolCallId: id, name: 'file_read', status: 'done' }, { id: 'segment-3', type: 'text', text: '答' + id }], toolCalls: [{ id, name: 'file_read', input: { path: id }, result: 'ok' }] });
  parsed = []; await run.end([{ role: 'user', content: 'Go.', turnSeq: 1 }, answer('one', 'a', 1), { role: 'user', content: '接着做', turnSeq: 2, source: 'mission-driver' }, answer('two', 'b', 2)]);
  const rows = document.querySelectorAll('#messages .message.assistant'); assert.deepEqual(rows.map(plain), ['tdw', 'td!w']); assert.deepEqual([rows.flatMap(one => piecesOf(one)), parsed.length], [stood, 0], 'the same nodes, and nothing is formatted again');
  assert.equal(document.activeElement, head(second)); assert.ok(rows.every(one => one.dataset.messageKey && main(one).querySelector('.msg-actions'))); document.activeElement.blur();
});

test('a repeated tool id in a later round does not take focus from an earlier step', async () => {
  const round = traceId => [...steps('a'), { type: 'result', ok: true }].map(event => ({ ...event, traceId }));
  const answer = (traceId, turnSeq, result) => ({ ...STORED[1], traceId, turnSeq, segments: [STORED[1].segments[0]], toolCalls: [{ id: 'a', name: 'file_read', input: { path: 'a' }, result }] });
  for (const result of ['ok', 'updated']) {
    const run = await two.begin(...round('one'), ...round('two'));
    const [first, second] = run.row.querySelectorAll('.tool-card');
    first.open = true; head(first).focus();
    await run.end([STORED[0], answer('one', 1, result), answer('two', 2, 'ok')]);
    const [a, b] = run.box.querySelectorAll('.tool-card');
    assert.deepEqual([a === first, b === second, a.open, b.open, document.activeElement === head(a)], [result === 'ok', true, true, false, true]);
    document.activeElement.blur();
  }
});

test('an answer that is not in the thread stays where it is, with everything in it', async () => {
  const run = await two.begin(says('半句'), ...steps('a')), stood = piecesOf(run.row); await run.end(); assert.ok(run.row.isConnected); assert.deepEqual(piecesOf(run.row), stood); assert.equal(main(run.turn.main.closest('.message')).querySelector('.msg-actions'), null);
  const prompt = run.box.querySelector('.user');
  assert.equal(sources.disclosureSourceFor(prompt.querySelector('button'))?.locator.messageIndex, 0, 'the question was saved even though the reply was lost');
});

// ── a sentence that is added while the model works ──
test('a sentence that the model has not read yet stands below everything; it gets its place when it is read, and that is its place in the thread', async () => {
  const run = await two.begin(says('先')), added = [{ text: '快点', files: [] }, { text: '也看表格', files: [] }], seen = () => run.lines().map(line => line.replace(/^\S+: /, ''));
  two.runtime.followed.showWaiting(added); const chip = t('chat.steer'), read = t('chat.steerInjectedBadge'), [first] = run.row.querySelectorAll('.narrative-steer');
  await run.hear(says('说完这句'), uses('a')); assert.deepEqual([seen().at(-2), seen().at(-1), run.row.querySelectorAll('.bubble')[0].textContent], [chip + '快点', chip + '也看表格', '先说完这句'], 'it parts no words');
  await run.hear(gets('a'), { type: 'steered', text: '快点' }, says('好的')); assert.deepEqual(seen().slice(2), [read + '快点', '好的', chip + '也看表格']); assert.ok(run.row.contains(first), 'the same one, it was not drawn again');
  await run.hear({ type: 'steered', text: '也看表格' }, says('看过了')); assert.deepEqual(seen().slice(2), [read + '快点', '好的', read + '也看表格', '看过了']); await run.end();
});

// ── a thread that is read again ──
async function thread(messages) {
  const { createSessionExperienceDomain } = await two.page.load('session-experience.js'), session = { id: 'sess_read', title: 'read', turnSeq: 2, messages };
  const domain = createSessionExperienceDomain({ renderStaticMessage: two.renderStaticMessage, renderRunningTurn: two.renderRunningTurn, messageShell: two.messageShell }); two.state.currentSession = session; document.getElementById('messages').replaceChildren(); domain.renderCurrentSession();
  const rows = () => document.querySelectorAll('#messages .message'), copy = value => JSON.parse(JSON.stringify(value)); return { domain, rows, again: (change = () => {}) => { two.state.currentSession = copy(session); change(two.state.currentSession.messages); domain.renderCurrentSession(); return rows(); } };
}
const STORED = [{ role: 'user', content: '问', turnSeq: 1, createdAt: 'c1' }, { role: 'assistant', traceId: 'x', content: '答', turnSeq: 1, createdAt: 'c2', segments: [{ id: 's1', type: 'tool', toolCallId: 'a', name: 'file_write', status: 'done' }, { id: 's2', type: 'text', text: '答' }], toolCalls: [{ id: 'a', name: 'file_write', input: { path: 'a.txt' }, result: 'ok' }], turnSummary: { filesChanged: [{ path: 'a.txt' }] } }];
test('a filename alone cannot identify a preview when another window supplied the file', async () => {
  const { rows, again } = await thread([{ ...STORED[0], attachments: [{ name: 'a.png' }] }]);
  const bubble = rows()[0].querySelector('.bubble');
  again();
  assert.equal(strips, 1);
  const [row] = again(messages => { messages[0].attachments[0].id = 'upload'; });
  assert.equal(strips, 2);
  assert.equal(row.querySelector('.bubble'), bubble);
});
test('copying from a reused answer after an insertion uses the new message index and contents', async () => {
  const { rows, again } = await thread([STORED[0], { ...STORED[1], id: 'answer' }]);
  const bubble = rows()[1].querySelector('.bubble');
  const marker = { role: 'system', source: 'compact', compactKind: 'auto', compactMeta: { beforeTokens: 100, afterTokens: 10, evaporated: 1 } };
  const [, record, row] = again(messages => messages.splice(1, 0, marker));
  assert.ok(record.querySelector('.compact-record'));
  assert.equal(row.querySelector('.bubble'), bubble);
  for (const node of [bubble, row.querySelector('.msg-actions'), row.querySelector('.tc-detail pre')]) {
    const source = sources.disclosureSourceFor(node);
    assert.equal(source.locator.messageIndex, 2);
    assert.equal(source.messageSnapshot, JSON.stringify(two.state.currentSession.messages[2]));
  }
});
test('a message without segments refreshes the copy source when its metadata changes', async () => {
  const { again } = await thread([STORED[0], { ...STORED[1], segments: undefined }]);
  const [, row] = again(messages => { messages[1].turnSummary.filesChanged[0].reverted = true; });
  for (const node of [row.querySelector('.bubble'), row.querySelector('.tc-detail pre')]) {
    assert.equal(sources.disclosureSourceFor(node).messageSnapshot, JSON.stringify(two.state.currentSession.messages[1]));
  }
});
test('a reordered tool input in the reading column keeps its displayed text and copy source in sync', async () => {
  const { createThreadTranscript } = await two.page.load('thread-transcript.js'), host = two.page.add('div');
  const column = createThreadTranscript({ renderStaticMessage: two.renderStaticMessage });
  const paint = input => column.paint(host, { id: 'read', messages: [{ ...STORED[1], toolCalls: [{ ...STORED[1].toolCalls[0], input }] }] });
  try {
    paint({ path: 'a', text: 'b' }); paint({ text: 'b', path: 'a' });
    const pre = host.querySelector('.tc-detail pre'), source = sources.disclosureSourceFor(pre);
    assert.equal(source.messageSnapshot, JSON.stringify(source.shown().messages[0]));
    assert.equal(pre.textContent, source.document);
  } finally { host.remove(); }
});
test('a thread that is read again as a whole: the same rows stand there; where something says something else, only that is drawn anew', async () => {
  const { rows, again } = await thread(STORED), stood = rows(), [, answer] = stood; answer.querySelector('.tool-card').open = true; parsed = []; cards = 0;
  assert.deepEqual([again(), parsed.length, cards], [stood, 0, 0]);
  const pieces = piecesOf(answer), now = again(messages => { messages[1].turnSummary.filesChanged[0].reverted = true; }); assert.deepEqual([now, piecesOf(answer), answer.querySelector('.turn-summary').textContent, parsed.length, answer.querySelector('.tool-card').open], [stood, pieces, 'a.txt undone', 0, true]);
  const step = answer.querySelector('.tool-card'); again(messages => { messages[1].toolCalls[0].result = 'something else'; }); const other = answer.querySelector('.tool-card'); assert.deepEqual([rows()[1] === answer, other === step, other.open, other.textContent.includes('something else')], [true, false, true, true]);
});
test('in another language everything is drawn anew, and what he has opened in an older answer stays open', async () => {
  const { domain, rows } = await thread(STORED), [, answer] = rows(), { setLocale } = await two.page.load('i18n.js'); answer.querySelector('.tool-card').open = true; head(answer.querySelector('.tool-card')).focus();
  try { await setLocale('en-US'); domain.renderCurrentSession(); const [, now] = rows(), step = now.querySelector('.tool-card'); assert.deepEqual([now === answer, step.open, document.activeElement === head(step), step.querySelector('.tc-status').textContent], [false, true, true, t('status.done')]); } finally { await setLocale('zh-CN'); document.activeElement.blur(); }
});
test('the column that only reads takes on what is newer in the same way', async () => {
  const { createThreadTranscript } = await two.page.load('thread-transcript.js'), host = two.page.add('div'), column = createThreadTranscript({ renderStaticMessage: two.renderStaticMessage }), paint = messages => { column.paint(host, { id: 'sess_column', turnSeq: 1, messages: JSON.parse(JSON.stringify(messages)) }); return host.querySelector('.assistant'); };
  const row = paint(STORED.slice(0, 2)), step = row.querySelector('.tool-card'); step.open = true; head(step).focus(); parsed = []; assert.equal(paint(STORED), row);
  const more = [STORED[0], { ...STORED[1], segments: [...STORED[1].segments, { id: 's3', type: 'error', text: 'boom' }] }], now = paint(more); assert.deepEqual([now === row, now.contains(step), step.open, now.querySelector('.msg-error').textContent, parsed.length], [false, true, true, 'boom', 0]); assert.equal(now.querySelectorAll('.msg-actions button').length, 0);
  assert.equal(document.activeElement, head(step)); host.remove();
});
