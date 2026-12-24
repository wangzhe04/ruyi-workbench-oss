'use strict';
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeProvider } = require('../lib/fake-openai-provider');
const { releaseEnvironment } = require('../lib/release-checks');

// Real host, registry, permission rechecks, receipt store and ASR POST. The
// engine is deliberately inert. Gates hold a specific RPC, never a wall clock.
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-compute-'));
const data = path.join(root, 'data'), registry = path.join(root, 'components'), cwd = path.join(root, 'project');
for (const dir of [data, registry, cwd]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), {
  RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK:'1', WCW_RLINK_ADMISSION_MS:'1500'
});
const serverId = 'toolbox-kimodo';
const config = { privacyModeV1:'off', toolbox:{autoDiscover:true,disabled:[]},
  desktopMcp:{enabled:false,autodetect:false}, externalMcpServers:[], autoImportMcpServers:false };
const save = () => fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
save();
fs.writeFileSync(path.join(registry, 'kimodo.json'), JSON.stringify({
  schema:1, id:'kimodo', kind:'mcp', version:'1.2.0', run:{cwd:root,command:process.execPath,args:['--version']}
}));
const app = loadServerInternals(['RuyiHyperLink','resolveExternalMcpServers','mcpClients','mcpEntryFingerprint',
  'mcpClientFingerprints','transcribeAudioViaProvider','ToolboxHooks','toolboxServices','flushWorkbenchLogs']);
const link = app.RuyiHyperLink;
const entry = app.resolveExternalMcpServers(config).find(r=>r.id===serverId);
const client = {id:serverId, toolboxKimodo:true,
  tools:['kimodo_status','kimodo_info','kimodo_generate','kimodo_convert','kimodo_cancel'].map(name=>({name}))};
app.mcpClients.set(serverId,client);
app.mcpClientFingerprints.set(serverId,app.mcpEntryFingerprint(entry));
const ctx = {session:{id:'private-session',cwd,mcpServers:[serverId]},config,workingDir:cwd,canPoll:()=>true};
const call = (toolName,args={},context=ctx) => link.call(client,{serverId,toolName},args,context);
const queued = id => ({ok:true,id,state:'running',stage:'queued'});
const cancelled = id => ({ok:true,id,state:'cancelled'});
const idle = {schema:'ruyi.compute.v1',state:'idle',owner:null,waiting:0};
const gate = () => { let open; const wait = new Promise(resolve=>{open=resolve;}); return {wait,open}; };
const until = async (check,what) => {
  for (let i=0; !check(); i++) { assert(i<1500,'expected '+what); await new Promise(resolve=>setTimeout(resolve,10)); }
};
// A submission that has to wait listens for the end of its session. That shows it has joined the queue.
function leaver() {
  const stop = new AbortController(), listen = stop.signal.addEventListener.bind(stop.signal);
  let joined = false;
  stop.signal.addEventListener = (...args) => { joined = true; return listen(...args); };
  return {signal:stop.signal,leave:()=>stop.abort(),queued:()=>until(()=>joined,'a place in the queue')};
}
after(async()=>{
  app.mcpClients.delete(serverId);
  app.mcpClientFingerprints.delete(serverId);
  await app.flushWorkbenchLogs();
  if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-rlink-compute-')) {
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
});

test('submission releases at the acknowledgement, before polling; no queue signal means one GPU', async()=>{
  const entered = gate(), finish = gate(), id = 'a'.repeat(32);
  client.callTool = async name => {
    if (name==='kimodo_generate') return queued(id);
    if (name==='kimodo_convert') return queued('b'.repeat(32));
    assert.equal(name,'kimodo_status');
    entered.open(); await finish.wait; return cancelled(id);
  };
  const polling = call('kimodo_generate',{rlinkWait:10});
  try {
    await Promise.race([entered.wait,polling.then(()=>assert.fail('expected a status poll'))]);
    assert.equal((await call('kimodo_convert',{rlinkWait:0})).pending,true);
    const ref = link.admit('motion-reference',ctx);
    assert(!ref.busy);
    try { assert.equal(link.admit('motion-reference',ctx).busy.code,'resource_busy'); }
    finally { ref.release(); }
    const busy = link.admit('asr-shim',ctx,true).busy;
    assert.equal(busy.executed,false);
    assert.equal(busy.holder.group.includes(ctx.session.id),false);
    assert.deepEqual(busy.resourceTypes,['toolbox-gpu']);
    assert.equal((await call('kimodo_generate',{rlinkWait:0})).code,'resource_busy');
  } finally { finish.open(); await polling; }
  link.admit('asr-shim',ctx,true).release();
});

