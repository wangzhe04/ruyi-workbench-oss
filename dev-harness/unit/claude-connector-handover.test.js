'use strict';
// Saving a connector hands it over to Claude Code (`claude mcp add-json`). One start of that program takes about 1.5 s, and it
// refuses a name that it has. Saving used to wait for one start for every connector, 11 s with seven of them, nearly all refused.
//   - a save answers without waiting for the program;
//   - a connector that Claude Code has in the same form starts nothing;
//   - one hand-over at a time, with the settings of the moment it begins, and whoever asks later takes over the rest.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-handover-')), home = path.join(root, 'home'), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data));
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
// One start of the stand-in takes a tenth of a second, and up to ten on a computer that is busy with other tests. The limits for a real
// program (6 s for the version, 10 s for an entry, 15 s for all) then ended a hand-over that these tests wait for.
function transform(source) {
  for (const [limit, wide] of [['launchOptions(s), 6000);', 'launchOptions(s), 60000);'], ['const SYNC_BUDGET_MS = 15000;', 'const SYNC_BUDGET_MS = 300000;'], ['Math.min(remain, 10000)', 'Math.min(remain, 60000)']]) { assert.equal(source.split(limit).length, 2, limit); source = source.replace(limit, wide); }
  return source;
}
const app = require('../lib/server-internals').loadServerInternals(['applyConfigPatch', 'readConfig', 'syncMcpServersToClaude', 'claudeMcpSyncChains', 'DesktopLifetimeHooks', 'mutateMcpConnector', 'claudeHandoverStore', 'claudeKeepsConnector', 'claudeHandingOver', 'handleApi', 'RUNTIME', 'syncMcpServersToKimi', 'connectorsToClis', 'MigrationHooks'], { withEval: true, transform });

// The stand-in writes "+name" when it starts and "-name" when it ends. A hand-over does not end while the file `hold` is there.
// "?" is the question for the version, which comes before a hand-over.
const log = path.join(root, 'log'), hold = path.join(root, 'hold'), script = path.join(root, 'fake.js'), claude = path.join(root, process.platform === 'win32' ? 'claude.cmd' : 'claude');
fs.writeFileSync(script, `const fs = require('fs'), log = ${JSON.stringify(log)}, name = process.argv[2];
if (!name) { fs.appendFileSync(log, '?\\n'); process.exit(0); }
fs.appendFileSync(log, '+' + name + '\\n');
setInterval(() => { if (fs.existsSync(${JSON.stringify(hold)})) return; fs.appendFileSync(log, '-' + name + '\\n'); process.exit(0); }, 20);
`);
fs.writeFileSync(claude, process.platform === 'win32' ? `@"${process.execPath}" "${script}" %3\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${script}" "$3"\n`, { mode: 0o755 });
after(() => { try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a program that is still ending */ } });

