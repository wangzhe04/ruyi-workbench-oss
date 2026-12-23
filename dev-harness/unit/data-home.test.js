'use strict';
// Switching and moving the data: at every moment, also after a kill between any two steps, the next start finds one
// complete and current copy, and nothing is ever deleted.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { loadDataBackup } = require('../lib/data-backup-modules');
const { DataHome } = loadDataBackup(['DataHome']);
const code = suffix => error => { assert.equal(error.code, 'data_backup.' + suffix, error.stack); return true; };
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
// Not fs.cpSync: Node 24 crashes on Windows when the folder's own path has Chinese characters.
const copy = (from, to) => { fs.mkdirSync(to, { recursive: true }); for (const entry of fs.readdirSync(from, { withFileTypes: true })) if (entry.isDirectory()) copy(path.join(from, entry.name), path.join(to, entry.name)); else fs.copyFileSync(path.join(from, entry.name), path.join(to, entry.name)); };
const idOf = dir => { const stat = fs.lstatSync(dir, { bigint: true }); return { dev: String(stat.dev), ino: String(stat.ino) }; };

// `setup`: restored = the current data is in another folder; generation = below .work-data of the usual place.
function world(t, { setup = 'restored', explicit = false, desktop = false } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 搬家-'))), user = path.join(dir, 'user'), usual = path.join(user, explicit ? 'fest' : '.ruyi-workbench'); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const w = { dir, user, usual, record: path.join(user, '.ruyi', 'boot-root-v1.json'), log: [] };
  put(path.join(usual, 'config.json'), '{"which":"old"}'); put(path.join(usual + '-components', 'old.wav'), 'old'); put(path.join(usual, 'hyperlink', 'old.json'), '{}');
  if (setup === 'restored') { w.start = path.join(user, 'restored'); put(path.join(w.start, 'config.json'), '{"which":"current"}'); put(path.join(w.start + '-components', 'new.wav'), 'new'); put(w.record, JSON.stringify({ base: w.start, baseIdentity: idOf(w.start) })); }
  else { const id = 'a'.repeat(48); w.start = usual; put(path.join(usual, '.work-data', 'active-v1.json'), JSON.stringify({ id, mode: 'plain' })); put(path.join(usual, '.work-data', 'generations', id, 'config.json'), '{"which":"current"}'); }
  // Which folder a start uses: like 00-boot.
  w.resolve = () => { if (explicit) return usual; const row = JSON.parse(read(w.record) || 'null'); if (row && fs.existsSync(row.base) && idOf(row.base).ino === row.baseIdentity.ino) return row.base; return usual; };
  const preference = { async inspect() { const row = JSON.parse(read(w.record) || 'null'); return row ? { present: true, value: row, receipt: row } : { present: false }; }, async write(value) { await fsp.mkdir(path.dirname(w.record), { recursive: true }); await fsp.writeFile(w.record + '.tmp', JSON.stringify(value)); await fsp.rename(w.record + '.tmp', w.record); return value; }, async remove() { await fsp.unlink(w.record); } };
  // A process: its own idea of the data folder, its own lease.
  w.boot = () => {
    const me = { root: w.resolve(), open: true }; const lease = { resume() { me.open = true; } };
    me.api = DataHome.create({ home: user, now: () => Date.UTC(2026, 11, 23, 9), dataRoot: () => me.root, usual: () => usual, explicit: () => explicit ? 'RUYI_HOME' : '', works: () => me.root + '-components', preference, adopt: root => { me.root = root; }, flushLogs: async () => {}, desktop: () => desktop,
      settle: async (ctx, work) => { me.open = false; try { return await work(lease); } catch (error) { me.open = true; throw error; } }, own: async dirs => { w.log.push(dirs); return dirs.some(dir => w.running?.includes(dir)) ? null : async () => {}; }, place: async target => target,
      async converter(request) { assert.equal(request.lockHeld, true); const active = me.root === usual && setup === 'generation' ? path.join(usual, '.work-data', 'generations', 'a'.repeat(48)) : me.root; copy(active, request.to); let works = false; for (const root of [request.worksFrom, ...request.extra.map(root => root + '-components')]) if (fs.existsSync(root)) { copy(root, request.works); works = true; } return { worksTarget: works ? request.works : null }; } });
    return me;
  };
  return w;
}
const ctx = () => ({ signal: new AbortController().signal, phase() {}, total() {}, progress() {}, set() {} });
const which = root => read(path.join(root, 'config.json'));
// Everything that was there at the beginning is still somewhere below the user's folder.
const all = root => { const out = []; const walk = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walk(file); else out.push(path.basename(file) + '=' + fs.readFileSync(file, 'utf8')); } }; walk(root); return out; };

