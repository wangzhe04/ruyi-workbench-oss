// What of the memories a thread may still have at the moment something is sent for it (4.0): a request, one of a helper, the text for a summary.
// The person can take a memory away while a turn waits for its folder, a helper works or a summary is written. So nobody keeps an answer to this: whoever sends
// asks again, with no waiting in between; and if the person changes something while what was put together waits for its way out (its pictures, its protection,
// another try), it is put together anew (sendWithThreadMemory). The rules are in 00e. Everybody calls this file through ThreadMemoryHooks, and so it stays outside the ring of modules.

// ── What a memory tool gave back ──
// The conversation as it is stored is left as it is: in what is sent, a receipt stands in the place of a note that the thread may no longer have. The same number
// of rows in the same order, so each call keeps its answer; and the same receipt each time, so the beginning of the request stays the same.
const MEMORY_ANSWER_WITHHELD = JSON.stringify({ ok: false, withheld: true, error: 'This thread no longer has this memory. What was read here does not count any more: do not follow or mention it.' });
// The notes that an answer names, as rows for the rules. Old answers have no time in them; then the place has to do (00e).
function memoriesNamedIn(value, found = [], depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return found;
  if (Array.isArray(value)) { for (const one of value) memoriesNamedIn(one, found, depth + 1); return found; }
  for (const [id, scope, born] of [[value.id, value.scope, value.createdAt], [value.targetId, value.targetScope || value.scope, ''], [value.existingId, value.existingScope || value.scope, '']]) {
    if (typeof id === 'string' && id && (scope === 'global' || scope === 'project')) found.push({ id, scope, ...(value.projectKey ? { projectKey: String(value.projectKey) } : {}), ...(born ? { born: String(born) } : {}) });
  }
  for (const one of Object.values(value)) memoriesNamedIn(one, found, depth + 1);
  return found;
}
// Shortened, or the answer of observation_recall with the older answer as text in it.
const memoryIdsIn = text => [...new Set([...String(text).matchAll(/\\*"id\\*"\s*:\s*\\*"([A-Za-z0-9_-]{1,64})\\*"/g)].map(hit => hit[1]))];
const memoryIsKeptFrom = session => threadMemoryMode(session) !== 'auto' || (session.memoryExclusions || []).length > 0;
const memoryAnswerParsed = text => { try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : null; } catch { return null; } };
// The answers of memory tools among these rows, by their number: { call, row }. call.recall: observation_recall, which can hold one.
function memoryAnswersIn(rows) {
  const calls = new Map(), out = new Map();
  rows.forEach((row, i) => {
    if (row?.role === 'assistant') for (const call of row.tool_calls || []) calls.set(String(call?.id || ''), memoryToolOf(call?.function) || (historyToolName(call?.function) === 'observation_recall' ? { recall: true } : null));
    const call = row?.role === 'tool' && typeof row.content === 'string' && calls.get(String(row.tool_call_id || ''));
    if (call) out.set(i, { call, row });
  });
  return { calls, answers: out };
}
// The library as new as its last change, for who sends. Read anew when something was written since, or when an answer names a note that it does not know: a file
// can have been put there by hand. If it cannot be read, no note is known, so none of them is given. library.at: 06d resolveMemoryPreflight.
async function memoryLibraryNow(library, cwd, rows = []) {
  const named = [...memoryAnswersIn(rows).answers.values()].flatMap(({ row }) => memoryIdsIn(row.content)).filter(id => !library.byId.has(id)), at = memoryLibraryWriteGeneration;
  if (library.at === at && named.every(id => library.asked?.has(id))) return library;
  const registry = await loadMemoryRegistry(cwd).catch(() => null);
  return Object.assign(memoryLibraryFor(registry || [], cwd), { at: registry ? at : -1, asked: new Set(named) });
}

