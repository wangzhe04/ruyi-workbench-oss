'use strict';
// Switching and moving the data. Moving back is offered in the plain case only (no links, one disk, nobody else at work
// there). After a kill at any step the next start either finishes the exchange or takes everything back, the current data
// and works are always complete, and what somebody saved in between is never removed.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { loadDataBackup } = require('../lib/data-backup-modules');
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
  const w = { dir, user, usual, record: path.join(user, '.ruyi', 'boot-root-v1.json'), locked: new Map(), away: setup === 'restored' };
  if (setup === 'restored') {
    w.start = path.join(user, 'restored'); put(path.join(usual, 'config.json'), OLD, past - HOUR); put(path.join(usual, 'hyperlink', 'old.json'), '{}', past - HOUR); if (oldWorks) put(path.join(usual + '-components', 'old.wav'), 'old', past - HOUR);
    put(path.join(w.start, 'config.json'), CURRENT, past); put(path.join(w.start, 'sessions', 'chat.json'), 'chat', past); put(w.record, JSON.stringify({ base: w.start, baseIdentity: idOf(w.start) }));
  } else { w.start = usual; put(path.join(usual, '.work-data', 'active-v1.json'), JSON.stringify({ id: GENERATION, mode: 'plain' }), past); put(path.join(activeOf(usual), 'config.json'), CURRENT, past); put(path.join(activeOf(usual), 'sessions', 'chat.json'), 'chat', past); }
  if (works) put(path.join(w.start + '-components', 'song.wav'), 'song', past);
  // Which folder a start uses: like 00-boot.
  w.resolve = () => { if (explicit) return usual; const row = JSON.parse(read(w.record) || 'null'); if (row && fs.existsSync(row.base) && idOf(row.base).ino === row.baseIdentity.ino) return row.base; return usual; };
  const preference = { async inspect() { const row = JSON.parse(read(w.record) || 'null'); return row ? { present: true, value: row, receipt: row } : { present: false }; }, async write(value) { await fsp.mkdir(path.dirname(w.record), { recursive: true }); await fsp.writeFile(w.record + '.tmp', JSON.stringify(value)); await fsp.rename(w.record + '.tmp', w.record); return value; }, async remove() { await fsp.unlink(w.record); } };
  // A process: its own idea of the data folder, its own lease, its own folder locks. A killed one has none any more.
  w.boot = () => {
    const from = w.resolve(), me = { root: from, open: true }, lease = { resume() { me.open = true; } }, key = root => path.resolve(root).toLowerCase();
    const take = dirs => { if (dirs.some(root => w.locked.has(key(root)))) return null; for (const root of dirs) w.locked.set(key(root), me); return async () => { for (const root of dirs) w.locked.delete(key(root)); }; };
    me.end = () => { for (const [root, owner] of [...w.locked]) if (owner === me) w.locked.delete(root); return me; };
    me.api = DataHome.create({ home: user, now: Date.now, dataRoot: () => me.root, usual: () => usual, legacy: () => legacy, explicit: () => explicit ? 'RUYI_HOME' : '', works: () => me.root + '-components', preference, adopt: root => { me.root = root; }, flushLogs: async () => {}, desktop: () => desktop,
      settle: async (c, work) => { me.open = false; c.signal.addEventListener('abort', () => { me.open = true; }); try { return await work(lease); } catch (error) { me.open = true; throw error; } }, own: async dirs => take(dirs), place: async target => target,
      async converter(request) { assert.equal(request.lockHeld, true); me.requests = [...(me.requests || []), request]; copy(activeOf(me.root), request.to); let done = false; for (const root of [request.worksFrom, ...request.extra.map(root => root + '-components')]) if (fs.existsSync(root)) { copy(root, request.works); done = true; } for (const root of request.extra) if (fs.existsSync(path.join(root, 'hyperlink'))) copy(path.join(root, 'hyperlink'), path.join(request.to, 'hyperlink')); await me.duringCopy?.(request); return { worksTarget: done ? request.works : null, complete: me.complete }; } });
    // Like the start of the server: finish what is open, take the lock of the data folder, look once more (00-boot confirmDataRoot).
    me.start = async () => { const result = await me.api.finishAtStart(); if (!take([me.root])) throw Object.assign(Error('in use'), { code: 'DATA_ROOT_IN_USE' }); if (me.root === from && !explicit && from !== usual && w.resolve() !== from) { me.end(); throw Object.assign(Error('moved'), { code: 'data_backup.place_changed' }); } return result; };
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

test('moving back puts the current data into the usual place, takes the older works along and keeps every old copy', async t => {
  for (const setup of ['restored', 'generation']) {
    const w = world(t, { setup }), me = await w.serve(), result = await me.api.bringHome({}, ctx()); assert.equal(result.target, w.usual); assert.equal(which(w.usual), CURRENT); assert.equal(me.root, w.usual); assert.equal(me.open, false); assert.equal(me.api.restart().reason, 'moved'); assert.ok(me.api.takeLease());
    assert.equal(read(w.record), null); assert.deepEqual(fs.readdirSync(path.join(w.user, '.ruyi')), ['data-old-copies-v1.json']); assert.equal(read(path.join(w.usual + '-components', 'song.wav')), 'song'); if (w.away) { assert.equal(read(path.join(w.usual + '-components', 'old.wav')), 'old'); assert.ok(fs.existsSync(path.join(w.usual, 'hyperlink', 'old.json'))); }
    await assert.rejects(w.serve(), error => error.code === 'DATA_ROOT_IN_USE', 'nobody starts there before this program has ended'); me.end();
    const next = await w.serve(); assert.equal(next.result, null); assert.ok((await next.api.where()).atHome); assert.ok((await next.api.oldCopies()).every(row => !row.removable && row.why === 'unmeasured')); const rows = await next.api.oldCopies({ measure: true }); assert.equal(rows.length, w.away ? 4 : 2); assert.ok(rows.every(row => row.removable && row.bytes > 0), JSON.stringify(rows));
    await assert.rejects(next.api.bringHome({}, ctx()), code('already_home'));
  }
});

test('after a kill at any step, also of the following start, data and works are complete and nothing is lost', async t => {
  const session = (w, root, made) => { const n = made.length + 1; put(path.join(activeOf(root), 'sessions', 'neu' + n + '.json'), 'chat ' + n, Date.now() + 5000); put(path.join(root + '-components', 'neu' + n + '.wav'), 'work ' + n, Date.now() + 5000); made.push(n); };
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
  let runs = 0; for (const options of [{ setup: 'restored' }, { setup: 'restored', oldWorks: false }, { setup: 'generation' }, { setup: 'generation', explicit: true }]) for (let stop = 1; ; stop++) {
    const half = async () => { const w = world(t, options), me = await w.serve(), out = await killedAt(stop, () => me.api.bringHome({}, ctx())); if (out instanceof Error) throw out; me.end(); return { w, out }; }, at = JSON.stringify(options) + ' step ' + stop;
    const first = await half(), sign = JSON.stringify(options) + picture(first.w); if (first.out === 'done') { await check(first.w, [], [], at); break; } assert.ok(stop < 80, 'ends'); if (seen.has(sign)) continue; seen.add(sign);
    // The next start does its work, somebody works, and once more.
    { const { w } = first, made = [], me = await w.serve(); runs++; session(w, me.root, made); me.end(); await check(w, made, [], at + ', next start'); }
    // An older version, which does not know the journal, works before that. In the moment between two renames it opens an
    // empty folder; what is saved there is kept and shown.
    { const { w } = await half(), made = []; runs++; session(w, w.resolve(), made); const me = await w.serve(); session(w, me.root, made); me.end(); await check(w, made, [1], at + ', older version'); }
    // The next start is killed as well, at every step of its own. (All of it takes minutes: DATA_MOVE_FULL=1 after changes
    // to the exchange; every third step otherwise.)
    for (let again = process.env.DATA_MOVE_FULL ? 1 : 1 + stop % 3; again < 60; again += process.env.DATA_MOVE_FULL ? 1 : 3) { const { w } = await half(), made = [], me = w.boot(), out = await killedAt(again, () => me.start()); me.end(); if (out === 'done') break; if (out instanceof Error) throw out; const twice = sign + picture(w); if (seen.has(twice)) continue; seen.add(twice); runs++; const third = await w.serve(); session(w, third.root, made); third.end(); await check(w, made, [], at + ', second kill ' + again); }
    // A program has a file of the usual place open during the next start.
    if (win) { const { w } = await half(), made = [], file = [path.join(w.usual, 'config.json'), path.join(w.usual, '.work-data', 'active-v1.json')].find(name => fs.existsSync(name)); if (file) { runs++; const fd = fs.openSync(file, 'r'), me = w.boot(), out = await me.start().catch(error => error); if (out instanceof Error) assert.equal(out.code, 'data_backup.move_unfinished'); else session(w, me.root, made); fs.closeSync(fd); me.end(); await check(w, made, [], at + ', file open'); } }
  }
  assert.ok(runs > 60, 'runs: ' + runs); if (process.env.DATA_MOVE_FULL) console.log('model: ' + runs + ' different runs');
});

test('it refuses, before anything is changed, whatever is not the plain case, and names the reason', { skip: !win }, async t => {
  const far = w => { const dir = path.join(w.dir, 'platte F'); fs.mkdirSync(dir, { recursive: true }); return dir; }, link = (w, from, name) => { const to = path.join(far(w), name); if (fs.existsSync(from)) fs.renameSync(from, to); else fs.mkdirSync(to); fs.symlinkSync(to, from, 'junction'); return to; };
  const cases = [
    ['the usual place is a link', 'move_link', w => link(w, w.usual, 'Ruyi')], ['its works are a link', 'move_link', w => link(w, w.usual + '-components', 'Werke')], ['the works of the data are a link', 'move_link', w => link(w, w.start + '-components', 'Werke')], ['the data is a link', 'move_link', w => link(w, w.start, 'Daten')],
    ['the linked disk is away', 'move_link', w => { const to = link(w, w.start + '-components', 'Werke'); fs.renameSync(to, to + ' weg'); }],
    ['a link inside the data', 'move_links_inside', w => link(w, path.join(w.start, 'uploads'), 'up')], ['a link inside the works', 'move_links_inside', w => link(w, path.join(w.start + '-components', 'voice'), 'v')], ['a dead link inside the data', 'move_links_inside', w => { const to = link(w, path.join(w.start, 'uploads'), 'up'); fs.renameSync(to, to + ' weg'); }], ['a link in what is taken along from the usual place', 'move_links_inside', w => link(w, path.join(w.usual, 'agent-worktrees'), 'trees')],
    ['another Ruyi works in the usual place', 'move_in_use', w => { w.locked.set(w.usual.toLowerCase(), 'another'); }],
  ];
  for (const [name, reason, change] of cases) { const w = world(t); change(w); const before = names(w), me = w.boot(); me.root = w.start; await assert.rejects(me.api.bringHome({}, ctx()), error => { assert.ok(error.params.path, name); assert.equal(error.params.encrypted, false); return code(reason)(error); }, name); assert.equal(names(w), before, name); assert.equal(me.open, true); assert.ok(!me.requests, name + ': nothing was copied'); const place = await me.api.where(); if (reason === 'move_link') assert.equal(place.obstacle.code, 'data_backup.move_link', 'the page knows it before'); }
  for (const [options, reason] of [[{ legacy: true, setup: 'generation' }, 'move_legacy'], [{ setup: 'generation', explicit: true, desktop: true }, 'move_window']]) { const me = world(t, options).boot(); assert.equal((await me.api.where()).obstacle.code, 'data_backup.' + reason); await assert.rejects(me.api.bringHome({}, ctx()), code(reason)); }
  // Links in what stays behind in the old folder of the usual place do not matter.
  const w = world(t); link(w, path.join(w.usual, 'skills'), 'skills'); await (await w.serve()).api.bringHome({}, ctx()); assert.equal(which(w.usual), CURRENT);
});

test('a second disk is an obstacle: simulated by another volume number', async t => {
  const w = world(t), me = w.boot(), lstat = fsp.lstat; t.after(() => { fsp.lstat = lstat; }); fsp.lstat = async (file, ...rest) => { const stat = await lstat(file, ...rest); if (String(file).startsWith(w.start)) Object.defineProperty(stat, 'dev', { value: 77n }); return stat; };
  assert.equal((await me.api.where()).obstacle.code, 'data_backup.move_volume'); await assert.rejects(me.api.bringHome({}, ctx()), code('move_volume')); fsp.lstat = lstat;
});

test('while it moves nobody else can start in the copy or in the usual place, until the end or the complete undo', async t => {
  const w = world(t), me = await w.serve(); let seen = null; me.duringCopy = async request => { seen = [w.locked.get(w.usual.toLowerCase()) === me, w.locked.get(request.to.toLowerCase()) === me]; throw Object.assign(Error('x'), { code: 'converter.source_changed' }); };
  await assert.rejects(me.api.bringHome({}, ctx())); assert.deepEqual(seen, [true, true]); assert.equal(w.locked.size, 1, 'only its own folder again'); me.duringCopy = null; await me.api.bringHome({}, ctx()); assert.ok(w.locked.has(w.usual.toLowerCase()) && w.locked.size === 3);
});

test('two starts after a kill: one finishes, the other does not run on the former folder', async t => {
  const w = world(t), me = await w.serve(); await killedAt(1, () => me.api.bringHome({}, ctx()), (name, from, to) => name === 'rename' && to === w.usual); me.end();
  const slow = w.boot(), quick = await w.serve(); assert.equal(quick.result.finished, true); assert.equal(quick.root, w.usual); await assert.rejects(slow.start(), error => ['DATA_ROOT_IN_USE', 'data_backup.place_changed'].includes(error.code)); quick.end(); await assert.rejects(slow.start(), code('place_changed')); assert.equal(which((await w.serve()).root), CURRENT);
});

test('a copy that somebody deleted between two renames: the former folder comes back, nothing empty is opened', async t => {
  for (const setup of ['restored', 'generation']) for (const step of ['before the first rename', 'between the two renames of the data']) {
    const w = world(t, { setup }), me = await w.serve(); await killedAt(1, () => me.api.bringHome({}, ctx()), (name, from, to) => name === 'rename' && (step.startsWith('between') ? to === w.usual : /-old-\d/.test(to))); me.end(); for (const name of fs.readdirSync(w.user)) if (/\.incoming-[a-f0-9]{8}$/.test(name)) fs.rmSync(path.join(w.user, name), { recursive: true });
    const next = await w.serve(); assert.deepEqual(next.result, { cancelled: true }, setup + step); assert.equal(which(next.root), CURRENT, setup + step); assert.equal(next.api.notice().kind, 'move-cancelled'); assert.equal(read(path.join(next.root + '-components', 'song.wav')), 'song'); if (w.away) assert.equal(which(w.usual), OLD); next.end(); const third = await w.serve(); assert.equal(third.result, null); await third.api.bringHome({}, ctx()); assert.equal(which(w.usual), CURRENT);
  }
});

test('a folder that some program has open undoes everything and opens the interface again', { skip: !win }, async t => {
  for (const [setup, blocked] of [['restored', 'config.json'], ['restored', 'old.wav'], ['generation', '.work-data/active-v1.json'], ['generation', 'song.wav']]) {
    const w = world(t, { setup }), me = await w.serve(), fd = fs.openSync(blocked.endsWith('.wav') ? path.join(w.usual + '-components', blocked) : path.join(w.usual, ...blocked.split('/')), 'r'), before = names(w);
    await assert.rejects(me.api.bringHome({}, ctx()), code('folder_busy')); fs.closeSync(fd); const bare = list => list.split(',').filter(name => name !== '.ruyi').join(); assert.equal(bare(names(w)), bare(before), setup + blocked); assert.equal(which(me.root), CURRENT); assert.equal(me.root, w.start); assert.equal(me.open, true); assert.equal(me.api.restart(), null); assert.equal(w.resolve(), w.start); assert.equal(w.locked.size, 1);
    await me.api.bringHome({}, ctx()); assert.equal(which(w.usual), CURRENT);
  }
});

test('a journal or list that cannot be written changes nothing', async t => {
  for (const what of [/data-move-[a-f0-9]+\.json\.\d+\./]) { const w = world(t), me = await w.serve(), before = names(w); fsp.open = async (file, ...rest) => { if (what.test(String(file))) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return real.open(file, ...rest); }; await assert.rejects(me.api.bringHome({}, ctx()), code('disk_full')); restore(); assert.equal(names(w), before); assert.equal(which(w.resolve()), CURRENT); assert.equal(me.open, true); assert.equal(w.locked.size, 1); }
  // A list that cannot be written after the exchange is made up for by the next start.
  const w = world(t), me = await w.serve(); fsp.open = async (file, ...rest) => { if (/data-old-copies/.test(String(file))) throw Object.assign(Error('full'), { code: 'ENOSPC' }); return real.open(file, ...rest); }; assert.equal((await me.api.bringHome({}, ctx())).target, w.usual); restore(); me.end(); const next = await w.serve(); assert.equal(next.result?.finished ?? true, true); assert.equal(which(next.root), CURRENT); assert.equal((await next.api.oldCopies()).length, 4);
});

test('a cancel before the last step undoes everything; the last step says that it is one', async t => {
  const w = world(t), me = await w.serve(), stop = new AbortController(), phases = [], before = names(w); me.duringCopy = async () => stop.abort(Object.assign(new Error('x'), { name: 'AbortError' }));
  await assert.rejects(me.api.bringHome({}, ctx({ signal: stop.signal, phase: name => { phases.push(name); } })), error => error.name === 'AbortError'); assert.equal(names(w), before); assert.ok(!phases.includes('exchanging')); assert.equal(w.locked.size, 1); me.duringCopy = null; await me.api.bringHome({}, ctx({ phase: name => { phases.push(name); } })); assert.equal(phases.at(-1), 'exchanging');
});

test('works that a component finishes late are taken along by the program that has them now, also when a move is taken back', async t => {
  for (const [setup, explicit] of [['restored', false], ['generation', false], ['generation', true]]) {
    const w = world(t, { setup, explicit }), me = await w.serve(); await me.api.bringHome({}, ctx()); const old = w.away ? w.start + '-components' : path.join(w.user, fs.readdirSync(w.user).find(name => name.includes('components-old-'))); put(path.join(old, 'voice', 'fertig.wav'), 'finished late'); me.end();
    // Another Ruyi of the user starts before the restart; it has other works.
    const second = path.join(w.user, 'zweites'); put(path.join(second, 'config.json'), '{}'); const other = DataHome.create({ home: w.user, now: Date.now, dataRoot: () => second, usual: () => second, legacy: () => false, explicit: () => 'RUYI_HOME', works: () => second + '-components', preference: { inspect: async () => ({ present: false }) }, adopt() {}, own: async () => async () => {}, desktop: () => false }); await other.finishAtStart(); assert.equal((await other.oldCopies({ measure: true })).find(row => row.path === old).removable, false);
    const next = await w.serve(); assert.equal(read(path.join(w.usual + '-components', 'voice', 'fertig.wav')), 'finished late'); assert.equal(read(path.join(w.usual + '-components', 'song.wav')), 'song'); assert.equal((await next.api.oldCopies({ measure: true })).find(row => row.path === old).removable, true);
  }
  // Written after the last look of the converter, then killed between works and data; an older version makes the next start take it back.
  const w = world(t, { setup: 'generation', explicit: true }), me = await w.serve(); me.duringCopy = async () => { put(path.join(w.usual + '-components', 'late.wav'), 'late'); }; await killedAt(1, () => me.api.bringHome({}, ctx()), (name, from, to) => name === 'rename' && /-old-\d/.test(to) && !/components/.test(to)); me.end();
  put(path.join(w.usual, '.work-data', 'generations', GENERATION, 'sessions', 'neu.json'), 'older version', Date.now() + 5000); put(path.join(w.usual + '-components', 'zwischen.wav'), 'older version', Date.now() + 5000); const next = await w.serve(); assert.deepEqual(next.result, { cancelled: true }); for (const name of ['late.wav', 'song.wav', 'zwischen.wav']) assert.ok(read(path.join(w.usual + '-components', name)), name); assert.equal(read(path.join(activeOf(w.usual), 'sessions', 'neu.json')), 'older version');
});

test('a locked late work is taken along later; what the user deleted meanwhile stays deleted', { skip: !win }, async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const old = w.start + '-components', works = w.usual + '-components'; put(path.join(old, 'eins.wav'), 'late one'); put(path.join(old, 'zwei.wav'), 'late two');
  const lock = require('node:child_process').spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f=[IO.File]::Open($env:F,'Open','ReadWrite','None');'offen';[void][Console]::In.ReadLine();$f.Close()"], { env: { ...process.env, F: path.join(old, 'zwei.wav') }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); await new Promise(resolve => lock.stdout.once('data', resolve));
  const next = await w.serve(); assert.equal(read(path.join(works, 'eins.wav')), 'late one'); assert.equal(read(path.join(works, 'zwei.wav')), null); next.end(); fs.rmSync(path.join(works, 'eins.wav')); lock.stdin.end('\n'); await new Promise(resolve => lock.once('close', resolve)); await w.serve(); assert.equal(read(path.join(works, 'zwei.wav')), 'late two'); assert.equal(read(path.join(works, 'eins.wav')), null, 'deleted by the user');
});

