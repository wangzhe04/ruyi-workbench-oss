'use strict';

// 「这条线程里，这个操作不再问我」：页面记着，只活到刷新。3.3 起它有头有尾：
//   · 人把权限改严、按了停止，它就到此为止 —— 在每一扇窗口里。服务端给每条请求带一枚记号（02d threadConsentMark），
//     记下同意时的那一枚；后来的请求带着更新的记号，就照问。推送（thread.consent_ended）只管让页面上那一句当场收起，断线也不会多放行一条。
//   · 开着的时候，对话框上方写着哪几样不再问，旁边一枚按钮收回来。
import { el } from './util.js';
import { t } from './i18n.js';
import { consentLasts, permissionTier } from './permission-summary.js';

const TIER_ORDER = ['read', 'edit', 'exec'];
const tierLevel = payload => TIER_ORDER.indexOf(permissionTier(payload.tier));
const allowKey = payload => String(payload.toolName || 'unknown');
// 记号 = 「服务端这一次启动:第几次收回」。同一次启动里数大的新；换了一次启动，后看到的新。
const newer = (a, b) => {
  const [runA, seqA] = String(a || '').split(':'), [runB, seqB] = String(b || '').split(':');
  return runA === runB ? Number(seqA) > Number(seqB) : Boolean(a);
};

// sessionId → { mark, tools: Map<toolName, 当时那一档> }。同名的请求换成更高的一档，照问。哪些请求能算数只有一处判据
// （permission-summary.js consentLasts）：给不给那两个勾、一并放行排着的、替他答下一条，都问它。
export function createThreadConsent({ onChange = () => {} } = {}) {
  const given = new Map(), latest = new Map(), pendingGrants = new Map();
  const mark = (sid, payload) => {
    const own = String(payload?.consentMark || '');
    if (own && newer(own, latest.get(sid))) { latest.set(sid, own); return own; }
    return latest.get(sid) || own;
  };
  function current(sid) {
    const row = given.get(sid);
    if (row && row.mark !== (latest.get(sid) || row.mark)) { given.delete(sid); onChange(sid); return null; }
    return row || null;
  }
  function covers(sid, payload) {
    mark(sid, payload);
    return consentLasts(payload) && tierLevel(payload) <= (current(sid)?.tools.get(allowKey(payload)) ?? -1);
  }
  function add(sid, payload) {
    if (!consentLasts(payload)) return;
    const now = mark(sid, payload), row = current(sid) || { mark: now, tools: new Map() }, key = allowKey(payload);
    row.tools.set(key, Math.max(row.tools.get(key) ?? -1, tierLevel(payload)));
    given.set(sid, row); onChange(sid);
  }
  // Capture the mark at the press. A withdrawal while the response is in flight wins.
  function pending(sid, payload) {
    const at = mark(sid, payload);
    if (!pendingGrants.has(sid)) pendingGrants.set(sid, {});
    const grant = pendingGrants.get(sid);
    return () => pendingGrants.get(sid) === grant && (latest.get(sid) || '') === at;
  }
  // 收回一条线程的；sid 为空 = 全部（全局默认改严了）。next：服务端此刻的记号。
  function end(sid, next = '') {
    for (const id of sid ? [sid] : new Set([...given.keys(), ...latest.keys(), ...pendingGrants.keys()])) {
      pendingGrants.delete(id);
      if (next && newer(next, latest.get(id))) latest.set(id, next);
      if (given.delete(id)) onChange(id);
    }
  }
  return { covers, add, end, pending, tools: sid => [...(current(sid)?.tools.keys() || [])] };
}

// 同意本身，加上对话框上方那一句：两个视角各一处，threads() 说它们此刻显示的是哪条线程。
const HOSTS = ['threadConsent', 'stewardDrawerConsent'];
export function createConsentWithLines({ threads, toolName }) {
  const consent = createThreadConsent({ onChange: () => paint() });
  function paint() {
    for (const [i, id] of HOSTS.entries()) {
      const host = globalThis.document?.getElementById(id);
      if (!host) continue;
      const sid = String(threads()[i] || ''), names = sid ? [...new Set(consent.tools(sid).map(toolName))] : [];
      const text = names.length ? t('permission.consent.active', { tools: names.join(t('permission.consent.join')) }) : '';
      if (host.dataset.consent === sid + text) continue;
      host.dataset.consent = sid + text; host.hidden = !names.length;
      if (!names.length) { host.replaceChildren(); continue; }
      const back = el('button', 'steward-drawer-link', t('permission.consent.end'));
      back.type = 'button'; back.onclick = () => consent.end(sid);
      host.replaceChildren(el('span', '', text), document.createTextNode(' '), back);
    }
  }
  function start(eventStream) {
    const doc = globalThis.document;
    doc?.addEventListener('ruyi:thread-shown', paint);
    const drawer = doc?.getElementById('stewardDrawer');
    if (drawer && globalThis.MutationObserver) new MutationObserver(paint).observe(drawer, { attributes: true, attributeFilter: ['hidden', 'data-session-id'] });
    eventStream?.on?.('thread.consent_ended', frame => consent.end(String(frame?.sessionId || ''), String(frame?.mark || '')));
  }
  return { ...consent, start };
}
