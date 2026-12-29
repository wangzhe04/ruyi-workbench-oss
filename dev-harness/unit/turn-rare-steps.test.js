'use strict';
// Steps of a provider turn (runOpenAiTurn) that no test had gone through: the calls behind a loop that was stopped, a tool that is
// left behind when the user presses Stop, a grant that is used up, a call that the user has changed, a connector that wants to write without
// a full path or asks the user something in the middle of a call, and a task that is not there. They are held here from the outside: what
// the page, the hooks, the log, the connector and the model see, and what is on the disk.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');
const { startFakeProvider, textFrames, usageFrame } = require('../lib/fake-openai-provider');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-rare-'))), work = path.join(root, 'work'), data = path.join(root, 'data');
for (const dir of [work, data]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data));
let app, fake, steps, hooks, logged;
const config = { privacyModeV1: 'off', defaultWorkspace: work, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], permissionMode: 'bypass',
  stewardEnabledV1: false, agentAutoWake: false, activeProvider: 'fake' };
const useConfig = more => fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ ...config, ...more }));
before(async () => {
  fake = await startFakeProvider({ handler: req => {
    const calls = req.tools.length ? steps.shift() : null;
    if (!calls) return [...textFrames('Here is the short answer to the question.'), usageFrame(10, 5)];
    return [{ id: 'x', choices: [{ index: 0, delta: { role: 'assistant', content: null, tool_calls: calls.map(([id, name, args], index) => ({ index, id, type: 'function', function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: null }] },
      { id: 'x', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }, usageFrame(10, 5)];
  } });
  config.providers = [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url + '/v1', apiKey: 'k', model: 'fake-model', models: ['fake-model'], enabled: true }];
  useConfig();
  app = loadServerInternals(['createSession', 'loadSession', 'runSessionTurn', 'requestSessionExecutionStop', 'sessionExecutionSnapshot', 'AgentLoopHooks', 'normalizeGrant', 'autonomyGrants', 'readConfig',
    'decideIntervention', 'normalizeQuestionAnswer', 'resourceLeases', 'mcpClients', 'buildBridgedCatalog', 'flushWorkbenchLogs'], { withEval: true });
  global.__rareSteps = { log: record => logged.push(record), hang: null, lab: null };
  app.__eval('{ const real = collectBridgedToolsForTurn; collectBridgedToolsForTurn = async config => __rareSteps.lab || real(config); }');
  app.__eval('{ const real = logEvent; logEvent = record => { __rareSteps.log(record); return real(record); }; }');
  app.__eval('{ const real = toolCall; toolCall = async (name, args, ctx) => { if (String(args?.path || "").endsWith("hang.txt")) await __rareSteps.hang(); return real(name, args, ctx); }; }');
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'rare-steps', preToolCall: ctx => { hooks.push(['before', ctx.toolCallId, ctx.disposition]); }, postToolCall: ctx => { hooks.push(['after', ctx.toolCallId, ctx.disposition]); } });
});
after(async () => { await fake.close(); await app.flushWorkbenchLogs(); delete global.__rareSteps; await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); });

// One turn: `script` is what the model asks for in each round. Returns all that was to be seen.
async function play(session, script, { on = () => {} } = {}) {
  steps = script.slice(); hooks = []; logged = []; fake.requests.length = 0;
  const events = [], result = await app.runSessionTurn({ sessionId: session.id, cwd: work, message: 'Look at the files.', source: 'http', onEvent: event => { events.push(event); on(event); } });
  const answers = fake.requests.filter(req => req.tools.length).at(-1).body.messages.filter(row => row.role === 'tool');
  return { events, result, answers, cardOf: id => events.filter(e => e.type === 'tool_result' && e.id === id), answerOf: id => answers.find(row => row.tool_call_id === id)?.content || '',
    stored: async () => (await app.loadSession(session.id)).messages.filter(row => row.role === 'assistant').at(-1) };
}

