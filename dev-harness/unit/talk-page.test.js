'use strict';
// Live talk on the page (js/talk-page.js): when the microphone is opened, and which box and which thread a sentence belongs to. Sound is made here, the recognizer always hears SAID.
const { afterEach, beforeEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const page = openPage({}), html = () => page.document.documentElement, $ = id => page.document.getElementById(id), SAID = '第二个';
const wait = ms => new Promise(done => setTimeout(done, ms));
let processor, opened, closed, state, said, grant, mount, ear, media, landed;
const put = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

beforeEach(async () => {
  processor = null; opened = closed = 0; said = []; grant = null; landed = null; ear = { on: true, local: true, name: '如意', sounds: { signs: ['如', '意'], latin: 'ruyi' } }; page.width = 1440;
  const track = { stop() { closed += 1; }, addEventListener() {} };
  media = { getUserMedia: async () => { opened += 1; return { getTracks: () => [track], getAudioTracks: () => [track] }; } };
  put('BroadcastChannel', undefined); put('navigator', { permissions: { query: () => new Promise(done => { grant = () => done({ state: 'granted' }); }) }, mediaDevices: { getUserMedia: wish => media.getUserMedia(wish) } });
  put('AudioContext', class { constructor() { this.sampleRate = 16000; this.state = 'running'; } createMediaStreamSource() { return { connect() {}, disconnect() {} }; } createScriptProcessor() { processor = { connect() {}, disconnect() {}, onaudioprocess: null }; return processor; } async close() {} });
  const body = page.document.body; page.document.visibilityState = 'visible'; body.replaceChildren(); html().setAttribute('data-look', 'next'); html().setAttribute('data-shell-mode', 'classic'); html().removeAttribute('data-beside'); localStorage.setItem('wcw.liveTalk', '0');
  const his = page.add('div', '', 'steward-shell', body); page.add('div', 'stewardAbove', 'look-above', his); const box = page.add('div', 'stewardComposer', '', his); page.add('textarea', 'stewardComposerInput', '', box); page.add('button', 'hisMic', 'composer-voice', box);
  const pane = page.add('div', '', 'chat-pane', body); page.add('div', '', 'look-above', pane); const mine = page.add('div', '', 'composer-box', pane); page.add('textarea', 'promptInput', '', mine); page.add('button', 'threadMic', 'composer-voice', mine);
  state = { config: { liveTalk: true, liveTalkWay: 'live', liveTalkName: '如意', liveTalkUnnamed: 'look', liveTalkAloud: 'none' }, currentSession: { id: 'a', title: 'A', turnSeq: 1 }, sessions: [], openingThread: null };
  const { mountTalk } = await page.load('talk-page.js');
  mount = mountTalk({ state, t: key => key, apiErrText: error => error.message, saveConfig: async () => true, openThread() {},
    api: async path => (path === '/api/talk/ear' ? await ear : path === '/api/talk/hear' ? { text: SAID } : path === '/api/talk/aim' ? { to: 'here' } : {}),
    sendPrompt: async (words, { spoken }) => { said.push(['here', state.currentSession?.id, words]); spoken.taken(); }, sayToThread: async ({ sessionId, message }) => { said.push(['other', sessionId, message]); return {}; },
    steward: async words => { said.push(['steward', words]); return {}; }, threadBeingOpened: () => landed });
});
const sound = async (ms, level) => { for (let at = 0; at < ms; at += 40) { const loud = at % 160 < 100 ? level : 0.002; processor?.onaudioprocess?.({ inputBuffer: { getChannelData: () => Float32Array.from({ length: 640 }, (_, i) => Math.sin(i / 3) * loud * 1.414) } }); } await wait(5); };
const press = mic => page.fire(mic, 'pointerdown', { button: 0 }), letGo = () => globalThis.dispatchEvent(new page.Event('pointerup'));
// One sentence with the key of that box: it is pressed, held, and let go.
async function hold(mic, { meanwhile } = {}) { press(mic); await wait(340); await sound(600, 0.08); meanwhile?.(); await sound(200, 0.002); letGo(); await wait(30); }
afterEach(() => { mount.talk.leave({ remember: false, atOnce: true }); config({ liveTalk: false }); });       // the page of the test before hears nothing any more
const config = more => { state.config = { ...state.config, ...more }; page.document.dispatchEvent(new CustomEvent('ruyi:config-changed', { detail: {} })); };

test('it waits for the permission of the browser, and is switched off meanwhile: the microphone stays closed', async () => {
  localStorage.setItem('wcw.liveTalk', '1'); void mount.follow(); await wait(5); config({ liveTalk: false }); grant(); await wait(20); assert.equal(opened, 0);
});

test('the same when the look of before is taken again, when the press on the microphone is to write into the box, and when it was put down by hand', async () => {
  for (const leave of [() => { html().removeAttribute('data-look'); page.document.dispatchEvent(new CustomEvent('ruyi:look', { detail: {} })); }, () => config({ liveTalkWay: 'box' }), () => mount.talk.leave()]) {
    html().setAttribute('data-look', 'next'); config({ liveTalkWay: 'box' }); localStorage.setItem('wcw.liveTalk', '1'); config({ liveTalkWay: 'live' }); await wait(5); const given = grant; leave(); given(); await wait(20); assert.equal(opened, 0, String(leave));
  }
});

test('switched off and on again while the browser is asked: it listens, once', async () => {
  localStorage.setItem('wcw.liveTalk', '1'); void mount.follow(); await wait(5); const first = grant; config({ liveTalk: false }); config({ liveTalk: true }); await wait(5); first(); grant(); await wait(20); assert.equal(opened, 1);
});

test('the microphone is pressed, and before that counts as held it is switched off, or another view is in front', async () => {
  press($('threadMic')); config({ liveTalk: false }); await wait(340); assert.equal(opened, 0); letGo(); config({ liveTalk: true });
  press($('threadMic')); page.lens('steward'); await wait(340); assert.equal(opened, 0); letGo();
});

test('the server says that it is off: it is not opened, and switched off while the browser opens it: it is closed again', async () => {
  ear.on = false; await mount.talk.listen(); assert.equal(opened, 0);
  ear.on = true; let open; const before = media.getUserMedia; media.getUserMedia = () => new Promise(done => { open = () => done(before()); }); const ready = mount.talk.listen(); await wait(5); state.config = { ...state.config, liveTalk: false }; open(); assert.equal(await ready, false); assert.equal(closed, opened); assert.equal(mount.talk.on, false);
});

test('a narrow window, and the thread lies over the talk of the steward: what is said there is for the thread', async () => {
  page.width = 1100; html().setAttribute('data-beside', ''); page.lens('steward'); await hold($('threadMic')); assert.deepEqual(said, [['here', 'a', SAID]]);
});

test('both are in sight: whose microphone is held gets the sentence', async () => {
  html().setAttribute('data-beside', ''); page.lens('steward'); await hold($('threadMic')); assert.deepEqual(said, [['here', 'a', SAID]]); await hold($('hisMic')); assert.deepEqual(said.slice(1), [['steward', SAID]]);
});

test('another thread is just being opened, its name stands there already: the sentence waits for it, and the one of before does not get it', async () => {
  let settle; landed = new Promise(done => { settle = done; }); state.openingThread = { id: 'b', row: { id: 'b', title: 'B' } };
  await hold($('threadMic')); assert.deepEqual(said, [], 'it is not there yet'); state.currentSession = { id: 'b', title: 'B', turnSeq: 4 }; state.openingThread = landed = null; settle(true); await wait(20); assert.deepEqual(said, [['here', 'b', SAID]]);
});

test('it is there before the words are; and it cannot be opened: the sentence goes to it by its name, never to the one of before', async () => {
  state.openingThread = { id: 'b', row: { id: 'b', title: 'B' } }; landed = Promise.resolve(true);
  await hold($('threadMic'), { meanwhile: () => { state.currentSession = { id: 'b', title: 'B', turnSeq: 4 }; state.openingThread = null; } }); assert.deepEqual(said, [['here', 'b', SAID]]);
  said.length = 0; let settle; landed = new Promise(done => { settle = done; }); state.openingThread = { id: 'c', row: { id: 'c', title: 'C' } }; await hold($('threadMic')); state.openingThread = landed = null; settle(false); await wait(20); assert.deepEqual(said, [['other', 'c', SAID]]);
});

test('switched off while a sentence waits for its thread: nobody gets it, and it stands in the box', async () => {
  let settle; landed = new Promise(done => { settle = done; }); state.openingThread = { id: 'b', row: { id: 'b', title: 'B' } }; void mount.follow(); await hold($('threadMic')); config({ liveTalk: false });
  state.currentSession = { id: 'b', title: 'B', turnSeq: 4 }; state.openingThread = landed = null; settle(true); await wait(20); assert.deepEqual(said, []); assert.equal($('promptInput').value, SAID);
});

const drawer = open => { html().toggleAttribute('data-beside', open); page.lens('steward'); }, listens = async mic => { press(mic); letGo(); page.fire(mic, 'click', { button: 0 }); await wait(20); };
test('the drawer closes during a click: the hidden thread still gets the sentence', async () => {
  let ready; const given = ear; ear = new Promise(done => { ready = () => done(given); });
  page.width = 1100; drawer(true); await listens($('threadMic')); drawer(false);
  assert.equal($('stewardComposer').querySelector('.talk-name').textContent, 'A', 'still opening');
  ready(); await wait(20);
  assert.equal(mount.talk.on, true); assert.equal($('stewardComposer').querySelector('.talk-name').textContent, 'A');
  await sound(800, 0.08); await sound(1500, 0.002); await wait(30);
  assert.deepEqual(said, [['other', 'a', SAID]]);
  await listens($('hisMic')); await listens($('hisMic'));
  assert.equal($('stewardComposer').querySelector('.talk-name').textContent, 'talk.steward');
});

test('the clicked thread disappears during setup or microphone permission: no listening, with a reason', async () => {
  for (const late of [false, true]) {
    let ready; const given = ear, open = media.getUserMedia;
    if (late) media.getUserMedia = () => new Promise(done => { ready = () => done(open()); });
    else ear = new Promise(done => { ready = () => done(given); });
    state.currentSession = { id: 'a', title: 'A' }; drawer(true); await listens($('threadMic'));
    state.currentSession = null; drawer(false); ready(); await wait(20);
    assert.equal(mount.talk.on, false); assert.equal(opened, Number(late)); assert.equal(closed, opened);
    assert.equal($('stewardAbove').querySelector('.talk-line-text')?.textContent, 'talk.threadGone');
    assert.deepEqual(said, []); ear = given;
  }
});

test('it listens for the steward, and the microphone of the thread is taken into the hand in the middle of a sentence: it is for the thread', async () => {
  page.width = 1100; page.lens('steward'); await listens($('hisMic')); assert.equal(mount.talk.on, true); await sound(300, 0.08); drawer(true); press($('threadMic')); await wait(340); await sound(300, 0.08); letGo(); await wait(30); assert.deepEqual(said, [['here', 'a', SAID]]);
});

test('a click, or Enter on the microphone: it listens for the box of that microphone', async () => {
  drawer(true); page.fire($('threadMic'), 'keydown', { key: 'Enter' }); page.fire($('threadMic'), 'click', { button: 0 }); await wait(20); assert.ok($('promptInput').parentNode.querySelector('.talk-edge')); assert.equal($('stewardComposer').querySelector('.talk-edge'), null);
});

test('it is held, and while it is still being opened the thread is closed: it is not opened, and the steward gets nothing', async () => {
  let go; const given = ear; ear = new Promise(done => { go = () => done(given); }); page.width = 1100; drawer(true); press($('threadMic')); await wait(340); drawer(false); go(); await wait(20); assert.equal(opened, 0); await sound(600, 0.08); letGo(); await wait(30); assert.deepEqual(said, []);
});

test('switched off while the browser refuses the first wish: it is not asked a second time', async () => {
  let refuse, asked = 0; media.getUserMedia = () => { asked += 1; return new Promise((done, fail) => { refuse = () => fail(Object.assign(new Error('x'), { name: 'OverconstrainedError' })); }); }; void mount.follow();
  const ready = mount.talk.listen(); await wait(5); config({ liveTalk: false }); refuse(); assert.equal(await ready, false); assert.equal(asked, 1);
});

test('a named sentence has had its three seconds and waits for its thread: a stop, or switching off, takes it back', async () => {
  for (const end of ['stop', 'off']) {
    said.length = 0; $('promptInput').value = ''; const { createTalkAbove } = await page.load('talk-above.js'), kept = [], given = []; let run = null;
    const above = createTalkAbove({ times: { hand: 1, pale: 1, written: 10000 }, config: () => ({}), t: key => key, face: { note() {}, words() {}, keep: words => kept.push(words) }, later: (work, ms) => { if (ms === 1) run = work; return 1; }, drop() {}, errText: String, nameOf: () => 'B', choices: () => [], say() {}, send() {}, talking() {}, mine() {},
      give: async (to, words) => { if (await above.there(() => new Promise(() => {}), words)) return 'refused'; given.push(words); return 'given'; } });
    above.elsewhere({ kind: 'thread', id: 'b' }, '表头换成蓝色', { to: { kind: 'steward' } }, false); run(); await wait(5); assert.equal(above.waits, true, end); assert.equal(above.takeBack(), true); await wait(5); assert.deepEqual([kept, given], [['表头换成蓝色'], []], end);
  }
});

test('the thread does not come: the sentence does not wait for ever, and the next one neither', async () => {
  const { TALK_TIMES } = await page.load('talk.js'), real = globalThis.setTimeout; landed = new Promise(() => {}); state.openingThread = { id: 'b', row: { id: 'b', title: 'B' } };
  put('setTimeout', (run, ms, ...more) => real(run, ms === TALK_TIMES.written ? 50 : ms, ...more)); try { await hold($('threadMic')); await wait(80); assert.deepEqual(said, [['other', 'b', SAID]]); } finally { put('setTimeout', real); }
});

test('whom it is for is written anew when a thread begins to open, and when it does not come', async () => {
  await listens($('threadMic')); const name = () => $('promptInput').parentNode.querySelector('.talk-name').textContent; assert.equal(name(), 'A'); const tell = kind => page.document.dispatchEvent(new CustomEvent(kind, { detail: {} }));
  state.openingThread = { id: 'b', row: { id: 'b', title: 'B' } }; tell('ruyi:thread-opening'); assert.equal(name(), 'B'); state.openingThread = null; tell('ruyi:thread-not-created'); assert.equal(name(), 'A');
});

test('some other key is pressed while the microphone is held: letting go is still no click', async () => {
  press($('threadMic')); await wait(340); page.fire($('promptInput'), 'keydown', { key: 'Shift' }); await sound(600, 0.08); letGo(); page.fire($('threadMic'), 'click', { button: 0 }); await wait(30); assert.equal(mount.talk.on, false, 'it does not go on listening'); assert.equal(said.length, 1);
});
