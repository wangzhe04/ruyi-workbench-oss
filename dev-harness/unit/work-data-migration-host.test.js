'use strict';
const {test}=require('node:test'),fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm'),assert=require('node:assert/strict');
const {fixture,hash,source,repo,functionBlock}=require('../lib/work-data-migration-host-fixture');
const { windowsOnly } = require('../lib/windows-only');

for(const generation of [0,1])test(generation?'generation-prefix source reads complete but an unbound synthetic generation still refuses publication':'preserved codec source scopes survive planned candidate writes and readonly publication',async t=>{
 const f=await fixture(t,{preserved:true});let root=f.base;
 if(generation){const before=await f.manifest.readActive(),candidate=await f.manifest.prepare({expected:before,mode:'plain'});root=candidate.root;await fsp.mkdir(path.join(root,'sessions'),{recursive:true});await fsp.writeFile(path.join(root,'config.json'),'{}');await fsp.writeFile(path.join(root,'sessions/one.json'),'{"id":"one","text":"ORIGINAL"}');await f.manifest.commit({expected:before,candidate});}
 else{await f.write('config.json','{}');await f.write('sessions/one.json','{"id":"one","text":"ORIGINAL"}');}
 const original=await fsp.readFile(path.join(root,'sessions/one.json')),expected=await f.manifest.readActive(),backup=await f.backupFirst();
 if(generation){await assert.rejects(f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_backup.binding_missing',operationMayHaveExecuted:true});
   const bytes=await fsp.readFile(path.join(f.state.candidate.root,'sessions/one.json'));assert.equal(bytes.includes(Buffer.from('ORIGINAL')),false);
   // The disjoint active root is captured and physically rechecked around the
   // batch. The original whole-base checks still fence its preparation writes.
   assert.deepEqual(f.state.nativeCaptures,[f.base,f.base,root,root,...Array(4).fill(f.base),root,root]);
   assert.deepEqual(await fsp.readFile(path.join(root,'sessions/one.json')),original);assert.equal((await f.manifest.readActive()).generation,1);return;
 }
 const token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});
 assert.equal(token.transformed.length,1);assert.equal(token.sourceGeneration,generation);assert.deepEqual(f.state.nativeCaptures,Array(18).fill(f.base));
 await f.host.publish(token);const count=f.state.nativeCaptures.length,proof=await f.host.verifyPublished(token);assert.equal(proof.generation,generation+1);assert.equal(proof.logicalFiles,1);assert.ok(f.state.nativeCaptures.length>count);assert.deepEqual(await fsp.readFile(path.join(root,'sessions/one.json')),original);
});

// The captured tree is registered by identity inside 01aa, so this harness cannot
// attach a release counter without product test hooks. This case therefore locks the
// failed-publication contract (error code, retryability, clean cancel); it does NOT
// prove the capture was released - that path has no discriminating regression yet.
test('failed publication reports the changed source, stays retryable and cancels without ownership uncertainty',async t=>{
 const f=await fixture(t,{preserved:true});await f.write('config.json','{}');
 const expected=await f.manifest.readActive(),backup=await f.backupFirst(),prepared=await f.host.prepare({...backup,expected,targetMode:'encrypted'});
 await f.write('sessions/one.json','{"id":"one","text":"CHANGED AFTER PREPARE"}');
 await assert.rejects(()=>f.host.publish(prepared),error=>/source_changed/.test(error.code||'')&&error.operationMayHaveExecuted!==true);
 await assert.rejects(()=>f.host.publish(prepared),error=>/source_changed/.test(error.code||''),'the same plan stays retryable instead of becoming busy or invalid');
 const canceled=await f.host.cancel(prepared);assert.equal(canceled.canceled,true);
 assert.equal((await f.manifest.readActive()).generation,0);
});

test('uploads owner replaces the raw candidate copy and still passes target verification', async t => {
 const uploadsOwnerFactory = async ({root}) => ({
  async sealAll() {
   for (const entry of await fsp.readdir(root, { withFileTypes: true })) if (entry.isDirectory()) await fsp.rm(path.join(root, entry.name), { recursive: true, force: true });
   const dir = path.join(root, 'a'.repeat(32), 'b'.repeat(32));
   await fsp.mkdir(dir, { recursive: true });
   await fsp.writeFile(path.join(dir, 'manifest.json'), Buffer.from('sealed manifest'));
   await fsp.writeFile(path.join(root, '_catalog-attachments-v1.json'), Buffer.from('sealed catalog'));
   return {};
  },
 });
 const f = await fixture(t, { uploadsOwnerFactory });
 await f.write('uploads/file_0123456789abcdef/a.bin', 'RAW');
 const expected = await f.manifest.readActive(), backup = await f.backupFirst();
 const prepared = await f.host.prepare({ ...backup, expected, targetMode: 'encrypted' });
 const candidate = prepared.candidate.root;
 assert.equal(fs.existsSync(path.join(candidate, 'uploads/file_0123456789abcdef')), false);
 assert.equal(await fsp.readFile(path.join(candidate, 'uploads/_catalog-attachments-v1.json'), 'utf8'), 'sealed catalog');
 assert.equal(await fsp.readFile(path.join(f.base, 'uploads/file_0123456789abcdef/a.bin'), 'utf8'), 'RAW');
 await f.host.publish(prepared);
 assert.equal((await f.host.verifyPublished(prepared)).readOnly, true);
});

