// What a thread is given to remember (4.0). Four fields of the thread say it:
//   memoriesExplicit, memories   looked up for each message (false), or the list the person has chosen by hand. An empty list: memory is off for this thread.
//   memoryExclusions             what the person took away from it, one by one: [{ id, scope, projectKey?, born?, taken? }]
//   memoryPins                   what it gets with every message: [{ id, scope: 'global' | 'project' | 'steward', projectKey?, born?, by: 'person' | 'steward', why, at }]
// The rules, in this one place for the prompt (06d), the page and the steward (13k1):
//   · one writer: changeThreadMemory, called by storeThreadMemories (13k1) for one change after the other, each against the thread as it is stored then. Every
//     other save of a thread keeps what stands on the disk (02 saveSession), and who runs for a while looks again before he sends (applyThreadMemory, 02d).
//   · a pinned memory goes along with every turn, before those that are found by the words of the message; it does not take their place.
//   · what the person took away is never given, whoever pinned it. Only the person takes it back, one by one: that something is missing in a list says nothing.
//     It goes out of a list chosen by hand as well: version 3.5 knows only that list.
//   · a row means one note and no other: one that was written later under the same id gets nothing of what was meant for the former, and is kept away like it.
//   · the steward pins and unpins his own. He does not unpin what the person pinned, and pins nothing where the person has switched memory off for the
//     thread or has chosen by hand what it gets.
//   · scope 'steward': one entry of what the steward knows about the person (13j). The thread gets the text, never the store.
//   · whether a memory may be seen at all (deleted, run out, note of another project) is decided by 06d and 13k1, not here.
// A thread without pins has no such field and is stored as before. Version 3.5 leaves that field alone and drops `born` and `taken` from the others.
// Pure functions with no edge to any other module: 02, 05 and 06d use them, and what they need of the folders (06da) is bound late.
const ThreadMemoryHooks = {};   // idsSince, storedFor, stoodAt, keyFor: 06da. stewardEntries({ pins, cwd, config }), stewardCurrent(entries, cwd), forNewThread(session, args, ctx, config, { userSaid }), withMessage(sessionId, args, ctx, config), bindAct(act, { session, config }), forLibrary(sessionId, registry, cwd), handleApiRoutes(req, res, pathname): 13k1
const THREAD_MEMORY_PINS_MAX = 64, THREAD_MEMORY_OFF_MAX = 256, THREAD_MEMORY_LIST_MAX = 1024;   // the last: 01c MEMORY_FIXED_SELECTION_HARD_MAX
const THREAD_MEMORY_ID = /^[A-Za-z0-9_-]{1,64}$/, THREAD_MEMORY_FIELDS = Object.freeze(['memories', 'memoriesExplicit', 'memoryExclusions', 'memoryPins']);
// A memory as a thread names it: a note of the library for all projects or for one, or one entry of what the steward knows about the person.
// Older versions write the last kind back as a note of a project without its key; no such note has been stored since the key is there.
function threadMemoryScope(raw) {
  if (raw && (raw.scope === 'global' || raw.scope === 'steward')) return raw.scope;
  return raw && !raw.projectKey && /^smem_[0-9a-f]{16}$/.test(String(raw.id || '')) ? 'steward' : 'project';
}
const threadMemoryRowKey = row => threadMemoryScope(row) + ':' + String((row && row.id) || '').trim();
// Two notes can have one id, in two projects or one after the other: a thread may have a row for each of them.
const threadMemoryOwnKey = row => [threadMemoryRowKey(row), (row && row.projectKey) || '', (row && row.born) || ''].join('|');
// When a note was written first, in one spelling: a file written by hand can have "2026-01-01", and a move writes it out in full.
const threadMemoryBorn = value => { const text = String(value || ''), at = text.length === 24 && text.endsWith('Z') ? NaN : Date.parse(text); return Number.isFinite(at) ? new Date(at).toISOString() : text; };
// Only a day, written by hand: two notes that have nothing to do with each other can have the same one.
const threadMemoryDay = born => /T00:00:00\.000Z$/.test(born);
const threadMemoryWhy = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[\uD800-\uDBFF]$/, '');
// 'off': the person has switched memory off for this thread. 'fixed': the person has chosen the list by hand. 'auto': looked up for each message.
function threadMemoryMode(session) {
  if (!session || session.memoriesExplicit !== true) return 'auto';
  return Array.isArray(session.memories) && session.memories.length ? 'fixed' : 'off';
}
// The four fields as they may stand in a thread, whoever wrote them. more: what the kind of row keeps besides the note it means.
function cleanThreadMemoryRows(list, max, scopeOf, more = () => ({})) {
  const rows = [], seen = new Set();
  for (const raw of (Array.isArray(list) ? list : [])) {
    const id = String((raw && typeof raw === 'object' && raw.id) || '').trim(), scope = scopeOf(raw);
    if (!THREAD_MEMORY_ID.test(id)) continue;
    const projectKey = String(raw.projectKey || '').trim(), born = threadMemoryBorn(raw.born);
    const row = { id, scope, ...(scope === 'project' && /^[a-f0-9]{16}$/.test(projectKey) ? { projectKey } : {}), ...(scope !== 'steward' && /^[0-9T:.Z+-]{10,40}$/.test(born) ? { born } : {}), ...more(raw) }, key = threadMemoryOwnKey(row);
    if (seen.has(key)) continue;
    seen.add(key); rows.push(row);
    if (rows.length >= max) break;
  }
  return rows;
}
const cleanThreadMemoryPins = list => cleanThreadMemoryRows(list, THREAD_MEMORY_PINS_MAX, threadMemoryScope, raw => ({ by: raw.by === 'person' ? 'person' : 'steward', why: threadMemoryWhy(raw.why), at: String(raw.at || '').slice(0, 40) }));
const cleanThreadMemory = session => ({ memories: cleanThreadMemoryRows(session?.memories, THREAD_MEMORY_LIST_MAX, raw => (raw?.scope === 'global' ? 'global' : 'project')), memoriesExplicit: session?.memoriesExplicit === true,
  memoryExclusions: cleanThreadMemoryRows(session?.memoryExclusions, THREAD_MEMORY_OFF_MAX, threadMemoryScope, raw => (typeof raw.taken === 'boolean' ? { taken: raw.taken } : {})),
  ...(session?.memoryPins === undefined ? {} : { memoryPins: cleanThreadMemoryPins(session.memoryPins) }) });
