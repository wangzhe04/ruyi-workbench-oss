'use strict';
// A file that cannot be read right now is not an empty file. Everything that reads a file, changes it and writes it back refuses the save
// then, says so, and leaves the file as it is (01-config readForUpdate / readJsonForUpdate). A damaged file of the program is kept beside it
// before it is written again; a damaged file in the user's project is left alone. Changes that come at the same time are made one after another.
// Real functions of the program on an invented data folder; another program that holds a file is played by the hooks below.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), { Readable } = require('node:stream');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 读不了-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'RUNTIME', 'handleApi', 'send', 'sendError', 'flushWorkbenchLogs', 'flushSessionIndex', 'sessionWriteChains', 'EventStreamHooks',
  'createSession', 'loadSession', 'saveSession', 'backgroundJobFile', 'readBackgroundJobs', 'persistBackgroundJob', 'stewardMemoryPath', 'stewardMutateMemory',
  'saveMemory', 'readMemoryItem', 'migrateMemory', 'projectKeyForCwd', 'memoryProjectDir', 'memoryUsageFile', 'touchMemoryUsage', 'readMemoryUsageState', 'memoryRelationsFile', 'proposeMemoryRelation', 'confirmMemoryRelation',
  'deleteMemoryRelation', 'readMemoryRelations', 'memoryProposalStateFile', 'readMemoryProposalState', 'writeMemoryProposalState', 'decideMemoryProposal', 'replayPendingMemoryProposal', 'applyMemoryBatchProposal', 'deleteSession',
  'saveAgentWorkflow', 'deleteAgentWorkflow', 'getAgentWorkflowLayers', 'projectAgentWorkflowsFile', 'projectAgentRoleFile', 'saveProjectAgentRoles', 'saveUserPlaybook', 'deleteUserPlaybook', 'loadAllPlaybooks', 'setSessionSkillsCore', 'syncAgentInstructionImports', 'agentInstructionImportFile', 'recordEngineTranscript', 'engineTranscriptLedgerPath', 'sweepEngineTranscriptsStore', 'claudeProjectDirKey', 'claudeProjectsRoot', 'sessionPath'], { withEval: true });
for (const name of ['detectClaudePath', 'detectKimiPath']) api.__eval(name + " = () => ''");     // asking this computer for its CLI takes seconds

// ---- the disk: a file can be held by another program for all reads, for the next few, or against deleting and renaming
const real = { open: fsp.open, readFile: fsp.readFile, unlink: fsp.unlink, rename: fsp.rename }; let held = new Map(), kept = null;
const busy = () => Object.assign(Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
const look = file => { const left = held.get(String(file)); if (left === undefined) return; if (left <= 1) held.delete(String(file)); else held.set(String(file), left - 1); throw busy(); };
for (const name of ['open', 'readFile']) fsp[name] = async (file, ...rest) => { if (typeof file === 'string') look(file); return real[name](file, ...rest); };
for (const name of ['unlink', 'rename']) fsp[name] = async (file, ...rest) => { if (String(file) === kept) throw busy(); return real[name](file, ...rest); };
const hold = (file, reads = Infinity) => held.set(String(file), reads), release = () => { held = new Map(); kept = null; };

const PROJECT = path.join(root, '项目'), read = file => fs.readFileSync(file, 'utf8'), json = file => JSON.parse(read(file));
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body, null, 2)); return file; };
put(api.paths.config, { configSchema: 7, defaultWorkspace: PROJECT, desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false }); fs.mkdirSync(api.paths.logs, { recursive: true }); fs.mkdirSync(PROJECT);
Object.assign(api.RUNTIME, { token: 'invented', port: 1 });
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging
runner.afterEach(release);
runner.after(async () => { release(); await Promise.allSettled([...api.sessionWriteChains.values()]); await api.flushSessionIndex(); await api.flushWorkbenchLogs({ allowFailure: true }); Object.assign(fsp, real); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

// The save is refused with a reason that names the file, and not one byte has changed.
async function refused(file, save, code = 'storage.read_failed') {
  const before = read(file); await assert.rejects(async () => save(), error => { assert.equal(error.code, code, error.stack); assert.equal(error.apiParams.file, path.basename(file)); return true; });
  assert.equal(read(file), before, 'the file is as it was');
}
const answer = async (method, url, body) => {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body || {}))]), { method, url, headers: { host: '127.0.0.1:' + api.RUNTIME.port, 'x-wcw-token': api.RUNTIME.token }, socket: { remoteAddress: '127.0.0.1' } });
  const got = {}, response = { writableEnded: false, writeHead(status) { got.status = status; }, end(text) { got.body = JSON.parse(text || '{}'); }, on() {}, once() {}, setHeader() {} };
  await Promise.resolve(api.handleApi(request, response, url.split('?')[0])).catch(error => api.sendError(response, error)); return got;
};

// ---- lists that one new entry used to replace

test('a file that is held for a moment only is waited for, and nobody notices', async () => {
  await api.saveMemory({ id: 'kurz', scope: 'global', name: 'Kurz', description: 'd', body: 'b', importance: 'important' }, PROJECT); const file = path.join(api.paths.memory, 'global', 'kurz.md');
  hold(file, 2); assert.equal((await api.saveMemory({ id: 'kurz', scope: 'global', name: 'Kurz', description: 'd', body: 'neu' }, PROJECT)).ok, true);
  assert.match(read(file), /importance: important[\s\S]*neu/);
});

