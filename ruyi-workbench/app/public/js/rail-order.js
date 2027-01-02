'use strict';
// Where each thread stands in the list on the left (4.0, the new look). Pure: no page, no clock of its own, no request. rail-list.js draws what comes out of here.
//   place      the whole order, as it is when nobody's hand is in the list
//   grow       the order somebody has before him and what he asked for besides: nothing that stands there moves
//   enter      the same, and one thread more, where it belongs: the one that the person has just opened
//   wake       the same, and one thread that begins to wait for the person: it does not wait for the hand to go
//   without    the same order without some of its threads
// A fact is one thread: { id, task, title, folder, name, at, since, born, kind, pinned, older }.
//   task, title   the task it belongs to when that has several threads, else ''
//   kind          wait | fail | run | queue | done while it stands under "now" (done: finished, and nobody has looked), '' for the rest
//   at, since     when it was used last, when its state began (ms); born: when it was made (text)
//   older         it came with a part that the person asked for (rail-rows.js, createOlder)

// Under "now" in this order, and the worst state of a task is the first of these.
export const KINDS = Object.freeze(['wait', 'fail', 'run', 'queue', 'done']);
const TWO = ['wait', 'fail'];   // these say in a line of their own what they wait for, or why it failed
export const IN_SIGHT = 40, PART = 60;   // so many stay in sight however old they are; so many more with each press on the last line

const midnight = ms => new Date(ms).setHours(0, 0, 0, 0), order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// 0 today, 1 yesterday, 2 the last seven days, 3 before that. By the days of the calendar: a day with a changed clock is a day, too.
export function dayOf(at, now) {
  const days = Math.round((midnight(now) - midnight(at)) / 86400000);
  return days <= 0 ? 0 : days === 1 ? 1 : days < 7 ? 2 : 3;
}
const newest = (a, b) => b.at - a.at || order(a.id, b.id), begun = (a, b) => (b.since || b.at) - (a.since || a.at) || order(a.id, b.id);
// The threads of one task are its steps: in the order in which they were made, which never changes.
const made = (a, b) => order(String(a.born || ''), String(b.born || '')) || order(a.id, b.id);
export const worstOf = kinds => KINDS.find(kind => kinds.includes(kind)) || '';
const isLive = fact => KINDS.includes(fact.kind);

/* ───── folders ───── */
const plain = path => String(path || '').replace(/\\/g, '/').replace(/\/+$/, '');
export const folderKey = path => plain(path).toLowerCase();
// Each folder by its own name; two different ones of the same name have the folder above before it.
export function folderNames(paths) {
  const all = new Map(), last = path => path.split('/').pop() || path, twice = new Map();
  for (const path of paths) if (path && !all.has(folderKey(path))) all.set(folderKey(path), plain(path));
  for (const path of all.values()) twice.set(last(path).toLowerCase(), (twice.get(last(path).toLowerCase()) || 0) + 1);
  return new Map([...all].map(([key, path]) => [key, twice.get(last(path).toLowerCase()) > 1 && path.includes('/') ? path.split('/').slice(-2).join('/') : last(path)]));
}
// Which threads say their folder beside the name: all that stand alone, when the person wants it; else those that begin like another one in another folder.
export function needFolder(facts, all = false) {
  const alone = facts.filter(fact => !fact.task), begins = name => { const text = String(name || '').trim().toLowerCase(); return /[⺀-鿿]/.test(text.slice(0, 3)) ? text.slice(0, 3) : text.slice(0, 10); }, where = new Map();
  for (const fact of alone) { const start = begins(fact.name), kept = where.get(start) || new Set(); kept.add(folderKey(fact.folder)); where.set(start, kept); }
  return new Set(alone.filter(fact => fact.folder && !isLive(fact) && (all || where.get(begins(fact.name)).size > 1)).map(fact => fact.id));
}

