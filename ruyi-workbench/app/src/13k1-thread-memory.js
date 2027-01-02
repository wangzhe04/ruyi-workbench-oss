// What a thread is given to remember (4.0): the list for the page, the one place that writes it, and what the steward may give.
// The rules are in 00e. Everybody else calls this file through ThreadMemoryHooks, and so it stays outside the ring of modules.
//
// An entry of the steward's own memory for a thread: he keeps it in his store (13j), the thread keeps only its id, and each turn is given the sentence as it is
// then. Not given: an entry of another project, one that looks like a password, one that was vetoed or has run out, or any while the steward is switched off. In
// this order: of the first two not a word is shown, not even why it is not given.
// wanted: only these. Looking for a password in each of them takes its time, and a turn asks this for every message that quotes one.
async function stewardKnowsFor(cwd, wanted = null) {
  const here = stewardMemoryScopeOf(cwd), entries = (await stewardReadMemoryStore()).entries;
  return new Map((wanted ? entries.filter(found => wanted.has(found.id)) : entries).map(found => [found.id, { found, state: !stewardMemoryScopeMatches(found, here) || !here && found.scope ? 'other_project'
    : memoryProposalLooksSensitive({ body: found.text }) ? 'sensitive' : found.state !== 'active' ? 'vetoed' : memoryIsExpired(found) ? 'expired' : 'given' }]));
}
const stewardEntryVersion = found => found.updatedAt + ':' + found.text;
async function stewardEntriesForThread({ pins, cwd, config }) {
  if (!pins.length) return [];
  const on = config && config.stewardEnabledV1 === true, known = on ? await stewardKnowsFor(cwd, new Set(pins.map(pin => pin.id))) : new Map();
  return pins.map(pin => {
    const { found, state } = known.get(pin.id) || { state: on ? 'gone' : 'steward_off' };
    if (state !== 'given') return { pin, state, entry: null, text: ['vetoed', 'expired'].includes(state) ? found.text : '' };
    return { pin, state, text: found.text, entry: { id: found.id, scope: 'steward', name: '', description: found.text, type: found.kind, file: 'steward:' + found.id, core: false, coreStatus: 'library',
      memoryVersion: stewardEntryVersion(found), expiresAt: found.expiresAt, createdAt: found.createdAt, updatedAt: found.updatedAt, pinned: threadMemoryPinned(pin) } };
  });
}
// Are the sentences that a prompt quotes still the ones he keeps?
async function stewardEntriesCurrent(entries, cwd) {
  const rows = await stewardEntriesForThread({ pins: entries.map(entry => ({ id: entry.id, scope: 'steward', by: entry.pinned?.by, why: entry.pinned?.why })), cwd, config: await readConfig() }).catch(() => []);
  return rows.length === entries.length && rows.every((row, i) => row.state === 'given' && row.entry.memoryVersion === entries[i].memoryVersion);
}