test('finished background work: while the list cannot be read, the new result is shown in the chat and the list stays', async () => {
  const chat = await api.createSession({ title: 'Hintergrund', cwd: PROJECT }), job = n => ({ id: 'job_' + n, sessionId: chat.id, status: 'succeeded', output: 'Ergebnis ' + n, completedAt: '2026-12-01T00:00:0' + n + '.000Z' });
  assert.equal(await api.persistBackgroundJob(job(1)), true); assert.equal(await api.persistBackgroundJob(job(2)), true);
  const file = api.backgroundJobFile(chat.id), before = read(file); hold(file);
  assert.equal(await api.persistBackgroundJob(job(3)), false, 'it says that it was not saved'); assert.equal(read(file), before);
  await assert.rejects(api.EventStreamHooks.forgetBackgroundJobs(chat.id, ['job_1']), { code: 'storage.read_failed' }); assert.equal(read(file), before);
  let went = 0; await assert.rejects(api.EventStreamHooks.rewindBackgroundJobs(chat.id, ['job_2'], async () => { went++; }), { code: 'storage.read_failed' }); assert.equal(went, 0, 'nothing was taken back in the project either');
  release(); assert.equal(await api.persistBackgroundJob(job(4)), true); assert.deepEqual(json(file).map(row => row.id), ['job_1', 'job_2', 'job_4']);
  put(file, '[{"id":"job_1",'); assert.equal(await api.persistBackgroundJob(job(5)), true); assert.equal(read(file + '.corrupt'), '[{"id":"job_1",', 'a damaged list is kept beside it');
});

test('what the steward remembers is not replaced by one new entry, and a damaged file is kept', async () => {
  const add = id => api.stewardMutateMemory(async store => { store.entries.push({ id, kind: 'preference', text: 'Text ' + id, state: 'active', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }); return { persist: true, result: id }; });
  const file = api.stewardMemoryPath(), ids = () => json(file).entries.map(row => row.id); fs.mkdirSync(path.dirname(file), { recursive: true });
  await add('mem_1'); await add('mem_2'); hold(file); await refused(file, () => add('mem_3')); release();
  await add('mem_4'); assert.deepEqual(ids(), ['mem_1', 'mem_2', 'mem_4']);
  for (const damage of ['{"schema":1,"entries":[{"id":"mem_1"', '\0'.repeat(200)]) {
    put(file, damage); await add('mem_5'); assert.deepEqual(ids(), ['mem_5']);
    const copies = fs.readdirSync(path.dirname(file)).filter(name => name.includes('.corrupt')).map(name => read(path.join(path.dirname(file), name))); assert.ok(copies.includes(damage), 'both damaged files are still there: ' + copies.length);
  }
});

test('a damaged file that cannot be kept beside it is not written over', async () => {
  const file = api.stewardMemoryPath(), copy = file + '.corrupt'; fs.rmSync(copy, { force: true }); put(file, '{"schema":1,'); fs.mkdirSync(copy);
  await refused(file, () => api.stewardMutateMemory(async () => ({ persist: true, result: 1 }))); fs.rmdirSync(copy); fs.rmSync(file);
});

test('a damaged file is kept once, however often it is looked at, also when two look at the same time; with the chat its copies go, too', async () => {
  const file = api.stewardMemoryPath(), copies = where => fs.readdirSync(path.dirname(where)).filter(name => name.startsWith(path.basename(where) + '.corrupt')), look = () => api.__eval('() => stewardReadMemoryStore()')();
  for (const name of copies(file)) fs.rmSync(path.join(path.dirname(file), name)); put(file, '{"first'); await Promise.all([look(), look(), look()]); put(file, '{"second'); for (let i = 0; i < 4; i++) await look(); await Promise.all([look(), look()]);
  assert.deepEqual(copies(file).map(name => read(path.join(path.dirname(file), name))).sort(), ['{"first', '{"second']); assert.ok(copies(file).every(name => /\.corrupt(?:-\d{1,20})?$/.test(name)), 'names that the cleaning of the data folder knows'); fs.rmSync(file);
  const chat = await api.createSession({ title: 'weg', cwd: PROJECT }), list = put(api.backgroundJobFile(chat.id), '[{"output":"GEHEIM"'); await api.persistBackgroundJob({ id: 'job_1', sessionId: chat.id, status: 'succeeded', output: 'x', completedAt: '2026-12-01T00:00:00.000Z' });
  assert.equal(copies(list).length, 1); await api.deleteSession(chat.id); assert.deepEqual(fs.readdirSync(path.dirname(list)).filter(name => name.startsWith(chat.id)), []);
});

test('the steward\'s memory saved with Notepad is read', async () => {
  const file = api.stewardMemoryPath(); put(file, '\uFEFF' + JSON.stringify({ schema: 1, entries: [{ id: 'mem_n', kind: 'preference', text: 'Tee', state: 'active' }] })); assert.deepEqual((await api.__eval('() => stewardReadMemoryStore()')()).entries.map(row => row.id), ['mem_n']);
});

