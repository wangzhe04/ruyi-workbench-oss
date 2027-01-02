'use strict';

// A new task owns the words, attachments and choices until the first send. Only the native folder
// picker needs server state before that. Its handle is for this page and never a thread id.
import { state } from './state.js';
import { api, apiErrorInfo } from './net.js';
import { sessionHeadTitle } from './thread-facts.js';
import { workspaceKey } from './util.js';

export const NEW_TASK = 'new-task';
// On a first start there is no thread to restore and no press of New task.
export const newTaskOpen = () => !state.currentSession && (state.newTask === true || state.config?.newLook === true && !state.sessions?.length && !state.openingThread);
// The id the words in the box belong to.
export const draftId = () => state.currentSession?.id || (newTaskOpen() ? NEW_TASK : '');

// The words of an unsent task outlive a reload and the end of Ruyi (composer-drafts.js). So does what was chosen for them: else they would go out with the
// usual rights, in the usual folder. The service checks every value again, and a handle that it no longer knows has to be picked anew.
const KEPT = 'wcw.newTask';
function kept() {
  try { const row = JSON.parse(globalThis.localStorage?.getItem(KEPT) || '{}'); return row && typeof row === 'object' && !Array.isArray(row) ? row : {}; } catch { return {}; }
}
let pending = kept(), starting = false;
export function keepChoices() {
  try { if (Object.keys(pending).length) localStorage.setItem(KEPT, JSON.stringify(pending)); else localStorage.removeItem(KEPT); } catch { /* no room: they last as long as the page */ }
}
export const taskChoices = () => newTaskOpen() ? pending : null;
export function chooseForTask(patch = {}) {
  if (!newTaskOpen() || starting) return null;
  state.newTask = true;   // on a first start, too: a thread that the steward or another window opens now does not end this page, and what was chosen on it
  if (Object.hasOwn(patch, 'permissionMode')) { delete pending.confirm; delete pending.follows; }
  Object.assign(pending, patch); keepChoices();
  return pending;
}

// here(): the page still waits for it. Has the person gone on to another thread, the words stay with the new task, and so does what was chosen for them.
export async function startTask(cwd, post, here = () => true) {
  if (!newTaskOpen()) return post({ title: '', cwd });
  if (!await choicesSaved(NEW_TASK) || !newTaskOpen() || starting) return null;
  starting = true;
  try {
    const { folders, cwd: picked, ...task } = pending; if (!state.config?.newLook) delete task.threadEffort;   // the look of today knows none, and would refuse the message
    const result = await post({ title: '', cwd: picked || cwd, ...(Object.keys(pending).length ? { task } : {}) });
    if (result?.session && here()) { pending = {}; keepChoices(); }
    return result;
  } catch (error) {
    if (apiErrorInfo(error).params?.expired) {
      delete pending.draft; delete pending.folders; keepChoices();
      document.dispatchEvent(new CustomEvent('ruyi:task-folders-expired'));
    }
    throw error;
  } finally { starting = false; }
}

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
let count = 0; export const choicesMade = () => count;   // since the page came up
export function choosing(id, work) {
  count += 1; const one = Promise.resolve(work).then(Boolean, () => false); choices.set(id, (choices.get(id) || new Set()).add(one));
  void one.then(() => { for (const [key, of] of choices) if (of.delete(one) && !of.size) choices.delete(key); });
  return work;
}
export const choicesSaved = async (id = draftId()) => (await Promise.all([...choices.get(id) || []])).every(Boolean);

// Nobody has said or settled anything in it, and nobody but the person opened it. `row` comes from the list, or is the open thread itself.
export function untouched(row, openedBy = () => '') {
  const said = Array.isArray(row?.messages) ? row.messages.length : row?.messageCount;
  return Boolean(row?.id) && said === 0 && !row.turnSeq && !sessionHeadTitle(state.displayTitles, row, '') && !row.pinned && !row.relatedSessionId && !row.mission && !row.brief && row.kind !== 'mission' && row.kind !== 'steward' && !row.rawKind
    && !['steward', 'schedule'].includes(row.origin || openedBy(String(row.id))) && !putAway(row);
}
// Put away by the person: a whole thread has the round at which that was, and its next one ends it (02 sessionMeta); a row of the list has the word.
const putAway = row => (Number.isSafeInteger(row.archivedTurnSeq) ? (Number(row.turnSeq) || 0) <= row.archivedTurnSeq : row.archived === true);
// The list on the left has put these away, or back: what this page holds of them knows it at once.
export function notePutAway(ids, away) {
  for (const row of [...state.sessions || [], state.currentSession]) if (row && ids.includes(row.id)) Object.assign(row, { archived: away, archivedTurnSeq: away ? Number(row.turnSeq) || 0 : undefined });
}
// It works in another folder than a new task would, or its memories were chosen: the next task is not to get them without being asked.
export function ownPlace(row) {
  const usual = state.config?.defaultWorkspace || state.status?.homeDir || '';
  return Boolean(row.cwd && usual && workspaceKey(row.cwd) !== workspaceKey(usual) || row.memoriesExplicit || row.memoryPins?.length || row.memoryExclusions?.length);
}

// blank(): shows the page without a thread; on it, it gives up the thread that is being opened. waits(): something is written or added for the new task; begun(id): for that thread.
export function createNewTask({ blank, open, focus = () => {}, waits = () => false, begun = () => false, openedBy }) {
  return async function newTask() {
    const now = state.currentSession, free = row => untouched(row, openedBy), leaving = state.sessionRemoval?.pending;
    if (!state.openingThread && (newTaskOpen() || now && !state.streaming && free(now))) {
      focus(); if (!now) return null;
      const away = await api('/api/sessions/' + encodeURIComponent(now.id)).then(({ session }) => putAway(session), () => false);   // put away in another window
      if (away && state.currentSession?.id === now.id && !state.openingThread && !state.streaming && !begun(now.id)) { await blank(); focus(); }
      return null;
    }
    const empty = !state.openingThread && !waits() && !Object.keys(pending).length && (state.sessions || []).filter(row => free(row) && !ownPlace(row) && row.id !== now?.id && !leaving?.has?.(row.id)).sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))[0];
    // The list can be older than the thread, and does not say everything: somebody may have written in it in another window, or given it folders or memories.
    const still = empty && await Promise.all([api('/api/sessions/' + encodeURIComponent(empty.id)), api('/api/session/second-folder?' + new URLSearchParams({ sessionId: empty.id }))])
      .then(([{ session }, { folders }]) => free(session) && !ownPlace(session) && !folders?.length, () => false);
    if (empty && (state.currentSession?.id !== now?.id || state.openingThread)) return null;   // another one was chosen meanwhile
    if (still) { try { await open(empty.id); } catch { await blank(); } } else await blank();
    if (!still || newTaskOpen() || state.currentSession?.id === empty.id) focus();
    return null;
  };
}
