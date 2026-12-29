'use strict';
// The page side of HyperLink modules: what loads when, which way the imports point, and how a result of a module is shown
// that is only known by its declaration.
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '../../ruyi-workbench/app/public'), js = path.join(root, 'js');
const load = file => import(pathToFileURL(path.join(js, file)).href);
const source = file => readFileSync(path.join(root, file), 'utf8');
// Static imports only: `import()` is exactly what may stay out of a closure.
const importsOf = file => [...source(file).matchAll(/^\s*(?:import|export)\s[^;]*?from\s*'(\.[^']+)'/gm)].map(m => path.posix.join(path.posix.dirname(file), m[1]));
function closure(start) {
  const seen = new Set(), queue = [start];
  while (queue.length) { const file = queue.pop(); if (seen.has(file)) continue; seen.add(file); queue.push(...importsOf(file)); }
  return seen;
}
const own = set => [...set].map(f => path.posix.basename(f)).filter(f => /^(hyperlink|motion-stage)/.test(f)).sort();
// Shared by every module. Nothing here may know a motion.
const core = ['hyperlink-alignment.js', 'hyperlink-anchor-model.js', 'hyperlink-anchors.js', 'hyperlink-cards.js', 'hyperlink-controls.js', 'hyperlink-core.js', 'hyperlink-files.js',
  'hyperlink-findings.js', 'hyperlink-home.js', 'hyperlink-making.js', 'hyperlink-open.js', 'hyperlink-orchestration.js', 'hyperlink-pictures.js', 'hyperlink-project.js', 'hyperlink-rename.js',
  'hyperlink-timeline.js', 'hyperlink-transfer.js'];

test('the home page loads the opener only, no panel and no 3D player', () => {
  assert.deepEqual(own(closure('app.js')), ['hyperlink-open.js']);
  const html = source('index.html');
  assert.ok(!/<(?:script|link)[^>]+(?:hyperlink|motion-stage)[^>]*\.js/.test(html), 'no script tag and no preload either');
});

