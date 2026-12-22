'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, walkingScene, viewFile, motionFile, npy, zip, arrayBuffer, b64 } = require('../lib/motion-stage-fixture');
const data = load('motion-stage-data.js'), math = load('motion-stage-math.js'), body = load('motion-stage-body.js'), scenes = load('motion-stage-scene.js');
const near = (a, b, within, message) => assert.ok(Math.abs(a - b) <= within, `${message || ''} ${a} is not ${b}`);
const refuses = async (change, code) => {
  const { parseView } = await data, file = await viewFile({ frames: 12 });
  change(file);
  assert.throws(() => parseView(JSON.stringify(file)), error => error.code === code, `${change} should be refused as ${code}`);
};

test('the viewer file and the motion file describe the same figure', async () => {
  const { parseView, parseMotion, samplePose } = await data, w = await walkingScene();
  const view = parseView(JSON.stringify(await viewFile())), take = await parseMotion(arrayBuffer(await motionFile()), { fps: 30 });
  const packed = await parseMotion(arrayBuffer(await motionFile({ deflate: true })), { fps: 30 });
  for (const scene of [view, take, packed]) {
    assert.equal(scene.frames, 60);
    assert.equal(scene.characters[0].count, 22);
    assert.deepEqual([...scene.characters[0].contacts], [...w.contacts]);
    for (const f of [0, 17, 59]) samplePose(scene.characters[0], 60, f).forEach((v, i) => near(v, w.world[f * 66 + i], .0011, 'joint'));
  }
  assert.equal(take.characters[0].skeleton, 'smplx22');
  assert.deepEqual(view.marks.map(m => [m.frame, m.end, m.kind, m.label]), [[5, 6, 'key', '左脚踩实'], [20, 26, 'warning', 'foot slides']]);
});

test('between two frames the pose is mixed, on a frame and past the end it is exact', async () => {
  const { parseView, samplePose, sampleThing, sampleCamera } = await data, scene = parseView(await viewFile({ frames: 20 })), person = scene.characters[0];
  const a = samplePose(person, 20, 4), b = samplePose(person, 20, 5), half = samplePose(person, 20, 4.5);
  half.forEach((v, i) => near(v, (a[i] + b[i]) / 2, 1e-5));
  assert.deepEqual([...samplePose(person, 20, 99)], [...samplePose(person, 20, 19)]);
  assert.deepEqual([...samplePose(person, 20, -3)], [...samplePose(person, 20, 0)]);
  const at = sampleThing(scene.objects[0], 20, 7.5, { position: new Float32Array(3), rotation: new Float32Array(4) });
  assert.deepEqual([...at.position, ...at.rotation], [1, .25, .5, 0, 0, 0, 1]);
  assert.deepEqual(sampleCamera(scene.cameras[0], 5), { position: [.5, 1, 4], lookAt: [0, 1, 0], fov: 35 });
  assert.equal(sampleCamera(scene.cameras[0], 50).fov, 40);
});

test('a damaged or oversized viewer file is refused as a whole', async () => {
  await refuses(f => { f.schema = 'ruyi.motion.view.v2'; }, 'schema');
  await refuses(f => { f.fps = 0; }, 'fps');
  await refuses(f => { f.frames = 9601; }, 'frames');
  await refuses(f => { f.characters = []; }, 'characters');
  await refuses(f => { f.characters = Array(17).fill(f.characters[0]); }, 'characters');
  await refuses(f => { f.objects = Array(65).fill(f.objects[0]); }, 'objects');
  await refuses(f => { f.characters[0].parents[3] = 3; }, 'skeleton');
  await refuses(f => { f.characters[0].parents.pop(); }, 'skeleton');
  await refuses(f => { f.characters[0].joints = Array(257).fill('x'); }, 'joints');
  await refuses(f => { f.characters[0].positions = f.characters[0].positions.slice(8); }, 'size');
  await refuses(f => { f.characters[0].positions = '*'.repeat(f.characters[0].positions.length); }, 'encoding');
  await refuses(f => { f.characters[0].origins = b64(new Float32Array(36).fill(NaN)); }, 'number');
  await refuses(f => { f.objects[0].rotations = b64(new Float32Array(48)); }, 'number');
  await refuses(f => { f.objects[0].shape = { type: 'mesh', size: [1] }; }, 'shape');
  await refuses(f => { f.objects[0].shape = { type: 'points', points: Array(3 * 2049).fill(0) }; }, 'shape');
  const { parseView } = await data;
  assert.throws(() => parseView('{'), error => error.code === 'json');
  assert.throws(() => parseView('null'), error => error.code === 'schema');
});

