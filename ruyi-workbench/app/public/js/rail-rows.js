'use strict';

import { agentCliMeta } from './agent-cli-registry.js';
import { threadLastTurnFailed, threadShownTitle } from './thread-facts.js';
import { isNextLook } from './look.js';
import { icon } from './icons.js';
import { clockOf, sinceOf } from './look-time.js';
import { fmtTokens } from './util.js';

// The list on the left in the new look (3.5 面2). One line for each thread, and the line stays where it is when its thread is answered, runs, finishes or
// fails. Each line has at most one mark, and a mark never stands without its word. The lines themselves are the ones of steward-board.js (same node, same
// menu, same clicks); this file says what the word is, where a line stands, and dresses it. The old look does not come through here, but for one thing: which
// round of a thread the person had in front of them is noted in both looks.
//   rules       rowWord, keepPlaces, standing, byBirth, createSeen, createFront, stopEverything: no page of their own, no request, held by unit/rail-rows.test.js
//   the page    createQuietRail: the four numbers on top (4.0, each one shows its threads alone), the parts of the list, the word and the time on each line, below
//               it what a thread does, asks or failed at, "stop all" and the use of today at the foot

// Whoever wants to know what the threads have come to: all rows, each time they are read anew, and the word of each (js/look-knock.js).
export const rowNews = { hear: () => {} };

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
// review: the round is over, but the thread's own list of what must be true is not fulfilled. The head of the thread says so with the same word, and it stays until it is accepted.
export function rowWord(row, state, seen = false) {
  const say = (mark, word, need = false) => ({ mark, word: ROW_WORDS[word], need });
  if (state === 'needs_you') return say('wait', 'wait', true);
  if (state === 'running') { const reason = String(row.wait?.reason || ''); return row.queued === true || (reason && reason !== 'user') ? say('queue', 'queue') : say('run', 'run'); }
  if (state === 'review') return say('done', 'review', !seen);
  if (state === 'done' && !seen) return say('done', 'done', true);
  if (state === 'stopped') return failed(row) ? say('fail', 'fail', !seen) : say('', 'stopped');
  return { mark: '', word: '', need: false };
}

// What a line has beside the word (4.0). A thread that runs, waits, stands in line or failed lately is a live one: since when, and what it is about in a line of
// its own. A quiet one shows when it was used last. An old failure that has been looked at is quiet, too, and is counted no longer.
export const COUNTED = Object.freeze({ run: 'rail.word.run', wait: 'rail.word.wait', queue: 'rail.word.queue', fail: 'rail.word.fail' });
export const countedAs = (mark, need, updatedAt, now = Date.now()) => (mark === 'fail' && !need && now - (Date.parse(updatedAt) || 0) > 86400000 ? '' : Object.hasOwn(COUNTED, mark) ? mark : '');

/* ═════ the place ═════ */
const WEEK = 7 * 86400000, IN_SIGHT = 8;
const latest = (a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
const rested = (group, now) => !group.live && !group.pinned && now - (Date.parse(group.updatedAt) || 0) > WEEK;
// kept: what this function gave last time, or null when the page opens (or a new day begins while nobody looks). groups: { missionId, updatedAt, live, pinned }.
// older: loaded from behind the page's first part (createOlder); it belongs under "earlier", however lately it was used.
// The first time: used last stands on top, and what has rested for a week lies under "earlier", but at least eight stay in sight. After that nothing moves by
// itself: what is new comes on top; what lies under "earlier" and is used again comes on top, once.
export function keepPlaces(kept, groups, now = Date.now()) {
  if (!kept) {
    const sorted = [...groups].sort(latest);
    return { order: sorted.map(one => one.missionId), earlier: new Set(sorted.filter((one, at) => one.older || at >= IN_SIGHT && rested(one, now)).map(one => one.missionId)), used: new Map(sorted.map(one => [one.missionId, one.updatedAt])) };
  }
  const here = new Map(groups.map(one => [one.missionId, one])), known = new Set(kept.order), earlier = new Set(kept.earlier), used = new Map(kept.used);
  const under = one => one.older || rested(one, now);
  const added = groups.filter(one => !known.has(one.missionId)).sort(latest), late = added.filter(under), front = added.filter(one => !under(one));
  for (const id of kept.earlier) { const one = here.get(id); if (one && (one.live || (one.updatedAt !== kept.used.get(id) && !under(one)))) { earlier.delete(id); front.push(one); } }
  const moved = new Set(front.map(one => one.missionId));
  for (const one of late) earlier.add(one.missionId);
  for (const one of added) used.set(one.missionId, one.updatedAt);
  return { order: [...front.sort(latest).map(one => one.missionId), ...kept.order.filter(id => here.has(id) && !moved.has(id)), ...late.map(one => one.missionId)], earlier, used };
}
// The tasks in the order of the page: the pinned ones first, then each in its place.
export function standing(places, groups) {
  const here = new Map(groups.map(one => [one.missionId, one])), all = places.order.map(id => here.get(id)).filter(Boolean);
  const pinned = all.filter(one => one.pinned), rest = all.filter(one => !one.pinned);
  return { front: [...pinned, ...rest.filter(one => !places.earlier.has(one.missionId))], earlier: rest.filter(one => places.earlier.has(one.missionId)) };
}
// The threads of one task are its steps: in the order in which they were begun, which never changes.
export const byBirth = rows => [...rows].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.sessionId || '').localeCompare(String(b.sessionId || '')));

