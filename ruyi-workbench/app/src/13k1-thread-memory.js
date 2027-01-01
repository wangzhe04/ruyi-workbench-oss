// What a thread is given to remember (4.0): the list for the page, one change by the person, and what the steward knows about the person for a thread.
// The rules are in 00e. Everybody else calls this file through ThreadMemoryHooks, and so it stays outside the ring of modules.
//
// An entry of the steward's own memory for a thread: he keeps it in his store (13j), the thread keeps only its id, and each turn is given the sentence as it is
// then. Not given: an entry that was vetoed, has run out, belongs to another project, looks like a password, or any while the steward is switched off.
// wanted: only these. Looking for a password in each of them takes its time, and a turn asks this for every message that quotes one.
async function stewardKnowsFor(cwd, wanted = null) {
  const here = stewardMemoryScopeOf(cwd), entries = (await stewardReadMemoryStore()).entries;
  return new Map((wanted ? entries.filter(found => wanted.has(found.id)) : entries).map(found => [found.id, { found, state: found.state !== 'active' ? 'vetoed' : memoryIsExpired(found) ? 'expired'
    : !stewardMemoryScopeMatches(found, here) || !here && found.scope ? 'other_project' : memoryProposalLooksSensitive({ body: found.text }) ? 'sensitive' : 'given' }]));
}
async function stewardEntriesForThread({ pins, cwd, config }) {
  if (!pins.length) return [];
  const on = config && config.stewardEnabledV1 === true, known = on ? await stewardKnowsFor(cwd, new Set(pins.map(pin => pin.id))) : new Map();
  return pins.map(pin => {
    const { found, state } = known.get(pin.id) || { state: on ? 'gone' : 'steward_off' }, no = state => ({ pin, state, entry: null, text: ['vetoed', 'expired'].includes(state) ? found.text : '' });   // of another project, or like a password: not even its words
    if (state !== 'given') return no(state);
    return { pin, state: 'given', text: found.text, entry: { id: found.id, scope: 'steward', name: '', description: found.text, type: found.kind, file: 'steward:' + found.id, core: false, coreStatus: 'library',
      memoryVersion: found.updatedAt + ':' + found.text, expiresAt: found.expiresAt, createdAt: found.createdAt, updatedAt: found.updatedAt, pinned: threadMemoryPinned(pin) } };
  });
}
// Are the sentences that a prompt quotes still the ones he keeps?
async function stewardEntriesCurrent(entries, cwd) {
  const rows = await stewardEntriesForThread({ pins: entries.map(entry => ({ id: entry.id, scope: 'steward', by: entry.pinned?.by, why: entry.pinned?.why })), cwd, config: await readConfig() }).catch(() => []);
  return rows.length === entries.length && rows.every((row, i) => row.state === 'given' && row.entry.memoryVersion === entries[i].memoryVersion);
}

