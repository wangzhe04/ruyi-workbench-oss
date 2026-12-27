'use strict';
// The record of what was done (src/10c-activity-record.js, public/js/activity-record.js). Real turns of all three engines, real changes
// of settings and threads: who did it, what is said about it, and that no words, commands, paths, titles or keys get into it.
process.env.TZ = 'Asia/Shanghai';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { ENGINES, startEngines } = require('../lib/turn-end-fixture');
const { openPage } = require('../lib/page-dom');

const KEEP_OUT = ['Zebra', 'zebra.example', 'secret-7788', 'report.md', 'Fable-title'];   // stands in messages, commands, addresses, keys, answers, titles
let engines, app, logs;
before(async () => {
  engines = await startEngines(['ActivityHooks', 'readConfig', 'mutateConfig', 'settleIntervention', 'registerIntervention', 'transitionInterventionState', 'NATIVE_TOOL_TIER', 'nativeToolTier',
    'ACC_DESKTOP_WRITE_TOOLS', 'ACC_DESKTOP_READ_TOOLS', 'ACC_NON_DESKTOP_TOOLS', 'stewardAppendDecision', 'deleteSession', 'readWorkbenchAudit', 'paths']);
  app = engines.app; logs = app.paths.logs;
});
after(() => engines.close());

const lines = async () => {
  await app.flushWorkbenchLogs();
  return (fs.existsSync(logs) ? fs.readdirSync(logs) : []).sort().flatMap(file => fs.readFileSync(path.join(logs, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))).filter(row => row.kind === 'act');
};
// What is new in the record since the last call, without times and ids.
let seen = 0;
const fresh = async () => { const all = await lines(), rows = all.slice(seen); seen = all.length; return rows; };
const plain = ({ ts, kind, run, began, ...row }) => row;
const read = async (before = '') => app.ActivityHooks.read(await app.readConfig(), before);