test('the core imports no module panel, and each rich part is fetched on demand', () => {
  for (const file of core) {
    const foreign = own(closure('js/' + file)).filter(f => !core.includes(f));
    assert.deepEqual(foreign, [], file);
  }
  assert.match(source('js/hyperlink-project.js'), /motion:\(\)=>import\('\.\/hyperlink-motion\.js'\)/);
  assert.match(source('js/hyperlink-project.js'), /await import\('\.\/hyperlink-timeline\.js'\)/);
  // Opening a take does not wait for the player's drawing code, the player does not wait for the body builder.
  const panel = own(closure('js/hyperlink-motion.js'));
  assert.ok(panel.includes('hyperlink-look.js') && !panel.includes('motion-stage.js') && !panel.includes('motion-stage-gl.js'));
  assert.ok(!panel.includes('hyperlink-brief.js') && !panel.includes('hyperlink-timeline.js'));
  assert.deepEqual(own(closure('js/motion-stage-worker.js')), ['motion-stage-body.js', 'motion-stage-math.js', 'motion-stage-proportions.js', 'motion-stage-worker.js']);
  // Every file is still reachable from the opener, so nothing is dead.
  const all = readdirSync(js).filter(f => /^(hyperlink|motion-stage)/.test(f)), reached = new Set(), queue = ['js/hyperlink-open.js', 'js/chat-render-primitives.js'];
  while (queue.length) {
    const file = queue.pop();
    if (reached.has(file)) continue;
    reached.add(file);
    queue.push(...importsOf(file), ...[...source(file).matchAll(/(?:import\(|new URL\()'\.\/([^']+)'/g)].map(m => 'js/' + m[1]));
  }
  assert.deepEqual(all.filter(f => !reached.has('js/' + f)), []);
});

test('no module text is ever written as markup', () => {
  for (const file of readdirSync(js).filter(f => /^(hyperlink|motion-stage)/.test(f))) {
    assert.ok(!/\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write|\beval\(|new Function/.test(source('js/' + file)), file);
  }
});

test('names and reasons of a component become one short plain line', async () => {
  const { plain, moduleName, kindOf, lasts } = await load('hyperlink-cards.js');
  assert.equal(plain(' <b>hi</b>\n\tthere\u202e\u200b '), '<b>hi</b> there');
  assert.equal(plain('x'.repeat(500)).length, 80);
  for (const value of [null, 7, {}, ['a']]) assert.equal(plain(value), '');
  assert.equal(moduleName({ id: 'my-voice', source: 'declared', name: 'Voice\u0000 <i>1</i>' }), 'Voice <i>1</i>');
  assert.equal(moduleName({ id: 'my-voice', source: 'declared', name: '' }), 'my-voice');
  // A component cannot borrow the name of a built-in module by its id.
  assert.equal(moduleName({ id: 'motion', source: 'declared', name: 'Not motion' }), 'Not motion');
  assert.deepEqual([{ kind: 'audio' }, { type: 'audio.speech' }, { type: 'subtitle' }, { type: 'motion.clip' }, { kind: 'script', type: 'exe' }, {}].map(kindOf),
    ['audio', 'audio', 'text', 'model', 'data', 'data']);
  assert.deepEqual([850, 12340, 125000].map(lasts), ['0.85 s', '12.3 s', '2:05']);
});

test('a waiting, running, failed or finished job says so in one line', async () => {
  const { stateLine, isPending } = await load('hyperlink-cards.js');
  // Without a loaded language the texts are their keys, which is what is compared here.
  const key = row => stateLine(row).replace(/[[\]]/g, '');
  assert.equal(key({ state: 'running', stage: 'queued', queue: { lane: 'gpu', ahead: 2 } }), 'hl.run.ahead');
  assert.equal(key({ state: 'running', stage: 'queued', queue: { lane: 'gpu', ahead: 0 } }), 'hl.run.next');
  assert.equal(key({ state: 'running', queue: { lane: 'studio' } }), 'hl.run.waiting');
  assert.equal(key({ state: 'running', stage: 'generating', progress: .426 }), 'hl.run.working · hl.run.stage.generating · 43%');
  assert.equal(key({ state: 'running', stage: 'mixing the <b>voices</b>', progress: 7 }), 'hl.run.working · mixing the <b>voices</b>');
  assert.equal(key({ state: 'cancelling' }), 'hl.run.stopping');
  assert.equal(key({ state: 'failed' }), 'hl.state.failed');
  assert.deepEqual(['submitting', 'running', 'done', 'failed', 'unknown'].map(state => isPending({ state })), [true, true, false, false, false]);
});

test('any delivered file can be put on a timeline: alone on a new one, as a layer on an existing one', async () => {
  const { trackPlace, refText } = await load('hyperlink-core.js');
  const run = 'a'.repeat(32), head = 'b'.repeat(32), row = { run, ref: `rlink:${run}:0`, digest: 'c'.repeat(64), sha256: 'd'.repeat(64) };
  const now = { revision: 3, latestRevision: 3, run: head, ref: `rlink:${head}:1`, digest: 'e'.repeat(64) };
  assert.deepEqual(trackPlace(row, 'main', { revision: 0, latestRevision: 0 }, { atMs: 500, lane: 'audio' }),
    { track: 'main', run, ref: row.ref, digest: row.digest, expectedRevision: 0, layers: [{ ref: row.ref, atMs: 0, lane: 'main' }] });
  assert.deepEqual(trackPlace(row, 'main', now, { atMs: 500, lane: 'audio', outMs: 900 }),
    { track: 'main', run: head, ref: now.ref, digest: now.digest, expectedRevision: 3, preserveLayers: true, addLayer: { ref: row.ref, atMs: 500, lane: 'audio', outMs: 900 } });
  for (const [r, track, h, o] of [[{ ...row, digest: '' }, 'main', now, {}], [row, 'Main track', now, {}], [row, 'main', { ...now, latestRevision: 4 }, {}],
    [row, 'main', { ...now, run }, {}], [{ ...row, ref: now.ref }, 'main', now, {}], [row, 'main', now, { atMs: -1 }]]) assert.equal(trackPlace(r, track, h, o), null);
  assert.equal(refText({ kind: 'ref', item: row, ref: row.ref, sha256: row.sha256 }), row.ref);
  assert.equal(refText({ kind: 'ref', item: row, ref: row.ref, sha256: 'f'.repeat(64) }), null);
});

test('word times of a voice component are accepted, invented precisions are not', async () => {
  const { timedLayer } = await load('hyperlink-core.js'), run = 'a'.repeat(32);
  const layer = { type: 'audio.speech', precision: 'word', index: 1, ref: `rlink:${run}:0`, sha256: 'd'.repeat(64), cues: [{ index: 0, startMs: 0, endMs: 90, sourceStartMs: 0, sourceEndMs: 90 }] };
  assert.equal(timedLayer(layer), true);
  for (const change of [{ precision: 'phoneme' }, { type: 'audio.speech', precision: 'cue' }, { type: 'motion.clip' }, { cues: [] }]) assert.equal(timedLayer({ ...layer, ...change }), false);
});

test('a chat card of an unknown module shows its state and never trusts its shape', async () => {
  const { moduleSummary } = await load('chat-render-primitives.js'), t = (key, values) => key + (values ? JSON.stringify(values) : '');
  const rlink = { schema: 'ruyi.hyperlink.v1', profile: 'my-voice', run: 'a'.repeat(32), state: 'done', artifacts: [{ role: 'master' }, { role: 'master' }, { role: 'preview' }] };
  assert.deepEqual(moduleSummary({ rlink }, t), ['hl.state.done', 'hl.card.files{"n":2}']);
  assert.deepEqual(moduleSummary({ rlink: { ...rlink, state: 'running', stage: 'queued', queue: { ahead: 3 } } }, t), ['hl.run.ahead{"n":3}']);
  assert.deepEqual(moduleSummary({ rlink: { ...rlink, state: 'failed', reason: '<script>' } }, t), ['hl.state.failed']);
  for (const change of [{ schema: 'x' }, { profile: 'motion' }, { profile: '<b>' }, { run: '../x' }, { profile: 7 }]) assert.deepEqual(moduleSummary({ rlink: { ...rlink, ...change } }, t), []);
  assert.deepEqual(moduleSummary(null, t), []);
});

test('every tool of the engine that leaves a receipt has a card, also one that is new', async () => {
  const { hyperlinkSummary } = await load('chat-render-primitives.js'), t = key => key;
  const master = { role: 'master', type: 'motion.clip', joints: 77, frames: 60 }, receipt = (operation, artifacts) => ({ ok: true, rlink: { schema: 'ruyi.hyperlink.v1', profile: 'motion', run: 'a'.repeat(32), state: 'done', operation, artifacts, checks: [] } });
  for (const tool of ['motion_scene', 'motion_fit', 'motion_perform', 'motion_later'])
    assert.deepEqual(hyperlinkSummary('toolbox_kimodo__' + tool, receipt(tool, [master]), t), ['hyperlink.motion'], tool);
  // Beats and words of a sound: a finished job without a take still says that it is finished.
  assert.deepEqual(hyperlinkSummary('toolbox_kimodo__motion_listen', receipt('motion_listen', [{ role: 'metadata', type: 'sound.report' }]), t), ['hl.state.done']);
  // What could not be used of a report is said, and a take that does not fit is not just another finished motion.
  const odd = receipt('motion_editor_import', [{ role: 'metadata', type: 'editor.report' }]); odd.rlink.differs = ['report'];
  assert.deepEqual(hyperlinkSummary('toolbox_kimodo__motion_editor_import', odd, t), ['hl.partUnread']);
  for (const [status, label] of [['inconclusive', 'hl.fitSome'], ['not_verified', 'hl.draftUnchecked']]) {
    const fit = receipt('motion_fit', [master]); fit.rlink.checks = [{ name: 'fit_takes', status }];
    assert.deepEqual(hyperlinkSummary('toolbox_kimodo__motion_fit', fit, t), ['hyperlink.motion', label]);
  }
  // The receipt decides, but only one that came through the engine of the workbench. Another program may write the same words.
  for (const name of ['other__motion_scene', 'toolbox_other__motion_scene', 'toolbox_kimodo__', 'motion_scene', 'toolbox_kimodo__x y'])
    assert.deepEqual(hyperlinkSummary(name, receipt('motion_scene', [master]), t), [], name);
  for (const change of [{ schema: 'x' }, { profile: 'my-voice' }, { profile: 'toString' }]) {
    const wrong = receipt('motion_scene', [master]); Object.assign(wrong.rlink, change);
    assert.deepEqual(hyperlinkSummary('toolbox_kimodo__motion_scene', wrong, t), []);
  }
});

test('a saved timeline with files of any component can be restored: the page has the rule of the server', async () => {
  const { checkedManifest } = await load('hyperlink-core.js');
  const sort = v => Array.isArray(v) ? v.map(sort) : !v || typeof v !== 'object' ? v : Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])]));
  const sign = body => ({ ...body, checksum: createHash('sha256').update(JSON.stringify(sort(body))).digest('hex') });
  const take = { key: 'a1', type: 'motion.clip', role: 'master', profile: 'motion', sha256: 'c'.repeat(64), bytes: 1200, frames: 60, fps: 30 };
  const voice = { key: 'a2', type: 'audio.speech', role: 'master', profile: 'tts', sha256: 'd'.repeat(64), bytes: 200, durationMs: 1500 };
  const book = (first, second) => sign({ schema: 'ruyi.hyperlink.selection.v1', track: 'main', revision: 1, primary: 'a1', assets: [first, second],
    layers: [{ key: 'a1', lane: 'main', atMs: 0, inMs: 0, outMs: 2000 }, { key: 'a2', lane: 'audio', atMs: 0, inMs: 0, outMs: 1500 }] });
  assert.equal(await checkedManifest(book(take, voice)), true, 'a take with a spoken line');
  assert.equal(await checkedManifest(book(take, { ...voice, profile: 'my-pictures', type: 'image', width: 1024, height: 768 })), true, 'a picture of a declared component');
  assert.equal(await checkedManifest(book({ ...take, candidate: 12 }, voice)), true, 'the twelfth car of a fit');
  for (const wrong of [{ profile: '<b>' }, { profile: '../x' }, { profile: '' }, { profile: 7 }, { profile: 'x'.repeat(41) }, { path: 'C:/x' }, { bytes: 0 }])
    assert.equal(await checkedManifest(book(take, { ...voice, ...wrong })), false, JSON.stringify(wrong));
  for (const candidate of [0, 13, '2']) assert.equal(await checkedManifest(book({ ...take, candidate }, voice)), false);
  assert.equal(await checkedManifest(book(take, { ...voice, candidate: 1 })), false, 'only a batch has numbers');
});

