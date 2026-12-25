# 166 · Open defects of the finished lines, the motion engine, the toolbox and the documents

Date: 2026-12-25. Checked against `int/3.3` at `6c6efc9c6`, the motion engine at `release/2.3.2` `b884e88`, and the toolbox at `claude/toolbox-0.1.4` `a3a46c7` (the published component manager is 0.1.3, `bd61c56`).

This is what is left of a list of defects that was written on 24 December 2026 about the branches that were finished for 3.3, engine 2.2.0, component manager 0.1.1 and the documents of 3.2.1 and 3.3. Each point was compared with the present source and with the history of the three repositories. Nearly all of them are repaired; the points below are still open, and the ids of the repaired ones stand at the end. The check was done by reading: no test, browser, editor or model was run for it. Security matters are outside the scope of this document; `SECURITY.md` says how to report them.

## How to read it

- The ids are those of the first list, so there are gaps.
- "Rest" means: the main part is repaired, and this is what remains of it.
- 未核实 means: it could not be settled by reading.
- Texts that people see must be changed in both languages where both exist.

## Overview

| Part | State | Open |
|---|---|---|
| 1. live | merged into `int/3.3` | none |
| 2. dead-page | merged into `int/3.3` | none |
| 3. motion-v | merged into `int/3.3` | none |
| 4. unread | merged, also in 3.2.1 | U2 (rest, a known limit) |
| 5. mcp-questions | in `int/3.3` | none |
| 6. reader, aloud, tables | in `int/3.3` | none |
| 7. engine | repaired on the branches of 2.3, not published yet | E4 (rest, 未核实) |
| 8. toolbox | published in component manager 0.1.2 and 0.1.3 | none |
| 9. documents | in `int/3.3` | M1 and M7 (rest, one picture), M6 (rest) |

None of the open points holds up a release.

---

## 4. unread

### U2 (rest). In threads imported before 3.2.1, one number can stand for two sentences · minor · known limit

- **Place:** `ruyi-workbench/app/src/02-session-store.js`, the search for `cutIndex` in the rewind; `importedTurns` in the same file.
- **What is repaired:** an imported thread goes on counting above the imported numbers, so taking back one new sentence no longer deletes the imported conversation.
- **What remains:** a thread that was imported before the repair keeps its old numbers. If an imported sentence and a new one have the same number, undo means the new one, also when somebody clicks the old one. That removes less than the dialog says, never more.
- **Repair, if wanted:** give the imported rows of such a thread new numbers once, when it is opened. Nobody has decided that it is worth it.

---

## 7. engine

### E4 (rest). Nobody has tried `source.fbx` in Unity · minor · 未核实

- **Place:** `kimodo/ASSETS.md` and `ASSETS_EN.md`, the section about Unity; the export is in `kimodo/bake.py`.
- **What is repaired:** the rest pose of `source.fbx` and `scene.fbx` is a T-pose with the feet on the floor. It was the first frame of the clip.
- **What remains:** the guide sends people with a Unity Humanoid character to this file, and says itself that the steps were never run in Unity. Whether the arms come out right there is not known.
- **To settle it:** import one short clip as Humanoid, map it by the table in the guide, and compare hands, feet and the way of the root with the preview.

---

## 9. documents

### M1 and M7 (rest). The picture of the permission question is older than the window · minor

- **Place:** `docs/screenshots/permission-approval.png`, shown in `README.md` 148 and `README_EN.md` 144.
- **What is repaired:** the window promises "✓ 此操作可一键撤销" only if the files of this very call can come back (M1), and the texts use the present names of the two boxes (M7).
- **What remains:** the picture is from September. Its boxes read 本次线程自动允许此工具 and 永久允许（记入配置）; on the screen they are now 这条线程里，这个操作不再问我 and 以后所有线程都不再问我. It also shows an installer being moved with the promise of an undo, which today depends on the size of the file (up to 5 MB).
- **Repair:** make the picture again with the present window and a small file, and keep the caption in line with it.

### M6 (rest). Two playbooks still say that moving or renaming files cannot be undone · minor

- **Place:** the last sentence of the prompt in `ruyi-workbench/resources/playbooks/batch-rename.json` (这是不可自动撤销的操作) and in `archive-by-content.json` (移动文件不可自动撤销).
- **Why:** both use `file_move`. Files up to 5 MB can be undone per round; larger ones stay where they were moved to. The user guides say so by now, the playbooks do not.
- **Repair:** "5 MB 以内的文件可以按轮撤销，更大的不行；先出对照表、等我同意再动手。" The table before the work and the wait for a yes stay as they are.

---

## Order

1. M6: two sentences, with the next change to the playbooks.
2. M1 and M7: with the next set of pictures for the READMEs.
3. E4: when somebody has Unity at hand; until then the note in the guide is true.
4. U2: only if somebody runs into it.

## Repaired

已修: L1–L6, D1, D2, V1–V5, U1, U3–U5, Q1–Q6, R1–R7, E1–E3, E5, T1–T9, M2–M5, M8–M15, M17, M18; of U2, E4, M1, M6 and M7 everything except the rest described above.

Already published: U1–U5 and most of the M points with 3.2.1, T1–T9 with component manager 0.1.2 and 0.1.3. Not published yet: L, D, V, Q and R (they come with 3.3), E2–E5 (`release/2.3.0`) and E1 (`release/2.3.2`).
