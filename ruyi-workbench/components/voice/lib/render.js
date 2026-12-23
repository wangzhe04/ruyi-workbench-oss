'use strict';
// One script to sound with times. Every time in here is in milliseconds. A line begins PAD_IN before its first sound and
// ends PAD_OUT after its last one, so a single line can be laid on a timeline without a click or a cut breath.
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const path = require('node:path');
const { parseWav, problem } = require('./speech');
const { script, speakable } = require('./text');
const audio = require('./audio');
const mouth = require('./mouth');

const PAD_IN = 60, PAD_OUT = 120, PAUSE = 400, SILENT_LINE = 600, MAX_MS = 20 * 60000;
// The longest silence a voice may keep inside a line, by the mark that asks for it. The voices of Windows stop up to
// 0.7 s after each sentence, which sounds like a list being read out. A line ending of its own is what pauseAfterMs is for.
const REST = [[/…|\.{3}|—|——/, 520], [/[.!?。！？]/, 380], [/[;:；：\n]/, 280], [/[,，、]/, 200]];
const restFor = (between, rate) => (REST.find(([mark]) => mark.test(between))?.[1] ?? 140) / Math.max(0.7, rate);

function wordsOf(sound, spoken, line, run) {
  const out = [];
  for (const event of sound.words) {
    const from = spoken.where(event.from), to = Math.min(run.to, spoken.where(event.from + event.length));
    if (to <= from) continue;
    const last = out[out.length - 1];
    // A number is reported once per spoken part, each time with the whole number. `part` is where its last part begins.
    if (last && from < last.to) { last.to = Math.max(last.to, to); last.part = event.at; continue; }
    out.push({ at: event.at, from, to });
  }
  return out;
}
// A word ends where the next one starts or where the mouth comes to rest.
function close(words, sound, level, endMs) {
  const rests = sound.mouth.length ? sound.mouth.filter(e => e.shape === 0).map(e => e.at) : audio.quietParts(level, 80).map(([from]) => from);
  for (const [i, word] of words.entries()) {
    const next = words[i + 1]?.at ?? endMs, rest = rests.find(ms => ms > (word.part ?? word.at) + 20 && ms < next);
    word.end = Math.max(word.at + 1, rest ?? next);
  }
}

// What one voice says for one run, as Windows returns it.
async function hear(speech, line, run, voice, folder, signal) {
  const spoken = script(line, run, voice.route), file = path.join(folder, 'part-' + crypto.randomBytes(4).toString('hex') + '.wav');
  // The voices that come with Windows speak at 16 kHz. Windows would raise that with audible mirror tones, so it is done
  // here. Voices of other makers may be better than that and are asked for 48 kHz.
  const native = /MSTTS_V110_|TTS_MS_.*_11\.0$/i.test(voice.id) || voice.route === 'winrt';
  try {
    const answer = await speech.speak({ voice: voice.id, text: spoken.text, markup: spoken.markup, rate: spoken.rate, speed: line.rate, semitones: spoken.semitones, format: native ? 18 : 38, file }, { signal });
    const sound = parseWav(await fsp.readFile(file));
    if (Array.isArray(answer.cues)) sound.words = answer.cues.map(([at, from, last]) => ({ at, from, length: Math.max(1, last - from + 1) }));
    return { ...sound, words: wordsOf(sound, spoken, line, run), total: sound.samples.length / sound.rate * 1000 };
  } finally { await fsp.rm(file, { force: true }).catch(() => {}); }
}
// The mouth of one voice on the clock of another that says the same words. Between two word starts both run evenly.
function lend(from, to) {
  const knots = [[0, 0]];
  for (const word of from.words) {
    const same = to.words.find(w => w.from === word.from);
    for (const pair of same ? [[word.at, same.at], [word.end, same.end]] : []) { const last = knots[knots.length - 1]; if (pair[0] > last[0] + 1 && pair[1] > last[1] + 1) knots.push(pair); }
  }
  knots.push([Math.max(from.total, knots[knots.length - 1][0] + 1), Math.max(to.total, knots[knots.length - 1][1] + 1)]);
  const move = ms => {
    let i = 1;
    while (i < knots.length - 1 && knots[i][0] < ms) i++;
    const [a, b] = [knots[i - 1], knots[i]];
    return b[1] + (ms - b[0]) * (b[1] - a[1]) / (b[0] - a[0]);
  };
  return from.mouth.map(e => ({ at: move(e.at), ms: move(e.at + e.ms) - move(e.at), shape: e.shape }));
}

