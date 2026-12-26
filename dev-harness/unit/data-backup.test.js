'use strict';
// Making a backup while the program works: what is in the file is what is on the disk, also for files that change
// during the copy; the pause is short; failure and cancel leave nothing that looks like a backup.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadDataBackup } = require('../lib/data-backup-modules');
const { seed, census, hash } = require('../lib/work-data-seed');
const { DataBackupFormat: Format, DataBackup, DataFolders } = loadDataBackup(['DataBackup']);
const code = suffix => error => { assert.equal(error.code, 'data_backup.' + suffix, error.stack); return true; };

function world(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 备份-')), base = path.join(dir, 'data 数据'); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const seeded = seed(base, { lookalike: true, ...options.seed }), out = path.join(dir, 'out put');
  const log = []; let phase = 'open', busy = {}, requests = [];
  // The rules of 13ag that matter here: one lease, idle() may wait, abort resumes.
  const maintenance = { status: () => ({ phase, busy, owners: { open: requests.map(id => typeof id === 'object' ? id : { id, kind: 'http' }) } }), accepting: () => phase === 'open', begin({ signal }) {
    assert.equal(phase, 'open'); signal.throwIfAborted(); phase = 'waiting'; log.push('closed'); let done = false; const resume = () => { assert.ok(!done, 'resumed twice'); done = true; phase = 'open'; log.push('open'); };
    signal.addEventListener('abort', () => { if (!done) resume(); }, { once: true });
    return { async idle() { await options.idle?.(base); signal.throwIfAborted(); phase = 'idle'; }, assertIdle() { assert.equal(phase, 'idle'); }, resume };
  } };
  const host = { version: '9.9.9', now: () => Date.UTC(2026, 11, 23, 16, 0, 0), alive: pid => pid === 4, secrets: async () => ({ vault: null }), maintenance,
    where: async () => ({ start: base, active: base, works: base + '-components', mode: 'plain', receipts: [], ...options.where }), ...options.host };
  const ctx = { signal: new AbortController().signal, phases: [], phase(name) { this.phases.push(name); options.phase?.(name, base); }, total() {}, progress() {}, ...options.ctx };
  return { dir, base, out, seeded, host, ctx, log, api: DataBackup.create(host), setBusy: value => { busy = value; }, setRequests: value => { requests = value; }, run: args => DataBackup.create(host).run({ directory: out, ...args }, ctx) };
}
async function contents(file, password) { const seen = new Map(); const result = await Format.walk(file, { password, visit: async row => { seen.set(row.name, hash(await row.bytes())); } }); return { ...result, files: new Map([...result.index.files.keys()].map(name => [name, seen.get(name)])) }; }
// What should be in a backup: everything on the disk except what the design leaves out.
function expected(base) {
  const all = new Map();
  for (const [rel, sha] of census(base)) if (!DataFolders.omitReason(rel)) all.set('data/' + rel, sha);
  for (const [rel, sha] of census(base + '-components')) all.set('components/' + rel, sha);
  return all;
}
const sorted = map => [...map].sort((a, b) => a[0] < b[0] ? -1 : 1);

test('the backup holds every file, also receipts and works, and names what is left out', async t => {
  for (const password of [undefined, 'synthetic only 2026']) {
    const w = world(t), result = await w.run({ password }), got = await contents(result.file, password);
    assert.deepEqual(sorted(got.files), sorted(expected(w.base)));
    for (const name of ['data/hyperlink/' + 'a'.repeat(64) + '/' + 'b'.repeat(32) + '.json', 'components/voice/studio/配音 一/result.wav', 'data/uploads/file_def456/data.json']) assert.ok(got.files.has(name), name);
    assert.deepEqual(new Set(result.omitted.map(row => row.reason)), new Set(['cache', 'worktrees', 'unfinished'])); assert.ok(result.omitted.every(row => row.bytes > 0));
    assert.equal(path.basename(result.file), 'Ruyi-20261223-160000' + (password ? '.ruyi-backup' : '.tar.gz')); assert.deepEqual(fs.readdirSync(w.out), [path.basename(result.file)]);
    assert.deepEqual(w.log, ['closed', 'open']); assert.equal(got.secrets === null, !password);
  }
});

