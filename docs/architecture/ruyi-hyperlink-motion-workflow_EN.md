# Ruyi Motion Production Handbook

[中文](ruyi-hyperlink-motion-workflow.md) · **English**

Applies to HyperLink 2.0.0 and Motion Engine 2.0.0. First open the workbench in a fixed project directory, enable Toolbox, and allow the current session to use `toolbox-kimodo`. Open the motion library in the session's HyperLink project panel. Start a pre-check from an existing motion, or describe the task directly. For the usage plan, choose "Existing clips only" or "At most one new take", or define your own.

## A message to the Ruyi Agent

> First check HyperLink's motion capabilities and the local Kimodo model. Create a two-second walk motion for this character, two meters in the character's forward direction. The horizontal error at the start and end must not exceed 10 cm each. Select from verified motions on the same skeleton. If none is suitable, generate one more round, at most two takes. Preview only the first choice and tell me why it was selected and which items it failed. Do not write to the game project before I confirm.

If the coordinate system, character facing direction, or spatial dimensions are not provided, first confirm these requirements or list the missing items. Do not proceed with the motion using guessed values. For performance motions, also state the intent, such as "tired, dragging feet but accurate hand raise", and clearly mark intentional sliding, exaggeration, and asymmetric motion.

## What one pre-check can determine

1. Call `hyperlink` first, passing `{"action":"capabilities","query":"motion"}`. Check the local `kimodo_info` and the tools allowed to be called. Models, skeletons, available editors, and target characters may differ.
2. Specify the task, dimensions, time, and budget in `action=brief`. `prompt` is an optional top-level English motion description. The pre-check is read-only and returns `briefId`, missing items, matching motions, estimated effort, and the single-step operation that can currently be proposed.
3. Only after receiving authorization for the corresponding operation, execute `next.tool` with the same component, preserving `next.arguments` and the `rlinkBrief` in it verbatim. Passing `brief.returnNext=true` returns the next-step proposal directly in this step's receipt. It does not execute the next step for you.
4. When `pending` is returned, query the status with the given task ID. After an interruption, resume in the same project, session, and component with `{"action":"brief","brief":{"id":"the full briefId previously returned","returnNext":true}}`. The read-only draft before the first submission is valid for 15 minutes. After the first-step submission, continue querying by the registered slot without charging the count again. For an uncertain submission, an invalid file, or a corrupted budget record, query the original task first.
5. `ready` means a preview matching the selected master is available. Continue to verify `preview.full`, the clip range, actual contacts, and the target character read-back. Playing the preview does not automatically select it into a track or import it into the project. When it exceeds eight seconds, continue checking the later segments.

| Returned state | Action to take |
|---|---|
| `blocked` | Complete the scene or resolve the conflict; do not generate yet |
| `audition` | Check the real master on CPU, with at most 12 candidates and 1 separate reference |
| `generate` | Verify the device, candidate count, step count, and budget, then submit this round |
| `repair` | Check the failure reason, target joints, and original frame window. Repair only the repairable range, then re-evaluate the full clip after repair |
| `review` | Preview only the first choice that passes the checks |
| `compare` | When requested with `showAll`, output a preview for each version; mark those that do not meet the standard as drafts, without affecting the acceptance conclusion |
| `resume` | Resume with a status query and avoid duplicate submission |
| `stop` | If the budget is exhausted, evidence is insufficient, intent conflicts, or there is no further improvement, explain the situation and preserve the evidence |
| `ready` | Watch the final result. The target character and project still require separate authorization, read-back, and confirmation |

## Plan key poses first for complex motions

For motions involving props, furniture, vehicles, or an opponent, motions that require a change of support, or motions with strong accents, list all key poses before generation. With only the first and last poses, you cannot produce usable animation. Ordinary motions that can be described in one sentence do not need this step; go directly to the pre-check.

1. First use `motion_guide {"actions":["brief motion description"]}` to get a recipe. It returns editable recipes and an index of all recipes; choose a suitable one and modify it for the scene. When a recipe has `example`, use `motion_guide {"example":"that name"}` to get the full `motion_keyframe` request and modify it. If none fits, write it yourself: for each pose, the frame number, name, what bears the weight, and what the hands are contacting; include intermediate poses too.
2. Call `motion_plan`. It is read-only, returns immediately, does not create a task, and does not count against the budget. Add poses according to `gaps` until `ready` is `true`.
3. Use `motion_guide` to read the topics named in `read`, up to three.
4. Show the user the poses in a short table: frame, pose, support, hands.
5. Continue according to `method.use`:

| `method.use` | What to do |
|---|---|
| `text` | Follow `action=brief` in this manual |
| `keys` | `motion_keyframe` sets the poses; check each one with `kimodo_review`. When a more natural blend is needed, pass them to `kimodo_generate` |
| `hybrid` | Same as above; after checking, pass the returned `result.keys.fewerPins` (`result.keys.pins` if an older engine has none) and `result.keys.segments` to `kimodo_generate`, adding one English sentence for each segment |

The output of `motion_keyframe` is a complete 30 fps master that can be pre-checked, joined, previewed, selected into a track, and imported like a join result. When `effector_targets` fails, the panel shows the message “Some effector targets are unmet”; the motion can still be viewed. By default it does not generate Blender and UE files; on the run when you are ready to import, set `blender:true` or `unreal:true`. When an older engine lacks these three tools, this step does not appear in instructions or prompts.

The receipt has two additional checks: `limb_reach` means a hand or foot is out of reach by 0.02 meters or more; `body_clearance` appears only when the request includes `obstacles` and means the body passed through the given boxes. When either fails, delivery proceeds as usual, as with `effector_targets`; the version line, reason, and panel separately mark `reach_unmet` (“A limb is out of reach”) and `clearance_unmet` (“The body passes through an obstacle”). The same applies when a join or loop misses multiple requirements: the reason, explanation, and panel list all of them, and `delivery` on the version line takes the first item. Motions with missed items, and motions with settings unknown to the current version, are not automatically selected or used for rebuilding; when the user names them with `refs`, they remain available as usual, and the explanation states clearly what was missed. This is also written when a motion set stops because a task failed (`retry_blocked`). An entire modified motion (fix, time mapping, partial redo) continues to carry the source's missed items until a modification is rechecked against the same requirement and passes; a cut segment or a join is a new motion and does not inherit them.

When the preview is not visible, compare `result.keys.body` line by line with the intended motion. Use one line per key pose and state the positions of the body, hands, feet, and center of gravity. After `obstacles` is given, `result.keys.clearance` lists the parts that pass through, the depth, and the frame ranges. When a pose sets `move` to `walk` or `turn`, the engine schedules footfalls automatically, and `result.keys.steps` lists the frame number of each step.

When `warnings` indicates that the body walks sideways or that the rhythm may be too even (see `result.keys.rhythm` for values), modify the motion even if `passed` is `true`.

