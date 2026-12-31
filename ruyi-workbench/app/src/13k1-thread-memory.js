// What a thread is given to remember (4.0): the list for the page, one change by the person, and what the steward knows about the person for a thread.
// The rules are in 00e. Everybody else calls this file through ThreadMemoryHooks, and so it stays outside the ring of modules.
//
// An entry of the steward's own memory for a thread: he keeps it in his store (13j), the thread keeps only its id, and each turn is given the sentence as it is
// then. Not given: an entry that was vetoed, has run out, belongs to another project, looks like a password, or any while the steward is switched off.
async function stewardKnowsFor(cwd) {
  const here = stewardMemoryScopeOf(cwd);
  return new Map((await stewardReadMemoryStore()).entries.map(found => [found.id, { found, state: found.state !== 'active' ? 'vetoed' : memoryIsExpired(found) ? 'expired'
    : !stewardMemoryScopeMatches(found, here) || !here && found.scope ? 'other_project' : memoryProposalLooksSensitive({ body: found.text }) ? 'sensitive' : 'given' }]));
}
async function stewardEntriesForThread({ pins, cwd, config }) {
  if (!pins.length) return [];
  const on = config && config.stewardEnabledV1 === true, known = on ? await stewardKnowsFor(cwd) : new Map();
  return pins.map(pin => {
    const { found, state } = known.get(pin.id) || { state: on ? 'gone' : 'steward_off' }, no = state => ({ pin, state, entry: null, text: ['vetoed', 'expired'].includes(state) ? found.text : '' });   // of another project, or like a password: not even its words
    if (state !== 'given') return no(state);
    return { pin, state: 'given', text: found.text, entry: { id: found.id, scope: 'steward', name: '', description: found.text, type: found.kind, file: 'steward:' + found.id, core: false, coreStatus: 'library',
      memoryVersion: found.updatedAt + ':' + found.text, expiresAt: found.expiresAt, createdAt: found.createdAt, updatedAt: found.updatedAt, pinned: { by: pin.by, why: pin.why } } };
  });
}
// Are the sentences that a prompt quotes still the ones he keeps?
async function stewardEntriesCurrent(entries, cwd) {
  const rows = await stewardEntriesForThread({ pins: entries.map(entry => ({ id: entry.id, ...entry.pinned })), cwd, config: await readConfig() }).catch(() => []);
  return rows.length === entries.length && rows.every((row, i) => row.state === 'given' && row.entry.memoryVersion === entries[i].memoryVersion);
}