// One run of one voice: sound without the silence around it, words and mouth on its own clock.
async function speakRun(speech, line, run, folder, signal, errors) {
  const sound = await hear(speech, line, run, run.voice, folder, signal);
  const { rate, samples, words, total } = sound, level = audio.levels(samples, rate), loud = audio.span(level);
  if (!loud) return null;
  // Some voices of other makers report no words. The whole run is one word then, and the receipt says so.
  const untimed = !words.length;
  if (untimed) words.push({ at: loud[0], from: run.from, to: run.to });
  close(words, sound, level, Math.min(total, loud[1]));
  if (!sound.mouth.length && !untimed && run.twin) {
    const other = await hear(speech, line, run, run.twin, folder, signal).catch(e => { if (e.code === 'cancelled') throw e; });
    if (other?.mouth.length && other.words.length) {
      close(other.words, other, audio.levels(other.samples, other.rate), other.total);
      sound.mouth = lend(other, sound);
    }
  }
  // After a silence a word starts where it can be heard. The engines start it a little earlier, with the closed lips or
  // the tongue before a "d". The mouth keeps that, a gesture is better placed on the sound. Sound before the word is a
  // breath: then the engine is right.
  const starts = [[0, loud[0]], ...audio.quietParts(level, 40)], off = [], placed = new Set();
  for (const [i, word] of words.entries()) {
    const before = words[i - 1]?.at ?? -1, part = starts.find(([a, b]) => word.at >= a - 20 && word.at <= b + 40 && b > before + 40 && b < (words[i + 1]?.at ?? total));
    if (!part || untimed) continue;
    const late = part[1] - word.at;
    off.push(late);
    // Slow speech stretches the silent beginning as well.
    if (late > 0 && late <= 90 / Math.min(1, line.rate)) { word.at = part[1]; word.end = Math.max(word.end, word.at + 1); }
    placed.add(word);
  }
  errors.push(...off.map(ms => ms * Math.min(1, line.rate)));
  // Words inside a phrase have no silence to go by. They get the usual delay of this voice.
  const usual = Math.max(0, Math.min(30, [...off].sort((a, b) => a - b)[off.length >> 1] || 0));
  for (const [i, word] of words.entries()) {
    if (!placed.has(word)) word.at = Math.max(words[i - 1] ? words[i - 1].at + 1 : 0, word.at + usual);
    const next = words[i + 1];
    word.end = Math.max(word.at + 1, next ? Math.min(word.end + usual, placed.has(next) ? next.at : next.at + usual) : Math.min(word.end, total));
  }
  const from = Math.max(0, Math.floor(Math.min(loud[0], words[0]?.at ?? loud[0]))), to = Math.min(Math.floor(total), Math.ceil(loud[1]) + 4);
  const cuts = [[0, from], [to, Math.ceil(total) + 1]];
  for (const [a, b] of audio.quietParts(level, 150)) {
    if (a <= from || b >= to) continue;
    const before = words.filter(w => w.at < b - 1).pop(), after = words.find(w => w.at >= b - 1 || w.at > a + 1 && w !== before);
    // The first sound of the next word may start in this silence: a "d" begins with closed lips and no sound at all.
    const edge = Math.min(b, after && after.at > a ? after.at : b);
    const keep = Math.round(restFor(before && !(before.part > a) ? line.clean.slice(before.to, after ? after.from : run.to) : '', line.rate)), spare = Math.floor(edge - a - keep);
    if (spare >= 20) { const start = Math.round(a + keep * 0.6); cuts.push([start, start + spare]); }
  }
  const cut = audio.cutter(cuts), kept = cut.apply(samples, rate), move = ms => cut.move(ms);
  const keptLevel = audio.levels(kept, rate), ms = Math.floor(kept.length / rate * 1000);
  const keys = sound.mouth.length ? mouth.shapes(sound.mouth, move) : mouth.fromLevel(keptLevel, audio.STEP);
  return { voice: run.voice, rate, samples: kept, ms, untimed, guessed: !sound.mouth.length,
    words: words.map(w => ({ from: w.from, to: w.to, start: move(w.at), end: Math.max(move(w.at) + 1, move(w.end)) })),
    keys: mouth.strengths(keys.map(([a, b, shape]) => [Math.max(0, a), Math.min(ms, b), shape]), keptLevel, audio.STEP) };
}

