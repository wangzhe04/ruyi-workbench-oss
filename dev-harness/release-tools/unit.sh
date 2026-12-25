# unit.sh <repo> <concurrency> <files…>  — counts and red names from the TAP report, never an empty answer
cd "$1" || exit 1; c=$2; shift 2; o=$(mktemp); s=$SECONDS
node --test --test-concurrency=$c --test-reporter=tap "$@" > $o 2>&1; e=$?
grep -E "^# (tests|pass|fail|cancelled|skipped) " $o | tr '\n' ' '; echo "| exit $e, $((SECONDS-s)) s"; grep -E "^\s*not ok" $o | cut -c1-220 | head -20; [ $e = 0 ] || grep -E "^\s+(error|failureType):" $o | sort | uniq -c | head -8 | cut -c1-300; rm -f $o
