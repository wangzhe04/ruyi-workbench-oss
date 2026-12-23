'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixture,authority,job,status,deferred}=require('../lib/work-data-settings-fixture');
const populate=async f=>{f.click('workDataPickBackup');await f.flush();f.change('workDataPassword','a long private password');f.change('workDataPasswordConfirm','a long private password');};
const respond=(route,options)=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:status();
test('mount once preserves the draft and displays actual authority independently of config mirror',async()=>{
 const f=fixture(()=>status({configMirror:true}));await f.panel.refresh();assert.equal(f.find('workDataSummary').dataset.mode,'plain');f.change('workDataPassword','typed draft');assert.equal(f.mount(),f.panel);await f.flush();assert.equal(f.find('workDataPassword').value,'typed draft');assert.equal(f.host.children.filter(e=>e.id==='workDataHeading').length,1);f.panel.dispose();
 const html=fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/public/index.html'),'utf8');assert.match(html,/id="privacySettings"[^>]*><\/section>\s*<section[^>]*id="dataBackupSettings"[^>]*><\/section>\s*<section[^>]*id="workDataSettings"/);
});
test('password confirmation, byte bound, selected existing backup folder and current mode gate real submit',async()=>{
 const f=fixture(respond);await f.panel.refresh();assert.equal(f.find('workDataSubmit').disabled,true);await populate(f);assert.equal(f.find('workDataSubmit').disabled,false);f.change('workDataPasswordConfirm','other');assert.equal(f.find('workDataSubmit').disabled,true);f.change('workDataPassword','密'.repeat(400));f.change('workDataPasswordConfirm','密'.repeat(400));assert.equal(f.find('workDataSubmit').disabled,true);f.change('workDataPassword','short');f.change('workDataPasswordConfirm','short');assert.equal(f.find('workDataSubmit').disabled,true);assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0);f.panel.dispose();
});
test('one actual POST clears both secrets immediately and handoff never reports migration success or offers cancellation',async()=>{
 const hold=deferred(),a=authority();const f=fixture(route=>route==='/api/work-data/jobs'?hold.promise:respond(route));await f.panel.refresh();await populate(f);f.click('workDataSubmit');f.click('workDataSubmit');assert.equal(f.find('workDataConfirm').hidden,false);assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0);f.click('workDataConfirmGo');f.click('workDataConfirmGo');assert.equal(f.find('workDataPassword').value,'');assert.equal(f.find('workDataPasswordConfirm').value,'');const writes=f.calls.filter(x=>x.route==='/api/work-data/jobs');assert.equal(writes.length,1);assert.deepEqual(writes[0].body.expectedAuthority,a);assert.equal(writes[0].body.password,'a long private password');assert.deepEqual(Object.keys(writes[0].body).sort(),['backupDirectory','expectedAuthority','operation','password']);hold.resolve({ok:true,job:job({state:'handoff',takeover:true,cancellable:false})});await f.flush();assert.equal(f.find('workDataCancel').disabled,true);assert.match(f.find('workDataProgress').textContent,/Handing off/);assert.doesNotMatch(f.find('workDataProgress').textContent,/successfully|completed/i);assert.equal(f.find('workDataSummary').dataset.mode,'plain');f.panel.dispose();
});
test('disable requires explicit plaintext confirmation and sends only the complete expected authority',async()=>{
 const a=authority('encrypted');const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:route==='/api/work-data/jobs'?{ok:true,job:job({operation:'disable'})}:status({authority:a}));await f.panel.refresh();f.change('workDataOperation','disable','change');await populate(f);assert.equal(f.find('workDataSubmit').disabled,true);f.change('workDataConfirmPlaintext',true);assert.equal(f.find('workDataSubmit').disabled,false);f.click('workDataSubmit');await f.flush();const body=f.calls.find(x=>x.route==='/api/work-data/jobs').body;assert.equal(body.confirmPlaintext,true);assert.deepEqual(body.expectedAuthority,a);assert.equal(f.find('workDataConfirmPlaintext').checked,false);f.panel.dispose();
});
// ── restore: one real upload, then one job ───────────────────────────────────
const uploadReady=()=>({uploadMaxBytes:536870888,selectedBase:'E:\\Synthetic Source',capabilities:{worker:true,upload:true,download:false}});
const ticket='e'.repeat(48);
const backupFile=(text='sealed restore package')=>new File([Buffer.from(text)],'restore.ruyi',{type:'application/octet-stream'});
const restoreStatus=extra=>status({...uploadReady(),...extra});
const restoreForm=async f=>{await populate(f);f.change('workDataOperation','restore','change');f.click('workDataPickParent');await f.flush();f.change('workDataRestoreName','Restored');f.change('workDataPassword','a long private password');f.change('workDataPasswordConfirm','a long private password');};
const json=(value,statusCode)=>new Response(JSON.stringify(value),{status:statusCode,headers:{'content-type':'application/json'}});
const restoreAccept=(route,options)=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}
  :route==='/api/work-data/jobs'?{ok:true,job:job({operation:'restore',state:'queued'})}:restoreStatus();
