'use strict';

// EC-D 第59波：运维可观测域（审计、存储与性能指标）。
//
// 三个面板都遵循「打开时懒加载、手动刷新、缓存重绘、无轮询」的生命周期，
// 由同一模块持有加载状态，避免组合根直接读写各面板的内部状态。
import { $, bindKeyboardClick, el, fmtBytes, toast } from './util.js';
import { api, apiErrText as fallbackApiErrText, openPlace } from './net.js';
import { getLocale, hasTranslation, t, tCount } from './i18n.js';
import { actRow, addDays, recordKey, recordRows } from './activity-record.js';
import { claudeCodeHidden } from './claude-code-use.js';

const STORAGE_STORE_KEYS = [
  'components',   // work of the components that come with the workbench, beside the data folder
  'logs',
  'sessions',
  'checkpoints',
  'agentRuns',
  'webcache',
  'uploads',
  'usage',
  'memory',
  'playbooks',
  'skills',
  'generated',
  'agentWorkflows',
  'agentWorktrees',
];

const STORAGE_POLICY_BOXES = {
  logsKeepDays: 'storagePolicyLogsDays',
  agentRunEventsCompressDays: 'storagePolicyCompressDays',
  webcacheMaxEntries: 'storagePolicyWebcacheMax',
  engineTranscriptDays: 'storagePolicyTranscriptDays',
};

export function formatObservabilityTime(timestamp) {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return String(timestamp);
  return date.toLocaleString(getLocale());
}

// 审计行的一句话摘要。服务端(06-provider-engine.js 的 auditSummaryFor)写的是中文,英文界面不能照单全收:
// 工作台来源的行,type 就是日志的 kind、detail 是同一条记录(已脱敏),有 audit.kind.<type> 就在前端按同一套取词重拼;
// 桌面来源的结构化成功/失败按当前语言重拼;自带摘要与未知 kind 回落服务端 summary。
export function auditSummaryText(entry) {
  const type = String((entry && entry.type) || '');
  const key = 'audit.kind.' + type;
  const fallback = String((entry && entry.summary) || '');
  if (!entry) return fallback;
  const detail = entry.detail && typeof entry.detail === 'object' ? entry.detail : {};
  if (entry.source === 'desktop') {
    if (!detail.summary && type && typeof detail.ok === 'boolean') {
      return detail.ok ? type : t('audit.summaryWithBits', { base: type, bits: t('audit.bit.failed') });
    }
    return fallback;
  }
  if (!type || !hasTranslation(key)) return fallback;
  const bits = [];
  if (type === 'turn_start') {
    if (detail.engine) bits.push(detail.engine === 'openai' ? t('audit.bit.provider') : String(detail.engine));
    if (detail.model) bits.push(String(detail.model));
  } else if (type === 'turn_end') {
    bits.push(detail.ok ? t('audit.bit.ok') : t('audit.bit.notOk'));
    if (detail.aborted) bits.push(t('audit.bit.aborted'));
  } else if (type === 'server_start') {
    if (detail.version) bits.push('v' + detail.version);
  } else if (type === 'mcp_bridge_start_failed') {
    if (detail.serverId) bits.push(String(detail.serverId));
  } else if (type === 'autonomy_grant_issued') {
    if (detail.tool) bits.push(String(detail.tool));
    if (detail.tier) bits.push(String(detail.tier));
  } else if (type === 'autonomy_grant_consume') {
    if (detail.tool) bits.push(String(detail.tool));
    if (detail.remaining != null) bits.push(tCount('audit.bit.remaining', Number(detail.remaining)));
  } else if (type === 'autonomy_grant_revoked') {
    if (detail.count != null) bits.push(tCount('audit.bit.grants', Number(detail.count)));
    else if (detail.tool) bits.push(String(detail.tool));
  } else if (type === 'sealed_files_skipped') {
    if (detail.place) bits.push(String(detail.place));
    if (detail.count != null) bits.push(tCount('audit.bit.files', Number(detail.count)));
  }
  const base = t(key);
  return bits.length ? t('audit.summaryWithBits', { base, bits: bits.join(' · ') }) : base;
}

