// A phase always refers to absolute source frames, including its diagnostics.
// A hard failure is decisive even when the complete clip scored well.
const RuyiMotionPhases=(()=>{
  const {finite,integer,fields,intents}=RuyiMotionPolicy;
  const hard=['criteria','limits','targets','scene','space'];
  const priority=['failed','inconclusive','passed','measured'];
  const summary=values=>priority.find(s=>values.includes(s))||'measured';
  const activities=v=>v?.phases?.filter(p=>p.intent).map(p=>p.intent)||[];
  function strength(v) {
    const cues=activities(v);
    return v.intent?.score??(cues.length?Math.min(...cues.map(r=>r.score??0)):0);
  }
  const cueStatus=c=>['conflict','inconclusive','weak','supported'].find(k=>
    c.intent?.status===k || c.phaseIntentStatus===k || c.phaseGestureStatus===k);
  const kinds={'stop-hand':'sustained_raise',wave:'lateral_reversals','lower-hand':'sustained_drop',
    'look-up':'head_pitch',point:'forward_extension'};
  // Unlike request fields, a measurement can contain an explicit null
  // for an inapplicable hand or an unavailable orientation axis.
  const keysMatch=(v,keys)=>!!v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
  function validGesture(g,lo,hi,missing) {
    if (!keysMatch(g,['kind','hand','status','reason','metrics']) || typeof g.kind!=='string' ||
        typeof g.status!=='string' || !Object.hasOwn(kinds,g.kind)) return false;
    const head=g.kind==='look-up', m=g.metrics;
    const reasons={supported:[kinds[g.kind]],weak:['partial_cues','transient'],
      conflict:head?['no_match']:['no_match','opposite_hand'],
      inconclusive:['window_outside_motion','insufficient_samples','estimated_source','unsupported_skeleton',
        'missing_reference','head_orientation_unknown']};
    if ((head?g.hand!==null:!['left','right'].includes(g.hand)) ||
        !Object.hasOwn(reasons,g.status) || !reasons[g.status].includes(g.reason) ||
        (g.reason==='window_outside_motion')!==missing) return false;
    if (g.status==='inconclusive') return fields(m,[]);
    if (!integer(m?.peakFrame,lo,hi-1) || !integer(m.holdFrames,0,hi-lo)) return false;
    if (head) return fields(m,['peakFrame','holdFrames','peakPitchDegrees']) && finite(m.peakPitchDegrees,-90,90);
    const axes=['maxHeight','maxForward','heightDrop'];
    return keysMatch(m,['peakFrame','holdFrames','reversals',...axes,'maxReach','lateralSpan','handUp']) &&
      axes.every(k=>finite(m[k],-1e12,1e12)) && integer(m.reversals,0,hi-lo-1) &&
      finite(m.maxReach,0,1e12) && finite(m.lateralSpan,0,1e12) &&
      (m.handUp===null || finite(m.handUp,-1,1));
  }
  // Mirror the engine's cross-runtime identity, including -0 and 1e-7.
  // Shape validation excludes arbitrary strings in numeric fields.
  function digest(phases) {
    function normalize(x) {
      if (Array.isArray(x)) return x.map(normalize);
      if (typeof x==='number') {
        if (!Number.isFinite(x)) throw new Error('Non-finite phase value');
        const b=Buffer.alloc(8);
        b.writeDoubleBE(x||0);
        return '@'+b.toString('hex');
      }
      return x && typeof x==='object' ?
        Object.fromEntries(Object.keys(x).sort().map(k=>[k,normalize(x[k])])):x;
    }
    return crypto.createHash('sha256').update(JSON.stringify(normalize(phases))).digest('hex');
  }
  function steps(m,lo,hi,total) {
    if (!['stepFrames','steps','stepSupportStatus','stepContext'].some(k=>Object.hasOwn(m,k))) return true;
    if (m.stepContext!==undefined && (!total || m.stepContext!=='source_2off_2on_v1')) return false;
    const {steps:n,stepFrames:events,stepSupportStatus:status}=m;
    if (!Array.isArray(events) || !['estimated','sparse','no_support','unavailable'].includes(status)) return false;
    if (n===null) return !events.length && status!=='estimated';
    const first=m.stepContext?Math.max(lo,2):lo+2;
    const last=m.stepContext?Math.min(hi-1,total-2):hi-2;
    return status==='estimated' && integer(n,0,hi-lo) && events.length===Math.min(n,12) &&
      events.every((f,i)=>integer(f,first,last) && (!i || events[i-1]<f));
  }
  const measured={framesMin:'frames',framesMax:'frames',speedMin:'averageSpeedMetresPerSecond',
    speedMax:'averageSpeedMetresPerSecond',turnMinDegrees:'turnDegrees',turnMaxDegrees:'turnDegrees',
    pathMinMetres:'horizontalPathMetres',pathMaxMetres:'horizontalPathMetres',
    displacementMinMetres:'displacementMetres',displacementMaxMetres:'displacementMetres',
    riseMinMetres:'riseMetres',riseMaxMetres:'riseMetres',stepsMin:'steps',stepsMax:'steps',
    maxSixPointPenetrationMetres:'maxSixPointPenetrationMetres',
    startSpeedMin:'startSpeedMetresPerSecond',endSpeedMax:'endSpeedMetresPerSecond',
    brakingMinFraction:'brakingFraction',apexMinMetres:'apexMetres',sidewaysMinFraction:'sidewaysFraction',
    absTurnMinDegrees:'absTurnDegrees',forwardMinFraction:'forwardFraction',forwardMaxFraction:'forwardFraction',
    trajectoryXZ:'trajectoryErrorMetres',grip:'gripErrorMetres',carriedBox:'carriedBoxPenetrationMetres'};
  // Recheck the numbers against the exact approved brief, not only the
  // hash and the producer's status. Missing support never counts as 0.
  function matches(audit,phases,ground) {
    if (!phases) return !audit.phaseCount;
    if (audit.phaseCount!==phases.length || audit.phasesSha256!==digest(phases)) return false;
    return audit.candidates.every(c=>c.phases?.length===phases.length && phases.every((p,i)=>{
      const r=c.phases[i];
      if (p.startFrame!==r.startFrame || p.endFrame!==r.endFrame || p.intent!==r.intent?.activity ||
          p.gesture!==r.gesture?.kind || p.gesture && p.gesture!=='look-up' && (p.hand??'right')!==r.gesture?.hand ||
          p.criteria?.pinTargets!==undefined ||
          hard.some(k=>!!p[k]!==Object.hasOwn(r.checks,k))) return false;
      if (p.endFrame>c.frames) return r.status==='inconclusive';
      if (p.criteria?.maxSixPointPenetrationMetres!==undefined &&
          (!Number.isFinite(ground) || r.metrics.footClearance?.groundMetres!==ground)) return false;
      if (p.criteria) {
        const findings=[];
        for (const [key,raw] of Object.entries(p.criteria)) {
          const n=r.metrics[measured[key]];
          if (n===undefined) return false;
          const limit=typeof raw==='object'?raw.toleranceMetres??0:raw;
          findings.push(n===null?'inconclusive':(key.includes('Min')?n<limit:n>limit)?'failed':'passed');
        }
        if (summary(findings)!==r.checks.criteria) return false;
      }
      for (const [key,max] of Object.entries(p.limits||{})) {
        const n=r.metrics[key];
        if (n===undefined || n===null && r.checks.limits==='passed' || n>max && r.checks.limits!=='failed') return false;
      }
      if (p.targets && !Object.hasOwn(r.metrics,'targetErrorMetres')) return false;
      return true;
    }));
  }
  // One deliberate transfer has no repeating gait. Count the landing in
  // the source time base and require the other foot to carry the stance.
  const stepKeys=['stepFoot','takeoffFrame','landingFrame','swingLiftMetres','swingTravelMetres','stanceDriftMetres'];
  const scores={single_step:90,subtle_step:55,in_place:45,stance_unsteady:35,step_count:0,
    two_foot_takeoff:0,sliding_foot:0,ground_conflict:0,apex_contact:0,missing_evidence:null,support_uncertain:null,step_window:null};
  function stepEvidence(v,metrics,lo,hi,incomplete) {
    const s=v.signals,reason=v.reasons[0],count=metrics.steps;
    if (v.reasons.length!==1 || typeof reason!=='string' || !Object.hasOwn(scores,reason) ||
        scores[reason]!==v.score || incomplete && reason!=='missing_evidence') return false;
    if (!['single_step','subtle_step','stance_unsteady','in_place','sliding_foot'].includes(reason)) {
      return stepKeys.every(k=>s[k]===null) && (reason!=='step_count' || integer(count,0,hi-lo) && count!==1) &&
        (reason!=='two_foot_takeoff' || count===1) && (reason!=='apex_contact' || count>1);
    }
    const {takeoffFrame:a,landingFrame:b}=s;
    return count===1 && metrics.stepFrames?.length===1 && metrics.stepFrames[0]===b &&
      s.supportStatus==='estimated' && ['left','right'].includes(s.stepFoot) &&
      integer(a,lo+2,hi-4) && integer(b,a+2,hi-2) &&
      stepKeys.slice(3).every(k=>finite(s[k],0,1e6)) && (reason!=='single_step' ||
      b-a>=3 && s.swingLiftMetres>0 && s.swingTravelMetres>0);
  }
  function verify(c,out,options) {
    const {intent,intentOrder,readMetrics,readIssue}=options;
    if (!out.phaseCount) return c.phases===undefined && c.checks.phases===undefined &&
      c.phaseIntentStatus===undefined && c.phaseGestureStatus===undefined?{}:null;
    if (!Array.isArray(c.phases) || !c.frames || out.phaseCount!==c.phases.length) return;
    let end=0,issues=0;
    const phases=[];
    for (const v of c.phases) {
      const {startFrame:lo,endFrame:hi,index}=v||{};
      const missing=hi>c.frames;
      if (index!==phases.length+1 || !integer(lo,end,9597) || !integer(hi,lo+3,9600) ||
          !fields(v.checks,hard) || !Object.values(v.checks).every(x=>priority.slice(0,3).includes(x)) ||
          !integer(v.issueCount,0,256) || !Array.isArray(v.issues) || v.issues.length!==Math.min(v.issueCount,2) ||
          (v.issueCount>0)!==['failed','inconclusive'].includes(v.status) ||
          (!v.intent && !v.gesture && !Object.keys(v.checks).length)) return;
      if (missing) {
        if (v.status!=='inconclusive' || Object.values(v.checks).some(x=>x!=='inconclusive') ||
            v.issueCount!==1 || v.issues[0]?.metric!=='phaseWindow' || !fields(v.metrics,[])) return;
      } else if (summary(Object.values(v.checks))!==v.status) return;
      const metrics=readMetrics(v.metrics,lo,hi,true,c.frames,c.joints);
      if (!metrics || metrics.frames!==undefined && metrics.frames!==hi-lo) return;
      if (metrics.footClearance && (!v.checks.criteria ||
          metrics.footClearance.status==='unavailable' && v.checks.criteria==='passed')) return;
      const row={index,startFrame:lo,endFrame:hi,status:v.status,checks:v.checks,metrics,issueCount:v.issueCount,issues:[]};
      if (v.gesture!==undefined) {
        if (!validGesture(v.gesture,lo,hi,missing)) return;
        row.gesture=v.gesture;
      }
      if (v.intent!==undefined) {
        const step=v.intent?.activity==='step';
        if (!step && !intents.includes(v.intent?.activity) || step && !v.checks.criteria) return;
        row.intent=intent(v.intent,v.intent.activity,hi-lo,metrics);
        if (!row.intent || missing && row.intent.status!=='inconclusive' ||
            step && (!stepEvidence(row.intent,metrics,lo,hi,missing) ||
              !missing && (metrics.steps===undefined || metrics.steps!==1 && v.checks.criteria==='passed'))) return;
      }
      for (const a of v.issues) {
        const issue=readIssue(a,row,lo,hi,index,missing);
        if (!issue) return;
        row.issues.push(issue);
      }
      phases.push(row);
      end=hi;
      issues+=v.issueCount;
    }
    const worst=summary(phases.map(p=>p.status));
    const cues=activities({phases});
    const cue=cues.length?intentOrder[Math.max(...cues.map(r=>intentOrder.indexOf(r.status)))]:undefined;
    const signals=phases.filter(r=>r.gesture).map(r=>intentOrder.indexOf(r.gesture.status));
    const signal=signals.length?intentOrder[Math.max(...signals)]:undefined;
    if (cue!==c.phaseIntentStatus || signal!==c.phaseGestureStatus || c.issueCount<issues || c.checks.phases!==worst ||
        c.status!==summary([worst,c.status])) return;
    return {phases,...(cue?{phaseIntentStatus:cue}:{}),...(signal?{phaseGestureStatus:signal}:{})};
  }
  function report(c) {
    return (c.phases||[]).map(p=>({index:p.index,status:p.status,...(p.intent?{intent:p.intent.status}:{}),
      ...(p.metrics?.footClearance?{footClearance:p.metrics.footClearance}:{}),
      ...(p.metrics?.stepFrames?{steps:p.metrics.steps,stepFrames:p.metrics.stepFrames}:{}),
      ...(p.intent?.activity==='step'?{step:{reason:p.intent.reasons[0],
        ...Object.fromEntries(stepKeys.filter(k=>p.intent.signals[k]!==null).map(k=>[k,p.intent.signals[k]]))}}:{}),
      ...(p.gesture?{gesture:p.gesture.status}:{}),...(p.issues.length?{issue:p.issues[0].metric}:{})}));
  }
  // Enough to tell a user what a draft missed, without every measurement.
  const missed=c=>(c.phases||[]).filter(p=>['failed','inconclusive'].includes(p.status) ||
    p.intent?.status==='conflict' || p.gesture?.status==='conflict').map(p=>({index:p.index,status:p.status,
    ...(p.intent?{intent:p.intent.status}:{}),...(p.gesture?{gesture:p.gesture.status}:{}),
    ...(p.issues.length?{issues:p.issues.map(({metric,value,limit})=>({metric,value,...(limit!==undefined?{limit}:{})}))}:{})}));
  return Object.freeze({digest,steps,verify,matches,strength,measured,cueStatus,validGesture,report,stepKeys,missed});
})();