test('restore uploads exactly one real package then submits one complete job with its ticket and target',async()=>{
 const file=backupFile();
 const f=fixture(restoreAccept,()=>json({ok:true,uploadId:ticket},201));
 await f.panel.refresh();await restoreForm(f);
 assert.equal(f.find('workDataUnavailable').hidden,true,'worker+upload are both advertised');
 assert.equal(f.find('workDataSubmit').disabled,true,'a restore without a chosen package cannot be submitted');
 f.selectFile('workDataRestoreFile',file);f.change('workDataConfirmRestore',true);
 assert.equal(f.find('workDataSubmit').disabled,false);
 f.click('workDataSubmit');f.click('workDataSubmit');
 assert.equal(f.find('workDataPassword').value,'','the password is cleared as soon as submission starts');
 assert.equal(f.find('workDataPasswordConfirm').value,'');
 await f.flush();
 assert.equal(f.rawCalls.length,1,'exactly one upload');
 const raw=f.rawCalls[0];
 assert.equal(raw.route,'/api/work-data/uploads');assert.equal(raw.method,'POST');
 assert.equal(raw.headers['content-type'],'application/octet-stream');
 assert.equal(raw.body,file,'the File itself is the request body (not a JSON projection of it)');
 assert.equal(raw.noTokenReplay,true,'a 403 token refresh must never silently retransmit the package');
 assert.deepEqual(raw.bytes,Buffer.from('sealed restore package'));
 const writes=f.calls.filter(x=>x.route==='/api/work-data/jobs');
 assert.equal(writes.length,1,'exactly one job');
 assert.equal(writes[0].seq>raw.seq,true,'the job is submitted only after the upload returned a ticket');
 assert.equal(writes[0].noTokenReplay,true,'the restore job POST must not be replayed after a 403 token refresh either');
 assert.equal(writes[0].body.operation,'restore');assert.equal(writes[0].body.uploadId,ticket);
 assert.equal(writes[0].body.targetDirectory,'E:\\Synthetic Backup\\Restored');
 assert.equal(writes[0].body.backupDirectory,'E:\\Synthetic Backup');
 assert.equal(writes[0].body.password,'a long private password');
 assert.deepEqual(writes[0].body.expectedAuthority,authority());
 assert.deepEqual(Object.keys(writes[0].body).sort(),['backupDirectory','expectedAuthority','operation','password','targetDirectory','uploadId']);
 assert.equal(f.find('workDataSummary').dataset.mode,'plain');
 f.panel.dispose();
});
test('restore stays refused without the upload capability while export never depends on download',async()=>{
 const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}
  :route==='/api/work-data/jobs'?{ok:true,job:job({operation:'export',state:'queued'})}:status(),()=>json({ok:true,uploadId:ticket},201));
 await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);
 assert.match(f.find('workDataUnavailable').textContent,/work_data_setup\.restore_unavailable/);
 assert.equal(f.find('workDataSubmit').disabled,true,'restore is refused when upload=false even with a complete form');
 assert.equal(f.find('workDataRestoreFile').disabled,false,'the file picker is disabled only by the ordinary disabled state');
 f.click('workDataSubmit');await f.flush();
 assert.equal(f.rawCalls.length,0,'a refused restore never uploads a package');
 assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0,'and never creates a job');
 f.change('workDataOperation','export','change');await populate(f);
 assert.equal(f.find('workDataUnavailable').hidden,true,'export must not be gated by download=false');
 assert.equal(f.find('workDataSubmit').disabled,false,'export is a backup-directory product, not a download');
 f.click('workDataSubmit');await f.flush();
 const writes=f.calls.filter(x=>x.route==='/api/work-data/jobs');
 assert.equal(writes.length,1);assert.equal(writes[0].body.operation,'export');
 assert.equal(f.calls.filter(x=>/download/.test(x.route)).length,0);
 // The one download entry is the current result's id-scoped route; there is no
 // directory, path or historical-package entry anywhere in the UI.
 const source=fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/public/js/work-data-settings.js'),'utf8');
 assert.match(source,/\/api\/work-data\/results\/' \+ result\.id \+ '\/package/);
 assert.equal(f.find('workDataDownload').hidden,true,'no current result means no package action is offered');
 assert.equal(f.rawCalls.length,0);
 f.panel.dispose();
 const g=fixture(()=>status({capabilities:{worker:false,upload:true,download:false}}));await g.panel.refresh();assert.match(g.find('workDataUnavailable').textContent,/worker_unavailable/);g.panel.dispose();
});
test('restore requires exactly one non-empty file before any upload happens',async()=>{
 const f=fixture(restoreAccept,()=>json({ok:true,uploadId:ticket},201));
 await f.panel.refresh();await restoreForm(f);
 const submitDisabled=()=>f.find('workDataSubmit').disabled;
 assert.equal(submitDisabled(),true,'no file selected');
 f.selectFile('workDataRestoreFile',new File([],'empty.ruyi',{type:'application/octet-stream'}));
 assert.equal(submitDisabled(),true,'an empty package is not a real restore input');
 f.selectFile('workDataRestoreFile',null);
 assert.equal(submitDisabled(),true,'clearing the picker closes the gate again');
 f.selectFile('workDataRestoreFile',[backupFile(),backupFile()]);
 assert.equal(submitDisabled(),true,'exactly one package, never a second file');
 f.selectFile('workDataRestoreFile',{name:'forged.ruyi'});
 assert.equal(submitDisabled(),true,'an object without a real byte size is not a File');
 f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);
 assert.equal(submitDisabled(),false);
 f.click('workDataSubmit');await f.flush();
 assert.equal(f.rawCalls.length,1,'only the real File reached the upload route');
 f.panel.dispose();
});
test('an upload 4xx refusal re-enables the form, creates no job and is never retried',async()=>{
 const f=fixture(restoreAccept,()=>json({ok:false,error:{code:'work_data_setup.body_too_large'}},413));
 await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);
 f.click('workDataSubmit');await f.flush();
 assert.match(f.find('workDataNotice').textContent,/work_data_setup\.body_too_large/);
 assert.equal(f.find('workDataPassword').disabled,false,'an explicit 4xx refusal allows correction');
 assert.equal(f.find('workDataPassword').value,'');
 assert.equal(f.rawCalls.length,1);assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0,'no job after a refused upload');
 await f.poll();
 assert.equal(f.rawCalls.length,1,'the refused upload is not retried automatically');
 f.panel.dispose();
});
test('upload 5xx, a lost response and a malformed success stay uncertain without a job or a retransmission',async()=>{
 const failures=[
  ()=>json({ok:false,error:{code:'work_data_setup.upload_unavailable'}},503),
  ()=>{throw new TypeError('Failed to fetch');},
  ()=>json({ok:true,uploadId:'not-a-ticket'},201),
  ()=>json({ok:true,uploadId:'E'.repeat(48)},201),
  ()=>json({ok:false,uploadId:ticket},201),
 ];
 for(const [index,failure] of failures.entries()){
  const f=fixture(restoreAccept,failure);
  await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);
  f.click('workDataSubmit');await f.flush();
  assert.equal(f.find('workDataPassword').disabled,true,`case ${index}: an unconfirmed upload locks the form`);
  assert.equal(f.rawCalls.length,1,`case ${index}: one upload attempt`);
  assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0,`case ${index}: no job without a ticket`);
  await f.poll();
  assert.equal(f.rawCalls.length,1,`case ${index}: the package is never uploaded twice`);
  assert.equal(f.find('workDataPassword').disabled,true,`case ${index}: still uncertain after a status read`);
  f.panel.dispose();
 }
});
test('a failed restore job never uploads the package a second time',async()=>{
 for(const statusCode of [409,503]){
  let raw=0;
  const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}
   :route==='/api/work-data/jobs'?(()=>{throw Object.assign(Error('job refused'),{status:statusCode,code:'work_data_setup.authority_changed'});})():restoreStatus(),
   ()=>{raw+=1;return json({ok:true,uploadId:ticket},201);});
  await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);
  f.click('workDataSubmit');await f.flush();
  assert.equal(f.rawCalls.length,1,`${statusCode}: the package is uploaded once`);
  assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,1,`${statusCode}: the job is submitted once`);
  assert.equal(f.find('workDataPassword').disabled,statusCode>=500,`${statusCode}: only a 4xx refusal reopens the form`);
  await f.poll();
  assert.equal(f.rawCalls.length,1,`${statusCode}: a failed job does not re-upload`);
  assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,1,`${statusCode}: and does not resubmit`);
  f.panel.dispose();
 }
});
test('a disconnected write is never retried; read-only polling reconnects to the actual job',async()=>{
 let posted=false;const f=fixture(route=>{if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};if(route==='/api/work-data/jobs'){posted=true;throw new TypeError('Failed to fetch');}if(route.includes('/jobs/'))return{ok:true,job:job({state:'uncertain',cancellable:false,takeover:true})};return status({job:posted?job({state:'uncertain',cancellable:false,takeover:true}):null});});await f.panel.refresh();await populate(f);f.click('workDataSubmit');f.click('workDataConfirmGo');await f.flush();assert.match(f.find('workDataNotice').textContent,/interrupted/);assert.equal(f.find('workDataSubmit').disabled,true);assert.equal(f.find('workDataPassword').disabled,true);await f.poll();await f.poll();assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs'&&x.method==='POST').length,1);assert.equal(f.find('workDataCancel').disabled,true);assert.match(f.find('workDataProgress').textContent,/not yet confirmed/);assert.equal(f.find('workDataSummary').dataset.mode,'plain');f.panel.dispose();
});
test('failed status reads label cached mode as last confirmed and prohibit stale-authority writes',async()=>{
 let fail=false;const f=fixture(route=>{if(fail&&route==='/api/work-data/status')throw new TypeError('Failed to fetch');return respond(route);});await f.panel.refresh();await populate(f);fail=true;await f.panel.refresh();assert.match(f.find('workDataSummary').textContent,/Last confirmed/);assert.equal(f.find('workDataSubmit').disabled,true);f.click('workDataSubmit');assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0);f.panel.dispose();
});
test('cancel uses backend eligibility and a lost cancel receipt cannot cause a repeated cancel write',async()=>{
 const f=fixture(route=>{if(route.endsWith('/cancel'))throw new TypeError('Failed to fetch');if(route.includes('/jobs/'))return{ok:true,job:job()};return status({job:job()});});await f.panel.refresh();assert.equal(f.find('workDataCancel').disabled,false);f.click('workDataCancel');f.click('workDataCancel');await f.flush();assert.equal(f.find('workDataCancel').disabled,true);const cancels=f.calls.filter(x=>x.route.endsWith('/cancel'));assert.equal(cancels.length,1);assert.equal(cancels[0].noTokenReplay,true,'a cancel POST must not be replayed after a 403 token refresh');f.panel.dispose();
});
test('an old maintenance receipt cannot resolve an unknown new submission',async()=>{
 const receipt={id:'d'.repeat(48),phase:'complete'};const f=fixture(route=>{if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};if(route==='/api/work-data/jobs')throw new TypeError('Failed to fetch');return status({lastResult:receipt});});await f.panel.refresh();await populate(f);f.click('workDataSubmit');f.click('workDataConfirmGo');await f.flush();await f.poll();assert.equal(f.find('workDataSubmit').disabled,true);assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,1);assert.match(f.find('workDataNotice').textContent,/interrupted/);f.panel.dispose();
});
test('HTTP 5xx, malformed success and unclassified throws remain uncertain and cannot enable a replacement write',async()=>{
 for(const failure of [Object.assign(Error('server response'),{status:503,code:'work_data_setup.result_unavailable'}),new SyntaxError('truncated success JSON'),Object.assign(Error('unclassified'),{code:'work_data_setup.worker_failed'})]){
  const f=fixture(route=>{if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};if(route==='/api/work-data/jobs')throw failure;return status();});await f.panel.refresh();await populate(f);f.click('workDataSubmit');f.click('workDataConfirmGo');await f.flush();assert.equal(f.find('workDataPassword').disabled,true);await f.poll();assert.equal(f.find('workDataPassword').disabled,true);assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,1);f.panel.dispose();
 }
});
test('an explicit HTTP 4xx refusal allows correction without automatically repeating the request',async()=>{
 const f=fixture(route=>{if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};if(route==='/api/work-data/jobs')throw Object.assign(Error('refused before acceptance'),{status:409,code:'work_data_setup.authority_changed'});return status();});await f.panel.refresh();await populate(f);f.click('workDataSubmit');f.click('workDataConfirmGo');await f.flush();assert.equal(f.find('workDataPassword').disabled,false);assert.equal(f.find('workDataPassword').value,'');assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,1);f.panel.dispose();
});
test('a status response from before cancellation cannot reopen the cancel button or overwrite its receipt',async()=>{
 let delay=false;const held=deferred();const f=fixture(route=>{if(route.endsWith('/cancel'))return{ok:true,job:job({state:'cancel_requested',cancellable:false})};if(route.includes('/jobs/'))return delay?held.promise:{ok:true,job:job()};return status({job:job()});});await f.panel.refresh();delay=true;const read=f.panel.refresh();await f.flush();f.click('workDataCancel');await f.flush();assert.equal(f.find('workDataCancel').disabled,true);held.resolve({ok:true,job:job()});await read;assert.equal(f.find('workDataCancel').disabled,true);assert.match(f.find('workDataProgress').textContent,/cancellation requested/);assert.equal(f.calls.filter(x=>x.route.endsWith('/cancel')).length,1);f.panel.dispose();
});
test('terminal job remains readable by its tracked id after the controller clears active status',async()=>{
 let posted=false;const f=fixture(route=>{if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};if(route==='/api/work-data/jobs'){posted=true;return{ok:true,job:job({state:'queued'})};}if(route.includes('/jobs/'))return{ok:true,job:job({state:'failed',error:'work_data_setup.worker_failed',cancellable:false})};return status({job:null});});await f.panel.refresh();await populate(f);f.click('workDataSubmit');f.click('workDataConfirmGo');await f.flush();assert.equal(posted,true);await f.poll();assert.match(f.find('workDataProgress').textContent,/did not finish/);assert.match(f.find('workDataProgress').textContent,/work_data_setup.worker_failed/);assert.equal(f.find('workDataProgress').hidden,false);f.panel.dispose();
});
test('locale refresh preserves secret draft and all four flat catalogs share the added keys',async()=>{
 const f=fixture(respond);await f.panel.refresh();f.change('workDataPassword','draft only');f.language('zh-CN');assert.equal(f.find('workDataHeading').textContent,'工作数据加密与迁移');assert.equal(f.find('workDataPassword').value,'draft only');f.panel.dispose();assert.equal(f.find('workDataPassword').value,'');const root=path.resolve(__dirname,'../..'),keys=[];for(const family of ['docs/i18n/locales','ruyi-workbench/app/public/locales'])for(const locale of ['zh-CN','en-US']){const catalog=JSON.parse(fs.readFileSync(path.join(root,family,locale+'.json'),'utf8'));keys.push(Object.keys(catalog).filter(k=>k.startsWith('workData.')).sort());}for(const k of keys)assert.deepEqual(k,keys[0]);assert.ok(keys[0].length>35);
});
test('export submits against the chosen backup directory while download stays false',async()=>{
 const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:route==='/api/work-data/jobs'?{ok:true,job:job({operation:'export',state:'queued'})}:status());
 await f.panel.refresh();await populate(f);
 f.change('workDataOperation','export','change');await populate(f);
 assert.equal(f.find('workDataSubmit').disabled,false);
 f.click('workDataSubmit');await f.flush();
 const writes=f.calls.filter(x=>x.route==='/api/work-data/jobs');
 assert.equal(writes.length,1);assert.equal(writes[0].body.operation,'export');
 assert.deepEqual(Object.keys(writes[0].body).sort(),['backupDirectory','expectedAuthority','operation','password']);
 assert.equal(writes[0].body.backupDirectory,'E:\\Synthetic Backup');
 assert.match(writes[0].body.backupDirectory,/^[A-Za-z]:\\/,'the export body must carry a real absolute Windows directory, not a swallowed escape');
 assert.equal(f.calls.filter(x=>/download/.test(x.route)).length,0);
 f.panel.dispose();
});
// ── B4: saving the one current recovery package ──────────────────────────────
const packageId='d'.repeat(48),packageBytes=Buffer.from('synthetic recovery package bytes');
const savedResult=()=>({schema:1,id:packageId,operation:'export',state:'verified',finishedAt:'2026-10-24T00:00:00.000Z',
 sourceAuthority:authority(),authority:authority(),
 backup:{path:'E:\\Synthetic Backup\\ruyi-work-data-'+packageId+'.ruyi-backup',bytes:packageBytes.length,sha256:'e'.repeat(64),identity:{dev:'1',ino:'2'}}});