test('moving back puts the current data into the usual place and keeps every old copy', async t => {
  for (const setup of ['restored', 'generation']) {
    const w = world(t, { setup }), me = w.boot(), result = await me.api.bringHome({}, ctx()); assert.equal(result.target, w.usual); assert.equal(which(w.usual), '{"which":"current"}'); assert.equal(me.root, w.usual); assert.equal(me.open, false);
    assert.equal(me.api.restart().reason, 'moved'); assert.ok(me.api.takeLease()); assert.equal(read(w.record), null); assert.deepEqual(fs.readdirSync(path.join(w.user, '.ruyi')), ['data-old-copies-v1.json']);
    assert.ok(fs.existsSync(path.join(w.usual + '-components', 'old.wav')), 'works of the earlier place are kept in view');
    const next = w.boot(); assert.equal(await next.api.finishAtStart(), null); const rows = await next.api.oldCopies({ measure: true }); assert.ok(rows.length >= 2 && rows.every(row => row.removable && row.bytes > 0), JSON.stringify(rows)); assert.ok((await next.api.where()).atHome);
    assert.ok(all(w.user).includes('config.json={"which":"old"}'));
    await assert.rejects(next.api.bringHome({}, ctx()), code('already_home'));
  }
});

test('killed at any step, the next start has the current data complete, and the one after that is tidy', async t => {
  const real = { rename: fsp.rename, unlink: fsp.unlink, open: fsp.open, writeFile: fsp.writeFile, mkdir: fsp.mkdir }; t.after(() => Object.assign(fsp, real));
  for (const options of [{ setup: 'restored' }, { setup: 'generation' }, { setup: 'generation', explicit: true }]) for (let stop = 1, ended = false; !ended; stop++) {
    // The call number `stop` never returns and does nothing: for the disk that is a killed process.
    const w = world(t, options), before = all(w.user).filter(row => !row.startsWith('boot-root')), me = w.boot(); let count = 0, dead; const killed = new Promise(resolve => { dead = resolve; });
    for (const name of Object.keys(real)) fsp[name] = (...args) => { if (name === 'open' && !/^[wa]/.test(String(args[1]))) return real[name](...args); if (++count === stop) { dead('killed'); return new Promise(() => {}); } return count > stop ? new Promise(() => {}) : real[name](...args); };
    const outcome = await Promise.race([me.api.bringHome({}, ctx()).then(() => 'done'), killed]); Object.assign(fsp, real); ended = outcome === 'done'; const at = JSON.stringify(options) + ' step ' + stop;
    // An older version that knows nothing of the journal starts from here.
    if (!options.explicit) { const old = w.resolve(), generation = path.join(old, '.work-data', 'generations', 'a'.repeat(48)); assert.equal(which(fs.existsSync(generation) ? generation : old), '{"which":"current"}', at + ': an older version'); }
    const next = w.boot(); await next.api.finishAtStart(); assert.equal(read(path.join(next.root + '-components', options.setup === 'restored' ? 'new.wav' : 'old.wav')), options.setup === 'restored' ? 'new' : 'old', at + ': the works are next to the data in use'); const place = await next.api.where(); assert.equal(which(place.active), '{"which":"current"}', at); assert.ok(next.root === w.usual || which(next.root) === '{"which":"current"}', at);
    const now = all(w.user); for (const row of before) assert.ok(now.includes(row), at + ': lost ' + row);
    const third = w.boot(); assert.equal(await third.api.finishAtStart(), null, at); assert.equal(which((await third.api.where()).active), '{"which":"current"}', at); assert.ok(!fs.readdirSync(path.join(w.user, '.ruyi')).some(name => name.startsWith('data-move')), at);
    // Whatever is left next to the data is either in use or offered for removal.
    const offered = (await third.api.oldCopies()).map(row => row.path), used = [third.root, third.root + '-components', w.usual, w.usual + '-components']; for (const name of fs.readdirSync(w.user)) if (name !== '.ruyi') assert.ok(used.concat(offered).includes(path.join(w.user, name)), at + ': nobody knows ' + name);
    // Whoever removes everything that is offered still has the data and the works.
    const rows = (await third.api.oldCopies()).filter(row => row.removable).map(row => row.path); if (rows.length) await third.api.removeOld({ paths: rows }); assert.equal(which((await third.api.where()).active), '{"which":"current"}', at); assert.ok(fs.existsSync(path.join(third.root + '-components', options.setup === 'restored' ? 'new.wav' : 'old.wav')), at + ': works after removing');
    if (stop > 60) assert.fail('does not end');
  }
});

