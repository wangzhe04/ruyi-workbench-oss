'use strict';
// 3.3 no longer opens data that the withdrawn encryption of the 3.1 previews saved. The look at the folder has to tell it from normal data, and
// both mistakes are bad: a start on encrypted data writes over it, and a start that stops on normal data locks its owner out. Whoever switched the
// encryption off still has its key file, its list and sometimes its old switch, and is a normal user. Invented folders; the sealed records are
// made without the program's own code.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 停 & 看-')), DATA = path.join(root, '数据 & Ordner'); Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), DATA)); delete process.env.WIN_CLAUDE_WORKBENCH_HOME;
const { windowsOnly } = require('../lib/windows-only'), Seal = require('../lib/sealed-data-maker'), load = () => require('../lib/server-internals').loadServerInternals(['DataSigns', 'DataStop', 'ensureDirs', 'logEvent', 'flushWorkbenchLogs', 'paths', 'readConfig', 'ServerOwnership', 'desktopLifetimeStop', 'startWorkbenchServe', 'withSelectedWorkDataRoot']), app = load(), ID = 'c3'.repeat(24);
const test = (name, options, body = options) => runner.test(name, { ...(typeof options === 'object' ? options : {}), timeout: 60000 }, body); runner.after(() => { Object.assign(fsp, real); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }); });
const real = { readFile: fsp.readFile, open: fsp.open }; let folders = 0;
const folder = (files = {}, base = path.join(root, 'f' + ++folders)) => { fs.mkdirSync(base, { recursive: true }); for (const [rel, body] of Object.entries(files)) { const file = path.join(base, ...rel.split('/')); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); } return base; };
const list = (change = {}) => JSON.stringify({ schema: 1, generation: 1, id: ID, mode: 'plain', activeRoot: 'generations/' + ID, ...change }) + '\n', GEN = '.work-data/generations/' + ID + '/';
const census = base => fs.readdirSync(base, { recursive: true }).sort().map(rel => { const stat = fs.statSync(path.join(base, rel)); return [rel, stat.isFile() ? stat.size : 'dir', stat.mtimeMs, stat.ctimeMs].join('|'); });
const look = async base => { const before = census(base), seen = await app.DataSigns.look(base); assert.deepEqual(census(base), before, 'the look changed something'); return seen; };
const CHAT = '{"id":"sess_a","title":"Plan"}', SEALED = Seal.whole(CHAT, { purpose: 'session', scopeId: 'sessions', recordId: 'sess_a', schema: 2 }), KEY = Seal.keyFile(), row = n => Seal.row(`{"n":${n}}`, Seal.session('sess_a', 'messages', n));

test('list, switch, key file and sealed records: every combination', async () => {
  const lists = { none: null, plain: list(), encrypted: list({ mode: 'encrypted' }), damaged: list().slice(0, 60) }, switches = { off: '{"workDataEncryptionV1":false,"locale":"de"}', on: '{"locale":"de","workDataEncryptionV1": true}', gone: null, damaged: '{"locale":"d' };
  let n = 0;
  for (const [listed, pointer] of Object.entries(lists)) for (const [switched, config] of Object.entries(switches)) for (const key of [false, true]) for (const sealed of [false, true]) {
    // The older data around a generation has the same signs: only the folder that the list names counts.
    const at = pointer ? GEN : '', files = { [at + 'sessions/sess_a.json']: sealed ? SEALED : CHAT, 'sessions/older.json': CHAT }; if (pointer) files['.work-data/active-v1.json'] = pointer; if (config) files[at + 'config.json'] = files['config.json'] = config; if (key) files[at + 'work-data-key-v1.json'] = KEY;
    const seen = await look(folder(files)), want = listed === 'damaged' ? 'damaged' : listed === 'encrypted' ? 'encrypted' : listed === 'plain' ? '' : switched === 'on' && key || sealed ? 'encrypted' : '';
    assert.equal(seen.stop, want, `list ${listed}, switch ${switched}, key file ${key}, sealed ${sealed}`); if (listed === 'plain' || listed === 'encrypted') assert.ok(seen.root.endsWith(ID), 'it names the folder with the data'); n++;
  }
  assert.equal(n, 64);
});

