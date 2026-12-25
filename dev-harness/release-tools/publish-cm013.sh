#!/bin/bash
RY="${RY_ROOT:-C:/ry}"   # 工作根目录
REL_1222="${REL_ROOT:-C:/rel-1222}"
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"   # 本目录
# Component manager 0.1.3 with scan-text 0.1.0: pull request, squash, tag, release, comparison. Stops at the first thing that is not right.
set -e
R=wangzhe04/ruyi-toolbox; cd $RY/cm013; O=$RY/out/toolbox-3.3
[ -z "$(git status --porcelain)" ]; git fetch -q origin; [ "$(git rev-parse origin/main)" = "$(git rev-parse 09598ca)" ]; H=$(git rev-parse HEAD)
git push origin claude/toolbox-0.1.3 2>&1 | tail -1
sed -n '/^\*\*Text:\*\*/,$p' $O/pull-request.md | tail -n +3 > $RY/out/cm013-pr.md
P=$(node $HERE/open-pr.js $R claude/toolbox-0.1.3 main "Component manager 0.1.3: scans to text, and a source for models inside China" $RY/out/cm013-pr.md); echo "$P"; N=$(echo "$P" | grep -o 'pull/[0-9]*' | grep -o '[0-9]*' | head -1); [ -n "$N" ]; sleep 5
export MERGE_METHOD=squash MERGE_TITLE="Component manager 0.1.3: scans to text, and a source for models inside China (#$N)"
export MERGE_BODY="New component scan-text 0.1.0 reads the printed text of scans on the CPU, offline. Models also come from ModelScope. A refusal of the recognition services reaches the caller.

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
node $HERE/merge-pr.js $R $N $H
git fetch -q origin; M=$(git rev-parse origin/main); git diff --quiet $H $M; echo "merged as $M, same files as $H"
git tag -a component-manager-v0.1.3 $M -m "Ruyi component manager 0.1.3"; git push origin component-manager-v0.1.3 2>&1 | tail -1
(cd $O && sha256sum -c SHA256SUMS.txt)
node $RY/mtest/dev-harness/publish-github-release.js --repo $R --tag component-manager-v0.1.3 --title "如意组件管理器 0.1.3 · Windows x64" --notes $O/release-body.md --asset $O/RuyiToolbox-0.1.3-Windows-x64.zip --asset $O/SHA256SUMS.txt 2>&1 | tail -4
node $HERE/verify-published.js $R component-manager-v0.1.3 $O/RuyiToolbox-0.1.3-Windows-x64.zip $O/SHA256SUMS.txt
