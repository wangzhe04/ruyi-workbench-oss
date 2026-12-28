// The one entry for the words of a person to a thread (155, 3.2), typed in the workbench or in the steward's column.
//
//   POST /api/chat/say  { sessionId, message, attachments?, mode?, asked?, whenIdle, ... }   (the rest: as /api/chat/stream)
//
// Where the words go is decided here by the state the thread is in at this moment. The page may be some seconds behind, so it
// never chooses:
//   the thread waits for an answer    the words are the answer, if `asked` names the question: the page showed it to the
//                                     person before the sentence was begun. Without that they are refused once, with the
//                                     number of the question: nobody agrees to something they have not read
//                                     A question of a connected service is answered in its window only: typed words are refused
//   it waits for a yes to an action   refused: a yes is given on its card, a sentence is no yes
//   it waits until it may start       refused, with what it waits for
//   it works                          the words go into the running turn (mode: queue | interrupt). A turn that waits for
//                                     a yes to its plan works in this sense: it reads them once the plan is decided
//   it is idle                        a new turn, and whenIdle says how:
//       stream   this response is the stream of the turn (the workbench)
//       run      the turn runs by itself, the answer says that it began (the column, which reads the thread)
//       tell     nothing is started, the answer only says that the thread is idle
//
// A running turn is never replaced. What is refused has reached nobody, so the page keeps the words in the box.
// The rule itself is stewardRelayChannelFor (13q), the one the steward's own tool goes by. What differs for a person: the
// answer to a question needs no permission of the steward, files may go into a running turn, and nothing carries the mark of
// the steward. /api/chat/stream and /api/steer are the halves this entry is made of; the pages do not call them to send.
function threadWork(w) {
  return w === null ? null : w && typeof w.ref === 'string' && /^rlink:[a-f0-9]{32}:\d{1,3}$/.test(w.ref) &&
    [w.number, w.version].every(n => Number.isSafeInteger(n) && n > 0) && typeof w.name === 'string' && w.name.length <= 128
    ? { number: w.number, name: w.name.replace(/[<>\u0000-\u001f\u2028\u2029]/g, ' '), version: w.version, ref: w.ref } : undefined;
}
ThreadHooks.say = async function sayToThread(req, res, preset) {
  const body = { ...await readJsonBody(req), ...preset };
  const sid = typeof body.sessionId === 'string' && safeSessionId(body.sessionId);
  if (!sid) return send(res, apiSessionIdInvalid());
  if (!['stream', 'run', 'tell'].includes(body.whenIdle)) return send(res, apiFailure('request.field_required', { field: 'whenIdle' }, 'whenIdle must be stream, run or tell', 400));
  const message = typeof body.message === 'string' ? body.message : '', attachments = Array.isArray(body.attachments) ? body.attachments : [];
  // Only the new utterance carries this label. A name is quoted data, including when it came from a file.
  const workRef = threadWork(body.workRef);
  if (!message.trim() && !attachments.length) return send(res, apiFailure('request.field_required', { field: 'message' }, 'message or attachments is required', 400));
  const head = await stewardReadSessionHead(sid);
  if (!head && body.whenIdle !== 'stream') await refuseHeldSession(sid);   // held by another program is not "gone"
  if (stewardRawKind(head) === 'steward') return send(res, apiFailure('steward.forbidden', {}, 'the steward has its own entry', 403));
  // A thread whose file is gone is made anew by the stream (a damaged one was put aside, the person talks on), unless it
  // was deleted (10). Nobody waits for that in the other two forms.
  if (!head && body.whenIdle !== 'stream') return send(res, apiSessionNotFound());

  // Marked before anything is awaited: a second sentence in the same moment waits and then goes into this turn (13q).
  async function stream() {
    stewardLaunchingTurns.add(sid);
    try { keepJsonBody(req, { ...body, workRef, stillThere: () => !gone() }); await streamChat(req, res); return { streamed: true }; }
    finally { stewardLaunchingTurns.delete(sid); }
  }
  async function run() {
    const launched = stewardLaunchTurn({ sessionId: sid, message, attachments, messageMeta: workRef === undefined ? undefined : { workRef }, expectedCwd: String(head.cwd || ''), source: 'http', byUser: true }, 'thread_say');
    if (await launched.registration) return {};
    const failed = await launched;
    return stewardFail('thread.not_started', failed && failed.ran !== true && failed.error ? stewardSanitizeText(redact(String(failed.error))).slice(0, 200) : '');   // no reason of its own: the page has a sentence for the code
  }
  // The page can go while this waits (closed, reloaded, stopped). It still has the words, so nothing is delivered any more.
  const gone = () => res.destroyed === true || res.socket?.destroyed === true;
  const deliver = () => StewardHooks.relayDeliver({ sessionId: sid, message, attachments, workRef, mode: body.mode, asked: body.asked, gone, person: true, source: 'thread_say',
    launch: { stream, run, tell: () => ({ started: false }) }[body.whenIdle] });

  // Between the decision and the act the turn can end, ask something, or another one can begin. Then nothing was delivered:
  // decide again, for a few seconds at most.
  const until = Date.now() + 5000, another = async () => { if (gone() || Date.now() >= until) return false; await new Promise(go => setTimeout(go, 100)); return true; };
  for (;;) {
    try {
      const said = await deliver();
      if (said.ok === false && DECIDE_AGAIN.has(said.error) && await another()) continue;
      if (res.headersSent) return undefined;
      if (said.ok !== false) return send(res, json(said));
      const { message: why, status, params, wait } = said;
      return send(res, apiFailure(sayRefusedAs(said), { ...params, ...(wait ? { wait } : {}), ...(said.channel ? { channel: said.channel } : {}), ...(said.maxChars ? { maxChars: said.maxChars } : {}), ...(said.questionId ? { question: said.questionId } : {}) }, why, status || 409));
    } catch (error) {
      if (error?.code === 'thread.page_gone') return undefined;   // nobody is there to be told
      if (res.headersSent || error?.code !== 'SESSION_TURN_BUSY_ELSEWHERE' || !await another()) throw error;
    }
  }
};

