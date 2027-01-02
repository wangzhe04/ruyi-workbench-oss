'use strict';
// A message that the person puts in while Claude Code works, when that program dies (05a claudePutIn): it goes once to the program that is started again, or stands in the thread as not
// delivered and goes along with the next message. What may have been read already is said to be a possible repeat; what was read is not said again.
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { startEngines } = require('../lib/turn-end-fixture');

// Plays Claude Code. Every start takes the next list of steps; what comes in over its input is written down.
const CLAUDE = String.raw`'use strict'; const fs = require('fs'), path = require('path'), gate = process.env.TURN_END_GATE, { starts } = JSON.parse(process.env.TURN_END_SCRIPT);
const file = name => path.join(gate, name), there = name => fs.existsSync(file(name)), pause = () => new Promise(r => setTimeout(r, 10));
const turn = Number(process.env.PUT_IN_TURN), no = fs.readdirSync(gate).filter(name => name.startsWith('start-' + turn + '-')).length, steps = starts[no] || starts.at(-1);
fs.writeFileSync(file('start-' + turn + '-' + no), ''); fs.writeFileSync(file('waiting'), '');
const emit = row => process.stdout.write(JSON.stringify({ session_id: 'claude-native', ...row }) + '\n'), says = (id, part) => emit({ type: 'assistant', message: { id, model: 'claude-test', role: 'assistant', content: [part] } });
let heard = 0, closed = false;
require('readline').createInterface({ input: process.stdin }).on('close', () => { closed = true; }).on('line', line => { const row = JSON.parse(line); if (row.type !== 'user') return answer(row); heard++; fs.appendFileSync(file('heard'), JSON.stringify({ turn, no, text: row.message.content.map(part => part.text || part.type).join('|') }) + '\n'); });
const answer = row => { if (row.type === 'control_request' && !there('deaf')) emit({ type: 'control_response', response: { subtype: 'success', request_id: row.request_id, response: {} } }); };
const DOES = {
  async has(n) { for (let i = 0; i < 400 && heard < n; i++) await pause(); },   // what never comes is then missing in the list
  async wait(name) { while (!there(name)) { if (closed) process.exit(0); await pause(); } }, async mark(name) { fs.writeFileSync(file(name), ''); while (!there(name + '-seen')) await pause(); process.stdout.write('{"type":"sync"}\n'); },
  init() { emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' }); }, asks() { emit({ type: 'system', subtype: 'status', status: 'requesting' }); },
  begins(id) { emit({ type: 'stream_event', event: { type: 'message_start', message: { id } } }); }, streams(text) { emit({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } }); },
  text([id, text]) { says(id, { type: 'text', text }); }, thinks([id, thinking]) { says(id, { type: 'thinking', thinking }); }, calls([id, call, parent]) { emit({ type: 'assistant', parent_tool_use_id: parent, message: { id, model: 'claude-test', role: 'assistant', content: [{ type: 'tool_use', id: call, name: 'Read', input: { file_path: 'x' } }] } }); },
  did([call, parent]) { emit({ type: 'user', parent_tool_use_id: parent, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: call, is_error: false, content: 'ok' }] } }); }, row: emit,
  result(text) { emit({ type: 'result', subtype: 'success', is_error: false, result: text, duration_ms: 5, num_turns: 1, usage: { input_tokens: 10, output_tokens: 7 } }); },
  async ends() { while (!closed) await pause(); process.exit(0); }, dies({ code = 1, says = '' } = {}) { process.stderr.write(says + '\n', () => process.exit(code)); return new Promise(() => {}); },
};
(async () => { for (const step of steps) for (const [name, value] of Object.entries(step)) await DOES[name](value); })();
`;
const NO_SESSION = { code: 1, says: 'No conversation found with session ID: claude-native' };
const well = [{ has: 1 }, { init: 1 }, { asks: 1 }, { begins: 'w1' }, { text: ['w1', 'Done.'] }, { result: 'Done.' }, { ends: 1 }];
const sleep = ms => new Promise(r => setTimeout(r, ms)), realNow = Date.now;
let engines, app, gate, turns = 0, ahead = 0;
before(async () => {
  engines = await startEngines(['steerSessionCore', 'claudePutIn', 'runClaudeSubAgentOnce', 'readConfig', 'nodeSteerDesk', 'SecondFolder', 'createTurnSegmentBuilder', 'rewindSession', 'SessionExecutionHooks', 'runAgentWorkflow', 'activeAgentRuns', 'syncProviderHistoryFromDisplay'], { config: { engineMode: 'interactive', autoResumeClaudeSessions: true } });
  app = engines.app; gate = path.join(engines.root, 'gate'); fs.writeFileSync(path.join(engines.root, 'bin', 'claude.cjs'), CLAUDE);
});
after(async () => { Date.now = realNow; await engines.close(); });
beforeEach(() => { ahead = 0; Date.now = () => realNow() + ahead; for (const name of fs.readdirSync(gate)) fs.rmSync(path.join(gate, name), { recursive: true }); });
const later = ms => { ahead += ms; }, go = name => fs.writeFileSync(path.join(gate, name), '');
// The program has got to a mark, and Ruyi has read all that it said before.
async function reached(name, id) {
  for (let i = 0; i < 800 && !fs.existsSync(path.join(gate, name)); i++) await sleep(10);
  const out = app.activeChildren.get(id).child.stdout, read = new Promise(done => out.on('data', function look(chunk) { if (String(chunk).includes('"sync"')) { out.off('data', look); done(); } })); go(name + '-seen'); await read;
}
const heard = () => { try { return fs.readFileSync(path.join(gate, 'heard'), 'utf8').trim().split('\n').map(JSON.parse); } catch { return []; } };
// What was put in, as the program got it: everything after the sentence of the turn. The context that Ruyi puts in front of a message is not looked at.
const gets = (no = 0, turn = turns) => heard().filter(row => row.turn === turn && row.no === no).slice(1).map(row => row.text), prompt = (no = 0, turn = turns) => heard().find(row => row.turn === turn && row.no === no).text;
const rows = session => session.messages.filter(row => row.steered).map(row => [row.content, row.unheard]), inAnswer = session => (session.messages.findLast(row => row.role === 'assistant').segments || []).filter(part => part.type === 'steer').map(part => part.text);
const put = async (id, text, more) => { const { body } = await app.steerSessionCore({ sessionId: id, text, ...more }); assert.equal(body?.ok, true, JSON.stringify(body)); return body; };
// One turn: `starts` are the steps of each program that is started, `during(id)` runs while it works.
async function turn(starts, during = async () => {}, { session, message = 'Write the report.', end, input } = {}) {
  process.env.PUT_IN_TURN = String(++turns); fs.rmSync(path.join(gate, 'waiting'), { force: true });
  // A test that plays the same steps twice: what the turn before left at the gate is no signal of this one.
  for (const step of starts.flat()) for (const name of [step.mark, step.mark && step.mark + '-seen', step.wait]) if (name) fs.rmSync(path.join(gate, name), { force: true });
  return engines.run('claude', { session, message, script: { starts }, end, input, atGate: during });
}
const next = (out, message = 'Go on.') => turn([well], undefined, { session: out.session, message });
const resumed = async () => (await turn([well])).session;   // the next turn goes on with a conversation of Claude Code
// How a prompt says it.
const UNREAD = '[用户插话,上一回合没有读到] ', MAYBE = '[用户插话,可能已经给过你一次,照它做过的就不要再做] ', times = (text, part) => text.split(part).length - 1;