test('a folder that some program has open undoes everything and opens the interface again', { skip: process.platform !== 'win32' }, async t => {
  for (const blocked of ['data', 'works']) {
    const w = world(t), me = w.boot(), file = blocked === 'data' ? path.join(w.usual, 'config.json') : path.join(w.usual + '-components', 'old.wav'), fd = fs.openSync(file, 'r'), names = () => fs.readdirSync(w.user).sort(), before = names();
    await assert.rejects(me.api.bringHome({}, ctx()), code('folder_busy')); fs.closeSync(fd); assert.deepEqual(names(), before, blocked); assert.equal(which(w.usual), '{"which":"old"}'); assert.equal(me.root, w.start); assert.equal(me.open, true); assert.equal(me.api.restart(), null); assert.equal(JSON.parse(read(w.record)).base, w.start);
    await me.api.bringHome({}, ctx()); assert.equal(which(w.usual), '{"which":"current"}');
  }
});

test('the usual place may be a link to another disk; the link stays and the data stays there', async t => {
  const w = world(t), far = path.join(w.dir, 'andere platte', 'Ruyi'); fs.mkdirSync(path.dirname(far)); fs.renameSync(w.usual, far); fs.symlinkSync(far, w.usual, 'junction');
  const me = w.boot(); await me.api.bringHome({}, ctx()); assert.ok(fs.lstatSync(w.usual).isSymbolicLink()); assert.equal(which(far), '{"which":"current"}'); const old = fs.readdirSync(path.dirname(far)).find(name => name.includes('-old-')); assert.equal(which(path.join(path.dirname(far), old)), '{"which":"old"}');
  assert.ok((await w.boot().api.oldCopies()).some(row => row.path === path.join(path.dirname(far), old)));
});

test('switching writes the start record, can be undone, and is not possible with a fixed place', async t => {
  const w = world(t), other = path.join(w.user, 'zweite'); put(path.join(other, 'config.json'), '{"which":"other"}'); const me = w.boot(); await me.api.switchTo({ target: other }, ctx());
  assert.equal(w.resolve(), other); assert.equal(me.open, false); await assert.rejects(me.api.bringHome({}, ctx()), code('restart_first')); await me.api.undoSwitch(); assert.equal(w.resolve(), w.start); assert.equal(me.open, true); await assert.rejects(me.api.undoSwitch(), code('nothing_to_undo'));
  await assert.rejects(me.api.switchTo({ target: path.join(w.user, 'gibt es nicht') }, ctx()), code('target_invalid')); fs.mkdirSync(path.join(w.user, 'leer')); await assert.rejects(me.api.switchTo({ target: path.join(w.user, 'leer') }, ctx()), code('target_invalid'));
  const fixed = world(t, { setup: 'generation', explicit: true }); await assert.rejects(fixed.boot().api.switchTo({ target: other }, ctx()), code('place_is_set'));
  await assert.rejects(world(t, { setup: 'generation', explicit: true, desktop: true }).boot().api.bringHome({}, ctx()), code('window_uses_folder'));
});

