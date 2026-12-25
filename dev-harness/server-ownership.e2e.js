'use strict';
require('./lib/self-isolate-home.js');
// Real serve/MCP processes: no mocked lock, health, or recovery path.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const http = require('http');
const { fixtureChildEnv } = require('./lib/fixture-home');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort, getFreePorts } = require('./free-port');
const { createRunner } = require('./lib/harness');
const { CONFIG_SCHEMA: CURRENT_CONFIG_SCHEMA } = require('../ruyi-workbench/app/server.js');
const t = createRunner('SERVER OWNERSHIP');
const { ok } = t;
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ownership-'));
const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const SERVER = process.env.RUYI_TEST_SERVER_JS || path.join(WB, 'app', 'server.js');
const children = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const envBase = fixtureChildEnv();
function data(name) {
  const dir = path.join(ROOT, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
    configSchema: CURRENT_CONFIG_SCHEMA, permissionMode: 'bypass', stewardEnabledV1: false, schedulerEnabledV1: false,
    autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, enableMcpDropIn: false,
    desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], providers: [],
  }));
  return dir;
}
function spawn(root, port, command = 'serve', nodeArgs = [], extraEnv = {}) {
  const home = path.join(ROOT, 'user'); fs.mkdirSync(home, { recursive: true });
  const child = cp.spawn(process.execPath, [...nodeArgs, SERVER, command, ...(command === 'serve' ? ['--port', String(port)] : [])], {
    cwd: WB, windowsHide: true,
    // Keep runner injection; the fixture environment overrides user home and both AppData roots.
    env: { ...process.env, ...envBase, HOME: home, USERPROFILE: home, RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, ...extraEnv },
  });
  child.output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { child.output = (child.output + chunk).slice(-16000); });
  child.completed = new Promise(resolve => child.once('close', code => resolve(code)));
  children.push(child);
  return child;
}
function request(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 500 }, res => {
      let text = ''; res.on('data', chunk => { text += chunk; });
      res.on('end', () => { try { resolve(JSON.parse(text)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}
async function until(fn, budget = 15000) {
  const deadline = Date.now() + budget;
  do { const value = await fn(); if (value) return value; await sleep(50); } while (Date.now() < deadline);
  return null;
}
const runtime = root => { try { return JSON.parse(fs.readFileSync(path.join(root, 'runtime.json'), 'utf8')); } catch { return null; } };
async function ready(child, root) {
  const record = await until(() => { const r = runtime(root); return r && r.pid === child.pid ? r : null; });
  if (!record || !(await request(record.port))?.ok) throw new Error('serve failed: ' + child.output.slice(-1200));
  return record;
}
async function exited(child) {
  const code = await until(() => child.exitCode !== null ? { code: child.exitCode } : null);
  if (!code) throw new Error('child did not exit: ' + child.output.slice(-1200));
  await child.completed;
  return code.code;
}
async function stop(child) {
  if (child && child.exitCode === null) killOwnTree(child);
  if (child) await child.completed;
}
function pending(root) {
  const file = path.join(root, 'sessions', 'sess_ownership.interventions.ndjson');
  fs.writeFileSync(file, JSON.stringify({ id: 'lease_pending', sessionId: 'sess_ownership', type: 'permission',
    status: 'pending', requestedAt: new Date().toISOString(), toolName: 'Bash', interventionVersion: 0 }) + '\n');
  return file;
}
(async () => {
  try {
    const root = data('active');
    const [portA, portB] = await getFreePorts(2);
    const a = spawn(root, portA); let rtA = await ready(a, root);
    if (process.platform === 'win32') {
      const { startedAt } = rtA;
      rtA = await until(() => { const r = runtime(root); return r?.processStartFileTime ? r : null; }, 90000) || rtA;   // written once the server answers
      ok(rtA.startedAt === startedAt && rtA.pid === a.pid && rtA.port === portA, 'the record with the creation identity is the same record, one field richer');
      ok(/^[1-9]\d{16,18}$/.test(rtA.processStartFileTime), 'serve publishes its Windows process creation identity');
      // A record with a creation identity comes from a version that holds the lock of its folder. Here the lock is free,
      // so the live process of that number, another Ruyi even, does not serve this folder.
      const copiedRoot = data('copied-record');
      fs.writeFileSync(path.join(copiedRoot, 'runtime.json'),
        JSON.stringify({ pid: a.pid, processStartFileTime: rtA.processStartFileTime }));
      const beside = spawn(copiedRoot, await getFreePort()); await ready(beside, copiedRoot);
      ok(a.exitCode === null && (await request(portA))?.overlayId === rtA.overlayId,
        'the number of a live process in the record of a present version does not stop a start on a free folder');
      await stop(beside);
    }
    const pendingFile = pending(root);
    const beforePending = fs.readFileSync(pendingFile, 'utf8');
    const beforeRuntime = fs.readFileSync(path.join(root, 'runtime.json'), 'utf8');
    const b = spawn(root, portB);
    ok(await exited(b) === 1 && /DATA_ROOT_IN_USE|数据目录已有/.test(b.output), 'same root on a different port rejects the second serve');
    ok(fs.readFileSync(pendingFile, 'utf8') === beforePending, 'rejected startup does not cancel the live owner pending decision');
    ok(fs.readFileSync(path.join(root, 'runtime.json'), 'utf8') === beforeRuntime && !fs.existsSync(path.join(root, 'last-start-error.json')), 'refusal leaves owner handshake and startup notice unchanged');
    ok((await request(portA))?.overlayId === rtA.overlayId && a.exitCode === null, 'the first service remains alive with the same identity');

    const alias = path.join(ROOT, 'junction-alias'); fs.symlinkSync(root, alias, 'junction');
    const aliasChild = spawn(alias, await getFreePort());
    ok(await exited(aliasChild) === 1, 'junction alias resolves to the same OS gate');
    if (process.platform === 'win32') {
      const casing = spawn(root.toUpperCase(), await getFreePort());
      ok(await exited(casing) === 1, 'Windows case aliases resolve to the same OS gate');
    }

    // Independent initialization now requires an explicitly issued consumer grant.
    // Keep this fixture's original product serve/ownership/recovery path intact.
    const workspace = path.join(ROOT, 'consumer-workspace'); fs.mkdirSync(workspace);
    const issued = await new Promise((resolve, reject) => {
      const bytes = Buffer.from(JSON.stringify({ op: 'create', label: 'Ownership fixture', workspace, tools: ['file_read'], resources: ['capabilities'] }));
      const req = http.request({ host: '127.0.0.1', port: rtA.port, path: '/api/mcp/consumers', method: 'POST', headers: { 'x-wcw-token': rtA.token, 'content-type': 'application/json', 'content-length': bytes.length } }, res => {
        let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => { try { if (res.statusCode !== 200) throw Error(); resolve(JSON.parse(text)); } catch { reject(Error('Owned consumer setup failed')); } }); res.on('error', reject);
      }); req.setTimeout(10000, () => req.destroy(Error('Owned setup deadline'))); req.on('error', reject); req.end(bytes);
    });
    const entry = Object.values(issued.configuration.mcpServers)[0];
    const mcp = spawn(root, null, 'mcp', [], entry.env);
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'ownership-test', version: '1' } } }) + '\n');
    ok(await until(() => mcp.output.split(/\r?\n/).some(line => { try { const r = JSON.parse(line); return r.id === 1 && r.result?.serverInfo; } catch { return false; } })), 'authenticated independent MCP child can initialize beside the owning serve');
    await stop(mcp);
    ok(fs.readFileSync(pendingFile, 'utf8') === beforePending, 'MCP initialization does not perform serve recovery');

    // killOwnTree force-terminates our verified child; no graceful lease release is required.
    await stop(a);
    const restarted = spawn(root, await getFreePort()); await ready(restarted, root);
    ok(fs.readFileSync(pendingFile, 'utf8').includes('cancelled_restart'), 'after a real process crash a new owner acquires and reconciles the residual pending journal');
    await stop(restarted);

    // Reopening right after closing. The old server runs its real shutdown; its end is drawn out by 4 s, like on a busy
    // computer. The new one is started as soon as the old one stops answering and has to come up, not to say "in use".
    const reopenRoot = data('reopen'), preload = path.join(ROOT, 'slow-exit.js'), close = path.join(ROOT, 'close-now');
    fs.writeFileSync(preload, "const fs=require('fs'),exit=process.exit;process.exit=code=>{fs.writeFileSync(" + JSON.stringify(close + '-begun') + ",'');setTimeout(()=>exit.call(process,code),4000);};const t=setInterval(()=>{if(process.listenerCount('SIGINT')&&fs.existsSync(" + JSON.stringify(close) + ")){clearInterval(t);process.emit('SIGINT');}},50);t.unref();");
    const first = spawn(reopenRoot, await getFreePort(), 'serve', ['--require', preload]), firstRecord = await ready(first, reopenRoot);
    fs.writeFileSync(close, ''); await until(() => fs.existsSync(close + '-begun'), 20000); ok(first.exitCode === null && !(await request(firstRecord.port)), 'the closed server still winds down and holds its folder');
    const reopened = spawn(reopenRoot, await getFreePort()); let reopenedRecord = null; try { reopenedRecord = await until(() => { const r = runtime(reopenRoot); return r && r.pid === reopened.pid ? r : null; }, 40000); } catch { /* below */ }
    ok(Boolean(reopenedRecord) && (await request(reopenedRecord.port))?.ok === true, 'reopened right after closing: it waits for the old one and starts' + (reopenedRecord ? '' : ' — ' + reopened.output.slice(-300)));
    ok(first.exitCode !== null && !fs.existsSync(path.join(reopenRoot, 'last-start-error.json')), 'the old one has ended by then, and no start error is left behind');
    await stop(reopened); await stop(first);

    // The folder was used before: its record names a server that has ended. Two starts at once are still two starts.
    const again = [spawn(reopenRoot, await getFreePort()), spawn(reopenRoot, await getFreePort())], from = Date.now();
    const second = await until(() => again.find(child => child.exitCode !== null), 15000), firstOne = again.find(child => child !== second);
    ok(Boolean(second) && second.exitCode === 1 && /DATA_ROOT_IN_USE|数据目录已有/.test(second.output), 'two starts on a used folder: the second is refused, it does not wait half a minute (' + (Date.now() - from) + ' ms)');
    ok(Boolean(await until(() => runtime(reopenRoot)?.pid === firstOne.pid)), 'and the first one serves'); await stop(firstOne); if (second) await stop(second);

    // The PowerShell that tells when this process began does not answer, as on a computer under load or with it locked down.
    // The server is there all the same, its record without that one field. Ended at that point, the next start goes through.
    if (process.platform === 'win32') {
      const muteRoot = data('mute-powershell'), muteShell = path.join(ROOT, 'mute-shell.js');
      fs.writeFileSync(muteShell, "const cp=require('child_process'),real=cp.execFile;cp.execFile=function(file){return /powershell/i.test(String(file))?{}:real.apply(this,arguments);};");
      const mute = spawn(muteRoot, await getFreePort(), 'serve', ['--require', muteShell]), muteRecord = await ready(mute, muteRoot);
      ok(muteRecord.pid === mute.pid && Boolean(muteRecord.token) && !Object.hasOwn(muteRecord, 'processStartFileTime'), 'a PowerShell that never answers does not hold up the start');
      await stop(mute);
      const afterMute = spawn(muteRoot, await getFreePort()); await ready(afterMute, muteRoot);
      ok(Boolean(await until(() => runtime(muteRoot)?.processStartFileTime, 90000)), 'ended before the field was written: the next start goes through, and completes its own record');
      await stop(afterMute);
    }

    // A power cut can leave runtime.json empty. The start goes on, and the lock alone keeps a second server out.
    const damagedRoot = data('damaged-record'); fs.writeFileSync(path.join(damagedRoot, 'runtime.json'), '');
    const survivor = spawn(damagedRoot, await getFreePort()); await ready(survivor, damagedRoot);
    ok(survivor.exitCode === null, 'an empty runtime.json does not stop a start');
    fs.writeFileSync(path.join(damagedRoot, 'runtime.json'), '\0'.repeat(120));
    const overDamaged = spawn(damagedRoot, await getFreePort());
    ok(await exited(overDamaged) === 1 && /DATA_ROOT_IN_USE|数据目录已有/.test(overDamaged.output) && survivor.exitCode === null,
      'with a damaged record beside a running server, a second serve is still refused');
    await stop(survivor);

    const raceRoot = data('race'); const ports = await getFreePorts(2);
    const racers = [spawn(raceRoot, ports[0]), spawn(raceRoot, ports[1])];
    const winnerRecord = await until(() => runtime(raceRoot));
    const winner = racers.find(child => child.pid === winnerRecord?.pid);
    if (!winner) throw new Error('concurrent startup produced no owner');
    const loser = racers.find(child => child !== winner);
    await ready(winner, raceRoot);
    ok(await exited(loser) === 1 && winner.exitCode === null, 'simultaneous OS binds produce exactly one serving owner');
    await stop(winner);

    if (process.platform === 'win32' || (process.platform === 'linux' && Number(process.versions.node.split('.')[0]) >= 22)) {
      const exitRoot = data('exit-writes');
      const control = path.join(ROOT, 'exit-control');
      const inExit = path.join(ROOT, 'inside-exit');
      const finishExit = path.join(ROOT, 'finish-exit');
      const lateWrite = path.join(exitRoot, 'late-exit-write.txt');
      const preload = path.join(ROOT, 'exit-preload.js');
      fs.writeFileSync(preload, `const fs=require('fs');const timer=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(control)}))return;clearInterval(timer);process.on('exit',()=>{fs.writeFileSync(${JSON.stringify(inExit)},'started');const end=Date.now()+15000;while(!fs.existsSync(${JSON.stringify(finishExit)})&&Date.now()<end)Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25);fs.writeFileSync(${JSON.stringify(lateWrite)},'finished');});process.exit(0);},25);timer.unref();`);
      const exiting = spawn(exitRoot, await getFreePort(), 'serve', ['--require', preload]);
      await ready(exiting, exitRoot);
      fs.writeFileSync(control, 'exit');
      if (!await until(() => fs.existsSync(inExit))) throw new Error('exit fixture did not reach its final write');
      // Remove only this isolated fixture's legacy PID guard: the IPC gate itself must
      // still block recovery, rather than passing solely because runtime.pid is alive.
      fs.unlinkSync(path.join(exitRoot, 'runtime.json'));
      const duringExit = spawn(exitRoot, await getFreePort());
      await until(() => duringExit.exitCode !== null || runtime(exitRoot)?.pid === duringExit.pid);
      ok(duringExit.exitCode === 1 && !fs.existsSync(lateWrite), 'a second serve cannot acquire while the old process is still performing exit-time writes, even without the legacy PID guard');
      await stop(duringExit);
      fs.writeFileSync(finishExit, 'continue');
      await exiting.completed;
      ok(fs.readFileSync(lateWrite, 'utf8') === 'finished', 'the old process completes its exit write before ownership becomes available');
      const afterExit = spawn(exitRoot, await getFreePort()); await ready(afterExit, exitRoot);
      ok(afterExit.exitCode === null, 'ownership becomes available only after the writing process exits');
      await stop(afterExit);
    }

    const legacyRoot = data('legacy-live');
    const innocent = cp.spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { windowsHide: true, env: envBase });
    innocent.completed = new Promise(resolve => innocent.once('close', resolve)); children.push(innocent);
    const legacyRecord = JSON.stringify({ pid: innocent.pid, port: 1, overlayId: 'old-or-reused-pid' });
    fs.writeFileSync(path.join(legacyRoot, 'runtime.json'), legacyRecord);
    const legacyAttempt = spawn(legacyRoot, await getFreePort());
    ok(await exited(legacyAttempt) === 1 && innocent.exitCode === null, 'live legacy or reused PID is conservatively refused without killing the unrelated process');
    ok(fs.readFileSync(path.join(legacyRoot, 'runtime.json'), 'utf8') === legacyRecord, 'legacy refusal does not overwrite identity evidence');
    if (process.platform === 'win32' && rtA.processStartFileTime) {
      // Model PID reuse using the stopped server's real creation identity and
      // the live PID of another isolated process. The latter must stay alive.
      const reusedRoot = data('reused-pid');
      fs.writeFileSync(path.join(reusedRoot, 'runtime.json'),
        JSON.stringify({ pid: innocent.pid, processStartFileTime: rtA.processStartFileTime }));
      const successor = spawn(reusedRoot, await getFreePort());
      await ready(successor, reusedRoot);
      ok(innocent.exitCode === null && runtime(reusedRoot).pid === successor.pid,
        'a reused PID with a different Windows creation identity permits serve without affecting that process');
      await stop(successor);
      const oldRoot = data('legacy-started-at'), oldFile = path.join(oldRoot, 'runtime.json');
      const stale = new Date(Date.now() - 3600000);
      fs.writeFileSync(oldFile, JSON.stringify({ pid: innocent.pid, version: '3.0.2', startedAt: stale.toISOString() }));
      const recent = spawn(oldRoot, await getFreePort());
      ok(await exited(recent) === 1 && innocent.exitCode === null, 'a stale startedAt alone cannot displace a recently written runtime record');
      fs.utimesSync(oldFile, stale, stale);
      const next = spawn(oldRoot, await getFreePort());
      await ready(next, oldRoot);
      ok(innocent.exitCode === null && runtime(oldRoot).pid === next.pid,
        'legacy publication and file timestamps both predate the unrelated Windows process');
      await stop(next);
    }
    await stop(innocent);
    const recovered = spawn(legacyRoot, await getFreePort()); await ready(recovered, legacyRoot);
    ok(recovered.exitCode === null, 'a confirmed dead legacy PID permits startup');
    await stop(recovered);
  } catch (error) { t.fail(error.stack || String(error)); }
  finally {
    for (const child of children) await stop(child);
    if (!t.failures) fs.rmSync(ROOT, { recursive: true, force: true });
    else console.log('[keep] ' + ROOT);
  }
  t.done({ exit: true });
})();