test('a rejected resume keeps the words, upload and work reference without the withdrawn memory', async () => {
  const session = await resumed(), file = { id: 'piece', name: 'sample.csv' }, dir = path.join(app.__eval('paths').uploads, file.id);
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, file.name), 'a,b');
  const note = { id: 'withdrawn', scope: 'project', type: 'lesson', name: 'Test note', description: 'rule-for-first-attempt', body: 'Test note' };
  await turn([[{ has: 1 }, { mark: 'here' }, { wait: 'go' }, { dies: NO_SESSION }], [{ has: 2 }, ...well]], async id => {
    await reached('here', id);
    assert.ok((await app.__eval('saveMemory')(note, engines.work)).ok);
    const change = async act => {
      const library = await app.__eval('loadMemoryRegistry')(engines.work), entry = library.find(row => row.id === note.id);
      assert.ok((await app.__eval('storeThreadMemories')(id, [{ act, entry: { id: entry.id, scope: entry.scope, born: entry.createdAt }, by: 'person' }], engines.work, library)).ok);
    };
    await change('give'); await put(id, 'Check the figures.', { attachments: [file], workRef: { id: 'work-item' } }); await change('take');
  }, { session });
  assert.match(gets()[0], /rule-for-first-attempt/);
  assert.equal(gets(1).length, 1); assert.match(gets(1)[0], /Check the figures\.[^]*sample.csv[^]*work-item/);
  assert.equal(times([prompt(1), ...gets(1)].join('\n'), 'rule-for-first-attempt'), 0);
});

