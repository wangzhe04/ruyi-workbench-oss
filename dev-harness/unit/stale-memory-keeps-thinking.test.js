'use strict';
// When the memories could not be looked up in time ('stale': the library or a setting changed during the search) and they are looked up again before the
// request goes out, the thinking of earlier answers stays in it: nothing that had been given is gone, and leaving it out would break the prompt cache.
require('../lib/self-isolate-home');
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeAnthropic, messageEvents } = require('../lib/fake-anthropic-provider');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-stale-')));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1' });
const app = require('../lib/server-internals').loadServerInternals(['paths', 'flushWorkbenchLogs', 'mutateConfig', 'createSession', 'runSessionTurn'], { withEval: true });
fs.mkdirSync(app.paths.logs, { recursive: true }); app.__eval('networkAnchors = () => [];');
test.after(async () => { await app.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

test('a look-up of memories that came too late does not take the thinking of earlier answers out of the request', { timeout: 90000 }, async () => {
  const cwd = path.join(root, 'work'); fs.mkdirSync(cwd); fs.writeFileSync(path.join(cwd, 'a.txt'), 'text');
  const said = [
    { thinking: 'first look', signature: 'SIG-one', toolUses: [{ id: 'toolu_1', name: 'file_read', input: { path: path.join(cwd, 'a.txt') } }] },
    { text: 'read' }, { text: 'again' },
  ];
  const fake = await startFakeAnthropic({ handler: () => messageEvents(said.shift() || { text: 'ok' }) });
  try {
    await app.mutateConfig(config => Object.assign(config, { providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', apiStyle: 'anthropic', anthropicThinking: 'adaptive', baseUrl: fake.url + '/anthropic', apiKey: 'k', model: 'claude-haiku-4-5' }],
      activeProvider: 'fake', defaultWorkspace: cwd, permissionMode: 'bypass', includeWorkbenchMcp: false, stewardThreadBriefV1: false, desktopMcp: { enabled: false, autodetect: false } }));
    const session = await app.createSession({ title: 'stale', cwd });
    const say = message => app.runSessionTurn({ sessionId: session.id, message, source: 'http', onEvent() {} });
    await say('read a.txt');
    app.__eval(`{ const real = resolveMemoryPreflight; let once = true; resolveMemoryPreflight = async (...args) => { if (!once) return real(...args); once = false;
      return { entries: [], coreEntries: [], status: { mode: 'stale', enabled: true, checked: false, candidateCount: 0, matchCount: 0, projectMatches: 0, globalMatches: 0, excludedCount: 0, coreActiveCount: 0, semantic: { status: 'stale' } } }; }; }`);
    await say('and once more');
    const blocks = fake.requests.at(-1).body.messages.flatMap(row => (Array.isArray(row.content) ? row.content : []));
    assert.ok(blocks.some(block => block.type === 'thinking' && block.signature === 'SIG-one'), JSON.stringify(blocks.map(block => block.type)));
  } finally { await fake.close(); }
});
