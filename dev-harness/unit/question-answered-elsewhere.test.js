'use strict';
// 两扇窗口几乎同时答同一道题：慢的那一扇听到的是「已经被回答」，不是「没送达，请重试」（3.3 走查 switches 第 5 条）。
require('../lib/self-isolate-home');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { Readable } = require('node:stream');
const { loadServerInternals } = require('../lib/server-internals');

test('the slower answer hears that the question is over; one that really was not delivered may be sent again', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-answer-twice-'));
  for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = home;
  const s = loadServerInternals(['handleInterventionApiRoutes', 'pendingQuestions'], { withEval: true });
  s.pendingQuestions.set('q1', { sessionId: 'sess_a', questions: [{ id: 'x', question: 'Which?', answerMode: 'text', allowOther: true, options: [] }] });
  const answer = async reason => {
    global.__reason = reason; s.__eval('decideIntervention = async () => mapInterventionTransitionFailure({ reason: __reason })');
    const got = {}, req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ sessionId: 'sess_a', questionId: 'q1', answers: [{ questionId: 'x', selectedOptionIds: [], otherText: 'blue' }] }))]), { method: 'POST', url: '/api/chat/answer', headers: {} });
    await s.handleInterventionApiRoutes(req, { writeHead(status) { got.status = status; }, end(chunk) { got.body = JSON.parse(chunk); } }, '/api/chat/answer');
    return [got.status, got.body.error.code];
  };
  try {
    for (const reason of ['already_terminal', 'expired', 'not_pending']) assert.deepEqual(await answer(reason), [409, 'question.not_pending'], reason);
    assert.deepEqual(await answer('persist_failed'), [409, 'question.delivery_failed']);
  } finally { delete global.__reason; fs.rmSync(home, { recursive: true, force: true }); }
});
