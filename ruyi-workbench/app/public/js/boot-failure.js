// boot-failure.js — 启动故障卡（v1.5 §1.3 起住在 app.js；128f-① 用户首启走查改造后搬出来，
// 组合根行数护栏见 frontend-domains D45）。
//
// 显式故障卡：大标题 + 可能原因 +「重试」（重跑 bootData，不重复 bindEvents）+「查看诊断」（本地完整原文；复制按钮只给安全摘要）。
// 主卡不暴露英文栈 —— 原文收进折叠的诊断面板。DOM 全 createElement／textContent（err 内容不可信，永不 innerHTML
// 拼它）。可键盘操作：重试是真 <button> 且自动聚焦，诊断按钮带 aria-expanded／aria-controls。
//
// 用户首启走查（2026-09-19）：「首次启动显示连接错误、连接不上，但实际是连上了，新开个线程就好」；追问后第二句
// 「查看日志诊断似乎显示不出具体原因」。修前这张卡有这几处不对：
//   ① 画在 #messages 里 —— 那是工作台视角的对话区，出厂默认的管家视角里整个不显示，用户只看得到一个 2 秒的 toast
//      「无法连接本地服务，请点『重试连接』」，却找不到任何「重试」；现在挂在外框之上的浮层里（#bootFailureHost）；
//   ② 对 boot 里【任何】一步抛错都说「无法连接本地服务」、列端口／服务没起／安全软件三条原因 —— 可大半步骤是在服务
//      【已经应答】之后才跑的，那种错说连不上是假话。判据：fetch 在传输层失败（TypeError 一族）才是连不上；拿到了
//      HTTP 响应（api() 抛的是响应正文）或前端自己的异常，说「本地服务是通的，但启动时有一步没走通」，不列那三条；
//   ③ 一抛就整段中止 —— boot 的最后一步是起推送连接，前面随便哪步抛了推送就再也不起（改在 app.js 的 boot()）；
//   ④ 诊断框只有 apiErrText(err) 一行：服务端 500 被按码译成「服务发生内部错误。」、它写在 message 里的真原因被扔掉；
//      前端异常只剩一句 message，不知道是哪一步、没有栈；下面那行提示是半句「常见原因：」，后面什么也没有。
//      现在本地显示完整原文：哪一步（bootStep 贴的）、哪一类、状态码与路径（net.js api() 贴的）、服务端
//      原话、错误码、栈、时刻、页面；复制按钮只给固定白名单摘要，服务失联时同样安全；
//   ⑤ 点「重试」后状态行原样写着「已尝试 {n} 次」（单花括号不插值、也没传参）。
// boot-failure-kind.browser 在管家视角里用 CDP Fetch 造几种失败逐条钉住。
import { beginClipboardWrite } from './disclosure-source.js';
import { $, el, setStatus, toast } from './util.js';
import { apiErrorInfo } from './net.js';
import { t } from './i18n.js';

// What a start of the page asks for, and in which order it is drawn. The list and the last thread do not need the settings, so
// they do not wait for them longer than a moment: drawn after them when they are quick (language, engine: no second drawing),
// drawn without them when they are slow, and once more when they are there.
export const SETTINGS_HEAD_START_MS = 400;
export function createBootData({
  bootStep, bootStepSync,
  readSettings,               // GET /api/status, and the language that is set there
  readThreads,                // GET /api/sessions
  threadToOpen = () => null,  // the thread of last time
  openThread, drawEmpty,
  drawAgain = () => {},       // the settings came late: what is on the screen was drawn without them
  alongside = () => {},       // may take its time, nobody waits
  headStart = SETTINGS_HEAD_START_MS,
}) {
  return async function bootData() {
    let settled = false, early = false;
    const settings = bootStep('refreshStatus · GET /api/status', readSettings).finally(() => { settled = true; });
    settings.catch(() => {});   // reported below, at the end at the latest
    await Promise.race([settings, new Promise(go => { setTimeout(go, headStart); })]);
    await bootStep('refreshSessions · GET /api/sessions', readThreads);
    alongside();
    const thread = threadToOpen();
    if (!settled) early = true;
    if (thread) await bootStep('openSession · GET /api/sessions/:id', () => openThread(thread));
    await settings;
    // Nothing to open: a first start. Whether to offer the guide is written in the settings, so this waits for them.
    if (!thread) bootStepSync('renderCurrentSession', drawEmpty);
    else if (early) drawAgain();
  };
}

