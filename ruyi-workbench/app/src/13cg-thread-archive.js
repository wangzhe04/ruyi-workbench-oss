// 13cg-thread-archive.js - 4.0: what the person does with threads from the list on the left: put them away and back, and delete them.
//
// One rule for all of it: whether a thread may be touched is asked here and not in the page (what the page shows is older than the click), and asked again in
// the write chain of the thread, in the same step as the change itself. Several at once: only what is certainly at rest, and to delete it also certainly seen.
// What cannot be read, or is in doubt, stays and is named in the answer with the reason; from there the person can take that one thread in its own menu.
// What was really changed is listed apart from what was that way already, so that "take it back" returns exactly the person's own change. (To move a thread to
// another task follows the same rule: 02 moveThreadToMission.)
//
//   POST   /api/session/archive { sessionIds: [id], archived: true|false, alone? }          -> { ok, done: [id], same: [id], left: [{ sessionId, reason }] }
//   POST   /api/session/remove  { threads: [{ sessionId, turnSeq }] }                        -> { ok, done: [id], left: [{ sessionId, reason }] }
//   DELETE /api/sessions/:id    { resting: true, turnSeq? }   one alone (13d)                409 session.at_work, session.went_on, session.unread_now
//          turnSeq: the last round that the page knew of. Without resting it is deleted whatever it does: that is a press on the thread itself while it runs.
//          alone: the press was on this one thread. Then it is no matter that its records are damaged, or that its last answer was not looked at.
//   reason: live     it runs, stands in line or waits for the person            went_on  a round came since the page knew it
//           asks     a proposal for its finished crew can still be answered,    unseen   its last answer was not looked at yet
//                    or a crew stands still until a result is looked at         gone     there is no such thread
//           unread   it cannot be read at the moment                            busy, failed  not written, not deleted: a file is held by another program
//           damaged  what there is cannot be understood, or its head is missing
//   Anything but true or false, a list with something else in it than asked for, and more than 500 (to delete: 200) at once are refused as a whole (400):
//   half of a request would look like all of it.
//
// Put away: nothing is moved or deleted. The head notes the round at which it was put away (archivedTurnSeq), search finds it, and with its next round it
// stands in the list again (02 sessionIsArchived). It is no new activity, so its time stays. GET /api/missions?archived=apart|only (13d) tells the two apart.
const THREADS_ARCHIVED_AT_ONCE = 500, THREADS_REMOVED_AT_ONCE = 200;
// A proposal to plan a crew anew can be answered as long as the record of that crew holds it open, also when the crew has finished (13d decides by the same
// record). Everything else that is not settled waits for the person.
async function decisionStillOpen(id, one) {
  if (interventionShown(one)) return true;
  const live = activeAgentRuns.get(String(one.runId || ''));
  const run = live?.run || await readAgentRunSnapshot(id, String(one.runId || '')).catch(error => { if (error?.code === 'ENOENT') return null; throw error; });
  return run?.sessionId === id && (run.replanPatches || []).some(patch => patch && String(patch.id) === String(one.id) && patch.status === 'pending');
}
// What the journal of a thread says: does it wait ('live', 'asks', ''), or can that not be said (unread, damaged). over: what nobody can answer any more.
async function decisionsOf(id) {
  const over = new Set(); let waits = '';
  try {
    const { interventions, degraded } = await readInterventionsWithMeta(id, { strict: true });
    for (const one of interventions) {
      if (INTERVENTION_TERMINAL.has(one.status)) continue;
      if (!await decisionStillOpen(id, one)) over.add(String(one.id)); else if (interventionShown(one)) waits = 'live'; else waits ||= 'asks';
    }
    return { waits: waits || (degraded ? 'damaged' : ''), over };
  } catch (error) { return { waits: STORAGE_READ_TRANSIENT.has(String(error?.code)) || error?.code === 'intervention.state_unavailable' ? 'unread' : 'damaged', over }; }
}
// What these threads do. The index is read once for all of them, the journal of each when its turn comes; the function that comes back then does not wait for
// anything and looks at this very moment. -> a reason, or '' = it rests and nothing of it waits
async function threadsNow(ids, { alone = false } = {}) {
  const wanted = new Set(ids), index = await getPretenderProjectionIndex().catch(() => null);
  const slices = new Map((index?.sessions || []).filter(row => wanted.has(row.sessionId)).map(row => [row.sessionId, row]));
  return async id => {
    const { waits, over } = await decisionsOf(id), slice = slices.get(id);
    return () => {
      if (sessionHasTurn(id) || sessionHasCrew(id, crew => !crew.paused) || sessionAsksNow(id, interventionShown) || waits === 'live') return 'live';
      const card = slice ? overlayMissionCard(slice, nowIso()) : null;
      if (card && stewardCardIsLive(card)) return 'live';
      if (waits === 'asks' || sessionHasCrew(id, crewIsAtIt) || card?.lastRun?.review || sessionAsksNow(id, one => !over.has(String(one.id)))) return 'asks';
      if (waits === 'unread' || !index && !alone) return 'unread';
      return alone ? '' : waits;
    };
  };
}
const threadReason = trouble => ({ busy: 'unread', damaged: 'damaged', missing: 'damaged' })[trouble] || '';
ThreadHooks.archive = async function threadArchive(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const body = await readJsonBody(req), away = body.archived, asked = body.sessionIds;
  if (typeof away !== 'boolean' || !Array.isArray(asked) || !asked.length || asked.length > THREADS_ARCHIVED_AT_ONCE || asked.some(id => typeof id !== 'string')) {
    return send(res, apiFailure('request.action_unknown', { max: THREADS_ARCHIVED_AT_ONCE }, 'archived must be true or false, and sessionIds a list of 1 to ' + THREADS_ARCHIVED_AT_ONCE + ' ids', 400));
  }
  const ids = [...new Set(asked)], look = away ? await threadsNow(ids, { alone: body.alone === true }) : async () => () => '', done = [], same = [], left = [];
  for (const id of ids) {
    let reason = safeSessionId(id) === id && id !== STEWARD_SESSION_ID ? 'busy' : 'gone', round = null, meta = null;
    if (reason !== 'gone') {
      const now = await look(id), change = head => {
        reason = head.id !== id || head.kind === 'steward' || sessionSaveIsTombstoned(head) ? 'gone' : sessionIsArchived(head) === away ? 'same' : now();
        if (reason) return false;
        round = away ? Math.max(0, Number(head.turnSeq) || 0) : null;
        if (away) head.archivedTurnSeq = round; else delete head.archivedTurnSeq;
        meta = sessionMeta(head);
      };
      try { await changeSessionHead(id, change, () => notePlace(id, { archivedTurnSeq: round })); }
      catch (error) { meta = null; reason = error?.code === 'ENOENT' ? 'gone' : 'busy'; }
    }
    if (reason === 'same') same.push(id);
    else if (reason || !meta) left.push({ sessionId: id, reason });
    else { scheduleSessionIndexUpdate(id, meta); markPretenderIndexDirty(id, 'source'); RUYI_EVENTS.emit('thread.state', { sessionId: id }); done.push(id); }
  }
  return send(res, json({ ok: true, done, same, left }));
};
// To delete a thread stops whatever it does and cannot be taken back. So the one that the page took for a resting thread is looked at again in its write chain,
// and the tombstone stands in the same step: from there on no round can begin in it (10 refuses), and what began before is seen here. -> why not, or ''
function markIfResting(id, known, now, alone) {
  return lookAtSessionHead(id, ({ head, trouble }) => {
    const nothing = trouble === 'missing' && !fs.existsSync(sessionBodyPaths(id).messages), turn = Number(head?.turnSeq) || 0;
    const seen = head?.seenTurnSeq === undefined ? turn : Math.max(Number(head.seenTurnSeq) || 0, sessionSeenHighWater.get(id) || 0);   // without the word: from before there was one
    const reason = now() || (sessionAtWork(id) ? 'live' : '') || (alone && trouble !== 'busy' ? '' : nothing ? 'gone' : threadReason(trouble))
      || (Number.isSafeInteger(known) && turn > known ? 'went_on' : '') || (!alone && seen < turn ? 'unseen' : '');
    if (!reason) markSessionDeleted(id);
    return reason;
  });
}
ThreadHooks.removeMany = async function removeMany(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const asked = (await readJsonBody(req)).threads;
  if (!Array.isArray(asked) || !asked.length || asked.length > THREADS_REMOVED_AT_ONCE || asked.some(one => typeof one?.sessionId !== 'string' || !Number.isSafeInteger(one.turnSeq) || one.turnSeq < 0) || new Set(asked.map(one => one.sessionId)).size !== asked.length) {
    return send(res, apiFailure('request.action_unknown', { max: THREADS_REMOVED_AT_ONCE }, 'threads must be a list of 1 to ' + THREADS_REMOVED_AT_ONCE + ' different threads, each with the last round that the page knows of', 400));
  }
  const look = await threadsNow(asked.map(one => one.sessionId)), done = [], left = [];
  try {
    for (const { sessionId: id, turnSeq } of asked) {
      let reason = safeSessionId(id) === id && id !== STEWARD_SESSION_ID ? '' : 'gone';
      try { if (!(reason ||= await markIfResting(id, turnSeq, await look(id), false))) await deleteSession(id, { keepRow: true }); }
      catch (error) { reason = 'failed'; logEvent({ kind: 'session_delete_failed', sessionId: id, code: String(error?.code || '') }); }
      if (reason) left.push({ sessionId: id, reason }); else done.push(id);
    }
  } finally { await forgetSessionRows(done); }   // written once for all of them
  if (done.length) ActivityHooks.record('you', 'threads_deleted', { count: done.length });
  return send(res, json({ ok: true, done, left }));
};
ThreadHooks.look = threadsNow;   // "clear the history" and a list that a model has proposed (02) go by the same
ThreadHooks.removeResting = async function removeResting(id, known) {
  const reason = await markIfResting(id, known, await (await threadsNow([id], { alone: true }))(id), true);
  return reason ? { refused: { went_on: 'session.went_on', unread: 'session.unread_now' }[reason] || 'session.at_work' } : deleteSession(id);
};
