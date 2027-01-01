// A turn that this page did not start, word by word (3.3; the server's half: 13bs, GET /api/chat/follow).
//
// Turns of the steward, of a schedule, of another page, and of this page before a reload were drawn from snapshots, some
// letters behind and without the results of tools. Here the thread in front of the person is followed. If the stream cannot be
// had, the snapshots do it as before.
//
//   createFollower      the connection: which thread, when it is left, a second try, the end. What is read goes to a `reader`:
//                       { head(first), line(line, live), live(), over(), broken(), left() }, made anew for every try;
//                       live() -> false: what was read cannot be shown
//   createThreadFollow  the workbench: the turn goes into `activeTurns` like one of its own, so drawing, tools, questions, Stop
//                       and interjections are the ones that exist (chat-stream-runtime.js)
//   createTailFollow    the steward's column: only the words of the last stretch and the tool, no second renderer
//
// Leaving never stops a turn. One thread at a time, only while somebody can see it, and only if a connection is free
// (long-connections.js). An opening that takes too long is given up: the snapshots stand back only for a moment.
import { readNdjsonStream } from './net.js';
import { sharedWork } from './work-reference.js';
import { steerAttachmentKey } from './turn-narrative.js';
import { workbenchInSight } from './beside.js';

const TRIES = 2, OPEN_MS = 2500, NOT_AGAIN_MS = 5000, TOO_SLOW_MS = 30000;

export function createFollower({ open, unseen, reader, refresh, taken = () => false, lines = { run: work => work() }, clock = Date.now, later = setTimeout } = {}) {
  let now = null;                 // { id, abort, reading, shown }: the one thread this page follows here
  const notBefore = new Map();    // thread -> not tried again before
  const mine = one => now === one;

  function leave() {
    const one = now;
    if (!one) return '';
    now = null; one.abort.abort(); one.reading?.left?.();
    return one.id;
  }
  function giveUp(one, pause = NOT_AGAIN_MS) {
    if (!mine(one)) return;
    leave(); notBefore.set(one.id, clock() + pause);
    void refresh(one.id);
  }
  // The thread was read. `live`: a turn runs in it, and it is not one of this page. If none does, whoever read it draws what is
  // finished: a turn that was not drawn here by then is not drawn any more.
  function look(id, live) {
    if (now && (now.id !== id || !live && !now.shown && !taken(id))) leave();
    if (!live || now || taken(id) || unseen() || (notBefore.get(id) || 0) > clock()) return;
    const one = now = { id, abort: new AbortController(), reading: null, shown: false };
    void run(one);
  }
  async function run(one) {
    let how = 'broken';
    for (let i = 0; i < TRIES && mine(one) && how === 'broken'; i++) {
      one.shown = false; one.attempt = i;
      later(() => { if (one.attempt === i && !one.shown) giveUp(one, TOO_SLOW_MS); }, OPEN_MS);   // every try has its own limit
      how = await lines.run(() => once(one).catch(() => 'broken')).catch(() => 'broken');
    }
    if (!mine(one)) return;
    now = null;
    if (how !== 'over') notBefore.set(one.id, clock() + NOT_AGAIN_MS);
    await refresh(one.id);   // over: what is finished is drawn. Otherwise the snapshot, which stood back until now
  }
  async function once(one) {
    const begunAt = Date.now();
    const response = await open(one.id, one.abort.signal);
    if (response.status !== 200 || !response.body) return 'none';
    const reading = one.reading = reader(one.id, () => mine(one), begunAt);
    let begun = false, live = false;
    try {
      await readNdjsonStream(response.body, line => {
        if (!mine(one) || !line.trim()) return;
        if (!begun) { begun = true; reading.head(JSON.parse(line)); return; }
        if (!live && line.startsWith('{"type":"follow_live"')) { live = true; void Promise.resolve(reading.live()).then(shown => { if (shown === false) giveUp(one); else one.shown = true; }); return; }
        reading.line(line, live);
      });
    } catch (error) { if (mine(one)) { await reading.broken(); one.reading = null; } throw error; }
    if (mine(one)) await reading.over();
    return 'over';
  }
  return Object.freeze({ look, leave, following: id => Boolean(now && now.id === id) });
}

// What an engine says or does, and why it failed, comes after the words of the person have been stored.
const AFTER_STORED_RE = /"type":"(?:assistant_delta|thinking_delta|tool_use|turn_failed)"/;
const timeOf = line => Date.parse(line.slice(line.lastIndexOf('"ts":"') + 6, -2));