test('switching writes the start record, locks the new folder, can be undone, and is not possible with a fixed place', async t => {
  const w = world(t), other = path.join(w.user, 'zweite'); put(path.join(other, 'config.json'), '{"which":"other"}'); const me = await w.serve(); await me.api.switchTo({ target: other }, ctx()); assert.equal(w.resolve(), other); assert.equal(me.open, false); assert.ok(w.locked.has(other.toLowerCase())); await assert.rejects(me.api.bringHome({}, ctx()), code('restart_first'));
  await me.api.undoSwitch(); assert.equal(w.resolve(), w.start); assert.equal(me.open, true); assert.equal(w.locked.size, 1); assert.deepEqual(await me.api.oldCopies(), []); await assert.rejects(me.api.undoSwitch(), code('nothing_to_undo')); w.locked.set(other.toLowerCase(), 'another'); await assert.rejects(me.api.switchTo({ target: other }, ctx()), code('folder_in_use')); w.locked.delete(other.toLowerCase());
  await assert.rejects(me.api.switchTo({ target: path.join(w.user, 'gibt es nicht') }, ctx()), code('target_invalid')); fs.mkdirSync(path.join(w.user, 'leer')); await assert.rejects(me.api.switchTo({ target: path.join(w.user, 'leer') }, ctx()), code('target_invalid')); await assert.rejects((await world(t, { setup: 'generation', explicit: true }).serve()).api.switchTo({ target: other }, ctx()), code('place_is_set'));
  // The writer of the start record reports an error although the record is there.
  let once = true; fsp.rename = async (from, to) => { await real.rename(from, to); if (once && to === w.record) { once = false; throw Object.assign(Error('late'), { code: 'EIO' }); } }; await assert.rejects(me.api.switchTo({ target: other }, ctx())); restore(); assert.equal(w.resolve(), w.start); assert.equal(me.open, true); assert.equal(w.locked.size, 1);
});

