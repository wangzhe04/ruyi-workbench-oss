'use strict';
// Live talk: gate, ear and rules together, as they stand on the page. Sound is made here, the recognizer is a list of words, time goes on by the sound.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');
let createTalk, createTalkEar;
const load = name => import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js', name)).href);
before(async () => { ({ createTalk } = await load('talk.js')); ({ createTalkEar } = await load('talk-ear.js')); });
const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise(done => setImmediate(done)); };

async function page({ front = true } = {}) {
  let time = 1e6, processor = null, heard = '', reading = '', last = ''; const log = [], timers = [];
  class Context { constructor() { this.sampleRate = 16000; this.state = 'running'; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { processor = { connect() {}, disconnect() {}, onaudioprocess: null }; return processor; } async close() {} }
  const media = { getUserMedia: async () => ({ getTracks: () => [], getAudioTracks: () => [] }) }, put = name => (...args) => { log.push([name, ...args]); };
  const reader = { reading: () => Boolean(reading), heard: () => last, last: () => '', hush() { const was = reading; if (!was) return null; reading = ''; log.push(['cut']); it.voice(false); return { was }; }, resume(mark) { read(mark.was); log.push(['resume']); }, words() {}, answer() {} };
  const it = createTalk({ config: () => ({ liveTalk: true, liveTalkWay: 'live', liveTalkName: '如意', liveTalkUnnamed: 'look', liveTalkAloud: 'results' }), ears: (local, on) => createTalkEar({ on, partial: local, media, Context, now: () => time, hear: async wav => (typeof heard === 'function' ? heard(wav) : heard) }),
    ear: async () => ({ local: true, name: '如意', sounds: { signs: ['如', '意'], latin: 'ruyi' } }), place: () => ({ kind: 'thread', id: 'a', title: '表' }), here: async words => put('here')(words), other: put('other'), steward: put('steward'), aim: async body => { log.push(['aim', body.message, body.sure]); return { to: 'here' }; },
    quiet: async () => { log.push(['quiet']); return false; }, reader, face: { edge() {}, words: text => { if (text) log.push(['page', text]); }, note() {}, targets() {}, keep: put('box') }, t: key => key, front: () => front, now: () => time, later: (run, ms) => { const one = { run, at: time + ms }; timers.push(one); return one; }, drop: one => { const i = timers.indexOf(one); if (i >= 0) timers.splice(i, 1); } });
  const read = text => { reading = last = text; it.voice(true); };
  // what is loud when: [ms, loudness] one after the other, in syllables with gaps
  const sound = async (ms, loud, words = heard) => { heard = words; for (let at = 0; at < ms; at += 40) { const level = at % 160 < 100 ? loud : 0.002; time += 40; processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => Float32Array.from({ length: 640 }, (_, i) => Math.sin(i / 3) * level * 1.414) } }); await settle(); for (const one of timers.splice(0)) if (one.at <= time) one.run(); else timers.push(one); } };
  await it.listen(); await settle(); await sound(1000, 0.002, '');
  return { it, log, read, sound, did: name => log.filter(row => row[0] === name) };
}

test('its own voice, louder than it was known to be, cuts the reading once; from then on it is known, and somebody louder is still heard', async () => {
  const p = await page(); p.read('标题已经改短了。都在第二页。'); await p.sound(2400, 0.02, ''); assert.equal(p.did('cut').length, 0, 'what was learned in the first second');
  await p.sound(480, 0.06, '都在第二页'); await p.sound(1400, 0.002); assert.equal(p.did('cut').length, 1); assert.equal(p.did('resume').length, 1); assert.deepEqual(p.did('aim'), []);
  await p.sound(3200, 0.06, ''); assert.equal(p.did('cut').length, 1, 'it is not cut by the same loudness again'); await p.sound(480, 0.2, '停'); await p.sound(1400, 0.002); assert.equal(p.did('cut').length, 2); assert.equal(p.did('quiet').length, 1);
});

test('the loudspeaker is turned up: many times as loud as its own voice was, and it still does not answer itself; the words stay on the page, and the next time it is known', async () => {
  const p = await page(); p.read('标题已经改短了。都在第二页。'); await p.sound(4800, 0.02, ''); await p.sound(480, 0.12, '都在第二页'); await p.sound(1400, 0.002); await settle(); assert.deepEqual(p.did('aim'), []); assert.equal(p.did('resume').length, 1); assert.ok(p.did('page').some(row => row[1] === '都在第二页')); await p.sound(3200, 0.12, '都在第二页'); assert.equal(p.did('cut').length, 1, 'now it is known');
});