test('optional and unknown fields never break the file, and names are one plain line', async () => {
  const { parseView, plainName } = await data, file = await viewFile({ frames: 12 });
  Object.assign(file, { somethingNew: { a: 1 }, step: 2, sourceFrames: 23, marks: [{ frame: 3, kind: 'brand-new', label: 'x' }, { frame: 99 }, null, { frame: 4, sourceFrame: 8, kind: 'seam', endFrame: 2 }] });
  file.characters[0].name = '<img src=x onerror=alert(1)>\n\u202eevil ' + 'n'.repeat(200);
  file.cameras.push({ name: 'broken', keys: [{ frame: 1, position: [0, 0], lookAt: [0, 0, 0], fov: 30 }] });
  const scene = parseView(file);
  assert.equal(scene.step, 2);
  assert.equal(scene.sourceFrames, 23);
  assert.deepEqual(scene.marks.map(m => [m.frame, m.kind, m.sourceFrame, m.end]), [[3, 'event', 6, 4], [4, 'seam', 8, 5]]);
  assert.equal(scene.cameras.length, 1);
  assert.equal(scene.characters[0].name.length, 80);
  assert.ok(!/[\n\u202e]/.test(scene.characters[0].name));
  assert.equal(plainName(12, 'joint 1'), 'joint 1');
});

test('a motion file only counts with positions of a known skeleton', async () => {
  const { parseMotion, readNpy, skeletons } = await data, w = await walkingScene({ frames: 8 });
  const wrap = async (entries, code) => assert.rejects(parseMotion(arrayBuffer(zip(entries))), error => error.code === code, code);
  await wrap([['foot_contacts.npy', npy(new Float32Array(32), [8, 4], '<f4')]], 'motion');
  await wrap([['posed_joints.npy', npy(new Float32Array(8 * 21 * 3), [8, 21, 3], '<f4')]], 'skeleton');
  await wrap([['posed_joints.npy', npy(new Float32Array(8 * 22 * 3).fill(Infinity), [8, 22, 3], '<f4')]], 'number');
  await wrap([['posed_joints.npy', Buffer.from('not an array at all')]], 'npy');
  await assert.rejects(parseMotion(new ArrayBuffer(4)), error => error.code === 'zip');
  await assert.rejects(parseMotion(arrayBuffer(await motionFile({ frames: 8 })).slice(0, 900)), error => error.code === 'zip');
  assert.throws(() => readNpy(npy(new Float32Array(3), [4], '<f4')), error => error.code === 'npy');
  // Contacts of another length are left out, the figure still opens.
  const scene = await parseMotion(arrayBuffer(zip([['posed_joints.npy', npy(w.world, [8, 22, 3], '<f4')], ['foot_contacts.npy', npy(new Float32Array(20), [5, 4], '<f4')]])));
  assert.equal(scene.characters[0].contacts, null);
  for (const [n, s] of Object.entries(skeletons)) {
    assert.equal(s.joints.length, Number(n));
    assert.equal(s.parents.length, Number(n));
    assert.ok(s.parents.every((p, i) => i ? p >= 0 && p < i : p === -1), s.id);
    assert.equal(new Set(s.joints).size, Number(n));
  }
});

