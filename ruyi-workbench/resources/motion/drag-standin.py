"""STAND-IN for an entry point that the Ruyi Motion Engine does not have yet.

Somebody drags a hand, a foot or the hips of a motion on its page. This small process stays while that goes on and answers in
milliseconds, with the engine's own solvers: motion_edit.fit_targets (what `targets` of motion_compose uses) for hands and feet,
motion_keys_solve.solve (what motion_keyframe uses on a base clip) for the hips. It writes nothing. `plan` says how the two tools
of the engine are asked for the same list, so what is kept is what was seen. Which things are held, and what Unreal was told, it reads
in the small files that the engine keeps beside a motion. It goes away when the engine offers this itself.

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
import motion_quality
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


def beside(file):
    """A small file of the engine next to the motion, or nothing."""
    try:
        said = json.loads(file.read_text(encoding="utf-8"))
        return said if isinstance(said, dict) else {}
    except (OSError, ValueError):
        return {}


def root_of(file):
    """What Unreal was told about the way of the hips. The new version is asked for with the same."""
    said = [beside(file.with_name(name)).get("rootMotion") for name in ("edit.json", "motion.ue.json")]
    return next((v for v in said if v in ("travel", "inPlace", "pelvis")), None)


def things_of(file):
    """The things that a hand or the body holds, and when. They go with their holder in the new version (compose_objects)."""
    saved = beside(file.with_name("objects.json")).get("objects") or []
    asked, known = (beside(file.with_name("request.json")).get("args") or {}).get("objects"), {row["name"] for row in saved}
    return [dict(name=row["name"], held=[[hold["joint"], hold["startFrame"], hold["endFrame"]] for hold in row["held"]])
            for row in asked or saved if row.get("held") and row["name"] in known]


def fade(u):
    """The weight that fit_targets gives a frame, u reaches away from the drag."""
    u = np.minimum(1., np.abs(u))
    return 1.-u*u*(3.-2.*u)


# ---- the two numbers that matter most: feet that slide while they stand, joints beyond their limits

def slide(xyz, sk):
    """Metres that each foot slides on the ground while it stands, step by step. A foot stands while its toe is below 4.5 cm and
    its ankle below 14 cm and the toe slower than 1 m/s."""
    names, ways = sk.bone_order_names, []
    for side in ("Left", "Right"):
        toe, ankle = xyz[:, names.index(side+"ToeBase")], xyz[:, names.index(side+"Foot"), 1]
        step = np.linalg.norm(np.diff(toe[:, [0, 2]], axis=0), axis=1)
        ways.append(step*((toe[1:, 1] < .045) & (toe[:-1, 1] < .045) & (ankle[1:] < .14) & (step*FPS < 1.)))
    return np.stack(ways, axis=1)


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
        file = source(name, {".npz"})
        raw = file.read_bytes()
        if hashlib.sha256(raw).hexdigest() != sha256:
            raise Refused("changed")
        # The bytes that were checked are the ones that are read.
        compose.arrays = lambda _: arrays(raw)
        r, p, meta = compose.load_clip(dict(source=name))
        if r.shape[1] == 34:
            raise Refused("robot")
        # Unlike the ordinary viewer, dragging needs every frame (motion-stage-data.js).
        if len(p) > 9600:
            raise Refused("long")
        self.native = r
        self.name, self.r, self.p, self.n = name, compose.promote(r), p, len(p)
        self.sk = compose.skeleton(77)
        self.base = pose_tracks(self.r, self.p, self.sk, FPS, 0.)
        self.ends = {part: effector_index(self.sk, part) for part in LIMBS}
        self.root, self.things = root_of(file), things_of(file)
        self.lowered = None
        self.old = self.measure(self.r, self.base)
        self.before = self.numbers(self.old)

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

    def after_hips(self, poses, targets):
        """The pose that limb IK receives, including any edits made by motion_keyframe."""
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
        return r, p, data

    def adapt_targets(self, targets, data, sk):
        """Drags always name wrists. IK keeps hand orientation, so move its target by the same displacement as the wrist.
        New compose requests cannot select old rules. target_points applies the engine's rules (palm from rule 6)."""
        point = getattr(motion_quality, "target_points", None)
        if point is None:  # 2.3.2 takes wrist positions directly
            return
        for target in targets:
            joint, frame = target["joint"], target["frame"]
            if joint.endswith("-hand"):
                wrist = data["posed_joints"][frame, effector_index(sk, joint)]
                offset = point(data, sk, joint, frame)-wrist
                target["position"] = (np.asarray(target["position"])+offset).tolist()

    def solve(self, drags):
        poses, targets = self.asked(drags)
        r, p, data = self.after_hips(poses, targets)
        if targets:
            self.adapt_targets(targets, data, self.sk)
            r = fit_targets(data, self.sk, targets)[0]
        return r, p

    def windows(self, drags):
        spans = []
        for first, end in sorted((max(0, d["frame"]-d["reach"]), min(self.n, d["frame"]+d["reach"]+1)) for d in drags):
            if spans and first <= spans[-1][1]:
                spans[-1][1] = max(end, spans[-1][1])
            else:
                spans.append([first, end])
        return spans or [[0, 1]]

    def picture(self, first, end, xyz):
        """These frames in the form of a viewer file: places in millimetres from the pelvis."""
        origin = xyz[:, 0]
        return dict(first=first, end=end, origins=packed(origin, "<f4"),
                    positions=packed(np.clip(np.rint((xyz-origin[:, None])*1000), -32768, 32767), "<i2"))

    def asked_of(self, foot, drags, frames):
        """Where a foot belongs in these frames: where it was, moved by its own drags alone, blended as fit_targets does it."""
        track, own = self.base["posed_joints"][:, self.ends[foot]], list({d["frame"]: d for d in drags if d["part"] == foot}.values())
        if not own:
            return track[frames]
        w = np.stack([fade((frames-d["frame"])/d["reach"]) for d in own], axis=1)
        odds = w/np.maximum(1e-10, 1.-w)
        by = odds @ np.stack([np.array(d["position"], float)-track[d["frame"]] for d in own])/np.maximum(1e-12, odds.sum(axis=1, keepdims=True))
        return track[frames]+(1.-np.prod(1.-w, axis=1, keepdims=True))*by

    def missed(self, drags, xyz, first):
        """What did not get where it was put, and feet that the hips pull off their place. Metres."""
        short, moved, frames = [], [], np.arange(first, first+len(xyz))
        for i, d in enumerate(drags):
            if d["part"] != "hips" and not any(o["part"] == d["part"] and o["frame"] == d["frame"] for o in drags[i+1:]):
                gap = float(np.linalg.norm(xyz[d["frame"]-first, self.ends[d["part"]]]-np.array(d["position"], float)))
                if gap > .01:
                    short.append(dict(drag=i, part=d["part"], frame=d["frame"], metres=round(gap, 4)))
        for foot in LIMBS[2:] if any(d["part"] == "hips" for d in drags) else ():
            away = np.linalg.norm(xyz[:, self.ends[foot]]-self.asked_of(foot, drags, frames), axis=1)
            for d in (drags[row["drag"]] for row in short if row["part"] == foot):
                away[np.abs(frames-d["frame"]) < d["reach"]] = 0.          # said already: it cannot get there
            if away.max() > .01:
                moved.append(dict(part=foot, frame=first+int(away.argmax()), metres=round(float(away.max()), 4)))
        return dict(short=short, moved=moved)

    def measure(self, r, data):
        """Frame by frame: metres each foot slides, degrees each joint is beyond its limit, and the height of each sole joint."""
        excess, self.joints = beyond(r, data["global_rot_mats"], self.sk)
        soles = [self.sk.bone_order_names.index(side+name) for side in ("Left", "Right") for name in ("Foot", "ToeBase")]
        return slide(data["posed_joints"], self.sk), excess, data["posed_joints"][:, soles, 1]

    def numbers(self, measured):
        """The two numbers of a whole motion."""
        slid, excess, _ = measured
        frame, joint = np.unravel_index(excess.argmax(), excess.shape)
        return dict(slideMetres=round(float(slid.sum()), 4), beyondDegrees=round(float(excess.max()), 1), beyondJoint=self.joints[joint], beyondFrame=int(frame))

    def worse(self, now):
        """What a fault that the motion had before would hide in the two numbers: a joint that is now turned further beyond its limit,
        a foot that slides more, a foot deeper in the ground. Each against the motion before, frame by frame."""
        slid, excess, low = now
        more, turned, slipped = excess-self.old[1], [], []
        for j, name in enumerate(self.joints):
            f = int(more[:, j].argmax())
            if more[f, j] > 2.:
                turned.append(dict(joint=name, frame=f, before=round(float(self.old[1][f, j]), 1), after=round(float(excess[f, j]), 1)))
        for k, foot in enumerate(LIMBS[2:]):
            by = np.maximum(0., slid[:, k]-self.old[0][:, k])       # sliding less somewhere else makes up for nothing
            if by.sum() > .01:
                slipped.append(dict(part=foot, frame=int(by.argmax())+1, metres=round(float(by.sum()), 4)))
        sunk = np.where((low < -.01) & (low < self.old[2]-.01), low, 0.)
        frame, sole = np.unravel_index(sunk.argmin(), sunk.shape)
        return dict(turned=sorted(turned, key=lambda row: row["before"]-row["after"]), slipped=slipped,
                    sunk=dict(frame=int(frame), part=LIMBS[2+sole//2], metres=round(float(-sunk.min()), 4)) if sunk.any() else None)

    def opened(self):
        sk, whole = self.sk, self.picture(0, self.n, self.base["posed_joints"])
        return dict(frames=self.n, fps=FPS, longestHips=POSED, before=self.before, things=self.things, character=dict(
            name="", joints=list(sk.bone_order_names), parents=[int(v) for v in sk.joint_parents], rest=np.round(sk.neutral_joints.numpy().astype(float), 5).tolist(),
            origins=whole["origins"], positions=whole["positions"], contacts=self.contacts(self.base), chains=[], skeleton=sk.name))

    def contacts(self, data):
        return packed(data["foot_contacts"] @ np.array([1, 2, 4, 8]), "u1")

    def move(self, drags):
        r, p = self.solve(drags)
        intervals = []
        for first, end in self.windows(drags):
            xyz = pose_tracks(r[first:end], p[first:end], self.sk, FPS, 0.)["posed_joints"]
            intervals.append(self.picture(first, end, xyz))
        if len(intervals) == 1:
            return dict(intervals[0], **self.missed(drags, xyz, first))
        return dict(intervals=intervals)

    def check(self, drags):
        """The whole clip once more, from the motion itself, with everything a person has to know before it is kept."""
        self.lowered = None
        r, p = self.solve(drags)
        data = pose_tracks(r, p, self.sk, FPS, 0.)
        now = self.measure(r, data)
        return dict(self.picture(0, self.n, data["posed_joints"]), **self.missed(drags, data["posed_joints"], 0),
                    contacts=self.contacts(data), before=self.before, after=self.numbers(now), **self.worse(now))

    def plan(self, drags):
        """The arguments of motion_keyframe and of motion_compose, in this order. The second one works on what the first one made."""
        poses, targets = self.asked(drags)
        if any(t["joint"].endswith("-hand") for t in targets):
            # Keyframe outputs 77 joints. Without it compose works on the original skeleton, before promotion for display.
            if not poses and self.native.shape[1] != 77:
                sk = compose.skeleton(self.native.shape[1])
                data = pose_tracks(self.native, self.p, sk, FPS, 0.)
            else:
                sk = self.sk
                _, _, data = self.after_hips(poses, targets)
            self.adapt_targets(targets, data, sk)
        return dict(keyframe=self.keyframe(poses) if poses else None, compose=dict(clips=[dict(source=self.name)], targets=targets) if targets else None,
                    rootMotion=self.root)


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