// The list of one thread as its next turn has it. count: what goes along whatever the message says - the pinned ones that fit, the core ones, and in a list
// chosen by hand every one of it. What is found by the words of the message comes on top and cannot be known before.
// session: the head of the thread is enough (threadForMemory).
async function threadMemoryView(session, config, withChoices = false) {
  const cwd = normalizeCwd(session.cwd, config.defaultWorkspace), mode = threadMemoryMode(session), folderKey = projectKeyForCwd(cwd);
  const registry = await loadMemoryRegistry(cwd), byKey = new Map(registry.map(entry => [entry.scope + ':' + entry.id, entry])), sealed = new Set(registry.sealed || []), has = threadMemoryLibraryKeys(registry);
  const excluded = memoryExclusionSet(session, cwd, registry), eligible = eligibleMemoryEntries(session, registry, cwd, config), eligibleKeys = new Set(eligible.map(entry => entry.scope + ':' + entry.id));
  const says = entry => ({ id: entry.id, scope: entry.scope, title: entry.name || entry.id, text: entry.description || '' });
  const core = mode === 'off' ? [] : (await resolveCoreMemoryState(cwd, eligible.filter(entry => entry.core), config)).active, coreKeys = new Set(core.map(entry => entry.scope + ':' + entry.id));
  const lent = await stewardEntriesForThread({ pins: (session.memoryPins || []).filter(pin => pin.scope === 'steward'), cwd, config });
  const counted = new Set(threadMemoryPins(session, excluded).map(threadMemoryRowKey)), rows = [], give = [];
  for (const pin of session.memoryPins || []) {
    const own = pin.scope === 'steward' ? lent.find(row => row.pin.id === pin.id) : null, here = pin.scope !== 'project' || !pin.projectKey || memoryStoredFor(pin.projectKey, folderKey);
    const key = here ? threadMemoryPinKey(pin, has) : threadMemoryRowKey(pin), [scope, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)], entry = here ? byKey.get(key) : null;
    if (here && (excluded.has(key) || excluded.has(threadMemoryRowKey(pin)))) continue;
    const state = own ? own.state : !here ? 'other_project' : !entry ? sealed.has(key) ? 'sealed' : 'gone' : memoryIsExpired(entry) ? 'expired' : 'given';
    const row = { ...(own ? { id: pin.id, scope: 'steward', title: own.text, text: '' } : entry ? says(entry) : { id, scope, title: id, text: '' }), by: pin.by, why: pin.why, at: pin.at,
      state: state === 'given' && !counted.has(threadMemoryRowKey(pin)) ? 'resting' : state };
    rows.push(row);
    if (row.state === 'given' && !coreKeys.has(key)) give.push({ row, entry: own ? own.entry : { ...entry, pinned: threadMemoryPinned(pin) } });
  }
  // With the same marks as in the request (06d): they take room, too.
  const left = give.length ? new Set(renderGivenMemories(give.map(one => one.entry), activeOpenAiProvider(configForSessionEngineRoute(config, session)) ? 'openai' : 'claude', config, await buildMemoryConflictMap(cwd).catch(() => null)).left) : new Set();
  for (const one of give) if (left.has(threadMemoryRowKey(one.entry))) one.row.state = 'no_room';
  const listed = new Set(rows.map(threadMemoryRowKey));
  if (mode === 'fixed') for (const entry of eligible) if (!listed.has(entry.scope + ':' + entry.id)) { listed.add(entry.scope + ':' + entry.id); rows.push({ ...says(entry), by: 'person', why: '', at: '', state: 'given' }); }
  for (const entry of core) if (!listed.has(entry.scope + ':' + entry.id)) rows.push({ ...says(entry), by: 'core', why: '', at: '', state: 'given' });
  const lentOff = await stewardEntriesForThread({ pins: (session.memoryExclusions || []).filter(row => threadMemoryScope(row) === 'steward'), cwd, config });
  const off = [...excluded].map(key => { const at = key.indexOf(':'), scope = key.slice(0, at), id = key.slice(at + 1), entry = byKey.get(key), own = lentOff.find(row => row.pin.id === id); return scope === 'steward' ? own?.text ? { id, scope, title: own.text, text: '' } : null : entry ? says(entry) : null; }).filter(Boolean);
  const shown = new Set([...rows, ...off].map(threadMemoryRowKey));
  const choices = withChoices && mode !== 'off' ? threadMemoryChoices(registry, await threadMemoryKnown(cwd, config)).filter(row => !shown.has(threadMemoryRowKey(row)))
    .map(row => ({ id: row.id, scope: row.scope, title: sessionTextPrefix(row.name || row.description, 160), text: row.name ? sessionTextPrefix(row.description, 160) : '' })) : null;   // all of them, the page looks through them
  return { ok: true, sessionId: session.id, ...(choices ? { choices } : {}), fields: { memories: session.memories || [], memoriesExplicit: session.memoriesExplicit === true, memoryExclusions: session.memoryExclusions || [] }, mode, count: rows.filter(row => row.state === 'given').length, rows, excluded: off, lookedUp: mode === 'auto' && eligibleKeys.size > 0 };
}

