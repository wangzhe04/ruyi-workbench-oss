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
import { createTalkAbove } from './talk-above.js';
import { resembles, scrap, whichStop } from './talk-echo.js';
import { createTalkQuick } from './talk-quick.js';
import { bare, calledBy, firstSentences, handsOver, isEcho, isHard, isNoise, saysNo, saysWrong, saysYes } from './talk-words.js';

export const TALK_TIMES = Object.freeze({ used: 120000, talk: 60000, called: 15000, hand: 3000, pale: 8000, note: 6000, answer: 6000, reply: 20000, page: 250, written: 10000, trip: 600000, strangers: 3 });
const ONE_SECOND = 16000;

const key = at => `${at.kind}:${at.id || ''}`;
function talkTargets(place, rows, t) {
  let chosen = null, chosenAt = '', pending = null;
  const nameOf = to => (to.kind === 'steward' ? t('talk.steward') : to.kind === 'new' ? t('talk.newTask') : to.title || t('session.untitled'));
  function choices() {
    const at = place(), known = rows().filter(row => row.sessionId !== at.id).slice(0, 8).map(row => ({ kind: 'thread', id: row.sessionId, title: row.name }));
    return [at, ...(at.kind === 'steward' ? [] : [{ kind: 'steward', id: '', aside: true }]), ...known, ...(at.kind === 'new' ? [] : [{ kind: 'new', id: '', aside: true }])].map(to => ({ ...to, label: nameOf(to) }));
  }
  function target() {
    if (pending) return pending.to;
    const at = place();
    if (chosen && chosenAt !== key(at)) chosen = null;       // another page: whoever was picked was picked there
    return chosen ? { ...chosen, picked: true } : at;
  }
  function choose(to) {
    chosenAt = key(place()); chosen = !to || key(to) === chosenAt ? null : to;
  }
  // Keep the thread on the edge while the browser asks. The drawer can close in the meantime.
  async function openFor(thread, start) {
    pending = thread;
    try { return await start(thread?.present); }
    finally { if (pending === thread) pending = null; }
  }
  return { nameOf, choices, target, choose, openFor };
}