const question = { row: { type: 'assistant', message: { id: 'q1', model: 'claude-test', role: 'assistant', content: [
  { type: 'tool_use', id: 'call1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which colour?', options: [{ label: 'Blue' }, { label: 'Green' }] }] } },
] } } };
const decision = async id => (await app.__eval('readInterventions')(id)).find(iv => iv.type === 'question');
const card = out => out.session.messages.flatMap(m => m.segments || []).find(s => s.type === 'question');
async function answerNative(rest, by, asks = question) {
  let receipt, pending, saved;
  const out = await turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, asks, { mark: 'asked' }, { wait: 'go' }, { has: 2 }, ...rest]], async id => {
    await reached('asked', id);
    const { id: interventionId } = await decision(id);
    const submit = () => app.__eval('decideIntervention')({ missionId: id, interventionId, source: 'legacy_question', contractRequest: false, ...by,
      payload: { action: 'answer', normalizedAnswer: { ok: true, content: 'Which colour?: Blue', answers: [] } } });
    receipt = await submit(); assert.equal((await submit()).status, 409);
    pending = await decision(id); saved = await app.loadSession(id); later(5000);
  });
  assert.equal(receipt.status, 200); assert.equal(gets().length, 1); assert.match(gets()[0], /<workbench_user_answer>[^]*Blue/);
  assert.equal(pending.status, 'applying'); assert.equal(receipt.body.delivered, false);
  assert.equal(pending.answer.content, 'Which colour?: Blue');
  assert.equal(saved.messages.find(m => m.nativeQuestionId === pending.id)?.unheard, 'maybe');
  return out;
}
test('native question: stdin alone does not answer it, the next turn delivers the answer once', async () => {
  const out = await answerNative([{ dies: { says: 'gone' } }]);
  assert.notEqual(card(out).status, 'answered'); assert.deepEqual(rows(out.session), [['Which colour?: Blue', true]]);
  const again = await next(out); assert.equal(times(prompt(), 'Which colour?: Blue'), 1); assert.match(prompt(), /<workbench_user_answer>/);
  assert.equal(card(again).status, 'answered'); assert.equal((await decision(out.id)).status, 'answered');
  await next(again); assert.doesNotMatch(prompt(), /<workbench_user_answer>/);
});
test('native question: a later model response confirms it even when the child then fails', async () => {
  const out = await answerNative([{ did: ['call1'] }, { asks: 1 }, { begins: 'm2' }, { text: ['m2', 'OK'] }, { dies: {} }]);
  assert.equal(card(out).status, 'answered'); assert.equal((await decision(out.id)).status, 'answered');
  assert.equal(out.session.messages.some(m => m.unheard), false); await next(out); assert.doesNotMatch(prompt(), /<workbench_user_answer>/);
});
test('native question: an interrupted response leaves an uncertain answer for the person', async () => {
  const out = await answerNative([{ did: ['call1'] }, { asks: 1 }, { begins: 'm2' }, { dies: {} }]);
  assert.notEqual(card(out).status, 'answered'); assert.deepEqual(rows(out.session), [['Which colour?: Blue', 'maybe']]);
  const copy = structuredClone(out.session); app.syncProviderHistoryFromDisplay(copy);
  assert.doesNotMatch(JSON.stringify(copy.providerHistory), /Which colour\?: Blue/);
  assert.doesNotMatch(JSON.stringify(app.__eval('compactHistoryFromSession')(out.session)), /Which colour\?: Blue/);
  const later = await next(out); assert.doesNotMatch(prompt(), /Which colour\?: Blue/);
  const repeat = await next(later, 'Which colour?: Blue'); assert.equal(times(prompt(), 'Which colour?: Blue'), 1);
  assert.match(prompt(), /可能已经给过/); assert.equal(card(repeat).status, 'answered');
});
test('native question: a request without a response is uncertain even on a clean exit', async () => {
  const out = await answerNative([{ did: ['call1'] }, { asks: 1 }, { begins: 'm2' }, { result: 'Finished' }, { ends: 1 }]);
  assert.equal(card(out).status, 'unconfirmed'); assert.deepEqual(rows(out.session), [['Which colour?: Blue', 'maybe']]);
});
test('native question: a version that names neither its messages nor its requests: a good end confirms the answer, a crash does not', async () => {
  const bare = { row: { ...question.row, message: { ...question.row.message, id: undefined } } }, goesOn = { row: { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Blue it is.' }] } } };
  for (const [rest, end] of [[[{ result: 'Blue it is.' }, { ends: 1 }], 'answered'], [[{ dies: {} }], 'unconfirmed']]) {
    const out = await answerNative([goesOn, ...rest], undefined, bare);
    assert.equal(card(out).status, end); assert.deepEqual(rows(out.session), [['Which colour?: Blue', end === 'answered' ? undefined : 'maybe']]);
  }
});
test('native question: a retry that dies during the request is not sent automatically a third time', async () => {
  const out = await answerNative([{ result: 'Finished' }, { ends: 1 }]);
  assert.deepEqual(rows(out.session), [['Which colour?: Blue', true]]);
  const retry = await turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { dies: {} }]], undefined, { session: out.session, message: 'Go on.' });
  assert.equal(times(prompt(), 'Which colour?: Blue'), 1); assert.deepEqual(rows(retry.session), [['Which colour?: Blue', 'maybe']]);
  await next(retry); assert.doesNotMatch(prompt(), /Which colour\?: Blue/);
});
test('native question: an answer of the steward is his word and no source for what the person is said to want', async () => {
  for (const by of [{ source: 'steward_relay', who: 'steward' }, { source: 'steward', decidedBy: 'steward', who: 'steward' }, undefined]) {
    const out = await answerNative([{ dies: { says: 'gone' } }], by), turnSeq = out.session.turnSeq;
    const source = await app.__eval('stewardSourceUserTexts')({ sessionId: out.id, turnSeq });
    assert.deepEqual(source, by ? ['Write the report.'] : ['Write the report.', 'Which colour?: Blue'], JSON.stringify(by));
    await next(out); assert.equal(times(prompt(), 'Which colour?: Blue'), 1);
  }
});
test('native question: the turn that read the answer is taken back, and the card does not go on saying that it was answered', async () => {
  const again = await next(await answerNative([{ dies: { says: 'gone' } }]));
  assert.equal(card(again).status, 'answered'); assert.equal(card(again).answerSummary, 'Which colour?: Blue');
  assert.equal((await app.rewindSession(again.id, again.session.turnSeq, { rollbackFiles: false })).ok, true);
  const back = { id: again.id, session: await app.loadSession(again.id) };
  assert.deepEqual(rows(back.session), [['Which colour?: Blue', true]]); assert.equal(card(back).status, 'unconfirmed'); assert.equal(card(back).answerSummary, undefined);
  const once = await next(back); assert.equal(times(prompt(), 'Which colour?: Blue'), 1); assert.equal(card(once).status, 'answered');
});

