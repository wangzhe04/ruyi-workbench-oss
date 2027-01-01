'use strict';
// 2027-01-01: a component of Ruyi answered the handshake at once and was ended 15 seconds later without having been asked for its tools, so
// the first message of a thread could not use it. The server had stood still meanwhile: a blocking search for Python. When it woke up, the
// time limits went off first and the answers, long in the pipe, were not read any more.
// Here the server stands still on purpose, until the program has answered and the limit is over.
require('../lib/self-isolate-home');
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-busy-start-'));
const [data, components, program] = ['data', 'components', 'program'].map(name => path.join(root, name));
for (const dir of [data, components, program]) fs.mkdirSync(dir);
// The invented home has a TEMP of its own. What earlier runs found out about Python on this computer is kept there, so nothing is known here.
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_TOOLBOX_HOME: root,
  WCW_BRIDGED_TURN_WAIT_MS: '1500', WCW_BRIDGED_ENTRY_START_TIMEOUT_MS: '1000', WCW_BRIDGED_FIRST_START_WAIT_MS: '4000' });
const app = loadServerInternals(['AwakeTime', 'getMcpClient', 'getBridgedClient', 'resolveServerById', 'findServerById', 'bridgedToolsSince', 'ManagedMcp', 'invalidateMcpRuntime', 'invalidateToolboxCache', 'resolveExternalMcpServers', 'collectBridgedTools', 'collectBridgedToolsForTurn',
  'mcpClients', 'mcpClientPending', 'bridgedCatalogInflights', 'killAllMcpClients', 'readConfig', 'invalidateConfigReads', 'flushWorkbenchLogs'], { withEval: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const setConfig = config => { fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config)); app.invalidateConfigReads(); app.invalidateToolboxCache(); };

// It writes down when it has answered the first question, so that the test knows when the answer is in the pipe.
const script = path.join(program, 'start.js'), answered = path.join(program, 'answered');
fs.writeFileSync(script, `'use strict';
const fs = require('node:fs'), path = require('node:path'), there = process.env.PAPER_WAITS_FOR;
const when = (ready, then) => ready() ? then() : setTimeout(when, 10, ready, then);
let rest = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  const lines = (rest + chunk).split('\\n'); rest = lines.pop();
  for (const line of lines) {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined || process.env.PAPER_SILENT) continue;
    const result = method === 'initialize' ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'paper', version: '1' } }
      : { tools: [{ name: 'paper_read', description: 'Reads.', inputSchema: { type: 'object', properties: {} } }] };
    when(() => !there || fs.existsSync(there), () => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n', () => { if (method === 'initialize') fs.writeFileSync(path.join(__dirname, 'answered'), 'yes'); }));
  }
});
`);
const connector = (id, more = {}) => ({ id, label: id, command: process.execPath, args: [script], cwd: program, enabled: true, ...more });
const settings = (externalMcpServers, more = {}) => ({ privacyModeV1: 'off', toolbox: { autoDiscover: false }, desktopMcp: { enabled: false, autodetect: false }, enableMcpDropIn: false, externalMcpServers, ...more });
function register(id, env = {}, file = script) {
  fs.writeFileSync(path.join(components, id + '.json'), JSON.stringify({ schema: 1, id, kind: 'mcp', name: '读纸', nameEn: 'Read paper', version: '1.0.0', storesText: false, sendsOut: false,
    run: { command: process.execPath, args: [file], cwd: program, env } }));
}
const names = catalog => catalog.tools.map(t => t.function.name);
before(async () => { setConfig(settings([])); await app.readConfig(); });
// Nothing in this process runs until the program has answered and `ms` are over.
function standStill(ms) {
  const began = Date.now(), end = began + 30000;
  while (Date.now() < end && (Date.now() - began < ms || !fs.existsSync(answered))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
  assert.ok(fs.existsSync(answered), 'the program has answered');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
}
afterEach(async () => {
  app.killAllMcpClients();
  for (let i = 0; i < 200 && (app.mcpClientPending.size || app.bridgedCatalogInflights.size); i++) await sleep(20);
  app.invalidateMcpRuntime(); fs.rmSync(answered, { force: true });
});
after(async () => {
  app.killAllMcpClients(); await app.flushWorkbenchLogs();
  for (let left = 40; path.dirname(root) === temp && left && fs.existsSync(root); left--) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* still in use */ } await sleep(250); }
});