test('encrypted data is seen, too, when only a part of its signs is left', async () => {
  const on = '{"providers":[],"workDataEncryptionV1":true,"locale":"de"}', key = { 'work-data-key-v1.json': KEY }, long = '{"role":"user","content":"' + 'x'.repeat(900) + '"}\n';
  for (const [what, files] of Object.entries({
    'half a settings file that still shows the switch': { ...key, 'config.json': on.slice(0, 45) }, 'only the previous settings': { ...key, 'config.json.prev': on }, 'damaged settings, and the previous ones': { ...key, 'config.json': '\0'.repeat(200), 'config.json.prev': on }, 'saved with Notepad': { ...key, 'config.json': '\uFEFF' + on },
    'the switch without a key file, and one sealed row deep in a long chat': { 'config.json': on, 'sessions/a.messages.ndjson': long.repeat(400) + row(1) + long.repeat(400) },
    'one sealed row at the end of a long chat': { 'sessions/a.messages.ndjson': long.repeat(200) + row(1) }, 'one sealed row in the middle of a long chat, with the key file': { 'sessions/a.messages.ndjson': long.repeat(400) + row(1) + long.repeat(400), 'work-data-key-v1.json': KEY },
    'a sealed record deep inside, with the key file': { 'agent-runs/sess_a/run_1.json': SEALED, 'config.json': '{}', 'work-data-key-v1.json': KEY }, 'the newest of many files': { ...Object.fromEntries(Array.from({ length: 60 }, (_, n) => ['sessions/s' + (n + 10) + '.json', CHAT])), 'sessions/s99.json': SEALED },
  })) assert.equal((await look(folder(files))).stop, 'encrypted', what);
  for (const generation of [true, false]) { const base = path.join(root, 'maker' + generation); Seal.sealedFolder(base, { generation }); assert.equal((await look(base)).stop, 'encrypted', 'the folder of the converter tests'); }
});

test('normal data is never stopped: what is left of the encryption, files of the user that look like it, an unfinished job', async () => {
  const on = '{"providers":[],"workDataEncryptionV1":true}';
  const spent = Object.fromEntries(['attachments', 'tool-images'].map(name => ['uploads/_catalog-' + name + '-v1.json', Seal.chunked('{"rows":[]}', { purpose: 'attachment', scopeId: 'uploads', recordId: 'catalog-' + name })]));
  for (const [what, files] of Object.entries({
    'nothing at all': {}, 'a key file that holds no key': { 'work-data-key-v1.json': '{"instanceId":""}', 'config.json': '{}' }, 'the key file alone': { 'work-data-key-v1.json': KEY, 'config.json': '{}', 'sessions/a.json': CHAT }, 'the two emptied lists of attachments': { ...spent, 'config.json': '{}', 'work-data-key-v1.json': KEY },
    'files of the user that look sealed': { 'uploads/mein.json': SEALED, 'skills/x/mein.json': SEALED, 'uploads/x/notes.ndjson': '{}\n' + row(1), 'mein.json': SEALED, 'config.json': '{}', 'work-data-key-v1.json': KEY }, 'only the switch: a restore by 3.2 kept it, and there is nothing that the converter could open': { 'config.json': on, 'sessions/a.json': CHAT }, 'the word in a text': { 'config.json': JSON.stringify({ note: '"workDataEncryptionV1": true' }), 'memory/global/a.md': 'about {"workData": 2} and {"w":2,"e":1}' },
    'left the encryption: list, old switch, key file, emptied lists, an unfinished job, its result': { '.work-data/active-v1.json': list({ generation: 2 }), '.work-data/maintenance-v1.json': '{"schema":1}', '.work-data/maintenance-result-v1.json': '{}', 'config.json': '{"workDataEncryptionV1":true}', 'sessions/old.json': SEALED,
      [GEN + 'config.json']: '{"workDataEncryptionV1":true}', [GEN + 'work-data-key-v1.json']: KEY, [GEN + 'sessions/a.json']: CHAT, ...Object.fromEntries(Object.entries(spent).map(([rel, body]) => [GEN + rel, body])) },
    'an unfinished job without a list': { '.work-data/maintenance-v1.json': '{"schema":1}', 'config.json': '{}' }, 'only the result of a job': { '.work-data/maintenance-result-v1.json': '{}' },
  })) { const seen = await look(folder(files)); assert.deepEqual([seen.stop, seen.sign], ['', ''], what + ': ' + seen.file); }
});

