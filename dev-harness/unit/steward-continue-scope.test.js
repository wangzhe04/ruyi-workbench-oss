'use strict';
// Which steward threads are continued by themselves when a plan stopped half way. A thread the steward opened is, like one
// the user opened. A quick lookup is not: it answers once. The inbox never continued it, but the check after a restart did
// as soon as its turns carried the plan fingerprint. A step-by-step task stops where a step failed.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('../lib/fake-openai-provider');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-continue-scope-'));
const [data, work] = ['data', 'work'].map(name => path.join(root, name));
for (const dir of [data, work]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data));
const textOf = m => typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content || '');
let fake, app;
// On a computer that has the desktop component the turns start its server. Left alone it keeps this process alive for ever.
after(async () => { await app?.StewardHooks.stopInbox?.(); app?.killAllMcpClients(); await app?.flushWorkbenchLogs(); await fake?.close(); if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });

async function boot() {
  let calls = 0;
  const plan = Array.from({ length: 5 }, (_, i) => ({ id: 's' + i, text: 'step ' + i, status: i ? 'pending' : 'done' }));
  fake = await startFakeProvider({ handler(req) {
    const last = req.messages.map(m => m.role).lastIndexOf('user'), tools = req.messages.slice(last + 1).filter(m => m.role === 'tool').length;
    if (textOf(req.messages[last]).includes('PLAN') && !tools) return toolCallFrames('todo_write', { items: plan }, 'c' + ++calls);
    return [...textFrames('The first step is done.'), usageFrame(8, 4)];
  } });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 7, activeProvider: 'f', permissionMode: 'auto', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, subagentMaxPerTurn: 0,
    defaultWorkspace: work, workspaces: [{ path: work, write: true }], stewardEnabledV1: true, stewardPollMs: 120000, stewardThreadBriefV1: false, stewardMaxTurnsPerHour: 100, stewardMaxCostPerDay: 0,
    providers: [{ id: 'f', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'M' }] }] }));
  app = loadServerInternals(['StewardHooks', 'readConfig', 'ensureStewardSession', 'loadSession', 'createSession', 'stewardRecoveryEvents', 'stewardContinueUnfinishedGate', 'runSessionTurn', 'killAllMcpClients', 'flushWorkbenchLogs']);
}
async function settled(id) {
  for (let i = 0; i < 200; i++) {
    const s = await app.loadSession(id);
    if (s?.stewardLastTurn?.seq === 1 && app.StewardHooks.relayChannel(id).channel === 'turn') return s;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('the turn did not settle');
}

test('a thread the steward opened is continued, a quick lookup is not, on both ways in', async () => {
  await boot();
  const config = await app.readConfig(), steward = (await app.ensureStewardSession(config)).session;
  const ctx = () => ({ session: steward, sessionId: steward.id, config, trigger: 'user', userPressed: true });
  const thread = await app.StewardHooks.threadNew({ title: 'five steps', brief: { userText: 'PLAN five steps' }, cwd: work }, ctx());
  const quick = await app.StewardHooks.quickAsk({ question: 'PLAN what is in this folder?', cwd: work }, ctx());
  assert.deepEqual([thread.ok, quick.ok], [true, true]);
  for (const id of [thread.sessionId, quick.sessionId]) assert.ok((await settled(id)).stewardLastTurn.todosStartSig, 'both turns are recorded the same way');
  const events = (await app.stewardRecoveryEvents(config)).map(event => event.sessionId);
  assert.ok(events.includes(thread.sessionId));
  assert.ok(!events.includes(quick.sessionId));
  assert.equal((await app.stewardContinueUnfinishedGate({ sessionId: thread.sessionId }, config)).allowed, true);
  const refused = await app.stewardContinueUnfinishedGate({ sessionId: quick.sessionId }, config);
  assert.deepEqual([refused.allowed, refused.silent], [false, true]);
});

test('the coordinating turn of a step-by-step task records no plan fingerprint', async () => {
  const session = await app.createSession({ title: 'steps', cwd: work, origin: 'steward' });
  await app.runSessionTurn({ sessionId: session.id, message: 'PLAN by steps', cwd: work, source: 'steward', outcomeMeta: { launchedBy: 'steward' }, onEvent() {},
    delegationPlan: { nodes: [{ id: 'step-1', task: 'x', toolTier: 'read', dependsOn: [], maxRetries: 0 }], context: '' } });
  const record = (await settled(session.id)).stewardLastTurn;
  assert.deepEqual([record.seq, record.todosStartSig], [1, '']);
});
