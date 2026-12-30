"""STAND-IN for an entry point that the Ruyi Motion Engine does not have yet.

Preview and Keep share an ordered sequence of motion_keyframe and motion_compose requests.
python -I -B -X utf8 drag-standin.py <folder of the engine>
One JSON object per line on stdin and stdout: open {source, sha256}, move {drags}, check {drags}, plan {drags}.
Open describes the parts. Each drag names part, frame, reach, optional scope and either position (world metres)
or angles (degrees). Optional bezier.in and bezier.out describe the incoming and outgoing ramps
with two normalized time/weight pairs each. Without them the engine's own smooth fade is used.
"""
import base64
import hashlib
import io
import json
import os
import sys
import time
import zipfile
from contextlib import contextmanager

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
from plugin import source, VERSION

FPS, LONGEST, POSED = 30, 3600, motion_keys.MAX_FRAMES
# Two full swivels including all ten correction passes each on a 1,500-frame clip.
SWIVEL_FRAME_BUDGET = 33000
LIMBS = "left-hand", "right-hand", "left-foot", "right-foot"
DEGREES = 180./np.pi


SCOPES = ("local", "onward", "whole", "until")
SHOULDERS = ("left-shoulder", "right-shoulder")
SWIVELS = {"left-elbow": "left-hand", "right-elbow": "right-hand", "left-knee": "left-foot", "right-knee": "right-foot"}
ANGLES = {"head": {"yawDegrees": (-80, 80), "pitchDegrees": (-60, 60)},
          "chest": {"leanDegrees": (-40, 80), "sideDegrees": (-45, 45), "twistDegrees": (-60, 60)},
          **{k: {"raiseDegrees": (-15, 35), "forwardDegrees": (-25, 30)} for k in SHOULDERS},
          **{k: {"swivelDegrees": (-120, 120)} for k in SWIVELS}}
PARTS = (*LIMBS, "hips", "body", *ANGLES)


def span(d, n):
    f, reach, scope = d["frame"], d["reach"], d.get("scope", "local")
    a = 0 if scope in ("whole", "until") else f
    b = n-1 if scope in ("whole", "onward") else f
    return max(0, a-reach), a, b, min(n-1, b+reach)


def valid_curve(curve):
    return (isinstance(curve, dict) and set(curve) == {"in", "out"}
            and all(isinstance(pair, list) and len(pair) == 4
                    and all(type(v) in (int, float) and 0 <= v <= 1 for v in pair)
                    and pair[0] <= pair[2] for pair in curve.values()))


def influence(d, frames):
    """Evaluate time before weight. Clipping the take does not stretch the visible ramp."""
    u = (np.asarray(frames)-d["frame"])/d["reach"]
    scope = d.get("scope", "local")
    if scope in ("whole", "until"):
        u = np.maximum(0., u)
    if scope in ("whole", "onward"):
        u = np.minimum(0., u)
    if "bezier" not in d:
        return fade(u)
    result = np.asarray(u == 0, dtype=float)
    for side in ("in", "out"):
        incoming = side == "in"
        ramp = ((-1 < u) & (u < 0)) if incoming else ((0 < u) & (u < 1))
        if not ramp.any():
            continue
        x1, y1, x2, y2 = d["bezier"][side]
        x = u[ramp]+1 if incoming else u[ramp]
        lo, hi = np.zeros_like(x), np.ones_like(x)
        for _ in range(30):
            t = (lo+hi)*.5
            left = 3*t*(1-t)*((1-t)*x1+t*x2)+t**3 < x
            lo, hi = np.where(left, t, lo), np.where(left, hi, t)
        t = (lo+hi)*.5
        result[ramp] = 3*t*(1-t)*((1-t)*y1+t*y2)+(t**3 if incoming else (1-t)**3)
    return result


