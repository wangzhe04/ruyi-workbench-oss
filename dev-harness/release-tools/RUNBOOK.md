# Release runbook: workbench 3.1 and motion engine 2.1.0

Written 2026-12-22, last change 23:20. Trial builds in `C:\rel-1222` (about 6.2 GB, 4 GB of it `wb\ruyi-workbench\dist`; keep it for quick rebuilds). Nothing was pushed, tagged, uploaded or published.
Scripts are in this folder. Set once per shell: `$REL='<本目录>'`. It is a temp folder: copy it somewhere durable if the release slips past tonight.

## 0. Decide first (blocks everything after the build)

**A. Version label of the workbench.** The release gate `dev-harness/lib/semantic-release-gates.cjs` refuses `3.1.0`.
Session search (SR2) has status `failed`, and an exception for it is only accepted for `3.1.0-rc.N` (line 138).
`docs/optimization-plan/153-...md` says the same: "正式版号 `3.1.0` 一律拒绝 ... 版本号仍待决定".

| Label | Gate | GitHub |
|---|---|---|
| `3.1.0-rc.14` | works with today's code and a signed decision file | `--prerelease`, 3.0.3 stays "latest" |
| `3.1.0` | red until someone changes the gate: regex on line 138 to `/^3\.1\.0(?:-rc\.[1-9]\d*)?$/`, a positive and a negative case in `unit/semantic-release-gates.test.js`, independent review | becomes "latest" at once, for everybody |

Changing that line loosens a check that was written to refuse exactly this. The maintainer accepted SR2 as a known limit "for 3.1" on
2026-12-20, but the label was left open. This is the owner's call, not something to patch quietly.

**B. The signature.** Either label needs `known-limitations.json` with `"decision": "maintainer-accepted-known-limitations"`, bound to the final
`server.js` hash and both ZIP hashes. The repo says this field is the signature and only the maintainer may set it. `prepare-evidence.cjs`
writes a draft with the field open and refuses to continue until it is filled in.

**C. Uploading.** Needs the owner's GitHub sign-in (section 6). `gh` is not installed here. `publish-github-release.js` reads the token from
git's credential store, which earlier sessions were not allowed to do.

If A to C stay open tonight: finish at step 4.6 with both ZIPs tested, hashes and notes written, and hand over the commands of section 6.

## 1. Inputs that are not in git

Everything was found on this machine; the builds ran offline. Collected copies are in `C:\rel-1222`.

| Input | Where | Pin (sha256) | Checked by |
|---|---|---|---|
| Node 24.14.0 (goes into the package) | `C:\Program Files\nodejs\node.exe` | `63c259c81e5d472b5f11c8d506070130cb04a1ecf84b80377a34ed6ec9048088` | packager, two places |
| pkg 6.21.0 (`node_modules`) | copied from `D:\ry-1222\wb\ruyi-workbench\node_modules` to `C:\rel-1222\wb\ruyi-workbench\node_modules` | version pinned in `package-lock.json` | nobody checks the bytes |
| pkg base binary for `Ruyi.exe` | `C:\rel-1222\pkg-cache\v3.6\fetched-v24.18.0-win-x64` (copy of `%USERPROFILE%\.pkg-cache`) | `430b93420ce5c670698c90a935274a754ac655a97924b486ea2d7d3371a02e0c` | pkg-fetch |
| Embedding model and CPU runtime | profile `C:\rel-1222\gemma-profile`; files in `<工作台主检出>\output\embeddinggemma2-*` | profile `22df69d3f56bf6779519d7353b42cb3917512e0e45591d5eff70a85c78fd703a`, model `1e27f73137a2...` | packager, every file |
| ACC runtime (Python, wheels, Chromium), Full only | `C:\rel-1222\inputs\acc`, taken from the published `Ruyi-v3.1.0-rc.12-full.zip` in `C:\RuyiOffline\Workbench` (`c1897a48...`, equal to GitHub) | manifest `1928e18bd470202dc6183b16fe5e98660eed52c2f2f0bddea2e087e80647811f` | packager, 17,595 files |
| Media source sidecar, Full only | `C:\rel-1222\inputs\media\opencv-windows-ffmpeg-source-sidecar.zip` (same ZIP) | `ac32408f35c66791b53407c75e3b51f04842afa47c41ef17f8a2edd122e491e7` | packager |
| gcc x64 MinGW for the FBX reader | `C:\Strawberry\c\bin\gcc.exe` 13.2.0, on PATH | none | target triple only |
| csc.exe for the desktop shell | `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319` | none | |
| WebView2Loader.dll, rg.exe, mermaid | in git | | |
| Motion seed 1.2.0 | `C:\rel-1222\inputs\RuyiMotionEngine-1.2.0-Windows-x64.zip`, downloaded from ruyi-toolbox `hyperlink-v1.0.0` | `9d2f93dfea3cd99511d248ac94781b975fa4885e9885f46000c368c897f20256` | builder |
| ASR 0.2.0 (HyperLink only) | `C:\rel-1222\inputs\RuyiASR-0.2.0-Windows-x64.zip`, same release | `6d6c2b43acfa2905cc6358e93dbcd8c7b9c4cc16f0f117081258a92e1a9805a6` | |

