'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {EventEmitter}=require('node:events'),{Readable}=require('node:stream');
const REPO=process.env.RUYI_INTERNAL_REPO||path.resolve(__dirname,'../..'),DRAFT=process.env.RUYI_INTERNAL_DRAFT||path.join(REPO,'ruyi-workbench/app/src');
const {functionBlock,bracedBlock,constBlock}=require(path.join(REPO,'dev-harness/lib/source-slice'));
const read=file=>fs.readFileSync(fs.existsSync(path.join(DRAFT,file))?path.join(DRAFT,file):path.join(REPO,'dev-harness/lib',file),'utf8'),original=file=>fs.readFileSync(path.join(REPO,'ruyi-workbench/app/src',file),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value)),deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
function child(){return Object.assign(new EventEmitter(),{exitCode:null,signalCode:null});}
function fixture(extra={}){
 const state={calls:[],events:[],config:{toolLoadingMode:'full',questionTimeoutMs:3000,permissionMode:'auto'},session:{id:'sid',cwd:'C:/workspace',turnSeq:9},timers:[],mutations:[]};
 const children=new Map(),settlers=new Map(),runs=new Map(),owner={cancelRequested:false};settlers.set('sid',owner);
 const context={InternalMcpHooks:{},CliBusinessHooks:{},MigrationHooks:{},MAX_BODY_BYTES:128*1024*1024,require,Buffer,TextDecoder,AbortController,console,crypto,path,process:{execPath:process.execPath,env:{}},activeChildren:children,turnSettlers:settlers,activeAgentRuns:runs,AGENT_RUN_TERMINAL:new Set(['succeeded','failed','cancelled']),
  safeSessionId:value=>/^[A-Za-z0-9_-]{1,64}$/.test(String(value))?String(value):'',commandForSelfMcp:()=>({command:process.execPath,args:['server.js','mcp']}),dataRoot:()=> 'C:/base',paths:{data:'C:/base',config:'C:/base/config.json'},RUNTIME:{port:45678},RUYI_MCP_SERVER_ID:'ruyi',VERSION:'unit',RUYI_MCP_CLI_TOOL_PREFIX:'mcp__ruyi__',DESKTOP_MCP_SERVER_ID:'desktop',TOOL_PACK_DESCRIPTIONS:{core:'core',files:'files'},
  TURN_FILE_COMMAND_TOOLS:new Set(),MCP_TOOLS:['file_read','todo_write','mission_update','request_user_input','permission_prompt','orchestrate_agents','wait_agents','agent_result','workbench_memory_read','mcp_resource','steward_status'].map(name=>({name})),
  ThreadWorkspace:{
    membership(session,cwd) { state.workspaceLookup = {session,cwd}; return state.workspaceMember || null; },
    fileReceipts(member) { return member?.files || null; },
  },
  PrivacyGateway:{assertSupported:()=>{if(state.config.privacy)throw Object.assign(Error('PRIVATE'),{code:'privacy.engine_not_supported'});},assertPolicyAvailable:()=>{},enabled:cfg=>!!cfg.privacy},readConfig:async()=>{if(state.onConfig)await state.onConfig();return state.config;},
  requestIsLoopback:req=>req.local!==false,json:(value,status=200)=>({body:JSON.stringify(value),status}),send:(res,payload)=>{res.status=payload.status;res.raw=payload.body;res.writableEnded=true;},
  nativeToolAvailableInContext:()=>true,isStewardToolName:name=>String(name).startsWith('steward_'),observationRecallEnabled:()=>true,toolPackForName:()=> 'files',
  VisualPipeline:{modelImageParts:async uris=>uris.map(url=>({type:'image_url',image_url:{url}})),extractToolImages:result=>result.images||[],stripToolImageFields:result=>({...result,images:'[image attached in MCP content]'})},truncateToolResult:(name,text)=>name==='file_read'||name==='request_user_input'&&text.length>60000?'TRUNCATED':text,modelToolView:(_name,value)=>value,permissionExemptCategories:()=>({}),permissionCardFacts:()=>({}), permissionOwnFolder: () => false,maskProviders:()=>({masked:true}),
  setInterval:fn=>{const timer={fn,unref(){},cleared:false};state.timers.push(timer);return timer;},clearInterval:timer=>{timer.cleared=true;},
  normalizeTodoItems:items=>items||[],keepTodos:(session,items)=>{session.todos=items;return{items};},loadSession:async()=>state.session,mutateSession:async(sid,work)=>{if(state.beforeMutate)await state.beforeMutate();const out=await work(state.session);state.mutations.push(sid);return{session:state.session,ok:true,value:out};},
  makeId:prefix=>prefix+'_one',nowIso:()=> '2026-10-24',MISSION_MAX_TEXT:1000,applyMissionUpdate:(mission,body,trusted)=>{state.trusted=trusted;return{...mission,...body};},maybeFinalizeMission:async()=>{},bumpMissionChangeSeq:async()=>1,
  requestUserQuestion:async(sid,id,questions,onEvent)=>{state.question={sid,id,questions};onEvent({type:'question'});return{ok:true,answers:{one:'two'},content:'answer'};},
  turnWasSpoken:()=>false,inWorkFolder:(folder,work)=>work(),CLI_WRITE_TOOLS:['Write','Edit','MultiEdit','NotebookEdit'],cliWriteTarget:async()=>({}),liveSessionPermissionMode:()=>null,threadPermissionModeNow:(session,config)=>context.resolvePermissionMode({session,config}),helperLaunch:(session,config,mode)=>({config,permModeOverride:mode}),configAtCall:async config=>config,applySessionPermissionModeOverride:session=>session,applySessionDesktopToolsOverride:session=>session,threadConsentMark:()=>'run:0',cliCommandAllowed:()=>{},cliBehindThread:()=>false,cliEngineMode:reg=>reg.permissionMode,CLAUDE_COMMAND_TOOLS:['Bash'],toolDisabledByPolicy:()=>false,blockedSinceAsked:()=>false,stewardPaidSubmissionReason:(name,args)=>state.paid?.(name,args)?'paid_generation':'',sessionDesktopToolsOf:()=>null,bridgedReadPathGate:async()=>null,CLI_TOOL_TIER:{Read:'read'},nativeToolTier:()=> 'exec',resolvePermissionMode:()=> 'auto',nativeToolGate:()=> 'allow',toolIsRevertible:()=>false,consumeGrant:()=>null,
  logEvent:()=>{},driverAutoSessions:new Set(),permissionWaitMs:()=>3000,pendingPermissions:new Map(),registerIntervention:()=>{},
  EventStreamHooks:{markAgentEnvelopeDelivered:(session,id)=>{session.delivered=id;}},resolveWaitAgentsMs:value=>value||1000,waitForAgentRunResults:async(sid,ids,ms,signal,heartbeat)=>{heartbeat();return{ok:true,runIds:ids};},settleWaitEnvelopes:(session,out)=>{session.settled=out.runIds;},agentRunResultSlice:async args=>({ok:true,live:false,runStatus:'succeeded',runId:args.runId}),
  ...extra};
 const tool=extra.toolCall||(async(name,args,ctx)=>{state.calls.push({name,args,ctx});state.ctx=ctx;if(state.onCall)return state.onCall(name,args,ctx);return{ok:true,name,args};});context.toolCall=tool;
 context.cliTodoService=undefined;
 vm.createContext(context);
 const runtime=read('04-permission-runtime.js');
 vm.runInContext(constBlock(runtime,'PermissionWaitHooks')+'\n'+functionBlock(runtime,'assertSessionExecutionOwner'),context);
 vm.runInContext(read('13ae-cli-business-services.js'),context);
 const relay=vm.runInContext(read('13af-internal-mcp-relay.js')+'\nInternalMcpRelay;',context);context.InternalMcpRelay=relay;
 const acquire=()=>{const grant=relay.create({session:state.session,executionOwner:owner,config:state.config,packs:['files']}),reg={child:child(),kind:'claude',state:'running',exited:false,session:state.session,executionOwner:owner,onEvent:event=>state.events.push(event)};children.set('sid',reg);relay.bind(grant,reg,owner);return{grant,reg,token:grant.definition.env.RUYI_INTERNAL_MCP_CAP};};
 const request=async(token,message,headers={},stream)=>{const req=Readable.from(stream||[Buffer.from(JSON.stringify(message))]);req.method='POST';req.headers={'x-ruyi-internal-mcp-cap':token,...headers};const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,headersSent:false,frames:[],writeHead(status){this.status=status;this.headersSent=true;},write(text){this.frames.push(JSON.parse(text));return true;},end(){this.writableEnded=true;}});await relay.handle(req,res,'/api/mcp/internal/request');return res;};
 return{state,context,children,settlers,runs,owner,relay,acquire,request};
}
const rpc=(name,args={},id=1)=>({jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}}),last=res=>res.frames.at(-1);
function permissionEntry(pending,registry,id,yieldTurn){
 return waitForFixtureRegistration(pending,()=>registry.get(id),'permission prompt',yieldTurn);
}
async function waitForFixtureRegistration(pending,readEntry,label,yieldTurn=()=>new Promise(resolve=>setImmediate(resolve))){
 let outcome='pending',failure;
 Promise.resolve(pending).then(()=>{outcome='fulfilled';},error=>{outcome='rejected';failure=error;});
 // Observe the exact operation's rejection before trusting a readiness row.
 // The original fixture's immediate readConfig/registration needs one turn;
 // a missing hook or early return must fail, never spin until an absent timer.
 for(let turn=0;turn<16;turn++){
  await Promise.resolve();
  if(outcome==='rejected')throw failure;
  if(outcome==='fulfilled')throw Error(label+' settled before registration');
  const entry=readEntry();if(entry)return entry;
  await yieldTurn();
 }
 throw Error(label+' registration did not settle in the fixture turn bound');
}

