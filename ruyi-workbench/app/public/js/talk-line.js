'use strict';
// Live talk (4.0): the page's end of the line to a service that answers at once (13cf), and its voice. The sound of a sentence goes out piece by piece while
// it is spoken, and only of a sentence that is for Ruyi (js/talk.js). The line is opened with the first one and shut by the server after a while of quiet.
//
//   begin(), feed(samples), finish(), drop()       one sentence. finish may come half a second after the last word: cancel() takes it back when it goes on
//   turn                                           every finish has a number, and so has what comes back for it. What belongs to an older one is not heard any more
//   on.call({ id, name, what })                    a tool. answer(id, became) says what became of it
//   on.words(text)                                 what it says, so far. on.over()  it has said it
//   on.unfounded(why, read)                        it said that something is done, or handed over, and that is not so: it was cut off. read: after it had looked at the record
//   on.trouble(code, message)                      no answer will come: the sentence goes the usual way
//   saying()                                       what it said last, for whoever has to tell its voice from that of the person
import { TALK_RATE } from './talk-gate.js';

const VOICE_RATE = 24000, PIECE = TALK_RATE / 5, SAID_MAX = 12;

// Sound that comes in pieces, played without a gap. hush() is silence at once; the pieces that were not heard yet are in its mark.
export function createTalkVoice({ Context = globalThis.AudioContext, changed = () => {} } = {}) {
  let context = null, until = 0, playing = [], held = null, expected = false;
  const settle = () => { if (!playing.length && until) { until = 0; changed(false); } };
  function play(samples) {
    if (!samples.length) return;
    if (held) { held.push(samples); return; }            // somebody speaks: it waits
    context ||= new Context(); if (context.state === 'suspended') void context.resume();
    const buffer = context.createBuffer(1, samples.length, VOICE_RATE); buffer.copyToChannel(samples, 0);
    const source = context.createBufferSource(); source.buffer = buffer; source.connect(context.destination);
    const at = Math.max(until, context.currentTime + 0.04), piece = { source, samples, at };
    if (!until) changed(true);
    until = at + samples.length / VOICE_RATE; playing.push(piece); source.onended = () => { playing = playing.filter(one => one !== piece); settle(); }; source.start(at);
  }
  return {
    play,
    playing: () => playing.length > 0,
    expect(more) { expected = more; },
    hush() {
      const left = playing.map(piece => piece.samples), was = left.length > 0 || expected && !held;
      if (!was) return null;
      for (const { source } of playing) { source.onended = null; try { source.stop(); } catch { /* it has not begun */ } }
      playing = []; held = held || []; held.unshift(...left); if (until) { until = 0; changed(false); }
      return { held };
    },
    // Nobody spoke to it after all.
    resume() { const pieces = held || []; held = null; for (const piece of pieces) play(piece); },
    // What was held is not said any more; what comes from now on is.
    clear() { held = null; },
  };
}

const bytesOf = samples => { const out = new DataView(new ArrayBuffer(samples.length * 2)); samples.forEach((value, i) => out.setInt16(i * 2, Math.max(-1, Math.min(1, value)) * 32767, true)); return out.buffer; };
function samplesOf(base64) { const raw = atob(base64), data = new DataView(new ArrayBuffer(raw.length)); for (let i = 0; i < raw.length; i += 1) data.setUint8(i, raw.charCodeAt(i)); return Float32Array.from({ length: raw.length >> 1 }, (_, i) => data.getInt16(i * 2, true) / 32768); }

