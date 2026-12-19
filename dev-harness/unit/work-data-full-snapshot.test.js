'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),vm=require('node:vm');
const {fixture,password,hash,read}=require('../lib/work-data-full-snapshot-fixture');
const {functionBlock}=require('../lib/source-slice');
const { windowsOnly } = require('../lib/windows-only');
test('a non-empty capsule tree reaches the snapshot only through its portable owner', async t => {
 const { createBackupOwnerFixture } = require('../lib/migration-backup-owner-fixture');
 const f = await fixture(t), capsuleRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'ruyi-capsule-unit-'));
 t.after(async () => { assert.equal(path.dirname(capsuleRoot), path.resolve(os.tmpdir())); await fsp.rm(capsuleRoot, { recursive: true, force: true }); });
 const capsules = createBackupOwnerFixture(capsuleRoot);
 await capsules.capsule();
 for (const relative of ['migrations/skill-backups', '.work-data/skill-backups']) {
  const source = path.join(capsules.dir, ...relative.split('/'));
  if (!fs.existsSync(source)) continue;
  const target = path.join(f.base, ...relative.split('/'));
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.cp(source, target, { recursive: true });
 }
 const portableOwner = async () => ({
  async capturePortable(request) {
   return { profile: 'synthetic-portable', data: Buffer.from(JSON.stringify({ schema: 1, sourcePath: request.source.sourcePath,
     sourceSha256: request.source.sourceSha256, files: request.files.length, directories: request.directories.length })) };
  },
  async validatePortable({ data }) { return { profile: JSON.parse(Buffer.from(data).toString('utf8')).profile || 'synthetic-portable' }; },
  async stagePortable() { throw Object.assign(Error('synthetic_stage_unused'), { code: 'work_data_backup.stage_unused' }); },
  async installPortable() { throw Object.assign(Error('synthetic_install_unused'), { code: 'work_data_backup.install_unused' }); },
  async verifyPortableInstalled() { throw Object.assign(Error('synthetic_verify_unused'), { code: 'work_data_backup.verify_unused' }); },
 });
 const ownership = { roots: [f.base] };
 const host = f.api.WorkDataFullSnapshot.create({ base: f.base, ownership, assertExclusive: async value => value === ownership,
  protector: f.a, externalOwner: options => f.api.ExternalBotCredentials.create(options), skillBackupOwner: portableOwner });
 const sealed = await host.seal({ password, appVersion: '3.0.1', generation: 0 });
 const opened = await f.api.WorkDataRecovery.open(sealed.serialized, password);
 try {
  const portable = opened.snapshot.auxiliaries.filter(row => row.type === 'skill-backup-portable');
  assert.equal(portable.length, 1);
  const payload = JSON.parse(Buffer.from(portable[0].data).toString('utf8'));
  assert.equal(portable[0].sourcePath, payload.sourcePath);
  assert.equal(portable[0].sourceSha256, payload.sourceSha256);
  assert.ok(payload.files > 0, 'the capsule tree was present when the owner captured it');
 } finally { opened.release(); }
});
test('private restored receipt binds mapped paths, staged DATA and an unchanged native fingerprint', async t => {
 const f=await fixture(t,{apiNames:['WorkDataTree']}),target=path.join(f.root,'portable-target');
 const objects='migrations/skill-backups/2026-11-09T00-00-00Z/Test_Skill/objects/';
 const oldFile=objects+'a'.repeat(64),newFile=objects+'b'.repeat(64);
 const oldDirectory=objects+'c'.repeat(64),newDirectory=objects+'d'.repeat(64);
 const archive=objects.slice(0,-'objects/'.length)+'archive',staged=Buffer.from('synthetic rebound archive');
 const opaque=Buffer.alloc(0),profile={originalObjects:'new-owned-portable'};
 await f.write('config.json','{"workDataEncryptionV1":false}');
 await f.write(oldFile,opaque);await f.write(archive,'synthetic source archive');
 await fsp.mkdir(path.join(f.base,...oldDirectory.split('/')));
 const at=relative=>path.join(target,...relative.split('/'));
 const installed={target,readOnly:true,...profile,terminalSnapshots:'source-history-only'};
 const skillBackupOwner=async()=>({
  async capturePortable(){return {data:Buffer.from('synthetic native portable'),profile};},
  async validatePortable(){return {profile};},
  async stagePortable(){return {profile,files:[{path:archive,data:staged}],skipDirectories:[oldDirectory],skipFiles:[archive,oldFile],
   pathMappings:[{source:oldFile,target:newFile,dir:false},{source:oldDirectory,target:newDirectory,dir:true}]};},
  async installPortable(){await fsp.mkdir(at(newDirectory));await fsp.writeFile(at(newFile),opaque);await fsp.writeFile(at(archive),staged);return installed;},
  async verifyPortableInstalled(){return installed;},
  async retirePortable(){return {target,stageRemoved:true};},
 });
 const sourceOwner={roots:[f.base]},firstOwner={roots:[target]},nextOwner={roots:[target]};
 const live=new Set([sourceOwner,firstOwner]),exclusive=owner=>live.has(owner);
 let stamp='1'.repeat(64),refreshOnVerify=false;
 const restoredTreeFor=({ownership,assertExclusive})=>{
  assert.equal(assertExclusive(ownership),true);
  const tree=f.api.WorkDataTree.create(),proofs=new WeakMap();
  const proof=value=>Object.freeze({...value,nativeMetadata:'preserved-reader-closed',nativeSha256:stamp});
  return {
   async capture(root){const captured=await tree.capture(root);proofs.set(captured,proof(await tree.verify(captured)));return captured;},
   async verify(captured){if(refreshOnVerify)stamp='3'.repeat(64);const actual=proof(await tree.verify(captured));proofs.set(captured,actual);return actual;},
   fingerprint:captured=>proofs.get(captured),
  };
 };
 const producer=(special=skillBackupOwner)=>f.api.WorkDataFullSnapshot.create({base:f.base,ownership:sourceOwner,assertExclusive:exclusive,
  protector:f.a,externalOwner:f.api.ExternalBotCredentials.create,skillBackupOwner:special,restoredTreeFor});
 const owner=producer(),{serialized}=await owner.seal({password,appVersion:'3.0.1',generation:0});
 const incomplete=producer(async()=>{const {retirePortable,...methods}=await skillBackupOwner();return methods;});
 await assert.rejects(incomplete.restore({serialized,password,target,targetOwnership:firstOwner}),{code:'work_data_full.special_owner_required'});
 assert.equal(fs.existsSync(target),false);
 const result=await owner.restore({serialized,password,target,targetOwnership:firstOwner});
 const receipt=await owner.describeRestored(result),files=new Map(receipt.namespace.files.map(row=>[row.path,row]));
 assert.equal(receipt.packageSha256,hash(Buffer.from(serialized)));
 assert.equal(receipt.manifestSha256,result.manifestSha256);
 assert.equal(files.has(oldFile),false);assert.equal(files.get(newFile).size,0);
 assert.equal(files.get(archive).sha256,hash(staged));
 assert.ok(receipt.namespace.directories.includes(newDirectory));assert.ok(!receipt.namespace.directories.includes(oldDirectory));
 assert.ok(Object.isFrozen(receipt.namespace.files[0]));assert.equal(Object.hasOwn(result,'namespace'),false);
 await assert.rejects(producer().describeRestored(result),{code:'work_data_full.restored_receipt_invalid'});
 await assert.rejects(owner.describeRestored({...result}),{code:'work_data_full.restored_receipt_invalid'});
 const verify=ownership=>owner.verifyRestored(result,{ownership,assertExclusive:exclusive});
 live.delete(firstOwner);live.add(nextOwner);
 await assert.rejects(verify(firstOwner),{code:'work_data_full.target_ownership_required'});
 assert.equal(await verify(nextOwner),true);
 stamp='2'.repeat(64);
 await assert.rejects(verify(nextOwner),{code:'work_data_full.restored_target_changed'});
 stamp='1'.repeat(64);refreshOnVerify=true;
 await assert.rejects(verify(nextOwner),{code:'work_data_full.restored_proof_invalid'});
});
test('verifier seal derives both authority checks from the preserved view and refuses a late physical config change', async t => {
 const {createPreservedReaderModel}=require('../lib/work-data-preserved-reader-model');
 const f=await fixture(t),ownership={roots:[f.base]},exclusive=value=>value===ownership;
 const config=marker=>JSON.stringify({workDataEncryptionV1:false,marker});
 await f.write('config.json',config('before'));
 const manifest=f.api.WorkDataManifest.create({base:f.base}),seen=[];
 let captures=0,tamper=false;
 const capturePreserved=createPreservedReaderModel(async()=>{
  captures++;
  // 151 阶段 3D(W11):seal 只剩 1 次捕获 + 1 次收尾复核(各是成对的两次读取);篡改落在收尾复核的第一次读取上。
  if(tamper&&captures===3)await f.write('config.json',config('tamper'));
 });
 const owner=f.api.WorkDataFullSnapshot.create({base:f.base,ownership,assertExclusive:exclusive,assertExclusiveSync:exclusive,
  protector:f.a,externalOwner:f.api.ExternalBotCredentials.create,preservedRead:{profile:'bounded-native-v1',capturePreserved},
  readCapturedAuthority:capture=>{seen.push(captures);return manifest.readCaptured(capture);}});
 const seal=()=>owner.seal({password,appVersion:'3.0.1',generation:null});
 assert.equal((await seal()).verifiedGeneration,0);
 assert.deepEqual(seen,[2,4]);
 seen.length=0;captures=0;tamper=true;
 await assert.rejects(seal(),{code:'work_data_tree.source_changed'});
 assert.deepEqual(seen,[2]);
});
test('C11 control profile hook defaults closed and installs only the immutable real validator',async t=>{
 const f=await fixture(t),ownership={roots:[f.base]},owner=proof=>f.api.WorkDataFullSnapshot.create({base:f.base,ownership,assertExclusive:async value=>value===ownership,protector:f.a,externalOwner:f.api.ExternalBotCredentials.create,controlRecoveryProof:proof});
 assert.equal(f.api.WorkDataFullSnapshot.Hooks?.controlRecoveryProfile,undefined);
 assert.throws(()=>owner({schema:1}),{code:'work_data_full.control_owner_required'});
 vm.runInContext(read('13aj-work-data-control.js'),f.context,{filename:'13aj-work-data-control.js'});
 const control=vm.runInContext('WorkDataMaintenanceControl',f.context),hooks=f.api.WorkDataFullSnapshot.Hooks,descriptor=Object.getOwnPropertyDescriptor(hooks,'controlRecoveryProfile');
 assert.equal(descriptor.writable,false);assert.equal(descriptor.configurable,false);assert.equal(Object.isFrozen(descriptor.value),true);
 assert.equal(descriptor.value.accepts,control.acceptsRecoveryProfile);assert.equal(descriptor.value.verify,control.verifyRecoveryProfile);
 assert.equal(Reflect.set(hooks,'controlRecoveryProfile',{accepts:()=>true,verify:async()=>true}),false);
 assert.throws(()=>Object.defineProperty(hooks,'controlRecoveryProfile',{value:{accepts:()=>true}}),TypeError);
 for(const proof of [{schema:1},JSON.parse('{"receipt":{"phase":"complete"}}'),new Proxy({},{})])assert.throws(()=>owner(proof),{code:'work_data_full.control_owner_required'});
});
test('C11 exact control proof is seal-only, includes original intent and does not relax any stage',async t=>{
 const f=await fixture(t,{modules:[read('13aj-work-data-control.js')],apiNames:['WorkDataMaintenanceControl']}),id='c'.repeat(48),prefix='.work-data/generations/'+id+'/';
 await f.newKeys(prefix);await f.write(prefix+'config.json','{"workDataEncryptionV1":true}');
 await f.write('.work-data/active-v1.json',JSON.stringify({schema:1,id,generation:1,mode:'encrypted',activeRoot:'generations/'+id}));
 const ownership={roots:[f.base]},control=f.api.WorkDataMaintenanceControl.create({base:f.base,ownership,assertExclusive:async owner=>owner===ownership,assertDurableBackup:async()=>true,flush:async()=>{}});
 const state={schema:1,id:'a'.repeat(48),operation:'enable',phase:'prepared',createdAt:'2026-10-29T00:00:00.000Z',expectedAuthority:{generation:0,id:null,mode:'plain',sha256:null},backup:{path:path.join(f.root,'backup.pkg'),sha256:'b'.repeat(64)},candidate:null};
 let receipt=await control.write(state);const candidate={id,mode:'encrypted',headerSha256:hash(await fsp.readFile(path.join(f.base,...(prefix+'work-data-key-v1.json').split('/'))))};
 for(const phase of ['candidate','key-ready','published','complete'])receipt=await control.write({...state,phase,candidate},receipt);
 const selected=await control.selectCompleteRecovery(),intentFile=path.join(f.base,'.work-data','maintenance-v1.json'),intent=await fsp.readFile(intentFile);
 const owner=proof=>f.api.WorkDataFullSnapshot.create({base:f.base,ownership,assertExclusive:async value=>value===ownership,protector:f.a,externalOwner:f.api.ExternalBotCredentials.create,controlRecoveryProof:proof});
 await assert.rejects(f.owner().seal({password,appVersion:'3.0.1',generation:1}),{code:'work_data_full.special_owner_required'});
 assert.throws(()=>owner({...selected}),{code:'work_data_full.control_owner_required'});
 assert.throws(()=>owner(new Proxy(selected,{})),{code:'work_data_full.control_owner_required'});
 const sealed=await owner(selected).seal({password,appVersion:'3.0.1',generation:1}),opened=await f.api.WorkDataRecovery.open(sealed.serialized,password);
 try{assert.deepEqual(opened.snapshot.files.find(file=>file.path==='.work-data/maintenance-v1.json').data,intent);}finally{opened.release();}
 assert.ok(sealed.sourceFiles.some(row=>row.path==='.work-data/maintenance-v1.json'&&row.sha256===hash(intent)));
 const target=path.join(f.root,'forbidden-target');
 await assert.rejects(owner(selected).restore({serialized:sealed.serialized,password,target}),{code:'work_data_full.restore_control_proof_forbidden'});assert.equal(fs.existsSync(target),false);
 await assert.rejects(f.owner().restore({serialized:sealed.serialized,password,target}),{code:'work_data_full.special_owner_required'});assert.equal(fs.existsSync(target),false);
 for(const relative of ['.work-data/.maintenance-v1.stage-unknown','.work-data/unowned-v1.json',prefix+'.work-data/maintenance-v1.json']){
  const file=await f.write(relative,'KEEP');await assert.rejects(owner(selected).seal({password,appVersion:'3.0.1',generation:1}));assert.equal(await fsp.readFile(file,'utf8'),'KEEP');await fsp.unlink(file);
  if(relative.startsWith(prefix))await fsp.rmdir(path.dirname(file));
 }
 assert.deepEqual(await fsp.readFile(intentFile),intent);
});
test('real ordinary fullbase codecs include retained masters, credential history/refs, journal bytes, empty dirs and non41 media; independent account restore stages before mkdir',async t=>{
 const f=await fixture(t),keys=await f.newKeys();await fsp.mkdir(path.join(f.base,'sessions'));await f.store('sessions/sess_one.json',keys).write('{"id":"sess_one","private":"BODY_PRIVATE"}');
 const lease=await keys.snapshot();await f.write('sessions/sess_one.messages.ndjson',f.api.WorkDataRecords.encodeLine('{"role":"user","text":"MESSAGE_PRIVATE"}',lease.key,{instanceId:lease.instanceId,sessionId:'sess_one',kind:'messages',ordinal:0})+'\n');lease.release();
 const vault=await f.vault(),cfg=secret=>JSON.stringify({credentialEncryptionV1:true,providers:[{id:'synthetic',baseUrl:'https://fixture.invalid',apiKey:secret}]});await f.write('config.json.prev',await vault.protectConfig(cfg('HISTORICAL_PRIVATE')));await f.write('config.json',await vault.protectConfig(cfg('CURRENT_PRIVATE')));
 const scope=hash('scope-id'),privacy=f.fx.privacy.createScope({scopeId:'scope-id',detector:{detect:()=>[]}});await f.write('privacy-scopes/'+scope+'.json',JSON.stringify(await vault.sealLocal(JSON.stringify(privacy.exportState()),'privacy-mapping',scope)));privacy.clear();
 const generation='b'.repeat(48),prefix='.work-data/generations/'+generation+'/',oldKeys=await f.newKeys(prefix);await fsp.mkdir(path.join(f.base,...(prefix+'sessions').split('/')));await f.store(prefix+'sessions/sess_old.json',oldKeys).write('{"id":"sess_old","private":"RETAINED_PRIVATE"}');
 await f.write('uploads/non41.bin',Buffer.from([0,255,254,5,9]));await fsp.mkdir(path.join(f.base,'uploads','empty'),{recursive:true});
 const before=await fsp.readFile(path.join(f.base,'work-data-key-v1.json')),sealed=await f.owner().seal({password,appVersion:'3.0.1',generation:0});assert.equal(sealed.keyIds.length,3);assert.ok(!sealed.serialized.includes('CURRENT_PRIVATE'));assert.ok(sealed.sourceFiles.every(row=>row.identity&&row.sha256));
 const opened=await f.api.WorkDataRecovery.open(sealed.serialized,password);try{const files=opened.snapshot.files;assert.equal(files.find(row=>row.path==='config.json.prev').keyRefs.length,1);assert.equal(files.find(row=>row.path==='sessions/sess_one.messages.ndjson').keyRefs.length,1);assert.equal(files.find(row=>row.path==='uploads/non41.bin').keyRefs.length,0);}finally{opened.release();}
 const target=path.join(f.root,'recovered');f.state.target=target;const result=await f.owner(f.b).restore({serialized:sealed.serialized,password,target});f.state.target=null;assert.equal(result.mode,'restored-full-base');assert.equal(result.profile.ordinaryFiles,'default-stream-bytes');assert.equal(result.profile.nativeMetadata,'not-captured');assert.ok(result.stagedStates.every(row=>row.sourceSha256!==row.stagedSha256));for(const row of result.stagedStates)assert.equal(hash(await fsp.readFile(path.join(target,...row.path.split('/')))),row.stagedSha256);assert.deepEqual(await fsp.readFile(path.join(target,'uploads/non41.bin')),Buffer.from([0,255,254,5,9]));assert.ok(fs.statSync(path.join(target,'uploads/empty')).isDirectory());assert.deepEqual(await fsp.readFile(path.join(f.base,'work-data-key-v1.json')),before);
 const header=JSON.parse(await fsp.readFile(path.join(target,'work-data-key-v1.json'),'utf8')),cold=f.api.WorkDataKeys.create({protector:f.b,enabled:()=>true,store:{read:async()=>header}});const desc=f.api.WorkDataMigrationCodecs.describe('sessions/sess_one.json'),real=f.fx.store.createText({file:()=>path.join(target,'sessions/sess_one.json'),purpose:desc.purpose,schema:desc.schema,scopeId:desc.scopeId,recordId:desc.recordId,keys:cold,enabled:()=>true,writeJson:f.fx.atomicWriteJson});assert.equal(await real.read(),'{"id":"sess_one","private":"BODY_PRIVATE"}');
 const recoveredVault=JSON.parse(await fsp.readFile(path.join(target,'credential-vault-v1.json'),'utf8')),coldVault=f.api.CredentialVault.create({core:f.fx.privacy,protector:f.b,size:async()=>Buffer.byteLength(JSON.stringify(recoveredVault)),store:{read:async()=>recoveredVault}});const hydrated=await coldVault.hydrateConfig(JSON.parse(await fsp.readFile(path.join(target,'config.json.prev'),'utf8')));assert.equal(hydrated.raw.providers[0].apiKey,'HISTORICAL_PRIVATE');
});
test('sealed attachment payloads are carried byte-exact instead of parsed as user JSON', async t => {
 const f=await fixture(t),opaque='a'.repeat(32),revision='b'.repeat(32);
 const files={
  [`uploads/${opaque}/${revision}/manifest.json`]:JSON.stringify({workData:2,envelope:{ciphertext:'MANIFEST'}}),
  [`uploads/${opaque}/${revision}/part-000000.json`]:JSON.stringify({workData:2,envelope:{ciphertext:'PART'}}),
  'uploads/_catalog-attachments-v1.json':JSON.stringify({workData:3,format:'chunks-v1',data:'CATALOG'}),
 };
 for(const [relative,text] of Object.entries(files))await f.write(relative,text);
 const sealed=await f.owner().seal({password,appVersion:'3.0.1',generation:0});
 const opened=await f.api.WorkDataRecovery.open(sealed.serialized,password);
 try{
  for(const [relative,text] of Object.entries(files))assert.equal(opened.snapshot.files.find(row=>row.path===relative).data.toString('utf8'),text);
 }finally{opened.release();}
 const target=path.join(f.root,'restored-sealed');f.state.target=target;
 await f.owner(f.b).restore({serialized:sealed.serialized,password,target});f.state.target=null;
 for(const [relative,text] of Object.entries(files))assert.equal(await fsp.readFile(path.join(target,...relative.split('/')),'utf8'),text);
});
test('actual direct-DPAPI auxiliary owner preserves historical source files and rewraps every record for a different simulated account', windowsOnly, async t=>{
 const f=await fixture(t),bot=f.api.ExternalBotCredentials.create({root:f.base}),connection={id:'bot_one',platform:'qq',appId:'app_one',tenantId:'tenant_one',botUserId:'',enabled:false};await bot.save(connection,{set:{botSecret:'BOT_PRIVATE'},remove:[],expectedRevision:(await bot.inspect(connection)).credentialRevision});
 const original=await fsp.readFile(path.join(f.base,'external-bot-credentials.json'));await f.write('external-bot-credentials.json.prev',original);const shot=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),opened=await f.api.WorkDataRecovery.open(shot.serialized,password);try{assert.equal(opened.snapshot.auxiliaries.length,2);}finally{opened.release();}
 const target=path.join(f.root,'restored-bots');f.state.target=target;await f.owner(f.b).restore({serialized:shot.serialized,password,target});f.state.target=null;f.context.LocalSecretCrypto=f.b;const recovered=f.api.ExternalBotCredentials.create({root:target});assert.equal((await recovered.read(connection)).botSecret,'BOT_PRIVATE');assert.deepEqual(await fsp.readFile(path.join(f.base,'external-bot-credentials.json')),original);
});
test('wrong password, tampered package, missing declared actual refs and native failures create no target and preserve all source bytes',async t=>{
 const f=await fixture(t),keys=await f.newKeys();await fsp.mkdir(path.join(f.base,'sessions'));await f.store('sessions/sess_one.json',keys).write('{"id":"sess_one"}');const shot=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),target=path.join(f.root,'absent'),source=await fsp.readFile(path.join(f.base,'sessions/sess_one.json'));
 await assert.rejects(()=>f.owner(f.b).restore({serialized:shot.serialized,password:'wrong password entirely',target}));assert.equal(fs.existsSync(target),false);
 const data=JSON.parse(shot.serialized);data.data=data.data.slice(0,-4)+'AAAA';await assert.rejects(()=>f.owner(f.b).restore({serialized:JSON.stringify(data),password,target}));assert.equal(fs.existsSync(target),false);
 const opened=await f.api.WorkDataRecovery.open(shot.serialized,password);let forged;try{opened.snapshot.files.find(file=>file.path==='sessions/sess_one.json').keyRefs=[];forged=await f.api.WorkDataRecovery.seal(opened.snapshot,password);}finally{opened.release();}await assert.rejects(()=>f.owner(f.b).restore({serialized:forged,password,target}),{code:'work_data_full.key_reference_mismatch'});assert.equal(fs.existsSync(target),false);
 f.state.failNative=true;await assert.rejects(()=>f.owner(f.b).restore({serialized:shot.serialized,password,target}));assert.equal(fs.existsSync(target),false);f.state.failNative=false;assert.deepEqual(await fsp.readFile(path.join(f.base,'sessions/sess_one.json')),source);
});
test('special capsule/stage/unknown encrypted carriers and unresolved references fail closed without source repair',async t=>{
 // 150 W4: product quarantine copies (<file>.corrupt) are now left in place by
 // the data-root policy (see the W4 test below); every other owner refusal stays.
 for(const [file,bytes]of [['migrations/skill-backups/stamp/one/file','ORIGINAL'],['sessions/sess_one.json.corrupt.bak','BROKEN'],['sessions/.work-data-stage-1','STAGE'],['unmapped.json','{"workData":2}'],['.work-data/transition-v1.json','{"phase":"prepared"}'],['config.json','{"credentialRefsV1":{"version":1,"slots":[]}}']]){const f=await fixture(t);await f.write(file,bytes);await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}));assert.equal(await fsp.readFile(path.join(f.base,...file.split('/')),'utf8'),bytes);}
});
test('source change during KDF, owner loss, destination conflicts and aliases refuse instead of overwriting or weakening a census',async t=>{
 const f=await fixture(t);await f.write('uploads/file','original');let calls=0;const owner=f.api.WorkDataFullSnapshot.create({base:f.base,ownership:{roots:[f.base]},assertExclusive:async()=>{if(++calls===3)await fsp.writeFile(path.join(f.base,'uploads/file'),'changed!');return true;},protector:f.a,externalOwner:f.api.ExternalBotCredentials.create});await assert.rejects(()=>owner.seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_tree.source_changed'});
 const shot=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),target=path.join(f.root,'exists');await fsp.mkdir(target);await fsp.writeFile(path.join(target,'keep'),'RETAIN');await assert.rejects(()=>f.owner().restore({serialized:shot.serialized,password,target}),{code:'work_data_full.target_exists'});assert.equal(await fsp.readFile(path.join(target,'keep'),'utf8'),'RETAIN');f.state.exclusive=false;await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.ownership_required'});
});