const packageStatus=extra=>status({lastResult:savedResult(),capabilities:{worker:true,upload:false,download:true},...extra});
const packageResponse=()=>new Response(packageBytes,{status:200,headers:{'content-type':'application/octet-stream','content-length':String(packageBytes.length)}});
test('the package action is offered only for the advertised transfer and saves the current result bytes',async()=>{
 const f=fixture(()=>packageStatus(),(route)=>{assert.equal(route,'/api/work-data/results/'+packageId+'/package');return packageResponse();});
 await f.panel.refresh();
 const button=f.find('workDataDownload');
 assert.equal(button.hidden,false,'a current result offers the save action');
 assert.equal(button.disabled,false);
 assert.equal(button.tagName,'BUTTON');assert.equal(button.type,'button');
 button.click();button.click();await f.flush();
 assert.equal(f.rawCalls.length,1,'one click issues one package request');
 const call=f.rawCalls[0];
 assert.equal(call.method,'GET');assert.equal(call.body,undefined,'a package download sends no request body');
 assert.equal(call.noTokenReplay,false,'a read may refresh an expired token once');
 const anchor=f.created.filter(element=>element.tagName==='A').at(-1);
 assert.ok(anchor,'the bytes are handed to the browser through a download anchor');
 assert.equal(anchor.download,'ruyi-work-data-'+packageId+'.ruyi-backup');
 assert.match(String(anchor.href),/^blob:/);
 assert.equal(anchor.parentNode,null,'the temporary anchor is removed after the click');
 assert.match(f.find('workDataNotice').textContent,/handed to the browser/);
 assert.equal(f.find('workDataPassword').value,'','saving a package never touches the password draft');
 f.panel.dispose();
 // A fresh status without the current result stops offering the action.
 const g=fixture(()=>status({capabilities:{worker:true,upload:false,download:true}}));await g.panel.refresh();
 assert.equal(g.find('workDataDownload').hidden,true,'no result, no package action');
 assert.equal(g.rawCalls.length,0);g.panel.dispose();
});
test('the download labels an older verified package while the tracked export has failed', async () => {
 const pending = job({ operation: 'export', state: 'handoff', cancellable: false, takeover: true });
 const failed = job({ operation: 'export', state: 'failed', cancellable: false, recovered: true,
  operationMayHaveExecuted: false, error: 'work_data_setup.preparation_failed', reason: 'work_data_backup.metadata_changed' });
 const history = { ...savedResult(), backupState: 'present' };
 const sameJob = { ...history, id: pending.id, backup: { ...history.backup, path: history.backup.path.replace(packageId, pending.id) } };
 const normal = { 'en-US': 'Save recovery package', 'zh-CN': '保存恢复包' };
 const previous = { 'en-US': 'Save the previous verified recovery package', 'zh-CN': '保存上一次已验证的恢复包' };
 let phase = 'idle';
 const f = fixture(route => {
  const hasActiveJob = phase === 'handoff' || phase === 'matching-job';
  if (route === '/api/work-data/jobs/' + pending.id) return { ok: true, job: hasActiveJob ? pending : failed };
  return packageStatus({ job: hasActiveJob ? pending : null, lastResult: phase === 'matching-job' || phase === 'matched' ? sameJob : history });
 }, packageResponse);
 try {
  const button = f.find('workDataDownload');
  await f.panel.refresh();
  assert.equal(button.textContent, normal['en-US']);
  phase = 'handoff'; await f.panel.refresh();
  phase = 'failed'; await f.panel.refresh();
  for (const locale of ['en-US', 'zh-CN']) {
   f.language(locale);
   assert.match(f.find('workDataProgress').textContent, /work_data_backup\.metadata_changed/);
   assert.equal(button.textContent, previous[locale]);
   assert.equal(button.disabled, false); assert.equal(button.hidden, false);
   f.click('workDataDownload'); await f.flush();
   assert.equal(f.rawCalls.at(-1).route, '/api/work-data/results/' + packageId + '/package');
  }
  phase = 'matching-job'; await f.panel.refresh();
  assert.equal(button.textContent, normal['zh-CN'], 'a matching job.id and lastResult.id identify the same package');
  phase = 'matched'; await f.panel.refresh();
  for (const locale of ['zh-CN', 'en-US']) {
   f.language(locale);
   assert.equal(button.textContent, normal[locale]);
  }
  f.click('workDataDownload'); await f.flush();
  assert.deepEqual(f.rawCalls.map(call => call.route), [packageId,packageId,pending.id].map(id => '/api/work-data/results/' + id + '/package'));
 } finally { f.panel.dispose(); }
});

