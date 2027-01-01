// 13cg-thread-archive.js - 4.0: a thread is put away from the list on the left, and back.
//
//   POST /api/session/archive { sessionIds: [...], archived: true|false }   -> { ok, done: [id], left: [{ sessionId, reason }] }
//
// reason: live = it runs, stands in line or asks for the person (it is not put away in silence), gone = there is no such thread, busy = not written.
// Nothing of the thread is moved or deleted: its head notes the round at which it was put away (archivedTurnSeq), search finds it, and with its next round it
// stands in the list again (02 sessionIsArchived). It is no new activity, so its time stays. GET /api/missions?archived=apart|only (13d) tells the two apart.
const THREADS_ARCHIVED_AT_ONCE = 500;
ThreadHooks.archive = async function threadArchive(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const body = await readJsonBody(req), away = body?.archived !== false;
  const ids = [...new Set((Array.isArray(body?.sessionIds) ? body.sessionIds : []).map(id => safeSessionId(id)).filter(Boolean))].slice(0, THREADS_ARCHIVED_AT_ONCE);
  if (!ids.length) return send(res, apiFailure('request.action_unknown', {}, 'sessionIds must name at least one thread', 400));
  const slices = new Map((away ? (await getPretenderProjectionIndex()).sessions : []).map(row => [String(row.sessionId || ''), row])), at = nowIso(), done = [], left = [];
  const isLive = id => {
    if (activeChildren.has(id) || turnSettlers.has(id) || sessionExecutionSnapshot(id)) return true;
    const card = slices.has(id) ? overlayMissionCard(slices.get(id), at) : null;
    return Boolean(card) && ['needs_you', 'running'].includes(stewardThreadStateFromCard(card).state);
  };
  for (const id of ids) {
    const head = await readSessionHeadResilient(id);
    if (!head || head.id !== id || head.kind === 'steward' || id === STEWARD_SESSION_ID || sessionSaveIsTombstoned(head)) { left.push({ sessionId: id, reason: 'gone' }); continue; }
    if (sessionIsArchived(head) === away) { done.push(id); continue; }
    if (away && isLive(id)) { left.push({ sessionId: id, reason: 'live' }); continue; }
    const before = sessionArchiveMarks.get(id);
    let meta = null;
    const wrote = await changeSessionHead(id, now => {
      if (sessionSaveIsTombstoned(now) || away && activeChildren.has(id)) return false;
      sessionArchiveMarks.set(id, away ? Math.max(0, Number(now.turnSeq) || 0) : null);
      sessionStampArchive(now); meta = sessionMeta(now);
    });
    if (!wrote) { if (before === undefined) sessionArchiveMarks.delete(id); else sessionArchiveMarks.set(id, before); left.push({ sessionId: id, reason: 'busy' }); continue; }
    scheduleSessionIndexUpdate(id, meta); markPretenderIndexDirty(id, 'source');
    RUYI_EVENTS.emit('thread.state', { sessionId: id });
    done.push(id);
  }
  return send(res, json({ ok: true, done, left }));
};