// The list of one thread as its next turn has it. count: what goes along whatever the message says - the pinned ones that fit, the core ones, and in a list
// chosen by hand every one of it. What is found by the words of the message comes on top and cannot be known before.
async function threadMemoryView(session, config, withChoices = false) {
  const cwd = normalizeCwd(session.cwd, config.defaultWorkspace), mode = threadMemoryMode(session), folderKey = projectKeyForCwd(cwd);
  const registry = await loadMemoryRegistry(cwd), byKey = new Map(registry.map(entry => [entry.scope + ':' + entry.id, entry])), sealed = new Set(registry.sealed || []);
  const excluded = memoryExclusionSet(session, cwd), eligible = eligibleMemoryEntries(session, registry, cwd, config), eligibleKeys = new Set(eligible.map(entry => entry.scope + ':' + entry.id));
  const says = entry => ({ id: entry.id, scope: entry.scope, title: entry.name || entry.id, text: entry.description || '' });
  const core = mode === 'off' ? [] : (await resolveCoreMemoryState(cwd, eligible.filter(entry => entry.core), config)).active, coreKeys = new Set(core.map(entry => entry.scope + ':' + entry.id));
  const lent = await stewardEntriesForThread({ pins: (session.memoryPins || []).filter(pin => pin.scope === 'steward'), cwd, config });
  const counted = new Set(threadMemoryPins(session, excluded).map(threadMemoryRowKey)), rows = [], give = [];
  for (const pin of session.memoryPins || []) {
    const own = pin.scope === 'steward' ? lent.find(row => row.pin.id === pin.id) : null, id = pin.scope === 'project' && pin.projectKey ? memoryIdsSince(pin.id, pin.projectKey).at(-1) : pin.id, key = pin.scope + ':' + id;
    if (excluded.has(key) || excluded.has(threadMemoryRowKey(pin))) continue;
    const here = pin.scope !== 'project' || !pin.projectKey || memoryStoredFor(pin.projectKey, folderKey), entry = here ? byKey.get(key) : null;
    const state = own ? own.state : !here ? 'other_project' : !entry ? sealed.has(key) ? 'sealed' : 'gone' : memoryIsExpired(entry) ? 'expired' : 'given';
    const row = { ...(own ? { id: pin.id, scope: 'steward', title: own.text, text: '' } : entry ? says(entry) : { id, scope: pin.scope, title: id, text: '' }), by: pin.by, why: pin.why, at: pin.at,
      state: state === 'given' && !counted.has(threadMemoryRowKey(pin)) ? 'resting' : state };
    rows.push(row);
    if (row.state === 'given' && !coreKeys.has(key)) give.push({ row, entry: own ? own.entry : { ...entry, pinned: { by: pin.by, why: pin.why } } });
  }
  const left = give.length ? new Set(renderGivenMemories(give.map(one => one.entry), activeOpenAiProvider(configForSessionEngineRoute(config, session)) ? 'openai' : 'claude', config, null).left) : new Set();
  for (const one of give) if (left.has(threadMemoryRowKey(one.entry))) one.row.state = 'no_room';
  const listed = new Set(rows.map(threadMemoryRowKey));
  if (mode === 'fixed') for (const entry of eligible) if (!listed.has(entry.scope + ':' + entry.id)) { listed.add(entry.scope + ':' + entry.id); rows.push({ ...says(entry), by: 'person', why: '', at: '', state: 'given' }); }
  for (const entry of core) if (!listed.has(entry.scope + ':' + entry.id)) rows.push({ ...says(entry), by: 'core', why: '', at: '', state: 'given' });
  const lentOff = await stewardEntriesForThread({ pins: (session.memoryExclusions || []).filter(row => threadMemoryScope(row) === 'steward'), cwd, config });
  const off = [...excluded].map(key => { const at = key.indexOf(':'), scope = key.slice(0, at), id = key.slice(at + 1), entry = byKey.get(key), own = lentOff.find(row => row.pin.id === id); return scope === 'steward' ? own?.text ? { id, scope, title: own.text, text: '' } : null : entry ? says(entry) : null; }).filter(Boolean);
  const shown = new Set([...rows, ...off].map(threadMemoryRowKey));
  const choices = withChoices && mode !== 'off' ? (await threadMemoryChoices(cwd, config)).filter(row => !shown.has(threadMemoryRowKey(row))).slice(0, 500).map(row => ({ id: row.id, scope: row.scope, title: row.name || row.description, text: row.name ? row.description : '' })) : null;
  return { ok: true, sessionId: session.id, ...(choices ? { choices } : {}), fields: { memories: session.memories || [], memoriesExplicit: session.memoriesExplicit === true, memoryExclusions: session.memoryExclusions || [] }, mode, count: rows.filter(row => row.state === 'given').length, rows, excluded: off, lookedUp: mode === 'auto' && eligibleKeys.size > 0 };
}

// One change, stored the way every choice of a thread is stored (13 /api/session/memories): on the disk, and in the turn that runs.
// Gives { ok, unchanged? } or { ok: false, refused }. `change` as in 00e.
async function storeThreadMemory(sessionId, change, cwd) {
  let outcome = null, written;
  try { written = await mutateSession(sessionId, fresh => {
    outcome = changeThreadMemory(fresh, { ...change, at: nowIso() }, memoryExclusionSet(fresh, cwd));
    if (!outcome.fields) return { abort: true };
    Object.assign(fresh, outcome.fields);
  }, { writer: 'thread_memory' }); } catch (error) { if (error?.code === 'session.rewound_during_write') return { ok: false, refused: 'changed_meanwhile' }; throw error; }
  if (!outcome) return { ok: false, refused: 'not_found' };
  if (!outcome.fields) return outcome.refused ? { ok: false, refused: outcome.refused } : { ok: true, unchanged: true };
  if (!written.session) return { ok: false, refused: 'not_found' };
  const live = activeChildren.get(sessionId); if (live && live.session) Object.assign(live.session, outcome.fields);
  RUYI_EVENTS.emit('thread.memory', { sessionId });
  return { ok: true };
}

