#!/bin/bash
# publish-cm016.sh [check] : component manager 0.1.6 with its four components. Pull request, squash, tag, release, comparison. Only after the maintainer said 「发布」.
# "check" looks at everything on this computer and changes nothing. Stops at the first thing that is not right.
set -e
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"; R=wangzhe04/ruyi-toolbox; W=${TOOLBOX_TREE:-E:/Claude/worktrees/tb-next}; O=${TOOLBOX_OUT:-E:/Claude/worktrees/toolbox-0.1.6-release}; T=${RY_TREE:-C:/ry/w35}
Z=$O/RuyiToolbox-0.1.6-Windows-x64.zip; D=$HERE/notes/component-manager-0.1.6.md; [ -f "$D" ] || D=E:/Claude/worktrees/ry-handover/dev-harness/release-tools/notes/component-manager-0.1.6.md; cd $W
[ -z "$(git status --porcelain)" ] || { echo "the tree is not clean"; exit 1; }
H=$(git rev-parse HEAD); [ "$H" = "$(git rev-parse ${TOOLBOX_COMMIT:-ebf02d0})" ] || { echo "the package was made from ebf02d0, the tree is at $H"; exit 1; }
(cd $O && sha256sum -c SHA256SUMS.txt); S=$(sha256sum $Z | cut -c1-64); grep -q "$S" $D || { echo "the notes name another package"; exit 1; }
! grep -n '@@\|\[DATE\]' $D || { echo "the notes are not finished"; exit 1; }
git fetch -q origin main; [ "$(git merge-base origin/main HEAD)" = "$(git rev-parse origin/main)" ] || { echo "main has gone on"; exit 1; }
! git rev-parse -q --verify refs/tags/component-manager-v0.1.6 > /dev/null || { echo "the tag is there already"; exit 1; }
B=$O/release-body.md; grep -v '^> 草稿' $D | sed '/./,$!d' > $B; ! grep -n '草稿（20' $B || exit 1
echo "READY component manager 0.1.6 at $H, $(stat -c %s $Z) bytes"; [ "$1" = check ] && exit 0
git push origin HEAD:refs/heads/release/component-manager-0.1.6 2>&1 | tail -1
X=$(mktemp); { sed -n '/^\*\*English/,$p' $B | sed -n '2,8p'; echo; echo "🤖 Generated with [Claude Code](https://claude.com/claude-code)"; } > $X
P=$(node $HERE/open-pr.js $R release/component-manager-0.1.6 main "Component manager 0.1.6: drafts of tables from scans, and recordings that are not whole" "$(cygpath -m $X)"); echo "$P"; N=$(echo "$P" | grep -o 'pull/[0-9]*' | grep -o '[0-9]*' | head -1); [ -n "$N" ]; sleep 5
export MERGE_METHOD=squash MERGE_TITLE="Component manager 0.1.6: drafts of tables from scans, and recordings that are not whole (#$N)"
export MERGE_BODY="scan-text 0.3.0 makes a draft of an Excel table from the ruled tables of a scan. asr-shim 0.2.7, asr-stream 0.2.4 and audio-notes 0.1.4 say when a recording is not whole. The manager 0.1.6 follows a toolbox that moved to another drive.

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
node $HERE/merge-pr.js $R $N $H
git fetch -q origin; M=$(git rev-parse origin/main); git diff --quiet $H $M; echo "merged as $M, same files as $H"
git tag -a component-manager-v0.1.6 $M -m "Ruyi component manager 0.1.6"; git push origin component-manager-v0.1.6 2>&1 | tail -1
node $T/dev-harness/publish-github-release.js --repo $R --tag component-manager-v0.1.6 --title "如意组件管理器 0.1.6 · Windows x64" --notes $B --asset $Z --asset $O/SHA256SUMS.txt 2>&1 | tail -4
node $HERE/verify-published.js $R component-manager-v0.1.6 $Z $O/SHA256SUMS.txt
