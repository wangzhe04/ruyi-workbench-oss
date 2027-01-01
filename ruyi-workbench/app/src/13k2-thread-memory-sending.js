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
    return found.length ? found.every(gate) : !read && threadMemoryMode(session) !== 'off' && !off.some(row => (ref.scope ? threadMemoryLevel(row, ref, library.folderKey) > 0 : row.id === ref.id));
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
      return JSON.stringify({ ...list, ...(Number.isFinite(list.count) ? { count: memories.length } : {}), memories, withheld: stays.length - memories.length });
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

// send(check): puts a request together and sends it; check is called right before it goes out (04h providerModelPostOnce), for each try of it. If the memories of
// the thread are not the same any more by then, nothing has been sent, and send is called again. check also asks what else has to hold (guard).
async function sendWithThreadMemory(session, guard, send) {
  for (;;) {
    const then = threadMemoryStored.get(session?.id), moved = new Error('the memories of this thread changed before the request went out');
    try { return await send(() => { guard?.(); if (threadMemoryStored.get(session?.id) !== then) throw moved; }); }
    catch (error) { if (error !== moved) throw error; }
  }
}

// For a summary: { view(rows), current(), check() }. A summary takes minutes, with several requests, and stands in the conversation from then on. If the person took
// a memory away meanwhile, no further request goes out (check), and what was written is thrown away, or the note would come back with it.
async function memoryForSummary(owner, history) {
  if (!owner?.id) return null;
  const thread = await threadWithMemoriesNow(owner), cwd = normalizeCwd(owner.cwd, (await readConfig()).defaultWorkspace);
  const library = memoryLibraryFor(memoryAnswersIn(history).answers.size ? await loadMemoryRegistry(cwd).catch(() => []) : [], cwd), now = () => cleanThreadMemory(applyThreadMemory(thread));
  let then = now();
  const current = () => !threadMemoryLess(then, now());
  return { current, check: () => { if (!current()) throw new Error(SUMMARY_MEMORY_TAKEN.error); }, view: rows => { then = now(); return sendableMemoryRows(thread, library, rows, history); } };
}

