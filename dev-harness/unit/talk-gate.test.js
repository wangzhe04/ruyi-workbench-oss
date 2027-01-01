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
  const end = seen.at(-1); assert.ok(end.audio.length / 16 > 3400 && end.audio.length / 16 < 4000, String(end.audio.length / 16));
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

// Words as they are spoken: loud for a tenth of a second, with gaps, the second syllable no louder than the first.
const spoken = (loud, times = 3) => Float32Array.from(Array.from({ length: times }, () => [...sound(100, loud), ...sound(60, 0.002)]).flat());
const keys = (ms, loud) => Float32Array.from({ length: ms * 16 }, (_, i) => (i % 2400 < 480 ? Math.sin(i / 3) * loud * 1.414 : 0.001));     // 30 ms, six times a second

test('while Ruyi reads aloud a word with gaps in it begins at once, a soft one too; the keys of a keyboard never do', () => {
  for (const loud of [0.08, 0.03]) { const gate = createTalkGate(); play(gate, quiet(1000)); gate.guard = true; const seen = play(gate, quiet(1500), spoken(loud), quiet(1300)); assert.equal(kinds(seen), 'start pause end', String(loud)); assert.ok(seen[0].ms - 1500 <= 300, `${loud}: after ${seen[0].ms - 1500} ms`); }
  const gate = createTalkGate(); gate.guard = true; assert.equal(kinds(play(gate, quiet(1000), keys(8000, 0.08), quiet(1200))), '');
});

test('how loud its own voice comes back is learned: that does not begin a sentence, somebody louder does, and the last of it after the end does not either', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.guard = true;
  assert.equal(kinds(play(gate, quiet(200), spoken(0.03, 30))), '', 'what can be heard at once is its own voice'); assert.equal(kinds(play(gate, spoken(0.03, 2), spoken(0.1), quiet(1300))), 'start pause end');
  play(gate, spoken(0.03, 12)); gate.guard = false; assert.equal(kinds(play(gate, sound(250, 0.03), quiet(1300))), '', 'the room still rings when it has ended'); assert.equal(kinds(play(gate, spoken(0.03), quiet(1300))), 'start pause end', 'half a second later it is somebody');
});

test('somebody who speaks into the first reading of all, with headphones on, is somebody; and a voice that was taken for a person once is known from then on', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.guard = true; assert.equal(kinds(play(gate, quiet(1200), spoken(0.05), quiet(1300))), 'start pause end');
  const late = createTalkGate(); play(late, quiet(500)); late.guard = true; const first = play(late, quiet(1200), spoken(0.03, 8), quiet(1300)).find(event => event.type === 'end'); assert.ok(Math.abs(first.loud - 0.03) < 0.01);
  late.echoed(first.loud); assert.equal(kinds(play(late, spoken(0.03, 30))), '');
});

test('a soft voice is heard from its first word on, and so is one in a room where a fan or music was switched on two seconds ago', () => {
  const soft = createTalkGate(), end = play(soft, quiet(1000), sound(300, 0.005), spoken(0.008, 5), quiet(1300)).find(event => event.type === 'end'); assert.ok(end, 'heard at all');
  assert.ok(end.audio.length / 16 > 300 + 800 + 1000, `its softer beginning is in it: ${end.audio.length / 16} ms`);
  const gate = createTalkGate(), fan = ms => sound(ms, 0.02); play(gate, quiet(1000)); const noise = play(gate, fan(5000)); assert.equal(noise.at(-1).type, 'end', 'the fan is no endless sentence'); assert.ok(noise.at(-1).ms < 4500, String(noise.at(-1).ms));
  const loud = (ms, more) => Float32Array.from({ length: ms * 16 }, (_, i) => Math.sin(i / 3) * 0.02 * 1.414 + (more && i % 2560 < 1600 ? Math.sin(i / 5) * 0.08 * 1.414 : 0)); assert.equal(kinds(play(gate, loud(800, true), loud(1300, false))), 'start pause end');
});

