// What of the memories a thread may still have at the moment something is sent for it (4.0): a request, one of a helper, the text for a summary.
// The person can take a memory away while a turn waits for its folder, a helper works or a summary is written. So nobody keeps an answer to this: whoever sends
// asks again, with no waiting in between. The rules are in 00e. Everybody calls this file through ThreadMemoryHooks, and so it stays outside the ring of modules.

// ── What a memory tool gave back ──
// The conversation as it is stored is left as it is: in what is sent, a receipt stands in the place of a note that the thread may no longer have. The same number
// of rows in the same order, so each call keeps its answer; and the same receipt each time, so the beginning of the request stays the same.
const MEMORY_ANSWER_WITHHELD = JSON.stringify({ ok: false, withheld: true, error: 'This thread no longer has this memory. What was read here does not count any more: do not follow or mention it.' });
// The notes that an answer names, as rows for the rules. Old answers have no createdAt; then the place has to do (00e).
function memoriesNamedIn(value, found = [], depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return found;
  if (Array.isArray(value)) { for (const one of value) memoriesNamedIn(one, found, depth + 1); return found; }
  for (const [id, scope, born] of [[value.id, value.scope, value.createdAt], [value.targetId, value.targetScope || value.scope, ''], [value.existingId, value.existingScope || value.scope, '']]) {
    if (typeof id === 'string' && id && (scope === 'global' || scope === 'project')) found.push({ id, scope, ...(value.projectKey ? { projectKey: String(value.projectKey) } : {}), ...(born ? { createdAt: String(born) } : {}) });
  }
  for (const one of Object.values(value)) memoriesNamedIn(one, found, depth + 1);
  return found;
}
// Shortened, or the answer of observation_recall with the older answer as text in it.
const memoryIdsIn = text => [...new Set([...String(text).matchAll(/\\*"id\\*"\s*:\s*\\*"([A-Za-z0-9_-]{1,64})\\*"/g)].map(hit => hit[1]))];
const memoryIsKeptFrom = session => threadMemoryMode(session) !== 'auto' || (session.memoryExclusions || []).length > 0;

// rows: what is about to be sent; raw: the same rows as they are stored, where the ids can be read whatever the protection of private data made of them.
function sendableMemoryRows(session, library, rows, raw = rows) {
  if (!memoryIsKeptFrom(applyThreadMemory(session))) return rows;
  const gate = threadMemoryGate(session, library), auto = threadMemoryMode(session) === 'auto', calls = new Map(), said = new Map((session.memoryExclusions || []).map(row => [row.id, row]));
  // Only the id is known: by what stands in the library, else by both places it can have.
  const may = ref => {
    if (ref.scope && ref.createdAt) return gate(ref);
    // No time in it: by what stands there now. If nothing does, the note may have been moved since; then one that was taken away is enough.
    if (ref.scope) { const there = library.byKey.get(ref.scope + ':' + ref.id); return there ? gate(there) : gate(ref) && !(session.memoryExclusions || []).some(row => threadMemoryLevel(row, ref, library.folderKey) > 0); }
    const here = library.byId.get(ref.id) || [], places = ['global', 'project'].map(scope => gate({ id: ref.id, scope }));
    return here.length ? here.every(gate) : auto ? places.every(Boolean) : places.some(Boolean);
  };
  const parse = text => { try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : null; } catch { return null; } };
  const answer = (call, text, shown) => {
    const value = parse(text);
    if (call.recall) {
      const before = value && calls.get(String(value.toolCallId || '')), named = memoryIdsIn(text).filter(id => library.byId.has(id) || said.has(id));
      return (before && !before.recall ? answer(before, '', '') : '') === MEMORY_ANSWER_WITHHELD || named.some(id => !may({ id })) ? MEMORY_ANSWER_WITHHELD : shown;
    }
    if (Array.isArray(value?.memories)) {   // a list loses what it may not have any more, the rest of it stays
      const stays = value.memories.map(row => memoriesNamedIn(row).every(may)), list = parse(shown);
      if (stays.every(Boolean)) return shown;
      if (!Array.isArray(list?.memories) || list.memories.length !== stays.length) return MEMORY_ANSWER_WITHHELD;
      const memories = list.memories.filter((_, i) => stays[i]);
      return JSON.stringify({ ...list, ...(Number.isFinite(list.count) ? { count: memories.length } : {}), memories, withheld: stays.length - memories.length });
    }
    const named = value ? memoriesNamedIn(value) : [];
    if (!named.length && (value?.ok === false || !/_(?:read|list)$/.test(call.name))) return shown;   // nothing of a note was given
    if (!named.length) { named.push(...memoryIdsIn(text).map(id => ({ id }))); const own = String(call.args.id || call.args.targetId || ''); if (own) named.push({ id: own, ...(['global', 'project'].includes(call.args.scope) ? { scope: call.args.scope } : {}) }); }
    return named.length && named.every(may) ? shown : MEMORY_ANSWER_WITHHELD;   // a list of which only the beginning is left: nobody can say what stood in it
  };
  let out = rows;
  raw.forEach((row, i) => {
    if (row?.role === 'assistant') for (const call of row.tool_calls || []) calls.set(String(call?.id || ''), memoryToolOf(call?.function) || (historyToolName(call?.function) === 'observation_recall' ? { recall: true } : null));
    const call = row?.role === 'tool' && calls.get(String(row.tool_call_id || ''));
    if (!call || typeof row.content !== 'string' || typeof rows[i]?.content !== 'string') return;
    const content = answer(call, row.content, rows[i].content);
    if (content === rows[i].content) return;
    if (out === rows) out = rows.slice();
    out[i] = { ...rows[i], content };
  });
  return out;
}