export function createThreadFollow({ state, activeTurns, draw, mount, render, sync, open, read, refresh, userRow, remember = () => {}, note = () => {}, place = () => () => {}, lines, later, documentRef = globalThis.document } = {}) {
  let away = '';   // left because nobody could see it
  const unseen = () => documentRef?.hidden === true || !workbenchInSight(documentRef?.documentElement);
  function take(got) { state.currentSession = got.session; remember(got.session.messages, got.messagesStamp); }

  function reader(id, current, begunAt) {
    let turn = null, showing = null, stored = false, dropped = 0, waiting = [];
    const heard = new Set(), unnumbered = [];
    const receipt = item => item.steerId || item.queueId;
    const same = (a, b) => a.text === b.text && steerAttachmentKey(a.files || []) === steerAttachmentKey(b.files || []);
    const shown = () => current() && state.currentSession?.id === id;
    const its = () => Boolean(turn) && activeTurns.get(id) === turn;
    function takeDown() { if (its()) { activeTurns.delete(id); draw.disposeLive(turn.live); sync(); } }
    // What was said until now is read. The conversation up to this turn is read anew, then the turn is drawn from its lines, as
    // after a switch back to a turn of one's own.
    async function show() {
      const got = await read(id).catch(() => null);
      if (!shown()) return true;   // somewhere else by now: whoever left does the rest
      if (!got?.session || activeTurns.has(id)) return false;
      take(got); stored = Number(got.session.turnSeq) >= turn.initialTurnSeq + 1;
      const waits = stored ? [] : got.accepted || [];   // they wait there and are drawn here until they stand in the thread
      if (waits.length) turn.optimisticUserRow = userRow({ role: 'user', meta: { workRef: sharedWork(waits) }, content: waits.map(said => said.text).filter(Boolean).join('\n\n'), attachments: waits.flatMap(said => said.files || []).map(name => ({ name })) }, id);
      if (turn.optimisticUserRow) turn.optimisticUserRow.turnSeq = turn.initialTurnSeq + 1;
      const stay = place();   // whoever reads further up is not taken to the end
      activeTurns.set(id, turn);
      // The snapshot can predate a local receipt even if the header arrived later.
      const observed = new Set([...heard, ...waiting.map(receipt).filter(Boolean)]);
      const own = draw.takeOwnSaid(begunAt, turn, observed);
      for (const item of own) {
        if (receipt(item) ? observed.has(receipt(item)) : waiting.some(other => !receipt(other) && same(other, item))) continue;
        waiting.push(item);
      }
      const unmatched = waiting.filter(item => {
        if (receipt(item)) return !heard.has(receipt(item));
        const at = unnumbered.findIndex(other => same(other, item));
        if (at >= 0) unnumbered.splice(at, 1);
        return at < 0;
      });
      // Expired files leave only text. Keep the whole group until every remaining entry has a delivery.
      const missing = new Map();
      for (const item of unmatched) if (!receipt(item)) missing.set(item.text, (missing.get(item.text) || 0) + 1);
      for (const { text, files } of unnumbered) if (!files?.length && missing.has(text)) missing.set(text, missing.get(text) - 1);
      const left = unmatched.filter(item => receipt(item) || missing.get(item.text) > 0);
      render(); mount(id); if (dropped && !turn.shortened) note(turn.main); sync(); if (left.length) draw.showWaiting(left); stay();
      return true;
    }
    async function adopt() {
      const got = await read(id).catch(() => null);
      if (!got?.session || !shown() || !its()) return;
      take(got); turn.optimisticUserRow = null; render();
    }
    return {
      head(first) {
        dropped = Number(first.dropped) || 0; waiting = Array.isArray(first.waiting) ? first.waiting : [];
        const engine = state.currentSession?.engineRoute?.engine;
        turn = { following: true, dropped, waiting: false, execution: first.execution, startedAt: Date.parse(first.startedAt) || Date.now(), initialTurnSeq: (Number(first.turnSeq) || 1) - 1, message: '', optimisticUserRow: null,
          eventLines: [], eventTimes: [], eventHead: 0, eventChars: 0, answeredQuestions: new Set(), queued: [], live: null, main: null, engine: engine && engine !== 'openai' ? 'claude' : 'openai', claudeInteractive: true };
      },
      live() { showing = show(); return showing; },
      line(line, live) {
        draw.rememberTurnLine(turn, line, id);
        if (!live) { const at = timeOf(line); if (at && turn.eventTimes.length) turn.eventTimes[turn.eventTimes.length - 1] = at; }   // when it happened, not when it was read
        if (!its() && line.startsWith('{"type":"steered"')) {
          const event = JSON.parse(line), id = receipt(event);
          if (id) heard.add(id);
          else if (live) unnumbered.push({ text: event.text, files: event.attachments });
        }
        if (!its() || !shown()) return;
        draw.handleStreamLine(line, turn.live, turn.main, id);
        if (!stored && AFTER_STORED_RE.test(line)) { stored = true; void adopt(); }
      },
      async over() { await showing; if (turn?.live) draw.finalizeLive(turn.live); if (its()) { activeTurns.delete(id); draw.settleTurn(turn, id, false); } },
      async broken() { await showing; const drawn = its(); if (drawn) draw.finalizeLive(turn.live); takeDown(); if (drawn) draw.settleTurn(turn, id, true); },   // the card stays until there is something better: the second try, the snapshot, the stored answer
      left: takeDown,
    };
  }
  const follower = createFollower({ open, unseen, reader, refresh, taken: id => activeTurns.has(id), lines, later });

  documentRef?.addEventListener?.('visibilitychange', () => {
    if (documentRef.hidden) { away = follower.leave(); return; }
    const id = away; away = '';
    if (id && id === state.currentSession?.id) void refresh(id);
  });
  for (const name of ['ruyi:thread-shown', 'ruyi:thread-gone']) documentRef?.addEventListener?.(name, () => { if (!follower.following(state.currentSession?.id)) follower.leave(); });

  // pending: it may be followed in a moment, the snapshot stands back meanwhile.
  return Object.freeze({ look: follower.look, leave: () => Boolean(follower.leave()), pending: id => follower.following(id) && !activeTurns.has(id) });
}