const all = () => fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [], lines = () => all().filter(line => line !== '?');
const begin = (entries = {}) => { fs.rmSync(log, { force: true }); fs.rmSync(hold, { force: true }); fs.writeFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json'), JSON.stringify({ mcpServers: entries })); };
const wait = async what => { while (!what()) await new Promise(resolve => setTimeout(resolve, 10)); }, quiet = () => wait(() => !app.claudeMcpSyncChains.size);
const server = (id, more) => ({ id, label: id, enabled: true, command: process.execPath, args: ['-e', '0', id], cwd: root, ...more });
const stored = ({ command, args, env }) => ({ type: 'stdio', command, args, env: env || {} });   // as the real program stores it: without the folder
const save = externalMcpServers => app.applyConfigPatch({ externalMcpServers });
const minutes = { timeout: 480000 };   // a busy computer needs seconds for every start, and a test that is cut off goes on inside the next one

test('a save does not wait for Claude Code, and the connectors arrive there one after the other', minutes, async () => {
  await app.applyConfigPatch({ claudePath: claude, desktopMcp: { enabled: false }, enableMcpDropIn: false, toolbox: { autoDiscover: false } });
  begin(); fs.writeFileSync(hold, '');
  const saved = await Promise.race([save([server('one'), server('two')]).then(() => true), new Promise(resolve => { setTimeout(resolve, 10000, false).unref(); })]);
  assert.equal(saved, true, 'answered although the program is held');
  fs.rmSync(hold);
  await quiet();
  assert.deepEqual(lines(), ['+one', '-one', '+two', '-two']);
});

test('what Claude Code has already starts nothing; what is new or different does', minutes, async () => {
  begin({ one: stored(server('one')), two: stored(server('two', { args: ['other'] })), three: { type: 'http', url: 'http://127.0.0.1:1' } });
  await save([server('one'), server('two'), server('three')]);
  await quiet();
  assert.deepEqual(lines(), ['+two', '-two', '+three', '-three']);

  const mine = server('one', { env: { B: '2', A: '1' } }), same = stored(server('one', { env: { A: '1', B: '2' } }));
  begin({ one: same });
  await save([mine]);
  await quiet();
  assert.deepEqual(all(), [], 'nothing at all is started, not even for the version; the order of the variables does not matter');

  begin({ one: { ...same, cwd: path.join(root, 'elsewhere') } });
  await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual(lines(), ['+one', '-one'], 'another folder is a difference');

  begin(); fs.writeFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json'), '{ broken');
  await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual(lines(), ['+one', '-one'], 'not readable: the program is asked, as before');
});

test('the usual place in the home folder counts, unless the program prefers an older one', minutes, async () => {
  const dir = process.env.CLAUDE_CONFIG_DIR, older = path.join(home, '.claude', '.config.json');
  await save([server('one')]); await quiet();
  begin();
  delete process.env.CLAUDE_CONFIG_DIR;
  try {
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { one: stored(server('one')) } }));
    await app.syncMcpServersToClaude(await app.readConfig());
    assert.deepEqual(all(), []);
    fs.mkdirSync(path.dirname(older), { recursive: true }); fs.writeFileSync(older, '{}');
    await app.syncMcpServersToClaude(await app.readConfig());
    assert.deepEqual(lines(), ['+one', '-one']);
  } finally { process.env.CLAUDE_CONFIG_DIR = dir; fs.rmSync(older, { force: true }); }
});

test('the start of Ruyi asks with settings that are seconds old: the ones of now are handed over', minutes, async () => {
  await save([server('old')]); await quiet();
  const atTheStart = await app.readConfig();
  begin(); fs.writeFileSync(hold, '');
  await save([server('new')]);
  void app.syncMcpServersToClaude(atTheStart);
  fs.rmSync(hold);
  await quiet();
  assert.deepEqual(lines(), ['+new', '-new']);
});

test('one at a time: who asks later takes over the rest, and a closing Ruyi leaves it to the next start', minutes, async () => {
  begin(); fs.writeFileSync(hold, '');
  await save([server('a'), server('wrong')]);
  await wait(() => lines().includes('+a'));
  await save([server('a'), server('passed-over')]);
  await save([server('right')]);
  fs.rmSync(hold);
  await quiet();
  assert.deepEqual(lines(), ['+a', '-a', '+right', '-right']);

  begin(); fs.writeFileSync(hold, '');
  await save([server('b'), server('c')]);
  await wait(() => lines().includes('+b'));
  const closing = app.DesktopLifetimeHooks.closing;
  app.DesktopLifetimeHooks.closing = () => true;
  try { fs.rmSync(hold); await quiet(); assert.deepEqual(lines(), ['+b', '-b']); } finally { app.DesktopLifetimeHooks.closing = closing; }
});