// ── What a helper is given ──
// A helper of a turn gets the core memories of its thread. A step of a workflow gets besides them what fits its own task (words); this stands in the message with
// the task, before `before`. Claude Code gets all of it there, it has no other place for it.
// Gives { conflicts, core(), into(task), view(rows, raw), changed(), note(), refresh(rows), send(guard, send) }. changed: looks again, and says whether the texts are
// others now. refresh: before each request, the library can have changed since.
async function memoryForHelper({ parentSession, cwd, config, task = '', words = '', before = '', cliType = '', signal }) {
  const thread = await threadWithMemoriesNow(parentSession); let preflight = null;
  try { preflight = await resolveMemoryPreflight(thread, cwd, words || task, undefined, words ? config : { ...config, memoryRelevanceMaxV1: 0 }, { cliType, signal }); }
  catch (error) { if (words && memoryPreflightMustPropagate(error)) throw error; }
  const status = preflight?.status || { mode: 'unavailable', enabled: true, checked: false }, first = new Set(preflight?.coreEntries || []);
  let library = preflight?.library || memoryLibraryFor([], cwd), found = filterMemoryForNativeCli([...first, ...(words ? preflight?.entries || [] : [])], cliType);
  const conflicts = found.length ? await buildMemoryConflictMap(cwd).catch(() => null) : null;
  const look = () => { const gate = threadMemoryGate(applyThreadMemory(thread), library); return found.filter(entry => gate(entry) && !memoryIsExpired(entry)); };
  let given = look(), text = null;
  const refresh = async (rows = []) => {
    const before = library; library = await memoryLibraryNow(library, cwd, rows);
    const lent = found.filter(entry => entry.scope === 'steward'), lentStays = !lent.length || await stewardEntriesCurrent(lent, cwd).catch(() => false);
    if (library === before && lentStays) return;
    // Written anew: in the words of now. Gone, or not of this project any more: out.
    found = found.map(entry => {
      if (entry.scope === 'steward') return lentStays ? entry : null;
      const now = library.byKey.get(entry.scope + ':' + entry.id); if (!now || now.createdAt !== entry.createdAt || now.memoryVersion === entry.memoryVersion) return now && now.createdAt === entry.createdAt ? entry : null;
      const fresh = { ...entry, ...now }; if (first.has(entry)) first.add(fresh); return fresh;
    }).filter(Boolean);
  };
  const note = () => {
    if (!words) return '';
    if (text !== null) return text;
    const others = given.filter(entry => !first.has(entry)), count = scope => others.filter(entry => entry.scope === scope).length, fewer = given.length < found.length;
    const now = threadMemoryMode(thread) === 'off' ? { mode: 'disabled', enabled: false, checked: false } : fewer ? { ...status, matchCount: others.length, projectMatches: count('project'), globalMatches: count('global'), coreActiveCount: given.length - others.length } : status;
    return (text = buildMemoryTurnSection(given, cliType ? 'claude' : 'openai', { ...config, includeWorkbenchMcp: false }, conflicts, now, cliType ? 'all' : 'related'));
  };
  const into = task => { const says = note(), at = before ? task.lastIndexOf(before) : -1; return !says ? task : at >= 0 ? task.slice(0, at) + '\n\n' + says + task.slice(at) : task + '\n\n' + says; };
  return {
    conflicts, core: () => given.filter(entry => first.has(entry)), note, into, refresh, send: (guard, send) => sendWithThreadMemory(thread, guard, send),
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
// The message for it is put together long before the program runs and reads it. Gives { core, turn(), slash(), still(), refresh() }: the core memories for the part that is
// sent once, and the rest as it is at the moment of the call. If one of them was taken away since they were looked up, none of them is given in this turn.
// resumed: it goes on with its own conversation, so it is told what does not count any more (00e). slash: a message that is a command begins with the command and
// carries nothing; what was taken away is then told beside it, in the system text. That has little room: if the names do not fit, all of the earlier ones are out.
const SLASH_NOTICE_ROOM = 1600;
async function memoryForClaude({ session, cwd, config, preflight, resumed }) {
  let library = preflight.library || memoryLibraryFor([], cwd);
  const pack = getPromptPack(config && config.locale), entries = filterMemoryForNativeCli([...(preflight.coreEntries || []), ...(preflight.entries || [])], 'claude');
  let lentStays = true;
  const off = () => threadMemoryMode(applyThreadMemory(session)) === 'off', nothing = () => buildMemoryCheckPrompt(off() ? { mode: 'disabled', enabled: false } : { mode: 'unavailable', enabled: true }, config, true);
  const still = () => { const gate = threadMemoryGate(applyThreadMemory(session), library); return entries.every(entry => gate(entry) && !memoryIsExpired(entry) && (entry.scope === 'steward' ? lentStays : library.byKey.get(entry.scope + ':' + entry.id)?.memoryVersion === entry.memoryVersion)); };
  let core = '', turn = buildMemoryCheckPrompt(preflight.status, config, true);
  try {
    const conflicts = entries.length ? await buildMemoryConflictMap(cwd).catch(() => new Map()) : null;
    core = buildMemoryPromptSection(entries, 'claude', config, conflicts, { part: 'core' });
    turn = buildMemoryTurnSection(entries, 'claude', config, conflicts, preflight.status);
  } catch { core = ''; }   // the memories never stop a turn
  return {
    core, still, refresh: async () => { library = await memoryLibraryNow(library, cwd); const lent = entries.filter(entry => entry.scope === 'steward'); lentStays = !lent.length || await stewardEntriesCurrent(lent, cwd).catch(() => false); },
    turn: () => [still() ? turn : nothing(), resumed && threadMemoryWithdrawn(applyThreadMemory(session), preflight.status.checked, pack)].filter(Boolean).join('\n'),
    slash: () => {
      if (!resumed) return '';
      if (off()) return nothing();
      const taken = threadMemoryWithdrawn(session, false, pack);
      return taken.length > SLASH_NOTICE_ROOM ? pack.memoryTakenMany(threadMemoryTaken(session).length) : taken;
    },
  };
}
Object.assign(ThreadMemoryHooks, { sendable: sendableMemoryRows, libraryNow: memoryLibraryNow, sendWith: sendWithThreadMemory, forSummary: memoryForSummary, forHelper: memoryForHelper, forClaude: memoryForClaude });
