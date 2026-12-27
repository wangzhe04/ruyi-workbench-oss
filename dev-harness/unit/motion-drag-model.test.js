'use strict';
// Dragging a motion on its page: what the page computes by itself (public/js/motion-drag-model.js). No page, no engine.
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, walkingScene, viewFile, b64 } = require('../lib/motion-stage-fixture');
const model = load('motion-drag-model.js'), data = load('motion-stage-data.js'), math = load('motion-stage-math.js');
const near = (a, b, within, message) => assert.ok(Math.abs(a - b) <= within, `${message || ''} ${a} is not ${b}`);

// The answer of the helper for this take: everybody's places in the form of a viewer file.
async function answer({ frames = 60, first = 0, end = frames, lift = 0, joint = -1 } = {}) {
  const w = await walkingScene({ frames }), n = w.joints, long = end - first, origins = new Float32Array(long * 3), positions = new Int16Array(long * n * 3);
  for (let f = 0; f < long; f++) for (let k = 0; k < 3; k++) {
    origins[f * 3 + k] = w.world[(f + first) * n * 3 + k];
    for (let j = 0; j < n; j++) positions[(f * n + j) * 3 + k] = Math.round((w.world[((f + first) * n + j) * 3 + k] - origins[f * 3 + k] + (j === joint && k === 1 ? lift : 0)) * 1000);
  }
  return { w, first, end, origins: b64(origins), positions: b64(positions), contacts: b64(w.contacts) };
}
async function opened(options) {
  const whole = await answer(options);
  return { frames: options?.frames || 60, fps: 30, character: { name: '', joints: [...whole.w.names], parents: [...whole.w.parents], origins: whole.origins, positions: whole.positions, contacts: whole.contacts, chains: [], skeleton: 'x' } };
}

test('the picture for dragging has the figure of the engine and the things of the take, on every frame', async () => {
  const { dragScene, handles } = await model, { parseView } = await data;
  const full = parseView(await viewFile({ frames: 60 })), scene = dragScene(full, await opened());
  assert.deepEqual([scene.frames, scene.step, scene.characters.length, scene.objects.length, scene.marks.length], [60, 1, 1, 1, 2]);
  assert.ok(scene.characters[0].world instanceof Float32Array && scene.characters[0].world.length === 60 * 22 * 3, 'the places can be written into');
  assert.deepEqual(handles(scene.characters[0]), { 'left-hand': 20, 'right-hand': 21, hips: 0, 'left-foot': 7, 'right-foot': 8 });
  // A long take is thinned for the page. Its things and marks go back to the frames of the take.
  const thin = parseView(Object.assign(await viewFile({ frames: 30, fps: 15 }), { step: 2, sourceFrames: 60 })), wide = dragScene(thin, await opened());
  assert.deepEqual([wide.frames, wide.fps, wide.objects[0].positions.length, wide.marks.map(m => m.frame)], [60, 30, 180, [10, 40]]);
});

test('an answer replaces its frames and leaves the others as they were', async () => {
  const { dragScene, apply } = await model, { parseView } = await data, scene = dragScene(parseView(await viewFile()), await opened()), person = scene.characters[0], before = person.world.slice();
  apply(person, before, await answer({ first: 20, end: 30, lift: .1, joint: 20 }));
  for (const [f, up] of [[19, 0], [20, .1], [29, .1], [30, 0]]) near(person.world[(f * 22 + 20) * 3 + 1] - before[(f * 22 + 20) * 3 + 1], up, .0011, 'frame ' + f);
  apply(person, before, await answer({ first: 40, end: 45, lift: .1, joint: 20 }));
  near(person.world[(25 * 22 + 20) * 3 + 1], before[(25 * 22 + 20) * 3 + 1], 1e-6, 'an older answer is gone');
  const damaged = await answer({ first: 40, end: 45 });
  assert.throws(() => apply(person, before, { ...damaged, end: 46 }), 'an answer of the wrong length is refused');
  assert.throws(() => apply(person, before, { ...damaged, first: 58, end: 63 }));
});

test('the hand goes where the pointer goes', async () => {
  const { pull } = await model, { lookAt, perspective, multiply, project, orbitEye } = await math;
  const width = 800, height = 500, camera = { target: [0, 1, 0], yaw: .7, pitch: .3, distance: 4 };
  const matrix = multiply(perspective(32, width / height, .05, 200), lookAt(orbitEye(camera), camera.target)), from = [.3, 1.2, .4];
  const at = project(matrix, from), to = pull(matrix, from, 60, -35, width, height), now = project(matrix, to);
  near((now.x - at.x) * width, 60, .01, 'right'); near((now.y - at.y) * height, -35, .01, 'up'); near(now.w, at.w, 1e-6, 'as far away as before');
  const nearer = pull(matrix, from, 0, 50, width, height, true);
  assert.ok(project(matrix, nearer).w < at.w, 'with Shift pulling down brings it closer');
});