// open(history, onEvent) → a promise that ends with the line. sound(line, bytes), act(line, act, more): requests.
export function createTalkLine({ open, sound, act, voice, on, aloud = () => true }) {
  let giveUp = () => {}, id = '', opening = null, chain = Promise.resolve(), rest = [], size = 0, words = '', closed = true, muzzled = false, turns = 0, current = -1;
  const said = [];                                       // for a line that is opened again
  const remember = (who, text) => { if (text) { said.push({ who, text }); if (said.length > SAID_MAX) said.shift(); } };
  function lost(code, message) { const was = !closed; voice.expect(false); id = ''; closed = true; opening = null; rest = []; size = 0; chain = Promise.resolve(); if (was) on.trouble(code, message); }   // what hangs on this line does not hold up the next one

  function heard(event) {
    if (event.type === 'line') { id = event.id; return; }
    if (event.type === 'answer') { muzzled = current < 0 || event.turn !== current; if (!muzzled) { words = ''; voice.clear(); voice.expect(true); } return; }
    if (event.type === 'sound') { if (!muzzled && event.audio) { on.progress?.(); if (aloud()) voice.play(samplesOf(event.audio)); } return; }
    if (event.type === 'words') { if (!muzzled && event.text) { words += event.text; on.words(words); } return; }
    if (event.type === 'over') { if (muzzled) return; if (!event.cancelled) remember('ruyi', words); if (event.more) return; voice.expect(false); if (!event.cancelled) on.over(words); return; }   // more: it has asked for something, and speaks on when it has heard what became of it
    if (event.type === 'heard') { remember('you', event.text); return; }
    if (event.type === 'call') { if (event.turn === current) on.call(event); return; }
    if (event.type === 'unfounded') { if (muzzled) return; muzzled = true; voice.expect(false); voice.hush(); voice.clear(); on.unfounded(event.why, event.read === true); return; }
    if (event.type === 'wrong' && !event.ignored) {
      voice.hush(); voice.clear();
      if (id) end(id);
      lost(event.code || 'failed', event.message || '');
    }
    if (event.type === 'shut') lost(event.code || event.why, event.message || '');
  }
  function connect() {
    if (!closed) return opening;
    closed = false;
    let ready; opening = new Promise(done => { ready = done; }); giveUp = () => ready(false);
    const mine = opening;
    open([...said], event => { if (opening !== mine) { if (event.type === 'line') end(event.id); return; } heard(event); if (id) ready(true); })
      .then(() => { ready(false); if (opening === mine) lost('ended', ''); }, error => { ready(false); if (opening === mine) lost(error?.code || 'open', error); });
    return opening;
  }
  const end = line => { void Promise.resolve(act(line, 'shut')).catch(() => {}); };
  // In order, one after the other: sound that overtakes sound is noise.
  const next = work => { const mine = opening; chain = chain.then(async () => { if (!await mine || opening !== mine || !id) return; await work(id); }).catch(error => { if (opening === mine) lost(error?.code || 'send', error); }); return chain; };
  function push(all) {
    if (!size || !all && size < PIECE) return;
    const whole = new Float32Array(size); let at = 0; for (const part of rest) { whole.set(part, at); at += part.length; }
    rest = []; size = 0; next(line => sound(line, bytesOf(whole)));
  }
  return {
    begin(goesOn = false) { connect(); if (!goesOn) { rest = []; size = 0; } next(line => act(line, 'begin')); },
    feed(samples) { if (closed) return; rest.push(samples); size += samples.length; push(false); },
    finish() { if (closed) return false; push(true); const turn = current = turns += 1; muzzled = true; next(line => act(line, 'finish', { turn })); return true; },
    drop() { rest = []; size = 0; if (!closed) next(line => act(line, 'drop')); },
    // It is silent, and what it was saying is not needed any more.
    cancel() { current = -1; muzzled = true; voice.expect(false); voice.hush(); voice.clear(); if (!closed) next(line => act(line, 'cancel')); },
    answer(call, became) { if (!closed) next(line => act(line, 'result', { id: call, became })); },
    // At once: what still waits to be sent is not sent any more, and a line that was only being opened is shut as soon as it has a name.
    shut() {
      voice.expect(false); voice.hush(); voice.clear(); if (closed) return;
      const was = id; closed = true; opening = null; id = ''; rest = []; size = 0; current = -1; muzzled = true; giveUp(); chain = Promise.resolve(); if (was) end(was);
    },
    voice,
    saying: () => [said.filter(one => one.who === 'ruyi').at(-1)?.text, words].filter(Boolean).join(' '),
    get on() { return !closed; },
    idle: () => chain,
  };
}