test('rotations, projection and framing agree with each other', async () => {
  const { quatOfFrame, rotate, frameY, quatMul, conjugate, project, perspective, lookAt, multiply, orbitEye, fitDistance, normal, cross } = await math;
  for (const [y, x] of [[[0, 1, 0], [1, 0, 0]], [[.3, -.8, .2], [.1, .4, -1]], [[0, -1, 0], [1, 0, .1]], [[-1, .01, 0], [0, 0, -1]]]) {
    const frame = frameY(y, x), q = quatOfFrame(frame);
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((axis, i) => rotate(q, axis).forEach((v, k) => near(v, frame[i][k], 1e-9)));
    quatMul(q, conjugate(q)).forEach((v, k) => near(v, k === 3 ? 1 : 0, 1e-9));
    cross(frame[0], frame[1]).forEach((v, k) => near(v, frame[2][k], 1e-9));
  }
  assert.deepEqual(normal([0, 0, 0]), [0, 1, 0]);
  const view = { target: [2, 1, -3], yaw: .7, pitch: .2, distance: 5 }, eye = orbitEye(view);
  const matrix = multiply(perspective(32, 1.6, .1, 100), lookAt(eye, view.target)), middle = project(matrix, view.target);
  near(middle.x, .5, 1e-6); near(middle.y, .5, 1e-6); near(middle.w, 5, 1e-6);
  assert.equal(project(matrix, eye.map((v, i) => v * 2 - view.target[i])), null, 'a point behind the eye has no place on the picture');
  // Seen from the front, the character's left (+X) is on the right side of the picture.
  const front = multiply(perspective(32, 1, .1, 100), lookAt(orbitEye({ target: [0, 1, 0], yaw: 0, pitch: 0, distance: 4 }), [0, 1, 0]));
  assert.ok(project(front, [.5, 1, 0]).x > .5);
  // Whatever the shape of the picture, the figure fits.
  for (const aspect of [.5, 1, 2.4]) {
    const need = { tall: 1, wide: 1.4 }, distance = fitDistance(need, 32, aspect), m = multiply(perspective(32, aspect, .1, 100), lookAt([0, 1, distance], [0, 1, 0]));
    for (const p of [[1.4, 1, 0], [-1.4, 1, 0], [0, 2, 0], [0, 0, 0]]) { const at = project(m, p); assert.ok(at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1, `${aspect}: ${p}`); }
  }
});

test('every known skeleton gets a figure, anything else falls back to plain bones', async () => {
  const { rolesOf } = await body, { skeletons } = await data;
  for (const s of Object.values(skeletons)) {
    const roles = rolesOf({ joints: s.joints, parents: s.parents });
    assert.ok(roles, s.id);
    assert.match(s.joints[roles.L.fore], /left/i);
    assert.match(s.joints[roles.R.shin], /right/i);
    assert.equal(s.parents[roles.hips], -1);
  }
  const game = ['pelvis', 'spine_01', 'spine_02', 'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'neck_01', 'head',
    'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'];
  const roles = rolesOf({ joints: game, parents: [-1, 0, 1, 2, 3, 4, 5, 2, 7, 8, 9, 2, 11, 0, 13, 14, 15, 0, 17, 18, 19] });
  assert.deepEqual([roles.hips, roles.chest, roles.L.arm, roles.R.hand, roles.L.toe, roles.head], [0, 2, 4, 10, 16, 12]);
  assert.equal(rolesOf({ joints: ['body', 'leg1', 'leg2', 'tail'], parents: [-1, 0, 0, 0] }), null);
});