// The list of one thread as its next turn has it. count: what goes along whatever the message says - the pinned ones, the core ones, and in a list chosen by hand
// every one of it, as far as they fit. Worked out by what a request is made with (06d memorySureEntries, renderMemoryIndex), for the program that answers in this
// thread. What is found by the words of the message comes on top and cannot be known before.
// session: the head of the thread is enough (threadForMemory). Each row says which note it means (projectKey, born): the page sends that back with a change, and for a note of this project the projectKey of the whole answer.
async function threadMemoryView(session, config, withChoices = false) {
  const cwd = normalizeCwd(session.cwd, config.defaultWorkspace), mode = threadMemoryMode(session), folderKey = projectKeyForCwd(cwd), engine = activeOpenAiProvider(configForSessionEngineRoute(config, session)) ? 'openai' : 'claude';
  const registry = await loadMemoryRegistry(cwd), sure = await memorySureEntries(session, registry, cwd, config, { cliType: engine === 'claude' ? 'claude' : '' }), { library, away } = sure, keyOf = entry => entry.scope + ':' + entry.id;
  const says = entry => ({ id: entry.id, scope: entry.scope, ...(entry.createdAt ? { born: entry.createdAt } : {}), title: entry.name || entry.id, text: entry.core && entry.coreSummary || entry.description || '' }), given = new Set(sure.given.map(({ pin }) => pin));
  const pins = session.memoryPins || [], lent = await stewardEntriesForThread({ pins: pins.filter(pin => pin.scope === 'steward'), cwd, config });
  const core = mode === 'off' ? [] : sure.core, listed = mode === 'fixed' ? sure.others : [], readsItself = note => engine === 'claude' && !filterMemoryForNativeCli([note], 'claude').length, along = mode === 'off' ? [] : [...core, ...sure.pinned, ...lent.filter(row => row.state === 'given' && given.has(row.pin)).map(row => row.entry), ...listed];
  const left = new Set(along.length ? renderMemoryIndex(along, engine, config, await buildMemoryConflictMap(cwd).catch(() => null)).left : []), goes = new Set(along.map(keyOf)), rows = [], shown = new Set();
  for (const pin of pins) {
    const own = pin.scope === 'steward' ? lent.find(row => row.pin.id === pin.id) : null, note = own ? null : threadMemoryOne(pin, library), here = pin.scope !== 'project' || !pin.projectKey || memoryStoredFor(pin.projectKey, folderKey), key = note ? keyOf(note) : here ? threadMemoryRowKey(pin) : threadMemoryOwnKey(pin);   // another project can have a note of the same id
    const mine = own || note ? key : threadMemoryOwnKey(pin);   // what is not there hides nothing: another note can stand at its place
    if (away.has(key) || shown.has(mine)) continue;
    const state = library.unread ? 'sealed' : own ? own.state : note ? memoryIsExpired(note) ? 'expired' : 'given' : here && threadMemorySealed(pin, library) ? 'sealed' : here ? 'gone' : 'other_project', counts = mode !== 'off' && given.has(pin), hidden = ['other_project', 'sensitive', 'steward_off'].includes(state) || own && state === 'gone';   // whose it is cannot be said: not a word of it, nor of the reason
    if (mine === key && !counts && goes.has(key)) continue;   // his own rests, the thread has it all the same: by the person's list, or as a core memory
    shown.add(mine); rows.push({ ...(own ? { id: pin.id, scope: 'steward', title: own.text, text: '' } : note ? says(note) : { id: pin.id, scope: pin.scope, ...(pin.born ? { born: pin.born } : {}), title: hidden ? '' : pin.id, text: '' }), ...(!note && pin.projectKey ? { projectKey: pin.projectKey } : {}),
      by: pin.by, why: hidden ? '' : pin.why, at: pin.at, state: state !== 'given' ? state : !counts ? 'resting' : goes.has(key) && !left.has(key) ? 'given' : note && readsItself(note) ? 'by_itself' : 'no_room' });
  }
  for (const note of mode === 'fixed' ? session.memories.map(row => threadMemoryOne(row, library)) : []) {   // what is not there any more stands in the library below
    const key = note && keyOf(note); if (!note || away.has(key) || shown.has(key)) continue;
    shown.add(key); rows.push({ ...says(note), by: 'person', why: '', at: '', state: memoryIsExpired(note) ? 'expired' : goes.has(key) && !left.has(key) ? 'given' : readsItself(note) ? 'by_itself' : 'no_room' });
  }
  for (const entry of core) if (!shown.has(keyOf(entry))) { shown.add(keyOf(entry)); rows.push({ ...says(entry), by: 'core', why: '', at: '', state: 'given' }); }
  const lentOff = await stewardEntriesForThread({ pins: (session.memoryExclusions || []).filter(row => threadMemoryScope(row) === 'steward'), cwd, config });
  const off = [...away].map(key => { const own = key.startsWith('steward:') && lentOff.find(row => 'steward:' + row.pin.id === key), entry = library.byKey.get(key); return own ? own.text ? { id: own.pin.id, scope: 'steward', title: own.text, text: '' } : null : entry ? says(entry) : null; }).filter(Boolean);
  const named = new Set([...shown, ...off.map(threadMemoryRowKey)]);
  const choices = withChoices && mode !== 'off' ? threadMemoryChoices(registry, await threadMemoryKnown(cwd, config)).filter(row => !named.has(threadMemoryRowKey(row)))
    .map(row => ({ id: row.id, scope: row.scope, ...(row.born ? { born: row.born } : {}), title: sessionTextPrefix(row.name || row.description, 160), text: row.name ? sessionTextPrefix(row.description, 160) : '', find: [row.name, row.description, row.id].join(' ').toLowerCase().slice(0, 4000) })) : null;   // all of them with all their words, the page looks through them
  // A command line program keeps its conversation itself: what it has read stands in there (00e threadMemoryWithdrawn), only a new thread is without it. In a list
  // chosen by hand nobody can say what it had read before that. An empty list of pins: what the steward had given was taken back.
  if (library.unread) for (const row of rows) if (['given', 'no_room', 'by_itself'].includes(row.state)) row.state = 'sealed';   // a folder of it cannot be read: a request gets none of them (00e threadMemoryGate)
  // claudeMemoryTold (13k2): what this conversation was given; also one that was deleted since. The turn that runs knows it first.
  const talk = activeChildren.get(session.id)?.session || session, told = Array.isArray(talk.claudeMemoryTold) ? talk.claudeMemoryTold : [];
  const stillKnows = engine === 'claude' && Boolean(talk.claudeSessionId) && Number(talk.turnSeq) > 0 && (mode !== 'auto' || threadMemoryTaken(session).length > 0 || session.memoryPins?.length === 0
    || ThreadMemoryHooks.goneOf(told, { ...session, id: '' }, library, goes).length > 0   // without its id: as it was when the rest of this was looked up
    || rows.some(row => row.by !== 'core' && !['given', 'resting', 'no_room', 'by_itself', 'sealed'].includes(row.state)));
  return { ok: true, sessionId: session.id, ...(choices ? { choices } : {}), fields: threadMemoryAnswer(session, library, away), mode, projectKey: memoryProjectKey(cwd), count: rows.filter(row => row.state === 'given').length, rows, excluded: off, lookedUp: mode === 'auto' && !library.unread && sure.eligible.length > 0, stillKnows };
}
// The revision of the four fields: who sends a whole list says from which one he made it.
const threadMemoryRev = session => crypto.createHash('sha256').update(JSON.stringify(cleanThreadMemory(session))).digest('hex').slice(0, 16);
// The fields as the page keeps them. memoryRevision: a whole list needs it (00e 'list'). memorySwitches: how the switches of the library stand - which note is meant by
// what is worked out here and nowhere else. all: each note is on, except these keys; otherwise each is off, except these. away: how many the person took away one by
// one. memoryAsOf: when the server looked; of two answers the page keeps the later one, in whatever order they arrive. gone: rows of a list chosen by hand that lead to no note here, elsewhere: because the thread has another project now.
function threadMemoryAnswer(session, library, away = threadMemoryAway(session, library)) {
  const gate = threadMemoryGate(session, library), all = threadMemoryMode(session) === 'auto', except = [...library.byKey].filter(([, note]) => gate(note) !== all).map(([key]) => key);
  const gone = threadMemoryMode(session) !== 'fixed' ? [] : session.memories.filter(row => !threadMemoryOne(row, library)).map(({ id, scope, projectKey, born }) => ({ id, scope, ...(projectKey ? { projectKey } : {}), ...(born ? { born } : {}), ...(projectKey && !memoryStoredFor(projectKey, library.folderKey) ? { elsewhere: true } : {}) }));
  return { memories: session.memories || [], memoriesExplicit: session.memoriesExplicit === true, memoryExclusions: session.memoryExclusions || [], memoryRevision: threadMemoryRev(session), memoryAsOf: session.memoryAsOf, memorySwitches: { all, except, away: [...away].filter(key => key.startsWith('steward:') || library.byKey.has(key)).length, ...(gone.length ? { gone } : {}) } };
}

// The thread without its messages: what the list needs stands in the head of its file, however long the thread is. Only a thread from before each one kept its
// service is read whole, its service is known from its answers.
async function threadForMemory(sessionId) {
  const head = await readSessionRouteHead(sessionId), thread = head && head.id && !normalizeSessionEngineRoute(head.engineRoute) ? await loadSession(sessionId).catch(() => null) : head;
  return thread && thread.id === sessionId ? threadMemorySeen({ ...thread, ...cleanThreadMemory(thread) }) : null;
}
// As it is at this moment: what was stored since the file was read counts as well, and it is said when that was. Nothing waits in between, so the later one is the newer one.
let threadMemoryLooked = 0;
const threadMemorySeen = thread => Object.assign(applyThreadMemory(thread), { memoryAsOf: (threadMemoryLooked = Math.max(threadMemoryLooked + 1, Date.now())) });
// The one writer of what a thread is given to remember: changes of one hand as 00e names them, each measured against the thread as it is stored at that moment.
// Only these fields of the head of its file are written, in the chain of all that writes it: a turn that saves at the same time loses nothing, and neither does this.
// Then in the turn that runs. rev: the revision the change was made from; if the thread has another one by now, nothing is changed. A whole list needs it.
// whole: all of them or none. since (memoryPlanSince): if one of these notes was written over or is gone by now, nothing is changed either. registry: the library, read just before. Gives { ok, results: [what 00e says to each], at, session: the thread after it } or
// { ok: false, refused }.
async function storeThreadMemories(sessionId, changes, cwd, registry, { rev, whole = false, since, check } = {}) {
  const at = nowIso(), library = memoryLibraryFor(registry, cwd); let results = null, refused = '', fresh = null;
  try { const stored = await changeSessionHead(sessionId, head => {
    fresh = { ...head, ...cleanThreadMemory(head) }; if ((rev === undefined ? changes.some(change => change.act === 'list') : threadMemoryRev(fresh) !== rev) || since && memoryPlanMoved(since, changes)) { refused = 'thread_changed'; return false; }
    let some = false; results = changes.map(change => { const outcome = changeThreadMemory(fresh, { at, ...change }, library); if (outcome.fields && putThreadMemory(fresh, outcome.fields)) some = true; return outcome; });
    refused = whole && results.find(row => row.refused)?.refused || ''; if (!some || refused) return false;
    putThreadMemory(head, fresh); return true;
  }, () => { threadMemoryStored.set(sessionId, cleanThreadMemory(fresh)); applyThreadMemory(activeChildren.get(sessionId)?.session); threadMemorySeen(fresh); },
  check && (async () => { if (!await check()) return true; refused = 'ask_first'; return false; }));
  if (refused || !results) return { ok: false, refused: refused || 'not_found' };
  if (!stored) return { ok: true, results, at, session: null }; } catch (error) { if (error?.code === 'ENOENT') return { ok: false, refused: 'not_found' }; throw error; }
  RUYI_EVENTS.emit('thread.memory', { sessionId, rev: threadMemoryRev(fresh) });
  return { ok: true, results, at, session: fresh };
}
// Taken down before the library is read for a plan; then, without waiting: has one of the notes in it been written over or deleted since, or one of the steward's sentences?
const memoryPlanSince = () => ({ losses: memoryLossCount, told: stewardMemoryWriteEpoch });
function memoryPlanMoved(since, steps) {
  const lost = memoryLossesSince(since.losses);
  return !lost || steps.some(({ entry }) => entry && (threadMemoryScope(entry) === 'steward' ? stewardMemoryWriteEpoch !== since.told : lost.some(one => one.id === entry.id)));   // a row does not say in which folder it lies: rather once too often
}
// A note of the library as a thread keeps it.
const threadMemoryRowOf = (note, cwd) => (threadMemoryScope(note) === 'steward' ? { id: note.id, scope: 'steward' } : { ...memorySelectionEntry({ id: note.id, scope: note.scope }, projectKeyForCwd(cwd)), ...(note.born || note.createdAt ? { born: note.born || note.createdAt } : {}) });

