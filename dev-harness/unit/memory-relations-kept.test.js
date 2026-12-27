'use strict';
// 3.5 删3. The relations between memories that no page could show are gone: the five addresses, the report, and what a quality gate proposed into them.
// What the card in the chat uses stays, with every row on disk. Two things must hold together with that: only confirmed relations count for the limit of a
// scope (nobody can clear the others any more), and the old addresses answer 404 (else a DELETE falls to the wildcard that deletes the memory of that id).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Readable } = require('node:stream');
require('../lib/self-isolate-home');

const HOME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-relations-'));
const cwd = path.join(HOME_DIR, 'work');
Object.assign(process.env, { RUYI_HOME: HOME_DIR, WIN_CLAUDE_WORKBENCH_HOME: HOME_DIR, RUYI_DISABLE_SEMANTIC: '1' });
process.on('exit', () => { try { fs.rmSync(HOME_DIR, { recursive: true, force: true }); } catch { /* best-effort */ } });
fs.mkdirSync(cwd);
fs.writeFileSync(path.join(HOME_DIR, 'config.json'), JSON.stringify({ configSchema: 9, permissionMode: 'bypass', autoImportClaudeCodeMcp: false, defaultWorkspace: cwd }));

const api = require('../lib/server-internals').loadServerInternals(['saveMemory', 'readMemoryItem', 'memoryProjectDir', 'memoryRelationsFile', 'proposeMemoryRelation', 'confirmMemoryRelation',
  'deleteMemoryRelation', 'deleteMemory', 'openThread', 'loadSession', 'saveSession', 'readWorkbenchMemory', 'proposeMemoryRelationRevoke', 'applyMemoryRelationProposal', 'readMemoryRelations', 'buildMemoryConflictMap', 'QUALITY_GATE_OUTPUT_SCHEMA', 'handleApi', 'readConfig', 'flushWorkbenchLogs', 'RUNTIME']);

const rows = () => JSON.parse(fs.readFileSync(api.memoryRelationsFile('project', cwd), 'utf8'));
const write = list => fs.writeFileSync(api.memoryRelationsFile('project', cwd), JSON.stringify(list));
const notes = Array.from({ length: 12 }, (_, i) => 'note-' + i), kinds = ['supports', 'contradicts', 'supersedes', 'derived_from'];
// Confirmed ones between notes that are there: 528 different ones.
const tied = notes.flatMap(from => notes.filter(to => to !== from).flatMap(to => kinds.map(type => ({ id: `rel_t-${from}-${to}-${type}`, type, from, to, scope: 'project', confirmed: true }))));
const many = (count, confirmed) => Array.from({ length: count }, (_, i) => ({ id: `rel_${confirmed ? 'c' : 'p'}${i}`, type: 'supports', from: `from-${i}`, to: `to-${i}`, scope: 'project', confirmed }));
const link = { type: 'contradicts', from: 'first', to: 'second', scope: 'project' };
async function call(method, url, body = {}) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method, url, headers: { host: '127.0.0.1:' + api.RUNTIME.port, 'x-wcw-token': (api.RUNTIME.token ||= 'page'), 'content-type': 'application/json' }, socket: { remoteAddress: '127.0.0.1' } });
  const res = { statusCode: 200, setHeader() {}, writeHead(code) { this.statusCode = code; }, write() {}, end() {} };
  await api.handleApi(req, res, url.split('?')[0]);
  return res.statusCode;
}

before(async () => {
  await api.readConfig();
  for (const id of ['first', 'second', 'rel_stays', ...notes]) assert.equal((await api.saveMemory({ id, scope: 'project', name: id, body: 'body of ' + id, type: 'reference' }, cwd)).ok, true, id);
});

test('relations that nobody confirmed do not count for the limit of a scope', async () => {
  write(many(512, false));
  const made = await api.proposeMemoryRelation(link, cwd);
  assert.equal(made.ok, true, made.error);
  assert.equal((await api.confirmMemoryRelation(made.relation.id, cwd)).ok, true);
  assert.equal(rows().length, 513, 'every row stays');
});

