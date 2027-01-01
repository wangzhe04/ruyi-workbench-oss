'use strict';
// "No model is chosen" and threads of a program that is not started any more (plan 167, 引1): what the server says about a thread and what
// the page says about it are the same; every turn without a model stops at one place, before anything is registered; whoever has nobody
// in front of him leaves one card; and a choice settles it. Invented home, no program, no service.
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { openPage } = require('../lib/page-dom');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-model-choice-')), home = path.join(root, 'home'), data = path.join(root, 'data'), work = path.join(root, 'work');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); for (const dir of [home, data, work]) fs.mkdirSync(dir, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['sessionModelState', 'configForSessionEngineRoute', 'modelChoiceOf', 'sessionEngineRouteFromConfig', 'newSessionEngineRoute',
  'normalizeConfig', 'readConfig', 'writeConfig', 'applyConfigPatch', 'createSession', 'saveSession', 'loadSession', 'applySessionMetaPatch', 'runSessionTurn', 'SessionExecutionHooks', 'readInterventions', 'markInterruptedInterventions',
  'decideIntervention', 'inferSessionEngineRoute', 'draftProviderOf', 'stewardResolveRoute', 'stewardEnsureOpenAiRoute', 'schedulerPrepareThread', 'claudeProviderTailSince', 'SCHEDULER_NOTICE_TEXT', 'stewardImplConfigSet', 'stewardImplDecide', 'runAgentExternalCompact', 'activeChildren'], { withEval: true });
// Whether Claude Code is on this computer is for the test to say: GitHub's computers have none.
globalThis.ruyiTestClaude = process.execPath; s.__eval('detectClaudePath = () => globalThis.ruyiTestClaude');
after(async () => { try { await s.__eval('flushWorkbenchLogs()'); } finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } });

const provider = { id: 'svc', label: 'Service', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'one', models: ['one', 'two'] };
const KIMI = { engine: 'agent', agentCliType: 'kimi', model: 'kimi-code/k3' }, CLAUDE = { engine: 'agent', agentCliType: 'claude', model: 'sonnet' }, SERVICE = { engine: 'openai', providerId: 'svc', model: 'two' };
const SETTINGS = [];
for (const activeProvider of ['', 'claude-cli', 'svc']) for (const agentCliType of ['claude', 'kimi']) for (const newThreadEngine of ['last', 'global']) for (const lastUsedEngineRoute of [null, KIMI, CLAUDE, SERVICE, { ...SERVICE, providerId: 'gone' }])
  for (const useClaudeCode of [null, true, false]) SETTINGS.push({ activeProvider, agentCliType, newThreadEngine, lastUsedEngineRoute, useClaudeCode, model: '', providers: [provider] });
// Fixed to one model (4.0): whatever was used last says nothing then.
for (const activeProvider of ['', 'claude-cli', 'svc']) for (const agentCliType of ['claude', 'kimi']) for (const newThreadRoute of [null, KIMI, CLAUDE, SERVICE, { ...SERVICE, providerId: 'gone' }]) for (const lastUsedEngineRoute of [null, KIMI, SERVICE])
  for (const useClaudeCode of [null, true, false]) SETTINGS.push({ activeProvider, agentCliType, newThreadEngine: 'fixed', newThreadRoute, lastUsedEngineRoute, useClaudeCode, model: '', providers: [provider] });
const said = (...messages) => ({ id: 'sess_x', messages }), FAILED = { role: 'assistant', engine: 'claude', agentCliType: 'claude', source: 'claude-cli', exitCode: 1, content: 'Not logged in' };
const THREADS = { new: null, 'without a route': said(), kimi: { ...said(), engineRoute: KIMI }, claude: { ...said(), engineRoute: CLAUDE }, service: { ...said(), engineRoute: SERVICE },
  'older, of Kimi': said({ role: 'user', content: 'x' }, { role: 'assistant', engine: 'claude', agentCliType: 'kimi', content: 'y' }), 'older, of Claude Code': said({ role: 'assistant', engine: 'claude', content: 'y' }),
  'older, of a service': said({ role: 'assistant', providerId: 'svc', model: 'one', content: 'y' }), 'older, a start of Claude Code that failed': said(FAILED), 'older, stopped before a word': said({ ...FAILED, source: 'aborted', exitCode: null, content: ' ' }) };

