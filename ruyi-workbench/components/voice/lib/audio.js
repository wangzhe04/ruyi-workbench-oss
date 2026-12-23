'use strict';
// Sound arithmetic: quiet parts, shorter pauses, resampling, loudness, WAV files. Plain Node, no dependency.
// Samples are 16-bit integers in the rate of the voice until the last step writes 48 kHz.
const RATE = 48000;
const LOUD = -19, PEAK = 10 ** (-1.5 / 20);     // target loudness in LUFS and the highest sample

// ---- quiet and loud ----
const STEP = 5;                                  // milliseconds per level
function levels(samples, rate) {
  const size = rate * STEP / 1000, out = new Float32Array(Math.ceil(samples.length / size));
  for (let i = 0; i < out.length; i++) {
    const from = Math.round(i * size), to = Math.min(samples.length, Math.round((i + 1) * size));
    let sum = 0;
    for (let k = from; k < to; k++) sum += samples[k] * samples[k];
    out[i] = Math.sqrt(sum / Math.max(1, to - from));
  }
  return out;
}
// Speech engines write true silence between words. The limit lies well under the softest consonant.
const QUIET = 24;
function quietParts(level, minMs) {
  const out = [];
  for (let i = 0, from = -1; i <= level.length; i++) {
    const quiet = i < level.length && level[i] <= QUIET;
    if (quiet && from < 0) from = i;
    if (!quiet && from >= 0) { if ((i - from) * STEP >= minMs) out.push([from * STEP, i * STEP]); from = -1; }
  }
  return out;
}
// First and last moment with sound, in milliseconds, or null.
function span(level) {
  let from = 0, to = level.length;
  while (from < to && level[from] <= QUIET) from++;
  while (to > from && level[to - 1] <= QUIET) to--;
  return to > from ? [from * STEP, to * STEP] : null;
}

// ---- cutting ----
// Takes pieces [from,to) in whole milliseconds out of the sound. Cuts lie in silence, a short ramp removes any step.
function cutter(cuts) {
  const list = cuts.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
  return {
    // A moment before the cut to one after it. A moment inside a cut falls on its edge.
    move(ms) { let lost = 0; for (const [a, b] of list) { if (ms <= a) break; lost += Math.min(ms, b) - a; } return ms - lost; },
    apply(samples, rate) {
      const parts = [], per = rate / 1000;
      let at = 0;
      for (const [a, b] of list) { parts.push(samples.subarray(at, Math.max(at, Math.round(a * per)))); at = Math.max(at, Math.round(b * per)); }
      parts.push(samples.subarray(Math.min(at, samples.length)));
      const out = new Int16Array(parts.reduce((n, p) => n + p.length, 0)), ramp = Math.round(per * 2);
      let put = 0;
      for (const [i, part] of parts.entries()) {
        out.set(part, put);
        for (let k = 0; k < ramp && k < part.length; k++) {
          if (i) out[put + k] = Math.round(out[put + k] * k / ramp);
          if (i < parts.length - 1) out[put + part.length - 1 - k] = Math.round(out[put + part.length - 1 - k] * k / ramp);
        }
        put += part.length;
      }
      return out;
    }
  };
}

// ---- 48 kHz ----
const gcd = (a, b) => b ? gcd(b, a % b) : a;
const bessel = x => { let sum = 1, term = 1; for (let k = 1; k < 32; k++) { term *= (x / 2 / k) ** 2; sum += term; } return sum; };
const filters = new Map();
// A Kaiser-windowed sinc with 32 zero crossings to each side. It has no delay, so times stay exact.
function bank(rate) {
  if (!filters.has(rate)) {
    const g = gcd(RATE, rate), up = RATE / g, down = rate / g, cutoff = Math.min(1, RATE / rate) * 0.96, half = Math.ceil(32 / cutoff), beta = 8.6;
    const table = new Float32Array(up * half * 2);
    for (let phase = 0; phase < up; phase++) {
      let sum = 0;
      const row = table.subarray(phase * half * 2, (phase + 1) * half * 2);
      for (let k = 0; k < row.length; k++) {
        const x = k - half + 1 - phase / up, w = x / half;
        const sinc = x === 0 ? 1 : Math.sin(Math.PI * x * cutoff) / (Math.PI * x * cutoff);
        row[k] = Math.abs(w) >= 1 ? 0 : sinc * bessel(beta * Math.sqrt(1 - w * w)) / bessel(beta);
        sum += row[k];
      }
      for (let k = 0; k < row.length; k++) row[k] /= sum;
    }
    filters.set(rate, { up, down, half, table });
  }
  return filters.get(rate);
}
const outLength = (length, rate) => Math.round(length * RATE / rate);
function resample(samples, rate) {
  const out = new Float32Array(outLength(samples.length, rate));
  if (rate === RATE) { out.set(samples); return out; }
  const { up, down, half, table } = bank(rate), size = half * 2;
  // Silence on both sides, so the inner loop needs no bounds.
  const padded = new Float32Array(samples.length + size * 2);
  padded.set(samples, size);
  for (let n = 0; n < out.length; n++) {
    const at = n * down, first = Math.floor(at / up) - half + 1 + size, row = at % up * size;
    let sum = 0;
    for (let k = 0; k < size; k++) sum += padded[first + k] * table[row + k];
    out[n] = sum;
  }
  return out;
}

