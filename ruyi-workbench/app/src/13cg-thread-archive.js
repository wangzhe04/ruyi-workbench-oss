// 13cg-thread-archive.js - 4.0: what the person does with threads from the list on the left: put them away and back, and delete them.
//
// One rule for all of it: whether a thread may be touched is asked here and not in the page (what the page shows is older than the click), and asked again in
// the write chain of the thread, in the same step as the change itself. A thread that runs, stands in line or waits for the person is left alone and named in
// the answer. What was really changed is listed apart from what was that way already, so that "take it back" returns exactly the person's own change. (To move a
// thread to another task follows the same rule: 02 moveThreadToMission.)
//
//   POST   /api/session/archive { sessionIds: [id], archived: true|false }   -> { ok, done: [id], same: [id], left: [{ sessionId, reason }] }
//          reason: live = it runs, stands in line or waits for the person, gone = there is no such thread, busy = not written. Anything but true or false, a list
//          with something else than words in it and more than 500 at once are refused as a whole (400): half of a request would look like all of it.
//   DELETE /api/sessions/:id { resting: true, turnSeq? }   (13d asks ThreadHooks.removeResting)   409 session.at_work, session.went_on, session.unread_now
//          turnSeq: the last round that the page knew of. Without resting it is deleted whatever it does: that is a press on the thread itself while it runs.
//
// Put away: nothing is moved or deleted. The head notes the round at which it was put away (archivedTurnSeq), search finds it, and with its next round it
// stands in the list again (02 sessionIsArchived). It is no new activity, so its time stays. GET /api/missions?archived=apart|only (13d) tells the two apart.
const THREADS_ARCHIVED_AT_ONCE = 500;
// What these threads do. The index is read once, before; the function that comes back does not wait for anything and looks at this very moment.
async function threadsNow(ids) {
  const wanted = new Set(ids), index = await getPretenderProjectionIndex().catch(() => null);   // no index: what follows still sees everything since the start
  const slices = new Map((index?.sessions || []).filter(row => wanted.has(row.sessionId)).map(row => [row.sessionId, row]));
  return id => {
    const slice = slices.get(id);
    if (sessionHasTurn(id) || sessionHasCrew(id, crew => !crew.paused) || sessionAsksNow(id, interventionShown) || (slice?.interventions || []).some(one => one?.status === 'pending' && interventionShown(one))) return 'live';
    const card = slice ? overlayMissionCard(slice, nowIso()) : null;
    return card && stewardCardIsLive(card) ? 'live' : '';
  };
}
ThreadHooks.archive = async function threadArchive(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const body = await readJsonBody(req), away = body.archived, asked = body.sessionIds;
  if (typeof away !== 'boolean' || !Array.isArray(asked) || !asked.length || asked.length > THREADS_ARCHIVED_AT_ONCE || asked.some(id => typeof id !== 'string')) {
    return send(res, apiFailure('request.action_unknown', { max: THREADS_ARCHIVED_AT_ONCE }, 'archived must be true or false, and sessionIds a list of 1 to ' + THREADS_ARCHIVED_AT_ONCE + ' ids', 400));
  }
  const ids = [...new Set(asked)], now = away ? await threadsNow(ids) : () => '', done = [], same = [], left = [];
  for (const id of ids) {
    let reason = safeSessionId(id) === id && id !== STEWARD_SESSION_ID ? 'busy' : 'gone', round = null, meta = null;
    if (reason !== 'gone') {
      const change = head => {
        reason = head.id !== id || head.kind === 'steward' || sessionSaveIsTombstoned(head) ? 'gone' : sessionIsArchived(head) === away ? 'same' : now(id);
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
// and the tombstone stands in the same step: from there on no round can begin in it (10 refuses), and what began before is seen here.
// 409 session.unread_now: its head could not be read just now, so nobody knows whether it went on. One that is damaged or gone is deleted as ever.
ThreadHooks.removeResting = async function removeResting(id, known) {
  const now = await threadsNow([id]), asked = (await readInterventions(id)).some(one => one.status === 'pending' && interventionShown(one));
  const atWork = () => asked || now(id) || sessionAtWork(id);
  const judge = head => {
    refused = atWork() ? 'session.at_work' : Number.isSafeInteger(known) && Number(head?.turnSeq) > known ? 'session.went_on' : '';
    if (!refused) markSessionDeleted(id);
    return false;
  };
  let refused = '';
  for (let attempt = 0; ; attempt += 1) {
    try { await changeSessionHead(id, judge, () => {}); break; }
    catch (error) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) { judge(null); break; }
      if (attempt >= SESSION_HEAD_READ_RETRIES) { refused = 'session.unread_now'; break; }
      await new Promise(resolve => setTimeout(resolve, 5 + attempt * 10));
    }
  }
  return refused ? { refused } : deleteSession(id);
};
