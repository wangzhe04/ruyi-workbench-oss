'use strict';
// The HyperLink window as somebody uses it: a wish that was written is not lost by a slip beside the window, and a file
// that is asked for is the one that opens, also when it is not among the newest. The real page modules run in a small
// page (lib/page-dom.js); the answers have the form the server gives them (04jf-hyperlink-timeline.js).
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const hex = (n, length) => String(n).padStart(4, '0').repeat(16).slice(0, length);
// 45 works of the voice component, the newest first, as the server lists them.
const voices = Array.from({ length: 45 }, (_, i) => {
  const run = hex(i + 1, 32);
  return { ref: `rlink:${run}:0`, run, jobId: 'job' + (i + 1), digest: hex(i + 100, 64), sha256: hex(i + 200, 64), operation: 'voice_generate', profile: 'voice', state: 'done',
    role: 'master', kind: 'data', type: 'audio.speech', name: `Line ${i + 1}.`, bytes: 1000, durationMs: 1500, updated: 1766500000000 + i * 60000, checks: [] };
}).reverse();
// One job of the same component with 45 files.
const batch = hex(900, 32);
const lines = Array.from({ length: 45 }, (_, i) => ({ ...voices[0], ref: `rlink:${batch}:${i}`, run: batch, sha256: hex(i + 300, 64), name: `Sentence ${i + 1}.`, updated: 1766400000000 }));
const asked = [], answers = {
  modules: () => ({ homes: [], modules: [{ id: 'voice', name: 'Voice', bundled: true, source: 'declared', available: true, halves: ['files', 'tasks'], files: 45, errors: [] },
    { id: 'motion', available: true, halves: ['files', 'tasks'], errors: [] }] }),
  library({ profile, query, run, offset = 0, limit = 20 }) {
    const found = profile === 'voice' ? [...voices, ...(run === batch ? lines : [])].filter(row => (!query || row.name.includes(query)) && (!run || row.run === run)) : [];
    return { items: found.slice(offset, offset + limit), total: found.length, editAllowed: true };
  },
  list: ({ offset = 0 }) => ({ items: voices.slice(offset, offset + 20), total: 45 }),
  inspect({ run }) { const row = [...voices, ...lines].find(voice => voice.run === run); return { receipt: { ...row, artifacts: [row] } }; },
  compare: ({ ref, otherRef }) => ({ candidates: [ref, otherRef].map(one => [...voices, ...lines].find(voice => voice.ref === one)) }),
  tracks: () => ({ tracks: [], total: 0 }),
};
const page = openPage({ api: (url, { body }) => {
  if (url !== '/api/hyperlink/project') return { ok: true };
  asked.push(body);
  return answers[body.action] ? { ok: true, ...answers[body.action](body) } : Response.json({ ok: false, code: 'rlink.action' }, { status: 400 });
} });
const { document } = page;
let openWindow, t;
before(async () => {
  page.add('div', 'toastTray');
  const { state } = await page.load('state.js');
  Object.assign(state, { config: {}, currentSession: { id: 's1', cwd: 'C:/p', messages: [] } });
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  openWindow = (await page.load('hyperlink-open.js')).openHyperLinkProject;
});
let frame;
beforeEach(() => { frame?.close(); page.questions.length = 0; page.answer = true; asked.length = 0; });

const until = async (what, limit = 200) => { for (let i = 0; i < limit; i += 1) { const found = what(); if (found) return found; await page.wait(10); } throw new Error('not reached: ' + what); };
const backdrop = () => document.querySelector('.modal-backdrop'), slip = () => page.fire(backdrop(), 'mousedown');
async function planning() {
  frame = openWindow({});
  (await until(() => document.querySelector('[data-section=brief]'))).click();
  return until(() => document.querySelector('textarea[name=what]'));
}

const wish = 'A tired knight walks to the gate, kneels, then stands up slowly';
test('minimizing pauses native media and a play event that arrives after the window has gone', async () => {
  await planning();
  const audio = page.add('audio', '', '', frame.body), video = page.add('video', '', '', frame.body);
  for (const node of [audio, video]) node.pause = () => { node.paused = true; };
  const min = frame.backdrop.querySelector('[data-window-action=min]');
  min.click();
  assert.ok(audio.paused && video.paused);
  audio.paused = false;
  page.fire(audio,'play',{ bubbles: false });
  assert.ok(audio.paused);
  min.click();
  audio.paused = false;
  page.fire(audio,'play',{ bubbles: false });
  assert.equal(audio.paused, false);
});