`motion_plan` and `motion_guide` can be used directly in read-only and plan modes. This allowance applies only to registered motion components; if another server provides a tool with the same name, it is still treated under execution permission. `motion_keyframe` submits a task and always requires execution permission.

### Several performers, several cars, performance and sound

When the engine has these four tools, the workbench waits for them, records them and resumes them like any other job:

| Tool | What you get | In the workbench |
|---|---|---|
| `motion_scene` | A scene of people who touch each other, one master per person with a common start | One row per person in the library, with the name of the performer. The viewer file, the GLB and the films of the whole scene stand on every row |
| `motion_fit` | One performance carried to other cars, doors or chairs, up to 12 at once | One row per car, with its name and whether this take fits. If one take does not fit, the workbench picks none of them by itself |
| `motion_perform` | Another style, life in the holds, face, hair or beat on a finished take | A new master, the source stays. If a contact of a hand or foot moved, it is marked as not passed |
| `motion_listen` | Beats, accents and pauses of a sound | A report without a master. Give the beats to `tempo` of `motion_keyframe` |

To put a scene on a timeline, give all performers the same `atMs` and a track each. Film the whole scene with `kimodo_review` and the `scene.json` of the job. To look at one person, use their own `motion.npz`.

When the scene has objects, check `placement` in the `motion_editor_import` result (`xMetres`, `zMetres`, Y axis up, same origin as the object) and place the character at that position. The panel displays “Character position”. When `yawDegrees` is present, also rotate the character around the Y axis by that angle. If there is no `placement`, the character stays at the origin.

The import result and `motion_editor_inspect` may include `characterScale`, which indicates the character's scale as a multiple of the standard skeleton. The panel displays “Character scale”. When the motion must touch an object of fixed size, pass it to `motion_keyframe` to re-create the motion; still write coordinates as real meters in the scene.

Remember five points during acceptance: a numeric pass does not equal approval; good-looking performance must not hide functional errors; do not smooth away genuine exertion and sudden stops; fix one place without damaging the good parts; do not replace an approved version just because a new version is released.

## Write constraints into the request

The following are pre-check inputs that can be passed directly to `hyperlink`. World coordinates use Y up; positions and sizes are in meters. Frames start at 0; a time window includes the start frame and excludes the end frame. There are 30 frames per second; the last frame of two seconds is 59. The example sizes are only for the demonstration scene.

### Walk to position

```json
{
  "action":"brief",
  "prompt":"A person walks straight ahead with relaxed arm swing.",
  "brief":{
    "activity":"walk","seconds":2,"style":"neutral","samples":2,"steps":24,
    "rootPath":[{"frame":0,"x":0,"z":0},{"frame":59,"x":0,"z":2}],
    "pathMode":"keys","pathToleranceMetres":0.10,
    "budget":{"generations":1,"candidates":2,"repairs":1,"reviews":1,"auditions":3,"frameSteps":2880},
    "returnNext":true
  }
}
```

`rootPath` gives the model a route hint. Only after a tolerance is set does the audition validate against the actual exported root coordinates. `keys` checks only the specified times and allows natural sway in between. `linear` linearly interpolates every frame between key points over time, which suits moving platforms or paths with strict requirements. You can provide `points`, `mode`, and `toleranceMetres` in `criteria.trajectoryXZ` separately. It checks only the horizontal root position at each source frame. Passing through a doorway requires adding body and prop checks.

### Box Through Doorway

```json
{
  "action":"brief",
  "brief":{
    "activity":"walk","purpose":"carry","seconds":2,"constrained":true,
    "space":[
      {"joint":"body","mode":"avoid","radiusMetres":0.05,"boxMin":[-0.95,0,1.75],"boxMax":[-0.23,2.1,1.95]},
      {"joint":"body","mode":"avoid","radiusMetres":0.05,"boxMin":[0.73,0,1.75],"boxMax":[1.45,2.1,1.95]}
    ],
    "criteria":{
      "grip":{"distanceMetres":0.62,"toleranceMetres":0.09,"startFrame":2,"endFrame":58},
      "carriedBox":{
        "anchor":"both-hands","sizeMetres":[0.60,0.28,0.36],"offsetMetres":[0,0,0.30],
        "startFrame":2,"endFrame":58,
        "obstacles":[
          {"boxMin":[-0.95,0,1.75],"boxMax":[-0.23,2.1,1.95]},
          {"boxMin":[0.73,0,1.75],"boxMax":[1.45,2.1,1.95]}
        ]
      }
    },
    "budget":{"generations":0,"candidates":0,"repairs":0,"reviews":1,"auditions":1}
  }
}
```

The body uses a skeleton volume proxy. The carried object uses a world-axis-aligned box that translates with the wrist or the midpoint of both wrists. `sizeMetres` is the full size. `offsetMetres` is specified along the world axes. Checks include linear motion between keyframes. When you need to rotate the box, grip a handle with fingers, or account for hair or clothing, confirm again on the real character, equipment, and colliders.

### Contact at the Target Point

```json
{
  "action":"brief",
  "brief":{
    "activity":"interaction","purpose":"reach","seconds":2,
    "scene":[{"mode":"contact","joint":"right-hand","position":[-0.21,0.87,0.01],"startFrame":23,"endFrame":28,"toleranceMetres":0.003}],
    "biomechanics":{"limits":[{"kind":"soft","metric":"upperSpineTwist","minDegrees":-12,"maxDegrees":12}]},
    "budget":{"generations":0,"candidates":0,"repairs":1,"reviews":1,"auditions":2}
  }
}
```

Position must be in the same coordinate system as the reference skeleton. When a fixed-anchor reachability check is needed, provide `fixedReach` separately. Use it only for anchors that truly do not move. If the target is out of reach, change the stance first. Soft joint preferences cannot offset contact failure. The 12° in the example is a creative preference, not an anatomical limit.

### Hard Stops, Jumps, and Slides

```json
{
  "action":"brief",
  "brief":{
    "activity":"stop","seconds":2.5,
    "criteria":{"startSpeedMin":1.0,"endSpeedMax":0.5,"brakingMinFraction":0.75},
    "budget":{"generations":0,"candidates":0,"repairs":0,"reviews":1,"auditions":1}
  }
}
```

The speeds here are the horizontal average speeds over the first fifth and the last fifth of the clip. The braking ratio is the speed drop divided by the initial speed, clamped between 0 and 1. When the initial speed is near zero, there is insufficient evidence. A hard stop requires checking the braking process and final stability. A jump can provide `apexMinMetres` and check the landing. A slide can provide `sidewaysMinFraction`. A turn can provide `absTurnMinDegrees` or a signed angle range. Do not force-lock the sliding foot during a slide. For stairs, specify foot contact per tread. A single ground height cannot cover all steps.

### Forward Walking, Backward Walking, and Walking in Place