test('the entry that is on its way into the settings of the Claude program is left out: it can hold keys, and it is written anew', async t => {
  const w = world(t), rel = 'generated/claude-component-entry.json'; fs.mkdirSync(path.join(w.base, 'generated'), { recursive: true }); fs.writeFileSync(path.join(w.base, rel), '{"env":{"KEY":"synthetic only"}}');
  const result = await w.run({}), got = await contents(result.file); assert.ok(!got.files.has('data/' + rel)); assert.ok(result.omitted.some(row => row.path === 'data/' + rel && row.reason === 'runtime' && row.files === 1));
});

test('the list of what was written into the settings of Kimi Code belongs to this computer: it is left out', async t => {
  const w = world(t); fs.writeFileSync(path.join(w.base, 'kimi-mcp-sync.json'), '{"managedIds":["ruyi"],"previous":{}}');
  const result = await w.run({}), got = await contents(result.file); assert.ok(!got.files.has('data/kimi-mcp-sync.json')); assert.ok(result.omitted.some(row => row.path === 'data/kimi-mcp-sync.json' && row.reason === 'runtime'));
});

test('what a check of 3.1 put aside stays out of the backup and is named: some of it can be sealed, and nobody would notice there', async t => {
  const w = world(t), dir = path.join(w.base, 'quarantine-v1', '2026-12-01T10-00-00-000Z-0123abcd', 'data', 'sessions'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'sess_one.json.corrupt-1'), '{"workData":2,"version":2}');
  const result = await w.run({}), got = await contents(result.file); assert.equal(result.complete, true); assert.equal([...got.files.keys()].some(name => /quarantine/.test(name)), false);
  const row = result.omitted.find(item => item.path === 'data/quarantine-v1'); assert.deepEqual([row.reason, row.files], ['old-copies', 1]); assert.ok(fs.existsSync(path.join(dir, 'sess_one.json.corrupt-1')), 'it stays where it is');
});

test('emptied attachment lists that 3.1 left in plain data are no sealed data, and do not stop the backup', async t => {
  // Switching encryption off copied these two lists as they were when no attachment was sealed any more.
  const lists = ['uploads/_catalog-attachments-v1.json', 'uploads/_catalog-tool-images-v1.json'], id = 'a'.repeat(48), sealed = '{"workData":3,"rows":0}\n'; const w = world(t, { where: { generation: id } }); for (const rel of lists) fs.writeFileSync(path.join(w.base, rel), sealed);
  const result = await w.run({}), got = await contents(result.file); assert.equal(result.complete, true); for (const rel of lists) assert.ok(!got.files.has('data/' + rel) && result.omitted.some(row => row.path === 'data/' + rel && row.reason === 'old-key'), rel);
  const root = path.join(w.dir, 'plain'), active = path.join(root, '.work-data', 'generations', id), pointer = mode => fs.writeFileSync(path.join(root, '.work-data', 'active-v1.json'), JSON.stringify({ id, mode })); fs.mkdirSync(path.join(active, 'uploads'), { recursive: true }); fs.writeFileSync(path.join(active, 'config.json'), '{}'); for (const rel of lists) fs.writeFileSync(path.join(active, rel), sealed);
  pointer('plain'); let signs = await DataFolders.encryptionSigns(root); assert.deepEqual([signs.written, signs.leftovers, signs.signs.marker], [false, false, false]);
  // Any other sealed record still counts, and so do the lists without a plain manifest.
  fs.mkdirSync(path.join(active, 'sessions')); fs.writeFileSync(path.join(active, 'sessions', 'x.json'), sealed); signs = await DataFolders.encryptionSigns(root); assert.equal(signs.leftovers, true); const flat = world(t); fs.writeFileSync(path.join(flat.base, lists[0]), sealed); assert.equal((await DataFolders.encryptionSigns(flat.base)).leftovers, true); await assert.rejects(flat.run({}), code('sealed_leftovers'));
});

test('too many files are refused by name right after listing, before anything is written', async t => {
  const w = world(t, { host: { maxFiles: 10 } }); await assert.rejects(w.run({}), error => { assert.equal(error.params.limit, 10); assert.ok(error.params.count > 40); return code('too_many_files')(error); }); assert.ok(!fs.existsSync(w.out) || !fs.readdirSync(w.out).length); assert.deepEqual(w.log, []);
});

