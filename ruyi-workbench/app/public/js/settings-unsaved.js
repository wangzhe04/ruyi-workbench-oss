'use strict';
// Nothing that was typed into the settings goes in silence. Most fields save themselves when one leaves them; before the window closes
// the field with the cursor is left, because closing with Esc used to skip that. A few forms have a button of their own: with something
// unsaved in one of them, whoever closes the window is asked once.
// Two events between this file and those forms, on the form or a field in it:
//   settings:clean    from the form: what stands here now came from what is saved
//   settings:discard  to the form: the typed text is thrown away and the old values stand there again; forget your draft too
import { $, el } from './util.js';
import { t } from './i18n.js';
import { buildModal } from './modal.js';

const marked = id => () => $(id)?.dataset.dirty === 'true';
const FORMS = Object.freeze([
  { root: '#providersList', unsaved: marked('providersSaveBar'), save: '#saveConfigBtn', discard: '#providersDiscardBtn' },
  { root: '#agentRoleEditorList', unsaved: marked('agentRoleEditorList') },
  { root: '#privacyRules', unsaved: () => $('privacySavebar')?.querySelector('.privacy-pending')?.dataset.dirty === 'true' },
  ...['#cfgStewardScheduleForm', '#mediaGenerationRows', '#settingsModal .storage-policy', '#settingsModal .asr-lexicon-text', '#settingsModal .asr-add-model',
    '#workspaceAddInput', '#settingsModal .setskill-edit'].map(root => ({ root })),
]);
const valueOf = node => (node.type === 'checkbox' || node.type === 'radio' ? node.checked : node.value);
const put = (node, value) => { if (typeof value === 'boolean') node.checked = value; else node.value = value; };

// Is there something typed and unsaved in here? A status that arrives draws some forms again: not over that.
let look = () => false;
export const typedIn = root => Boolean(root) && look(root);

export function createSettingsUnsaved({ doc = globalThis.document, showTab }) {
  const entered = new WeakMap(), changed = new Map();   // field -> what stood there when it was entered; the same, once somebody has changed it
  let asking = false, leaving = false;
  const modal = $('settingsModal');
  const mine = form => [...changed].filter(([node]) => node.isConnected && !node.closest('[hidden]') && node.closest(form.root));
  const unsaved = form => (form.unsaved ? form.unsaved() : mine(form).some(([node, was]) => valueOf(node) !== was));
  const tabOf = form => (mine(form)[0]?.[0] || doc.querySelector(form.root))?.closest('.settings-tab');
  const hidden = form => !tabOf(form)?.classList.contains('active') || modal.classList.contains('look-overview');
  const nameOf = tab => tab.id.replace(/^stab-/, '');

  modal.addEventListener('focusin', event => {
    for (const node of changed.keys()) if (!node.isConnected) changed.delete(node);
    if (event.target.matches('input, textarea, select') && !changed.has(event.target)) entered.set(event.target, valueOf(event.target));
  });
  for (const type of ['input', 'change']) modal.addEventListener(type, event => { if (entered.has(event.target) && !changed.has(event.target)) changed.set(event.target, entered.get(event.target)); });
  look = root => [...changed].some(([node, was]) => node.isConnected && root.contains(node) && valueOf(node) !== was);
  modal.addEventListener('settings:clean', event => { for (const node of [...changed.keys()]) if (event.target.contains(node)) { changed.delete(node); entered.set(node, valueOf(node)); } });

  function goTo(form) {
    const tab = tabOf(form), overview = modal.classList.contains('look-overview');
    const node = mine(form)[0]?.[0] || (overview && doc.querySelector(form.root));
    if (tab && (!tab.classList.contains('active') || overview)) showTab(nameOf(tab));
    if (node && modal.querySelector('.look-settings')) {
      for (let parent = node; parent; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true;
      if (node.tabIndex < 0) node.tabIndex = -1;
    }
    if (node) { node.scrollIntoView({ block: 'center' }); node.focus(); }
  }
  function discard(forms, close) {
    for (const form of forms) {
      for (const [node, was] of mine(form)) { put(node, was); changed.delete(node); }
      if (form.discard) $(form.discard.slice(1)).click();
      doc.querySelector(form.root)?.dispatchEvent(new Event('settings:discard', { bubbles: true }));
    }
    leaving = true; try { close(); } finally { leaving = false; }
  }

  // -> true: something is unsaved, and the question decides whether the window closes.
  return function holds(close) {
    if (leaving) return false;
    const at = doc.activeElement; if (at && modal.contains(at)) at.blur();
    const forms = FORMS.filter(unsaved);
    if (!forms.length) return false;
    if (asking) return true;
    asking = true;
    const tabs = [...new Set(forms.map(tabOf).filter(Boolean))].map(tab => doc.querySelector(`#settingsTabs button[data-stab="${nameOf(tab)}"]`)?.textContent.trim()).filter(Boolean);
    const foot = el('div', 'row-actions'), choice = (label, cls, run) => { const node = el('button', cls, t(label)); node.type = 'button'; node.onclick = () => { asking = false; box.close(); void run(); }; foot.append(node); };
    choice('settings.unsaved.discard', '', () => discard(forms, close));
    // Saving here only where the form itself says whether it worked, and where its button does nothing but save.
    if (forms.length === 1 && forms[0].save) choice('settings.unsaved.save', 'primary', async () => { if (await $(forms[0].save.slice(1)).onclick()) close(); else if (hidden(forms[0])) goTo(forms[0]); });
    else choice('settings.unsaved.back', 'primary', () => goTo(forms[0]));
    const box = buildModal({ title: t('settings.unsaved.title'), body: el('p', '', t('settings.unsaved.body', { where: tabs.join(' · ') })), foot, onCancel: () => { asking = false; goTo(forms[0]); } });
    return true;
  };
}
