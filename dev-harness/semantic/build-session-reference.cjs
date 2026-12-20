'use strict';
// Regenerate the model-bound 768-float mean of the public anchor document vectors.
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const {anchors} = require('./admission-dev-corpus.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fingerprint = 'sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73';

async function main(pkg, output) {
  assert.ok(pkg, 'Usage: build-session-reference.cjs <extracted D5 package> [new float32 file]');
  assert.equal(anchors.length,32);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-anchor-build-'));
  process.env.RUYI_HOME=process.env.WIN_CLAUDE_WORKBENCH_HOME=temp;
  delete process.env.RUYI_SEMANTIC_GEMMA2_ROOT;
  delete process.env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256;
  process.env.RUYI_DISABLE_SEMANTIC='0';
  const server=path.resolve(pkg,'app/server.js'), mod=new Module(server,module);
  mod.filename=server; mod.paths=Module._nodeModulePaths(path.dirname(server));
  mod._compile(fs.readFileSync(server,'utf8')+'\nmodule.exports.referenceRuntime=SemanticRuntimeHooks;',server);
  const runtime=mod.exports.referenceRuntime;
  try {
    const until=Date.now()+90000;
    let ready;
    do {
      ready=await runtime.prepare({deadline:until});
      if(!ready.available)await new Promise(r=>setTimeout(r,150));
    } while(!ready.available && Date.now()<until);
    assert.equal(ready.modelFingerprint,fingerprint);
    const mean=new Float64Array(768);
    for(let at=0;at<anchors.length;at+=4){
      const docs=anchors.slice(at,at+4);
      const reply=await runtime.encode(docs,{role:'document',budgetMs:8000});
      assert.ok(reply.ok);
      assert.equal(reply.modelFingerprint,fingerprint);
      assert.equal(reply.vectors.length,docs.length);
      assert.equal(reply.truncated.length,docs.length);
      assert.ok(!reply.truncated.some(Boolean));
      for(const v of reply.vectors){
        assert.equal(v.length,mean.length);
        const norm=Math.hypot(...v);
        assert.ok(Number.isFinite(norm)&&norm>0);
        for(let i=0;i<mean.length;i++)mean[i]+=v[i]/norm/anchors.length;
      }
    }
    const bytes=Buffer.alloc(mean.length*4);
    mean.forEach((value,i)=>bytes.writeFloatLE(value,4*i));
    if(output)fs.writeFileSync(output,bytes,{flag:'wx'});
    else {
      const js=fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/src/06ha-semantic-retrieval.js'),'utf8');
      assert.ok(js.includes(bytes.toString('base64')),'embedded reference differs');
    }
    console.log(JSON.stringify({model:fingerprint,anchors:anchors.length,anchorsSha256:sha(JSON.stringify(anchors)),centroidSha256:sha(bytes),bytes:bytes.length}));
  } finally {await runtime.shutdown();fs.rmSync(temp,{recursive:true,force:true});}
}
main(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
