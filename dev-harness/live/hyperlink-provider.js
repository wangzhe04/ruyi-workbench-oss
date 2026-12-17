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
    if (process.argv[2]==='--dialogue-plan') {
      const file=process.argv[3];
      assert(file && path.isAbsolute(file) && file.endsWith('.json') && !fs.existsSync(file));
      const timing=[[0,1200],[1500,3300],[4800,9000]];
      const tc=ms=>'00:00:'+String(Math.floor(ms/1000)).padStart(2,'0')+','+String(ms%1000).padStart(3,'0');
      const subtitle=path.join(cwd,'timing.srt');
      fs.writeFileSync(subtitle,timing.map(([a,b],i)=>(i+1)+'\n'+tc(a)+' --> '+tc(b)+'\nlocal-only-'+i+'\n').join('\n'));
      const cue=(await app.RuyiHyperLink.asset(subtitle,ctx,config)).rlink.artifacts[0];
      const ref=receipt.artifacts[0].ref;
      const selected=await app.RuyiHyperLink.inspect({track:'dialogue',expectedRevision:0,ref,run:receipt.run,
        digest:receipt.digest,layers:[{ref,atMs:0},{ref:cue.ref,atMs:0}]},ctx,config,true);
      assert.equal(selected.revision,1);
      const caps=await app.toolCall('hyperlink',{action:'capabilities',query:'sequence'},ctx);
      assert(caps.brief?.dialogue);
      const response=await request('dialogue-plan',[
        {role:'system',content:'已有以下对话镜头规则和已选字幕。只调用一次 hyperlink(action=suggest) 做只读草案，不输出文本或代码。'+
          '使用完整的 suggestion.beats 数组，cueIndex 从零开始。不要转写字幕，没要求偏移就不要加。'+caps.brief.dialogue+
          ' Gestures: '+caps.brief.gestures.join(',')+'. Active track: dialogue, revision: 1, cueLayer: 1. Cue times ms: '+JSON.stringify(timing)},
        {role:'user',content:'给原创角色安排“等一下！你先别走。其实……我有一件事想告诉你。”三个字幕片段的动作。'+
          '第一句开始举右手示意停下，第二句开始迈一步，第二句结束时放下右手，第三句开始抬头。给我四个动作的时间草案。'}],
        [{type:'function',function:{...tools[0].function,description:'Draft a dialogue with action=suggest, track, revision and suggestion {mode:"dialogue",cueLayer,beats}.'}}]);
      assert.equal(response.toolCalls.length,1);
      const call=response.toolCalls[0],args=JSON.parse(call.rawArgs);
      assert.equal(call.name,'hyperlink');
      assert.equal(args.action,'suggest');
      assert.equal(args.track,'dialogue');
      assert.equal(args.revision,1);
      assert.equal(args.suggestion?.mode,'dialogue');
      const draft=await app.toolCall('hyperlink',args,ctx);
      assert(draft.ok && draft.precision==='cue' && draft.frames===270);
      assert.deepEqual(draft.brief.criteria,{stepsMin:1,stepsMax:1});
      assert(!JSON.stringify(draft).includes('local-only'));
      assert.deepEqual(draft.beats.map(b=>[b.cueIndex,b.edge,b.action,b.hand,b.sourceFrame,b.errorMs]),[
        [0,'start','stop-hand','right',0,0],[1,'start','step',undefined,45,0],
        [1,'end','lower-hand','right',99,0],[2,'start','look-up',undefined,144,0]]);
      const dry=await app.toolCall('hyperlink',{action:'brief',brief:draft.brief},ctx);
      assert.equal(dry.stage,'stop');
      assert.equal(dry.budget.limits.generations,0);
      assert.equal(dry.estimate.frameSteps,0);
      assert.equal(dry.next,undefined);
      const spec={brief:draft.brief,inputs:[],stages:['stop'],cost:dry.budget.used,
        timing:draft.beats,providerUsage:usage};
      fs.writeFileSync(file,JSON.stringify(spec,null,2)+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
      console.log('PASS synthetic dialogue -> four distinct acting cues -> 270 frames, no generation or edits.');
      return;
    }
    if (process.argv[2]==='--sequence-plan') {
      const file=process.argv[3];
      assert(file && path.isAbsolute(file) && file.endsWith('.json') && !fs.existsSync(file));
      const caps=await app.toolCall('hyperlink',{action:'capabilities',query:'sequence'},ctx);
      assert(caps.ok && caps.brief?.gestures?.includes('wave'));
      const dialog=[{role:'system',content:app.getPromptPack('zh-CN').capability.motionBrief+
        ' 已有连续镜头规则。调用一次 hyperlink(action=brief) 做只读预检，不输出文本或代码。只给用户指定的条件，不添速度或其它要求。'+JSON.stringify(caps.brief)},
        {role:'user',content:'给原创角色做一个连续十秒的镜头。依次走两步、加速跑、急停、向左转 65 至 105 度、右手挥手。每段两秒。只试库存，不生成、不修复、不渲染。'}];
      const response=await request('sequence-plan',dialog,[{type:'function',function:{...tools[0].function,
        description:'Preflight one continuous take with action=brief and brief.phases, including local inventory.'}}]);
      assert.equal(response.toolCalls.length,1);
      const call=response.toolCalls[0];
      assert.equal(call.name,'hyperlink');
      const args=JSON.parse(call.rawArgs);
      assert.equal(args.action,'brief');
      const raw=await app.toolCall('hyperlink',args,ctx);
      assert(raw.ok && raw.executed===false && raw.sequence?.frames===300);
      assert.equal(raw.budget.limits.generations,0);
      assert.equal(raw.budget.limits.candidates,0);
      assert.equal(raw.budget.limits.reviews,0);
      const {phases}=args.brief;
      assert.deepEqual(phases.map(p=>p.activity),['walk','run','stop','turn','interaction']);
      assert(phases.every(p=>p.seconds===2));
      assert.equal(phases[0].criteria?.stepsMin,2);
      assert.equal(phases[0].criteria?.stepsMax,2);
      assert.equal(phases[3].criteria?.turnMinDegrees,65);
      assert.equal(phases[3].criteria?.turnMaxDegrees,105);
      assert.equal(phases[4].gesture,'wave');
      assert.equal(phases[4].hand??'right','right');
      // Persist only these typed fields. The caller selects local inventory
      // and supplies the caps. The provider cannot authorize a new job.
      const cost={generations:0,candidates:0,repairs:0,reviews:0,auditions:1,frameSteps:0};
      const brief={phases,device:'cpu',budget:cost,returnNext:true};
      const spec={brief,inputs:[],cost,stages:['audition','stop'],providerUsage:usage};
      fs.writeFileSync(file,JSON.stringify(spec,null,2)+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
      console.log('PASS validated sequence timing, steps, turn, hand and zero generation. No engine calls.');
      return;
    }
    if (process.argv[2]==='--five-plan') {
      const file=process.argv[3];
      assert(file && path.isAbsolute(file) && file.endsWith('.json') && !fs.existsSync(file));
      const caps=await app.toolCall('hyperlink',{action:'capabilities',query:'actions'},ctx);
      assert(caps.ok && caps.brief?.supported?.includes('stop'));
      const dialog=[{role:'system',content:app.getPromptPack('zh-CN').capability.motionBrief+
        ' 已经拿到成套制作规则。按用户给出的顺序、数量、时长，必须直接调用一次 hyperlink 工具，action=brief 做只读预检。不输出文本或代码。'+JSON.stringify(caps.brief)},
        {role:'user',content:'给原创 Godot 角色做一套分开的待机、走路、跑步、急停和转身动作。只有急停两秒半，其他每条两秒。先从库里选，最多补一批、总共五条，只要候选清单，暂时不用预览或导入。'}];
      const plan=await request('five-plan',dialog,[{type:'function',function:{...tools[0].function,
        description:'Preflight independent clips with action=brief and brief.actions. Read-only, includes the local inventory.'}}]);
      console.log('CHECK five request',plan.toolCalls.length,'tools');
      assert.equal(plan.toolCalls.length,1);
      const call=plan.toolCalls[0];
      assert.equal(call.name,'hyperlink');
      const requestArgs=JSON.parse(call.rawArgs);
      assert.equal(requestArgs.action,'brief');
      const {actions}=requestArgs.brief;
      assert.deepEqual(actions,['idle','walk','run','stop','turn'].map(activity=>({activity,seconds:activity==='stop'?2.5:2})));
      const raw=await app.toolCall('hyperlink',{action:'brief',brief:requestArgs.brief},ctx);
      const given=requestArgs.brief.budget||{};
      console.log('PREFLIGHT',raw.stage||raw.code,(raw.reasons||[]).join(','),JSON.stringify({
        fieldCount:Object.keys(requestArgs.brief).length,budgetFields:Object.keys(given).length,
        numeric:Object.fromEntries(Object.keys(caps.brief.maximum).filter(k=>Number.isFinite(given[k])).map(k=>[k,given[k]]))
      }));
      assert.equal(raw.stage,'generate');
      assert.equal(raw.budget.limits.generations,1);
      assert.equal(raw.budget.limits.candidates,5);
      // Project and hardware policy never come from the provider.
      const cost={generations:1,candidates:5,repairs:0,reviews:0,auditions:5,frameSteps:7560};
      const brief={actions,device:'cpu',steps:24,seed:42,budget:cost,returnNext:true};
      const proposal=await app.toolCall('hyperlink',{action:'brief',brief},ctx);
      assert.equal(proposal.stage,'generate');
      assert.equal(proposal.estimate.frameSteps,7560);
      assert.equal(proposal.next.independent,5);
      assert.equal(proposal.executed,false);
      const spec={brief,inputs:[],cost,stages:['generate',...Array(5).fill('audition'),'shortlist'],
        sources:Array(5).fill('generated'),providerUsage:usage};
      fs.writeFileSync(file,JSON.stringify(spec,null,2)+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
      console.log('PASS validated five-action proposal. No engine calls.');
      return;
    }
    if (process.argv[2]==='--walk-plan') {
      // Export only the small, validated synthetic case for the isolated
      // economy harness. Its separate generation switch remains mandatory.
      const file=process.argv[3];
      assert(file && path.isAbsolute(file) && file.endsWith('.json') && !fs.existsSync(file));
      const caps=await app.toolCall('hyperlink',{action:'capabilities'},ctx);
      const dialog=[{role:'system',content:app.getPromptPack('zh-CN').capability.motionBrief+
        ' 已经拿到了 capabilities。action=brief 自带查库，预检时无需单独查库。项目坐标 Y 向上，前方是 +Z，起点在原点，30 帧每秒。'+
        '用 rootPath 记录首尾帧的位置，末帧索引是总帧数减一。顶层 prompt 只放一句简短英文动作描述，最多 30 个单词。' + JSON.stringify(caps.brief)},
        {role:'user',content:'给原创角色做一段两秒的自然走路动作，从起点走到正前方两米处。最多生成两个候选，只预览优选，先别导入。'}];
      let args;
      for (let step=0;step<3;step++) {
        const plan=await request('walk-plan-'+(step+1),dialog);
        assert.equal(plan.toolCalls.length,1);
        const call=plan.toolCalls[0];
        assert.equal(call.name,'hyperlink');
        args=JSON.parse(call.rawArgs);
        assert(['capabilities','library','brief'].includes(args.action));
        console.log('READ',args.action);
        if (args.action==='brief') break;
        const result=await app.toolCall('hyperlink',args,ctx);
        assert(result.ok);
        // The two dummy artifacts have no approved motion fidelity or rig.
        const content=args.action==='capabilities'?caps.brief:{usableMasters:result.items.filter(i=>i.skeleton).length};
        dialog.push({role:'assistant',content:null,tool_calls:[{id:call.id,type:'function',function:{name:call.name,arguments:call.rawArgs}}]},
          {role:'tool',tool_call_id:call.id,content:JSON.stringify(content)});
      }
      assert.equal(args.action,'brief');
      const {activity,seconds,rootPath}=args.brief;
      console.log('CHECK walk request',JSON.stringify({walk:activity==='walk',seconds:seconds===2,keys:Array.isArray(rootPath)?rootPath.length:0,
        frames:Array.isArray(rootPath)?rootPath.slice(0,8).map(p=>['frame','x','z'].map(k=>Number.isFinite(p[k])?p[k]:null)):[],
        promptLength:typeof args.prompt==='string'?args.prompt.length:0}));
      assert.equal(activity,'walk');
      assert.equal(seconds,2);
      assert.deepEqual(rootPath?.[0],{frame:0,x:0,z:0});
      assert.deepEqual(rootPath?.at(-1),{frame:59,x:0,z:2});
      assert(rootPath.length<=8 && rootPath.every(p=>p.x===0 && p.z>=0 && p.z<=2));
      assert.match(args.prompt,/^[A-Za-z0-9 .,!?()'\-]{10,420}$/);
      assert(/walk/i.test(args.prompt) && !/sk-|key|password|credential/i.test(args.prompt));
      // The local operator owns the ceilings and device selection. No
      // provider-supplied paths, costs, permissions or script fields survive.
      const brief={activity,seconds,rootPath,device:'cpu',steps:24,samples:2,seed:42,returnNext:true,
        budget:{generations:1,candidates:2,repairs:0,reviews:1,auditions:1,frameSteps:2880}};
      const proposal=await app.toolCall('hyperlink',{action:'brief',brief,prompt:args.prompt},ctx);
      assert.equal(proposal.stage,'generate');
      assert.equal(proposal.estimate.frameSteps,2880);
      assert.equal(proposal.executed,false);
      const spec={brief,prompt:args.prompt,inputs:[],cost:brief.budget,fullPreview:true,
        stages:['generate','audition','review','ready'],providerUsage:usage};
      fs.writeFileSync(file,JSON.stringify(spec,null,2)+'\n',{encoding:'utf8',flag:'wx',mode:0o600});
      console.log('PASS one natural request -> validated 60-frame walk, two-metre route. No engine calls.');
      return;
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
