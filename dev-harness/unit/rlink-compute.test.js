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
  RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: registry, RUYI_HYPERLINK:'1'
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
  'mcpClientFingerprints','transcribeAudioViaProvider','ToolboxHooks','flushWorkbenchLogs']);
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

test('stopping an in-flight call keeps the submit slot until the RPC actually settles',async()=>{
  const id = 'd'.repeat(32), entered = gate(), finish = gate(), controller = new AbortController();
  client.callTool = async name => {
    if (name==='kimodo_status') return cancelled(id);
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