When constraining direction, first confirm `directionalTravel` in `kimodo_info`. For example, backward walking can use `activity:walk`, `criteria.forwardMaxFraction:-0.7`. Ruyi uses a backward-walking prompt and checks actual displacement during re-evaluation. Forward walking can provide `forwardMinFraction:0.7`. These values are project tolerance examples, not gait standards. Custom prompts must match the direction.

`forwardFraction` takes forward from the hip orientation at each sampled frame, accumulates the projection of horizontal displacement onto forward, and divides by the horizontal path length. +1 is forward, −1 is backward, and 0 may be sideways motion or forward and backward motion canceling out. When the horizontal path is less than 10% of leg length, the maximum horizontal distance from the start is less than 5% of leg length, the orientation is unreliable, or the pose is inferred, direction is unknown. A loop in place does not set a hard gate for directed travel. Clips that need looking back or turning while stepping backward are checked separately by phase.

When a path acceptance tolerance and per-frame maximum displacement `limits.maxRootStepMetres` are given, Ruyi checks before submission the minimum distance that must be traveled between any two checkpoints. If two points are 2 frames apart and 30 cm apart, with 10 cm of error allowed at each, at least 10 cm must still be traveled. A maximum of 4 cm per frame is necessarily insufficient. When only a guide path is given and acceptance is not required, do not block based on this.

### Also Check Between Sampled Frames

Check the `sceneSweep`, `reachSweep`, and `gripSweep` capabilities on the component. If both endpoints pass, the two wrists intersecting in between, the body passing through a thin wall, or the target briefly falling within the arm's minimum reach distance will still cause failure. Check `peakFrame + peakFraction` or `gripPeakFrame + gripPeakFraction`. Reachability of arms and legs is checked using fixed bone lengths and linear interpolation from the shoulder and hip. Do not conclude pass when there is insufficient evidence. Actual game interpolation and meshes still need to be confirmed on the target character.

### Check the Toe Tips First, Then the Soles

Four contact channels are used to estimate support and sliding. When the character is on tiptoe, the instep is extended, leans forward in a hard stop, steps over an obstacle, or walks backward, the ankles and forefeet are above the ground, but the toe tips may still penetrate. With a SOMA 77 skeleton that has independent left and right toe tips, the distances from six bone points (left and right ankles, toe bases, and toe tips) to the horizontal ground can be used as an additional acceptance condition. The following tolerances only illustrate one project convention.

```json
{
  "action":"brief",
  "brief":{
    "activity":"walk",
    "seconds":2,
    "groundMetres":0,
    "criteria":{"maxSixPointPenetrationMetres":0.005},
    "budget":{"generations":0,"reviews":0}
  }
}
```

- A continuous shot can restrict `criteria` to a phase, with ground height in the whole clip's `brief.groundMetres`. A motion set can set the ground and tolerance for each item separately. When ground is missing, the skeleton is unsupported, or the engine cannot verify, do not consume the controlled generation quota.
- First use `motion_analyze` to check `metrics.footClearance` on the existing master. When ground is not given, the minimum height can still be checked, but the penetration amount is unknown. In the report, `minimumMetres` represents world-coordinate Y, and `firstPeakFrame` is the first source frame at the minimum. After ground is given, penetration is the non-negative part of ground height minus minimum Y. When complete left/right endpoints are missing, do not pass off a four-point observation as six-point compliance.
- After finding a frame out of tolerance, first determine whether it is the support foot or the swing foot. Blindly locking the swing foot changes the stride. Directly raising the root node for the support foot lifts the other foot off the ground and may also pull the palm off the door handle. After the fix, re-measure the original contact, clearance, step count, and angles.
- Two revisions of the same dialogue can both pass the bone-point check, but after switching to the target shoe shell, only one version may still pass in the earliest two frames. Character bone length, sole thickness, skeleton bind pose, and rotation interpolation all affect the result. Re-test the soles and inter-frame moments in the target engine; sampling cannot prove collision-free continuous time. Slopes, stairs, and moving platforms must be separately verified against the actual contact surface.

### Pin motion to approved poses

`criteria.pinTargets` aligns specified frames of a candidate motion with an approved pose master in the same project, to reuse existing poses and verify the direction and velocity of the motion join. First confirm the engine's `kimodo_info` returns `rlink.capabilities.pinTargets === true`, and the master is a 30 fps `somaskel77` master. It is a whole-clip condition and must not be placed in `phases[].criteria`; for a continuous shot, add it only to the whole-clip `criteria`; handle a single motion and a motion set according to each request.