// ---- notes

test('an edited note keeps its first day, its place in the core, its importance and its dates, or the edit is refused', async () => {
  const id = 'notiz', file = path.join(api.paths.memory, 'global', id + '.md'), edit = body => api.saveMemory({ id, scope: 'global', name: 'Name', description: 'Kurz', body }, PROJECT);
  await api.saveMemory({ id, scope: 'global', name: 'Name', description: 'Kurz', body: 'alt', core: true, importance: 'important', expiresAt: '2031-01-01' }, PROJECT);
  put(file, read(file).replace(/createdAt: .*/, 'createdAt: 2024-01-02T00:00:00.000Z')); hold(file); await refused(file, () => edit('neu'));
  const said = await answer('POST', '/api/memory', { memory: { id, scope: 'global', name: 'Name', description: 'Kurz', body: 'neu' }, cwd: PROJECT });
  assert.deepEqual([said.status, said.body.ok, said.body.error.code, said.body.error.params.file], [503, false, 'storage.read_failed', id + '.md'], 'the page hears why');
  await assert.rejects(api.readMemoryItem(id, 'global', PROJECT), { code: 'storage.read_failed' }, 'held is not "gone"');
  release(); assert.equal((await edit('neu')).ok, true);
  const { memory } = await api.readMemoryItem(id, 'global', PROJECT); assert.deepEqual([memory.createdAt, memory.core, memory.importance, memory.expiresAt, memory.body.trim()], ['2024-01-02T00:00:00.000Z', true, 'important', '2031-01-01T00:00:00.000Z', 'neu']);
});

test('how often notes were used is not counted from zero again', async () => {
  const file = api.memoryUsageFile(), use = id => api.touchMemoryUsage([{ id, scope: 'global' }], PROJECT, 'relevant'); fs.rmSync(file, { force: true });
  await use('eins'); await use('zwei'); const before = read(file); hold(file); await use('drei'); assert.equal(read(file), before, 'this time is not counted'); release();
  await use('vier'); assert.deepEqual(Object.keys(json(file).entries), ['global:eins', 'global:zwei', 'global:vier']);
  put(file, '{"schema":1,"entries":{"global:eins":{"useCount":7'); await use('fuenf'); assert.match(read(file + '.corrupt'), /"useCount":7$/);
});

test('links between notes: three at once are all kept, and none is lost to a read that fails or to a damaged file', async () => {
  for (const id of ['l1', 'l2', 'l3', 'l4']) await api.saveMemory({ id, scope: 'global', name: id, description: 'd', body: 'b' }, PROJECT);
  const link = (from, to) => api.proposeMemoryRelation({ type: 'supports', from, to, scope: 'global' }, PROJECT), file = api.memoryRelationsFile('global', PROJECT), pairs = () => json(file).map(row => row.from + '>' + row.to);
  const made = await Promise.all([link('l1', 'l2'), link('l2', 'l3'), link('l3', 'l4')]); assert.ok(made.every(row => row.ok)); assert.deepEqual(pairs().sort(), ['l1>l2', 'l2>l3', 'l3>l4']);
  hold(file); await refused(file, () => link('l1', 'l3')); await refused(file, () => api.confirmMemoryRelation(made[0].relation.id, PROJECT)); await refused(file, () => api.deleteMemoryRelation(made[0].relation.id, PROJECT)); release();
  const both = await Promise.all([api.confirmMemoryRelation(made[0].relation.id, PROJECT), api.deleteMemoryRelation(made[1].relation.id, PROJECT)]); assert.ok(both.every(row => row.ok));
  assert.deepEqual(json(file).map(row => [row.from, row.confirmed]).sort(), [['l1', true], ['l3', false]]);     // which of the three is stored first is open
  const damaged = read(file).replace(/\]\s*$/, ',]'); put(file, damaged); assert.equal((await link('l1', 'l4')).ok, true); assert.equal(read(file + '.corrupt'), damaged); assert.deepEqual(pairs(), ['l1>l4']);
});

test('the card that waits for a word of the user is not lost to a read that fails', async () => {
  const chat = await api.createSession({ title: 'Karte', cwd: PROJECT }), file = api.memoryProposalStateFile(chat.id);
  await api.writeMemoryProposalState(chat.id, { lastEvaluatedTurn: 2, lastShownTurn: 1, current: { id: 'karte_1', status: 'pending', proposal: { name: 'x', body: 'y' } }, history: [{ id: 'h1' }] });
  hold(file); await refused(file, () => api.decideMemoryProposal(chat.id, 'karte_1', 'dismissed')); assert.equal((await api.replayPendingMemoryProposal(chat.id)).proposal, null, 'only showing it is quietly put off'); release();
  assert.equal((await api.replayPendingMemoryProposal(chat.id)).proposalId, 'karte_1'); assert.equal((await api.decideMemoryProposal(chat.id, 'karte_1', 'dismissed')).ok, true);
  assert.equal((await api.readMemoryProposalState(chat.id)).history.length, 2);
});

