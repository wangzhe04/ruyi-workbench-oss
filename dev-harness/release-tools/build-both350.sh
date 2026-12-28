#!/bin/bash
# build-both350.sh <product commit P> [check]: puts the packaging tree wb350 on P and builds slim, then full (about 1.5 and 8 minutes).
# "check" stops before anything is built. The logs are in C:/ry/out/build350-*.log.
export REL_ROOT='C:\ry\rel' RY_ROOT='C:\ry'
export PATH="/c/ry/publish-src/runtime/node:/c/Strawberry/c/bin:$PATH"
P=$1; [ -n "$P" ] || { echo "give the product commit: build-both350.sh <P> [check]"; exit 1; }
T=C:/ry/pack/wb350
git -C $T checkout -q -f --detach "$P" && git -C $T clean -fdq || exit 1
[ "$(git -C $T rev-parse HEAD)" = "$(git -C $T rev-parse "$P^{commit}")" ] || { echo "wb350 is not at $P"; exit 1; }
[ "$(git -C $T rev-parse HEAD:ruyi-workbench)" = "$(git -C C:/ry/w35 rev-parse HEAD:ruyi-workbench)" ] || { echo "C:/ry/w35 holds another product than $P"; exit 1; }
for v in slim full; do
  powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\ry\release\build350.ps1' -Variant $v -CheckOnly || exit 1
done
[ "$2" = check ] && exit 0
for v in slim full; do
  powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\ry\release\build350.ps1' -Variant $v > /c/ry/out/build350-$v.log 2>&1; e=$?
  echo "$v exit $e $(date +%H:%M)"; tail -n 3 /c/ry/out/build350-$v.log | cut -c1-260; [ $e -eq 0 ] || { grep -nE "Error|throw|refus|failed" /c/ry/out/build350-$v.log | tail -n 8 | cut -c1-300; exit $e; }
done
