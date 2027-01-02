'use strict';

import { agentCliMeta } from './agent-cli-registry.js';
import { threadLastTurnFailed, threadShownTitle } from './thread-facts.js';
import { isNextLook } from './look.js';
import { createAway, createRailPick } from './rail-pick.js';
import { createRailList, railView } from './rail-list.js';
import { serviceName } from './model-catalog.js';
import { fmtTokens } from './util.js';

// The list on the left in the new look (3.5 面2, 4.0). Each line has at most one mark, and a mark never stands without its word. The lines themselves are the
// ones of steward-board.js (same node, same menu, same clicks); this file says what the word is. Where a line stands: rail-order.js. How the list is drawn, and
// that it holds still under the person's hand: rail-list.js, rail-hand.js. Several at once: rail-pick.js. The old look does not come through here, but for one
// thing: which round of a thread the person had in front of them is noted in both looks.
//   rules       rowWord, createSeen, createFront, stopEverything: no page of their own, no request, held by unit/rail-rows.test.js
//   the page    createQuietRail: the four numbers on top (4.0, each one shows its threads alone), the list below them, "stop all" and the use of today at the foot

// Whoever wants to know what the threads have come to: all rows, each time they are read anew, and the word of each (js/look-knock.js).
// talk: the same for live talk (js/talk-page.js).
export const rowNews = { hear: () => {}, talk: () => {} };

/* ═════ the word ═════ */
export const ROW_WORDS = Object.freeze({ wait: 'rail.word.wait', run: 'rail.word.run', queue: 'rail.word.queue', done: 'rail.word.done', review: 'mission.state.review', fail: 'rail.word.fail', stopped: 'rail.word.stopped' });
const FAILED_RUNS = ['failed', 'partial', 'interrupted', 'unreadable'];
const failed = row => {
  const last = row.lastTurn;
  if (last && threadLastTurnFailed(row)) return last.aborted !== true;
  return FAILED_RUNS.includes(String(row.lastRun?.status || ''));
};
// state: the one of thread-facts/mission-state (needs_you, running, done, review, stopped, …), never worked out again here. seen: somebody has looked at it since.
// → { mark: wait|run|queue|done|fail|'', word: a key of the texts|'', need: true when something there is for the person (the line is bold) }
// lastRun.review: its crew stands still until the person has looked at a result: that waits for him like a question.
// review: the round is over, but the thread's own list of what must be true is not fulfilled. The head of the thread says so with the same word, and it stays until it is accepted.
export function rowWord(row, state, seen = false) {
  const say = (mark, word, need = false) => ({ mark, word: ROW_WORDS[word], need });
  if (state === 'needs_you' || row.lastRun?.review === true) return say('wait', 'wait', true);
  if (state === 'running') { const reason = String(row.wait?.reason || ''); return row.queued === true || (reason && reason !== 'user') ? say('queue', 'queue') : say('run', 'run'); }
  if (state === 'review') return say('done', 'review', !seen);
  if (state === 'done' && !seen) return say('done', 'done', true);
  if (state === 'stopped') return failed(row) ? say('fail', 'fail', !seen) : say('', 'stopped');
  return { mark: '', word: '', need: false };
}

// What the numbers on top count: what runs, waits or stands in line, and what has failed until somebody has looked at it. Then it is an old story, and its line
// goes back to its day.
export const COUNTED = Object.freeze({ run: 'rail.word.run', wait: 'rail.word.wait', queue: 'rail.word.queue', fail: 'rail.word.fail' });
export const countedAs = (mark, need) => (mark === 'fail' && !need ? '' : Object.hasOwn(COUNTED, mark) ? mark : '');

// The name of the service (or of the command line program) that answers by this route; '' when nobody knows.
export function serviceOf(route, config, t) {
  if (!route) return '';
  if (route.engine !== 'openai') return agentCliMeta(route.agentCliType).label;
  const provider = (config?.providers || []).find(one => one && one.id === route.providerId);
  return provider ? serviceName(config.providers, provider) : '';
}

// It runs, stands in line or waits for the person: not put away, and not deleted unasked.
export const isLiveState = state => state === 'needs_you' || state === 'running';