test('real uploads owner seals the candidate generation with actual crypto', async t => {
 const f = await fixture(t, { realUploadsOwner: true });
 await f.write('uploads/file_0123456789abcdef/a.bin', 'REAL ATTACHMENT RAW');
 await f.write('uploads/toolimg_tag_abc/shot.png', 'TOOL IMAGE RAW');
 const expected = await f.manifest.readActive(), backup = await f.backupFirst();
 const prepared = await f.host.prepare({ ...backup, expected, targetMode: 'encrypted' });
 const candidate = prepared.candidate.root;
 assert.equal(fs.existsSync(path.join(candidate, 'uploads/file_0123456789abcdef')), false);
 assert.equal(fs.existsSync(path.join(candidate, 'uploads/toolimg_tag_abc')), false);
 assert.equal(fs.existsSync(path.join(candidate, 'uploads/_catalog-attachments-v1.json')), true);
 assert.equal(fs.existsSync(path.join(candidate, 'uploads/_catalog-tool-images-v1.json')), true);
 const sealedDirs = fs.readdirSync(path.join(candidate, 'uploads')).filter(name => /^[a-f0-9]{32}$/.test(name));
 assert.equal(sealedDirs.length, 2);
 const raw = [Buffer.from('REAL ATTACHMENT RAW'), Buffer.from('TOOL IMAGE RAW')];
 const leaked = [], uploadsRoot = path.join(candidate, 'uploads');
 const walk = async rel => {
  for (const entry of await fsp.readdir(path.join(uploadsRoot, rel), { withFileTypes: true })) {
   const child = rel ? rel + '/' + entry.name : entry.name;
   if (entry.isDirectory()) { await walk(child); continue; }
   const bytes = await fsp.readFile(path.join(uploadsRoot, child));
   if (raw.some(value => bytes.includes(value))) leaked.push(child);
  }
 };
 await walk('');
 assert.deepEqual(leaked, []);
 assert.equal(await fsp.readFile(path.join(f.base, 'uploads/file_0123456789abcdef/a.bin'), 'utf8'), 'REAL ATTACHMENT RAW');
 await f.host.publish(prepared);
 assert.equal(await fsp.readFile(path.join(f.base, 'uploads/file_0123456789abcdef/a.bin'), 'utf8'), 'REAL ATTACHMENT RAW');
 assert.equal((await f.host.verifyPublished(prepared)).readOnly, true);
});

for(const kind of ['DATA','identity','mtime','bound'])test('preserved migration refuses '+kind+' changes after candidate mutation and retains its executed receipt',async t=>{
 const f=await fixture(t,{preserved:true}),file=await f.write('sessions/one.json','{"id":"one","text":"ORIGINAL"}'),expected=await f.manifest.readActive(),backup=await f.backupFirst();let changed=false;
 f.state.onNativeCapture=async()=>{
  if(changed||!f.state.candidate||!fs.existsSync(path.join(f.state.candidate.root,'work-data-key-v1.json')))return;
  changed=true;
  if(kind==='bound')throw Object.assign(Error('closed native engineering bound refusal'),{code:'work_data_tree.preserved_native_engineering_limit'});
  if(kind==='DATA')await fsp.writeFile(file,'{"id":"one","text":"CHANGED"}');
  if(kind==='identity'){const bytes=await fsp.readFile(file);await fsp.rename(file,file+'.retained');await fsp.writeFile(file,bytes);await fsp.unlink(file+'.retained');}
  if(kind==='mtime'){const stat=await fsp.stat(file);await fsp.utimes(file,stat.atime,new Date(stat.mtimeMs+10000));}
 };
 await assert.rejects(f.host.prepare({...backup,expected,targetMode:'encrypted'}),error=>{
  assert.equal(error.operationMayHaveExecuted,true);assert.equal(error.resultUnavailable,true);assert.equal(error.retry,false);assert.equal(error.candidateRetained,f.state.candidate.root);
  assert.match(error.code,kind==='bound'?/preserved_native_engineering_limit/:/source_changed/);return true;
 });
 assert.equal(changed,true);assert.equal((await f.manifest.readActive()).generation,0);assert.ok(fs.existsSync(f.state.candidate.root));assert.ok(fs.existsSync(path.join(f.base,'.work-data','maintenance-v1.json')));
});
test('actual full snapshot -> new work master -> complete ordinary shadow -> exact manifest -> cold codec read',async t=>{
 const f=await fixture(t),raw='{ "number":9007199254740993, "duplicate":1, "duplicate":2, "workDataEncryptionV1": false, "unknown":{"workDataEncryptionV1":true} }\r\n';await f.write('config.json',raw);await f.write('sessions/sess_one.json','{"id":"sess_one","private":"HELLO"}');await f.write('uploads/file.bin',Buffer.from([0,255,3]));await fsp.mkdir(path.join(f.base,'uploads/empty'));
 const original=await fsp.readFile(path.join(f.base,'sessions/sess_one.json')),expected=await f.manifest.readActive(),backup=await f.backupFirst(),prepared=await f.host.prepare({...backup,expected,targetMode:'encrypted'});assert.equal((await f.manifest.readActive()).generation,0);assert.equal(JSON.parse(await fsp.readFile(path.join(prepared.candidate.root,'config.json'),'utf8')).workDataEncryptionV1,true);assert.match(await fsp.readFile(path.join(prepared.candidate.root,'config.json'),'utf8'),/9007199254740993/);const result=await f.host.publish(prepared);assert.equal(result.active.generation,1);assert.deepEqual(await fsp.readFile(path.join(f.base,'sessions/sess_one.json')),original);assert.deepEqual(await fsp.readFile(path.join(result.active.root,'uploads/file.bin')),Buffer.from([0,255,3]));assert.ok(fs.statSync(path.join(result.active.root,'uploads/empty')).isDirectory());
 const header=JSON.parse(await fsp.readFile(path.join(result.active.root,'work-data-key-v1.json'),'utf8')),keys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>true,store:{read:async()=>header}}),d=f.api.WorkDataMigrationCodecs.describe('sessions/sess_one.json'),store=f.fx.store.createText({...d,file:()=>path.join(result.active.root,'sessions/sess_one.json'),keys,enabled:()=>true,writeJson:f.fx.atomicWriteJson});assert.equal(await store.read(),'{"id":"sess_one","private":"HELLO"}');
});