// One line of the record; a click opens and closes what lies behind it.
function auditRow(entry) {
  if (entry.note) return el('div', entry.note, entry.text);
  const row = el('div', 'audit-row');
  const head = el('div', 'audit-head');
  head.appendChild(el('span', 'audit-time', formatObservabilityTime(entry.ts)));
  const badge = el('span', 'audit-badge ' + (entry.source === 'desktop' ? 'src-desktop' : 'src-workbench'));
  badge.appendChild(el('span', 'audit-dot'));
  badge.appendChild(el('span', null, entry.source === 'desktop'
    ? t('audit.source.desktop')
    : t('audit.source.workbench')));
  head.appendChild(badge);
  head.appendChild(el('span', 'audit-type', String(entry.type || '')));
  head.appendChild(el('span', 'audit-summary', auditSummaryText(entry)));
  const caret = el('span', 'audit-caret', '▸');
  caret.setAttribute('aria-hidden', 'true');
  head.appendChild(caret);
  // a11y:整行是展开/收起详情的按钮(里面都是纯文字 span,不嵌套可操作元素),补键盘 Enter/空格。
  head.setAttribute('role', 'button');
  head.tabIndex = 0;
  head.setAttribute('aria-expanded', 'false');
  bindKeyboardClick(head);
  row.appendChild(head);
  let detail = null;
  head.onclick = () => {
    if (row.classList.contains('open')) {
      row.classList.remove('open');
      head.setAttribute('aria-expanded', 'false');
      if (detail) {
        detail.remove();
        detail = null;
      }
      return;
    }
    row.classList.add('open');
    head.setAttribute('aria-expanded', 'true');
    detail = el('pre', 'audit-detail');
    try {
      detail.textContent = JSON.stringify(entry.detail, null, 2);
    } catch {
      detail.textContent = String(entry.detail);
    }
    row.appendChild(detail);
  };
  return row;
}
const auditKey = entry => JSON.stringify([getLocale(), entry]);

// Brings a list up to date without taking away what stays: a row that is open, has the focus or is being read is the same one
// afterwards. New rows come in between, those that are gone go.
function fillInPlace(list, items, keyOf, make) {
  const keys = items.map(keyOf), wanted = new Set(keys), standing = new Map();
  for (const node of [...list.childNodes]) {
    if (wanted.has(node.rowKey) && !standing.has(node.rowKey)) standing.set(node.rowKey, node);
    else node.remove();
  }
  let at = list.firstChild;
  items.forEach((item, index) => {
    const node = standing.get(keys[index]) || make(item);
    standing.delete(keys[index]);   // the same line twice: the second one is a row of its own
    node.rowKey = keys[index];
    if (node === at) at = at.nextSibling; else list.insertBefore(node, at);
  });
}

function storagePolicyForm() {
  // What the four boxes hold: a number that was typed and is not saved yet is 'typed', an empty box says nothing.
  let shownPolicy = {};
  function policyBoxes() {
    return Object.entries(STORAGE_POLICY_BOXES).flatMap(([key, id]) => {
      const box = $(id), value = box ? String(box.value).trim() : '';
      return box ? [{ key, box, value, typed: value !== '' && value !== String(shownPolicy[key] ?? '') }] : [];
    });
  }
  function applyStoragePolicyToForm(policy, { keepTyped = false } = {}) {
    if (!policy) return;
    const next = { ...policy };
    for (const { key, box, typed } of policyBoxes()) {
      if (keepTyped && typed) next[key] = shownPolicy[key];
      else box.value = policy[key];
    }
    shownPolicy = next; if (!keepTyped) $('storagePolicySaveBtn')?.parentElement.dispatchEvent(new Event('settings:clean', { bubbles: true }));
  }
  const expectedPolicy = edits => Object.fromEntries(edits.map(row => [row.key, shownPolicy[row.key]]));
  return { policyBoxes, applyStoragePolicyToForm, expectedPolicy };
}

