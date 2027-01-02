'use strict';
// The person pressed the stop key of the desktop component, or took the mouse (3.4; the server side is 13by). A line above both views says so for as long as
// it holds. Only its button lets Ruyi go on: neither a new message nor the next turn does.
import { state } from './state.js';
import { api, apiErrText } from './net.js';
import { $, el, toast } from './util.js';
import { t } from './i18n.js';

async function resume(button) {
  button.disabled = true;
  try { showDesktopHands(await api('/api/desktop-hands/resume', { method: 'POST', body: '{}' })); toast(t('desktopHands.resumed'), 'ok'); }
  catch (error) { button.disabled = false; toast(t('toast.error', { p1: apiErrText(error) }), 'err'); }
}
// ── What the person hands over (4.0) ──
// share: { on, presenting, desktop, windows: [{ title, process }], screen, ask: { what, window, screens } | null }, from the same two places. One line: what Ruyi
// asks for, or else what it has at the moment. Without either there is no line.
async function answer(buttons, body, path = '/api/desktop-hands/give') {
  for (const one of buttons) one.disabled = true;
  try { const out = await api(path, { method: 'POST', body: JSON.stringify(body) }); if (out.share) showShare(out.share); if (body.what && body.what !== 'no' && body.what !== 'back') toast(t('desktopShare.given'), 'ok'); }
  catch (error) { for (const one of buttons) one.disabled = false; toast(t('toast.error', { p1: apiErrText(error) }), 'err'); }
}
const title = one => [one.title, one.process].filter(Boolean).join(' · ');
export function shareLine(share) {
  const ask = share?.ask, n = ask?.n, no = { label: 'desktopShare.no', body: { what: 'no', n } }, back = part => ({ label: 'desktopShare.back', body: { what: 'back', part } });
  if (ask?.what === 'window') return { text: t('desktopShare.askWindow', { title: title(ask.window || {}) }), buttons: [{ label: 'desktopShare.give', body: { what: 'window', n } }, no] };
  if (ask?.what === 'desktop') return { text: t('desktopShare.askDesktop'), buttons: [{ label: 'desktopShare.give', body: { what: 'desktop', n } }, no] };
  if (ask?.what === 'screen') return { text: t('desktopShare.askScreen'), buttons: [...ask.screens.map(one => ({ label: 'desktopShare.lend', values: { size: `${one.width}×${one.height}` }, body: { what: 'screen', screen: one.id, n } })), no] };
  if (ask?.what === 'lost') return { text: t('desktopShare.lost'), buttons: [back('screen')] };
  if (ask?.what === 'old') return { text: t('desktopShare.old'), buttons: [{ label: 'desktopShare.seen', body: { what: 'no', n } }] };
  if (share?.presenting) return { text: t('desktopShare.presenting'), buttons: [{ label: 'desktopShare.presented', body: { desktopPresenting: false }, path: '/api/config' }] };
  if (share?.desktop) return { text: t('desktopShare.hasDesktop'), buttons: [back('desktop')] };
  if (share?.windows?.length) return { text: t('desktopShare.hasWindows', { titles: share.windows.map(title).join(t('desktopShare.and')) }), buttons: [back('windows')] };
  return null;
}
function showShare(share) {
  if (state.status?.desktopHands) state.status.desktopHands.share = share;      // while the person presents, no balloon comes up either (quiet-card.js)
  const bar = $('desktopShareBar'), line = shareLine(share);
  if (!bar) return;
  bar.classList.toggle('hidden', !line);
  const buttons = (line?.buttons || []).map(({ label, values, body, path }, at) => {
    const button = el('button', 'mini' + (at ? '' : ' primary'), t(label, values));
    button.type = 'button'; button.onclick = () => { void answer(buttons, body, path); };
    return button;
  });
  bar.replaceChildren(...(line ? [el('div', 'start-notice-body start-notice-text', line.text), ...buttons] : []));
}
// hands: { stopped: null | { why: 'key' | 'person', key, at } } from /api/status and from the event `desktop.hands`.
export function showDesktopHands(hands) {
  if (hands && 'share' in hands) showShare(hands.share);
  const bar = $('desktopHandsBar'), stopped = hands?.stopped || null;
  if (state.status && hands) state.status.desktopHands = hands;   // the language may change: provider-settings draws it again from here
  if (bar) {
    bar.classList.toggle('hidden', !stopped);
    const button = el('button', 'mini primary', t('desktopHands.resume'));
    button.type = 'button'; button.id = 'desktopHandsResume'; button.onclick = () => { void resume(button); };
    bar.replaceChildren(...(stopped ? [el('div', 'start-notice-body start-notice-text', t(stopped.stopping ? 'desktopHands.stopping' : stopped.said ? 'desktopHands.said' : stopped.why === 'person' ? 'desktopHands.tookOver' : 'desktopHands.stopped')), button] : []));
  }
}
// Another program owns the chosen key. The label on the screen names the one that works; here it is said once.
let said = '';
export const bindDesktopHands = eventStream => eventStream.on('desktop.hands', hands => {
  showDesktopHands({ stopped: hands?.stopped || null, share: hands?.share || null });
  const other = hands?.otherKey, news = other ? `${other.insteadOf}>${other.key}` : '';
  if (news && news !== said) { said = news; toast(t(other.key ? 'desktopHands.otherKey' : 'desktopHands.noKey', { key: other.key, taken: other.insteadOf }), other.key ? '' : 'err'); }
});
