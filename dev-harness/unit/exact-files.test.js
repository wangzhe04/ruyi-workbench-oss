'use strict';
// Files that hold one thing each: what exactly is written, and how a file is read that somebody else wrote or damaged. The real program on an
// invented data folder. Both versions of a change are compared as a whole by dev-harness/storage-differential.js; here are the plain promises.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-exact-files-')); Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_DISABLE_SEMANTIC: '1' });
const api = require('../lib/server-internals').loadServerInternals(['paths', 'readMissionContainer', 'writeMissionContainer', 'missionContainerPath', 'readPlaybooksFromDir', 'saveUserPlaybook', 'builtinPlaybooksDir', 'normalizePlaybook', 'writeMemoryMeta', 'readMemoryProjectMeta', 'memoryProjectDir',
  'atomicWriteJson', 'readMemoryRelations', 'memoryRelationsFile', 'readMemoryProposalState', 'memoryProposalStateFile', 'writeSessionIndex', 'readSessionIndex', 'sessionIndexPath', 'scheduleSessionIndexUpdate', 'flushSessionIndex', 'flushSessionIndexSync', 'invalidateSessionIndex', 'withSessionIndexLock',
  'createSession', 'saveSession', 'loadSession', 'sessionPath', 'touchMemoryUsage', 'memoryUsageFile', 'voiceLexiconUpdate', 'voiceLexiconRead', 'readConfig']);
after(async () => { await api.flushSessionIndex(); fs.rmSync(root, { recursive: true, force: true }); });
const text = file => fs.readFileSync(file, 'utf8'), pretty = value => JSON.stringify(value, null, 2), book = { id: 'my_book', title: '模板', promptTemplate: '正文 {topic}', inputs: [{ key: 'topic', label: '主题', type: 'text' }] }, bookFile = name => path.join(api.paths.playbooks, name);