test('encrypted data that no list names does not stop the start, but it has a name for the log; everything else has none', async () => {
  const other = 'b2'.repeat(24), at = '.work-data/generations/' + other + '/', on = '{"workDataEncryptionV1":true}', older = { 'config.json': '{}', 'sessions/older.json': CHAT }, unnamed = async files => { const base = folder(files), before = census(base), names = await app.DataSigns.unnamed(base); assert.deepEqual(census(base), before); return names; };
  const both = { ...older, [GEN + 'config.json']: on, [at + 'config.json']: '{}', [at + 'sessions/sess_a.json']: SEALED }; assert.equal((await look(folder(both))).stop, ''); assert.deepEqual((await unnamed(both)).sort(), [ID, other].sort(), 'by its switch and by a sealed record');
  for (const [what, files] of Object.entries({ 'nobody had the encryption': older, 'a list is there': { ...both, '.work-data/active-v1.json': list() }, 'a plain generation': { ...older, [GEN + 'config.json']: '{}', [GEN + 'sessions/a.json']: CHAT }, 'another folder': { ...older, '.work-data/generations/mein/config.json': on } })) assert.deepEqual(await unnamed(files), [], what);
  assert.deepEqual(await app.DataSigns.unnamed(path.join(root, 'nowhere')), []);
});

test('a list that cannot be followed stops the start; it never falls back to the older data around it', async () => {
  const good = { [GEN + 'config.json']: '{}', 'config.json': '{}', 'sessions/older.json': CHAT };
  for (const [what, body] of Object.entries({ empty: '', zeros: '\0'.repeat(200), 'no JSON object': 'null', 'another mode': list({ mode: 'other' }), 'no number of a folder': list({ id: 'x' }), 'the folder of somebody else': list({ activeRoot: '../../elsewhere' }), 'far too long': list() + ' '.repeat(5000) }))
    assert.equal((await look(folder({ ...good, '.work-data/active-v1.json': body }))).stop, 'damaged', what);
  const gone = folder({ 'config.json': '{}', '.work-data/active-v1.json': list() }), dir = folder({ ...good, '.work-data/active-v1.json/x': '' }), linked = folder({ ...good, '.work-data/active-v1.json': list() }), elsewhere = folder({ 'config.json': '{}' }), away = folder({ 'config.json': '{}', '.work-data/active-v1.json': list(), '.work-data/generations/x': '' });
  fs.linkSync(path.join(linked, '.work-data/active-v1.json'), path.join(root, 'second name')); fs.symlinkSync(elsewhere, path.join(away, ...GEN.split('/').filter(Boolean)), 'junction');
  for (const [what, base] of Object.entries({ 'its folder is gone': gone, 'a folder in its place': dir, 'a second name of it': linked, 'its folder is a link': away })) assert.equal((await look(base)).stop, 'damaged', what);
  assert.equal((await look(folder({ ...good, '.work-data/active-v1.json': '\uFEFF' + list() }))).stop, '', 'saved with Notepad it is followed');
});

