'use strict';
// GET /api/chat/follow (13bs): a page that did not start the turn reads the same events as the one that did, from the beginning,
// whoever started it and whichever engine runs it. Reading never touches the turn.
const { test, before, after } = require('node:test'), assert = require('node:assert/strict'), http = require('node:http');
const { ENGINES, startEngines } = require('../lib/turn-end-fixture');
let engines, s, server;
before(async () => {
  engines = await startEngines(['ThreadHooks', 'handleApi', 'RUNTIME', 'turnLogs', 'FOLLOW_LOG_CHARS', 'FOLLOW_READERS_MAX', 'STEWARD_SESSION_ID', 'openThread']);
  s = engines.app; s.RUNTIME.token = 't';
  server = http.createServer((req, res) => s.handleApi(req, res, req.url.split('?')[0])); await new Promise(done => server.listen(0, '127.0.0.1', done));
});
after(async () => { server.closeAllConnections(); server.close(); await engines.close(); });

const wait = ms => new Promise(go => setTimeout(go, ms));
function follow(id) {
  const stop = new AbortController(), lines = []; let began; const first = new Promise(go => { began = go; });
  const done = (async () => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}/api/chat/follow?sessionId=${id}`, { headers: { 'x-wcw-token': 't' }, signal: stop.signal });
    if (r.status !== 200) { const body = await r.text(); began(); return { status: r.status, code: body ? JSON.parse(body).error.code : '' }; }
    let text = '';
    try {
      for await (const chunk of r.body.pipeThrough(new TextDecoderStream())) { text += chunk; for (let at; (at = text.indexOf('\n')) >= 0; text = text.slice(at + 1)) lines.push(JSON.parse(text.slice(0, at))); began(); }
    } catch (error) { if (!stop.signal.aborted) throw error; }
    return { status: 200, lines };
  })();
  done.catch(() => began());
  return { first, done, lines, leave: () => stop.abort() };
}
// What a turn said and did. Pieces of one text count together; the time of a line and the conversation itself are not compared.
function plain(events) {
  const out = [];
  for (const { ts, ...event } of JSON.parse(JSON.stringify(events))) {
    if (event.type === 'session' || event.type === 'raw_line' || event.type.startsWith('follow')) continue;
    const last = out[out.length - 1];
    if (/_delta$/.test(event.type) && last?.type === event.type && last.subagentId === event.subagentId) last.text += event.text; else out.push(event);
  }
  return out;
}

for (const engine of ENGINES) for (const source of engine === 'provider' ? ['http', 'steward', 'agent_wake'] : ['http', 'steward']) test(`${engine}, started by ${source}: who comes in the middle reads the whole turn`, async () => {
  let late, left;
  const turn = await engines.run(engine, { script: { says: 'First I look.' }, input: { source, ...(source === 'agent_wake' ? { messageMeta: { origin: 'agent_wake' } } : {}) }, async atGate(id) {
    left = follow(id); await left.first; left.leave();
    late = follow(id); await late.first;
  } });
  const got = await late.done, [head] = got.lines;
  assert.equal(got.status, 200); assert.deepEqual([head.type, head.sessionId, head.turnSeq, head.dropped], ['follow', turn.id, 1, 0]); assert.ok(head.execution.driverRunId, 'Stop needs the identity of the turn');
  assert.deepEqual(plain(got.lines), plain(turn.events)); assert.ok(plain(turn.events).length > 4);
  assert.ok(got.lines.every((line, i) => i < 2 || Date.parse(line.ts) >= Date.parse(got.lines[1].ts)), 'the time is the one at which it happened');
  assert.ok(turn.session.messages.findLast(m => m.role === 'assistant').content.includes('report.md'), 'the one that left did not stop it');
  assert.equal((await follow(turn.id).done).status, 204, 'nothing runs any more');
});

test('a thread that rests has nothing to follow, the steward has its own entry, a wrong id is refused', async () => {
  const { id } = await s.openThread({ by: 'user', title: 'quiet', cwd: engines.work });
  assert.deepEqual([await follow(id).done, await follow(s.STEWARD_SESSION_ID).done, await follow('../x').done].map(got => [got.status, got.code]), [[204, ''], [403, 'steward.forbidden'], [400, 'session.id_invalid']]);
});

// The rules of the log itself, without an engine: a turn is only its entry in turnSettlers.
const run = (id, runId, session = { id, turnSeq: 5 }) => { const entry = { driverRunId: runId, sessionId: id, turnSeqAtStart: 4, phase: 'running' }; s.turnSettlers.set(id, entry); return event => s.ThreadHooks.turnEvent(session, runId, event); };
const end = id => { s.turnSettlers.delete(id); s.RUYI_EVENTS.emit('thread.state', { sessionId: id }); };

test('a long turn: the oldest go first, the reader is told how many, and the newest are there', async () => {
  const id = 'sess_00000000000000f1', tell = run(id, 'r1'), big = 'x'.repeat(100_000);
  for (let i = 0; i < 40; i++) tell({ type: 'tool_result', id: 'call-' + i, content: big });
  const log = s.turnLogs.get(id); assert.ok(log.chars <= s.FOLLOW_LOG_CHARS); assert.equal(log.rows.length + log.dropped, 40);
  const reader = follow(id); await reader.first; tell({ type: 'assistant_delta', text: 'last words' }); await wait(120); end(id);
  const { lines } = await reader.done;
  assert.equal(lines[0].dropped, log.dropped); assert.equal(lines[1].id, 'call-' + log.dropped); assert.equal(lines.at(-1).text, 'last words');
});

test('pieces keep their order and their speaker, and the conversation is not kept', async () => {
  const id = 'sess_00000000000000f2', tell = run(id, 'r1');
  tell({ type: 'session', session: { id, messages: [{ role: 'user', content: 'all of it' }] } }); tell({ type: 'raw_line', line: 'debug' });
  const said = [{ type: 'assistant_delta', text: 'a', traceId: 't' }, { type: 'assistant_delta', text: 'b', traceId: 't' }, { type: 'thinking_delta', text: 'c', traceId: 't' }, { type: 'assistant_delta', text: 'd', subagentId: 'k' }, { type: 'assistant_delta', text: 'e' }, { type: 'tool_use', id: '1', name: 'x' }];
  said.slice(0, 3).forEach(tell); const reader = follow(id); await reader.first; said.slice(3).forEach(tell);
  assert.equal(JSON.stringify(s.turnLogs.get(id).rows).includes('all of it'), false); assert.equal(s.turnLogs.get(id).rows.length, 5, 'pieces of one text are one row, as the engines send them'); end(id); assert.equal(s.turnLogs.has(id), false, 'nothing is kept');
  assert.deepEqual(plain((await reader.done).lines), plain(said));
});

test('a turn that was overtaken: its readers end, its late words go nowhere, the new one starts anew', async () => {
  const id = 'sess_00000000000000f3', old = run(id, 'r1'); old({ type: 'assistant_delta', text: 'old' });
  const reader = follow(id); await reader.first;
  const next = run(id, 'r2'); next({ type: 'assistant_delta', text: 'new' }); old({ type: 'assistant_delta', text: 'too late' });
  assert.deepEqual(plain((await reader.done).lines), [{ type: 'assistant_delta', text: 'old' }]);
  const second = follow(id); await second.first; end(id); assert.deepEqual(plain((await second.done).lines), [{ type: 'assistant_delta', text: 'new' }]);
});

// Neither in the thread nor in an event, so whoever comes later has to be told.
test('the first line names the sentences that were added and are not read yet', async () => {
  const id = 'sess_00000000000000f9', tell = run(id, 'r1'), reg = { steerQueue: ['only text', { steerId: 'one', text: 'with a file', queueId: 'q1', mode: 'queue', attachments: [{ id: 'f1', name: 'a.txt', path: 'C:/secret/a.txt', textPreview: 'inside' }] }] };
  tell({ type: 'assistant_delta', text: 'x' }); s.activeChildren.set(id, reg);
  try {
    const first = follow(id); await first.first; assert.deepEqual(first.lines[0].waiting, [{ text: 'only text', files: [] }, { steerId: 'one', text: 'with a file', queueId: 'q1', files: [{ id: 'f1', name: 'a.txt' }] }], 'queue ID and file names without file contents');
    reg.steerQueue.length = 0; const second = follow(id); await second.first; assert.deepEqual(second.lines[0].waiting, []); first.leave(); second.leave();
  } finally { s.activeChildren.delete(id); end(id); }
});

// A task that goes on until it is done is one run with many rounds. What a round has said stands in the thread when it has its result.
test('a run with several rounds: who comes in the second reads only the second, who was there reads on', async () => {
  const id = 'sess_00000000000000f6', session = { id, turnSeq: 5 }, tell = run(id, 'r1', session), first = follow(id); await first.first;
  tell({ type: 'assistant_delta', text: 'round one' }); tell({ type: 'result', ok: true, subagentId: 'k' }); tell({ type: 'assistant_delta', text: ' goes on' }); tell({ type: 'result', ok: true });
  assert.equal((await follow(id).done).status, 204, 'between two rounds there is nothing to read');
  tell({ type: 'mission', state: 'next' }); session.turnSeq = 6; tell({ type: 'assistant_delta', text: 'round two' }); const second = follow(id); await second.first; end(id);
  const late = (await second.done).lines; assert.equal(late[0].turnSeq, 6); assert.deepEqual(plain(late).map(event => event.text || event.type), ['mission', 'round two']);
  assert.deepEqual(plain((await first.done).lines).map(event => event.text || event.type), ['round one', 'result', ' goes on', 'result', 'mission', 'round two']);
});

test('a thread that another program holds for one step is no turn; an event that cannot be prepared ends the reading', async () => {
  const held = 'sess_00000000000000f7'; s.turnSettlers.set(held, { driverRunId: 'r1', sessionId: held }); assert.equal((await follow(held).done).status, 204); s.turnSettlers.delete(held);
  const id = 'sess_00000000000000f8', tell = run(id, 'r1'), reader = follow(id); await reader.first; const broken = { type: 'tool_result' }; Object.defineProperty(broken, 'content', { enumerable: true, get() { if (this.read) throw new Error('unreadable'); this.read = 1; return 'x'; } }); Object.defineProperty(broken, 'read', { writable: true, enumerable: false, value: 0 });
  tell(broken); await assert.rejects(reader.done); for (let i = 0; i < 50 && s.turnLogs.get(id).readers.size; i++) await wait(20); assert.equal(s.turnLogs.get(id).readers.size, 0); end(id);
});

test('at most a few readers for one turn; one that leaves makes room', async () => {
  const id = 'sess_00000000000000f4'; run(id, 'r1')({ type: 'assistant_delta', text: 'x' });
  const readers = Array.from({ length: s.FOLLOW_READERS_MAX }, () => follow(id)); await Promise.all(readers.map(one => one.first));
  assert.deepEqual((await follow(id).done), { status: 503, code: 'events.too_many_clients' });
  readers[0].leave(); for (let i = 0; i < 100 && s.turnLogs.get(id).readers.size === s.FOLLOW_READERS_MAX; i++) await wait(20);
  const again = follow(id); await again.first; end(id); assert.equal((await again.done).status, 200);
});

// What must not reach a screen is taken out for each reader, also when it was said before the reader came and in two pieces.
test('every reader has its own protection', async () => {
  const id = 'sess_00000000000000f5', tell = run(id, 'r1'), marker = '[RUYI_LOCAL_DATA_WITHHELD]';
  tell({ type: 'assistant_delta', text: 'before ' + marker.slice(0, 9) }); tell({ type: 'tool_use', id: '1', name: 'x' }); tell({ type: 'assistant_delta', text: marker.slice(9) + marker });
  const reader = follow(id); await reader.first; tell({ type: 'assistant_delta', text: ' live ' + marker.slice(0, 5) }); tell({ type: 'assistant_delta', text: marker.slice(5) + ' after' }); end(id);
  const text = plain((await reader.done).lines).map(event => event.text || '').join('|');
  assert.ok(!text.slice(text.indexOf('live')).includes(marker) && text.includes('live') && text.includes(' after'), text);
});
