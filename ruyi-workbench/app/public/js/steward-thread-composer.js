// The message box of the steward's column (155, 3.2): words of the person to the thread it shows. They go the same way as
// those of the workbench (thread-say.js), and the draft is the same one: what was begun here goes on there, with its files.
//
//   id()      the thread in the column, asked anew every time
//   note()    a line for the person        fail(error)  the line for what went wrong
//   after()   the thread is read again once something was said
//
// The workbench hands in its own drafts and its own attachment tray (app.js, `connect`). Until then the words are kept here.
import { t } from './i18n.js';
import { el } from './util.js';
import { icon } from './icons.js';
import { sayToThread } from './thread-say.js';

const SAID = Object.freeze({
  answer: 'stewardShell.drawer.relayAnswered',
  steer: 'stewardShell.drawer.steered',
  turn: 'stewardShell.drawer.sent',
});

export function createThreadComposer({ byId, id, note, fail, after }) {
  const own = new Map();
  let drafts = { draftOf: sid => own.get(sid) || '', write: (sid, text) => { own.set(sid, text); } };
  let tray = null, prepare = async () => {}, sending = false;
  const box = () => byId('stewardDrawerInput');

  // The box shows the draft of the thread the column shows, none without one.
  function show(sid) {
    const input = box();
    if (input) input.value = sid ? drafts.draftOf(sid) : '';
    tray?.render();
  }
  // The column goes to another thread: what stands in the box stays with this one.
  function leave(sid) {
    if (sid && box()) drafts.write(sid, box().value);
    show('');
  }
  function write(sid, text) {
    if (!sid) return;
    drafts.write(sid, text);
    if (sid === id() && box() && box().value !== text) box().value = text;
  }
  const add = (sid, text) => { const had = sid === id() && box() ? box().value : drafts.draftOf(sid); write(sid, had + (had ? '\n' : '') + text); };

  // True when the words have arrived. Refused words stay where they are.
  async function say(text, files = [], sid = id()) {
    const message = String(text || '').trim();
    if (!sid || !message && !files.length) return false;
    try {
      const said = await sayToThread({ sessionId: sid, message, attachments: files, whenIdle: 'run' });
      note(t(SAID[said.channel] || SAID.turn));
      return true;
    } catch (error) { fail(error); return false; }
  }
  async function submit() {
    const sid = id(), text = String(box()?.value || '').trim(), files = tray ? tray.list(sid) : [];
    if (sending || !sid || !text && !files.length) return;
    if (tray?.uploading(sid)) { note(t('toast.uploadInProgress')); return; }
    sending = true;
    drafts.write(sid, box().value);
    let sent = false;
    try { await prepare(files, sid, { isCurrent: () => sid === id() }); sent = await say(text, files, sid); } catch (error) { fail(error); } finally { sending = false; }
    if (!sent) return;
    if (drafts.draftOf(sid).trim() === text) write(sid, '');   // words written meanwhile are a new draft
    tray?.sent(sid, files);
    await after();
  }

  // Attach button, file picker and tray around the box. steward-drawer.js puts the box and its send button into one row.
  function bind(row) {
    const input = box();
    if (!input || !row || byId('stewardDrawerAttachBtn')) return;
    input.addEventListener('input', () => { drafts.write(id(), input.value); });
    const pick = el('input'), button = el('button', 'steward-drawer-btn'), files = el('div', 'attachment-tray steward-attach-tray');
    pick.type = 'file'; pick.multiple = true; pick.hidden = true; pick.id = 'stewardDrawerFile';
    pick.onchange = () => { const chosen = [...(pick.files || [])]; pick.value = ''; void addFiles(chosen); };
    button.type = 'button'; button.id = 'stewardDrawerAttachBtn';
    button.dataset.i18nAttr = 'title:composer.attachFile'; button.title = t('composer.attachFile');
    const label = el('span', '', button.title);   // read by a screen reader, like the word of the send button (steward-drawer.css)
    label.dataset.i18n = 'composer.attachFile';
    button.append(icon('paperclip', 13), label);
    button.onclick = () => pick.click();
    files.id = 'stewardDrawerAttachTray';
    row.parentNode.insertBefore(files, row);
    row.prepend(button);
    row.append(pick);
  }
  const addFiles = async (files, sid = id()) => { if (tray && sid && files.length) await tray.add(files, sid); };

  // `trayAt` draws the workbench's tray a second time, for the thread of this box (attachment-tray.js).
  function connect({ drafts: shared, trayAt, prepareImages }) {
    if (shared) { for (const [sid, text] of own) shared.write(sid, text); drafts = shared; }
    if (trayAt) tray = trayAt({ host: () => byId('stewardDrawerAttachTray'), id });
    if (prepareImages) prepare = prepareImages;
    show(id());
  }
  const holds = () => Boolean(box()?.value || tray?.list(id()).length);
  return Object.freeze({ bind, connect, show, leave, add, say, submit, addFiles, holds });
}
