'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),p=require('node:path'),vm=require('node:vm'),http=require('node:http');
const {constBlock,functionBlock,bracedBlock,sliceBlock}=require('../lib/source-slice'),router=fs.readFileSync(process.env.GLUE_ROUTER_CANDIDATE||p.join(__dirname,'../../ruyi-workbench/app/src/13-http-router.js'),'utf8'),main=fs.readFileSync(process.env.GLUE_MAIN_CANDIDATE||p.join(__dirname,'../../ruyi-workbench/app/src/14-main.js'),'utf8');
const parse=functionBlock(router,'parseArgs');
const VerifierEntry=vm.runInNewContext(constBlock(fs.readFileSync(p.join(__dirname,'../../ruyi-workbench/app/src/13ar-work-data-verifier-entry.js'),'utf8'),'WorkDataVerifierEntry')+'\nWorkDataVerifierEntry',{require,Buffer,process});
test('private commands enter only the cold role without normal stores bootstrap or user supplied flags',async()=>{
 for(const mode of ['work-data-maintenance','work-data-successor']){
  const calls=[],hooks={runCold:async()=>calls.push('cold'),runSuccessor:async()=>calls.push('successor')},context={process:{argv:['node','server.js',mode]},Object,WorkDataVerifierEntry:VerifierEntry,WorkDataMaintenanceRuntimeHooks:hooks,startWorkbenchServe:()=>{throw Error('normal serve forbidden');}};
  const fn=vm.runInNewContext(parse+'\n'+functionBlock(main,'main')+'\nmain;',context);await fn();assert.deepEqual(calls,[mode==='work-data-maintenance'?'cold':'successor']);
  context.process.argv.push('--password','SHOULD_NOT_BE_LOGGED');await assert.rejects(()=>fn(),{code:'work_data_setup.private_command_invalid'});assert.equal(calls.length,1);
 }
 // The private verifier entry is wired: 13ar advertises the command and 14-main routes it
 // to that entry, so the adapter's capability list must not call it unsupported.
 const entryPath=p.join(__dirname,'synthetic-server.js');
 assert.deepEqual(JSON.parse(JSON.stringify(VerifierEntry.command({proc:{execPath:process.execPath},packaged:false,entry:entryPath}))),{command:process.execPath,args:[entryPath,VerifierEntry.COMMAND]});
 const routed=[],stub={COMMAND:VerifierEntry.COMMAND,create:()=>({run:async()=>{routed.push('verifier');return 'verified';}})};
 const verifierMain=vm.runInNewContext(parse+'\n'+functionBlock(main,'main')+'\nmain;',{process:{argv:['node','server.js',VerifierEntry.COMMAND]},Object,WorkDataVerifierEntry:stub,WorkDataMaintenanceRuntimeHooks:{},startWorkbenchServe:()=>{throw Error('normal serve forbidden');}});
 assert.equal(await verifierMain(),'verified');assert.deepEqual(routed,['verifier']);
});
test('ordinary serve retains bootstrap order and publishes maintenance capability only after inbox startup settles',async()=>{
 const events=[];let release,entered;const enteredPromise=new Promise(resolve=>entered=resolve),barrier=new Promise(resolve=>release=resolve);
 const fn=vm.runInNewContext(functionBlock(main,'startWorkbenchServe')+'\nstartWorkbenchServe;',{
  startServer:async()=>{events.push('listen');return 'served';},readConfig:async()=>{events.push('read');return {};},startStewardInbox:async()=>{events.push('inbox');entered();await barrier;},WorkDataMaintenanceRuntimeHooks:{activateServe:()=>events.push('activate')}
 });const pending=fn({});await enteredPromise;assert.deepEqual(events,['listen','read','inbox']);release();assert.equal(await pending,'served');assert.deepEqual(events,['listen','read','inbox','activate']);
});
test('data that is not opened: a command takes the folder, looks, lets go and ends with the words of the page; nothing is bound or flushed',async()=>{
 const calls=[],owner={release:async()=>calls.push('release')},stop={stop:'encrypted'},refused=Object.assign(Error('words of the page'),{code:'data_signs.encrypted'}),error=code=>Object.assign(Error(code),{code});
 const start=(DataStop,bind=async()=>calls.push('bind'))=>vm.runInNewContext(sliceBlock(main,'let workDataCliHelperHeld','// These commands read config through')+'\n'+functionBlock(main,'withSelectedWorkDataRoot')+'\nwithSelectedWorkDataRoot;',{
  dataRoot:()=>'/root',confirmDataRoot:()=>calls.push('confirm'),ServerOwnership:{acquire:async()=>{calls.push('acquire');return owner;}},DataStop,WorkDataRootHooks:{ready:()=>true,bind},
  configMutateChain:{catch:()=>{calls.push('config-flush');}},configWriteChain:{catch:()=>{calls.push('write-flush');}},flushWorkbenchLogs:async()=>calls.push('logs-flush')
 })(()=>calls.push('work'));
 await assert.rejects(()=>start({look:async()=>{calls.push('look');return stop;},refusal:found=>{assert.equal(found,stop);return refused;}}),value=>value===refused);assert.deepEqual(calls,['acquire','confirm','look','release']);
 // The stricter check at the opening finds a list that the look let through.
 calls.length=0;await assert.rejects(()=>start({look:async()=>null,damaged:cause=>cause.code==='work_data_manifest.invalid'?stop:null,refusal:()=>refused},async()=>{throw error('work_data_manifest.invalid');}),value=>value===refused);assert.deepEqual(calls,['acquire','confirm','release']);
 calls.length=0;await assert.rejects(()=>start({look:async()=>null,damaged:()=>null},async()=>{throw error('EIO');}),{code:'EIO'});assert.deepEqual(calls,['acquire','confirm','release'],'another trouble keeps its own words');
});
test('data that is not opened: the server lets go of the folder before it shows the page, and never writes a start error',async()=>{
 const run=async(stopHooks,bind=async()=>calls.push('bind'))=>{calls=[];return vm.runInNewContext(functionBlock(router,'startServer')+'\nstartServer;',{
  resolveBindHost:()=>'127.0.0.1',dataRoot:()=>'/root',dataRootSource:()=>'default',defaultDataRoots:()=>({legacy:'/legacy',next:'/next'}),lstatOrNull:()=>null,isDirectServeInvocation:()=>false,process:{env:{}},DATA_ROOT_MIGRATION:null,
  ServerOwnership:{acquire:async()=>({release:async()=>calls.push('release')}),canonicalRoot:async value=>value},WorkDataMaintenanceHooks:{anyHelperMayStillRun:()=>false},WorkDataMaintenanceRuntimeHooks:{},WorkDataRootHooks:{ready:()=>false,bind},DataBackupHooks:{tidyAtStart:async()=>calls.push('tidy')},
  START_ERROR_KINDS:[],PrivacyCore:{configHooks:{}},writeStartError:async()=>calls.push('startup-write'),confirmDataRoot:()=>calls.push('confirm'),finishBootCliPathProbes:()=>{},DataStopHooks:{serve:async found=>{calls.push('page '+found.stop);return {stopped:true};},...stopHooks}
 })({});};let calls;
 assert.equal((await run({look:async()=>({stop:'encrypted'})})).stopped,true);assert.deepEqual(calls,['confirm','release','page encrypted']);
 const refused=async()=>{throw Object.assign(Error('list'),{code:'work_data_manifest.invalid'});};
 assert.equal((await run({look:async()=>null,damaged:()=>({stop:'damaged'})},refused)).stopped,true);assert.deepEqual(calls,['confirm','release','page damaged'],'the lists of old copies are not written for data that is not opened');
 await assert.rejects(run({look:async()=>{throw Object.assign(Error('held'),{code:'data_signs.busy'});}}),{code:'data_signs.busy'});assert.deepEqual(calls,['confirm','release']);
 await assert.rejects(run({look:async()=>null,damaged:()=>null},async()=>{throw Error('other');}),/other/);assert.deepEqual(calls,['confirm'],'the folder stays held until the process ends, and nothing is written into a folder that was not opened');
 // Data that is opened: only then the lists of old copies are put in order.
 await assert.rejects(run({look:async()=>null},async()=>{calls.push('bind');return {present:false};}));assert.deepEqual(calls.slice(0,3),['confirm','bind','tidy']);
});
test('internal strictSamePort uses actual single bind failure while user-like flag keeps normal fallback contract',async t=>{
 const occupied=http.createServer();await new Promise(resolve=>occupied.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>occupied.close(resolve)));const port=occupied.address().port,internal={};
 const code=['listenOnce','listenOnNextFreePort','listenWithFallback','listenForWorkbenchServe'].map(name=>functionBlock(router,name)).join('\n');
 const fn=vm.runInNewContext(code+'\nlistenForWorkbenchServe;',{WorkDataMaintenanceRuntimeHooks:{strictSamePort:options=>options===internal},PORT_FALLBACK_SPAN:9,PORT_FALLBACK_FAR:constant('PORT_FALLBACK_FAR'),START_NOTICE:{},console:{log:()=>{}}});
 const strict=http.createServer();t.after(()=>strict.listening?new Promise(resolve=>strict.close(resolve)):undefined);await assert.rejects(()=>fn(strict,port,'127.0.0.1',{},internal),{code:'EADDRINUSE'});assert.equal(strict.listening,false);
 const ordinary=http.createServer();t.after(()=>ordinary.listening?new Promise(resolve=>ordinary.close(resolve)):undefined);const actual=await fn(ordinary,port,'127.0.0.1',{}, {strictSamePort:true});assert.ok(actual>port&&actual<=port+9);assert.equal(ordinary.address().port,actual);
});
// The value of a constant of the router, so that these cases run the list that ships.
const constant=name=>vm.runInNewContext((router.match(new RegExp('^const '+name+' = .*$','m'))||[''])[0]+'\n'+name+';',{});
// The port that cannot be had is not always "in use". Windows answers EACCES for a port it has reserved and for one that a
// service holds on all addresses. Both have to lead on to another port, or Ruyi never starts again.
test('a refused port moves on to the neighbours, then to fixed ports far away, and at last to one that the system picks',async()=>{
 const code=['listenOnce','listenOnNextFreePort','listenWithFallback'].map(name=>functionBlock(router,name)).join('\n'),notice={};
 const far=[18765,28765,38765],listen=vm.runInNewContext(code+'\nlistenWithFallback;',{PORT_FALLBACK_SPAN:9,PORT_FALLBACK_FAR:constant('PORT_FALLBACK_FAR'),START_NOTICE:notice,console:{log:()=>{}}});
 const fake=refusal=>{const server=new(require('node:events'))();server.asked=[];server.address=()=>({port:server.port});server.listen=port=>{server.asked.push(port);process.nextTick(()=>{const refused=refusal(port);if(refused)server.emit('error',Object.assign(Error('listen '+refused),{code:refused}));else{server.port=port||61234;server.emit('listening');}});};return server;};
 const nine=Array.from({length:9},(_,i)=>8766+i);
 for(const refused of ['EACCES','EADDRINUSE']){const server=fake(port=>port?refused:'');assert.equal(await listen(server,8765,'127.0.0.1'),61234,refused);assert.deepEqual(server.asked,[8765,...nine,...far,0]);assert.deepEqual({...notice.portFallback},{requested:8765,actual:61234});}
 assert.equal(await listen(fake(port=>port===8765?'EACCES':''),8765,'127.0.0.1'),8766);
 const top=fake(port=>port?'EACCES':'');assert.equal(await listen(top,65535,'127.0.0.1'),61234);assert.deepEqual(top.asked,[65535,...far,0]);
 // On a reserved block the address is the same at every start: what the page keeps in the browser belongs to the address.
 for(let start=0;start<2;start++)assert.equal(await listen(fake(port=>port>=8765&&port<8865?'EACCES':''),8765,'127.0.0.1'),far[0]);
 await assert.rejects(listen(fake(()=>'EACCES'),8765,'127.0.0.1'),error=>error.ruyiStartErrorKind==='port-unavailable'&&error.message.includes('8766-8774'));
 // The advice for that case is plain words, without a command line.
 const next=vm.runInNewContext(functionBlock(router,'startErrorNextText')+"\nstartErrorNextText('port-unavailable');",{});
 assert.match(next,/关掉.*端口/);assert.doesNotMatch(next,/--port|serve|命令/);
 const other=fake(()=>'EADDRNOTAVAIL');await assert.rejects(listen(other,8765,'10.0.0.1'),{code:'EADDRNOTAVAIL'});assert.deepEqual(other.asked,[8765]);
});
test('private commands prefer the 13au process composition and hand the successor the normal serve entry',async()=>{
 for(const mode of ['work-data-maintenance','work-data-successor']){
  const calls=[],started=[],hooks={runCold:async()=>calls.push('cold-hook'),runSuccessor:async()=>calls.push('successor-hook')};
  const runtimeHost={startColdMaintenance:async(...args)=>{calls.push(['cold',args.length]);return 'cold';},
   startSuccessorMaintenance:async options=>{calls.push(['successor',Object.keys(options)]);await options.startServe({host:'127.0.0.1',port:'4321'});return 'successor';}};
  const context={process:{argv:['node','server.js',mode]},Object,WorkDataVerifierEntry:VerifierEntry,WorkDataMaintenanceRuntimeHooks:hooks,WorkDataRuntimeHost:runtimeHost,
   startWorkbenchServe:async options=>{started.push(options);return 'served';}};
  const fn=vm.runInNewContext(parse+'\n'+functionBlock(main,'main')+'\nmain;',context);
  assert.equal(await fn(),mode==='work-data-maintenance'?'cold':'successor');
  if(mode==='work-data-maintenance'){assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['cold',0]]);assert.equal(started.length,0);}
  else{assert.deepEqual(JSON.parse(JSON.stringify(calls)),[['successor',['startServe']]]);assert.deepEqual(JSON.parse(JSON.stringify(started)),[{host:'127.0.0.1',port:'4321'}]);}
  context.process.argv=['node','server.js',mode,'--port','1'];
  await assert.rejects(()=>fn(),{code:'work_data_setup.private_command_invalid'});
  assert.equal(calls.length,1,'a rider flag must never re-enter the private composition');
 }
});
test('runtime glue does not add or modify the production module.exports surface',()=>{
 // Exact reviewed export declaration (3.1.0-rc.13: 27b1788d plus the tool-loading and turn-note test hooks); no TEMP baseline file dependency.
 const declaration=bracedBlock(main,'module.exports = {');assert.ok(declaration.length>100);assert.equal(require('node:crypto').createHash('sha256').update(declaration).digest('hex'),'da34004fc1f4bbd3d06843e3fc28e65f93ab3f3ceef7d8ba28393d92d7240f4b');
});