async function renderLine(speech, line, folder, signal, warn, errors) {
  const pieces = [];
  let at = PAD_IN, end = 0, missed = '';
  for (const [i, run] of line.runs.entries()) {
    const text = line.clean.slice(run.from, run.to);
    if (!speakable(text)) continue;
    const piece = await speakRun(speech, line, run, folder, signal, errors);
    if (!piece) { missed += text; continue; }
    if (pieces.length) {
      const before = /[^\p{L}\p{N}]*$/u.exec(line.clean.slice(0, run.from))[0] + /^[^\p{L}\p{N}]*/u.exec(text)[0];
      at = end + Math.round(/[^\s]/.test(before) ? restFor(before, line.rate) : 60);
    }
    pieces.push({ ...piece, at });
    end = at + piece.ms;
    at = end;
    // Letters that no word covers were left out by the voice, for example a language it cannot read.
    let last = run.from;
    for (const word of [...piece.words, { from: run.to, to: run.to }]) { missed += line.clean.slice(last, Math.max(last, word.from)).replace(/[^\p{L}\p{N}]/gu, ''); last = Math.max(last, word.to); }
  }
  // One character of Chinese is a word, one Greek letter a value. One Latin letter is mostly a matter of how the voice counts.
  if (/(?!\p{Script=Latin})\p{L}|\S\s*\S/u.test(missed)) warn(missed.replace(/\s+/g, ' ').trim());
  return pieces.length ? { pieces, startMs: PAD_IN, endMs: end, ms: end + PAD_OUT } : null;
}

// The words of a line as the reader sees them: without the marks around them.
const bare = text => text.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, '') || text.trim();

