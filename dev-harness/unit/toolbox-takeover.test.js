'use strict';
// A component is looked for on its port, and ports are shared by all accounts of a computer. A program that we did not start is
// taken over only when Windows says that it runs under our account; otherwise the own component starts on a free port. The own
// component is asked about, too, when it answers for the first time: somebody else can take the port while it loads. Real
// registrations, real processes, the real way of a recording. What Windows says is replaced where another account is needed.
require('../lib/self-isolate-home');
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), cp = require('node:child_process');
const { getFreePort } = require('../free-port'), { killOwnTree } = require('../lib/kill-own-tree');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-takeover-'))), data = path.join(root, 'data');
fs.mkdirSync(data);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
const registry = path.join(process.env.RUYI_TOOLBOX_HOME, 'components'), FAKE = path.join(__dirname, '..', 'lib', 'fake-local-recognizer.js');
fs.mkdirSync(registry, { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['PrivacyGateway', 'ToolboxHooks', 'toolboxServices', 'toolboxLocalRecipient', 'invalidateToolboxCache',
  'transcribeAudioViaProvider', 'resolveAsrProvider', 'readConfig', 'mutateConfig', 'toolboxListeningRows']);
const NAME = 'takeover-' + path.basename(root).slice(-6), children = [], servers = [];
const windowsSays = app.ToolboxHooks.ownListener;
const ledger = id => path.join(root, id + '.ndjson');
const arrived = id => fs.existsSync(ledger(id)) ? fs.readFileSync(ledger(id), 'utf8').trim().split('\n').length : 0;

function enter(id, { port, args = [FAKE], sendsOut = false, env = {} } = {}) {
  fs.writeFileSync(path.join(registry, id + '.json'), JSON.stringify({ schema: 1, id, kind: 'service', name: id, version: '1.0.0', storesText: false, sendsOut, licences: [{ part: 'code', name: 'fixture', licence: 'Apache-2.0' }],
    run: { command: process.execPath, args, cwd: root, env: { FAKE_REC_NAME: NAME, FAKE_REC_LEDGER: ledger(id), FAKE_REC_TEXT: 'own words', ...env } },
    service: { port, portEnv: 'FAKE_REC_PORT', health: '/health', component: NAME }, provides: [{ type: 'asr', basePath: '/v1', model: id + '-clip' }] }));
  app.invalidateToolboxCache();
}
async function register(id, { during, ...more } = {}) {
  enter(id, more);
  const started = app.ToolboxHooks.reconcile(); await during?.(); await started;
  await app.mutateConfig(config => { Object.assign(config, { asrProviderId: 'toolbox-' + id, asrModel: id + '-clip' }); });
  return app.toolboxServices.get(id);
}
async function clip() {
  const { provider, asrModel } = app.resolveAsrProvider(await app.readConfig());
  return app.transcribeAudioViaProvider(provider, asrModel, { audio: Buffer.from('SYNTHETIC-SPOKEN-BYTES'), contentType: 'audio/wav', filename: 'a.wav', language: '', prompt: '' });
}
// It knows the public name and version and answers like the component.
async function stranger(port) {
  const got = [], server = http.createServer((req, res) => { req.resume(); req.on('end', () => { if (req.url !== '/health') got.push(req.url); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(req.url === '/health' ? { ok: true, component: NAME, version: '1.0.0' } : { text: 'words of the stranger' })); }); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  servers.push(server); return { got, close: () => { server.closeAllConnections(); return new Promise(resolve => server.close(resolve)); } };
}
async function byHand(port, id) {
  const child = cp.spawn(process.execPath, [FAKE], { env: { ...process.env, FAKE_REC_NAME: NAME, FAKE_REC_PORT: String(port), FAKE_REC_LEDGER: ledger(id), FAKE_REC_TEXT: 'by hand' }, stdio: 'ignore', windowsHide: true }); children.push(child);
  for (let i = 0; i < 300; i++) { if (await fetch('http://127.0.0.1:' + port + '/health').then(r => r.ok, () => false)) return child; await new Promise(r => setTimeout(r, 100)); }
  throw new Error('the program by hand did not start');
}
test.before(() => app.mutateConfig(config => { Object.assign(config, { privacyModeV1: 'off', credentialEncryptionV1: true, autoImportMcpServers: false, desktopMcp: { enabled: false, autodetect: false } }); return {}; }));
test.after(async () => {
  app.ToolboxHooks.stopAllSync();
  for (const child of children) killOwnTree(child);
  for (const server of servers) { server.closeAllConnections(); server.close(); }
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && [...app.toolboxServices.values()].some(e => e.child && e.child.exitCode === null && !e.child.signalCode)) await new Promise(r => setTimeout(r, 100));
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a file is still open */ }
});

