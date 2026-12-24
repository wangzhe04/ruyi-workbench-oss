Object.assign(ThreadWorkspace, createThreadWorkspace({
  io: fs, pathsApi: path, canonicalKey: samePathKey, withinRoot: pathWithinRoot, displayPath: workspaceChangeDisplayPath,
  fileTracker: createAgentWorkspaceChanges, rowHash: rows => crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
  disclose: PrivacyGateway.prepareMultiSourceDisclosure,
}));

let workDataCliHelperHeld = false;
let workDataCliHelperHoldTimer = null;
function workDataCliHelperUnknown(error) {
  if (workDataCliHelperHeld) return true;
  try {
    if (typeof LocalSecretCrypto !== 'undefined') { const inspect=LocalSecretCrypto.helperMayStillRun; if (inspect!==undefined && (typeof inspect!=='function' || inspect.call(LocalSecretCrypto)!==false)) workDataCliHelperHeld=true; }
    if (typeof MigrationHooks !== 'undefined') { const inspect=MigrationHooks.helperMayStillRun; if (inspect!==undefined && (typeof inspect!=='function' || inspect.call(MigrationHooks)!==false)) workDataCliHelperHeld=true; }
    if (typeof WorkDataMaintenanceRuntimeHooks !== 'undefined') { const inspect=WorkDataMaintenanceRuntimeHooks.helperMayStillRun; if (inspect!==undefined && (typeof inspect!=='function' || inspect.call(WorkDataMaintenanceRuntimeHooks)!==false)) workDataCliHelperHeld=true; }
    if (typeof DesktopLifetimeHooks !== 'undefined') { const inspect=DesktopLifetimeHooks.helperMayStillRun; if (inspect!==undefined && (typeof inspect!=='function' || inspect.call(DesktopLifetimeHooks)!==false)) workDataCliHelperHeld=true; }
    if (typeof WorkDataMaintenanceHooks !== 'undefined') { const inspect=WorkDataMaintenanceHooks.helperMayStillRun; if (inspect!==undefined && (typeof inspect!=='function' || inspect.call(WorkDataMaintenanceHooks)!==false)) workDataCliHelperHeld=true; }
  } catch { workDataCliHelperHeld=true; }
  if (workDataCliHelperHeld) return true;
  // A retained OS owner recorded on the failure itself is the same unknown: exiting now
  // would abandon the exclusion the failure still relies on. Walk cause/errors only, bounded,
  // reading flags from data descriptors so a getter, proxy trap or cycle stays unknown.
  const active = new Set(), done = new Set();
  let nodes = 0;
  const retains = (value, depth) => {
    if (value === null || typeof value !== 'object' && typeof value !== 'function') return false;
    if (active.has(value)) return true;
    if (done.has(value)) return false;
    if (depth > 8 || ++nodes > 64) return true;
    active.add(value);
    try {
      for (const name of ['ownershipRetained','helperMayStillRun']) {
        const flag = Object.getOwnPropertyDescriptor(value,name);
        if (!flag) continue;
        if (!Object.hasOwn(flag,'value')) return true;
        if (flag.value === true) return true;
      }
      for (const name of ['cause','errors']) {
        const edge = Object.getOwnPropertyDescriptor(value,name);
        if (!edge) continue;
        if (!Object.hasOwn(edge,'value')) return true;
        if (name === 'cause') { if (retains(edge.value,depth+1)) return true; continue; }
        const errors = edge.value;
        if (!Array.isArray(errors)) return true;
        const length = Object.getOwnPropertyDescriptor(errors,'length');
        if (!length || !Object.hasOwn(length,'value') || !Number.isSafeInteger(length.value) || length.value < 0 || length.value > 64) return true;
        for (let index = 0; index < length.value; index++) {
          const item = Object.getOwnPropertyDescriptor(errors,String(index));
          if (!item || !Object.hasOwn(item,'value') || retains(item.value,depth+1)) return true;
        }
      }
      done.add(value); return false;
    } finally { active.delete(value); }
  };
  try { if (retains(error,0)) workDataCliHelperHeld=true; } catch { workDataCliHelperHeld=true; }
  return workDataCliHelperHeld;
}
function holdWorkDataCliOwner() {
  process.exitCode = 1;
  // A pending Promise is not a process lifetime. Keep the existing kernel owner
  // and helper exclusion even if a later ownership implementation unrefs handles.
  if (workDataCliHelperHoldTimer === null) workDataCliHelperHoldTimer = setInterval(() => {}, 60000);
}
// These commands read config through a recovery writer, so they own the stable base as serve does.
async function withSelectedWorkDataRoot(work) {
  const ownership = await ServerOwnership.acquire([dataRoot()]);
  let failed = false, selected = false, failure, flushFailure;
  try {
    if (typeof WorkDataMaintenanceRuntimeHooks.inspectBoot === 'function') await WorkDataMaintenanceRuntimeHooks.inspectBoot({base:await ServerOwnership.canonicalRoot(dataRoot()),ownership});
    await WorkDataRootHooks.bind(ownership); selected = true; return await work();
  }
  catch (error) { failed = true; failure = error; throw error; }
  finally {
    try {
      if (selected && WorkDataRootHooks.ready()) {
        await configMutateChain.catch(() => {}); await configWriteChain.catch(() => {});
        await flushWorkbenchLogs();
      }
    } catch (error) { flushFailure = error; if (!failed) throw error; }
    finally {
      // The failure that is still in flight carries the same retention evidence as the
      // global readers. Releasing first would drop an exclusion main() then has to hold.
      if (workDataCliHelperUnknown(failure) || workDataCliHelperUnknown(flushFailure)) {
        holdWorkDataCliOwner();
        if (!failed) throw Object.assign(new Error('work_data_setup.native_helper_uncertain'), {code:'work_data_setup.native_helper_uncertain',helperMayStillRun:true,retry:false});
      } else await ownership.release();
    }
  }
}
async function startWorkbenchServe(argv) {
  const served = await startServer(argv);
  // 第116波116b(27号文§11.3): 服务就绪(已 listen、runtime.json 已落)之后才起管家收件箱轮询。
  // stewardEnabledV1 !== true 时 startStewardInbox 立即返回,不建目录、不起 interval、零写入。
  // 失败绝不阻断已经开起来的服务(管家是旁路,不是主链路)。
  await startStewardInbox(await readConfig()).catch(() => {});
  if (typeof WorkDataMaintenanceRuntimeHooks.activateServe === 'function') WorkDataMaintenanceRuntimeHooks.activateServe();
  if(typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.serving)await DesktopLifetimeHooks.serving();
  return served;
}
// 151 阶段 3A(150 号文 W5、149 号文 r48):普通 serve 在只读启动闸门处被「维护没收尾」拒绝时,先按现成的、
// 已审查过的恢复主人自动收尾一次,再重新走完整启动;不再只有隐藏命令能解。
//   - intent_pending:只有「intent 已是 complete、发布与结果都已落盘、交接记录 owned、两个进程都已退出」时
//     recoverCompletedIntent 才会通过(它自己逐项复核并在其余情形类型化拒绝,不重放迁移、不修候选)。
//   - handoff_pending:owned 而无 intent、无本作业结果时,recoverSource 证明源可读、写诊断、撤交接记录,不改源。
// 闸门拒绝发生在 WorkDataRootHooks.bind 之前、所有权已释放,所以这里不会与任何已开始的启动写入竞争。
// 两个恢复主人的契约是「一个新起的、只做这一件事的 doctor 进程拥有整个操作」,所以这里起的正是同一条
// doctor 命令的子进程(同一可执行文件与脚本身份、同一环境),等它自然退出:退出码 0 才算收尾,其余一律不算。
// 自动收尾失败就原样抛出原来的拒绝码(数据根不写 last-start-error:有未收尾 intent 时源必须保持原样)。
const WORK_DATA_BOOT_RECOVERY = Object.freeze({
  'work_data_setup.intent_pending': '--recover-work-data-intent',
  'work_data_setup.handoff_pending': '--recover-work-data-source',
});
// 151 阶段 3A(review 应改 2):机读的「开始自动收尾」标记。桌面壳(RuyiDesktop.cs ServerHost)在 stderr 里认到这串
// 固定字样就把启动等待窗口延长到它自己的上限,并在标题栏显示「正在自动收尾」—— 否则 30 秒到点关窗,KILL_ON_JOB_CLOSE
// 会把正在收尾的 doctor 一起杀掉。标记行只带固定字样与稳定拒绝码,不带路径或自由文本。
const WORK_DATA_BOOT_HEALING_MARKER = 'RUYI-BOOT-HEALING v1';
// 整次自动收尾(所有 doctor 运行与间隔)的总上限;单次 doctor 运行在剩余预算处被停下。桌面壳延长后的窗口
// (RuyiDesktop.cs HealingBootWindowMs = 360 s)大于这个上限加一次普通启动,所以重试永远不会撑爆窗口。
const WORK_DATA_BOOT_HEAL_BUDGET_MS = 300000;
const WORK_DATA_BOOT_RECOVERY_PAUSES_MS = Object.freeze([0, 1000, 3000, 6000]);
// The doctor child reports its failure's cause chain on one tagged stderr line (codes only,
// see workDataRecoveryCauseCodes). Boot retries only when that chain names a cause that
// settles by itself; a definite failure (a broken key, a mismatched result, a missing
// backup) wrapped in the same outer source_recovery_unverified/recovery_unverified code is
// never retried, so an unrecoverable state does not delay boot.
const WORK_DATA_RECOVERY_CAUSES_TAG = 'RUYI-RECOVERY-CAUSES ';
const WORK_DATA_BOOT_TRANSIENT_CAUSES = Object.freeze(new Set([
  // The crashed parent/child PIDs must be proven dead; reaping takes a moment.
  'work_data_claim.recovery_process_pending', 'work_data_host.complete_recovery_process_pending',
  // The two-profile proof observed concurrent metadata noise (antivirus, indexer, a reader
  // holding a file open: Win32 32/33 sharing/lock violation), not a content change.
  'work_data_host.complete_recovery_evidence_changed', 'work_data_host.complete_recovery_source_changed',
  'work_data_backup.metadata_changed', 'work_data_tree.source_changed', 'work_data_backup.idle_win32_32', 'work_data_backup.idle_win32_33',
  // An orphan rehearsal still owned by a dying verifier process.
  'work_data_setup.rehearsal_retained',
]));
// Codes only, from data descriptors of the bounded cause/errors graph (no message, path
// or getter is ever read), outermost first.
function workDataRecoveryCauseCodes(error) {
  const codes = [], seen = new Set(), queue = [error];
  while (queue.length && seen.size < 32) {
    const value = queue.shift();
    if (value === null || typeof value !== 'object' && typeof value !== 'function' || seen.has(value)) continue;
    seen.add(value);
    try {
      const code = Object.getOwnPropertyDescriptor(value, 'code');
      if (code && Object.hasOwn(code, 'value') && typeof code.value === 'string' && /^work_data[a-z0-9_]*\.[a-z0-9_.-]{1,96}$/.test(code.value) && !codes.includes(code.value)) codes.push(code.value);
      const cause = Object.getOwnPropertyDescriptor(value, 'cause');
      if (cause && Object.hasOwn(cause, 'value')) queue.push(cause.value);
      const errors = Object.getOwnPropertyDescriptor(value, 'errors');
      if (errors && Object.hasOwn(errors, 'value') && Array.isArray(errors.value)) for (const item of errors.value.slice(0, 16)) queue.push(item);
    } catch { /* an opaque node only ends this walk */ }
  }
  return codes.slice(0, 16);
}
function workDataRecoveryCausesFrom(stderr) {
  const line = String(stderr || '').split(/\r?\n/).find(row => row.startsWith(WORK_DATA_RECOVERY_CAUSES_TAG));
  if (!line) return null;
  try {
    const value = JSON.parse(line.slice(WORK_DATA_RECOVERY_CAUSES_TAG.length));
    return Array.isArray(value) && value.length <= 16 && value.every(code => typeof code === 'string' && /^work_data[a-z0-9_]*\.[a-z0-9_.-]{1,96}$/.test(code)) ? value : null;
  } catch { return null; }
}
// One doctor child with the ordinary CLI identity, bounded by `timeoutMs`. At the bound the
// child is terminated: the two recovery owners are crash-recovery owners whose every step is
// re-verifiable (a terminated doctor is exactly the crash they classify on the next start), and
// the following ordinary start gates again, so a stopped run can only end in the original refusal.
function runWorkDataRecoveryDoctor(flag, timeoutMs) {
  return new Promise(resolve => {
    let entry, child, timer = null, settled = false;
    const finish = value => { if (settled) return; settled = true; if (timer !== null) clearTimeout(timer); resolve(value); };
    try { entry = WorkDataVerifierEntry.command({ proc: process }); }
    catch { finish({ code: -1, stderr: '' }); return; }
    const args = [...entry.args.slice(0, -1), 'doctor', flag];
    try { child = require('node:child_process').spawn(entry.command, args, { env: process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { finish({ code: -1, stderr: '' }); return; }
    let stderr = '';
    child.stdout.on('data', () => {});
    child.stderr.on('data', chunk => { if (stderr.length < 65536) stderr += chunk; });
    child.on('error', () => finish({ code: -1, stderr }));
    child.on('close', code => finish({ code, stderr }));
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) timer = setTimeout(() => {
      try { child.kill(); } catch { /* already gone */ }
      finish({ code: -2, stderr, timedOut: true });
    }, timeoutMs);
  });
}
const WORK_DATA_BOOT_GUIDANCE = Object.freeze({
  'work_data_setup.intent_pending': '上一次工作数据加密/停用没有收尾，自动收尾也没能确认结果，如意没有改动任何数据。请先完全退出如意再启动一次；仍然如此时，在「帮助 → 查看日志」里把最后几行发给支持人员。 / The last work data encryption change did not finish and could not be completed automatically; nothing was changed. Quit Ruyi completely and start it again; if this keeps happening, send the last lines of Help > View logs to support.',
  'work_data_setup.handoff_pending': '上一次工作数据维护进程没有正常交接，自动核对没能完成，如意没有改动任何数据。请先完全退出如意（包括后台的维护进程）再启动一次。 / The last work data maintenance process did not hand off cleanly and the automatic check could not finish; nothing was changed. Quit Ruyi completely (including any background maintenance process) and start it again.',
});
async function recoverWorkDataBoot(error) {
  let code = '';
  try { code = String(error?.code || ''); } catch { code = ''; }
  const flag = Object.hasOwn(WORK_DATA_BOOT_RECOVERY, code) ? WORK_DATA_BOOT_RECOVERY[code] : null;
  if (!flag) return false;
  // Only the readonly pre-bind gate qualifies: a bound root means boot work has begun.
  try { if (WorkDataRootHooks.ready()) return false; } catch { return false; }
  try {
    if (typeof WorkDataMaintenanceRuntimeHooks.helperMayStillRun === 'function' && WorkDataMaintenanceRuntimeHooks.helperMayStillRun() !== false) return false;
  } catch { return false; }
  const started = Date.now();
  let outcome = null, detail = '';
  for (const pause of WORK_DATA_BOOT_RECOVERY_PAUSES_MS) {
    if (pause > 0) {
      if (Date.now() - started + pause >= WORK_DATA_BOOT_HEAL_BUDGET_MS) break;
      await new Promise(resolve => setTimeout(resolve, pause));
    }
    // Recheck the existing host after the lease release or retry delay, before starting a new doctor.
    await DesktopLifetimeHooks.connect();
    const remaining = WORK_DATA_BOOT_HEAL_BUDGET_MS - (Date.now() - started);
    if (remaining <= 0) break;
    // Extend the desktop boot window only when this process is actually starting recovery.
    if (!outcome) console.error(`[start] ${WORK_DATA_BOOT_HEALING_MARKER} ${code}: 正在自动收尾上一次没有完成的工作数据维护… / completing the unfinished work data maintenance automatically…`);
    outcome = await runWorkDataRecoveryDoctor(flag, remaining);
    if (outcome.code === 0) break;
    if (outcome.timedOut) { detail = 'work_data_setup.boot_recovery_timeout'; break; }
    // Only stable codes are kept: never the doctor's message, path or stack text.
    const causes = workDataRecoveryCausesFrom(outcome.stderr);
    detail = causes && causes.length ? causes[0] : (/work_data(?:_[a-z0-9]+)*\.[a-z0-9_]{1,96}/.exec(String(outcome?.stderr || '')) || [''])[0];
    const transient = causes ? causes.some(cause => WORK_DATA_BOOT_TRANSIENT_CAUSES.has(cause)) : WORK_DATA_BOOT_TRANSIENT_CAUSES.has(detail);
    if (!transient) break;
  }
  if (!outcome || outcome.code !== 0) {
    console.error(`[start] ${code}${detail ? ' (' + detail + ')' : ''}: ${WORK_DATA_BOOT_GUIDANCE[code]}`);
    return false;
  }
  console.log(`[start] ${code}: recovered automatically (doctor ${flag}); starting normally`);
  return true;
}
// The serve composition is single-shot per process (13au acquireServe), so the gate is
// asked once more *before* it: the same readonly inspectBoot ordinary CLI commands run
// under a plain ServerOwnership lease. Only its two maintenance refusals lead to the
// doctor child; the real startServer then gates again exactly as before, so a failed or
// skipped recovery still ends in the original refusal. A busy root (another owner) or a
// missing gate simply skips this step. A refusal that may still have a native helper
// running keeps the lease (main() then holds, exactly like withSelectedWorkDataRoot).
async function preflightWorkDataBoot() {
  if (typeof WorkDataMaintenanceRuntimeHooks.inspectBoot !== 'function') return false;
  let ownership, refusal = null;
  try { ownership = await ServerOwnership.acquire([dataRoot()]); } catch { return false; }
  try { await WorkDataMaintenanceRuntimeHooks.inspectBoot({ base: await ServerOwnership.canonicalRoot(dataRoot()), ownership }); }
  catch (error) { refusal = error; }
  if (refusal && workDataCliHelperUnknown(refusal)) { holdWorkDataCliOwner(); throw refusal; }
  await ownership.release();
  return refusal ? recoverWorkDataBoot(refusal) : false;
}
async function serveWithWorkDataBootRecovery(argv) {
  // The preflight takes a data-root IPC lease and can launch a recovery doctor.
  // Settle any declared desktop host first. startServer reuses this connection.
  await DesktopLifetimeHooks.connect();
  // 155 §4.3: opened again right after closing. Wait here, before anything about the data is read: the Ruyi that closes may
  // still be moving it, and finishAtStart passes over a move whose folder somebody holds. One that does not close is
  // refused below as ever.
  await ServerOwnership.waitForClosing?.([dataRoot()]);
  // 3.2: a move of the data that was interrupted between two renames is finished before anything reads the data.
  if (typeof DataBackupHooks.finishAtStart === 'function') await DataBackupHooks.finishAtStart();
  await preflightWorkDataBoot();
  return startWorkbenchServe(argv);
}
// The two hidden recovery doctor commands report their failure's cause codes on one tagged
// stderr line for the boot auto-heal above (codes only; the human output is unchanged).
function reportWorkDataRecoveryCauses(error) {
  try { const codes = workDataRecoveryCauseCodes(error); if (codes.length) console.error(WORK_DATA_RECOVERY_CAUSES_TAG + JSON.stringify(codes)); } catch { /* reporting never masks the failure */ }
}
// P2-4: the explicit operational exit for the boot-root preference. It never opens
// the data root, starts a serve, runs a migration or the ordinary doctor: it asks the
// single preference owner for its record and removes exactly that record through the
// CAS receipt the owner just returned. A missing owner, an unreadable record and a
// refused removal are typed refusals; no data file is written or fabricated here, and
// an absent record is an idempotent success.
async function clearBootRootPreference() {
  const refusal = (suffix, cause) => Object.assign(Error('work_data_setup.' + suffix),
    { code: 'work_data_setup.' + suffix, retry: false, ...(cause === undefined ? {} : { cause }) });
  const hooks = typeof WorkDataMaintenanceRuntimeHooks === 'undefined' ? null : WorkDataMaintenanceRuntimeHooks;
  // The owner is installed when 13au loads; ask its idempotent seam once more so a future
  // reordering of 13aw cannot make this operational exit unavailable. Failure falls
  // through to the typed refusal below instead of inventing an owner here.
  if (hooks && typeof WorkDataRuntimeHost !== 'undefined' && WorkDataRuntimeHost
    && typeof WorkDataRuntimeHost.installRootPreference === 'function') {
    try { WorkDataRuntimeHost.installRootPreference(); } catch { /* typed refusal below */ }
  }
  const owner = hooks && typeof hooks === 'object' ? hooks.rootPreference : null;
  if (!owner || typeof owner !== 'object' || typeof owner.inspect !== 'function' || typeof owner.remove !== 'function')
    throw refusal('root_preference_unavailable');
  let observed;
  try { observed = await owner.inspect(); }
  catch (error) {
    // 3.3: nobody can read a damaged record, so no start uses it. Its bytes are kept beside it, then it goes. Every other trouble stays a refusal.
    if (error?.code !== 'work_data_boot_root.record_invalid' || typeof owner.discardDamaged !== 'function') throw refusal('root_preference_unreadable', error);
    let kept;
    try { kept = await owner.discardDamaged(); } catch (cause) { throw refusal('root_preference_unreadable', cause); }
    console.log('boot-root preference: cleared (it was damaged; kept as ' + kept + ')');
    return;
  }
  if (!observed || observed.present !== true) { console.log('boot-root preference: absent'); return; }
  const lease = await bootRootFolderLease(observed.value?.base, refusal);
  try {
    // The inspected receipt is the only removal authority; it is never rebuilt or forged.
    try { await owner.remove(observed.receipt); }
    catch (error) { throw refusal('root_preference_remove_failed', error); }
    let after;
    try { after = await owner.inspect(); }
    catch (error) { throw refusal('root_preference_unreadable', error); }
    if (after && after.present === true) throw refusal('root_preference_clear_unverified');
  } finally { await lease?.release(); }
  console.log('boot-root preference: cleared');
}
// 3.3: a Ruyi that runs on the folder of the record would go on writing there, and the next start would open the usual folder without a word about
// it. So the command takes the lock of that folder while it removes the record. Whoever holds it is named, and nothing is changed. A folder that is
// gone, or an old runtime.json that cannot be read, is no reason to refuse: nobody holds the lock.
async function bootRootFolderLease(base, refusal) {
  if (!base || typeof ServerOwnership === 'undefined') return null;
  try { return await ServerOwnership.acquire([base]); }
  catch (error) {
    if (!error?.held) return null;
    const record = safeJsonParse(await fsp.readFile(path.join(base, 'runtime.json'), 'utf8').catch(() => ''), null) || {};
    const alive = pid => { try { process.kill(pid, 0); return true; } catch (gone) { return gone.code !== 'ESRCH'; } };   // the file stays after a normal end
    const known = Number.isInteger(record.pid) && record.pid > 0 && alive(record.pid), port = Number.isInteger(record.port) && record.port > 0 ? record.port : 0;
    const text = `有一个如意正开着这个文件夹：${base}\n请先退出它${known ? `（进程号 ${record.pid}${port ? `，网址 http://127.0.0.1:${port}` : ''}）` : ''}，再运行一次这条命令。现在什么都没有改动。\n`
      + `A Ruyi is running on this folder: ${base}\nClose it first${known ? ` (process ${record.pid}${port ? `, http://127.0.0.1:${port}` : ''})` : ''}, then run this command again. Nothing was changed.`;
    throw Object.assign(refusal('root_preference_in_use', error), { message: text, stack: text });
  }
}
// 150 W6: the rewrap host for the CLI below. Header/vault/bot-credential IO on the bound root, real
// DPAPI staging (01o stageRecovered, 01k/13y recovery staging), the package opener (01t) and AEAD
// sample authentication (01n).
const WORK_DATA_REWRAP_TEMP = /^\.work-data-key-rewrap-[a-f0-9]{24}\.tmp$/;
function workDataKeyRewrapHost() {
  const headerFile = () => path.join(paths.data, 'work-data-key-v1.json');
  const vaultFile = () => path.join(paths.data, 'credential-vault-v1.json');
  const botsFile = () => path.join(paths.data, 'external-bot-credentials.json');
  const refuse = suffix => Object.assign(new Error('work_data_key.' + suffix), { code: 'work_data_key.' + suffix, apiCode: 'work_data_key.' + suffix });
  async function readBytes(file) {
    let stat;
    try { stat = await fsp.lstat(file); } catch (error) { if (error.code === 'ENOENT') return null; throw refuse('rewrap_target_invalid'); }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8 * 1024 * 1024) throw refuse('rewrap_target_invalid');
    return fsp.readFile(file);
  }
  // Raw bytes (a rollback restores even a non-UTF-8 damaged file exactly), fsync before the rename.
  // The temporary name never starts with a protected file name, so a torn temp left by a crash is
  // not mistaken for a key header/vault by later exports, and only this command creates that prefix.
  async function writeFileAtomic(file, bytes) {
    // A random, exclusive ('wx') name per write; not a fixed '<file>.tmp' shared with any other writer.
    const tmp = path.join(path.dirname(file), `.work-data-key-rewrap-${crypto.randomBytes(12).toString('hex')}.tmp`);
    let handle;
    try {
      handle = await fsp.open(tmp, 'wx', 0o600);
      await handle.writeFile(bytes); await handle.sync(); await handle.close(); handle = null;
      for (let attempt = 0; ; attempt++) {
        try { await fsp.rename(tmp, file); return; }
        catch (error) {
          if (['EPERM', 'EBUSY', 'EACCES'].includes(error?.code) && attempt < 8) { await new Promise(resolve => setTimeout(resolve, 15 + attempt * 20)); continue; }
          throw error;
        }
      }
    } catch (error) {
      if (handle) await handle.close().catch(() => {});
      await fsp.unlink(tmp).catch(() => {});
      throw error;
    }
  }
  const writeBytes = file => async bytes => {
    if (bytes === null) { await fsp.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; }); return; }
    await writeFileAtomic(file, Buffer.from(bytes));
  };
  const fileKeys = () => WorkDataKeys.create({ protector: LocalSecretCrypto, enabled: () => false, store: { read: async () => {
    const bytes = await readBytes(headerFile()); if (bytes === null) return WorkDataKeys.empty(); return JSON.parse(bytes.toString('utf8'));
  } } });
  // Self-describing v2 containers: the AEAD open proves a master without trusting any header.
  async function samples(limit) {
    const found = [];
    let examined = 0;
    for (const family of ['sessions', 'memory', 'agent-runs', 'missions', 'scheduler', 'steward']) {
      let names = [];
      try { names = (await fsp.readdir(path.join(paths.data, family), { withFileTypes: true })).filter(entry => entry.isFile() && /\.json$/i.test(entry.name)).map(entry => entry.name).sort(); }
      catch { continue; }
      for (const name of names) {
        if (found.length >= limit || examined >= 4000) return found;
        examined++;
        const file = path.join(paths.data, family, name);
        try {
          const stat = await fsp.lstat(file); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 4 * 1024 * 1024) continue;
          const parsed = JSON.parse(await fsp.readFile(file, 'utf8'));
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || parsed.workData !== 2) continue;
          const { workData, ...container } = parsed;
          if (typeof container.instanceId !== 'string' || !/^[a-f0-9]{32}$/.test(container.instanceId) || !container.envelope) continue;
          found.push(Object.freeze({ instanceId: container.instanceId, container }));
        } catch { /* unusable sample: not evidence either way */ }
      }
    }
    return found;
  }
  function authenticate(container, master) {
    const generation = /^work-data-v2\.k([1-9][0-9]?)$/.exec(String(container?.keyId || ''));
    if (!generation) return null;
    try {
      WorkDataCrypto.open(container, master, { purpose: container.purpose, instanceId: container.instanceId, schema: container.schema,
        scopeId: container.scopeId, recordId: container.recordId, seq: container.seq, generation: Number(generation[1]) });
      return true;
    } catch (error) { return error?.code === 'work_data.decrypt_failed' ? false : null; }
  }
  const botOwner = () => ExternalBotCredentials.create({ file: botsFile() });
  async function botsInspect() {
    let snap;
    try { snap = await botOwner().snapshotForWorkDataRecovery(); }
    catch (error) {
      if (error?.helperMayStillRun === true) throw error;
      const code = String(error?.code || '');
      if (code === 'external_credentials.decrypt_failed') return 'locked';
      if (code === 'external_credentials.storage_unavailable' || code === 'external_credentials.recovery_invalid') return 'damaged';
      return 'unavailable';
    }
    try { return 'healthy'; } finally { snap.release(); }
  }
  const vaultHooks = PrivacyCore.configHooks;
  return {
    keys: workDataKeys, freshKeys: fileKeys, encrypted: workDataKeyEncryptionMode, samples, authenticate,
    readHeaderBytes: () => readBytes(headerFile()), writeHeaderBytes: writeBytes(headerFile()),
    stage: value => fileKeys().stageRecovered(value),
    openPackage: (serialized, password) => WorkDataRecovery.open(serialized, password),
    vault: typeof vaultHooks.snapshotForWorkDataRecovery === 'function' ? {
      readBytes: () => readBytes(vaultFile()), writeBytes: writeBytes(vaultFile()),
      snapshot: () => vaultHooks.snapshotForWorkDataRecovery(), stage: value => vaultHooks.stageRecoveredForWorkData(value),
      clear: () => { if (typeof vaultHooks.clear === 'function') vaultHooks.clear(); },
    } : null,
    bots: {
      readBytes: () => readBytes(botsFile()), writeBytes: writeBytes(botsFile()), inspect: botsInspect,
      stage: ({ bytes, portable }) => botOwner().stageRecoveredForWorkData({ state: JSON.parse(bytes.toString('utf8')), portable }),
    },
    // Weak (instanceId-only) proof: keep the replaced header beside the data, never under a protected name.
    async keepSideCopy(bytes) {
      const dir = path.join(paths.data, 'key-rewrap-backups');
      await fsp.mkdir(dir, { recursive: true });
      const file = path.join(dir, 'previous-header-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + crypto.randomBytes(4).toString('hex') + '.json');
      const handle = await fsp.open(file, 'wx', 0o600);
      try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
      return file;
    },
    removeSideCopy: file => fsp.unlink(file),
    // Torn temporaries of an interrupted earlier run of this command (its own exclusive prefix only).
    async cleanupTemporaries() {
      let names = [];
      try { names = await fsp.readdir(paths.data); } catch { return; }
      for (const name of names) if (WORK_DATA_REWRAP_TEMP.test(name)) await fsp.unlink(path.join(paths.data, name)).catch(() => {});
    },
    // Test-only fault injection; inert unless this explicit test variable names the point.
    fault(point) {
      if (process.env.RUYI_TEST_WORK_DATA_REWRAP_FAULT === point) throw refuse('rewrap_test_fault');
    },
  };
}
// 150 W6: user-facing recovery CLI (no UI needed): rewrap this root's key header from a full
// recovery package. The password is read only from the keyboard (hidden), a pipe or
// --password-file, never from argv; the package and password are read before the root is owned,
// then the same owner/inspection/bind path as doctor runs the orchestrator in 01o.
function workDataRewrapRefusal(suffix) {
  return Object.assign(new Error('work_data_key.' + suffix), { code: 'work_data_key.' + suffix, apiCode: 'work_data_key.' + suffix, retry: false });
}
// Password bytes from a file or a pipe: UTF-8 (with or without BOM) or UTF-16LE/BE with BOM, as
// Notepad, PowerShell and cmd write them. Only the line break is removed; spaces are kept verbatim.
function workDataRewrapPasswordFromBytes(bytes) {
  let text;
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) text = bytes.subarray(2, 2 + ((bytes.length - 2) & ~1)).toString('utf16le');
  else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const swapped = Buffer.from(bytes.subarray(2, 2 + ((bytes.length - 2) & ~1)));
    try { text = swapped.swap16().toString('utf16le'); } finally { swapped.fill(0); }
  } else text = bytes.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const end = text.search(/\r\n|\n|\r/);
  return end < 0 ? text : text.slice(0, end);
}
function workDataRewrapHiddenPrompt(label) {
  return new Promise((resolve, reject) => {
    // Multi-byte safe: a UTF-8 character split across reads is decoded whole (no per-chunk toString).
    const input = process.stdin, chars = [], decoder = new (require('node:string_decoder').StringDecoder)('utf8');
    let done = false;
    const finish = (error, value) => {
      if (done) return; done = true;
      input.removeListener('data', onData); input.removeListener('end', onEnd); input.removeListener('error', onEnd);
      try { input.setRawMode(false); } catch { /* best effort */ }
      input.pause(); process.stderr.write('\n');
      if (error) reject(error); else resolve(value);
    };
    function onEnd() { finish(workDataRewrapRefusal('rewrap_password_unreadable')); }
    function onData(data) {
      for (const ch of decoder.write(data)) {
        if (ch === '\r' || ch === '\n') return finish(null, chars.join(''));
        if (ch === '\u0003' || ch === '\u0004') return finish(workDataRewrapRefusal('rewrap_password_unreadable'));
        if (ch === '\u0008' || ch === '\u007f') { chars.pop(); continue; }
        chars.push(ch);
      }
    }
    process.stderr.write(label);
    input.on('end', onEnd); input.on('error', onEnd);
    input.setRawMode(true); input.resume(); input.on('data', onData);
  });
}
async function readWorkDataRewrapPassword(file) {
  if (file !== undefined) {
    let bytes;
    try {
      const stat = await fsp.lstat(file);
      if (!stat.isFile() || stat.size > 8192) throw workDataRewrapRefusal('rewrap_password_unreadable');
      bytes = await fsp.readFile(file);
      return workDataRewrapPasswordFromBytes(bytes);
    } catch (error) { if (error?.code === 'work_data_key.rewrap_password_unreadable') throw error; throw workDataRewrapRefusal('rewrap_password_unreadable'); }
    finally { if (bytes) bytes.fill(0); }
  }
  if (process.stdin.isTTY) return workDataRewrapHiddenPrompt('恢复包口令 / Recovery package password: ');
  // A pipe: read to EOF (bounded) so a UTF-16 line break byte cannot cut a character in half.
  const chunks = []; let size = 0, all;
  try {
    for await (const chunk of process.stdin) {
      size += chunk.length; chunks.push(chunk);
      if (size > 8192) throw workDataRewrapRefusal('rewrap_password_unreadable');
    }
    all = Buffer.concat(chunks);
    return workDataRewrapPasswordFromBytes(all);
  } finally { for (const chunk of chunks) chunk.fill(0); if (all) all.fill(0); }
}
async function runWorkDataKeyRewrap() {
  const raw = process.argv.slice(2);
  // Refuse any password-like option before anything else is read or owned; the refusal never echoes it.
  if (raw.some(value => /^--?pass(?:word|phrase)?(?:=|$)/i.test(value))) throw workDataRewrapRefusal('rewrap_password_argv_forbidden');
  const options = {};
  for (let i = 1; i < raw.length; i += 2) {
    const name = raw[i], value = raw[i + 1];
    if (!['--package', '--password-file'].includes(name) || Object.hasOwn(options, name) || typeof value !== 'string' || !value || value.startsWith('--')) throw workDataRewrapRefusal('rewrap_usage');
    options[name] = path.resolve(value);
  }
  if (raw[0] !== WorkDataKeyRewrap.COMMAND || !options['--package']) throw workDataRewrapRefusal('rewrap_usage');
  let serialized;
  try {
    const stat = await fsp.lstat(options['--package']);
    if (!stat.isFile() || stat.size > WorkDataRecovery.LIMITS.serialized) throw new Error('package');
    serialized = await fsp.readFile(options['--package'], 'utf8');
  } catch { throw workDataRewrapRefusal('rewrap_package_unreadable'); }
  let password = await readWorkDataRewrapPassword(options['--password-file']);
  const trailingSpace = /\s$/.test(password);
  try {
    let root = '';
    const result = await withSelectedWorkDataRoot(async () => {
      root = paths.data;
      const host = workDataKeyRewrapHost();
      try {
        await host.cleanupTemporaries();
        const outcome = await WorkDataKeyRewrap.create(host).rewrap({ serialized, password });
        logEvent({ kind: 'work_data_key_rewrap', ok: true, changed: outcome.changed, workDataKey: outcome.workDataKey, credentialVault: outcome.credentialVault,
          externalBotCredentials: outcome.externalBotCredentials, unreadableRecords: outcome.unreadableRecords || 0, proof: outcome.proof || 'sealed-records' });
        return outcome;
      } catch (error) {
        logEvent({ kind: 'work_data_key_rewrap', ok: false, code: String(error?.code || 'unknown').slice(0, 80), rolledBack: error?.rolledBack === true });
        throw error;
      }
    }).catch(error => {
      if (error?.code === 'DATA_ROOT_IN_USE') throw workDataRewrapRefusal('rewrap_root_busy');
      if (error?.code === 'work_data_recovery.authentication' && trailingSpace && !Object.isFrozen(error)) error.passwordTrailingSpace = true;
      throw error;
    });
    console.log('数据目录 / Data root: ' + root);
    console.log(result.changed
      ? '已用完整恢复包重新包裹密钥，现在可以照常启动如意。 / Key rewrapped from the full recovery package; start Ruyi normally.'
      : '当前密钥可以正常解开，无需重新包裹。 / The current key unlocks normally; no rewrap was needed.');
    if (result.externalBotCredentials === 'locked') console.log('旧机器人的密钥没能从这个恢复包恢复。机器人已经从如意里去掉，这不影响使用。 / The keys of the former bots could not be restored from this package. The bots were removed from Ruyi, so nothing depends on them.');
    if (result.unreadableRecords) console.log(`有 ${result.unreadableRecords} 条加密记录本身已损坏、读不出；其余记录已核对与恢复包一致。 / ${result.unreadableRecords} sealed record(s) are themselves unreadable; the rest match the package.`);
    if (result.proof === 'instance-id') console.log('没有可核对的加密记录，仅按密钥标识核对；原密钥头已另存到数据目录的 key-rewrap-backups 文件夹。 / No sealed record to verify against; the previous header was kept in key-rewrap-backups.');
    if (options['--password-file']) console.log('请删除口令文件：' + options['--password-file'] + ' / Delete the password file now.');
    console.log(JSON.stringify(result));
    return result;
  } finally { password = ''; serialized = ''; }
}
async function main() {
  const argv = parseArgs(process.argv.slice(2));
  const command = argv._[0] || 'serve';
  // 只问版本或用法时不能启动服务:那会打开(并升级)默认数据目录。
  if (process.argv.length === 3 && /^(?:--?version|-v|--?help|-h|\/\?)$/i.test(process.argv[2])) {
    console.log(/v/i.test(process.argv[2]) ? VERSION : `Ruyi ${VERSION}\nUsage: Ruyi.exe [serve --port <n> | doctor --human | --version]`);
    return;
  }
  if(['work-data-maintenance','work-data-successor'].includes(command)&&typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.connect)await DesktopLifetimeHooks.connect();
  // Detect the raw option before parseArgs can consume a following "doctor" as
  // its value or hide an =value spelling among ordinary doctor options.
  const raw = process.argv.slice(2);
  const transitionOptions=['--settle-work-data-transition','--retire-work-data-transition'];
  if (raw.some(value => transitionOptions.some(option=>value===option||value.startsWith(option+'=')))) {
    if (raw.length !== 2 || raw[0] !== 'doctor' || !transitionOptions.includes(raw[1])
      || argv[raw[1].slice(2)] !== true || argv._.length !== 1 || Object.keys(argv).length !== 2)
      throw Object.assign(Error('work_data_setup.private_command_invalid'), {code:'work_data_setup.private_command_invalid',retry:false});
    const retireInverse=raw[1]==='--retire-work-data-transition';
    const result = await WorkDataRuntimeHost.create().recoverPreparedTransition({base:dataRoot(),settleForward:!retireInverse,retireInverse});
    console.log(JSON.stringify(result));return result;
  }
  if (raw.some(value => value === '--recover-work-data-intent' || value.startsWith('--recover-work-data-intent='))) {
    if (raw.length !== 2 || raw[0] !== 'doctor' || raw[1] !== '--recover-work-data-intent'
      || argv['recover-work-data-intent'] !== true || argv._.length !== 1 || Object.keys(argv).length !== 2)
      throw Object.assign(Error('work_data_setup.private_command_invalid'), {code:'work_data_setup.private_command_invalid',retry:false});
    let result;
    try { result = await WorkDataRuntimeHost.create().recoverCompletedIntent({base:dataRoot()}); }
    catch (error) { try { reportWorkDataRecoveryCauses(error); } catch { /* reporting never masks the failure */ } throw error; }
    console.log(JSON.stringify(result));return result;
  }
  if (raw.some(value => value === '--recover-work-data-source' || value.startsWith('--recover-work-data-source='))) {
    if (raw.length !== 2 || raw[0] !== 'doctor' || raw[1] !== '--recover-work-data-source'
      || argv['recover-work-data-source'] !== true || argv._.length !== 1 || Object.keys(argv).length !== 2)
      throw Object.assign(Error('work_data_setup.private_command_invalid'), {code:'work_data_setup.private_command_invalid',retry:false});
    const factory = WorkDataRuntimeHost.create();
    let result;
    try { result = await factory.recoverSource({base:dataRoot()}); }
    catch (error) { try { reportWorkDataRecoveryCauses(error); } catch { /* reporting never masks the failure */ } throw error; }
    console.log(JSON.stringify(result));
    return result;
  }
  if (command === WorkDataVerifierEntry.COMMAND) {
    const rawVerifierArgv = process.argv.slice(2);
    if (rawVerifierArgv.length !== 1 || rawVerifierArgv[0] !== WorkDataVerifierEntry.COMMAND || argv._.length !== 1 || Object.keys(argv).length !== 1) throw Object.assign(Error('work_data_setup.private_command_invalid'), {code:'work_data_setup.private_command_invalid'});
    return WorkDataVerifierEntry.create().run();
  }
  if (command === 'work-data-maintenance' || command === 'work-data-successor') {
    if (argv._.length !== 1 || Object.keys(argv).length !== 1) throw Object.assign(Error('work_data_setup.private_command_invalid'), {code:'work_data_setup.private_command_invalid'});
    const cold = command === 'work-data-maintenance';
    // 13au owns the private-process composition. Cold re-uses the strict argv and
    // builds the cold host itself; the successor receives the normal serve entry
    // as an explicit dependency so acquire/inspect/bind/configure/inbox/activate
    // stay in one reviewed startup path.
    if (typeof WorkDataRuntimeHost !== 'undefined' && WorkDataRuntimeHost) {
      if (cold && typeof WorkDataRuntimeHost.startColdMaintenance === 'function') return WorkDataRuntimeHost.startColdMaintenance();
      if (!cold && typeof WorkDataRuntimeHost.startSuccessorMaintenance === 'function') return WorkDataRuntimeHost.startSuccessorMaintenance({startServe:options => startWorkbenchServe(options)});
    }
    const run = cold ? WorkDataMaintenanceRuntimeHooks.runCold : WorkDataMaintenanceRuntimeHooks.runSuccessor;
    if (typeof run !== 'function') throw Object.assign(Error('work_data_setup.worker_unavailable'), {code:'work_data_setup.worker_unavailable'});
    return run();
  }
  if (command === 'serve') return serveWithWorkDataBootRecovery(argv);
  if (typeof WorkDataKeyRewrap !== 'undefined' && command === WorkDataKeyRewrap.COMMAND) return runWorkDataKeyRewrap();
  if (command === 'mcp') return startMcp();
  if (command === 'install') return withSelectedWorkDataRoot(() => installIntegration());
  if (command === 'doctor') {
    // P2-4: decided before any root acquisition, boot inspection, migration or ordinary
    // doctor work; this variant also bypasses withSelectedWorkDataRoot.
    if (argv['clear-boot-root'] !== undefined) {
      if (argv['clear-boot-root'] !== true || argv._.length !== 1 || Object.keys(argv).length !== 2)
        throw Object.assign(Error('work_data_setup.private_command_invalid'), { code: 'work_data_setup.private_command_invalid', retry: false });
      return clearBootRootPreference();
    }
    return withSelectedWorkDataRoot(() => doctor(argv)); // 118b: --human 走人话体检,默认仍只打 JSON
  }
  if (command === 'mcp-config') {
    return withSelectedWorkDataRoot(async () => { console.log(await generateMcpConfig()); });
  }
  console.error(`Unknown command: ${command}`);
  process.exitCode = 1;
}

