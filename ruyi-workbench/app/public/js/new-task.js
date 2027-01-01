'use strict';

// A new task in the new look (4.0) has no thread yet. The page is there and can be written on; the thread is made when something has to be kept in one: the
// first sentence, a model, a level of asking, a folder, a skill. Pressed three times "New task" leaves nothing behind. An empty thread that is there already
// is opened again. What is written and not sent waits under an id of its own, as it would for a thread (composer-drafts.js, attachment-tray.js).
import { state } from './state.js';
import { sessionHeadTitle } from './thread-facts.js';

export const NEW_TASK = 'new-task';
export const newTaskOpen = () => state.newTask === true && !state.currentSession;
// The id the words in the box belong to.
export const draftId = () => state.currentSession?.id || (newTaskOpen() ? NEW_TASK : '');

let make = null;
export const bindNewTask = run => { make = run; };
// The thread something is chosen for: the open one, or the one the new task gets now. null: there is neither.
export const threadForTask = async () => state.currentSession || (newTaskOpen() && make ? make() : null);

// Nobody has said or settled anything in it, and nobody but the person opened it. `row` comes from the list, or is the open thread itself.
export function untouched(row, openedBy = () => '') {
  const said = Array.isArray(row?.messages) ? row.messages.length : row?.messageCount;
  return Boolean(row?.id) && said === 0 && !row.turnSeq && !sessionHeadTitle(state.displayTitles, row, '') && !row.pinned && !row.relatedSessionId && !row.mission && !row.brief && row.kind !== 'mission' && row.kind !== 'steward' && !row.rawKind
    && !['steward', 'schedule'].includes(row.origin || openedBy(String(row.id)));
}

// blank(): shows the page without a thread. waits(): something is written or added for the new task.
export function createNewTask({ blank, open, focus = () => {}, waits = () => false, openedBy }) {
  return async function newTask() {
    const now = state.currentSession, free = row => untouched(row, openedBy);
    if (newTaskOpen() || now && !state.streaming && free(now)) { focus(); return null; }
    const empty = !waits() && (state.sessions || []).filter(free).sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))[0];
    await (empty ? open(empty.id) : blank());
    focus(); return null;
  };
}