// ── The two tools of the steward ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const STEWARD_MEMORY_SKIPPED = Object.freeze({ excluded_by_person: '用户说过不给这条线程,只有他自己能在线程的「记忆」里点「还是给它」', pinned_by_person: '这是用户自己加的,你拿不掉', not_pinned: '本来就没有专门给它',
  fixed_by_person: '这条线程的记忆是用户亲手选定的,你不能加', memory_off: '用户把这条线程的记忆关掉了', too_many: '这条线程的记忆已经满了', not_found: '没有这条记忆,或者它过期了、是别的项目的、像密码', not_changed: '已经是这样了',
  read_from_outside: '你刚读过外部内容(这一回合或上一条回复里),记忆要用户点头。用 steward_thread_memory_set 做成按钮交给他', ask_first: '记忆没有加:要用户点头。用 steward_thread_memory_set 做成按钮交给他', not_delivered: '话没有递到,记忆也就没有加', unreadable: '这次没能读到记忆,一条都没加',
  two_of_that_id: '有两条记忆用这个编号,一条是这个项目的,一条是所有项目的。照 choose 里的写法指明是哪一条',
  changed_since_shown: '按钮摆出来之后,这条记忆或线程的记忆又有变化,所以一条都没加。要的话重新提', too_many_at_once: '一次最多 12 条,整份都没有加', unknown_argument: '参数不对,整份都没有加。给线程的记忆写成 memories:[{"id","why"}],别的字段不认', why_sensitive: '理由里像有密码,没有记下理由,记忆照给了' });
const stewardMemorySkipped = (id, reason) => ({ id: String(id || ''), reason, note: STEWARD_MEMORY_SKIPPED[reason] || '' });
const stewardMemoriesLeftOut = (wanted, reason) => ({ given: [], skipped: wanted.give.map(row => stewardMemorySkipped(row.id, reason)) });
// Two notes can have the same id, one of this project and one for all: then each is called by its place as well ("global:units", 00e threadMemoryCalled), and the id alone says neither.
const stewardMemoriesNamed = (rows, name) => { const [, scope, id] = /^(?:(global|project|steward):)?([^]*)$/.exec(String(name)); return rows.filter(row => row.id === id && (!scope || threadMemoryScope(row) === scope)); };
const STEWARD_MEMORY_MAX = 12, STEWARD_MEMORY_SET = 'steward_thread_memory_set', STEWARD_MEMORY_BUTTONS = Object.freeze([STEWARD_MEMORY_SET, 'steward_thread_continue', 'steward_thread_new']);
// What a call asks to give and to take back. wrong: a field that is not for this tool, or more than can go at once - then none of it
// is done, neither half of it nor another reading of it.
function stewardMemoryWanted(tool, args) {
  const own = tool === STEWARD_MEMORY_SET, list = value => (Array.isArray(value) ? value : value == null ? [] : [value]), a = args && typeof args === 'object' ? args : {};
  const give = list(own ? a.give : a.memories), take = own ? list(a.take) : [];
  const named = give.every(row => row && typeof row === 'object' && !Array.isArray(row) && typeof row.id === 'string' && Object.keys(row).every(key => key === 'id' || key === 'why')) && take.every(id => typeof id === 'string');
  const knows = new Set([...Object.keys(nativeToolSchema(tool)?.properties || {}), 'userQuote', 'basis', 'stewardBasis']);
  const wrong = !named || Object.keys(a).some(key => !knows.has(key)) && (own || give.length > 0) || !own && ['give', 'take'].some(key => a[key] !== undefined) ? 'unknown_argument' : give.length > STEWARD_MEMORY_MAX || take.length > STEWARD_MEMORY_MAX ? 'too_many_at_once' : '';
  return { give: (wrong ? [...list(a.give), ...list(a.memories)] : give).map(row => ({ id: String(row?.id ?? row ?? ''), why: String(row?.why ?? '') })), take: take.map(String), wrong };
}