test('somebody calls into the talk of somebody else: a sentence of its own, while only the name is listened for', () => {
  const other = times => spoken(0.015, times);
  for (const apart of [true, false]) { const gate = createTalkGate(); play(gate, quiet(500)); gate.apart = apart; const seen = play(gate, other(10), spoken(0.08, 6), other(20));
    if (!apart) { assert.equal(kinds(seen), 'start'); continue; }
    assert.equal(kinds(seen), 'start end start pause end start', 'and behind it the other one goes on'); assert.equal(seen[2].near, true); assert.ok(seen[2].ms - 2100 < 350, `${seen[2].ms}`); assert.ok(seen[4].ms < 2100 + 960 + 1300, 'it has ended although the other one goes on'); }
});

test('the sound of a reading may begin a second after it was asked for', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.guard = 'soon'; play(gate, quiet(1500)); gate.guard = true; assert.equal(kinds(play(gate, quiet(100), spoken(0.03, 20))), '');
  const meanwhile = createTalkGate(); play(meanwhile, quiet(500)); meanwhile.guard = 'soon'; assert.equal(kinds(play(meanwhile, quiet(200), spoken(0.03, 4), quiet(1300))), 'start pause end', 'nothing of it can be heard yet: that is somebody');
});

test('keys that go on behind a sentence do not prolong it', () => {
  const gate = createTalkGate(), seen = play(gate, quiet(1000), spoken(0.06, 6), keys(4000, 0.08)); assert.equal(kinds(seen), 'start pause end'); assert.ok(seen[2].ms < 3200, `${seen[2].ms}`);
});

test('a word in the first moment of the first reading, with headphones on, is not its own voice: it comes late, but it comes, and the next one at once', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.guard = true; const seen = play(gate, quiet(100), spoken(0.08, 2), quiet(3000)); assert.equal(kinds(seen), 'start pause end'); assert.ok(seen[0].ms < 1500); assert.ok(seen[2].audio.length / 16 > 1300, 'the word is in it');
  assert.equal(kinds(play(gate, spoken(0.08, 2), quiet(1300))), 'start pause end');
  const cut = createTalkGate(); play(cut, quiet(500)); cut.guard = true; play(cut, quiet(100), sound(200, 0.08)); cut.guard = false; play(cut, quiet(1000)); cut.guard = true; play(cut, quiet(5000)); assert.equal(kinds(play(cut, spoken(0.08, 2), quiet(1300))), 'start pause end', 'half learned is not learned');
});

test('a sentence that begins together with the reading is whole, with headphones and without: how loud the person is was known before', () => {
  for (const back of [0, 0.01]) for (const times of [1, 3]) for (const at of [40, 300, 600]) {
    const gate = createTalkGate(), own = back ? spoken(back, 60) : quiet(6000), over = (one, from) => { const all = Float32Array.from(own); one.forEach((v, i) => { all[from * 16 + i] += v; }); return all; }; play(gate, quiet(500)); gate.spoke(0.06);
    for (let i = 1; i < times; i += 1) { gate.guard = true; assert.equal(kinds(play(gate, own)), '', 'its own voice is nobody'); gate.guard = false; play(gate, quiet(1500)); }
    gate.guard = true; const seen = play(gate, over(spoken(0.06, 10), at)), end = seen.find(event => event.type === 'end'); assert.ok(seen[0]?.type === 'start' && seen[0].ms < at + 500, `back ${back}, reading ${times}, ${at} ms: ${kinds(seen)}`); assert.ok(end && end.audio.length / 16 > 1700);
  }
});