// Puts these four into a thread. true: something in it is different now.
function putThreadMemory(session, fields) {
  let changed = false;
  for (const key of THREAD_MEMORY_FIELDS) {
    if (JSON.stringify(session[key]) === JSON.stringify(fields[key])) continue;
    if (fields[key] === undefined) delete session[key]; else session[key] = structuredClone(fields[key]);
    changed = true;
  }
  return changed;
}

// ── Which note a row means ──
// A note keeps the time it was written first (createdAt) through everything: an edit, another id after two folders were joined, the move between its project and
// "all projects". A row keeps that as `born`, and with it the note is known wherever it is now. Rows from before 4.0 have none, for them the place has to do:
// where it stands, or where it stood before it was moved (movedFrom, 06d).
//   5  the same note, known to have left the place that the row names: the one that stands there now is not meant    4  the same note, at that place or known to have left it
//   3  the same note, by the time it was written alone: of two copies with other words in one project another one can be 4, and then that one is meant
//   2  the one that stands at that place now, or stood there before it was moved, though it is another one, written later under the same id
//   1  one of that id at another place, and when it was written is not known: perhaps it was moved there    0  another note
// To give takes 3, to keep away 1. note: { id, scope, projectKey?, born? }, or an entry of the library. folderKey: the folder of the thread.
function threadMemoryLevel(row, note, folderKey) {
  const scope = threadMemoryScope(row), at = threadMemoryScope(note), id = String(row.id || ''), home = note.projectKey || folderKey, noteBorn = threadMemoryBorn(note.born || note.createdAt), rowBorn = threadMemoryBorn(row.born);
  if (scope === 'steward' || at === 'steward') return scope === at && id === note.id ? 3 : 0;
  const both = Boolean(rowBorn && noteBorn), alike = both && (rowBorn === noteBorn || (note.alsoBorn || []).includes(rowBorn)), was = note.movedFrom || [];
  const ids = scope === 'project' || alike ? ThreadMemoryHooks.idsSince(id, row.projectKey || folderKey) : [id], here = scope === at && (scope === 'global' || !row.projectKey || ThreadMemoryHooks.storedFor(row.projectKey, home));
  const stood = was.some(from => from.scope === scope && ids.includes(from.id) && (scope === 'global' || !row.projectKey || ThreadMemoryHooks.stoodAt(id, row.projectKey, from)));   // where this row's own note was, not any project that is one with it by now
  const newest = scope === 'project' ? ids.at(-1) : id, sure = here && note.id === newest || stood, copy = Boolean(row.projectKey) && here && note.id !== newest && ids.includes(note.id), same = alike && (sure || !copy && !threadMemoryDay(rowBorn));   // of two with the same day only the one at this place, or that has left it, is surely meant; after two projects were put together the one of the newest id. copy: ours got another id then, so this is the one of the other project, a copy of it at most
  if (stood && !same) return both ? 2 : 5;
  // An older answer can still have the id that it had before two folders were joined; and a note can have been moved first and have got its new id there.
  if (!ids.includes(note.id)) return alike && (ThreadMemoryHooks.idsSince(note.id, home).includes(id) || was.some(from => from.id === id)) ? same ? sure ? 4 : 3 : 1 : 0;
  if (same) return sure ? 4 : 3;
  // By the place it is the note of the newest id, never another one that has the old id.
  if (here && note.id === ids.at(-1)) return both ? 2 : 3;
  return alike || !both && (here || scope !== at) ? 1 : 0;
}
// The library (loadMemoryRegistry) as the rows of a thread in this folder are looked up in it.
function threadMemoryLibrary(registry, folderKey) {
  const list = Array.isArray(registry) ? registry : [], byId = new Map(), byKey = new Map(list.map(entry => [entry.scope + ':' + entry.id, entry]));
  for (const entry of list) for (const id of new Set([entry.id, ...(entry.movedFrom || []).map(from => from.id)])) { const row = byId.get(id); if (row) row.push(entry); else byId.set(id, [entry]); }   // by the ids it had before as well
  return { folderKey, byId, byKey, sealed: new Set((registry && registry.sealed) || []), ...(registry?.unread ? { unread: true } : {}) };   // unread: a folder of it cannot be read at this moment, so nothing of it is given (threadMemoryGate)
}
// Its note is there and cannot be read at this moment, under the id that it has by now.
const threadMemorySealed = (row, lib) => lib.sealed.has(threadMemoryRowKey(threadMemoryScope(row) === 'project' ? { ...row, id: ThreadMemoryHooks.idsSince(String(row.id || ''), row.projectKey || lib.folderKey).at(-1) } : row));
// The notes a row means, the surest ones only. least: 1 to keep a note away, rather one too many; 3 to give one.
function threadMemoryFind(row, lib, least = 1) {
  if (threadMemoryScope(row) === 'steward') return [];
  let best = lib.sealed.has(threadMemoryRowKey(row)) ? 3 : least, found = [];   // it stands there and cannot be read now: so none at another place is meant
  for (const id of new Set([String(row.id || ''), ...ThreadMemoryHooks.idsSince(String(row.id || ''), row.projectKey || lib.folderKey)])) for (const note of lib.byId.get(id) || []) {
    const level = threadMemoryLevel(row, note, lib.folderKey);
    if (level > best) { best = level; found = [note]; } else if (level === best && !found.includes(note)) found.push(note);
  }
  return found;
}
// How sure it is, at best, which note of the library a row means.
const threadMemoryBest = (row, lib, least) => threadMemoryFind(row, lib, least).reduce((high, note) => Math.max(high, threadMemoryLevel(row, note, lib.folderKey)), least);
const threadMemoryOne = (row, lib) => { const found = threadMemoryFind(row, lib, 3); return found.find(note => note.scope === row.scope) || found[0] || null; };
// The note it names belongs to this folder, or to all of them.
const threadMemoryIsHere = (row, lib) => threadMemoryScope(row) !== 'project' || !row.projectKey || ThreadMemoryHooks.storedFor(row.projectKey, lib.folderKey);
// Two rows that can be compared by their words alone: what only one of them says does not part them.
const threadMemorySameRow = (a, b) => threadMemoryRowKey(a) === threadMemoryRowKey(b) && ['projectKey', 'born'].every(key => !a[key] || !b[key] || a[key] === b[key]);
// What the person took away: the keys of these notes as they are in the library now.
function threadMemoryAway(session, lib) {
  const away = new Set();
  for (const row of (Array.isArray(session?.memoryExclusions) ? session.memoryExclusions : [])) {
    if (!row || !row.id) continue;
    const found = threadMemoryFind(row, lib);
    for (const note of found) away.add(note.scope + ':' + note.id);
    const own = threadMemoryRowKey(row);   // not in the library at this moment: known by its own words, unless another note has them now
    if (!found.length && !lib.byKey.has(own) && threadMemoryIsHere(row, lib)) away.add(own);
  }
  return away;
}
// The pins that count now, each with the note it means (null for one of the steward's). Two can mean one note since two projects were put together: then the person's counts.
function threadMemoryGiven(session, lib, away = threadMemoryAway(session, lib)) {
  const mode = threadMemoryMode(session);
  if (mode === 'off') return [];
  return (Array.isArray(session?.memoryPins) ? session.memoryPins : []).filter(pin => pin && pin.id && (mode === 'auto' || pin.by === 'person'))
    .map(pin => ({ pin, note: threadMemoryOne(pin, lib) })).filter(({ pin, note }, _, all) => (pin.scope === 'steward' ? !away.has(threadMemoryRowKey(pin)) : note && !away.has(note.scope + ':' + note.id) && (pin.by === 'person' || !all.some(other => other.pin.by === 'person' && other.note === note))));
}
// May these still stand in what is sent for the thread? Asked again right before each request, also of what went out with an older one.
// Gives a function: entry - a row of a prompt (06d), or what a memory tool gave back (13k1) - to true or false.
function threadMemoryGate(session, lib) {
  const mode = threadMemoryMode(session); if (mode === 'off' || lib.unread) return () => false;   // unread: it cannot be read at this moment (13k2)
  const away = threadMemoryAway(session, lib), given = threadMemoryGiven(session, lib, away), pinned = new Set(given.map(({ pin }) => threadMemoryOwnKey(pin)));
  const off = (session.memoryExclusions || []).filter(row => row && row.id).map(row => ({ row, least: threadMemoryBest(row, lib, 1) }));
  const listed = mode === 'fixed' ? [...(session.memories || []), ...given.map(({ pin }) => pin)].map(row => ({ row, least: threadMemoryBest(row, lib, 3) })) : null;
  return entry => {
    if (!entry || !entry.id) return false;
    if (entry.pinned) return pinned.has(entry.pinned.of);
    if (threadMemoryScope(entry) === 'steward') return given.some(({ pin }) => threadMemoryRowKey(pin) === threadMemoryRowKey(entry));
    if (off.some(({ row, least }) => threadMemoryLevel(row, entry, lib.folderKey) >= least)) return false;
    return !listed || listed.some(({ row, least }) => threadMemoryLevel(row, entry, lib.folderKey) >= least);
  };
}
// Has something been taken from the thread between these two states of it? More of it is no matter: what was sent before is still right then.
function threadMemoryLess(then, now) {
  const was = threadMemoryMode(then), is = threadMemoryMode(now), fewer = (a, b) => (a || []).some(row => !(b || []).some(other => threadMemorySameRow(row, other)));
  return is === 'off' && was !== 'off' || is === 'fixed' && (was !== 'fixed' || fewer(then.memories, now.memories)) || fewer(then.memoryPins, now.memoryPins) || fewer(now.memoryExclusions, then.memoryExclusions);
}
// What a prompt keeps about a pinned one: who gave it and why, and which pin it was.
const threadMemoryPinned = pin => ({ by: pin.by, why: pin.why, of: threadMemoryOwnKey(pin) });

