#!/bin/bash
# usage: merge-fix.sh <branch> "<merge message first line>"
# Merges a reviewed fix branch into codex/media-reference (main checkout). Generated files that conflict are taken from
# ours and must be regenerated later (build.js, module-dependency-graph --write, route-inventory, facts-generate,
# README counts, CSS pin). Stops if any non-generated file conflicts.
set -u
B=$1; MSG=$2
cd /e/Claude/ruyi-workbench-oss
[ "$(git rev-parse --abbrev-ref HEAD)" = "codex/media-reference" ] || { echo "not on media-reference"; exit 2; }
[ -z "$(git status --porcelain)" ] || { echo "main checkout dirty"; git status --short | head; exit 2; }
git merge --no-ff --no-commit "$B" >/tmp/merge-$$.log 2>&1
GEN='^(ruyi-workbench/app/server\.js|ruyi-workbench/app/src/manifest\.json|ruyi-workbench/app/src/module-contracts\.json|docs/architecture/module-dependency-graph\.(json|md)|docs/architecture/route-inventory\.(json|md)|facts\.json|README\.md|README_EN\.md|dev-harness/read-frontend-css\.js|dev-harness/read-frontend-css\.PIN-HISTORY\.md)$'
CONF=$(git diff --name-only --diff-filter=U)
for f in $CONF; do if echo "$f" | grep -Eq "$GEN"; then git checkout --ours -- "$f" && git add "$f" && echo "GEN-OURS $f"; fi; done
LEFT=$(git diff --name-only --diff-filter=U)
if [ -n "$LEFT" ]; then echo "SOURCE CONFLICTS:"; echo "$LEFT"; exit 3; fi
printf '%s\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\n' "$MSG" > /tmp/mmsg-$$.txt
git commit -q -F /tmp/mmsg-$$.txt || exit 4
node ruyi-workbench/app/build.js >/dev/null && node dev-harness/module-dependency-graph.js --write >/dev/null && node dev-harness/route-inventory.js >/dev/null || { echo "REGEN-FAILED"; exit 5; }
if [ -n "$(git status --porcelain)" ]; then git add -A && git commit -q --amend --no-edit && echo "REGENERATED build/mdg/route-inventory"; fi
git log -1 --format='MERGED %h %s'
