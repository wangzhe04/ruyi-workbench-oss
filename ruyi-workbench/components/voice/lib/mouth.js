'use strict';
// The mouth track, format ruyi.voice.mouth.v1. docs/architecture/ruyi-voice-mouth.md describes it for whoever draws the face.
const SCHEMA = 'ruyi.voice.mouth.v1';
const both = (name, value) => ({ [name + 'Left']: value, [name + 'Right']: value });
// Fourteen shapes. `oculus` is the viseme of the Oculus/OVR set, `letter` the drawing of the nine-shape set of 2D tools,
// `arkit` the face at full strength in ARKit blendshape names, 0 to 1.
const SHAPES = {
  rest:   { sounds: 'silence', oculus: 'sil', letter: 'X', arkit: {} },
  closed: { sounds: 'p b m', oculus: 'PP', letter: 'A', arkit: { ...both('mouthPress', 0.4), mouthRollLower: 0.25, mouthRollUpper: 0.2 } },
  bite:   { sounds: 'f v', oculus: 'FF', letter: 'G', arkit: { jawOpen: 0.06, mouthRollLower: 0.45, ...both('mouthUpperUp', 0.25) } },
  tongue: { sounds: 'th', oculus: 'TH', letter: 'H', arkit: { jawOpen: 0.15, tongueOut: 0.25, ...both('mouthLowerDown', 0.2) } },
  tip:    { sounds: 't d n l', oculus: 'DD', letter: 'B', arkit: { jawOpen: 0.14, ...both('mouthLowerDown', 0.25), ...both('mouthUpperUp', 0.1) } },
  back:   { sounds: 'k g ng h', oculus: 'kk', letter: 'B', arkit: { jawOpen: 0.2, ...both('mouthLowerDown', 0.2), ...both('mouthStretch', 0.1) } },
  push:   { sounds: 'sh ch j zh q x', oculus: 'CH', letter: 'B', arkit: { jawOpen: 0.1, mouthFunnel: 0.5, mouthPucker: 0.2, ...both('mouthLowerDown', 0.2), ...both('mouthUpperUp', 0.15) } },
  narrow: { sounds: 's z c', oculus: 'SS', letter: 'B', arkit: { jawOpen: 0.04, ...both('mouthStretch', 0.3), ...both('mouthLowerDown', 0.3), ...both('mouthUpperUp', 0.15) } },
  curl:   { sounds: 'r er', oculus: 'RR', letter: 'B', arkit: { jawOpen: 0.15, mouthFunnel: 0.3, mouthPucker: 0.25 } },
  open:   { sounds: 'a', oculus: 'aa', letter: 'D', arkit: { jawOpen: 0.6, ...both('mouthLowerDown', 0.3), ...both('mouthUpperUp', 0.15) } },
  mid:    { sounds: 'e, short a and u', oculus: 'E', letter: 'C', arkit: { jawOpen: 0.33, ...both('mouthStretch', 0.15), ...both('mouthLowerDown', 0.3), ...both('mouthUpperUp', 0.15) } },
  wide:   { sounds: 'i, y', oculus: 'ih', letter: 'B', arkit: { jawOpen: 0.16, ...both('mouthSmile', 0.3), ...both('mouthStretch', 0.25), ...both('mouthLowerDown', 0.25) } },
  round:  { sounds: 'o', oculus: 'oh', letter: 'E', arkit: { jawOpen: 0.38, mouthFunnel: 0.55, mouthPucker: 0.15 } },
  pucker: { sounds: 'u, w, ü', oculus: 'ou', letter: 'F', arkit: { jawOpen: 0.14, mouthPucker: 0.75, mouthFunnel: 0.2 } }
};
// The 22 mouth positions that Windows reports. Two names are a glide from the first to the second.
const WINDOWS = ['rest', 'mid', 'open', 'round', 'mid', 'curl', 'wide', 'pucker', 'round', 'open round', 'round wide', 'open wide', '', 'curl', 'tip', 'narrow',
  'push', 'tongue', 'bite', 'tip', 'back', 'closed'];