test('removing old copies takes exactly the recorded folders, never one in use, replaced or named by a link', async t => {
  const w = world(t), me = w.boot(); await me.api.bringHome({}, ctx()); const next = w.boot(), rows = await next.api.oldCopies(), aside = rows.find(row => /workbench-old/.test(row.path)).path;
  for (const paths of [[w.usual], [w.user], [path.join(aside, 'hyperlink')], [], ['relative']]) await assert.rejects(next.api.removeOld({ paths }), error => /^data_backup\.(old_copy_not_removable|nothing_chosen)$/.test(error.code));
  const outside = path.join(w.dir, 'fremd'); put(path.join(outside, 'mein.txt'), 'x'); fs.symlinkSync(outside, path.join(aside, 'link'), 'junction'); await next.api.removeOld({ paths: [aside] }); assert.ok(!fs.existsSync(aside)); assert.equal(read(path.join(outside, 'mein.txt')), 'x', 'a link inside is not followed');
  fs.renameSync(w.start, w.start + '2'); put(path.join(w.start, 'neu.txt'), 'x'); const row = (await next.api.oldCopies()).find(item => item.path === w.start); assert.equal(row.removable, false); assert.equal(row.changed, true); await assert.rejects(next.api.removeOld({ paths: [w.start] }), code('old_copy_not_removable'));
});

test('files that chats name below a former place are found below the present one', async t => {
  const w = world(t), me = w.boot(); put(path.join(w.start, 'data-origin-v1.json'), JSON.stringify({ roots: ['C:\\Früher\\data', path.join(w.dir, 'weg')] })); put(path.join(w.start, 'uploads', 'file_1', 'bild.png'), 'p');
  assert.equal(await me.api.current('C:\\Früher\\data\\uploads\\file_1\\bild.png'), path.join(w.start, 'uploads', 'file_1', 'bild.png')); assert.equal(await me.api.current('C:\\Früher\\data\\.work-data\\generations\\' + 'b'.repeat(48) + '\\uploads\\file_1\\bild.png'), path.join(w.start, 'uploads', 'file_1', 'bild.png'));
  assert.equal(await me.api.current('C:\\Früher\\data\\config.json'), null); assert.equal(await me.api.current('C:\\Anderes\\uploads\\file_1\\bild.png'), null); assert.equal(await me.api.current('C:\\Früher\\data\\uploads\\..\\config.json'), null);
});

// ── found by the independent review of 3.2 ──────────────────────────────────────────────────────────────────────────
test('data that some Ruyi of this user uses is never offered as an old copy, whichever program looks', async t => {
  const w = world(t), other = path.join(w.user, 'zweite'); put(path.join(other, 'config.json'), '{"which":"other"}'); const me = w.boot(); await me.api.switchTo({ target: other }, ctx()); await me.api.undoSwitch(); assert.deepEqual(await w.boot().api.oldCopies(), [], 'taking the switch back takes the entry back');
  // A real switch; then somebody starts the former place with RUYI_HOME. Both the running one and the next start count.
  await me.api.switchTo({ target: other }, ctx()); const now = w.boot(); await now.api.finishAtStart(); const row = async () => (await now.api.oldCopies()).find(item => item.path === w.start); assert.equal((await row()).removable, true);
  w.running = [w.start]; await assert.rejects(now.api.removeOld({ paths: [w.start] }), code('old_copy_not_removable')); await assert.rejects(now.api.removeOld({ paths: [w.start + '-components'] }), code('old_copy_not_removable')); assert.ok(which(w.start)); w.running = [];
  put(w.record, JSON.stringify({ base: w.start, baseIdentity: idOf(w.start) })); assert.equal((await row()).removable, false, 'the next start would open it'); assert.deepEqual((await now.api.oldCopies()).filter(item => item.removable), []);
});

