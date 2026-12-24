'use strict';
// With protection on, a thread that the steward opens has codes of its own. It used to run under those of the steward, and
// its answers showed "private reference unavailable" for good. A real steward turn, the real tool, a real thread turn.
require('../lib/self-isolate-home');
// Protection keeps its codes with the key store of the program, and that one is Windows (credential_vault.unsupported elsewhere).
if (process.platform !== 'win32') { require('node:test').test('needs the key store of Windows', { skip: true }, () => {}); return; }
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-scope-')), data = path.join(root, 'data'), work = path.join(root, 'work'); fs.mkdirSync(data); fs.mkdirSync(work);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
const { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider');
const app = require('../lib/server-internals').loadServerInternals(['PrivacyCore', 'PrivacyGateway', 'mutateConfig', 'loadSession', 'runStewardTurn', 'listSessions', 'runSessionTurn', 'STEWARD_SESSION_ID', 'flushWorkbenchLogs'], { withEval: true });
const vault = require('../lib/privacy-test-fixture').fixture().vault; app.PrivacyCore.configHooks.sealLocal = vault.sealLocal; app.PrivacyCore.configHooks.openLocal = vault.openLocal;
app.__eval("detectClaudePath = () => ''; detectKimiPath = () => ''; maybeWriteThreadBrief = async () => {};");
let fake; after(async () => { await fake?.close(); await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); });
const PHONE = '13800138000', SAID = '13900139000', REF = /\[\[RUYI_PVT:[A-Z]+:[a-f0-9]{32}\]\]/g;   // made up

// A tool call that would carry one of the steward's codes into the thread is refused (privacy.disclosure_not_supported), so
// codes of its own cannot meet foreign ones there.
test('a thread opened by the steward shows its private values, and none leaves', { timeout: 60000 }, async () => {
  fs.writeFileSync(path.join(work, 'contacts.txt'), 'Zhang mobile ' + PHONE + '\n');
  fake = await startFakeProvider({ handler(ctx) {
    const names = ctx.tools.map(t => t.function?.name), said = JSON.stringify(ctx.messages), refs = said.match(REF) || [''], tool = ctx.messages.some(m => m.role === 'tool');
    if (names.includes('steward_thread_new')) return tool ? textFrames('A thread is open.') : toolCallFrames('steward_thread_new', { title: 'contacts', brief: { userText: 'Open a new thread that reads contacts.txt.', goal: 'Tell the number of Zhang' }, whyNew: 'a new matter' }, 'c1');
    if (!tool) return toolCallFrames('file_read', { path: path.join(work, 'contacts.txt') }, 'c2');
    return textFrames('Zhang has ' + refs.at(-1));
  } });
  await app.mutateConfig(c => { Object.assign(c, { activeProvider: 'main', stewardProviderId: 'main', stewardModel: 'synthetic', providers: [{ id: 'main', type: 'openai-compat', apiStyle: 'chat', model: 'synthetic', baseUrl: fake.url + '/v1', apiKey: 'SYNTHETIC-ONLY', contextWindow: 1000000 }],
    privacyModeV1: 'enhanced', credentialEncryptionV1: true, defaultWorkspace: work, permissionMode: 'bypass', toolLoadingMode: 'full', semanticRetrievalV1: false, stewardEnabledV1: true, schedulerEnabledV1: false, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false, importAgentInstructions: false, memoryAutoProposeEnabled: false, missionAutoContinue: false, desktopMcp: { enabled: false, autodetect: false } }); return {}; });
  const told = []; await app.runStewardTurn({ trigger: 'user', message: 'Open a new thread that reads contacts.txt. Is it ' + SAID + '?', onEvent: e => { if (e.type === 'tool_result') told.push(e.content); } });
  let thread = null; for (let i = 0; i < 150; i++) { const row = (await app.listSessions()).find(s => s.id !== app.STEWARD_SESSION_ID); thread = row && await app.loadSession(row.id); if (thread?.messages.some(m => m.role === 'assistant' && /Zhang has/.test(String(m.content)))) break; await new Promise(r => setTimeout(r, 100)); }
  assert.ok(thread, 'the steward opened a thread: ' + JSON.stringify(told).slice(0, 700));
  const shown = JSON.stringify(await app.PrivacyGateway.displayMessages(thread.id, thread.messages)); assert.ok(shown.includes('Zhang has ' + PHONE), shown.slice(0, 900)); assert.doesNotMatch(shown, /private reference unavailable/);
  const events = []; await app.runSessionTurn({ sessionId: thread.id, message: 'Say it again', source: 'http', onEvent: e => events.push(e) }); assert.equal(events.findLast(e => e.type === 'result')?.ok, true, JSON.stringify(events.slice(-2)).slice(0, 500));
  for (const request of fake.requests) for (const number of [PHONE, SAID]) assert.equal(request.raw.includes(number), false, 'a number left the computer');
});