test('the answer to the handshake that came while the server stood still counts', async () => {
  const entry = app.resolveExternalMcpServers(settings([connector('one', { startupTimeoutMs: 1000 })]))[0];
  const start = app.getMcpClient(entry);
  standStill(2500);
  const client = await start;
  assert.ok(client, 'before: "initialize timed out" although the answer was there, the program ended, and no second try for a minute');
  assert.deepEqual(client.tools.map(t => t.name), ['paper_read']);
});

test('a program that says nothing is still given up when its time is over', async () => {
  const entry = app.resolveExternalMcpServers(settings([connector('silent', { startupTimeoutMs: 1000, env: { PAPER_SILENT: '1' } })]))[0];
  const began = Date.now();
  assert.equal(await app.getMcpClient(entry), null);
  assert.ok(Date.now() - began >= 950);
});

test('a list of tools that is being put together does not lose the connector over it', async () => {
  const scan = app.collectBridgedTools(settings([connector('two')]));
  for (let left = 1000; !app.mcpClientPending.size && left; left--) await sleep(1);   // the program is being started
  standStill(2500);
  assert.deepEqual(names(await scan), ['two__paper_read'], 'before: the second for its start was over, and the list came without it');
});

test('the first turn waits for the connector as long as the server was awake', async () => {
  const turn = app.collectBridgedToolsForTurn(settings([connector('three')]));
  standStill(2500);
  assert.deepEqual(names(await turn), ['three__paper_read']);
});

test('a turn sees what came right after a list without it was put together', async () => {
  const go = path.join(program, 'go'), config = settings([connector('four', { env: { PAPER_WAITS_FOR: go } })]);
  assert.deepEqual(names(await app.collectBridgedTools(config)), [], 'it is not ready in the time that a start has');
  fs.writeFileSync(go, 'now');
  for (let i = 0; i < 400 && !app.mcpClients.get('four'); i++) await sleep(5);
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(config)), ['four__paper_read'], 'before: the old list was good for another second');
});

test('a component starts without a question about the desktop component', async t => {
  register('paper');
  // The settings as they come: with the desktop component, and nothing known yet about a Python for it.
  const config = settings([], { toolbox: { autoDiscover: true, disabled: [] }, desktopMcp: { enabled: true, command: '', args: [], cwd: '', autodetect: true } });
  setConfig(config);
  const asked = [], real = cp.spawnSync;
  // The same question is asked without blocking as well (execFile). Here it gets no answer before the turn is over.
  const realFile = cp.execFile; let answer = () => {};
  cp.spawnSync = (file, args = [], ...rest) => /ai_computer_control/.test(args.join(' ')) ? (asked.push(file), { status: 1, stdout: '' }) : real(file, args, ...rest);
  cp.execFile = (file, args, options, done) => /ai_computer_control/.test((args || []).join(' ')) ? void new Promise(resolve => { answer = resolve; }).then(() => done(new Error('no'), '')) : realFile(file, args, options, done);
  t.after(() => { cp.spawnSync = real; cp.execFile = realFile; });
  try {
    let tools = [];   // on a busy computer it may take a second turn
    for (const until = Date.now() + 20000; !tools.length && Date.now() < until; await sleep(50)) tools = names(await app.collectBridgedToolsForTurn(config));
    assert.deepEqual(tools, ['toolbox_paper__paper_read']);
    assert.deepEqual(asked, [], 'before: the whole server stood still until every Python of this computer had answered');
    // The same for the questions that every call of a tool asks, whoever it belongs to.
    const entry = app.resolveServerById(config, 'toolbox-paper');
    assert.equal(entry?._toolbox, 'paper');
    assert.equal(app.resolveServerById({ ...config, externalMcpServers: [connector('mine')] }, 'mine')?.command, process.execPath);
    assert.equal(app.resolveServerById(config, 'nobody'), null);
    const client = await app.getBridgedClient('toolbox-paper', config);
    await app.ManagedMcp.runTurn({ sessionId: 'one' }, () => client.callTool('paper_read', {}));
    assert.deepEqual(asked, []);
  } finally { for (let i = 0; i < 20; i++) { answer(); await sleep(5); } }
});

// The program answers when the file is there.
const withComponents = () => { const config = settings([], { toolbox: { autoDiscover: true, disabled: [] } }); setConfig(config); return config; };
const onlyComponents = async work => { for (const file of fs.readdirSync(components)) fs.rmSync(path.join(components, file)); try { await work(); } finally { for (const file of fs.readdirSync(components)) fs.rmSync(path.join(components, file)); app.invalidateToolboxCache(); } };