test('a start record or journal that cannot be written changes nothing, and the next start opens the current data', async t => {
  const real = fsp.open; t.after(() => { fsp.open = real; });
  for (const what of [/data-move-[a-f0-9]+\.json\.\d+\./, /data-old-copies-v1\.json\.\d+\./]) {
    const w = world(t), me = w.boot(), before = fs.readdirSync(w.user).sort(); fsp.open = async (file, ...rest) => { if (what.test(String(file))) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return real(file, ...rest); };
    await assert.rejects(me.api.bringHome({}, ctx()), code('disk_full')); fsp.open = real; assert.equal(which(w.resolve()), '{"which":"current"}'); assert.deepEqual(fs.readdirSync(w.user).sort().filter(name => name !== '.ruyi'), before.filter(name => name !== '.ruyi')); assert.equal(me.open, true); assert.deepEqual(await w.boot().api.oldCopies(), []);
  }
  // The writer of the start record reports an error although the record is there.
  const w = world(t), me = w.boot(), other = path.join(w.user, 'zweite'); put(path.join(other, 'config.json'), '{}'); const write = fsp.rename; let once = true; fsp.rename = async (from, to) => { await write(from, to); if (once && to === w.record) { once = false; throw Object.assign(Error('late'), { code: 'EIO' }); } };
  await assert.rejects(me.api.switchTo({ target: other }, ctx())); fsp.rename = write; assert.equal(w.resolve(), w.start); assert.equal(me.open, true);
});

test('a cancel before the last step undoes everything; the last step says that it is one', async t => {
  const w = world(t), stop = new AbortController(), phases = [], c = { ...ctx(), signal: stop.signal, phase: name => { phases.push(name); } }, me = w.boot(), names = () => fs.readdirSync(w.user).sort().join(), before = names();
  const original = me.api; stop.abort(Object.assign(new Error('x'), { name: 'AbortError' })); await assert.rejects(original.bringHome({}, c), error => error.name === 'AbortError'); assert.equal(names(), before); assert.ok(!phases.includes('exchanging')); assert.equal(which(w.resolve()), '{"which":"current"}');
  await me.api.bringHome({}, { ...ctx(), phase: name => { phases.push(name); } }); assert.equal(phases.at(-1), 'exchanging');
});

test('while a move waits for its next start nothing else changes the start record, and works made meanwhile come along', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), real = fsp.rename, me = w.boot(); let dead; const killed = new Promise(resolve => { dead = resolve; }); fsp.rename = async (from, to) => { if (to === w.usual + '-components' || path.dirname(to) === w.user && /-old-/.test(to)) { dead(); return new Promise(() => {}); } return real(from, to); };
  await Promise.race([me.api.bringHome({}, ctx()), killed]); fsp.rename = real; const fd = fs.openSync(path.join(w.usual, 'config.json'), 'r');
  const next = w.boot(), other = path.join(w.user, 'zweite'); put(path.join(other, 'config.json'), '{}'); assert.deepEqual(await next.api.finishAtStart(), { waits: true }); assert.equal(next.api.notice().kind, 'move-waits'); assert.equal(which(next.root), '{"which":"current"}'); assert.equal(read(path.join(next.root + '-components', 'new.wav')), 'new');
  await assert.rejects(next.api.switchTo({ target: other }, ctx()), code('restart_first')); await assert.rejects(next.api.bringHome({}, ctx()), code('restart_first')); put(path.join(next.root + '-components', 'meanwhile.wav'), 'made while waiting'); fs.closeSync(fd);
  const third = w.boot(); assert.equal((await third.api.finishAtStart()).finished, true); assert.equal(third.root, w.usual); assert.equal(read(path.join(w.usual + '-components', 'meanwhile.wav')), 'made while waiting');
});

test('works that a component finishes after the copy are brought along at the next start', async t => {
  for (const setup of ['restored', 'generation']) {
    const w = world(t, { setup }), me = w.boot(), works = me.root + '-components'; await me.api.bringHome({}, ctx()); const old = setup === 'restored' ? works : path.join(w.user, fs.readdirSync(w.user).find(name => name.includes('components-old-')));
    put(path.join(old, 'voice', 'fertig.wav'), 'finished late'); const next = w.boot(); assert.equal((await next.api.oldCopies()).find(row => row.path === old).removable, false, 'not before the works were taken along'); await next.api.finishAtStart();
    assert.equal(read(path.join(w.usual + '-components', 'voice', 'fertig.wav')), 'finished late'); assert.equal((await next.api.oldCopies()).find(row => row.path === old).removable, true); assert.equal(read(path.join(w.usual + '-components', 'old.wav')), 'old');
  }
});

