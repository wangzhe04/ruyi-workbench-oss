'use strict';
// Live talk (4.0): a sentence that a service answers at once (js/talk-line.js carries the sound). js/talk.js has one of these; without a chosen service nothing in here runs.
//   asking  the sentence that the service answers now. before: the one before it, while the next is being spoken
//   handed  somebody has the words, or they stand in the box. called: the service asked for something. Until one of the two nobody has the sentence
// handOn(one): it goes the way it goes without a service, in its turn. The rest of what is handed in is from js/talk.js and js/talk-above.js.
import { bare } from './talk-words.js';

const QUIETLY = ['idle', 'long', 'left', 'replaced', 'changed'];   // the line was shut because nobody needed it: no trouble
const MM = /^(?:好|行|收到|嗯|没问题|当然|可以|明白|知道|稍等|的|了|呀|啊|呢|吧|嘞|ok(?:ay)?|sure|gotit|right|alright|yes|noproblem|onit)*(?:我|(?:我(?:来(?!自)|去|让|叫|帮|给|先|安排|马上|这就)|马上|这就|立刻|交给我|让[它他她]|安排(?!在)).{0,6}|i|im|let|(?:ill|iwill|letme).{0,8})?$/iu;   // so far it has only said yes to it, or that it will

export function createTalkQuick({ times, config, t, face, line, chosen, waits, show, now, later, drop, send, handOn, elsewhere, takeBack, clearWords, comesBack, note, quiet, paint, speak }) {
  let asking = null, before = null, offered = null, rests = 0;       // when it failed, it is left alone for a minute
  const service = () => (chosen() && now() >= rests ? line() : null);

  function talkTo(one) {
    const to = service(); if (!to || one.line || !one.kept) return;
    const last = asking; asking = null;
    if (last && last !== one) { if (last.answered) { cutShort(before); before = last; } else { to.cancel(); instead(last); } }      // the next sentence, and nothing came for the last one: that one goes the usual way
    one.line = to; to.begin(); for (const part of one.kept) to.feed(part); one.kept = null;
  }
  // The sentence was not for it. The one before is the one that is answered again.
  function hangUp(one) {
    if (!one.line) return;
    drop(one.patience);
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
  function progress(one = asking || before) {
    if (!one || one.over || one.ended) return;
    drop(one.patience);
    one.patience = later(() => {
      if (one.line && (one === asking || one === before)) lineFails('stalled');
    }, times.reply);
  }
  function converse(one, words, how) {
    talkTo(one); if (!one.line) return false;
    if (!one.finished && !one.line.finish()) { one.line = null; return false; }
    Object.assign(one, { finished: true, words, how }); asks(one);
    if (!one.answered && !one.patience) { face.words(words, { pale: true }); one.patience = later(() => { if (!one.answered && one.line) lineFails('late', one); }, times.answer); }
    if (one.over && !one.called) replied(one);                // it was quicker than the recognizer
    for (const call of one.calls.splice(0)) void carryOut(one, call);
    return true;
  }
  // The five things it can ask for. The words that are handed on are those of the person, not its own.
  async function carryOut(one, { id, name }) {
    const tell = became => one.line?.answer(id, became), to = one.to;
    if (name === 'stop') { takeBack(); tell('quiet'); const letGo = await Promise.resolve(quiet()).catch(() => false); if (letGo) note({ text: t(letGo === 'late' ? 'talk.stopLate' : 'talk.letGo') }); return; }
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
    clearWords(); offered = acts.length ? one : null; note({ text: one?.cutOff ? t('talk.byRecord') : t('talk.says', { name: config().liveTalkName, words }), news: !one?.cutOff, lasts: !over, ms: acts.length ? times.pale * 2 : undefined, acts });
  }
  // Nothing came of it there: the sentence goes the way it goes without a service. → false when its words are not known yet, or it was handed on.
  function instead(one) {
    drop(one.patience); one.line = null; one.kept = null; if (asking === one) asking = null;
    if (one.words === undefined || one.handed) return false;
    one.handed = true; if (offered === one) { offered = null; note(null); }           // its button has no more to do
    handOn(one);
    return true;
  }
  // The line is gone, or too slow. For a minute the next sentences do without it, too.
  function lineFails(code, one = asking) {
    const quietly = QUIETLY.includes(code);
    if (!quietly) rests = now() + times.talk;
    if (code === 'late') line()?.cancel();
    if (code === 'stalled') line()?.shut();
    paint();
    const last = before; before = null;
    const partial = [last, one].find(was => unsettled(was) && !yesOnly(was));
    for (const was of [last, one]) if (was) drop(was.patience);
    const goesOn = [last, one].map(cutShort).includes(true);
    if (asking === one) asking = null;
    if (partial) { note({ text: t('talk.interrupted', { words: partial.reply }) }); return; }
    if (goesOn) return;
    if (!quietly && code !== 'late') note({ text: t('talk.lineLost') });
  }

  return {
    service, talkTo, hangUp, converse, lineFails, progress,
    // It looks finished: the service begins to think. Nothing that it asks for is done before the sentence has really ended.
    pause(one) { if (one.line && one.line.finish()) { one.finished = true; asks(one); } },
    back(one) { if (one.finished) { drop(one.patience); Object.assign(one, { patience: null, finished: false, answered: false, called: false, over: false, ended: false, reply: '', cutOff: false, calls: [] }); if (asking === one) asking = null; one.line?.cancel(); one.line?.begin(true); } },
    // "Stop", or live talk was switched off: what nobody has yet stands in the box. → was there something
    toBox() {
      const open_ = [before, asking].filter(unsettled); asking = before = null;
      for (const was of open_) { drop(was.patience); was.line = null; was.handed = true; if (was.words) face.keep(was.words); }
      return open_.length > 0;
    },
    // The listening has ended, and with it the line.
    leave() { for (const one of [before, asking]) cutShort(one); asking = before = null; if (chosen()) line()?.shut(); },
    // What comes back over the line, of the sentence that is asked about now (js/talk-line.js drops the rest).
    called(call) { const one = asking || before; if (!one) return; answered(one); one.called = true; if (one.words === undefined) one.calls.push(call); else void carryOut(one, call); },
    said(words, over) {
      const one = asking;
      if (one && over && !words && !one.called) { instead(one); return; }        // it had nothing to say to it
      if (words && (one || before)) (one || before).cutOff = false;                // it speaks again, and nothing of that was cut off
      const current = one || before;
      if (current && words) answered(current);
      if (over) drop(current?.patience); else if (words) progress(current);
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
  };
}
