"""Exercise the actual tools on a moving 77-joint clip, including installations with an empty studio."""
import hashlib
from copy import deepcopy
import importlib.util
import json
from pathlib import Path
import sys
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("standin", sys.argv[2])
drag = importlib.util.module_from_spec(spec)
spec.loader.exec_module(drag)
import plugin
from kimodo.exports import motion_io

np, compose, keys = drag.np, drag.compose, drag.motion_keys
N, F = 72, 36


def fixture(home):
    path = home / "jobs/test/motion.npz"
    path.parent.mkdir(parents=True, exist_ok=True)
    args = dict(frames=N, poses=[dict(frame=t, pose=dict(preset="stand")) for t in (0, N-1)])
    walked, _, sourced = keys.walked(args, None, N)
    r, p, *_ = drag.keys_solver.solve(walked, None, N, sourced)
    p[:, 2] += np.linspace(0, .15, N)
    r[:, 1] = drag.Rotation.from_euler("y", .1*np.sin(np.arange(N)[:, None]/11)).as_matrix() @ r[:, 1]
    data = compose.derive(r, p, compose.skeleton(77), 0., drag.torch.float32)
    # Distinguish inherited labels from a fresh estimate, on both sides and throughout the clip.
    data["foot_contacts"][::3] = 0
    data["foot_contacts"][1::3] = 1
    np.savez(path, **{k: v.numpy() for k, v in data.items()})
    return path


class Export(Exception):
    pass


def capture(path, motion):
    raise Export({k: v.numpy() for k, v in motion.items()})


def execute(job, step):
    if "keyframe" in step:
        args = step["keyframe"]
        keys.keyframe(job, keys.prepared(args) if hasattr(keys, "prepared") else args, lambda *a: None)
    else:
        compose.compose(job, dict(step["compose"], unreal=False, blender=False), lambda *a: None)


def written(path, steps, case):
    """Use real tool output as the next job's input, including the engine's own NPZ writer and reader."""
    for i, step in enumerate(deepcopy(steps)):
        job = plugin.HOME / "jobs" / f"{case:016x}{i:016x}"
        job.mkdir(exist_ok=True)
        base = step["keyframe"]["base"] if "keyframe" in step else step["compose"]["clips"][0]
        base["source"] = path.relative_to(plugin.HOME).as_posix()
        execute(job, step)
        path = job / "motion.npz"
    return drag.arrays(path.read_bytes())


def replay(path, steps):
    state = drag.arrays(path.read_bytes())
    with patch.object(motion_io, "save_kimodo_npz", capture), patch.object(compose, "save_kimodo_npz", capture):
        for step in steps:
            with patch.object(compose, "arrays", return_value=state), patch.object(drag.keys_solver, "arrays", return_value=state):
                try:
                    execute(path.parent, step)
                except Export as saved:
                    state = saved.args[0]
                else:
                    raise AssertionError("no NPZ export")
    return state


def verify(c, path, rows, case=None):
    plan = c.plan(rows)
    expected = written(path, plan["steps"], case) if case else replay(path, plan["steps"])
    result = expected["posed_joints"]
    seq, _ = c.solve(rows, checking=True)
    for k in ("posed_joints", "local_rot_mats", "global_rot_mats", "foot_contacts", "root_positions"):
        np.testing.assert_array_equal(seq.values[k], expected[k], err_msg=str((rows, k)))
    assert result.shape == (N, 77, 3)
    preview = seq.exported(0, N)
    gap = float(np.linalg.norm(preview-result, axis=2).max())
    # 2.3.2 still uses double-precision FK for display before rounding to millimetres.
    assert gap <= (0. if c.modern else 1e-6), (rows, gap)
    check, move = c.check(rows), c.move(rows)
    assert check["contacts"] == c.contacts(expected), rows
    for picture in [check, *move.get("intervals", [move])]:
        a, b = picture["first"], picture["end"]
        expected = c.picture(a, b, preview[a:b])
        for k, value in expected.items():
            assert picture[k] == value, (rows, k)
    return result, gap


