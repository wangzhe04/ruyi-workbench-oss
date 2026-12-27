'use strict';
// The converter for encrypted data: every sealed form becomes the plain file again, the source is never written, and
// whatever cannot be opened is named instead of being lost.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib'), cp = require('node:child_process');
const M = require('../lib/sealed-data-maker'), { census } = require('../lib/work-data-seed'), CONVERT = path.join(__dirname, '..', '..', 'ruyi-workbench', 'converter', 'convert.cjs');
const { run, explain } = require(CONVERT), { ASIDE, MARK, REPORT } = require('../../ruyi-workbench/converter/lib/engine.cjs');
const code = suffix => error => { assert.equal(error.code, 'converter.' + suffix, error.stack); assert.ok(!/^没有完成：/.test(explain(error)), 'no plain text for ' + suffix); return true; };

function world(t, options) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 转换-'))), base = path.join(dir, 'data 数据'); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); fs.mkdirSync(base);
  const made = M.sealedFolder(base, options), to = path.join(dir, '新 数据'); let before = JSON.stringify([...census(base)]);
  return { dir, base, to, ...made, convert: (request = {}, extra = {}) => run({ from: base, to, ...request }, { unprotect: M.unprotect, ...extra }), mark: () => { before = JSON.stringify([...census(base)]); }, untouched: () => assert.equal(JSON.stringify([...census(base)]), before, 'the source changed') };
}
function same(w, to = w.to, { except = [] } = {}) {
  for (const [rel, want] of w.plain) { if (except.includes(rel)) continue; const got = fs.readFileSync(path.join(to, ...rel.split('/'))); if (want.gunzip) assert.equal(zlib.gunzipSync(got).toString(), want.gunzip, rel); else assert.ok(got.equals(want), rel); }
}
const extra = (w, to = w.to) => [...census(to).keys()].filter(rel => !w.plain.has(rel) && !['config.json', 'config.json.prev', 'data-origin-v1.json', REPORT].includes(rel));

test('every sealed form becomes the plain file again, with and without generations', async t => {
  for (const generation of [true, false]) {
    const w = world(t, { generation }), report = await w.convert(); same(w); w.untouched(); assert.deepEqual(extra(w).filter(rel => !rel.startsWith(ASIDE)), []);
    for (const name of ['config.json', 'config.json.prev']) assert.equal(JSON.parse(fs.readFileSync(path.join(w.to, name))).workDataEncryptionV1, false); assert.ok(!fs.existsSync(path.join(w.to, 'work-data-key-v1.json')) && !fs.existsSync(path.join(w.to, '.work-data')));
    assert.deepEqual([report.unreadable, report.gaps, report.complete, report.attachments, report.skillVersions], [[], [], true, 1, 2]); assert.deepEqual(report.aside, [{ path: 'uploads/file_2/halb.bin', reason: 'never-finished' }]);
    assert.equal(report.wasEncrypted, true); assert.ok(fs.readFileSync(path.join(w.to, REPORT), 'utf8').includes(fs.realpathSync.native(w.base)));
    assert.ok(!/"workData"\s*:\s*[23]/.test([...census(w.to).keys()].filter(rel => !/^(?:uploads|not-converted)|note\.md|plain\.md/.test(rel)).map(rel => fs.readFileSync(path.join(w.to, rel), 'latin1')).join('')), 'nothing sealed is left');
  }
});

test('a list whose proof hangs on the old key is left behind, readable or not, and is no gap', async t => {
  // checkpoints/<chat>/observation-owners-v1.json: plain data has no key to check it with, so nothing could use it.
  const w = world(t), id = { purpose: 'session', scopeId: 'sess_one', recordId: 'journal-observation-owners-v1' }; for (const [name, body] of [['sess_one', M.chunked('{"schema":1}', id, 64)], ['sess_two', '{"workData":3,"damaged']]) { const file = path.join(w.root, 'checkpoints', name, 'observation-owners-v1.json'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); } w.mark();
  const report = await w.convert(); same(w); w.untouched(); assert.deepEqual([...census(w.to).keys()].filter(rel => rel.includes('observation-owners')), []); assert.deepEqual([report.complete, report.unreadable, report.gaps], [true, [], []]);
});

