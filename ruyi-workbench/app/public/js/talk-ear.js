'use strict';
// Live talk (4.0): the open microphone. It turns sound into sentences (talk-gate.js) and asks for their words while they are spoken: the sentence so far is
// heard again and again, each time as a whole, as often as the recognizer can bear (three times as long as it took is the pause). A model that hears whole
// clips was better here than one that hears live: the live one never heard a lone "停".
//
//   hear(wav, { last }) → the words. last: the sentence has ended. partial: false when each hearing goes out to a service: then only ended sentences are heard
//   on.start(one)                       somebody began
//   on.words(one, text, { settled })    what one can read by now. settled: all that was said so far is in it, and there is a short silence
//   on.sound(one, samples)              what was said since the last time, 16 kHz (js/talk-line.js)
//   on.slow(yes)                        the words do not come: the component is being started again, that takes up to a quarter of a minute
//   on.pause(one), on.back(one)         the sentence looks finished; it goes on
//   on.end(one, text)                   finished, with its words. '' when nothing was understood
//   on.nothing(one)                     it was no word
//   on.held(one)                        the microphone was taken into the hand while this one had just begun
//   on.lost(error)                      the microphone or the recognizer is gone
//   on.deaf(one)                        the recognizer of this computer does not answer, or not in time: nobody knows what was said. Once for each sentence
// one: { id, at } and whatever the listener writes on it in on.start. goesOn: the one before, when this is the rest of a sentence that was too long for one piece.
// echoed(one): that was the voice of Ruyi. mute(): the microphone is closed, the sentences that have ended still get their words. shut(): all of it is over.
import { written } from './talk-words.js';
import { resampleTo16k, wavBlobFromPcm } from './composer-voice.js';
import { TALK_RATE, createTalkGate } from './talk-gate.js';

const LULL_MS = 200, FIRST_MS = 400, AGAIN_MS = 500, FAILS = 3, JUST_MS = 900, DEAF_MS = 2500;      // it answers in 0.1 to 0.4 s