/* ───── the order ───── */
// → { parts, two, hidden }. A part is { key, kind, entries }, an entry one thread { id } or one task { task, title, ids }.
//   kind: now | pinned | day (day: 0–3) | folders (the heading above them, empty) | folder (folder) | only | away
//   two: the threads that have a second line here. hidden: how many old ones are left out (limit).
// by: time | folder | away (what was put away, newest first). only: one of KINDS, these alone; kept: one that stays among them. here: the thread one is in.
export function place(facts, { by = 'time', only = '', kept = '', here = '', limit = IN_SIGHT, now = Date.now() } = {}) {
  const live = facts.filter(isLive).sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || begun(a, b)), two = new Set(live.filter(fact => TWO.includes(fact.kind)).map(fact => fact.id));
  const one = fact => ({ id: fact.id });
  if (by === 'away') return { parts: [{ key: 'away', kind: 'away', entries: [...facts].sort(newest).map(one) }], two: new Set(), hidden: 0 };   // its heading is there without any, too: it has the way back
  if (only) { const some = facts.filter(fact => fact.kind === only || fact.id === kept).sort(begun); return { parts: some.length ? [{ key: 'only', kind: 'only', entries: some.map(one) }] : [], two, hidden: 0 }; }

  // What is quiet. By time a task is one line, where its thread that was used last stands; by folder each thread stands in its folder.
  const groups = new Map();
  for (const fact of facts.filter(fact => !isLive(fact)).sort(newest)) {
    const key = by === 'time' && fact.task ? 'm:' + fact.task : 's:' + fact.id, group = groups.get(key);
    if (group) { group.facts.push(fact); group.pinned ||= fact.pinned; } else groups.set(key, { at: fact.at, day: dayOf(fact.at, now), pinned: Boolean(fact.pinned), facts: [fact], folder: fact.folder, task: by === 'time' ? fact.task : '', title: fact.title });
  }
  let seen = 0, hidden = 0;
  const shown = [...groups.values()].filter(group => {
    const stays = group.day < 3 || group.pinned || seen < limit || group.facts.some(fact => fact.id === here);
    if (stays) seen += group.facts.length; else hidden += group.facts.length;
    return stays;
  });
  const entry = group => (group.task ? { task: group.task, title: group.title, ids: [...group.facts].sort(made).map(fact => fact.id) } : one(group.facts[0]));
  const ordered = [...shown.filter(group => group.pinned), ...shown.filter(group => !group.pinned)], parts = [];
  if (live.length) parts.push({ key: 'now', kind: 'now', entries: live.map(one) });
  if (by === 'folder') {
    if (ordered.length) parts.push({ key: 'folders', kind: 'folders', entries: [] });
    const folders = new Map(shown.map(group => [folderKey(group.folder), []])); for (const group of ordered) folders.get(folderKey(group.folder)).push(group);
    for (const [key, some] of folders) parts.push({ key: 'f:' + key, kind: 'folder', folder: some[0].folder, entries: some.map(entry) });
  } else {
    const pinned = shown.filter(group => group.pinned); if (pinned.length) parts.push({ key: 'pinned', kind: 'pinned', entries: pinned.map(entry) });   // below a heading of their own: their date has nothing to do with today
    for (let day = 0; day < 4; day += 1) { const some = shown.filter(group => !group.pinned && group.day === day); if (some.length) parts.push({ key: 'd:' + day, kind: 'day', day, entries: some.map(entry) }); }
  }
  return { parts, two, hidden };
}

export const idsIn = plan => plan.parts.flatMap(part => part.entries.flatMap(entry => entry.ids || [entry.id]));
const copied = plan => plan.parts.map(part => ({ ...part, entries: part.entries.map(entry => (entry.ids ? { ...entry, ids: [...entry.ids] } : entry)) }));
// The person asked for more (the last line) while his hand is in the list. What next has of that (may) and plan has not stands behind everything else: a part
// that is further up is begun once more at the end, and a task that stands open gets its older threads when the hand has gone. hidden: how many are left now.
export function grow(plan, next, { may = () => true, isOpen = () => false } = {}) {
  const here = new Set(idsIn(plan)), parts = copied(plan), jobs = new Map(parts.flatMap(part => part.entries).filter(entry => entry.task).map(entry => [entry.task, entry])), news = id => !here.has(id) && may(id); let later = 0;
  for (const part of next.parts) for (const entry of part.entries) {
    const ids = entry.ids ? entry.ids.filter(news) : news(entry.id) ? [entry.id] : [], job = entry.ids && jobs.get(entry.task); if (!ids.length) continue;
    if (job) { if (isOpen(entry.task)) later += ids.length; else job.ids.push(...ids); continue; }
    let to = parts.at(-1)?.key.replace(/\+$/, '') === part.key ? parts.at(-1) : null;
    if (!to) { let { key } = part; while (parts.some(one => one.key === key)) key += '+'; parts.push(to = { ...part, key, entries: [] }); }
    to.entries.push(entry.ids ? { ...entry, ids } : entry);
  }
  return { parts, two: plan.two, hidden: next.hidden + later };
}
export function enter(plan, next, id) {
  const parts = copied(plan), part = next.parts.find(one => one.entries.some(entry => entry.id === id || entry.ids?.includes(id))), entry = part?.entries.find(one => one.id === id || one.ids?.includes(id)); if (!entry) return plan;
  const job = entry.ids && parts.flatMap(one => one.entries).find(one => one.task === entry.task), to = parts.find(one => one.key === part.key);
  if (job) job.ids.push(id); else if (to) to.entries.push(entry.ids ? { ...entry, ids: [id] } : entry); else parts.push({ ...part, entries: [entry.ids ? { ...entry, ids: [id] } : entry] });
  return { ...plan, parts, two: new Set([...plan.two, ...(next.two.has(id) ? [id] : [])]) };
}
// It comes in at the end of 「now」 (or of the one kind that is shown), also out of a task that is folded; every other line stays where it is among the others.
export function wake(plan, next, id) {
  const part = next.parts.find(one => one.entries.some(entry => entry.id === id)), parts = copied(plan); if (!part) return plan;
  for (const { entries } of parts) for (const entry of entries) if (entry.ids) entry.ids = entry.ids.filter(one => one !== id);   // the line of the task stays, also when this was its last one
  const to = parts.find(one => one.key === part.key); if (to) to.entries.push({ id }); else parts.unshift({ ...part, entries: [{ id }] });
  return { ...plan, parts, two: new Set([...plan.two, ...(next.two.has(id) ? [id] : [])]) };
}
export function without(plan, gone) {
  const parts = plan.parts.map(part => ({ ...part, entries: part.entries.map(entry => (entry.ids ? { ...entry, ids: entry.ids.filter(id => !gone(id)) } : entry)).filter(entry => (entry.ids ? entry.ids.length : !gone(entry.id))) }));
  return { ...plan, parts: parts.filter(part => part.entries.length || part.kind === 'folders' || part.kind === 'away') };
}
