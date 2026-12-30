'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const helper = require('node:path').resolve(__dirname, '../../ruyi-workbench/resources/motion/drag-standin.py');
const run = code => spawnSync(process.env.RUYI_TEST_MOTION_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), ['-I','-B','-X','utf8','-c',code,helper],
  { stdio: 'inherit', windowsHide: true, timeout: 15000 });
const skip = run('import numpy').status !== 0 && 'Python with NumPy required';
// Load the drag calculations without the engine or its solvers.
function clip(code) {
  const result = run(`
import ast, sys, numpy as np
from contextlib import contextmanager
from types import SimpleNamespace
tree = ast.parse(open(sys.argv[1], encoding="utf-8").read())
tree.body = [n for n in tree.body if isinstance(n, (ast.ClassDef, ast.FunctionDef)) and n.name in ("Clip", "Sequence", "span", "fade", "influence", "valid_curve", "weights", "local_frames", "reading")]
exec(compile(tree, sys.argv[1], "exec"))
c = Clip.__new__(Clip)
LIMBS = "left-hand", "right-hand", "left-foot", "right-foot"
PARTS, SCOPES, ANGLES, SHOULDERS, SWIVELS = LIMBS, ("local",), {}, (), {}
POSED, FPS, LONGEST = 1500, 30, 3600
c.indices = dict(zip(LIMBS, [14,42,69,74]))
c.modern = False
${code}
`);
  assert.equal(result.status, 0, result.error?.message);
}

test('opening checks the original frame count before promoting the skeleton', { skip }, () => {
  clip(`
import hashlib
class Refused(Exception): pass
class Promoted(Exception): pass
def promote(r): raise Promoted()
source = lambda *_: SimpleNamespace(read_bytes=lambda: b"clip")
arrays = lambda _: dict(root_positions=np.empty((n,3)))
def load(spec):
    assert n <= LONGEST, "oversized clip reached the engine"
    return np.empty((n,77)), range(n), {}
compose = SimpleNamespace(load_clip=load, promote=promote, arrays=arrays)
for n in (3600, 3601):
    try: Clip("clip", hashlib.sha256(b"clip").hexdigest())
    except Promoted: assert n == 3600, "oversized clip reached promotion"
    except Refused as error: assert n == 3601 and str(error) == "long"
    else: raise AssertionError(n)
    assert compose.arrays is arrays
`);
});

for (const mode of ['2.3.2', 'old rules', 'palm']) test('wrist drags through solve and plan with ' + mode, { skip }, () => {
  clip(`
import json
c.n, c.sk, c.name, c.root = 3, object(), "clip", None
c.native = np.zeros((3,77,3,3))
c.r, c.p = c.native, np.zeros((3,3))
c.base = dict(posed_joints=np.ones((3,77,3)))
def effector_index(sk, part): return {"left-hand":14, "right-hand":42, "left-foot":69}[part]
mode = "${mode}"
def point(data, sk, part, frame):
    assert part.endswith("-hand")
    wrist = data["posed_joints"][frame, effector_index(sk, part)]
    if mode == "old rules": return wrist
    return wrist + np.array([frame / 100, -.023, .04 if part == "left-hand" else -.05])
motion_quality = SimpleNamespace() if mode == "2.3.2" else SimpleNamespace(target_points=point)
def fit_targets(data, sk, targets):
    xyz = data["posed_joints"].copy()
    for t in targets:
        part, f = t["joint"], t["frame"]
        j = effector_index(sk, part)
        origin = point(data, sk, part, f) if mode != "2.3.2" and part.endswith("-hand") else xyz[f,j]
        xyz[f,j] += t["position"] - origin
    return np.repeat(xyz[...,None],3,axis=-1), None
def pose_tracks(r, *args):
    return dict(posed_joints=r[...,0])
drags = [dict(frame=i, part=part, position=[.1,1.4,.3], reach=2) for i,part in enumerate(("left-hand","right-hand","left-foot"))]
original = json.dumps(drags)
seq, _ = c.solve(drags)
preview = seq.exported(0, c.n)
planned = c.plan(drags)["compose"]["targets"]
made, _ = fit_targets(c.base, c.sk, planned)
made = made[...,0]
for d, t in zip(drags, planned):
    if mode != "palm" or d["part"].endswith("-foot"): assert t["position"] == d["position"]
    for xyz in (preview, made):
        assert np.linalg.norm(xyz[d["frame"],effector_index(c.sk,d["part"])] - d["position"]) < .0015
assert json.dumps(drags) == original
assert c.plan(json.loads(original))["compose"]["targets"] == planned
`);
});

test('S6 an old low left foot cannot hide a newly sunken right foot', { skip }, () => {
  clip(`
c.sk = SimpleNamespace(bone_order_names=["LeftFoot","LeftToeBase","RightFoot","RightToeBase"])
def beyond(*args): return np.zeros((2,1)), ["knee"]
def slide(*args): return np.zeros((2,2))
xyz = np.zeros((2,4,3))
xyz[1,0,1] = -.05
data = dict(posed_joints=xyz, global_rot_mats=None)
c.old = c.measure(None, data)
xyz[1,3,1] = -.04
sunk = c.worse(c.measure(None, data))["sunk"]
assert sunk == dict(frame=1, part="right-foot", metres=.04), sunk
`);
});

test('S7 distant targets compute only merged intervals', { skip }, () => {
  clip(`
c.n = 9600
c.base = dict(posed_joints=np.zeros((c.n,77,3)))
c.r, c.p = np.arange(c.n), np.arange(c.n)
c.solve = lambda drags: (Sequence(c), drags)
c.sk = None
FPS = 30
calls = []
def pose_tracks(r, *args):
    calls.append([int(r[0]), len(r)])
    return {"posed_joints": np.zeros((len(r),77,3))}
c.picture = lambda first, end, xyz: dict(first=first,end=end)
c.missed = lambda *args: dict(moved=[],short=[])
c.move([dict(part="left-hand",frame=f,reach=15) for f in (20,30,9580)])
assert calls == [[5,41],[9565,31]], calls
`);
});
