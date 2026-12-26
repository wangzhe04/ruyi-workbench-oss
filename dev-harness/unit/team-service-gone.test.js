'use strict';
// A team, started or taken up again, from a thread whose own model service is no longer in the settings: refused like a turn of that
// thread. No other service takes its place. Invented home, no program; the only address is a closed port of this computer.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-team-gone-')), home = path.join(root, 'home'), data = path.join(root, 'data'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); for (const dir of [home, data, work]) fs.mkdirSync(dir, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'cliAgentLaunchService', 'launchPersistedAgentRun', 'saveAgentRun', 'activeAgentRuns', 'readAgentRunSnapshot', 'autoResumeInterruptedRuns']);
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const provider = { id: 'svc', label: 'Service', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'one', models: ['one'] };
async function thread(providerId) {
  await s.writeConfig({ ...(await s.readConfig()), activeProvider: 'svc', providers: [provider] });
  const made = await s.createSession({ title: 't', cwd: work }); made.engineRoute = { engine: 'openai', providerId, model: 'one' }; await s.saveSession(made); return made.id;
}
const stopRuns = () => { for (const live of s.activeAgentRuns.values()) live.ctrl?.abort?.(); };
after(stopRuns);

test('a team from a thread whose service was removed is not started on another service', async () => {
  const answered = await s.cliAgentLaunchService({ sessionId: await thread('gone'), nodes: [{ id: 'a', task: 'x' }], background: true });
  const body = JSON.parse(answered.body); stopRuns();
  assert.deepEqual([answered.status, body.ok, body.error?.code, s.activeAgentRuns.size], [409, false, 'model.service_gone', 0]);
});

const own = { ...provider, id: 'own', model: 'own-model', models: ['own-model'] }, CLAUDE = { engine: 'agent', agentCliType: 'claude', model: '' };
// A thread and a team of it that was cut off. The default for new threads is always 'svc'.
async function interrupted(threadRoute, runService) {
  await s.writeConfig({ ...(await s.readConfig()), activeProvider: 'svc', providers: [provider, own], autonomyAutoResume: true });
  const made = await s.createSession({ title: 't', cwd: work }); made.engineRoute = typeof threadRoute === 'string' ? { engine: 'openai', providerId: threadRoute, model: '' } : threadRoute; await s.saveSession(made);
  const run = { schemaVersion: 4, id: 'run_' + made.id.slice(5), sessionId: made.id, providerId: runService, model: 'old-model', status: 'interrupted', nodes: [{ id: 'a', task: 'x', engine: 'openai', toolTier: 'read', model: 'old-model', status: 'interrupted' }] };
  await s.saveAgentRun(run); return { sessionId: made.id, runId: run.id };
}

test('nor is a team taken up again; the sentence says whose service was removed', async () => {
  for (const [threadRoute, runService, code] of [['gone', 'gone', 'model.service_gone'], ['gone', 'svc', 'model.service_gone'], [CLAUDE, 'gone', 'agent_run.service_gone']]) {
    const taken = await s.launchPersistedAgentRun(await interrupted(threadRoute, runService)); stopRuns();
    assert.deepEqual([taken.ok, taken.reason, taken.error?.code], [false, 'service_gone', code], `${JSON.stringify(threadRoute)}, ${runService}`);
  }
});

test('after a start it waits for the person, and no try is used up', async () => {
  const waiting = [await interrupted('gone', 'gone'), await interrupted(CLAUDE, 'gone')];
  await s.autoResumeInterruptedRuns(); stopRuns();
  for (const { sessionId, runId } of waiting) { const run = await s.readAgentRunSnapshot(sessionId, runId);
    assert.deepEqual([run.status, run.resumeTier, Number(run.autoResumeCount) || 0, run.resumeTierReasons], ['paused', 'manual_resume_required', 0, [{ nodeId: '', reason: 'service_gone' }]]); }
});

test('once another service is chosen for the thread, the team goes on there, and never with the default', async () => {
  const where = await interrupted('own', 'gone');
  const taken = await s.launchPersistedAgentRun(where); stopRuns();
  for (let n = 0; n < 200 && s.activeAgentRuns.size; n++) await new Promise(r => setTimeout(r, 20));   // the stopped run has written itself down
  const run = await s.readAgentRunSnapshot(where.sessionId, where.runId);
  assert.deepEqual([taken.ok, run.providerId, run.model, run.nodes[0].model === 'old-model'], [true, 'own', 'own-model', false]);
});

test('the sentence is there in both languages', () => {
  for (const lang of ['zh-CN', 'en-US']) assert.ok(require(`../../ruyi-workbench/app/public/locales/${lang}.json`)['error.code.modelServiceGone'] && require(`../../ruyi-workbench/app/public/locales/${lang}.json`)['error.code.agentRunServiceGone'], lang);
});