test('GPU queue progress survives receipt updates and yields only an implicit wait', async()=>{
  const id = 'c'.repeat(32), calls = [];
  let stage = 'queued for GPU (3 ahead)';
  client.callTool = async name => { calls.push(name); return {...queued(id),stage}; };
  const result = await call('kimodo_generate');
  assert.equal(result.rlink.reason,'queued');
  assert.deepEqual(result.rlink.queue,{lane:'gpu',ahead:3});
  assert.deepEqual(calls,['kimodo_generate']);
  assert.equal(result.rlink.resume.id,id);
  stage = 'queued for GPU (1 ahead)';
  assert.equal((await call('kimodo_status',{id})).rlink.queue.ahead,1);
  stage = 'queued for GPU (95 ahead) /secret';
  const unknown = await call('kimodo_status',{id});
  assert.equal(unknown.rlink.queue,undefined);
  assert.equal(unknown.rlink.stage,'running');
  client.callTool = async()=>cancelled(id);
  await call('kimodo_cancel',{id});
});

test('a place in the queue of the engine itself is reported and ends the implicit wait too', async()=>{
  const id = 'f'.repeat(32), calls = [];
  let stage = 'queued (3 ahead)';
  client.callTool = async name => { calls.push(name); return {...queued(id),stage}; };
  const result = await call('kimodo_generate');
  assert.deepEqual([result.pending,result.rlink.reason,result.rlink.queue],[true,'queued',{lane:'studio',ahead:3}]);
  assert.deepEqual([result.rlink.stage,calls],['queued',['kimodo_generate']]);
  // The other stages of the engine are passed on, free text and paths are not.
  for (const [said,shown] of [['diffusion 6/10','diffusion 6/10'],['loading Kimodo-SOMA-RP-v1.2 / cpu','loading'],
    ['queued (3 ahead) C:/secret','running'],['reading C:/secret','running']]) {
    stage = said;
    const row = (await call('kimodo_status',{id})).rlink;
    assert.deepEqual([row.stage,row.queue],[shown,undefined],said);
  }
  client.callTool = async()=>cancelled(id);
  await call('kimodo_cancel',{id});
});

test('an unfinished job is listed with the tool that started it', async()=>{
  const ids = ['a1','a2'].map(x=>x.repeat(16)), ends = [cancelled(ids[0]),{ok:true,id:ids[1],state:'failed',stage:'loading',error:'no model'}];
  for (const [i,id] of ids.entries()) {
    client.callTool = async()=>queued(id);
    assert.equal((await call('kimodo_generate',{rlinkWait:0})).rlink.operation,'kimodo_generate');
    client.callTool = async()=>ends[i];
    const last = await call('kimodo_status',{id});
    assert.deepEqual([last.rlink.state,last.rlink.operation],[ends[i].state,'kimodo_generate']);
  }
  const {items} = await link.inspect({action:'list',profile:'motion'},ctx,config);
  assert.deepEqual(ids.map(id=>items.find(r=>r.jobId===id)?.operation),['kimodo_generate','kimodo_generate'],JSON.stringify(items).slice(0,400));
});

test('stopping an in-flight call keeps the submit slot until the RPC actually settles',async()=>{
  const id = 'd'.repeat(32), entered = gate(), finish = gate(), controller = new AbortController();
  client.callTool = async name => {
    if (name==='kimodo_status') return cancelled(id);
    // Only a slot given back too early lets this one through.
    if (name==='kimodo_convert') return queued('e'.repeat(32));
    entered.open(); await finish.wait; return queued(id);
  };
  const rpc = call('kimodo_generate',{}, {...ctx,signal:controller.signal});
  await Promise.race([entered.wait,rpc.then(()=>assert.fail('no submit'))]);
  controller.abort();
  try {
    assert.equal((await rpc).code,'rlink.interrupted');
    const blocked = await call('kimodo_convert',{rlinkWait:0});
    assert.equal(blocked.code,'resource_busy');
    assert.deepEqual(blocked.resourceTypes,['motion-submit']);
  } finally { finish.open(); }
  await call('kimodo_status',{id});
  client.callTool = async()=>{ throw Error('engine disconnected'); };
  await assert.rejects(call('kimodo_generate'), /engine disconnected/);
  link.admit('motion-submit',ctx,true).release();
});

test('submissions of several sessions take turns instead of being refused',async()=>{
  const order = [], open = [];
  client.callTool = async (name,args) => {
    if (name==='kimodo_status') return cancelled(args.id);
    order.push(args.source);
    const held = gate(); open.push(held.open); await held.wait;
    return queued('0'+args.source.repeat(31));
  };
  const submit = (source,signal) => call('kimodo_convert',{source,rlinkWait:0},{...ctx,signal,session:{...ctx.session,id:'session-'+source}});
  const sent = n => until(()=>open.length===n,'submission '+n);
  const a = submit('a'); await sent(1);
  // One after the other: their way to the queue is not equally long.
  const waiting = [leaver(),leaver(),leaver()], results = [];
  for (const [i,source] of ['b','c','d'].entries()) {
    results.push(submit(source,waiting[i].signal));
    results[i].catch(()=>{});
    await waiting[i].queued();
  }
  const [b,c,d] = results;
  assert.deepEqual(order,['a'],'one submission at a time');
  waiting[0].leave();
  await assert.rejects(b);
  open[0](); assert.equal((await a).pending,true);
  await sent(2); open[1](); assert.equal((await c).id,'0'+'c'.repeat(31));
  await sent(3); open[2](); assert.equal((await d).id,'0'+'d'.repeat(31));
  assert.deepEqual(order,['a','c','d'],'in the order of arrival, without the session that left');
});

