# 164 · Open defects of the page

Date: 2026-12-25. Checked against `int/3.3` at `6c6efc9c6` (the merge after it, `d8d7bd5c2`, changes nothing on the page).

This is what is left of a list of 95 defects of the page (the web interface under `ruyi-workbench/app/public`, and the server code behind it) that was written on 24 December 2026; all but number 92 were in the published 3.2.0. Each point was compared with the present source and with the history of `int/3.3`, which contains 3.2.1. For all 95 the repair is in the source. Two of them still need a trial with a real device, and behind six of the small repairs there is a larger one that would remove the cause; these are listed below. The check was done by reading: no test and no browser was run for it. Security matters are outside the scope of this document; `SECURITY.md` says how to report them.

## How to read it

- **Numbers:** those of the first list, so there are gaps.
- **Places:** `js/` means `ruyi-workbench/app/public/js/`, `src/` means `ruyi-workbench/app/src/`. Functions are named instead of lines, because lines move.
- **Size:** S is up to about 15 lines, M up to about 60 lines or three files, L is more or needs a decision.
- **未核实** means: it could not be settled by reading.
- **Texts:** every changed text is needed in both languages, in `public/locales` and in `docs/i18n/locales`.

---

## Repaired, but not yet tried with a real device

### 47. Writing Chinese to a crew member is broken off again and again
未核实
- **Steps:** Running crew > 班组 > choose a member > type with an input method. With each report the candidate window closed and letters remained.
- **Place:** `js/workbench.js`, the box `wbSteerInput`
- **State:** Repaired in `0f8795d74`: the side panel is not rebuilt while the box is composing, but once afterwards.
- **Rest:** The history does not say that it was tried with a real input method. Type a longer sentence in Chinese while several reports arrive.
- **Size:** S (a trial)

### 94. If the microphone is unplugged during live recognition, the button keeps recording
未核实
- **Steps:** Live recognition, switch the headset off, go on speaking.
- **Place:** `js/composer-voice.js`, the listener for `ended` on the sound tracks
- **State:** Repaired in `a91864576`, and `de1c3404e` for the text: recording stops, the page says so, and what was said stays in the box.
- **Rest:** The history does not say that it was tried with a real device. Do it with a USB and with a Bluetooth headset.
- **Size:** S (a trial)

---

## Larger repairs behind the small ones

These are not new defects. The small repair stopped the harm; this would remove the cause.

| Behind | What | State today | Size |
|---|---|---|---|
| 4 | The server changes one provider by its id. The page never sends the whole list again. | **Partly done.** Five fields of one provider go to the server as `providerChange` (`src/06k-config-patch.js`). The welcome guide and saving the settings still send the whole list: the guide reads the newest one first, the settings merge theirs with the newest. | M |
| 17 | A list in which old chats with the steward can be opened | Open. The page says that the old chat is stored but cannot be opened in the app yet (`stewardShell.chat.newConversationDone`). | L |
| 26 | Limits for cost, turns and parallel threads that also hold without the steward | Open. With the steward off, `src/13n-steward-arbiter.js` lets every turn through; the settings disable the three fields and say why. | L |
| 48 | "以后所有线程都不再问我" really works for Claude Code and Kimi | Open. The box is now drawn only for tools whose rule can be kept, so it does not appear for the editing tools of Claude Code, for Kimi and for connectors. | L |
| 56 | A real comparison line by line | Open. `crudeLineDiff` in `js/artifact-changes.js` still takes everything between the first and the last difference as changed, and shows at most 400 lines of each side. The numbers are true now, and the page says how many lines are not shown. | M |
| 14, 32, 62, 75 | One place decides which open layer gets Esc and the focus | Open. The single cases are repaired, but Esc is still handled in about 15 files, each with its own rule. | L |

None of these holds up a release.

---

## 已修

1–95 are repaired in the source: all of 1–46, 48–93 and 95, and also 47 and 94 apart from the trial named above.
