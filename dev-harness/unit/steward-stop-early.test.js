'use strict';
// "Stop all" of the new look and the stop key of the old one: a stop that comes while the steward's round is still being prepared, or while the words of the person stand in
// line behind another round, counts for it, too. Before, there was nothing yet that could be stopped: the round began afterwards and ran to its end, and the page said "stopped".
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const world = require('../lib/steward-restart-world');
before(() => world.open());
after(() => world.close());

const messages = async app => (await app.loadSession('steward'))?.messages || [];
const answers = async app => (await messages(app)).filter(message => message.role === 'assistant' && /看过了/.test(message.content)).length;
const pass = async ms => { const from = performance.now(); while (performance.now() - from < ms) await new Promise(resolve => setImmediate(resolve)); };

test('[1] stopped at any moment before the model is asked: it is not asked any more, and the words are not lost', async () => {
  const app = await world.start();
  assert.equal((await app.runStewardTurn({ trigger: 'user', message: '你好' })).ok, true);   // the first round makes his conversation
  const ran = [], lost = []; let early = 0;
  for (let ms = 0; ms < 400; ms += 2) {
    app.StewardHooks.resumeRunner();
    const asked = world.asked, had = await answers(app), text = `停在第 ${ms} 毫秒`, round = app.runStewardTurn({ trigger: 'user', message: text });
    await pass(ms);
    const tooLate = world.asked > asked; app.StewardHooks.stopRunner();
    const reply = await round;
    if (tooLate) break;
    early += 1;
    // A request that was on its way when the stop came arrives, but its answer is not taken any more.
    if (reply.ok !== false || await answers(app) !== had) ran.push(ms);
    if (!reply.circuit && !(await messages(app)).some(message => message.role === 'user' && message.content === text)) lost.push(ms);
  }
  assert.ok(early >= 3, `enough moments were tried (${early})`);
  assert.deepEqual(ran, [], 'stopped after so many milliseconds, and it ran all the same');
  assert.deepEqual(lost, [], 'the words are in the conversation, or the page gets them back');
});

test('[2] words that stand in line behind a round of his own', async () => {
  const app = world.running; app.StewardHooks.resumeRunner(); await world.quiet(app);
  let go = null; world.answer = () => new Promise(resolve => { go = () => resolve(null); });
  const own = app.runStewardTurn({ trigger: 'user', message: '先来的' }); for (let i = 0; i < 400 && !go; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(go, 'the first round is asking the model');
  const had = await answers(app), second = app.runStewardTurn({ trigger: 'user', message: '排着的' }); await pass(30);
  app.StewardHooks.stopRunner(); go(); world.answer = null;
  const [first, reply] = await Promise.all([own, second]);
  assert.equal(first.ok, false); assert.equal(reply.ok, false); assert.equal(reply.circuit?.kind, 'stopped', 'the same answer as to words that come after the stop');
  assert.equal(await answers(app), had);
});
