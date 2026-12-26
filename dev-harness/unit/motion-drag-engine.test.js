'use strict';
// The helper of dragging (ruyi-workbench/resources/motion/drag-standin.py) with a real Motion Engine: its Python, its solvers, its own clips.
// RUYI_TEST_MOTION_ENGINE names the folder of an installed engine that has at least one human motion in its studio. Without it these are
// skipped (RUYI_TEST_MOTION_PYTHON: its Python, when that lies elsewhere). Nothing is written there: Python runs with -B, and the test looks afterwards.
require('../lib/self-isolate-home.js');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process'), crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const typed = (text, Type) => new Type(Uint8Array.from(Buffer.from(text, 'base64')).buffer);
const engine = process.env.RUYI_TEST_MOTION_ENGINE || '', skip = !engine && 'RUYI_TEST_MOTION_ENGINE names no engine';
const HELPER = path.resolve(__dirname, '../../ruyi-workbench/resources/motion/drag-standin.py');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const clips = () => fs.readdirSync(path.join(engine, 'studio/jobs'), { recursive: true }).map(f => 'jobs/' + f.replaceAll('\\', '/')).filter(f => /\/motion\.npz$/.test(f)).sort();
const listing = () => fs.readdirSync(engine, { recursive: true, withFileTypes: true }).filter(e => e.isFile() && !/[\\/](?:models|site-packages)(?:[\\/]|$)/.test(e.parentPath)).map(e => { const at = path.join(e.parentPath, e.name), st = fs.statSync(at); return at + st.size + st.mtimeMs; }).sort().join('\n');

let child, waiting = [], text = '', number = 0, seen, motion, name;
const next = () => new Promise(resolve => waiting.push(resolve));
const ask = message => { const answer = next(); child.stdin.write(JSON.stringify({ id: ++number, ...message }) + '\n'); return answer; };
const places = row => { const first = row.first || 0, o = typed(row.origins, Float32Array), p = typed(row.positions, Int16Array); return (f, j) => [0, 1, 2].map(k => o[(f - first) * 3 + k] + p[((f - first) * 77 + j) * 3 + k] / 1000); };
const J = { hips: 0, 'left-hand': 14, 'right-hand': 42, 'left-foot': 69, 'right-foot': 74 }, apart = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));
const drag = (part, frame, by, reach = 12) => ({ part, frame, reach, position: places(motion.character)(frame, J[part]).map((v, k) => v + by[k]) });

