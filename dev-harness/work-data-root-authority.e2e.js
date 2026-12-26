'use strict';
// Whoever switched the encryption of 3.1 off can still have its switch in two settings files, the former encrypted data in a folder
// beside the present one, and older plain data around both. Only the short list .work-data/active-v1.json says what counts. The real
// program and its commands on such a folder, made by hand: the old switch does nothing, no key is made, the former data is left as it
// is, and a damaged settings file does not send new chats into the older data. A command does not work on data that the program has
// open. The start, a second start and the move to the usual place are in data-generation-start.e2e.js; the page for a list that cannot
// be followed is in encrypted-data-stop.e2e.js, here the commands say the same.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), cp = require('node:child_process');
const { createRunner } = require('./lib/harness'), { home, serve, SERVER } = require('./lib/data-backup-server'), { releaseEnvironment } = require('./lib/release-checks'), Seal = require('./lib/sealed-data-maker');
const t = createRunner('WORK DATA ROOT AUTHORITY'), { ok } = t, ID = 'c3'.repeat(24), FORMER = 'a1'.repeat(24);

const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); }, read = file => fs.readFileSync(file, 'utf8');
// Both settings files still show the old switch.
const settings = () => JSON.stringify({ configSchema: 14, locale: 'zh-CN', workDataEncryptionV1: true, workDataEncryptionExperimentalV1: true, stewardEnabledV1: false, schedulerEnabledV1: false, autoImportClaudeCodeMcp: false,
  includeWorkbenchMcp: false, enableMcpDropIn: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], providers: [] });
const chat = (id, title) => JSON.stringify({ id, title, messages: [], createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z' });
// Names, times and bytes of everything below a folder.
const census = root => fs.readdirSync(root, { recursive: true }).sort().map(rel => { const file = path.join(root, rel), stat = fs.statSync(file); return [rel, stat.mtimeMs, stat.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'dir'].join('|'); }).join('\n');
const command = (place, ...args) => {
  const env = releaseEnvironment(place.user, place.usual); delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME; env.RUYI_BUNDLED_COMPONENTS = '0';
  const run = cp.spawnSync(process.execPath, [SERVER, ...args], { cwd: path.dirname(SERVER), env, encoding: 'utf8', windowsHide: true, timeout: 90000 }); return { code: run.status, out: run.stdout, said: run.stdout + run.stderr };
};

(async () => {
  const places = [], servers = [];
  const make = () => { const place = home('ruyi 权威 e2e-'); place.dir = fs.realpathSync.native(place.dir); place.user = path.join(place.dir, 'user'); place.usual = path.join(place.user, '.ruyi-workbench'); place.list = path.join(place.usual, '.work-data', 'active-v1.json'); places.push(place); return place; };
  try {
    const place = make(), active = path.join(place.usual, '.work-data', 'generations', ID), former = path.join(place.usual, '.work-data', 'generations', FORMER), inside = (...parts) => path.join(active, ...parts), around = (...parts) => path.join(place.usual, ...parts);
    put(place.list, JSON.stringify({ schema: 1, generation: 2, id: ID, mode: 'plain', activeRoot: 'generations/' + ID }) + '\n');
    put(inside('config.json'), settings()); put(inside('sessions', 'sess_neu.json'), chat('sess_neu', 'jetzt')); put(around('config.json'), settings()); put(around('sessions', 'sess_alt.json'), chat('sess_alt', 'früher'));
    put(path.join(former, 'config.json'), settings()); put(path.join(former, 'work-data-key-v1.json'), Seal.keyFile()); put(path.join(former, 'sessions', 'sess_zu.json'), Seal.whole(chat('sess_zu', 'verschlüsselt'), { purpose: 'session', scopeId: 'sessions', recordId: 'sess_zu', schema: 2 }));
    const sealed = census(former), outer = read(around('config.json')), older = census(around('sessions')), untouched = () => census(former) === sealed && read(around('config.json')) === outer && census(around('sessions')) === older;

    const rt = await serve(place); servers.push(rt);
    const status = await rt.call('GET', '/api/status'); ok(status.status === 200 && status.value.config.workDataEncryptionV1 === false && fs.realpathSync.native(status.value.dataRoot) === active, 'A1 the list counts and not the old switch: ' + status.value?.config?.workDataEncryptionV1 + ' ' + status.value?.dataRoot);
    const create = async title => { const made = await rt.call('POST', '/api/sessions', { title }); return { status: made.status, id: made.value?.session?.id }; }, stored = id => { try { return JSON.parse(read(inside('sessions', id + '.json'))); } catch { return null; } };
    const one = await create('offen lesbar'), head = stored(one.id); ok(one.status === 200 && head?.title === 'offen lesbar' && head.workData === undefined && ![active, place.usual].some(root => fs.existsSync(path.join(root, 'work-data-key-v1.json'))), 'A2 a new chat is saved readable there, and no key is made: ' + one.status);
    ok(untouched(), 'A3 the former encrypted data and the older data around it are left as they were');

    const busy = command(place, 'doctor'); ok(busy.code === 1 && busy.said.includes('这个数据目录已有如意服务持有独占权') && rt.child.exitCode === null && ![place.usual, active].some(root => fs.existsSync(path.join(root, 'last-start-error.json'))) && untouched(), 'B1 a command is refused while the program runs on this data, and writes nothing: ' + busy.code + ' ' + busy.said.slice(0, 200));
    const saved = await rt.call('POST', '/api/config', { locale: 'en-US' }); fs.writeFileSync(inside('config.json'), '{broken config');
    const two = await create('trotzdem'), second = stored(two.id); ok(saved.status === 200 && two.status === 200 && second?.title === 'trotzdem' && second.workData === undefined && untouched(), 'B2 with a damaged settings file a new chat is still saved there, readable, and not in the older data: ' + saved.status + ' ' + two.status); await rt.stop();

    const doctor = command(place, 'doctor'); let found = null; try { found = JSON.parse(doctor.out.slice(doctor.out.indexOf('{'))); } catch { /* said below */ }
    ok(doctor.code === 0 && found && fs.realpathSync.native(found.dataRoot) === active && untouched(), 'C1 after the end of the program the doctor looks at the folder that the list names: ' + doctor.code + ' ' + (found?.dataRoot || doctor.said.slice(-400)));

    const broken = make(); put(broken.list, '{bad authority'); put(path.join(broken.usual, 'config.json'), settings()); const before = census(broken.usual);
    for (const name of ['doctor', 'mcp-config']) { const done = command(broken, name); ok(done.code === 1 && /如意没有打开这份数据/.test(done.said) && /Ruyi did not open this data/.test(done.said) && done.said.includes(broken.list) && !/Convert-Encrypted-Data|\n\s+at /.test(done.said) && census(broken.usual) === before, `C2 ${name} on a list that cannot be read says so, ends with 1 and changes nothing: ${done.code} ${done.said.slice(0, 200)}`); }
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  for (const rt of servers) if (rt.child.exitCode === null && rt.child.signalCode === null) await rt.stop().catch(() => {});
  for (const place of places) fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