test('a copy, update or undo of a skill that was interrupted is finished like the program does it, and nothing vanishes without a word', async t => {
  const stamp = '2026-11-02T10-00-00-000Z', number = letter => letter.repeat(64), note = id => M.chunked('{"schema":1,"id":"' + id + '"}', { purpose: 'backup', scopeId: 'skills', recordId: 'skill-import:' + id.toLowerCase() }, 64), old = { 'SKILL.md': 'alt', 'sub/x.md': 'x' };
  const state = (skills, box = {}) => { const w = world(t), put = (rel, body, root = w.root) => { const file = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }; for (const [folder, files] of Object.entries(skills)) for (const [rel, body] of Object.entries(files)) put('skills/' + folder + '/' + rel, body); for (const [id, [letter, files]] of Object.entries(box)) put('.work-data/skill-backups/objects-v1/' + stamp + '/' + id + '/archive', M.skillBox(stamp, id, files, number(letter)), w.base); w.mark(); return w; };
  const done = async w => { const report = await w.convert(); same(w); w.untouched(); const all = [...census(w.to).keys()], read = rel => { try { return fs.readFileSync(path.join(w.to, ...rel.split('/')), 'utf8'); } catch { return null; } };
    // The program looks at these two kinds of folders when it starts and refuses names that are none; a sealed note would stop every backup.
    for (const rel of all) { const hit = /^migrations\/skill-backups\/([0-9TZ-]+)\/([^/]+)\//.exec(rel); if (hit) assert.match(hit[2], /^[A-Za-z0-9_-]{1,64}$/, rel); } for (const rel of all.filter(name => name.endsWith('.ruyi-import.json'))) assert.ok(!read(rel).includes('"workData"'), rel);
    return { report, read, skills: fs.readdirSync(path.join(w.to, 'skills')).filter(name => ['drei', 'vier'].includes(name.toLowerCase()) || name.startsWith('.')).sort(), versions: all.filter(rel => rel.startsWith('migrations/skill-backups/' + stamp)).sort() }; };
  const retired = letter => '.ruyi-retired-' + number(letter), copy = '.ruyi-copy-Drei-' + stamp, noted = (id, files) => ({ ...files, '.ruyi-import.json': note(id) }), saved = id => ['SKILL.md', 'sub/x.md', '.ruyi-import.json'].map(rel => 'migrations/skill-backups/' + stamp + '/' + id + '/' + rel).sort();
  { // Between the two renames: the former one is put aside, the new one has no place yet. The program takes the former one back.
    const w = state({ [retired('a')]: noted('Drei', old), [copy]: noted('Drei', { 'SKILL.md': 'neu' }) }, { Drei: ['a', noted('Drei', old)] }); fs.mkdirSync(path.join(w.root, 'skills', retired('a'), 'leer')); const { report, read, skills, versions } = await done(w);
    assert.deepEqual([skills, read('skills/Drei/SKILL.md'), read('skills/Drei/sub/x.md'), read('skills/Drei/.ruyi-import.json')], [['Drei'], 'alt', 'x', '{"schema":1,"id":"Drei"}']); assert.ok(fs.existsSync(path.join(w.to, 'skills', 'Drei', 'leer'))); assert.deepEqual(versions, saved('Drei')); assert.deepEqual([report.revived, report.complete], [['Drei'], true]);
    assert.ok(report.aside.some(row => row.path === 'skills/' + copy && row.reason === 'never-finished')); assert.match(read(REPORT), /更新到一半时中断了.*Drei/); }
  for (const [name, left] of [['whole', noted('Vier', old)], ['half removed', { 'sub/x.md': 'x' }]]) { // The new one has its place, and the former one is being removed.
    const { report, read, skills, versions } = await done(state({ Vier: noted('Vier', { 'SKILL.md': 'neu' }), [retired('b')]: left }, { Vier: ['b', noted('Vier', old)] })); assert.deepEqual([skills, read('skills/Vier/SKILL.md'), versions, report.revived, report.complete], [['Vier'], 'neu', saved('Vier'), [], true], name); }
  { // The same, and the user removed the new one since: it does not come back in parts.
    const { report, skills, versions } = await done(state({ [retired('b')]: { 'sub/x.md': 'x' } }, { Vier: ['b', noted('Vier', old)] })); assert.deepEqual([skills, versions, report.revived], [[], saved('Vier'), []]); }
  { // Something in it is not what was saved: kept as another version, under a time that the program passes over.
    const { read, versions } = await done(state({ Vier: { 'SKILL.md': 'neu' }, [retired('b')]: { 'SKILL.md': 'von Hand geändert' } }, { Vier: ['b', old] })); assert.equal(read('migrations/skill-backups/' + stamp + '~2/Vier/SKILL.md'), 'von Hand geändert'); assert.equal(versions.length, 3); }
  { // An undo between its two renames: the earlier version is put together and gets its place.
    const undo = '.ruyi-copy-restore-' + 'e'.repeat(48); const { report, read, skills } = await done(state({ [undo]: { 'rebuilt/Drei/SKILL.md': 'alt', 'rebuilt/Drei/.ruyi-import.json': note('Drei'), 'previous/SKILL.md': 'neu' } })); assert.deepEqual([skills, read('skills/Drei/SKILL.md'), read('skills/Drei/.ruyi-import.json'), report.revived], [['Drei'], 'alt', '{"schema":1,"id":"Drei"}', ['Drei']]); }
  { // Nobody knows its name any more: it stays where it is, opened, and the result says so.
    const { report, read } = await done(state({ [retired('c')]: noted('Wer', { 'SKILL.md': 'wer bin ich' }) })); assert.deepEqual([read('skills/' + retired('c') + '/SKILL.md'), report.complete, report.gaps], ['wer bin ich', false, [{ path: 'skills/' + retired('c'), kind: 'skill_half' }]]); }
  { // Two folders for one skill: the first gets the place, the other is an earlier version.
    const w = state({ [retired('a')]: { 'SKILL.md': 'eins' }, [retired('d')]: { 'SKILL.md': 'zwei' } }, { Drei: ['a', { 'SKILL.md': 'eins' }] }), other = path.join(w.base, '.work-data', 'skill-backups', 'plain-v1', 'z', 'Drei'); fs.mkdirSync(other, { recursive: true }); fs.writeFileSync(path.join(other, 'archive'), M.skillBox(stamp, 'Drei', { 'SKILL.md': 'anders' }, number('d'))); w.mark(); const { report, read, versions } = await done(w); assert.deepEqual(report.revived, ['Drei']); assert.equal(read('skills/Drei/SKILL.md'), 'eins'); assert.deepEqual(versions.map(read).sort(), ['anders', 'eins', 'zwei']); }
});

test('the emptied attachment lists that 3.1 left in plain data ask for no key', async t => {
  const w = world(t), plain = path.join(w.dir, 'plain'); fs.mkdirSync(path.join(plain, 'uploads', 'file_a'), { recursive: true }); fs.writeFileSync(path.join(plain, 'config.json'), '{}'); fs.writeFileSync(path.join(plain, 'uploads', 'file_a', 'a.txt'), 'a'); for (const [name, id] of [['attachments', { purpose: 'session', scopeId: 'sessions', recordId: 'attachment-catalog' }], ['tool-images', { purpose: 'cache', scopeId: 'index-cache', recordId: 'tool-image-catalog' }]]) fs.writeFileSync(path.join(plain, 'uploads', '_catalog-' + name + '-v1.json'), M.chunked('{"rows":[]}', id, 64));
  const to = path.join(w.dir, 'ziel'), report = await run({ from: plain, to }); assert.deepEqual([report.complete, report.unreadable, report.gaps], [true, [], []]); assert.deepEqual(fs.readdirSync(path.join(to, 'uploads')), ['file_a']);
  // With a sealed attachment next to them they do name something, and only the key can tell what.
  fs.mkdirSync(path.join(plain, 'uploads', 'a'.repeat(32), 'b'.repeat(32)), { recursive: true }); fs.writeFileSync(path.join(plain, 'uploads', 'a'.repeat(32), 'b'.repeat(32), 'manifest.json'), '{}'); await assert.rejects(run({ from: plain, to: to + '2' }), code('unreadable'));
});

// The program itself opens no sealed file any more, also not with the key beside it: this is the way for such a leftover.
test('one sealed chat and one sealed note that were copied into plain data are opened with the key that still lies there; the plain ones keep their bytes', async t => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-leftover-'))); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const id = 'b'.repeat(48), base = path.join(dir, 'data'), root = path.join(base, '.work-data', 'generations', id), put = (rel, body) => { const file = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  const head = JSON.stringify({ id: 'sess_old', title: 'alt', storageVersion: 2, messageCount: 1, providerHistoryCount: 0 }, null, 2), row = JSON.stringify({ role: 'user', content: 'Worte' }), note = '---\nname: Alt\n---\nText\n', open = JSON.stringify({ id: 'sess_new', title: 'neu', storageVersion: 2, messageCount: 0, providerHistoryCount: 0 }, null, 2);
  put('config.json', '{"workDataEncryptionV1":false}'); put('work-data-key-v1.json', M.keyFile()); put('sessions/sess_new.json', open);
  put('sessions/sess_old.json', M.whole(head, { purpose: 'session', scopeId: 'sessions', recordId: 'sess_old', schema: 2 })); put('sessions/sess_old.messages.ndjson', M.row(row, M.session('sess_old', 'messages', 0))); put('memory/global/alt.md', M.chunked(note, { purpose: 'memory', scopeId: 'global', recordId: 'memory:alt' }));
  fs.writeFileSync(path.join(base, '.work-data', 'active-v1.json'), JSON.stringify({ schema: 1, generation: 2, id, mode: 'plain', activeRoot: 'generations/' + id }) + '\n');
  const to = path.join(dir, 'neu'), report = await run({ from: base, to }, { unprotect: M.unprotect });
  const got = rel => fs.readFileSync(path.join(to, ...rel.split('/')), 'utf8'); assert.deepEqual([report.complete, report.unreadable, report.gaps], [true, [], []]);
  assert.equal(got('sessions/sess_old.json'), head); assert.equal(got('sessions/sess_old.messages.ndjson'), row + '\n'); assert.equal(got('memory/global/alt.md'), note); assert.equal(got('sessions/sess_new.json'), open);
});

test('works next to the data come along, and the place of chats is written down', async t => {
  const w = world(t); fs.mkdirSync(w.base + '-components/voice', { recursive: true }); fs.writeFileSync(w.base + '-components/voice/a.wav', 'laut'); await w.convert();
  assert.equal(fs.readFileSync(w.to + '-components/voice/a.wav', 'utf8'), 'laut'); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.to, 'data-origin-v1.json'))).roots, [w.base, w.root]);
});

