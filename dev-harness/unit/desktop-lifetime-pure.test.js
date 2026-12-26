'use strict';
// Pure source factories only: no server import, subprocess, native API, socket or user data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { constBlock, functionBlock, sliceBlock } = require('../lib/source-slice.js');
const source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13ax-desktop-lifetime.js'), 'utf8');
const factory = constBlock(source, 'DesktopLifetime'); assert.ok(factory.length > 3000);
const diagnostic = constBlock(source, 'DesktopLifetimeDiagnostic'); assert.ok(diagnostic.length > 1500);
const diagnosticFs = { writeSync() {} }; // Inert diagnostic sink; no descriptor write in pure tests.

test('desktop resource samples preserve attribution across churn and reject incomplete measurements', () => {
  const { sampleTree } = require('../lib/desktop-resource-samples.cjs');
  const utc = '2026-11-25T00:00:00.000Z', tick = String(BigInt(Date.parse(utc)) * 10000n + 116444736000000000n);
  const row = (pid, parent, born) => ({ pid, parent, born, tick, name:'fixture', frequency:10000000,
    workingSetBytes:100, privateCommitBytes:80, userTime100ns:500, kernelTime100ns:200, threads:2 });
  const base = [row(1,99,'101'),row(2,1,'112'),row(3,2,'123'),row(4,1,'134')];
  const originals = base.map(r => ({pid:r.pid,parent:r.parent,created:String(BigInt(r.born)/10n*10n)}));
  const snapshot = rows => ({rows,startedUtc:utc,memorySampledUtc:utc,availablePhysicalBytes:10000});
  const known = new Map();
  const first = sampleTree(snapshot([...base,row(6,5,'160'),row(5,4,'150'),row(7,4,'80')]),originals,known);
  assert.deepEqual(first.processes.map(r => r.pid).sort(),[1,2,3,4,5,6]);
  assert.equal(first.totals.privateCommitBytes,480);
  // 5 was replaced by an unrelated process. Keep its previously proven surviving
  // child 6, plus 6's new child, without attributing the replacement's children.
  const next = [...base,row(5,99,'500'),row(6,5,'160'),row(7,6,'180'),row(8,5,'600'),row(9,4,'190')];
  const second = sampleTree(snapshot(next), originals, known);
  assert.deepEqual(second.processes.map(r => r.pid).sort(),[1,2,3,4,6,7,9]);
  assert.deepEqual(second.noLongerObserved,[{pid:5,born:'150'}]);
  assert.throws(() => sampleTree(snapshot(next.slice(1)), originals, known), /missing or replaced original/);
  assert.throws(() => sampleTree(snapshot(next.map(r => r.pid===1?{...r,born:'102'}:r)), originals, known), /original birth changed/);
  assert.throws(() => sampleTree(snapshot(next.map(r => r.pid===6?{...r,workingSetBytes:null}:r)), originals, known), /missing or invalid workingSetBytes/);
  assert.throws(() => sampleTree(snapshot([...next,row(20,4,'')]), originals, known), /missing child creation time/);
  assert.throws(() => sampleTree(snapshot([...next,row(20,4,'0')]), originals, known), /invalid child creation time/);
  assert.throws(() => sampleTree(snapshot(next.map(r => r.pid===6?{...r,tick:String(BigInt(tick)-1n)}:r)), originals, known), /one 100ns clock/);
});
const api = vm.runInNewContext(diagnostic + '\n' + factory + '\nDesktopLifetime', { Buffer, fs: diagnosticFs });
const cap = 'a'.repeat(64);
const bootstrap = JSON.stringify({ schema: 1, pipe: 'ruyi-desktop-' + 'e'.repeat(64), cap, role: 'serve' });
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture({ stop = async () => true, reply } = {}) {
  const socket = new EventEmitter(), frames = [], exits = [], timers = new Map(); let index = 0, refs = 0;
  socket.setEncoding = () => {}; socket.destroy = () => { socket.destroyed = true; socket.emit('close'); };
  socket.write = (bytes, callback) => {
    const value = JSON.parse(bytes); frames.push(value); callback?.();
    queueMicrotask(() => {
      const response = reply ? reply(value) : { schema: 1, seq: value.seq, kind: 'ok' };
      if (response) socket.emit('data', JSON.stringify(response) + '\n'+(value.kind==='hello'?'{"schema":1,"seq":0,"kind":"active"}\n':''));
    });
  };
  const clock = { setTimeout(fn) { timers.set(++index, fn); return index; }, clearTimeout(key) { timers.delete(key); },
    setInterval() { refs++; return { ref() {} }; } };
  const client = api.create({ bootstrap, clock, proc: { pid: 123, exit: code => exits.push(code) }, stop,
    connect: name => { assert.equal(name, '\\\\.\\pipe\\ruyi-desktop-' + 'e'.repeat(64)); queueMicrotask(() => socket.emit('connect')); return socket; } });
  return { client, socket, frames, exits, timers, clock, refs: () => refs, close() { socket.emit('data', '{"schema":1,"seq":0,"kind":"close"}\n'); } };
}
test('descriptor rejects extra fields, nonlocal names, invalid roles and budgets', () => {
  assert.equal(api.descriptor(bootstrap).role, 'serve');
  for (const value of [null, '{}', 'x', ' '.repeat(1025), JSON.stringify({ ...JSON.parse(bootstrap), command: 'run' }),
    bootstrap.replace('ruyi-desktop-', '\\\\remote\\pipe\\'), bootstrap.replace('"serve"', '"model"'), bootstrap.replace('"serve"', '"cold"'), bootstrap.replace('"serve"', '"successor"'), bootstrap.replace(cap, 'a')])
    assert.throws(() => api.descriptor(value), { code: 'desktop_lifetime.bootstrap_invalid' });
});
test('private capability is consumed before an inherited child environment can be copied', () => {
  const boot = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/00-boot.js'), 'utf8');
  const declaration = constBlock(boot, 'desktopLifetimeBootstrap'); assert.ok(declaration.length > 100);
  const env = { RUYI_DESKTOP_CONTROL_V1: bootstrap, SAFE: 'kept' };
  assert.equal(vm.runInNewContext(declaration + '\ndesktopLifetimeBootstrap', { process: { env } }), bootstrap);
  assert.deepEqual(env, { SAFE: 'kept' });
});
test('hello is bound to this process, and messages are sequenced', async () => {
  const f = fixture(); await f.client.open();
  assert.deepEqual(f.frames[0], { schema: 1, seq: 1, kind: 'hello', cap, pid: 123 });
  await f.client.serving({ host: '127.0.0.1', port: 12345 });
  assert.deepEqual(f.frames.map(row => [row.seq, row.kind]), [[1, 'hello'], [2, 'serving']]); assert.equal(f.refs(), 0);
  assert.deepEqual(['issue', 'transfer', 'reportUncertain'].filter(name => name in f.client), [], 'no way to hand the window to another process');
});
test('a second host check reuses one live handshake and refuses the same channel after close', async () => {
  const f = fixture();
  await f.client.open();
  await f.client.open();
  assert.deepEqual(f.frames.map(row => row.kind), ['hello']);
  f.socket.destroy();
  assert.equal(f.client.unknown(), true);
  await assert.rejects(f.client.open(), { code: 'desktop_lifetime.channel_closed' });
  assert.deepEqual(f.frames.map(row => row.kind), ['hello']);
  assert.equal(f.refs(), 1);
});
test('a close is idempotent and cannot acknowledge before the actual owner promise settles', async () => {
  let release, calls = 0; const held = new Promise(resolve => { release = resolve; });
  const f = fixture({ stop: async () => { calls++; await held; return true; } }); await f.client.open(); f.close(); f.close(); await tick();
  assert.equal(calls, 1); assert.equal(f.client.closing(), true); assert.equal(f.exits.length, 0);
  assert.equal(f.frames.some(row => row.kind === 'finished'), false);
  release(); await tick(); assert.deepEqual(f.exits, [0]); assert.equal(f.frames.filter(row => row.kind === 'finished').length, 1);
  assert.equal(f.client.unknown(), true, 'a returned process.exit never proves a successful exit');
});
test('a rejected stop keeps the channel reference and cannot finish or exit', async () => {
  const f = fixture({ stop: async () => { throw Object.freeze({ helperMayStillRun: true }); } });
  await f.client.open();
  await f.client.serving({ host: '127.0.0.1', port: 12345 });
  f.close();
  await tick();
  assert.equal(f.client.unknown(), true); assert.equal(f.refs(), 1); assert.deepEqual(f.exits, []);
  assert.equal(f.frames.some(row => row.kind === 'finished'), false);
  assert.deepEqual(f.frames.at(-1), { schema: 1, seq: 3, kind: 'uncertain' });
  assert.equal(f.socket.destroyed, undefined);
  f.socket.emit('data', '{"schema":1,"seq":3,"kind":"ok"}\n');
  assert.equal(f.socket.destroyed, true);
});
test('falsy thrown reasons still permanently retain the lifetime owner', async () => {
  for(const reason of [null,false,0,'',undefined]){
    const f=fixture({stop:async()=>{throw reason;}});await f.client.open();f.close();await tick();
    assert.equal(f.client.unknown(),true);assert.equal(f.refs(),1);assert.deepEqual(f.exits,[]);
    await assert.rejects(f.client.serving({host:'127.0.0.1',port:12345}),error=>error===reason);
  }
});
test('a failed extra hold timer cannot throw out of uncertainty handling or exit', async () => {
  const f=fixture({stop:async()=>{throw null;}});f.clock.setInterval=()=>{throw Error('modeled timer failure');};
  await f.client.open();f.close();await tick();assert.equal(f.client.unknown(),true);assert.deepEqual(f.exits,[]);
});
test('wrong sequence, unknown shape and frame overflow revoke only this owner and retain uncertainty', async () => {
  for (const response of ['{"schema":1,"seq":99,"kind":"ok"}\n', '{"schema":1,"seq":0,"kind":"close","command":"x"}\n', 'x'.repeat(api.MAX_FRAME)]) {
    const f = fixture(); await f.client.open(); f.socket.emit('data', response);
    assert.equal(f.client.unknown(), true); assert.equal(f.refs(), 1); assert.deepEqual(f.exits, []);
  }
});
test('a withheld host ACK times out and is not taken for a yes', async () => {
  const f = fixture({ reply: value => value.kind === 'hello' ? { schema: 1, seq: value.seq, kind: 'ok' } : null });
  await f.client.open(); const sent = f.client.serving({ host: '127.0.0.1', port: 12345 }); await tick();
  assert.equal(f.timers.size, 1); [...f.timers.values()][0]();
  await assert.rejects(sent, { code: 'desktop_lifetime.response_timeout' }); assert.equal(f.client.unknown(), true);
});
test('ChildProcess exit does not erase an owned close obligation', async () => {
  const children = new Map(), child = new EventEmitter(); child.pid = 123; child.exitCode = null;
  const maintenance=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/13ag-work-data-maintenance.js'),'utf8');
  const track = vm.runInNewContext(functionBlock(maintenance, 'workDataTrackChildClose') + '\nworkDataTrackChildClose',
    { workDataChildClosures: children, workDataInfrastructureFailure(){}, Promise, Number });
  track(child); let settled = false; children.get(child).done.then(() => { settled = true; });
  child.exitCode = 0; child.emit('exit', 0); await tick(); assert.equal(settled, false); assert.equal(children.has(child), true);
  child.emit('close', 0); await tick(); assert.equal(settled, true); assert.equal(children.size, 0);
});
const owners = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13ag-work-data-maintenance.js'), 'utf8'), silent = () => false;
function stopFixture({ helper = false, backup = {}, hooks = {} } = {}) {
  const events = [], children = new Map(), moved = { idle: async () => events.push('moved drain'), assertIdle: () => events.push('moved idle'), retire: () => events.push('moved retired') }; let release; const owner = { promise: new Promise(resolve => { release = resolve; }), cancel: () => events.push('cancel') };
  const globals = { desktopLifetimeStopping: false,desktopLifetimeFailureSet:false,desktopLifetimeClient:null, ServerOwnership: { announceClosing: () => events.push('says closing') }, tellBeforeClosing: async () => events.push('tells'), DataBackupHooks: typeof backup === 'function' ? backup(events, moved) : backup, 
    WorkDataMaintenanceHooks: { prepareInfrastructure:()=>({}),closeInfrastructure:async()=>{events.push('toolbox','kimi');},begin() { events.push('begin'); return { idle: async () => events.push('drain'), assertIdle: () => events.push('idle'), retire: () => events.push('retired') }; } },
    turnSettlers: new Map([['owner', owner]]), activeAgentRuns: new Map(), stopAllActiveTurnsSync: () => events.push('stop'),
    PrivacyLocalDriveProbe: { stopSync() {} }, StewardHooks: {}, stopScheduler() {}, DocumentReadingHooks: { stop: () => events.push('documents') },
    ToolboxHooks: { stopForDesktop: async () => events.push('toolbox') }, stopKimiModelProbes() {}, stopKimiServer: async () => events.push('kimi'),
    killAllMcpClients() {}, killAllShellSessions() {}, desktopLifetimeChildren: children,
    workDataInfrastructureFailureSet: false, LocalSecretCrypto: { helperMayStillRun: () => helper }, MediaImageHooks: { helperMayStillRun: silent },
    desktopLifetimeServer: { listening: true, close: callback => { events.push('listener'); callback(); }, closeAllConnections() {} }, ...hooks };
  const stop = vm.runInNewContext(functionBlock(owners, 'workDataHelpersMayStillRun') + '\n' + functionBlock(owners, 'workDataAnyHelperMayStillRun') + '\nWorkDataMaintenanceHooks.anyHelperMayStillRun = workDataAnyHelperMayStillRun;\n' + diagnostic+'\n'+functionBlock(source,'desktopLifetimeStopInfrastructure')+'\n'+functionBlock(source, 'desktopLifetimeStop') + '\ndesktopLifetimeStop', { ...globals, fs: diagnosticFs });
  return { stop, events, release, children };
}
test('normal close uses original cancellation, waits for settle, drains and checks helpers before retirement', async () => {
  const f = stopFixture(); const pending = f.stop(); await tick();
  assert.deepEqual(f.events, ['says closing', 'tells', 'begin', 'cancel', 'stop', 'documents', 'toolbox', 'kimi']);   // tells: 06g tellBeforeClosing, while the commands are still there
  f.release(); assert.equal(await pending, true);
  assert.deepEqual(f.events.slice(-6), ['drain', 'idle', 'listener', 'drain', 'idle', 'retired']);
});
test('closing after the data was moved takes over the pause that is still held; a running backup gives way first', async () => {
  const f = stopFixture({ backup: (events, moved) => ({ closeForDesktop: async () => { events.push('backup gives way'); }, takeLease: () => moved }) }), pending = f.stop(); f.release(); assert.equal(await pending, true);
  assert.deepEqual(f.events.slice(0, 4), ['says closing', 'tells', 'backup gives way', 'cancel']); assert.equal(f.events.includes('begin'), false, 'a second pause would be refused'); assert.deepEqual(f.events.slice(-6), ['moved drain', 'moved idle', 'listener', 'moved drain', 'moved idle', 'moved retired']);
  const none = stopFixture({ backup: events => ({ closeForDesktop: async () => { events.push('backup gives way'); }, takeLease: () => null }) }), other = none.stop(); none.release(); assert.equal(await other, true); assert.deepEqual(none.events.slice(0, 4), ['says closing', 'tells', 'backup gives way', 'begin']);
});
test('helper uncertainty leaves the listener and ownership intact', async () => {
  const f = stopFixture({ helper: true }); const pending = f.stop(); f.release(); await assert.rejects(pending, /helper_uncertain/);
  assert.equal(f.events.includes('listener'), false); assert.equal(f.events.includes('retired'), false);
});
// Whoever starts helper processes. The question of one of them cannot be missing.
const STAY = ['LocalSecretCrypto', 'MediaImageHooks'];
test('closing asks every owner of helper processes itself: each one can hold it, and one that is gone cannot', async () => {
  const close = async hooks => { const f = stopFixture({ hooks }), pending = f.stop(); f.release(); try { return await pending; } finally { if (!f.events.includes('retired')) assert.equal(f.events.includes('listener'), false, 'the listener goes although a helper may still run'); } };
  for (const name of STAY) for (const [what, helperMayStillRun] of [['it still runs', () => true], ['no answer', () => undefined], ['it fails', () => { throw Error('synthetic'); }], ['no question', 42]])
    await assert.rejects(close({ [name]: { helperMayStillRun } }), /helper_uncertain/, name + ': ' + what);
  await assert.rejects(close({ LocalSecretCrypto: {} }), /helper_uncertain/, 'the vault that lost its question');
  assert.equal(await close({}), true);
});
test('each owner is asked, also when another one has said yes already', async () => {
  const asked = [], ask = (name, answer) => ({ helperMayStillRun: () => { asked.push(name); return answer; } }), f = stopFixture({ hooks: { MediaImageHooks: ask('picture', true), LocalSecretCrypto: ask('vault', true) } }), pending = f.stop(); f.release();
  await assert.rejects(pending, /helper_uncertain/); assert.deepEqual(asked, ['picture', 'vault']);
});
test('in the program itself the vault and the pictures have the question, so that closing cannot lose it without a word', () => {
  require('../lib/self-isolate-home');
  const app = require('../lib/server-internals').loadServerInternals([...STAY, 'WorkDataMaintenanceHooks']);
  for (const name of STAY) assert.equal(app[name].helperMayStillRun(), false, name); assert.equal(app.WorkDataMaintenanceHooks.anyHelperMayStillRun(), false);
  const own = Object.getOwnPropertyDescriptor(app.MediaImageHooks, 'helperMayStillRun'); try { Object.defineProperty(app.MediaImageHooks, 'helperMayStillRun', { ...own, value: () => true }); assert.equal(app.WorkDataMaintenanceHooks.helperMayStillRun(), true, 'the pictures are not heard'); } finally { Object.defineProperty(app.MediaImageHooks, 'helperMayStillRun', own); }
});
function kimiStopFixture(starting=false){
  const kimi=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/05b-kimi-bridge.js'),'utf8'),timers=new Map();let timer=0,kills=0,aborts=0,releaseClose,releaseStart;
  const child={pid:123,exitCode:null,signalCode:null,kill(){throw Error('must not kill only the wrapper');}},state={child:starting?null:child,port:12345,token:'synthetic',starting:null};
  const closes=new WeakMap([[child,new Promise(resolve=>{releaseClose=resolve;})]]);
  if(starting)state.starting=new Promise(resolve=>{releaseStart=()=>{state.child=child;resolve();};});
  const context={kimiBridgeState:state,kimiHttpControllers:new Set([{abort(){aborts++;}}]),kimiChildCloses:closes,kimiServerClosing:false,
    setTimeout(fn){timers.set(++timer,fn);return timer;},clearTimeout(id){timers.delete(id);},killChildTree(){kills++;}};
  const stop=vm.runInNewContext(functionBlock(kimi,'stopKimiServer')+'\nstopKimiServer',context);
  return {stop,state,timers,child,releaseClose,releaseStart,kills:()=>kills,aborts:()=>aborts};
}
test('Kimi helper exitCode and tree-kill request do not settle its close promise',async()=>{
  const f=kimiStopFixture();let done=false;const pending=f.stop().then(()=>{done=true;});assert.equal(f.kills(),1);
  f.child.exitCode=0;await tick();assert.equal(done,false);assert.equal(f.state.child,f.child);
  assert.equal(f.timers.size,1,'only the final close deadline remains; no repeated PID kill');
  f.releaseClose();await pending;assert.equal(f.state.child,null);assert.equal(f.timers.size,0);
});
test('an unobserved Kimi close deadline rejects and retains its child identity',async()=>{
  const f=kimiStopFixture();const pending=f.stop();[...f.timers.values()][0]();
  await assert.rejects(pending,/kimi_close_timeout/);assert.equal(f.state.child,f.child);
});
test('desktop stop aborts private Kimi HTTP and waits for a late starting helper and its actual close',async()=>{
  const f=kimiStopFixture(true);let done=false;const pending=f.stop({shutdown:true}).then(()=>{done=true;});
  assert.equal(f.aborts(),1);assert.equal(f.kills(),0);f.releaseStart();await tick();assert.equal(f.kills(),1);assert.equal(done,false);
  f.releaseClose();await pending;assert.equal(done,true);
});
test('Toolbox desktop stop waits for startup and owned close without killing an adopted service',async()=>{
  const toolbox=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/04f-toolbox-services.js'),'utf8');
  let releaseStart,releaseClose;const starting=new Promise(resolve=>{releaseStart=resolve;}),closed=new Promise(resolve=>{releaseClose=resolve;}),kills=[];
  const child={pid:123,exitCode:null,signalCode:null},own={owned:true,child,state:'running',stopping:false,starting},adopted={owned:false,child:null,state:'running',stopping:false};
  const context={toolboxServices:new Map([['own',own],['adopted',adopted]]),ToolboxHooks:{},WorkDataMaintenanceHooks:{awaitChild:()=>closed},killChildTree:pid=>kills.push(pid)};
  const code=['toolboxKillTree','stopToolboxService','stopAllToolboxServicesSync'].map(name=>functionBlock(toolbox,name)).join('\n')+'\n'+sliceBlock(toolbox,'ToolboxHooks.stopAll =','ToolboxHooks.ensureForProvider');
  vm.runInNewContext(code,context);let done=false;const pending=context.ToolboxHooks.stopAll().then(()=>{done=true;});
  assert.deepEqual(kills,[123]);assert.equal(done,false);releaseStart();await tick();assert.equal(done,false);assert.equal(own.stopping,true);
  releaseClose();await pending;assert.deepEqual(kills,[123]);assert.equal(own.stopping,false);assert.equal(adopted.stopping,false);
});
function infrastructureFixture(semantic){
  const maintenance=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/13ag-work-data-maintenance.js'),'utf8');
  const hooks={},events=[],state={phase:'idle',normal:false};
  const context={WorkDataMaintenanceHooks:hooks,workDataMaintenance:{status:()=>({phase:state.phase})},DesktopLifetimeHooks:{normalCloseRequested:()=>state.normal},
    SemanticRuntimeHooks:semantic,
    PrivacyLocalDriveProbe:{stopSync:()=>events.push('drive')},ToolboxHooks:{stopAll:async()=>events.push('toolbox')},
    stopKimiModelProbes:()=>events.push('probes'),stopKimiServer:async()=>events.push('kimi'),killAllMcpClients:()=>events.push('mcp'),killAllShellSessions:()=>events.push('shell')};
  const block=sliceBlock(maintenance,'// Completion obligations belong','WorkDataMaintenanceHooks.deferStewardWake');assert.ok(block.length>1500);
  vm.runInNewContext(block,context);return{hooks,events,state};
}
test('closing waits for the close of every owned process, not for its exit',async()=>{
  const f=infrastructureFixture({shutdown:()=>assert.fail('the desktop close has stopped the model before')});
  f.state.normal=true;
  const child=new EventEmitter();child.pid=123;f.hooks.trackChild(child);
  const ticket=f.hooks.prepareInfrastructure({normalClose:true});let done=false;const pending=f.hooks.closeInfrastructure(ticket).then(()=>{done=true;});await tick();
  assert.deepEqual(f.events,['drive','toolbox','probes','kimi','mcp','shell']);child.emit('exit',0);await tick();assert.equal(done,false);
  child.emit('close',0);await pending;assert.equal(done,true);
  assert.throws(()=>f.hooks.admitHelper(),{code:'work_data.maintenance_busy'});
});
test('shared no-PID launch failure can settle, but a known child error permanently retains uncertainty including null',async()=>{
  const f=infrastructureFixture(),missing=new EventEmitter();f.hooks.trackChild(missing);missing.emit('error',Error('no launch'));assert.equal(f.hooks.helperMayStillRun(),false);
  const child=new EventEmitter();child.pid=123;f.hooks.trackChild(child);child.emit('error',null);await tick();
  assert.equal(f.hooks.helperMayStillRun(),true);child.emit('close',0);assert.equal(f.hooks.helperMayStillRun(),true);
  assert.throws(()=>f.hooks.prepareInfrastructure(),/infrastructure_unavailable/);assert.throws(()=>f.hooks.admitHelper(),{code:'work_data.maintenance_busy'});
});
test('a normal close may stop active owners only under the authenticated desktop close phase',async()=>{
  const f=infrastructureFixture({shutdown:()=>assert.fail('desktop already stopped its model')});
  f.state.phase='waiting';assert.throws(()=>f.hooks.prepareInfrastructure({normalClose:true}),/not_idle/);
  f.state.normal=true;await f.hooks.closeInfrastructure(f.hooks.prepareInfrastructure({normalClose:true}));
  assert.deepEqual(f.events,['drive','toolbox','probes','kimi','mcp','shell']);
});
test('the original boot warmup owns all derived asynchronous work until every promise settles',async()=>{
  const router=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/13-http-router.js'),'utf8');
  const events=[];let warmed,derived;const warm=new Promise(resolve=>{warmed=resolve;}),held=new Promise(resolve=>{derived=resolve;});
  const context={startScheduler:async()=>events.push('scheduler'),ToolboxHooks:{reconcile:async()=>events.push('toolbox')},ensureDesktopMcpWarm:()=>warm,MigrationHooks:{takeBackFromKimi:async()=>events.push('kimi file')},
    syncMcpServersToClaude:()=>{events.push('claude');return held;},syncAgentCliMcpManifests:async()=>events.push('manifests'),getCapabilities:async()=>events.push('capabilities'),generateMcpConfig:async()=>'/synthetic/config',console:{log(){}}};
  const work=vm.runInNewContext(functionBlock(router,'warmWorkbenchServices')+'\nwarmWorkbenchServices',context);let done=false;const pending=work({}).then(()=>{done=true;});
  await tick();assert.deepEqual(events,['scheduler','toolbox']);warmed();await tick();assert.equal(done,false);assert.ok(events.includes('claude')&&events.includes('kimi file'));
  derived();await pending;assert.equal(done,true);
});

