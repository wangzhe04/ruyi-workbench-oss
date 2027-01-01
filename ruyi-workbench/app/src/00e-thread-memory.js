// Which memories a thread is given for sure (4.0). Beside the automatic selection of 06d a thread can have pins:
//   memoryPins: [{ id, scope: 'global' | 'project' | 'steward', projectKey?, by: 'person' | 'steward', why, at }]
// The rules, in this one place for the prompt (06d), the page and the steward (13k1):
//   · a pinned memory goes along with every turn, before those that are found by the words of the message; it does not take their place.
//   · what the person took away from the thread (memoryExclusions) is never given, whoever pinned it. Only the person takes it back, one by one: switching
//     memory off and on again, or choosing another list by hand, does not (threadMemoryOffAfter). A note that is moved to another scope is still the same one.
//   · the steward pins and unpins his own. He does not unpin what the person pinned, and pins nothing where the person has switched memory off for the
//     thread or has chosen by hand what it gets (memoriesExplicit).
//   · scope 'steward': one entry of what the steward knows about the person (13j). The thread gets the text, never the store.
//   · whether a memory may be seen at all (deleted, run out, note of another project) is decided by 06d and 13k1, not here.
// A thread without pins has no such field and is stored as before. Older versions leave the field alone.
// Pure functions with no edge to any other module: 02, 05 and 06d use them, and what they need of the folders (06da) is bound late.
const ThreadMemoryHooks = {};   // idsSince, storedFor: 06da. stewardEntries({ pins, cwd, config }), stewardCurrent(entries, cwd), forNewThread(session, wanted, ctx, config), withMessage(sessionId, wanted, ctx, config), actShows(args, config), handleApiRoutes: 13k1
const THREAD_MEMORY_PINS_MAX = 64, THREAD_MEMORY_OFF_MAX = 256;
// A memory as a thread names it: a note of the library for all projects or for one, or one entry of what the steward knows about the person.
// Older versions write the last kind back as a note of a project without its key; no such note has been stored since the key is there.
function threadMemoryScope(raw) {
  if (raw && (raw.scope === 'global' || raw.scope === 'steward')) return raw.scope;
  return raw && !raw.projectKey && /^smem_[0-9a-f]{16}$/.test(String(raw.id || '')) ? 'steward' : 'project';
}
const threadMemoryRowKey = row => threadMemoryScope(row) + ':' + String((row && row.id) || '').trim();
// A note can be moved between its project and "all projects": it keeps its id, and a thread still names it with the scope it had.
// has: the keys of everything that is in the library now, also of what cannot be read.
const threadMemoryOther = key => (key.startsWith('global:') ? 'project:' + key.slice(7) : key.startsWith('project:') ? 'global:' + key.slice(8) : '');
const threadMemoryKeyNow = (key, has) => (has && !has.has(key) && has.has(threadMemoryOther(key)) ? threadMemoryOther(key) : key);
const threadMemoryKeyWas = (key, has) => (has && has.has(key) && threadMemoryOther(key) && !has.has(threadMemoryOther(key)) ? threadMemoryOther(key) : '');
const threadMemoryLibraryKeys = registry => new Set([...(Array.isArray(registry) ? registry : []).map(entry => entry.scope + ':' + entry.id), ...((registry && registry.sealed) || [])]);
const threadMemoryWhy = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[\uD800-\uDBFF]$/, '');
// 'off': the person has switched memory off for this thread. 'fixed': the person has chosen the list by hand. 'auto': looked up for each message.
function threadMemoryMode(session) {
  if (!session || session.memoriesExplicit !== true) return 'auto';
  return Array.isArray(session.memories) && session.memories.length ? 'fixed' : 'off';
}
// What the person took away after the thread had begun. Claude Code keeps its conversation itself: the sentence still stands further up there, so the next
// turns say that it does not count any more. By id: the sentence itself is not said again.
const threadMemoryMark = session => (Number(session && session.turnSeq) > 0 ? { taken: true } : {});
const threadMemoryTaken = session => (threadMemoryMode(session) === 'off' ? [] : (Array.isArray(session && session.memoryExclusions) ? session.memoryExclusions : []).filter(row => row && row.taken === true).map(row => row.id).slice(-20));
// The same for everything else that ends a gift: the steward took his back, the note was deleted, vetoed, has run out, the steward is switched off. Nobody
// writes that into the thread, so its turns say that only what stands here now counts. checked: the library was read for this turn.
function threadMemoryWithdrawn(session, checked, pack) {
  const taken = threadMemoryTaken(session);
  return [checked && threadMemoryMode(session) !== 'off' && Array.isArray(session.memoryPins) ? pack.memoryWithdrawn : '', taken.length ? pack.memoryTaken(taken.join(', ')) : ''].filter(Boolean).join('\n');
}
function cleanThreadMemoryPins(list, idRule) {
  const pins = [], seen = new Set();
  for (const raw of (Array.isArray(list) ? list : [])) {
    const id = String((raw && typeof raw === 'object' && raw.id) || '').trim(), scope = threadMemoryScope(raw), key = scope + ':' + id;
    if (!idRule.test(id) || seen.has(key)) continue;
    seen.add(key);
    pins.push({ id, scope, ...(scope === 'project' && /^[a-f0-9]{16}$/.test(String(raw.projectKey || '')) ? { projectKey: String(raw.projectKey) } : {}),
      by: raw.by === 'person' ? 'person' : 'steward', why: threadMemoryWhy(raw.why), at: String(raw.at || '').slice(0, 40) });
    if (pins.length >= THREAD_MEMORY_PINS_MAX) break;
  }
  return pins;
}
// The pins that count now. excluded: the keys the person took away (06d memoryExclusionSet).
function threadMemoryPins(session, excluded = new Set()) {
  const mode = threadMemoryMode(session);
  if (mode === 'off') return [];
  return (Array.isArray(session && session.memoryPins) ? session.memoryPins : []).filter(pin => pin && pin.id && (mode === 'auto' || pin.by === 'person')
    && ![pin.id, ...(pin.scope === 'project' && pin.projectKey ? ThreadMemoryHooks.idsSince(pin.id, pin.projectKey) : [])].some(id => excluded.has(threadMemoryScope(pin) + ':' + id)));
}
// Under which key the note of a pin stands now: joined folders can have given it another id, and it can have been moved to the other scope.
const threadMemoryPinKey = (pin, has) => threadMemoryKeyNow(threadMemoryScope(pin) + ':' + (threadMemoryScope(pin) === 'project' && pin.projectKey ? ThreadMemoryHooks.idsSince(pin.id, pin.projectKey).at(-1) : pin.id), has);
// Pins of notes in the library, as rows for the choice of 06d: the note it is now, and never one of another project that has the same id.
const threadMemoryLibraryPins = (session, excluded, folderKey, has) => threadMemoryPins(session, excluded)
  .filter(pin => pin.scope === 'global' || pin.scope === 'project' && (!pin.projectKey || ThreadMemoryHooks.storedFor(pin.projectKey, folderKey)))
  .map(pin => ({ key: threadMemoryPinKey(pin, has), pin })).filter(row => !excluded.has(row.key))
  .map(({ key, pin }) => ({ id: key.slice(key.indexOf(':') + 1), scope: key.slice(0, key.indexOf(':')), pin }));
