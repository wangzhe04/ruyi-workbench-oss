'use strict';
// Data that the withdrawn encryption of 3.1 saved, met by the real program: it opens nothing, changes nothing, and shows a page that says how the
// data is turned into normal data. While the page is open the converter does its work, and the next start shows the chats. "Nothing" is proven
// twice: names, bytes, times and numbers of all files around it are the same before and after, and a probe inside the program records every try
// to write. Normal data with the leftovers of the encryption has to start as ever; that half is in unit/encrypted-data-stop.test.js and
// data-generation-start.e2e.js.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process'), http = require('node:http'), net = require('node:net');
const { createRunner } = require('./lib/harness'), { home, serve, sleep, SERVER } = require('./lib/data-backup-server'), { releaseEnvironment } = require('./lib/release-checks'), { killOwnTree } = require('./lib/kill-own-tree'), { getFreePort } = require('./free-port'), Seal = require('./lib/sealed-data-maker');
const t = createRunner('ENCRYPTED DATA STOP'), { ok } = t, ID = 'a1'.repeat(24), CMD = path.join(__dirname, '..', 'ruyi-workbench', 'Convert-Encrypted-Data.cmd'), PROBE = path.join(__dirname, 'lib', 'write-probe.cjs');
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
// Everything below the user's folder, except what belongs to the system. Times are read before the bytes; reading changes only the time of reading.
const census = root => { const rows = new Map(), walk = rel => { for (const name of fs.readdirSync(path.join(root, rel)).sort()) { const at = path.join(rel, name), file = path.join(root, at); if (!rel && ['Temp', 'AppData'].includes(name)) continue;
  const stat = fs.lstatSync(file, { bigint: true }), link = stat.isSymbolicLink() ? fs.readlinkSync(file) : ''; rows.set(at, [stat.mode, stat.size, stat.mtimeNs, stat.ctimeNs, stat.ino, stat.nlink, link, stat.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : ''].join('|')); if (stat.isDirectory()) walk(at); } }; walk(''); return rows; };
const changes = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter(name => a.get(name) !== b.get(name));

