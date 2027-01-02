'use strict';

import { $, CONFIG_CHANGED_EVENT, el } from './util.js';
import { getLocale, setLocale, t, tCount } from './i18n.js';
import { icon } from './icons.js';
import { LOOK_EVENT, isNextLook } from './look.js';
import { createMoves } from './look-moves.js';
import { settingsLines } from './look-settings-lines.js';
import { modelTable } from './model-table.js';
import { rightsTable } from './steward-rights.js';
import { findSettings, otherNames, rankOf } from './look-settings-search.js';
import { moreDoors, openDoor, sizeNote } from './look-settings-doors.js';
import { desktopSettings } from './look-settings-desktop.js';

const lines = [
  ['services', 'look.settings.services', [['settings.providers', 'providers'], ['settings.models.title', 'models', 'cfgMainProvider'], ['settings.steward.threadModels.fastModel', 'models', 'cfgStewardFastProviderId']]],
  ['ask', 'look.settings.ask', [['settings.security.waitTitle', 'security', 'cfgPermissionTimeout']], '#cfgStewardGroupPermission'],
  ['steward', 'settings.steward.tab', [['settings.steward.group.rights', 'steward', 'cfgStewardRights'], ['settings.steward.rights.single', 'steward', 'cfgStewardGroupAuto'], ['settings.limits.tab', 'limits']], '#cfgStewardGroupPower > label, #cfgStewardStopBtn'],
  ['reminders', 'look.knock.reminder', [], '#settingsFoldReminders .notify-settings'],
  ['style', 'look.settings.style', [['settings.catalog.instructions.title', 'basic', 'setcat_appendSystemPrompt'], ['settings.steward.group.persona', 'steward', 'cfgStewardPersonaStyle']]],
  ['folders', 'look.settings.folders', [['settings.defaultWorkspace', 'basic', 'workspaceInput'], ['settings.workspacePerm.add', 'basic', 'workspaceAddInput']]],
  ['privacy', 'look.settings.privacy', [['privacy.title', 'security', 'privacyLevels'], ['privacy.trialTitle', 'security', 'privacyTrial']]],
  ['appearance', 'look.settings.appearance', []],
  ['backup', 'dataBackup.makeTitle', [['dataBackup.makeTitle', 'security', 'dataBackupMake'], ['dataBackup.restoreTitle', 'security', 'dataBackupRestore'], ['dataBackup.title', 'security', 'dataBackupSettings']]],
  ['update', 'look.settings.update', [['settings.update', 'update'], ['navigation.doctor', 'doctor']]],
];
const tabButton = name => document.querySelector('#settingsTabs button[data-stab="' + name + '"]');
const button = (label, run, cls = 'look-word') => {
  const node = el('button', cls, label); node.type = 'button'; node.onclick = run; return node;
};
const write = (node, value) => { if (node.textContent !== value) node.textContent = value; };

// A push carries only a few settings. If it arrives during a read, that read can still have
// the old values. Keep one more read queued, even if a local save also finishes in between.
function followSettings(visit, page, search, onWritten, refresh, resume) {
  let busy = false, again = false, closed = false, timer;
  const notice = el('div', 'look-settings-notice'), message = el('span'), retry = button('', () => read());
  notice.hidden = true; message.setAttribute('role', 'status');
  notice.append(message, retry); page.insertBefore(notice, page.children[1]);
  function translate() { write(message, t('look.settings.stale')); write(retry, t('chat.retry')); }
  async function read(settingsOnly = false) {
    if (closed) return;
    if (busy) { again = true; return; }
    busy = true; retry.setAttribute('aria-busy', 'true');
    let ok = false;
    try { ok = await refresh({ settingsOnly }) !== false; } catch { /* leave the saved values in place */ }
    if (closed) return;
    busy = false; retry.removeAttribute('aria-busy');
    if (ok && document.activeElement === retry) search.focus();
    notice.hidden = ok;
    if (again) { again = false; void read(true); }
  }
  if (onWritten) visit.later(onWritten(() => { clearTimeout(timer); timer = setTimeout(() => read(true), 250); }));
  visit.later(() => { closed = true; clearTimeout(timer); });
  visit.listen(window, 'i18n:change', translate);
  translate(); if (!resume) void read();
}

function land(node) {
  if (!node) return;
  for (let parent = node; parent; parent = parent.parentElement) if (parent.tagName === 'DETAILS') parent.open = true;
  if (!node.getClientRects().length) return;
  const field = node.matches('label') ? node.control : node.querySelector('input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary');
  const target = node.disabled ? node.closest('.setcat-row, .field-block, label') || node.parentElement : field?.getClientRects().length ? field : node;
  if (target.tabIndex < 0) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  node.scrollIntoView({ block: 'center' });
}

