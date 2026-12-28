// The message box of the steward's column (155, 3.2): words of the person to the thread it shows. They go the same way as
// those of the workbench (thread-say.js), and the draft is the same one: what was begun here goes on there, with its files.
//
//   id()      the thread in the column, asked anew every time        title()  its name, for a message about it later
//   note()    a line for the person        fail(error)  the line for what went wrong
//   after()   the thread is read again once something was said
//
// The column can go to another thread at any moment. So a sentence, its files and a file dialog keep the thread they were
// begun for: after a wait nothing here asks which thread is on the screen, except to decide whether a line may be shown.
//
// The workbench hands in its own drafts and its own attachment tray (app.js, `connect`). Until then the words are kept here.
import { t } from './i18n.js';
import { autoGrow, el, growTyped, toast } from './util.js';
import { icon } from './icons.js';
import { apiErrText } from './net.js';
import { sayToThread } from './thread-say.js';

const SAID = Object.freeze({
  answer: 'stewardShell.drawer.relayAnswered',
  steer: 'stewardShell.drawer.steered',
  turn: 'stewardShell.drawer.sent',
});

export function createThreadComposer({ byId, id, title = () => '', note, fail, after }) {
  const own = new Map();
  let drafts = { draftOf: sid => own.get(sid) || '', write: (sid, text) => { own.set(sid, text); }, sending: () => {}, seen: () => {}, begun: () => 0, gone: (sid, { text }) => { if ((own.get(sid) || '').trim() === text) own.delete(sid); }, onChange: () => {} };
  let tray = null, prepare = async () => {}, filesGone = () => {}, explain = apiErrText;
  let shown = '', touched = false, rested = false, lastKey = 0, askBegun = 0, picking = '';   // what the box was last filled with, whether a key was pressed since and when; the thread a file dialog is open for
  const sending = new Set();           // threads with a sentence on its way
  const box = () => byId('stewardDrawerInput');
  // What this box itself writes is not read back into it: that would move the caret and eat a space at the start.
  let writing = false;
  function keep(sid, text, typing) { writing = true; try { drafts.write(sid, text, typing); } finally { writing = false; } }
  function fill(text) { const input = box(); if (input && input.value !== text) { input.value = text; autoGrow(input); } shown = input ? input.value : ''; }

  // The box shows the draft of the thread the column shows, none without one.
  function show(sid) {
    touched = false;
    fill(sid ? drafts.draftOf(sid) : '');
    tray?.render();
  }
  // The column goes to another thread. Typed words are in the draft already; only what was put into the box without a key is not.
  function leave(sid) {
    if (sid && box() && box().value !== shown) keep(sid, box().value);
    show('');
  }
  const add = (sid, text) => {
    const had = sid === id() && box() ? box().value : drafts.draftOf(sid);
    drafts.write(sid, had + (had ? '\n' : '') + text);
    if (sid === id()) fill(drafts.draftOf(sid));
  };

  // True when the words have arrived. Refused words stay where they are. `typed` is false for the words of a button; `begun` is
  // when the sentence was begun (thread-say.js), here for the words of the answer box.
  async function say(text, { files = [], work, sid = id(), name = title(), typed = true, begun = askBegun } = {}) {
    const message = String(text || '').trim(), here = () => sid === id();
    if (!sid || !message && !files.length) return false;
    try {
      const said = await sayToThread({ sessionId: sid, message, workRef: work, attachments: files, whenIdle: 'run', ...(typed ? { begun } : {}) });
      if (said.queued) drafts.queued?.(sid, said.queueId, { attachments: files, work });
      if (here()) note(said.said ?? t(SAID[said.channel] || SAID.turn));
      return true;
    } catch (error) {
      if (here()) fail(error); else toast(t(typed ? 'chat.notSentElsewhere' : 'chat.buttonNotSentElsewhere', { title: name, reason: explain(error) }), 'err');
      return false;
    }
  }
  async function submit() {
    const sid = id(), name = title(), text = String(box()?.value || '').trim(), files = tray ? tray.list(sid) : [];
    if (!sid || sending.has(sid) || !text && !files.length) return;
    if (tray?.uploading(sid)) { note(t('toast.uploadInProgress')); return; }
    keep(sid, box().value);
    const begun = drafts.begun(sid);
    const draft = drafts.capture?.(sid, text, files) || { text, attachments: files };
    drafts.sending(sid, draft);
    sending.add(sid);
    let sent = false;
    try {
      await prepare(files, sid, { isCurrent: () => sid === id() });
      sent = await say(text, { files, work: draft.work, sid, name, begun });
    } catch (error) { if (sid === id()) fail(error); else toast(t('chat.notSentElsewhere', { title: name, reason: explain(error) }), 'err'); } finally { sending.delete(sid); }
    if (!sent) return drafts.release?.(sid, draft, true);
    drafts.gone(sid, draft, filesGone);
    if (sid !== id()) return;
    fill(drafts.draftOf(sid));
    await after();
  }

  // Attach button, file picker and tray around the box. steward-drawer.js puts the box and its send button into one row.
  function bind(row) {
    const input = box();
    if (!input || !row || byId('stewardDrawerAttachBtn')) return;
    for (const field of [input, byId('stewardDrawerAskInput')]) for (const name of ['focus', 'input']) field?.addEventListener(name, () => { lastKey = Date.now(); });
    for (const name of ['input', 'keydown', 'pointerdown', 'blur']) input.addEventListener(name, () => { rested = false; });
    byId('stewardDrawerAskInput')?.addEventListener('input', event => { askBegun = event.target.value.trim() ? askBegun || Date.now() : 0; });
    input.addEventListener('input', () => { growTyped(input); touched = true; shown = input.value; keep(id(), input.value, true); });
    input.addEventListener('blur', () => { drafts.save?.(); });
    const pick = el('input'), button = el('button', 'steward-drawer-btn'), files = el('div', 'attachment-tray steward-attach-tray');
    pick.type = 'file'; pick.multiple = true; pick.hidden = true; pick.id = 'stewardDrawerFile';
    pick.onchange = () => { const chosen = [...(pick.files || [])], sid = picking || id(); pick.value = ''; picking = ''; void addFiles(chosen, sid); };
    pick.addEventListener('cancel', () => { picking = ''; });
    button.type = 'button'; button.id = 'stewardDrawerAttachBtn';
    button.dataset.i18nAttr = 'title:composer.attachFile'; button.title = t('composer.attachFile');
    const label = el('span', '', button.title);   // read by a screen reader, like the word of the send button (steward-drawer.css)
    label.dataset.i18n = 'composer.attachFile';
    button.append(icon('paperclip', 13), label);
    button.onclick = () => { picking = id(); pick.click(); };
    files.id = 'stewardDrawerAttachTray';
    row.parentNode.insertBefore(files, row);
    row.prepend(button);
    row.append(pick);
  }
  const addFiles = async (files, sid = id()) => { if (tray && sid && files.length) await tray.add(files, sid); };

  // `trayAt` draws the workbench's tray a second time, for the thread of this box (attachment-tray.js).
  function connect({ drafts: shared, trayAt, filesGone: gone, prepareImages, errText }) {
    if (shared) {
      for (const [sid, text] of own) shared.write(sid, text);
      drafts = shared;
      // Written elsewhere for the thread in this box: words that came back, a wish of the HyperLink window.
      shared.onChange(sid => { if (!writing && sid === id()) fill(drafts.draftOf(sid)); });
    }
    if (trayAt) tray = trayAt({ host: () => byId('stewardDrawerAttachTray'), id });
    filesGone = gone || filesGone; prepare = prepareImages || prepare; explain = errText || explain;
    show(id());
  }
  // `holds`: there is something for this thread, also an old draft. `writes`: somebody is at it right now: words typed since the
  // column came here, a file, or the cursor in a box where something stands or was pressed a moment ago. Neither an old draft
  // nor the cursor that is left in an empty box after a sentence holds the column for ever.
  const holds = () => Boolean(box()?.value || tray?.list(id()).length || writes());
  const writes = () => {
    const ask = byId('stewardDrawerAskInput'), open = ask && !ask.closest('[hidden]') ? ask : null;   // hidden once the question is settled
    if ([box(), open].some(input => input && input === document.activeElement && (input.value || Date.now() - lastKey < 60000))) return true;
    return Boolean(open?.value || box()?.value && (touched || box().value !== shown) || picking && picking === id() || tray?.uploading(id()));
  };
  // The focus comes here because the card above went away, not because somebody wants to write: this does not count as writing, and
  // a box with an old draft in it does not take it (the cursor there would hold the column for ever). False: not taken.
  const rest = () => {
    const input = box();
    if (!input || input.disabled || input.value) return false;
    input.focus({ preventScroll: true }); lastKey = 0;
    return rested = document.activeElement === input;
  };
  // The cursor only stands here since a card went away. Whoever opens another thread may take it.
  const resting = () => rested && document.activeElement === box();
  // The thread was read: words that a reload left on their way are in it, or they come back into the box.
  const seen = (sid, answer) => drafts.seen(sid, answer);
  return Object.freeze({ bind, connect, show, leave, seen, add, say, submit, addFiles, holds, writes, rest, resting });
}
