// 13cd-thread-seen.js - 3.5: "finished, and nobody has looked yet" is kept with the thread, so every window and both views say the same.
//
//   POST /api/session/seen { sessionId, turnSeq }   the round turnSeq of this thread stood in front of the person -> { ok, busy? }
//
// The page decides when that is (public/js/rail-rows.js). One small write for each round that is seen, none for a redraw: the field only goes up, and a
// thread without it counts as seen already (02 sessionStampSeenRound). While a turn holds the thread nothing is written (its own save would take the
// word back); the page asks again when the list changes. The write is no new activity: the thread keeps its time and its place in every list.
ThreadHooks.seen = async function threadSeen(req, res) {
  if (!tokenOk(req)) return send(res, apiFailure('auth.token_invalid', {}, 'missing or invalid workbench token', 403));
  const body = await readJsonBody(req), id = safeSessionId(body?.sessionId), round = Number(body?.turnSeq);
  if (!id) return send(res, apiSessionIdInvalid());
  if (!Number.isSafeInteger(round) || round < 0) return send(res, apiFailure('request.action_unknown', {}, 'turnSeq must be a whole number', 400));
  const head = await readSessionHeadResilient(id);
  if (!head || head.id !== id || head.kind === 'steward' || id === STEWARD_SESSION_ID || sessionSaveIsTombstoned(head)) return send(res, apiSessionNotFound());
  if (!(Number(head.seenTurnSeq) < Math.min(round, Number(head.turnSeq) || 0))) return send(res, json({ ok: true }));
  if (activeChildren.has(id) || turnSettlers.has(id)) return send(res, json({ ok: true, busy: true }));
  const wrote = await changeSessionHead(id, now => {
    const seen = Math.min(round, Number(now.turnSeq) || 0);
    if (sessionSaveIsTombstoned(now) || !(Number(now.seenTurnSeq) < seen)) return false;
    now.seenTurnSeq = seen;
  });
  if (wrote === null) return send(res, apiFailure('session.seen_failed', {}, 'Could not save', 503));
  if (wrote) { markPretenderIndexDirty(id, 'source'); RUYI_EVENTS.emit('thread.state', { sessionId: id }); }   // the line of this thread on other pages
  return send(res, json({ ok: true }));
};
