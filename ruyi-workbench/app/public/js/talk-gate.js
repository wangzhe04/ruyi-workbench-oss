'use strict';
// Live talk (4.0): is somebody speaking, and has the sentence ended? Only loudness, on the page, in samples of 16 kHz: it tells the time by the sound itself,
// so a page in the background goes on. No model: a small one for the end of a sentence was tried and was not good enough. Held by unit/talk-gate.test.js.
//
//   start   somebody began
//   pause   half a second: the sentence looks finished. Nothing has been handed over
//   back    spoken on within the second half: it is the same sentence
//   end     a second of silence, or release(), or too long for one piece (cut). above: so many times as loud as its own voice was, when it was reading aloud; 0: not known.
//           asLoud: and about as loud as the person is. Otherwise it may be its own voice, turned up.
//           alone: nothing came back in three seconds of reading (headphones), and this was as loud as the person is
//   nothing a knock on the table: too short to be a word
export const TALK_RATE = 16000;
const FRAME = 320;                                    // 20 ms
const LOUD = 0.006, ABOVE = 3.2, STAY = 0.55;         // at least this loud, so many times the noise of the room, and so much of it to go on
const ONSET_MS = 100, ONSET_WINDOW = 180, ONSET_RUN = 80;
const GAP_FRAMES = 100;                               // two seconds: whoever speaks leaves a gap in them, and a fan or music that was switched on does not
// guard: Ruyi is reading aloud, and some of it comes back through the microphone. How loud that is here is learned from what was the beginning of nothing, GUARD_WINDOW ago:
// the syllables of somebody who begins do not lift their own bar. Whoever is OWN times as loud is somebody, and so is, always, whoever is nearly (REACH) as loud as the person
// was before: a voice that comes back that loud cuts itself two times, and from then on only words silence it (js/talk.js), but nobody has to shout.
// The very first time nothing is known: what can be heard within SOON_MS is its own voice, and until AT_ONCE_MS only somebody OWN_NEW times as loud is somebody, or LIKE
// times as loud as the person. That is a guess. A voice that reads goes on reading: when there is silence for LATE_MS, it was somebody with headphones on, and the sentence
// comes after all, only late (late). When nothing has come back in SILENT_FRAMES, nothing will, and there is no first time any more.
// Spoken words have gaps, so it counts what was loud within GUARD_WINDOW, GUARD_RUN of it in one piece: the keys of a keyboard never are.
// A word that is missed is worse than a pause in the reading. Measured with three voices and 63 short words and sentences: all of them begin while the echo is 15 dB or more below
// the person, 9 of 10 at 10 dB, a quarter at 5 dB; half of them within 0.2 seconds, nine of ten within a third of a second.
const GUARD_LOUD = 0.010, OWN = 2.3, OWN_NEW = 3.5, GUARD_ONSET_MS = 140, GUARD_WINDOW = 400, GUARD_RUN = 80, GUARD_TAIL = 400, OWN_FRAMES = 50, SOON_MS = 800, AT_ONCE_MS = 1400, LATE_MS = 900, GUESS_MS = 6000, SILENT_FRAMES = 150, SURE_FRAMES = 120, LIKE = 0.5, REACH = 0.8;
const PRE_MS = 700, GUARD_PRE_MS = 100, WORD_MS = 120, GOES_ON_MS = 80;      // so much in one piece goes on with a sentence: a key that is pressed does not

const NEAR = 2.5, NEAR_AFTER_MS = 400, NEAR_PRE_MS = 600, NEAR_LEAST = 1.3, STRANGER = 0.35, ALONE_MS = 1200;      // the person against the talk in the room