test('a typed package refusal is shown and a stale status disables the action without a second request',async()=>{
 const refuse=(code,statusCode)=>new Response(JSON.stringify({ok:false,error:{code}}),{status:statusCode,headers:{'content-type':'application/json'}});
 for(const [code,statusCode] of [['work_data_setup.package_unavailable',503],['work_data_setup.package_not_found',404],['work_data_setup.busy',409]]){
  const f=fixture(()=>packageStatus(),()=>refuse(code,statusCode));await f.panel.refresh();
  f.find('workDataDownload').click();await f.flush();
  assert.match(f.find('workDataNotice').textContent,new RegExp(code.replace(/\./g,'\\.')),code+' must be shown to the user');
  assert.equal(f.created.filter(element=>element.tagName==='A').length,0,'a refusal never creates a download');
  assert.equal(f.rawCalls.length,1,'a refused download is not retried automatically');
  assert.equal(f.find('workDataDownload').disabled,false,'an explicit refusal leaves the action available');
  f.panel.dispose();
 }
 // A status read that fails marks the receipt stale and disables the action.
 let fail=false;const f=fixture(route=>{if(fail&&route==='/api/work-data/status')throw new TypeError('Failed to fetch');return packageStatus();});
 await f.panel.refresh();assert.equal(f.find('workDataDownload').disabled,false);
 fail=true;await f.panel.refresh();
 assert.equal(f.find('workDataDownload').disabled,true,'a stale receipt cannot be saved');
 f.find('workDataDownload').click();await f.flush();assert.equal(f.rawCalls.length,0);
 f.panel.dispose();
});
test('a result whose capability is not advertised keeps the package action disabled',async()=>{
 const f=fixture(()=>status({lastResult:savedResult(),capabilities:{worker:true,upload:false,download:false}}));
 await f.panel.refresh();
 assert.equal(f.find('workDataDownload').hidden,false);
 assert.equal(f.find('workDataDownload').disabled,true,'download=false disables the save action');
 f.find('workDataDownload').click();await f.flush();
 assert.equal(f.rawCalls.length,0,'no request is made without the advertised transfer');
 f.panel.dispose();
});

