'use strict';
// 3.5 slice 机1: what goes wrong on a real computer and not on ours. The Visual C++ runtime is not there and the page says so;
// Windows keeps "Documents" somewhere else and the work folder is made there; the log that is handed on has neither the title of a
// task nor the name of the user in it. The real functions of the program on invented folders; only the answer of Windows is invented.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-computer-'))), home = path.join(root, 'Users', '张 三');
fs.mkdirSync(home, { recursive: true });
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(home, path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals(['readConfig', 'UserFolders', 'VcRuntime', 'withoutHomePath', 'cwdWarning', 'handleApi', 'semanticRuntimeStatusView',
  'createMissionContainer', 'logEvent', 'readLogTailSnapshot', 'RUNTIME', 'sendError', 'semanticRuntimeLibraryFolder', 'healthToHandOn', 'resolveWorkspace']);
const { functionBlock } = require('../lib/source-slice');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const onWindows = { skip: process.platform !== 'win32' && 'paths of Windows' };

const utf16 = text => Buffer.from(text + '\0', 'utf16le').toString('hex').match(/../g).join(',');
// As `reg export` writes a long value: a backslash at the end of the line and two spaces before the rest.
const expand = text => 'hex(2):' + utf16(text).replace(/((?:..,){20})(?=.)/g, '$1\\\r\n  ');

test('the answer of the registry: values with a variable, plain ones, letters of any language', () => {
  const text = ['Windows Registry Editor Version 5.00', '', '[HKEY_CURRENT_USER\\Software\\...\\User Shell Folders]',
    '"Desktop"=' + expand('%OneDrive%\\桌面'), '"Personal"="D:\\\\我的 文档\\\\"', '"{374DE290-123F-4565-9164-39C4925E467B}"=' + expand('%USERPROFILE%\\Downloads'),
    '"My Pictures"=' + expand('%USERPROFILE%\\Pictures'), ''].join('\r\n');
  assert.deepEqual(api.UserFolders.readShellFolders(text, { OneDrive: 'C:\\Users\\张 三\\OneDrive', UserProfile: 'C:\\Users\\张 三' }),
    { desktop: 'C:\\Users\\张 三\\OneDrive\\桌面', documents: 'D:\\我的 文档\\', downloads: 'C:\\Users\\张 三\\Downloads' });
  assert.deepEqual(api.UserFolders.readShellFolders('"Personal"=' + expand('%NOT_THERE%\\Documents'), {}), {}, 'a variable nobody knows is no answer');
  assert.deepEqual(api.UserFolders.readShellFolders('', {}), {});
});

test('a home folder that is not the one of the signed-in user is not looked up in the registry of that user', async () => {
  assert.deepEqual(await api.UserFolders.ask(), {});
  assert.equal(await api.UserFolders.documents(), home, 'no "Documents" there: the home folder, as before');
});

test('where the tools of the registry are forbidden, Windows is asked another way, once', async () => {
  const { find } = api.UserFolders, documents = 'D:\\Firma\\Documents', exported = '"Personal"="E:\\\\Docs"'; let asked = 0;
  const slowly = async () => { asked++; return { documents }; };
  assert.deepEqual(await find({}, async () => exported, slowly), { documents: 'E:\\Docs' }); assert.equal(asked, 0, 'the export is enough');
  const known = await find({}, async () => '', slowly); assert.deepEqual(known, { documents }); assert.equal(asked, 1);
  assert.deepEqual(await find(known, async () => '', slowly), { documents }); assert.equal(asked, 1, 'the answer from before is kept');
  assert.deepEqual(await find({}, async () => '', async () => ({})), {}, 'no answer at all: as before');
});

test('"Documents" somewhere else: the work folder is made there, and the whole folder gets the warning', async t => {
  const documents = path.join(root, 'OneDrive', '文档'), { ask, known } = api.UserFolders; fs.mkdirSync(documents, { recursive: true });
  t.after(() => Object.assign(api.UserFolders, { ask, known }));
  let answer = { documents }; api.UserFolders.ask = async () => answer; api.UserFolders.known = () => [documents];
  api.RUNTIME.token = 't';
  const server = http.createServer((req, res) => { api.handleApi(req, res, req.url).catch(error => api.sendError(res, error)); }); await new Promise(done => server.listen(0, '127.0.0.1', done)); t.after(() => { server.close(); server.closeAllConnections(); });
  const make = async () => (await fetch(`http://127.0.0.1:${server.address().port}/api/workspace/dedicated`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't', connection: 'close' }, body: '{}', signal: AbortSignal.timeout(60000) })).json();
  assert.deepEqual(await make(), { ok: true, path: path.join(documents, '如意工作区') }); assert.ok(fs.statSync(path.join(documents, '如意工作区')).isDirectory());
  assert.equal(api.cwdWarning(documents)?.reason, 'working-dir-is-user-root'); assert.equal(api.cwdWarning(path.join(documents, '如意工作区')), null);
  answer = { documents: path.join(root, 'gone') }; fs.mkdirSync(path.join(home, 'Documents'));
  assert.equal((await make()).path, path.join(home, 'Documents', '如意工作区'), 'the place Windows names is not there: as before');
});

