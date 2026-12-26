'use strict';
// A team, started or taken up again, from a thread whose own model service is no longer in the settings: refused like a turn of that
// thread. No other service takes its place. Invented home, no program; the only address is a closed port of this computer.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-team-gone-')), home = path.join(root, 'home'), data = path.join(root, 'data'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); for (const dir of [home, data, work]) fs.mkdirSync(dir, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'loadSession', 'cliAgentLaunchService', 'launchPersistedAgentRun', 'saveAgentRun', 'activeAgentRuns', 'readAgentRunSnapshot', 'autoResumeInterruptedRuns', 'stewardImplRunAction', 'moveRunToService']);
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

const node = (id, more) => ({ id, task: 'x', engine: 'openai', toolTier: 'read', status: 'interrupted', ...more });
async function withNodes(threadRoute, runService, nodes) {
  const where = await interrupted(threadRoute, runService), run = await s.readAgentRunSnapshot(where.sessionId, where.runId);
  await s.saveAgentRun({ ...run, status: 'interrupted', nodes }); return where;
}
const resumed = async where => { const taken = await s.launchPersistedAgentRun(where); stopRuns(); for (let n = 0; n < 200 && s.activeAgentRuns.size; n++) await new Promise(r => setTimeout(r, 20)); return taken; };

test('a step that was pinned to a removed service is released where the thread has a service of its own', async () => {
  for (const [runService, goesOn] of [['svc', 'svc'], ['gone', 'own']]) {
    const where = await withNodes('own', runService, [node('a', { providerId: 'gone', model: 'old-model' })]);
    assert.equal((await resumed(where)).ok, true, runService);
    const run = await s.readAgentRunSnapshot(where.sessionId, where.runId);
    assert.deepEqual([run.providerId, run.nodes[0].providerId || '', run.nodes[0].model], [goesOn, '', ''], runService);
  }
  const claude = await resumed(await withNodes(CLAUDE, 'svc', [node('a', { providerId: 'gone' })]));
  assert.deepEqual([claude.ok, claude.error?.code], [false, 'agent_run.service_gone']);
});

test('a finished step that runs again after the move does not ask for a model of the removed service', async () => {
  const run = { providerId: 'gone', model: 'old-model', nodes: [node('done', { status: 'succeeded', model: 'old-model' }), node('kept', { status: 'succeeded', model: 'own-model' })] };
  s.moveRunToService(run, own);
  assert.deepEqual(run.nodes.map(n => [n.model, !!n.staleModel]), [['old-model', true], ['own-model', false]], 'the record keeps what it was done with');
  // Run again (a resume of one step and what follows it): the name is gone before the step asks for anything.
  const where = await withNodes('own', 'gone', [node('a', { status: 'succeeded', model: 'old-model' }), node('b', { model: 'old-model', dependsOn: ['a'] })]);
  const taken = await s.launchPersistedAgentRun({ ...where, retryNodeId: 'a', retryCascade: true }); stopRuns(); for (let n = 0; n < 200 && s.activeAgentRuns.size; n++) await new Promise(r => setTimeout(r, 20));
  const after_ = await s.readAgentRunSnapshot(where.sessionId, where.runId);
  assert.deepEqual([taken.ok, after_.nodes[0].model, !!after_.nodes[0].staleModel], [true, '', false]);
});

test('the steward reads why a team cannot go on', async () => {
  const where = await interrupted('gone', 'gone'), config = await s.readConfig();
  await s.saveSession(Object.assign(await s.loadSession(where.sessionId), { permissionMode: 'auto' }));
  const told = JSON.stringify(await s.stewardImplRunAction({ ...where, action: 'resume' }, { userPressed: true, trigger: 'user' }, config));
  assert.match(told, /这条线程用的模型服务已经不在设置里/); assert.doesNotMatch(told, /object Object/);
});

test('the sentences are there in both languages, with the words of the page', () => {
  for (const lang of ['zh-CN', 'en-US']) {
    const words = require(`../../ruyi-workbench/app/public/locales/${lang}.json`), said = words['error.code.agentRunServiceGone'];
    assert.ok(words['error.code.modelServiceGone'] && said.includes(words['workflow.resumeIncomplete']), lang);
    if (lang === 'en-US') assert.ok(/crew/.test(said) && !/team/.test(said));
  }
});
