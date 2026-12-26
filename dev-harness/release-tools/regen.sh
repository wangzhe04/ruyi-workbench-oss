#!/bin/bash
RY="${RY_ROOT:-C:/ry}"   # 工作根目录
REL_1222="${REL_ROOT:-C:/rel-1222}"
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"   # 本目录
# Makes every generated file again and commits: bash regen.sh <repo> ["<subject>"]
cd "$1" || exit 1
[ -f dev-harness/turn-segments-copy.js ] && node dev-harness/turn-segments-copy.js --write > /dev/null   # 3.5: the copy of 02c for the page
node ruyi-workbench/app/build.js | tail -1 && node dev-harness/module-dependency-graph.js --write | tail -1 && node dev-harness/route-inventory.js > /dev/null && node dev-harness/durable-state-inventory.js --write > /dev/null && node dev-harness/facts-generate.js > /dev/null
python -X utf8 $HERE/readme-counts.py "$1" > /dev/null; node dev-harness/facts-generate.js > /dev/null; node dev-harness/function-size.js --write > /dev/null
node dev-harness/architecture-contract-snapshots.js --write > /dev/null; git diff --stat -- docs/architecture/architecture-contract-snapshots.json | head -1 # a change here means a new route or module: look at it
[ -n "$2" ] && git add -A && git commit -q -m "$2

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"; git log --oneline -1; git status --short | head -5