test('real large whole-text and dual-master gzip archive authenticate both outer binary chunks and inner journal chunks',async t=>{
 const f=await fixture(t),outer=await f.newKeys(),prefix='.work-data/generations/'+'c'.repeat(48)+'/',innerKeys=await f.newKeys(prefix),innerLease=await innerKeys.snapshot();
 const text=JSON.stringify({id:'Workflow',private:'L'.repeat(1250000)});await fsp.mkdir(path.join(f.base,'agent-workflows'));await f.store('agent-workflows/Workflow.json',outer).write(text);
 const relative='agent-runs/run_one/node_one.events.ndjson.gz',descriptor=f.api.WorkDataMigrationCodecs.describe(relative),row=JSON.stringify({type:'event',private:'J'.repeat(1250000)}),factory=f.api.WorkDataRecords.encodeRecordFactory(row,innerLease.key,{instanceId:innerLease.instanceId,sessionId:'run_one',runId:'node_one',kind:'agent-run-events',ordinal:0},8*1024*1024);let encoded='';try{for await(const part of factory())encoded+=part;}finally{factory.dispose();innerLease.release();}
 const gzip=require('node:zlib').gzipSync(Buffer.from(encoded));await fsp.mkdir(path.dirname(path.join(f.base,...relative.split('/'))),{recursive:true});const binary=f.fx.store.createBinary({file:()=>path.join(f.base,...relative.split('/')),purpose:descriptor.purpose,schema:descriptor.schema,scopeId:descriptor.scopeId,recordId:descriptor.recordId,chunked:true,maxPlaintextBytes:8*1024*1024,maxBinaryBytes:8*1024*1024,keys:outer,enabled:()=>true,writeJson:f.fx.atomicWriteJson,validateLegacyBinary:bytes=>{require('node:zlib').gunzipSync(bytes,{maxOutputLength:8*1024*1024});return true;}});await binary.write(gzip);
 const shot=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),opened=await f.api.WorkDataRecovery.open(shot.serialized,password);try{assert.equal(opened.snapshot.files.find(file=>file.path===relative).keyRefs.length,2);assert.equal(opened.snapshot.files.find(file=>file.path==='agent-workflows/Workflow.json').keyRefs.length,1);}finally{opened.release();}
 const target=path.join(f.root,'archive-restored');f.state.target=target;await f.owner(f.b).restore({serialized:shot.serialized,password,target});f.state.target=null;assert.deepEqual(await fsp.readFile(path.join(target,...relative.split('/'))),await fsp.readFile(path.join(f.base,...relative.split('/'))));
 // A fully authenticated outer carrier cannot hide an invalid encrypted inner row.
 const bad=JSON.parse(encoded);bad.b[0].e.envelope.tag=Buffer.alloc(16).toString('base64');const damaged=require('node:zlib').gzipSync(Buffer.from(JSON.stringify(bad)+'\n'));await binary.write(damaged);const before=await fsp.readFile(path.join(f.base,...relative.split('/')));await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}));assert.deepEqual(await fsp.readFile(path.join(f.base,...relative.split('/'))),before);
});

