'use strict';

// The desktop control in the settings of the new look: first what it can do and whether it runs, then the switch and the way to what it may do. How it is
// started (as a rule it is found by itself) lies under "Advanced": the line with the command, a command of one's own, its arguments and its folder.
// The pieces are those of index.html and of the catalog. They are moved, and go back with the visit (look-moves.js).
import { $, CONFIG_CHANGED_EVENT, el } from './util.js';
import { t } from './i18n.js';
import { describeHealthItem, healthVariant } from './health-i18n.js';

// One sentence, the same one as in the check-up: ready, off, not installed, without an answer. Ready is not yet allowed: that is a switch of its own.
export function desktopState({ config, status } = {}) {
  const item = (Array.isArray(status?.health) ? status.health : []).find(one => one?.id === 'desktop-control');
  if (config?.desktopMcp?.enabled === false) return t('health.item.desktop-control.hint.disabled');
  // Switched on a moment ago, or still being looked for: what the last check said is no longer so, or not yet.
  if (status?.desktopMcp?.probing || !item || /^disabled\b/.test(item.detail || '')) return t('health.item.desktop-control.hint.preparing');
  return config?.allowDesktopTools === false && healthVariant(item) === 'ready' ? t('look.desk.notAllowed') : describeHealthItem(item, t).hint;
}

export function desktopSettings({ add, move, listen, later }, state, go) {
  const section = $('settingsSecDesktop'), command = $('cfgDesktopMcpStatus'), block = command?.closest('.field-block'); if (!section || block?.parentElement !== section) return;
  const said = el('p', 'look-desk-state'), can = el('p', 'look-desk-can'), rights = el('button', 'look-word'), more = el('details', 'look-desk-more'), name = el('summary');
  const old = section.querySelector(':scope > .prov-hint'), start = [...section.children].slice([...section.children].indexOf(block));
  said.setAttribute('role', 'status'); rights.type = 'button'; rights.onclick = () => go('security', 'setcat_allowDesktopTools');
  add(can, section, old || block); add(said, section, can.nextSibling); add(rights, section, block); more.append(name); add(more, section);
  for (const node of [old, ...start]) if (node) move(node, more);
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const paint = () => { write(said, desktopState(state)); write(can, t('look.desk.can')); write(rights, t('look.desk.rights')); write(name, t('settings.advanced')); };
  const news = new MutationObserver(paint); news.observe(command, { childList: true }); later(() => news.disconnect());
  listen(document, CONFIG_CHANGED_EVENT, paint); listen(window, 'i18n:change', paint); paint();
}