/* ═════ the threads behind the first part ═════ */
// The server gives the threads it counts as current and says how many more there are. The list asks for them part by part, and by name for one that was opened by
// another way. What was asked stays asked while the page lives, so a list that is read anew after an event has them again.
export const OLDER_PART = 60, OLDER_MOST = 2000;   // the service gives no more in one answer (13d)
export function createOlder() {
  let asked = 0, had = 0, left = 0;   // had: the part that an answer has brought
  const kept = new Set();
  return {
    query: () => (asked ? '&older=' + asked : '') + (kept.size ? '&with=' + encodeURIComponent([...kept].join(',')) : ''),
    told(number, of = asked) { left = Math.max(0, Number(number) || 0); had = of; },
    left: () => left,
    asked: () => asked,
    named: () => kept.size,   // at most so many came by name, not with a part
    waits: () => had < asked,
    full: () => asked >= OLDER_MOST && had >= asked,
    more() { if (had >= asked) asked = Math.min(OLDER_MOST, asked + OLDER_PART); },   // the one before is still on its way, or got no answer: that one is asked for again, not a further one
    // → true when it is a new name. The last sixty are kept: the server takes no more at once.
    keep(id) {
      const name = String(id || '');
      if (!name || kept.has(name)) return false;
      kept.add(name); if (kept.size > OLDER_PART) kept.delete(kept.values().next().value);
      return true;
    },
  };
}

/* ═════ in sight ═════ */
// A thread that is opened from elsewhere (an answer card, Ctrl+K, search, a notice) is brought into sight. Not when its own line was pressed, not while the
// person's hand is in the list, and nothing moves when the line is seen already. → 'absent': the list has no line for it (yet).
// The thread that is open when the page comes up was opened some other day: then the list stands at its top, where that is what waits for the person.
const HAND = 1500;
export function createReveal({ now = () => Date.now(), fresh = () => globalThis.navigator?.userActivation?.hasBeenActive === false } = {}) {
  let done = '', hand = -HAND, first = true;
  const heard = new WeakSet();
  const inSight = (node) => {
    const box = node.getBoundingClientRect();
    for (let up = node.parentElement; up; up = up.parentElement) {
      if (up.scrollHeight <= up.clientHeight) continue;
      const frame = up.getBoundingClientRect();
      if (box.top < frame.top || box.bottom > frame.bottom) return false;
    }
    return true;
  };
  return {
    seen(id) { done = String(id || ''); },   // pressed in the list, or not opened by the person at all
    forget() { done = ''; hand = -HAND; },  // the list shows something else (a search): look again when it is back
    touched() { hand = now(); },
    // After a drawing of the list: listen for the person's hand, then bring the opened one into sight. own: nobody opened it, the steward picked it.
    // missing(id): there is no line for it although the rows are read (ready) — ask for it by name.
    show(host, id, { own = false, ready = true, missing = () => {} } = {}) {
      const pane = host.parentNode;
      if (pane?.addEventListener && !heard.has(pane)) { heard.add(pane); for (const kind of ['wheel', 'keydown', 'pointerdown', 'pointermove', 'touchmove']) pane.addEventListener(kind, event => { if (kind !== 'pointermove' || event.buttons) this.touched(); }, { capture: true, passive: true }); }   // a move with a button held: the scroll bar is being drawn
      if (own) this.seen(id);
      else if (this.to(host, id) === 'absent' && ready) missing(id);
    },
    to(host, id) {
      const name = String(id || '');
      if (!name) { done = ''; return ''; }
      if (name === done) return '';
      const line = [...host.querySelectorAll('li.steward-board-thread[data-session-id]')].find(node => node.dataset.sessionId === name);
      if (!line) return 'absent';
      if (!line.getClientRects().length) return '';   // the list is not on the screen
      const opening = first && fresh(); done = name; first = false;
      if (opening || now() - hand < HAND || inSight(line)) return '';
      line.scrollIntoView({ block: 'nearest' });
      return name;
    },
  };
}