// ears(local, on) → talk-ear.js. ear() → { local, name, sounds } | null: what can hear on this computer. cloud(): another service was chosen for speech.
// place() → { kind: thread|steward|new, id, title, turn, runs }: turn and runs of the thread in view. rows() → [{ sessionId, name, mark, says, turn }]. waits(id) → what stands open there: 'permission', 'hard' (a question
// about something nobody takes back), 'question' or ''. hands(to) → whether that one waits for a window or the mouse to be handed over.
// unsaid() → { name, run } when a recognizer is here whose registration does not say that nothing leaves this computer; run leads to where it is updated.
// line(): js/talk-line.js while a service that answers at once was chosen: what is said to Ruyi goes there first, and comes back as one of five calls.
// here(words, begun, late), other(id, words, { begun, no }), steward(words, fresh), aim(body), quiet(again): the ways out. again: the same word once more, which does nothing when the person has pressed "go on" meanwhile. They throw when the words were not taken; late(error): they were,
// and did not arrive after all. may(): is live talk switched on, asked before the microphone is opened and once more before it is kept. opened(): waits until the thread that is just
// being opened is there, or is not coming. others(yes): the microphone is held here, other windows are to hear nothing. reader: js/read-aloud.js. face: js/talk-face.js.
export function createTalk({ config, ears, ear, cloud = () => false, place, rows = () => [], waits = () => '', hands = () => false, here, other, steward, aim, quiet, reader, face, t, line = () => null,
  front = () => true, may = () => true, opened = async () => {}, now = () => Date.now(), later = (run, ms) => setTimeout(run, ms), drop = clearTimeout, keep = () => {}, others = () => {}, setup = () => {}, open = () => {}, show = () => {}, unsaid = () => null, errText = error => String(error?.message || error) }) {
  let listener = null, mine = null, listening = false, holding = false, starting = null, slow = false, soon = false, since = 0;
  let used = now(), talkUntil = 0, calledUntil = 0, named = false, away = false, strangers = 0, echoes = 0;
  let waiting = null, chain = Promise.resolve(), generation = 0, lastVoice = now(), deafUntil = 0, cutAt = -TALK_TIMES.hand, cutWords = '', heldAt = '';
  const looking = new Set();                // requests that ask whom a sentence is for
  const unfinished = new Set();             // sentences whose words have not come yet, or that nobody has been given yet
  const given = new Map(), toSay = [];      // threads that work on something that was said; what is to be read aloud once nobody speaks
  const underWay = new Set();               // sentences that a thread has not taken yet: its turn does not exist, so a "stop" said now is said again once it does

  /* ═════ who hears it, and when ═════ */
  const { nameOf, choices, target, choose, openFor } = talkTargets(place, rows, t);
  const skips = () => config().liveTalkUnnamed === 'skip';
  // Is every sentence taken now, or only one that begins with the name?
  // A talk goes on for a minute without the name. With another program in front only one that began there, with the name: what was said here before does not count,
  // also when the person went there before the words were known (one.front: what was in front when it was said).
  const attends = () => !away && (now() < calledUntil || !skips() && (now() < talkUntil && (named || front()) || front() && now() - used < TALK_TIMES.used));
  const talking = (one, byName = false) => { named = !one.front && (byName || named && now() < talkUntil); talkUntil = now() + TALK_TIMES.talk; away = false; strangers = 0; };

  let beat = null, begun = -1, offs = 0, holds = 0, allowed = false;                          // while it is on, the edge is drawn again every five seconds (the minutes, and whether the name is needed). Off, nothing runs
  function paint() {
    const to = target(), on = listening || holding; drop(beat); beat = on ? later(paint, 5000) : null;
    face.edge(!on && (!starting || generation !== begun) ? null : { to: nameOf(to), state: holding ? 'held' : starting || slow ? 'starting' : attends() ? 'open' : away ? 'away' : 'name',
      minutes: listening ? Math.floor((now() - since) / 60000) : 0, name: config().liveTalkName, service: quick.service() ? mine.line : '' });
  }

  const above = createTalkAbove({ times: TALK_TIMES, config, t, face, later, drop, errText, nameOf, choices, say, give, send, talking, mine: () => { strangers = 0; } });
  const { note, clearWords, comesBack, takeBack, elsewhere } = above;
  // A service that answers at once. handOn: the sentence goes the usual way after all, in its turn; not when live talk was switched off meanwhile.
  const quick = createTalkQuick({ times: TALK_TIMES, config, t, face, line, chosen: () => Boolean(mine?.line), waits, show, now, later, drop, send, elsewhere, takeBack, clearWords, comesBack, note, quiet, paint, speak,
    handOn: one => { const was = offs; chain = chain.then(() => (was === offs ? send(one, one.words, one.how) : face.keep(one.words))).catch(problem => comesBack(one.words, problem)); } });

  /* ═════ the microphone ═════ */
  async function start(present = () => true) {
    if (!may()) return false; if (listener?.on) return true; if (starting && begun === generation) return starting;       // one that was given up meanwhile is not waited for
    const age = begun = generation, still = () => age === generation && may() && present();
    const own = starting = (async () => {
      let made = listener;                 // closed a moment ago, and still busy with what was said
      if (!made) {
        const can = await ear(); if (!still()) return false;      // given up before the microphone was asked for
        if (can.on === false) { note({ text: t('error.code.talkOff') }); return false; } mine = can;
        if (!mine?.local && !cloud()) { const old = unsaid(); if (old) oldEar(old); else setup(); return false; }
        made = ears(mine?.local === true, events); made.guard = reader.reading(); echoes = 0;
      }
      await made.open(still);
      if (!still()) { if (made !== listener) made.shut(); else if (starting === own) made.mute(); return false; }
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
    if (listening || holding) return; listener?.mute();
    chain = chain.then(() => { if (!listening && !holding && !starting && !unfinished.size) { shut(); paint(); } });
  }
  const oldEar = old => note({ text: t('talk.oldEar', { name: old.name }), acts: [{ label: t('talk.update'), run: old.run }], ms: TALK_TIMES.pale * 2 });
  async function listen(thread) {
    if (listening) return true;
    const age = generation, ready = await openFor(thread, start);
    if (age !== generation || !may()) return false;
    if (thread && !thread.present()) {
      if (ready && !holding) rest();
      note({ text: t('talk.threadGone') }); return false;
    }
    if (!ready) return false;
    if (!mine?.local) { const old = unsaid(); shut(); paint(); if (old) oldEar(old); else note({ text: t('talk.onlyHeld'), acts: [{ label: t('talk.setUp'), run: setup }] }); return false; }
    if (thread !== undefined) choose(thread?.to);
    listening = true; since = now(); used = now(); away = false; strangers = 0; keep(true); paint(); return true;
  }
  // By hand: what has ended is dealt with, what was just being said stands in the box. atOnce: live talk was switched off, or another window listens now: nothing is
  // handed on any more, and all that nobody has yet stands in the box.
  function leave({ remember = true, atOnce = false } = {}) {
    if (remember) keep(false); listening = false; talkUntil = calledUntil = 0;
    if (starting && !holding) generation += 1;
    if (atOnce) {
      if (holding) { holding = false; others(false); }
      offs += 1; takeBack(); clearWords(); for (const look of looking) look.over = true;
      for (const one of unfinished) { one.aside = true; if (!one.done && one.soFar) { one.boxed = one.soFar; face.keep(one.soFar); } }
      quick.toBox(); unfinished.clear(); drop(waiting); waiting = null; shut();
    }
    else { for (const one of unfinished) if (!one.done) one.aside = true; if (!holding) listener?.release(); rest(); }
    quick.leave(); paint();
  }
  async function hold() {
    if (holding || !may()) return; holding = true; heldAt = key(place()); used = now(); hush(null); others(true); paint();
    const mine_ = holds += 1, ready = await start();
    if (mine_ !== holds) return;                // let go meanwhile, and taken into the hand again: that one counts
    if (!ready || !holding) { if (holding) { holding = false; others(false); } rest(); paint(); return; }
    listener.hold();
  }
  function release() {
    if (!holding) return; holding = false; others(false);
    if (listener?.on) listener.release(); else generation += 1;
    rest(); paint();
  }

  /* ═════ what the ear says ═════ */
  const names = () => (mine?.local ? mine : { name: config().liveTalkName }), heardBy = (text, one) => calledBy(text, { ...names(), within: one.near ? 4 : 0 });
  // Something of Ruyi reads aloud or works: then what may be a stop is one.
  const works = () => Boolean(place().runs || given.size || [...underWay].some(trip => now() - trip.at < TALK_TIMES.trip) || rows().some(row => row.mark === 'run'));
  const atWork = one => Boolean(one.hushed || one.stopped || reader.reading() || toSay.length || works());
  const behind = (call, text) => (call?.sure ? call.rest : text);        // 小木屋不错: the name is not taken out of that
  // The voice is silent at once. When it turns out that nobody spoke to Ruyi, it goes on where it was.
  function hush(one) {
    const unheard = soon, heard = reader.heard?.() || '', mark = reader.hush(); if (mark && !unheard) { cutAt = now(); cutWords = heard; }
    if (one && mark) one.hushed = mark;
    return Boolean(mark);
  }
  // How loud the person is, is learned from what was meant for Ruyi for certain, and from each sentence once.
  const learn = one => { if (!one.learned) { one.learned = true; listener?.spoke?.(one); } };
  const goOn = one => { if (one.hushed && !one.held && !one.stopped) reader.resume(one.hushed); one.hushed = null; };
  // What is said about it is no more than news: a sentence that was just named keeps its line.
  const stopOf = (one, text, words) => whichStop(text, words, { call: heardBy(text, one), names: names(), read: one.read, known: one.surely === true, busy: atWork(one) });
  function stopIn(one, text, words) {
    const says = stopOf(one, text, words); if (says.stop === 'sure') one.surely = true;      // 听一下 was only perhaps one: in 听一下，看看有没有杂音 it is a word
    if (says.stop && !one.stopped) { one.stopped = true; stop(one, says.stop === 'perhaps'); }
    return says;
  }
  function stop(one, perhaps) {
    const read = reader.hush() || one.hushed, waits_ = above.waits || looking.size > 0 || toSay.length > 0; toSay.length = 0; one.mark = read;
    for (const was of unfinished) if (was !== one && was.done) { was.aside = true; was.hushed = null; }        // said before the stop, and it waits for its turn: into the box
    takeBack(); for (const look of looking) look.over = true; for (const trip of underWay) trip.stop = true; one.soFar = '';
    quick.hangUp(one); one.kept = null; clearWords();
    const next = quick.toBox() || waits_; quick.service()?.cancel();
    Promise.resolve(quiet(one.letGo === true)).then(letGo => {
      const says = perhaps && !letGo ? null : letGo ? { text: t(letGo === 'late' ? 'talk.stopLate' : 'talk.letGo') } : read ? { text: t('talk.silent'), acts: read.service ? [] : [{ label: t('talk.readOn'), run: () => reader.resume(read) }] } : next ? { text: t('talk.takenBack') } : one.open ? { text: t('talk.nothingToStop') } : null;
      if (says) note({ ...says, news: true });
    }, () => {});
  }
  // What the loudspeakers say while this sentence is spoken, or said when they were cut a moment ago. After they have come to an end by themselves nothing comes back from them.
  function overhear(one) { const says = reader.reading() && !soon || one.late ? reader.heard() : now() - cutAt < TALK_TIMES.hand ? cutWords : ''; if (says && !one.read.includes(says)) one.read += ' ' + says; return one.read; }

  // The recognizer is gone before the end of the sentence: what had been heard of it stands in the box.
  function saved(one) { if (one.open && !one.deaf && one.soFar && !one.boxed) { one.boxed = one.soFar; face.keep(one.soFar); } }

  const events = {
    slow(yes) { slow = yes; paint(); },
    start(one) {
      const part = one.goesOn || null; one.goesOn = null;      // too long for one piece: this is the rest of it
      if (away && now() - lastVoice > TALK_TIMES.talk) { away = false; strangers = 0; }     // a minute of quiet: whoever talked to somebody else has done so
      Object.assign(one, { to: part?.to || target(), front: front(), held: holding && !one.late, open: holding || part?.open === true || attends(), part, deaf: now() < deafUntil, read: '', kept: [], calls: [] });
      overhear(one);
      if (one.held && !mine?.local) quick.talkTo(one);
      unfinished.add(one); lastVoice = now(); listener.apart = !one.open;
      if (echoes < 2) one.silent = hush(one);         // twice it was Ruyi's own voice: from then on only words silence it
      paint();
    },
    // The microphone was taken into the hand while this was being said.
    held(one) { Object.assign(one, { held: true, open: true, deaf: false, to: target() }); paint(); },       // and it is for the box of that microphone
    words(one, text, { settled }) {
      if (!text || one.deaf || !one.held && isNoise(text, Boolean(overhear(one)))) return;
      const call = heardBy(text, one); let words = behind(call, text);
      if (call?.sure && !one.open) { one.open = one.byName = true; listener.apart = false; paint(); }
      overhear(one); const says = settled || one.stopped ? stopIn(one, text, words) : stopOf(one, text, words);
      if (one.stopped && !(words = says.rest)) return;
      const echo = isEcho(text, one.read);
      if (reader.reading() && !echo && !(echoes >= 2 && resembles(words, one.read))) hush(one);
      if (one.open && !echo) { one.soFar = words; face.words(words, { pale: false }); if (words && !(says.stop && !one.stopped)) quick.talkTo(one); }
    },
    // A service hears nothing before the words are known here: no knock, no echo, no "stop", nothing that was said to somebody else.
    sound(one, samples) { if (one.line) one.line.feed(samples); else if (one.kept && quick.service()) one.kept.push(samples); },
    pause(one) { if (!one.open || one.stopped) return; face.words(null, { pale: true }); quick.pause(one); },
    back(one) { if (!one.open || one.stopped) return; face.words(null, { pale: false }); quick.back(one); },
    nothing(one) { quick.hangUp(one); unfinished.delete(one); goOn(one); if (one.held) clearWords(); speak(); rest(); },
    end(one, text, error) {
      lastVoice = now(); one.done = true;
      if (text && !one.deaf) { const call = heardBy(text, one); stopIn(one, text, behind(call, text)); }        // at once, not behind the sentence before it
      chain = chain.then(() => take(one, text, error)).catch(problem => { if (text) comesBack(text, problem); else note({ text: errText(problem) }); }).finally(() => { unfinished.delete(one); one.part = null; speak(); paint(); }).catch(() => {});   // one sentence that goes wrong is one sentence
      rest();
    },
    // Somebody spoke, and the recognizer of this computer has died or hangs. It may have been a stop, so mouse and keyboard are let go: a wrong one costs a press.
    // one.letGo: understood late as a stop, it is this one, and not a second one after the person has said to go on.
    deaf(one) {
      if (one.deaf || one.stopped) return; hush(one); one.letGo = works();
      Promise.resolve(one.letGo && quiet()).then(letGo => note({ text: t(letGo === 'late' ? 'talk.stopLate' : letGo ? 'talk.deafLetGo' : 'talk.deaf'), news: true }), () => {});
    },
    // All of it was switched off before the words of this sentence came back: they stand in the box, if it was for Ruyi, in the place of the first half when that stands there already.
    late(one, text) {
      const call = heardBy(text, one), says = stopOf(one, text, behind(call, text)), words = says.stop === 'perhaps' ? text : says.rest;
      if (one.lost && (one.open || call || one.read || says.stop === 'sure') && !one.deaf && says.stop && !one.stopped) { one.stopped = true; stop(one, says.stop === 'perhaps'); }
      if (one.aside && !one.done && !one.deaf && words.length > (one.boxed || '').length && (one.open || call) && !isEcho(text, one.read)) { face.keep(words, one.boxed); one.boxed = words; } },
    lost(error) {
      for (const one of unfinished) if (!one.done) { saved(one); one.aside = one.lost = true; quick.hangUp(one); }        // one that has ended goes its way, or its words still come: late()
      unfinished.clear(); quick.leave(); const was = listening || holding; listening = false; if (holding) others(false); shut(); clearWords(); paint(); if (was || error) note({ text: t(micKey(error)) });
    },
  };

  /* ═════ one sentence ═════ */
  async function take(one, text, error) {
    if (one.deaf) { quick.hangUp(one); goOn(one); return; }        // said into the microphone of another window
    if (error) { quick.hangUp(one); clearWords(); goOn(one); saved(one); note({ text: errText(error) }); return; }
    const asked = /[?？]/u.test(one.read) || one.to.kind === 'thread' && waits(one.to.id);      // 两个 and 嗯 are answers then
    const doubt = words => above.perhaps(one, words, 'scrap', one.mark ? [{ label: t('talk.readOn'), run: () => reader.resume(one.mark) }] : []);
    if (!text || !one.held && isNoise(text, Boolean(one.read) && !asked)) {
      quick.hangUp(one); clearWords(); goOn(one); if (one.held) { saved(one); note({ text: t('composer.voice.error.empty') }); } else if (one.open && [...bare(one.soFar)].length > 2) doubt(one.soFar);
      return;
    }
    const call = heardBy(text, one), sure = one.sure = one.held || Boolean(call?.sure) || one.part?.sure === true;
    let words = behind(call, text);
    if (one.stopped) {           // also with another program in front, when Ruyi moves the mouse there
      const says = stopOf(one, text, words), no = saysNo(words) && one.open && one.to.kind === 'thread' && waits(one.to.id) === 'permission' ? words : '';
      words = says.rest; if (!words) { clearWords(); if (no) await give(one.to, no, one); else if (says.stop === 'perhaps' && one.open) doubt(text); return; }       // 别动 is a no as well, where a yes or no is waited for.     // 等一下，把标题改短: the rest is a sentence like any other
    }
    // Its own voice. That was silenced when the piece began, so what goes on for longer is somebody who uses the same words.
    // Loudness alone does not say so: when the loudspeaker is turned up, its own voice is many times as loud as it was known to be, and it would answer itself, again and again.
    // Much louder than that voice, or nothing of it comes back at all (alone: headphones, as long as they are not put down): perhaps a person, so the words stay on the page.
    const wentOn = !one.late && one.silent && one.voiceEnd > ONE_SECOND, perhaps = one.stopped || one.alone || one.above >= 4;       // late: all of it was spoken before it was silenced
    if ((!one.held || one.guard) && !one.part?.sure && isEcho(one.stopped ? words : text, one.read) && !wentOn) {
      if (!one.stopped) { echoes += 1; if (!asked && !one.alone) listener?.echoed?.(one); } quick.hangUp(one); clearWords(); goOn(one);
      if (one.open && (perhaps || one.held || asked && [...bare(words)].length < 13)) doubt(words);        // 两个还是三个, 停，把标题改短: these were perhaps the words of a person
      return;
    }
    if (!sure && !call && (!one.open || one.byName)) { quick.hangUp(one); clearWords(); goOn(one); return; }        // only the name is listened for: whatever else was said is gone. byName: 如意 it was at first, and then 如意郎君
    if (one.aside) { quick.hangUp(one); clearWords(); if (words) face.keep(words); return; }
    const weak = Boolean(call) && !sure && !one.open;        // 如意叔叔到了: looked at, and nothing that was said in the room goes to a service for it
    if (weak) one.open = true; else if (call && sure) { talking(one, true); calledUntil = now() + TALK_TIMES.called; }
    if (call && !words && sure) { learn(one); quick.hangUp(one); clearWords(); note({ text: t('talk.yes') }); return; }     // 如意 — and then nothing: it listens
    if (above.waits && saysWrong(words)) { quick.hangUp(one); takeBack(); note({ text: t('talk.takenBack') }); return; }
    // To a question a few signs are an answer, unless they were in it.
    if (!sure && (!wentOn || [...bare(words)].length < 3) && !one.alone && (one.hushed || one.stopped || echoes >= 2) && scrap(words, one.read, one.stopped ? 2 : one.asLoud === false ? 0 : one.above) && (!asked || resembles(words, one.read))) { one.mark ||= one.hushed; one.hushed = null; quick.hangUp(one); doubt(words); return; }
    if (one.late === 'perhaps' && !sure) { quick.hangUp(one); doubt(words); return; }        // taken for its own voice, heard when the reading was over: nobody can say whose it was
    echoes = 0;
    // Ruyi waits for a window or the mouse. A voice hands nothing over: it may be misheard, and it may be somebody else's.
    const press = hands(one.to) && (saysYes(words) || handsOver(words)) && !(one.to.kind === 'thread' && waits(one.to.id)) && t('talk.giveByHand', { button: t('desktopShare.give') });
    if (press) { quick.hangUp(one); clearWords(); note({ text: press, news: true }); say(press); return; }
    const how = { sure, held: one.held };
    if (!weak && !(one.to.kind === 'thread' && waits(one.to.id)) && quick.converse(one, words, how)) { learn(one); return; }
    quick.hangUp(one);
    await send(one, words, how);
  }

  // → what became of it: given | named | press | unsure | refused, or nothing when it was for nobody.
  async function send(one, words, { sure, held }) {
    const to = one.to, asks = to.kind === 'thread' ? waits(to.id) : '';
    if (held || sure && (to.picked || to.kind === 'new' || asks) || ['permission', 'hard'].includes(asks) && (saysYes(words) || saysNo(words))) return give(to, words, one);
    if (!above.taken) face.words(words, { pale: true }); if (!one.cutOff) note({ text: t('talk.looking'), quiet: true });
    const look = { over: false }; looking.add(look);
    let found;
    try { found = await aim({ message: words, sure, ...(to.kind === 'thread' ? { sessionId: to.id } : {}) }); } finally { looking.delete(look); if (!one.cutOff) note(null); }
    if (look.over) { clearWords(); face.keep(words); return 'refused'; }                    // "stop" was said meanwhile
    const rest_ = found.rest || words, named = id => ({ kind: 'thread', id, title: rows().find(row => row.sessionId === id)?.name || '' });
    if (found.to === 'here' || found.to === 'new' && to.kind === 'new') return give(to, rest_, one);
    if (found.to === 'steward') return give({ kind: 'steward', aside: to.kind !== 'steward' || to.aside }, rest_, one);
    if (found.to === 'thread') return elsewhere(named(found.id), rest_, one, found.by === 'steward' && to.kind === 'thread');
    if (found.to === 'new') return elsewhere({ kind: 'new', aside: true }, rest_, one, to.kind === 'thread');
    if (found.to === 'ask') return above.which(found.ids.map(named), rest_, one);
    if (found.to === 'nobody') return stranger(one, words, found.by);
    clearWords(); face.keep(words); note({ text: t('talk.unclear') }); return 'unsure';
  }

  // It goes the way of typed words. What is refused comes back into the box, with the reason.
  // A thread that was just being opened when it was said: it waits for it, for the page still has the one before in its hands. When it does not come, the sentence goes to it by its name.
  async function give(to, words, one) {
    let at = place(); if (at.opening && key(at) === key(to)) { if (await above.there(opened, words)) { clearWords(); return 'refused'; } at = place(); }
    talking(one, one.held); clearWords();
    const inView = key(at) === key(to) && !at.opening, open_ = to.kind === 'thread' ? waits(to.id) : '', yes = saysYes(words), no = open_ === 'permission' && inView && saysNo(words);
    const asks = open_ === 'question' && (yes || isHard(words)) ? 'hard' : open_;        // 都删掉吧 is no answer for a voice either, and a bare yes says nothing of what it allows
    if (asks === 'hard' || asks === 'permission' && !no) { show(to.id); if (!yes) face.keep(words); note({ text: t(yes || asks === 'hard' ? 'talk.pressYes' : 'talk.waitsForYes') }); return 'press'; }
    learn(one);
    const toNew = to.kind === 'new' && (to.aside || at.kind !== 'new');
    if (toNew && !to.aside) return elsewhere({ kind: 'new', id: '', aside: true }, words, one, false);      // the empty page is not in view any more: what is there now does not get it
    const trip = { at: now() }, taken = () => { underWay.delete(trip); if (trip.stop) Promise.resolve(quiet(true)).catch(() => {}); }; underWay.add(trip);
    try {
      if (to.kind === 'steward' || toNew) {
        trip.waits = true;      // he may be busy, and then it stands in his line: until he takes it, a stop is meant for it, too
        const reply = Promise.resolve(steward(words, toNew ? { missionId: '' } : null, taken)), go = () => open('');
        if (toNew || to.aside) note({ text: t(toNew ? 'talk.toNew' : 'talk.toSteward'), news: true, acts: [{ label: t('look.knock.go'), run: go }] });
        void reply.then(said => {
          if (!said?.queued) underWay.delete(trip);
          if (said === false) { comesBack(words, new Error(t('talk.stewardBusy'))); return; }
          if (said === null || said?.error) { if (to.aside) note({ text: t('talk.stewardFailed'), acts: [{ label: t('look.knock.go'), run: go }] }); return; }
          if (!toNew && said?.say) say(firstSentences(said.say), to.aside ? { from: t('talk.steward'), go } : {});
        }, problem => { underWay.delete(trip); comesBack(words, problem); });
        return 'given';
      }
      // The list may be some seconds behind; the thread in view is known better. Without that the end of the last turn would be told as the end of this one.
      if (to.id) { const row = rows().find(one_ => one_.sessionId === to.id); given.set(to.id, { turn: Math.max(row?.turn || 0, inView && at.turn || 0), runs: inView && at.runs !== undefined ? at.runs : row?.mark === 'run', last: inView ? reader.last() : undefined }); }
      if (no) { const got = await other(to.id, words, { begun: one.at, no: true }); given.delete(to.id); if (got?.said) note({ text: got.said }); return 'given'; }
      if (inView) { await here(words, one.at, problem => comesBack(words, problem)); taken(); return 'given'; }
      await other(to.id, words, { begun: one.at }); taken();
      note({ text: t('talk.given', { name: nameOf(to) }), news: true, acts: [{ label: t('look.knock.go'), run: () => open(to.id) }] });
      return 'given';
    } catch (problem) { given.delete(to.id); comesBack(words, problem); return 'refused'; } finally { if (!trip.waits) underWay.delete(trip); }
  }

  // Nobody knows whether it was said to Ruyi, or it surely was not: nothing happens. The words stay for some seconds.
  function stranger(one, words, why) {
    strangers += 1; goOn(one);
    if (strangers >= TALK_TIMES.strangers) { away = true; talkUntil = 0; why = 'away'; }
    above.perhaps(one, words, why);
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
  return {
    // A press on the microphone. true: it was for the talk; false: it goes on writing into the box.
    press(thread) {
      if (listening) { leave(); return true; }
      if (config().liveTalkWay === 'box') return false;
      if (config().liveTalkWay === 'live') { void listen(thread); return true; }
      return null;                                     // never asked: the menu
    },
    listen, leave, hold, release, news, paint, choices,
    choose(to) { choose(to); paint(); },
    touched() { used = now(); },
    // Ruyi has begun to read aloud, or has stopped.
    voice(reads) { soon = reads === 'soon'; if (listener) listener.guard = reads; if (reads && !soon) for (const one of unfinished) if (!one.done) { overhear(one); one.silent = false; } if (!reads) later(speak, 0); },
    called: quick.called, said: quick.said, progress: quick.progress, unfounded: quick.unfounded, lineFails: quick.lineFails,       // what comes back over the line to the service
    // The settings have changed: another service, or none; another name.
    // Is live talk switched on in Settings? When it is not any more, all of it ends at once, also what nobody hears or sees just now. → it has just ended
    allow(yes) { const ends = allowed && !yes; allowed = yes; if (ends) leave({ remember: false, atOnce: true }); return ends; },
    async follow() { if (!mine) return; const next = await ear().catch(() => null); if (!next || !mine) return; const other_ = mine.line && mine.line !== next.line; mine = { ...mine, name: next.name, sounds: next.sounds, line: next.line }; if (other_) { line()?.shut(); quick.lineFails('left'); } paint(); },
    // The microphone is held in another window of Ruyi: what is heard here meanwhile is said there.
    deafen(yes) { deafUntil = yes ? now() + TALK_TIMES.talk : 0; if (yes && !holding) for (const one of unfinished) if (!one.done) one.deaf = true; },
    // Another thread is in view. A sentence that has its receiver keeps him: he was named.
    moved() { if (holding && starting && key(place()) !== heldAt) release(); clearWords(); paint(); },       // the microphone is still being opened for a place that is not in front any more
    get on() { return listening; }, get holding() { return holding; },
    idle: () => chain,
  };
}
