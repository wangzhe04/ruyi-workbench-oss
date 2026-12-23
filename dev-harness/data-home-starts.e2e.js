'use strict';
// Several starts around a move of the data, with real servers. After a kill two starts at the same moment, a second Ruyi
// during the exchange, a Ruyi that already works in the usual place, a copy that somebody deleted: whoever runs shows
// the user's chats, and nobody works in an empty folder or in a folder that is about to go away.
require('./lib/self-isolate-home');
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process');
const { createRunner } = require('./lib/harness'), { home, serve, job, sleep } = require('./lib/data-backup-server'), { releaseEnvironment } = require('./lib/release-checks');
const { loadDataBackup } = require('./lib/data-backup-modules'), converter = require('../ruyi-workbench/converter/convert.cjs');
const t = createRunner('DATA HOME STARTS'), { ok } = t, CHAT = 'mein echtes Gespräch';

// A process of its own: the folder that the start record names goes away after the program has read the record.
if (process.argv[2] === '--late') {
  const app = require('./lib/server-internals').loadServerInternals(['ensureDirs', 'confirmDataRoot']), dir = process.argv[3], codes = [];
  (async () => { app.confirmDataRoot(); fs.renameSync(dir, dir + ' weg'); await app.ensureDirs().catch(error => codes.push(error.code)); try { app.confirmDataRoot(); } catch (error) { codes.push(error.code, error.ruyiStartErrorKind); } process.stdout.write('\nLATE=' + JSON.stringify({ codes, made: fs.existsSync(dir) })); process.exit(0); })().catch(error => { process.stdout.write('\nLATE=' + JSON.stringify({ error: error.stack })); process.exit(0); }); return;
}
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }, read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
const conf = name => JSON.stringify({ locale: 'zh-CN', providers: [{ id: name, name, baseUrl: 'https://' + name + '.invalid/v1', apiKey: 'test-' + name, model: 'm' }] });
const recordOf = place => path.join(place.user, '.ruyi', 'boot-root-v1.json'), idOf = dir => { const stat = fs.lstatSync(dir, { bigint: true }); return { dev: String(stat.dev), ino: String(stat.ino) }; };
const record = root => JSON.stringify({ schema: 1, kind: 'restored-boot-root', base: root, baseIdentity: idOf(root), authority: { generation: 0, id: null, mode: 'plain', sha256: null }, resultId: crypto.randomBytes(24).toString('hex'), resultSha256: crypto.createHash('sha256').update(root).digest('hex'), createdAt: new Date().toISOString() });
const titles = async rt => (await rt.call('GET', '/api/sessions')).value.sessions.map(row => row.title);