export function createTalkEar({ hear, on, slowMs = 2500, partial = true, media = globalThis.navigator?.mediaDevices, Context = globalThis.AudioContext, now = () => performance.now(), wait = setTimeout }) {
  const gate = createTalkGate();
  let stream = null, context = null, source = null, processor = null, opening = null, opened = 0, age = 0, count = 0, one = null, took = 0, asked = 0, busy = false, fails = 0;
  const ended = [];   // sentences whose words have not come yet, in order

  // The sound of the loudspeakers is taken out by the browser; 'all' is every program, where the browser can do that.
  const wish = { audio: { channelCount: 1, echoCancellation: { ideal: 'all' }, noiseSuppression: true, autoGainControl: true } };
  // still(): is it wanted yet? The browser may refuse the first wish, and then it is asked a second time.
  async function open(still = () => true) {
    if (stream) return;
    opening ||= (async () => {
      const mine = opened += 1; let got;
      try { got = await media.getUserMedia(wish); }
      catch (error) { if (mine !== opened || !still()) return; if (error?.name !== 'TypeError' && error?.name !== 'OverconstrainedError') throw error; got = await media.getUserMedia({ audio: { ...wish.audio, echoCancellation: true } }); }
      if (mine !== opened || !still()) { for (const track of got.getTracks()) track.stop(); return; }   // shut again meanwhile
      stream = got;
      try { await attach(got); } catch (error) { if (stream === got) mute(); throw error; }
    })();
    const mine = opening;
    try { await mine; } finally { if (opening === mine) opening = null; }
  }
  async function attach(got) {
    const mine = context = new Context(); source = context.createMediaStreamSource(stream); processor = context.createScriptProcessor(2048, 1, 1);
    processor.onaudioprocess = event => take(resampleTo16k(event.inputBuffer.getChannelData(0), mine.sampleRate));
    source.connect(processor); processor.connect(context.destination);
    // After a reload some browsers give no sound before somebody has touched the page. Then nobody listens, and that is said.
    if (mine.state === 'suspended') await Promise.race([mine.resume(), new Promise(done => setTimeout(done, 800))]);
    if (stream !== got) return;                       // closed meanwhile
    if (mine.state === 'suspended') throw Object.assign(new Error('the page has not been touched'), { name: 'NeedsPress' });
    for (const track of got.getAudioTracks()) track.addEventListener('ended', () => { if (stream === got) lose(Object.assign(new Error('the microphone is gone'), { name: 'NotFoundError' })); });
  }
  function mute() {
    opening = null; opened += 1;
    for (const track of stream?.getTracks() || []) track.stop();
    try { processor?.disconnect(); source?.disconnect(); void context?.close(); } catch { /* it has gone already */ }
    if (processor) processor.onaudioprocess = null;
    stream = context = source = processor = null; gate.reset(); one = null;
  }
  function shut() { mute(); age += 1; ended.length = 0; fails = 0; busy = false; }
  function lose(error) { shut(); on.lost?.(error); }

  function take(samples) { if (stream) react(gate.feed(samples)); }
  function react(events) {
    for (const event of events) {
      if (one && event.type === 'end') pass(event.audio);
      if (event.type === 'start') { one = { id: count += 1, at: Date.now(), covered: 0, settled: 0, tried: 0, text: '', passed: 0, near: event.near === true, late: event.late || '', goesOn: event.goesOn ? ended.at(-1) || null : null }; asked = now(); on.start?.(one); }
      else if (!one) continue;
      else if (event.type === 'pause') on.pause?.(one);
      else if (event.type === 'back') on.back?.(one);
      else if (event.type === 'nothing') { const was = one; one = null; was.gone = true; on.nothing?.(was); }
      else if (event.type === 'end') { Object.assign(one, { audio: event.audio, voiceEnd: event.voiceEnd, loud: event.loud, above: event.above, asLoud: event.asLoud, alone: event.alone, guard: event.guard, cut: event.cut, again: event.trimmed === true });       // again: heard once more, without the talk of somebody else behind it
        ended.push(one); one = null; }
    }
    if (one) { pass(null); if (one.text && one.settled < one.covered && lull() && gate.voiceEnd <= one.covered) words(one, true); }
    void work();
  }
  // What has come since the last time; at the end of a sentence from its whole sound.
  function pass(all) { const more = all ? all.subarray(one.passed) : gate.since(one.passed); if (more.length) { one.passed += more.length; on.sound?.(one, more); } }
  const lull = () => gate.quietFor >= LULL_MS;
  // Heard while the last syllable was still fading: when the short silence has come and nothing was added, the same words are settled. A "stop" does not wait for the end.
  function words(mine, settled) { if (settled) mine.settled = mine.covered; on.words?.(mine, mine.text, { settled }); }
  // Something to hear in the sentence that is being spoken: a short silence after new words, or it has gone on for a while.
  const due = () => partial && one && gate.voiceEnd > Math.max(one.covered, one.tried) && (lull() || gate.length >= FIRST_MS && now() - asked >= Math.max(AGAIN_MS, took * 3));

  // One question at a time: first the sentences that have ended, then the one that is being spoken.
  async function work() {
    if (busy) return;
    const first = ended[0];
    if (first && first.covered >= first.voiceEnd && !first.again) { ended.shift(); finish(first); return void work(); }
    const mine = first || (due() ? one : null);
    if (!mine) return;
    const upTo = first ? first.voiceEnd : gate.voiceEnd, audio = first ? first.audio : gate.audio;
    busy = true; asked = now();
    const began = now(), life = age, deaf = () => { if (partial && life === age && !mine.unheard) { mine.unheard = true; on.deaf?.(mine); } }, late = wait(deaf, DEAF_MS);
    let slow = false; const clock = partial && setTimeout(() => { slow = true; on.slow?.(true); }, slowMs);
    try {
      const text = written(String(await hear(wavBlobFromPcm(audio, TALK_RATE), { last: Boolean(first), one: mine }) || '').trim());
      if (life !== age) { if (text) on.late?.(mine, text); return; }        // shut meanwhile: this had been sent already
      took = now() - began; fails = 0;
      mine.covered = upTo; mine.text = text; if (first) mine.again = false;
      if (!first && !mine.gone) words(mine, mine === one ? lull() && gate.voiceEnd <= upTo : upTo >= mine.voiceEnd);
    } catch (error) {
      if (life !== age) return;
      deaf();
      if (first) { ended.shift(); on.end?.(first, '', error); }
      else mine.tried = upTo;            // not heard: at the end it is asked for again
      if ((fails += 1) >= FAILS) return void lose(error);
    } finally { clearTimeout(late); clearTimeout(clock); if (slow) on.slow?.(false); if (life === age) busy = false; }
    void work();
  }
  function finish(was) { on.end?.(was, was.text); }

  return {
    open, shut, mute,
    // The key is down: from here to release() is one sentence, whatever pauses are in it.
    // What had just begun belongs to it; what has been going on for longer (a radio, somebody else) does not.
    hold() { if (one && (gate.length > JUST_MS || one.late)) react(gate.release()); react(gate.hold()); if (one) on.held?.(one); },
    release() { react(gate.release()); },
    set guard(yes) { gate.guard = yes; }, set apart(yes) { gate.apart = yes; },
    echoed(was) { gate.echoed(was.loud); }, spoke(was) { gate.spoke(was.loud, was.sure === true, was.guard === true); },
    get on() { return Boolean(stream); },
    get speaking() { return gate.open; },
    get level() { return gate.level; },
  };
}
