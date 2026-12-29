// A running turn, event by event, for everybody who looks at the thread (155 §3.2, last line; 3.3).
//
//   GET /api/chat/follow?sessionId=   the lines of POST /api/chat/say (NDJSON): first what the turn has said and done so far,
//                                     then the rest as it comes, with a line `follow_live`
//                                     in between. It ends with the turn. 204: no turn runs.
//
// The page that starts a turn reads it from its own request. Turns of the steward, of a schedule, of another page, or of this
// page before a reload had only snapshots: cut, some letters behind, without results. Both now come from the same events: every
// engine and every starter passes `emit` in runSessionTurn (10), which tells `ThreadHooks.turnEvent`.
//
//   · The log is in memory only, one for each running thread, and is gone when the turn ends. Its limit is the one of the
//     page (ACTIVE_TURN_EVENT_CAP); the oldest go first, and the first line says how many are missing.
//   · One run can have many rounds (a task that goes on until it is done, 06e). A round that has its result stands in the
//     thread already, so the log begins anew with the next one. Between two rounds there is nothing to read.
//   · It holds the events before protection. Every reader has a display stream of its own, as the page that started the turn
//     (streamChat, 10): what a reader may see is decided when it is sent, not when it was said.
//   · Reading never touches the turn. A reader that leaves, or is too slow, is only taken off the list.
//   · The first line also names the sentences that were added to the turn and that the engine has not read yet (`waiting`). They
//     are in no event and not in the thread: without this nobody who comes later could see them or take them back.
//   · The first event of a turn carries the whole conversation. It is not kept: a reader has read the thread already.
const FOLLOW_LOG_CHARS = 2_000_000, FOLLOW_READERS_MAX = 8, FOLLOW_BEHIND_MAX = 8 * 1024 * 1024, FOLLOW_PIECE_CHARS = 4000;
const turnLogs = new Map();   // thread -> { runId, turnSeq, rows: [{ at, json } | { at, type, subagentId, traceId, text }], chars, dropped, rested, readers }

function openTurnLog(sessionId, owner) {
  const before = turnLogs.get(sessionId);
  if (before) closeTurnLog(sessionId, before);
  const log = { runId: owner.driverRunId, turnSeq: owner.turnSeqAtStart + 1, at: nowIso(), rows: [], chars: 0, dropped: 0, rested: false, readers: new Set() };
  turnLogs.set(sessionId, log);
  return log;
}
function closeTurnLog(sessionId, log) {
  if (turnLogs.get(sessionId) === log) turnLogs.delete(sessionId);
  for (const reader of [...log.readers]) reader.end();
}
// The log of the turn that owns the thread now. `runId`: only if it is this one; a turn that was overtaken has nothing to add.
function currentTurnLog(sessionId, runId = '') {
  const owner = turnSettlers.get(sessionId), log = turnLogs.get(sessionId);
  // Not every owner is a turn: another program can hold the thread for one step (13ac), and says nothing about its end.
  if (!owner?.driverRunId || !Number.isInteger(owner.turnSeqAtStart) || runId && owner.driverRunId !== runId) return null;
  return log && log.runId === owner.driverRunId ? log : openTurnLog(sessionId, owner);
}

const followedPiece = event => (event.type === 'assistant_delta' || event.type === 'thinking_delta') && typeof event.text === 'string'
  && Object.keys(event).every(key => ['type', 'text', 'subagentId', 'traceId'].includes(key));