const TAIL_CHARS = 4000, NAME_STAYS_MS = 500;
// tell({ sessionId, text, tool, updatedAt }): what the turn says at this moment. The words of one stretch, that is
// since the last tool; a tool that works names itself, and the words before it stay until new ones come. Most tools take a few
// milliseconds, less than is collected here before it is told: the name of one that has just ended stays for a moment.
// `turnSeq`: whose words these are. Once the answer of that turn stands in the thread, the column shows that instead.
export function createTailFollow({ open, unseen, tell, refresh, lines, documentRef = globalThis.document, later = setTimeout } = {}) {
  function reader(id, current) {
    const tail = { sessionId: id, turnSeq: 0, text: '', tool: '', updatedAt: '' };
    let fresh = false, waits = false, caught = false, uses = 0, ended = false;
    const say = () => { if (!caught || waits) return; waits = true; later(() => { waits = false; if (current()) tell({ ...tail }); }, 50); };
    return {
      head(first) { tail.turnSeq = Number(first.turnSeq) || 0; },
      live() { caught = true; say(); },
      line(line) {
        let event; try { event = JSON.parse(line); } catch { return; }
        if (event.subagentId) return;
        if (event.type === 'result') { ended = true; return; }
        if (ended && ['assistant_delta', 'thinking_delta', 'tool_use', 'turn_failed'].includes(event.type)) { ended = false; tail.turnSeq += 1; tail.text = ''; tail.tool = ''; }   // the next round of the same run, also one that fails without a word
        if (event.type === 'assistant_delta') { tail.text = ((fresh ? '' : tail.text) + (event.text || '')).slice(-TAIL_CHARS); fresh = false; tail.tool = ''; }
        else if (event.type === 'tool_use') { fresh = true; uses += 1; tail.tool = String(event.name || ''); }
        else if (event.type === 'tool_result' && !caught) tail.tool = '';
        else if (event.type === 'tool_result') { const ended = uses; later(() => { if (uses === ended && tail.tool) { tail.tool = ''; say(); } }, NAME_STAYS_MS); }
        else if (event.type !== 'thinking_delta') return;
        tail.updatedAt = event.ts || new Date().toISOString();
        say();
      },
      async over() {}, async broken() {}, left() {},
    };
  }
  const follower = createFollower({ open, unseen, reader, refresh, lines, later });
  documentRef?.addEventListener?.('visibilitychange', () => { if (documentRef.hidden) follower.leave(); });   // back again: the column reads the thread by itself
  return follower;
}