test('the page and the server say the same about every thread and every setting', async () => {
  const page = openPage(), { modelStateOf } = await page.load('model-choice.js'), { resolveEngineRoute } = await page.load('steward-chips.js'), seen = {};
  // As they are written, as the page receives them, with the service removed again, and with "new threads follow the settings" switched on afterwards.
  const read = raw => s.normalizeConfig(raw).config, grid = SETTINGS.flatMap(raw => [raw, read(raw), { ...read(raw), providers: [] }, { ...read(raw), newThreadEngine: 'global' }]);
  for (const settings of grid) for (const [name, thread] of Object.entries(THREADS)) {
    const where = `${name}, ${JSON.stringify(settings)}`, state = s.sessionModelState(settings, thread);
    assert.equal(modelStateOf(thread, settings), state, where); (seen[state] ||= new Set()).add(name);
    // What a turn would be given says the same, whoever reads it; and what the page names is what would answer.
    const given = s.configForSessionEngineRoute(settings, thread), route = s.sessionEngineRouteFromConfig(given);
    assert.equal(s.modelChoiceOf(given) === '', state !== 'ready', where);
    if (state !== 'ready') assert.deepEqual([given.activeProvider, route], ['', null], where);   // because its program is retired, or because nobody uses Claude Code here
    if (state !== 'ready') assert.ok(given.agentCliType === 'kimi' || settings.useClaudeCode === false, where);
    if (name.startsWith('older')) continue;   // the menus go by the stored route, which such a thread gets with its next turn
    const shown = resolveEngineRoute(thread, settings);
    if (state === 'none') assert.equal(shown.engine, 'none', where);
    else if (state === 'ready') assert.deepEqual([shown.engine, shown.providerId || shown.agentCliType], [route.engine, route.providerId || route.agentCliType], where);
    else assert.deepEqual([shown.engine, shown.agentCliType], ['agent', 'kimi'], 'it keeps the name of its program: ' + where);
  }
  assert.deepEqual([[...seen.retired].sort(), [...seen.none].sort()], [['kimi', 'older, of Kimi'], ['new', 'older, a start of Claude Code that failed', 'older, stopped before a word', 'without a route']]);
});

test('a thread without a route goes where new threads go: the last choice before what the settings give by default', async () => {
  const page = openPage(), { unroutedRoute } = await page.load('model-choice.js');
  // Settings never touched (they give Claude Code), Kimi Code only picked in threads; a thread was made then. Later a service is chosen elsewhere.
  const before = { activeProvider: '', agentCliType: 'claude', newThreadEngine: 'last', lastUsedEngineRoute: KIMI, model: '', providers: [provider] };
  assert.equal(s.sessionModelState(before, said()), 'none');
  for (const [last, engine, who] of [[SERVICE, 'openai', 'svc'], [CLAUDE, 'agent', 'claude']]) for (const activeProvider of ['', 'claude-cli', 'svc']) {
    const now = { ...before, activeProvider, lastUsedEngineRoute: last }, where = `${activeProvider || 'empty'}, last ${who}`;
    const given = s.sessionEngineRouteFromConfig(s.configForSessionEngineRoute(now, said()));
    assert.deepEqual([given.engine, given.providerId || given.agentCliType], [engine, who], where);
    assert.deepEqual([unroutedRoute(now).engine, unroutedRoute(now).providerId || unroutedRoute(now).agentCliType], [engine, who], where);
  }
  // What a draft of such a thread sends goes to the same service, not to the default.
  const other = { ...provider, id: 'other' }, drafted = s.draftProviderOf({ ...before, activeProvider: 'other', providers: [provider, other], lastUsedEngineRoute: SERVICE }, said());
  assert.equal(drafted.provider.id, 'svc');
});

test('a start of Claude Code that brought no answer says nothing about who answers either: the answer before it does', async () => {
  const page = openPage(), { threadRouteOf } = await page.load('model-choice.js'), who = route => route && (route.providerId || route.agentCliType);
  const service = { role: 'assistant', providerId: 'svc', model: 'one', content: 'y' }, claude = { ...FAILED, exitCode: 0, content: 'y' }, halted = { ...FAILED, source: 'aborted', exitCode: null }, kimi = { ...FAILED, agentCliType: 'kimi', source: 'kimi-cli' };
  for (const [name, messages, expected] of [['nothing before it', [FAILED], null], ['not even its type', [{ role: 'assistant', source: 'claude-cli', exitCode: 1, content: '' }], null], ['stopped without a word', [{ ...halted, content: '' }], null], ['stopped in the middle', [{ ...halted, content: 'half' }], 'claude'],
    ['after a service', [service, FAILED], 'svc'], ['after an answer of its own', [service, claude, FAILED], 'claude'], ['an exit that was never noted', [{ ...FAILED, exitCode: undefined }], 'claude'], ['a failed one of Kimi Code', [kimi], 'kimi'],
    ['its type without an engine', [{ role: 'assistant', agentCliType: 'claude', exitCode: 1, content: '' }], null], ['Kimi Code by the source only', [{ role: 'assistant', engine: 'claude', source: 'kimi-acp', exitCode: 1, content: '' }], 'kimi']]) {
    assert.deepEqual([who(s.inferSessionEngineRoute(said(...messages))), who(threadRouteOf(said(...messages)))], [expected, expected], name);
  }
});

