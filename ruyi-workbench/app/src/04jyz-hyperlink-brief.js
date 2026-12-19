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
    action:'Use hyperlink action=brief. It searches the library first. Put an optional short English action sentence in top-level prompt. All motion constraints belong INSIDE brief. Frame numbers are zero-based at 30fps. Include only known fields. This documentation is complete. Do not read workbench or engine source to learn it.',
    example:{action:'brief',prompt:'A person jogs ahead.',brief:{activity:'run',style:'neutral',seconds:3,
      rootPath:[{frame:0,x:0,z:0},{frame:89,x:0,z:6}],samples:3,budget:{generations:1,candidates:3,reviews:1},returnNext:true}},
    activities:shape.activities,styles:shape.styles,purposes:intent.purposes,
    versions:'N versions means ONE brief with samples:N (one model load), never N briefs. Add showAll:true if the user wants to see every version. It skips stock, auditions once, then proposes one kimodo_review per version, passed or not, and stops without repair or another batch. versions lists number, status, draft and previews. A draft missed a check or conflicts with the action and never becomes ready. Reviews stop at '+intent.maxima.reviews+', each covers up to 240 frames. Long takes can use them up before the chosen version is covered to its end. For existing takes pass refs, showAll:true, budget {generations:0,candidates:0} and seconds or phases that match the length of the takes.',
    choose:'After the first round show the previews with their missed checks and let the user choose. Start another round only on request.',
    criteria:'Every criterion is a hard gate. Set only numbers or counts the user stated. Do not derive thresholds from words like quick or low, report the measured values instead. Definitions over the checked range (the phase inside phases): riseMin/MaxMetres = hip height of the last frame minus the first, negative when it ends lower, blind to a dip in between. apexMinMetres = highest hip height minus the higher of first and last, upward only. startSpeedMin/endSpeedMax = mean horizontal speed in the first/last fifth. brakingMinFraction = 1 - end speed/start speed. forwardMin/MaxFraction = net travel along the facing direction / path length.',
    constraints:'Use Y-up metres. Provide scene for timed contacts, space for body volumes, targets, groundMetres, limits, biomechanics {limits}, criteria, loopMode and rootPath [{frame,x,z}]. Set constrained=true for tight spaces. Use fixedReach [{joint,anchor,maxMetres}] only for fixed anchors.',
    reference:'Optional referenceRef is a separate, same-rig master for style only. Its 35% preference cannot override hard checks. Use inspect to see percentiles.',
    intent:'Activity cues for idle, walk, run, turn, stop, jump and slide are approximate and need no criteria. For a number the user gave use startSpeedMin, endSpeedMax, brakingMinFraction (stop), absTurnMinDegrees, apexMinMetres or sidewaysMinFraction. Never pass a conflict based on style.',
    direction:'For an explicitly requested direction use criteria.forwardMinFraction or forwardMaxFraction in [-1,1]. +1 forward, -1 backward. Zero can be lateral or cancelling motion. Very short travel or unreliable facing is unknown. Check directionalTravel before spending on this constraint.',
    path:'rootPath guides generation. Set pathToleranceMetres plus pathMode keys or linear to check actual root XZ at required keys or on every frame. Use measured tolerances only.',
    carry:'Use criteria.grip {distanceMetres,toleranceMetres} and criteria.carriedBox {anchor,sizeMetres:[x,y,z],offsetMetres?,obstacles:[{boxMin,boxMax}],startFrame?,endFrame?}. World-aligned full box, both-hands or left-hand or right-hand. Verify rotation and fingers visually.',
    pins:'Use criteria.pinTargets {source,keys:[{type,sourceFrame,targetFrame,maxDistanceMetres,maxRotationDegrees?,join?}]} to reuse an approved 30 fps somaskel77 master and check pinned poses plus splice direction and speed. Whole-clip only, never in phases[].criteria. The pin source must be a delivered master; the workbench binds its SHA-256 in expectedSources.',
    budget:'brief.budget is an object of exact nonnegative integer ceilings. Defaults {generations:1,candidates:samples,repairs:1,reviews:1,auditions:3}, with showAll enough reviews up to the maximum. For zero generation use {generations:0,candidates:0}. frameSteps counts samples × frames × steps, not provider tokens.',
    missing:'Never invent measurements. For an unmeasured narrow passage use activity=walk, purpose=passage and constrained=true. Omit unknown space or scene fields so the preflight can return blockers. Do not pass null or empty lists.',
    sequence:'For one timed take with 2 to 8 distinct phases, each with an optional English prompt, use capabilities query=sequence. For independent reusable clips use query=actions.',
    edits:'Use capabilities query=edits for read-only stop advice, retiming, or a bounded body patch on one approved master.',
    costs:'For a read-only total, call action=brief with brief {costs:[briefId,...]} for 1 to 12 briefs in this session. Counts reserved work, engine observations and distinct measured outcomes. Provider tokens are separate.',
    maximum:intent.maxima,
    sets:'Use query=actions on capabilities for 2–7 independent movement clips in one bounded brief. Single clips use activity. Sets use actions.',
    evidence:'Use query=motion on capabilities or inspect for units, angle names and concise findings. On inspect, query=motion:leftKneeFlexion,upperSpineTwist requests specific channels.',
    accept:'Numbers that pass are not approval. A good performance must not hide a functional error. Keep real force and abrupt stops, do not smooth them away. Do not damage healthy parts while fixing one. Do not replace an approved version just because something newer exists.',
    follow:'Use brief.returnNext=true to receive the next proposal in each reply. Only after authorization call next.tool on toolbox-kimodo with next.arguments including rlinkBrief. Resume with brief {id:briefId}. Poll pending jobs by kimodo_status. Never restart to bypass a limit. A shortlist still needs visual review and separate import authorization.'
  };
  // Text for the connected engine only. Older ones have neither tool.
  function planning(tools) {
    if (!tools.includes('motion_plan')) return {};
    const keys=tools.includes('motion_keyframe');
    return {plan:'For objects, furniture, vehicles, partners, changing supports or a strong accent plan BEFORE generating. List every key pose, above all the ones in between: a first and a last pose alone give no usable animation. First motion_guide {"actions":["the action in a few words"]}: it returns editable recipes and an index of all of them. Start from a fitting one and change it to the scene. A recipe with an example field has a complete request: motion_guide {"example":"that name"} returns it to adapt. Then call motion_plan, add what gaps names until ready, read the topics in read with motion_guide, and show the user one short table (frame, pose, support, hands). Follow method.use. text: this brief. '+
      (keys?'keys or hybrid: motion_keyframe with those poses, look at each pose in a kimodo_review of its master, then kimodo_generate with result.keys.pins and result.keys.segments, one English sentence per segment (optional for keys). Check the result in a brief with its refs and zero generations. Cannot see the preview? Read result.keys.body line by line against what you wanted, and give obstacles. Even when passed is true, revise a take whose warnings say it walks sideways or its rhythm may be too even (see result.keys.rhythm). When the motion touches objects, pass the characterScale of the project (motion_editor_inspect or an import result) to motion_keyframe. Set unreal or blender true only for the pass that gets imported. With objects in the scene, put the actor at the placement of the motion_editor_import result. Without placement leave it at the origin.':
        'keys or hybrid: this engine has no motion_keyframe, so give each stretch between two poses its own phase with a prompt.')+
      ' A plain action that fits one sentence skips all this.'};
  }
  function remember(id,value) {
    const now=Date.now();
    for (const [key,x] of drafts) if (now>=x.expires || key===id) drafts.delete(key);
    while (drafts.size>=64) drafts.delete(drafts.keys().next().value);
    drafts.set(id,{value,expires:now+15*60*1000});
  }
  function create({dir,ctx,schema,identity,read,damaged,sha,short,qualityLimits,resolveRef,delivered,problem,search,auditionFields,tools}) {
    const scope=sha(stable([dir,identity,ctx.session?.id||'']));
    const invalid=(message,extra)=>problem('brief',message,extra);
    // Say which field was wrong. A list of rules alone makes a model try the same brief again and again.
    const known=[...intent.optionKeys,'phases','transition','patch','timeMap','suggestTimeMap'];
    const strange=brief=>{
      if (!brief || typeof brief!=='object' || Array.isArray(brief)) return '';
      if (brief.prompt!==undefined) return brief.patch===undefined && (brief.timeMap??brief.suggestTimeMap)!==undefined?
        'A timing edit takes no prompt. ':brief.patch===undefined && brief.phases!==undefined?
        'With phases there is no prompt for the whole take: each phase may have its own. ':
        'Put prompt beside brief, not inside it: {action:"brief",prompt,brief}. ';
      const names=Object.keys(brief).filter(k=>!known.includes(k) && /^[A-Za-z]{1,32}$/.test(k)).slice(0,5);
      return names.length?'brief has no field '+names.join(', ')+'. ':'';
    };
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
    async function unnamed(ref) {
      const x=await resolveRef(lookup,ref);
      return validMaster(x) && RuyiMotionEvidence.unprompted(x.row) && !(await shortfall(ref)).codes.length?masterFields(x,ref):null;
    }
    // Only a take the user named can get this far with settings unknown here.
    async function unclear(ref) {
      return (await resolveRef(lookup,ref))?.row.settings?.incomplete===true;
    }
    // What the job that made this master missed, and what the takes it was
    // revised from missed, unless an edit since then met the same request.
    // Kept out of masterFields, which saved plans are compared with.
    async function shortfall(ref) {
      const misses=[], edits=[];
      let x=await resolveRef(lookup,ref);
      while (x?.a && !edits.some(e=>e.run===x.row.run)) {
        const {row,a}=x;
        const codes=RuyiMotionEvidence.missed(row).filter(code=>!edits.some(e=>RuyiMotionEvidence.settled(code,e,row)));
        if (codes.length) misses.push({path:a.path,codes,source:edits.length>0});
        edits.push(row);
        const from=RuyiMotionEvidence.revised(row), source=from && await owner(from.path);
        x=source && source.a.sha256===row.sourceHashes?.[from.path] &&
          (from.frames===undefined || from.frames===source.a.frames)?source:null;
      }
      return {codes:[...new Set(misses.flatMap(m=>m.codes))],misses};
    }
    async function owner(path) {
      const m=typeof path==='string' && /^jobs\/([a-f0-9]{32})\//.exec(path);
      if (!m || !identity) return null;
      for (const suffix of ['','/masters']) {
        const row=await lookup(short(identity+'/'+m[1]+suffix));
        if (!delivered(row) || row.legacy) continue;
        const x=row && {row,a:row.artifacts?.find(a=>a.path===path && a.role==='master' && a.type==='motion.clip')};
        if (validMaster(x)) return x;
      }
      return null;
    }
    async function pinned(path) {
      const x=await owner(path);
      return x && masterFields(x,x.a.ref);
    }
    async function shortlist(plan,query,reference) {
      const explicit=plan.refs.length>0;
      // New versions to compare are new samples. Stock joins only by ref.
      if (plan.showAll && !explicit) return [];
      // A class or an explicit source is a retrieval hint, never a pass.
      const term=query.trim() || (plan.purpose!=='general'?plan.purpose:plan.activity!=='general'?plan.activity:'');
      // Nothing measured can show that a take of the same length performs the
      // user's own words, so it is not offered as a match for them.
      if (!term && !explicit && (!plan.sequence || sequence.custom(plan))) return [];
      const options={action:'library',skeleton:plan.skeleton,limit:40};
      let entries,discovered=false;
      // Sort out unusable stock before deciding that nothing matched, or one
      // flawed take with the right tag would hide every clean one without it.
      const usable=async filter=>{
        const kept=[];
        for (const m of (await search(filter)).items) {
          const master=await unnamed(m.ref);
          if (master) kept.push({...m,master});
        }
        return kept;
      };
      if (explicit) {
        // One inventory pass for up to twelve inputs, including their previews.
        const {items}=await search(options,new Set(plan.refs));
        entries=plan.refs.map(ref=>items.find(m=>m.ref===ref)||{ref});
      } else {
        Object.assign(options,{framesMin:plan.checks.criteria.framesMin,framesMax:plan.checks.criteria.framesMax});
        entries=await usable({...options,query:term});
        // Older masters have no activity tag. Spend a CPU audition on them
        // only with an explicit motion class and room in the declared budget.
        // Never widen an explicit search or spend the only check reserved for
        // a new take. Discovery alone is not semantic evidence.
        if (!entries.length && !query.trim() && plan.checks.intent &&
            (plan.budget.auditions>1 || !plan.budget.generations || !plan.budget.candidates)) {
          entries=await usable(options);
          discovered=true;
        }
      }
      const selected=[];
      for (const m of entries) {
        const a=explicit?await candidate(m.ref):m.master;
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
    // prompt is the top-level sentence, or the list of phase sentences when
    // the take carries its own text. Neither is stored anywhere.
    async function decide(id,state,prompt) {
      const {plan:{intent:p,sources,reference},history,used,prev}=state;
      const latest=history.at(-1), limits=p.budget, step=history.length+1;
      const propose=(output,stage,reason,tool,required,expanded,cost,flags={})=>{
        const signature=hash({step,id,prev,tool,stage,sources,reference,request:stage==='generate'?p.promptHash||sequence.sealed(p,required):expanded});
        const ticket={id,step,signature};
        const next={tool,arguments:{...required,rlinkBrief:ticket},...flags};
        return {output:{...output,stage,reasons:[reason],next},expanded,cost:{...zero(),...cost}};
      };
      if (p.actions) return RuyiMotionSet.decide(id,state,{candidate,shortfall,unclear,criteriaPassed,hash,zero,schema,delivered,schedule:propose,resolvePin:pinned});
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
      if (p.showAll) {
        // Existing takes have their own length, whatever the brief declares.
        const lengths=sources.length?sources.map(x=>x.frames):Array(p.refs.length||p.samples).fill(p.frames);
        const need=lengths.reduce((sum,n)=>sum+Math.ceil(n/240),0);
        if (limits.reviews<need) output.guidance.push('Showing every version in full needs '+need+' reviews, this budget has '+
          limits.reviews+' (maximum '+intent.maxima.reviews+'). Say which parts stay unseen.');
      }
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
        const staged=sequence.custom(p), gaps=staged?sequence.missing(p,prompt):[];
        const text=staged?'':intent.promptFor(p,prompt);
        const args=p.sequence?sequence.generate(p,count,used.generations,staged?prompt:undefined):intent.generation(p,count,used.generations,text);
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
        const segments=p.promptHash?[{text,seconds:p.seconds}]:staged?sequence.proposal(p,args.segments,prompt):args.segments;
        return schedule('generate',reason,'kimodo_generate',{segments},args,
          {generations:1,candidates:count,frameSteps:count*p.frames*p.steps},
          {promptRequired:!!p.promptHash && !text || gaps.length>0,...(gaps.length?{promptPhases:gaps}:{}),model:args.model,seed:args.seed,reason:'Verify every draft on CPU before preview.'});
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
      // One lost preview must not hide the versions that are already there.
      const lost=p.showAll && claim.tool==='kimodo_review' && !delivered(row);
      if (!lost && (!delivered(row) || row.operation!==claim.tool)) return stop('stop','retry_blocked');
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
        assessed.push({c,master:{...master,previews:source.previews||[]},short:await shortfall(source.ref),vague:await unclear(source.ref)});
      }
      const {c,master,short:{codes:unmet,misses},vague}=assessed.find(e=>e.c.index===audit.recommendedIndex)||assessed[0];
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
      const reviews=history.slice(history.indexOf(auditionStep)+1,lost?-1:undefined),spent=new Set();
      // Follow one master through contiguous, frame-exact previews from this
      // brief or an earlier one. Each paid review is accounted for once.
      const watched=async m=>{
        const clips=[];
        let end=0;
        while (end<m.frames) {
          const {startFrame,endFrame}=sequence.range(m.frames,end);
          const film=e=>e.row?.artifacts.find(a=>a.role==='preview' && a.type==='video' &&
            a.sourceSha256===m.sha256 && a.sourceStart===startFrame && a.sourceEnd===endFrame && a.frameAligned);
          const paid=reviews.find(e=>!spent.has(e) && film(e));
          let ref;
          if (paid) {
            if (!delivered(paid.row) || paid.row.operation!=='kimodo_review' || paid.row.sourceHashes?.[m.path]!==m.sha256) return;
            ref=film(paid).ref;
            spent.add(paid);
          } else {
            const saved=await verifiedPreview(m,auditionStep.row.created,startFrame,endFrame);
            if (saved && !saved.fresh) return {clips,end,stale:saved};
            if (!saved) break;
            ref=saved.ref;
          }
          clips.push({ref,startFrame,endFrame,full:!startFrame && endFrame===m.frames});
          end=endFrame;
        }
        return {clips,end};
      };
      const recheck=saved=>{
        output.next={tool:'kimodo_status',arguments:{id:saved.id,rlinkBrief:{id,step:claim.step,signature:claim.signature}}};
        return stop('resume','review_required');
      };
      const shot=(m,start)=>{
        const {endFrame}=sequence.range(m.frames,start);
        return {source:m.path,seconds:(endFrame-start)/30,fps:30,sourceFps:30,start:start/30,
          expectedSources:{[m.path]:m.sha256}};
      };
      const film=(stage,reason,m,start)=>{
        const args=shot(m,start),{source,seconds}=args;
        return schedule(stage,reason,'kimodo_review',{source,...(m.frames>240?{start:args.start,seconds}:{})},args,{reviews:1});
      };
      const cover=(m,{clips,end})=>{
        if (clips.length) output.preview=clips.at(-1);
        if (m.frames>240) {
          output.previews=clips;
          output.coverage={reviewedFrames:end,frames:m.frames,full:end===m.frames,
            pending:end===m.frames?[]:[{startFrame:end,endFrame:m.frames}]};
        }
      };
      const passed=audit.status==='passed' && c.status==='passed' && c.index===audit.recommendedIndex;
      const weak='Movement evidence is weak or missing. Confirm the requested action and timing visually.';
      if (p.showAll) {
        // A preview shows a version, it does not judge it. Only the audition
        // can name a candidate. A missed check stays a draft to the end, and
        // neither a repair nor another batch starts behind the user's back.
        const versions=[];
        for (const {c:v,master:m,short:{codes:miss,misses},vague} of assessed) {
          const seen=await watched(m);
          if (!seen) return stop('stop','scope_changed');
          if (seen.stale) return recheck(seen.stale);
          versions.push({v,m,miss,misses,vague,...seen});
        }
        if (spent.size!==reviews.length) return stop('stop','scope_changed');
        // Takes of one batch keep the numbers they were made with, also when
        // a later brief compares only some of them.
        const batch=versions.map(x=>x.m.candidate);
        const numbered=batch.every(Boolean) && new Set(batch).size===batch.length &&
          new Set(versions.map(x=>x.m.path.slice(5,37))).size===1;
        for (const x of versions) {
          x.n=numbered?x.m.candidate:x.v.index;
          // The journal keeps only a fingerprint, so match the lost window to it.
          for (let start=x.end;lost && start<x.m.frames;start=sequence.range(x.m.frames,start).endFrame) {
            if (hash({tool:'kimodo_review',args:shot(x.m,start)})!==claim.fingerprint) continue;
            x.lost={state:row.state,startFrame:start,endFrame:sequence.range(x.m.frames,start).endFrame};
            break;
          }
        }
        versions.sort((a,b)=>a.n-b.n);
        output.versions=versions.map(({n,v,m,miss,clips,end,lost:failure})=>({version:n,ref:m.ref,sha256:m.sha256,frames:m.frames,
          status:v.status,draft:!v.eligible || phase.cueStatus(v)==='conflict',
          ...(miss.length?{delivery:miss[0]}:{}),
          ...(v.issues.length?{issues:v.issues.slice(0,2)}:{}),
          ...(v.intent && v.intent.status!=='supported'?{intent:{status:v.intent.status,reasons:v.intent.reasons}}:{}),
          ...(phase.missed(v).length?{missedPhases:phase.missed(v)}:{}),
          previews:clips.map(({ref,startFrame,endFrame})=>({ref,startFrame,endFrame})),full:end===m.frames,
          ...(failure?{previewFailed:failure}:{})}));
        if (passed) output.candidate=master.ref;
        // Every version gets its first window. Then a passing one is completed
        // before any other, so a short budget still ends with a usable take.
        const mine=passed && versions.find(x=>x.v===c);
        const pending=versions.filter(x=>x.end<x.m.frames).sort((a,b)=>Number(!b.end)-Number(!a.end) ||
          Number(b===mine)-Number(a===mine) || a.clips.length-b.clips.length || a.n-b.n);
        const latest=reviews.at(-1)?.row?.artifacts.map(a=>a.ref)||[];
        if (!lost) for (const {n,clips} of versions) for (const clip of clips)
          if (latest.includes(clip.ref)) output.preview={version:n,...clip};
        if (pending.length && !lost && remain('reviews')) return film('compare','show_all',pending[0].m,pending[0].end);
        const flawed=versions.filter(x=>x.miss.length);
        const gaps=[...(pending.some(x=>x!==mine)?['versions_unseen']:[]),
          ...(pending.length && !remain('reviews')?['insufficient_budget']:[]),...new Set(flawed.flatMap(x=>x.miss))];
        const notes=[];
        if (flawed.length) notes.push(RuyiMotionEvidence.unmetNote(flawed.map(x=>['Version '+x.n,x.misses])));
        if (versions.some(x=>x.vague)) notes.push(RuyiMotionEvidence.unclearNote(versions.filter(x=>x.vague).map(x=>'Version '+x.n)));
        if (versions.some(x=>['weak','inconclusive'].includes(x.v.intent?.status))) notes.push(weak);
        const broken=versions.find(x=>x.lost);
        if (lost) {
          // This journal ends at the lost job. The others continue in a new
          // brief, which reuses the previews that were delivered. It has its
          // own ceilings, so the advice hands over what the user has left.
          // A passing version comes first, as it does in the budget above.
          let left=remain('reviews');
          const windows=x=>{
            let n=0;
            for (let at=x.end;at<x.m.frames;at=sequence.range(x.m.frames,at).endFrame) n++;
            return n;
          };
          const again=(list,lead,send)=>{
            const need=list.reduce((n,x)=>n+windows(x),0), n=Math.min(need,left), refs=list.map(x=>x.m.ref);
            const cost=need+' review'+(need>1?'s':'');
            left-=n;
            if (!n) return lead+' takes '+cost+' with refs '+JSON.stringify(refs)+', but this budget has none left. Ask the user first.';
            return lead+send+' the same motion fields plus '+JSON.stringify({refs,showAll:true,budget:{generations:0,candidates:0,reviews:n}})+'.'+
              (n<need?' Showing everything takes '+cost+' and this budget has '+n+' left for it. Ask the user before raising reviews.':'');
          };
          notes.push(broken?'The preview of version '+broken.n+' was not delivered.':'One preview was not delivered.');
          if (broken && broken===mine) notes.push(p.refs.length===1?'It was already previewed alone. Report it instead of retrying.':
            'Version '+broken.n+' passed its checks and can be retried once, alone. '+again([broken],'The retry',': send'));
          const rest=versions.filter(x=>x!==broken);
          if (rest.some(x=>x.end<x.m.frames)) notes.push(again(rest,'Seeing the other versions',': send a new brief with'));
        }
        notes.push('Show every version with its missed checks. Let the user choose before any edit or new batch.');
        output.guidance.push(...notes);
        const finish=(...result)=>({...stop(...result),notes});
        if (mine) cover(mine.m,mine);
        if (mine && mine.end===mine.m.frames) return finish('ready','confirmed_preview',...(lost?['preview_failed']:[]),...gaps);
        if (lost) return finish('stop','retry_blocked','preview_failed',...gaps);
        if (mine) return finish('stop',mine.end?'preview_incomplete':'review_required',...gaps);
        return finish('stop',audit.status==='inconclusive'?'missing_evidence':audit.eligibleCount?'intent_conflict':'hard_failure',...gaps);
      }
      if ((audit.intent || audit.phaseCount) && audit.eligibleCount && !audit.recommendedIndex) {
        if (p.sequence) return stop('stop','intent_conflict','sequence_requires_local_edit');
        // A database full of the wrong action must not trigger its preview.
        // At most one already-budgeted fresh batch may resolve a library miss.
        if (claim.tool==='motion_audition' && used.generations===0 && remain('generations') && count && remain('auditions'))
          return generate('intent_conflict');
        return stop('stop','intent_conflict');
      }
      const notes=[...(unmet.length?[RuyiMotionEvidence.unmetNote([['The selected take',misses]])]:[]),
        ...(vague?[RuyiMotionEvidence.unclearNote(['The selected take'])]:[])];
      output.guidance.push(...notes);
      if (c.intent && c.intent.status!=='supported') output.guidance.push(weak);
      if (pool.some(x=>x.discovered) && audit.eligibleCount &&
          !assessed.some(e=>e.c.intent?.status==='supported' && e.c.eligible)) {
        if (audit.status==='inconclusive' || c.intent?.status==='inconclusive') return stop('stop','missing_evidence');
        if (claim.tool==='motion_audition' && used.generations===0 && remain('generations') && count && remain('auditions'))
          return generate('no_match');
        return stop('stop',c.intent?.status==='conflict'?'intent_conflict':'review_required');
      }
      if (passed) {
        output.candidate=master.ref;
        const seen=await watched(master);
        if (!seen) return stop('stop','scope_changed');
        if (seen.stale) return recheck(seen.stale);
        if (spent.size!==reviews.length) return stop('stop','scope_changed');
        cover(master,seen);
        const finish=(...result)=>({...stop(...result,...unmet),...(notes.length?{notes}:{})});
        if (seen.end===master.frames) return finish('ready','confirmed_preview');
        if (!remain('reviews')) return finish('stop',seen.end?'preview_incomplete':'review_required','insufficient_budget');
        return film('review','review_required',master,seen.end);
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
      let id,initial,words=prompt;
      if (brief?.id!==undefined) {
        if (!isId(brief.id) || !shape.fields(brief,['id'])) return invalid('Use brief {id} to resume a controlled workflow.');
        id=brief.id;
      } else if (brief?.actions!==undefined) {
        const body=prompt===undefined && RuyiMotionSet.compile(brief,qualityLimits,sha);
        if (!body || Buffer.byteLength(stable(body))>32768)
          return invalid('Check the action set, durations and shared budget. See capabilities with query=actions.');
        id=identify(body);
        const stock=RuyiMotionSet.blockers(body).length?{sources:[]}:await RuyiMotionSet.stock(body,{search,candidate,unnamed});
        if (!stock) return invalid('Check stock references, unique masters, skeleton and requested durations.');
        initial={intent:body,...stock};
      } else {
        const body=revision.compile(brief,prompt,qualityLimits,sha);
        if (!body || Buffer.byteLength(stable(body))>32768) return invalid(strange(brief)+'Check the brief fields, units and limits. '+
          (Array.isArray(brief?.phases) && brief.phases.some(p=>p?.prompt!==undefined)?
            'A phase prompt is one English line of at most '+sequence.promptMax+' characters, and edits take none. ':'')+
          (brief?.showAll!==undefined?'showAll is a boolean and does not combine with query. ':'')+'See hyperlink capabilities.');
        if (sequence.custom(body)) words=brief.phases.map(p=>p.prompt);
        id=identify(body);
        const blocked=intent.blockers(body);
        if (body.sequence) blocked.push(...sequence.blockers(body,{}));
        const reference=!blocked.length && body.referenceRef?await candidate(body.referenceRef):undefined;
        const sources=blocked.length?[]:await shortlist(body,brief.query||'',reference);
        initial={intent:body,sources:sources||[],...(reference?{reference}:{})};
        if (!sources) {
          const {output}=await decide(id,{plan:initial,history:[],used:zero(),prev:id},words);
          delete output.next;
          return {...output,stage:'blocked',reasons:['source_unavailable']};
        }
      }
      const state=await records(id,initial);
      if (!state) return invalid('No accessible complete brief. Recheck project, session and component before retrying.');
      if (prompt!==undefined && (typeof prompt!=='string' || sha(prompt.trim())!==state.plan.intent.promptHash))
        return invalid('The prompt changed. Inspect the existing brief and account for earlier work first.');
      const {output}=await decide(id,state,words);
      if (inline && output.next) output.next.arguments.rlinkBrief.returnNext=true;
      if (!state.history.length && initial && output.next) remember(id,initial);
      return output;
    }
    // Never execute here. Returning the next bounded proposal with the
    // current receipt saves a provider round trip while preserving the same
    // tool permission, evidence validation, argument binding and wx claim.
    async function advance(ticket,receipt) {
      if (!ticket.returnNext || receipt.pending) return receipt;
      const state=await records(ticket.id);
      if (!state || state.history.length!==ticket.step) return receipt;
      const {output,notes}=await decide(ticket.id,state);
      // A failed job ends the work, except that finished previews and the misses of a chosen clip stay visible.
      if (!receipt.ok && !output.versions && !notes) return receipt;
      if (output.step!==ticket.step+1 || output.stage==='resume' && output.next?.arguments.id===receipt.id) return receipt;
      const next={...receipt,stage:output.stage,reasons:output.reasons,budget:output.budget};
      if (output.next) {
        next.next=output.next;
        next.next.arguments.rlinkBrief.returnNext=true;
      } else delete next.next;
      if (output.candidate) next.candidate=output.candidate;
      // An audition counts its own inputs, which need not match the version
      // numbers. Name the take by its version, once the list is known.
      if (state.plan.intent.showAll && next.eligibility) {
        const {recommendedIndex,...rest}=next.eligibility;
        const pick=output.versions?.find(v=>v.ref===output.candidate);
        next.eligibility={...rest,...(pick?{recommendedVersion:pick.version}:{})};
      }
      if (output.items) {
        if (!output.next) next.items=output.items;
        if (output.checking) next.checking=output.checking;
        if (output.missing) next.missing=output.missing;
      }
      if (output.preview) next.preview=output.preview;
      if (notes && !output.next) next.guidance=notes;
      // The list repeats each version, so send it once the last one is in.
      if (output.versions && !output.next) next.versions=output.versions.map(({sha256,...v})=>v);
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
      const spec=state.plan.intent;
      const staged=tool==='kimodo_generate' && sequence.custom(spec);
      if (staged && !sequence.accepts(spec,input.segments,sha))
        return invalid('Supply the exact English text used for planning in every phase that has its own.');
      const text=staged?input.segments.map(s=>s.text):tool==='kimodo_generate'?input.segments?.[0]?.text:undefined;
      if (!revision.supports(spec,tools))
        return invalid('The current Motion Engine lacks the requested edit. Update it before submitting.');
      if (!sequence.supports(spec,auditionFields))
        return invalid('This Motion Engine cannot verify the requested phases, gesture, step counts, foot clearance or pose pins. Update the component first.');
      if (tool==='kimodo_generate' && !staged && (typeof text!=='string' || !text.trim() || text.length>420 ||
          spec.promptHash && sha(text.trim())!==spec.promptHash)) return invalid('Supply the exact English prompt used for planning.');
      const planned=await decide(id,state,text);
      const action=planned.output.next;
      if (!planned.expanded || !action || action.tool!==tool || !RuyiMotionEvidence.sameSettings(action.arguments.rlinkBrief,ticket))
        return invalid('This step has expired or has already been reserved. Resume by brief ID.',{stage:planned.output.stage});
      const {rlinkBrief,...required}=action.arguments;
      // The brief also names settings it fills in by itself, such as model and seed. Repeating one of them changes nothing.
      const equal=RuyiMotionEvidence.sameSettings, given=input||{};
      const extra=Object.keys(given).filter(k=>!Object.hasOwn(required,k) && !equal(given[k],planned.expanded[k]));
      const missing=Object.keys(required).filter(k=>!Object.hasOwn(given,k));
      const changed=Object.keys(required).filter(k=>Object.hasOwn(given,k) && !equal(given[k],required[k]));
      if (extra.length || missing.length || changed.length) {
        const list=(label,keys)=>keys.length?' '+label+': '+keys.slice(0,12).map(k=>k.slice(0,40)).join(', ')+'.':'';
        return invalid('The controlled step accepts only its proposed arguments. Nothing was submitted. Send next.arguments from the brief as they are, '+
          'or leave out rlinkBrief to use your own settings.'+list('Remove',extra)+list('Restore',changed)+list('Add',missing));
      }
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
  return Object.freeze({create,compact,capabilities,planning,clear:()=>drafts.clear()});
})();