// From here on the stand-in keeps the settings as the real program does: it refuses a name that it has, drops the folder, and removes.
const keeper = path.join(root, 'keeper.js'), keeping = path.join(root, process.platform === 'win32' ? 'keeping.cmd' : 'keeping'), settings = () => path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json');
fs.writeFileSync(keeper, `const fs = require('fs'), file = require('path').join(process.env.CLAUDE_CONFIG_DIR, '.claude.json'), [, , mcp, what, name, entry] = process.argv;
const meanwhile = ${JSON.stringify(path.join(root, 'meanwhile.js'))};
if (mcp !== 'mcp') { if (fs.existsSync(meanwhile)) { const all = JSON.parse(fs.readFileSync(file, 'utf8')); require(meanwhile)(all.mcpServers); fs.writeFileSync(file, JSON.stringify(all)); fs.rmSync(meanwhile); } process.exit(0); }
const all = JSON.parse(fs.readFileSync(file, 'utf8')), has = Object.hasOwn(all.mcpServers, name);
fs.appendFileSync(${JSON.stringify(log)}, (what === 'remove' ? '-' : '+') + name + '\\n');
if (what === 'remove') { if (!has) process.exit(1); delete all.mcpServers[name]; }
else { if (has) { console.error('MCP server ' + name + ' already exists in user config'); process.exit(1); } const { type, command, args, env } = JSON.parse(entry); all.mcpServers[name] = { type, command, args, env }; }
fs.writeFileSync(file, JSON.stringify(all));
`);
fs.writeFileSync(keeping, process.platform === 'win32' ? `@"${process.execPath}" "${keeper}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${keeper}" "$@"\n`, { mode: 0o755 });
const { mutateMcpConnector, claudeHandoverStore } = app;
const inClaude = () => JSON.parse(fs.readFileSync(settings(), 'utf8')).mcpServers, record = () => JSON.parse(fs.readFileSync(claudeHandoverStore.filePath(), 'utf8'));
const change = async (op, id, more) => { const done = await mutateMcpConnector({ op, id, ...more }); await quiet(); assert.equal(done.ok, true, done.error); return done; };
const KEY = 'crm-key-' + '1234567890';
async function handedOver(...servers) { await app.applyConfigPatch({ claudePath: keeping, externalMcpServers: [] }); await quiet(); begin(); fs.rmSync(claudeHandoverStore.filePath(), { force: true }); await save(servers); await quiet(); }

test('what Ruyi put there goes again when it is switched off, removed or changed, and comes back when it is switched on', minutes, async () => {
  await handedOver(server('crm', { env: { CRM_KEY: KEY } }), server('other'));
  assert.deepEqual(Object.keys(inClaude()), ['crm', 'other']);
  assert.equal(JSON.stringify(record()).includes(KEY), false, 'the record holds no value');
  assert.equal((await change('set-enabled', 'crm', { enabled: false })).claudeKeeps, undefined);
  assert.deepEqual([Object.keys(inClaude()), fs.readFileSync(settings(), 'utf8').includes(KEY)], [['other'], false]);
  await change('set-enabled', 'crm', { enabled: true });
  assert.equal(inClaude().crm.env.CRM_KEY, KEY);
  await change('upsert', 'crm', { server: { env: { CRM_KEY: 'a-new-key' } } });
  assert.equal(inClaude().crm.env.CRM_KEY, 'a-new-key', 'a changed key arrives');
  await save([server('other')]); await quiet();
  assert.deepEqual(Object.keys(inClaude()), ['other'], 'removed in the settings page');
  await change('remove', 'other');
  assert.deepEqual([inClaude(), record().entries], [{}, {}]);
});

test('an entry that only looks like ours, or that somebody changed there, is never touched, and Ruyi says that it is still there', minutes, async () => {
  const own = stored(server('crm', { env: { CRM_KEY: KEY } }));
  await handedOver();
  begin({ crm: own });
  await save([server('crm', { env: { CRM_KEY: KEY } }), server('mine')]); await quiet();
  assert.deepEqual([Object.keys(inClaude()), Object.keys(record().entries)], [['crm', 'mine'], ['mine']], 'the same entry was there before: it is not ours');
  for (const [op, more] of [['set-enabled', { enabled: false }], ['remove', {}]]) assert.equal((await change(op, 'crm', more)).claudeKeeps, 'entry', op);
  assert.deepEqual(inClaude().crm, own);
  // Ours, but the user has changed it there.
  const file = JSON.parse(fs.readFileSync(settings(), 'utf8')); file.mcpServers.mine.args.push('--mine'); fs.writeFileSync(settings(), JSON.stringify(file));
  assert.equal((await change('remove', 'mine')).claudeKeeps, 'entry');
  assert.deepEqual([inClaude().mine.args.at(-1), lines().filter(line => line.startsWith('-'))], ['--mine', []]);
});