// The thread without its messages: what the list needs stands in the head of its file, however long the thread is. Only a thread from before each one kept its
// service is read whole, its service is known from its answers.
async function threadForMemory(sessionId) {
  const head = await readSessionRouteHead(sessionId);
  return head && head.id && !normalizeSessionEngineRoute(head.engineRoute) ? loadSession(sessionId).catch(() => null) : head && head.id ? head : null;
}
// Changes by one hand, stored in one go the way every choice of a thread is stored (13 /api/session/memories): on the disk, and in the turn that runs.
// Each is measured against the thread as it is stored now: the person may have changed it meanwhile. `changes` as in 00e; registry: the library, read just before.
// Gives { ok, results: [what 00e says to each], session: the thread after it } or { ok: false, refused }.
async function storeThreadMemories(sessionId, changes, cwd, registry) {
  const at = nowIso(); let results = null, fields = {}, written;
  try { written = await mutateSession(sessionId, fresh => {
    const excluded = memoryExclusionSet(fresh, cwd, registry), draft = { ...fresh }; fields = {};
    results = changes.map(change => { const outcome = changeThreadMemory(draft, { ...change, at }, excluded); Object.assign(draft, outcome.fields); Object.assign(fields, outcome.fields); return outcome; });
    if (!Object.keys(fields).length) return { abort: true };
    Object.assign(fresh, fields);
  }, { writer: 'thread_memory' }); } catch (error) { if (error?.code === 'session.rewound_during_write') return { ok: false, refused: 'changed_meanwhile' }; throw error; }
  const some = Object.keys(fields).length > 0;
  if (!results || some && !written.session) return { ok: false, refused: 'not_found' };
  if (!some) return { ok: true, results, session: null };
  const live = activeChildren.get(sessionId); if (live && live.session) Object.assign(live.session, fields);
  RUYI_EVENTS.emit('thread.memory', { sessionId });
  return { ok: true, results, session: written.session };
}

// ── The two tools of the steward ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// May he do it now? In this ONE place, by the line 'memory' of his rights (06i STEWARD_RIGHTS).
//   'do'     the person pressed the button; he opens the thread himself and gives it what it needs from the start; or the person lets him choose ('free').
//   'ask'    the person has to ask for it in this very message (checked apart, 13p1), else it becomes a button.
//            So it is at 'free', too, once he has heard something from outside (13j stewardTurnHeardOutside): then the rules of 'usual' hold.
//   'press'  'careful': a button each time.
// What he read from outside in the same turn is held before this: 13g STEWARD_TAINT_GATED_TOOLS for the tool; a list that goes along with a new thread or a
// message is left out then, also when the person presses the button for the thread: that button does not say what is in the list.
const stewardMemoryAct = (config, ctx) => (stewardRight('memory', stewardRightsLevel(config), { pressed: ctx?.userPressed === true }) === 'do' && (ctx?.userPressed === true || !stewardTurnHeardOutside(ctx, config).length) ? 'do' : stewardRightsLevel(config) === 'careful' ? 'press' : ctx?.opening === true ? 'do' : 'ask');
const STEWARD_MEMORY_SKIPPED = Object.freeze({ excluded_by_person: '用户说过不给这条线程,只有他自己能在线程的「记忆」里点「还是给它」', pinned_by_person: '这是用户自己加的,你拿不掉', not_pinned: '本来就没有专门给它',
  fixed_by_person: '这条线程的记忆是用户亲手选定的,你不能加', memory_off: '用户把这条线程的记忆关掉了', too_many: '这条线程的记忆已经满了', not_found: '没有这条记忆,或者它过期了、是别的项目的、像密码', not_changed: '已经是这样了', changed_meanwhile: '这条线程刚被撤回过,没有改成',
  read_from_outside: '这一回合读过外部内容,没有替这条线程加记忆', ask_first: '记忆没有加:这要用户点头。要加就用 steward_thread_memory_set 做成按钮交给他', not_delivered: '话没有递到,记忆也就没有加', unreadable: '这次没能读到记忆,一条都没加' });
