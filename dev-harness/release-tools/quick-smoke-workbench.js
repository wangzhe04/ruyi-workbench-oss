'use strict';
// Short check of a built workbench ZIP in an isolated home, with patient time limits, for use between rebuilds.
// It does not replace dev-harness/release-package-acceptance.js. Usage:
//   node quick-smoke-workbench.js <repo root> <Ruyi-slim.zip|Ruyi-full.zip> <new output folder>
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process');
const [root, zip, out] = process.argv.slice(2).map(p => path.resolve(p));
const { releaseEnvironment } = require(path.join(root, 'dev-harness/lib/release-checks'));
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require(path.join(root, 'dev-harness/lib/fake-openai-provider'));
const { killOwnTree } = require(path.join(root, 'dev-harness/lib/kill-own-tree'));
const { getFreePort } = require(path.join(root, 'dev-harness/free-port'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (value, label) => { if (!value) failures++; console.log((value ? 'PASS ' : 'FAIL ') + label); return value; };
const version = process.env.SMOKE_VERSION || JSON.parse(fs.readFileSync(path.join(root, 'ruyi-workbench/package.json'), 'utf8')).version;
const nativeTools = JSON.parse(fs.readFileSync(path.join(root, 'facts.json'), 'utf8')).nativeTools;

async function session(bundle, label, exe) {
  const data = path.join(out, label + '-data'), env = releaseEnvironment(path.join(out, label + '-home'), data), port = await getFreePort();
  const work = path.join(out, label + '-work'); fs.mkdirSync(work);
  const made = path.join(work, 'made.txt');
  const fake = await startFakeProvider({ handler: req => req.messages.some(m => m.role === 'tool')
    ? [...textFrames('SMOKE_OK'), usageFrame(8, 4)] : toolCallFrames('file_write', { path: made, content: 'written by the package' }, 'call_1') });
  const child = cp.spawn(path.join(bundle, exe ? 'Ruyi.exe' : 'runtime/node/node.exe'),
    [...(exe ? [] : [path.join(bundle, 'app/server.js')]), 'serve', '--port', String(port)], { cwd: bundle, env, windowsHide: true, stdio: 'ignore' });
  const started = Date.now(); let token = '';
  const call = async (route, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${route}`, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(180000),
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { 'x-wcw-token': token } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const text = await r.text(); if (!r.ok) throw Error(`${route}: HTTP ${r.status} ${text.slice(0, 200)}`);
    try { return JSON.parse(text); } catch { return text; }
  };
  try {
    let health = null;
    while (!health && child.exitCode === null && Date.now() - started < 180000) { try { health = await call('/health'); } catch { await sleep(300); } }
    if (!ok(health?.version === version, `${label}: starts and reports ${version} after ${Date.now() - started} ms`)) return;
    token = (await call('/api/bootstrap', {})).token;
    const status = await call('/api/status');
    ok(path.resolve(status.dataRoot) === data, label + ': uses the isolated data folder');
    ok(String(await call('/')).includes('如意'), label + ': serves the interface');
    const counts = await call('/api/tools/workbench_self_status', { section: 'counts' });
    ok(counts.result?.counts?.nativeTools === nativeTools, `${label}: ${nativeTools} built-in tools`);
    await call('/api/config', { confirm: true, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, schedulerEnabledV1: false, stewardEnabledV1: false,
      permissionMode: 'bypass', defaultWorkspace: work, activeProvider: 'smoke', providers: [{ id: 'smoke', label: 'Smoke', type: 'openai-compat',
        baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model' }] }] });
    const created = await call('/api/sessions', { cwd: work, title: 'smoke' });
    const stream = await call('/api/chat/stream', { sessionId: (created.session || created).id, cwd: work, message: 'Write the file.' });
    ok(JSON.stringify(stream).includes('SMOKE_OK'), label + ': a turn with a tool call finishes');
    ok(fs.existsSync(made), label + ': the tool wrote the file');
    let state = ''; const from = Date.now();
    while (state !== 'ready' && Date.now() - from < (Number(process.env.SMOKE_MODEL_SECONDS) || 300) * 1000) { state = (await call('/api/status')).semanticRuntime?.state || ''; if (state !== 'ready') await sleep(1000); }
    ok(state === 'ready', `${label}: local search model is ready after ${Math.round((Date.now() - started) / 1000)} s (state ${state})`);
  } catch (error) { ok(false, label + ': ' + error.message); }
  finally {
    const gone = new Promise(r => child.exitCode === null ? child.once('exit', r) : r());
    if (child.exitCode === null) killOwnTree(child);
    await Promise.race([gone, sleep(15000)]); await fake.close();
  }
}

async function acc(bundle) {
  const env = releaseEnvironment(path.join(out, 'acc-home'), path.join(out, 'acc-data')), dir = path.join(bundle, 'mcp/ai-computer-control');
  const python = path.join(dir, 'python_embed/python.exe');
  const run = (label, exe, args) => {
    const t = Date.now(), r = cp.spawnSync(exe, args, { cwd: dir, env, encoding: 'utf8', timeout: 1500000, windowsHide: true, maxBuffer: 1 << 26 });
    fs.writeFileSync(path.join(out, label.replace(/\W+/g, '-') + '.log'), (r.stdout || '') + (r.stderr || ''));
    ok(r.status === 0, `full: ${label} (${Math.round((Date.now() - t) / 1000)} s)`); return r;
  };
  run('install ACC offline', python, ['-I', '-B', '-X', 'utf8', path.join(dir, 'install.py'), '--ensure']);
  const again = run('install ACC again', python, ['-I', '-B', '-X', 'utf8', path.join(dir, 'install.py'), '--ensure']);
  ok(/already installed/.test(again.stdout), 'full: the second run changes nothing');
  run('ACC answers over MCP', path.join(env.ACC_INSTALL_DIR, 'runtime/python/python.exe'), ['-B', '-X', 'utf8', path.join(dir, 'tests/smoke_stdio.py')]);
}

(async () => {
  fs.mkdirSync(out);
  const bundle = path.join(out, 'pkg'); fs.mkdirSync(bundle);
  cp.execFileSync(path.join(process.env.SystemRoot, 'System32/tar.exe'), ['-xf', zip, '-C', bundle], { stdio: 'inherit', windowsHide: true });
  const full = fs.existsSync(path.join(bundle, 'mcp/ai-computer-control/install.py'));
  ok(JSON.parse(fs.readFileSync(path.join(bundle, 'package.json'), 'utf8')).version === version, `${full ? 'full' : 'slim'}: package says ${version}`);
  for (const exe of [false, true]) await session(bundle, (full ? 'full' : 'slim') + (exe ? '-exe' : '-node'), exe);
  if (full) await acc(bundle);
  console.log(failures ? `QUICK SMOKE: ${failures} FAILED` : 'QUICK SMOKE: ALL PASS'); process.exit(failures ? 1 : 0);
})().catch(error => { console.error(error); process.exit(1); });