test('a record from another computer, a damaged one or unreadable settings prove nothing', minutes, async () => {
  await handedOver(server('crm')); const book = record();
  fs.writeFileSync(claudeHandoverStore.filePath(), JSON.stringify({ ...book, place: 'a'.repeat(64) }));
  assert.equal((await change('set-enabled', 'crm', { enabled: false })).claudeKeeps, 'entry');
  assert.deepEqual(Object.keys(inClaude()), ['crm']);
  for (const text of ['{ broken', JSON.stringify({ schema: 1, place: book.place, entries: { crm: 'yes', other: 1 } })]) {
    fs.writeFileSync(claudeHandoverStore.filePath(), text); await app.syncMcpServersToClaude(await app.readConfig());
    assert.deepEqual(Object.keys(inClaude()), ['crm']);
  }
  fs.writeFileSync(claudeHandoverStore.filePath(), JSON.stringify(book)); fs.rmSync(log, { force: true });
  const whole = fs.readFileSync(settings(), 'utf8'); fs.writeFileSync(settings(), whole + '{');
  await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual([lines(), record()], [[], book]);
  fs.writeFileSync(settings(), whole); await app.syncMcpServersToClaude(await app.readConfig());
  assert.deepEqual(inClaude(), {}, 'and with the true record it goes');
  // Without the program nobody can take out even our own, so it is said.
  await change('set-enabled', 'crm', { enabled: true });
  assert.deepEqual([await app.claudeKeepsConnector({ claudePath: keeping }, 'crm'), await app.claudeKeepsConnector({ claudePath: '', externalMcpServers: [server('crm', { args: ['other'] })] }, 'crm'), await app.claudeKeepsConnector({ claudePath: '' }, 'none')], ['', 'values', '']);
});

// What the user does in Claude Code while Ruyi is at it: runs between Ruyi's look at the settings and its first change.
const meanwhile = body => fs.writeFileSync(path.join(root, 'meanwhile.js'), `module.exports = servers => { ${body} };`);
const edit = body => { const file = JSON.parse(fs.readFileSync(settings(), 'utf8')); body(file.mcpServers); fs.writeFileSync(settings(), JSON.stringify(file)); };

test('what the user took out or typed in there is the user\'s, also when it looks the same and Ruyi once wrote such an entry', minutes, async () => {
  const crm = server('crm', { env: { CRM_KEY: KEY } }), own = stored(crm);
  // Taken out there, switched off here, and typed in again there.
  await handedOver(crm); edit(servers => { delete servers.crm; });
  await change('set-enabled', 'crm', { enabled: false }); assert.deepEqual(record().entries, {});
  edit(servers => { servers.crm = own; });
  await app.syncMcpServersToClaude(await app.readConfig()); assert.deepEqual(inClaude().crm, own);
  // Typed in there in the same moment: the program refuses ours.
  await handedOver(); meanwhile(`servers.crm = ${JSON.stringify(own)};`);
  await save([crm]); await quiet(); assert.deepEqual([inClaude().crm, record().entries], [own, {}]);
  assert.equal((await change('remove', 'crm')).claudeKeeps, 'entry'); assert.deepEqual(inClaude().crm, own);
  // Changed there in the moment in which Ruyi is about to take it out.
  await handedOver(crm); meanwhile("servers.crm.args.push('--mine');");
  await change('set-enabled', 'crm', { enabled: false }); assert.equal(inClaude().crm.args.at(-1), '--mine');
});

test('settings of Ruyi that cannot be read take nothing out of Claude Code', minutes, async () => {
  await handedOver(server('crm'), server('other'));
  const { readConfig } = app, empty = { ...(await readConfig()), externalMcpServers: [], privacyPolicyRecoveryRequiredV1: true };   // what a damaged config.json gives at the start
  begin(inClaude()); app.__eval('globalThis.__realRead = readConfig;'); globalThis.__empty = empty;
  app.__eval('readConfig = async () => globalThis.__empty;');
  try { await app.syncMcpServersToClaude(empty); } finally { app.__eval('readConfig = globalThis.__realRead;'); }
  assert.deepEqual([Object.keys(inClaude()), all()], [['crm', 'other'], []]);
});

