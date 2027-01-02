'use strict';
import { icon } from './icons.js';
import { popover } from './popover.js';
import { clockOf, sinceOf } from './look-time.js';
import { threadShownTitle } from './thread-facts.js';
import { createHand, createKeys, menuKeys } from './rail-hand.js';
import { PART, IN_SIGHT, dayOf, enter, folderKey, folderNames, grow, idsIn, needFolder, place, wake, without, worstOf } from './rail-order.js';

// The list on the left in the new look (4.0), drawn: 「now」 on top, below it by day or by folder; a task is one line that opens; each thread in one place
// (rail-order.js). While the person's hand is in the list (rail-hand.js) the lines stay where they are and only what they say changes.
// The lines themselves are those of steward-board.js (same node, same menu); rail-rows.js says what a thread is at. Several at once: rail-pick.js.

// By time or by folder, whether each name has its folder beside it, and which tasks are open: kept in this browser.
const KEY = 'wcw.railView';
export const railView = {
  read() { try { const kept = JSON.parse(localStorage.getItem(KEY) || '{}'); return { by: kept.by === 'folder' ? 'folder' : 'time', where: kept.where === true, open: Array.isArray(kept.open) ? kept.open.filter(id => typeof id === 'string') : [] }; } catch { return { by: 'time', where: false, open: [] }; } },
  write(view) { try { localStorage.setItem(KEY, JSON.stringify(view)); } catch { /* as it was when the page is loaded again */ } },
};
const WORDS = { wait: 'rail.word.wait', fail: 'rail.word.fail', run: 'rail.word.run', queue: 'rail.word.queue' }, DAYS = ['rail.day.today', 'rail.day.yesterday', 'rail.day.week', 'rail.day.before'];
const set = (node, name, value) => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); }, write = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const flag = (node, name, on) => { if (node.classList.contains(name) !== on) node.classList.toggle(name, on); };