async function stewardThreadToRemember(args, config) {
  const sessionId = safeSessionId(args.sessionId);
  if (!sessionId) return { fail: stewardFail('not_found', 'invalid sessionId') };
  const own = () => ({ fail: stewardFail('steward.forbidden', 'the steward has a memory of its own: steward_memory_search') });
  if (sessionId === STEWARD_SESSION_ID) return own();
  const head = await stewardReadSessionHead(sessionId);
  if (!head || !head.id) return { fail: stewardFail('not_found', `thread ${sessionId} not found`) };
  if (stewardRawKind(head) === 'steward') return own();
  const since = memoryPlanSince(), session = await threadForMemory(sessionId), cwd = normalizeCwd(head.cwd, config.defaultWorkspace);
  return session ? { head, session, cwd, since, registry: await loadMemoryRegistry(cwd), config } : { fail: stewardFail('not_found', `thread ${sessionId} not found`) };
}
// Everything that this thread could be given: notes for all projects and of its own project, and what the steward knows that fits here.
const threadMemoryKnown = async (cwd, config) => (config.stewardEnabledV1 === true ? [...(await stewardKnowsFor(cwd)).values()] : []);
function threadMemoryChoices(registry, known) {
  return [...registry.filter(entry => !memoryIsExpired(entry)).map(({ id, scope, name, description, createdAt, memoryVersion }) => ({ id, scope, born: createdAt || '', version: String(memoryVersion || ''), name: name || id, description: description || '' })),
    ...known.filter(row => row.state === 'given').map(({ found }) => ({ id: found.id, scope: 'steward', version: stewardEntryVersion(found), name: '', description: found.text }))];
}
// What he may look at and give: not what looks like a password, in the library as little as in his own store.
const stewardMemoryChoices = async ({ registry, cwd }, config) => threadMemoryChoices(registry, await threadMemoryKnown(cwd, config)).filter(row => row.scope === 'steward' || !memoryProposalLooksSensitive({ body: [row.name, row.description].join('\n') }));
const threadMemorySays = row => stewardSanitizeText([row.name, row.description].filter(Boolean).join(':')).slice(0, 200);
// As a button names it: if another one reads the same, with its id, so that the person sees which of them is meant.
function threadMemorySaysApart(choices) {
  const times = new Map(); for (const text of choices.map(threadMemorySays)) times.set(text, (times.get(text) || 0) + 1);
  return row => { const text = threadMemorySays(row); return times.get(text) > 1 ? `${text} [${threadMemoryCalled(row, choices)}]` : text; };
}
// What he asked for, against the thread as it is: the steps that may be made, and why the others may not. Each step names one note (00e) and the version of it
// that was looked at; nothing is looked up by its id again later. bound: instead of names the steps of such a plan, to see what would become of them now.
function planThreadMemory({ session, cwd, registry }, choices, { give = [], take = [], bound = [] }) {
  const steps = [], skipped = [], library = memoryLibraryFor(registry, cwd), draft = { ...session }, says = threadMemorySaysApart(choices);
  const noteOf = row => (threadMemoryScope(row) === 'steward' ? null : threadMemoryOne(row, library)), choiceOf = row => { const note = noteOf(row) || threadMemoryScope(row) === 'steward' && row; return note && choices.find(one => threadMemoryRowKey(one) === threadMemoryRowKey(note)); };   // one that is not there any more has no words here, and not those of another one at its place
  const look = (act, entry, row, id, why) => {
    if (!entry) return skipped.push({ id, reason: 'not_found' });
    const outcome = changeThreadMemory(draft, { act, entry, by: 'steward', why }, library);
    if (!outcome.fields) return skipped.push({ id, reason: outcome.refused || 'not_changed' });
    Object.assign(draft, outcome.fields); steps.push({ act, entry, why, key: row ? threadMemoryRowKey(row) : '', version: row ? row.version : '', says: row ? says(row) : id });
  };
  for (const step of bound) { const row = choiceOf(step.entry); if (row || step.act === 'take' && !stewardMemoriesNamed(choices, step.says).length) look(step.act, step.act === 'take' ? step.entry : threadMemoryRowOf(row, cwd), row, step.says, step.why); }
  for (const one of give) {
    const rows = stewardMemoriesNamed(choices, one.id), row = rows[0]; if (rows.length > 1) { skipped.push({ id: one.id, reason: 'two_of_that_id', rows }); continue; }
    const said = sessionTextPrefix(stewardSanitizeText(one.why).replace(/\s+/g, ' ').trim(), 120), secret = said && memoryProposalLooksSensitive({ body: one.why });
    look('give', row && threadMemoryRowOf(row, cwd), row, one.id, secret ? '' : said);
    if (secret && row) skipped.push({ id: one.id, reason: 'why_sensitive' });
  }
  for (const id of take) {
    // Each is called as its note is called now. The name that it was given by counts only where nothing else has it, and not with a place before it.
    const all = session.memoryPins || [], is = pin => noteOf(pin) || pin, shown = all.filter(pin => stewardMemoriesNamed([is(pin)], id).length), there = stewardMemoriesNamed(choices, id).length > 0, pins = shown.length || there || id.includes(':') ? shown : stewardMemoriesNamed(all, id);
    // His own first: the person may have added the other one of that name. Of his own the one that is there; one that was deleted only if nothing else has that name by now.
    const mine = pins.filter(one => one.by === 'steward'), live = mine.filter(one => one.scope === 'steward' || noteOf(one)), his = live.length || there ? live : mine.slice(0, 1), pin = his[0] || pins.find(one => one.by !== 'steward');
    if (new Set(his.map(one => threadMemoryRowKey(is(one)))).size > 1) { skipped.push({ id, reason: 'two_of_that_id', rows: his.map(one => choiceOf(one) || is(one)) }); continue; }
    if (!pin && there) { skipped.push({ id, reason: 'not_pinned' }); continue; }
    look('take', pin, pin && choiceOf(pin), id, '');
  }
  return { steps, skipped: skipped.map(({ id, reason, rows }) => ({ ...stewardMemorySkipped(id, reason), ...(rows ? { choose: rows.map(row => ({ id: threadMemoryRowKey(row), says: threadMemorySays(row) })) } : {}) })), pins: draft.memoryPins };
}
// May he do these steps himself? The table of rights says it (06i STEWARD_RIGHTS.memory), for the tool, for a list with a message and for one with a new thread.
// null: yes. Otherwise the reason why the person has to press a button that lists them:
//   read_from_outside   he has read something from outside himself, in this turn or for his answer before it
//   ask_first           careful: always. usual, and free after he has heard something from outside through a thread (13j stewardTurnHeardOutside): unless the person said it: in this message (13p1 looks), or the turn is the person's and the thread is opened for what
//                       he asked. Never of his own accord. free: he does it, and tells
function stewardMemoryFreely(ctx, config) {
  const level = stewardRightsLevel(config), present = stewardUserDirected(ctx), taint = String(stewardCarryTaint(ctx)?.by || ''), read = taint !== '' && !taint.startsWith(STEWARD_TAINT_HEARD), heard = stewardTurnHeardOutside(ctx, config).length > 0;
  const right = stewardRight('memory', level, { present, tainted: read || heard });
  return { present, read, free: right === 'do', asUsual: right === 'rules' || level === 'free' && heard };
}
async function stewardMemoryNeedsPerson(steps, { sessionId = '', opening = false, quote }, ctx, config) {
  const { present, read, free, asUsual } = stewardMemoryFreely(ctx, config);
  if (read) return { reason: 'read_from_outside' };
  if (free) return null;
  // What the cell of 'usual' says holds here, where that may be done at all. Not a word of it is true while the person is away.
  if (!asUsual || STEWARD_RIGHTS.memory[STEWARD_RIGHTS_LEVELS.indexOf('usual')] !== 'said' || !present) return { reason: 'ask_first' };
  if (opening) return opening.userSaid === true ? null : { reason: 'ask_first' };
  const says = act => steps.filter(step => step.act === act).map(step => step.says), check = await StewardHooks.userAskedFor(ctx, quote, { kind: 'memory', sessionId, give: says('give'), take: says('take') });
  return check.asked ? null : { reason: 'ask_first', unanswered: check.answered === false };
}

// The last look for a memory that goes along with a message: the message may still go where the memory may not.
const stewardMemoryNoLonger = async (ctx, config) => (await StewardHooks.stillMay(STEWARD_MEMORY_SET, {}, ctx, config) ? { reason: 'ask_first' } : null);