test('a submission that waited for its turn is checked again before it is sent',async()=>{
  for (const lose of ['disabled','throws']) {
    const held = gate(), entered = gate(), sent = [];
    client.callTool = async (name,args) => {
      if (name==='kimodo_status') return cancelled(args.id);
      sent.push(args.source);
      if (args.source==='e') { entered.open(); await held.wait; }
      return queued('0'+args.source.repeat(31));
    };
    let gone = false;
    const place = leaver(), other = {...ctx,signal:place.signal,session:{...ctx.session,id:'session-waiting'},recheck:async()=>{ if (gone && lose==='throws') throw Error('revoked'); }};
    const first = call('kimodo_convert',{source:'e',rlinkWait:0});
    await Promise.race([entered.wait,first.then(()=>assert.fail('expected the first submission to be held'))]);
    const waiting = call('kimodo_convert',{source:'f',rlinkWait:0},other).catch(error=>error);
    await place.queued();
    gone = true;
    if (lose==='disabled') { config.toolbox.disabled.push(serverId,'kimodo'); save(); }
    held.open(); await first;
    const result = await waiting;
    if (lose==='disabled') { config.toolbox.disabled.length = 0; save(); assert.match(result.error,/Nothing was sent/); }
    else assert.equal(result.message,'revoked');
    assert.deepEqual(sent,['e'],lose);
    link.admit('motion-submit',ctx).release();
  }
});

test('a waiting session polls briefly and leaves the pause to the host',async()=>{
  const id = '7'.repeat(32), waits = [];
  client.callTool = async (name,args) => {
    if (name!=='kimodo_status') return queued(id);
    waits.push(args.wait);
    return waits.length<3 ? queued(id) : cancelled(id);
  };
  await call('kimodo_convert',{rlinkWait:20});
  assert.deepEqual(waits,[0,0,0]);
});

test('a request the engine turned down leaves no job to look for',async()=>{
  const tool = {name:'motion_compose',inputSchema:{properties:{idempotencyKey:{},expectedSources:{}}}};
  client.tools.push(tool);
  client.callTool = async () => ({ok:false,code:'motion.refused',executed:false,error:'poses[1]: Unknown field role.'});
  const refused = await call('motion_compose',{clips:[]});
  assert.equal(refused.error,'poses[1]: Unknown field role.');
  assert.match(refused.hint,/Nothing was submitted/);
  assert.equal(refused.rlink,undefined);
  // Any other failure leaves the outcome open.
  client.callTool = async () => ({ok:false,text:'no details'});
  assert.equal((await call('motion_compose',{clips:[1]})).rlink.state,'unknown');
  client.tools.splice(client.tools.indexOf(tool),1);
});

for (const how of ['revoked','throws']) test('a request the engine turned down stays closed when the grant goes at that moment: '+how,async()=>{
  const tool = {name:'motion_compose',inputSchema:{properties:{idempotencyKey:{},expectedSources:{}}}};
  const states = async () => (await link.inspect({action:'list',profile:'motion'},ctx,config)).items.map(i=>i.state);
  const count = (list,state) => list.filter(s=>s===state).length;
  const before = await states(), session = {...ctx.session};
  let answered = false;
  client.tools.push(tool);
  client.callTool = async () => { answered = true; return {ok:false,code:'motion.refused',executed:false,error:'poses[1]: Unknown field role.'}; };
  try {
    const result = await call('motion_compose',{clips:[how]},{...ctx,session,recheck:async()=>{
      if (!answered) return;
      if (how==='throws') throw Error('grant gone');
      session.mcpServers = [];
    }}).catch(error=>({error:error.message}));
    assert.match(result.error,how==='throws'?/grant gone/:/Nothing was submitted/);
    const now = await states();
    assert.equal(count(now,'submitting'),count(before,'submitting'));
    assert.equal(count(now,'not_submitted'),count(before,'not_submitted')+1);
  } finally { client.tools.splice(client.tools.indexOf(tool),1); }
});