test('the figure follows the joints: bones land where the joints are, and the body is closed and finite', async () => {
  const { createFigure, buildBody, boneCount, headingOf } = await body, { parseView, samplePose } = await data, { quatMul, conjugate, rotate } = await math;
  const scene = parseView(await viewFile()), person = scene.characters[0], poses = [0, 12, 24, 36, 48, 59].map(f => samplePose(person, 60, f));
  const figure = createFigure(person, poses), { roles, P } = figure.recipe;
  near(figure.height, 1.75, .12, 'height');
  // Moving a joint of the neutral pose with its bone puts it on the joint of the take.
  const bones = figure.bones(poses[2], new Float32Array(boneCount * 8)), at = (list, i) => [list[i * 3], list[i * 3 + 1], list[i * 3 + 2]];
  assert.ok(bones.every(Number.isFinite));
  const place = (bone, p) => {
    const q = [...bones.slice(bone * 8, bone * 8 + 4)], d = [...bones.slice(bone * 8 + 4, bone * 8 + 8)];
    near(Math.hypot(...q), 1, 1e-5);
    const move = quatMul(d.map(v => v * 2), conjugate(q));
    return rotate(q, p).map((v, k) => v + move[k]);
  };
  const thighL = 6 + 7, foreL = 6 + 3; // see the list of limb bones
  place(thighL, at(P, roles.L.shin)).forEach((v, k) => near(v, poses[2][roles.L.shin * 3 + k], .004, 'knee'));
  place(foreL, at(P, roles.L.hand)).forEach((v, k) => near(v, poses[2][roles.L.hand * 3 + k], .004, 'wrist'));
  near(headingOf(roles, poses[0]), 0, .05);
  const mesh = buildBody(figure.recipe), count = mesh.points.length / 3;
  assert.ok(count > 8000 && count < 60000, 'points ' + count);
  assert.ok(mesh.points.every(Number.isFinite) && mesh.normals.every(Number.isFinite));
  assert.ok(mesh.index.every(b => b < boneCount));
  for (let i = 0; i < count; i++) assert.equal(mesh.weight[i * 4] + mesh.weight[i * 4 + 1] + mesh.weight[i * 4 + 2] + mesh.weight[i * 4 + 3], 255);
  // Closed: every edge belongs to exactly two triangles, once in each direction.
  const edges = new Map();
  for (let i = 0; i < mesh.faces.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = mesh.faces[i + k], b = mesh.faces[i + (k + 1) % 3];
    edges.set(a + '>' + b, (edges.get(a + '>' + b) || 0) + 1);
  }
  let open = 0;
  for (const edge of edges.keys()) { const [a, b] = edge.split('>'); if (!edges.has(b + '>' + a)) open++; }
  assert.equal(open, 0, 'open edges');
  let low = Infinity;
  for (let i = 1; i < mesh.points.length; i += 3) low = Math.min(low, mesh.points[i]);
  near(low, P[roles.L.foot * 3 + 1] - .071 * figure.size, .03, 'the sole is as far below the ankle as the ground is');
});

test('two takes can be laid over each other, and props move the first view', async () => {
  const { parseView } = await data, { openTake, placement, createPainter, ghostFrames, hidden, looks, boundsTogether } = await scenes;
  const a = openTake(parseView(await viewFile())), b = openTake(parseView(await viewFile({ x: 3 }))), pose = Float32Array.from([b.start[0], b.start[1], b.start[2]]);
  const place = placement({ x: b.start[0], z: b.start[2], heading: b.heading + 1 }, { x: a.start[0], z: a.start[2], heading: a.heading });
  place.move(pose).forEach((v, k) => near(v, [a.start[0], b.start[1], a.start[2]][k], 1e-5));
  assert.ok(boundsTogether(a, b, null).max[0] > boundsTogether(a, b, place).max[0]);
  const painter = createPainter(), paint = shape => painter.close(painter.paint(a, 10.5, { look: looks.dark, shape, things: true, contacts: true, trails: new Set(['hands']), ghosts: true }));
  const pane = paint('bones');
  assert.equal(pane.rods.length % 12, 0);
  assert.equal(pane.ribbons.length % 14, 0);
  assert.equal(pane.discs.length % 8, 0);
  assert.ok(pane.rods.length && pane.ribbons.length && pane.discs.length && pane.things.length === 1 && pane.heads.length === 1);
  assert.equal(paint('body').rods.length > 0, true, 'without a finished body the bones are shown');
  assert.deepEqual(ghostFrames(a.scene, 0, 30), [21, 39]);
  assert.deepEqual(ghostFrames({ ...a.scene, marks: [{ kind: 'key', frame: 4, character: null }, { kind: 'key', frame: 50, character: null }] }, 0, 30), [4, 50]);
  // A wall in front of the figure is noticed from the front and not from the back.
  const file = await viewFile(), wall = new Float32Array(180), turns = new Float32Array(240);
  for (let f = 0; f < 60; f++) { wall.set([0, 1, 3.2], f * 3); turns.set([0, 0, 0, 1], f * 4); }
  Object.assign(file.objects[0], { shape: { type: 'box', size: [6, 3, .1] }, positions: b64(wall), rotations: b64(turns) });
  const walled = openTake(parseView(file));
  assert.ok(hidden(walled, 0, .1, 6) > .8);
  assert.equal(hidden(walled, Math.PI, .1, 6), 0);
});

