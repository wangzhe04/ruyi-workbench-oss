'use strict';
// What Ruyi wrote into the settings of Kimi Code is taken back (plan 167, 1.3): entry by entry, only what is ours, with a copy first, and
// by the list rather than by a mark "done". The list and the entries are those of 3.3. Invented homes only.
const { test, after, beforeEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-kimi-leftovers-')), home = path.join(root, 'home'), data = path.join(root, 'data'), kimi = path.join(home, '.kimi-code');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, data)); delete process.env.KIMI_CODE_HOME;
for (const dir of [data, kimi, path.join(home, '.claude')]) fs.mkdirSync(dir, { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['MigrationHooks', 'KimiLeftovers', 'readConfig', 'writeConfig', 'syncClaudeCliSettings', 'agentCliHomes']);
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

const file = path.join(kimi, 'mcp.json'), list = path.join(data, 'kimi-mcp-sync.json'), read = at => JSON.parse(fs.readFileSync(at, 'utf8'));
const write = (at, value) => fs.writeFileSync(at, typeof value === 'string' ? value : JSON.stringify(value, null, 2)), copies = () => fs.readdirSync(kimi).filter(name => name.startsWith('mcp.json.bak-ruyi-'));
const connector = (id, more) => ({ id, label: id, enabled: true, command: 'node', args: [id + '.js'], env: { KEY: 'k' }, ...more });
// As 3.3 wrote it: the variables of the process that wrote are blanked, whichever they were.
const asWritten = (id, more) => ({ command: 'node', args: [id + '.js'], env: { WCW_TOKEN: '', ANTHROPIC_API_KEY: '', RUYI_INTERNAL_MCP_CAP: '', KEY: 'k' }, ...more });
const mine = { command: 'my-own', args: ['x'] }, gone = path.join(root, 'ruyi-3.3.0');
const ruyi = { command: process.execPath, args: [path.resolve(__dirname, '../../ruyi-workbench/app/server.js'), 'mcp'], env: { RUYI_HOME: data }, startupTimeoutMs: 60000, toolTimeoutMs: 900000 };
const of33 = () => ({ ...ruyi, command: path.join(gone, 'Ruyi.exe'), args: ['mcp'] });
const takeBack = async () => app.KimiLeftovers.takeBack(await app.readConfig());

beforeEach(async () => {
  for (const name of fs.readdirSync(kimi)) fs.rmSync(path.join(kimi, name), { recursive: true }); for (const at of [list, path.join(data, 'data-origin-v1.json')]) fs.rmSync(at, { force: true });
  await app.writeConfig({ ...(await app.readConfig()), agentCliType: 'kimi', externalMcpServers: [connector('crm'), connector('wiki')], desktopMcp: { enabled: false, autodetect: false }, enableMcpDropIn: false, toolbox: { autoDiscover: false } });
});

test('ours goes, what stood there before comes back, what somebody changed or wrote stays, and a copy is made first', async () => {
  const before = { mcpServers: { mine, ruyi: of33(), 'winclaude-workbench': ruyi, crm: asWritten('crm'), wiki: asWritten('wiki', { args: ['wiki.js', '--changed-by-hand'] }), 'toolbox-voice': { command: process.execPath, args: ['server.js'], cwd: path.join(gone, 'components', 'voice') },
    'toolbox-of-somebody': { command: 'node', args: ['theirs.js'], cwd: home } }, theme: 'dark' }, text = '\n' + JSON.stringify(before);
  write(file, text); write(list, { managedIds: ['ruyi', 'winclaude-workbench', 'crm', 'wiki', 'toolbox-voice', 'toolbox-of-somebody', 'not-there'], previous: { ruyi: null, crm: { command: 'their-crm' }, wiki: { command: 'their-wiki' } } });
  const done = await takeBack();
  assert.deepEqual(done.restored, ['ruyi', 'winclaude-workbench', 'crm', 'toolbox-voice']); assert.deepEqual(done.kept, ['wiki', 'toolbox-of-somebody']);
  assert.deepEqual(read(file), { mcpServers: { mine, crm: { command: 'their-crm' }, wiki: before.mcpServers.wiki, 'toolbox-of-somebody': before.mcpServers['toolbox-of-somebody'] }, theme: 'dark' });
  assert.equal(copies().length, 1); assert.equal(fs.readFileSync(path.join(kimi, copies()[0]), 'utf8'), text, 'the copy is the file as it was');
  assert.deepEqual([read(list).managedIds, read(list).previous], [[], {}]);
  const now = fs.readFileSync(file, 'utf8'); assert.deepEqual(await takeBack(), { restored: [], kept: [] }); assert.equal(fs.readFileSync(file, 'utf8'), now); assert.equal(copies().length, 1, 'a list that is done does nothing');
});

test('back on 3.3 and forward again: its new list is taken back too', async () => {
  write(file, { mcpServers: { mine, ruyi } }); write(list, { managedIds: ['ruyi'], previous: { ruyi: null } }); await takeBack(); const { place } = read(list); assert.ok(place);
  write(file, { mcpServers: { mine, ruyi: of33(), crm: asWritten('crm') } }); write(list, { managedIds: ['ruyi', 'crm'], previous: { ruyi: null, crm: null }, place });   // 3.3 keeps what it does not know
  assert.deepEqual((await takeBack()).restored, ['ruyi', 'crm']); assert.deepEqual(read(file), { mcpServers: { mine } });
});

test('a list from another computer, or from before the data was moved here, touches nothing', async () => {
  const there = { mcpServers: { mine, ruyi, crm: asWritten('crm') } }, names = { managedIds: ['ruyi', 'crm'], previous: { ruyi: null, crm: null } };
  write(file, there); const text = fs.readFileSync(file, 'utf8');
  write(list, { ...names, place: 'of another computer' }); await takeBack();
  write(list, names); const old = new Date(Date.now() - 60000); fs.utimesSync(list, old, old); write(path.join(data, 'data-origin-v1.json'), { schema: 1 }); await takeBack();
  assert.equal(fs.readFileSync(file, 'utf8'), text); assert.deepEqual(copies(), []); assert.deepEqual(read(list), names, 'and the list stays as it is');
  fs.utimesSync(path.join(data, 'data-origin-v1.json'), old, new Date(old - 60000)); await takeBack(); assert.deepEqual(read(file), { mcpServers: { mine } }, 'written here after the move: this computer');
});

test('no file, a file that cannot be read, or a list that cannot be read: nothing is made and nothing is touched', async () => {
  write(list, { managedIds: ['ruyi'], previous: {} });
  await takeBack(); assert.deepEqual(fs.readdirSync(kimi), []);
  for (const bad of ['{ "mcpServers": { "ruyi": ', '[]', '{"mcpServers":[]}']) { write(file, bad); await takeBack(); assert.equal(fs.readFileSync(file, 'utf8'), bad); }
  assert.deepEqual(copies(), []); assert.deepEqual(read(list).managedIds, ['ruyi'], 'looked at again at the next start');
  write(file, { mcpServers: { ruyi } }); write(list, '{ half'); const text = fs.readFileSync(file, 'utf8');
  await app.MigrationHooks.takeBackFromKimi(await app.readConfig()); assert.equal(fs.readFileSync(file, 'utf8'), text);
});

test('the name of its model comes out of the settings of Claude Code, if it is the one Ruyi wrote', async () => {
  const settings = path.join(app.agentCliHomes().claude, 'settings.json'), record = path.join(data, 'claude-settings-sync.json');
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  const after = async model => { write(settings, { theirs: true, model }); write(record, { model: 'kimi-code/k3' }); await app.syncClaudeCliSettings(await app.readConfig()); return read(settings).model; };
  assert.equal(await after('kimi-code/k3'), undefined); assert.equal(await after('opus'), 'opus', 'a model that the person wrote there stays');
});