// Run the CLI only when executed directly; when require()'d (e.g. by an offline self-test) just export
// the internals so tests can exercise McpStdioClient / detectDesktopMcp without spawning a full server.
if (require.main === module) {
  main().catch(async err => {
    if (workDataCliHelperUnknown(err)) {
      holdWorkDataCliOwner();console.error('work_data_setup.native_helper_uncertain');return;
    }
    const recoveryHelp = (typeof workDataKeyGuidance === 'function' ? workDataKeyGuidance(err) : '') || PrivacyCore.configHooks.startupGuidance?.(err);
    console.error(recoveryHelp || err.stack || err.message || String(err));
    // 3.2: encrypted data that does not open names the program that can turn it into normal data.
    try { const help = await DataBackupHooks.failedStartHelp?.(err); if (help) console.error(help); } catch { /* the reason above stays */ }
    if (err?.code === 'credential_vault.reference_collision') {
      // Acknowledge this pre-listen refusal on the private desktop channel before exiting.
      // Any other failure stays on the existing unexpected-exit path.
      try { await DesktopLifetimeHooks.credentialStartupRefused(); } catch { /* Host retains uncertain ownership. */ }
    }
    // Startup can create watchers/timers before listen() discovers a non-Ruyi port occupant. Merely setting
    // exitCode leaves those handles alive and makes the failed CLI look hung; a direct invocation must fail fast.
    process.exit(1);
  });
}

