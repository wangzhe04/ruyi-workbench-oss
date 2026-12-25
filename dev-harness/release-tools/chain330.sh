#!/bin/bash
RY="${RY_ROOT:-C:/ry}"   # 工作根目录
REL_1222="${REL_ROOT:-C:/rel-1222}"
HERE="$(cd "$(dirname "$0")" && pwd -W 2>/dev/null || pwd)"   # 本目录
# MUST BE TRUE BEFORE IT RUNS:
#  - $1 is the frozen product commit P; both ZIPs in wb/ruyi-workbench/dist were built from it (build330.ps1 slim, then full).
#  - everything that accept330.ps1 and accept330b.ps1 list at their top; $RY/out exists.
# chain330.sh <final commit> - the binding acceptance on the final commit with both load smokes, then the one with the published 3.2.1 as the old version
# It stops with a message (exit 1) when P is missing, the checkout is not clean at P, a ZIP is missing or the first round did not end with ALL DONE:
# accept330b.ps1 waits for that line and would wait for ever without it.
stop() { echo "chain330 STOP: $*"; exit 1; }
P=$1; [ -n "$P" ] || stop "give the product commit: chain330.sh <P>"
cd $RY/pack/wb || stop "no packaging tree"
git checkout -q -f --detach "$P" || stop "cannot check out $P"
[ "$(git rev-parse HEAD)" = "$(git rev-parse "$P^{commit}")" ] || stop "HEAD is not $P"
[ -z "$(git status --porcelain)" ] || { git status --porcelain | head -5; stop "the packaging tree is not clean"; }
for v in slim full; do [ -f ruyi-workbench/dist/Ruyi-$v.zip ] || stop "no Ruyi-$v.zip"; done
echo "checkout $(git rev-parse --short HEAD), packages $(sha256sum ruyi-workbench/dist/Ruyi-slim.zip | cut -c1-12) $(sha256sum ruyi-workbench/dist/Ruyi-full.zip | cut -c1-12) $(date +%H:%M)"
powershell -NoProfile -ExecutionPolicy Bypass -File "$HERE/accept330.ps1" > $RY/out/accept330.final.txt 2>&1; e=$?
last=$(tail -1 $RY/out/accept330.final.txt | tr -d '\r')
echo "first round: exit $e, $last $(date +%H:%M)"
if [ $e -ne 0 ] || [ "$last" != "ALL DONE" ]; then tail -12 $RY/out/accept330.final.txt; stop "the first round failed, the second was not started ($RY/out/accept330.final.txt)"; fi
powershell -NoProfile -ExecutionPolicy Bypass -File "$HERE/accept330b.ps1" "$RY/out/accept330.final.txt" > $RY/out/accept330b.txt 2>&1; e=$?
echo "second round: exit $e $(date +%H:%M)"; tail -3 $RY/out/accept330b.txt
exit $e
