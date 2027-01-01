'use strict';
// A chat is two kinds of files: a small one that describes it (<id>.json) and its words (<id>.messages.ndjson). When a power cut, a full disk or
// another program destroys only the small one, no word is lost, so the chat has to be in the list again, open, and go on. What the small file knew
// comes from its readable beginning, from the list as it was before the start, or from the words. Real functions of the program on an invented data
// folder; a start of the program is a second copy of it on the same folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 头没了-')); Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
const NAMES = ['paths', 'readConfig', 'createSession', 'saveSession', 'loadSession', 'listSessions', 'deleteSession', 'updateSessionMeta', 'dropSessionBodyState', 'sessionWriteChains', 'sessionIndexPath', 'invalidateSessionIndex', 'restoreLostSessions',
  'flushSessionIndex', 'flushWorkbenchLogs', 'ensureStewardSession', 'journalIndexPath', 'mutateSession', 'resolvePermissionMode', 'bulkDeleteUnpinnedSessions'], copies = [], PROVIDER = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9', model: 'm', models: [{ id: 'm' }] };
let api = null; const FOLDER = path.join(root, '项目'), HOME = path.join(root, '平常的文件夹');
const settle = async () => { for (const copy of copies) { await Promise.allSettled([...copy.sessionWriteChains.values()]); await copy.flushSessionIndex(); await copy.flushWorkbenchLogs({ allowFailure: true }); } };
// `begin`: what 13 startServer does with the chats before anybody can ask for them.
async function start({ begin = true } = {}) {
  if (api) await settle(); copies.push(api = require('../lib/server-internals').loadServerInternals(NAMES, { withEval: true })); for (const name of ['detectClaudePath']) api.__eval(name + " = () => ''");
  if (begin) { await api.invalidateSessionIndex(); await api.restoreLostSessions(); } return api;
}
const config = more => { fs.mkdirSync(path.join(root, '数据', 'logs'), { recursive: true }); fs.writeFileSync(path.join(root, '数据', 'config.json'), JSON.stringify({ configSchema: 7, defaultWorkspace: HOME, stewardEnabledV1: true, stewardProviderId: 'fake', activeProvider: 'fake', providers: [PROVIDER], desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false, ...more })); };
config(); const real = { readFile: fsp.readFile, open: fsp.open, rename: fsp.rename }; let disk = null;
for (const [name, at] of [['readFile', 0], ['open', 0], ['rename', 1]]) fsp[name] = async (...args) => { if (disk) disk(name, String(args[at])); return real[name](...args); };
const fails = code => { throw Object.assign(Error(code), { code }); }, test = (name, body) => runner.test(name, { timeout: 120000 }, body);
runner.before(() => start()); runner.afterEach(() => { disk = null; });
runner.after(async () => { disk = null; await settle(); Object.assign(fsp, real); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const at = (id, end = '.json') => path.join(api.paths.sessions, id + end), read = file => fs.readFileSync(file, 'utf8'), beside = id => fs.readdirSync(api.paths.sessions).filter(name => name.startsWith(id + '.')).map(name => name.slice(id.length)).sort();
const open = id => { api.dropSessionBodyState(id); return api.loadSession(id); }, NOTE = /说明文件损坏了|was destroyed/, words = chat => chat && chat.messages.filter(row => !NOTE.test(row.content)).map(row => row.content), notes = chat => chat.messages.filter(row => row.role === 'system' && NOTE.test(row.content)).map(row => row.content), row = async id => (await api.listSessions()).find(meta => meta.id === id);
const SAID = ['帮我看看这份合同 😀', 'Gern', 'Und die zweite Seite?', 'Auch gut'];
async function chat(more = {}) {
  const made = await api.createSession({ title: '合同', cwd: FOLDER }); Object.assign(made, { turnSeq: 2, summary: 'Kurz', permissionMode: 'acceptEdits', messages: SAID.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content, turnSeq: 1 + (i >> 1), createdAt: `2026-10-0${i + 1}T08:00:00.000Z` })),
    providerHistory: SAID.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content })), providerHistoryCursor: 4 }, more);
  await api.saveSession(made); await api.listSessions(); await settle(); return made.id;
}
const ZEROS = () => Buffer.alloc(900), OLD_LIST = () => path.join(api.paths.sessions, '_index-last-start-v1.json'), other = id => JSON.stringify({ ...JSON.parse(read(at(id))), id: 'sess_andere' });
const damages = { 'zeros after a power cut': () => ZEROS(), 'only its beginning': id => read(at(id)).slice(0, 700), 'something else': () => 'not a chat', 'empty': () => '', 'an empty object': () => '{}', 'null': () => 'null', 'a list': () => '[]', 'its number and nothing else': id => JSON.stringify({ id }), 'the head of another chat': other };

