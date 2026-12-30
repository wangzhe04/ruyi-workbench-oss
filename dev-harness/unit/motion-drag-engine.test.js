'use strict';
// The helper of dragging (ruyi-workbench/resources/motion/drag-standin.py) with a real Motion Engine: its Python, its solvers, its own clips.
// RUYI_TEST_MOTION_ENGINE names the folder of an installed engine that has at least one human motion in its studio. Without it these are
// skipped (RUYI_TEST_MOTION_PYTHON: its Python, when that lies elsewhere). Nothing is written there: Python runs with -B, and the test looks afterwards.
require('../lib/self-isolate-home.js');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process'), crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const typed = (text, Type) => new Type(Uint8Array.from(Buffer.from(text, 'base64')).buffer);
const engine = process.env.RUYI_TEST_MOTION_ENGINE || '', missing = !engine && 'RUYI_TEST_MOTION_ENGINE names no engine';
const HELPER = path.resolve(__dirname, '../../ruyi-workbench/resources/motion/drag-standin.py');
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const clips = () => fs.readdirSync(path.join(engine, 'studio/jobs'), { recursive: true }).map(f => 'jobs/' + f.replaceAll('\\', '/')).filter(f => /\/motion\.npz$/.test(f)).sort();
const skip = missing || (!fs.existsSync(path.join(engine, 'studio/jobs')) || !clips().length) && 'no installed motion';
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

test('all 77 joints at every frame agree with ordered engine exports for each handle and scope', { skip: missing }, t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ruyi-drag-replay-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const output = path.join(dir, 'gaps.json'), fd = fs.openSync(output, 'w');
  try {
    const result = cp.spawnSync(process.env.RUYI_TEST_MOTION_PYTHON || path.join(engine, 'runtime/python.exe'),
      ['-I', '-B', '-X', 'utf8', path.join(__dirname, 'motion-drag-replay.py'), engine, HELPER, dir], { stdio: ['ignore', fd, 'inherit'], windowsHide: true });
    assert.equal(result.status, 0, result.error?.message);
  } finally { fs.closeSync(fd); }
  const gaps = JSON.parse(fs.readFileSync(output, 'utf8'));
  if (gaps.engine) return t.diagnostic('legacy controls and refusals on ' + gaps.engine);
  assert.equal(gaps.mixed, 0);
  for (const part of [...Object.keys(J), 'body', 'head', 'chest', ...['shoulder', 'elbow', 'knee'].flatMap(j => ['left-' + j, 'right-' + j])]) {
    assert.deepEqual(gaps[part], { local: 0, onward: 0, whole: 0, until: 0 }, part);
  }
});
test('it tells the motion as the engine has it', { skip }, () => {
  assert.deepEqual([motion.character.joints.length, motion.character.joints[42], motion.character.parents[0]], [77, 'RightHand', -1]);
  for (const key of ['slideMetres', 'beyondDegrees', 'beyondJoint', 'beyondFrame']) assert.ok(key in motion.before, key);
});
// The first installed clip can be a wave with an already fully raised arm. Keep precision targets
// inside its actual two-bone reach, leaving room for the optional 6 cm hip adjustment.
function reachableHand(part, frame, by) {
  const d = drag(part, frame, by), at = places(motion.character), j = J[part];
  const elbow = motion.character.parents[j], shoulder = at(frame, motion.character.parents[elbow]);
  const length = apart(shoulder, at(frame, elbow)) + apart(at(frame, elbow), at(frame, j));
  const distance = apart(shoulder, d.position), max = length - .09;
  if (distance > max) d.position = d.position.map((x, i) => shoulder[i] + (x - shoulder[i]) * max / distance);
  assert.ok(apart(d.position, at(frame, j)) > .01, 'the wrist must actually move');
  return d;
}
const bezier = { in: [0, 0, 0, 1], out: [1, 0, 1, 0] };
test('Bezier handles set the sampled time and weight in move, check and plan, including a clipped ramp', { skip }, async t => {
  const frame = 6, hips = { ...drag('hips', frame, [0, -.08, 0], 12), bezier };
  for (const bad of [null, {}, { ...bezier, in: [.8, 0, .2, 1] }, { ...bezier, out: [0, 0, 1, 2] },
    { ...bezier, out: [0, 0, 1, true] }, { ...bezier, out: [0, 0, 1] }, { ...bezier, other: [] }]) {
    assert.equal((await ask({ do: 'move', drags: [{ ...hips, bezier: bad }] })).code, 'list');
  }
  if (!motion.parts[0].bezier) {
    assert.equal((await ask({ do: 'plan', drags: [hips] })).code, motion.frames > motion.longestHips ? 'long' : 'unsupported');
    return t.diagnostic('the legacy solver cannot silently discard a custom curve');
  }
  const [quick, check, plan] = await Promise.all(['move', 'check', 'plan'].map(action => ask({ do: action, drags: [hips] })));
  for (const result of [quick, check, plan]) assert.equal(result.ok, true, JSON.stringify(result.error));
  const poses = plan.steps[0].keyframe.poses;
  assert.equal(poses.length, frame + 12 + 1);
  const old = places(motion.character);
  for (let g = 0; g <= frame + 12; g++) {
    // Incoming x=t^3, y=3t²-2t³. Outgoing x=1-(1-t)^3, y=(1-t)^3.
    const u = Math.cbrt(1 + (g - frame) / 12);
    const weight = g < frame ? u * u * (3 - 2 * u) : 1 - (g - frame) / 12;
    assert.ok(Math.abs(poses[g].pelvis.by[1] + weight * .08) < 1e-6, 'tool frame ' + g);
    for (const result of [quick, check]) assert.ok(Math.abs(places(result)(g, 0)[1] - old(g, 0)[1] + weight * .08) < 1e-6, 'preview frame ' + g);
  }
  const hand = { ...reachableHand('right-hand', frame, [0, .06, .04]), bezier };
  const second = reachableHand('right-hand', frame + 5, [0, .04, .03]);
  const both = await ask({ do: 'check', drags: [hand, second] });
  for (const d of [hand, second]) assert.ok(apart(places(both)(d.frame, 42), d.position) < .0015, 'overlap at ' + d.frame);
  const head = { part: 'head', angles: { yawDegrees: -24 }, frame, reach: 12, scope: 'until', bezier };
  const held = await ask({ do: 'plan', drags: [head] });
  const keys = held.steps[0].keyframe.poses;
  assert.deepEqual(keys[0], { frame: 0, head: head.angles });
  assert.ok(Math.abs(keys.find(p => p.frame === frame + 6).head.yawDegrees + 12) < 1e-6);
});

