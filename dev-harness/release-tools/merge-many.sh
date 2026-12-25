#!/bin/bash
RY="${RY_ROOT:-C:/ry}"   # 工作根目录
REL_1222="${REL_ROOT:-C:/rel-1222}"
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"   # 本目录
# merge-many.sh <repo> <remote branch or -> <branch…>: merges one after the other, stops at the first real conflict, pushes at the end
R=$1; P=$2; shift 2; cd "$R" || exit 1
for b in "$@"; do echo "== $b $(date +%H:%M)"; bash $HERE/merge-line.sh "$R" "$b" "Merge $b into $(git branch --show-current)" 2>&1 | tail -4; [ -n "$(git diff --name-only --diff-filter=U)" ] && { echo "STOPPED at $b"; git diff --name-only --diff-filter=U; exit 2; }; done
node ruyi-workbench/app/build.js --check | tail -1; git log --oneline -1 | cat
[ "$P" = - ] || { git push origin HEAD:refs/heads/$P 2>&1 | tail -1; git rev-parse HEAD > $RY/out/$(echo $P | tr / _).sha; }