// A browser tells the name of a dropped folder and what is in it, not where it is. Most are dropped from the desktop.
test('a folder dropped from the desktop is found, also where Windows keeps the desktop somewhere else', async t => {
  const moved = path.join(root, 'OneDrive', '桌面'), { known } = api.UserFolders; t.after(() => { api.UserFolders.known = known; });
  const make = dir => { for (const name of ['一月', '二月', '说明']) fs.mkdirSync(path.join(dir, name), { recursive: true }); return dir; };
  const usual = make(path.join(home, 'Desktop', '季度 表格')), cloud = make(path.join(moved, '季度 报告')), find = async dir => (await api.resolveWorkspace({ name: path.basename(dir), children: ['一月', '二月', '说明'] }, {})).matches;
  assert.deepEqual(await find(usual), [{ path: usual, score: 1 }]);
  assert.deepEqual(await find(cloud), [], 'nobody knows the place yet'); api.UserFolders.known = () => [moved];
  assert.deepEqual(await find(cloud), [{ path: cloud, score: 1 }]);
});

// The unpacked older copy still lies in "Downloads", with the same folders in it: only the user knows which of the two he dragged.
const months = dir => { for (const name of ['一月', '二月', '说明']) fs.mkdirSync(path.join(dir, name), { recursive: true }); return dir; };
const copy = path.join(home, 'Downloads', '季度 报表'), work = path.join(root, 'projects', '2026', '季度 报表');
const both = [{ path: work, score: 1 }, { path: copy, score: 1 }];
const dropped = async (config, name = '季度 报表', children = ['一月', '二月', '说明']) => (await api.resolveWorkspace({ name, children }, { defaultWorkspace: path.join(root, 'other', 'x'), ...config })).matches;

test('of two folders that fit equally well, the one the user works in is named first', async () => {
  months(copy); months(work);
  assert.deepEqual(await dropped({ recentWorkspaces: [work] }), both, 'a recent folder');
  assert.deepEqual(await dropped({ workspaces: [{ path: work }] }), both, 'a folder of the list in the settings');
  assert.deepEqual(await dropped({ defaultWorkspace: work }), both, 'the default folder');
});

