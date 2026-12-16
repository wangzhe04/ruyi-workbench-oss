'use strict';
// Optional, explicitly selected text-only Gemma2 provider. Main server dependencies
// are built-ins; isolated ORT/tokenizers are imported only by its owned worker.
// verify(settings, check, stage): stage(name) only names the host verification step now running
// (lockHash, contractVerify, homesRecover, serviceObserve) for the host's startup timing; it carries no data.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
const {residentHomes}=require('./gemma2-resident-homes.cjs');
function create({clientFactory,directory,lockSha256,enabled,dataRoot,observe}){
 directory=path.resolve(directory);
 const bytes=fs.readFileSync(path.join(directory,'asset-lock.json'));
 if(hash(bytes)!==lockSha256)throw Object.assign(Error('semantic.gemma2_lock_integrity'),{code:'semantic.gemma2_lock_integrity'});
 const lock=JSON.parse(bytes),C=require('./gemma2-profile-validation.cjs').validate(lock);
 const expected=C.fingerprint(lock),space=C.vectorSpaceId(lock),threads=C.threadCount(require('node:os').availableParallelism());
 const homes=residentHomes({directory,lockSha256,dataRoot:dataRoot && fs.realpathSync.native(dataRoot())});
 let service;
 return clientFactory({enabled,key:()=>hash(JSON.stringify(['gemma2',path.resolve(lock.assetsRoot),path.resolve(lock.runtimeRoot)])),settings:()=>{
  const lease=homes.create(),home=lease.home;
  const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,ComSpec:process.env.ComSpec,PATH:path.dirname(lock.node.file)+';'+path.join(process.env.SystemRoot,'System32'),HOME:home,USERPROFILE:home,LOCALAPPDATA:path.join(home,'local'),APPDATA:path.join(home,'roaming'),TEMP:path.join(home,'tmp'),TMP:path.join(home,'tmp'),HF_HOME:path.join(home,'cache'),HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',TOKENIZERS_PARALLELISM:'false',OMP_NUM_THREADS:String(threads),MKL_NUM_THREADS:String(threads),RUYI_EG2_LOCK:path.join(directory,'asset-lock.json'),RUYI_EG2_LOCK_SHA256:lockSha256};return {command:lock.node.file,args:[lock.workerFile],cwd:home,env,onObservedExit:lease.cleanup,onSpawnFailure:lease.cleanup,onWorkerIdentity:dataRoot ? worker=>lease.record(service,worker) : undefined};},verify:async(_settings,check,stage=()=>{})=>{stage('lockHash');if(hash(fs.readFileSync(path.join(directory,'asset-lock.json')))!==lockSha256)throw C.error('EG2_LOCK_INTEGRITY');stage('contractVerify');await C.verify(lock,check);if(dataRoot){check();stage('homesRecover');await homes.recover(observe);check();stage('serviceObserve');if(!service)service=await observe(process.pid);}},validateReady:value=>{if(value.modelId!==C.SPEC.id||value.modelFingerprint!==expected||value.vectorSpaceId!==space||value.intraOpNumThreads!==threads||value.dimensions!==768||value.limits?.maxTokens!==512||value.limits?.physicalBatch!==1)throw C.error('EG2_READY_CONTRACT');},validateReply:(value,texts)=>{if(value.vectorSpaceId!==space||value.intraOpNumThreads!==threads||value.dimensions!==768||!Array.isArray(value.tokenCounts)||!Array.isArray(value.encodedTokenCounts)||!Array.isArray(value.truncated)||value.tokenCounts.length!==texts.length||value.encodedTokenCounts.length!==texts.length||value.truncated.length!==texts.length||value.tokenCounts.some((n,i)=>!Number.isInteger(n)||n<1||n>512||value.encodedTokenCounts[i]!==n||value.truncated[i]!==false))throw C.error('EG2_TOKEN_CONTRACT');},isAvailabilityFailure:e=>['ENOENT','EG2_MODEL_INTEGRITY','EG2_RUNTIME_INTEGRITY','EG2_DEPENDENCY_LOCK_INTEGRITY'].includes(e?.code)});}
module.exports={create,residentHomes};
