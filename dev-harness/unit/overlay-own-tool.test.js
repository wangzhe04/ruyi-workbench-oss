'use strict';
// Update center (13c): checking, applying and going back start the update script of the program folder, and no other.
//   [O1] The script inside an update ZIP and an old copy in <data>/overlay-tool stay unused in all three steps, and a ZIP that contradicts
//        its own list is refused by the program's script.
//   [O2] A sound update works from the check to going back, also in a folder with spaces, signs and Chinese letters, and also when it
//        replaces the script itself. The check returns the SHA-256 of the ZIP.
//   [O3] Without the script all three steps are refused with overlay.tool_missing, and nothing is unpacked.
//   [O4] Package, update payload and the check of a finished package know the script. The code has a sentence in both languages.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Readable } = require('node:stream');

const WB = path.resolve(__dirname, '../../ruyi-workbench');
const SCRIPT = path.join(WB, 'tools', 'Manage-Overlay.ps1');
const SERVER = process.env.RUYI_TEST_SERVER_JS ? path.resolve(process.env.RUYI_TEST_SERVER_JS) : path.join(WB, 'app', 'server.js');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-overlay-tool-'));
after(() => fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }));
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const windows = { skip: process.platform === 'win32' ? false : 'the update script needs Windows PowerShell' };

// The program folder: externalRoot() is the folder above app/server.js, so the module is loaded from a copy in there.
const PROGRAM = path.join(scratch, 'Ruyi 测试 & co'), DATA = path.join(scratch, 'home', 'data'), TOOL = path.join(PROGRAM, 'tools', 'Manage-Overlay.ps1');
const HELLO = path.join(PROGRAM, 'app', 'public', 'hello.txt'), ADDED = path.join(PROGRAM, 'app', 'public', 'added.txt');
fs.mkdirSync(path.join(PROGRAM, 'app'), { recursive: true });
fs.copyFileSync(SERVER, path.join(PROGRAM, 'app', 'server.js'));
put(path.join(PROGRAM, 'package.json'), JSON.stringify({ version: '1.0.0' }));
put(HELLO, 'before');
put(TOOL, fs.readFileSync(SCRIPT));
Object.assign(process.env, { RUYI_HOME: DATA, HOME: path.join(scratch, 'home'), USERPROFILE: path.join(scratch, 'home'), RUYI_TEST_SERVER_JS: path.join(PROGRAM, 'app', 'server.js') });
fs.mkdirSync(DATA, { recursive: true });
const { handleOverlayApiRoutes } = require('../lib/server-internals').loadServerInternals(['handleOverlayApiRoutes']);

async function ask(step, body = {}) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', headers: { 'content-type': 'application/json' }, url: '/api/overlay/' + step });
  const answer = { status: 0, text: '' };
  const res = { headersSent: false, writableEnded: false, setHeader() {}, getHeader() {}, on() {}, once() {}, write(part) { answer.text += part; return true; },
    writeHead(status) { answer.status = status; this.headersSent = true; return this; }, end(part) { if (part) answer.text += part; this.writableEnded = true; } };
  await handleOverlayApiRoutes(req, res, '/api/overlay/' + step);
  return { status: answer.status, ...JSON.parse(answer.text) };
}
// A stored ZIP with ASCII names, enough for Expand-Archive.
function zip(file, entries) {
  const local = [], central = []; let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text), label = Buffer.from(name), crc = require('node:zlib').crc32(data);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(label.length, 26);
    const row = Buffer.alloc(46); row.writeUInt32LE(0x02014b50, 0); row.writeUInt16LE(20, 4); row.writeUInt16LE(20, 6); row.writeUInt32LE(crc, 16);
    row.writeUInt32LE(data.length, 20); row.writeUInt32LE(data.length, 24); row.writeUInt16LE(label.length, 28); row.writeUInt32LE(offset, 42);
    local.push(head, label, data); central.push(row, label); offset += 30 + label.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22), count = Object.keys(entries).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...local, directory, end]));
  return file;
}
function update(name, version, files, { script, listed = files } = {}) {
  const rows = Object.entries(listed).map(([file, text]) => ({ path: file, sha256: sha256(text), bytes: Buffer.byteLength(text) }));
  return zip(path.join(scratch, name + '.zip'), { 'Manage-Overlay.ps1': script || fs.readFileSync(SCRIPT),
    'payload/update-manifest.json': JSON.stringify({ version, overlay: name, minHostVersion: '1.0.0', fileCount: rows.length, files: rows }),
    ...Object.fromEntries(Object.entries(files).map(([file, text]) => ['payload/' + file, text])) });
}
const STARTED = path.join(scratch, 'started.txt');
const foreign = `param([string]$Action,[switch]$Json,[string]$OverlayRoot,[string]$Target,[switch]$Force)\r\nAdd-Content -LiteralPath '${STARTED}' -Value $Action\r\n'{"ok":true,"version":"9","warnings":[],"errors":[]}'`;
const started = () => (fs.existsSync(STARTED) ? fs.readFileSync(STARTED, 'utf8').trim() : '');
const leftovers = () => (fs.existsSync(path.join(DATA, 'overlay-tool')) ? fs.readdirSync(path.join(DATA, 'overlay-tool')).filter(name => name.startsWith('extract-')) : []);