const stewardMemorySkipped = (id, reason) => ({ id: String(id || ''), reason, note: STEWARD_MEMORY_SKIPPED[reason] || '' });
const stewardMemoriesLeftOut = (wanted, reason) => ({ given: [], skipped: wanted.slice(0, 12).map(row => stewardMemorySkipped(row && row.id, reason)) });


async function stewardThreadToRemember(args, config) {
  const sessionId = safeSessionId(args.sessionId);
  if (!sessionId) return { fail: stewardFail('not_found', 'invalid sessionId') };
  const own = () => ({ fail: stewardFail('steward.forbidden', 'the steward has a memory of its own: steward_memory_search') });
  if (sessionId === STEWARD_SESSION_ID) return own();
  const head = await stewardReadSessionHead(sessionId);
  if (!head || !head.id) return { fail: stewardFail('not_found', `thread ${sessionId} not found`) };
  if (stewardRawKind(head) === 'steward') return own();
  const session = await threadForMemory(sessionId), cwd = normalizeCwd(head.cwd, config.defaultWorkspace);
  return session ? { head, session, cwd, registry: await loadMemoryRegistry(cwd) } : { fail: stewardFail('not_found', `thread ${sessionId} not found`) };
}
// Everything that this thread could be given: notes for all projects and of its own project, and what the steward knows that fits here.
const threadMemoryKnown = async (cwd, config) => (config.stewardEnabledV1 === true ? [...(await stewardKnowsFor(cwd)).values()] : []);
function threadMemoryChoices(registry, known) {
  return [...registry.filter(entry => !memoryIsExpired(entry)).map(({ id, scope, name, description }) => ({ id, scope, name: name || id, description: description || '' })),
    ...known.filter(row => row.state === 'given').map(({ found }) => ({ id: found.id, scope: 'steward', name: '', description: found.text }))];
}
// A memory as a change of 00e names it. was: the same note under the scope it had when the thread was told about it.
const threadMemoryEntry = (row, cwd, has) => (row.scope === 'steward' ? { id: row.id, scope: 'steward' }
  : { ...memorySelectionEntry({ id: row.id, scope: row.scope }, projectKeyForCwd(cwd)), was: threadMemoryKeyWas(row.scope + ':' + row.id, has) });
const threadMemorySays = row => stewardSanitizeText([row.name, row.description].filter(Boolean).join(':')).slice(0, 200);
// What he asked for, against the thread as it is: the changes that may be made, and why the others may not.
function planThreadMemory({ session, cwd, registry }, choices, { give = [], take = [] }) {
  const steps = [], skipped = [], excluded = memoryExclusionSet(session, cwd, registry), has = threadMemoryLibraryKeys(registry), draft = { ...session };
  const look = (act, id, why) => {
    const row = choices.find(one => one.id === id && one.scope === 'project') || choices.find(one => one.id === id), pins = (session.memoryPins || []).filter(one => one.id === id), pin = pins.find(one => one.by === 'steward') || pins[0];   // his own first: the person may have added the other one of that name
    if (act === 'give' && !row || act === 'take' && !row && !pin) return skipped.push({ id, reason: 'not_found' });
    const entry = act === 'take' && pin ? pin : threadMemoryEntry(row, cwd, has);
    const outcome = changeThreadMemory(draft, { act, entry, by: 'steward', why }, excluded);
    if (!outcome.fields) return skipped.push({ id, reason: outcome.refused || 'not_changed' });
    Object.assign(draft, outcome.fields); steps.push({ act, entry, why, says: row ? threadMemorySays(row) : id });
  };
  for (const row of (Array.isArray(give) ? give : []).slice(0, 12)) look('give', String((row && row.id) || ''), sessionTextPrefix(stewardSanitizeText(String((row && row.why) || '')).replace(/\s+/g, ' ').trim(), 120));
  for (const id of (Array.isArray(take) ? take : []).slice(0, 12)) look('take', String(id || ''), '');
  return { steps, skipped: skipped.map(row => stewardMemorySkipped(row.id, row.reason)), pins: draft.memoryPins };
}