test('an old recovery package opens the folder when the key file does not, and can be converted on its own', async t => {
  const w = world(t), file = path.join(w.dir, 'paket.ruyi-backup'); fs.writeFileSync(file, M.packageOf(w.base));
  for (const [body, why] of [['{"schema":1', 'key_file_damaged'], [null, 'key_missing']]) { if (body === null) fs.rmSync(path.join(w.root, 'work-data-key-v1.json')); else fs.writeFileSync(path.join(w.root, 'work-data-key-v1.json'), body); await assert.rejects(w.convert(), code(why)); }
  await assert.rejects(w.convert({}, { unprotect: () => { throw Object.assign(Error('x'), { code: 'converter.key_locked' }); } }), code('key_missing'));
  await assert.rejects(w.convert({ keyPackage: file, password: 'falsch falsch' }), code('password_or_package')); await assert.rejects(w.convert({ keyPackage: file }), code('password_needed'));
  await w.convert({ keyPackage: file, password: M.PASSWORD }); same(w);
  const alone = path.join(w.dir, 'nur paket'); await run({ package: file, to: alone, password: M.PASSWORD }); same(w, alone); assert.deepEqual(fs.readdirSync(w.dir).filter(name => /package|incomplete/.test(name)), []);
  const other = path.join(w.dir, 'fremd'); fs.writeFileSync(other, M.packageOf(w.base, { instanceId: 'd'.repeat(32) })); await assert.rejects(run({ from: w.base, to: path.join(w.dir, 'x'), keyPackage: other, password: M.PASSWORD }), code('package_other_folder'));
  fs.writeFileSync(other, '{"kind":"ruyi-data-backup"}'); await assert.rejects(run({ package: other, to: path.join(w.dir, 'x'), password: 'y' }), code('package_unknown'));
});

test('a record that does not open stops the job by name; going on keeps the original apart', async t => {
  const w = world(t), rel = 'sessions/sess_one.json', file = path.join(w.root, ...rel.split('/')), body = fs.readFileSync(file, 'utf8'), ciphertext = JSON.parse(body).envelope.ciphertext, damaged = body.replace(ciphertext, (ciphertext[0] === 'A' ? 'B' : 'A') + ciphertext.slice(1)); fs.writeFileSync(file, damaged);
  await assert.rejects(w.convert(), error => { code('unreadable')(error); assert.deepEqual(error.params.files, [{ path: rel, reason: 'record_not_opened' }]); return true; }); assert.deepEqual(fs.readdirSync(w.dir), ['data 数据']);
  const report = await w.convert({ acceptUnreadable: true }); assert.equal(report.unreadable.length, 1); assert.equal(fs.readFileSync(path.join(w.to, ASIDE, ...rel.split('/')), 'utf8'), damaged); assert.ok(!fs.existsSync(path.join(w.to, ...rel.split('/')))); same(w, w.to, { except: [rel] });
});

