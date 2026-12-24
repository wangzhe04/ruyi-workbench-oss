// 151 阶段 1 · U3：停收新活期间的输入框闸门。
// 备份收尾那几秒、切换或搬动过数据之后，后台不接新回合。这时禁用 #promptInput 与管家壳的 #stewardComposerInput（151 阶段 1E），
// 并在各自输入框上方说明为什么、该怎么做。
// 状态来源是 /api/data-backup/status?brief=1（13bp：现在收不收新活、在做什么、要不要重新打开；停收时也答，不读盘）：
//   - 发消息失败且码属于维护族时主动查一次；闸门关着时每 pollMs 复查，恢复 open 即放开；
//   - 设置页的面板读到「要重新打开」时派 workdata:status 事件，这里直接用；面板刚报过就跳过一次复查。
//   - 开机本身因停收被拒时查一次（noteStartFailure）：切换过数据之后 /api/status 也被拒，设置面板根本挂不上，没有别人会说。
// 正常开机不查（不必多一次请求）；不改发送按钮（停收期间仍要能停止进行中的回合）。
const STATUS = '/api/data-backup/status?brief=1';
// 13bp 的作业收尾时：备份一类做完就放开；切换、搬动、转换做完要重新打开如意，不能说「会自动恢复」。
const BACKUP_JOBS = Object.freeze({ backup: 'backup', restore: 'backup', remove: 'backup', switch: 'moving', home: 'moving', convert: 'moving' });
// 搬动与转换在停收期间才复制文件（13bo），数据多时要很久：换过去之前写明做到哪一步，不能说「正在做最后一步」。
const COPIES = new Set(['home', 'convert']), COPY_STEPS = new Set(['copying', 'checking']);
const OPERATIONS = new Set(['enable', 'disable', 'export', 'restore']);
const MAINTENANCE_CODE = /^(?:work_data\.maintenance_[a-z_]+|work_data_setup\.(?:busy|takeover_committed|job_not_found|status_unavailable)|work_data_store\.switch_unavailable)$/;

export function maintenanceGateState(status) {
  const phase = status && status.maintenance && typeof status.maintenance.phase === 'string' ? status.maintenance.phase : '';
  if (!phase || phase === 'open') return null;
  // 切换或搬动过数据之后,这个进程不会再收新活:只有重新打开如意才行(13bp restart)。
  if (['switched', 'moved', 'moving', 'set-place'].includes(status.restart?.reason)) return { reason: 'restart', operation: '', restart: status.restart };
  const job = status.job && typeof status.job === 'object' ? status.job : null;
  if (job && job.state === 'running' && Object.hasOwn(BACKUP_JOBS, job.kind)) {
    if (COPIES.has(job.kind) && job.phase !== 'exchanging') return { reason: 'copying', operation: job.kind, step: COPY_STEPS.has(job.phase) ? job.phase : 'starting' };
    return { reason: BACKUP_JOBS[job.kind], operation: job.kind };
  }
  const operation = job && OPERATIONS.has(job.operation) ? job.operation : '';
  const state = job ? job.state : '';
  if (phase === 'retired') return { reason: state === 'uncertain' ? 'uncertain' : state === 'failed' ? 'failed' : 'handoff', operation };
  if (phase === 'waiting' || phase === 'idle') return { reason: state === 'handoff' ? 'handoff' : state === 'uncertain' ? 'uncertain' : 'draining', operation };
  return null;
}

export function maintenanceGateText(gate, t) {
  if (!gate) return '';
  if (gate.restart) return t('dataBackup.restart.' + gate.restart.reason, { target: gate.restart.target, variable: gate.restart.variable }) + ' ' + t(gate.restart.desktop ? 'dataBackup.restartWindow' : 'maintenance.composer.restartBrowser');
  if (gate.reason === 'backup' || gate.reason === 'moving') return t('maintenance.composer.' + gate.reason, { operation: t('dataBackup.job.' + gate.operation) });
  if (gate.reason === 'copying') return t('maintenance.composer.copying', { operation: t('dataBackup.job.' + gate.operation), step: t('dataBackup.phase.' + gate.step) });
  const operation = gate.operation ? t('workData.operation.' + gate.operation) : t('maintenance.composer.unknownOperation');
  return t('maintenance.composer.' + gate.reason, { operation });
}

export function isMaintenanceFailureCode(code) {
  return typeof code === 'string' && MAINTENANCE_CODE.test(code);
}

// 151 阶段 1E：闸门管两只输入框 —— 工作台 #promptInput 与管家壳 #stewardComposerInput，各自在自己的输入区顶上放一条说明。
const TARGETS = Object.freeze([
  Object.freeze({ input: 'promptInput', host: '.composer', notice: 'maintenanceComposerNotice' }),
  Object.freeze({ input: 'stewardComposerInput', host: '.steward-composer', notice: 'stewardMaintenanceComposerNotice' }),
]);