test('a drag is told in the directions of the person, not of the world', async () => {
  const { told } = await model;
  assert.deepEqual(told([0, .38, .36], 0), [{ way: 'up', cm: 38 }, { way: 'ahead', cm: 36 }]);
  assert.deepEqual(told([.2, 0, 0], 0), [{ way: 'left', cm: 20 }]);
  assert.deepEqual(told([.2, 0, 0], Math.PI / 2), [{ way: 'ahead', cm: 20 }]);
  assert.deepEqual(told([0, -.05, -.004], 0), [{ way: 'down', cm: 5 }]);
  assert.deepEqual(told([.001, 0, 0], 0), []);
});

test('several drags are a list, undo takes off the last, and each has its own reach', async () => {
  const { createList } = await model, list = createList(60);
  const hand = list.add('right-hand', 40, [0, 1, 0], 12);
  assert.equal(list.wire().length, 0, 'a handle that was only touched is no drag');
  hand.position = [0, 1.2, 0];
  const hips = list.add('hips', 5, [0, .9, 0], 200);
  hips.position = [0, .8, 0];
  assert.deepEqual(list.wire(), [{ part: 'right-hand', frame: 40, reach: 12, position: [0, 1.2, 0] }, { part: 'hips', frame: 5, reach: 120, position: [0, .8, 0] }]);
  assert.deepEqual([list.span(hand), list.span(hips)], [[28, 52], [0, 59]], 'what is seen on the timeline ends with the take');
  list.widen(hand, 1000); assert.equal(hand.reach, 120);
  list.widen(hand, 0); assert.equal(hand.reach, 1);
  assert.equal(list.undo(), hips); assert.equal(list.rows.length, 1);
  assert.equal(list.undo(), hand); assert.equal(list.undo(), undefined);
  for (let i = 0; i < 24; i++) assert.ok(list.add('hips', i, [0, 0, 0], 5));
  assert.equal(list.add('hips', 30, [0, 0, 0], 5), null, 'the list has an end, and says so');
});

test('the check tells both numbers, before and after, and what cannot be reached', async () => {
  const { verdict } = await model;
  const before = { slideMetres: .195, beyondDegrees: 0, beyondJoint: 'left-elbow', beyondFrame: 0 };
  const fine = verdict({ before, after: before, short: [], moved: [] });
  assert.deepEqual([fine.slide, fine.beyond, fine.issues], [{ before: 19.5, after: 19.5, worse: false }, { before: 0, after: 0, worse: false }, []]);
  const bad = verdict({ before, after: { ...before, slideMetres: .32, beyondDegrees: 36, beyondJoint: 'right-ankle', beyondFrame: 55 }, sunk: { frame: 3, metres: .04 },
    short: [{ drag: 0, part: 'right-hand', frame: 54, metres: .1407 }], moved: [{ part: 'left-foot', frame: 50, metres: .052 }] });
  assert.deepEqual([bad.slide, bad.beyond], [{ before: 19.5, after: 32, worse: true }, { before: 0, after: 36, worse: true, joint: 'right-ankle', frame: 55 }]);
  assert.deepEqual(bad.issues, [{ key: 'short', part: 'right-hand', frame: 54, cm: 14.1 }, { key: 'moved', part: 'left-foot', frame: 50, cm: 5.2 }, { key: 'floor', frame: 3, cm: 4 }]);
  assert.equal(verdict({ before, after: { ...before, beyondDegrees: 204 }, short: [], moved: [] }).beyond.after, 180);
  // A motion that had a fault already: both numbers stay, and what is new is named all the same.
  const faulty = { ...before, beyondDegrees: 11.5, beyondJoint: 'right-ankle', beyondFrame: 35 }, hidden = verdict({ before: faulty, after: faulty, short: [], moved: [],
    turned: [{ joint: 'right-hip', frame: 92, before: 0, after: 12.2 }], slipped: [{ part: 'right-foot', frame: 40, metres: .031 }] });
  assert.deepEqual([hidden.slide.worse, hidden.beyond.worse], [false, false]);
  assert.deepEqual(hidden.issues, [{ key: 'slipped', part: 'right-foot', frame: 40, cm: 3.1 }, { key: 'turned', joints: [{ joint: 'right-hip', frame: 92, before: 0, after: 12 }] }]);
  assert.deepEqual(verdict({ before, after: { ...before, beyondDegrees: 12.2, beyondJoint: 'right-hip', beyondFrame: 92 }, short: [], moved: [], turned: [{ joint: 'right-hip', frame: 92, before: 0, after: 12.2 }] }).issues, [], 'the joint that the number names is not named twice');
});

