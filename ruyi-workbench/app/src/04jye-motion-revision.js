// A revision has one immutable input, a single explicit edit (or advice
// only), and a whole-take audition. Never fall back to generating a take.
const RuyiMotionRevision=(()=>{
  const {integer,finite,fields}=RuyiMotionPolicy, timing=RuyiMotionTiming;
  const same=RuyiMotionEvidence.sameSettings;
  const bodyParts=['fullbody','upper-body','lower-body','left-arm','right-arm','left-hand','right-hand','left-leg','right-leg','head'];
  const model={somaskel77:'Kimodo-SOMA-RP-v1.2',smplx22:'Kimodo-SMPLX-RP-v1'};
  const capabilities={
    action:'Use action=brief with the same checks and exactly one complete 30 fps master in brief.refs. Match the skeleton and total seconds or phases, without phase prompts. Add exactly one option below. Zero-based frames, end exclusive. Reserve one audition, allow reviews separately.',
    suggestTimeMap:'Read-only stop advice on one take up to 600 frames. Set groundMetres and suggestTimeMap {startFrame,endFrame,maxRootOffsetMetres}. Enclose the one stop phase and some recovery in 5 to 240 frames. Authorize a root offset in (0,1] metres. At most six local trials. No change to the take or original verdict.',
    timeMap:'Only after review, use the same source and groundMetres. Add timeMap {startFrame,endFrame,keys:[{frame,sourceFrame}]}, 1 to 16 internal keys. Output frames increase, source frames never go backward. Endpoints stay fixed. Reserve one repair. Check for rollback and recheck the whole take.',
    patch:'For a different performance, add patch {startFrame,endFrame,bodyPart,strength,blendFrames} and a short English prompt outside brief. 30 to 300 frames on a 22 or 77 joint human. Strength 0.01 to 1, blend 2 to 120 frames on each edge. One sample and one generation. Only the window costs frameSteps, the full take must pass.',
    bodyParts,
    review:'Do not replace the original. Check unselected joints, transitions, contact and clearance on the target. A timing suggestion or trial is never the delivered result.'
  };
  function compile(raw,prompt,qualityLimits,sha) {
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) return;
    const {suggestTimeMap,timeMap,patch,...base}=raw;
    const options=[suggestTimeMap,timeMap,patch].filter(v=>v!==undefined);
    if (options.length>1 || options.some(v=>!v) || !patch && base.phases!==undefined && prompt!==undefined) return;
    const intent=RuyiMotionIntent,sequence=RuyiMotionSequence;
    const p=base.phases!==undefined?sequence.compile(base,qualityLimits,sha):
      intent.compile(base,prompt,qualityLimits,sha);
    if (!p || !options.length) return p;
    // An edit never regenerates a phase, so its text would go unused.
    if (sequence.custom(p)) return;
    if (p.refs.length!==1 || p.skeleton==='g1skel34' || p.lockFeet ||
        p.rootPath && !p.checks.criteria.trajectoryXZ || p.queryHash!==sha('') ||
        p.checks.criteria.framesMin>p.frames || p.checks.criteria.framesMax<p.frames) return;
    const {budget:b}=p;
    const edit={};
    if (patch) {
      const {startFrame:a,endFrame:e,bodyPart,strength,blendFrames}=patch;
      const n=e-a;
      if (!model[p.skeleton] || !fields(patch,['startFrame','endFrame','bodyPart','strength','blendFrames']) ||
          !integer(a,0,p.frames-30) || !integer(e,a+30,Math.min(a+300,p.frames)) || !bodyParts.includes(bodyPart) ||
          !finite(strength,.01,1) || !integer(blendFrames,2,Math.min(120,Math.floor(n/2))) ||
          typeof prompt!=='string' || !/[A-Za-z]/.test(prompt) || prompt.length>420 || /[\r\n\0]/.test(prompt) ||
          raw.samples!==undefined && raw.samples!==1) return;
      p.promptHash=sha(prompt.trim());
      edit.patch=patch;
      p.samples=1;
      b.generations=Math.min(1,b.generations);
      b.candidates=Math.min(1,b.candidates);
      b.frameSteps=Math.min(b.frameSteps,n*p.steps);
      b.repairs=0;
    } else {
      if (prompt!==undefined || p.checks.groundMetres===undefined) return;
      b.generations=b.candidates=b.frameSteps=0;
      if (timeMap) {
        if (!timing.curve(timeMap,p.frames)) return;
        edit.timeMap=timeMap;
        b.repairs=Math.min(1,b.repairs);
      } else {
        const stops=p.checks.phases?.filter(phase=>phase.intent==='stop');
        if (stops?.length!==1 || p.frames>600 || !timing.windowAllowed(suggestTimeMap,stops[0],p.frames)) return;
        edit.suggestTimeMap=suggestTimeMap;
        b.repairs=0;
        b.reviews=0;
      }
    }
    b.auditions=Math.min(1,b.auditions);
    p.edit=edit;
    return p;
  }
  function supports(p,tools) {
    if (!p.edit) return true;
    const has=(tool,field)=>!!tools?.find(t=>t.name===tool)?.inputSchema?.properties?.[field];
    return p.edit.timeMap?has('motion_compose','timeMap'):p.edit.suggestTimeMap?
      has('motion_audition','suggestTimeMap'):has('kimodo_generate','replaceRange');
  }
  const generationFrames=p=>p.edit?.patch?p.edit.patch.endFrame-p.edit.patch.startFrame:p.frames;
  function begin(p,source,prompt,{schedule,stop,audition,count,output}) {
    const {timeMap,patch,suggestTimeMap}=p.edit;
    if (!source || source.frames!==p.frames) return stop('blocked','source_unavailable');
    if (!p.budget.auditions) return stop('stop','insufficient_budget');
    if (suggestTimeMap) return audition([source],'verify_existing');
    const expectedSources={[source.path]:source.sha256};
    output.repairSource=source.ref;
    if (timeMap) {
      if (!p.budget.repairs) return stop('stop','insufficient_budget');
      const clips=[{source:source.path}];
      const args={clips,timeMap,expectedSources,expectedFrames:p.frames,blender:false,unreal:false,
        groundMetres:p.checks.groundMetres};
      return schedule('repair','local_edit','motion_compose',{clips,timeMap},args,{repairs:1});
    }
    if (count!==1) return stop('stop','insufficient_budget');
    const n=generationFrames(p),segments=[{text:prompt?.trim()||'',seconds:n/30}];
    const replaceRange={...patch,source:source.path};
    const args={model:model[p.skeleton],device:p.device,steps:p.steps,seed:p.seed,segments,replaceRange,expectedSources,
      review:false,quality:{attempts:1,peakRotationDegrees:180}};
    return schedule('generate','local_edit','kimodo_generate',{segments,replaceRange},args,
      {generations:1,candidates:1,frameSteps:n*p.steps},{promptRequired:!prompt,model:args.model,seed:p.seed});
  }
  // Report the guard of the delivered revision even after a later audition
  // or review. A failed trial is visible but never promoted to a winner.
  async function evidence(p,state,output,candidate) {
    const {sources}=state.plan,[source]=sources;
    if (!source || source.frames!==p.frames || sources.length!==1) return 'source_unavailable';
    const current=await candidate(source.ref);
    if (!current || current.sha256!==source.sha256 || current.path!==source.path ||
        current.skeleton!==p.skeleton || current.frames!==p.frames) return 'source_unavailable';
    const {patch,timeMap,suggestTimeMap}=p.edit;
    if (suggestTimeMap) return;
    const first=state.history[0];
    if (!first || first.row?.state!=='done') return;
    const row=first.row,m=row.artifacts.filter(a=>a.type==='motion.clip' && a.role==='master');
    if (m.length!==1 || row.sources?.length!==1 || row.sources[0]!==source.path ||
        row.sourceHashes?.[source.path]!==source.sha256 || m[0].frames!==p.frames ||
        m[0].skeleton!==p.skeleton || m[0].fps!==30) return 'scope_changed';
    const id={sourceRef:source.ref,sourceSha256:source.sha256,ref:m[0].ref};
    if (timeMap) {
      if (row.operation!=='motion_compose' || !m[0].timeMap || m[0].sourceSha256!==source.sha256 ||
          !same(row.settings?.timeMap,timeMap) || row.settings.groundMetres!==p.checks.groundMetres ||
          row.settings.expectedFrames!==p.frames || row.settings.blender!==false || row.settings.unreal!==false)
        return 'scope_changed';
      output.timeMap={...id,...m[0].timeMap};
      if (m[0].timeMap.status!=='applied') return 'time_map_reverted';
    } else {
      const n=generationFrames(p);
      if (row.operation!=='kimodo_generate' || m[0].seed!==p.seed ||
          !same(row.replaceRange,{...patch,source:source.path,generatedFrames:n,preservedFrames:p.frames-n}))
        return 'scope_changed';
      output.patch={...id,...patch,generatedFrames:n,preservedFrames:p.frames-n};
    }
  }
  return Object.freeze({compile,capabilities,supports,generationFrames,begin,evidence});
})();
