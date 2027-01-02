'use strict';
// Plan 170, item 4: one event whose text the provider never takes (a content check, HTTP 400) must not hold up everything behind it.
//
// Before: every batch began with it and failed, the others waited for ever while the person was answered as if nothing was wrong; after a
// restart it came back for a day, and nothing in the talk told of it.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const world = require('../lib/steward-restart-world');
const { file, json, inbox, queued, thread, look } = world;
const REFUSED = { status: 400, json: { error: { message: 'data_inspection_failed' } } };
let app, id, told = [];
before(async () => { await world.open(); app = await world.start(); id = await thread(app, '合同'); await look(app); });
after(() => world.close());
beforeEach(() => { told = []; world.fast = true; });
const last = () => Math.max(0, ...inbox().map(row => row.inboxSeq));
const news = req => { const text = String(req.messages.findLast(message => message.role === 'user')?.content || ''); return text.startsWith('[收件箱]') ? text.match(/事\d+号\S*/g) || [] : []; };
const refuse = when => { world.answer = req => { const list = news(req); if (when(list)) return REFUSED; told.push(...list); return null; }; };
async function arrive(...words) {                             // the rows lie in the inbox, the program starts
  world.crash(); const from = last();
  fs.appendFileSync(file('inbox-v1.ndjson'), words.map((summary, i) => JSON.stringify({ inboxSeq: from + i + 1, kind: 'adopted', sessionId: id, missionId: id, runId: '', seq: 's' + (from + i + 1), at: new Date().toISOString(), payload: { summary }, count: 1 })).join('\n') + '\n');
  world.pauses.length = 0; app = await world.start();
}
const until = async done => { for (let i = 0; i < 4000; i++) { if (done()) return; await new Promise(resolve => setTimeout(resolve, 10)); } assert.fail('not reached: ' + JSON.stringify([queued(app).length, told, world.pauses])); };
const idle = () => !app.stewardRunnerRuntime.queue.length && !app.stewardRunnerRuntime.inflight && !app.stewardRunnerRuntime.taken.length;

test('[1] eight wait, the first is refused: the others are told once, it is put aside with a line for the person', async () => {
  refuse(list => list.some(word => word.includes('拒收')));
  await arrive('事1号拒收', ...Array.from({ length: 7 }, (_, i) => `事${i + 2}号`)); await until(idle);
  assert.deepEqual([...told].sort(), Array.from({ length: 7 }, (_, i) => `事${i + 2}号`), 'each of the others once');
  const talk = await app.loadSession('steward'), lines = talk.messages.filter(message => message.steward?.trigger?.kind === 'set_aside');
  assert.equal(lines.length, 1); assert.match(lines[0].content, /「合同」.*模型一直处理不了/); assert.deepEqual(lines[0].steward.acts.map(act => [act.kind, act.sessionId]), [['open_thread', id]]);
  assert.doesNotMatch(JSON.stringify(talk.providerHistory), /拒收|模型一直处理不了/, 'and nothing of it goes to the model again');
  assert.ok(world.pauses.length < 12 && Math.max(...world.pauses) <= 8000, 'found within a minute: ' + world.pauses);
  assert.equal(json('handled-v1.json').upTo, last());
  app = await world.start(); assert.deepEqual(queued(app), [], 'a restart does not bring it back');
});

test('[2] the model refuses everything (a wrong name of the model): nothing is thrown away, the pauses grow, and all is told when it works', async () => {
  let broken = true; refuse(() => broken);
  await arrive('事1号', '事2号', '事3号', '事4号'); await until(() => world.pauses.length >= 24);
  const state = await app.StewardHooks.runnerState(world.config);
  assert.deepEqual([state.retry.why, Math.max(...world.pauses)], ['refused', 600000]);
  broken = false; await until(idle);
  assert.deepEqual([...told].sort(), ['事1号', '事2号', '事3号', '事4号']);
});

test('[3] it waits alone: put aside only after the model has answered something else', async () => {
  refuse(list => list.length > 0);
  await arrive('事1号'); await until(() => world.pauses.length >= 6);
  assert.equal(queued(app).length + app.stewardRunnerRuntime.taken.length, 1, 'nothing speaks for the model yet: it stays');
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '在吗' })).ok, true);
  await until(idle);
  assert.equal((await app.loadSession('steward')).messages.filter(message => message.steward?.trigger?.kind === 'set_aside').length, 2);
});

