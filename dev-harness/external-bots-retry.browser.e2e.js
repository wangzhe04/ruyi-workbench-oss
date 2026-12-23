#!/usr/bin/env node
'use strict';
// Independent real retry journeys. external-bots.browser.e2e.js is pinned below, not imported.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const PINS=Object.freeze({
 'dev-harness/external-bots.browser.e2e.js':'b0b129a8abab899461e2d85bf382d4fbdb9371f9bfadf85fb05822fc992a0a72',
 'ruyi-workbench/app/src/13w-external-bots.js':'39efa03789859b0846102c129ea21ecf473b844bb9d4898add605d430e59bf57',
 'ruyi-workbench/app/src/13x-external-channel-delivery.js':'fc8be61895159daa8b5ec219078b1c944f11fe3f3593c44a51473737348606d3',
 'ruyi-workbench/app/public/js/external-bots.js':'ae6ed77e9027153ba1f90975681d42ca8c29f50d829e356b621d2905cb384095',
 'ruyi-workbench/app/public/js/external-bot-retry-state.js':'5d265f023ceafe4fc12e769d782cd06d255995562e32cbe685d537706ad4e56a',
 "dev-harness/lib/browser-fixture.js":"bfd70280a012602b6ace0cb6bc68024564eababf487f76cc4fb711eb2ce19fc9",
 "dev-harness/lib/external-channel-delivery-preload.js":"983925b6c43a47be1ac831147fa37c39746c222657a824750f925669c456b63f",
 "dev-harness/lib/external-bot-fixtures.js":"52df68555db7f9c89dcf3140e9a0b8856995ed62a6418928e71befecdcf07e02"
});
// The route table and the page belong to the whole app. Only the lines about bots count here, as with the words below.
const SHARED_PINS=Object.freeze({
 'ruyi-workbench/app/src/01b-route-auth.js':'f1ee5d8f7ba180af7d107ea9077885f78940b1872e5d24dcf5a039afcc0837d0',
 'ruyi-workbench/app/public/index.html':'68f3ececf040509b55cdc162c39cf18730e877cd96c38c8aa6e6e4e007a1f7ec'
});
const sharedHash=bytes=>hash(bytes.toString('utf8').split(/\r?\n/).map(line=>line.trim()).filter(line=>/external-?bots?|bot-?setup/i.test(line)).join('\n'));
// The two locale files hold the words of the whole app. This journey answers for its own words only, so a new
// string somewhere else does not make its evidence stale.
const LOCALE_PREFIXES=Object.freeze(['externalBots.','botSetup.']);
const LOCALE_PINS=Object.freeze({
 'ruyi-workbench/app/public/locales/en-US.json':'58b741109e3a348576d5fbd2f3a1dccd8a375c28be33d74c0fd7116c06220ccd',
 'ruyi-workbench/app/public/locales/zh-CN.json':'7368183501ffd046de769bfbd14db679a39fe4cc0153a6b8e189c66c8c2a71a1'
});
function localeHash(bytes){
 const all=JSON.parse(bytes.toString('utf8'));
 return hash(JSON.stringify(Object.keys(all).filter(key=>LOCALE_PREFIXES.some(prefix=>key.startsWith(prefix))).sort().map(key=>[key,all[key]])));
}
// How long a step may take to settle: 1125 ticks of 40 ms, 45 seconds. It only ends a wait that will never be
// met; 7 seconds were too short for a busy machine.
const SETTLE_TICKS=1125;
function verifyPrerequisites(repo){for(const [file,pin]of Object.entries(SHARED_PINS))assert.equal(sharedHash(fs.readFileSync(path.join(repo,file))),pin,file);for(const [file,pin]of Object.entries(LOCALE_PINS))assert.equal(localeHash(fs.readFileSync(path.join(repo,file))),pin,file);for(const [file,pin]of Object.entries(PINS))assert.equal(hash(fs.readFileSync(path.join(repo,file))),pin,file);const generated=fs.readFileSync(path.join(repo,'ruyi-workbench/app/server.js'),'utf8');for(const file of ['13w-external-bots.js','01b-route-auth.js'])assert.ok(generated.includes(fs.readFileSync(path.join(repo,'ruyi-workbench/app/src',file),'utf8')),'generated runtime contains exact '+file);}
// Only a matching real pending successor may lose its already-completed rename result.
function installRetryWriteFault(flags){
 const fs=require('node:fs'),path=require('node:path'),io=fs.promises,rename=io.rename;
 const stateFile=path.resolve(process.env.RUYI_HOME,'external-bots','state-v1.json');
 io.rename=async function(from,to){
  if(path.resolve(String(to))!==stateFile||!fs.existsSync(flags.arm))return rename.call(this,from,to);
  const arm=JSON.parse(fs.readFileSync(flags.arm,'utf8')),state=JSON.parse(fs.readFileSync(from,'utf8'));
  const item=state.items.find(row=>row.messageId===arm.messageId&&row.delivery?.status==='pending'
   &&row.replyHistory?.at(-1)?.attempt?.attemptId===arm.previousAttemptId&&row.replyHistory.at(-1).nextAttemptId===row.delivery.attemptId);
  if(!item)return rename.call(this,from,to);
  const result=await rename.call(this,from,to); // Actual persistence, never a fabricated ACK.
  fs.unlinkSync(flags.arm);fs.writeFileSync(flags.committed,JSON.stringify({messageId:item.messageId,previousAttemptId:arm.previousAttemptId,attemptId:item.delivery.attemptId,retryRequestId:item.replyHistory.at(-1).retryRequestId}),{flag:'wx'});
  throw Object.assign(Error('synthetic retry result lost after actual rename'),{code:'EIO'});
 };
}
// Native fetch always forwards actual traffic. Faults alter only delivery of a real Response.
function installBrowserTransport(){
 if(window.__retryUi)return false;
 const real=window.fetch.bind(window),state=window.__retryUi={calls:[],responses:[],loseNextAck:false,holdNextAck:false,holdNextConnection:false};
 window.fetch=async(input,init)=>{
  const url=typeof input==='string'?input:String(input.url||input),method=String(init?.method||'GET').toUpperCase(),body=init?.body||'';
  state.calls.push({url,method,body});
  if(method==='POST'&&url.includes('/api/external-bots/connections')&&state.holdNextConnection){
   state.holdNextConnection=false;await new Promise(resolve=>{state.releaseConnection=()=>{delete state.releaseConnection;state.connectionReleased=true;resolve();};});
  }
  const response=await real(input,init);
  if(method==='POST'&&url.includes('/api/external-bots/deliveries/retry')){
   state.responses.push({status:response.status,body:await response.clone().json()});
   if(state.loseNextAck){state.loseNextAck=false;throw Error('synthetic retry ACK lost after actual response');}
   if(state.holdNextAck){state.holdNextAck=false;await new Promise(resolve=>{state.releaseRetry=()=>{delete state.releaseRetry;state.retryReleased=true;resolve();};});}
  }
  return response;
 };return true;
}
async function main(){
 require('./lib/self-isolate-home.js');
 const {createRunner}=require('./lib/harness'),{startBrowserFixture,sleep}=require('./lib/browser-fixture'),{FAKE_BOT_ENV,feishuConnection,feishuEvent,feishuWire}=require('./lib/external-bot-fixtures');
 const runner=createRunner('EXTERNAL BOTS RETRY BROWSER'),{ok}=runner,repo=path.resolve(__dirname,'..');
 const own=fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-retry-browser-evidence-')),shots=path.join(own,'shots');fs.mkdirSync(shots);
 const arm=path.join(own,'armed-commit-loss.json'),committed=path.join(own,'committed-retry.json'),faults=path.join(own,'retry-write-fault.cjs');
 fs.writeFileSync(faults,'('+installRetryWriteFault.toString()+')('+JSON.stringify({arm,committed})+');\n',{flag:'wx'});
 let fx,official,heldToken=null,tokenMode='ok',messageMode='ok';const officialCalls=[],providerCounts=new Map(),toolCounts=new Map(),cases=[];
 const check=(value,label)=>{ok(Boolean(value),label);assert.ok(value,label);return value;};
 const save=(name,value)=>fs.writeFileSync(path.join(own,name+'.json'),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
 try{
  verifyPrerequisites(repo);
  official=http.createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw||'{}');
   if(req.url.includes('tenant_access_token')){
    if(tokenMode==='hold'){assert.equal(heldToken,null);heldToken=res;return;}
    if(tokenMode==='unavailable'){res.writeHead(503,{'content-type':'application/json'});res.end('{"code":1}');return;}
    res.writeHead(200,{'content-type':'application/json'});res.end('{"code":0,"tenant_access_token":"owned-retry-token","expire":7200}');return;
   }
   officialCalls.push({url:req.url,body});
   if(messageMode==='drop'){res.destroy();return;}
   if(messageMode==='429'){res.writeHead(429,{'content-type':'application/json'});res.end('{"code":999}');return;}
   res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({code:0,data:{message_id:'retry_fixture_'+officialCalls.length}}));
  });await new Promise(resolve=>official.listen(0,'127.0.0.1',resolve));
  const preload=path.resolve(__dirname,'lib/external-channel-delivery-preload.js');
  fx=await startBrowserFixture({ok,prefix:'ruyi-external-bots-retry-browser-',width:1440,height:1000,
   serverEnv:{...FAKE_BOT_ENV,RUYI_BOT_TEST_F_SECRET:'owned-retry-synthetic-secret',RUYI_FAKE_EXTERNAL_API_PORT:String(official.address().port),NODE_OPTIONS:[process.env.NODE_OPTIONS||'','--require='+JSON.stringify(preload),'--require='+JSON.stringify(faults)].join(' ')},
   provider:ctx=>{
    const at=ctx.messages.findLastIndex(row=>row.role==='user'&&/RUI_[A-Z0-9_]+/.test(String(row.content))),marker=at<0?null:String(ctx.messages[at].content).match(/RUI_[A-Z0-9_]+/)[0];
    if(!marker){ctx.text(JSON.stringify({say:'owned retry fixture idle',why:'',acts:[],actions:[]}));ctx.stop();return;}
    providerCounts.set(marker,(providerCounts.get(marker)||0)+1);
    if(!ctx.messages.slice(at+1).some(row=>row.role==='tool')){ctx.toolCall('steward_self_status',{},'retry_status_'+marker);return;}
    toolCounts.set(marker,(toolCounts.get(marker)||0)+1);
    ctx.text(JSON.stringify({say:'ORIGINAL_REPLY_'+marker+' <img src=x onerror="window.__retryXss=1">',why:'actual status receipt observed',acts:[],actions:[]}));ctx.stop();
   },prepare:async f=>{fx=f;const r=await f.request('POST','/api/external-bots/connections',{op:'upsert',connection:{...feishuConnection('retry_browser_bot'),mode:'control',ownerSenderId:'ou_person',ownerConversationId:'oc_room',ownerConversationType:'direct',appSecretEnv:'RUYI_BOT_TEST_F_SECRET'},controlConfirmed:true});check(r?.json?.ok===true,'RUI0 exact authenticated control owner configured via production API');}});
  const ev=expr=>fx.evaluate(expr),wait=async(expr,label)=>check(await fx.waitForEval(expr,SETTLE_TICKS),label),click=async selector=>check(await ev(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});if(!n)return false;n.click();return true;})()`),'RUI click '+selector);
  const until=async(fn,label)=>{for(const end=Date.now()+SETTLE_TICKS*40;Date.now()<end;){const value=await fn();if(value)return value;await sleep(40);}throw Error('predicate did not settle: '+label);};
  const install=async()=>{await ev('('+installBrowserTransport.toString()+')()');};
  await install();await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+installBrowserTransport.toString()+')();'});
  const rowSelector=id=>'#cfgStewardBotDeliveries [data-delivery-id="'+id+'"]',actionSelector=(id,action)=>rowSelector(id)+' [data-bot-action="'+action+'"]';
  const requestItem=async messageId=>{const r=await fx.request('GET','/api/external-bots/inbox?limit=50');return{item:r?.json?.items?.find(row=>row.messageId===messageId),worker:r?.json?.worker};};
  const actual=async(messageId,status)=>until(async()=>{const r=await requestItem(messageId);return r.item?.delivery?.status===status&&r.worker?.running===false&&r.item;},messageId+' '+status+' and actual worker idle');
  const posts=()=>ev(`window.__retryUi.calls.filter(row=>row.method==='POST'&&row.url.includes('/api/external-bots/deliveries/retry')).map(row=>JSON.parse(row.body))`);
  const responses=()=>ev('window.__retryUi.responses');
  const messageCalls=id=>officialCalls.filter(row=>row.url.includes('/'+id+'/reply'));
  const business=marker=>({model:providerCounts.get(marker)||0,tool:toolCounts.get(marker)||0});
  async function open(){await fx.setLens('steward');if(await ev("document.getElementById('settingsModal').classList.contains('hidden')"))await click('#openSettingsBtn');await ev("(()=>{document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(n=>n.classList.add('is-open'));document.querySelector('#settingsTabs [data-stab=\"steward\"]').click();const section=document.getElementById('cfgStewardBotDeliverySection');section.open=true;const select=document.getElementById('cfgStewardBotDeliveryArchive');select.value='all';select.dispatchEvent(new Event('change'));return true;})()");await wait("document.getElementById('cfgStewardBotDeliveryStatus').dataset.state==='ok'",'RUI real delivery read ready');}
  async function refresh(){await click('#cfgStewardBotDeliveryRefresh');await wait("document.getElementById('cfgStewardBotDeliveryStatus').dataset.state==='ok'",'RUI authoritative manual refresh ready');}
  async function localeTheme(locale,theme,width){await fx.resize(width,1000);await open();await click('#settingsTabs [data-stab="basic"]');await ev(`(()=>{const n=document.getElementById('cfgLocale');n.value=${JSON.stringify(locale)};n.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);await wait(`document.documentElement.lang===${JSON.stringify(locale)}&&window.state.config.locale===${JSON.stringify(locale)}`,'RUI real locale saved '+locale);for(let n=0;n<3;n++){if(await ev(`localStorage.getItem('wcw.theme')===${JSON.stringify(theme)}&&window.state.config.theme===${JSON.stringify(theme)}`))break;await click('#themeToggle');await wait('window.state.config.theme===localStorage.getItem("wcw.theme")','RUI theme config synchronized');}await wait(`document.documentElement.dataset.theme===${JSON.stringify(theme)}&&getComputedStyle(document.documentElement).colorScheme===${JSON.stringify(theme)}`,'RUI effective palette '+theme);await click('#settingsTabs [data-stab="steward"]');await refresh();}
  async function produce(messageId,marker,status='failed'){
   const wire=feishuWire(feishuEvent({messageId,eventId:messageId,text:marker+' 请查询真实状态并答复'}));const response=await fetch('http://127.0.0.1:'+fx.appPort+'/api/external-bots/callback/feishu?connectionId=retry_browser_bot',{method:'POST',headers:wire.headers,body:wire.bytes,signal:AbortSignal.timeout(10000)});check(response.status===200,'RUI authenticated callback accepted '+messageId);const item=await actual(messageId,status);check(item.execution.status==='completed'&&business(marker).tool>0,'RUI real Steward tool receipt completed '+messageId);return item;
  }
  async function failed(messageId,marker){tokenMode='unavailable';messageMode='ok';const item=await produce(messageId,marker);check(item.delivery.errorCode==='external_delivery.token_unavailable'&&messageCalls(messageId).length===0,'RUI known pre-message failure and zero MESSAGE '+messageId);return item;}
  async function focusAction(id,action,viaTabs=false){const selector=actionSelector(id,action);await wait(`document.querySelector(${JSON.stringify(selector)})?.disabled===false`,'RUI enabled '+action+' '+id);if(viaTabs){await ev("document.getElementById('cfgStewardBotDeliveryRefresh').focus();true");let found=false;for(let n=0;n<100;n++){if(await ev(`document.activeElement===document.querySelector(${JSON.stringify(selector)})`)){found=true;break;}await fx.tab();}check(found,'RUI real Tab traversal reaches '+action);}else await ev(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});n.scrollIntoView({block:'center'});n.focus();return true;})()`);return selector;}
  async function confirmSent(before,marker,startPosts){const sent=await actual(before.messageId,'sent');await wait(`document.getElementById('cfgStewardBotDeliveryStatus').dataset.state==='ok'&&(document.activeElement.id==='cfgStewardBotDeliveryRefresh'||document.activeElement===document.querySelector(${JSON.stringify(actionSelector(before.id,'retry'))})&&!document.activeElement.disabled)`,'RUI original keyboard focus settles to owned action or refresh '+before.messageId);await refresh();const sentPosts=await posts();check(sentPosts.length===startPosts+1,'RUI one physical local retry POST '+before.messageId);const request=sentPosts.at(-1),reply=(await responses()).find(row=>row.body?.receipt?.retryRequestId===request.retryRequestId)?.body;
   check(Object.keys(request).sort().join(',')==='expectedAttemptId,id,retryRequestId'&&request.id===before.id&&request.expectedAttemptId===before.delivery.attemptId,'RUI exact local request binding '+before.messageId);
   check(reply?.ok===true&&reply.alreadyRetried===false&&reply.receipt.itemId===before.id&&reply.receipt.previousAttemptId===before.delivery.attemptId&&reply.receipt.retryRequestId===request.retryRequestId&&reply.receipt.attemptId===sent.delivery.attemptId,'RUI actual durable receipt binding '+before.messageId);
   check(sent.replyHistory.length===1&&JSON.stringify(sent.replyHistory[0].attempt)===JSON.stringify(before.delivery)&&sent.replyHistory[0].requestedAt===reply.receipt.requestedAt&&JSON.stringify(sent.execution)===JSON.stringify(before.execution),'RUI full old attempt and original execution preserved '+before.messageId);
   const calls=messageCalls(before.messageId);check(calls.length===1&&calls[0].body.uuid===sent.delivery.attemptId&&JSON.parse(calls[0].body.content).text===before.execution.replyText,'RUI one exact original reply through actual adapter '+before.messageId);return sent;
  }
  for(const locale of ['zh-CN','en-US'])for(const theme of ['dark','light'])for(const width of [1440,768,390]){
   await localeTheme(locale,theme,width);const suffix=locale.replace('-','_')+'_'+theme+'_'+width,messageId='rui_matrix_'+suffix,marker='RUI_MATRIX_'+suffix.toUpperCase(),before=await failed(messageId,marker),beforeBusiness=business(marker);await refresh();const selector=await focusAction(before.id,'retry',true);
   const geometry=await ev(`(()=>{const button=document.querySelector(${JSON.stringify(selector)}),row=document.querySelector(${JSON.stringify(rowSelector(before.id))}),section=document.getElementById('cfgStewardBotDeliverySection'),box=button.getBoundingClientRect();return{label:button.textContent,focus:document.activeElement===button,left:box.left,right:box.right,top:box.top,bottom:box.bottom,w:innerWidth,h:innerHeight,overflow:section.scrollWidth>section.clientWidth+1,warning:section.querySelector('[data-i18n="externalBots.retryCompatibility"]').textContent,theme:document.documentElement.dataset.theme,lang:document.documentElement.lang,scheme:getComputedStyle(document.documentElement).colorScheme,palette:getComputedStyle(row).backgroundColor};})()`);
   check(geometry.label===(locale==='zh-CN'?'重试原回复':'Retry original reply')&&geometry.focus&&geometry.lang===locale&&geometry.theme===theme&&geometry.scheme===theme&&geometry.palette===(theme==='light'?'rgb(247, 249, 252)':'rgb(26, 36, 54)'),'RUI matrix real locale palette and keyboard action '+suffix);
   check(!geometry.overflow&&geometry.left>=0&&geometry.right<=geometry.w&&geometry.top>=0&&geometry.bottom<=geometry.h&&geometry.warning.includes('payload4')&&geometry.warning.includes(locale==='zh-CN'?'不重跑任务':'does not rerun the task'),'RUI matrix visible geometry and compatibility warning '+suffix);
   fs.writeFileSync(path.join(shots,suffix+'-failed.png'),await fx.screenshot(),{flag:'wx'});const startPosts=(await posts()).length;tokenMode='ok';await fx.enter();const sent=await confirmSent(before,marker,startPosts);check(JSON.stringify(business(marker))===JSON.stringify(beforeBusiness),'RUI no model/tool/business rerun '+suffix);
   await ev(`document.querySelectorAll(${JSON.stringify(rowSelector(before.id)+' details')}).forEach(n=>n.open=true);true`);const safe=await ev(`(()=>{const row=document.querySelector(${JSON.stringify(rowSelector(before.id))});return{text:row.textContent,bad:row.querySelectorAll('img,script,svg,[onerror],[onload]').length,xss:Boolean(window.__retryXss)};})()`);
   check(safe.text.includes(before.delivery.attemptId)&&safe.text.includes(sent.delivery.attemptId)&&safe.text.includes(locale==='zh-CN'?'以前的发送尝试':'Previous sending attempts')&&safe.text.includes(before.execution.replyText)&&safe.bad===0&&!safe.xss,'RUI linked history and original reply remain safe plain text '+suffix);
   await ev(`document.querySelector(${JSON.stringify(rowSelector(before.id))}).scrollIntoView({block:'center'});true`);fs.writeFileSync(path.join(shots,suffix+'-history.png'),await fx.screenshot(),{flag:'wx'});cases.push({kind:'matrix',suffix,before,sent,request:(await posts()).at(-1),business:beforeBusiness,geometry});save('matrix-'+suffix,cases.at(-1));
  }
  await localeTheme('en-US','light',390);
  // Real successful response is lost only at the browser transport boundary.
  const lostMarker='RUI_LOST_ACK',lost=await failed('rui_lost_ack',lostMarker),lostBusiness=business(lostMarker);await refresh();const lostStart=(await posts()).length;await ev('window.__retryUi.loseNextAck=true;true');tokenMode='hold';await focusAction(lost.id,'retry');await fx.enter();await wait("document.getElementById('cfgStewardBotDeliveryStatus').dataset.state==='failed'&&document.getElementById('cfgStewardBotDeliveryNote').textContent.includes('not confirmed')&&document.activeElement.id==='cfgStewardBotDeliveryRefresh'",'RUI lost actual ACK reports uncertainty and refresh focus');await until(()=>heldToken,'actual retry token hold');const lostBody=(await posts()).at(-1);
  check((await posts()).length===lostStart+1,'RUI no automatic uncertain retry POST');await fx.escape();await wait("document.getElementById('settingsModal').classList.contains('hidden')",'RUI real product Escape closes settings modal');await open();await refresh();await focusAction(lost.id,'retry');check((await posts()).length===lostStart+1,'RUI close reopen and refresh do not post');await fx.enter();await until(async()=>(await posts()).length===lostStart+2,'same request explicit POST');check(JSON.stringify((await posts()).at(-1))===JSON.stringify(lostBody),'RUI manual resume reuses complete original request');tokenMode='ok';heldToken.end('{"code":0,"tenant_access_token":"owned-released-token","expire":7200}');heldToken=null;const lostSent=await actual(lost.messageId,'sent');await refresh();check(lostSent.replyHistory.length===1&&messageCalls(lost.messageId).length===1&&JSON.stringify(lostSent.execution)===JSON.stringify(lost.execution)&&JSON.stringify(business(lostMarker))===JSON.stringify(lostBusiness),'RUI lost ACK reconciles one successor one MESSAGE and zero business rerun');save('lost-ack',{before:lost,after:lostSent,body:lostBody,requests:(await posts()).slice(lostStart)});
  async function committedPending(messageId,marker){const before=await failed(messageId,marker);await refresh();fs.writeFileSync(arm,JSON.stringify({messageId,previousAttemptId:before.delivery.attemptId}),{flag:'wx'});tokenMode='ok';await focusAction(before.id,'retry');await fx.enter();await wait("document.getElementById('cfgStewardBotDeliveryStatus').dataset.state==='failed'&&document.getElementById('cfgStewardBotDeliveryNote').textContent.includes('not confirmed')",'RUI post-rename EIO stays uncertain');check(fs.existsSync(committed),'RUI actual rename completed before EIO');const mark=JSON.parse(fs.readFileSync(committed,'utf8')),pending=await actual(messageId,'pending');check(mark.messageId===messageId&&mark.previousAttemptId===before.delivery.attemptId&&mark.attemptId===pending.delivery.attemptId&&pending.replyHistory.length===1&&messageCalls(messageId).length===0,'RUI real durable pending and idle worker after lost result');fs.renameSync(committed,path.join(own,messageId+'-committed.json'));return{before,pending,body:(await posts()).at(-1),business:business(marker)};}
  const reload=await committedPending('rui_reload','RUI_RELOAD'),reloadPosts=(await posts()).length;await ev('window.__oldRetryDocument=true;true');await fx.cdp.send('Page.reload',{ignoreCache:true});await wait("window.state?.config&&window.__retryUi&&!window.__oldRetryDocument",'RUI actual new document and new module after hard reload');await open();check((await posts()).length===0,'RUI new document makes no automatic retry POST');await refresh();const resume=await focusAction(reload.before.id,'retry',true);check(await ev(`document.querySelector(${JSON.stringify(resume)}).textContent==='Check and continue this reply request'`),'RUI durable pending history restores manual same-ID action');check(messageCalls('rui_reload').length===0,'RUI reload itself did not wake pending reply');await fx.enter();const reloadSent=await actual('rui_reload','sent');await refresh();check((await posts()).length===1&&JSON.stringify((await posts())[0])===JSON.stringify(reload.body)&&reloadSent.delivery.attemptId===reload.pending.delivery.attemptId&&reloadSent.replyHistory.length===1&&messageCalls('rui_reload').length===1&&JSON.stringify(business('RUI_RELOAD'))===JSON.stringify(reload.business),'RUI hard reload reconstructs same durable request and sends once');save('hard-reload',{...reload,sent:reloadSent,originalDocumentPosts:reloadPosts,newDocumentPosts:await posts()});
  const cancelled=await committedPending('rui_cancel_successor','RUI_CANCEL_SUCCESSOR');await refresh();await focusAction(cancelled.before.id,'cancel',true);await fx.enter();const stopped=await actual('rui_cancel_successor','cancelled');await refresh();check(stopped.delivery.attemptId===cancelled.pending.delivery.attemptId&&stopped.replyHistory.length===1,'RUI exact successor cancellation retains schema4 linked history');const cancelStart=(await posts()).length;await focusAction(stopped.id,'retry');await fx.enter();await until(async()=>(await posts()).length===cancelStart+1,'explicit old request reconciliation');await wait("document.getElementById('cfgStewardBotDeliveryStatus').dataset.state==='ok'",'RUI cancelled historical receipt reconciled');check(JSON.stringify((await posts()).at(-1))===JSON.stringify(cancelled.body)&&messageCalls('rui_cancel_successor').length===0&&(await requestItem('rui_cancel_successor')).item.delivery.status==='cancelled'&&JSON.stringify(business('RUI_CANCEL_SUCCESSOR'))===JSON.stringify(cancelled.business),'RUI old receipt cannot resurrect cancelled successor');save('successor-cancel',{...cancelled,stopped});
  for(const mode of ['drop','429']){tokenMode='ok';messageMode=mode;const messageId='rui_unsafe_'+mode,marker='RUI_UNSAFE_'+mode.toUpperCase(),item=await produce(messageId,marker,mode==='drop'?'unknown':'failed'),beforeBusiness=business(marker),count=(await posts()).length;messageMode='ok';check(item.delivery.errorCode===(mode==='drop'?'external_delivery.network':'external_delivery.rate_limited')&&messageCalls(messageId).length===1,'RUI actual unsafe producer provenance '+mode);await refresh();check(await ev(`!document.querySelector(${JSON.stringify(actionSelector(item.id,'retry'))})`),'RUI unsafe result has no NEW retry action '+mode);await fx.escape();await wait("document.getElementById('settingsModal').classList.contains('hidden')",'RUI real product Escape closes settings modal');await open();await refresh();check((await posts()).length===count&&messageCalls(messageId).length===1&&JSON.stringify(business(marker))===JSON.stringify(beforeBusiness)&&await ev(`!document.querySelector(${JSON.stringify(actionSelector(item.id,'retry'))})`),'RUI unsafe refresh reopen never adds retry or platform request '+mode);save('unsafe-'+mode,{item,business:beforeBusiness,messageCount:1});}
  // Hold delivery of an actual retry Response, then start a newer real connection write.
  const late=await failed('rui_late_owner','RUI_LATE_OWNER'),lateBusiness=business('RUI_LATE_OWNER');await refresh();tokenMode='ok';await ev('window.__retryUi.holdNextAck=true;true');await focusAction(late.id,'retry');await fx.enter();await wait('Boolean(window.__retryUi.releaseRetry)','RUI actual old response physically held');await fx.escape();await wait("document.getElementById('settingsModal').classList.contains('hidden')",'RUI real product Escape closes settings modal');await open();await ev('window.__retryUi.holdNextConnection=true;true');await click('#cfgStewardBotConnections [data-bot-action="toggle"]');await wait('Boolean(window.__retryUi.releaseConnection)','RUI newer connection write physically pending');await ev("document.getElementById('cfgStewardBotInboxConnection').focus();window.__retryUi.releaseRetry();true");await wait('window.__retryUi.retryReleased===true','RUI old response released');await actual(late.messageId,'sent');check(await ev("document.querySelector('#cfgStewardBotConnections [data-bot-action=\"toggle\"]').disabled===true&&document.activeElement.id==='cfgStewardBotInboxConnection'"),'RUI old retry cannot unlock newer write or steal new focus');await ev('window.__retryUi.releaseConnection();true');await wait("document.getElementById('cfgStewardBotConnectionsStatus').dataset.state==='ok'&&!document.querySelector('#cfgStewardBotConnections [data-bot-action=\"toggle\"]').disabled",'RUI newer owner settles its own actual write');const finalLate=(await requestItem(late.messageId)).item;check(messageCalls(late.messageId).length===1&&finalLate.replyHistory.length===1&&JSON.stringify(business('RUI_LATE_OWNER'))===JSON.stringify(lateBusiness),'RUI late response sends original reply once without business replay');save('late-owner',{before:late,after:finalLate,business:lateBusiness});
  const ledger=JSON.parse(fs.readFileSync(path.join(fx.home,'external-bots/state-v1.json'),'utf8'));check(ledger.schema===4&&ledger.items.length===18&&ledger.items.reduce((n,item)=>n+(item.replyHistory?.length||0),0)===16,'RUI complete real producer schema4 ledger retains all eighteen items and sixteen histories');check(fx.exceptions.length===0,'RUI no uncaught browser exception');save('actual-proof',{root:fx.root,originalBrowserHash:PINS['dev-harness/external-bots.browser.e2e.js'],ledgerSha256:hash(JSON.stringify(ledger)),items:ledger.items.length,histories:16,officialCalls,providerCounts:Object.fromEntries(providerCounts),toolCounts:Object.fromEntries(toolCounts),screenshots:shots});console.log('RETRY BROWSER EVIDENCE '+own);
 }catch(error){runner.fail(error.stack||String(error));try{save('first-red',{message:error.message,code:error.code||null,fixtureRoot:fx?.root||null,officialCalls,providerCounts:Object.fromEntries(providerCounts),toolCounts:Object.fromEntries(toolCounts)});}catch{/* retain primary */}}
 finally{
  try{if(fx)await fx.evaluate("(()=>{const h=window.__retryUi;if(h?.releaseRetry)h.releaseRetry();if(h?.releaseConnection)h.releaseConnection();return true;})()");}catch{/* page may have failed */}
  if(heldToken)heldToken.destroy();if(fx)await fx.close({keepRoot:true});if(official){official.closeAllConnections();await new Promise(resolve=>official.close(resolve));}
  console.log('RETRY BROWSER RETAINED '+own);runner.done();
 }
}
if(require.main===module)main().catch(error=>{console.error(error.stack||String(error));process.exitCode=1;});
module.exports={PINS,LOCALE_PINS,localeHash,verifyPrerequisites,installRetryWriteFault,installBrowserTransport};