test('restore file bounds come from the server and target changes require a fresh explicit confirmation',async()=>{
 const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:restoreStatus({uploadMaxBytes:10}));
 await f.panel.refresh();await restoreForm(f);
 f.selectFile('workDataRestoreFile',backupFile('12345678901'));f.change('workDataConfirmRestore',true);
 assert.equal(f.find('workDataSubmit').disabled,true);assert.match(f.find('workDataRestoreFileHelp').textContent,/at most 10 B\. No upload/);
 f.selectFile('workDataRestoreFile',backupFile('1234567890'));
 assert.equal(f.find('workDataSubmit').disabled,true,'a changed package requires confirmation again');
 f.change('workDataConfirmRestore',true);assert.equal(f.find('workDataSubmit').disabled,false,'the exact advertised limit is admitted');
 f.change('workDataRestoreName','SecondTarget');assert.equal(f.find('workDataConfirmRestore').checked,false);
 assert.match(f.find('workDataRestoreTarget').textContent,/SecondTarget/);assert.equal(f.find('workDataSubmit').disabled,true);
 f.change('workDataConfirmRestore',true);f.click('workDataPickParent');await f.flush();assert.equal(f.find('workDataConfirmRestore').checked,false);
 assert.equal(f.rawCalls.length,0);assert.equal(f.calls.filter(row=>row.route==='/api/work-data/jobs').length,0);
 f.panel.dispose();
 for(const maximum of [undefined,null,0,-1,1.5,Number.MAX_SAFE_INTEGER+1]){
  const g=fixture(()=>restoreStatus({uploadMaxBytes:maximum}));await g.panel.refresh();g.change('workDataOperation','restore','change');
  assert.match(g.find('workDataUnavailable').textContent,/restore_unavailable/);g.panel.dispose();
 }
});

test('discard, operation change, cancellation and disposal clear both password fields',async()=>{
 const f=fixture(respond);await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());
 f.change('workDataConfirmRestore',true);f.click('workDataClearDraft');
 assert.equal(f.find('workDataPassword').value,'');assert.equal(f.find('workDataPasswordConfirm').value,'');
 assert.equal(f.find('workDataRestoreFile').files,null);assert.equal(f.find('workDataConfirmRestore').checked,false);
 f.change('workDataPassword','draft secret');f.change('workDataPasswordConfirm','draft secret');f.change('workDataOperation','export','change');
 assert.equal(f.find('workDataPassword').value,'');assert.equal(f.find('workDataPasswordConfirm').value,'');f.panel.dispose();
 const g=fixture(route=>route.endsWith('/cancel')?{ok:true,job:job({state:'cancelled',cancellable:false})}:status({job:job()}));
 await g.panel.refresh();g.find('workDataPassword').value='held stale draft';g.find('workDataPasswordConfirm').value='held stale draft';g.click('workDataCancel');await g.flush();
 assert.equal(g.find('workDataPassword').value,'');assert.equal(g.find('workDataPasswordConfirm').value,'');g.panel.dispose();
});

test('upload progress clears secrets before bytes leave and the accepted queued restore can resolve directly to its exact target',async()=>{
 const held=deferred();let accepted=false,jobReads=0;
 const target='E:\\Synthetic Backup\\Restored';
 const f=fixture(route=>{
  if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};
  if(route==='/api/work-data/jobs'){accepted=true;return{ok:true,job:job({operation:'restore',state:'queued'})};}
  if(route.includes('/jobs/')){jobReads++;throw Object.assign(Error('old job absent on target'),{status:404});}
  return restoreStatus(accepted?{selectedBase:target.toLowerCase().replaceAll('\\','/'),lastResult:savedResult()}:{});
 },()=>held.promise);
 await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);
 f.click('workDataSubmit');await f.flush();assert.match(f.find('workDataNotice').textContent,/Uploading/);
 assert.equal(f.find('workDataPassword').value,'');assert.equal(f.find('workDataPasswordConfirm').value,'');
 held.resolve(json({ok:true,uploadId:ticket},201));await f.flush();await f.poll();
 assert.match(f.find('workDataProgress').textContent,/restored target is now serving/i);
 assert.equal(jobReads,0,'the target is not asked to replay the source job history');
 assert.equal(f.find('workDataCancel').hidden,true);assert.equal(f.calls.filter(row=>row.route==='/api/work-data/jobs').length,1);
 assert.equal(f.find('workDataSummary').dataset.mode,'plain','generation-zero targets resolve by the selected root, not an authority change');
 f.panel.dispose();
});

test('historical results, ambiguous paths and descendants never resolve a pending restore',async()=>{
 const target='E:\\Synthetic Backup\\Restored';
 for(const base of ['E:\\Synthetic Source',target+'\\child',target+'Else',target+'\\..\\Restored',target+'.',target+' ',String.raw`\\server\share\Restored`,undefined]){
  let accepted=false;const f=fixture(route=>{
   if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};
   if(route==='/api/work-data/jobs'){accepted=true;return{ok:true,job:job({operation:'restore',state:'queued'})};}
   if(route.includes('/jobs/'))return{ok:true,job:job({operation:'restore',state:'handoff',takeover:true,cancellable:false})};
   return restoreStatus(accepted?{selectedBase:base,lastResult:savedResult()}:{});
  },()=>json({ok:true,uploadId:ticket},201));
  await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);f.click('workDataSubmit');await f.flush();await f.poll();
  assert.doesNotMatch(f.find('workDataProgress').textContent,/restored target is now serving/i,String(base));
  assert.equal(f.find('workDataPassword').disabled,true,'pending restore stays locked');f.panel.dispose();
 }
});

test('a lost job receipt cannot claim a target just because its selected root matches',async()=>{
 let posted=false;const f=fixture(route=>{
  if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};
  if(route==='/api/work-data/jobs'){posted=true;throw new TypeError('lost receipt');}
  return restoreStatus(posted?{selectedBase:'E:\\Synthetic Backup\\Restored',lastResult:savedResult()}:{});
 },()=>json({ok:true,uploadId:ticket},201));
 await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);f.click('workDataSubmit');await f.flush();await f.poll();
 assert.doesNotMatch(f.find('workDataProgress').textContent,/restored target is now serving/i);assert.equal(f.find('workDataPassword').disabled,true);
 f.panel.dispose();
});

