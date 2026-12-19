'use strict';
const assert=require('node:assert/strict');
const cp=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const [pkgArg,outArg,sourceArg,head]=process.argv.slice(2);
const pkg=path.resolve(pkgArg),out=path.resolve(outArg),input=path.resolve(sourceArg);
const sha=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
function main() {
  fs.mkdirSync(out);
  const resources=path.join(pkg,'resources'),lockFile=path.join(resources,'media-runtime-sources.json'),runtime=path.join(pkg,'mcp','ai-computer-control');
  const lock=JSON.parse(fs.readFileSync(lockFile,'utf8')),schema=path.join(pkg,'tools','verify-media-artifacts.cjs');
  const node=path.join(pkg,'runtime','node','node.exe'),materials=path.join(resources,'media-runtime-sources');
  const receipt=JSON.parse(cp.execFileSync(node,[schema,runtime,materials],{cwd:pkg,encoding:'utf8',windowsHide:true,timeout:360000}));
  assert.equal(receipt.sourceProfile,'upstream-full-v1');
  assert.equal(receipt.runtimeArtifacts,4987);assert.equal(receipt.verifiedRuntimeBytes,413946142);assert.equal(receipt.verifiedSourceBytes,lock.artifacts.reduce((sum,r)=>sum+r.bytes,0));
  assert.equal(receipt.sourceArchiveVerified,true);assert.equal(receipt.dependencyFilesVerified,true);
  for(const k of ['installsPerformed','mediaProcessingEnabled','mediaEgressEnabled']) assert.equal(receipt[k],false);
  for(const r of lock.artifacts) {
    assert.equal(sha(path.join(materials,r.path)),r.sha256);assert.equal(sha(path.join(input,r.path)),r.sha256);
    assert.equal(fs.statSync(path.join(materials,r.path)).size,r.bytes);
  }
  const empty=path.join(out,'without-source');fs.mkdirSync(empty);
  const bad=cp.spawnSync(node,[schema,runtime,empty],{cwd:pkg,encoding:'utf8',windowsHide:true,timeout:90000});
  assert.equal(bad.status,1);assert.match(bad.stderr,/media\.component_missing/);
  const report={schema:1,sourceHead:head,variant:'full',runtime,sourceLockSha256:sha(lockFile),runtimeLockSha256:sha(path.join(resources,'media-runtime-dependencies.json')),sourceMaterialMatchesInput:true,artifacts:lock.artifacts,installedVerification:receipt,missingSource:{exitCode:bad.status,error:'media.component_missing'},pass:true};
  delete report.runtime;
  fs.writeFileSync(path.join(out,'receipt.json'),JSON.stringify(report,null,2)+'\n');
  console.log('Installed Full media inventory and source identities verified.');
}
main();