test('new tasks fixed to one model: that one, whatever a thread has used since; gone with its service', async () => {
  const other = { ...provider, id: 'other', model: 'three' }, fixed = { engine: 'openai', providerId: 'svc', model: 'two' }, last = { engine: 'openai', providerId: 'other', model: 'three' };
  const base = { activeProvider: 'other', newThreadEngine: 'fixed', newThreadRoute: fixed, lastUsedEngineRoute: last, providers: [provider, other] }, read = raw => s.normalizeConfig(raw).config;
  assert.deepEqual(s.newSessionEngineRoute(read(base), null, null, 'sess_n'), fixed);
  assert.deepEqual(s.inferSessionEngineRoute({ engineRoute: s.sessionEngineRouteFromConfig(s.configForSessionEngineRoute(read(base), said())) }), fixed, 'a thread without a route');
  const gone = read({ ...base, providers: [other] }); assert.deepEqual([gone.newThreadEngine, gone.newThreadRoute], ['last', null]); assert.deepEqual(s.newSessionEngineRoute(gone, null, null, 'sess_n'), last);
  for (const [what, raw] of [['no model', { newThreadRoute: null }], ['a retired program', { newThreadRoute: KIMI }], ['Claude Code put away', { newThreadRoute: CLAUDE, useClaudeCode: false }], ['a word nobody knows', { newThreadEngine: 'always', newThreadRoute: null }]]) assert.equal(read({ ...base, ...raw }).newThreadEngine, 'last', what);
  assert.equal(read({ ...base, newThreadEngine: 'global' }).newThreadRoute, null, 'it does not stay behind');
  const page = openPage(), { newTaskPatch } = await page.load('model-choice.js');
  for (const [mode, always, key] of [['last', false, 'lastUsedEngineRoute'], ['last', true, 'newThreadRoute'], ['fixed', false, 'newThreadRoute'], ['global', false, 'newThreadRoute']]) {
    const patch = newTaskPatch({ activeProvider: 'other', newThreadEngine: mode }, fixed, always); assert.deepEqual([patch[key], Object.hasOwn(patch, 'activeProvider')], [fixed, false], mode);
    await s.writeConfig(read({ ...base, newThreadEngine: mode, newThreadRoute: mode === 'fixed' ? fixed : null })); const next = await s.applyConfigPatch(patch); assert.deepEqual([next.activeProvider, s.newSessionEngineRoute(next, null, null, 'sess_n')], ['other', fixed], 'the model for the background stays: ' + mode);
  }
  assert.equal(newTaskPatch({ activeProvider: '', useClaudeCode: false }, fixed), null, 'nobody has chosen anything yet: one choice for both');
});

test('the model for work in the background says nothing about new tasks, unless they are the same by choice', async () => {
  const other = { ...provider, id: 'other', model: 'three' }, last = { engine: 'openai', providerId: 'other', model: 'three' }, set = { activeProvider: 'svc', providerChange: { id: 'svc', fields: { model: 'two' } } };
  const from = async (raw, patch) => { await s.writeConfig(s.normalizeConfig({ activeProvider: 'other', newThreadEngine: 'last', lastUsedEngineRoute: last, providers: [provider, other], ...raw }).config);
    const next = await s.applyConfigPatch(patch); assert.ok(!Object.hasOwn(next, 'backgroundOnly')); return [next.activeProvider, s.newSessionEngineRoute(next, null, null, 'sess_n').providerId]; };
  assert.deepEqual(await from({}, { ...set, backgroundOnly: true }), ['svc', 'other']);
  assert.deepEqual(await from({}, set), ['svc', 'svc'], 'the old look: one model for both');
  assert.deepEqual(await from({ newThreadEngine: 'global' }, { ...set, backgroundOnly: true }), ['svc', 'svc']);
});

test('new tasks go on with the same model when the background gets another one, also where they went by it in part', async () => {
  const other = { ...provider, id: 'other', model: 'three', models: ['three', 'four'] }, begin = raw => s.writeConfig(s.normalizeConfig({ activeProvider: 'other', newThreadEngine: 'last', lastUsedEngineRoute: null, providers: [provider, other], ...raw }).config);
  const starts = config => s.newSessionEngineRoute(config, null, null, 'sess_n'), three = { engine: 'openai', providerId: 'other', model: 'three' }, bare = { ...three, model: '' };
  const another = { activeProvider: 'svc', providerChange: { id: 'svc', fields: { model: 'two' } }, backgroundOnly: true }, sameService = { activeProvider: 'other', providerChange: { id: 'other', fields: { model: 'four' } }, backgroundOnly: true };
  for (const [what, raw] of [['nobody has used a model yet', {}], ['the last one was a service without a model', { lastUsedEngineRoute: bare }], ['fixed to a service without a model', { newThreadEngine: 'fixed', newThreadRoute: bare }]]) {
    for (const patch of [another, sameService]) { await begin(raw); assert.deepEqual(starts(await s.applyConfigPatch(patch)), three, what); }
  }
});

test('one choice for both, as the old look and the steward make it, holds for new tasks that were fixed to another model', async () => {
  const other = { ...provider, id: 'other', model: 'three' }, fixed = { engine: 'openai', providerId: 'svc', model: 'two' }, starts = config => s.newSessionEngineRoute(config, null, null, 'sess_n');
  const begin = raw => s.writeConfig(s.normalizeConfig({ activeProvider: 'svc', newThreadEngine: 'fixed', newThreadRoute: fixed, lastUsedEngineRoute: fixed, providers: [provider, other], ...raw }).config);
  await begin(); let now = await s.applyConfigPatch({ activeProvider: 'other', providerChange: { id: 'other', fields: { model: 'three' } } });
  assert.deepEqual([now.newThreadEngine, starts(now)], ['fixed', { engine: 'openai', providerId: 'other', model: 'three' }]);
  await begin(); now = await s.applyConfigPatch({ autoVerify: false }); assert.deepEqual(starts(now), fixed, 'a save about something else leaves it alone');
  await begin(); now = await s.applyConfigPatch({ newThreadEngine: 'last' }); assert.deepEqual([now.newThreadEngine, now.newThreadRoute], ['last', null], 'the last one used again');
  now = await s.applyConfigPatch({ newThreadRoute: fixed }); assert.deepEqual([now.newThreadEngine, now.newThreadRoute], ['fixed', fixed], 'a route alone fixes them');
});