sherpa-onnx and the ASR model are **not** part of the workbench ZIPs. They belong to ruyi-toolbox.

If the profile must be rebuilt (other worker sources, other folder), `BASE` being any older profile:
`node wb/ruyi-workbench/tools/refreeze-gemma2-profile.cjs D:\ry-1222\profile dc553ee685342e17f8700749524358d9d1317b2df5ff8c887cefb47e85e87d16 C:\rel-1222\gemma-profile` (new folder each time).

## 2. How rc.13 was made

Branch `release/3.1.0-rc.13` -> product commit P (`4b311e064`) -> PR #67, CI `e2e` -> both ZIPs built from P ->
`release-package-acceptance.js` (738 checks, 19 min) -> smokes, SR5 rerun -> documents-only evidence commit E (`041124cf6`) -> CI green ->
**merge commit** into master (`24c65097a`, not squash: the evidence names P) -> annotated tag on the merge commit -> release with
`Ruyi-v<version>-slim.zip`, `-full.zip`, `-SHA256SUMS.txt`. The public rc.13 ZIPs were built on another computer; they are not on this one.

## 3. Trial results

| Step | Time tonight | Result |
|---|---|---|
| Export, clone, inputs | 5 min | |
| Slim, first run | 3 min 46 s | 258,303,314 bytes, 1,053 files, gate for completeness passed |
| Full, first run | 21 min 54 s (busy machine; rc.11 took about 5 min) | 1,175,012,119 bytes, 18,738 files, all packager checks passed |
| Slim as `3.1.0` | 8 min (very busy) | 258,302,656 bytes |
| Full as `3.1.0`, clean ACC input | 68 min (machine overloaded) | 1,174,900,971 bytes, sha256 `a7f9d846...`, 526 packed sources compared, 0 wrong |
| Motion ZIP with its checks | 28 s | 78,395,761 bytes, 184 entries, 13 tests passed |

Source of the trial: `<源工作区>` at 20:54 (base `0826cb36f` plus 301 changed files), number set to `3.1.0` in the copy only.

- The last Full was compared with the published rc.12 Full, file by file. Only `app/`, five documents, the three exe files, `package.json` and the FBX reader differ, plus the new Motion Studio. All 17,595 ACC files are identical to the published ones.
- Both ZIPs were unpacked and started in isolated homes, with the bundled Node and with `Ruyi.exe`: version, data folder, interface, 128 built-in tools and one turn that writes a file all passed. ACC from the Full installed offline (97 s), a second run changed nothing, 108 tools answered over MCP.
- Failed under tonight's load, in Slim and Full and in this morning's rc.13 too: the local search model never became ready. The first ACC install also stopped, its import check has a 60 s limit; the second try passed. Both must be seen green on a quiet machine.
- The project's own acceptance (738 checks) was **not** run: it needs a quiet machine.

