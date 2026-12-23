// The one entry for the words of a person to a thread (155, 3.2), typed in the workbench or in the steward's column.
//
//   POST /api/chat/say  { sessionId, message, attachments?, mode?, whenIdle, ... }   (the rest: as /api/chat/stream)
//
// Where the words go is decided here by the state the thread is in at this moment. The page may be some seconds behind, so it
// never chooses:
//   the thread waits for an answer    the words are the answer
//   it waits for a yes to an action   refused: a yes is given on its card, a sentence is no yes
//   it waits until it may start       refused, with what it waits for
//   it works                          the words go into the running turn (mode: queue | interrupt)
//   it is idle                        a new turn, and whenIdle says how:
//       stream   this response is the stream of the turn (the workbench)
//       run      the turn runs by itself, the answer says that it began (the column, which reads the thread)
//       tell     nothing is started, the answer only says that the thread is idle
//
// A running turn is never replaced. What is refused has reached nobody, so the page keeps the words in the box.
// The rule itself is stewardRelayChannelFor (13q), the one the steward's own tool goes by. What differs for a person: the
// answer to a question needs no permission of the steward, files may go into a running turn, and nothing carries the mark of
// the steward. /api/chat/stream and /api/steer are the halves this entry is made of; the pages do not call them to send.
ThreadHooks.say = async function sayToThread(req, res, preset) {
  const body = { ...await readJsonBody(req), ...preset };
  const sid = typeof body.sessionId === 'string' && safeSessionId(body.sessionId);
  if (!sid) return send(res, apiSessionIdInvalid());
  if (!['stream', 'run', 'tell'].includes(body.whenIdle)) return send(res, apiFailure('request.field_required', { field: 'whenIdle' }, 'whenIdle must be stream, run or tell', 400));
  const message = typeof body.message === 'string' ? body.message : '', attachments = Array.isArray(body.attachments) ? body.attachments : [];
  if (!message.trim() && !attachments.length) return send(res, apiFailure('request.field_required', { field: 'message' }, 'message or attachments is required', 400));
  const head = await stewardReadSessionHead(sid);
  if (stewardRawKind(head) === 'steward') return send(res, apiFailure('steward.forbidden', {}, 'the steward has its own entry', 403));
  // A thread whose file is gone is made anew by the stream (a damaged one was put aside, the person talks on). Nobody waits
  // for that in the other two forms.
  if (!head && body.whenIdle !== 'stream') return send(res, apiSessionNotFound());

  // Marked before anything is awaited: a second sentence in the same moment waits and then goes into this turn (13q).
  async function stream() {
    stewardLaunchingTurns.add(sid);
    try { keepJsonBody(req, body); await streamChat(req, res); return { streamed: true }; }
    finally { stewardLaunchingTurns.delete(sid); }
  }
  async function run() {
    const launched = stewardLaunchTurn({ sessionId: sid, message, attachments, expectedCwd: String(head.cwd || ''), source: 'http', byUser: true }, 'thread_say');
    if (await launched.registration) return {};
    const failed = await launched;
    return stewardFail('thread.not_started', failed && failed.ran !== true && failed.error ? stewardSanitizeText(redact(String(failed.error))).slice(0, 200) : 'the turn did not begin');
  }
  const deliver = () => StewardHooks.relayDeliver({ sessionId: sid, message, attachments, mode: body.mode, person: true, source: 'thread_say',
    launch: { stream, run, tell: () => ({ started: false }) }[body.whenIdle] });

  // Between the decision and the act the turn can end, or another one can begin. Then nothing was delivered: decide again.
  for (let left = 3; ; left -= 1) {
    try {
      const said = await deliver();
      if (said.ok === false && said.error === 'steer.no_live_turn' && left > 1) continue;
      if (res.headersSent) return undefined;
      if (said.ok !== false) return send(res, json(said));
      const { error, message: why, status, params, wait } = said;
      return send(res, apiFailure(SAY_REFUSED[error] || error, { ...params, ...(wait ? { wait } : {}), ...(said.channel ? { channel: said.channel } : {}) }, why, status || 409));
    } catch (error) {
      if (res.headersSent || error?.code !== 'SESSION_TURN_BUSY_ELSEWHERE' || left <= 1) throw error;
    }
  }
};
// The refusals of the steward's tool speak to a model. A person gets the same facts under codes that have a sentence each.
const SAY_REFUSED = Object.freeze({ propose_required: 'thread.waits_permission', 'steward.queued': 'thread.queued', attachment_channel_unsupported: 'thread.answer_text_only' });
