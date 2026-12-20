// Both the quick proposal and the saved plan must propagate every input edge.
// A disjoint direct slice can still be affected through a second parent.
function hyperlinkAffectedBranches({rows,byFrom},old,next,{reuseCandidate,missesEdit,ctx,maxNodes=Infinity}) {
  const edit=next.row.replaceRange;
  const verified=edit?.source===old.a.path && next.row.sourceHashes?.[old.a.path]===old.a.sha256;
  const queue=[old.row.run], seen=new Set(queue), kinds=new Map();
  for (let i=0;i<queue.length;i++) {
    ctx.signal?.throwIfAborted();
    for (const e of byFrom.get(queue[i])||[]) {
      if (!['input','editorial'].includes(e.kind) || e.to===next.row.run || e.to===old.row.run ||
          i===0 && e.ref!==old.a.ref || !rows.has(e.to)) continue;
      const row=rows.get(e.to);
      if (e.kind==='editorial') {
        if (!kinds.has(e.to)) kinds.set(e.to,'editorial');
      } else if (!i && reuseCandidate(row) && (old.a.sha256===next.a.sha256 ||
          verified && e.spans?.length && e.spans.every(s=>missesEdit(s,edit.startFrame,edit.endFrame)))) {
        if (kinds.get(e.to)!=='rebuild') kinds.set(e.to,'reuse');
      } else {
        kinds.set(e.to,'rebuild');
        if (!seen.has(e.to)) { seen.add(e.to); queue.push(e.to); }
      }
      if (kinds.size>maxNodes) return null;
    }
  }
  return kinds;
}

