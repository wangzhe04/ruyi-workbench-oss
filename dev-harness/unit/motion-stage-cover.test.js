'use strict';
// The cover of a motion (作1): one skeleton grows one body, and a still shows the moment most unlike standing with what came
// before it. Figures made of formulas, no engine, no browser.
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const fs = require('node:fs'), path = require('node:path');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');
const data = load('motion-stage-data.js'), body = load('motion-stage-body.js'), scenes = load('motion-stage-scene.js'), cover = load('motion-stage-cover.js'), math = load('motion-stage-math.js');

// Joint offsets from the parent, metres, standing with hanging arms. Names and parents are those of the 22-joint skeleton.
const offsets = [[0,.93,0],[.1,-.08,0],[-.1,-.08,0],[0,.11,0],[0,-.42,0],[0,-.42,0],[0,.13,0],[0,-.41,-.02],[0,-.41,-.02],[0,.12,0],
  [0,-.02,.13],[0,-.02,.13],[0,.2,0],[.07,.12,0],[-.07,.12,0],[0,.09,.03],[.11,0,0],[-.11,0,0],[.02,-.27,0],[-.02,-.27,0],[0,-.25,.02],[0,-.25,.02]];
const at = { root: 0, lHip: 1, rHip: 2, spine: 3, lKnee: 4, rKnee: 5, lCollar: 13, lShoulder: 16, rShoulder: 17, lElbow: 18, rElbow: 19 };

// Turns a vector about x (forward bend), y (to its left) or z (sideways lift).
const turnX = a => v => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
const turnZ = a => v => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
const turnY = a => v => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], v[2] * Math.cos(a) - v[0] * Math.sin(a)];
// `motion(f)` gives { root: [x,y,z], turns: { joint: fn } }: a turn moves everything below its joint.
async function sceneOf(motion, { frames = 60, fps = 30 } = {}) {
  const { skeletons } = await data, { joints, parents } = skeletons[22];
  const world = new Float32Array(frames * 22 * 3);
  for (let f = 0; f < frames; f++) {
    const { root = [0, .93, 0], turns = {} } = motion(f), points = [], applied = [];
    for (let j = 0; j < 22; j++) {
      const p = parents[j];
      if (p < 0) { points[j] = root; applied[j] = []; } else {
        // The offset of a joint is turned by everything above it, the nearest first.
        const chain = turns[p] ? [turns[p], ...applied[p]] : applied[p];
        applied[j] = chain;
        const o = chain.reduce((v, turn) => turn(v), offsets[j]);
        points[j] = points[p].map((v, k) => v + o[k]);
      }
      world.set(points[j], (f * 22 + j) * 3);
    }
  }
  const person = { name: 'Walker', index: 0, joints, parents, count: 22, world, offsets: null, origins: null, contacts: null, chains: [] };
  return { fps, frames, characters: [person], objects: [], cameras: [], marks: [] };
}
// Two or more scenes as one: each figure is turned about the origin and moved to its place.
const together = (...rows) => ({ ...rows[0].scene, characters: rows.map(({ scene, x = 0, z = 0, turn = 0 }, i) => {
  const world = scene.characters[0].world.slice();
  for (let k = 0; k < world.length; k += 3) world.set(turnY(turn)(world.slice(k, k + 3)).map((v, n) => v + [x, 0, z][n]), k);
  return { ...scene.characters[0], world, name: 'Walker ' + i, index: i };
}) });
const camera = { lens: 32, aspect: 4 / 3, pitch: .14 };
// The cover and where every joint of a frame lands on it, 0 to 1 from the left and from the top.
async function pictureOf(scene) {
  const take = (await scenes).openTake(scene), plan = (await cover).coverPlan(take), { eye, target } = (await cover).coverView(take, plan, camera);
  const { multiply, perspective, lookAt, project } = await math, matrix = multiply(perspective(camera.lens, camera.aspect, .05, 100), lookAt(eye, target));
  const place = p => project(matrix, p), joints = (frame, who = 0) => Array.from({ length: 22 }, (_, j) => place([...take.people[who].person.world.slice((frame * 22 + j) * 3, (frame * 22 + j) * 3 + 3)]));
  const tall = (frame, who = 0) => { const y = joints(frame, who).map(q => q.y); return Math.max(...y) - Math.min(...y); };
  return { take, plan, place, joints, tall };
}
const inside = (points, edge = .02) => points.every(q => q.x > edge && q.x < 1 - edge && q.y > edge && q.y < 1 - edge);
const hipsOf = (scene, frame, who = 0) => [...scene.characters[who].world.slice(frame * 66, frame * 66 + 3)];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const planOf = async scene => (await cover).coverPlan((await scenes).openTake(scene));
const ramp = (f, from, to) => Math.min(1, Math.max(0, (f - from) / (to - from)));