const places = [], children = [];
function make({ root, generation = true, change = () => {} } = {}) {
  const place = home('ruyi 停 e2e-'); place.dir = fs.realpathSync.native(place.dir); place.user = path.join(place.dir, 'user'); place.usual = path.join(place.user, '.ruyi-workbench'); places.push(place); place.data = root ? path.join(place.user, root) : place.usual; place.log = path.join(place.dir, 'tries.ndjson');
  Seal.sealedFolder(place.data, { generation }); put(place.data + '-components/ton.wav', 'ton'); put(path.join(place.data, 'runtime.json'), '{"pid":4194999,"port":1}'); put(path.join(place.data, 'last-start-error.json'), '{"kind":"startup-failed","message":"alt"}'); change(place); return place;
}
function run(place, args, { env = {}, input } = {}) {
  const full = releaseEnvironment(place.user, place.usual); delete full.RUYI_HOME; delete full.WIN_CLAUDE_WORKBENCH_HOME;
  const watched = [place.data, place.usual, place.data + '-components', ...['.ruyi', '.claude', '.kimi-code', '.win-claude-workbench'].map(name => path.join(place.user, name))];
  Object.assign(full, { RUYI_BUNDLED_COMPONENTS: '0', RUYI_PROBE_LOG: place.log, RUYI_PROBE_ROOTS: JSON.stringify(watched), ...env });
  const child = cp.spawn(process.execPath, ['--require', PROBE, SERVER, ...args], { cwd: path.dirname(SERVER), env: full, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }), one = { child, said: '' }; children.push(child); child.stdin.on('error', () => {}); child.stdin.end(input || '');
  for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { one.said += part; }); one.closed = new Promise(resolve => child.once('close', code => resolve(code))); return one;
}
const within = (promise, ms, what) => { let timer; return Promise.race([promise, new Promise((resolve, reject) => { timer = setTimeout(() => reject(Error(what + ' takes more than ' + ms / 1000 + ' s')), ms); })]).finally(() => clearTimeout(timer)); };
const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => { const req = http.request(url, { method, agent: false, headers }, res => { const parts = []; res.on('data', part => parts.push(part)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts).toString('utf8') })); }); req.setTimeout(20000, () => req.destroy(Error('no answer: ' + url))); req.on('error', reject); req.end(); });
async function stopPage(place, options = {}, more = []) {
  const port = await getFreePort(), one = run(place, ['serve', '--host', '127.0.0.1', '--port', String(port), ...more], options); let url = '', ended = null; void one.closed.then(code => { ended = code ?? 'killed'; });
  for (const until = Date.now() + 60000; !url && ended === null && Date.now() < until; await sleep(50)) url = /^http:\/\/127\.0\.0\.1:\d+/m.exec(one.said)?.[0] || ''; if (!url) { killOwnTree(one.child); throw Error('no page: ' + ended + ' ' + one.said.slice(-1200)); } return { ...one, url, said: () => one.said, page: await get(url + '/') };
}
const end = async one => { killOwnTree(one.child); await one.closed; }, tries = place => fs.existsSync(place.log) ? fs.readFileSync(place.log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [], text = page => page.body.replace(/<[^>]+>/g, '\n');
// One start on a folder: the page comes, and nothing around it was touched.
async function stops(name, place, { damaged = false, shown = place.data, env } = {}) {
  const before = census(place.user), one = await stopPage(place, { env }), page = text(one.page), after = await get(one.url + '/api/config'), health = JSON.parse((await get(one.url + '/health')).body); await end(one); const touched = changes(before, census(place.user)), wrote = tries(place);
  ok(one.page.status === 200 && page.includes(shown) && (damaged ? /没有打开这份数据/.test(page) && !/Convert-Encrypted-Data/.test(page) && /active-v1\.json/.test(page) : /要先转成普通数据/.test(page) && page.includes(path.dirname(CMD)) && /Convert-Encrypted-Data\.cmd/.test(page)), `${name}: the page names the folder and says what to do: ${page.replace(/\s+/g, ' ').slice(0, 220)}`);
  ok(after.status === 503 && health.ok === false, `${name}: the rest of the program does not answer`); ok(!touched.length && !wrote.length, `${name}: nothing was changed, and nothing tried to: ${touched} ${JSON.stringify(wrote.slice(0, 3))}`);
}

(async () => {
  try {
    await stops('A1 data in a generation', make()); await stops('A2 flat data with the switch', make({ generation: false }));
    await stops('A3 half a settings file', make({ generation: false, change: place => { const file = path.join(place.data, 'config.json'); fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(0, 40)); } }));
    await stops('A4 the settings are gone, key file and sealed records are there', make({ generation: false, change: place => { for (const name of ['config.json', 'config.json.prev']) fs.rmSync(path.join(place.data, name)); } }));
    await stops('A5 an unfinished job of 3.1', make({ change: place => put(path.join(place.data, '.work-data', 'maintenance-v1.json'), '{"schema":1,"state":"running"}') }));
    await stops('A6 under the folder name of before 3.0, which is not renamed', make({ root: '.win-claude-workbench' }));
    const list = place => path.join(place.data, '.work-data', 'active-v1.json');
    await stops('B1 a half written list', make({ change: place => fs.writeFileSync(list(place), fs.readFileSync(list(place), 'utf8').slice(0, 60)) }), { damaged: true });
    await stops('B2 a list whose folder is gone', make({ change: place => fs.renameSync(path.join(place.data, '.work-data', 'generations', ID), path.join(place.dir, 'weg')) }), { damaged: true });
    await stops('B3 a list with one field more, which only the check at the opening refuses', make({ change: place => fs.writeFileSync(list(place), JSON.stringify({ ...JSON.parse(fs.readFileSync(list(place), 'utf8')), mode: 'plain', extra: 1 })) }), { damaged: true });
    const chosen = make({ root: 'eigene Daten & mehr' }); await stops('C1 a place that the user set', chosen, { shown: 'eigene Daten &amp; mehr', env: { RUYI_HOME: chosen.data } });

    // The start record points to the encrypted data; then its disk is away, and the usual place has encrypted data as well.
    const moved = make({ root: 'andere Platte' }), record = path.join(moved.user, '.ruyi', 'boot-root-v1.json'), id = fs.lstatSync(moved.data, { bigint: true }); put(record, JSON.stringify({ schema: 1, kind: 'restored-boot-root', resultId: 'a'.repeat(48), resultSha256: 'b'.repeat(64), createdAt: new Date().toISOString(), base: moved.data, baseIdentity: { dev: String(id.dev), ino: String(id.ino) }, authority: { generation: 0, id: null, mode: 'plain', sha256: null } }));
    await stops('C2 a place that the start record names', moved);
    // Its disk is away, and the usual place has encrypted data as well: whoever has converted already must not convert the old data again.
    const away = make({ change: place => put(path.join(place.user, '.ruyi', 'boot-root-v1.json'), fs.readFileSync(record, 'utf8').replaceAll('andere Platte', 'nicht da')) }), gone = path.join(moved.user, 'nicht da'), one_ = await stopPage(away); await end(one_); ok(text(one_.page).includes(gone) && /请先接好那个硬盘/.test(text(one_.page)) && /connect that disk first/.test(text(one_.page)), 'C3 a registered place that cannot be reached is named: ' + text(one_.page).replace(/\s+/g, ' ').slice(0, 200));

    // Every other door.
    const place = make(), before = census(place.user), calm = name => { const touched = changes(before, census(place.user)), wrote = tries(place).filter(row => row[0] !== 'opens'); ok(!touched.length && !wrote.length, `${name}: nothing was changed, and nothing tried to: ${touched} ${JSON.stringify(wrote.slice(0, 3))}`); };
    for (const args of [['doctor'], ['doctor', '--human'], ['install'], ['mcp-config']]) { const one = run(place, args), code = await within(one.closed, 90000, args.join(' ')); ok(code === 1 && /要先转成普通数据/.test(one.said) && /has to be converted first/.test(one.said) && one.said.includes(place.data) && !/\n\s+at /.test(one.said), `D1 ${args.join(' ')} says the same and ends with 1: ${code} ${one.said.slice(0, 160)}`); }
    const mcp = run(place, ['mcp']); await Promise.race([mcp.closed, sleep(4000)]); await end(mcp); calm('D2 the commands');
    // Two starts at once, a browser that prefers English, a stranger's address, the end by itself after a while.
    // Somebody goes on looking at the first page until the second is up, so that both are there at the same time; then its ten minutes (here 8 s) begin.
    const one = await stopPage(place, { env: { RUYI_PROBE_IDLE: '8000' } }, ['--open']), looking = setInterval(() => void get(one.url + '/').catch(() => {}), 1000); let two; try { two = await stopPage(place); } finally { clearInterval(looking); }
    const first = await get(one.url + '/').catch(error => ({ status: String(error) })); ok(one.child.exitCode === null && first.status === 200 && two.page.status === 200, 'E1 a second start while the page is shown: it shows the page, too, because nobody holds the folder, and the first goes on: ' + first.status);
    const old = setInterval(() => void get(one.url + '/api/status').catch(() => {}), 500), odd = await new Promise(resolve => { const socket = net.connect(Number(new URL(two.url).port), '127.0.0.1', () => socket.write('GET // HTTP/1.1\r\nHost: ' + new URL(two.url).host + '\r\nConnection: close\r\n\r\n')); let said = ''; socket.on('data', part => { said += part; }); socket.on('close', () => resolve(said)); socket.on('error', () => resolve(said)); }); ok(/^HTTP\/1\.1 [24]/.test(odd) && (await get(two.url + '/')).status === 200, 'E1a a malformed address does not end it: ' + odd.slice(0, 40));
    const english = await get(two.url + '/', { 'accept-language': 'en-US,en;q=0.9,zh;q=0.5' }), foreign = await get(two.url + '/', { host: 'example.com' }), send = await get(two.url + '/', {}, 'POST'); ok(/<html lang="en">/.test(english.body) && english.body.indexOf('has to be converted') < english.body.indexOf('要先转成'), 'E2 a browser that prefers English gets English first'); ok(foreign.status === 403 && send.status === 405 && /no-store/.test(english.headers['cache-control']), 'E3 only this computer is answered, and the page is never kept');
    ok(tries(place).some(row => row[0] === 'opens' && row[1] === one.url), 'E4 with --open the browser is opened on this page: ' + JSON.stringify(tries(place).slice(0, 2))); ok(await within(one.closed, 30000, 'the end of a page that nobody looks at') === 0, 'E5 a page that nobody looks at any more ends the program after its time, also when an old tab goes on asking'); clearInterval(old);
    const port = Number(new URL(one.url).port); ok(await new Promise(resolve => { const socket = net.connect(port, '127.0.0.1', () => { socket.destroy(); resolve(false); }); socket.on('error', () => resolve(true)); }), 'E6 and its port is free again'); calm('E7 while the pages were shown');

    // The way out, with the page still open: the .cmd of the package, as the page says. The key of the invented data is not locked by Windows, so
    // the recovery package opens it, as after a new computer.
    if (process.platform === 'win32') {
      const env = releaseEnvironment(place.user, place.usual); delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME; const pack = path.join(place.dir, 'paket.ruyi-backup'), pass = path.join(place.dir, 'wort.txt'), target = path.join(place.user, 'neu'); fs.writeFileSync(pack, Seal.packageOf(place.data)); fs.writeFileSync(pass, Seal.PASSWORD);
      const made = cp.spawnSync('cmd.exe', ['/d', '/c', CMD, '--yes', '--from', place.data, '--to', target, '--key-package', pack, '--password-file', pass, '--accept-unreadable', '--switch'], { env, encoding: 'utf8', windowsHide: true, timeout: 180000 });
      const still = census(place.user); for (const name of [...still.keys()]) if (/^(?:neu(?:$|[\\/-])|\.ruyi(?:$|[\\/]))/.test(name)) still.delete(name); const touched = changes(before, still); ok(fs.existsSync(path.join(target, 'config.json')) && !touched.length, `F1 with the page open the converter works, and the old folder is as it was: ${made.status} ${touched.slice(0, 5)} ${String(made.stdout + made.stderr).slice(-600)}`);
      await end(two); const rt = await serve(place, { root: target }); try { const rows = (await rt.call('GET', '/api/sessions')).value?.sessions || []; ok(rt.data === target && rows.some(row => row.title === '中文 "标题"'), 'F2 the next start uses the new data and shows the chats: ' + rt.data + ' ' + rows.map(row => row.title)); } finally { await rt.stop(); }
    } else await end(two);
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  for (const child of children) if (child.exitCode === null && child.signalCode === null) killOwnTree(child);
  for (const place of places) fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
