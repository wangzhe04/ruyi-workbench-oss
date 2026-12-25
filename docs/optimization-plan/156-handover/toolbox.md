# Handover: toolbox and its part in the workbench (2026-12-25, evening)

Written for somebody who knows nothing of the work so far. Two repositories:
- **toolbox**: `ruyi-toolbox`, optional components for the workbench (speech, scans) and the component manager.
- **workbench**: `ruyi-workbench-oss`, the program Ruyi itself.

**In one paragraph:** Ruyi 3.4 gets from here a searchable PDF, iPhone photos, pasted pictures that are read on the computer, better cuts in long recordings, and a rule that lets Ruyi copy a component's result into the user's folder. All of that is built, tested and read by independent readers. The package 0.1.4 is built and its first trials passed. Tables from scans did not pass and are not promised.

## 1. Branches in the toolbox repository

| Branch | Commit | State | What is missing |
|---|---|---|---|
| `claude/toolbox-0.1.4` | a3a46c7 | **goes out with 3.4.** Holds the next two and manager 0.1.4 | the trials in section 5, then a pull request |
| `claude/shim-quiet-cuts` | 00dfeb5 | finished, inside 0.1.4 | nothing |
| `claude/scan-heic` | 840fb3d | finished, inside 0.1.4 | nothing |
| `claude/guides-plain` | 0af0ffa | finished, on top of 0.1.4: the guides of the two speech components in plain words. Texts only | somebody should follow the steps for asr-shim once on a fresh computer. Merge it into 0.1.4 before publishing; the packages do not change |
| `claude/scan-tables-2` | 76ea8b8 | evaluation only: reader for tables with ruling lines | see section 4 |
| `claude/evaluation-3.4` | bfb8827 | scripts, page generators, truth files and results of everything measured, folder `evaluation/release-3.4`, on top of `claude/scan-tables-2` | nothing |

Older branches, all contained in the ones above or already published: `claude/scan-searchable-pdf`, `claude/scan-temporary`, `claude/tb-scans`, `claude/tb-tables`, `claude/scan-text`, `claude/toolbox-next`, `claude/toolbox-next-2`, `claude/toolbox-0.1.3`, `claude/asr-stream-chinese-path`, `claude/tb-next-d44ba5`. They can go. Published in one piece each: 0.1.2 (`claude/toolbox-next`) and the fix for folders with Chinese characters; the one commit of `claude/tb-tables` that was not published is in `claude/evaluation-3.4`.

`codex/motion-*` are not from this work. **Never push Motion code to this public repository; Motion lives in its own private one.**

## 2. Branches in the workbench repository

| Branch | Commit | State |
|---|---|---|
| `claude/w34-chat-pictures` | 8fd80327b, on d18541db5 | finished: pasted pictures are read by the component Scan text, and Ruyi says who read them |
| `claude/w34-scan-copy` | 95cf2f6fb, on d4424c3fc | finished: `file_copy` may take a delivered file of a component as its source |

- Both conflict with the main line only in counted numbers: `facts.json` and the number of unit suites in `README.md` and `README_EN.md`. Run `node dev-harness/facts-generate.js` and correct the two numbers. Then `node ruyi-workbench/app/build.js` and `node dev-harness/module-dependency-graph.js --write`.
- `claude/w33-scan`, `claude/w33-scan-offer` and `claude/w33-scan-words` are already in 3.3.
- One small thing to carry over by hand if `claude/w34-file-search` is merged: three places with hints about scans, listed in `toolbox-3.3-scan-in-the-workbench.md`.

**Texts for the pull requests and releases** (shared notes of the old computer, NOT in this repository): `toolbox-pr-shim-quiet-cuts.md`, `toolbox-pr-scan-text-020.md`, `w34-pr-chat-pictures.md`, `w34-pr-scan-copy.md`, `release-notes-scan-text-0.2.0.md`, `release-notes-asr-shim-0.2.5.md`. A text for the whole set 0.1.4 does not exist yet; take `release-notes-component-manager-0.1.3.md` as the model.

## 3. Next steps, in this order

1. **Set up the new computer** (section 6) and check out `claude/toolbox-0.1.4`.
2. **Merge `claude/guides-plain`** into it.
3. **Build the package** (section 5) and compare the digests.
4. **Do the trials** of section 5 that are still open.
5. **Write the release text** for 0.1.4 from the two component texts.
6. **Pull request, merge, tag `component-manager-v0.1.4`**, publish the archive with `SHA256SUMS.txt`. With or before workbench 3.4, not after: the new workbench reads pasted pictures with Scan text only from 0.2.0 on.
7. **Tables** only when real scans are there (section 4).

## 4. Tables from scans: not passed

Two blind tests on 60 pages that the programmer had not seen. Rows and columns were right in all 64 tables that were read, and none of 1,975 plain figures was wrong without a warning. But 8 of 4,980 cells were wrong without one, and the line was none. Details: `toolbox-tables-34.md`, and round 6 in `evaluation/document-parser/REPORT.md`.

**For a third round**
1. Get 20 to 30 real scans from the user first. They were asked for twice. Everything measured so far was drawn.
2. Mark every single stroke alone in a cell instead of deciding between a dash and "一".
3. Mark ink in a cell that was read as empty, and every cell that a stamp touches.
4. Have new pages drawn by somebody who does not work on the reader. **All three sets in the repository are known now and prove nothing any more.**
5. Freeze pages and code by digest, read once, report every test.

