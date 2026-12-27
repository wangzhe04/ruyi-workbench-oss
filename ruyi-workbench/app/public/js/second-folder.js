'use strict';

// second-folder.js: the second folder of a thread (3.4). One quiet line above the input box as long as the thread has one: which folder, whether the
// thread may change files there, one press to make it read only. "What this means" says the rest, also what it does not hold. The way in is
// the window for the thread's own folder, and the + beside the input box of a narrow page. The folder is picked in the window of Windows that Ruyi opens itself (server 13ca): the page never sends a path, and
// more rights always go through that window; taking rights away needs one press.
// What the line says is asked again whenever it can have changed: the thread's own folder or its engine, on whatever page or by the steward, the end of a
// turn, the settings.
import { api } from './net.js';
import { el, toast, pathMiddleEllipsis, CONFIG_CHANGED_EVENT } from './util.js'; import { claudeCodeHidden } from './claude-code-use.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { state } from './state.js';
import { popover } from './popover.js';

export function createSecondFolder({ host, apiErrText = error => String(error?.message || error || ''), isClaude = () => false } = {}) {
  let shown = '', folder = null, drawn = '', seq = 0, picking = false, asked = null, timer = 0;   // asked: closes the open explanation
  const here = () => state.currentSession?.id || '';
  const say = view => {
    // Said in every thread: a helper of another engine can be Claude Code as well.
    if (view.held) return t('secondFolder.insideRead', { name: view.name }) + (claudeCodeHidden() ? '' : ' ' + t('secondFolder.insideClaude'));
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
    if (id !== shown) { shown = id; asked?.(); draw(null); }
    if (!id) return;
    let answer = null;
    try { answer = await api('/api/session/second-folder?' + new URLSearchParams({ sessionId: id })); } catch { return; /* what stands there stays */ }
    if (mine === seq && here() === id) draw(answer.folder);
  }
  // Several signs of one change come close together.
  const soon = () => { timer ||= setTimeout(() => { timer = 0; void refresh(); }, 150); };
  // Everything is about the thread it was pressed for; its answer is only shown if that thread is still open.
  async function act(action, node) {
    const id = here();
    if (!id) return null;
    if (node) node.disabled = true;
    try {
      const answer = await api('/api/session/second-folder', { method: 'POST', body: JSON.stringify({ sessionId: id, action }) });
      if (here() === id) { seq++; draw(answer.folder); }   // newer than any question that is still under way
      return answer;
    } catch (error) {
      toast(apiErrText(error), 'err');
      return null;
    } finally { if (node) node.disabled = false; }
  }
  async function add() {
    if (!here()) { toast(t('secondFolder.noThread')); return; }
    if (picking) { toast(t('error.code.secondFolderWindowOpen')); return; }
    const { id, title, displayTitle } = state.currentSession;
    picking = true;
    toast(t('workspace.picker.opening'));
    try {
      const answer = await act('add');
      if (!answer?.folder || answer.cancelled) return;
      const name = answer.folder.name;   // the window can be open for a while: another thread may stand there by now
      toast(here() === id ? t('secondFolder.added', { name }) + (isClaude() ? ' ' + t('secondFolder.nextMessage') : '') : t('secondFolder.addedThere', { name, thread: displayTitle || title || '' }), 'ok');
    } finally { picking = false; }
  }

  // The same as before is not drawn again: the button that is just being pressed stays, and so does the open explanation. A new one closes it.
  function draw(view) {
    const now = JSON.stringify([view, t('secondFolder.title')]);
    folder = view;
    if (!host || now === drawn) return;
    drawn = now;
    asked?.();
    host.replaceChildren();
    host.hidden = !view;
    if (!view) return;
    const line = [el('span', '', say(view))];
    if (view.state === 'ok' && view.edit) line.push(button('secondFolder.makeReadOnly', node => act('read_only', node)));
    if (view.state === 'moved') line.push(button('secondFolder.pickAgain', add));
    line.push(view.state === 'ok' ? button('secondFolder.more', details) : button('secondFolder.remove', node => act('remove', node)));
    for (const [i, node] of line.entries()) host.append(...(i ? [document.createTextNode(' '), node] : [node]));
    host.title = view.path;
  }

  // What it means, in short sentences, and the rest of what can be done.
  function details(anchor) {
    const view = folder;
    if (!view) return;
    popover(anchor, close => {
      const box = el('div', 'wp-pop'), foot = el('div', 'workflow-editor-foot');
      asked = () => { if (box.isConnected) close(); };
      const words = key => el('div', 'wp-fav-empty', t(key));
      box.append(el('div', 'wp-fav-title', t('secondFolder.title')), pathMiddleEllipsis(view.path, 'wp-fav-path'),
        words(view.edit ? 'secondFolder.meansEdit' : view.off ? 'secondFolder.meansOff' : 'secondFolder.meansRead'), words('secondFolder.commands'), words(view.edit ? 'secondFolder.undo' : 'secondFolder.undoRead'), ...(claudeCodeHidden() ? [] : [words('secondFolder.claudeBeside')]), words('secondFolder.stays'));
      const does = (key, run) => button(key, () => { close(); void run(); }, 'mini');
      if (view.edit) foot.append(does('secondFolder.makeReadOnly', () => act('read_only')));
      else if (!view.off) foot.append(does('secondFolder.allowEdit', add));
      foot.append(does('secondFolder.other', add), does('secondFolder.remove', () => act('remove')));
      box.append(foot);
      return box;
    }, { placement: 'bottom-start', onOpen: node => node.querySelector('button')?.focus() });
  }

  // The end of the window for the thread's own folder (workspace-preferences.js). Without a thread there is nothing to give it to.
  function choice(close) {
    if (!here()) return [];
    return [el('div', 'wp-fav-title', t('secondFolder.keepOwn')), button(folder ? 'secondFolder.menuOther' : 'secondFolder.menu', () => { close(); void add(); }, 'wp-pop-go')];
  }
  // One row for the menu behind the + of a narrow page.
  function menuItem(close) {
    const node = el('button', 'cm-item');
    node.type = 'button';
    node.append(icon('folder', 16), document.createTextNode(t(folder ? 'secondFolder.menuOther' : 'secondFolder.menu')));
    node.onclick = () => { close(); void add(); };
    return node;
  }
  for (const name of ['ruyi:thread-shown', 'ruyi:thread-gone']) globalThis.document?.addEventListener(name, () => void refresh());
  // Another page can have changed it, or the folder is gone: asked again when the person comes back to this page.
  globalThis.document?.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  globalThis.document?.addEventListener(CONFIG_CHANGED_EVENT, soon);
  globalThis.addEventListener?.('i18n:change', () => draw(folder));
  // thread.state: the head of a thread was changed, by whomever, or a turn began or ended. config.written: the settings were saved, on
  // whatever page (both server 13r).
  const follow = events => { events.on('thread.state', data => { if (data?.sessionId === here()) soon(); }); events.on('config.written', soon); };
  return Object.freeze({ refresh, soon, follow, menuItem, choice });
}
