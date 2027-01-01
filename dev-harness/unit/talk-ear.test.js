'use strict';
// Live talk: the microphone and the recognizer together. The microphone is a stand-in that is fed by hand, the recognizer answers when the test says so.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let createTalkEar;
before(async () => { ({ createTalkEar } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-ear.js')).href)); });
const settle = () => new Promise(done => setImmediate(done));

function ear({ answer = () => 'words', partial = true, took = 100, media, wait, slowMs } = {}) {
  let time = 0, processor = null, stopped = 0; const log = [], asked = [], track = Object.assign(new EventTarget(), { stop() { stopped += 1; } });
  class Context { constructor() { this.sampleRate = 16000; this.state = 'running'; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { processor = { connect() {}, disconnect() {}, onaudioprocess: null }; return processor; } async close() {} async resume() {} }
  const on = Object.fromEntries(['start', 'pause', 'back', 'nothing'].map(name => [name, () => log.push(name)]));
  on.words = (_one, text, { settled }) => log.push(`words:${text}${settled ? '!' : ''}`); on.end = (_one, text, error) => log.push(`end:${text}${error ? '#' + error.message : ''}`); on.lost = error => log.push('lost:' + error.message);
  on.slow = yes => log.push('slow:' + yes);
  on.late = (_one, text) => log.push('late:' + text); on.deaf = () => log.push('deaf');
  const it = createTalkEar({ on, partial, wait, slowMs, now: () => time, media: media || { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) }, Context,
    hear: async (wav, more) => { asked.push({ ms: Math.round((wav.size - 44) / 32), last: more.last, at: time }); time += took; return answer(asked.length); } });
  const play = async (ms, loud) => { for (let left = ms; left > 0; left -= 40) { time += 40; const block = Float32Array.from({ length: 640 }, (_, i) => Math.sin(i / 3) * loud * 1.414); processor?.onaudioprocess?.({ inputBuffer: { getChannelData: () => block } }); await settle(); } };
  return { it, log, asked, track, voice: ms => play(ms, 0.08), quiet: ms => play(ms, 0.002), soft: async ms => { for (let at = 0; at < ms; at += 160) { await play(120, 0.016); await play(40, 0.002); } }, get stopped() { return stopped; } };
}

test('the sentence so far is heard while it is spoken, again after a short silence, and once more only if there was more to hear', async () => {
  const e = ear({ answer: n => 'heard ' + n }); await e.it.open();
  await e.quiet(300); await e.voice(1600); await e.quiet(1300);
  assert.equal(e.log[0], 'start');
  assert.ok(e.asked.length >= 2 && e.asked.length <= 4, JSON.stringify(e.asked));
  assert.ok(e.log.some(row => row.endsWith('!')), 'a settled one after a fifth of a second of silence: ' + e.log);
  const settled = e.log.findIndex(row => row.endsWith('!'));
  assert.ok(settled < e.log.indexOf('pause'), 'before the sentence looks finished');
  assert.equal(e.log.at(-1), 'end:' + e.log[settled].slice(6, -1), 'nothing new was said since: it is not heard again');
  assert.ok(e.asked.every(row => row.last === false));
});

test('heard while the last syllable was fading: settled as soon as the short silence has come, not only at the end', async () => {
  const e = ear({ answer: () => '等一下' }); await e.it.open(); await e.quiet(300); await e.voice(520); await e.quiet(360);
  assert.equal(e.asked.length, 1, JSON.stringify(e.asked)); assert.deepEqual(e.log, ['start', 'words:等一下', 'words:等一下!']); await e.quiet(900); assert.deepEqual(e.log.slice(3), ['pause', 'end:等一下']);
});

test('a slow recognizer is asked less often, and never twice at once', async () => {
  const e = ear({ took: 900 }); await e.it.open(); await e.quiet(200); await e.voice(4000); await e.quiet(1200);
  for (let i = 1; i < e.asked.length - 1; i += 1) assert.ok(e.asked[i].at - e.asked[i - 1].at >= 2600, JSON.stringify(e.asked));
  assert.equal(e.log.at(-1), 'end:words');
});

test('a service that is not on this computer hears ended sentences only', async () => {
  const e = ear({ partial: false }); await e.it.open(); e.it.hold(); await e.voice(1500); await e.quiet(2000); assert.equal(e.asked.length, 0);
  e.it.release(); await settle(); await settle();
  assert.deepEqual(e.asked.map(row => row.last), [true]); assert.deepEqual(e.log, ['start', 'end:words']);
});

test('one failure costs one sentence, three in a row close the microphone and say so', async () => {
  const e = ear({ partial: false, answer: () => { throw new Error('no answer'); } }); await e.it.open();
  for (let i = 0; i < 3; i += 1) { await e.voice(500); await e.quiet(1300); await settle(); }
  assert.equal(e.log.filter(row => row === 'end:#no answer').length, 3); assert.equal(e.log.at(-1), 'lost:no answer');
  assert.equal(e.it.on, false); assert.equal(e.stopped, 1);
});

test('the recognizer hangs or has died: that is told once for each sentence, and what comes late is still heard', async () => {
  let give; const clocks = [], e = ear({ wait: (run, ms) => { clocks.push({ run, ms }); }, answer: n => (n === 1 ? new Promise(done => { give = done; }) : '停') }); await e.it.open();
  await e.quiet(300); await e.voice(700); assert.equal(e.asked.length, 1); assert.ok(!e.log.includes('deaf')); assert.ok(clocks[0].ms >= 1000 && clocks[0].ms <= 3000);
  clocks[0].run(); clocks[0].run(); assert.equal(e.log.filter(row => row === 'deaf').length, 1); give('停'); await settle(); await e.quiet(1300); assert.equal(e.log.at(-1), 'end:停');
  const gone = ear({ answer: () => { throw new Error('no answer'); } }); await gone.it.open(); await gone.quiet(300); await gone.voice(600); await gone.quiet(1300); await settle();
  assert.equal(gone.log.filter(row => row === 'deaf').length, 1); assert.ok(gone.log.indexOf('deaf') < gone.log.indexOf('end:#no answer'));
  const far = ear({ partial: false, answer: () => { throw new Error('no answer'); } }); await far.it.open(); await far.voice(500); await far.quiet(1300); await settle(); assert.ok(!far.log.includes('deaf'), 'a service on the net takes its time');
});

test('the words do not come for a while: it says so, and says when they are there', async () => {
  const e = ear({ slowMs: 5, answer: () => new Promise(done => setTimeout(() => done('等一下'), 40)) }); await e.it.open(); await e.quiet(300); await e.voice(520); await e.quiet(360); await new Promise(done => setTimeout(done, 60)); await settle(); assert.deepEqual(e.log.slice(0, 4), ['start', 'slow:true', 'words:等一下!', 'slow:false']);
  const quick = ear({ slowMs: 50 }); await quick.it.open(); await quick.quiet(300); await quick.voice(520); await quick.quiet(1300); await new Promise(done => setTimeout(done, 70)); assert.ok(!quick.log.some(row => row.startsWith('slow')));
});

test('somebody else talks on behind the sentence: it is heard once more without that, whatever was heard of it before', async () => {
  const e = ear({ answer: n => 'heard ' + n }); await e.it.open(); e.it.spoke({ loud: 0.08 }); await e.quiet(300); await e.voice(1200); await e.soft(1600);
  const last = e.asked.find(one => one.last); assert.ok(last?.ms < 1900, JSON.stringify(e.asked)); assert.ok(e.asked.some(one => one.ms > last.ms), 'some of the other one had been heard with it'); assert.equal(e.log.find(row => row.startsWith('end')), 'end:heard ' + (e.asked.indexOf(last) + 1));
});

test('the microphone is pulled out', async () => {
  const e = ear(); await e.it.open(); e.track.dispatchEvent(new Event('ended')); assert.deepEqual(e.log, ['lost:the microphone is gone']); assert.equal(e.it.on, false);
});

test('shut while the person is still being asked for the microphone: it is let go as soon as it comes', async () => {
  let give; const track = { stopped: false, stop() { this.stopped = true; }, addEventListener() {} };
  const e = ear({ media: { getUserMedia: () => new Promise(done => { give = () => done({ getTracks: () => [track], getAudioTracks: () => [track] }); }) } });
  const opening = e.it.open(); e.it.shut(); give(); await opening;
  assert.equal(track.stopped, true); assert.equal(e.it.on, false);
});

test('a browser that does not know how to take out the sound of every program is asked again without that wish', async () => {
  const wishes = [], track = { stop() {}, addEventListener() {} };
  const e = ear({ media: { getUserMedia: async wish => { wishes.push(wish.audio.echoCancellation); if (wishes.length === 1) throw Object.assign(new Error('x'), { name: 'TypeError' }); return { getTracks: () => [track], getAudioTracks: () => [track] }; } } });
  await e.it.open(); assert.deepEqual(wishes, [{ ideal: 'all' }, true]); assert.equal(e.it.on, true);
});

test('one piece that could not be heard: the end is asked for as a whole, nothing is cut short', async () => {
  const e = ear({ answer: n => { if (n === 2) throw new Error('busy'); return ['', '把标题', '', '把标题改短一点'][n] || '把标题改短一点'; } }); await e.it.open(); await e.voice(1300); await e.quiet(300); await e.voice(500); await e.quiet(1300); await settle();
  assert.equal(e.log.at(-1), 'end:把标题改短一点', JSON.stringify(e.log));
});

test('switched off while the words of a sentence are on their way: they still come, as the words of something that is over', async () => {
  let answer; const e = ear({ partial: false, answer: () => new Promise(done => { answer = done; }) }); await e.it.open(); e.it.hold(); await e.voice(900); e.it.release(); await settle(); e.it.shut(); answer('把标题改短'); await settle(); await settle(); assert.deepEqual(e.log, ['start', 'late:把标题改短']); assert.equal(e.asked.length, 1);
  let half; const open = ear({ answer: () => new Promise(done => { half = done; }) }); await open.it.open(); await open.voice(1500); open.it.shut(); half?.('把标'); await settle(); await settle(); assert.equal(open.log.at(-1), 'late:把标', 'it was sent while it was being said, and nothing is sent after that'); assert.equal(open.asked.length, 1);
});

test('closed at once, and the sentence that had ended still gets its words; opened again, it goes on', async () => {
  let answer; const e = ear({ partial: false, answer: () => new Promise(done => { answer = done; }) }); await e.it.open(); e.it.hold(); await e.voice(900); e.it.release(); e.it.mute(); assert.equal(e.stopped, 1); assert.equal(e.it.on, false); await e.voice(900);
  assert.equal(e.asked.length, 1, 'nothing that is said now is heard'); answer('把标题改短'); await settle(); await settle(); assert.deepEqual(e.log, ['start', 'end:把标题改短']);
  await e.it.open(); assert.equal(e.it.on, true); e.it.hold(); await e.voice(500); e.it.shut(); answer?.('x'); await settle(); assert.equal(e.log.filter(row => row.startsWith('end')).length, 1);
});

test('taken into the hand: what had just begun belongs to it, a radio does not', async () => {
  const held = []; for (const ms of [400, 3000]) { const e = ear(); let one = null; await e.it.open(); for (let left = ms; left > 0; left -= 400) { if (left < ms) await e.quiet(80); await e.voice(Math.min(left, 400)); } e.it.hold(); await e.voice(400); held.push(e.log.filter(row => row === 'start').length); e.it.release(); await settle(); await settle(); one = e.log.filter(row => row.startsWith('end')).length; assert.equal(one, ms === 400 ? 1 : 2, JSON.stringify(e.log)); }
  assert.deepEqual(held, [1, 2]);
});

test('a sound system that does not start: the microphone is not left on', async () => {
  const track = { stopped: 0, stop() { this.stopped += 1; }, addEventListener() {} }, media = { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) };
  const broken = createTalkEar({ hear: async () => '', on: {}, media, Context: class { constructor() { throw new Error('no sound'); } } }); await assert.rejects(broken.open(), /no sound/); assert.equal(track.stopped, 1); assert.equal(broken.on, false);
  let go; const slow = createTalkEar({ hear: async () => '', on: {}, media, Context: class { state = 'suspended'; sampleRate = 16000; createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { return { connect() {}, disconnect() {} }; } resume() { return new Promise(done => { go = done; }); } close() {} } });
  const opening = slow.open(); await settle(); await settle(); slow.mute(); go(); await opening; assert.equal(slow.on, false); assert.equal(track.stopped, 2);
});

test('let go while a beginning is still being heard: a lone "stop" at the beginning is not settled', async () => {
  let answer; const e = ear({ answer: n => (n === 1 ? new Promise(done => { answer = done; }) : '停车场在哪') }); await e.it.open(); e.it.hold(); await e.voice(1000); await e.voice(600); e.it.release(); answer('停'); await settle(); await settle(); await settle();
  assert.ok(e.log.includes('words:停'), JSON.stringify(e.log)); assert.equal(e.log.at(-1), 'end:停车场在哪');
});
