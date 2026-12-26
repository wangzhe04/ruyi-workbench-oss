// Multi-action preflight shares the existing journal, identity, dispatch
// checks and per-tool approvals. A set is a shortlist of independent clips.
// Asset selection, repairs, playback and imports remain explicit operations.
const RuyiMotionSet=(()=>{
  const shape=RuyiMotionPolicy, intent=RuyiMotionIntent;
  const same=(a,b)=>a===b||!!a&&!!b&&typeof a==='object'&&typeof b==='object'&&
    Array.isArray(a)===Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&
    Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
  const maxima={...intent.maxima,generations:1,candidates:7,repairs:0,reviews:0,auditions:14};
  const capabilities={
    actions:'For 2–7 different standard moves use brief.actions instead of activity and prompt. Each item has activity, seconds (1–10) and optional style, criteria, loopMode, limits, groundMetres or biomechanics. Exact duration at 30 fps. No scene, props, path or custom text here. Use single briefs for those.',
    example:{action:'brief',brief:{actions:[{activity:'idle',seconds:2},{activity:'walk',seconds:2},{activity:'run',seconds:2},
      {activity:'stop',seconds:2.5},{activity:'turn',seconds:2}],budget:{generations:1,candidates:5,auditions:10},returnNext:true}},
    supported:shape.intents,maximum:maxima,
    settings:'Beside actions: steps 1 to 1000 (default 24), seed (42), device auto, cuda or cpu (auto), skeleton (somaskel77), refs and budget. Nothing else.',
    budget:'Place budget inside brief. Supply generations (0 or 1) and candidates (one per missing action, 7 maximum). If omitted the default is one batch and at most one new sample per requested activity. Use zero for both to check only existing clips.',
    use:'Use refs for a known pool (up to 12); otherwise scan matching local stock. One audition per activity with eligible stock. Generate missing actions together only if all fit, one sample per gap. Audition drafts separately. A shortlist still needs review. Check each selection with a single brief using its ref. No repair, preview or import in this budget.'
  };
  const descriptions={
    idle:'A person stands at ease, shifts their weight slightly, with arms lowered by their sides.',
    walk:'A person walks forward naturally, swinging their arms.',
    run:'A person runs straight forward with quick strides and swinging arms.',
    stop:'A person runs forward for a few steps, brakes quickly and comes to a standstill.',
    turn:'A standing person turns ninety degrees in place and comes to a stop.'
  };
  function compile(raw,quality,sha,wrong=()=>{}) {
    const shared=['steps','seed','device','skeleton','budget','refs'];
    const own=['activity','seconds','style','criteria','limits','groundMetres','loopMode','biomechanics'];
    if (!shape.fields(raw,['actions',...shared])) return wrong('actions','used only with '+shared.join(', '));
    if (!shape.list(raw.actions,7) || raw.actions.length<2) return wrong('actions','a list of 2 to 7 actions. For one action use activity and seconds instead');
    if (!shape.fields(raw.budget??{},Object.keys(maxima))) return wrong('budget','an object with only '+Object.keys(maxima).join(', '));
    const over=Object.entries(raw.budget||{}).find(([k,v])=>!shape.integer(v,0,maxima[k]));
    if (over) return wrong('budget.'+over[0],shape.whole(0,maxima[over[0]])+' for a set');
    const {actions,steps=24,seed=42,device='auto',skeleton='somaskel77',refs=[]}=raw;
    const rows=[];
    for (const [i,item] of actions.entries()) {
      const at='actions['+i+']', apart=['trajectoryXZ','grip','carriedBox','framesMin','framesMax'].find(k=>item?.criteria?.[k]!==undefined);
      if (!shape.fields(item,own)) return wrong(at,'an object with only '+own.join(', '));
      if (!shape.intents.includes(item.activity)) return wrong(at+'.activity',shape.oneOf(shape.intents)+' in a set');
      if (rows.some(r=>r.activity===item.activity)) return wrong(at+'.activity','different from the other actions');
      if (!shape.finite(item.seconds,1,10)) return wrong(at+'.seconds',shape.number(1,10));
      if (apart) return wrong(at+'.criteria.'+apart,'left out in a set. Use a single brief for it');
      const shares=new Set(['steps','seed','device','skeleton','refs']);
      const p=intent.compile({...item,steps,seed,device,skeleton,refs,samples:1,budget:{repairs:0,reviews:0}},undefined,quality,sha,undefined,
        (field,limit)=>wrong(shares.has(field.split('[')[0])?field:at+'.'+field,limit));
      if (!p) return;
      rows.push({activity:p.activity,style:p.style,frames:p.frames,seconds:p.seconds,checks:p.checks});
    }
    const total=rows.reduce((n,r)=>n+r.frames,0);
    const budget={generations:1,candidates:rows.length,repairs:0,reviews:0,auditions:rows.length*2,
      frameSteps:total*steps,...raw.budget};
    if ((!budget.generations || !budget.candidates) && raw.budget?.frameSteps===undefined) budget.frameSteps=0;
    return {version:1,actions:rows,steps,seed,device,skeleton,refs,budget};
  }
  const part=(p,r)=>({...r,steps:p.steps,seed:p.seed,device:p.device,skeleton:p.skeleton,refs:p.refs,budget:p.budget,
    purpose:r.activity==='slide'?'slide':'general'});
  function blockers(p) {
    return p.actions.flatMap(r=>intent.blockers(part(p,r)).map(reason=>({activity:r.activity,reason})));
  }
  async function stock(p,{search,candidate,unnamed}) {
    const explicit=p.refs.length>0, keys=explicit?new Set(p.refs):undefined;
    const sizes=new Set(p.actions.map(r=>r.frames));
    const result=await search({action:'library',skeleton:p.skeleton,limit:40},keys,sizes);
    if (!result?.ok) return;
    const inputs=explicit?p.refs:result.items.filter(m=>sizes.has(m.frames)).map(m=>m.ref);
    const pool=[],labels=new Map();
    for (const ref of inputs) {
      const x=await (explicit?candidate:unnamed)(ref);
      if (!x || x.skeleton!==p.skeleton || !sizes.has(x.frames) || pool.some(m=>m.sha256===x.sha256)) {
        if (explicit) return;
        continue;
      }
      pool.push(x);
      const m=result.items.find(i=>i.ref===ref);
      const tags=[m?.biomechanics?.activity,m?.catalog?.category,...(m?.catalog?.tags||[])];
      labels.set(x,tags.filter(t=>typeof t==='string').map(t=>t.trim().toLowerCase()));
    }
    // Leave room for rare durations and tagged motions when the twelve
    // newest masters happen to all be e.g. different drafts of the walk.
    // Tags can change evaluation order but can never pass an audition.
    const sources=[];
    if (pool.length>12) {
      for (const role of p.actions) {
        const group=pool.filter(m=>m.frames===role.frames && !sources.includes(m));
        const preferred=group.find(m=>labels.get(m).includes(role.activity))||group[0];
        if (preferred) sources.push(preferred);
      }
    }
    for (const m of pool) if (sources.length<12 && !sources.includes(m)) sources.push(m);
    const scanned=result.items.length,total=result.total;
    return {sources,coverage:{scanned,total,considered:sources.length,truncated:total>scanned || pool.length>12}};
  }
  // Never combine the segments into one long animation. Verify the receipt's
  // ordinal, independent sample count, frame count and rig before ranking.
  function batch(p,missing) {
    const segments=[];
    let model;
    for (const r of missing) {
      const item=part(p,r), text=descriptions[r.activity]||intent.promptFor(item);
      const spec=intent.generation(item,1,0,text);
      if (!spec) return;
      model=spec.model;
      segments.push(spec.segments[0]);
    }
    return {segments,device:p.device,model,seed:p.seed,steps:p.steps,samples:1,review:false,
      ...(segments.length>1?{promptBatch:{maxSeconds:900}}:{})};
  }
  // Dynamic programming over at most 7 action bits, not permutations of 12
  // files. Prefer coverage to score. A distinct SHA can enter a match once.
  function assign(items,choices) {
    const edges=new Map();
    for (const [i,options] of choices.entries()) for (const option of options) {
      const key=option.master.sha256;
      if (!edges.has(key)) edges.set(key,[]);
      edges.get(key).push({i,...option});
    }
    const states=new Map([[0,{score:0,edges:[]}]]);
    for (const group of edges.values()) {
      for (const [mask,state] of [...states]) for (const edge of group) {
        const bit=1<<edge.i;
        if (mask&bit) continue;
        const next=mask|bit,score=state.score+(edge.pick.score??0);
        if (!states.has(next) || states.get(next).score<score)
          states.set(next,{score,edges:[...state.edges,edge]});
      }
    }
    const [best]=[...states.values()].sort((a,b)=>b.edges.length-a.edges.length || b.score-a.score);
    for (const {i,master,pick} of best.edges) select(items[i],master,pick);
    return new Set(best.edges.map(e=>e.master.sha256));
  }
  function select(item,master,pick) {
    Object.assign(item,{status:'shortlisted',ref:master.ref,sha256:master.sha256,
      ...(pick.metrics?.footClearance?{footClearance:pick.metrics.footClearance}:{}),
      ...(master.candidate?{candidate:master.candidate}:{}),score:pick.score,intent:pick.intent.status});
  }
  async function decide(id,state,{candidate,shortfall,unclear,criteriaPassed,hash,zero,schema,delivered,schedule,resolvePin}) {
    const {plan:{intent:p,sources},history,used}=state;
    const items=p.actions.map(r=>({activity:r.activity,frames:r.frames,status:'pending'}));
    const estimate={unit:'frame_steps',steps:p.steps,candidates:0,frameSteps:0,previewCap:0,providerTokens:null};
    const output={ok:true,schema,briefId:id,executed:false,step:history.length+1,items,
      reviewRequired:true,budget:{limits:p.budget,used},estimate,stockCount:sources.length,
      coverage:state.plan.coverage||{scanned:sources.length,total:sources.length,considered:sources.length,truncated:false}};
    const stop=(stage,...reasons)=>({output:{...output,stage,reasons}});
    const issues=blockers(p), pins=new Map();
    for (const r of p.actions) {
      if (!r.checks.criteria?.pinTargets) continue;
      const pin=resolvePin?await resolvePin(r.checks.criteria.pinTargets.source):null;
      pins.set(r.activity,pin);
      if (!pin) issues.push({activity:r.activity,reason:'pin_source_unavailable'});
      else if (pin.skeleton!=='somaskel77' || pin.fps!==30)
        issues.push({activity:r.activity,reason:'unsupported_rig'});
    }
    if (issues.length) {
      output.blockers=issues;
      return stop('blocked',...new Set(issues.map(x=>x.reason)));
    }
    // Ends the set. What is wrong with a clip already shortlisted is said even if others are still missing.
    // Before the stock is assigned there is none, so it is said of the takes the user named.
    let seen;
    const conclude=async(stage,...reasons)=>{
      const flawed=[],vague=[],codes=new Set();
      const describe=async(label,ref)=>{
        const short=await shortfall(ref);
        if (await unclear(ref)) vague.push(label);
        if (short.misses.length) flawed.push([label,short.misses]);
        for (const code of short.codes) codes.add(code);
        return short.codes[0];
      };
      if (!seen && p.refs.length) for (const [i,m] of sources.entries()) await describe('Named clip '+(i+1),m.ref);
      for (const item of items.filter(i=>i.status==='shortlisted')) {
        const delivery=await describe('The '+item.activity+' clip',item.ref);
        if (delivery) item.delivery=delivery;
      }
      const result=stop(stage,...reasons,...codes);
      const notes=[...(flawed.length?[RuyiMotionEvidence.unmetNote(flawed)]:[]),...(vague.length?[RuyiMotionEvidence.unclearNote(vague)]:[])];
      if (notes.length) result.notes=result.output.guidance=notes;
      return result;
    };
    const choices=items.map(()=>[]);
    let cursor=0;
    // Replay the recipe in order. In particular, never infer a role from a
    // filename or from the number of successfully materialized candidates.
    const consume=async(tool,args,cost)=>{
      const entry=history[cursor++];
      if (!entry) return {};
      const {claim,row}=entry;
      if (claim.tool!==tool || claim.fingerprint!==hash({tool,args}) || hash(claim.cost)!==hash({...zero(),...cost}))
        return {halt:stop('stop','scope_changed')};
      output.last={jobId:claim.jobId,run:claim.run,tool:claim.tool,state:row?.state||'unknown'};
      if (!row || ['running','submitting','cancelling','unknown'].includes(row.state)) {
        output.next={tool:'kimodo_status',arguments:{id:claim.jobId,rlinkWait:120,
          rlinkBrief:{id,step:claim.step,signature:claim.signature}}};
        return {halt:stop('resume')};
      }
      if (!delivered(row) || row.operation!==tool) return {halt:await conclude('stop','retry_blocked')};
      return {row};
    };
    const enough=cost=>{
      const names=Object.keys(cost).filter(key=>used[key]+cost[key]>p.budget[key]);
      if (names.length) output.budget.exhausted=names;
      return !names.length;
    };
    const audition=async(r,pool,source)=>{
      const item=items.find(i=>i.activity===r.activity);
      const pinSpec=r.checks.criteria?.pinTargets;
      const pin=pinSpec?pins.get(r.activity)??null:null;
      if (pinSpec && (!pin || pin.skeleton!=='somaskel77' || pin.fps!==30))
        return stop('blocked',pin?'unsupported_rig':'pin_source_unavailable');
      const motions=pool.map(x=>x.path),expectedSources=Object.fromEntries(pool.map(x=>[x.path,x.sha256]));
      if (pin) {
        if (expectedSources[pin.path]!==undefined && expectedSources[pin.path]!==pin.sha256)
          return stop('stop','scope_changed');
        expectedSources[pin.path]=pin.sha256;
      }
      const args={...r.checks,motions,briefId:id,expectedSources},cost={auditions:1};
      const {halt,row}=await consume('motion_audition',args,cost);
      if (halt) return halt;
      if (!row) {
        if (!enough(cost)) return stop('stop','insufficient_budget');
        output.checking=r.activity;
        return schedule(output,'audition',source==='library'?'verify_existing':'verify_generated',
          'motion_audition',{motions},args,cost);
      }
      const a=row.audition;
      const pinInPool=!!pin && pool.some(x=>x.path===pin.path);
      if (!a || a.briefId!==id || a.intent!==r.activity || a.reference || a.count!==pool.length ||
          row.sources?.length!==pool.length+Number(pin&&!pinInPool) ||
          pool.some((x,i)=>x.path!==row.sources[i] || row.sourceHashes?.[x.path]!==x.sha256) ||
          pin && !pinInPool && (row.sources?.[pool.length]!==pin.path || row.sourceHashes?.[pin.path]!==pin.sha256))
        return stop('stop','scope_changed');
      if (pin) {
        if (!a.pinTargets || !same(a.pinTargets.keys,pinSpec.keys) ||
            a.pinTargets.sourceSha256!==pin.sha256 || a.pinTargets.frames!==pin.frames ||
            a.pinTargets.fps!==30 || a.pinTargets.skeleton!=='somaskel77' ||
            row.sourceHashes?.[pin.path]!==pin.sha256) return stop('stop','scope_changed');
      } else if (a.pinTargets!==undefined) return stop('stop','scope_changed');
      item.audition=row.run;
      item.source=source;
      const pick=a.candidates.find(c=>c.index===a.recommendedIndex);
      for (const c of a.candidates) {
        const m=pool[c.index-1];
        if (!m || m.sha256!==c.sha256 || c.frames!==undefined && (m.frames!==c.frames || m.fps!==c.fps) ||
            c.eligible && (c.frames!==r.frames || c.status!=='passed' || c.checks.criteria!=='passed' ||
              !c.checks.biomechanics || r.checks.biomechanics.limits?.some(rule=>rule.kind==='hard') && c.checks.biomechanics!=='passed' ||
              !criteriaPassed(c,r.checks.criteria,r.checks.groundMetres))) return stop('stop','scope_changed');
      }
      if (a.status==='passed' && pick?.eligible && pick.intent?.status==='supported') {
        if (source==='library') {
          for (const c of a.candidates) if (c.eligible && c.intent?.status==='supported')
            choices[items.indexOf(item)].push({master:pool[c.index-1],pick:c});
          item.status='matching';
          return;
        }
        const master=pool[pick.index-1];
        if (seen.has(master.sha256)) {
          item.status='duplicate_master';
          return;
        }
        seen.add(master.sha256);
        select(item,master,pick);
        return;
      }
      if (a.status==='inconclusive' || a.candidates.every(c=>c.intent?.status==='inconclusive' ||
          c.issues.some(i=>i.action==='missing_evidence' || i.action==='sparse_evidence'))) {
        item.status='missing_evidence';
      } else {
        item.status=a.eligibleCount?'intent_unconfirmed':'hard_failure';
      }
    };
    for (const m of sources) {
      const x=await candidate(m.ref);
      if (!x || hash(x)!==hash(m)) return stop('blocked','source_unavailable');
    }
    for (const r of p.actions) {
      const pool=sources.filter(x=>x.frames===r.frames);
      if (pool.length) {
        const result=await audition(r,pool,'library');
        if (result) return result;
      }
    }
    seen=assign(items,choices);
    for (const item of items) if (item.status==='matching') item.status='duplicate_master';
    const missing=p.actions.filter((r,i)=>!['shortlisted','missing_evidence'].includes(items[i].status));
    if (missing.length) {
      const frames=missing.reduce((n,r)=>n+r.frames,0);
      const cost={generations:1,candidates:missing.length,frameSteps:frames*p.steps};
      const args=batch(p,missing);
      if (!args) return stop('stop','unsupported_rig');
      const {halt,row}=await consume('kimodo_generate',args,cost);
      if (halt) return halt;
      if (!row) {
        Object.assign(estimate,{frames,candidates:missing.length,frameSteps:cost.frameSteps});
        output.missing=missing.map(r=>r.activity);
        if (!enough({...cost,auditions:missing.length})) return conclude('stop','insufficient_budget');
        const next=schedule(output,'generate','no_match','kimodo_generate',{segments:args.segments},args,cost,
          {model:args.model,seed:args.seed,independent:missing.length});
        if (next.output.next) return next;
        // Nothing can be made here. The matches that were found stay, with what is wrong with them.
        const end=await conclude(next.output.stage,...next.output.reasons);
        end.notes=end.output.guidance=[...(end.notes||[]),...next.notes];
        return end;
      }
      const masters=row.artifacts.filter(a=>a.role==='master');
      if (masters.length!==missing.length || (missing.length>1?row.promptBatch?.count!==missing.length:!!row.promptBatch))
        return stop('stop','scope_changed');
      for (const [index,r] of missing.entries()) {
        const m=await candidate(masters[index].ref);
        if (!m || m.candidate!==index+1 || m.skeleton!==p.skeleton || m.frames!==r.frames)
          return stop('stop','scope_changed');
        const result=await audition(r,[m],'generated');
        if (result) return result;
      }
    }
    if (cursor!==history.length) return stop('stop','scope_changed');
    const reasons=[...new Set(items.filter(i=>i.status!=='shortlisted').map(i=>i.status))];
    return conclude(...(reasons.length?['stop',...reasons]:['shortlist','review_required']));
  }
  return Object.freeze({compile,stock,blockers,decide,capabilities,maxima});
})();
