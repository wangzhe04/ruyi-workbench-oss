'use strict';
// Startup detection, thread routes and explicit cleanup (src/13cc). All data lives in a disposable home.
const { test, after, beforeEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openPage } = require('../lib/page-dom');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-claude-use-')), home = path.join(root, 'home'), data = path.join(root, 'data'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); delete process.env.CLAUDE_CLI_PATH;
for (const dir of [home, data, work]) fs.mkdirSync(dir, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['MigrationHooks', 'normalizeConfig', 'readConfig', 'writeConfig', 'applyConfigPatch', 'createSession', 'loadSession', 'saveSession', 'applySessionMetaPatch',
  'sessionModelState', 'configForSessionEngineRoute', 'modelChoiceOf', 'newSessionEngineRoute', 'sessionEngineRouteFromConfig', 'rememberLastUsedEngineRoute', 'appendUsageLedger', 'syncClaudeCliSettings', 'syncAgentRolesToClaude', 'computeHealth', 'runClaudeSubAgentOnce', 'listSessions', 'flushUsageLedgerSync', 'invalidateSessionIndex'], { withEval: true });
// The program lies on this computer, for everybody here: that alone says nothing.
globalThis.ruyiTestClaude = process.execPath; s.__eval('globalThis.ruyiHandOver = syncMcpServersToClaude; detectClaudePath = () => globalThis.ruyiTestClaude; detectDesktopMcp = () => null; syncMcpServersToClaude = async () => {}');   // nothing is started here
after(async () => { try { await s.__eval('flushWorkbenchLogs()'); } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } });

const provider = { id: 'svc', label: 'Service', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'one', models: ['one', 'two'] };
const CLAUDE = { engine: 'agent', agentCliType: 'claude', model: '' }, KIMI = { engine: 'agent', agentCliType: 'kimi', model: '' }, SERVICE = { engine: 'openai', providerId: 'svc', model: 'one' };
const byClaude = (more = {}) => ({ role: 'assistant', content: 'yes', engine: 'claude', agentCliType: 'claude', agentCliLabel: 'Claude Code', model: '', source: 'claude-cli', exitCode: 0, ...more });
const byKimi = { role: 'assistant', content: 'yes', engine: 'claude', agentCliType: 'kimi', source: 'kimi-cli', exitCode: 0 }, notFound = { role: 'assistant', content: 'not found', source: 'fallback' }, said = { role: 'user', content: 'hello' };
// Sparse config without the switch.
let clock = Date.now();
function settings(keys = {}) {
  const file = path.join(data, 'config.json'), sparse = { ...s.normalizeConfig({ defaultWorkspace: work }).persisted, ...keys };
  delete sparse.useClaudeCode; sparse.configExplicitKeysV1 = [...new Set([...(sparse.configExplicitKeysV1 || []), ...Object.keys(keys)])];
  fs.writeFileSync(file, JSON.stringify(sparse)); clock += 5000; const later = new Date(clock); fs.utimesSync(file, later, later);
}
const thread = async (engineRoute, ...messages) => { const made = await s.createSession({ title: 't', cwd: work, messages }); if (engineRoute) made.engineRoute = engineRoute; else delete made.engineRoute; await s.saveSession(made); return made.id; };
const paid = async (engine, more = {}) => { s.appendUsageLedger({ sessionId: 'sess_gone', engine, provider: engine === 'claude' ? 'claude-cli' : 'svc', model: 'm', inTok: 9, outTok: 9, ...more }); s.flushUsageLedgerSync(); await new Promise(done => setTimeout(done, 30)); };
const start = async () => { await s.MigrationHooks.whoUsesClaudeCode(await s.readConfig()); await s.MigrationHooks.claudeCodeSought(); return s.readConfig(); };
const route = async id => (await s.loadSession(id)).engineRoute;
beforeEach(() => { for (const name of ['sessions', 'usage']) fs.rmSync(path.join(data, name), { recursive: true, force: true }); for (const name of ['sessions', 'usage']) fs.mkdirSync(path.join(data, name), { recursive: true }); fs.rmSync(path.join(home, '.claude'), { recursive: true, force: true }); settings(); });