test('works on another disk are found from the copy as well', async t => {
  const w = world(t), far = path.join(w.dir, 'andere platte', 'Werke'); fs.mkdirSync(path.dirname(far)); fs.renameSync(w.usual + '-components', far); fs.symlinkSync(far, w.usual + '-components', 'junction');
  const me = w.boot(), real = fsp.rename; let dead; const killed = new Promise(resolve => { dead = resolve; }); fsp.rename = async (from, to) => { if (/-old-\d/.test(to)) { dead(); return new Promise(() => {}); } return real(from, to); }; await Promise.race([me.api.bringHome({}, ctx()), killed]); fsp.rename = real;
  assert.equal(read(path.join(w.resolve() + '-components', 'new.wav')), 'new', 'an older version that knows no journal finds them, too'); const next = w.boot(); await next.api.finishAtStart(); assert.equal(read(path.join(w.usual + '-components', 'new.wav')), 'new'); assert.ok(fs.lstatSync(w.usual + '-components').isSymbolicLink()); assert.ok(!fs.readdirSync(w.user).some(name => name.includes('incoming')));
  // Killed before the journal: the copy is used through the link, so it is no old copy.
  const v = world(t), there = path.join(v.dir, 'andere platte', 'Werke'); fs.mkdirSync(path.dirname(there)); fs.renameSync(v.usual + '-components', there); fs.symlinkSync(there, v.usual + '-components', 'junction'); const open = fsp.open; const gone = new Promise(resolve => { dead = resolve; });
  fsp.open = async (file, ...rest) => { if (/data-move-[a-f0-9]+\.json\.\d+\./.test(String(file))) { dead(); return new Promise(() => {}); } return open(file, ...rest); }; await Promise.race([v.boot().api.bringHome({}, ctx()), gone]); fsp.open = open;
  const from = v.boot(); await from.api.finishAtStart(); const rows = (await from.api.oldCopies()).filter(row => row.removable).map(row => row.path); assert.ok(!rows.some(row => row.includes('Werke.incoming')), rows.join()); if (rows.length) await from.api.removeOld({ paths: rows }); assert.equal(read(path.join(from.root + '-components', 'new.wav')), 'new');
});

test('works that appear while a move is half done are never left in a folder that nobody shows', { skip: process.platform !== 'win32' }, async t => {
  const stopAt = async (w, me, hit) => { const real = fsp.rename; let dead; const killed = new Promise(resolve => { dead = resolve; }); fsp.rename = async (from, to) => { if (hit(from, to)) { dead(); return new Promise(() => {}); } return real(from, to); }; await Promise.race([me.api.bringHome({}, ctx()), killed]); fsp.rename = real; };
  // No works before; made while the move waits for its next start.
  const w = world(t); fs.rmSync(w.start + '-components', { recursive: true }); fs.rmSync(w.usual + '-components', { recursive: true }); await stopAt(w, w.boot(), (from, to) => /-old-\d/.test(to)); const fd = fs.openSync(path.join(w.usual, 'config.json'), 'r'), next = w.boot(); await next.api.finishAtStart();
  put(path.join(next.root + '-components', 'voice', 'neu.wav'), 'new song'); fs.closeSync(fd); const third = w.boot(); await third.api.finishAtStart(); assert.equal(read(path.join(w.usual + '-components', 'voice', 'neu.wav')), 'new song');
  // RUYI_HOME: a component makes its folder again after the kill.
  const v = world(t, { setup: 'generation', explicit: true }); await stopAt(v, v.boot(), (from, to) => to === v.usual + '-components'); put(path.join(v.usual + '-components', 'voice', 'spät.wav'), 'late song'); const again = v.boot(); await again.api.finishAtStart();
  assert.equal(read(path.join(v.usual + '-components', 'old.wav')), 'old'); assert.equal(read(path.join(v.usual + '-components', 'voice', 'spät.wav')), 'late song'); assert.equal(which((await again.api.where()).active), '{"which":"current"}');
});