def run(home):
    plugin.HOME = home
    path = fixture(home)
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    c = drag.Clip("jobs/test/motion.npz", digest)
    base = c.base["posed_joints"]
    def row(part, scope="local", **fields):
        return dict(part=part, scope=scope, frame=F, reach=12, **fields)

    def point(part, by, scope="local"):
        return row(part, scope, position=(base[F, c.indices[part]]+by).tolist())

    def refused(d, code):
        for action in (c.plan, c.move, c.check):
            try:
                action([d])
            except drag.Refused as error:
                assert str(error) == code, (d, error)
            else:
                raise AssertionError(d)

    parts = c.opened()["parts"]
    old = [*drag.LIMBS, "hips"]
    current, modern = c, c.modern
    with patch.object(drag, "VERSION", "2.3.2"):
        c = drag.Clip("jobs/test/motion.npz", digest)
    assert [p["part"] for p in c.parts()] == old
    assert all(p["scopes"] == ["local"] for p in c.parts())
    for part in set(drag.PARTS)-set(old):
        refused(point(part, [0, 0, 0]), "unsupported")
    for scope in drag.SCOPES[1:]:
        refused(point("left-hand", [0, 0, 0], scope), "unsupported")
    hand = point("right-hand", [0, .05, .05])
    assert c.plan([hand]) == c.plan([{k: v for k, v in hand.items() if k != "scope"}])
    assert c.check([point("hips", [0, -.05, 0]), hand])["short"] == []
    c = current
    for bad in (None, {}, dict(hand, scope=None), dict(hand, scope="later"), dict(hand, frame=True),
                dict(hand, reach=121), dict(hand, position=[1, 2, np.nan]), dict(hand, angles={}),
                row("head", angles=dict(pitchDegrees=61)), row("chest", angles=dict(twistDegrees=False)),
                row("left-knee", angles=dict(swivelDegrees=121)), row("right-shoulder", angles=dict(raiseDegrees=-16))):
        if modern or not isinstance(bad, dict) or bad.get("part") in old:
            refused(bad, "list")
    if not modern:
        verify(c, path, [point("hips", [0, -.05, 0]), hand], 3)
        return {"engine": plugin.VERSION}
    assert [p["part"] for p in parts] == list(drag.PARTS)
    assert all(tuple(p["scopes"]) == drag.SCOPES and p["limits"] for p in parts)
    results = {}
    for part in drag.PARTS:
        for scope in drag.SCOPES:
            if part == "head":
                d = row(part, scope, position=[1., 1.4, 2.])
            elif part == "chest":
                d = row(part, scope, angles=dict(leanDegrees=12, sideDegrees=-6, twistDegrees=14))
            elif part in drag.SWIVELS:
                d = point(part, [.04, 0, .02], scope)
            else:
                d = point(part, [.02, -.05 if part == "hips" else .035, .015], scope)
            xyz, gap = verify(c, path, [d])
            results.setdefault(part, {})[scope] = gap*100
            change = np.linalg.norm(xyz-base, axis=2)
            assert change[F].max() > .001, (part, scope)
            for t, active in [(0, scope in ("whole", "until")), (N-1, scope in ("whole", "onward"))]:
                assert (change[t].max() > .0001) == active, (part, scope, t, change[t].max())
            if part in drag.SWIVELS:
                assert change[:, c.ends[drag.SWIVELS[part]]].max() < .001, (part, scope, change[:, c.ends[drag.SWIVELS[part]]].max())
            if part == "body":
                np.testing.assert_allclose(xyz[F]-base[F], np.tile([.02, 0, .015], (77, 1)), atol=1e-6)
                if scope != "whole":
                    edge = F+12 if scope == "until" else F-12
                    assert change[edge, 0] < 1e-6
                    assert 0 < change[(F+edge)//2, 0] < change[F, 0]
            if part == "hips":
                assert change[:, [69, 74]].max() < .001
    mixed = [point("body", [.035, 0, .02], "whole"), point("hips", [0, -.06, .025], "onward"),
             row("head", "until", angles=dict(yawDegrees=20, pitchDegrees=-8)),
             row("right-shoulder", angles=dict(raiseDegrees=8, forwardDegrees=4)), hand,
             row("right-elbow", "onward", angles=dict(swivelDegrees=30))]
    results["mixed"] = verify(c, path, mixed, 1)[1]*100
    verify(c, path, [dict(hand, frame=1, reach=120, scope="onward"), dict(mixed[2], frame=N-1)], 2)
    verify(c, path, [point("hips", [0, -.05, 0]), hand], 3)
    verify(c, path, [mixed[2], mixed[3], point("left-hand", [0, .04, .01], "whole")], 4)
    assert c.check([point("left-hand", [0, 0, 2], "whole")])["short"]
    assert c.check([row("head", "whole", position=[0, 1.7, -4])])["short"]
    assert c.check([point("hips", [0, .4, 0], "until")])["moved"]
    assert not c.check([point("body", [.1, 0, 0], "whole")])["moved"]
    assert c.check([point("body", [.1, 0, 0], "onward")])["slipped"]
    assert c.check([point("hips", [0, -.5, 0], "whole")])["turned"]
    # The foot's own edit starts much later than the unintended lift.
    up = dict(point("hips", [0, .35, 0], "until"), frame=5, reach=5)
    foot = dict(point("left-foot", [.02, .01, .02], "onward"), frame=55, reach=6)
    for action in (c.move, c.check):
        prior = next(m for m in action([up])["moved"] if m["part"] == "left-foot")
        assert prior["frame"] < 10 and prior["metres"] > .2
        assert prior in action([up, foot])["moved"]
    jump = dict(point("body", [.1, 0, 0], "onward"), reach=1)
    slides = c.check([jump])["slipped"]
    assert {x["part"] for x in slides if x["frame"] == F and x["metres"] > .09} == set(drag.LIMBS[2:])
    # A clipped ramp still has the reach requested, including a partially faded lookAt.
    for f, edge, scope in ((1, 0, "onward"), (N-2, N-1, "until")):
        body = dict(jump, scope=scope, frame=f, reach=120, position=(base[f, 0]+[.1, 0, 0]).tolist())
        seq, _ = c.solve([body])
        assert abs(seq.p[edge, 0]-base[edge, 0, 0]-.1*drag.fade(1/120)) < 1e-6
        for head in (dict(angles=dict(yawDegrees=30)), dict(position=[1., 1.4, 2.])):
            seq, _ = c.solve([dict(row("head", scope, **head), frame=f, reach=120)])
            assert np.linalg.norm(seq.r[edge, 6]-c.r[edge, 6]) > .05
    offset = dict(hand, scope="whole", frame=5, position=(base[5, 42]+[0, .05, .03]).tolist())
    local = dict(hand, frame=49, position=(base[49, 42]+[0, .10, .03]).tolist())
    for action in (c.move, c.check):
        assert not action([offset, local])["short"]
        assert action([offset, dict(local, position=[2, 2, 2])])["short"]
    swivel = row("left-elbow", angles=dict(swivelDegrees=-120))
    for action in (c.move, c.check):
        assert action([swivel])["short"][0]["degrees"] > 2
        assert not action([row("right-knee", angles=dict(swivelDegrees=30))])["short"]
    # Straighten the arm. The reference plane now depends on the hinge alone.
    seq = drag.Sequence(c)
    seq.r = seq.r.copy()
    seq.r[:, 13] = np.eye(3)
    seq._data = None
    angles, radius, *_ = seq.plane("left-elbow")
    assert np.isfinite(angles).all() and radius.min() > .01
    seq.goals["left-hand"] = seq.track("left-hand")
    seq.data["posed_joints"][:, 14] = seq.data["posed_joints"][:, 12]
    assert c.missed(c.asked([swivel]), seq, seq.data["posed_joints"])["short"][0]["degrees"] is None
    with patch.object(c, "n", 1500), patch.object(drag.Sequence, "key", side_effect=AssertionError("started solving")):
        many = [dict(swivel, frame=t*30, scope="whole") for t in range(24)]
        hands = [dict(row(drag.LIMBS[i % 2], position=[0, 1, 0]), frame=100+i*100) for i in range(12)]
        assert len(c.asked([dict(swivel, scope="whole"), *hands])) == 13  # hands and feet are solved in one pass
        for action in (c.move, c.check, c.plan):
            try:
                action(many)
            except drag.Refused as error:
                assert str(error) == "swivel_budget"
            else:
                raise AssertionError("unbounded swivels")
    return results


drag.OUT.write(json.dumps(run(Path(sys.argv[3])))+"\n")
drag.OUT.flush()

