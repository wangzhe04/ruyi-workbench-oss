"""STAND-IN for an entry point that the Ruyi Motion Engine does not have yet.

Somebody drags a hand, a foot or the hips of a motion on its page. This small process stays while that goes on and answers in
milliseconds, with the engine's own solvers: motion_edit.fit_targets (what `targets` of motion_compose uses) for hands and feet,
motion_keys_solve.solve (what motion_keyframe uses on a base clip) for the hips. It writes nothing. `plan` says how the two tools
of the engine are asked for the same list, so what is kept is what was seen. It goes away when the engine offers this itself.

python -I -B -X utf8 drag-standin.py <folder of the engine>
One JSON object per line on stdin and stdout: open {source, sha256}, move {drags}, check {drags}, plan {drags}.
A drag is {part, frame, reach, position}: a wrist, an ankle or the pelvis at that place (metres) in that frame, fading out over
`reach` frames on both sides. Parts: left-hand, right-hand, left-foot, right-foot, hips.
"""
import base64
import hashlib
import io
import json
import os
import sys
import time
import zipfile

os.environ["CUDA_VISIBLE_DEVICES"] = "-1"          # a drag needs no graphics card
sys.path.insert(0, sys.argv[1])
# What the engine prints is not an answer.
OUT = os.fdopen(os.dup(1), "w", encoding="utf8", newline="\n")
os.dup2(2, 1)

import numpy as np
from scipy.spatial.transform import Rotation
import torch

torch.set_num_threads(1)            # these pieces are small: a second thread mostly waits for the first one
import compose
import motion_keys
import motion_keys_solve as keys_solver
from motion_edit import fit_targets
from motion_quality import effector_index, pose_tracks
from plugin import source

FPS, LONGEST, POSED = 30, 3600, motion_keys.MAX_FRAMES
LIMBS = "left-hand", "right-hand", "left-foot", "right-foot"
DEGREES = 180./np.pi


class Refused(Exception):
    """A reason the page has words for."""


def packed(values, kind):
    return base64.b64encode(np.ascontiguousarray(values).astype(kind).tobytes()).decode("ascii")


def arrays(raw):
    """The arrays of a motion file, as the engine reads them, from bytes that are in memory already."""
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        items = archive.infolist()
        if len(items) > 64 or sum(item.file_size for item in items) > 128*1024**2:
            raise Refused("large")
    with np.load(io.BytesIO(raw), allow_pickle=False) as data:
        return {key: data[key] for key in data.files}


def fade(u):
    """The weight that fit_targets gives a frame, u reaches away from the drag."""
    u = min(1., abs(u))
    return 1.-u*u*(3.-2.*u)


# ---- the two numbers that matter most: feet that slide while they stand, joints beyond their limits

def slide(xyz, sk):
    """Metres that both feet slide on the ground while they stand, over the whole clip. A foot stands while its toe is below 4.5 cm and
    its ankle below 14 cm and the toe slower than 1 m/s."""
    names, way = sk.bone_order_names, 0.
    for side in ("Left", "Right"):
        toe, ankle = xyz[:, names.index(side+"ToeBase")], xyz[:, names.index(side+"Foot"), 1]
        step = np.linalg.norm(np.diff(toe[:, [0, 2]], axis=0), axis=1)
        way += step[(toe[1:, 1] < .045) & (toe[:-1, 1] < .045) & (ankle[1:] < .14) & (step*FPS < 1.)].sum()
    return float(way)


def beyond(r, world, sk):
    """Degrees beyond ordinary limits of an adult, frame by joint, and the names of the joints."""
    at, rows = sk.bone_order_names.index, {}

    def over(value, low, high):
        return np.maximum(np.maximum(low-value, value-high), 0.)

    def swing(joint, axis):
        return r[:, at(joint)] @ np.array(axis, float)

    def turn(parent, child):
        return Rotation.from_matrix(world[:, at(parent)].swapaxes(-1, -2) @ world[:, at(child)]).as_rotvec()*DEGREES
    for side, sign in (("left", 1.), ("right", -1.)):
        part = side.title()
        arm = swing(part+"ForeArm", [sign, 0, 0])
        rows[side+"-elbow"] = (over(np.arctan2(arm[:, 2], sign*arm[:, 0])*DEGREES, -8, 155)
                               + over(np.arcsin(np.clip(arm[:, 1], -1, 1))*DEGREES, -15, 15))
        shin = swing(part+"Shin", [0, -1, 0])
        rows[side+"-knee"] = (over(np.arctan2(-shin[:, 2], -shin[:, 1])*DEGREES, -8, 155)
                              + over(np.arcsin(np.clip(shin[:, 0], -1, 1))*DEGREES, -15, 15))
        leg = swing(part+"Leg", [0, -1, 0])
        rows[side+"-hip"] = (over(np.arctan2(leg[:, 2], -leg[:, 1])*DEGREES, -35, 130)*(np.abs(leg[:, 0]) < .8)
                             + over(np.arcsin(np.clip(sign*leg[:, 0], -1, 1))*DEGREES, -35, 55))
        rows[side+"-ankle"] = over(turn(part+"Shin", part+"Foot")[:, 0], -30, 60)
    trunk, neck = turn("Hips", "Chest"), turn("Chest", "Head")
    rows["back"] = over(trunk[:, 0], -35, 85)+over(trunk[:, 1], -50, 50)+over(trunk[:, 2], -40, 40)
    rows["neck"] = over(neck[:, 0], -70, 60)+over(neck[:, 1], -85, 85)+over(neck[:, 2], -50, 50)
    return np.stack(list(rows.values()), axis=1), list(rows)