test('a complete manifest-selected base restores its original namespace and cold native-wrapped master',async t=>{
 const f=await fixture(t),id='d'.repeat(48),prefix='.work-data/generations/'+id+'/',keys=await f.newKeys(prefix);await fsp.mkdir(path.join(f.base,...(prefix+'sessions').split('/')));await f.store(prefix+'sessions/sess_active.json',keys).write('{"id":"sess_active","private":"ACTIVE"}');await f.write(prefix+'config.json','{"workDataEncryptionV1":true}');await f.write('.work-data/active-v1.json',JSON.stringify({schema:1,id,generation:2,mode:'encrypted',activeRoot:'generations/'+id}));
 await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.authority_mismatch'});const shot=await f.owner().seal({password,appVersion:'3.0.1',generation:2}),target=path.join(f.root,'cold');f.state.target=target;await f.owner(f.b).restore({serialized:shot.serialized,password,target});f.state.target=null;
 const authority=await f.api.WorkDataManifest.create({base:target}).readActive();assert.equal(authority.generation,2);assert.equal(authority.mode,'encrypted');assert.equal(authority.root,path.join(target,'.work-data','generations',id));
 const header=JSON.parse(await fsp.readFile(path.join(authority.root,'work-data-key-v1.json'),'utf8')),cold=f.api.WorkDataKeys.create({protector:f.b,enabled:()=>true,store:{read:async()=>header}}),descriptor=f.api.WorkDataMigrationCodecs.describe('sessions/sess_active.json');const store=f.fx.store.createText({...descriptor,file:()=>path.join(authority.root,'sessions','sess_active.json'),keys:cold,enabled:()=>true,writeJson:f.fx.atomicWriteJson});assert.equal(await store.read(),'{"id":"sess_active","private":"ACTIVE"}');
});

