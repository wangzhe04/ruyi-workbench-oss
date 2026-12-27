'use strict';
// Who uses Claude Code here is told apart once, at a start (plan 167, 引4; src/13cc): who does keeps it exactly as it was, everybody else has "no
// model chosen yet" and does not meet it. Eight kinds of people, each with the data that they really have. Invented home, no program, no service.
const { test, after, beforeEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openPage } = require('../lib/page-dom');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-claude-use-')), home = path.join(root, 'home'), data = path.join(root, 'data'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); delete process.env.CLAUDE_CLI_PATH;
for (const dir of [home, data, work]) fs.mkdirSync(dir, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['MigrationHooks', 'normalizeConfig', 'readConfig', 'writeConfig', 'applyConfigPatch', 'createSession', 'loadSession', 'saveSession', 'applySessionMetaPatch',
  'sessionModelState', 'modelChoiceOf', 'newSessionEngineRoute', 'sessionEngineRouteFromConfig', 'rememberLastUsedEngineRoute', 'appendUsageLedger', 'syncClaudeCliSettings', 'syncAgentRolesToClaude', 'computeHealth', 'runClaudeSubAgentOnce', 'listSessions', 'flushUsageLedgerSync', 'invalidateSessionIndex'], { withEval: true });
// The program lies on this computer, for everybody here: that alone says nothing.
globalThis.ruyiTestClaude = process.execPath; s.__eval('detectClaudePath = () => globalThis.ruyiTestClaude; detectDesktopMcp = () => null; syncMcpServersToClaude = async () => {}');   // nothing is started here
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const provider = { id: 'svc', label: 'Service', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'one', models: ['one', 'two'] };
const CLAUDE = { engine: 'agent', agentCliType: 'claude', model: '' }, KIMI = { engine: 'agent', agentCliType: 'kimi', model: '' }, SERVICE = { engine: 'openai', providerId: 'svc', model: 'one' };
const byClaude = (more = {}) => ({ role: 'assistant', content: 'yes', engine: 'claude', agentCliType: 'claude', agentCliLabel: 'Claude Code', model: '', source: 'claude-cli', exitCode: 0, ...more });
const byKimi = { role: 'assistant', content: 'yes', engine: 'claude', agentCliType: 'kimi', source: 'kimi-cli', exitCode: 0 }, notFound = { role: 'assistant', content: 'not found', source: 'fallback' }, said = { role: 'user', content: 'hello' };
// config.json as an earlier version leaves it: only what somebody has set.
let clock = Date.now();
function settings(keys = {}) {
  const file = path.join(data, 'config.json'), sparse = { ...s.normalizeConfig({ defaultWorkspace: work }).persisted, ...keys };
  delete sparse.useClaudeCode; sparse.configExplicitKeysV1 = [...new Set([...(sparse.configExplicitKeysV1 || []), ...Object.keys(keys)])];
  fs.writeFileSync(file, JSON.stringify(sparse)); clock += 5000; const later = new Date(clock); fs.utimesSync(file, later, later);
}
const thread = async (engineRoute, ...messages) => { const made = await s.createSession({ title: 't', cwd: work, messages }); if (engineRoute) made.engineRoute = engineRoute; else delete made.engineRoute; await s.saveSession(made); return made.id; };
const paid = async (engine, more = {}) => { s.appendUsageLedger({ sessionId: 'sess_gone', engine, provider: engine === 'claude' ? 'claude-cli' : 'svc', model: 'm', inTok: 9, outTok: 9, ...more }); s.flushUsageLedgerSync(); await new Promise(done => setTimeout(done, 30)); };
const start = async () => { await s.MigrationHooks.whoUsesClaudeCode(await s.readConfig()); for (let n = 0; n < 100 && (await s.readConfig()).useClaudeCode === null; n++) await new Promise(done => setTimeout(done, 20)); return s.readConfig(); };
const route = async id => (await s.loadSession(id)).engineRoute;
beforeEach(() => { for (const name of ['sessions', 'usage']) fs.rmSync(path.join(data, name), { recursive: true, force: true }); for (const name of ['sessions', 'usage']) fs.mkdirSync(path.join(data, name), { recursive: true }); fs.rmSync(path.join(home, '.claude'), { recursive: true, force: true }); settings(); });

