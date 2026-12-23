#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// Parent-run serial gate. Actual application assets + browser DOM/layout; job
// mutations use an explicit client transport fixture, never the real worker.
// This tests UI receipts, not encryption/migration/DPAPI execution.
const fs=require('node:fs'),path=require('node:path');
const {startBrowserFixture}=require('./lib/browser-fixture');
const {createRunner}=require('./lib/harness');
const runner=createRunner('WORK DATA SETTINGS BROWSER'),{ok}=runner;
(async()=>{let fx;try{
 fx=await startBrowserFixture({ok,prefix:'ruyi-work-data-settings-',width:1440,height:1000,config:{locale:'en-US',stewardEnabledV1:false}});
 // 3.2 shows this panel only for encrypted data (data-backup-settings.js). The states here are made up, so it is shown by hand.
 await fx.evaluate(`(()=>{const p=document.getElementById('workDataSettings');p.removeAttribute('hidden');Object.defineProperty(p,'hidden',{get:()=>false,set(){}});return true;})()`);
 const status=await fx.request('GET','/api/work-data/status');ok(status?.status===200&&status.json?.ok&&['plain','encrypted'].includes(status.json.authority?.mode),'actual setup status supplies authority');
 await fx.evaluate(`document.getElementById('openSettingsBtn').click();document.querySelector('#settingsTabs [data-stab="security"]').click();true`);
 ok(!!await fx.waitForEval(`document.getElementById('workDataOperation')?true:null`),'settings composition mounts the work data panel');
 const sibling=await fx.evaluate(`(()=>{const p=document.getElementById('privacySettings'),w=document.getElementById('workDataSettings');return p.parentElement===w.parentElement&&!p.contains(w);})()`);ok(sibling,'work data controls remain outside privacy render scope');
 // 用户实报(2026-11):「设置 → 安全 → 工作数据」里的启用按钮是灰的,旁边写 work_data_setup.worker_unavailable。
 // 这一格的判据只有一条:面板的开/关必须与【真实 serve 此刻宣告的能力】一致,不许出现「服务已就绪、界面永远灰着」。
 // worker 能力是异步绑定的(listen 之后约 1 s 才由 activateServe 置 true —— 实测 0.0s false / 0.9s true),
 // 所以这里用真 fetch(不桩)反复对表直到两边一致;两边永久不一致就是这条红。
 {
  // 目标态只有一个:服务宣告 worker 就绪(worker===true)且面板把闸放开(hidden===true)。
  // 「两边都 false」是刚 listen 那一瞬的合法态,不算达成 —— 否则循环会在第一次采样就退出,0.9s 的激活窗口根本没被验。
  let target=null,last=null,stuck=false;
  for(let attempt=0;attempt<80&&!target&&!stuck;attempt++){
   const real=await fx.request('GET','/api/work-data/status').catch(()=>null);
   const worker=real?.json?.capabilities?.worker===true;
   const hidden=await fx.evaluate(`(async()=>{const m=await import('/js/work-data-settings.js');await m.mountWorkDataSettings().refresh();return document.getElementById('workDataUnavailable').hidden;})().catch(()=>null)`);
   last={worker,hidden};
   // 读不到面板状态(evaluate 抛了)不算一次采样 —— 别把一次失败的读取当成「闸关着」。
   if(hidden===null||hidden===undefined){await new Promise(resolve=>setTimeout(resolve,100));continue;}
   if(worker&&hidden===true){target=last;break;}
   if(worker&&hidden===false){stuck=true;break;}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  ok(!stuck,'the settings panel never stays shut behind an advertised maintenance worker (last saw '+JSON.stringify(last)+')');
  // 真装配在 Windows(一等目标)上判;其它平台只保留上面那条「服务宣告了就必须开」的不变量。
  if(process.platform==='win32')ok(target!==null,'a plain serve without a desktop host advertises the maintenance worker and the panel opens (last saw '+JSON.stringify(last)+')');
 }
 // 151 阶段 3H（150 §9.2）：工作数据加密是实验性功能。真 serve 的出厂配置下，面板上看不到「启用加密」（选项隐藏、默认操作不是它、
 // 提交按钮不叫它）；在「高级 → 实验性功能」里打开开关（真控件、真 POST /api/config）后，同一个面板按后台读回的状态把它放出来。
 {
  const panelView=`(async()=>{const m=await import('/js/work-data-settings.js');await m.mountWorkDataSettings().refresh();const op=document.getElementById('workDataOperation'),enable=[...op.options].find(o=>o.value==='enable');
   return {value:op.value,hidden:enable.hidden,disabled:enable.disabled,visible:[...op.options].filter(o=>!o.hidden&&!o.disabled).map(o=>o.value),heading:document.getElementById('workDataHeading').textContent,
    experimental:document.getElementById('workDataExperimental').hidden,submit:document.getElementById('workDataSubmit').textContent};})()`;
  const realOff=await fx.request('GET','/api/work-data/status');
  ok(realOff?.status===200&&realOff.json?.experimentalEncryption===false,'3H the actual status reports the experimental switch off by default');
  const off=await fx.evaluate(panelView);
  ok(off.hidden&&off.disabled&&off.value!=='enable'&&!off.visible.includes('enable')&&off.submit!=='Enable encryption'&&off.experimental===true,'3H by default the panel offers no enable entrance (saw '+JSON.stringify(off)+')');
  ok(off.heading==='Work data backup and restore'&&off.visible.join(',')==='export,restore','3H a plain root without the switch reads as backup and restore');
  await fx.evaluate(`document.querySelector('#settingsTabs [data-stab="advanced"]').click();true`);
  ok(!!await fx.waitForEval(`(()=>{const e=document.getElementById('setcat_workDataEncryptionExperimentalV1');return e&&e.getClientRects().length>0&&e.checked===false?true:null;})()`),'3H the experimental switch is shown under Advanced and is off');
  ok(await fx.evaluate(`(()=>{const row=document.querySelector('[data-key="workDataEncryptionExperimentalV1"]');return !!row&&/120 MiB/.test(row.textContent)&&/experimental/i.test(row.textContent);})()`),'3H the switch states its limits next to it');
  await fx.evaluate(`document.getElementById('setcat_workDataEncryptionExperimentalV1').click();true`);
  ok(!!await fx.waitForEval(`window.state?.config?.workDataEncryptionExperimentalV1===true?true:null`),'3H turning the switch on is saved through the ordinary config route');
  const realOn=await fx.request('GET','/api/work-data/status');
  ok(realOn?.status===200&&realOn.json?.experimentalEncryption===true,'3H the actual status reads the switch back as on');
  await fx.evaluate(`document.querySelector('#settingsTabs [data-stab="security"]').click();true`);
  ok(!!await fx.waitForEval(`(()=>{const op=document.getElementById('workDataOperation'),enable=op&&[...op.options].find(o=>o.value==='enable');return enable&&!enable.hidden&&!enable.disabled&&!document.getElementById('workDataExperimental').hidden?true:null;})()`),'3H after the switch is on the panel offers enable and shows the experimental limits');
  const on=await fx.evaluate(panelView);
  ok(on.visible.join(',')==='enable,export,restore'&&on.value==='export','3H enable is offered without replacing the current choice (saw '+JSON.stringify(on)+')');
 }
 const backup=path.join(fx.root,'synthetic-backup');fs.mkdirSync(backup);
 await fx.evaluate(`(()=>{const original=window.fetch;window.__workDataUiFixture={posts:[],job:null,statusReads:0,lastResult:null,packageRequests:0,saved:null};const a={generation:0,id:null,mode:'plain',sha256:null};const pkg=new TextEncoder().encode('SYNTHETIC UI PACKAGE BYTES');window.__workDataUiPackage=pkg;window.fetch=async(input,options={})=>{const url=String(typeof input==='string'?input:input.url),s=window.__workDataUiFixture;let body;const response=value=>new Response(JSON.stringify(value),{status:200,headers:{'content-type':'application/json'}});if(url==='/api/work-data/status'){s.statusReads++;return response({ok:true,authority:a,experimentalEncryption:true,job:s.job,lastResult:s.lastResult,capabilities:{worker:true,upload:false,download:!!s.lastResult}});}if(url.indexOf('/api/work-data/results/')===0){s.packageRequests++;return new Response(pkg,{status:200,headers:{'content-type':'application/octet-stream','content-length':String(pkg.length),'content-disposition':'attachment; filename="ruyi-work-data-'+url.split('/')[4]+'.ruyi-backup"'}});}if(url==='/api/pick-folder')return response({ok:true,path:${JSON.stringify(backup)}});if(url==='/api/work-data/jobs'&&options.method==='POST'){body=JSON.parse(options.body);s.posts.push({operation:body.operation,authority:body.expectedAuthority,keys:Object.keys(body),passwordCorrect:body.password==='SYNTH_UI_SECRET_ONLY_123'});s.job={id:'a'.repeat(48),operation:body.operation,state:'handoff',cancellable:false,takeover:true,retry:false,error:null};return response({ok:true,job:s.job});}if(url==='/api/work-data/jobs/'+'a'.repeat(48))return response({ok:true,job:s.job});return original(input,options);};const proto=HTMLAnchorElement.prototype,native=proto.click;proto.click=function(){const s=window.__workDataUiFixture;if(this.download&&String(this.href).indexOf('blob:')===0){s.saved={download:this.download,href:this.href};}else if(native)native.call(this);};const nativeCreate=URL.createObjectURL;URL.createObjectURL=function(blob){window.__workDataUiFixture.lastBlob=blob;return nativeCreate.call(URL,blob);};return true;})()`);
 // Two races live here. refresh() reuses the panel's in-flight read, so a real status read
 // started by the composition mount can satisfy the awaited call without the mock being
 // consulted; and the real service advertises worker=true or false depending on whether its
 // runtime host has bound yet, so a cleared unavailable banner is not by itself proof that a
 // mocked read ran. Require one status read the mock actually served, and require the panel to
 // be idle: render() disables every control while a read is in flight, and a click on a
 // disabled button never reaches the handler.
 ok(await fx.evaluate(`(async()=>{const m=await import('/js/work-data-settings.js'),panel=m.mountWorkDataSettings(),pick=()=>document.getElementById('workDataPickBackup'),refresh=()=>document.getElementById('workDataRefresh');const ready=()=>window.__workDataUiFixture.statusReads>0&&document.getElementById('workDataUnavailable').hidden===true&&!refresh().disabled&&!pick().disabled;for(let attempt=0;attempt<4&&!ready();attempt++){await panel.refresh();if(!ready())await new Promise(r=>setTimeout(r,25));}if(!ready())return false;pick().click();return true;})()`),'mocked worker capability is applied by an actual refresh');
 ok(!!await fx.waitForEval(`document.getElementById('workDataBackupDirectory').value?true:null`),'actual directory picker receipt fills the controlled field');
 // 3H：开关是后来才打开的，面板不会替用户把操作换成启用；这里像用户一样亲手选「启用加密」。
 ok(await fx.evaluate(`(()=>{const op=document.getElementById('workDataOperation');op.value='enable';op.dispatchEvent(new Event('change',{bubbles:true}));return op.value==='enable';})()`),'3H the user selects enable once it is offered');
 await fx.evaluate(`(()=>{for(const id of ['workDataPassword','workDataPasswordConfirm']){const e=document.getElementById(id);e.value='SYNTH_UI_SECRET_ONLY_123';e.dispatchEvent(new Event('input',{bubbles:true}));}return true;})()`);
 ok(await fx.evaluate(`document.getElementById('workDataSubmit').disabled===false`),'validated password pair and chosen folder enable one submit');
 // 151 阶段 3B · 150 W14：启用加密先出二次确认（焦点落在「确认启用」、Esc 返回且不发请求），确认这一下才提交。
 await fx.evaluate(`document.getElementById('workDataSubmit').click();document.getElementById('workDataSubmit').click();true`);
 ok(await fx.evaluate(`(()=>{const box=document.getElementById('workDataConfirm');return !box.hidden&&getComputedStyle(box).display!=='none'&&document.activeElement===document.getElementById('workDataConfirmBack')&&window.__workDataUiFixture.posts.length===0;})()`),'enable opens a visible confirmation with keyboard focus on Back (a held Enter cannot enable) and no request');
 await fx.evaluate(`document.getElementById('workDataConfirm').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
 ok(await fx.evaluate(`document.getElementById('workDataConfirm').hidden&&document.activeElement===document.getElementById('workDataSubmit')&&window.__workDataUiFixture.posts.length===0&&document.getElementById('workDataPassword').value==='SYNTH_UI_SECRET_ONLY_123'`),'Escape closes the confirmation, returns focus to submit and keeps the draft without a request');
 await fx.evaluate(`document.getElementById('workDataSubmit').click();document.getElementById('workDataConfirmGo').click();document.getElementById('workDataConfirmGo').click();true`);ok(!!await fx.waitForEval(`window.__workDataUiFixture.posts.length===1?true:null`),'double click causes one mutation request');
 const receipt=await fx.evaluate(`(()=>{const s=window.__workDataUiFixture,p=document.getElementById('workDataPassword'),q=document.getElementById('workDataPasswordConfirm');return {post:s.posts[0],empty:!p.value&&!q.value,cancelDisabled:document.getElementById('workDataCancel').disabled,mode:document.getElementById('workDataSummary').dataset.mode,storage:[...Object.values(localStorage),...Object.values(sessionStorage)].some(v=>String(v).includes('SYNTH_UI_SECRET_ONLY_123'))};})()`);
 ok(receipt.empty&&!receipt.storage,'both secrets clear after POST and neither storage area contains the password');ok(receipt.post.passwordCorrect&&receipt.post.authority.mode==='plain'&&receipt.post.authority.generation===0&&receipt.post.keys.includes('expectedAuthority'),'POST uses the actual authority and one-time password');ok(receipt.cancelDisabled&&receipt.mode==='plain','handoff does not offer cancellation or declare an encrypted root');
 // ── B4: one current result, saved by the browser as its original bytes ──────
 const expected=await fx.evaluate(`(()=>{const bytes=window.__workDataUiPackage;const id='a'.repeat(48),s=window.__workDataUiFixture;s.job=null;s.lastResult={schema:1,id,operation:'export',state:'verified',finishedAt:'2026-10-24T00:00:00.000Z',sourceAuthority:{generation:0,id:null,mode:'plain',sha256:null},authority:{generation:0,id:null,mode:'plain',sha256:null},backup:{path:'E:\\\\Synthetic Backup\\\\ruyi-work-data-'+id+'.ruyi-backup',bytes:bytes.length,sha256:'e'.repeat(64),identity:{dev:'1',ino:'2'}}};return {id,bytes:[...bytes],download:'ruyi-work-data-'+id+'.ruyi-backup'};})()`);
 ok(await fx.evaluate(`(async()=>{const panel=(await import('/js/work-data-settings.js')).mountWorkDataSettings();const button=document.getElementById('workDataDownload');const s=window.__workDataUiFixture;for(let attempt=0;attempt<4&&(button.hidden||button.disabled);attempt++){await panel.refresh();if(button.hidden||button.disabled)await new Promise(r=>setTimeout(r,25));}return !button.hidden&&!button.disabled;})()`),'a current result with the advertised transfer offers the save action');
 await fx.evaluate(`document.getElementById('workDataDownload').click();true`);
 ok(!!await fx.waitForEval(`window.__workDataUiFixture.saved?true:null`),'the save action hands a blob to a download anchor');
 const saved=await fx.evaluate(`(async()=>{const s=window.__workDataUiFixture,bytes=[...new Uint8Array(await s.lastBlob.arrayBuffer())],digest=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));return {download:s.saved.download,href:s.saved.href,size:bytes.length,hex:bytes,sha256:[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join(''),requests:s.packageRequests,notice:document.getElementById('workDataNotice').textContent,password:document.getElementById('workDataPassword').value};})()`);
 ok(saved.download===expected.download,'the saved file carries the record id and the backup name');
 ok(/^blob:/.test(saved.href),'the browser received a blob URL, never a server path');
 ok(saved.size===expected.bytes.length&&saved.hex.join(',')===expected.bytes.join(','),'the browser receives exactly the package bytes');
 ok(saved.requests===1,'one click issues one package request');
 ok(saved.notice.length>0&&saved.password==='','the save leaves a receipt and never touches the password field');
 ok(await fx.evaluate(`(async()=>{window.__workDataUiFixture.lastResult=null;const panel=(await import('/js/work-data-settings.js')).mountWorkDataSettings();await panel.refresh();const button=document.getElementById('workDataDownload');return button.hidden;})()`),'a status without a current result hides the action again');
 // Restore UI transport fixture only. Real worker/DPAPI/activation acceptance is
 // a separate production journey; these assertions exercise real DOM handlers.
 const restoreParent=path.join(fx.root,'new-target-parent'),restoreTarget=path.join(restoreParent,'Restored');
 await fx.evaluate(`(()=>{const old=window.fetch,s=window.__workDataUiFixture;s.restore={uploads:[],jobs:[],maximum:10,base:${JSON.stringify(fx.home)},target:${JSON.stringify(restoreTarget)},refuse:true,release:null};const r=s.restore,a={generation:0,id:null,mode:'plain',sha256:null};const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});window.fetch=async(input,options={})=>{const url=String(typeof input==='string'?input:input.url);if(url==='/api/work-data/status')return response({ok:true,authority:a,selectedBase:r.base,uploadMaxBytes:r.maximum,job:null,lastResult:s.lastResult,capabilities:{worker:true,upload:true,download:false}});if(url==='/api/pick-folder')return response({ok:true,path:${JSON.stringify(restoreParent)}});if(url==='/api/work-data/uploads'){r.uploads.push({method:options.method,contentType:options.headers['content-type'],bytes:[...new Uint8Array(await options.body.arrayBuffer())]});if(r.refuse)return response({ok:false,error:{code:'work_data_setup.body_too_large'}},413);await new Promise(resolve=>{r.release=resolve;});return response({ok:true,uploadId:'e'.repeat(48)},201);}if(url==='/api/work-data/jobs'&&options.method==='POST'){const body=JSON.parse(options.body);r.jobs.push({operation:body.operation,target:body.targetDirectory,uploadId:body.uploadId,passwordCorrect:body.password==='SYNTH_UI_SECRET_ONLY_123'});return response({ok:true,job:{id:'f'.repeat(48),operation:'restore',state:'queued',cancellable:true,takeover:false,retry:false}});}if(url==='/api/work-data/jobs/'+'f'.repeat(48))return response({ok:true,job:{id:'f'.repeat(48),operation:'restore',state:'handoff',cancellable:false,takeover:true,retry:false}});return old(input,options);};return true;})()`);
 await fx.evaluate(`(async()=>{await (await import('/js/work-data-settings.js')).mountWorkDataSettings().refresh();const op=document.getElementById('workDataOperation');op.value='restore';op.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('workDataPickParent').click();return true;})()`);
 ok(!!await fx.waitForEval(`document.getElementById('workDataRestoreParent').value?true:null`),'restore offers a parent folder through the existing picker');
 await fx.evaluate(`(()=>{const change=(id,value)=>{const e=document.getElementById(id);e.value=value;e.dispatchEvent(new Event('input',{bubbles:true}));};change('workDataRestoreName','Restored');for(const id of ['workDataPassword','workDataPasswordConfirm'])change(id,'SYNTH_UI_SECRET_ONLY_123');const dt=new DataTransfer();dt.items.add(new File(['12345678901'],'restore.ruyi-backup'));const input=document.getElementById('workDataRestoreFile');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('workDataConfirmRestore').click();return true;})()`);
 ok(await fx.evaluate(`document.getElementById('workDataSubmit').disabled&&document.getElementById('workDataRestoreFileHelp').textContent.includes('at most 10 B.')&&window.__workDataUiFixture.restore.uploads.length===0`),'a package above the advertised limit is refused before upload');
 await fx.evaluate(`(async()=>{window.__workDataUiFixture.restore.maximum=100;await (await import('/js/work-data-settings.js')).mountWorkDataSettings().refresh();const dt=new DataTransfer();dt.items.add(new File(['SYN_UI_RESTORE_PACKAGE'],'restore.ruyi-backup'));const input=document.getElementById('workDataRestoreFile');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
 ok(await fx.evaluate(`!document.getElementById('workDataConfirmRestore').checked&&document.getElementById('workDataSubmit').disabled&&document.getElementById('workDataRestoreTarget').textContent.includes('Restored')`),'the full target is visible and changing the package requires target confirmation again');
 await fx.evaluate(`document.getElementById('workDataConfirmRestore').click();document.getElementById('workDataSubmit').click();true`);
 ok(!!await fx.waitForEval(`window.__workDataUiFixture.restore.uploads.length===1&&!document.getElementById('workDataPassword').disabled?true:null`),'a typed upload refusal permits explicit correction');
 ok(await fx.evaluate(`!document.getElementById('workDataPassword').value&&!document.getElementById('workDataPasswordConfirm').value&&window.__workDataUiFixture.restore.jobs.length===0&&document.getElementById('workDataNotice').textContent.includes('body_too_large')`),'refusal clears both passwords and creates no restore job');
 await fx.evaluate(`(()=>{window.__workDataUiFixture.restore.refuse=false;for(const id of ['workDataPassword','workDataPasswordConfirm']){const e=document.getElementById(id);e.value='SYNTH_UI_SECRET_ONLY_123';e.dispatchEvent(new Event('input',{bubbles:true}));}document.getElementById('workDataConfirmRestore').click();document.getElementById('workDataSubmit').click();document.getElementById('workDataSubmit').click();return true;})()`);
 ok(!!await fx.waitForEval(`window.__workDataUiFixture.restore.release?true:null`),'the explicit new restore action starts one bounded upload');
 ok(await fx.evaluate(`(()=>{const r=window.__workDataUiFixture.restore;return r.uploads.length===2&&r.jobs.length===0&&!document.getElementById('workDataPassword').value&&!document.getElementById('workDataPasswordConfirm').value&&document.getElementById('workDataNotice').textContent.includes('Uploading');})()`),'upload progress appears while secrets are already cleared and no job has been posted');
 await fx.evaluate(`window.__workDataUiFixture.restore.release();true`);
 ok(!!await fx.waitForEval(`window.__workDataUiFixture.restore.jobs.length===1?true:null`),'one accepted upload creates exactly one restore job');
 const restore=await fx.evaluate(`(()=>{const r=window.__workDataUiFixture.restore;return {job:r.jobs[0],upload:r.uploads[1],posts:r.jobs.length};})()`);
 ok(restore.job.operation==='restore'&&restore.job.target===restoreTarget&&restore.job.uploadId==='e'.repeat(48)&&restore.job.passwordCorrect,'restore sends the accepted ticket, exact target and package password');
 ok(Buffer.from(restore.upload.bytes).equals(Buffer.from('SYN_UI_RESTORE_PACKAGE'))&&restore.upload.contentType==='application/octet-stream','restore uploads the selected File as its exact binary bytes');
 await fx.evaluate(`(async()=>{const r=window.__workDataUiFixture.restore;r.base=r.target;window.__workDataUiFixture.lastResult={id:'a'.repeat(48),operation:'export',state:'verified'};await (await import('/js/work-data-settings.js')).mountWorkDataSettings().refresh();return true;})()`);
 ok(!!await fx.waitForEval(`document.getElementById('workDataProgress').textContent.includes('restored target is now serving')?true:null`),'the accepted restore resolves directly to its exact selected root without using historical results');
 ok(await fx.evaluate(`window.__workDataUiFixture.restore.jobs.length===1&&document.getElementById('workDataCancel').hidden&&!document.getElementById('workDataPassword').value&&![...Object.values(localStorage),...Object.values(sessionStorage)].some(value=>String(value).includes('SYNTH_UI_SECRET_ONLY_123'))`),'target activation causes no replacement job or password storage');
 await fx.evaluate(`(()=>{for(const id of ['workDataPassword','workDataPasswordConfirm']){const e=document.getElementById(id);e.value='discard this private draft';e.dispatchEvent(new Event('input',{bubbles:true}));}document.getElementById('workDataClearDraft').click();return true;})()`);
 ok(await fx.evaluate(`!document.getElementById('workDataPassword').value&&!document.getElementById('workDataPasswordConfirm').value&&document.getElementById('workDataRestoreFile').files.length===0&&!document.getElementById('workDataConfirmRestore').checked`),'discard clears both passwords, the chosen package and target confirmation');
 for(const width of [1440,768,390]){await fx.resize(width,1000);const fit=await fx.evaluate(`(()=>{const w=document.getElementById('workDataSettings'),r=w.getBoundingClientRect();return r.width>0&&w.scrollWidth<=w.clientWidth+2;})()`);ok(fit,'work data panel fits '+width+'px layout');}
 ok(fx.exceptions.length===0,'no uncaught browser errors');
 }catch(error){runner.fail('fatal: '+(error?.stack||error));}finally{if(fx)await fx.close({keepRoot:runner.failures>0});}runner.done({exit:true});})();
