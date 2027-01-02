// What of the memories a thread may still have at the moment something is sent for it (4.0): a request, one of a helper, the text for a summary.
// The person can take a memory away while a turn waits for its folder, a helper works or a summary is written. So nobody keeps an answer to this: whoever sends
// asks again, with no waiting in between; and if the person changes something while what was put together waits for its way out (its pictures, its protection,
// another try), it is put together anew (sendWithThreadMemory). The rules are in 00e. Everybody calls this file through ThreadMemoryHooks, and so it stays outside the ring of modules.

// ── What a memory tool gave back ──
// The conversation as it is stored is left as it is: in what is sent, a receipt stands in the place of a note that the thread may no longer have. The same number
// of rows in the same order, so each call keeps its answer; and the same receipt each time, so the beginning of the request stays the same.
const MEMORY_ANSWER_WITHHELD = JSON.stringify({ ok: false, withheld: true, error: 'This thread no longer has this memory. What was read here does not count any more: do not follow or mention it.' });
// The notes that an answer names, as rows for the rules. Old answers have no time in them; then the place has to do (00e). known: it is named because it is in the
// library, and its words stand in the answer (a change that was proposed for it, one that says the same): with the note they have to go. Not so a link to it.
function memoriesNamedIn(value, found = [], depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return found;
  if (Array.isArray(value)) { for (const one of value) memoriesNamedIn(one, found, depth + 1); return found; }
  for (const [id, scope, born, known] of [[value.id, value.scope, value.createdAt], [value.targetId, value.targetScope || value.scope, value.targetCreatedAt, /^memory_(?:revise|delete)$/.test(value.kind)], [value.existingId, value.existingScope || value.scope, value.existingCreatedAt, true]]) {
    if (typeof id === 'string' && id && (scope === 'global' || scope === 'project')) found.push({ id, scope, ...(value.projectKey ? { projectKey: String(value.projectKey) } : {}), ...(born ? { born: String(born) } : {}), ...(known ? { known } : {}) });
  }
  for (const one of Object.values(value)) memoriesNamedIn(one, found, depth + 1);
  return found;
}
// Shortened, or the answer of observation_recall with the older answer as text in it. bornIn: the first time in it is that of the note that was read.
const bornIn = text => { const born = /\\*"createdAt\\*"\s*:\s*\\*"([0-9T:.Z+-]{10,40})/.exec(String(text))?.[1]; return born ? { born } : {}; };
const memoryIdsIn = text => [...new Set([...String(text).matchAll(/\\*"id\\*"\s*:\s*\\*"([A-Za-z0-9_-]{1,64})\\*"/g)].map(hit => hit[1]))];
const memoryIsKeptFrom = session => threadMemoryMode(session) !== 'auto' || (session.memoryExclusions || []).length > 0;
const memoryAnswerParsed = text => { try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : null; } catch { return null; } };
// The answers of memory tools among these rows, by their number: { call, row }. call.recall: observation_recall, which can hold one.
function memoryAnswersIn(rows) {
  const calls = new Map(), out = new Map();
  rows.forEach((row, i) => {
    if (row?.role === 'assistant') for (const call of row.tool_calls || []) calls.set(String(call?.id || ''), memoryToolOf(call?.function) || (historyToolName(call?.function) === 'observation_recall' ? { recall: true } : null));   // null: another tool
    const call = row?.role === 'tool' && typeof row.content === 'string' && calls.get(String(row.tool_call_id || ''));
    if (call) out.set(i, { call, row });
  });
  return { calls, answers: out };
}
// The library as new as its last change, for who sends. Read anew when something was written since, or when an answer names a note that it does not know: a file
// can have been put there by hand. The same object as long as nothing is different. unread: it cannot be read now, so nothing of it is given (00e threadMemoryGate).
// at, lossesAt: 06d memoryAskedNow. The notes that an answer names are looked at on the disk as well: whoever keeps the library in a folder of his own can delete one there. So are those that stand in the prompt (notes), and those that a conversation was told of (told): it can have read one that was put there by hand.
const memoryIdsNamed = text => [...new Set([...String(text).matchAll(/\\*"(?:id|existingId|targetId)\\*"\s*:\s*\\*"([A-Za-z0-9_-]{1,64})\\*"/g)].map(hit => hit[1]))];
const memoriesMeant = text => [...new Set([...String(text).matchAll(/\\*"(?:existingId|targetId)\\*"\s*:\s*\\*"([A-Za-z0-9_-]{1,64})\\*"/g)].map(hit => hit[1]))];   // those alone that a proposal is about
// What a call of workbench_memory_propose asks to change or delete (06d memoryProposalBatchInput): the answer can have been cut before it names them.
const memoriesAskedFor = args => { const items = typeof args?.items === 'string' ? safeJsonParse(args.items, null) : args?.items; return (Array.isArray(items) ? items : []).filter(one => one?.op === 'revise' || one?.op === 'delete').map(one => String(one.id || '')); };
const memoryAsOnDisk = note => !note.file || fsp.stat(note.file).then(now => `${now.size}:${now.mtimeMs}` === note.memoryVersion, () => false);
// Those an id can mean here, also under the one it has got since.
const memoriesCalled = (id, library) => [...new Set(ThreadMemoryHooks.idsSince(id, library.folderKey).flatMap(one => library.byId.get(one) || []))];
const memoryLibraryUnread = cwd => Object.assign(memoryLibraryFor([], cwd), { at: -1, unread: true });
async function memoryLibraryNow(library, cwd, rows = [], notes = [], told = []) {
  const own = told.filter(row => row.scope !== 'steward').map(row => [row, threadMemoryOwnKey(row)]), all = [...new Set([...memoryAnswersIn(rows).answers.values()].flatMap(({ row }) => memoryIdsNamed(row.content)))], named = all.filter(id => !library.byId.has(id)), now = memoryAskedNow(null);
  if (library.at === now.at && [...named, ...own.filter(([row]) => !threadMemoryOne(row, library)).map(([, key]) => key)].every(id => library.asked?.has(id)) && (await Promise.all([...new Set([...all.flatMap(id => memoriesCalled(id, library)), ...own.map(([row]) => threadMemoryOne(row, library)).filter(Boolean), ...notes.filter(note => note.scope !== 'steward')])].map(memoryAsOnDisk))).every(Boolean)) return library;
  const registry = await loadMemoryRegistry(cwd).catch(() => null);
  return registry && !registry.unread ? Object.assign(memoryLibraryFor(registry, cwd), now, { asked: new Set([...all, ...own.map(([, key]) => key)]), fills: library.fills, found: library.found }) : memoryLibraryUnread(cwd);
}

