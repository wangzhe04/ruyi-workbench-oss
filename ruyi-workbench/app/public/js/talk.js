'use strict';
// Live talk (4.0; docs/architecture/live-talk.md): one for the page. What was heard becomes a sentence for somebody, a "stop", or nothing.
//
//   to whom    the thread in view, on the steward's page the steward; or whoever was picked on the edge of the box. That is written on the edge all the time
//   held       the microphone (or the space bar on it) is held: surely for the one on the edge, handed over when it is let go
//   listening  after one yes. In front of the person and used within two minutes: every sentence is taken. Otherwise, and when three sentences in a row were
//              for somebody else, only one that begins with the name; for a minute after such a one no name is needed
//   unsure     what was neither held nor called by name is looked at first (13ce /api/talk/aim). Not for the thread: it never hears of it. For nobody: nothing happens
//   elsewhere  a thread that is not in view is named, and gets it three seconds later. Each sentence has its own three seconds
//   stop       the voice is silent as soon as somebody speaks; "停" also lets go of mouse and keyboard and takes back what was about to be handed over. No work ends
//   yes        while something waits to be allowed, a spoken yes only points at the card
//   not taken  whatever nobody was given, or did not arrive, stands in the box again
// Everything it touches is handed in: held by unit/talk.test.js without a page, by live-talk.browser.e2e.js in one.
import { afterStop, bare, calledBy, firstSentences, isEcho, isHard, saysNo, saysStop, saysWrong, saysYes } from './talk-words.js';

export const TALK_TIMES = Object.freeze({ used: 120000, talk: 60000, called: 15000, hand: 3000, pale: 8000, note: 6000, answer: 6000, page: 250, written: 10000, strangers: 3 });
const QUIETLY = ['idle', 'long', 'left', 'replaced', 'changed'];   // the line was shut because nobody needed it: no trouble
const ONE_SECOND = 16000, MM = /^(?:好|行|收到|嗯|没问题|当然|可以|明白|知道|稍等|的|了|呀|啊|呢|吧|嘞|ok(?:ay)?|sure|gotit|right|alright|yes|noproblem|onit)*(?:我|(?:我(?:来(?!自)|去|让|叫|帮|给|先|安排|马上|这就)|马上|这就|立刻|交给我|让[它他她]|安排(?!在)).{0,6}|i|im|let|(?:ill|iwill|letme).{0,8})?$/iu;   // so far it has only said yes to it, or that it will

