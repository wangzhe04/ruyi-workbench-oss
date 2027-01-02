'use strict';

// memory-folder-line.js: the one line above the input box about whose notes this folder uses (3.4), and what its buttons do.
// The server decides everything (GET/POST /api/memory/folder); this file only says it. At most one line, once per folder: sending a
// message means "leave it as it is". Questions that change where notes go (another folder at the old address, a damaged record) stay
// until they are answered. panel() is the lasting entry in the memory library: whose notes these are, separate, use another project's.
// A question is about the folder and the thread it was asked for (`at`), through preview, choice and answer: by then another thread can be
// open. Then its window is closed and nothing is sent.
import { api, apiErrorInfo } from './net.js';
import { el, toast, pathMiddleEllipsis } from './util.js';
import { t, tCount } from './i18n.js';
import { state } from './state.js';
import { buildModal } from './modal.js';
import { popover } from './popover.js';

const ONCE = new Set(['new', 'auto', 'merge', 'late', 'joined']);
const noteCount = project => project.count + (project.unread || 0);
// here: the folder this thread works in, marked when the project has several.
function projectHeading(project, here = '') {
  const box = el('div', 'memory-project-info');
  box.append(el('h4', '', t('memory.project.title', { name: project.label })),
    el('span', '', tCount('memory.otherProjectCount', noteCount(project))));
  if (project.folders.length > 1) box.append(el('span', '', t('memory.project.shared', { count: project.folders.length })));
  if (project.unread) box.append(el('span', '', t('memory.project.unread', { count: project.unread })));
  for (const folder of project.folders) {
    const line = el('div', 'memory-project-path');
    line.append(pathMiddleEllipsis(folder.path));
    if (here === folder.key && project.folders.length > 1) line.append(el('b', '', t('memory.project.here')));
    box.append(line);
  }
  return box;
}