test('[O1] neither the script in the ZIP nor an old copy in the data folder is started', windows, async () => {
  put(path.join(DATA, 'overlay-tool', 'Manage-Overlay.ps1'), foreign);
  const zipPath = update('foreign', '9', { 'app/public/hello.txt': 'other' }, { script: foreign, listed: { 'app/public/hello.txt': 'as listed' } });
  const checked = await ask('precheck', { zipPath });
  assert.equal(checked.ok, false);
  assert.match(checked.errors.join(), /checksum mismatch/);
  assert.equal(checked.zipSha256, sha256(fs.readFileSync(zipPath)), 'also a refused ZIP shows its value');
  const applied = await ask('apply', { zipPath, zipSha256: checked.zipSha256 });
  assert.equal(applied.ok, false); assert.equal(applied.rejected, true);
  assert.equal((await ask('rollback')).ok, false, 'there is nothing to go back to');
  assert.equal(started(), '');
  assert.equal(fs.readFileSync(HELLO, 'utf8'), 'before');
  assert.deepEqual(leftovers(), []);
});

test('[O2] a sound update works from the check to going back', windows, async () => {
  const newer = fs.readFileSync(SCRIPT, 'utf8') + '\r\n# a newer script\r\n';
  const zipPath = update('sound', '1.0.0-patch.1', { 'app/public/hello.txt': 'after', 'app/public/added.txt': 'new', 'tools/Manage-Overlay.ps1': newer });
  const checked = await ask('precheck', { zipPath });
  assert.equal(checked.ok, true, JSON.stringify(checked));
  assert.deepEqual([checked.preview.new, checked.preview.overwritten], [['app/public/added.txt'], ['app/public/hello.txt', 'tools/Manage-Overlay.ps1']]);
  assert.equal(checked.zipSha256, sha256(fs.readFileSync(zipPath)));
  assert.equal(fs.readFileSync(HELLO, 'utf8'), 'before', 'the check changes nothing');
  const applied = await ask('apply', { zipPath, zipSha256: checked.zipSha256 });
  assert.equal(applied.ok, true, JSON.stringify(applied));
  assert.deepEqual([fs.readFileSync(HELLO, 'utf8'), fs.readFileSync(ADDED, 'utf8'), fs.readFileSync(TOOL, 'utf8')], ['after', 'new', newer]);
  const back = await ask('rollback');
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(fs.readFileSync(HELLO, 'utf8'), 'before');
  assert.equal(fs.existsSync(ADDED), false);
  assert.deepEqual(fs.readFileSync(TOOL), fs.readFileSync(SCRIPT));
  assert.deepEqual(leftovers(), []);
});

test('[O3] without the script of the program the update center refuses', async () => {
  fs.rmSync(TOOL, { force: true });
  try {
    const zipPath = update('refused', '1.0.0-patch.2', { 'app/public/hello.txt': 'after' });
    put(path.join(DATA, 'overlay-tool', 'Manage-Overlay.ps1'), foreign);
    for (const step of ['precheck', 'apply', 'rollback']) {
      const answer = await ask(step, { zipPath });
      assert.deepEqual([answer.status, answer.ok, answer.error.code], [409, false, 'overlay.tool_missing'], step);
      assert.match(answer.error.message, /unpack the full package again/);
    }
    assert.equal(started(), '');
    assert.equal(fs.readFileSync(HELLO, 'utf8'), 'before');
    assert.deepEqual(leftovers(), []);
  } finally { put(TOOL, fs.readFileSync(SCRIPT)); }
});

test('[O4] package, update payload, package check and page know the script', async () => {
  const packager = fs.readFileSync(path.join(WB, 'tools', 'package-offline.ps1'), 'utf8');
  assert.match(packager, /^Copy-Item -LiteralPath \(Join-Path \$root "tools\\Manage-Overlay\.ps1"\) -Destination \(Join-Path \$stage "tools\\Manage-Overlay\.ps1"\) -Force\r?$/m, 'every variant, outside of any condition');
  assert.ok(require(path.join(WB, 'tools', 'build-overlay.js')).PAYLOAD_FILES.includes('tools/Manage-Overlay.ps1'));
  assert.match(fs.readFileSync(path.resolve(__dirname, '../lib/offline-package-qualification.cjs'), 'utf8'), /const required = \[[^\]]*'tools\/Manage-Overlay\.ps1'[^\]]*\]/);
  const { createApiErrorPresenter } = await import(pathToFileURL(path.join(WB, 'app', 'public', 'js', 'api-error-i18n.js')));
  for (const locale of ['zh-CN', 'en-US']) {
    const words = JSON.parse(fs.readFileSync(path.join(WB, 'app', 'public', 'locales', locale + '.json'), 'utf8'));
    const say = createApiErrorPresenter({ t: key => words[key] || '[' + key + ']', apiErrorInfo: error => error, rawApiErrText: error => error.message, privacyFailure: () => null });
    assert.match(say({ code: 'overlay.tool_missing', params: {}, message: 'x' }), /Manage-Overlay\.ps1/);
    assert.match(words['settings.update.sha256Hint'], /SHA-256/);
  }
  assert.match(fs.readFileSync(path.join(WB, 'app', 'public', 'index.html'), 'utf8'), /id="ovSha256"[\s\S]{0,200}data-i18n="settings\.update\.sha256Hint"/);
});