test('capability requires exact registered main execution; plain API tokens and caller SID grant no authority',async()=>{
 const f=fixture(),g=f.acquire();assert.equal(g.grant.definition.env.WCW_TOKEN,'');assert.equal(g.grant.definition.env.RUYI_HOME,'C:/base');
 assert.equal((await f.request('a'.repeat(32),rpc('file_read'),{'x-wcw-token':'a'.repeat(32)})).status,403);
 f.state.workspaceMember={files:{}};
 const out=await f.request(g.token,rpc('file_read',{sessionId:'victim',turnSeq:999}));assert.equal(out.status,200);assert.equal(f.state.ctx.session,f.state.session);assert.equal(f.state.ctx.sessionId,'sid');assert.equal(f.state.ctx.turnSeq,9);assert.equal(f.state.ctx.mainTurn,false);assert.equal(f.relay.isContext({sessionId:'sid'}),false);assert.equal(f.relay.isContext(f.state.ctx),true);assert.throws(()=>f.relay.assertTool(f.state.ctx,'file_read'),/internal_mcp.unavailable/);
 assert.equal(f.state.workspaceLookup.session,f.state.session);
 assert.equal(f.state.workspaceLookup.cwd,f.state.session.cwd);
 assert.equal(f.state.ctx.workspaceFiles,f.state.workspaceMember.files);
});
test('authorization checks precede body reading and reject browser/remote/oversized transports',async()=>{
 const f=fixture(),g=f.acquire();let readCount=0;async function* input(){readCount++;yield Buffer.from('{}');}
 for(const headers of [{origin:'http://localhost'},{'sec-fetch-mode':'cors'},{'content-length':String(128*1024*1024+1)},{'x-ruyi-internal-mcp-cap':'a'.repeat(64)}])assert.equal((await f.request(g.token,{},headers,input())).status,403);
 assert.equal(readCount,0);assert.equal(f.state.calls.length,0);
});
test('owner replacement, cancelled execution, pause, child exit and close revoke the old capability',async()=>{
 for(const mutate of [(f,g)=>f.children.set('sid',{...g.reg}),(f,g)=>{g.reg.state='paused';},(f,g)=>{g.reg.child.exitCode=0;},f=>{f.owner.cancelRequested=true;},(f,g)=>g.reg.child.emit('close'),f=>f.settlers.set('sid',{})]){
 const f=fixture(),g=f.acquire();mutate(f,g);assert.equal((await f.request(g.token,rpc('file_read'))).status,403);assert.equal(f.state.calls.length,0);}
 const f=fixture(),old=f.acquire();old.reg.child.emit('close');const fresh=f.acquire();assert.equal((await f.request(old.token,rpc('file_read'))).status,403);assert.equal((await f.request(fresh.token,rpc('file_read'))).status,200);
});
test('owner loss after config await or body chunk refuses execution; loss after tool suppresses result and private error',async()=>{
 const f=fixture(),g=f.acquire();f.state.onConfig=()=>{f.owner.cancelRequested=true;};assert.equal((await f.request(g.token,rpc('file_read'))).frames.length,0);assert.equal(f.state.calls.length,0);
 const h=fixture(),p=h.acquire();async function* input(){yield Buffer.from('{"jsonrpc":"2.0",');h.children.delete('sid');yield Buffer.from('"id":1,"method":"ping"}');}assert.equal((await h.request(p.token,{}, {},input())).status,403);
 const k=fixture(),lease=k.acquire();k.state.onCall=()=>{k.children.delete('sid');throw Error('PRIVATE');};const out=await k.request(lease.token,rpc('file_read'));assert.equal(out.frames.length,0);
});
test('an unknown method gets an error that says so, not an empty success; ping stays',async()=>{
 const f=fixture(),g=f.acquire(),ask=async method=>last(await f.request(g.token,{jsonrpc:'2.0',id:3,method}));
 for(const method of ['server/discover','prompts/list'])assert.equal((await ask(method)).error.code,-32601,method);
 assert.deepEqual(plain((await ask('ping')).result),{});
 assert.equal((await f.request(g.token,{jsonrpc:'2.0',method:'notifications/initialized'})).frames.length,0);
});
function nodeContext(f){const ctrl=new AbortController(),node={id:'node',attempts:1,status:'running'},runtime={run:{sessionId:'sid',status:'running',nodes:[node]},nodeControls:new Map([['node',ctrl]]),ctrl:new AbortController()};f.runs.set('run',runtime);return{runtime,runId:'run',node,attempt:1,ctrl,session:f.state.session,workingDir:'C:/node-workspace'};}
test('node capability binds runtime/node/attempt/controller and does not impersonate parent controls',async()=>{
 const f=fixture(),c=nodeContext(f),grant=f.relay.createNode({config:f.state.config,context:c}),proc=child();f.relay.bindNode(grant,proc);const token=grant.definition.env.RUYI_INTERNAL_MCP_CAP;
 assert.equal((await f.request(token,rpc('file_read'))).status,200);assert.equal(f.state.ctx.workingDir,'C:/node-workspace');assert.equal(f.children.size,0);
 assert.equal(f.state.workspaceLookup,undefined);
 assert.equal(f.state.ctx.workspaceFiles,undefined);
 const listed=last(await f.request(token,{jsonrpc:'2.0',id:2,method:'tools/list'})).result.tools.map(x=>x.name);assert.ok(!listed.includes('todo_write'));assert.ok(!listed.includes('request_user_input'));
 assert.ok(last(await f.request(token,rpc('mission_update'))).error);c.ctrl.abort();assert.equal((await f.request(token,rpc('file_read'))).status,403);
});
test('observation read capability belongs to live main CLI only',async()=>{
 const f=fixture(),g=f.acquire();let checked=false;
 f.state.onCall=(_name,_args,ctx)=>{assert.equal(ctx.mainTurn,false);assert.equal(f.relay.assertObservationRead(ctx),true);checked=true;return{ok:true};};
 await f.request(g.token,rpc('file_read'));assert.equal(checked,true);
 const h=fixture(),node=nodeContext(h),grant=h.relay.createNode({config:h.state.config,context:node});h.relay.bindNode(grant,child());let denied=false;
 h.state.onCall=(_name,_args,ctx)=>{assert.throws(()=>h.relay.assertObservationRead(ctx),/tool_not_allowed/);denied=true;return{ok:true};};
 await h.request(grant.definition.env.RUYI_INTERNAL_MCP_CAP,rpc('file_read'));assert.equal(denied,true);
 assert.throws(()=>f.relay.assertObservationRead({session:f.state.session}),/unavailable/);
});

test('CLI resource direct RPC retains the exact typed pre-dispatch refusal for main and node',async()=>{
 for(const isNode of [false,true]){
  const f=fixture();let resourceCalls=0,dispatchCalls=0;
  f.context.ManagedMcp={active:()=>({ended:false}),resource:()=>{resourceCalls++;},rejected:vm.runInContext(functionBlock(original('04-permission-runtime.js'),'rejected')+'\nrejected',f.context)};
  f.context.toolCall=async()=>{dispatchCalls++;return{ok:true};};
  const c=isNode?nodeContext(f):null,g=isNode?f.relay.createNode({config:f.state.config,context:c}):f.acquire().grant;
  if(isNode)f.relay.bindNode(g,child());const token=g.definition.env.RUYI_INTERNAL_MCP_CAP;
  const response=last(await f.request(token,rpc('mcp_resource',{op:'read',resourceId:'forged'})));
  assert.equal(response.error,undefined);assert.equal(response.result.isError,true);
  assert.deepEqual(JSON.parse(response.result.content[0].text),plain(f.context.ManagedMcp.rejected({code:'privacy.mcp_native_turn_required'})));
  assert.equal(resourceCalls,0);assert.equal(dispatchCalls,0);
  assert.ok(!last(await f.request(token,{jsonrpc:'2.0',id:2,method:'tools/list'})).result.tools.some(tool=>tool.name==='mcp_resource'));
 }
});

