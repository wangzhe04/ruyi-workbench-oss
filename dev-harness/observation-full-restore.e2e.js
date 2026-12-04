'use strict';
// Real 13ak -> 01ab restore and fresh-process application reads. Only the OS
// protector/ownership/flush adapters are synthetic; records, backup, key recovery,
// HMAC owner proofs, session loading and observation tools are production code.
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),cp=require('node:child_process'),Module=require('node:module'),assert=require('node:assert/strict');
const {constBlock}=require('./lib/source-slice'),{releaseEnvironment}=require('./lib/release-checks');
const nativePackage=process.env.RUYI_SR6_NATIVE_PACKAGE;
const app=nativePackage?path.resolve(nativePackage,'app'):path.resolve(__dirname,'../ruyi-workbench/app'),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const password='synthetic observation restore password only';
function protector(key){return{supported:()=>true,helperMayStillRun:()=>false,async run(op,bytes,entropy){
 if(op==='protect'){const nonce=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(entropy);return Buffer.concat([nonce,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);}
 const decipher=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));decipher.setAAD(entropy);decipher.setAuthTag(bytes.subarray(-16));return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]);
}};}
function application(native){
 let source=fs.readFileSync(path.join(app,'server.js'),'utf8');
 if(nativePackage){
  assert.equal(process.platform,'win32','native restore requires Windows');
  assert.equal(fs.realpathSync.native(process.execPath).toLowerCase(),fs.realpathSync.native(path.resolve(nativePackage,'runtime/node/node.exe')).toLowerCase(),'run with the packaged Node');
 }else{
  const original=constBlock(source,'LocalSecretCrypto');assert.ok(original.startsWith('const LocalSecretCrypto ='));
  globalThis.__observationRestoreProtector=native;
  source=source.replace(original,'const LocalSecretCrypto = globalThis.__observationRestoreProtector;');
 }
 const mod=new Module(path.join(app,'server.js'),module);mod.filename=path.join(app,'server.js');mod.paths=Module._nodeModulePaths(app);
 mod._compile(source+'\nmodule.exports.__test={LocalSecretCrypto,PrivacyCore,PrivacyGateway,workDataKeys,runAutoCompaction,journalReadObservationOwners,journalJsonStore,createSessionFullTextSource,journalObservationSnapshotCommitted,WorkDataFullSnapshot,WorkDataColdOperations,WorkDataRecovery,WorkDataManifest,ExternalBotCredentials};',mod.filename);
 delete globalThis.__observationRestoreProtector;return mod.exports;
}
async function child(mode){
 const srv=application(protector(Buffer.from(process.env.RUYI_OBSERVATION_PROTECTOR,'hex'))),a=srv.__test;
 const vaultIdentity=async()=>{const snapshot=await a.PrivacyCore.configHooks.snapshotForWorkDataRecovery();assert.ok(snapshot);try{return{instanceId:snapshot.lease.instanceId,masterSha256:hash(snapshot.lease.key)};}finally{snapshot.lease.release();}};
 if(mode==='--seed'){
  const key=await a.workDataKeys.ensure();key.fill(0);
  await srv.mutateConfig(config=>Object.assign(config,{credentialEncryptionV1:true,privacyModeV1:'enhanced',privacyRulesV1:[{id:'restore-pin',kind:'literal',value:'3141',category:'INTERNAL'}]}));
  const session=await srv.createSession({title:'synthetic restore evidence',cwd:process.env.RUYI_HOME});session.turnSeq=7;session.messages=[{id:'restore-original',role:'user',turnSeq:1,content:'restore publicneedle 3141; exact receipt=7.'}];
  session.providerHistory=[{role:'user',content:'retained task'},{role:'assistant',content:'',tool_calls:[{id:'tool1',type:'function',function:{name:'file_read',arguments:'{}'}}]},{role:'tool',tool_call_id:'tool1',content:'restore cobalt '+ 'filler '.repeat(300)+'exact amount 3471.25 CNY '+'tail '.repeat(400)},{role:'assistant',content:'done'},...Array.from({length:6},(_,i)=>({role:i%2?'assistant':'user',content:'continuation'}))];
  await srv.saveSession(session);const history=session.providerHistory;
  const effective=await srv.readConfig();
  assert.equal(effective.privacyPolicyRecoveryRequiredV1===true,false,'policy recovery required after managed configuration write');
  assert.equal(effective.workDataEncryptionV1,true,'WorkData encryption was not effective after managed configuration write');
  assert.equal(effective.privacyModeV1,'enhanced');
  const selected=await a.createSessionFullTextSource().inspect(session.id);
  assert.ok(selected?.head?.createdAt===session.createdAt,'committed session anchor unavailable before compaction');
  assert.equal(await a.journalObservationSnapshotCommitted(session.id,selected.head,hash(JSON.stringify(history))),true,'committed provider journal cannot authorize durable snapshot before compaction');
  const compact=await a.runAutoCompaction({history,privacyHistoryOwner:session,scope:'main',provider:{id:'p'},model:'m',sys:'',tools:[],config:{runtimeObservationReducerV1:true,runtimeObservationRecallV1:true},budget:1000,window:10000,watermark:0,snapshot:async()=>{const prefix=await srv.writeHistorySnapshot(session.id,session.turnSeq,history,true);assert.match(prefix,/^history:\d+:[a-f0-9]{16}$/,'encrypted snapshot was not written');return prefix;},onEvent:()=>{}});
  assert.equal(compact.compacted,true);const owner=await a.journalReadObservationOwners(session.id);assert.equal(owner?.items?.length,1,'durable owner was not published for committed encrypted snapshot');
  await srv.saveSession(session);
  const lease=await a.workDataKeys.snapshot();let identity;try{identity={instanceId:lease.instanceId,masterSha256:hash(lease.key)};}finally{lease.release();}
  const config=await srv.readConfig(),message=await a.PrivacyGateway.run(session.id,config,async()=>{const result=await srv.toolCall('observation_recall',{query:'publicneedle'},{session,sessionId:session.id,mainTurn:true}),hit=result.candidates.find(row=>row.kind==='message');assert.ok(hit?.messageRef.startsWith('message:v2:'));const model=await a.PrivacyGateway.modelToolResult(result);assert.ok(model.ok&&model.candidates.some(row=>row.snippet.includes('[[RUYI_PVT:')));return{ref:hit.messageRef,offset:hit.offset};});
  return{sessionId:session.id,createdAt:session.createdAt,message,vault:await vaultIdentity(),ownerSha256:hash(Buffer.from(JSON.stringify(owner))),...identity};
 }
 const sessionId=process.env.RUYI_OBSERVATION_SESSION;
 try{
  const session=await srv.loadSession(sessionId),owner=await a.journalReadObservationOwners(sessionId),lease=await a.workDataKeys.snapshot();let identity;
  try{identity={instanceId:lease.instanceId,masterSha256:hash(lease.key)};}finally{lease.release();}
  const config=await srv.readConfig(),reads=await a.PrivacyGateway.run(sessionId,config,async()=>{
   const ctx={session,sessionId,mainTurn:true},found=await srv.toolCall('observation_recall',{query:'3471.25'},ctx);assert.equal(found.ok,true);
   const hit=found.candidates.find(row=>row.rawRef?.startsWith('history:')&&row.snippet.includes('3471.25'));assert.ok(hit,JSON.stringify(found));
   const page=await srv.toolCall('observation_recall',{rawRef:hit.rawRef,offset:hit.offset,maxChars:1000},ctx);assert.equal(page.ok,true);assert.match(page.content,/3471\.25/);
   const original=await srv.toolCall('observation_recall',{messageRef:process.env.RUYI_OBSERVATION_MESSAGE_REF,offset:Number(process.env.RUYI_OBSERVATION_MESSAGE_OFFSET),maxChars:1000},ctx);assert.equal(original.ok,true);assert.match(original.content,/receipt=7/);assert.ok(!original.content.includes('3141'));const protectedPage=await a.PrivacyGateway.modelToolResult(original);assert.equal(protectedPage.ok,true);assert.ok(protectedPage.content.includes('[[RUYI_PVT:'));
   const ref=process.env.RUYI_OBSERVATION_MESSAGE_REF,readRef=()=>srv.toolCall('observation_recall',{messageRef:ref},ctx);
   const prevGeneration=session.rewindGen;session.rewindGen=(Number(prevGeneration)||0)+1;
   try{await assert.rejects(readRef,{code:'observation_recall.source_unavailable'});}finally{session.rewindGen=prevGeneration;}
   const source=session.messages.find(row=>row.id==='restore-original');assert.ok(source);
   const originalContent=source.content;
   try{
    source.content=originalContent.replace('receipt=7','receipt=8');assert.notEqual(source.content,originalContent);await srv.saveSession(session);
    await assert.rejects(readRef,{code:'observation_recall.source_changed'});
   }finally{source.content=originalContent;await srv.saveSession(session);}
   const control=await readRef();assert.equal(control.ok,true);assert.match(control.content,/receipt=7/);
   return{persistence:found.coverage.persistence,message:{readExact:true,projected:true,rewindRejected:true,sourceRejected:true}};
  });
  const other=await srv.createSession({title:'other restored session',cwd:process.env.RUYI_HOME});other.turnSeq=1;other.messages=[{role:'user',id:'other',turnSeq:1,content:'restore publicneedle 3141; exact receipt=7.'}];await srv.saveSession(other);
  await a.PrivacyGateway.run(other.id,config,()=>assert.rejects(()=>srv.toolCall('observation_recall',{messageRef:process.env.RUYI_OBSERVATION_MESSAGE_REF},{session:other,sessionId:other.id,mainTurn:true}),{code:'observation_recall.invalid_ref'}));
  const crossSessionRejected=true;
  return{ok:true,createdAt:session.createdAt,crossSessionRejected,message:reads.message,vault:await vaultIdentity(),ownerSha256:hash(Buffer.from(JSON.stringify(owner))),persistence:reads.persistence,readExact:true,...identity};
 }catch(error){if(mode==='--wrong-protector')return{ok:false,code:error.code||error.message};throw error;}
}
function nativeIdentity(){
 const who=cp.spawnSync(path.join(process.env.SystemRoot,'System32','whoami.exe'),['/user','/fo','csv','/nh'],{encoding:'utf8',windowsHide:true});
 assert.equal(who.status,0,'Windows user identity unavailable');const sid=who.stdout.match(/S-1-\d+(?:-\d+)+/i)?.[0];assert.ok(sid);
 return{sidSha256:hash(sid.toUpperCase()),hostnameSha256:hash(os.hostname().toLowerCase())};
}
async function main(handoff,transfer){
 if(handoff){assert.ok(nativePackage && transfer,'handoff requires the native package and transfer directory');transfer=path.resolve(transfer);}
 const temporaryParent=fs.realpathSync.native(os.tmpdir()),originalEnv={...process.env};let receipt;
 const root=await fsp.mkdtemp(path.join(temporaryParent,'ruyi-observation-full-restore-')),base=path.join(root,'source'),target=path.join(root,'restored'),aKey=crypto.randomBytes(32),bKey=crypto.randomBytes(32),config={configSchema:9,permissionMode:'bypass',runtimeObservationReducerV1:true,runtimeObservationRecallV1:true,autoImportClaudeCodeMcp:false,workDataEncryptionV1:true};
 const childRun=(mode,data,key,sessionId,message)=>{
  const env={...releaseEnvironment(path.join(root,mode.slice(2)+'-home'),data),RUYI_DISABLE_SEMANTIC:'1',RUYI_OBSERVATION_PROTECTOR:key.toString('hex'),RUYI_OBSERVATION_SESSION:sessionId||'',RUYI_OBSERVATION_MESSAGE_REF:message?.ref||'',RUYI_OBSERVATION_MESSAGE_OFFSET:String(message?.offset||0)};
  const result=cp.spawnSync(process.execPath,[__filename,mode],{env,encoding:'utf8',timeout:45000,maxBuffer:4*1024*1024});
  assert.equal(result.status,0,result.stderr||result.stdout);return JSON.parse(result.stdout.trim());
 };
 try{
  await fsp.mkdir(base);await fsp.writeFile(path.join(base,'config.json'),JSON.stringify(config));
  const incoming=handoff==='--handoff-restore'?JSON.parse(await fsp.readFile(path.join(transfer,'expected.json'),'utf8')):null;
  const seeded=incoming?incoming.seeded:childRun('--seed',base,aKey);
  assert.match(seeded.sessionId,/^sess_[a-f0-9]{16}$/);
  const env=releaseEnvironment(path.join(root,'parent-home'),base);for(const key of Object.keys(process.env))if(!Object.hasOwn(env,key))delete process.env[key];Object.assign(process.env,env,{RUYI_DISABLE_SEMANTIC:'1'});
  const srv=application(protector(aKey)),api=srv.__test,sourceOwner={roots:[base]},owned=new Set([sourceOwner]);
  const sourceSnapshot=api.WorkDataFullSnapshot.create({base,ownership:sourceOwner,assertExclusive:owner=>owned.has(owner),protector:api.LocalSecretCrypto,externalOwner:options=>api.ExternalBotCredentials.create(options)});
  const upload=path.join(root,'upload.ruyi-backup'),backups=path.join(root,'backups');
  const files=['sessions/'+seeded.sessionId+'.provider.ndjson','checkpoints/'+seeded.sessionId+'/observation-owners-v1.json'];
  const headerFile='work-data-key-v1.json';
  const initialHeader=incoming?incoming.headerSha256:hash(await fsp.readFile(path.join(base,headerFile)));
  const originals=incoming?incoming.fileHashes:await Promise.all(files.map(async name=>hash(await fsp.readFile(path.join(base,name)))));
  const bytes=incoming?await fsp.readFile(path.join(transfer,'portable.ruyi-backup')):Buffer.from((await sourceSnapshot.seal({password,appVersion:JSON.parse(await fsp.readFile(path.join(app,'../package.json'),'utf8')).version,generation:0})).serialized);
  const backupSha256=hash(bytes),serverSha256=hash(await fsp.readFile(path.join(app,'server.js')));
  if(handoff==='--handoff-export'){
   await fsp.mkdir(transfer);await fsp.writeFile(path.join(transfer,'portable.ruyi-backup'),bytes,{flag:'wx'});
   const expected={schema:1,backupSha256,serverSha256,identity:nativeIdentity(),seeded,headerSha256:initialHeader,fileHashes:originals};
   await fsp.writeFile(path.join(transfer,'expected.json'),JSON.stringify(expected)+'\n',{flag:'wx'});
   console.log(JSON.stringify({status:'PASS',phase:'export',backupSha256,serverSha256,expectedSha256:hash(await fsp.readFile(path.join(transfer,'expected.json'))),sourceIdentity:expected.identity}));
   return;
  }
  if(incoming){
   assert.equal(incoming.schema,1);assert.equal(serverSha256,incoming.serverSha256);assert.equal(backupSha256,incoming.backupSha256);
   assert.notDeepEqual(nativeIdentity(),incoming.identity,'cross-identity restore requires a second Windows user or machine');
  }
  await fsp.mkdir(backups);await fsp.writeFile(upload,bytes);const stat=await fsp.lstat(upload,{bigint:true}),phases=[];let verified=null,restores=0;
  const host={async acquire(roots){const owner={roots,async release(){assert.equal(owned.delete(owner),true);}};owned.add(owner);return owner;},async flush(){},helperMayStillRun:()=>false,progress:value=>phases.push(value.phase),
   fullSnapshot(base,ownership,assertExclusive){const real=api.WorkDataFullSnapshot.create({base,ownership,assertExclusive,protector:nativePackage?api.LocalSecretCrypto:protector(bKey),externalOwner:options=>api.ExternalBotCredentials.create(options)});return{seal:real.seal,restore:async args=>{restores++;return real.restore(args);}};},
   async verifyFresh(value){assert.equal([...owned].some(owner=>owner.roots.includes(value.target)),false);
    // A legitimate source-rewrite control below re-encrypts the journal. Compare the
    // restored bytes before the new application is allowed to perform that write.
    for(const [index,relative] of files.entries())assert.equal(hash(await fsp.readFile(path.join(value.target,relative))),originals[index]);
    verified=childRun('--verify',value.target,bKey,seeded.sessionId,seeded.message);return verified.ok===true;},
   async verifyDisposableNativeTree(){throw Error('restore must not enter disposable export cleanup');},async captureRehearsal(){throw Error('restore must not rehearse export');},migrationFactory(){throw Error('restore must preserve recovered master, not migrate');}
  };
  const result=await api.WorkDataColdOperations.create(host).execute({id:'a'.repeat(48),base,operation:'restore',password,ownership:sourceOwner,assertExclusive:owner=>owned.has(owner),expectedAuthority:{generation:0,id:null,mode:'encrypted',sha256:null},upload:{bytes:Number(stat.size),identity:{dev:String(stat.dev),ino:String(stat.ino)}},paths:{backupDirectory:backups,targetDirectory:target,uploadFile:upload,uploadSha256:backupSha256}});
  assert.equal(result.state,'verified');assert.equal(result.activation,'separate-fresh-root');assert.equal(restores,1);assert.equal(owned.size,1);
  assert.equal(verified.createdAt,seeded.createdAt);assert.deepEqual(verified.vault,seeded.vault);assert.equal(verified.crossSessionRejected,true);assert.deepEqual(verified.message,{readExact:true,projected:true,rewindRejected:true,sourceRejected:true});assert.equal(verified.instanceId,seeded.instanceId);assert.equal(verified.masterSha256,seeded.masterSha256);assert.equal(verified.ownerSha256,seeded.ownerSha256);assert.equal(verified.persistence,'journal-owner');assert.equal(verified.readExact,true);
  assert.notEqual(hash(await fsp.readFile(path.join(target,headerFile))),initialHeader);
  if(!incoming)assert.equal(hash(await fsp.readFile(path.join(base,headerFile))),initialHeader);
  const restarted=childRun('--verify',target,bKey,seeded.sessionId,seeded.message);assert.deepEqual(restarted,verified);
  let protectorEvidence;
  if(nativePackage){
   protectorEvidence={protector:'Windows DPAPI CurrentUser',scope:'same Windows account, two distinct roots',serverSha256:hash(await fsp.readFile(path.join(app,'server.js'))),nodeSha256:hash(await fsp.readFile(process.execPath)),adapters:'fixture ownership, flush and verifyFresh dispatch; production snapshot, restore, native key re-protection and fresh reads'};
   if(incoming)Object.assign(protectorEvidence,{scope:'portable restore under a distinct Windows identity',sourceIdentity:incoming.identity,targetIdentity:nativeIdentity(),backupSha256,expectedSha256:hash(await fsp.readFile(path.join(transfer,'expected.json'))),changedSid:incoming.identity.sidSha256!==nativeIdentity().sidSha256,changedMachine:incoming.identity.hostnameSha256!==nativeIdentity().hostnameSha256});
  }else{
   const wrong=childRun('--wrong-protector',target,aKey,seeded.sessionId);assert.equal(wrong.ok,false);assert.match(wrong.code,/work_data/);
   protectorEvidence={protectorChanged:true,oldProtectorRefused:true,adapters:'synthetic protector, ownership and flush; no OS-native metadata/DPAPI qualification'};
  }
  receipt={status:'PASS',productionPath:'13ak.WorkDataColdOperations.restore -> 01ab.WorkDataFullSnapshot.restore -> fresh application process',masterPreserved:true,instancePreserved:true,vaultMasterAndInstancePreserved:true,ownerProofBytesPreserved:true,freshProcessQueryAndRead:true,preBackupMessageRefFreshProcessProtectedRead:true,restoredReferenceRejectsCrossSessionRewindSourceChange:true,observedRejections:{crossSession:'observation_recall.invalid_ref',rewind:'observation_recall.source_unavailable',sourceRewrite:'observation_recall.source_changed'},originalRefReadAfterRestoringOriginalMessage:true,secondRestartQueryAndRead:true,phases,...protectorEvidence};
 }finally{aKey.fill(0);bKey.fill(0);for(const key of Object.keys(process.env))if(!Object.hasOwn(originalEnv,key))delete process.env[key];Object.assign(process.env,originalEnv);assert.equal(path.dirname(root),temporaryParent);await fsp.rm(root,{recursive:true,force:true});}
 console.log(JSON.stringify(receipt));
}
const mode=process.argv[2];
const execution=['--seed','--verify','--wrong-protector'].includes(mode)?child(mode).then(result=>process.stdout.write(JSON.stringify(result))):main(mode,process.argv[3]);
execution.catch(error=>{console.error(error);process.exitCode=1;});