// An error after the answer has begun carries no HTTP number. Before: every such error was a refusal by the model, and one failure alone was
// enough: number 3 was written down as handled, and the talk said that the model does not accept it.
const broken = type => [{ choices: [{ index: 0, delta: { role: 'assistant', content: '{"say":"我' }, finish_reason: null }] }, { error: { message: 'Sorry about that!', type } }];
const setAside = async () => ((await app.loadSession('steward').catch(() => null))?.messages || []).filter(message => message.steward?.trigger?.kind === 'set_aside').length;
for (const type of ['server_error', 'odd_error']) test('[4] ' + type + ' three times for all, a success, once more for one alone: all are told, none is put aside', async () => {
  const was = await setAside(); world.answer = req => { const list = news(req); if ([1, 2, 3, 5].includes(world.pauses.length)) return broken(type); told.push(...list); return null; };
  await arrive('事1号', '事2号', '事3号', '事4号'); await until(idle);
  assert.deepEqual([[...told].sort(), await setAside(), json('handled-v1.json').upTo], [['事1号', '事2号', '事3号', '事4号'], was, last()]);
});

test('[5] an error that nobody knows, always for the same one: it is put aside after one more try alone', async () => {
  const was = await setAside(); world.answer = req => { const list = news(req); if (list.some(word => word.includes('怪'))) return broken('odd_error'); told.push(...list); return null; };
  await arrive('事1号怪', '事2号', '事3号'); await until(idle);
  assert.deepEqual([[...told].sort(), await setAside()], [['事2号', '事3号'], was + 1]);
});

test('[6] what is a refusal: a clear one, one that nobody knows, and everything that may pass', () => {
  const kind = (detail, errorClass = 'provider_error') => app.stewardRefusal(errorClass, detail);
  for (const detail of ['HTTP 400: data_inspection_failed', 'HTTP 422: x', 'Anthropic refusal: x', 'Provider stream error: data_inspection_failed: x', 'Provider stream error: content_filter']) assert.equal(kind(detail), 'sure', detail);
  for (const detail of ['Provider stream error: odd: x', 'Responses failed (no error detail)']) assert.equal(kind(detail), 'maybe', detail);
  assert.equal(kind('五次都是同一个调用', 'tool_loop'), 'maybe');
  for (const detail of ['HTTP 500: x', 'HTTP 503: moderation', 'HTTP 429: x', 'Provider stream error: server_error: x', 'Provider stream error: 503: x', 'Provider error: rate_limit_exceeded: x', 'Provider stream error: service_unavailable',
    'Anthropic stream error: overloaded_error: x', 'Anthropic stream error: api_error: x', 'Responses failed: The server had an error while processing your request.']) assert.equal(kind(detail), '', detail);
  // The talk of the steward could not be read or written at that moment: not the model at all.
  for (const errorClass of ['launch_error', 'launch_error:not_saved', 'may_have_executed:answer_not_saved', 'network_down', 'provider_no_credit', '']) assert.equal(kind('HTTP 400: x', errorClass), '', errorClass);
});

test('[7] a refused event waits alone for its ten minutes: a new hand-over goes first, within seconds', async () => {
  refuse(list => list.some(word => word.includes('拒收')));
  await arrive('事1号拒收'); await until(() => world.pauses.length >= 10); world.fast = false;
  const rt = app.stewardRunnerRuntime; await until(() => rt.debounceTimer && !rt.inflight && !rt.taken.length); assert.ok(rt.debounceMs > 60000);
  const event = { inboxSeq: 0, kind: 'adopted', sessionId: id, missionId: id, runId: '', seq: 'new', at: new Date().toISOString(), payload: { summary: '事9号' }, count: 1 };
  app.stewardOnInboxBatch([event]);
  assert.equal(rt.debounceMs, 5000, 'before: what was left of the ten minutes');
  assert.ok(Date.parse((await app.StewardHooks.runnerState(world.config)).retry.at) - Date.now() <= 5000, 'and the page says that moment');
  clearTimeout(rt.debounceTimer); rt.debounceTimer = null; rt.debounceMs = -1; world.fast = true; app.stewardScheduleInboxDrain(); await until(idle);
  assert.deepEqual(told, ['事9号'], 'it was told, and that was the proof that the refused one needed');
});

test('[8] the line goes down in the middle of the search: the pauses grow again', async () => {
  let tries = 0; world.answer = req => !news(req).length ? null : ++tries <= 4 ? REFUSED : { status: 401, json: { error: { message: 'down' } } };
  await arrive('事1号', '事2号', '事3号', '事4号'); await until(() => world.pauses.length >= 9); assert.ok(app.stewardRunnerRuntime.suspects.length); assert.ok(Math.max(...world.pauses.slice(-4)) > 60000, 'before: every five seconds, all night - ' + world.pauses);
});