test('Bezier dense keys survive the engine pose limit and real file export', { skip: missing }, t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ruyi-drag-bezier-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const code = `import hashlib, importlib.util, json, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location("standin", sys.argv[2])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
import plugin
if tuple(map(int, plugin.VERSION.split(".")[:2])) < (2, 4):
    sys.exit(0)
plugin.HOME = Path(sys.argv[3])
source = plugin.HOME / "jobs" / "original" / "motion.npz"
source.parent.mkdir(parents=True)
n, frame = 248, 124
args = dict(frames=n, poses=[dict(frame=i, pose=dict(preset="stand")) for i in (0, n-1)])
walked, _, sourced = m.motion_keys.walked(args, None, n)
r, p, *_ = m.keys_solver.solve(walked, None, n, sourced)
p[:, 2] += m.np.linspace(0., .2, n)
data = m.compose.derive(r, p, m.compose.skeleton(77), 0., m.torch.float32)
m.np.savez(source, **{k: v.numpy() for k, v in data.items()})
clip = m.Clip("jobs/original/motion.npz", hashlib.sha256(source.read_bytes()).hexdigest())
def row(part, **fields):
    return dict(part=part, frame=frame, reach=120, bezier=json.loads(sys.argv[4]), **fields)
def at(part, by):
    return (clip.base["posed_joints"][frame, clip.indices[part]]+by).tolist()
rows = [row("body", position=at("body", [.1, 0, 0])),
        row("head", angles=dict(yawDegrees=-20)),
        row("right-hand", position=at("right-hand", [.1, .04, .04]))]
plan = clip.plan(rows)
assert len(plan["steps"]) == 6
for i, step in enumerate(plan["steps"]):
    job = plugin.HOME / "jobs" / f"{i:032x}"
    job.mkdir()
    arg = step["keyframe"]
    assert len(arg["poses"]) <= m.motion_keys.MAX_POSES
    arg["base"]["source"] = source.relative_to(plugin.HOME).as_posix()
    m.motion_keys.keyframe(job, m.motion_keys.prepared(arg), lambda *a: None)
    source = job / "motion.npz"
written = m.arrays(source.read_bytes())
quick, checked = clip.move(rows), clip.check(rows)
for result in (quick, checked):
    a, b = result["first"], result["end"]
    picture = clip.picture(a, b, written["posed_joints"][a:b])
    for key in ("origins", "positions"):
        assert result[key] == picture[key], key
assert checked["contacts"] == clip.contacts(written)
for i in (159, 160, 161, 162, 163, 164, 165):
    expected = .1*(1.-(i-frame)/120.)
    assert abs(written["root_positions"][i, 0]-p[i, 0]-expected) < 1e-6
elbow = row("left-elbow", angles=dict(swivelDegrees=20))
elbow["reach"] = 12
swivel = clip.plan([elbow])["steps"][0]["keyframe"]
assert swivel["base"]["blendFrames"] == 1 and len(swivel["poses"]) == 23
clip.n = 1500
for action in (clip.move, clip.check, clip.plan):
    # The dense hand ramps are disjoint. They need multiple passes on top of a full swivel.
    full = dict(elbow, scope="whole")
    many = [dict(rows[-1], frame=i, part=part) for part in m.LIMBS for i in range(120, 1500, 300)]
    try:
        action([full, *many])
    except m.Refused as error:
        assert str(error) == "swivel_budget"
    else:
        raise AssertionError("swivel budget lost when local targets become keyframes")
clip.n = m.POSED+1
assert all(not item["bezier"] for item in clip.parts())
try:
    clip.plan([rows[-1]])
except m.Refused as error:
    assert str(error) == "long"
else:
    raise AssertionError("long motion silently dropped a custom curve")
clip.n = n
clip.modern = False
assert all(not item["bezier"] for item in clip.parts())
for action in (clip.plan, clip.move, clip.check):
    try:
        action([rows[-1]])
    except m.Refused as error:
        assert str(error) == "unsupported"
    else:
        raise AssertionError("legacy solver lost custom handles")`;
  const result = cp.spawnSync(process.env.RUYI_TEST_MOTION_PYTHON || path.join(engine, 'runtime/python.exe'),
    ['-I', '-B', '-X', 'utf8', '-c', code, engine, HELPER, dir, JSON.stringify(bezier)], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.error?.message || result.stderr);
});