/* ── who does not use it ── */
test('1 somebody new: no model is chosen, whatever is installed; and nothing is written into the folder of Claude Code', async () => {
  const config = await start();
  assert.deepEqual([config.useClaudeCode, s.modelChoiceOf(config), s.sessionModelState(config, null), s.newSessionEngineRoute(config, null, null, 'sess_n')], [false, '', 'none', null]);
  await s.syncClaudeCliSettings(config); await s.syncAgentRolesToClaude(work, config);
  assert.equal(fs.existsSync(path.join(home, '.claude')), false);
  const select = s.__eval('selectedAgentCli');
  try {
    s.__eval('selectedAgentCli = () => { throw Error("unexpected CLI lookup"); }');
    const { health, agentCliSearching } = await s.computeHealth(config, { desktopPending: true, waitForCli: false });
    assert.deepEqual([health.filter(item => /-cli$/.test(item.id)), agentCliSearching], [[], false]);
  } finally { s.__eval('fn => { selectedAgentCli = fn; }')(select); }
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
  // How long it thinks and further arguments were one setting for both programs, and stood on its page as well. The others were not.
  const both = { claudeThinkingEffort: 'high', extraClaudeArgs: ['--verbose'], lastUsedEngineRoute: KIMI }, kimi = { agentCliType: 'kimi', lastUsedEngineRoute: KIMI };
  for (const [keys, used] of [[{ ...kimi, claudeThinkingEffort: 'high' }, false], [{ ...kimi, extraClaudeArgs: ['--verbose'] }, false], [{ ...both, providers: [provider], activeProvider: 'svc' }, false], [{ ...kimi, modelsApiBase: 'https://ai.example/anthropic' }, true], [{ ...kimi, thinkingBudget: '4000' }, true]]) {
    settings(keys); assert.equal((await start()).useClaudeCode, used, JSON.stringify(keys));
  }
});
test('a start of it that failed, for example because nobody was signed in, proves no use, and the thread waits for a model like every other', async () => {
  const failed = byClaude({ exitCode: 1, content: 'Not logged in · Please run /login' }), id = await thread(CLAUDE, said, failed, said, byClaude({ source: 'aborted', exitCode: null, content: '' }));
  const old = 'sess_old2'; fs.writeFileSync(path.join(data, 'sessions', old + '.json'), JSON.stringify({ id: old, title: 'old', cwd: work, engineRoute: CLAUDE, messages: [said, failed] }));   // version 1
  let config = await start(); assert.equal(config.useClaudeCode, false);
  for (const one of [id, old]) assert.deepEqual([await route(one), s.sessionModelState(config, await s.loadSession(one))], [undefined, 'none'], one);
  config = await s.applyConfigPatch({ providers: [provider] }, { selectFirstChatProvider: true });
  for (const one of [id, old]) { const now = await s.loadSession(one); assert.deepEqual([s.sessionModelState(config, now), s.sessionEngineRouteFromConfig(s.configForSessionEngineRoute(config, now)).providerId], ['ready', 'svc'], one + ': the next sentence goes to the service'); }
  assert.equal(await route(await thread(null, said, failed)), undefined, 'nor is it read from such an answer when the thread is stored');
});