test('an entry from an earlier version keeps its key, and Ruyi says so, also while a hand-over is under way', minutes, async () => {
  await handedOver(server('one')); edit(servers => { servers.crm = stored(server('crm', { env: { CRM_KEY: KEY } })); });
  await save([server('one'), server('crm', { env: { CRM_KEY: KEY } })]); await quiet();
  assert.equal((await change('set-enabled', 'crm', { enabled: true })).claudeKeeps, undefined, 'the same there: nothing to tell');
  assert.equal((await change('upsert', 'crm', { server: { env: { CRM_KEY: 'a-new-key' } } })).claudeKeeps, 'values');
  assert.equal(inClaude().crm.env.CRM_KEY, KEY);
  await mutateMcpConnector({ op: 'set-enabled', id: 'one', enabled: false });   // its hand-over is still running
  assert.equal((await change('set-enabled', 'crm', { enabled: false })).claudeKeeps, 'entry');
  // Also in the second in which the program is refusing Ruyi's entry of that name, and while the settings wait for a decision.
  await change('set-enabled', 'crm', { enabled: true }); app.claudeHandingOver.clear();
  const adding = app.syncMcpServersToClaude(await app.readConfig()), seen = [];
  while (app.claudeMcpSyncChains.size) { seen.push(app.claudeHandingOver.has('crm')); await new Promise(resolve => setTimeout(resolve, 5)); }
  await adding; assert.equal(seen.includes(true), false);
  await handedOver(server('crm')); const settled = { ...(await app.readConfig()), externalMcpServers: [] };
  assert.deepEqual([await app.claudeKeepsConnector(settled, 'crm'), await app.claudeKeepsConnector({ ...settled, privacyPolicyRecoveryRequiredV1: true }, 'crm')], ['', 'entry']);
});

