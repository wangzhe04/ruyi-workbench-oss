# HyperLink project

[中文](ruyi-hyperlink-project.md) · **English**

On the Steward home page, first switch from the top bar to **Workbench**. Open the thread containing the project directory, then go to **Tool panel → Artifacts → HyperLink project**. On a small screen, click the toolbox icon to the right of the thread title to expand the panel. After receiving a HyperLink motion receipt, you can also enter the corresponding task directly from the conversation card.

You can also open it without changing the view. The works of a turn are listed in the card at its end, in the steward's delivery card and in the steward's right column, one row each. **Open** shows the window of that thread. **More → Worksite → Works** in the right column opens the whole window. A wish from the window goes into the message box of that thread and is never sent by itself.

When the works tab is empty but jobs are not finished, it says how many are still being made and how many are finished and not checked yet. **Open the records** shows how far each one is.

When you open an empty project for the first time, you can select **Check that it works**, confirm the content, then send it. You can also switch directly to **New motion** to plan motions. The project view shows the works and records this project has. When a thread is set to use only certain MCP servers, works made by other components can be viewed and downloaded, but the thread cannot give those components new work. When a thread has changed its working folder, the works it made in the old folder open from here as well, also for viewing only. Opening a list does not trigger generation, import, or preview decoding. For project scope and component integration, see [Workbench integration guide](./ruyi-hyperlink_EN.md).

Use Tab or Shift+Tab to move within the window. Press Enter or Space to expand a group or activate a button. After a search, focus remains in the search box. After manually loading a review, press Space to play directly. Press Esc to close the window and return to the entry point.

## Watch a motion

A motion opens as a 3D picture. No film has to be rendered first. When the engine exported a `view.json`, the picture also has the props, other characters, cameras and notes on the key poses. Without it the motion file itself is read and only the character is shown. A film that was rendered is under **Film**.

| To | Do this |
| --- | --- |
| Turn, move, zoom | Drag; right-drag or Shift-drag; click the picture once and scroll, or use two fingers |
| Play, step | Space; left and right for one frame, with Shift for ten; speed from 0.1 to 2 |
| Jump to a key pose or a place worth a look | Up and down, or the entries below the picture |
| Change the angle, follow the character | Keys 1–4, F |
| Loop a part | Drag the handles at both ends of the track, or press [ and ] |
| See the skeleton, neighbouring poses, trails, foot contacts | **Display options** at the top right |
| Keep what you see as a picture | **Display options → Save as picture** |

A place that the engine marked says in a few words what is wrong and where, for example "Left shin inside right shin". Open it, and the picture jumps to that frame with the engine's whole sentence below.

After selecting a part, **Ask AI to change it** writes the wish into the message box. You read it and send it. A single frame can be a part too.

Two motions play side by side in step, or laid over each other, from the same angle.

In a scene with several people every performer has an entry in the **Library**. Any of them opens the picture with everybody, with names over their heads. **Save motion file** saves this performer, **Save GLB (everybody)** the whole scene. When one motion was fitted to several cars or doors, each of them is a take, and one that does not fit is marked.

Without WebGL 2 the panel shows the rendered film. If there is none yet, you can ask AI to render one. A picture that cannot be seen is not drawn, and graphics memory is given back a few seconds after the panel is closed. Nothing plays by itself when the system asks for reduced motion.

## Results of other components

Everything else is here too: reference motions, transcripts, project files, generated pictures and videos, and third-party components that take part only through a [declaration](./ruyi-hyperlink-core-modules.md). The buttons at the top switch between them.

- Sound can be played, pictures, video and text can be seen, any other file can be saved or shown in its folder.
- Choose **Compare this**, then another one, to have both side by side. Switching between two sounds goes on at the same moment.
- **Put on the timeline** starts a new timeline or adds a layer to an existing one at the time you choose.
- **Jobs** tells whether a job is waiting and how many are ahead, which stage it is in, or why it failed and what to do next. When a job keeps the graphics card and others wait for it, **Release the graphics card** is here too. The job may still be running, and two jobs at once may not fit on the card.

Names and reasons of a component are always shown as plain text. If a declaration has a mistake, **Setup → Connected components** names the field.

Without the motion component everything else works as usual. **New motion** and **Updates** are put away then.

When a timeline has a motion on it, **Watch with sound** plays the characters and the sounds together as they are placed. A clip and its props are only there while the clip runs. Up to 32 motions and 24 sounds are played, and the page says what it leaves out.

## Organize the motion library

The name of a work comes from the call that made it. One without a name takes the first label that you once gave it, and otherwise a name by rules from what you said then. Of a sentence that a button wrote into the message box only your own part counts. When you asked for several works in one sentence and the numbers do not agree, they get no name, and the line below says what you said. Open a work and press its name to change it: any punctuation, at most 40 letters. A name that you changed is not written over by a model or by the rules. It is only a label and changes neither files nor records. A name that came from what you said goes when you delete that thread; names given by Ruyi or by you stay. When Ruyi looks for a work it sees the names, too, so they are sent to the model that you use. Below the name of a work from another thread stands the title of that thread. When the motion engine is removed, names, records and the small pictures that were drawn stay; the files open again once the engine is back.

Expand a candidate's **Categories and favorites** to set one category, up to 8 tags, and mark it as a favorite. Each item can be at most 24 characters long, must start with a letter or digit, and can contain spaces, underscores, or hyphens. Separate tags with commas. Duplicate tags that are equivalent in case or full-width/half-width form are merged. After you explicitly click Save, the project updates only the category record for this main motion and preserves the track and timeline versions. If someone else has updated this record, read the current candidate again and verify it.

Search can match names, what is different, what you said then, and keywords such as category, tag, skeleton, seed, and task ID at the same time. Expand **Filters** to combine favorites, moving or in-place loops, start/end support, frame count, and average speed. Average speed uses m/s, range 0–1000. Motions that lack speed or loop evidence do not match the corresponding constraints. Category text and tags are not automatically written to the agent request.

## Preflight before generation