/* ── who uses it: nothing changes ── */
const asBefore = (config, where) => assert.deepEqual([config.useClaudeCode, config.activeProvider, s.modelChoiceOf(config), s.sessionModelState(config, null), s.sessionEngineRouteFromConfig(config)?.agentCliType], [true, '', 'claude-cli', 'ready', 'claude'], where);
test('3 only Claude Code, settings never touched', async () => { const id = await thread(CLAUDE, said, byClaude()); await paid('claude'); asBefore(await start()); assert.deepEqual(await route(id), CLAUDE); });
test('4 both: the default stays the service, and Claude Code is there', async () => {
  settings({ providers: [provider], activeProvider: 'svc' }); await paid('openai'); await paid('claude'); const config = await start();
  assert.deepEqual([config.useClaudeCode, s.modelChoiceOf(config)], [true, 'svc']);
});
test('5 all talks deleted: the ledger still knows', async () => { await paid('claude'); asBefore(await start()); });
for (const method of ['readdir', 'readFile']) test('uncached ledger retries after EBUSY in ' + method, async () => {
  await paid('claude');
  const cache = process.env.RUYI_USAGE_CACHE, original = fs.promises[method], usage = path.join(data, 'usage');
  process.env.RUYI_USAGE_CACHE = '0';
  try {
    fs.promises[method] = async (file, ...args) => {
      if (file === usage || path.dirname(file) === usage) throw Object.assign(Error('busy'), { code: 'EBUSY' });
      return original(file, ...args);
    };
    assert.equal((await start()).useClaudeCode, null);
    fs.promises[method] = original;
    asBefore(await start());
  } finally {
    fs.promises[method] = original;
    if (cache === undefined) delete process.env.RUYI_USAGE_CACHE; else process.env.RUYI_USAGE_CACHE = cache;
  }
});
test('adding a first service keeps an established Claude Code default', async () => {
  await paid('claude'); asBefore(await start());
  asBefore(await s.applyConfigPatch({ providers: [provider] }, { selectFirstChatProvider: true }));
});
test('a first explicit model from an open thread is remembered even when it enables Claude Code', async () => {
  const model = { ...CLAUDE, model: 'opus' };
  await start();
  await s.rememberLastUsedEngineRoute(model, null, { ifNoneChosen: true, chosen: true });
  const config = await s.readConfig();
  assert.equal(config.useClaudeCode, true);
  assert.deepEqual(config.lastUsedEngineRoute, model);
});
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

test('Ctrl+K default in an unanswered thread survives changing the main model back to a provider', async () => {
  settings({ providers: [provider], activeProvider: 'svc', lastUsedEngineRoute: SERVICE });
  const id = await thread(SERVICE), selected = await s.loadSession(id);
  selected.engineRoute = CLAUDE;
  await s.saveSession(selected);
  settings({ providers: [provider], activeProvider: 'claude-cli', lastUsedEngineRoute: CLAUDE });
  const changed = await s.applyConfigPatch({ activeProvider: 'svc' });
  assert.deepEqual([changed.useClaudeCode, changed.lastUsedEngineRoute], [null, SERVICE]);
  const config = await start(), session = await s.loadSession(id);
  assert.deepEqual([config.useClaudeCode, config.activeProvider, session.engineRoute, session.engineRouteScope,
    s.modelChoiceOf(s.configForSessionEngineRoute(config, session))], [true, 'svc', CLAUDE, undefined, 'claude-cli']);
});
for (const [history, message] of [['a Kimi answer', byKimi], ['a failed launch', byClaude({ exitCode: 1 })]]) {
  test('Ctrl+K default survives a switch back to a provider after ' + history, async () => {
    settings({ providers: [provider], activeProvider: 'svc', lastUsedEngineRoute: SERVICE });
    const id = await thread(CLAUDE, said, message);
    const config = await start(), session = await s.loadSession(id);
    assert.deepEqual([session.engineRoute, session.engineRouteScope, s.modelChoiceOf(s.configForSessionEngineRoute(config, session))],
      [CLAUDE, undefined, 'claude-cli']);
    assert.deepEqual([config.useClaudeCode, config.activeProvider, config.lastUsedEngineRoute], [true, 'svc', SERVICE]);
  });
}
test('the session list identifies Claude Code routes after the switch is off', async () => {
  settings({ providers: [provider], activeProvider: 'svc' });
  const id = await thread(CLAUDE, said, byClaude()), other = await thread(SERVICE);
  await start(); await s.applyConfigPatch({ useClaudeCode: false });
  await s.invalidateSessionIndex();
  for (let i = 0; i < 2; i++) {
    const list = await s.listSessions();
    assert.deepEqual(list.filter(row => row.usesClaudeCode).map(row => row.id), [id]);
    assert.ok(list.some(row => row.id === other));
  }
});
test('chosen by its name before the update, in a thread that has no answer yet: it stays with it, and no word of it goes to another service', async () => {
  const byService = { role: 'assistant', content: 'x', engine: 'openai', providerId: 'svc' }, failed = byClaude({ exitCode: 1 }), on = { providers: [provider], activeProvider: 'svc', lastUsedEngineRoute: SERVICE };
  const people = { 'in the menu of the thread': [CLAUDE, 'thread'], 'its start failed': [CLAUDE, 'thread', said, failed], 'a model of it': [{ ...CLAUDE, model: 'opus' }, ''], 'after a service had answered there': [CLAUDE, '', said, byService], 'and its start failed': [CLAUDE, '', said, byService, said, failed] };
  for (const [name, [kept, scope, ...messages]] of Object.entries(people)) {
    settings(on); const id = await thread(kept, ...messages), made = await s.loadSession(id); if (scope) { made.engineRouteScope = scope; await s.saveSession(made); }
    const config = await start(), now = await s.loadSession(id); assert.deepEqual([config.useClaudeCode, now.engineRoute, now.engineRouteScope || ''], [true, kept, scope], name);
    assert.equal(s.modelChoiceOf(s.configForSessionEngineRoute(config, now)), 'claude-cli', name); assert.equal(config.activeProvider, 'svc', name + ': the default stays the service');
    for (const file of [id + '.json', id + '.messages.ndjson']) fs.rmSync(path.join(data, 'sessions', file), { force: true }); await s.invalidateSessionIndex();
  }
});
test('chosen as the main model before the update, when an empty value said that: it stays the default, no service takes its place', async () => {
  const set = { providers: [provider], lastUsedEngineRoute: CLAUDE };
  for (const [name, keys] of [['back from a service', { ...set, activeProvider: '' }], ['back from Kimi Code', { ...set, agentCliType: 'claude' }], ['a model of it, in some thread', { ...set, lastUsedEngineRoute: { ...CLAUDE, model: 'opus' } }]]) {
    settings(keys); const config = await start(); assert.deepEqual([config.useClaudeCode, config.activeProvider, s.modelChoiceOf(config), s.sessionModelState(config, null)], [true, '', 'claude-cli', 'ready'], name);
  }
});