test('a film freezes on the same frame even if playback is still starting when minimized or switching to 3D', async context => {
  const { mountPlayback } = await page.load('hyperlink-playback.js');
  const { mountLook } = await page.load('hyperlink-look.js');
  const { createHash } = require('node:crypto');
  await planning();
  const film = page.add('section', '', 'hl-media', frame.body), player = page.add('div', '', 'hl-player', film);
  const life = new AbortController(), ctx = { sessionId:'s1', signal:life.signal, current:()=>true };
  context.after(() => life.abort());
  const bytes = Buffer.from('local fixture'), originalApi = page.api, make = document.createElement.bind(document);
  const preview = { ref:lines[0].ref, sha256:createHash('sha256').update(bytes).digest('hex'), frames:60, fps:30, sourceFps:30, sourceStart:0, sourceEnd:60 };
  context.mock.method(page,'api',(url,options) => url.endsWith('/preview') ?
    new Response(bytes,{ headers:{ 'content-type':'video/mp4' } }) : originalApi(url,options));
  let finish;
  context.mock.method(document,'createElement',tag => {
    const media = make(tag);
    if (tag!=='video') return media;
    Object.assign(media, { duration:2, load() {}, pause() { this.paused=true; },
      play() { return new Promise(resolve => { finish=()=>{ this.paused=false; resolve(); }; }); } });
    Object.defineProperty(media,'src',{ set() { queueMicrotask(() => media.onloadeddata?.()); } });
    return media;
  });
  const look = mountLook(frame.body,[{item:{...preview,bytes:1e10},label:'demo'}],{...ctx,film,hasFilm:true});
  mountPlayback(player,[{label:'demo',preview}],ctx);
  player.querySelector('button').click();
  const video = await until(()=>player.querySelector('video')), min = frame.backdrop.querySelector('[data-window-action=min]');
  const scrub = player.querySelector('.hl-scrub');
  for (const minimize of [true,false]) {
    page.button(t('hl.play'),player).click();
    video.currentTime = minimize ? .4 : .7;
    if (minimize) min.click(); else look.show('stage');
    finish();
    await page.wait();
    assert.ok(video.paused);
    assert.ok(page.button(t('hl.play'),player));
    assert.equal(scrub.value,minimize?'12':'21');
    if (minimize) min.click();
  }
});

test('a written wish is not thrown away by a slip beside the window, Esc or the cross without a question', async () => {
  page.type(await planning(), wish);
  page.answer = false;
  for (const leave of [slip, () => backdrop().__cancel(), () => page.button('', document.querySelector('.modal-head')).click()]) leave();
  assert.deepEqual(page.questions, Array(3).fill(t('modal.discardConfirm')));
  assert.equal(document.querySelector('textarea[name=what]')?.value, wish);
  // Another page of the window changes nothing about it.
  document.querySelector('[data-section=library]').click();
  await page.wait(30);
  slip();
  assert.equal(page.questions.length, 4);
  page.answer = true;
  slip();
  assert.equal(backdrop(), null);
});
test('a field of the detailed plan counts as well', async () => {
  await planning();
  document.querySelector('[data-mode=single]').click();
  page.type(await until(() => document.querySelector('[name=query]')), 'walk to the door');
  page.answer = false;
  slip();
  assert.deepEqual([page.questions.length, !!backdrop()], [1, true]);
  page.answer = true;
  slip();
});
test('nothing written, nothing asked: looking around and searching close as before', async () => {
  await planning();
  document.querySelector('[data-mode=single]').click();
  await until(() => document.querySelector('[name=query]'));
  document.querySelector('[data-section=library]').click();
  page.type(await until(() => document.querySelector('input[type=search]')), 'knight');
  slip();
  assert.deepEqual([page.questions.length, backdrop()], [0, null]);
});

