'use strict';

// EC-D 第58波：设置域中的运维子域（更新中心 + MCP 运维）。
//
// 两块功能共享“设置页签内的远程读写 + 状态渲染”边界，但不应继续占用 app.js
// 的全局作用域。基础能力直接依赖稳定模块；结构化 API 错误翻译与已有 MCP 导入器
// 由组合根注入，避免反向依赖 app.js。
import { $, el, toast } from './util.js';
import { state } from './state.js';
import { followPendingListing, settingsListOpen } from './boot-failure.js';
import { api, apiErrorInfo, apiErrText as fallbackApiErrText } from './net.js';
import { getLocale, hasTranslation, ownName, t, tCount } from './i18n.js';

// 还有别处的同名连接器会接着起作用：留久一点让人看完。
export function tellMcpRest(result, id) {
  for (const text of [result.warning, result.claudeKeeps && t(result.claudeKeeps === 'values' ? 'settings.mcp.claudeKeepsValues' : 'settings.mcp.claudeKeeps', { p1: id })]) if (text) toast(String(text), '', { label: t('common.gotIt'), onClick() {} });
}

async function refreshOverlayStatus() {
  try {
    const status = await api('/api/overlay/status');
    const current = $('ovCurrent');
    const hint = $('ovCurrentHint');
    const audit = $('ovAudit');
    if (status.current) {
      current.textContent = `v${status.current.version}  ·  ${new Date(status.current.appliedAt).toLocaleString(getLocale())}`;
      hint.textContent = status.backups && status.backups.length
        ? tCount('settings.update.backupsCount', status.backups.length, { p1: status.backups.length })
        : t('settings.update.noBackups');
    } else {
      current.textContent = t('settings.update.notApplied');
      hint.textContent = '';
    }
    if (audit) {
      const entries = Array.isArray(status.audit) ? status.audit : [];
      if (!entries.length) {
        audit.textContent = t('settings.update.noAudit');
      } else {
        const fragment = document.createDocumentFragment();
        for (const entry of entries.slice().reverse()) {
          const version = entry.version ? ` v${String(entry.version)}` : '';
          const error = entry.error ? `  (${String(entry.error)})` : '';
          fragment.appendChild(el('div', '', `#${entry.seq} ${String(entry.action)}${version} -> ${String(entry.result)}${error}`));
        }
        audit.replaceChildren(fragment);
      }
    }
  } catch { /* status 失败不阻断 UI */ }
}

const MCP_HEALTH_KEYS = { ok: 'settings.mcp.health.ok', degraded: 'settings.mcp.health.degraded', failed: 'settings.mcp.health.failed', disabled: 'settings.mcp.health.disabled' };
const MCP_CAT_KEYS = { auth: 'settings.mcp.cat.auth', startup: 'settings.mcp.cat.startup', network: 'settings.mcp.cat.network', timeout: 'settings.mcp.cat.timeout', security: 'settings.mcp.cat.security', tool_registration: 'settings.mcp.cat.toolRegistration', protocol: 'settings.mcp.cat.protocol', version: 'settings.mcp.cat.version', unknown: 'settings.mcp.cat.unknown' };

function mcpHealthLampClass(item) {
  if (!item || item.enabled === false) return 'mcp-lamp-disabled';
  const health = item.health;
  if (!health || !health.status) return '';
  if (health.status === 'ok') return 'mcp-lamp-ok';
  if (health.status === 'degraded') return 'mcp-lamp-degraded';
  if (health.status === 'failed') return 'mcp-lamp-failed';
  return 'mcp-lamp-disabled';
}

function mcpHealthText(item) {
  if (item && item.enabled === false) return t('settings.mcp.health.disabled');
  const health = item && item.health;
  if (!health || !health.status) return t('settings.mcp.health.unknown');
  const parts = [t(MCP_HEALTH_KEYS[health.status] || 'settings.mcp.health.unknown')];
  if (health.category) parts.push(t(MCP_CAT_KEYS[health.category] || 'settings.mcp.cat.unknown'));
  if (typeof health.toolCount === 'number') parts.push(t('settings.mcp.toolCount', { p1: health.toolCount }), ...(health.toolsLeftOut ? [t('settings.mcp.toolsLeftOut', { p1: health.toolsLeftOut })] : []));
  if (typeof health.latencyMs === 'number') parts.push(health.latencyMs + 'ms', ...(health.protocol ? ['MCP ' + health.protocol] : []));
  if (health.message) parts.push(String(health.message));
  return parts.join(' · ');
}