/* ── what cannot be known, and what is chosen ── */
test('what cannot be read proves nothing: everything stays as it was, and the next start looks again', async () => {
  await thread(CLAUDE, said, notFound); s.__eval('globalThis.ruyiReadFile = fsp.readFile; fsp.readFile = async (file, ...rest) => { if (/ndjson$/.test(String(file))) throw Object.assign(new Error("busy"), { code: "EBUSY" }); return globalThis.ruyiReadFile(file, ...rest); }');
  try { await start(); } finally { s.__eval('fsp.readFile = globalThis.ruyiReadFile'); }
  const config = await s.readConfig(); assert.deepEqual([config.useClaudeCode, s.sessionModelState(config, null)], [null, 'ready']);
  assert.equal((await start()).useClaudeCode, false);
});
test('startup reads the same heads and message records as the thread view', async () => {
  const head = path.join(data, 'sessions', 'sess_bom.json');
  fs.writeFileSync(head, '\uFEFF' + JSON.stringify({ id: 'sess_bom', engineRoute: CLAUDE, engineRouteScope: 'thread', messages: [] }));
  asBefore(await start(), 'a chosen route in a head with a byte order mark');
  fs.rmSync(head); settings();
  await thread(SERVICE, said, notFound);
  const read = s.__eval('readSessionBodyFile');
  try {
    s.__eval('readSessionBodyFile = async () => ({ locked: true })');
    await start();
    assert.equal((await s.readConfig()).useClaudeCode, null, 'locked records cannot rule out use');
    globalThis.ruyiDecoded = [said, byClaude()];
    s.__eval('readSessionBodyFile = async () => ({ entries: globalThis.ruyiDecoded, encoded: true })');
    asBefore(await start(), 'an answer in decoded records');
  } finally { s.__eval('fn => { readSessionBodyFile = fn; }')(read); delete globalThis.ruyiDecoded; }
});
test('a message beyond the committed count is ignored just as it is when opening a thread', async () => {
  const id = await thread(CLAUDE, said, notFound);
  fs.appendFileSync(path.join(data, 'sessions', id + '.messages.ndjson'), JSON.stringify(byClaude()) + '\n');
  assert.equal((await start()).useClaudeCode, false);
  assert.equal((await s.loadSession(id)).messages.length, 2);
});
test('if one head cannot be updated, startup retries the unfinished change', async () => {
  const ids = [await thread(CLAUDE, said, notFound), await thread(CLAUDE, said, notFound)];
  const write = s.__eval('writeSessionHead'); let writes = 0;
  s.__eval('fn => { writeSessionHead = fn; }')((...args) => {
    if (++writes === 2) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return write(...args);
  });
  try { await start(); }
  finally { s.__eval('fn => { writeSessionHead = fn; }')(write); }
  assert.equal(writes, 2);
  assert.equal((await s.readConfig()).useClaudeCode, null, 'do not record completion after a failed write');
  const config = await start();
  for (const id of ids) assert.equal(s.sessionModelState(config, await s.loadSession(id)), 'none');
  const news = s.__eval('eventStreamRing').filter(frame => frame.event === 'thread.choices' && ids.includes(frame.data.sessionId));
  assert.deepEqual(news.map(frame => frame.data.engineRoute), [null, null], 'open windows release both automatic routes');
});
test('an early send waits for the chosen route before admission', async () => {
  const id = await thread(CLAUDE, said, notFound);
  const list = fs.promises.readdir, admit = s.__eval('SessionExecutionHooks.admitModel');
  let resume;
  const held = new Promise(resolve => { resume = resolve; });
  fs.promises.readdir = async (...args) => { if (/inThreads/.test(new Error().stack)) await held; return list(...args); };
  s.__eval('SessionExecutionHooks.admitModel = async ({session, config}) => { throw new Error(sessionModelState(config, session)); }');
  try {
    assert.equal(await s.MigrationHooks.whoUsesClaudeCode(await s.readConfig()), null);
    const sent = s.__eval('runSessionTurn')({ sessionId: id, message: 'hello' }).catch(error => error.message);
    resume(); await s.MigrationHooks.claudeCodeSought();
    assert.equal(await sent, 'none');
  } finally {
    resume(); fs.promises.readdir = list; s.__eval('fn => { SessionExecutionHooks.admitModel = fn; }')(admit);
  }
});
test('an empty default, sent by a script, means that none is chosen; together with the kind of program it is a page of an earlier version that chooses Claude Code', async () => {
  settings({ providers: [provider], activeProvider: 'svc' }); await start(); let config = await s.applyConfigPatch({ activeProvider: '' });
  assert.deepEqual([config.useClaudeCode, config.activeProvider, s.modelChoiceOf(config)], [false, '', '']);
  await s.applyConfigPatch({ activeProvider: 'svc' }); config = await s.applyConfigPatch({ activeProvider: '', agentCliType: 'claude', model: 'opus' }); assert.deepEqual([config.useClaudeCode, config.activeProvider, config.model], [true, 'claude-cli', 'opus']);
});
// The search is held where it lists the threads, for as long as the test wants: no clock.
test('while it is still being looked for nothing goes into its folder and a new thread is not made for it; the end of the search settles it', async () => {
  const slowly = async used => {
    settings({ permissionMode: 'acceptEdits' }); fs.rmSync(path.join(home, '.claude'), { recursive: true, force: true }); globalThis.ruyiHanded = [];
    s.__eval('globalThis.ruyiWas = [fsp.readdir, syncMcpServersToClaudeNow]; globalThis.ruyiHeld = new Promise(go => { globalThis.ruyiGoOn = go; }); fsp.readdir = async (...args) => { if (/inThreads/.test(new Error().stack)) await globalThis.ruyiHeld; return globalThis.ruyiWas[0](...args); }; syncMcpServersToClaudeNow = async config => { globalThis.ruyiHanded.push(config.useClaudeCode); }');
    try {
      assert.equal(await s.MigrationHooks.whoUsesClaudeCode(await s.readConfig()), null, 'the start goes on');
      let config = await s.readConfig(); await s.syncClaudeCliSettings(config); await s.syncAgentRolesToClaude(work, config); const handing = globalThis.ruyiHandOver(config); config = await s.applyConfigPatch({ permissionMode: 'plan' });
      const id = (await s.createSession({ title: 'early', cwd: work })).id; assert.deepEqual([config.useClaudeCode, fs.existsSync(path.join(home, '.claude')), globalThis.ruyiHanded, await route(id)], [null, false, [], undefined], 'neither by the start nor by a save, and a thread made now names nobody');
      const adding = used && s.applyConfigPatch({ providers: [provider] }, { selectFirstChatProvider: true });
      const ended = s.MigrationHooks.claudeCodeSought(); globalThis.ruyiGoOn(); await ended; await handing; assert.equal(s.MigrationHooks.claudeCodeSought(), null);
      if (adding) assert.equal((await adding).activeProvider, '', 'the first service waits for the existing Claude Code choice');
      config = await s.readConfig(); assert.deepEqual([config.useClaudeCode, globalThis.ruyiHanded, s.sessionModelState(config, await s.loadSession(id))], [used, [used], used ? 'ready' : 'none']);
    } finally { globalThis.ruyiGoOn(); s.__eval('[fsp.readdir, syncMcpServersToClaudeNow] = globalThis.ruyiWas'); }
  };
  await slowly(false); const answered = await thread(CLAUDE, said, byClaude()); await slowly(true); assert.deepEqual(await route(answered), CLAUDE);
});
test('chosen by its name in a thread while it is still being looked for: it stays', async () => {
  settings({ lastUsedEngineRoute: CLAUDE }); const id = await thread(CLAUDE, said, notFound), other = await thread(CLAUDE, said, notFound);
  s.__eval('globalThis.ruyiWas = changeSessionHead; globalThis.ruyiHeld = new Promise(go => { globalThis.ruyiGoOn = go; }); changeSessionHead = async (...args) => { await globalThis.ruyiHeld; return globalThis.ruyiWas(...args); }');
  try {
    assert.equal(await s.MigrationHooks.whoUsesClaudeCode(await s.readConfig()), null); const ended = s.MigrationHooks.claudeCodeSought();
    const open = await s.loadSession(id); s.applySessionMetaPatch(open, { engineRoute: CLAUDE, engineRouteScope: 'thread' }); await s.saveSession(open);
    for (let n = 0; n < 100 && (await s.readConfig()).useClaudeCode !== true; n++) await new Promise(done => setTimeout(done, 20));
    globalThis.ruyiGoOn(); await ended; assert.deepEqual([(await s.readConfig()).useClaudeCode, await route(id), await route(other)], [true, CLAUDE, undefined]);
  } finally { globalThis.ruyiGoOn(); s.__eval('changeSessionHead = globalThis.ruyiWas'); }
});
test('a first start on a slow computer: the real server writes nothing into the folder of Claude Code for somebody new, and as ever for who uses it; the page is told to ask again', async () => {
  const { spawn } = require('node:child_process'), { killOwnTree } = require('../lib/kill-own-tree'), { getFreePort } = require('../free-port.js'), slow = path.join(root, 'slow.js'), wait = ms => new Promise(done => setTimeout(done, ms));
  fs.writeFileSync(slow, `const fs = require('fs'), was = fs.promises.readdir; fs.promises.readdir = async (...args) => { if (/inThreads/.test(new Error().stack)) while (!fs.existsSync(process.env.RUYI_HOME + '/go-on')) await new Promise(done => setTimeout(done, 20)); return was.apply(fs.promises, args); };`);
  const first = async (name, answers) => {
    const at = path.join(root, name), its = path.join(at, 'data'), agents = path.join(at, '.claude', 'agents'), env = { ...require('../lib/release-checks').releaseEnvironment(at, its), NODE_OPTIONS: `--require "${slow.replace(/\\/g, '/')}"`, RUYI_BUNDLED_COMPONENTS: '0', CLAUDE_CLI_PATH: '', WCW_FAKE_CLAUDE: '' };
    if (answers) { fs.mkdirSync(path.join(its, 'sessions'), { recursive: true }); fs.writeFileSync(path.join(its, 'config.json'), JSON.stringify(s.normalizeConfig({ defaultWorkspace: work }).persisted)); fs.writeFileSync(path.join(its, 'sessions', 'sess_old1.json'), JSON.stringify({ id: 'sess_old1', title: 'old', messages: [said, byClaude()] })); }
    const port = await getFreePort(), child = spawn(process.execPath, [path.join(__dirname, '../../ruyi-workbench/app/server.js'), 'serve', '--port', String(port)], { env, windowsHide: true, stdio: 'ignore' });
    const status = async () => { for (let n = 0; n < 1200; n++) { const now = await fetch(`http://127.0.0.1:${port}/api/status`).then(answer => answer.json()).catch(() => null); if (now?.config) return now; await wait(50); } throw new Error('no answer'); };
    try {
      let now = await status(); await wait(700); const early = [now.config.useClaudeCode, now.agentCliSearching, fs.existsSync(path.join(at, '.claude'))];
      fs.writeFileSync(path.join(its, 'go-on'), ''); for (let n = 0; n < 600 && typeof (now = await status()).config.useClaudeCode !== 'boolean'; n++) await wait(20);
      for (let n = 0; n < 600 && answers && !(fs.existsSync(agents) && fs.readdirSync(agents).length > 5); n++) await wait(20); if (!answers) await wait(700);
      return [early, now.config.useClaudeCode, fs.existsSync(path.join(at, '.claude')), fs.existsSync(agents)];
    } finally { const gone = new Promise(done => child.once('exit', done)); killOwnTree(child); await gone; }
  };
  assert.deepEqual(await Promise.all([first('somebody-new', false), first('a-user', true)]), [[[null, true, false], false, false, false], [[null, true, false], true, true, true]]);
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
test('an existing Claude Code thread can still start a team with the switch off', async () => {
  await start();
  const sessionId = await thread(CLAUDE, said, byClaude());
  const saved = s.__eval('[resolveOrchestrateNodes, existsExecutableAsync]');
  try {
    s.__eval('existsExecutableAsync = async () => true; resolveOrchestrateNodes = async () => ({ error: "reached node selection" })');
    const reply = await s.__eval('cliAgentLaunchService')({ sessionId });
    assert.equal(JSON.parse(reply.body).error.message, 'reached node selection');
  } finally { s.__eval('saved => { [resolveOrchestrateNodes, existsExecutableAsync] = saved; }')(saved); }
});
test('a step of a team that names it does not begin where it is not used; in a thread that it answers it does', async () => {
  const step = (config, parentSession) => s.runClaudeSubAgentOnce({ parentSession, task: 'x', config, toolTier: 'read', cwd: work, subagentId: 'a' }).catch(error => ({ error: String(error && error.message) }));
  globalThis.ruyiTestClaude = ''; const config = await start();
  try {
    assert.match((await step({ ...config, claudePath: '' }, { id: 'sess_p', engineRoute: SERVICE })).error, /没有在这里用/);
    assert.doesNotMatch(String((await step({ ...config, claudePath: '' }, { id: 'sess_p', engineRoute: CLAUDE })).error), /没有在这里用/);
    assert.doesNotMatch(String((await step({ ...config, claudePath: '' }, { id: 'sess_p', messages: [byClaude()] })).error), /没有在这里用/);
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
  fs.writeFileSync(at('settings.json'), JSON.stringify({ ...read(at('settings.json')), appendSystemPrompt: 'mine' }));
  const done = await s.MigrationHooks.takeClaudeLeftBehind();
  assert.deepEqual([done.left, fs.readdirSync(at('agents')), read(at('settings.json'))], [{ roles: [], settings: [], connectors: [] }, ['reviewer.md'], { permissions: { defaultMode: 'plan', allow: ['Read'] }, env: { MINE: '1' }, appendSystemPrompt: 'mine' }]);
  assert.deepEqual(fs.readdirSync(done.kept).sort(), [...found.roles].sort());
});

test('only explicit cleanup attempts to remove a marked desktop connector', async () => {
  const config = await start(), id = s.__eval('DESKTOP_MCP_SERVER_ID'), entry = { command: 'fixture' };
  const saved = s.__eval('[claudeUserMcpServers, claudeHandoverMarks, existsExecutableAsync]');
  let checks = 0;
  try {
    s.__eval('fn => { claudeUserMcpServers = fn; }')(async () => ({ file: 'fixture', servers: { [id]: entry } }));
    const mark = s.__eval('claudeHandoverMark')(entry);
    s.__eval('fn => { claudeHandoverMarks = fn; }')(async () => ({ [id]: mark }));
    s.__eval('fn => { existsExecutableAsync = fn; }')(async () => { checks++; return false; });
    await globalThis.ruyiHandOver(config);
    assert.equal(checks, 0);
    const { left } = await s.MigrationHooks.takeClaudeLeftBehind();
    assert.equal(checks, 1, 'check for the program before removing this connector');
    assert.deepEqual(left.connectors, [id], 'the program is unavailable, so the entry is still listed');
  } finally { s.__eval('saved => { [claudeUserMcpServers, claudeHandoverMarks, existsExecutableAsync] = saved; }')(saved); }
});

test('cleanup leaves a role alone if its managed marker was removed during the copy', async () => {
  await start(); await s.applyConfigPatch({ useClaudeCode: true }); await s.applyConfigPatch({ useClaudeCode: false });
  const file = path.join(home, '.claude', 'agents', 'coder.md'), copy = fs.promises.copyFile;
  fs.promises.copyFile = async (from, ...rest) => {
    await copy(from, ...rest);
    if (from === file) fs.writeFileSync(file, 'edited');
  };
  try { await s.MigrationHooks.takeClaudeLeftBehind(); } finally { fs.promises.copyFile = copy; }
  assert.equal(fs.readFileSync(file, 'utf8'), 'edited');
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
  const all = [{ group: 'settings', label: 'Settings · Models' }, { group: 'settings', label: 'Settings · Use Claude Code on this computer', typed: 'claude' }];
  assert.deepEqual([rankPalette(all, '').length, rankPalette(all, 'settings').length, rankPalette(all, 'Claude Code').map(row => row.label)], [1, 1, [all[1].label]]);
});
test('new look: "Claude Code decides" stands beside its own threads only, not beside one of a program that is not started any more, nor where nobody is chosen', async () => {
  const page = openPage(); page.document.documentElement.setAttribute('data-look', 'next');
  const { judgesItself, permissionHintKey, permissionLabelKey } = await page.load('steward-chips.js'), says = route => [judgesItself('auto', route), permissionLabelKey('auto', route), permissionHintKey('auto', route)];
  assert.deepEqual(says(CLAUDE), [true, 'look.rights.auto.self', 'look.rights.auto.self.hint']);
  for (const route of [KIMI, SERVICE, { engine: 'none', model: '' }, null]) assert.deepEqual(says(route), [false, 'stewardShell.permission.auto.label', 'stewardShell.permission.auto.hint'], JSON.stringify(route));
});
test('a second folder: "Claude Code uses it from your next message on" is said in its own threads only', async () => {
  const { agentCliMeta } = await openPage().load('agent-cli-registry.js'), { appWiring } = require('../lib/app-wiring');
  const says = meta => appWiring('createSecondFolder', { $: () => null, agentCliMeta, currentEngineMeta: () => meta, isProviderMode: () => meta.engine === 'openai' }).isClaude();
  assert.deepEqual([{ engine: 'claude', agentCliType: 'claude' }, { engine: 'claude', agentCliType: 'kimi' }, { engine: 'none', model: '' }, { engine: 'openai', providerId: 'svc' }].map(says), [true, false, false, false]);
});
test('second folder warnings follow the current thread even with Claude Code off for new threads', async () => {
  const folder = { state: 'ok', edit: true, name: 'outer', path: 'C:/outer' };
  const page = openPage({ api: () => ({ folder }) }), host = page.add('div', 'secondFolderLine');
  const { setLocale, t } = await page.load('i18n.js'); await setLocale('en-US');
  const { state } = await page.load('state.js'), { createSecondFolder } = await page.load('second-folder.js');
  page.document.documentElement.setAttribute('data-claude-code', 'off');
  state.currentSession = { id: 'sess_outer', engineRoute: SERVICE };
  const line = createSecondFolder({ host, isClaude: () => state.currentSession.engineRoute === CLAUDE });
  const warnings = [], { closePopover } = await page.load('popover.js');
  for (const route of [SERVICE, CLAUDE, SERVICE]) {
    state.currentSession.engineRoute = route;
    await line.refresh();
    host.querySelector('.folder-name').click();
    warnings.push(page.document.querySelector('.wp-pop').textContent.includes(t('secondFolder.claudeBeside')));
    closePopover();
  }
  assert.deepEqual(warnings, [false, true, false]);
  // The own folder lies in a read only one: Claude Code is held there like everybody (05a), so nothing is said of it.
  Object.assign(folder, { state: 'inside', edit: false, held: true }); state.currentSession.engineRoute = CLAUDE; await line.refresh();
  assert.equal(host.querySelector('.folder-caution').textContent, t('secondFolder.insideRead', { name: 'outer' }));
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
