'use strict';
// "Worth remembering?" while protection is on. The model only sees codes in place of the protected words. The card is for the user
// and becomes a memory that every thread of the folder reads, so it has to hold the words again: a code belongs to one thread, and
// any other thread refuses a message with it. And what the check sends must be cut after the words are recognised, not before.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startEngines } = require('../lib/turn-end-fixture');
const { textFrames } = require('../lib/fake-openai-provider');
const { vault } = require('../lib/privacy-test-fixture').fixture();

const WORD = '北极星计划', CODE = /\[\[RUYI_PVT:[A-Z]+:[a-f0-9]{32}\]\]/, KEY = 'sk-' + 'Q7wZ3xR9'.repeat(6);
let engines, app;
before(async () => {
  engines = await startEngines(['PrivacyCore', 'replayPendingMemoryProposal', 'memoryProposalInFlight', 'saveConfirmedNewMemory', 'draftMemoryFromSession']); app = engines.app;
  Object.assign(app.PrivacyCore.configHooks, { sealLocal: vault.sealLocal, openLocal: vault.openLocal });
  engines.state.config = { privacyModeV1: 'basic', credentialEncryptionV1: true, privacyRulesV1: [{ id: 'word', kind: 'literal', value: WORD, category: 'INTERNAL' }], providers: engines.config.providers.map(row => ({ ...row, apiKey: '' })) };
});
after(() => { engines.state.config = {}; engines.use('provider'); return engines.close(); });
// The model writes back what it was given, codes and all.
const checks = [];
function repeats(req) {
  const code = (JSON.stringify(req.messages.at(-1).content).match(CODE) || ['(none)'])[0];
  if (/严格审稿人/.test(req.raw)) { checks.push(req.raw); return textFrames(JSON.stringify({ decision: 'propose', confidence: 0.95, durability: 'durable', name: code + ' 的文档用两级标题', description: '写 ' + code + ' 的文档时', type: 'convention', scope: 'project', body: code + ' 的文档一律用两级标题,最后附变更记录。', reason: '用户这样要求' })); }
  if (/抽象成一条可复用记忆的助手/.test(req.raw)) { checks.push(req.raw); return textFrames(JSON.stringify({ name: code + ' 的文档用两级标题', description: '写文档时', type: 'convention', body: code + ' 的文档一律用两级标题。' })); }
  return textFrames('no');
}
const answer = '好的,以后的文档一律用两级标题,最后附变更记录。这是一条固定的约定,我每次都会照做,写完再检查一遍格式和编号。'.repeat(2);
const card = async turn => { await app.memoryProposalInFlight.get(turn.id); return app.replayPendingMemoryProposal(turn.id); };

test('the card has the words of the user, and a saved memory leaves every other thread of the folder usable', async () => {
  engines.state.judge = repeats; checks.length = 0;
  const turn = await engines.run('provider', { message: WORD + ' 的文档以后一律用两级标题,最后附变更记录。', answer, script: { file: false } }), waits = await card(turn);
  assert.equal(checks.length, 1); assert.equal(checks[0].includes(WORD), false, 'the word stays here'); assert.match(checks[0], CODE);
  assert.equal(waits.proposal?.name, WORD + ' 的文档用两级标题'); assert.doesNotMatch(JSON.stringify(waits), CODE);
  assert.equal((await app.saveConfirmedNewMemory(turn.id, waits.proposalId, { ...waits.proposal }, engines.work)).ok, true);
  const other = await engines.run('provider', { message: '你好', answer: '你好。', script: { file: false } });
  assert.deepEqual([other.events.findLast(e => e.type === 'result').ok, engines.state.requests.length > 0], [true, true], JSON.stringify(other.events.findLast(e => e.type === 'result')));
  assert.equal(engines.state.requests.some(req => req.raw.includes(WORD)), false, 'and the memory goes out with a code in place of the word');
});

test('the draft of the button "save as memory" has the words as well', async () => {
  engines.state.judge = repeats; checks.length = 0;
  const turn = await engines.run('provider', { message: WORD + ' 的文档用两级标题', answer: '好的。', script: { file: false } });
  await card(turn); checks.length = 0;
  const { ok, draft, error } = await app.draftMemoryFromSession(turn.id);
  assert.deepEqual([ok, draft?.name], [true, WORD + ' 的文档用两级标题'], error); assert.equal(checks.at(-1).includes(WORD), false);
});

test('a word that stands twice in a title, or a code that the model made up: the card is whole, or there is none', async () => {
  const long = code => ({ decision: 'propose', confidence: 0.95, durability: 'durable', name: `签${code}的合同时,一律按约定用三级编号;${code}`, description: '签 ' + code + ' 的合同时', type: 'convention', scope: 'project', body: code + ' 的合同一律用三级编号,末页附签字清单。', reason: code.repeat(5) });
  const contract = '好的,以后的合同一律用三级编号,末页附签字清单。这是一条固定的约定,我每次都会照做,签之前再核对一遍编号和清单。'.repeat(2);
  let answers = [];
  engines.state.judge = req => { const code = (JSON.stringify(req.messages.at(-1).content).match(CODE) || ['(none)'])[0], next = answers.length > 1 ? answers.shift() : answers[0]; return textFrames(JSON.stringify(next(code))); };
  answers = [long];
  const turn = await engines.run('provider', { message: WORD + ' 的合同以后一律用三级编号,末页附签字清单。', answer: contract, script: { file: false } });
  assert.equal((await card(turn)).proposal?.name, `签${WORD}的合同时,一律按约定用三级编号;${WORD}`);
  assert.equal((await app.draftMemoryFromSession(turn.id)).draft?.name, `签${WORD}的合同时,一律按约定用三级编号;${WORD}`);
  // Made up: no card, and the draft is asked for once more, as after an answer that is no JSON.
  const made = () => long('[[RUYI_PVT:INTERNAL:' + 'ab'.repeat(16) + ']]');
  answers = [made]; assert.equal((await card(await engines.run('provider', { message: WORD + ' 的合同以后一律用三级编号,末页附签字清单。', answer: contract, script: { file: false } }))).proposal, null);
  answers = [made, long]; assert.equal((await app.draftMemoryFromSession(turn.id)).ok, true);
  answers = [made]; assert.match((await app.draftMemoryFromSession(turn.id)).error, /合法的记忆 JSON/);
});

test('a private value across the cut leaves as a whole code or not at all', async () => {
  engines.state.judge = repeats;
  const start = '以后每次都按这个来。', at = (limit, before) => before + '甲'.repeat(limit - 10 - before.length) + ' ' + KEY + ' 完';
  for (const [who, message, says] of [['the words of the user', at(2200, start), answer], ['the answer', start + '文档一律用两级标题,最后附变更记录。', at(2600, answer)]]) {
    checks.length = 0;
    await card(await engines.run('provider', { message, answer: says, script: { file: false } }));
    assert.equal(checks.length, 1, who); assert.equal(checks[0].includes(KEY.slice(0, 7)), false, who); assert.match(checks[0], CODE, who);
  }
  checks.length = 0;
  const turn = await engines.run('provider', { message: at(800, start), answer: '好的。', script: { file: false } });
  await card(turn); checks.length = 0; await app.draftMemoryFromSession(turn.id);
  assert.ok(checks.length); assert.equal(checks.some(raw => raw.includes(KEY.slice(0, 7))), false, 'the draft');
});