test('links are named and the backup is not called complete; works that cannot be reached are not passed over', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'platte'); fs.mkdirSync(far); assert.equal((await w.run({})).complete, true); fs.symlinkSync(far, path.join(w.base, 'memory-link'), 'junction');
  const result = await w.run({}), got = await contents(result.file); assert.equal(result.complete, false); assert.deepEqual(result.links.map(row => row.path), ['data/memory-link']); assert.equal(got.end.complete, false); assert.equal(got.end.links.length, 1);
  // The works lie on a disk that is not connected.
  fs.rmdirSync(path.join(w.base, 'memory-link')); fs.renameSync(w.base + '-components', path.join(far, 'werke')); fs.symlinkSync(path.join(far, 'werke'), w.base + '-components', 'junction'); assert.equal((await w.run({})).complete, true, 'connected');
  fs.renameSync(path.join(far, 'werke'), path.join(far, 'weg')); await assert.rejects(w.run({}), code('unreadable')); const partial = await w.run({ skipUnreadable: true }); assert.equal(partial.complete, false); assert.equal(partial.unreadable.length, 1);
});

test('cache and work trees come in when asked for', async t => {
  const w = world(t), result = await w.run({ include: ['webcache', 'agent-worktrees'] }), got = await contents(result.file);
  assert.ok(got.files.has('data/agent-worktrees/wt1/file.txt') && [...got.files.keys()].some(name => name.startsWith('data/webcache/'))); assert.ok(!got.files.has('data/runtime.json'));
});

test('files that change, appear or disappear while the copy runs end up in their last state', async t => {
  const names = ['sessions/sess_one.json', 'uploads/file_new/neu.txt', 'usage/2026-10.jsonl', 'skills/tool_two/SKILL.md', 'uploads/file_big001/大 文件.bin'];
  let step = 0;
  const change = (base, tag) => { for (const rel of names.slice(0, 2)) { fs.mkdirSync(path.dirname(path.join(base, rel)), { recursive: true }); fs.writeFileSync(path.join(base, rel), tag + rel); } };
  const w = world(t, { seed: { bigBytes: 20 * 1024 * 1024 }, phase: (name, base) => { if (name === 'copying') change(base, 'during'); },
    idle: async base => { step++; change(base, 'just before quiet '); fs.appendFileSync(path.join(base, names[2]), 'angehängt\n'); fs.rmSync(path.join(base, names[3]));
      const fd = fs.openSync(path.join(base, names[4]), 'r+'); fs.writeSync(fd, 'geändert', 9 * 1024 * 1024); fs.closeSync(fd); } });
  const result = await w.run({}), got = await contents(result.file); assert.equal(step, 1);
  assert.deepEqual(sorted(got.files), sorted(expected(w.base))); assert.ok(!got.files.has('data/' + names[3])); assert.ok(got.index.dropped.has('data/' + names[3]));
});

test('a file written again within the same time stamp is still copied in its last state', async t => {
  const rel = 'voice-lexicon.json', time = new Date();
  const w = world(t, { phase: (name, base) => { if (name === 'listing') { fs.writeFileSync(path.join(base, rel), 'AAAA'); fs.utimesSync(path.join(base, rel), time, time); } },
    idle: async base => { fs.writeFileSync(path.join(base, rel), 'BBBB'); fs.utimesSync(path.join(base, rel), time, time); } });
  const got = await contents((await w.run({})).file); assert.equal(got.files.get('data/' + rel), hash('BBBB'));
});

test('receipts that stayed in the start folder are taken along, the active ones win', async t => {
  const w = world(t), gen = path.join(w.base, '.work-data', 'generations', 'c'.repeat(48)), one = 'hyperlink/' + 'a'.repeat(64) + '/' + 'b'.repeat(32) + '.json';
  seed(gen, { works: false }); fs.writeFileSync(path.join(gen, one), 'aktiv'); fs.writeFileSync(path.join(w.base, one), 'alt'); fs.writeFileSync(path.join(w.base, 'hyperlink', 'nur-alt.json'), 'x');
  w.host.where = async () => ({ start: w.base, active: gen, works: w.base + '-components', mode: 'plain', receipts: [path.join(w.base, 'hyperlink')] });
  const got = await contents((await w.run({})).file);
  assert.equal(got.files.get('data/' + one), hash('aktiv')); assert.equal(got.files.get('data/hyperlink/nur-alt.json'), hash('x')); assert.ok(![...got.files.keys()].some(name => name.includes('.work-data')));
});