const still = () => ({});
const walk = f => ({ root: [0, .93, f * .04], turns: { [at.lHip]: turnX(Math.sin(f / 5) * .5), [at.rHip]: turnX(-Math.sin(f / 5) * .5) } });
// The left arm goes up to the side and stays.
const wave = f => ({ turns: { [at.lShoulder]: turnZ(ramp(f, 5, 30) * 2.4) } });
// Hips down and back, thighs forward, shins down.
const sit = f => { const t = ramp(f, 10, 35); return { root: [0, .93 - .42 * t, -.3 * t], turns: { [at.lHip]: turnX(-1.4 * t), [at.rHip]: turnX(-1.4 * t),
  [at.lKnee]: turnX(1.4 * t), [at.rKnee]: turnX(1.4 * t), [at.spine]: turnX(.3 * t) } }; };
// The shoulders are raised: the same bones, another guessed standing pose.
const shrug = f => ({ ...wave(f), turns: { ...wave(f).turns, [at.lCollar - 4]: turnZ(.5 * Math.sin(f / 9) + .4) } });

test('one skeleton grows one body, however it moves; another skeleton grows its own', async () => {
  const { createFigure } = await body, { samplePose } = await data;
  const figure = async (motion, size = 1) => {
    const scene = await sceneOf(motion), person = scene.characters[0];
    if (size !== 1) person.world = person.world.map(v => v * size);
    return createFigure(person, [0, 10, 20, 30, 40, 50, 59].map(f => samplePose(person, 60, f)));
  };
  const one = await figure(still), two = await figure(shrug), bigger = await figure(still, 1.2);
  assert.equal(two.key, one.key);
  assert.deepEqual([...two.recipe.P], [...one.recipe.P]);
  assert.notEqual(bigger.key, one.key);
});

test('a walk shows the moment with its last two steps behind it', async () => {
  const scene = await sceneOf(walk, { frames: 90 }), plan = await planOf(scene), z = f => scene.characters[0].world[f * 66 + 2];
  assert.equal(plan.earlier.length, 2, JSON.stringify(plan));
  const [near, far] = plan.earlier;
  assert.ok(z(plan.frame) - z(near.frame) >= .55 && z(near.frame) - z(far.frame) >= .5, JSON.stringify([plan.frame, near.frame, far.frame].map(z)));
  assert.ok(near.strength > far.strength);
  assert.equal(plan.after, null);
});

test('sitting down keeps the pose it started from', async () => {
  const plan = await planOf(await sceneOf(sit));
  assert.ok(plan.frame >= 35, 'the moment is seated: ' + plan.frame);
  assert.deepEqual(plan.earlier.map(e => e.frame), [0]);
  assert.equal(plan.after, null);
});

test('a raised arm is taken at the top, with an after-image of that arm alone', async () => {
  const plan = await planOf(await sceneOf(wave)), { coverSides } = await cover;
  assert.ok(plan.frame >= 25, 'the arm is up: ' + plan.frame);
  assert.deepEqual(plan.earlier, []);
  assert.equal(plan.after.limb, 'armL');
  assert.equal(plan.after.whole, false);
  assert.ok(plan.after.frames.length >= 1 && plan.after.frames.every(e => e.frame < plan.frame));
  assert.ok(coverSides.some(turn => Math.abs(turn - plan.yaw) < 1e-6), 'one of the four sides: ' + plan.yaw);
});

test('somebody who only stands has nothing behind', async () => {
  const plan = await planOf(await sceneOf(still));
  assert.deepEqual([plan.earlier, plan.after], [[], null]);
});

test('a limb is cut out of the body by the bones that lead its skin', async () => {
  const { limbMesh } = await body;
  // Three triangles: of the left arm (bones 7 to 11), of the right leg (bones 23 to 27), of the head (bone 5).
  const index = new Uint8Array(9 * 4);
  [8, 9, 11, 24, 25, 27, 5, 5, 4].forEach((bone, v) => { index[v * 4] = bone; });
  const mesh = { faces: new Uint32Array([0, 1, 2, 3, 4, 5, 6, 7, 8]), index };
  assert.deepEqual([...limbMesh(mesh, 'armL').faces], [0, 1, 2]);
  assert.deepEqual([...limbMesh(mesh, 'legR').faces], [3, 4, 5]);
  assert.deepEqual([...limbMesh(mesh, 'head').faces], [6, 7, 8]);
  assert.deepEqual([...limbMesh(mesh, 'armR').faces], []);
});