// ── The two tools of the steward ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// May he do it now? In this ONE place; the rights of the steward (three levels) will decide here.
//   'do'   the person pressed the button, or he opens the thread himself and gives it what it needs from the start.
//   'ask'  the person has to ask for it in this very message (checked apart, 13p1), else it becomes a button.
// What he read from outside in the same turn is held before this: 13g STEWARD_TAINT_GATED_TOOLS, and for a new thread stewardMemoriesForNewThread.
const stewardMemoryAct = (config, ctx) => (ctx && (ctx.userPressed === true || ctx.opening === true) ? 'do' : 'ask');
const STEWARD_MEMORY_SKIPPED = Object.freeze({ excluded_by_person: '用户说过不给这条线程,只有他自己能在线程的「记忆」里点「还是给它」', pinned_by_person: '这是用户自己加的,你拿不掉', not_pinned: '本来就没有专门给它',
  fixed_by_person: '这条线程的记忆是用户亲手选定的,你不能加', memory_off: '用户把这条线程的记忆关掉了', too_many: '这条线程的记忆已经满了', not_found: '没有这条记忆,或者它过期了、是别的项目的、像密码', not_changed: '已经是这样了', changed_meanwhile: '这条线程刚被撤回过,没有改成' });

async function stewardThreadToRemember(args, config) {
  const sessionId = safeSessionId(args.sessionId);
  if (!sessionId) return { fail: stewardFail('not_found', 'invalid sessionId') };
  const own = () => ({ fail: stewardFail('steward.forbidden', 'the steward has a memory of its own: steward_memory_search') });
  if (sessionId === STEWARD_SESSION_ID) return own();
  const head = await stewardReadSessionHead(sessionId);
  if (!head || !head.id) return { fail: stewardFail('not_found', `thread ${sessionId} not found`) };
  if (stewardRawKind(head) === 'steward') return own();
  const session = await loadSession(sessionId, 0, 0, SESSION_LOAD_OMIT_PROVIDER).catch(() => null);
  return session ? { head, session, cwd: normalizeCwd(session.cwd, config.defaultWorkspace) } : { fail: stewardFail('not_found', `thread ${sessionId} not found`) };
}
// Everything that this thread could be given: notes for all projects and of its own project, and what the steward knows that fits here.
async function threadMemoryChoices(cwd, config) {
  const notes = (await loadMemoryRegistry(cwd)).filter(entry => !memoryIsExpired(entry));
  return [...notes.map(({ id, scope, name, description }) => ({ id, scope, name: name || id, description: description || '' })),
    ...(config.stewardEnabledV1 === true ? [...(await stewardKnowsFor(cwd)).values()] : []).filter(row => row.state === 'given').map(({ found }) => ({ id: found.id, scope: 'steward', name: '', description: found.text }))];
}
const threadMemorySays = row => stewardSanitizeText([row.name, row.description].filter(Boolean).join(':')).slice(0, 200);
// What he asked for, against the thread as it is: the changes that may be made, and why the others may not.
function planThreadMemory(session, cwd, choices, { give = [], take = [] }) {
  const steps = [], skipped = [], excluded = memoryExclusionSet(session, cwd), folderKey = projectKeyForCwd(cwd), draft = { ...session };
  const look = (act, id, why) => {
    const row = choices.find(one => one.id === id && one.scope === 'project') || choices.find(one => one.id === id), pin = (session.memoryPins || []).find(one => one.id === id);
    if (act === 'give' && !row || act === 'take' && !row && !pin) return skipped.push({ id, reason: 'not_found' });
    const entry = act === 'take' && pin ? pin : row.scope === 'steward' ? { id, scope: 'steward' } : memorySelectionEntry({ id, scope: row.scope }, folderKey);
    const outcome = changeThreadMemory(draft, { act, entry, by: 'steward', why }, excluded);
    if (!outcome.fields) return skipped.push({ id, reason: outcome.refused || 'not_changed' });
    Object.assign(draft, outcome.fields); steps.push({ act, entry, why, says: row ? threadMemorySays(row) : id });
  };
  for (const row of (Array.isArray(give) ? give : []).slice(0, 12)) look('give', String((row && row.id) || ''), sessionTextPrefix(stewardSanitizeText(String((row && row.why) || '')).replace(/\s+/g, ' ').trim(), 120));
  for (const id of (Array.isArray(take) ? take : []).slice(0, 12)) look('take', String(id || ''), '');
  return { steps, skipped: skipped.map(row => ({ ...row, note: STEWARD_MEMORY_SKIPPED[row.reason] || '' })), pins: draft.memoryPins };
}