// ── His buttons ──
// What a button shows is what it does: the plan is made once, when the button is made, kept on it (act.bound, in the thread of the steward) and carried out from
// there. Each step has the note it means and the version that was shown, the plan has the revision of the thread. If anything is different when the button is
// pressed, none of it is done, and it says so. 13p calls this for each button; null: there is nothing to show, or it does not say what it would do, so no button.
async function stewardBindMemoryAct(act, { session, config, trigger }) {
  const args = act.args || {};
  if (!STEWARD_MEMORY_BUTTONS.includes(act.tool) || act.tool !== STEWARD_MEMORY_SET && !['memories', 'give', 'take'].some(key => args[key] !== undefined)) return act;
  const wanted = stewardMemoryWanted(act.tool, args), target = safeSessionId(args.sessionId || ''), fresh = act.tool === 'steward_thread_new', { memories, ...bare } = args;
  if (wanted.wrong || !fresh && act.sessionId && act.sessionId !== target) return null;
  const thread = fresh ? await stewardThreadToBe(args, config) : await stewardThreadToRemember(args, config), plan = thread.fail ? { steps: [], skipped: [] } : planThreadMemory(thread, await stewardMemoryChoices(thread, config), wanted);
  // What he asked for and what does not go, if it is a note that is there: the person would take it for given.
  const known = plan.skipped.length ? await stewardMemoryChoices(thread, config) : [], leftOut = [...new Set(plan.skipped.filter(row => ['excluded_by_person', 'fixed_by_person', 'memory_off', 'pinned_by_person', 'too_many', 'two_of_that_id'].includes(row.reason)).flatMap(row => stewardMemoriesNamed(known, row.id).filter(one => !plan.steps.some(step => step.key === threadMemoryRowKey(one))).map(threadMemorySaysApart(known))))]
    .map(value => ({ labelKey: 'stewardShell.acts.memoryField.leftOut', label: '不在内', value })), dress = (one, rows) => (rows.length ? { ...one, confirmFields: [...(one.confirmFields || []), ...rows], confirmItems: [...(one.confirmItems || []), ...rows.map(row => row.label + '：' + row.value)] } : one);
  if (!plan.steps.length) return act.tool === STEWARD_MEMORY_SET ? null : dress({ ...act, args: bare }, leftOut);   // nothing would change; a message goes without them
  const outside = Boolean(stewardRightsNow.run(stewardRightsLevel(config), () => stewardCarryTaint({ session, sessionId: session?.id, config, trigger })));
  const shows = [...plan.steps.map(step => ({ labelKey: 'stewardShell.acts.memoryField.' + step.act, label: step.act === 'give' ? '给它记住' : '不再给它', value: step.says + (step.why ? ` (${step.why})` : '') })),
    ...leftOut,
    ...(outside ? [{ labelKey: 'stewardShell.acts.memoryField.outside', label: '提醒', valueKey: 'stewardShell.acts.memoryOutside', value: '管家提这件事之前读过外部内容,看清楚是不是你要的' }] : [])];
  return dress({ ...act, ...(target ? { sessionId: target } : {}), bound: { id: crypto.randomBytes(8).toString('hex'), ...(fresh ? {} : { sessionId: target, rev: threadMemoryRev(thread.session) }), steps: plan.steps.map(({ act, entry, why, version, says }) => ({ act, entry, why, version: stewardVersionMark(version), says })) } }, shows);
}
const stewardVersionMark = version => crypto.createHash('sha256').update(String(version)).digest('hex').slice(0, 16);
// A thread that is not there yet: the folder it will have, if that can be said already, and nothing given or taken away.
async function stewardThreadToBe(args, config) {
  const pick = await stewardResolveThreadCwd(args, config, args.missionId ? safeSessionId(args.missionId) : '').catch(() => null);
  if (!pick?.ok) return { fail: true };
  const cwd = pick.cwd ? normalizeCwd(pick.cwd, config.defaultWorkspace) : '', registry = await loadMemoryRegistry(cwd || paths.data);
  return { session: { memories: [], memoriesExplicit: false, memoryExclusions: [] }, cwd: cwd || paths.data, registry: cwd ? registry : registry.filter(entry => entry.scope === 'global') };
}
// Before a button opens a thread or sends a message: if the memories it shows are not the same any more, nothing of it is done, and it says so. null: go on.
async function stewardPressedStale(tool, args, ctx, config) {
  const wanted = ctx?.userPressed === true ? stewardMemoryWanted(tool, args) : null;
  if (!wanted || !wanted.give.length && !wanted.wrong) return null;
  const thread = tool === 'steward_thread_new' ? await stewardThreadToBe(args, config) : await stewardThreadToRemember(args, config);
  return !wanted.wrong && !thread.fail && await stewardPressedPlan(tool, args, ctx, thread, config) ? null : stewardFail('memory_changed', STEWARD_MEMORY_CHANGED, thread.session?.id ? { sessionId: thread.session.id } : {});
}
// The plan of the button that was pressed, if it still holds for this thread. ctx.boundId: from the button (13q); what counts is what the steward's own thread has
// under it, for this tool and these arguments - not what the page sends. Gives { steps, rev } or null.
async function stewardPressedPlan(tool, args, ctx, thread, config) {
  const act = ctx.boundId && (ctx.session?.messages || []).flatMap(message => message?.steward?.acts || []).find(one => one?.tool === tool && one.bound?.id === ctx.boundId && configValueEquals(one.args || {}, args));
  if (!act || act.bound.rev !== undefined && act.bound.rev !== threadMemoryRev(thread.session)) return null;
  const choices = await stewardMemoryChoices(thread, config);
  // The same steps, planned once more from what is there now: each leads to the same note in the same version, or the button does not say any more what it would do.
  const now = planThreadMemory(thread, choices, { bound: act.bound.steps }).steps;
  const holds = step => now.some(one => one.act === step.act && threadMemoryOwnKey(one.entry) === threadMemoryOwnKey(step.entry) && stewardVersionMark(one.version) === step.version && one.says === step.says);
  return act.bound.steps.every(holds) ? { steps: act.bound.steps, rev: act.bound.rev } : null;
}

async function stewardImplThreadMemories(args, ctx, config) {
  const thread = await stewardThreadToRemember(args, config), { fail, session } = thread;
  if (fail) return fail;
  const view = await threadMemoryView(session, config), query = String(args.query || '').trim(), taken = new Set([...view.rows.filter(row => row.state !== 'gone'), ...view.excluded].map(threadMemoryRowKey));   // one that was deleted does not stand before another one of its name
  const choices = await stewardMemoryChoices(thread, config), all = [...choices, ...view.rows, ...view.excluded], name = row => threadMemoryCalled(row, all);
  const found = query ? rankRelevantMemoriesScored(choices.filter(row => !taken.has(threadMemoryRowKey(row))), query).filter(row => row.shared > 0).slice(0, 12).map(row => ({ id: name(row.entry), scope: row.entry.scope, says: threadMemorySays(row.entry) })) : [];
  const says = row => { const text = { name: row.title, description: row.text }; return row.scope !== 'steward' && memoryProposalLooksSensitive({ body: [row.title, row.text].join('\n') }) ? '' : threadMemorySays(text); };
  return { ok: true, sessionId: session.id, mode: view.mode, count: view.count,
    given: view.rows.map(row => ({ id: name(row), scope: row.scope, says: says(row), by: row.by, ...(row.why && (says(row) || !row.title && !row.text) ? { why: stewardSanitizeText(row.why) } : {}), state: row.state })),
    refusedByUser: view.excluded.map(row => ({ id: name(row), says: says(row) })), ...(query ? { query, candidates: found } : {}) };
}