test('a late capability report upgrades only this connection; a legacy recheck stays within its grant',async()=>{
  const first = '1'.repeat(32), second = '2'.repeat(32), calls = [];
  let compute;
  client.callTool = async (name,args) => {
    calls.push([name,args]);
    if (name==='kimodo_info') return {ok:true,compute};
    if (name==='kimodo_status') return cancelled(args.id);
    return queued(calls.length===1 ? first : second);
  };
  await call('kimodo_generate',{rlinkWait:0});
  for (const context of [{...ctx,session:{...ctx.session,id:'other'}},{...ctx,workingDir:root},{...ctx,restricted:true}]) {
    assert.equal((await call('kimodo_generate',{rlinkWait:0},context)).code,'resource_busy');
  }
  assert.equal((await call('kimodo_generate',{rlinkWait:0},{...ctx,canPoll:()=>false})).code,'resource_busy');
  assert.equal(calls.length,1,'no cross-session or unauthorized job probe');
  assert.equal((await call('kimodo_generate',{rlinkWait:0})).id,second);
  assert.deepEqual(calls[1],['kimodo_status',{id:first,wait:0}]);
  assert.equal(calls.length,3,'exactly one status check followed by one new submit');
  compute = idle;
  await call('kimodo_info');
  link.admit('asr-shim',ctx,true,link.computeSnapshot(idle)).release();
  assert.equal(link.admit('asr-shim',ctx,true).busy.code,'resource_busy');
  // An answer without a word about the card changes nothing.
  compute = undefined;
  await call('kimodo_info');
  link.admit('asr-shim',ctx,true,link.computeSnapshot(idle)).release();
  compute = {schema:'ruyi.compute.v1',state:'unavailable'};
  await call('kimodo_info');
  assert.equal(link.admit('asr-shim',ctx,true,link.computeSnapshot(idle)).busy.code,'resource_busy');
  await call('kimodo_status',{id:second});
});

test('the verified shim and engine can delegate to v1 together; missing evidence and a full device queue fail closed',async t=>{
  const entered = gate(), finish = gate(), id = 'e'.repeat(32);
  let posts = 0, health = idle, compute = idle;
  const fake = await startFakeProvider({models:false,handler(){throw Error('unexpected model request');},
    fallback(req,res) {
      req.resume();
      req.on('end',async()=>{ posts++; entered.open(); await finish.wait; res.end(JSON.stringify({text:'ok'})); });
    }});
  t.after(()=>fake.close());
  const provider = {id:'toolbox-asr-shim',type:'openai-compat',label:'Fixture ASR',baseUrl:fake.url+'/v1',
    apiKey:'',model:'qwen3-asr-0.6b',models:[{id:'qwen3-asr-0.6b',caps:['asr']}]};
  config.providers = [provider]; save();
  app.ToolboxHooks.ensureForProvider = async()=>{};
  app.ToolboxHooks.statusView = ()=>({components:[{id:'asr-shim',kind:'service',enabled:true,state:'running',port:fake.port,provides:['asr']}]});
  app.ToolboxHooks.healthForProvider = async()=>({running:true,body:{compute:health}});
  app.toolboxServices.set('asr-shim',{state:'running',owned:true,child:{exitCode:null},port:fake.port});   // a recording goes only to a component that runs
  const transcribe = () => app.transcribeAudioViaProvider(provider,provider.model,
    {audio:Buffer.from('test'),contentType:'audio/wav',filename:'f.wav'});
  const sent = [];
  client.callTool = async name => {
    if (name==='kimodo_info') return {ok:true,compute};
    if (name==='kimodo_status') return cancelled(id);
    sent.push(name); return queued(id);
  };
  compute = {...idle,state:'busy',owner:'editor',waiting:63};
  await call('kimodo_info');
  assert.equal((await call('kimodo_generate')).queueAhead,64);
  assert.equal(sent.length,0);
  assert.equal((await call('kimodo_generate',{device:'cpu'})).queueAhead,64,'legacy clients might ignore CPU selection');
  const generate = client.tools.find(tool=>tool.name==='kimodo_generate');
  generate.inputSchema = {properties:{device:{enum:['cpu','cuda']}}};
  assert.equal((await call('kimodo_generate',{device:'cpu',rlinkWait:0})).pending,true);
  delete generate.inputSchema;
  compute = idle; await call('kimodo_info');
  assert.equal((await call('kimodo_generate',{rlinkWait:0})).pending,true);
  health = {...idle,waiting:-1};
  assert.equal((await transcribe()).busy.code,'resource_busy');
  health = idle;
  const voice = transcribe();
  try {
    await Promise.race([entered.wait,voice.then(()=>assert.fail('ASR did not run'))]);
    assert.deepEqual((await transcribe()).busy.resourceTypes,['asr-shim']);
    assert.equal(posts,1);
  } finally { finish.open(); }
  assert.equal((await voice).text,'ok');
  await call('kimodo_status',{id});
  assert.equal((await transcribe()).text,'ok');
});
