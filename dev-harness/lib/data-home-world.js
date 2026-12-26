'use strict';
// An invented home folder with data, works and start record, processes that can be killed at any disk call, and folder
// locks: for the tests of switching and moving the data (13bo). The converter is a plain copy here.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { loadDataBackup } = require('./data-backup-modules');
// Waiting for a folder that is in use takes seconds; here the pauses are short.
const { DataHome } = loadDataBackup(['DataHome'], { setTimeout: (work, ms, ...rest) => setTimeout(work, Math.min(ms || 0, 1), ...rest) });
const code = suffix => error => { assert.equal(error.code, 'data_backup.' + suffix, error.stack); return true; };
const put = (file, body, time) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); if (time) fs.utimesSync(file, new Date(time), new Date(time)); };
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
// Not fs.cpSync: Node 24 crashes on Windows when the folder's own path has Chinese characters. The first one wins.
const copy = (from, to) => { fs.mkdirSync(to, { recursive: true }); for (const entry of fs.readdirSync(from, { withFileTypes: true })) { const a = path.join(from, entry.name), b = path.join(to, entry.name); if (entry.isDirectory()) copy(a, b); else if (!fs.existsSync(b)) { fs.copyFileSync(a, b); const { mtimeMs } = fs.statSync(a); fs.utimesSync(b, new Date(mtimeMs), new Date(mtimeMs)); } } };
const idOf = dir => { const stat = fs.lstatSync(dir, { bigint: true }); return { dev: String(stat.dev), ino: String(stat.ino) }; };
const GENERATION = 'a'.repeat(48), HOUR = 3600000, win = process.platform === 'win32';
const activeOf = root => { const generation = path.join(root, '.work-data', 'generations', GENERATION); return fs.existsSync(path.join(root, '.work-data', 'active-v1.json')) ? generation : root; };
const which = root => read(path.join(activeOf(root), 'config.json')), CURRENT = '{"which":"current"}', OLD = '{"which":"old"}';
const ctx = extra => ({ signal: new AbortController().signal, phase() {}, total() {}, progress() {}, set() {}, ...extra });