// After a start the server may still be looking for the command line programs (status.agentCliSearching). Ask again until it
// knows, then hand the answer to `take`, which keeps what the search found. Not a reading of the settings as a whole: that would
// fill the settings page again, over what somebody has typed there. One at a time, bounded: a program that never answers is given
// up by the server.
export function createAgentCliFollow({ api, state, take, pause = 1500, tries = 40 }) {
  let running = null;
  return function follow() {
    if (running || !state.status?.agentCliSearching) return running;
    running = (async () => {
      try {
        for (let i = 0; i < tries; i++) {
          await new Promise(go => { setTimeout(go, pause); });
          if (!state.status?.agentCliSearching) return;   // somebody else has read it
          const fresh = await api('/api/status').catch(() => null);
          if (!fresh || fresh.agentCliSearching) continue;
          take(fresh);
          return;
        }
      } catch { /* the next reading of the status tells it */ } finally { running = null; }
    })();
    return running;
  };
}

// After the first minute, check less often. A hidden page always takes the slowest pace.
function desktopFollowDelay(attempt) {
  const page = globalThis.document;
  return page?.hidden || page?.visibilityState === 'hidden' ? 30000 : attempt < 40 ? 1500 : 10000;
}

// Only replace the fields owned by the search. A settings draft may have changed since it began.
export function followDesktopMcpProbe(state, api, redraw) {
  const searching = () => !!state.status?.desktopMcp?.probing;
  if (state.desktopProbeFollow || !searching()) return state.desktopProbeFollow;
  const read = async () => {
    const fresh = await api('/api/status');
    return fresh?.desktopMcp ? fresh : null;
  };
  state.desktopProbeFollow = followPendingListing(state, state.status, read, searching, fresh => {
    const { desktopMcp, health, mcpConfigPath } = fresh;
    Object.assign(state.status, { desktopMcp, health, mcpConfigPath });
    redraw();
  }).finally(() => { state.desktopProbeFollow = null; });
  return state.desktopProbeFollow;
}

export function settingsListOpen(state, tab) {
  const modal = $('settingsModal');
  return !modal || !modal.classList.contains('hidden') && state._settingsTab === tab;
}

// Reuse the status follow-up when it is running. Skills may still need another reading after discovery.
export async function followPendingListing(state, first, read, current, take) {
  if (!first.desktopMcp?.probing && !first.capabilitiesPending) return;
  const search = first.desktopMcp?.probing && state.desktopProbeFollow;
  let closed = false, timer, wake;
  const close = event => {
    if (event.persisted) return;
    closed = true; clearTimeout(timer); wake?.();
  };
  globalThis.addEventListener?.('pagehide', close);
  try {
    for (let i = 0; !closed && current(); i++) {
      if (!i && search) await search;
      else await new Promise(done => { wake = done; timer = setTimeout(done, desktopFollowDelay(i)); });
      if (closed || !current()) return;
      const fresh = await read().catch(() => null);
      if (!fresh || fresh.desktopMcp?.probing || fresh.capabilitiesPending) continue;
      if (!closed && current()) take(fresh);
      return;
    }
  } finally { globalThis.removeEventListener?.('pagehide', close); }
}