for (const engine of ENGINES) test(`a turn of ${engine} is one line: who began it, what it used, how it ended`, async () => {
  await fresh();
  const session = await engines.thread(engine, head => { head.title = 'Fable-title'; });
  const calls = [{ name: engine === 'claude' ? 'Bash' : 'Shell', args: { command: 'curl https://zebra.example?key=secret-7788' }, result: { ok: true } },
    { name: 'mcp__weather__get_weather', args: { city: 'Zebra' }, result: { ok: false } }, { name: 'mcp__ai-computer-control__mouse_click', args: { x: 1 }, result: { ok: true } },
    { name: engine === 'claude' ? 'Read' : 'ReadFile', args: { path: 'report.md' }, result: { ok: true } }];
  let during;
  const turn = await engines.run(engine, { session, message: 'Zebra secret-7788', script: engine === 'provider' ? {} : { calls }, atGate: async () => { during = await read(); } });
  const rows = await fresh(), used = engine === 'provider' ? { file: 1 } : { file: 1, command: 1, connector: 1, desktop: 1 };
  assert.deepEqual(rows.map(plain), [{ what: 'turn_began', by: 'you', sessionId: turn.id }, { what: 'turn', by: 'you', sessionId: turn.id, how: 'done', files: 1, ...used }]);
  assert.ok(rows[0].run === rows[1].run && rows[1].began >= rows[0].ts.slice(0, 19), 'the same turn');
  assert.deepEqual(KEEP_OUT.filter(word => JSON.stringify(rows).includes(word)), []);
  // While it runs the list says so; afterwards the beginning is gone and the end stands there, with the name of the thread as it is now.
  assert.deepEqual([during.entries[0].what, during.entries[0].running], ['turn_began', true]);
  const now = await read();
  assert.deepEqual([now.entries[0].what, now.entries.filter(row => row.sessionId === turn.id).length, now.threads[turn.id]], ['turn', 1, 'Fable-title']);
});
for (const engine of ENGINES) test(`a turn of ${engine} that failed or was stopped says so`, async () => {
  await fresh();
  await engines.run(engine, { end: 'fail', input: { source: 'agent_wake' } });
  await engines.run(engine, { input: { permissionMode: 'plan' }, end: 'stop', atGate: async id => { app.requestSessionExecutionStop(id, app.sessionExecutionSnapshot(id), 'steward-stop', 'steward'); } });
  assert.deepEqual((await fresh()).filter(row => row.what === 'turn').map(row => [row.by, row.how, row.stop, row.file, row.mode]), [['ruyi', 'failed', undefined, 1, undefined], ['you', 'stopped', 'steward', 1, 'plan']]);
});
test('a turn that only looked, one that could not begin and one that Ruyi did not survive', async () => {
  await fresh();
  await engines.run('claude', { script: { file: false, calls: [{ name: 'Grep', args: {}, result: {} }, { name: 'mcp__ruyi__file_read', args: {}, result: {} }] } });
  assert.deepEqual(plain((await fresh()).at(-1)), { what: 'turn', by: 'you', sessionId: (await lines()).at(-1).sessionId, how: 'done' });
  // No program, no address: nothing was done, and nothing is claimed about it, although the thread has counted a turn.
  engines.state.config = { providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: '', apiKey: 'k', model: 'm', models: ['m'], enabled: true }] };
  const refused = await engines.run('provider', { script: { file: false } }); engines.state.config = null;
  assert.equal(refused.session.messages.at(-1).source, 'fallback', JSON.stringify(refused.session.messages.at(-1)).slice(0, 200));
  assert.deepEqual((await fresh()).filter(row => row.sessionId === refused.id).map(row => [row.what, row.how]), [['turn_began', undefined], ['turn', 'none']]);
  assert.equal((await read()).entries.some(row => row.sessionId === refused.id), false);
  // The engine never came to its own end. Something may have been done, so it is not left out; one that did nothing yet is.
  const session = await engines.thread('provider'), owner = {}, begin = () => app.ActivityHooks.turnBegins({ session, source: 'thread_relay', body: {}, owner });
  begin().over(); const cut = begin(); session.turnSeq = 5; cut.over();
  app.ActivityHooks.record('thread', 'turn_began', { sessionId: session.id, run: 'turn_lost' });   // what a server left behind that is gone
  const rows = (await fresh()).filter(row => row.sessionId === session.id);
  assert.deepEqual(rows.map(row => [row.what, row.by, row.how]), [['turn_began', 'thread', undefined], ['turn', 'thread', 'none'], ['turn_began', 'thread', undefined], ['turn', 'thread', 'broken'], ['turn_began', 'thread', undefined]]);
  const shown = (await read()).entries.filter(row => row.sessionId === session.id);
  assert.deepEqual(shown.map(row => [row.what, row.how, row.running]), [['turn_began', undefined, false], ['turn', 'broken', undefined]]);
  for (const [stopReason, stoppedBy] of [['scheduler_timeout'], ['rewind'], ['scheduler_authority_revoked'], ['mission_stop'], ['stopped', 'you'], ['stopped']]) {
    const own = { stopReason, stoppedBy }, turn = app.ActivityHooks.turnBegins({ session, source: 'scheduler', body: {}, owner: own }); own.did = { how: 'stopped' }; turn.over();
  }
  assert.deepEqual((await fresh()).filter(row => row.what === 'turn').map(row => [row.by, row.how, row.stop].join(' ')), ['time', 'you', 'right', 'you', 'you', ''].map(stop => 'schedule stopped ' + stop), 'by whom or by what, where that is known');
  // The steward's own turns are told by what it does.
  app.ActivityHooks.turnBegins({ session: { id: 'steward', kind: 'steward' }, source: 'http', body: {}, owner }).over();
  assert.deepEqual(await fresh(), []);
});