// Walks four metres, then sits down there.
const walkThenSit = f => f < 100 ? walk(f) : { ...sit(f - 100), root: sit(f - 100).root.map((v, k) => v + (k === 2 ? 4 : 0)) };
const slope = k => f => { const { root, turns } = walk(f); return { root: [root[0], root[1] + k * root[2], root[2]], turns }; };

test('whoever walked there first and then sits is shown large, with the start of the sitting behind and not that of the walk', async () => {
  const scene = await sceneOf(walkThenSit, { frames: 150 }), { plan, tall } = await pictureOf(scene);
  assert.ok(plan.frame >= 130, 'the moment is seated: ' + plan.frame);
  assert.equal(plan.earlier.length, 1);
  const [seated, stood] = [plan.frame, plan.earlier[0].frame].map(f => hipsOf(scene, f));
  assert.ok(Math.abs(seated[2] - stood[2]) < .9 && stood[1] > .92, 'behind it: ' + JSON.stringify([plan, seated, stood]));
  assert.ok(tall(plan.frame) > .45, 'the seated figure takes this much of the height: ' + tall(plan.frame));
});

test('a cut in the middle of a take does not bring back what stood somewhere else', async () => {
  for (const after of [sit, walk, wave]) {
    const scene = await sceneOf(f => f < 60 ? walk(f) : { ...after(f - 60), root: (after(f - 60).root || [0, .93, 0]).map((v, k) => v + [8, 0, 0][k]) }, { frames: 120 });
    const { plan, tall } = await pictureOf(scene), behind = [...plan.earlier, ...plan.after?.frames || []];
    for (const past of behind) assert.ok(apart(hipsOf(scene, past.frame), hipsOf(scene, plan.frame)) < 2.2, JSON.stringify(plan));
    assert.ok(tall(plan.frame) > .4, after.name + ' ' + tall(plan.frame));
  }
});

test('on stairs the last two steps stay, and the picture holds the figure and not the floor far below', async () => {
  for (const k of [.65, -.65]) {
    const scene = await sceneOf(slope(k), { frames: 150 }), { plan, tall, joints } = await pictureOf(scene);
    assert.equal(plan.earlier.length, 2, k + ' ' + JSON.stringify(plan));
    assert.ok(tall(plan.frame) > .4, k + ' ' + tall(plan.frame));
    for (const past of [plan, ...plan.earlier]) assert.ok(inside(joints(past.frame)));
  }
  // Up on a platform the raised arm counts and not the height.
  const high = await sceneOf(f => ({ ...wave(f), root: [0, 3.93, 0] })), { plan, tall } = await pictureOf(high);
  assert.ok(plan.frame >= 25 && tall(plan.frame) > .5, JSON.stringify([plan, tall(plan.frame)]));
});

test('somebody who turns on the spot leaves the whole figure behind, a raised arm still the arm alone', async () => {
  // Trunk, arms and head turn; the hips stay where they are.
  const turned = f => ({ turns: { [at.root]: turnY(ramp(f, 0, 40) * 1.6), [at.lShoulder]: turnZ(ramp(f, 0, 40) * .5), [at.rShoulder]: turnZ(-ramp(f, 0, 40) * .5) } });
  const bow = f => ({ turns: { [at.spine]: turnX(ramp(f, 5, 35) * .75) } });
  for (const motion of [turned, bow]) {
    const { plan } = await pictureOf(await sceneOf(motion));
    assert.ok(plan.after === null ? plan.earlier.length : plan.after.whole, motion.name + ' ' + JSON.stringify(plan));
  }
  assert.equal((await pictureOf(await sceneOf(wave))).plan.after.whole, false);
});

