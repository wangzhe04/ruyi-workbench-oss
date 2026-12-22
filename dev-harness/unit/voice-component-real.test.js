'use strict';
// One real run with the voices of this Windows. It skips where there are none, so it proves nothing there: the other
// voice-component tests cover the code with a fake helper. What only real voices can show is checked here: the helper
// starts, every installed voice speaks as itself, and the reported word times fit the sound.
require('../lib/self-isolate-home');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { start } = require('../lib/voice-client');
const { parseWav } = require('../../ruyi-workbench/components/voice/lib/speech');

test('the voices of this computer speak with exact times', { timeout: 180000 }, async t => {
  if (process.platform !== 'win32') return t.skip('needs Windows');
  const studio = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-voice-real-')), c = start(studio, { real: true });
  try {
    const { voices, hint } = await c.call('voice_voices');
    if (!voices?.length) return t.skip('no voice is installed: ' + hint);
    const lines = voices.map(v => ({ voice: v.id, text: /^zh/.test(v.language) ? '你好，请把车门关上。然后坐下！' : 'Good evening, please close the door. Then sit down!' })).slice(0, 8);
    let r = await c.call('voice_generate', { lines });
    for (let i = 0; r.state === 'running' && i < 600; i++) { await new Promise(resolve => setTimeout(resolve, 200)); r = await c.call('voice_status', { id: r.id }); }
    if (r.code === 'voice.voice_missing') return t.skip(r.error);
    assert.equal(r.state, 'done', JSON.stringify(r));
    assert.equal(r.rlink.checks.find(x => x.name === 'text_spoken').status, 'passed', JSON.stringify(r.warnings));
    assert.ok(r.wordFit.checked >= lines.length && r.wordFit.medianMs <= 40, 'after a pause the sound starts where the voice says: ' + JSON.stringify(r.wordFit));
    const { samples } = parseWav(fs.readFileSync(path.join(r.folder, 'speech.wav'))), timings = JSON.parse(fs.readFileSync(path.join(r.folder, 'timings.json')));
    const level = (from, to) => { let sum = 0, n = 0; for (let i = Math.round(from * 48); i < to * 48; i++) { sum += (samples[i] || 0) ** 2; n++; } return Math.sqrt(sum / Math.max(1, n)); };
    let peak = 0; for (const v of samples) peak = Math.max(peak, Math.abs(v));
    assert.ok(peak > 8000 && peak < 32000, 'neither silent nor clipped: ' + peak);
    assert.ok(level(0, 40) === 0 && level(r.durationMs - 80, r.durationMs) === 0, 'silence at both ends');
    for (const line of timings.lines) {
      assert.ok(line.words.length >= 6, line.voices + ' reports its words: ' + line.words.map(w => w.text));
      const first = line.words[0];
      assert.ok(level(line.startMs - 40, line.startMs - 5) < 60 && level(first.startMs, first.startMs + 60) > 60, line.voices + ' starts on time');
      for (const w of line.words) assert.ok(level(w.startMs, w.endMs) > 100, line.voices + ' "' + w.text + '" sounds in its time');
    }
    // Two voices of one language have to sound different. Windows registers one of them with the data of another.
    const print = line => JSON.stringify([line.endMs - line.startMs, ...line.words.map(w => w.startMs - line.startMs)]), seen = new Map();
    for (const [i, line] of timings.lines.entries()) { const key = voices[i].language + print(line); assert.ok(!seen.has(key), voices[i].voice + ' speaks exactly like ' + seen.get(key)); seen.set(key, voices[i].voice); }
    t.diagnostic(lines.length + ' voices, word fit ' + JSON.stringify(r.wordFit) + ', loudness ' + JSON.stringify(r.loudness));
  } finally { await c.stop(); fs.rmSync(studio, { recursive: true, force: true, maxRetries: 25, retryDelay: 200 }); }
});
