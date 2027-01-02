'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { releaseEnvironment } = require('../lib/release-checks');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'first-lists-'));
const data = path.join(root, 'data'), desktop = 'ai-computer-control';
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), {
  TMPDIR: root, RUYI_BUNDLED_COMPONENTS: '0', WCW_TEST_DESKTOP_PROBE_DELAY_MS: '0',
});
const app = loadServerInternals(['serveApi', 'readConfig', 'getCapabilities', 'collectBridgedToolsForTurn',
  'flushWorkbenchLogs', 'RUNTIME'], { withEval: true });
after(async () => {
  await app.flushWorkbenchLogs();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});
app.RUNTIME.token = 'fixture';
// Run the real routes, caches, picker and catalog in process. No sockets or external programs.
const probe = app.__eval(`(() => {
  bootCliPathProbes = { beforeListen: false, pending: new Set() };
  _claudePathProbe = { at: Date.now(), value: '' };
  networkAnchors = () => [];
  probeRgAsync = existsExecutableAsync = probeGitCliAsync = async () => false;
  desktopMcpRootPlan = () => [{ kind: 'repo', root: paths.data }];
  desktopPythonCandidates = () => [{ command: process.execPath, args: [], source: 'test' }];
  const state = { calls: 0, sync: 0, done: false, answer: 'full', hold() { this.gate = new Promise(open => { this.open = open; }); this.done = false; } };
  state.hold();
  probeDesktopPython = () => { state.sync++; return ''; };
  probeDesktopPythonAsync = async () => {
    state.calls++;
    await state.gate;      // the search lasts until the test lets it end, so that nothing here is measured against a clock
    state.done = true;
    return state.answer;
  };
  getMcpClient = async entry => ({ listTools: async () => entry.id === DESKTOP_MCP_SERVER_ID ? [{ name: 'desktop_fixture' }] : [] });
  return state;
})()`);

async function get(url) {
  const req = { method: 'GET', url, headers: { host: '127.0.0.1:' + app.RUNTIME.port, 'x-wcw-token': app.RUNTIME.token }, socket: { remoteAddress: '127.0.0.1' } };
  let status, body;
  await app.serveApi(req, { writeHead(code) { status = code; this.headersSent = true; }, end(text) { body = JSON.parse(text); this.writableEnded = true; } }, url);
  assert.equal(status, 200, url);
  assert.equal(body.ok, true);
  return body;
}
// Something else is held, and the answer must come all the same. The time only ends a test that would wait for ever.
async function meanwhile(work, what) {
  let timer;
  try { return await Promise.race([work, new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(what)), 60000); })]); } finally { clearTimeout(timer); }
}
const routes = ['/api/agent-roles', '/api/skills', '/api/mcp/connectors'];
async function timed(t, name, work) {
  const start = performance.now(), value = await work;
  const ms = Math.round(performance.now() - start);
  t.diagnostic(name + ' ' + ms + ' ms');
  return { value, ms, done: probe.done };
}

test('fresh lists and a desktop turn share one slow search', async t => {
  const lists = Promise.all(routes.map(route => timed(t, route, get(route))));
  const { value: config } = await timed(t, 'fresh readConfig', app.readConfig());
  const other = timed(t, 'turn without desktop', app.collectBridgedToolsForTurn(config, { only: [] }));
  const turn = timed(t, 'desktop turn', app.collectBridgedToolsForTurn(config, { only: [desktop] }));
  const first = await meanwhile(lists, 'the lists wait for the search'), unrelated = await meanwhile(other, 'a turn without the desktop waits for the search');
  const file = path.join(data, 'config.json'), before = fs.readFileSync(file, 'utf8');
  probe.open();
  const tools = await turn;
  await app.getCapabilities(config);
  const warm = await Promise.all(routes.map(route => timed(t, 'warm ' + route, get(route))));
  await t.test('readers return the known entries while discovery is still running', () => {
    for (const [i, answer] of first.entries()) {
      assert.ok(!answer.done, routes[i]);
      assert.equal(answer.value.desktopMcp?.probing, true);
    }
    assert.ok(first[0].value.roles.length && first[1].value.skills.length);
    assert.equal(first[1].value.capabilitiesPending, true);
    assert.ok(!first[2].value.connectors.some(c => c.id === desktop));
  });
  await t.test('a thread that explicitly selected desktop gets its tool on this turn', async () => {
    assert.equal(unrelated.done, false, 'an unrelated turn can still use the partial catalog');
    assert.ok(tools.done);
    assert.ok(tools.value.tools.some(tool => tool.function.name.endsWith('__desktop_fixture')));
  });
  await t.test('settled answers include desktop without saving the discovered command', () => {
    assert.ok(warm[0].value.mcpServers.some(c => c.id === desktop));
    assert.ok(warm[2].value.connectors.some(c => c.id === desktop && c.commandOrUrl === process.execPath));
    assert.ok(!warm[1].value.capabilitiesPending);
    assert.ok(warm.every(answer => !answer.value.desktopMcp?.probing));
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.deepEqual([probe.calls, probe.sync, probe.done], [1, 0, true]);
  });
});