module.exports = {
  // 工具分发批(审计 N1/N4/N5/N6/N7/A2/A14/F3/NE-12;走查 W1·F10 的 sweepStaleScriptFiles)的纯函数与钩子,一个键收口 —— unit/tool-dispatch-hardening.test.js 直调(sweepStaleScriptFiles:unit/script-run-cleanup.test.js)。
  // 2026-10 能力总闸补桥接面:toolDisabledByPolicy / accPolicyHiddenToolNames / dropPolicyDisabledBridgedTools / ACC_POLICY_TOOL_FAMILIES 同住这个键(unit/acc-capability-gates.test.js 直调)。
  dispatchTestHooks: { placeTurnNotes, turnNote, turnNoteSubject, dropStaleTurnNotes, keptTurnNotesText, routeToolCall, helperToolLoading, unresolvedToolCall, MediaInspection, sweepStaleScriptFiles, validateNativeToolArgs, suggestToolNames, toolFailureResult, nativeToolDisabledByPolicy, toolDisabledByPolicy, accPolicyHiddenToolNames, dropPolicyDisabledBridgedTools, ACC_POLICY_TOOL_FAMILIES, unwrapToolInvokeCall, toolInvokeEnvelopeRepair, toolArgsSkeleton, withToolArgsGuide, toolArgsMissingRequired, normalizeMcpToolResult, VisualPipeline, attachScreenshotImage, desktopAuditEntriesFromResult, bridgedDesktopLeaseMode, mcpChildExitResult, bridgedServerUnavailableMessage },
  apiSessionIdInvalid, apiSessionNotFound, // 架构还债批 1 #7:两句最常见的会话路由失败(unit/api-error-helpers.test.js)
  IRREVERSIBLE_NATIVE_KIND, TURN_SUMMARY_FILE_TOOLS, TURN_SUMMARY_COMMAND_TOOLS, // 架构还债批 1 #9:与工具注册表对账(unit/tool-metadata-consistency.test.js)
  runKeyedChain, // 架构还债批 1 #3:按 key 串行写链的唯一实现(unit/keyed-chain.test.js)
  spawnDetachedChecked, // 分离式外部启动带 'error' 监听的唯一入口(unit/http-input-hardening.test.js 直测 ENOENT 不成 uncaughtException)
  // 架构还债批 2·A:服务商 HTTP 原语(04h)与两个非流式补全外壳 —— unit/provider-http.test.js 钉请求逐字节形状;
  // 瞬时错误重试骨架 —— unit/transient-retry.test.js 钉判据、次数、退避序列与「首字节后不重试」。
  providerBaseWithV1, providerResponsesBase, providerApiBase, providerCompletionUrl, providerRequestHeaders, providerRawCompletion, providerFixCompletion,
  providerCallIsTransient, abortableDelay, withTransientRetry, openAiStreamOnce,
  // 58 号批 1:服务商线协议登记表(04i)—— unit/provider-wire-protocols.test.js 钉成员齐全、归一口径与各成员金样。
  PROVIDER_WIRE_PROTOCOLS, normalizeProviderApiStyle, providerWireProtocol,
  // 131b(52 号文):句尾改错的三个纯函数 — exposed for unit(提示词加固形状／出参合理性／端点解析的失败码)。
  asrFixMessages,
  asrFixSanity,
  resolveAsrFixProvider,
  // 59 号文:语音词库的纯函数内核(04j 冻结对象,一个键收口)—— unit/voice-lexicon.test.js 直调(文本读写、清洗、挑词、三处出形、原厂表自检)。
  VoiceLexicon,
  // 59 号文 §6:从修改里学的纯函数内核(04j 冻结对象,一个键收口;拼音表经它的 HanziPinyin 属性带出)—— unit/voice-learn.test.js 直调。
  VoiceLearn,
  McpStdioClient,
  McpHttpClient, // 49c: 远程 MCP transport(sse/streamable-http) — exposed for e2e 直连契约断言。
  estimateHistoryTokens, // v0.8-S5: exposed for e2e direct unit testing (parts-aware token estimate v2)
  // 129a:提示词预算的尺子。管家稳定层/规则层的闸从「字符数」改成「token 估算」——
  // 字符闸对两种语言的真实成本不等价(2500 字符 ≈ 中文 1660 tok / 英文 695 tok),
  // 于是英文包被挤得塞不下规则,中文包的「余量」又是假的。静态锁要用同一把尺子,故导出。
  estimateTextTokens,
  // 第45波(压缩 v2):摘要内核 + 45a 预算适配/map-reduce 分组 — exposed for e2e(死锁角回归)。
  providerSummaryCall,
  validateStructuredSummary,
  fitHistoryForSummary,
  chunkHistoryByBudget,
  recentTurnsBoundary,
  CompactionPlan,
  // 126-111a: L1 蒸发与它的两个新原语 — exposed for e2e 白盒契约(开关关时逐字节等价老边界、
  // 开关开时按 token 预算护住尾部、边界永不落在 tool 上)。
  evaporateHistory,
  evaporateBudgetBoundary,
  historyUnitStarts,
  evaporateBudgetBoundaryEnabled,
  // 126-111e: 历史内重复读取去重 — exposed for e2e 白盒契约(键零误报/最新一次留全文/幂等)。
  dedupeRepeatedReads,
  fileReadDedupKey,
  historyReadDedupEnabled,
  // 126-111d: 摘要 prompt 双语 — exposed for e2e(开关判定/语言选择/标题容错)。
  summaryPromptI18nEnabled,
  summaryPromptWithGuidance,
  // 126-111b/111c: L2 尾部按单元保留 ＋ 重附最近读过的文件 — exposed for e2e 白盒契约。
  reseedTailUnitsEnabled,
  recentFileReads,
  reseedReattachFilesEnabled,
  COMPACT_RESEED_TAIL_MAX_TOKENS,
  resolveCompactionProvider,
  // 105b: session-notes.md 状态外置 — exposed for e2e 白盒契约(确定性切节/写读回环/显式关闭门)。
  sessionNotesEnabled,
  extractSessionNotes,
  renderSessionNotesMarkdown,
  sessionNotesPath,
  writeSessionNotes,
  readSessionNotes,
  maybeWriteSessionNotes,
  // 105d: session notes 回注 + 增量合并 — exposed for e2e 白盒契约(开关判定/有界 prompt/解析/合并)。
  sessionNotesInjectEnabled,
  sessionNotesMergeEnabled,
  buildSessionNotesInjectPrompt,
  parseSessionNotesMarkdown,
  mergeSessionNotes,
  historyStartsWithCompactionSummary,
  appendPromptToLastUserMessage,
  // 105c: 摘要实体确定性抽检 — exposed for e2e 白盒契约(抽取/检查/开关唯一判定点)。
  summaryEntityCheckEnabled,
  extractSummaryEntities,
  checkSummaryEntities,
  // 105e: 估算因子分桶 — exposed for e2e 白盒契约(开关唯一判定点/镜像 setter/三桶分类器)。
  estimateBucketsEnabled,
  setEstimateBucketsV1,
  classifyTextForEstimate,
  // 105f: 摘要单发优先 — exposed for e2e 白盒契约(开关唯一判定点/上限解析/reserve 预算)。
  summarySingleShotEnabled,
  summarySingleShotCap,
  summarySingleShotReserveTokens,
  resolveSummaryCallPolicy,
  // 105g(4.3 首项): map-reduce 全局事实表 — exposed for e2e 白盒契约(开关唯一判定点/注入消息构建)。
  summaryFactTableEnabled,
  summaryFactTableCap,
  buildSummaryFactTableMessages,
  // 105h(4.3 第二项): <=4 块顺序 refine — exposed for e2e 白盒契约。
  summaryRefineEnabled,
  buildSummaryRefineMessages,
  // 105i: map-reduce 有界并发 + fail-fast 取消 — exposed for e2e 白盒契约(上限解析/并发助手)。
  summaryMaxConcurrent,
  mapSummaryWithLimit,
  // 106 #13a/13a-t: 预算保护基础层 + 长命令时间预算 — exposed for e2e 白盒契约(开关唯一判定点/阈值解析)。
  budgetGuardEnabled,
  budgetGuardTurnTokens,
  budgetGuardWarnRatio,
  budgetGuardDecision,
  toolTimeBudgetEnabled,
  toolTimeBudgetShadowEnabled,
  toolTimeBudgetWarnMs,
  toolTimeBudgetHardMs,
  toolByteBudgetShadowBytes,
  // 106 #1 G1/G2: 前缀缓存布局开关 — exposed for e2e 白盒契约(开关唯一判定点)。
  volatileTailLayoutEnabled,
  appendOnlyToolSchemasEnabled,
  execResultCacheEnabled,
  execResultCacheMaxEntries,
  contextWindowOverrideKey,
  configuredConversationWindow,
  providerConversationContextWindow,
  agentConversationContextMeta,
  // 代理模式 v2:信封/取全文/窗口链(e2e 白盒直调)。
  agentNodeContextWindow,
  buildAgentRunEnvelope,
  cutAtSentence,
  singleAgentShorthandNode,
  legacySpawnToOrchestrateArgs,
  waitForAgentRunResults,
  parseKimiWireCompaction,
  parseKimiWireAgentEvents,
  isKimiAcpPlanFilePath,
  resolveKimiAcpPlanFilePath,
  kimiAcpSessionRestoreMethods,
  kimiAcpUnknownSessionError,
  kimiAcpModeOptionFromActivated,
  kimiAcpFreshActualForOperation,
  kimiAcpInferConcreteToolInput,
  consumeKimiAcpApproval,
  kimiAcpSuccessfulEnterPlanMode,
  kimiAcpNativeShellQuote,
  kimiAcpNativeBashWrapperTexts,
  kimiAcpNativeBashWrapperCandidate,
  kimiAcpPermissionToolCall,
  prepareKimiAcpSpawn,
  createTurnSegmentBuilder,
  watchKimiWire,
  kimiSessionStatus,
  runKimiCompact,
  // 20-T1/20-C1/20-F1 runtime optimization pure primitives. Exported for offline replay/e2e; the master
  // shadow switch only measures candidates, while production behavior remains behind strict active flags.
  searchToolCatalog,
  compareToolRetrievalShadow,
  reduceObservationContent,
  buildObservationRecallPrompt,
  measureObservationReductionShadow,
  rehydrateObservation,
  classifyRuntimeToolFailure,
  // 第45波 45b/45d:context-400 判定 + 估算自校准/窗口学习 — exposed for e2e(校准 EMA/只降不升/超窗重试)。
  isContextOverflowError,
  noteEstimateSample,
  estimateFactor,
  noteWindowOvershoot,
  learnedWindowCap,
  calibratedEstimate,
  // v1.0.2-S2: context-window three-level resolution — exposed for e2e direct units.
  resolveContextWindow,
  providerContextWindow,
  contextWindowFromTable,
  extractContextLength,
  fetchOpenAiModels,
  CONTEXT_WINDOW_FALLBACK,
  // v2.6.2 压缩标记合并 + token 读数 — exposed for e2e direct units(合并/门槛/滞回/尾零回归)。
  fmtTokensServer,
  openCompactMarker,
  upsertCompactMarker,
  COMPACT_MARKER_MIN_SAVED_TOKENS,
  detectDesktopMcp,
  pickPython,
  desktopPythonCandidates,
  desktopMcpFromInstalledRoot,
  // 39 号文:异步孪生与预热闸门 — 单测直接拿它们量「探针不占事件循环」与「预热之后同步那支零探针」。
  detectDesktopMcpAsync,
  pickPythonAsync,
  ensureDesktopMcpWarm,
  resolveExternalMcpServers,
  safeMcpInventory,
  configureMcpFromTool,
  buildBrowserAutomationHint,
  buildToolCustomizationHint,
  // v1.1-W2 (T2): MCP drop-in scan — exposed for mcp-config e2e (invalidate cache after fixturing folders).
  invalidateMcpDropInCache,
  collectBridgedTools,
  adaptiveCatalogForMcp, // 105a: exposed for e2e 直测(observation_recall 目录门)
  resolveBridge, // v1.4.1: bridged-name prefix-tolerant routing (models that drop the serverId__ prefix)
  // 第55波 EC-C(55a): MCP 运维闭环 -- 统一读模型 + 健康探针 + 错误归类 + 兼容矩阵 - exposed for e2e 直测。
  MCP_COMPAT_MATRIX,
  classifyMcpError,
  probeMcpConnector,
  buildMcpConnectorInventory,
  safeUrlForDisplay, // 55a:远程 URL 展示脱敏 - exposed for e2e 直测
  killChildTree, // 128i:发出去就算的那一支(14 处调用点的旧形状)—— exposed for unit/kill-own-process-tree.test.js [R2]
  killOwnProcessTree, // 128i:收尸只认自己的子孙 —— exposed for unit/kill-own-process-tree.test.js(dry 模式钉判据、真进程钉收尸)
  killAllMcpClients, // 55a:e2e 直测探针后清理 spawn 的 fake-mcp 子进程(避免 unref 子进程泄漏)
  normalizeConfig, CONFIG_MIGRATIONS, // 架构还债批 2 B1:一次性 schema 迁移表(unit/config-migrations.test.js 钉顺序与金样)
  // 128a:读-改-写整条环 exposed for unit/config-explicit-keys.test.js(真读盘、真写盘,临时 HOME)。
  readConfig,
  mutateConfig,
  AGENT_CLI_TYPES,
  normalizeAgentCliType, syncAgentCliMcpManifests, // 架构还债批 4:CLI 类型归一与 MCP 清单同步 —— exposed for unit/agent-cli-registry.test.js
  probeAgentCliLauncher,
  prepareAgentCliSpawn,
  syncMcpServersToKimi,
  parseAgentCliEvent,
  AGENT_CLI_ADAPTERS, agentCliAdapter, // 架构还债批 3 A:CLI 适配器 —— exposed for unit/agent-cli-adapters.test.js(方法集同构 + 金样)
  providerReasoningEffort,
  applyProviderReasoningEffort,
  buildClaudeCliEnv,
  decodeClaudeCliText,
  // cmd8191 防线 — exposed for e2e unit assertions (长度核算与 batchSafeSpawn 同构性、围栏安全截断、降级阶梯)。
  quoteWinArg,
  batchSafeSpawn,
  spawnCmdLineLength,
  cmdLineBudgetFor,
  resolveClaudeLauncher, // P1: npm shim → 真身 claude.exe 解析 — exposed for e2e unit assertions
  // v1.9 数据管家 — exposed for e2e direct unit assertions(保留策略归一/统计/sweep/归档读取回退)。
  normalizeStoragePolicy,
  collectStorageStats,
  storageSweep,
  readAgentRunEvents, appendAgentRunEvent, flushAgentRunEvents, runSubAgentCore,
  // 第40波:boot 恢复并发化 + syncRunEventSeq 尾窗化 — exposed for e2e(尾窗/全读回落/池语义直测)。
  syncRunEventSeq,
  mapPool,
  autoResumeInterruptedRuns,
  markInterruptedAgentRuns,
  // 第40波:性能观测面 — exposed for e2e(路径归一化/直方图分桶/趋势节流直测)。
  recordRequestMetric,
  normalizeMetricsPath,
  maybeRecordStorageTrend,
  readStorageTrend,
  buildMetricsPayload,
  // v1.9 会话存储 v2 + 引擎转录 GC — exposed for e2e(迁移/快路径/撕裂容忍/白名单账本/保留期清理)。
  loadSession,
  createSession,
  updateSessionMeta,
  sessionMeta, // 116-2a: 侧栏/索引同源的元数据读形(含会话级 permissionMode 与派生 effectivePermissionMode)
  normalizeSessionEngineRoute,
  sessionEngineRouteFromConfig,
  configForSessionEngineRoute,
  saveSession,
  deleteSession,
  listSessions,
  mutateSession, // 128b:会话读改写原语 —— exposed for unit/session-mutate.test.js
  sessionObjectIsStale, // 128b
  runMissionDriver, // 128b:驱动器撤回后收手 —— exposed for unit/session-mutate.test.js [D1]
  rewindSession, // 107-F7b: exposed for unit(撤回代数闸:撤回之前攥在手里的副本写不回去、之后新读的照常落盘)
  flushSessionIndexSync, // 107-F9a: exposed for unit(退出时的同步刷写要把「在途」那一批也写进去,不许随被放弃的异步写一起丢)
  // 第75c波:可重建 Mission/Intervention 索引与无损 journal 压缩原语。
  getPretenderProjectionIndex,
  warmPretenderProjectionIndex,
  compactInterventionJournal,
  bumpMissionChangeSeq,
  sessionBodyPaths,
  // 117q-B6(30 号文 P2-10/P2-11):尾窗读原语 + 撕裂尾修复合一 — exposed for e2e 字节级直测
  // (造真撕裂尾文件、跑修复、断言截断后字节逐字节等于预期;不经 HTTP,直接函数调用可控)。
  readFileTail,
  repairMissionChangeTornTail,
  recordEngineTranscript,
  claudeProjectsRoot,
  claudeProjectDirKey,
  fenceSafeSlice,
  shrinkFencedSection,
  clampAppendWithSkills,
  normalizeAgentRole,
  getAgentRoleLibrary,
  readClaudeProjectAgentRoles,
  saveProjectAgentRoles,
  buildClaudeAgentDefinitions,
  classifyClaudeSubagentFailure, // cmd8191: 「命令行太长。」→ definitive 签名 — exposed for e2e unit assertions
  parseClaudeTaskNotification,
  nativeClaudeAgentResultInfo,
  BUILTIN_AGENT_ROLES,
  normalizeSession,
  isUntitledSessionTitle, // 50-fix: 未命名标题判定(双引擎自动命名共用) — exposed for e2e
  // 第 116 波 116-5a(27 号文 §11.8「线程自动摘要」):线程的名字与一句概括。
  //   sessionDisplayTitle —— 「这条线程该显示什么名字」的唯一判据(人起的 > 生成的 > 原话),
  //     服务端一处装配、多处消费,前端不许各算一遍;
  //   maybeWriteThreadBrief / parseThreadBrief —— exposed for e2e 与单测直测(生成与解析各自可判定)。
  sessionDisplayTitle,
  // 117j 收尾:会话头的【带瞬时重试】读取。Windows 的 rename 替换会开一个 ENOENT 窗口,
  // 单发 readFile 会把「正在被原子替换」误判成「不存在」。exposed for unit/session-head-read.test.js。
  readSessionHeadResilient, registerIntervention, transitionInterventionState, readInterventions, makeAttachmentRecord, threadVisible,
  maybeWriteThreadBrief,
  parseThreadBrief,
  detectDanglingTurn,
  repairProviderHistoryPairing, // 配对铁律自愈(孤儿 tool_calls 补合成 tool 回复) — exposed for e2e 直测
  repairProviderHistoryToolArgs, // 参数铁律自愈(arguments 不是 JSON 对象 -> 改写成实际执行用的 '{}') — exposed for e2e 直测
  bridgedToolTier,
  bridgedReadPathGate,   // 安全修复(审计 A②):桥接读文件的读边界 —— unit/security-audit-fixes.test.js 直调
  cwdWarning,
  defaultConfig,
  DurableJsonStore,
  sanitizeExternalMcpServer,
  // 启动时把本机 Claude Code(~/.claude.json)的 MCP 自动映射进 Ruyi(e2e 直测:幂等/上限/dismissed 跳过)。
  autoImportClaudeCodeMcp,
  // 48c: MCP 配置导入器解析器(e2e 直测 TOML/JSON 边角)。
  parseMcpConfigFile,
  scanMcpSources,
  // v0.8-S6: capability matrix + layered prompt + error枚举 (exposed for e2e + UI).
  getCapabilities,
  invalidateCapabilityCache,
  CAP_UNKNOWN_TTL_MS,
  // 128f-⑧:unit/session-index-rebuild-race 用。
  buildUsageSummary,
  forEachUsageRow, readUsageRows, usageLedgerCacheStats,   // 性能批 P1:unit/usage-ledger-cache 直调(新旧两条读账路径差分 + 增量计数)
  pretenderIndexTestHooks,   // 性能批 P2:unit/pretender-index-incremental 直调(名单比对 / 后台校验 / 延迟落盘的计数)
  flushSessionIndex,
  invalidateSessionIndex,
  setSessionIndexRebuildScanHookForTest,
  // 128f-⑪:unit/permission-wait 用。
  permissionWaitMs,
  stewardMediatedPermissionWaitMs,
  hasPendingPermissionForSession,
  requestNativePermission,
  clearPendingPermissions,
  schedulerAskWaitSessions,
  // 129f — exposed for e2e:事件总线。「该不该叫」这道门只能在总线上验 —— 经 SSE 验的话
  // 测的就成了事件流那一层的转发与前端订阅,不是这道门本身(那一层另有 event-stream 的件在钉)。
  RUYI_EVENTS,
  EventStreamHooks,
  // 128f-⑥:unit/usage-ledger-exit-flush 用。
  appendUsageLedger,
  flushUsageLedgerSync,
  peekCapabilities, // 108b-fix2:非阻塞能力缓存读取(不触发探测)
  buildProviderSystemPrompt,
  PROMPT_PACK_VERSION, // 52d: 提示词包版本(语义化版本检查)
  getPromptPack, // 116f: 提示词包选择器(locale 感知) — exposed for 静态锁直读 steward 段的分层预算
  buildStableSystemPrompt, // 51d C1a:稳定层(prefix-cache 友好)
  buildRuntimeIdentityFacts, // 108a:运行时身份事实(进程内恒定量,e2e 直测)
  buildEngineEnvBrief, resolveEngineEnvBrief, probeRgAsync, peekRgProbe, // 145-W3:引擎运行环境说明 + rg 来源探测(静态件直测)
  buildVolatileParts, // 51d C1a:易变层(C1b 移 user 侧)
  buildPlaybookIndexSection, // 108b:Playbook 精简索引段(e2e 直测围栏/上限/尾行)
  buildAgentTeamHint,
  buildClaudeNativeAgentPolicy,
  softwareEngineeringTaskProfile,
  buildPromptTaskContext,
  buildSoftwareEngineeringPolicy,
  planDiscoveryToolBatchAllowed,
  appendTurnPolicies,
  appendResponseLanguagePolicy,
  resolveToolIterationBudget,
  shouldExtendToolIterationBudget,
  TOOL_ITERATION_BUDGETS,
  buildOpenAiTools,
  AGENT_LOOP_HOOK_PHASES: AgentLoopHooks.AGENT_LOOP_HOOK_PHASES,
  registerAgentLoopHook: AgentLoopHooks.registerAgentLoopHook,
  unregisterAgentLoopHook: AgentLoopHooks.unregisterAgentLoopHook,
  listAgentLoopHooks: AgentLoopHooks.listAgentLoopHooks,
  dispatchAgentLoopHooks: AgentLoopHooks.dispatchAgentLoopHooks,
  summarizeAgentLoopToolResult: AgentLoopHooks.summarizeAgentLoopToolResult,
  // 第116波116a(27号文§11.3): 管家(Steward)引擎侧纯函数与延迟绑定命名空间 — exposed for e2e/单测。
  StewardHooks,
  STEWARD_EVENT_KINDS,
  STEWARD_DIGEST_LIMITS,
  stewardMayAct,
  // 125-P0/P1:被停下来的目标判据(06i)与失败类别的取话口(13m)—— exposed for 单测
  //   (unit/steward-inbox-core.test.js 直测两者的真值表与「未知类别」诚实回退)。
  stewardStoppedTarget,
  stewardFailureExplain,
  buildStewardDigestLine,
  // 第117波117y-S1(27号文§11.18.2): 管家正文的天花板裁剪(句界 + 诚实标记)与它【绝不能被误伤】的
  // 那个同名邻居 stewardClipSay(总览行/待决一行话的 200 字 + 省略号)—— 两个都 exposed for
  // unit/steward-core.test.js:一个正测句界裁剪,一个做反向保护断言。
  stewardTrimSayAtSentence,
  stewardClipSay,
  STEWARD_SAY_TARGET,
  STEWARD_SAY_CEILING,
  // 第116波116-2a(27号文§3.3/§8.6): 线程级权限 — 三层解析纯函数(请求级>会话级>全局)与
  // 「管家只能收紧」的序表。exposed for 单测(permission-resolve.test.js)与 e2e 直测。
  resolvePermissionMode,
  // 第117波117m-A1(27号文§3.3/§8.6): 原生引擎权限闸门本体(mode,tier,toolName,input)与「活回合此刻
  // 的会话级档」只读访问器 — exposed for e2e 直测(auto 档的高风险判据、中途改档立刻生效两条)。
  nativeToolGate,
  liveSessionPermissionMode,
  PERMISSION_MODES_REQUIRING_CONFIRM,
  STEWARD_PERMISSION_RANK,
  stewardPermissionRank,
  stewardMayTightenTo,
  // 第116波116h(27号文§3.1 116h 行/§8.10): 等待原因的唯一判定点(等你>等锁>等预算>等并发位)
  //   与它的两张常量表 — exposed for 单测(steward-wait-reason.test.js)与 e2e 直测形状对账。
  STEWARD_WAIT_REASONS,
  STEWARD_WAIT_LABELS,
  waitReasonFor,
  // 第117波117l-A1(27号文§11.9 D5/D7/D4): id 人话化、新线程模型分档、「它在问你」三态 —— 三个纯
  //   函数(只吃入参、无 IO),exposed for 单测(unit/steward-humanize.test.js)与 e2e 直测。
  stewardHumanizeIds,
  stewardThreadEngineRoute,
  stewardOpenAiFallback,   // 133d:管家线程只走 OpenAI 兼容端点的回落顺序(纯函数,unit/steward-config-tier.test.js 直测)
  stewardAsksYou,
  // 第117波117q-B5(30号文§3 总表 P2-8): 中和伪造围栏标签 —— 纯函数(只吃入参、无 IO),六个调用点(06d/06e/06/09)
  //   的单一事实源。exposed for 单测(unit/neutralize-fence-tag.test.js)。
  neutralizeFenceTag,
  // 第117波117q-B7(30号文§3 总表 P2-16): argsHash 指纹算法 —— 纯函数(只吃入参、无 IO),06f-autonomy-grants.js
  //   ::consumeGrant 与 09b-replan-ledger.js::recordNodeContinuation 两个调用点的单一事实源。
  //   exposed for 单测(unit/hash-args.test.js)。
  hashArgs,
  // 第116波116c-0(27号文§1/§3.5): 会话回合核心 —— 进程内(不经 HTTP)在任意会话上发起一个完整回合,
  //   自带 sink;HTTP 的 /api/chat/stream 现在也只是它的一层壳。exposed for e2e 等价性直测与后续切片调用。
  runSessionTurn,
  // 第116波116b(27号文§11.3): 管家收件箱 — 生命周期 + 归一化/合并/去重纯函数(exposed for 单测/e2e)。
  startStewardInbox,
  stopStewardInbox,
  STEWARD_SOURCE_EVENT_MAP,
  stewardNormalizeMissionChange,
  stewardNormalizeRunEvent,
  stewardNormalizePendingIntervention,
  stewardNormalizeBudgetExhausted,
  stewardMergeInboxEvents,
  stewardEventDedupeKey,
  stewardInboxRowDedupeKeys,
  // 第116波116c(27号文§3.3/§3.5/§4): 管家工具集 — 06i 纯函数(委托书/五态判据/豁免正则/记忆去重)
  // exposed for 单测与 e2e 直测;工具实现本身经 StewardHooks 与 TOOL_HANDLERS 触达,不另开导出面。
  STEWARD_EXEMPT_TOOL_PATTERNS,
  stewardToolPermanentlyExempt,
  // 127 波 2-bis:豁免原因(单点判据,布尔由它派生)/ 精确名出口 / 类别人话表 —— 单测与 e2e 直测。
  stewardExemptReason,
  STEWARD_EXEMPT_NAME_CARVEOUTS,
  STEWARD_EXEMPT_CATEGORY_LABELS,
  // 127 波 2-quater B1:全部命中 + 底线 + 扫没扫全 / tier 口径单点 / 命令摘录(中和 + 截 300)/ 摘录上游的脱敏,
  // 以及收件箱消息装配与降级按钮 —— 单测与 e2e 直测(13k 的摘要生产者经 StewardHooks.enrichInboxRows 与
  // steward_thread_status 触达,不另开导出面:14-main -> 13k 会是一条新边)。
  stewardExemptHits,
  stewardExemptScanInput,
  stewardExemptExcerpt,
  redact,
  stewardInboxMessage,
  stewardDowngradeActions,
  // 127 波 2-quater B2:代批十道闸的纯判据 / 污染判据(工具名 + 活回合段表)/ riskNote 清洗 / 闸名表与小时上限,
  // 以及 13q 的确定性回执合并 —— 单测直测(13k 的活回合读取经 steward_decide 真路径触达,不另开导出面)。
  stewardExemptDelegationVerdict,
  // 129c 污染规则(31 号文红线 4)的两个判定面 —— exposed for e2e:「读过外界内容之后写动作
  // 降级成提议」只有把这两个直调起来才测得出【判据本身】,否则只能经一次真模型回合间接看结果。
  // 129e — exposed for e2e:「活回合期间不许换工作目录」这条忙锁,只有把在跑的那一格摆出来才测得到
  // (起一个真回合再去改,测的就成了回合调度的时序,不是这条闸本身)。
  activeChildren,
  stewardSelfServeAllows,
  stewardTurnTaintedBy,
  stewardTurnTaint,
  stewardTaintToolName,
  stewardTaintToolCall,
  stewardExemptRiskNote,
  STEWARD_EXEMPT_DELEGATION_GATES,
  STEWARD_EXEMPT_DELEGATIONS_PER_HOUR,
  STEWARD_EXEMPT_DELEGATION_TEXT_MAX,
  stewardMergeDelegationReceipts,
  // 107-S1(46 号文 §5 S1):①②③④ 的四个新纯判据 —— 摘录长度常量(闸 5 绑在它上面)、间接构造、
  // 删数据的绝对目标、confirm 族的确认清单。单测直测;act 的服务端标签与确认行经 stewardNormalizeAct
  // 的真路径(管家回合 / 降级按钮)在 e2e 里读。
  STEWARD_EXEMPT_EXCERPT_CHARS,
  stewardActConfirmSpec,
  stewardNormalizeAct,
  stewardActLabel,
  isStewardToolName,
  buildStewardBrief,
  // 129h:两个纯函数 —— 占位组装与「哪些参数没给值」。导出只为单测直测
  // (unit/steward-playbook-run.test.js 拿前端那份 assemblePlaybookPrompt 与它逐例对照)。
  stewardAssemblePlaybookPrompt,
  stewardPlaybookMissingInputs,
  STEWARD_BRIEF_LIMITS,
  deriveStewardThreadState,
  stewardThreadStateFromCard,
  stewardThreadStateFromHead,   // 架构还债批 1 #1:会话头 → 五态证据的唯一适配器(unit/steward-head-adapter.test.js)
  // 第116波116g(§3.1 事项跨会话升格): 事项级聚合状态的唯一定义(纯函数,unit 穷举真值表)。
  aggregateMissionState,
  // 117s-A D1(§11.13 ③):行序的状态秩(纯函数,单测/e2e 直测)。
  stewardThreadStateRank,
  STEWARD_MEMORY_KINDS,
  stewardTermJaccard,
  // 第116波116-2e(27号文§3.5「如意设置」行): steward_config_* 的三级分级(allowlist + fail-closed)。
  //   exposed for 单测 unit/steward-config-tier.test.js —— 它拿 Object.keys(normalizeConfig({}).config)
  //   遍历默认表的每一个键,要求逐个落到 free/confirm/forbidden 三级之一,不许漏。
  STEWARD_CONFIG_TIERS,
  stewardConfigTierFor,
  STEWARD_QUICK_ANSWER_CHARS,
  // 117s-H1(27 号文 §11.13.3「交付进箱」): 交付正文的三个预算 —— e2e 直接拿它们断言,
  //   数字只许有一份(06i 一份、13h 两份),测试不再自带字面量。
  STEWARD_DELIVERABLE_CHARS,
  STEWARD_INBOX_MESSAGE_CHARS,
  // 第116波116g: 事项容器(02 持久化面)—— e2e 直测反向索引、损坏隔离与四个归属操作的幂等。
  readMissionContainer,
  listMissionContainers,
  createMissionContainer,
  patchMissionContainer,
  missionAttachThread,
  missionMergeInto,
  missionSplitThreads,
  MISSION_CONTAINER_MAX_FILES,
  // 第116波116f(27号文§11.3): 管家回合运行器与到访 — 会话单例常量、回合入口、到访、输出契约解析器
  // 与两个分叉入口(提示词/预算)。exposed for e2e 直测;09/10/13g 侧一律经 StewardHooks 触达。
  STEWARD_SESSION_ID,
  STEWARD_SESSION_TITLE,
  runStewardTurn,
  stewardResetConversation,
  nativeToolSchema,
  // 第117波117m-A1: 熔断判据本体 — exposed for e2e 直测(小时窗只节流 trigger!=='user' 的自主回合)。
  stewardCircuitCheck,
  stewardVisit,
  stewardParseReply,
  stewardResolveRoute,
  ensureStewardSession,
  buildStewardSystemPrompt,
  stewardContextBudget,
  // 116c: 班组动作核心(从 POST /api/agent-runs/:id 路由零行为抽出)与 108c 自状态装配 — e2e 直测等价性。
  // 第41波(41a/41b): 表驱动工具注册表 — exposed for e2e(guard 声明化行为锁内省 + 分发行为直测)。
  TOOL_HANDLERS,
  NATIVE_TOOL_TIER,
  NATIVE_TOOL_PACKS,
  toolCall,
  classifyToolPacks,
  toolPackForName,
  buildToolCatalog,
  createToolLoadingState,
  adaptiveMetaToolSchemas,
  generateSessionMcpConfig,
  toolRequirementsMet,
  TOOL_REQUIRES,
  ERROR_CLASSES,
  CONFIG_SCHEMA,
  PERMISSION_MODES,
  ROUTE_AUTH,
  // v0.9-S2: playbooks — exposed for e2e direct unit testing (normalize / availability / draft-parse).
  normalizePlaybook,
  evalPlaybookAvailability,
  matchServiceEntry, // 127-⑧:服务入口整体序(可用 > 需配置 > 未知 > 暂无模板)的进程内单测
  parsePlaybookDraft,
  // v0.9-S3 (C3): workspace-by-fingerprint — exposed for e2e direct unit testing of the resolver.
  resolveWorkspace,
  // PF1: checkpoint GC size-cap cache — exposed for e2e (assert no per-write full sweep + still purges over-cap).
  journalRecord,
  journalGc,
  journalGcProbe,
  writeHistorySnapshot, // PF1 fix: history snapshots also grow the cap-governed tree — exposed so the e2e can
                        // assert repeated snapshots move the cache AND auto-trigger a purge (bug: neither happened).
  // v0.9-S4 (C4): artifacts kind classifier + preview path-safety + summary builder — exposed for e2e units.
  kindForPath,
  buildTurnSummary,
  // v1.5-W1.5 (T3): bridged 写族路径提取 — exposed for e2e 直接单测(args→目标路径+op)。
  collectBridgedWriteTarget,
  // v1.2-B: 多目标路径提取(move/copy 两条式)+ 机制性防漏审计 — exposed for checkpoint-coverage e2e 直测。
  collectBridgedWriteTargets,
  auditBridgedWriteCoverage,
  BRIDGED_WRITE_PATH_ARGS,
  // v1.2: 终端命令内联手写 Office 的桥接分发软闸 — exposed for e2e 直接单测。
  bridgedOfficeScriptGate,
  pathWithinRoot,
  pathWithinAnyRoot,
  // v1.0.2-S3: reveal-in-explorer path guard + spawn-argv builder — exposed for e2e 单测护栏逻辑。
  guardWorkspacePath,
  buildRevealSpawn,
  // Native code-editor handoff + exact turn baselines — exposed for offline regression tests.
  executableFromAssociationCommand,
  classifyCodeEditorExecutable,
  buildCodeEditorSpawn,
  captureWorkspaceTurnBaseline,
  reconcileWorkspaceTurnBaseline,
  // v1.4.6-S2/S3: shell-free open-spawn argv builders + native file-tool workspace boundary guard + local
  // provider detection — exposed for e2e (pure argv / containment assertions).
  buildOpenSpawn,
  buildBrowserOpenSpawn,
  guardFileToolPath,
  providerIsLocal,
  // 第31波B(L1): autoexec denylist + 路径归一 — exposed for shell-sandbox e2e 直接单测。
  AUTOEXEC_DENYLIST,
  // v0.9-S9: web_search / web_fetch — SSRF guard + main-text extraction + cache (exposed for e2e direct units).
  ssrfCheck,
  embeddedIpv4FromV6, // v0.9 F1: IPv4-mapped IPv6 extraction — exposed for the ssrf-hardening e2e direct unit.
  isPrivateIpv4,      // v0.9 F1/F2: exposed so the e2e can assert range judgments directly.
  extractMainText,
  webCachePath,
  readWebCache,
  writeWebCache,
  webFetch,
  webSearch,
  // v1.1-W1a (T1/T2/T3): fetch error classification + multi-target probe + builtin HTML search — exposed for e2e units.
  classifyFetchError,
  httpGetGuarded,
  webFetchFailMessage,
  // v1.1-W2 (T1): zero-dep ZIP codec + download dest guard — exposed for tools-v3 e2e direct units.
  crc32,
  zipWrite,
  zipReadCentralDir,
  zipReadEntryData,
  guardDownloadDest,
  probeAny,
  networkAnchors,
  parseBingHtml,
  parseBaiduHtml,
  // Resource-aware DAG scheduler primitives (pure normalization/conflict checks plus lease integration tests).
  normalizeAgentResource,
  normalizeAgentResources,
  remapAgentResources,
  agentResourcesConflict,
  inferToolResources,
  acquireResourceLease,
  releaseResourceLease,
  resourceBlockers,
  parseStructuredAgentOutput,
  repairJson, // v1.5 (Judge JSON 修复): 零依赖修复器 — exposed for judge-json-repair e2e 直接单测。
  validateAgentJsonSchema,
  normalizeAgentGate,
  aggregateAgentVote,
  dedupeAgentFindings,
  aggregateCoverage,
  propagateAssignments,
  QUALITY_GATE_OUTPUT_SCHEMA,
  BUILTIN_AGENT_WORKFLOWS,
  normalizeWorkflowCondition,
  normalizeWorkflowLoop,
  workflowProgressFingerprint,
  evaluateNodeToolEvidence,
  // R1(13-r1-evidence-graph.md): evidence 索引 + claim 引用校验 - exposed for e2e 直测(四态:verified/unverified/跨工作区/无refs)。
  indexNodeEvidence,
  verifyNodeClaims,
  purgeNodeEvidence,
  runWorkspaceHash,
  buildNodeEvidenceCatalog,
  formatNodeEvidencePrompt,
  // R4(15-r4-memory-graph.md): 记忆关系边 + 冲突感知检索 - exposed for e2e 直测(propose/confirm/scope隔离/conflict)。
  saveMemory,
  loadMemoryRegistry,
  listWorkbenchMemories,
  readWorkbenchMemory,
  proposeWorkbenchMemory,
  proposeMemoryFromSession,
  migrateLegacyAccMemory,
  legacyAccMemoryMigrationComplete,
  buildMemoryPromptSection,
  buildCoreMemoryPromptSection,
  buildMemoryCheckPrompt,
  rankRelevantMemories,
  resolveMemoryPreflight,
  resolveCoreMemoryState,
  listMemoryRelations,
  proposeMemoryRelation,
  confirmMemoryRelation,
  deleteMemoryRelation,
  buildMemoryConflictMap,
  extractMemoryRelationProposals,
  analyzeMemoryMaintenance,
  proposeMemoryRelationTool,
  proposeMemoryRevision,
  proposeMemoryRelationRevoke,
  applyMemoryRelationProposal,
  memoryProposalPrefilter,
  parseMemoryProposalDecision,
  memoryProposalSimilarity,
  memoryProposalIsDuplicate,
  normalizeAgentWorkflow,
  resolveAgentTeamRoute,
  getAgentWorkflows,
  saveAgentWorkflow,
  deleteAgentWorkflow,
  evaluateWorkflowCondition,
  maskSecrets,
  unmaskSecrets,
  unmaskProviders,
  // 107-S2:掩码回传的启动向量闸(providers/searchBackend/modelsApiKey 的密钥会去哪几个地址)- exposed for e2e 直测。
  maskedSecretConflicts,
  providerLaunchVectorKey,
  // Responses strict pairing adapter — exposed for e2e: shallow-copy repair must not mutate persisted history.
  responsesHistoryWithCompleteToolPairs,
  buildResponsesInputItems,
  // 117q-B1(30 号文 §4.1): 子进程 NDJSON 逐行喂入器 — exposed for unit 直测(chunk 边界切开 CJK 字节不得产生 U+FFFD)。
  createNdjsonLineFeeder,
  // 第 123 波 M1 §3.1(37 号文):定时任务纯函数内核 —— 零 I/O、时间全由入参喂,
  //   exposed for 单测 unit/scheduler-core.test.js 与三件 scheduler*.e2e.js 的直测。
  normalizeSchedulerTask,
  nextFireAt,
  parseCronExpr,
  describeSchedule,
  occurrenceKey,
  missedOccurrence,
  SCHEDULER_FIRE_MODES,
  SCHEDULER_OUTCOMES,
  SCHEDULER_FORBIDDEN_PAYLOAD_KEYS,
  SCHEDULER_LIMITS,
  SCHEDULER_DEFAULT_POLICY,
  SCHEDULER_DESCRIBE_KEYS,
  SCHEDULER_DOW_KEYS,
  // 127 波 2-ter S-a:档位值域 —— exposed for unit/scheduler-core ⑧ 与 13f steward_thread_new 枚举的相等锁。
  SCHEDULER_THREAD_TIERS,
  // 第 123 波 M1 §3.2/§3.4:调度器生命周期与假时钟 —— exposed for e2e 直测与 14 的 boot 起停。
  startScheduler,
  stopScheduler,
  schedulerRuntimeSnapshot,
  // 安全修复(审计 D):定时回合权限档的天花板(= 全局档,永不含 bypass)—— unit/security-permission-ceilings.test.js 直调整张真值表。
  schedulerPermissionModeFor,
  // 127 波 2-ter S-b:六条路由的处理函数本体 —— exposed for scheduler-steward.e2e.js 在进程内挂一个 http 壳直测
  //   「HTTP 新建 / PATCH 写不进 workdir、PATCH 保住服务端那一份」(workdir 只在管家开着且真触发过之后才有,
  //   而那件是进程内夹具;鉴权表是另一件事,由 scheduler-api.e2e.js 经真服务钉着)。
  handleSchedulerApiRoutes,
  // 第 123 波 M2 §3.5:管家面的两个观测口 —— 定时任务回调/承诺读口的延迟绑定命名空间,
  //   与「回来摘要」那一支(七类事件 + 承诺三项) exposed for scheduler-steward.e2e.js 的直测。
  stewardVisitDigest,
  // 性能批(GET /api/missions 聚合装配 + GET /api/agent-runs?view=digest 摘要缓存):unit/poll-path-caches.test.js 直调
  //   两个装配/列举函数、用 saveAgentRun 验「进程内写即作废」,并读确定性计数器(perfCounters)断言「没重算 / 没重读」。
  buildMissionAggregateRows,
  listAgentRunDigests,
  saveAgentRun,
  // 会话正文 perf(逐行 sha1 去重 + 增量取不读 provider 正文):unit/session-body-line-cache.test.js 读 perfCounters.sessionBody
  //   的确定性计数器,并把 sessionMessagesDelta 的字节戳路径与逐条序列化路径逐格比对。
  perfCounters: { missionAggregate: missionAggregateStats, agentRunDigest: agentRunDigestStats, sessionBody: sessionBodyPerfStats },
  sessionMessagesDelta,
};