test('a chat, a log or a whole folder that nobody can open does not stop a normal start, however often it is tried', async () => {
  const base = folder({ 'config.json': '{}', 'sessions/a.json': CHAT, 'logs/workbench-2026-12-24.ndjson': '{}\n', 'work-data-key-v1.json': KEY }), readdir = fsp.readdir; let tried = 0;
  for (const refusal of ['EPERM', 'EIO']) for (const which of ['a.json', '.ndjson', 'logs']) {
    fsp.open = async (file, ...rest) => { if (String(file).endsWith(which)) { tried++; throw Object.assign(Error(refusal), { code: refusal, syscall: 'open', path: String(file) }); } return real.open(file, ...rest); }; fsp.readdir = async (dir, ...rest) => { if (path.basename(String(dir)) === which) { tried++; throw Object.assign(Error(refusal), { code: refusal, syscall: 'scandir' }); } return readdir(dir, ...rest); };
    try { assert.equal((await look(base)).stop, '', which + ' ' + refusal); } finally { Object.assign(fsp, real, { readdir }); }
  }
  assert.ok(tried >= 6); fs.writeFileSync(path.join(base, 'sessions', 'b.json'), SEALED); fsp.open = async (file, ...rest) => { if (/a\.json$/.test(String(file))) throw Object.assign(Error('EPERM'), { code: 'EPERM', syscall: 'open' }); return real.open(file, ...rest); };
  try { assert.equal((await look(base)).stop, 'encrypted', 'the others still tell'); } finally { Object.assign(fsp, real); }
});

// The settings file, the key file or the list is refused as often as `left` says, as another program does it that has them open. The pauses are
// counted and not waited for.
async function whileHeld(base, rel, left, work) {
  const file = path.join(base, ...rel.split('/')), wait = global.setTimeout; let waited = 0; global.setTimeout = (done, ms, ...rest) => { waited += ms; return wait(done, 0, ...rest); };
  fsp.readFile = async (name, ...rest) => { if (String(name) === file && left-- > 0) throw Object.assign(Error('EBUSY'), { code: 'EBUSY', syscall: 'open', path: String(name) }); return real.readFile(name, ...rest); };
  try { return { value: await work(), waited }; } finally { global.setTimeout = wait; Object.assign(fsp, real); }
}
test('whoever never had the encryption is not stopped by a program that holds the settings, however long; sealed records still tell', async () => {
  const base = folder({ 'config.json': '{}', 'config.json.prev': '{}', 'sessions/a.json': CHAT }), held = await whileHeld(base, 'config.json', Infinity, () => look(base)); assert.equal(held.value.stop, ''); assert.ok(held.waited < 3000, 'the start is not kept long: ' + held.waited);
  assert.equal((await whileHeld(folder({ 'config.json': '{}', 'sessions/a.json': SEALED }), 'config.json', Infinity, () => app.DataSigns.look(path.join(root, 'f' + folders)))).value.stop, 'encrypted');
  // The whole question of the start, too. After it the program goes on without the settings for the moment, as ever (01-config readConfig).
  folder({ 'config.json': '{}', 'sessions/a.json': CHAT }, DATA); const own = load(); assert.equal((await whileHeld(DATA, 'config.json', Infinity, () => own.DataStop.look())).value, null); await own.ensureDirs(); fs.rmSync(DATA, { recursive: true, force: true });
});

test('data that had the encryption once: a held file is waited for, at least ten seconds; then the start shows a page with its name and changes nothing', async () => {
  const base = folder({ 'config.json': '{}', 'sessions/a.json': CHAT, 'work-data-key-v1.json': KEY }, DATA); for (const rel of ['config.json', 'work-data-key-v1.json']) assert.equal((await whileHeld(base, rel, 20, () => look(base))).value.stop, '', rel);
  const listed = folder({ '.work-data/active-v1.json': list(), [GEN + 'config.json']: '{}' }); assert.equal((await whileHeld(listed, '.work-data/active-v1.json', 20, () => look(listed))).value.stop, ''); await assert.rejects(whileHeld(listed, '.work-data/active-v1.json', Infinity, () => look(listed)), { code: 'EBUSY' });
  const before = census(base), other = load(), { value: found, waited } = await whileHeld(base, 'config.json', Infinity, () => other.DataStop.look()), page = other.DataStop.page(found, false); assert.ok(waited >= 10000 && waited <= 15000, 'waited ' + waited);
  assert.deepEqual([found.stop, found.file], ['busy', path.join(base, 'config.json')]); for (const part of [/现在读不了你的数据/, /cannot be read now/, /没有改动任何文件/, /config\.json/]) assert.match(page, part); assert.doesNotMatch(page, /Convert-Encrypted-Data/); assert.deepEqual(census(base), before);
  assert.equal(await app.DataStop.look(), null); await app.ensureDirs(); assert.ok(fs.existsSync(path.join(base, 'sessions')), 'after that the program works as ever');
});

