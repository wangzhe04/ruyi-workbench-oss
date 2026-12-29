#!/bin/bash
# publish-motion240.sh [check] : engine 2.4.0. Pushes release/2.4.0, opens the pull request, waits for the checks, merges, tags the merge commit, publishes, compares.
# Only after the maintainer said 「发布」. "check" looks at everything on this computer and changes nothing. Stops at the first thing that is not right.
set -e
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"; R=wangzhe04/ruyi-motion; W=${MOTION_TREE:-E:/Claude/worktrees/m24/collect}; O=${MOTION_OUT:-E:/Claude/motion-packages/out-240}; T=${RY_TREE:-C:/ry/w35}
Z=$O/RuyiMotionEngine-2.4.0-Windows-x64.zip; N=docs/release-notes/2.4.0.md; cd $W
[ -z "$(git status --porcelain)" ] || { echo "the tree is not clean"; exit 1; }
grep -q '^VERSION = "2.4.0"' kimodo/plugin.py || { echo "not version 2.4.0"; exit 1; }
[ -f kimodo/benchmark/2.4.0.json ] || { echo "no scores"; exit 1; }
! grep -n '@@\|\[DATE\]\|草稿' $N || { echo "the notes are not finished"; exit 1; }
H=$(git rev-parse HEAD); [ "$(cat $O/COMMIT.txt)" = "$H" ] || { echo "the package was made from $(cat $O/COMMIT.txt), not from $H"; exit 1; }
(cd $O && sha256sum -c SHA256SUMS.txt); [ -f $T/dev-harness/publish-github-release.js ]
git fetch -q origin main; [ "$(git merge-base origin/main HEAD)" = "$(git rev-parse origin/main)" ] || { echo "main has gone on"; exit 1; }
! git rev-parse -q --verify refs/tags/v2.4.0 > /dev/null || { echo "the tag is there already"; exit 1; }
echo "READY engine 2.4.0 at $H, $(stat -c %s $Z) bytes"; [ "$1" = check ] && exit 0
git push origin HEAD:refs/heads/release/2.4.0 2>&1 | tail -1
B=$(mktemp); { sed -n '/^# English/,$p' $N | sed -n '3,8p'; echo; echo "The full notes are in $N."; echo; echo "🤖 Generated with [Claude Code](https://claude.com/claude-code)"; } > $B
P=$(node $HERE/open-pr.js $R release/2.4.0 main "Ruyi Motion Engine 2.4.0" "$(cygpath -m $B)"); echo "$P"; K=$(echo "$P" | grep -o 'pull/[0-9]*' | grep -o '[0-9]*' | head -1); [ -n "$K" ]
for i in $(seq 1 90); do
  S=$(node -e "const {get}=require('$HERE/gh-get.js');(async()=>{const r=(await get('/repos/$R/commits/$H/check-runs?per_page=100')).check_runs.filter(x=>/^fast/.test(x.name));console.log(r.length&&r.every(x=>x.status==='completed')?(r.every(x=>x.conclusion==='success')?'green':'red'):'wait')})()" || echo wait)
  [ "$S" = green ] && break; [ "$S" = red ] && { echo "checks are red"; exit 1; }; sleep 40
done
[ "$S" = green ]; echo "checks green for $H"
node $HERE/merge-pr.js $R $K $H "fast (1),fast (2)"
git fetch -q origin main; M=$(git rev-parse origin/main); [ "$(git rev-parse $M^2)" = "$H" ]; echo "merged as $M"
git tag -a v2.4.0 $M -m "Ruyi Motion Engine 2.4.0"; git push origin v2.4.0 2>&1 | tail -1
node $T/dev-harness/publish-github-release.js --repo $R --tag v2.4.0 --title "如意动作引擎 2.4.0 · Windows x64" --notes $N --asset $Z --asset $O/SHA256SUMS.txt 2>&1 | tail -6
node $HERE/verify-published.js $R v2.4.0 $Z $O/SHA256SUMS.txt
