'use strict';

// own-copy.js: the one line above the input box about an own copy of the Git folder (plan 171). The server decides what there is
// (POST /api/steward/arbiter/elsewhere { before: true }, 13bt); this file only says it.
//   another thread is at work there   who, and a button. Nothing pressed: everything is as before.
//   the thread works in a copy        the branch and the folder, for as long as it does: that is where the work is.
// The button moves the thread, it sends nothing. A thread that has been talking goes on in a new one, and what stands in the box
// and in the tray goes there with it. Send pressed while the copy is made waits for it (waiting(), chat-stream-runtime.js
// sendPrompt): the sentence belongs in the copy, not in the folder the person has just decided to leave.
import { api } from './net.js';
import { $, el, toast } from './util.js';
import { t } from './i18n.js';
import { state } from './state.js';

const ELSEWHERE = '/api/steward/arbiter/elsewhere';

export function createOwnCopy({ apiErrText, apiErrorInfo, moved, busy, drafts, filesBack, captureUploads = () => [] }) {
  let seq = 0, drawn = '', asking = '', timer = 0;
  const making = new Map();   // thread -> where a sentence that waits may go. A big repository takes minutes, and another thread can ask for its own meanwhile
  const current = () => state.currentSession?.id || '';
  const look = (sessionId, more) => api(ELSEWHERE, { method: 'POST', body: JSON.stringify({ sessionId, before: true, ...more }) });
  const button = (key, act, hint) => {
    const node = el('button', 'resume-banner-btn', t(key));
    node.type = 'button'; node.onclick = act;
    if (hint) node.title = t(hint);
    return node;
  };
  function draw(signature, text = '', buttons = []) {
    const host = $('ownCopyLine');
    if (!host || signature === drawn) return;   // what stands there stays, with its focus
    drawn = signature;
    host.replaceChildren(...(text ? [el('span', 'resume-banner-text', text), ...buttons] : []));
    host.classList.toggle('hidden', !text);
  }

  async function refresh() {
    const id = current(), mine = ++seq;
    if (id !== asking) asking = '';
    if (!id) return draw('');
    if (making.has(id)) return draw('making ' + id, t('ownCopy.making'));
    if (!drawn.includes(id)) draw('');   // never the line of the thread before
    const cwd = state.currentSession.cwd;
    let now = null;
    try { now = await look(id, { look: true }); } catch { /* no line is better than a wrong one */ }
    if (mine !== seq || current() !== id || state.currentSession.cwd !== cwd) return;
    if (asking === id && now?.offer) return;   // the question stays until it is answered, or there is nothing to ask about
    asking = '';
    if (now?.place) {
      if (now.place.idle && cwd !== now.place.folder) await moved({ sessionId: id, cwd: now.place.folder }, id);   // moved in another window: the next sentence goes from there
      return draw(['place', id, now.place.branch, now.place.folder].join(' '), t(now.place.branch ? 'ownCopy.place' : 'ownCopy.placeNoBranch', now.place));
    }
    if (!now?.offer) return draw('');
    const { holder, talking } = now.offer, name = holder.title || t('turnActivity.folder.someone');
    draw(['offer', id, holder.sessionId, name, talking].join(' '), t('ownCopy.offer', { name }) + (talking ? t('ownCopy.offerNew') : ''),
      [button('ownCopy.make', () => make(id), 'ownCopy.makeHint')]);
  }

  // Send while this thread's copy is made: null if none is. Else a promise: true if the same words still stand in the box of the
  // thread that may take them now (the one with the copy, or this one if none was needed), and it is on the screen.
  function waiting() {
    const made = making.get(current());
    if (!made) return null;
    const said = $('promptInput').value, seen = new Set(state.attachments), coming = captureUploads(), mine = made.last = {}, something = Boolean(said.trim() || seen.size || coming.length);
    if (something) toast(t('ownCopy.willSend'));
    return made.done.then(to => {
      if (made.last !== mine) return false;   // pressed again, with more in the box: that one decides and speaks
      for (const slot of coming) if (slot.record && !slot.cancelled) seen.add(slot.record);
      const goes = Boolean(to) && current() === to && $('promptInput').value === said && state.attachments.every(file => seen.has(file));
      if (!goes && something) toast(t('ownCopy.notSent'));
      return goes;
    });
  }
  async function make(at, more = {}) {
    if (making.has(at) || current() !== at) return;
    let settle;
    making.set(at, { done: new Promise(resolve => { settle = resolve; }) });
    // After the thread that was opened has its words back in the box (session-experience announces it one tick later).
    const free = to => { making.delete(at); setTimeout(() => settle(to), 0); };
    asking = ''; void refresh();
    let done = null, to = '';
    try {
      done = await look(at, { message: drafts.draftOf(at), ...more });
      if (done.moved) to = await goOn(done, at);
      else {
        if (done.reason === 'alone') to = at;   // whoever was at work is done: the thread goes on where it is
        toast(done.reason === 'limited' ? t('error.code.threadFolderLimited') : t(done.reason === 'began' ? 'ownCopy.began' : done.reason === 'being_made' ? 'ownCopy.making' : 'ownCopy.alone'));
      }
    } catch (error) {
      if (apiErrorInfo(error).code !== 'thread.copy_uncommitted' || current() !== at) toast(apiErrText(error), 'err');
      else {
        free(''); asking = at; seq++;
        return draw('asked ' + at, apiErrText(error), [button('folderWait.openAnyway', () => make(at, { uncommitted: true })), button('ownCopy.stay', () => { asking = ''; void refresh(); })]);
      }
    }
    free(to);
    await refresh();
  }
  // -> the thread that now has the copy and is on the screen, '' if it is another one.
  async function goOn(done, at) {
    toast(t('folderWait.inCopy', { folder: done.cwd, branch: done.branch }));
    if (done.secondFolderLost) toast(t('secondFolder.leftBehind', { name: done.secondFolderLost }), 'err');
    // A file that is still on its way belongs to these words. It goes along when it is there; nobody waits if the thread was left.
    while (done.sessionId !== at && current() === at && state.uploading) await new Promise(resolve => setTimeout(resolve, 100));
    // A thread that runs by now (something was sent to it from elsewhere) is not left, and keeps its words.
    if (done.sessionId === at || !busy(at)) {
      // Nothing was sent: what was written and attached for this thread belongs to the one that goes on for it.
      if (done.sessionId !== at && current() === at) {
        const files = state.attachments.splice(0), draft = drafts.snapshot?.(at, files);
        drafts.write(done.sessionId, draft || drafts.draftOf(at)); drafts.write(at, ''); filesBack(done.sessionId, files);
      }
      await moved(done, at);
    }
    if (current() === done.sessionId) return done.sessionId;
    if (done.sessionId !== at) toast(t('ownCopy.inList'));
    return '';
  }

  function start(eventStream) {
    document.addEventListener('ruyi:thread-shown', () => { void refresh(); });
    document.addEventListener('ruyi:thread-gone', () => { void refresh(); });
    // Somebody began or ended a turn. Several frames can come at once: one look a moment later.
    const soon = () => { if (!timer) timer = setTimeout(() => { timer = 0; void refresh(); }, 600); };
    for (const name of ['thread.state', 'thread.done', 'thread.removed']) eventStream?.on?.(name, soon);
  }
  return { start, refresh, waiting };
}