export function createOperationsObservabilityDomain({
  apiErrText = fallbackApiErrText, openSession = () => {}, humanizeToolName = name => name,
} = {}) {
  const auditState = { entries: [], threads: {}, older: '', keepDays: 0, sources: null, loaded: false, loading: false };
  const storageState = { loaded: false, loading: false, data: null };
  const metricsState = { loaded: false, loading: false, data: null };

  // What to show: 'record' (what was done, for a person), 'workbench' (every technical entry of the log) or 'desktop'.
  const chosenSource = () => $('auditSourceFilter')?.value || 'record';

  async function loadAudit(before = '') {
    if (auditState.loading) return;
    auditState.loading = true;
    const source = chosenSource(), list = $('auditList');
    if (list && !auditState.loaded) {
      list.textContent = '';
      list.appendChild(el('div', 'audit-empty', t('audit.loading')));
    }
    try {
      const result = await api(source === 'record' ? '/api/audit?view=record' + (before ? '&before=' + before : '') : '/api/audit?limit=200&source=' + source);
      if (before && !result.entries?.length) toast(t('acts.emptyDays'));
      Object.assign(auditState, source === 'record' ? addDays(auditState, result, before) : { entries: Array.isArray(result.entries) ? result.entries : [] });
      Object.assign(auditState, { sources: result.sources || null, loaded: true, old: false });
    } catch (error) {
      if (before) toast(t('audit.loadFailed', { reason: apiErrText(error) }), 'err');
      if (auditState.loaded && chosenSource() === source) { auditState.loading = false; auditState.old = !before; return; }   // read again behind a list that stands: it stays, until the page is opened again
      Object.assign(auditState, { entries: [], sources: null });
      if (list) {
        list.textContent = '';
        list.appendChild(el('div', 'audit-empty', t('audit.loadFailed', { reason: apiErrText(error) })));
      }
      auditState.loading = false;
      return void (chosenSource() !== source && loadAudit());
    }
    auditState.loading = false;
    if (chosenSource() !== source) { auditState.loaded = false; loadAudit(); return; }   // chosen while this one was on the way
    renderAuditList();
  }

  function renderAuditList() {
    const list = $('auditList'), plain = chosenSource() === 'record';
    if (!list) return;
    for (const [id, shown] of [['auditIntro', plain], ['auditTypeFilter', !plain], ['auditOlderBtn', plain && auditState.older]]) if ($(id)) $(id).hidden = !shown;
    if (plain) {
      if ($('auditIntroText')) $('auditIntroText').textContent = t('acts.intro', { days: auditState.keepDays });
      const { threads } = auditState, known = { threads, openThread: openSession, toolName: humanizeToolName, when: formatObservabilityTime };
      return fillInPlace(list, recordRows(auditState), recordKey(threads), entry => (entry.note ? auditRow(entry) : actRow(entry, known)));
    }
    const notes = auditState.sources && auditState.sources.desktop === 'unavailable' ? [{ note: 'audit-note', text: t('audit.desktopUnavailable') }] : [];
    const typeFilter = ($('auditTypeFilter')?.value || '').trim().toLowerCase();
    const rows = auditState.entries.filter(entry => !typeFilter || String(entry.type || '').toLowerCase().includes(typeFilter));
    if (!rows.length) notes.push({ note: 'audit-empty', text: t('audit.empty') });
    fillInPlace(list, [...notes, ...rows], auditKey, auditRow);
  }

  const { policyBoxes, applyStoragePolicyToForm, expectedPolicy } = storagePolicyForm();

  async function loadStorage() {
    if (storageState.loading) return;
    storageState.loading = true;
    const host = $('storageSummary');
    if (host && !storageState.loaded) {
      host.textContent = '';
      host.appendChild(el('div', 'audit-empty', t('storage.loading')));
    }
    try {
      const result = await api('/api/storage/summary');
      storageState.data = result;
      storageState.loaded = true;
      applyStoragePolicyToForm(result && result.policy, { keepTyped: true });
    } catch (error) {
      storageState.data = null;
      storageState.loaded = true;
      if (host) {
        host.textContent = '';
        host.appendChild(el('div', 'audit-empty', t('storage.loadFailed', { err: apiErrText(error) })));
      }
      storageState.loading = false;
      return;
    }
    storageState.loading = false;
    renderStorage(storageState.data);
  }

  function renderStorage(data) {
    const host = $('storageSummary');
    if (!host) return;
    host.textContent = '';
    if (!data || data.ok === false) {
      host.appendChild(el('div', 'audit-empty', t('storage.unavailable')));
      return;
    }
    const total = el('div', 'storage-total');
    total.appendChild(el('span', 'storage-total-label', t('storage.totalLabel')));
    total.appendChild(el('span', 'storage-total-value', fmtBytes(data.totalBytes)));
    host.appendChild(total);
    const table = el('div', 'storage-table');
    const stores = data.stores || {};
    for (const key of STORAGE_STORE_KEYS) {
      const store = stores[key];
      if (!store) continue;
      const row = el('div', 'storage-row');
      row.appendChild(el('span', 'storage-name', t('storage.store.' + key)));
      row.appendChild(el('span', 'storage-bytes', fmtBytes(store.bytes) + (store.truncated ? '+' : '')));
      row.appendChild(el('span', 'storage-files muted', tCount('storage.fileCount', Number(store.files) || 0)));
      if (key === 'components' && Number(store.files) > 0) {
        const open = el('button', 'mini', t('settings.toolbox.openFolder')); open.type = 'button';
        open.onclick = () => openPlace('components').catch(error => toast(t('file.open.failed', { reason: apiErrText(error) }), 'err'));
        row.appendChild(open);
      }
      table.appendChild(row);
    }
    host.appendChild(table);
    if (data.engineTranscripts && (Number(data.engineTranscripts.files) || !claudeCodeHidden())) {   // who never used it has none
      const transcripts = data.engineTranscripts;
      host.appendChild(el('div', 'storage-note muted', tCount('storage.transcriptNote', Number(transcripts.files) || 0, {
        bytes: fmtBytes(transcripts.bytes),
      })));
    }
    if (data.sweep && data.sweep.lastAt) {
      const last = data.sweep.lastResult || {};
      host.appendChild(el('div', 'storage-note muted', tCount('storage.lastSweepNote', Number(last.actions) || 0, {
        when: formatObservabilityTime(data.sweep.lastAt),
        bytes: fmtBytes(last.freedBytes || 0),
      })));
    }
  }

  async function saveStoragePolicy() {
    // An empty box is left out: the server keeps the saved value then. As a number it would be 0: "never clean", for the logs the shortest time.
    const edits = policyBoxes().filter(row => row.typed);
    const body = Object.fromEntries(edits.map(row => [row.key, Number(row.value)]));
    body.expectedPolicy = expectedPolicy(edits);
    try {
      const result = await api('/api/storage/policy', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      applyStoragePolicyToForm(result && result.policy);
      toast(t('toast.policySaved'), 'ok');
      return true;
    } catch (error) {
      toast(t('toast.policySaveFail', { err: apiErrText(error) }), 'err');
      return false;
    }
  }

  async function cleanStorage() {
    const button = $('storageCleanBtn');
    if (button) button.disabled = true;
    // The server cleans by the saved days. What was just typed is meant, so it is saved first; without that nothing is cleaned.
    if (policyBoxes().some(row => row.typed) && !await saveStoragePolicy()) {
      if (button) button.disabled = false;
      return;
    }
    try {
      const result = await api('/api/storage/clean', {
        method: 'POST',
        body: JSON.stringify({ target: 'all' }),
      });
      const actions = Array.isArray(result && result.actions) ? result.actions.length : 0;
      toast(actions
        ? tCount('storage.cleanDone', actions, { bytes: fmtBytes(result.freedBytes) })
        : t('storage.cleanNothing'), 'ok');
    } catch (error) {
      toast(t('toast.cleanFail', { err: apiErrText(error) }), 'err');
    }
    if (button) button.disabled = false;
    storageState.loaded = false;
    loadStorage();
  }

  async function loadMetrics() {
    if (metricsState.loading) return;
    metricsState.loading = true;
    const host = $('metricsPanel');
    if (host && !metricsState.loaded) {
      host.textContent = '';
      host.appendChild(el('div', 'audit-empty', t('metrics.loading')));
    }
    try {
      metricsState.data = await api('/api/metrics');
      metricsState.loaded = true;
    } catch (error) {
      metricsState.data = null;
      metricsState.loaded = true;
      if (host) {
        host.textContent = '';
        host.appendChild(el('div', 'audit-empty', t('metrics.loadFailed', { err: apiErrText(error) })));
      }
      metricsState.loading = false;
      return;
    }
    metricsState.loading = false;
    renderMetrics(metricsState.data);
  }

  function renderMetrics(data) {
    const host = $('metricsPanel');
    if (!host) return;
    host.textContent = '';
    if (!data || data.ok === false) {
      host.appendChild(el('div', 'audit-empty', t('metrics.unavailable')));
      return;
    }
    const memory = data.memory || {};
    const memoryRow = el('div', 'storage-row');
    memoryRow.appendChild(el('span', 'storage-name', t('metrics.processLabel')));
    memoryRow.appendChild(el('span', 'storage-bytes', fmtBytes(memory.rssOs || memory.rss || 0)));
    const uptime = Number(data.uptimeSec) || 0;
    const uptimeText = uptime >= 3600
      ? Math.floor(uptime / 3600) + t('metrics.hours') + Math.floor((uptime % 3600) / 60) + t('metrics.mins')
      : uptime >= 60
        ? Math.floor(uptime / 60) + t('metrics.minsWithSpace') + (uptime % 60) + t('metrics.secs')
        : uptime + t('metrics.secs');
    memoryRow.appendChild(el('span', 'storage-files muted', t('metrics.uptimeLabel', { dur: uptimeText })));
    host.appendChild(memoryRow);

    for (const child of (Array.isArray(data.children) ? data.children : [])) {
      const row = el('div', 'storage-row');
      row.appendChild(el('span', 'storage-name', child.kind === 'engine-turn'
        ? t('metrics.childEngineTurn')
        : t('metrics.childMcpBridge')));
      row.appendChild(el('span', 'storage-bytes', child.rss ? fmtBytes(child.rss) : '—'));
      row.appendChild(el('span', 'storage-files muted', 'pid ' + child.pid + (child.ref ? ' · ' + child.ref : '')));
      host.appendChild(row);
    }

    const requests = data.requests || { total: 0, buckets: [0, 0, 0, 0, 0, 0], slowest: [] };
    host.appendChild(el('div', 'storage-note muted', t('metrics.reqDistLabel', { n: requests.total })));
    const edges = ['<10ms', '<50ms', '<200ms', '<1s', '<5s', '≥5s'];
    const buckets = Array.isArray(requests.buckets) ? requests.buckets : [];
    const maxBucket = Math.max(1, ...buckets);
    const bars = el('div', 'metrics-bars');
    buckets.forEach((count, index) => {
      const row = el('div', 'metrics-bar-row');
      row.appendChild(el('span', 'metrics-bar-label', edges[index] || ''));
      const track = el('span', 'metrics-bar-track');
      const fill = el('span', 'metrics-bar-fill');
      fill.style.width = Math.round((count / maxBucket) * 100) + '%';
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el('span', 'metrics-bar-count muted', String(count)));
      bars.appendChild(row);
    });
    host.appendChild(bars);

    if (requests.slowest && requests.slowest.length) {
      host.appendChild(el('div', 'storage-note muted', t('metrics.slowestLabel')));
      const table = el('div', 'storage-table');
      for (const request of requests.slowest) {
        const row = el('div', 'storage-row');
        row.appendChild(el('span', 'storage-name', request.m + ' ' + request.p));
        row.appendChild(el('span', 'storage-bytes', request.ms + ' ms'));
        table.appendChild(row);
      }
      host.appendChild(table);
    }

    const trend = Array.isArray(data.storageTrend) ? data.storageTrend : [];
    if (trend.length) {
      host.appendChild(el('div', 'storage-note muted', t('metrics.storageTrendLabel')));
      const table = el('div', 'storage-table');
      for (const point of trend.slice(-12).reverse()) {
        const row = el('div', 'storage-row');
        row.appendChild(el('span', 'storage-name', formatObservabilityTime(point.ts)));
        row.appendChild(el('span', 'storage-bytes', fmtBytes(point.totalBytes)));
        row.appendChild(el('span', 'storage-files muted', point.engineBytes
          ? t('metrics.engineTranscriptPrefix', { bytes: fmtBytes(point.engineBytes) })
          : ''));
        table.appendChild(row);
      }
      host.appendChild(table);
    }
  }

  function openAuditTab(force) {
    // force=每轮对话结束自动刷新:重拉,屏上的留到新的来(滚到哪、展开着哪条都不动);否则保持「打开时懒加载/缓存重绘」。
    if (force || !auditState.loaded || auditState.old) loadAudit();
    else renderAuditList();
  }

  function openStorageTab() {
    if (!storageState.loaded) loadStorage();
    else renderStorage(storageState.data);
    if (!metricsState.loaded) loadMetrics();
    else renderMetrics(metricsState.data);
  }

  function bindOperationsObservability() {
    const auditRefresh = $('auditRefreshBtn');
    if (auditRefresh) auditRefresh.onclick = () => {
      auditState.loaded = false;
      loadAudit();
    };
    const storageRefresh = $('storageRefreshBtn');
    if (storageRefresh) storageRefresh.onclick = () => {
      storageState.loaded = false;
      loadStorage();
    };
    const metricsRefresh = $('metricsRefreshBtn');
    if (metricsRefresh) metricsRefresh.onclick = () => {
      metricsState.loaded = false;
      loadMetrics();
    };
    const clean = $('storageCleanBtn');
    if (clean) clean.onclick = cleanStorage;
    const savePolicy = $('storagePolicySaveBtn');
    if (savePolicy) savePolicy.onclick = saveStoragePolicy;
    const sourceFilter = $('auditSourceFilter');
    if (sourceFilter) sourceFilter.onchange = () => {
      auditState.loaded = false;
      loadAudit();
    };
    const typeFilter = $('auditTypeFilter'), older = $('auditOlderBtn');
    if (typeFilter) typeFilter.oninput = renderAuditList;
    if (older) older.onclick = () => (auditState.loading ? setTimeout(older.onclick, 200) : loadAudit(auditState.older));   // a refresh may be on its way
  }

  function refreshLocalizedObservability() {
    if (auditState.loaded) renderAuditList();
    if (storageState.data) renderStorage(storageState.data);
    if (metricsState.data) renderMetrics(metricsState.data);
  }

  return Object.freeze({
    bindOperationsObservability,
    openAuditTab,
    openStorageTab,
    refreshLocalizedObservability,
  });
}