test('running work is waited for with the interface open; work that does not end opens it again', async t => {
  const w = world(t, { host: { quietLimitMs: 900, closeLimitMs: 200 } }); w.setBusy({ turns: 1 });
  await assert.rejects(w.run({}), error => { code('still_busy')(error); assert.deepEqual(error.params.blockers, [{ kind: 'turns', count: 1 }]); return true; });
  assert.deepEqual(w.log, []); assert.deepEqual(fs.readdirSync(w.out), []);
  let hang = 1; const v = world(t, { host: { closeLimitMs: 100, openAgainMs: 50 }, idle: () => hang-- > 0 ? new Promise(resolve => setTimeout(resolve, 300)) : null });
  await v.run({}); assert.deepEqual(v.log, ['closed', 'open', 'closed', 'open']);
});

test('a request that waits for an answer is waited for with the interface open; later requests are not', async t => {
  // Open from the start: intake is never closed over it.
  const w = world(t, { host: { quietLimitMs: 900 } }); w.setRequests([7]);
  await assert.rejects(w.run({}), error => { code('still_busy')(error); assert.deepEqual(error.params.blockers, [{ kind: 'requests', count: 1 }]); return true; }); assert.deepEqual(w.log, []);
  // It came while intake was closing: after the limit intake opens and stays open until exactly this request is done.
  const answered = [], v = world(t, { host: { closeLimitMs: 100 }, idle: () => { if (answered.length) return null; v.setRequests([8]); setTimeout(() => { answered.push(v.log.join()); v.setRequests([9]); }, 1200); return new Promise(resolve => setTimeout(resolve, 200)); } });
  await v.run({}); assert.deepEqual(answered, ['closed,open'], 'open while the question waits'); assert.deepEqual(v.log, ['closed', 'open', 'closed', 'open'], 'request 9 came later and does not count');
});

test('a small question to a model beside the turns is waited for with the interface open, also one that comes later', async t => {
  for (const kind of ['memory-proposal', 'thread-brief', 'hyperlink-wake']) {
    // The question comes while the backup waits already, and has its answer after two more looks.
    const seen = [], w = world(t, { phase: name => { if (name !== 'waiting' || seen.push(name) > 3) return; if (seen.length === 1) w.setRequests([{ id: 8, kind }]); if (seen.length === 3) { seen.push(w.log.join()); w.setRequests([]); } } });
    w.setRequests([7]);
    await w.run({}); assert.deepEqual(seen, ['waiting', 'waiting', 'waiting', ''], kind + ': still open when the question had its answer'); assert.deepEqual(w.log, ['closed', 'open'], kind);
  }
});

test('something without a name that never ends: the interface is open in between, the time limit counts, and it is said', async t => {
  let dirty = 1; const w = world(t, { host: { quietLimitMs: 900, closeLimitMs: 100, openAgainMs: 300 }, idle: () => new Promise(resolve => setTimeout(resolve, 200)) }), status = w.host.maintenance.status; w.host.maintenance.status = () => ({ ...status(), dirty });
  const begun = Date.now(); await assert.rejects(w.run({}), error => { code('still_busy')(error); assert.deepEqual(error.params.blockers, [{ kind: 'pendingWrites', count: 1 }]); return true; });
  assert.ok(Date.now() - begun < 8000); assert.ok(w.log.length >= 4 && w.log.at(-1) === 'open', w.log.join()); assert.deepEqual(fs.readdirSync(w.out), []);
  // The memory check after a turn asks a model; whenever it begins, it is waited for with the interface open.
  const m = world(t); const run = m.host.where; m.host.where = async () => { m.setBusy({ turns: 1 }); setTimeout(() => { m.setRequests([{ id: 5, kind: 'memory-proposal' }]); m.setBusy({}); }, 300); return run(); };
  let ended = null; setTimeout(() => { ended = m.log.join(); m.setRequests([]); }, 1500); m.host.closeLimitMs = 5000; await m.run({}); assert.equal(ended, '', 'not closed while the check runs'); assert.deepEqual(m.log, ['closed', 'open']);
  // A question of the user is named first.
  const v = world(t, { host: { quietLimitMs: 100, questions: () => 2 } }); v.setBusy({ turns: 1 }); await assert.rejects(v.run({}), error => { assert.deepEqual(error.params.blockers, [{ kind: 'questions', count: 2 }, { kind: 'turns', count: 1 }]); return true; });
});