// wordOf(row) → { mark, word, need }, kindOf(row) → run | wait | queue | fail | '', aboutOf(row, mark) → what it does, asks or failed at (rail-rows.js).
// line(group, selected) → [key, { nodes: [li] }], reconcile: steward-board.js. removed(id): the person has just deleted it here.
export function createRailList({ el, t, byId, line, reconcile, wordOf, kindOf, aboutOf, agoOf, pinnedOf, pick, older = null, loadOlder = () => {}, addTo = () => {}, repaint = () => {}, removed = () => false, keep = railView, works = () => true, away = null }) {
  const view = keep.read(), open = new Set(view.open), hand = createHand({ leave: () => { if (works()) repaint(); } }), keys = createKeys({ pick, works });
  let plan = null, anew = false, more = false, limit = IN_SIGHT, was = '', sections = new Map(), known = new Map(), names = new Map(), where = new Set(), fresh = null, parts = 0;
  const save = () => keep.write({ by: view.by, where: view.where, open: [...open].slice(-200) }), apply = () => { anew = true; };
  // When it was used last. Under "yesterday" the hour says more than the date, which stands above it.
  const clock = at => { const ms = Number(at) || Date.parse(at) || 0, day = new Date(ms); return view.by === 'time' && dayOf(ms, Date.now()) === 1 ? `${day.getHours()}:${String(day.getMinutes()).padStart(2, '0')}` : clockOf(ms); };
  const worn = new WeakMap();   // the parts of a line, and what they said last

  /* ───── one thread ───── */
  function wear(li) {
    const head = li.querySelector('.steward-board-thread-head'), title = head.querySelector('.steward-board-thread-title'), dots = head.querySelector(':scope > .steward-board-more');
    const tick = el('span', 'rail-tick'), sign = el('i', 'rail-mark'), place = el('span', 'rail-where'), said = el('span', 'rail-word'), check = icon('check', 12);
    tick.setAttribute('role', 'checkbox'); tick.setAttribute('aria-checked', 'false'); if (check) tick.append(check);
    sign.setAttribute('aria-hidden', 'true'); head.insertBefore(tick, head.firstChild); head.insertBefore(sign, tick.nextSibling); title.after(place); head.insertBefore(said, dots);
    for (const node of [tick, title, dots]) if (node) node.tabIndex = -1;
    const entry = { head, title, tick, sign, place, said, second: null, base: title.title.split('\n').slice(1).join('\n'), says: '' };
    worn.set(li, entry); return entry;
  }
  // The line below the name, for what waits or has failed. It stays as long as the line stands there, so that nothing below it moves.
  function second(li, entry, text) {
    if (text === null) { entry.second?.remove(); entry.second = null; return; }
    if (!entry.second) { entry.second = el('p', 'rail-more'); entry.head.after(entry.second); }
    write(entry.second, text || '\u00a0'); set(entry.second, 'title', text);
  }
  // selected: the thread that is open. two, kid, gone: how it stands in the list (a line found by search has none of these). guess: search found it by what it is about.
  function dress(li, row, selected, { two = false, kid = false, gone = false, task = '', guess = false } = {}) {
    const entry = worn.get(li) || wear(li), { title, sign, said, tick, place } = entry, { mark, word, need } = wordOf(row), kind = kindOf(row), pinned = pinnedOf(row), id = String(row.sessionId);
    entry.how = { two, kid, gone, task, guess }; entry.row = row;
    const here = Boolean(selected) && String(selected) === id, name = title.textContent, about = String((mark ? aboutOf(row, mark) : '') || '').replace(/\s+/g, ' ').trim(), { done = 0, milestonesTotal: of = 0 } = row.mission || {};
    const since = kind ? sinceOf(kind === 'fail' ? row.updatedAt : row.since, t) : '', when = clock(row.updatedAt), steps = kind === 'run' && of > 0 ? `${done}/${of}` : '', label = word ? t(word) : '';
    // What one sees at the end of the line: since when it waits; how far it has come or how long it runs; that it stands in line; that it failed or was stopped halfway; else when it was used.
    const short = { wait: [label, since], run: [steps || since || label], queue: [label], fail: kind ? [label] : [label, when] }[mark] || (word && !word.endsWith('.done') ? [label, word.endsWith('.stopped') ? when : ''] : [when]), text = short.filter(Boolean).join(' ');
    const health = entry.head.querySelector(':scope > .steward-health-badge'), folder = names.get(folderKey(row.cwd)) || '', picked = pick.has(id);
    const spoken = [label, [since, steps].filter(Boolean).join(' ') || when || agoOf(row)].filter(Boolean).join(' '), full = [spoken, two ? about : '', health?.textContent, pinned ? t('rail.pinned') : '', picked ? t('rail.pick.chosen') : ''].filter(Boolean).reduce((all, one) => t('rail.rowName', { title: all, word: one }), guess ? t('session.searchRelatedRow', { title: name }) : name);
    const points = [[name, task, folder].filter(Boolean).join(' · '), entry.base, two ? '' : about].filter(Boolean).join('\n'), sees = mark || (pinned && !kid ? 'pin' : '');
    const says = [text, full, points, sees, kind, need, here, two, kid, gone, about, where.has(id), picked, health?.title].join('\u0001');
    if (entry.says === says) return li;
    entry.says = says;
    second(li, entry, two ? about : null); set(sign, 'data-mark', sees); set(said, 'data-word', kind || (mark === 'fail' ? 'failed' : word ? word.slice(word.lastIndexOf('.') + 1) : 'when'));
    write(said, text); set(said, 'title', health?.title || ''); write(place, where.has(id) ? folder : ''); set(title, 'title', points); set(title, 'aria-label', full); set(tick, 'aria-label', t('rail.pick.one', { title: name }));
    if (here) set(title, 'aria-current', 'true'); else title.removeAttribute('aria-current');
    for (const [name, on] of Object.entries({ 'is-two': two, 'is-kid': kid, 'is-gone': gone, 'is-need': need, 'is-live': Boolean(kind) })) flag(li, name, on);
    pick.mark(li); return li;
  }

  /* ───── the headings, a task, the last line ───── */
  const made = (map, key, build) => { const one = sections.get(key) || build(); map.set(key, one); return one; };
  let order = null;   // the one button that says by what the list stands; it goes to the first heading below 「now」
  function orderButton() {
    if (!order) {
      order = el('button', 'rail-order'); order.type = 'button'; order.setAttribute('aria-haspopup', 'menu'); const arrow = icon('caret', 12); order.append(...[el('span', ''), arrow].filter(Boolean));
      order.onclick = () => popover(order, close => {
        const menu = el('div', 'look-list'); menu.setAttribute('role', 'menu');
        const item = (key, on, role, run) => { const node = el('button', 'look-item'), tick = el('span', 'look-tick'), check = on && icon('check', 14); node.type = 'button'; node.setAttribute('role', role); node.setAttribute('aria-checked', String(on)); if (check) tick.append(check); node.append(tick, el('span', '', t(key))); node.onclick = () => { run(); save(); apply(); close(); }; menu.append(node); };
        for (const by of ['time', 'folder']) item('rail.by.' + by, view.by === by, 'menuitemradio', () => { view.by = by; });
        menu.append(el('hr', '')); item('rail.by.where', view.where, 'menuitemcheckbox', () => { view.where = !view.where; }); return menuKeys(menu);
      }, { onOpen: node => { node.classList.add('rail-pop'); order.setAttribute('aria-expanded', 'true'); node.querySelector('[aria-checked="true"]')?.focus(); }, onClose: () => { order.removeAttribute('aria-expanded'); repaint(); } });
    }
    const words = t('rail.by.' + view.by); write(order.firstChild, words); set(order, 'aria-label', t('rail.by', { how: words })); return order;
  }
  function heading(map, part) {
    const entry = made(map, part.key, () => {
      const one = { section: el('section', 'rail-group'), list: el('ul', 'rail-tasks'), head: null }; one.section.dataset.group = part.key;
      if (part.kind === 'only') return one;
      one.head = el('div', 'rail-day'); one.name = el('h3', ''); one.words = el('span', ''); one.count = el('b', ''); one.name.id = 'railPart-' + (parts += 1); const mark = part.kind === 'folder' && icon('folder', 14);
      one.name.append(...[mark, one.words, one.count].filter(Boolean)); one.head.append(one.name); one.section.setAttribute('aria-labelledby', one.name.id);
      if (part.kind === 'away') { const shut = el('button', 'icon-btn', '×'); shut.type = 'button'; shut.title = t('rail.archivedClose'); shut.setAttribute('aria-label', shut.title); shut.onclick = () => away.show(false); one.head.append(shut); }
      return one;
    });
    if (part.kind === 'only') { set(entry.section, 'aria-label', t(WORDS[part.only])); return entry; }
    write(entry.words, part.kind === 'day' ? t(DAYS[part.day]) : part.kind === 'folder' ? names.get(folderKey(part.folder)) || t('rail.noFolder') : t({ now: 'rail.now', pinned: 'rail.pinnedPart', folders: 'rail.folders', away: 'rail.archived' }[part.kind]));
    write(entry.count, part.kind === 'now' ? String(part.entries.length) : part.kind === 'away' ? String(away.count()) : ''); if (part.kind === 'folder') set(entry.words, 'title', part.folder || '');
    return entry;
  }
  // A task with several threads: how many open beneath it, and the worst that any of its threads is at (that thread stands under 「now」), else when it was used last.
  function taskLine(map, entry, threads, at) {
    const one = made(map, 'm:' + entry.task, () => {
      const li = el('li', 'steward-board-thread rail-job'), head = el('div', 'steward-board-thread-head'), fold = el('button', 'rail-job-fold'), arrow = icon('caret', 16), made = { li, fold, words: el('span', 'rail-job-words'), number: el('span', 'rail-job-number'), said: el('span', 'rail-word'), add: el('button', 'icon-btn rail-job-add', '＋') };
      li.dataset.missionId = entry.task; fold.type = made.add.type = 'button'; fold.tabIndex = made.add.tabIndex = -1; fold.append(...[arrow, made.words, made.number, made.said].filter(Boolean)); head.append(fold, made.add); li.append(head);
      fold.onclick = () => { if (!open.delete(entry.task)) open.add(entry.task); save(); repaint(); }; made.add.onclick = () => addTo(entry.task); return made;
    });
    const worst = worstOf(threads.map(fact => fact.kind)), word = WORDS[worst], n = entry.ids.length, isOpen = open.has(entry.task), last = word ? t(word) : clock(at), says = [entry.title, t('rail.threads', { n }), last].filter(Boolean);
    write(one.words, entry.title); write(one.number, String(n)); write(one.said, last); set(one.said, 'data-word', worst || 'when'); set(one.fold, 'aria-expanded', String(isOpen)); set(one.li, 'data-threads', entry.ids.join(' '));
    set(one.fold, 'aria-label', says.reduce((all, more) => t('rail.rowName', { title: all, word: more }))); set(one.fold, 'title', threads.length > n ? `${entry.title} · ${t('rail.threadsOf', { n, all: threads.length })}` : entry.title); const add = t('rail.addTo', { task: entry.title }); set(one.add, 'title', add); set(one.add, 'aria-label', add);
    return one.li;
  }
  // The end: how many there are besides. Pressed: the next part of them, from here first and then from the server.
  // from: where they come from, the older threads or those that were put away. The service gives a few thousand and no more: then the line says how one gets to the others.
  function tail(hidden = 0, map = sections, from = older) {
    const beyond = from?.left() || 0, n = hidden + beyond, full = !hidden && Boolean(from?.full()); if (!n) return null;
    const one = made(map, full ? 'full' : 'tail', () => {
      const section = el('section', 'rail-group rail-end'), line = el(full ? 'p' : 'button', full ? 'rail-full' : 'rail-older'), arrow = !full && icon('caret', 16); section.dataset.group = 'tail'; line.append(...[el('span', ''), arrow].filter(Boolean)); if (!full) line.type = 'button'; section.append(line); return { section, line };
    });
    if (!full) one.line.onclick = () => {
      fresh = new Set([...byId('railList').querySelectorAll('li.steward-board-thread[data-session-id]')].map(li => li.dataset.sessionId));
      if (from === away) { away.older(); return; }
      limit += PART; more = true; if (hidden < PART && beyond) { older.more(); loadOlder(); } repaint();
    };
    write(one.line.firstChild, t(full ? 'rail.earlierFull' : 'rail.earlierCount', { n })); return one.section;
  }
  // Instead of lines: none is at what was asked for; what was put away is being read, or could not be read.
  function instead(map, only) {
    const lost = !only && away.state() === 'failed', one = made(map, lost ? 'lost' : 'none', () => { const section = el('p', 'steward-board-empty', ''), words = el('span', ''), again = lost && el('button', 'look-word', t('rail.archivedAgain')); section.append(...[words, again].filter(Boolean)); if (again) { again.type = 'button'; again.onclick = () => away.again(); } return { section, words }; });
    write(one.words, t(only ? 'rail.noneNow' : lost ? 'rail.archivedLost' : away.state() === 'loading' ? 'rail.archivedLoading' : 'rail.archivedNone', only ? { word: t(WORDS[only]) } : {})); return one.section;
  }
  // The first of those that came gets the keyboard, when the last line had it.
  function arrived(host) {
    const first = fresh && [...host.querySelectorAll('li.steward-board-thread[data-session-id]')].find(li => !fresh.has(li.dataset.sessionId)); if (!first) return;
    fresh = null; const active = globalThis.document?.activeElement;
    if (!active || active === globalThis.document.body || active.classList?.contains('rail-older')) first.querySelector('.steward-board-thread-title')?.focus({ preventScroll: true });
  }

  // A line comes in above the one that the hand is on: the list is moved by as much, so that this one stays under the hand, if the new one is in sight even so.
  function steady(host) {
    const lines = () => [...host.querySelectorAll('li.steward-board-thread')], held = lines().find(li => { try { return li.matches(':hover') || li.contains(globalThis.document.activeElement); } catch { return false; } }), was = held?.getBoundingClientRect().top;
    return id => {
      let pane = held?.isConnected ? host : null; while (pane && !(pane.scrollHeight > pane.clientHeight && /auto|scroll/.test(globalThis.getComputedStyle(pane).overflowY))) pane = pane.parentElement;
      const by = pane ? held.getBoundingClientRect().top - was : 0; if (!(by > 0)) return;
      const fresh = lines().find(li => li.dataset.sessionId === id); pane.scrollTop += by; if (fresh.getBoundingClientRect().top < pane.getBoundingClientRect().top) pane.scrollTop -= by;
    };
  }

  /* ───── the whole list ───── */
  // groups: the tasks of steward-board.js with their rows. only, kept: one of the numbers on top is pressed. own: the steward opened this thread, not the person.
  function paint(host, groups, selected, { only = '', kept = '', own = false } = {}) {
    hand.hear(host); pick.hear(host);
    const facts = [], now = Date.now(), here = String(selected || ''), before = known, put = away?.rows() || null; known = new Map();
    for (const group of put ? put.map(row => ({ missionId: row.missionId, title: row.missionTitle || '', threadCount: 1, rows: [row] })) : groups) for (const row of group.rows) {
      const id = String(row.sessionId), word = wordOf(row), several = group.rows.length > 1 || group.threadCount > 1, folder = row.missionWorkspace?.ruyiOwned === true && folderKey(row.missionWorkspace.path) === folderKey(row.cwd) ? '' : row.cwd;
      known.set(id, { row, group });
      facts.push({ id, task: several ? group.missionId : '', title: group.title, folder, name: threadShownTitle(row, ''), at: Date.parse(row.updatedAt) || 0, since: Date.parse(row.since) || 0, born: row.createdAt, pinned: pinnedOf(row), older: row.older === true, kind: kindOf(row) || (word.mark === 'done' && word.need && row.older !== true ? 'done' : '') });
    }
    let rose = '';   // the last one that began to wait while the hand was in the list
    const of = new Map(facts.map(fact => [fact.id, fact])), there = new Set(plan ? idsIn(plan) : []);
    names = folderNames(facts.map(fact => fact.folder)); where = put || view.by === 'folder' || only ? new Set() : needFolder(facts, view.where);
    // The person opened a thread that lies in a task: the task is open. He may fold it again; then only this thread stands beneath it.
    if (here !== was) { was = here; const fact = of.get(here); if (fact?.task && !fact.kind && !own && !open.has(fact.task)) { open.add(fact.task); save(); } }
    const next = () => place(facts, { by: put ? 'away' : view.by, only, kept, here, limit, now });
    // more: the person pressed the last line. What he asked for comes once, from here and then from the service, and only old threads are of it: what else
    // has happened meanwhile waits for the hand to go, as ever.
    if (!plan || anew || !hand.on()) { plan = next(); more = false; }
    else {
      if (more) { plan = grow(plan, next(), { may: id => { const fact = of.get(id); return fact.older || !fact.kind && dayOf(fact.at, now) === 3; }, isOpen: task => open.has(task) }); more = Boolean(older?.waits()); }
      if (of.has(here) && !there.has(here) && !idsIn(plan).includes(here)) plan = enter(plan, next(), here);
      plan = without(plan, id => !of.has(id) && (removed(id) || !before.has(id)));
      const inView = new Set(plan.parts.flatMap(part => part.entries).flatMap(one => (!one.task ? [one.id] : open.has(one.task) ? one.ids : [here])));
      for (const fact of facts) if (fact.kind === 'wait' && !inView.has(fact.id)) { const woken = wake(plan, next(), fact.id); if (woken !== plan) { plan = woken; rose = fact.id; } }
    }
    anew = false; for (const id of idsIn(plan)) if (!known.has(id)) known.set(id, before.get(id));   // gone meanwhile, by another page: it stays until the hand is away

    const still = rose ? steady(host) : () => {}, units = new Map(), map = new Map(), all = [];
    const thread = (id, kid = false) => {
      const { row, group } = known.get(id), [key, unit] = line({ ...group, key: id, rows: [row] }, selected); units.set(key, unit);
      return dress(unit.nodes[0], row, selected, { kid, two: plan.two.has(id), gone: !of.has(id), task: group.rows.length > 1 || group.threadCount > 1 ? group.title : '' });
    };
    const jobs = new Map(); for (const fact of facts) if (fact.task) { const all = jobs.get(fact.task); if (all) all.push(fact); else jobs.set(fact.task, [fact]); }
    const button = plan.parts.length && !only && !put ? orderButton() : null; const had = order && globalThis.document?.activeElement === order, seat = plan.parts.find(part => part.kind === 'day' || part.kind === 'folders') || plan.parts.find(part => part.kind === 'pinned') || plan.parts[0];
    for (const part of plan.parts) {
      const entry = heading(map, { ...part, only }), nodes = [];
      for (const one of part.entries) {
        if (!one.task) { nodes.push(thread(one.id)); continue; }
        nodes.push(taskLine(map, one, jobs.get(one.task) || [], Math.max(0, ...(one.ids.length ? one.ids.map(id => Date.parse(known.get(id).row.updatedAt) || 0) : (jobs.get(one.task) || []).map(fact => fact.at)))));
        for (const id of one.ids) if (open.has(one.task) || id === here) nodes.push(thread(id, true));
      }
      if (entry.head) { const end = part.kind === 'away' ? entry.head.lastChild : part === seat ? button : null; reconcile(entry.head, [entry.name, end].filter(Boolean)); }
      reconcile(entry.list, nodes); reconcile(entry.section, [entry.head, entry.list].filter(Boolean)); all.push(entry.section);
    }
    if (only && !all.length || put && (!put.length || away.state() === 'failed')) all.push(instead(map, only));
    const end = only ? null : put ? tail(0, map, away) : tail(plan.hidden, map); if (end) all.push(end);
    hand.draws(() => { reconcile(host, all); if (had && order.isConnected) order.focus({ preventScroll: true }); });
    still(rose);
    sections = map; keys.settle(host, here); arrived(host); pick.draw();
    return { units, sections: new Map(map) };
  }

  return Object.freeze({
    paint, dress, tail, apply, hand,
    // A thread at work says something new: its own line is filled in place.
    live(li, row) { const entry = worn.get(li); if (entry) dress(li, row, was, entry.how); },
    settle: host => { pick.hear(host); keys.settle(host, was); },
    spoken(li) { const row = known.get(li.dataset.sessionId)?.row || worn.get(li)?.row; if (row) this.live(li, row); },   // chosen or let go: its name says so at once
    again() { sections = new Map(); order = null; plan = null; },   // another look, another language
    rowOf: id => known.get(id)?.row || null,
  });
}