test('a hand that now goes through a table is found, one that did so before is not', async () => {
  const { dragScene, through } = await model, { parseView } = await data, scene = dragScene(parseView(await viewFile()), await opened()), person = scene.characters[0], before = person.world.slice();
  assert.deepEqual(through(scene, before, 0, 60), [], 'nothing changed');
  const { positions } = scene.objects[0], at = (20 * 22 + 21) * 3;
  for (let k = 0; k < 3; k++) person.world[at + k] = positions[k] + (k === 1 ? .15 : 0);
  assert.deepEqual(through(scene, before, 0, 60), [{ key: 'through', part: 'right-hand', thing: 'crate', frame: 20, cm: 10 }]);
  assert.deepEqual(through(scene, before, 25, 60), [], 'only the frames that were changed are looked at');
  assert.deepEqual(through(scene, person.world, 0, 60), [], 'it was like that before');
});

test('what a hand holds goes with it: it is not shown at its old place and not looked at', async () => {
  const { dragScene, carried, through } = await model, { parseView } = await data, shown = parseView(await viewFile()), reply = await opened();
  const scene = dragScene(shown, { ...reply, things: [{ name: 'crate', held: [['chest', 0, 10], ['right-hand', 10, 40]] }] }), [crate] = scene.objects, there = () => !crate.shown;
  const says = (...drags) => carried(scene, drags.map(([part, frame, reach]) => ({ part, frame, reach })));
  assert.deepEqual([says(), there()], [[], true]);
  assert.deepEqual([says(['left-hand', 20, 5], ['left-foot', 20, 5]), there()], [[], true], 'another hand and the feet leave it alone');
  assert.deepEqual([says(['right-hand', 50, 10], ['right-hand', 5, 5]), there()], [[], true], 'so does its hand while it does not hold it');
  assert.deepEqual([says(['left-hand', 20, 5], ['right-hand', 45, 6]), there()], [[{ key: 'carried', thing: 'crate', part: 'right-hand' }], false]);
  assert.deepEqual([says(['hips', 5, 3]), there()], [[{ key: 'carried', thing: 'crate', part: 'hips' }], false], 'the hips take the whole body along');
  const person = scene.characters[0], before = person.world.slice(), at = (20 * 22 + 21) * 3;
  for (let k = 0; k < 3; k++) person.world[at + k] = crate.positions[k];
  assert.deepEqual(through(scene, before, 0, 60), [], 'nothing is said about a place that it will not have');
  assert.ok(!shown.objects[0].shown, 'the take beside it is not touched');
  says(); assert.ok(there() && through(scene, before, 0, 60).length === 1, 'taken back, it stands there again');
  assert.deepEqual(carried(dragScene(shown, reply), [{ part: 'hips', frame: 5, reach: 3 }]), []);
});

test('leaving loses nothing: the list of a take comes back, and only a sound one', async () => {
  const { savedDrags, saveDrags, createList } = await model, rows = new Map(), storage = { getItem: k => rows.get(k) ?? null, setItem: (k, v) => rows.set(k, v), removeItem: k => rows.delete(k) };
  const take = 'a'.repeat(64), list = createList(60), hips = list.add('hips', 5, [0, .9, 0], 9), save = (of, key) => saveDrags(of, list, key, storage), back = (of, frames = 60) => savedDrags(of, frames, storage);
  hips.position = [0, .8, 0]; hips.typed = true;
  save(take);
  const drags = [{ id: hips.id, part: 'hips', frame: 5, reach: 9, position: [0, .8, 0], from: [0, .9, 0] }];
  assert.deepEqual(back(take), { key: '', drags });
  assert.deepEqual(back('b'.repeat(64)).drags, []);
  assert.deepEqual(back(take, 4).drags, [], 'a frame the take does not have');
  for (let i = 0; i < 30; i++) save(String(i).padStart(64, '0'));
  assert.ok(Object.keys(JSON.parse([...rows.values()][0])).length <= 20, 'the oldest leave');
  list.undo(); save('29'.padStart(64, '0'));
  assert.deepEqual(back('29'.padStart(64, '0')).drags, []);
  rows.set([...rows.keys()][0], '{broken'); assert.deepEqual(back(take).drags, []);
  saveDrags(take, list, '', { getItem() { throw Error('no'); }, setItem() { throw Error('no'); } });
});

