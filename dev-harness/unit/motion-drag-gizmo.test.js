'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../lib/motion-stage-fixture');
const math = load('motion-stage-math.js'), gizmo = load('motion-drag-gizmo.js');
const near = (a, b, e = 1e-5) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);
async function view(yaw = 0, pitch = 0, point = [0, 1, 0]) {
  const { multiply, perspective, lookAt, orbitEye } = await math;
  const width = 800, height = 500, target = [0, 1, 0], eye = orbitEye({ target, yaw, pitch, distance: 4 });
  const matrix = multiply(perspective(32, width / height, .05, 200), lookAt(eye, target));
  return { matrix, width, height, point, part: 'right-hand' };
}

test('free travel stays in the picture plane, and the wheel only changes depth by 2 cm or 5 mm', async () => {
  const { dragPosition } = await gizmo, { project } = await math;
  const v = await view(.7, .3, [.35, 1.2, -.1]), from = project(v.matrix, v.point);
  for (const fine of [false, true]) {
    const to = project(v.matrix, dragPosition({ ...v, dx: 40, dy: -25, fine }));
    near((to.x - from.x) * v.width, fine ? 10 : 40);
    near((to.y - from.y) * v.height, fine ? -6.25 : -25);
    near(to.w, from.w);
    for (const steps of [-1, 1]) {
      const end = project(v.matrix, dragPosition({ ...v, steps, fine }));
      near(end.w - from.w, steps * (fine ? .005 : .02));
    }
  }
  const close = await view(0, 0, [0, 1, 3.94]);
  assert.deepEqual(dragPosition({ ...close, steps: -1 }), close.point);
  near(dragPosition({ ...close, steps: 1 })[2], 3.92);
});

test('perspective axes and planes preserve the other coordinates at an off-centre point', async () => {
  const { dragPosition } = await gizmo, { project } = await math;
  const v = await view(.8, .6, [.25, 1.4, .1]), from = project(v.matrix, v.point);
  for (const mode of ['x', 'y', 'z', 'xy', 'xz', 'yz']) {
    const target = v.point.map((n, i) => n + (mode.includes('xyz'[i]) ? .015 * (i + 1) : 0));
    const to = project(v.matrix, target);
    const actual = dragPosition({ ...v, mode, dx: (to.x - from.x) * v.width, dy: (to.y - from.y) * v.height, steps: 1 });
    actual.forEach((n, i) => near(n, target[i]));
  }
});

test('foreshortened arrows are limited, and an end-on axis or edge-on plane cannot jump', async () => {
  const { dragPosition } = await gizmo;
  for (const yaw of [0, .03, .19]) {
    const v = await view(yaw);
    for (const mode of ['z', 'xz', 'yz']) assert.deepEqual(dragPosition({ ...v, mode, dx: 40, dy: 40 }), v.point);
  }
  const v = await view(.24), p = dragPosition({ ...v, mode: 'z', dx: 40 });
  assert.ok(p[2] < 0 && Math.abs(p[2]) <= .28);
  near(dragPosition({ ...v, mode: 'z', dx: 40, fine: true })[2], p[2] / 4);
  assert.deepEqual(dragPosition({ ...v, mode: 'z', dy: 40 }), v.point);
});

test('body stays on its floor, including horizontal views where direct floor picking is singular', async () => {
  const { dragPosition } = await gizmo;
  for (const pitch of [0, .08, .55]) {
    const v = { ...await view(0, pitch), part: 'body' };
    const p = dragPosition({ ...v, dx: 9, dy: -5 });
    assert.ok(p[0] > 0 && p[2] < 0);
    assert.equal(p[1], v.point[1]);
    assert.deepEqual(dragPosition({ ...v, steps: 1 }), v.point);
    assert.deepEqual(dragPosition({ ...v, mode: 'y', dy: 20 }), v.point);
  }
});

test('rings use the signed rotation about the limb and respect all engine ranges', async () => {
  const { dragAngles } = await gizmo;
  const v = { ...await view(), mode: 'swivelDegrees', x: 447, y: 250, dy: -47, axis: [0, 0, .5] };
  for (const [part, sign] of [['left-elbow', 1], ['right-elbow', -1], ['left-knee', -1], ['right-knee', 1]]) {
    near(dragAngles({ ...v, part }).swivelDegrees, 45 * sign);
    near(dragAngles({ ...v, part, fine: true }).swivelDegrees, 11.25 * sign);
    near(dragAngles({ ...v, part, angles: { swivelDegrees: sign * 110 } }).swivelDegrees, 120 * sign);
  }
  const noTurn = { part: 'head', dx: 500, dy: -300 };
  assert.deepEqual(dragAngles(noTurn), { yawDegrees: 80, pitchDegrees: -60 });
  assert.deepEqual(dragAngles({ ...noTurn, part: 'left-shoulder' }), { raiseDegrees: 35, forwardDegrees: 30 });
  const angles = { sideDegrees: 10, leanDegrees: -15 };
  const next = dragAngles({ ...v, part: 'chest', mode: 'sideDegrees', angles });
  near(next.sideDegrees, -35);
  near(next.leanDegrees, -15);
  assert.equal(angles.sideDegrees, 10);
  assert.deepEqual(dragAngles({ ...v, part: 'chest', mode: 'sideDegrees', x: 400, angles }), angles);
});

test('each pane keeps its pointer owners when the camera or the selected joint changes', async () => {
  const { createGizmo } = await gizmo;
  const node = () => ({ children: [], style: {}, setAttribute(k, value) { this[k] = value; },
    append(n) { this.children.push(n); }, prepend(n) { this.children.unshift(n); } });
  const layer = node(), controls = new Map();
  const update = createGizmo(layer, (n, mode) => controls.set(mode, n), { createElementNS: node });
  const visible = () => [...controls].filter(([, n]) => !n.style.display).map(([mode]) => mode).sort();
  const oblique = await view(.8, .6);
  update(oblique);
  assert.deepEqual(visible(), ['x', 'xy', 'xz', 'y', 'yz', 'z']);
  const arrow = controls.get('x');
  assert.equal(arrow.tabindex, '-1');
  update(await view());
  assert.deepEqual(visible(), ['x', 'xy', 'y']);
  update({ ...oblique, part: 'body' });
  assert.deepEqual(visible(), ['x', 'xz', 'z']);
  update({ ...oblique, part: 'head' });
  assert.deepEqual(visible(), ['pitchDegrees', 'yawDegrees']);
  update({ ...oblique, part: 'chest' });
  assert.deepEqual(visible(), ['leanDegrees', 'sideDegrees', 'twistDegrees']);
  update({ ...oblique, part: 'right-shoulder' });
  assert.deepEqual(visible(), ['forwardDegrees', 'raiseDegrees']);
  update({ ...oblique, part: 'left-knee', axis: [0, -1, .1] });
  assert.deepEqual(visible(), ['swivelDegrees']);
  update(null);
  assert.equal(layer.children[0].style.display, 'none');
  update(oblique);
  assert.equal(controls.get('x'), arrow);
  assert.equal(layer.children[0].children.length, controls.size);
});