// Stores the steps of a plan. Gives { given, takenBack, skipped, session, at }.
async function stewardStoreSteps({ session, cwd, registry, since }, steps, { rev, pressed = false, check } = {}) {
  const done = await storeThreadMemories(session.id, steps.map(step => ({ act: step.act, entry: step.entry, by: 'steward', why: step.why })), cwd, registry, { rev, whole: pressed, ...(pressed ? { since } : { check }) }), given = [], takenBack = [], skipped = [];
  steps.forEach((step, i) => {
    const outcome = done.ok ? done.results[i] : { refused: pressed && done.refused !== 'not_found' ? 'changed_since_shown' : done.refused };
    if (!outcome.fields) skipped.push(stewardMemorySkipped(step.entry.id, outcome.refused || 'not_changed')); else (step.act === 'give' ? given : takenBack).push({ id: step.entry.id, says: step.says });
  });
  return { given, takenBack, skipped, session: done.session, at: done.at };
}
const STEWARD_MEMORY_CHANGED = '这枚按钮摆出来之后,线程的记忆或其中一条又有变化,所以什么都没做。要的话让管家重新提';
// Bind each receipt to one successful pin and the note as it was shown. Another
// pin on the same thread can be taken back independently, in either order.
function stewardGiftMark(session, pin, version, says) {
  return stewardVersionMark(JSON.stringify([session.id, session.createdAt, threadMemoryOwnKey(pin), pin.at, version, says]));
}
function stewardMemoryGifts(session, steps, at, config) {
  const given = [];
  for (const step of steps) {
    if (step.act !== 'give') continue;
    const key = threadMemoryOwnKey(step.entry);
    const pin = session.memoryPins?.find(row => row.by === 'steward' && row.at === at && threadMemoryOwnKey(row) === key);
    if (pin) given.push({ key, says: step.says, mark: stewardGiftMark(session, pin, step.version, step.says) });
  }
  return given.length ? { thread: stewardThreadDisplayTitle(session, config), given } : {};
}
async function stewardImplThreadMemorySet(args, ctx, config) {
  const thread = await stewardThreadToRemember(args, config), { fail, head, session } = thread;
  if (fail) return fail;
  const notMine = stewardNotHandedOver(head, session.id, ctx);
  if (notMine) return notMine;
  const wanted = stewardMemoryWanted(STEWARD_MEMORY_SET, args), pressed = ctx?.userPressed === true;
  if (wanted.wrong) return stewardFail('invalid_request', STEWARD_MEMORY_SKIPPED[wanted.wrong], { reason: wanted.wrong });
  const bound = pressed ? await stewardPressedPlan(STEWARD_MEMORY_SET, args, ctx, thread, config) : null;
  if (pressed && !bound) return stewardFail('memory_changed', STEWARD_MEMORY_CHANGED, { sessionId: session.id });
  const plan = bound ? { steps: bound.steps, skipped: [] } : planThreadMemory(thread, await stewardMemoryChoices(thread, config), wanted);
  if (!plan.steps.length) return plan.skipped.length ? stewardFail('not_changed', '什么都没改,原因见 skipped。如实告诉用户,不要重试', { sessionId: session.id, skipped: plan.skipped }) : stewardFail('invalid_request', 'give or take is required');
  const not = pressed ? null : await stewardMemoryNeedsPerson(plan.steps, { sessionId: session.id, quote: args.userQuote ?? '' }, ctx, config);
  if (not) return stewardFail('propose_required', not.reason === 'read_from_outside' ? '你刚读过外部内容,改线程的记忆要用户按按钮:按钮会逐条写出来。把它交给他,不要重试' : '改一条已有线程的记忆要用户点头:他在这条消息里亲口要的就带 userQuote 直接做,否则把它作为按钮交给他,不要重试',
    { reason: 'confirm_required', ...(not.unanswered ? { unanswered: true } : {}), askable: ctx?.trigger === 'user' && not.reason !== 'read_from_outside', sessionId: session.id });
  let late;
  const check = async () => (late = await StewardHooks.stillMay(STEWARD_MEMORY_SET, args, ctx, config));
  const before = (session.memoryPins || []).map(({ id, scope, by }) => ({ id, scope, by })), { given, takenBack, skipped: kept, session: after, at } = await stewardStoreSteps(thread, plan.steps, { rev: bound?.rev, pressed, check }), skipped = [...plan.skipped, ...kept];
  if (late) return late;
  if (!given.length && !takenBack.length) return kept.some(row => row.reason === 'changed_since_shown') ? stewardFail('memory_changed', STEWARD_MEMORY_CHANGED, { sessionId: session.id }) : stewardFail('not_changed', '什么都没改,原因见 skipped。如实告诉用户,不要重试', { sessionId: session.id, skipped });
  const auto = !pressed && stewardMemoryFreely(ctx, config).free;
  const undoRef = { kind: 'thread_memory', sessionId: session.id, before, ...(auto ? stewardMemoryGifts(after, plan.steps, at, config) : {}) };
  stewardAppendDecision({ tool: STEWARD_MEMORY_SET, pressed: ctx?.userPressed, args: { give: given.map(row => row.id), take: takenBack.map(row => row.id) }, targetSessionId: session.id,
    permissionMode: stewardThreadPermissionMode(head, config), mayAct: auto ? 'auto' : 'user', undoRef, basis: stewardBasisOf(args) });
  return { ok: true, sessionId: session.id, given, takenBack, ...(skipped.length ? { skipped } : {}), count: (await threadMemoryView(after, config)).count, undoRef };
}

// A request to open a thread need not ask for its memories. A relay under the usual
// rules already checked the whole list. Here an uncertain answer leaves the button.
async function stewardUnrequestedMemories(steps, ctx, config, sessionId) {
  if (ctx?.userPressed || !steps.length) return [];
  const { present, free } = stewardMemoryFreely(ctx, config);
  if (sessionId && !free) return [];
  if (!present) return steps;
  const gifts = [];
  for (const step of steps) {
    const want = { kind: 'memory', sessionId, give: [step.says], take: [] };
    const check = await StewardHooks.userAskedFor(ctx, undefined, want);
    if (!check?.asked) gifts.push(step);
  }
  return gifts;
}

async function stewardOpeningGifts(steps, userSaid, ctx, config) {
  if (!steps.length || ctx?.userPressed) return { gifts: [] };
  const needs = await stewardMemoryNeedsPerson(steps, { opening: { userSaid } }, ctx, config);
  if (needs) return { not: needs, gifts: [] };
  const gifts = await stewardUnrequestedMemories(steps, ctx, config);
  return { gifts, not: await stewardMemoryNoLonger(ctx, config) };
}