/* ── who does not use it ── */
test('1 somebody new: no model is chosen, whatever is installed; and nothing is written into the folder of Claude Code', async () => {
  const config = await start();
  assert.deepEqual([config.useClaudeCode, s.modelChoiceOf(config), s.sessionModelState(config, null), s.newSessionEngineRoute(config, null, null, 'sess_n')], [false, '', 'none', null]);
  await s.syncClaudeCliSettings(config); await s.syncAgentRolesToClaude(work, config);
  assert.equal(fs.existsSync(path.join(home, '.claude')), false);
  const { health, agentCliSearching } = await s.computeHealth(config, { desktopPending: true, waitForCli: false });
  assert.deepEqual([health.filter(item => /-cli$/.test(item.id)), agentCliSearching], [[], false], 'the check-up neither looks for it nor speaks of it');
});
test('2 only services: they stay as chosen, and a thread that was made for Claude Code because nothing was chosen waits for a model', async () => {
  settings({ providers: [provider], activeProvider: 'svc', lastUsedEngineRoute: SERVICE });
  const before = await thread(CLAUDE, said, notFound), after_ = await thread(SERVICE, said, { role: 'assistant', content: 'x', engine: 'openai', providerId: 'svc' }); await paid('openai');
  const config = await start();
  assert.deepEqual([config.useClaudeCode, config.activeProvider, config.lastUsedEngineRoute.providerId, s.modelChoiceOf(config)], [false, 'svc', 'svc', 'svc']);
  assert.deepEqual([await route(before), (await route(after_)).providerId], [undefined, 'svc'], 'nobody chose the first one: it goes by the settings now');
  assert.equal((await s.listSessions()).length, 2);
});
test('the first sentence before any service, then the first service: it becomes the default', async () => {
  settings({ lastUsedEngineRoute: CLAUDE }); const id = await thread(CLAUDE, said, notFound);
  let config = await start(); assert.deepEqual([config.useClaudeCode, config.lastUsedEngineRoute, s.sessionModelState(config, await s.loadSession(id))], [false, null, 'none']);
  config = await s.applyConfigPatch({ providers: [provider] }, { selectFirstChatProvider: true });
  assert.deepEqual([config.activeProvider, config.lastUsedEngineRoute.providerId, s.sessionModelState(config, await s.loadSession(id))], ['svc', 'svc', 'ready']);
});
test('services are there and the settings name none of them: the one that answered last becomes the default, the only one without an answer, and otherwise nobody is chosen', async () => {
  const other = { ...provider, id: 'other', label: 'Other' }, speech = { ...provider, id: 'ears', models: [{ id: 'asr', caps: ['asr'] }] }, chosen = async keys => { settings({ lastUsedEngineRoute: CLAUDE, ...keys }); const config = await start(); return [config.useClaudeCode, config.activeProvider, config.lastUsedEngineRoute?.providerId || null, s.sessionModelState(config, null)]; };
  assert.deepEqual(await chosen({ providers: [provider, speech] }), [false, 'svc', 'svc', 'ready'], 'one service to talk to');
  assert.deepEqual(await chosen({ providers: [provider, other] }), [false, '', null, 'none'], 'two, and none was ever used');
  await paid('openai', { provider: 'other' }); await paid('openai', { provider: 'svc', kind: 'aux' }); await paid('openai', { provider: 'svc', sessionId: 'steward' });
  assert.deepEqual(await chosen({ providers: [provider, other] }), [false, 'other', 'other', 'ready'], 'the one that answered the person');
  assert.deepEqual(await chosen({ providers: [provider, other], activeProvider: 'svc', lastUsedEngineRoute: SERVICE }), [false, 'svc', 'svc', 'ready'], 'a choice stays');
  assert.deepEqual((await chosen({ providers: [provider, other], agentCliType: 'kimi', lastUsedEngineRoute: KIMI })).slice(0, 2), [false, ''], 'who came from Kimi Code is asked, as before');
});
test('8 only Kimi Code: its answers carry the same engine and the same field for the number, and they are not those of Claude Code', async () => {
  settings({ agentCliType: 'kimi', kimiPath: 'C:\\kimi.exe', lastUsedEngineRoute: KIMI });
  const id = await thread(KIMI, said, byKimi), kept = await s.loadSession(id); kept.claudeSessionId = 'session_12345678'; await s.saveSession(kept);
  const config = await start(); assert.deepEqual([config.useClaudeCode, config.agentCliType, (await route(id)).agentCliType, s.sessionModelState(config, null)], [false, 'kimi', 'kimi', 'none']);
});
test('a start of it that failed, for example because nobody was signed in, proves no use', async () => {
  await thread(CLAUDE, said, byClaude({ exitCode: 1, content: 'Please run /login' }), said, byClaude({ source: 'aborted', exitCode: null, content: '' }));
  assert.equal((await start()).useClaudeCode, false);
});

