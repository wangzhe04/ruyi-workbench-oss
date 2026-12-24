'use strict';
// `doctor --clear-boot-root`: the way back when the program starts in a folder that is not wanted any more. The record of
// the start folder is ~/.ruyi/boot-root-v1.json. The command removes this one file, or says that it did not, and never
// opens, makes or changes a data folder. Real program in an invented home folder.
require('../lib/self-isolate-home');
const { test, after } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), cp = require('node:child_process');
const { releaseEnvironment } = require('../lib/release-checks'), { loadServerInternals } = require('../lib/server-internals');
// Where a start would go now. The program reads the record once, when it loads, so this needs a process of its own.
if (process.argv[2] === '--where') { process.stdout.write('\nWHERE=' + loadServerInternals(['dataRoot']).dataRoot()); process.exit(0); }

const SERVER = path.join(__dirname, '../../ruyi-workbench/app/server.js'), root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 启动位置-'))); after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
let homes = 0;
// A user with two data folders, the usual one and a restored one, both with a chat.
function user() {
  const home = path.join(root, '用户 ' + ++homes), usual = path.join(home, '.ruyi-workbench'), restored = path.join(home, '恢复的数据'), control = path.join(home, '.ruyi'), env = releaseEnvironment(home, usual); delete env.RUYI_HOME; delete env.WIN_CLAUDE_WORKBENCH_HOME;
  for (const dir of [usual, restored]) { put(path.join(dir, 'config.json'), '{}'); put(path.join(dir, 'sessions', 'sess_eins.json'), JSON.stringify({ id: 'sess_eins', title: path.basename(dir) })); }
  put(path.join(control, 'andere.json'), '{}'); const run = args => cp.spawnSync(process.execPath, args, { env, encoding: 'utf8', windowsHide: true, timeout: 60000 });
  return { home, usual, restored, control, env, file: path.join(control, 'boot-root-v1.json'), where: () => /WHERE=(.*)$/.exec(run([__filename, '--where']).stdout)?.[1], clear: (...more) => { const done = run([SERVER, 'doctor', '--clear-boot-root', ...more]); return { code: done.status, said: done.stdout.trim(), error: done.stderr }; } };
}
function record(base, createdAt = '2026-12-01T10:00:00.000Z') { const stat = fs.lstatSync(base, { bigint: true }); return JSON.stringify({ schema: 1, kind: 'restored-boot-root', base, baseIdentity: { dev: String(stat.dev), ino: String(stat.ino) }, authority: { generation: 0, id: null, mode: 'plain', sha256: null }, resultId: 'a'.repeat(48), resultSha256: 'c'.repeat(64), createdAt }); }
// Every folder, link and file below the home folder with its content and time.
function everything(home) { return fs.readdirSync(home, { recursive: true }).map(name => { const file = path.join(home, name), stat = fs.lstatSync(file); return [name, stat.isFile() ? fs.readFileSync(file, 'latin1') : stat.isSymbolicLink() ? 'link' : 'folder', stat.isFile() ? stat.mtimeMs : ''].join('|'); }).sort(); }
const without = (rows, name) => rows.filter(row => !row.startsWith(name + '|')), RECORD = path.join('.ruyi', 'boot-root-v1.json');
function untouched(before, home, what = 'the command') { const now = everything(home), rows = [...now.filter(row => !before.includes(row)), ...before.filter(row => !now.includes(row))]; assert.ok(!rows.length, what + ' changed or made: ' + [...new Set(rows.map(row => row.split('|')[0]))].join(', ')); }
function says(done, word) { assert.equal(done.code, 0, 'it refused: ' + done.error.slice(0, 300)); assert.equal(done.said, 'boot-root preference: ' + word); assert.equal(done.error, ''); }

test('afterwards the program starts in its usual folder again; the restored data and every other file stay as they are', () => {
  const one = user(); put(one.file, record(one.restored)); assert.equal(one.where(), one.restored, 'the record is a real one'); const before = everything(one.home);
  says(one.clear(), 'cleared'); untouched(without(before, RECORD), one.home); assert.equal(one.where(), one.usual);
});

test('without a record it says so and leaves nothing behind, neither a data folder nor a log', () => {
  const one = user(); for (const dir of [one.usual, one.restored, one.control]) fs.rmSync(dir, { recursive: true }); const before = everything(one.home);
  says(one.clear(), 'absent'); untouched(before, one.home);
});

test('it also helps when the recorded folder is gone, for example with the disk it was on', () => {
  const one = user(); put(one.file, record(one.restored)); fs.rmSync(one.restored, { recursive: true }); const before = everything(one.home);
  says(one.clear(), 'cleared'); untouched(without(before, RECORD), one.home);
});

test('a record that lies behind a link or is just being written is not removed, and the command says that it failed', () => {
  const cases = {     // a record that is damaged itself is set aside and removed: storage-broken-off.test.js
    'a link to a folder of somebody else': one => { const other = path.join(one.home, 'fremd'); fs.renameSync(one.control, other); put(path.join(other, 'boot-root-v1.json'), record(one.restored)); fs.symlinkSync(other, one.control, 'junction'); },
    'a program that is just writing the next record': one => { put(one.file, record(one.restored)); put(path.join(one.control, '.boot-root-v1.stage-' + 'd'.repeat(48)), record(one.usual)); } };
  for (const [what, make] of Object.entries(cases)) { const one = user(); make(one); const before = everything(one.home), done = one.clear(); assert.equal(done.code, 1, what + ' is taken for: ' + (done.said || 'something that never ends')); assert.equal(done.said, '', what); assert.match(done.error, /root_preference/, what); untouched(before, one.home, what); }
});

test('what a program that was killed while writing left behind does not block the way back', () => {
  const one = user(), left = path.join(one.control, '.boot-root-v1.stage-' + 'e'.repeat(48)); put(one.file, record(one.restored)); put(left, '{'); const old = Date.now() / 1000 - 3600; fs.utimesSync(left, old, old);
  says(one.clear(), 'cleared'); assert.deepEqual(fs.readdirSync(one.control), ['andere.json']);
});

test('a record that another program writes while the command looks at the old one is not lost', async t => {
  const one = user(), next = record(one.usual, '2026-12-02T10:00:00.000Z'), io = require('node:fs/promises'), readdir = io.readdir, log = t.mock.method(console, 'log', () => {}); put(one.file, record(one.restored)); Object.assign(process.env, one.env); for (const name of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) delete process.env[name];
  const { clearBootRootPreference } = loadServerInternals(['clearBootRootPreference']); let looks = 0;
  t.mock.method(io, 'readdir', (dir, ...rest) => { if (dir === one.control && ++looks === 2) fs.writeFileSync(one.file, next); return readdir(dir, ...rest); });     // between looking and removing
  await assert.rejects(clearBootRootPreference(), /remove_failed/, 'it removed a record that it had not read'); assert.equal(looks, 2); assert.equal(fs.readFileSync(one.file, 'utf8'), next, 'the newer record'); assert.equal(log.mock.callCount(), 0);
});

test('with a word too much nothing happens at all, also no ordinary check of the program', () => {
  const one = user(); put(one.file, record(one.restored)); const before = everything(one.home);
  for (const more of ['--human', 'yes']) { const done = one.clear(more); assert.equal(done.code, 1, more + ' is taken for: ' + (done.said.slice(0, 80) || 'something that never ends')); assert.equal(done.said, '', more); assert.match(done.error, /command_invalid/, more + ': nobody learns why nothing happened'); untouched(before, one.home, more); }
});