test('a card with several changes: one note that is held does not keep the others from being saved, and the answer names both', async () => {
  const chat = await api.createSession({ title: 'Karte 2', cwd: PROJECT }), fileOf = id => path.join(api.paths.memory, 'global', id + '.md'); for (const id of ['k1', 'k2']) await api.saveMemory({ id, scope: 'global', name: id, description: 'd', body: 'alt', core: true }, PROJECT);
  const allowed = api.__eval('() => { const was = memoryMaintenanceAllowed; memoryMaintenanceAllowed = async () => true; return () => { memoryMaintenanceAllowed = was; }; }')();
  try {
    const row = id => ({ kind: 'memory_revise', status: 'pending', targetId: id, targetScope: 'global', name: id, description: 'd', type: 'reference', body: 'neu', dates: {} });
    await api.writeMemoryProposalState(chat.id, { current: { id: 'karte_2', status: 'pending', proposal: { kind: 'memory_batch', items: [row('k1'), row('k2')] } }, history: [] });
    hold(fileOf('k1')); const first = await api.applyMemoryBatchProposal(chat.id, 'karte_2', PROJECT, [0, 1]); release();
    assert.deepEqual([first.ok, first.saved.map(at => at.index), first.failed.map(at => at.index)], [false, [1], [0]]); assert.deepEqual([/alt/.test(read(fileOf('k1'))), /neu/.test(read(fileOf('k2')))], [true, true]);
    assert.equal((await api.applyMemoryBatchProposal(chat.id, 'karte_2', PROJECT, [0, 1])).ok, true); assert.match(read(fileOf('k1')), /neu/);
  } finally { allowed(); }
});

test('the core button and an edit at the same time: both count', async () => {
  const id = 'beide', save = body => api.saveMemory({ id, scope: 'global', name: 'Name', description: 'Kurz', body }, PROJECT); await save('alt');
  const [button, edit] = await Promise.all([answer('POST', '/api/memory/metadata', { id, scope: 'global', cwd: PROJECT, patch: { core: true, importance: 'important' } }), save('NEUER TEXT')]); assert.deepEqual([button.status, edit.ok], [200, true]);
  const { memory } = await api.readMemoryItem(id, 'global', PROJECT); assert.deepEqual([memory.core, memory.importance, memory.body.trim()], [true, 'important', 'NEUER TEXT']);
  assert.equal((await answer('POST', '/api/memory/metadata', { id: 'fehlt', scope: 'global', cwd: PROJECT, patch: { core: true } })).status, 404);
});

test('a note that goes to another project is in one place afterwards: there, or still here when its file is held', async () => {
  const here = path.join(root, 'A'), there = path.join(root, 'B'), id = 'umzug'; await api.saveMemory({ id, scope: 'project', name: 'Name', description: 'd', body: 'b' }, here);
  const from = path.join(api.memoryProjectDir(here), id + '.md'), to = path.join(api.memoryProjectDir(there), id + '.md'), move = () => api.migrateMemory(id, api.projectKeyForCwd(here), there);
  kept = from; const first = await move(); assert.equal(first.ok, false, 'it does not call this a success'); assert.deepEqual([fs.existsSync(from), fs.existsSync(to)], [true, false]); release();
  assert.equal((await move()).ok, true); assert.deepEqual([fs.existsSync(from), fs.existsSync(to)], [false, true]);
});

test('a note saved with Notepad opens without its heading in the text', async () => {
  put(path.join(api.paths.memory, 'global', 'notepad.md'), '\uFEFF---\r\nname: Notepad\r\ndescription: Kurz\r\n---\r\n\r\nMein Text\r\n');
  const { memory } = await api.readMemoryItem('notepad', 'global', PROJECT); assert.deepEqual([memory.name, memory.body.trim()], ['Notepad', 'Mein Text']);
});

// ---- files in the user's project, and own templates

const flow = (id, title = 'Titel ' + id) => ({ id, title, nodes: [{ id: 'a', task: 'Aufgabe' }] });
test('workflows of a project: three at once are all kept; a file that is held or written wrongly is left alone; foreign entries stay', async () => {
  const file = api.projectAgentWorkflowsFile(PROJECT), ids = () => json(file).workflows.map(row => row.id), save = id => api.saveAgentWorkflow('project', PROJECT, flow(id));
  await Promise.all(['eins', 'zwei', 'drei'].map(save)); assert.deepEqual(ids().sort(), ['drei', 'eins', 'zwei']);
  hold(file); await refused(file, () => save('vier')); await refused(file, () => api.deleteAgentWorkflow('project', PROJECT, 'eins')); release();
  const good = json(file), later = { id: 'spaeter', title: 'Aus einer neueren Version', nodes: 'anders' }; put(file, { $schema: 'https://example.invalid/x.json', ...good, workflows: [...good.workflows, later] });
  await save('vier'); assert.equal(json(file).$schema, 'https://example.invalid/x.json'); assert.deepEqual(json(file).workflows.find(row => row.id === 'spaeter'), later);
  await api.deleteAgentWorkflow('project', PROJECT, 'eins'); assert.deepEqual(ids().sort(), ['drei', 'spaeter', 'vier', 'zwei']);
  put(file, read(file).replace(/\]\s*\}\s*$/, ',] }')); await refused(file, () => save('fuenf'), 'storage.file_damaged'); await refused(file, () => api.deleteAgentWorkflow('project', PROJECT, 'zwei'), 'storage.file_damaged');
  const said = await answer('POST', '/api/agent-workflows', { scope: 'project', cwd: PROJECT, workflow: flow('fuenf') }); assert.deepEqual([said.status, said.body.error?.code], [409, 'storage.file_damaged']);
});