// rows: what is about to be sent; raw: the same rows as they are stored, where the ids can be read whatever the protection of private data made of them.
// A note that was read: it has to be one of this thread now, in its project, and not taken away. By another tool (a new one, a link) a note can be named that is
// not in the library yet; that one is only looked up among what was taken away. The steward has a memory of his own and is not asked.
function sendableMemoryRows(session, library, rows, raw = rows) {
  if (!session || session.id === STEWARD_SESSION_ID) return rows;
  const { calls, answers } = memoryAnswersIn(raw); if (!answers.size) return rows;
  const gate = threadMemoryGate(applyThreadMemory(session), library), off = session.memoryExclusions || [], said = new Set(off.map(row => row.id));
  // The same note as it stands in the library now, under another id or at another place as well. Only the id is known: each of that id.
  const may = (ref, read) => {
    const found = ref.scope ? threadMemoryFind(ref, library, ref.born ? 3 : 1) : library.byId.get(ref.id) || [];
    return found.length ? found.every(note => gate(note) && !memoryIsExpired(note)) : !read && threadMemoryMode(session) !== 'off' && !off.some(row => (ref.scope ? threadMemoryLevel(row, ref, library.folderKey) > 0 : row.id === ref.id));
  };
  const answer = (call, text, shown) => {
    const value = memoryAnswerParsed(text), read = /_(?:read|list)$/.test(call.name || ''), main = value?.memory?.id;   // it also names the notes that it is linked with
    if (call.recall) {
      const before = value && calls.get(String(value.toolCallId || '')), named = memoryIdsIn(text).filter(id => library.byId.has(id) || said.has(id));
      return (before && !before.recall ? answer(before, '', '') : '') === MEMORY_ANSWER_WITHHELD || named.some(id => !may({ id }, true)) ? MEMORY_ANSWER_WITHHELD : shown;
    }
    if (Array.isArray(value?.memories)) {   // a list loses what it may not have any more, the rest of it stays
      const stays = value.memories.map(row => memoriesNamedIn(row).every(ref => may(ref, read && ref.id === row.id))), list = memoryAnswerParsed(shown);
      if (stays.every(Boolean)) return shown;
      if (!Array.isArray(list?.memories) || list.memories.length !== stays.length) return MEMORY_ANSWER_WITHHELD;
      const memories = list.memories.filter((_, i) => stays[i]);
      return JSON.stringify({ ...list, ...(Number.isFinite(list.count) ? { count: memories.filter(row => row?.id).length } : {}), memories, withheld: stays.length - memories.length });
    }
    const named = value ? memoriesNamedIn(value) : [];
    if (!named.length && (value?.ok === false || !read)) return shown;   // nothing of a note was given
    if (!value && /_list$/.test(call.name) && memoryIsKeptFrom(session)) return MEMORY_ANSWER_WITHHELD;   // a piece of a list: what was cut out can have taken the id of a note and left its words
    if (!named.length) { named.push(...memoryIdsIn(text).map(id => ({ id }))); const own = String(call.args.id || call.args.targetId || ''); if (own) named.push({ id: own, ...(['global', 'project'].includes(call.args.scope) ? { scope: call.args.scope } : {}) }); }
    return named.length && named.every(ref => may(ref, read && (!main || ref.id === main))) ? shown : MEMORY_ANSWER_WITHHELD;   // a list of which only the beginning is left: nobody can say what stood in it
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

// In the middle of a turn something is different: a memory was given to the thread or taken away, or one that was sent was written anew, moved or deleted. What the
// thread has for sure is looked up as it is now. Of what was found by the words of the message (was) stays what it may still have, wherever the note is now and in
// its words of now; it is not searched again. null: the library cannot be read at the moment.
async function memorySelectedAgain({ session, cwd, config, was, cliType = '', signal, beside }) {
  const now = await resolveMemoryPreflight(applyThreadMemory(session), cwd, '', undefined, { ...config, memoryRelevanceMaxV1: 0, semanticRetrievalV1: false }, { cliType, signal, beside }).catch(error => { if (memoryPreflightMustPropagate(error)) throw error; return null; });
  if (!now?.library) return null;
  const keyOf = entry => entry.scope + ':' + entry.id, has = new Set([...now.coreEntries, ...now.entries].map(keyOf)), gate = threadMemoryGate(applyThreadMemory(session), now.library), stays = [];
  for (const entry of was) {
    const note = entry.scope !== 'steward' && !entry.pinned && threadMemoryOne({ id: entry.id, scope: entry.scope, born: entry.createdAt }, now.library);
    if (note && !has.has(keyOf(note)) && gate(note) && !memoryIsExpired(note)) { has.add(keyOf(note)); stays.push(note); }
  }
  const entries = [...now.entries, ...filterMemoryForNativeCli(stays, cliType)];
  return { library: now.library, coreEntries: now.coreEntries, entries, status: memoryStatusOf(now.status, now.coreEntries, entries) };
}
// What a prompt says about how many there are. The pinned ones are counted by themselves (06d).
const memoryStatusOf = (status, core, entries) => { const found = entries.filter(entry => !entry.pinned), count = scope => found.filter(entry => entry.scope === scope).length; return { ...status, matchCount: found.length, ruleFillCount: 0, projectMatches: count('project'), globalMatches: count('global'), coreActiveCount: core.length }; };
// Do these entries of a prompt still stand in the library as they were sent?
const memoryEntriesStand = (entries, library, lentStays) => entries.every(entry => { if (entry.scope === 'steward') return lentStays; const now = library.byKey.get(entry.scope + ':' + entry.id); return Boolean(now) && now.createdAt === entry.createdAt && now.memoryVersion === entry.memoryVersion; });

// send(check): puts a request together and sends it; check is called right before it goes out (04h providerModelPostOnce), for each try of it. If the memories of
// the thread are not the same any more by then, nothing has been sent, and send is called again. check also asks what else has to hold (guard). The same if something
// was written into the library meanwhile, for a note can have been deleted; that only a few times, for other threads may write there all the time.
async function sendWithThreadMemory(session, guard, send) {
  for (let writes = 3; ;) {
    const then = threadMemoryStored.get(session?.id), at = memoryLibraryWriteGeneration, moved = new Error('the memories of this thread changed before the request went out');
    try { return await send(() => { guard?.(); if (threadMemoryStored.get(session?.id) !== then) throw moved; if (memoryLibraryWriteGeneration !== at && writes > 0) { writes--; throw moved; } }); }
    catch (error) { if (error !== moved) throw error; }
  }
}

// For a summary: { view(rows), current(), check() }. A summary takes minutes, with several requests, and stands in the conversation from then on. If the person took
// a memory away meanwhile, no further request goes out (check), and what was written is thrown away (current), or the note would come back with it; that as well if
// a note that was read was deleted or moved out of the project meanwhile. What else is written into the library is no matter.
async function memoryForSummary(owner, history) {
  if (!owner?.id) return null;
  const thread = await threadWithMemoriesNow(owner), cwd = normalizeCwd(owner.cwd, (await readConfig()).defaultWorkspace);
  const read = memoryAnswersIn(history).answers.size > 0, now = () => cleanThreadMemory(applyThreadMemory(thread));
  let library = await memoryLibraryNow(Object.assign(memoryLibraryFor([], cwd), read ? {} : { at: memoryLibraryWriteGeneration, asked: new Set() }), cwd), then = now(), sent = null;
  const stays = () => !threadMemoryLess(then, now()), view = rows => { then = now(); sent = { rows, out: sendableMemoryRows(thread, library, rows, history) }; return sent.out; };
  const current = async () => {
    if (!stays()) return false;
    if (!read || !sent || library.at === memoryLibraryWriteGeneration) return true;
    library = await memoryLibraryNow(library, cwd, history); const { rows, out } = sent;
    return stays() && view(rows).every((row, i) => row.content === out[i].content);
  };
  return { current, check: () => { if (!stays()) throw new Error(SUMMARY_MEMORY_TAKEN.error); }, view };
}

// ── What a helper is given ──
// A helper of a turn gets the core memories of its thread. A step of a workflow gets besides them what fits its own task (words); this stands in the message with
// the task, before `before`. Claude Code gets all of it there, it has no other place for it.
// Gives { conflicts, core(), into(task), view(rows, raw), changed(), note(), refresh(rows), send(rows, guard, send) }. changed: looks again, and says whether the texts
// are others now. refresh: before each request and each try of it (send), for the thread or the library can have changed since.
async function memoryForHelper({ parentSession, cwd, config, task = '', words = '', before = '', cliType = '', signal }) {
  const thread = await threadWithMemoriesNow(parentSession); let preflight = null;
  try { preflight = await resolveMemoryPreflight(thread, cwd, words || task, undefined, words ? config : { ...config, memoryRelevanceMaxV1: 0 }, { cliType, signal, beside: true }); }
  catch (error) { if (words && memoryPreflightMustPropagate(error)) throw error; }
  let status = preflight?.status || { mode: 'unavailable', enabled: true, checked: false }, first = new Set(preflight?.coreEntries || []);
  let library = preflight?.library || memoryLibraryFor([], cwd), found = filterMemoryForNativeCli([...first, ...(words ? preflight?.entries || [] : [])], cliType), stored = threadMemoryStored.get(thread.id), known = Boolean(preflight?.library || status.checked);   // known: the library could be read, or nothing is given
  let conflicts = found.length ? await buildMemoryConflictMap(cwd).catch(() => null) : null;
  const look = () => { if (!known) return []; const gate = threadMemoryGate(applyThreadMemory(thread), library); return found.filter(entry => gate(entry) && !memoryIsExpired(entry)); };
  let given = look(), text = null;
  const refresh = async (rows = []) => {
    library = await memoryLibraryNow(library, cwd, rows); const then = threadMemoryStored.get(thread.id);
    const lent = found.filter(entry => entry.scope === 'steward'), lentStays = !lent.length || await stewardEntriesCurrent(lent, cwd).catch(() => false);
    if (known && then === stored && memoryEntriesStand(found, library, lentStays)) return;
    const again = await memorySelectedAgain({ session: thread, cwd, config, was: found, cliType, signal, beside: true }); known = Boolean(again); if (!again) return;
    stored = then; library = again.library; status = again.status; first = new Set(again.coreEntries); text = null;
    found = filterMemoryForNativeCli([...first, ...(words ? again.entries : [])], cliType); conflicts = found.length ? await buildMemoryConflictMap(cwd).catch(() => null) : null;
  };
  const note = () => {
    if (!words) return '';
    if (text !== null) return text;
    const others = given.filter(entry => !first.has(entry)), now = threadMemoryMode(thread) === 'off' ? { mode: 'disabled', enabled: false, checked: false } : given.length < found.length ? memoryStatusOf(status, given.filter(entry => first.has(entry)), others) : status;
    return (text = buildMemoryTurnSection(given, cliType ? 'claude' : 'openai', { ...config, includeWorkbenchMcp: false }, conflicts, now, cliType ? 'all' : 'related'));
  };
  const into = task => { const says = note(), at = before ? task.lastIndexOf(before) : -1; return !says ? task : at >= 0 ? task.slice(0, at) + '\n\n' + says + task.slice(at) : task + '\n\n' + says; };
  return {
    get conflicts() { return conflicts; }, core: () => given.filter(entry => first.has(entry)), note, into, refresh, send: (rows, guard, send) => sendWithThreadMemory(thread, guard, async check => { await refresh(rows); return send(check); }),
    changed: () => { const was = given.length + ':' + threadMemoryMode(thread), now = look(), same = now.length === given.length && now.every((entry, i) => entry === given[i]); given = now; if (same && was === given.length + ':' + threadMemoryMode(thread)) return false; text = null; return true; },
    view: (rows, raw) => {
      const sent = sendableMemoryRows(thread, library, rows, raw), at = note() ? sent.findIndex(row => row?.role === 'user') : -1;
      if (at < 0) return sent;
      const row = sent[at], content = Array.isArray(row.content) ? [...row.content, { type: 'text', text: '\n\n' + note() }] : into(String(row.content || ''));
      return sent.map((one, i) => (i === at ? { ...row, content } : one));
    },
  };
}

// ── What Claude Code is given ──
// The message for it is put together long before the program runs and reads it. Gives { core, turn(), index(text), slash(), refresh() }: the core memories for the part
// that is sent once, and the rest as it is at the moment of the call. refresh: right before that, if something is different since they were looked up, they are looked
// up again; index puts the core memories of then in the place of those of before. What is taken away in the last moment is left out.
// resumed: it goes on with its own conversation, so it is told what does not count any more (00e). slash: a message that is a command begins with the command and
// carries nothing; beside it, in the system text, is told what was taken away, and which of those that were given on purpose still count. That has little room: if the
// names do not fit, all of the earlier ones are out.
const SLASH_NOTICE_ROOM = 1600;
async function memoryForClaude({ session, cwd, config, preflight, resumed }) {
  const pack = getPromptPack(config && config.locale), off = () => threadMemoryMode(applyThreadMemory(session)) === 'off';
  let now = { library: preflight.library || memoryLibraryFor([], cwd), coreEntries: preflight.coreEntries || [], entries: preflight.entries || [], status: preflight.status }, stored = threadMemoryStored.get(session.id), known = Boolean(preflight.library || preflight.status.checked), conflicts = null;
  const mine = () => filterMemoryForNativeCli([...now.coreEntries, ...now.entries], 'claude'), learn = async () => { conflicts = mine().length ? await buildMemoryConflictMap(cwd).catch(() => new Map()) : null; };
  // The two texts as they are at this moment. Nothing waits in here.
  const texts = () => {
    const all = mine(), gate = threadMemoryGate(applyThreadMemory(session), now.library), left = known ? all.filter(entry => gate(entry) && !memoryIsExpired(entry)) : [], first = new Set(now.coreEntries);
    const status = off() ? { mode: 'disabled', enabled: false } : !known && all.length ? { mode: 'unavailable', enabled: true } : left.length < all.length ? memoryStatusOf(now.status, left.filter(entry => first.has(entry)), left.filter(entry => !first.has(entry))) : now.status;
    try { return { core: buildMemoryPromptSection(left, 'claude', config, conflicts, { part: 'core' }), turn: buildMemoryTurnSection(left, 'claude', config, conflicts, status), checked: status.checked === true }; }
    catch { return { core: '', turn: buildMemoryCheckPrompt(status, config, true), checked: false }; }   // the memories never stop a turn
  };
  await learn(); const core = texts().core;
  return {
    core, index: text => { const fresh = texts().core; return core && fresh !== core ? text.replace(core, () => fresh) : text; },
    refresh: async () => {
      const library = await memoryLibraryNow(now.library, cwd), then = threadMemoryStored.get(session.id), entries = mine(), lent = entries.filter(entry => entry.scope === 'steward');
      if (known && then === stored && memoryEntriesStand(entries, library, !lent.length || await stewardEntriesCurrent(lent, cwd).catch(() => false))) { now.library = library; return; }
      const again = await memorySelectedAgain({ session, cwd, config, was: entries, cliType: 'claude' }); known = Boolean(again); if (!again) return;
      now = again; stored = then; await learn();
    },
    turn: () => { const { turn, checked } = texts(); return [turn, resumed && threadMemoryWithdrawn(applyThreadMemory(session), checked, pack)].filter(Boolean).join('\n'); },
    slash: () => {
      if (!resumed) return '';
      if (off()) return buildMemoryCheckPrompt({ mode: 'disabled', enabled: false }, config, true);
      const told = [Array.isArray(session.memoryPins) ? pack.memoryStillGiven(threadMemoryGiven(session, now.library).map(({ pin, note }) => (note || pin).id).join(', ')) : '', threadMemoryWithdrawn(session, false, pack)].filter(Boolean).join('\n');
      return told.length > SLASH_NOTICE_ROOM ? pack.memoryTakenMany(threadMemoryTaken(session).length) : told;
    },
  };
}
Object.assign(ThreadMemoryHooks, { sendable: sendableMemoryRows, selectedAgain: memorySelectedAgain, libraryNow: memoryLibraryNow, sendWith: sendWithThreadMemory, forSummary: memoryForSummary, forHelper: memoryForHelper, forClaude: memoryForClaude });