export function createMemoryFolderLine({ host, lasting = null, currentWorkspace = () => '', apiErrText = error => String(error?.message || error || ''), changed = () => {} } = {}) {
  let shown = '', view = null, viewAt = null, asked = null, seq = 0, panelSeq = 0;   // asked: closes the open question
  const here = () => (state.currentSession?.id ? state.currentSession.id + '|' + currentWorkspace() : '');
  const place = () => ({ cwd: currentWorkspace(), sessionId: state.currentSession?.id || '' });
  const stillAt = at => at.cwd === currentWorkspace() && at.sessionId === (state.currentSession?.id || '');
  const closeQuestion = () => { asked?.(); asked = null; };
  // Before anything is asked or sent for it.
  const gone = at => {
    if (stillAt(at)) return false;
    closeQuestion();
    toast(t('memory.folder.threadChanged'));
    return true;
  };

  async function refresh({ again = false } = {}) {
    const now = here(), before = shown;
    if (now === before && !again) return;
    shown = now;
    const mine = ++seq;
    if (now !== before) {
      closeQuestion();
      draw(null);
      lasting?.replaceChildren();
      document.getElementById('memoryOtherList')?.replaceChildren();
      // The library is open beside the conversation: it shows the notes of this folder now, not those of the thread before, from the top,
      // where the name of the project stands.
      if (lasting?.closest('.tool-section')?.classList.contains('active')) {
        for (let node = lasting; node; node = node.parentElement) if (node.scrollTop) node.scrollTop = 0;
        changed();
      }
    }
    if (!now) return draw(null);
    let next = null;
    try { next = await api('/api/memory/folder?' + new URLSearchParams(place())); } catch { /* no line is better than a wrong one */ }
    if (mine !== seq || here() !== now) return;
    // A thread that has been going on in this folder is not "new" here; one that has just been moved is.
    const moved = before && before.split('|')[0] === now.split('|')[0] && before !== now;
    if (next?.hint === 'new' && state.currentSession?.messages?.length && !moved) next = null;
    draw(next?.hint ? next : null);
  }
  async function act(action, at, more = {}, button = null) {
    if (action !== 'dismiss' && gone(at)) return null;   // "leave it" belongs to the line, whatever is open by now
    if (button) button.disabled = true;
    try {
      const result = await api('/api/memory/folder', { method: 'POST', body: JSON.stringify({ ...at, action, ...more }) });
      changed();
      return result;
    } catch (error) {
      toast(apiErrText(error), 'err');
      return apiErrorInfo(error).code === 'memory.note_changed' ? { changed: true } : null;
    } finally { if (button) button.disabled = false; }
  }
  const button = (key, run, params, className = 'resume-banner-btn') => {
    const node = el('button', className, t(key, params));
    node.type = 'button';
    node.onclick = () => run(node);
    return node;
  };
  // Asked anew every time the library is shown, so the buttons are always about the folder of this moment.
  async function panel({ library, migrate } = {}) {
    if (!lasting) return;
    const mine = ++panelSeq, at = place(), below = document.getElementById('memoryOtherList');
    let now = null;
    try { now = await api('/api/memory/folder?' + new URLSearchParams(at)); } catch { /* no thread works there */ }
    const data = await library;
    if (mine !== panelSeq || !stillAt(at)) return;
    const restore = lasting.contains(document.activeElement) || below?.contains(document.activeElement);
    below?.replaceChildren();
    lasting.replaceChildren();
    lasting.classList.toggle('hidden', !now?.project);
    if (!now?.project) return;
    const { project, projects } = now, shared = project.folders.length > 1;
    const shown = { ...at, projectKey: project.key };
    const menu = el('details', 'memory-project-menu'), summary = el('summary', '', t('memory.project.actions'));
    const close = () => { menu.open = false; summary.focus(); };
    menu.addEventListener('keydown', e => {
      if (!menu.open || e.isComposing) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...menu.querySelectorAll('summary, button')];
      if (step) { e.preventDefault(); all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus(); }
    });
    // Only what can be done here: nothing to put together without another project, nothing to delete in an empty one.
    const item = (when, key, run, style = 'mini') => {
      if (when) menu.append(button(key, () => { close(); if (!gone(shown)) run(); }, {}, style));
    };
    menu.append(summary);
    item(true, 'memory.project.rename', () => renameProject(project, shown));
    item(projects.length, 'memory.project.merge', () => choose(summary, now, shown, true));
    item(shared, 'memory.project.separate', () => separate(shown));
    item(shared && projects.length, 'memory.project.switch', () => choose(summary, now, shown));
    item(noteCount(project), 'memory.project.clear', () => clearProject(project, shown), 'mini danger');
    lasting.append(projectHeading(project, now.folder), menu);
    lasting.classList.toggle('is-plain', !noteCount(project) && !shared && !projects.length);   // nothing in it and nothing to join it with: the empty library does not show it
    if (restore) summary.focus();
    if (!below || !projects.length) return;
    const list = el('details', 'memory-other-projects');
    list.append(el('summary', '', t('memory.otherProjects', { count: projects.length })));
    const sources = new Map((data?.otherProjects || []).map(group => [group.projectKey, group]));
    for (const other of projects) {
      const row = projectHeading(other), source = sources.get(other.key);
      if (migrate && source?.items?.length && data.projectKey === project.key) {
        row.append(button('memory.migrateToCurrent', node => {
          if (!gone(shown)) return migrate({ ...source, label: other.label }, shown, project.label, node);
        }, {}, 'mini'));
      }
      list.append(row);
    }
    below.append(list);
  }
  // A question about the project on the screen; `at` holds its key, so the server refuses if the folder uses another one by now.
  function ask(title, body, key, style, submit) {
    const foot = el('div', 'confirm-foot'), go = button(key, submit, {}, style);
    foot.append(button('common.cancel', () => modal.cancel(), {}, ''), go);
    const modal = buildModal({ title, body, foot });
    asked = modal.close;
    return { go, close: modal.close };
  }
  function renameProject(project, at) {
    const body = el('div', 'memory-project-question'), label = el('label', 'field'), input = el('input');
    input.value = project.name;
    input.maxLength = 80;
    input.oninput = () => { go.disabled = !input.value.trim(); };
    input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && !go.disabled) { e.preventDefault(); go.click(); } };
    label.append(el('span', '', t('memory.project.name')), input);
    body.append(label);
    const { go, close } = ask(t('memory.project.rename'), body, 'common.save', 'primary', async () => {
      const name = input.value.trim();
      if (!name || gone(at) || !await act('rename', at, { name }, go)) return;   // not saved: what was typed stays
      close();
      toast(t('memory.project.renamed', { name }), 'ok');
      await refresh({ again: true });
    });
  }
  // The number in the question goes along (expect), and which ones they were (mark): one memory more or less by now, or another one, and nothing is deleted.
  function clearProject(project, at) {
    const count = noteCount(project), name = project.label, body = el('div', 'memory-project-question');
    for (const text of [tCount('memory.project.confirm', count, { name }), project.unread && t('memory.project.confirmUnread', { count: project.unread }),
      project.folders.length > 1 && t('memory.project.confirmShared', { count: project.folders.length }), t('memory.project.confirmStays')]) if (text) body.append(el('p', '', text));
    const { go, close } = ask(t('memory.project.clearTitle', { name }), body, 'common.delete', 'danger', async () => {
      if (gone(at)) return;
      const done = await act('delete', at, { expect: count, mark: project.mark, keepProject: true }, go);
      close();
      if (!done) return changed();   // the question no longer holds: show what is there now
      toast(t('memory.project.cleared', { name, count: done.deleted }), 'ok');
      await refresh({ again: true });
    });
  }
  const dismiss = async node => { const at = viewAt; draw(null); await act('dismiss', at, {}, node); };
  const settle = (action, at) => async node => { if (await act(action, at, {}, node)) await refresh({ again: true }); };

  function draw(next, at = place()) {
    view = next; viewAt = next ? at : null;
    if (!host) return;
    host.replaceChildren();
    host.classList.toggle('hidden', !next);
    if (!next) return;
    const name = next.project.label, other = button('memory.folder.useOther', node => choose(node, next, at));
    const [text, ...buttons] = {
      new: () => [t('memory.folder.new'), other],
      auto: () => [t('memory.folder.auto', { name }), button('memory.folder.separate', () => separate(at))],
      joined: () => [t('memory.folder.joined', { name }), button('memory.folder.separate', () => separate(at))],
      merge: () => [t('memory.folder.merge', { name: next.candidate?.label || '' }), button('memory.folder.mergeDo', () => merge(next.candidate, at)), button('memory.folder.no', dismiss)],
      late: () => [t('memory.folder.late', { name, count: next.late }), button('common.gotIt', dismiss)],
      replaced: () => [t('memory.folder.replaced'), button('memory.folder.keep', settle('keep', at), { name }), button('memory.folder.fresh', settle('fresh', at))],
      damaged: () => [t('memory.folder.damaged'), button('memory.folder.keepHere', settle('keep', at)), other],
    }[next.hint]?.() || [];
    if (!text) { host.classList.add('hidden'); return; }
    host.append(el('span', 'resume-banner-text', text), ...buttons);
  }

  // The last used project first, nothing chosen beforehand; name and place together.
  function choose(anchor, from, at, whole = false) {
    if (gone(at)) return;
    popover(anchor, close => {
      const box = el('div', 'wp-pop'), list = el('div', 'wp-fav-list');   // rows and scrolling as in the list of folders
      asked = () => { if (box.isConnected) close(); };
      box.append(el('div', 'wp-fav-title', t(whole ? 'memory.project.choose' : 'memory.folder.chooseTitle')), list);
      for (const project of from.projects) {
        const row = el('div', 'wp-fav-item'), pick = el('button', 'wp-fav-main'), words = el('span', 'wp-fav-text'), place = project.folders[0]?.path || '';
        pick.type = 'button';
        pick.title = place;
        words.append(el('span', 'wp-fav-name', project.label), pathMiddleEllipsis(tCount('memory.otherProjectCount', noteCount(project)) + (place && ' · ' + place), 'wp-fav-path'));
        pick.append(words);
        pick.onclick = async () => { close(); if (whole && from.project.folders.length > 1) await merge(project, at); else await join(project, from, at); };
        row.append(pick);
        list.append(row);
      }
      return box;
    }, { placement: 'bottom-start', onOpen: node => node.querySelector('.wp-fav-main')?.focus() });
  }
  async function join(project, from, at) {
    if ((from.project.count || from.project.unread) && from.project.folders.length < 2) return merge(project, at);   // notes on both sides: show first what would move
    if (!await act('join', at, { project: project.key })) return;
    await refresh({ again: true });
    if (stillAt(at)) draw({ ...(view || {}), hint: 'joined', project }, at);
  }
  const held = count => (count ? ' ' + t('memory.folder.held', { count }) : '');   // they follow by themselves (06da open)
  async function merge(project, at) {
    if (!project || gone(at)) return;
    let preview;
    try { preview = await api('/api/memory/folder', { method: 'POST', body: JSON.stringify({ ...at, action: 'preview', project: project.key }) }); } catch (error) { toast(apiErrText(error), 'err'); return; }
    if (!stillAt(at)) return;   // no question over another thread
    const body = el('div'), name = project.label, choices = [];
    body.append(el('p', '', t('memory.folder.mergeText', { name, count: preview.count })));
    if (preview.sealed) body.append(el('p', '', t('memory.folder.sealed', { count: preview.sealed })));
    if (preview.similar.length) body.append(el('p', '', t('memory.folder.similar', { count: preview.similar.length })));
    for (const pair of preview.similar) {
      const row = el('label', 'field'), select = el('select');
      row.append(el('span', '', t('memory.folder.pair', { here: pair.here.name, hereText: pair.here.description, there: pair.there.name, thereText: pair.there.description, name })));
      for (const [value, key] of [['both', 'memory.folder.keepBoth'], ['here', 'memory.folder.keepOurs'], ['there', 'memory.folder.keepTheirs']]) { const option = el('option', '', t(key, { name })); option.value = value; select.append(option); }
      row.append(select);
      body.append(row);
      choices.push({ pair, select });
    }
    const foot = el('div', 'confirm-foot'), go = el('button', 'primary', t('memory.folder.mergeDo'));
    foot.append(go);
    const modal = buildModal({ title: t('memory.folder.mergeTitle', { name }), body, foot });
    asked = modal.close;
    go.onclick = async () => {
      // One note can stand in several pairs: what is kept in one of them is not thrown away by another.
      const kept = new Set(choices.flatMap(({ pair, select }) => ['here', 'there'].filter(side => select.value === side || select.value === 'both').map(side => side + ' ' + pair[side].id)));
      const drop = choices.filter(({ select }) => select.value !== 'both').map(({ pair, select }) => { const side = select.value === 'here' ? 'there' : 'here'; return { side, id: pair[side].id, pair }; }).filter(row => !kept.has(row.side + ' ' + row.id));
      const done = await act('merge', at, { project: project.key, drop }, go);
      if (done?.changed) { modal.close(); return void merge(project, at); }   // what was shown is not true any more: asked again, with what is there now
      if (!done) return;
      modal.close();
      toast(t('memory.folder.merged', { name, count: done.moved }) + held(done.left), done.left ? '' : 'ok');
      await refresh({ again: true });
    };
  }
  async function separate(at) {
    if (gone(at)) return;
    const fresh = await api('/api/memory/folder?' + new URLSearchParams(at)).catch(() => null);
    if (!fresh || !stillAt(at)) return;
    const name = fresh.project.label, body = el('div'), foot = el('div', 'confirm-foot');
    if (fresh.noted) body.append(el('p', '', t('memory.folder.notedHere', { count: fresh.noted })));
    if (fresh.tied) body.append(el('p', '', t('memory.folder.tied', { name, count: fresh.tied })));
    if (fresh.sealed) body.append(el('p', '', t('memory.folder.sealed', { count: fresh.sealed })));
    body.append(el('p', '', t('memory.folder.alreadyRead', { name })));
    const modal = buildModal({ title: t('memory.folder.separateTitle', { name }), body, foot });
    asked = modal.close;
    const choice = (key, take, className) => {
      const node = el('button', className, t(key, { name }));
      node.onclick = async () => {
        const done = await act('separate', at, { take }, node);
        if (!done) return;
        modal.close();
        toast(t('memory.folder.separated', { name }) + held(done.left), done.left ? '' : 'ok');
        await refresh({ again: true });
      };
      return node;
    };
    if (fresh.noted || fresh.sealed) foot.append(choice('memory.folder.leave', false, ''), choice('memory.folder.take', true, 'primary'));
    else foot.append(choice('memory.folder.separate', false, 'primary'));
  }
  // A message goes out: whoever did not answer wants it as it is.
  function sent() {
    if (!view || !ONCE.has(view.hint)) return;
    void dismiss(null);
  }
  return Object.freeze({ refresh, sent, panel });
}
