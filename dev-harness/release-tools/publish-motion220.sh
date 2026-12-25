#!/bin/bash
RY="${RY_ROOT:-C:/ry}"   # 工作根目录
REL_1222="${REL_ROOT:-C:/rel-1222}"
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"   # 本目录
# Engine 2.2.0: waits for the checks, merges, tags the merge commit, publishes, compares. Stops at the first thing that is not right.
set -e
R=wangzhe04/ruyi-motion; cd $RY/mo22; H=$(git rev-parse release/2.2.0)
for i in $(seq 1 90); do
  S=$(node -e "const {get}=require('$HERE/gh-get.js');(async()=>{const r=(await get('/repos/$R/commits/$H/check-runs?per_page=100')).check_runs.filter(x=>/^fast/.test(x.name));console.log(r.length&&r.every(x=>x.status==='completed')?(r.every(x=>x.conclusion==='success')?'green':'red'):'wait')})()" || echo wait)
  [ "$S" = green ] && break; [ "$S" = red ] && { echo "checks are red"; exit 1; }; sleep 40
done
[ "$S" = green ]; echo "checks green for $H"
node $HERE/merge-pr.js $R 2 $H "fast (1),fast (2)"
git fetch -q origin main; M=$(git rev-parse origin/main); [ "$(git rev-parse $M^2)" = "$H" ]; echo "merged as $M"
git tag -a v2.2.0 $M -m "Ruyi Motion Engine 2.2.0"; git push origin v2.2.0 2>&1 | tail -1
O=$RY/out/motion-2.2.0; (cd $O && sha256sum -c SHA256SUMS.txt)
node $RY/mtest/dev-harness/publish-github-release.js --repo $R --tag v2.2.0 --title "如意动作引擎 2.2.0 · Windows x64" --notes docs/release-notes/2.2.0.md --asset $O/RuyiMotionEngine-2.2.0-Windows-x64.zip --asset $O/SHA256SUMS.txt 2>&1 | tail -6
node $HERE/verify-published.js $R v2.2.0 $O/RuyiMotionEngine-2.2.0-Windows-x64.zip $O/SHA256SUMS.txt
