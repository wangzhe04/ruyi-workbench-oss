'use strict';
// Files that grow row by row: the steward's inbox and decisions, scheduled runs, run logs, the program's log. What is in such a
// file after a power cut or a full disk, what a reader is told about it, and that a sealed row in ordinary data is never shown
// and never written over. The real program on an invented data folder; only the disk is watched, held back or made to fail.
require('../lib/self-isolate-home');
const { test, after, beforeEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 逐行-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'WorkDataJournals', 'readLogTailSnapshot', 'flushWorkbenchLogs',
  'stewardInboxPath', 'stewardAppendInboxRows', 'stewardReadInboxRows', 'stewardDecisionsPath', 'stewardAppendDecision', 'stewardDecisionsRead',
  'schedulerFiresPath', 'schedulerAppendFire', 'schedulerReadFireRows'], { withEval: true });
// Until 3.3 every writer asks the settings whether data is encrypted. Without this the real CLI would be looked for on each run.
api.__eval('ask => { readConfig = ask; }')(async () => ({}));
fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7 }));

// ---- the disk
const disk = {}, original = { appendFile: fsp.appendFile, truncate: fsp.truncate, open: fsp.open, stat: fsp.stat };
const error = (code, text) => Object.assign(Error(text), { code });
fsp.appendFile = async (file, text, ...rest) => {
  if (!disk.half || path.dirname(file) === api.paths.logs) return original.appendFile(file, text, ...rest);
  const { half } = disk; disk.half = null; await original.appendFile(file, text.slice(0, -half)); throw error('ENOSPC', 'no space left on device'); };
