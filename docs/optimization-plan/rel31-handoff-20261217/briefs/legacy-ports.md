# Task legacy-ports
Worktree: E:\Claude\worktrees\ruyi-31-legacy-ports (branch rel31/legacy-ports, based on codex/media-reference bfde437e)

A branch audit found two pieces of still-unique, still-valuable work stranded outside the 3.1 line. Port them (do NOT merge the stale
branches — they are hundreds of commits behind; re-apply the relevant hunks on the current code). Audit details:
E:\Claude\worktrees\_rel31-briefs\cleanup-audit.json (entries "codex/legacy-shell-tool-locale" and
"C:/Users/87179/.codex/worktrees/ruyi-3-preview/ruyi-workbench-oss").

1. PowerShell encoding fix from commit 0c8604d3 (branch codex/legacy-shell-tool-locale, 2026-10-16), slice A only:
   - app/src/04-desktop-shell.js: withQuietProgress must scan only the script HEADER (whitespace, BOM, nested <# #> block comments,
     # comment lines, #requires) to decide whether a leading param(...) block exists, instead of the current multiline regex, so a
     `param(` inside a function body no longer disables the UTF-8 output preamble. If the first token is `[` keep the old behaviour.
     A user's own BOM must be kept first and written only once (runPowerShell).
   - app/src/12-tool-dispatch.js script_run writer: prepend the BOM once and strip a user BOM from the code
     (e.g. '\uFEFF' + DesktopShell.withQuietProgress(String(args.code||'')).replace(/^\uFEFF/,'')) — check current code first; the
     line numbers have moved.
   - Bring over the tests: E7 in dev-harness/unit/console-output-decoding.test.js and the N10 block in dev-harness/tool-audit-r2-netexec.e2e.js
     (adapt to the current files). Use `git show 0c8604d3 -- <path>` to see the original hunks.
   - Do NOT port slice B (catalog receipt localization / catalogTools pack) — out of scope for this release.
2. Release packaging gap: ruyi-workbench/tools/package-offline.ps1 stages app, resources, config, docs, package.json and
   README-START-HERE.txt but never ships the repo-root LICENSE (Apache-2.0), THIRD-PARTY-NOTICES.md, SECURITY.md, SUPPORT.md. A Codex
   draft in the uncommitted diff of C:/Users/87179/.codex/worktrees/ruyi-3-preview/ruyi-workbench-oss (read it with
   `git -C <that path> diff -- ruyi-workbench/tools/package-offline.ps1`; READ ONLY, do not modify that worktree) adds a
   foreach ($releaseDocument in @('LICENSE','THIRD-PARTY-NOTICES.md','SECURITY.md','SUPPORT.md')) { ... Copy-Item ... } block after the
   README-START-HERE.txt copy. Port it to the current script (verify each file exists at the repo root; fail loudly if one is
   missing). Check whether any package manifest / file-list / size gate, the offline-package-qualification and
   release-package-acceptance checks, and the desktop build (desktop/build-desktop.ps1) need matching changes so the four files are
   expected (and ideally asserted present) in both slim and full packages. Add or extend a static test that pins "package-offline.ps1
   copies LICENSE, THIRD-PARTY-NOTICES.md, SECURITY.md, SUPPORT.md" (grep dev-harness for existing package-offline static locks and
   follow their style). Do not run the real packaging (it takes long and another step will do it).

Note: a separate task (release-tooling) is concurrently editing release tooling (zip completeness, ACC import retry, baseline tag) in
another worktree — keep your edits to package-offline.ps1 minimal and local to the staging block so the merge is easy.
Run: syntax gate, build --check, node --test dev-harness/unit/console-output-decoding.test.js and the static locks you touched,
and node E:\Claude\worktrees\_rel31-briefs\run-e2e-isolated.js E:/Claude/worktrees/ruyi-31-legacy-ports <outDir under %TEMP%> tool-audit-r2-netexec.e2e.js
(plus any other e2e that exercises powershell_run/script_run encoding — grep dev-harness for withQuietProgress / console-output).
