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
const until = async done => { for (let i = 0; i < 700; i++) { if (done()) return; await new Promise(resolve => setTimeout(resolve, 10)); } assert.fail('not reached: ' + JSON.stringify([queued(app).length, told, world.pauses])); };
const idle = () => !app.stewardRunnerRuntime.queue.length && !app.stewardRunnerRuntime.inflight && !app.stewardRunnerRuntime.taken.length;

test('[1] eight wait, the first is refused: the others are told once, it is put aside with a line for the person', async () => {
  refuse(list => list.some(word => word.includes('拒收')));
  await arrive('事1号拒收', ...Array.from({ length: 7 }, (_, i) => `事${i + 2}号`)); await until(idle);
  assert.deepEqual([...told].sort(), Array.from({ length: 7 }, (_, i) => `事${i + 2}号`), 'each of the others once');
  const talk = await app.loadSession('steward'), lines = talk.messages.filter(message => message.steward?.trigger?.kind === 'set_aside');
  assert.equal(lines.length, 1); assert.match(lines[0].content, /「合同」.*模型不接受/); assert.deepEqual(lines[0].steward.acts.map(act => [act.kind, act.sessionId]), [['open_thread', id]]);
  assert.doesNotMatch(JSON.stringify(talk.providerHistory), /拒收|模型不接受/, 'and nothing of it goes to the model again');
  assert.ok(world.pauses.length < 12 && Math.max(...world.pauses) <= 8000, 'found within a minute: ' + world.pauses);
  assert.equal(json('handled-v1.json').upTo, last());
  app = await world.start(); assert.deepEqual(queued(app), [], 'a restart does not bring it back');
});

test('[2] the model refuses everything (a wrong name of the model): nothing is thrown away, the pauses grow, and all is told when it works', async () => {
  let broken = true; refuse(() => broken);
  await arrive('事1号', '事2号', '事3号', '事4号'); await until(() => world.pauses.length >= 24);
  const state = await app.StewardHooks.runnerState(world.config);
  assert.deepEqual([state.retry.refused, Math.max(...world.pauses)], [true, 600000]);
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
