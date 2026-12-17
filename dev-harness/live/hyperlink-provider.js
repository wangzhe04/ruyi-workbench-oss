'use strict';
// Opt-in, two bounded DeepSeek requests. Only synthetic candidate data and
// the public tool schema may leave the process. Never pass the key as argv.
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const crypto=require('node:crypto'), assert=require('node:assert/strict');
const { releaseEnvironment }=require('../lib/release-checks');
const { loadServerInternals }=require('../lib/server-internals');

async function main() {
  const keyFile=process.env.RUYI_HYPERLINK_LIVE_KEY_FILE;
  if (!keyFile) { console.log('SKIP: set RUYI_HYPERLINK_LIVE_KEY_FILE to opt in'); return; }
  if (process.env.RUYI_TEST_SERVER_JS) throw Error('Use the repository build.');
  delete process.env.RUYI_HYPERLINK_LIVE_KEY_FILE;
  const parent=path.resolve(os.tmpdir()), tmp=fs.mkdtempSync(path.join(parent,'ruyi-rlink-live-'));
  const data=path.join(tmp,'data'), cwd=path.join(tmp,'project'), registry=path.join(tmp,'components');
  let app;
  try {
    for (const dir of [data,cwd,registry]) fs.mkdirSync(dir);
    Object.assign(process.env,releaseEnvironment(path.join(tmp,'home'),data),{RUYI_TOOLBOX_HOME:tmp,RUYI_TOOLBOX_COMPONENTS_DIR:registry});
    fs.writeFileSync(path.join(registry,'kimodo.json'),JSON.stringify({schema:1,id:'kimodo',kind:'mcp',version:'2.0.0',
      run:{cwd,command:process.execPath,args:['--version']}}));
    const config={privacyModeV1:'off',toolbox:{autoDiscover:true},desktopMcp:{enabled:false,autodetect:false},
      autoImportMcpServers:false,externalMcpServers:[],stewardEnabledV1:false,schedulerEnabledV1:false,defaultWorkspace:cwd};
    fs.writeFileSync(path.join(data,'config.json'),JSON.stringify(config));
    app=loadServerInternals(['RuyiHyperLink','toolCall','nativeToolSchema','providerWireProtocol','providerPostJsonOnce','flushWorkbenchLogs']);
    const ctx={session:{id:'probe',cwd,mcpServers:['toolbox-kimodo']},config,workingDir:cwd};
    const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
    const id=crypto.randomBytes(16).toString('hex'), seed=crypto.randomInt(100000,999999);
    const artifacts=[1,2].map(n=>({type:'motion.clip',role:'master',candidate:n,path:'jobs/'+id+'/0'+n+'/motion.npz',
      fps:30,frames:60,joints:77,bytes:120,sha256:hash(id+n),seed:seed+n}));
    const receipt=await app.RuyiHyperLink.capture({schema:'ruyi.hyperlink.v1',profile:'motion',artifacts,
      checks:[{name:'artifact_integrity',status:'passed'}]},ctx,config);
    assert(receipt?.run);
    const provider={apiStyle:'chat',type:'openai-compat',baseUrl:'https://api.deepseek.com',
      model:'deepseek-flash',apiKey:fs.readFileSync(keyFile,'utf8').trim()};
    assert(/^sk-[A-Za-z0-9_-]+$/.test(provider.apiKey));
    const wire=app.providerWireProtocol(provider), messages=[{role:'user',content:
      'Use hyperlink with action library once. Return only the decimal seed of candidate 2. Do not guess.'}];
    const tools=[{type:'function',function:{name:'hyperlink',description:'Query the local animation candidate library.',parameters:app.nativeToolSchema('hyperlink')}}];
    async function request() {
      const body=wire.encodeMessages({model:provider.model,messages,stream:false});
      wire.applyTools(body,tools);
      wire.applyOutputLimit(body,512);
      body.thinking={type:'disabled'};
      const r=await app.providerPostJsonOnce({url:wire.completionUrl(provider.baseUrl),headers:wire.requestHeaders(provider),
        body,timeoutMs:60000});
      if (!r.ok) { console.error('provider status',r.status||'offline'); throw Error(); }
      return wire.decodeCompletion(r.parsed);
    }
    const first=await request(), calls=first.toolCalls;
    assert.equal(calls.length,1);
    const call=calls[0], args=JSON.parse(call.rawArgs);
    assert.equal(call.name,'hyperlink');
    assert.equal(args.action,'library');
    const result=await app.toolCall('hyperlink',args,ctx);
    assert(result.ok && result.items.length===2);
    messages.push({role:'assistant',content:null,tool_calls:[{id:call.id,type:'function',function:{name:call.name,arguments:call.rawArgs}}]},
      {role:'tool',tool_call_id:call.id,content:JSON.stringify(result.items.map(({candidate,seed})=>({candidate,seed})))});
    const final=await request();
    assert.equal(final.text.trim(),String(seed+2));
    console.log('PASS DeepSeek Flash -> HyperLink library -> verified second candidate (synthetic data only)');
  } finally {
    await app?.flushWorkbenchLogs();
    if (path.dirname(tmp)===parent && path.basename(tmp).startsWith('ruyi-rlink-live-')) fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});
  }
}
main().catch(e=>{console.error('HyperLink live probe failed at',String(e.stack||'').split('\n').find(s=>s.includes('hyperlink-provider.js:'))?.match(/:\d+:\d+/)?.[0]||'initialization');process.exitCode=1;});
