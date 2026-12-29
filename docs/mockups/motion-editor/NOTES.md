# Motion editor sample — notes

## Choices

- `sample.html` contains all interface CSS and JavaScript. It requests `wave.js` and reads `window.WAVE`; the coordinator-supplied file is therefore required for the real take. A small generated pose is only a missing-data fallback.
- The real take is reduced to 21 joints (hips, spine, chest, neck, head, shoulders, arms, legs, ankles and toes), rounded to three decimals in the working model. Download starts from the original 77-joint data and replaces only those joints, so the other source joints survive.
- The figure uses projected, depth-sorted, shaded capsules. The oblique camera is 35° off the figure's front, with a closer lens, upper-left highlights, darker far limbs, a readable nose/eye, a soft contact shadow and a fading foot-level grid. No WebGL, library, font download or network request is used.
- Wrist and ankle drags use analytic two-bone IK. Elbows and knees turn the limb, or swivel around the fixed endpoints when pinned. Hips anchor the feet. The floor ring translates the skeleton on XZ.
- A click on a new part adds an undoable neutral key. Drag the dot in the camera plane, use the wheel for 2 cm depth steps, or pick a world axis or plane. X/Y/Z toggle constraints and Shift quarters drag and depth increments.
- Head, chest and shoulders use projected rotation rings with a minimum apparent width for picking. Elbows and knees have one bend arc. Both split panes use the same pose and their own projection.
- Edits are ordered delta records. Their lanes can overlap. Three seeded examples start together: right hand at frame 38 (`stretch`), head from frame 60 (`forward`), and whole body (`whole`). Each 28 px lane contains its own hill, arrow band or full band; the selected shape is stronger and owns the edge grips. Scope buttons sit beside 入 / 出 in the inspector.
- The inspector is titled by part. Head/chest/shoulders expose XYZ angle deltas, elbows/knees one bend angle, body X/Z translation, and the other supported parts XYZ translation. Undo/redo are in the transport; saving remains sticky and available with warnings.
- A release starts a single preview with 15 frames of lead-in/out and the pre-edit skeleton as a labelled, 46%-opacity blue ghost, then restores the edit frame. Saving keeps a previous-version snapshot for comparison and enables JSON download.
- Shelf thumbnails use separately posed neutral skeletons (including airborne bent-knee jump, sit, bow, opposing-arm run, kick, spin and handshake), not frames from the wave take. Cards have one date/version line, failure reason plus retry, and version dots only on hover/focus.

## Measures

- Stage: 500–700 px, viewport-responsive; the former large hill's space was returned to it. Inspector: 320 px, with 32 px field rows. Main gutters: 24 px (32 px at 1920). Rings: 8 px, selected 12 px, target 28 px. Lane tracks/shapes: 28 px high (32 px row pitch).
- Shelf grid: 5 columns at 1280, 6 at 1440, 7 at 1920; thumbnails remain 4:3.
- `#edit`, `#shelf`, `#edit&split` (key 5), `#edit&part=head` and `#edit&part=right-hand` route directly. Append `&dark` for dark mode.

## Doubts / limits

- Occlusion is a screen-space approximation. Elbow “twist” is a visual heuristic, not an anatomical rotation check; the real engine must replace both checks.
- Edge dragging maps the left edge to `whole` and the right edge to `forward`; this interpretation may need adjustment after animator testing.
- Multiple overlapping deltas are applied in creation order, not physically solved together.
- Strict Node syntax and DOM/canvas stub checks covered all 14 parts in single and split views. Browser rendering and native pointer capture remain unverified.