/* ── who uses it: nothing changes ── */
const asBefore = (config, where) => assert.deepEqual([config.useClaudeCode, config.activeProvider, s.modelChoiceOf(config), s.sessionModelState(config, null), s.sessionEngineRouteFromConfig(config)?.agentCliType], [true, '', 'claude-cli', 'ready', 'claude'], where);
test('3 only Claude Code, settings never touched', async () => { const id = await thread(CLAUDE, said, byClaude()); await paid('claude'); asBefore(await start()); assert.deepEqual(await route(id), CLAUDE); });
test('4 both: the default stays the service, and Claude Code is there', async () => {
  settings({ providers: [provider], activeProvider: 'svc' }); await paid('openai'); await paid('claude'); const config = await start();
  assert.deepEqual([config.useClaudeCode, s.modelChoiceOf(config)], [true, 'svc']);
});
test('5 all talks deleted: the ledger still knows', async () => { await paid('claude'); asBefore(await start()); });
test('6 only inside of teams', async () => { await paid('claude', { kind: 'subagent', agentKey: 'reviewer' }); asBefore(await start()); });
test('7 the path was found by itself, and the ledger is older than its rows: the answers in the threads', async () => {
  for (const [name, message] of [['with its type', byClaude()], ['older, without a type', { role: 'assistant', content: 'yes', engine: 'claude' }], ['oldest, by the source only', { role: 'assistant', content: 'yes', source: 'claude-cli' }], ['stopped in the middle', byClaude({ source: 'aborted', exitCode: null, content: 'half' })]]) {
    settings(); const id = await thread(SERVICE, said, message, said, { role: 'assistant', content: 'z', engine: 'openai', providerId: 'svc' });
    asBefore(await start(), name); fs.rmSync(path.join(data, 'sessions', id + '.messages.ndjson')); fs.rmSync(path.join(data, 'sessions', id + '.json')); await s.invalidateSessionIndex();
  }
  settings(); fs.writeFileSync(path.join(data, 'sessions', 'sess_old1.json'), JSON.stringify({ id: 'sess_old1', title: 'old', messages: [said, byClaude()] }, null, 2));   // version 1: head and messages in one file
  asBefore(await start(), 'a file of version 1');
});
test('something in the settings that only who uses it sets', async () => {
  for (const keys of [{ claudePath: 'C:\\claude.cmd' }, { activeProvider: 'claude-cli' }, { modelsApiBase: 'https://ai.example/anthropic' }, { extraClaudeArgs: ['--verbose'] }, { claudeThinkingEffort: 'high' }, { model: 'opus' }]) {
    settings(keys); const config = await start(); assert.deepEqual([config.useClaudeCode, s.modelChoiceOf(config)], [true, 'claude-cli'], JSON.stringify(keys));
  }
});

