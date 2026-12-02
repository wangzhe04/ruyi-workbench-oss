'use strict';
// Replay the same two arms and retain only the known z01 fixture line as it arrived at the local provider.
const fs=require('node:fs'), path=require('node:path'), Module=require('node:module'), assert=require('node:assert/strict');
const original=path.join(__dirname,'wire.cjs');
const source=fs.readFileSync(original,'utf8');
const hook='return {requestSha256:sha(request.raw),memoryIds:links,';
const instrumented=`const target=members.find(m=>m.id==='z01');
      const targetLines=messages.flatMap(m=>m.text.split(/\\r?\\n/).filter(line=>line.includes('[z01](')).map(line=>({
        role:m.role, text:line.replace(/(\\[z01\\]\\()[^)]+(\\))/g,'$1<fixture-link>$2'),
        hasDescription:line.includes(target.description), hasTitle:line.includes(target.name)
      })));
      return {targetLines, requestSha256:sha(request.raw),memoryIds:links,`;
assert.equal(source.split(hook).length,2);
const runner=new Module(original,module);runner.filename=original;runner.paths=Module._nodeModulePaths(__dirname);
runner._compile(source.replace(hook,()=>instrumented),original);