test('damage of every kind is seen: a cut file, a lost piece, exchanged rows, a missing attachment part', async t => {
  const cases = {
    'sessions/index.json': body => body.slice(0, body.length - 40), 'checkpoints/sess_one/index.json': body => body.split('\n').filter((line, n) => n !== 3).join('\n'), 'agent-runs/sess_one/run_one.events.ndjson': body => body.replace(/"b":\[/, '"b":[{"i":0},'),
    'playbooks/Mein 剧本.json': body => { const lines = body.split('\n'); return lines[0] + '\n'; },
  };
  const w = world(t); for (const [rel, edit] of Object.entries(cases)) { const file = path.join(w.root, ...rel.split('/')); fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8'))); }
  const upload = fs.readdirSync(path.join(w.root, 'uploads')).filter(name => /^[a-f0-9]{32}$/.test(name)).map(name => path.join(w.root, 'uploads', name)).find(dir => fs.existsSync(path.join(dir, fs.readdirSync(dir)[0], 'manifest.json'))); fs.rmSync(path.join(upload, fs.readdirSync(upload)[0], 'part-000001.json'));
  const report = await w.convert({ acceptUnreadable: true }), named = new Set(report.unreadable.map(row => row.path)); for (const rel of Object.keys(cases)) assert.ok(named.has(rel), rel); assert.ok(named.has('uploads/file_1/报告 一.bin'), 'by its real name, once'); assert.equal(named.size, 5); assert.ok([...census(w.to).keys()].some(rel => /^not-converted\/uploads\/.*\/manifest\.json$/.test(rel)), 'its sealed parts are kept'); same(w, w.to, { except: [...Object.keys(cases), 'uploads/file_1/报告 一.bin'] });
  assert.ok(!fs.existsSync(path.join(w.to, 'uploads', 'file_1', '报告 一.bin')), 'no half attachment under its real name');
  // Rows in another order open, because each is whole; the report says that their place is wrong.
  const v = world(t), file = path.join(v.root, 'sessions', 'sess_one.messages.ndjson'), rows = fs.readFileSync(file, 'utf8').split('\n'); fs.writeFileSync(file, [rows[1], rows[0], ...rows.slice(2)].join('\n')); const swapped = await v.convert(); assert.deepEqual([swapped.gaps, swapped.complete], [[{ path: 'sessions/sess_one.messages.ndjson', kind: 'rows' }], false]);
});

test('normal remains of a crash do not stop anything', async t => {
  const w = world(t), messages = path.join(w.root, 'sessions', 'sess_one.messages.ndjson'), sealed = fs.readFileSync(messages, 'utf8').split('\n')[0]; fs.appendFileSync(messages, sealed.slice(0, 200));
  w.write('sessions/sess_two.json.corrupt-1', M.whole('x', { purpose: 'session', scopeId: 'sessions', recordId: 'sess_two' })); w.write('memory/_usage-v1.json.77.0123abcd.tmp', 'halb');
  const report = await w.convert(); same(w); assert.deepEqual([report.unreadable, report.gaps, report.complete], [[], [{ path: 'sessions/sess_one.messages.ndjson', kind: 'cut-row' }], false], 'a cut row is named, whoever cut it'); assert.equal(fs.readFileSync(path.join(w.to, 'sessions', 'sess_two.json.corrupt-1'), 'utf8'), 'x', 'a sealed copy is opened, too'); assert.ok(fs.existsSync(path.join(w.to, ASIDE, 'memory', '_usage-v1.json.77.0123abcd.tmp')));
  // One that does not open is kept and named, because nobody could open it later.
  const v = world(t); v.write('sessions/sess_two.json.corrupt-1', M.whole('x', { purpose: 'session', scopeId: 'sessions', recordId: 'sess_two' }).slice(0, -30)); const other = await v.convert(); assert.deepEqual(other.gaps, [{ path: 'sessions/sess_two.json.corrupt-1', kind: 'remains' }]); assert.ok(fs.existsSync(path.join(v.to, ASIDE, 'sessions', 'sess_two.json.corrupt-1')));
});

test('an unfinished maintenance job does not matter: the manifest decides, and the report names the job', async t => {
  for (const phase of ['prepared', 'candidate', 'key-ready', 'published', 'complete', 'retiring']) {
    const w = world(t); w.write('.work-data/maintenance-v1.json', JSON.stringify({ schema: 1, operation: 'disable', phase }), w.base); w.write('.work-data/generations/' + 'b2'.repeat(24) + '/config.json', '{"half":"made"}', w.base);
    const report = await w.convert(); same(w); assert.deepEqual(report.unfinished, { operation: 'disable', phase }); assert.ok(fs.readFileSync(path.join(w.to, REPORT), 'utf8').includes('没做完的维护作业')); assert.equal(JSON.parse(fs.readFileSync(path.join(w.to, 'config.json'))).half, undefined);
  }
  const w = world(t); w.write('.work-data/active-v1.json', '{"id":', w.base); await assert.rejects(w.convert(), code('manifest_damaged'));
});

test('skill versions in several places come once each, different ones side by side', async t => {
  const w = world(t), stamp = '2026-11-01T10-00-00-000Z'; w.write(`.work-data/skill-backups/plain-v1/x/y/archive`, M.skillBox(stamp, 'One', { 'SKILL.md': 'alt', 'sub/x.md': 'y' }), w.base); w.write(`.work-data/skill-backups/representations-v1/${'c'.repeat(48)}/z/capsule/archive`, M.skillBox(stamp, 'one', { 'SKILL.md': 'anders' }), w.base);
  const report = await w.convert(); same(w); assert.equal(report.skillVersions, 3); assert.equal(fs.readFileSync(path.join(w.to, 'migrations', 'skill-backups', stamp + '~2', 'one', 'SKILL.md'), 'utf8'), 'anders');
  // Converting or moving once more keeps both.
  const again = path.join(w.dir, 'noch einmal'), second = await run({ from: w.to, to: again }); assert.equal(second.skillVersions, 3); assert.equal(fs.readFileSync(path.join(again, 'migrations', 'skill-backups', stamp + '~2', 'one', 'SKILL.md'), 'utf8'), 'anders');
});

test('nothing is overwritten, nothing is written into the source, and a full or changed disk is noticed', async t => {
  const w = world(t); fs.mkdirSync(w.to); fs.writeFileSync(path.join(w.to, 'mine'), 'x'); await assert.rejects(w.convert(), code('target_not_empty')); await assert.rejects(w.convert({ to: path.join(w.base, 'inside') }), code('target_in_source')); fs.rmSync(w.to, { recursive: true });
  await assert.rejects(w.convert({}, { onProgress: row => { if (row.phase === 'checking') fs.writeFileSync(path.join(w.root, 'usage', '2026-12.jsonl'), 'changed meanwhile'); } }), code('source_changed'));
  await assert.rejects(w.convert({}, { onProgress: row => { if (row.phase === 'checking' && !row.files) fs.writeFileSync(path.join(w.to + '.incomplete', 'skills', 'one', 'SKILL.md'), 'other'); } }), code('written_differs')); assert.deepEqual(fs.readdirSync(w.dir), ['data 数据']);
});

test('a list of chats that the program makes anew meanwhile is left out; a chat that changes stops the job', async t => {
  // The program makes sessions/index.json from the chats whenever it is missing or does not fit.
  const w = world(t), at = name => path.join(w.root, 'sessions', name); let once = true; const during = name => ({ onProgress: row => { if (row.phase === 'checking' && once) { once = false; fs.writeFileSync(at(name), '[{"id":"another"}]'); } } });
  const report = await w.convert({}, during('index.json')); assert.equal(report.complete, true); assert.ok(!fs.existsSync(path.join(w.to, 'sessions', 'index.json'))); same(w, w.to, { except: ['sessions/index.json'] });
  once = true; const v = world(t); await assert.rejects(run({ from: v.base, to: v.to }, { unprotect: M.unprotect, onProgress: row => { if (row.phase === 'checking' && once) { once = false; fs.writeFileSync(path.join(v.root, 'sessions', 'sess_one.json'), '{}'); } } }), code('source_changed'));
});

test('killed or cancelled at any time, the source is whole, nothing has the final name, and the next run works', async t => {
  const w = world(t, { big: 60 * 1024 * 1024 }), lock = path.join(w.root, 'work-data-key-v1.json'); fs.rmSync(lock); w.mark(); const file = path.join(w.dir, 'p'); fs.writeFileSync(file, M.packageOf(w.base)); let killed = 0;
  for (const wait of [0, 60, 150, 300, 500]) {
    const child = cp.spawn(process.execPath, [CONVERT, '--job'], { stdio: ['pipe', 'pipe', 'inherit'] }), closed = new Promise(resolve => child.once('close', resolve)), first = Promise.race([closed, new Promise(resolve => child.stdout.once('data', resolve))]); child.stdin.on('error', () => {});
    child.stdin.write(JSON.stringify({ from: w.base, to: w.to, keyPackage: file, password: M.PASSWORD }) + '\n'); await first; await new Promise(resolve => setTimeout(resolve, wait)); if (child.exitCode === null) killed++; child.kill('SIGKILL'); await closed; if (fs.existsSync(w.to)) { same(w); fs.rmSync(w.to, { recursive: true }); }
  }
  assert.ok(killed > 1, 'the process was still at work'); w.untouched(); const child = cp.spawn(process.execPath, [CONVERT, '--job'], { stdio: ['pipe', 'pipe', 'inherit'] }); let out = ''; child.stdout.on('data', part => { out += part; if (out.includes('converting')) child.stdin.end(); });
  child.stdin.write(JSON.stringify({ from: w.base, to: w.to, keyPackage: file, password: M.PASSWORD }) + '\n'); await new Promise(resolve => child.once('close', resolve)); const left = fs.existsSync(w.to + '.incomplete') ? fs.readdirSync(w.to + '.incomplete') : []; assert.ok(!left.length || left.includes(MARK), 'an unfinished folder keeps its mark to the end: ' + left);
  fs.rmSync(w.to + '.incomplete', { recursive: true, force: true }); fs.mkdirSync(w.to + '.incomplete'); fs.writeFileSync(path.join(w.to + '.incomplete', MARK), ''); // killed while the mark was written
  fs.rmSync(w.to, { recursive: true, force: true }); await w.convert({ keyPackage: file, password: M.PASSWORD }); same(w); w.untouched(); assert.deepEqual(fs.readdirSync(w.dir).filter(name => name.includes('incomplete')), []); assert.ok(!fs.existsSync(path.join(w.to, MARK)));
  fs.mkdirSync(w.to + ' 2.incomplete'); fs.writeFileSync(path.join(w.to + ' 2.incomplete', 'foreign'), 'x'); await assert.rejects(run({ from: w.base, to: w.to + ' 2', keyPackage: file, password: M.PASSWORD }), code('target_not_empty')); assert.ok(fs.existsSync(path.join(w.to + ' 2.incomplete', 'foreign')));
});

test('while Ruyi uses the folder the converter refuses, and Ruyi cannot start while it converts', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), { lock } = require('../../ruyi-workbench/converter/lib/disk.cjs'), release = await lock(w.base); await assert.rejects(w.convert(), code('folder_in_use')); await w.convert({ lockHeld: true }); await release();
  // The same name that app/src/01g uses, or the two would not see each other.
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src', '01g-server-ownership.js'), 'utf8'), own = new Function('require', source + '\nreturn ServerOwnership;')(require), held = await own.acquire([w.base]); fs.rmSync(w.to, { recursive: true }); await assert.rejects(w.convert(), code('folder_in_use')); await held.release(); await w.convert();
});