test('every tool has its class, under the names all three engines give it', () => {
  const useOf = (name, more) => app.ActivityHooks.useOf({ name, ...more });
  const other = ['acceptance_report', 'audio_transcribe', 'http_request', 'hyperlink_select', 'mcp_configure', 'media_generate', 'motion_build', 'tool_call', 'tool_invoke_edit', 'tool_invoke_exec'];
  const unclassed = Object.keys(app.NATIVE_TOOL_TIER).filter(name => useOf(name) === 'other' && !name.startsWith('steward_'));
  assert.deepEqual(unclassed.sort(), other, 'a new tool that can change something needs a class in 10c, or a place in this list');
  for (const name of Object.keys(app.NATIVE_TOOL_TIER)) assert.equal(useOf('mcp__ruyi__' + name), useOf(name), name);
  const on = name => [useOf('mcp__ai-computer-control__' + name), useOf('ai_computer_control__' + name)];
  for (const name of [...app.ACC_DESKTOP_WRITE_TOOLS, ...app.ACC_DESKTOP_READ_TOOLS]) assert.deepEqual(on(name), ['desktop', 'desktop'], name);
  assert.deepEqual([...app.ACC_NON_DESKTOP_TOOLS].filter(name => on(name)[0] === 'other').sort(), ['beep', 'fetch', 'memory_delete', 'memory_save', 'notify_attention', 'play_sound']);
  assert.deepEqual([useOf('tool_invoke_exec', { input: { name: 'powershell_run', arguments: {} } }), useOf('tool_invoke_read', { input: { name: 'file_read' } }), useOf('Brand new tool'), useOf('notes__write'),
    useOf('mcp__notes__read'), useOf('Look at report.md', { kind: 'read' }), useOf('rm -rf report.md', { kind: 'execute' }), useOf('')], ['command', 'look', 'other', 'connector', 'connector', 'look', 'command', 'other']);
});

test('a request is settled by the one who settled it', async () => {
  const session = await engines.thread('provider'), sid = session.id;
  await fresh();
  const ask = (type, id, more = {}) => app.registerIntervention(sid, type, id, { toolName: 'powershell_run', tier: 'exec', input: { command: 'Zebra' }, ...more });
  const settle = (type, id, status, opts) => { ask(type, id, id === 'p10' ? { toolName: 'Write Zebra', tier: 'edit' } : id === 'p11' ? { questions: [{ id: 'kimi_plan', question: 'Zebra' }] } : {}); return app.transitionInterventionState(sid, id, undefined, status, opts); };
  await settle('permission', 'p1', 'allowed', {});
  await settle('permission', 'p2', 'allowed', { who: 'earlier' });
  await settle('question', 'p3', 'answered', { who: 'you:steward', decidedBy: 'steward' });
  await settle('plan', 'p4', 'approved', { decidedBy: 'steward', who: 'steward' });
  await settle('permission', 'p5', 'denied', { decidedBy: 'timeout' });
  await settle('permission', 'p6', 'denied', { decidedBy: 'clear' });
  await settle('question', 'p7', 'cancelled', {});
  // The person said yes, but the right behind the question was gone by then: nobody refused, and it was not done.
  await settle('permission', 'p8', 'allowed', { action: () => ({ ok: false, authorizationRevoked: true }), resolveStatus: () => 'denied' });
  await settle('question', 'p11', 'answered', { kept: true });
  await settle('permission', 'p10', 'allowed', {});   // Kimi asks under a title of its own
  // Cleared while it is being answered: settled twice in the book, once here.
  ask('permission', 'p9'); app.settleIntervention(sid, 'p9', 'denied', { decidedBy: 'auto' }); app.settleIntervention(sid, 'p9', 'denied', { decidedBy: 'clear' });
  const rows = await fresh();
  assert.deepEqual(rows.map(({ by, via, about, how, use }) => [by, via, about, how, use].filter(Boolean).join(' ')), ['you permission allowed command', 'earlier permission allowed command',
    'you steward question answered', 'steward plan approved', 'nobody permission late command', 'nobody permission withdrawn command', 'you question declined', 'you permission too_late command',
    'you plan answered', 'you permission allowed file', 'nobody permission withdrawn command']);
  assert.ok(!JSON.stringify(rows).includes('Zebra'));
});