test('roles of a project: a file that is held or written wrongly does not look empty to the editor and is not written over', async () => {
  const file = put(api.projectAgentRoleFile(PROJECT), { schemaVersion: 1, roles: [{ id: 'pruefer', label: 'Prüfer', prompt: 'p' }] }), url = '/api/agent-roles?edit=1&cwd=' + encodeURIComponent(PROJECT);
  assert.equal((await answer('GET', url)).body.projectRoles.length, 1);
  hold(file); assert.deepEqual([(await answer('GET', url)).body.error?.code, (await answer('POST', '/api/agent-roles', { scope: 'project', cwd: PROJECT, roles: [] })).body.error?.code], ['storage.read_failed', 'storage.read_failed']); { const pick = await answer('GET', url.replace('edit=1&', '')); assert.deepEqual([pick.status, pick.body.builtinRoles.length > 5], [200, true], 'a page that only chooses a role still gets the others'); } release(); assert.equal(json(file).roles.length, 1);
  put(file, '{ "roles": [ { "id": "pruefer", } ] }'); await refused(file, () => api.saveProjectAgentRoles(PROJECT, []), 'storage.file_damaged');
  const said = (await answer('GET', url)).body; assert.deepEqual([said.ok, said.projectRoles.length, said.projectRolesError.code, said.projectRolesError.params.file], [true, 0, 'storage.file_damaged', path.basename(file)], 'the editor is told; the other roles can still be edited');
  assert.equal((await answer('GET', url.replace('edit=1&', ''))).body.projectRolesError, undefined); fs.writeFileSync(file, '{"roles":{"id":"pruefer"}}'); assert.equal((await answer('GET', url)).body.projectRolesError?.code, 'storage.file_damaged', 'no list of roles');
  for (const sound of ['', '[]', '{}', '\uFEFF{"roles":[]}']) { fs.writeFileSync(file, sound); const got = (await answer('GET', url)).body; assert.deepEqual([got.ok, got.projectRolesError], [true, undefined], sound); }
});

test('a template or an own workflow whose file has another name than its id: the edited version counts, and it can be deleted', async () => {
  const template = title => ({ schemaVersion: 1, id: 'bericht', title, promptTemplate: 'Schreib {{x}}', inputs: [] });
  put(path.join(api.paths.playbooks, 'zz Mein Bericht.json'), template('alt')); const title = async () => (await api.loadAllPlaybooks()).find(row => row.id === 'bericht')?.title;
  assert.equal(await title(), 'alt'); await api.saveUserPlaybook(template('neu')); assert.equal(await title(), 'neu');
  kept = path.join(api.paths.playbooks, 'zz Mein Bericht.json'); await assert.rejects(api.deleteUserPlaybook('bericht'), { code: 'storage.delete_failed' }); release();
  await api.deleteUserPlaybook('bericht'); assert.equal(await title(), undefined); assert.deepEqual(fs.readdirSync(api.paths.playbooks), ['zz Mein Bericht.json.removed'], 'what was not shown is only put aside');
  put(path.join(api.paths.agentWorkflows, 'zz Ablauf.json'), { schemaVersion: 1, ...flow('ablauf', 'alt') }); const own = async () => (await api.getAgentWorkflowLayers(PROJECT)).workflows.find(row => row.id === 'ablauf')?.title;
  assert.equal(await own(), 'alt'); await api.saveAgentWorkflow('personal', PROJECT, flow('ablauf', 'neu')); assert.equal(await own(), 'neu'); assert.deepEqual((await api.getAgentWorkflowLayers(PROJECT)).saved.personal, ['ablauf']);
  assert.equal(await api.deleteAgentWorkflow('personal', PROJECT, 'ablauf'), true); assert.equal(await own(), undefined); assert.equal(await api.deleteAgentWorkflow('personal', PROJECT, 'ablauf'), false);
});