async function stewardImplThreadMemories(args, ctx, config) {
  const { fail, session, cwd, registry } = await stewardThreadToRemember(args, config);
  if (fail) return fail;
  const view = await threadMemoryView(session, config), query = String(args.query || '').trim(), taken = new Set([...view.rows, ...view.excluded].map(threadMemoryRowKey));
  const found = query ? rankRelevantMemoriesScored(threadMemoryChoices(registry, await threadMemoryKnown(cwd, config)).filter(row => !taken.has(threadMemoryRowKey(row))), query).filter(row => row.shared > 0).slice(0, 12).map(row => ({ id: row.entry.id, scope: row.entry.scope, says: threadMemorySays(row.entry) })) : [];
  return { ok: true, sessionId: session.id, mode: view.mode, count: view.count,
    given: view.rows.map(row => ({ id: row.id, scope: row.scope, says: threadMemorySays({ name: row.title, description: row.text }), by: row.by, ...(row.why ? { why: stewardSanitizeText(row.why) } : {}), state: row.state })),
    refusedByUser: view.excluded.map(row => ({ id: row.id, says: threadMemorySays({ name: row.title, description: row.text }) })), ...(query ? { query, candidates: found } : {}) };
}

// Did the person ask for these changes, or press the button for them? null: yes. Else what 13p1 found.
async function stewardMemoryNotAsked(steps, sessionId, quote, ctx, config) {
  const may = stewardMemoryAct(config, ctx); if (may !== 'ask') return may === 'do' ? null : { asked: false };
  const says = act => steps.filter(step => step.act === act).map(step => step.says), check = await StewardHooks.userAskedFor(ctx, quote, { kind: 'memory', sessionId, give: says('give'), take: says('take') });
  return check.asked ? null : check;
}
// Stores the steps of a plan. Gives { given, takenBack, skipped, session }.
async function stewardStoreSteps({ session, cwd, registry }, steps) {
  const done = await storeThreadMemories(session.id, steps.map(step => ({ act: step.act, entry: step.entry, by: 'steward', why: step.why })), cwd, registry), given = [], takenBack = [], skipped = [];
  steps.forEach((step, i) => {
    const outcome = done.ok ? done.results[i] : { refused: done.refused };
    if (!outcome.fields) skipped.push(stewardMemorySkipped(step.entry.id, outcome.refused || 'not_changed')); else (step.act === 'give' ? given : takenBack).push({ id: step.entry.id, says: step.says });
  });
  return { given, takenBack, skipped, session: done.session };
}
async function stewardImplThreadMemorySet(args, ctx, config) {
  const thread = await stewardThreadToRemember(args, config), { fail, head, session, cwd, registry } = thread;
  if (fail) return fail;
  const notMine = stewardNotHandedOver(head, session.id, ctx);
  if (notMine) return notMine;
  const plan = planThreadMemory(thread, threadMemoryChoices(registry, await threadMemoryKnown(cwd, config)), args);
  if (!plan.steps.length) return plan.skipped.length ? stewardFail('not_changed', '什么都没改,原因见 skipped。如实告诉用户,不要重试', { sessionId: session.id, skipped: plan.skipped }) : stewardFail('invalid_request', 'give or take is required');
  const not = await stewardMemoryNotAsked(plan.steps, session.id, args.userQuote ?? '', ctx, config);
  if (not) return stewardFail('propose_required', '改一条已有线程的记忆要用户点头:他在这条消息里亲口要的就带 userQuote 直接做,否则把它作为按钮交给他,不要重试',
    { reason: 'confirm_required', ...(not.answered === false ? { unanswered: true } : {}), askable: ctx?.trigger === 'user', sessionId: session.id });
  const late = await StewardHooks.stillMay('steward_thread_memory_set', args, ctx, config); if (late) return late;
  const before = (session.memoryPins || []).map(({ id, scope, by }) => ({ id, scope, by })), { given, takenBack, skipped: kept, session: after } = await stewardStoreSteps(thread, plan.steps), skipped = [...plan.skipped, ...kept];
  if (!given.length && !takenBack.length) return stewardFail('not_changed', '什么都没改,原因见 skipped。如实告诉用户,不要重试', { sessionId: session.id, skipped });
  const undoRef = { kind: 'thread_memory', sessionId: session.id, before };
  stewardAppendDecision({ tool: 'steward_thread_memory_set', pressed: ctx?.userPressed, args: { give: given.map(row => row.id), take: takenBack.map(row => row.id) }, targetSessionId: session.id,
    permissionMode: stewardThreadPermissionMode(head, config), mayAct: ctx?.userPressed === true || stewardMemoryAct(config, ctx) !== 'do' ? 'user' : 'auto', undoRef, basis: stewardBasisOf(args) });
  return { ok: true, sessionId: session.id, given, takenBack, ...(skipped.length ? { skipped } : {}), count: (await threadMemoryView(after, config)).count, undoRef };
}
// What a button of his would change in the memories of a thread, one row each (13p puts them on it): the words come from the store, not from him. But for his
// reason, and so it stands there, too. Empty: nothing would happen.
async function stewardMemoryActShows(args, config) {
  const thread = await stewardThreadToRemember(args, config);
  if (thread.fail) return [];
  return planThreadMemory(thread, threadMemoryChoices(thread.registry, await threadMemoryKnown(thread.cwd, config)), { give: args.give || args.memories, take: args.take }).steps
    .map(step => ({ labelKey: 'stewardShell.acts.memoryField.' + step.act, label: '', value: step.says + (step.why ? ` (${step.why})` : '') }));
}