test('refusals and failures leave no file behind', async t => {
  const w = world(t);
  await assert.rejects(w.run({ directory: path.join(w.base, 'x') }), code('directory_inside_data')); await assert.rejects(w.run({ directory: 'relative' }), code('directory_invalid')); await assert.rejects(w.run({ password: 'short' }), code('password_invalid'));
  w.host.where = async () => ({ start: w.base, active: w.base, works: w.base + '-components', mode: 'encrypted' }); await assert.rejects(w.run({}), code('encrypted_first'));
  const stop = new AbortController(), v = world(t, { ctx: { signal: stop.signal }, phase: name => { if (name === 'settling') stop.abort(); } });
  await assert.rejects(v.run({}), { name: 'AbortError' }); assert.deepEqual(fs.readdirSync(v.out), []); assert.deepEqual(v.log.slice(-1), v.log.length ? ['open'] : []);
});

test('leftovers of a killed backup are removed, those of a living process and foreign files are not', async t => {
  const w = world(t); fs.mkdirSync(w.out); const keep = ['Ruyi-20260101-000000.tar.gz.4.partial', 'Ruyi-20260101-000000.tar.gz', 'mein.partial'];
  for (const name of ['Ruyi-20260101-000000.tar.gz.99999.partial', 'Ruyi-20260101-000001-2.ruyi-backup.99999.partial', ...keep]) fs.writeFileSync(path.join(w.out, name), 'x');
  const result = await w.run({}); assert.deepEqual(fs.readdirSync(w.out).sort(), [...keep, path.basename(result.file)].sort());
});

test('a file that cannot be read stops the backup by name, unless the user chose to go on', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), rel = 'uploads/file_abc123/附件 一.txt', script = `$f=[IO.File]::Open($env:F,'Open','Read','None');[Console]::Out.WriteLine('locked');[Console]::In.ReadLine()|Out-Null`;
  const child = require('node:child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, F: path.join(w.base, rel) }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  t.after(() => child.kill()); await new Promise(resolve => child.stdout.once('data', resolve));
  await assert.rejects(w.run({}), error => { code('unreadable')(error); assert.equal(error.params.files[0].path, 'data/' + rel); return true; }); assert.deepEqual(fs.readdirSync(w.out), []);
  const result = await w.run({ skipUnreadable: true }), got = await contents(result.file); assert.equal(got.end.complete, false); assert.equal(got.end.unreadable[0].path, 'data/' + rel); assert.ok(!got.files.has('data/' + rel));
  child.stdin.end('\n'); await new Promise(resolve => child.once('close', resolve));
});

test('sealed leftovers stop the backup by name, a look-alike of the user does not; an unused key file stays out', async t => {
  const w = world(t); fs.writeFileSync(path.join(w.base, 'work-data-key-v1.json'), '{}'); const got = await contents((await w.run({})).file);
  assert.ok(got.files.has('data/uploads/file_def456/data.json') && !got.files.has('data/work-data-key-v1.json')); assert.ok(got.manifest.omitted.some(row => row.reason === 'old-key'));
  for (const [rel, body] of [['sessions/sess_seed1.scratchpad.json', '{\n  "workData": 2,\n  "version": 2 }'], ['sessions/sess_one.messages.ndjson', '{"role":"user"}\n{"w":2,"e":{}}\n'], ['memory/global/x.md', '{"workData":3,"format":"chunks-v1"}\n{}\n']]) {
    const v = world(t); fs.writeFileSync(path.join(v.base, rel), body); await assert.rejects(v.run({}), error => { code('sealed_leftovers')(error); assert.deepEqual(error.params.files, ['data/' + rel]); return true; }); assert.deepEqual(fs.readdirSync(v.out), []);
    assert.deepEqual((await DataFolders.encryptionSigns(v.base)).leftovers, true, rel);
  }
});