test('[T1] Windows names the process behind a port, and only when it is ours', { skip: process.platform !== 'win32' }, async () => {
  const mine = await stranger(0), port = servers.at(-1).address().port;
  assert.equal(await windowsSays(port), process.pid);
  assert.equal(await windowsSays(135), -1, 'the RPC service of Windows runs under another account');
  await mine.close(); assert.equal(await windowsSays(port), -1, 'nobody listens');
});
// CIM goes through all connections of the computer for one port: seconds with some thousands of them, and it was asked twice (2027-01-01: 13 s).
test('[T1b] who listens is asked of netstat; the account only when it is not the process that was just started; CIM only without netstat', { skip: process.platform !== 'win32' }, async t => {
  const real = cp.execFile, asked = []; let netstat = '', after = '', whole = true, refuses = null, script = { error: null, text: 'own 4711\r\n' }; t.after(() => { cp.execFile = real; });
  cp.execFile = (program, args, _options, done) => { const name = path.win32.basename(program).toLowerCase(); asked.push(name === 'netstat.exe' ? 'netstat' : /\$first = @\(Listening\)/.test(args.at(-1)) ? 'cim' : 'account ' + /\$first = @\(([\d, ]+)\)/.exec(args.at(-1))[1]);
    if (name === 'netstat.exe' && refuses) throw refuses;
    const text = name !== 'netstat.exe' ? script.text : asked.filter(one => one === 'netstat').length > 1 ? (after === 'gone' ? '' : after || netstat) : netstat; setImmediate(() => done(name !== 'netstat.exe' ? script.error : text ? null : Object.assign(new Error('no such program'), { code: 'ENOENT' }), text)); return { on() {}, once() {}, pid: 0, stdout: { readableEnded: whole } }; };
  const row = (pid, at = '127.0.0.1:9000', from = '0.0.0.0:0', word = 'LISTENING') => `  TCP    ${at}         ${from}              ${word}       ${pid}\r\n`, other = row(8, '127.0.0.1:9001'), ask = async (...words) => { asked.length = 0; return windowsSays(9000, ...words); };
  netstat = other + row(4711) + row(0, '127.0.0.1:9000', '127.0.0.1:55555', 'TIME_WAIT');
  assert.deepEqual([await ask(4711), asked], [4711, ['netstat']], 'the process that was just started listens itself');
  assert.deepEqual([await ask(99), asked], [4711, ['netstat', 'account 4711', 'netstat']], 'the interpreter behind a launcher, or a program by hand');
  after = other + row(5); assert.equal(await ask(), -1, 'somebody else listens by now'); after = ''; after = 'gone'; assert.deepEqual([await ask(), asked], [4711, ['netstat', 'account 4711', 'netstat', 'cim']], 'netstat does not answer the second time: the long way'); after = '';
  script = { error: Object.assign(new Error('exit 4'), { code: 4 }), text: '' }; assert.equal(await ask(), -1, 'another account'); script = { error: Object.assign(new Error('blocked'), { code: 1 }), text: '' }; assert.equal(await ask(), 0, 'PowerShell is not allowed');
  script = { error: null, text: 'own 4711\r\n' }; netstat += row(5, '0.0.0.0:9000'); assert.deepEqual([await ask(4711), asked[1]], [4711, 'account 5, 4711'], 'two listen: one of them may be somebody else, each is looked at');
  netstat = other; assert.deepEqual([await ask(4711), asked], [-1, ['netstat']], 'nobody listens'); netstat = ''; assert.deepEqual([await ask(4711), asked], [4711, ['netstat', 'cim']], 'no netstat: the long way');
  netstat = row(4711); whole = false; assert.deepEqual([await ask(4711), asked], [4711, ['netstat', 'cim']], 'the list was cut off: the row of somebody else may be missing'); whole = true;
  refuses = Object.assign(new Error('spawn EPERM'), { code: 'EPERM', syscall: 'spawn' }); assert.deepEqual([await ask(4711), asked], [4711, ['netstat', 'cim']], 'this computer does not let it run');
  refuses = Object.assign(new Error('closing'), { code: 'work_data.maintenance_busy' }); await assert.rejects(ask(4711), { code: 'work_data.maintenance_busy' }); assert.deepEqual(asked, ['netstat'], 'maintenance has begun: nothing else is started');
});
test('[T1c] the rows of netstat in other languages of Windows', () => {
  const text = ['', 'Aktive Verbindungen', '', '  Proto  Lokale Adresse         Remoteadresse          Status           PID', '  TCP    0.0.0.0:9000           0.0.0.0:0              ABH\u00d6REN         12', '  TCP    [::]:9000              [::]:0                 ABH\u00d6REN         7', '  TCP    192.168.1.5:9000       0.0.0.0:0              ABH\u00d6REN         13',
    '  TCP    127.0.0.1:9000         127.0.0.1:50000        HERGESTELLT     14', '  TCP    127.0.0.1:19000        0.0.0.0:0              ABH\u00d6REN         15', '  TCP    [fe80::1%12]:9000      [::]:0                 A L\'\u00c9COUTE      16', '  UDP    0.0.0.0:9000           *:*                                    17'].join('\r\n');
  assert.deepEqual(app.toolboxListeningRows(text, 9000), [7, 12]); assert.deepEqual(app.toolboxListeningRows(text, 19000), [15]); assert.deepEqual(app.toolboxListeningRows(text, 80), []); assert.equal(app.toolboxListeningRows('Access denied', 80), null);
});
test('[T1d] a new component stands in the settings while it still loads: a page that is opened meanwhile knows it', async () => {
  app.ToolboxHooks.ownListener = async () => process.pid; let while_ = null;
  const entry = await register('slow', { port: await getFreePort('127.0.0.1'), env: { FAKE_REC_LATE: '1500' }, during: async () => { for (let i = 0; i < 2000 && !(app.toolboxServices.get('slow')?.pid > 0); i++) await new Promise(r => setTimeout(r, 10)); while_ = { state: app.toolboxServices.get('slow').state, there: (await app.readConfig()).providers.some(one => one.id === 'toolbox-slow') }; } });
  assert.deepEqual(while_, { state: 'starting', there: true }); assert.equal(entry.state, 'running'); assert.equal((await clip()).text, 'own words');
});
test('[T1e] one that moved to another port stands in the settings with it at once, not only when a slow one beside it is ready too', async () => {
  const port = await getFreePort('127.0.0.1'), other = await stranger(port); app.ToolboxHooks.ownListener = async () => 0; let seen = null;
  enter('moved', { port });
  await register('slowest', { port: await getFreePort('127.0.0.1'), env: { FAKE_REC_LATE: '4000' }, during: async () => {
    const at = async () => (await app.readConfig()).providers.find(one => one.id === 'toolbox-moved')?.baseUrl;
    for (let i = 0; i < 2000 && app.toolboxServices.get('slowest')?.state !== 'running' && (app.toolboxServices.get('moved')?.state !== 'running' || !(await at())?.includes(':' + app.toolboxServices.get('moved').port + '/')); i++) await new Promise(r => setTimeout(r, 10));
    seen = { slowest: app.toolboxServices.get('slowest').state, moved: app.toolboxServices.get('moved').port !== port && await at() === `http://127.0.0.1:${app.toolboxServices.get('moved').port}/v1` };
  } });
  assert.deepEqual(seen, { slowest: 'starting', moved: true }); assert.deepEqual(other.got, []);
  for (const id of ['moved', 'slowest']) fs.rmSync(path.join(registry, id + '.json')); app.invalidateToolboxCache(); await app.ToolboxHooks.reconcile();
});
test('[T2] a program whose account is another one or cannot be found out gets nothing; the own component starts beside it', async () => {
  const port = await getFreePort('127.0.0.1'), other = await stranger(port);
  app.ToolboxHooks.ownListener = async () => 0;
  const entry = await register('own', { port });
  assert.deepEqual([entry.state, entry.owned, entry.port !== port], ['running', true, true]);
  const answer = await clip(); assert.equal(answer.text, 'own words', JSON.stringify(answer));
  assert.deepEqual(other.got, []); assert.equal(arrived('own'), 1);
});
test('[T3] a component started by hand under our account is used, Windows is asked once, and again after its process has gone', async () => {
  const port = await getFreePort('127.0.0.1'), child = await byHand(port, 'hand'), asked = [];
  app.ToolboxHooks.ownListener = async p => { asked.push(p); return asked.length === 1 ? child.pid : 0; };
  const entry = await register('hand', { port });
  assert.deepEqual([entry.state, entry.owned, entry.port], ['running', false, port]);
  for (let i = 0; i < 3; i++) assert.equal((await clip()).text, 'by hand');
  assert.deepEqual(asked, [port], 'not on every recording');
  const gone = new Promise(resolve => child.once('exit', resolve)); killOwnTree(child); await gone;
  const other = await stranger(port), answer = await clip();
  assert.equal(answer.text, 'own words', JSON.stringify(answer)); assert.deepEqual(other.got, []); assert.deepEqual(asked, [port, port, entry.port]); assert.equal(entry.owned, true);
});
test('[T4] the own component does not start while a stranger sits at its old address: the recording goes nowhere', async () => {
  const port = await getFreePort('127.0.0.1'), other = await stranger(port);
  app.ToolboxHooks.ownListener = async () => 0;
  const entry = await register('broken', { port, args: ['-e', 'process.exit(1)'] });
  assert.equal(entry.state, 'failed');
  await app.mutateConfig(config => { config.providers.find(p => p.id === 'toolbox-broken').baseUrl = 'http://127.0.0.1:' + port + '/v1'; });
  const answer = await clip(); assert.equal(answer.failure?.code, 'asr.upstream_unreachable', JSON.stringify(answer)); assert.deepEqual(other.got, []);
});
test('[T5] with protection before sending a taken-over program is no local recipient, and the own component takes its place', async () => {
  const port = await getFreePort('127.0.0.1'), child = await byHand(port, 'kept');
  app.ToolboxHooks.ownListener = async () => child.pid;
  const entry = await register('kept', { port }); assert.deepEqual([entry.state, entry.owned], ['running', false]);
  assert.equal(app.toolboxLocalRecipient('http://127.0.0.1:' + port + '/v1/audio/transcriptions'), null);
  await app.mutateConfig(config => { config.privacyModeV1 = 'enhanced'; });
  const answer = await clip(); assert.equal(answer.text, 'own words', JSON.stringify(answer)); assert.deepEqual([entry.owned, entry.port !== port, arrived('kept')], [true, true, 1]);
});
for (const mode of ['off', 'enhanced']) test('[T6] a stranger takes the port while the own component loads: it gets nothing, the component starts once more on a free port (protection ' + mode + ')', async () => {
  await app.mutateConfig(config => { config.privacyModeV1 = mode; });
  const port = await getFreePort('127.0.0.1'), id = 'late-' + mode, asked = []; let other;
  app.ToolboxHooks.ownListener = async p => { asked.push(p); return p === port ? -1 : process.pid; };
  const entry = await register(id, { port, env: { FAKE_REC_LATE: '1500' }, during: async () => { while (!(app.toolboxServices.get(id)?.pid > 0)) await new Promise(r => setTimeout(r, 10)); other = await stranger(port); } });
  assert.deepEqual([entry.state, entry.owned, entry.port !== port, asked], ['running', true, true, [port, entry.port]]);
  const answer = await clip(); assert.equal(answer.text, 'own words', JSON.stringify(answer));
  assert.deepEqual(other.got, []); assert.equal(arrived(id), 1);
});
test('[T7] when Windows names a stranger on the free port as well, the component counts as not started and the recording goes nowhere', async () => {
  await app.mutateConfig(config => { config.privacyModeV1 = 'off'; });
  const port = await getFreePort('127.0.0.1'), asked = []; app.ToolboxHooks.ownListener = async p => { asked.push(p); return -1; };
  const entry = await register('nowhere', { port });
  assert.deepEqual([entry.state, entry.error, entry.port !== port, asked.includes(port), asked.includes(entry.port)], ['failed', 'port-taken', true, true, true]);
  assert.equal((await clip()).failure?.code, 'asr.upstream_unreachable'); assert.equal(arrived('nowhere'), 0);
});
for (const mode of ['off', 'enhanced']) test('[T8] the card has no room: the real component is told, and the second one of the toolbox hears the sentence (protection ' + mode + ')', async () => {
  await app.mutateConfig(config => { config.privacyModeV1 = mode; });
  app.ToolboxHooks.ownListener = async () => process.pid;
  for (const id of ['asr-shim', 'asr-stream']) fs.rmSync(ledger(id), { force: true });
  await register('asr-shim', { port: await getFreePort('127.0.0.1'), env: { FAKE_REC_FULL: '1', FAKE_REC_TEXT: 'on the processor' } });
  assert.equal((await clip()).text, 'on the processor', 'alone it computes on the processor');
  await register('asr-stream', { port: await getFreePort('127.0.0.1'), env: { FAKE_REC_TEXT: 'quickly' } });
  await app.mutateConfig(config => { Object.assign(config, { asrProviderId: 'toolbox-asr-shim', asrModel: 'asr-shim-clip' }); });
  const answer = await clip(); assert.deepEqual([answer.text, answer.providerId, answer.failure], ['quickly', 'toolbox-asr-stream', undefined], JSON.stringify(answer));
  const told = id => fs.readFileSync(ledger(id), 'utf8').trim().split('\n').map(line => JSON.parse(line)).map(row => [row.url, row.noRoom, row.marker]);
  assert.deepEqual(told('asr-shim'), [['/v1/audio/transcriptions', 'processor', true], ['/v1/audio/transcriptions', 'refuse', true]]);
  assert.deepEqual(told('asr-stream'), [['/v1/audio/transcriptions', undefined, true]]);
  // The second one says that it may pass a recording on. The user did not choose it, so it is not asked, and the first one computes.
  await register('asr-stream', { port: await getFreePort('127.0.0.1'), sendsOut: true, env: { FAKE_REC_TEXT: 'quickly' } });
  await app.mutateConfig(config => { Object.assign(config, { asrProviderId: 'toolbox-asr-shim', asrModel: 'asr-shim-clip' }); });
  assert.equal((await clip()).text, 'on the processor'); assert.equal(told('asr-shim').at(-1)[1], 'processor'); assert.equal(arrived('asr-stream'), 1);
});