test('what is allowed and what is put in: every change of the settings, with its maker and without its content', async () => {
  await fresh();
  const change = (patch, by) => app.mutateConfig(config => { Object.assign(config, patch); }, by && { by });
  const said = async () => (await fresh()).map(({ ts, kind, ...row }) => row);
  const mcp = [{ id: 'notes', label: 'Zebra', type: 'stdio', command: 'zebra.example', args: ['--key', 'secret-7788'], env: { KEY: 'secret-7788' }, enabled: true }];
  await change({ permissionMode: 'auto', allowOutsideWorkspace: true }, 'you');
  assert.deepEqual(await said(), [{ what: 'switch', by: 'you', name: 'outside', on: true }, { what: 'default_mode', by: 'you', mode: 'auto' }]);
  await change({ externalMcpServers: mcp });
  await change({ externalMcpServers: [{ ...mcp[0], enabled: false }] }, 'assistant');
  await change({ externalMcpServers: [{ ...mcp[0], enabled: false, args: ['--key', 'secret-7788', '-x'] }] }, 'you');
  await change({ externalMcpServers: [] }, 'you:steward');
  assert.deepEqual(await said(), [{ what: 'connector', by: 'ruyi', did: 'added', name: 'notes' }, { what: 'connector', by: 'assistant', did: 'off', name: 'notes' },
    { what: 'connector', by: 'you', did: 'changed', name: 'notes' }, { what: 'connector', by: 'you', via: 'steward', did: 'removed', name: 'notes' }]);
  const workspaces = (await app.readConfig()).workspaces, folder = path.join(engines.root, 'Zebra');
  await change({ workspaces: [...workspaces, { path: folder, read: true, write: true, execute: true }] }, 'you');
  await change({ workspaces: [...workspaces, { path: folder, read: true, write: false, execute: true }].reverse() }, 'you');
  await change({ workspaces }, 'you');
  await change({ toolAllowRules: { file_write: 'allow' }, storagePolicy: { logsKeepDays: 90 }, stewardEnabledV1: false }, 'you');
  await change({ toolAllowRules: {}, stewardEnabledV1: true, extraClaudeArgs: ['--zebra.example'] }, 'you');
  const providers = (await app.readConfig()).providers, service = { id: 'p2', label: 'Zebra', type: 'openai-compat', baseUrl: 'https://zebra.example', apiKey: 'secret-7788', model: 'm' };
  await change({ providers: [...providers, service] }, 'you'); await change({ providers: [...providers, { ...service, model: 'n', apiKey: 'secret-7788 2' }] }, 'you'); await change({ providers }, 'you');
  await change({ model: 'Zebra', theme: 'dark' }, 'you');   // nothing that is allowed or put in
  await change({ privacyTechnicalV1: true }, 'you:steward');
  const toolbox = (await app.readConfig()).toolbox;
  await change({ toolbox: { ...toolbox, seen: ['voice'], disabled: ['voice'] } }); await change({ toolbox: { ...toolbox, seen: ['voice'], disabled: [] } }, 'you');
  const rows = await said();
  assert.deepEqual(rows, [{ what: 'folders', by: 'you', added: 1 }, { what: 'folders', by: 'you', changed: 1 }, { what: 'folders', by: 'you', removed: 1 },
    { what: 'switch', by: 'you', name: 'steward', on: false }, { what: 'keep', by: 'you', days: 90 }, { what: 'tool_always', by: 'you', name: 'file_write', on: true },
    { what: 'switch', by: 'you', name: 'steward', on: true }, { what: 'switch', by: 'you', name: 'claude_args' }, { what: 'tool_always', by: 'you', name: 'file_write', on: false },
    ...['added', 'changed', 'removed'].map(did => ({ what: 'service', by: 'you', did })), { what: 'switch', by: 'you', via: 'steward', name: 'privacy_rules' }, { what: 'component', by: 'ruyi', did: 'added', name: 'voice' }, { what: 'component', by: 'ruyi', did: 'off', name: 'voice' }, { what: 'component', by: 'you', did: 'on', name: 'voice' }]);
  const text = JSON.stringify(await lines());
  assert.deepEqual(KEEP_OUT.filter(word => text.includes(word)), []);
});