test('a model that was taken off its service, and a visit to a version that cannot fix one', async () => {
  const fixed = { engine: 'openai', providerId: 'svc', model: 'two' }, base = { activeProvider: 'svc', newThreadEngine: 'fixed', newThreadRoute: fixed, lastUsedEngineRoute: null }, read = raw => s.normalizeConfig(raw).config;
  const route = service => read({ ...base, providers: [{ ...provider, ...service }] }).newThreadRoute;
  assert.deepEqual(route({ models: ['one'], hiddenModels: ['two'] }), { ...fixed, model: 'one' }, 'the model its service has now');
  assert.deepEqual(route({ models: ['one'] }), fixed, 'a list that does not name it says nothing: lists are not always whole');
  await s.writeConfig(read({ ...base, providers: [provider] }));
  const file = path.join(data, 'config.json'), disk = JSON.parse(fs.readFileSync(file, 'utf8')); assert.equal(disk.newThreadEngine, 'fixed');
  // What a version before 4.0 leaves: 'last' for the word it does not know, and the route it does not know as it was.
  fs.writeFileSync(file, JSON.stringify({ ...disk, newThreadEngine: 'last' })); s.__eval('invalidateConfigReads()');
  const back = await s.readConfig(); assert.deepEqual([back.newThreadEngine, back.newThreadRoute], ['fixed', fixed]);
  assert.equal(read({ ...base, newThreadEngine: 'global', providers: [provider] }).newThreadRoute, null, 'there somebody chose the other way');
});

test('an answer that names no engine says nothing about who answered: the one before it does', async () => {
  const page = openPage(), { threadRouteOf } = await page.load('model-choice.js');
  const kimi = { role: 'assistant', engine: 'claude', agentCliType: 'kimi', content: 'y' };
  const nameless = [{ role: 'assistant', source: 'fallback', content: 'program not found' }, { role: 'assistant', source: 'agent_workflow', content: 'summary of a team' }];
  for (const row of nameless) {
    for (const [thread, type] of [[said(kimi, row), 'kimi'], [said(row), null], [said({ role: 'assistant', source: 'claude-cli', content: 'y' }, row), 'claude'], [said({ role: 'assistant', source: 'kimi-cli', content: 'y' }, row), 'kimi']]) {
      assert.equal(s.inferSessionEngineRoute(thread)?.agentCliType ?? null, type, row.source);
      assert.equal(threadRouteOf(thread)?.agentCliType ?? null, type, row.source);
    }
  }
  await settings({ agentCliType: 'kimi' });
  const imported = await s.createSession({ title: 'imported', cwd: work, messages: [{ role: 'user', content: 'x' }, kimi, nameless[0]] });
  assert.equal((await s.loadSession(imported.id)).engineRoute.agentCliType, 'kimi');
});

test('the first service does not take the place of a default that was chosen by name', async () => {
  const from = async settings_ => { await s.writeConfig({ ...(await s.readConfig()), activeProvider: '', agentCliType: 'claude', model: '', lastUsedEngineRoute: KIMI, newThreadEngine: 'last', providers: [], configExplicitKeysV1: [], ...settings_ });
    const next = await s.applyConfigPatch({ providers: [provider] }, { selectFirstChatProvider: true }); return [next.activeProvider, next.lastUsedEngineRoute.providerId]; };
  const explicit = ['activeProvider', 'agentCliType', 'model'];
  assert.deepEqual(await from({ activeProvider: 'claude-cli', model: 'opus', configExplicitKeysV1: explicit }), ['claude-cli', 'svc'], 'Claude Code stays the default');
  assert.deepEqual(await from({}), ['svc', 'svc'], 'settings never touched, the retired program used in threads: the service is the default');
  assert.deepEqual(await from({ agentCliType: 'kimi', configExplicitKeysV1: explicit }), ['svc', 'svc'], 'the settings name only the retired program');
});

// config.json as 3.0 to 3.3 leave it: only what was changed. agentCliType is not in it when nobody touched it.
let written = 0;
function onDisk(keys) {
  const file = path.join(data, 'config.json'), sparse = { ...s.normalizeConfig({}).persisted, ...keys };
  assert.equal(Object.hasOwn(sparse, 'agentCliType'), Object.hasOwn(keys, 'agentCliType'));
  fs.writeFileSync(file, JSON.stringify(sparse)); const later = new Date(Date.now() + 5000 * ++written); fs.utimesSync(file, later, later);
}
const KIMI_USED = { lastUsedEngineRoute: KIMI, configExplicitKeysV1: ['lastUsedEngineRoute'] };

test('a file of 3.3 whose settings were never touched: a removed service, or "follow the settings", does not end at Claude Code', async () => {
  const page = openPage(), { modelStateOf } = await page.load('model-choice.js');
  const nothing = async where => { const now = await s.readConfig(), kept = JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8'));
    assert.deepEqual([s.sessionModelState(now, null), s.sessionModelState(now, said()), modelStateOf(said(), now), s.newSessionEngineRoute(now, null, null, 'sess_n')], ['none', 'none', 'none', null], where);
    assert.deepEqual([kept.agentCliType, kept.configExplicitKeysV1.includes('agentCliType')], ['kimi', true], 'written down, not only in memory: ' + where);
    await assert.rejects(turn(await thread(null), 'scheduler'), { code: 'model.not_chosen' }, where); };
  onDisk(KIMI_USED); await s.readConfig();
  await s.applyConfigPatch({ providers: [provider] }, { selectFirstChatProvider: true });
  await s.applyConfigPatch({ providers: [] }); await nothing('added in the settings, then removed');
  onDisk({ ...KIMI_USED, providers: [provider], configExplicitKeysV1: ['lastUsedEngineRoute', 'providers'] });
  await choose(await thread(KIMI), SERVICE); await quiet();
  await s.applyConfigPatch({ providers: [] }); await nothing('chosen in a thread, then removed');
  onDisk(KIMI_USED); await s.readConfig(); await s.applyConfigPatch({ newThreadEngine: 'global' }); await nothing('follow the settings');
});

