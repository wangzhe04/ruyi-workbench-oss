'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const repo = process.env.RUYI_SNAPSHOT_DRAFT_REPO || path.resolve(__dirname, '../..');
const tempBase = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(tempBase, 'ruyi-snapshot-unit-'));
Object.assign(process.env, require(path.join(repo, 'dev-harness/lib/release-checks')).releaseEnvironment(path.join(root, 'home'), root));
const appDir = path.join(repo, 'ruyi-workbench/app'), src = path.join(appDir, 'src');
const manifest = JSON.parse(fs.readFileSync(path.join(src, 'manifest.json'), 'utf8'));
const names = ['saveAgentRun', 'listAgentRuns', 'listAgentRunDigests', 'readAgentRunRecord', 'readAgentRunSnapshot', 'agentRunSnapshotStore',
  'agentRunFile', 'agentRunWriteChains', 'agentRunEventChains', 'agentRunDigestCache', 'agentRunDigestStats', 'readConfig', 'writeConfig', 'activeAgentRuns',
  'stewardReadRunSnapshot', 'stewardRunResumeTier', 'launchPersistedAgentRun', 'sweepAgentRunEventsStore', 'EventStreamHooks', 'agentRunSaveFailures',
  'markInterruptedAgentRuns', 'markInterruptedInterventions', 'interventionFilePath', 'handleAgentRunApiRoutes', 'createSession', 'getPretenderProjectionIndex',
  'pretenderIndexRuntime', 'pretenderRunSourceAuth'];
const mod = new Module(path.join(appDir, 'server.js'), module); mod.filename = path.join(appDir, 'server.js'); mod.paths = Module._nodeModulePaths(appDir);
const source = manifest.modules.map(item => {
  const candidate = path.join(__dirname, 'src', item.file);
  return fs.readFileSync(fs.existsSync(candidate) ? candidate : path.join(src, item.file), 'utf8');
}).join('\n');
mod._compile(source + '\nmodule.exports.__snapshotTest = {' + names.join(',') + '}', mod.filename);
const api = mod.exports.__snapshotTest;
const run = (id = 'run_aa', sessionId = 'sess_snapshot') => ({ id, sessionId, status: 'completed', createdAt: '2026-01-01T00:00:00Z', nodes: [{ id: 'n1', status: 'succeeded', result: 'SYNTHETIC-PRIVATE-SNAPSHOT' }] });
after(async () => {
  clearTimeout(api.pretenderIndexRuntime.verifyTimer); clearTimeout(api.pretenderIndexRuntime.persistTimer);
  await Promise.all([...api.agentRunWriteChains.values(), ...api.agentRunEventChains.values()].map(value => value.catch(() => {})));
  assert.equal(path.dirname(root), tempBase); fs.rmSync(root, { recursive: true, force: true });
});

test('a run is stored with exactly the bytes it had when it was handed over', async () => {
  const value = run();
  const promise = api.saveAgentRun(value); const submitted = JSON.stringify(value, null, 2);
  value.nodes[0].result = 'mutated after submission'; await promise;
  assert.equal(fs.readFileSync(api.agentRunFile(value.sessionId, value.id), 'utf8'), submitted);
  assert.equal((await api.listAgentRuns(value.sessionId))[0].nodes[0].result, 'SYNTHETIC-PRIVATE-SNAPSHOT');
  assert.equal((await api.listAgentRunDigests(value.sessionId))[0].id, value.id);
  await api.listAgentRunDigests(value.sessionId);
  const session = await api.createSession({ title: 'Legacy snapshot projection', cwd: root });
  await api.saveAgentRun(run('run_ff', session.id)); await api.getPretenderProjectionIndex();
});
test('malformed legacy still skips and missing steward snapshots preserve missing semantics', async () => {
  const value = run('run_ad', 'sess_legacy'), file = api.agentRunFile(value.sessionId, value.id);
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{invalid legacy');
  assert.deepEqual(await api.listAgentRuns(value.sessionId), []); assert.equal(await api.stewardReadRunSnapshot(value.sessionId, value.id), null);
  assert.equal(await api.stewardRunResumeTier(value.sessionId, 'run_ee', {}), 'missing');
  await api.saveAgentRun(value); assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).id, value.id);
});