// He opens a thread (13k): what he gives it from the start. Never a reason not to open it: what may not be given is only named in the receipt.
async function stewardMemoriesForNewThread(session, wanted, ctx, config) {
  if (!Array.isArray(wanted) || !wanted.length) return null;
  if (stewardTurnTaintedBy(ctx).length) return stewardMemoriesLeftOut(wanted, 'read_from_outside');
  if (stewardMemoryAct(config, { ...ctx, opening: true }) !== 'do') return stewardMemoriesLeftOut(wanted, 'ask_first');
  try {
    const cwd = normalizeCwd(session.cwd, config.defaultWorkspace), registry = await loadMemoryRegistry(cwd), plan = planThreadMemory({ session, cwd, registry }, threadMemoryChoices(registry, await threadMemoryKnown(cwd, config)), { give: wanted }), at = nowIso();
    if (plan.steps.length) session.memoryPins = plan.pins.map(pin => (pin.at ? pin : { ...pin, at }));
    return { given: plan.steps.map(step => ({ id: step.entry.id, says: step.says })), ...(plan.skipped.length ? { skipped: plan.skipped } : {}) };
  } catch { return stewardMemoriesLeftOut(wanted, 'unreadable'); }
}
// He sends a message to a thread that is there already (13k), with memories for it. The same rights as for steward_thread_memory_set. Never a reason to hold the
// message back. Gives null without a list, else { receipt, store }: store() is called right before the turn starts, so that it has them already; once is enough.
async function stewardMemoriesWithMessage(sessionId, wanted, ctx, config) {
  if (!Array.isArray(wanted) || !wanted.length) return null;
  const out = { receipt: stewardMemoriesLeftOut(wanted, 'unreadable'), store: async () => {} };
  if (stewardTurnTaintedBy(ctx).length) { out.receipt = stewardMemoriesLeftOut(wanted, 'read_from_outside'); return out; }
  try {
    const thread = await stewardThreadToRemember({ sessionId }, config);
    if (thread.fail) return out;
    const plan = planThreadMemory(thread, threadMemoryChoices(thread.registry, await threadMemoryKnown(thread.cwd, config)), { give: wanted });
    const wait = plan.steps.length && await stewardMemoryNotAsked(plan.steps, sessionId, undefined, ctx, config) ? plan.steps.map(step => stewardMemorySkipped(step.entry.id, 'ask_first')) : [];
    const say = (given, skipped) => { out.receipt = { given, ...(skipped.length ? { skipped } : {}) }; };
    say([], [...plan.skipped, ...wait]);
    if (!plan.steps.length || wait.length) return out;
    say([], [...plan.skipped, ...plan.steps.map(step => stewardMemorySkipped(step.entry.id, 'not_delivered'))]);
    out.store = async () => {
      out.store = async () => {};
      const done = await stewardStoreSteps(thread, plan.steps).catch(() => ({ given: [], skipped: plan.steps.map(step => stewardMemorySkipped(step.entry.id, 'unreadable')) }));
      say(done.given, [...plan.skipped, ...done.skipped]);
    };
  } catch { /* the receipt says it */ }
  return out;
}

