'use strict';
// What the program keeps beside the file of a chat: the copy of a chat from 2.x that is made before the chat is rewritten in
// the present form, and damaged files that are set aside. Real functions of the program on an invented data folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 旧会话-')); Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'createSession', 'saveSession', 'loadSession', 'listSessions', 'deleteSession', 'updateSessionMeta',
  'dropSessionBodyState', 'sessionWriteChains', 'sessionIndexPath', 'flushSessionIndex', 'flushSessionIndexSync', 'withSessionIndexLock', 'flushWorkbenchLogs']);
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging
const settle = async () => { await Promise.allSettled([...api.sessionWriteChains.values()]); await api.flushSessionIndex(); await api.withSessionIndexLock(async () => {}); await api.flushWorkbenchLogs({ allowFailure: true }); };
runner.after(async () => { await settle(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

// ---- the disk: `watch` hears of every call before it is made and can make it fail, `frozen` hides that a file has changed
let watch = null, frozen = null;
for (const [name, at, kind] of [['readFile', 0, 'read'], ['open', 0, 'read'], ['writeFile', 0, 'write'], ['appendFile', 0, 'write'], ['copyFile', 1, 'write'], ['rename', 1, 'write']]) {
  const real = fsp[name];
  fsp[name] = async (...args) => { if (watch) watch(name === 'open' && args[1] && args[1] !== 'r' ? 'write' : kind, String(args[at]), name); return real(...args); };
}
const stat = fsp.stat; fsp.stat = async (file, ...rest) => frozen && String(file) === frozen.file && rest[0]?.bigint ? frozen.stat : stat(file, ...rest);
const during = async (seen, work) => { watch = seen; try { return await work(); } finally { watch = frozen = null; } };
const refuse = code => { throw Object.assign(Error('invented: ' + code), { code }); };
// The program deletes a file that it could not finish without waiting for it, so look until it is gone.
const cleared = async left => { for (const end = Date.now() + 20000; left().length && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 20)); return left(); };

// ---- the files of a chat, by what follows its number
const COPY = '.json.v1bak', HEAD = '.json', MESSAGES = '.messages.ndjson', PROVIDER = '.provider.ndjson', OLD = '2024-01-02T03:04:05.000Z';
const at = (id, end) => path.join(api.paths.sessions, id + end), write = (id, end, body) => fs.writeFileSync(at(id, end), body);
const files = id => Object.fromEntries(fs.readdirSync(api.paths.sessions).filter(name => name.startsWith(id + '.')).sort().map(name => [name.slice(id.length), fs.readFileSync(path.join(api.paths.sessions, name), 'utf8')]));
const open = id => { api.dropSessionBodyState(id); return api.loadSession(id).catch(error => assert.fail(id + ' cannot be opened: ' + error.message)); };     // as after a new start of the program
const texts = chat => chat && chat.messages.map(row => row.content), listed = async id => (await api.listSessions()).some(row => row.id === id);
const SAID = ['第一句 😀', 'erste Antwort', 'letzte Frage'];
function chat2x(id, said = SAID) {
  const messages = said.map((content, i) => ({ role: i % 2 ? 'assistant' : 'user', content, createdAt: OLD, turnSeq: 1 + (i >> 1) }));
  const chat = { id, title: '旧 ' + id, cwd: root, createdAt: OLD, updatedAt: OLD, turnSeq: 2, messages, providerHistory: [{ role: 'user', content: said[0] }] };
  const raw = '\r\n' + JSON.stringify(chat, null, '\t') + '\r\n \r\n'; fs.mkdirSync(api.paths.sessions, { recursive: true }); write(id, HEAD, raw); return raw;
}
const converted = async (id, said) => { const raw = chat2x(id, said); assert.equal((await open(id)).messages.length, (said || SAID).length); return raw; };

test('a chat from 2.x opens complete, and its old file is kept byte for byte until the new files have been read once', async () => {
  const raw = chat2x('sess_old');
  assert.deepEqual(texts(await open('sess_old')), SAID);
  assert.equal(files('sess_old')[COPY], raw, 'the copy is the old file'); assert.equal(JSON.parse(files('sess_old')[HEAD]).messages, undefined, 'the chat itself is in the present form');
  const again = await open('sess_old'); assert.deepEqual([texts(again), again.providerHistory.length, again.title, again.updatedAt], [SAID, 1, '旧 sess_old', OLD]);
  assert.deepEqual(Object.keys(files('sess_old')), [HEAD, MESSAGES, PROVIDER], 'the copy has done its work'); assert.equal(await listed('sess_old'), true);
});

test('when the new files are damaged before that, the chat comes back from the old file, and the old file is not written over', async () => {
  const damage = { 'a broken line': id => write(id, MESSAGES, 'BROKEN\n' + files(id)[MESSAGES]), 'messages lost': id => fs.rmSync(at(id, MESSAGES)), 'half of the messages': id => write(id, MESSAGES, files(id)[MESSAGES].split('\n').slice(0, 2).join('\n') + '\n'),
    'zeros after a power cut': id => write(id, PROVIDER, '\0'.repeat(200) + '\n') };
  for (const [name, spoil] of Object.entries(damage)) {
    const id = 'sess_back' + Object.keys(damage).indexOf(name), raw = await converted(id); spoil(id);
    assert.deepEqual(texts(await open(id)), SAID, name); assert.equal(files(id)[COPY], raw, name + ': the copy is still the old file');
    assert.deepEqual(texts(await open(id)), SAID, name + ', opened once more'); assert.deepEqual(Object.keys(files(id)), [HEAD, MESSAGES, PROVIDER], name);
  }
});

test('a copy that is not this chat brings no foreign and no empty chat: everything is set aside as it was and can be put back', async () => {
  const other = chat2x('sess_other', ['geheim']), own = id => JSON.parse(chat2x(id));
  const wrong = { 'another chat': () => other, 'a head of the present form': id => JSON.stringify({ ...own(id), storageVersion: 2, messages: undefined }), 'no messages': id => JSON.stringify({ id }), 'cut off': id => JSON.stringify(own(id)).slice(0, -40), 'empty': () => '' };
  for (const [name, make] of Object.entries(wrong)) {
    const id = 'sess_wrong' + Object.keys(wrong).indexOf(name), copy = make(id); await converted(id); const good = files(id); write(id, COPY, copy); write(id, MESSAGES, 'BROKEN\n');
    assert.equal(await open(id), null, name);
    assert.deepEqual(files(id), { [HEAD + '.corrupt']: good[HEAD], [COPY]: copy, [MESSAGES + '.corrupt']: 'BROKEN\n', [PROVIDER + '.corrupt']: good[PROVIDER] }, name); assert.equal(await listed(id), false, name);
    for (const end of [HEAD, MESSAGES, PROVIDER]) { fs.rmSync(at(id, end + '.corrupt')); write(id, end, good[end]); }
    assert.deepEqual(texts(await open(id)), SAID, name + ', put back'); assert.equal(await listed(id), true, name);
  }
});

test('a copy that cannot be read right now does not count as missing: nothing is moved or cut, and the next time the chat is back', async () => {
  // What the other program does, and what the copy has to be afterwards.
  const half = raw => raw.slice(0, raw.indexOf('letzte')), meanwhile = { locked: [() => refuse('EACCES'), raw => raw], 'half written by a copying program': [(id, raw) => write(id, COPY, half(raw)), half] };
  for (const [name, [act, left]] of Object.entries(meanwhile)) {
    const id = 'sess_later' + Object.keys(meanwhile).indexOf(name), raw = await converted(id); write(id, MESSAGES, 'BROKEN\n'); const before = files(id); let met = 0;
    const chat = await during((kind, file) => { if (file === at(id, COPY) && kind === 'read') { met++; act(id, raw); } }, () => open(id)); assert.ok(met, name);
    assert.equal(chat, null, name); const { [COPY]: copy, ...rest } = files(id), { [COPY]: whole, ...untouched } = before; assert.equal(whole, raw);
    assert.equal(copy, left(raw), name + ': the program leaves the copy alone'); assert.deepEqual(rest, untouched, name);
    write(id, COPY, raw); assert.deepEqual(texts(await open(id)), SAID, name + ', later');
  }
});

test('a copy that another program replaces while the chat is being opened is not deleted unseen, even when date and size are the same', async () => {
  for (const hidden of [false, true]) {
    const id = 'sess_swap' + Number(hidden), raw = await converted(id), foreign = raw.replace('erste', 'zweit'); assert.equal(Buffer.byteLength(foreign), Buffer.byteLength(raw)); let swapped = false;
    const now = await stat(at(id, COPY), { bigint: true });
    const chat = await during((kind, file) => {
      if (swapped || file !== at(id, MESSAGES)) return;
      swapped = true; write(id, COPY, foreign); if (hidden) frozen = { file: at(id, COPY), stat: now }; else fs.utimesSync(at(id, COPY), 1, 1);
    }, () => open(id));
    assert.equal(swapped, true); assert.deepEqual(texts(chat), SAID); assert.equal(files(id)[COPY], foreign, hidden ? 'same date and size' : 'another date');
  }
});

test('a full disk while a chat from 2.x is rewritten costs nothing: the chat is shown, the old file stays, and later it is rewritten once', async () => {
  for (const end of [MESSAGES, PROVIDER, HEAD]) {
    const id = 'sess_full' + end.split('.')[1], raw = chat2x(id), unfinished = () => fs.readdirSync(api.paths.sessions).filter(name => name.startsWith(id + '.') && name.endsWith('.tmp')); let begun = 0;
    const aims = file => file === at(id, end) || file.startsWith(at(id, end)) && /^\.\d+\.[0-9a-f]+\.tmp$/.test(file.slice(at(id, end).length));
    const shown = await during((kind, file, call) => {
      if (kind !== 'write' || !aims(file)) return;
      if (call === 'writeFile') { fs.appendFileSync(file, '{"half":'); begun++; }     // the disk takes the beginning only
      refuse('ENOSPC');
    }, () => open(id)); assert.ok(begun, end + ': a file was begun');
    assert.deepEqual(texts(shown), SAID, end); assert.deepEqual(await cleared(unfinished), [], end + ': the unfinished file is deleted'); assert.equal(files(id)[HEAD], raw, end + ': the old file is untouched');
    for (const time of ['later', 'and after that']) assert.deepEqual(texts(await open(id)), SAID, end + ' ' + time); assert.equal(files(id)[MESSAGES].trim().split('\n').length, SAID.length, end);
  }
});

test('a chat from 2.x opens complete also when there is room for only a part of the copy', async () => {
  const raw = chat2x('sess_nocopy'); let met = 0;
  const shown = await during((kind, file) => { if (kind === 'write' && file === at('sess_nocopy', COPY)) { met++; write('sess_nocopy', COPY, raw.slice(0, 90)); refuse('ENOSPC'); } }, () => open('sess_nocopy')); assert.ok(met);
  for (const chat of [shown, await open('sess_nocopy'), await open('sess_nocopy')]) assert.deepEqual(texts(chat), SAID);
});

test('a chat file that is cut off is kept with its bytes and the other chats stay: a chat with words comes back from them, one without a word is set aside, and a repaired file opens again', async () => {
  const [good, bad] = [await api.createSession({ title: 'heil', cwd: root }), await api.createSession({ title: 'defekt', cwd: root })];
  const said = await api.createSession({ title: 'mit Worten', cwd: root }); said.messages.push({ role: 'user', content: 'noch da', createdAt: OLD, turnSeq: 1 }); await api.saveSession(said); await settle();
  const half = files(said.id)[HEAD].slice(0, 60); write(said.id, HEAD, half); assert.equal(texts(await open(said.id))[0], 'noch da'); assert.equal(files(said.id)[HEAD + '.corrupt'], half); assert.equal(await listed(said.id), true);   // the rest: session-lost-head.test.js
  const before = files(bad.id), cut = before[HEAD].slice(0, 60);
  write(bad.id, HEAD, cut); assert.equal(await open(bad.id), null);
  const { [HEAD]: head, ...rest } = before; assert.deepEqual(files(bad.id), { ...rest, [HEAD + '.corrupt']: cut }); assert.deepEqual([await listed(bad.id), await listed(good.id)], [false, true]);
  write(bad.id, HEAD, head); assert.deepEqual(texts(await open(bad.id)), []); assert.equal(await listed(bad.id), true);
});

test('deleting a chat also deletes its old copy and its set-aside files, and nothing of a chat with a similar number', async () => {
  const beside = [COPY, HEAD + '.corrupt', MESSAGES + '.corrupt', PROVIDER + '.corrupt', MESSAGES + '.prevbody', PROVIDER + '.prevbody'];
  for (const id of ['sess_gone', 'sess_gone2']) { await converted(id); for (const end of beside) write(id, end, 'geheim'); }
  const kept = files('sess_gone2'); await api.deleteSession('sess_gone'); await settle();
  assert.deepEqual(files('sess_gone'), {}); assert.deepEqual(files('sess_gone2'), kept); assert.deepEqual([await listed('sess_gone'), await listed('sess_gone2')], [false, true]);
});

test('a new title in the last moment before the end of the program is still written into the list file, which is plain text', async () => {
  const chat = await api.createSession({ title: 'vorher', cwd: root }), list = () => fs.readFileSync(api.sessionIndexPath(), 'utf8'), title = () => JSON.parse(list()).find(row => row.id === chat.id)?.title;
  await api.listSessions(); await settle(); assert.equal(title(), 'vorher');
  await api.updateSessionMeta(chat.id, { title: '最后改的名字 😀' }); api.flushSessionIndexSync();
  assert.equal(title(), '最后改的名字 😀'); assert.equal(list(), JSON.stringify(JSON.parse(list()), null, 2));
});