const paintAt = async (take, time, look) => { const { createPainter, looks } = await scenes, painter = createPainter();
  return painter.close(painter.paint(take, time, { look: looks.dark, shape: 'bones', things: true, contacts: true, trails: new Set(['hands']), ghosts: true, ...look })); };

test('on a timeline every clip is only there while it runs, with its own props', async () => {
  const { parseView, combine, samplePose, sceneBounds } = await data, { openTake, glideAt, hidden } = await scenes;
  const first = parseView(await viewFile({ frames: 60 })), second = parseView(await viewFile({ frames: 60, x: 4 }));
  const layers = [{ scene: second, atFrame: 50, fromFrame: 10, frames: 40 }, { scene: first, atFrame: 10, fromFrame: 0, frames: 30 }];
  const both = combine(layers, { fps: 30, frames: 120 }), take = openTake(both);
  const seen = {};
  for (const time of [0, 10, 39, 45, 50, 89, 90, 119]) { const pane = await paintAt(take, time); seen[time] = [pane.heads.length, pane.things.length]; assert.ok(pane.rods.every(Number.isFinite)); }
  assert.deepEqual(seen, { 0: [0, 0], 10: [1, 1], 39: [1, 1], 45: [0, 0], 50: [1, 1], 89: [1, 1], 90: [0, 0], 119: [0, 0] });
  // Frame 55 of the timeline is frame 15 of the second clip.
  const late = both.characters.find(p => p.shown[0] === 50), at = samplePose(late, 120, 55), own = samplePose(second.characters[0], 60, 15);
  at.forEach((v, i) => near(v, own[i], .0011));
  assert.equal(late.world.length, 40 * late.count * 3, 'only the frames that are shown are kept');
  // One after the other: the same place in the cast, so no numbers and one colour.
  assert.deepEqual(both.characters.map(p => p.seat), [0, 0]);
  assert.equal(take.crowd, false);
  assert.equal(take.people[0].suitIndex, take.people[1].suitIndex);
  // The camera follows whoever is there and never drifts to the middle of two people who never meet.
  near(glideAt(take, 25)[0], 0, .2); near(glideAt(take, 75)[0], 4, .2);
  assert.ok([0, 45, 119].every(f => glideAt(take, f).every(Number.isFinite)));
  assert.ok(sceneBounds(both).max[0] > 3.5);
  assert.ok(Number.isFinite(hidden(take, 0, .1, 6)));
});