test('a chat whose head file is destroyed is in the list after the next start, under its name, in its folder and with its permissions; it opens complete and goes on', async () => {
  for (const [what, damage] of Object.entries(damages)) {
    const id = await chat(); await api.updateSessionMeta(id, { pinned: true }); await settle(); const bad = damage(id); await settle(); fs.writeFileSync(at(id), bad); await start();
    const meta = await row(id); assert.ok(meta, what + ': it is in the list'); assert.deepEqual([meta.title, meta.cwd, meta.permissionMode, meta.messageCount, meta.pinned, meta.summary], ['合同', FOLDER, 'acceptEdits', 5, true, 'Kurz'], what);
    const back = await open(id); assert.deepEqual([words(back), back.providerHistory.length, back.turnSeq, back.kind], [SAID, 4, 2, 'quick_ask'], what); assert.equal(notes(back).length, 1); assert.match(notes(back)[0], /模型、技能、目标.*默认值/); assert.ok(!notes(back)[0].includes('工作文件夹'), 'the folder is known'); assert.equal(fs.readFileSync(at(id, '.json.corrupt'), 'utf8'), bad.toString(), what + ': the damaged file is kept');
    back.turnSeq = 3; back.messages.push({ role: 'user', content: 'weiter', turnSeq: 3 }); await api.saveSession(back); assert.deepEqual(words(await open(id)), [...SAID, 'weiter'], what);
    await start(); { const chat = await open(id); assert.deepEqual([words(chat).length, notes(chat).length], [5, 1], what + ', after one more start'); }; await api.deleteSession(id); assert.deepEqual(beside(id), [], what); assert.ok(!read(OLD_LIST()).includes(id), 'and nothing of a deleted chat stays in the kept list');
  }
});

test('it also comes back when it is opened first, by the page and the list at the same moment, and then only once', async () => {
  const id = await chat(); await start(); fs.writeFileSync(at(id), ZEROS()); const [first, , second] = await Promise.all([api.loadSession(id), api.listSessions(), api.loadSession(id)]); assert.deepEqual([words(first), words(second)], [SAID, SAID]);
  await settle(); assert.deepEqual(words(await open(id)), SAID); assert.equal((await api.listSessions()).filter(meta => meta.id === id).length, 1); assert.equal(read(at(id, '.messages.ndjson')).trimEnd().split('\n').length, 5, 'four and the note, once');
});

test('chats that an earlier version had given up come back, too; a deleted one does not', async () => {
  const [id, gone] = [await chat(), await chat()]; for (const one of [id, gone]) { fs.writeFileSync(at(one, '.json.corrupt'), read(at(one)).slice(0, 600)); fs.rmSync(at(one)); } await api.deleteSession(gone); fs.rmSync(api.sessionIndexPath(), { force: true });
  await start(); assert.deepEqual([(await row(id)).title, (await row(id)).cwd], ['合同', FOLDER]); assert.deepEqual(words(await open(id)), SAID); assert.equal(await row(gone), undefined); assert.deepEqual(beside(gone), []);
});

test('when nothing else is left the chat gets its first words as its name, and it says which folder it uses now', async () => {
  for (const [locale, part] of [['zh-CN', '工作文件夹说不准'], ['en-US', 'working folder is not certain']]) {
    config({ locale }); const id = await chat({ title: 'x' }); fs.writeFileSync(at(id), ZEROS()); fs.rmSync(api.sessionIndexPath(), { force: true }); await start();
    const meta = await row(id), back = await open(id); assert.deepEqual([meta.title, meta.cwd, meta.createdAt.slice(0, 10), back.turnSeq], [SAID[0], HOME, '2026-10-01', 2]);
    const [note] = notes(back); assert.ok(note.includes(part) && note.includes(HOME), note); assert.deepEqual(words(back), SAID); await start(); assert.equal(notes(await open(id)).length, 1, 'it says so once');
  }
  config();
});

