'use strict';
// The row 「系统」 under an answer (the error output of the command-line program, a repair note) has the same Copy button as
// every other row. The host refused it with "the source has changed", which was not true and did not go away.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-copy-system-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['PrivacyGateway', 'PrivacyCore', 'PrivacyTextExports', 'createSession', 'saveSession', 'loadSession', 'mutateConfig', 'readConfig', 'flushWorkbenchLogs']);
const { vault } = require('../lib/privacy-test-fixture').fixture();
app.PrivacyCore.configHooks.sealLocal = vault.sealLocal; app.PrivacyCore.configHooks.openLocal = vault.openLocal;
after(async () => { vault.clear(); await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const SECRET = 'SYNTHETIC_PRIVATE_SENTINEL', WARNING = 'npm ERR! code E401 for ' + SECRET;
const mode = value => app.mutateConfig(config => Object.assign(config, { privacyModeV1: value, privacyRulesV1: [], privacyTechnicalV1: false, credentialEncryptionV1: true, providers: [], activeProvider: '',
  stewardEnabledV1: false, schedulerEnabledV1: false, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], desktopMcp: { enabled: false, autodetect: false } }));

async function copy(session, index, slot = 'content', plaintext = false) {
  const message = session.messages[index];
  const shown = (await app.PrivacyGateway.prepareLocalDisclosure(session.id, () => app.PrivacyGateway.displayMessages(session.id, [message]))).value[0];
  const { artifact } = await app.PrivacyTextExports.prepare({ kind: 'clipboard-source', sessionId: session.id, messageIndex: index, slot, ...(plaintext ? { plaintext } : {}),
    messageIdentity: { id: message.id || '', role: message.role, createdAt: message.createdAt || '', turnSeq: message.turnSeq ?? null },
    expectedDocumentHash: hash(shown.content), expectedMessageHash: hash(shown),
    expectedPrivacy: { mode: (await app.readConfig()).privacyModeV1 || 'off', technical: false, rules: [] } }, false);   // false: no receipt is kept, there is no page that would fetch it
  return artifact.content;
}

for (const protection of ['off', 'enhanced']) test('the text of a system row can be copied, protection ' + protection, async () => {
  await mode(protection);
  const session = await app.createSession({ title: 'Error output', cwd: root }), at = new Date().toISOString();
  session.messages = [{ role: 'user', content: 'hello', createdAt: at, turnSeq: 1 }, { role: 'assistant', content: 'answer', createdAt: at, turnSeq: 1 }, { role: 'system', source: 'stderr', content: WARNING, createdAt: at }];
  await app.saveSession(session);
  if (protection !== 'off') await app.PrivacyGateway.withPolicy(session.id, async () => { app.PrivacyGateway.active().scope.protectValue(SECRET, 'INTERNAL'); await app.PrivacyGateway.toolResult({ public: 'kept' }); });
  assert.equal(await copy(session, 1), 'answer');
  const copied = await copy(session, 2);
  if (protection === 'off') assert.equal(copied, WARNING);
  else { assert.match(copied, /npm ERR! code E401/); assert.ok(!copied.includes(SECRET), 'what is protected stays protected: ' + copied); }
  assert.equal(await copy(session, 2, 'content', true), WARNING, '"Copy plaintext" on the same row');
  await assert.rejects(copy(session, 2, 'tool-result'), { code: 'privacy.export_source_changed' }, 'only its text, it has no steps');
});