const open = () => document.querySelector('.hl-entry[aria-pressed=true] .hl-words')?.textContent || '';
const isOpen = number => open().includes(`Line ${number}.`);
test('"Open in the library" opens the file of the record, also behind 40 newer ones, and leads back to all', async () => {
  frame = openWindow({ run: voices.find(row => row.name === 'Line 5.').run, history: true });
  (await until(() => page.button(t('hl.file.openShelf')))).click();
  await until(open);
  assert.ok(isOpen(5), open());
  const form = document.querySelector('.hl-search');
  assert.equal(page.button(t('hl.allClips'), form), null, 'a voice is not a motion');
  page.button(t('hl.clear'), form).click();
  await until(() => document.querySelectorAll('.hl-entry').length === 20);
});
test('"Use A" opens A in a job that holds more files than one page', async () => {
  frame = openWindow({ run: batch, history: true });
  (await until(() => page.button(t('hl.file.openShelf')))).click();
  await until(open);
  const said = text => open().includes(text), turn = async (to, text) => { page.button(t(to)).click(); await until(() => said(text)); };
  assert.ok(said('Sentence 1.'), open());
  await turn('hl.nextPage', 'Sentence 21.');
  document.querySelectorAll('.hl-entry')[4].click(); await until(() => said('Sentence 25.'));
  page.button(t('hl.pin')).click();
  await turn('hl.nextPage', 'Sentence 41.');
  page.button(t('hl.compare')).click();
  (await until(() => document.querySelector('[data-choice=A]'))).click();
  await until(() => said('Sentence 25.'));
  assert.equal(document.querySelectorAll('.hl-entry').length, 20, 'on its own page');
  await turn('hl.prevPage', 'Sentence 1.');
});
test('"Use A" opens A, also when A is on another page than the file that is open', async () => {
  frame = openWindow({ run: voices[0].run, history: true });
  (await until(() => page.button(t('hl.file.openShelf')))).click();
  await until(open);
  page.button(t('hl.clear'), document.querySelector('.hl-search'))?.click();
  await until(() => document.querySelectorAll('.hl-entry').length === 20);
  assert.ok(isOpen(45), open());
  page.button(t('hl.pin')).click();
  page.button(t('hl.nextPage')).click();
  await until(() => isOpen(25));
  page.button(t('hl.compare')).click();
  (await until(() => document.querySelector('[data-choice=A]'))).click();
  await until(() => isOpen(45));
});

test('A new timeline never appends to a name taken before the head check', async () => {
  const { mountPlace } = await page.load('hyperlink-cards.js');
  const host = page.add('div'), saves = [];
  let revision = 4;
  mountPlace(host, voices[0], { editAllowed: true, signal: new AbortController().signal, query: async (action, args) => {
    if (action === 'tracks') return { tracks: [{ track: 'main' }] };
    if (action === 'selected') return { ...voices[1], revision, latestRevision: revision };
    saves.push(args);
    return { revision: revision + 1 };
  } });
  const wrap = host.firstChild, form = host.querySelector('form'), pick = form.querySelector('select');
  wrap.open = true;
  await wrap.ontoggle();
  const submit = () => form.onsubmit({ preventDefault() {} });
  page.choose(pick, '');
  await submit();
  assert.equal(saves.length, 0);
  assert.ok(wrap.textContent.includes(t('hl.place.taken', { track: 'main' })));
  page.choose(pick, 'main');
  await submit();
  assert.equal(saves[0].expectedRevision, 4);
  assert.ok(saves[0].preserveLayers);
  revision = 0;
  await submit();
  assert.equal(saves.length, 1, 'a missing timeline cannot become a new one');
  page.choose(pick, '');
  await submit();
  assert.equal(saves[1].expectedRevision, 0);
  assert.ok(saves[1].layers);
  host.remove();
});

test('typing a new name before the list arrives keeps the request to create, even in a draft', async () => {
  const { mountPlace } = await page.load('hyperlink-cards.js');
  const host = page.add('div'), signal = new AbortController().signal;
  let draft;
  mountPlace(host, voices[0], { signal, editAllowed: false, draft: value => { draft = value; },
    query: async action => action === 'tracks' ? { tracks: [{ track: 'main' }] } : { revision: 0, latestRevision: 0 } });
  const wrap = host.firstChild, form = host.querySelector('form');
  wrap.open = true;
  const loading = wrap.ontoggle();
  page.type(form.querySelector('input'), 'intro');
  await loading;
  assert.equal(form.querySelector('select').value, '');
  await form.onsubmit({ preventDefault() {} });
  page.button(t('hl.selectDraft'), host).click();
  assert.equal(draft, t('hl.place.createDraft', { ref: voices[0].ref, track: 'intro' }));
  host.remove();
});

