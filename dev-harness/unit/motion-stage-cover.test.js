'use strict';
// The cover of a motion (作1): one skeleton grows one body, and a still shows the moment most unlike standing with what came
// before it. Figures made of formulas, no engine, no browser.
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');
const data = load('motion-stage-data.js'), body = load('motion-stage-body.js'), scenes = load('motion-stage-scene.js'), cover = load('motion-stage-cover.js');

// Joint offsets from the parent, metres, standing with hanging arms. Names and parents are those of the 22-joint skeleton.
const offsets = [[0,.93,0],[.1,-.08,0],[-.1,-.08,0],[0,.11,0],[0,-.42,0],[0,-.42,0],[0,.13,0],[0,-.41,-.02],[0,-.41,-.02],[0,.12,0],
  [0,-.02,.13],[0,-.02,.13],[0,.2,0],[.07,.12,0],[-.07,.12,0],[0,.09,.03],[.11,0,0],[-.11,0,0],[.02,-.27,0],[-.02,-.27,0],[0,-.25,.02],[0,-.25,.02]];
const at = { lHip: 1, rHip: 2, spine: 3, lKnee: 4, rKnee: 5, lCollar: 13, lShoulder: 16, rShoulder: 17, lElbow: 18 };

// Turns a vector about x (forward bend) or z (sideways lift).
const turnX = a => v => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
const turnZ = a => v => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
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