ZIPs are not byte-reproducible (times inside). Never rebuild after the evidence is bound.

## 4. Workbench, in order

Use Windows PowerShell for packaging. Quiet machine, no other agents running: see traps.

**4.1 Freeze product commit P** in the release worktree (coordinator, after all merges and reviews):

```powershell
node $REL\set-workbench-version.js <worktree> 3.1.0-rc.14      # or 3.1.0; sets package.json, package-lock (2x), 00-boot.js, builds, facts.json
node dev-harness\module-dependency-graph.js --write ; node dev-harness\route-inventory.js
node dev-harness\architecture-contract-snapshots.js --write     # and durable-state-inventory / encrypted-storage-freeze if their static test asks
node ruyi-workbench\app\build.js --check ; node dev-harness\facts.static.e2e.js
```

The script lists the documents that still name the old version. Words to write by hand:

- `CHANGELOG.md`: `## 未发布 · Unreleased` becomes `## [<version>](docs/release-notes/v<version>.md) · Windows x64 · 2026-12-23`.
- New `docs/release-notes/v<version>.md` and `_EN.md` (the Chinese file is also the GitHub text). Copy the order of rc.13: download and upgrade, changes, known limits, acceptance with links to `blob/v<version>/...`.
- `README.md` lines 21, 474, 515, 648 and `README_EN.md` 19, 468, 509, 642: banner, links, "候选版" wording. For a final also the 3.0.3 sentences.
- `docs/README.md` 5, 38 and `docs/README_EN.md` 5, 21.
- README counts (native tools, e2e, unit suites) must equal `facts.json`; `facts.static` checks them.
- `ruyi-workbench/docs/TOOL-LOADING_*.md` and three test comments name rc.13 as history: leave them. `02-session-store.js:6767` has a comment "before 3.1.0-rc.14": correct it if the label is another one.
- No update check exists in the app, so nothing else needs the number. Overlays only apply to exactly the same version.
- `01k-credential-vault.js:301` lists rc.1 to rc.11 on purpose (old vault repair). Do not extend it.

Commit P. Then syntax gate, full unit run, full regression at P, logs into `C:\rel-1222\reg`:
`syntax.log` (stdout of `syntax-gate.js`), `full.log` (stdout of `run-all.js --parallel 4`), `unit.log` = `dev-harness\last-unit-run.log`, `results.log` = `dev-harness\last-run.log`.
Run these from Git Bash; PowerShell 5.1 re-encodes redirected output. CI of the PR gives the same proof (20 to 45 min).

**4.2 Bring P into the build tree** (a private clone, only its own files are touched):

```powershell
cd C:\rel-1222\wb
# commits made in any C:\r31-* worktree are visible at once (shared objects), no fetch needed
git checkout -f --detach <P> ; git clean -fd     # node_modules and dist are ignored and stay
git status --porcelain                   # must print nothing
```

For a try-out of uncommitted work instead: `node $REL\export-worktree.js <源工作区> C:\rel-1222\wb` (same base commit needed).

