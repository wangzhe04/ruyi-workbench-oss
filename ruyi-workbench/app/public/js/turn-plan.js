// The plan of a turn: its card while the turn runs, and the one that is drawn from the thread.
import { $, el as make, toast } from './util.js';
import { t as say } from './i18n.js';
import { planEndedWithTurn } from './turn-narrative.js';
import { MARKDOWN_SYNC_MAX_CHARS } from './turn-words.js';

// 回合先没了的计划：没有人驳回过它，卡上写「已取消」和同一句「已失效」（实时那张也是，tool-runtime.js）。
export const planAsItStands = (plan, t) => (plan.status === 'rejected' && planEndedWithTurn(plan.note) ? { ...plan, status: 'cancelled', note: t('plan.result.expired') } : plan);

export function createStatePill({ el, t }) {
  function narrativeStateLabel(status) {
    const key = {
      pending: 'narrative.status.pending', paused: 'narrative.status.paused',
      allowed: 'narrative.status.allowed', denied: 'narrative.status.denied',
      approved: 'narrative.status.approved', rejected: 'narrative.status.rejected',
      answered: 'narrative.status.answered', cancelled: 'narrative.status.cancelled',
      running: 'status.running', done: 'status.done', error: 'status.error',
      background: 'narrative.status.background', // 代理模式 v2:后台代理 run(回合收尾不标 cancelled)
      snapshot: 'narrative.status.snapshot', removed: 'narrative.status.removed',
      updated: 'narrative.status.updated',
    }[String(status || '')] || 'narrative.status.updated';
    return t(key);
  }
  function narrativeStatePill(status) {
    const value = String(status || 'updated');
    return el('span', `narrative-state-pill state-${value}`, narrativeStateLabel(value));
  }
  return narrativeStatePill;
}

export function createStoredPlan({ el, t, renderMarkdown, highlightIn, bindMermaidDocument, narrativeStatePill }) {
  function narrativePlanCard(segment, sourceLocator) {
    const kimiSnapshot = segment && segment.readOnly === true && segment.source === 'kimi-acp';
    const card = el('div', `plan-card narrative-plan${kimiSnapshot ? ' kimi-plan-snapshot' : ''}`);
    if (kimiSnapshot) {
      card.dataset.planId = String(segment.planId || '');
      card.dataset.readOnly = 'true';
      card.dataset.source = 'kimi-acp';
      card.dataset.status = segment.status === 'removed' ? 'removed' : 'snapshot';
      card.classList.toggle('kimi-plan-snapshot-removed', segment.status === 'removed');
    }
    const head = el('div', 'plan-card-head');
    const status = kimiSnapshot
      ? (segment.status === 'removed' ? 'removed' : 'snapshot')
      : segment.status;
    head.append(
      el('span', '', kimiSnapshot ? t('plan.kimiSnapshot.heading') : t('chat.planSegment')),
      narrativeStatePill(status),
    );
    card.append(head);
    const body = el('div', 'plan-card-body md');
    const markdown = String(segment.markdown || '');
    if (markdown.length <= MARKDOWN_SYNC_MAX_CHARS) {
      body.innerHTML = renderMarkdown(markdown);
      if (sourceLocator) bindMermaidDocument(body, sourceLocator, markdown);
      highlightIn(body);
    } else { body.classList.add('plain'); body.textContent = markdown; }
    card.append(body);
    if (kimiSnapshot && segment.path) {
      card.append(el('div', 'narrative-state-note kimi-plan-snapshot-path', t('plan.kimiSnapshot.path', { path: String(segment.path).slice(0, 2000) })));
    } else if (segment.note) card.append(el('div', 'narrative-state-note', segment.note));
    return card;
  }
  return narrativePlanCard;
}

