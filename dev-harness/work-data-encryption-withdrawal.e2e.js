#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 155 号文拍板 1：工作数据加密分版本退出，3.1.0 起不再接受新的启用。这件在真 serve（真 01-config、真 13ah 准入、真路由错误翻译）上验：
//   X1 出厂配置：明文根，状态里没有实验开关这一项。
//   X2 一次形状完整的启用请求被稳定码 work_data_setup.enable_withdrawn（409）拒绝，而且数据根、备份目录、数据根旁边一样都没改
//      （没有演练目录、没有密钥头、没有作业，authority 与 config.json 原样）。
//   X3 导出与转明文不受影响 —— 它们走到自己的检查（目录不存在 → path_invalid；明文根上转明文 → mode_conflict）。
//   X4 旧配置里留着的实验开关不起作用：经 POST /api/config 写 true 之后，启用仍被同一个码拒绝。
// 只用合成数据根。已加密的数据仍能读写、导出、恢复、转回明文：见 work-data-production-maintenance / -restore / -disable.browser。
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process'), crypto = require('node:crypto');
const { createRunner } = require('./lib/harness');
const { releaseEnvironment } = require('./lib/release-checks');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port');
const t = createRunner('WORK DATA ENCRYPTION WITHDRAWAL'), { ok } = t;
const server = path.resolve(__dirname, '../ruyi-workbench/app/server.js');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const temp = fs.realpathSync(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-wd-withdrawal-'));
const base = path.join(root, 'base'), home = path.join(root, 'home'), backups = path.join(root, 'backups'), workspace = path.join(root, 'workspace');
for (const dir of [base, home, backups, workspace]) fs.mkdirSync(dir, { recursive: true });
const PASSWORD = 'SYNTHETIC withdrawal gate password only';

function spawnServe(port) {
  const child = cp.spawn(process.execPath, [server, 'serve', '--port', String(port)], { cwd: path.dirname(server), env: releaseEnvironment(home, base), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.output = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { child.output = (child.output + chunk).slice(-16000); });
  child.closed = new Promise(resolve => { child.once('error', () => resolve(null)); child.once('close', code => resolve(code)); });
  return child;
}
async function stop(child) { if (child && child.exitCode === null && child.signalCode === null) killOwnTree(child); if (child) await child.closed; }
async function request(record, route, { method = 'GET', body } = {}) {
  const response = await fetch('http://127.0.0.1:' + record.port + route, { method, headers: { 'x-wcw-token': record.token, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20000) });
  let value = null; try { value = await response.json(); } catch { value = null; }
  return { status: response.status, value };
}
async function ready(child) {
  for (const end = Date.now() + 30000; Date.now() < end;) {
    if (child.exitCode !== null) throw Error('serve exited: ' + child.output.slice(-2000));
    let record; try { record = JSON.parse(fs.readFileSync(path.join(base, 'runtime.json'), 'utf8')); } catch { record = null; }
    if (record?.pid === child.pid) { try { if ((await request(record, '/health')).value?.ok) return record; } catch { /* not yet */ } }
    await sleep(50);
  }
  throw Error('serve readiness deadline');
}
// The maintenance worker capability binds asynchronously after listen on Windows; the refusal sits behind it.
async function settledStatus(record) {
  let last = null;
  for (const end = Date.now() + 20000; Date.now() < end;) {
    last = await request(record, '/api/work-data/status');
    if (last.status === 200 && (process.platform !== 'win32' || last.value?.capabilities?.worker === true)) return last;
    await sleep(100);
  }
  return last;
}
// What a started maintenance job would have created: a rehearsal next to the root, a key header, a claim/intent, anything in the backup folder.
function footprint() {
  const hash = file => { try { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); } catch { return null; } };
  const list = dir => { try { return fs.readdirSync(dir).sort(); } catch { return null; } };
  const serveTemp = (list(path.join(home, 'Temp')) || []).filter(name => /^(?:ruyi-work-data|\.ruyi-work-data|ruyi-maintenance)/i.test(name));
  return { siblings: list(root), backups: list(backups), workData: list(path.join(base, '.work-data')), keyHeader: fs.existsSync(path.join(base, 'work-data-key-v1.json')),
    config: hash(path.join(base, 'config.json')), serveTemp };
}
// v2（审查 4）：作业经 setImmediate 延后执行，回包后立刻拍的足迹证明不了什么。这里在一段固定的观察窗里反复读状态、反复拍足迹：
// 窗内任何一次看到作业、维护态离开 open、或足迹与提交前不同，都算「改了」。没有拒绝时这一窗里作业已在跑，断言会红。
async function settleUnchanged(record, before, windowMs = 8000) {
  const seen = { job: null, phase: null, changed: null, samples: 0 };
  for (const end = Date.now() + windowMs; Date.now() < end;) {
    const status = await request(record, '/api/work-data/status').catch(() => null);
    seen.samples++;
    if (status?.value?.job && !seen.job) seen.job = status.value.job.state || 'present';
    if (status?.value?.maintenance?.phase && status.value.maintenance.phase !== 'open' && !seen.phase) seen.phase = status.value.maintenance.phase;
    const now = JSON.stringify(footprint());
    if (now !== JSON.stringify(before) && !seen.changed) seen.changed = now;
    await sleep(250);
  }
  return seen;
}

(async () => {
  let serve = null;
  try {
    fs.writeFileSync(path.join(base, 'config.json'), JSON.stringify({ configSchema: 14, locale: 'en-US', workDataEncryptionV1: false, permissionMode: 'ask', stewardEnabledV1: false,
      schedulerEnabledV1: false, autoImportClaudeCodeMcp: false, importAgentInstructions: false, includeWorkbenchMcp: false, enableMcpDropIn: false,
      desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], providers: [], defaultWorkspace: workspace }));
    serve = spawnServe(await getFreePort('127.0.0.1'));
    const record = await ready(serve);
    const first = await settledStatus(record);
    ok(first?.status === 200 && !('experimentalEncryption' in first.value) && first.value.authority?.mode === 'plain', 'X1 factory config: a plain root, and status carries no experimental switch');
    const worker = first?.value?.capabilities?.worker === true;
    if (process.platform === 'win32') ok(worker, 'X1 the maintenance worker is advertised (the refusal sits behind it)');
    const authority = first.value.authority, before = footprint();
    const enable = await request(record, '/api/work-data/jobs', { method: 'POST', body: { operation: 'enable', password: PASSWORD, expectedAuthority: authority, backupDirectory: backups } });
    if (worker) ok(enable.status === 409 && enable.value?.error?.code === 'work_data_setup.enable_withdrawn', 'X2 enable is refused with the stable code (' + enable.status + ' ' + enable.value?.error?.code + ')');
    const after = await request(record, '/api/work-data/status');
    const settled = await settleUnchanged(record, before);
    ok(!settled.changed && settled.samples > 3, 'X2 the refusal changed nothing over the settle window: no rehearsal, key header, maintenance record, handoff claim, backup file or config change' + (settled.changed ? ' (now ' + settled.changed + ')' : ''));
    ok(!settled.job && !settled.phase, 'X2 no job appeared and maintenance never left open during the settle window' + (settled.job || settled.phase ? ' (job ' + settled.job + ', phase ' + settled.phase + ')' : ''));
    ok(after.status === 200 && JSON.stringify(after.value?.authority) === JSON.stringify(authority) && after.value?.job === null && after.value?.maintenance?.phase === 'open',
      'X2 authority unchanged, no job, intake still open');
    const missingDir = path.join(root, 'no-such-backup-folder');
    const exported = await request(record, '/api/work-data/jobs', { method: 'POST', body: { operation: 'export', password: PASSWORD, expectedAuthority: authority, backupDirectory: missingDir } });
    if (worker) ok(exported.status === 400 && exported.value?.error?.code === 'work_data_setup.path_invalid', 'X3 export is still admitted up to its own folder check (' + exported.value?.error?.code + ')');
    const disable = await request(record, '/api/work-data/jobs', { method: 'POST', body: { operation: 'disable', password: PASSWORD, expectedAuthority: authority, backupDirectory: backups, confirmPlaintext: true } });
    ok(disable.status === 409 && disable.value?.error?.code === 'work_data_setup.mode_conflict', 'X3 switching a plain root to plaintext keeps its own mode_conflict');

    const beforeOn = footprint();
    const saved = await request(record, '/api/config', { method: 'POST', body: { workDataEncryptionExperimentalV1: true } });
    const again = await request(record, '/api/work-data/jobs', { method: 'POST', body: { operation: 'enable', password: PASSWORD, expectedAuthority: authority, backupDirectory: backups } });
    if (worker) ok(again.status === 409 && again.value?.error?.code === 'work_data_setup.enable_withdrawn', 'X4 the old switch written into the config (' + saved.status + ') does not bring enable back (' + again.value?.error?.code + ')');
    const settledOn = await settleUnchanged(record, { ...beforeOn, config: footprint().config }, 3000);
    ok(!settledOn.changed && !settledOn.job && !settledOn.phase, 'X4 the second refusal changed nothing over the settle window' + (settledOn.changed ? ' (now ' + settledOn.changed + ')' : ''));
    const direct = await request(record, '/api/config', { method: 'POST', body: { workDataEncryptionV1: true } });
    ok(direct.status === 409 && direct.value?.error?.code === 'work_data.encryption_requires_setup', 'X4 the storage switch itself still cannot be flipped by a config patch');
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  finally {
    await stop(serve);
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows may keep a handle briefly; the temp root is isolated */ }
  }
  t.done({ exit: true });
})();