test('actual typed proxy and toolCall refuse CLI resource even with a live provider ALS, with no downstream call',async()=>{
 const f=fixture(),g=f.acquire();let resourceCalls=0,catalogCalls=0,issued;
 Object.assign(f.context,{ManagedMcp:{active:()=>({ended:false}),resource:()=>{resourceCalls++;return{ok:true};},rejected:vm.runInContext(functionBlock(original('04-permission-runtime.js'),'rejected')+'\nrejected',f.context)},
  PrivacyGateway:{active:()=>false,assertSupported:()=>{},assertToolChannel:()=>{},withExecution:async(name,args,ctx,run)=>run(args)},
  NATIVE_COMMAND_TOOL_NAMES:new Set(),NATIVE_DESKTOP_TOOL_NAMES:new Set(),nativeToolDisabledByPolicy:()=>'',unknownToolError:()=>Error('unknown'),normalizeMetaToolArgs:(name,args)=>args,validateNativeToolArgs:()=>null,normalizeToolInvokeArgs:args=>args,toolInvokeMissingNameResult:()=>null,
  adaptiveCatalogForMcp:async()=>{catalogCalls++;throw Error('resource must refuse before discovery');}});
 const handlers={file_read:{handler:async(args,ctx)=>{issued=ctx;return{ok:true};}},mcp_resource:{handler:(args,ctx)=>f.context.ManagedMcp.resource(args,ctx)},
  tool_invoke_read:{handler:(args,ctx)=>f.context.invokeAdaptiveMcpTool('read',args.name,args.arguments||{},ctx)},
  tool_invoke_exec:{handler:async(args,ctx)=>f.context.toolCall(args.name,args.arguments||{},ctx)}};
 f.context.TOOL_HANDLERS=handlers;
 vm.runInContext(functionBlock(read('12-tool-dispatch.js'),'invokeAdaptiveMcpTool')+'\n'+'var resolveFileToolPath=async p=>p,realpathForContainment=async p=>p,nativeReadStamp=async()=>"",nativeReadStampOf=()=>"",rememberNativeRead=()=>{},tellLostStores=result=>result;'+['nativeReaderOf','toolCall','mcpCatalogForContext'].map(name=>functionBlock(read('12-tool-dispatch.js'),name)).join('\n'),f.context);
 const expected=plain(f.context.ManagedMcp.rejected({code:'privacy.mcp_native_turn_required'}));
 for(const args of [{name:'mcp_resource',arguments:{op:'list'}},{name:'tool_invoke_read',arguments:{name:'mcp_resource',arguments:{op:'read',resourceId:'forged'}}}]){
  const name=args.name==='tool_invoke_read'?'tool_invoke_exec':'tool_invoke_read';
  const response=last(await f.request(g.token,rpc(name,args)));assert.equal(response.error,undefined);assert.equal(response.result.isError,true);assert.deepEqual(JSON.parse(response.result.content[0].text),expected);
 }
 await f.request(g.token,rpc('file_read'));assert.ok(issued);
 const catalog=[{function:{name:'mcp_resource'}},{function:{name:'file_read'}}];
 // Exercise the real discovery handlers inside a still-live exact request context.
 f.context.adaptiveCatalogForMcp=async()=>({catalog});f.context.adaptiveSessionOptions=async()=>({session:null,desktopOverride:null});
 f.context.listCompactTools=rows=>({tools:rows.map(row=>row.function.name)});f.context.searchToolCatalog=rows=>({matches:rows.map(row=>row.function.name)});
 const discovery=Object.fromEntries(['list_tools','tool_search'].map(name=>{const block=bracedBlock(read('12-tool-dispatch.js'),name+': ');return[name,vm.runInContext('('+block.slice(block.indexOf('{'))+')',f.context).handler];}));
 f.context.TOOL_HANDLERS.file_read.handler=async(args,ctx)=>{issued=ctx;
  assert.deepEqual(plain((await discovery.list_tools({},ctx)).tools),['file_read']);
  assert.deepEqual(plain((await discovery.tool_search({},ctx)).matches),['file_read']);
  return f.context.toolCall('mcp_resource',{},ctx);};
 const directNested=last(await f.request(g.token,rpc('tool_invoke_exec',{name:'file_read'})));assert.deepEqual(JSON.parse(directNested.result.content[0].text),expected);
 assert.equal(resourceCalls,0);assert.equal(catalogCalls,0);
 assert.equal(f.context.mcpCatalogForContext(catalog,null),catalog,'ordinary provider catalogue is unchanged');
 await assert.rejects(f.context.toolCall('mcp_resource',{},issued),/internal_mcp.unavailable/,'expired internal context cannot reuse the safe-refusal path');
});
test('node stale attempt/runtime/control/child cannot call after replacement',async()=>{
 for(const mutate of [(f,c)=>{c.node.attempts++;},(f,c)=>f.runs.set('run',{...c.runtime}),(f,c)=>c.runtime.nodeControls.set('node',new AbortController()),(f,c,p)=>{p.signalCode='SIGTERM';},(f,c)=>{c.runtime.stopRequested=true;}]){const f=fixture(),c=nodeContext(f),grant=f.relay.createNode({config:f.state.config,context:c}),proc=child();f.relay.bindNode(grant,proc);mutate(f,c,proc);assert.equal((await f.request(grant.definition.env.RUYI_INTERNAL_MCP_CAP,rpc('file_read'))).status,403);}
});
test('full default initialize/ping/list/resources RPCs retain masks and exact resource confinement',async()=>{
 const f=fixture(),g=f.acquire();for(const method of ['initialize','ping','notifications/initialized'])assert.equal((await f.request(g.token,{jsonrpc:'2.0',id:1,method})).status,200);
 const list=last(await f.request(g.token,{jsonrpc:'2.0',id:2,method:'tools/list'})).result.tools.map(x=>x.name);assert.ok(list.includes('todo_write'));assert.ok(!list.includes('mcp_resource'));assert.ok(!list.includes('steward_status'));
 const out=last(await f.request(g.token,{jsonrpc:'2.0',id:3,method:'resources/list'})).result;assert.equal(out.resources.length,1);
 const valid=last(await f.request(g.token,{jsonrpc:'2.0',id:4,method:'resources/read',params:{uri:'file://C:/base/config.json'}}));assert.equal(JSON.parse(valid.result.contents[0].text).masked,true);
 assert.ok(last(await f.request(g.token,{jsonrpc:'2.0',id:5,method:'resources/read',params:{uri:'file://C:/other/config.json'}})).error);
});
test('full memory body, ordinary truncation and inline image content preserve the former MCP shapes',async()=>{
 const f=fixture(),g=f.acquire();f.state.onCall=()=>({ok:true,memory:{body:'x'.repeat(70001)}});assert.ok(last(await f.request(g.token,rpc('workbench_memory_read'))).result.content[0].text.length>70001);
 assert.equal(last(await f.request(g.token,rpc('file_read'))).result.content[0].text,'TRUNCATED');
 f.state.onCall=()=>({ok:true,content:'a'.repeat(70001)});assert.equal(last(await f.request(g.token,rpc('request_user_input'))).result.content[0].text,'TRUNCATED');f.state.onCall=()=>({ok:true,content:'answer',workbenchMemory:'m'.repeat(70001)});assert.ok(last(await f.request(g.token,rpc('request_user_input'))).result.content[0].text.length>70001,'what counts as told arrives');
 f.state.onCall=()=>({ok:false,images:['data:image/png;base64,AQID']});const out=last(await f.request(g.token,rpc('screen_capture'))).result;assert.equal(out.isError,true);assert.equal(out.content[1].mimeType,'image/png');assert.equal(out.content[1].data,'AQID');
});
test('tool and error output recheck privacy; protected config cannot expose error text or late result',async()=>{
 const f=fixture(),g=f.acquire();f.state.onCall=()=>{f.state.config.privacy=true;throw Error('PRIVATE_PATH');};const out=last(await f.request(g.token,rpc('file_read')));assert.equal(out.error.message,'privacy.engine_not_supported');assert.ok(!JSON.stringify(out).includes('PRIVATE_PATH'));
});
test('workflow progress uses the original progress token and is cleared after completion',async()=>{
 const f=fixture(),g=f.acquire(),wait=deferred();f.state.onCall=()=>wait.promise;const message=rpc('orchestrate_agents');message.params._meta={progressToken:'progress-one'};const pending=f.request(g.token,message);
 const timer=await waitForFixtureRegistration(pending,()=>f.state.timers[0],'progress timer');
 timer.fn();wait.resolve({ok:true});const out=await pending;assert.equal(out.frames[0].method,'notifications/progress');assert.equal(out.frames[0].params.progressToken,'progress-one');assert.equal(timer.cleared,true);
});
test('trusted context business dispatch overrides caller SID and uses shared todo/question/permission/mission services',async()=>{
 const f=fixture(),g=f.acquire();f.state.session.mission={goal:'old'};
 f.state.onCall=(name,args,ctx)=>f.relay.business(name,args,ctx);
 const todo=last(await f.request(g.token,rpc('todo_write',{sessionId:'victim',items:[{text:'one'}]}))).result;assert.equal(JSON.parse(todo.content[0].text).count,1);assert.deepEqual(f.state.mutations,['sid']);assert.equal(f.state.events[0].type,'todo');
 const question=last(await f.request(g.token,rpc('request_user_input',{questions:[{question:'ask'}]}))).result;assert.equal(JSON.parse(question.content[0].text).answers.one,'two');assert.equal(f.state.question.sid,'sid');
 const permission=last(await f.request(g.token,rpc('permission_prompt',{tool_name:'Read',input:{file:'a'}}))).result;assert.equal(JSON.parse(permission.content[0].text).behavior,'allow');
 const mission=last(await f.request(g.token,rpc('mission_update',{goal:'new'}))).result;assert.equal(JSON.parse(mission.content[0].text).mission.goal,'new');assert.equal(f.state.trusted,false);
 await assert.rejects(f.relay.business('todo_write',{}, {sessionId:'sid'}),/internal_mcp.unavailable/);
});
// Claude Code runs the updatedInput it gets back: a shortened answer is a file with a hole (3.2.0 did that above about 60,000 characters).
let realParts;
function realServer(t){
 if(realParts)return realParts;
 const home=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ruyi-relay-unit-')),before={};
 for(const key of ['RUYI_HOME','WIN_CLAUDE_WORKBENCH_HOME']){before[key]=process.env[key];process.env[key]=home;}
 t.after(()=>{for(const [key,value]of Object.entries(before))if(value===undefined)delete process.env[key];else process.env[key]=value;fs.rmSync(home,{recursive:true,force:true});});
 return realParts=require(path.join(REPO,'dev-harness/lib/server-internals')).loadServerInternals(['truncateToolResult','modelToolView','VisualPipeline','MCP_TOOLS']);
}
test('what an allowed call gets back is its own input, whole, for every tool and every way of allowing; without the input it is refused',async t=>{
 const {truncateToolResult,modelToolView,VisualPipeline}=realServer(t);
 const zh='第一行，如意。\r\n\t"引号" \\ 反斜杠 \ud83d\ude00\n'.repeat(5000),code='const a = { b: `${c}` }; // x\n'.repeat(20000),png='data:image/png;base64,'+'iVBORw0KGgo'.repeat(9000);
 assert.ok(truncateToolResult('any',JSON.stringify({content:zh})).length<zh.length/2,'the shortener is the real one');
 const inputs={Write:{file_path:'C:/w/a.md',content:zh},Edit:{file_path:'C:/w/a.js',old_string:code,new_string:code+zh,replace_all:false},
  MultiEdit:{file_path:'C:/w/a.js',edits:[{old_string:'a',new_string:code},{old_string:'b',new_string:zh}]},
  NotebookEdit:{notebook_path:'C:/w/a.ipynb',cell_id:'1',new_source:code},Bash:{command:'echo '+code,description:zh},
  mcp__ruyi__file_write:{path:'C:/w/a.svg',content:png,image:png,images:[{data:png}]},ExitPlanMode:{}};
 const start=extra=>{const f=fixture({nativeToolGate:()=>'ask',resolvePermissionMode:()=>'default',setTimeout,clearTimeout,truncateToolResult,modelToolView,VisualPipeline,...extra});f.state.onCall=(name,args,ctx)=>f.relay.business(name,args,ctx);f.g=f.acquire();return f;};
 const text=out=>last(out).result.content[0].text;
 for(const [tool,input]of Object.entries(inputs)){
  const call=rpc('permission_prompt',{tool_name:tool,input});
  const f=start(),pending=f.request(f.g.token,call),entry=await permissionEntry(pending,f.context.pendingPermissions,'perm_one');
  clearTimeout(entry.timer);entry.resolve({behavior:'allow',updatedInput:undefined});
  const reply=last(await pending).result;assert.equal(reply.content.length,1,tool+': one text block, no picture beside it');
  assert.deepEqual(JSON.parse(reply.content[0].text),{behavior:'allow',updatedInput:input},tool+': the person pressed Allow');
  const rule=start({consumeGrant:()=>({id:'grant'})});assert.deepEqual(JSON.parse(text(await rule.request(rule.g.token,call))).updatedInput,input,tool+': allowed for this thread');
  const auto=start({nativeToolGate:()=>'allow',resolvePermissionMode:()=>'auto'});assert.deepEqual(JSON.parse(text(await auto.request(auto.g.token,call))).updatedInput,input,tool+': allowed by the mode');
 }
 for(const args of [{tool_name:'Write'},{tool_name:'Write',input:null},{tool_name:'Write',input:'{"file_path":"a'},{tool_name:'Write',input:[]}]){
  const f=start(),answer=JSON.parse(text(await f.request(f.g.token,rpc('permission_prompt',args))));
  assert.equal(answer.behavior,'deny');assert.equal(answer.updatedInput,undefined);assert.equal(f.state.events.length,0,'nobody is asked about a call that cannot be shown');
 }
});
test('the permission tool tells Claude Code that its answer may be long',t=>{
 const tool=realServer(t).MCP_TOOLS.find(row=>row.name==='permission_prompt');
 assert.equal(tool._meta['anthropic/maxResultSizeChars'],500000);
});
test('mutation owner check rejects lost registration while waiting for the real session chain',async()=>{
 const f=fixture(),g=f.acquire();f.state.onCall=(name,args,ctx)=>f.relay.business(name,args,ctx);f.state.beforeMutate=()=>{f.children.delete('sid');};const out=await f.request(g.token,rpc('todo_write',{items:[{text:'never'}]}));assert.equal(out.frames.length,0);assert.equal(f.state.mutations.length,0);assert.equal(f.state.session.todos,undefined);
});
test('agent wait/result retain delivery settlement and onEvent identity in the shared service',async()=>{
 const f=fixture(),g=f.acquire();f.state.onCall=(name,args,ctx)=>f.relay.business(name,args,ctx);
 const wait=last(await f.request(g.token,rpc('wait_agents',{runIds:['run_one']})));assert.equal(JSON.parse(wait.result.content[0].text).ok,true);assert.deepEqual(plain(f.state.session.settled),['run_one']);
 await f.request(g.token,rpc('agent_result',{runId:'run_two'}));assert.equal(f.state.session.delivered,'run_two');
});
test('HTTP authorization table precheck accepts only the dedicated capability and never ordinary token or caller SID',()=>{
 const authorize=vm.runInNewContext(constBlock(read('01b-route-auth.js'),'ROUTE_AUTH')+'\n'+functionBlock(read('01-config.js'),'authorizeRoute')+'\nauthorizeRoute',{MAX_BODY_BYTES:128*1024*1024,requestIsLoopback:req=>req.local!==false,tokenOk:req=>req.headers['x-wcw-token']==='management',originOk:()=>true});
 const headers={'x-ruyi-internal-mcp-cap':'a'.repeat(64)};assert.equal(authorize({headers},'POST','/api/mcp/internal/request'),null);
 for(const req of [{headers:{'x-wcw-token':'management'}},{headers:{...headers,origin:'http://localhost'}},{headers:{...headers,'sec-fetch-mode':'cors'}},{headers:{...headers,'content-length':String(128*1024*1024+1)}},{headers,local:false}])assert.notEqual(authorize(req,'POST','/api/mcp/internal/request'),null);
 assert.notEqual(authorize({headers},'POST','/api/tools/file_write'),null);
});
test('new paid work of a command-line engine in smart auto is put to the user, and never submitted where nobody can be asked',async()=>{
 const paid=(name,args)=>name==='tool_invoke_exec'&&args?.name==='toolbox_shop__make',call=rpc('tool_invoke_exec',{name:'toolbox_shop__make',arguments:{text:'a'}}),said=out=>JSON.parse(last(out).result.content[0].text);
 const start=(mode,extra={})=>{const f=fixture({nativeToolGate:()=>'ask',resolvePermissionMode:()=>mode,consumeGrant:()=>null,setTimeout,clearTimeout,...extra});f.state.paid=paid;f.g=f.acquire();return f;};
 for(const answer of ['allow','deny']){
  const f=start('auto'),pending=f.request(f.g.token,call),entry=await permissionEntry(pending,f.context.pendingPermissions,'perm_one');
  assert.equal(f.state.events.find(e=>e.type==='permission_request').toolName,'tool_invoke_exec');assert.equal(f.state.calls.length,0,'nothing runs before the answer');
  clearTimeout(entry.timer);entry.resolve(answer==='allow'?{behavior:'allow',updatedInput:{name:'toolbox_shop__make',arguments:{text:'b'}}}:{behavior:'deny',message:'No.'});
  const out=said(await pending);
  if(answer==='allow')assert.deepEqual(plain(f.state.calls.map(c=>c.args)),[{name:'toolbox_shop__make',arguments:{text:'b'}}],'with what the user allowed');
  else{assert.equal(f.state.calls.length,0);assert.deepEqual([out.ok,out.code,out.executed],[false,'paid_submission_not_approved',false]);assert.match(out.error,/did not allow.*No\./);}
 }
 // The engine keeps the mode its turn began with. A stricter mode set meanwhile must not make the workbench believe the engine has asked.
 for(const kind of ['claude']){const f=start('default');Object.assign(f.g.reg,{kind,permissionMode:'auto'});
  const pending=f.request(f.g.token,call),entry=await permissionEntry(pending,f.context.pendingPermissions,'perm_one');assert.equal(f.state.calls.length,0,kind);clearTimeout(entry.timer);entry.resolve({behavior:'deny',message:'No.'});await pending;}
 // The thread was made stricter during the turn and the engine did not take it over: what it calls through the workbench is asked
 // here, by the present mode. Its own question (permission_prompt) is not asked about once more.
 for(const answer of ['allow','deny','block']){const gates=[],f=start('default',{cliBehindThread:()=>true,nativeToolTier:()=> 'edit',nativeWriteAlwaysAsks:async()=>false,nativeToolGate:(mode,tier,name)=>{gates.push(name);return answer==='block'?'block':'ask';}});f.g.reg.permissionMode='default';
  const pending=f.request(f.g.token,rpc('file_write',{path:'a',content:'b'}));
  if(answer!=='block'){const entry=await permissionEntry(pending,f.context.pendingPermissions,'perm_one');assert.equal(f.state.calls.length,0);clearTimeout(entry.timer);
   const ask=f.state.events.find(e=>e.type==='permission_request');
   assert.deepEqual([ask.toolName,ask.tier,ask.canPersist],['file_write','edit',false]);
   entry.resolve({behavior:answer,message:'No.'});}
  const out=said(await pending);if(answer==='allow')assert.equal(f.state.calls.length,1);else{assert.equal(f.state.calls.length,0,answer);assert.deepEqual([out.ok,out.code],[false,'permission_denied']);}
  const own=f.request(f.g.token,rpc('permission_prompt',{tool_name:'Write',input:{}}));await own;assert.equal(gates.includes('permission_prompt'),false);}
 for(const [file,at] of [['05-claude-engine.js','const reg = {']]){const source=read(file),i=source.indexOf(at);assert.match(source.slice(i,source.indexOf('};',i)),/get permissionMode\(\) \{ return permissionModeNow\(session\.id, config\)/,file);}
 for(const mode of ['bypass','default','acceptEdits']){const f=start(mode);await f.request(f.g.token,call);assert.equal(f.state.calls.length,1,mode+': the user chose it, or the engine asked itself');assert.equal(f.state.events.some(e=>e.type==='permission_request'),false,mode);}
 // A helper of a workflow has nobody to ask. The mode of its thread counts, not the one its own process runs with.
 for(const mode of ['auto','default','bypass']){
  const f=start(mode),grant=f.relay.createNode({config:f.state.config,context:nodeContext(f)});f.relay.bindNode(grant,child());grant.reg.permissionMode='bypass';
  const out=said(await f.request(grant.definition.env.RUYI_INTERNAL_MCP_CAP,call));
  assert.equal(f.state.calls.length,mode==='bypass'?1:0,mode);if(mode!=='bypass')assert.match(out.error,/a helper cannot ask the user\. Nothing was submitted/);
 }
 const free=start('auto');await free.request(free.g.token,rpc('file_read',{path:'x'}));assert.equal(free.state.calls.length,1);
});
test('default stdio dispatch leaves the consumer transport independent and never starts a disk owner',async()=>{
 for(const [argv,env,want]of [[[],{RUYI_MCP_CONSUMER_TOKEN:'consumer'},'consumer'],[[],{},'internal']]){
  const calls=[];const start=vm.runInNewContext(functionBlock(read('13-http-router.js'),'startMcp')+'\nstartMcp',{process:{argv,env},PrivacyCore:{configHooks:{startConsumerMcp:()=>calls.push('consumer')}},InternalMcpHooks:{startRelay:()=>calls.push('internal')},ensureDirs:()=>{throw Error('disk owner must not start');}});await start();assert.deepEqual(calls,[want]);
 }
});

function transportFixture(respond){
 const stdin=new EventEmitter(),proc=new EventEmitter(),output=[],requests=[];stdin.setEncoding=()=>{};stdin.pause=()=>{};
 Object.assign(proc,{env:{RUYI_INTERNAL_MCP_CAP:'a'.repeat(64),RUYI_INTERNAL_MCP_PORT:'45678'},stdin,stdout:{write:line=>output.push(JSON.parse(line))}});
 const http={request(options,callback){const request=new EventEmitter();request.options=options;request.setTimeout=()=>{};request.destroy=error=>{request.emit('error',error||Error('closed'));request.emit('close');};request.end=bytes=>{request.body=JSON.parse(String(bytes));queueMicrotask(()=>respond(request,callback));};requests.push(request);return request;}};
 const relay=vm.runInNewContext(read('13af-internal-mcp-relay.js')+'\nInternalMcpRelay;',{MAX_BODY_BYTES:128*1024*1024,require:name=>{assert.equal(name,'node:http');return http;},InternalMcpHooks:{},process:proc,Buffer,TextDecoder,AbortController,crypto});
 return{relay,stdin,output,requests,proc};
}
test('stdio forwards full RPC/progress once through HTTP and drains accepted calls after stdin EOF',async()=>{
 const f=transportFixture((request,callback)=>{const response=Object.assign(new EventEmitter(),{statusCode:200,destroy:error=>response.emit('error',error)});callback(response);const id=request.body.id;response.emit('data',Buffer.from(JSON.stringify({jsonrpc:'2.0',method:'notifications/progress',params:{progressToken:'p',progress:1}})+'\n'));response.emit('data',Buffer.from(JSON.stringify({jsonrpc:'2.0',id,result:{content:[{type:'text',text:'actual transport result'}]}})+'\n'));response.emit('end');request.emit('close');});
 await f.relay.startRelay();f.stdin.emit('data',JSON.stringify(rpc('file_read'))+'\n');f.stdin.emit('end');for(let i=0;i<10&&f.output.length<2;i++)await new Promise(r=>setImmediate(r));assert.equal(f.requests.length,1);assert.equal(f.requests[0].options.hostname,'127.0.0.1');assert.equal(f.requests[0].options.headers['x-ruyi-internal-mcp-cap'],'a'.repeat(64));assert.equal(f.output[0].method,'notifications/progress');assert.equal(f.output[1].result.content[0].text,'actual transport result');
});
test('stdio never replays transport failure and never emits a second terminal after receiving one',async()=>{
 for(const finalFirst of [false,true]){const f=transportFixture((request,callback)=>{const response=Object.assign(new EventEmitter(),{statusCode:200});callback(response);if(finalFirst)response.emit('data',Buffer.from(JSON.stringify({jsonrpc:'2.0',id:request.body.id,result:{ok:true}})+'\n'));response.emit('error',Error('lost after possible mutation'));request.emit('close');});await f.relay.startRelay();f.stdin.emit('data',JSON.stringify(rpc('file_write'))+'\n');for(let i=0;i<10&&!f.output.length;i++)await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));assert.equal(f.requests.length,1);assert.equal(f.output.length,1);assert.equal(!!f.output[0].error,!finalFirst);}
});