**New motion** first asks you to describe the motion in a sentence or two and puts it into the message box. To estimate the cost or set limits first, switch to **Single clip**. To plan multiple independent clips, switch to [Action set](#action-set). To arrange several motions in the same clip, select [Sequence](#sequence). If you already have a preflight ID, use [Look up ID](#look-up-id) to view the used budget and results.

### Single clip

First look at a candidate that may be reused in the **Library**, then switch to **New motion → Single clip**. You can check the motion you just viewed, or enter a category and tags to search. Set the motion type, style, duration, number of candidates in this round and steps, then click **Run preflight**. A match only means usable clues exist. Verify it against the current requirements before selecting it. Clicking a match jumps to the corresponding primary motion. Re-check the box when switching candidates.

On a verified primary motion, click **Make another like it** to select it directly. This does not automatically start a task. The first time you use it, its skeleton is used, and if the clip duration is within 1–10 seconds, the duration is also filled in. Existing input is kept. Re-check the settings after switching skeletons. A simple inventory audition does not require JSON.

| Usage plan | Generation limit | Audition limit | Repair limit | New preview limit |
| --- | --- | --- | --- | --- |
| Inventory only | 0 | 1 time | 0 | 0 |
| At most one new generation | 1 time, 1 clip | 2 times | 0 | 1 time |
| Custom limits | As entered | As entered | As entered | As entered |

Both presets keep a lower limit entered manually. Switch back to **Custom limits** to restore the original values. When using inventory only, specify a motion or enter search criteria. For example, at 2 seconds, 30 fps and 24 steps, allowing two new candidates requires at most 2880 frame-steps. Limiting to one reduces this to 1440 frame-steps, and inventory only uses 0 frame-steps. Verifying inventory itself still requires CPU work.

Click **Copy summary** to get the recommendation, frame-step estimate and operation limits for this run. The summary does not contain source file locations, digests, IDs, tags, constraint text or tool parameters. If the browser cannot write to the clipboard, the interface selects text for manual copying.

After selecting **Stop**, **Turn**, **Jump** or **Slide**, you can expand **Movement requirements (optional)**. For example, Stop can require an initial speed of at least 1 m/s, a final speed no higher than 0.5 m/s, and a speed reduction of at least 70%. Initial and final speed are calculated as the average horizontal speed over the first and last 20% of the clip. Turn uses the absolute net turn angle. Jump uses the distance by which the root peak is above the higher of the two ends. Slide uses the sideways net displacement as a proportion of the horizontal path. Entered values become acceptance criteria; blank values only provide motion clues. Switching type temporarily disables numeric inputs unrelated to the new type.

Advanced parameters still let you use `criteria.startSpeedMin`, `endSpeedMax`, `brakingMinFraction`, `apexMinMetres`, `absTurnMinDegrees` and `sidewaysMinFraction`. Enter 70 as a percentage in the numeric form; the corresponding JSON decimal is 0.7. If both places for the same item contain inconsistent values, the interface first prompts you to check them.

In **Reference, skeleton and constraints**, all single motions can set **Min forward travel (%)** and **Max forward travel (%)**, with values from −100 to 100. To favor forward motion, set the minimum to 70. To require mainly backward motion, set the maximum to −70. The corresponding advanced parameters are `criteria.forwardMinFraction` and `criteria.forwardMaxFraction`, with values from −1 to 1. The fraction is calculated from hip heading during motion. 0 may indicate sideways motion or forward and backward components canceling out. When displacement is too short or heading is unreliable, **Not measured** is shown. Entering 0 takes part in acceptance; only a blank value means no limit.

If preflight reports a hard angle-range conflict, first check the measurement definition. For example, knee flexion measured as a non-negative angle cannot satisfy a negative upper limit. If the distance between checkpoints exceeds the allowed displacement per frame, check the time, distance and tolerance before deciding how to adjust.

Expand **Budget limits** to limit generation, total candidates, repairs, previews, auditions and total frame-steps. Enter 0 to disable the corresponding operation. Frame-steps compare generation workload. For example, 60 frames, 2 candidates and 24 steps are about 2880 frame-steps. Actual time may vary by device and model. API tokens or cost are not converted here. Preflight does not call models, save a plan, retry automatically, or add constraints to the conversation. Settings are cleared when the project window is closed. Actual calls still require a separate grant of access.

Expand **Reference, skeleton and constraints** to set the skeleton ID, loop displacement, foot locking and whether spatial limits must be provided. Select a purpose and click **Insert example**, then change the values for your actual scene. Coordinates use meters, with Y up. Source frames start at 0, and the end frame is exclusive. Inventory is filtered by skeleton and requirements. To limit length, specify `framesMin` and `framesMax` in `criteria`. Checking a single motion pauses tag-based search. Selecting a purpose again does not overwrite entered JSON. To use a new example, clear the parameters first.

When you have a motion you like, pin it as **Baseline A** in the Motion library, then select a motion to evaluate. Open **New motion**, check the current inventory motion, and select A under **Style reference**. You can also use the current motion as the reference and search for other candidates by category or tag. A reference must be a verified primary motion, at 30 fps, with 3–3600 frames, and use the same supported skeleton as the target (SOMA 77, SOMA 30 or SMPL-X 22). The same file cannot serve as both reference and candidate, even if it is registered under different tasks. If a source-change prompt appears, select it again in the Motion library.

| Purpose | Checks provided by the example |
| --- | --- |
| General | Ground height, penetration tolerance, hand contact, spatial bounds and joint preferences |
| Reach contact | Hand position targets `targets` and fixed anchor distance `fixedReach` |
| Sitting down | Pelvis contact point and hold interval |
| Two-handed carry | `criteria.grip` checks the distance between the hands; `criteria.carriedBox` checks penetration between the carried object and obstacles |
| Stepping up and down | Foot targets and net height change range |
| Narrow passage | Full-body bounds and horizontal root path `rootPath` |
| Slide | Root path and minimum displacement. Slide and foot locking enabled together prompts a conflict |

Enter the start and end X and Z coordinates in meters in **Horizontal path**. Waypoints can be left blank; if entered, they are placed at intermediate frames of the clip. In the diagram, the hollow circle is the start, the diamond is the end, right is +X, and up is +Z. After you change the duration, the form recalculates the source frame numbers. Allowed deviation is in centimeters.

| Path purpose | Acceptance method |
| --- | --- |
| Guide generation only | The path controls generation. The distance between the result and the path is not checked |
| Check key points | Only the specified frames are checked. Even if the start and end pass, intermediate frames may still deviate from the route |
| Check along the polyline frame by frame | Linearly interpolate in time between adjacent key points and compare the horizontal root position frame by frame |

Audition results show the number of frames actually measured and the peak horizontal deviation. If the limit is exceeded, the tolerance is also shown. Click a peak with a bound record to jump to the source frame. If the clip is too short, a valid measurement may not be possible. The interface then states that evidence is missing and does not record the deviation as zero.

When you need precise control over timing, pass `rootPath` in the advanced parameters, using 2–64 `{frame,x,z}` sample points in increasing frame order. Providing `pathToleranceMetres` enables acceptance. `pathMode` defaults to `keys` and can also be set to `linear`. The independent parameter `criteria.trajectoryXZ` can specify 1–64 `points`, a `mode` and a metric tolerance `toleranceMetres`. For example, to constrain only one footfall, enter just one key point. All frames must fall within the selected duration. When the same path is configured in multiple places, the coordinates, timing, mode and tolerance must match.

The loop threshold requires loop displacement to be selected first. Run preflight again after changing any parameter. If the budget is insufficient, the number of candidates that can be generated is shown. With a generation budget of 0, you can still plan a CPU audition of existing inventory, provided there are matches and the audition count is sufficient.

The carried object is represented by an axis-aligned bounding box. Enter the three full edge lengths in `sizeMetres` for X, Y and Z. Each axis must be greater than 0 and at most 10 meters. `anchor` can be the midpoint between both wrists (`both-hands`), the left wrist (`left-hand`) or the right wrist (`right-hand`). `offsetMetres` is the offset of the bounding box center from the anchor, with a maximum of ±10 meters per axis. Give 1–24 static obstacles in `obstacles`, entering `boxMin` and `boxMax` for each. Use `startFrame` and `endFrame` to limit the measurement range. This item only estimates penetration caused by wrist translation and frame interpolation. Object rotation, finger grip and the actual mesh still need separate checks.

When preflight provides an actionable next step, you can click **Ask AI to review**. The interface appends the preflight ID and review instructions to the existing input. It does not send automatically, and does not attach tags, file paths or raw JSON. An unexecuted plan can be read back by ID in the current thread for 15 minutes. Progress is retained after the first submission with granted access. If the draft has expired, run preflight again. If there is a conflict or the budget is exhausted, adjust the requirements first and then decide whether to continue.

### Action set

1. Open **New motion → Action set**. Idle, walk, run, sudden stop, and turn are selected by default. Sudden stop defaults to 2.5 seconds; the others default to 2 seconds each. Add or remove jump, slide, and other motions. Minimum 2 items, maximum 7 items. Enter 1–10 seconds for each item; decimals are allowed. It rounds down at 30 frames per second and shows the actual frame count beside it.
2. Select the same skeleton and usage plan. **Reuse first** plans to audition existing clips first and allows gaps to be filled during later authorization. **Existing clips only** sets generation batches, new candidates, and the frame-step limit all to 0. To apply stricter limits, expand **Budget limits**. Use **Reset to 5 game actions** to reset the selected motions and seconds; the manually entered budget is retained.
3. Click **Run preflight** to view inventory coverage, each item's status, and suggestions. This only reads records. To verify further, optionally select **Ask AI to review** and check the draft before sending. Actual audition or generation still requires separate authorization.
4. After receiving the results, use **Look up ID**. **Awaiting set match** means the item has been verified while other items are still being verified. Set matching first covers as many motions as possible, then considers score. The same master motion can be assigned to only one item. After **Shortlisted for review**, select **View clip** to check the corresponding master motion, or select **Trial record** to check the raw evidence. If the set pauses because the budget is insufficient, motions already shortlisted can still be viewed.

| Plan | Generation limit | CPU audition limit | Preview, repair, and import |
| --- | --- | --- | --- |
| Reuse first | 1 batch, 1 clip per gap, max 7 clips | 1 for an existing clip and 1 for a new clip per item, max 14 | Separate confirmation |
| Existing clips only | 0 batches, 0 new candidates, 0 frame steps | 1 existing clip per item, max 7 | Separate confirmation |

The **5 game actions** preset totals 315 frames, at 24 steps per frame. Filling all gaps requires 7560 frame steps; if only sudden stop and turn are missing, it requires (75 + 60) × 24 = 3240 frame steps. Gap-filling effort is the sum of each gap's frame count. If the budget is insufficient to fill and verify all gaps, the set pauses and still shows the theoretical effort. Only the used amount in **Used / limit** represents registered task cost. Motions lacking reliable measurements need follow-up checks; regeneration is not the default solution.

The preflight of an action set checks at most 40 inventory records, deduplicates by same skeleton, same frame count, and verifiable master motion digest, and includes at most 12 records. When the inventory is large, it indicates that only part is covered. Each item becomes a separate clip; there is no automatic joining, transition, version selection, or writing to the editor. To specify a single existing clip, style reference, path, prop, scene, or joint limit, use **Single clip**. Closing the window clears the current entries.

### Sequence

To make a character change from idle to walking, running, stopping sharply, and turning in one shot, select **New motion → Sequence → 5 game actions**. **Dialogue** provides combinations of waving, pointing, and lowering the hand. **Custom** starts with two 1-second generic motions. Switching presets in the current window preserves each preset's phase edits.

1. Select **Reuse first** or **Existing clips only**. Existing clips match by whole clip; frame count and skeleton must match. Expand **Whole clips, skeleton and transitions** to specify the current master motion or comparison A, or search by category and tag. Candidates still need an audition. With Existing clips only, the generation, repair, and new preview budgets are all 0.
2. Select the motion, duration, and gesture for each phase. Motions can repeat. There must be at least 2 phases and at most 8. Each phase is 1–10 seconds, rounded down separately at 30 fps, for a total of at most 900 frames. Gestures can specify the left or right hand; head raise needs no hand side. Click **Add phase** to add a motion. Click **…** on that phase to move or remove it, or to set lower and upper limits for average speed and estimated footfall count. Leave blank for no limit; entering 0 has actual acceptance meaning.
3. The top shows total frames and budget in real time. The default transition is 5 frames, configurable from 1–29 frames, and is used only to guide generation. The **5 game actions** preset totals 315 frames at 30 fps; for one candidate, 24 steps require 7560 frame-steps. By default, up to 3 auditions, 1 generation batch, 1 repair, and 1 preview are allowed. Each preview covers at most 240 frames; viewing all 315 frames requires at least 2 previews. You can adjust manually in **Budget limits**; the new preview limit is 4. Each round allows at most 8 candidates, and the product of the candidate count and phase count must not exceed 24.
4. Click **Run preflight**. This only reads project records. If the conditions cannot all be met, click the adjustment button in the prompt to return to the error location, for example **Adjust phase 2**. After selecting a whole clip available for audition, click a phase's source frame range to locate it. **Ask AI to review** only places the preflight ID in the input field. Check it and send it yourself. Auditions, generation, local edits, previews, version selection, and editor import all require separate confirmation.
5. Use **Look up ID** to view later records. Expand **Checks and issues** in an audition record to view the evidence for each phase. Hard metrics, motion features, and gestures are evaluated separately. Even if the hard metrics pass, a clear conflict in a phase's motion or gesture will block a recommendation. If a motion is too short, phases not fully covered will indicate insufficient evidence.

**One step** is used only for a single phase of a **Sequence** and fixes exactly one footfall. The audition separately determines whether the character can transition from double support to one foot stepping out and then land back stably. The result marks the left or right foot, lift-off and landing frames, lift height, step distance, and support-foot drift. Click a frame number to return to the same original clip. This check is suitable for approximately level ground; check the forward direction separately. If a pause at the foot-lift peak may be miscounted as support, the interface retains the measured count and prompts a frame-by-frame review. For continuous walking, select **Walk**. The legacy "Walk with one footfall" condition is still read under the old rules.

**Issue locator** Click a gesture peak, footfall frame, or path deviation to return to the corresponding source frame in the bound master motion. Estimated footfalls list at most the first 12 events; the full count is shown separately. New phase checks use support data on both sides of the boundary and assign a footfall to the phase by its first footfall frame. Old records count only identifiable events within the phase. Missing reliable support is not shown as 0. Hand distance is normalized by the same-side arm length; the upward component of the wrist axis at the peak frame ranges from −1 to 1; head-raise angle is measured relative to the torso. Manually review hand shape, palm orientation, line of sight, actual contact, and cross-phase continuity.

**Cross-phase conditions** You can enter ground height in **Whole clips, skeleton and transitions**. To check cross-phase contact, obstacle avoidance, or targets, use **Full-clip checks (optional JSON)**. `limits`, `scene`, `space`, `targets`, and `biomechanics` are allowed here. For example, frames 22–35 of Custom span two phases; set `startFrame` to 22 and `endFrame` to 36. This also meets the requirement when a check within only one phase cannot prove cross-phase continuity.

**Preview gaps** Long clips show verified file coverage and uncovered source frames. For example, if 240 of 315 frames already have previews, source frames 240–314 are still missing. When the budget is used up, first check existing receipts and gaps. Even when preview files cover the whole clip, actual viewing is still required to confirm.

**Optional JSON** Required only when setting trajectories, space, and similar conditions. Phases allow `criteria`, `limits`, `targets`, `scene`, and `space`. Frame numbers always start at frame 0 of the whole clip; the window end frame is excluded. For example, the second phase of Custom is frames 30–59. Entering the example below in that phase can require frame 30 to be within 0.8 meters of the horizontal origin. After changing duration or order, recheck the frame numbers. The system rejects any point or window outside its phase.

```json
{"criteria":{"trajectoryXZ":{"mode":"keys","points":[{"frame":30,"x":0,"z":0}],"toleranceMetres":0.8}}}
```

### Six-point foot check

Check whether the ankles, toe bases, and toe tips of both feet are below the specified ground. First select the `somaskel77` skeleton with all six points, then enter **Ground height (m)** and **Penetration limit (mm)**. If depth is not entered, this limit is not enabled. Entering 0 means penetration is not allowed. Use the measured project value for ground height; do not use a default zero in place of an unknown height.

- Set a single clip in **Six-point foot check**. Set an action set in **Budget and foot check → Six-point foot check**. Each entry is evaluated independently.
- For a **Sequence**, enter ground height in whole-clip settings; the whole-clip depth limit is optional. Expanding a phase also lets you specify a limit for that phase. When both are entered, they are checked separately. For example, the whole clip allows 10 mm, while One step requires 0 mm.
- Advanced conditions use `criteria.maxSixPointPenetrationMetres`, in meters, range 0 to 10. If both the numeric field and JSON are used within the same range, the values must match after conversion. A phase's ground height always comes from the whole clip.

In standalone analysis or audition results, expand the six-point data to view the lowest Y coordinate, the corresponding foot position, and the first source frame where it occurs. When there is a verified master motion, click that frame to locate it. If ground is not provided, only the lowest point is shown; with only four points, six-point penetration cannot be determined. A depth greater than zero must still be judged against the allowed value. The six bone points cannot cover shoe-sole meshes, slopes, or complex terrain; verify in the target scene.

### Local edits

**Fix the source clip first**. In the motion library, select a verified 30 fps primary human motion, expand the range selection, enter the first and last frames, and click **Change its speed**. Both the first and last frames are included. You can also select the current candidate in **Single clip**, or specify a full clip with the same skeleton and frame count in **Sequence**. For more than 300 frames, use Sequence. Estimated poses, editor import results, and rollback copies from timing adjustments cannot be used as edit sources. Edits use the full original clip and absolute frame numbers; the selected range only limits the window allowed to change.

1. Expand **Local edits** and confirm the source and digest. Off by default. Manual adjustments and stop estimation both support 22, 30, and 77 joint human skeletons and require the source clip ground height. Existing ground conditions are brought in automatically. When adjusting timing, remove the style reference and automatic foot locking; they can be retained only when the path has an acceptance tolerance.
2. **Estimate a stop adjustment** applies to sequences of no more than 600 frames. Available when there is exactly one stop and motion follows it. The window is at most 240 frames and must cover the entire stop segment and leave at least one extra frame after it. Enter the maximum allowed root bone offset, greater than 0 and no more than 1 meter. Preflight is read-only. A later separate authorization covers one audition, comparing at most 6 timing curves, with generation and repair budgets both 0.
3. In **Look up ID** or **Jobs**, compare end speed, deceleration ratio, stop timing point, and root bone offset. The suggestion does not change the source clip, eligibility, or audition conclusion. If you look up in the same window and the original form, source clip, and Preflight ID still match exactly, click **Load keys for a new preflight** to fill only the manual edit area. Otherwise, view the timing points in the suggestion, check them, and rebuild manually.
4. **Set timing keys** requires a window of at least 5 frames. Add 1–16 points between the two ends. Output frames must be strictly increasing integers; corresponding source frames can be fractional, can repeat, but cannot go backward. For example, output frame 40 reading source frame 40.5 slightly advances the motion. The first and last frames are fixed, and the curve's rate between adjacent frames must also stay within 0–2x.
5. Local edits have a separate budget. After confirming **Run preflight**, you must separately authorize the actual operation, and the current engine must support it. Manual timing adjustment uses at most one repair and one full-clip recheck, with zero generation. These conditions and the old suggestion use their own IDs. Check the "source → estimate" comparison in **Local timing result** to confirm whether it was actually applied. If the estimate worsens metrics such as foot sliding or ground clipping, or evidence is insufficient, the output keeps the original motion. Rollback copies can be saved separately and viewed; no entry is provided for selecting, locally re-editing, or adding to the track.

**Redo a body region** is suitable when changing the performance of only one body region. Select a 22 or 77 joint source clip, choose **Redo a body region** in **Local edits**, and specify a 30–300 frame window, body region, intensity from 0.01–1, and transition frame counts at both ends. Each end's transition is at least 2 frames and no more than 120 frames or half the window. Enter one line of English description, at most 420 characters. After selecting the body region, you can click **Use an English example** and edit it yourself.

- The budget covers only 1 window generation, 1 candidate, and 1 full-clip recheck. For example, frames 246–293 of a 300-frame source clip total 48 frames, at 24 steps per frame, estimated at only 1152 frame-steps. The remaining 252 frames are retained. Failure does not automatically expand to full-clip generation. From **Body edit result**, you can return to the corresponding segment and check unselected joints, transitions, and contact.
- Preflight records only the description digest. By default, **Ask AI to review** includes only the ID; later you must manually provide the exact same English description. If you want to include the original text as well, expand **Review the English description before attaching** in the just-completed preflight, confirm the content, and click **Attach this description to the draft**. Content already in the input box is retained; the draft is not sent automatically. After changing conditions, run preflight again. The original text cannot be restored when switching preflight mode, leaving the form, or looking up by ID.

### Look up ID

In the results, expand **Preflight ID** and select the 64-character ID to copy. Return to the original project and original thread, open **New motion → Look up ID**, check or paste the ID, and click **Check progress**. The ID you just looked up is filled in automatically. This action does not resubmit the job or reset the budget. Only an unsubmitted plan with an executable next step is held for 15 minutes. After the first authorized submission, progress is retained; an unsubmitted plan that has expired requires a new preflight.

A plan created by the agent using `showAll` shows **All versions**, with check results and preview coverage for each version. Versions marked **Draft** did not pass checks or conflict with the required motion and are for comparison only. When motion cues are insufficient or conflict, the reason is shown next to it. **Preview not delivered** means this version's review failed or was canceled; other versions can still be opened. **Custom text** next to a stage means that segment was generated with text guidance; the interface does not show the original text and cannot prove that the motion matches the text.

### Combine usage across preflights

In a result that can be looked up, expand **Combine usage across preflights**. The current Preflight ID is already included. To compare the original plan and revisions, select preflights viewed in this window, or paste one ID from the same thread per line. At most 12 after deduplication. Records are read only after clicking **Calculate usage**; this does not submit motion jobs, send drafts, or consume new generation quota. Invalid or other-thread IDs must be removed first; modify the list before calculating.

- **Reserved frame-steps** come from budget reservations for submitted jobs. Unsubmitted preflights show only zero jobs. Failed, canceled, or pending-confirmation jobs may still occupy quota. Model provider conversation Tokens cannot be attributed by these IDs; the panel does not estimate cost.
- **Summed engine time** sums only jobs with existing timings and is not the same as time a person waits. Missing timings are indicated separately. Expand **Engine timings** to view cumulative values and record counts for each stage; stages may overlap.
- **Technical pass**, **Cues match**, and recommendation are each deduplicated by source clip content digest, and each counts the number of source clips that met it at least once. When the same motion is re-evaluated under multiple conditions, the combined results cannot replace acceptance under the current requirements, and manual review is still required. **Generated results and average frame-steps** is calculated only for generated primary motions within the combined range; for each, average frame-steps is total reserved frame-steps divided by the corresponding deduplicated pass count. Shows a dash when no primary motion meets the conditions.

## Review and frame selection

1. Select the motion to check in the **Library**. The start and end support are inferred from the motion data. Without measurement results, do not use this to judge whether the character is standing stably.
2. Each candidate corresponds to one primary motion. Cards show the source, motion checks, and preview coverage separately. When a batch does not reach the target, only retained qualified items are shown, and the count shortfall is stated. If the primary motion is qualified but preview generation fails, the interface separately prompts to review again. You can keep this primary motion and request an independent preview generation. Recovery records with only the primary motion verified are also marked separately.
3. When you click **Load local preview**, the server checks the binding relationships and files in the current project, and the browser verifies the SHA-256 of the returned content before decoding. When a candidate has no bound video, you can draft a review request. A 15-point reference can only be used to check approximate motion. **Frame aligned** means preview frames and source frames correspond one to one.
4. **Compare this** one motion, then select another for A/B comparison. The list and details mark A, B, and the short job ID. Only two previews that have the same frame rate, are frame aligned, and have a common coverage interval can play in sync. Pausing positions both videos at the same source frame. You can enter a frame number in the common interval, click **Jump to frame**, then use **−1** and **+1** to check frame by frame. Frame numbers here start at 0; the animation software frame numbers in the video image may start at 1. When there is no overlapping interval, you can still compare measurement values. Semantic scores for different jobs may come from different prompts. Click **Use A** or **Use B** to return to the delivery and version operations for the corresponding primary motion. The selected version of the track remains unchanged at this point.
5. In **Change only a part**, enter the first and last frames, or click a seam peak to select an adjacent frame pair. Interface frame numbers start at 0, and both the first and last frames are included. The end frame passed to the tool is not included in the selection. For example, if the interface selects frames 16–17, the request uses `[16, 18)`. In an aligned preview, click **Remember this frame** to also take it to the timeline of the same motion.
6. In motion checks, view contact drift, penetration, root bone displacement, and joint rotation. Consecutive frame pairs and the total of per-channel frame pairs are two different counts. Support coverage and the longest consecutive support frame count are used to judge the evidence range. When no support is detected, sliding cannot be evaluated; when consecutive samples are sparse, use measured values only for localization. Expand the selection to jump to the primary motion's drift interval, contact path, or rotation peak. Independent analysis covers only the source frame range in the record and the specified checks; intervals marked as problematic can be located directly. Loop records distinguish the cycle from the closing keyframe at the end, and repair records distinguish repair attempts from final delivered values.
7. Expand **Job timing** to view stages such as queue, inference, analysis, preview, and export. Time is counted for the whole job, and stages may overlap. Time to first available preview is listed separately and is not shown when data is missing.
8. During batch generation with multiple prompts, motion details show the current candidate's position in the batch. **Jobs** also lists the frame count for each item, model loads, and reuse count.

## Check joints, support, and space

Check buttons below the candidate title take you to the corresponding evidence. Independent analysis marks the source frame interval; check results for a local interval apply only to that motion segment. **Joints and support** shows hard limits, evidence gaps, and soft preference hints separately. When there is a hard limit exceeded or a result cannot be determined, check the problem frames first. Preference scores are only used to assist motion selection and are separate from prompt semantic scores. Preference rankings within the same batch are not shown across different prompts.

When complete joint analysis is available, you can switch joint measurement items. The front-view diagram marks the checked body part; see the preview for the actual pose. Click the minimum or maximum angle to jump to the corresponding frame; angular velocity and inter-frame change locate to the adjacent two frames; reversal and angular acceleration locate to three frames in total, before and after. When the twist angle crosses ±180°, the interface retains the continuous angle span. When the sequence is complete, the support color band is arranged by frame; selecting an interval locates it in the source motion. When only proportions are available, the band shows proportions. When support samples are insufficient, do not infer whether the foot is stable.

**Spatial checks** approximate the body with finite-radius bone segments and check whether specified parts enter an obstacle, cross a boundary, or exceed the reachable range. Obstacle avoidance uses linear interpolation of joint positions. Inter-frame penetration, undeterminable inter-frame intervals, and missing sample frames are counted separately. An interpolation peak marks which two frames it lies between and selects those two frames. Reachability measures only the geometric distance in the current pose; for actual contact, check the scene constraints. The character mesh, clothing, other props, and geometry not provided still need to be verified in the target scene.

A/B comparison can jump synchronously directly from the prompts of the two motions. All source frames involved in the requirement must fall within the common preview range; multi-frame issues start from the first frame. For other prompts, open the candidates separately to view them. **Jobs → Motion audition** retains the original input ID, the number available for review, and the check issues for each item. You can jump back to the original motion only when the source, reference, and file digest match. Candidates prioritized for review still require review; an audition does not automatically set the track version.

In an audition record, expand **Checks and issues** to view the measured values and limits that did not pass. If the peak of hand spacing error or carried object penetration occurs between two source frames, clicking to locate selects the two adjacent frames. When the binding source cannot be determined, only measurement results are shown.

When a style reference is used, pose, motion change, tempo, phase, and support are shown as separate items. The percentage by which the tempo is early or late is based on the normalized clip duration. When both preference score and reference score are available, the combined preference is weighted at 65% and 35%. When only the reference score is available, you can sort by reference score. When the reference motion is static or evidence is insufficient, keep the original preference ranking. A motion that fails a hard check is not selected because of style similarity.

For idle, walk, run, stop, turn, jump, and foot sliding, you can also view **Motion measurements**. When hard-check conclusions are the same, refer to motion features first, then compare style. An audition with reviewable items can also show **No recommendation**; for example, all qualifying motions continue moving at the end of the clip, which conflicts with the stop target. The first, middle, and last segment speeds each use a 20% time window. Motion cues can only assist judgment; performance semantics and tempo still require review to confirm.

## Check after character import

Open **Jobs → Editor import**. When the Godot character has frame-by-frame readback, **Character motion comparison** shows the checked frame count, contact frames, continuous contact segments and character deviation. The source motion is already scaled to the character's leg length. Wrists and ankles are compared by position relative to the hips, so different body proportions can also cause differences. P95 means 95% of measurements do not exceed that value. Native readback error separately compares engine bone positions with planned positions.

Contact is estimated from the source motion's contact channels, and height differences use the character's rest pose as the baseline. When continuous contact is missing or in-place playback is used, no foot drift values are given. The drift peaks of the source motion and the character may come from different contact segments. Expand **Peak frames and contact interval** to open the master whose binding has been verified, jump to the peak frame or select the entire contact segment. Playback here is the corresponding source clip; mesh contact with the ground still needs to be checked on the actual character.

If foot locking was explicitly enabled for character import, the verification record distinguishes applied, skipped and rejected. Only when native readback confirms an improvement does the interface compare planned drift before correction with character drift after readback, and give the adjustment range and magnitude. When not enabled, this result is not shown. Viewing the record in the workbench does not modify the character or start import again.

If Godot character loop correction has been separately licensed locally and native readback is available, expand **Character loop seam** to view the reasons for fine-tuning, skipping or not adopting. When measurable, also list the loop period, seam angular velocity difference and readback boundary angle error. 0.05°/s is the threshold for this technical check; it cannot be used to judge how visible it is to the naked eye or how natural the motion is. This panel only shows existing results.

## Check scene constraints

In motion details or standalone analysis, expand **Scene constraints** and inspect, one by one, joints, contact or avoidance targets, tolerances, check range, over-limit count and missing frame count. Click a contact error, penetration peak or floating peak to locate the corresponding source frame. When there is no matching preview, the interface still retains the selected source frame range. When the check window extends beyond the asset range or has no valid samples, the interface shows insufficient evidence.

Between-frame penetration or exceeding the reachable range may occur between two qualified sample points. When interpolation records are present, the interface lists between-frame counts separately and shows the proportion of peaks located between adjacent frames. Clicking such a result selects the source frames on both sides. Old records without interpolation information are still displayed by original sample frames.

If scene correction was requested, check the affected frame count, maximum correction displacement and measurements before and after correction. A motion with correction applied may still exceed tolerance, and task completion does not prove that all constraints are satisfied. The check covers only the specified joints, target points or bounding boxes and their frame ranges. Final poses and full-body collision still need to be reviewed in the actual scene.

## Get the master

In candidate details, click **Save motion file**. Only this current master undergoes project permission, file size and SHA-256 verification. The file limit is 128 MiB. After you see the browser save prompt, confirm the result in the downloads list; the file name contains the short task ID and candidate ID. Saving the master does not save other candidates, transcode packages, review videos or editor projects. **Masters only** means attached files are still pending verification; task records and the comparison page retain this qualification.

If you cannot save, click **Copy reference** to get the master's project reference, or click **Ask AI to use it in a project** to have the agent check the original task and deliverable formats. When the clipboard is unavailable, the interface selects the reference for manual copying. The **Draft** buttons for delivery, segment selection, loops, analysis, reconstruction and project verification append the request to the current input field, preserve existing text and wait for the user to check and send. They do not concatenate manifest content, asset text or file paths into the prompt.

## Versions, subtitles and motion alignment

In **Put on the timeline**, enter a track name, for example `walk`, then **Check**, then **Put it there**. A new track starts from the full master. If this motion is already selected on that track, you can directly **Open timeline**, or use **Use another timeline** to get a suggested name and check again. To copy subtitle layers and markers together, use the track manifest below. Replacing an old version preserves and re-verifies the layers. A linked preview or a master placed more than once may require an explicit change to the entire timeline. If someone else has updated the track, open the current version again. Historical versions can be viewed read-only.

After selecting the current frame in the preview, click **Align on timeline**. If there is only one matching main track, it opens directly. Otherwise, choose a track yourself, or return to the motion library and save a version first. In **Timeline**, you can narrow the window in millisecond steps and locate seams or events. The time window is an interval that does not include the endpoint. Event markers belong to this revision; even when they carry no asset, they occupy a layer number.

1. Registered SRT, WebVTT, transcripts, audio and video can be selected from **Add subtitles, transcripts or media**. When there is no asset, first register through the agent using managed `file_read`, and obtain transcription authorization if needed. Unknown duration must be entered manually; the interface retains its declared source.
2. Open **Timed cues** in the subtitle, transcript or audio layer with a sound activity estimate and click **Align motion** beside the cue edge. Select the boundary, source frame, layer to move and offset. By default, reuse the same motion source frame explicitly selected just now; reuse it only when both the file digest and reference match. Otherwise, suggest a source frame by time.
3. **Preview alignment** gives the original and target start points of the layer to move. For example, source frame number 1 of a 30 fps motion is at about 33 milliseconds; if the motion starts at source frame 0 and timeline 0, the subtitle start is 600 milliseconds, the offset is 0, and the motion layer needs to move later by 567 milliseconds. The calculation rounds once from the original frame time.
4. Check the affected layers, then save as a new version. Changing the frame or offset clears the previous confirmation. When dependencies would move with it, an explicit edit is required. Subtitles use original timecodes; narrowing the window does not change the original boundaries. ASR provides only the time ranges of decoded blocks and does not support inferring word-level timing from them.

### Multi-point sync

1. In the **Timed cues** of the same subtitle, transcript, or WAV layer, click **Align motion**. Select **Move motion**, fill in the source frame, boundary, and offset, and click **Add to multi-point sync**. Then select another boundary and add another source frame. The same source frame in the same layer can be used only once. You can collect 2–24 points from one or more motion layers. Unsaved points are kept only in the current version and time window.
2. **Allowed error** defaults to 0 and is at most 1000 ms. Each motion layer is translated only as a whole; speed stays unchanged. To move subtitles or audio alone, continue to use **Preview alignment**.
3. When several points in the same layer cannot be satisfied at the same time, click **Inspect conflicts**. Each conflicting layer lists all pending points, expected times, and deviations, including points still within range. If the preview finds existing manual alignment or dependencies that need protection, it also shows the error from keeping the current position and the lowest error achievable with free translation. Free translation must still satisfy the timeline start and end range.
4. Click **Adjust point** to change the source frame or offset, then click **Update pending point** and preview again. Inspecting conflicts and updating pending points neither move tracks, relax the allowed error, nor overwrite existing manual alignment. To change the layer or boundary, remove the original point and add it again.
5. Click **Preview multi-point sync** to view each layer's start change and maximum error, and expand **Inspect timing for each point** to view each motion frame and cue boundary. Error equals the frame time after the move minus the boundary time and offset. A positive value means late; a negative value means early. After you confirm and publish, a new version is generated, existing events are kept, and the change can be undone. In read-only mode, you can draft a review request.

For example, align frames 1 and 12 at 30 fps to 600 and 1000 ms. After a whole-layer move of 583 ms, the two errors are +16 and −17 ms. If frames 1 and 13 are used instead, after a whole-layer move of 567 ms, both errors are 0.

## Plan a sequence from timed cues

When you want to plan new motion from dialogue or sound, expand **Plan a sequence from timed cues** on the timeline of the current version. This entry only prepares a preflight draft. To add events to the current track, use **Plan motion and events from speech** or **Plan motion and events from sound**, described below.

1. Select a subtitle, transcript block, or audio layer with measured sound activity and timecodes. Only cue numbers and times are used; lines are not read to guess motion. Transcript blocks and sound activity cannot determine the speaker, word-level timing, or intent.
2. For each beat, select a cue start or end and specify a motion. The available motions are left- or right-hand stop signal, wave, point, lower hand, raise head, One step, and pause. Offset is in milliseconds; a negative value means earlier and a positive value means later, with a range of −60000 to 60000. You can select 2–8 beats, each 1–10 seconds, up to 30 seconds for the whole clip. Each layer shows at most 32 cues in the current window. To use other boundaries, adjust the time window.
3. The shot starts by default at the first beat's target time and ends at the last valid cue of that layer. Expand **Shot timing (optional)** to specify project times. Starting earlier adds an idle segment, which also counts toward the segment count and duration. Click **Preview sequence** to check each beat's target time, frame range, and error. Times are calculated on the project clock; the shot's first frame starts at 0 and is rounded at 30 fps. If times are out of order, out of range, or durations do not meet the requirements, use **Adjust timing** to return to the relevant controls; the original input remains unchanged.
4. Click **Open in sequence editor** to open a separate **Timed cues** draft. **Existing clips only** is the default, with at most 1 audition. **View original timing** keeps the values from when the sequence was opened. After you change the shot duration or segmentation, re-check the rhythm.
5. Each **One step** cue requires exactly 1 measurable footfall. The draft also sets **Minimum steps in clip** and **Maximum steps in clip** to the number of step cues to avoid extra steps in unspecified cues. If there is other blocking, adjust or clear the whole-clip limits separately. After changing a cue's motion, re-check these two values. Stride length, direction, gesture semantics, and gaze still require manual review.
6. Click **Run preflight** to query the library; this does not start the engine or write to a track. Within the same project window, you can switch back to other shot presets; existing conditions and budgets are kept separately. Opening from the timeline again prompts **Replace timed cue draft**. After you close the project window, unsaved drafts are cleared.

For example, three cues are 0–1200, 1500–3300, and 4800–9000 ms. **Load 4-beat example** arranges right-hand stop signal, One step, lower right hand, and raise head in order. The second and third beats use the start and end of the 2nd cue, respectively. The four beats start at frames 0, 45, 99, and 144, for a total of 270 frames.

## Plan motion and events from speech

1. Add subtitles or a transcript with timecodes to the timeline of the current version. Set the window to the range to plan, and expand **Plan motion and events from speech**. By default, only adding events is suggested, keeping motion positions unchanged. Subtitles use their original timecodes. A transcript can only be located to decoded blocks.
2. Select the time source and pause threshold. The threshold can be set to 100–5000 ms; the default is 500 ms. To align, select **Add events and move motion** and specify the motion layer and source frame. If the selected preview frame comes from that motion, it is filled in automatically. Leave it empty to use the first valid source frame of that motion layer. That frame is aligned to the first complete available opening time in the window. If existing manual anchors or layer dependencies conflict with the move, you can keep positions and plan events only.
3. After changing parameters, click **Get suggestions** again. Click **Preview this plan** to compare the original motion position with the proposed adjusted position, and confirm the time, source cue, and pause length of each new event. Openings, pauses, and closings are inferred from time boundaries; the closing marker is 1 ms before the interval end. Gesture hints are at the midpoint of a complete cue of at least 100 ms. They are only rhythm markers; they cannot be used to infer word-level stress, emotion, or lip shapes, and they do not synthesize gesture animation.
4. Events with the same name and time are deduplicated. Media layers and events together can total at most 48 layers; when the limit is exceeded, the actual number of events that can be added is shown. After checking, click **Confirm and publish**. Only the new events and offsets listed in the preview are written in one new revision. The system recalculates suggestions and verifies the version, assets, and plan digest; if anything changes, preview again. A read-only thread can draft the same plan for the Agent to verify.
5. After publishing, you can **View version before plan**, or click **Undo this plan**; after verification, the original version is copied as the new current version. You can also read any available historical revision in the version bar, then explicitly choose to restore it. Restoring copies the whole version's master reference and layers and keeps all history in between. If the original assets cannot be verified, restore is unavailable.

For example, two subtitles are at 600–950 and 1200–1500 ms; the time difference is 250 ms. With the threshold set to 200 ms, each subtitle has an opening and a gesture hint, plus one pause and one closing, for 6 events in total. The 30 fps motion starts at frame 0. If frame 1 is aligned to the first line's start, the motion start moves to 567 ms.

## Plan motion and events from sound

1. In **Add subtitles, transcripts or media**, select a registered WAV and view **Estimated sound activity**, the number of sound segments and total duration. Local measurement supports regular WAV files of 0.1–120 seconds, 16-bit integer PCM, mono or stereo, sample rate 8–48 kHz, up to 24 MiB. If no usable sound activity is detected, you can still add an audio layer, but cannot use it for alignment. For other assets with no measured duration, you can specify the time manually.
2. Expand **Plan motion and events from sound**. If there are also subtitles or transcripts, in **Plan motion and events from sound or dialogue**, select the time source marked **Estimated sound activity**. By default, sound segments at least 500 milliseconds apart are separated. Sound start, gap, end and gesture hints estimated from segment midpoints can all be previewed first. For frame-by-frame alignment, view **Sound boundary**; you can move the motion layer or audio layer. The offset unit is milliseconds.
3. When the current window has no usable segments, first widen the time range. Sound segments come from volume changes. Music, background noise and recording quality all affect the result. Speakers or words cannot be identified. Check the timing and rhythm before publishing. Saved events appear on the `sound` event layer and can be undone, with history available. The exported selection records the respective digests of the audio and time data. Migration requires the same audio and time basis.

## Replacement and restoration

- **See what it affects** shows downstream jobs, tracks, items that need repair and items that may be reused in existing records. Reuse still requires verification of the original deliverables.
- In the A/B comparison, expand **Use B wherever A is used** and click **Estimate affected jobs**. The replacement direction is to replace A with B. Applicable primary motions must have the same frame count, joint count and 30 fps frame rate. When there are dependencies, check the track currently using A or enter a new track name, then confirm and save the plan. Existing selections and editor assets remain unchanged. Click **View saved plan** to inspect the job just saved directly by plan ID.
- **Updates** lists the dependencies and status of each job. Before continuing, first check submitted items by original job ID. Only operations that are ready are suitable to continue after approval. Editor import also requires grant access.
- **Jobs** distinguishes among import package only, project assets read back, action set replayed for checking, and pending verification. A single existing asset can draft a verify-only request through `verifyOnlyId` of `motion_editor_import`. Action set replay lists the number of checked frames, blends and error separately. Final look, collisions and character fit still require manual review in the target scene.

## Migrating a track selection

1. In **Timeline**, select a version with layers and click **Export timeline**. The browser downloads a JSON of at most 60 KiB. It contains file digests, version and layer times, and may contain Studio relative references. A review video can include a candidate number and master association. When the review layer is used alone, the master dependency takes part in verification, and the timeline does not add an extra motion layer. The selection does not carry media content, subtitle text, component permissions or credentials.
2. In the target project, open **Restore a timeline from a file** and select that JSON. The browser checks the format and checksum. The server matches only against records already registered in the current project. If assets are missing, register them first or re-verify the deliverables by the original job ID. If there are multiple matches, explicitly select a local reference before matching.
3. Check the target tracks. The interface suggests a track name with a `_copy` suffix by default. Selecting an existing track explicitly lists its current version before saving. On confirmation, the server checks every reference, layer and anchor again and creates a new version only on success. The selection checksum is used to detect content changes. If a file digest does not match, dependencies are incomplete or there is a version conflict, check the reason and verify again.

When the current thread lacks edit permission, saving a motion changes to drafting a request. After switching project, permission scope or exiting the window, the current page releases preview resources. If protected history cannot be read, first check the work data protection status and whether the component is switched on. Do not turn off security settings to view motions.

## Local verification

Run the following commands from the repository root.

```powershell
node --test dev-harness/unit/hyperlink-project.test.js dev-harness/unit/rlink-view.test.js dev-harness/unit/rlink-card-render.test.js dev-harness/unit/api-error-copy.test.js
node dev-harness/hyperlink-project.browser.e2e.js
```

The browser tests use a temporary workbench, browser profiles, and controlled responses, actually decode local H.264, and cover incorrect bindings, dual preview, version conflicts, read-only operations, migration ambiguities, Chinese and English, and narrow screens. You can set `RUYI_HYPERLINK_UI_EVIDENCE` to an absolute directory to save test screenshots.

There is also an optional browser test that uses a real HyperLink server and engine records. Prepare an independent test registration directory, one completed generation task with two candidates (only candidate 2 has been reviewed), and one compositing task that references that candidate. The tester sets the following three environment variables; the last two are 32-character lowercase hexadecimal task IDs. In the PowerShell example, `RUYI_HL_TEST_REGISTRY` should point to an authorized temporary registration directory containing `components/kimodo.json`.

```powershell
node dev-harness/live/hyperlink-project.browser.js "$env:RUYI_HL_TEST_REGISTRY" "$env:RUYI_HL_GENERATION_ID" "$env:RUYI_HL_COMPOSITION_ID"
```

To verify dual video, pass the independent review task ID for candidate 1 at the end of the command above. Both reviews must cover the test clip frame by frame at 30 fps from source frame 0. The test confirms that both videos play at the same time and that pause returns them to position, and checks the timestamps of the two frames that the browser actually submits for display after a seek.

The test reads existing engine tasks through the managed `kimodo_status`, and registers two synthetic subtitle tracks through `file_read` in a disposable workspace. The browser actually clicks visible buttons, downloads the NPZ for candidate 2 and verifies the SHA-256 of the file on disk, performs A/B selection, saves the plan, aligns subtitles, downloads and re-imports the manifest, and verifies the original track, restored track, and anchor points. On narrow screens, it additionally verifies saving to a new track, generating events from subtitles, and previewing displacement, and confirms that a publish can be undone and the previous version restored. All selections, plans, alignments, and downloads are completed inside the test directory. The test does not submit new tasks to the generation engine and does not depend on external model keys.

The dual-candidate test also separately verifies single-action and five-action ID read-back, zero generation in inventory mode, the quote to complete the set when there is no inventory, and the budget after changing the duration. To actually verify the full-set shortlist results, you can run the following optional test separately. Use a dedicated temporary registration directory and provide one completed five-action test batch (idle, walk, run, quick stop, turn; durations match the default presets). `--audition-five` runs 5 CPU auditions through managed tools in this test environment, with a generation limit of 0. The browser verifies navigation for each of the 5 main actions and the corresponding audition records one by one, then repeats the pre-check twice with **Existing clips only**, checking that IDs, each shortlist result, budget, task count, and tracks are unchanged.

```powershell
node dev-harness/live/hyperlink-set.browser.js $env:RUYI_HL_TEST_REGISTRY $env:RUYI_HL_FIVE_JOB --audition-five
```

You can also use the dual-candidate test generation task above to test audio activity in an independent temporary workspace. The following case registers one silent WAV, one WAV containing three sine-wave segments, and one synthetic subtitle track, and checks 9 preview events, publishing, undo, manual alignment, multi-point conflicts, and manifest migration. It then checks the 270-frame four-beat suggestion, 60-frame inventory pre-check, original draft, and zero generation budget. No microphone, transcription, or generation service is called at any point.

```powershell
node dev-harness/live/hyperlink-sound.browser.js $env:RUYI_HL_TEST_REGISTRY $env:RUYI_HL_GENERATION_ID
```

Using the same test source clip and its completed brake-stop trial, successful adjustment, and rollback receipt, you can independently check the time-point curve, quality differences, rollback copy protection, and positioning back to the source clip. The optional test below only queries existing jobs and does not submit new edits.

```powershell
node dev-harness/live/hyperlink-edits.browser.js $env:RUYI_HL_TEST_REGISTRY $env:RUYI_HL_SOURCE $env:RUYI_HL_ADVICE $env:RUYI_HL_APPLIED $env:RUYI_HL_REVERTED
```

If the source clip is no more than 300 frames, you can append the ID of one partial redo task for the same source clip at the end of the command. This mode additionally checks the redo window, model workload, that the description is not restored with the ID, explicit attachment to the draft, and preservation of the original input. No draft is sent at any point.
