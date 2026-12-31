'use strict';
// The user, 2026-12-31: how many services, connectors, roles, skills and folders somebody has is not the program's business.
// Until then the 21st service, the 11th connector, the 33rd role and the 65th folder were gone after the next save, without a word.
// Reading the settings again was one place. Others counted on their own: taking over connectors, putting them back, the skills and
// connectors of a thread the steward opens, the connectors of a role.
require('../lib/self-isolate-home');
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), os = require('node:os'), fs = require('node:fs');
// This test writes ~/.claude.json and deletes connectors: a home and a data folder of its own, whatever the environment says.
const OWN = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-no-count-'));
for (const name of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE']) process.env[name] = OWN;
delete process.env.CLAUDE_CONFIG_DIR;
test.after(() => fs.rmSync(OWN, { recursive: true, force: true }));
const { loadServerInternals } = require('../lib/server-internals');
const { normalizeConfig, normalizeAgentRole, stewardThreadResources, migrationImportMcp, migrationUndo, readConfig, mutateConfig, readProjectAgentRoles, saveProjectAgentRoles, scanMcpDropIns, invalidateMcpDropInCache, dataRoot } = loadServerInternals([
  'normalizeConfig', 'normalizeAgentRole', 'stewardThreadResources', 'migrationImportMcp', 'migrationUndo', 'readConfig', 'mutateConfig', 'readProjectAgentRoles', 'saveProjectAgentRoles', 'scanMcpDropIns', 'invalidateMcpDropInCache', 'dataRoot',
]);

for (const place of [dataRoot(), os.homedir()]) assert.equal(path.resolve(place), path.resolve(OWN), 'nobody\'s real folder');
const many = (n, row) => Array.from({ length: n }, (_, i) => row(i));

test('what somebody saved is all there after the configuration is read again', () => {
  const root = os.tmpdir(), raw = {
    providers: many(60, i => ({ id: 'service-' + i, label: 'Service ' + i, baseUrl: `https://s${i}.example/v1`, apiKey: 'k' + i, models: [{ id: 'm' + i }] })),
    externalMcpServers: many(40, i => ({ id: 'connector-' + i, label: 'c' + i, command: 'python', args: ['-V'] })),
    agentRoleOverrides: many(50, i => ({ id: 'role-' + i, label: 'r' + i, prompt: 'x' })),
    residentSkills: many(30, i => ({ id: 'skill-' + i, source: 'user' })),
    workspaces: many(150, i => ({ path: path.join(root, 'w' + i) })),
    additionalDirectories: many(45, i => path.join(root, 'd' + i)),
    dismissedMcpIds: many(120, i => 'gone-' + i),
  };
  let config = structuredClone(raw);
  for (let round = 0; round < 2; round++) { const read = normalizeConfig(config); config = structuredClone(read.config || read); }
  for (const [key, rows] of Object.entries(raw)) assert.equal(config[key].length, rows.length, key);
  assert.equal(config.providers[59].apiKey, 'k59', 'the last key, too');
});

test('connectors of another program are all taken over, and the ones an undo brings back find room beside any number', async () => {
  const servers = Object.fromEntries(many(25, i => ['theirs-' + i, { command: 'python', args: ['-V', String(i)] }]));
  fs.writeFileSync(path.join(os.homedir(), '.claude.json'), JSON.stringify({ mcpServers: servers }));
  await mutateConfig(async config => { config.autoImportClaudeCodeMcp = false; config.externalMcpServers = many(12, i => ({ id: 'mine-' + i, label: 'm' + i, command: 'python', args: ['-V'] })); });
  const answer = await migrationImportMcp(Object.keys(servers).map(id => ({ origin: 'claude-code', id })));
  assert.deepEqual([answer.added.length, answer.skipped], [25, []]);
  assert.equal((await readConfig()).externalMcpServers.length, 37);
  const folder = path.join(dataRoot(), 'migrations'), removed = { id: 'back', label: 'back', command: 'python', args: ['-V'], cwd: '', env: {}, enabled: true };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, '20261231T000000Z.json'), JSON.stringify({ schema: 1, id: '20261231T000000Z', createdAt: '2026-12-31T00:00:00.000Z', files: [{ kind: 'ruyi-config', file: path.join(dataRoot(), 'config.json'), items: [{ serverId: 'back', removed }] }] }));
  const undone = await migrationUndo({ id: '20261231T000000Z' });
  assert.deepEqual([undone.ok, undone.restored, undone.skipped], [true, 1, 0], JSON.stringify(undone));
  assert.ok((await readConfig()).externalMcpServers.some(server => server.id === 'back'));
});

