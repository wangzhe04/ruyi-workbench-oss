'use strict';

// second-folder.js: the folders of a thread, in one line under the input box, on the start page and in both looks: the one it works in, those that were
// added, each with a way to take it away, and one button for more. They are picked in the window of Windows that Ruyi opens itself (server 13ca): the page
// never sends a path that is new, and more rights always go through that window; taking rights away needs one press.
// What the line says is asked again whenever it can have changed: the thread's own folder or its engine, on whatever page or by the steward, the end of a
// turn, the settings.
import { api, apiErrorInfo } from './net.js';
import { el, fileBasename, toast, pathMiddleEllipsis, CONFIG_CHANGED_EVENT } from './util.js';
import { claudeCodeHidden } from './claude-code-use.js';
import { apiErrorSentence } from './api-error-i18n.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { state } from './state.js';
import { popover } from './popover.js';
import { choicesMade, chooseForTask, keepChoices, ownPlace, taskChoices, choosing, NEW_TASK } from './new-task.js';

export function createSecondFolder({ host, apiErrText = error => String(error?.message || error || ''), isClaude = () => false,
  pickWorkspace = () => {}, newSession = async () => null, making = () => null, removeSession = async () => {}, moved = () => {}, report = messages => toast(messages.join('\n'), 'err') } = {}) {
  let shown = '', folders = [], drawn = '', seq = 0, picking = false, asked = null, timer = 0, held = '';   // asked: closes the open explanation. held: the button that has the keyboard
  const here = () => state.currentSession?.id || '';
  const warnClaude = () => !claudeCodeHidden() || isClaude();
  const say = view => {
    if (view.held) return t('secondFolder.insideRead', { name: view.name }) + (view.open ? ' ' + t('secondFolder.insideClaude') : '');   // open: its last Claude Code did not take up the check
    if (['gone', 'moved', 'own', 'inside'].includes(view.state)) return t('secondFolder.' + view.state, { name: view.name });
    if (view.state !== 'ok') return t(view.off ? 'secondFolder.readOff' : 'secondFolder.closed', { name: view.name });
    return t(view.edit ? 'secondFolder.edit' : view.off ? 'secondFolder.writeOff' : 'secondFolder.read', { name: view.name });
  };
  const button = (key, run, className = 'steward-drawer-link') => {
    const node = el('button', className, t(key));
    node.type = 'button';
    node.onclick = () => run(node);
    return node;
  };

  async function refresh() {
    const id = here(), mine = ++seq;
    if (id !== shown) { shown = id; asked?.(); draw([]); }
    else draw(folders);
    if (!id) return draw(taskChoices()?.folders || []);
    let answer = null;
    try { answer = await api('/api/session/second-folder?' + new URLSearchParams({ sessionId: id })); } catch { return; /* what stands there stays */ }
    if (mine === seq && here() === id) draw(answer.folders || (answer.folder ? [answer.folder] : []));
  }
  // Several signs of one change come close together.
  const soon = () => { timer ||= setTimeout(() => { timer = 0; void refresh(); }, 150); };
  // Everything is about the thread it was pressed for; its answer is only shown if that thread is still open.
  async function act(action, view, node, id = here()) {
    if (!id) {
      const owner = chooseForTask(); if (!owner) return null;
      held = holds();
      const work = editing.then(() => editDraft(owner, action, view, node));
      editing = work.catch(() => null);
      choosing(NEW_TASK, work.then(answer => answer && !answer.refused?.length));
      return work;
    }
    held = holds();   // a button that cannot be pressed loses the keyboard
    if (node) node.disabled = true;
    try {
      const answer = await api('/api/session/second-folder', { method: 'POST', body: JSON.stringify({ sessionId: id, action, path: view?.path }) });
      if (here() === id) {
        if (answer.cwd) { state.currentSession.cwd = answer.cwd; moved(); }
        seq++; draw(answer.folders || (answer.folder ? [answer.folder] : []));
        if (action === 'remove') toast(t('secondFolder.removed', { name: view.name }));
      }
      return answer;
    } catch (error) {
      const { code, params } = apiErrorInfo(error), path = action === 'add' && params?.path;
      if (path) report([path + ' · ' + apiErrText(error)]);
      else toast(apiErrText(error), 'err');
      soon();   // another page can have taken it away meanwhile
      return action === 'add' && String(code).startsWith('second_folder.') ? { cancelled: true } : null;   // the service said no: nothing was added. null: nobody knows
    } finally {
      if (node) { node.disabled = false; if (held && document.activeElement === document.body && node.isConnected) node.focus(); }
      held = '';
    }
  }
  // Each successful change replaces the handle. Two quick removals must use successive handles.
  let editing = Promise.resolve();
  async function editDraft(task, action, view, node) {
    if (node) node.disabled = true;
    const { draft, cwd } = task;
    try {
      const answer = await api('/api/session/second-folder', { method: 'POST', body: JSON.stringify({ action, path: view?.path, draft: draft || '', cwd: cwd || (state.chosenWorkspace === state.config?.defaultWorkspace && state.chosenWorkspace) || '' }) });
      if (answer.cancelled || !answer.draft) return answer.cancelled ? null : answer;
      Object.assign(task, { draft: answer.draft, folders: answer.folders, ...(answer.cwd && cwd === task.cwd ? { cwd: answer.cwd } : {}) }); keepChoices();
      if (taskChoices() !== task) return answer;
      draw(task.folders); if (answer.cwd) moved();
      if (action === 'remove') toast(t('secondFolder.removed', { name: view.name }));
      return answer;
    } catch (error) {
      const { params } = apiErrorInfo(error);
      if (params?.expired) { delete task.draft; delete task.folders; keepChoices(); if (taskChoices() === task) draw([]); }
      report([[params.path, apiErrText(error)].filter(Boolean).join(' · ')]);
      return null;
    }
    finally { if (node) { node.disabled = false; if (held && document.activeElement === document.body && node.isConnected) node.focus(); } held = ''; }
  }

  // The thread was made for the folders, and there are none: it goes again, unless the person wrote or chose something for it meanwhile.
  async function dropUnused({ id, updatedAt }, choices) {
    const untouched = () => here() === id && choicesMade() === choices && empty() && !state.attachments?.length && !state.uploading && !document.getElementById('promptInput')?.value.trim();
    if (!untouched()) return;
    const { session } = await api('/api/sessions/' + encodeURIComponent(id) + '?view=transcript');
    if (session?.updatedAt === updatedAt && !session.messages?.length && !ownPlace(session) && untouched()) await removeSession(id, { resting: true, turnSeq: 0 });
  }
  // thread: the one they were dropped on. Left out, the one whose name is on the page.
  async function add(dropped = false, thread = String(state.openingThread?.id || here())) {
    if (picking) { toast(t('error.code.secondFolderWindowOpen')); return; }
    picking = true;
    let unused = null, choices = 0;
    try {
      if (!thread && (!taskChoices() || making())) {
        const shared = Boolean(making()); choices = choicesMade(); const made = await newSession();   // shared: something else has asked for it already, a model perhaps, and needs it with or without folders
        if (!made || here() !== made.id) return;
        thread = made.id; if (!shared) unused = made;
      }
      const id = thread, { title, displayTitle } = [state.currentSession, ...(state.sessions || [])].find(row => row?.id === id) || {};
      toast(t(dropped ? 'secondFolder.drop' : 'workspace.picker.opening'));
      const answer = await act('add', null, null, id);
      if (unused && answer && !answer.cwd && !answer.added?.length) await dropUnused(unused, choices).catch(() => {});   // no answer: there can be a folder
      if (!answer || answer.cancelled) return;
      const selected = (answer.folders || []).filter(view => answer.added?.includes(view.path));
      const names = [...(answer.cwd ? [fileBasename(answer.cwd)] : []), ...selected.map(view => view.name)];
      if (names.length && here() !== id) toast(t('secondFolder.addedThere', { name: names.join(', '), thread: displayTitle || title || '' }), 'ok');
      else if (names.length) toast(t('secondFolder.added', { n: names.length }) + (selected.length && isClaude() ? ' ' + t('secondFolder.nextMessage') : ''), 'ok');
      const messages = (answer.refused || []).map(item => item.path + ' · ' + apiErrorSentence({ code: 'second_folder.' + item.code, params: { folder: item.folder } }, t));
      for (const view of answer.folders || []) {
        if (view.within && (selected.includes(view) || answer.added?.includes(view.within))) messages.push(view.name + ' · ' + t('secondFolder.within', { folder: view.within }));
      }
      if (messages.length) report(messages);
    } catch (error) { toast(apiErrText(error), 'err'); }
    finally { picking = false; }
  }

  const holds = () => (host?.contains(document.activeElement) ? document.activeElement.dataset.folderAction || '' : '');
  const empty = () => !state.streaming && !state.currentSession?.turnSeq && !state.currentSession?.messages?.length;
  function draw(list) {
    const cwd = state.currentSession?.cwd || taskChoices()?.cwd || state.config?.defaultWorkspace || '';
    const now = JSON.stringify([here(), cwd, list, t('secondFolder.add')]);
    folders = list;
    if (host?.firstChild) host.firstChild.disabled = Boolean(state.streaming);   // a turn that begins or ends draws nothing anew: the explanation would close under the hand
    if (!host || now === drawn) return;
    drawn = now;
    asked?.();
    const focus = holds() || (document.activeElement === document.body ? held : '');
    const rows = () => [...host.querySelectorAll('.folder-extra')], sameAt = rows().findIndex(row => [...row.children].some(node => node.dataset.folderAction === focus));
    host.replaceChildren();
    host.hidden = state.currentSession?.kind === 'steward';
    host.setAttribute('aria-label', t('secondFolder.group'));
    const own = button('secondFolder.work', pickWorkspace, 'folder-work current');
    own.title = cwd;
    own.dataset.folderAction = 'work';
    own.setAttribute('aria-haspopup', 'true');
    own.setAttribute('aria-current', 'true');
    own.setAttribute('aria-label', [t('secondFolder.work'), cwd].filter(Boolean).join(' · '));
    own.replaceChildren(icon('folder', 14), el('span', 'folder-label', fileBasename(cwd) || cwd || t('secondFolder.work')));
    own.disabled = Boolean(state.streaming);
    host.append(own);
    for (const view of list) {
      const chip = el('span', 'folder-extra');
      const open = button('secondFolder.more', anchor => details(anchor, view), 'folder-name');
      open.dataset.folderAction = 'open:' + view.path;
      open.title = view.path;
      open.setAttribute('aria-haspopup', 'true');
      open.setAttribute('aria-label', [view.path, say(view), t('secondFolder.more')].join(' · '));
      open.replaceChildren(el('span', 'folder-label', view.name));
      const status = view.state === 'ok' ? (view.edit ? '' : view.off ? 'secondFolder.offChip' : 'secondFolder.readChip')
        : view.held ? 'secondFolder.readChip' : 'secondFolder.inactive';
      if (status) open.append(el('span', 'folder-status', t(status)));
      const remove = button('secondFolder.remove', node => act('remove', view, node), 'folder-remove');
      remove.replaceChildren(icon('close', 12));
      remove.dataset.folderAction = 'remove:' + view.path;
      remove.title = t('secondFolder.remove') + ' · ' + view.path;
      remove.setAttribute('aria-label', remove.title);
      chip.append(open, remove);
      host.append(chip);
      if (view.held) host.append(el('span', 'folder-caution', say(view)));
    }
    const plus = button('secondFolder.add', () => add(), 'folder-add');
    plus.dataset.folderAction = 'add';
    host.append(plus);
    // The keyboard stays where it was. The folder is gone: on the same button of the next one, or of the one before it.
    if (!focus) return;
    const next = rows()[Math.min(sameAt, rows().length - 1)], same = [...host.querySelectorAll('button')].find(node => node.dataset.folderAction === focus);
    (same || next?.querySelector(focus.startsWith('remove:') ? '.folder-remove' : '.folder-name') || plus).focus();
  }

  function details(anchor, view) {
    popover(anchor, close => {
      const box = el('div', 'wp-pop'), foot = el('div', 'workflow-editor-foot');
      asked = () => { if (box.isConnected) close(); };
      const words = key => el('div', 'wp-fav-empty', t(key));
      box.append(el('div', 'wp-fav-title', view.name), pathMiddleEllipsis(view.path, 'wp-fav-path'),
        el('div', 'wp-fav-empty', say(view)));
      if (view.within) box.append(el('div', 'wp-fav-empty', t('secondFolder.within', { folder: view.within })));
      if (view.state === 'ok') box.append(words(view.edit ? 'secondFolder.meansEdit' : view.off ? 'secondFolder.meansOff' : 'secondFolder.meansRead'),
        words('secondFolder.commands'), words(view.edit ? 'secondFolder.undo' : 'secondFolder.undoRead'),
        ...(warnClaude() ? [words('secondFolder.claudeBeside')] : []), words('secondFolder.stays'));
      const does = (key, run) => button(key, () => { close(); void run(); }, 'mini');
      if (view.edit) {
        if (empty()) foot.append(does('secondFolder.promote', () => act('working', view)));
        foot.append(does('secondFolder.makeReadOnly', () => act('read_only', view)));
      } else if (view.state === 'ok' && !view.off) foot.append(does('secondFolder.allowEdit', () => add()));
      else if (['moved', 'gone'].includes(view.state)) foot.append(does('secondFolder.pickAgain', () => add()));
      foot.append(does('secondFolder.remove', () => act('remove', view)));
      box.append(foot);
      return box;
    }, { placement: 'bottom-start', onOpen: node => node.querySelector('button')?.focus() });
  }

  function choice(close) {
    return [button('secondFolder.menu', () => { close(); void add(); }, 'wp-pop-go')];
  }
  function menuItem(close) {
    const node = el('button', 'cm-item');
    node.type = 'button';
    node.append(icon('folder', 16), document.createTextNode(t('secondFolder.menu')));
    node.onclick = () => { close(); void add(); };
    return node;
  }
  for (const name of ['ruyi:thread-shown', 'ruyi:thread-gone', 'ruyi:task-folders-expired']) globalThis.document?.addEventListener(name, () => void refresh());
  // Another page can have changed it, or the folder is gone: asked again when the person comes back to this page.
  globalThis.document?.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  globalThis.document?.addEventListener(CONFIG_CHANGED_EVENT, soon);
  globalThis.addEventListener?.('i18n:change', () => draw(folders));
  // thread.state: the head of a thread was changed, by whomever, or a turn began or ended. config.written: the settings were saved, on
  // whatever page (both server 13r).
  const follow = events => { events.on('thread.state', data => { if (data?.sessionId === here()) soon(); }); events.on('config.written', soon); };
  return Object.freeze({ refresh, soon, follow, menuItem, choice, add });
}
