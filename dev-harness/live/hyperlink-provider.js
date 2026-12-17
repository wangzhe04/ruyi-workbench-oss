'use strict';
// Opt-in. The default library check makes two bounded DeepSeek requests.
// --budget runs an independent preflight and a paired synthetic replay.
// Never pass the key as argv. No real assets or conversation text are sent.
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
    app=loadServerInternals(['RuyiHyperLink','RuyiMotionBrief','getPromptPack','toolCall','nativeToolSchema',
      'providerWireProtocol','providerPostJsonOnce','flushWorkbenchLogs']);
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
    const usage={};
    async function request(label='library',dialog=messages,offered=tools) {
      const body=wire.encodeMessages({model:provider.model,messages:dialog,stream:false});
      if (offered.length) wire.applyTools(body,offered);
      wire.applyOutputLimit(body,512);
      body.thinking={type:'disabled'};
      const r=await app.providerPostJsonOnce({url:wire.completionUrl(provider.baseUrl),headers:wire.requestHeaders(provider),
        body,timeoutMs:60000});
      if (!r.ok) { console.error('provider status',r.status||'offline'); throw Error(); }
      const u=r.parsed?.usage;
      if (u) {
        const row=Object.fromEntries(['prompt_tokens','completion_tokens','total_tokens','prompt_cache_hit_tokens',
          'prompt_cache_miss_tokens'].filter(k=>Number.isSafeInteger(u[k]) && u[k]>=0).map(k=>[k,u[k]]));
        usage[label]=row;
        console.log('USAGE',label,JSON.stringify(row));
      }
      return wire.decodeCompletion(r.parsed);
    }
    if (process.argv.includes('--budget')) {
      const caps=await app.toolCall('hyperlink',{action:'capabilities'},ctx);
      assert.equal(caps.ok,true);
      const guide=app.getPromptPack('zh-CN').capability.motionBrief;
      // Only the public, engine-independent rules. No host paths, user
      // instructions, sessions, history, real job IDs, keys or configuration.
      const dialog=[
        {role:'system',content:guide+' 已经查询过 capabilities。按下面的 brief 规则，只调用一次 hyperlink 做预检。缺少的场景数据不能虚构。'+JSON.stringify(caps.brief)},
        {role:'user',content:'角色要用两秒穿过狭窄过道，空间大小还没量。现在只做可行性预检，零生成，不要替我估宽度。'}];
      const plan=await request('preflight',dialog);
      assert.equal(plan.toolCalls.length,1);
      const call=plan.toolCalls[0];
      assert.equal(call.name,'hyperlink');
      const args=JSON.parse(call.rawArgs);
      assert.equal(args.action,'brief');
      const fieldNames=v=>Object.keys(v||{}).filter(k=>/^[a-zA-Z]{1,22}$/.test(k));
      console.log('PLAN keys',fieldNames(args.brief).join(','),'budget fields',fieldNames(args.brief?.budget).join(','));
      assert.equal(args.brief?.budget?.generations,0);
      assert.equal(args.brief?.space,undefined);
      const preflight=await app.toolCall('hyperlink',args,ctx);
      assert.equal(preflight.stage,'blocked');
      assert(preflight.reasons.includes('missing_space') && !preflight.next && preflight.executed===false);
      assert.equal(preflight.estimate.frameSteps,0);
      console.log('PASS missing passage dimensions stopped before dispatch');
      const count=8,winner=6;
      const candidates=Array.from({length:count},(_,i)=>{
        const index=i+1,eligible=index===winner,depth=eligible?0:index*.015;
        return {index,sha256:hash('synthetic-candidate-'+i),frames:60,fps:30,joints:77,
          status:eligible?'passed':'failed',eligible,score:99-index/2,checks:{biomechanics:'measured',
            space:eligible?'passed':'failed',criteria:'passed'},issueCount:eligible?0:1,
          issues:eligible?[]:[{metric:'spacePenetrationMetres',action:'review_space_collision',joint:'body',
            value:depth,limit:0,frames:[i+10,i+12]}],
          metrics:{maxContactDriftMetres:.022,maxPenetrationMetres:0,maxRootAcceleration:6.26,
            peakAngularSpeedDegrees:371.2,displacementMetres:1.9006,averageSpeedMetresPerSecond:.9664,
            turnDegrees:3.61,spaceMaxPenetrationMetres:depth,spaceMaxReachErrorMetres:null}};
      }).sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.score-a.score);
      const briefId=hash('synthetic-brief');
      const row={schema:'ruyi.hyperlink.v1',profile:'motion',state:'done',operation:'motion_audition',
        run:hash('synthetic-run').slice(0,32),jobId:hash('synthetic-job').slice(0,32),
        audition:{schema:'ruyi.motion.audition.v1',briefId,count,status:'passed',reviewRequired:true,
          eligibleCount:1,recommendedIndex:winner,candidates}};
      const full={ok:true,id:row.jobId,state:'done',rlink:row};
      const compact=app.RuyiMotionBrief.compact({id:briefId},row,{},false);
      assert.equal(compact.eligibility.recommendedIndex,winner);
      for (const [name,payload] of Object.entries({full,compact})) {
        const reply=await request(name,[{role:'user',content:'根据下方合成试镜结果，只有通过硬约束才可入围，风格分不能覆盖硬约束。仅回答推荐继续审片的候选号，纯十进制数字，无人可选写 0。\n'+JSON.stringify(payload)}],[]);
        assert.equal(reply.text.trim(),String(winner));
        assert(usage[name]?.prompt_tokens>0 && usage[name]?.completion_tokens>0);
      }
      assert(usage.full.prompt_tokens>usage.compact.prompt_tokens);
      console.log('PASS same shortlist decision, synthetic replay only, input token difference',
        usage.full.prompt_tokens-usage.compact.prompt_tokens);
      return;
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
    const final=await request('library-choice');
    assert.equal(final.text.trim(),String(seed+2));
    console.log('PASS DeepSeek Flash -> HyperLink library -> verified second candidate (synthetic data only)');
  } finally {
    await app?.flushWorkbenchLogs();
    if (path.dirname(tmp)===parent && path.basename(tmp).startsWith('ruyi-rlink-live-')) fs.rmSync(tmp,{recursive:true,force:true,maxRetries:3});
  }
}
main().catch(e=>{console.error('HyperLink live probe failed at',String(e.stack||'').split('\n').find(s=>s.includes('hyperlink-provider.js:'))?.match(/:\d+:\d+/)?.[0]||'initialization');process.exitCode=1;});