test('nobody is known yet, and somebody speaks into the first reading with headphones on: a word, a sentence, and when the reading ends before it is clear', () => {
  for (const [said, more] of [[sound(240, 0.025), 2500], [spoken(0.08, 4), 2500], [spoken(0.08, 12), 2500]]) { const gate = createTalkGate(); play(gate, quiet(500)); gate.guard = true; const seen = play(gate, quiet(60), said, quiet(more)), end = seen.find(event => event.type === 'end'); assert.ok(end && end.voiceEnd < said.length + 300 * 16, kinds(seen)); assert.equal(kinds(play(gate, sound(240, 0.08), quiet(1300))), 'start pause end', 'and the next word, too'); }
  const short = createTalkGate(); play(short, quiet(500)); short.guard = true; play(short, quiet(60), sound(240, 0.08), quiet(700)); short.guard = false; const seen = play(short, quiet(1200)); assert.equal(kinds(seen), 'start pause end'); assert.equal(seen[0].late, 'sure'); assert.ok(Math.max(...seen[2].audio) > 0.05);
  const own = createTalkGate(); play(own, quiet(500)); own.guard = true; play(own, spoken(0.03, 8)); own.guard = false; const after = play(own, quiet(1300)); assert.equal(after[0]?.late, 'perhaps', 'it may have been its own voice');
  const tapped = createTalkGate(); play(tapped, quiet(500)); tapped.guard = true; assert.equal(kinds(play(tapped, keys(700, 0.08), quiet(2500))), '', 'keys are no late sentence');
  const again = createTalkGate(); play(again, quiet(500)); again.guard = true; play(again, quiet(100), sound(240, 0.08)); again.reset(); assert.equal(kinds(play(again, quiet(2500))), '');
  const reads = createTalkGate(); play(reads, quiet(500)); reads.guard = true; assert.equal(kinds(play(reads, spoken(0.03, 60))), '', 'a voice that goes on is its own'); assert.equal(kinds(play(reads, spoken(0.12, 3), quiet(1300))), 'start pause end');
});

test('somebody far softer talks on behind the sentence of the person, or was talking before: the sentence is that of the person, and it ends', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.spoke(0.08); const seen = play(gate, spoken(0.08, 8), spoken(0.016, 20)), end = seen.find(event => event.type === 'end'); assert.ok(end, 'it ends while the other one goes on'); assert.ok(end.voiceEnd / 16 < 2000 && end.audio.length / 16 < 2200 && end.trimmed, `${end.voiceEnd / 16}`);
  const falls = createTalkGate(); play(falls, quiet(500)); falls.spoke(0.08); const low = play(falls, spoken(0.08, 7), spoken(0.016, 5), quiet(1300)).find(event => event.type === 'end'); assert.ok(low.voiceEnd / 16 > 2300, `a voice that falls by 14 dB is still the same sentence: ${low.voiceEnd / 16}`);
  const room = createTalkGate(); play(room, quiet(500)); room.spoke(0.08); const other = play(room, spoken(0.012, 20)); assert.equal(kinds(other), 'start'); const mine = play(room, spoken(0.08, 8), spoken(0.012, 20)); assert.equal(kinds(mine).split(' ').slice(0, 2).join(' '), 'end start'); assert.ok(mine.filter(event => event.type === 'end')[1].audio.length / 16 < 3200, 'and nothing of the other one in front of it');
  const soft = createTalkGate(); play(soft, quiet(500)); soft.spoke(0.08); assert.equal(kinds(play(soft, spoken(0.03, 6), spoken(0.08, 6), quiet(1300))), 'start pause end', 'one person who begins softly is one person');
});

test('a cough is not how loud the person is, and the person comes closer or goes away', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.spoke(0.06); play(gate, sound(240, 0.3), quiet(1300)); gate.guard = true; play(gate, spoken(0.03, 40)); assert.equal(kinds(play(gate, sound(320, 0.06), quiet(1300))), 'start pause end');
  const away = createTalkGate(); play(away, quiet(500)); away.spoke(0.2); away.spoke(0.05, true); away.spoke(0.05, true); away.spoke(0.05); away.guard = true; play(away, spoken(0.03, 40)); assert.equal(kinds(play(away, sound(320, 0.06), quiet(1300))), 'start pause end');
});

test('the first sentence of all, and somebody softer talks on behind it: it ends, and what was behind it is the next piece', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); const seen = play(gate, spoken(0.08, 8), spoken(0.012, 20)), end = seen.find(event => event.type === 'end'); assert.equal(kinds(seen).split(' ').slice(0, 3).join(' '), 'start end start'); assert.equal(end.trimmed, true); assert.ok(gate.length > 1000, `${gate.length}`);
});