export function createBootFailure({
  apiErrText,                 // 组合根那一份（按码本地化、兜底码保留原话）
  bootData,                   // 重试时重跑的那一段
  afterRecover = async () => {},  // 重试拉起来之后要补的事（组合根：按用户设的语言重应用一次）
  closedWhy = () => null,     // (err, again)：因停收新活被拒时回一个 promise，「要重新打开如意」时是那句话；别的失败回 null（维护闸门 noteStartFailure）
  documentRef = globalThis.document,
} = {}) {
  const doc = documentRef;

  const STATUS_STEP = 'refreshStatus · GET /api/status';
  const SAFE_BOOT_STEPS = new Set([STATUS_STEP, 'refreshSessions · GET /api/sessions', 'openSession · GET /api/sessions/:id', 'renderCurrentSession']);
  const SAFE_BOOT_CODES = new Set(['auth.token_invalid', 'privacy.policy_unavailable', 'config.read_degraded', 'logs.read_failed']);
  function safeBootDiagText(err) {
    const status = Number.isInteger(err?.status) && err.status >= 100 && err.status <= 599 ? err.status : undefined;
    const code = apiErrorInfo(err).code;
    return JSON.stringify({ step: SAFE_BOOT_STEPS.has(err?.bootStep) ? err.bootStep : 'unknown',
      ...(status ? { status } : {}), ...(SAFE_BOOT_CODES.has(code) ? { code } : {}), at: new Date().toISOString(), contentWithheld: true }, null, 2)
      + '\n' + t('privacy.copy.diagnosticOmitted');
  }

  function bootFailureKind(err) {
    const msg = String((err && err.message) || err || '');
    if (typeof TypeError === 'function' && err instanceof TypeError && /fetch|network|load failed/i.test(msg)) return 'unreachable';
    if (/Failed to fetch|NetworkError|ERR_CONNECTION|ECONNREFUSED/i.test(msg)) return 'unreachable';
    return 'step';
  }
  function clearBootFailure() {
    const host = doc.getElementById('bootFailureHost');
    if (host) { host.hidden = true; host.innerHTML = ''; }
  }
  // 诊断要说清【哪一步】：bootData 每一步抛错时给错误贴上步骤名（只贴一次 —— 最里层那一步说了算）。
  function tagBootStep(err, step) {
    const e = err instanceof Error ? err : new Error(String(err));
    if (!e.bootStep) { try { e.bootStep = step; } catch { /* 冻结的错误对象:不贴 */ } }
    return e;
  }
  async function bootStep(step, fn) {
    try { return await fn(); } catch (err) { throw tagBootStep(err, step); }
  }
  function bootStepSync(step, fn) {
    try { return fn(); } catch (err) { throw tagBootStep(err, step); }
  }
  function bootDiagText(err) {
    const e = err && typeof err === 'object' ? err : {};
    const info = apiErrorInfo(err);
    const clip = (s, n) => { const v = String(s || ''); return v.length > n ? v.slice(0, n) + '…' : v; };
    const kindLine = bootFailureKind(err) === 'unreachable' ? t('bootFailure.diag.kindUnreachable')
      : e.status ? t('bootFailure.diag.kindHttp', { status: e.status, path: e.path || '' })
        : t('bootFailure.diag.kindClient', { name: e.name || typeof err });
    const lines = [`${t('bootFailure.diag.step')}: ${e.bootStep || '—'}`, `${t('bootFailure.diag.kind')}: ${kindLine}`];
    const human = apiErrText(err);
    if (human) lines.push(`${t('bootFailure.diag.summary')}: ${clip(human, 600)}`);
    if (info.message && info.message !== human) lines.push(`${t('bootFailure.diag.raw')}: ${clip(info.message, 2000)}`);
    if (info.code) lines.push(`${t('bootFailure.diag.code')}: ${info.code}`);
    // 栈只给前端异常（拿到了 HTTP 响应的，栈只会指向 api() 自己，没信息量）；首行就是「名字: 消息」，去掉。
    const stack = !e.status && typeof e.stack === 'string'
      ? e.stack.split('\n').map(s => s.trim()).filter(s => s && s !== `${e.name || ''}: ${e.message || ''}`).slice(0, 8) : [];
    if (stack.length) { lines.push(`${t('bootFailure.diag.stack')}:`); stack.forEach(s => lines.push('  ' + s)); }
    let since = '';
    try { since = (performance.now() / 1000).toFixed(1); } catch { /* ignore */ }
    lines.push(`${t('bootFailure.diag.when')}: ${new Date().toISOString()}${since ? ' · ' + t('bootFailure.diag.sinceLoad', { s: since }) : ''}`);
    try { lines.push(`${t('bootFailure.diag.page')}: ${location.origin} · ${doc.documentElement.lang || '-'} · ${navigator.userAgent}`); } catch { /* ignore */ }
    return lines.join('\n');
  }

  let retryCount = 0, unloaded = false;   // unloaded：界面还没拉起来过
  async function tryAgain() {
    retryCount += 1;
    setStatus(t('bootFailure.reconnectingStatus', { n: retryCount }));
    try {
      await bootData();   // 成功后 bootData 重绘界面、这张浮层卡收起
      unloaded = false; clearBootFailure();
      try { await afterRecover(); } catch { /* 补的事没成不影响已拉起的界面 */ }
    } catch (e) { renderBootFailure(e); }
  }
  function buildBootFailureCard(err, restart = '') {
    const unreachable = bootFailureKind(err) === 'unreachable';
    const wrap = el('div', 'boot-failure');
    wrap.dataset.kind = unreachable ? 'unreachable' : restart ? 'restart' : 'step';
    wrap.setAttribute('role', 'alert');
    wrap.appendChild(el('div', 'boot-failure-icon', '⚠'));
    // 每一支都写成字面的 t('键') —— 键的使用扫描与 uimode-style (S2) 都按字面认。
    wrap.appendChild(el('h2', 'boot-failure-title', unreachable ? t('bootFailure.title') : restart ? t('bootFailure.restartTitle') : t('bootFailure.stepTitle')));
    wrap.appendChild(el('p', 'boot-failure-lead', unreachable ? t('bootFailure.lead') : restart || t('bootFailure.stepLead')));
    if (unreachable) {
      const ul = el('ul', 'boot-failure-reasons');
      [
        [t('connection.reason.portOccupied'), t('connection.reason.portOccupiedDesc')],
        [t('connection.reason.serverNotStarted'), t('connection.reason.serverNotStartedDesc')],
        [t('connection.reason.securityBlock'), t('connection.reason.securityBlockDesc')],
      ].forEach(([title, desc]) => {
        const li = el('li', 'boot-failure-reason');
        li.appendChild(el('span', 'boot-failure-reason-t', title));
        li.appendChild(el('span', 'boot-failure-reason-d', desc));
        ul.appendChild(li);
      });
      wrap.appendChild(ul);
    }
    const actions = el('div', 'boot-failure-actions');
    const retry = el('button', 'primary boot-retry', unreachable ? t('bootFailure.retry') : t('bootFailure.stepRetry'));
    retry.type = 'button';
    retry.setAttribute('aria-label', unreachable ? t('bootFailure.retryAria') : t('bootFailure.stepRetryAria'));
    retry.onclick = () => { retry.disabled = true; retry.textContent = t('bootFailure.reconnecting'); return tryAgain(); };
    if (!restart) actions.appendChild(retry);   // 切换或搬动过数据：这个进程不再收新活，重新加载多少次都一样
    // 服务是通的那一种：界面其实能用，给一个「先继续用」把卡收起（要重新打开时也得收得起：退出如意的按钮在设置里）。
    if (!unreachable) {
      const dismiss = el('button', 'ghost boot-dismiss', restart ? t('common.gotIt') : t('bootFailure.stepDismiss'));
      dismiss.type = 'button';
      dismiss.onclick = () => { clearBootFailure(); };
      actions.appendChild(dismiss);
    }
    // 诊断面板：默认折叠；原文（可能含英文栈）只在这里出现。
    const panel = el('div', 'boot-failure-diag');
    panel.id = 'bootDiagPanel'; panel.hidden = true;
    const diagText = bootDiagText(err);
    const pre = el('pre', 'boot-failure-diag-pre', diagText);
    panel.appendChild(pre);
    panel.appendChild(el('p', 'boot-failure-hint', t('bootFailure.diagHint')));
    const copy = el('button', 'ghost boot-diag-copy', t('bootFailure.diagCopy'));
    copy.type = 'button';
    copy.onclick = async () => {
      try {
        const clipboard = beginClipboardWrite(); clipboard.resolve(new Blob([safeBootDiagText(err)], { type: 'text/plain' })); await clipboard.pending;
        copy.textContent = t('common.copied');
      }
      catch {
        // A failed copy never selects or exposes the raw diagnostic as a fallback.
        copy.textContent = t('bootFailure.diagCopyFailed');
      }
      setTimeout(() => { copy.textContent = t('bootFailure.diagCopy'); }, 2000);
    };
    panel.appendChild(copy);
    const diag = el('button', 'ghost boot-diag', t('bootFailure.diagButton'));
    diag.type = 'button';
    diag.setAttribute('aria-controls', 'bootDiagPanel');
    diag.setAttribute('aria-expanded', 'false');
    diag.onclick = () => { panel.hidden = !panel.hidden; diag.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true'); };
    actions.appendChild(diag);
    wrap.appendChild(actions);
    wrap.appendChild(panel);
    return wrap;
  }
  function renderBootFailure(err) {
    unloaded = true;
    const asked = closedWhy(err, () => { if (unloaded) void tryAgain(); });
    if (asked) void asked.catch(() => '').then(restart => drawBootFailure(err, restart));
    else drawBootFailure(err);
  }
  function drawBootFailure(err, restart = '') {
    const unreachable = bootFailureKind(err) === 'unreachable';
    try { console.error('[ruyi boot]', (err && err.bootStep) || '', err); } catch { /* ignore */ } // 开发者工具里也留一份带栈的
    try { setStatus(unreachable ? t('connection.cannotConnect') : restart ? t('bootFailure.restartTitle') : t('bootFailure.stepStatus')); } catch { /* ignore */ }
    try { toast(unreachable ? t('toast.connectFail') : restart ? t('bootFailure.restartTitle') : t('bootFailure.stepToast'), 'err'); } catch { /* ignore */ }
    // 挂在外框之上（body 的直接孩子、定位 fixed）—— 两个视角都看得见；修前画在 #messages 里，管家视角看不见。
    let box = doc.getElementById('bootFailureHost');
    if (!box) {
      box = el('div', 'boot-failure-host');
      box.id = 'bootFailureHost';
      doc.body.appendChild(box);
    }
    box.hidden = false;
    box.innerHTML = '';
    box.appendChild(buildBootFailureCard(err, restart));
    const first = box.querySelector(restart ? '.boot-dismiss' : '.boot-retry');
    if (first) setTimeout(() => { try { first.focus(); } catch { /* ignore */ } }, 0);
  }

  return { bootFailureKind, clearBootFailure, tagBootStep, bootStep, bootStepSync, renderBootFailure };
}
