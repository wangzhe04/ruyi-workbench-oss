'use strict';

// What is dropped on the page (v0.9-S3). Files become attachments. A folder becomes the folder of a thread; dropped on the talk of the steward it is named in his box.
// The browser never gives the path of a dropped folder (webkitGetAsEntry: its name and what is in it). So its name and the first fifty names in it go to the server as a fingerprint,
// which looks for the real folder where folders are known or usual.
// Who is meant is settled where and when it is let go, and travels along to the end: reading the folder, finding it and asking take a while, and another thread can be open by then.
import { t } from './i18n.js';
import { el, toast } from './util.js';
import { sessionHeadTitle } from './thread-facts.js';

const DROP_CHILDREN_CAP = 50;
// Names only; XSS-safe by construction. readEntries yields in batches, until it gives [].
function readDirEntryChildren(dirEntry) {
  return new Promise(resolve => {
    const reader = dirEntry.createReader(), names = [], enough = () => resolve(names.slice(0, DROP_CHILDREN_CAP));
    const readBatch = () => reader.readEntries(entries => {
      if (!entries.length || names.length >= DROP_CHILDREN_CAP) { enough(); return; }
      for (const entry of entries) names.push(entry.name);
      readBatch();
    }, enough);
    readBatch();
  });
}

// shell(): the domain of the steward (its drawer and its composer). openThread(): the thread that stands on the screen, '' when there is none.
export function createPageDrop({ api, state, apiErrText, buildModal, setWorkspace, pickWorkspace, secondFolder, uploadFiles, shell, openThread, documentRef = globalThis.document }) {
  const $ = id => documentRef.getElementById(id);
  const inSight = () => String(state.openingThread?.id || openThread() || '');   // the name on the page, also while the thread is still being read
  // → { attach, steward } or { attach, thread }; thread '': the new task, or a page without a thread.
  function meant(target) {
    if (documentRef.documentElement.getAttribute('data-shell-mode') !== 'steward' || target?.closest?.('.app-shell')) return { attach: uploadFiles, thread: inSight() };
    const { drawer, composer } = shell();
    if (target?.closest?.('#stewardDrawer')) return { attach: drawer.addFiles, thread: String(drawer.currentSessionId() || '') };
    return { attach: composer.addFiles, steward: true };
  }
  const nameOf = id => sessionHeadTitle(state.displayTitles, (state.sessions || []).find(row => row?.id === id) || { id }, t('promptQueue.thread.unknown'));
  const gone = who => !who.thread && inSight() !== '';   // dropped where no thread was, and now there is one: it is not meant

  async function use(who, name, dir, options = {}) {
    if (who.steward) {
      const box = $('stewardComposerInput'); if (!box) return;
      box.value += (box.value && !/\s$/.test(box.value) ? '\n' : '') + dir;
      box.dispatchEvent(new Event('input', { bubbles: true })); box.focus({ preventScroll: true });
      return;
    }
    if (gone(who)) { toast(t('workspace.switch.targetChanged'), 'err'); return; }
    if (who.thread && state.openingThread?.id === who.thread) await state.openingThread.done;   // what is being read still has the folder of before
    const done = await setWorkspace(dir, { ...options, ...(who.thread ? { thread: who.thread } : {}) });
    if (done?.ok && who.thread && who.thread !== inSight()) toast(t('secondFolder.addedThere', { name, thread: nameOf(who.thread) }), 'ok');   // for the open one setWorkspace says it
  }
  // One that fits, or only one that is nearly certain (0.95): asked about. Of a folder and its copy the person says which.
  async function resolveFolder(name, children, who) {
    let found;
    try { found = await api('/api/workspace/resolve', { method: 'POST', body: JSON.stringify({ name, children }) }); }
    catch (error) { toast(t('toast.locateFolderFail', { p1: apiErrText(error) }), 'err'); return; }
    const matches = Array.isArray(found?.matches) ? found.matches : [];
    if (!matches.length) {
      toast(t('toast.dragPathLost', { p1: name }), 'err');
      // A folder deep down cannot be found by its names: the list where its path can be pasted comes to hand. It is the list of the thread that the workbench has open.
      if (!who.steward && !state.openingThread && who.thread === String(state.currentSession?.id || '') && who.thread === inSight()) { flash(); pickWorkspace(); }
      return;
    }
    if (matches.length > 1 && !(matches[0].score >= 0.95 && matches[1].score < 0.95)) { choose(name, matches, who); return; }
    if (who.steward) void use(who, name, matches[0].path); else confirm(name, matches[0].path, who);
  }
  function flash() {
    const button = $('workspacePicker'); if (!button) return;
    button.classList.add('wp-flash'); setTimeout(() => button.classList.remove('wp-flash'), 2400);
  }
  const foot = (...buttons) => { const row = el('div'); row.style.cssText = 'display:flex;gap:8px'; row.append(...buttons); return row; };
  function confirm(name, dir, who) {
    if (gone(who)) { toast(t('workspace.switch.targetChanged'), 'err'); return; }
    const body = el('div', 'ws-confirm'), other = who.thread && who.thread !== inSight();
    body.append(el('p', 'ws-confirm-q', other ? t('workspace.switchConfirmThread', { name: String(name), thread: nameOf(who.thread) }) : t('workspace.switchConfirmQuestion', { name: String(name) })),
      el('code', 'ws-confirm-path', dir));   // textContent via el → XSS-safe
    const label = el('label', 'ws-confirm-def'), always = el('input'); always.type = 'checkbox';
    label.append(always, documentRef.createTextNode(t('workspace.setDefault'))); body.append(label);
    const cancel = el('button', '', t('common.cancel')), go = el('button', 'primary', t('workspace.switchBtn'));
    const modal = buildModal(t('workspace.switchTitle'), body, foot(cancel, go));
    cancel.onclick = () => modal.close();
    go.onclick = () => { modal.close(); return use(who, name, dir, { alsoDefault: always.checked }); };
  }
  function choose(name, matches, who) {
    const body = el('div', 'ws-confirm'), list = el('div', 'ws-match-list'), cancel = el('button', '', t('common.cancel'));
    body.append(el('p', 'ws-confirm-q', t('workspace.multipleMatches', { name: String(name) })), list);
    const modal = buildModal(t('workspace.chooseTitle'), body, foot(cancel));
    for (const match of matches) {
      const item = el('button', 'ws-match-item');
      item.append(el('code', 'ws-match-path', match.path), el('span', 'ws-match-score', t('common.relevance') + Math.round(match.score * 100) + '%'));
      item.onclick = () => { modal.close(); return use(who, name, match.path); };
      list.append(item);
    }
    cancel.onclick = () => modal.close();
  }

  // Files and folders of one drop go their own ways. Without the entry API all of it is files.
  return async function drop(event) {
    const who = meant(event.target);
    const entries = [...(event.dataTransfer?.items || [])].map(item => ({ item, entry: item.webkitGetAsEntry?.() })).filter(pair => pair.entry);
    if (!entries.length) { if (event.dataTransfer?.files?.length) void who.attach([...event.dataTransfer.files]); return; }
    const files = entries.filter(({ entry }) => entry.isFile), folders = entries.map(({ entry }) => entry).filter(entry => entry.isDirectory);
    // 先同步取 File，让托盘在用户下一次按发送前标记上传中；老宿主保留条目回退。
    if (files.length) {
      const now = files.map(({ item }) => item.getAsFile?.());
      const late = files.map(({ entry }, i) => now[i] || Object.assign(new Promise(done => entry.file(done, () => done(null))), { name: entry.name }));
      if (!who.steward || now.every(Boolean)) void who.attach(late);   // the tray of a thread keeps a place for each at once
      else void Promise.all(late).then(all => who.attach(all.filter(Boolean)));
    }
    if (folders.length > 1 && !who.steward) return secondFolder.add(true, who.thread);
    for (const folder of folders) await resolveFolder(folder.name, await readDirEntryChildren(folder), who);
  };
}
