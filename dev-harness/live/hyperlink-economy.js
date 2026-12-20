'use strict';
// Opt-in integration with a disposable Motion 2 registry and generated test
// assets. It can submit CPU analysis, local corrections and Blender previews.
// Inference additionally requires --allow-generation. No provider or uploads.
// Usage: node dev-harness/live/hyperlink-economy.js <registry> <case.json>
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {releaseEnvironment}=require('../lib/release-checks');
const {loadServerInternals}=require('../lib/server-internals');
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
const checked=result=>{assert.equal(result?.ok,true,JSON.stringify(result).slice(0,550));return result;};
async function main() {
  const [registry,fixture,permission]=process.argv.slice(2);
  const spec=JSON.parse(fs.readFileSync(fixture,'utf8').replace(/^\uFEFF/,''));
  const root=fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()),'ruyi-rlink-economy-'));
  const [data,home,cwd,components]=['data','home','work','components'].map(n=>path.join(root,n));
  for (const f of [data,home,cwd,components]) fs.mkdirSync(f);
  fs.copyFileSync(path.resolve(registry,'components','kimodo.json'),path.join(components,'kimodo.json'));
  for (const key of Object.keys(process.env)) if (/KEY|TOKEN|AUTH|SECRET|PASSWORD|CREDENTIAL/i.test(key)) delete process.env[key];
  Object.assign(process.env,releaseEnvironment(home,data),{RUYI_TOOLBOX_HOME:root,RUYI_TOOLBOX_COMPONENTS_DIR:components,
    RUYI_HYPERLINK:'1',HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'});
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({privacyModeV1:'off',toolbox:{autoDiscover:true},
    desktopMcp:{enabled:false,autodetect:false},externalMcpServers:[],stewardEnabledV1:false,schedulerEnabledV1:false,
    autoImportMcpServers:false,defaultWorkspace:cwd}));
  const load=()=>loadServerInternals(['readConfig','toolCall','invokeAdaptiveMcpTool','killAllMcpClients','flushWorkbenchLogs']);
  let app=load();
  const ctx={workingDir:cwd,session:{id:'economy',cwd,mcpServers:['toolbox-kimodo']},config:await app.readConfig()};
  const mcp=(tool,args)=>app.invokeAdaptiveMcpTool('exec','toolbox_kimodo__'+tool,args,ctx);
  const inspect=args=>app.toolCall('hyperlink',args,ctx);
  const stop=async()=>{await app.killAllMcpClients();await app.flushWorkbenchLogs();};
  const start=Date.now();
  try {
    const refs=[],masters=new Map();
    const retain=result=>{
      for (const a of result.rlink.artifacts||[])
        if (a.role==='master' && a.type==='motion.clip') masters.set(a.ref,{...a,id:result.id});
      return result;
    };
    const masterRef=async({id,candidate=1,mastersOnly=false})=>{
      assert.match(id,/^[a-f0-9]{32}$/);
      const status=retain(checked(await mcp('kimodo_status',{id,...(mastersOnly?{scope:'masters'}:{})})));
      const asset=status.rlink.artifacts.find(a=>a.role==='master' && (a.candidate||1)===candidate);
      assert(asset);
      return asset.ref;
    };
    for (const item of spec.inputs||[]) refs.push(await masterRef(item));
    for (const id of spec.reusedPreviews||[]) {
      assert.match(id,/^[a-f0-9]{32}$/);
      assert.equal(checked(await mcp('kimodo_status',{id})).rlink.operation,'kimodo_review');
    }
    const brief={...spec.brief,...(refs.length && !spec.discover?{refs}:{}),
      ...(spec.reference?{referenceRef:await masterRef(spec.reference)}:{})};
    const preview=()=>inspect({action:'brief',brief,...(spec.prompt?{prompt:spec.prompt}:{})});
    let plan=checked(await preview());
    const id=plan.briefId,stages=[],jobs=[];
    let compactBytes=0,fullBytes=0,restarts=0,modelCalls=0,inlineSteps=0;
    for (let i=0;i<=19;i++) {
      stages.push(plan.stage);
      console.log('STAGE',plan.stage,plan.reasons.join(','),plan.audition?.eligible,plan.audition?.total,plan.candidate||'');
      if (!plan.next) break;
      const {tool,arguments:input}=plan.next;
      assert(['motion_audition','motion_compose','kimodo_review','kimodo_generate','kimodo_status'].includes(tool));
      if (tool==='kimodo_generate') {
        assert.equal(permission,'--allow-generation');
        assert.equal(brief.device,'cpu');
        assert.equal(++modelCalls,1);
      }
      let ack=checked(await mcp(tool,{...input,rlinkWait:180}));
      let polls=0;
      while (ack.pending && polls++<8) {
        assert.equal(ack.next.tool,'kimodo_status');
        ack=checked(await mcp(ack.next.tool,ack.next.arguments));
      }
      assert.equal(ack.state,'done');
      assert.equal(ack.briefId,id);
      jobs.push(ack.id);
      const full=retain(checked(await mcp('kimodo_status',{id:ack.id})));
      assert.equal(full.rlink.operation,tool==='kimodo_status'?'kimodo_review':tool);
      compactBytes+=bytes(ack);
      fullBytes+=bytes(full);
      const measured=full.rlink.audition;
      const clip=full.rlink.artifacts.find(a=>a.role==='master');
      if (brief.suggestTimeMap && measured) {
        const advice=measured.timeMapSuggestion;
        assert.equal(advice?.advisoryOnly,true);
        assert.equal(advice.sourceSha256,masters.get(refs[0]).sha256);
        assert.deepEqual(advice.authorization,brief.suggestTimeMap);
        if (spec.advice) assert.equal(advice.reason,spec.advice);
        console.log('ADVICE',JSON.stringify({status:advice.status,reason:advice.reason,count:advice.trialCount,
          before:advice.before,after:advice.after,offset:advice.maxRootOffsetMetres}));
      }
      if (brief.timeMap && clip) {
        assert.deepEqual(full.rlink.settings.timeMap,brief.timeMap);
        assert.equal(clip.sourceSha256,masters.get(refs[0]).sha256);
        assert.equal(clip.timeMap.status,spec.timing||'applied');
        console.log('TIMING',JSON.stringify({status:clip.timeMap.status,reason:clip.timeMap.reason,
          hold:clip.timeMap.holdFrames,regressions:clip.timeMap.regressions,offset:clip.timeMap.maxRootOffsetMetres}));
      }
      if (brief.patch && clip) {
        assert.equal(full.rlink.sourceHashes[full.rlink.replaceRange.source],masters.get(refs[0]).sha256);
        for (const [k,v] of Object.entries(brief.patch)) assert.equal(full.rlink.replaceRange[k],v);
        assert.equal(full.rlink.replaceRange.generatedFrames*brief.steps,ack.budget.used.frameSteps);
      }
      if (brief.phases && measured) {
        assert.equal(measured.phaseCount,brief.phases.length);
        console.log('PHASES',JSON.stringify(measured.candidates.map(c=>({index:c.index,eligible:c.eligible,
          cues:c.phases.map(p=>[p.index,p.status,p.intent?.status,p.gesture?.status,p.metrics.steps])}))));
      }
      console.log('EVIDENCE',JSON.stringify({tool,id:ack.id,bytes:[bytes(ack),bytes(full)],ms:full.rlink.timing?.totalMs,
        ...(measured?{counts:[measured.eligibleCount,measured.count],first:measured.recommendedIndex,
          peak:measured.candidates[0].metrics,issues:measured.candidates[0].issues,
          style:measured.candidates[0].reference,selection:measured.candidates[0].selectionScore}:{}),
        ...(clip?{frames:clip.frames,sha256:clip.sha256,scene:clip.scene?.status,space:clip.space?.status,
          pose:clip.biomechanics?.status,repair:clip.scene?.repair?.status}:{})}));
      // A new host instance must reconstruct state without the preview cache.
      if (!restarts++ && spec.restart!==false) {
        await stop();
        app=load();
        ctx.config=await app.readConfig();
      }
      const replay=await mcp(tool,{...input,rlinkWait:0});
      assert.equal(replay.ok,false,'A stale ticket must not dispatch work');
      assert.equal(replay.code,'rlink.brief');
      const refreshed=checked(await inspect({action:'brief',brief:{id,...(brief.returnNext?{returnNext:true}:{})},
        ...(spec.prompt?{prompt:spec.prompt}:{})}));
      if (brief.returnNext) {
        assert.equal(ack.stage,refreshed.stage);
        assert.deepEqual(ack.next,refreshed.next);
        assert.deepEqual(ack.preview,refreshed.preview);
        assert.deepEqual(ack.coverage,refreshed.coverage);
        assert.deepEqual(ack.previews,refreshed.previews);
        assert.deepEqual(ack.phases,refreshed.audition?.phases);
        for (const field of ['timeMapSuggestion','timeMap','patch']) assert.deepEqual(ack[field],refreshed[field]);
        if (!ack.next) assert.deepEqual(ack.items,refreshed.items);
        assert.deepEqual(ack.budget,refreshed.budget);
        assert.equal(ack.candidate,refreshed.candidate);
        inlineSteps++;
        plan={...ack,executed:false,audition:refreshed.audition};
      } else plan=refreshed;
    }
    assert.deepEqual(stages,spec.stages);
    assert.equal(plan.reviewRequired,true);
    assert.equal(plan.executed,false);
    for (const [k,n] of Object.entries(spec.cost||{})) assert.equal(plan.budget.used[k],n,k);
    if (spec.winner!==undefined) assert.equal(plan.candidate,refs[spec.winner-1]);
    if (spec.reference) assert.equal(plan.reference?.status,spec.referenceStatus||'ready');
    if (spec.eligible!==undefined) assert.equal(plan.audition?.eligible,spec.eligible);
    if (spec.fullPreview!==undefined) assert.equal(plan.coverage?.full??plan.preview?.full,spec.fullPreview);
    if (spec.reasons) assert.deepEqual(plan.reasons,spec.reasons);
    if (spec.ranges) {
      assert.deepEqual(plan.previews.map(a=>[a.startFrame,a.endFrame]),spec.ranges);
      assert.equal(plan.coverage.reviewedFrames,spec.ranges.at(-1)[1]);
      assert.equal(plan.coverage.full,plan.coverage.reviewedFrames===plan.coverage.frames);
      assert.equal(plan.coverage.full,!plan.coverage.pending.length);
    }
    if (spec.expectedPreview) assert.equal(jobs.at(-1),spec.expectedPreview);
    const repeated=checked(await preview());
    assert.equal(repeated.stage,plan.stage);
    assert.deepEqual(repeated.budget.used,plan.budget.used);
    assert.equal(repeated.briefId,id);
    assert.deepEqual(repeated.coverage,plan.coverage);
    if (jobs.length) {
      const ledger=checked(await inspect({action:'brief',brief:{costs:[id,id]}}));
      const bill=ledger.costs;
      assert.equal(ledger.executed,false);
      assert.equal(bill.providerTokens,null);
      assert.deepEqual(bill.reserved,plan.budget.used);
      assert.equal(bill.briefs.length,1);
      assert.equal(bill.jobs,Object.entries(bill.reserved).filter(([k])=>!['frameSteps','candidates'].includes(k))
        .reduce((n,[,v])=>n+v,0));
      assert.equal(bill.states.unresolved,0);
      if (spec.timing==='reverted') assert.equal(bill.timingEdits.rolledBack,1);
      if (spec.advice==='improved_stop') assert.equal(bill.timingEdits.proposals,1);
      console.log('COSTS',JSON.stringify({jobs:bill.jobs,timed:bill.engine.measuredJobs,ms:bill.engine.summedMs,
        batch:bill.batch,checks:bill.auditions,generated:bill.generation}));
    }
    if (brief.phases) assert.deepEqual(repeated.audition?.phases,plan.audition?.phases);
    for (const field of ['timeMapSuggestion','timeMap','patch']) {
      assert.deepEqual(repeated[field],plan[field]);
      if (brief[field==='timeMapSuggestion'?'suggestTimeMap':field]) assert.equal(plan[field]?.sourceRef,refs[0]);
    }
    if (brief.actions) {
      assert.deepEqual(repeated.items,plan.items);
      assert.deepEqual(plan.items.map(r=>r.activity),brief.actions.map(r=>r.activity));
      if (spec.sources) assert.deepEqual(plan.items.map(r=>r.source),spec.sources);
      const shortlist=plan.items.filter(i=>i.status==='shortlisted');
      const taken=new Set();
      console.log('SELECTION',JSON.stringify(plan.items.map(({activity,status,source,score,ref})=>
        ({activity,status,source,score,ordinal:masters.get(ref)?.candidate}))));
      const actions=[];
      for (const item of shortlist) {
        const take=masters.get(item.ref);
        assert(take && item.intent==='supported' && take.frames===item.frames);
        assert.match(take.path,/^jobs\/[a-f0-9]{32}\/(?:\d\d\/)?motion\.npz$/);
        assert.match(take.sha256,/^[a-f0-9]{64}$/);
        assert(!taken.has(take.sha256));
        taken.add(take.sha256);
        actions.push({name:item.activity[0].toUpperCase()+item.activity.slice(1),path:take.path,sha256:take.sha256});
      }
      const requested=process.argv.slice(4).find(v=>v.startsWith('--selection='));
      if (requested) {
        const target=requested.slice(12);
        assert(path.isAbsolute(target) && target.endsWith('.json'));
        assert.equal(plan.stage,'shortlist');
        assert.deepEqual(actions.map(r=>r.name).sort(),['Idle','Run','Stop','Turn','Walk']);
        fs.writeFileSync(target,JSON.stringify({schema:'ruyi.motion.selection.v1',actions},null,2)+'\n',
          {encoding:'utf8',flag:'wx',mode:0o600});
      }
    }
    assert.equal((await inspect({action:'tracks'})).tracks?.length||0,0);
    assert(fullBytes>compactBytes || !jobs.length);
    console.log('PASS',JSON.stringify({stages,jobs,cost:plan.budget.used,compactBytes,fullBytes,inlineSteps,
      durationMs:Date.now()-start,preview:plan.preview,coverage:plan.coverage,reviewRequired:plan.reviewRequired}));
  } finally {
    await stop();
    if (path.dirname(root)===fs.realpathSync.native(os.tmpdir()) && path.basename(root).startsWith('ruyi-rlink-economy-') &&
        fs.realpathSync.native(root)===root) fs.rmSync(root,{recursive:true,force:true,maxRetries:5});
  }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