// ── the way for someone whose Ruyi does not start any more ──────────────────────────────────────────────────────────
const CMD = path.join(__dirname, '..', '..', 'ruyi-workbench', 'Convert-Encrypted-Data.cmd');
// Runs the .cmd as Windows does, in a home folder of its own. answers: [what it asks, what the user types].
function launch(w, args, answers = []) {
  const home = path.join(w.dir, 'Benutzer 用户'); fs.mkdirSync(home, { recursive: true }); const env = { ...process.env, USERPROFILE: home, HOME: home }; for (const name of Object.keys(env)) if (/^(?:RUYI_HOME|WIN_CLAUDE_WORKBENCH_HOME)$/i.test(name)) delete env[name];
  const child = cp.spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', '"' + [CMD, ...args].map(part => `"${part}"`).join(' ') + '"'], { env, windowsHide: true, windowsVerbatimArguments: true, stdio: ['pipe', 'pipe', 'pipe'] }); let out = '', at = 0; const left = [...answers];
  const seen = part => { out += part; while (left.length) { const hit = out.indexOf(left[0][0], at); if (hit < 0) break; at = hit + left[0][0].length; child.stdin.write(left.shift()[1] + '\r\n'); if (!left.length) child.stdin.end(); } }; if (!left.length) child.stdin.end(); child.stdout.setEncoding('utf8').on('data', seen); child.stderr.setEncoding('utf8').on('data', seen);
  const timer = setTimeout(() => child.stdin.end(), 100000); return new Promise(resolve => child.once('close', exit => { clearTimeout(timer); resolve({ exit, out, home, unasked: left.map(row => row[0]) }); }));
}
// Where the next start of Ruyi looks for its data, asked from the program's own first module.
function nextStart(home) {
  const boot = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'src', '00-boot.js'), env = { ...process.env, USERPROFILE: home, HOME: home }; for (const name of Object.keys(env)) if (/^(?:RUYI_HOME|WIN_CLAUDE_WORKBENCH_HOME)$/i.test(name)) delete env[name];
  const done = cp.spawnSync(process.execPath, ['-e', `const fs=require('fs');new Function('require','process','__dirname','module','exports',fs.readFileSync(${JSON.stringify(boot)},'utf8').replace(/^#!.*/,'')+';console.log(JSON.stringify(resolveDataRootUncached()))')(require,process,${JSON.stringify(path.dirname(path.dirname(boot)))},{exports:{}},{})`], { env, encoding: 'utf8', windowsHide: true }); assert.equal(done.status, 0, done.stderr); return JSON.parse(done.stdout.trim().split('\n').at(-1));
}

test('after a double click an old recovery package can be named instead of a folder', async t => {
  // The page sends everybody who has only such a package to this program.
  const w = world(t), file = path.join(w.dir, 'alt es paket.ruyi-backup'), to = path.join(w.dir, 'aus dem paket'), home = path.join(w.dir, 'heim'); fs.mkdirSync(home); fs.writeFileSync(file, M.packageOf(w.base));
  const child = cp.spawn(process.execPath, [CONVERT], { env: { ...process.env, USERPROFILE: home, HOME: home, RUYI_HOME: '', WIN_CLAUDE_WORKBENCH_HOME: '' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }), closed = new Promise(resolve => child.once('close', resolve)); let out = '', asked = 0; const answers = [[/数据文件夹，或者旧的恢复包文件/, '"' + file + '"'], [/转换到哪个新文件夹/, to], [/恢复包口令/, M.PASSWORD], [/下次打开如意时就用新的数据/, 'n']];
  child.stdout.setEncoding('utf8'); child.stdout.on('data', part => { out += part; while (asked < answers.length && answers[asked][0].test(out)) child.stdin.write(answers[asked++][1] + '\n'); });
  assert.equal(await closed, 0, out); assert.equal(asked, 4); same(w, to); assert.ok(!fs.existsSync(path.join(home, '.ruyi')), 'not switched');
});

test('the .cmd converts with options only, and the next start uses the new folder', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), file = path.join(w.dir, 'paket 1.ruyi-backup'), secret = path.join(w.dir, 'pw.txt'); fs.writeFileSync(file, M.packageOf(w.base)); fs.writeFileSync(secret, M.PASSWORD + '\r\n'); fs.writeFileSync(path.join(w.root, 'work-data-key-v1.json'), '{"schema":1'); w.mark();
  const broken = await launch(w, ['--yes', '--from', w.base, '--to', w.to]); assert.equal(broken.exit, 1, broken.out); assert.match(broken.out, /密钥文件损坏。请提供/); assert.ok(!fs.existsSync(w.to));
  const done = await launch(w, ['--yes', '--from', w.base, '--to', w.to, '--key-package', file, '--password-file', secret, '--switch']); assert.equal(done.exit, 0, done.out); assert.match(done.out, /转换完成，已逐个核对/); same(w); w.untouched(); assert.equal(nextStart(done.home), w.to);
});

test('the .cmd asks for everything it needs, step by step', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), file = path.join(w.dir, 'paket 1.ruyi-backup'); fs.writeFileSync(file, M.packageOf(w.base)); fs.writeFileSync(path.join(w.root, 'work-data-key-v1.json'), '{"schema":1'); w.mark();
  const done = await launch(w, [], [['数据文件夹，或者旧的恢复包文件（', w.base], ['转换到哪个新文件夹', w.to], ['完整恢复包文件（', `"${file}"`], ['恢复包口令（', 'falsch falsch'], ['恢复包口令（', M.PASSWORD], ['下次打开如意时就用新的数据', '']]);
  assert.equal(done.exit, 0, done.out); assert.deepEqual(done.unasked, []); assert.ok(!done.out.includes(M.PASSWORD)); same(w); w.untouched(); assert.equal(nextStart(done.home), w.to);
});

// ── found by the independent review of 3.2 ──────────────────────────────────────────────────────────────────────────
test('links keep working in the new folder, and one into the data points to its new place', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'andere platte'), put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  put(path.join(far, 'skill', 'SKILL.md'), 'mein skill'); put(path.join(far, 'werke', 'voice', 'lied.wav'), 'lied'); put(path.join(far, 'mehr', 'x'), 'x'); fs.symlinkSync(path.join(far, 'skill'), path.join(w.root, 'skills', 'mine'), 'junction'); fs.symlinkSync(path.join(w.root, 'usage'), path.join(w.root, 'skills', 'innen'), 'junction');
  fs.symlinkSync(path.join(far, 'werke'), w.base + '-components', 'junction'); fs.symlinkSync(path.join(far, 'mehr'), path.join(far, 'werke', 'mehr'), 'junction');
  const report = await w.convert(); assert.equal(fs.readFileSync(path.join(w.to, 'skills', 'mine', 'SKILL.md'), 'utf8'), 'mein skill'); assert.equal(fs.readlinkSync(path.join(w.to, 'skills', 'innen')).replace(/\\$/, ''), path.join(w.to, 'usage'));
  assert.equal(fs.readFileSync(path.join(w.to + '-components', 'voice', 'lied.wav'), 'utf8'), 'lied', 'works behind a link are copied'); assert.ok(!fs.lstatSync(w.to + '-components').isSymbolicLink()); assert.equal(fs.readFileSync(path.join(w.to + '-components', 'mehr', 'x'), 'utf8'), 'x');
  assert.deepEqual(report.links.map(row => [row.path, row.kept]).sort(), [['components/mehr', true], ['skills/innen', true], ['skills/mine', true]]); assert.match(fs.readFileSync(path.join(w.to, REPORT), 'utf8'), /skills\/mine →/); same(w); assert.equal(report.complete, true, 'nothing is missing');
});

