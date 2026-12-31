'use strict';
// Live talk (4.0): is somebody speaking, and has the sentence ended? Only loudness, on the page, in samples of 16 kHz: it tells the time by the sound itself,
// so a page in the background goes on. No model: a small one for the end of a sentence was tried and was not good enough. Held by unit/talk-gate.test.js.
//
//   start   somebody began
//   pause   half a second: the sentence looks finished. Nothing has been handed over
//   back    spoken on within the second half: it is the same sentence
//   end     a second of silence, or release(), or too long for one piece (cut)
//   nothing a knock on the table: too short to be a word
export const TALK_RATE = 16000;
const FRAME = 320;                                    // 20 ms
const LOUD = 0.010, ABOVE = 3.2, STAY = 0.55;         // at least this loud, so many times the noise of the room, and so much of it to go on
const ONSET_MS = 100, ONSET_WINDOW = 180, GUARD_ONSET_MS = 160, GUARD = 1.8;   // guard: Ruyi is reading aloud, and some of it comes back through the microphone
const PRE_MS = 300, WORD_MS = 120;

export function createTalkGate({ pauseMs = 500, endMs = 1000, maxMs = 50000 } = {}) {
  let left = new Float32Array(0), pre = [], recent = [], floor = 0.004, talk = null, held = false, guard = false, level = 0;
  const ms = frames => frames * 20;
  const begin = () => { talk = { frames: pre.slice(-Math.ceil(PRE_MS / 20) - recent.length), voiced: 0, quiet: 0, phase: 'speaking', last: 0 }; talk.last = talk.frames.length; pre = []; };

  function frame(samples, out) {
    let sum = 0;
    for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
    level = Math.sqrt(sum / samples.length);
    const loud = Math.max(LOUD, floor * ABOVE) * (guard ? GUARD : 1), voice = level >= (talk ? loud * STAY : loud);
    // The room: down at once, up slowly, and slower still while somebody speaks. A fan that was switched on is the room after some seconds.
    floor += (level - floor) * (level < floor ? 0.3 : talk && voice ? 0.0008 : 0.02);
    if (!talk) {
      pre.push(samples); if (pre.length > 40) pre.shift();
      recent.push(voice); if (recent.length > ONSET_WINDOW / 20) recent.shift();
      if (!held && ms(recent.filter(Boolean).length) < (guard ? GUARD_ONSET_MS : ONSET_MS)) return;
      begin(); talk.voiced = recent.filter(Boolean).length; recent = []; out.push({ type: 'start' });
      return;
    }
    talk.frames.push(samples);
    if (voice) {
      talk.voiced += 1; talk.last = talk.frames.length; talk.quiet = 0;
      if (talk.phase === 'paused') { talk.phase = 'speaking'; out.push({ type: 'back' }); }
    } else talk.quiet += 1;
    if (!held && talk.phase === 'speaking' && ms(talk.quiet) >= pauseMs) { talk.phase = 'paused'; out.push({ type: 'pause' }); }
    if (!held && ms(talk.quiet) >= endMs) finish(out);
    else if (ms(talk.frames.length) >= maxMs) { finish(out, true); begin(); out.push({ type: 'start', goesOn: true }); }   // somebody is still speaking
  }
  function finish(out, cut = false) {
    const was = talk; talk = null; recent = []; pre = [];
    out.push(ms(was.voiced) < WORD_MS ? { type: 'nothing' } : { type: 'end', audio: join(was.frames), voiceEnd: was.last * FRAME, cut });
  }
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
    set guard(on) { guard = on === true; },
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