test('late works wait for the program that has them now; what the user deleted meanwhile stays deleted', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), me = w.boot(); await me.api.bringHome({}, ctx()); const old = w.start + '-components';
  // Another Ruyi of the user starts before the restart.
  const second = path.join(w.user, 'zweites'); put(path.join(second, 'config.json'), '{}'); const other = DataHome.create({ home: w.user, now: Date.now, dataRoot: () => second, usual: () => second, explicit: () => 'RUYI_HOME', works: () => second + '-components', preference: { inspect: async () => ({ present: false }) }, adopt() {}, own: async () => async () => {}, desktop: () => false });
  await other.finishAtStart(); put(path.join(old, 'voice', 'eins.wav'), 'late one'); put(path.join(old, 'voice', 'zwei.wav'), 'late two'); assert.equal((await other.oldCopies()).find(row => row.path === old).removable, false);
  const lock = require('node:child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f=[IO.File]::Open($env:F,'Open','ReadWrite','None');'offen';[void][Console]::In.ReadLine();$f.Close()"], { env: { ...process.env, F: path.join(old, 'voice', 'zwei.wav') }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); await new Promise(resolve => lock.stdout.once('data', resolve));
  const next = w.boot(); await next.api.finishAtStart(); const works = w.usual + '-components'; assert.equal(read(path.join(works, 'voice', 'eins.wav')), 'late one'); assert.equal(read(path.join(works, 'voice', 'zwei.wav')), null); assert.equal((await next.api.oldCopies()).find(row => row.path === old).removable, false);
  fs.rmSync(path.join(works, 'voice', 'eins.wav')); lock.stdin.end('\n'); await new Promise(resolve => lock.once('close', resolve)); const third = w.boot(); await third.api.finishAtStart(); assert.equal(read(path.join(works, 'voice', 'zwei.wav')), 'late two'); assert.equal(read(path.join(works, 'voice', 'eins.wav')), null, 'deleted by the user'); assert.equal((await third.api.oldCopies()).find(row => row.path === old).removable, true);
});

test('a copy that somebody deleted before the move was finished: the former folder is the data again', async t => {
  for (const setup of ['restored', 'generation']) {
    const w = world(t, { setup }), real = fsp.rename; let dead; const killed = new Promise(resolve => { dead = resolve; }); fsp.rename = async (from, to) => { if (/-old-\d/.test(to) && !/components/.test(to)) { dead(); return new Promise(() => {}); } return real(from, to); }; await Promise.race([w.boot().api.bringHome({}, ctx()), killed]); fsp.rename = real;
    const copyDir = fs.readdirSync(w.user).find(name => /\.incoming-[a-f0-9]{8}$/.test(name)); fs.rmSync(path.join(w.user, copyDir), { recursive: true }); const next = w.boot(); await next.api.finishAtStart(); assert.equal(which((await next.api.where()).active), '{"which":"current"}', setup); assert.equal(next.api.notice().kind, 'move-cancelled'); assert.equal(read(path.join(next.root + '-components', setup === 'restored' ? 'new.wav' : 'old.wav')), setup === 'restored' ? 'new' : 'old');
    assert.ok(!(await next.api.oldCopies()).some(row => row.path === next.root)); const third = w.boot(); await third.api.finishAtStart(); assert.equal(which((await third.api.where()).active), '{"which":"current"}'); await third.api.bringHome({}, ctx()); assert.equal(which(w.usual), '{"which":"current"}');
  }
});