async function readConnectors(probe, current, show) {
  const url = '/api/mcp/connectors';
  const result = await api(url + (probe ? '?probe=1' : ''));
  if (!current()) return;
  show(result);
  void followPendingListing(state, result, () => api(url), () => current() && settingsListOpen(state, 'integrations'), show);
}

export function createSettingsOperationsDomain({
  apiErrText = fallbackApiErrText,
  importMcpFromFolder = async () => {},
  // 118a: 「重新打开引导」。组合根注入与两壳同一个 onboarding-wizard.js 实例。
  openOnboarding = () => {},
} = {}) {
  let overlayZipPath = '', approvedDigest = '', overlayRevision = 0, updating = false, mcpConnectorCache = [];

  /* ---------------- 更新中心 ---------------- */
  function renderOverlayResult(className, text, withRecovery = false) {
    const host = $('ovResult');
    if (!host) return;
    const status = el('span', className, String(text || ''));
    if (!withRecovery) {
      host.replaceChildren(status);
      return;
    }
    const recover = el('button', 'mini', t('settings.update.rollback'));
    recover.type = 'button';
    recover.onclick = overlayRollback;
    host.replaceChildren(status, document.createTextNode(' '), recover);
  }

  async function overlayPickZip() {
    if (updating) return;
    try {
      const result = await api('/api/pick-file', { method: 'POST', body: JSON.stringify({ filter: t('settings.update.zipFilter') }) });
      if (!result || result.cancelled || updating) return;
      if (!result.ok) {
        toast(apiErrText(result.error) || t('settings.update.pickFailed'), 'err');   // 走查 W1-3：error 是 {code,params,message} 信封，直接插值印 [object Object]
        return;
      }
      overlayZipPath = result.path; overlayRevision++; approvedDigest = '';
      const pathLabel = $('ovZipPath'); if (pathLabel) pathLabel.textContent = result.path;
      const applyButton = $('ovApplyBtn'); if (applyButton) applyButton.disabled = true;
      const precheckHint = $('ovPrecheckHint'); if (precheckHint) precheckHint.textContent = '';
      const preview = $('ovPreviewBox'); if (preview) preview.style.display = 'none';
    } catch (error) {
      toast(apiErrText(error), 'err');
    }
  }

  async function overlayPrecheck() {
    if (updating) return;
    if (!overlayZipPath) {
      toast(t('settings.update.pickFirst'), 'err');
      return;
    }
    const revision = ++overlayRevision; approvedDigest = '';
    const hint = $('ovPrecheckHint'); if (hint) hint.textContent = t('settings.update.prechecking');
    const previewBox = $('ovPreviewBox'); if (previewBox) previewBox.style.display = 'none';
    const applyButton = $('ovApplyBtn'); if (applyButton) applyButton.disabled = true;
    try {
      const result = await api('/api/overlay/precheck', { method: 'POST', body: JSON.stringify({ zipPath: overlayZipPath }) });
      if (revision !== overlayRevision) return;
      if (result.ok && result.zipSha256) {
        approvedDigest = result.zipSha256;
        if (hint) {
          hint.textContent = Array.isArray(result.warnings) && result.warnings.length
            ? result.warnings.join('; ')
            : t('settings.update.precheckOk', { p1: result.version });
        }
        const preview = result.preview || {};
        const setCount = (id, value) => { const target = $(id); if (target) target.textContent = value; };
        setCount('ovNew', (preview.new || []).length);
        setCount('ovOverw', (preview.overwritten || []).length);
        setCount('ovUnch', (preview.unchanged || []).length);
        setCount('ovDel', (preview.deleted || []).length);
        const compat = $('ovCompat');
        if (compat) compat.textContent = t('settings.update.compatInfo', { p1: result.hostVersion || '?', p2: result.minHostVersion || '?' });
        const errors = $('ovErrors');
        if (errors) { errors.style.display = 'none'; errors.textContent = ''; }
        const enabledApply = $('ovApplyBtn'); if (enabledApply) enabledApply.disabled = false;
      } else {
        if (hint) hint.textContent = t('settings.update.precheckFailed');
        const errors = $('ovErrors');
        if (errors) { errors.style.display = 'block'; errors.textContent = (result.errors || []).join('; '); }
      }
      if (previewBox) { $('ovSha256').textContent = result.zipSha256 || '—'; previewBox.style.display = 'block'; }
    } catch (error) {
      if (revision !== overlayRevision) return;
      if (hint) hint.textContent = t('settings.update.precheckFailed') + ': ' + apiErrText(error);
    }
  }

  async function overlayApply() {
    if (!overlayZipPath) {
      toast(t('settings.update.pickFirst'), 'err');
      return;
    }
    if (!approvedDigest || updating) return;
    updating = true;
    const force = Boolean($('ovForceChk')?.checked);
    const applyButton = $('ovApplyBtn');
    if (applyButton) { applyButton.disabled = true; applyButton.textContent = t('settings.update.applying'); }
    const resultBox = $('ovResultBox'); if (resultBox) resultBox.style.display = 'none';
    try {
      const result = await api('/api/overlay/apply', {
        method: 'POST',
        body: JSON.stringify({ zipPath: overlayZipPath, zipSha256: approvedDigest, force }),
      });
      if (resultBox) resultBox.style.display = 'block';
      if (result.ok) {
        renderOverlayResult('ok', t('settings.update.applyOk', { p1: String(result.version) }));
        toast(t('settings.update.restartNeeded'), 'ok');
        refreshOverlayStatus();
      } else if (result.idempotent) {
        renderOverlayResult('warn', t('settings.update.idempotent'));
      } else if (result.rejected) {
        renderOverlayResult('err', t('settings.update.precheckFailed') + ': ' + (result.errors || []).join('; '));
      } else {
        const error = apiErrText(result.error) || (result.verify && result.verify.mismatches && result.verify.mismatches.length
          ? result.verify.mismatches.join('; ')
          : t('settings.update.applyFailed'));
        renderOverlayResult('err', t('settings.update.applyFailed') + ': ' + String(error), Boolean(result.backup));
        toast(t('settings.update.applyFailed'), 'err');
      }
    } catch (error) {
      // Only another archive needs another check. A folder that is busy, or a computer that restricts updates, keeps the
      // archive that was checked, so pressing Apply again asks the same question again instead of doing nothing.
      if (error.status === 409 && apiErrorInfo(error).code === 'overlay.zip_changed') approvedDigest = '';
      renderOverlayResult('err', apiErrText(error));
      if (resultBox) resultBox.style.display = 'block';
    } finally {
      updating = false;
      if (applyButton) { applyButton.disabled = !approvedDigest; applyButton.textContent = t('settings.update.apply'); }
    }
  }

  async function overlayRollback() {
    if (updating) return;
    updating = true;
    const hint = $('ovRollbackHint'); if (hint) hint.textContent = t('settings.update.rollingBack');
    try {
      const result = await api('/api/overlay/rollback', { method: 'POST', body: '{}' });
      if (result.ok) {
        if (hint) hint.textContent = t('settings.update.rolledBack', { p1: result.restored });
        toast(t('settings.update.rolledBackShort'), 'ok');
        refreshOverlayStatus();
      } else {
        const reason = apiErrText(result.error) || t('settings.update.rollbackFailed');
        if (hint) hint.textContent = reason;
        toast(reason, 'err');
      }
    } catch (error) {
      if (hint) hint.textContent = apiErrText(error);
    } finally { updating = false; }
  }

  /* ---------------- MCP 运维页签 ---------------- */
  const MCP_SOURCE_KEYS = { desktop: 'settings.mcp.source.desktop', config: 'settings.mcp.source.config', 'drop-in': 'settings.mcp.source.dropIn', toolbox: 'settings.mcp.source.toolbox', bundled: 'settings.mcp.source.bundled' };

  // 探测（?probe=1，慢）与普通刷新可以同时在飞：修前谁后到谁画，旧的那一发会把新列表和计数盖回去。
  // 每发取序号，只认最新那一发；按钮也只由最新那一发解锁。
  let mcpOpsSeq = 0;
  async function refreshMcpOps(probe) {
    const seq = ++mcpOpsSeq;
    const hint = $('mcpListHint');
    if (hint) hint.textContent = t(probe ? 'settings.mcp.probing' : 'settings.mcp.loading');
    const button = $('mcpRefreshBtn'); if (button) button.disabled = true;
    try {
      const consumers = $('mcpConsumersPanel');
      if (consumers) await (await import('./mcp-consumers.js')).mountMcpConsumers(consumers);
      await readConnectors(probe, () => seq === mcpOpsSeq, result => {
        mcpConnectorCache = Array.isArray(result.connectors) ? result.connectors : [];
        renderMcpCompat(result.compat);
        renderMcpConnList();
        if (hint) hint.textContent = result.desktopMcp?.probing ? t('mcp.probing') : tCount('settings.mcp.count', mcpConnectorCache.length, { p1: mcpConnectorCache.length });
      });
    } catch (error) {
      if (seq !== mcpOpsSeq) return;
      if (hint) hint.textContent = apiErrText(error);
    } finally {
      if (button && seq === mcpOpsSeq) button.disabled = false;
    }
  }

  function renderMcpCompat(compat) {
    const box = $('mcpCompatBox'); if (!box) return;
    box.textContent = '';
    // compat 以 stdio|http|sse 为键;能力/局限的文案服务端写的是中文(MCP_COMPAT_MATRIX),英文界面不能照搬 ——
    // 按键查本地化条目 settings.mcp.compat.<k>.capabilities / .limitations,查不到(新增的 transport)才回落服务端给的数组。
    const entries = compat && typeof compat === 'object' ? Object.entries(compat) : [];
    for (const [transportKey, capability] of entries) {
      const capKey = `settings.mcp.compat.${transportKey}.capabilities`;
      const limKey = `settings.mcp.compat.${transportKey}.limitations`;
      const capText = hasTranslation(capKey) ? t(capKey) : (Array.isArray(capability.capabilities) ? capability.capabilities.join(', ') : '');
      const limText = hasTranslation(limKey) ? t(limKey) : (Array.isArray(capability.limitations) ? capability.limitations.join('; ') : '');
      const item = el('div', 'mcp-compat-item');
      const head = el('div'); head.append(el('code', '', String(capability.transport || '')));
      item.append(
        head,
        el('div', 'mcp-compat-line', t('settings.mcp.capabilities') + ': ' + capText),
        el('div', 'mcp-compat-line', t('settings.mcp.limitations') + ': ' + limText),
      );
      box.append(item);
    }
  }

  function renderMcpConnList() {
    const list = $('mcpConnList'); if (!list) return;
    list.textContent = '';
    if (!mcpConnectorCache.length) {
      list.append(el('p', 'muted', t('settings.mcp.empty')));
      return;
    }
    for (const item of mcpConnectorCache) list.append(mcpConnItemEl(item));
  }

  function mcpConnItemEl(item) {
    const root = el('div', 'mcp-conn-item'), main = el('div', 'mcp-conn-main'), title = el('div', 'mcp-conn-title');
    const badgeClass = item.source === 'desktop' ? 'mcp-badge-desktop' : item.source === 'drop-in' ? 'mcp-badge-dropin' : 'mcp-badge-config';
    title.append(
      el('span', ('mcp-lamp ' + mcpHealthLampClass(item)).trim()),
      // 内置桌面控制的 label 是服务端中文:按 id 走本地化键。
      el('strong', '', item.id === 'ai-computer-control' ? t('settings.mcp.desktopControl.label') : (ownName({ name: item.label, nameEn: item.labelEn }) || String(item.id || ''))),
      el('span', 'mcp-badge ' + badgeClass, t(MCP_SOURCE_KEYS[item.source] || 'settings.mcp.source.config')),
      el('code', 'mcp-transport', String(item.transport || 'stdio')),
      el('span', 'muted', item.enabled === false ? t('settings.mcp.status.disabled') : t('settings.mcp.status.enabled')),
    );
    const sub = el('div', 'mcp-conn-sub'); sub.append(el('code', '', String(item.commandOrUrl || '')));
    const healthData = item.health;
    const healthClass = item.enabled === false || !healthData || !healthData.status
      ? ''
      : healthData.status === 'ok'
        ? 'mcp-health-ok'
        : healthData.status === 'degraded'
          ? 'mcp-health-degraded'
          : healthData.status === 'failed' ? 'mcp-health-failed' : '';
    const health = el('div', 'mcp-conn-health'); health.append(el('span', healthClass, mcpHealthText(item)));
    main.append(title, sub, health);
    if (item.source === 'config') main.append(oneAtATimeEl(item));

    const actions = el('div', 'mcp-conn-actions');
    const retest = el('button', 'mini', t('settings.mcp.action.retest')); retest.type = 'button';
    retest.disabled = item.enabled === false;
    if (item.enabled === false) retest.title = t('settings.mcp.retestDisabledHint');
    else retest.onclick = () => mcpRetest(item.id);
    actions.append(retest);

    const toggle = el('button', 'mini', item.enabled === false ? t('settings.mcp.action.enable') : t('settings.mcp.action.disable')); toggle.type = 'button'; const remove = el('button', 'mini', t('settings.mcp.action.remove')); remove.type = 'button';
    if (item.source !== 'config') {
      const reason = item.source === 'desktop' ? t('settings.mcp.guardDesktop') : t('settings.mcp.guardDropIn');
      toggle.disabled = true; remove.disabled = true; toggle.title = reason; remove.title = reason;
    } else {
      toggle.onclick = () => mcpToggle(item.id, item.enabled !== false);
      remove.onclick = () => mcpRemove(item.id);
    }
    actions.append(toggle, remove);
    root.append(main, actions);
    return root;
  }

  // 几个代理同时干活时,这个连接器背后的程序是不是一次只能给一个用。自动会认出常见的编辑器。
  function oneAtATimeEl(item) {
    const row = el('label', 'mcp-conn-turns muted', t('settings.mcp.turns.label'));
    row.title = t('settings.mcp.turns.hint');
    const select = document.createElement('select');
    for (const [value, key] of [['', item.oneAtATimeAuto ? 'settings.mcp.turns.autoYes' : 'settings.mcp.turns.autoNo'], ['true', 'settings.mcp.turns.yes'], ['false', 'settings.mcp.turns.no']]) {
      const option = el('option', '', t(key)); option.value = value; select.append(option);
    }
    select.value = item.oneAtATime == null ? '' : String(item.oneAtATime);
    select.onchange = async () => {
      try {
        await api('/api/mcp/connectors/toggle', { method: 'POST', body: JSON.stringify({ id: item.id, oneAtATime: select.value === '' ? null : select.value === 'true' }) });
        toast(t('settings.mcp.turns.saved', { p1: item.id }), 'ok');
      } catch (error) { toast(apiErrText(error), 'err'); }
      await refreshMcpOps(false);
    };
    row.append(select);
    return row;
  }

  async function mcpRetest(id) {
    try {
      const result = await api('/api/mcp/connectors/health', {
        method: 'POST',
        body: JSON.stringify({ id }),
      });
      const health = result && result.health;
      const item = mcpConnectorCache.find(connector => connector.id === id);
      if (item && health) item.health = health;
      renderMcpConnList();
      if (health && health.status === 'ok') toast(t('settings.mcp.retestOk', { p1: id, p2: health.toolCount || 0 }), 'ok');
      else if (health) toast(mcpHealthText({ health, enabled: true }), 'err');
    } catch (error) {
      toast(apiErrText(error), 'err');
    }
  }

  async function mcpToggle(id, currentlyEnabled) {
    try {
      const result = await api('/api/mcp/connectors/toggle', {
        method: 'POST',
        body: JSON.stringify({ id, enabled: !currentlyEnabled }),
      });
      if (result && result.ok) {
        toast(t(!currentlyEnabled ? 'settings.mcp.enabledOk' : 'settings.mcp.disabledOk', { p1: id }), 'ok');
        tellMcpRest(result, id);
      }
    } catch (error) {
      toast(apiErrText(error), 'err');
    }
    await refreshMcpOps(false);
  }

  async function mcpRemove(id) {
    if (!confirm(t('settings.mcp.removeConfirm', { p1: id }))) return;
    try {
      const result = await api('/api/mcp/connectors', {
        method: 'POST',
        headers: { 'x-http-method': 'DELETE' },
        body: JSON.stringify({ id }),
      });
      if (result && result.ok) {
        toast(t('settings.mcp.removedOk', { p1: id }), 'ok');
        tellMcpRest(result, id);
      }
    } catch (error) {
      toast(apiErrText(error), 'err');
    }
    await refreshMcpOps(false);
  }

  function bindSettingsOperations() {
    const refreshMcp = $('mcpRefreshBtn'); if (refreshMcp) refreshMcp.onclick = () => refreshMcpOps(true);
    const importMcp = $('mcpImportBtn');
    if (importMcp) importMcp.onclick = async () => { await importMcpFromFolder(importMcp); refreshMcpOps(false); };
    const pickOverlay = $('ovPickBtn'); if (pickOverlay) pickOverlay.onclick = overlayPickZip;
    const precheckOverlay = $('ovPrecheckBtn'); if (precheckOverlay) precheckOverlay.onclick = overlayPrecheck;
    const applyOverlay = $('ovApplyBtn'); if (applyOverlay) applyOverlay.onclick = overlayApply;
    const rollbackOverlay = $('ovRollbackBtn'); if (rollbackOverlay) rollbackOverlay.onclick = overlayRollback;
    const refreshOverlay = $('ovRefreshBtn'); if (refreshOverlay) refreshOverlay.onclick = refreshOverlayStatus;
    // 118a: 设置 → 基础 里的「重新打开引导」。向导可跳过，也必须可重开。
    const reopenOnboarding = $('reopenOnboardingBtn'); if (reopenOnboarding) reopenOnboarding.onclick = () => openOnboarding();
  }

  return Object.freeze({
    bindSettingsOperations,
    refreshMcpOps,
    refreshOverlayStatus,
  });
}