fsp.truncate = async (...args) => { if (disk.locked) throw error('EIO', 'the disk refuses'); return original.truncate(...args); };
fsp.stat = async (file, options) => disk.frozen?.file === file && options?.bigint ? disk.frozen.stat : original.stat(file, options);
fsp.open = async (file, ...rest) => {
  const handle = await original.open(file, ...rest);
  return new Proxy(handle, { get(target, name) {
    if (name === 'stat' && disk.frozen?.file === file) return async () => disk.frozen.stat;
    if (name === 'read') return async (...args) => { const got = await target.read(...args); disk.read += got.bytesRead; disk.largest = Math.max(disk.largest, got.bytesRead); return got; };
    const value = Reflect.get(target, name); return typeof value === 'function' ? value.bind(target) : value;
  } });
};
const freeze = async file => { disk.frozen = { file, stat: await original.stat(file, { bigint: true }) }; };
beforeEach(() => { Object.assign(disk, { half: null, locked: false, frozen: null, read: 0, largest: 0 }); });
after(() => { Object.assign(fsp, original); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

// ---- one file of its own, and rows
let made = 0;
function rowFile(text) {
  const file = path.join(root, '行-' + ++made + '.ndjson'); if (text !== undefined) fs.writeFileSync(file, text);
  const owner = api.WorkDataJournals.create({ file, context: { kind: 'steward-decisions', sessionId: 'steward' }, enabled: async () => false });
  return { file, owner, text: () => fs.readFileSync(file, 'utf8'), append: (rows, number) => owner.append(rows, () => fsp.appendFile(file, lines(rows)), null, number) };
}
const lines = rows => rows.map(row => row + '\n').join(''), row = n => JSON.stringify({ seq: n, text: '第 ' + n + ' 行 ' + 'x'.repeat(280) });
const many = (from, to) => Array.from({ length: to - from + 1 }, (_, index) => row(from + index));
const all = f => f.owner.readWindow(Infinity, 1), refused = failure => { assert.match(String(failure.code), /^work_data/, failure.stack); return true; };

// ---- three real files with their real writers and readers; a row is known by its number
const DECIDED = { file: api.stewardDecisionsPath(), read: async () => (await api.stewardDecisionsRead({ limit: 200 })).rows.map(at => Number(at.tool)).reverse() };
const STORES = {
  inbox: { file: api.stewardInboxPath(), read: async () => (await api.stewardReadInboxRows()).map(at => at.inboxSeq),
    write: numbers => api.stewardAppendInboxRows(numbers.map(n => ({ inboxSeq: n, kind: 'done', sessionId: 'sess_a', seq: n, at: new Date().toISOString(), payload: { summary: '完成' }, count: 1 }))) },
  // A decision is noted in passing: nobody waits for it, a failure goes to the log. The reader stands in the same queue.
  decisions: { ...DECIDED, quiet: true, write: async ([n]) => { api.stewardAppendDecision({ tool: String(n), args: { text: '决定' } }); await DECIDED.read(); } },
  'scheduled runs': { file: api.schedulerFiresPath(), read: async () => (await api.schedulerReadFireRows()).map(at => Number(at.runId)),
    write: ([n]) => api.schedulerAppendFire({ phase: 'registered', taskId: '任务', runId: String(n) }) },
};

test('a half last row, left by a power cut, is cut off before the next row; every whole row stays and the new one is whole', async () => {
  for (const [name, store] of Object.entries(STORES)) {
    await store.write([1]); await store.write([2]); const whole = fs.readFileSync(store.file, 'utf8');
    fs.appendFileSync(store.file, Buffer.from('{"seq":3,"text":"断电').subarray(0, -1));
    assert.deepEqual(await store.read(), [1, 2], name + ': the half row is shown, or hides whole ones');
    await store.write([3]); assert.deepEqual(await store.read(), [1, 2, 3], name + ': the row after the half one is lost');
    const now = fs.readFileSync(store.file, 'utf8'); assert.ok(now.startsWith(whole), name); assert.equal(now.trimEnd().split('\n').map(JSON.parse).length, 3, name);
    fs.rmSync(store.file);
  }
});

test('on a full disk a write that got half through is not reported as done; nothing is written behind the half row, even when it cannot be cut off yet', async () => {
  for (const [name, store] of Object.entries(STORES)) {
    await store.write([1]); const before = fs.readFileSync(store.file, 'utf8'); disk.half = 20;     // the disk is full, and nothing else is wrong: what was begun is taken away again
    if (store.quiet) await store.write([2]); else await assert.rejects(store.write(name === 'inbox' ? [2, 3] : [3]), { code: 'ENOSPC' }, name);
    assert.equal(fs.readFileSync(store.file, 'utf8'), before, name + ': the beginning of the failed write is still there'); disk.half = 20; disk.locked = true;
    if (store.quiet) await store.write([2]); else await assert.rejects(store.write(name === 'inbox' ? [2, 3] : [3]), { code: 'ENOSPC' }, name + ': the failure is not reported');
    const broken = fs.readFileSync(store.file); assert.notEqual(broken.at(-1), 10, name);
    if (store.quiet) await store.write([4]); else await assert.rejects(store.write([4]), { code: 'EIO' }, name + ': a row was written behind the half one');
    assert.ok(fs.readFileSync(store.file).equals(broken), name + ': a row was written behind the half one');
    disk.locked = false; await store.write([5]);
    // Row 2 of the inbox was whole when the disk was full. It could not be taken back while the file was locked, so it may stay.
    assert.deepEqual((await store.read()).filter(n => n !== 2), [1, 5], name);
    fs.readFileSync(store.file, 'utf8').trimEnd().split('\n').forEach(JSON.parse); fs.rmSync(store.file);
  }
});

test('after a failed write nothing is taken from memory: the count, the half row and the last number come from the file', async () => {
  const f = rowFile(lines(many(1, 20))); await f.append([row(21)], 21); disk.half = 100;
  await assert.rejects(f.append([row(22), row(23)], 23), { code: 'ENOSPC' });
  const state = await f.owner.preflight(), found = f.text().split('\n'), half = found.pop(); assert.deepEqual([state.count, state.tornBytes], [found.length, Buffer.byteLength(half)]);
  assert.equal(await f.owner.plainTip(), undefined, 'the last number is that of a row that was not written');
});

test('every complete row is counted and handed over byte for byte, also an empty, a damaged and an odd one; a half last row is told apart', async () => {
  const whole = ['{"n":1,"text":"第一行 😀"}', '', 'not json', '{"n":2}\r', '{"text":"{\\"w\\":2}","args":{"w":2}}'], half = '{"n":3,"te';
  const f = rowFile(lines(whole) + half), seen = [], text = lines(whole) + half;
  const visited = await f.owner.readWindow(0, 0, (line, number, complete) => { seen.push([line, number, complete]); });
  assert.deepEqual(seen, [...whole.map((line, number) => [line, number, true]), [half, 5, false]]);
  const read = await all(f); assert.equal(read.text, text);
  for (const [name, answer] of Object.entries({ visited, read, admitted: await f.owner.preflight() }))
    assert.deepEqual([answer.count, answer.committedBytes, answer.tornBytes, answer.tornReserved], [5, Buffer.byteLength(lines(whole)), 10, false], name);
  assert.equal(f.text(), text, 'reading changes nothing');
});

test('a file that is not there yet is empty, not an error, and looking at it does not make it', async () => {
  const f = rowFile(), empty = await all(f); assert.deepEqual([empty.text, empty.count, empty.tornBytes, empty.stamp, empty.droppedHead], ['', 0, 0, 'missing', false]);
  assert.equal((await f.owner.preflight()).stamp, 'missing'); assert.equal(fs.existsSync(f.file), false);
  await f.append(['{"n":1}']); assert.equal(f.text(), '{"n":1}\n'); assert.equal((await all(f)).count, 1);
});

test('a long file is read from its end: exactly the last bytes, with the note that the beginning is missing; a short one is whole', async () => {
  const text = lines(many(1, 900)), size = Buffer.byteLength(text), f = rowFile(text), end = bytes => Buffer.from(text).subarray(-bytes).toString('utf8');
  for (const bytes of [1000, 70000, 200001]) {
    const tail = await f.owner.readWindow(size - 1, bytes); assert.equal(tail.droppedHead, true); assert.equal(tail.text, end(bytes), bytes + ' bytes'); assert.equal(tail.count, 900);
    const own = await f.owner.readWindow(size - 1, bytes, null, false, async () => ({ text: end(bytes), droppedHead: true }));
    assert.deepEqual([own.text, own.droppedHead, own.count, own.tornBytes], [end(bytes), true, 900, 0], 'the reader of the store');
  }
  const short = await f.owner.readWindow(size, 10); assert.equal(short.droppedHead, false); assert.equal(short.text, text);
});

test('two looks at a file tell whether it changed in between, even when size and times are the same', async () => {
  const f = rowFile(lines(many(1, 300))), look = () => f.owner.readWindow(0, 0, () => {}), first = await look(), again = await look();
  assert.deepEqual([again.stamp, again.digest], [first.stamp, first.digest]); assert.match(first.digest, /^[0-9a-f]{64}$/); assert.equal(await f.owner.fileStamp(), first.stamp);
  await freeze(f.file); fs.writeFileSync(f.file, f.text().replace('第 150 行', '第 051 行')); const swapped = await look();
  assert.equal(swapped.stamp, first.stamp); assert.notEqual(swapped.digest, first.digest, 'another row is taken for the same');
  disk.frozen = null; await f.append([row(301)]); const grown = await look(); assert.notEqual(grown.stamp, first.stamp); assert.notEqual(grown.digest, swapped.digest);
});

test('a file that is rewritten while it is read is refused, instead of giving out half old and half new rows', async () => {
  const old = lines(many(1, 300)), fresh = old.replaceAll('行', '列') + lines([row(301)]), f = rowFile(old); let done = false;
  const rewrite = () => { if (!done) { done = true; fs.writeFileSync(f.file, fresh); } };
  await assert.rejects(f.owner.readWindow(0, 0, (line, number) => { if (number === 150) rewrite(); }), refused); assert.equal(done, true);
  fs.writeFileSync(f.file, old); done = false;
  await assert.rejects(f.owner.readWindow(1e9, 1e9, null, false, async () => { const text = f.text(); rewrite(); return { text, droppedHead: false }; }), refused);
  assert.equal((await all(f)).text, fresh, 'afterwards it can be read again');
});

test('adding a row does not read the whole file again, however long it is', async () => {
  const f = rowFile(lines(many(1, 20000))), size = fs.statSync(f.file).size; await f.append([row(20001)]); disk.read = 0;
  for (let n = 20002; n <= 20101; n++) await f.append([row(n)]);
  assert.ok(disk.read <= 100 * 64 * 1024, '100 rows read ' + disk.read + ' bytes of a file of ' + size);
  assert.equal((await all(f)).count, 20101);
});

test('the last number is taken from memory only while the file is as our own row left it; after anybody else it is looked up', async () => {
  const f = rowFile(), number = () => f.owner.plainTip(); assert.equal(await number(), undefined);
  await f.append([row(1)], 1); await f.append([row(2)], 2); assert.equal(await number(), 2);
  fs.appendFileSync(f.file, row(3) + '\n'); assert.equal(await number(), undefined, 'a row of another writer is not noticed');
  await f.append([row(4)], 4); assert.equal(await number(), 4); assert.equal((await f.owner.preflight()).count, 4);
  await f.owner.replace([row(4)], () => fsp.writeFile(f.file, row(4) + '\n')); assert.equal(await number(), undefined, 'the file was rewritten');
  await f.append([row(5)], 5); assert.equal((await all(f)).text, lines([row(4), row(5)])); fs.rmSync(f.file); assert.equal(await number(), undefined, 'the file is gone');
});

test('a very long row has no limit: it stays whole, counts as one, is looked through in small pieces, and rows can follow it', async () => {
  const long = JSON.stringify({ text: '长'.repeat(4 * 1024 * 1024) }), f = rowFile(long + '\n'); await f.append(['{"n":2}']);
  assert.ok(disk.largest <= 1024 * 1024, 'it was read in one piece of ' + disk.largest + ' bytes');
  const tail = await f.owner.readWindow(1000, 1000); assert.equal(tail.count, 2); assert.ok(tail.text.endsWith('长"}\n{"n":2}\n'));
  assert.equal(f.text(), long + '\n{"n":2}\n');
});

// ---- a row that 3.1 sealed, by hand and without any key, in the forms it can have
const CIPHER = 'R0VIRUlNTklT', sealed = (fill = 0) => '{"w":2,"e":{"seq":0,"envelope":{"v":1,"iv":"AAAAAAAAAAAAAAAA","ciphertext":"' + CIPHER + 'A'.repeat(fill) + '","tag":"AAAAAAAAAAAAAAAAAAAAAA=="}}}';
const SEALED = {
  alone: [sealed()], first: [sealed(), ...many(2, 5)], 'in the middle, far from both ends': [...many(1, 60), sealed(), ...many(62, 120)], last: [...many(1, 5), sealed()],
  'with an escaped name': [row(1), sealed().replace('"w"', '"\\u0077"')], 'with the mark behind the text': [row(1), '{"e":{"ciphertext":"' + CIPHER + '"},"w":2}'],
  'in blocks': [row(1), '{"w":3,"h":{"seq":1},"b":[{"ciphertext":"' + CIPHER + '"}]}', row(3)],
};

test('a sealed row in ordinary data is refused by every reader, never handed over as text, and never written over or behind', async () => {
  for (const [where, rows] of Object.entries(SEALED)) for (const end of ['\n', '']) {
    const f = rowFile(rows.join('\n') + end), before = f.text(), seen = [], never = () => { throw Error(where + ': it was written'); };
    const wrote = { append: () => f.owner.append([row(200)], never), rewrite: () => f.owner.replace([row(200)], never), admit: () => f.owner.preflight() };
    const read = { whole: () => all(f), end: () => f.owner.readWindow(100, 100), rows: () => f.owner.readWindow(0, 0, line => { seen.push(line); }), kept: () => f.owner.readProof(1000, 1000),
      'reader of the store': () => f.owner.readWindow(1e9, 1e9, null, false, async () => ({ text: before, droppedHead: false })) };
    for (const [name, work] of Object.entries({ ...wrote, ...read })) await assert.rejects(work(), failure => refused(failure) && !failure.message.includes(CIPHER), 'a row ' + where + (end ? '' : ', without line end') + ': ' + name);
    assert.ok(!seen.join().includes(CIPHER), where); assert.equal(f.text(), before, where);
  }
});

test('half a sealed row at the end is not taken for an ordinary half row: it is reported, not shown and not cut off', async () => {
  const half = sealed(400).slice(0, 300), f = rowFile(lines(many(1, 3)) + half), before = f.text(), seen = [];
  await assert.rejects(f.append([row(4)]), refused); await assert.rejects(f.owner.replace([row(4)], () => { throw Error('it was written'); }), refused); assert.equal(f.text(), before);
  const answer = await f.owner.readWindow(0, 0, line => { seen.push(line); }); assert.deepEqual([answer.tornReserved, answer.tornBytes, answer.count], [true, 300, 3]); assert.deepEqual(seen, many(1, 3));
  assert.equal((await f.owner.readWindow(1e9, 1e9, null, false, async () => ({ text: before, droppedHead: false }))).text, lines(many(1, 3)));
});

test('before a file is rewritten or cut every byte is looked at again, also when size, times and both ends are the same', async () => {
  const cover = sealed(120), rows = many(1, 80); rows[40] = JSON.stringify({ seq: 41, pad: 'y'.repeat(cover.length - 19) }); assert.equal(rows[40].length, cover.length);
  const f = rowFile(lines(rows)); await f.append([row(81)]); await freeze(f.file); fs.writeFileSync(f.file, f.text().replace(rows[40], cover)); const before = f.text();
  await assert.rejects(f.owner.replace([row(81)], () => { throw Error('it was rewritten'); }), refused); await assert.rejects(f.owner.preflight(null, { complete: true }), refused);
  assert.equal(f.text(), before);
});

test('the page with the program\'s log shows no sealed row either', async () => {
  // The page shows the latest day, and the cases above made the program write into today's file. So the folder is emptied first,
  // and the day here is one that no clock reaches.
  await api.flushWorkbenchLogs(); for (const name of fs.readdirSync(api.paths.logs)) fs.rmSync(path.join(api.paths.logs, name));
  const file = path.join(api.paths.logs, 'workbench-9999-12-31.ndjson'); fs.writeFileSync(file, lines([row(1), sealed(), row(3)]));
  await assert.rejects(api.readLogTailSnapshot(10), failure => refused(failure) && failure.statusCode === 503);
  fs.writeFileSync(file, lines([row(1), row(3)])); assert.deepEqual((await api.readLogTailSnapshot(10)).lines, [row(1), row(3)]);
});