// A visit lasts until the dialog closes. The tab panels stay mounted (including their unsaved forms).
// Follow the same visit across look changes. The original panel and its inputs stay mounted.
export function watchSettingsLook(modal, ...args) {
  const enter = () => {
    if (isNextLook() && !modal.classList.contains('has-look')) openLookSettings(modal, ...args, true);
  };
  document.addEventListener(LOOK_EVENT, enter);
  modal.addEventListener('ruyi:modalclosed', () => document.removeEventListener(LOOK_EVENT, enter), { once: true });
  if (isNextLook()) openLookSettings(modal, ...args);
}

// Only immediate controls travel to a line. Restore them before looking up a field or navigating.
export function openLookSettings(modal, state, switchTab, onWritten, refresh, save, close, resume = false) {
  const position = resume && $('settingsBody').scrollTop;
  const visit = createMoves(), { listen, add, later } = visit;
  const head = modal.querySelector('.modal-head'), main = modal.querySelector('.settings-main');
  const page = add(el('div', 'look-settings'), main.parentElement, main);
  modal.classList.add('has-look'); later(() => modal.classList.remove('has-look'));
  const back = add(button('', () => home(true), 'look-word look-settings-back'), head, head.firstChild);
  const search = el('input'), bar = el('div', 'look-settings-search'), list = el('div'), results = el('div', 'look-settings-results'), count = el('div', 'look-settings-count');
  search.type = 'search'; search.autocomplete = 'off'; search.id = 'lookSettingsSearch';
  count.setAttribute('role', 'status');
  const all = button('', () => go('basic'), 'look-word look-settings-all');
  const glyph = icon('search', 16); if (glyph) bar.append(glyph);
  bar.append(search); page.append(bar, count, results, list, all);
  // The search stands at the top of every page of the settings: from there it leads back to the one that shows what it finds.
  const seek = add(button('', () => { home(false); search.select(); }, 'look-settings-seek'), head, back.nextSibling), said = el('span'); seek.append(...[icon('search', 16), said].filter(Boolean));
  const body = $('settingsBody'), title = add(el('h2', 'look-settings-title'), body, body.firstChild), named = () => write(title, main.querySelector('#settingsTabs button[data-stab].active')?.textContent.trim() || '');
  const rows = new Map();
  let expanded = null, moves = null, origin = all, reopen = null, top = 0;
  const overview = () => modal.classList.contains('look-overview');
  const closeQuestion = () => {
    const cancel = [...modal.querySelectorAll('.steward-settings-confirm:not([hidden]) [data-confirm="cancel"]')].find(node => node.getClientRects().length);
    if (!cancel) return false;
    cancel.click();
    return true;
  };
  function cancelPermission() {
    if (!$('cfgStewardPermissionConfirm').hidden) $('cfgStewardPermissionCancel').click();
  }
  function fold() {
    cancelPermission();
    if (!expanded) return;
    if (expanded.detail.contains(document.activeElement)) expanded.open.focus();
    moves.back(); expanded.open.setAttribute('aria-expanded', 'false');
    expanded.detail.replaceChildren(); expanded.detail.hidden = true;
    expanded = null;
  }
  function panels() {
    if (overview()) {
      top = page.scrollTop;
      const active = document.activeElement;
      origin = page.contains(active) ? active : all;
      reopen = expanded?.detail.contains(active) ? { row: expanded, link: [...expanded.detail.querySelectorAll('.look-settings-links button')].indexOf(active) } : null;
      fold();
    } else cancelPermission();
    modal.classList.remove('look-overview'); queueMicrotask(named);   // this is said before the page has changed
  }
  function go(tab, target) {
    panels();
    if (tab === 'steward') tabButton(tab).click(); // loads schedules, decisions and memory
    else switchTab(tab);
    $('settingsBody').scrollTop = 0;
    if (tab === 'security') window.dispatchEvent(new CustomEvent('privacy:open', { detail: { keepFocus: true } }));
    const node = typeof target === 'string' ? $(target) : target;
    tabButton(tab).focus();
    if (node && !node.classList.contains('settings-tab')) land(node);
  }
  function home(returning) {
    cancelPermission();
    if (returning && main.contains(document.activeElement)) document.activeElement.blur();
    modal.classList.add('look-overview');
    paint();
    if (returning && reopen) {
      const { row, link } = reopen;
      unfold(row);
      origin = row.detail.querySelectorAll('.look-settings-links button')[link] || row.open;
      reopen = null;
    }
    page.scrollTop = top;
    if (returning && origin?.isConnected && origin.getClientRects().length) origin.focus();
    else search.focus();
  }

  // The three short lists are views of the real select elements. Their own change handlers perform
  // validation, saving, theme application and language changes (theme keeps its system choice).
  function choices(key, id, configKey) {
    const wrap = el('div', 'look-settings-choice'), label = el('span'), group = el('div', 'look-seg');
    group.setAttribute('role', 'group'); wrap.append(label, group); expanded.detail.append(wrap);
    for (const option of $(id).options) {
      const value = option.value;
      if (configKey === 'locale' && value === 'auto') continue;
      const pick = button('', () => {
        const field = $(id);
        if (field.disabled || (!field.hasAttribute('aria-busy') && state.config?.[configKey] === value)) return;
        field.value = value; field.dispatchEvent(new Event('change', { bubbles: true }));
      });
      pick.dataset.value = value; group.append(pick);
    }
    expanded.refresh.push(() => {
      write(label, t(key)); group.setAttribute('aria-label', t(key));
      const current = configKey === 'locale' && (!state.config?.locale || state.config.locale === 'auto') ? getLocale() : state.config?.[configKey];
      for (const pick of group.children) {
        const option = [...$(id).options].find(item => item.value === pick.dataset.value);
        write(pick, configKey === 'theme' && option.value === 'system' ? t('look.settings.system') : option.textContent);
        pick.setAttribute('aria-pressed', String(current === option.value));
        pick.disabled = option.disabled || $(id).disabled;
      }
    });
  }
  function unfold(row) {
    const same = expanded === row; fold();
    if (same) return;
    expanded = row; moves = createMoves(); row.refresh = [];
    row.open.setAttribute('aria-expanded', 'true'); row.detail.hidden = false;
    if (row.selector) for (const node of main.querySelectorAll(row.selector)) moves.move(node, row.detail);
    if (row.id === 'appearance') {
      choices('settings.catalog.appearance.title', 'setcat_theme', 'theme');
      choices('settings.language', 'cfgLocale', 'locale');
    }
    if (row.id === 'style') choices('settings.outputStyle', 'cfgOutputStyle', 'outputStyle');
    const links = el('div', 'look-settings-links');
    for (const [key, tab, target] of row.links) {
      const link = button('', () => go(tab, target));
      row.refresh.push(() => { write(link, t(key)); link.hidden = row.id === 'backup' && Boolean($(target)?.hidden); });
      links.append(link);
    }
    if (links.childElementCount) row.detail.append(links);
    paint(); row.wrap.scrollIntoView({ block: 'nearest' });
  }
  for (const [id, key, links, selector] of lines) {
    const wrap = el('div', 'look-settings-row'), detail = el('div', 'look-settings-detail');
    const open = button('', () => unfold(rows.get(id)), 'look-settings-line');
    const name = el('strong'), value = el('span');
    open.dataset.line = id; detail.id = 'lookSettings-' + id; detail.hidden = true;
    name.id = detail.id + '-name'; detail.setAttribute('role', 'group'); detail.setAttribute('aria-labelledby', name.id);
    open.setAttribute('aria-controls', detail.id); open.setAttribute('aria-expanded', 'false');
    open.append(name, value); wrap.append(open, detail); list.append(wrap);
    rows.set(id, { id, key, links, selector, wrap, open, name, value, detail });
  }
  function paint() {
    if (!isNextLook()) return;
    write(back, t('look.settings.back')); write(all, t('look.settings.all'));
    search.placeholder = t('look.settings.find'); search.setAttribute('aria-label', search.placeholder); write(said, search.placeholder); seek.setAttribute('aria-label', search.placeholder);
    const notification = $('notifyStatus').dataset.summary;
    const info = settingsLines(state.config, state.status, { t, tCount, getLocale, notification,
      stopped: $('cfgStewardStopBtn').dataset.stopped === 'true', backup: t($('dataBackupSettings').dataset.summary || 'common.loading') });
    for (const row of rows.values()) { write(row.name, t(row.key)); write(row.value, info[row.id]); }
    for (const refresh of expanded?.refresh || []) refresh();
  }
  function find() {
    fold(); results.replaceChildren();
    const query = search.value.trim();
    list.hidden = Boolean(query); count.textContent = '';
    if (!query) return;
    for (const row of rows.values()) {
      if (rankOf(query, row.name.textContent, otherNames(t, 'line.' + row.id) + (row.id === 'appearance' ? ' ' + t('look.settings.system') : '')) < 0) continue;
      results.append(button(row.name.textContent, () => { clear(); row.open.focus(); unfold(row); }));
    }
    for (const { name, tab, title, target } of findSettings(document, t, query)) {
      const result = button(name, () => {
        // A provider card can be redrawn between typing and opening a result.
        const live = target.isConnected === false ? findSettings(document, t, query).find(hit => hit.tab === tab && hit.name === name)?.target : target;
        go(tab, live?.id || live);
      });
      if (name !== title) result.append(el('span', '', title));
      results.append(result);
    }
    for (const { name, item } of moreDoors(document, t, query)) {
      const result = button(name, () => openDoor(document, close, item));
      result.append(el('span', '', t('common.more'))); results.append(result);
    }
    const note = sizeNote(t, query), hits = results.childElementCount;   // the note is no result: it stands with the number of them, where it is read out and the keys do not stop
    count.textContent = [hits ? tCount('look.settings.matches', hits) : note ? '' : t('look.settings.none'), note].filter(Boolean).join(' · ');
  }
  function clear() { search.value = ''; find(); search.focus(); }
  listen(search, 'input', find);
  listen(modal, 'click', event => {
    if (event.target.closest('#cfgStewardPermissionConfirm [data-confirm]')) $('cfgStewardDefaultPermission').focus();
  });
  listen(search, 'keydown', event => {
    if (event.isComposing || event.keyCode === 229 || !results.firstChild) return;
    if (event.key === 'Enter') { event.preventDefault(); results.firstChild.focus(); results.firstChild.click(); }
    if (event.key === 'ArrowDown') { event.preventDefault(); results.firstChild.focus(); }
  });
  listen(results, 'keydown', event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const next = event.key === 'ArrowDown' ? event.target.nextElementSibling : event.target.previousElementSibling;
      (next || search).focus();
    }
  });
  const stepBack = event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        [...document.querySelectorAll('.modal-backdrop:not(.hidden)')].at(-1) !== modal) return;
    if (closeQuestion()) { /* the question got it */ }
    else if (!overview()) home(true);
    else if (search.value) clear();
    else if (expanded) { expanded.open.focus(); fold(); }
    else return;
    event.preventDefault(); event.stopPropagation();
  };
  listen(modal, 'keydown', stepBack);
  // After a click on plain text the keyboard belongs to the page, not to the dialog.
  listen(document, 'keydown', event => { if (!modal.contains(event.target)) stepBack(event); });
  function refreshResults() {
    if (!isNextLook() || !overview() || !search.value.trim()) return;
    const active = [...results.children].indexOf(document.activeElement);
    const before = [...results.children].map(node => node.textContent).join('\0');
    find();
    if (active < 0) return;
    const after = [...results.children].map(node => node.textContent).join('\0');
    (after === before && results.children[active] || search).focus();
  }
  const table = modelTable({ visit, state, save }), rights = rightsTable({ visit, state, save }); desktopSettings(visit, state, go);
  const repaint = () => { named(); paint(); refreshResults(); table(); void rights(); };
  listen(modal, 'settings:panels', () => { panels(); body.scrollTop = 0; });   // another page begins at its title
  listen(document, CONFIG_CHANGED_EVENT, event => {
    const lang = state.config?.locale;
    if (event.detail?.source === 'status' && lang && lang !== 'auto' && lang !== getLocale()) void setLocale(lang);
    repaint();
  });
  listen(window, 'i18n:change', repaint);
  const observer = new MutationObserver(repaint);
  observer.observe($('notifyStatus'), { attributeFilter: ['data-summary'] });
  observer.observe($('dataBackupSettings'), { attributeFilter: ['data-summary'] });
  observer.observe($('cfgStewardStopBtn'), { attributeFilter: ['data-stopped'] });
  later(() => observer.disconnect());
  later(() => { fold(); modal.classList.remove('look-overview'); });
  listen(document, LOOK_EVENT, () => {
    if (isNextLook()) return;
    const wasHome = overview(), position = body.scrollTop;
    visit.back();
    if (wasHome) { switchTab('basic'); tabButton('basic').focus(); }
    else body.scrollTop = position;
  });
  listen(modal, 'ruyi:modalclosed', visit.back);
  if (resume) { repaint(); body.scrollTop = position; } else home(false);
  if (refresh) followSettings(visit, page, search, onWritten, refresh, resume);
}