// All lines, then one loudness for all voices, then the files. progress(share) is called after each line.
async function render({ speech, plan, folder, speakFolder = folder, signal, progress = () => {}, breathe }) {
  const warnings = [...plan.warnings], voices = new Map(), errors = [], lines = [];
  let total = 0, guessed = false, untimed = false;
  for (const [i, line] of plan.lines.entries()) {
    if (signal?.aborted) throw problem('cancelled', 'Cancelled.');
    let made = null;
    if (!line.silent) {
      made = await renderLine(speech, line, speakFolder, signal, text => warnings.push('Line ' + (i + 1) + ': the voice left out "' + text.slice(0, 40) + '".'), errors);
      if (!made) warnings.push('Line ' + (i + 1) + ' made no sound. It is a pause now.');
    } else if (line.text.trim()) warnings.push('Line ' + (i + 1) + ' has nothing to say. It is a pause of ' + (line.pauseAfterMs ?? SILENT_LINE) + ' ms.');
    else warnings.push('Line ' + (i + 1) + ' is empty. It is a pause of ' + (line.pauseAfterMs ?? SILENT_LINE) + ' ms.');
    for (const piece of made?.pieces || []) {
      if (!voices.has(piece.voice.id)) voices.set(piece.voice.id, { voice: piece.voice, meter: new audio.Loudness(piece.rate), rate: piece.rate });
      voices.get(piece.voice.id).meter.add(piece.samples);
      guessed ||= piece.guessed;
      untimed ||= piece.untimed;
      total += piece.ms;
    }
    if (total > MAX_MS) throw problem('too_long', 'The script is longer than ' + MAX_MS / 60000 + ' minutes of speech. Split it into several calls.');
    lines.push(made);
    progress(0.8 * (i + 1) / plan.lines.length);
    await breathe?.();
  }
  if (!lines.some(Boolean)) throw problem('silent', 'The voice made no sound for this script. Try another voice.');
  // Every voice is brought to the same loudness, so no speaker sounds farther away than the others.
  for (const row of voices.values()) { const lufs = row.meter.value(); row.gain = Number.isFinite(lufs) ? Math.min(4, 10 ** ((audio.LOUD - lufs) / 20)) : 1; }

  // Where each line lies. pauseAfterMs is measured from the last sound of a line to the first sound of the next one.
  const rows = [];
  let clock = 0, wait = 0, previous = null;
  for (const [i, line] of plan.lines.entries()) {
    const made = lines[i];
    if (!made) { wait += line.pauseAfterMs ?? SILENT_LINE; continue; }
    if (previous) {
      // The next file begins PAD_IN before its sound. A shorter pause takes the end of this file away, down to 60 ms.
      const gap = (previous.pause === undefined && wait ? 0 : previous.pause ?? PAUSE) + wait;
      previous.ms -= PAD_OUT - Math.min(PAD_OUT, Math.max(0, gap - PAD_IN));
      clock = Math.max(previous.atMs + previous.ms, previous.endMs + gap - PAD_IN);
    } else clock = Math.max(0, wait - PAD_IN);
    wait = 0;
    const row = { index: i, made, atMs: clock, ms: made.ms, startMs: clock + made.startMs, endMs: clock + made.endMs, pause: line.pauseAfterMs };
    rows.push(row);
    previous = row;
  }
  const durationMs = previous.endMs + Math.max(PAD_OUT, wait, previous.pause ?? 0);
  if (durationMs > MAX_MS + 60000) throw problem('too_long', 'The script is longer than ' + MAX_MS / 60000 + ' minutes with its pauses. Split it into several calls.');

  const perMs = audio.RATE / 1000, files = [], meter = new audio.Loudness(audio.RATE), hash = crypto.createHash('sha256');
  const master = await fsp.open(path.join(folder, 'speech.wav'), 'wx');
  const head = audio.wavHeader(durationMs * perMs), report = [], keys = [];
  let written = 0, clipped = 0;
  // The files of the lines are written while the next lines are computed, a few at a time.
  const saving = [];
  const save = (name, data) => { const work = fsp.writeFile(path.join(folder, name), data, { flag: 'wx' }); work.catch(() => {}); saving.push(work); return saving.length > 6 ? saving.shift() : null; };
  try {
    const push = async bytes => { hash.update(bytes); await master.appendFile(bytes); };
    const quiet = async samples => { for (let left = samples * 2; left > 0; left -= 65536) await push(Buffer.alloc(Math.min(left, 65536))); if (samples > 0) meter.add(new Float32Array(Math.min(samples, audio.RATE * 60))); };
    await push(head);
    for (const row of rows) {
      if (signal?.aborted) throw problem('cancelled', 'Cancelled.');
      const line = plan.lines[row.index], mix = new Float32Array(row.ms * perMs);
      for (const piece of row.made.pieces) {
        const gain = voices.get(piece.voice.id).gain, high = audio.resample(piece.samples, piece.rate), at = piece.at * perMs;
        for (let k = 0; k < high.length && at + k < mix.length; k++) mix[at + k] = high[k] * gain;
      }
      audio.limit(mix, audio.PEAK * 32767);
      for (let k = 0; k < mix.length; k++) { mix[k] *= line.volume; if (mix[k] > 32767 || mix[k] < -32768) clipped++; }
      await quiet(row.atMs * perMs - written);
      const bytes = audio.toBytes(mix), name = 'line-' + String(row.index + 1).padStart(3, '0') + '.wav', header = audio.wavHeader(mix.length);
      await push(bytes);
      written = row.atMs * perMs + mix.length;
      meter.add(mix);
      // The only line of a script is the whole sound already.
      if (rows.length > 1) await save(name, Buffer.concat([header, bytes]));
      if (rows.length > 1) files.push({ name, type: 'audio.line', role: 'line', startMs: row.atMs, durationMs: row.ms, sha256: crypto.createHash('sha256').update(header).update(bytes).digest('hex'), bytes: header.length + bytes.length });
      const words = [];
      for (const piece of row.made.pieces) {
        const offset = row.atMs + piece.at;
        for (const w of piece.words) {
          const text = bare(line.text.slice(w.from, w.to)), startMs = Math.round(offset + w.start), endMs = Math.max(startMs + 1, Math.round(offset + w.end));
          words.push({ text, startMs, endMs, from: w.from, to: w.to });
        }
        for (const [a, b, shape, strength] of piece.keys) keys.push([offset + a, offset + b, shape, strength]);
      }
      report.push({ line: row.index + 1, ...(line.speaker ? { speaker: line.speaker } : {}), text: line.text, voices: [...new Set(row.made.pieces.map(p => p.voice.call))],
        startMs: row.startMs, endMs: row.endMs, file: rows.length > 1 ? { name, startMs: row.atMs, durationMs: row.ms } : { name: 'speech.wav', startMs: 0, durationMs }, words });
      progress(0.8 + 0.18 * report.length / rows.length);
      await breathe?.();
    }
    await quiet(durationMs * perMs - written);
    await Promise.all(saving);
    await master.sync();
  } finally { await Promise.allSettled(saving); await master.close(); }
  const bytes = (await fsp.stat(path.join(folder, 'speech.wav'))).size;
  files.unshift({ name: 'speech.wav', type: 'audio.speech', role: 'master', durationMs, sha256: hash.digest('hex'), bytes });
  const db = value => Math.round(value * 10) / 10, sorted = errors.map(Math.abs).sort((a, b) => a - b);
  return { durationMs, files, lines: report, warnings, keys: mouth.cover(keys, durationMs), guessed, untimed, clipped,
    loudness: { lufs: db(meter.value()), peakDb: db(20 * Math.log10(meter.peak || 1e-6)) },
    wordFit: { checked: sorted.length, medianMs: Math.round(sorted[sorted.length >> 1] ?? 0), worstMs: Math.round(sorted[sorted.length - 1] ?? 0), errors } };
}

module.exports = { render, bare, PAD_IN, PAD_OUT, PAUSE, SILENT_LINE };