test('keys locked to another Windows account are locked again with the package, or set aside and named', async t => {
  const vaultKey = require('node:crypto').randomBytes(32), id = 'ab'.repeat(16), binding = { connectionId: 'c', platform: 'qq', appId: 'a', tenantId: 't', botUserId: '' }, domains = [];
  // "gone:" stands for a protection of another account. The data's own key opens.
  const unprotect = async (bytes, domain) => { if (bytes.subarray(0, 5).toString() === 'gone:') throw Object.assign(Error('no'), { code: 'converter.key_locked' }); domains.push(domain.toString()); return M.unprotect(bytes); }, protect = async (bytes, domain) => { domains.push(domain.toString()); return Buffer.concat([Buffer.from('locked:'), bytes]); }, gone = Buffer.from('gone:x').toString('base64');
  const make = () => { const w = world(t); fs.writeFileSync(path.join(w.root, 'credential-vault-v1.json'), JSON.stringify({ schema: 1, instanceId: id, protectedKey: gone, records: [{ r: 1 }] })); fs.writeFileSync(path.join(w.root, 'external-bot-credentials.json'), JSON.stringify({ schema: 1, records: [{ binding, revision: 'r', cipher: gone, present: ['botSecret'] }] })); fs.mkdirSync(path.join(w.root, 'privacy-scopes')); fs.writeFileSync(path.join(w.root, 'privacy-scopes', 'a.json'), '{}'); const config = JSON.parse(fs.readFileSync(path.join(w.root, 'config.json'))); fs.writeFileSync(path.join(w.root, 'config.json'), JSON.stringify({ ...config, credentialRefsV1: { slots: [1] } })); w.mark(); return w; };
  const w = make(), report = await w.convert({}, { unprotect, protect }); assert.deepEqual([report.locked, report.relocked], [['vault'], []]); const names = [...census(w.to).keys()].filter(rel => rel.startsWith('locked-from-backup/')).sort(); assert.deepEqual(names, ['config.json.prev', 'credential-vault-v1.json', 'privacy-scopes/a.json'].map(rel => 'locked-from-backup/' + rel));
  assert.ok(!fs.existsSync(path.join(w.to, 'credential-vault-v1.json'))); assert.equal(JSON.parse(fs.readFileSync(path.join(w.to, 'config.json'))).credentialRefsV1, undefined); assert.match(fs.readFileSync(path.join(w.to, REPORT), 'utf8'), /保存的模型密钥锁在原来的 Windows 账户/); w.untouched();
  // Nothing reads the keys of the former bots: the file stays where the start looks for it (13 formerBots), byte for byte.
  assert.deepEqual(fs.readFileSync(path.join(w.to, 'external-bot-credentials.json')), fs.readFileSync(path.join(w.root, 'external-bot-credentials.json')));
  // The package brings both keys.
  const v = make(), file = path.join(v.dir, 'p'); fs.writeFileSync(file, M.packageOf(v.base, { keys: [{ purpose: 'credential', instanceId: id, master: vaultKey }], extras: [{ type: 'external-bot-credentials', sourcePath: 'external-bot-credentials.json', data: Buffer.from(JSON.stringify({ schema: 1, records: [{ binding, revision: 'r', present: ['botSecret'], values: { botSecret: 'geheim' } }] })) }] }));
  const back = await v.convert({ keyPackage: file, password: M.PASSWORD }, { unprotect, protect }); assert.deepEqual([back.locked, back.relocked], [[], ['vault', 'bots']]); const vault = JSON.parse(fs.readFileSync(path.join(v.to, 'credential-vault-v1.json'))), bots = JSON.parse(fs.readFileSync(path.join(v.to, 'external-bot-credentials.json')));
  assert.ok(Buffer.from(vault.protectedKey, 'base64').subarray(7).equals(vaultKey)); assert.deepEqual(vault.records, [{ r: 1 }]); assert.equal(Buffer.from(bots.records[0].cipher, 'base64').subarray(7).toString(), '{"botSecret":"geheim"}'); assert.ok(JSON.parse(fs.readFileSync(path.join(v.to, 'config.json'))).credentialRefsV1); assert.ok(domains.includes('ruyi.credential-vault.v1:' + id) && domains.includes('ruyi.external-bot-credentials.v1:' + JSON.stringify(binding)));
  same(v, v.to, { except: ['config.json'] });
});

test('Windows itself locks a key again and opens it', { skip: process.platform !== 'win32' }, async () => {
  const D = require('../../ruyi-workbench/converter/lib/disk.cjs'), key = require('node:crypto').randomBytes(32), domain = Buffer.from('synthetic'), locked = await D.protect(key, domain); assert.ok(!locked.equals(key)); assert.ok((await D.unprotect(locked, domain)).equals(key)); await assert.rejects(D.unprotect(locked, Buffer.from('anders')), code('key_locked'));
});

test('a damaged attachment catalog makes its attachments a loss that is named, not a harmless rest', async t => {
  const w = world(t), catalog = path.join(w.root, 'uploads', '_catalog-attachments-v1.json'), text = fs.readFileSync(catalog, 'utf8');
  for (const broken of [() => fs.writeFileSync(catalog, text.slice(0, -30)), () => fs.rmSync(catalog)]) {
    broken(); await assert.rejects(w.convert(), code('unreadable')); const report = await w.convert({ acceptUnreadable: true }); assert.equal(report.unreadable.filter(row => row.reason === 'catalog_lost').length, 1); assert.equal(report.aside.filter(row => row.reason === 'never-finished').length, 1); assert.equal(report.complete, false);
    assert.ok([...census(w.to).keys()].some(rel => /^not-converted\/uploads\/.*manifest\.json$/.test(rel))); fs.rmSync(w.to, { recursive: true });
  }
});

test('a whole last row without line end, a sealed copy under another name and an impossible name are kept and named', async t => {
  const w = world(t), rows = path.join(w.root, 'sessions', 'sess_one.messages.ndjson'); fs.appendFileSync(rows, M.row('{"role":"user","content":"ALLERLETZTE"}', M.session('sess_one', 'messages', 3)).trimEnd());
  w.write('sessions/sess_one.json.bak', M.whole('{"kopie":true}', { purpose: 'session', scopeId: 'sessions', recordId: 'sess_one', schema: 2 }));
  const report = await w.convert(); assert.equal(fs.readFileSync(path.join(w.to, ASIDE, 'sessions', 'sess_one.messages.ndjson.last-row'), 'utf8'), '{"role":"user","content":"ALLERLETZTE"}'); assert.ok(report.aside.some(row => row.reason === 'last-row')); same(w);
  assert.equal(fs.readFileSync(path.join(w.to, 'sessions', 'sess_one.json.bak'), 'utf8'), '{"kopie":true}'); assert.deepEqual(report.renamed, ['sessions/sess_one.json.bak']);
  if (process.platform !== 'win32') return; cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[IO.File]::WriteAllText($env:B+'\\usage\\cut'+[char]0xD83D+'.txt','HALF')"], { env: { ...process.env, B: w.root }, windowsHide: true }); fs.rmSync(w.to, { recursive: true });
  await assert.rejects(w.convert(), error => { assert.equal(error.params.files[0].reason, 'name_invalid'); return code('unreadable')(error); }); assert.equal((await w.convert({ acceptUnreadable: true })).unreadable.length, 1); same(w);
});

test('a link that needs something of the former folder brings it along; a link through the data itself does not lead back', { skip: process.platform !== 'win32' }, async t => {
  // The data is in a generation; receipts and work trees lie in the start folder, which can be removed later.
  const w = world(t), put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }, link = (from, to) => { fs.mkdirSync(path.dirname(from), { recursive: true }); fs.symlinkSync(to, from, 'junction'); }, far = path.join(w.dir, 'platte F');
  put(path.join(w.base, 'nur hier', 'a.txt'), 'only in the start folder'); put(path.join(w.base, 'agent-worktrees', 'w', 'alt.txt'), 'old tree'); put(path.join(far, 'trees', 'w', 'neu.txt'), 'new tree'); put(path.join(far, 'gross', 'pack', 'p.txt'), 'pack');
  link(path.join(w.root, 'skills', 'start'), path.join(w.base, 'nur hier')); link(path.join(w.base, 'nur hier', 'kreis'), w.base); link(path.join(w.root, 'agent-worktrees'), path.join(far, 'trees')); link(path.join(w.root, 'generated', 'gross'), path.join(far, 'gross')); link(path.join(w.root, 'skills', 'pack'), path.join(w.root, 'generated', 'gross', 'pack')); link(path.join(w.root, 'skills', 'schleife'), path.join(w.root, 'skills'));
  const report = await w.convert(), read = rel => fs.readFileSync(path.join(w.to, ...rel.split('/')), 'utf8'); fs.rmSync(w.base, { recursive: true });
  assert.equal(read('skills/start/a.txt'), 'only in the start folder'); assert.equal(read('agent-worktrees/w/neu.txt'), 'new tree'); assert.equal(read('agent-worktrees/w/alt.txt'), 'old tree'); assert.equal(read('skills/pack/p.txt'), 'pack', 'still there without the former folder');
  assert.deepEqual(report.links.map(row => [row.path, row.kept, !!row.copied]).sort(), [['agent-worktrees', true, true], ['generated/gross', true, false], ['skills/pack', true, false], ['skills/schleife', true, false], ['skills/start', true, true], ['skills/start/kreis', true, false]]); assert.equal(report.complete, true);
});