test('backup rejection and changed original bytes refuse before key/shadow publication',async t=>{
 const f=await fixture(t),expected=await f.manifest.readActive();await f.write('uploads/raw.bin','ORIGINAL');await assert.rejects(()=>f.host.prepare({expected,targetMode:'encrypted',sourceProof:{sourceFiles:[],sourceDirectories:[]},backupReceipt:{}}),{code:'work_data_migration_host.backup_required'});assert.equal(f.state.candidate,undefined);
 const backup=await f.backupFirst();await f.write('uploads/raw.bin','PRESERVE NEW');await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.source_changed'});assert.equal(f.state.candidate,undefined);assert.equal(await fsp.readFile(path.join(f.base,'uploads/raw.bin'),'utf8'),'PRESERVE NEW');
});

test('owner loss at persisted candidate boundary creates no key and never publishes',async t=>{
 const f=await fixture(t);await f.write('config.json','{}');const expected=await f.manifest.readActive(),backup=await f.backupFirst();f.state.loseAtCandidate=true;await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.ownership_required'});assert.equal(fs.existsSync(path.join(f.state.candidate.root,'work-data-key-v1.json')),false);assert.equal((await f.manifest.readActive()).generation,0);
});

test('complete target hash and directory census refuses post-write media damage and unexplained empty directories',async t=>{
 for(const damage of[async candidate=>fsp.writeFile(path.join(candidate.root,'uploads/media'),'CORRUPTED'),async candidate=>fsp.mkdir(path.join(candidate.root,'unexplained'),{recursive:true})]){const f=await fixture(t);await f.write('uploads/media','ORIGINAL');const expected=await f.manifest.readActive(),backup=await f.backupFirst();f.state.damageTarget=damage;await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.target_verification'});assert.equal((await f.manifest.readActive()).generation,0);assert.equal(await fsp.readFile(path.join(f.base,'uploads/media'),'utf8'),'ORIGINAL');}
});

test('retained previous bodies never promote uncommitted rows past a v2 head',async t=>{
 const f=await fixture(t);await f.write('sessions/sess_one.json','{"id":"sess_one","storageVersion":2,"messageCount":0,"providerHistoryCount":0}');await f.write('sessions/sess_one.messages.ndjson','{"role":"user","text":"UNCOMMITTED"}\n');await f.write('sessions/sess_one.provider.ndjson','');await f.write('sessions/sess_one.messages.ndjson.prevbody','{"role":"user","text":"PREVIOUS"}\n');const expected=await f.manifest.readActive(),backup=await f.backupFirst();await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.session_owner_required'});assert.equal((await f.manifest.readActive()).generation,0);assert.match(await fsp.readFile(path.join(f.base,'sessions/sess_one.messages.ndjson'),'utf8'),/UNCOMMITTED/);assert.match(await fsp.readFile(path.join(f.base,'sessions/sess_one.messages.ndjson.prevbody'),'utf8'),/PREVIOUS/);
});

// Backup/sync tools often skip 0-byte files, and a Claude/Kimi CLI thread always has an empty
// provider body. A body absent from the copy whose head counts zero rows is an empty body (same
// rule as 02 sessionBodyAbsentAsEmpty) and must not block the whole migration; a missing body
// whose head counts rows is still lost committed data and keeps refusing.
test('a v2 session body absent from the source is empty only when its head counts zero rows',async t=>{
 for(const providerHistoryCount of[0,1]){
  const f=await fixture(t);await f.write('sessions/sess_one.json',JSON.stringify({id:'sess_one',storageVersion:2,messageCount:1,providerHistoryCount}));await f.write('sessions/sess_one.messages.ndjson','{"role":"user","content":"KEPT_PRIVATE"}\n');
  const expected=await f.manifest.readActive(),backup=await f.backupFirst();
  if(providerHistoryCount){await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.session_owner_required'});assert.equal((await f.manifest.readActive()).generation,0);continue;}
  const token=await f.host.prepare({...backup,expected,targetMode:'encrypted'}),active=(await f.host.publish(token)).active,proof=await f.host.verifyPublished(token);
  assert.equal(proof.generation,1);assert.equal(fs.existsSync(path.join(active.root,'sessions/sess_one.provider.ndjson')),false,'the migration does not invent the skipped body');
  const sealed=await fsp.readFile(path.join(active.root,'sessions/sess_one.messages.ndjson'),'utf8');assert.equal(sealed.split('\n').filter(Boolean).length,1);assert.equal(sealed.includes('KEPT_PRIVATE'),false,'the present body is still sealed');
 }
});

test('cancellation keeps original source authority, exact bytes and owned candidate for explicit recovery',async t=>{
 const f=await fixture(t);await f.write('mcp-consumers-v1.json','{ "privateToken":"LOCAL", "rows":[] }\n');await f.write('generated/mcp-sync-sidecar.json','{"binding":"PRESERVE"}');const expected=await f.manifest.readActive(),backup=await f.backupFirst(),prepared=await f.host.prepare({...backup,expected,targetMode:'encrypted'});assert.equal(await fsp.readFile(path.join(prepared.candidate.root,'mcp-consumers-v1.json'),'utf8'),'{ "privateToken":"LOCAL", "rows":[] }\n');assert.equal(await fsp.readFile(path.join(prepared.candidate.root,'generated/mcp-sync-sidecar.json'),'utf8'),'{"binding":"PRESERVE"}');const canceled=await f.host.cancel(prepared);assert.equal(canceled.canceled,true);assert.equal(fs.existsSync(canceled.candidateRetained),true);assert.equal((await f.manifest.readActive()).generation,0);assert.equal(await fsp.readFile(path.join(f.base,'generated/mcp-sync-sidecar.json'),'utf8'),'{"binding":"PRESERVE"}');
});

test('explicit plain migration decodes both real gzip layers, preserves the existing master and retains encrypted source bytes',async t=>{
 const f=await fixture(t),maker=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>false,store:{read:async()=>f.api.WorkDataKeys.empty()}}),staged=await maker.stageNew();await f.write('work-data-key-v1.json',JSON.stringify(staged.header));staged.lease.release();const keys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>true,store:{read:async()=>staged.header}});
 const relative='agent-runs/run_one/node_one.events.ndjson.gz',d=f.api.WorkDataMigrationCodecs.describe(relative),row='{ "type":"event", "body":"原始", "number":9007199254740993, "dupe":1, "dupe":2 }',lease=await keys.snapshot(),factory=f.fx.WorkDataRecords.encodeRecordFactory(row,lease.key,{instanceId:lease.instanceId,sessionId:'run_one',runId:'node_one',kind:'agent-run-events',ordinal:0},4*1024*1024);let inner='';try{for await(const part of factory())inner+=part;}finally{factory.dispose();lease.release();}const gzip=require('node:zlib').gzipSync(Buffer.from(inner));await fsp.mkdir(path.dirname(path.join(f.base,relative)),{recursive:true});const binary=f.fx.store.createBinary({...d,file:()=>path.join(f.base,relative),keys,enabled:()=>true,chunked:true,maxPlaintextBytes:4*1024*1024,maxBinaryBytes:4*1024*1024,writeJson:f.fx.atomicWriteJson,validateLegacyBinary:bytes=>{require('node:zlib').gunzipSync(bytes);return true;}});await binary.write(gzip);await f.write('config.json','{ "workDataEncryptionV1": true, "unknown":{"workDataEncryptionV1":true} }\n');const original=await fsp.readFile(path.join(f.base,relative)),expected=await f.manifest.readActive(),backup=await f.backupFirst(),prepared=await f.host.prepare({...backup,expected,targetMode:'plain'}),active=(await f.host.publish(prepared)).active;assert.equal((await f.host.verifyPublished(prepared)).mode,'plain');
 assert.equal(require('node:zlib').gunzipSync(await fsp.readFile(path.join(active.root,relative))).toString('utf8'),row+'\n');assert.deepEqual(await fsp.readFile(path.join(f.base,relative)),original);assert.equal(JSON.parse(await fsp.readFile(path.join(active.root,'config.json'),'utf8')).workDataEncryptionV1,false);const targetHeader=JSON.parse(await fsp.readFile(path.join(active.root,'work-data-key-v1.json'),'utf8')),targetKeys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>false,store:{read:async()=>targetHeader}}),a=await keys.snapshot(),b=await targetKeys.snapshot();try{assert.equal(a.instanceId,b.instanceId);assert.deepEqual(a.key,b.key);}finally{a.release();b.release();}
});