test('an inbox retry after the last model request cannot mistake the earlier reply for an answer', async () => {
  const message = 'Check the figures.', repeated = app.__eval('stewardRepeatedMessage');
  const out = await turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { text: ['m1', 'Earlier reply'] }, { mark: 'here' }, { wait: 'go' }, { result: 'Earlier reply' }, { ends: 1 }]],
    async id => { await reached('here', id); await put(id, message); });
  assert.deepEqual(rows(out.session), [[message, true]]);
  const check = channel => repeated(out.id, message, channel, { trigger: 'inbox' });
  assert.equal(await check('turn'), null);
  await app.mutateSession(out.id, live => { live.messages.find(row => row.steered).unheard = 'maybe'; });
  assert.equal(await check('turn'), null);
  for (const channel of ['queued', 'steer']) assert.equal((await check(channel)).state, 'running');
  const recovered = await next(out, message); assert.equal(times(prompt(), message), 1);
  assert.equal((await check('turn')).state, 'answered'); assert.equal(recovered.session.messages.some(m => m.unheard), false);
});

test('it dies before it could begin and is started again: the second one gets the message once, after the message of the turn, and the thread has it once', async () => {
  const session = await resumed();
  const out = await turn([[{ has: 1 }, { mark: 'here' }, { wait: 'on' }, { dies: NO_SESSION }], [{ has: 3 }, ...well]], async id => { await reached('here', id); await put(id, 'Use blue.'); await put(id, 'And send it to Li.'); go('on'); }, { session });
  assert.deepEqual([gets(0), gets(1)], [['[用户插话] Use blue.', '[用户插话] And send it to Li.'], ['[用户插话] Use blue.', '[用户插话] And send it to Li.']]);
  assert.match(prompt(1), /Write the report\./); assert.equal(times(prompt(1), 'Use blue.'), 0, 'not in front of the message as well');
  assert.deepEqual(rows(out.session), [['Use blue.', undefined], ['And send it to Li.', undefined]]); assert.equal(out.session.messages.some(row => 'unheard' in row), false);
  assert.deepEqual(inAnswer(out.session), ['Use blue.', 'And send it to Li.']); assert.equal(out.events.filter(event => event.type === 'steered').length, 2, 'the page is told once');
  assert.equal(out.result.result.ok, true); await next(out); assert.equal(times(prompt(), '没有读到') + times(prompt(), '可能已经给过'), 0);
});

test('the second one dies as well: it stands in the thread as not delivered, goes along with the next message once, and not with the one after that', async () => {
  const out = await turn([[{ has: 1 }, { mark: 'here' }, { wait: 'on' }, { dies: NO_SESSION }], [{ has: 2 }, { dies: { says: 'no access' } }]], async id => { await reached('here', id); await put(id, 'Use blue.'); go('on'); }, { session: await resumed() });
  assert.deepEqual([gets(1), rows(out.session), inAnswer(out.session)], [['[用户插话] Use blue.'], [['Use blue.', true]], []]);
  const second = await next(out); assert.equal(times(prompt(), UNREAD + 'Use blue.\n\nGo on.'), 1); assert.deepEqual(rows(second.session), [['Use blue.', undefined]]); assert.equal(second.session.messages.find(row => row.steered).heardIn, second.session.turnSeq);
  await next(second); assert.equal(times(prompt(), UNREAD) + times(prompt(), MAYBE), 0);
});

test('it dies with nobody to start it again. What is known of the message decides how it goes along with the next one', async () => {
  const cases = {
    // In the queue behind a tool that runs: nothing was asked after it.
    'behind a tool': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }], 0, true],
    'while it answers': [[{ streams: 'So' }, { mark: 'here' }, { wait: 'on' }, { streams: ' far' }, { text: ['m1', 'So far'] }], 5000, true],
    // The request with it went out, and its model said nothing yet.
    'asked, no answer yet': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { did: ['t1'] }, { asks: 1 }], 5000, true],
    'the answer has only begun': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { did: ['t1'] }, { asks: 1 }, { begins: 'm2' }], 5000, 'maybe'],
    // Put in around the moment of the request: either way.
    'around the same moment': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { did: ['t1'] }, { asks: 1 }, { begins: 'm2' }, { text: ['m2', 'Blue it is'] }], 300, 'maybe'],
    'read': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { did: ['t1'] }, { asks: 1 }, { begins: 'm2' }, { text: ['m2', 'Blue it is'] }], 5000, undefined],
    'read in a run of its own': [[{ text: ['m1', 'First'] }, { mark: 'here' }, { wait: 'on' }, { result: 'First' }, { init: 1 }, { asks: 1 }, { begins: 'm2' }, { streams: 'Blue' }], 5000, undefined],
    // A failure that the program words itself is no answer, and what a helper of its own hears is not for the message.
    'only the program speaks': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { did: ['t1'] }, { asks: 1 }, { row: { type: 'assistant', message: { id: 's', model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: 'API Error: 529' }] } } }], 5000, true],
    'only its helper works': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { calls: ['h1', 't2', 't1'] }, { did: ['t2', 't1'] }, { calls: ['h2', 't3', 't1'] }], 5000, true],
    // Without streaming it never says when it asks.
    'no stream, read': [[{ calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { did: ['t1'] }, { text: ['m2', 'Blue it is'] }], 5000, undefined, { quiet: true }],
    'no stream, nobody knows': [[{ did: ['t0'] }, { mark: 'here' }, { wait: 'on' }, { text: ['m1', 'Blue it is'] }], 5000, 'maybe', { quiet: true }],
  };
  for (const [name, [steps, wait, want, { quiet } = {}]] of Object.entries(cases)) {
    const out = await turn([[{ has: 1 }, { init: 1 }, ...(quiet ? [] : [{ asks: 1 }, { begins: 'm1' }]), ...steps, { dies: { says: 'gone' } }]], async id => { await reached('here', id); await sleep(2); await put(id, 'Use blue.'); later(wait); go('on'); });
    assert.deepEqual(rows(out.session), [['Use blue.', want]], name); assert.deepEqual(inAnswer(out.session), want ? [] : ['Use blue.'], name);
    await next(out); assert.deepEqual([times(prompt(), UNREAD + 'Use blue.'), times(prompt(), MAYBE + 'Use blue.')], [want === true ? 1 : 0, want === 'maybe' ? 1 : 0], name);
    for (const file of ['here', 'here-seen', 'on']) fs.rmSync(path.join(gate, file));
  }
});

