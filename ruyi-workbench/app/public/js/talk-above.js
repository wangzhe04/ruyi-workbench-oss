'use strict';
// Live talk (4.0): the line above the box, and the sentences that wait there for some seconds because they were named to the person, or the person was asked
// something. js/talk.js has one of these; js/talk-face.js draws it. give(to, words, one): the sentence goes to somebody. send(one, words, how): it is looked at again.
export function createTalkAbove({ times, config, t, face, later, drop, errText, nameOf, choices, say, give, send, talking, mine }) {
  let paling = null, shown = null;          // shown: the one whose line stands above the box
  const pending = new Set();                // sentences that were named and have some seconds left
  const coming = new Set();                 // sentences whose thread is just being opened

  // One line at a time. That of a sentence with some seconds left is not covered by news, and comes back after anything else.
  function note(says) {
    if (shown && (!says || says.quiet || says.news)) return;
    face.note(says);
    if (shown) { const mine_ = shown; later(() => { if (shown === mine_) face.note(mine_.line); }, 1500); }
  }
  function clearWords() { drop(paling); paling = null; if (shown) face.words(shown.words, { pale: true }); else face.words(''); }
  // It reached nobody: it stands in the box, with the reason.
  function comesBack(words, problem) { clearWords(); face.keep(words); note({ text: errText(problem) }); }

  // A sentence that waits some seconds, with its line. A question whose line goes is over: its words go into the box.
  function wait(words, ms, asks, run) {
    for (const one of [...pending]) if (one.asks) { off(one); face.keep(one.words); }
    const one = { words, asks, timer: later(() => { if (!pending.has(one)) return; const next = one.next; one.next = null; off(one); void Promise.resolve(run()).finally(next); }, ms) };
    pending.add(one); shown = one; face.words(words, { pale: true });
    return one;
  }
  function off(one) { drop(one.timer); pending.delete(one); if (shown === one) { shown = null; face.note(null); face.words(''); one.next?.(); } }
  function lineOf(one, says) { one.line = { ...says, lasts: true }; face.note(one.line); }
  // The thread is just being opened: until it is there, or is not coming, but not for ever, for the next sentence waits behind this one. → true: taken back meanwhile, the words stand in the box.
  function there(opened, words) {
    return new Promise(done => {
      const end = back => { if (!coming.delete(end)) return; drop(clock); if (back) face.keep(words); done(back); }, clock = later(() => end(false), times.written);
      coming.add(end); Promise.resolve(opened()).then(() => end(false), () => end(false));
    });
  }
  // By voice: all of them. The words stay with the person.
  function takeBack() { const all = [...pending], back = [...coming]; for (const end of back) end(true); for (const one of all) { off(one); face.keep(one.words); } return all.length + back.length > 0; }
  // Not in view: it is named, and three seconds go by.
  function elsewhere(to, words, one, handedBack) {
    const mine_ = wait(words, times.hand, false, () => give(to, words, one));
    say(t('talk.sayTo', { name: nameOf(to) }));
    lineOf(mine_, { text: t(to.kind === 'new' ? 'talk.willNew' : handedBack ? 'talk.willMoved' : 'talk.will', { name: nameOf(to) }), acts: [
      { label: t('talk.other'), run: () => { off(mine_); pick(words, one); } },
      ...(one.to.kind === 'thread' && one.to.id !== to.id ? [{ label: t('talk.stay'), run: () => { off(mine_); void give(one.to, words, one); } }] : []),
      { label: t('talk.no'), run: () => { off(mine_); face.keep(words); note({ text: t('talk.takenBack') }); } }] });
    return 'named';
  }
  function which(two, words, one) {
    talking(one);
    const mine_ = wait(words, times.pale * 2, true, () => { face.keep(words); note({ text: t('talk.unclear') }); });
    lineOf(mine_, { text: t('talk.which'), acts: [...two.map(to => ({ label: nameOf(to), run: () => { off(mine_); void give(to, words, one); } })), { label: t('talk.no'), run: () => { off(mine_); face.keep(words); } }] });
    return 'unsure';
  }
  function pick(words, one) { face.words(words, { pale: true }); face.targets(choices(), to => { void give(to, words, one); }, () => { clearWords(); face.keep(words); }); }

  // It was for nobody, or nobody knows: the words stay for some seconds, and one press says that it was for Ruyi. When the line is taken, it is asked afterwards.
  function perhaps(one, words, why, more = []) {
    if (shown) { if (shown.after) face.keep(shown.after); shown.after = words; shown.next = () => perhaps(one, words, why, more); return; }      // one can wait; another before it stands in the box
    face.words(words, { pale: true }); drop(paling); paling = later(clearWords, times.pale);
    note({ text: t(why === 'protected' ? 'talk.protected' : why === 'no_model' ? 'talk.noModel' : why === 'away' ? 'talk.stepsBack' : 'talk.notMine', { name: config().liveTalkName }), ms: times.pale,
      acts: [{ label: t('talk.itWas'), run: () => { mine(); send(one, words, { sure: true, held: false }).catch(problem => comesBack(words, problem)); } }, ...more] });
  }

  return { note, clearWords, comesBack, takeBack, there, elsewhere, which, perhaps, get waits() { return pending.size + coming.size > 0; }, get taken() { return shown !== null; } };
}