test('every text of the panel and the player exists in both languages', () => {
  const [zh, en] = ['zh-CN', 'en-US'].map(l => JSON.parse(source(`locales/${l}.json`)));
  const need = new Set();
  for (const file of readdirSync(js).filter(f => /^motion-stage/.test(f))) for (const m of source('js/' + file).matchAll(/\btext\(\s*'([a-zA-Z][\w.]*[\w])'/g)) need.add('hl.stage.' + m[1]);
  const groups = { 'stage.angle': ['corner', 'front', 'side', 'top'], 'stage.angleFull': ['corner', 'front', 'side', 'top'], 'stage.layout': ['side', 'over'], 'stage.layoutFull': ['side', 'over'],
    'stage.shape': ['body', 'bones', 'both'], 'stage.trail': ['hands', 'feet', 'hips', 'head'], 'stage.mark': ['key', 'warning', 'review', 'seam', 'event', 'takeoff', 'landing', 'contact'],
    kind: ['audio', 'video', 'image', 'text', 'model', 'data'], module: ['motion', 'reference', 'asr', 'asset', 'generated'], 'ask.example': ['chair', 'car', 'sword', 'wave'],
    'run.stage': ['starting', 'loading', 'generating', 'analyzing', 'rendering', 'exporting', 'checking'], precision: ['word', 'cue', 'chunk', 'energy', 'declared', 'unknown'],
    run: ['askContinue', 'askContinueDraft', 'askWhy', 'askWhyDraft'] };
  for (const [group, names] of Object.entries(groups)) for (const name of names) need.add(`hl.${group}.${name}`);
  for (const key of need) assert.ok(zh[key] && en[key], key);
});

test('several viewers wait for one file, and only the last one to leave gives it up', async () => {
  const { remember } = await load('hyperlink-look.js'), pause = () => new Promise(resolve => setTimeout(resolve, 5));
  let runs = 0, finish, stopped = 0;
  const load1 = signal => { runs++; return new Promise((resolve, reject) => { finish = resolve; signal.addEventListener('abort', () => { stopped++; reject(signal.reason); }); }); };
  // The next view opens in the same moment as the one before closes: it gets the file and no error.
  const first = new AbortController(), second = new AbortController(), third = new AbortController();
  const one = remember('take', load1, first.signal);
  first.abort();
  const two = remember('take', load1, second.signal), three = remember('take', load1, third.signal);
  await assert.rejects(one, { name: 'AbortError' });
  await pause();
  assert.deepEqual([runs, stopped], [1, 0]);
  // Closing one of two viewers leaves the other alone.
  third.abort();
  await assert.rejects(three, { name: 'AbortError' });
  await pause();
  finish('scene');
  assert.equal(await two, 'scene');
  assert.equal(await remember('take', load1, new AbortController().signal), 'scene', 'an opened take stays');
  // Nobody waits any more: the reading ends, and the next one starts fresh.
  const alone = new AbortController(), four = remember('other', load1, alone.signal);
  alone.abort();
  await assert.rejects(four, { name: 'AbortError' });
  await pause();
  assert.deepEqual([runs, stopped], [2, 1]);
  const failing = () => { runs++; return Promise.reject(Error('gone')); };
  await assert.rejects(remember('bad', failing), /gone/);
  await assert.rejects(remember('bad', failing), /gone/);
  assert.equal(runs, 4, 'a failure is not remembered');
});

test('a performer of a scene finds the films and the viewer file of everybody', async () => {
  const { castOf, viewerOf, matchingPreviews, performerName } = await load('hyperlink-model.js'), { onlyPerformer } = await load('hyperlink-look.js');
  const hex = (c, n = 64) => c.repeat(n), run = hex('a', 32), whole = { ref: 'rlink:' + run + ':9', sha256: hex('9') };
  const film = { type: 'video', role: 'preview', ref: 'rlink:' + hex('b', 32) + ':0', sha256: hex('7'), sourceSha256: whole.sha256, sourceFps: 30, sourceStart: 0, sourceEnd: 60, fps: 30, frames: 60 };
  const row = (n, more) => ({ run, ref: 'rlink:' + run + ':' + n, sha256: hex(String(n)), type: 'motion.clip', role: 'master', state: 'done', frames: 60, fps: 30, joints: 77, performer: n === 1 ? 'driver' : 'guest',
    previews: [film], cast: { ...whole, index: n, count: 2, view: { ref: 'rlink:' + run + ':8', sha256: hex('8'), bytes: 100 } }, ...more });
  const one = row(1), two = row(2);
  assert.equal(matchingPreviews(two).length, 1, 'the film of the scene shows this performer too');
  assert.equal(matchingPreviews({ ...two, cast: undefined }).length, 0);
  assert.deepEqual([viewerOf(one).index, viewerOf(two).index, viewerOf(two).sha256], [1, 2, hex('8')]);
  assert.equal(viewerOf({ ...two, cast: undefined }), null);
  assert.equal(performerName(two), 'guest');
  // Numbers and references that do not belong together are not a scene.
  for (const cast of [{ index: 3 }, { count: 1 }, { index: 0 }, { ref: 'rlink:' + hex('c', 32) + ':9' }, { sha256: 'x' }, { count: 99 }]) assert.equal(castOf(row(2, { cast: { ...two.cast, ...cast } })), null, JSON.stringify(cast));
  assert.equal(performerName({ performer: '<b>' }), '');
  const scene = { characters: [{ name: 'driver' }, { name: 'guest' }], objects: [{ name: 'cup' }], marks: [{ character: 0 }, { character: 1 }, { character: null }] };
  assert.deepEqual(onlyPerformer(scene, two, false), { characters: [{ name: 'guest' }], objects: [], marks: [{ character: 1 }, { character: null }] });
  assert.equal(onlyPerformer(scene, two).objects.length, 1);
  assert.equal(onlyPerformer(scene, { ...two, cast: undefined }), scene);
});

test('a take is called by what the engine did, whatever was measured about it', async () => {
  const { opName } = await load('hyperlink-controls.js'), key = row => opName(row).replace(/^\[|\]$/g, '');
  const measured = { startSupport: 'both', averageSpeedMetresPerSecond: 1.2 };
  for (const operation of ['motion_keyframe', 'motion_scene', 'motion_fit', 'motion_perform', 'motion_listen', 'kimodo_generate']) {
    assert.equal(key({ operation, profile: measured }), key({ operation, profile: 'motion' }), operation);
    assert.equal(key({ operation, profile: measured }), 'hl.' + operation);
  }
  assert.equal(opName({ operation: 'voice_generate', profile: 'my-voice' }), 'voice generate');
});