before(async () => {
  if (skip) return;
  seen = listing();
  child = cp.spawn(process.env.RUYI_TEST_MOTION_PYTHON || path.join(engine, 'runtime/python.exe'), ['-I', '-B', '-X', 'utf8', HELPER, engine], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', part => { text += part; for (let at; (at = text.indexOf('\n')) >= 0; text = text.slice(at + 1)) waiting.shift()?.(JSON.parse(text.slice(0, at))); });
  const hello = await next();
  assert.deepEqual([hello.ok, hello.standin], [true, true]);
  for (name of clips()) {
    motion = await ask({ do: 'open', source: name, sha256: sha(fs.readFileSync(path.join(engine, 'studio', name))) });
    if (motion.ok && motion.frames >= 60) break;
  }
  assert.ok(motion?.ok, 'a human motion of at least 60 frames lies in the studio');
}, { timeout: 120000 });
after(async () => { if (!child) return; const gone = new Promise(resolve => child.once('exit', resolve)); child.stdin.end(); assert.equal(await gone, 0, 'it ends with its input'); assert.equal(listing(), seen, 'nothing was written into the engine'); });

test('it tells the motion as the engine has it', { skip }, () => {
  assert.deepEqual([motion.character.joints.length, motion.character.joints[42], motion.character.parents[0]], [77, 'RightHand', -1]);
  for (const key of ['slideMetres', 'beyondDegrees', 'beyondJoint', 'beyondFrame', 'lowestMetres']) assert.ok(key in motion.before, key);
});
test('a hand gets where it is put, and nothing else moves', { skip }, async () => {
  const f = motion.frames >> 1, d = drag('right-hand', f, [0, .1, .08]), whole = await ask({ do: 'check', drags: [d] }), now = places(whole), old = places(motion.character);
  assert.ok(apart(now(f, 42), d.position) < .0015);
  for (let g = 0; g < motion.frames; g++) for (const j of [0, 6, 14, 69, 74]) assert.ok(apart(now(g, j), old(g, j)) < 1e-6, `joint ${j} in frame ${g}`);
  for (const g of [0, f - 12, f + 12, motion.frames - 1]) assert.ok(apart(now(g, 42), old(g, 42)) < 1e-6, 'outside its reach: frame ' + g);
  const quick = await ask({ do: 'move', drags: [d] });
  assert.deepEqual([quick.first, quick.end], [f - 12, f + 13]);
  for (let g = quick.first; g < quick.end; g++) assert.ok(apart(places(quick)(g, 42), now(g, 42)) < 1e-6, 'the quick answer is the checked one');
});
test('the hips come down and the feet stay where they stand', { skip }, async () => {
  const f = motion.frames >> 1, d = drag('hips', f, [0, -.08, .02]), whole = await ask({ do: 'check', drags: [d] }), now = places(whole), old = places(motion.character);
  assert.ok(apart(now(f, 0), d.position) < .0015);
  for (let g = 0; g < motion.frames; g++) for (const j of [69, 70, 74, 75]) assert.ok(apart(now(g, j), old(g, j)) < .01, `a foot moved in frame ${g}`);
  assert.deepEqual([whole.short, whole.moved], [[], []]);
});
test('near an end of the motion a drag of the hips fades like one of a hand', { skip }, async () => {
  for (const f of [0, 3, motion.frames - 1]) {
    const now = places(await ask({ do: 'check', drags: [drag('hips', f, [0, -.05, 0], 10)] })), old = places(motion.character);
    let before = 1;
    for (let g = f; g >= 0 && g > f - 10; g--) { const by = (old(g, 0)[1] - now(g, 0)[1]) / .05; assert.ok(by <= before + .03 && by > -.03, `frame ${g}: ${by}`); before = by; }
  }
});
test('several drags are computed from the motion itself, the later one of a part in a frame counts', { skip }, async () => {
  const f = motion.frames >> 1, hips = drag('hips', f, [0, -.06, 0]), hand = drag('left-hand', f + 4, [0, .1, 0]), wrong = drag('left-hand', f + 4, [.2, 0, 0]);
  const now = places(await ask({ do: 'check', drags: [wrong, hips, hand] }));
  assert.ok(apart(now(f, 0), hips.position) < .0015 && apart(now(f + 4, 14), hand.position) < .0015);
  assert.deepEqual(places(await ask({ do: 'check', drags: [] }))(f, 0), places(motion.character)(f, 0));
  const plan = await ask({ do: 'plan', drags: [hips, hand] });
  assert.deepEqual([plan.keyframe.base, plan.keyframe.poses.map(p => p.frame), plan.compose.clips, plan.compose.targets.map(t => [t.joint, t.frame, t.falloffFrames])],
    [{ source: name, blendFrames: 1 }, [f - 12, f, f + 12], [{ source: name }], [['left-hand', f + 4, 12]]]);
  assert.equal((await ask({ do: 'plan', drags: [hand] })).keyframe, null);
});
test('what cannot be reached is said, and a joint that is turned too far', { skip }, async () => {
  const f = motion.frames >> 1, far = await ask({ do: 'move', drags: [drag('right-hand', f, [0, 0, 1.5])] });
  assert.equal(far.short.length, 1); assert.equal(far.short[0].part, 'right-hand'); assert.ok(far.short[0].metres > .3);
  const deep = await ask({ do: 'check', drags: [drag('hips', f, [0, -.45, 0])] });
  assert.ok(deep.after.beyondDegrees > deep.before.beyondDegrees + 5 && /ankle|knee|hip/.test(deep.after.beyondJoint), JSON.stringify(deep.after));
  const high = await ask({ do: 'move', drags: [drag('hips', f, [0, .35, 0])] });
  assert.ok(high.moved.length && high.moved.every(m => /foot/.test(m.part) && m.metres > .05), 'feet that hang in the air are said to have left their place');
});
test('at least ten answers a second', { skip }, async () => {
  const f = motion.frames >> 1, began = performance.now();
  for (let i = 0; i < 40; i++) assert.ok((await ask({ do: 'move', drags: [drag('hips', f, [0, -.05 - i * 1e-4, 0]), drag('right-hand', f, [0, .05, 0])] })).ok);
  const pace = 40000 / (performance.now() - began);
  assert.ok(pace >= 10, `${pace.toFixed(1)} a second`);
});
test('what it cannot do it refuses with a word', { skip }, async () => {
  const f = 5, d = drag('hips', f, [0, -.05, 0]), code = async message => { const row = await ask(message); assert.equal(row.ok, false); return row.code; };
  assert.equal(await code({ do: 'move', drags: [{ ...d, frame: motion.frames }] }), 'list');
  assert.equal(await code({ do: 'move', drags: Array(25).fill(d) }), 'list');
  assert.equal(await code({ do: 'write', drags: [d] }), 'order');
  assert.equal(await code({ do: 'open', source: name, sha256: '0'.repeat(64) }), 'changed');
  assert.equal(await code({ do: 'open', source: '../../secret.npz', sha256: '0'.repeat(64) }), 'engine');
  assert.ok((await ask({ do: 'move', drags: [d] })).ok, 'the motion that was open stays open');
});