test('a package held only in memory cannot authorize mutation without its durable backup receipt',async t=>{
 const f=await fixture(t);await f.write('config.json','{}');const expected=await f.manifest.readActive(),backup=await f.backupFirst();f.state.backed=false;await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.backup_required'});assert.equal(f.state.candidate,undefined);
});

test('unexplained native-control additions cannot hide behind the special-owner path prefix',async t=>{
 const f=await fixture(t);await f.write('config.json','{}');const expected=await f.manifest.readActive(),backup=await f.backupFirst();f.state.damageTarget=async()=>fsp.writeFile(path.join(f.base,'.work-data/skill-backups/UNKNOWN'),'PRESERVE UNKNOWN');await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.source_changed'});assert.equal(await fsp.readFile(path.join(f.base,'.work-data/skill-backups/UNKNOWN'),'utf8'),'PRESERVE UNKNOWN');assert.equal((await f.manifest.readActive()).generation,0);
});

test('ambiguous publication is one-shot and prevents both retry and old-authority cancellation',async t=>{
 const f=await fixture(t);await f.write('config.json','{}');const expected=await f.manifest.readActive(),backup=await f.backupFirst(),prepared=await f.host.prepare({...backup,expected,targetMode:'encrypted'});f.state.publishFailure=Object.freeze(Object.assign(Error('simulated post-rename failure'),{commitUncertain:false}));await assert.rejects(()=>f.host.publish(prepared),error=>error.commitUncertain===true&&error.retry===false);assert.equal((await f.manifest.readActive()).generation,1);await assert.rejects(()=>f.host.publish(prepared),{code:'work_data_migration_host.publish_already_attempted',commitUncertain:true});await assert.rejects(()=>f.host.cancel(prepared),{code:'work_data_migration_host.publish_already_attempted',commitUncertain:true});
});

