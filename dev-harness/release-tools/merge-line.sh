#!/bin/bash
RY="${RY_ROOT:-C:/ry}"   # 工作根目录
REL_1222="${REL_ROOT:-C:/rel-1222}"
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"   # 本目录
# Merges one finished line into the release branch: bash merge-line.sh <repo> <branch or sha> "<subject>"
# Generated files are made again, everything else that conflicts is printed and left open. Does not push.
cd "$1" || exit 1
[ -z "$(git status --porcelain)" ] || { echo "worktree is not clean"; git status --short | head; exit 1; }
git merge --no-ff --no-commit "$2" > /dev/null 2>&1
GEN="facts.json dev-harness/function-size-caps.json docs/architecture/module-dependency-graph.json docs/architecture/module-dependency-graph.md docs/architecture/route-inventory.json docs/architecture/route-inventory.md ruyi-workbench/app/src/module-contracts.json ruyi-workbench/app/server.js"
for f in $(git diff --name-only --diff-filter=U); do case "$f" in README.md|README_EN.md) python -X utf8 - "$f" <<'PY' && git add "$f"
import re, sys
# Only counted numbers may differ between the sides; anything else is a real conflict and stays open.
f = sys.argv[1]; s = open(f, encoding="utf8", newline="").read(); bad = 0
def pick(x):
    global bad
    same = re.sub(r"\d[\d,]*", "#", x[1]) == re.sub(r"\d[\d,]*", "#", x[2]); bad += not same
    return x[1] if same else x[0]
s = re.sub(r"<{7} [^\n]*\n(.*?)={7}\r?\n(.*?)>{7} [^\n]*\n", pick, s, flags=re.S)
assert len(s) > 1000; open(f, "w", encoding="utf8", newline="").write(s); sys.exit(1 if bad else 0)
PY
  ;; *) case " $GEN " in *" $f "*) git checkout --ours -- "$f" && git add "$f";; esac;; esac; done
git diff --name-only --diff-filter=U | grep -q "^dev-harness/read-frontend-css.js$" && node $HERE/css-merge.js && git add dev-harness/read-frontend-css.js
LEFT=$(git diff --name-only --diff-filter=U); [ -n "$LEFT" ] && { echo "OPEN CONFLICTS:"; echo "$LEFT"; echo "solve them, git add, then: bash $HERE/regen.sh $1 \"$3\""; exit 2; }
exec bash $HERE/regen.sh "$1" "$3"
