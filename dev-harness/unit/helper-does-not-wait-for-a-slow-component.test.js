'use strict';
// A helper begins as a turn does: a component that is slow to start does not hold it up (it took 15 s with the desktop component of the computer).
// A role that names the servers it works with waits for them, which this test does not look at.
require('../lib/self-isolate-home');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-helper-')));
// A component that never answers: the whole look for its tools would take 8 s.
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1', WCW_BRIDGED_ENTRY_START_TIMEOUT_MS: '60000', WCW_BRIDGED_TURN_WAIT_MS: '100' });
const app = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'mutateConfig', 'readConfig', 'createSession', 'loadSession', 'runSubAgent'], { withEval: true });
fs.mkdirSync(app.paths.logs, { recursive: true }); app.__eval('networkAnchors = () => [];');
test.after(async () => { app.__eval('killAllMcpClients()'); await app.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test('a helper asks its model without standing still for a component that is slow to start', { timeout: 90000 }, async () => {
  let asked = 0;
  const fake = await startFakeProvider({ handler: () => { asked ||= Date.now(); return textFrames('done'); } });
  try {
    const provider = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' };
    await app.mutateConfig(config => Object.assign(config, { providers: [provider], activeProvider: 'fake', defaultWorkspace: root, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
      externalMcpServers: [{ id: 'silent', label: 'Silent', transport: 'stdio', command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'], enabled: true }] }));
    const config = await app.readConfig(), session = await app.loadSession((await app.createSession({ title: 'helper', cwd: root })).id);
    const started = Date.now();
    const out = await app.runSubAgent({ parentSession: session, provider, config, task: 'say done', onEvent() {}, subagentId: 'one', depth: 1, ctrl: new AbortController() });
    assert.equal(out.ok, true, JSON.stringify(out).slice(0, 300));
    assert.ok(asked && asked - started < 6000, 'asked after ' + (asked - started) + ' ms');
  } finally { await fake.close(); }
});