test('loop_skipped: the calls behind the one that a loop ended do not run, and each of them is answered once', async () => {
  const same = path.join(work, 'same.txt'), late = path.join(work, 'late.txt'), again = id => [id, 'file_write', { path: same, content: 'same' }];
  const session = await app.createSession({ cwd: work });
  const turn = await play(session, [[...['a', 'b', 'c', 'd', 'e'].map(again), ['f', 'file_write', { path: late, content: 'x' }], ['g', 'file_read', { path: same }]]]);
  assert.equal(fs.existsSync(late), false, 'the call behind the loop has run');
  assert.deepEqual(hooks.filter(([, id]) => 'efg'.includes(id)), [['before', 'e', 'execute'], ['after', 'e', 'loop_refused'], ['before', 'f', 'loop_skipped'], ['after', 'f', 'loop_skipped'], ['before', 'g', 'loop_skipped'], ['after', 'g', 'loop_skipped']]);
  const order = turn.events.filter(e => ['tool_use', 'tool_result', 'loop_recovery'].includes(e.type)).map(e => e.type === 'loop_recovery' ? e.type : `${e.type} ${e.id}`);
  assert.deepEqual(order.slice(order.indexOf('tool_use e')), ['tool_use e', 'tool_result e', 'tool_use f', 'tool_result f', 'tool_use g', 'tool_result g', 'loop_recovery']);
  const skipped = turn.cardOf('f')[0].content;
  assert.equal(skipped.ok, false); assert.ok(skipped.error);
  for (const id of ['f', 'g']) {
    assert.equal(turn.cardOf(id).length, 1); assert.equal(turn.cardOf(id)[0].isError, true); assert.deepEqual(turn.cardOf(id)[0].content, skipped);
    assert.ok(turn.answerOf(id).includes(skipped.error), 'the model reads the same words');
  }
  assert.notEqual(turn.cardOf('e')[0].content.error, skipped.error, 'the one that was refused gets words of its own');
  assert.deepEqual(turn.answers.map(row => row.tool_call_id), ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  assert.deepEqual((await turn.stored()).toolCalls.map(row => row.id), ['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'a card for each after a reload');
  assert.equal(turn.result.ok, true, 'the turn goes on with the reminder and ends by itself');
});

test('tool_abandoned_on_stop: Stop does not wait for a tool that cannot be interrupted, and the folder stays taken until it has ended', async () => {
  const hang = path.join(work, 'hang.txt'), session = await app.createSession({ cwd: work });
  let go, begun = false; const gate = new Promise(resolve => { go = resolve; });
  global.__rareSteps.hang = () => { begun = true; app.requestSessionExecutionStop(session.id, app.sessionExecutionSnapshot(session.id), 'stopped'); return gate; };
  const mine = () => [...app.resourceLeases.values()].filter(lease => lease.group === `turn:${session.id}:1`).length;
  const turn = await play(session, [[['k', 'file_write', { path: hang, content: 'late' }], ['l', 'file_write', { path: path.join(work, 'behind.txt'), content: 'x' }]]]);
  assert.ok(begun, 'the tool was running');
  assert.equal(turn.events.find(e => e.type === 'result').aborted, true);
  const rows = logged.filter(row => row.kind === 'tool_abandoned_on_stop');
  assert.equal(rows.length, 1); assert.equal(rows[0].tool, 'file_write'); assert.equal(rows[0].sessionId, session.id); assert.equal(rows[0].turnSeq, 1); assert.ok(rows[0].elapsedMs >= 0);
  const [card] = turn.cardOf('k');
  assert.deepEqual([card.content.ok, card.content.aborted, card.isError], [false, true, true]); assert.match(card.content.error, /可能仍在后台跑完/);
  assert.equal(mine(), 1, 'nobody else gets the folder while the tool may still write');
  assert.equal(fs.existsSync(hang), false);
  go();
  for (let i = 0; i < 400 && (mine() || !fs.existsSync(hang)); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(mine(), 0, 'the folder is free once the tool has ended'); assert.equal(fs.readFileSync(hang, 'utf8'), 'late');
  assert.equal(fs.existsSync(path.join(work, 'behind.txt')), false, 'the call behind it has not run');
  const stored = await turn.stored();
  assert.match(JSON.stringify(stored.toolCalls.find(row => row.id === 'k').result), /可能仍在后台跑完/, 'what comes late is not written into the conversation');
  assert.equal(stored.source, 'aborted');
});

test('autonomy_grant_consumed: a grant answers for as many calls as it was given for, and then the user is asked again', async () => {
  useConfig({ permissionMode: 'default' });
  const file = n => path.join(work, `grant${n}.txt`), session = await app.createSession({ cwd: work });
  const made = app.normalizeGrant({ tool: 'file_write', maxUses: 2, scope: 'session' }, await app.loadSession(session.id), await app.readConfig(), Date.now());
  assert.ok(made.ok, made.error); app.autonomyGrants.set(session.id, [made.grant]);
  const turn = await play(session, [[1, 2, 3].map(n => ['g' + n, 'file_write', { path: file(n), content: 'x' }])], { on: event => {
    if (event.type === 'permission_request') setImmediate(() => app.decideIntervention({ missionId: session.id, interventionId: event.requestId, payload: { action: 'deny', message: 'not this one' }, source: 'legacy_permission', contractRequest: false }));
  } });
  useConfig();
  const used = turn.events.filter(e => e.type === 'autonomy_grant_consumed');
  assert.deepEqual(used.map(({ traceId, ...rest }) => rest), [1, 0].map(remaining => ({ type: 'autonomy_grant_consumed', grantId: made.grant.grantId || made.grant.id, tool: 'file_write', tier: 'edit', remaining })));
  assert.deepEqual(turn.events.filter(e => ['autonomy_grant_consumed', 'permission_request', 'tool_result'].includes(e.type)).map(e => e.type),
    ['autonomy_grant_consumed', 'tool_result', 'autonomy_grant_consumed', 'tool_result', 'permission_request', 'tool_result'], 'each use is told before the call runs');
  assert.deepEqual([1, 2, 3].map(n => fs.existsSync(file(n))), [true, true, false]);
  assert.equal(made.grant.usedCount, 2);
});

const mine = (session, n = 1) => [...app.resourceLeases.values()].filter(lease => lease.group === `turn:${session.id}:${n}`).length;
const decide = (session, event, payload) => setImmediate(() => app.decideIntervention({ missionId: session.id, interventionId: event.requestId || event.questionId, payload, source: event.type === 'ask_user' ? 'legacy_question' : 'legacy_permission', fromWindow: true, contractRequest: false }));
// The connector 'lab' without a program of its own: `answers` is what its tools do.
async function withLab(answers, work) {
  const list = Object.keys(answers).map(name => ({ name, description: name, inputSchema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } } } })), sent = [];
  __rareSteps.lab = app.buildBridgedCatalog([{ id: 'lab' }], [{ entry: { id: 'lab' }, list }]);
  app.mcpClients.set('lab', { id: 'lab', command: 'lab', args: [], tools: list, dead: false, kill() {}, callTool(name, args, ms, options) { sent.push([name, args]); return answers[name](args, options); } });
  try { return await work(sent); } finally { __rareSteps.lab = null; app.mcpClients.delete('lab'); }
}

test('a call that the user has changed: these words run, and the thread keeps them', async () => {
  useConfig({ permissionMode: 'default' });
  const file = path.join(work, 'changed.txt'), session = await app.createSession({ cwd: work });
  const turn = await play(session, [[['c', 'file_write', { path: file, content: 'of the model' }]]], { on: event => {
    if (event.type === 'permission_request') decide(session, event, { action: 'allow', updatedInput: { ...event.input, content: 'of the user' } });
  } });
  useConfig();
  assert.equal(fs.readFileSync(file, 'utf8'), 'of the user');
  assert.equal(turn.cardOf('c')[0].isError, false);
  assert.deepEqual((await turn.stored()).toolCalls.map(row => [row.id, row.input.content]), [['c', 'of the user']]);
});

test('a connector may write only with a full path, and is not called without one', () => withLab({ write_file: async args => { fs.writeFileSync(args.path, args.content); return { ok: true }; } }, async sent => {
  const full = path.join(work, 'by-lab.txt'), session = await app.createSession({ cwd: work });
  const turn = await play(session, [[['r', 'lab__write_file', { path: 'by-lab.txt', content: 'x' }], ['s', 'lab__write_file', { path: full, content: 'y' }]]]);
  assert.deepEqual(sent, [['write_file', { path: full, content: 'y' }]]);
  assert.equal(turn.cardOf('r')[0].isError, true); assert.match(turn.cardOf('r')[0].content.error, /绝对路径.*path/); assert.match(turn.answerOf('r'), /绝对路径/);
  assert.equal(turn.cardOf('s')[0].isError, false); assert.equal(fs.readFileSync(full, 'utf8'), 'y');
}));

test('while a connector asks the user something the folder is free; then the call takes it again and gives it back', async () => {
  const session = await app.createSession({ cwd: work }), taken = [], look = () => taken.push(mine(session));
  const ask = async (args, options) => { look(); const said = await options.ask({ k: { method: 'elicitation/create', params: { message: 'Which one?', requestedSchema: { type: 'object', properties: { colour: { type: 'string', enum: ['red', 'blue'] } }, required: ['colour'] } } } }, () => {}); look(); return { ok: true, chosen: said.k.content.colour }; };
  await withLab({ ask_user: ask }, async sent => {
    const turn = await play(session, [[['q', 'lab__ask_user', {}]]], { on: event => {
      if (event.type !== 'ask_user') return;
      look();
      const [question] = event.questions;
      decide(session, event, { action: 'answer', normalizedAnswer: app.normalizeQuestionAnswer({ answers: [{ questionId: question.id, selectedOptionIds: [question.options[1].id] }] }, event.questions) });
    } });
    assert.equal(sent.length, 1, 'one call, and the answer goes into it');
    assert.equal(turn.cardOf('q')[0].content.chosen, 'blue', JSON.stringify(turn.cardOf('q')[0].content));
    look();
    assert.deepEqual(taken, [1, 0, 1, 0], 'at the call, during the question, for the rest of the call, afterwards');
  });
});

test('a task that is not there is not made by the way', async () => {
  const session = await app.createSession({ cwd: work });
  const turn = await play(session, [[['m', 'mission_update', { milestones: [{ id: 'm1', status: 'done' }] }]]]);
  assert.equal(turn.cardOf('m')[0].isError, true); assert.match(turn.cardOf('m')[0].content.error, /没有活动任务账本/);
  assert.ok(!turn.events.some(e => e.type === 'mission')); assert.ok(!(await app.loadSession(session.id)).mission);
});