test('a model that an older file names stays, and a list of another shape does not make the settings unreadable', () => {
  const read = raw => s.normalizeConfig({ configSchema: 9, lastUsedEngineRoute: KIMI, ...raw }).config;
  for (const raw of [{ agentCliType: 'claude', activeProvider: '', model: 'opus' }, { model: 'opus' }, { model: 'opus', configExplicitKeysV1: ['model'] }]) {
    assert.deepEqual([read(raw).agentCliType, read(raw).model], ['claude', 'opus'], JSON.stringify(raw));
  }
  assert.equal(read({ configExplicitKeysV1: {} }).agentCliType, 'kimi');
});

test('a schedule with a new thread does not take the first service of the list by itself', async () => {
  const two = [{ ...provider, id: 'alpha' }, { ...provider, id: 'beta' }], nobody = s.normalizeConfig({ agentCliType: 'kimi', providers: two }).config;
  const session = { id: 'sess_new' }; await s.schedulerPrepareThread({ session, task: { target: {} }, config: nobody });
  assert.deepEqual([session.engineRoute, s.sessionModelState(nobody, session)], [undefined, 'none']);
  assert.equal(s.stewardEnsureOpenAiRoute({ id: 'a' }, { ...nobody, activeProvider: 'beta' }, '').providerId, 'beta');
  assert.equal(s.stewardEnsureOpenAiRoute({ id: 'b' }, s.normalizeConfig({ providers: two }).config, '').providerId, 'alpha', 'who has Claude Code: as in 3.3');
});

test('new automated threads cannot dispatch a speech-only or disabled model inherited from the settings', async () => {
  const bad = { ...provider, model: 'speech', models: [{ id: 'speech', caps: ['asr-stream'] }, { id: 'two' }] };
  for (const [origin, source] of [['schedule', 'scheduler'], ['steward', 'steward']]) {
    const config = { activeProvider: bad.id, providers: [bad] };
    const session = { id: 'sess_' + (origin === 'schedule' ? '3' : '4').repeat(16), origin, messages: [],
      engineRoute: { engine: 'openai', providerId: bad.id, model: 'speech' } };
    assert.equal(s.stewardEnsureOpenAiRoute(session, config, ''), null);
    assert.equal(session.engineRoute, null);
    const admit = (cfg, body) => s.SessionExecutionHooks.admitModel({ config: cfg, session, source, body });
    await assert.rejects(admit(config), { code: 'model.not_chosen' });
    const body = { engineRoute: { engine: 'openai', providerId: bad.id, model: 'two' } };
    await assert.rejects(admit({ ...config, providers: [{ ...bad, enabled: false }] }, body), { code: 'model.not_chosen' });
    await admit(config, body);
    await admit({ ...config, providers: [{ ...bad, model: 'two' }] });
  }
});

test('the steward says that none is chosen where a service is there, and that none is connected only where none is', async () => {
  const say = providers => s.stewardResolveRoute({ agentCliType: 'kimi', activeProvider: '', providers }).message;
  assert.equal(say([provider]), '还没给管家选模型，请到设置 › 管家里挑一个');
  assert.match(say([]), /还没接上能用的模型/);
  const page = openPage(), { settingsChoose } = await page.load('model-choice.js');
  assert.deepEqual([settingsChoose({ agentCliType: 'kimi', activeProvider: '' }), settingsChoose({ agentCliType: 'claude', activeProvider: '' })], [false, true]);
  for (const lang of ['zh-CN', 'en-US']) assert.ok(require(`../../ruyi-workbench/app/public/locales/${lang}.json`)['stewardShell.chat.chooseModel'], lang);
});

test('a draft where no model was ever chosen says that, not that a service is gone', () => {
  const nobody = s.normalizeConfig({ agentCliType: 'kimi', providers: [provider] }).config;
  assert.equal(s.draftProviderOf(nobody, said()).gone.reason, 'model.not_chosen');
  assert.deepEqual([s.draftProviderOf(nobody, { ...said(), engineRoute: KIMI }).gone.reason, s.draftProviderOf(nobody, { ...said(), engineRoute: KIMI }).gone.params], ['model.thread_retired', { engine: 'Kimi Code' }]);
  assert.equal(s.draftProviderOf(nobody, { ...said(), engineRoute: { engine: 'openai', providerId: 'gone' } }).gone.reason, 'thread_service_gone');
});