// `setup`: restored = the current data is in another folder; generation = below .work-data of the usual place.
function world(t, { setup = 'restored', explicit = false, desktop = false, legacy = false, works = true, oldWorks = true } = {}) {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 搬家-'))), user = path.join(dir, 'user'), usual = path.join(user, explicit ? 'fest' : '.ruyi-workbench'), past = Date.now() - HOUR; t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const w = { dir, user, usual, record: path.join(user, '.ruyi', 'boot-root-v1.json'), locked: new Map(), away: setup === 'restored', now: Date.now };
  if (setup === 'restored') {
    w.start = path.join(user, 'restored'); put(path.join(usual, 'config.json'), OLD, past - HOUR); put(path.join(usual, 'hyperlink', 'old.json'), '{}', past - HOUR); if (oldWorks) put(path.join(usual + '-components', 'old.wav'), 'old', past - HOUR);
    put(path.join(w.start, 'config.json'), CURRENT, past); put(path.join(w.start, 'sessions', 'chat.json'), 'chat', past); put(w.record, JSON.stringify({ base: w.start, baseIdentity: idOf(w.start) }));
  } else { w.start = usual; put(path.join(usual, '.work-data', 'active-v1.json'), JSON.stringify({ schema: 1, generation: 1, id: GENERATION, mode: 'plain', activeRoot: 'generations/' + GENERATION }), past); put(path.join(activeOf(usual), 'config.json'), CURRENT, past); put(path.join(activeOf(usual), 'sessions', 'chat.json'), 'chat', past); }
  if (works) put(path.join(w.start + '-components', 'song.wav'), 'song', past);
  // Which folder a start uses: like 00-boot.
  w.resolve = () => { if (explicit) return usual; const row = JSON.parse(read(w.record) || 'null'); if (row && fs.existsSync(row.base) && idOf(row.base).ino === row.baseIdentity.ino) return row.base; return usual; };
  const preference = { async inspect() { const row = JSON.parse(read(w.record) || 'null'); return row ? { present: true, value: row, receipt: row } : { present: false }; }, async write(value) { await fsp.mkdir(path.dirname(w.record), { recursive: true }); await fsp.writeFile(w.record + '.tmp', JSON.stringify(value)); await fsp.rename(w.record + '.tmp', w.record); return value; }, async remove() { await fsp.unlink(w.record); } };
  // A process: its own idea of the data folder, its own lease, its own folder locks. A killed one has none any more.
  // old: a folder of the former product name, which a start uses while the usual place is missing. beforeOwn: what happens elsewhere
  // just before this process takes locks.
  w.boot = ({ old = '' } = {}) => {
    const from = old || w.resolve(), me = { root: from, open: true }, lease = { resume() { me.open = true; } }, key = root => path.resolve(root).toLowerCase();
    const take = dirs => { if (dirs.some(root => w.locked.has(key(root)))) return null; for (const root of dirs) w.locked.set(key(root), me); return async () => { for (const root of dirs) w.locked.delete(key(root)); }; };
    me.end = () => { for (const [root, owner] of [...w.locked]) if (owner === me) w.locked.delete(root); return me; };
    me.api = DataHome.create({ home: user, now: () => w.now(), dataRoot: () => me.root, usual: () => old && me.root === old ? old : usual, next: () => usual, legacy: () => legacy || Boolean(old) && me.root === old, confirm: () => moved(), explicit: () => explicit ? 'RUYI_HOME' : '', works: () => me.root + '-components', preference, adopt: root => { me.root = root; }, flushLogs: async () => {}, desktop: () => desktop,
      settle: async (c, work) => { me.open = false; c.signal.addEventListener('abort', () => { me.open = true; }); try { return await work(lease); } catch (error) { me.open = true; throw error; } }, own: async dirs => { await me.beforeOwn?.(dirs); return take(dirs); }, place: async target => target,
      async converter(request) { assert.equal(request.lockHeld, true); me.requests = [...(me.requests || []), request]; copy(activeOf(me.root), request.to); let done = false; for (const root of [request.worksFrom, ...request.extra.map(root => root + '-components')]) if (fs.existsSync(root)) { copy(root, request.works); done = true; } for (const root of request.extra) if (fs.existsSync(path.join(root, 'hyperlink'))) copy(path.join(root, 'hyperlink'), path.join(request.to, 'hyperlink')); await me.duringCopy?.(request); return { worksTarget: done ? request.works : null, complete: me.complete }; } });
    const moved = () => { if (me.root === from && !old && !explicit && from !== usual && w.resolve() !== from) { me.end(); throw Object.assign(Error('moved'), { code: 'data_backup.place_changed' }); } };
    // Like the start of the server: finish what is open, take the lock of the data folder, look once more (00-boot confirmDataRoot).
    me.start = async () => { const result = await me.api.finishAtStart(); if (!take([me.root])) throw Object.assign(Error('in use'), { code: 'DATA_ROOT_IN_USE' }); moved(); await me.api.tidyAtStart(); return result; };
    return me;
  };
  w.serve = async () => { const me = w.boot(); me.result = await me.start(); return me; };
  return w;
}
// Flushing to the disk takes most of the time and changes nothing here: a killed process, not a power cut.
const open = fsp.open, real = { rename: fsp.rename, unlink: fsp.unlink, open: async (...args) => { const handle = await open(...args); handle.sync = async () => {}; return handle; }, writeFile: fsp.writeFile, mkdir: fsp.mkdir, copyFile: fsp.copyFile, utimes: fsp.utimes, rmdir: fsp.rmdir }, restore = () => Object.assign(fsp, real); restore(); test.after(() => { fsp.open = open; });
// Runs work until its disk call number `stop`, which never returns and does nothing: for the disk that is a killed process.
async function killedAt(stop, work, hit) {
  let count = 0, dead; const killed = new Promise(resolve => { dead = resolve; });
  for (const name of Object.keys(real)) fsp[name] = (...args) => { if (name === 'open' && !/^[wa]/.test(String(args[1]))) return real[name](...args); if (count >= stop) return new Promise(() => {}); if (hit && !hit(name, ...args)) return real[name](...args); if (++count === stop) { dead('killed'); return new Promise(() => {}); } return real[name](...args); };
  try { return await Promise.race([work().then(() => 'done', error => error), killed]); } finally { restore(); }
}
const names = w => fs.readdirSync(w.user).sort().join();

