'use strict';
// Live talk: when a sentence begins, looks finished, goes on and ends. Sound is made here: a room (soft noise) and a voice (a loud tone).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let createTalkGate;
before(async () => { ({ createTalkGate } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-gate.js')).href)); });
const sound = (ms, loud) => Float32Array.from({ length: ms * 16 }, (_, i) => Math.sin(i / 3) * loud * 1.414);
const quiet = ms => sound(ms, 0.002), voice = ms => sound(ms, 0.08);
// In blocks of 2048 samples of a 48 kHz microphone, as the page gets them.
function play(gate, ...parts) {
  const all = Float32Array.from(parts.flatMap(part => [...part])), seen = [];
  for (let at = 0; at < all.length; at += 683) for (const event of gate.feed(all.slice(at, at + 683))) seen.push({ ...event, ms: Math.round(at / 16) });
  return seen;
}
const kinds = seen => seen.map(event => event.type).join(' ');

test('half a second of silence looks like the end, speaking on joins the sentence, a second ends it', () => {
  const gate = createTalkGate(), seen = play(gate, quiet(1000), voice(800), quiet(700), voice(600), quiet(1300));
  assert.equal(kinds(seen), 'start pause back pause end');
  const at = Object.fromEntries(seen.map((event, i) => [i, event.ms]));
  assert.ok(at[0] - 1000 >= 60 && at[0] - 1000 <= 200, `begins ${at[0] - 1000} ms after the voice`);
  assert.ok(Math.abs(at[1] - 2300) <= 100, `pale at ${at[1]}`); assert.ok(Math.abs(at[4] - 4100) <= 100, `ends at ${at[4]}`);
  // the beginning of the first word is in it, and the silence after the last one is no voice
  const end = seen.at(-1); assert.ok(end.audio.length / 16 > 3000 && end.audio.length / 16 < 3600, String(end.audio.length / 16));
  assert.ok(end.audio.length - end.voiceEnd > 14000);
});

test('a knock is nothing, and neither is a room that has become louder', () => {
  assert.equal(kinds(play(createTalkGate(), quiet(500), voice(60), quiet(1500))), '');
  const gate = createTalkGate(), fan = sound(12000, 0.012);
  const seen = play(gate, quiet(500), fan, fan);
  assert.ok(gate.open === false || seen.filter(event => event.type === 'start').length <= 2, kinds(seen));
  assert.equal(kinds(play(gate, voice(500), sound(1300, 0.012))).endsWith('end'), true, 'a voice is still heard over the fan');
});

test('a held key is one sentence, whatever pauses are in it, and ends when it is let go', () => {
  const gate = createTalkGate(); gate.hold();
  assert.equal(kinds(play(gate, voice(500), quiet(3000), voice(400))), 'start');
  const [end] = gate.release(); assert.equal(end.type, 'end'); assert.ok(end.audio.length / 16 > 3800);
  gate.hold(); play(gate, quiet(400)); assert.equal(gate.release()[0].type, 'nothing', 'held without a word');
  assert.deepEqual(gate.release(), []);
});

test('while Ruyi reads aloud it takes a louder and longer sound to be somebody', () => {
  const gate = createTalkGate(); gate.guard = true;
  assert.equal(kinds(play(gate, quiet(500), sound(1000, 0.014), quiet(1200))), '', 'what comes back from the loudspeakers');
  assert.equal(kinds(play(gate, voice(400), quiet(1200))), 'start pause end');
});

test('nobody speaks for ever: a long sentence is cut and goes on as the next one', () => {
  const gate = createTalkGate({ maxMs: 3000 }), seen = play(gate, quiet(300), voice(4000), quiet(1200));
  assert.equal(kinds(seen), 'start end start pause end'); assert.equal(seen[1].cut, true); assert.equal(seen[4].cut, false);
});