test('a thread that went Kimi, a service, Claude Code takes the Kimi part along', () => {
  const answer = (content, more) => ({ role: 'assistant', content, ...more });
  const claude = answer('c', { engine: 'claude', agentCliType: 'claude' }), kimi = answer('k', { engine: 'claude', agentCliType: 'kimi' }), service = answer('s', { engine: 'openai', providerId: 'svc' });
  assert.deepEqual(s.claudeProviderTailSince([claude, kimi, service]).map(m => m.content), ['k', 's']);
  assert.deepEqual(s.claudeProviderTailSince([kimi, service]).map(m => m.content), ['k', 's']);
  assert.deepEqual(s.claudeProviderTailSince([claude, answer('o', { source: 'kimi-cli' }), service]).map(m => m.content), ['o', 's']);
});

test('a task that ran once and whose time has passed cannot be switched on again: the sentences say what works', () => {
  const locale = lang => JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', lang + '.json'), 'utf8'));
  for (const lang of ['zh-CN', 'en-US']) for (const key of ['modelChoice.waited.scheduler', 'settings.steward.schedule.recovery.noModel']) {
    const words = locale(lang); assert.ok(words[key].includes(words['settings.steward.schedule.runNow']), `${lang} ${key}`);
  }
  assert.match(s.SCHEDULER_NOTICE_TEXT.no_model('t'), /立即运行/);
});

test('until it is known who uses Claude Code (13cc), who has never chosen stays with it; only a default of the retired program becomes "none"', () => {
  const state = settings => s.sessionModelState(s.normalizeConfig(settings).config, null);
  assert.deepEqual([{}, { activeProvider: '' }, { activeProvider: 'claude-cli' }, { agentCliType: 'claude', model: 'opus' }, { newThreadEngine: 'last', lastUsedEngineRoute: CLAUDE }].map(state), Array(5).fill('ready'));
  assert.deepEqual([{ agentCliType: 'kimi' }, { agentCliType: 'kimi', activeProvider: 'claude-cli' }, { newThreadEngine: 'last', lastUsedEngineRoute: KIMI }].map(state), Array(3).fill('none'));
  const kept = s.normalizeConfig({ agentCliType: 'kimi', kimiPath: 'C:\\kimi.exe', model: 'kimi-code/k3' }).config;
  assert.deepEqual([kept.agentCliType, kept.kimiPath, kept.model], ['kimi', 'C:\\kimi.exe', ''], 'known by its name, with its path for an earlier version; its model is nobody else\'s');
  assert.equal(s.newSessionEngineRoute({ ...kept, providers: [provider] }, null, null, 'sess_n'), null, 'a new thread gets no route');
});

test('settings: Claude Code is chosen by its name, the retired program not at all, and what is only carried along says nothing', async () => {
  const from = async (settings, body) => { await s.writeConfig({ ...(await s.readConfig()), activeProvider: '', agentCliType: 'claude', model: '', lastUsedEngineRoute: null, newThreadEngine: 'last', providers: [provider], ...settings }); const next = await s.applyConfigPatch(body); return [next.activeProvider, next.agentCliType, next.model]; };
  const kimi = { agentCliType: 'kimi' }, refused = { code: 'model.engine_retired', statusCode: 409 };
  assert.deepEqual(await from({ activeProvider: 'svc' }, { activeProvider: '', model: 'opus' }), ['claude-cli', 'claude', 'opus'], 'a page of an earlier version says it with an empty value');
  assert.deepEqual(await from({}, { activeProvider: '', outputStyle: 'concise' }), ['', 'claude', ''], 'a save that carries the empty value along chooses nothing');
  assert.deepEqual(await from(kimi, { activeProvider: '', agentCliType: 'kimi', outputStyle: 'detailed' }), ['', 'kimi', '']);
  assert.deepEqual(await from(kimi, { activeProvider: 'claude-cli' }), ['claude-cli', 'claude', '']);
  assert.deepEqual(await from(kimi, { agentCliType: 'claude' }), ['', 'claude', '']);
  assert.deepEqual(await from(kimi, { activeProvider: 'svc' }), ['svc', 'kimi', '']);
  await assert.rejects(from({}, { agentCliType: 'kimi' }), refused);
  await assert.rejects(from({}, { activeProvider: 'claude-cli', agentCliType: 'kimi' }), refused);
  await assert.rejects(from({ ...kimi, activeProvider: 'svc' }, { activeProvider: '' }), refused, 'back to it from a service is a new choice');
  assert.deepEqual([(await s.readConfig()).activeProvider, (await s.readConfig()).agentCliType], ['svc', 'kimi'], 'a refused save writes nothing');
  await from({ activeProvider: 'svc' }, {}); const steward = await s.stewardImplConfigSet({ patch: { agentCliType: 'kimi' } }, { userPressed: true }, await s.readConfig());
  assert.deepEqual([steward.ok, steward.error?.code || steward.error], [false, 'model.engine_retired'], 'nor through the steward');
});

const cardsOf = async id => (await s.readInterventions(id)).filter(iv => iv.choose === 'model').map(iv => [iv.type, iv.status, iv.modelState, iv.source]);
async function thread(engineRoute, title = 't') { const made = await s.createSession({ title, cwd: work }); if (engineRoute) made.engineRoute = engineRoute; else delete made.engineRoute; await s.saveSession(made); return made.id; }
const turn = (sessionId, source, more = {}) => s.runSessionTurn({ sessionId, message: 'hello', source, onEvent() {}, ...more });
const settings = async patch => s.writeConfig({ ...(await s.readConfig()), activeProvider: '', agentCliType: 'kimi', lastUsedEngineRoute: null, newThreadEngine: 'last', providers: [provider], ...patch });
const choose = async (id, engineRoute) => { const session = await s.loadSession(id); s.applySessionMetaPatch(session, { engineRoute, engineRouteScope: 'thread' }); await s.saveSession(session); };
const quiet = () => new Promise(resolve => setTimeout(resolve, 60));
// The first choice is written beside the request: wait for it, a slow computer takes longer than a fixed moment.
const noted = async () => { for (let n = 0; n < 150 && !(await s.readConfig()).lastUsedEngineRoute; n++) await quiet(); };