// ears(local, on) → talk-ear.js. ear() → { local, name, sounds } | null: what can hear on this computer. cloud(): another service was chosen for speech.
// place() → { kind: thread|steward|new, id, title, turn, runs }: turn and runs of the thread in view. rows() → [{ sessionId, name, mark, says, turn }]. waits(id) → what stands open there: 'permission', 'hard' (a question
// about something nobody takes back), 'question' or ''.
// line(): js/talk-line.js while a service that answers at once was chosen: what is said to Ruyi goes there first, and comes back as one of five calls.
// here(words, begun, late), other(id, words, { begun, no }), steward(words, fresh), aim(body), quiet(): the ways out. They throw when the words were not taken; late(error): they were,
// and did not arrive after all. others(yes): the microphone is held here, other windows are to hear nothing. reader: js/read-aloud.js. face: js/talk-face.js.
export function createTalk({ config, ears, ear, cloud = () => false, place, rows = () => [], waits = () => '', here, other, steward, aim, quiet, reader, face, t, line = () => null,
  front = () => true, now = () => Date.now(), later = (run, ms) => setTimeout(run, ms), drop = clearTimeout, keep = () => {}, others = () => {}, setup = () => {}, open = () => {}, show = () => {}, errText = error => String(error?.message || error) }) {
  let listener = null, mine = null, listening = false, holding = false, starting = null, since = 0;
  let used = now(), talkUntil = 0, calledUntil = 0, named = false, away = false, strangers = 0, echoes = 0, chosen = null, chosenAt = '';
  let paling = null, waiting = null, chain = Promise.resolve(), generation = 0, lastVoice = now(), deafUntil = 0;
  const looking = new Set();                // requests that ask whom a sentence is for
  const pending = new Set();                // sentences that were named and have some seconds left. shown: the one whose line stands above the box
  let shown = null;
  const unfinished = new Set();             // sentences whose words have not come yet, or that nobody has been given yet
  let asking = null, before = null, offered = null, lineRests = 0;       // the sentence that the service answers now, and the one before while the next is being spoken; when it failed, it is left alone for a minute
  const service = () => (mine?.line && now() >= lineRests ? line() : null);
  const given = new Map(), toSay = [];      // threads that work on something that was said; what is to be read aloud once nobody speaks

  /* ═════ who hears it, and when ═════ */
  const key = at => `${at.kind}:${at.id || ''}`;
  function target() {
    const at = place();
    if (chosen && chosenAt !== key(at)) chosen = null;       // another page: whoever was picked was picked there
    return chosen ? { ...chosen, picked: true } : at;
  }
  const skips = () => config().liveTalkUnnamed === 'skip';
  // Is every sentence taken now, or only one that begins with the name?
  // A talk goes on for a minute without the name. With another program in front only one that began there, with the name: what was said here before does not count,
  // also when the person went there before the words were known (one.front: what was in front when it was said).
  const attends = () => !away && (now() < calledUntil || !skips() && (now() < talkUntil && (named || front()) || front() && now() - used < TALK_TIMES.used));
  const talking = (one, byName = false) => { named = !one.front && (byName || named && now() < talkUntil); talkUntil = now() + TALK_TIMES.talk; away = false; strangers = 0; };
  const nameOf = to => (to.kind === 'steward' ? t('talk.steward') : to.kind === 'new' ? t('talk.newTask') : to.title || t('session.untitled'));

  let beat = null, begun = -1, offs = 0, holds = 0, allowed = false;                          // while it is on, the edge is drawn again every five seconds (the minutes, and whether the name is needed). Off, nothing runs
  function paint() {
    const to = target(), on = listening || holding; drop(beat); beat = on ? later(paint, 5000) : null;
    face.edge(!on && (!starting || generation !== begun) ? null : { to: nameOf(to), state: holding ? 'held' : starting ? 'starting' : attends() ? 'open' : away ? 'away' : 'name',
      minutes: listening ? Math.floor((now() - since) / 60000) : 0, name: config().liveTalkName, service: service() ? mine.line : '' });
  }

  /* ═════ the microphone ═════ */
  async function start() {
    if (listener?.on) return true;
    if (starting && begun === generation) return starting;       // one that was given up meanwhile is not waited for
    const age = begun = generation;
    const own = starting = (async () => {
      let made = listener;                 // closed a moment ago, and still busy with what was said
      if (!made) {
        const can = await ear(); if (age !== generation) return false;      // given up before the microphone was asked for
        mine = can;
        if (!mine?.local && !cloud()) { setup(); return false; }
        made = ears(mine?.local === true, events);
      }
      await made.open();
      if (age !== generation) { if (made !== listener) made.shut(); else if (starting === own) made.mute(); return false; }
      listener = made;
      return true;
    })();
    paint();
    try { return await own; }
    catch (error) { if (age === generation) note({ text: t(micKey(error)) }); return false; }
    finally { if (starting === own) starting = null; paint(); }
  }
  const micKey = error => ({ NotAllowedError: 'composer.voice.error.denied', SecurityError: 'composer.voice.error.denied', NeedsPress: 'talk.press', NotFoundError: 'composer.voice.error.noDevice', OverconstrainedError: 'composer.voice.error.noDevice' }[error?.name] || (error?.status || error?.code ? 'talk.lost' : 'composer.voice.error.mic'));
  function shut() { generation += 1; listener?.shut(); listener = null; holding = false; }
  // The microphone is closed at once. What has been said until then still gets its words, then all of it goes.
  function rest() {
    if (listening || holding) return;
    listener?.mute();
    chain = chain.then(() => { if (!listening && !holding && !starting && !unfinished.size) { shut(); paint(); } });
  }
  async function listen() {
    if (listening) return true;
    const ready = await start();
    if (ready && !mine?.local) { shut(); paint(); note({ text: t('talk.onlyHeld'), acts: [{ label: t('talk.setUp'), run: setup }] }); return false; }
    if (!ready) return false;
    listening = true; since = now(); used = now(); away = false; strangers = 0; keep(true); paint();
    return true;
  }
  // By hand: what has ended is dealt with, what was just being said stands in the box. atOnce: live talk was switched off, or another window listens now: nothing is
  // handed on any more, and all that nobody has yet stands in the box.
  function leave({ remember = true, atOnce = false } = {}) {
    if (remember) keep(false);
    listening = false; talkUntil = calledUntil = 0;
    if (starting && !holding) generation += 1;
    if (atOnce) {
      if (holding) { holding = false; others(false); }
      offs += 1; takeBack(); clearWords(); for (const look of looking) look.over = true;
      for (const one of unfinished) { one.aside = true; if (!one.done && one.soFar) { one.boxed = one.soFar; face.keep(one.soFar); } }
      for (const one of [before, asking]) if (unsettled(one) && one.words) { drop(one.patience); one.line = null; one.handed = true; face.keep(one.words); }
      unfinished.clear(); drop(waiting); waiting = null; shut();
    }
    else { for (const one of unfinished) if (!one.done) one.aside = true; if (!holding) listener?.release(); rest(); }
    for (const one of [before, asking]) cutShort(one);
    asking = before = null;
    if (mine?.line) line()?.shut();
    paint();
  }
  async function hold() {
    if (holding) return;
    holding = true; used = now(); hush(null); others(true); paint();
    const mine_ = holds += 1, ready = await start();
    if (mine_ !== holds) return;                // let go meanwhile, and taken into the hand again: that one counts
    if (!ready || !holding) { if (holding) { holding = false; others(false); } rest(); paint(); return; }
    listener.hold();
  }
  function release() {
    if (!holding) return;
    holding = false; others(false);
    if (listener?.on) listener.release(); else generation += 1;
    rest(); paint();
  }

  /* ═════ what the ear says ═════ */
  const heardBy = text => (mine?.local ? calledBy(text, mine) : calledBy(text, { name: config().liveTalkName }));
  // The voice is silent at once. When it turns out that nobody spoke to Ruyi, it goes on where it was.
  function hush(one) {
    const mark = reader.hush();
    if (one && mark) one.hushed = mark;
    return Boolean(mark);
  }
  const goOn = one => { if (one.hushed && !one.held) reader.resume(one.hushed); one.hushed = null; };
  // What is said about it is no more than news: a sentence that was just named keeps its line.
  function stop(one) {
    const read = reader.hush() || one.hushed, waits_ = pending.size > 0 || looking.size > 0 || toSay.length > 0; toSay.length = 0;
    takeBack(); for (const look of looking) look.over = true; one.soFar = '';
    hangUp(one); one.kept = null; clearWords();
    const open_ = [before, asking].filter(unsettled), next = waits_ || open_.length > 0; asking = before = null; service()?.cancel();
    for (const was of open_) { drop(was.patience); was.line = null; was.handed = true; if (was.words) face.keep(was.words); }
    Promise.resolve(quiet()).then(letGo => {
      const says = letGo ? { text: t('talk.letGo') } : read ? { text: t('talk.silent'), acts: read.service ? [] : [{ label: t('talk.readOn'), run: () => reader.resume(read) }] } : next ? { text: t('talk.takenBack') } : one.open ? { text: t('talk.nothingToStop') } : null;
      if (says) note({ ...says, news: true });
    }, () => {});
  }
  // What the loudspeakers say while this sentence is spoken. After they have come to an end by themselves nothing comes back from them.
  function overhear(one) { const says = reader.reading() ? reader.heard() : ''; if (says && !one.read.includes(says)) one.read += ' ' + says; return one.read; }

  const events = {
    start(one) {
      const part = one.goesOn || null; one.goesOn = null;      // too long for one piece: this is the rest of it
      if (away && now() - lastVoice > TALK_TIMES.talk) { away = false; strangers = 0; }     // a minute of quiet: whoever talked to somebody else has done so
      Object.assign(one, { to: part?.to || target(), front: front(), held: holding, open: holding || part?.open === true || attends(), part, deaf: now() < deafUntil, read: '', kept: [], calls: [] });
      overhear(one);
      if (one.held && !mine?.local) talkTo(one);
      unfinished.add(one); lastVoice = now();
      if (echoes < 2) one.silent = hush(one);         // twice it was Ruyi's own voice: from then on only words silence it
      paint();
    },
    // The microphone was taken into the hand while this was being said.
    held(one) { Object.assign(one, { held: true, open: true, deaf: false }); paint(); },
    words(one, text, { settled }) {
      if (!text || one.deaf) return;
      const call = heardBy(text); let words = call ? call.rest : text;
      if (call && !one.open) { one.open = true; away = false; paint(); }
      if (settled && !one.stopped && saysStop(words)) { one.stopped = true; stop(one); return; }
      if (one.stopped && !(words = afterStop(words, true))) return;
      const echo = isEcho(text, overhear(one));
      if (reader.reading() && !echo) hush(one);
      if (one.open && !echo) { one.soFar = words; face.words(words, { pale: false }); if (words && !saysStop(words)) talkTo(one); }
    },
    // A service hears nothing before the words are known here: no knock, no echo, no "stop", nothing that was said to somebody else.
    sound(one, samples) { if (one.line) one.line.feed(samples); else if (one.kept && service()) one.kept.push(samples); },
    // It looks finished: the service begins to think. Nothing that it asks for is done before the sentence has really ended.
    pause(one) { if (!one.open || one.stopped) return; face.words(null, { pale: true }); if (one.line && one.line.finish()) { one.finished = true; asks(one); } },
    back(one) { if (!one.open || one.stopped) return; face.words(null, { pale: false }); if (one.finished) { Object.assign(one, { finished: false, answered: false, called: false, over: false, ended: false, reply: '', cutOff: false, calls: [] }); if (asking === one) asking = null; one.line?.cancel(); one.line?.begin(); } },
    nothing(one) { hangUp(one); unfinished.delete(one); goOn(one); if (one.held) clearWords(); speak(); rest(); },
    end(one, text, error) {
      lastVoice = now(); one.done = true;
      chain = chain.then(() => take(one, text, error)).catch(problem => { if (text) comesBack(text, problem); else note({ text: errText(problem) }); }).finally(() => { unfinished.delete(one); one.part = null; speak(); paint(); }).catch(() => {});   // one sentence that goes wrong is one sentence
      rest();
    },
    // All of it was switched off before the words of this sentence came back: they stand in the box, if it was for Ruyi, in the place of the first half when that stands there already.
    late(one, text) { const call = heardBy(text), words = afterStop(call ? call.rest : text, one.stopped === true); if (one.aside && !one.done && !one.deaf && words.length > (one.boxed || '').length && (one.open || call) && !isEcho(text, one.read)) { face.keep(words, one.boxed); one.boxed = words; } },
    lost(error) { unfinished.clear(); const was = listening || holding; listening = false; if (holding) others(false); shut(); clearWords(); paint(); if (was || error) note({ text: t(micKey(error)) }); },
  };

  /* ═════ a service that answers at once (js/talk-line.js) ═════ */
  function talkTo(one) {
    const to = service(); if (!to || one.line || !one.kept) return;
    const last = asking; asking = null;
    if (last && last !== one) { if (last.answered) { cutShort(before); before = last; } else { to.cancel(); instead(last); } }      // the next sentence, and nothing came for the last one: that one goes the usual way
    one.line = to; to.begin(); for (const part of one.kept) to.feed(part); one.kept = null;
  }
  // The sentence was not for it. The one before is the one that is answered again.
  function hangUp(one) {
    if (!one.line) return;
    if (one.finished) one.line.cancel(); else one.line.drop();
    one.line = null; if (asking === one) asking = null;
    if (!asking && before) { asking = before; before = null; if (asking.ended) asking.over = true; if (asking.over && !asking.called && !asking.handed) replied(asking); }
  }
  // Nobody has it yet, and its answer has not come to an end: it may still have been about to ask for something.
  // ended: the answer came to its end while the next sentence was being spoken. If that was no more than 好的, nobody has said so to the person.
  const yesOnly = one => !one.answered || one.words === undefined || MM.test(bare(one.reply)), unsettled = one => Boolean(one) && !one.handed && !one.called && !one.over && !(one.ended && !yesOnly(one));
  // And now the end will not come any more: the next sentence has begun, or the line is gone. It had said no more than 好的: the sentence goes the usual way. It had begun
  // to say something: nobody knows what it would have done, so the words stand in the box.
  function cutShort(one) {
    if (!unsettled(one)) return false;
    if (yesOnly(one)) return instead(one);
    drop(one.patience); one.line = null; one.handed = true; face.keep(one.words);
    return false;
  }
  function asks(one) { const last = before; before = null; asking = one; if (last !== one) cutShort(last); }
  const answered = one => { one.answered = true; drop(one.patience); };
  function converse(one, words, how) {
    talkTo(one); if (!one.line) return false;
    if (!one.finished && !one.line.finish()) { one.line = null; return false; }
    Object.assign(one, { finished: true, words, how }); asks(one);
    if (!one.answered) { face.words(words, { pale: true }); one.patience = later(() => { if (!one.answered && one.line) lineFails('late', one); }, TALK_TIMES.answer); }
    if (one.over && !one.called) replied(one);                // it was quicker than the recognizer
    for (const call of one.calls.splice(0)) void carryOut(one, call);
    return true;
  }
  // The five things it can ask for. The words that are handed on are those of the person, not its own.
  async function carryOut(one, { id, name }) {
    const tell = became => one.line?.answer(id, became), to = one.to;
    if (name === 'stop') { takeBack(); tell('quiet'); const letGo = await Promise.resolve(quiet()).catch(() => false); if (letGo) note({ text: t('talk.letGo') }); return; }
    if (name === 'ask_confirm') { const open_ = to.kind === 'thread' && ['permission', 'hard'].includes(waits(to.id)); if (open_) { show(to.id); note({ text: t('talk.pressYes') }); } tell(open_ ? 'press' : 'none'); return; }
    if (one.handed) { tell('given'); return; }            // one sentence is handed on once
    one.handed = true; clearWords();
    const fresh = name === 'start_work' && to.kind === 'thread' && !to.picked;
    try { tell(fresh ? elsewhere({ kind: 'new', id: '', aside: true }, one.words, one, false) : await send(one, one.words, { sure: true, held: one.held }) || 'unsure'); }
    catch (problem) { comesBack(one.words, problem); tell('refused'); }
  }
  // What it says stands above the box. When it has only talked, whoever wanted something done hands the words on with one press.
  function replied(one, words = one.reply, over = true) {
    const acts = over && one && !one.called && !one.handed && one.words !== undefined ? [{ label: t('talk.handOn'), run: () => { instead(one); } }] : [];
    clearWords(); offered = acts.length ? one : null; note({ text: one?.cutOff ? t('talk.byRecord') : t('talk.says', { name: config().liveTalkName, words }), news: !one?.cutOff, lasts: !over, ms: acts.length ? TALK_TIMES.pale * 2 : undefined, acts });
  }
  // Nothing came of it there: the sentence goes the way it goes without a service. → false when its words are not known yet, or it was handed on.
  function instead(one) {
    drop(one.patience); one.line = null; one.kept = null; if (asking === one) asking = null;
    if (one.words === undefined || one.handed) return false;
    one.handed = true; if (offered === one) { offered = null; note(null); }           // its button has no more to do
    const was = offs;
    chain = chain.then(() => (was === offs ? send(one, one.words, one.how) : face.keep(one.words))).catch(problem => comesBack(one.words, problem));
    return true;
  }
  // The line is gone, or too slow. For a minute the next sentences do without it, too.
  function lineFails(code, one = asking) {
    const quietly = QUIETLY.includes(code);
    if (!quietly) lineRests = now() + TALK_TIMES.talk;
    if (code === 'late') line()?.cancel();
    paint();
    const last = before; before = null;
    const goesOn = [last, one].map(cutShort).includes(true);
    if (asking === one) asking = null;
    if (goesOn) return;
    if (!quietly && code !== 'late') note({ text: t('talk.lineLost') });
  }

  /* ═════ the line above the box, and the words in it ═════ */
  // One line at a time. That of a sentence with some seconds left is not covered by news, and comes back after anything else.
  function note(says) {
    if (shown && (!says || says.quiet || says.news)) return;
    face.note(says);
    if (shown) { const mine_ = shown; later(() => { if (shown === mine_) face.note(mine_.line); }, 1500); }
  }
  function clearWords() { drop(paling); paling = null; if (shown) face.words(shown.words, { pale: true }); else face.words(''); }
  // It reached nobody: it stands in the box, with the reason.
  function comesBack(words, problem) { clearWords(); face.keep(words); note({ text: errText(problem) }); }

  /* ═════ one sentence ═════ */
  async function take(one, text, error) {
    if (one.deaf) { hangUp(one); goOn(one); return; }        // said into the microphone of another window
    if (error) { hangUp(one); clearWords(); goOn(one); note({ text: errText(error) }); return; }
    if (!text) { hangUp(one); clearWords(); goOn(one); if (one.held) note({ text: t('composer.voice.error.empty') }); return; }
    const call = heardBy(text), sure = one.sure = one.held || Boolean(call) || one.part?.sure === true;
    let words = call ? call.rest : text; const left = afterStop(words, one.stopped === true);
    if (one.stopped || left !== words.trim()) {           // also with another program in front, when Ruyi moves the mouse there
      if (!one.stopped) stop(one);
      words = left; if (!words) { clearWords(); return; }     // 等一下，把标题改短: the rest is a sentence like any other
    }
    // Its own voice. That was silenced when the piece began, so what goes on for longer is somebody who uses the same words.
    if (!sure && isEcho(text, one.read) && !(one.silent && one.voiceEnd > ONE_SECOND)) { echoes += 1; hangUp(one); clearWords(); goOn(one); return; }
    if (!sure && !one.open) { clearWords(); goOn(one); return; }        // only the name is listened for: whatever else was said is gone
    if (one.aside) { hangUp(one); clearWords(); if (words) face.keep(words); return; }
    if (call) { talking(one, true); calledUntil = now() + TALK_TIMES.called; }
    if (call && !words) { hangUp(one); clearWords(); note({ text: t('talk.yes') }); return; }     // 如意 — and then nothing: it listens
    if (pending.size && saysWrong(words)) { hangUp(one); takeBack(); note({ text: t('talk.takenBack') }); return; }
    echoes = 0;
    const how = { sure, held: one.held };
    if (!(one.to.kind === 'thread' && waits(one.to.id)) && converse(one, words, how)) return;
    hangUp(one);
    await send(one, words, how);
  }

  // → what became of it: given | named | press | unsure | refused, or nothing when it was for nobody.
  async function send(one, words, { sure, held }) {
    const to = one.to, asks = to.kind === 'thread' ? waits(to.id) : '';
    if (held || sure && (to.picked || to.kind === 'new' || asks) || ['permission', 'hard'].includes(asks) && (saysYes(words) || saysNo(words))) return give(to, words, one);
    if (!shown) face.words(words, { pale: true }); if (!one.cutOff) note({ text: t('talk.looking'), quiet: true });
    const look = { over: false }; looking.add(look);
    let found;
    try { found = await aim({ message: words, sure, ...(to.kind === 'thread' ? { sessionId: to.id } : {}) }); } finally { looking.delete(look); if (!one.cutOff) note(null); }
    if (look.over) { clearWords(); face.keep(words); return 'refused'; }                    // "stop" was said meanwhile
    const rest_ = found.rest || words, named = id => ({ kind: 'thread', id, title: rows().find(row => row.sessionId === id)?.name || '' });
    if (found.to === 'here' || found.to === 'new' && to.kind === 'new') return give(to, rest_, one);
    if (found.to === 'steward') return give({ kind: 'steward', aside: to.kind !== 'steward' || to.aside }, rest_, one);
    if (found.to === 'thread') return elsewhere(named(found.id), rest_, one, found.by === 'steward' && to.kind === 'thread');
    if (found.to === 'new') return elsewhere({ kind: 'new', aside: true }, rest_, one, to.kind === 'thread');
    if (found.to === 'ask') return which(found.ids.map(named), rest_, one);
    if (found.to === 'nobody') return stranger(one, words, found.by);
    clearWords(); face.keep(words); note({ text: t('talk.unclear') }); return 'unsure';
  }

  // It goes the way of typed words. What is refused comes back into the box, with the reason.
  async function give(to, words, one) {
    talking(one, one.held); clearWords();
    const at = place(), inView = key(at) === key(to), open_ = to.kind === 'thread' ? waits(to.id) : '', yes = saysYes(words), no = open_ === 'permission' && inView && saysNo(words);
    const asks = open_ === 'question' && (yes || isHard(words)) ? 'hard' : open_;        // 都删掉吧 is no answer for a voice either, and a bare yes says nothing of what it allows
    if (asks === 'hard' || asks === 'permission' && !no) { show(to.id); if (!yes) face.keep(words); note({ text: t(yes || asks === 'hard' ? 'talk.pressYes' : 'talk.waitsForYes') }); return 'press'; }
    const toNew = to.kind === 'new' && (to.aside || at.kind !== 'new');
    if (toNew && !to.aside) return elsewhere({ kind: 'new', id: '', aside: true }, words, one, false);      // the empty page is not in view any more: what is there now does not get it
    try {
      if (to.kind === 'steward' || toNew) {
        const reply = Promise.resolve(steward(words, toNew ? { missionId: '' } : null)), go = () => open('');
        if (toNew || to.aside) note({ text: t(toNew ? 'talk.toNew' : 'talk.toSteward'), news: true, acts: [{ label: t('look.knock.go'), run: go }] });
        void reply.then(said => {
          if (said === false) { comesBack(words, new Error(t('talk.stewardBusy'))); return; }
          if (said === null || said?.error) { if (to.aside) note({ text: t('talk.stewardFailed'), acts: [{ label: t('look.knock.go'), run: go }] }); return; }
          if (!toNew && said?.say) say(firstSentences(said.say), to.aside ? { from: t('talk.steward'), go } : {});
        }, problem => comesBack(words, problem));
        return 'given';
      }
      // The list may be some seconds behind; the thread in view is known better. Without that the end of the last turn would be told as the end of this one.
      if (to.id) { const row = rows().find(one_ => one_.sessionId === to.id); given.set(to.id, { turn: Math.max(row?.turn || 0, inView && at.turn || 0), runs: inView && at.runs !== undefined ? at.runs : row?.mark === 'run', last: inView ? reader.last() : undefined }); }
      if (no) { const got = await other(to.id, words, { begun: one.at, no: true }); given.delete(to.id); if (got?.said) note({ text: got.said }); return 'given'; }
      if (inView) { await here(words, one.at, problem => comesBack(words, problem)); return 'given'; }
      await other(to.id, words, { begun: one.at });
      note({ text: t('talk.given', { name: nameOf(to) }), news: true, acts: [{ label: t('look.knock.go'), run: () => open(to.id) }] });
      return 'given';
    } catch (problem) { given.delete(to.id); comesBack(words, problem); return 'refused'; }
  }

  // A sentence that waits some seconds, with its line. A question whose line goes is over: its words go into the box.
  function wait(words, ms, asks, run) {
    for (const one of [...pending]) if (one.asks) { off(one); face.keep(one.words); }
    const one = { words, asks, timer: later(() => { if (!pending.has(one)) return; const next = one.next; one.next = null; off(one); void Promise.resolve(run()).finally(next); }, ms) };
    pending.add(one); shown = one; face.words(words, { pale: true });
    return one;
  }
  function off(one) { drop(one.timer); pending.delete(one); if (shown === one) { shown = null; face.note(null); face.words(''); one.next?.(); } }
  function lineOf(one, says) { one.line = { ...says, lasts: true }; face.note(one.line); }
  // By voice: all of them. The words stay with the person.
  function takeBack() { const all = [...pending]; for (const one of all) { off(one); face.keep(one.words); } return all.length > 0; }
  // Not in view: it is named, and three seconds go by.
  function elsewhere(to, words, one, handedBack) {
    const mine_ = wait(words, TALK_TIMES.hand, false, () => give(to, words, one));
    say(t('talk.sayTo', { name: nameOf(to) }));
    lineOf(mine_, { text: t(to.kind === 'new' ? 'talk.willNew' : handedBack ? 'talk.willMoved' : 'talk.will', { name: nameOf(to) }), acts: [
      { label: t('talk.other'), run: () => { off(mine_); pick(words, one); } },
      ...(one.to.kind === 'thread' && one.to.id !== to.id ? [{ label: t('talk.stay'), run: () => { off(mine_); void give(one.to, words, one); } }] : []),
      { label: t('talk.no'), run: () => { off(mine_); face.keep(words); note({ text: t('talk.takenBack') }); } }] });
    return 'named';
  }
  function which(two, words, one) {
    talking(one);
    const mine_ = wait(words, TALK_TIMES.pale * 2, true, () => { face.keep(words); note({ text: t('talk.unclear') }); });
    lineOf(mine_, { text: t('talk.which'), acts: [...two.map(to => ({ label: nameOf(to), run: () => { off(mine_); void give(to, words, one); } })), { label: t('talk.no'), run: () => { off(mine_); face.keep(words); } }] });
    return 'unsure';
  }
  function pick(words, one) { face.words(words, { pale: true }); face.targets(choices(), to => { void give(to, words, one); }, () => { clearWords(); face.keep(words); }); }

  // Nobody knows whether it was said to Ruyi, or it surely was not: nothing happens. The words stay for some seconds.
  function stranger(one, words, why) {
    strangers += 1; goOn(one);
    if (strangers >= TALK_TIMES.strangers) { away = true; talkUntil = 0; clearWords(); note({ text: t('talk.stepsBack', { name: config().liveTalkName }) }); return; }
    if (shown) { shown.next = () => perhaps(one, words, why); return; }       // the line is taken: it is asked afterwards
    perhaps(one, words, why);
  }
  function perhaps(one, words, why) {
    face.words(words, { pale: true }); drop(paling); paling = later(clearWords, TALK_TIMES.pale);
    note({ text: t(why === 'protected' ? 'talk.protected' : why === 'no_model' ? 'talk.noModel' : 'talk.notMine', { name: config().liveTalkName }), ms: TALK_TIMES.pale,
      acts: [{ label: t('talk.itWas'), run: () => { strangers = 0; send(one, words, { sure: true, held: false }).catch(problem => comesBack(words, problem)); } }] });
  }

  /* ═════ what it says ═════ */
  // from: who speaks, when it is not the one in view. go: what the line leads to.
  function say(text, { from = '', go = null, key: message = '' } = {}) {
    if (from) note({ text: t('talk.says', { name: from, words: firstSentences(text, 1) }), news: true, acts: go ? [{ label: t('look.knock.go'), run: go }] : [] });
    if (config().liveTalkAloud === 'none') return;
    toSay.push({ text: from ? `${from}：${text}` : text, message }); speak();
  }
  // The person has the word: what there is to say waits for a pause.
  function speak() {
    if (!toSay.length || listener?.speaking || holding || reader.reading()) return;
    const next = toSay.shift();
    if (next.message) reader.answer(next.message, 3); else reader.words(next.text);
  }
  // The rows of the threads were read anew: has one come to an end that works on something that was said? "Done" is what the record says, nothing else.
  function news() {
    for (const [id, was] of [...given]) {
      const row = rows().find(one => one.sessionId === id);
      if (!row || !['done', 'fail', 'wait', 'review', 'stopped'].includes(row.mark) || row.turn <= was.turn && !was.runs) continue;
      const inView = key(place()) === `thread:${id}`, onPage = inView && was.last !== undefined && ['done', 'review'].includes(row.mark), answer = onPage ? reader.last() : '';
      // The list may know it before the page has written the answer: the last one on the page is still the one from before, or there is none.
      if (onPage && answer === was.last && now() - (was.since ??= now()) < TALK_TIMES.written) { drop(waiting); waiting = later(news, TALK_TIMES.page); continue; }
      given.delete(id);
      const about = t({ fail: 'talk.failed', wait: 'talk.asks', stopped: 'talk.stopped', review: 'talk.review' }[row.mark] || 'talk.done', { name: row.name });
      if (answer && answer !== was.last) say('', { key: answer });
      else say([about, row.mark === 'fail' ? '' : firstSentences(row.says, 2)].filter(Boolean).join('\n'));
    }
    paint();
  }

  /* ═════ the person ═════ */
  function choices() {
    const at = place(), known = rows().filter(row => row.sessionId !== at.id).slice(0, 8).map(row => ({ kind: 'thread', id: row.sessionId, title: row.name }));
    return [at, ...(at.kind === 'steward' ? [] : [{ kind: 'steward', id: '', aside: true }]), ...known, ...(at.kind === 'new' ? [] : [{ kind: 'new', id: '', aside: true }])].map(to => ({ ...to, label: nameOf(to) }));
  }
  return {
    // A press on the microphone. true: it was for the talk; false: it goes on writing into the box.
    press() {
      if (listening) { leave(); return true; }
      if (config().liveTalkWay === 'box') return false;
      if (config().liveTalkWay === 'live') { void listen(); return true; }
      return null;                                     // never asked: the menu
    },
    listen, leave, hold, release, news, paint, choices,
    choose(to) { const at = place(); chosen = key(to) === key(at) ? null : to; chosenAt = key(at); paint(); },
    touched() { used = now(); },
    // Ruyi has begun to read aloud, or has stopped.
    voice(reads) { if (listener) listener.guard = reads; if (!reads) later(speak, 0); },
    // What comes back over the line, of the sentence that is asked about now (js/talk-line.js drops the rest).
    called(call) { const one = asking || before; if (!one) return; answered(one); one.called = true; if (one.words === undefined) one.calls.push(call); else void carryOut(one, call); },
    said(words, over) {
      const one = asking;
      if (one && over && !words && !one.called) { instead(one); return; }        // it had nothing to say to it
      if (words && (one || before)) (one || before).cutOff = false;                // it speaks again, and nothing of that was cut off
      if (one && words) answered(one);
      if (one) one.over = over; else if (before) before.ended = over; if (one || before) (one || before).reply = words;       // before: the next sentence has begun, and it still speaks to the last one
      if (words) replied(one || before, words, over);                              // whoever said the sentence before can still hand it on
      if (over) later(speak, 0);
    },
    // It said that something is done, or handed over, and that is not so: it was cut off. What was said to it goes the usual way.
    // After it has read the record for a question, the thread is not asked the same thing: one press does that.
    unfounded(why, read = false) {
      const one = asking || before, done = why !== 'handed';
      if (one) one.cutOff = done;
      if (one && done && read && !one.called && !one.handed) { answered(one); one.over = true; replied(one); later(speak, 0); return; }
      if (done) note({ text: t('talk.byRecord') });
      if (one && !one.called) { answered(one); instead(one); }
    },
    lineFails,
    // The settings have changed: another service, or none; another name.
    // Is live talk switched on in Settings? When it is not any more, all of it ends at once, also what nobody hears or sees just now. → it has just ended
    allow(yes) { const ends = allowed && !yes; allowed = yes; if (ends) leave({ remember: false, atOnce: true }); return ends; },
    async follow() { if (!mine) return; const next = await ear().catch(() => null); if (!next || !mine) return; const other_ = mine.line && mine.line !== next.line; mine = { ...mine, name: next.name, sounds: next.sounds, line: next.line }; if (other_) { line()?.shut(); lineFails('left'); } paint(); },
    // The microphone is held in another window of Ruyi: what is heard here meanwhile is said there.
    deafen(yes) { deafUntil = yes ? now() + TALK_TIMES.talk : 0; if (yes && !holding) for (const one of unfinished) if (!one.done) one.deaf = true; },
    // Another thread is in view. A sentence that has its receiver keeps him: he was named.
    moved() { clearWords(); paint(); },
    get on() { return listening; }, get holding() { return holding; },
    idle: () => chain,
  };
}