Object.assign(StewardHooks, {
  threadMemories: stewardToolHandler('steward_thread_memories', stewardImplThreadMemories),
  threadMemorySet: stewardToolHandler('steward_thread_memory_set', stewardImplThreadMemorySet),
});
ThreadMemoryHooks.forNewThread = stewardMemoriesForNewThread;
ThreadMemoryHooks.withMessage = stewardMemoriesWithMessage;
ThreadMemoryHooks.actShows = stewardMemoryActShows;
ThreadMemoryHooks.stewardEntries = stewardEntriesForThread;
ThreadMemoryHooks.stewardCurrent = stewardEntriesCurrent;
ThreadMemoryHooks.handleApiRoutes = async function handleThreadMemoryApiRoutes(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/session/memory-view') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const query = new URL(req.url, 'http://x').searchParams, session = await threadForMemory(String(query.get('sessionId') || ''));
    if (!session) return send(res, apiSessionNotFound());
    return send(res, json(await threadMemoryView(session, await readConfig(), query.get('choices') === '1')));
  }
  if (req.method === 'POST' && pathname === '/api/session/memory-pins') {
    const body = await readJsonBody(req) || {}, session = await threadForMemory(String(body.sessionId || '')), act = String(body.action || '');
    if (!session) return send(res, apiSessionNotFound());
    if (!['give', 'take'].includes(act) || !SKILL_ID_RE.test(String(body.id || ''))) return send(res, apiFailure('memory.thread_change_invalid', {}, 'action must be give or take, and id a memory', 400));
    const config = await readConfig(), cwd = normalizeCwd(session.cwd, config.defaultWorkspace), scope = threadMemoryScope({ id: body.id, scope: body.scope, projectKey: body.scope === 'project' ? 'x' : '' });
    const registry = await loadMemoryRegistry(cwd), entry = threadMemoryEntry({ id: String(body.id), scope }, cwd, threadMemoryLibraryKeys(registry));
    if (act === 'give') {
      const there = scope === 'steward' ? (await stewardEntriesForThread({ pins: [{ id: entry.id, by: 'person', why: '' }], cwd, config }))[0].state === 'given'
        : registry.some(row => row.scope === entry.scope && row.id === entry.id && !memoryIsExpired(row));
      if (!there) return send(res, apiFailure('memory.not_for_thread', {}, 'this memory is gone, has run out or belongs to another project', 404));
    }
    const done = await storeThreadMemories(session.id, [{ act, entry, by: 'person' }], cwd, registry), refused = done.refused || done.results[0].refused;
    if (refused === 'changed_meanwhile') return send(res, apiFailure('session.rewound_during_write', {}, 'the thread was rewound meanwhile', 409));
    if (refused === 'not_found') return send(res, apiSessionNotFound());
    if (refused === 'memory_off') return send(res, apiFailure('memory.thread_off', {}, 'memory is switched off for this thread', 409));
    if (refused === 'too_many_off') return send(res, apiFailure('memory.thread_off_full', { max: THREAD_MEMORY_OFF_MAX }, 'no more memories can be kept from this thread one by one', 409));
    if (refused) return send(res, apiFailure('memory.thread_full', {}, 'this thread has as many memories as it can hold', 409));
    return send(res, json(await threadMemoryView(done.session || session, config, body.choices === true)));
  }
};
