// Validate Motion 2 evidence at the Workbench boundary. These are compact,
// typed views. Never copy a prompt, a file name supplied by an editor, a local
// path, opaque plugin payload or unrecognized setting into a replay request.
const RuyiMotionEvidence=(()=>{
  const finite=(v,min=0,max=1e12)=>Number.isFinite(v) && v>=min && v<=max;
  const integer=(v,min,max)=>Number.isInteger(v) && finite(v,min,max);
  const sha=v=>typeof v==='string' && /^[0-9a-f]{64}$/.test(v);
  const joint=v=>['left-hand','right-hand','left-foot','right-foot'].includes(v);
  const support=v=>['left','right','both','none','unknown'].includes(v);
  const framelist=(p,lo,hi)=>Array.isArray(p) && p.length===2 && integer(p[0],lo,hi-1) && integer(p[1],p[0]+1,hi);
  const project=(o,keys,lo=0)=>Object.fromEntries(keys.filter(k=>finite(o?.[k],lo)).map(k=>[k,o[k]]));
  function profile(p) {
    if (!support(p?.startSupport) || !support(p.endSupport) || !finite(p.horizontalPathMetres) ||
        !finite(p.averageSpeedMetresPerSecond) || !finite(p.turnDegrees,-1e9)) return;
    return {startSupport:p.startSupport,endSupport:p.endSupport,horizontalPathMetres:p.horizontalPathMetres,
      averageSpeedMetresPerSecond:p.averageSpeedMetresPerSecond,turnDegrees:p.turnDegrees};
  }
  function cycle(c) {
    if (!['travel','inPlace'].includes(c?.mode)) return;
    const fields=project(c,['rootGapMetres','rootVelocityGapMetresPerSecond','rotationGapDegrees',
      'angularVelocityGapDegreesPerSecond','footGapMetres']);
    if (Object.keys(fields).length!==5) return;
    return {mode:c.mode,...fields,contactMismatchChannels:integer(c.contactMismatchChannels,0,4)?c.contactMismatchChannels:null,
      ...(Array.isArray(c.travelMetres) && c.travelMetres.length===3 && c.travelMetres.every(x=>finite(x,-1e9))?{travelMetres:c.travelMetres}:{})};
  }
  function loop(v,frames) {
    if (!v || !integer(frames,6,3600) || v.periodFrames!==frames-1 || v.terminalClosureKey!==true ||
        !integer(v.blendFrames,3,120)) return;
    const before=cycle(v.before), after=cycle(v.after);
    if (before && after && before.mode===after.mode) return {periodFrames:v.periodFrames,blendFrames:v.blendFrames,
      terminalClosureKey:true,before,after,search:v.search?project(v.search,['startTrim','endTrim','checked','score']):null};
  }
  function targets(values,lo,hi) {
    if (!Array.isArray(values) || values.length>32) return;
    const out=[];
    for (const t of values) {
      if (!joint(t?.joint) || !integer(t.frame,lo,hi-1) || !finite(t.errorMetres) || !finite(t.toleranceMetres,0,10) ||
          t.passed!==(t.errorMetres<=t.toleranceMetres)) return;
      out.push({joint:t.joint,frame:t.frame,errorMetres:t.errorMetres,toleranceMetres:t.toleranceMetres,passed:t.passed});
    }
    return out;
  }
  function analysis(v,metricsView,limits) {
    if (v?.schema!=='ruyi.motion.analysis.v1' || !['measured','passed','inconclusive','failed'].includes(v.status) ||
        !framelist([v.sourceStart,v.sourceEnd],0,9600) || v.frames!==v.sourceEnd-v.sourceStart ||
        !finite(v.fps,0.01,240) || !integer(v.joints,1,1024) || !/^[a-zA-Z0-9_.-]{1,48}$/.test(v.skeleton) ||
        v.contactSource!=='fk_velocity_height' || !Array.isArray(v.issues) || v.issues.length>40) return;
    const checked=targets(v.targets,v.sourceStart,v.sourceEnd), metrics=metricsView(v.metrics);
    if (!checked || !v.limits || !v.metrics) return;
    const issues=[];
    for (const issue of v.issues) {
      const {metric,value,limit,frames,action}=issue||{};
      if ((!Object.hasOwn(limits,metric) && metric!=='targetErrorMetres') ||
          !(value===null || finite(value)) || !finite(limit) ||
          frames!==null && !framelist(frames,v.sourceStart,v.sourceEnd) ||
          !['review_root','review_acceleration','review_rotation','review_contact','review_support','review_ground',
            'review_effector','missing_evidence','sparse_evidence'].includes(action)) return;
      issues.push({metric,value,limit,frames,action,...(joint(issue.joint)?{joint:issue.joint}:{}),
        ...(action==='sparse_evidence' && finite(issue.observedValue)?{observedValue:issue.observedValue}:{})});
    }
    const expected=Object.entries(v.limits);
    if (!expected.every(([k,n])=>Object.hasOwn(limits,k) && finite(n,0,limits[k]))) return;
    const failures=expected.filter(([k,n])=>!finite(metrics[k]) || metrics[k]>n ||
      (k.startsWith('maxContact') && metrics.contactEvidence?.status!=='estimated'));
    const missed=checked.filter(t=>!t.passed);
    const state=!expected.length && !checked.length?'measured':!failures.length && !missed.length?'passed':
      missed.length || failures.some(([k,n])=>finite(metrics[k]) && metrics[k]>n)?'failed':'inconclusive';
    if (v.status!==state || issues.length!==failures.length+missed.length) return;
    for (const [k,n] of failures) {
      const value=metrics[k];
      if (!issues.some(i=>i.metric===k && i.limit===n && (finite(value) && value>n?i.value===value:
          i.value===null && (finite(value)?i.action==='sparse_evidence' && i.observedValue===value:i.action==='missing_evidence')))) return;
    }
    if (!missed.every(t=>issues.some(i=>i.metric==='targetErrorMetres' && i.joint===t.joint && i.frames?.[0]===t.frame &&
        i.value===t.errorMetres && i.limit===t.toleranceMetres))) return;
    return {status:v.status,frames:v.frames,fps:v.fps,sourceStart:v.sourceStart,sourceEnd:v.sourceEnd,
      joints:v.joints,skeleton:v.skeleton,contactSource:v.contactSource,metrics,limits:Object.fromEntries(expected),issues,
      targets:checked,profile:profile(v.profile),loop:cycle(v.loop)};
  }
  function validTargets(list) {
    if (!Array.isArray(list) || !list.length || list.length>32) return false;
    const taken=new Set();
    for (const t of list) {
      if (!joint(t?.joint) || !integer(t.frame,0,9599) ||
          Object.keys(t).some(k=>!['joint','frame','position','toleranceMetres','falloffFrames'].includes(k)) ||
          !Array.isArray(t.position) || t.position.length!==3 || !t.position.every(x=>finite(x,-10000,10000)) ||
          t.toleranceMetres!==undefined && !finite(t.toleranceMetres,0,10) ||
          t.falloffFrames!==undefined && !integer(t.falloffFrames,1,120) || taken.has(t.joint+'/'+t.frame)) return false;
      taken.add(t.joint+'/'+t.frame);
    }
    return true;
  }
  function settings(input) {
    if (!input || typeof input!=='object' || Array.isArray(input)) return;
    const out={};
    for (const [k,v] of Object.entries(input)) {
      if (['alignHeading','stabilizeFeet','blender','unreal','repair','repairSeams','lockFeet'].includes(k) && typeof v==='boolean' ||
          k==='rootMotion' && ['travel','inPlace','pelvis'].includes(v) ||
          k==='loopMode' && ['travel','inPlace'].includes(v) ||
          k==='groundMetres' && finite(v,-10000,10000) ||
          k==='phaseSearchFrames' && integer(v,0,30) || k==='searchFrames' && integer(v,0,60) ||
          k==='expectedFrames' && integer(v,3,3600) ||
          ['blendFrames','loopBlendFrames'].includes(k) && integer(v,3,120) ||
          k==='targets' && validTargets(v)) out[k]=v;
      else return {incomplete:true};
    }
    return out;
  }
  // A receipt must attest exactly the requested settings. Key order may
  // change across MCP/Python and JSON serialization, array order must not.
  function sameSettings(a,b) {
    if (a===b) return true;
    if (!a || !b || typeof a!=='object' || typeof b!=='object' || Array.isArray(a)!==Array.isArray(b)) return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && sameSettings(a[k],b[k]));
  }
  function repair(v,metricsView) {
    if (!v || !['applied','unchanged'].includes(v.status) || !Array.isArray(v.stages) || v.stages.length>4 ||
        v.fixedSupport!==true || v.evaluationSpace!=='travel') return;
    const stages=[];
    for (const s of v.stages) {
      if (!['root_spike','ground_lift','foot_lock','seam_root'].includes(s?.stage) ||
          !['accepted','rejected','skipped'].includes(s.status)) return;
      const ranges=Array.isArray(s.changedRanges)?s.changedRanges.slice(0,256).filter(r=>framelist(r,0,3600)):[];
      stages.push({stage:s.stage,status:s.status,...project(s,['maxCorrectionMetres','peakFrame','affectedFrames']),
        ...(ranges.length?{changedRanges:ranges}:{}),...(typeof s.reason==='string' &&
        /^(regressed_[a-zA-Z]{1,40}|missing_evidence|sparse_evidence|missing_ground|no_correction|no_measured_improvement)$/.test(s.reason)?
          {reason:s.reason}:{})});
    }
    return {status:v.status,stages,fixedSupport:true,evaluationSpace:'travel',lockFeet:v.lockFeet===true,
      repairSeams:v.repairSeams===true,contactEvidence:metricsView(v).contactEvidence,before:metricsView(v.before),
      after:metricsView(v.after),delivered:metricsView(v.delivered)};
  }
  function playback(v,row,submitted) {
    if (!v || v.engine!=='godot' || !/^RuyiSet_[0-9a-f]{32}$/.test(v.asset) || v.reloaded!==true ||
        !sha(v.revision) || !sha(v.sha256) || !sha(v.profile) || !integer(v.bytes,1,2**40) ||
        typeof v.project!=='string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(v.project) ||
        !integer(v.framesChecked,3,86400) || !integer(v.blendFrames,0,120) || !integer(v.skinnedMeshes,1,4096) ||
        !finite(v.maxRootStepMetres) || !finite(v.peakRotationDegrees,0,180.01) ||
        !Array.isArray(v.names) || !integer(v.names.length,2,24) || new Set(v.names).size!==v.names.length ||
        !Array.isArray(v.sourceAssets) || v.sourceAssets.length!==v.names.length ||
        !Array.isArray(v.seams) || v.transitions!==v.names.length-1 || v.transitions!==v.seams.length ||
        !row.checks.some(c=>c.name==='editor_asset_reload' && c.status==='passed') ||
        row.artifacts.length!==1 || row.artifacts[0].type!=='editor.report' ||
        !row.sources?.length || !row.sources.every(p=>/^jobs\/[a-f0-9]{32}\/editor\.json$/.test(p) && sha(row.sourceHashes?.[p])) ||
        submitted && (v.project!==submitted.project || v.blendFrames!==(submitted.blendFrames??6) ||
          submitted.actions?.length!==v.names.length || new Set(submitted.actions.map(a=>a.source)).size!==row.sources.length)) return;
    for (const [i,name] of v.names.entries()) {
      const file=v.sourceAssets[i],action=submitted?.actions?.[i];
      if (typeof name!=='string' || !/^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(name) ||
          !/^Ruyi_[0-9a-f]{32}$/.test(file?.asset) || !sha(file?.sha256) ||
          submitted && (name!==action?.name || file.asset!==action.asset || !row.sources.includes(action.source) ||
            submitted.expectedSources?.[action.source]!==row.sourceHashes[action.source])) return;
    }
    const seams=[];
    for (const [i,s] of v.seams.entries()) {
      if (s?.name!==v.names[i+1] || !integer(s.startFrame,0,v.framesChecked-1) ||
          !integer(s.endFrame,s.startFrame,v.framesChecked-1) || s.endFrame-s.startFrame!==v.blendFrames ||
          !finite(s.maxRootStepMetres) || !finite(s.peakRotationDegrees,0,180.01)) return;
      seams.push({name:s.name,startFrame:s.startFrame,endFrame:s.endFrame,
        maxRootStepMetres:s.maxRootStepMetres,peakRotationDegrees:s.peakRotationDegrees});
    }
    return {engine:v.engine,project:v.project,asset:v.asset,profile:v.profile,revision:v.revision,bytes:v.bytes,
      sha256:v.sha256,reloaded:true,skinnedMeshes:v.skinnedMeshes,framesChecked:v.framesChecked,names:v.names,
      transitions:v.transitions,blendFrames:v.blendFrames,maxRootStepMetres:v.maxRootStepMetres,
      peakRotationDegrees:v.peakRotationDegrees,seams,sourceAssets:v.sourceAssets.map(({asset,sha256})=>({asset,sha256})),
      ...Object.fromEntries(['rootPeakFrame','rotationPeakFrame'].filter(k=>integer(v[k],0,v.framesChecked-1)).map(k=>[k,v[k]]))};
  }
  function timing(v) {
    if (v?.schema!=='ruyi.motion.timing.v1' || !['cpu','worker','serial'].includes(v.lane) || !finite(v.totalMs)) return;
    const rounds=Array.isArray(v.rounds)?v.rounds.slice(0,4).filter(r=>integer(r?.seed,0,0xffffffff) && integer(r.samples,1,8) &&
      finite(r.inferenceMs)).map(({seed,samples,inferenceMs})=>({seed,samples,inferenceMs})):[];
    return {lane:v.lane,...project(v,['startupMs','workerQueueMs','gpuQueueMs','modelLoadMs','inferenceMs','exportMs',
      'previewMs','analysisMs','editorMs','validationMs','totalMs']),rounds,
      firstPreviewMs:finite(v.firstPreviewMs,0,v.totalMs)?v.firstPreviewMs:null};
  }
  return Object.freeze({profile,loop,targets,analysis,settings,sameSettings,repair,playback,timing});
})();
