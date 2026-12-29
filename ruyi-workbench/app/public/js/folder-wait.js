// A command and somebody else wrote the same file (plan 171), and what one of them wrote may be gone. `folderNote` is made in 06g. The thread of
// the command says so above the result of the tool, and the card opens; whoever stored the file gets a line of its own in the conversation.
// beside: two commands ran at the same time, and nobody can say which of them changed these files. undo: nothing is gone, the undo in the other thread has it.
function namesOf(note, t) {
  const files = Array.isArray(note?.files) ? note.files.map(String).slice(0, 5) : [];
  return files.length ? files.join(t('common.listSeparator')) + (note.more > 0 ? t('tool.folderNote.more', { count: Number(note.more) }) : '') : '';
}
export function folderNoteLine(note, { el, t }) {
  const names = namesOf(note, t);
  if (!names) return null;
  return el('div', 'narrative-state-note', '⚠ ' + t(note.beside ? 'tool.folderNote.beside' : note.byThis ? note.undo ? 'tool.folderNote.byThisUndo' : 'tool.folderNote.byThis' : 'tool.folderNote.byOther', { files: names }));
}
export function showFolderNote(host, result, { el, t }) {
  let note = result?.folderNote;
  if (typeof result === 'string' && result.includes('"folderNote"')) try { note = JSON.parse(result).folderNote; } catch { /* not a whole result */ }
  const line = folderNoteLine(note, { el, t });
  if (!line) return;
  // The card is put together after this call.
  Promise.resolve().then(() => {
    const card = host.closest?.('details.tool-card'), box = card && host.parentElement;
    if (!box || card.querySelector('[data-folder-note]')) return;
    line.dataset.folderNote = '1'; box.before(line);
    if (!note.beside) card.open = true;   // nothing is lost; the card of the turn marks the files too
  });
}
// Under the changed files of a turn: that commands cannot be taken back, or why nothing is offered because another thread wrote in the folder at the
// same time, and which files are left out because another thread stored them (02 noteOthersInFolder). A thread with two folders hears which one, and
// which one could not be recorded completely before the work began. What changed without a sign that this turn did it is on the list with a button of its own.
export function undoLimits(summary, { el, t }) {
  const folders = names => (Array.isArray(names) ? names : []).map(String).join(t('common.listSeparator')), withheld = folders(summary.withheldIn), partly = folders(summary.notRecorded);
  const others = namesOf(summary.notOurs, t), unclear = namesOf(summary.unclear, t), why = summary.withheld === 'shared_folder' ? 'changes.sharedFolder' : summary.commands > 0 ? 'changes.commandNotRevertible' : '';
  return [...(withheld ? [el('div', 'turn-summary-warn', '⚠ ' + t('changes.sharedIn', { folders: withheld }))] : why ? [el('div', 'turn-summary-warn', '⚠ ' + t(why))] : []),
    ...(Array.isArray(summary.filesChanged) ? summary.filesChanged : []).filter(file => file?.editOnly).map(file => {
      const line = el('div', 'turn-summary-warn', t(file.partlyReverted ? 'changes.revert.editOnlyDone' : 'changes.revert.editOnly', { files: file.path }));
      if (line.dataset) line.dataset.editOnly = file.path;
      return line;
    }),
    ...(partly ? [el('div', 'turn-summary-warn', t('changes.notRecorded', { folders: partly }))] : []),
    ...(unclear ? [el('div', 'turn-summary-warn', t('changes.unclear', { files: unclear }))] : []),
    ...(others ? [el('div', 'turn-summary-warn', t('changes.notOurs', { files: others }))] : [])];
}
// What a thread can do while another one holds its folder (3.4): look at the holder, answer it, work beside it, or go to another
// folder with the same sentence.
// The sentence is made in turn-activity.js; this puts the buttons next to it, in the line above the input box.
export function createFolderWait({ api, apiErrText, apiErrorInfo, el, t, toast, openSession, waitingId, moved }) {
  const button = (cls, label, act) => {
    const node = el('button', cls, label); node.type = 'button';
    node.onclick = async () => { node.disabled = true; try { await act(); } catch (error) { toast(apiErrText(error), 'err'); } finally { node.disabled = false; } };
    return node;
  };
  async function together(sessionId) {
    const done = await api('/api/steward/arbiter/together', { method: 'POST', body: JSON.stringify({ sessionId }) });
    if (!done.together) toast(t('folderWait.goesOn'));
  }
  // A copy of a big repository takes minutes. The line says so until the answer is there; `paint` leaves it alone meanwhile.
  async function busy(acts, work) {
    const before = [...acts.childNodes];
    acts.dataset.busy = '1'; acts.replaceChildren(el('span', 'ta-ask', t('folderWait.making')));
    try { return await work(); } finally { delete acts.dataset.busy; acts.replaceChildren(...before); }
  }
  // The question that the server has first (files without a commit), or another way if git cannot make a copy, take the place of the buttons.
  async function elsewhere(acts, sessionId, options = {}) {
    let done;
    try { done = await busy(acts, () => api('/api/steward/arbiter/elsewhere', { method: 'POST', body: JSON.stringify({ sessionId, ...options }) })); }
    catch (error) {
      const code = apiErrorInfo(error).code, open = code === 'thread.copy_uncommitted';
      if (!open && !['thread.copy_failed', 'thread.copy_no_commit', 'thread.folder_limited_inside'].includes(code) || !acts.isConnected) throw error;
      const before = [...acts.childNodes];
      acts.replaceChildren(el('span', 'ta-ask', apiErrText(error)),
        button('mini', t(open ? 'folderWait.openAnyway' : 'folderWait.emptyFolder'), () => elsewhere(acts, sessionId, open ? { uncommitted: true } : { empty: true })),
        button('mini', t('folderWait.keepWaiting'), () => acts.replaceChildren(...before)));
      return;
    }
    if (!done.moved) { if (done.reason !== 'stopped') toast(t(done.reason === 'being_made' ? 'folderWait.making' : 'folderWait.goesOn')); return; }
    toast(t(done.kind === 'copy' ? 'folderWait.inCopy' : 'folderWait.inEmpty', { folder: done.cwd, branch: done.branch }));
    if (done.secondFolderLost) toast(t('secondFolder.leftBehind', { name: done.secondFolderLost }), 'err');
    await moved(done, sessionId);
  }
  function choices(acts, sessionId, holder) {
    const more = el('details', 'ta-more'), summary = el('summary', 'mini', '…'), list = el('div', 'ta-menu');
    summary.title = t('folderWait.more'); summary.setAttribute('aria-label', t('folderWait.more'));
    more.onkeydown = event => { if (event.key === 'Escape' && more.open) { event.stopPropagation(); more.open = false; summary.focus(); } };
    list.append(button('mini', t('folderWait.together'), () => together(sessionId)), el('p', 'ta-cost', t('folderWait.togetherCost')));
    more.append(summary, list);
    const away = button('mini', t('folderWait.elsewhere'), () => elsewhere(acts, sessionId)); away.title = t('folderWait.elsewhereHint');
    return [...(holder.asks ? [button('mini', t('folderWait.answer'), () => openSession(holder.sessionId))] : []), ...(holder.stays ? [] : [away]), more];
  }
  // Called with every drawing of the line, once a second: what stands there already stays, an open menu too.
  // holder.look: one step waits, not the whole turn. The name can be clicked; there is nothing to choose.
  return function paint(bar, holder) {
    const text = bar.querySelector('.ta-text'), sessionId = waitingId(), old = bar.querySelector('.ta-acts'), chooses = holder && !holder.look;
    const signature = chooses ? JSON.stringify([sessionId, holder.sessionId, holder.name, holder.asks, holder.stays]) : '';
    if (holder?.sessionId && text && !text.querySelector('button')) {
      const sentence = text.textContent, at = sentence.indexOf(holder.name);
      const link = button('ta-holder', holder.name, () => openSession(holder.sessionId)); link.title = t('folderWait.look');
      if (at >= 0) text.replaceChildren(sentence.slice(0, at), link, sentence.slice(at + holder.name.length));
    }
    if ((old?.dataset.signature || '') === signature || chooses && old?.dataset.busy && old.dataset.waits === sessionId) return;
    old?.remove();
    if (!chooses) return;
    const acts = el('span', 'ta-acts'); acts.dataset.signature = signature; acts.dataset.waits = sessionId;
    acts.append(...choices(acts, sessionId, holder));
    bar.append(acts);
  };
}