test('a refusal at the opening leads to a page as well: a list that cannot be followed, or only a file that is held', () => {
  const { damaged } = load().DataStop, error = (code, cause) => Object.assign(Error(code, { cause }), { code }), held = Object.assign(Error('EPERM'), { code: 'EPERM', syscall: 'lstat', path: 'C:\\Users' });
  for (const code of ['work_data_manifest.invalid', 'work_data_root.manifest_alias', 'work_data_root.generation_unrecognized', 'work_data_root.control_invalid']) assert.equal(damaged(error(code)).stop, 'damaged', code);
  assert.deepEqual([damaged(error('work_data_manifest.directory_unavailable', held)).stop, damaged(error('work_data_manifest.directory_unavailable', held)).file], ['busy', 'C:\\Users']); assert.equal(damaged(error('EIO')), null); assert.equal(damaged(error('work_data_root.already_bound')), null);
  // Any disk error is told with the name of the file, with or without a word of the list around it. What is missing is a damaged list, or no matter for a page.
  const disk = code => Object.assign(Error(code), { code, syscall: 'read', path: 'E:\\data\\x' });
  for (const one of [disk('EIO'), disk('UNKNOWN'), error('work_data_manifest.invalid', disk('EIO'))]) assert.deepEqual([damaged(one).stop, damaged(one).file], ['busy', 'E:\\data\\x'], one.message);
  assert.equal(damaged(error('work_data_manifest.directory_unavailable', disk('ENOENT'))).stop, 'damaged'); assert.equal(damaged(disk('ENOENT')), null);
});

test('a folder whose drive is away gets the page with its name; another Ruyi, the lock and other folders are told as ever', windowsOnly, async () => {
  const free = [...'QRSTUVWXYZ'].map(letter => letter + ':\\').find(drive => !fs.existsSync(drive)); assert.ok(free, 'a free letter');
  const other = load().DataStop, disk = (file, more) => Object.assign(Error('ENOENT'), { code: 'ENOENT', syscall: 'realpath', path: file, ...more }), at = [path.join(DATA, 'x')];
  for (const [what, error] of Object.entries({ 'held by another Ruyi': disk(DATA, { held: [1] }), 'the lock is kept': disk(DATA, { ownershipRetained: true }), 'the lock itself': Object.assign(Error('EACCES'), { code: 'EACCES', syscall: 'listen', address: '\\\\.\\pipe\\x' }), 'another folder': disk(path.join(root, 'home', 'Temp')), 'no word of the disk': Error('x') })) assert.equal(other.away(error, at), null, what);
  assert.equal(other.away(disk(DATA), at).file, DATA);
  process.env.RUYI_HOME = free + 'Ruyi Daten'; let served = null;
  try {
    served = await load().startWorkbenchServe({ port: String(await require('../free-port').getFreePort()) }); assert.deepEqual([served.stopped, served.found.stop, served.found.file], [true, 'busy', free]);
    const page = await (await fetch(served.url)).text(); for (const part of [/现在读不了你的数据/, /先接好它/, /connect it first/]) assert.match(page, part); assert.ok(page.includes(free + 'Ruyi Daten'));
  } finally { process.env.RUYI_HOME = DATA; served?.server.close(); served?.server.closeAllConnections(); }
});

