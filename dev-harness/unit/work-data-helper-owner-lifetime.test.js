'use strict';
// Exact runtime/main functions with process/owner seams; no OS owner, child,
// socket, native helper, live server or real timer is created.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const repo=path.resolve(__dirname,'../..');
const {constBlock,functionBlock,bracedBlock}=require(path.join(repo,'dev-harness/lib/source-slice'));
const mainSource=fs.readFileSync(path.join(repo,'ruyi-workbench/app/src/14-main.js'),'utf8');
const tick=async()=>{for(let n=0;n<30;n++)await Promise.resolve();};
function cli(globals={}){
 const state={exits:[],holds:[],unrefs:0,releases:0,logs:[],flushes:0},owner={release:async()=>state.releases++},process={exitCode:0,exit:code=>state.exits.push(code)},module={};
 const context={process,module,require:{main:module},console:{error:value=>state.logs.push(String(value))},
  ServerOwnership:{acquire:async()=>owner,canonicalRoot:async value=>value},dataRoot:()=>'/synthetic/base',confirmDataRoot(){},DataStop:{look:async()=>null,damaged:()=>null},WorkDataRootHooks:{bind:async()=>{},ready:()=>true},
  configMutateChain:Promise.resolve(),configWriteChain:Promise.resolve(),flushWorkbenchLogs:async()=>state.flushes++,PrivacyCore:{configHooks:{startupGuidance:()=>null}},
  setInterval(fn,ms){const timer={fn,ms,unref(){state.unrefs++;}};state.holds.push(timer);return timer;},...globals};
 const helpers=[constBlock(mainSource,'workDataCliHelperHeld'),constBlock(mainSource,'workDataCliHelperHoldTimer'),...['workDataCliHelperUnknown','holdWorkDataCliOwner','withSelectedWorkDataRoot'].map(name=>functionBlock(mainSource,name))];
 // The baseline has no new helper declarations; omit only absent declarations
 // so its actual existing withSelected/main handlers can serve as a negative.
 vm.createContext(context);vm.runInContext(helpers.filter(Boolean).join('\n')+'\nthis.select=withSelectedWorkDataRoot;',context);
 return {context,state,owner,async invoke(work){context.main=()=>{context.pending=context.select(work);return context.pending;};vm.runInContext(bracedBlock(mainSource,'if (require.main === module)'),context);await context.pending.catch(()=>{});await tick();}};
}
for(const key of ['LocalSecretCrypto','WorkDataMaintenanceHooks'])test('actual direct CLI '+key+' unknown retains selected owner and ref hold without exiting',async()=>{
 let unknown=false;const f=cli({[key]:{helperMayStillRun:()=>unknown}});
 await f.invoke(async()=>{unknown=true;throw Error('washed public failure');});assert.equal(f.state.releases,0);assert.equal(f.state.exits.length,0);assert.equal(f.context.process.exitCode,1);assert.equal(f.state.holds.length,1);assert.equal(f.state.unrefs,0);
 assert.deepEqual(f.state.logs,['work_data_setup.native_helper_uncertain']);
});
test('successful work cannot return success if helper became unknown before selected-root cleanup',async()=>{
 let unknown=false;const f=cli({LocalSecretCrypto:{helperMayStillRun:()=>unknown}});await f.invoke(async()=>{unknown=true;return 'must not succeed';});
 assert.equal(f.state.releases,0);assert.equal(f.state.exits.length,0);assert.equal(f.state.holds.length,1);assert.equal(f.context.process.exitCode,1);
});
test('normal CLI failure and proven closed helpers retain original release and fast exit',async()=>{
 const f=cli({LocalSecretCrypto:{helperMayStillRun:()=>false},WorkDataMaintenanceHooks:{helperMayStillRun:()=>false}});await f.invoke(async()=>{throw Error('ordinary failure');});
 assert.equal(f.state.releases,1);assert.deepEqual(f.state.exits,[1]);assert.equal(f.state.holds.length,0);assert.equal(f.state.unrefs,0);assert.equal(f.state.flushes,1);
});
test('old CLI VM context without optional global readers keeps normal release/exit',async()=>{
 const f=cli();await f.invoke(async()=>{throw Error('ordinary failure');});assert.equal(f.state.releases,1);assert.deepEqual(f.state.exits,[1]);assert.equal(f.state.holds.length,0);
});
test('CLI reader property failure permanently retains owner instead of forcing process exit',async()=>{
 const hooks=Object.defineProperty({},'helperMayStillRun',{get(){throw Error('private helper getter');}}),f=cli({LocalSecretCrypto:hooks});await f.invoke(async()=>{throw Error('washed');});assert.equal(f.state.releases,0);assert.equal(f.state.exits.length,0);assert.equal(f.state.holds.length,1);
});

const retainedFault=(message,extra={})=>Object.assign(Error(message),{code:'fixture.'+message.replace(/\W+/g,'_'),...extra});