// ── What Claude Code is told ──
// It keeps its conversation itself, so a sentence it was given still stands further up there. The next turns say that it does not count any more. By id: the
// sentence itself is not said again. All of them, however many. taken: whether the thread had begun when it was taken away; rows of 3.5 do not know it, so they are
// named. Everything else that ends a gift (the steward took his back, the note was deleted or has run out, another list) nobody writes into the thread: 13k2 knows
// what the conversation was given, and names those of them that are gone. Conversations of before that are told that only what stands here now counts.
// checked: the library was read for this turn. counts(note): the thread may have it.
const threadMemoryMark = session => ({ taken: Number(session && session.turnSeq) > 0 });
const threadMemoryTaken = session => (threadMemoryMode(session) === 'off' ? [] : (Array.isArray(session && session.memoryExclusions) ? session.memoryExclusions : []).filter(row => row && row.id && row.taken !== false));
// How a note is called where another one can have the same id, one of this project and one for all: with its place.
const threadMemoryCalled = (row, rows) => (rows.some(other => other.id === row.id && threadMemoryScope(other) !== threadMemoryScope(row)) ? threadMemoryRowKey(row) : row.id);
function threadMemoryWithdrawn(session, checked, pack, { gone = [], library = null, counts = () => false } = {}) {
  const taken = threadMemoryTaken(session), names = rows => [...new Set(rows.map(row => {
    const now = library?.byKey.get(threadMemoryRowKey(row)), name = threadMemoryCalled(row, [...taken, ...gone, ...(library?.byId.get(row.id) || [])]);
    return now && counts(now) && threadMemoryOne(row, library) !== now ? pack.memoryFormer(name) : name;   // by that name there is another one that counts
  }))].join(', ');
  return [checked && threadMemoryMode(session) !== 'off' && Array.isArray(session.memoryPins) ? pack.memoryWithdrawn : '', taken.length ? pack.memoryTaken(names(taken)) : '', gone.length ? pack.memoryOutdated(names(gone)) : ''].filter(Boolean).join('\n');
}