test('deleting one template or own workflow deletes the one that is shown; other files with the same id are put aside whole and are not shown either', async () => {
  const template = title => JSON.stringify({ schemaVersion: 1, id: 'pruefen', title, promptTemplate: 'x', inputs: [] }), own = title => JSON.stringify({ schemaVersion: 1, ...flow('pruefen', title) });
  for (const [dir, text, remove, titles] of [[api.paths.playbooks, template, () => api.deleteUserPlaybook('pruefen'), async () => (await api.loadAllPlaybooks()).filter(row => row.id === 'pruefen').map(row => row.title)],
    [api.paths.agentWorkflows, own, () => api.deleteAgentWorkflow('personal', PROJECT, 'pruefen'), async () => (await api.getAgentWorkflowLayers(PROJECT)).workflows.filter(row => row.id === 'pruefen').map(row => row.title)]]) {
    fs.rmSync(dir, { recursive: true, force: true }); const files = { 'pruefen.json': text('jetzt'), 'pruefen - Copy.json': text('Sicherung'), 'anders.json': text('ein anderes'), 'anders.json.removed': 'schon da' }; for (const [name, body] of Object.entries(files)) put(path.join(dir, name), body);
    assert.deepEqual(await titles(), ['jetzt']); await remove(); assert.deepEqual(await titles(), [], 'nothing old comes up in its place');
    assert.deepEqual(Object.fromEntries(fs.readdirSync(dir).map(name => [name, read(path.join(dir, name))])), { 'anders.json.removed': 'schon da', 'anders.json.removed-2': files['anders.json'], 'pruefen - Copy.json.removed': files['pruefen - Copy.json'] });
    // A <id>.json that nobody can read was not shown either.
    fs.rmSync(dir, { recursive: true }); put(path.join(dir, 'pruefen.json'), '{"id":"pruefen",'); put(path.join(dir, 'b.json'), text('gezeigt')); assert.deepEqual(await titles(), ['gezeigt']); await remove(); assert.deepEqual(fs.readdirSync(dir), ['pruefen.json.removed']); fs.rmSync(dir, { recursive: true }); put(path.join(dir, 'pruefen.json'), '{'); await remove(); assert.deepEqual(fs.readdirSync(dir), [], 'the only one, asked for by its name');
    // <id>.json with something else in it is not the one that was meant.
    fs.rmSync(dir, { recursive: true }); put(path.join(dir, 'pruefen.json'), text('bleibt').replace('"pruefen"', '"anders"')); put(path.join(dir, 'b.json'), text('weg')); assert.deepEqual(await titles(), ['weg']); await remove(); assert.deepEqual(fs.readdirSync(dir), ['pruefen.json']);
  }
});

// ---- a chat

test('the skills chosen for a chat stay when the list of skills cannot be made', async t => {
  const chat = await api.createSession({ title: 'Skills', cwd: PROJECT }); chat.skills = [{ id: 'eins', source: 'user' }]; await api.saveSession(chat);
  const list = api.__eval('work => { const was = loadSkillRegistry; loadSkillRegistry = work || was; return was; }'), was = list(async () => { throw busy(); }); t.after(() => list(was));
  await assert.rejects(api.setSessionSkillsCore(chat.id, ['eins', 'zwei']), { code: 'skills.list_unreadable' }); assert.deepEqual((await api.loadSession(chat.id)).skills.map(row => row.id), ['eins']);
  const said = await answer('POST', '/api/session/skills', { sessionId: chat.id, skills: ['eins'] }); assert.deepEqual([said.status, said.body.error?.code], [503, 'skills.list_unreadable']);
});

test('a chosen skill whose file is held by another program stays chosen when another one is added; one that is gone does not', async t => {
  const skill = id => put(path.join(api.paths.skills, id, 'SKILL.md'), '---\nname: ' + id + '\ndescription: d\n---\ntext'), files = Object.fromEntries(['alt', 'weg', 'neu'].map(id => [id, skill(id)])), chat = await api.createSession({ title: 'Skills 2', cwd: PROJECT }), chosen = async () => (await api.loadSession(chat.id)).skills.map(row => row.id + ':' + row.source);
  assert.equal((await api.setSessionSkillsCore(chat.id, ['alt', 'weg'])).ok, true); assert.deepEqual(await chosen(), ['alt:user', 'weg:user']); fs.rmSync(path.dirname(files.weg), { recursive: true });
  hold(files.alt); await api.setSessionSkillsCore(chat.id, ['alt', 'weg', 'neu']); assert.deepEqual((await chosen()).sort(), ['alt:user', 'neu:user']); await api.setSessionSkillsCore(chat.id, ['neu']); assert.deepEqual(await chosen(), ['neu:user'], 'it can still be switched off');
  await api.setSessionSkillsCore(chat.id, ['neu', 'nie gewählt']); assert.deepEqual(await chosen(), ['neu:user']); release();
  const readdir = fsp.readdir; t.after(() => { fsp.readdir = readdir; }); fsp.readdir = async (dir, ...rest) => { if (String(dir) === api.paths.skills) throw busy(); return readdir(dir, ...rest); }; await api.setSessionSkillsCore(chat.id, ['neu']); assert.deepEqual(await chosen(), ['neu:user'], 'the whole folder cannot be listed');
});

// ---- notes that follow the instruction files of other programs