test('512 confirmed ones are the limit; an equal one is looked for before the limit', async () => {
  write(tied.slice(0, 512));
  const full = await api.proposeMemoryRelation(link, cwd);
  assert.equal(full.ok, false); assert.equal(full.relation, undefined); assert.match(full.error, /512/);
  const same = await api.proposeMemoryRelation({ type: 'supports', from: 'first', to: 'second', scope: 'project' }, cwd);
  assert.equal(same.ok, false);
  write([...tied.slice(0, 511), { id: 'rel_equal', ...link, confirmed: true }]);
  const equal = await api.proposeMemoryRelation(link, cwd);
  assert.equal(equal.relation?.id, 'rel_equal', 'the card takes this as done: ' + equal.error);
});

test('the limit holds when a waiting one is confirmed: one from 3.4, and two cards at the same time', async () => {
  write([...tied.slice(0, 512), { id: 'rel_waits', ...link, confirmed: false }]);
  const late = await api.confirmMemoryRelation('rel_waits', cwd);
  assert.equal(late.ok, false); assert.match(late.error, /512/); assert.equal(rows().filter(row => row.confirmed).length, 512);
  write(tied.slice(0, 511));
  const made = await Promise.all([link, { ...link, type: 'supports' }].map(one => api.proposeMemoryRelation(one, cwd))); assert.deepEqual(made.map(one => one.ok), [true, true]);
  const said = await Promise.all(made.map(one => api.confirmMemoryRelation(one.relation.id, cwd)));
  assert.deepEqual(said.map(one => one.ok).sort(), [false, true]); assert.equal(rows().filter(row => row.confirmed).length, 512);
});

test('a link that has lost one of its notes takes no place, and stays in the file', async () => {
  write([...many(512, true), ...tied.slice(0, 511)]);
  const made = await api.proposeMemoryRelation(link, cwd);
  assert.equal(made.ok, true, made.error); assert.equal((await api.confirmMemoryRelation(made.relation.id, cwd)).ok, true);
  assert.equal(rows().length, 1024); assert.equal((await api.proposeMemoryRelation({ ...link, type: 'supports' }, cwd)).ok, false, 'now there are 512 again');
});

test('no link is confirmed to a memory that is gone, however late the card is or whatever is deleted beside it', async () => {
  write([{ id: 'rel_loose', type: 'supports', from: 'first', to: 'never-there', scope: 'project', confirmed: false }]);
  assert.equal((await api.confirmMemoryRelation('rel_loose', cwd)).ok, false); assert.equal(rows()[0].confirmed, false);
  for (let i = 0; i < 6; i++) {
    write([]); assert.equal((await api.saveMemory({ id: 'beside', scope: 'project', name: 'beside', body: 'x', type: 'reference' }, cwd)).ok, true);
    const card = async () => { const made = await api.proposeMemoryRelation({ ...link, to: 'beside' }, cwd); return made.ok ? api.confirmMemoryRelation(made.relation.id, cwd) : made; };
    const [said] = await Promise.all([card(), new Promise(go => setTimeout(go, i * 3)).then(() => api.deleteMemory('beside', 'project', cwd))]);
    assert.deepEqual(rows().filter(row => row.confirmed), [], `round ${i}: ${JSON.stringify(said)}`);
  }
});

test('whoever deletes a memory deletes its links with it; the others stay', async () => {
  assert.equal((await api.saveMemory({ id: 'goes', scope: 'project', name: 'goes', body: 'old', type: 'reference' }, cwd)).ok, true);
  const stays = { id: 'rel_stay', ...link, confirmed: true };
  write([stays, { id: 'rel_1', type: 'supersedes', from: 'first', to: 'goes', scope: 'project', confirmed: true }, { id: 'rel_2', type: 'supports', from: 'goes', to: 'second', scope: 'project', confirmed: false }]);
  assert.equal((await api.deleteMemory('goes', 'project', cwd)).ok, true); assert.deepEqual(rows(), [stays]);
  // Else a new memory with the same id would come up as one that was replaced.
  assert.equal((await api.saveMemory({ id: 'goes', scope: 'project', name: 'goes', body: 'new', type: 'reference' }, cwd)).ok, true);
  assert.equal((await api.buildMemoryConflictMap(cwd)).supersededBy.size, 0);
  assert.equal((await api.deleteMemory('goes', 'project', cwd)).ok, true);
});