test('published token supports repeated cold read-only proof but cannot replay publish or cancellation',async t=>{
 const f=await fixture(t);await f.write('sessions/sess_one.json','{"id":"sess_one","private":"COLD"}');await f.write('sessions/sess_one.messages.ndjson','{"role":"user","text":"MESSAGE"}\n');await f.write('sessions/sess_one.messages.ndjson.prevbody','{"role":"user","text":"PREVIOUS"}\n');
 const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});await assert.rejects(()=>f.host.verifyPublished(token),{code:'work_data_migration_host.published_token_invalid'});await f.host.publish(token);
 const events=f.special.state.events.length,publishCount=f.state.events.filter(e=>e==='publish').length;
 const first=await f.host.verifyPublished(token),second=await f.host.verifyPublished(token);assert.equal(first.readOnly,true);assert.equal(first.logicalFiles,3);assert.equal(first.targetSha256,second.targetSha256);assert.equal(first.specialSha256,second.specialSha256);assert.equal(f.special.state.events.length,events);assert.equal(f.state.events.filter(e=>e==='publish').length,publishCount);
 await assert.rejects(()=>f.host.publish(token),{code:'work_data_migration_host.prepared_invalid'});await assert.rejects(()=>f.host.cancel(token),{code:'work_data_migration_host.prepared_invalid'});assert.equal((await f.host.verifyPublished(token)).readOnly,true);
});
test('the final intent fence reuses decoded proof only with freshly verified target and special bytes',async t=>{
 const f=await fixture(t,{preserved:true});await f.write('sessions/one.json','{"id":"one"}');
 const expected=await f.manifest.readActive(),backup=await f.backupFirst();
 const token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});
 await f.host.publish(token);
 const first=await f.host.verifyPublished(token),count=f.state.nativeCaptures.length;
 const special=path.join(f.base,'.work-data','skill-backups');
 assert.equal(await f.host.verifyPublished(token,{recheck:true}),first);
 assert.deepEqual(f.state.nativeCaptures.slice(count),[token.candidate.root,token.candidate.root,special,special]);
 const file=path.join(token.candidate.root,'sessions','one.json'),bytes=await fsp.readFile(file);
 await fsp.rename(file,file+'.old');await fsp.writeFile(file,bytes);await fsp.unlink(file+'.old');
 await assert.rejects(f.host.verifyPublished(token,{recheck:true}),{code:'work_data_migration_host.published_target_changed'});
});
// 151 阶段 3A(150 号文 W5、149 号文 r48):收尾复核里只有原生元数据(NTFS 四项时间)漂移、字节与身份不变时,
// 不再判「发布被改」,而是回落到完整的重新资格审查;通过即可收尾,内容一变仍拒绝。
test('3A W5: metadata-only drift at the final fence falls back to a full requalification instead of refusing completion',async t=>{
 const f=await fixture(t,{preserved:true});await f.write('sessions/one.json','{"id":"one"}');
 const expected=await f.manifest.readActive(),backup=await f.backupFirst();
 const token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});
 await f.host.publish(token);
 const first=await f.host.verifyPublished(token),special=path.join(f.base,'.work-data','skill-backups');
 // A later LastAccess on one published file: same names, identities and bytes.
 f.state.nativeTimes=(root,rel)=>root===token.candidate.root&&rel==='sessions/one.json'?['1','999','3','4']:null;
 const count=f.state.nativeCaptures.length,second=await f.host.verifyPublished(token,{recheck:true});
 assert.notEqual(second,first,'a full requalification issued a fresh proof');
 assert.deepEqual({...second,active:undefined},{...first,active:undefined});
 assert.ok(f.state.nativeCaptures.slice(count).filter(root=>root===token.candidate.root).length>=3,'the drift was followed by a full target census');
 assert.ok(f.state.nativeCaptures.slice(count).includes(special));
 // The fresh qualification becomes the new fence: an unchanged recheck reuses it.
 assert.equal(await f.host.verifyPublished(token,{recheck:true}),second);
 // Content still wins over metadata: a byte change is refused exactly as before.
 await fsp.writeFile(path.join(token.candidate.root,'sessions','one.json'),'{"id":"tampered"}');
 await assert.rejects(f.host.verifyPublished(token,{recheck:true}),{code:'work_data_migration_host.published_target_changed'});
});
test('published verification refuses changed target bytes or a new empty target directory',async t=>{
 for(const damage of[async token=>fsp.writeFile(path.join(token.candidate.root,'uploads/raw'),'CHANGE'),async token=>fsp.mkdir(path.join(token.candidate.root,'unexplained'))]){const f=await fixture(t);await f.write('uploads/raw','RAW');const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});await f.host.publish(token);await damage(token);await assert.rejects(()=>f.host.verifyPublished(token),{code:'work_data_migration_host.published_target_changed'});assert.equal((await f.manifest.readActive()).generation,1);}
});
test('published verification cold-unprotects staged key and rejects failed native account unlock',async t=>{
 const f=await fixture(t);await f.write('uploads/raw','RAW ONLY');const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});await f.host.publish(token);const run=f.protector.run;f.protector.run=async()=>{throw Error('different native account');};await assert.rejects(()=>f.host.verifyPublished(token));f.protector.run=run;assert.equal((await f.host.verifyPublished(token)).readOnly,true);
});
test('published verification rejects changed authority and byte-identical file replacement',async t=>{
 for(const damage of[async(f,token)=>{const file=path.join(f.base,'.work-data','active-v1.json'),data=JSON.parse(await fsp.readFile(file,'utf8'));data.generation++;await fsp.writeFile(file,JSON.stringify(data));},async(f,token)=>{const file=path.join(token.candidate.root,'uploads/raw'),data=await fsp.readFile(file);await fsp.rename(file,file+'.retired');await fsp.writeFile(file,data);await fsp.unlink(file+'.retired');}]){const f=await fixture(t);await f.write('uploads/raw','RAW');const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});await f.host.publish(token);await damage(f,token);await assert.rejects(()=>f.host.verifyPublished(token));}
});
test('published verification rejects native owner identity loss and unknown special controls without recovering them',async t=>{
 for(const damage of[async f=>{const info=f.special.native.info;f.special.native.info=async root=>({...await info(root),id:'1'.repeat(24)});},async f=>fsp.writeFile(path.join(f.base,'.work-data','skill-backups','unknown'),'PRESERVE')]){const f=await fixture(t);const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'});await f.host.publish(token);await damage(f);await assert.rejects(()=>f.host.verifyPublished(token));assert.equal((await f.manifest.readActive()).generation,1);}
});
test('read-only codec verification authenticates actual outer and inner gzip plus mode',async t=>{
 const f=await fixture(t),maker=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>false,store:{read:async()=>f.api.WorkDataKeys.empty()}}),staged=await maker.stageNew();await f.write('work-data-key-v1.json',JSON.stringify(staged.header));staged.lease.release();
 const keys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>true,store:{read:async()=>staged.header}}),relative='agent-runs/run_one/node_one.events.ndjson.gz',d=f.api.WorkDataMigrationCodecs.describe(relative),row='{"body":"NESTED"}',lease=await keys.snapshot(),factory=f.fx.WorkDataRecords.encodeRecordFactory(row,lease.key,{instanceId:lease.instanceId,sessionId:'run_one',runId:'node_one',kind:'agent-run-events',ordinal:0},4*1024*1024);let inner='';try{for await(const part of factory())inner+=part;}finally{factory.dispose();lease.release();}await fsp.mkdir(path.dirname(path.join(f.base,relative)),{recursive:true});await f.fx.store.createBinary({...d,file:()=>path.join(f.base,relative),keys,enabled:()=>true,chunked:true,maxPlaintextBytes:4*1024*1024,maxBinaryBytes:4*1024*1024,writeJson:f.fx.atomicWriteJson,validateLegacyBinary:()=>true}).write(require('node:zlib').gzipSync(Buffer.from(inner)));
 const bridge=f.api.WorkDataMigrationCodecs.create({sourceRoot:f.base,targetRoot:path.dirname(f.base),sourceKeys:keys,targetKeys:keys,writeJson:()=>{throw Error('verify must never write');}}),before=await fsp.readFile(path.join(f.base,relative));const proof=await bridge.verify({relative,targetMode:'encrypted'});assert.equal(proof.logicalHash,hash(row+'\n'));assert.equal(proof.logicalBytes,Buffer.byteLength(row+'\n'));await assert.rejects(()=>bridge.verify({relative,targetMode:'plain'}),{code:'work_data_migration.verification_failed'});assert.deepEqual(await fsp.readFile(path.join(f.base,relative)),before);
});