test('cancelled, failed and superseded restore receipts cannot claim a later activation of the same target',async()=>{
 for(const scenario of ['cancel','status-failed','polled-failed','superseded']){
  const target='E:\\Synthetic Backup\\Restored';let accepted=false,targetServing=false,statusJob=null,polledJob=job({operation:'restore',state:'queued'});
  const f=fixture(route=>{
   if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};
   if(route==='/api/work-data/jobs'){accepted=true;return{ok:true,job:job({operation:'restore',state:'queued'})};}
   if(route.endsWith('/cancel'))return{ok:true,job:job({operation:'restore',state:'cancelled',cancellable:false})};
   if(route.includes('/jobs/'))return{ok:true,job:polledJob};
   return restoreStatus({selectedBase:targetServing?target:'E:\\Synthetic Source',job:statusJob});
  },()=>json({ok:true,uploadId:ticket},201));
  await f.panel.refresh();await restoreForm(f);f.selectFile('workDataRestoreFile',backupFile());f.change('workDataConfirmRestore',true);
  f.click('workDataSubmit');await f.flush();assert.equal(accepted,true);
  if(scenario==='cancel'){f.click('workDataCancel');await f.flush();}
  else if(scenario==='polled-failed'){polledJob=job({operation:'restore',state:'failed',cancellable:false});await f.panel.refresh();}
  else if(scenario==='status-failed')statusJob=job({operation:'restore',state:'failed',cancellable:false});
  else statusJob=polledJob=job({id:'d'.repeat(48),operation:'restore',state:'queued'});
  targetServing=true;await f.panel.refresh();
  assert.doesNotMatch(f.find('workDataProgress').textContent,/restored target is now serving/i,scenario);
  assert.equal(f.calls.filter(row=>row.route==='/api/work-data/jobs').length,1,'no restore is replayed');f.panel.dispose();
 }
});
// 151 阶段 1 · W10/U3：失败码显示人话（仍带码）；failed 与 uncertain 分开说；读 processRestartRequired 给出重启指引。
test('cold-service failed and uncertain jobs are explained separately and ask for a restart instead of waiting for a new process',async()=>{
 const scenario=async(state,extra={})=>{const j=job({state,cancellable:false,takeover:true,error:state==='failed'?'work_data_setup.worker_failed_after_handoff':null});const f=fixture(route=>route.includes('/jobs/')?{ok:true,job:j}:status({maintenance:{phase:'retired',accepting:false},capabilities:{worker:false,upload:false,download:false},job:j,...extra}));await f.panel.refresh();const text=f.find('workDataProgress').textContent;f.panel.dispose();return text;};
 const failed=await scenario('failed');
 assert.doesNotMatch(failed,/Wait for the new process state/i,'failed after takeover must not say wait for the new process');
 assert.match(failed,/failed after handoff/i);assert.match(failed,/exited after handoff/i,'the code is explained');assert.match(failed,/work_data_setup\.worker_failed_after_handoff/,'the code stays visible');
 assert.match(failed,/Restart required/);
 const uncertain=await scenario('uncertain');
 assert.match(uncertain,/not confirmed yet/i);assert.doesNotMatch(uncertain,/failed after handoff/i);assert.match(uncertain,/Restart required/);
 const noRestartFlag=await scenario('uncertain',{processRestartRequired:false});assert.doesNotMatch(noRestartFlag,/Restart required/,'the restart line follows processRestartRequired');
 const handoff=await scenario('handoff');assert.doesNotMatch(handoff,/Restart required/,'handoff still waits for the successor');
});
test('refusal codes are shown as plain-language reasons with the code alongside, and the restart notice precedes a submit',async()=>{
 const f=fixture(route=>{if(route==='/api/pick-folder')return{ok:true,path:'E:\\Synthetic Backup'};if(route==='/api/work-data/jobs')throw{code:'work_data_setup.busy',status:409};return status();});
 await f.panel.refresh();assert.equal(f.find('workDataRestartNotice').hidden,false);assert.match(f.find('workDataRestartNotice').textContent,/switches to a new process/);
 await populate(f);f.click('workDataSubmit');f.click('workDataConfirmGo');await f.flush();
 const notice=f.find('workDataNotice').textContent;assert.match(notice,/work data maintenance/i);assert.match(notice,/work_data_setup\.busy/);f.panel.dispose();
 const g=fixture(()=>status({capabilities:{worker:false,upload:true,download:false}}));await g.panel.refresh();
 assert.match(g.find('workDataUnavailable').textContent,/desktop app/);assert.match(g.find('workDataUnavailable').textContent,/work_data_setup\.worker_unavailable/);g.panel.dispose();
});
// 151 阶段 1E(150 号文 W10 子项):preparation_failed 背后的具体原因由冷端带上(job.reason),面板说成人话,空间不足另带需要/可用。
test('a wrapper failure shows the specific cause the cold service reported, in both languages, with the codes alongside',async()=>{
 const scenario=async(extra,lang='en-US')=>{const j=job({state:'failed',cancellable:false,takeover:true,error:'work_data_setup.preparation_failed',...extra});const f=fixture(route=>route.includes('/jobs/')?{ok:true,job:j}:status({maintenance:{phase:'retired',accepting:false},capabilities:{worker:false,upload:false,download:false},job:j}));if(lang!=='en-US')f.language(lang);await f.panel.refresh();const text=f.find('workDataProgress').textContent;f.panel.dispose();return text;};
 const space=await scenario({reason:'work_data_setup.space_insufficient',reasonDetail:{requiredBytes:'5368709120',availableBytes:'1048576'}});
 assert.match(space,/Maintenance preparation did not finish/);assert.match(space,/Underlying cause: There is not enough free space/);
 assert.match(space,/Needs 5\.0 GB; 1\.0 MB available/);assert.match(space,/work_data_setup\.preparation_failed · work_data_setup\.space_insufficient/);
 const zh=await scenario({reason:'work_data_setup.disk_full'},'zh-CN');
 assert.match(zh,/具体原因：磁盘空间已满/);assert.match(zh,/work_data_setup\.preparation_failed · work_data_setup\.disk_full/);
 const unknown=await scenario({reason:'work_data_setup.path_alias'});assert.match(unknown,/Underlying cause: work_data_setup\.path_alias/,'a cause without its own copy is still named by its stable code');
 for(const reason of [undefined,'C:\\private\\x','work_data_setup.preparation_failed',7]){
  const text=await scenario({reason});assert.doesNotMatch(text,/Underlying cause/,String(reason));assert.ok(!text.includes('private'),String(reason));
 }
 const badBytes=await scenario({reason:'work_data_setup.space_insufficient',reasonDetail:{requiredBytes:5,availableBytes:'x'}});assert.doesNotMatch(badBytes,/Needs/);assert.match(badBytes,/Underlying cause/);
});