// ── One change ──
// Gives { fields } to store, or { refused: code }, or { unchanged: true }. change.act:
//   give    the person: it is taken off the list of what was taken away, and pinned as his. The steward: pinned, unless the person has said otherwise.
//   take    the person: it goes out of the pins and out of the list chosen by hand, and is not given again until he says so. The steward: only his own pin goes.
//   allow   the person: no longer taken away. In a list chosen by hand it is put back; if memory was off, it is the first of a new list.
//   auto, off   the person: how the thread gets its memories. What was taken away stays away.
//   list    the person: this list and no other. What it names is no longer taken away. Only for who has seen the thread as it is (13k1 compares).
// entry: { id, scope, projectKey?, born? }, rows: several of them. max: how long a list chosen by hand may be.
// since: of the steward's pins only one that was made then (13k1 undo).
function changeThreadMemory(session, change, lib) {
  const outcome = oneThreadMemoryChange(session, change, lib);
  return outcome.fields ? { fields: settleThreadMemory({ ...session, ...outcome.fields }, lib, outcome.fields.gone) } : outcome;
}
function oneThreadMemoryChange(session, { act, entry, rows = [], by = 'person', why = '', at = '', since = '', max = THREAD_MEMORY_LIST_MAX }, lib) {
  const pins = Array.isArray(session.memoryPins) ? session.memoryPins : [], off = Array.isArray(session.memoryExclusions) ? session.memoryExclusions : [], list = Array.isArray(session.memories) ? session.memories : [];
  const mode = threadMemoryMode(session), person = by === 'person';
  if (act === 'auto' || act === 'off') return mode === act ? { unchanged: true } : { fields: { memories: [], memoriesExplicit: act === 'off' } };
  // Two rows name the same note if they lead to the same one in the library. One that is not there is known by its own words alone.
  const meant = one => { const note = threadMemoryScope(one) === 'steward' ? null : threadMemoryOne(one, lib); return (row, least) => (note ? threadMemoryFind(row, lib, least).includes(note) : threadMemorySameRow(row, one) && (row.projectKey || '') === (one.projectKey || '')); };
  if (act === 'list') {
    if (rows.length > max) return { refused: 'list_full' };
    const named = rows.map(meant);
    return { fields: { memories: rows, memoriesExplicit: true, memoryExclusions: off.filter(row => !named.some(same => same(row, 1))) } };
  }
  const same = meant(entry), pinned = pins.find(row => same(row, 3)), rest = pins.filter(row => !same(row, 3)), left = off.filter(row => !same(row, 1)), others = list.filter(row => !same(row, 3));
  const own = { id: entry.id, scope: threadMemoryScope(entry), ...(entry.scope === 'project' && entry.projectKey ? { projectKey: entry.projectKey } : {}), ...(entry.born && entry.scope !== 'steward' ? { born: entry.born } : {}) };
  const pin = { ...own, by: person ? 'person' : 'steward', why: person ? '' : threadMemoryWhy(why), at: String(at || '') };
  if (act === 'allow') {
    const back = left.length < off.length ? { memoryExclusions: left } : null;
    if (mode === 'auto' || own.scope === 'steward') return back ? { fields: back } : { unchanged: true };
    if (others.length < list.length) return back ? { fields: back } : { unchanged: true };
    if (list.length >= max) return { refused: 'list_full' };
    return { fields: { ...back, memories: [...list, own], memoriesExplicit: true } };
  }
  if (act === 'give') {
    if (mode === 'off') return { refused: 'memory_off' };
    if (person) {
      if (pinned?.by === 'person' && left.length === off.length) return { unchanged: true };
      if (!pinned && rest.length >= THREAD_MEMORY_PINS_MAX) return { refused: 'too_many' };
      return { fields: { memoryPins: pinned ? pins.map(row => (row === pinned ? pin : row)).filter(row => row === pin || !same(row, 3)) : [...pins, pin], memoryExclusions: left } };
    }
    if (left.length < off.length) return { refused: 'excluded_by_person' };
    if (mode === 'fixed') return { refused: 'fixed_by_person' };
    if (pinned) return { unchanged: true };
    if (rest.length >= THREAD_MEMORY_PINS_MAX) return { refused: 'too_many' };
    return { fields: { memoryPins: [...pins, pin] } };
  }
  if (act !== 'take') return { refused: 'unknown' };
  if (person) {
    if (!pinned && others.length === list.length && left.length < off.length) return { unchanged: true };
    if (left.length >= THREAD_MEMORY_OFF_MAX) return { refused: 'too_many_off' };
    // Out of the list as well, also a row whose note is not to be found here at the moment (another project): version 3.5 knows only the list.
    return { fields: { ...(Array.isArray(session.memoryPins) ? { memoryPins: rest } : {}), memoryExclusions: [...left, { ...own, ...threadMemoryMark(session) }], gone: list.filter(row => same(row, 3)) } };
  }
  // The person and he can each have given it, before two notes became one: then only his own goes.
  const his = pins.filter(row => row.by !== 'person' && same(row, 3) && (!since || row.at === since));
  if (!his.length) return { refused: !pinned ? 'not_pinned' : pinned.by === 'person' ? 'pinned_by_person' : 'not_changed' };
  return { fields: { memoryPins: pins.filter(row => !his.includes(row)) } };
}
// Along with each change: what was taken away goes out of the list chosen by hand, and rows that did not know it yet learn when their note was written first. The
// list names each note where it is now: version 3.5 goes by the place alone, and another note can stand at the former one.
function settleThreadMemory(session, lib, gone = []) {
  const learn = row => { const found = row.born || row.scope === 'steward' ? [] : threadMemoryFind(row, lib, 3); return found.length === 1 && found[0].createdAt ? { ...row, born: found[0].createdAt } : row; };
  const placed = row => { const note = threadMemoryOne(row, lib); return !note || note.scope === row.scope && note.id === row.id ? learn(row) : { id: note.id, scope: note.scope, ...(note.scope === 'project' ? { projectKey: ThreadMemoryHooks.keyFor(note.id, lib.folderKey) } : {}), born: note.createdAt || row.born }; };
  const away = threadMemoryAway(session, lib), fields = cleanThreadMemory(session), out = new Set(gone.map(threadMemoryOwnKey));
  let list = fields.memories.filter(row => { const note = threadMemoryOne(row, lib); return !out.has(threadMemoryOwnKey(row)) && !(note ? away.has(note.scope + ':' + note.id) : threadMemoryIsHere(row, lib) && away.has(threadMemoryRowKey(row))); });
  // An empty list means "off". With the last one gone, the notes that the person gave besides the list are the list; if there is none, memory is off.
  if (fields.memories.length && !list.length) list = threadMemoryGiven(session, lib, away).filter(row => row.note).map(row => row.pin);
  return cleanThreadMemory({ ...fields, memories: list.map(placed), memoryExclusions: fields.memoryExclusions.map(learn), ...(fields.memoryPins ? { memoryPins: fields.memoryPins.map(learn) } : {}) });
}

