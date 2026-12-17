'use strict';
const fs=require('node:fs'),p=require('node:path'),c=require('node:crypto'),a=require('node:assert/strict');
const H=bytes=>c.createHash('sha256').update(bytes).digest('hex'),norm=file=>process.platform==='win32'?p.resolve(file).toLowerCase():p.resolve(file),fields=['dev','ino','mode','nlink','mtimeNs','ctimeNs'];
function physical(st){return Object.fromEntries(fields.map(k=>[k,String(st[k])]));}
function ancestors(file){const absolute=p.resolve(file),rows=[];let at=p.parse(absolute).root;for(const part of absolute.slice(at.length).split(p.sep).filter(Boolean)){const st=fs.lstatSync(at,{bigint:true});a.ok(st.isDirectory()&&!st.isSymbolicLink());a.equal(norm(fs.realpathSync.native(at)),norm(at));rows.push({file:at,dev:String(st.dev),ino:String(st.ino)});at=p.join(at,part);}return rows;}
function read(file,pin){return checkedFile(file,pin,false);}
// The previous server may have left a valid runtime.json. The new server
// publishes by rename. Discard a raced startup probe, never the checks on
// a completed read, a pinned backup, an authority file or a session.
function runtimeAtStartup(base){
 const result=checkedFile(p.join(base,'runtime.json'),undefined,true);
 return result?JSON.parse(result.bytes):null;
}
function checkedFile(file,pin,starting){
 const chain=ancestors(file),before=fs.lstatSync(file,{bigint:true});
 a.ok(before.isFile()&&!before.isSymbolicLink());a.equal(before.nlink,1n);
 a.equal(norm(fs.realpathSync.native(file)),norm(file));
 const replaced=st=>starting&&st.dev===before.dev&&st.ino!==before.ino&&
  st.isFile()&&!st.isSymbolicLink()&&st.nlink===1n;
 const fd=fs.openSync(file,'r');let bytes;
 try{
  const opened=fs.fstatSync(fd,{bigint:true});
  if(replaced(opened)){a.deepEqual(ancestors(file),chain);return null;}
  a.equal(opened.size,before.size);a.deepEqual(physical(opened),physical(before));
  bytes=fs.readFileSync(fd);
  const after=fs.fstatSync(fd,{bigint:true}),visible=fs.lstatSync(file,{bigint:true});
  if(replaced(visible)){a.deepEqual(ancestors(file),chain);return null;}
  for(const st of [after,visible]){a.equal(st.size,before.size);a.deepEqual(physical(st),physical(before));}
  a.deepEqual(ancestors(file),chain);
 }finally{fs.closeSync(fd);}
 const row={file:p.resolve(file),bytes:bytes.length,sha256:H(bytes),...physical(before)};
 if(pin){a.equal(row.bytes,pin.bytes);a.equal(row.sha256,pin.sha256);for(const k of fields)if(pin[k]!==undefined)a.equal(row[k],pin[k]);}
 return{bytes,row};
}
function json(file,pin){return JSON.parse(read(file,pin).bytes);}
function inventory(root,{directoryMetadata=false}={}){const files=[],directories=[];function walk(dir){const before=fs.lstatSync(dir,{bigint:true});a.ok(before.isDirectory()&&!before.isSymbolicLink());const entries=fs.readdirSync(dir).sort();directories.push({file:p.resolve(dir),dev:String(before.dev),ino:String(before.ino),...(directoryMetadata?physical(before):{}),entries});for(const n of entries){const f=p.join(dir,n),st=fs.lstatSync(f);if(st.isDirectory())walk(f);else files.push(read(f).row);}a.deepEqual(fs.readdirSync(dir).sort(),entries);const now=fs.lstatSync(dir,{bigint:true});a.equal(now.dev,before.dev);a.equal(now.ino,before.ino);}walk(root);return{files,directories};}
function samePinned(aRow,bRow){a.equal(aRow.bytes,bRow.bytes);a.equal(aRow.sha256,bRow.sha256);for(const k of fields)if(bRow[k]!==undefined)a.equal(aRow[k],bRow[k]);}
// The worker flag is a real readiness observation, not a constant: callers state
// which product generation they are witnessing instead of assuming one.
function assertStatus(value,{worker=false,lastResult=null,download=false,authority={mode:'plain',generation:0,id:null,sha256:null}}={}){
 a.equal(value?.ok,true);a.equal(value.lastResult,lastResult);a.deepEqual(value.capabilities,{worker,upload:true,download});
 a.equal(value.authority.mode,authority.mode);a.equal(value.authority.generation,authority.generation);
 a.equal(value.authority.id,authority.id);a.equal(value.authority.sha256,authority.sha256);a.equal(value.job,null);return value.authority;}