test('standalone default MCP preserves setup guidance without accepting the old shared-token environment as authority',async()=>{
 const f=transportFixture(()=>assert.fail('an unconfigured process must not call HTTP'));delete f.proc.env.RUYI_INTERNAL_MCP_CAP;
 Object.assign(f.proc.env,{WCW_TOKEN:'a'.repeat(32),WCW_SESSION_ID:'sid',WCW_PORT:'45678'});await f.relay.startRelay();f.stdin.emit('data',JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize'})+'\n');
 for(let i=0;i<10&&!f.output.length;i++)await new Promise(r=>setImmediate(r));assert.equal(f.requests.length,0);assert.match(f.output[0].error.message,/^mcp_consumer\.setup_required:/);
});

test('revoked host HTTP 403 drains its body before RPC parsing and preserves setup guidance without replay',async()=>{
 let drained=0,dataListeners=-1;
 const f=transportFixture((request,callback)=>{const response=Object.assign(new EventEmitter(),{statusCode:403,resume:()=>{drained++;},destroy:error=>response.emit('error',error)});callback(response);dataListeners=response.listenerCount('data');response.emit('data',Buffer.from('{\n  "private": "HOST_PRIVATE_AUTH_DETAIL"\n}\n'));response.emit('end');request.emit('close');});
 await f.relay.startRelay();f.stdin.emit('data',JSON.stringify(rpc('file_read'))+'\n');for(let i=0;i<10&&!f.output.length;i++)await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
 assert.equal(f.output.length,1);assert.match(f.output[0].error.message,/^mcp_consumer\.setup_required:/);assert.equal(f.requests.length,1);assert.equal(drained,1);assert.equal(dataListeners,0);assert.ok(!JSON.stringify(f.output).includes('HOST_PRIVATE_AUTH_DETAIL'));
});

test('real loopback HTTP pretty JSON 403 produces the original setup receipt once',async t=>{
 const http=require('node:http');let calls=0,finish,timer;const output=[],stdin=new EventEmitter(),proc=new EventEmitter();stdin.setEncoding=()=>{};stdin.pause=()=>{};
 const server=http.createServer((req,res)=>{calls++;req.resume();res.writeHead(403,{'content-type':'application/json'});res.end(JSON.stringify({ok:false,private:'HOST_PRIVATE_AUTH_DETAIL'},null,2)+'\n');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(async()=>{clearTimeout(timer);server.closeAllConnections();await new Promise(resolve=>server.close(resolve));});
 const result=new Promise((resolve,reject)=>{finish=resolve;timer=setTimeout(()=>reject(Error('403 receipt timed out')),3000);});
 Object.assign(proc,{env:{RUYI_INTERNAL_MCP_CAP:'a'.repeat(64),RUYI_INTERNAL_MCP_PORT:String(server.address().port)},stdin,stdout:{write:line=>{output.push(JSON.parse(line));finish();}}});
 const relay=vm.runInNewContext(read('13af-internal-mcp-relay.js')+'\nInternalMcpRelay;',{MAX_BODY_BYTES:128*1024*1024,require,InternalMcpHooks:{},process:proc,Buffer,TextDecoder,AbortController,crypto});
 await relay.startRelay();stdin.emit('data',JSON.stringify(rpc('file_read'))+'\n');await result;stdin.emit('end');await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);assert.equal(output.length,1);assert.deepEqual(output[0],{jsonrpc:'2.0',id:1,error:{code:-32000,message:'mcp_consumer.setup_required: Create an independent connection in Ruyi Settings > MCP. / 请在如意设置的 MCP 页面生成独立连接配置。'}});assert.ok(!JSON.stringify(output).includes('HOST_PRIVATE_AUTH_DETAIL'));
});

test('shared services and HTTP adapters preserve frozen original CLI receipts and events',async()=>{
 const golden=JSON.parse(read('internal-mcp-business-receipts.json'));
 assert.equal(golden.baselineCommit,'c773068c4904ecb322a3edf112bb53a82d88a9dd');
 const specs=[
  ['todo','13-http-router.js',"if (req.method === 'POST' && pathname === '/api/todo')",'cliTodoService',{items:[{text:'one'}]}],
  ['mission','13-http-router.js',"if (pathname === '/api/mission')",'cliMissionService',{action:'update',goal:'new'}],
  ['question','13d-core-domain-routes.js',"if (req.method === 'POST' && pathname === '/api/question/request')",'cliQuestionService',{questions:[{question:'q'}]}],
  ['permission','13d-core-domain-routes.js',"if (req.method === 'POST' && pathname === '/api/permission/request')",'cliPermissionService',{toolName:'Read',input:{path:'a'}}],
  ['launch','13-http-router.js',"if (req.method === 'POST' && pathname === '/api/agent-workflow/launch')",'cliAgentLaunchService',{task:'work',envelope:true}],
 ];
 for(const [name,file,marker,service,args]of specs){
  const outputs=[];
  for(const baseline of [true,false]){
   const f=fixture(),g=f.acquire(),body={token:'ordinary',sessionId:'sid',...args};f.state.session.mission={goal:'old'};
   Object.assign(f.context,{readJsonBody:async()=>body,tokenMatches:()=>true,tokenOk:()=>false,resolveProvider:()=>({id:'provider',model:'model'}),activeOpenAiProvider:()=>null,
    detectClaudePath:()=>'',existsExecutableAsync:async()=>false,PERMISSION_MODES:['auto'],normalizeCwd:cwd=>cwd,resolveOrchestrateNodes:async()=>({nodes:[{id:'one'}]}),inferSessionEngineRoute:()=>null,unroutedThreadRoute:()=>undefined,findChatProvider:()=>({provider:{id:'provider',model:'model'}}),planNodeProviders:nodes=>({nodes,others:[]}),confirmNodeProviders:async()=>null,getAgentRoleLibrary:async()=>[],orchestrateModeProblem:()=>null,
    deliverAgentRunEnvelope:async()=>{},buildAgentRunEnvelope:run=>({ok:true,runId:run.id}),runAgentWorkflow:async options=>{f.state.workflow={session:options.parentSession.id,mode:options.permModeOverride,nodes:options.nodes};await options.onComplete({id:'run_one'});return{ok:true,runId:'run_one'};}});
   let response;
   if(baseline){const route=bracedBlock(read(file),marker),pathname=name==='launch'?'/api/agent-workflow/launch':'/api/'+(name==='question'?'question/request':name==='permission'?'permission/request':name);const run=vm.runInContext('(async function(req,res,pathname){'+route+'})',f.context);const res={};await run({method:'POST'},res,pathname);response={body:res.raw,status:res.status};}
   else{const call=vm.runInContext(service,f.context);response=await call(body,{ownerReg:g.reg,ownerCheck:()=>{},trusted:false});}
   outputs.push({response,state:f.state.session,events:f.state.events,workflow:f.state.workflow,trusted:f.state.trusted});
  }
  for(const output of outputs)assert.deepEqual(plain(output),golden.cases[name].expected,name+' must match the frozen original receipt contract');
 }
});

test('a CLI model cannot launch helpers that could not use their rights; the workflow panel still can',async()=>{
 for(const envelope of [true,false]){
  const f=fixture(),g=f.acquire(),seen=[];let launched=0;
  Object.assign(f.context,{resolveProvider:()=>({id:'provider',model:'model'}),activeOpenAiProvider:()=>null,detectClaudePath:()=>'',existsExecutableAsync:async()=>false,PERMISSION_MODES:['auto'],normalizeCwd:cwd=>cwd,
   resolveOrchestrateNodes:async()=>({nodes:[{id:'one'}]}),inferSessionEngineRoute:()=>null,unroutedThreadRoute:()=>undefined,findChatProvider:()=>({provider:{id:'provider',model:'model'}}),planNodeProviders:nodes=>({nodes,others:[]}),confirmNodeProviders:async()=>null,getAgentRoleLibrary:async()=>['roles'],orchestrateModeProblem:(nodes,roles)=>{seen.push([nodes[0].id,roles[0]]);return'no rights';},
   deliverAgentRunEnvelope:async()=>{},buildAgentRunEnvelope:run=>({ok:true,runId:run.id}),runAgentWorkflow:async options=>{launched++;await options.onComplete({id:'run_one'});return{ok:true,runId:'run_one'};}});
  const reply=JSON.stringify(plain(await f.context.cliAgentLaunchService({token:'ordinary',sessionId:'sid',task:'work',envelope},{ownerReg:g.reg,ownerCheck:()=>{},trusted:false})));
  assert.deepEqual([launched,seen.length,/permission_mode/.test(reply)&&/no rights/.test(reply)],envelope?[0,1,true]:[1,0,false],reply);
 }
});

test('a service that is gone is refused with a code for the page and a sentence for the model, and the plan knows who starts the crew',async()=>{
 const problem={code:'agent_run.service_unavailable',params:{service:'B',model:'m'},message:'m from B'};
 for(const envelope of [true,false]){
  const f=fixture(),g=f.acquire(),engines=[];g.reg.kind='claude';
  Object.assign(f.context,{resolveProvider:()=>({id:'provider',model:'model'}),activeOpenAiProvider:()=>null,detectClaudePath:()=>'',existsExecutableAsync:async()=>true,PERMISSION_MODES:['auto'],normalizeCwd:cwd=>cwd,
   resolveOrchestrateNodes:async()=>({nodes:[{id:'one'}]}),inferSessionEngineRoute:()=>null,unroutedThreadRoute:()=>undefined,findChatProvider:()=>({provider:{id:'provider',model:'model'}}),getAgentRoleLibrary:async()=>[],
   planNodeProviders:(nodes,options)=>{engines.push(options.parentEngine);return{error:problem.message,problem};}});
  const reply=JSON.parse(plain(await f.context.cliAgentLaunchService({token:'ordinary',sessionId:'sid',task:'work',envelope},{ownerReg:g.reg,ownerCheck:()=>{},trusted:false})).body);
  assert.deepEqual([reply.reason,envelope?reply.error.message||reply.error:reply.error],['provider_unavailable',envelope?'m from B':problem],JSON.stringify(reply));
  assert.deepEqual(engines,['claude']);
 }
});

test('relay shell handlers retain MCP refusal and scratchpad retains main-turn restriction',async()=>{
 const source=read('12-tool-dispatch.js');
 for(const name of ['shell_start','shell_poll','shell_kill']){
  const block=bracedBlock(source,name+': '),handler=vm.runInNewContext('('+block.slice(block.indexOf('{'))+')',{RUNTIME:{isMcpChild:false},InternalMcpHooks:{isContext:ctx=>ctx===true},shellMcpChildGuard:()=>({ok:false,code:'existing-shell-refusal'}),guardWorkspaceExecute:async()=>({ok:true})});
  assert.equal((await handler.handler({},true)).code,'existing-shell-refusal');
 }
 const scratch=vm.runInNewContext(functionBlock(source,'scratchpadWriteTool')+'\nscratchpadWriteTool',{RUNTIME:{isMcpChild:false},safeSessionId:()=>true});
 assert.equal((await scratch({}, {mainTurn:false,session:{id:'sid'}})).ok,false);
});

test('real session MCP config writes only the supplied execution capability and a grantless config cannot inherit authority',async()=>{
 const f=fixture(),g=f.acquire(),written=[];Object.assign(f.context,{sessionMcpConfigSweepDone:true,ensureDirs:async()=>{},addExternalMcpServersToMap:()=>{},awaitDesktopMcpKnown:async()=>{},atomicWriteJson:async(file,value)=>written.push({file,value:plain(value)})});f.context.paths.generated='C:/base/generated';
 const generate=vm.runInContext(functionBlock(read('01-config.js'),'generateSessionMcpConfig')+'\ngenerateSessionMcpConfig',f.context);
 await generate('sid','auto',['files'],{internalMcpGrant:g.grant});const own=written.at(-1).value.mcpServers.ruyi;assert.equal(own.env.RUYI_INTERNAL_MCP_CAP,g.token);assert.equal(own.env.RUYI_HOME,'C:/base');assert.equal(own.env.WCW_TOKEN,'');
 await generate('unowned','auto',['files']);assert.equal(written.at(-1).value.mcpServers.ruyi.env.RUYI_INTERNAL_MCP_CAP,'');assert.equal(written.at(-1).value.mcpServers.ruyi.env.WCW_TOKEN,'');
});

test('actual fixture spawn creates capability before spawn and binds the exact registered wrapper child',()=>{
 const f=fixture(),app={RUNTIME:{token:'management',port:45678},InternalMcpRelay:f.relay,activeChildren:f.children,turnSettlers:f.settlers,
  recordSessionExecutionOwner:(sid,owner)=>f.settlers.set(sid,owner),registerSessionExecutionChild:(sid,reg,owner)=>{reg.executionOwner=owner;f.children.set(sid,reg);}};let spawned;
 const spawn=vm.runInNewContext(functionBlock(read('internal-mcp-fixture.js'),'spawnMcpInApp')+'\nspawnMcpInApp',{cp:{spawn:(command,args,options)=>{spawned={command,args,options};return Object.assign(child(),{pid:123});}},process,__filename:'fixture.js',serial:0});
 const proc=spawn(app,{session:f.state.session,env:{WCW_TOKEN:'inherited-management'}}),reg=f.children.get('sid');assert.equal(proc,reg.child);assert.equal(reg.internalMcpGrant.reg,reg);assert.equal(spawned.options.env.WCW_TOKEN,'');assert.match(spawned.options.env.RUYI_INTERNAL_MCP_CAP,/^[a-f0-9]{64}$/);proc.emit('close');assert.equal(reg.internalMcpGrant,null);
});

test('business adapter preserves original CLI forwarding whitelists instead of elevating extra model fields',async()=>{
 const f=fixture(),g=f.acquire();let captured;f.context.cliAgentLaunchService=async body=>{captured=plain(body);return f.context.json({ok:true});};f.context.cliMissionService=async body=>{captured=plain(body);return f.context.json({ok:true,mission:{}});};f.state.onCall=(name,args,ctx)=>f.relay.business(name,args,ctx);
 await f.request(g.token,rpc('orchestrate_agents',{task:'task',async:true,poolPolicy:{unsafe:true},sessionId:'victim',background:'true'}));assert.equal(captured.sessionId,'sid');assert.equal(captured.async,undefined);assert.equal(captured.poolPolicy,undefined);assert.equal(captured.background,false);assert.equal(captured.envelope,true);
 await f.request(g.token,rpc('mission_update',{goal:'goal',autoMode:'until-done',patch:{unsafe:true},action:'start'}));assert.equal(captured.action,'update');assert.equal(captured.autoMode,undefined);assert.equal(captured.patch,undefined);
});

test('actual nested toolCall cannot bypass node scope through a typed proxy and expired contexts stay denied',async()=>{
 const f=fixture(),c=nodeContext(f),grant=f.relay.createNode({config:f.state.config,context:c});f.relay.bindNode(grant,child());let effects=0,issued;
 const handlers={file_read:{handler:async(args,ctx)=>{issued=ctx;return{ok:true};}},todo_write:{handler:async()=>{effects++;return{ok:true};}},tool_invoke_exec:{handler:async(args,ctx)=>f.context.toolCall(args.name,args.arguments||{},ctx)}};
 Object.assign(f.context,{PrivacyGateway:{active:()=>false,assertSupported:()=>{},assertToolChannel:()=>{},withExecution:async(name,args,ctx,run)=>run(args)},TOOL_HANDLERS:handlers,NATIVE_COMMAND_TOOL_NAMES:new Set(),NATIVE_DESKTOP_TOOL_NAMES:new Set(),nativeToolDisabledByPolicy:()=>'',unknownToolError:()=>Error('unknown'),normalizeMetaToolArgs:(name,args)=>args,validateNativeToolArgs:()=>null,normalizeToolInvokeArgs:args=>args,toolInvokeMissingNameResult:()=>null});
 vm.runInContext('var resolveFileToolPath=async p=>p,realpathForContainment=async p=>p,nativeReadStamp=async()=>"",nativeReadStampOf=()=>"",rememberNativeRead=()=>{},tellLostStores=result=>result;'+functionBlock(read('12-tool-dispatch.js'),'nativeReaderOf')+'\n'+functionBlock(read('12-tool-dispatch.js'),'toolCall'),f.context);
 const token=grant.definition.env.RUYI_INTERNAL_MCP_CAP;assert.ok(last(await f.request(token,rpc('tool_invoke_exec',{name:'todo_write'}))).error);assert.equal(effects,0);
 await f.request(token,rpc('file_read'));assert.ok(issued);const noted=[];grant.memoryRead=notes=>noted.push(notes);issued.memoryRead('read in the step');assert.deepEqual(noted,['read in the step']);await assert.rejects(f.context.toolCall('file_read',{},issued),/internal_mcp.unavailable/);
});

test('consumer discovery writer and pure relay reader agree on stable base when active generation differs',async()=>{
 let written,opened;const file=read('13ac-mcp-consumer.js'),base='C:/stable-base',active='C:/stable-base/.work-data/generations/abc';
 const listen=vm.runInNewContext(functionBlock(file,'listen')+'\nlisten',{atomicWriteJson:async(name,value)=>{written={name,value};},path,dataRoot:()=>base,paths:{data:active},RUNTIME:{port:45678},instance:'a'.repeat(32)});await listen();
 const discovery=vm.runInNewContext(functionBlock(file,'discovery')+'\ndiscovery',{relayPath:path,dataRoot:()=>base,paths:{data:base},relayFs:{lstatSync:name=>{opened=name;return{isFile:()=>true,isSymbolicLink:()=>false,size:100};},readFileSync:()=>JSON.stringify(written.value)},validId:()=>true});
 assert.equal(discovery().port,45678);assert.equal(opened,written.name);assert.equal(written.name,path.join(base,'mcp-host-v1.json'));assert.ok(!written.name.includes('generations'));
});

test('post-await receipt mutations and UI events require the original execution owner',async()=>{
 for(const kind of ['wait','result','launch','todo','mission','permission']){
  const f=fixture(),g=f.acquire(),gate=deferred(),entered=deferred();let receiptEffects=0;
  const ownerCheck=()=>{if(f.children.get('sid')!==g.reg)throw Error('lost exact owner');},options={ownerReg:g.reg,ownerCheck};
  Object.assign(f.context,{setTimeout:()=>({}),EventStreamHooks:{markAgentEnvelopeDelivered:()=>{receiptEffects++;}},settleWaitEnvelopes:()=>{receiptEffects++;},
    resolveProvider:()=>({id:'provider',model:'model'}),activeOpenAiProvider:()=>null,detectClaudePath:()=>'',existsExecutableAsync:async()=>false,PERMISSION_MODES:['auto'],normalizeCwd:cwd=>cwd,resolveOrchestrateNodes:async()=>({nodes:[{id:'one'}]}),inferSessionEngineRoute:()=>null,unroutedThreadRoute:()=>undefined,findChatProvider:()=>({provider:{id:'provider',model:'model'}}),planNodeProviders:nodes=>({nodes,others:[]}),confirmNodeProviders:async()=>null,getAgentRoleLibrary:async()=>[],orchestrateModeProblem:()=>null,
    deliverAgentRunEnvelope:async()=>{receiptEffects++;},buildAgentRunEnvelope:run=>({ok:true,runId:run.id}),bumpMissionChangeSeq:async()=>{receiptEffects++;return 1;}});
  f.state.session.mission={goal:'old'};
  let pending;
  if(kind==='wait'){f.context.waitForAgentRunResults=async()=>{entered.resolve();await gate.promise;return{ok:true};};pending=f.context.cliAgentResultService({sessionId:'sid'},'wait',options);}
  else if(kind==='result'){f.context.agentRunResultSlice=async()=>{entered.resolve();await gate.promise;return{ok:true,live:false,runStatus:'succeeded',runId:'run_one'};};pending=f.context.cliAgentResultService({sessionId:'sid'},'result',options);}
  else if(kind==='launch'){f.context.runAgentWorkflow=async call=>{entered.resolve();await gate.promise;await call.onComplete({id:'run_one'});return{ok:true};};pending=f.context.cliAgentLaunchService({sessionId:'sid',task:'work',envelope:true},options);}
  else if(kind==='permission'){g.reg.lastEventAt=123;f.context.nativeToolGate=()=> 'ask';pending=f.context.cliPermissionService({sessionId:'sid',toolName:'Edit',input:{}},options);await permissionEntry(pending,f.context.pendingPermissions,'perm_one');entered.resolve();}
  else{f.context.mutateSession=async(sid,work)=>{await work(f.state.session);entered.resolve();await gate.promise;return{ok:true,session:f.state.session};};pending=kind==='todo'?f.context.cliTodoService({sessionId:'sid',items:[{text:'one'}]},options):f.context.cliMissionService({sessionId:'sid',action:'update',goal:'new'},options);}
  const rejected=assert.rejects(pending,/lost exact owner/);await entered.promise;
  const replacement={...g.reg,session:{id:'sid',cwd:'C:/replacement'}};f.children.set('sid',replacement);
  if(kind==='permission'){const entry=f.context.pendingPermissions.get('perm_one');f.context.pendingPermissions.delete('perm_one');entry.resolve({behavior:'allow'});}else gate.resolve();
  await rejected;assert.equal(receiptEffects,0,kind);assert.equal(f.state.events.filter(event=>event.type!=='permission_request').length,0,kind);assert.equal(f.state.session.delivered,undefined);assert.equal(replacement.session.delivered,undefined);if(kind==='permission')assert.equal(g.reg.lastEventAt,123);
 }
});

test('real bridged adaptive dispatch rechecks exact owner before checkpoint and final external call after awaits',async()=>{
 for(const cut of ['checkpoint','external']){
  const f=fixture(),g=f.acquire(),gate=deferred(),entered=deferred();let checkpoints=0,calls=0;
  const bridge={serverId:'external',toolName:'write'},item={name:'external_write',tier:'edit',tool:{function:{parameters:{}}}};
  Object.assign(f.context,{isControlPlaneToolName:()=>false,adaptiveSessionOptions:async()=>({session:null,desktopOverride:null}),adaptiveCatalogForMcp:async()=>({bridged:{route:{}},catalog:[item]}),resolveBridge:()=>bridge,
    keptToolArrives:async()=>null,RuyiHyperLink:{paidTool:()=>false},toolDisabledByPolicy:()=>'',bridgedToolTier:()=> 'edit',toolInvokeTierCovers:()=>true,toolArgsMissingRequired:()=>[],getBridgedClient:async()=>({callTool:async()=>{calls++;return{ok:true};}}),
    bridgedOfficeScriptGate:()=>null,bridgedWriteRelativePathArg:()=>null,bridgedReadPathGate:async()=>{if(cut==='checkpoint'){entered.resolve();await gate.promise;}return null;},journalBridgedWrite:async()=>{checkpoints++;},
    withToolArgsGuide:value=>value,PrivacyGateway:{assertSupported:()=>{},revalidateExecution:async(name,args)=>{if(cut==='external'){entered.resolve();await gate.promise;}return args;}}});
  const invoke=vm.runInContext(functionBlock(read('12-tool-dispatch.js'),'invokeAdaptiveMcpTool')+'\ninvokeAdaptiveMcpTool',f.context);f.state.onCall=(name,args,ctx)=>invoke('edit','external_write',{},ctx);
  const pending=f.request(g.token,rpc('tool_invoke_edit',{name:'external_write'}));await entered.promise;f.children.set('sid',{...g.reg});gate.resolve();await pending;
  assert.equal(checkpoints,cut==='checkpoint'?0:1,cut);assert.equal(calls,0,cut);
 }
});

test('an expired permission timer clears only its own prompt through command-core denial without stale pause or UI effects',async()=>{
 const f=fixture(),g=f.acquire(),timers=[],commands=[];f.state.config.autonomyPauseOnTimeout=true;f.context.driverAutoSessions.add('sid');g.reg.lastEventAt=123;
 Object.assign(f.context,{setTimeout:fn=>{timers.push(fn);return{};},nativeToolGate:()=> 'ask',runAutomaticInterventionDecision:(command,apply)=>{commands.push(command);apply();},settleIntervention:()=>{}});
 const ownerCheck=()=>{if(f.children.get('sid')!==g.reg)throw Error('lost exact owner');};const pending=f.context.cliPermissionService({sessionId:'sid',toolName:'Edit',input:{}},{ownerReg:g.reg,ownerCheck});
 const rejected=assert.rejects(pending,/lost exact owner/);await permissionEntry(pending,f.context.pendingPermissions,'perm_one');f.context.pendingPermissions.set('new_prompt',{sessionId:'sid'});f.children.set('sid',{...g.reg});timers[0]();await rejected;
 assert.equal(commands.length,1);assert.equal(commands[0].source,'clear_permission');assert.equal(commands[0].interventionId,'perm_one');assert.equal(f.context.pendingPermissions.has('perm_one'),false);assert.equal(f.context.pendingPermissions.has('new_prompt'),true);assert.equal(g.reg.pausePending,undefined);assert.equal(g.reg.lastEventAt,123);assert.deepEqual(f.state.events.map(x=>x.type),['permission_request']);
});

test('permission registration readiness propagates the original missing hook/rejection and refuses early settlement without spinning',async()=>{
 const f=fixture(),g=f.acquire();let turns=0;
 Object.assign(f.context,{setTimeout:()=>({}),nativeToolGate:()=> 'ask',permissionWaitMs:undefined});
 const pending=f.context.cliPermissionService({sessionId:'sid',toolName:'Edit',input:{}},{ownerReg:g.reg,ownerCheck:()=>{}});
 await assert.rejects(permissionEntry(pending,f.context.pendingPermissions,'perm_one',async()=>{turns++;}),/permissionWaitMs is not a function/);
 assert.ok(turns<16);assert.equal(f.context.pendingPermissions.size,0);const initialTurns=turns;
 const rejected=Error('original early rejection');await assert.rejects(permissionEntry(Promise.reject(rejected),new Map(),'perm_one',async()=>{turns++;}),error=>error===rejected);
 await assert.rejects(permissionEntry(Promise.resolve({behavior:'deny'}),new Map(),'perm_one',async()=>{turns++;}),/settled before registration/);
 await assert.rejects(permissionEntry(Promise.resolve({behavior:'deny'}),new Map([['perm_one',{}]]),'perm_one',async()=>{turns++;}),/settled before registration/);assert.equal(turns,initialTurns);
 await assert.rejects(permissionEntry(new Promise(()=>{}),new Map(),'perm_one',async()=>{turns++;}),/fixture turn bound/);assert.equal(turns,initialTurns+16);
});
test('generated MCP writes read the latest settings in order after a delayed probe or failed write', async () => {
 const writes = [], log = [];
 let version = 'old', release, started;
 const delayed = new Promise(resolve => { release = resolve; });
 const warming = new Promise(resolve => { started = resolve; });
 const context = vm.createContext({ ensureDirs: async () => {}, readConfig: async () => ({ version }), logEvent: item => log.push(item.kind),
   ensureDesktopMcpWarm: async cfg => { if (cfg.version === 'old') { started(); await delayed; } },
   commandForSelfMcp: () => ({}), mcpConfigFilePath: () => 'manifest', dataRoot: () => 'test', RUYI_MCP_SERVER_ID: 'ruyi',
   addExternalMcpServersToMap: (servers, cfg) => { servers.version = cfg.version; },
   atomicWriteJson: async (file, value) => { if (value.mcpServers.version === 'bad') throw Error('test write'); writes.push(value.mcpServers.version); },
 });
 const source = read('01-config.js');
 const generate = vm.runInContext('let mcpConfigGeneration = Promise.resolve();'+functionBlock(source,'writeGeneratedMcpConfig')+functionBlock(source,'generateMcpConfig')+';generateMcpConfig',context);
 const first = generate(); await warming;
 version = 'new'; const second = generate(); release();
 await Promise.all([first, second]); assert.deepEqual(writes, ['old','new']);
 version = 'bad'; await assert.rejects(generate(), /test write/);
 version = 'fixed'; await generate(); assert.deepEqual(writes, ['old','new','fixed']); assert.deepEqual(log, ['mcp_config_generation_failed']);
});

// 165 point 77: a component converts for twelve minutes. The turn of Claude Code hears nothing meanwhile, and its watchdog ended it after ten.
test('a tool of Ruyi that works for long keeps the turn of Claude Code alive, until it has answered', async () => {
 const f=fixture(),{token,reg}=f.acquire();let during=null;
 f.state.onCall=async()=>{reg.lastEventAt=1;for(const timer of f.state.timers.filter(row=>!row.cleared))timer.fn();during=reg.lastEventAt;return{ok:true};};
 const res=await f.request(token,rpc('file_read',{path:'a'}));assert.equal(last(res).result.isError,false,JSON.stringify(last(res)));
 assert.ok(during>1,'a sign of life while it works');reg.lastEventAt=1;for(const timer of f.state.timers.filter(row=>!row.cleared))timer.fn();assert.equal(reg.lastEventAt,1,'and none afterwards');
});