test('the four signs of encrypted data are each seen, and plain data has none', async t => {
  const w = world(t), signs = () => DataFolders.encryptionSigns(w.base), put = (rel, body) => { const file = path.join(w.base, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  assert.deepEqual((await signs()).signs, { manifest: false, config: false, keyFile: false, marker: false }); assert.equal((await signs()).leftovers, false);
  put('config.json', '{"workDataEncryptionV1":true}'); assert.equal((await signs()).written, true); put('config.json', '{}');
  const id = 'd'.repeat(48); put('.work-data/generations/' + id + '/config.json', '{"workDataEncryptionV1":true}'); put('.work-data/active-v1.json', JSON.stringify({ id, mode: 'plain' }));
  let found = await signs(); assert.equal(found.written, false, 'the manifest decides, not the switch'); assert.equal(found.generation, id);
  put('.work-data/active-v1.json', JSON.stringify({ id, mode: 'encrypted' })); assert.equal((await signs()).written, true);
  put('.work-data/active-v1.json', '{broken'); assert.equal((await signs()).pointerDamaged, true); put('.work-data/maintenance-v1.json', '{}'); assert.equal((await signs()).unfinished, true);
});

test('a disk that fills up during the pause ends the job and opens the interface again', async t => {
  const fsp = require('node:fs/promises'), open = fsp.open; t.after(() => { fsp.open = open; }); let full = false;
  // Many changed files, so that the quiet pass has more to hand over than the archive takes at once.
  const w = world(t, { idle: async base => { for (let n = 0; n < 60; n++) { fs.mkdirSync(path.join(base, 'uploads', 'file_n' + n), { recursive: true }); fs.writeFileSync(path.join(base, 'uploads', 'file_n' + n, 'x.bin'), Buffer.alloc(300000, n)); } full = true; } });
  fsp.open = async (file, ...rest) => { const handle = await open(file, ...rest); if (!String(file).endsWith('.partial') || rest[0] !== 'wx') return handle; const write = handle.write.bind(handle); handle.write = (...args) => full ? Promise.reject(Object.assign(Error('full'), { code: 'ENOSPC' })) : write(...args); return handle; };
  await assert.rejects(w.run({}), code('disk_full')); assert.deepEqual(w.log, ['closed', 'open']); assert.deepEqual(fs.readdirSync(w.out), []);
});

// ── found by the independent review of 3.2 ──────────────────────────────────────────────────────────────────────────
test('sealed rows are found in large files and inside packed journals as well', async t => {
  const row = '{"w":2,"e":{"x":"' + 'y'.repeat(4000) + '"}}\n', plain = JSON.stringify({ role: 'user', content: 'p'.repeat(4000) }) + '\n', whole = '{"workData":3,"format":"chunks-v1"}\n' + 'z'.repeat(9 * 1048576);
  const edge = plain.repeat(Math.floor(8 * 1048576 / plain.length)), border = edge + ' '.repeat(8 * 1048576 - 3 - edge.length) + '\n' + row;      // the sign lies across two pieces
  for (const [rel, body] of [['sessions/sess_old.messages.ndjson', row + plain.repeat(2200)], ['sessions/sess_old.messages.ndjson', border + plain.repeat(100)], ['checkpoints/sess_old/index.json', whole], ['agent-runs/sess_old/run_a.events.ndjson.gz', require('node:zlib').gzipSync(plain.repeat(500) + row)]]) {
    const w = world(t); fs.writeFileSync(path.join(w.base, 'work-data-key-v1.json'), '{}'); const file = path.join(w.base, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body);
    await assert.rejects(w.run(), error => { assert.deepEqual(error.params.files, ['data/' + rel]); return code('sealed_leftovers')(error); }); fs.writeFileSync(file, rel.endsWith('.gz') ? require('node:zlib').gzipSync(plain) : plain); assert.equal((await w.run()).unreadable.length, 0);
  }
});

test('a file that another program keeps changing is named and left out, never saved as a mixture', async t => {
  const w = world(t), file = path.join(w.base + '-components', 'voice', 'gross.wav'); fs.writeFileSync(file, Buffer.alloc(20 * 1048576, 7)); let n = 0;
  const timer = setInterval(() => { const fd = fs.openSync(file, 'r+'); fs.writeSync(fd, Buffer.from([++n & 255]), 0, 1, 0); fs.closeSync(fd); }, 2); let result;
  try { result = await w.run({ skipUnreadable: true }); } finally { clearInterval(timer); } const got = await Format.verify(result.file);
  assert.deepEqual(result.unreadable, [{ path: 'components/voice/gross.wav', code: 'CHANGING' }]); assert.ok(!got.index.files.has('components/voice/gross.wav')); assert.equal(got.end.complete, false);
});

test('the log of the running program may grow meanwhile', async t => {
  const w = world(t), log = path.join(w.base, 'logs', 'workbench-2026-12-23.ndjson'); fs.mkdirSync(path.dirname(log), { recursive: true }); fs.writeFileSync(log, ('{"kind":"x","text":"' + 'a'.repeat(1000) + '"}\n').repeat(9000));
  const timer = setInterval(() => fs.appendFileSync(log, '{"kind":"more"}\n'), 1); let result; try { result = await w.run(); } finally { clearInterval(timer); }
  const saved = (await Format.verify(result.file)).index.files.get('data/logs/workbench-2026-12-23.ndjson'), now = fs.readFileSync(log); assert.ok(saved.size >= 9000 * 1020); assert.equal(hash(now.subarray(0, saved.size)), saved.sha256, 'the beginning of the log as it was');
});

test('names that are no valid text are named instead of being forgotten', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), script = "$n=$env:B+'\\uploads\\cut'+[char]0xD83D+'.txt';[IO.File]::WriteAllText($n,'HALF');[void][IO.Directory]::CreateDirectory($env:B+'\\uploads\\dir'+[char]0xD83D)";
  require('node:child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, B: w.base }, windowsHide: true });
  await assert.rejects(w.run(), error => { assert.equal(error.params.count, 2); assert.ok(error.params.files.every(row => row.code === 'NAME')); return code('unreadable')(error); });
  const result = await w.run({ skipUnreadable: true }); assert.equal(result.unreadable.length, 2); assert.ok(result.files > 40);
});

test('composed and decomposed letters are two files; keys that could not be saved are told; a finished backup is not replaced', async t => {
  const w = world(t, { host: { secrets: async () => ({ vault: null, problems: ['vault'] }) } }); for (const [name, body] of [['caf\u00e9.md', 'nfc'], ['cafe\u0301.md', 'nfd']]) fs.writeFileSync(path.join(w.base, 'uploads', name), body);
  const result = await w.run({ password: 'synthetic only 2026' }); assert.deepEqual(result.keysMissing, ['vault']); const got = await contents(result.file, 'synthetic only 2026'); assert.equal(got.files.get('data/uploads/caf\u00e9.md'), hash('nfc')); assert.equal(got.files.get('data/uploads/cafe\u0301.md'), hash('nfd'));
  // Another Ruyi finishes a backup of the same second in the same folder meanwhile.
  let other; const two = world(t, { idle: async () => { if (!other) { other = path.join(two.out, fs.readdirSync(two.out).find(name => name.endsWith('.partial')).replace(/\.\d+\.partial$/, '')); fs.writeFileSync(other, 'the other one'); } } });
  const mine = await two.run(); assert.notEqual(mine.file, other); assert.equal(fs.readFileSync(other, 'utf8'), 'the other one'); assert.equal((await Format.verify(mine.file)).index.files.size, mine.files); assert.equal(fs.readdirSync(two.out).length, 2);
});

test('the start files of the helpers stay out of a backup, also those that 3.1 left behind', () => {
  for (const name of ['workbench.mcp.json', 'workbench.mcp.sess_1.json', 'workbench.memory-mcp.sub_1.json']) assert.equal(DataFolders.omitReason('generated/' + name)?.reason, 'runtime', name);
  assert.equal(DataFolders.omitReason('generated/screenshot-1.png'), null);
});