test('sealed rows under another name are opened, a second key folder gets a free name, our own mark is no work', async t => {
  const w = world(t), gone = Buffer.from('gone:x').toString('base64'); w.write('sessions/sess_one.messages.ndjson.bak', M.row('{"n":0}', M.session('sess_one', 'messages', 0)) + '{"n":1}\n'); w.write('credential-vault-v1.json', JSON.stringify({ schema: 1, instanceId: 'ab'.repeat(16), protectedKey: gone, records: [] })); w.write('locked-from-backup/credential-vault-v1.json', 'first');
  fs.mkdirSync(w.base + '-components'); fs.writeFileSync(path.join(w.base + '-components', MARK), '{}'); fs.writeFileSync(path.join(w.base + '-components', 'a.wav'), 'a');
  const report = await w.convert({}, { unprotect: async (bytes, domain) => { if (bytes.toString() === 'gone:x') throw Object.assign(Error('no'), { code: 'converter.key_locked' }); return M.unprotect(bytes, domain); } }); assert.equal(fs.readFileSync(path.join(w.to, 'sessions', 'sess_one.messages.ndjson.bak'), 'utf8'), '{"n":0}\n{"n":1}\n'); assert.deepEqual(report.renamed, ['sessions/sess_one.messages.ndjson.bak']);
  assert.equal(report.lockedIn, 'locked-from-backup-2'); assert.equal(fs.readFileSync(path.join(w.to, 'locked-from-backup', 'credential-vault-v1.json'), 'utf8'), 'first'); assert.ok(fs.existsSync(path.join(w.to, 'locked-from-backup-2', 'credential-vault-v1.json'))); assert.deepEqual(fs.readdirSync(w.to + '-components'), ['a.wav']);
});

test('sealed records behind a link are opened; links and odd names in the work trees of the start folder are not forgotten', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'andere platte'); fs.mkdirSync(far); for (const name of ['uploads', 'memory']) { fs.renameSync(path.join(w.root, name), path.join(far, name)); fs.symlinkSync(path.join(far, name), path.join(w.root, name), 'junction'); }
  const tree = path.join(w.base, 'agent-worktrees', 'wt1'); fs.mkdirSync(tree, { recursive: true }); fs.writeFileSync(path.join(tree, 'file.txt'), 'x'); fs.mkdirSync(path.join(w.dir, 'lib')); fs.writeFileSync(path.join(w.dir, 'lib', 'l.txt'), 'lib'); fs.symlinkSync(path.join(w.dir, 'lib'), path.join(tree, 'lib'), 'junction');
  const report = await w.convert(); same(w); assert.equal(report.attachments, 1); assert.ok(!fs.lstatSync(path.join(w.to, 'uploads')).isSymbolicLink()); assert.equal(fs.readFileSync(path.join(w.to, 'agent-worktrees', 'wt1', 'lib', 'l.txt'), 'utf8'), 'lib'); assert.deepEqual(report.links.map(row => [row.path, !!row.copied]).sort(), [['agent-worktrees/wt1/lib', false], ['memory', true], ['uploads', true]]);
  cp.execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[IO.File]::WriteAllText($env:B+'\\cut'+[char]0xD83D+'.txt','HALF')"], { env: { ...process.env, B: tree }, windowsHide: true }); fs.rmSync(w.to, { recursive: true }); await assert.rejects(w.convert(), code('unreadable'));
});

// ── found by the second reviewers of 3.2: never "complete" when something was not read ──────────────────────────────
test('a link whose disk is away stops the job where sealed records can be, and is named everywhere else', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'platte F'), away = far + ' weg'; fs.mkdirSync(far); for (const name of ['uploads', 'memory', 'skills']) { fs.renameSync(path.join(w.root, name), path.join(far, name)); fs.symlinkSync(path.join(far, name), path.join(w.root, name), 'junction'); } fs.mkdirSync(path.join(far, 'x')); fs.symlinkSync(path.join(far, 'x'), path.join(w.root, 'generated'), 'junction');
  fs.renameSync(far, away); await assert.rejects(w.convert(), error => { assert.deepEqual(error.params.files.map(row => [row.path, row.reason]).sort(), [['memory', 'link_away'], ['skills', 'link_away'], ['uploads', 'link_away']]); assert.match(explain(error), /memory（链接指向的文件夹现在打不开/); return code('unreadable')(error); });
  const report = await w.convert({ acceptUnreadable: true }); assert.equal(report.complete, false); assert.equal(report.unreadable.length, 3); assert.deepEqual(report.gaps, [{ path: 'generated', kind: 'link_away' }]); assert.match(fs.readFileSync(path.join(w.to, REPORT), 'utf8'), /请留着原来的文件夹/);
  fs.renameSync(away, far); fs.rmSync(w.to, { recursive: true }); assert.equal((await w.convert()).complete, true); same(w);
});

test('works, receipts and skill versions behind a link are read, or named when they are away', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'platte F'), move = (from, name) => { fs.renameSync(from, path.join(far, name)); fs.symlinkSync(path.join(far, name), from, 'junction'); }; fs.mkdirSync(far); fs.mkdirSync(w.base + '-components'); fs.writeFileSync(path.join(w.base + '-components', 'a.wav'), 'a');
  move(w.base + '-components', 'werke'); move(path.join(w.base, 'hyperlink'), 'belege'); move(path.join(w.base, '.work-data', 'skill-backups'), 'alt1'); move(path.join(w.base, 'migrations', 'skill-backups'), 'alt2');
  const report = await w.convert(); same(w); assert.deepEqual([report.works, report.skillVersions, report.complete, report.noWorks], [1, 2, true, '']); fs.rmSync(w.to, { recursive: true }); fs.rmSync(w.to + '-components', { recursive: true }); fs.renameSync(far, far + ' weg');
  await assert.rejects(w.convert(), error => { assert.deepEqual(error.params.files.map(row => row.reason).sort(), ['link_away', 'link_away', 'link_away', 'works_away']); return code('unreadable')(error); });
  // No works folder at all is normal; the report only says where it looked.
  const v = world(t), plain = await v.convert(); assert.equal(plain.complete, true); assert.equal(plain.noWorks, v.base + '-components'); assert.match(fs.readFileSync(path.join(v.to, REPORT), 'utf8'), /旁边没有组件作品的文件夹/);
});