test('clips that overlap are two people, and a long timeline of many clips stays possible', async () => {
  const { parseView, combine, limits } = await data, { openTake } = await scenes, scene = parseView(await viewFile({ frames: 60 }));
  const pair = combine([{ scene, atFrame: 0, fromFrame: 0, frames: 60 }, { scene, atFrame: 30, fromFrame: 0, frames: 60 }, { scene, atFrame: 70, fromFrame: 0, frames: 30 }], { fps: 30, frames: 120 });
  assert.deepEqual(pair.characters.map(p => p.seat), [0, 1, 0]);
  const take = openTake(pair), pane = await paintAt(take, 40);
  assert.equal(take.crowd, true);
  assert.deepEqual(pane.heads.map(h => h.seat), [0, 1]);
  assert.equal(combine(Array.from({ length: 24 }, (_, i) => ({ scene, atFrame: i * 60, fromFrame: 0, frames: 60 })), { fps: 30, frames: 1440 }).characters.length, 24);
  assert.throws(() => combine(Array.from({ length: limits.layered + 1 }, () => ({ scene, atFrame: 0, fromFrame: 0, frames: 60 })), { fps: 30, frames: 60 }), error => error.code === 'characters');
  assert.throws(() => combine([{ scene, atFrame: 200, fromFrame: 0, frames: 60 }], { fps: 30, frames: 100 }), error => error.code === 'characters');
});

test('a figure of impossible proportions is refused before it takes the memory of the page', async () => {
  const { createFigure, buildBody } = await body, { parseView, samplePose } = await data, person = parseView(await viewFile()).characters[0];
  const pose = samplePose(person, 60, 0), stretched = pose.slice(), names = person.joints;
  names.forEach((n, i) => { if (/elbow|wrist/.test(n)) for (let k = 0; k < 3; k++) stretched[i * 3 + k] = pose[i * 3 + k] + (pose[i * 3 + k] - pose[person.parents[i] * 3 + k]) * 60; });
  const figure = createFigure(person, [stretched]), start = Date.now();
  assert.throws(() => buildBody(figure.recipe), /proportions/);
  assert.ok(Date.now() - start < 3000);
});

