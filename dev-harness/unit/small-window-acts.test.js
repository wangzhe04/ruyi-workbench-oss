'use strict';
// 165 points 157 and 159: a skill that is open elsewhere is deleted whole or not at all, and the update centre opens no window of its own.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), cp = require('node:child_process'), fs = require('node:fs'), http = require('node:http'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-small-acts-')), skip = process.platform !== 'win32';
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, desktopMcp: { enabled: false, autodetect: false } }));
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['handleApi', 'sendError', 'RUNTIME', 'paths', 'runOverlayPs1']);

test('157: "delete" of a skill that another program holds: an error, and every file of it is still there', { skip }, async () => {
  const server = http.createServer((req, res) => { app.handleApi(req, res, req.url.split('?')[0]).catch(error => app.sendError(res, error)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done)); Object.assign(app.RUNTIME, { token: 't', host: '127.0.0.1', port: server.address().port });
  const dir = path.join(app.paths.skills, 'mine'), names = ['a.md', 'b.md', 'SKILL.md', 'z.md']; fs.mkdirSync(dir, { recursive: true }); for (const name of names) fs.writeFileSync(path.join(dir, name), '---\nname: mine\ndescription: x\n---\nx');
  const remove = async () => { const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/skills`, { method: 'DELETE', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' }, body: JSON.stringify({ id: 'mine', confirm: 'mine' }) }); return { status: answer.status, ...await answer.json() }; };
  const holder = cp.spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [IO.File]::Open('${path.join(dir, 'b.md')}', 'Open', 'Read', 'None'); 'held'; [Console]::In.ReadLine() | Out-Null; $f.Dispose()`], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  try {
    await new Promise(done => holder.stdout.once('data', done));
    const said = await remove(); assert.equal(said.status, 500, JSON.stringify(said)); assert.equal(said.ok, false); assert.deepEqual(fs.readdirSync(dir).sort(), [...names].sort());
    holder.stdin.end('\n'); await new Promise(done => holder.once('close', done));
    assert.equal((await remove()).removed, true); assert.equal(fs.existsSync(dir), false); assert.deepEqual(fs.readdirSync(app.paths.skills), []);
  } finally { holder.kill(); server.closeAllConnections(); server.close(); }
});

test('159: the program that applies an update runs without a window', async () => {
  const real = cp.execFile; let options = null; cp.execFile = (file, args, given, done) => { options = given; done(null, Buffer.from('{"ok":true}'), Buffer.alloc(0)); };
  try { assert.equal((await app.runOverlayPs1('x.ps1', 'Precheck')).ok, true); } finally { cp.execFile = real; }
  assert.equal(options.windowsHide, true, 'closing an empty black window stopped the update half way');
});
