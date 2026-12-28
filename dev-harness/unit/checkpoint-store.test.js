'use strict';
// The undo copies of a chat: the list, the stored former versions, the notes about what was undone, and cleaning up. What a
// damaged list, a damaged copy or a full disk costs the user. Real functions of the program on an invented data folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto'), zlib = require('node:zlib');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 检查点-')), work = path.join(root, '工作区'), KB = 1024; fs.mkdirSync(work);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')), { RUYI_JOURNAL_GLOBAL_MAX_BYTES: String(KB * KB) });
const api = require('../lib/server-internals').loadServerInternals(['createSession', 'saveSession', 'loadSession', 'rewindSession', 'journalDir', 'journalRecord', 'journalBytesImage', 'journalConfirmAfterImages', 'journalRollback',
  'journalRevertLogRecord', 'journalRevertLogRead', 'journalRevertNoticesPeek', 'journalRevertNoticesAck', 'writeHistorySnapshot', 'rehydrateObservation', 'journalGlobalSweepOnce',
  'journalWriteChains', 'sessionWriteChains', 'flushSessionIndex', 'flushWorkbenchLogs']);
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging
const settle = async present => { await Promise.allSettled([...api.journalWriteChains.values(), ...api.sessionWriteChains.values()]); return api.journalGlobalSweepOnce(present); };
runner.after(async () => { await settle(); await api.flushSessionIndex(); await api.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

// ---- the disk: `watch` hears of every write before it is made and can make it fail, `listed` of every folder that was just listed
let watch = null, listed = null;
for (const [name, at] of [['writeFile', 0], ['rename', 1], ['link', 1], ['copyFile', 1]]) { const real = fsp[name]; fsp[name] = async (...args) => { if (watch) watch(String(args[at]), name); return real(...args); }; }
const readdir = fsp.readdir; fsp.readdir = async (...args) => { const names = await readdir(...args); if (listed) listed(String(args[0])); return names; };
const during = async (seen, act) => { watch = seen; try { return await act(); } finally { watch = null; } };
// The program deletes a file that it could not finish without waiting for it, so look until it is gone.
const cleared = async left => { for (const end = Date.now() + 20000; left().length && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 20)); return left(); };

const read = file => fs.readFileSync(file, 'utf8'), sha = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
async function chat(title) {
  const { id } = await api.createSession({ title, cwd: work }), dir = api.journalDir(id), here = path.join(work, id); fs.mkdirSync(here);
  const at = name => path.join(here, name), index = path.join(dir, 'index.json'), blob = (turn, entry = 0) => path.join(dir, `${turn}-${entry}.gz`);
  // One change as a file tool makes it: the former version is stored, the file is written, the new version is noted.
  const change = async (turn, name, before, after) => {
    if (before !== null && (!fs.existsSync(at(name)) || !fs.readFileSync(at(name)).equals(Buffer.from(before)))) fs.writeFileSync(at(name), before);
    const record = await api.journalRecord(id, turn, 'file_write', at(name), before === null ? 'create' : 'modify', before, api.journalBytesImage(after));
    fs.writeFileSync(at(name), after); if (record.ok) assert.equal((await api.journalConfirmAfterImages([record])).ok, true, 'a change that counts as stored is in the list'); return record;
  };
  return { id, dir, at, index, blob, change, list: () => JSON.parse(read(index)), names: () => fs.readdirSync(dir).sort(), text: name => read(at(name)), undo: turn => api.journalRollback(id, turn).catch(error => assert.fail('the whole undo broke off: ' + error.message)) };
}
const undone = out => [out.ok, (out.reverted || []).map(row => path.basename(row.path)).sort(), (out.failed || []).map(row => path.basename(row.path))];

test('an undo brings back every byte, also of a file that looks like stored data of the program; list and copies are plain JSON and gzip', async () => {
  const t = await chat('bytes'), noise = crypto.randomBytes(40 * KB);
  const files = { 'gbk.txt': Buffer.from([0xef, 0xbb, 0xbf, 0xd6, 0xd0, 13, 10, 0, 255]), '空.txt': Buffer.alloc(0), 'like.json': Buffer.from('{"workData":3,"schema":1}\nAAAA\n'), 'noise.bin': Buffer.concat([noise, Buffer.from('\n{"workData":3}\n'), noise.subarray(0, 30 * KB)]) };
  for (const [name, body] of Object.entries(files)) assert.equal((await t.change(1, name, body, 'neu')).ok, true, name);
  assert.equal(read(t.index), JSON.stringify(t.list())); assert.deepEqual(t.list().map(row => [row.entrySeq, row.path]), Object.keys(files).map((name, i) => [i, t.at(name)]));
  Object.values(files).forEach((body, i) => assert.deepEqual(zlib.gunzipSync(fs.readFileSync(t.blob(1, i))), body)); assert.ok(fs.readFileSync(t.blob(1, 3)).includes('"workData":3'), 'the mark can be seen in the copy');
  assert.deepEqual(undone(await t.undo(1)), [true, Object.keys(files).sort(), []]);
  for (const [name, body] of Object.entries(files)) assert.deepEqual(fs.readFileSync(t.at(name)), body, name);
  assert.deepEqual([t.list(), t.names()], [[], ['index.json']], 'nothing is left over');
});

test('a damaged list is set aside, not overwritten: from then on changes can be undone again', async () => {
  for (const broken of ['[{"turnSeq":1,', '{"turnSeq":1}', '', '\0\0\0\0']) {
    const t = await chat('list'); await t.change(1, 'a.txt', 'eins', 'zwei'); fs.writeFileSync(t.index, broken);
    assert.equal((await t.undo(1)).ok, false); assert.equal(t.text('a.txt'), 'zwei');
    assert.equal((await t.change(2, 'a.txt', 'zwei', 'drei')).ok, true, JSON.stringify(broken)); assert.deepEqual(t.list().map(row => row.turnSeq), [2]);
    const aside = t.names().filter(name => name.startsWith('index.json.corrupt')); assert.equal(aside.length, 1, 'the damaged list is kept beside the new one'); assert.equal(read(path.join(t.dir, aside[0])), broken);
    assert.equal((await t.undo(2)).ok, true); assert.equal(t.text('a.txt'), 'zwei');
  }
});

test('a damaged copy costs only its own file: that one stays as it is and is named, the others come back, and it can be tried again', async () => {
  const damage = { 'cut off': body => body.subarray(0, body.length - 9), 'no gzip': () => 'x', zeros: body => Buffer.alloc(body.length), missing: () => null };
  for (const [name, spoil] of Object.entries(damage)) {
    const t = await chat('copy'); for (const file of ['a.txt', 'b.txt', 'c.txt']) await t.change(1, file, 'alt ' + file, 'neu ' + file);
    const good = fs.readFileSync(t.blob(1, 1)), bad = spoil(good); if (bad === null) fs.rmSync(t.blob(1, 1)); else fs.writeFileSync(t.blob(1, 1), bad);
    assert.deepEqual(undone(await t.undo(1)), [true, ['a.txt', 'c.txt'], ['b.txt']], name); assert.deepEqual(['a.txt', 'b.txt', 'c.txt'].map(t.text), ['alt a.txt', 'neu b.txt', 'alt c.txt'], name);
    assert.deepEqual(t.list().map(row => row.path), [t.at('b.txt')], name);
    fs.writeFileSync(t.blob(1, 1), good); assert.deepEqual(undone(await t.undo(1)), [true, ['b.txt'], []], name); assert.equal(t.text('b.txt'), 'alt b.txt');
  }
});

test('a copy that is exchanged while the undo is running is not written into the file of the user', async () => {
  const t = await chat('swap'); for (const file of ['a.txt', 'b.txt']) await t.change(1, file, 'alt ' + file, 'neu ' + file); let swapped = false;
  const out = await during(file => { if (file === t.at('b.txt') && !swapped) { swapped = true; fs.writeFileSync(t.blob(1, 0), zlib.gzipSync('fremd')); } }, () => t.undo(1));     // the last change is undone first
  assert.equal(swapped, true); assert.deepEqual(undone(out), [true, ['b.txt'], ['a.txt']]); assert.match(out.failed[0].reason, /snapshot_changed/);
  assert.deepEqual([t.text('a.txt'), t.text('b.txt'), t.list().map(row => row.entrySeq)], ['neu a.txt', 'alt b.txt', [0]]);
});

test('a full disk costs the undo of this one change, not the ones before', async () => {
  for (const full of ['2-0.gz', 'index.json']) {
    const t = await chat('full'); await t.change(1, 'a.txt', 'eins', 'zwei'); const before = read(t.index); let begun = 0;
    const record = await during((file, call) => {
      if (path.dirname(file) !== t.dir || !path.basename(file).startsWith(full)) return;
      if (call === 'writeFile') { fs.appendFileSync(file, 'half'); begun++; }     // the disk takes the beginning only
      throw Object.assign(Error('invented'), { code: 'ENOSPC' });
    }, () => t.change(2, 'b.txt', 'b alt', 'b neu'));
    assert.ok(begun, full + ': a file was begun'); assert.equal(record.ok, false, full + ': the tool hears that this cannot be undone');
    assert.deepEqual(await cleared(() => t.names().filter(name => name.endsWith('.tmp'))), [], full + ': the unfinished file is deleted'); assert.equal(read(t.index), before, full + ': the list is as it was');
    assert.equal((await t.undo(1)).ok, true, full); assert.equal(t.text('a.txt'), 'eins'); assert.equal((await t.change(3, 'b.txt', 'b neu', 'b 3')).ok, true); assert.equal((await t.undo(3)).ok, true); assert.equal(t.text('b.txt'), 'b neu');
  }
});

test('a busy index after turn 21 keeps every listed snapshot usable', async ctx => {
  const t = await chat('busy index');
  for (let turn = 1; turn <= 20; turn++) await t.change(turn, turn + '.txt', 'before', 'after');
  const { readFile } = fsp;
  let blocked = false;
  const held = ctx.mock.method(fsp, 'readFile', async (file, ...args) => {
    if (file === t.index && t.list().length === 21) {
      blocked = true;
      throw Object.assign(Error('held'), { code: 'EBUSY' });
    }
    return readFile(file, ...args);
  });
  const record = await api.journalRecord(t.id, 21, 'file_write', t.at('21.txt'), 'modify', 'before');
  held.mock.restore();
  assert.ok(record.ok && blocked);
  assert.equal(t.list().length, 21);
  assert.deepEqual(t.list().filter(row => !fs.existsSync(t.blob(row.turnSeq, row.entrySeq))), []);
  assert.equal((await t.undo(1)).ok, true);
  assert.equal(t.text('1.txt'), 'before');
});

test('the last twenty turns can be undone, one after the other; older copies are removed', async () => {
  const t = await chat('turns'); for (let turn = 1; turn <= 22; turn++) await t.change(turn, 'a.txt', 'v' + (turn - 1), 'v' + turn);
  const kept = Array.from({ length: 20 }, (_, i) => i + 3); assert.deepEqual(t.list().map(row => row.turnSeq), kept); assert.deepEqual(t.names(), [...kept.map(turn => `${turn}-0.gz`), 'index.json'].sort());
  for (const turn of kept.reverse()) { assert.equal((await t.undo(turn)).ok, true, 'turn ' + turn); assert.equal(t.text('a.txt'), 'v' + (turn - 1)); }
  assert.deepEqual([(await t.undo(2)).ok, t.text('a.txt')], [false, 'v2']);
});

test('going back to an earlier message puts the files of all later turns back, and names the one it could not', async () => {
  const t = await chat('rewind'), session = await api.loadSession(t.id), said = turn => ({ role: 'user', content: 'Frage ' + turn, turnSeq: turn });
  session.messages = [1, 2, 3].flatMap(turn => [said(turn), { role: 'assistant', content: 'Antwort ' + turn, turnSummary: { turnSeq: turn } }]); session.turnSeq = 3; await api.saveSession(session);
  await t.change(1, 'a.txt', 'a0', 'a1'); await t.change(2, 'a.txt', 'a1', 'a2'); await t.change(2, 'neu.txt', null, 'n'); await t.change(3, 'a.txt', 'a2', 'a3'); await t.change(3, 'b.txt', 'b0', 'b1'); fs.writeFileSync(t.blob(3, 1), 'x');
  const out = await api.rewindSession(t.id, 2, true);
  assert.deepEqual([out.ok, out.lastUserText, out.filesFailed.map(row => row.path)], [true, 'Frage 2', [t.at('b.txt')]]); assert.deepEqual([t.text('a.txt'), t.text('b.txt'), fs.existsSync(t.at('neu.txt'))], ['a1', 'b1', false]);
  assert.deepEqual((await api.loadSession(t.id)).messages.map(row => row.content), ['Frage 1', 'Antwort 1']);
  assert.equal((await t.undo(1)).ok, true); assert.equal(t.text('a.txt'), 'a0', 'the turn that stayed can still be undone');
});

test('the notes about undone changes keep the newest hundred, those the model was already told go first, and a damaged file of notes does not stop new ones', async () => {
  const t = await chat('notes'), note = turn => api.journalRevertLogRecord(t.id, [{ path: t.at('a.txt'), op: 'modify', tool: 'file_write', turnSeq: turn, entrySeq: 0 }]), turns = async () => (await api.journalRevertLogRead(t.id)).map(row => row.turnSeq);
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i), file = path.join(t.dir, 'reverts.json');
  await api.journalRevertLogRecord(t.id, range(1, 105).map(turnSeq => ({ path: t.at('a.txt'), op: 'modify', tool: 'file_write', turnSeq, entrySeq: 0 }))); assert.deepEqual(await turns(), range(6, 105));
  await api.journalRevertNoticesAck(t.id, (await api.journalRevertNoticesPeek(t.id)).filter(row => row.turnSeq >= 50 && row.turnSeq < 60).map(row => row.seq)); assert.equal((await api.journalRevertNoticesPeek(t.id)).length, 90);
  for (const turn of [106, 107, 108]) await note(turn);
  assert.deepEqual(await turns(), [...range(6, 49), ...range(53, 108)]); assert.equal((await api.journalRevertNoticesPeek(t.id)).length, 93, 'nothing is dropped before the model heard of it');
  assert.equal(read(file), JSON.stringify({ schema: 1, items: await api.journalRevertLogRead(t.id) }));
  for (const broken of ['{"schema":1,"items":[', '[]', '']) { fs.writeFileSync(file, broken); assert.deepEqual(await api.journalRevertNoticesPeek(t.id), []); await note(200); assert.deepEqual((await api.journalRevertNoticesPeek(t.id)).map(row => [row.turnSeq, row.paths]), [[200, [t.at('a.txt')]]]); }
});