// The model: a kill at every step of a move, then a second kill, an older version, an open file.
const FULL = !!process.env.DATA_MOVE_FULL;
async function killModel(t, variants) {
  if (!FULL) variants = variants.slice(0, 1);
  // The first one has a clock that is two hours behind: no decision may hang on the time of a file.
  const session = (w, root, made) => { const n = made.length + 1, time = Date.now() + (n === 1 ? -2 * HOUR : 5000); put(path.join(activeOf(root), 'sessions', 'neu' + n + '.json'), 'chat ' + n, time); put(path.join(root + '-components', 'neu' + n + '.wav'), 'work ' + n, time); made.push(n); };
  const check = async (w, made, between, at) => {
    const me = await w.serve(), see = async tag => {
      assert.equal(which(me.root), CURRENT, at + tag + ': the data'); assert.equal(read(path.join(me.root + '-components', 'song.wav')), 'song', at + tag + ': the works'); assert.equal(read(path.join(activeOf(me.root), 'sessions', 'chat.json')), 'chat', at + tag);
      const shown = (await me.api.oldCopies()).map(row => row.path), somewhere = (rel, dirs) => dirs.some(dir => read(path.join(dir, rel)) !== null);
      for (const n of made) { const seen = [activeOf(me.root), ...(between.includes(n) ? shown : [])], works = [me.root + '-components', ...(between.includes(n) ? shown : [])]; assert.ok(somewhere('sessions/neu' + n + '.json', seen), at + tag + ': chat ' + n); assert.ok(somewhere('neu' + n + '.wav', works), at + tag + ': work ' + n); }
      const used = [me.root, me.root + '-components', w.usual, w.usual + '-components', ...shown]; for (const name of fs.readdirSync(w.user)) if (name !== '.ruyi') assert.ok(used.includes(path.join(w.user, name)), at + tag + ': nobody knows ' + name);
    };
    await see(''); const rows = (await me.api.oldCopies({ measure: true })).filter(row => row.removable).map(row => row.path); if (rows.length) await me.api.removeOld({ paths: rows }); await see(', old copies removed'); assert.ok(!fs.readdirSync(path.join(w.user, '.ruyi')).some(name => name.startsWith('data-move')), at + ': tidy'); me.end();
  };
  const seen = new Set(), picture = w => { const walk = (dir, rel) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? [rel + entry.name + '/', ...walk(path.join(dir, entry.name), rel + entry.name + '/')] : /\.tmp$/.test(entry.name) ? [] : [rel + entry.name]); return walk(w.user, '').join('|').replace(/incoming-[a-f0-9]{8}/g, 'incoming') + (read(path.join(w.user, '.ruyi', 'data-old-copies-v1.json')) || '').replace(/"(?:ino|dev|createdAt|path|from|to)": "[^"]*"/g, ''); };
  let runs = 0; for (const options of variants) for (let stop = 1; ; stop++) {
    const half = async () => { const w = world(t, options), me = await w.serve(), out = await killedAt(stop, () => me.api.bringHome({}, ctx())); if (out instanceof Error) throw out; me.end(); return { w, out }; }, at = JSON.stringify(options) + ' step ' + stop;
    const first = await half(), sign = JSON.stringify(options) + picture(first.w); if (first.out === 'done') { await check(first.w, [], [], at); break; } assert.ok(stop < 80, 'ends'); if (seen.has(sign)) continue; seen.add(sign);
    // The next start does its work, somebody works, and once more.
    { const { w } = first, made = [], me = await w.serve(); runs++; session(w, me.root, made); me.end(); await check(w, made, [], at + ', next start'); }
    // An older version, which does not know the journal, works before that. In the moment between two renames it opens an
    // empty folder; what is saved there is kept and shown.
    { const { w } = await half(), made = []; runs++; session(w, w.resolve(), made); const me = await w.serve(); session(w, me.root, made); me.end(); await check(w, made, [1], at + ', older version'); }
    // The next start is killed as well, at every step of its own. (All of it takes minutes: DATA_MOVE_FULL=1 after changes
    // to the exchange; otherwise the first variant, with every seventh step.)
    for (let again = FULL ? 1 : 1 + stop % 7; again < 60; again += FULL ? 1 : 7) { const { w } = await half(), made = [], me = w.boot(), out = await killedAt(again, () => me.start()); me.end(); if (out === 'done') break; if (out instanceof Error) throw out; const twice = sign + picture(w); if (seen.has(twice)) continue; seen.add(twice); runs++; const third = await w.serve(); session(w, third.root, made); third.end(); await check(w, made, [], at + ', second kill ' + again); }
    // A program has a file of the usual place open during the next start.
    if (win) { const { w } = await half(), made = [], file = [path.join(w.usual, 'config.json'), path.join(w.usual, '.work-data', 'active-v1.json')].find(name => fs.existsSync(name)); if (file) { runs++; const fd = fs.openSync(file, 'r'), me = w.boot(), out = await me.start().catch(error => error); if (out instanceof Error) assert.equal(out.code, 'data_backup.move_unfinished'); else session(w, me.root, made); fs.closeSync(fd); me.end(); await check(w, made, [], at + ', file open'); } }
  }
  assert.ok(runs > 20, 'runs: ' + runs); if (FULL) console.log('model: ' + runs + ' different runs');
}
module.exports = { test, assert, fs, fsp, path, DataHome, code, put, read, copy, idOf, HOUR, win, activeOf, which, CURRENT, OLD, ctx, world, real, restore, killedAt, names, killModel, GENERATION };