test('what a chat is given to remember: kept where it is still known; otherwise it gets nothing until somebody decides, and it says so', async () => {
  const off = { memories: [], memoriesExplicit: false, memoryExclusions: [{ id: 'secret', scope: 'global' }] }, write = async id => { await api.mutateSession(id, fresh => { Object.assign(fresh, off); }, { saveOpts: { threadMemory: true } }); await settle(); };
  const lost = await chat(); await write(lost); fs.writeFileSync(at(lost), ZEROS()); await start(); const back = await open(lost);
  assert.deepEqual([back.memoriesExplicit, back.memories, back.memoryExclusions], [true, [], []], 'what was taken away is not known any more: memory is off'); assert.match(notes(back)[0], /原来给它哪些记忆说不准,?，?现在先关着/);
  // This process has stored it itself a moment ago: then it is known.
  const known = await chat(); await write(known); fs.writeFileSync(at(known), ZEROS()); const same = await open(known); assert.deepEqual([same.memoriesExplicit, same.memoryExclusions.map(one => one.id)], [false, ['secret']]); assert.doesNotMatch(notes(same)[0], /记忆说不准/);
});

test('while a file is held, or there is no room, nothing is moved, and the next time the chat is back', async () => {
  const id = await chat(); await start(); fs.writeFileSync(at(id), ZEROS()); const before = beside(id);
  for (const end of ['.messages.ndjson', '.provider.ndjson', '.json']) { disk = (step, file) => { if (step !== 'rename' && file === at(id, end)) fails('EBUSY'); }; assert.equal(await open(id), null, end); assert.deepEqual(beside(id), before, end); }
  disk = (step, file) => { if (step === 'rename' && file === at(id)) fails('ENOSPC'); }; assert.equal(await open(id), null); assert.ok(beside(id).includes('.json'), 'the place of the head is never empty');
  // Three starts in which it cannot be brought back: it stays in the list, and nothing that only the list knows is lost. (Every start asks for the list. One
  // that did not leaves only the list of the start before, and that one's wide permissions are not believed: see below.)
  const held = (step, file) => { if (step !== 'rename' && file === at(id, '.messages.ndjson')) fails('EBUSY'); }; disk = held; assert.equal((await row(id)).permissionMode, 'acceptEdits');
  for (let n = 0; n < 2; n++) { disk = held; await start(); for (let twice = 0; twice < 2; twice++) assert.deepEqual([(await row(id))?.title, (await row(id))?.permissionMode], ['合同', 'acceptEdits']); assert.equal(await open(id), null); await settle(); }
  disk = null; await start(); const back = await open(id); assert.deepEqual([words(back), back.title, back.cwd, back.permissionMode, notes(back).length], [SAID, '合同', FOLDER, 'acceptEdits', 1], 'the note is there once, although the first try had written it');
});

test('a half last line of the words, or a destroyed history for the model, does not keep the chat away', async () => {
  const id = await chat(); fs.appendFileSync(at(id, '.messages.ndjson'), '{"role":"user","content":"ha'); fs.writeFileSync(at(id, '.provider.ndjson'), 'BROKEN\n'); fs.writeFileSync(at(id), ZEROS()); await start();
  const back = await open(id); assert.deepEqual([words(back), back.providerHistory.length], [SAID, 0]); assert.equal(read(at(id, '.provider.ndjson.corrupt')), 'BROKEN\n'); assert.equal(read(at(id, '.messages.ndjson')).trimEnd().split('\n').length, 5);
});

test('a second damaged head does not replace the copy of the first one, and a chat with a goal comes back without it', async () => {
  const id = await chat({ kind: 'mission', mission: { goal: 'Vertrag', changeSeq: 3 } }); for (const bad of ['erste', 'zweite']) { fs.writeFileSync(at(id), bad); await start(); const back = await open(id); assert.deepEqual([words(back), back.kind, back.mission || null], [SAID, 'quick_ask', null], bad); }
  assert.deepEqual(beside(id).filter(end => end.startsWith('.json.corrupt')).map(end => read(at(id, end))).sort(), ['erste', 'zweite']); await api.deleteSession(id); assert.deepEqual(beside(id), []);
});