test('the rights of a thread: changed on the page, by the steward, or not changed at all', async () => {
  const { id } = await engines.thread('provider');
  await fresh();
  await app.updateSessionMeta(id, { permissionMode: 'plan', desktopTools: true, title: 'Zebra' }, { external: true });
  await app.updateSessionMeta(id, { permissionMode: 'plan' }, { external: true });
  await app.updateSessionMeta(id, { permissionMode: null, stewardWatch: true }, { external: true });
  await app.updateSessionMeta(id, { permissionMode: 'default' }, { by: 'steward' });
  await app.updateSessionMeta(id, { cwd: engines.root }, { external: true });
  assert.deepEqual((await fresh()).map(plain), [{ what: 'thread_mode', by: 'you', sessionId: id, mode: 'plan' }, { what: 'thread_desktop', by: 'you', sessionId: id, to: 'on' },
    { what: 'thread_mode', by: 'you', sessionId: id, mode: 'global' }, { what: 'thread_watch', by: 'you', sessionId: id, on: true }, { what: 'thread_folder', by: 'you', sessionId: id }]);
  // The steward's action is one line, from the one place all its actions pass, and says who wanted it.
  const did = (tool, args, mayAct, pressed) => app.stewardAppendDecision({ tool, args, targetSessionId: id, mayAct, pressed });
  did('steward_thread_permission', { permissionMode: 'default', previous: 'Zebra' }, 'auto');
  did('steward_config_set', { keys: ['Zebra'] }, 'user');
  did('steward_config_set', { privacy: true, result: { ok: true } }, 'user');   // the switches have their own line, if anything was changed
  did('steward_schedule_pause', { id: 'x', title: 'Zebra' }, 'user');
  did('steward_memory_panel_clear', { removed: 3 }, 'user');
  did('steward_run_action', { action: 'stop' }, 'auto');
  did('steward_thread_rename', { title: 'Zebra' }, 'auto', true);   // its button, pressed by the person
  did('steward_thread_prioritize', {}, 'auto', 'page');   // the same without the steward
  did('steward_config_set', { keys: ['permissionMode', 'stewardAutoActions'] }, 'user');   // these have a line of their own
  did('steward_decide', {}, 'auto'); did('steward_continue_stopped', {}, 'propose'); did('steward_thread_continue', { channel: 'answer' }, 'auto');   // stands among the requests, or was not done
  assert.deepEqual((await fresh()).map(({ by, via, tool, mode, action }) => [by, via, tool, mode, action].filter(Boolean).join(' ')), ['steward steward_thread_permission default',
    'you steward steward_config_set', 'steward steward_schedule_pause', 'you steward_memory_panel_clear', 'steward steward_run_action stop', 'you steward steward_thread_rename', 'you steward_thread_prioritize']);
  await app.deleteSession(id);
  assert.equal((await read()).threads[id], undefined, 'a deleted thread has no name any more');
});