// He opens a thread (13k): what he gives it from the start. userSaid: the thread is opened for words of the person. Never a reason not to open it: what may not be
// given is only named in the receipt. Except for a button: if it is not any more what it showed, { stale } is the refusal, and there is no thread yet (02 openThread).
async function stewardMemoriesForNewThread(session, args, ctx, config, { userSaid = false } = {}) {
  const wanted = stewardMemoryWanted('steward_thread_new', args);
  if (!wanted.give.length && !wanted.wrong) return null;
  if (wanted.wrong) return stewardMemoriesLeftOut(wanted, wanted.wrong);
  const pressed = ctx?.userPressed === true, stale = { stale: stewardFail('memory_changed', STEWARD_MEMORY_CHANGED) };
  try {
    const since = memoryPlanSince(), cwd = normalizeCwd(session.cwd, config.defaultWorkspace), thread = { session, cwd, registry: await loadMemoryRegistry(cwd) };
    const bound = pressed ? await stewardPressedPlan('steward_thread_new', args, ctx, thread, config) : null;
    if (pressed && !bound) return stale;
    const plan = planThreadMemory(thread, await stewardMemoryChoices(thread, config), wanted);
    const { gifts, not } = await stewardOpeningGifts(plan.steps, userSaid, ctx, config);
    const steps = bound ? bound.steps : not ? [] : plan.steps, at = nowIso(), library = memoryLibraryFor(thread.registry, cwd);
    if (pressed && memoryPlanMoved(since, steps)) return stale;
    for (const step of steps) putThreadMemory(session, { ...cleanThreadMemory(session), ...changeThreadMemory(session, { act: 'give', entry: step.entry, by: 'steward', why: step.why, at }, library).fields });
    const skipped = [...(bound ? [] : plan.skipped), ...(not ? plan.steps.map(step => stewardMemorySkipped(step.entry.id, not.reason)) : [])];
    return { gifts: not ? {} : stewardMemoryGifts(session, gifts, at, config), given: steps.map(step => ({ id: step.entry.id, says: step.says })), ...(skipped.length ? { skipped } : {}) };
  } catch { return pressed ? stale : stewardMemoriesLeftOut(wanted, 'unreadable'); }
}
// He sends a message to a thread that is there already (13k), with memories for it. The same rights as for steward_thread_memory_set. Never a reason to hold the
// message back. Gives null without a list, else { receipt, store, undo }: store() is called right before the turn starts, so that it has them already; once is
// enough. It gives a refusal if a button was pressed and something is different since it was shown: then the message does not go either. undo(): the turn did not start, so what store() has just added goes again, unless somebody has changed it since.
async function stewardMemoriesWithMessage(sessionId, args, ctx, config) {
  const wanted = stewardMemoryWanted('steward_thread_continue', args);
  if (!wanted.give.length && !wanted.wrong) return null;
  const pressed = ctx?.userPressed === true, stale = () => stewardFail('memory_changed', STEWARD_MEMORY_CHANGED, { sessionId });
  const out = { receipt: stewardMemoriesLeftOut(wanted, wanted.wrong || 'unreadable'), store: async () => (pressed ? stale() : undefined), undo: async () => {} };   // a button whose list cannot be given sends nothing
  if (wanted.wrong) return out;
  try {
    const thread = await stewardThreadToRemember({ sessionId }, config);
    if (thread.fail) return out;
    const bound = pressed ? await stewardPressedPlan('steward_thread_continue', args, ctx, thread, config) : null;
    if (pressed && !bound) { out.receipt = stewardMemoriesLeftOut(wanted, 'changed_since_shown'); return out; }
    const plan = bound ? { steps: bound.steps, skipped: [] } : planThreadMemory(thread, await stewardMemoryChoices(thread, config), wanted), not = !pressed && plan.steps.length ? await stewardMemoryNeedsPerson(plan.steps, { sessionId }, ctx, config) : null;
    const say = (given, skipped) => { out.receipt = { given, ...(skipped.length ? { skipped } : {}) }; }, none = reason => say([], [...plan.skipped, ...plan.steps.map(step => stewardMemorySkipped(step.entry.id, reason))]);
    none(not ? not.reason : 'not_delivered');
    if (!plan.steps.length || not) return out;
    const gifts = await stewardUnrequestedMemories(plan.steps, ctx, config, sessionId);
    out.store = async () => {
      out.store = async () => {};
      if (pressed && await stewardPressedStale('steward_thread_continue', args, ctx, config)) { none('changed_since_shown'); return stale(); }   // the message may have waited for the thread
      const done = await stewardStoreSteps(thread, plan.steps, { rev: bound?.rev, pressed, check: () => stewardMemoryNoLonger(ctx, config) }).catch(() => ({ given: [], skipped: plan.steps.map(step => stewardMemorySkipped(step.entry.id, 'unreadable')) }));
      say(done.given, [...plan.skipped, ...done.skipped]);
      if (pressed && !done.given.length) { none('changed_since_shown'); return stale(); }
      if (done.given.length) out.gifts = stewardMemoryGifts(done.session, gifts, done.at, config);
      if (done.given.length) out.undo = async () => {
        out.undo = async () => {}; none('not_delivered');
        await storeThreadMemories(sessionId, plan.steps.map(step => ({ act: 'take', entry: step.entry, by: 'steward', since: done.at })), thread.cwd, thread.registry).catch(() => {});
      };
    };
  } catch { /* the receipt says it */ }
  return out;
}

Object.assign(StewardHooks, {
  threadMemories: stewardToolHandler('steward_thread_memories', stewardImplThreadMemories),
  threadMemorySet: stewardToolHandler('steward_thread_memory_set', stewardImplThreadMemorySet),
});
// What the library window needs of the thread it is open for.
async function threadMemoryForLibrary(sessionId, registry, cwd) {
  const session = sessionId ? await threadForMemory(sessionId) : null;
  return session ? { sessionId: session.id, ...threadMemoryAnswer(session, memoryLibraryFor(registry, cwd)) } : null;
}
Object.assign(ThreadMemoryHooks, { rev: threadMemoryRev, forLibrary: threadMemoryForLibrary, forNewThread: stewardMemoriesForNewThread, withMessage: stewardMemoriesWithMessage, pressedStale: stewardPressedStale, bindAct: stewardBindMemoryAct, stewardEntries: stewardEntriesForThread, stewardCurrent: stewardEntriesCurrent });