test('a model finds the id of a link where it reads the memory, and can propose to take it back', async () => {
  write([{ id: 'rel_known', ...link, confirmed: true }, { id: 'rel_open', type: 'supports', from: 'first', to: 'second', scope: 'project', confirmed: false }]);
  const made = await api.openThread({ by: 'user', title: 'links', cwd }), session = await api.loadSession(made.id); session.turnSeq = 1; await api.saveSession(session);
  const ctx = { sessionId: made.id, session, turnSeq: 1, workingDir: cwd, config: await api.readConfig() };
  const read = await api.readWorkbenchMemory({ id: 'second' }, ctx); assert.equal(read.ok, true, read.error);
  assert.deepEqual(read.memory.relations, [{ id: 'rel_known', type: 'contradicts', from: 'first', to: 'second' }]);
  assert.equal((await api.readWorkbenchMemory({ id: 'rel_stays' }, ctx)).memory.relations, undefined, 'none: nothing is said');
  const card = await api.proposeMemoryRelationRevoke({ relationId: read.memory.relations[0].id }, ctx); assert.equal(card.ok, true, card.error);
  assert.equal((await api.applyMemoryRelationProposal(made.id, card.proposalId, cwd)).ok, true); assert.deepEqual(rows().map(row => row.id), ['rel_open']);
});

test('the old addresses answer 404, and none of them reaches the wildcard that deletes a memory', async () => {
  const kept = [{ id: 'rel_stays', ...link, confirmed: true }]; write(kept);
  const got = [];
  got.push(await call('GET', '/api/memory/relations?cwd=' + encodeURIComponent(cwd) + '&includePending=true'));
  got.push(await call('GET', '/api/memory/maintenance?cwd=' + encodeURIComponent(cwd)));
  got.push(await call('POST', '/api/memory/relations/propose', { cwd, ...link, type: 'supports' }));
  got.push(await call('POST', '/api/memory/relations/confirm', { cwd, id: 'rel_stays' }));
  got.push(await call('DELETE', '/api/memory/relations/rel_stays', { cwd, scope: 'project' }));
  assert.deepEqual(got, [404, 404, 404, 404, 404]);
  assert.deepEqual(rows(), kept, 'the file is as it was');
  assert.equal((await api.readMemoryItem('rel_stays', 'project', cwd)).memory?.id, 'rel_stays', 'the memory with the same id is there');
});

test('what the card in the chat uses works as before, and a quality gate is no longer asked for relations', async () => {
  write([]);
  const made = await api.proposeMemoryRelation(link, cwd);
  assert.equal((await api.confirmMemoryRelation(made.relation.id, cwd)).ok, true);
  assert.equal((await api.buildMemoryConflictMap(cwd)).get('first')?.has('second'), true);
  assert.equal((await api.deleteMemoryRelation(made.relation.id, cwd)).ok, true);
  assert.deepEqual(rows(), []);
  // The three changes are in the log, not in the ledger of costs (which drops a line without tokens).
  await api.flushWorkbenchLogs();
  const logs = path.join(HOME_DIR, 'logs'), kinds = new Set(fs.readdirSync(logs).flatMap(name => fs.readFileSync(path.join(logs, name), 'utf8').split('\n')).map(line => { try { return JSON.parse(line).kind; } catch { return ''; } }));
  for (const kind of ['memory_relation_propose', 'memory_relation_confirm', 'memory_relation_delete']) assert.ok(kinds.has(kind), kind);
  assert.equal('memoryRelations' in api.QUALITY_GATE_OUTPUT_SCHEMA.properties, false);
});