const sourceDoctorContext=(args=['work-data-maintenance'],recover)=>{
 const calls=[],lines=[],processStub={argv:['node','server.js',...args],exit:()=>{throw Error('unexpected process exit');}};
 const context={process:processStub,Object,console:{log:line=>lines.push(line)},
  WorkDataVerifierEntry:{COMMAND:'work-data-verify'},WorkDataMaintenanceRuntimeHooks:{},
  WorkDataRuntimeHost:{create:()=>{throw Error('no recovery any more');},startColdMaintenance:async()=>{calls.push('cold');return recover();}},
  dataRoot:()=>{calls.push('selected-root');return 'C:\\selected-source';},
  withSelectedWorkDataRoot:()=>{throw Error('ordinary CLI boot forbidden');},
  doctor:()=>{throw Error('ordinary doctor forbidden');},ensureDirs:()=>{throw Error('directory creation forbidden');},
  WorkDataRootHooks:{bind:()=>{throw Error('root binding forbidden');}},
  startWorkbenchServe:()=>{throw Error('serve forbidden');},clearBootRootPreference:()=>{throw Error('preference change forbidden');}};
 const fn=vm.runInNewContext(parse+'\n'+functionBlock(main,'main')+'\nmain;',context);
 return {calls,lines,context,fn};
};
test('the recovery commands that texts of 3.1 and 3.2 name are gone: they say so, name the converter, touch nothing and end with 1',async()=>{
 for(const args of [['doctor','--recover-work-data-source'],['doctor','--recover-work-data-intent'],['doctor','--recover-work-data-intent=true'],['--recover-work-data-source','doctor','--human'],['doctor','--settle-work-data-transition'],['doctor','--retire-work-data-transition'],['doctor','--retire-work-data-transition=true']]){
  const f=sourceDoctorContext(args),said=[];f.context.console.error=line=>said.push(line);f.context.GONE_COMMAND=vm.runInNewContext(constBlock(main,'GONE_COMMAND')+'\nGONE_COMMAND;');
  await f.fn();assert.deepEqual(f.calls,[],args.join(' '));assert.deepEqual(f.lines,[]);assert.equal(f.context.process.exitCode,1);assert.equal(said.length,1);for(const part of [/没有改动任何文件/,/no file was changed/,/Convert-Encrypted-Data\.cmd/])assert.match(said[0],part);
 }
});
test('retained failures of a private command enter the actual main catch and keep a referenced CLI lifetime',async()=>{
 const error=Object.assign(Error('work_data_host.source_uncertain'),{code:'work_data_host.source_uncertain',helperMayStillRun:true,ownershipRetained:true});
 const f=sourceDoctorContext(undefined,async()=>{throw error;}),holds=[],errors=[],module={};
 f.context.module=module;f.context.require={main:module};f.context.console.error=line=>errors.push(line);
 f.context.setInterval=(fn,ms)=>{const row={fn,ms};holds.push(row);return row;};
 const code=parse+'\n'+sliceBlock(main,'let workDataCliHelperHeld','// These commands read config through')+'\n'+functionBlock(main,'main')+'\n'+sliceBlock(main,'if (require.main === module) {','module.exports = {');
 await vm.runInNewContext(code,f.context);
 assert.equal(f.context.process.exitCode,1);assert.equal(holds.length,1);assert.equal(holds[0].ms,60000);
 assert.deepEqual(errors,['work_data_setup.native_helper_uncertain']);assert.deepEqual(f.lines,[]);
});