test('every turn without a model stops before it is registered: the person reads why, all others leave one card', async () => {
  await settings();
  const id = await thread(KIMI), before = fs.readFileSync(path.join(data, 'sessions', id + '.json'), 'utf8');
  await assert.rejects(turn(id, 'http'), { code: 'model.thread_retired', statusCode: 409, apiParams: { engine: 'Kimi Code' } });
  await assert.rejects(turn(id, 'steward', { byUser: true }), { code: 'model.thread_retired' }, 'typed by the person in the column of the steward');
  assert.deepEqual(await cardsOf(id), []);
  for (const source of ['scheduler', 'steward', 'thread_relay', 'agent_wake', 'mission_auto']) await assert.rejects(turn(id, source), { code: 'model.thread_retired' }, source);
  assert.deepEqual(await cardsOf(id), [['question', 'pending', 'retired', 'scheduler']], 'one card, however often something wants to go on');
  assert.equal(s.activeChildren.size, 0); assert.equal(fs.readFileSync(path.join(data, 'sessions', id + '.json'), 'utf8'), before, 'nothing was written into the thread');
  const none = await thread(null); await assert.rejects(turn(none, 'scheduler'), { code: 'model.not_chosen' }); assert.deepEqual(await cardsOf(none), [['question', 'pending', 'none', 'scheduler']]);
  const made = fs.readdirSync(path.join(data, 'sessions')).length; await assert.rejects(turn('', 'http'), { code: 'model.not_chosen' }); assert.equal(fs.readdirSync(path.join(data, 'sessions')).length, made, 'words without a thread make none');
  assert.equal((await s.runAgentExternalCompact(id, await s.readConfig(), 'manual')).error.code, 'model.thread_retired', 'it is not compacted, and keeps the number of its own conversation');
});

test('choosing settles the card: for the thread, or in the settings for all that had none', async () => {
  await settings(); const [kimi, none] = [await thread(KIMI), await thread(null)]; for (const id of [kimi, none]) await turn(id, 'scheduler').catch(() => {});
  await assert.rejects(choose(kimi, KIMI), { code: 'model.engine_retired' });
  await choose(kimi, SERVICE); await quiet();
  assert.deepEqual([await cardsOf(kimi), (await s.loadSession(kimi)).engineRoute], [[['question', 'answered', 'retired', 'scheduler']], SERVICE]);
  assert.deepEqual((await s.readConfig()).lastUsedEngineRoute, SERVICE, 'the first choice is the one for new threads: nobody chooses twice'); await quiet();
  assert.deepEqual(await cardsOf(none), [['question', 'answered', 'none', 'scheduler']], 'and for the thread that had none');
  await choose(kimi, CLAUDE); await quiet();
  assert.deepEqual((await s.readConfig()).lastUsedEngineRoute, SERVICE, 'later choices for one thread stay with it');
});

test('the first choice is the one for new threads, also where new threads follow the settings; the page does the same with its copy', async () => {
  const page = openPage(), { noteFirstChoice, modelStateOf } = await page.load('model-choice.js');
  for (const newThreadEngine of ['last', 'global']) for (const route of [SERVICE, CLAUDE]) {
    await settings({ newThreadEngine }); const copy = await s.readConfig(), id = await thread(KIMI); await choose(id, route); await noted(); await quiet();
    const now = await s.readConfig(), pick = c => [s.normalizeConfig(c).config].map(({ activeProvider, agentCliType, lastUsedEngineRoute }) => [activeProvider, agentCliType, lastUsedEngineRoute])[0];
    assert.equal(noteFirstChoice(copy, route), true); assert.deepEqual(pick(copy), pick(now), newThreadEngine);
    assert.deepEqual([s.sessionModelState(now, null), modelStateOf(null, copy), noteFirstChoice(copy, KIMI)], ['ready', 'ready', false]);
    const made = await s.createSession({ title: 'n', cwd: work });
    assert.deepEqual([made.engineRoute, s.newSessionEngineRoute(copy, null, null, 'sess_copy')], [route, route], newThreadEngine);
    if (route === SERVICE) assert.deepEqual([now.providers[0].model, copy.providers[0].model], Array(2).fill(newThreadEngine === 'global' ? 'two' : 'one'));
  }
});

test('context popover offers native compaction only for an active CLI', async () => {
  const page = openPage(), { setLocale, t } = await page.load('i18n.js'); await setLocale('en-US');
  const { state } = await page.load('state.js'), { closePopover } = await page.load('popover.js');
  const { createNavigationControlsDomain } = await page.load('navigation-controls.js');
  state.config = { useClaudeCode: false, providers: [provider] };
  page.add('button', 'contextMeter');
  for (const [meta, key] of [[{ engine: 'none' }, 'modelChoice.noCompact'], [SERVICE, 'ctx.compact.defaultProvider'],
    [{ engine: 'claude', agentCliType: 'claude' }, 'ctx.compact.defaultClaude'], [{ engine: 'claude', agentCliType: 'kimi' }, 'modelChoice.noCompact']]) {
    createNavigationControlsDomain({ currentEngineMeta: () => meta, isProviderMode: () => meta.engine === 'openai' }).openContextPopover();
    const label = page.document.querySelector('.ctx-compact-model option').textContent;
    closePopover();
    assert.equal(label, t(key), meta.engine);
  }
});

