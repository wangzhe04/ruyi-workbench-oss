#!/bin/bash
# units.sh <repo> <out folder> [parts=3] : every unit file, in parts side by side, each with an invented home; red files are repeated alone at the end
export RY_TMP="${RY_TMP:-/c/ry/t1228}"   # a folder on C: for temporary things, the tests need that
cd "$1" || exit 1; O="$2"; P=${3:-3}; mkdir -p "$O"; rm -f "$O"/*; export TEMP="$(cygpath -w $RY_TMP)" TMP="$(cygpath -w $RY_TMP)" RUYI_REAL_HOME="$(cygpath -w ~)"
ls dev-harness/unit/*.test.js > "$O/list"; N=$(wc -l < "$O/list")
run(){ h="$(cygpath -w $RY_TMP)\\unit-home-$1"; mkdir -p "$RY_TMP/unit-home-$1/AppData/Roaming" "$RY_TMP/unit-home-$1/AppData/Local"; shift
 USERPROFILE="$h" HOME="$h" APPDATA="$h\\AppData\\Roaming" LOCALAPPDATA="$h\\AppData\\Local" node --require ./dev-harness/lib/fixture-home-guard.js --require ./dev-harness/lib/unit-watchdog.cjs --test --test-concurrency=1 --test-reporter=tap "$@"; }
t0=$SECONDS; for k in $(seq 1 $P); do ( run $k $(awk "NR%$P==$((k-1))" "$O/list") > "$O/part$k.tap" 2>&1 ) & done; wait
grep -hE "^# (tests|pass|fail) " "$O"/part*.tap | awk '{s[$2]+=$3} END {for (k in s) printf "%s %d  ", k, s[k]; print ""}'
grep -hE "^not ok" "$O"/part*.tap | sed -E 's/^not ok [0-9]+ - //; s/ #.*//' | grep -oE "[A-Za-z0-9_.-]+\.test\.js" | sort -u > "$O/red-files"
grep -hE "location: '" "$O"/part*.tap | grep -oE "[A-Za-z0-9_.-]+\.test\.js" | sort | uniq > "$O/located" 2>/dev/null
awk '/^ *not ok/{f=1} f&&/location:/{print; f=0}' "$O"/part*.tap | grep -oE "[A-Za-z0-9_.-]+\.test\.js" | sort -u >> "$O/red-files"; sort -u -o "$O/red-files" "$O/red-files"
echo "$N files, $((SECONDS-t0)) s, red files: $(wc -l < "$O/red-files")"
while read -r f; do run 1 dev-harness/unit/$f > "$O/again-$f.tap" 2>&1 && echo "green alone: $f" || { echo "RED: $f"; grep -E "^ *not ok|^ +error:" "$O/again-$f.tap" | head -4 | cut -c1-240; }; done < "$O/red-files"
echo "DONE $((SECONDS-t0)) s"