test('the first turn waits longer for a component that starts for the first time', () => onlyComponents(async () => {
  const go = path.join(program, 'go-first'); register('first', { PAPER_WAITS_FOR: go });
  const turn = app.collectBridgedToolsForTurn(withComponents());
  setTimeout(() => fs.writeFileSync(go, 'now'), 2200);
  assert.deepEqual(names(await turn), ['toolbox_first__paper_read'], 'before: after 1.5 s the turn began, and the model never heard of it');
}));

test('a component that does not come up holds up one turn and not the next, and no thread that does not use it', () => onlyComponents(async () => {
  register('never', { PAPER_SILENT: '1' });
  const config = withComponents(), stop = new AbortController(), stopped = app.collectBridgedToolsForTurn(config, { signal: stop.signal });
  setTimeout(() => stop.abort(), 1700);
  const begin = Date.now(), until = stopped.then(() => Date.now() - begin);
  const later = sleep(2500).then(() => app.collectBridgedToolsForTurn(config)).then(() => Date.now() - begin);
  const other = app.collectBridgedToolsForTurn(config, { only: ['something-else'] }).then(() => Date.now() - begin);
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(config)), []);
  const first = Date.now() - begin;
  assert.ok(first >= 3900, 'the first one waits: ' + first);
  assert.ok(await other < first - 1500, 'the other thread does not: ' + await other);
  assert.ok(await later < first + 1500, 'a turn that came later waits for the rest of the time only: ' + await later + ' after ' + first);
  assert.ok(await until < first - 1500, 'nor one that was stopped: ' + await until);
  assert.equal(app.mcpClientPending.size, 1, 'it is still being started');
  const again = Date.now();
  assert.deepEqual(names(await app.collectBridgedToolsForTurn(config)), []);
  assert.ok(Date.now() - again < 2500, 'nor does the next turn: ' + (Date.now() - again));
}));

test('a component that gave its list once holds up no turn, however long it takes', () => onlyComponents(async () => {
  const silent = path.join(program, 'kept.js');   // the program stays the same, what it does is said by a file beside it
  fs.writeFileSync(silent, `if (require('node:fs').existsSync(__dirname + '/hangs')) process.env.PAPER_SILENT = '1'; require('./start.js');`);
  register('kept', {}, silent);
  const config = withComponents();
  assert.ok(await app.getMcpClient(app.resolveServerById(config, 'toolbox-kept')));
  for (let i = 0; i < 400 && !fs.existsSync(path.join(data, 'component-tools.json')); i++) await sleep(20);
  fs.writeFileSync(path.join(program, 'hangs'), 'yes'); app.killAllMcpClients(); app.invalidateMcpRuntime('toolbox-kept');
  const begin = Date.now(), turn = await app.collectBridgedToolsForTurn(config);
  assert.deepEqual(names(turn), ['toolbox_kept__paper_read']);
  assert.equal(Object.values(turn.route)[0].kept, true);
  assert.ok(Date.now() - begin < 3500, 'the turn goes on with the list from the last time: ' + (Date.now() - begin));
}));

test('the desktop component and a connector that is the same program are looked up in the whole list', () => {
  const own = { enabled: true, command: 'C:/own/python.exe', args: [], autodetect: true }, same = connector('same', { args: ['-m', 'ai_computer_control.server'] });
  assert.equal(app.resolveServerById(settings([], { desktopMcp: own }), 'ai-computer-control')?.command, own.command);
  assert.equal(app.resolveServerById(settings([same], { desktopMcp: own }), 'same'), null, 'it gives way to the desktop component');
  assert.equal(app.resolveServerById(settings([same]), 'same')?.id, 'same');
});