test('a thread the steward opens takes as many skills and connectors as were chosen, in their order; a role names any number of connectors', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-many-')), ids = many(12, i => 'own-' + (11 - i));
  for (const id of ids) { const at = path.join(cwd, '.ruyi', 'skills', id); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'SKILL.md'), `---\nname: ${id}\ndescription: ${id}\n---\nText of ${id}`); }
  const config = { ...(await readConfig()), defaultWorkspace: cwd, desktopMcp: { enabled: false, autodetect: false }, activeProvider: 'p', providers: [{ id: 'p', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'm', models: [{ id: 'm' }] }] },
    ask = args => stewardThreadResources({ brief: { userText: 'x' }, ...args }, {}, config, { cwd });
  const chosen = await ask({ skills: ids }); assert.equal(chosen.ok, true, JSON.stringify(chosen)); assert.deepEqual(chosen.records.map(row => row.id), ids);
  const must = await ask({ requiredSkills: ids }); assert.deepEqual(must.selection?.requiredSkills, ids, JSON.stringify(must).slice(0, 400));
  const connectors = many(40, i => 'c' + i); config.externalMcpServers = connectors.map(id => ({ id, label: id, command: process.execPath, args: ['-v'], enabled: true }));
  const wide = await ask({ mcpServers: connectors }); assert.equal(wide.ok, true, JSON.stringify(wide)); assert.deepEqual(wide.selection.mcpServers, connectors);
  for (const wrong of [{ skills: 'own-1' }, { skills: [''] }, { skills: [3] }]) assert.equal((await ask(wrong)).ok, false, 'the shape is still looked at');
  assert.equal(normalizeAgentRole({ id: 'r', prompt: 'x', mcpServers: connectors }).mcpServers.length, 40);
  fs.rmSync(cwd, { recursive: true, force: true });
});

test('a very large file of project roles is shown to who edits it, so that saving cannot empty it', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-roles-')), file = path.join(cwd, '.ruyi', 'agents.json');
  fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, JSON.stringify({ roles: [{ id: 'kept', prompt: 'x' }], note: 'n'.repeat(17 * 1024 * 1024) }));
  assert.deepEqual((await readProjectAgentRoles(cwd)).length, 0, 'a turn does not read it');
  const shown = await readProjectAgentRoles(cwd, { forEdit: true }); assert.deepEqual(shown.map(role => role.id), ['kept']);
  assert.deepEqual((await saveProjectAgentRoles(cwd, shown)).map(role => role.id), ['kept']);
  assert.deepEqual(await readProjectAgentRoles(path.join(cwd, 'without'), { forEdit: true }), [], 'no file is no role');
  fs.rmSync(file); fs.mkdirSync(file); await assert.rejects(readProjectAgentRoles(cwd, { forEdit: true }), { code: /^storage\./ }, 'what cannot be read is not shown as empty');
  fs.rmSync(cwd, { recursive: true, force: true });
});

test('many connector folders: the longer a look at them takes, the longer it counts', () => {
  const root = path.join(dataRoot(), 'mcp'), wasNow = Date.now; let ahead = 0;
  const put = i => { const at = path.join(root, 'c' + i); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'ruyi-mcp.json'), JSON.stringify({ id: 'folder-' + i, label: 'f', command: 'python', args: ['-V'] })); };
  for (let i = 0; i < 300; i++) put(i);
  invalidateMcpDropInCache(); Date.now = () => wasNow() + ahead;
  const wasPerf = performance.now; let slow = 0; performance.now = () => (slow += 200);   // each look seems to take 200 ms
  try {
    const mine = () => scanMcpDropIns().filter(row => row.id.startsWith('folder-')).length;
    assert.equal(mine(), 300); put(300); ahead = 9000; assert.equal(mine(), 300, 'nine seconds later the first look still counts'); ahead = 11000; assert.equal(mine(), 301);
  } finally { Date.now = wasNow; performance.now = wasPerf; invalidateMcpDropInCache(); fs.rmSync(root, { recursive: true, force: true }); }
});