async function fileCard(row, info) {
  const { panel } = await page.load('hyperlink-cards.js');
  const host = page.add('div');
  panel.show(host, row, { sessionId: 's1', moduleOf: () => ({ timeline: false }), renaming: () => ({ renames: false }), current: () => true,
    query: async () => info }, { signal: new AbortController().signal });
  return host;
}

test('Show in folder asks Explorer to select the original file', async () => {
  const path = 'C:/p/声音.wav';
  const host = await fileCard(voices[0], { path });
  await host.querySelector('[data-go=folder]').onclick();
  assert.deepEqual(page.calls.at(-1).body, { sessionId: 's1', path, mode: 'select' });
  host.remove();
});

test('a view switch keeps the brief only for this thread and folder until discard or transfer', async () => {
  const { state } = await page.load('state.js'), session = state.currentSession;
  page.lens('workbench');
  page.type(await planning(), wish);
  page.lens('steward');
  assert.equal(backdrop(), null);
  assert.equal(page.questions.length, 0);
  page.lens('workbench');
  try {
    for (const [id, cwd] of [['s2', 'C:/p'], ['s1', 'C:/other']]) {
      state.currentSession = { ...session, id, cwd };
      assert.equal((await planning()).value, '');
      slip();
    }
  } finally { state.currentSession = session; }
  assert.equal((await planning()).value, wish);
  slip();
  assert.deepEqual(page.questions, [t('modal.discardConfirm')]);
  const fresh = await planning();
  assert.equal(fresh.value, '');
  page.type(fresh, 'turn left');
  const input = page.add('textarea', 'promptInput');
  page.fire(document.querySelector('.hl-ask form'), 'submit');
  assert.match(input.value, /turn left/);
  assert.equal((await planning()).value, '');
  input.remove();
});

test('putting the short request in the message box keeps a separate detailed plan', async () => {
  await planning();
  document.querySelector('[data-mode=single]').click();
  page.type(await until(() => document.querySelector('[name=query]')), 'kneel');
  document.querySelector('[data-mode=ask]').click();
  page.type(document.querySelector('textarea[name=what]'), wish);
  const input = page.add('textarea', 'promptInput');
  page.fire(document.querySelector('.hl-ask form'), 'submit');
  assert.ok(input.value.includes(wish));
  input.remove();
  frame = openWindow({});
  (await until(() => document.querySelector('[data-section=brief]'))).click();
  await until(() => document.querySelector('.hl-brief'));
  assert.equal(document.querySelector('[name=query]')?.value, 'kneel');
  slip();
});

test('a shared viewer falls back to separate masters and is read once when restored', async context => {
  const { motionFile, viewFile } = require('../lib/motion-stage-fixture');
  const { createHash } = require('node:crypto');
  const { sceneOf, onlyPerformer } = await page.load('hyperlink-look.js');
  const hash = bytes => createHash('sha256').update(bytes).digest('hex'), frames = 30;
  const masters = await Promise.all([1, 2].map(x => motionFile({ frames, x })));
  const shared = await viewFile({ frames, sha256: hash(masters[0]) });
  shared.characters.push({ ...shared.characters[0], sourceSha256: hash(masters[1]) });
  const bytes = Buffer.from(JSON.stringify(shared)), view = { ref: lines[3].ref, bytes: bytes.length, sha256: hash(bytes) };
  const cast = masters.map((file, i) => ({ ...lines[i+1], type: 'motion.clip', frames, joints: 22, fps: 30, bytes: file.length, sha256: hash(file),
    cast: { ref: lines[0].ref, sha256: lines[0].sha256, count: 2, index: i+1, view } }));
  let restored = false, reads = 0;
  context.mock.method(page, 'api', (url, { body }) => {
    if (url.endsWith('/master')) return new Response(masters[cast.findIndex(r => r.ref === body.ref)], { headers: { 'content-type': 'application/octet-stream' } });
    if (!restored) return new Response(null, { status: 404 });
    reads++;
    return new Response(bytes, { headers: { 'content-type': 'application/json' } });
  });
  const load = item => sceneOf(item, 's1', new AbortController().signal);
  for (const item of cast) assert.equal(onlyPerformer(await load(item), item).characters[0].sourceSha256, item.sha256);
  restored = true;
  const [a, b] = await Promise.all(cast.map(load));
  assert.equal(reads, 1);
  assert.equal(a, b);
  assert.equal(a.characters.length, 2);
});