/* ── what cannot be known, and what is chosen ── */
test('what cannot be read proves nothing: everything stays as it was, and the next start looks again', async () => {
  await thread(CLAUDE, said, notFound); s.__eval('globalThis.ruyiReadFile = fsp.readFile; fsp.readFile = async (file, ...rest) => { if (/ndjson$/.test(String(file))) throw Object.assign(new Error("busy"), { code: "EBUSY" }); return globalThis.ruyiReadFile(file, ...rest); }');
  try { await s.MigrationHooks.whoUsesClaudeCode(await s.readConfig()); } finally { s.__eval('fsp.readFile = globalThis.ruyiReadFile'); }
  const config = await s.readConfig(); assert.deepEqual([config.useClaudeCode, s.sessionModelState(config, null)], [null, 'ready']);
  assert.equal((await start()).useClaudeCode, false);
});
test('an empty default, sent by a script, means that none is chosen; together with the kind of program it is a page of an earlier version that chooses Claude Code', async () => {
  settings({ providers: [provider], activeProvider: 'svc' }); await start(); let config = await s.applyConfigPatch({ activeProvider: '' });
  assert.deepEqual([config.useClaudeCode, config.activeProvider, s.modelChoiceOf(config)], [false, '', '']);
  await s.applyConfigPatch({ activeProvider: 'svc' }); config = await s.applyConfigPatch({ activeProvider: '', agentCliType: 'claude', model: 'opus' }); assert.deepEqual([config.useClaudeCode, config.activeProvider, config.model], [true, 'claude-cli', 'opus']);
});
test('it is looked for once: later it is the person who says', async () => {
  await start(); await paid('claude'); assert.equal((await start()).useClaudeCode, false);
});
test('chosen by its name, in the settings or in a thread, it is used; put away, new threads do not begin with it and an old one keeps it', async () => {
  await start(); let config = await s.applyConfigPatch({ activeProvider: 'claude-cli', agentCliType: 'claude', model: '' });
  assert.deepEqual([config.useClaudeCode, config.lastUsedEngineRoute.agentCliType, s.sessionModelState(config, null)], [true, 'claude', 'ready']);
  const id = await thread(CLAUDE, said, byClaude());
  config = await s.applyConfigPatch({ useClaudeCode: false });
  assert.deepEqual([config.activeProvider, config.lastUsedEngineRoute, s.sessionModelState(config, null), s.sessionModelState(config, await s.loadSession(id))], ['', null, 'none', 'ready']);
  await s.rememberLastUsedEngineRoute(CLAUDE, config); assert.equal((await s.readConfig()).lastUsedEngineRoute, null, 'the old thread goes on with it: that says nothing about new ones');
  assert.equal((await s.readConfig()).useClaudeCode, false);
  const open = await s.loadSession(await thread(null)); s.applySessionMetaPatch(open, { engineRoute: CLAUDE, engineRouteScope: 'thread' });
  for (let n = 0; n < 100 && (await s.readConfig()).useClaudeCode !== true; n++) await new Promise(done => setTimeout(done, 20));
  assert.equal((await s.readConfig()).useClaudeCode, true, 'picked in a thread, from a page that was open since before');
  config = await s.applyConfigPatch({ useClaudeCode: false }); config = await s.applyConfigPatch({ useClaudeCode: true }); assert.equal(s.modelChoiceOf(config), 'claude-cli', 'brought back: the empty default means it again');
  assert.ok(fs.existsSync(path.join(home, '.claude', 'settings.json')), 'and its own settings follow again');
});
test('an earlier version was used in between: its default was Claude Code, so it is looked at again', () => {
  const read = raw => s.normalizeConfig({ useClaudeCode: false, configExplicitKeysV1: ['useClaudeCode'], ...raw }).config.useClaudeCode;
  assert.deepEqual([read({}), read({ activeProvider: 'claude-cli' }), read({ lastUsedEngineRoute: CLAUDE }), read({ lastUsedEngineRoute: KIMI }), read({ useClaudeCode: 'yes' })], [false, true, null, false, null]);
});
test('a step of a team that names it does not begin where it is not used; in a thread that it answers it does', async () => {
  const step = (config, parentSession) => s.runClaudeSubAgentOnce({ parentSession, task: 'x', config, toolTier: 'read', cwd: work, subagentId: 'a' }).catch(error => ({ error: String(error && error.message) }));
  globalThis.ruyiTestClaude = ''; const config = await start();
  try {
    assert.match((await step({ ...config, claudePath: '' }, { id: 'sess_p', engineRoute: SERVICE })).error, /没有在这里用/);
    assert.doesNotMatch(String((await step({ ...config, claudePath: '' }, { id: 'sess_p', engineRoute: CLAUDE })).error), /没有在这里用/);
  } finally { globalThis.ruyiTestClaude = process.execPath; }
});