## 5. The package 0.1.4

**Built on 2026-12-25 from a3a46c7, twice, byte for byte the same:**

| File | SHA-256 |
|---|---|
| `RuyiToolbox-0.1.4-Windows-x64.zip` (76,290,153 bytes) | 6194fe84416400bbf2072b29aab910decdb437fdd8f0c0acec5d1fca96be2882 |
| `asr-shim-0.2.5.ruyi.zip` | a7ce9be9c7ecc86775e5b365b0e7f3bc06bcb45f756fe1f247ce51ab3fc810a8 |
| `asr-stream-0.2.3.ruyi.zip` | be53f4958542c1841a27d8c9cdf370d0b58e497acba538410a98c48440795079 |
| `audio-notes-0.1.3.ruyi.zip` | 37c6f42a9121394421e1c490f38328bc0b24edef126e182bb0d1efb30a389e3e |
| `scan-text-0.2.0.ruyi.zip` | a42319d28f3195117be51527ce71eb06aa1eb9dac789e74a22d53826ced7c885 |

**Build it again** (about a minute, Windows, Python 3.12, in the root of the checkout):

```powershell
python manager\pack.py asr-shim --out dist
python manager\pack.py asr-stream --out dist
python manager\pack.py audio-notes --out dist
python manager\pack.py scan-text --out dist
python manager\build.py --packages dist --out dist
```

The tools fetch what they need themselves: the Python packages from PyPI by the digests in each `requirements-win.txt`, Python 3.12.10 from python.org, and one list of characters from the publisher of the model. A wrong digest stops them. The list of all inputs is `evaluation/release-3.4/package-trials/wheels-SHA256.txt`. If the digests of the result differ, compare the checkout first: line endings and a changed file are the usual reasons.

**Trials**

| Trial on the finished archive, invented profile with a Chinese name, no network | Result |
|---|---|
| The window of 0.1.4 opens and takes the place of the published 0.1.3 | passed |
| Scan text 0.1.0 is updated to 0.2.0 and keeps the models that are there | passed |
| Deep check of the installed files | passed |
| A PDF and a HEIC photo in one call give two searchable copies, and the words can be found | passed, 23 s |
| A temporary result is gone once it was read | passed |
| Back to 0.1.0, forward again to 0.2.0 | passed |

The script is `evaluation/release-3.4/package-trials/run_014.py`. The scripts of the 0.1.3 trials lie beside it.

**Still open:** the double click by a person with the notice of Windows; asr-shim 0.2.5 taken over from an installation by script, on a computer with a graphics card; pasted pictures in the finished workbench 3.4 with this package.

## 6. What a new computer needs

- **To run the tests:** Python 3.12 with `pytest`, `numpy`, `soundfile`, `ruff`, and for scan-text also `pillow` and `pypdfium2`. No models. Commands: `CLAUDE.md` in the toolbox. For the workbench: Node 24.
- **To read scans for real:** the environment from `scan-text/requirements-win.txt` and the two models PP-OCRv6 small (30 MB). Addresses and digests: `scan-text/package.json`. No graphics card.
- **For long recordings and live speech:** the models in `audio-notes/package.json` (240 MB) and `asr-stream/package.json`. No graphics card.
- **For asr-shim:** a graphics card, `asr-shim/scripts/install.ps1` (several GB) and `download-model.ps1` (1.5 GB). It is not in the manager's download.
- **The user's own components** are registered per computer in `.ruyi-toolbox/components` of the user's folder. A new computer has none: the user installs them with the component manager. Do not copy the registrations; they hold paths.
- **HEIC photos** need the HEIF and HEVC add-ins from the Microsoft Store.
- **Downloads need the user's yes**, each one. The user agreed to the models above for the old computer.

## 7. Traps

- **Tests on a full computer fail by their time limits.** Before you look for a fault, run the one test alone. `privacy-channels.e2e` in the workbench stops at its own 5 s limit then, also without any change.
- **After stopping a test run, look for Python and Node processes that stay behind**, and end only your own.
- **Never test with the user's own profile.** Set `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA` and `RUYI_TOOLBOX_HOME` to an invented folder. The user's speech services use the ports 8790 and 8791.
- **Workbench unit tests** run singly with `node --require ./dev-harness/lib/fixture-home-guard.js --test <file>` in an invented home folder. Do not start `run-all.js` for one file.
- **`.ps1` files** need UTF-8 with BOM and CRLF, otherwise Windows PowerShell breaks the Chinese text.
- **The number of unit suites** stands in three places in the workbench (`facts.json`, both READMEs).
- **Right after a start Ruyi waits only 3.5 s for a component** to appear in its list of tools. On a full computer the model does not see the component in the first turn. For pasted pictures this is solved, for everything else not. A good next task.
- (One point left out.)
- **scan-text runs one job at a time.** Pasted pictures give up after 5 s behind somebody else's scan and use Windows for a minute.

## 8. Waiting for the user
- 20 to 30 real scans and a few iPhone photos of paper.
- Their yes for one more line in `CLAUDE.md` of the toolbox (`cd scan-text && python -m pytest -q`) and for `"pillow>=11" "pypdfium2>=5"` in `.claude/hooks/session-start.sh`.