// ---- peaks ----
// Turns single peaks down for a few milliseconds instead of cutting them off or making the whole line quiet.
// The gain of each millisecond is the lowest one its neighbours need, then the mean over the same width: it never overshoots.
function limit(samples, top) {
  const step = RATE / 1000, count = Math.ceil(samples.length / step), need = new Float32Array(count + 1).fill(1), reach = 4;
  let loudest = 0;
  for (let i = 0; i < count; i++) {
    let peak = 0;
    for (let k = i * step, end = Math.min(samples.length, k + step); k < end; k++) { const v = Math.abs(samples[k]); if (v > peak) peak = v; }
    if (peak > top) need[i] = top / peak;
    if (peak > loudest) loudest = peak;
  }
  if (loudest <= top) return samples;
  const low = need.map((_, i) => { let v = 1; for (let k = Math.max(0, i - reach); k <= Math.min(count, i + reach); k++) v = Math.min(v, need[k]); return v; });
  const gain = low.map((_, i) => { let sum = 0, n = 0; for (let k = Math.max(0, i - reach + 1); k <= Math.min(count, i + reach - 1); k++) { sum += low[k]; n++; } return sum / n; });
  for (let i = 0; i < samples.length; i++) { const at = i / step, k = Math.floor(at); samples[i] *= gain[k] + (gain[Math.min(count, k + 1)] - gain[k]) * (at - k); }
  return samples;
}

// ---- loudness, ITU-R BS.1770 with its two gates, for one channel ----
function biquads(rate) {
  const shelf = (() => {
    const K = Math.tan(Math.PI * 1681.974450955533 / rate), Q = 0.7071752369554196, Vh = 10 ** (3.999843853973347 / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K;
    return [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
  })();
  const K = Math.tan(Math.PI * 38.13547087602444 / rate), Q = 0.5003270373238773, a0 = 1 + K / Q + K * K;
  return [shelf, [1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]];
}
class Loudness {
  constructor(rate) { this.filters = biquads(rate).map(c => ({ c, x1: 0, x2: 0, y1: 0, y2: 0 })); this.hop = Math.round(rate / 10); this.sum = 0; this.n = 0; this.hops = []; this.peak = 0; }
  add(samples, scale = 1 / 32768) {
    const [a, b] = this.filters;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i] * scale;
      if (x > this.peak) this.peak = x; else if (-x > this.peak) this.peak = -x;
      const y = a.c[0] * x + a.c[1] * a.x1 + a.c[2] * a.x2 - a.c[3] * a.y1 - a.c[4] * a.y2;
      a.x2 = a.x1; a.x1 = x; a.y2 = a.y1; a.y1 = y;
      const z = y - 2 * b.x1 + b.x2 - b.c[3] * b.y1 - b.c[4] * b.y2;
      b.x2 = b.x1; b.x1 = y; b.y2 = b.y1; b.y1 = z;
      this.sum += z * z;
      if (++this.n === this.hop) { this.hops.push(this.sum / this.n); this.sum = 0; this.n = 0; }
    }
  }
  // Loudness in LUFS of blocks of 400 ms, or of everything when the sound is shorter. -Infinity for silence.
  value() {
    const hops = this.n ? [...this.hops, this.sum / this.hop] : this.hops, blocks = [];
    for (let i = 0; i + 4 <= hops.length; i++) blocks.push((hops[i] + hops[i + 1] + hops[i + 2] + hops[i + 3]) / 4);
    if (!blocks.length && hops.length) blocks.push(hops.reduce((s, x) => s + x, 0) / hops.length);
    const db = power => -0.691 + 10 * Math.log10(power), mean = list => list.reduce((s, x) => s + x, 0) / list.length;
    const loud = blocks.filter(p => p > 0 && db(p) > -70);
    if (!loud.length) return -Infinity;
    const gate = db(mean(loud)) - 10;
    return db(mean(loud.filter(p => db(p) > gate)));
  }
}

// ---- files ----
function wavHeader(count) {
  const b = Buffer.alloc(44);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + count * 2, 4); b.write('WAVEfmt ', 8, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(count * 2, 40);
  return b;
}
function toBytes(samples) {
  const out = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i]))), i * 2);
  return out;
}

module.exports = { RATE, LOUD, PEAK, STEP, QUIET, levels, quietParts, span, cutter, resample, outLength, limit, Loudness, wavHeader, toBytes };