test('a copy on a disk that is away is never given up, and an old copy that the data uses through a link stays', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), disk = path.join(w.dir, 'platte D'), real = fsp.rename; fs.mkdirSync(disk); fs.renameSync(w.usual, path.join(disk, 'Ruyi')); fs.symlinkSync(path.join(disk, 'Ruyi'), w.usual, 'junction'); let dead; const killed = new Promise(resolve => { dead = resolve; });
  fsp.rename = async (from, to) => { if (/-old-\d/.test(to)) { dead(); return new Promise(() => {}); } return real(from, to); }; await Promise.race([w.boot().api.bringHome({}, ctx()), killed]); fsp.rename = real;
  const fd = fs.openSync(path.join(disk, 'Ruyi', 'config.json'), 'r'), waiting = w.boot(); assert.deepEqual(await waiting.api.finishAtStart(), { waits: true }); put(path.join(waiting.root, 'sessions', 'neu.json'), 'chat made while waiting'); fs.closeSync(fd);
  fs.renameSync(disk, disk + ' weg'); const away = w.boot(); assert.deepEqual(await away.api.finishAtStart(), { waits: true }); assert.equal(away.api.notice().kind, 'place-missing'); fs.renameSync(disk + ' weg', disk);
  const back = w.boot(); assert.equal((await back.api.finishAtStart()).finished, true); assert.equal(read(path.join(w.usual, 'sessions', 'neu.json')), 'chat made while waiting'); assert.equal(which(w.usual), '{"which":"current"}');
  // Attachments of the present data lie in the former folder.
  const v = world(t), other = path.join(v.user, 'zweite'); put(path.join(other, 'config.json'), '{"which":"other"}'); put(path.join(v.start, 'uploads', 'a.png'), 'bild'); fs.symlinkSync(path.join(v.start, 'uploads'), path.join(other, 'uploads'), 'junction'); await v.boot().api.switchTo({ target: other }, ctx());
  const next = v.boot(); await next.api.finishAtStart(); await assert.rejects(next.api.removeOld({ paths: [v.start] }), code('old_copy_linked')); assert.equal(read(path.join(v.start, 'uploads', 'a.png')), 'bild'); fs.rmdirSync(path.join(other, 'uploads')); await next.api.removeOld({ paths: [v.start] }); assert.ok(!fs.existsSync(v.start));
});

test('a move whose copy is out of reach does not block another switch; the copy is named when it is back', { skip: process.platform !== 'win32' }, async t => {
  const w = world(t), real = fsp.rename; let dead; const killed = new Promise(resolve => { dead = resolve; }); fsp.rename = async (from, to) => { if (/-old-\d/.test(to)) { dead(); return new Promise(() => {}); } return real(from, to); }; await Promise.race([w.boot().api.bringHome({}, ctx()), killed]); fsp.rename = real;
  const fd = fs.openSync(path.join(w.usual, 'config.json'), 'r'), waiting = w.boot(); await waiting.api.finishAtStart(); fs.closeSync(fd); const name = path.basename(waiting.root); fs.renameSync(path.join(w.user, name), path.join(w.dir, 'weg')); fs.rmSync(w.record);
  const other = path.join(w.user, 'zweite'); put(path.join(other, 'config.json'), '{"which":"other"}'); await waiting.api.switchTo({ target: other }, ctx()).catch(error => assert.equal(error.code, 'x', error.stack)); fs.renameSync(path.join(w.dir, 'weg'), path.join(w.user, name));
  const next = w.boot(); assert.equal(await next.api.finishAtStart(), null); assert.equal(which(next.root), '{"which":"other"}'); assert.equal((await next.api.oldCopies()).find(row => row.path === path.join(w.user, name)).reason, 'newer');
});

test('RUYI_HOME: a work that an older version saves in the middle of a killed move survives the giving up', async t => {
  const w = world(t, { setup: 'generation', explicit: true }), real = fsp.rename; let dead; const killed = new Promise(resolve => { dead = resolve; }); fsp.rename = async (from, to) => { if (to !== w.usual && /-old-\d/.test(to) && !/components/.test(to)) { dead(); return new Promise(() => {}); } return real(from, to); }; await Promise.race([w.boot().api.bringHome({}, ctx()), killed]); fsp.rename = real;
  put(path.join(w.usual + '-components', 'zwischen.wav'), 'from the older version'); const next = w.boot(); assert.deepEqual(await next.api.finishAtStart(), { cancelled: true }); assert.equal(read(path.join(w.usual + '-components', 'zwischen.wav')), 'from the older version'); assert.equal(read(path.join(w.usual + '-components', 'old.wav')), 'old'); assert.equal(which((await next.api.where()).active), '{"which":"current"}');
  const offered = (await next.api.oldCopies()).filter(row => row.removable).map(row => row.path); assert.equal(offered.length, 1); await next.api.removeOld({ paths: offered }); assert.equal(read(path.join(w.usual + '-components', 'old.wav')), 'old');
});