// For a summary: { view(rows), current() }. A summary takes minutes and stands in the conversation from then on. If the person took a memory away meanwhile, what
// was written is thrown away, or the note would come back with it.
async function memoryForSummary(owner, history) {
  if (!owner?.id) return null;
  const thread = await threadWithMemoriesNow(owner), cwd = normalizeCwd(owner.cwd, (await readConfig()).defaultWorkspace);
  const library = memoryLibraryFor(memoryIsKeptFrom(applyThreadMemory(thread)) ? await loadMemoryRegistry(cwd).catch(() => []) : [], cwd);
  const now = () => { const rows = sendableMemoryRows(thread, library, history); return JSON.stringify(rows.flatMap((row, i) => (row === history[i] ? [] : [[i, row.content]]))); };
  let then = now();
  return { view: rows => { then = now(); return sendableMemoryRows(thread, library, rows, history); }, current: () => now() === then };
}

// ── What a helper is given ──
// A helper of a turn gets the core memories of its thread. A step of a workflow gets besides them what fits its own task (words); this stands in the message with
// the task, before `before`. Claude Code gets all of it there, it has no other place for it.
// Gives { conflicts, core(), into(task), view(rows, raw), changed(), note() }. changed: looks again, and says whether the texts are others now.
async function memoryForHelper({ parentSession, cwd, config, task = '', words = '', before = '', cliType = '', signal }) {
  const thread = await threadWithMemoriesNow(parentSession); let preflight = null;
  try { preflight = await resolveMemoryPreflight(thread, cwd, words || task, undefined, words ? config : { ...config, memoryRelevanceMaxV1: 0 }, { cliType, signal }); }
  catch (error) { if (words && memoryPreflightMustPropagate(error)) throw error; }
  const status = preflight?.status || { mode: 'unavailable', enabled: true, checked: false }, library = preflight?.library || memoryLibraryFor([], cwd), first = new Set(preflight?.coreEntries || []);
  const found = filterMemoryForNativeCli([...first, ...(words ? preflight?.entries || [] : [])], cliType), conflicts = found.length ? await buildMemoryConflictMap(cwd).catch(() => null) : null;
  const look = () => { const gate = threadMemoryGate(applyThreadMemory(thread), library); return found.filter(entry => gate(entry) && !memoryIsExpired(entry)); };
  let given = look(), text = null;
  const note = () => {
    if (!words) return '';
    if (text !== null) return text;
    const others = given.filter(entry => !first.has(entry)), count = scope => others.filter(entry => entry.scope === scope).length, fewer = given.length < found.length;
    const now = threadMemoryMode(thread) === 'off' ? { mode: 'disabled', enabled: false, checked: false } : fewer ? { ...status, matchCount: others.length, projectMatches: count('project'), globalMatches: count('global'), coreActiveCount: given.length - others.length } : status;
    return (text = buildMemoryTurnSection(given, cliType ? 'claude' : 'openai', { ...config, includeWorkbenchMcp: false }, conflicts, now, cliType ? 'all' : 'related'));
  };
  const into = task => { const says = note(), at = before ? task.lastIndexOf(before) : -1; return !says ? task : at >= 0 ? task.slice(0, at) + '\n\n' + says + task.slice(at) : task + '\n\n' + says; };
  return {
    conflicts, core: () => given.filter(entry => first.has(entry)), note, into,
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
// The message for it is put together long before the program runs and reads it. Gives { core, turn(), slash(), still() }: the core memories for the part that is
// sent once, and the rest as it is at the moment of the call. If one of them was taken away since they were looked up, none of them is given in this turn.
// resumed: it goes on with its own conversation, so it is told what does not count any more (00e). slash: a message that is a command begins with the command and
// carries nothing; what was taken away is then told beside it, in the system text. That has little room: if the names do not fit, all of the earlier ones are out.
const SLASH_NOTICE_ROOM = 1600;
async function memoryForClaude({ session, cwd, config, preflight, resumed }) {
  const pack = getPromptPack(config && config.locale), library = preflight.library || memoryLibraryFor([], cwd), entries = filterMemoryForNativeCli([...(preflight.coreEntries || []), ...(preflight.entries || [])], 'claude');
  const off = () => threadMemoryMode(applyThreadMemory(session)) === 'off', nothing = () => buildMemoryCheckPrompt(off() ? { mode: 'disabled', enabled: false } : { mode: 'unavailable', enabled: true }, config, true);
  const still = () => { const gate = threadMemoryGate(applyThreadMemory(session), library); return entries.every(entry => gate(entry) && !memoryIsExpired(entry)); };
  let core = '', turn = buildMemoryCheckPrompt(preflight.status, config, true);
  try {
    const conflicts = entries.length ? await buildMemoryConflictMap(cwd).catch(() => new Map()) : null;
    core = buildMemoryPromptSection(entries, 'claude', config, conflicts, { part: 'core' });
    turn = buildMemoryTurnSection(entries, 'claude', config, conflicts, preflight.status);
  } catch { core = ''; }   // the memories never stop a turn
  return {
    core, still,
    turn: () => [still() ? turn : nothing(), resumed && threadMemoryWithdrawn(applyThreadMemory(session), preflight.status.checked, pack)].filter(Boolean).join('\n'),
    slash: () => {
      if (!resumed) return '';
      if (off()) return nothing();
      const taken = threadMemoryWithdrawn(session, false, pack);
      return taken.length > SLASH_NOTICE_ROOM ? pack.memoryTakenMany(threadMemoryTaken(session).length) : taken;
    },
  };
}
Object.assign(ThreadMemoryHooks, { sendable: sendableMemoryRows, forSummary: memoryForSummary, forHelper: memoryForHelper, forClaude: memoryForClaude });