(async () => {
  const places = [], servers = []; const up = async (place, options) => { const rt = await serve(place, options); servers.push(rt); return rt; }, down = async () => { for (const rt of servers.splice(0)) if (rt.child.exitCode === null) await rt.stop().catch(() => {}); };
  // Restored data in use, with a chat of the real program, and older data in the usual place.
  const make = async () => {
    const place = home('ruyi 搬家 e2e-'); place.dir = fs.realpathSync.native(place.dir); place.user = path.join(place.dir, 'user'); place.usual = path.join(place.user, '.ruyi-workbench'); places.push(place); place.restored = path.join(place.user, 'restored');
    put(path.join(place.usual, 'config.json'), conf('alt')); put(path.join(place.usual + '-components', 'alt.wav'), 'old'); put(path.join(place.restored, 'config.json'), conf('neu')); put(path.join(place.restored + '-components', 'neu.wav'), 'new'); put(recordOf(place), record(place.restored));
    const rt = await up(place); await rt.call('POST', '/api/sessions', { title: CHAT }); await sleep(400); await rt.stop(); return place;
  };
  // The disk as a kill during the exchange leaves it, made by the real modules and the real converter in this process.
  const killed = async (place, step) => {
    fs.rmSync(path.join(place.restored, 'runtime.json'), { force: true }); const { DataHome } = loadDataBackup(['DataHome']), file = recordOf(place), real = fsp.rename; let root = place.restored, dead; const gone = new Promise(resolve => { dead = resolve; }), stop = () => { dead('killed'); return new Promise(() => {}); };
    const preference = { async inspect() { const row = JSON.parse(read(file) || 'null'); return row ? { present: true, value: row, receipt: row } : { present: false }; }, async write() { throw Error('a move writes no start record'); }, async remove() { if (step === 'record') return stop(); await fsp.unlink(file); } };
    const api = DataHome.create({ home: place.user, now: Date.now, dataRoot: () => root, usual: () => place.usual, legacy: () => false, explicit: () => '', works: () => root + '-components', preference, adopt: value => { root = value; }, flushLogs: async () => {}, desktop: () => false, settle: async (c, work) => work({ resume() {} }), own: async () => async () => {}, place: async value => value, converter: async request => converter.run(request) });
    fsp.rename = async (from, to) => (step === 'first' && /-old-\d/.test(to) || step === 'between' && to === place.usual) ? stop() : real(from, to);
    try { return await Promise.race([api.bringHome({}, { signal: new AbortController().signal, phase() {}, total() {}, progress() {}, set() {} }).then(() => 'done'), gone]); } finally { fsp.rename = real; }
  };
  const works = root => fs.existsSync(path.join(root + '-components', 'neu.wav')), known = place => fs.readdirSync(place.user).filter(name => /incoming/.test(name));
  try {
    { const place = await make(), env = { ...releaseEnvironment(place.user, place.usual) }; delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME; const out = cp.spawnSync(process.execPath, [__filename, '--late', place.restored], { env, encoding: 'utf8', windowsHide: true }), late = JSON.parse(/LATE=(.*)$/.exec(out.stdout)?.[1] || '{}');
      ok(late.made === false && JSON.stringify(late.codes) === '["data_backup.place_changed","data_backup.place_changed","data-dir-owned"]', 'A1 a folder that the start record named and that is gone is never made again: ' + JSON.stringify(late) + out.stderr.slice(-300)); }
    for (const [step, delay] of [['first', 0], ['between', 0], ['between', 250], ['record', 0], ['record', 600]]) {
      const place = await make(), out = await killed(place, step), both = await Promise.all([0, delay].map(async ms => { await sleep(ms); return up(place).catch(error => ({ refused: error.output })); })), runs = both.filter(row => row.call), where = runs[0]?.data;
      const fine = out === 'killed' && runs.length === 1 && [place.usual, place.restored].includes(where) && (await titles(runs[0])).includes(CHAT) && works(where) && !known(place).length && both.filter(row => row.refused).every(row => /正在使用|already|刚刚换了位置/.test(row.refused));
      ok(fine, `B ${step}, ${delay} ms: one of two starts runs, with the chats, the other one says why not: ${out} ${runs.map(row => path.basename(row.data))} ${both.filter(row => row.refused).map(row => row.refused.split('\n').filter(line => /正在使用|already|刚刚换了位置/.test(line)).join(' ').slice(0, 160) || row.refused.slice(-500))} ${known(place)}`); await down();
      const again = await up(place); ok(again.data === place.usual && (await titles(again)).includes(CHAT) && works(place.usual), `B ${step}, ${delay} ms: the start after that is in the usual place: ` + path.basename(again.data)); await down();
    }
    { // The restored data lies on a disk that is away, so a first Ruyi works in the usual place. The disk comes back, a second one moves home.
      const place = await make(), away = place.restored + ' weg'; for (const name of ['', '-components']) fs.renameSync(place.restored + name, away + name); const one = await up(place); await one.call('POST', '/api/sessions', { title: 'geschrieben, während die Platte weg war' }); for (const name of ['', '-components']) fs.renameSync(away + name, place.restored + name);
      const two = await up(place); ok(one.data === place.usual && two.data === place.restored, 'C1 two Ruyi work in two folders'); const before = fs.readdirSync(place.user).sort().join(), moved = await job(two, { kind: 'home' });
      ok(moved.error?.code === 'data_backup.move_in_use' && fs.readdirSync(place.user).sort().join() === before, 'C2 the move is refused while the other one works in the usual place, and nothing is changed: ' + JSON.stringify(moved.error)); ok((await titles(one)).includes('geschrieben, während die Platte weg war') && (await two.call('POST', '/api/sessions', { title: 'weiter' })).status === 200, 'C3 both work on');
      await one.stop(); const later = await job(two, { kind: 'home' }); ok(later.state === 'done', 'C4 it moves when the other one has ended: ' + JSON.stringify(later.error)); const third = await serve(place).then(rt => { servers.push(rt); return rt.data; }, error => /正在使用|already/.test(error.output) ? 'refused' : error.output); ok(third === 'refused', 'C5 until the program that moved has ended, nobody starts in the usual place: ' + third); await two.stop();
      const rt = await up(place), copies = (await rt.call('GET', '/api/data-backup/status?measure=1')).value.oldCopies, chats = await titles(rt); ok(chats.includes(CHAT) && !chats.includes('geschrieben, während die Platte weg war'), 'C6 the moved data is in use'); const aside = copies.find(row => /workbench-old/.test(row.path)); ok(aside && !aside.removable && aside.why === 'only', 'C7 what the first one wrote lies in a folder that is not offered for removal, also when the data in use is newer: ' + JSON.stringify(copies.map(row => [path.basename(row.path), row.removable, row.why]))); await down(); }
    { // Some program has a file of the usual place open, so the exchange tries for seconds. A second Ruyi starts into it.
      const place = await make(), fd = fs.openSync(path.join(place.usual, 'config.json'), 'r'), one = await up(place); await one.call('POST', '/api/data-backup/jobs', { kind: 'home' }); for (const until = Date.now() + 20000; !fs.readdirSync(path.join(place.user, '.ruyi')).some(name => /^data-move/.test(name)) && Date.now() < until;) await sleep(10);
      const second = await serve(place).then(rt => { servers.push(rt); return rt.data; }, error => /正在使用|already/.test(error.output) ? 'refused' : error.output); let state; for (const until = Date.now() + 40000; Date.now() < until; await sleep(200)) { state = (await one.call('GET', '/api/data-backup/status')).value; if (state.job.state !== 'running') break; } fs.closeSync(fd);
      ok(second === 'refused' && state.job.error?.code === 'data_backup.folder_busy', 'D1 a start during the exchange is refused, the move gives up: ' + second.slice(-300) + ' ' + JSON.stringify(state.job.error)); ok((await titles(one)).includes(CHAT) && (await one.call('POST', '/api/sessions', { title: 'danach' })).status === 200 && works(place.restored) && !known(place).length, 'D2 everything is back and work goes on'); await down();
      const rt = await up(place); ok(rt.data === place.restored && (await titles(rt)).includes('danach'), 'D3 the next start is where it was'); await down(); }
    { const place = await make(), out = await killed(place, 'between'); for (const name of known(place)) fs.rmSync(path.join(place.user, name), { recursive: true }); const rt = await up(place), state = (await rt.call('GET', '/api/data-backup/status')).value; ok(out === 'killed' && (await titles(rt)).includes(CHAT) && works(rt.data) && state.notice?.kind === 'move-cancelled', 'E1 the copy was deleted between the two renames: the former folder is in use again, and the page says so: ' + path.basename(rt.data) + ' ' + JSON.stringify(state.notice)); ok(JSON.parse(read(path.join(place.usual, 'config.json')) || '{}').providers?.[0]?.id === 'alt', 'E2 the older data is back in the usual place'); await down(); }
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  await down(); await sleep(300); for (const place of places) fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