test('the start of the desktop program, and what a component is started with, carry neither Node diagnostics nor the capability of the window',()=>{
  const desktop=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/desktop/DesktopLifetimeHost.cs'),'utf8');
  const start=desktop.slice(desktop.indexOf('public bool Start('),desktop.indexOf('private static string Quote'));
  assert.ok(start.includes('StringComparer.OrdinalIgnoreCase'));
  const removals=[...start.matchAll(/env\.Remove\("([A-Z_]+)"\)/g)].map(match=>match[1]);
  for(const key of ['NODE_OPTIONS','NODE_PATH','NODE_DEBUG','NODE_DEBUG_NATIVE']){
    assert.ok(removals.includes(key));assert.ok(start.indexOf('env.Remove("'+key+'")')<start.indexOf('env["RUYI_DESKTOP_CONTROL_V1"]'));
  }
  const hooks={};vm.runInNewContext(source,{Buffer,DesktopLifetimeHooks:hooks});
  const env=hooks.environment({nOdE_dEbUg:'*',node_debug_native:'*',NODE_OPTIONS:'--require unsafe',node_path:'unsafe',rUyI_dEsKtOp_CoNtRoL_V1:'old',SAFE:'kept'});
  assert.deepEqual({...env},{SAFE:'kept'});
});
test('exact Node spawn debug logger leaks the negative-control cap and cannot leak after desktop initial diagnostics removal',()=>{
  const util=require('node:util'),embedded=process.binding('natives'),writes=[];let nativeStubCalls=0;
  const noop=()=>{},ctx={process:{platform:'win32',pid:123,env:{},stderr:{write:text=>writes.push(text)}},
    ArrayIsArray:Array.isArray,ArrayPrototypeSlice:value=>value.slice(),ArrayPrototypeUnshift:(value,item)=>value.unshift(item),ArrayPrototypePush:(value,item)=>value.push(item),
    ArrayPrototypeFilter:(value,callback)=>value.filter(callback),ArrayPrototypeSort:value=>value.sort(),StringPrototypeToUpperCase:value=>value.toUpperCase(),SafeSet:Set,
    RegExpPrototypeExec:(regex,value)=>regex.exec(value),validateString:noop,validateArgumentNullCheck:noop,validateArgumentsNullCheck:noop,validateObject:noop,validateBoolean:noop,
    validateTimeout:noop,validateAbortSignal:noop,sanitizeKillSignal:()=> 'SIGTERM',copyProcessEnvToEnv:noop,isZOS:false,permission:{isEnabled:()=>false},
    ChildProcess:class{spawn(){nativeStubCalls++;}},debugImpls:{},noop,emitWarningIfNeeded:noop,lazyUtilColors:()=>({shouldColorize:()=>false}),inspect:util.inspect,format:util.format,formatWithOptions:util.formatWithOptions};
  vm.createContext(ctx);vm.runInContext(functionBlock(embedded['internal/util/debuglog'],'initializeDebugEnv')+'\n'+functionBlock(embedded['internal/util/debuglog'],'debuglogImpl')+'\n'
    +functionBlock(embedded.child_process,'normalizeSpawnArguments')+'\n'+functionBlock(embedded.child_process,'spawn')+'\nmodeledSpawn=spawn;',ctx);
  const desktop=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/desktop/DesktopLifetimeHost.cs'),'utf8');
  const initial=desktop.slice(desktop.indexOf('public bool Start('),desktop.indexOf('private static string Quote'));
  const removals=[...initial.matchAll(/env\.Remove\("([A-Z_]+)"\)/g)].map(match=>match[1]);
  for(const diagnostic of ['child_process','*','http,CHILD_*'])for(const fixed of [false,true]){
    const initialEnv={nOdE_dEbUg:diagnostic,NODE_DEBUG_NATIVE:'*'};
    if(fixed)for(const key of Object.keys(initialEnv))if(removals.includes(key.toUpperCase()))delete initialEnv[key];
    ctx.debugSetting=Object.entries(initialEnv).find(([key])=>key.toUpperCase()==='NODE_DEBUG')?.[1];
    vm.runInContext('initializeDebugEnv(debugSetting);debug=debuglogImpl(testEnabled("CHILD_PROCESS"),"CHILD_PROCESS");',ctx);
    writes.length=0;ctx.modeledSpawn('synthetic-node.exe',[],{env:{RUYI_DESKTOP_CONTROL_V1:bootstrap},windowsHide:true,stdio:'ignore'});
    assert.equal(writes.some(value=>value.includes(cap)),!fixed);assert.equal(writes.length,fixed?0:1);
  }
  assert.equal(nativeStubCalls,6,'only inert native-boundary stubs ran');
});
test('C# publishes only one precreated exclusive endpoint and never recreates it after any first connection',()=>{
  const desktop=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/desktop/DesktopLifetimeHost.cs'),'utf8');
  const create=desktop.slice(desktop.indexOf('private Grant CreateGrant('),desktop.indexOf('private void Accept('));
  const accept=desktop.slice(desktop.indexOf('private void Accept('),desktop.indexOf('private void SendClose('));
  const serve=desktop.slice(desktop.indexOf('private void Serve('),desktop.indexOf('private void Publish('));
  const start=desktop.slice(desktop.indexOf('public bool Start('),desktop.indexOf('private static string Quote'));
  assert.ok(create.includes('PipeName="ruyi-desktop-"+RandomHex()'));
  assert.match(create,/CreateNamedPipe\(@"\\\\\.\\pipe\\"\+grant\.PipeName,0x00000003\|0x40000000\|0x00080000,0,1,Limit,Limit,0,ref attributes\)/);
  assert.ok(create.indexOf('CreateNamedPipe(')<create.indexOf('grants.Add('));assert.ok(create.indexOf('grants.Add(')<create.indexOf('return grant;'));
  assert.ok(create.includes('if(handle.IsInvalid)'));assert.ok(create.includes('Inherit=false'));assert.equal(desktop.includes('PipeAccessRights.FullControl'),false);
  assert.ok(start.indexOf('CreateGrant()')<start.indexOf('env["RUYI_DESKTOP_CONTROL_V1"]'));
  assert.equal(serve.includes('CreateGrant('),false,'no second program can be let in');
  assert.ok(accept.includes('grant.Endpoint.WaitForConnection();Serve(grant);'));assert.equal(/while\s*\(|CreateGrant\(|CreateNamedPipe\(|Dispose\(/.test(accept),false);
  assert.ok(serve.includes('Text(hello,"cap")!=grant.Cap'));assert.ok(serve.includes('GetNamedPipeClientProcessId'));assert.ok(serve.includes('GetProcessTimes'));assert.ok(serve.includes('IsProcessInJob'));
  assert.equal(serve.includes('if (client == null) pipe.Dispose()'),false,'an invalid first peer cannot free the reserved name for interception');
});
test('the late-bound drive host uses the original maintenance gate and preserves its actual child-close obligation',async()=>{
  const drive=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/03b-privacy-local-drive.js'),'utf8');
  const maintenance=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/13ag-work-data-maintenance.js'),'utf8');
  const f=infrastructureFixture(),children=[];
  const probe=vm.runInNewContext(constBlock(drive,'PrivacyLocalDriveProbe')+'\nPrivacyLocalDriveProbe',{
    require:name=>{if(name==='node:path')return path;if(name!=='node:child_process')throw Error('unexpected builtin');return{spawn(){
      const child=Object.assign(new EventEmitter(),{pid:222,exitCode:null,signalCode:null,kill(){},ref(){},unref(){}});
      for(const key of ['stdin','stdout','stderr'])child[key]=Object.assign(new EventEmitter(),{destroy(){},ref(){},unref(){},setEncoding(){},write(){}});
      children.push(child);return child;
    }};},process:{platform:'win32',env:{SystemRoot:'C:\\Windows'},once(){}},setTimeout:()=>({unref(){}}),clearTimeout(){},
  });
  const binding=maintenance.slice(maintenance.lastIndexOf('\nPrivacyLocalDriveProbe.setHost('));assert.ok(binding.length>50);
  vm.runInNewContext(binding,{PrivacyLocalDriveProbe:probe,workDataAdmitHelper:f.hooks.admitHelper,workDataTrackChildClose:f.hooks.trackChild});
  const query=probe.query(['C:\\']);assert.equal(children.length,1);
  const child=children[0];let closed=false;const done=f.hooks.awaitChild(child).then(()=>{closed=true;});
  child.stdout.emit('data','C:Fixed\n');assert.equal((await query).get('C:\\'),'Fixed');probe.stopSync();
  child.emit('exit',0);await tick();assert.equal(closed,false);child.emit('close',0);await done;assert.equal(closed,true);
  f.state.normal=true;f.hooks.prepareInfrastructure({normalClose:true});await assert.rejects(probe.query(['C:\\']),/drive_probe_unavailable/);assert.equal(children.length,1,'nothing is started once the window closes');
});
test('combined CLI spawn boundaries preserve maintenance admission and recheck the exact WT owner and permission fence after synchronous supersession',async()=>{
  const runtime=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/04-permission-runtime.js'),'utf8');
  const dispatch=sliceBlock(runtime,'SessionExecutionHooks.assertDispatch =','// A logical driver');assert.ok(dispatch.length>250);
  for(const file of ['05-claude-engine.js','05b-kimi-bridge.js']){
    const text=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src',file),'utf8');
    // Claude Code puts the mark of unread words back when the start is refused (05b tellWords), so its part ends with the catch.
    const kimi=file.startsWith('05b-'),begin=text.indexOf(kimi?'    const spawnFence =':'  let spawnFence = null, child; try {');
    const track=text.indexOf('WorkDataMaintenanceHooks.trackChild(child);',begin),end=text.indexOf('\n',kimi?track:text.indexOf('throw error; }',track));
    assert.ok(begin>0&&track>begin&&end>track);const boundary=text.slice(begin,end);
    for(const mode of ['accept','maintenance-closed','owner-replaced-at-stop','permission-revoked-at-stop']){
      const f=infrastructureFixture(),settlers=new Map(),children=new Map();let spawns=0,fenceValid=true;
      const fence={assert(){if(!fenceValid)throw Object.assign(Error('permission revoked'),{code:'PERMISSION_REVOKED'});}};
      const owner={sessionId:'combined',prepareDispatch:async()=>fence};settlers.set(owner.sessionId,owner);
      if(mode.endsWith('-at-stop'))children.set(owner.sessionId,{});
      if(mode==='maintenance-closed')f.hooks.prepareInfrastructure();
      const context={heard:[],tellWords:async()=>{},SessionExecutionHooks:{},turnSettlers:settlers,activeChildren:children,session:{id:owner.sessionId},executionOwner:owner,
        WorkDataMaintenanceHooks:f.hooks,workingDir:'SYNTHETIC-NOT-CREATED',env:{},spawnCmd:'synthetic',spawnArgs:[],spawnOpts:{},launchOptions:prepared=>prepared.opts,spawn:{command:'synthetic',args:[],opts:{}},
        stopSession(){children.delete(owner.sessionId);if(mode==='owner-replaced-at-stop')settlers.set(owner.sessionId,{});if(mode==='permission-revoked-at-stop')fenceValid=false;},
        cp:{spawn(){spawns++;return Object.assign(new EventEmitter(),{pid:222,exitCode:null,signalCode:null});}}};
      vm.createContext(context);vm.runInContext(functionBlock(runtime,'assertSessionExecutionOwner')+'\n'+dispatch,context);
      const run=vm.runInContext('(async()=>{'+(kimi?'let child;':'')+boundary+'\nreturn child;})',context);
      if(mode==='accept'){const child=await run();assert.equal(spawns,1);child.emit('close',0);await f.hooks.awaitChild(child);}
      else{await assert.rejects(run(),{code:mode==='maintenance-closed'?'work_data.maintenance_busy':mode==='owner-replaced-at-stop'?'STEWARD_TURN_CANCELLED':'PERMISSION_REVOKED'});assert.equal(spawns,0);}
    }
  }
});