test('its own voice comes back nearly as loud as the person: two cuts at most, and a stop is heard without shouting', async () => {
  const p = await page(); await p.sound(960, 0.08, '把标题改短'); await p.sound(1600, 0.002); p.log.length = 0; p.read('标题已经改短了。都在第二页。'); await p.sound(9600, 0.05, '标题已经改短了'); assert.ok(p.did('cut').length <= 2, `${p.did('cut').length}`); assert.deepEqual(p.did('aim'), []);
  await p.sound(480, 0.08, '标题已经改短了停'); await p.sound(1400, 0.002); assert.equal(p.did('quiet').length, 1); assert.equal(p.did('resume').length, p.did('cut').length - 1);
});

test('another program is in front and somebody talks: a loud call into it arrives, without what the other one said', async () => {
  const p = await page({ front: false }); await p.sound(3200, 0.015, '那份合同我昨天已经寄出去了'); await p.sound(1600, 0.09, '天如意，把标题改短'); await p.sound(1600, 0.015); await settle();
  assert.deepEqual(p.did('aim'), [['aim', '把标题改短', true]]); assert.equal(p.did('here').length, 1); await p.sound(1400, 0.002, ''); assert.equal(p.did('here').length, 1);
});

// What was said is followed by a silence, so the sentence ends.
const say = async (p, ms, loud, words) => { await p.sound(ms, loud, words); await p.sound(1400, 0.002); };

test('called only by the name: how loud the person is, is known from that; and one loud sentence does not lift the bar for a stop', async () => {
  const p = await page(); await say(p, 640, 0.06, '如意'); p.read('报告已经写好了'); await p.sound(7200, 0.03, ''); await say(p, 320, 0.06, '停'); assert.equal(p.did('quiet').length, 1);
  const q = await page(); await say(q, 640, 0.06, '请读一下报告'); await say(q, 640, 0.24, '如意，把标题改短'); q.read('报告已经写好了'); await q.sound(7200, 0.03, ''); await say(q, 320, 0.06, '停'); assert.equal(q.did('quiet').length, 1);
});

test('whoever only ever speaks while it reads is known all the same', async () => {
  const p = await page(); p.read('报告已经写好了'); await p.sound(7200, 0.018, ''); await say(p, 640, 0.06, '如意读一下这份报告'); assert.equal(p.did('here').length, 1); p.read('报告已经写好了'); await p.sound(7200, 0.03, ''); await say(p, 320, 0.06, '停'); assert.equal(p.did('quiet').length, 1);
});

test('the key is taken into the hand behind a word: a stop stops, other words stay on the page; and its own voice is not sent as what was said with the key', async () => {
  const p = await page(); p.read('报告写好了'); await p.sound(320, 0.06, '停'); await p.it.hold(); await p.sound(160, 0.002); p.it.release(); await p.sound(1200, 0.002); assert.equal(p.did('quiet').length, 1);
  const q = await page(); q.read('报告写好了'); await q.sound(640, 0.06, '改成蓝色'); await q.it.hold(); await q.sound(160, 0.002); q.it.release(); await q.sound(1200, 0.002); assert.ok(q.did('page').some(row => row[1] === '改成蓝色')); assert.deepEqual(q.did('here'), []);
  const own = await page(); own.read('标题已经改短了，都在第二页'); await own.sound(4800, 0.02, ''); await own.sound(320, 0.12, '第二页'); await own.it.hold(); await own.sound(480, 0.002); own.it.release(); await own.sound(1200, 0.002); assert.deepEqual(own.did('here'), []); assert.ok(own.did('page').some(row => row[1] === '第二页'));
});

test('the second half is said in a low voice: it arrives, if need be as a sentence of its own', async () => {
  const p = await page(); await say(p, 960, 0.08, '请读一下这份报告'); await p.sound(960, 0.08, '用第二版'); await p.sound(400, 0.002); await p.sound(800, 0.022, wav => { const ms = wav.size / 32; return ms > 2160 ? '用第二版，先别改' : ms > 1500 && ms < 1700 ? '用第二版' : '先别改'; }); await p.sound(1400, 0.002); await settle();
  assert.match(p.did('here').map(row => row[1]).join(' '), /用第二版.*先别改/u);
});

test('somebody repeats what it reads, softer than before: it is not sent, and it does not vanish either', async () => {
  const p = await page(); await say(p, 640, 0.08, '请读一下报告'); p.read('标题改短了，都在第二页。'); await p.sound(4800, 0.01, ''); await say(p, 480, 0.055, '都在第二页'); assert.equal(p.did('here').length, 1); assert.ok(p.did('page').some(row => row[1] === '都在第二页')); assert.equal(p.did('resume').length, 1);
});