function capturePoll(context) {
  const later = global.setTimeout, queue = [];
  context.mock.method(global, 'setTimeout', (work, ms, ...args) => {
    if (ms !== 4000) return later(work, ms, ...args);
    queue.push(work);
  });
  return async () => {
    for (const work of queue.splice(0)) await work();
    await page.wait();
  };
}

for (const listed of [true, false]) test('history checks ' + (listed ? 'a finished job awaiting verification' : 'a running job outside the list'), async context => {
  const tick = capturePoll(context), row = listed ? voices[0] : voices.at(-1);
  let ready = false, collected = false;
  const pending = listed ? { ...row, awaitingVerification: true } : { ...row, state: 'running' };
  context.mock.method(answers, 'list', () => {
    collected = ready;
    return { items: [listed && !ready ? pending : voices[0]], total: 45 };
  });
  context.mock.method(answers, 'inspect', () => ({ receipt: collected ? { ...row, artifacts: [row] } : pending }));
  frame = openWindow({ run: row.run, history: true });
  await until(() => document.querySelector('.hl-pane .hl-head'));
  assert.equal(page.button(t('hl.file.openShelf')), null);
  ready = true;
  await tick();
  assert.ok(page.button(t('hl.file.openShelf')), 'verified files did not arrive');
  const count = asked.length;
  await tick();
  assert.equal(asked.length, count);
});

test('a job pushed off the page still gets its files when selected later', async context => {
  const tick = capturePoll(context), row = voices[1], pending = { ...row, state: 'running', holdsGpu: true };
  let pushed = false, ready = false;
  context.mock.method(answers, 'list', () => ({ items: pushed ? [voices[0]] : [voices[0], pending], total: 45 }));
  context.mock.method(answers, 'inspect', ({ run }) => ({ receipt: run !== row.run ? voices[0] : ready ? { ...row, artifacts: [row] } : pending }));
  frame = openWindow({ history: true });
  await until(() => document.querySelector('.hl-pane .hl-head'));
  pushed = true;
  await tick();
  document.querySelectorAll('.hl-entry')[1].click();
  await until(() => document.querySelector('.hl-pane .hl-head'));
  ready = true;
  await tick();
  assert.ok(page.button(t('hl.file.openShelf')));
  assert.equal(document.querySelector('[data-go=release]'), null);
});

test('Save as on a transcript verifies the recording with its own fingerprint and size', async context => {
  const bytes = Buffer.from('original audio'), sha256 = require('node:crypto').createHash('sha256').update(bytes).digest('hex');
  const row = { ...voices[0], profile: 'asr', type: 'transcript', kind: 'text', bytes: 5 };
  const info = { ref: row.ref, kind: 'audio', bytes: bytes.length, sha256, name: 'interview.wav' };
  context.mock.method(page, 'api', () => new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }));
  const host = await fileCard(row, info);
  await host.querySelector('[data-download=file]').onclick();
  assert.equal(page.calls.findLast(call => call.url.endsWith('/master')).body.sha256, sha256);
  assert.ok(page.button(t('hl.file.saveRecording'), host));
  assert.ok(host.textContent.includes(t('hl.file.saved', { name: info.name })));
  const requests = page.calls.length;
  info.ref = voices[1].ref;
  await host.querySelector('[data-download=file]').onclick();
  assert.equal(page.calls.length, requests);
  assert.ok(host.textContent.includes(t('hl.file.noSound')));
  host.remove();
});