export function createTalkGate({ pauseMs = 500, endMs = 1000, maxMs = 50000 } = {}) {
  let left = new Float32Array(0), pre = [], recent = [], floor = 0.004, talk = null, held = false, sounds = false, tail = 0, own = 0, known = 0, age = 0, begins = false, guess = 0, lately = 0, late = '', read = 0, level = 0, gaps = [], a = 0, b = 0, apart = false, person = 0, lasts = [];
  const ms = frames => frames * 20;
  // What came just before is part of it: the first word is often the softest, and it is the name.
  const begin = (before = PRE_MS / 20 + recent.length) => { const frames = pre.slice(-before); talk = { frames, lead: Math.max(0, frames.length - recent.length), voiced: 0, sum: 0, least: 0, jump: 0, strong: 0, strongs: 0, up: 0, lastStrong: 0, soft: 0, run: 0, quiet: 0, phase: 'speaking', last: 0 }; talk.last = talk.lastStrong = talk.frames.length; pre = []; };

  const levelOf = samples => { let sum = 0; for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i]; return Math.sqrt(sum / samples.length); };
  function frame(samples, out) {
    level = levelOf(samples);
    const guard = (sounds || tail > 0) && !held, loud = Math.max(guard ? GUARD_LOUD : LOUD, floor * ABOVE, guard ? itself() : 0), voice = level >= (talk ? Math.max(loud * STAY, talk.least) : loud); if (tail > 0) tail -= 1;
    // The room: down at once, up slowly, and slower still while somebody speaks: a first syllable must not lift the bar for the second. A fan that was switched on is the
    // room after some seconds.
    gaps.push((level + a + b) / 3); b = a; a = level; if (gaps.length > GAP_FRAMES) { gaps.shift(); if (!guard) floor = Math.max(floor, Math.min(...gaps)); }
    if (!guard || level < floor) floor += (level - floor) * (level < floor ? 0.3 : talk && voice ? 0.0008 : voice ? 0.002 : 0.02);
    if (!talk) {
      // The very first time nothing is known yet. What can be heard at once when it begins to read is its own voice, and nobody's beginning; much louder than that is somebody.
      const audible = level > Math.max(LOUD, floor * 2);
      age += 20; if (sounds) read += 1; if (sounds && !known && read < SILENT_FRAMES && age <= SOON_MS && audible && !begins) { begins = true; guess = 20; }
      const mine = sounds && begins && known < OWN_FRAMES && !voice; if (mine) learn(level);
      if (begins && age >= AT_ONCE_MS) known = Math.max(known, OWN_FRAMES);
      pre.push(samples); while (pre.length > (guess ? GUESS_MS / 20 : 50)) pre.shift();
      if (guess) { lately = audible ? 0 : lately + 20; if (lately >= LATE_MS) late = 'sure'; else if ((guess += 20) >= GUESS_MS) guess = 0; }
      if (late) { const how = late; late = ''; if (comesLate(out, how)) return; }
      recent.push({ voice: voice && !mine, level, reads: sounds && !mine }); while (recent.length > (guard ? GUARD_WINDOW : ONSET_WINDOW) / 20) { const was = recent.shift(); if (was.reads) learn(was.level); }
      const voiced = recent.filter(one => one.voice).length;
      if (!held && (ms(voiced) < (guard ? GUARD_ONSET_MS : ONSET_MS) || ms(longest(recent)) < (guard ? GUARD_RUN : ONSET_RUN))) return;
      // Just before the first loud sound there is its own voice, softly, and the recognizer hears that, too: 合计停 is no 停. So little of it is taken along.
      begin(guard && !held ? recent.length - recent.findIndex(one => one.voice) + GUARD_PRE_MS / 20 : undefined); Object.assign(talk, { voiced, sum: recent.reduce((all, one) => all + (one.voice ? one.level : 0), 0), guard, own: guard && known >= SURE_FRAMES ? own : 0, alone: guard && !known && read >= SILENT_FRAMES }); recent = []; guess = 0; out.push({ type: 'start' });
      return;
    }
    talk.frames.push(samples);
    // Somebody else is talking in the room, and the person speaks into it, much louder: that is a sentence of its own, and it ends when only the other one goes on. Without
    // the name only when what is going on is far softer than the person was before.
    if (!held && ms(talk.voiced) >= NEAR_AFTER_MS && (apart || talk.sum / talk.voiced < person * STRANGER)) {
      const mean = talk.sum / talk.voiced; talk.jump = level >= Math.max(mean * NEAR, apart ? 0 : person * LIKE) ? talk.jump + 1 : Math.max(0, talk.jump - 0.5);
      if (ms(talk.jump) >= ONSET_MS) { const last = talk.frames.slice(-Math.ceil(NEAR_PRE_MS / 20)); finish(out); pre = last; begin(last.length); Object.assign(talk, { voiced: ONSET_MS / 20, sum: level * ONSET_MS / 20, least: mean * NEAR_LEAST }); out.push({ type: 'start', near: true }); return; }
    }
    // And the other way round: somebody far softer talks on behind the sentence of the person. For ALONE_MS nothing was as loud as the person, and there is talk: then the sentence
    // ended there, and it is heard once more without what came behind it (trimmed). That is the next piece: perhaps it was the person after all, in a low voice, and the words tell.
    // A voice that falls at the end is not meant: silence follows it.
    if (!held) {
      const mine = Math.min(talk.strongs ? talk.strong / talk.strongs : person ? Infinity : 0, person ? person * 1.5 : Infinity); talk.up = level >= mine * STRANGER ? talk.up + 1 : 0;
      if (talk.up) { talk.strong += level; talk.strongs += 1; } else if (voice) talk.soft += 1;
      if (talk.up >= 3) { talk.lastStrong = talk.frames.length; talk.soft = 0; }
      if (ms(talk.strongs) >= (person ? ONSET_MS : NEAR_AFTER_MS) && ms(talk.frames.length - talk.lastStrong) >= ALONE_MS && ms(talk.soft) >= ALONE_MS / 3 && ms(talk.quiet) < 200) {
        const end = talk.lastStrong, { soft, guard: over } = talk, behind = talk.frames.slice(end), mean = behind.reduce((all, one) => all + levelOf(one), 0) / behind.length;
        talk.frames = talk.frames.slice(0, end + 10); talk.last = end; talk.trimmed = true; finish(out); pre = behind; begin(behind.length); Object.assign(talk, { voiced: soft, sum: soft * mean, guard: over }); out.push({ type: 'start' }); return;
      }
    }
    if (voice) { talk.sum += apart && talk.voiced ? Math.min(level, NEAR * talk.sum / talk.voiced) : level; talk.voiced += 1; }
    talk.run = voice ? talk.run + 1 : 0;
    if (ms(talk.run) >= GOES_ON_MS) {
      talk.last = talk.frames.length; talk.quiet = 0;
      if (talk.phase === 'paused') { talk.phase = 'speaking'; out.push({ type: 'back' }); }
    } else talk.quiet += 1;
    if (!held && talk.phase === 'speaking' && ms(talk.quiet) >= pauseMs) { talk.phase = 'paused'; out.push({ type: 'pause' }); }
    if (!held && ms(talk.quiet) >= endMs && !talk.run) finish(out);      // a word that has just begun still belongs to it
    else if (ms(talk.frames.length) >= maxMs) { finish(out, true); begin(); out.push({ type: 'start', goesOn: true }); }   // somebody is still speaking
  }
  // What was taken for its own voice was somebody: sure, when it went silent while the reading went on. perhaps, when the reading has come to its end (late).
  function comesLate(out, how) {
    const from = Math.max(0, pre.length - Math.ceil((guess + 200) / 20)), frames = pre.slice(from), levels = frames.map(levelOf), least = Math.max(LOUD, floor * 2, own * 0.35), heard = levels.filter(one => one > least);
    guess = own = known = 0; begins = false; recent = []; if (ms(heard.length) < WORD_MS || ms(longest(levels.map(one => ({ voice: one > least })))) < GUARD_RUN) return false;      // keys, as above
    begin(frames.length); const last = levels.findLastIndex(one => one > least) + 1;
    Object.assign(talk, { voiced: heard.length, sum: heard.reduce((all, one) => all + one, 0), last, quiet: frames.length - last, guard: true, strong: heard.reduce((all, one) => all + one, 0), strongs: heard.length, lastStrong: last }); out.push({ type: 'start', late: how });
    return true;
  }
  function finish(out, cut = false) {
    const was = talk; talk = null; recent = []; pre = [];
    const loud = was.sum / Math.max(1, was.voiced), word = ms(was.voiced) >= WORD_MS, alone = was.alone === true && person > 0 && loud >= person * LIKE;
    out.push(!word ? { type: 'nothing' } : { type: 'end', audio: join(was.frames), voiceEnd: was.last * FRAME, loud, above: was.own ? loud / was.own : 0, asLoud: loud >= person * REACH, alone, guard: was.guard === true, trimmed: was.trimmed === true, cut });
  }
  // Its own voice: the middle of what can be heard of it. The pauses between its sentences are not in it; without a sound for some seconds it is forgotten slowly.
  // In the first second softer sounds count, too: one loud syllable at the beginning would otherwise stand for all of it.
  function learn(was) {
    const isNew = known < OWN_FRAMES;
    if (was > Math.max(own * (isNew ? 0.2 : 0.35), floor * 2)) { own += (was - own) * (isNew ? Math.max(0.1, 1 / (known + 1)) : 0.02); known += 1; } else if (!isNew) own *= 0.997;
  }
  // How loud somebody has to be while it reads, as far as its own voice is concerned.
  const itself = () => (known >= OWN_FRAMES ? Math.min(own * OWN, person ? Math.min(person, ...lasts) * REACH : Infinity) : Math.min(begins && known < 8 ? Infinity : own * OWN_NEW, begins && person ? person * LIKE : Infinity));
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
    // What was heard until now and nobody knows yet whose voice it was is a piece of its own, and the words tell.
    hold() { const out = []; if (guess && comesLate(out, 'perhaps')) finish(out); held = true; late = ''; guess = 0; return out; },
    release() { held = false; const out = []; if (talk) finish(out); return out; },
    reset() { tail = 0; if (guess) own = known = 0; guess = 0; begins = false; late = ''; talk = null; left = new Float32Array(0); pre = []; recent = []; held = false; },
    // 'soon': it was asked for and is not heard yet, that can take a second; whoever speaks now is no echo. true: now it sounds. Said again for each of its sentences.
    set guard(on) {
      const was = sounds; sounds = on === true; if (sounds) tail = 0; if (sounds === was) return;
      age = 0; if (was) tail = GUARD_TAIL / 20;
      if (guess && !sounds) late = lately >= LATE_MS / 2 ? 'sure' : 'perhaps';        // it has come to its end, and it is still a guess: then the words tell
      if (!late) begins = false;
    },
    // Only the name is listened for: whoever is much louder than the talk in the room begins a sentence of its own.
    set apart(on) { apart = on === true; },
    // That was the person, the words said so: that loud the person is. Not a cough, and not somebody else. Who comes closer or goes away is known after two or three sentences;
    // much softer and without the name (sure) it was perhaps somebody else all the same. Over its own voice (over) it is measured only as long as nothing better is known.
    // One loud sentence does not lift the bar for the next stop: the softest of the last three counts for that (lasts).
    spoke(loud, sure, over) { if (!(loud > 0) || over && person) return; if (sure || loud > person * LIKE) { lasts.push(loud); if (lasts.length > 3) lasts.shift(); } person = person ? person + (loud - person) * (loud > person ? 0.3 : sure || loud > person * LIKE ? 0.5 : 0.1) : loud; },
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
    get length() { return talk ? ms(talk.frames.length - talk.lead) : 0; },
  };
}