test('five minutes later the search runs again behind the lists, which go on with the component that was found', async () => {
  const calls = probe.calls;
  app.__eval(`(() => { for (const row of desktopPythonCache.values()) row.at -= DESKTOP_PYTHON_OK_CACHE_MS; fs.rmSync(desktopPythonDiskCachePath(), { force: true }); })()`);
  probe.hold();
  const [roles, skills, servers] = await meanwhile(Promise.all(routes.map(get)), 'the lists wait for the search');
  assert.equal(probe.done, false, 'nobody waited for it');
  assert.ok(roles.mcpServers.some(c => c.id === desktop)); assert.ok(servers.connectors.some(c => c.id === desktop && c.commandOrUrl === process.execPath));
  assert.deepEqual([roles, skills, servers].map(one => one.desktopMcp?.probing), [undefined, undefined, undefined], 'nothing is missing, so the page has nothing to follow');
  probe.open(); await app.__eval('awaitDesktopMcpKnown')(await app.readConfig());
  for (; !probe.done;) await new Promise(setImmediate);
  assert.deepEqual([probe.calls, probe.sync], [calls + 1, 0]);
});

test('not found the last time: who looks at the record does not wait for the next search, a turn does', async () => {
  const config = await app.readConfig(), known = app.__eval('awaitDesktopMcpKnown');
  const script = app.__eval('(() => { const before = desktopMcpConsoleScript; desktopMcpConsoleScript = () => null; return before; })()');
  const forget = age => app.__eval(`(() => { for (const row of desktopPythonCache.values()) ${age}; fs.rmSync(desktopPythonDiskCachePath(), { force: true }); })()`);
  try {
    probe.open(); probe.answer = ''; forget('{ row.at = 0; row.value = null; }'); await known(config);
    assert.equal(app.__eval('detectDesktopMcp')(), null);
    forget('row.at -= DESKTOP_PYTHON_MISS_CACHE_MS'); probe.hold(); probe.answer = 'full';
    const calls = probe.calls;
    const record = await meanwhile(app.__eval('collectAudit')(config, { limit: 5 }), 'the record waits for the search');
    assert.deepEqual([record.ok, record.sources.desktop, probe.done], [true, 'unavailable', false]);
    assert.equal(probe.calls, calls + 1, 'the look itself has started the next search');
    const turn = known(config).then(() => probe.done);
    probe.open();
    assert.equal(await turn, true, 'what was installed meanwhile is not called missing once more');
    assert.equal(app.__eval('detectDesktopMcp')().command, process.execPath);
  } finally { probe.answer = 'full'; probe.open(); app.__eval('state => { desktopMcpConsoleScript = state; }')(script); }
});

test('the three views also work during CLI discovery and keep a manual desktop command', async () => {
  fs.mkdirSync(data, { recursive: true });
  const file = path.join(data, 'config.json'), calls = probe.calls;
  fs.writeFileSync(file, JSON.stringify({ desktopMcp: { enabled: true, autodetect: true, command: 'manual', args: ['one'] } }));
  const finish = app.__eval(`(() => {
    const pending = bootCliPathProbes.pending;
    let release;
    const look = new Promise(resolve => { release = () => { pending.delete(look); resolve(); }; });
    pending.add(look);
    return release;
  })()`);
  const reading = Promise.all(routes.map(get));
  try {
    const answers = await meanwhile(reading, 'still waiting for CLI paths');
    assert.ok(answers.every(answer => !answer.desktopMcp?.probing));
    assert.ok(answers[2].connectors.some(c => c.id === desktop && c.commandOrUrl === 'manual' && c.argsCount === 1));
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).desktopMcp.command, 'manual');
    assert.equal(probe.calls, calls);
  } finally { finish(); await reading; }
});

test('cold PATH fallbacks overlap and a repeated command is only tried once', async () => {
  const seen = [], release = [];
  const pick = app.__eval('pickPythonAsync');
  const probe = candidate => {
    seen.push(candidate.command);
    if (candidate.command === 'local') return 'core';
    return new Promise(done => release.push(done));
  };
  const candidates = [
    { command: 'local', source: 'repo-venv' }, { command: 'local', source: 'PYTHON' },
    { command: 'python', source: 'system-path' }, { command: 'python3', source: 'system-path' },
    { command: 'py', args: ['-3'], source: 'python-launcher' },
  ].map(candidate => ({ ...candidate, requireExisting: false }));
  const result = pick(data, {}, { candidates, probe });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(seen, ['local', 'python', 'python3', 'py']);
  release[2]('full'); release[1]('full'); release[0]('core');
  assert.equal((await result).command, 'python3', 'first Full in search order wins even if it answered later');
});