- `criteria.pinTargets` contains `source` (the relative `.npz` path of a master in the project; the extension is case-insensitive; the path contains no backslash, colon, empty segment, `.`, or `..`) and 1 to 16 `keys`. Each key gives `type` (`fullbody`, `left-hand`, `right-hand`, `left-foot`, or `right-foot`), `sourceFrame`, `targetFrame` (both integers from 0 to 3599), and `maxDistanceMetres` (0 to 10 metres). `fullbody` must give `maxRotationDegrees` (0 to 180°); other types must not give it. An optional `join` has `order` as `source_then_target` or `target_then_source` and `maxVelocityGapMetresPerSecond` from 0 to 1000; `join` for `fullbody` must also give `maxAngularGapDegreesPerSecond` (0 to 21600); other types must not give it. At the same `targetFrame`, place only one `fullbody`, or limb types that do not repeat. No additional properties are accepted beyond these fields (`pinTargets` has no `sourceFps`). The 30 fps requirement is at the top level of the audition request: if a request with `pinTargets` has a top-level `sourceFps`, it must equal 30. The same path can serve as both pin source and style reference (the engine deduplicates by path; the reference still comes last among the receipt sources), but a style reference must not also be a candidate.
- Ruyi checks, during planning and before consuming any audition quota, that `source` points to a delivered, non-old-version 30 fps `somaskel77` master in this project (for a motion set, checks each motion), and writes its SHA-256 to `expectedSources`; if it cannot find the master, the skeleton is unsupported, or the engine tool does not declare `pinTargets`, it does not submit the audition and does not consume quota.
- The receipt `audition.pinTargets` records `sourceSha256`, `frames`, `fps`, `skeleton`, and the requested `keys`; each key's `sourceFrame` and, when there is `join`, the adjacent frame on the source side must both fall within `[0, summary.frames)` (with no `join`, offset 0; `source_then_target`, -1; `target_then_source`, +1). Each candidate's `metrics.pinTargets` gives one row per key, in key order: `status` (`passed`, `failed`, or `inconclusive`), `distanceMetres`, `rotationDegrees`, `velocityGapMetresPerSecond`, `angularGapDegreesPerSecond`, and `reason`. Values that do not apply, and the four numerical values of an inconclusive item, are `null`; inconclusive reasons are limited to `outside_clip`, `missing_neighbour`, `missing_evidence`, `estimated_source`, `unsupported_rig`, or `unsupported_rate`: `outside_clip` is allowed only when the target frame `t` falls outside `[0, F)`; `missing_neighbour` is allowed only when `t` is inside `[0, F)` and the adjacent frame falls outside it (`F` is the number of candidate frames). `passed` and `failed` require `0 <= t < F`; with `join`, they also require the adjacent frame (`source_then_target` is `t+1`, `target_then_source` is `t-1`) to fall within `[0, F)`, and `reason` must be `null`. Measured values must be finite, non-negative, and not `-0`; `rotationDegrees` must also not exceed 180; the velocity gap and angular velocity gap have no additional arbitrary upper bound. Ruyi recomputes each row's verdict against the key's limits: if any applicable value exceeds its limit, the row is `failed`; if none exceeds, it is `passed`. If any key fails, `checks.criteria` must be `failed`; if any key is inconclusive, `checks.criteria` must not be `passed`; in either case, the candidate is not eligible for selection.
- When a candidate row has no `metrics.pinTargets`, accept only the engine's out-of-bounds exemption: `metrics` is `{}`, `checks` contains only `phases`, `eligible` is `false`, status is `failed` or `inconclusive`, `issues` is non-empty, its first item is `missing_evidence`, and there is no `pinTargets` issue, `issueCount >= issues.length`, and `phases` is present only when phases are split; when phases are not split, also require `inconclusive`, a single issue, and `issueCount` of 1.
- Non-passing items appear in `issues` with `metric` set to `pinTargets`. A failing item carries `pin` (the 0-based key index), the first exceeded `quantity` (in order `distanceMetres`, `rotationDegrees`, `velocityGapMetresPerSecond`, `angularGapDegreesPerSecond`), the measured `value`, the corresponding `limit`, the action `review_pose_pin`, and `frames`; `frames` is computed from the target frame `t`: with no `join`, `[t, t+1]`; `source_then_target`, `[t, t+2]`; `target_then_source`, `[t-1, t+1]`; and a failing item's `frames` must fall within the candidate (`0 <= frames[0]` and `frames[1] <= row.frames`). An inconclusive item is `missing_evidence`, with `value`, `limit`, and `frames` all `null`. Each candidate keeps only the first three issues; `issueCount` records the total. A `pinTargets` issue appearing in the receipt must be a subset of the items that failing or inconclusive pin rows should produce (with `pin`, `quantity`, `value`, `limit`, and `frames` exactly matching) and must not repeat; `issueCount` must not be less than `issues.length` or less than the total number of pin issues that should be produced; if not truncated (`issueCount === issues.length`), all pin issues that should be produced must appear.
- Pose pins only verify the distance, rotation, and join direction/velocity between specified frames; target soles, whole-clip contact, and clearance still need to be checked under their respective conditions. After changing the skeleton, changing the character, or changing bone lengths, re-confirm on the target character.

## Angles, rhythm, and aesthetics

Before generation, the mathematical domain of the angle definitions is also checked. Flexion, swing, and torso tilt angles are 0 to 180°. The shoulder girdle or pelvis lateral tilt angle is −90 to 90°. Signed twist and shoulder–hip relative yaw are [−180°,180°). If hard requirements do not intersect the domain, stop first; soft preferences do not trigger this block.

First confirm the motion category and character proportions, then use an approved master from the same skeleton and the same motion category as `referenceRef`. It must differ from the candidates in `refs`. The reference score uses pose, dynamics, rhythm, phase, and available support signals. Within the same hard-metric grade and the same intent tier, when both scores are available, the combined preference score is 65% of the original score and 35% of the reference score. When the reference is static, the skeleton is inferred, or evidence is missing, check the specific reason. The score indicates similarity; it cannot judge for the viewer whether the performance is natural.

- `motion_analyze` can measure up to 40 angles. Elbows and knees are calculated from the bone vectors entering and leaving the joint; straight is 0°. Shoulder–hip relative yaw and local spine twist have different coordinate definitions. When crossing ±180°, use the shortest angular distance to view the change. Missing measurements stay empty.
- `hyperlink` with `action=inspect`, a verified `run`, and `query=motion` can read a short report. Specifying `query=motion:leftKneeFlexion,upperSpineTwist` returns only the specified channels, up to 8 items, with a total query length of no more than 128 characters. Omit `query` to read the original report. Use the full report to check all failed items and candidates omitted by the summary.
- `hard` is for confirmed character limits and gameplay constraints. `soft` is for preferences. Kinematic intent cues have four levels: supported, weak, insufficient evidence, and conflicting. When technically qualified but all candidates clearly conflict with the intent, the recommended numbers are empty.
- First look at the overall silhouette, centre of mass, rise and fall, contact timing, and pose transitions, then review the peak frames and the few frames before and after them. When the motion is similar but a sudden stop does not settle, the wrist position is correct when opening a door but the wrong handle is grabbed, or the body passes through the door while a prop passes through the door frame, add the corresponding checks.

This set of numbers comes from locally generated samples of the same SOMA 77 skeleton, one per motion, at 30 fps. They are listed to make it easy to review dimensions and motion differences. They cannot be used to set uniform hard thresholds for other characters, styles, or speeds.

| Sample | Left knee maximum flexion | Right elbow maximum flexion | Shoulder–hip relative yaw range | Upper spine local twist range |
|---|---:|---:|---:|---:|
| Idle | 18.8° | 43.6° | 0.4° to 8.8° | −1.3° to 0.5° |
| Slow walk | 60.7° | 27.2° | −4.9° to 8.7° | −2.7° to 0.6° |
| Walk | 71.4° | 47.2° | −13.1° to 13.0° | −5.2° to 1.3° |
| Run | 95.9° | 136.2° | −15.7° to 13.3° | −5.8° to 3.4° |
| Sudden stop | 94.5° | 138.7° | −15.0° to 21.3° | −6.6° to 4.4° |
| Turn | 73.2° | 94.1° | −1.9° to 17.1° | −2.1° to 2.9° |
| Jump | 128.0° | 127.0° | −6.8° to 3.7° | −3.2° to −0.8° |
| Slide | 72.2° | 120.3° | −15.7° to 3.4° | −6.5° to −0.8° |