test('converting into a new folder works where moving does not, and a result with gaps keeps the former folder', async t => {
  const w = world(t, { setup: 'generation' }), me = await w.serve(), target = path.join(w.user, 'neu'); me.complete = false; assert.equal((await me.api.convertTo({ target }, ctx())).target, target); assert.equal(w.resolve(), target); me.end(); const next = await w.serve(); assert.equal(next.root, target); assert.equal(which(target), CURRENT);
  const rows = await next.api.oldCopies({ measure: true }); assert.ok(rows.length && rows.every(row => !row.removable && row.why === 'kind' && row.reason === 'gaps'), JSON.stringify(rows)); const v = world(t, { setup: 'generation' }), two = await v.serve(); two.complete = false; await two.api.bringHome({}, ctx()); two.end(); assert.ok((await (await v.serve()).api.oldCopies({ measure: true })).filter(row => !/components/.test(row.path)).every(row => row.reason === 'gaps' && !row.removable));
});

test('only what this program replaced can be removed, and only while it holds nothing newer than the data in use', async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), list = () => next.api.oldCopies({ measure: true }), row = async dir => (await list()).find(item => item.path === dir), aside = (await list()).find(item => /workbench-old/.test(item.path)).path;
  assert.equal((await row(aside)).removable, true); put(path.join(aside, 'logs', 'x.ndjson'), 'log', Date.now() + 60000); assert.equal((await row(aside)).removable, true, 'what a program writes by itself does not count');
  // Somebody (RUYI_HOME) worked in it after it was replaced.
  put(path.join(aside, 'sessions', 'später.json'), 'x', Date.now() + 60000); { const item = await row(aside); assert.deepEqual([item.removable, item.why, item.only], [false, 'only', { count: 1, example: 'sessions/später.json' }]); } await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_not_removable')); fs.rmSync(path.join(aside, 'sessions'), { recursive: true });
  // After going back to an older backup, the former data holds the newer chats.
  const older = path.join(w.user, 'altes Backup'); put(path.join(older, 'config.json'), '{"which":"backup"}'); put(path.join(older, 'sessions', 'chat.json'), 'old chat', Date.now() - 48 * HOUR); await next.api.switchTo({ target: older }, ctx()); next.end(); const then = await w.serve(); assert.equal(then.root, older); const former = async () => (await then.api.oldCopies({ measure: true })).find(item => item.path === w.usual); assert.equal((await former())?.removable ?? false, false);
  // Restored, unfinished and unknown folders are shown with their path, never offered.
  const restored = path.join(w.user, 'nur wiederhergestellt'); put(path.join(restored, 'config.json'), '{}', Date.now() - HOUR); await then.api.noteRestored([restored]); fs.mkdirSync(w.usual + '.incoming-0123abcd.incomplete'); then.end(); const last = await w.serve(), rows = await last.api.oldCopies({ measure: true }); for (const [dir, reason] of [[restored, 'restored'], [w.usual + '.incoming-0123abcd.incomplete', 'unfinished']]) { const item = rows.find(one => one.path === dir); assert.deepEqual([item.reason, item.removable, item.why], [reason, false, 'kind']); await assert.rejects(last.api.removeOld({ paths: [dir] }), code('old_copy_not_removable')); }
});