// The place of the desktop component while its Python is still looked for: a caller that can wait gets the answer after the search.
test('only what depends on the desktop component waits for the search for it', async () => {
  const own = { enabled: true, command: path.join(program, 'own.exe') }, same = { ...connector('same'), command: 'ai-computer-control', args: [] };
  const config = settings([connector('mine'), same], { desktopMcp: { enabled: true, command: '', autodetect: true } });
  const HEALTH = '/api/mcp/connectors/health'; let searches = 0, asked = 0;
  const replaced = ['awaitDesktopMcpKnown', 'detectDesktopMcp', 'getMcpClient', 'probeMcpConnector', 'readConfig', 'readJsonBody', 'send'];
  const swap = app.__eval(`given => { const before = { ${replaced} }; ({ ${replaced} } = { ...before, ...given }); return before; }`), answers = [];
  const before = swap({
    awaitDesktopMcpKnown: async about => { searches++; await sleep(20); about.desktopMcp = own; }, detectDesktopMcp: () => { asked++; return null; },
    getMcpClient: async entry => entry.command, probeMcpConnector: async entry => ({ ok: true, command: entry.command }),
    readConfig: async () => ({ ...config }), readJsonBody: async req => req.body, send: (res, answer) => { answers.push(answer); },
  });
  const health = async id => { await app.__eval('handleMcpApiRoutes')({ method: 'POST', url: HEALTH, headers: {}, body: { id } }, {}, HEALTH); return answers.pop(); };
  try {
    assert.equal((await app.findServerById(config, 'mine'))?.command, process.execPath);
    assert.equal(await app.findServerById(config, 'nobody'), null);
    assert.equal(searches, 0, 'another connector has nothing to do with it');
    assert.equal((await app.findServerById({ ...config }, 'ai-computer-control'))?.command, own.command);
    assert.equal(await app.findServerById({ ...config }, 'same'), null, 'it gives way to the desktop component that was found');
    assert.equal(searches, 2);
    // Who starts a connector, and who tries it out for the settings: both wait as well.
    assert.deepEqual([await app.getBridgedClient('mine', { ...config }), searches], [process.execPath, 2]);
    assert.deepEqual([await app.getBridgedClient('ai-computer-control', { ...config }), await app.getBridgedClient('same', { ...config })], [own.command, null]);
    assert.match(JSON.stringify(await health('ai-computer-control')), /own\.exe/);
    assert.match(JSON.stringify(await health('same')), /mcp\.connector_off/);
    assert.equal(asked, 0, 'nobody asks for the Python before the search for it has ended');
  } finally { swap(before); }
});

test('what runs now replaces a list only when nobody gets lost', async () => {
  const config = settings([connector('five'), connector('six')]), entries = app.resolveExternalMcpServers(config);
  const before = kept => ({ tools: [], route: { five__paper_read: { serverId: 'five', toolName: 'paper_read', ...kept } } }), was = before();
  const client = await app.getMcpClient(entries[1]);
  client.tools = [...client.tools, { name: 'paper_scan' }];
  assert.equal(app.bridgedToolsSince(was, entries, config), was, 'five ended meanwhile: its next call starts it again');
  assert.deepEqual(names(app.bridgedToolsSince(before({ kept: true }), entries, config)), ['six__paper_read', 'six__paper_scan'], 'a list from the last time, whose program does not run, holds nobody back');
  assert.deepEqual(names(app.bridgedToolsSince({ tools: [], route: {} }, entries, config)), ['six__paper_read', 'six__paper_scan']);
});

test('a name that a connector without a program would have had goes to the next one, as in a scan', async () => {
  const config = settings([connector('my-srv', { command: path.join(program, 'missing.exe') }), connector('my_srv')]), entries = app.resolveExternalMcpServers(config);
  assert.ok(await app.getMcpClient(entries[1]));
  assert.deepEqual(names(app.bridgedToolsSince({ tools: [], route: {} }, entries, config)), ['my_srv__paper_read']);
});

test('a program that answers the question whether it still lives is not ended, although the server stood still', async () => {
  const client = await app.getMcpClient(app.resolveExternalMcpServers(settings([connector('seven')]))[0]);
  await sleep(50); await new Promise(resolve => setImmediate(resolve));   // its last answer lies before the question, and was read in an earlier round
  const ended = client._endIfSilent(1000);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2500);
  assert.equal(await ended, false, 'before: the program was ended with all calls in it');
  assert.equal(client.dead, false);
});

test('a limit counts the time in which the server was awake', async () => {
  const began = Date.now(); let over = 0;
  app.AwakeTime.after(800, () => { over = Date.now() - began; });
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
  await sleep(100);
  assert.equal(over, 0, 'a limit that went on counting would be over by now');
  for (let i = 0; i < 200 && !over; i++) await sleep(20);
  assert.ok(over >= 1900, 'it has most of its time left afterwards: ' + over);
  const off = app.AwakeTime.after(50, () => { over = 'called off'; }); off();
  await sleep(200);
  assert.notEqual(over, 'called off');
});