test('stopped by the person: what was not read goes along with the next message; a command of Claude Code does not take it, the message after that does', async () => {
  let id; const out = await turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { begins: 'm1' }, { calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'never' }]], async now => { id = now; await reached('here', id); await put(id, 'Use blue.'); await sleep(50); }, { end: 'stop' });
  assert.deepEqual(rows(out.session), [['Use blue.', true]]);
  const command = await next(out, '/compact'); assert.match(prompt(), /^\/compact/); assert.deepEqual([times(prompt(), 'Use blue.'), rows(command.session)], [0, [['Use blue.', true]]]);
  await next(command); assert.equal(times(prompt(), UNREAD + 'Use blue.'), 1);
});

test('the person sends the unread message anew by itself: it is said once. With other files it is another message', async () => {
  const die = () => turn([[{ has: 1 }, { mark: 'here' }, { wait: 'on' }, { dies: { says: 'gone' } }]], async id => { await reached('here', id); await put(id, 'Use blue.'); go('on'); });
  let out = await next(await die(), 'Use blue.'); assert.deepEqual([times(prompt(), UNREAD), times(prompt(), '可能已经给过'), rows(out.session)], [0, 0, [['Use blue.', undefined]]]);
  // Nobody knows whether it was read: then the one copy has a word about it.
  await app.mutateSession(out.id, saved => { saved.messages.find(row => row.steered).unheard = 'maybe'; }); out = await next({ session: await app.loadSession(out.id) }, 'Use blue.');
  assert.deepEqual([times(prompt(), '[下面这句可能已经给过你一次,照它做过的就不要再做]\n\nUse blue.'), times(prompt(), MAYBE), rows(out.session)], [1, 0, [['Use blue.', undefined]]]);
  for (const name of ['here', 'here-seen', 'on']) fs.rmSync(path.join(gate, name));
  const file = path.join(engines.work, 'blue.csv'); fs.writeFileSync(file, 'a,b'); out = await die();
  await turn([well], undefined, { session: out.session, message: 'Use blue.', input: { attachments: [{ name: 'blue.csv', path: file, size: 3 }] } }); assert.equal(times(prompt(), UNREAD + 'Use blue.'), 1);
});

test('all went well: the thread is what it was before there was a mark, also for a message that was read in the last moment', async () => {
  const out = await turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { begins: 'm1' }, { text: ['m1', 'First.'] }, { mark: 'here' }, { wait: 'on' }, { result: 'First.' }, { init: 1 }, { asks: 1 }, { begins: 'm2' }, { text: ['m2', 'Second.'] }, { result: 'Second.' }, { ends: 1 }]], async id => { await reached('here', id); await put(id, 'Use blue.'); go('on'); });
  assert.deepEqual(Object.keys(out.session.messages.find(row => row.steered)).sort(), ['content', 'createdAt', 'role', 'steered', 'turnSeq']); assert.deepEqual(inAnswer(out.session), ['Use blue.']);
  // It ends by itself, but its last run went wrong: that is no proof.
  const failed = await turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { begins: 'm1' }, { calls: ['m1', 't1'] }, { mark: 'there' }, { wait: 'now' }, { row: { type: 'result', subtype: 'error_during_execution', is_error: true, result: '' } }, { ends: 1 }]], async id => { await reached('there', id); await put(id, 'Use red.'); go('now'); });
  assert.deepEqual(rows(failed.session), [['Use red.', true]]);
});