test('a chat that only an old copy has keeps it, however new the present data is; what the user deleted does not', async t => {
  // The usual place has a chat that was written there while the restored data was in use elsewhere.
  const w = world(t); put(path.join(w.usual, 'sessions', 'nur hier.json'), 'only here', Date.now() - HOUR / 2); const me = await w.serve(); put(path.join(w.start, 'sessions', 'spät.json'), 'later', Date.now() - 60000); await me.api.bringHome({}, ctx()); me.end();
  const next = await w.serve(), at = async name => (await next.api.oldCopies({ measure: true })).find(item => name.test(item.path)), aside = await at(/workbench-old/); assert.deepEqual([aside.removable, aside.why, aside.only], [false, 'only', { count: 1, example: 'sessions/nur hier.json' }]); await assert.rejects(next.api.removeOld({ paths: [aside.path] }), code('old_copy_not_removable'));
  // The former data went into the present one completely: a chat that is missing now was deleted by the user.
  fs.rmSync(path.join(w.usual, 'sessions', 'spät.json')); assert.equal((await at(/restored$/)).removable, true); put(path.join(w.start, 'sessions', 'danach.json'), 'x', Date.now() + 60000); assert.equal((await at(/restored$/)).why, 'only'); fs.rmSync(path.join(w.start, 'sessions', 'danach.json'));
  // After a switch to other data that is no longer true: now it is compared file by file.
  const other = path.join(w.user, 'altes Backup'); put(path.join(other, 'config.json'), '{"which":"backup"}'); put(path.join(other, 'sessions', 'neu.json'), 'x', Date.now() + HOUR); await next.api.switchTo({ target: other }, ctx()); next.end(); const then = await w.serve(), rows = await then.api.oldCopies({ measure: true }); assert.equal(rows.find(item => item.path === w.start).why, 'only');
  // And if that data is moved home, what went into it is in the new place.
  await then.api.bringHome({}, ctx()); then.end(); const last = await w.serve(), after = await last.api.oldCopies({ measure: true }); assert.equal(after.find(item => item.path === other).removable, true); assert.equal(after.find(item => item.path === w.start).removable, false);
});