test('one imported note that is held does not spoil the notes that follow another file, and the held one follows again later', async () => {
  const home = path.join(root, 'home'), claude = path.join(home, '.claude', 'CLAUDE.md'), codex = path.join(home, '.codex', 'AGENTS.md'), sync = async () => new Map((await api.syncAgentInstructionImports({ auto: true })).sources.map(row => [row.key, row])), record = () => json(api.agentInstructionImportFile()).sources;
  const texts = () => fs.readdirSync(path.join(api.paths.memory, 'global')).map(name => read(path.join(api.paths.memory, 'global', name))).join('\n'); put(claude, '# Eins\n\nImmer Deutsch.\n'); put(codex, '# Zwei\n\nImmer kurz.\n'); await sync(); assert.match(texts(), /Immer Deutsch[\s\S]*|Immer kurz/);
  put(claude, '# Eins\n\nImmer Englisch.\n'); put(codex, '# Zwei\n\nImmer lang.\n'); const note = path.join(api.paths.memory, 'global', record()['codex-agents'].entries[0].id + '.md'); hold(note); const rows = await sync(); release();
  assert.deepEqual([rows.get('claude-md').status, rows.get('claude-md').error, rows.get('codex-agents').error], ['imported', undefined, 'unreadable']); assert.match(texts(), /Immer Englisch/); assert.match(texts(), /Immer kurz/);
  // The other kind of lock: the note can be read, but not replaced. The one before it in the same file has been replaced already.
  const rename = fsp.rename; put(claude, '# Eins\n\nImmer Englisch, bitte.\n'); put(codex, '# Zwei\n\nImmer sehr lang.\n'); fsp.rename = async (from, to) => { if (String(to) === note) throw Object.assign(Error('EPERM'), { code: 'EPERM' }); return rename(from, to); }; let stuck; try { stuck = await sync(); } finally { fsp.rename = rename; }
  assert.deepEqual([stuck.get('claude-md').error, stuck.get('codex-agents').error], [undefined, 'unreadable']); assert.match(texts(), /Immer Englisch, bitte/); assert.equal(record()['claude-md'].userModified || false, false);
  const later = await sync(); for (const key of ['claude-md', 'codex-agents']) assert.deepEqual([later.get(key).status, later.get(key).userModified, Boolean(record()[key].dismissed)], ['imported', false, false], key); assert.match(texts(), /Immer sehr lang/); assert.doesNotMatch(texts(), /Immer kurz|Immer Deutsch/);
});

test('an import that was asked for says when it failed, and the page does not claim that there is nothing to import while its record is held', async () => {
  const claude = path.join(root, 'home', '.claude', 'CLAUDE.md'), codex = path.join(root, 'home', '.codex', 'AGENTS.md'), record = () => json(api.agentInstructionImportFile()).sources, rename = fsp.rename, move = api.__eval('() => MigrationHooks')(); put(claude, '# Eins\n\nImmer A.\n'); put(codex, '# Zwei\n\nImmer B.\n'); await api.syncAgentInstructionImports({ auto: true });
  const note = path.join(api.paths.memory, 'global', record()['codex-agents'].entries[0].id + '.md'); put(claude, '# Eins\n\nImmer AA.\n'); put(codex, '# Zwei\n\nImmer BB.\n'); const asked = { importInstructions: ['codex-agents', 'claude-md'] };
  fsp.rename = async (from, to) => { if (String(to) === note) throw Object.assign(Error('EPERM'), { code: 'EPERM' }); return rename(from, to); }; try { await assert.rejects(move.apply(asked), { code: 'EPERM' }); } finally { fsp.rename = rename; }
  assert.match(read(note), /Immer B\./); assert.match(read(path.join(api.paths.memory, 'global', record()['claude-md'].entries[0].id + '.md')), /Immer AA/, 'the other one is done and recorded'); assert.equal((await move.apply(asked)).ok, true); assert.match(read(note), /Immer BB/);
  // "Remove": the note is held, so it is still there and still known.
  kept = note; await assert.rejects(move.apply({ dismissInstructions: ['codex-agents'] }).then(done => { if (!done.ok) throw done.error; }), { code: 'storage.delete_failed' }); assert.ok(fs.existsSync(note)); assert.ok(!record()['codex-agents'].dismissed); release(); assert.equal((await move.apply({ dismissInstructions: ['codex-agents'] })).ok, true); assert.ok(!fs.existsSync(note));
  hold(api.agentInstructionImportFile()); const seen = await move.scan(); assert.deepEqual([seen.ok, seen.instructions.length, seen.instructionsUnreadable], [true, 0, true]); release(); assert.equal((await move.scan()).instructionsUnreadable, false);
});

// ---- records of Claude Code that belong to chats