// Accepted words end up in the thread, whatever becomes of their turn. Until an engine takes them they are only in the memory of
// this process (10, `userWords` of the turn that is registered). If the turn ends before that, stopped while it waited for a
// place or failed because its address cannot be used, they are stored here, with "stopped" or with the reason, as if it had
// been stopped a moment later: the person can read them, take them back or send them again. The model reads them with the next
// turn. Whoever still holds the words and is told at once that nothing began keeps them (`callerHolds`, 13k).
// Whether they are there already is asked of the disk: an engine counts the turn and adds the sentence in memory some steps
// before it saves them (09, 05), and a stop in between leaves nothing behind. For the same reason the copy in the hands of the
// turn is not saved. While it waited the thread went on, too, and under protection that copy holds clear text.
// Stored by the engine, and then stopped or failed before the model was asked (its program could not be reached): only the end is
// missing. That goes for a turn that nobody typed as well, of the steward or of the scheduler.
ThreadHooks.keepWords = async function keepWords(session, owner, { body, error }) {
  if (!owner.userWords.length && (session.kind === 'steward' || (Number(session.turnSeq) || 0) === owner.turnSeqAtStart)) return;
  if (!SessionExecutionHooks.owns(session.id, owner) || body.callerHolds?.()) return;
  const turnSeq = owner.turnSeqAtStart + 1, open = rows => { const row = rows.at(-1); return row?.role === 'user' && row.turnSeq === turnSeq && !row.steered; };
  const head = await readSessionHeadResilient(session.id), stored = Boolean(head) && Number(head.turnSeq || 0) !== owner.turnSeqAtStart;
  if (stored && !open(session.messages)) return;
  const thread = await loadSession(session.id);
  if (!thread) throw Object.assign(new Error('the thread cannot be read'), { code: 'session.unreadable' });
  const messages = thread.messages;
  if (stored && !(Number(thread.turnSeq) === turnSeq && open(messages))) return;
  const words = owner.userWords.filter(said => !messages.some(m => m.role === 'user' && m.content === said.content && String(m.createdAt || '') >= said.createdAt));
  if (!words.length && !stored) return;
  // The reason in words, if there is one in words. A bare code says nothing to a person; the page has its own sentence for the ones of
  // the protection, so they are kept as the failure of the turn, as the engines keep theirs (02c).
  const code = /^privacy\.[a-z_]{1,80}$/.test(String(error)) ? String(error) : '';
  const english = stewardSpeaksEnglish(await readConfig()), why = /^[a-z][\w.:-]*$/i.test(String(error)) ? '' : redact(String(error || '')).slice(0, 500);
  const last = words.length - 1, text = !error ? '' : (english ? 'This turn did not begin. ' : '这一回合没有开始。') + why;
  // Several sentences in a row are one turn, also when it is taken back (02, `overtaken`).
  messages.push(...words.map((said, i) => ({ role: 'user', content: said.content, sendId: said.sendId, meta: said.meta, attachments: said.attachments || [], turnSeq, createdAt: said.createdAt, ...(i < last ? { overtaken: true } : {}) })),
    { role: 'assistant', content: text, ...(text ? { segments: [{ id: 'segment-1', type: 'text', text }, ...(code ? [{ id: 'segment-2', type: 'error', text: code, errorClass: '', code }] : [])] } : {}), turnSeq, createdAt: nowIso(), source: text ? 'fallback' : 'aborted' });
  thread.turnSeq = turnSeq;
  if (isUntitledSessionTitle(thread.title) && owner.userWords.length) thread.title = sessionAutoTitle(owner.userWords[0].content) || thread.title;
  if (await saveTurnFinalSession(thread, 'accepted_words', { executionOwner: owner })) Object.assign(session, { messages, turnSeq, title: thread.title });
};

const DECIDE_AGAIN = new Set(['steer.no_live_turn', 'steer.answer_pending', 'steer.inject_failed']);   // the last one: Claude Code has answered and is closing, its input is shut already
// The refusals of the steward's tool speak to a model. A person gets the same facts under codes that have a sentence each
// (public/js/api-error-i18n.js), and every sentence says that the words were not sent and what to do.
const SAY_REFUSED = Object.freeze({ propose_required: 'thread.waits_permission', 'steward.queued': 'thread.queued', attachment_channel_unsupported: 'thread.answer_text_only', relay_failed: 'thread.answer_missed' });
function sayRefusedAs({ error, reason, params }) {
  if (reason === 'answer_too_long') return 'thread.answer_too_long';
  if (error === 'request.invalid') return params?.maxChars ? 'thread.words_too_long' : 'thread.files_unusable';
  return SAY_REFUSED[error] || error;
}
