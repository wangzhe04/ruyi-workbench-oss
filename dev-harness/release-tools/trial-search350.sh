#!/bin/bash
# trial-search350.sh : slim package from what wb350 holds, then the 700 sealed questions once more (by path, never printed). A trial before the release:
# does 3.5 give the result of 3.3.0 for every question? Nothing may be tuned by it. Writes C:/ry/sg350/F/repeat-*.json and C:/ry/out/search350-trial.log.
export REL_ROOT='C:\ry\rel' RY_ROOT='C:\ry' RY_TRIAL=1; export PATH="/c/ry/publish-src/runtime/node:/c/Strawberry/c/bin:$PATH"
powershell -NoProfile -ExecutionPolicy Bypass -File 'C:\ry\release\build350.ps1' -Variant slim > /c/ry/out/build350-slim.log 2>&1 || { tail -5 /c/ry/out/build350-slim.log; exit 1; }
tail -1 /c/ry/out/build350-slim.log
E=docs/optimization-plan/evidence/semantic-retrieval-20261116/v330-search-groups-20261226-second; F=C:/ry/sg350/F
mkdir -p C:/ry/sg350 && [ -d $F ] || cp -r C:/ry/w34/$E $F
[ -f $F/material.json ] || cp C:/ry/w33/$E/material.json $F/material.json
cd C:/ry/sg340/measure && node dev-harness/search-groups/search-groups.cjs repeat 'C:\ry\pack\wb350\ruyi-workbench\dist\Ruyi-slim' 'C:\ry\sg350\F' > /c/ry/out/search350-trial.log 2>&1; echo "repeat exit $?"
node -e "const f=require('fs'),p=require('path'),d='C:/ry/sg350/F',r=n=>JSON.parse(f.readFileSync(p.join(d,n)));const n=f.readdirSync(d).filter(x=>/^repeat-/.test(x)).map(x=>[f.statSync(p.join(d,x)).mtimeMs,x]).sort((a,b)=>b[0]-a[0])[0][1];console.log(n,Object.keys(r(n)).join(' '))"