export function createLivePlans({ apiErrText, decidePlan, setComposerHint, engineLabel, renderMarkdown, highlightIn, sealLiveTextSegment, maybeScrollToBottom, el = make, t = say }) {
const PLAN_DECISION_PREFIX = 'wcw.plan.';
function loadPlanDecision(planId) {
  if (!planId) return null;
  try { const raw = localStorage.getItem(PLAN_DECISION_PREFIX + planId); return raw ? JSON.parse(raw) : null; }
  catch { return null; }
}
function savePlanDecision(planId, decision, note) {
  if (!planId) return;
  try { localStorage.setItem(PLAN_DECISION_PREFIX + planId, JSON.stringify({ decision, note: note || '', ts: Date.now() })); }
  catch { /* ignore */ }
}
// F1c 去重守卫:同一个 planId 的 plan 事件重放不再叠卡;但新的 planId(第二次计划)永不被挡(见 handlePlanEvent 入口)。
  // 判据查【活 DOM】而不是页面级 Set:计划等待批准时切会话再切回,mountActiveTurn 会按事件全量重放、重建实时壳,
  // 旧壳已脱离文档 —— 修前页面级 renderedPlanIds 仍记着这个 planId,重放的 plan 事件直接 return,批准/修改意见/放弃
  // 三枚按钮全没了,回合卡在等批准。只认「现在还在屏上」的那张卡;Kimi 只读快照卡不算(它与真批准卡可同 id)。
  function livePlanCard(planId) {
    if (!planId) return null;
    return [...document.querySelectorAll('.plan-card[data-plan-id]')]
      .find(node => node.dataset.planId === String(planId) && !node.classList.contains('kimi-plan-snapshot')) || null;
  }
  const MARKDOWN_SYNC_MAX_CHARS = 48_000;

  function setPlanMarkdownBody(body, markdown) {
    const value = String(markdown || '');
    const formatted = value.length <= MARKDOWN_SYNC_MAX_CHARS;
    body.classList.toggle('md', formatted);
    body.classList.toggle('plain', !formatted);
    if (formatted) {
      body.innerHTML = renderMarkdown(value); // renderMarkdown sanitizes (allowlist + protocol filter)
      highlightIn(body);
    } else {
      body.textContent = value;
    }
  }

// 计划决策后收起的人话结果文案(F1a)。
function planResultLabel(decision, note) {
  if (decision === 'reject') return { text: t('plan.result.rejected'), cls: 'rej' };
  return { text: note ? t('plan.result.approvedWithNote') : t('plan.result.approved'), cls: 'ok' };
}

// 构建一张计划卡的 DOM。decidedState 非空 → 直接渲染为收起态(静态重渲染 / 已决策);否则渲染可操作态,
// 由调用方接线按钮。返回 { card, setDecided } 供 live 路径决策后收起。markdown 走 renderMarkdown(白名单消毒)。
function buildPlanCard(planId, markdown) {
  const card = el('div', 'plan-card');
  card.dataset.planId = String(planId || '');
  // 收起态点击展开:头部作为可点区域。展开=切换 .plan-expanded(CSS 收起态下也能重新露出正文)。
  const head = el('div', 'plan-card-head', t('plan.card.heading', { engine: engineLabel() }));
  card.appendChild(head);

  const md = el('div', 'plan-card-body md');
  md.innerHTML = renderMarkdown(markdown || ''); // renderMarkdown sanitizes (allowlist + protocol filter)
  card.appendChild(md);
  highlightIn(md);

  // 修改意见 textarea — hidden until 「修改意见」 is clicked; submitting it = approve carrying the note.
  const noteWrap = el('div', 'plan-card-note'); noteWrap.style.display = 'none';
  const noteTa = document.createElement('textarea');
  noteTa.rows = 2; noteTa.placeholder = t('plan.card.notePlaceholder');
  const noteSend = el('button', 'primary', t('plan.card.approveWithNote'));
  noteWrap.append(noteTa, noteSend);
  card.appendChild(noteWrap);

  const foot = el('div', 'plan-card-foot');
  const approve = el('button', 'primary', t('plan.card.approve'));
  const amend = el('button', 'ghost', t('plan.card.amend'));
  const reject = el('button', 'danger', t('plan.card.reject'));
  foot.append(approve, amend, reject);
  card.appendChild(foot);

  // 收起结果行(始终建好,decided 前不显示)。点击它或头部可展开/收起原文。
  const res = el('div', 'plan-card-result');
  card.appendChild(res);

  // F1a:收起态下点头部/结果行 → 切换展开,让用户重看原计划。
  const toggleExpand = () => { if (card.classList.contains('decided')) card.classList.toggle('plan-expanded'); };
  head.style.cursor = 'pointer';
  head.addEventListener('click', toggleExpand);
  res.addEventListener('click', toggleExpand);

  const setDecided = (decision, note) => {
    card.classList.add('decided');
    card.classList.remove('plan-expanded');
    [approve, amend, reject, noteSend].forEach(b => { b.disabled = true; });
    noteWrap.style.display = 'none';
    const lab = planResultLabel(decision, note);
    res.textContent = lab.text + t('plan.result.expandHint');
    res.className = `plan-card-result ${lab.cls}`;
  };

  // 回合被停止 / 失败收尾:服务端那头的等待已随回合作废,这张还没决定的卡标成「已失效」—— 禁用按钮并收起,
  // 免得按钮仍可点、点了只得一句「已过期」。已决的卡不会走到这里(见 expirePendingPlanCards)。
  const setExpired = () => {
    card.classList.add('decided', 'plan-expired');
    card.classList.remove('plan-expanded');
    [approve, amend, reject, noteSend].forEach(b => { b.disabled = true; });
    noteWrap.style.display = 'none';
    res.textContent = t('plan.result.expired') + t('plan.result.expandHint');
    res.className = 'plan-card-result rej';
    setComposerHint('');
  };
  card.__expire = setExpired;

  return { card, head, approve, amend, reject, noteWrap, noteTa, noteSend, setDecided };
}

// Render the in-flow plan card. `main` is the live assistant message container. `live` is the streaming
// state (F1b: sealing the current text bubble so post-plan deltas land BELOW the card, not above it).
// The card shows the plan markdown + 批准执行 / 修改意见 / 放弃; a decision POSTs to /api/plan/decision and the
// turn resumes (approve) or ends (reject). After a decision the card collapses to a one-line result (F1a),
// and the decision is persisted by planId (F1d) so a session reload re-renders it collapsed.
function handlePlanEvent(evt, main, live) {
  const planId = evt.planId || '';
  // F1c 去重守卫:同一 planId 的重放不叠卡(新 planId —— 第二次计划 —— 不受影响,继续渲染)。查活 DOM,见 livePlanCard。
  if (planId && livePlanCard(planId)) return;

  // 第54波: plan 本身通常已作为 assistant_delta 流过。若当前文本块与 markdown 相同，转成语义计划卡
  // 而不是重复显示；后续 assistant_delta 会在卡片后按需创建新的文本段。
  if (live) sealLiveTextSegment(live, evt.markdown || '');

  const built = buildPlanCard(planId, evt.markdown || '');
  const { card, approve, amend, reject, noteWrap, noteTa, noteSend, setDecided } = built;

  let decided = false;
  const finish = (decision, note) => {
    if (decided) return; decided = true;
    setComposerHint('');
    setDecided(decision, note);
    savePlanDecision(planId, decision, note); // F1d 持久化
  };
  card.__resolveIntervention = finish;

  const host = main || $('messages');
  // 重放重建:这张计划若本机已有决定记录(F1d 持久化),直接画成已决收起态,不再亮按钮、也不再设「等批准」提示。
  const prior = loadPlanDecision(planId);
  if (prior && (prior.decision === 'approve' || prior.decision === 'reject')) {
    decided = true;
    setDecided(prior.decision, prior.note);
    host.appendChild(card);
    maybeScrollToBottom();
    return;
  }

  approve.onclick = async () => { const r = await decidePlan(planId, 'approve'); if (r && r.ok) finish('approve'); else if (r) toast(apiErrText(r.error) || t('plan.expired'), ''); };
  reject.onclick = async () => { const r = await decidePlan(planId, 'reject'); if (r && r.ok) finish('reject'); else if (r) toast(apiErrText(r.error) || t('plan.expired'), ''); };
  amend.onclick = () => { noteWrap.style.display = ''; noteTa.focus(); };
  noteSend.onclick = async () => {
    const note = noteTa.value.trim();
    const r = await decidePlan(planId, 'approve', note);
    if (r && r.ok) finish('approve', note);
    else if (r) toast(apiErrText(r.error) || t('plan.expired'), '');
  };

  // F1b:计划卡插在已封存的旧 bubble 之后、新 bubble(若已建)之前。此刻新 bubble 尚未建(finish 才建),
  // 所以直接 append 即可落在旧文本块之后。
  host.appendChild(card);
  setComposerHint(t('plan.awaitingApproval'));
  maybeScrollToBottom();
}

// 停止 / 失败收尾时,把【这一回合壳里】还没决定的经典计划卡标成已失效(禁用按钮),并清掉「AI 在等你批准计划」提示。
// root = 本回合的实时壳(缺省整页);已决的、Kimi 只读快照卡不动。返回标了几张。
function expirePendingPlanCards(root) {
  const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
  let count = 0;
  for (const card of scope.querySelectorAll('.plan-card[data-plan-id]')) {
    if (card.classList.contains('decided') || card.classList.contains('kimi-plan-snapshot')) continue;
    if (typeof card.__expire !== 'function') continue;
    card.__expire();
    count += 1;
  }
  return count;
}

function resolveClassicPlanIntervention({ interventionId, action, feedback } = {}) {
  const id = String(interventionId || '');
  if (!id) return false;
  const card = [...document.querySelectorAll('.plan-card[data-plan-id]')].find(node => node.dataset.planId === id);
  if (!card || typeof card.__resolveIntervention !== 'function') return false;
  // 按「停止」时，这一条与停止的回执谁先到都有可能：卡上写的是同一句「已失效」，不写成用户放弃了它。
  if (action === 'reject' && planEndedWithTurn(feedback)) {
    if (!card.classList.contains('decided')) card.__expire();
    return true;
  }
  card.__resolveIntervention(action === 'reject' ? 'reject' : 'approve', String(feedback || ''));
  return true;
}
  return { handlePlanEvent, expirePendingPlanCards, resolveClassicPlanIntervention };
}