for (const persistent of [false, true]) test('a busy undo log keeps pending notices, persistent=' + persistent, async ctx => {
  const t = await chat('busy notes'), file = path.join(t.dir, 'reverts.json');
  const note = turnSeq => api.journalRevertLogRecord(t.id, [{ path: t.at('a.txt'), turnSeq }]);
  await note(1);
  const before = read(file), { readFile } = fsp;
  let busy = true;
  ctx.mock.method(fsp, 'readFile', async (name, ...args) => {
    if (name === file && busy) {
      busy = persistent;
      throw Object.assign(Error('held'), { code: 'EBUSY' });
    }
    return readFile(name, ...args);
  });
  if (persistent) {
    await assert.rejects(note(2), { code: 'storage.read_failed' });
    assert.equal(read(file), before);
  } else {
    await note(2);
    assert.deepEqual((await api.journalRevertNoticesPeek(t.id)).map(row => row.turnSeq), [1, 2]);
  }
});

test('when the room is used up, the present chat keeps every undo and its four newest long texts, and loses no more than necessary', async () => {
  const store = async (t, count, size) => {
    const refs = []; for (let i = 0; i < count; i++) {
      const content = crypto.randomBytes(size).toString('base64'), name = await api.writeHistorySnapshot(t.id, 5, [{ role: 'tool', tool_call_id: 'x', content }], true); assert.ok(name, 'the folder of the present chat was taken away while it was used'); refs.push(name + ':0:' + sha(content));
      const time = Date.now() / 1000 - 1000 + i; fs.utimesSync(path.join(t.dir, name.replaceAll(':', '-') + '.json.gz'), time, time);     // one after the other, also where the clock of the disk is coarse
    }
    await settle(t.id); const left = []; for (const ref of refs) left.push((await api.rehydrateObservation(t.id, ref)).ok); return left;
  };
  const first = await chat('room'); await first.change(1, 'a.txt', 'alt', 'neu'); fs.utimesSync(first.blob(1), 1, 1);
  assert.deepEqual(await store(first, 6, 300 * KB), [false, false, true, true, true, true], 'four stay, also when they alone are too much');
  assert.equal((await first.undo(1)).ok, true, 'the undo is still there'); assert.equal(first.text('a.txt'), 'alt');
  fs.utimesSync(first.dir, 1, 1);     // no longer of the last day, else it would be kept as a whole
  assert.deepEqual(await store(await chat('room 2'), 7, 160 * KB), [false, true, true, true, true, true, true], 'one was enough');
});

test('a folder that disappears while the room is measured does not stop the cleaning', async () => {
  const t = await chat('clean'), all = path.dirname(t.dir), [gone, old] = ['sess_weg', 'sess_alt'].map(name => path.join(all, name)); await settle(); let vanished = false;
  for (const [dir, size] of [[gone, KB], [old, 1200 * KB]]) { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, '1-0.gz'), Buffer.alloc(size)); fs.utimesSync(dir, 1, 1); }
  listed = dir => { if (dir === all) { vanished ||= fs.existsSync(gone); fs.rmSync(gone, { recursive: true, force: true }); } };
  try { await api.journalGlobalSweepOnce(t.id); } finally { listed = null; }
  assert.ok(vanished, 'the folder was still there when the program listed it'); assert.equal(fs.existsSync(old), false, 'the oldest chat makes room');
});