test('typed direct-DPAPI source coverage is mandatory even when a forged package remains cryptographically valid', windowsOnly, async t=>{
 const f=await fixture(t),bot=f.api.ExternalBotCredentials.create({root:f.base}),connection={id:'bot_one',platform:'qq',appId:'app',tenantId:'tenant',botUserId:'',enabled:false};await bot.save(connection,{set:{botSecret:'REQUIRED_AUX'},remove:[],expectedRevision:(await bot.inspect(connection)).credentialRevision});const shot=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),opened=await f.api.WorkDataRecovery.open(shot.serialized,password);let forged;try{opened.snapshot.auxiliaries=[];forged=await f.api.WorkDataRecovery.seal(opened.snapshot,password);}finally{opened.release();}const target=path.join(f.root,'aux-absent'),before=f.state.native.length;await assert.rejects(()=>f.owner(f.b).restore({serialized:forged,password,target}),{code:'work_data_full.auxiliary_missing'});assert.equal(f.state.native.length,before);assert.equal(fs.existsSync(target),false);
});

test('unknown mixed NDJSON and escaped/truncated work-data carriers cannot be silently treated as media',async t=>{
 for(const text of ['{"w":2,"e":{"instanceId":"unknown"}}\n{"ok":true}\n','{"\\u0077orkData":2','{"workData":3}\n{"i":0,"e":{}}\n']){const f=await fixture(t);await f.write('unmapped.ndjson',text);await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.special_owner_required'});assert.equal(await fsp.readFile(path.join(f.base,'unmapped.ndjson'),'utf8'),text);}
});

test('captured external owner keeps its fixed file while the unchanged default follows rebased paths', windowsOnly, async t=>{
 const f=await fixture(t),owner=f.api.ExternalBotCredentials.create({root:f.base}),connection={id:'bot_one',platform:'qq',appId:'app',tenantId:'tenant',botUserId:'',enabled:false};await owner.save(connection,{set:{botSecret:'FIXED'},remove:[],expectedRevision:(await owner.inspect(connection)).credentialRevision});
 const second=path.join(f.root,'second-root');await fsp.mkdir(second);f.paths.data=second;await f.api.ExternalBotCredentials.save(connection,{set:{botSecret:'DEFAULT'},remove:[],expectedRevision:(await f.api.ExternalBotCredentials.inspect(connection)).credentialRevision});assert.equal((await owner.read(connection)).botSecret,'FIXED');assert.equal((await f.api.ExternalBotCredentials.read(connection)).botSecret,'DEFAULT');
 for(const options of [{},null,{file:null},{root:''},{file:path.join(f.base,'x'),root:f.base},{unknown:1}])assert.throws(()=>f.api.ExternalBotCredentials.create(options),{code:'external_credentials.recovery_owner_invalid'});
});

test('real authenticated file copied to another managed record cannot choose its own purpose/scope/record binding',async t=>{
 const f=await fixture(t),keys=await f.newKeys();await fsp.mkdir(path.join(f.base,'sessions'));await f.store('sessions/sess_one.json',keys).write('{"id":"sess_one","private":"DO_NOT_REBIND"}');const original=await fsp.readFile(path.join(f.base,'sessions/sess_one.json'));await f.write('sessions/sess_two.json',original);await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data.binding_mismatch'});assert.deepEqual(await fsp.readFile(path.join(f.base,'sessions/sess_two.json')),original);
});

test('empty original-object backup directories require the native owner even without an enumerable default-stream file',async t=>{
 for(const relative of ['migrations/skill-backups/stamp/one','.work-data/skill-backups/objects-v1/stamp/one']){const f=await fixture(t);await fsp.mkdir(path.join(f.base,...relative.split('/')),{recursive:true});await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.special_owner_required'});assert.ok(fs.statSync(path.join(f.base,...relative.split('/'))).isDirectory());}
});

test('fresh target must have its own actual host-held OS owner before native stages or mkdir',async t=>{
 const f=await fixture(t);await f.write('uploads/one','data');const shot=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),target=path.join(f.root,'unowned'),owner=f.api.WorkDataFullSnapshot.create({base:f.base,ownership:{roots:[f.base]},assertExclusive:async()=>true,protector:f.b,externalOwner:f.api.ExternalBotCredentials.create});await assert.rejects(()=>owner.restore({serialized:shot.serialized,password,target}),{code:'work_data_full.target_ownership_required'});assert.equal(fs.existsSync(target),false);assert.equal(f.state.native.length,0);
});

test('unknown generation controls and files posing as authority directories require an owner and preserve every byte',async t=>{
 for(const relative of ['.work-data/generations/pending/plain.txt','.work-data/generations/'+ 'g'.repeat(48)+'/plain.txt','.work-data/generations/'+ 'a'.repeat(48)+'/.work-data/active-v1.json']){const f=await fixture(t);await f.write(relative,'CONTROL_PRIVATE');await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.special_owner_required'});assert.equal(await fsp.readFile(path.join(f.base,...relative.split('/')),'utf8'),'CONTROL_PRIVATE');}
 for(const relative of ['.work-data','.work-data/generations','.work-data/generations/'+ 'b'.repeat(48)]){const f=await fixture(t);await f.write(relative,'DIRECTORY_IMPOSTOR');await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.authority_mismatch'});assert.equal(await fsp.readFile(path.join(f.base,...relative.split('/')),'utf8'),'DIRECTORY_IMPOSTOR');}
});

test('Windows physical case variants use actual owner bindings and every direct-DPAPI source is restaged before cold read', {skip:process.platform!=='win32'},async t=>{
 const f=await fixture(t),connection={id:'bot_one',platform:'qq',appId:'app',tenantId:'tenant',botUserId:'',enabled:false},bot=f.api.ExternalBotCredentials;
 await bot.save(connection,{set:{botSecret:'CASE_PRIVATE'},remove:[],expectedRevision:(await bot.inspect(connection)).credentialRevision});
 const physical='External-Bot-Credentials.json';await fsp.rename(path.join(f.base,'external-bot-credentials.json'),path.join(f.base,physical));assert.equal((await bot.read(connection)).botSecret,'CASE_PRIVATE');
 const keys=await f.newKeys();await fsp.mkdir(path.join(f.base,'sessions'));await f.store('sessions/sess_one.json',keys).write('{"id":"sess_one","private":"KEY_CASE_PRIVATE"}');await fsp.rename(path.join(f.base,'work-data-key-v1.json'),path.join(f.base,'Work-Data-Key-V1.json'));
 const vault=await f.vault();await f.write('Config.json',await vault.protectConfig(JSON.stringify({credentialEncryptionV1:true,providers:[{id:'fixture',baseUrl:'https://fixture.invalid',apiKey:'VAULT_CASE_PRIVATE'}]})));await fsp.rename(path.join(f.base,'credential-vault-v1.json'),path.join(f.base,'Credential-Vault-V1.json'));
 const sealed=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),opened=await f.api.WorkDataRecovery.open(sealed.serialized,password);try{assert.equal(opened.snapshot.auxiliaries.length,1);assert.equal(opened.snapshot.auxiliaries[0].sourcePath,physical);assert.equal(opened.snapshot.files.find(row=>row.path==='Config.json').keyRefs.length,1);}finally{opened.release();}
 const target=path.join(f.root,'case-restored');f.state.target=target;await f.owner(f.b).restore({serialized:sealed.serialized,password,target});f.state.target=null;f.context.LocalSecretCrypto=f.b;assert.equal((await f.api.ExternalBotCredentials.create({root:target}).read(connection)).botSecret,'CASE_PRIVATE');
 const header=JSON.parse(await fsp.readFile(path.join(target,'work-data-key-v1.json'),'utf8')),cold=f.api.WorkDataKeys.create({protector:f.b,enabled:()=>true,store:{read:async()=>header}}),desc=f.api.WorkDataMigrationCodecs.describe('sessions/sess_one.json'),store=f.fx.store.createText({...desc,file:()=>path.join(target,'sessions/sess_one.json'),keys:cold,enabled:()=>true,writeJson:f.fx.atomicWriteJson});assert.match(await store.read(),/KEY_CASE_PRIVATE/);
 const state=JSON.parse(await fsp.readFile(path.join(target,'credential-vault-v1.json'),'utf8')),coldVault=f.api.CredentialVault.create({core:f.fx.privacy,protector:f.b,size:async()=>Buffer.byteLength(JSON.stringify(state)),store:{read:async()=>state}});assert.equal((await coldVault.hydrateConfig(JSON.parse(await fsp.readFile(path.join(target,'config.json'),'utf8')))).raw.providers[0].apiKey,'VAULT_CASE_PRIVATE');
});

test('pretty multiline truncated encrypted carriers cannot bypass whole-file reserved detection',async t=>{
 for(const bytes of ['{\n  "workData": 2,\n','{\n  "\\u0077orkData": 3,\n','{\n "\\u0077":2,\n "e":{\n']){const f=await fixture(t);await f.write('unknown-pretty.json',bytes);await assert.rejects(()=>f.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.special_owner_required'});assert.equal(await fsp.readFile(path.join(f.base,'unknown-pretty.json'),'utf8'),bytes);}
});

test('BOM config preserves raw current/history bytes and actual safeJsonParse credential closure across accounts',async t=>{
 const safe=vm.runInNewContext(functionBlock(read('00-boot.js'),'safeJsonParse')+'\nsafeJsonParse'),f=await fixture(t),vault=await f.vault(),config=secret=>JSON.stringify({credentialEncryptionV1:true,providers:[{id:'fixture',baseUrl:'https://fixture.invalid',apiKey:secret}]}),previous='\uFEFF'+await vault.protectConfig(config('BOM_HISTORICAL')),raw='\uFEFF'+await vault.protectConfig(config('BOM_CURRENT'));
 assert.ok(safe(raw).credentialRefsV1);await f.write('config.json.prev',previous);await f.write('config.json',raw);const sealed=await f.owner().seal({password,appVersion:'3.0.1',generation:0}),opened=await f.api.WorkDataRecovery.open(sealed.serialized,password);
 try{for(const[name,bytes]of[['config.json',raw],['config.json.prev',previous]]){const file=opened.snapshot.files.find(row=>row.path===name);assert.equal(file.keyRefs.length,1);assert.equal(file.data.toString('utf8'),bytes);}}finally{opened.release();}
 const target=path.join(f.root,'bom-restored');f.state.target=target;await f.owner(f.b).restore({serialized:sealed.serialized,password,target});f.state.target=null;const state=JSON.parse(await fsp.readFile(path.join(target,'credential-vault-v1.json'),'utf8')),cold=f.api.CredentialVault.create({core:f.fx.privacy,protector:f.b,size:async()=>Buffer.byteLength(JSON.stringify(state)),store:{read:async()=>state}});
 for(const[name,bytes,secret]of[['config.json',raw,'BOM_CURRENT'],['config.json.prev',previous,'BOM_HISTORICAL']]){assert.equal(await fsp.readFile(path.join(target,name),'utf8'),bytes);assert.equal(await fsp.readFile(path.join(f.base,name),'utf8'),bytes);assert.equal((await cold.hydrateConfig(safe(bytes))).raw.providers[0].apiKey,secret);}
 const other=await fixture(t);await other.write('config.json','\uFEFF{"credentialRefsV1":{"version":1,"slots":[]}}');await assert.rejects(()=>other.owner().seal({password,appVersion:'3.0.1',generation:0}),{code:'work_data_full.credential_reference_missing'});
});