async function stewardImplThreadMemories(args, ctx, config) {
  const { fail, session, cwd } = await stewardThreadToRemember(args, config);
  if (fail) return fail;
  const view = await threadMemoryView(session, config), query = String(args.query || '').trim(), taken = new Set([...view.rows, ...view.excluded].map(threadMemoryRowKey));
  const found = query ? rankRelevantMemoriesScored((await threadMemoryChoices(cwd, config)).filter(row => !taken.has(threadMemoryRowKey(row))), query).filter(row => row.shared > 0).slice(0, 12).map(row => ({ id: row.entry.id, scope: row.entry.scope, says: threadMemorySays(row.entry) })) : [];
  return { ok: true, sessionId: session.id, mode: view.mode, count: view.count,
    given: view.rows.map(row => ({ id: row.id, scope: row.scope, says: threadMemorySays({ name: row.title, description: row.text }), by: row.by, ...(row.why ? { why: stewardSanitizeText(row.why) } : {}), state: row.state })),
    refusedByUser: view.excluded.map(row => ({ id: row.id, says: threadMemorySays({ name: row.title, description: row.text }) })), ...(query ? { query, candidates: found } : {}) };
}

async function stewardImplThreadMemorySet(args, ctx, config) {
  const { fail, head, session, cwd } = await stewardThreadToRemember(args, config);
  if (fail) return fail;
  const notMine = stewardNotHandedOver(head, session.id, ctx);
  if (notMine) return notMine;
  const { steps, skipped } = planThreadMemory(session, cwd, await threadMemoryChoices(cwd, config), args);
  if (!steps.length) return skipped.length ? stewardFail('not_changed', '什么都没改,原因见 skipped。如实告诉用户,不要重试', { sessionId: session.id, skipped }) : stewardFail('invalid_request', 'give or take is required');
  if (stewardMemoryAct(config, ctx) === 'ask') {
    const says = act => steps.filter(step => step.act === act).map(step => step.says), check = await StewardHooks.userAskedFor(ctx, args.userQuote ?? '', { kind: 'memory', sessionId: session.id, give: says('give'), take: says('take') });
    if (!check.asked) return stewardFail('propose_required', '改一条已有线程的记忆要用户点头:他在这条消息里亲口要的就带 userQuote 直接做,否则把它作为按钮交给他,不要重试',
      { reason: 'confirm_required', ...(check.answered === false ? { unanswered: true } : {}), askable: ctx?.trigger === 'user', sessionId: session.id });
  }
  const before = (session.memoryPins || []).map(({ id, scope, by }) => ({ id, scope, by })), given = [], takenBack = [];
  for (const step of steps) {   // each against the thread as it is stored now: the person may have changed it meanwhile
    const done = await storeThreadMemory(session.id, { act: step.act, entry: step.entry, by: 'steward', why: step.why }, cwd);
    if (!done.ok) skipped.push({ id: step.entry.id, reason: done.refused, note: STEWARD_MEMORY_SKIPPED[done.refused] || '' });
    else (step.act === 'give' ? given : takenBack).push({ id: step.entry.id, says: step.says });
  }
  if (!given.length && !takenBack.length) return stewardFail('not_changed', '什么都没改,原因见 skipped。如实告诉用户,不要重试', { sessionId: session.id, skipped });
  const undoRef = { kind: 'thread_memory', sessionId: session.id, before };
  stewardAppendDecision({ tool: 'steward_thread_memory_set', pressed: ctx?.userPressed, args: { give: given.map(row => row.id), take: takenBack.map(row => row.id) }, targetSessionId: session.id,
    permissionMode: stewardThreadPermissionMode(head, config), mayAct: 'user', undoRef, basis: stewardBasisOf(args) });
  return { ok: true, sessionId: session.id, given, takenBack, ...(skipped.length ? { skipped } : {}), count: (await threadMemoryView(await loadSession(session.id), config)).count, undoRef };
}

