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
  'saveAgentWorkflow', 'deleteAgentWorkflow', 'getAgentWorkflowLayers', 'projectAgentWorkflowsFile', 'projectAgentRoleFile', 'saveProjectAgentRoles', 'saveUserPlaybook', 'deleteUserPlaybook', 'loadAllPlaybooks', 'setSessionSkillsCore'], { withEval: true });
for (const name of ['detectClaudePath', 'detectKimiPath']) api.__eval(name + " = () => ''");     // asking this computer for its CLI takes seconds

// ---- the disk: a file can be held by another program for all reads, for the next few, or against deleting
const real = { open: fsp.open, readFile: fsp.readFile, unlink: fsp.unlink }; let held = new Map(), kept = null;
const busy = () => Object.assign(Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
const look = file => { const left = held.get(String(file)); if (left === undefined) return; if (left <= 1) held.delete(String(file)); else held.set(String(file), left - 1); throw busy(); };
for (const name of ['open', 'readFile']) fsp[name] = async (file, ...rest) => { if (typeof file === 'string') look(file); return real[name](file, ...rest); };
fsp.unlink = async file => { if (String(file) === kept) throw busy(); return real.unlink(file); };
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
  assert.deepEqual(json(file).map(row => [row.from, row.confirmed]), [['l1', true], ['l3', false]]);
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
  const file = put(api.projectAgentRoleFile(PROJECT), { schemaVersion: 1, roles: [{ id: 'pruefer', label: 'Prüfer', prompt: 'p' }] }), url = '/api/agent-roles?cwd=' + encodeURIComponent(PROJECT);
  assert.equal((await answer('GET', url)).body.projectRoles.length, 1);
  hold(file); assert.deepEqual([(await answer('GET', url)).body.error?.code, (await answer('POST', '/api/agent-roles', { scope: 'project', cwd: PROJECT, roles: [] })).body.error?.code], ['storage.read_failed', 'storage.read_failed']); release(); assert.equal(json(file).roles.length, 1);
  put(file, '{ "roles": [ { "id": "pruefer", } ] }'); await refused(file, () => api.saveProjectAgentRoles(PROJECT, []), 'storage.file_damaged');
});

test('a template or an own workflow whose file has another name than its id: the edited version counts, and it can be deleted', async () => {
  const template = title => ({ schemaVersion: 1, id: 'bericht', title, promptTemplate: 'Schreib {{x}}', inputs: [] });
  put(path.join(api.paths.playbooks, 'zz Mein Bericht.json'), template('alt')); const title = async () => (await api.loadAllPlaybooks()).find(row => row.id === 'bericht')?.title;
  assert.equal(await title(), 'alt'); await api.saveUserPlaybook(template('neu')); assert.equal(await title(), 'neu');
  kept = path.join(api.paths.playbooks, 'zz Mein Bericht.json'); await assert.rejects(api.deleteUserPlaybook('bericht'), { code: 'storage.delete_failed' }); release();
  await api.deleteUserPlaybook('bericht'); assert.equal(await title(), undefined); assert.deepEqual(fs.readdirSync(api.paths.playbooks), []);
  put(path.join(api.paths.agentWorkflows, 'zz Ablauf.json'), { schemaVersion: 1, ...flow('ablauf', 'alt') }); const own = async () => (await api.getAgentWorkflowLayers(PROJECT)).workflows.find(row => row.id === 'ablauf')?.title;
  assert.equal(await own(), 'alt'); await api.saveAgentWorkflow('personal', PROJECT, flow('ablauf', 'neu')); assert.equal(await own(), 'neu'); assert.deepEqual((await api.getAgentWorkflowLayers(PROJECT)).saved.personal, ['ablauf']);
  assert.equal(await api.deleteAgentWorkflow('personal', PROJECT, 'ablauf'), true); assert.equal(await own(), undefined); assert.equal(await api.deleteAgentWorkflow('personal', PROJECT, 'ablauf'), false);
});

// ---- a chat

test('the skills chosen for a chat stay when the list of skills cannot be made', async t => {
  const chat = await api.createSession({ title: 'Skills', cwd: PROJECT }); chat.skills = [{ id: 'eins', source: 'user' }]; await api.saveSession(chat);
  const list = api.__eval('work => { const was = loadSkillRegistry; loadSkillRegistry = work || was; return was; }'), was = list(async () => { throw busy(); }); t.after(() => list(was));
  await assert.rejects(api.setSessionSkillsCore(chat.id, ['eins', 'zwei']), { code: 'skills.list_unreadable' }); assert.deepEqual((await api.loadSession(chat.id)).skills.map(row => row.id), ['eins']);
  const said = await answer('POST', '/api/session/skills', { sessionId: chat.id, skills: ['eins'] }); assert.deepEqual([said.status, said.body.error?.code], [503, 'skills.list_unreadable']);
});
