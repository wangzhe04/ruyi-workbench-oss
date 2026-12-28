// ============================================================================
// "While you were away" (plan 170-9): what happened between the last time the person was here and now. Put together by the program from what is
// written down anyway - the inbox, the list of what the steward did, the runs of scheduled tasks, the usage ledger, visit-v1.json - and by no model.
// Read only. The answer is numbers, times and names; the page (public/js/steward-away.js) makes the sentences in the language of the person.
// A part that cannot be read this moment is named in `unread` and is not told as "nothing happened".
// Called by 13q stewardVisit and 13h stewardRunnerState through StewardHooks.
// ============================================================================
const STEWARD_AWAY_THREADS = 60, STEWARD_AWAY_TASKS = 60, STEWARD_AWAY_STILL = 30, STEWARD_AWAY_SAID = 160;

// What the steward itself has spent, in one reading of the ledger: today, and in a period. Every currency by itself. Requests of a model without a
// price, or of a plan that is paid for as a whole, have no true amount: they stand in `tokens`, never as "0".
async function stewardSpent(period = null) {
  const today = usageRangeLowerMs('today', Date.now()), empty = () => ({ money: {}, tokens: 0 }), spent = { today: empty(), ...(period ? { away: empty() } : {}) };
  const add = (part, row) => {
    const cost = Number(row.cost);
    if (row.currency && row.costTrusted !== false && Number.isFinite(cost)) part.money[row.currency] = (part.money[row.currency] || 0) + cost;
    else part.tokens += (Number(row.inTok) || 0) + (Number(row.outTok) || 0);
  };
  await forEachUsageRow(period ? Math.min(today, period.from) : today, row => {
    if (!stewardOwnUsage(row)) return;
    if (row.tsMs >= today) add(spent.today, row);
    if (period && row.tsMs > period.from && row.tsMs <= period.to) add(spent.away, row);
  }, { strict: true });                                      // a ledger that cannot be read is thrown, not told as 0
  for (const part of Object.values(spent)) for (const key of Object.keys(part.money)) part.money[key] = Math.round(part.money[key] * 1e6) / 1e6;
  return spent;
}

// The rows of the inbox, thread by thread. A round is a turn of the thread that ended: counted by the numbers of the turns, because two short ones can
// arrive as one row. Rows of a crew or a budget name the thread, but they are no round.
function stewardAwayThreads(rows) {
  const threads = new Map();
  for (const row of rows) {
    if (!row.sessionId || !['done', 'failed', 'stalled', 'budget'].includes(row.kind)) continue;
    const entry = threads.get(row.sessionId) || { turns: new Set(), failed: new Set() };
    threads.set(row.sessionId, entry);
    if (!row.payload || row.payload.source !== 'session_turn') continue;
    const turns = [row.seq, ...(Array.isArray(row.payload.mergedSeqs) ? row.payload.mergedSeqs : [])].map(Number).filter(seq => seq > 0);
    for (const seq of turns) { entry.turns.add(seq); if (row.kind === 'failed') entry.failed.add(seq); }
  }
  for (const [sessionId, { turns, failed }] of threads) {
    const seqs = [...turns];
    threads.set(sessionId, { rounds: seqs.length ? seqs.reduce((a, b) => Math.max(a, b)) - seqs.reduce((a, b) => Math.min(a, b)) + 1 : 0, failed: failed.size });
  }
  return threads;
}

// From when to when it stood still: what 13i1 noted, and the limits on cost that 13j wrote into the list of actions. to = '' - it still does.
function stewardAwayStill(noted, decisions, from, to) {
  const spans = noted.map(row => ({ why: row.why, from: row.from, to: row.to, more: row.more || '' }));
  for (const [tool, why] of [['steward_cost', 'cost'], ['threads_cost', 'threadsCost']]) {
    let open = null;
    for (const row of [...decisions].sort((a, b) => (a.at < b.at ? -1 : 1))) {
      if (row.tool === tool + '_stopped') { if (open) open.to = row.at; open = { why, from: row.at, to: '', more: String(row.args.limit ?? ''), spent: String(row.args.spent ?? '') }; spans.push(open); }
      else if (row.tool === tool + '_over' && open) { open.to = row.at; open = null; }
    }
    // A limit counts for one day. Ruyi closed while it stood: no second line was written, and it ended at midnight at the latest.
    if (open) { const day = new Date(open.from); day.setHours(24, 0, 0, 0); if (day.getTime() <= Date.now()) open.to = day.toISOString(); }
  }
  return spans.filter(row => Date.parse(row.from) < to && (!row.to || Date.parse(row.to) > from)).sort((a, b) => (a.from < b.from ? -1 : 1)).slice(-STEWARD_AWAY_STILL);
}

// What the steward did, by kind of action, with the threads it did it to. What the person pressed, typed to a thread or set is theirs, and a limit that
// was reached is told above. 'user' on a scheduled task only says whose task it is. Lines of 3.3 do not say who it was: they are left out, and that is told.
function stewardAwayDid(decisions, from, to) {
  const did = new Map();
  let unsigned = '', nods = 0;
  for (const row of decisions) {
    const at = Date.parse(row.at);
    if (!(at > from && at <= to) || /_cost_(?:stopped|over)$/.test(row.tool) || row.pressed || (row.mayAct === 'user' && !row.tool.startsWith('steward_schedule_'))) continue;
    if (row.pressed === undefined) { if (row.at > unsigned) unsigned = row.at; continue; }
    // A typed instruction is the user's decision too. An unsigned allowance cannot support an exact total.
    if (row.tool === 'steward_decide' && row.args?.type === 'permission' && row.args.action === 'allow') {
      if (typeof row.basis?.byHand !== 'boolean') nods = null;
      else if (!row.basis.byHand && nods !== null) nods++;
    }
    const entry = did.get(row.tool) || { tool: row.tool, count: 0, threads: new Map() };
    did.set(row.tool, entry);
    entry.count += 1;
    if (row.targetSessionId) entry.threads.set(row.targetSessionId, (entry.threads.get(row.targetSessionId) || 0) + 1);
  }
  return { did: [...did.values()].sort((a, b) => b.count - a.count), unsigned, nods };
}