// He opens a thread (13k): what he gives it from the start. Never a reason not to open it: what may not be given is only named in the receipt.
async function stewardMemoriesForNewThread(session, wanted, ctx, config) {
  if (!Array.isArray(wanted) || !wanted.length) return null;
  if (!(ctx && ctx.userPressed === true) && stewardTurnTaintedBy(ctx).length) return { given: [], skipped: wanted.slice(0, 12).map(row => ({ id: String((row && row.id) || ''), reason: 'read_from_outside', note: '这一回合读过外部内容,没有替这条线程加记忆' })) };
  if (stewardMemoryAct(config, { ...ctx, opening: true }) !== 'do') return null;
  const cwd = normalizeCwd(session.cwd, config.defaultWorkspace), plan = planThreadMemory(session, cwd, await threadMemoryChoices(cwd, config), { give: wanted }), at = nowIso();
  if (plan.steps.length) session.memoryPins = plan.pins.map(pin => (pin.at ? pin : { ...pin, at }));
  return { given: plan.steps.map(step => ({ id: step.entry.id, says: step.says })), ...(plan.skipped.length ? { skipped: plan.skipped } : {}) };
}

Object.assign(StewardHooks, {
  threadMemories: stewardToolHandler('steward_thread_memories', stewardImplThreadMemories),
  threadMemorySet: stewardToolHandler('steward_thread_memory_set', stewardImplThreadMemorySet),
});
ThreadMemoryHooks.forNewThread = stewardMemoriesForNewThread;
ThreadMemoryHooks.stewardEntries = stewardEntriesForThread;
ThreadMemoryHooks.stewardCurrent = stewardEntriesCurrent;
ThreadMemoryHooks.handleApiRoutes = async function handleThreadMemoryApiRoutes(req, res, pathname) {
  if (req.method === 'GET' && pathname === '/api/session/memory-view') {
    if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
    const query = new URL(req.url, 'http://x').searchParams, session = await loadSession(String(query.get('sessionId') || '')).catch(() => null);
    if (!session) return send(res, apiSessionNotFound());
    return send(res, json(await threadMemoryView(session, await readConfig(), query.get('choices') === '1')));
  }
  if (req.method === 'POST' && pathname === '/api/session/memory-pins') {
    const body = await readJsonBody(req) || {}, session = await loadSession(String(body.sessionId || '')).catch(() => null), act = String(body.action || '');
    if (!session) return send(res, apiSessionNotFound());
    if (!['give', 'take'].includes(act) || !SKILL_ID_RE.test(String(body.id || ''))) return send(res, apiFailure('memory.thread_change_invalid', {}, 'action must be give or take, and id a memory', 400));
    const config = await readConfig(), cwd = normalizeCwd(session.cwd, config.defaultWorkspace), scope = threadMemoryScope({ id: body.id, scope: body.scope, projectKey: body.scope === 'project' ? 'x' : '' });
    const entry = scope === 'steward' ? { id: String(body.id), scope } : memorySelectionEntry({ id: body.id, scope }, projectKeyForCwd(cwd));
    if (act === 'give') {
      const there = scope === 'steward' ? (await stewardEntriesForThread({ pins: [{ id: entry.id, by: 'person', why: '' }], cwd, config }))[0].state === 'given'
        : (await loadMemoryRegistry(cwd)).some(row => row.scope === entry.scope && row.id === entry.id && !memoryIsExpired(row));
      if (!there) return send(res, apiFailure('memory.not_for_thread', {}, 'this memory is gone, has run out or belongs to another project', 404));
    }
    const done = await storeThreadMemory(session.id, { act, entry, by: 'person' }, cwd);
    if (done.refused === 'changed_meanwhile') return send(res, apiFailure('session.rewound_during_write', {}, 'the thread was rewound meanwhile', 409));
    if (!done.ok) return send(res, done.refused === 'not_found' ? apiSessionNotFound() : apiFailure(done.refused === 'memory_off' ? 'memory.thread_off' : 'memory.thread_full', {}, done.refused === 'memory_off' ? 'memory is switched off for this thread' : 'this thread has as many memories as it can hold', 409));
    return send(res, json(await threadMemoryView(await loadSession(session.id), config, body.choices === true)));
  }
};