test('a complete attachment that no catalog names is a loss, whatever other catalog there is; an older state of one is not', async t => {
  const empty = purpose => M.chunked(JSON.stringify({ schema: 1, rows: [] }), purpose); const w = world(t), catalog = path.join(w.root, 'uploads', '_catalog-attachments-v1.json'), text = fs.readFileSync(catalog, 'utf8');
  for (const state of [() => { fs.rmSync(catalog); w.write('uploads/_catalog-tool-images-v1.json', empty({ purpose: 'cache', scopeId: 'index-cache', recordId: 'tool-image-catalog' })); }, () => fs.writeFileSync(catalog, empty({ purpose: 'session', scopeId: 'sessions', recordId: 'attachment-catalog' }))]) { state(); await assert.rejects(w.convert(), error => { assert.deepEqual(error.params.files.map(row => row.reason), ['catalog_lost']); return code('unreadable')(error); }); }
  fs.writeFileSync(catalog, text); const folder = fs.readdirSync(path.join(w.root, 'uploads')).map(name => path.join(w.root, 'uploads', name)).find(dir => /[a-f0-9]{32}$/.test(dir) && fs.existsSync(path.join(dir, fs.readdirSync(dir)[0], 'manifest.json'))); fs.mkdirSync(path.join(folder, 'f'.repeat(32))); fs.writeFileSync(path.join(folder, 'f'.repeat(32), 'manifest.json'), '{"older":true}');
  const report = await w.convert(); same(w); assert.equal(report.complete, true);
});

test('a skill list behind a link works afterwards: a sealed note is opened, a skill without one stays linked', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), far = path.join(w.dir, 'platte F'), note = '{"schema":1,"source":"codex"}'; for (const [name, body] of [['mit', M.chunked(note, { purpose: 'backup', scopeId: 'skills', recordId: 'skill-import:mit' })], ['ohne', null]]) { const dir = path.join(far, name); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'SKILL.md'), name); if (body) fs.writeFileSync(path.join(dir, '.ruyi-import.json'), body); fs.symlinkSync(dir, path.join(w.root, 'skills', name), 'junction'); }
  const report = await w.convert(); assert.equal(fs.readFileSync(path.join(w.to, 'skills', 'mit', '.ruyi-import.json'), 'utf8'), note); assert.ok(!fs.lstatSync(path.join(w.to, 'skills', 'mit')).isSymbolicLink()); assert.ok(fs.lstatSync(path.join(w.to, 'skills', 'ohne')).isSymbolicLink()); assert.equal(report.complete, true);
});

test('content that is still sealed is always named: a damaged beginning, a large copy under another name', async t => {
  const w = world(t), chat = path.join(w.root, 'sessions', 'sess_one.messages.ndjson'), rows = fs.readFileSync(chat, 'utf8').split('\n'), zeros = text => '\0\0\0\0' + text.slice(4); fs.writeFileSync(chat, [rows[0], zeros(rows[1]), ...rows.slice(2)].join('\n')); const mission = zeros(M.whole('{"id":"m1"}', { purpose: 'task', scopeId: 'm1', recordId: 'mission-container' })); w.write('missions/m1.json', mission);
  await assert.rejects(w.convert(), error => { assert.deepEqual(error.params.files.map(row => [row.path, row.reason]).sort(), [['missions/m1.json', 'still_sealed'], ['sessions/sess_one.messages.ndjson', 'still_sealed']]); return code('unreadable')(error); });
  const v = world(t), row = M.row(JSON.stringify({ content: 'x'.repeat(40000) }), M.session('x', 'messages', 0)), n = Math.ceil(66 * 1048576 / row.length); v.write('sessions/x.messages.ndjson.bak', '{"plain":1}\n' + row.repeat(n)); const report = await v.convert(); assert.deepEqual(report.renamed, ['sessions/x.messages.ndjson.bak']); assert.equal(report.complete, true); const out = fs.readFileSync(path.join(v.to, 'sessions', 'x.messages.ndjson.bak'), 'utf8'); assert.ok(!out.includes('A256GCM')); assert.equal(out.split('\n').length, n + 2);
});

test('what is noted about one file does not disappear with the failure of another', async t => {
  const w = world(t), many = Array.from({ length: 4000 }, (_, n) => M.row('{"n":' + n + '}', M.session('aaa', 'messages', n))); many[3999] = many[3999].replace(/"ciphertext":"..../, '"ciphertext":"AAAA'); w.write('sessions/aaa.messages.ndjson', many.join('')); w.write('sessions/bbb.messages.ndjson', [0, 1, 3, 4].map(n => M.row('{"n":' + n + '}', M.session('bbb', 'messages', n))).join(''));
  const report = await w.convert({ acceptUnreadable: true }); assert.deepEqual(report.unreadable.map(row => row.path), ['sessions/aaa.messages.ndjson']); assert.deepEqual(report.gaps, [{ path: 'sessions/bbb.messages.ndjson', kind: 'rows' }]); assert.ok(report.rows >= 4 && report.rows < 100); assert.match(fs.readFileSync(path.join(w.to, REPORT), 'utf8'), /bbb\.messages\.ndjson（缺了几行，或者顺序被改过）[\s\S]*|有两种情况看不出来/);
});

test('data behind a link to another disk is found under the name that the program uses', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), name = path.join(w.dir, 'verknüpft'); fs.symlinkSync(w.base, name, 'junction'); fs.mkdirSync(name + '-components'); fs.writeFileSync(path.join(name + '-components', 'a.wav'), 'a'); const report = await w.convert({ from: name }); same(w); assert.equal(report.works, 1);
  const lost = path.join(w.dir, 'weg'); fs.symlinkSync(path.join(w.dir, 'gibt es nicht'), lost, 'junction'); await assert.rejects(run({ from: lost, to: w.to + ' 2' }), error => { assert.equal(error.params.path, path.join(w.dir, 'gibt es nicht')); return code('folder_missing')(error); });
});

test('the .cmd says that there are gaps, keeps the old start folder and takes passwords as they are', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), secret = ' mit Leerzeichen 2026 ', file = path.join(w.dir, 'paket.ruyi-backup'); fs.writeFileSync(path.join(w.root, 'work-data-key-v1.json'), '{"schema":1'); const chat = path.join(w.root, 'sessions', 'sess_one.messages.ndjson'), rows = fs.readFileSync(chat, 'utf8').split('\n'); fs.writeFileSync(chat, rows.slice(1).join('\n')); fs.writeFileSync(file, M.packageOf(w.base, { password: secret }));
  const done = await launch(w, [], [['数据文件夹，或者旧的恢复包文件（', w.base], ['转换到哪个新文件夹', w.to], ['完整恢复包文件（', file], ['恢复包口令（', secret], ['下次打开如意时就用新的数据？（y/N）', '']]); assert.equal(done.exit, 2, done.out); assert.deepEqual(done.unasked, []); assert.match(done.out, /转换做完了，但有缺口/); assert.match(done.out, /sess_one\.messages\.ndjson（缺了几行/); assert.match(done.out, /请留着原来的文件夹/); assert.ok(!done.out.includes('转换完成')); assert.equal(nextStart(done.home), path.join(done.home, '.ruyi-workbench'));
  // Password files as Windows programs write them.
  for (const bytes of [Buffer.from('\ufeff' + secret + '\r\n'), Buffer.from('\ufeff' + secret + '\r\n', 'utf16le')]) { const pw = path.join(w.dir, 'pw.txt'); fs.writeFileSync(pw, bytes); fs.rmSync(w.to, { recursive: true, force: true }); const quiet = await launch(w, ['--yes', '--from', w.base, '--to', w.to, '--key-package', file, '--password-file', pw]); assert.equal(quiet.exit, 2, quiet.out); }
});

test('the start files of the helpers are not converted: they hold the access data of connected tools', () => {
  const { leaveOut } = require('../../ruyi-workbench/converter/lib/places.cjs');
  for (const name of ['workbench.mcp.json', 'workbench.mcp.sess_1.json', 'workbench.memory-mcp.sub_1.json']) assert.equal(leaveOut('generated/' + name), 'runtime', name);
  assert.equal(leaveOut('generated/screenshot-1.png'), null);
});