test('without readable words it is set aside as before, with all its bytes', async () => {
  const id = await chat(); fs.writeFileSync(at(id, '.messages.ndjson'), 'BROKEN\n'); fs.writeFileSync(at(id), '{'); assert.equal(await open(id), null); assert.equal(read(at(id, '.json.corrupt')), '{'); assert.equal(read(at(id, '.messages.ndjson')), 'BROKEN\n'); await start(); assert.equal(await row(id), undefined);
});

test('the conversation with the steward survives it as well', async () => {
  const first = await api.ensureStewardSession(await api.readConfig()); assert.equal(first.ok, true, first.error); const talk = await api.loadSession('steward'); talk.messages = [{ role: 'user', content: 'Merk dir das', turnSeq: 1 }]; talk.turnSeq = 1; await api.saveSession(talk); await settle(); const was = JSON.parse(read(at('steward')));
  fs.writeFileSync(at('steward'), ZEROS()); await start(); const again = await api.ensureStewardSession(await api.readConfig()); assert.equal(again.ok, true); assert.deepEqual(again.session.messages.map(row => row.content), ['Merk dir das']);
  const now = JSON.parse(read(at('steward'))); assert.deepEqual([now.kind, now.permissionMode, now.cwd, now.engineRoute], [was.kind, was.permissionMode, was.cwd, was.engineRoute]); assert.equal((await api.listSessions()).some(meta => meta.id === 'steward'), false);
});

test('a head that was saved with Notepad is a sound head', async () => {
  const id = await chat(); fs.writeFileSync(at(id), '\uFEFF' + read(at(id))); await start(); assert.equal((await row(id)).title, '合同'); const back = await open(id); assert.deepEqual([words(back), notes(back)], [SAID, []]); assert.deepEqual(beside(id).filter(end => /corrupt/.test(end)), []);
});

test('damaged while the program runs: renaming, a new permission or a change by the program come first; none waits for ever, and everything the list knows is kept', async () => {
  for (const change of [id => api.updateSessionMeta(id, { title: 'Neu' }), id => api.mutateSession(id, fresh => { fresh.title = 'Neu'; })]) {
    const id = await chat(); assert.ok(await row(id)); await settle(); fs.writeFileSync(at(id), ZEROS()); let late; await Promise.race([change(id), new Promise((resolve, reject) => { late = setTimeout(() => reject(Error('it waits for itself')), 20000); })]); clearTimeout(late);
    const back = await open(id); assert.deepEqual([back.title, back.cwd, back.permissionMode, words(back), notes(back).length], ['Neu', FOLDER, 'acceptEdits', SAID, 1]); assert.equal((await row(id)).title, 'Neu');
  }
});

test('a power cut destroys the list as well: the one of the start before knows the name, the folder and the permission; without it every step is asked', async () => {
  const known = await chat({ permissionMode: 'plan' }); await start(); const late = await chat({ title: 'später', permissionMode: 'plan' }); assert.ok(await row(late)); await settle(); for (const id of [known, late]) fs.writeFileSync(at(id), ZEROS()); fs.writeFileSync(api.sessionIndexPath(), ZEROS()); config({ permissionMode: 'auto' }); await start();
  assert.deepEqual([(await row(known)).title, (await row(known)).cwd, (await row(known)).permissionMode], ['合同', FOLDER, 'plan']); const back = await open(late); assert.equal(back.title, SAID[0]); assert.equal(api.resolvePermissionMode({ session: back, config: await api.readConfig() }), 'default', 'never the automatic mode of the settings'); assert.match(notes(back)[0], /每一步都先问你/); assert.ok(back.stewardTaint, 'the steward does not decide for it until the user has spoken');
  // The list of the start before can be out of date: the folder is used and named, of its permissions only the strict ones count.
  const loose = await chat({ permissionMode: 'bypass' }); await start(); await row(loose); await settle(); fs.writeFileSync(at(loose), ZEROS()); fs.writeFileSync(api.sessionIndexPath(), ZEROS()); await start(); const again = await open(loose); assert.deepEqual([again.title, again.cwd, again.permissionMode], ['合同', FOLDER, 'default']); assert.ok(notes(again)[0].includes(FOLDER) && /每一步都先问你/.test(notes(again)[0])); config();
});