test('actual Windows case-only owner path preserves semantic session ID and encrypts before real factory cold read', windowsOnly, async t=>{
 assert.equal(process.platform,'win32');const f=await fixture(t),logical='{"id":"Sess_Case","private":"CASE_PRIVATE_MUST_ENCRYPT"}';await f.write('sessions/Sess_Case.json',logical);
 await fsp.rename(path.join(f.base,'sessions'),path.join(f.base,'case-stage'));await fsp.rename(path.join(f.base,'case-stage'),path.join(f.base,'Sessions'));await fsp.rename(path.join(f.base,'Sessions','Sess_Case.json'),path.join(f.base,'Sessions','case-stage'));await fsp.rename(path.join(f.base,'Sessions','case-stage'),path.join(f.base,'Sessions','Sess_Case.JSON'));
 const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'}),active=(await f.host.publish(token)).active,bytes=await fsp.readFile(path.join(active.root,'Sessions','Sess_Case.JSON'));assert.equal(bytes.includes(Buffer.from('CASE_PRIVATE_MUST_ENCRYPT')),false);
 const header=JSON.parse(await fsp.readFile(path.join(active.root,'work-data-key-v1.json'),'utf8')),keys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>true,store:{read:async()=>header}});
 const actual=vm.runInNewContext(functionBlock(source('02-session-store.js'),'sessionHeadStore')+';sessionHeadStore',{WorkDataStore:f.fx.store,sessionPath:id=>path.join(active.root,'sessions',id+'.json'),SESSION_HEAD_ADAPTER_SCHEMA:2,workDataKeys:keys,atomicWriteJson:f.fx.atomicWriteJson,readConfig:async()=>({workDataEncryptionV1:true})});assert.equal(await actual('Sess_Case').read(),logical);await assert.rejects(()=>actual('sess_case').read());
});
test('Windows owner matching folds fixed syntax while retaining per-owner semantic ID rules', windowsOnly, async t=>{
 const f=await fixture(t),describe=f.api.WorkDataMigrationCodecs.describe;
 assert.equal(describe('MEMORY/GLOBAL/Case_Entry.MD').scopeId,'global');assert.equal(describe('MEMORY/GLOBAL/Case_Entry.MD').recordId,'memory:Case_Entry');assert.equal(describe('MEMORY/PROJECT/ABCDEF0123456789/META.JSON').scopeId,'project:abcdef0123456789');assert.equal(describe('WEBCACHE/'+'A'.repeat(64)+'.JSON').recordId,'web-cache:'+'a'.repeat(64));
 assert.equal(describe('Playbooks/MiXeD.JSON').recordId,'playbook:'+hash('MiXeD.JSON'));assert.equal(describe('Steward/Visits/MiXeD.JSON').recordId,'visit:'+hash('mixed.json'));assert.equal(describe('Agent-Runs/Run_Case/Node_Case.EVENTS.NDJSON.GZ').runId,'Node_Case');assert.equal(describe('Sessions/Sess_Case.JSON').recordId,'Sess_Case');assert.equal(describe('Sessions/INDEX.JSON').recordId,'session-index');
});
test('Windows previous-body suffix case encrypts every row with canonical fixed kind and original session ID', windowsOnly, async t=>{
 const f=await fixture(t),logical='{"role":"user","text":"PREVIOUS_PRIVATE"}\n',relative='Sessions/Sess_Case.MESSAGES.NDJSON.PREVBODY';await f.write(relative,logical);const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'}),active=(await f.host.publish(token)).active;const bytes=await fsp.readFile(path.join(active.root,relative),'utf8');assert.equal(bytes.includes('PREVIOUS_PRIVATE'),false);const header=JSON.parse(await fsp.readFile(path.join(active.root,'work-data-key-v1.json'),'utf8')),keys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>true,store:{read:async()=>header}}),lease=await keys.snapshot();try{assert.equal(f.fx.WorkDataRecords.decodeLine(bytes.trimEnd(),lease.key,{instanceId:lease.instanceId,sessionId:'Sess_Case',kind:'messages',ordinal:0}),logical.trimEnd());}finally{lease.release();}
});
test('fullsnapshot consumes fixed owner case paths as authenticated codec sources with exact key closure', windowsOnly, async t=>{
 const f=await fixture(t),maker=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>false,store:{read:async()=>f.api.WorkDataKeys.empty()}}),staged=await maker.stageNew();await f.write('WORK-DATA-KEY-V1.JSON',JSON.stringify(staged.header));staged.lease.release();const keys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>true,store:{read:async()=>staged.header}}),file=await f.write('Sessions/Sess_Case.JSON','{}'),d=f.api.WorkDataMigrationCodecs.describe('sessions/Sess_Case.json');await f.fx.store.createText({...d,file:()=>file,keys,enabled:()=>true,writeJson:f.fx.atomicWriteJson}).write('{"id":"Sess_Case","text":"AUTH_PRIVATE"}');
 const backup=await f.backupFirst();assert.equal(backup.sourceProof.keyIds.length,1);assert.equal(await f.fx.store.createText({...d,file:()=>file,keys,enabled:()=>true,writeJson:f.fx.atomicWriteJson}).read(),'{"id":"Sess_Case","text":"AUTH_PRIVATE"}');
});
test('Windows memory fixed GLOBAL and mixed-case run IDs decrypt through their actual production factories', windowsOnly, async t=>{
 const f=await fixture(t),memory='---\nname: Case\n---\nMEMORY_CASE_PRIVATE',run='{"id":"Node_Case","sessionId":"Run_Case","nodes":[]}';await f.write('Memory/GLOBAL/Case_Entry.MD',memory);await f.write('Agent-Runs/Run_Case/Node_Case.JSON',run);const expected=await f.manifest.readActive(),backup=await f.backupFirst(),token=await f.host.prepare({...backup,expected,targetMode:'encrypted'}),active=(await f.host.publish(token)).active,header=JSON.parse(await fsp.readFile(path.join(active.root,'work-data-key-v1.json'),'utf8')),keys=f.api.WorkDataKeys.create({protector:f.protector,enabled:()=>true,store:{read:async()=>header}});f.fx.store.Hooks.keys=keys;
 const ctx={WorkDataStore:f.fx.store,path,paths:{memory:path.join(active.root,'memory')},memoryGlobalDir:()=>path.join(active.root,'memory','global'),SKILL_ID_RE:/^[A-Za-z0-9_-]{1,64}$/,readConfig:async()=>({workDataEncryptionV1:true}),atomicWriteJson:f.fx.atomicWriteJson};const actualMemory=vm.runInNewContext(functionBlock(source('06d-memory-domain.js'),'memoryBodyScope')+'\n'+functionBlock(source('06d-memory-domain.js'),'memoryBodyStore')+';memoryBodyStore',ctx);assert.equal(await actualMemory(ctx.memoryGlobalDir(),'Case_Entry').read(),memory);
 const actualRun=vm.runInNewContext(functionBlock(source('07-autonomy.js'),'agentRunSnapshotStore')+';agentRunSnapshotStore',{WorkDataStore:f.fx.store,safeSessionId:id=>id,agentRunFile:(sid,rid)=>path.join(active.root,'agent-runs',sid,rid+'.json'),agentRunSnapshotCredential:async()=>({...await keys.snapshot(),stamp:'cold-test'}),readConfig:ctx.readConfig,atomicWriteJson:f.fx.atomicWriteJson,safeJsonParse:text=>JSON.parse(text)});assert.equal(await actualRun('Run_Case','Node_Case').read(),run);
});
test('known retained owner suffix refuses before publication without changing original config backups or media',async t=>{
 const f=await fixture(t),logical='{"id":"sess_one","text":"RETAINED_PRIVATE"}';await f.write('sessions/sess_one.json.prev',logical);await f.write('config.json.prev','{"oldConfig":true}');await f.write('uploads/media.bak','MEDIA');const expected=await f.manifest.readActive(),backup=await f.backupFirst();await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.special_owner_required'});assert.equal((await f.manifest.readActive()).generation,0);assert.equal(await fsp.readFile(path.join(f.base,'sessions/sess_one.json.prev'),'utf8'),logical);
});
test('intrinsic session head ID case alias must refuse before publication instead of manufacturing a new encrypted ID',async t=>{
 const f=await fixture(t);await f.write('sessions/SESS_ONE.json','{"id":"sess_one","private":"ORIGINAL_PRIVATE"}');await f.write('sessions/index.json','[{"id":"sess_one"}]');const expected=await f.manifest.readActive(),backup=await f.backupFirst();await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.session_owner_required'});assert.equal((await f.manifest.readActive()).generation,0);assert.match(await fsp.readFile(path.join(f.base,'sessions/SESS_ONE.json'),'utf8'),/ORIGINAL_PRIVATE/);
});
test('session body ID and durable index case aliases cannot silently diverge from the actual logical owner', windowsOnly, async t=>{
 for(const type of['body','index']){const f=await fixture(t);if(type==='body'){await f.write('sessions/sess_one.json','{"id":"sess_one","storageVersion":2,"messageCount":1,"providerHistoryCount":0}');await f.write('sessions/SESS_ONE.messages.ndjson','{"role":"user","text":"PRIVATE"}\n');await f.write('sessions/sess_one.provider.ndjson','');}else{await f.write('sessions/SESS_ONE.json','{"name":"older head without id"}');await f.write('sessions/index.json','[{"id":"sess_one"}]');}const expected=await f.manifest.readActive(),backup=await f.backupFirst();await assert.rejects(()=>f.host.prepare({...backup,expected,targetMode:'encrypted'}),{code:'work_data_migration_host.session_owner_required'});assert.equal((await f.manifest.readActive()).generation,0);}
});
