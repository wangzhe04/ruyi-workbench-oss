'use strict';
// Live talk (4.0): is somebody speaking, and has the sentence ended? Only loudness, on the page, in samples of 16 kHz: it tells the time by the sound itself,
// so a page in the background goes on. No model: a small one for the end of a sentence was tried and was not good enough. Held by unit/talk-gate.test.js.
//
//   start   somebody began
//   pause   half a second: the sentence looks finished. Nothing has been handed over
//   back    spoken on within the second half: it is the same sentence
//   end     a second of silence, or release(), or too long for one piece (cut). above: so many times as loud as its own voice, when it was reading aloud; 0: not known
//   nothing a knock on the table: too short to be a word
export const TALK_RATE = 16000;
const FRAME = 320;                                    // 20 ms
const LOUD = 0.010, ABOVE = 3.2, STAY = 0.55;         // at least this loud, so many times the noise of the room, and so much of it to go on
const ONSET_MS = 100, ONSET_WINDOW = 180;
// guard: Ruyi is reading aloud, and some of it comes back through the microphone. How loud that is here is learned from what was the beginning of nothing, GUARD_WINDOW ago:
// the syllables of somebody who begins do not lift their own bar. Whoever is OWN times as loud is somebody. The very first time nothing is known: what can be heard within
// SOON_MS is its own voice, and until AT_ONCE_MS only somebody OWN_NEW times as loud is somebody.
// Spoken words have gaps, so it counts what was loud within GUARD_WINDOW, GUARD_RUN of it in one piece: the keys of a keyboard never are.
// A word that is missed is worse than a pause in the reading. Measured with three voices and 63 short words and sentences: all of them begin while the echo is 15 dB or more below
// the person, 9 of 10 at 10 dB, a quarter at 5 dB; half of them within 0.2 seconds, nine of ten within a third of a second.
const OWN = 2.3, OWN_NEW = 3.5, GUARD_ONSET_MS = 140, GUARD_WINDOW = 400, GUARD_RUN = 80, GUARD_TAIL = 400, OWN_FRAMES = 50, SOON_MS = 800, AT_ONCE_MS = 1400;
const PRE_MS = 300, GUARD_PRE_MS = 100, WORD_MS = 120, GOES_ON_MS = 80;      // so much in one piece goes on with a sentence: a key that is pressed does not