// Plans hold only references, dependency kinds and fingerprints. Actual engine
// acknowledgements live in the regular ledger and are the sole progress source.
// No agent, page or plan file is trusted to assert completion or grant a write.
function createHyperLinkPlanner({schema,dir,read,sha,short,problem,visible,lookup,ctx,resolveRef,
    reuseCandidate,missesEdit,proposal,idPattern,parseRef,damaged,bounded}) {
  const planName=id=>'plan-'+id+'.json';
  const maxNodes=160;
  const stamp=r=>sha(JSON.stringify([r.identity,r.run,r.jobId,r.profile,r.operation,r.state,r.digest,
    r.artifacts,r.invalidated,r.sources,r.sourceHashes,r.timeline,r.settings,r.replaceRange,r.checks]));
  const planKey=spec=>short(JSON.stringify(['plan/v2',path.basename(dir),spec]));
  const notFound=()=>problem('not_found','No visible plan in this project.');
  const master=r=>{
    const all=r?.artifacts?.filter(a=>a.role==='master' && a.type==='motion.clip');
    return all?.length===1?all[0]:null;
  };
  function matches(a,b) {
    return !!a?.path && !!b?.path && a.role==='master' && b.role==='master' && a.type==='motion.clip' &&
      b.type===a.type && a.joints===b.joints && a.frames===b.frames && a.fps===30 && b.fps===30 &&
      a.fidelity!=='contains_estimated_pose' && b.fidelity!=='contains_estimated_pose';
  }
  async function current(spec) {
    const prefix='track-'+sha(spec.track)+'-';
    let latest=0;
    for (const f of await fsp.readdir(dir)) if (f.startsWith(prefix) && /^\d{1,9}\.json$/.test(f.slice(prefix.length)))
      latest=Math.max(latest,Number(f.slice(prefix.length,-5)));
    if (latest!==spec.expectedRevision) return false;
    if (!latest) return true;
    const head=await read(dir,prefix+latest+'.json');
    return head && head!==damaged && visible(head) && head.ref===spec.ref && head.digest===spec.headDigest;
  }
  async function create(args,graph,head) {
    const {rows,byTo}=graph;
    const old=await resolveRef(lookup,args.planFrom), next=await resolveRef(lookup,args.ref);
    if (!matches(old?.a,next?.a) || old.a.path===next.a.path || next.row.run!==args.run ||
        old.row.profile!=='motion' || next.row.profile!=='motion' || next.row.digest!==args.digest ||
        head && old.row.digest!==head.digest || ![old,next].every(x=>rows.has(x.row.run) && stamp(rows.get(x.row.run))===stamp(x.row)))
      return problem('replacement','Select two matching, verified 30 fps master refs.');
    const kinds=hyperlinkAffectedBranches(graph,old,next,{reuseCandidate,missesEdit,ctx,maxNodes});
    if (!kinds) return problem('limit','Split this change into smaller plans.');
    const inputs=new Map();
    const pinned=new Set([old.row.run,next.row.run,...kinds.keys()]);
    for (const [run,kind] of kinds) {
      const parents=new Set();
      if (kind==='rebuild') for (const e of byTo.get(run)||[]) if (e.kind==='input') {
        pinned.add(e.from);
        if (kinds.has(e.from) && kinds.get(e.from)!=='editorial') parents.add(e.from);
      }
      inputs.set(run,[...parents].sort());
    }
    const nodes=[],remaining=new Map([...kinds].sort(([a],[b])=>a.localeCompare(b)));
    while (remaining.size) {
      const before=remaining.size;
      for (const [run,kind] of remaining) {
        const parents=inputs.get(run);
        if (parents.some(p=>remaining.has(p))) continue;
        nodes.push({run,kind,parents});
        remaining.delete(run);
      }
      if (before===remaining.size) return problem('cycle','Cyclic file dependencies require manual review.');
    }
    const spec={track:args.track,expectedRevision:args.expectedRevision,headDigest:head?.digest,
      ref:old.a.ref,replacement:next.a.ref,nodes,pins:[...pinned].sort().map(run=>[run,stamp(rows.get(run))])};
    const id=planKey(spec), file=path.join(dir,planName(id));
    const row={schema,profile:'motion',identity:next.row.identity,run:next.row.run,id,spec,created:Date.now()};
    if (Buffer.byteLength(JSON.stringify(row))>131072) return problem('limit','Too many sources in this plan.');
    if (!await current(spec) || ctx.recheckProject && !await ctx.recheckProject()) return problem('changed','Plan access or revision changed.');
    ctx.signal?.throwIfAborted();
    // The key is content addressed. Two simultaneous saves can only publish
    // the same immutable spec. An interrupted staging write is never a plan.
    const existing=await read(dir,planName(id));
    if (existing===damaged) return problem('damaged','An unreadable plan occupies this key.');
    if (!existing) await atomicWriteJson(file,row,{syncBeforeRename:true,mode:0o600});
    return inspect({action:'plan',planId:id});
  }
  function makeRequest(row,paths,replacements) {
    const ranges=row.timeline?.ranges, output=master(row);
    // Timing keys are approved for a particular take. Its replacement
    // can have different support, speed and contact events at those frames.
    if (row.operation!=='motion_compose' || !output || !row.settings || row.settings.incomplete || row.settings.timeMap ||
        !ranges?.length || ranges.some(r=>r.sourceFps!==30 || !r.source)) return null;
    const selected=new Map(),clips=[];
    for (const [i,r] of ranges.entries()) {
      const original=paths.get(r.source);
      if (!original || original.sha256!==row.sourceHashes?.[r.source]) return null;
      const a=replacements.get(original.ref)||original;
      selected.set(a.ref,a);
      clips.push({ref:a.ref,startFrame:r.sourceStart,endFrame:r.sourceEnd,...(i?{blendFrames:ranges[i-1].endExclusive-r.startFrame}:{})});
    }
    const request=proposal({...row.settings,clips,expectedFrames:output.frames},selected);
    if (!request.ok) return null;
    const args={...request.arguments,...row.settings};
    args.idempotencyKey=short(JSON.stringify(['incremental/v1',path.basename(dir),row.run,args]));
    return args;
  }
  function boundResult(row,original,args) {
    const {clips,expectedSources,idempotencyKey,...settings}=args;
    if (!reuseCandidate(row) || row.operation!=='motion_compose' || !matches(master(row),master(original)) ||
        !row.settings || !clips.length || row.timeline?.ranges?.length!==clips.length ||
        Object.keys(row.sourceHashes||{}).length!==Object.keys(expectedSources).length ||
        !Object.entries(expectedSources).every(([p,hash])=>row.sourceHashes?.[p]===hash) ||
        !RuyiMotionEvidence.sameSettings(settings,{expectedFrames:master(row).frames,...row.settings})) return false;
    let end=0;
    return args.clips.every((c,i)=>{
      const r=row.timeline.ranges[i];
      const start=end-(c.blendFrames||0);
      end=start+c.endFrame-c.startFrame;
      return r.source===c.source && r.sourceStart===c.startFrame && r.sourceEnd===c.endFrame && r.sourceFps===30 &&
        r.startFrame===start && r.endExclusive===end;
    }) && end===args.expectedFrames;
  }
  async function resolveNode(original,request,saved) {
    // A retry is offered only for a proven terminal failure. Unknown submissions
    // always resolve by the original job id first. Never dispatch in this module.
    let args=request;
    for (let attempt=0;attempt<=3;attempt++) {
      const id=short(schema+'/motion/'+args.idempotencyKey);
      const run=short(saved.identity+'/'+id);
      const result=await lookup(run);
      const resume={tool:'kimodo_status',id,rlinkWait:120};
      if (!result || result.state==='not_submitted') {
        // A corrupt receipt is not evidence that the job was never started.
        if (!result && await read(dir,run+'.json')) return {state:'review',reason:'unverified',resume};
        const task={tool:'motion_compose',arguments:args,resultRun:run,resume};
        return attempt ? {state:'failed',reason:'failed',retry:task,attempt} : {state:'ready',...task};
      }
      if (result.jobId!==id) return {state:'review',reason:'unverified'};
      if (['failed','cancelled'].includes(result.state)) {
        args={...request,idempotencyKey:short(JSON.stringify(['retry/v2',request.idempotencyKey,attempt+1]))};
        continue;
      }
      if (['running','cancelling','submitting','unknown'].includes(result.state)) return {state:'running',resultRun:run,resume};
      if (!boundResult(result,original,args)) return {state:'review',reason:'unverified',resultRun:run};
      // The deterministic job may predate this plan. Revalidate its files as
      // strictly as a cached branch before offering any dependent request.
      if (!(result.verifiedAt>saved.created)) return {state:'review',reason:'unverified',resultRun:run,resume};
      return {state:'done',resultRun:run,resultRef:master(result).ref,digest:result.digest,verifiedAt:result.verifiedAt,
        artifact:master(result),updated:result.updated};
    }
    return {state:'failed',reason:'failed'};
  }
  async function hydrate(saved,summary=false,offset=0) {
    const {spec,id,created}=saved;
    if (!spec || id!==planKey(spec) || !Array.isArray(spec.nodes) || spec.nodes.length>maxNodes ||
        !Array.isArray(spec.pins) || !/^[a-z][a-z0-9_-]{0,39}$/.test(spec.track) ||
        !bounded(spec.expectedRevision,999999999) || !parseRef(spec.ref) || !parseRef(spec.replacement)) return null;
    const {track,expectedRevision,ref,replacement}=spec;
    const rows=new Map(), paths=new Map();
    let stale=!await current(spec), updated=created;
    for (const [key,signature] of spec.pins) {
      ctx.signal?.throwIfAborted();
      const row=await lookup(key);
      if (!row) {
        const raw=idPattern.test(key) && await read(dir,key+'.json');
        if (raw && raw!==damaged && !visible(raw)) return null;
        stale=true;continue;
      }
      if (stamp(row)!==signature) stale=true;
      rows.set(key,row);
      if (reuseCandidate(row)) for (const a of row.artifacts) if (a.path) paths.set(a.path,a);
    }
    const getMaster=value=>rows.get(parseRef(value)[1])?.artifacts?.find(a=>a.ref===value && a.role==='master');
    const old=getMaster(ref),fresh=getMaster(replacement);
    if (!matches(old,fresh) || old.path===fresh.path) stale=true;
    // Explicit source selections may be a recovered master or one accepted
    // member of a partial batch. This never upgrades the whole downstream job.
    if (!stale) paths.set(old.path,old);
    const replacements=new Map([[ref,fresh]]), states=new Map(), nodes=[];
    for (const n of spec.nodes) {
      ctx.signal?.throwIfAborted();
      const row=rows.get(n.run);
      let outcome;
      if (stale) outcome={state:'stale',reason:'upstream_changed'};
      else if (n.kind==='editorial') outcome={state:'review',reason:'editorial'};
      else if (!reuseCandidate(row)) outcome={state:'review',reason:'delivery_unavailable'};
      else if (n.kind==='reuse') {
        outcome=row.verifiedAt>created?{state:'reuse',resultRun:n.run,verifiedAt:row.verifiedAt,updated:row.verifiedAt}:
          {state:'review',reason:'unverified',resume:{tool:'kimodo_status',id:row.jobId}};
      } else if (row.operation==='motion_editor_import' || row.operation==='motion_editor_playback')
        outcome={state:'review',reason:'authorization_required'};
      else if (!n.parents.every(p=>['done','reuse'].includes(states.get(p)))) outcome={state:'waiting',reason:'blocked'};
      else {
        const request=makeRequest(row,paths,replacements);
        outcome=request?await resolveNode(row,request,saved):{state:'review',reason:'parameters_missing'};
        if (outcome.artifact) replacements.set(master(row).ref,outcome.artifact);
      }
      const {artifact,updated:changed,...fields}=outcome;
      updated=Math.max(updated,changed||0);
      states.set(n.run,outcome.state);
      nodes.push({run:n.run,operation:row?.operation,kind:n.kind,parents:n.parents,...fields});
    }
    const total=nodes.length,done=nodes.filter(n=>['done','reuse'].includes(n.state)).length;
    const blocked=nodes.filter(n=>['review','stale','waiting','failed'].includes(n.state)).length;
    const state=stale?'stale':done===total?'done':nodes.some(n=>n.state==='running')?'running':
      nodes.some(n=>n.state==='ready')?'ready':'review';
    return {id,track,expectedRevision,ref,replacement,state,created,updated,total,done,blocked,
      ...(summary?{}:{offset,nodes:nodes.slice(offset,offset+24),partial:offset+24<total})};
  }
  async function inspect(args) {
    const offset=bounded(args.offset,1e6)?args.offset:0;
    if (args.action==='plan') {
      if (typeof args.planId!=='string' || !idPattern.test(args.planId)) return notFound();
      const saved=await read(dir,planName(args.planId));
      if (saved===damaged) return problem('damaged','This plan is unreadable.');
      if (saved?.id!==args.planId || !visible(saved)) return notFound();
      const plan=await hydrate(saved,false,offset);
      return plan?{ok:true,schema,plan,cached:true,executed:false,
        note:'Resume jobs by ID. Run ready proposals through the usual permissions. Recheck outputs and select separately. Never auto-import.'}:notFound();
    }
    const saved=[];
    for (const name of await fsp.readdir(dir)) {
      if (!/^plan-[a-f0-9]{32}\.json$/.test(name)) continue;
      const row=await read(dir,name);
      if (row && visible(row) && name===planName(row.id)) saved.push(row);
    }
    saved.sort((a,b)=>b.created-a.created || a.id.localeCompare(b.id));
    const items=[];
    for (const row of saved.slice(offset,offset+20)) {
      const item=await hydrate(row,true);
      if (item) items.push(item);
    }
    return {ok:true,schema,items,total:saved.length,offset,cached:true};
  }
  return {create,inspect};
}
