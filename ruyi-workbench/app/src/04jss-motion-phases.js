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
    startSpeedMin:'startSpeedMetresPerSecond',endSpeedMax:'endSpeedMetresPerSecond',
    brakingMinFraction:'brakingFraction',apexMinMetres:'apexMetres',sidewaysMinFraction:'sidewaysFraction',
    absTurnMinDegrees:'absTurnDegrees',forwardMinFraction:'forwardFraction',forwardMaxFraction:'forwardFraction',
    trajectoryXZ:'trajectoryErrorMetres',grip:'gripErrorMetres',carriedBox:'carriedBoxPenetrationMetres'};
  // Recheck the numbers against the exact approved brief, not only the
  // hash and the producer's status. Missing support never counts as 0.
  function matches(audit,phases) {
    if (!phases) return !audit.phaseCount;
    if (audit.phaseCount!==phases.length || audit.phasesSha256!==digest(phases)) return false;
    return audit.candidates.every(c=>c.phases?.length===phases.length && phases.every((p,i)=>{
      const r=c.phases[i];
      if (p.startFrame!==r.startFrame || p.endFrame!==r.endFrame || p.intent!==r.intent?.activity ||
          hard.some(k=>!!p[k]!==Object.hasOwn(r.checks,k))) return false;
      if (p.endFrame>c.frames) return r.status==='inconclusive';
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
  function verify(c,out,options) {
    const {intent,intentOrder,readMetrics,readIssue}=options;
    if (!out.phaseCount) return c.phases===undefined && c.checks.phases===undefined && c.phaseIntentStatus===undefined?{}:null;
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
          (!v.intent && !Object.keys(v.checks).length)) return;
      if (missing) {
        if (v.status!=='inconclusive' || Object.values(v.checks).some(x=>x!=='inconclusive') ||
            v.issueCount!==1 || v.issues[0]?.metric!=='phaseWindow' || !fields(v.metrics,[])) return;
      } else if (summary(Object.values(v.checks))!==v.status) return;
      const metrics=readMetrics(v.metrics,lo,hi,true,c.frames);
      if (!metrics || metrics.frames!==undefined && metrics.frames!==hi-lo) return;
      const row={index,startFrame:lo,endFrame:hi,status:v.status,checks:v.checks,metrics,issueCount:v.issueCount,issues:[]};
      if (v.intent!==undefined) {
        if (!intents.includes(v.intent?.activity)) return;
        row.intent=intent(v.intent,v.intent.activity,hi-lo,metrics);
        if (!row.intent || missing && row.intent.status!=='inconclusive') return;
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
    if (cue!==c.phaseIntentStatus || c.issueCount<issues || c.checks.phases!==worst ||
        c.status!==summary([worst,c.status])) return;
    return {phases,...(cue?{phaseIntentStatus:cue}:{})};
  }
  return Object.freeze({digest,steps,verify,matches,strength,measured});
})();