async function stewardAwayReport(away, config) {
  const from = Date.parse(away.from), to = Date.parse(away.to), report = { from: away.from, to: away.to, unread: [] };
  const part = async (name, work, empty) => {
    try { return await work(); }
    catch (error) { report.unread.push(name); logEvent({ kind: 'steward_away_unread', part: name, code: String((error && error.code) || (error && error.message) || '').slice(0, 100) }); return empty; }
  };
  // Rows go by their number: something that ended before the person left can have been written down after it, and a round that the end of the program cut
  // off sometimes only after they were back - that one goes by its time. Without the numbers, by the time.
  const inPeriod = row => { const at = Date.parse(row.at), before = at <= to; return away.seq >= 0 && away.upTo >= 0 ? row.inboxSeq > away.seq && (row.inboxSeq <= away.upTo || before) : at > from && before; };
  const [rows, decisions, spent, schedule] = await Promise.all([
    part('threads', async () => (await stewardReadInboxRows()).filter(inPeriod), []),
    part('did', () => stewardDecisionsRead({ all: true }), { rows: [], cut: false }),
    part('spent', () => stewardSpent({ from, to }), null),
    part('tasks', async () => (typeof SchedulerHooks.notRun === 'function' ? SchedulerHooks.notRun(from, to) : { tasks: [], upcoming: 0 }), { tasks: [], upcoming: 0 }),
  ]);
  const threads = stewardAwayThreads(rows), { did, unsigned, nods } = stewardAwayDid(decisions.rows, from, to);
  const known = await part('threads', async () => new Map((await stewardThreadDigestRows(config, new Set(threads.keys()))).map(row => [row.sessionId, row])), new Map());
  const titles = new Map(), titleOf = async sessionId => {
    if (!titles.has(sessionId)) titles.set(sessionId, known.get(sessionId)?.displayTitle || await stewardDisplayTitleOf(sessionId));
    return titles.get(sessionId);
  };
  // In the order of the overview: what waits, what runs, then the latest. One that has been at the same round all night has no row in the inbox and
  // belongs here all the same. A thread that is gone (deleted) or a finished quick question has no line; the question stands under what the steward did.
  // One of the person's own that stopped meanwhile is named too, although the steward does not look after it.
  const changed = row => Date.parse(row.updatedAt) > from && Date.parse(row.updatedAt) <= to;
  const under = row => (row.watched && ['needs_you', 'running', 'dispatching'].includes(row.state) && Date.parse(row.createdAt) <= to) || (row.state === 'stopped' && changed(row));
  // A thread that he said to leave alone (170-6) is not carried on after a start (13p stewardRecoveryEvent). When the end of the program cut its round off,
  // nothing but this line tells him so in the morning: it is not finished. Without a hold the steward goes on with it, or says why it does not.
  const reportState = async row => {
    const facts = row.state === 'done' && await StewardHooks.holdOf?.(row.sessionId).catch(() => null) && await stewardUnfinishedFacts(row.sessionId);
    return facts?.dangling ? { state: 'stopped', heldCut: true, turnSeq: facts.turnSeq } : { state: row.digest.awaitingReview ? 'review' : row.state };
  };
  const lines = [...known.values()].filter(row => threads.has(row.sessionId) || under(row)).map(row => ({ row, counts: threads.get(row.sessionId) || { rounds: 0, failed: 0 } }));
  report.threads = await Promise.all(lines.slice(0, STEWARD_AWAY_THREADS).map(async ({ row, counts }) => ({
    sessionId: row.sessionId, title: await titleOf(row.sessionId), ...await reportState(row), updatedAt: row.updatedAt, ...counts,
    said: String(await PrivacyGateway.displayText(row.sessionId, stewardSanitizeText(row.digest.lastSay), { json: true }).catch(() => '')).trim().slice(0, STEWARD_AWAY_SAID),
  })));
  report.threadsMore = Math.max(0, lines.length - STEWARD_AWAY_THREADS);
  report.did = await Promise.all(did.map(async entry => ({ tool: entry.tool, count: entry.count,
    threads: (await Promise.all([...entry.threads].sort((a, b) => b[1] - a[1]).slice(0, 5).map(async ([sessionId, count]) => ({ title: await titleOf(sessionId), count })))).filter(row => row.title) })));
  const oldest = decisions.rows.at(-1);
  if (decisions.cut && oldest && Date.parse(oldest.at) > from) report.didSince = oldest.at;   // the list is long: only its end was read
  if (unsigned) report.didUnsigned = unsigned;
  if (!unsigned && !decisions.incomplete && !report.unread.includes('did') && (!decisions.cut || Date.parse(oldest?.at) <= from) && nods !== null) report.nods = nods;
  report.still = stewardAwayStill(stewardSeen.still, decisions.rows, from, to);
  report.tasks = schedule.tasks.slice(0, STEWARD_AWAY_TASKS);
  report.upcoming = schedule.upcoming;
  report.spent = spent;
  return report;
}

Object.assign(StewardHooks, { awayReport: stewardAwayReport, spent: stewardSpent });