// P2-4: `doctor --clear-boot-root` is the only operational exit for the boot-root
// preference. It must never acquire the data root, start a serve, run a migration or
// fall through to the ordinary doctor, and it may only use the inspected receipt.
const clearContext=(owner,extra={})=>{
 const calls=[],lines=[];
 const context={process:{argv:['node','server.js','doctor','--clear-boot-root']},Object,console:{log:line=>lines.push(line)},
  WorkDataVerifierEntry:{COMMAND:'work-data-verify'},WorkDataMaintenanceRuntimeHooks:{rootPreference:owner},
  withSelectedWorkDataRoot:()=>{throw Error('root acquisition forbidden');},
  doctor:()=>{throw Error('ordinary doctor forbidden');},
  startWorkbenchServe:()=>{throw Error('serve forbidden');},
  installIntegration:()=>{throw Error('install forbidden');},startMcp:()=>{throw Error('mcp forbidden');},
  ...extra};
 const fn=vm.runInNewContext(parse+'\n'+functionBlock(main,'clearBootRootPreference')+'\n'+functionBlock(main,'bootRootFolderLease')+'\n'+functionBlock(main,'main')+'\nmain;',context);
 return {fn,context,calls,lines};
};
const clearOwner=({present=true,remove=null}={})=>{
 const calls=[];let reads=0;
 const receipt=Object.freeze({base:'C:\\restored\\root',sha256:'a'.repeat(64),dev:'11',ino:'22'});
 const owner={inspect:async()=>{calls.push('inspect');reads++;if(!present)return{present:false};return reads===1?{present:true,receipt}:{present:false};},
  remove:async value=>{calls.push(['remove',value]);return remove?remove(value):true;}};
 return {owner,calls,receipt};
};
test('doctor --clear-boot-root removes exactly the inspected receipt and stops there',async()=>{
 const {owner,calls,receipt}=clearOwner();
 const {fn,lines}=clearContext(owner);
 await fn();
 assert.deepEqual(JSON.parse(JSON.stringify(calls)),['inspect',['remove',{...receipt}],'inspect']);
 assert.deepEqual(lines,['boot-root preference: cleared'],'one concise line, no path or secret');
});
test('doctor --clear-boot-root is idempotent when no preference exists',async()=>{
 const {owner,calls}=clearOwner({present:false});
 const {fn,lines}=clearContext(owner);
 await fn();await fn();
 assert.deepEqual(calls,['inspect','inspect'],'nothing is removed when the record is absent');
 assert.deepEqual(lines,['boot-root preference: absent','boot-root preference: absent']);
});
test('doctor --clear-boot-root refuses typed and never swallows a failure',async()=>{
 const failing=clearOwner({remove:()=>{throw Object.assign(Error('modeled CAS refusal'),{code:'work_data_boot_root.record_changed'});}});
 const failed=clearContext(failing.owner);
 await assert.rejects(()=>failed.fn(),{code:'work_data_setup.root_preference_remove_failed'});
 assert.deepEqual(failed.lines,[],'a refusal never prints success');

 const unreadable=clearContext({inspect:async()=>{throw Object.assign(Error('modeled unreadable'),{code:'work_data_boot_root.inspect_failed'});},remove:async()=>true});
 await assert.rejects(()=>unreadable.fn(),{code:'work_data_setup.root_preference_unreadable'});

 const missing=clearContext(undefined);
 await assert.rejects(()=>missing.fn(),{code:'work_data_setup.root_preference_unavailable'});

 const partial=clearContext({inspect:async()=>({present:false})});
 await assert.rejects(()=>partial.fn(),{code:'work_data_setup.root_preference_unavailable'},'inspect without remove is not a clear capability');

 const rider=clearOwner(),riderContext=clearContext(rider.owner);
 riderContext.context.process.argv=['node','server.js','doctor','--clear-boot-root','--human'];
 await assert.rejects(()=>riderContext.fn(),{code:'work_data_setup.private_command_invalid'});
 assert.deepEqual(rider.calls,[],'a rider flag never falls through to an acquisition or the ordinary doctor');
});
test('doctor --clear-boot-root asks the 13au seam before refusing a missing owner',async()=>{
 const hooks={},calls=[],lines=[],owner={inspect:async()=>{calls.push('inspect');return{present:false};},remove:async()=>{calls.push('remove');return true;}};
 const context={process:{argv:['node','server.js','doctor','--clear-boot-root']},Object,console:{log:line=>lines.push(line)},
  WorkDataVerifierEntry:{COMMAND:'work-data-verify'},WorkDataMaintenanceRuntimeHooks:hooks,
  WorkDataRuntimeHost:{installRootPreference:()=>{calls.push('install');hooks.rootPreference=owner;return owner;}},
  withSelectedWorkDataRoot:()=>{throw Error('root acquisition forbidden');},doctor:()=>{throw Error('ordinary doctor forbidden');},
  startWorkbenchServe:()=>{throw Error('serve forbidden');}};
 const fn=vm.runInNewContext(parse+'\n'+functionBlock(main,'clearBootRootPreference')+'\n'+functionBlock(main,'bootRootFolderLease')+'\n'+functionBlock(main,'main')+'\nmain;',context);
 await fn();
 assert.deepEqual(calls,['install','inspect'],'the idempotent seam runs before the refusal path');
 assert.deepEqual(lines,['boot-root preference: absent']);
});
test('doctor --clear-boot-root drives the real 13aw owner against the real home record',async t=>{
 const sourceRoot=p.join(__dirname,'../../ruyi-workbench/app/src');
 const boot=fs.readFileSync(p.join(sourceRoot,'00-boot.js'),'utf8');
 const start=boot.indexOf('const BOOT_ROOT_PREFERENCE_DIR');
 const marker='const BootRootPreference = Object.freeze({';
 const codec=boot.slice(start,boot.indexOf('});',boot.indexOf(marker))+3);
 const context=vm.createContext({require,Buffer,process,os,path:p,fs,console:{log:()=>{}}});
 vm.runInContext(codec+'\n'+fs.readFileSync(p.join(sourceRoot,'13aw-work-data-root-preference.js'),'utf8'),context,{filename:'13aw-work-data-root-preference.js'});
 const {WorkDataRootPreference}=vm.runInContext('({WorkDataRootPreference})',context);
 const home=fs.mkdtempSync(p.join(os.tmpdir(),'glue-boot-root-home-')),target=fs.mkdtempSync(p.join(os.tmpdir(),'glue-boot-root-target-'));
 t.after(()=>{fs.rmSync(home,{recursive:true,force:true});fs.rmSync(target,{recursive:true,force:true});});
 const owner=WorkDataRootPreference.create({home,flush:async()=>{}});
 const stat=fs.lstatSync(target,{bigint:true});
 const file=p.join(home,'.ruyi','boot-root-v1.json');
 await owner.write({schema:1,kind:'restored-boot-root',base:p.resolve(target),
   baseIdentity:{dev:String(stat.dev),ino:String(stat.ino)},
   authority:{generation:0,id:null,mode:'plain',sha256:null},
   resultId:'a'.repeat(48),resultSha256:'c'.repeat(64),createdAt:'2026-10-28T00:00:00.000Z'},null);
 assert.equal(fs.existsSync(file),true);

 const lines=[],fn=vm.runInNewContext(functionBlock(main,'clearBootRootPreference')+'\n'+functionBlock(main,'bootRootFolderLease')+'\nclearBootRootPreference;',
   {console:{log:line=>lines.push(line)},WorkDataMaintenanceRuntimeHooks:{rootPreference:owner}});
 await fn();
 assert.equal(fs.existsSync(file),false,'the real record is deleted once');
 assert.deepEqual(lines,['boot-root preference: cleared']);
 assert.equal((await owner.inspect()).present,false);
 await fn();
 assert.deepEqual(lines,['boot-root preference: cleared','boot-root preference: absent']);
});