/* ═════ finished, and nobody has looked yet ═════ */
// The server keeps it with the thread (row.seenTurnSeq, the last round that stood in front of the person), so every window and both views say the same. A round is
// what counts, not the time: a new name is no news. A thread without the word counts as seen: that is every thread from before. post: one write for each round that
// is seen, none for a redraw; what is on its way counts at once, and what the server did not take (a turn still holds the thread) is asked again. told(taken, id): was it taken?
export function createSeen({ post = async () => null, told = () => {} } = {}) {
  const sent = new Map(), round = row => Math.max(0, Number(row.turnSeq) || 0);
  const has = row => row.seenTurnSeq === undefined || Math.max(row.seenTurnSeq, sent.get(row.sessionId) ?? 0) >= round(row);
  return {
    has,
    mark(row) {
      if (!row || has(row)) return false;
      const id = row.sessionId, at = round(row), back = () => { if (sent.get(id) === at) sent.delete(id); };
      sent.set(id, at);
      Promise.resolve().then(() => post(id, at)).then(got => got?.ok === true && !got.busy, () => false).then(taken => { if (!taken) back(); told(taken, id); });
      return true;
    },
  };
}

/* ═════ what stands in front of the person ═════ */
// Which thread's conversation is drawn and is the person's own choice. Workbench: the current one, as long as the talk itself is there (the tab of the crew
// takes its place). View of the steward: the one on the right that the person opened; what the steward or the page itself puts there counts from the first time
// the person touches it. talk: the conversation drawn in the workbench (thread-opening.js), drawer.drawnTalk the one on the right; a thread that was pressed
// and is still being read has none. pinned: the thread that is held on the right. Its pages "artifacts" and "changes" cover the talk there.
// A key is a touch when it types, presses or scrolls. The others are not meant for the thread (Alt+Tab, Ctrl+C, a louder sound), and the focus may stand in it
// without the person's doing: opening a thread gives it to the title.
const FOR_THE_THREAD = /^(.|Enter|Process|Backspace|Delete|PageUp|PageDown|Home|End|Arrow\w+)$/u, OPENS_THE_RIGHT = ['stewardSideStrip', 'appSideToggleBtn'];
export function createFront({ byId, isStewardMode, talk, pinned, drawer }) {
  let his = '', mine = '';   // his: put there by the steward, not touched by the person yet. mine: the one there that the person touched last
  const drawn = id => Boolean(byId(id)?.checkVisibility?.({ visibilityProperty: true })), holds = (id, target) => Boolean(byId(id)?.contains?.(target));
  const open = () => (drawer?.isOpen?.() ? String(drawer.currentSessionId() || '') : '');
  // The new look: the workbench itself stands there (thread-beside.js), and its talk can be covered by its right side or by the crew. Who shuts it has not looked at it.
  const right = () => drawer?.node?.() || byId('stewardDrawer'), there = () => drawn(drawer?.node?.() ? 'messages' : 'stewardDrawer');
  return Object.freeze({
    // How far the conversation there goes: its last round. NaN: there is none yet.
    reach: () => Number((isStewardMode() ? drawer?.drawnTalk?.() : talk())?.turnSeq),
    // matters(id): whether the answer is of any use. To ask what is drawn makes the browser work out the page, so that comes last.
    shown(matters = () => true) {
      const id = isStewardMode() ? open() : String(talk()?.id || ''); if (!id || !matters(id)) return '';
      if (!isStewardMode()) return drawn('messages') ? id : '';
      return (id === pinned() || id === mine) && id !== his && there() && !['artifacts', 'changes'].includes(right().dataset?.page) ? id : '';
    },
    // A thread is about to be held on the right ('': none any more). auto: the steward's own doing. What the person holds there already stays his.
    put(id, auto = false) {
      const next = String(id || '');
      if (!auto) his = ''; else if (next !== pinned() && next !== mine) his = next;
      if (next !== mine) mine = '';
    },
    // Something the person does on the page. → true when a thread became his by it. A click counts for one thing only: it opens the shut right side.
    touch({ type, target, key, ctrlKey, altKey, metaKey }) {
      const before = his + '|' + mine;
      if (type === 'click') { if (isStewardMode() && !there() && OPENS_THE_RIGHT.some(id => holds(id, target))) his = ''; }
      else if (right()?.contains?.(target) && !holds('lookShutBtn', target) && (type === 'pointerdown' || !(ctrlKey || altKey || metaKey)) && (type !== 'keydown' || FOR_THE_THREAD.test(key || ''))) { his = ''; mine = open(); }
      return his + '|' + mine !== before;
    },
  });
}