test('a hand gets where it is put, and nothing else moves', { skip }, async () => {
  const f = motion.frames >> 1, d = reachableHand('right-hand', f, [0, .1, .08]), whole = await ask({ do: 'check', drags: [d] }), now = places(whole), old = places(motion.character);
  assert.ok(apart(now(f, 42), d.position) < .0015);
  for (let g = 0; g < motion.frames; g++) for (const j of [0, 6, 14, 69, 74]) assert.ok(apart(now(g, j), old(g, j)) < 1e-6, `joint ${j} in frame ${g}`);
  for (const g of [0, f - 12, f + 12, motion.frames - 1]) assert.ok(apart(now(g, 42), old(g, 42)) < 1e-6, 'outside its reach: frame ' + g);
  const quick = await ask({ do: 'move', drags: [d] });
  assert.deepEqual([quick.first, quick.end], [f - 12, f + 13]);
  for (let g = quick.first; g < quick.end; g++) assert.ok(apart(places(quick)(g, 42), now(g, 42)) < 1e-6, 'the quick answer is the checked one');
});
test('both wrist handles land within 1.5 mm in preview, check and the actual plan, including after a hip key', { skip }, async () => {
  const f = motion.frames >> 1, plans = [];
  for (const drags of [[reachableHand('right-hand', f, [0, .1, .08])], [drag('hips', f, [0, -.06, 0]), reachableHand('left-hand', f + 4, [0, .1, 0])]]) {
    const hand = drags.at(-1);
    for (const action of ['move', 'check']) {
      const row = await ask({ do: action, drags });
      const gap = apart(places(row)(hand.frame, J[hand.part]), hand.position);
      assert.ok(gap < .0015, `${action} ${hand.part}: ${gap * 1000} mm`);
      assert.deepEqual(row.short, []);
    }
    plans.push([await ask({ do: 'plan', drags }), hand]);
  }
  // Replay the wire requests independently of Clip and its preview cache.
  const code = `import json, os, sys
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
sys.path.insert(0, sys.argv[1])
import torch
torch.set_num_threads(1)
import compose, motion_keys
from motion_quality import effector_index
from pathlib import Path
from unittest.mock import patch
from kimodo.exports import motion_io

# Stop both engine tools at NPZ export. Feed the keyframed arrays into compose as its source.
class Captured(Exception):
    pass
def capture(path, motion):
    raise Captured({k: v.numpy() for k, v in motion.items()})
def run(tool, args):
    try:
        tool(Path("."), args, lambda *a: None)
    except Captured as saved:
        return saved.args[0]
    raise AssertionError("no motion exported")
def replay(plan, hand):
    with patch.object(motion_io, "save_kimodo_npz", capture), patch.object(compose, "save_kimodo_npz", capture):
        if plan["keyframe"]:
            base = run(motion_keys.keyframe, plan["keyframe"])
            with patch.object(compose, "arrays", return_value=base):
                result = run(compose.compose, plan["compose"])
        else:
            result = run(compose.compose, plan["compose"])
    xyz = result["posed_joints"]
    joint = effector_index(compose.skeleton(xyz.shape[1]), hand["part"])
    return xyz[hand["frame"], joint].tolist()
print(json.dumps([replay(plan, hand) for plan, hand in json.load(sys.stdin)]))`;
  const result = cp.spawnSync(process.env.RUYI_TEST_MOTION_PYTHON || path.join(engine, 'runtime/python.exe'),
    ['-I', '-B', '-X', 'utf8', '-c', code, engine], { input: JSON.stringify(plans), encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.error?.message || result.stderr);
  const wrists = JSON.parse(result.stdout);
  for (const [i, [, hand]] of plans.entries()) {
    const gap = apart(wrists[i], hand.position);
    assert.ok(gap < .0015, `plan ${hand.part}: ${gap * 1000} mm`);
  }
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
  const goal = drag('right-hand', f, [0, 0, 1.5]).position;
  assert.ok(Math.abs(far.short[0].metres - apart(places(far)(f, J['right-hand']), goal)) < .0015, 'reported miss matches the wrist shown');
  const down = drag('hips', f, [0, -.45, 0]), deep = await ask({ do: 'check', drags: [down] });
  // A pre-existing shoulder error can be the worst in the clip. Compare each leg joint at the very same frame.
  const worse = deep.turned.find(r => /-(ankle|knee|hip)$/.test(r.joint) && Math.abs(r.frame - f) <= down.reach && r.after > r.before + 5);
  assert.ok(worse, JSON.stringify(deep.turned));
  assert.ok(deep.after.beyondDegrees >= worse.after, JSON.stringify(deep.after));
  const high = await ask({ do: 'move', drags: [drag('hips', f, [0, .35, 0])] });
  assert.ok(high.moved.length && high.moved.every(m => /foot/.test(m.part) && m.metres > .05), 'feet that hang in the air are said to have left their place');
});
test('a standing foot that the hips pull away is named, also when it has a drag of its own', { skip }, async () => {
  const f = motion.frames >> 1, away = f + 25 < motion.frames ? f + 25 : f - 25, up = drag('hips', f, [0, .35, 0]), alone = await ask({ do: 'check', drags: [up] });
  const left = row => row.moved.find(m => m.part === 'left-foot'), named = left(alone);
  assert.ok(named?.metres > .05);
  assert.deepEqual(left(await ask({ do: 'check', drags: [drag('left-foot', away, [0, .03, 0], 5), up] })), named, 'a small drag of this foot somewhere else');
  // In the same second: where its own drag put it is right, the rest is not.
  const near = await ask({ do: 'check', drags: [drag('left-foot', f, [0, .03, 0], 4), up] });
  assert.ok(near.short.some(s => s.part === 'left-foot') && left(near)?.metres > .05 && Math.abs(left(near).frame - f) >= 4, JSON.stringify([near.short, near.moved]));
  assert.deepEqual((await ask({ do: 'check', drags: [drag('left-foot', f, [.02, .02, 0], 6), drag('left-foot', f + 4, [.02, .04, 0], 6), drag('hips', f, [0, -.08, 0])] })).moved, [], 'feet that go only where they were dragged are not named');
});
test('a fault that was there before hides no new one, and what lies beside the motion is read', { skip }, t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ruyi-drag-beside-')), put = (name, value) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), JSON.stringify(value)); };
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  put('keyed/motion.ue.json', { rootMotion: 'inPlace' }); put('keyed/objects.json', { objects: [{ name: 'sword', positions: [] }, { name: 'crate' }] });
  put('keyed/request.json', { args: { objects: [{ name: 'sword', held: [{ joint: 'chest', startFrame: 0, endFrame: 27 }, { joint: 'right-hand', startFrame: 27, endFrame: 60 }] }, { name: 'crate' }, { name: 'left out', held: [{ joint: 'chest', startFrame: 0, endFrame: 9 }] }] } });
  // A job that was put together writes down itself who holds what.
  put('joined/edit.json', { rootMotion: 'pelvis' }); put('joined/request.json', { args: { clips: [] } }); put('joined/objects.json', { objects: [{ name: 'cup', held: [{ joint: 'left-hand', startFrame: 5, endFrame: 9, hangs: true }] }] });
  // Three frames and two joints made up: a joint far beyond its limit, a foot that slides and one in the ground, each before and somewhere else.
  const code = `import sys, json, importlib.util, pathlib
spec = importlib.util.spec_from_file_location("standin", sys.argv[2]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
a, c = m.np.array, object.__new__(m.Clip)
# Heights by frame, then left ankle/toe and right ankle/toe. The low left ankle persists.
low = m.np.full((3, 4), .02)
low[0, 0] = low[2, 0] = -.08
c.joints, c.old = ["left-knee", "right-hip"], (a([[.2, .0], [.0, .0]]), a([[40., 0.], [0., 0.], [0., 0.]]), low)
now = a([[.1, .0], [.0, .05]]), a([[40., 0.], [0., 12.], [0., 1.5]]), low.copy()
now[2][2, 3] = -.03
files = [pathlib.Path(sys.argv[3])/name/"motion.npz" for name in ("nothing", "keyed", "joined")]
m.OUT.write(json.dumps([c.numbers(c.old), c.numbers(now), c.worse(now), c.worse(c.old), [[m.root_of(f), m.things_of(f)] for f in files]])); m.OUT.flush()`;
  const said = cp.spawnSync(process.env.RUYI_TEST_MOTION_PYTHON || path.join(engine, 'runtime/python.exe'), ['-I', '-B', '-X', 'utf8', '-c', code, engine, HELPER, dir], { encoding: 'utf8', windowsHide: true });
  assert.equal(said.status, 0, said.stderr);
  const [was, is, worse, same, beside] = JSON.parse(said.stdout);
  assert.ok(is.beyondDegrees === was.beyondDegrees && is.slideMetres < was.slideMetres, 'the two numbers alone tell nothing');
  assert.deepEqual(worse, { turned: [{ joint: 'right-hip', frame: 1, before: 0, after: 12 }], slipped: [{ part: 'right-foot', frame: 2, metres: .05 }], sunk: { frame: 2, part: 'right-foot', metres: .03 } });
  assert.deepEqual(same, { turned: [], slipped: [], sunk: null });
  assert.deepEqual(beside, [[null, []], ['inPlace', [{ name: 'sword', held: [['chest', 0, 27], ['right-hand', 27, 60]] }]], ['pelvis', [{ name: 'cup', held: [['left-hand', 5, 9]] }]]]);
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
