'use strict';

// A new task in the new look (4.0) has no thread yet. The page is there and can be written on; the thread is made when something has to be kept in one: the
// first sentence, a model, a level of asking, a folder, a skill. Pressed three times "New task" leaves nothing behind. An empty thread that is there already
// is opened again. What is written and not sent waits under an id of its own, as it would for a thread (composer-drafts.js, attachment-tray.js).
import { state } from './state.js';
import { api } from './net.js';
import { sessionHeadTitle } from './thread-facts.js';

export const NEW_TASK = 'new-task';
export const newTaskOpen = () => state.newTask === true && !state.currentSession;
// The id the words in the box belong to.
export const draftId = () => state.currentSession?.id || (newTaskOpen() ? NEW_TASK : '');

let make = null;
export const bindNewTask = run => { make = run; };
// The thread something is chosen for: the open one, or the one the new task gets now, and then one for all that is chosen meanwhile. null: there is none, or
// it could not be made, which whoever makes it has said.
export async function threadForTask() {
  if (state.currentSession || !newTaskOpen() || !make) return state.currentSession || null;
  const thread = await make(), waiting = choices.get(NEW_TASK);
  if (thread && waiting) { choices.set(thread.id, new Set([...choices.get(thread.id) || [], ...waiting])); choices.delete(NEW_TASK); }   // they are this thread's now
  return thread;
}

// What is being chosen for a thread, or for the new task (NEW_TASK), and is not saved yet. A message to it waits for that: it is to be answered by the model, with the
// rights and in the folder on the page. Where that could not be saved it has been said on the spot, and the message stays in the box.
const choices = new Map();
export function choosing(id, work) {
  const one = Promise.resolve(work).then(Boolean, () => false); choices.set(id, (choices.get(id) || new Set()).add(one));
  void one.then(() => { for (const [key, of] of choices) if (of.delete(one) && !of.size) choices.delete(key); });
  return work;
}
export const choicesSaved = async (id = draftId()) => (await Promise.all([...choices.get(id) || []])).every(Boolean);

// Nobody has said or settled anything in it, and nobody but the person opened it. `row` comes from the list, or is the open thread itself.
export function untouched(row, openedBy = () => '') {
  const said = Array.isArray(row?.messages) ? row.messages.length : row?.messageCount;
  return Boolean(row?.id) && said === 0 && !row.turnSeq && !sessionHeadTitle(state.displayTitles, row, '') && !row.pinned && !row.relatedSessionId && !row.mission && !row.brief && row.kind !== 'mission' && row.kind !== 'steward' && !row.rawKind
    && !['steward', 'schedule'].includes(row.origin || openedBy(String(row.id)));
}

// blank(): shows the page without a thread; on it, it gives up the thread that is being opened. waits(): something is written or added for the new task.
export function createNewTask({ blank, open, focus = () => {}, waits = () => false, openedBy }) {
  return async function newTask() {
    const now = state.currentSession, free = row => untouched(row, openedBy), leaving = state.sessionRemoval?.pending;
    if (!state.openingThread && (newTaskOpen() || now && !state.streaming && free(now))) { focus(); return null; }
    const empty = !state.openingThread && !waits() && (state.sessions || []).filter(row => free(row) && row.id !== now?.id && !leaving?.has?.(row.id)).sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))[0];
    // The list can be older than the thread: in another window somebody may have written in it, or taken it away.
    const still = empty && await api('/api/sessions/' + encodeURIComponent(empty.id)).then(answer => free(answer.session), () => false);
    if (empty && (state.currentSession?.id !== now?.id || state.openingThread)) return null;   // another one was chosen meanwhile
    if (still) { try { await open(empty.id); } catch { await blank(); } } else await blank();
    if (!still || newTaskOpen() || state.currentSession?.id === empty.id) focus();
    return null;
  };
}