// Mouth events of one piece of speech to [startMs, endMs, shape]. move() is the clock after the cuts.
function shapes(events, move) {
  const out = [];
  const put = (from, to, shape) => {
    const last = out[out.length - 1];
    if (to <= from) return;
    if (last && last[2] === shape && from <= last[1] + 1) last[1] = Math.max(last[1], to); else out.push([from, to, shape]);
  };
  for (const [i, event] of events.entries()) {
    // The breath of "h" already has the mouth of the sound that follows.
    let name = WINDOWS[event.shape] ?? 'mid';
    for (let k = i + 1; !name; k++) name = k < events.length ? WINDOWS[events[k].shape] : 'mid';
    const [first, second] = name.split(' '), from = move(event.at), to = move(event.at + event.ms);
    if (second) { const half = from + (to - from) * 0.55; put(from, half, first); put(half, to, second); } else put(from, to, first);
  }
  return out;
}
// Without mouth events the loudness still says when the mouth moves. The shapes are then only open, half open and shut.
function fromLevel(level, step) {
  const top = [...level].sort((a, b) => a - b)[Math.floor(level.length * 0.95)] || 1, out = [];
  for (let i = 0; i < level.length; i += 12) {
    let sum = 0, n = 0;
    for (let k = i; k < Math.min(level.length, i + 12); k++) { sum += level[k]; n++; }
    const part = sum / n / top, shape = part < 0.03 ? 'rest' : part < 0.2 ? 'tip' : part < 0.55 ? 'mid' : 'open', last = out[out.length - 1];
    if (last && last[2] === shape) last[1] = (i + n) * step; else out.push([i * step, (i + n) * step, shape]);
  }
  return out;
}
// How strongly a shape is made: soft speech opens the mouth less. Lips that must close always close.
function strengths(keys, level, step) {
  const loud = [...level].filter(v => v > 60).sort((a, b) => a - b), top = loud[Math.floor(loud.length * 0.9)] || 1;
  return keys.map(([from, to, shape]) => {
    let sum = 0, n = 0;
    for (let i = Math.floor(from / step); i < Math.min(level.length, Math.max(Math.floor(from / step) + 1, Math.ceil(to / step))); i++) { sum += level[i]; n++; }
    const part = Math.min(1, Math.sqrt((n ? sum / n : 0) / top));
    const strength = shape === 'rest' ? 0 : ['closed', 'bite'].includes(shape) ? 1 : 0.45 + 0.55 * part;
    return [Math.round(from), Math.round(to), shape, Math.round(strength * 100) / 100];
  }).filter(([from, to]) => to > from);
}
// Gaps become rest, so the keys cover the whole sound without a hole.
function cover(keys, durationMs) {
  const out = [];
  let at = 0;
  for (const key of keys) {
    const from = Math.max(at, key[0]), to = Math.min(durationMs, key[1]);
    if (to <= from) continue;
    const last = out[out.length - 1];
    if (from > at) { if (last?.[2] === 'rest') last[1] = from; else out.push([at, from, 'rest', 0]); }
    const now = out[out.length - 1];
    if (now?.[2] === key[2] && now[3] === key[3]) now[1] = to; else out.push([from, to, key[2], key[3]]);
    at = to;
  }
  if (at < durationMs) { if (out[out.length - 1]?.[2] === 'rest') out[out.length - 1][1] = durationMs; else out.push([at, durationMs, 'rest', 0]); }
  return out;
}

// The track at an even frame rate, as weights per shape, the way the format note tells consumers to read it:
// each key fades in and out over `blendMs`, and a mouth that shuts for less than a frame still shuts for one.
function sample(track, fps, blendMs = 60) {
  const frames = Math.max(1, Math.ceil(track.durationMs * fps / 1000)), out = Array.from({ length: frames }, () => ({}));
  const frameMs = 1000 / fps;
  for (const [from, to, shape, strength] of track.keys) {
    if (shape === 'rest') continue;
    const half = blendMs / 2, lead = Math.max(0, Math.floor((from - half) / frameMs)), end = Math.min(frames - 1, Math.ceil((to + half) / frameMs));
    for (let f = lead; f <= end; f++) {
      const t = f * frameMs, weight = Math.min(1, Math.max(0, (t - from + half) / blendMs)) * Math.min(1, Math.max(0, (to + half - t) / blendMs));
      if (weight > 0) out[f][shape] = Math.max(out[f][shape] || 0, weight * strength);
    }
  }
  for (const [from, to, shape] of track.keys) if (['closed', 'bite'].includes(shape)) out[Math.min(frames - 1, Math.round((from + to) / 2 / frameMs))] = { [shape]: 1 };
  for (const row of out) { const sum = Object.values(row).reduce((s, x) => s + x, 0); if (sum > 1) for (const key of Object.keys(row)) row[key] /= sum; }
  return out;
}

module.exports = { SCHEMA, SHAPES, WINDOWS, shapes, fromLevel, strengths, cover, sample };