// Kimi Code reads its connectors from one file and nowhere else. It used to follow a save of the settings page only; a connector that
// was switched off or removed with its own button stayed there, with its keys, until the next turn or the next start.
test('Kimi Code\'s settings follow at once, too: switched off, on, changed, removed, imported', { timeout: 480000 }, async t => {
  const file = path.join(process.env.KIMI_CODE_HOME, 'mcp.json'), inKimi = () => { try { const { mcpServers } = JSON.parse(fs.readFileSync(file, 'utf8')); delete mcpServers.ruyi; return mcpServers; } catch { return {}; } };
  const soon = async (what, why) => { for (const end = Date.now() + 60000; !what(); await new Promise(resolve => setTimeout(resolve, 20))) if (Date.now() > end) assert.fail(why + ': ' + Object.keys(inKimi())); };
  t.after(() => app.applyConfigPatch({ agentCliType: 'claude', externalMcpServers: [] }));
  fs.mkdirSync(process.env.KIMI_CODE_HOME, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ mcpServers: { mine: { command: 'my-own' } } }));
  await app.applyConfigPatch({ claudePath: keeping, agentCliType: 'kimi', includeWorkbenchMcp: true, externalMcpServers: [] }); begin();
  await save([server('crm', { env: { CRM_KEY: KEY } }), server('other')]);
  await soon(() => inKimi().crm, 'the settings page');
  await change('set-enabled', 'crm', { enabled: false }); await soon(() => !inKimi().crm, 'switched off'); assert.equal(fs.readFileSync(file, 'utf8').includes(KEY), false, 'and its key is gone');
  await change('set-enabled', 'crm', { enabled: true }); await soon(() => inKimi().crm, 'switched on');
  await change('upsert', 'crm', { server: { env: { CRM_KEY: 'a-new-key' } } }); await soon(() => inKimi().crm.env.CRM_KEY === 'a-new-key', 'changed');
  await change('remove', 'other'); await soon(() => !inKimi().other, 'removed');
  assert.deepEqual(Object.keys(inKimi()), ['mine', 'crm'], 'what the user has there stays');

  const web = require('node:http').createServer((req, res) => app.handleApi(req, res, req.url)); app.RUNTIME.token = 't';
  await new Promise(done => web.listen(0, '127.0.0.1', done)); t.after(() => { web.closeAllConnections(); web.close(); });
  const post = async (url, body) => (await fetch(`http://127.0.0.1:${web.address().port}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: JSON.stringify(body) })).json();
  assert.equal((await post('/api/mcp/import-config/apply', { servers: [server('fromlist')] })).ok, true); await soon(() => inKimi().fromlist, 'imported from a list');
  const folder = path.join(root, 'folder'); fs.mkdirSync(folder); fs.writeFileSync(path.join(folder, 'ruyi-mcp.json'), JSON.stringify(server('fromfolder')));
  const imported = await post('/api/mcp/import-folder', { path: folder }); assert.equal(imported.ok, true, JSON.stringify(imported)); await soon(() => Object.keys(inKimi()).length === 4, 'imported from a folder');

  // Claude Code is chosen in the settings, but a thread that works with Kimi has put the connectors there: they follow all the same.
  await app.applyConfigPatch({ agentCliType: 'claude' }); await soon(() => !inKimi().crm, 'changing over takes them out');
  await change('set-enabled', 'fromlist', { enabled: false }); await quiet(); await new Promise(resolve => setTimeout(resolve, 200)); assert.deepEqual(Object.keys(inKimi()), ['mine'], 'nothing goes there while Kimi is not used');
  await app.syncMcpServersToKimi(await app.readConfig()); assert.ok(inKimi().crm);
  await change('remove', 'crm'); await soon(() => !inKimi().crm, 'removed while a thread uses Kimi');
  // A damaged config.json is no reason to take anything out.
  assert.ok(inKimi().fromfolder);
  const before = fs.readFileSync(file, 'utf8'); globalThis.__empty = { ...(await app.readConfig()), externalMcpServers: [], privacyPolicyRecoveryRequiredV1: true };
  app.__eval('globalThis.__realRead = readConfig; readConfig = async () => globalThis.__empty;');
  try { await app.connectorsToClis(globalThis.__empty); } finally { app.__eval('readConfig = globalThis.__realRead;'); }
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

// The migration centre is the third way: it imports from other programs, repairs or removes connectors that lead into an old folder of
// Ruyi, and takes all of that back.
test('Kimi Code\'s settings follow the migration centre, too: imported, repaired or removed there, and undone', { timeout: 480000 }, async t => {
  const file = path.join(process.env.KIMI_CODE_HOME, 'mcp.json'), inKimi = () => { try { const { mcpServers } = JSON.parse(fs.readFileSync(file, 'utf8')); delete mcpServers.ruyi; return mcpServers; } catch { return {}; } };
  const { apply, undo, scan } = app.MigrationHooks, codex = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'config.toml');
  const removable = async () => (await scan()).refs.filter(ref => ref.serverId === 'crm' && ['kimi', 'ruyi'].includes(ref.owner));
  t.after(() => app.applyConfigPatch({ agentCliType: 'claude', externalMcpServers: [] }));
  fs.mkdirSync(process.env.KIMI_CODE_HOME, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ mcpServers: { mine: { command: 'my-own' } } }));
  await app.applyConfigPatch({ claudePath: keeping, agentCliType: 'kimi', includeWorkbenchMcp: true, externalMcpServers: [] }); begin();
  fs.mkdirSync(path.dirname(codex), { recursive: true }); fs.writeFileSync(codex, '[mcp_servers.fromcodex]\ncommand = "node"\nargs = ["-e", "0"]\n');
  assert.deepEqual((await apply({ importMcp: [{ origin: 'codex', id: 'fromcodex' }] })).mcp.added, ['fromcodex']); assert.deepEqual(Object.keys(inKimi()), ['mine', 'fromcodex'], 'imported');

  // A connector whose program is only in an old folder of Ruyi can only be removed; Kimi has a copy of it, with its key.
  const old = path.join(root, 'old', 'Ruyi-v1'), put = (name, body) => { fs.mkdirSync(path.dirname(path.join(old, name)), { recursive: true }); fs.writeFileSync(path.join(old, name), body); };
  put('app/server.js', '//'); put('package.json', JSON.stringify({ name: 'ruyi-workbench', version: '1.0.0' })); put('Start-Workbench.cmd', ''); put('tools/only-there.js', '//');
  const crm = server('crm', { args: [path.join(old, 'tools', 'only-there.js')], env: { CRM_KEY: KEY } });
  await save([crm]); assert.deepEqual(Object.keys(inKimi()), ['mine', 'crm']);
  await apply({ rewriteRefs: (await removable()).filter(ref => ref.owner === 'ruyi').map(ref => ref.id) }); assert.deepEqual(Object.keys(inKimi()), ['mine'], 'removed'); assert.equal(fs.readFileSync(file, 'utf8').includes(KEY), false);
  await undo({}); assert.equal(inKimi().crm.env.CRM_KEY, KEY, 'undone');
  // Both at once, and undone: the copy is still Ruyi's and goes with the connector. It does not turn into an entry of the user.
  const both = await removable(); assert.deepEqual(both.map(ref => ref.owner).sort(), ['kimi', 'ruyi']);
  await apply({ rewriteRefs: both.map(ref => ref.id) }); assert.deepEqual(Object.keys(inKimi()), ['mine']);
  const back = await undo({}); assert.deepEqual([back.ok, back.skipped, inKimi().crm.env.CRM_KEY], [true, 0, KEY]);
  await change('remove', 'crm'); await app.connectorsToClis(await app.readConfig()); assert.deepEqual(Object.keys(inKimi()), ['mine']);
});