test('two windows with the same take do not take drags from each other', async () => {
  const { savedDrags, saveDrags, createList } = await model, rows = new Map(), storage = { getItem: k => rows.get(k) ?? null, setItem: (k, v) => rows.set(k, v) }, take = 'a'.repeat(64);
  const window = () => createList(60, savedDrags(take, 60, storage).drags), save = (list, key) => saveDrags(take, list, key, storage), there = () => savedDrags(take, 60, storage).drags.map(d => d.part + '@' + d.frame).join();
  const pull = (list, part, frame) => { list.add(part, frame, [0, 1, 0], 9).position = [0, 1.2, 0]; save(list); }, mine = window(), other = window();
  pull(mine, 'right-hand', 40); pull(mine, 'left-hand', 50);
  pull(other, 'right-foot', 20);
  assert.equal(there(), 'right-hand@40,left-hand@50,right-foot@20', 'both lists are there');
  pull(mine, 'left-foot', 30);
  other.undo(); save(other);
  assert.equal(there(), 'right-hand@40,left-hand@50,left-foot@30', 'a window takes back its own only');
  // Kept: those of this window are asked for under a key and leave together. Whoever comes back meanwhile sees them and not the rest.
  pull(other, 'hips', 10);
  save(mine, 'c'.repeat(32));
  assert.deepEqual([savedDrags(take, 60, storage).key, there()], ['c'.repeat(32), 'right-hand@40,left-hand@50,left-foot@30']);
  saveDrags(take, { ...mine, rows: [] }, '', storage);
  assert.deepEqual([savedDrags(take, 60, storage).key, there()], ['', 'hips@10']);
});

test('M3 shared revisions survive stale writes and cleanup in either window', async () => {
  const { savedDrags, saveDrags, createList } = await model;
  const db = new Map(), storage = { getItem: k => db.get(k), setItem: (k, v) => db.set(k, v) };
  const read = () => savedDrags('take', 60, storage), open = () => createList(60, read().drags);
  const save = (list, key) => saveDrags('take', list, key, storage);
  const a = open(), key = 'b'.repeat(32);
  a.add('left-hand', 10, [0,1,0], 15).position = [0,2,0]; save(a);
  const b = open(), stale = open();
  save(a, key);
  b.widen(b.rows[0], 25); save(b);
  assert.equal(read().key, key, 'pending key lost');
  assert.equal(read().drags[0].reach, 15);
  save({ ...a, rows: [] });
  assert.equal(read().drags[0].reach, 25);
  stale.add('hips', 20, [0,1,0], 10).position = [0,2,0]; save(stale);
  assert.deepEqual(read().drags.map(d => d.reach), [25,10]);
  const c = open(), d = open();
  c.widen(c.rows[0], 30); save(c);
  d.add('right-hand', 10, [0,1,0], 9).position = [0,2,0]; save(d);
  assert.equal(read().drags.find(r => r.part === 'left-hand').reach, 30);
});

test('S5 invalid contact masks are rejected before replacing the pose', async () => {
  const { dragScene, apply } = await model, { parseView } = await data;
  const [person] = dragScene(parseView(await viewFile()), await opened()).characters;
  const before = person.world.slice(), full = await answer({ lift: .1, joint: 20 });
  for (const mask of [new Uint8Array(59), new Uint8Array(60).fill(16)])
    assert.throws(() => apply(person, before, { ...full, contacts: b64(mask) }));
  assert.deepEqual(person.world, before);
});

test('S6 floor issue names the affected foot', async () => {
  const { verdict } = await model, metrics = { slideMetres: 0, beyondDegrees: 0 };
  const r = verdict({ before: metrics, after: metrics, short: [], moved: [], sunk: { frame: 1, metres: .04, part: 'right-foot' } });
  assert.equal(r.issues[0].part, 'right-foot');
});

test('S7 separated preview intervals leave the gap alone', async () => {
  const { dragScene, apply } = await model, { parseView } = await data;
  const [person] = dragScene(parseView(await viewFile()), await opened()).characters, before = person.world.slice();
  const intervals = await Promise.all([1,50].map(first => answer({ first, end: first+4, joint: 20, lift: .1 })));
  apply(person, before, { intervals });
  for (const f of [2,25,51]) {
    const i = (f*22+20)*3+1;
    near(person.world[i]-before[i], f === 25 ? 0 : .1, .001);
  }
});