test('what is known about a folder is not overwritten by a guess from its name', async t => {
  const w = world(t), copyDir = w.usual + '.incoming-0123abcd'; put(path.join(copyDir, 'config.json'), '{}', Date.now() - HOUR); put(path.join(w.start, 'x'), 'x'); put(w.record, JSON.stringify({ base: copyDir, baseIdentity: idOf(copyDir) })); const me = await w.serve(); assert.equal(me.root, copyDir); await me.api.switchTo({ target: w.start }, ctx()); me.end(); assert.equal((await (await w.serve()).api.oldCopies()).find(row => row.path === copyDir).reason, 'switched');
});

test('removing takes exactly the recorded folders, never one in use, replaced, needed by a link or named by one', { skip: !win }, async t => {
  const w = world(t), me = await w.serve(); await me.api.bringHome({}, ctx()); me.end(); const next = await w.serve(), aside = (await next.api.oldCopies()).find(row => /workbench-old/.test(row.path)).path;
  for (const paths of [[w.usual], [w.user], [path.join(aside, 'hyperlink')], [], ['relative']]) await assert.rejects(next.api.removeOld({ paths }), error => /^data_backup\.(old_copy_not_removable|nothing_chosen)$/.test(error.code));
  // The present data uses the copy through a link, or a link of it only leads through the copy.
  fs.symlinkSync(path.join(aside, 'hyperlink'), path.join(w.usual, 'uploads'), 'junction'); await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_linked')); fs.rmdirSync(path.join(w.usual, 'uploads')); const far = path.join(w.dir, 'platte F'); put(path.join(far, 'x.txt'), 'x'); fs.symlinkSync(far, path.join(aside, 'durch'), 'junction'); fs.symlinkSync(path.join(aside, 'durch'), path.join(w.usual, 'skills'), 'junction'); await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_linked')); fs.rmdirSync(path.join(w.usual, 'skills'));
  w.locked.set(aside.toLowerCase(), 'another'); await assert.rejects(next.api.removeOld({ paths: [aside] }), code('old_copy_not_removable')); w.locked.delete(aside.toLowerCase()); await next.api.removeOld({ paths: [aside] }); assert.ok(!fs.existsSync(aside)); assert.equal(read(path.join(far, 'x.txt')), 'x', 'a link inside is not followed');
  fs.renameSync(w.start, w.start + '2'); put(path.join(w.start, 'neu.txt'), 'x'); const row = (await next.api.oldCopies({ measure: true })).find(item => item.path === w.start); assert.deepEqual([row.removable, row.why, row.changed], [false, 'changed', true]); put(w.record, JSON.stringify({ base: w.start + '-components', baseIdentity: idOf(w.start + '-components') })); assert.equal((await next.api.oldCopies({ measure: true })).find(item => item.path === w.start + '-components').why, 'held', 'the next start would open it');
});

test('files that chats name below a former place are found below the present one', async t => {
  const w = world(t), me = w.boot(); put(path.join(w.start, 'data-origin-v1.json'), JSON.stringify({ roots: ['C:\\Früher\\data', path.join(w.dir, 'weg')] })); put(path.join(w.start, 'uploads', 'file_1', 'bild.png'), 'p'); const here = path.join(w.start, 'uploads', 'file_1', 'bild.png');
  assert.equal(await me.api.current('C:\\Früher\\data\\uploads\\file_1\\bild.png'), here); assert.equal(await me.api.current('C:\\Früher\\data\\.work-data\\generations\\' + 'b'.repeat(48) + '\\uploads\\file_1\\bild.png'), here); for (const other of ['C:\\Früher\\data\\config.json', 'C:\\Anderes\\uploads\\file_1\\bild.png', 'C:\\Früher\\data\\uploads\\..\\config.json']) assert.equal(await me.api.current(other), null);
});