class Clip:
    """One motion that somebody is changing. Every list of drags starts from the motion itself."""

    def __init__(self, name, sha256):
        raw = source(name, {".npz"}).read_bytes()
        if hashlib.sha256(raw).hexdigest() != sha256:
            raise Refused("changed")
        # The bytes that were checked are the ones that are read.
        compose.arrays = lambda _: arrays(raw)
        r, p, meta = compose.load_clip(dict(source=name))
        if r.shape[1] == 34:
            raise Refused("robot")
        self.name, self.r, self.p, self.n = name, compose.promote(r), p, len(p)
        self.sk = compose.skeleton(77)
        self.base = pose_tracks(self.r, self.p, self.sk, FPS, 0.)
        self.ends = {part: effector_index(self.sk, part) for part in LIMBS}
        self.lowered = None
        self.before = self.numbers(self.r, self.base)

    def asked(self, drags):
        """The list as the engine is asked: poses for the hips, targets for hands and feet. The later drag of a part in a frame counts."""
        if not isinstance(drags, list) or len(drags) > 24:
            raise Refused("list")
        last = {}
        for d in drags:
            place = d["position"]
            if (d["part"] not in (*LIMBS, "hips") or type(d["frame"]) is not int or not 0 <= d["frame"] < self.n or type(d["reach"]) is not int
                    or not 1 <= d["reach"] <= 120 or len(place) != 3 or not all(type(v) in (int, float) and abs(v) < 1000 for v in place)):
                raise Refused("list")
            last[d["part"], d["frame"]] = d
        rows = sorted(last.values(), key=lambda d: d["frame"])
        targets = [dict(joint=d["part"], frame=d["frame"], position=d["position"], falloffFrames=d["reach"]) for d in rows if d["part"] != "hips"]
        return self.poses([d for d in rows if d["part"] == "hips"]), targets

    def poses(self, hips):
        """A pelvis key for each drag, and one at each end of its reach that leaves the motion as it is."""
        if hips and self.n > POSED:
            raise Refused("long")
        keys, spans = {d["frame"]: d["position"] for d in hips}, [(d["frame"]-d["reach"], d["frame"]+d["reach"]) for d in hips]
        for d in hips:
            change = np.array(d["position"], float)-self.p[d["frame"]]
            for edge in (d["frame"]-d["reach"], d["frame"]+d["reach"]):
                at = min(self.n-1, max(0, edge))
                if at not in keys and not any(a < at < b for a, b in spans if (a, b) != (d["frame"]-d["reach"], d["frame"]+d["reach"])):
                    # Where the clip ends before the reach does, the drag has only partly faded there.
                    keys[at] = (self.p[at]+change*(0. if at == edge else fade((at-d["frame"])/d["reach"]))).tolist()
        return [dict(frame=frame, pelvis=dict(position=keys[frame])) for frame in sorted(keys)]

    def keyframe(self, poses):
        return dict(base=dict(source=self.name, blendFrames=1), poses=poses)

    def solve(self, drags):
        poses, targets = self.asked(drags)
        wish = json.dumps(poses)
        if self.lowered is None or self.lowered[0] != wish:
            r, p = self.r, self.p
            if poses:
                args = self.keyframe(poses)
                motion_keys.validate(args, self.n)
                args, _, sourced = motion_keys.walked(args, (r, p), self.n)
                r, p, *_ = keys_solver.solve(args, (r, p), self.n, sourced)
            self.lowered = [wish, r, p, None if poses else self.base]
        _, r, p, data = self.lowered
        if targets and data is None:
            data = self.lowered[3] = pose_tracks(r, p, self.sk, FPS, 0.)
        return (fit_targets(data, self.sk, targets)[0] if targets else r), p

    def window(self, drags):
        first = min((d["frame"]-d["reach"] for d in drags), default=0)
        end = max((d["frame"]+d["reach"]+1 for d in drags), default=1)
        return max(0, first), min(self.n, end)

    def picture(self, first, end, xyz):
        """These frames in the form of a viewer file: places in millimetres from the pelvis."""
        origin = xyz[:, 0]
        return dict(first=first, end=end, origins=packed(origin, "<f4"),
                    positions=packed(np.clip(np.rint((xyz-origin[:, None])*1000), -32768, 32767), "<i2"))

    def missed(self, drags, xyz, first):
        """What did not get where it was put, and feet that nobody dragged and that left their place. Metres."""
        short, moved, dragged = [], [], {d["part"] for d in drags}
        for i, d in enumerate(drags):
            if d["part"] != "hips" and not any(o["part"] == d["part"] and o["frame"] == d["frame"] for o in drags[i+1:]):
                gap = float(np.linalg.norm(xyz[d["frame"]-first, self.ends[d["part"]]]-np.array(d["position"], float)))
                if gap > .01:
                    short.append(dict(drag=i, part=d["part"], frame=d["frame"], metres=round(gap, 4)))
        for part in LIMBS[2:] if "hips" in dragged else ():
            if part not in dragged:
                joint = self.ends[part]
                away = np.linalg.norm(xyz[:, joint]-self.base["posed_joints"][first:first+len(xyz), joint], axis=1)
                if away.max() > .01:
                    moved.append(dict(part=part, frame=first+int(away.argmax()), metres=round(float(away.max()), 4)))
        return dict(short=short, moved=moved)

    def numbers(self, r, data):
        excess, names = beyond(r, data["global_rot_mats"], self.sk)
        frame, joint = np.unravel_index(excess.argmax(), excess.shape)
        soles = [self.sk.bone_order_names.index(side+name) for side in ("Left", "Right") for name in ("Foot", "ToeBase")]
        feet = data["posed_joints"][:, soles, 1].min(axis=1)
        return dict(slideMetres=round(slide(data["posed_joints"], self.sk), 4), beyondDegrees=round(float(excess.max()), 1),
                    beyondJoint=names[joint], beyondFrame=int(frame), lowestMetres=round(float(feet.min()), 4), lowestFrame=int(feet.argmin()))

    def opened(self):
        sk, whole = self.sk, self.picture(0, self.n, self.base["posed_joints"])
        return dict(frames=self.n, fps=FPS, longestHips=POSED, before=self.before, character=dict(
            name="", joints=list(sk.bone_order_names), parents=[int(v) for v in sk.joint_parents], rest=np.round(sk.neutral_joints.numpy().astype(float), 5).tolist(),
            origins=whole["origins"], positions=whole["positions"], contacts=self.contacts(self.base), chains=[], skeleton=sk.name))

    def contacts(self, data):
        return packed(data["foot_contacts"] @ np.array([1, 2, 4, 8]), "u1")

    def move(self, drags):
        r, p = self.solve(drags)
        first, end = self.window(drags)
        xyz = pose_tracks(r[first:end], p[first:end], self.sk, FPS, 0.)["posed_joints"]
        return dict(self.picture(first, end, xyz), **self.missed(drags, xyz, first))

    def check(self, drags):
        """The whole clip once more, from the motion itself, with everything a person has to know before it is kept."""
        self.lowered = None
        r, p = self.solve(drags)
        data = pose_tracks(r, p, self.sk, FPS, 0.)
        return dict(self.picture(0, self.n, data["posed_joints"]), **self.missed(drags, data["posed_joints"], 0),
                    contacts=self.contacts(data), before=self.before, after=self.numbers(r, data))

    def plan(self, drags):
        """The arguments of motion_keyframe and of motion_compose, in this order. The second one works on what the first one made."""
        poses, targets = self.asked(drags)
        return dict(keyframe=self.keyframe(poses) if poses else None, compose=dict(clips=[dict(source=self.name)], targets=targets) if targets else None)


def main():
    clip = None
    OUT.write(json.dumps(dict(id=0, ok=True, standin=True, engine=sys.modules["plugin"].VERSION))+"\n")
    OUT.flush()
    for line in sys.stdin:
        began, number = time.perf_counter(), None
        try:
            ask = json.loads(line)
            number, what = ask.get("id"), ask.get("do")
            if what == "open":
                clip = Clip(ask["source"], ask["sha256"])
                row = clip.opened()
            elif clip is None or what not in ("move", "check", "plan"):
                raise Refused("order")
            else:
                row = getattr(clip, what)(ask["drags"])
            row = dict(row, id=number, ok=True, ms=round((time.perf_counter()-began)*1000, 1))
        except Refused as error:
            row = dict(id=number, ok=False, code=str(error))
        except Exception as error:
            row = dict(id=number, ok=False, code="engine", error=str(error)[:300])
        OUT.write(json.dumps(row, separators=(",", ":"), allow_nan=False)+"\n")
        OUT.flush()


if __name__ == "__main__":
    main()