test('the page and the words for the commands: folder, program and way out in both languages; a damaged list is not sent to the converter', async () => {
  const pages = found => [false, true].map(english => app.DataStop.page(found, english)), at = (file, body) => { const text = body.replace(/<[^>]+>/g, ''); assert.ok(text.includes(file.replaceAll('&', '&amp;')), file + ' in ' + text.slice(0, 400)); };
  const sealed = { stop: 'encrypted', root: DATA, sign: 'switch', file: 'config.json' }, broken = { stop: 'damaged', root: DATA, sign: 'list', file: '.work-data/active-v1.json' };
  for (const [found, chinese, both] of [[sealed, '这份数据要先转成普通数据', [/Convert-Encrypted-Data\.cmd/, /RUYI_HOME/, /完整恢复包/, /recovery package/]], [broken, '如意没有打开这份数据', [/支持人员/, /support/, /\.work-data/]]]) {
    const [zh, en] = pages(found), text = app.DataStop.print(found);
    for (const page of [zh, en]) { at(DATA, page); for (const part of both) assert.match(page, part); assert.doesNotMatch(page, /undefined|\[object|<script|[\u0001\u0002]/); assert.equal((page.match(/<section/g) || []).length, 2); }
    assert.ok(zh.indexOf(chinese) < zh.indexOf('<section lang="en"') && en.indexOf('<section lang="en"') < en.indexOf('<section lang="zh-CN"') && en.startsWith('<!doctype html><html lang="en">'), 'the language of the browser comes first');
    assert.ok(text.includes(chinese) && text.includes(DATA) && !/<|[\u0001\u0002]/.test(text)); const refused = app.DataStop.refusal(found); assert.equal(refused.stack, text); assert.equal(refused.code, 'data_signs.' + found.stop);
  }
  assert.ok(pages(broken).every(page => !page.includes('Convert-Encrypted-Data')), 'the converter refuses such a list as well');
  assert.match(pages(broken)[0], /它会从空的开始/); assert.match(pages(broken)[1], /it begins empty/);
  delete process.env.RUYI_HOME; try { const [zh] = pages(sealed); assert.match(zh, /输入 y 再按回车/); assert.doesNotMatch(zh, /环境变量/); } finally { process.env.RUYI_HOME = DATA; }
});

test('a damaged list in a folder that the start record names: the page says which older data opens after the renaming, not "it begins empty"', () => {
  const home = path.join(root, 'home'), record = path.join(home, '.ruyi', 'boot-root-v1.json'), usual = path.join(home, '.ruyi-workbench'), named = fs.realpathSync.native(folder({ '.work-data/active-v1.json': '{' })), { dev, ino } = fs.lstatSync(named, { bigint: true });
  fs.mkdirSync(path.dirname(record), { recursive: true }); fs.writeFileSync(record, JSON.stringify({ schema: 1, kind: 'restored-boot-root', resultId: 'a'.repeat(48), resultSha256: 'b'.repeat(64), createdAt: new Date().toISOString(), base: named, baseIdentity: { dev: String(dev), ino: String(ino) }, authority: { generation: 0, id: null, mode: 'plain', sha256: null } })); delete process.env.RUYI_HOME;
  try {
    const own = load(), pages = () => [false, true].map(english => own.DataStop.page({ stop: 'damaged', root: named, sign: 'list', file: '.work-data/active-v1.json' }, english).replace(/<[^>]+>/g, '').replaceAll('&amp;', '&')); let [zh, en] = pages(); assert.ok(zh.includes(path.basename(named)), 'the record is used'); assert.match(zh, /它会从空的开始/); assert.match(en, /it begins empty/);
    fs.mkdirSync(usual); [zh, en] = pages(); assert.ok(zh.includes('它会打开 ' + usual + '，那里可能是更早的数据') && en.includes('it opens ' + usual + ', which may hold older data'), zh.slice(0, 600)); assert.doesNotMatch(zh + en, /从空的开始|begins empty|\$\{/);
  } finally { process.env.RUYI_HOME = DATA; fs.rmSync(record, { force: true }); fs.rmSync(usual, { recursive: true, force: true }); }
});

test('from the moment that the start stops nothing in the process makes a folder or writes a log line', async () => {
  fs.rmSync(DATA, { recursive: true, force: true }); Seal.sealedFolder(DATA); const before = census(DATA), found = await app.DataStop.look(); assert.equal(found.stop, 'encrypted');
  app.logEvent({ kind: 'late' }); await app.flushWorkbenchLogs({ allowFailure: true }); await assert.rejects(app.ensureDirs(), { code: 'data_signs.left_alone' }); await assert.rejects(app.readConfig(), { code: 'data_signs.left_alone' }); assert.deepEqual(census(DATA), before);
});

// The data folder and the home folder of the user, where the start record, the lists of old copies and the works would lie.
const around = () => [...census(DATA), '', ...census(path.join(root, 'home')), '', ...fs.readdirSync(root).filter(name => !/^f\d+$|^maker/.test(name)).sort()];

test('while the page is shown nobody holds the folder, only the page and its refusals are answered, and closing the window ends it; no file changes', async () => {
  fs.rmSync(DATA, { recursive: true, force: true }); Seal.sealedFolder(DATA); const before = around(), own = load(), served = await own.startWorkbenchServe({ port: String(await require('../free-port').getFreePort()) });
  try {
    assert.equal(served.stopped, true); assert.equal(served.found.stop, 'encrypted'); const lease = await app.ServerOwnership.acquire([DATA]); await lease.release();   // what the converter does first
    const get = async (route, init) => { const answer = await fetch(served.url + route, init); return { status: answer.status, cache: answer.headers.get('cache-control'), text: await answer.text() }; };
    const page = await get('/irgendwo'), api = await get('/api/sessions', { method: 'POST', body: '{}' }), health = await get('/health'), other = await get('/', { method: 'POST' });
    assert.deepEqual([page.status, page.cache, api.status, other.status], [200, 'no-store', 503, 405]); assert.match(page.text, /要先转成普通数据/); assert.deepEqual(JSON.parse(api.text), { ok: false, error: { code: 'data_signs.encrypted', params: {}, message: 'data_signs.encrypted' } }); assert.equal(JSON.parse(health.text).ok, false);
    // The desktop window closes the program this way. Nothing of the rest was started, so nothing may be waited for or missing.
    assert.equal(await own.desktopLifetimeStop(), true); assert.equal(served.server.listening, false); await assert.rejects(fetch(served.url + '/')); assert.deepEqual(around(), before);
  } finally { served.server.close(); served.server.closeAllConnections(); }
});

test('the whole start and the commands on a list that only the check at the opening refuses: the folder is let go, the page tells of the list, no file changes', async () => {
  fs.rmSync(DATA, { recursive: true, force: true }); folder({ '.work-data/active-v1.json': JSON.stringify({ ...JSON.parse(list()), extra: 1 }), [GEN + 'config.json']: '{}', 'config.json': '{}', 'sessions/older.json': CHAT }, DATA); const before = around(), own = load(), command = load();
  await assert.rejects(command.withSelectedWorkDataRoot(() => assert.fail('the command ran')), error => error.code === 'data_signs.damaged' && /如意没有打开这份数据/.test(error.stack) && !/\n\s+at /.test(error.stack));
  const served = await own.startWorkbenchServe({ port: String(await require('../free-port').getFreePort()) });
  try { assert.deepEqual([served.stopped, served.found.stop], [true, 'damaged']); const page = await (await fetch(served.url)).text(); assert.match(page, /active-v1\.json/); assert.doesNotMatch(page, /Convert-Encrypted-Data/); const lease = await app.ServerOwnership.acquire([DATA]); await lease.release(); assert.deepEqual(around(), before); }
  finally { served.server.close(); served.server.closeAllConnections(); }
});

test('a command on encrypted data does not run, lets go of the folder and says what the page says', async () => {
  fs.rmSync(DATA, { recursive: true, force: true }); Seal.sealedFolder(DATA, { generation: false }); const before = around(), own = load();
  await assert.rejects(own.withSelectedWorkDataRoot(() => assert.fail('the command ran')), error => error.code === 'data_signs.encrypted' && error.stack.includes(DATA) && /要先转成普通数据/.test(error.stack) && /has to be converted first/.test(error.stack));
  const lease = await app.ServerOwnership.acquire([DATA]); await lease.release(); assert.deepEqual(around(), before);
});