test('an out-of-date permission from the start before does not become a current one by standing in the new list for a while', async () => {
  const id = await chat({ permissionMode: 'bypass' }); await start(); await row(id); await settle(); fs.writeFileSync(at(id), ZEROS()); fs.writeFileSync(api.sessionIndexPath(), ZEROS());
  disk = (step, file) => { if (step !== 'rename' && file === at(id, '.messages.ndjson')) fails('EBUSY'); }; await start(); assert.deepEqual([(await row(id)).title, (await row(id)).permissionMode], ['合同', 'default']); await settle(); disk = null;
  const back = await open(id); assert.deepEqual([back.title, back.permissionMode], ['合同', 'default']);
});

test('a 2.x file that does not say its number is a sound chat, also beside its old copy or beside words of an earlier try', async () => {
  for (const [n, beside2] of ['.json.v1bak', '.messages.ndjson'].entries()) {
    const id = 'sess_ohne' + n, whole = { title: 'Ohne Nummer', cwd: FOLDER, createdAt: '2024-01-02T03:04:05.000Z', updatedAt: '2024-01-02T03:04:05.000Z', turnSeq: 2, messages: SAID.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content })), providerHistory: [] };
    fs.writeFileSync(at(id), JSON.stringify(whole)); fs.writeFileSync(at(id, beside2), n ? JSON.stringify({ role: 'user', content: 'alt' }) + '\n' : JSON.stringify({ ...whole, id, title: 'alt', messages: whole.messages.slice(0, 2) }));
    const back = await open(id); assert.deepEqual([back.title, back.cwd, words(back), notes(back).length], ['Ohne Nummer', FOLDER, SAID, 0], beside2); assert.ok(!beside(id).some(end => end.startsWith('.json.corrupt')), beside2);
  }
});

test('the same chat asked for in other letters, as Windows allows, keeps its head and its name', { skip: process.platform !== 'win32' }, async () => {
  const id = await chat(), other = 'SESS' + id.slice(4).toUpperCase(), before = read(at(id)); const back = await api.loadSession(other); assert.deepEqual([back.id, back.title, back.permissionMode], [id, '合同', 'acceptEdits']); await settle(); assert.equal(read(at(id)), before);
  fs.writeFileSync(at(id), ZEROS()); api.dropSessionBodyState(id); const repaired = await api.loadSession(other); assert.deepEqual([repaired.id, words(repaired)], [id, SAID]); assert.equal(JSON.parse(read(at(id))).id, id); assert.deepEqual(fs.readdirSync(api.paths.sessions).filter(name => name.toLowerCase().startsWith(id.toLowerCase()) && !name.startsWith(id)), []);
});

test('a chat whose words are damaged as well is not listed, not even once; a copy of its head that is held at the start is waited for', async () => {
  const id = await chat(); fs.writeFileSync(at(id, '.messages.ndjson'), 'BROKEN\n'); fs.writeFileSync(at(id), '{'); await start(); assert.equal(await row(id), undefined); assert.equal(await row(id), undefined);
  const held = await chat({ title: 'gehalten' }); fs.renameSync(at(held), at(held, '.json.corrupt')); fs.writeFileSync(at(held, '.json.corrupt'), read(at(held, '.json.corrupt')).slice(0, 700)); fs.rmSync(api.sessionIndexPath(), { force: true }); disk = (step, file) => { if (step !== 'rename' && file === at(held, '.json.corrupt')) fails('EBUSY'); }; await start(); assert.equal(fs.existsSync(at(held)), false); disk = null; await start(); assert.equal((await row(held)).title, 'gehalten');
});