/* ═════ stop all ═════ */
// The steward first, for he may be about to begin something; then what stands in line, else it begins when another one stops.
// stopSteward → '' he had nothing to do | 'stopped' | 'left'
export async function stopEverything(rows, { stop, stopRun, stopDrive, stopSteward }) {
  const steward = await Promise.resolve().then(stopSteward).catch(() => 'left');
  const queued = rows.filter(row => row.queued === true), others = rows.filter(row => row.queued !== true);
  const one = async row => {
    const id = String(row.sessionId), asked = [];
    if (row.execution || row.activeTurn === true || row.queued === true) asked.push(stop(id, row.execution).then(got => got?.ok === true));
    const runs = [row.lastRun, ...(Array.isArray(row.healthRuns) ? row.healthRuns : [])].filter(run => run?.live === true && run.id);
    for (const run of new Set(runs.map(run => String(run.id)))) asked.push(stopRun(id, run).then(got => got?.ok === true));
    if (row.mission?.autoMode === 'until-done') asked.push(stopDrive(id).then(Boolean));
    return (await Promise.all(asked.map(promise => promise.catch(() => false)))).every(Boolean);
  };
  const first = await Promise.all(queued.map(one)), then = await Promise.all(others.map(one)), left = [...queued.filter((row, at) => !first[at]), ...others.filter((row, at) => !then[at])];
  return { stopped: rows.length - left.length, left, steward };
}