test('a direct acquisition refusal that retained ownership holds the owner instead of exiting',async()=>{
 const fault=retainedFault('direct acquisition refusal',{ownershipRetained:true,operationMayHaveExecuted:true,retry:false});
 const f=cli({ServerOwnership:{acquire:async()=>{throw fault;},canonicalRoot:async value=>value}});
 let ran=false;await f.invoke(async()=>{ran=true;});
 assert.equal(ran,false);assert.equal(f.state.releases,0);assert.equal(f.state.exits.length,0);
 assert.equal(f.context.process.exitCode,1);assert.equal(f.state.holds.length,1);assert.equal(f.state.unrefs,0);
 assert.deepEqual(f.state.logs,['work_data_setup.native_helper_uncertain']);
});
test('ownershipRetained or helperMayStillRun through cause and AggregateError chains holds instead of exiting',async()=>{
 const faults=[
  retainedFault('washed ownership failure',{cause:retainedFault('inner',{ownershipRetained:true})}),
  Object.assign(new AggregateError([Error('first'),retainedFault('second',{helperMayStillRun:true})],'synthetic cleanup failure'),{code:'fixture.synthetic_aggregate'}),
  retainedFault('outer',{cause:retainedFault('middle',{cause:retainedFault('inner',{ownershipRetained:true})})}),
 ];
 for(const fault of faults){const f=cli();await f.invoke(async()=>{throw fault;});
  assert.equal(f.state.releases,0,'a retained failure must be judged before the selected owner is released');
  assert.equal(f.state.exits.length,0);assert.equal(f.context.process.exitCode,1);assert.equal(f.state.holds.length,1);
  assert.deepEqual(f.state.logs,['work_data_setup.native_helper_uncertain']);}
});
test('a release refusal that retained ownership holds the selected owner instead of exiting',async()=>{
 const fault=retainedFault('release refusal',{ownershipRetained:true});
 const owner={release:async()=>{throw fault;}};
 for(const work of [async()=>{throw Error('washed public failure');},async()=>'must not be reported as success']){
  const f=cli({ServerOwnership:{acquire:async()=>owner,canonicalRoot:async value=>value}});
  await f.invoke(work);
  assert.equal(f.state.exits.length,0);assert.equal(f.context.process.exitCode,1);assert.equal(f.state.holds.length,1);
  assert.deepEqual(f.state.logs,['work_data_setup.native_helper_uncertain']);
 }
});
test('hostile flag shapes fail closed to the hold without an uncaught exception',async()=>{
 const getter=Object.defineProperty(Error('private getter'),'ownershipRetained',{get(){throw Error('private getter');}});
 const proxy=new Proxy({},{getOwnPropertyDescriptor(){throw Error('private trap');}});
 for(const fault of [getter,proxy]){const f=cli();await f.invoke(async()=>{throw fault;});
  assert.equal(f.state.exits.length,0);assert.equal(f.context.process.exitCode,1);assert.equal(f.state.holds.length,1);}
});
test('an ordinary cause chain without any retention flag still releases and fails fast',async()=>{
 const f=cli();await f.invoke(async()=>{throw retainedFault('ordinary',{cause:Error('inner')});});
 assert.equal(f.state.releases,1);assert.deepEqual(f.state.exits,[1]);assert.equal(f.state.holds.length,0);
});
test('a work failure that retained ownership holds before the selected-root release',async()=>{
 const f=cli();await f.invoke(async()=>{throw retainedFault('work retention',{ownershipRetained:true});});
 assert.equal(f.state.releases,0,'the selected owner must not be released before the in-flight failure is judged');
 assert.equal(f.state.exits.length,0);assert.equal(f.context.process.exitCode,1);assert.equal(f.state.holds.length,1);assert.equal(f.state.unrefs,0);
 assert.deepEqual(f.state.logs,['work_data_setup.native_helper_uncertain']);
});
test('a flush failure that retained ownership holds instead of releasing the selected owner',async()=>{
 const f=cli({flushWorkbenchLogs:async()=>{throw retainedFault('flush retention',{helperMayStillRun:true});}});
 await f.invoke(async()=>'work succeeded');
 assert.equal(f.state.releases,0,'flush evidence must reach the same hold decision before release');
 assert.equal(f.state.exits.length,0);assert.equal(f.context.process.exitCode,1);assert.equal(f.state.holds.length,1);
 assert.deepEqual(f.state.logs,['work_data_setup.native_helper_uncertain']);
});
test('an ordinary flush failure still releases the selected owner and exits fast',async()=>{
 const f=cli({flushWorkbenchLogs:async()=>{throw Error('ordinary flush failure');}});
 await f.invoke(async()=>'work succeeded');
 assert.equal(f.state.releases,1);assert.deepEqual(f.state.exits,[1]);assert.equal(f.state.holds.length,0);
});
