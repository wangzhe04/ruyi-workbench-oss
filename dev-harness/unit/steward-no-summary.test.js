'use strict';
// Plan 170, item 4, last step: the talk with the steward is about to fill the window of its model and no summary can be made. The talk is stored
// word for word and only the end of it goes on, without a model - otherwise every wake fails until a person presses "New conversation"
// (measured: 15 of 15). Only the steward does this; a thread behaves as before, somebody looks at it.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib');
const world = require('../lib/steward-restart-world');
let app, id;
const WINDOW = 32000, text = req => JSON.stringify(req.messages), size = req => Math.round(text(req).length / 1.6);
before(async () => {
  await world.open(); world.config.providers[0].contextWindow = WINDOW; fs.writeFileSync(path.join(world.HOME, 'config.json'), JSON.stringify(world.config));
  app = await world.start(); id = await world.thread(app, '合同');
});
after(() => world.close());
const copies = () => { const dir = path.join(world.HOME, 'checkpoints', 'steward'); return fs.existsSync(dir) ? fs.readdirSync(dir).filter(name => name.startsWith('history-')).map(name => zlib.gunzipSync(fs.readFileSync(path.join(dir, name))).toString('utf8')) : []; };
async function fill(session, lines) {
  const from = Number(session.turnSeq) || 0;   // the count only goes up (02 sessionRoundHighWater): a copy with a lower one would be taken for an old copy
  for (let i = 0; i < lines; i++) for (const role of ['user', 'assistant']) { const content = `${role === 'user' ? '问' : '答'}${i}：` + '合同金额核对说明与附件条款'.repeat(24); session.messages.push({ role, content, turnSeq: from + i + 1, createdAt: new Date().toISOString() }); session.providerHistory.push({ role, content }); }
  session.turnSeq = from + lines; session.providerHistoryCursor = session.messages.length; await app.saveSession(session);
}
const played = seen => req => {
  if (!req.body.tools?.length) { seen.summaries += 1; return { status: 401, json: { error: { message: 'down' } } }; }
  seen.sizes.push(size(req)); seen.last = text(req);
  return size(req) > WINDOW ? { status: 400, json: { error: { message: "This model's maximum context length is 32000 tokens", code: 'context_length_exceeded' } } } : null;
};

test('[1] the steward goes on, and the earlier talk lies on the disk word for word', async () => {
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '在吗' })).ok, true);
  await fill(await app.loadSession('steward'), 110);
  const seen = { summaries: 0, sizes: [], last: '' }; world.answer = played(seen);
  const wake = n => app.runStewardTurn({ trigger: 'inbox', events: [{ inboxSeq: n, kind: 'adopted', sessionId: id, missionId: id, runId: '', seq: 's' + n, at: new Date().toISOString(), payload: { summary: '交给你盯' }, count: 1 }] });
  const reply = await wake(1);
  assert.ok(seen.summaries >= 1, 'a summary was tried first');
  assert.equal(reply.ok, true, 'before: refused, and every later wake too - ' + JSON.stringify([reply.message, seen.sizes]).slice(0, 200));
  assert.ok(/摘要没能写出来/.test(seen.last) && /答109：/.test(seen.last) && !/答3：/.test(seen.last), 'the note, the latest part, and not the old part');
  assert.ok(copies().some(copy => copy.includes('答3：') && copy.includes('问109：')), 'the copy holds all of it');
  assert.equal((await app.loadSession('steward')).messages.filter(message => message.role === 'user').length, 112, 'and the page still shows all of it');
  assert.equal((await wake(2)).ok, true, 'and the next wake works too');
});

test('[2] an ordinary thread is not touched: somebody looks at it', async () => {
  await fill(await app.loadSession(id), 110);
  const seen = { summaries: 0, sizes: [], last: '' }; world.answer = played(seen);
  await app.runSessionTurn({ sessionId: id, message: '接着做', cwd: world.HOME, onEvent() {} });
  assert.ok(seen.sizes.length > 0); assert.doesNotMatch(JSON.stringify((await app.loadSession(id)).providerHistory), /摘要没能写出来/);
});

test('[3] the settings give the model a larger window than it has: refused for its length, it goes on without a summary as well', async () => {
  // Before: 95 percent of the window in the settings was never reached, the summary after the refusal failed too, and every wake and every word of the person failed.
  world.config.providers[0].contextWindow = 128000; fs.writeFileSync(path.join(world.HOME, 'config.json'), JSON.stringify(world.config)); app = await world.start();
  world.answer = null; assert.equal((await app.runStewardTurn({ trigger: 'user', message: '在吗' })).ok, true); await fill(await app.loadSession('steward'), 110);
  const seen = { summaries: 0, sizes: [], last: '' }, wake = n => app.runStewardTurn({ trigger: 'inbox', events: [{ inboxSeq: n, kind: 'adopted', sessionId: id, missionId: id, runId: '', seq: 's' + n, at: new Date().toISOString(), payload: { summary: '交给你盯' }, count: 1 }] });
  world.answer = played(seen); const reply = await wake(11);
  assert.equal(reply.ok, true, JSON.stringify([reply.message, seen.sizes]).slice(0, 200)); assert.ok(seen.sizes[0] > WINDOW && seen.summaries >= 1);
  assert.match(seen.last, /摘要没能写出来/); assert.ok(copies().some(copy => copy.includes('答3：') && copy.includes('问109：')));
  assert.equal((await wake(12)).ok, true); assert.equal((await app.runStewardTurn({ trigger: 'user', message: '你还在吗' })).ok, true);
});
