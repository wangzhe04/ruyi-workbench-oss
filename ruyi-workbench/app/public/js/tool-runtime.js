'use strict';

// EC-D：计划卡、原始事件、通用工具调用与 PowerShell 会话领域。
import { state } from './state.js';
import { api } from './net.js';
import { $, el, escapeHtml, toast } from './util.js';
import { t } from './i18n.js';
import { createLivePlans, createPlanCard } from './turn-plan.js';

export function createToolRuntimeDomain({
  apiErrText = error => String(error && error.message || error || ''),
  decidePlan = () => {},
  setComposerHint = () => {},
  renderMarkdown = text => String(text || ''),
  highlightIn = () => {},
  sealLiveTextSegment = () => {},
  keepPlace = () => {},
  maybeScrollToBottom = () => {},
} = {}) {
  const { handlePlanEvent, expirePendingPlanCards, resolveClassicPlanIntervention } = createLivePlans({ planCard: createPlanCard({ el, t, renderMarkdown, highlightIn }), t, toast, apiErrText, decidePlan, setComposerHint, sealLiveTextSegment, keepPlace, maybeScrollToBottom });

/* ---------------- debug panel ---------------- */
let rawEventDomQueue = [];
let rawEventRaf = 0;
function rawEventRow(item) {
  const row = el('div', 'rl');
  row.innerHTML = `<span class="seq">#${item.seq}</span> ${escapeHtml(String(item.line || '').slice(0, 4000))}`;
  return row;
}
function renderRawEventSnapshot() {
  const pre = $('rawEvents'); if (!pre) return;
  const frag = document.createDocumentFragment();
  for (const item of state.rawEvents) frag.appendChild(rawEventRow(item));
  pre.replaceChildren(frag);
  rawEventDomQueue = [];
  if ($('debugAutoscroll')?.checked) pre.scrollTop = pre.scrollHeight;
}
// 性能(前端):流式时每一行事件都要问一次「调试页签开着没有」。修前每次在整棵 DOM 上 querySelector(长会话一万多个
// 节点,2000 行事件累计 ~0.5 s);现在记住那颗按钮,只看它的 class —— 判据与原选择器相同(按钮被换掉就重新找)。
let debugTabButton = null;
let debugTabLookupAt = 0;
function debugTabActive() {
  if (!debugTabButton || !debugTabButton.isConnected) {
    // 找不到时一秒内不再找(审查轮:这枚页签现在多半不在 DOM 里,修前每条流式事件都跑一次全文档 querySelector)
    const now = Date.now();
    if (now - debugTabLookupAt < 1000) return false;
    debugTabLookupAt = now;
    debugTabButton = document.querySelector('.tool-pane .tool-tabs button[data-tab="debug"]');
  }
  return Boolean(debugTabButton && debugTabButton.classList.contains('active'));
}
function scheduleRawEventDom(item) {
  // The debug feed used to build thousands of hidden DOM rows during normal chat streaming. Keep only the
  // bounded data cache while its tab is hidden; render it on demand when Debug is opened.
  if (!debugTabActive()) return;
  rawEventDomQueue.push(item);
  if (rawEventRaf) return;
  rawEventRaf = requestAnimationFrame(() => {
    rawEventRaf = 0;
    const pre = $('rawEvents'); if (!pre) { rawEventDomQueue = []; return; }
    const frag = document.createDocumentFragment();
    for (const queued of rawEventDomQueue.splice(0)) frag.appendChild(rawEventRow(queued));
    pre.appendChild(frag);
    while (pre.childElementCount > 2000) pre.firstChild.remove();
    if ($('debugAutoscroll')?.checked) pre.scrollTop = pre.scrollHeight;
  });
}
function pushRawEvent(seq, line, sourceSessionId) {
  const item = { seq, line, sourceSessionId };
  state.rawEvents.push(item);
  if (state.rawEvents.length > 2000) state.rawEvents.shift();
  scheduleRawEventDom(item);
}
function appendToolOutput(value, append = false) {
  const out = $('toolOutput');
  const txt = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  out.textContent = append ? `${out.textContent}\n${txt}`.slice(-20000) : txt;
}

/* ---------------- tools ---------------- */
// 人按的只有「打开」（office_open）。工具自己说没成（文件被删、被移走）也是一句回话，修前只进看不见的输出框，按了像没按。
const OPEN_REFUSED = { not_found: 'delivery.file.missing', 'not-allowed': 'file.tree.notAllowed' };
async function runTool(name, body) {
  appendToolOutput(t('status.running'));
  try {
    const { result } = await api(`/api/tools/${name}`, { method: 'POST', body: JSON.stringify(body || {}) }); appendToolOutput(result);
    if (result && result.ok === false) toast(t('file.open.failed', { reason: OPEN_REFUSED[result.code] ? t(OPEN_REFUSED[result.code]) : apiErrText(String(result.error || t('common.unknown'))) }), 'err');
  }
  catch (err) { appendToolOutput(err.message || String(err)); toast(t("toast.toolError", { p1: apiErrText(err) }), 'err'); }
}

/* 第59波：文件浏览与安全预览实现已拆入 ./js/file-browser.js。 */

/* 第59波：产物画廊实现已拆入 ./js/artifact-changes.js。 */

/* 第59波：审计、存储与性能观测实现已拆入 ./js/operations-observability.js。 */

/* 第59波：变更中心实现已拆入 ./js/artifact-changes.js。 */

/* ---------------- config / status ---------------- */
/* EC-D：技能与记忆实现已拆入 ./js/skills-memory.js。 */
  return Object.freeze({
    appendToolOutput,
    handlePlanEvent,
    expirePendingPlanCards,
    pushRawEvent,
    renderRawEventSnapshot,
    resolveClassicPlanIntervention,
    runTool,
  });
}