test('a task and an own template: pretty JSON, exactly what was saved', async () => {
  const saved = await api.writeMissionContainer({ missionId: 'mission_one', title: '事项', goal: '目标', acceptance: [], sessionIds: [], createdAt: '2026-10-23T00:00:00.000Z' });
  assert.equal(text(api.missionContainerPath('mission_one')), pretty(saved)); assert.deepEqual(await api.readMissionContainer('mission_one'), saved);
  await api.saveUserPlaybook(book); assert.equal(text(bookFile('my_book.json')), pretty(book)); assert.deepEqual((await api.readPlaybooksFromDir(api.paths.playbooks)).get('my_book'), api.normalizePlaybook(book));
});
test('templates that somebody saved with Notepad, in another encoding or under another name can be read, also when they talk about "workData"; damaged ones are passed over', async () => {
  for (const [name, bytes] of [['Display Name.json', Buffer.from('\uFEFF' + JSON.stringify({ ...book, id: 'bom_book' }))], ['Unicode Name.json', Buffer.from('\uFEFF' + JSON.stringify({ ...book, id: 'unicode_book', legacyData: { workData: 2 } }), 'utf16le')], ['bad.json', Buffer.from('{broken')]]) fs.writeFileSync(bookFile(name), bytes);
  const rows = await api.readPlaybooksFromDir(api.paths.playbooks); assert.equal(rows.get('bom_book').title, book.title); assert.equal(rows.get('unicode_book').title, book.title); assert.equal(rows.has('bad'), false);
  assert.ok((await api.readPlaybooksFromDir(api.builtinPlaybooksDir())).size > 0);
  const file = api.missionContainerPath('mission_bad'); fs.writeFileSync(file, '{broken'); assert.equal(await api.readMissionContainer('mission_bad'), null); assert.equal(text(file + '.corrupt'), '{broken');
});
test('the note about a project keeps its bytes and its day when nothing changed; a damaged one is made again', async () => {
  const cwd = path.join(root, 'project'), dir = api.memoryProjectDir(cwd), file = path.join(dir, 'meta.json'), value = { path: cwd, label: 'project', createdAt: '2026-10-23T00:00:00.000Z' };
  fs.mkdirSync(dir, { recursive: true }); await api.atomicWriteJson(file, value); const before = text(file); await api.writeMemoryMeta(dir, cwd); assert.equal(text(file), before); assert.deepEqual(await api.readMemoryProjectMeta(dir), value);
  fs.writeFileSync(file, '{broken'); assert.equal(await api.readMemoryProjectMeta(dir), null); await api.writeMemoryMeta(dir, cwd); assert.equal(JSON.parse(text(file)).path, cwd);
});
test('links between notes and waiting cards: rows that make no sense are left out, and a damaged or much too large file is an empty one', async () => {
  const cwd = path.join(root, 'project'), file = api.memoryRelationsFile('project', cwd), good = { id: 'rel_0123456789abcdef', type: 'supports', from: 'a', to: 'b', scope: 'project', evidenceRef: '', evidenceRefVerified: false, confirmed: true, createdAt: '2026-10-23T00:00:00.000Z', sourceRunId: '', note: '' };
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify([good, { ...good, id: '../bad' }, { ...good, type: 'unknown' }])); assert.deepEqual((await api.readMemoryRelations('project', cwd)).map(row => row.id), [good.id]);
  fs.writeFileSync(file, '{broken'); assert.deepEqual(await api.readMemoryRelations('project', cwd), []); const none = { schema: 1, history: [] }, cards = { session_bad: '{broken', session_large: JSON.stringify({ current: { body: 'x'.repeat(270000) } }) };
  for (const [id, body] of Object.entries(cards)) { fs.mkdirSync(path.dirname(api.memoryProposalStateFile(id)), { recursive: true }); fs.writeFileSync(api.memoryProposalStateFile(id), body); assert.deepEqual(await api.readMemoryProposalState(id), none); }
  fs.mkdirSync(api.memoryProposalStateFile('session_folder')); assert.deepEqual(await api.readMemoryProposalState('session_folder'), none);
});
test('the list of chats: pretty JSON, the last changes are in it when the program ends, and a damaged one is no list', async () => {
  const rows = [{ id: 'sess_plain', title: '索引😀', updatedAt: '2020' }], file = api.sessionIndexPath(); await api.writeSessionIndex(rows); assert.equal(text(file), pretty(rows));
  api.scheduleSessionIndexUpdate('sess_plain', { ...rows[0], title: 'at the end' }); api.flushSessionIndexSync(); assert.equal(JSON.parse(text(file))[0].title, 'at the end'); await api.flushSessionIndex();
  for (const bad of ['{bad JSON', '{"some":"object"}']) { fs.writeFileSync(file, bad); assert.equal(await api.readSessionIndex(), null); }
});
test('a new list of chats waits until the old one has been put away, and is not put away with it', async () => {
  const file = api.sessionIndexPath(); fs.rmSync(file, { force: true }); await api.writeSessionIndex([{ id: 'sess_serial', title: 'old' }]);
  let reached, release; const atClose = new Promise(resolve => { reached = resolve; }), gate = new Promise(resolve => { release = resolve; }), open = fs.promises.open; let armed = true;
  fs.promises.open = async (name, ...args) => { const handle = await open(name, ...args); if (armed && name === file) { armed = false; const close = handle.close.bind(handle); handle.close = async () => { reached(); await gate; return close(); }; } return handle; };
  const putAway = api.invalidateSessionIndex(); let writing, entered = false;
  try {
    await atClose; writing = api.withSessionIndexLock(async () => { entered = true; await api.writeSessionIndex([{ id: 'sess_serial', title: 'new' }]); }); await new Promise(resolve => setImmediate(resolve)); assert.equal(entered, false);
    release(); await putAway; await writing; assert.equal((await api.readSessionIndex())[0].title, 'new');
  } finally { release(); fs.promises.open = open; await putAway; if (writing) await writing; }
});
test('the head of a chat, the use of notes and the list of words: plain JSON that is read again as it was', async () => {
  const session = await api.createSession({ title: '头', cwd: root }); session.messages.push({ role: 'user', content: '你好', createdAt: '2026-10-23T00:00:00.000Z', turnSeq: 1 }); await api.saveSession(session);
  const head = text(api.sessionPath(session.id)); assert.equal(head, JSON.stringify(JSON.parse(head), null, /^\{\n/.test(head) ? 2 : 0)); assert.equal(JSON.parse(head).title, '头'); assert.equal((await api.loadSession(session.id)).messages[0].content, '你好');
  await api.touchMemoryUsage([{ id: 'm1', scope: 'global' }], root, 'relevant'); const usage = text(api.memoryUsageFile()); assert.equal(usage, pretty(JSON.parse(usage))); assert.equal(JSON.parse(usage).entries['global:m1'].useCount, 1);
  await api.voiceLexiconUpdate(state => ({ ...state, terms: { ...state.terms, ruyi: { term: 'Ruyi', heard: ['ru yi'], n: 1, at: '' } } })); const words = text(path.join(api.paths.data, 'voice-lexicon.json')); assert.equal(words, pretty(JSON.parse(words))); assert.equal((await api.voiceLexiconRead()).terms.ruyi.term, 'Ruyi');
  for (const name of fs.readdirSync(api.paths.data)) assert.doesNotMatch(name, /key-v1/, 'no key of data is ever made');
});