test('a pale figure on the same spot stands behind the dark one and not over it like a veil', async () => {
  // Turns with a small step that ends farther from or nearer to the eye.
  for (const [dx, dz] of [[.12, -.12], [-.12, -.12], [0, -.16], [.16, 0]]) for (const way of [1.6, -1.6]) {
    const scene = await sceneOf(f => { const t = ramp(f, 0, 40); return { root: [dx * t, .93, dz * t], turns: { [at.root]: turnY(way * t), [at.lShoulder]: turnZ(.5 * t), [at.rShoulder]: turnZ(-.5 * t) } }; });
    const { plan, take } = await pictureOf(scene), world = scene.characters[0].world, { coverSides } = await cover;
    const heading = (await body).headingOf(take.people[0].roles, world.slice(plan.frame * 66, plan.frame * 66 + 66));
    assert.ok(plan.after?.whole, JSON.stringify([dx, dz, way, plan]));
    // How far the pale one stands before the dark one, seen from there. All four sides look at the front half, so sometimes none has it behind.
    const near = (past, yaw) => Array.from({ length: 22 }, (_, j) => [0, 2].reduce((sum, k) => sum + (world[(past.frame * 22 + j) * 3 + k] - world[(plan.frame * 22 + j) * 3 + k]) * [Math.sin(yaw), 0, Math.cos(yaw)][k], 0) / 22).reduce((a, b) => a + b);
    for (const past of plan.after.frames) {
      const least = Math.min(...coverSides.map(turn => near(past, heading + turn)));
      assert.ok(near(past, plan.yaw) < Math.max(.03, least + .02), JSON.stringify([dx, dz, way, near(past, plan.yaw), least, plan]));
    }
  }
});

test('of two people the cover shows the one who acts, and nobody stands in front of that one', async () => {
  const idle = await sceneOf(still), waves = await sceneOf(wave), sits = await sceneOf(sit);
  // Distance on the picture between the hips of the two, in widths of a figure.
  const clear = async scene => {
    const { take, plan, joints } = await pictureOf(scene), hips = [0, 1].map(i => joints(plan.frame, i)[0]), other = 1 - plan.who;
    return { plan, side: Math.abs(hips[0].x - hips[1].x) / (joints(plan.frame, plan.who)[0].w ? 1 / (joints(plan.frame, plan.who)[0].w * 2 * Math.tan(16 * Math.PI / 180) * 4 / 3) : 1), front: hips[other].w < hips[plan.who].w, take };
  };
  for (const gap of [.9, 1.2]) for (const [name, a, b, who] of [['waves, looks on', waves, idle, 0], ['looks on, waves', idle, waves, 1], ['sits, stands', sits, idle, 0], ['stands, sits', idle, sits, 1]]) {
    const facing = together({ scene: a, turn: Math.PI / 2, x: -gap / 2 }, { scene: b, turn: -Math.PI / 2, x: gap / 2 });
    const seen = await clear(facing);
    assert.equal(seen.plan.who, who, name);
    assert.ok(!seen.front || seen.side > .55, `${name}, ${gap} m apart: ${JSON.stringify(seen.plan)} ${seen.side}`);
  }
  // The other one stands right in front of the one who sits down.
  const covered = await clear(together({ scene: sits }, { scene: idle, z: 1.2, x: .55 }));
  assert.ok(!covered.front || covered.side > .55, JSON.stringify([covered.plan, covered.side]));
});

test('what a companion did before stands behind only when it is near, and never as a loose limb', async () => {
  const strides = await sceneOf(f => ({ ...walk(f), root: [0, .93, f * .08] })), sits = await sceneOf(sit), waves = await sceneOf(wave), idle = await sceneOf(still);
  const names = plan => [...plan.earlier, ...plan.after?.frames || []].map(e => e.who);
  // One sits, the other passes: only the one who sits has a pale figure, and is large.
  const passed = await pictureOf(together({ scene: sits }, { scene: strides, x: 1.4, z: -2.5 }));
  assert.equal(passed.plan.who, 0);
  assert.deepEqual(names(passed.plan), [[0]]);
  assert.ok(passed.tall(passed.plan.frame) > .3, String(passed.tall(passed.plan.frame)));
  // One waves, the other passes: the arm of the one who waves, no arm of the other.
  const waved = await pictureOf(together({ scene: waves }, { scene: await sceneOf(walk), x: 1.2, z: -1 }));
  assert.ok(waved.plan.after && names(waved.plan).length && names(waved.plan).every(who => who.join() === String(waved.plan.who)), JSON.stringify(waved.plan));
  // Two who sit down side by side both keep where they started; somebody who only stands beside gets no pale double.
  assert.deepEqual(names((await pictureOf(together({ scene: sits }, { scene: sits, x: 1 }))).plan), [[0, 1]]);
  assert.deepEqual(names((await pictureOf(together({ scene: sits }, { scene: idle, x: 1.4 }))).plan), [[0]]);
});

test('where people come and go, the one the cover is about is there at the shown moment', async () => {
  // The first walks off with a raised arm and is gone after two seconds, then another one raises an arm halfway.
  const leaves = await sceneOf(f => ({ ...walk(f), turns: { ...walk(f).turns, [at.lShoulder]: turnZ(2.6 * (1 - ramp(f, 22, 30))) } })), comes = await sceneOf(f => ({ turns: { [at.lShoulder]: turnZ(ramp(f, 0, 20) * 1.9) } }));
  const scene = { ...leaves, frames: 120, characters: [{ ...leaves.characters[0], shown: [0, 60] }, { ...comes.characters[0], index: 1, shown: [60, 120] }] }, plan = await planOf(scene);
  const [from, to] = scene.characters[plan.who].shown;
  assert.ok(plan.frame >= from && plan.frame < to, JSON.stringify(plan));
  for (const past of plan.earlier) assert.ok(past.frame >= from, JSON.stringify(plan));
});