**4.3 Build**, one after the other (both write `RuyiDesktop.exe` and `Ruyi.exe` in the same place):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File $REL\build-workbench.ps1 -Variant slim *> C:\rel-1222\build-slim.log
powershell -NoProfile -ExecutionPolicy Bypass -File $REL\build-workbench.ps1 -Variant full *> C:\rel-1222\build-full.log
```

Good logs end with `ZIP completeness verified`, `package sources: N files compared, 0 wrong` and `DONE`. pkg prints three "cannot resolve" warnings every time.

**4.4 Copies with the public names, and the sums.** Leave `dist` as it is: the acceptance compares `dist\Ruyi-<variant>.zip` with the stage folder of the same name next to it, so it must get those files, not the copies.

```powershell
$v='3.1.0-rc.14'; $out='C:\rel-1222\publish'; New-Item -ItemType Directory $out | Out-Null
foreach($k in 'full','slim'){ Copy-Item "C:\rel-1222\wb\ruyi-workbench\dist\Ruyi-$k.zip" "$out\Ruyi-v$v-$k.zip" }
Get-ChildItem $out\*.zip | Sort-Object Name | % { "$((Get-FileHash $_).Hash.ToLower())  $($_.Name)" } | Set-Content -Encoding ascii "$out\Ruyi-v$v-SHA256SUMS.txt"
```

**4.5 Acceptance** (needs about 5 GB, quiet machine 19 min; isolated homes and free ports, never the real data):

```powershell
cd C:\rel-1222\wb
node dev-harness\release-package-acceptance.js --slim C:\rel-1222\wb\ruyi-workbench\dist\Ruyi-slim.zip --full C:\rel-1222\wb\ruyi-workbench\dist\Ruyi-full.zip --output C:\rel-1222\qa
node dev-harness\bench\sr6-packaged-load.cjs C:\rel-1222\qa\slim C:\rel-1222\sm-slim --smoke
node dev-harness\bench\sr6-packaged-load.cjs C:\rel-1222\qa\full C:\rel-1222\sm-full --smoke
```

Quick check between rebuilds, without the acceptance: `node $REL\quick-smoke-workbench.js C:\rel-1222\wb <zip> <new folder>` (start with Node and with `Ruyi.exe`, one turn with a tool, local search model, ACC install and MCP call for Full).

The acceptance covers: unpacking, bytes against the source, fresh start with bundled Node and with `Ruyi.exe`, upgrade from 3.0.1 data, restart, encryption, rollback, 19 user flows per package, browser privacy, offline install of ACC twice and a real MCP call.
It does not cover: `RuyiDesktop.exe` in a real window, a clean Windows, a paid model. Look at the desktop window once by hand.
Optional, done for rc.13: rerun the memory questions (SR5), 13 min. `fake-openai-provider.js` must be the version of `17edd91c7` (`f770479c...`) in the `--repo` checkout, or the script stops. Command in `docs/.../3.1-known-limitations-20261220/README.md`.

**4.6 Evidence draft** (repo = release worktree at P):

```powershell
node $REL\prepare-evidence.cjs collect --repo <worktree> --commit <P> --qa C:\rel-1222\qa --slim-smoke C:\rel-1222\sm-slim\summary.json --full-smoke C:\rel-1222\sm-full\summary.json --reg C:\rel-1222\reg --out C:\rel-1222\evidence
```

**4.7 After the maintainer has decided:** save the draft as `C:\rel-1222\evidence\known-limitations.json`, filled in, then

```powershell
node $REL\prepare-evidence.cjs gates --repo <worktree> --commit <P> --stage C:\rel-1222\evidence --folder rc14-windows-20261223
node dev-harness\lib\semantic-release-gates.cjs      # exit 0 and "acceptedExceptions":["SR2","SR5"]
```

Put the numbers into the release notes. Commit E: only `docs/`. `git diff --stat P E -- ruyi-workbench` must be empty.

## 5. Motion engine 2.1.0

Version places all say 2.1.0: `kimodo/plugin.py:28` (the source), `hyperlink/public/build.py:17`, `build_host.py:101,114`, `acceptance/setup.py:95`, `test_motion_distribution.py:72`, READMEs.
Left behind: `kimodo/public/Prepare.cmd:4` prints "Ruyi Motion Engine 2.0" (user sees it), `hyperlink/README*.md:35` names `Ruyi-HyperLink-2.0.0-`, `acceptance/README*.md:24` clones the branch `codex/hyperlink-2.0`, which no longer exists on GitHub.
The reference component is 0.3.4 in three places (`pyproject.toml`, `install.py:17`, `public/build.py:23`), plus `hyperlink/public/build.py`. If `motion-reference/` changes tonight, the number may stay, because 2.1.0 is not public yet, but every prepared copy must then be prepared again.

```bash
bash $REL/build-motion.sh <engine worktree at the release commit> /c/rel-1222/motion/final      # Git Bash; new output folder
python -I -B -X utf8 $REL/smoke-motion-package.py <unpacked>/RuyiMotion <python 3.11 with dependencies> <empty folder>
```

The Python with dependencies is `<带引擎依赖的 Python 环境>\Scripts\python.exe` (see MOTION.md); its base is the installed 1.2.0 copy.
The first command builds the reference wheel and the ZIP, compares every shipped file with the source, checks that every module a shipped module imports is shipped too, and runs `test_prepare.py` and `test_motion_distribution.py`.
**New modules and guide files must be added to `RUNTIME` in `kimodo/runtime_payload.py`**, or the package does not hold them.
The full engine tests (332 passed this morning in 5 min) and the reference tests (54, 80 s) run from source, not from the ZIP. `test_offline.py --full` needs a prepared copy and a graphics card; not possible here.

Published file: `RuyiMotionEngine-2.1.0-Windows-x64.zip` and `SHA256SUMS.txt`. Never publish `D:\ry-1222\dist\RuyiMotion-2.1.0-offline-8models-*.zip` (32.7 GB with model weights, for the owner's own use, now also older than tonight's code). A new one needs about 33 GB; D: has 18 GB free. `stage.py`, `pack.py` and `finish.py` in `D:\ry-1222` show how it was made (12 min).

**Upgrade from 2.0** (also in the public README): keep the old folder, unpack 2.1.0 into a new short path, run `Prepare.cmd`, close the tools, copy `studio\jobs`, `studio\motions`, `studio\inbox`, run the old `Unregister.cmd`, then the new `Register.cmd`, restart the workbench. Copying only the new `.py` files over 2.0 does not work: the check demands reference component 0.3.4, 2.0 has 0.3.3.
Model list and Python requirements did not change since 2.0.0. So the old `RuyiMotion\models` and `tools\cache` can be copied into the new folder before `Prepare.cmd`; it checks hashes and downloads only what is missing. That follows from the code (`stage_models.stage`), it was not tried. The installed copy in `C:\RuyiLab20-1217` is 1.2.0, not 2.0.

## 6. Publish (sign-in needed where marked)

Workbench, from the release worktree:

```powershell
git push origin HEAD:refs/heads/release/<version>               # sign-in (git credential manager)
# open the pull request to master in the browser, wait for "e2e"; at P the job release-dryrun is red until E is there. Merge with a merge commit.   # sign-in
git fetch origin ; git tag -a v<version> -m "Ruyi 3.1 RC14 · v<version>" origin/master
git push origin v<version>                                      # sign-in
node dev-harness\publish-github-release.js --dry-run --tag v<version> --title "如意 Ruyi 3.1 RC14 · v<version>" --notes docs\release-notes\v<version>.md --prerelease --asset C:\rel-1222\publish\Ruyi-v<version>-SHA256SUMS.txt --asset C:\rel-1222\publish\Ruyi-v<version>-slim.zip --asset C:\rel-1222\publish\Ruyi-v<version>-full.zip
# the same line without --dry-run                               # sign-in: reads the stored GitHub token. Leave out --prerelease for a final.
node $REL\verify-published.js wangzhe04/ruyi-workbench-oss v<version> C:\rel-1222\publish\Ruyi-v<version>-slim.zip C:\rel-1222\publish\Ruyi-v<version>-full.zip C:\rel-1222\publish\Ruyi-v<version>-SHA256SUMS.txt
```

Motion, from the engine worktree (tags there are plain, `v2.0.0` style):

```powershell
git push origin HEAD:release/2.1.0 ; git push origin HEAD:main  # sign-in. main is an ancestor of release/2.1.0 today, so this is a fast-forward
git tag v2.1.0 ; git push origin v2.1.0                         # sign-in
node <workbench>\dev-harness\publish-github-release.js --tag v2.1.0 --title "如意动作引擎 2.1.0 · Windows x64" --notes <notes.md> --asset C:\rel-1222\motion\final\SHA256SUMS.txt --asset C:\rel-1222\motion\final\RuyiMotionEngine-2.1.0-Windows-x64.zip   # sign-in
node $REL\verify-published.js wangzhe04/ruyi-motion v2.1.0 C:\rel-1222\motion\final\RuyiMotionEngine-2.1.0-Windows-x64.zip C:\rel-1222\motion\final\SHA256SUMS.txt
```

- The publisher takes the repository from the `origin` of the current folder, refuses a tag that is not on GitHub, can be run again after a broken upload, and compares sizes. `verify-published.js` also compares SHA-256 through the public API, without a sign-in.
- It publishes first and uploads after. For a final this means "latest" has no files for the 10 to 20 minutes of the upload.
- Publish the engine first: the rc.13 notes already say it is coming, and the workbench notes can then link to it.
- rc.13 and Motion 2.0.0 stay published. Do not move or delete their tags.

## 7. HyperLink bundle

`ruyi-motion/hyperlink/` joins the workbench Full, the public engine ZIP and ASR 0.2.0 into `RLink-<version>-x64.zip` (1.27 GB). Only 1.0.0 was ever published, in ruyi-toolbox. RLink 2.0.0 was built on 12-21 and stayed local. The last releases (rc.12, rc.13, Motion 2.0.0) did not include it. Not part of tonight's releases unless the owner asks.

What it reads in the workbench package (`hyperlink/public/workbench_motion.py`, `native()`):

- `app/src/04k-hyperlink.js` must contain the texts `const assetGuide =` and `args.query==='assets'`, and in single quotes `motion_asset_import`, `motion_keyframe`, `motion_follow`, `motion_asset_inspect`, `motion_asset_ue`.
- `app/src/04-permission-runtime.js` must contain the same five names.
- `manifest.json` line ranges must fit, and `server.js` must be the joined modules.

If one of them is false, the builder takes the source for an old workbench, does not find its anchors and stops with "Incompatible Workbench anchor". I moved the `assetGuide` line to another file as a test: refused. So **splitting `04k-hyperlink.js` breaks the bundle build, and nothing else**: neither the workbench ZIPs nor the engine ZIP use this file.
Fix in ruyi-motion, together with the split: let `native()` read all modules `app/src/04k*.js` (or wherever the pieces go) joined together, and extend `test_native_support_stays_as_it_is` with a two-file case. `hyperlink/public/build.py` also names 21 files in `app/src` and `app/public/js` that must exist; renaming one of those breaks it too.
`verify_workbench_motion.cjs` (only used when `RUYI_WORKBENCH_ZIP` is set) loads `04k-hyperlink` by name and is **already broken**: rc.13 fails an assertion about its guide text, the current tree fails with `conformingToolSchema is not defined`.
`build_host.py` (the shortcut from Preview 4) no longer works: files outside `app/` changed since. Use the real Full ZIP.

Check without building: `python -B -X utf8 $REL\check-hyperlink-inputs.py <engine source> <Full.zip> <Motion.zip> C:\rel-1222\inputs\RuyiASR-0.2.0-Windows-x64.zip <workbench repo>`. Tonight's tree: accepted.

## 8. Traps

1. **Git Bash and tar.** Started from Git Bash, the packager picks GNU tar and dies at the last step ("Cannot connect to C:"). `build-workbench.ps1` puts System32 first.
2. **ACC source folder.** Giving the packager a whole staged ACC folder (as rc.5 to rc.11 did with `C:\r31-unified-...\Ruyi-full-local`) puts its old source copies over the current ones. My first Full held an old `installer/install.py`. `inputs\acc` holds only the payload; `check-package-sources.js` now stops the build if any packed source differs.
3. **Load.** With the other agents running (12 cores at 100 %, about 100 waiting threads) the local search model never started: checking its files took 2 minutes, then the worker hit its 20 s start limit, was stopped and went into a pause, again and again. The smoke of the project gives up after 60 s. rc.13 (this morning's Slim from `D:\ry-1222`) fails the same way under the same load, and the search code did not change since, so this points to the load and not to a new fault. ACC's installer has a 60 s limit of the same kind. So acceptance, smokes, SR5 and the regression need a quiet machine: stop the other agents first, or the results say nothing. The packager's own cleanup of an old 2 GB stage took 21 minutes under this load.
4. **Node.** Only 24.14.0 passes. A Node update on this machine breaks the packager.
5. **Semantic pins.** `06hb-semantic-runtime.js` holds the hashes of three files in `semantic-runtime/`. The build does not notice a mismatch, only the smoke does. They match today.
6. **Path length.** Longest path plus `Ruyi-full` must stay under 200 characters; the packager checks it.
7. **Line endings.** `.ps1`, `.cmd`, `.bat` are CRLF on disk, evidence files are stored byte for byte. Hash files only after their last write.
8. **After packaging nothing in `ruyi-workbench/` may change**, or both ZIPs, the acceptance and the evidence start again. Plan for one extra round.
9. **Disk.** One full round needs about 10 GB on C: (two stages 2.7, ZIPs 1.4, copies for publishing 1.4, acceptance about 5). Free space moved between 20 and 45 GB tonight because of other work.
10. **PowerShell for acceptance too.** It calls `tar.exe` from PATH, same trouble as in 1.

## 9. Work of tonight that the packages would leave out (seen 22:05)

| Where | What | Needed |
|---|---|---|
| `C:\r31-wk2-1222\ruyi-workbench\components\voice` | new top-level folder, read from `<install folder>\components` | `tools/package-offline.ps1` copies only `app`, `config`, `docs`, `resources` and single files: add `Copy-Item (Join-Path $root "components") (Join-Path $stage "components") -Recurse`. The code already looks next to `Ruyi.exe` and uses the bundled Node, so nothing else is needed for the exe. `tools/build-overlay.js` has its own list. |
| `C:\r31-shr-1222` (split of HyperLink) | `04jyz-hyperlink-brief.js` renamed, asset tool names moved out of `04k` and `04-permission-runtime.js` | section 7: `native()` and the file list in `hyperlink/public/build.py` |
| `C:\rm-1222-b` | `motion_around, _clearance, _interaction, _picture, _picture_blender, _selfclip, _skin, _solids, _views` | add to `RUNTIME` |
| `C:\rm-1222-c` | `motion_drive, _fit, _fit_solve, _kit, _kits` | add to `RUNTIME` |
| `C:\rm-1222-d` | `motion_cast, _cast_body, _cast_check, _cast_files, _cast_picture, _cast_solve, motion_react` | add to `RUNTIME` |
| `C:\rm-1222-f` | `motion_alive, motion_timeline` | add to `RUNTIME` |

Both build scripts stop when something like this is forgotten: `check-package-sources.js` for the workbench, the import check in `build-motion.sh` and `test_motion_distribution.py` for the engine. Check any workbench tree against the HyperLink bundle with `python -B -X utf8 $REL\check-hyperlink-source.py <engine source> <workbench tree>`.

## 10. Time plan (quiet machine)

Version, notes, generated files 30 min. Regression 30 to 45 min (or CI). Slim 4, Full 6 to 10. Acceptance 20, smokes 2, evidence 10. PR and CI 25 to 45. Upload 10 to 20, check 2.
**About 3 hours from the frozen commit.** Without PR and upload about 1 h 45 min.

## 11. Missing

- Owner's decisions A to C.
- The 738-check acceptance, the two search smokes and SR5 on a quiet machine.
- Release notes for both products (not asked for yet).
- Test of the desktop window, a clean Windows, an NVIDIA card with the engine, a full `Prepare.cmd` run.
- Trust in `node_modules` for pkg rests on earlier builds on this machine; `npm ci` with network would check it.
- A second person's review of `package-offline.ps1` if `components` is added.
