'use strict';

// EC-D 第61波：用量看板领域（缓存、范围筛选、聚合与 SVG 图表）。
import { api } from './net.js';
import { $, el, fmtTokens, toast } from './util.js';
import { threadShownTitle } from './thread-facts.js';
import { getLocale, t } from './i18n.js';
import { isNextLook } from './look.js';

export function createUsageDashboardDomain({
  apiErrText = error => String(error && error.message || error || ''),
  openSession = async () => {},
} = {}) {
/* ============================================================
   用量看板（前端面板 + 手绘 SVG 图表）。数据来自只读端点
   GET /api/usage/summary?range=today|week|month|all（默认 month），
   经 api() 带 token 拉取。所有不可信内容一律 el()/textContent 渲染，
   SVG 数值自算 round，绝不 innerHTML 拼接。只有 token 与回合数，没有金额。
   ============================================================ */
const usageState = { loaded: false, range: 'month', data: null };
// 数值小工具：整数千分位、SVG 坐标两位小数。
function fmtInt(n) { return (Number(n) || 0).toLocaleString(getLocale()); }
function round2(x) { return Math.round((Number(x) || 0) * 100) / 100; }
function engineDisplayName(engine) { return engine === 'claude' ? 'Claude' : engine === 'openai' ? t('chat.providerNative') : (engine || t('common.other')); }

// 连点「今天 → 本周」时两发请求同时在飞：修前谁后到谁画，慢的「今天」会盖掉已经选中的「本周」。
// 每发取一个序号，回来时已不是最新那一发就整个丢掉（数据、画面、忙碌标记都归最新那一发管）。
// 已经有数字在屏上时不清空：新的到了再换上，滚到的位置留着，一样就不动（每轮对话结束都会重读一次）。
let usageLoadSeq = 0;
// 「今天」「本月」过了零点就是另一天的事：记着这份数字是哪天问的，不是今天的就清掉重问 —— 再打开、窗口回到眼前、一直摊开着，都算。
const today = () => new Date().toDateString();
function freshenUsage() {
  if (usageState.data && usageState.day !== today() && !document.hidden && $('usagePanel')?.getClientRects().length) void reloadUsage();
}
async function loadUsage() {
  const host = $('usagePanel'); if (!host) return;
  const seq = ++usageLoadSeq;
  const range = usageState.range || 'month', day = today();
  host.setAttribute('aria-busy', 'true');
  if (!usageState.data) { host.textContent = ''; host.appendChild(usageNoticeCard(t('usage.loading'))); }
  try {
    const r = await api(`/api/usage/summary?range=${encodeURIComponent(range)}`);
    // 29c: 运营指标(干预/额度用完率)随用量面板一并拉,失败静默(纯附加信息,不阻断用量展示)。
    r.opsMetrics = await api('/api/ops/metrics?days=7').catch(() => null);
    if (seq !== usageLoadSeq) return;
    const same = usageState.data && JSON.stringify(usageState.data) === JSON.stringify(r), place = host.scrollTop;
    usageState.data = r; usageState.loaded = true; usageState.day = day;
    if (same) return;
    const focused = host.contains(document.activeElement) ? document.activeElement.dataset.sessionId : '';
    renderUsage(r);
    host.scrollTop = place;
    if (focused) [...host.querySelectorAll('[data-session-id]')].find(row => row.dataset.sessionId === focused)?.focus({ preventScroll: true });
  } catch (e) {
    if (seq !== usageLoadSeq) return;
    // 失败不算「已加载」：修前记成 loaded=true、data=null，之后每次打开页签都只画「暂不可用」、再也不重拉。
    usageState.loaded = false;
    if (usageState.data) return;   // 屏上那份留着；下次打开页签再读
    host.textContent = ''; host.appendChild(usageNoticeCard(t('usage.loadFailed', { reason: apiErrText(e) })));
  } finally { if (seq === usageLoadSeq) host.removeAttribute('aria-busy'); }
}
// 用户自己按的（换范围、刷新）：先清空，看得出按到了。
function reloadUsage() { usageState.data = null; usageState.loaded = false; return loadUsage(); }
function setUsageRange(range) {
  if (!['today', 'week', 'month', 'all'].includes(range) || usageState.range === range) return;
  usageState.range = range;
  document.querySelectorAll('.usage-range-btn').forEach(b => { const on = b.dataset.range === range; b.classList.toggle('active', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
  reloadUsage();
}
// 空态 / 加载态 / 错误态统一卡片（带如意云纹水印，textContent 安全）。
function usageNoticeCard(msg) {
  const card = el('div', 'usage-empty');
  card.appendChild(el('div', 'usage-empty-cloud'));
  card.appendChild(el('p', 'usage-empty-text', msg));
  return card;
}
function renderUsage(data) {
  const host = $('usagePanel'); if (!host) return;
  host.textContent = '';
  if (!data || data.ok === false) { host.appendChild(usageNoticeCard(t('usage.unavailable'))); return; }
  const totals = data.totals || {};
  const byEngine = Array.isArray(data.byEngine) ? data.byEngine : [];
  const byProvider = Array.isArray(data.byProvider) ? data.byProvider : [];
  const bySession = Array.isArray(data.bySession) ? data.bySession : [];
  const byDay = Array.isArray(data.byDay) ? data.byDay : [];
  const hasAny = (Number(totals.inTok) || 0) + (Number(totals.outTok) || 0) + (Number(totals.turns) || 0) > 0
    || byEngine.length || byProvider.length || bySession.length || byDay.length;
  if (!hasAny) { host.appendChild(usageNoticeCard(t('usage.empty'))); return; }
  host.appendChild(usageAggHead(totals));
  // 29c: 运营指标行(近 7 天干预次数 / 任务额度用完率)——无人值守质量一眼可见;无数据(全 0)不占版面。
  const ops = data.opsMetrics;
  if (ops && ops.ok && ((ops.interventions && ops.interventions.total > 0) || (ops.missions && ops.missions.started > 0))) {
    const line = el('div', 'muted usage-ops-line');
    const bits = [t('usage.opsInterventions', { days: ops.days, count: ops.interventions.total })];
    if (ops.missions.started > 0) bits.push(t('usage.opsMissions', { count: ops.missions.started, rate: (ops.missions.budgetOverrunRate * 100).toFixed(0) + '%' }));
    line.textContent = '🛠 ' + bits.join(t('usage.opsSeparator'));
    host.appendChild(line);
  }
  if (byEngine.length) host.appendChild(usageGroup(t('usage.group.engine'), byEngine, 'engine'));
  if (byProvider.length) host.appendChild(usageGroup(t('usage.group.provider'), byProvider, 'provider'));
  if (bySession.length) host.appendChild(usageGroup(t('usage.group.session'), bySession, 'session'));
  if (byDay.length) host.appendChild(usageTrend(byDay));
}
// 聚合头：输入/输出 tokens + 轮次(含估算标注)。
function usageAggHead(totals) {
  const wrap = el('div', 'usage-agg');
  const stats = el('div', 'usage-agg-stats');
  stats.appendChild(usageStat(t('usage.inputTokens'), fmtInt(totals.inTok), Number(totals.cachedInTok) > 0 ? t('usage.cachedInputTokens', { count: fmtInt(totals.cachedInTok), percent: Math.floor(totals.cachedInTok / Math.max(1, totals.inTok) * 100) }) : ''));
  stats.appendChild(usageStat(t('usage.outputTokens'), fmtInt(totals.outTok)));
  const est = Number(totals.estimatedTurns) || 0;
  // v1.4-OSS 用量看板(补): 工作流子代理回合与辅助调用(压缩/起草)也计入总回合数，附一条小注记说明其构成。
  const subAgents = Number(totals.subagentTurns) || 0;
  const auxCalls = Number(totals.auxCalls) || 0;
  const turnSub = [est > 0 ? t('usage.turns.estimated', { count: fmtInt(est) }) : '', subAgents > 0 ? t('usage.turns.subagent', { count: fmtInt(subAgents) }) : '', auxCalls > 0 ? t('usage.turns.aux', { count: fmtInt(auxCalls) }) : ''].filter(Boolean).join(' · ');
  stats.appendChild(usageStat(t('usage.turns'), fmtInt(totals.turns), turnSub));
  wrap.appendChild(stats);
  return wrap;
}
function usageStat(label, value, sub) {
  const box = el('div', 'usage-stat');
  box.appendChild(el('div', 'usage-stat-val', value));
  box.appendChild(el('div', 'usage-stat-label', label));
  if (sub) box.appendChild(el('div', 'usage-stat-sub', sub));
  return box;
}
// 分组条：按 tokens 归一。sr-only 概述 + 逐条手绘 SVG 水平条。
function usageGroup(title, list, kind) {
  const wrap = el('div', 'usage-group' + (list.length === 1 ? ' is-one' : '')); wrap.dataset.kind = kind;   // one row has nothing to be compared with: the new look shows no bar
  wrap.appendChild(el('div', 'usage-group-title', title));
  const rows = list.map(e => ({ e, tok: (Number(e.inTok) || 0) + (Number(e.outTok) || 0) }));
  const max = Math.max(1, ...rows.map(r => r.tok));
  const names = rows.map(r => usageEntryName(r.e, kind) + ' ' + t('usage.tokenCount', { count: fmtTokens(r.tok) })).join(t('usage.group.nameSeparator'));
  wrap.appendChild(el('p', 'sr-only', t('usage.group.summary', { title, count: rows.length, names })));
  const bars = el('div', 'usage-bars');
  for (const r of rows) bars.appendChild(usageBar(r.e, r.tok, max, kind));
  wrap.appendChild(bars);
  return wrap;
}
function usageEntryName(e, kind) {
  if (kind === 'engine') return engineDisplayName(e.engine);
  if (kind === 'session') return e.title ? threadShownTitle({ title: e.title }, t('usage.session.unnamed')) : e.sessionId || t('usage.session.unnamed');
  return e.label || e.provider || t('usage.provider.unknown');
}
function usageBar(entry, tok, max, kind) {
  const row = el('div', 'usage-bar-row');
  const labelWrap = el('div', 'usage-bar-label');
  labelWrap.appendChild(el('span', 'usage-bar-name', usageEntryName(entry, kind)));
  const src = entry.sourceLabel || entry.source;
  if (src && kind !== 'session') labelWrap.appendChild(el('span', 'usage-bar-src', src));
  // 会话条可点击 → 打开该会话（openSession 走 /api/sessions/:id）。键盘可达。
  if (kind === 'session' && entry.sessionId) {
    row.classList.add('clickable'); row.setAttribute('role', 'button'); row.tabIndex = 0; row.dataset.sessionId = entry.sessionId;
    row.setAttribute('aria-label', t('usage.openSession', { title: usageEntryName(entry, kind) }));
    const go = () => { openSession(entry.sessionId).catch(e => toast(t('usage.openSession.failed', { reason: apiErrText(e) }), 'err')); };
    row.onclick = go; row.onkeydown = ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); } };
  }
  const pct = Math.max(0, Math.min(100, Math.round(tok / max * 100)));
  const colorVar = kind === 'engine' ? (entry.engine === 'claude' ? 'var(--wf-claude)' : 'var(--wf-provider)') : 'var(--accent)';
  row.appendChild(labelWrap);
  row.appendChild(usageBarSvg(pct, colorVar));
  const valWrap = el('div', 'usage-bar-val');
  valWrap.appendChild(el('span', 'usage-bar-tok', t('usage.tokenCount', { count: fmtTokens(tok) })));
  row.appendChild(valWrap);
  return row;
}
// 手绘 SVG 水平条：底轨 rect + 填充 rect(宽 = round(pct))。preserveAspectRatio=none 横向拉伸铺满。装饰性 → aria-hidden。
function usageBarSvg(pct, colorVar) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'usage-bar-svg'); svg.setAttribute('viewBox', '0 0 100 10');
  svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS(NS, 'rect');
  track.setAttribute('class', 'usage-bar-track'); track.setAttribute('x', '0'); track.setAttribute('y', '0'); track.setAttribute('width', '100'); track.setAttribute('height', '10'); track.setAttribute('rx', '2');
  const fill = document.createElementNS(NS, 'rect');
  fill.setAttribute('class', 'usage-bar-fill'); fill.setAttribute('x', '0'); fill.setAttribute('y', '0'); fill.setAttribute('width', String(round2(pct))); fill.setAttribute('height', '10'); fill.setAttribute('rx', '2'); fill.setAttribute('fill', colorVar);
  svg.appendChild(track); svg.appendChild(fill);
  return svg;
}
// 日趋势：手绘 SVG 迷你柱状。按 tokens 归一，深浅主题用 --accent 着色。sr-only 概述 + 首末日期 caption。
function usageTrend(byDay) {
  const wrap = el('div', 'usage-group usage-trend');
  wrap.appendChild(el('div', 'usage-group-title', t('usage.dailyTrend')));
  const days = byDay.map(d => ({ date: d.date || '', tok: (Number(d.inTok) || 0) + (Number(d.outTok) || 0) }));
  const max = Math.max(1, ...days.map(d => d.tok));
  const peak = days.reduce((a, b) => (b.tok > a.tok ? b : a), days[0] || { tok: 0, date: '' });
  wrap.appendChild(el('p', 'sr-only', t('usage.dailyTrend.summary', { count: days.length, tokens: t('usage.tokenCount', { count: fmtTokens(peak.tok) }), date: peak.date })));
  const one = days.length === 1 && isNextLook();   // a single day is a number, not a block
  if (!one) wrap.appendChild(usageTrendSvg(days, max));
  if (one) { const cap = el('div', 'usage-trend-cap'); cap.append(el('span', '', peak.date), el('span', '', t('usage.tokenCount', { count: fmtTokens(peak.tok) }))); wrap.appendChild(cap); }
  else if (days.length) { const cap = el('div', 'usage-trend-cap'); cap.appendChild(el('span', '', days[0].date)); cap.appendChild(el('span', '', days[days.length - 1].date)); wrap.appendChild(cap); }
  return wrap;
}
function usageTrendSvg(days, max) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 100, H = 40, n = days.length, gap = n > 1 ? Math.min(2, 40 / n) : 0;
  const bw = n > 0 ? (W - gap * (n - 1)) / n : W;
  const peakTok = Math.max(0, ...days.map(d => d.tok));
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'usage-trend-svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  days.forEach((d, i) => {
    const h = d.tok > 0 ? Math.max(1, Math.round(d.tok / max * (H - 2))) : 0;
    const x = round2(i * (bw + gap)), y = round2(H - h);
    const r = document.createElementNS(NS, 'rect');
    r.setAttribute('class', 'usage-trend-bar' + (d.tok > 0 && d.tok === peakTok ? ' peak' : ''));
    r.setAttribute('x', String(x)); r.setAttribute('y', String(y)); r.setAttribute('width', String(round2(bw))); r.setAttribute('height', String(h)); r.setAttribute('rx', '0.6');
    const titleEl = document.createElementNS(NS, 'title'); titleEl.textContent = t('usage.dailyTrend.point', { date: d.date, tokens: t('usage.tokenCount', { count: fmtTokens(d.tok) }) }); r.appendChild(titleEl);
    svg.appendChild(r);
  });
  return svg;
}

  function isUsageLoaded() { return usageState.loaded; }

  function openUsageDashboard() {
    if (usageState.day !== today()) return reloadUsage();
    if (!isUsageLoaded()) return loadUsage();
    renderUsage(usageState.data);
  }

  function refreshLocalizedUsage() {
    if (usageState.data) renderUsage(usageState.data);
  }

  function bindUsageDashboard() {
    document.addEventListener('visibilitychange', freshenUsage);
    setInterval(freshenUsage, 60000).unref?.();   // unref：只有单测的宿主有
    const refresh = $('usageRefreshBtn');
    if (refresh) refresh.onclick = () => reloadUsage();
    document.querySelectorAll('.usage-range-btn').forEach(button => {
      button.onclick = () => setUsageRange(button.dataset.range);
    });
  }

  return Object.freeze({
    bindUsageDashboard,
    loadUsage,
    openUsageDashboard,
    refreshLocalizedUsage,
  });
}