Explain the bone axes and reference pose first. See the International Society of Biomechanics [recommendations for ankle, hip, and spine joint coordinates](https://pubmed.ncbi.nlm.nih.gov/11934426/) and [recommendations for upper-limb joint coordinates](https://pubmed.ncbi.nlm.nih.gov/15844264/). The animation bone-axis decomposition here is not calibrated to clinical standards. During walking, torso and pelvis coordination is affected by speed; see the [gait coordination study](https://pubmed.ncbi.nlm.nih.gov/17669652/). For background on stance-phase contact correction, see [foot-sliding cleanup methods](https://research.cs.wisc.edu/graphics/Gallery/kovar.vol/Cleanup/).

## Cost and reuse

| Budget field | Default | Purpose |
|---|---:|---|
| `generations` | 1 | Generation rounds |
| `candidates` | 2 or the specified sample count | Total candidates this flow may generate |
| `repairs` | 1 | Local revision count |
| `reviews` | 1 | New preview count |
| `auditions` | 3 | CPU audition count |
| `frameSteps` | Calculated from sample count, frame count, and step count | Generation workload limit |

A single workload is samples × frames × diffusion steps. For example, 2 × 60 × 24 = 2,880. Workload cannot be directly converted into VRAM, seconds, or provider tokens. Only the provider's actual usage reflects the token consumption of that request; price also depends on the model, input and output unit prices, and cache hits.

The budget is tied to this workspace, session, component, and this request. Changing the request, opening another session, or using raw MCP commands directly requires separate accounting. The budget does not limit all calls on the account. Reserve a persistent slot before submission; keep this cost even for network interruptions, unknown status, and failures. Do not evade limits by splitting requests, rewriting prompts, or creating a new thread.

### Combining costs of multiple auditions and revisions

Use `action=brief` of `hyperlink`; in `brief`, fill only `{"costs":["briefId of the initial draft","briefId of the revision"]}` to query 1 to 12 IDs under the same session, project, and component in one call. You can combine inventory, set actions, cost estimates, partial rework, and re-evaluation. Deduplicate by ID. If any record is incomplete or does not belong to this session, the entire query errors to avoid undercounting. A read-only query does not generate, retry, or reserve tasks, and does not return private prompts.

- `reserved` totals the budget already occupied, including budget retained when a request is cancelled midway, fails, or the response is lost. Check `states.unresolved` before deciding whether recovery is needed. A new request has its own budget; the summary does not add budget for individual requests.
- `engine` totals the engine timings received, each item with an observation count. Missing values are unknown. Summed engine durations may include parallel tasks and differ from the client's actual wait time. Model load and reuse counts include only jobs that actually provide a batch report.
- `auditions` counts each candidate check and also counts, by file digest, the number of unique sources that ever passed hard checks, received motion-clue support, or were selected for recommendation. Original clips and revised final clips are counted separately; reviewing the same file multiple times does not increase the count. Historical generation costs for existing inventory can be included only if the pre-check ID from that time is provided.
- `generation` includes in the denominator only distinct results generated in this query. Divide all reserved frame-steps by the number of items that passed or received motion support at least once; return empty when there are zero items. Constraints may differ between pre-checks. These figures are for tracking rework; they must not be treated as final acceptance, and later, looser conditions must not overwrite earlier failure records.
- `providerTokens` remains empty. For the input, output, and cache usage of each dialogue model call, use the records actually returned by the provider. One model reply may drive multiple local actions; reading local engine time cannot accurately allocate this consumption.

## Set production and gap filling

Tell Ruyi each action's duration and specify whether it is a separate clip or one continuous shot. For the former, query the set rules with `{"action":"capabilities","query":"actions"}`. A continuous shot still requires defining order, contact, blend, and root motion, then join acceptance.

> Make a set of separate idle, walk, run, sudden stop, and turn for my character. The sudden stop is two and a half seconds; each of the others is two seconds. Add at most one batch of five; submit a list first, and do not preview or import yet.

```json
{
  "action": "brief",
  "brief": {
    "actions": [
      {"activity": "idle", "seconds": 2},
      {"activity": "walk", "seconds": 2},
      {"activity": "run", "seconds": 2},
      {"activity": "stop", "seconds": 2.5},
      {"activity": "turn", "seconds": 2}
    ],
    "steps": 24,
    "budget": {"generations": 1, "candidates": 5, "auditions": 10, "frameSteps": 7560},
    "returnNext": true
  }
}
```

1. Each set accepts 2 to 7 distinct standard actions, plus an optional jump or slide. Each item is 1 to 10 seconds, rounded down at 30 fps. You can specify style, numeric acceptance, joint preferences, loop checks, and ground height separately. To constrain facing, carrying, scene contact, path, or free text, use the single-action flow to confirm each item. The turn preset provides only a generation hint of about 90°; the actual turn angle still requires measured acceptance.
2. First check local inventory with the same skeleton and frame count. Automatic search scans at most 40 records and takes at most 12 distinct masters. Use `brief.refs` to specify the candidate pool explicitly. When you see `coverage.truncated`, first check whether the library has more suitable assets to avoid paying for assets that were not found.
3. Actions of the same length share audition assets, but are rechecked individually. When allocating, first cover as many actions as possible, then compare total scores. The same master cannot serve as both run and sudden stop. Insufficient evidence marks items for verification; tags and scores must not be used to let them pass.
4. Request generation only for missing items. Multiple items for the same model share one load and each exports a separate file. In the worst case, the example above requires generating 315 frames, for 7,560 frame-steps and at most 10 auditions. If only the sudden stop is missing, generate only 75 frames, for 1,800 frame-steps. To check inventory only, set both `generations` and `candidates` to 0. If the budget is insufficient to fill the gaps, stop first; do not quietly split the order.
5. `shortlist` is the candidate list; check each item's audition results, references, and digests. Then use the corresponding `ref` to start a single-action review or partial repair, with a separate budget and grant access. A single failure does not erase existing results. To modify an adopted walk clip, keep the original selection, first check dependency impact, then rebuild the affected outputs and check the keyframes and digests of the other four.

Using `kimodo_generate.promptBatch` directly lets you specify different English prompts manually. This advanced entry bypasses the controlled brief budget; generation and review costs must be accounted for separately.

## Continuous shots and segment-level acceptance

“Take two steps, accelerate, stop sharply at a fixed point, turn left, then wave” needs the same timeline. First use `hyperlink action=capabilities query=sequence`, then `brief.phases`. For independent clips in a game state machine, choose `brief.actions` above. The example below only queries existing assets and specifies the number of walking steps and the turn angle. It gives no stop coordinates, so it evaluates only braking and coming to rest. To accept a fixed-point stop, add the measured `criteria.trajectoryXZ` and tolerance. Do not guess object positions or character scale.

```json
{
  "action":"brief",
  "brief":{
    "phases":[
      {"activity":"walk","seconds":2,"criteria":{"stepsMin":2,"stepsMax":2}},
      {"activity":"run","seconds":2},
      {"activity":"stop","seconds":2},
      {"activity":"turn","seconds":2,"criteria":{"turnMinDegrees":65,"turnMaxDegrees":105}},
      {"activity":"interaction","seconds":2,"gesture":"wave","hand":"right"}
    ],
    "transition":5,
    "budget":{"generations":0,"candidates":0,"repairs":0,"auditions":1,"reviews":0,"frameSteps":0},
    "returnNext":true
  }
}
```

- Each shot has 2 to 8 segments, and repeated activities are allowed. Each segment is 1 to 10 seconds at 30 fps, rounded down per segment, up to 900 frames in total. Blends do not reduce the total frame count. Segmented re-evaluation checks at most 24 “clip × candidate” combinations. Each candidate is rebuilt only once. Masters in the library must have the same skeleton, length, and frame rate. Existing assets can be locked with `refs`.
- The per-segment `criteria`, `limits`, `targets`, `scene`, and `space` all use absolute frames counted from frame 0, with intervals inclusive of the first frame and exclusive of the last. Put constraints that cross a seam on the whole shot. If a target is on a specific frame, recommend adding allowed intervals for the actions before and after it, and check the swept volume before and after contact and the turning clearance.
- `steps` controls the number of diffusion iterations. Use `stepsMin` and `stepsMax` for the footfall count, defined as an event in which the sole is off the ground for two consecutive frames and then supported for two consecutive frames. Initial standing does not count. The new `stepContext=source_2off_2on_v1` borrows adjacent frames from the master to decide and attributes the event to the first contact frame. Sparse contact is recorded as unknown. Animations with stepping in place, foot dragging, or sliding should be reviewed separately; the footfall count alone cannot prove forward walking.
- Gesture options are `stop-hand`, `wave`, `point`, and `lower-hand`, with left and right hands separate; when no side is given, use the right hand. Do not pass a side for `look-up`. Wrist position is measured relative to the shoulder and torso, with distance in arm lengths. `handUp` is the upward projection of the rigid hand axis when calibration is available. Looking up measures only bone orientation. Eye direction, finger shape, performance intent, occlusion, and visual aesthetics still require review.
- Check `audition.measuredRef` and `audition.measuredSha256` to confirm the master actually measured, and use `inspect` to read the per-segment locations under `audition.run`. If a single segment's intent or gesture clearly conflicts, it will not be automatically recommended. When progress is insufficient, keep the original clip and the failure evidence, and fix the corresponding interval first. After changes, recheck the constraints, seams, and target character for the whole shot. Do not move the original boundaries to hide problems such as an unsteady stop.
- One preview covers at most 240 frames, and by default only one is authorized. A full 10-second preview needs two, and 30 seconds needs four. For an existing preview with the same digest and window, verify it again first. For long shots, `coverage.pending` gives the intervals not yet covered, and `previews` lists existing segments. Reusing a preview does not increase the render count. It enters `ready` only when everything is covered. At that point, manual viewing is still required.

In one 300-frame measurement, the walking footfalls were at frames 26 and 51, and the turn was about +97°. In the stop segment, the average speed from start to end dropped from 6.11 to 1.26 m/s, and the character was still moving at the end. The system kept the stop conflict. After replacing the right arm in frames 246–293 with a stop gesture, separate requests for a wave and a stop gesture selected different masters, and an incorrect left-hand request was not allowed through. This result applies only to this pair of local assets.

### Describe phases in text and compare versions

For phases that fixed activities cannot describe clearly, you can add a `prompt`: one English sentence, at most 240 characters, with no line break. It replaces the built-in description of that phase; prompts for gestures, held gestures, style, and the specified number of steps are still appended. Use `general` or `interaction` for actions such as opening a car door, lowering the head, or sitting down; activities such as `stop` and `idle` are still re-evaluated according to their own cues. Text only guides generation and is not an acceptance condition. The example below requests three versions and produces a preview for each version.

```json
{
  "action":"brief",
  "brief":{
    "phases":[
      {"activity":"walk","seconds":1.5},
      {"activity":"general","seconds":2,"prompt":"The person pulls a car door open with the left hand."},
      {"activity":"general","seconds":2,"prompt":"The person ducks, turns and sits down into the low seat."}
    ],
    "samples":3,"showAll":true,
    "budget":{"generations":1,"candidates":3,"repairs":0,"auditions":1,"reviews":3},
    "returnNext":true
  }
}
```

- The ledger and plan store only a digest of each phase's text. When restoring by ID and before generation, it returns `promptRequired` and `promptPhases`; you must provide the same sentences verbatim again. Changing any sentence produces a new `briefId`. Shots with text do not automatically match same-length inventory; to reuse, fill in `refs`. Local revisions do not accept phase text.
- To get multiple versions, set `samples` in one brief. With `showAll:true`, after one audition, propose `kimodo_review` per version; do not repair or generate again, and do not use it with `query`. For an existing master, use `refs` plus `showAll:true`, set the generation budget to 0, and make the total length of `seconds` or `phases` match the master.
- `versions` lists the version number, status, `draft`, unmet phases, and preview. When motion cues are weak, insufficient, or conflicting, it also includes the `intent` status and reason. Drafts can be viewed but do not become a `candidate` or enter `ready`.
- The preview limit is still 4, with at most 240 frames each. First give every version its first segment, then prioritize completing the version that passed the checks. For longer motions, the count may run out before the preferred version is fully viewed. To view all 4 versions in full, keep each version to no more than 8 seconds.
- `preview_incomplete` means the preferred version was not fully viewed, and `versions_unseen` means other versions still have parts not seen.
- When one version's preview fails or is canceled, `versions` still lists all versions; the failed version carries `previewFailed`, and the reason includes `preview_failed`. The description gives a request to continue viewing the remaining versions: remove the failed version, create a new brief with a generation budget of 0, and set `reviews` to only the remaining count from the original plan. If the remaining count is insufficient, the description states how many more are needed; ask the user before increasing it. If the failed version is exactly the one that passed the checks, you can retry it once separately using its reference. Existing previews are not charged again, and the version numbers generated in the same batch stay unchanged.
- Motion that failed to meet end target, scene, space, or joint requirements during production still carries `delivery` after passing this check (for example, `targets_unmet`), and the reason and description also state this. It does not block `ready`; before import, tell the user what is missing.

### Step and walking

A single transition from standing on both feet, to one foot stepping out, to standing steady again uses `{"activity":"step","seconds":1.8}`, only for one segment of a continuous shot. This segment fixes `stepsMin` and `stepsMax` each at 1. Continuous walking uses `walk`; scoring for old plans is unchanged. A step does not require continuous alternation. Check motion direction separately with `forwardMinFraction` or `forwardMaxFraction`; when there is no stable facing direction, retain manual judgment.

Check `stepFoot`, the absolute frame numbers for lift-off and landing, swing-foot clearance height and horizontal distance, and support drift on the other side. A single forward step, lifting a foot in place, jumping with both feet, and standing on a moving object produce different support evidence. When the window cuts off takeoff or landing, ground is unreliable, or support is too sparse, add evidence first. At the top of the foot lift, brief low speed may also be identified as contact. If `apex_contact` occurs, retain the detected step count and original judgment, and review whether the foot actually stepped onto a pedal or step.

## Modify an existing motion

Read the options with `hyperlink` `action=capabilities` and `query=edits`. First check the source, duration, hash, and skeleton of the entire source master. For a single action use `seconds`; for a continuous shot use the original `phases`; put only one complete 30 fps NPZ source master in `refs`. Also retain the acceptance scene, trajectory tolerance, contact, spatial, pose, and timing conditions. Do not use a reverted copy, estimated pose, or unconfirmed trimmed segment as the starting point. References in the following examples must be replaced with actual inventory values.

### When the abrupt stop is unstable, first ask whether retiming is worthwhile

```javascript
{
  "action":"brief",
  "brief":{
    "refs":["<original clip ref>"],"groundMetres":0,
    "phases":[
      {"activity":"walk","seconds":2,"criteria":{"stepsMin":2,"stepsMax":2}},
      {"activity":"run","seconds":2},
      {"activity":"stop","seconds":2,"criteria":{"endSpeedMax":0.55}},
      {"activity":"turn","seconds":2,"criteria":{"turnMinDegrees":65,"turnMaxDegrees":105}},
      {"activity":"interaction","seconds":2,"gesture":"wave","hand":"right"}
    ],
    "suggestTimeMap":{"startFrame":120,"endFrame":240,"maxRootOffsetMetres":0.35},
    "budget":{"generations":0,"candidates":0,"auditions":1,"reviews":0,"repairs":0,"frameSteps":0},
    "returnNext":true
  }
}
```

Only one local trial is allowed here. First confirm one `motion_audition` call. The window includes the entire abrupt stop and the recovery time after it, is limited to 5 to 240 frames, and the full clip is at most 600 frames; there must be exactly one abrupt stop segment. Trial up to six curves. Ground height and maximum root trajectory offset are both in meters. The offset limit is the user's limit for the trial; it cannot replace per-frame collision, planting, or hand-contact requirements. If obstacles are nearby, describe those conditions separately. If only a root guide line is given, `pathToleranceMetres` must be added.

Read `timeMapSuggestion`. The pass count, verdict, and recommendation for the original remain unchanged. If the result is `unavailable`, revisit conflicts in other segments, ground and support evidence, recovery time, or offset limits according to the reason. Do not relax tolerances. If it is `proposed`, compare `before`, `after`, `maxRootOffsetMetres`, and `phaseIntentStatus`. The proposal predicts only the abrupt stop and checked conditions; it does not guarantee the target character mesh, props, or camera composition.

### Retime locally only after confirmation

Reuse the same `sourceRef`, compare `sourceSha256`, and retain the original conditions. Remove `suggestTimeMap` and use the suggested `timeMap` as `brief.timeMap` in the new request. Set the budget to one fix and at least one trial, and optionally give a separate preview allowance. Explicitly hand-entered time points are also allowed. For example, in `{"startFrame":0,"endFrame":60,"keys":[{"frame":15,"sourceFrame":16},{"frame":25,"sourceFrame":27.5},{"frame":30,"sourceFrame":27.5},{"frame":45,"sourceFrame":45}]}`, output frames 25 through 30 use the same source time. The left and right endpoints are fixed; the 1 to 16 internal target frames must be strictly increasing; source time may hold but must not run backward; the instantaneous rate across the entire interpolation is limited to 0 to 2×.

Submit `motion_compose` only after accepting the pre-check. On success, only one new complete master is produced; trial the full clip again under the original conditions and keep the original for A/B comparison. Root and local rotations outside the window must match; foot markers and auxiliary channels may be recalculated. If `timeMap.status` is `reverted`, `trial` represents only an unadopted trial; inspect `reason` and `regressions`. The reverted copy is kept for diagnostics and is not used for clip selection, replacement, or adding to a track. After an upstream clip change, first recheck support and time points; do not automatically rebuild with the old curve.

### Redo only one arm

```javascript
{
  "action":"brief",
  "prompt":"The person raises the right hand with the palm outward and holds it still.",
  "brief":{
    "refs":["<original clip ref>"],"seconds":10,"steps":24,"samples":1,
    "patch":{"startFrame":246,"endFrame":294,"bodyPart":"right-arm","strength":0.8,"blendFrames":10},
    "budget":{"generations":1,"candidates":1,"repairs":0,"auditions":1,"reviews":2,"frameSteps":1152},
    "returnNext":true
  }
}
```

This section demonstrates single-action fields only. When revising a continuous shot, replace `seconds` with the original full set of `phases`. If the director wants to change a wave into a stop signal, first state this intent change explicitly in the new pre-check and retain the constraints on the other segments. Only 22- and 77-joint human skeletons are supported. The English description is at the same level as `brief`; each line must not exceed 420 characters. The region can specify the upper or lower torso, head, left/right arm, hand, or leg; selecting the whole body requires separate specification. Strength ranges from 0.01 to 1; the window is 30 to 300 frames; reserve a 2 to 120 frame blend on each side, and the blends must not overlap.

Only one 48-frame generation is allowed here, counted as 48 × 24 = 1152 frame-steps. After completion, check `outside_unchanged`; for local masks, also check `unselected_unchanged`. Full review must cover 300 frames and check the in point, out point, palm orientation, both feet, root trajectory, and prop contact. This workflow does not transfer the local budget to resample the full clip. Resume within the session by `brief.id`; do not resubmit. Editing, review, and writing to the character project each require authorization.

## Pre-arrange motion from dialogue

First check the layer numbers, trim ranges, and time sources of the selected revision in `timeline`. Confirm with the user each motion's intent and which hand they use. Only subtitle boundaries, transcription chunk boundaries, or sound activity boundaries may serve as the timing basis here. Emotion and performance emphasis in the dialogue still require the director's judgment. The examples below use three subtitle segments on layer 1, with project times of 0–1200, 1500–3300, and 4800–9000 milliseconds. All indices start at zero.

```javascript
{
  "action":"suggest","track":"dialogue","revision":1,
  "suggestion":{"mode":"dialogue","cueLayer":1,"beats":[
    {"cueIndex":0,"edge":"start","action":"stop-hand","hand":"right"},
    {"cueIndex":1,"edge":"start","action":"step"},
    {"cueIndex":1,"edge":"end","action":"lower-hand","hand":"right"},
    {"cueIndex":2,"edge":"start","action":"look-up"}
  ]}
}
```

Return a 270-frame draft. The raise-hand, take-one-step, lower-hand, and raise-head segments start at frames 0, 45, 99, and 144. These frame numbers are intent starts. Also check the measured footfall frames and the wrist height and direction to confirm that the character performs the motion at the right time. You can specify `wave`, `point`, `pause`, or use each beat's `offsetMs` to add preparation time. Gestures default to the right hand. Read back `precision`, `cueRef`, `cueSha256`, `targetMs`, `sourceFrame`, and `errorMs` to verify the source and rounding error. After changing the recording, trimming, or moving layers, pre-arrange again from the new revision.

Each `step` in the draft adds a condition of exactly one step in a single segment. When steps exist, their sum is also added as the whole-clip footfall count, to prevent later gesture segments from continuing to walk. If there is other movement between lines, edit the conditions for the whole clip and the corresponding segments before auditioning. When signaling stop first and then lowering the same hand, compatible middle segments carry over the raised-hand cue. When a grasp or object contact is specified, check the target hand's position first.

Use `startMs` and `endMs` to specify the start and end on the project timeline; by default, start from the first beat and end at the last visible time segment. The gap before the first beat counts as one idle segment. After rounding, each segment is limited to 30 to 300 frames, with 2 to 8 segments in total, and the whole clip at most 30 seconds. If a boundary has been trimmed away, is out of order, or the gap is too short or too long, adjust the selected points using `beatIndex` and `reason`; do not automatically merge or move the original anchors.

Pass the returned `brief` unchanged to `action=brief` to check inventory only; this grants at most one local audition allowance. The draft itself does not change the timeline, start generation, or submit media content. If no stock of equal length exists, check the filter conditions first. When a new shot is needed, explicitly authorize the candidate count, generation count, frame step, and review allowance, then run a pre-check once. Only after measuring the actual performance points should you use the multi-anchor alignment in the next section to confirm the error.

## Align multiple motion moments to the same voice recording

When the lines come from the [local voice](ruyi-voice_EN.md) of Ruyi, the start and end of every word are known, usually within 20 ms. Neither subtitles nor a transcription are needed. `12:door@4020-4550` in the result means sync point 12 (`cueIndex:12`) from 4020 to 4550 ms. Put the reference of type `audio.speech` on the timeline, use the number of its layer as `cueLayer` and go on with step 3 below. `precision` is then `word`. A single line (type `audio.line`) keeps the numbers of its words, and its times count from the start of that line. Put the stroke of a gesture on the start of the word or at most 0.1 s before it.

1. Confirm that `file_read` uses `hyperlinkAsset:true` for audio, SRT, or WebVTT in the project. `precision:chunk` from `audio_transcribe` is a decoding window. Do not divide a whole window evenly among several spoken lines. Subtitle boundaries are times provided by the creator and still require listening verification.
2. First use `hyperlink_select` to save the timeline with layers. For example, layer 0 is the main motion, layer 1 is timed subtitles, layer 2 is the original audio, and layer 3 is the transcription result and depends on layer 2. Use `hyperlink` with `action:timeline` to confirm the track numbers, revision, and each layer's `index`. Source frames and subtitle numbers start at 0. When outside the preview window, look up the original time using `sourceStartMs`.
3. For preview, pass `action:suggest`, `track`, `revision`, and `suggestion`. The example has two alignment points; this can be increased to 24 points and supports multiple motion layers. A positive `offsetMs` makes the motion later than the specified boundary. In a 282-frame clip at 30 fps, the centers or start points of five motion blends are frames 0, 56, 107, 159, and 226, corresponding to subtitle start times of 0, 1867, 3567, 5300, and 7533 milliseconds.

```js
const suggestion = {
  mode: 'anchors', cueLayer: 1, toleranceMs: 0,
  anchors: [
    {motionIndex: 0, sourceFrame: 0, cueIndex: 0, edge: 'start'},
    {motionIndex: 0, sourceFrame: 56, cueIndex: 1, edge: 'start'}
  ]
}
```

4. For each motion layer, compute only one overall shift, preserving frame rate, editing, and motion speed. Check `shifts`, the `errorMs` at each point, and the maximum deviation `maxErrorMs`. If there is a conflict within the same segment, first verify `minimumErrorMs`, and split the segment if necessary. The tolerance is an explicit acceptance choice, from 0 to 1,000 milliseconds, default 0. Existing manual alignment points and dependent layers will not be moved automatically.
5. After confirmation, call `hyperlink_select` with the same master's `run/ref/digest`, the same `track`, `expectedRevision`, `preserveLayers:true`, the original `suggestion`, plus the returned `proposalId`. A revision or proposal mismatch is rejected. Verify the layer start times and the actual audio and picture in the new timeline; the original audio and motion files are not rewritten. Restore can explicitly specify `restoreRevision`.

### When there are no subtitles, listen for pauses first

For short WAV files approved for registration in the project, `file_read` plus `hyperlinkAsset:true` can estimate sound activity locally and synchronously, with no transcription, upload, or new motion generation. It supports 16-bit integer PCM in ordinary RIFF files, 1 or 2 channels, 8 to 48 kHz, duration 0.1 to 120 seconds, and file size no more than 24 MiB. For other formats, durations, or unsupported encodings, the file digest is retained, and you must provide the time range yourself. The file name, recording content, or individual sample points are not written to the project receipt.

When you see `precision:energy` in `media` and `timeline`, check the segment count first. The system uses 5-millisecond windows to measure the energy of each channel after DC offset removal, estimates a threshold from the quiet and active levels of this segment, ignores isolated short clicks, and merges activity separated by no more than 200 milliseconds. If there is no significant variation or the activity is too short, it may return 0 segments. Use the audio layer number instead of the subtitle layer number above to preview `sound_start`, `sound_pause`, and `sound_end`, or specify multiple motion frames for test alignment. The intermediate `gesture` is an editing hint.

Sound activity includes music, ambient sound, and prop sound. It does not distinguish speakers, words, or stress. Connected speech, low volume, reverb, or background music may change the start and end points. First verify `cueCount`, segment durations, and what you actually hear before deciding whether to apply. For more precise times, use confirmed subtitles or manual markers.

## Orientation of the Video Reference

First check `facingEvidence`. Check old results with missing facing evidence, back-to-front turns, near-sideways clips, or occluded clips segment by segment between the original footage and the skeleton preview. Pay special attention to whether left and right wrists and ankles jump. New reference extraction compares shoulder and hip orientation across frames; the starting direction hint still allows the character to turn. Single-camera 15-joint data is a reference pose and cannot directly prove character depth, fingertips, foot-sole contact, or collision avoidance for the character mesh. Even if projection error is low, recheck against the target character.

## Before Delivery

- Compare previews for the same candidate, the same source digest, and the same time window. Recheck after combination, retargeting, or correction.
- The Godot native read-back error indicates whether saving and loading are accurate. Character foot-sole drift indicates whether contact is maintained. Check both. For an authorized moving character, `--foot-lock` can be enabled separately. Check whether it takes effect, is skipped, or falls back. Do not report zero drift for running when continuous support is lacking.
- Do not treat the offline UE delivery package as already written to the project. Project access grants, character mapping, and read-only recovery steps are in the bundled `RuyiMotion/EDITORS.md`. Monocular capture does not guarantee depth, true left/right, or motion accuracy during occlusion.
- The delivery report lists assets and versions, failures and missing evidence, peak frames, used budget, preview range, and target character read-back. Dialogue alignment distinguishes timing accuracy at clip, word, and phoneme level. Update the final selection only after human confirmation.