test('the sentences of the engine become short words with the part they are about', async () => {
  const { markText, partText } = await load('motion-stage-words.js'), fs = require('node:fs'), path = require('node:path');
  const say = locale => { const words = JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales/' + locale + '.json'), 'utf8'));
    return (key, values = {}) => { assert.ok(Object.hasOwn(words, key), key); return words[key].replace(/\{\{(\w+)\}\}/g, (_, name) => { assert.ok(Object.hasOwn(values, name), key + ' ' + name); return values[name]; }); }; };
  const zh = say('zh-CN'), en = say('en-US'), short = (label, more) => markText({ kind: 'warning', label, ...more }, zh).short;
  // Sentences of real takes, as the engine wrote them.
  const real = [
    ['The pelvis was lowered 0.03 m at frame 52, because the body moves on while the left foot still stands at frame 52.', '髋部被压低'],
    ['The right foot is in support up to frame 70, but its place there is 0.05 m away from where it stands, so it slides or hops.', '右脚打滑'],
    ['The rightHand wrist is at wristDegrees -88 at frame 40, not at -70. What the hand holds or a fast move keeps it.', '右手角度不对'],
    ['The left wrist is bent to the thumb by 72 degrees at frame 31 (frames 25 to 35), people reach about 40.', '左手腕弯得太多'],
    ['LeftForeArm turns 115 degrees from frame 36 to 37. Look at it. Give the move more frames or a pose between.', '左前臂转得太急'],
    ['The left arm jumps by 115 degrees in one frame at 37.', '左手臂转得太急'],
    ['The left shin is 0.06 m inside the right shin (frames 70 to 71, most at 71). Place the feet farther apart', '左小腿穿进右小腿'],
    ['a.right-hand is 0.02 m inside b.left-hand', 'a 的右手穿进 b 的左手'],
    ['The thumb side of the leftHand misses the asked direction by 61 degrees at frame 324 (and at 27 (32))', '左手方向没到位'],
    ['The weight hangs 27 cm outside everything that carries the body in frames 274 to 281, and it neither falls nor steps.', '重心不稳'],
    ['The right arm stays stiff for 2.8 s (frames 289 to 373) while the rest of the body moves.', '右手臂一直不动'],
    ['handle is behind the left hand: the palm faces 125 degrees away from it. Write leftHand.thumb', '把手没握好'],
    ['Things that belong to a part of the motion rest where they are before and after it: sword (frames 0 to 150).', '道具只在其中一段里跟着动'],
    ['Rough joins: at frame 144 the left foot slides 18 cm while it is down', '接缝不顺'],
    ['door jumps by 40 degrees (0.70 m at its edge) between frames 12 and 13.', '门突然跳动'],
    ['The edge of door goes 3.1 m/s at frame 40 (200 degrees/s). People open and close such a part with 0.6 to 2 m/s.', '门动得太快'],
    ['door starts to move by itself: from 0 degrees at frame 3 to 9 degrees at frame 8', '门自己动了'],
    ['The right hand would have to give 300 N at frame 12 to bring door (about 25 kg) up to speed.', '右手用力过大'],
    ['The fingers of the left hand stay open on wheel (bent 20 degrees in all, a grip has 90 to 220).', '轮子没握好'],
    ['The left hand comes to steering-wheel as a closed fist (138 degrees of curl at frame 140, still a hand\'s breadth away)', '方向盘没握好'],
    ['The head passes door-frame with 2 cm of air at frame 35. People keep 8 to 14 cm.', '头离门框太近'],
    ['door moves at frame 119, in the same frame in which the left hand gets there. Fingers close first', '门动得太早'],
    ['\'door\' takes 93 N of the left hand at frame 98. Somebody who sits gives about 80.', '左手用力过大'],
    ['The left arm is behind the trunk by 74 degrees at frame 107 (frames 104 to 114), people reach about 68.', '左手臂超出活动范围'],
    ['The left foot shoots 1.06 m between frames 120 and 134: 4.1 m/s at its fastest', '左脚动得太快'],
    ['The left fingers are 4 cm inside excavator-arm at frame 12 (frames 10 to 14).', '左手指穿进 excavator-arm'],
    ['A foot is 0.04 m below the floor at frame 12. The poses there stand too low.', '脚低于地面']
  ];
  for (const [label, expected] of real) {
    const said = markText({ kind: 'warning', label }, zh);
    assert.deepEqual([said.short, said.full, said.plain], [expected, label, false]);
    assert.ok(!/[\u4e00-\u9fff]/.test(markText({ kind: 'warning', label }, en).short));
  }
  assert.equal(markText({ kind: 'event', label: 'sword goes to the right hand' }, zh).short, '剑交到右手');
  assert.equal(markText({ kind: 'seam', label: 'Clip 2 joins' }, zh).short, '第 2 段从这里接上');
  assert.equal(markText({ kind: 'warning', label: real[6][0] }, en).short, 'Left shin inside right shin');
  // What a person wrote stays, and what nobody knows only says that there is something to see.
  assert.deepEqual(markText({ kind: 'key', label: '左脚落到踏板旁' }, zh), { short: '左脚落到踏板旁', plain: false, full: '' });
  assert.equal(markText({ kind: 'event', label: 'beat' }, zh).short, 'beat');
  assert.deepEqual(markText({ kind: 'review', label: 'Worth a look' }, zh), { short: '值得看', plain: true, full: '' });
  const unknown = 'A sentence that a later engine will write about something entirely new at frame 9.';
  assert.deepEqual(markText({ kind: 'warning', label: unknown }, zh), { short: '需要注意', plain: true, full: unknown });
  assert.equal(short(unknown, { code: 'off_balance' }), '重心不稳', 'the code of a finding does not depend on its wording');
  assert.equal(short(unknown, { code: 'constructor' }), '需要注意');
  assert.equal(partText('LeftForeArm', zh), partText('the left forearm', zh));
  assert.equal(partText('b.left-cheek', en), "b's left cheek");
  // Any text of a component ends quickly.
  const start = Date.now();
  for (const label of ['the '.repeat(60), 'a '.repeat(120) + 'is', "'".repeat(240), 'x is 1 m inside '.repeat(15)]) markText({ kind: 'warning', label: label.slice(0, 240) }, zh);
  assert.ok(Date.now() - start < 500);
});
