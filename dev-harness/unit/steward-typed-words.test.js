'use strict';
// What a person types into the steward's middle box and sends to a thread (3.2.1). His words answer a question of that thread
// only when the page showed it to him; the steward's own buttons, which show the question first, stay as they were.
// And: "+ Thread" / "Start a task" pressed before a sentence reaches the steward for that sentence only. Real server code.
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-typed-words-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
let s, sid;
before(async () => {
  s = loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'stewardRunAct', 'pendingQuestions', 'buildStewardSystemPrompt', 'stewardRunnerRuntime'], { withEval: true });
  await s.writeConfig({ ...(await s.readConfig()), activeProvider: 'p', defaultWorkspace: root, autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, stewardEnabledV1: true,
    providers: [{ id: 'p', label: 'P', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', apiKey: 'k', model: 'm' }] });
  const thread = await s.createSession({ title: 'Weekly', cwd: root }); await s.saveSession(thread); sid = thread.id;
  s.answered = []; s.__eval('decideIntervention = async given => { module.exports.__internals.stewardRunAct.seen = given; return { status: 200 }; }');
});
after(() => fs.rmSync(root, { recursive: true, force: true }));
beforeEach(() => { s.stewardRunAct.seen = null; s.pendingQuestions.clear(); s.pendingQuestions.set('q_delete', { sessionId: sid, questions: [{ id: 'a', question: 'Delete the old folder too?' }] }); });
const send = async more => (await s.stewardRunAct({ kind: 'tool', tool: 'steward_thread_continue', args: { sessionId: sid, message: 'fine, go on' }, ...more }, await s.readConfig())).result;

test('typed words do not answer a question the person has not seen', async () => {
  for (const asked of [undefined, [], ['q_other'], 'q_delete']) {
    const said = await send({ typed: true, asked });
    assert.equal(said.ok, false, JSON.stringify(said));
    assert.equal(said.error, 'thread.waits_answer');
    assert.equal(said.questionId, 'q_delete');
    assert.equal(s.stewardRunAct.seen, null, 'nothing was answered');
  }
});

test('they do once it was on the page, and a button of the steward that was made for this question', async () => {
  for (const act of [{ typed: true, asked: ['q_delete'] }, { asks: { id: 'q_delete', version: 0 } }]) {
    s.stewardRunAct.seen = null;
    assert.equal((await send(act)).channel, 'answer');
    assert.equal(s.stewardRunAct.seen.interventionId, 'q_delete');
  }
  // One that was made while the thread asked nothing, or for another question, answers none (4.0).
  for (const [act, error] of [[{}, 'thread.waits_answer'], [{ asks: { id: '' } }, 'thread.waits_answer'], [{ asks: { id: 'q_other', version: 0 } }, 'question_changed']]) {
    s.stewardRunAct.seen = null;
    assert.equal((await send(act)).error, error); assert.equal(s.stewardRunAct.seen, null, 'nothing was answered');
  }
});

test('"+ Thread" and "Start a task" are told to the steward for that turn, with the task', async () => {
  const session = { id: 'steward', kind: 'steward', turnSeq: 1, messages: [] };
  const said = async (startNew, locale = 'zh-CN') => {
    s.stewardRunnerRuntime.inflight = { kind: 'user', startNew };
    try { return (await s.buildStewardSystemPrompt(session, { ...(await s.readConfig()), locale }, {})).volatile; } finally { s.stewardRunnerRuntime.inflight = null; }
  };
  const plain = await said(undefined);
  for (const locale of ['zh-CN', 'en-US']) {
    const under = await said({ missionId: 'mission_42' }, locale), fresh = await said({ missionId: '' }, locale);
    assert.match(under, /steward_thread_new[^\n]*missionId="mission_42"/);
    assert.ok(!fresh.includes('missionId="'), fresh);
    assert.notEqual(fresh, await said(undefined, locale));
  }
  assert.ok(!plain.includes('missionId="'));
});