test('a raised forearm does not lie across the face when another side shows it free', async () => {
  // Reaches forward and up with the left or the right arm, the elbow bent a little across.
  for (const [shoulder, elbow, sign] of [[at.lShoulder, at.lElbow, 1], [at.rShoulder, at.rElbow, -1]]) for (const lift of [2.0, 2.3, 2.6]) for (const cross of [0, .25, .5]) {
    const reach = f => { const t = ramp(f, 5, 30); return { turns: { [shoulder]: v => turnY(-sign * cross * t)(turnX(-lift * t)(v)), [elbow]: turnX(-.35 * t) } }; };
    const scene = await sceneOf(reach), { plan } = await pictureOf(scene), { coverSides } = await cover, world = scene.characters[0].world;
    const joint = j => [...world.slice((plan.frame * 22 + j) * 3, (plan.frame * 22 + j) * 3 + 3)], [head, fore, hand] = [15, elbow, elbow + 2].map(joint);
    const free = turn => {
      const [a, b, p] = [fore, hand, head].map(q => [q[0] * Math.cos(turn) - q[2] * Math.sin(turn), q[1]]), d = [b[0] - a[0], b[1] - a[1]];
      const u = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
      return Math.hypot(a[0] + d[0] * u - p[0], a[1] + d[1] * u - p[1]);
    };
    const best = Math.max(...coverSides.map(free));
    assert.ok(free(plan.yaw) > Math.min(.17, best * .6), JSON.stringify([sign, lift, cross, plan.yaw, free(plan.yaw), best]));
  }
});

test('feet of whoever stands nearer to the eye and what a hand holds are inside of the picture', async () => {
  const idle = await sceneOf(still), waves = await sceneOf(wave), backward = await sceneOf(f => ({ ...walk(f), root: [0, .93, -f * .04] }), { frames: 90 });
  const back = await pictureOf(backward);
  assert.ok(back.plan.earlier.length === 2);
  for (const past of [back.plan, ...back.plan.earlier]) assert.ok(inside(back.joints(past.frame), .03), JSON.stringify(back.joints(past.frame).map(q => q.y.toFixed(3))));
  const far = await pictureOf(together({ scene: waves, turn: Math.PI / 2, x: -2 }, { scene: idle, turn: -Math.PI / 2, x: 2 }));
  for (const who of [0, 1]) assert.ok(inside(far.joints(far.plan.frame, who), .03), 'person ' + who);
  // A blade of 95 cm that sticks up out of the raised hand; a wall behind and a cart that rolls by do not count.
  const scene = await sceneOf(wave), hand = f => scene.characters[0].world.slice((f * 22 + 20) * 3, (f * 22 + 20) * 3 + 3), positions = new Float32Array(180), away = new Float32Array(180);
  for (let f = 0; f < 60; f++) { const [x, y, z] = hand(f); positions.set([x, y + .42, z], f * 3); away.set([4, 1, f * .05], f * 3); }
  const thing = (name, still, size, at) => ({ name, part: '', kind: '', still, shape: { type: 'box', size }, positions: at, rotations: null });
  scene.objects = [thing('blade', false, [.035, .95, .012], positions), thing('wall', true, [6, 4, .1], new Float32Array(180).fill(-2)), thing('cart', false, [1, 1, 1], away)];
  const held = await pictureOf(scene), top = hand(held.plan.frame);
  for (const y of [-.055, .895]) assert.ok(inside([held.place([top[0], top[1] + y, top[2]])], .01), 'the blade at ' + y);
  assert.ok(held.tall(held.plan.frame) > .45, String(held.tall(held.plan.frame)));
});

test('the list shows a cover in its own shape at every width: nothing is cut off at the sides', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/css/views/hyperlink.css'), 'utf8');
  const sizes = [...css.matchAll(/\.hl-thumb \{ width: (\d+)px; height: (\d+)px;/g)].map(m => m.slice(1).map(Number));
  assert.ok(sizes.length >= 3, JSON.stringify(sizes));
  for (const [width, height] of sizes) assert.ok(Math.abs(width / height - 4 / 3) < .03, width + ' x ' + height);
});