function assertNoKernelHooks(status,{worker=false}={}){a.equal(status.capabilities.worker,worker);a.equal(status.capabilities.download,false);a.equal(Object.hasOwn(status.capabilities,'crashClaim'),false);a.equal(Object.hasOwn(status.capabilities,'activation'),false);return true;}
function validateExternalCapture({prebuild,external,root,contract}){a.equal(norm(p.dirname(root.file)),norm(contract.temp));a.ok(p.basename(root.file).startsWith('r31-m3-upload-before-'));a.match(p.basename(root.file).slice('r31-m3-upload-before-'.length),/^[A-Za-z0-9]{6}$/);a.equal(norm(prebuild.file),norm(p.join(root.file,'prebuild-captured.json')));a.equal(norm(external.file),norm(p.join(root.file,'source-copy-proof.json')));a.deepEqual(root.entries,['prebuild-captured.json','source-copy-proof.json']);for(const pin of [prebuild,external]){a.ok(Number.isSafeInteger(pin.bytes)&&pin.bytes>0);a.match(pin.sha256,/^[a-f0-9]{64}$/);for(const k of ['dev','ino','mtimeNs','ctimeNs'])a.match(pin[k],/^\d+$/);}for(const k of ['dev','ino'])a.match(root[k],/^\d+$/);return true;}
function observeDifference(before,after){function diff(oldRows,newRows){const old=new Map(oldRows.map(r=>[norm(r.file),r])),now=new Map(newRows.map(r=>[norm(r.file),r]));return{removed:oldRows.filter(r=>!now.has(norm(r.file))).map(r=>r.file),added:newRows.filter(r=>!old.has(norm(r.file))).map(r=>r.file),changed:newRows.filter(r=>old.has(norm(r.file))&&JSON.stringify(r)!==JSON.stringify(old.get(norm(r.file)))).map(r=>({before:old.get(norm(r.file)),after:r}))};}return{...diff(before.files,after.files),directories:diff(before.directories,after.directories)};}
function validateCohortTarget({run,before,after,proof,contract}){
 a.equal(p.basename(run),contract.ownerLeaf);a.ok(p.basename(p.dirname(run)).startsWith(contract.allocationPrefix));a.match(p.basename(p.dirname(run)).slice(contract.allocationPrefix.length),/^[A-Za-z0-9]{6}$/);
 a.equal(before.serverAbsentAtCapture,true);a.equal(before.independentRootCapture,true);a.equal(before.files.length,131);a.equal(after.files.length,132);a.equal(norm(before.run),norm(run));a.equal(norm(after.run),norm(run));a.equal(norm(proof.run),norm(run));a.equal(norm(proof.allocation),norm(p.dirname(run)));a.equal(norm(proof.owner.run),norm(run));a.equal(norm(proof.owner.allocation),norm(p.dirname(run)));a.deepEqual(before.owner,proof.owner);a.equal(proof.sourceIdentitySha256,contract.sourceIdentitySha256);a.equal(proof.sourceReviewSha256,contract.sourceReviewSha256);a.equal(proof.sourceLeaves,127);a.equal(proof.modules,123);a.equal(proof.serverAbsent,true);a.equal(proof.nativeSha256,contract.nativeCohort);a.equal(proof.productionReady,false);a.equal(proof.actualGateExecuted,false);a.equal(proof.officialBuildExecuted,false);a.match(proof.owner.nonce,/^[a-f0-9]{64}$/);a.equal(proof.owner.sourceIdentitySha256,contract.sourceIdentitySha256);a.equal(proof.owner.sourceReviewSha256,contract.sourceReviewSha256);
 const manifest=norm(p.join(run,'runtime/app/src/manifest.json')),server=norm(p.join(run,'runtime/app/server.js'));const additions=after.files.filter(r=>!before.files.some(q=>norm(q.file)===norm(r.file)));a.equal(additions.length,1);a.equal(norm(additions[0].file),server);for(const row of before.files){const got=after.files.find(q=>norm(q.file)===norm(row.file));a.ok(got);if(norm(row.file)!==manifest)samePinned(got,row);}a.equal(after.directories.length,before.directories.length);for(const dir of before.directories){const got=after.directories.find(r=>norm(r.file)===norm(dir.file));a.ok(got);a.equal(got.dev,dir.dev);a.equal(got.ino,dir.ino);a.deepEqual(got.entries,norm(dir.file)===norm(p.dirname(server))?[...dir.entries,'server.js'].sort():dir.entries);}
 a.equal(contract.rows.length,130);for(const row of contract.rows){a.ok(!row.relative.includes('..'));const got=after.files.find(r=>norm(r.file)===norm(p.join(run,...row.relative.split('/'))));a.ok(got,row.relative);a.equal(got.bytes,row.bytes,row.relative);a.equal(got.sha256,row.sha256,row.relative);}
 const expected=new Set([...contract.rows.map(r=>norm(p.join(run,...r.relative.split('/')))),norm(p.join(run,'owner.json')),norm(p.join(run,'source-copy-proof.json'))]);a.equal(expected.size,132);a.deepEqual(after.files.map(r=>norm(r.file)).sort(),[...expected].sort());return true;
}
function loadRootAdmission(file,sha256,contract){
 a.match(sha256,/^[a-f0-9]{64}$/);const b=read(file);a.equal(b.row.sha256,sha256);const v=JSON.parse(b.bytes);a.equal(v.schema,1);a.equal(v.kind,'ROOT_REVIEWED_M3_FULL_SERVE_UPLOAD_ACTUAL');a.equal(v.cohortSha256,H(Buffer.from(JSON.stringify(contract,null,2)+'\n')));a.equal(norm(v.repo),norm(contract.repo));a.equal(norm(p.dirname(p.dirname(v.run))),norm(contract.temp),'runtime owned directory must be direct allocation under originalTemp');
 validateExternalCapture({prebuild:v.prebuild,external:v.externalProof,root:v.prebuildRoot,contract});const externalRootStat=fs.lstatSync(v.prebuildRoot.file,{bigint:true});a.ok(externalRootStat.isDirectory()&&!externalRootStat.isSymbolicLink());a.equal(String(externalRootStat.dev),v.prebuildRoot.dev);a.equal(String(externalRootStat.ino),v.prebuildRoot.ino);a.deepEqual(fs.readdirSync(v.prebuildRoot.file).sort(),v.prebuildRoot.entries);
 const bound=[b.row],bind=row=>{a.ok(row&&p.isAbsolute(row.file));a.match(row.sha256,/^[a-f0-9]{64}$/);for(const k of ['dev','ino','mtimeNs','ctimeNs'])a.match(row[k],/^\d+$/);const got=read(row.file,row);bound.push(got.row);return JSON.parse(got.bytes);};
 const before=bind(v.prebuild),after=bind(v.postbuild),proofBytes=read(p.join(v.run,'source-copy-proof.json'));a.equal(proofBytes.row.sha256,before.sourceCopyProofSha256);a.equal(proofBytes.row.sha256,v.sourceCopyProofSha256);bound.push(proofBytes.row);const proof=JSON.parse(proofBytes.bytes);validateCohortTarget({run:v.run,before,after,proof,contract});
 a.ok(before.externalProofCopy);a.equal(norm(before.externalEvidenceRoot),norm(v.prebuildRoot.file));a.equal(before.externalEvidenceRootIdentity.exists,true);a.equal(norm(before.externalEvidenceRootIdentity.full),norm(v.prebuildRoot.file));a.equal(before.externalEvidenceRootIdentity.leaf.dev,v.prebuildRoot.dev);a.equal(before.externalEvidenceRootIdentity.leaf.ino,v.prebuildRoot.ino);for(const row of before.externalEvidenceRootIdentity.chain){const st=fs.lstatSync(row.file,{bigint:true});a.ok(st.isDirectory()&&!st.isSymbolicLink());a.equal(String(st.dev),row.dev);a.equal(String(st.ino),row.ino);}a.equal(norm(before.externalProofCopy.file),norm(v.externalProof.file));a.equal(before.externalProofCopy.sha256,before.sourceCopyProofSha256);for(const k of ['bytes','sha256',...fields])a.ok(Object.hasOwn(before.externalProofCopy,k),'NEW qualified external-copy field '+k);const external=read(v.externalProof.file,v.externalProof);samePinned(external.row,before.externalProofCopy);a.equal(external.row.sha256,before.sourceCopyProofSha256);a.ok(external.bytes.equals(proofBytes.bytes));bound.push(external.row);const owner=read(p.join(v.run,'owner.json'));a.equal(owner.row.sha256,proof.ownerSha256);a.deepEqual(JSON.parse(owner.bytes),proof.owner);bound.push(owner.row);
 // These externally selected review hashes are recorded, not caller booleans
 // that manufacture component authority. ROOT must separately approve actual.
 bind(v.preparerIdentity);bind(v.preparerReview);bind(v.builtReview);a.equal(norm(v.preparerEntry),norm(p.join(p.dirname(v.preparerIdentity.file),'prepare-upload.cjs')));const stages=v.officialStages;a.equal(stages.length,3);let previous=Date.parse(before.capturedAt);a.ok(Number.isFinite(previous));for(let i=0;i<stages.length;i++){const start=bind(stages[i].start),end=bind(stages[i].process);a.equal(end.code,0);a.equal(end.signal,null);a.equal(end.timeout,false);a.equal(end.cleanup,null);a.equal(end.spawnError,null);a.ok(Number.isSafeInteger(start.pid)&&start.pid>0);a.equal(start.pid,end.pid);a.equal(start.node,contract.node.version);a.equal(end.node,contract.node.version);a.notEqual(end.modeledOnly,true);a.ok(Number.isSafeInteger(end.elapsedMs)&&end.elapsedMs>=0);a.ok(start.started>=previous);previous=start.started+end.elapsedMs;a.equal(norm(start.file),norm(i<2?p.join(v.run,'runtime/app/build.js'):v.preparerEntry));if(i===0)a.deepEqual(start.args,[]);if(i===1)a.deepEqual(start.args,['--check']);if(i===2)a.deepEqual(start.args,['--inspect-built',v.run,v.prebuild.file,v.prebuild.sha256,'--root-reviewed-m3-production-upload-source-only',v.preparerIdentity.sha256]);const log=read(stages[i].log.file,stages[i].log);bound.push(log.row);}
 for(const row of [...proof.directories,...before.allocationIdentity.chain]){const st=fs.lstatSync(row.file,{bigint:true});a.ok(st.isDirectory()&&!st.isSymbolicLink());a.equal(String(st.dev),row.dev);a.equal(String(st.ino),row.ino);}
 for(const row of after.files){const got=read(row.file,row);bound.push(got.row);}const current=inventory(p.dirname(v.run));a.deepEqual(current.files,after.files.map(r=>{const got=read(r.file,r).row;return got;}));a.deepEqual(current.directories,after.directories);for(const row of contract.helperRows){const got=read(p.join(v.repo,...row.relative.split('/')),row);bound.push(got.row);}a.equal(norm(process.execPath),norm(contract.node.file));const node=read(process.execPath,contract.node);a.equal(process.version,contract.node.version);bound.push(node.row);
 const server=p.join(v.run,'runtime/app/server.js'),src=p.join(v.run,'runtime/app/src'),fixed=bound.map(r=>({...r}));return{repo:v.repo,run:v.run,server,src,proofSha256:proofBytes.row.sha256,sourceIdentitySha256:contract.sourceIdentitySha256,sourceReviewSha256:contract.sourceReviewSha256,boundFiles:fixed,initialRuntime:current,recheck(){for(const row of fixed)read(row.file,row);const externalNow=fs.lstatSync(v.prebuildRoot.file,{bigint:true});a.equal(String(externalNow.dev),v.prebuildRoot.dev);a.equal(String(externalNow.ino),v.prebuildRoot.ino);a.deepEqual(fs.readdirSync(v.prebuildRoot.file).sort(),v.prebuildRoot.entries);const now=inventory(p.dirname(v.run));a.deepEqual(now,current);return{sameInputs:true,files:fixed.length,runtimeFiles:132};}};
}
function loadProductTarget(harness){
 const repo=p.resolve(harness,'..'),server=p.join(repo,'ruyi-workbench/app/server.js'),src=p.join(repo,'ruyi-workbench/app/src');
 const manifestRead=read(p.join(src,'manifest.json')),manifest=JSON.parse(manifestRead.bytes);
 a.ok(Array.isArray(manifest.modules)&&manifest.modules.length);
 const parts=manifest.modules.map(r=>read(p.join(src,r.file))),serverRead=read(server);
 const concatenate=values=>Buffer.concat(values.flatMap((b,i)=>i?[Buffer.from('\n'),b]:[b]));
 a.ok(serverRead.bytes.equals(concatenate(parts.map(part=>part.bytes))),'app/server.js is not the assembly of app/src/manifest.json: the checked-in build is stale, run the official build');
 const tree=inventory(src);
 // Link the assembly capture to the later inventory before issuing a target.
 // Neither capture may silently become a new baseline for the other.
 for(const captured of [manifestRead,...parts]){
  const row=tree.files.find(r=>norm(r.file)===norm(captured.row.file));
  a.ok(row,'assembled input missing from source inventory');samePinned(row,captured.row);
 }
 const helperNames=['lib/self-isolate-home.js','lib/fixture-home.js','lib/fixture-home-guard.js','lib/release-checks.js','lib/kill-own-tree.js','lib/harness.js','free-port.js','lib/work-data-production-upload-core.js','lib/work-data-production-upload-process.js','work-data-production-upload.e2e.js','work-data-production-maintenance.e2e.js','work-data-production-restore.e2e.js','lib/work-data-production-maintenance-outer-job.ps1'];
 const files=[serverRead.row,...tree.files,read(p.join(repo,'ruyi-workbench/app/build.js')).row,read(p.join(repo,'ruyi-workbench/package.json')).row,read(process.execPath).row,...helperNames.map(n=>read(p.join(harness,n)).row)];
 // 1 server + every app/src input + build.js + package.json + node + the harness
 // helpers above: the files that actually execute these candidates are pinned
 // too, so no executing input can drift outside target.recheck. The helper count
 // stays a literal so a silent addition is caught here; the source count is
 // derived because the product legitimately grows. Current composition:
 // 129 app/src files + 13 harness inputs + 4 fixed (server, build.js, package.json,
 // node) = 146 pinned execution inputs; the total is derived, never written down.
 a.equal(helperNames.length,13,'harness execution inputs');
 a.equal(files.length,4+tree.files.length+helperNames.length,'pinned execution inputs');
 // Execution inputs are the actual bytes read above. The digest is derived only
 // from their canonical path, size and content hash, so it cannot be fabricated
 // from a caller boolean and stays independent of the external review hashes.
 const executionInputSha256=rows=>H(Buffer.from(JSON.stringify([...rows].map(row=>({file:norm(row.file),bytes:row.bytes,sha256:row.sha256})).sort((left,right)=>left.file<right.file?-1:left.file>right.file?1:0))));
 const executionSha256=executionInputSha256(files);
 const target={repo,server,src,run:p.join(repo,'ruyi-workbench'),boundFiles:files,executionInputSha256:executionSha256,sourceIdentitySha256:null,sourceReviewSha256:null,recheck(){
  const reread=files.map(row=>read(row.file,row).row);
  read(manifestRead.row.file,manifestRead.row);
  const currentParts=parts.map(part=>read(part.row.file,part.row).bytes);
  a.ok(read(server,serverRead.row).bytes.equals(concatenate(currentParts)),'selected build differs from pinned source assembly');
  a.deepEqual(inventory(src),tree);
  a.equal(executionInputSha256(reread),executionSha256,'execution input digest changed');
  return{sameInputs:true,files:files.length,productSource:true,executionInputSha256:executionSha256};
 }};
 target.recheck();return target;
}
function maintenanceProgressDiagnostic(job,{elapsedMs,listener=null,workerReady=null,resultMatches=null}={}){
 const safe=value=>typeof value==='string'?value:null;
 const phase=safe(job?.phase),code=safe(job?.error),state=safe(job?.state);
 return {elapsedMs:Number.isSafeInteger(elapsedMs)&&elapsedMs>=0?elapsedMs:null,
  listener:['cold','warm','none','other','error'].includes(listener)?listener:null,
  state:['handoff','running','failed','uncertain','complete','succeeded','published','verified'].includes(state)?state:null,
  phase:phase&&/^[a-z][a-z0-9-]{0,63}$/.test(phase)?phase:null,
  code:code&&/^work_data(?:_[a-z0-9]+)*\.[a-z0-9_.]{1,120}$/.test(code)?code:null,
  workerReady:typeof workerReady==='boolean'?workerReady:null,resultMatches:typeof resultMatches==='boolean'?resultMatches:null};
}
module.exports={maintenanceProgressDiagnostic,H,norm,physical,read,json,runtimeAtStartup,inventory,samePinned,assertStatus,assertNoKernelHooks,observeDifference,validateExternalCapture,validateCohortTarget,loadRootAdmission,loadProductTarget};