def weights(d, n):
    """Custom ramps become actual tool keys at each sampled frame, including a partial fade."""
    first, a, b, last = span(d, n)
    reach = d["reach"]
    frames = {first, a, b, last}
    for lo, hi in ((first, a), (b, last)):
        if "bezier" in d:
            frames.update(range(lo, hi))
        elif 0 < hi-lo < reach:
            frames.update(range(lo, hi, max(1, reach//16)))
    ordered = sorted(frames)
    return dict(zip(ordered, influence(d, ordered).tolist()))


def local_frames(rows, n):
    frames = set()
    for d in rows:
        first, _, _, last = span(d, n)
        frames.update(range(first, last+1))
    return sorted(frames)


def field(part):
    side, limb = part.split("-")
    return side+limb.title()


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


@contextmanager
def reading(module, values):
    """Supply the previous in-memory NPZ for this one engine call in the single-threaded helper."""
    original = module.arrays
    try:
        module.arrays = lambda _: values
        yield
    finally:
        module.arrays = original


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

def slide(xyz, sk, original=None):
    """Count travel on intervals planted in either take. A sudden jump cannot unplant the original."""
    names, ways = sk.bone_order_names, []

    def support(points, toe, ankle):
        tip = points[:, toe]
        distance = np.linalg.norm(np.diff(tip[:, [0, 2]], axis=0), axis=1)
        low = (tip[1:, 1] < .045) & (tip[:-1, 1] < .045) & (points[1:, ankle, 1] < .14)
        return distance, low & (distance*FPS < 1.)

    for side in ("Left", "Right"):
        toe, ankle = names.index(side+"ToeBase"), names.index(side+"Foot")
        step, stands = support(xyz, toe, ankle)
        if original is not None:
            stands |= support(original, toe, ankle)[1]
        ways.append(step*stands)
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
        collar = sign*turn("Chest", part+"Shoulder")
        rows[side+"-shoulder"] = over(collar[:, 2], -15, 35)+over(-collar[:, 1], -25, 30)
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


class Sequence:
    """Each next request reads the float32 channels the previous tool exports."""

    def __init__(self, clip, checking=False):
        self.clip, self.steps = clip, []
        self.r, self.p, self._data = clip.r, clip.p, clip.base
        self.feet = {part: self.track(part).copy() for part in LIMBS[2:]}
        self.goals = {}
        self.checking = checking
        if checking:
            self.values = clip.source_tracks

    @property
    def data(self):
        if self._data is None:
            self._data = pose_tracks(self.r, self.p, self.clip.sk, FPS, 0.)
        return self._data

    def exported(self, a, b):
        r, p = self.r[a:b], self.p[a:b]
        if not self.clip.modern:
            return pose_tracks(r, p, self.clip.sk, FPS, 0.)["posed_joints"]
        # Round as in the exported NPZ before quantizing to the viewer's millimetres.
        return compose.derive(r, p, self.clip.sk, 0., torch.float32)["posed_joints"].numpy()

    def track(self, part):
        return self.data["posed_joints"][:, self.clip.indices[part]]

    def save(self, r, p):
        self.r, self.p = (channel.astype(np.float32).astype(float) for channel in (r, p))
        self._data = None
        if self.checking:
            motion = compose.derive(r, p, self.clip.sk, 0., torch.float32)
            self.values = {k: v.numpy() for k, v in motion.items()}

    def key(self, poses, blend=1, added=False):
        # Dense ramps may exceed one tool request. Split between adjacent samples, never in a
        # sustained interval. A 1-frame blend keeps adjacent batches from changing each other.
        while len(poses) > motion_keys.MAX_POSES:
            cut = motion_keys.MAX_POSES
            while cut and poses[cut]["frame"] != poses[cut-1]["frame"]+1:
                cut -= 1
            if not cut:
                cut = motion_keys.MAX_POSES
            self.key(poses[:cut], 1, added)
            poses = poses[cut:]
            blend = 1
        c = self.clip
        spec = dict(source=c.name, blendFrames=blend)
        if added:
            spec["degrees"] = "added"
        request = dict(base=spec, poses=poses)
        self.steps.append(dict(keyframe=request))
        args = motion_keys.prepared(request) if c.modern else request
        motion_keys.validate(args, c.n)
        base = self.r, self.p
        walked, _, sourced = motion_keys.walked(args, base, c.n)
        if c.modern:
            args, walked, (r, p, contacts, *_) = motion_keys.solved(args, walked, base, c.n, sourced, c.sk, lambda *a: None)
        else:
            r, p, contacts, *_ = keys_solver.solve(walked, base, c.n, sourced)
        if self.checking:
            previous = self.values
        self.save(r, p)
        if self.checking:
            labels = keys_solver.contact_labels(walked, self.values, c.sk, contacts)
            options = {"feet": c.sk} if c.modern and motion_keys.relative(args) else {}
            with reading(keys_solver, previous):
                self.values["foot_contacts"] = keys_solver.kept_labels(labels, self.values["posed_joints"], c.meta, **options)

    def local(self, rows):
        c = self.clip
        targets = [dict(joint=d["part"], frame=d["frame"], position=d["position"], falloffFrames=d["reach"]) for d in rows]
        if not targets:
            return
        data, sk = self.data, c.sk
        if not self.steps and c.native.shape[1] != 77:
            sk = compose.skeleton(c.native.shape[1])
            data = pose_tracks(c.native, self.p, sk, FPS, 0.)
        c.adapt_targets(targets, data, sk)
        self.steps.append(dict(compose=dict(clips=[dict(source=c.name)], targets=targets)))
        r = fit_targets(data, sk, targets)[0]
        self.save(compose.promote(r) if r.shape[1] != 77 else r, self.p)

    def curved_local(self, rows):
        """Mix all overlapping edits for this part before asking for the per-frame offsets.
        Compose's falloffFrames by itself cannot express a custom ramp."""
        part = rows[0]["part"]
        before = self.track(part)
        by = self.clip.asked_of(part, rows, before)-before
        if np.max(np.abs(by)) > 1000:
            raise Refused("list")
        poses = []
        for t in local_frames(rows, self.clip.n):
            offset = dict(by=by[t].tolist())
            if part == "hips":
                poses.append(dict(frame=t, pelvis=offset, leftFoot=dict(by=[0, 0, 0]), rightFoot=dict(by=[0, 0, 0])))
            else:
                poses.append({"frame": t, field(part): offset})
        self.key(poses)

    def shift(self, d):
        part, f = d["part"], d["frame"]
        body = part in ("body", "hips")
        delta = np.asarray(d["position"])-self.track(part)[f]
        if part == "body":
            delta[1] = 0.
        if np.max(np.abs(delta)) > 1000:
            raise Refused("list")
        keys = weights(d, self.clip.n)
        poses = []
        for frame, weight in keys.items():
            pose = {"frame": frame, "pelvis" if body else field(part): dict(by=(delta*weight if weight else np.zeros(3)).tolist())}
            if part == "hips":
                pose.update(leftFoot=dict(by=[0, 0, 0]), rightFoot=dict(by=[0, 0, 0]))
            poses.append(pose)
        old, before = self.p, self.track(part)
        self.key(poses)
        if part == "body":
            for foot in self.feet.values():
                foot += self.p-old
        elif not body:
            offsets = np.array(list(keys.values()))[:, None]*delta
            i, change = keys_solver.follow(np.array(list(keys)), np.diff(offsets, axis=0), ["smooth"]*len(keys), np.arange(self.clip.n))
            by = offsets[i]+change
            # Reach follows the edited limb. Foot drift is judged against its independent track.
            self.goals[part] = self.goals.get(part, before)+by
            if part in self.feet:
                self.feet[part] += by

    def shoulder(self, d):
        part, f = d["part"], d["frame"]
        j = self.clip.indices[part]
        pivot = self.data["posed_joints"][f, int(self.clip.sk.joint_parents[j])]
        chest = self.data["global_rot_mats"][f, self.clip.indices["chest"]]
        old, new = (chest.T @ (point-pivot) for point in (self.track(part)[f], d["position"]))
        if np.linalg.norm(new) < 1e-7:
            raise Refused("list")
        sign = 1 if part.startswith("left") else -1
        turn = Rotation.align_vectors(new[None], old[None])[0].as_rotvec()*DEGREES*sign
        return dict(raiseDegrees=float(np.clip(turn[2], -15, 35)), forwardDegrees=float(np.clip(-turn[1], -25, 30)))

    def turn(self, d):
        part = d["part"]
        value = d.get("angles") or (dict(lookAt=d["position"]) if part == "head" else self.shoulder(d))
        poses = []
        for frame, weight in weights(d, self.clip.n).items():
            angles = value
            if weight < 1:
                degrees = self.gaze(frame, value["lookAt"]) if "lookAt" in value else value
                angles = {k: float(v*weight) if weight else 0 for k, v in degrees.items()}
            pose = dict(frame=frame)
            if part in SHOULDERS:
                pose["shoulders"] = {part.split("-")[0]: angles}
            else:
                pose["spine" if part == "chest" else "head"] = angles
            poses.append(pose)
        self.key(poses, added=True)

    def gaze(self, frame, point):
        """Convert a partially faded lookAt to added angles in the engine's chest space."""
        world = self.data["global_rot_mats"][frame]
        chest, head = (world[self.clip.indices[k]] for k in ("chest", "head"))
        ray = chest.T @ (point-self.track("head")[frame]-head @ keys_solver.EYES)
        ahead = chest.T @ head[:, 2]
        yaw = (np.arctan2(ray[0], ray[2])-np.arctan2(ahead[0], ahead[2]))*DEGREES
        pitch = (np.arcsin(np.clip(ahead[1], -1., 1.))-np.arctan2(ray[1], np.hypot(ray[0], ray[2])))*DEGREES
        return dict(yawDegrees=np.clip(yaw, -keys_solver.NECK_YAW, keys_solver.NECK_YAW),
                    pitchDegrees=np.clip(pitch, -keys_solver.NECK_PITCH, keys_solver.NECK_PITCH))

    def plane(self, part):
        """Limb.swivel in user degrees. The hinge contributes even at full extension."""
        end = SWIVELS[part]
        side, limb = end.split("-")
        joint = self.clip.indices[part]
        top = int(self.clip.sk.joint_parents[joint])
        origin = self.data["posed_joints"][:, top]
        goal = self.track(end)
        axis = goal-origin
        length = np.linalg.norm(axis, axis=1, keepdims=True)
        axis /= np.maximum(1e-9, length)
        sign = keys_solver.SIDES[side]["sign"]
        if limb == "hand":
            basis = self.data["global_rot_mats"][:, self.clip.indices["chest"]]
            vectors = [v*[sign, 1., 1.] for v in keys_solver.ARM_BEND]
        else:
            sign = -sign
            basis, vectors = self.data["global_rot_mats"][:, 0], keys_solver.LEG_BEND
        way, pole = (keys_solver.apply(basis, v) for v in vectors)
        natural = keys_solver.apply(keys_solver._swing(way, axis), pole)
        hinge = self.data["global_rot_mats"][:, top, :, 2] * (-1 if limb == "hand" else 1)
        bend = keys_solver.Limb.across(self.track(part)-origin+.02*hinge, axis)
        radius = np.linalg.norm(bend, axis=1)
        angle = sign*DEGREES*keys_solver.signed(axis, natural, bend)
        radius[length[:, 0] < 1e-7] = 0.
        return angle, radius, origin, axis, natural, sign

    def swivel(self, d):
        part, f, n = d["part"], d["frame"], self.clip.n
        end = SWIVELS[part]
        goal = self.track(end)
        own, _, origin, axis, natural, sign = self.plane(part)
        if "angles" in d:
            angle = d["angles"]["swivelDegrees"]
        else:
            bend = keys_solver.Limb.across(d["position"]-origin[f], axis[f])
            if np.linalg.norm(bend) < 1e-7:
                raise Refused("list")
            angle = float(np.clip(sign*DEGREES*keys_solver.signed(axis[f], natural[f], bend), -120, 120))
        first, a, b, last = span(d, n)
        points = keys_solver.points(self.data, self.clip.sk, end)
        # Keep sampling the moving palm or sole. The engine interpolates world positions between keys.
        frames = set(range(a, b+1, max(4, (b-a)//150+1))) | {a, f, b}
        margin = min(60, d["reach"])
        for edge, anchor in ((first, a), (last, b)):
            if 0 < abs(anchor-edge) < d["reach"]:
                frames.add(edge)
            elif abs(anchor-edge) > margin:
                frames.add(edge+margin*(1 if anchor > edge else -1))
        if "bezier" in d:
            frames.update(range(first, a))
            frames.update(range(b+1, last+1))
            margin = 1
        poses = []
        ordered = sorted(frames)
        for t, weight in zip(ordered, influence(d, ordered)):
            if not weight:
                continue
            value = float(np.clip(own[t]+weight*(angle-own[t]), -120, 120))
            poses.append({"frame": t, field(end): dict(position=points[t].tolist(), swivelDegrees=value)})
        self.key(poses, margin, added=True)
        # Swivel keys address palms and soles. Preserve the original wrist or ankle at every affected frame.
        correction = goal-self.track(end)
        active = np.flatnonzero(np.linalg.norm(correction, axis=1) > 1e-6)
        if len(active):
            for start in range(int(active[0]), int(active[-1])+1, motion_keys.MAX_POSES):
                stop = min(start+motion_keys.MAX_POSES, int(active[-1])+1)
                self.key([{"frame": t, field(end): dict(by=correction[t].tolist())} for t in range(start, stop)])
        self.goals.setdefault(end, goal)


class Clip:
    """One motion that somebody is changing. Every list of drags starts from the motion itself."""

    def __init__(self, name, sha256):
        file = source(name, {".npz"})
        raw = file.read_bytes()
        if hashlib.sha256(raw).hexdigest() != sha256:
            raise Refused("changed")
        # The bytes that were checked are the ones that are read.
        values = arrays(raw)
        roots = values.get("root_positions")
        if roots is not None and roots.ndim and len(roots) > LONGEST:
            raise Refused("long")
        with reading(compose, values):
            r, p, self.meta = compose.load_clip(dict(source=name))
        if r.shape[1] == 34:
            raise Refused("robot")
        self.source_tracks = {k: values[k] for k in ("posed_joints", "foot_contacts") if k in values}
        self.native = r
        self.name, self.r, self.p, self.n = name, compose.promote(r), p, len(p)
        self.sk = compose.skeleton(77)
        self.base = pose_tracks(self.r, self.p, self.sk, FPS, 0.)
        self.ends = {part: effector_index(self.sk, part) for part in LIMBS}
        self.root, self.things = root_of(file), things_of(file)
        self.modern = tuple(map(int, VERSION.split(".")[:2])) >= (2, 4)
        at = self.sk.bone_order_names.index
        self.indices = dict(self.ends, hips=0, body=0, head=at("Head"), chest=at("Chest"))
        for part in SHOULDERS:
            self.indices[part] = at(part.split("-")[0].title()+"Arm")
        for part, end in SWIVELS.items():
            self.indices[part] = int(self.sk.joint_parents[self.ends[end]])
        self.old = self.measure(self.r, self.base)
        self.before = self.numbers(self.old)

    def parts(self):
        rows = []
        keyed = self.modern and self.n <= POSED
        parts = LIMBS if self.n > POSED else PARTS if keyed else (*LIMBS, "hips")
        for part in parts:
            limits = dict(ANGLES.get(part, {}))
            if part != "chest":
                limits["position"] = [-1000, 1000]
            kind = "swivel" if part in SWIVELS else "aim" if part in ("head", "chest") else "move"
            rows.append(dict(part=part, joint=self.indices[part], kind=kind, limits=limits,
                             scopes=SCOPES if keyed else ["local"], bezier=keyed))
        return rows

    def asked(self, drags):
        if not isinstance(drags, list) or len(drags) > 24:
            raise Refused("list")
        last = {}
        for i, d in enumerate(drags):
            if not isinstance(d, dict):
                raise Refused("list")
            part, f, reach, scope = d.get("part"), d.get("frame"), d.get("reach"), d.get("scope", "local")
            if (part not in PARTS or scope not in SCOPES or type(f) is not int or not 0 <= f < self.n
                    or type(reach) is not int or not 1 <= reach <= 120):
                raise Refused("list")
            if "bezier" in d and not valid_curve(d["bezier"]):
                raise Refused("list")
            if not self.modern and (part not in (*LIMBS, "hips") or scope != "local" or "bezier" in d):
                raise Refused("unsupported")
            if self.n > POSED and (part not in LIMBS or scope != "local" or "bezier" in d):
                raise Refused("long")
            if "angles" in d:
                limits, values = ANGLES.get(part, {}), d["angles"]
                if ("position" in d or not isinstance(values, dict) or not values or any(
                        k not in limits or type(v) not in (int, float) or not limits[k][0] <= v <= limits[k][1] for k, v in values.items())):
                    raise Refused("list")
            else:
                place = d.get("position")
                if (part == "chest" or not isinstance(place, list) or len(place) != 3
                        or not all(type(v) in (int, float) and abs(v) < 1000 for v in place)):
                    raise Refused("list")
            last[part, f] = dict(d, index=i, scope=scope)
        rows = sorted(last.values(), key=lambda d: d["frame"])
        # Each correction batch solves the entire clip. Bound the work before even the first pose.
        if any(d["part"] in SWIVELS for d in rows):
            # Ordinary local offsets share one solve per group. Custom local ramps use dense
            # by keys for every overlapping edit to that part, even the smooth ones.
            local = [d for d in rows if d["scope"] == "local" and d["part"] in (*LIMBS, "hips")]
            curves = {d["part"] for d in local if "bezier" in d}
            together = {d["part"] in LIMBS for d in local if d["part"] not in curves}
            passes = len(together)+len(rows)-len(local)
            for part in curves:
                keys = local_frames([d for d in local if d["part"] == part], self.n)
                # A gap between two separate ramps can push a split back by one sample.
                passes += (len(keys)-1)//(motion_keys.MAX_POSES-1)+1
            for d in rows:
                first, a, b, end = span(d, self.n)
                swivel = d["part"] in SWIVELS
                if swivel:
                    passes += (end-first)//motion_keys.MAX_POSES+1
                if "bezier" in d and d not in local:
                    hold = 2+(b-a)//max(4, (b-a)//150+1) if swivel else 2
                    passes += (a-first+end-b+hold-1)//motion_keys.MAX_POSES
            if passes*self.n > SWIVEL_FRAME_BUDGET:
                raise Refused("swivel_budget")
        return rows

    def poses(self, hips, base):
        """A pelvis key for each drag, and one at each end of its reach that leaves the motion as it is."""
        keys, spans = {d["frame"]: d["position"] for d in hips}, [(d["frame"]-d["reach"], d["frame"]+d["reach"]) for d in hips]
        for d in hips:
            change = np.array(d["position"], float)-base[d["frame"]]
            for edge in (d["frame"]-d["reach"], d["frame"]+d["reach"]):
                at = min(self.n-1, max(0, edge))
                if at not in keys and not any(a < at < b for a, b in spans if (a, b) != (d["frame"]-d["reach"], d["frame"]+d["reach"])):
                    # Where the clip ends before the reach does, the drag has only partly faded there.
                    keys[at] = (base[at]+change*(0. if at == edge else fade((at-d["frame"])/d["reach"]))).tolist()
        return [dict(frame=frame, pelvis=dict(position=keys[frame])) for frame in sorted(keys)]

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

    def solve(self, drags, checking=False):
        rows = self.asked(drags)
        seq = Sequence(self, checking)
        for d in rows:
            if d["part"] == "body":
                seq.shift(d)
        hips = [d for d in rows if d["part"] == "hips" and d["scope"] == "local"]
        if any("bezier" in d for d in hips):
            seq.curved_local(hips)
        elif hips:
            seq.key(self.poses(hips, seq.p))
        for part in ("hips", "chest", *SHOULDERS, "head", *LIMBS):
            for d in rows:
                if d["part"] != part:
                    continue
                if part in ANGLES:
                    seq.turn(d)
                elif d["scope"] != "local":
                    seq.shift(d)
        local = [d for d in rows if d["part"] in LIMBS and d["scope"] == "local"]
        for foot in seq.feet:
            seq.feet[foot] = self.asked_of(foot, local, seq.feet[foot])
        for part in seq.goals:
            seq.goals[part] = self.asked_of(part, local, seq.goals[part])
        curves = {d["part"] for d in local if "bezier" in d}
        for part in LIMBS:
            if part in curves:
                seq.curved_local([d for d in local if d["part"] == part])
        seq.local([d for d in local if d["part"] not in curves])
        for d in rows:
            if d["part"] in SWIVELS:
                seq.swivel(d)
        return seq, rows

    def windows(self, drags):
        spans = []
        for first, end in sorted((a, b+1) for a, _, _, b in (span(d, self.n) for d in drags)):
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

    def asked_of(self, part, drags, track):
        """Blend the local corrections over the offsets already requested for this limb."""
        own = [d for d in drags if d["part"] == part]
        if not own:
            return track
        frames = np.arange(self.n)
        w = np.stack([influence(d, frames) for d in own], axis=1)
        odds = w/np.maximum(1e-10, 1.-w)
        by = odds @ np.stack([np.array(d["position"], float)-track[d["frame"]] for d in own])/np.maximum(1e-12, odds.sum(axis=1, keepdims=True))
        result = track+(1.-np.prod(1.-w, axis=1, keepdims=True))*by
        if any("bezier" in d for d in own):
            for d in own:
                result[d["frame"]] = d["position"]
        return result

    def missed(self, rows, seq, xyz):
        def track(part):
            return xyz[:, self.indices[part]]

        short, moved = [], []
        for d in rows:
            part, f, i = d["part"], d["frame"], d["index"]
            end = SWIVELS.get(part, part)
            if part in SWIVELS or part in LIMBS and d["scope"] != "local":
                error = np.linalg.norm(track(end)-seq.goals[end], axis=1)
                first, _, _, last = span(d, self.n)
                f = first+int(error[first:last+1].argmax())
                gap = error[f]
            elif part == "head" and "position" in d:
                _, a, b, _ = span(d, self.n)
                rotation = seq.data["global_rot_mats"][a:b+1, self.indices["head"]]
                ray = d["position"]-(track(part)[a:b+1]+rotation @ keys_solver.EYES)
                ahead = rotation[:, :, 2]
                along = np.maximum(0., np.sum(ray*ahead, axis=1))
                off = np.linalg.norm(ray-along[:, None]*ahead, axis=1)
                off[off <= .2*np.linalg.norm(ray, axis=1)] = 0.
                f, gap = a+int(off.argmax()), off.max()
            elif part in LIMBS or part == "hips" or part in SHOULDERS and "position" in d:
                gap = np.linalg.norm(track(part)[f]-d["position"])
            else:
                gap = 0.
            if part in SWIVELS and "position" in d:
                miss = np.linalg.norm(track(part)[d["frame"]]-d["position"])
                if miss > gap:
                    gap, f = miss, d["frame"]
            if part in SWIVELS and "angles" in d:
                _, a, b, _ = span(d, self.n)
                angles, radius, *_ = seq.plane(part)
                difference = np.abs((angles-d["angles"]["swivelDegrees"]+180.) % 360.-180.)
                difference[radius < 1e-7] = np.inf
                t = a+int(difference[a:b+1].argmax())
                if difference[t] > 2.:
                    known = np.isfinite(difference[t])
                    # Keep a metric distance for the existing viewer, the chord of the bend vector.
                    chord = 2*radius[t]*np.sin(difference[t]/DEGREES/2) if known else 0.
                    short.append(dict(drag=i, part=part, frame=t, degrees=round(float(difference[t]), 2) if known else None,
                                      metres=round(float(max(error[t], chord)), 4)))
                    if gap <= .01 or f == t:
                        continue
            if gap > .01:
                short.append(dict(drag=i, part=part, frame=f, metres=round(float(gap), 4)))
        for foot in LIMBS[2:] if any(d["part"] in ("hips", "body") for d in rows) else ():
            away = np.linalg.norm(track(foot)-seq.feet[foot], axis=1)
            for d in rows:
                if d["part"] == foot and any(m["drag"] == d["index"] for m in short):
                    _, a, b, _ = span(d, self.n)
                    away[max(0, a-d["reach"]+1):b+d["reach"]] = 0.
            if away.max() > .01:
                moved.append(dict(part=foot, frame=int(away.argmax()), metres=round(float(away.max()), 4)))
        return dict(short=short, moved=moved)

    def measure(self, r, data, original=None):
        """Frame by frame: metres each foot slides, degrees each joint is beyond its limit, and the height of each sole joint."""
        excess, self.joints = beyond(r, data["global_rot_mats"], self.sk)
        soles = [self.sk.bone_order_names.index(side+name) for side in ("Left", "Right") for name in ("Foot", "ToeBase")]
        return slide(data["posed_joints"], self.sk, original), excess, data["posed_joints"][:, soles, 1]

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
        return dict(frames=self.n, fps=FPS, parts=self.parts(), longestHips=POSED, before=self.before, things=self.things, character=dict(
            name="", joints=list(sk.bone_order_names), parents=[int(v) for v in sk.joint_parents], rest=np.round(sk.neutral_joints.numpy().astype(float), 5).tolist(),
            origins=whole["origins"], positions=whole["positions"], contacts=self.contacts(self.base), chains=[], skeleton=sk.name))

    def contacts(self, data):
        return packed(data["foot_contacts"] @ np.array([1, 2, 4, 8]), "u1")

    def move(self, drags):
        seq, rows = self.solve(drags)
        xyz, intervals = self.base["posed_joints"].copy(), []
        for a, b in self.windows(rows):
            result = seq.exported(a, b)
            xyz[a:b] = result
            intervals.append(self.picture(a, b, result))
        return dict(intervals[0] if len(intervals) == 1 else dict(intervals=intervals), **self.missed(rows, seq, xyz))

    def check(self, drags):
        seq, rows = self.solve(drags, checking=True)
        xyz = seq.values["posed_joints"] if rows and self.modern else seq.exported(0, self.n)
        data = dict(seq.data, posed_joints=xyz)
        if rows:
            data["foot_contacts"] = seq.values["foot_contacts"]
        now = self.measure(seq.r, data, self.base["posed_joints"])
        return dict(self.picture(0, self.n, xyz), **self.missed(rows, seq, xyz),
                    contacts=self.contacts(data), before=self.before, after=self.numbers(now), **self.worse(now))

    def plan(self, drags):
        seq, rows = self.solve(drags)
        answer = dict(steps=seq.steps, rootMotion=self.root)
        if all(d["scope"] == "local" and d["part"] in (*LIMBS, "hips") and "bezier" not in d for d in rows):
            answer.update(keyframe=None, compose=None)
            for step in seq.steps:
                answer.update(step)
        return answer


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
