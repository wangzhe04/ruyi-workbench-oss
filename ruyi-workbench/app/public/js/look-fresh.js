'use strict';

import { el, workspaceKey } from './util.js';
import { taskChoices } from './new-task.js';
import { folderName } from './folder-names.js';
import { t } from './i18n.js';
import { icon } from './icons.js';
import { clockOf } from './look-time.js';
import { sessionHeadTitle } from './thread-facts.js';

// A new task in the new look (4.0): the question, the last things one has done oneself, and the folders one works in. No mark, no samples;
// the ready-made tasks stand behind one word. The page is a plain picture of what it is given: whoever shows it (session-experience.js) draws it anew when something changes.
const FEW = 3, MANY = 10, FOLDERS = 4;

// Who opened a thread stands in the rows of the list on the left alone (GET /api/missions). It hands them over (js/look-knock.js).
const openedBy = new Map();
export function noteOpeners(rows) {
  let news = false; for (const row of rows) { const id = String(row.sessionId), by = String(row.origin || ''); if (openedBy.get(id) !== by) { openedBy.set(id, by); news = true; } }
  if (news) redrawFresh();
}
export const openerOf = id => openedBy.get(String(id)) || '';
// What the person began, the latest first: a thread that has his own words in it, and nobody else opened it.
export const ownLast = (sessions, here = '') => (sessions || []).filter(row => row && String(row.id) !== String(here || '') && row.recentUserRequest?.text && !['steward', 'schedule'].includes(openedBy.get(String(row.id))))
  .sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)).slice(0, MANY);

// The folder one is in, wherever it stands among them; else in the order they were used.
export function lastFolders(config, sessions, current = '') {
  const found = new Map(), all = [...(config?.recentWorkspaces || []), ...(config?.workspaces || []).map(one => one?.path), ...ownLast(sessions).map(row => row.cwd)];
  for (const path of all) if (path && !found.has(workspaceKey(path))) found.set(workspaceKey(path), String(path));
  const first = [...found.values()].slice(0, FOLDERS);
  return current && !first.some(path => workspaceKey(path) === workspaceKey(current)) ? [String(current), ...first.slice(0, FOLDERS - 1)] : first;
}

let asked = null, wide = false, last = null;   // wide: more than three are shown, and stay so while the page is open. asked: the button whose menu is open; the menu gives it the keyboard when it closes, but not when the page was drawn anew below the menu
// Something has changed: the page is drawn again where it stands, and what had the keyboard keeps it. true = there is such a page.
export function redrawFresh() {
  const old = globalThis.document?.querySelector('.look-fresh'); if (!old || !last) return false;
  const next = freshPage(last); if (next.isEqualNode(old)) return true;
  const held = old.contains(document.activeElement), at = held ? keyOf(document.activeElement) : null; old.replaceWith(next);
  if (held) { focusOn(next, at); if (!next.contains(document.activeElement)) (next.querySelector('button') || document.getElementById('promptInput'))?.focus({ preventScroll: true }); }   // its line is gone: the first there is
  return true;
}
const keyOf = node => node && ['id', 'path', 'act'].map(name => node.dataset?.[name] && [name, node.dataset[name]]).find(Boolean);
const focusOn = (page, at) => { if (at) [...page.querySelectorAll('button')].find(node => node.dataset[at[0]] === at[1])?.focus({ preventScroll: true }); };
// state · open(id) · choose(path) → { ok } · other(button): any other folder · ready(): the ready-made tasks · first(): a node that comes first, or null
export function freshPage(own) {
  const stood = globalThis.document?.activeElement?.closest?.('.look-fresh') ? keyOf(document.activeElement) : asked;   // the page before this one had the keyboard: this one keeps it
  last = own; const { state, open, choose, ready } = own, first = own.first?.();
  const { sessions, config, currentSession } = state, here = currentSession?.id, current = currentSession?.cwd || taskChoices()?.cwd || config?.defaultWorkspace || '';
  const page = el('div', 'empty-state look-fresh'), rows = ownLast(sessions, here), places = (sessions || []).map(one => one.cwd), list = el('div', 'look-fresh-list'), foot = el('div', 'look-fresh-foot');
  page.append(el('h2', '', t('look.fresh.ask'))); if (first) page.append(first);
  for (const row of rows) {
    const name = sessionHeadTitle(state.displayTitles, row, row.recentUserRequest.text), folder = row.cwd ? folderName(row.cwd, places) : '', when = clockOf(row.updatedAt), line = el('button', 'look-fresh-row'); line.type = 'button'; line.dataset.id = row.id;
    const place = el('span', 'look-fresh-place'); place.append(...[folder && icon('folder', 14), folder && el('span', '', folder)].filter(Boolean)); place.title = row.cwd || '';
    line.append(el('span', 'look-fresh-name', name), place, el('span', 'look-fresh-when', when)); line.setAttribute('aria-label', [name, folder, when].filter(Boolean).join(' · ')); line.onclick = () => open(row.id); list.append(line);
  }
  const some = () => { [...list.children].forEach((line, at) => { line.hidden = !wide && at >= FEW; }); };
  some(); if (rows.length) page.append(list);

  let busy = false; const paths = lastFolders(config, sessions, current), folders = el('div', 'look-fresh-folders'); folders.setAttribute('role', 'group'); folders.setAttribute('aria-label', t('look.fresh.folders'));
  const mark = path => { for (const one of folders.children) if (one.dataset.path) one.setAttribute('aria-pressed', String(workspaceKey(one.dataset.path) === workspaceKey(path || ''))); };
  for (const path of paths) {
    const one = el('button', 'look-fresh-folder'); one.type = 'button'; one.dataset.path = one.title = path; one.append(...[icon('folder', 14), el('span', '', folderName(path, paths))].filter(Boolean));
    one.onclick = async () => {
      if (busy || one.getAttribute('aria-pressed') === 'true') return; busy = true; let done; try { done = await choose(path); } finally { busy = false; }
      if (done?.ok || done?.sessionChanged) mark(path);
      if (!page.isConnected && (document.activeElement === document.body || !document.activeElement?.isConnected)) focusOn(document.querySelector('.look-fresh') || page, ['path', path]);   // the thread was drawn anew with its folder
    };
    folders.append(one);
  }
  if (own.other) { const other = el('button', 'look-word', t('look.fresh.other')); other.type = 'button'; other.dataset.act = 'other'; other.setAttribute('aria-haspopup', 'true'); other.onclick = () => { asked = ['act', 'other']; own.other(other); }; other.addEventListener('focus', () => { asked = null; }); folders.append(other); }
  mark(current); if (paths.length > 1) page.append(folders);   // then the line below the box does not name it once more (look-talk.js)

  if (rows.length > FEW) { const more = el('button', 'look-word', t(wide ? 'look.fresh.fewer' : 'look.fresh.more')); more.type = 'button'; more.dataset.act = 'more'; more.setAttribute('aria-expanded', String(wide)); more.onclick = () => { wide = !wide; some(); more.textContent = t(wide ? 'look.fresh.fewer' : 'look.fresh.more'); more.setAttribute('aria-expanded', String(wide)); }; foot.append(more); }
  if (ready && state.playbooks?.length) { const tasks = el('button', 'look-word', t('skills.group.playbooks')); tasks.type = 'button'; tasks.dataset.act = 'tasks'; tasks.onclick = ready; foot.append(tasks); }
  if (foot.firstChild) page.append(foot);
  if (stood) queueMicrotask(() => { if (page.isConnected && (document.activeElement === document.body || !document.activeElement?.isConnected)) { focusOn(page, stood); asked = null; } });
  return page;
}