test('what earlier versions wrote into the folder of Claude Code is named, and taken out on a click only: roles go into the data, values become what they were, the rest stays', async () => {
  const claude = path.join(home, '.claude'), at = (...names) => path.join(claude, ...names), read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.mkdirSync(at('agents'), { recursive: true }); fs.writeFileSync(at('agents', 'reviewer.md'), '---\ndescription: mine\n---\n\nmine\n'); fs.writeFileSync(at('settings.json'), JSON.stringify({ permissions: { defaultMode: 'plan', allow: ['Read'] }, env: { MINE: '1' } }));
  settings({ permissionMode: 'acceptEdits', thinkingBudget: '4000' }); let config = await s.readConfig(); await s.syncClaudeCliSettings(config); await s.syncAgentRolesToClaude(work, config);   // as 3.4 did at every start
  config = await s.applyConfigPatch({ useClaudeCode: true }); assert.ok((await s.MigrationHooks.claudeLeftBehind()).roles.length > 5);
  const wanted = await s.MigrationHooks.takeClaudeLeftBehind(); assert.ok(wanted.left.roles.length > 5 && fs.existsSync(at('agents', 'coder.md')), 'while it is used nothing is taken');
  await s.applyConfigPatch({ useClaudeCode: false }); const found = await s.MigrationHooks.claudeLeftBehind();
  assert.deepEqual([found.settings, found.connectors, found.roles.includes('coder.md'), found.roles.includes('reviewer.md')], [['MAX_THINKING_TOKENS', 'permissions.defaultMode'], [], true, false]);
  const done = await s.MigrationHooks.takeClaudeLeftBehind();
  assert.deepEqual([done.left, fs.readdirSync(at('agents')), read(at('settings.json'))], [{ roles: [], settings: [], connectors: [] }, ['reviewer.md'], { permissions: { defaultMode: 'plan', allow: ['Read'] }, env: { MINE: '1' } }]);
  assert.deepEqual(fs.readdirSync(done.kept).sort(), [...found.roles].sort());
});

/* ── the page ── */
test('the menus of the page offer it to who uses it only, and Ctrl+K says what a choice changes', async () => {
  const page = openPage(), { offeredAgentCliIds, agentCliShown } = await page.load('agent-cli-registry.js'), { modelRows } = await page.load('model-choice.js'), { rankPalette } = await page.load('command-palette.js');
  assert.deepEqual([null, true, undefined, false].map(useClaudeCode => offeredAgentCliIds({ useClaudeCode })), [['claude'], ['claude'], ['claude'], []]);
  assert.equal(agentCliShown({ useClaudeCode: true }, 'kimi'), false);
  const t = (key, p = {}) => key + (p.engine ? `|${p.engine}|${p.model}` : ''), program = { providerId: '', model: '' };
  const rows = (useClaudeCode, session, now = program) => modelRows({ t, config: { useClaudeCode, activeProvider: 'svc', providers: [provider] }, session, models: [{ id: '', label: 'x' }, { id: 'opus' }], now, run() {} }).map(row => [row.label, row.hint]);
  assert.deepEqual(rows(false, null, { providerId: 'svc', model: 'one' }), [['palette.useForNew|Service|one', 'palette.current'], ['palette.useForNew|Service|two', '']]);
  assert.deepEqual(rows(false, { id: 'a', engineRoute: SERVICE }).map(row => row[0]), ['palette.useHere|Service|one', 'palette.useHere|Service|two']);
  assert.deepEqual(rows(true, { id: 'a', engineRoute: SERVICE }).map(row => row[0]).slice(0, 2), ['palette.useHere|Claude Code|palette.defaultModel', 'palette.useHere|Claude Code|opus']);
  assert.deepEqual(rows(false, { id: 'a', engineRoute: CLAUDE })[0], ['palette.useHere|Claude Code|palette.defaultModel', 'palette.current'], 'a thread that it answers can change its model there');
  const all = [{ group: 'settings', label: 'Models' }, { group: 'settings', label: 'Use the Claude Code of this computer', typed: true }];
  assert.deepEqual([rankPalette(all, '').length, rankPalette(all, 'claude code').map(row => row.label)], [1, ['Use the Claude Code of this computer']]);
});
test('every sentence that leaves Claude Code out has its twin, in both languages, and does leave it out', async () => {
  const { PLAIN_WORDS } = await openPage().load('claude-code-use.js');
  for (const lang of ['zh-CN', 'en-US']) {
    const words = JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', lang + '.json'), 'utf8'));
    for (const [key, plain] of Object.entries(PLAIN_WORDS)) {
      assert.ok(words[key] && words[plain], `${lang} ${key}`); if (key.startsWith('onboarding.')) continue;   // the small line that leads to it
      assert.doesNotMatch(words[plain], /claude|kimi|\bCLI\b|命令行引擎/i, `${lang} ${plain}`);
    }
  }
});