// rows: what is about to be sent; raw: the same rows as they are stored, where the ids can be read whatever the protection of private data made of them.
// A note that was read: it has to be one of this thread now, in its project, and not taken away. By another tool (a new one, a link) a note can be named that is
// not in the library yet; that one is only looked up among what was taken away. The steward has a memory of his own and is not asked.
function sendableMemoryRows(session, library, rows, raw = rows) {
  if (!session || session.id === STEWARD_SESSION_ID) return rows;
  const { calls, answers } = memoryAnswersIn(raw); if (!answers.size) return rows;
  const gate = threadMemoryGate(applyThreadMemory(session), library), off = session.memoryExclusions || [], said = new Set(off.map(row => row.id));
  // The same note as it stands in the library now, under another id or at another place as well. Only the id is known: each of that id.
  // old: a review lists those that have run out, and a proposal can be there to delete one.
  const may = (ref, read, old) => {
    if (library.unread) return false;
    const found = ref.scope ? threadMemoryFind(ref, library, ref.born ? 3 : 2) : memoriesCalled(ref.id, library).filter(note => !ref.born || threadMemoryLevel({ ...ref, scope: note.scope }, note, library.folderKey) >= 3);
    return found.length ? found.every(note => gate(note) && (old || !memoryIsExpired(note))) : !read && !ref.known && threadMemoryMode(session) !== 'off' && !off.some(row => (ref.scope ? threadMemoryLevel(row, ref, library.folderKey) > 0 : row.id === ref.id));
  };
  const answer = (call, text, shown) => {
    const value = memoryAnswerParsed(text), read = /_(?:read|list)$/.test(call.name || ''), old = !read || value?.review === true || call.args?.review === true, main = value?.memory?.id;   // it also names the notes that it is linked with
    if (call.recall) {
      // A message of the conversation, or what another tool said, holds none, whatever ids stand in it.
      const other = part => Boolean(part.messageRef) || Boolean(part.toolCallId) && calls.get(String(part.toolCallId)) === null, parts = !value ? text : JSON.stringify((Array.isArray(value.candidates) ? value.candidates : [value]).filter(part => part && !other(part)));
      const before = value && calls.get(String(value.toolCallId || '')), named = memoryIdsIn(parts).filter(id => library.byId.has(id) || said.has(id));
      return (before && !before.recall ? answer(before, '', '') : '') === MEMORY_ANSWER_WITHHELD || named.some(id => !may({ id }, true)) ? MEMORY_ANSWER_WITHHELD : shown;
    }
    if (Array.isArray(value?.memories)) {   // a list loses what it may not have any more, the rest of it stays
      const stays = value.memories.map(row => memoriesNamedIn(row).every(ref => may(ref, read && ref.id === row.id, old))), list = memoryAnswerParsed(shown);
      if (stays.every(Boolean)) return shown;
      if (!Array.isArray(list?.memories) || list.memories.length !== stays.length) return MEMORY_ANSWER_WITHHELD;
      const memories = list.memories.filter((_, i) => stays[i]), { matchedCount, ruleFillCount, ...rest } = list;   // how many of them matched is not true of the rest
      return JSON.stringify({ ...rest, ...(Number.isFinite(list.count) ? { count: memories.filter(row => row?.id).length } : {}), memories, withheld: stays.length - memories.length });
    }
    if (!value && !read && /^\s*[{[]/.test(text)) {   // a proposal that was cut in the middle: it has the words of the notes it is about, and perhaps not all of their ids any more
      const own = /_(?:revise|delete)$/.test(call.name || '') && call.args?.id ? [String(call.args.id)] : [];
      return memoryIsKeptFrom(session) || [...memoriesMeant(text), ...memoriesAskedFor(call.args), ...own].some(id => !may({ id, known: true }, false, true)) ? MEMORY_ANSWER_WITHHELD : shown;
    }
    const named = value ? memoriesNamedIn(value) : [];
    if (!named.length && (value?.ok === false || !read)) return shown;   // nothing of a note was given
    if (!value && /_list$/.test(call.name) && memoryIsKeptFrom(session)) return MEMORY_ANSWER_WITHHELD;   // a piece of a list: what was cut out can have taken the id of a note and left its words
    if (!named.length) { named.push(...memoryIdsIn(text).map(id => ({ id, ...(/_read$/.test(call.name) ? bornIn(text) : {}) }))); const own = String(call.args.id || call.args.targetId || ''); if (own) named.push({ id: own, ...(['global', 'project'].includes(call.args.scope) ? { scope: call.args.scope } : {}) }); }
    return named.length && named.every(ref => may(ref, read && (!main || ref.id === main), old)) ? shown : MEMORY_ANSWER_WITHHELD;   // a list of which only the beginning is left: nobody can say what stood in it
  };
  let out = rows;
  for (const [i, { call, row }] of answers) {
    if (typeof rows[i]?.content !== 'string') continue;
    const content = answer(call, row.content, rows[i].content);
    if (content === rows[i].content) continue;
    if (out === rows) out = rows.slice();
    out[i] = { ...rows[i], content };
  }
  return out;
}

// A note as it was looked up, as a row that means it: with the project it lay in then, whatever the folder has become since (06da).
const memoryRowOf = entry => ({ id: entry.id, scope: entry.scope, ...(entry.scope === 'project' && entry.file ? { projectKey: path.basename(path.dirname(entry.file)) } : {}), ...(entry.createdAt ? { born: entry.createdAt } : {}) });
// In the middle of a turn something is different: a memory was given to the thread or taken away, or something was written into the library. What the thread has for
// sure is looked up as it is now. Of what was found by the words of the message (from: the library it was selected from, 06d found) stays what it may still
// have, wherever the note is now and in its words of now; it is not searched again. What it may not have now is kept in mind (found): the thread can be given it back. Gives { library, coreEntries, entries, status } like 06d resolveMemoryPreflight; null: it cannot be read at the moment.
async function memorySelectedAgain({ session, cwd, config, from, asked, cliType = '', signal, beside }) {
  const { stewardEnabledV1 } = await readConfig(), now = await resolveMemoryPreflight(applyThreadMemory(session), cwd, '', undefined, { ...config, stewardEnabledV1, memoryRelevanceMaxV1: 0, semanticRetrievalV1: false }, { cliType, signal, beside }).catch(error => { if (memoryPreflightMustPropagate(error)) throw error; return null; });
  if (!now?.library) return null;
  const has = new Set([...now.coreEntries, ...now.entries].map(memoryRetrievalKey)), gate = threadMemoryGate(applyThreadMemory(session), now.library), stays = []; now.library.fills = new Set(); now.library.found = new Map(); now.library.asked = asked;   // asked: the ids that were looked for in vain (memoryLibraryNow), not each time anew
  for (const [was, entry] of from?.found || []) {
    const note = threadMemoryOne(memoryRowOf(entry), now.library), key = note ? memoryRetrievalKey(note) : was;
    now.library.found.set(key, note || entry); if (from.fills?.has(was)) now.library.fills.add(key);
    if (note && !has.has(key) && gate(note) && !memoryIsExpired(note)) { has.add(key); stays.push(note); }
  }
  const entries = [...now.entries, ...filterMemoryForNativeCli(stays, cliType)];
  return { library: now.library, coreEntries: now.coreEntries, entries, status: memoryStatusOf(now.status, now.coreEntries, entries, now.library.fills) };
}
// What a prompt says about how many there are. The pinned ones are counted by themselves, and so are those without a word in common (06d).
function memoryStatusOf(status, core, entries, fills) {
  const found = entries.filter(entry => !entry.pinned), hits = found.filter(entry => !fills?.has(memoryRetrievalKey(entry))), count = scope => hits.filter(entry => entry.scope === scope).length;
  return { ...status, matchCount: hits.length, ruleFillCount: found.length - hits.length, projectMatches: count('project'), globalMatches: count('global'), coreActiveCount: core.length };
}
// Is it the same selection, in the same words, and made in the same way (statusA, statusB: off, by hand, looked up)?
const memorySelectedSame = (a, b, statusA, statusB) => statusA.mode === statusB.mode && a.length === b.length && a.every((entry, i) => ['scope', 'id', 'createdAt', 'memoryVersion', 'core'].every(key => entry[key] === b[i][key]) && JSON.stringify(entry.pinned) === JSON.stringify(b[i].pinned));
// What goes along of what the steward knows, as he knows it now: he can have been switched off or on, or one of his sentences changed. Two of these are compared.
const memoryLentOf = entries => JSON.stringify(entries.filter(entry => entry.scope === 'steward').map(entry => [entry.id, entry.memoryVersion]));
async function memoryLentNow(session, library, cwd) {
  const pins = threadMemoryGiven(applyThreadMemory(session), library).map(row => row.pin).filter(pin => pin.scope === 'steward');
  return pins.length ? memoryLentOf((await stewardEntriesForThread({ pins, cwd, config: await readConfig() }).catch(() => [])).filter(row => row.state === 'given').map(row => row.entry)) : '[]';
}

// Called before something is put together; what it gives back says right before it goes out, without waiting, whether that is not true any more: the memories of
// the thread are others, one of its notes was written over or is gone, the steward has changed what he knows, or one of them has run out. notes: those that can be given here; without it, all there are.
function memoryWatch(session, notes) {
  const stored = () => threadMemoryStored.get(session?.id), then = stored(), losses = memoryLossCount, told = stewardMemoryWriteEpoch, at = Date.now();
  const lost = () => { const since = memoryLossesSince(losses), own = since?.length && notes ? notes() : null; return !since || since.some(one => !own || own.some(note => memoryLostIs(one, note))); };
  return () => stored() !== then || lost() || stewardMemoryWriteEpoch !== told && (session?.memoryPins || []).some(pin => pin?.scope === 'steward') || (notes?.() || []).some(note => memoryIsExpired(note) && !memoryIsExpired(note, at));
}
// send(check, without): puts a request together and sends it; check is called right before it goes out (04h providerModelPostOnce), for each try of it. If
// something has moved by then (memoryWatch), nothing has been sent, and send is called again. check also asks
// what else has to hold (guard). without: it was in vain so often that this one goes without any memory (memoryLibraryUnread); so this comes to an end.
const SEND_AGAIN_FOR_MEMORY = 6;
async function sendWithThreadMemory(session, guard, send, notes) {
  for (let tries = 0; ; tries++) {
    const without = tries >= SEND_AGAIN_FOR_MEMORY, hasMoved = memoryWatch(session, notes), moved = new Error('the memories of this thread changed before the request went out');
    try { return await send(() => { guard?.(); if (!without && hasMoved()) throw moved; }, without); }
    catch (error) { if (error !== moved) throw error; }
  }
}

// For a summary: { view(rows), current(), ready(), check() }. A summary takes minutes, with several requests, and stands in the conversation from then on. If the person took
// a memory away meanwhile, no further request goes out (ready, and right before it check), and what was written is thrown away (current), or the note would come back with it; that as well if
// a note that was read was deleted, moved out of the project or has run out meanwhile. What else is written into the library is no matter. ready looks at the files as well.
async function memoryForSummary(owner, history) {
  if (!owner?.id) return null;
  const thread = await threadWithMemoriesNow(owner), cwd = normalizeCwd(owner.cwd, (await readConfig()).defaultWorkspace), now = () => cleanThreadMemory(applyThreadMemory(thread));
  const answers = [...memoryAnswersIn(history).answers.values()], ids = new Set(answers.flatMap(({ call, row }) => [...memoryIdsNamed(row.content), String(call.args?.id || '')]));
  let library = await memoryLibraryNow(Object.assign(memoryLibraryFor([], cwd), answers.length ? {} : memoryAskedNow(null), { asked: new Set() }), cwd), then = now(), sent = null, notes = [], over = false;
  const stays = () => !threadMemoryLess(then, now());
  const view = rows => { then = now(); sent = { rows, out: sendableMemoryRows(thread, library, rows, history) }; notes = [...ids].flatMap(id => memoriesCalled(id, library)).filter(note => !memoryIsExpired(note)); return sent.out; };
  // Right before a request there is no time to read: is one of these notes gone?
  const gone = () => { const losses = memoryLossesSince(library.lossesAt); return !losses || losses.some(one => one.gone && (notes.some(note => memoryLostIs(one, note)) || ids.has(one.id) && !library.byId.has(one.id))); };
  const same = async () => {
    if (!stays()) return false;
    if (!answers.length || !sent) return true;
    library = await memoryLibraryNow(library, cwd, history); const { rows, out } = sent;
    return stays() && view(rows).every((row, i) => row.content === out[i].content || row.content === rows[i].content);   // whole again, because the person gave it back: nothing was taken
  };
  const current = async () => !over && !(over = !await same());   // once in vain, always in vain: what was sent before is in it
  return { current, ready: async () => { if (!await current()) throw new Error(SUMMARY_MEMORY_TAKEN.error); }, check: () => { if (!stays() || answers.length && sent && (gone() || notes.some(note => memoryIsExpired(note)))) throw new Error(SUMMARY_MEMORY_TAKEN.error); }, view };
}

// Who was looked up is there still, at this very moment: nobody has taken it away or deleted it, and it has not run out.
const memoryCounts = (session, library) => {
  const gate = threadMemoryGate(applyThreadMemory(session), library), losses = library.lossesAt === undefined ? [] : memoryLossesSince(library.lossesAt);
  return entry => Boolean(losses) && !losses.some(one => one.gone && memoryLostIs(one, entry)) && gate(entry) && !memoryIsExpired(entry);
};

// ── What a conversation of Claude Code was given ──
// It keeps it (00e). So that one that is deleted later, has run out or was withdrawn can be named, it is noted which ones those were, the last ones of them: with
// the thread for as long as that conversation goes on (claudeMemoryTold). keep(rows): where it is noted. lent: it had this one because the steward gave it; if he takes
// it back, it is still one of the library, but it was withdrawn. Reading it with a tool does not change that (read).
const MEMORY_TOLD_MAX = 256;
const memoryToldRows = rows => cleanThreadMemoryRows(rows, Infinity, threadMemoryScope, raw => (raw.lent === true ? { lent: true } : {}));
function memoryTold(rows, keep = () => {}) {
  const told = new Map(memoryToldRows(rows).map(row => [threadMemoryOwnKey(row), row]));
  const add = (entries, read = false) => {
    for (const entry of entries) for (const row of memoryToldRows([{ ...memoryRowOf(entry), lent: entry.scope !== 'steward' && entry.pinned?.by === 'steward' }])) { const key = threadMemoryOwnKey(row), was = told.get(key); told.delete(key); told.set(key, read && was?.lent ? was : row); }
    for (const key of told.keys()) { if (told.size <= MEMORY_TOLD_MAX) break; told.delete(key); }
    keep([...told.values()]);
  };
  return { rows: () => [...told.values()], add, read: entries => add(entries, true) };
}
// Which of these may the thread not have any more? given: the keys of what it is given now; knowsHis: of the steward's sentences as well. What cannot be read at this moment is not gone.
function memoriesGone(rows, session, library, given, knowsHis = true) {
  const thread = applyThreadMemory(session); if (library.unread || threadMemoryMode(thread) === 'off') return [];
  const counts = memoryCounts(thread, library);
  return rows.filter(row => {
    if (row.scope === 'steward') return knowsHis && !given.has(threadMemoryRowKey(row));
    const note = threadMemoryOne(row, library);
    return note && counts(note) ? row.lent === true && !given.has(memoryRetrievalKey(note)) : !threadMemorySealed(row, library);
  });
}
// Those of them that stand in a text (06d renderMemoryTurn): one that had no room was not given, also if it says that there was none for it.
const memoriesFitted = (entries, left) => entries.filter(entry => !left.includes(threadMemoryRowKey(entry)));
const memoryLinksText = map => JSON.stringify([map, map?.supersededBy], (_, value) => (value instanceof Map || value instanceof Set ? [...value] : value));

// ── What a helper is given ──
// A helper of a turn gets the core memories of its thread. A step of a workflow gets besides them what fits its own task (words); this stands in the message with
// the task, before `before`. Claude Code gets all of it there, it has no other place for it.
// Gives { conflicts, core(), into(task), view(rows, raw), changed(), note(), refresh(rows), send(rows, guard, send), handed(), news() }. changed: looks again, and says whether the texts
// are others now. refresh: before each request and each try of it (send), for the thread or the library can have changed since. handed, news: as for Claude Code below, for a step that it does.
async function memoryForHelper({ parentSession, cwd, config, task = '', words = '', before = '', cliType = '', signal }) {
  const thread = await threadWithMemoriesNow(parentSession); let preflight = null;
  try { preflight = await resolveMemoryPreflight(thread, cwd, words || task, undefined, words ? config : { ...config, memoryRelevanceMaxV1: 0 }, { cliType, signal, beside: true }); }
  catch (error) { if (words && memoryPreflightMustPropagate(error)) throw error; }
  let status = preflight?.status || { mode: 'unavailable', enabled: true, checked: false }, first = new Set(preflight?.coreEntries || []);
  let library = preflight?.library || memoryLibraryFor([], cwd), found = filterMemoryForNativeCli([...first, ...(words ? preflight?.entries || [] : [])], cliType), made = library, lent = memoryLentOf(preflight?.entries || []);   // made: the library it was selected from
  if (!preflight?.library && !status.checked) made = library = memoryLibraryUnread(cwd);
  let conflicts = found.length ? await buildMemoryConflictMap(cwd).catch(() => null) : null;
  const look = () => found.filter(memoryCounts(thread, library));
  let given = look(), text = null, left = [], looked = threadMemoryMode(thread) + Boolean(library.unread);
  const refresh = async (rows = [], without = false) => {
    library = without ? memoryLibraryUnread(cwd) : await memoryLibraryNow(library, cwd, rows, found, had.rows()); if (library.unread) return;
    if (library === made && library.fields === threadMemoryStored.get(thread.id) && !found.some(note => memoryIsExpired(note)) && await memoryLentNow(thread, library, cwd) === lent) return;   // one has run out: another core memory can have its place now
    const again = await memorySelectedAgain({ session: thread, cwd, config, from: made, asked: library.asked, cliType, signal, beside: true }); if (!again) { library = memoryLibraryUnread(cwd); return; }
    const next = filterMemoryForNativeCli([...again.coreEntries, ...(words ? again.entries : [])], cliType), links = next.length ? await buildMemoryConflictMap(cwd).catch(() => null) : null;
    made = library = again.library; lent = memoryLentOf(again.entries);
    if (memorySelectedSame(next, found, again.status, status) && memoryLinksText(links) === memoryLinksText(conflicts)) return;   // something else was written into the library: the texts stay as they are
    found = next; conflicts = links; status = again.status; first = new Set(again.coreEntries); text = null;
  };
  const note = () => {
    if (!words) return '';
    if (text !== null) return text;
    const others = given.filter(entry => !first.has(entry)), now = threadMemoryMode(thread) === 'off' ? { mode: 'disabled', enabled: false, checked: false } : library.unread ? { mode: 'unavailable', enabled: true, checked: false } : given.length < found.length ? memoryStatusOf(status, given.filter(entry => first.has(entry)), others, made.fills) : status;
    ({ text, left } = renderMemoryTurn(given, cliType ? 'claude' : 'openai', { ...config, includeWorkbenchMcp: false }, conflicts, now, cliType ? 'all' : 'related'));
    return text;
  };
  const into = task => { const says = note(), at = before ? task.lastIndexOf(before) : -1; return !says ? task : at >= 0 ? task.slice(0, at) + '\n\n' + says + task.slice(at) : task + '\n\n' + says; };
  const changed = () => { const now = look(), is = threadMemoryMode(thread) + Boolean(library.unread), same = is === looked && now.length === given.length && now.every((entry, i) => entry === given[i]); given = now; looked = is; if (same) return false; text = null; return true; };
  const had = memoryTold([]), pack = getPromptPack(config && config.locale); let heard = null;
  const says = () => {
    const gone = memoriesGone(had.rows(), thread, library, new Set(given.map(memoryRetrievalKey)));
    return [note(), threadMemoryWithdrawn({}, false, pack, { gone, library, counts: memoryCounts(thread, library) })].filter(Boolean).join('\n');
  };
  return {
    handed: () => { if (!words) return; heard = says(); had.add(memoriesFitted(given, left)); }, read: had.read,
    news: async () => {
      if (heard === null) return null;
      await refresh(); changed(); const now = says(), has = memoriesFitted(given, left); if (now === heard) return null;
      return { text: now, told: () => { had.add(has); heard = now; } };
    },
    get conflicts() { return conflicts; }, core: () => given.filter(entry => first.has(entry)), note, into, refresh,
    send: (rows, guard, send) => sendWithThreadMemory(thread, guard, async (check, without) => { await refresh(rows, without); return send(check); }, () => [...library.byKey.values(), ...given]),
    changed,
    view: (rows, raw) => {
      const sent = sendableMemoryRows(thread, library, rows, raw), at = note() ? sent.findIndex(row => row?.role === 'user') : -1;
      if (at < 0) return sent;
      const row = sent[at], content = Array.isArray(row.content) ? [...row.content, { type: 'text', text: '\n\n' + note() }] : into(String(row.content || ''));
      return sent.map((one, i) => (i === at ? { ...row, content } : one));
    },
  };
}

// ── What Claude Code is given ──
// The message for it is put together long before the program runs and reads it. Gives { core, turn(), index(text), slash(room), refresh(), handed(), news() }: the core memories for the part
// that is sent once, and the rest as it is at the moment of the call. refresh: right before that, if something is different since they were looked up, they are looked
// up again; index puts the core memories of then in the place of those of before, or behind the text if it did not have any. What is taken away or deleted in the last moment is left out.
// resumed: it goes on with its own conversation, so it is told what does not count any more (00e). slash: a message that is a command begins with the command and
// carries nothing; beside it, in the system text, is told what was taken away, and which of those that were given on purpose still count. That has little room: if the
// names do not fit, all of the earlier ones are out.
const SLASH_NOTICE_ROOM = 1600;
async function memoryForClaude({ session, cwd, config, preflight, resumed }) {
  const pack = getPromptPack(config && config.locale), off = () => threadMemoryMode(applyThreadMemory(session)) === 'off';
  let now = { library: preflight.library || (preflight.status.checked ? memoryLibraryFor([], cwd) : memoryLibraryUnread(cwd)), coreEntries: preflight.coreEntries || [], entries: preflight.entries || [], status: preflight.status }, library = now.library, conflicts = null;
  const mine = () => filterMemoryForNativeCli([...now.coreEntries, ...now.entries], 'claude'), learn = async () => { conflicts = mine().length ? await buildMemoryConflictMap(cwd).catch(() => new Map()) : null; };
  let told = stewardMemoryWriteEpoch;   // as what the steward knows was when his sentences were looked at
  const had = memoryTold(resumed ? session.claudeMemoryTold : [], rows => { session.claudeMemoryTold = rows; });
  // Those that it was given and may not have any more; not those that the person took away, they are named as such.
  const gone = () => { const taken = threadMemoryTaken(applyThreadMemory(session)); return memoriesGone(had.rows(), session, library, new Set([...now.coreEntries, ...now.entries].map(memoryRetrievalKey)), stewardMemoryWriteEpoch === told).filter(row => !taken.some(one => threadMemoryLevel(one, row, library.folderKey) > 0)); };
  const noLonger = checked => threadMemoryWithdrawn(applyThreadMemory(session), checked, pack, { gone: gone(), library, counts: counts() });
  const counts = () => { const there = memoryCounts(session, library); return entry => there(entry) && (entry.scope !== 'steward' || stewardMemoryWriteEpoch === told); };
  // The two texts as they are at this moment, and by what it is seen whether they are others now (is). Nothing waits in here.
  const texts = () => {
    const all = mine(), left = all.filter(counts()), is = JSON.stringify([threadMemoryMode(applyThreadMemory(session)), Boolean(library.unread), threadMemoryTaken(session), gone().map(threadMemoryOwnKey), left.map(entry => [entry.scope, entry.id, entry.createdAt, entry.memoryVersion, entry.core, entry.pinned])]), first = new Set(now.coreEntries);
    const status = off() ? { mode: 'disabled', enabled: false } : library.unread && all.length ? { mode: 'unavailable', enabled: true } : left.length < all.length ? memoryStatusOf(now.status, left.filter(entry => first.has(entry)), left.filter(entry => !first.has(entry)), now.library.fills) : now.status;
    try { const core = buildMemoryPromptSection(left, 'claude', config, conflicts, { part: 'core' }), turn = renderMemoryTurn(left, 'claude', config, conflicts, status); return { core, turn: turn.text, checked: status.checked === true, is, left: memoriesFitted(left, turn.left) }; }
    catch { return { core: '', turn: buildMemoryCheckPrompt(status, config, true), checked: false, is, left: [] }; }   // the memories never stop a turn
  };
  await learn(); const core = texts().core; let heard = null;
  const refresh = async () => {
    library = await memoryLibraryNow(now.library, cwd, [], mine(), had.rows()); if (library.unread) return;
    told = stewardMemoryWriteEpoch;
    if (library === now.library && library.fields === threadMemoryStored.get(session.id) && ![...now.coreEntries, ...now.entries].some(entry => memoryIsExpired(entry)) && await memoryLentNow(session, library, cwd) === memoryLentOf(now.entries)) return;
    const again = await memorySelectedAgain({ session, cwd, config, from: now.library, asked: library.asked, cliType: 'claude' }); if (!again) { library = memoryLibraryUnread(cwd); return; }
    now = again; library = again.library; await learn();
  };
  // The first prompt refreshes the library just before writing. Anything queued behind it uses that same snapshot.
  const newsNow = () => {
    if (!heard) return null;
    const fresh = texts(); if (fresh.is === heard.is) return null;
    return { text: [fresh.core === heard.core ? '' : fresh.core, fresh.turn, noLonger(fresh.checked)].filter(Boolean).join('\n'), told: () => { heard = fresh; had.add(fresh.left); if (fresh.core !== core) session.injectedIndexHash = null; } };
  };
  return {
    core, moved: () => texts().core !== core, check: status => (status?.pinnedCount ? { ...status, pinnedCount: texts().left.filter(entry => entry.pinned).length } : status), index: text => { const fresh = texts().core; return fresh === core ? text : core && text.includes(core) ? text.replace(core, () => fresh) : [text, fresh].filter(Boolean).join('\n\n'); },
    refresh,
    // While it works: a word that is put in, or the answer to its question, takes along what is different since the last time it was told; null if nothing is.
    // handed(bare): the message has gone out; bare: as a command, without a word of them, so the first word after it takes them all along. told(): so has this. read(notes): it has read these with a tool.
    handed: bare => { heard = texts(); if (bare) heard = { ...heard, core: '', is: '' }; else had.add(heard.left); }, read: had.read,
    newsNow, news: async () => { if (heard) await refresh(); return newsNow(); },
    turn: () => { const { turn, checked } = texts(); return [turn, resumed && noLonger(checked)].filter(Boolean).join('\n'); },
    slash: (room = SLASH_NOTICE_ROOM) => {
      if (!resumed) return '';
      if (off()) return buildMemoryCheckPrompt({ mode: 'disabled', enabled: false }, config, true);
      // Those that it reads by itself are not among its entries and count all the same.
      const may = counts(), lent = new Set(now.entries.filter(entry => entry.scope === 'steward').map(entry => entry.id)), still = threadMemoryGiven(session, library).filter(({ pin, note }) => (note ? may(note) : lent.has(pin.id))).map(({ pin, note }) => note || pin).map((row, i, rows) => threadMemoryCalled(row, [...rows, ...had.rows(), ...(library.byId.get(row.id) || [])]));
      const told = [Array.isArray(session.memoryPins) ? pack.memoryStillGiven(still.join(', ')) : '', noLonger(false)].filter(Boolean).join('\n');
      return told.length > Math.min(SLASH_NOTICE_ROOM, room) ? pack.memoryTakenMany(threadMemoryTaken(session).length + gone().length) : told;
    },
  };
}
Object.assign(ThreadMemoryHooks, { goneOf: memoriesGone, sendable: sendableMemoryRows, selectedAgain: memorySelectedAgain, selectedSame: memorySelectedSame, libraryNow: memoryLibraryNow, libraryUnread: memoryLibraryUnread, lentOf: memoryLentOf, lentNow: memoryLentNow, watch: memoryWatch, sendWith: sendWithThreadMemory, forSummary: memoryForSummary, forHelper: memoryForHelper, forClaude: memoryForClaude });
