#!/bin/bash
# static.sh <repo> : all static checks, two at a time, without run-all.js (which stops the test browsers of other agents). Reds are repeated alone at the end.
cd "$1" || exit 1; O=$(mktemp -d); ls dev-harness/*.static.e2e.js | xargs -n1 basename > $O/list
one(){ timeout 400 node dev-harness/$1 > "$2/$1.txt" 2>&1 && echo "ok $1" || echo "RED $1"; }; export -f one
xargs -a $O/list -P 2 -I{} bash -c 'one {} '"$O" > $O/result
for f in $(grep ^RED $O/result | cut -c5-); do echo "again alone: $(one $f $O)"; tail -5 $O/$f.txt; done
echo "$(grep -c ^ok $O/result) ok of $(wc -l < $O/list), first reds: $(grep -c ^RED $O/result)"