export function createTalkGate({ pauseMs = 500, endMs = 1000, maxMs = 50000 } = {}) {
  let left = new Float32Array(0), pre = [], recent = [], floor = 0.004, talk = null, held = false, reads = false, tail = 0, own = 0, known = 0, age = 0, begins = false, level = 0;
  const ms = frames => frames * 20;
  const begin = (before = PRE_MS / 20 + recent.length) => { talk = { frames: pre.slice(-before), voiced: 0, sum: 0, run: 0, quiet: 0, phase: 'speaking', last: 0 }; talk.last = talk.frames.length; pre = []; };

  function frame(samples, out) {
    let sum = 0;
    for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
    level = Math.sqrt(sum / samples.length);
    const guard = reads || tail > 0, loud = Math.max(LOUD, floor * ABOVE, guard ? own * (known < OWN_FRAMES ? OWN_NEW : OWN) : 0), voice = level >= (talk ? loud * STAY : loud); if (tail > 0) tail -= 1;
    // The room: down at once, up slowly, and slower still while somebody speaks: a first syllable must not lift the bar for the second. A fan that was switched on is the
    // room after some seconds.
    if (!guard || level < floor) floor += (level - floor) * (level < floor ? 0.3 : talk && voice ? 0.0008 : voice ? 0.002 : 0.02);
    if (!talk) {
      // The very first time nothing is known yet. What can be heard at once when it begins to read is its own voice, and nobody's beginning; much louder than that is somebody.
      age += 20; if (reads && !known && age <= SOON_MS && level > Math.max(LOUD, floor * 2)) begins = true;
      const mine = reads && begins && known < OWN_FRAMES && (known < 8 || !voice); if (mine) learn(level);
      if (begins && age >= AT_ONCE_MS) known = Math.max(known, OWN_FRAMES);
      pre.push(samples); if (pre.length > 40) pre.shift();
      recent.push({ voice: voice && !mine, level, reads: reads && !mine }); while (recent.length > (guard ? GUARD_WINDOW : ONSET_WINDOW) / 20) { const was = recent.shift(); if (was.reads) learn(was.level); }
      const voiced = recent.filter(one => one.voice).length;
      if (!held && (ms(voiced) < (guard ? GUARD_ONSET_MS : ONSET_MS) || guard && ms(longest(recent)) < GUARD_RUN)) return;
      // Just before the first loud sound there is its own voice, softly, and the recognizer hears that, too: 合计停 is no 停. So little of it is taken along.
      begin(guard && !held ? recent.length - recent.findIndex(one => one.voice) + GUARD_PRE_MS / 20 : undefined); Object.assign(talk, { voiced, own: guard && known >= OWN_FRAMES ? own : 0 }); recent = []; out.push({ type: 'start' });
      return;
    }
    talk.frames.push(samples);
    if (voice) { talk.voiced += 1; talk.sum += level; }
    talk.run = voice ? talk.run + 1 : 0;
    if (ms(talk.run) >= GOES_ON_MS) {
      talk.last = talk.frames.length; talk.quiet = 0;
      if (talk.phase === 'paused') { talk.phase = 'speaking'; out.push({ type: 'back' }); }
    } else talk.quiet += 1;
    if (!held && talk.phase === 'speaking' && ms(talk.quiet) >= pauseMs) { talk.phase = 'paused'; out.push({ type: 'pause' }); }
    if (!held && ms(talk.quiet) >= endMs) finish(out);
    else if (ms(talk.frames.length) >= maxMs) { finish(out, true); begin(); out.push({ type: 'start', goesOn: true }); }   // somebody is still speaking
  }
  function finish(out, cut = false) {
    const was = talk; talk = null; recent = []; pre = [];
    const loud = was.sum / Math.max(1, was.voiced);
    out.push(ms(was.voiced) < WORD_MS ? { type: 'nothing' } : { type: 'end', audio: join(was.frames), voiceEnd: was.last * FRAME, loud, above: was.own ? loud / was.own : 0, cut });
  }
  // Its own voice: the middle of what can be heard of it. The pauses between its sentences are not in it; without a sound for some seconds it is forgotten slowly.
  // In the first second softer sounds count, too: one loud syllable at the beginning would otherwise stand for all of it.
  function learn(was) {
    const isNew = known < OWN_FRAMES;
    if (was > Math.max(own * (isNew ? 0.2 : 0.35), floor * 2)) { own += (was - own) * (isNew ? Math.max(0.1, 1 / (known + 1)) : 0.02); known += 1; } else if (!isNew) own *= 0.997;
  }
  const longest = all => { let run = 0, best = 0; for (const one of all) { run = one.voice ? run + 1 : 0; best = Math.max(best, run); } return best; };
  const join = frames => { const all = new Float32Array(frames.length * FRAME); frames.forEach((one, i) => all.set(one, i * FRAME)); return all; };

  return {
    // samples of 16 kHz, as many as there are -> what happened, in order
    feed(samples) {
      const out = [], all = new Float32Array(left.length + samples.length); all.set(left); all.set(samples, left.length);
      let at = 0;
      for (; at + FRAME <= all.length; at += FRAME) frame(all.slice(at, at + FRAME), out);
      left = all.slice(at);
      return out;
    },
    // The key is held: from now on until release() is one sentence, however long the pauses are.
    hold() { held = true; },
    release() { held = false; const out = []; if (talk) finish(out); return out; },
    reset() { talk = null; left = new Float32Array(0); pre = []; recent = []; held = false; },
    set guard(on) { const was = reads; reads = on === true; if (reads !== was) { age = 0; begins = false; } if (was && !reads) tail = GUARD_TAIL / 20; if (reads) tail = 0; },
    // A piece turned out to be its own voice: that loud it is here.
    echoed(loud) { own = Math.max(own, loud || 0); known = Math.max(known, OWN_FRAMES); },
    get speaking() { return Boolean(talk) && talk.phase === 'speaking'; },
    get open() { return Boolean(talk); },
    get level() { return level; },
    // What was said until now, and how far into it somebody spoke.
    get audio() { return talk ? join(talk.frames) : new Float32Array(0); },
    since(sample) { return talk ? join(talk.frames.slice(Math.floor(sample / FRAME))) : new Float32Array(0); },
    get quietFor() { return talk ? ms(talk.quiet) : 0; },
    get voiceEnd() { return talk ? talk.last * FRAME : 0; },
    get length() { return talk ? ms(talk.frames.length) : 0; },
  };
}
