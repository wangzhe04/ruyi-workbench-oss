#!/bin/bash
RY="${RY_ROOT:-C:/ry}"   # 工作根目录
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"   # 本目录
# MUST BE TRUE BEFORE IT RUNS:
#  - $1 is the frozen product commit P; both ZIPs in wb350/ruyi-workbench/dist were built from it (build-both350.sh).
#  - everything that accept350.ps1 and accept350b.ps1 list at their top; $RY/out exists.
# chain350.sh <final commit> [check] - the binding acceptance on the final commit with both load smokes, then the one with the published 3.4.0 as the old
# version. "check" only looks whether everything is in place. It stops with a message (exit 1) at the first thing that is not right.
stop() { echo "chain350 STOP: $*"; exit 1; }
P=$1; [ -n "$P" ] || stop "give the product commit: chain350.sh <P>"
cd $RY/pack/wb350 || stop "no packaging tree"
[ "$(git rev-parse HEAD)" = "$(git rev-parse "$P^{commit}")" ] || stop "wb350 is not at $P (build-both350.sh puts it there)"
[ -z "$(git status --porcelain)" ] || { git status --porcelain | head -5; stop "the packaging tree is not clean"; }
if [ "$2" = check ]; then RY_CHECK_ONLY=1 powershell -NoProfile -ExecutionPolicy Bypass -File "$HERE/accept350.ps1"; a=$?; RY_CHECK_ONLY=1 powershell -NoProfile -ExecutionPolicy Bypass -File "$HERE/accept350b.ps1"; b=$?; [ $a -eq 0 ] && [ $b -eq 0 ] || stop "not ready"; exit 0; fi
for v in slim full; do [ -f ruyi-workbench/dist/Ruyi-$v.zip ] || stop "no Ruyi-$v.zip"; done
echo "checkout $(git rev-parse --short HEAD), packages $(sha256sum ruyi-workbench/dist/Ruyi-slim.zip | cut -c1-12) $(sha256sum ruyi-workbench/dist/Ruyi-full.zip | cut -c1-12) $(date +%H:%M)"
if [ "$2" != second ]; then
  powershell -NoProfile -ExecutionPolicy Bypass -File "$HERE/accept350.ps1" > $RY/out/accept350.final.txt 2>&1; e=$?
  last=$(tail -1 $RY/out/accept350.final.txt | tr -d '\r\000')
  echo "first round: exit $e, $last $(date +%H:%M)"
  if [ $e -ne 0 ] || [ "$last" != "ALL DONE" ]; then tail -12 $RY/out/accept350.final.txt | tr -d '\000'; stop "the first round failed, the second was not started ($RY/out/accept350.final.txt)"; fi
fi
powershell -NoProfile -ExecutionPolicy Bypass -File "$HERE/accept350b.ps1" "$RY/out/accept350.final.txt" > $RY/out/accept350b.txt 2>&1; e=$?
echo "second round: exit $e $(date +%H:%M)"; tail -3 $RY/out/accept350b.txt | tr -d '\000'
exit $e
