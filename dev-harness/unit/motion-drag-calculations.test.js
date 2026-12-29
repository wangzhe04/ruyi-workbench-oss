'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const helper = require('node:path').resolve(__dirname, '../../ruyi-workbench/resources/motion/drag-standin.py');
const run = code => spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-I','-B','-c',code,helper],
  { stdio: 'inherit', windowsHide: true, timeout: 15000 });
const skip = run('import numpy').status !== 0 && 'Python with NumPy required';
// Load just Clip. No engine imports, files or solver.
function clip(code) {
  const result = run(`
import ast, sys, numpy as np
from types import SimpleNamespace
tree = ast.parse(open(sys.argv[1], encoding="utf-8").read())
tree.body = [n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "Clip"]
exec(compile(tree, sys.argv[1], "exec"))
c = Clip.__new__(Clip)
LIMBS = "left-hand", "right-hand", "left-foot", "right-foot"
${code}
`);
  assert.equal(result.status, 0, result.error?.message);
}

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
c.solve = lambda drags: (np.arange(c.n), np.arange(c.n))
c.sk = None
FPS = 30
calls = []
def pose_tracks(r, *args):
    calls.append([int(r[0]), len(r)])
    return {"posed_joints": r}
c.picture = lambda first, end, xyz: dict(first=first,end=end)
c.missed = lambda *args: dict(moved=[],short=[])
c.move([dict(part="left-hand",frame=f,reach=15) for f in (20,30,9580)])
assert calls == [[5,41],[9565,31]], calls
`);
});