// 输入框的 disabled 不只归闸门管（管家壳的「先接模型」、进壳绑定也会写它）。闸门关着时，别的主人写进来的意愿先记在
// data-maintenance-prior 里，闸门放开时按它恢复 —— 既不会被别人提前放开，也不会在放开时把「先接模型」的置灰抹掉。
export function setComposerDisabled(input, disabled) {
  if (!input) return;
  if (input.dataset && input.dataset.maintenance) { input.dataset.maintenancePrior = disabled ? '1' : '0'; return; }
  input.disabled = Boolean(disabled);
}
export function maintenanceBlocked(input) {
  return Boolean(input && input.dataset && input.dataset.maintenance);
}
// 管家壳没有主输入框那条 noteMaintenanceFailure 注入线；它发送失败时派这个事件，闸门照样主动复查一次。
export function reportMaintenanceFailure(error, win = globalThis.window) {
  if (!win || typeof win.dispatchEvent !== 'function' || typeof CustomEvent !== 'function') return false;
  win.dispatchEvent(new CustomEvent('workdata:failure', { detail: { error } }));
  return true;
}

export function createMaintenanceGate({ api, apiErrorInfo, t, doc = globalThis.document, win = globalThis.window, pollMs = 3000, now = () => Date.now() } = {}) {
  let gate = null, timer = null, checking = null, lastEventAt = 0, outdated = false, startAgain = null;
  const input = target => doc && doc.getElementById(target.input);
  function notice(target) {
    let node = doc.getElementById(target.notice);
    if (node) return node;
    const box = input(target);
    const composer = box && typeof box.closest === 'function' ? box.closest(target.host) : null;
    if (!composer) return null;
    node = doc.createElement('div');
    node.id = target.notice;
    node.className = 'maintenance-composer-notice';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.hidden = true;
    composer.insertBefore(node, composer.firstChild);
    return node;
  }
  function paint() {
    for (const target of TARGETS) {
      const box = input(target);
      if (box) {
        if (gate) {
          if (!box.dataset.maintenance) box.dataset.maintenancePrior = box.disabled ? '1' : '0';
          box.disabled = true; box.dataset.maintenance = gate.reason;
        } else if (box.dataset.maintenance) {
          box.disabled = box.dataset.maintenancePrior === '1';
          delete box.dataset.maintenance; delete box.dataset.maintenancePrior;
        }
      }
      const node = gate || doc.getElementById(target.notice) ? notice(target) : null;
      if (node) { node.textContent = maintenanceGateText(gate, t); node.hidden = !gate; }
    }
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    // failed / uncertain 只有重启才能解除：退避到 20 s，不必持续轮询 status。
    const delay = gate && (gate.reason === 'restart' || gate.reason === 'failed' || gate.reason === 'uncertain') ? Math.max(pollMs, 20000) : pollMs;
    timer = gate ? setTimeout(() => { timer = null; void check(true); }, delay) : null;
  }
  function apply(status) {
    const closed = gate; gate = maintenanceGateState(status); paint(); schedule();
    // Only after it really was closed: a start that fails for a reason of its own must not be tried in a circle.
    if (closed && !gate && startAgain) { const again = startAgain; startAgain = null; again(); }
    return gate;
  }
  async function check(fromTimer = false) {
    if (fromTimer && now() - lastEventAt < pollMs) { schedule(); return gate; }
    if (checking) return checking;
    checking = (async () => {
      try {
        // 问的路上设置页已经报了新的状态：这份回答可能是那之前的，不算数，再问一次。
        let status; do { outdated = false; status = await api(STATUS); } while (outdated);
        return apply(status);
      }
      catch { schedule(); return gate; } // 交接期间连接会断一下：保持当前判断，闸门关着就继续复查
      finally { checking = null; }
    })();
    return checking;
  }
  function noteFailure(error) {
    const info = apiErrorInfo ? apiErrorInfo(error) : { code: '', message: '' };
    // 抛错方只带 code 不带 apiCode 时服务端落成 api.internal_error，维护码在 message 里。
    // 151 阶段 1E 复审：只有「没有码 / 兜底码」时才看 message。服务端已经给了具体码（如桌面关闭的 desktop_lifetime.closing，
    // 其 message 仍是内部的 work_data.maintenance_busy）就按码判，不再被 message 拉去查维护状态。
    const generic = !info.code || info.code === 'api.internal_error' || info.code === 'api.request_failed';
    const hit = isMaintenanceFailureCode(info.code) || (generic && isMaintenanceFailureCode(String(info.message || '').trim()));
    if (hit) void check();
    return hit;
  }
  // The start of the page was refused because nothing is taken in. The boxes learn it now, not from the first refused message.
  // null: the start failed for another reason. Else a promise of the words for the start card, '' when waiting is enough.
  // `again` loads the page that stayed empty, as soon as messages are taken in again (a backup is done, a switch is taken back).
  function noteStartFailure(error, again = null) {
    if (!noteFailure(error)) return null;
    startAgain = again;
    return check().then(() => (gate?.restart ? maintenanceGateText(gate, t) : ''));
  }
  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('workdata:status', event => { lastEventAt = now(); outdated = Boolean(checking); apply(event && event.detail); });
    win.addEventListener('workdata:failure', event => { noteFailure(event && event.detail ? event.detail.error : null); });
    win.addEventListener('i18n:change', paint);
  }
  return Object.freeze({ apply, check, noteFailure, noteStartFailure, state: () => gate });
}
