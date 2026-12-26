'use strict';
// A team, started or taken up again, from a thread whose own model service is no longer in the settings: refused like a turn of that
// thread. No other service takes its place. Invented home, no program; the only address is a closed port of this computer.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-team-gone-')), home = path.join(root, 'home'), data = path.join(root, 'data'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); for (const dir of [home, data, work]) fs.mkdirSync(dir, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['readConfig', 'writeConfig', 'createSession', 'saveSession', 'cliAgentLaunchService', 'launchPersistedAgentRun', 'saveAgentRun', 'activeAgentRuns']);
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

test('nor is a team taken up again, and a run whose own service was removed does not move to the default', async () => {
  const run = (sessionId, providerId) => ({ schemaVersion: 4, id: 'run_' + sessionId.slice(5), sessionId, providerId, status: 'interrupted', nodes: [{ id: 'a', task: 'x', status: 'pending' }] });
  for (const [threadService, runService] of [['gone', 'gone'], ['gone', 'svc'], ['svc', 'gone']]) {
    const sessionId = await thread(threadService), saved = run(sessionId, runService); await s.saveAgentRun(saved);
    const taken = await s.launchPersistedAgentRun({ sessionId, runId: saved.id }); stopRuns();
    assert.equal(taken.ok, false, `thread ${threadService}, run ${runService}`);
  }
});

test('the sentence is there in both languages', () => {
  for (const lang of ['zh-CN', 'en-US']) assert.ok(require(`../../ruyi-workbench/app/public/locales/${lang}.json`)['error.code.modelServiceGone'], lang);
});