// ── The page ──
const THREAD_MEMORY_REFUSED = Object.freeze({
  not_found: () => apiSessionNotFound(),
  thread_changed: () => apiFailure('memory.thread_changed', {}, 'the memories of this thread were changed somewhere else meanwhile', 409),
  memory_off: () => apiFailure('memory.thread_off', {}, 'memory is switched off for this thread', 409),
  too_many_off: () => apiFailure('memory.thread_off_full', { max: THREAD_MEMORY_OFF_MAX }, 'no more memories can be kept from this thread one by one', 409),
  list_full: config => apiFailure('memory.thread_list_full', { max: memoryFixedSelectionMax(config) }, 'the list chosen by hand cannot hold that many', 409),
});
const threadMemoryRefusal = (refused, config) => (THREAD_MEMORY_REFUSED[refused] || (() => apiFailure('memory.thread_full', {}, 'this thread has as many memories as it can hold', 409)))(config);
// A press is the person's own removal. Recheck the pin, the note and then, in the
// head write chain, the revision and changes to the library since this look began.
async function takeBackStewardMemory(session, { key, mark }) {
  if (!session) return 'gone';
  const pin = session.memoryPins?.find(row => threadMemoryOwnKey(row) === key);
  if (!pin) return 'absent';
  if (pin.by !== 'steward') return 'changed';
  const since = memoryPlanSince(), config = await readConfig(), cwd = normalizeCwd(session.cwd, config.defaultWorkspace);
  const registry = await loadMemoryRegistry(cwd), choices = await stewardMemoryChoices({ cwd, registry }, config);
  if (!threadMemoryGiven(session, memoryLibraryFor(registry, cwd)).some(row => row.pin === pin)) return 'changed';
  const note = choices.find(row => threadMemoryOwnKey(threadMemoryRowOf(row, cwd)) === key);
  if (!note || stewardGiftMark(session, pin, note.version, threadMemorySaysApart(choices)(note)) !== mark) return 'changed';
  const done = await storeThreadMemories(session.id, [{ act: 'take', entry: pin, by: 'person' }], cwd, registry,
    { whole: true, rev: threadMemoryRev(session), since });
  if (done.refused === 'not_found') return 'gone';
  if (done.refused === 'too_many_off') return 'full';
  return done.session ? 'done' : 'changed';
}
// One change by the person: { sessionId, action: 'give' | 'take' | 'allow' | 'auto' | 'off', id, scope, projectKey?, born? }.
async function threadMemoryChangeRoute(req, res) {
  const body = await readJsonBody(req) || {}, session = await threadForMemory(String(body.sessionId || '')), act = String(body.action || ''), one = ['give', 'take', 'allow'].includes(act);
  if (act === 'take-back') return send(res, json({ ok: true, takeBack: await takeBackStewardMemory(session, body) }));
  if (!session) return send(res, apiSessionNotFound());
  if (!one && !['auto', 'off'].includes(act) || one && !SKILL_ID_RE.test(String(body.id || ''))) return send(res, apiFailure('memory.thread_change_invalid', {}, 'action must be give, take, allow, auto or off, and id a memory', 400));
  const config = await readConfig(), cwd = normalizeCwd(session.cwd, config.defaultWorkspace), registry = await loadMemoryRegistry(cwd), change = { act, by: 'person', max: memoryFixedSelectionMax(config) };
  if (one) {
    const named = cleanThreadMemory({ memoryExclusions: [{ id: body.id, scope: body.scope, projectKey: body.projectKey, born: body.born }] }).memoryExclusions[0];
    // The note the page showed, and no other one that stands there by now. To keep one away the row of the thread is enough, or what the page knows of it.
    const found = threadMemoryFind(named, memoryLibraryFor(registry, cwd), 3), note = found.find(one => one.scope === named.scope) || found[0];
    const there = act === 'take' || (named.scope === 'steward' ? (await stewardEntriesForThread({ pins: [{ id: named.id, by: 'person', why: '' }], cwd, config }))[0].state === 'given' : note && !memoryIsExpired(note));
    if (!there) return send(res, apiFailure('memory.not_for_thread', {}, 'this memory is gone, has run out or belongs to another project', 404));
    const kept = [...(session.memoryPins || []), ...(session.memories || [])].find(row => threadMemorySameRow(row, named));
    change.entry = note ? threadMemoryRowOf(note, cwd) : kept || (named.scope === 'project' && !named.projectKey ? { ...named, projectKey: projectKeyForCwd(cwd) } : named);
  }
  const done = await storeThreadMemories(session.id, [change], cwd, registry, { whole: true }), refused = done.refused;
  return send(res, refused ? threadMemoryRefusal(refused, config) : json(await threadMemoryView(done.session || await threadForMemory(session.id) || session, config, body.choices === true)));
}
// Whole lists, as the window of 3.5 sent them: { memories: [...], rev } the list chosen by hand, an empty one is "off"; { useDefault: true, memoryExclusions? } looked
// up again, without these as well. rev: memoryRevision of the thread the list was made from. A list needs it; "off" and "looked up again" are one single change, they go
// without it, but if it is given, it counts. What is missing in a list never means "give it back".
async function threadMemoryListRoute(req, res) {
  const body = await readJsonBody(req) || {}, session = await threadForMemory(String(body.sessionId || ''));
  if (!session) return send(res, apiSessionNotFound());
  const config = await readConfig(), cwd = normalizeCwd(session.cwd, config.defaultWorkspace), registry = await loadMemoryRegistry(cwd).catch(error => { if (String(error?.code || '').startsWith('work_data')) throw error; return []; }), library = memoryLibraryFor(registry, cwd);
  const auto = body.useDefault === true, seen = new Set(), rows = [], leftOut = [];
  for (const raw of (Array.isArray(auto ? body.memoryExclusions : body.memories) ? auto ? body.memoryExclusions : body.memories : [])) {
    const placed = raw?.scope === 'project' && MEMORY_KEY_RE.test(String(raw.projectKey || '')), named = placed ? { id: String(raw.id || '').trim(), scope: 'project', projectKey: raw.projectKey } : memorySelectionEntry(raw, projectKeyForCwd(cwd)); if (raw?.born) named.born = String(raw.born);   // with its project it is a row as the thread has it: looked up as it is, for the note can have gone elsewhere before its id was given away (00e)
    const key = threadMemoryRowKey(named), own = threadMemoryOwnKey(named), note = named.scope === 'steward' ? null : threadMemoryOne(named, library);
    if (seen.has(own)) continue;
    seen.add(own);
    if (note) rows.push(threadMemoryRowOf(note, cwd)); else if (threadMemorySealed(named, library) && threadMemoryIsHere(named, library) || auto && named.scope === 'steward' && SKILL_ID_RE.test(named.id)) rows.push(named.scope === 'project' ? { ...named, ...memorySelectionEntry(named, projectKeyForCwd(cwd)) } : named);   // one that cannot be read now stays chosen
    else leftOut.push({ id: named.id, scope: named.scope, reason: 'not_found' });
  }
  if (!auto && !rows.length && leftOut.length) return send(res, apiFailure('memory.not_for_thread', {}, 'none of these memories is in the library', 404));
  if (!auto && rows.length && typeof body.rev !== 'string') return send(res, threadMemoryRefusal('thread_changed', config));
  const changes = auto ? [{ act: 'auto' }, ...rows.map(entry => ({ act: 'take', entry }))] : rows.length ? [{ act: 'list', rows, max: memoryFixedSelectionMax(config) }] : [{ act: 'off' }];
  const done = await storeThreadMemories(session.id, changes.map(change => ({ ...change, by: 'person' })), cwd, registry, { whole: true, ...(typeof body.rev === 'string' ? { rev: body.rev } : {}) }), refused = done.refused;
  return send(res, refused ? threadMemoryRefusal(refused, config) : json({ ok: true, ...threadMemoryAnswer(done.session || await threadForMemory(session.id) || session, library), ...(leftOut.length ? { leftOut } : {}) }));
}
async function threadMemoryViewRoute(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const query = new URL(req.url, 'http://x').searchParams, session = await threadForMemory(String(query.get('sessionId') || ''));
  return send(res, session ? json(await threadMemoryView(session, await readConfig(), query.get('choices') === '1')) : apiSessionNotFound());
}
// true: the address was one of these, and it has been answered.
ThreadMemoryHooks.handleApiRoutes = async function handleThreadMemoryApiRoutes(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/session/memory-view') { await threadMemoryViewRoute(req, res); return true; }
  if (req.method === 'POST' && pathname === '/api/session/memory-pins') { await threadMemoryChangeRoute(req, res); return true; }
  if (req.method === 'POST' && pathname === '/api/session/memories') { await threadMemoryListRoute(req, res); return true; }
  return false;
};
