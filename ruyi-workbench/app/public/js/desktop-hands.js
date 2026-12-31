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
// hands: { stopped: null | { why: 'key' | 'person', key, at } } from /api/status and from the event `desktop.hands`.
export function showDesktopHands(hands) {
  const bar = $('desktopHandsBar'), stopped = hands?.stopped || null;
  if (state.status && hands) state.status.desktopHands = hands;   // the language may change: provider-settings draws it again from here
  if (bar) {
    bar.classList.toggle('hidden', !stopped);
    const button = el('button', 'mini primary', t('desktopHands.resume'));
    button.type = 'button'; button.id = 'desktopHandsResume'; button.onclick = () => { void resume(button); };
    bar.replaceChildren(...(stopped ? [el('div', 'start-notice-body start-notice-text', t(stopped.said ? 'desktopHands.said' : stopped.why === 'person' ? 'desktopHands.tookOver' : 'desktopHands.stopped')), button] : []));
  }
}
// Another program owns the chosen key. The label on the screen names the one that works; here it is said once.
let said = '';
export const bindDesktopHands = eventStream => eventStream.on('desktop.hands', hands => {
  showDesktopHands({ stopped: hands?.stopped || null });
  const other = hands?.otherKey, news = other ? `${other.insteadOf}>${other.key}` : '';
  if (news && news !== said) { said = news; toast(t(other.key ? 'desktopHands.otherKey' : 'desktopHands.noKey', { key: other.key, taken: other.insteadOf }), other.key ? '' : 'err'); }
});