// What a prompt keeps about a pinned one: who gave it and why, and which pin it was.
const threadMemoryPinned = pin => ({ by: pin.by, why: pin.why, of: threadMemoryRowKey(pin) });

// One change by the person or by the steward. Gives { fields } to store, or { refused: code }, or { unchanged: true }.
//   give   the person: it is taken off the list of what was taken away, and pinned as his. The steward: pinned, unless the person has said otherwise.
//   take   the person: unpinned and never given again until he says so. The steward: only his own pin goes.
// entry.was: the key that the same note had before it was moved to another scope.
function changeThreadMemory(session, { act, entry, by, why = '', at = '' }, excluded = new Set()) {
  const pins = Array.isArray(session.memoryPins) ? session.memoryPins : [], off = Array.isArray(session.memoryExclusions) ? session.memoryExclusions : [];
  const key = threadMemoryRowKey(entry), same = row => threadMemoryRowKey(row) === key || entry.was && threadMemoryRowKey(row) === entry.was || row.scope === 'project' && entry.scope === 'project' && row.projectKey && ThreadMemoryHooks.idsSince(row.id, row.projectKey).includes(entry.id);
  const pinned = pins.find(same), rest = pins.filter(row => !same(row)), mode = threadMemoryMode(session), person = by === 'person';
  const pin = { id: entry.id, scope: entry.scope, ...(entry.scope === 'project' && entry.projectKey ? { projectKey: entry.projectKey } : {}), by: person ? 'person' : 'steward', why: person ? '' : threadMemoryWhy(why), at: String(at || '') };
  if (act === 'give') {
    if (mode === 'off') return { refused: 'memory_off' };
    if (person) {
      const left = off.filter(row => !same(row));
      if (pinned?.by === 'person' && left.length === off.length) return { unchanged: true };
      if (!pinned && rest.length >= THREAD_MEMORY_PINS_MAX) return { refused: 'too_many' };
      return { fields: { memoryPins: pinned ? pins.map(row => (same(row) ? pin : row)) : [...pins, pin], memoryExclusions: left } };
    }
    if (excluded.has(key) || entry.was && excluded.has(entry.was)) return { refused: 'excluded_by_person' };
    if (mode === 'fixed') return { refused: 'fixed_by_person' };
    if (pinned) return { unchanged: true };
    if (rest.length >= THREAD_MEMORY_PINS_MAX) return { refused: 'too_many' };
    return { fields: { memoryPins: [...pins, pin] } };
  }
  if (person) {
    if (!pinned && off.some(same)) return { unchanged: true };
    const left = off.filter(row => !same(row));   // a list chosen by hand keeps naming it: so threadMemoryOffAfter knows that it was there before
    if (left.length >= THREAD_MEMORY_OFF_MAX) return { refused: 'too_many_off' };
    const taken = { id: entry.id, scope: entry.scope, ...(pin.projectKey ? { projectKey: pin.projectKey } : {}), ...threadMemoryMark(session) };
    return { fields: { ...(Array.isArray(session.memoryPins) ? { memoryPins: rest } : {}), memoryExclusions: [...left, taken] } };
  }
  if (!pinned) return { refused: 'not_pinned' };
  if (pinned.by === 'person') return { refused: 'pinned_by_person' };
  return { fields: { memoryPins: rest } };
}
// The memory window sends whole lists (13 /api/session/memories). What stays away after one of them:
//   useDefault   the list it sends, as before. But coming back from "off" or from a list chosen by hand, what was taken away before stays away whatever it sends.
//   by hand      all of it, but for what was chosen anew. A list that names one again because something else in it has changed does not choose it anew.
function threadMemoryOffAfter(session, { useDefault, rows }) {
  const before = (Array.isArray(session.memoryExclusions) ? session.memoryExclusions : []).map(row => ({ row, key: threadMemoryPinKey(row) })), sent = rows.map(row => ({ row, key: threadMemoryPinKey(row) }));
  const one = (a, b) => a.key === b.key && (!a.row.projectKey || !b.row.projectKey || ThreadMemoryHooks.storedFor(a.row.projectKey, b.row.projectKey));   // not a note of another project that has the same id
  if (useDefault) {
    const fresh = sent.filter(now => !before.some(was => one(was, now))).map(now => ({ ...now.row, ...threadMemoryMark(session) }));
    return [...before.filter(was => session.memoriesExplicit === true || sent.some(now => one(was, now))).map(was => was.row), ...fresh];
  }
  const had = (session.memoriesExplicit === true && Array.isArray(session.memories) ? session.memories : []).map(row => ({ row, key: threadMemoryPinKey(row) }));
  const another = sent.some(now => !had.some(was => one(was, now))) || had.some(was => !before.some(off => one(off, was)) && !sent.some(now => one(was, now)));
  return before.filter(was => !sent.some(now => one(was, now)) || another && had.some(row => one(row, was))).map(was => was.row);
}
// Is what a prompt quotes still given to the thread? false after the person or the steward took it back.
function threadMemoryStillGiven(session, entries, excluded) {
  const quoted = (Array.isArray(entries) ? entries : []).filter(entry => entry && entry.pinned);
  if (!quoted.length) return true;
  const now = new Set(threadMemoryPins(session, excluded).map(threadMemoryRowKey));
  return quoted.every(entry => now.has(entry.pinned.of));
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
  const short = entry => (nameOf(entry) || clean(String(entry.description || ''))).slice(0, 40) + ' [' + entry.id + ']';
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