test('the list of records that belong to chats: one read that fails costs one entry at most, and nothing is cleaned away on a guess', async () => {
  const id = n => 'a1b2c3d4-0000-4000-8000-00000000000' + n, file = api.engineTranscriptLedgerPath(), record = n => path.join(api.claudeProjectsRoot(), api.claudeProjectDirKey(PROJECT), id(n) + '.jsonl'), old = new Date(Date.now() - 90 * 86400000);
  put(file, { version: 1, known: { [id(1)]: { cwd: PROJECT, firstSeen: '2026-01-01T00:00:00.000Z' } } }); hold(file); await api.recordEngineTranscript(id(2), PROJECT).catch(() => {}); assert.deepEqual(Object.keys(json(file).known), [id(1)]); release();
  await api.recordEngineTranscript(id(3), PROJECT); assert.deepEqual(Object.keys(json(file).known), [id(1), id(3)], 'not only until the next start');
  const chat = await api.createSession({ title: 'lebt', cwd: PROJECT }); chat.claudeSessionId = id(1); await api.saveSession(chat); for (const n of [1, 3]) { put(record(n), '{}\n'); fs.utimesSync(record(n), old, old); }
  hold(api.sessionPath(chat.id)); await api.sweepEngineTranscriptsStore({ engineTranscriptDays: 30 }, {}).catch(() => {}); assert.deepEqual([1, 3].map(n => fs.existsSync(record(n))), [true, true]); release();
  await api.sweepEngineTranscriptsStore({ engineTranscriptDays: 30 }, { freedBytes: 0, actions: [] }); assert.deepEqual([1, 3].map(n => fs.existsSync(record(n))), [true, false], 'the one of the living chat stays');
  // A damaged head still names its record, and it does not stop the cleaning for ever.
  const other = await api.createSession({ title: 'halb', cwd: PROJECT }); other.claudeSessionId = id(4); await api.saveSession(other); await api.recordEngineTranscript(id(5), PROJECT); for (const n of [4, 5]) { put(record(n), '{}\n'); fs.utimesSync(record(n), old, old); } const head = read(api.sessionPath(other.id)); fs.writeFileSync(api.sessionPath(other.id), head.slice(0, head.indexOf(id(4)) + 40)); await api.recordEngineTranscript(id(4), PROJECT);
  await api.sweepEngineTranscriptsStore({ engineTranscriptDays: 30 }, { freedBytes: 0, actions: [] }); assert.deepEqual([1, 4, 5].map(n => fs.existsSync(record(n))), [true, true, false]);
});

// ---- the page

test('the role editor saves nothing when it could not read the roles, when they are those of another project, or when the file was damaged and has not been read since', async t => {
  const nodes = new Map(), node = id => { if (!nodes.has(id)) nodes.set(id, { id, value: '', textContent: '', dataset: {}, style: {}, classList: { add() {}, remove() {}, toggle() {} }, appendChild() {}, append() {}, addEventListener() {}, setAttribute() {}, remove() {}, querySelector: () => null }); return nodes.get(id); };
  const fetched = globalThis.fetch, set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); t.after(() => { set('fetch', fetched); });     // the messages of the page go away later, so its window stays
  let reading = true, project = 'C:/eins'; const sent = [], store = { getItem: () => 'x', setItem() {}, removeItem() {} }; set('window', globalThis); set('localStorage', store); set('sessionStorage', store); set('document', { getElementById: node, querySelectorAll: () => [], querySelector: () => null, createElement: () => node('made'), body: node('body'), documentElement: node('html'), addEventListener() {} });
  let damaged = false, wrong = false; set('fetch', async (url, options = {}) => { if (options.method === 'POST') { sent.push(JSON.parse(options.body)); return damaged ? Response.json({ ok: false, error: { code: 'storage.file_damaged', params: { file: 'agents.json' }, message: 'x' } }, { status: 409 }) : Response.json({ ok: true }); } return reading ? Response.json({ ok: true, ...(wrong ? { projectRolesError: { code: 'storage.file_damaged', params: { file: 'agents.json' }, message: 'x' } } : {}), builtinRoles: [], globalRoles: [], projectRoles: [], nativeClaudeRoles: [], drivers: {} }) : Response.json({ ok: false, error: { code: 'storage.read_failed', params: { file: 'agent-roles.json' }, message: 'x' } }, { status: 503 }); });
  const { createAgentRolesDomain } = await import(require('node:url').pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js/agent-roles.js')).href), page = createAgentRolesDomain({ currentWorkspace: () => project }); page.bindAgentRoles(); node('agentRoleScope').value = 'project'; const save = () => node('agentRoleSaveBtn').onclick();
  await save(); assert.equal(sent.length, 0, 'never read'); reading = false; await page.loadAgentRoles(); await save(); assert.equal(sent.length, 0, 'the read failed'); reading = true; await page.loadAgentRoles(); await save(); assert.deepEqual(sent.map(row => [row.scope, row.cwd]), [['project', 'C:/eins']]);
  project = 'c:\\EINS\\'; await save(); assert.equal(sent.length, 2, 'the same folder, written in another way'); sent.pop(); project = 'C:/zwei'; await save(); assert.equal(sent.length, 1, 'the roles of another project'); node('agentRoleScope').value = 'global'; await save(); assert.equal(sent.length, 2, 'the global ones belong to no project'); sent.pop(); node('agentRoleScope').value = 'project'; await page.loadAgentRoles(); reading = false; await page.loadAgentRoles(); await save(); assert.equal(sent.length, 1, 'read once, but not the last time');
  // The file was damaged, so the page never saw the roles in it. Somebody corrects it, as the message says: the page must read them before it may write.
  reading = true; await page.loadAgentRoles(); sent.length = 0; damaged = true; await save(); assert.equal(sent.length, 1); damaged = false; await save(); assert.equal(sent.length, 1, 'not before it has been read again'); await page.loadAgentRoles({ explicit: true }); await save(); assert.equal(sent.length, 2);
  wrong = true; await page.loadAgentRoles({ explicit: true }); await save(); assert.equal(sent.length, 2, 'the file was damaged when it was read: the page does not know what is in it'); node('agentRoleScope').value = 'global'; await save(); assert.equal(sent.length, 3, 'the global ones can be saved'); wrong = false;
});