/* ═════ the page ═════ */
// line(group, selected) → [key, { nodes: [li] }]: the line of steward-board.js, kept as long as nothing in it changed. reconcile, el, t, note: from there, too.
// The line that had the keyboard is gone from a list that shows less now (a number is pressed, a task is folded): the one in its place gets it, or the number.
export function focusBeside(host, at) {
  const left = [...host.querySelectorAll('li.steward-board-thread')], node = left[Math.min(at, left.length - 1)]?.querySelector('.steward-board-thread-title, .rail-job-fold') || globalThis.document.querySelector('.look-count[aria-pressed="true"]');
  if (typeof node?.focus !== 'function') return false;
  node.focus({ preventScroll: true }); return true;
}
export function createQuietRail({ el, t, byId, line, reconcile, stateOf, agoOf, activity = () => '', trouble = () => '', used = async () => null, keep = railView, looking = () => '', reach = () => Infinity, missed = () => {}, pinnedOf = () => false, removed = () => false, addTo = () => {}, repaint = () => {}, note = () => {}, toast = () => {}, fail = () => {}, calls = {}, afterStop = async () => {}, seen = null, more = () => [], older = null, loadOlder = () => {} }) {
  let only = '', inside = '', kept = '', asked = 0, rowsNow = [], stopping = false, told = '', quiet = false, stewardBusy = false;
  // Refused: this thread is asked for again in a second, then in two, four, … up to a minute, and not in between, whatever is typed; pressing its line begins
  // anew. In the workbench no list comes by itself when nothing happens.
  let pause = 0, again = null, refused = '';
  const after = (ms, run) => { const timer = setTimeout(run, ms); timer?.unref?.(); return timer; };   // a test without a page ends although one still waits
  const known = seen || createSeen({ post: calls.seen, told: retry }), rests = row => !['needs_you', 'running'].includes(stateOf(row));
  function retry(taken, id) {
    clearTimeout(again); again = null; pause = taken ? 0 : Math.min(60000, pause * 2 || 1000);
    if (!taken) { refused = String(id); again = after(pause, () => { again = null; look(); repaint(); }); }
  }
  // The board (the wide list with all facts and buttons) stays as it was: by state.
  const on = () => isNextLook() && !byId('appFrame')?.classList.contains('rail-board');

  // What the numbers on top say of a thread: run | wait | queue | fail | ''.
  const wordOf = row => rowWord(row, stateOf(row), known.has(row)), kindOf = row => { const { mark, need } = wordOf(row), kind = countedAs(mark, need); return kind === 'fail' && row.older === true ? '' : kind; };   // what came with an older part is no news
  const aboutOf = (row, mark) => (mark === 'fail' ? trouble(row) : mark === 'wait' && row.lastRun?.review ? t('rail.crewReview') : ['run', 'wait', 'queue'].includes(mark) ? activity(row, mark) : '');
  const isLive = row => Boolean(row) && (isLiveState(stateOf(row)) || row.lastRun?.review === true), ownTask = row => (row.derived === true ? '' : String(row.missionId || ''));
  // What was put away stands in place of the list while one looks at it (「更多」 → 「已归档」).
  const away = createAway({ read: more => calls.archived(more), changed: () => { if (away.rows()) only = kept = ''; list.apply(); count(rowsNow); repaint(); } });
  // What the page heard last of a thread comes first. While one searches the list is not drawn, and its own rows are those from before.
  const rowOf = id => { const is = row => String(row.sessionId) === id; return rowsNow.find(is) || more().find(is) || list.rowOf(id); };
  const pick = createRailPick({ el, t, byId, calls, toast, fail, isLive, works: on, isAway: () => Boolean(away.rows()), rowOf, nameOf: id => threadShownTitle(rowOf(id) || {}, t('session.untitled')), chosen: li => list.spoken(li), taskOf: ownTask,
    tasks: () => [...new Map([...rowsNow].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).filter(ownTask).map(row => [ownTask(row), { id: ownTask(row), title: threadShownTitle({ title: row.missionTitle }, t('session.untitled')) }])).values()],
    apply: () => list.apply(), refresh: afterStop });
  const list = createRailList({ el, t, byId, line, reconcile, wordOf, kindOf, aboutOf, agoOf, pinnedOf, pick, older, loadOlder, addTo, repaint, removed, keep, works: on, away });

  // groups: the tasks of steward-board.js, each with its lines. Returns what the board keeps for the focus and for the live line (units), and the parts.
  function paint(host, groups, selected, rows, { own = false } = {}) {
    rowsNow = rows; leaves(String(selected || ''), rows);
    const drawn = list.paint(host, groups, selected, { only, kept, own }); tick();
    return { ...drawn, printed: groups.length };
  }

  // A number is pressed and one opens another thread: one of those shown stays there, also when it stops waiting. Any other (a new task, a way in from
  // somewhere else) ends the choice, so that the list never hides the thread one is in.
  function leaves(now, rows) {
    if (now === inside) return;
    inside = now; kept = ''; if (!only || !now) return;
    const row = rows.find(one => String(one.sessionId) === now);
    if (row && kindOf(row) === only) kept = now; else { only = ''; count(rows); }
  }

  /* ───── the four numbers on top ───── */
  const sumsOf = rows => { const sums = { run: 0, wait: 0, queue: 0, fail: 0 }; for (const row of rows) { const kind = kindOf(row); if (kind) sums[kind] += 1; } return sums; };
  // They count what the list on the left knows, so they and the lines never differ. Pressed: only these threads; pressed again, or when one looks for something: all.
  function count(rows) {
    const host = byId('railCounts'); if (!host) return;
    const sums = sumsOf(rows);
    if (!host.firstChild) for (const kind of Object.keys(sums)) {
      const one = el('button', 'look-count'); one.type = 'button'; one.dataset.kind = kind; one.append(el('span', ''), el('strong', ''));
      one.onclick = () => { only = only === kind ? '' : kind; kept = ''; away.show(false); list.apply(); count(rowsNow); repaint(); }; host.append(one);
    }
    for (const one of host.children) {
      const { kind } = one.dataset, [word, number] = one.children, says = t(COUNTED[kind]);
      if (word.textContent !== says) word.textContent = says; if (number.textContent !== String(sums[kind])) number.textContent = String(sums[kind]);
      one.setAttribute('aria-pressed', String(only === kind)); one.classList.toggle('is-none', !sums[kind]);
    }
  }
  // 「更多」 has the way to what was put away, as long as there is anything.
  function archived() {
    const item = byId('railArchivedBtn'); if (!item) return;
    const n = away.count(), text = t('rail.archivedCount', { n }); if (item.hidden !== !n) item.hidden = !n; if (item.textContent !== text) item.textContent = text;
    item.onclick = () => away.show(true);
  }
  // The times go on although nothing else happens: once in half a minute, while a live line is there and somebody can see it.
  let clock = null;
  function tick() {
    if (clock || !globalThis.document?.querySelector) return;
    clock = after(30000, () => { clock = null; if (on() && !globalThis.document.hidden && rowsNow.some(kindOf)) repaint(); else if (on()) tick(); });
  }

  /* ───── seen: the conversation of a thread stands in front of the person ───── */
  // The window is in sight, nothing lies over the talk, and looking() names the thread whose conversation is shown (none: ''). A thread that still works or
  // asks is not at the end of its round. more(): rows that the list has beside its own (found by search). → true when a line has to be drawn again.
  // The list can know of a round before the conversation has it: it is on its way, or it could not be read. Nobody has seen that round. One looks again for
  // half a minute, and tells whoever reads the talk every three seconds (missed); after that only what happens on the page makes one look.
  let behind = null, waits = 0, late = '', pressed = null;
  function wait(row) {
    const round = row.sessionId + ' ' + row.turnSeq;
    if (round !== late) { late = round; waits = 0; clearTimeout(behind); behind = null; }
    if (behind || waits >= 100) return;   // one clock, however often one looks meanwhile
    behind = after(300, () => { behind = null; waits += 1; if (waits % 10 === 0) missed(String(row.sessionId)); if (look()) repaint(); });
  }
  function look(rows = rowsNow) {
    rowsNow = rows;
    const doc = globalThis.document;
    if (!doc || doc.hidden || doc.querySelector?.('.modal-backdrop:not(.hidden)') || byId('appFrame')?.classList.contains('rail-open')) return false;
    const fresh = id => { const is = row => String(row?.sessionId) === id, row = rows.find(is) || more().find(is) || (is(pressed) ? pressed : null); return row && rests(row) && !known.has(row) && !(again && refused === id) ? row : null; };
    const shown = String(looking(fresh) || ''), row = shown && fresh(shown); if (!row) return false;
    if (!(Number(row.turnSeq) <= reach())) { wait(row); return false; }
    return known.mark(row);
  }
  // A window, the sheet or another tab may have gone from over the talk, or the person has just touched the thread on the right: one look after what a press
  // of the pointer or of a key has done. touch(event): told at once, while the press begins. The wheel has no end: there one looks when it made a thread his.
  let soon = false;
  function watch(doc, touch = () => false) {
    const again = () => { if (soon) return; soon = true; setTimeout(() => { soon = false; if (look()) repaint(); }, 0); }, how = { capture: true, passive: true };
    for (const kind of ['pointerdown', 'keydown', 'click', 'wheel']) doc.addEventListener(kind, event => { if (touch(event) && kind === 'wheel') again(); }, how);
    for (const kind of ['pointerup', 'click', 'keyup']) doc.addEventListener(kind, again, how);
  }

  /* ───── the foot: how many run, and the one word that stops them ───── */
  // The word is there as long as anything runs, the steward's own round too. As narrow as a phone it stands in the top line (look-places.js), and the list with its note is
  // away: then what came of it is said on top of the page.
  const tell = (text, of = 'threads') => { told = text ? of : ''; note(text); };
  const say = (text, of) => { tell(text, of); if (byId('stewardBoardNote')?.checkVisibility?.({ visibilityProperty: true }) === false) toast(text); };
  function foot(rows) {
    const wordOf = row => {
      const state = stateOf(row), shown = rowWord(row, state, known.has(row));
      // A read receipt clears the rail mark. The report still needs the actual result.
      const current = shown.word ? shown : rowWord(row, state);
      return { ...current, need: shown.need, activity: state === 'running' ? activity(row, current.mark) : '' };
    };
    const fresh = rows.filter(row => row.older !== true); rowNews.hear(fresh, wordOf); rowNews.talk(fresh, wordOf);
    rowsNow = rows; count(rows); archived();
    const live = byId('railLive'); if (!live) return 0;
    use(rows);
    const running = rows.filter(row => stateOf(row) === 'running').length, any = running > 0 || stewardBusy, number = byId('railLiveCount'), button = byId('railStopAllBtn');
    const text = running ? t('rail.liveCount', { n: running }) : any ? t('rail.liveSteward') : '';
    if (!any) quiet = true; else if (told && quiet && !stopping && (running || told === 'steward')) tell('');   // what was stopped is an old story as soon as it runs again
    if (!any && button.contains(globalThis.document?.activeElement)) byId(live.contains(button) ? 'appGearBtn' : 'railOpenBtn')?.focus();   // the word goes away: the keyboard stays beside it
    if (live.hidden !== !any) live.hidden = !any;
    if (button.hidden !== !any) button.hidden = !any;
    byId('appFrame')?.classList.toggle('has-stop', any);   // css/looks/next.css makes room for it
    if (number.textContent !== text) number.textContent = button.title = text;
    button.disabled = stopping; if (!button.onclick) button.onclick = () => { void stopAll(); };
    return running;
  }
  // What was used today, in tokens. Asked for when a round has ended, at most once in twenty seconds.
  let spent = '', waitsToAsk = null, total = null;
  function use(rows) {
    const sum = byId('railUsedToday'); if (!sum || !isNextLook()) return;
    const say = () => { const text = total === null ? t('rail.used') : t('rail.usedToday', { n: fmtTokens(total) }); if (sum.textContent !== text) sum.textContent = text; }; say();
    const rounds = rows.map(row => `${row.sessionId}:${row.turnSeq}:${stateOf(row) === 'running'}`).join() + new Date().toDateString();
    if (rounds === spent || waitsToAsk) return;
    const ask = () => { waitsToAsk = null; if (!isNextLook()) return; spent = rounds; asked = Date.now(); void Promise.resolve(used()).then(n => { if (Number.isFinite(n)) { total = n; say(); } }, () => {}); };
    const rest = asked + 20000 - Date.now(); if (rest <= 0) ask(); else waitsToAsk = after(rest, ask);
  }
  // busy: the steward is in a round of his own (steward-rest.js hears it from the event stream).
  function steward(busy) { stewardBusy = busy; foot(rowsNow); }
  async function stopAll() {
    if (stopping) return null;
    const running = rowsNow.filter(row => stateOf(row) === 'running');
    stopping = true; quiet = false; foot(rowsNow); tell(t('rail.stopping'));
    try {
      const { stopped, left, steward: him } = await stopEverything(running, calls);
      if (him === 'stopped') stewardBusy = false;
      await afterStop();
      const names = left.map(row => threadShownTitle(row, t('session.untitled'))).concat(him === 'left' ? t('shell.lens.steward') : []);
      const text = names.length ? t('rail.stoppedSome', { n: stopped, names: names.join(t('common.listSeparator')) }) : stopped ? t('rail.stoppedAll', { n: stopped }) : '';
      say(him === 'stopped' ? t(text ? 'rail.andSteward' : 'rail.stoppedSteward', { text }) : text || t('rail.nothingRuns'), him === 'stopped' ? 'steward' : 'threads');
      return { stopped, left, steward: him };
    } finally { stopping = false; foot(rowsNow); }
  }

  return Object.freeze({
    on, paint, look, watch, foot, steward, stopAll, away, tail: () => list.tail(),
    holds: () => on() && (Boolean(away.rows()) || Boolean(older?.left())),   // something is to be drawn although the page has no thread of its own
    // A line found by search looks like the others, and can be chosen like them.
    dress: (li, row, selected, guess = false) => list.dress(li, row, selected, { guess }), searched: host => list.settle(host),
    // What the menu of a line has besides: begin to choose, put away (or back, among those that were).
    menu: () => [['rail.pick.start', 'pick', 'check'], away.rows() ? ['rail.pick.back', 'archive', 'back'] : ['rail.pick.archive', 'archive', 'archive']], does: (action, id) => (action === 'pick' ? pick.toggle(id) : void pick.put([id], !away.rows(), true)),
    sums: sumsOf,   // the board says the same numbers as the ones on top (steward-board.js)
    // The line of a thread at work is filled in place, the list is not drawn again (steward-board.js, paintRailLive).
    live(li, row) { if (on()) list.live(li, row); },
    showAll() { away.show(false); if (only) { only = ''; count(rowsNow); } },
    // Somebody pressed the line of this row: what was stopped is an old story. A row found by search is gone from there before its talk has come.
    opened(row) { if (isNextLook() && told && !stopping) tell(''); pressed = row || null; if (again && refused === String(row?.sessionId)) retry(true); },
    again() { list.again(); only = kept = ''; pick.clear(); pick.draw(); },   // another look, another language: every part is made anew and all are shown
  });
}
