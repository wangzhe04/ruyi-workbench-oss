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
      settle: async (ctx, work) => { me.open = false; try { return await work(lease); } catch (error) { me.open = true; throw error; } }, own: async dirs => { w.log.push(dirs); return async () => {}; }, place: async target => target,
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
    const next = w.boot(); await next.api.finishAtStart(); const place = await next.api.where(); assert.equal(which(place.active), '{"which":"current"}', at); assert.ok(next.root === w.usual || which(next.root) === '{"which":"current"}', at);
    const now = all(w.user); for (const row of before) assert.ok(now.includes(row), at + ': lost ' + row);
    const third = w.boot(); assert.equal(await third.api.finishAtStart(), null, at); assert.equal(which((await third.api.where()).active), '{"which":"current"}', at); assert.ok(!fs.readdirSync(path.join(w.user, '.ruyi')).some(name => name.startsWith('data-move')), at);
    // Whatever is left next to the data is either in use or offered for removal.
    const offered = (await third.api.oldCopies()).map(row => row.path), used = [third.root, third.root + '-components', w.usual, w.usual + '-components']; for (const name of fs.readdirSync(w.user)) if (name !== '.ruyi') assert.ok(used.concat(offered).includes(path.join(w.user, name)), at + ': nobody knows ' + name);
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