// The part of the prompt with the pinned ones. It has the room of the memory index (memoryIndexCharCap) before the others; what does not fit is named.
// words: { header, headerShort, by(pin), steward, left(names, more) }. byId: rows without a path. Gives { text, left: [keys that did not fit] }.
function renderThreadMemory(entries, { byId, cap, words, clean, tag = () => '' }) {
  if (!entries.length) return { text: '', left: [] };
  const OPEN = '\n<workbench-memory-given>\n', CLOSE = '\n</workbench-memory-given>';
  const nameOf = entry => entry.scope === 'steward' ? '' : clean(String(entry.name || entry.id)).replace(/\s+/g, ' ').trim().slice(0, 120);
  const rows = entries.map(entry => {
    const says = clean(String(entry.description || '')).replace(/\s+/g, ' ').trim(), name = nameOf(entry);
    return { entry, line: '- ' + (name && name !== says ? name + ' ' : '') + '[' + entry.id + '](' + (entry.scope === 'steward' ? words.steward : byId ? entry.scope : entry.file) + '):' + (says || name) + tag(entry) + ' — ' + clean(words.by(entry.pinned)) };
  });
  const short = entry => (nameOf(entry).slice(0, 40) + ' [' + entry.id + ']').trim();   // one of the steward's has no name: its words are not put into the line that says they did not fit
  const compose = (header, kept, out) => {
    let left = '';
    if (out.length) {
      const names = out.map(row => short(row.entry));
      for (let n = names.length; n >= 0; n--) {
        left = '\n' + words.left(names.slice(0, n), names.length - n);
        if ((header + OPEN + kept.map(row => row.line).join('\n') + left + CLOSE).length <= cap) break;
      }
    }
    return header + OPEN + (kept.map(row => row.line).join('\n') + left).replace(/^\n/, '') + CLOSE;
  };
  for (const header of [words.header, words.headerShort]) {
    let kept = rows.slice(), out = [];
    for (;;) {
      const text = compose(header, kept, out);
      if (text.length <= cap) { if (kept.length || header === words.headerShort) return { text, left: out.map(row => threadMemoryRowKey(row.entry)) }; break; }
      if (!kept.length) break;
      // What the person gave stays longest; of the others the longest row goes first, then most of them stay. It is named all the same.
      const from = kept.some(row => row.entry.pinned?.by !== 'person') ? kept.filter(row => row.entry.pinned?.by !== 'person') : kept;
      const longest = from.reduce((a, b) => (b.line.length >= a.line.length ? b : a));
      kept = kept.filter(row => row !== longest); out = rows.filter(row => !kept.includes(row));
    }
  }
  return { text: '', left: rows.map(row => threadMemoryRowKey(row.entry)) };
}