function noteTurnEvent(session, runId, event) {
  const sessionId = session.id;
  if (!event || event.type === 'session' || event.type === 'raw_line' || sessionId === STEWARD_SESSION_ID) return;
  const log = currentTurnLog(sessionId, runId);
  if (!log) return;
  if (log.rested) Object.assign(log, { rested: false, rows: [], chars: 0, dropped: 0, at: nowIso(), turnSeq: (Number(session.turnSeq) || 0) + 1 });
  const last = log.rows[log.rows.length - 1], piece = followedPiece(event);
  if (piece && last && last.type === event.type && last.subagentId === event.subagentId && last.traceId === event.traceId && last.text.length < FOLLOW_PIECE_CHARS) { last.text += event.text; log.chars += event.text.length; }
  else {
    const row = piece ? { ...event, at: nowIso() } : { at: nowIso(), json: JSON.stringify(event) };
    log.rows.push(row); log.chars += (row.json || row.text).length;
  }
  let gone = 0;
  while (log.chars > FOLLOW_LOG_CHARS && gone < log.rows.length - 1) { const row = log.rows[gone++]; log.chars -= (row.json || row.text).length; }
  if (gone) { log.rows.splice(0, gone); log.dropped += gone; }
  if (event.type === 'result' && !event.subagentId) log.rested = true;
  for (const reader of log.readers) reader.tell(event);
}
ThreadHooks.turnEvent = (session, runId, event) => { try { noteTurnEvent(session, runId, event); } catch { /* a reader or an event that cannot be written never disturbs the turn */ } };
// thread.state comes after the turn has let go of the thread (10): the log is complete then.
RUYI_EVENTS.subscribe((name, payload) => {
  const sessionId = name === 'thread.state' && payload ? String(payload.sessionId || '') : '', log = turnLogs.get(sessionId);
  if (log && turnSettlers.get(sessionId)?.driverRunId !== log.runId) closeTurnLog(sessionId, log);
});

ThreadHooks.follow = async function followThread(req, res) {
  const sessionId = String(new URL(req.url, 'http://127.0.0.1').searchParams.get('sessionId') || '');
  if (!safeSessionId(sessionId)) return send(res, apiSessionIdInvalid());
  if (sessionId === STEWARD_SESSION_ID) return send(res, apiFailure('steward.forbidden', {}, 'the steward has its own entry', 403));
  const log = currentTurnLog(sessionId);
  if (!log || log.rested) return send(res, { status: 204, headers: { 'cache-control': 'no-store' }, body: '' });
  if (log.readers.size >= FOLLOW_READERS_MAX) return send(res, apiFailure('events.too_many_clients', { max: FOLLOW_READERS_MAX }, 'too many readers of this turn', 503));
  try { req.socket.setNoDelay(true); } catch { /* not a socket of its own */ }
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  res.on('error', () => {});

  // Small pieces are joined for 50 ms, everything else goes at once and after them (as streamChat, 10).
  let pieces = [], timer = null;
  const line = event => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify({ ...event, ts: event.ts || nowIso() }) + '\n'); };
  const flush = () => { clearTimeout(timer); timer = null; const waiting = pieces; pieces = []; for (const event of waiting) line(event); };
  const write = event => {
    if (event.type !== 'assistant_delta' && event.type !== 'thinking_delta') { flush(); line(event); return; }
    const last = pieces[pieces.length - 1];
    if (last && last.type === event.type && last.subagentId === event.subagentId) last.text += event.text || ''; else pieces.push({ ...event });
    if (!timer) timer = setTimeout(flush, 50);
  };
  const display = PrivacyGateway.createDisplayStream(sessionId, write);
  // What cannot be prepared for this reader ends this reading. The page falls back to what it did before.
  const lost = () => { if (log.readers.has(reader)) leave(); res.destroy(); };
  const reader = {
    tell(event) {
      if (res.writableLength > FOLLOW_BEHIND_MAX) { leave(); res.destroy(); return; }
      display.write(event).catch(lost);
    },
    async end() {
      log.readers.delete(reader);
      try { await display.flush(); flush(); } catch { /* it ends in any case */ }
      display.close(); res.end();
    },
  };
  const leave = () => { if (log.readers.delete(reader)) { clearTimeout(timer); display.close(); } };
  res.on('close', leave);

  const waiting = (activeChildren.get(sessionId)?.steerQueue || []).map(item => ({ steerId: item?.steerId, text: String(typeof item === 'string' ? item : item?.text || ''), queueId: item?.queueId, work: item?.meta?.workRef, files: (item?.attachments || []).map(file => ({ id: file?.id, name: file?.name })) }));
  write({ type: 'follow', sessionId, turnSeq: log.turnSeq, execution: sessionExecutionSnapshot(sessionId), startedAt: log.at, dropped: log.dropped, waiting });
  // What was said until now, then the rest: nothing is awaited in between, so nothing is missed and nothing comes twice.
  for (const row of log.rows) {
    const { at, json, ...piece } = row;
    display.write({ ...(json ? JSON.parse(json) : piece), ts: at }).catch(lost);   // the time at which it happened, not of this reading
  }
  display.write({ type: 'follow_live' }).catch(lost);   // from here on it is live: a page draws what it has got so far in one go
  log.readers.add(reader);
  return undefined;
};
