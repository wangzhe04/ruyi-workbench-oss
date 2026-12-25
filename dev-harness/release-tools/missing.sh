#!/bin/bash
# Before every freeze: which branches of a version hold commits that the release branch lacks.  bash missing.sh <repo> <ref> <pattern>
cd "$1" || exit 1; n=0
for b in $(git for-each-ref --format='%(refname:short)' refs/heads | grep -E "$3"); do git merge-base --is-ancestor $b $2 || { n=1; echo "MISSING in $2: $b $(git rev-parse --short $b)"; git log --no-merges --format="    %h %ad %s" --date=format:%H:%M $2..$b | cut -c1-150; }; done
[ $n = 0 ] && echo "nothing is missing in $2"; exit $n