test('the successor explains the failed metadata check and the verified package outcome in both languages', async () => {
 const error='work_data_setup.preparation_failed', reason='work_data_backup.metadata_changed';
 for (const [locale, explanation, outcome] of [
  ['en-US', /could not verify that file or folder metadata stayed consistent/i, /no verified backup package to download/i],
  ['zh-CN', /无法确认文件或目录的元数据保持一致/, /没有可供下载的已验证备份包/],
 ]) {
  for (const [operation, mayHaveExecuted] of [['export',false],['restore',false],['export',true]]) {
   const pending=job({ operation, state:'handoff', cancellable:false, takeover:true });
   const failed=job({ operation, state:'failed', cancellable:false, recovered:!mayHaveExecuted, operationMayHaveExecuted:mayHaveExecuted, error, reason });
   let successor=false;
   const f=fixture(route => route.includes('/jobs/') ? {ok:true,job:successor?failed:pending} : status({job:successor?null:pending}));
   try {
    f.language(locale); await f.panel.refresh();
    successor=true; await f.panel.refresh();
    const text=f.find('workDataProgress').textContent;
    assert.match(text,explanation);
    assert.equal(outcome.test(text),operation==='export' && !mayHaveExecuted);
    for (const code of [error,reason]) assert.equal(text.split(code).length - 1,1);
   } finally { f.panel.dispose(); }
  }
 }
});