test('Ruyi itself is gone while it works: on the disk nobody knows, and the next message says so', async () => {
  let onDisk; const out = await turn([[{ has: 1 }, { init: 1 }, { calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { did: ['t1'] }, { text: ['m2', 'Blue it is'] }, { result: 'Blue it is' }, { ends: 1 }]], async id => { await reached('here', id); await put(id, 'Use blue.'); onDisk = (await app.loadSession(id)).messages; go('on'); });
  assert.deepEqual([rows({ messages: onDisk }), rows(out.session)], [[['Use blue.', 'maybe']], [['Use blue.', undefined]]]);
  await app.mutateSession(out.id, saved => { saved.messages = onDisk; }); const second = await turn([well], undefined, { session: await app.loadSession(out.id), message: 'Go on.' });
  assert.equal(times(prompt(), MAYBE + 'Use blue.'), 1); assert.deepEqual(rows(second.session), [['Use blue.', undefined]]);
  // The same for a message that the next turn brings along: it is not lost with that one either, and if that one never begins, nothing has changed.
  await app.mutateSession(out.id, saved => { saved.messages = onDisk; });
  const third = await turn([[{ has: 1 }, { dies: { says: 'gone' } }]], undefined, { session: await app.loadSession(out.id), message: 'Go on.' }); assert.deepEqual(rows(third.session), [['Use blue.', 'maybe']]);
});

test('a sentence with a file that was not read goes along with the next message, both of them, once', async () => {
  const file = { id: 'figures', name: 'figures.csv' }, dir = path.join(app.__eval('paths').uploads, file.id); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, file.name), 'a,b');
  for (const [steps, as, how] of [[[], true, UNREAD], [[{ did: ['t1'] }, { asks: 1 }, { begins: 'm2' }], 'maybe', MAYBE]]) {
    const out = await turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'on' }, { has: 2 }, ...steps, { dies: { says: 'gone' } }]], async id => { await reached('here', id); await put(id, 'Use these figures.', { attachments: [file] }); go('on'); });
    const said = out.session.messages.find(row => row.steered); assert.deepEqual([said.content, said.unheard, said.attachments.map(one => one.name)], ['Use these figures.', as, ['figures.csv']]);
    const second = await next(out); assert.equal(times(prompt(), how + 'Use these figures.'), 1); assert.match(prompt(), /Use these figures\.[^]*figures\.csv[^]*Go on\./);
    assert.deepEqual(rows(second.session), [['Use these figures.', undefined]]); await next(second); assert.equal(times(prompt(), UNREAD) + times(prompt(), MAYBE), 0);
  }
});

test('the same sentence said twice on purpose counts twice: what was read once and not the second time goes along once more; neither read, both do', async () => {
  const twice = async steps => turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { calls: ['m1', 't1'] }, { mark: 'first' }, { wait: 'on' }, { has: 2 }, ...steps, { mark: 'second' }, { wait: 'off' }, { has: 3 }, { dies: { says: 'gone' } }]], async id => {
    await reached('first', id); await put(id, 'One more.'); later(5000); go('on'); await reached('second', id); later(5000); await put(id, 'One more.'); go('off');
  });
  const read = [{ did: ['t1'] }, { asks: 1 }, { begins: 'm2' }, { text: ['m2', 'One more, done.'] }, { asks: 1 }, { begins: 'm3' }, { calls: ['m3', 't3'] }];
  for (const [steps, left] of [[read, [undefined, true]], [[], [true, true]]]) {
    const out = await twice(steps); assert.equal(gets().length, 2); assert.deepEqual(rows(out.session), left.map(as => ['One more.', as]));
    const second = await next(out); assert.equal(times(prompt(), UNREAD + 'One more.'), left.filter(Boolean).length); assert.deepEqual(rows(second.session), [['One more.', undefined], ['One more.', undefined]]);
    await next(second); assert.equal(times(prompt(), UNREAD), 0);
  }
});

test('a read only folder: what is put in before the check has answered was never written. If nothing comes of the turn it stands as not delivered; a program that is started again gets it after the message', async () => {
  const held = path.join(engines.root, 'held'); fs.mkdirSync(held, { recursive: true });
  const thread = async session => { await app.SecondFolder.add(session.id, held); await app.SecondFolder.readOnly(session.id, held); return app.loadSession(session.id); };
  go('deaf'); let out = await turn([[{ wait: 'never' }]], async id => { await put(id, 'Use blue.'); await sleep(50); }, { session: await thread(await engines.thread('claude')), end: 'stop' });
  assert.deepEqual([heard(), rows(out.session)], [[], [['Use blue.', true]]]); fs.rmSync(path.join(gate, 'deaf'));
  const session = await thread(await resumed());
  out = await turn([[{ has: 1 }, { mark: 'here' }, { wait: 'on' }, { dies: NO_SESSION }], [{ has: 2 }, ...well]], async id => { await reached('here', id); await put(id, 'Use red.'); go('on'); }, { session });
  assert.deepEqual([gets(1), rows(out.session)], [['[用户插话] Use red.'], [['Use red.', undefined]]]);
});

