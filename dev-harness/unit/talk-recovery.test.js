'use strict';
// Both ends of the fast line, with the service and the clock in this process.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'talk-clock-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const s = require('../lib/server-internals').loadServerInternals(['LiveTalkHooks', 'paths', 'flushWorkbenchLogs'], { withEval: true });
fs.mkdirSync(s.paths.logs, { recursive: true });
after(async () => { await s.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
s.__eval(`readConfig = async () => ({liveTalk: true, liveTalkService: 'qwen', liveTalkProviderId: 'test',
  providers: [{id: 'test', baseUrl: 'https://test.invalid', apiKey: 'dummy'}]})`);

async function speaking(t) {
  const events = [];
  let socket;
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() });
  const original = globalThis.WebSocket;
  t.after(() => { globalThis.WebSocket = original; });
  globalThis.WebSocket = class {
    constructor() { socket = this; this.readyState = 1; }
    send() {}
    close() { this.readyState = 3; }
  };
  const post = async (suffix, body) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST' });
    const res = { writeHead() {}, write: row => events.push(JSON.parse(row)), end() {} };
    await s.LiveTalkHooks.handleLineRoutes(req, res, '/api/talk/line' + suffix);
  };
  await post('', {});
  t.after(() => socket.onclose({ code: 1000 }));
  const emit = (type, more) => socket.onmessage({ data: JSON.stringify({ type, ...more }) });
  const act = (act, turn) => post('/act', { line: events[0].id, act, turn });
  emit('session.updated'); await act('finish', 1); emit('response.created'); emit('response.output_text.delta', { delta: '好的' });
  assert.equal(events.at(-1).type, 'words');
  return { emit, act, events, tick: ms => t.mock.timers.tick(ms), closed: () => socket.readyState === 3 };
}

test('only reply progress extends a partial answer, even with the microphone active', async t => {
  const l = await speaking(t);
  l.tick(15000); l.emit('response.audio.delta', { delta: 'AAAA' });
  l.tick(15000); l.emit('response.output_text.delta', { delta: '，标题' });
  l.tick(15000); assert.equal(l.closed(), false);
  await l.act('begin'); l.emit('response.output_text.delta', { delta: '' }); l.tick(6000);
  assert.equal(l.closed(), true);
  assert.equal(l.events.at(-1).why, 'stalled');
});

test('a completed answer goes back to the ordinary idle timeout', async t => {
  const l = await speaking(t);
  l.emit('response.done'); l.tick(89000); assert.equal(l.closed(), false);
  l.tick(1000); assert.equal(l.events.at(-1).why, 'idle');
});

test('the absolute lifetime applies even to a line that is speaking', async t => {
  const l = await speaking(t);
  t.mock.timers.setTime(Date.now() + 110 * 60000 - 1000);
  l.emit('response.output_text.delta', { delta: '还在说' }); l.tick(1000);
  assert.equal(l.events.at(-1).why, 'long'); assert.equal(l.closed(), true);
});

test('a service error ends the answer and the line, a late refusal of cancel does not', async t => {
  const l = await speaking(t);
  await l.act('cancel'); l.emit('error', { error: { code: 'cancel_refused' } }); assert.equal(l.closed(), false);
  await l.act('finish', 2); l.emit('response.created'); l.emit('response.output_text.delta', { delta: '等' });
  l.emit('error', { error: { code: 'failed' } }); l.emit('response.done');
  assert.equal(l.closed(), true); assert.deepEqual(l.events.slice(-2).map(e => e.type), ['wrong', 'shut']);
});

test('the page reports a terminal wrong once and ignores the rest of that stream', async () => {
  const { createTalkLine, createTalkVoice } = await import('../../ruyi-workbench/app/public/js/talk-line.js');
  const log = []; let tell, end;
  const line = createTalkLine({ voice: createTalkVoice(), aloud: () => false, act: async () => {}, open: (_, on) => new Promise(done => { tell = on; end = done; }),
    on: { progress: () => log.push('sound'), words: text => log.push(text), over: () => log.push('over'), trouble: code => log.push(code) } });
  line.begin(); tell({ type: 'line', id: 'L' }); line.finish(); await line.idle();
  tell({ type: 'wrong', ignored: true, code: 'cancel_refused' });
  tell({ type: 'answer', turn: 1 }); tell({ type: 'words', text: '标题' }); tell({ type: 'sound', audio: 'AAAA' }); tell({ type: 'wrong', code: 'failed' });
  assert.equal(line.on, false); tell({ type: 'over' }); tell({ type: 'shut' }); end(); await line.idle();
  assert.deepEqual(log, ['标题', 'sound', 'failed']);
});