// ── 151 阶段 3B · 150 W14 / W2：启用加密二次确认、draining 阻塞者、备份包不在原处 ──────────────────
test('W14: enable asks for a second confirmation first; Escape and Back send nothing and keep the draft; keyboard focus moves to the choice',async()=>{
 const f=fixture(route=>route==='/api/work-data/jobs'?{ok:true,job:job({state:'queued'})}:respond(route));await f.panel.refresh();await populate(f);
 const focused=[];f.find('workDataConfirmGo').focus=()=>focused.push('go');f.find('workDataSubmit').focus=()=>focused.push('submit');f.find('workDataConfirmBack').focus=()=>focused.push('back');
 assert.equal(f.find('workDataConfirm').hidden,true);assert.equal(f.find('workDataConfirm').getAttribute('role'),'alertdialog');
 f.click('workDataSubmit');
 assert.equal(f.find('workDataConfirm').hidden,false);assert.deepEqual(focused,['back'],'focus lands on Back, so a held or repeated Enter backs out instead of enabling');
 assert.match(f.find('workDataConfirm').textContent,/Turn on work data encryption\?/);assert.match(f.find('workDataConfirm').textContent,/nobody can recover/);
 assert.equal(f.find('workDataSubmit').disabled,true,'the form is frozen while the question is open');assert.equal(f.find('workDataPassword').disabled,true);
 assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0,'opening the confirmation sends nothing');
 const escape={type:'keydown',key:'Escape',defaultPrevented:false,stopped:false,preventDefault(){this.defaultPrevented=true;},stopPropagation(){this.stopped=true;}};f.find('workDataConfirm').dispatchEvent(escape);
 assert.equal(escape.stopped,true,'Escape closes only the confirmation, never the settings dialog around it');
 assert.equal(f.find('workDataConfirm').hidden,true);assert.deepEqual(focused,['back','submit'],'Escape returns focus to the submit button');
 assert.equal(f.find('workDataPassword').value,'a long private password','backing out keeps the draft');assert.equal(f.find('workDataSubmit').disabled,false);
 f.click('workDataSubmit');f.click('workDataConfirmBack');assert.equal(f.find('workDataConfirm').hidden,true);
 assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0,'Back sends nothing either');
 f.click('workDataSubmit');f.click('workDataConfirmGo');f.click('workDataConfirmGo');await f.flush();
 const writes=f.calls.filter(x=>x.route==='/api/work-data/jobs');assert.equal(writes.length,1,'one confirmation, one POST');assert.equal(writes[0].body.operation,'enable');
 assert.equal(f.find('workDataPassword').value,'');assert.equal(f.find('workDataConfirm').hidden,true);
 f.language('zh-CN');f.panel.refresh();await f.flush();
 f.panel.dispose();
});
test('W14: disable and export keep their own confirmation and never open the enable question',async()=>{
 const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:route==='/api/work-data/jobs'?{ok:true,job:job({operation:'export',state:'queued'})}:status());
 await f.panel.refresh();f.change('workDataOperation','export','change');await populate(f);f.click('workDataSubmit');await f.flush();
 assert.equal(f.find('workDataConfirm').hidden,true);assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,1);f.panel.dispose();
 const zh=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../ruyi-workbench/app/public/locales/zh-CN.json'),'utf8'));
 for(const key of ['confirmEnableTitle','confirmEnablePause','confirmEnablePassword','confirmEnableRetained','confirmEnableGo','confirmEnableBack'])assert.ok(zh['workData.'+key]?.length>1,key);
});
test('W14: draining shows who is blocking, how many and for how long; a timeout keeps the snapshot and explains the next step',async()=>{
 const drain={startedAt:'2026-11-19T00:00:00.000Z',waitedMs:12400,limitMs:120000,timedOut:false,blockers:[{kind:'turns',count:2},{kind:'requests',count:1},{kind:'bogus',count:9}]};
 let current=job({state:'draining',drain});
 const f=fixture(route=>route.startsWith('/api/work-data/jobs/')?{ok:true,job:current}:status({job:current}));await f.panel.refresh();
 const text=()=>f.find('workDataProgress').textContent;
 assert.match(text(),/Waited 12 s \(at most 120 s\)/);assert.match(text(),/Conversation turns: 2/);assert.match(text(),/Requests in progress: 1/);assert.doesNotMatch(text(),/bogus|9 /);
 current=job({state:'failed',cancellable:false,error:'work_data_setup.drain_timeout',drain:{...drain,waitedMs:120050,timedOut:true}});await f.poll();
 assert.match(text(),/Still not finished after 120 s \(limit 120 s\)/);assert.match(text(),/Conversation turns: 2/);
 assert.match(text(),/accepting work again/);assert.match(text(),/work_data_setup\.drain_timeout/);
 f.language('zh-CN');assert.match(text(),/2 个对话回合/);assert.match(text(),/等了 120 秒仍未结束/);f.panel.dispose();
});
test('W2: a moved package keeps the panel usable, disables only the save action and says how to recover; an unreadable receipt is explained',async()=>{
 const saved=(extra={})=>({schema:1,id:'d'.repeat(48),operation:'export',state:'verified',backup:{bytes:10},...extra});
 let backupState='missing';const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:status({lastResult:saved({backupState}),capabilities:{worker:true,upload:false,download:true}}));
 await f.panel.refresh();await populate(f);
 assert.equal(f.find('workDataDownload').hidden,false);assert.equal(f.find('workDataDownload').disabled,true,'the save action waits for the package to come back');
 assert.match(f.find('workDataBackupNotice').textContent,/no longer where it was saved/);assert.match(f.find('workDataBackupNotice').textContent,/export a new one/);
 assert.equal(f.find('workDataSubmit').disabled,false,'every other operation stays available');
 backupState='present';await f.panel.refresh();assert.equal(f.find('workDataDownload').disabled,false);assert.equal(f.find('workDataBackupNotice'),undefined);
 backupState='changed';await f.panel.refresh();assert.equal(f.find('workDataDownload').disabled,true);assert.match(f.find('workDataBackupNotice').textContent,/replaced or modified/);
 f.panel.dispose();
 const g=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:status({lastResultError:'work_data_setup.result_unavailable'}));await g.panel.refresh();await populate(g);
 assert.match(g.find('workDataResultNotice').textContent,/cannot be read right now \(work_data_setup\.result_unavailable\)/);assert.equal(g.find('workDataSubmit').disabled,false);g.panel.dispose();
});
test('W2 review: an unconfirmable package still allows a save attempt, and only a plain unreadable receipt claims nothing else is affected',async()=>{
 const saved={schema:1,id:'d'.repeat(48),operation:'export',state:'verified',backup:{bytes:10},backupState:'unavailable'};
 const f=fixture(()=>status({lastResult:saved,capabilities:{worker:true,upload:false,download:true}}));await f.panel.refresh();
 assert.equal(f.find('workDataDownload').disabled,false,'unavailable is not proof of absence: the download route re-verifies');
 assert.match(f.find('workDataBackupNotice').textContent,/checked again when you save it/);f.panel.dispose();
 const g=fixture(()=>status({lastResultError:'work_data_host.source_uncertain',capabilities:{worker:false,upload:true,download:false}}));await g.panel.refresh();
 assert.doesNotMatch(g.find('workDataResultNotice').textContent,/not affected/,'a source-uncertain observation never says the other operations are fine');
 assert.match(g.find('workDataResultNotice').textContent,/work_data_host\.source_uncertain/);g.panel.dispose();
});
test('W14 review: confirming moves focus to the notice line; a background refresh keeps an answered-in-progress question, a reopen puts a stale one away',async()=>{
 const f=fixture(route=>route==='/api/work-data/jobs'?{ok:true,job:job({state:'queued'})}:respond(route));await f.panel.refresh();await populate(f);
 const focused=[];f.find('workDataNotice').focus=()=>focused.push('notice');f.find('workDataSubmit').focus=()=>focused.push('submit');
 f.click('workDataSubmit');assert.equal(f.find('workDataConfirm').hidden,false);
 // A background settings refresh while the user is answering (focus inside the box) leaves the question open.
 f.setActive('workDataConfirmGo');assert.equal(f.mount(),f.panel);await f.flush();assert.equal(f.find('workDataConfirm').hidden,false,'a background refresh never interrupts the open question');
 // Reopened after the dialog was closed elsewhere (focus outside the box): the stale question is put away and focus returns to submit.
 f.setActive(null);assert.equal(f.mount(),f.panel);await f.flush();assert.equal(f.find('workDataConfirm').hidden,true,'a reopened panel starts without the old question');assert.deepEqual(focused,['submit']);focused.length=0;
 assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,0);
 f.click('workDataSubmit');f.click('workDataConfirmGo');await f.flush();assert.deepEqual(focused,['notice'],'focus moves to the notice line that reports the submission');
 assert.equal(f.calls.filter(x=>x.route==='/api/work-data/jobs').length,1);f.panel.dispose();
});
test('3B review: a confirmation closed because the form became busy hands focus to a visible status element',async()=>{
 let busy=false;const f=fixture(route=>route==='/api/pick-folder'?{ok:true,path:'E:\\Synthetic Backup'}:status(busy?{job:job({state:'draining'})}:{}));
 await f.panel.refresh();await populate(f);const focused=[];
 for(const id of ['workDataProgress','workDataNotice'])f.find(id).focus=()=>focused.push(id);
 f.click('workDataSubmit');assert.equal(f.find('workDataConfirm').hidden,false);f.setActive('workDataConfirmGo');
 busy=true;await f.panel.refresh();await f.flush();
 assert.equal(f.find('workDataConfirm').hidden,true,'a job seen by the refresh closes the question');
 assert.deepEqual(focused,['workDataProgress'],'focus moves to the visible progress region, not to body');f.panel.dispose();
});
// 150 W3:普查/打包超工程预算时，面板说清楚多大、主要在哪些区域、怎么办；形状不对就不说。
test('an over-budget census explains the limit, the largest areas and what to do, in both languages, and drops forged detail',async()=>{
 const scenario=async(extra,lang='en-US')=>{const j=job({state:'failed',cancellable:false,takeover:true,error:'work_data_setup.preparation_failed',...extra});const f=fixture(route=>route.includes('/jobs/')?{ok:true,job:j}:status({maintenance:{phase:'retired',accepting:false},capabilities:{worker:false,upload:false,download:false},job:j}));if(lang!=='en-US')f.language(lang);await f.panel.refresh();const text=f.find('workDataProgress').textContent;f.panel.dispose();return text;};
 const limit={kind:'entries',maximum:'200001',areas:[{area:'agent-worktrees',entries:'150000',bytes:'1048576'},{area:'other',entries:'60000',bytes:'2048'}]};
 const en=await scenario({reason:'work_data_tree.preserved_native_engineering_limit',limitDetail:limit});
 assert.match(en,/Underlying cause: The data root is larger than one encryption, export or disable run can handle/);
 assert.match(en,/more files and folders than the limit \(200,001 entries\)/);assert.match(en,/agent-worktrees 150,000 entries, 1\.0 MB; other locations 60,000 entries/);
 assert.match(en,/Files in the original data root were not changed\. Move large or numerous items/);assert.match(en,/about 1\.4x/);assert.match(en,/did not complete/);
 const zh=await scenario({error:'work_data_tree.preserved_native_engineering_limit',limitDetail:{kind:'bytes',maximum:'125829120',areas:[]}},'zh-CN');
 assert.match(zh,/数据根超出了加密、导出或停用一次能处理的规模/);assert.match(zh,/文件内容总量超过了上限（120\.0 MB）/);assert.doesNotMatch(zh,/已统计到的主要区域/);assert.match(zh,/原数据根里的文件没有被改动/);assert.match(zh,/约 1\.4 倍/);assert.doesNotMatch(zh,/之前停下/);
 for(const forged of [{kind:'evil',maximum:'1',areas:[]},{kind:'bytes',maximum:12},{kind:'bytes',maximum:'1',areas:[{area:'C:\\private',entries:'1',bytes:'1'}]}]){
  const text=await scenario({reason:'work_data_tree.preserved_native_engineering_limit',limitDetail:forged});assert.ok(!text.includes('private'),JSON.stringify(forged));
  if(forged.kind==='evil'||typeof forged.maximum!=='string')assert.doesNotMatch(text,/Files in the original data root were not changed/,JSON.stringify(forged));
 }
});