test('a step of a crew: the next program gets what the one that died was given, once; if none is started any more, the card of the step says so', async () => {
  const step = async (starts, { says = [], stop } = {}) => {
    process.env.PUT_IN_TURN = String(++turns); process.env.TURN_END_SCRIPT = JSON.stringify({ starts }); engines.use('claude'); const boss = await engines.thread('claude'), events = []; let queue = says;
    const out = await app.runClaudeSubAgentOnce({ config: await app.readConfig(), parentSession: await app.loadSession(boss.id), task: 'HELPER', toolTier: 'read', onEvent: event => events.push(event), subagentId: 'sub_1', permModeOverride: 'bypass', cwd: engines.work, getSteer: () => { const all = queue; queue = []; return all; }, ctrl: stop });
    return { out, said: events.filter(event => /^subagent_steer/.test(event.type)).map(({ type, text, maybe }) => [type, text, maybe]) };
  };
  let at = await step([[{ has: 2 }, { dies: { says: 'overloaded_error' } }], [{ has: 2 }, ...well]], { says: ['Use blue.'] });
  assert.deepEqual([at.out.ok, gets(0), gets(1), at.said], [true, ['[编排者插话] Use blue.'], ['[编排者插话] Use blue.'], [['subagent_steered', 'Use blue.', undefined]]]);
  // It had begun to think about it: the next one hears that it may be a repeat. Without streaming nobody knows more than that.
  at = await step([[{ has: 2 }, { init: 1 }, { thinks: ['m1', 'hm'] }, { dies: { says: 'overloaded_error' } }], [{ has: 2 }, ...well]], { says: ['Use blue.'] });
  assert.deepEqual(gets(1), ['[编排者插话,可能已经给过你一次,照它做过的就不要再做] Use blue.']);
  at = await step([[{ has: 2 }, { dies: { says: 'invalid_api_key' } }]], { says: ['Use blue.'] });
  assert.deepEqual([at.out.ok, at.said], [false, [['subagent_steered', 'Use blue.', undefined], ['subagent_steer_unread', 'Use blue.', false]]]);
  at = await step([[{ has: 2 }, ...well]], { says: ['Use blue.'] }); assert.deepEqual(at.said, [['subagent_steered', 'Use blue.', undefined]]);
  // The word of Ruyi that it shall come to an end was for the program that is gone.
  at = await step([[{ has: 3 }, { dies: { says: 'overloaded_error' } }], [{ has: 2 }, ...well]], { says: Object.assign(['Use blue.', 'Come to an end.'], { kept: 1 }) }); assert.deepEqual([gets(0).length, gets(1)], [2, ['[编排者插话] Use blue.']]);
  at = await step([[{ has: 2 }, { dies: { says: 'invalid_api_key' } }]], { says: Object.assign(['Come to an end.'], { kept: 0 }) }); assert.deepEqual(at.said, [['subagent_steered', 'Come to an end.', undefined]]);
});

test('a step that begins anew after it has failed: it is told again what was said before, and what nobody has asked for stands on its card', () => {
  const run = { id: 'r', nodes: [] }, node = { id: 'a' }, runtime = { steerQueues: new Map([['a', ['Use blue.']]]), autoSteerQueues: new Map([['a', ['Come to an end.']]]) }, desk = app.nodeSteerDesk(run, runtime);
  const first = desk.drain('a'); assert.deepEqual([[...first], first.kept], [['Use blue.', 'Come to an end.'], 1]); runtime.steerQueues.get('a').push('And red.');
  for (let i = 0; i < 2; i++) { desk.again('a'); desk.begins('a'); assert.deepEqual([...desk.drain('a')], ['(这句话是上一次尝试时说的,这一步现在重新开始) Use blue.', ...(i ? ['(这句话是上一次尝试时说的,这一步现在重新开始) And red.'] : ['And red.'])]); }
  desk.begins('a'); desk.again('a'); assert.deepEqual([...desk.drain('a')], [], 'a new round of a step that went well is told nothing');
  runtime.steerQueues.set('a', ['Too late.']); desk.over(node); desk.over(node); assert.deepEqual(node.progressLog.map(row => row.text), ['插话没有送到 · Too late.']);
});

test('the answer of a turn does not show what it has not heard, also if the page is told only afterwards', () => {
  const made = app.createTurnSegmentBuilder(); for (const event of [{ type: 'assistant_delta', text: 'a' }, { type: 'steered', steerId: 's1', text: 'one' }, { type: 'steered', steerId: 's2', text: 'two' }]) made.consume(event, 1);
  made.leaveOutSteers(['s1', 's3']); made.consume({ type: 'steered', steerId: 's3', text: 'three' }, 2); assert.deepEqual(made.snapshot().map(part => part.text), ['a', 'two']);
});

test('a whole run of a crew: a step that fails, or that brought only a part, begins anew and is told what was said to it', async () => {
  const again = '[编排者插话] (这句话是上一次尝试时说的,这一步现在重新开始) Use blue.';
  for (const [node, first] of [[{ failurePolicy: 'retry', maxRetries: 1 }, [{ dies: { says: 'invalid_api_key' } }]], [{ degradedPolicy: 'retry' }, [{ init: 1 }, { calls: ['m1', 't1'] }, { did: ['t1'] }, { text: ['m2', 'A part of the work, and long enough to count as one: '.repeat(3)] }, { dies: { says: 'gone' } }]]]) {
    process.env.PUT_IN_TURN = String(++turns); process.env.TURN_END_SCRIPT = JSON.stringify({ starts: [[{ has: 1 }, { mark: 'here' }, { has: 2 }, ...first], [{ has: 2 }, ...well]] }); engines.use('claude'); const boss = await engines.thread('claude');
    const running = app.runAgentWorkflow({ parentSession: await app.loadSession(boss.id), provider: null, config: await app.readConfig(), nodes: [{ id: 'a', task: 'HELPER', engine: 'claude', toolTier: 'read', ...node }], onEvent() {}, maxNodes: 1, permModeOverride: 'bypass', parentEngine: 'claude', runIdOverride: 'run_' + turns });
    for (let i = 0; i < 800 && !fs.existsSync(path.join(gate, 'here')); i++) await sleep(10);
    app.activeAgentRuns.get('run_' + turns).steerQueues.set('a', ['Use blue.']); go('here-seen'); const out = await running;
    assert.deepEqual([out.ok, gets(0), gets(1)], [true, ['[编排者插话] Use blue.'], [again]], JSON.stringify(node)); for (const name of ['here', 'here-seen']) fs.rmSync(path.join(gate, name));
  }
});