test('a waiting shelf keeps the first search while a job finishes', async context => {
  const tick = capturePoll(context);
  context.mock.method(answers, 'modules', () => ({ modules: [{ id: 'motion', available: true }] }));
  context.mock.method(answers, 'library', ({ limit }) => limit === 1 ? { items: [], total: 1 } :
    { items: [], total: 0, unfinished: { running: 1, waiting: 0 } });
  frame = openWindow({});
  const field = () => document.querySelector('.hl-search input[type=search]');
  await until(() => document.querySelector('[data-unfinished]'));
  page.type(field(), 'turn left');
  await tick();
  assert.ok(asked.some(a => a.action === 'library' && a.limit === 1));
  assert.equal(field()?.value, 'turn left');
  page.fire(field().closest('form'), 'submit');
  await until(() => document.querySelector('.hl-empty') && field()?.value === 'turn left');
  const count = asked.length;
  await tick();
  assert.equal(asked.length, count, 'a filtered shelf stays still');
  frame.close();
});

test('oversized video points to Show in folder and preview-only limits still suggest Save as', async () => {
  const video = await fileCard({ ...voices[0], kind: 'video', bytes: 129 * 1024 * 1024 });
  assert.equal(video.querySelector('[data-download=file]').disabled, true);
  assert.ok(video.querySelector('.hl-media').textContent.includes(t('hl.file.where')), video.textContent);
  video.remove();
  const sound = await fileCard({ ...voices[0], kind: 'audio', bytes: 50 * 1024 * 1024 });
  assert.ok(!sound.querySelector('[data-download=file]').disabled);
  assert.ok(sound.textContent.includes(t('hl.file.big')));
  sound.remove();
});

test('an idea chosen by a button, the example and clear count as written', async () => {
  try {
    // An idea chosen by a button.
    const idea = t('hl.ask.example.chair'), box = await planning();
    page.button(idea).click();
    assert.equal(box.value, idea);
    page.lens('steward');
    page.lens('workbench');
    assert.equal((await planning()).value, idea);
    page.answer = true;
    slip();
    assert.equal(backdrop(), null, 'discarding the brief clears it');

    // The example in the detailed plan.
    const openPlan = async single => {
      frame = openWindow({});
      (await until(() => document.querySelector('[data-section=brief]'))).click();
      await until(() => document.querySelector('.hl-brief'));
      if (single) {
        document.querySelector('[data-mode=single]').click();
        await until(() => document.querySelector('textarea[name=constraints]'));
      }
      return document.querySelector('textarea[name=constraints]');
    };
    let json = await openPlan(true);
    page.button(t('hl.briefExample')).click();
    const sample = json.value;
    assert.ok(sample.length > 0);
    page.lens('steward');
    page.lens('workbench');
    json = await openPlan(false);
    assert.ok(json, 'the detailed plan is kept after a view switch');
    assert.equal(json.value, sample);
    page.answer = true;
    slip();
    assert.equal(backdrop(), null);

    // Clear, on a value that did not itself count as written.
    json = await openPlan(true);
    json.value = '{"scene":[]}';
    json.closest('form').dispatchEvent(new page.Event('input'));
    assert.equal(page.button(t('hl.briefClear')).disabled, false);
    page.button(t('hl.briefClear')).click();
    assert.equal(json.value, '');
    page.lens('steward');
    page.lens('workbench');
    json = await openPlan(false);
    assert.ok(json, 'clear counts as written and keeps the detailed plan');
    assert.equal(json.value, '');
    page.answer = true;
    slip();
    assert.equal(backdrop(), null);

    // A timing key added by a button.
    json = await openPlan(true);
    const form = json.closest('form'), mode = form.querySelector('[data-time=mode]');
    mode.value = 'keys';
    form.dispatchEvent(new page.Event('input'));
    assert.equal(form.querySelector('.hl-map-keys input').disabled, false);
    page.button(t('hl.mapAdd')).click();
    assert.equal(form.querySelectorAll('.hl-map-keys li').length, 2);
    page.lens('steward');
    page.lens('workbench');
    json = await openPlan(false);
    assert.ok(json, 'a key added by a button counts as written');
    assert.equal(document.querySelector('[data-time=mode]').value, 'keys');
    assert.equal(document.querySelectorAll('.hl-map-keys li').length, 2);
    page.answer = true;
    slip();
    assert.equal(backdrop(), null);
  } finally {
    if (frame) { frame.unsaved = false; frame.close(); }
  }
});