test('the page asks which of two folders it is, and does not offer the first alone', async () => {
  const source = functionBlock(fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/app.js'), 'utf8'), 'resolveDroppedFolder'); assert.ok(source.length > 300);
  const drop = async matches => { let said; await new Function('api', 'confirmWorkspaceSwitch', 'chooseWorkspaceMatch', source + ';return resolveDroppedFolder;')(async () => ({ ok: true, matches }),
    (name, dir) => { said = ['switch?', dir]; }, (name, list) => { said = ['which?', ...list.map(row => row.path)]; })('季度 报表', ['一月']); return said; };
  assert.deepEqual(await drop([{ path: work, score: 1 }, { path: copy, score: 0.9 }]), ['switch?', work], 'one that fits and one that does not quite');
  assert.deepEqual(await drop([{ path: copy, score: 0.85 }]), ['switch?', copy], 'one alone');
  assert.deepEqual(await drop(both), ['which?', work, copy], 'both are named, the folder in use first');
  assert.deepEqual(await drop([{ path: copy, score: 0.98 }, { path: work, score: 0.96 }]), ['which?', copy, work], 'only the first fifty names of a folder are compared: 0.98 is no surer than 0.96');
});

test('a folder that is no longer there is not offered for an empty one of the same name', async () => {
  const fresh = path.join(home, 'Desktop', '新建文件夹'); fs.mkdirSync(fresh, { recursive: true });
  assert.deepEqual(await dropped({ recentWorkspaces: [path.join(root, 'gone', '新建文件夹')] }, '新建文件夹', []), [{ path: fresh, score: 1 }]);
});

test('two thousand folders in "Downloads" do not push out the folder the user works in', async () => {
  months(work); for (let i = 0; i < 2100; i++) fs.mkdirSync(path.join(home, 'Downloads', 'd' + i), { recursive: true });
  assert.equal((await dropped({ recentWorkspaces: [work] }))[0]?.path, work);
});

test('five broken files beside onnxruntime.dll: the state says that the runtime is missing, and which files', () => {
  const beside = path.join(root, 'x64'), system = path.join(root, 'System32'), whole = Buffer.alloc(256);
  whole.write('MZ', 0, 'latin1'); whole.writeUInt32LE(128, 60); whole.writeUInt32LE(0x4550, 128); whole.writeUInt16LE(0x8664, 132);
  fs.mkdirSync(beside); fs.mkdirSync(system);
  const { FILES, missing } = api.VcRuntime, write = (dir, bytes) => { for (const name of FILES) fs.writeFileSync(path.join(dir, name), bytes); };
  assert.equal(FILES.length, 5); assert.deepEqual(missing(beside, system), [...FILES], 'nowhere');
  write(system, whole); assert.deepEqual(missing(beside, system), [], 'installed'); assert.deepEqual(missing('', system), []);
  write(beside, 'broken'); assert.deepEqual(missing(beside, system), [...FILES], 'Windows takes the broken ones beside the library first');
  const view = (descriptor, lacks) => api.semanticRuntimeStatusView({ semanticRetrievalV1: true }, descriptor, {}, () => lacks), failed = { available: false, state: 'failed' };
  for (const diagnosticCode of ['', 'semantic.worker_exited']) assert.deepEqual(view({ ...failed, diagnosticCode }, ['VCRUNTIME140.dll']), { state: 'cooldown', reason: 'runtime_missing', missing: ['VCRUNTIME140.dll'] });
  assert.deepEqual(view({ ...failed, diagnosticCode: 'semantic.assets_unavailable' }, [...FILES]), { state: 'cooldown', reason: 'assets_missing' });
  assert.deepEqual(view({ available: true, state: 'ready' }, [...FILES]), { state: 'ready' }, 'it runs, so nothing is missing');
});

test('the folder of onnxruntime.dll comes from the lock that the worker is started with', t => {
  const own = path.join(root, 'profile'), before = process.env.RUYI_SEMANTIC_GEMMA2_ROOT; fs.mkdirSync(own);
  t.after(() => { if (before === undefined) delete process.env.RUYI_SEMANTIC_GEMMA2_ROOT; else process.env.RUYI_SEMANTIC_GEMMA2_ROOT = before; });
  process.env.RUYI_SEMANTIC_GEMMA2_ROOT = own; assert.equal(api.semanticRuntimeLibraryFolder(), '', 'no lock: only the folder of Windows is looked at');
  const inventory = ['darwin/arm64/libonnxruntime.dylib', 'win32/arm64/onnxruntime.dll', 'win32/x64/onnxruntime.dll'].map(name => ({ path: 'onnxruntime-node/bin/napi-v6/' + name }));
  fs.writeFileSync(path.join(own, 'asset-lock.json'), JSON.stringify({ runtimeRoot: own, runtimeInventory: inventory }));
  assert.equal(api.semanticRuntimeLibraryFolder(), path.join(own, 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6', 'win32', 'x64'));
});

test('the page names the files and where the runtime is found, in both languages', async () => {
  const pub = path.join(__dirname, '../../ruyi-workbench/app/public'), { paintSemanticStatus } = await import(require('node:url').pathToFileURL(path.join(pub, 'js/settings-catalog.js')).href);
  for (const language of ['zh-CN', 'en-US']) {
    const texts = JSON.parse(fs.readFileSync(path.join(pub, 'locales', language + '.json'), 'utf8')), line = { dataset: {} };
    paintSemanticStatus({ doc: { getElementById: () => line }, config: {}, t: (key, params = {}) => texts[key].replace(/\{\{(\w+)\}\}/g, (_, name) => params[name]),
      status: { semanticRuntime: { state: 'cooldown', reason: 'runtime_missing', missing: ['MSVCP140.dll', 'VCRUNTIME140.dll'] } } });
    assert.match(line.textContent, /Visual C\+\+/); assert.match(line.textContent, /MSVCP140\.dll, VCRUNTIME140\.dll/); assert.match(line.textContent, /https:\/\/aka\.ms\/vc14\/vc_redist\.x64\.exe/);
  }
});

test('the log that is handed on has no title of a task and no name of the user in it', async () => {
  await api.readConfig();   // every start reads the settings, and that makes the folders
  await api.createMissionContainer({ title: '给王总的离职方案' });
  api.logEvent({ kind: 'http_unhandled', path: path.join(home, 'Desktop', '表.xlsx'), stack: ['at x (' + home + path.sep + 'app.js:1:2)', JSON.stringify({ inner: home })] });
  api.logEvent({ kind: 'mission_container_created', missionId: 'old', title: '旧版写的离职标题' }); api.logEvent({ kind: 'steward_act_dismissed', label: '旧版写的按钮' });
  api.logEvent({ kind: 'other', title: 'this one stays' });
  const { lines } = await api.readLogTailSnapshot(50), text = lines.join('\n');
  assert.ok(lines.length >= 2 && lines.every(line => JSON.parse(line).kind), 'every line is still readable');
  assert.match(text, /mission_container_created/); assert.match(text, /"missionId":"old"/); assert.match(text, /this one stays/); assert.doesNotMatch(text, /离职|按钮|张 三/); assert.match(text, /表\.xlsx/);
});

test('every way a home folder is written becomes ~, and nobody else is touched', onWindows, () => {
  const clean = text => api.withoutHomePath(text, ['C:\\Users\\Al Bo']);
  for (const [from, to] of [['C:\\Users\\Al Bo\\x.txt', '~\\x.txt'], ['c:/users/al bo', '~'], ['"C:\\\\Users\\\\Al Bo\\\\x"', '"~\\\\x"'], ['file:///C:/Users/Al%20Bo/x', 'file:///~/x'],
    ['.claude/projects/C--Users-Al-Bo-Documents', '.claude/projects/~-Documents'], ['(C:\\Users\\Al Bo)', '(~)'], ['C:\\Users\\Al Bo.', '~.'],
    ['EPERM: /c/Users/Al Bo/x', 'EPERM: ~/x'], ['/mnt/c/Users/Al Bo', '~'], ['cut at C:\\Users\\Al B', 'cut at ~'], ['{"error":"at C:\\\\Users\\\\A"}', '{"error":"at ~"}'],
    ['{"a":"{\\"b\\":\\"C:/Users/Al\\"}"}', '{"a":"{\\"b\\":\\"~\\"}"}'], ['file:///C:/Users/Al%2', 'file:///~'], ['projects/C--Users-Al-', 'projects/~'], ['C:\\Users\\Al…', '~…']]) assert.equal(clean(from), to);
  for (const other of ['C:\\Users\\Al Bob\\x', 'C:\\Users\\Al Bo.old\\x', 'C:\\Users\\Al\\x', 'C:\\Users\\Public', 'C:\\Users\\', 'D:\\Al Bo\\x', 'Al Bo']) assert.equal(clean(other), other);
  assert.equal(api.withoutHomePath('C:\\x', ['C:\\']), 'C:\\x', 'a whole drive names nobody');
});

test('the short form of the home folder that TEMP has, in the log and in the details of the health check', onWindows, t => {
  const before = process.env.TEMP; t.after(() => { process.env.TEMP = before; });
  for (const temp of ['C:\\Users\\FIRSTN~1\\AppData\\Local\\Temp', 'C:\\Users\\FIRSTN~1\\AppData\\Local\\Temp\\2']) {
    process.env.TEMP = temp;
    assert.equal(api.withoutHomePath('EPERM: ' + temp + '\\x and C:/Users/FIRSTN~1/y'), 'EPERM: ~' + temp.slice(17) + '\\x and ~/y');
  }
  process.env.TEMP = 'D:\\Temp'; assert.equal(api.withoutHomePath('D:\\Temp\\x'), 'D:\\Temp\\x', 'a folder of nobody');
  assert.deepEqual(api.healthToHandOn([{ id: 'data-writable', ok: false, detail: 'EPERM: ' + home + '\\.ruyi-workbench\\x' }]), [{ id: 'data-writable', ok: false, detail: 'EPERM: ~\\.ruyi-workbench\\x' }]);
});