test('one sentence of somebody else that was taken for the person does not change much', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.spoke(0.08); gate.spoke(0.016); play(gate, spoken(0.016, 20)); const mine = play(gate, spoken(0.08, 8), spoken(0.016, 20)); assert.equal(kinds(mine).split(' ').slice(0, 2).join(' '), 'end start'); assert.ok(mine.filter(event => event.type === 'end')[1]?.audio.length / 16 < 3200, 'and it ends');
});

test('a soft word, and the reading is over before anybody can tell: the words tell, and a key that is taken into the hand meanwhile is no reason to send its own voice', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.spoke(0.08); gate.guard = true; play(gate, quiet(60), sound(320, 0.03), quiet(400)); gate.guard = false; const seen = play(gate, quiet(1300)); assert.equal(kinds(seen), 'start pause end'); assert.equal(seen[0].late, 'perhaps');
  const key = createTalkGate(); play(key, quiet(500)); key.guard = true; play(key, spoken(0.03, 4)); key.guard = false; key.hold(); const held = play(key, quiet(480)); assert.deepEqual([...held, ...key.release()].map(event => event.type), ['start', 'nothing'], 'nobody has said anything');
});

test('a person who was not heard once does not lift the bar for the next time', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.spoke(0.08); gate.guard = true; play(gate, spoken(0.02, 20)); for (let i = 0; i < 12; i += 1) play(gate, sound(60, 0.08), quiet(300)); assert.equal(kinds(play(gate, spoken(0.08, 3), quiet(1300))), 'start pause end');
});

test('the microphone taken into the hand right behind a reading: the bar of its own voice does not count', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); gate.guard = true; play(gate, quiet(200), spoken(0.06, 40)); gate.guard = false; gate.hold(); const seen = play(gate, quiet(60), sound(160, 0.06), quiet(200)); assert.deepEqual([...seen, ...gate.release()].map(event => event.type), ['start', 'end']);
});

test('a word that begins in the last moment still belongs to the sentence', () => {
  const gate = createTalkGate(); play(gate, quiet(500)); const seen = play(gate, spoken(0.08, 3), quiet(880), sound(160, 0.08), quiet(1300)); assert.equal(kinds(seen), 'start pause back pause end');
});

test('a piece says how loud it was against its own voice; with headphones on nothing comes back, so it is somebody', () => {
  const above = (before, said) => { const gate = createTalkGate(); play(gate, quiet(500)); gate.guard = true; play(gate, ...before); return play(gate, said, quiet(1300)).find(event => event.type === 'end').above; };
  assert.ok(above([quiet(200), spoken(0.02, 30)], spoken(0.1)) >= 4); assert.ok(above([quiet(200), spoken(0.02, 30)], spoken(0.05)) < 4);
assert.equal(above([quiet(1500)], spoken(0.03)), 0, 'not known yet');
  const alone = (first, later, known = [quiet(4000)]) => { const gate = createTalkGate(); play(gate, quiet(500)); gate.spoke(first); gate.guard = true; play(gate, ...known); return play(gate, spoken(later), quiet(1300)).find(event => event.type === 'end').alone; };
  assert.equal(alone(0.05, 0.05), true); assert.equal(alone(0.05, 0.015), false, 'much softer than the person: that is its own voice, the headphones lie on the table'); assert.equal(alone(0.05, 0.3, [quiet(200), spoken(0.02, 30)]), false);
});

test('the first syllable does not lift the bar for the second', () => {
  const gate = createTalkGate(), seen = play(gate, quiet(1000), Float32Array.from([...sound(80, 0.1), ...sound(60, 0.002), ...sound(80, 0.03)]), quiet(1300));
  assert.equal(kinds(seen), 'start pause end');
});

test('nobody speaks for ever: a long sentence is cut and goes on as the next one', () => {
  const gate = createTalkGate({ maxMs: 3000 }), seen = play(gate, quiet(300), spoken(0.08, 25), quiet(1200));
  assert.equal(kinds(seen), 'start end start pause end'); assert.equal(seen[1].cut, true); assert.equal(seen[4].cut, false);
});