test('what counts as read, event by event: parts of one answer, a message after the end, one that a program before this one may have had', () => {
  const ends = { type: 'result', subtype: 'success', is_error: false }, did = { type: 'user', message: { content: [{ type: 'tool_result' }] } }, part = id => ({ type: 'assistant', message: { id, content: [{ type: 'tool_use' }] } });
  const begin = (...given) => { const row = {}, word = { row, envelope: { message: { content: [{ type: 'text', text: '[用户插话] x' }] } } }, words = app.claudePutIn(...given); return { row, word, words }; };
  // Claude Code begins with a tool while the answer with more of them still comes in: its result stands before the last part of the same answer.
  let { row, word, words } = begin(); words.hear(part('m1')); later(9); words.put(word); later(5000); words.hear(did); words.hear(part('m1')); assert.equal(row.unheard, 'maybe'); assert.equal(words.left(false).length, 1); assert.equal(row.unheard, true);
  ({ row, word, words } = begin()); words.hear(part('m1')); later(9); words.put(word); later(5000); words.hear(did); words.hear(part('m1')); words.hear(part('m2')); assert.equal('unheard' in row, false);
  // Written after the last result, and the program goes without a further run.
  ({ row, word, words } = begin()); words.hear(part('m1')); words.hear(ends); words.put(word); assert.deepEqual([words.left(true).length, row.unheard], [1, true]);
  ({ row, word, words } = begin()); words.hear(part('m1')); words.put(word); words.hear(did); words.hear(part('m2')); words.hear(ends); assert.deepEqual([words.left(true).length, 'unheard' in row], [0, false]);
  // The program before this one may have had it. This one goes without a word of its model, and then it still may have.
  words = app.claudePutIn([{ ...word, state: 'maybe' }]); const [again] = words.waiting(); assert.match(again.envelope.message.content[0].text, /^\[用户插话,可能已经给过你一次/); words.written(again.envelope); words.hear(ends); assert.deepEqual([words.left(true).length, row.unheard], [1, 'maybe']);
});

test('only the program says something, or it goes without a word: what went along with the message is still unread', async () => {
  const die = async () => { const out = await turn([[{ has: 1 }, { mark: 'here' }, { wait: 'on' }, { dies: { says: 'gone' } }]], async id => { await reached('here', id); await put(id, 'Use blue.'); go('on'); }); for (const name of ['here', 'here-seen', 'on']) fs.rmSync(path.join(gate, name)); return out; };
  const says = { type: 'assistant', message: { id: 's', model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text: 'API Error: 529' }] } };
  for (const steps of [[{ row: says }, { dies: { says: 'gone' } }], [{ dies: { code: 0 } }]]) {
    const out = await turn([[{ has: 1 }, { init: 1 }, ...steps]], undefined, { session: (await die()).session, message: 'Go on.' });
    assert.deepEqual([times(prompt(), UNREAD + 'Use blue.'), rows(out.session)], [1, [['Use blue.', true]]]);
  }
});

test('the turn that read it is taken back: it may have been read before that one, and that is still known. A service gets the word as well', async () => {
  const maybe = async () => { const out = await turn([well]); await app.mutateSession(out.id, saved => { saved.messages.splice(1, 0, { role: 'user', content: 'Use blue.', steered: true, turnSeq: 1, createdAt: '2026-01-01T00:00:00.000Z', unheard: 'maybe' }); }); return { session: await app.loadSession(out.id) }; };
  const read = await next(await maybe()); assert.deepEqual(rows(read.session), [['Use blue.', undefined]]);
  assert.equal((await app.rewindSession(read.id, 2, false)).ok, true); const back = await app.loadSession(read.id); assert.deepEqual([rows(back), 'heardIn' in back.messages[1], 'heardMaybe' in back.messages[1]], [[['Use blue.', 'maybe']], false, false]);
  const { session } = await maybe(); app.syncProviderHistoryFromDisplay(session); assert.deepEqual(session.providerHistory.filter(row => String(row.content).includes('Use blue.')).map(row => row.content), [MAYBE + 'Use blue.']);
});

test('a new message takes the place of the turn, and just before that something was put in: it goes along with the new one', async () => {
  const session = await engines.thread('claude'), { admitModel } = app.SessionExecutionHooks; let first, hold, second;
  try {
    first = turn([[{ has: 1 }, { init: 1 }, { asks: 1 }, { begins: 'm1' }, { calls: ['m1', 't1'] }, { mark: 'here' }, { wait: 'never' }]], async id => {
      await reached('here', id); await put(id, 'Use red.');
      // The new turn has read the thread, and waits for its leave. Meanwhile one more is put in.
      const asked = new Promise(resolve => { app.SessionExecutionHooks.admitModel = async (...args) => { resolve(); await new Promise(open => { hold = open; }); return admitModel?.(...args); }; });
      process.env.PUT_IN_TURN = String(++turns); process.env.TURN_END_SCRIPT = JSON.stringify({ starts: [well] });
      second = app.runSessionTurn({ sessionId: id, message: 'Go on.', cwd: engines.work, onEvent() {} }); await asked; await put(id, 'Use blue.'); hold(); await second;
    }, { session, end: 'idle' });
    await first.catch(() => {});
  } finally { app.SessionExecutionHooks.admitModel = admitModel; }
  assert.deepEqual([times(prompt(), UNREAD + 'Use red.'), times(prompt(), UNREAD + 'Use blue.')], [1, 1]); assert.deepEqual(rows(await app.loadSession(session.id)), [['Use red.', undefined], ['Use blue.', undefined]]);
});