test('many chats deleted at once leave nothing in the kept list', async () => {
  const ids = [await chat({ title: 'weg 1' }), await chat({ title: 'weg 2' })], stays = await chat({ title: 'bleibt' }); await api.updateSessionMeta(stays, { pinned: true }); await start(); await row(stays); const done = await api.bulkDeleteUnpinnedSessions(); for (const id of ids) assert.ok(done.deleted.includes(id)); const kept = read(OLD_LIST()); assert.ok(kept.includes(stays) && !ids.some(id => kept.includes(id)) && !kept.includes('weg 1'));
});

test('results of background work that the chat has already are not brought a second time, and the number of a question that was taken back is not used again', async () => {
  const id = await chat({ messages: [...SAID.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content, turnSeq: 1 + (i >> 1) })), { role: 'system', content: 'fertig', backgroundJobId: 'job_1' }], backgroundJobSeen: ['job_1'] });
  fs.mkdirSync(path.dirname(api.journalIndexPath(id)), { recursive: true }); fs.writeFileSync(api.journalIndexPath(id), JSON.stringify([{ turnSeq: 7, entrySeq: 1, tool: 'file_write', path: 'x', op: 'modify' }])); fs.writeFileSync(at(id), ZEROS()); await start();
  const back = await open(id); assert.deepEqual([back.backgroundJobSeen, back.turnSeq], [['job_1'], 7]);
});

test('a head that was cut off in the middle of a long list of tools still gives everything before it', async () => {
  const id = await chat({ goalNote: 'x, "y", {z', skills: ['a', 'b'], prefixCache: { tools: Array.from({ length: 900 }, (_, n) => ({ name: 'tool_' + n, text: 'does, "this" and {that}, ' + n })) } }); const text = read(at(id)); fs.writeFileSync(at(id), text.slice(0, text.indexOf('tool_700'))); fs.rmSync(api.sessionIndexPath(), { force: true }); await start(); fs.rmSync(OLD_LIST(), { force: true });
  const back = await open(id); assert.deepEqual([back.title, back.cwd, back.permissionMode, back.skills.map(row => row.id), back.goalNote], ['合同', FOLDER, 'acceptEdits', ['a', 'b'], 'x, "y", {z']);
});

test('while the talk with the steward cannot be read the steward does not begin a new one; words that nobody can read are kept before it does', async () => {
  await api.ensureStewardSession(await api.readConfig()); const talk = await api.loadSession('steward'); talk.messages = [{ role: 'user', content: 'Merk dir das', turnSeq: 1 }]; talk.turnSeq = 1; await api.saveSession(talk); await settle(); fs.writeFileSync(at('steward'), ZEROS()); await start();
  for (const [end, head] of [['.messages.ndjson'], ['.json'], ['.messages.ndjson', '']]) { if (head !== undefined) fs.writeFileSync(at('steward'), head); api.dropSessionBodyState('steward'); disk = (step, file) => { if (step !== 'rename' && file === at('steward', end)) fails('EBUSY'); }; const refused = await api.ensureStewardSession(await api.readConfig()); assert.deepEqual([refused.ok, refused.error], [false, 'storage.read_failed'], end); assert.match(refused.message, /过一会儿再试/); }
  disk = null; assert.match(read(at('steward', '.messages.ndjson')), /Merk dir das/); assert.deepEqual((await api.ensureStewardSession(await api.readConfig())).session.messages.map(row => row.content), ['Merk dir das']);
  await settle(); fs.writeFileSync(at('steward', '.messages.ndjson'), 'BROKEN Merk dir das\n'); fs.writeFileSync(at('steward'), '{'); await start(); const fresh = await api.ensureStewardSession(await api.readConfig()); assert.deepEqual([fresh.ok, fresh.session.messages], [true, []]); assert.equal(read(at('steward', '.messages.ndjson.corrupt')), 'BROKEN Merk dir das\n');
});

test('the real start does all this before the first list: the router brings the lost chats back after it has put the old list aside', async () => {
  const { functionBlock } = require('../lib/source-slice'), boot = functionBlock(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13-http-router.js'), 'utf8'), 'startServerInner'), aside = boot.indexOf('await invalidateSessionIndex();'), back = boot.indexOf('await restoreLostSessions();');
  assert.ok(aside > 0 && back > aside && back < boot.indexOf('listenWithFallback('), 'the order in startServerInner');
});