test('a crew is one line for each time it runs, and what another thread passed on is none', async () => {
  await fresh();
  const live = { run: { id: 'run_1', sessionId: 'sess_crew', nodes: [{}, {}], status: 'failed' } };
  app.ActivityHooks.crewBegan(live, 'you'); live.stopBy = 'you:steward'; live.run.status = 'stopped'; app.ActivityHooks.crewEnded(live, 'you');
  app.ActivityHooks.crewBegan(live, 'assistant');   // a step again, and then the end of Ruyi
  const relay = { run: { ...live.run, kind: 'existing_thread_relay' } }; app.ActivityHooks.crewBegan(relay, 'thread'); app.ActivityHooks.crewEnded(relay, 'thread');
  await fresh();
  assert.deepEqual((await read()).entries.filter(row => row.sessionId === 'sess_crew').map(row => [row.what, row.by, row.how, row.stop, row.running]), [['crew_began', 'assistant', undefined, undefined, false], ['crew', 'you', 'stopped', 'you', undefined]]);
});
test('every action of the steward says whether the person pressed for it', () => {
  const src = path.join(__dirname, '../../ruyi-workbench/app/src'), rows = fs.readdirSync(src).flatMap(file => [...fs.readFileSync(path.join(src, file), 'utf8').matchAll(/stewardAppendDecision\(\{\s*tool: ('steward_\w+'|toolName),(.{0,30})/g)].map(match => [match[1], match[2]]));
  const silent = rows.filter(([, next]) => !next.startsWith(' pressed: ctx?.userPressed')).map(([tool]) => tool).sort();
  // Pages of their own, and what is no action or no button.
  assert.deepEqual([rows.length > 20, silent], [true, ["'steward_agreement'", "'steward_config_set'", "'steward_continue_stopped'", "'steward_memory_panel_clear'", "'steward_memory_panel_edit'", "'steward_memory_panel_restore'"]]);
});

test('nothing but the facts of the table gets in, and a wrong caller breaks nothing', async () => {
  await fresh();
  app.ActivityHooks.record('you', 'connector', { did: 'added', name: 'C:\\Users\\Zebra\\tool.exe', path: 'Zebra', command: 'Zebra', sessionId: '../Zebra' });
  app.ActivityHooks.record('Zebra', 'update', { did: 'Zebra' });
  app.ActivityHooks.record('you', 'Zebra', {});
  app.ActivityHooks.settingsChanged(null, null, 'you'); app.ActivityHooks.stewardDid({}); app.ActivityHooks.decided(null); app.ActivityHooks.turnDid({ executionOwner: {} }, null, null);
  assert.doesNotThrow(() => app.ActivityHooks.turnBegins({}).over());
  assert.deepEqual((await fresh()).map(({ ts, kind, ...row }) => row), [{ what: 'connector', by: 'you', did: 'added' }, { what: 'update', by: 'unknown' }]);
  // The technical entries stay what they were: none of these lines stands among them, nor takes the place of one.
  assert.ok((await app.readWorkbenchAudit(500)).every(row => row.type !== 'act'));
});

test('the list goes back day by day, and a day that cannot be read is one line', async () => {
  const file = day => path.join(logs, `workbench-${day}.ndjson`), row = (day, n, more) => JSON.stringify({ ts: `${day}T0${n}:00:00.000Z`, kind: 'act', what: 'update', by: 'you', did: 'added', ...more });
  const run = { what: 'turn_began', run: 'turn_night' };
  fs.writeFileSync(file('2026-01-01'), [...Array(70)].map((_, i) => row('2026-01-01', i % 10)).join('\n') + '\n');
  fs.writeFileSync(file('2026-01-02'), row('2026-01-02', 1) + '\n');
  app.__eval(`{ const real = readWorkbenchLogFile; readWorkbenchLogFile = async (file, ...more) => { if (file.includes('2026-01-02')) throw Object.assign(new Error('held'), { code: 'EBUSY' }); return real(file, ...more); }; }`);
  fs.writeFileSync(file('2026-01-03'), [row('2026-01-03', 1), 'broken', row('2026-01-03', 2, run), '{"kind":"turn_end"}'].join('\n') + '\n');
  fs.writeFileSync(file('2026-01-04'), [row('2026-01-04', 1, { what: 'turn', run: 'turn_night', how: 'done' }), ...[...Array(60)].map((_, i) => row('2026-01-04', i % 10))].join('\n') + '\n');
  try {
    let at = await read('2026-01-05');
    assert.deepEqual([at.entries.length, at.entries[0].ts, at.older], [61, '2026-01-04T09:00:00.000Z', '2026-01-04']);
    at = await read(at.older);
    // The turn of the night ended on the next day, which was shown before: it did not break off.
    assert.deepEqual([at.entries.length, at.entries.slice(0, 2).map(entry => entry.day || entry.what), at.older], [72, ['update', '2026-01-02'], '']);
    assert.deepEqual((await read('2025-12-31')).entries, []);
    assert.equal((await read()).keepDays, 30);
  } finally { for (const day of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']) fs.rmSync(file(day), { recursive: true, force: true }); }
});

// ── The page ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('every kind, with everything it may say, has its words in both languages', async () => {
  const page = openPage(), i18n = await page.load('i18n.js'), { actWho, actWhat, ACT_KINDS } = await page.load('activity-record.js'), { FACTS, WHO } = app.ActivityHooks;
  assert.deepEqual([...ACT_KINDS].sort(), [...Object.keys(FACTS), 'unreadable'].sort());
  const tools = [...new Set(fs.readdirSync(path.join(__dirname, '../../ruyi-workbench/app/src')).flatMap(file => [...fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', file), 'utf8')
    .matchAll(/stewardAppendDecision\(\{\s*tool: '(\w+)'/g)].map(match => match[1])))].filter(tool => !['steward_decide', 'steward_continue_stopped', 'user_stop'].includes(tool));
  assert.ok(tools.length > 15, tools.join(' '));
  for (const locale of ['zh-CN', 'en-US']) {
    await i18n.setLocale(locale);
    const wrong = [], check = (text, entry) => { if (/\[acts\.|\[settings\.|\[steward|\{\{|undefined|null|NaN/.test(text) || !text) wrong.push(text + ' ' + JSON.stringify(entry)); };
    for (const by of WHO) for (const via of [undefined, 'steward']) check(actWho({ by, via }), { by, via });
    for (const [what, checks] of Object.entries(FACTS)) {
      // Each value of each fact once, the others at their first value; and the bare entry with the first ones only.
      const values = Object.fromEntries(Object.entries(checks).map(([key, fact]) => [key, fact.words || { on: [true, false], kept: [undefined, true], days: [1, 30], steps: [1, 5], count: ['pass', 'threads_deleted'].includes(what) ? [1, 5] : [undefined, 1, 5], name: ['notes'], until: ['2026-12-25T08:00:00Z'], began: ['2026-12-25T08:00:00Z'],
        run: ['turn_1'], tool: tools, desktop: [undefined, true, false], watch: [undefined, true, false] }[key] || [undefined, 1, 5]]));
      if (['connector', 'component', 'skill'].includes(what)) values.name.push(undefined);
      if (what === 'switch') values.on.push(undefined);
      if (what === 'component') assert.ok(values.did.length === 3);
      if (what === 'turn') values.how = values.how.filter(how => how !== 'none');   // one that never began is not shown
      const first = Object.fromEntries(Object.entries(values).map(([key, list]) => [key, list[0]]));
      for (const [key, list] of Object.entries(values)) for (const value of list) for (const by of ['you', 'ruyi']) {
        const entry = { what, by, ts: '2026-12-25T08:00:00Z', ...first, [key]: value };
        check(actWhat(entry), entry);
      }
    }
    assert.deepEqual(wrong, [], locale);
    assert.deepEqual([...tools, 'steward_schedule_pause', 'steward_schedule_resume'].filter(tool => actWhat({ what: 'steward_did', tool, desktop: true }) === i18n.t('acts.steward.other')), [], 'every action of the steward has a name');
  }
  await i18n.setLocale('zh-CN');
  assert.equal(actWhat({ what: 'turn', how: 'done', command: 4, file: 5, files: 3 }), '开始了一轮，已经做完。用到：命令 4 次、文件工具 5 次。其间至少有 3 个文件变了。');
  assert.equal(actWhat({ what: 'turn', how: 'done' }), '开始了一轮，已经做完。只是查看和回答。');
  assert.equal(actWhat({ what: 'turn', how: 'failed' }), '开始了一轮，出错停住了。没有用过会改动东西的工具。');
  assert.deepEqual([actWhat({ what: 'crew', how: 'succeeded', steps: 1 }), actWhat({ what: 'crew', how: 'succeeded', steps: 5 })], ['叫的帮手做完了。', '5 步的班组做完了。']);
  await i18n.setLocale('en-US');
  assert.equal(actWhat({ what: 'turn', how: 'stopped', stop: 'you', mode: 'plan', desktop: 1 }), 'Began a turn, and it was stopped. You stopped it. Permission for this turn: Plan only. It used: the desktop (1).');
  assert.ok(!actWhat({ what: 'turn', how: 'broken' }).includes('only read'), 'nothing is claimed about a turn that broke off');
});