// The name of the service (or of the command line program) that answers by this route; '' when nobody knows.
export function serviceOf(route, config, t) {
  if (!route) return '';
  if (route.engine !== 'openai') return agentCliMeta(route.agentCliType).label;
  const provider = (config?.providers || []).find(one => one && one.id === route.providerId);
  return String(provider?.label || provider?.id || '');
}

/* ═════ the threads behind the first part ═════ */
// The server gives the threads it counts as current and says how many more there are. The list asks for them part by part, and by name for one that was opened by
// another way. What was asked stays asked while the page lives, so a list that is read anew after an event has them again.
export const OLDER_PART = 60;
export function createOlder() {
  let asked = 0, had = 0, left = 0;   // had: the part that an answer has brought
  const kept = new Set();
  return {
    query: () => (asked ? '&older=' + asked : '') + (kept.size ? '&with=' + encodeURIComponent([...kept].join(',')) : ''),
    told(number, of = asked) { left = Math.max(0, Number(number) || 0); had = of; },
    left: () => left,
    asked: () => asked,
    named: () => kept.size,   // at most so many came by name, not with a part
    more() { if (had >= asked) asked += OLDER_PART; },   // the one before is still on its way, or got no answer: that one is asked for again, not a further one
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
const HAND = 1500;
export function createReveal({ now = () => Date.now() } = {}) {
  let done = '', hand = -HAND;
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
      done = name;
      if (now() - hand < HAND || inSight(line)) return '';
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
  return Object.freeze({
    // How far the conversation there goes: its last round. NaN: there is none yet.
    reach: () => Number((isStewardMode() ? drawer?.drawnTalk?.() : talk())?.turnSeq),
    shown() {
      if (!isStewardMode()) return drawn('messages') ? String(talk()?.id || '') : '';
      const id = open();
      return id && (id === pinned() || id === mine) && id !== his && drawn('stewardDrawer') && !['artifacts', 'changes'].includes(byId('stewardDrawer').dataset?.page) ? id : '';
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
      if (type === 'click') { if (isStewardMode() && !drawn('stewardDrawer') && OPENS_THE_RIGHT.some(id => holds(id, target))) his = ''; }
      else if (holds('stewardDrawer', target) && (type === 'pointerdown' || !(ctrlKey || altKey || metaKey)) && (type !== 'keydown' || FOR_THE_THREAD.test(key || ''))) { his = ''; mine = open(); }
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
  const left = [...host.querySelectorAll('li.steward-board-thread')], node = left[Math.min(at, left.length - 1)]?.querySelector('.steward-board-thread-title') || globalThis.document.querySelector('.look-count[aria-pressed="true"]');
  if (typeof node?.focus !== 'function') return false;
  node.focus({ preventScroll: true }); return true;
}
export function createQuietRail({ el, t, byId, line, reconcile, stateOf, agoOf, activity = () => '', trouble = () => '', used = async () => null, keep = null, looking = () => '', reach = () => Infinity, missed = () => {}, pinnedOf = () => false, addTo = () => {}, repaint = () => {}, note = () => {}, toast = () => {}, calls = {}, afterStop = async () => {}, seen = null, more = () => [], older = null, loadOlder = () => {} }) {
  let fresh = null;   // the lines that "earlier" had when more was asked for: the first one that is new gets the keyboard
  let only = '', inside = '', kept = '', folded = new Set(keep?.read() || []), asked = 0;
  let places = null, day = '', open = false, sections = new Map(), rowsNow = [], stopping = false, told = '', quiet = false, stewardBusy = false;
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
  const wordOf = row => rowWord(row, stateOf(row), known.has(row)), kindOf = row => { const { mark, need } = wordOf(row), kind = countedAs(mark, need, row.updatedAt); return kind === 'fail' && row.older === true ? '' : kind; };   // what came with an older part is no news
  const about = (row, mark) => String((mark === 'fail' ? trouble(row) : ['run', 'wait', 'queue'].includes(mark) ? activity(row, mark) : '') || '').replace(/\s+/g, ' ').trim();
  // The line below the name: made, filled and taken away in place, for it changes while the thread works (live).
  function second(li, text) {
    let line = li.querySelector(':scope > .rail-more');
    if (!text) { line?.remove(); return; }
    if (!line) { line = el('p', 'rail-more'); li.querySelector('.steward-board-thread-head').after(line); }
    if (line.textContent !== text) line.textContent = line.title = text;
  }

  function dress(li, row, selected) {
    const head = li.querySelector('.steward-board-thread-head'), title = head.querySelector('.steward-board-thread-title');
    const { mark, word, need } = wordOf(row), here = Boolean(selected) && String(selected) === String(row.sessionId);
    let sign = head.querySelector(':scope > .rail-mark'), said = head.querySelector(':scope > .rail-word');
    if (!sign) { sign = el('i', 'rail-mark'); sign.setAttribute('aria-hidden', 'true'); head.insertBefore(sign, head.firstChild); }
    if (!said) { said = el('span', 'rail-word'); head.insertBefore(said, head.querySelector(':scope > .steward-board-more')); }
    const live = kindOf(row), at = live && sinceOf(live === 'fail' ? row.updatedAt : row.since, t), time = live ? at : clockOf(row.updatedAt);
    // A thread that is done shows its tick and when; that it is done, and that nobody has looked yet, is told to who cannot see the sign and the bold name.
    const plain = !word || word === ROW_WORDS.done, text = plain ? time : [t(word), live && time].filter(Boolean).join(' '), spoken = [word ? t(word) : '', time || agoOf(row)].filter(Boolean).join(' '), kind = word ? word.slice(word.lastIndexOf('.') + 1) : 'when', name = title.textContent;
    // A run that cannot save its progress or that waits for others: the page of the thread tells it; here it is said when one points at the word, and read aloud.
    const health = head.querySelector(':scope > .steward-health-badge'), full = [spoken, health?.textContent].filter(Boolean).reduce((all, more) => t('rail.rowName', { title: all, word: more }), name);
    if (said.title !== (health?.title || '')) said.title = health?.title || '';
    second(li, live ? about(row, mark) : ''); if (li.classList.contains('is-live') !== Boolean(live)) li.classList.toggle('is-live', Boolean(live));
    if (sign.dataset.mark !== mark) sign.dataset.mark = mark;
    if (said.dataset.word !== kind) said.dataset.word = kind;
    if (said.textContent !== text) said.textContent = text;
    if (title.getAttribute('aria-label') !== full) title.setAttribute('aria-label', full);
    if (li.classList.contains('is-need') !== need) li.classList.toggle('is-need', need);
    if (here) title.setAttribute('aria-current', 'true'); else title.removeAttribute('aria-current');
    return li;
  }

  function part(key, build) {
    let entry = sections.get(key);
    if (!entry) { entry = { section: el('section', 'rail-group'), list: el('ul', 'rail-tasks') }; entry.section.dataset.group = key; build(entry); }
    return entry;
  }
  function jobPart(group, shown) {
    const entry = part('m:' + group.missionId, one => {
      const head = el('div', 'rail-gh rail-job'); one.name = el('h3', 'rail-job-name'); one.name.id = 'railJob-' + group.missionId;
      one.fold = el('button', 'rail-job-fold'); one.fold.type = 'button'; one.words = el('span', 'rail-job-words'); one.number = el('span', 'rail-job-number'); const arrow = icon('caret', 12);
      one.fold.append(...[one.words, one.number, arrow].filter(Boolean)); one.name.append(one.fold);
      one.fold.onclick = () => { if (!folded.delete(group.missionId)) folded.add(group.missionId); keep?.write([...folded].slice(-200)); repaint(); };
      one.add = el('button', 'icon-btn rail-job-add', '＋'); one.add.type = 'button'; one.add.onclick = () => addTo(group.missionId);
      head.append(one.name, one.add); one.head = head; one.section.setAttribute('aria-labelledby', one.name.id);
    });
    if (entry.words.textContent !== group.title) entry.words.textContent = entry.fold.title = group.title;
    // While a number is pressed only its threads are there: how many they are, and nothing to fold.
    const number = String(shown), shut = !only && folded.has(group.missionId), name = t('rail.rowName', { title: group.title, word: number });
    if (entry.fold.getAttribute('aria-label') !== name) entry.fold.setAttribute('aria-label', name); if (entry.fold.disabled !== Boolean(only)) entry.fold.disabled = Boolean(only);
    if (entry.number.textContent !== number) entry.number.textContent = number;
    if (entry.fold.getAttribute('aria-expanded') !== String(!shut)) entry.fold.setAttribute('aria-expanded', String(!shut));
    const add = t('rail.addTo', { task: group.title });
    if (entry.add.title !== add) { entry.add.title = add; entry.add.setAttribute('aria-label', add); }
    return entry;
  }
  // count: the lines under "earlier" and those the server still has. own: of the former, none was asked for part by part, so opening it asks for the first part.
  function earlierPart(count, own) {
    const entry = part('earlier', one => {
      one.head = el('div', 'rail-gh'); one.toggle = el('button', 'rail-gh-toggle'); one.toggle.type = 'button'; one.head.append(one.toggle);
      one.tail = el('button', 'rail-gh-toggle rail-older'); one.tail.type = 'button';
    });
    entry.toggle.onclick = () => { open = !open; if (open && own) ask(entry); repaint(); };
    entry.tail.onclick = () => ask(entry);
    const text = t('rail.earlierCount', { n: count }), tail = older?.left() ? t('rail.earlierCount', { n: older.left() }) : '';
    if (entry.toggle.textContent !== text) entry.toggle.textContent = text;
    if (tail && entry.tail.textContent !== tail) entry.tail.textContent = tail;
    entry.toggle.setAttribute('aria-expanded', String(open));
    return entry;
  }
  // The last line of the wide board: how many threads are not there, and the next part of them.
  function tail() {
    if (!older?.left()) return null;
    const entry = part('tail', one => { one.head = el('button', 'rail-gh-toggle rail-older'); one.head.type = 'button'; one.head.onclick = () => { older.more(); loadOlder(); }; }), text = t('rail.earlierCount', { n: older.left() });
    sections.set('tail', entry); if (entry.head.textContent !== text) entry.head.textContent = text;
    reconcile(entry.section, [entry.head]); return entry.section;
  }
  function ask(entry) {
    if (!older?.left()) return;
    fresh = new Set([...entry.list.querySelectorAll('li.steward-board-thread[data-session-id]')].map(node => node.dataset.sessionId));
    older.more(); loadOlder();
  }
  function arrived(entry) {
    if (!fresh || !entry) return;
    const line = [...entry.list.querySelectorAll('li.steward-board-thread[data-session-id]')].find(node => !fresh.has(node.dataset.sessionId));
    if (!line) return;
    fresh = null;
    const active = globalThis.document?.activeElement;   // somebody who went elsewhere meanwhile is left there
    if (!active || active === globalThis.document.body || entry.section.contains(active)) line.querySelector('.steward-board-thread-title')?.focus({ preventScroll: true });
  }

  // groups: the tasks of steward-board.js, each with its lines. Several threads: the name of the task and its lines below. One thread: a line without a heading; those that follow
  // each other form one part. Returns what the board keeps for the focus and for the live line (units), and the parts.
  function paint(host, groups, selected, rows) {
    rowsNow = rows;
    const tasks = groups.map(group => ({ ...group, rows: byBirth(group.rows), live: group.rows.some(row => ['needs_you', 'running'].includes(stateOf(row))), pinned: group.rows.some(pinnedOf), older: group.rows.every(row => row.older === true) }));
    places = keepPlaces(places, tasks); day ||= new Date().toDateString();
    leaves(String(selected || ''), rows);
    const { front, earlier } = standing(places, tasks), units = new Map(), parts = [], next = new Map();
    // One of the numbers is pressed: only its threads, also those that lie under "earlier". The one opened there stays as long as one is in it. A folded task
    // still shows what a bold name asks one to look at (waits, has failed, has ended and nobody has seen it), and the thread one is in.
    const shows = row => !only || kindOf(row) === only || String(row.sessionId) === kept, stays = row => String(row.sessionId) === String(selected || '') || wordOf(row).need || wordOf(row).mark === 'wait' || kindOf(row) === 'fail';
    const linesOf = (group, rows = group.rows.filter(shows)) => rows.map(row => { const [key, unit] = line({ ...group, key: row.sessionId, rows: [row] }, selected); units.set(key, unit); return dress(unit.nodes[0], row, selected); });
    const put = (key, entry, nodes, tail = null) => { reconcile(entry.list, nodes); reconcile(entry.section, [entry.head, entry.list, tail].filter(Boolean)); next.set(key, entry); parts.push(entry.section); };
    let loose = null, runs = 0;
    const flush = () => { if (loose) { const key = 'loose:' + runs++; put(key, part(key, () => {}), loose); loose = null; } };
    for (const group of only ? [...front, ...earlier] : front) {
      if (!group.rows.some(shows)) continue;
      if (group.rows.length > 1 || group.threadCount > 1) { flush(); put('m:' + group.missionId, jobPart(group, only ? group.rows.filter(shows).length : group.rows.length), linesOf(group, group.rows.filter(row => shows(row) && (only || !folded.has(group.missionId) || stays(row))))); } else (loose ||= []).push(...linesOf(group));
    }
    flush();
    const left = older?.left() || 0;
    if ((earlier.length || left) && !only) {
      // Closed, it still shows the thread one is in: else nothing on the left says where one is.
      const all = earlier.flatMap(group => group.rows.map(row => [group, row])), inside = all.filter(([, row]) => open || String(row.sessionId) === String(selected || ''));
      const entry = earlierPart(all.length + left, all.filter(([, row]) => row.older === true).length <= (older?.named() || 0));
      put('earlier', entry, inside.flatMap(([group, row]) => linesOf({ ...group, rows: [row] })), open && left && all.length ? entry.tail : null);
    }
    if (only && !parts.length) { const none = part('none', one => { one.head = el('p', 'steward-board-empty', ''); }); none.head.textContent = t('rail.noneNow', { word: t(COUNTED[only]) }); put('none', none, []); }
    reconcile(host, parts); sections = next; arrived(next.get('earlier')); tick();
    return { units, sections: new Map(next), printed: tasks.length };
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
      one.onclick = () => { only = only === kind ? '' : kind; kept = ''; count(rowsNow); repaint(); }; host.append(one);
    }
    for (const one of host.children) {
      const { kind } = one.dataset, [word, number] = one.children, says = t(COUNTED[kind]);
      if (word.textContent !== says) word.textContent = says; if (number.textContent !== String(sums[kind])) number.textContent = String(sums[kind]);
      one.setAttribute('aria-pressed', String(only === kind)); one.classList.toggle('is-none', !sums[kind]);
    }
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
    const shown = String(looking() || '');
    if (!shown) return false;
    const is = row => String(row?.sessionId) === shown, row = [rows.find(is) || more().find(is) || (is(pressed) ? pressed : null)].find(row => row && rests(row));
    if (again && refused === shown) return false;
    if (row && !known.has(row) && !(Number(row.turnSeq) <= reach())) { wait(row); return false; }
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
    rowNews.hear(rows.filter(row => row.older !== true), row => {
      const state = stateOf(row), shown = rowWord(row, state, known.has(row));
      // A read receipt clears the rail mark. The report still needs the actual result.
      const current = shown.word ? shown : rowWord(row, state);
      return { ...current, need: shown.need, activity: state === 'running' ? activity(row, current.mark) : '' };
    });
    rowsNow = rows; count(rows);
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
    on, dress, paint, look, watch, foot, steward, stopAll, tail,
    sums: sumsOf,   // the board says the same numbers as the ones on top (steward-board.js)
    // The line of a thread at work is filled in place, the list is not drawn again (steward-board.js, paintRailLive).
    live(li, row) { if (on() && kindOf(row)) second(li, about(row, wordOf(row).mark)); },
    showAll() { if (only) { only = ''; count(rowsNow); } },
    // Somebody pressed the line of this row: what was stopped is an old story. A row found by search is gone from there before its talk has come.
    opened(row) { if (isNextLook() && told && !stopping) tell(''); pressed = row || null; if (again && refused === String(row?.sessionId)) retry(true); },
    again() { sections = new Map(); only = kept = ''; },   // another look, another language: every part is made anew and all are shown, the places stay
    // A new day, and the page was out of sight: the list is put in order again. Never while somebody looks at it.
    newDay() { const today = new Date().toDateString(); if (day && day !== today) { places = null; day = ''; return true; } return false; },
  });
}
