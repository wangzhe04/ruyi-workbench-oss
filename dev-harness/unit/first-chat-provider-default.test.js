'use strict';
// Actual generated config HTTP handler/config writer/session store, with inert
// Readable requests instead of a listener. No fake selection/authority hooks.
const {test,after}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),p=require('node:path'),os=require('node:os'),{Readable}=require('node:stream'),{createRequire}=require('node:module');
const TEMP_BASE=p.resolve(os.tmpdir());
const REPO=process.env.RUYI_REVIEW_REPO||p.resolve(__dirname,'../..'),req=createRequire(p.join(REPO,'package.json')),cp=require('node:child_process'),net=require('node:net');let processAttempts=0,listenerAttempts=0;const originals=new Map();for(const key of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork']){originals.set(key,cp[key]);cp[key]=()=>{processAttempts++;throw Error('No process in first-provider API tests');};}const listen=net.Server.prototype.listen;net.Server.prototype.listen=()=>{listenerAttempts++;throw Error('No listener in first-provider API tests');};// This test file runs in its own Node test worker. Keep launch/listen guards
// installed through worker termination so late optional discovery cannot escape.
after(()=>{console.log('FIRST-PROVIDER-UNIT-DIAG '+JSON.stringify({blockedChildProcessAttempts:processAttempts,blockedListenerAttempts:listenerAttempts,actualChildProcessesIssuedByGuards:0,actualListenersIssuedByGuards:0}));a.equal(listenerAttempts,0);});
const provider=(id='first',extra={})=>({id,type:'openai-compat',label:id,baseUrl:'http://127.0.0.1:9/v1',apiKey:'',model:'fixture-model',models:[{id:'fixture-model'}],...extra});
function fixture(t,extra={}){const previousEnv={...process.env},root=fs.mkdtempSync(p.join(TEMP_BASE,'ruyi-first-provider-unit-')),data=p.join(root,'data');let app;t.after(async()=>{const errors=[];try{try{if(app)await app.flushWorkbenchLogs();}catch(error){errors.push(error);}try{a.equal(p.dirname(root),TEMP_BASE);a(p.basename(root).startsWith('ruyi-first-provider-unit-'));fs.rmSync(root,{recursive:true,force:true});}catch(error){errors.push(error);}}finally{for(const key of Object.keys(process.env))if(!Object.hasOwn(previousEnv,key))delete process.env[key];Object.assign(process.env,previousEnv);}if(errors.length)throw new AggregateError(errors,'first-provider fixture cleanup failed',{cause:errors[0]});});Object.assign(process.env,req('./dev-harness/lib/release-checks.js').releaseEnvironment(p.join(root,'home'),data));fs.mkdirSync(data,{recursive:true});const file=p.join(data,'config.json');fs.writeFileSync(file,JSON.stringify({configSchema:14,configExplicitKeysV1:[],providers:[],lastUsedEngineRoute:null,privacyModeV1:'off',privacyTechnicalV1:false,privacyRulesV1:[],privacyPolicyRecoveryRequiredV1:false,credentialEncryptionV1:false,workDataEncryptionV1:false,stewardEnabledV1:false,schedulerEnabledV1:false,autoImportClaudeCodeMcp:false,autoImportKimiCodeMcp:false,includeWorkbenchMcp:false,enableMcpDropIn:false,desktopMcp:{enabled:false,autodetect:false},...extra}));app=req('./dev-harness/lib/server-internals.js').loadServerInternals(['ConfigPatchHooks','ProviderConnection','handleApi','RUNTIME','readConfig','mutateConfig','createSession','loadSession','saveSession','flushWorkbenchLogs']);app.RUNTIME.token='first-provider-unit-token';
 const invoke=async(body,token=app.RUNTIME.token)=>{const r=Readable.from([Buffer.from(JSON.stringify(body))]);Object.assign(r,{method:'POST',url:'/api/config',headers:{host:'127.0.0.1','x-wcw-token':token},socket:{remoteAddress:'127.0.0.1'}});let status,value;const res={writeHead:s=>{status=s;},end:b=>{value=JSON.parse(b);}};await app.handleApi(r,res,'/api/config');return{status,body:value};};return{app,file,invoke,disk:()=>app.readConfig(),rawDisk:()=>JSON.parse(fs.readFileSync(file,'utf8'))};}
const intent=providers=>({providers,selectFirstChatProvider:true});
test('steward backup settings survive a UI config patch without switching chat or steward providers', async t => {
  const f = fixture(t, { providers: [provider('main'), provider('alt'), provider('extra')], stewardProviderId: 'main', activeProvider: 'extra' });
  // Same partial save as the Add / Move / Remove actions in steward-settings-kept.test.js.
  const rows = [{ providerId: 'alt', model: '' }, { providerId: 'extra', model: '' }, { providerId: 'alt', model: 'b' }];
  a.deepEqual((await f.disk()).stewardFallbacksV1, []);
  for (const list of [rows, [rows[1], rows[0], rows[2]], rows.slice(1), []]) {
    const saved = await f.invoke({ stewardFallbacksV1: list });
    a.equal(saved.status, 200);
    a.deepEqual(saved.body.config.stewardFallbacksV1, list);
    a.deepEqual(f.rawDisk().stewardFallbacksV1, list);
    const disk = await f.disk();
    a.equal(disk.stewardProviderId, 'main');
    a.equal(disk.activeProvider, 'extra');
  }
});
test('steward backup config patches retain only eight unique provider and model pairs', async t => {
  const f = fixture(t, { providers: [provider('alt')] });
  const rows = Array.from({ length: 9 }, (_, i) => ({ providerId: 'alt', model: 'm' + i }));
  const saved = await f.invoke({ stewardFallbacksV1: [
    null, {}, { providerId: '  ' }, { providerId: ' alt ', model: ' m0 ', baseUrl: 'ignored' }, ...rows,
  ] });
  a.equal(saved.status, 200);
  a.deepEqual(saved.body.config.stewardFallbacksV1, rows.slice(0, 8));
  a.deepEqual(f.rawDisk().stewardFallbacksV1, rows.slice(0, 8));
});
test('two first-service saves append once under the config lock and preserve speech services', async t => {
  const speech = provider('speech', { models: [{ id: 'asr', caps: ['asr'] }], model: 'asr' });
  const f = fixture(t, { providers: [speech] });
  const add = id => f.app.ConfigPatchHooks.applyConfigPatch({ providers: [provider(id)], addFirstProvider: true, activeProvider: id });
  const results = await Promise.allSettled([add('one'), add('two')]);
  const winner = results.findIndex(row => row.status === 'fulfilled');
  a.notEqual(winner, -1);
  const refused = results[1 - winner].reason;
  a.equal(refused?.statusCode, 409);
  a.equal(refused?.apiCode, 'config.conflict');
  const disk = await f.disk();
  a.equal(disk.activeProvider, ['one', 'two'][winner]);
  a.deepEqual(disk.providers.map(p => p.id), ['speech', disk.activeProvider]);
  a.equal(Object.hasOwn(f.rawDisk(), 'addFirstProvider'), false);
});
test('preview imports only conversation connections and assignments without moving tasks, prompts or permissions', async t => {
  const f = fixture(t, { useClaudeCode: false, providers: [], permissionMode: 'default' });
  const { importsFrom } = req('./dev-harness/preview-provider-import.cjs');
  const codec = f.app.ProviderConnection;
  const ignored = [provider('toolbox-helper'), provider('disabled', { enabled: false }),
    provider('voice', { models: [{ id: 'voice-only', caps: ['asr-stream'] }] })];
  a.equal(importsFrom({ providers: ignored }, codec.join), null);
  const source = codec.split({ providers: [
    provider('claude', { apiStyle: 'anthropic', systemPrompt: 'do-not-copy', anthropicAuth: 'x-api-key' }),
    provider('plan', { apiStyle: 'responses', apiKey: 'test-only-secret',
      connection: { auth: 'header', authHeader: 'X-Service-Key', exact: true,
        query: [{ name: 'account', value: 'private-test-only', plain: false }] } }),
    provider('chat', { apiStyle: 'chat' }), ...ignored,
  ], activeProvider: 'chat', permissionMode: 'allow', schedulerEnabledV1: true, externalMcpServers: [{ name: 'not-a-provider' }],
  stewardThreadModels: { strong: { providerId: 'claude', model: 'fixture-model' } },
  stewardFallbacksV1: [{ providerId: 'disabled' }, { providerId: 'chat', model: '', key: 'do-not-copy' }] });
  const before = JSON.stringify(source), patch = importsFrom(source, codec.join);
  a.equal(JSON.stringify(source), before);
  a.doesNotMatch(JSON.stringify(patch), /do-not-copy|permissionMode|schedulerEnabledV1|externalMcpServers/);
  a.deepEqual(patch.providers.map(p=>p.id), ['claude','plan','chat']);
  const result = await f.invoke(patch);
  a.equal(result.status, 200);
  a.doesNotMatch(JSON.stringify(result.body), /test-only-secret|private-test-only/);
  const saved = await f.disk();
  a.equal(saved.activeProvider, 'chat');
  a.equal(saved.stewardProviderId, 'plan');
  a.equal(saved.stewardThreadModels.strong.providerId, 'claude');
  a.deepEqual(saved.stewardFallbacksV1, [{ providerId: 'chat', model: '' }]);
  a.equal(saved.providers[1].connection.query[0].value, 'private-test-only');
  a.equal(saved.providers[1].apiKey, 'test-only-secret');
  a.equal(saved.permissionMode, 'default');
  await a.rejects(f.invoke(patch), { statusCode: 409, code: 'config.conflict' });
});
test('a one-time provider import cannot replace services or change the steward after a concurrent save', async t => {
  const f = fixture(t, { useClaudeCode: false, providers: [] });
  const install = name => f.app.ConfigPatchHooks.applyConfigPatch({
    requireEmptyProviders: true, stewardProviderId: name, activeProvider: name,
    providers: [provider(name, { apiStyle: 'responses' }), provider(name + '-msg', { apiStyle: 'anthropic' })],
  });
  const results = await Promise.allSettled([install('one'), install('two')]);
  const won = results[0].status === 'fulfilled' ? 'one' : 'two';
  a.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  a.equal(results.find(r => r.status === 'rejected').reason.statusCode, 409);
  const cfg = await f.disk();
  a.deepEqual(cfg.providers.map(p => p.id), [won, won + '-msg']);
  a.equal(cfg.stewardProviderId, won);
  a.equal(cfg.activeProvider, won);
  a.equal(Object.hasOwn(f.rawDisk(), 'requireEmptyProviders'), false);
});
test('a speech component that put itself into the list does not stand in the way of a one-time import, and stays', async t => {
  const speech = provider('toolbox-asr-shim', { models: [{ id: 'voice', caps: ['asr'] }], model: 'voice' });
  const f = fixture(t, { useClaudeCode: false, providers: [speech] });
  const install = name => f.app.ConfigPatchHooks.applyConfigPatch({ requireEmptyProviders: true, activeProvider: name, providers: [provider(name)] });
  await install('one'); a.deepEqual((await f.disk()).providers.map(p => p.id).sort(), ['one', 'toolbox-asr-shim']);
  await a.rejects(install('two'), { statusCode: 409, code: 'config.conflict' }); a.deepEqual((await f.disk()).providers.map(p => p.id).sort(), ['one', 'toolbox-asr-shim']);
});
test('a malformed first-service request cannot turn into a replacement list or reuse a speech id', async t => {
  const speech = provider('speech', { models: [{ id: 'asr', caps: ['asr'] }], model: 'asr' });
  const f = fixture(t, { providers: [speech] });
  await f.disk();
  const before = fs.readFileSync(f.file);
  for (const [flag, entry] of [['true', provider()], [true, null], [true, provider(' speech ')], [true, provider('toolbox-owned')]]) {
    await a.rejects(f.app.ConfigPatchHooks.applyConfigPatch({ providers: [entry], addFirstProvider: flag }),
      { statusCode: 400, apiCode: 'config.first_provider_intent_invalid' });
    a(fs.readFileSync(f.file).equals(before));
  }
});
test('a first connection sets the default when no model is selected', async t => {
  const f = fixture(t, { useClaudeCode: false });
  const result = await f.invoke({ ...intent([provider()]), addFirstProvider: true });
  a.equal(result.status, 200);
  selected(await f.disk(), 'first');
});
test('connecting keeps a default chosen in a second window during the test', async t => {
  const f = fixture(t, { useClaudeCode: false });
  await f.invoke({ activeProvider: 'claude-cli' });
  const before = await f.disk();
  a.equal(before.activeProvider, 'claude-cli');
  a.equal((await f.invoke({ ...intent([provider()]), addFirstProvider: true })).status, 200);
  const after = await f.disk();
  a.equal(after.activeProvider, before.activeProvider);
  a.deepEqual(after.lastUsedEngineRoute, before.lastUsedEngineRoute);
  a.equal(after.providers[0].id, 'first');
});
function selected(c,id,model='fixture-model'){a.equal(c.activeProvider,id);a.deepEqual(c.lastUsedEngineRoute,{engine:'openai',providerId:id,model});a.equal(Object.hasOwn(c,'selectFirstChatProvider'),false);}
for(const mode of ['last','global'])test('first unique authless chat service becomes main engine under '+mode+' without changing the mode',async t=>{const f=fixture(t,{newThreadEngine:mode});const r=await f.invoke(intent([provider()]));a.equal(r.status,200);selected(r.body.config,'first');const disk=(await f.disk());selected(disk,'first');a.equal(disk.newThreadEngine,mode);const session=await f.app.createSession({title:'first provider check'});a.deepEqual(session.engineRoute,{engine:'openai',providerId:'first',model:'fixture-model'});});
test('request metadata is opt-in, strictly typed, authenticated and never persisted',async t=>{const f=fixture(t);await f.app.readConfig();const before=fs.readFileSync(f.file);const denied=await f.invoke(intent([provider()]),'wrong-token');a.equal(denied.status,403);a(fs.readFileSync(f.file).equals(before));for(const value of ['true',1,null,{},[]]){const r=await f.invoke({providers:[provider()],selectFirstChatProvider:value});a.equal(r.status,400);a.equal(r.body.error.code,'config.first_provider_intent_invalid');a(fs.readFileSync(f.file).equals(before));}const missing=await f.invoke({selectFirstChatProvider:true});a.equal(missing.status,400);a(fs.readFileSync(f.file).equals(before));const plain=await f.invoke({providers:[provider()]});a.equal(plain.status,200);a.equal((await f.disk()).activeProvider,'');a.equal((await f.disk()).lastUsedEngineRoute,null);a.equal(Object.hasOwn((await f.disk()),'selectFirstChatProvider'),false);a.equal(Object.hasOwn(f.rawDisk(),'selectFirstChatProvider'),false);});
for(const capture of [false,true])test('internal config writer capture='+capture+' cannot acquire first-provider intent from a body flag',async t=>{const f=fixture(t);await f.app.ConfigPatchHooks.applyConfigPatch(intent([provider()]),{capture});a.equal((await f.disk()).activeProvider,'');a.equal(Object.hasOwn((await f.disk()),'selectFirstChatProvider'),false);});
for(const [name,extra]of [['explicit CLI',{activeProvider:'',agentCliType:'claude',configExplicitKeysV1:['activeProvider']}],['explicit model',{model:'chosen',configExplicitKeysV1:['model']}],['last CLI',{lastUsedEngineRoute:{engine:'agent',agentCliType:'claude',model:'chosen'}}],['last provider',{lastUsedEngineRoute:{engine:'openai',providerId:'previous',model:'previous-model'}}],['existing main provider',{activeProvider:'previous',providers:[provider('previous')]}],['existing chat provider',{providers:[provider('previous')]}]])test(name+' survives first-provider metadata without a main-engine rewrite',async t=>{const f=fixture(t,extra);const before=await f.app.readConfig();const incoming=name==='existing chat provider'?[provider()]:[...(before.providers||[]),provider()];a.equal(incoming.filter(p=>p.id==='first').length,1);const r=await f.invoke(intent(incoming));a.equal(r.status,200);const after=(await f.disk());a.equal(after.activeProvider,before.activeProvider);a.deepEqual(after.lastUsedEngineRoute,before.lastUsedEngineRoute);});
for(const [name,providers]of [['two candidates',[provider('one'),provider('two')]],['speech only',[provider('speech',{models:[{id:'speech',caps:['asr']}],model:'speech'})]],['toolbox only',[provider('toolbox-only')]],['unusable URL',[provider('bad',{baseUrl:''})]],['invalid identity',[{baseUrl:'http://127.0.0.1:9/v1'}]]])test(name+' does not cause arbitrary engine selection',async t=>{const f=fixture(t);a.equal((await f.invoke(intent(providers))).status,200);a.equal((await f.disk()).activeProvider,'');a.equal((await f.disk()).lastUsedEngineRoute,null);});
test('route model semantics and authless local service stay production-defined',async t=>{const f=fixture(t);const r=await f.invoke(intent([provider('local',{model:'',models:[{id:'list-model'}],apiKey:''})]));a.equal(r.status,200);selected((await f.disk()),'local','');a.equal((await f.disk()).providers[0].apiKey,'');const s=await f.app.createSession({title:'route fallback model'});a.deepEqual(s.engineRoute,{engine:'openai',providerId:'local',model:''});});
test('selecting a first service never rewrites existing empty or nonempty CLI session routes',async t=>{const f=fixture(t);const one=await f.app.createSession({title:'empty CLI',engineRoute:{engine:'agent',agentCliType:'claude',model:'kept'}}),two=await f.app.createSession({title:'prior CLI',engineRoute:{engine:'agent',agentCliType:'claude',model:'kept'},messages:[{role:'user',content:'retained original message'}]});await f.app.saveSession(two);a.equal((await f.app.loadSession(two.id)).messages.length,1);const before=[await f.app.loadSession(one.id),await f.app.loadSession(two.id)];a.equal((await f.invoke(intent([provider()]))).status,200);for(let i=0;i<before.length;i++)a.deepEqual(await f.app.loadSession(before[i].id),before[i]);});
for(const sameValue of [true,false])for(const selectionFirst of [true,false])test('same real config writer preserves '+(sameValue?'same-value CLI':'changed model')+' choice queued '+(selectionFirst?'before':'after')+' first-provider save',async t=>{const f=fixture(t);let enter,release;const entered=new Promise(r=>{enter=r;}),gate=new Promise(r=>{release=r;});const blocker=f.app.mutateConfig(async()=>{enter();await gate;return{abort:'test queue barrier'};});await entered;const model=sameValue?'':'explicit-writer-choice';const pick=()=>f.app.ConfigPatchHooks.applyConfigPatch(sameValue?{activeProvider:''}:{activeProvider:'',agentCliType:'claude',model}),add=()=>f.app.ConfigPatchHooks.applyConfigPatch({providers:[provider()]},{selectFirstChatProvider:true});const pending=selectionFirst?[pick(),add()]:[add(),pick()];release();await blocker;await Promise.all(pending);const c=await f.disk();a.equal(c.activeProvider,selectionFirst?'':'claude-cli','a choice that changes something is written by its name');a.equal(c.model,model);a.deepEqual(c.lastUsedEngineRoute,{engine:'agent',agentCliType:'claude',model});a.equal(c.providers[0].id,'first');});

test('explicit false first-provider intent saves one service without selecting the main engine',async t=>{const f=fixture(t);const r=await f.invoke({providers:[provider()],selectFirstChatProvider:false});a.equal(r.status,200);const c=await f.disk();a.equal(c.providers.length,1);a.equal(c.providers[0].id,'first');a.equal(c.activeProvider,'');a.equal(c.lastUsedEngineRoute,null);a.equal(Object.hasOwn(f.rawDisk(),'selectFirstChatProvider'),false);});
