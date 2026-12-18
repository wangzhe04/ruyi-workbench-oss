// HyperLink controlled workflow. Planning is read-only. The first authorized
// MCP submit pins a sanitized brief. Later steps spend one immutable slot each.
// No secrets, paths outside validated job masters, query strings or prompts.
const RuyiMotionBrief=(()=>{
  const drafts=new Map(), locks=new Map();
  const shape=RuyiMotionPolicy, intent=RuyiMotionIntent, sequence=RuyiMotionSequence, phase=RuyiMotionPhases;
  const revision=RuyiMotionRevision;
  const maxSteps=intent.maxima.generations+intent.maxima.auditions+intent.maxima.repairs+intent.maxima.reviews;
  const isId=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
  const zero=()=>Object.fromEntries(Object.keys(intent.maxima).map(k=>[k,0]));
  const stable=v=>JSON.stringify(v,(_,x)=>x && typeof x==='object' && !Array.isArray(x)?
    Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
  const matchesDigest=(x,y)=>x.path===y.path && x.sha256===y.sha256;
  const keys=['generations','candidates','repairs','reviews','auditions','frameSteps'];
  const capabilities={
    action:'Use hyperlink action=brief. It searches the library first. Put an optional short English action sentence in top-level prompt. All motion constraints belong INSIDE brief. Frame numbers are zero-based at 30fps. Include only known fields.',
    example:{action:'brief',prompt:'A person jogs ahead.',brief:{activity:'run',style:'neutral',seconds:3,
      rootPath:[{frame:0,x:0,z:0},{frame:89,x:0,z:6}],samples:3,budget:{generations:1,candidates:3,reviews:1},returnNext:true}},
    activities:shape.activities,styles:shape.styles,purposes:intent.purposes,
    constraints:'Use Y-up metres. Provide scene for timed contacts, space for body volumes, targets, groundMetres, limits, biomechanics {limits}, criteria, loopMode and rootPath [{frame,x,z}]. Set constrained=true for tight spaces. Use fixedReach [{joint,anchor,maxMetres}] only for fixed anchors.',
    reference:'Optional referenceRef is a separate, same-rig master for style only. Its 35% preference cannot override hard checks. Use inspect to see percentiles.',
    intent:'Activity cues for idle, walk, run, turn, stop, jump and slide are approximate. For a stop specify criteria {startSpeedMin,endSpeedMax,brakingMinFraction}. For turn, jump or slide use absTurnMinDegrees, apexMinMetres or sidewaysMinFraction. Never pass a conflict based on style.',
    direction:'Use criteria.forwardMinFraction or forwardMaxFraction in [-1,1] for explicit signed travel relative to the moving hips. +1 forward, -1 backward. Zero can be lateral or cancelling motion. Very short travel or unreliable facing is unknown. Check directionalTravel before spending on this constraint.',
    path:'rootPath guides generation. Set pathToleranceMetres plus pathMode keys or linear to check actual root XZ at required keys or on every frame. Use measured tolerances only.',
    carry:'Use criteria.grip {distanceMetres,toleranceMetres} and criteria.carriedBox {anchor,sizeMetres:[x,y,z],offsetMetres?,obstacles:[{boxMin,boxMax}],startFrame?,endFrame?}. World-aligned full box, both-hands or left-hand or right-hand. Verify rotation and fingers visually.',
    pins:'Use criteria.pinTargets {source,keys:[{type,sourceFrame,targetFrame,maxDistanceMetres,maxRotationDegrees?,join?}]} to reuse an approved 30 fps somaskel77 master and check pinned poses plus splice direction and speed. Whole-clip only, never in phases[].criteria. The pin source must be a delivered master; the workbench binds its SHA-256 in expectedSources.',
    budget:'brief.budget is an object of exact nonnegative integer ceilings. Defaults {generations:1,candidates:2,repairs:1,reviews:1,auditions:3}. For zero generation use {generations:0,candidates:0}. frameSteps counts samples × frames × steps, not provider tokens.',
    missing:'Never invent measurements. For an unmeasured narrow passage use activity=walk, purpose=passage and constrained=true. Omit unknown space or scene fields so the preflight can return blockers. Do not pass null or empty lists.',
    sequence:'For one timed take with 2 to 8 distinct phases use capabilities query=sequence. For independent reusable clips use query=actions.',
    edits:'Use capabilities query=edits for read-only stop advice, retiming, or a bounded body patch on one approved master.',
    costs:'For a read-only total, call action=brief with brief {costs:[briefId,...]} for 1 to 12 briefs in this session. Counts reserved work, engine observations and distinct measured outcomes. Provider tokens are separate.',
    maximum:intent.maxima,
    sets:'Use query=actions on capabilities for 2–7 independent movement clips in one bounded brief. Single clips use activity. Sets use actions.',
    evidence:'Use query=motion on capabilities or inspect for units, angle names and concise findings. On inspect, query=motion:leftKneeFlexion,upperSpineTwist requests specific channels.',
    follow:'Use brief.returnNext=true to receive the next proposal in each reply. Only after authorization call next.tool on toolbox-kimodo with next.arguments including rlinkBrief. Resume with brief {id:briefId}. Poll pending jobs by kimodo_status. Never restart to bypass a limit. A shortlist still needs visual review and separate import authorization.'
  };
  function remember(id,value) {
    const now=Date.now();
    for (const [key,x] of drafts) if (now>=x.expires || key===id) drafts.delete(key);
    while (drafts.size>=64) drafts.delete(drafts.keys().next().value);
    drafts.set(id,{value,expires:now+15*60*1000});
  }
  function create({dir,ctx,schema,identity,read,damaged,sha,short,qualityLimits,resolveRef,delivered,problem,search,auditionFields,tools}) {
    const scope=sha(stable([dir,identity,ctx.session?.id||'']));
    const invalid=(message,extra)=>problem('brief',message,extra);
    const name=(id,step)=>'brief-'+id+'-'+String(step).padStart(2,'0')+'.json';
    const hash=v=>sha(stable(v));
    const identify=plan=>hash({scope,plan});
    const lookup=async run=>{
      const row=await read(dir,run+'.json');
      return row?.run===run && row.identity===identity && row.profile==='motion'?row:null;
    };
    function masterFields(x,ref) {
      return {ref,path:x.a.path,sha256:x.a.sha256,frames:x.a.frames,fps:x.a.fps,skeleton:x.a.skeleton,
        ...(shape.integer(x.a.candidate,1,8)?{candidate:x.a.candidate}:{})};
    }
    function validMaster(x) {
      return !!x && !!x.a && x.a.timeMap?.status!=='reverted' &&
        x.row.checks?.some(c=>c.name==='artifact_integrity' && c.status==='passed') &&
        x.a.role==='master' && x.a.type==='motion.clip' && isId(x.a.sha256) && x.a.fps===30 &&
        shape.integer(x.a.frames,3,3600) &&
        /^jobs\/[a-f0-9]{32}\/(?:[0-9]{2}\/)?motion\.npz$/.test(x.a.path) &&
        ['generated','native_skeleton','retargeted'].includes(x.a.fidelity) &&
        intent.schemas.includes(x.a.skeleton);
    }
    async function candidate(ref) {
      const x=await resolveRef(lookup,ref);
      return validMaster(x)?masterFields(x,ref):null;
    }
    async function pinned(path) {
      const m=typeof path==='string' && /^jobs\/([a-f0-9]{32})\//.exec(path);
      if (!m || !identity) return null;
      for (const suffix of ['','/masters']) {
        const row=await lookup(short(identity+'/'+m[1]+suffix));
        if (!delivered(row) || row.legacy) continue;
        const x=row && {row,a:row.artifacts?.find(a=>a.path===path && a.role==='master' && a.type==='motion.clip')};
        if (validMaster(x)) return masterFields(x,x.a.ref);
      }
      return null;
    }
    async function shortlist(plan,query,reference) {
      const explicit=plan.refs.length>0;
      // A class or an explicit source is a retrieval hint, never a pass.
      const term=query.trim() || (plan.purpose!=='general'?plan.purpose:plan.activity!=='general'?plan.activity:'');
      if (!term && !explicit && !plan.sequence) return [];
      const options={action:'library',skeleton:plan.skeleton,limit:40};
      let entries,discovered=false;
      if (explicit) {
        // One inventory pass for up to twelve inputs, including their previews.
        const {items}=await search(options,new Set(plan.refs));
        entries=plan.refs.map(ref=>items.find(m=>m.ref===ref)||{ref});
      } else {
        Object.assign(options,{framesMin:plan.checks.criteria.framesMin,framesMax:plan.checks.criteria.framesMax});
        entries=(await search({...options,query:term})).items;
        // Older masters have no activity tag. Spend a CPU audition on them
        // only with an explicit motion class and room in the declared budget.
        // Never widen an explicit search or spend the only check reserved for
        // a new take. Discovery alone is not semantic evidence.
        if (!entries.length && !query.trim() && plan.checks.intent &&
            (plan.budget.auditions>1 || !plan.budget.generations || !plan.budget.candidates)) {
          entries=(await search(options)).items;
          discovered=true;
        }
      }
      const selected=[];
      for (const m of entries) {
        const a=await candidate(m.ref);
        if (!explicit && reference && reference.sha256===a?.sha256) continue;
        if (!a || a.skeleton!==plan.skeleton || (plan.sequence || plan.edit) && a.frames!==plan.frames || selected.some(old=>old.sha256===a.sha256)) {
          if (explicit) return null;
          continue;
        }
        selected.push({...a,...(discovered?{discovered:true}:{}),previews:(m.previews||[]).map(p=>p.ref).slice(0,8)});
        if (selected.length===(plan.sequence?Math.min(12,sequence.capacity(plan.sequence.phases.length)):12)) break;
      }
      return selected;
    }
    async function records(id,first,entries) {
      const used=zero(), history=[];
      let current=first, prev=id, ended=false;
      // Refuse holes in a damaged journal. No budget reset after a process
      // restart, a cancelled submit or an ambiguous provider response.
      const claims=(entries||await fsp.readdir(dir)).filter(f=>f.startsWith('brief-'+id+'-') && f.endsWith('.json'));
      if (claims.length>maxSteps) return;
      for (let n=1;n<=claims.length;n++) {
        const claim=await read(dir,name(id,n));
        if (!claim || claim===damaged || claim.identity!==identity || claim.scope!==scope || claim.briefId!==id ||
            claim.step!==n || claim.prev!==prev || !isId(claim.checksum) || !isId(claim.fingerprint)) return;
        const {checksum,...body}=claim;
        if (checksum!==hash(body) || claim.run!==short(identity+'/'+claim.jobId) ||
            claim.jobId!==short(schema+'/motion/'+short([id,n,claim.fingerprint].join('/')))) return;
        if (n===1) current=claim.plan;
        if (!current || identify(current.intent)!==id || !Array.isArray(current.sources) || current.sources.length>12) return;
        for (const k of keys) {
          const maxima=current.intent.actions?RuyiMotionSet.maxima:intent.maxima;
          if (!shape.integer(claim.cost?.[k],0,maxima[k])) return;
          used[k]+=claim.cost[k];
          if (used[k]>current.intent.budget[k]) return;
        }
        const row=await lookup(claim.run);
        if (row && row.jobId!==claim.jobId || ended) return;
        if (!delivered(row)) ended=true;
        history.push({claim,row});
        prev=checksum;
      }
      if (!current) {
        const draft=drafts.get(id);
        if (draft && draft.expires>Date.now()) current=draft.value;
      }
      if (!current || identify(current.intent)!==id) return;
      return {plan:current,history,used,prev};
    }
    async function verifiedPreview(master,after,startFrame,endFrame) {
      for (const ref of master.previews||[]) {
        const x=await resolveRef(lookup,ref);
        if (!x || x.a.sourceSha256!==master.sha256 || x.a.role!=='preview' || x.a.type!=='video' ||
            x.a.sourceStart!==startFrame || x.a.sourceEnd!==endFrame || !x.a.frameAligned) continue;
        return {ref,id:x.row.jobId,fresh:x.row.verifiedAt>=after};
      }
    }
    async function decide(id,state,prompt) {
      const {plan:{intent:p,sources,reference},history,used,prev}=state;
      const latest=history.at(-1), limits=p.budget, step=history.length+1;
      const propose=(output,stage,reason,tool,required,expanded,cost,flags={})=>{
        const signature=hash({step,id,prev,tool,stage,sources,reference,request:stage==='generate'?p.promptHash||required:expanded});
        const ticket={id,step,signature};
        const next={tool,arguments:{...required,rlinkBrief:ticket},...flags};
        return {output:{...output,stage,reasons:[reason],next},expanded,cost:{...zero(),...cost}};
      };
      if (p.actions) return RuyiMotionSet.decide(id,state,{candidate,criteriaPassed,hash,zero,schema,delivered,schedule:propose,resolvePin:pinned});
      const remain=k=>limits[k]-used[k];
      const work=revision.generationFrames(p);
      const count=remain('generations') && remain('auditions')?
        Math.max(0,Math.min(p.samples,remain('candidates'),Math.floor(remain('frameSteps')/(work*p.steps)))):0;
      const output={ok:true,schema,briefId:id,executed:false,stage:'stop',reasons:[],
        matches:sources.map(x=>({ref:x.ref,sha256:x.sha256,candidate:x.candidate,frames:x.frames,fps:x.fps,
          previews:x.previews.length,verified:false,...(x.discovered?{discovered:true}:{})})),
        budget:{limits,used},estimate:{unit:'frame_steps',frames:p.frames,candidates:count,steps:p.steps,
          frameSteps:count*work*p.steps,previewCap:remain('reviews'),providerTokens:null},
        guidance:intent.guide(p),reviewRequired:true,step};
      const stop=(stage,...reasons)=>({output:{...output,stage,reasons}});
      const pinSpec=p.checks?.criteria?.pinTargets;
      const pin=pinSpec?await pinned(pinSpec.source):null;
      const blocked=intent.blockers(p);
      if (pinSpec) {
        if (!pin) blocked.push('pin_source_unavailable');
        else if (pin.skeleton!=='somaskel77' || pin.fps!==30) blocked.push('unsupported_rig');
      }
      if (p.sequence) {
        sequence.notes(p,output);
        blocked.push(...sequence.blockers(p,output));
      }
      if (blocked.length) return stop('blocked',...new Set(blocked));
      if (p.edit) {
        if (p.edit.patch) output.estimate.generatedFrames=work;
        const issue=await revision.evidence(p,state,output,candidate);
        if (issue) return stop(issue==='source_unavailable'?'blocked':'stop',issue);
      }
      if (p.referenceRef) {
        const active=await candidate(p.referenceRef);
        if (!active || !reference || !matchesDigest(active,reference)) return stop('blocked','reference_unavailable');
        if (active.skeleton!==p.skeleton) return stop('blocked','skeleton_mismatch');
        if (sources.some(x=>x.sha256===active.sha256)) return stop('blocked','duplicate_reference');
        output.reference={ref:active.ref,sha256:active.sha256,frames:active.frames,advisoryOnly:true};
      }
      const schedule=(...args)=>propose(output,...args);
      const audition=(masters,reason)=>{
        if (remain('auditions')<1) return stop('stop','insufficient_budget');
        if (pinSpec && !pin) return stop('blocked','pin_source_unavailable');
        const motions=masters.map(x=>x.path),expectedSources=Object.fromEntries(masters.map(x=>[x.path,x.sha256]));
        const args={...p.checks,motions,briefId:id,expectedSources};
        if (p.edit?.suggestTimeMap) args.suggestTimeMap=p.edit.suggestTimeMap;
        if (pin) {
          if (expectedSources[pin.path]!==undefined && expectedSources[pin.path]!==pin.sha256)
            return stop('stop','scope_changed');
          expectedSources[pin.path]=pin.sha256;
        }
        if (reference) {
          if (masters.some(m=>m.sha256===reference.sha256)) return stop('stop','duplicate_reference');
          args.reference=reference.path;
          expectedSources[reference.path]=reference.sha256;
        }
        return schedule('audition',reason,'motion_audition',{motions},args,{auditions:1});
      };
      const generate=reason=>{
        if (!count || !remain('generations') || !remain('auditions')) return stop('stop','insufficient_budget');
        const text=intent.promptFor(p,prompt);
        const args=p.sequence?sequence.generate(p,count,used.generations):intent.generation(p,count,used.generations,text);
        if (!args) return stop('stop','unsupported_rig');
        // Permit a third draft only after a verifiable reduction in hard
        // failures. A better preference score cannot justify another batch.
        if (used.generations>=2) {
          const costs=history.filter((e,i)=>e.row?.audition && history[i-1]?.claim.tool==='kimodo_generate')
            .map(e=>Math.min(...e.row.audition.candidates.map(c=>c.issueCount)));
          if (costs.length<2 || costs.at(-1)>=costs.at(-2)) return stop('stop','retry_blocked');
        }
        // For a built-in description show exactly what the model will see.
        // A private user prompt is supplied again only against its digest.
        const segments=p.promptHash?[{text,seconds:p.seconds}]:args.segments;
        return schedule('generate',reason,'kimodo_generate',{segments},args,
          {generations:1,candidates:count,frameSteps:count*p.frames*p.steps},
          {promptRequired:!!p.promptHash && !text,model:args.model,seed:args.seed,reason:'Verify every draft on CPU before preview.'});
      };
      if (!latest) {
        if (p.edit) return revision.begin(p,sources[0],prompt,{schedule,stop,audition,count,output});
        if (sources.length===0) return generate('no_match');
        for (const x of sources) {
          const now=await candidate(x.ref);
          if (!now || !matchesDigest(x,now)) return stop('blocked','source_unavailable');
        }
        return audition(sources,'verify_existing');
      }
      const {claim,row}=latest;
      output.last={jobId:claim.jobId,run:claim.run,tool:claim.tool,state:row?.state||'unknown'};
      if (!row || ['running','submitting','cancelling','unknown'].includes(row.state)) {
        const result=stop('resume');
        result.output.next={tool:'kimodo_status',arguments:{id:claim.jobId,rlinkWait:120,rlinkBrief:{id,step:claim.step,signature:claim.signature}}};
        return result;
      }
      if (!delivered(row) || row.operation!==claim.tool) return stop('stop','retry_blocked');
      if (claim.tool==='kimodo_generate' || claim.tool==='motion_compose') {
        const masters=[];
        for (const m of row.artifacts.filter(a=>a.role==='master')) {
          const x=await candidate(m.ref);
          if (!x || x.skeleton!==p.skeleton) return stop('stop','source_unavailable');
          masters.push(x);
        }
        if (!masters.length || masters.length>(claim.cost.candidates||1)) return stop('stop','scope_changed');
        const old=history.slice(0,-1).flatMap(e=>e.row?.audition?.candidates||[]);
        if (masters.every(m=>old.some(c=>c.sha256===m.sha256))) return stop('stop','retry_blocked');
        return audition(masters,claim.tool==='kimodo_generate'?'verify_generated':'verify_edit');
      }
      const auditionStep=[...history].reverse().find(e=>e.claim.tool==='motion_audition');
      const audit=auditionStep?.row?.audition;
      if (!audit || audit.briefId!==id || audit.intent!==p.checks.intent ||
          !phase.matches(audit,p.checks.phases,p.checks.groundMetres) ||
          !['motion_audition','kimodo_review'].includes(claim.tool))
        return stop('stop','scope_changed');
      if (audit.reference?.sourceSha256!==reference?.sha256 || reference &&
          (auditionStep.row.sources?.at(-1)!==reference.path || audit.reference.frames!==reference.frames ||
            audit.reference.fps!==reference.fps || audit.reference.skeleton!==reference.skeleton))
        return stop('stop','scope_changed');
      if (reference) Object.assign(output.reference,{status:audit.reference.status,reason:audit.reference.reason});
      const before=history[history.indexOf(auditionStep)-1];
      const pool=before?before.row.artifacts.filter(a=>a.role==='master' && a.type==='motion.clip'):sources;
      if (pool.length!==audit.count || pool.some((a,i)=>a.path!==auditionStep.row.sources?.[i] ||
          auditionStep.row.sourceHashes?.[a.path]!==a.sha256)) return stop('stop','scope_changed');
      if (pinSpec) {
        if (!audit.pinTargets || !RuyiMotionEvidence.sameSettings(audit.pinTargets.keys,pinSpec.keys) ||
            audit.pinTargets.sourceSha256!==pin.sha256 || audit.pinTargets.frames!==pin.frames ||
            audit.pinTargets.fps!==30 || audit.pinTargets.skeleton!=='somaskel77' ||
            auditionStep.row.sourceHashes?.[pin.path]!==pin.sha256)
          return stop('stop','scope_changed');
        if (!pool.some(x=>x.path===pin.path) && auditionStep.row.sources?.[audit.count]!==pin.path)
          return stop('stop','scope_changed');
      } else if (audit.pinTargets!==undefined) return stop('stop','scope_changed');
      const assessed=[];
      for (const c of audit.candidates) {
        const path=auditionStep.row.sources?.[c.index-1];
        const source=pool.find(a=>a.sha256===c.sha256 && a.path===path);
        const master=source && await candidate(source.ref);
        if (!master || !matchesDigest(source,master) || master.skeleton!==p.skeleton ||
            c.frames!==undefined && (c.frames!==master.frames || c.fps!==master.fps) ||
            c.eligible && (c.status!=='passed' || c.checks.criteria!=='passed' || !c.checks.biomechanics ||
            ['scene','space'].some(k=>p.checks[k] && c.checks[k]!=='passed') ||
            p.checks.biomechanics.limits?.some(r=>r.kind==='hard') && c.checks.biomechanics!=='passed' ||
            !criteriaPassed(c,p.checks.criteria,p.checks.groundMetres)))
          return stop('stop','scope_changed');
        assessed.push({c,master:{...master,previews:source.previews||[]}});
      }
      const {c,master}=assessed.find(e=>e.c.index===audit.recommendedIndex)||assessed[0];
      if (audit.timeMapSuggestion || p.edit?.suggestTimeMap) {
        const advice=audit.timeMapSuggestion;
        if (!advice || !p.edit?.suggestTimeMap || advice.sourceSha256!==master.sha256 ||
            !RuyiMotionEvidence.sameSettings(advice.authorization,p.edit.suggestTimeMap))
          return stop('stop','scope_changed');
        output.timeMapSuggestion={...advice,sourceRef:master.ref};
      }
      output.audition={run:auditionStep.row.run,eligible:audit.eligibleCount,total:audit.count,
        ...(audit.intent?{intent:audit.intent}:{}),
        shortlist:assessed.slice(0,3).map(({c,master:m})=>({ref:m.ref,status:c.status,score:c.score,
          ...(c.metrics?.footClearance?{footClearance:c.metrics.footClearance}:{}),
          ...(c.intent?{intentStatus:c.intent.status,intentScore:c.intent.score,reasons:c.intent.reasons}:{}),
          ...(c.reference?{referenceScore:c.reference.score,selectionScore:c.selectionScore}:{}),issues:c.issues.slice(0,2)}))};
      if (p.sequence) {
        output.audition.phases=phase.report(c);
        output.audition.measuredRef=master.ref;
        output.audition.measuredSha256=master.sha256;
        if (master.candidate) output.audition.measuredCandidate=master.candidate;
        if (phase.cueStatus(c) && phase.cueStatus(c)!=='supported')
          output.guidance.push('Resolve weak or contrary phase cues on this take before using it.');
      }
      if (output.timeMapSuggestion) return stop('stop',output.timeMapSuggestion.status==='proposed'?
        'timing_suggested':'timing_unavailable');
      if ((audit.intent || audit.phaseCount) && audit.eligibleCount && !audit.recommendedIndex) {
        if (p.sequence) return stop('stop','intent_conflict','sequence_requires_local_edit');
        // A database full of the wrong action must not trigger its preview.
        // At most one already-budgeted fresh batch may resolve a library miss.
        if (claim.tool==='motion_audition' && used.generations===0 && remain('generations') && count && remain('auditions'))
          return generate('intent_conflict');
        return stop('stop','intent_conflict');
      }
      if (c.intent && c.intent.status!=='supported')
        output.guidance.push('Movement evidence is weak or missing. Confirm the requested action and timing visually.');
      if (pool.some(x=>x.discovered) && audit.eligibleCount &&
          !assessed.some(e=>e.c.intent?.status==='supported' && e.c.eligible)) {
        if (audit.status==='inconclusive' || c.intent?.status==='inconclusive') return stop('stop','missing_evidence');
        if (claim.tool==='motion_audition' && used.generations===0 && remain('generations') && count && remain('auditions'))
          return generate('no_match');
        return stop('stop',c.intent?.status==='conflict'?'intent_conflict':'review_required');
      }
      if (audit.status==='passed' && c.status==='passed' && c.index===audit.recommendedIndex) {
        output.candidate=master.ref;
        const reviews=history.slice(history.indexOf(auditionStep)+1);
        const clips=[];
        let usedReviews=0,startFrame=0;
        while (startFrame<master.frames) {
          const slice=sequence.range(master.frames,startFrame);
          const {endFrame}=slice;
          const next=reviews[usedReviews]?.row;
          const video=next?.artifacts.find(a=>a.role==='preview' && a.type==='video' &&
            a.sourceSha256===master.sha256 && a.sourceStart===startFrame && a.sourceEnd===endFrame && a.frameAligned);
          let ref;
          if (video) {
            if (!delivered(next) || next.operation!=='kimodo_review' || next.sourceHashes?.[master.path]!==master.sha256)
              return stop('stop','scope_changed');
            ref=video.ref;
            usedReviews++;
          } else {
            const saved=await verifiedPreview(master,auditionStep.row.created,startFrame,endFrame);
            if (saved && !saved.fresh) {
              output.next={tool:'kimodo_status',arguments:{id:saved.id,rlinkBrief:{id,step:claim.step,signature:claim.signature}}};
              return stop('resume','review_required');
            }
            if (!saved) break;
            ref=saved.ref;
          }
          clips.push({ref,startFrame,endFrame,full:!startFrame && endFrame===master.frames});
          startFrame=endFrame;
        }
        if (usedReviews!==reviews.length) return stop('stop','scope_changed');
        if (clips.length) output.preview=clips.at(-1);
        if (master.frames>240) {
          output.previews=clips;
          output.coverage={reviewedFrames:startFrame,frames:master.frames,full:startFrame===master.frames,
            pending:startFrame===master.frames?[]:[{startFrame,endFrame:master.frames}]};
        }
        if (startFrame===master.frames) return stop('ready','confirmed_preview');
        if (!remain('reviews')) return stop('stop',startFrame?'preview_incomplete':'review_required','insufficient_budget');
        const {endFrame}=sequence.range(master.frames,startFrame);
        const required={source:master.path};
        if (master.frames>240) Object.assign(required,{start:startFrame/30,seconds:(endFrame-startFrame)/30});
        return schedule('review','review_required','kimodo_review',required,{...required,
          seconds:(endFrame-startFrame)/30,fps:30,sourceFps:30,start:startFrame/30,
          expectedSources:{[master.path]:master.sha256}},{reviews:1});
      }
      if (claim.tool==='kimodo_review') return stop('stop','scope_changed');
      if (audit.status==='inconclusive' || assessed.every(({c})=>c.issues.some(i=>
        i.action==='missing_evidence'||i.action==='sparse_evidence'))) return stop('stop','missing_evidence');
      if (p.sequence) return stop('stop','hard_failure','sequence_requires_local_edit');
      if (remain('repairs') && remain('auditions')) {
        for (const {c:loser,master:base} of assessed) {
          if (loser.intent?.status==='conflict' || pool.some(x=>x.discovered) && loser.intent?.status!=='supported') continue;
          const fix=intent.repair(p,loser,base);
          if (!fix || history.some(e=>e.claim.tool==='motion_compose' && e.row?.sourceHashes?.[base.path]===base.sha256)) continue;
          // Re-evaluate after an edit. Another correction requires clear
          // progress. A change in a soft score is not enough to keep editing.
          const previous=history.slice(0,-1).reverse().find(e=>e.claim.tool==='motion_audition');
          if (previous && history.at(-2)?.claim.tool==='motion_compose') {
            const inputs=history.at(-2).row.sourceHashes||{};
            const before=previous.row.audition.candidates.find(x=>Object.values(inputs).includes(x.sha256));
            if (!before || loser.issueCount>=before.issueCount) continue;
          }
          output.repairSource=base.ref;
          return schedule('repair','hard_failure','motion_compose',{clips:fix.clips},fix,{repairs:1});
        }
      }
      // Do not spend on fresh samples to resolve missing evidence. Deliberate
      // re-sampling only varies the seed and respects all declared ceilings.
      if (remain('generations') && remain('candidates') && remain('auditions')) return generate('hard_failure');
      return stop('stop','hard_failure','insufficient_budget');
    }
    async function inspect(brief,prompt) {
      if (!identity || !ctx.session?.id) return invalid('Enable the Motion Engine for this session first.');
      if (brief?.costs!==undefined) {
        const ids=brief.costs;
        if (prompt!==undefined || !shape.fields(brief,['costs']) || !shape.list(ids,12) || !ids.every(isId))
          return invalid('Supply only costs with one to twelve brief IDs in this session.');
        const entries=await fsp.readdir(dir),states=new Map();
        for (const id of new Set(ids)) {
          const state=await records(id,undefined,entries);
          if (!state) return invalid('One or more brief journals are missing, unreadable or outside this session.');
          states.set(id,state);
        }
        const costs=RuyiMotionCosts.summarize(states);
        if (!costs) return invalid('The requested journals disagree about engine work.');
        return {ok:true,schema,executed:false,costs};
      }
      // A presentation preference must never create another budget.
      const inline=brief?.returnNext===true;
      if (brief?.returnNext!==undefined) {
        if (typeof brief.returnNext!=='boolean' || Array.isArray(brief)) return invalid('Use a boolean returnNext flag.');
        const {returnNext,...rest}=brief;
        brief=rest;
      }
      let id,initial;
      if (brief?.id!==undefined) {
        if (!isId(brief.id) || !shape.fields(brief,['id'])) return invalid('Use brief {id} to resume a controlled workflow.');
        id=brief.id;
      } else if (brief?.actions!==undefined) {
        const body=prompt===undefined && RuyiMotionSet.compile(brief,qualityLimits,sha);
        if (!body || Buffer.byteLength(stable(body))>32768)
          return invalid('Check the action set, durations and shared budget. See capabilities with query=actions.');
        id=identify(body);
        const stock=RuyiMotionSet.blockers(body).length?{sources:[]}:await RuyiMotionSet.stock(body,{search,candidate});
        if (!stock) return invalid('Check stock references, unique masters, skeleton and requested durations.');
        initial={intent:body,...stock};
      } else {
        const body=revision.compile(brief,prompt,qualityLimits,sha);
        if (!body || Buffer.byteLength(stable(body))>32768) return invalid('Check the brief fields, units and limits. See hyperlink capabilities.');
        id=identify(body);
        const blocked=intent.blockers(body);
        if (body.sequence) blocked.push(...sequence.blockers(body,{}));
        const reference=!blocked.length && body.referenceRef?await candidate(body.referenceRef):undefined;
        const sources=blocked.length?[]:await shortlist(body,brief.query||'',reference);
        initial={intent:body,sources:sources||[],...(reference?{reference}:{})};
        if (!sources) {
          const {output}=await decide(id,{plan:initial,history:[],used:zero(),prev:id},prompt);
          delete output.next;
          return {...output,stage:'blocked',reasons:['source_unavailable']};
        }
      }
      const state=await records(id,initial);
      if (!state) return invalid('No accessible complete brief. Recheck project, session and component before retrying.');
      if (prompt!==undefined && (typeof prompt!=='string' || sha(prompt.trim())!==state.plan.intent.promptHash))
        return invalid('The prompt changed. Inspect the existing brief and account for earlier work first.');
      const {output}=await decide(id,state,prompt);
      if (inline && output.next) output.next.arguments.rlinkBrief.returnNext=true;
      if (!state.history.length && initial && output.next) remember(id,initial);
      return output;
    }
    // Never execute here. Returning the next bounded proposal with the
    // current receipt saves a provider round trip while preserving the same
    // tool permission, evidence validation, argument binding and wx claim.
    async function advance(ticket,receipt) {
      if (!ticket.returnNext || !receipt.ok || receipt.pending) return receipt;
      const state=await records(ticket.id);
      if (!state || state.history.length!==ticket.step) return receipt;
      const {output}=await decide(ticket.id,state);
      if (output.step!==ticket.step+1 || output.stage==='resume' && output.next?.arguments.id===receipt.id) return receipt;
      const next={...receipt,stage:output.stage,reasons:output.reasons,budget:output.budget};
      if (output.next) {
        next.next=output.next;
        next.next.arguments.rlinkBrief.returnNext=true;
      } else delete next.next;
      if (output.candidate) next.candidate=output.candidate;
      if (output.items) {
        if (!output.next) next.items=output.items;
        if (output.checking) next.checking=output.checking;
        if (output.missing) next.missing=output.missing;
      }
      if (output.preview) next.preview=output.preview;
      if (output.timeMapSuggestion) next.timeMapSuggestion=output.timeMapSuggestion;
      if (output.timeMap) next.timeMap=output.timeMap;
      if (output.patch) next.patch=output.patch;
      if (output.coverage) Object.assign(next,{coverage:output.coverage,previews:output.previews});
      if (output.audition?.phases) Object.assign(next,{phases:output.audition.phases,auditionRun:output.audition.run});
      if (output.audition) next.shortlist=output.audition.shortlist;
      return next;
    }
    async function submission(tool,input,ticket) {
      if (!identity || !ctx.session?.id || !shape.fields(ticket,['id','step','signature']) || !isId(ticket.id) ||
          !isId(ticket.signature) || !shape.integer(ticket.step,1,maxSteps)) return invalid('Invalid motion brief ticket.');
      const {id,step}=ticket;
      const state=await records(id);
      if (!state) return invalid('Brief is missing, damaged or outside this session. No work submitted.');
      if (tool==='kimodo_status') {
        const saved=state.history[step-1]?.claim;
        if (!saved || saved.signature!==ticket.signature || !shape.fields(input,['id','wait']))
          return invalid('Resume the exact pending job.');
        if (saved.jobId!==input.id) {
          const {output}=await decide(id,state);
          if (output.stage!=='resume' || output.next?.arguments.id!==input.id ||
              !RuyiMotionEvidence.sameSettings(output.next.arguments.rlinkBrief,ticket))
            return invalid('Resume the exact pending job or its matching preview.');
        }
        return {ok:true,expanded:input,compact:true};
      }
      const text=tool==='kimodo_generate'?input.segments?.[0]?.text:undefined;
      const spec=state.plan.intent;
      if (!revision.supports(spec,tools))
        return invalid('The current Motion Engine lacks the requested edit. Update it before submitting.');
      if (!sequence.supports(spec,auditionFields))
        return invalid('This Motion Engine cannot verify the requested phases, gesture, step counts, foot clearance or pose pins. Update the component first.');
      if (tool==='kimodo_generate' && (typeof text!=='string' || !text.trim() || text.length>420 ||
          spec.promptHash && sha(text.trim())!==spec.promptHash)) return invalid('Supply the exact English prompt used for planning.');
      const planned=await decide(id,state,text);
      const action=planned.output.next;
      if (!planned.expanded || !action || action.tool!==tool || !RuyiMotionEvidence.sameSettings(action.arguments.rlinkBrief,ticket))
        return invalid('This step has expired or has already been reserved. Resume by brief ID.',{stage:planned.output.stage});
      const {rlinkBrief,...required}=action.arguments;
      if (!RuyiMotionEvidence.sameSettings(input,required)) return invalid('The controlled step accepts only its proposed arguments.');
      const fingerprint=hash({tool,args:planned.expanded});
      if (state.history.some(e=>e.claim.fingerprint===fingerprint)) return invalid('This operation was already attempted. Inspect the previous evidence.');
      const idempotencyKey=short([id,step,fingerprint].join('/'));
      const jobId=short(schema+'/motion/'+idempotencyKey);
      const claim={schema,scope,identity,step,briefId:id,tool,fingerprint,signature:ticket.signature,prev:state.prev,
        jobId,run:short(identity+'/'+jobId),cost:planned.cost,...(step===1?{plan:state.plan}:{})};
      const receipt={...claim,checksum:hash(claim)};
      const reserve=async()=>runKeyedChain(locks,path.join(dir,id),async()=>{
        const fresh=await records(id);
        if (!fresh || fresh.prev!==state.prev || hash(fresh.plan)!==hash(state.plan))
          return invalid('Budget changed before submission. Recheck the brief.');
        const final=await decide(id,fresh,text);
        if (!final.expanded || hash(final.expanded)!==hash(planned.expanded))
          return invalid('Inputs changed before submission. Nothing sent.');
        const file=path.join(dir,name(id,step));
        let handle;
        try {
          ctx.signal?.throwIfAborted();
          handle=await fsp.open(file,'wx',0o600);
          await handle.writeFile(JSON.stringify(receipt),'utf8');
          await handle.sync();
          drafts.delete(id);
        } catch {
          return invalid('Could not reserve a unique durable budget slot. No engine work was submitted.');
        } finally { await handle?.close(); }
      });
      return {ok:true,expanded:{...planned.expanded,idempotencyKey},reserve,compact:true};
    }
    async function prepare(tool,input,ticket) {
      if (ticket?.returnNext!==true) return submission(tool,input,ticket);
      const {returnNext,...authorization}=ticket;
      const result=await submission(tool,input,authorization);
      if (result.ok) result.advance=receipt=>advance(ticket,receipt);
      return result;
    }
    return {inspect,submission:prepare};
  }
  function criteriaPassed(c,limits,ground) {
    if (limits.maxSixPointPenetrationMetres!==undefined && (!Number.isFinite(ground) ||
        c.metrics.footClearance?.groundMetres!==ground || c.metrics.footClearance.status!=='measured' ||
        !shape.finite(c.metrics.maxSixPointPenetrationMetres,0,limits.maxSixPointPenetrationMetres))) return false;
    if (limits.pinTargets && (!Array.isArray(c.metrics.pinTargets) ||
        c.metrics.pinTargets.length!==limits.pinTargets.keys.length ||
        c.metrics.pinTargets.some(r=>r.status!=='passed'))) return false;
    if ((limits.stepsMin!==undefined || limits.stepsMax!==undefined) &&
        !shape.integer(c.metrics.steps,limits.stepsMin??0,limits.stepsMax??9600)) return false;
    const path=limits.trajectoryXZ;
    if (path) {
      const points=path.points, start=points[0].frame, end=points.at(-1).frame, m=c.metrics;
      if (!shape.finite(m.trajectoryErrorMetres,0,path.toleranceMetres) || m.trajectoryPeakFrame<start ||
          m.trajectoryPeakFrame>end || path.mode==='keys' && !points.some(p=>p.frame===m.trajectoryPeakFrame) ||
          m.trajectoryMeasuredFrames!==(path.mode==='keys'?points.length:end-start+1)) return false;
    }
    for (const [criterion,key] of Object.entries(RuyiMotionAssessment.motionBounds)) {
      if (!(criterion in limits)) continue;
      const value=c.metrics[key];
      if (!Number.isFinite(value) || (criterion.includes('Max')?value>limits[criterion]:value<limits[criterion])) return false;
    }
    if (limits.grip) {
      const {gripErrorMetres:error,gripPeakFrame:frame,gripPeakFraction:part}=c.metrics;
      const {startFrame=0,endFrame=c.frames,toleranceMetres}=limits.grip;
      if (!shape.finite(error,0,toleranceMetres) || !shape.integer(frame,startFrame,endFrame-1) ||
          part>0 && frame>=endFrame-1) return false;
    }
    const box=limits.carriedBox;
    if (!box) return true;
    const m=c.metrics;
    return shape.finite(m?.carriedBoxPenetrationMetres,0,box.toleranceMetres??0) &&
      m.carriedBoxMeasuredFrames===(box.endFrame??c.frames)-(box.startFrame??0);
  }
  function compact(ticket,row,base,pending) {
    // Keep the full receipt local. Re-read it only when a diagnostic calls for it.
    const short={...base,schema:row.schema,profile:'motion',run:row.run,jobId:row.jobId,state:row.state};
    if (row.operation) short.operation=row.operation;
    const result={ok:row.state==='done'||pending,state:row.state,id:row.jobId,rlink:short,
      briefId:ticket.id,next:{tool:'hyperlink',arguments:{action:'brief',brief:{id:ticket.id}}},reviewRequired:true};
    if (row.audition) result.eligibility={status:row.audition.status,eligible:row.audition.eligibleCount,
      total:row.audition.count,recommendedIndex:row.audition.recommendedIndex};
    if (row.audition?.intent) {
      const pick=row.audition.candidates.find(c=>c.index===row.audition.recommendedIndex);
      result.eligibility.intent=row.audition.intent;
      result.eligibility.intentStatus=pick?.intent?.status??(row.audition.eligibleCount?'conflict':'inconclusive');
    }
    if (pending) {
      result.pending=true;
      result.next={tool:'kimodo_status',arguments:{id:row.jobId,rlinkWait:120,rlinkBrief:ticket}};
    }
    if (row.state==='partial') result.partial=true;
    return result;
  }
  return Object.freeze({create,compact,capabilities,clear:()=>drafts.clear()});
})();