test('the last choice was Claude Code, the program is gone and nothing else was chosen: it stays Claude Code, no service takes its place', async t => {
  t.after(() => { globalThis.ruyiTestClaude = process.execPath; });
  await settings(); await choose(await thread(KIMI), CLAUDE); await noted();
  globalThis.ruyiTestClaude = '';
  const made = await s.createSession({ title: 'n', cwd: work }), now = await s.readConfig();
  // Without a route of its own: it follows that choice (the turn says that the program is not there), and whatever is chosen later.
  assert.deepEqual([made.engineRoute, s.sessionModelState(now, made)], [undefined, 'ready']);
  assert.deepEqual(s.sessionEngineRouteFromConfig(s.configForSessionEngineRoute(now, made)), CLAUDE);
});

test('a card outlives a restart, takes no answer, and can be put away', async () => {
  await settings(); const id = await thread(KIMI); await turn(id, 'steward').catch(() => {});
  await s.markInterruptedInterventions(); await s.SessionExecutionHooks.lookAtModelCards(); await quiet();
  assert.deepEqual(await cardsOf(id), [['question', 'pending', 'retired', 'steward']], 'what waits for the person stays');
  const [card] = (await s.readInterventions(id)).filter(iv => iv.choose === 'model'), decide = action => s.decideIntervention({ missionId: id, interventionId: card.id, payload: { action }, contractRequest: false });
  assert.equal((await decide('answer')).status, 409); assert.deepEqual(await cardsOf(id), [['question', 'pending', 'retired', 'steward']]);
  for (const action of ['answer', 'dismiss']) { const steward = await s.stewardImplDecide({ missionId: id, interventionId: card.id, action, payload: {} }, { userPressed: true }, await s.readConfig()); assert.deepEqual([steward.ok, steward.error], [false, 'choose_by_option'], 'the steward neither answers it nor puts it away'); }
  const away = await decide('dismiss'); assert.deepEqual([away.status, away.body.status], [200, 'cancelled']); assert.deepEqual(await cardsOf(id), [['question', 'cancelled', 'retired', 'steward']]);
  await turn(id, 'scheduler').catch(() => {}); assert.equal((await cardsOf(id)).length, 2, 'the next one that wants to go on asks again');
});

test('the line above the input box: why, what to do, and once what the new model does not know', async () => {
  const page = openPage(); await (await page.load('i18n.js')).setLocale('zh-CN');
  const { createModelLine } = await page.load('model-choice.js'), { t } = await page.load('i18n.js'), host = page.add('div', 'modelLine', 'hidden'), did = [];
  let thread = null, config = { agentCliType: 'kimi', activeProvider: '', providers: [] }, some = false;
  const line = createModelLine({ host: () => host, t, session: () => thread, config: () => config, choose: () => did.push('choose'), connect: () => did.push('connect'), hasModels: () => some });
  const buttons = () => host.querySelectorAll('button').map(node => node.textContent), hidden = () => host.classList.contains('hidden');
  line.paint(); assert.equal(hidden(), true, 'without a thread the page says it itself');
  thread = { id: 'a', engineRoute: KIMI }; line.paint(); assert.equal(hidden(), false); assert.deepEqual(buttons(), ['接一个 AI 服务', '选模型'], 'nothing to choose from yet: a service first');
  assert.match(host.textContent, /以前靠电脑上的 Kimi Code 程序回答，如意不再启动那个程序了。对话都在，选一个模型就能接着聊/);
  some = true; line.paint(); assert.deepEqual(buttons(), ['选模型']); page.button('选模型').click(); assert.deepEqual(did, ['choose']);
  thread = { id: 'a', engineRoute: SERVICE }; line.paint(); assert.match(host.textContent, /它看过的文件和跑过的命令，新模型不知道，需要时会再看一遍/); page.button('知道了').click(); assert.equal(hidden(), true); line.paint(); assert.equal(hidden(), true, 'once');
  thread = { id: 'b', engineRoute: SERVICE }; line.paint(); assert.equal(hidden(), true, 'another thread has nothing to say');
  thread = { id: 'c', engineRoute: KIMI }; line.paint(); thread = { id: 'c', engineRoute: SERVICE }; line.paint(); assert.equal(hidden(), false); line.sent(); assert.equal(hidden(), true, 'the next message has read it');
  thread = { id: 'e', engineRoute: KIMI }; line.paint(); thread = { id: 'e', engineRoute: CLAUDE }; line.paint();
  assert.match(host.textContent, /24,000/); assert.doesNotMatch(host.textContent, /以前说过的话都带过去/, 'Claude Code gets the latest part only'); line.sent();
  thread = { id: 'd' }; line.paint(); assert.match(host.textContent, /还没选模型/); config = { ...config, activeProvider: 'svc' }; line.paint(); assert.equal(hidden(), true, 'nothing was left behind there: no sentence about it');
});
