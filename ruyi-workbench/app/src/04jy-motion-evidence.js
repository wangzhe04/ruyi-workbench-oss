// Validate Motion 2 evidence at the Workbench boundary. These are compact,
// typed views. Never copy a prompt, a file name supplied by an editor, a local
// path, opaque plugin payload or unrecognized setting into a replay request.
const RuyiMotionEvidence=(()=>{
  const finite=(v,min=0,max=1e12)=>Number.isFinite(v) && v>=min && v<=max;
  const integer=(v,min,max)=>Number.isInteger(v) && finite(v,min,max);
  const sha=v=>typeof v==='string' && /^[0-9a-f]{64}$/.test(v);
  const joint=v=>['left-hand','right-hand','left-foot','right-foot'].includes(v);
  const sceneJoint=v=>joint(v) || v==='pelvis';
  const vector=v=>Array.isArray(v) && v.length===3 && v.every(n=>finite(n,-10000,10000));
  function sceneRequest(v) {
    if (!Array.isArray(v) || !integer(v.length,1,24)) return false;
    return v.every(r=>r && Object.keys(r).every(k=>['joint','mode','position','boxMin','boxMax','radiusMetres',
      'toleranceMetres','startFrame','endFrame'].includes(k)) && sceneJoint(r.joint) &&
      ['contact','avoid'].includes(r.mode) && integer(r.startFrame??0,0,9599) &&
      integer(r.endFrame??9600,(r.startFrame??0)+1,9600) && finite(r.toleranceMetres??.005,0,.25) &&
      finite(r.radiusMetres??0,0,.25) && !Object.values(r).includes(null) &&
      (r.position!==undefined?vector(r.position) && r.mode==='contact' && !r.radiusMetres &&
        r.boxMin===undefined && r.boxMax===undefined:vector(r.boxMin) && vector(r.boxMax) &&
        r.boxMin.every((n,i)=>n<r.boxMax[i])));
  }
  const sceneKeys=['maxPenetrationMetres','maxContactErrorMetres','maxHoverMetres'];
  function scene(v,lo,hi,expected) {
    if (v?.schema!=='ruyi.motion.scene.v1' || v.unit!=='m' || v.up!=='Y' || !integer(hi,lo+1,9600) ||
        !Array.isArray(v.constraints) || !integer(v.constraints.length,1,24) ||
        expected && (!sceneRequest(expected) || expected.length!==v.constraints.length)) return;
    const constraints=[];
    for (const [i,r] of v.constraints.entries()) {
      if (r?.index!==i+1) return;
      const spec={joint:r.joint,mode:r.mode,startFrame:r.startFrame,endFrame:r.endFrame,radiusMetres:r.radiusMetres,
        toleranceMetres:r.toleranceMetres,...(r.position?{position:r.position}:{boxMin:r.boxMin,boxMax:r.boxMax})};
      if (!sceneRequest([spec]) || !framelist([r.startFrame,r.endFrame],0,9600) || !finite(r.toleranceMetres,0,.25) ||
          !finite(r.radiusMetres,0,.25) || expected && !sameSettings(spec,{startFrame:lo,endFrame:hi,
            radiusMetres:0,toleranceMetres:.005,...expected[i]})) return;
      const start=Math.max(lo,r.startFrame),end=Math.min(hi,r.endFrame);
      const {measuredFrames,missingFrames,violatedFrames,peakFrame}=r;
      if (!integer(measuredFrames,0,Math.max(0,end-start)) || missingFrames!==r.endFrame-r.startFrame-measuredFrames ||
          !sceneKeys.every(k=>r[k]===null || finite(r[k]))) return;
      const peak=r[r.mode==='contact'?'maxContactErrorMetres':'maxPenetrationMetres'];
      const sweep=['violatedIntervals','peakFraction','penetrationFraction'].some(k=>k in r);
      const between=sweep?r.violatedIntervals:0;
      if (sweep) {
        const location=(part,at,available)=>available?
          finite(part,0,1) && part<1 && integer(at,start,end-1) &&
          (!part || !r.position && measuredFrames>=2 && at+1<end):part===null;
        if (!integer(between,0,Math.max(0,measuredFrames-1)) ||
            between && (r.position || !r.peakFraction && !violatedFrames) ||
            !location(r.peakFraction,peakFrame,measuredFrames) ||
            !location(r.penetrationFraction,r.penetrationFrame,r.maxPenetrationMetres!==null) ||
            r.peakFraction && (r.peakFraction!==r.penetrationFraction || peakFrame!==r.penetrationFrame ||
              peak!==r.maxPenetrationMetres)) return;
      }
      if (measuredFrames ? !integer(violatedFrames,0,measuredFrames) || !integer(peakFrame,start,end-1) ||
          !finite(peak) || (peak>r.toleranceMetres)!==!!(violatedFrames || between) :
          violatedFrames!==null || peakFrame!==null || peak!==null) return;
      const status=violatedFrames || between?'failed':missingFrames?'inconclusive':'passed';
      if (status!==r.status) return;
      const entry={index:i+1,...spec,status,measuredFrames,missingFrames,violatedFrames,peakFrame};
      if (sweep) Object.assign(entry,{violatedIntervals:between,peakFraction:r.peakFraction,
        penetrationFraction:r.penetrationFraction});
      for (const key of sceneKeys) entry[key]=r[key];
      for (const key of ['penetrationFrame','contactPeakFrame','hoverFrame'])
        if (integer(r[key],start,end-1)) entry[key]=r[key];
      constraints.push(entry);
    }
    const failedCount=constraints.filter(r=>r.status==='failed').length;
    const unknownCount=constraints.filter(r=>r.status==='inconclusive').length;
    const status=failedCount?'failed':unknownCount?'inconclusive':'passed';
    if (v.status!==status || v.failedCount!==failedCount || v.unknownCount!==unknownCount) return;
    const summary={status,failedCount,unknownCount};
    for (const k of sceneKeys) {
      const measured=constraints.map(r=>r[k]).filter(n=>n!==null);
      summary[k]=measured.length?Math.max(...measured):null;
      if (summary[k]!==v[k]) return;
    }
    const repair=v.repair;
    if (!repair || typeof repair.requested!=='boolean' || !sameSettings(summary,repair.after) ||
        !(repair.requested?['unchanged','applied'].includes(repair.status):repair.status==='not_requested') ||
        !integer(repair.affectedFrames,0,hi-lo) || !finite(repair.maxCorrectionMetres,0,.081)) return;
    return {schema:v.schema,unit:'m',up:'Y',constraints,...summary,repair:{requested:repair.requested,
      status:repair.status,affectedFrames:repair.affectedFrames,maxCorrectionMetres:repair.maxCorrectionMetres,
      before:project(repair.before,[...sceneKeys,'failedCount','unknownCount']),after:summary}};
  }
  // Monocular orientation is an observation, never proof of depth, tracking
  // identity or a safe edit. A legacy report has no orientation evidence.
  function facing(v,frames,corrected) {
    const unavailable={status:'unavailable',reviewRequired:true};
    if (!integer(frames,2,240) || !v || typeof v.reviewRequired!=='boolean' ||
        !['auto','front','back'].includes(v.requested) || !['front','back','unknown'].includes(v.initialFacing) ||
        !['guided','estimated','ambiguous','side_view'].includes(v.status) ||
        !integer(v.correctionFrames,0,frames) || v.correctionFrames!==corrected ||
        !integer(v.unreliableFrames,0,frames) || !integer(v.projectionCrossings,0,frames-1) ||
        v.status==='guided' && (v.requested==='auto' || v.requested!==v.initialFacing) ||
        v.status==='side_view' && v.initialFacing!=='unknown') return unavailable;
    const uncertain=v.status==='ambiguous' || v.status==='side_view' || v.initialFacing==='unknown' ||
      v.projectionCrossings>0 || v.unreliableFrames*5>frames;
    return {requested:v.requested,status:v.status,initialFacing:v.initialFacing,reviewRequired:v.reviewRequired||uncertain,
      correctionFrames:v.correctionFrames,unreliableFrames:v.unreliableFrames,projectionCrossings:v.projectionCrossings};
  }
  function promptBatch(v,masters) {
    if (!integer(v?.count,2,8) || v.count!==masters.length || !Array.isArray(v.frames) || v.frames.length!==v.count ||
        !masters.every((a,i)=>a.candidate===i+1 && integer(a.frames,1,9600) && v.frames[i]===a.frames) ||
        v.modelLoads!==1 || v.reuses!==v.count-1 || !finite(v.maxSeconds,1,3600)) return;
    return {count:v.count,frames:v.frames,modelLoads:1,reuses:v.reuses,maxSeconds:v.maxSeconds};
  }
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
        v.contactSource!=='fk_velocity_height' || !Array.isArray(v.issues) || v.issues.length>184) return;
    const checked=targets(v.targets,v.sourceStart,v.sourceEnd), metrics=metricsView(v.metrics);
    if (!checked || !v.limits || !v.metrics) return;
    if (v.metrics.footClearance!==undefined) {
      metrics.footClearance=RuyiMotionAssessment.footClearance(v.metrics.footClearance,v.sourceStart,v.sourceEnd,v.joints);
      if (!metrics.footClearance || metrics.footClearance.groundMetres!==v.metrics.groundMetres) return;
    }
    const measured=v.scene!==undefined?scene(v.scene,v.sourceStart,v.sourceEnd):null;
    if (v.scene!==undefined && !measured) return;
    const body=v.space!==undefined?RuyiMotionAssessment.space(v.space,v.sourceStart,v.sourceEnd):null;
    const bio=v.biomechanics!==undefined?RuyiMotionAssessment.biomechanics(v.biomechanics,v.sourceStart,v.sourceEnd,v.fps,true):null;
    if (v.space!==undefined && !body || v.biomechanics!==undefined && !bio) return;
    const extra=RuyiMotionAssessment.diagnosticIssues(body,bio);
    const remaining=extra.slice();
    const issues=[];
    const sceneIssues=new Set();
    for (const issue of v.issues) {
      const {metric,value,limit,frames,action}=issue||{};
      const special=remaining.findIndex(r=>sameSettings(r,issue));
      if (special>=0) {
        issues.push(remaining.splice(special,1)[0]);
        continue;
      }
      if (metric==='sceneContactErrorMetres' || metric==='scenePenetrationMetres') {
        const r=measured?.constraints[issue.index-1], contact=r?.mode==='contact';
        if (!r || sceneIssues.has(issue.index) || r.index!==issue.index || r.status==='passed' || r.joint!==issue.joint ||
            r.toleranceMetres!==limit || contact!==(metric==='sceneContactErrorMetres')) return;
        if (r.status==='inconclusive' ? value!==null || frames!==null || action!=='missing_evidence' :
            value!==(contact?r.maxContactErrorMetres:r.maxPenetrationMetres) ||
            action!==(contact?'review_scene_contact':'review_scene_collision') ||
            !sameSettings(frames,[r.peakFrame,r.peakFrame+(r.peakFraction?2:1)])) return;
        issues.push({metric,value,limit,frames,action,joint:r.joint,index:r.index});
        sceneIssues.add(issue.index);
        continue;
      }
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
    const signals=[state,measured?.status,body?.status,bio?.status];
    const combined=['failed','inconclusive','passed','measured'].find(k=>signals.includes(k));
    if (v.status!==combined || (measured||body||bio) && v.numericStatus!==state ||
        measured && sceneIssues.size!==measured.failedCount+measured.unknownCount || remaining.length ||
        issues.length!==failures.length+missed.length+sceneIssues.size+extra.length) return;
    for (const [k,n] of failures) {
      const value=metrics[k];
      if (!issues.some(i=>i.metric===k && i.limit===n && (finite(value) && value>n?i.value===value:
          i.value===null && (finite(value)?i.action==='sparse_evidence' && i.observedValue===value:i.action==='missing_evidence')))) return;
    }
    if (!missed.every(t=>issues.some(i=>i.metric==='targetErrorMetres' && i.joint===t.joint && i.frames?.[0]===t.frame &&
        i.value===t.errorMetres && i.limit===t.toleranceMetres))) return;
    return {status:v.status,frames:v.frames,fps:v.fps,sourceStart:v.sourceStart,sourceEnd:v.sourceEnd,
      joints:v.joints,skeleton:v.skeleton,contactSource:v.contactSource,metrics,limits:Object.fromEntries(expected),issues,
      targets:checked,profile:profile(v.profile),loop:cycle(v.loop),...(measured||body||bio?{numericStatus:state}:{}),
      ...(measured?{scene:measured}:{}),...(body?{space:body}:{}),...(bio?{biomechanics:bio}:{})};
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
  // Delivered files whose own job missed a requested check. A later audition
  // repeats only the checks it was given, so this must travel with the take.
  const needs={effector_targets:'targets_unmet',body_clearance:'clearance_unmet',limb_reach:'reach_unmet',
    scene_constraints:'scene_unmet',space_constraints:'space_unmet',biomechanics_limits:'biomechanics_unmet'};
  const editing=['motion_compose','motion_loop','motion_keyframe'];
  // Everything that is measured against poses: one take, a take for each kit, a performance on a take, several performers.
  const posed=[...editing,'motion_scene','motion_fit','motion_perform'], reaching=['motion_keyframe','motion_scene','motion_fit','motion_perform'];
  // A first look at key poses is solved once and not measured. It says so with all three checks of the poses, and that is
  // no missed target.
  const measuredLast=['effector_targets','limb_reach','body_clearance'];
  const draft=row=>{
    const open=name=>!!row?.checks?.some?.(c=>c?.name===name && c.status==='not_verified');
    return row?.operation==='motion_fit' && open('fit_takes') || reaching.includes(row?.operation) && measuredLast.every(open);
  };
  // The checks as a verdict counts them: a draft is one open question and no failure.
  const judged=row=>!draft(row)?row.checks||[]:[{name:'draft_unchecked',status:'not_verified'},...row.checks.filter(c=>![...measuredLast,'fit_takes'].includes(c.name))];
  // One edit can miss several. The first is its delivery, none may get lost. The
  // checks decide, so a receipt without settings or an older record says the same.
  const missed=row=>{
    const unchecked=draft(row), left=Object.entries(needs).filter(([name])=>!unchecked || !measuredLast.includes(name));
    return [...(unchecked?['draft_unchecked']:[]),...left.filter(([name,code])=>row?.delivery===code || posed.includes(row?.operation) &&
      Array.isArray(row.checks) && row.checks.some(c=>c?.name===name && c.status!=='passed')).map(([,code])=>code)];
  };
  // A failed finding is measured and kept. These operations are known to report it. The same name from another operation,
  // or a status that is no measurement, is not understood here. Only failed proof of the files themselves ends a receipt.
  const shaped=['motion_analyze','motion_loop','motion_compose'];
  const findings={scene_constraints:shaped,space_constraints:shaped,biomechanics_limits:shaped,audition_constraints:['motion_audition'],
    time_map_guard:['motion_compose'],analysis_limits:['motion_analyze'],effector_targets:posed,
    limb_reach:reaching,body_clearance:reaching,numerical_quality:[]};
  const integrity=/(?:^|_)integrity$|_unchanged$|_asset_reload$/;
  const bad=c=>['failed','invalid'].includes(c?.status);
  const proof=c=>integrity.test(c?.name);
  const broken=checks=>checks.filter(c=>bad(c) && proof(c)).map(c=>c.name);
  // A cut or a loop of a whole scene is measured like the scene.
  const misplaced=(checks,operation,link)=>{
    const made=link?.artifacts?.some?.(a=>a?.type==='motion.scene')?'motion_scene':operation;
    return checks.some(c=>bad(c) && Object.hasOwn(findings,c.name) && (c.status==='invalid' || !findings[c.name].includes(made)));
  };
  const parts=['order','recommendation','score','count','report'];
  // The report says something that this build does not know or that does not fit together. That part is no evidence.
  function doubt(row) { row.differs=parts.filter(k=>k==='report' || row.differs?.includes(k)); }
  // Workbench 3.2 wrote a draft down as three missed targets.
  const misread = row => draft(row) && row.delivery !== 'draft_unchecked';
  const unclear = row => !!row.legacy || !!row.settings?.incomplete || !!row.differs?.includes('report') || misread(row);
  // Whether a recorded failure was understood when it was written down. Then no later reading makes it better.
  const stands = row => row.quality_gate === 'fail' && !row.differs?.includes('report') && !misread(row);
  // A later account of the same files contradicts the recorded one. The record stays, nothing is approved on it any more.
  function doubted(row) {
    const next={...row};
    doubt(next);
    next.warnings=[...(row.warnings||[]).filter(w=>w.kind!=='assessment_differs'),{kind:'assessment_differs',parts:next.differs}].slice(-24);
    if (next.quality_gate!=='fail') next.quality_gate='not_evaluated';
    return next;
  }
  // Whether something was said about a file or a cut that has no place in the record, because it cannot be read here.
  const left=(row,link)=>link.artifacts.some((a,i)=>['profile','loop','targets','scene','repair','timeMap'].some(k=>a[k] && !row.artifacts[i]?.[k])) ||
    !!link.timeline?.ranges && (!Array.isArray(link.timeline.ranges) || link.timeline.ranges.length>24 ||
      link.timeline.ranges.some(r=>!['sourceStart','sourceEnd','sourceFps','startFrame','endExclusive'].every(k=>Number.isFinite(r?.[k]))));
  // Failed checks of a newer engine. They have no code here, so they are passed on by name.
  const unfamiliar=row=>(Array.isArray(row?.checks)?row.checks:[]).filter(c=>bad(c) && !integrity.test(c.name) &&
    !Object.hasOwn(findings,c.name)).map(c=>c.name);
  // The one take an edit changed as a whole. A cut or a join is a new take.
  function revised(row) {
    if (row?.replaceRange) return {path:row.replaceRange.source};
    const ranges=row?.timeline?.ranges||[];
    if (row?.operation==='motion_compose' && ranges.length===1 && ranges[0].sourceStart===0)
      return {path:ranges[0].source,frames:ranges[0].sourceEnd};
  }
  // An edit settles a miss of its source only by passing the very same request.
  const requests={scene_unmet:['scene','scene_constraints'],space_unmet:['space','space_constraints'],
    biomechanics_unmet:['biomechanics','biomechanics_limits'],targets_unmet:['targets','effector_targets']};
  function settled(code,row,source) {
    const [key,check]=requests[code]||[], asked=source.settings?.[key];
    return !!asked && sameSettings(asked,row.settings?.[key]) && !!row.checks?.some(c=>c.name===check && c.status==='passed');
  }
  // misses lists the take's own job first, then the jobs it was revised from.
  const unmetNote=list=>list.flatMap(([label,misses])=>misses.map(m=>(m.source?'The source of '+label[0].toLowerCase()+label.slice(1):label)+
    ' ('+[...m.codes,...m.others].join(', ')+', job '+m.path.slice(5,37)+')')).join(', ')+
    ': the job that made it missed a requirement of its own. Passing this brief does not clear that. '+
    'Read that job with kimodo_status, tell the user what was missed, then correct it or get their consent before any import.'+
    (list.some(([,misses])=>misses.some(m=>m.codes.includes('draft_unchecked')))?' A draft was solved once and nobody measured it: send its request again without draft and use that take.':'');
  // A take nobody named must come from a job that met its own checks and whose
  // settings are all understood here. Anything else is used only by its ref.
  // A job for several cars in which one take did not fit is for somebody who looks at the takes.
  // The same holds where the report of the engine and this build do not agree.
  const unprompted=row=>!!row && row.quality_gate!=='fail' && !row.settings?.incomplete && !row.differs?.length && !missed(row).length && !unfamiliar(row).length &&
    !row.checks?.some(c=>c?.name==='fit_takes' && c.status!=='passed');
  const unclearNote=list=>list.join(', ')+': made with settings this workbench does not know, or its report has a part that this workbench cannot use. '+
    'It can be previewed and imported, but not rebuilt here, and nobody here vouches for that part. Say so before the user relies on it.';
  const known=new Set(['alignHeading','stabilizeFeet','blender','unreal','repair','repairSeams','lockFeet','repairScene','scene','space',
    'biomechanics','repairBiomechanics','rootMotion','loopMode','groundMetres','timeMap','phaseSearchFrames','searchFrames',
    'expectedFrames','blendFrames','loopBlendFrames','targets','craft']);
  function settings(input,unclear=()=>{}) {
    if (!input || typeof input!=='object' || Array.isArray(input)) return;
    const out={};
    let unknown=false;
    for (const [k,v] of Object.entries(input)) {
      // Craft notes are advice. They change no motion and no check, and their
      // options can name other clips, so they are neither stored nor replayed.
      if (k==='craft' && v && Array.isArray(v.types) && v.types.length && v.types.every(t=>typeof t==='string')) continue;
      if (['alignHeading','stabilizeFeet','blender','unreal','repair','repairSeams','lockFeet','repairScene'].includes(k) && typeof v==='boolean' ||
          k==='scene' && sceneRequest(v) || k==='space' && RuyiMotionPolicy.space(v) ||
          k==='biomechanics' && RuyiMotionPolicy.biomechanics(v) || k==='repairBiomechanics' && typeof v==='boolean' ||
          k==='rootMotion' && ['travel','inPlace','pelvis'].includes(v) ||
          k==='loopMode' && ['travel','inPlace'].includes(v) ||
          k==='groundMetres' && finite(v,-10000,10000) ||
          k==='timeMap' && RuyiMotionTiming.curve(v) ||
          k==='phaseSearchFrames' && integer(v,0,30) || k==='searchFrames' && integer(v,0,60) ||
          k==='expectedFrames' && integer(v,3,3600) ||
          ['blendFrames','loopBlendFrames'].includes(k) && integer(v,3,120) ||
          k==='targets' && validTargets(v)) out[k]=v;
      // A newer engine may report more, or a known option with a value that is new. The take stays usable, but nothing
      // here can repeat it or tell what else it depends on.
      else {
        unknown=true;
        if (known.has(k)) unclear();
      }
    }
    return unknown?{...out,incomplete:true}:out;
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
  // Whether the report is about another project or other files than the request asked for.
  const otherPlayback=(v,row,submitted)=>!!submitted && (v?.project!==submitted.project || !!submitted.actions?.some(a=>
    !row.sources?.includes(a?.source) || submitted.expectedSources?.[a.source]!==row.sourceHashes?.[a.source]));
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
        !row.artifacts.some(a=>a.type==='editor.report') ||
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
    const rounds=Array.isArray(v.rounds)?v.rounds.slice(0,8).filter(r=>integer(r?.seed,0,0xffffffff) && integer(r.samples,1,8) &&
      finite(r.inferenceMs)).map(({seed,samples,inferenceMs})=>({seed,samples,inferenceMs})):[];
    return {lane:v.lane,...(['interactive','normal','background'].includes(v.priority)?{priority:v.priority}:{}),
      ...project(v,['startupMs','workerQueueMs','gpuQueueMs','modelLoadMs','inferenceMs','exportMs',
      'previewMs','analysisMs','editorMs','validationMs','totalMs']),rounds,
      firstPreviewMs:finite(v.firstPreviewMs,0,v.totalMs)?v.firstPreviewMs:null};
  }
  return Object.freeze({profile,loop,targets,analysis,settings,sameSettings,repair,playback,otherPlayback,timing,scene,sceneRequest,validTargets,promptBatch,facing,missed,proof,broken,misplaced,left,doubt,doubted,unclear,stands,unfamiliar,revised,settled,draft,judged,unmetNote,unprompted,unclearNote});
})();
