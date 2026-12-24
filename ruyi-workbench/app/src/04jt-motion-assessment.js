// The host only keeps measurements with explicit units, checked counts and
// source-relative frames. A failed measurement is an intact diagnostic.
const RuyiMotionAssessment=(()=>{
  const {finite,integer,angles,bounds,joints,spaceKeys,activities,styles,criterionBounds,pinTargets:validPinTargets}=RuyiMotionPolicy;
  const hash=v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
  const clean=(v,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]));
  const number=n=>finite(n,-1e12,1e12);
  const near=(x,y)=>Math.abs(x-y)<=1e-6;
  const outcomes=['passed','failed','inconclusive'];
  const state=(f,u)=>f?'failed':u?'inconclusive':'passed';
  const eligible=s=>['passed','measured'].includes(s);
  function summary(v,body) {
    const keys=body?['maxPenetrationMetres','maxReachErrorMetres']:
      ['maxPenetrationMetres','maxContactErrorMetres','maxHoverMetres'];
    if (!integer(v?.failedCount,0,24) || !integer(v.unknownCount,0,24-v.failedCount) ||
        v.status!==state(v.failedCount,v.unknownCount) || !keys.every(k=>v[k]===null || finite(v[k],0,1e6))) return;
    return clean(v,['status','failedCount','unknownCount',...keys]);
  }
  function space(v,lo,hi,expected,same) {
    const short=summary(v,true);
    if (!short || v.schema!=='ruyi.motion.space.v1' || v.unit!=='m' || v.up!=='Y' ||
        v.interpolation!=='linear_joint_positions' || !integer(hi,lo+1,9600) ||
        !Array.isArray(v.constraints) || !integer(v.constraints.length,1,24) ||
        expected && (!RuyiMotionPolicy.space(expected) || expected.length!==v.constraints.length)) return;
    const constraints=[];
    for (const [i,r] of v.constraints.entries()) {
      if (r?.index!==i+1) return;
      const req=clean(r,spaceKeys);
      if (!RuyiMotionPolicy.space([req]) || !integer(r.startFrame,0,9599) || !integer(r.endFrame,r.startFrame+1,9600) ||
          !finite(r.toleranceMetres,0,.25) || expected &&
          !same(req,{startFrame:lo,endFrame:hi,toleranceMetres:0,...expected[i]})) return;
      const n=r.endFrame-r.startFrame, start=Math.max(lo,r.startFrame), end=Math.min(hi,r.endFrame);
      const reach=r.mode==='reach', error=reach?r.maxReachErrorMetres:r.maxPenetrationMetres;
      if (!integer(r.measuredFrames,0,Math.max(0,end-start)) || r.missingFrames!==n-r.measuredFrames ||
          !integer(r.unresolvedIntervals,0,n-1) || !integer(r.violatedIntervals,0,n-1-r.unresolvedIntervals) ||
          r.mode==='inside' && (r.unresolvedIntervals||r.violatedIntervals) ||
          r.violatedIntervals+r.unresolvedIntervals>Math.max(0,r.measuredFrames-1) ||
          (reach?r.maxPenetrationMetres:r.maxReachErrorMetres)!==null ||
          r.reason!==undefined && !['window_outside_motion','missing_evidence','unsupported_skeleton','sweep_uncertain',
            'box_too_small','out_of_reach'].includes(r.reason)) return;
      if (r.measuredFrames) {
        if (!integer(r.violatedFrames,0,r.measuredFrames) || !integer(r.peakFrame,start,end-1) ||
            !finite(r.peakFraction,0,1) || r.peakFraction>=1 ||
            r.peakFraction && (r.mode==='inside' || r.peakFrame>=end-1 || r.measuredFrames<2) ||
            !Array.isArray(r.peakSegment) || r.peakSegment.length!==2 || !r.peakSegment.every(x=>integer(x,0,76)) ||
            !finite(error,0,1e6) || !!(r.violatedFrames || r.violatedIntervals)!==(error>r.toleranceMetres) ||
            reach && (!finite(r.minReachMetres,0,1e6) || !finite(r.maxReachMetres,r.minReachMetres,1e6))) return;
      } else if ([r.peakFrame,r.peakFraction,r.peakSegment,r.violatedFrames,error].some(a=>a!==null) ||
                 r.violatedIntervals || r.unresolvedIntervals) return;
      if (r.status!==state(r.violatedFrames || r.violatedIntervals,r.missingFrames || r.unresolvedIntervals)) return;
      const row={...req,...clean(r,['index','status','measuredFrames','missingFrames','violatedFrames',
        'violatedIntervals','unresolvedIntervals','peakFrame','peakFraction','peakSegment','maxReachErrorMetres',
        'maxPenetrationMetres','reason'])};
      if (reach && r.measuredFrames) Object.assign(row,clean(r,['minReachMetres','maxReachMetres']));
      constraints.push(row);
    }
    if (short.failedCount!==constraints.filter(r=>r.status==='failed').length ||
        short.unknownCount!==constraints.filter(r=>r.status==='inconclusive').length) return;
    for (const k of ['maxPenetrationMetres','maxReachErrorMetres']) {
      const values=constraints.map(r=>r[k]).filter(number);
      if (short[k]!== (values.length?Math.max(...values):null)) return;
    }
    return {schema:v.schema,unit:'m',up:'Y',interpolation:v.interpolation,...short,constraints};
  }
  const supportFields=['leftFraction','rightFraction','doubleFraction','airFraction'];
  function support(s,lo,hi,detail) {
    if (!['fk_velocity_height','unavailable'].includes(s?.source) ||
        !['estimated','sparse','no_support','unavailable'].includes(s.status) ||
        (s.source==='unavailable')!==(s.status==='unavailable')) return;
    const measured=s.status==='estimated';
    if (measured?!integer(s.transitions,0,hi-lo-1) || !supportFields.every(k=>finite(s[k],0,1)) ||
        !near(supportFields.reduce((sum,k)=>sum+s[k],0),1) :
        s.transitions!==null || supportFields.some(k=>s[k]!==null)) return;
    const out=clean(s,['source','status','transitions',...supportFields]);
    if (!detail) return out;
    if (!Array.isArray(s.runs) || s.runs.length!==(measured?Math.min(48,s.transitions+1):0) ||
        s.truncated!==(measured && s.transitions+1>48)) return;
    const counts={left:0,right:0,both:0,none:0};
    let frame=lo, prev;
    out.runs=[];
    out.truncated=s.truncated;
    for (const r of s.runs) {
      if (r?.startFrame!==frame || !integer(r.endFrame,frame+1,hi) ||
          !Object.hasOwn(counts,r.state) || typeof r.state!=='string' || r.state===prev) return;
      counts[r.state]+=r.endFrame-frame;
      out.runs.push(clean(r,['state','startFrame','endFrame']));
      frame=r.endFrame;
      prev=r.state;
    }
    if (measured && !s.truncated && (frame!==hi ||
        Object.values(counts).some((n,i)=>!near(n/(hi-lo),out[supportFields[i]])))) return;
    return out;
  }
  const metrics=[...angles,'turnDegrees','airFraction','averageSpeedMetresPerSecond','rootVerticalSpanMetres',
    'terminalSpeedMetresPerSecond','endSpeedMetresPerSecond'];
  function highlight(r,lo,hi) {
    if (!metrics.includes(r?.metric) || !['hard','soft'].includes(r.kind) || !outcomes.includes(r.status) ||
        r.peakFrame!==null && !integer(r.peakFrame,lo,hi-1) || r.value!==null && !number(r.value) || !number(r.limit) ||
        !['missing_evidence','review_speed','review_angle','review_change','review_activity','review_support',
          'review_reversal'].includes(r.action) || (r.status==='inconclusive')!==(r.value===null) ||
        r.bound!==undefined && (typeof r.bound!=='string' || !Object.hasOwn(bounds,r.bound))) return;
    return clean(r,['metric','kind','status','peakFrame','value','limit','action','bound']);
  }
  function angle(r,lo,hi,fps) {
    if (!angles.includes(r?.metric) || !integer(r.measuredFrames,0,hi-lo)) return;
    const row=clean(r,['metric','measuredFrames']);
    for (const [value,frame,shift] of [
      ['minDegrees','minFrame',0],['maxDegrees','maxFrame',0],['maxChangeDegreesPerFrame','changePeakFrame',1],
      ['peakSpeedDegreesPerSecond','speedPeakFrame',1],['peakAccelerationDegreesPerSecondSquared','accelerationPeakFrame',2],
      ['peakReversalDegrees','reversalFrame',2]]) {
      const present=r[value]!==null;
      if (!shift && present!==!!r.measuredFrames || shift && r.measuredFrames===hi-lo && hi-lo>shift && !present ||
          present && (!finite(r[value],shift?0:-180,shift?1e12:180) ||
          !integer(r[frame],lo+Number(shift>0),hi-1-Number(shift===2))) ||
          !present && r[frame]!==null) return;
      Object.assign(row,clean(r,[value,frame]));
    }
    if (r.measuredFrames?!integer(r.peakFrame,lo,hi-1) || !finite(r.spanDegrees,0,2e6) || r.maxDegrees<r.minDegrees :
        r.peakFrame!==null || r.spanDegrees!==null) return;
    if (r.speedPeakFrame!==r.changePeakFrame ||
        r.maxChangeDegreesPerFrame!==null && !near(r.maxChangeDegreesPerFrame*fps,r.peakSpeedDegreesPerSecond)) return;
    return {...row,...clean(r,['spanDegrees','peakFrame'])};
  }
  function biomechanics(v,lo,hi,fps,detail=false) {
    if (v?.schema!=='ruyi.motion.biomechanics.v1' || !integer(hi,lo+1,9600) || !activities.includes(v.activity) ||
        !styles.includes(v.style) || v.sourceStart!==lo || v.sourceEnd!==hi ||
        ![...outcomes,'measured'].includes(v.status) || v.eligible!==eligible(v.status) ||
        v.score!==null && !finite(v.score,0,100) || !integer(v.hardFailures,0,96) ||
        !integer(v.unknownCount,0,96) || !integer(v.softWarnings,0,108) ||
        (v.status==='failed')!==!!v.hardFailures || v.status==='inconclusive' && !v.unknownCount ||
        !Array.isArray(v.highlights) || v.highlights.length>4 ||
        v.reason!==undefined && (v.reason!=='unsupported_human_skeleton' || v.score!==null)) return;
    const out=clean(v,['schema','activity','style','status','eligible','score','hardFailures','unknownCount',
      'softWarnings','reason','sourceStart','sourceEnd']);
    out.support=support(v.support,lo,hi,detail);
    out.highlights=v.highlights.map(r=>highlight(r,lo,hi));
    if (!out.support || out.highlights.some(r=>!r) ||
        v.hardFailures && out.highlights[0]?.kind!=='hard' ||
        v.eligible && out.highlights.some(r=>r.kind==='hard')) return;
    if (!detail) return out;
    const ref={up:'Y',angleUnit:'degree',fps,groundMetres:v.reference?.groundMetres,
      flexion:'incoming_to_outgoing_straight_zero',yaw:'hip_to_shoulder_right_to_left_about_world_Y',
      swingTwist:'local_neutral_bone_axis_swing_times_twist',twistRange:'[-180,180)',velocity:'shortest_step_absolute'};
    if (ref.groundMetres!==null && !finite(ref.groundMetres,-10000,10000) ||
        !Object.entries(ref).every(([k,value])=>v.reference[k]===value) ||
        !Array.isArray(v.angles) || v.angles.length!==angles.length ||
        !Array.isArray(v.limits) || v.limits.length>96 ||
        !Array.isArray(v.hints) || v.hints.length>12) return;
    out.reference=ref;
    out.angles=v.angles.map(r=>angle(r,lo,hi,fps));
    out.hints=v.hints.map(r=>highlight(r,lo,hi));
    if (out.angles.some(x=>!x) || new Set(out.angles.map(x=>x.metric)).size!==angles.length ||
        out.hints.some(r=>!r || r.kind!=='soft')) return;
    const seen=new Set();
    out.limits=[];
    for (const c of v.limits) {
      const row=highlight(c,lo,hi);
      if (!row || !row.bound || !angles.includes(row.metric) || !finite(row.limit,...bounds[row.bound])) return;
      const pair=row.bound==='maxChangeDegreesPerFrame' || row.bound==='maxSpeedDegreesPerSecond';
      const n=hi-lo-Number(pair), unknown=row.status==='inconclusive';
      const key=[row.metric,row.kind,row.bound].join('/');
      if (seen.has(key) || !finite(c.weight,.1,10) || !integer(c.measuredFrames,0,n) ||
          !integer(c.violatedFrames,0,c.measuredFrames) ||
          row.status!==state(c.violatedFrames,c.measuredFrames<n) ||
          (unknown?row.peakFrame!==null:!integer(row.peakFrame,lo+Number(pair),hi-1)) ||
          !unknown && (row.bound==='minDegrees'?row.value<row.limit:row.value>row.limit)!==!!c.violatedFrames ||
          row.action!==(unknown?'missing_evidence':!pair?'review_angle':row.bound==='maxChangeDegreesPerFrame'?'review_change':'review_speed')) return;
      const a=out.angles.find(x=>x.metric===row.metric);
      const keyName=row.bound==='maxSpeedDegreesPerSecond'?'peakSpeedDegreesPerSecond':row.bound;
      if (!unknown && (a[keyName]===null || !near(a[keyName],row.value))) return;
      seen.add(key);
      out.limits.push({...row,...clean(c,['weight','measuredFrames','violatedFrames'])});
    }
    const hard=out.limits.filter(x=>x.kind==='hard'), failed=hard.filter(x=>x.status==='failed').length;
    if (failed!==out.hardFailures || (hard.length?state(failed,hard.some(x=>x.status==='inconclusive')):'measured')!==out.status ||
        out.limits.filter(x=>x.status==='inconclusive').length!==out.unknownCount ||
        out.limits.filter(x=>x.kind==='soft' && x.status!=='passed').length+out.hints.length!==out.softWarnings) return;
    out.deductions=clean(v.deductions||{},['reversals','roughness','activity','support','preferences']);
    if (!Object.values(out.deductions).every(n=>finite(n,0,100))) return;
    return out;
  }
  function diagnosticIssues(body,bio) {
    const rows=[];
    for (const r of body?.constraints||[]) {
      if (r.status==='passed') continue;
      const reach=r.mode==='reach', unknown=r.status==='inconclusive';
      rows.push({index:r.index,joint:r.joint,limit:r.toleranceMetres,
        metric:reach?'spaceReachErrorMetres':'spacePenetrationMetres',
        value:unknown?null:reach?r.maxReachErrorMetres:r.maxPenetrationMetres,
        frames:unknown?null:[r.peakFrame,r.peakFrame+(r.peakFraction?2:1)],
        action:unknown?'missing_evidence':reach?'review_reach':'review_space_collision'});
    }
    for (const r of bio?.limits||[]) {
      if (r.kind!=='hard' || r.status==='passed') continue;
      const pair=['maxSpeedDegreesPerSecond','maxChangeDegreesPerFrame'].includes(r.bound);
      rows.push({...clean(r,['metric','value','limit','bound','action']),
        frames:r.peakFrame===null?null:[r.peakFrame-Number(pair),r.peakFrame+1]});
    }
    return rows;
  }
  const tier={passed:0,measured:1,inconclusive:2,failed:3};
  const intentOrder=['supported','weak','inconclusive','conflict'];
  const intentReasons=['quiet_root','travelling','little_travel','alternating_steps','no_alternation','fast_pace',
    'steady_pace','slowing','still_moving','clear_turn','little_turn','lift_and_land','little_lift','lateral_motion',
    'little_lateral','support_uncertain','weak_cues','missing_evidence'];
  const motionBounds={startSpeedMin:'startSpeedMetresPerSecond',endSpeedMax:'endSpeedMetresPerSecond',
    brakingMinFraction:'brakingFraction',apexMinMetres:'apexMetres',sidewaysMinFraction:'sidewaysFraction',
    absTurnMinDegrees:'absTurnDegrees',forwardMinFraction:'forwardFraction',forwardMaxFraction:'forwardFraction'};
  const signalKeys=[...new Set([...Object.values(motionBounds),'middleSpeedMetresPerSecond','footLiftMetres',
    'stepAlternations','doubleSupportFraction','supportStatus'])];
  function intent(v,activity,frames,metrics) {
    const step=activity==='step';
    if (v?.activity!==activity || !intentOrder.includes(v.status) || !v.signals ||
        !Array.isArray(v.reasons) || !integer(v.reasons.length,1,4) ||
        !step && !v.reasons.every(s=>intentReasons.includes(s))) return;
    const signals=clean(v.signals,signalKeys);
    if (step) {
      if (Object.keys(v.signals).length!==signalKeys.length+phase.stepKeys.length ||
          ![...signalKeys,...phase.stepKeys].every(k=>Object.hasOwn(v.signals,k))) return;
      Object.assign(signals,clean(v.signals,phase.stepKeys));
    } else if (phase.stepKeys.some(k=>Object.hasOwn(v.signals,k))) return;
    if (v.status==='inconclusive' ? v.score!==null || !step && !v.reasons.includes('missing_evidence') :
        !finite(v.score,0,100) || v.status!==(v.score>=70?'supported':v.score>=25?'weak':'conflict') ||
          !frames || v.reasons.includes('missing_evidence')) return;
    for (const k of signalKeys) {
      const n=signals[k];
      if (k==='forwardFraction' && !Object.hasOwn(signals,k) && !Object.hasOwn(metrics,k)) continue;
      if (k==='supportStatus') {
        if (!['estimated','sparse','no_support','unavailable'].includes(n)) return;
      } else if (k==='stepAlternations') {
        if (n!==null && !integer(n,0,frames-1)) return;
      } else if (n!==null && !finite(n,k==='forwardFraction'?-1:0,k.endsWith('Fraction')?1:1e12)) return;
      if (k in metrics && !(n===metrics[k] || number(n) && number(metrics[k]) && near(n,metrics[k]))) return;
    }
    if ((signals.supportStatus==='estimated')!==(signals.doubleSupportFraction!==null)) return;
    return {activity,status:v.status,score:v.score,signals,reasons:v.reasons};
  }
  const phase=RuyiMotionPhases;
  // Joint scores do not see a foot that skates. Where the engine measured it, ten centimetres cost ten points.
  const glides=r=>[r,...(r.phases||[])].some(p=>p.intent?.activity==='slide');
  const cost=r=>-(r.selectionScore??r.score??0)+(glides(r)?0:100*(r.metrics?.footSlideMetres||0));
  const unscored=r=>Number((r.selectionScore??r.score??null)===null);
  const order=(x,y)=>tier[x.status]-tier[y.status] ||
    Math.max(0,intentOrder.indexOf(phase.cueStatus(x)))-Math.max(0,intentOrder.indexOf(phase.cueStatus(y))) ||
    Number(x.reference?.status==='inconclusive')-Number(y.reference?.status==='inconclusive') ||
    unscored(x)-unscored(y) || cost(x)-cost(y) ||
    phase.strength(y)-phase.strength(x) ||
    (x.candidate??x.index)-(y.candidate??y.index);
  // How takes are scored and ordered belongs to the engine, and a new engine may do it in another way than this build.
  // `differs` collects where the two do not agree. The files are what they are, so the job stays done (04kb verdict warns).
  function ranking(list,masters,differs=new Set()) {
    if (!Array.isArray(list) || list.length!==masters.length || !list.length || list.length>8 ||
        !masters.every((m,i)=>m.candidate===i+1 && m.biomechanics?.eligible)) return;
    const own=masters.map(m=>({candidate:m.candidate,...clean(m.biomechanics,['status','score','eligible'])})), rows=[];
    for (const [i,r] of list.entries()) {
      const take=own.find(m=>m.candidate===r?.candidate);
      if (!take || rows.some(m=>m.candidate===take.candidate) || r.rank!==i+1) return;
      if (Object.entries(take).some(([k,v])=>r[k]!==v)) differs.add('score');
      rows.push({...take,rank:i+1});
    }
    if (rows.some((r,i,all)=>i && order(all[i-1],r)>0)) differs.add('order');
    return rows;
  }
  const boxMetrics=['carriedBoxPenetrationMetres','carriedBoxPeakFrame','carriedBoxPeakFraction',
    'carriedBoxObstacle','carriedBoxMeasuredFrames'];
  function validBoxMetrics(m,frames) {
    if (!boxMetrics.some(k=>k in m)) return true;
    const {carriedBoxPenetrationMetres:value,carriedBoxPeakFrame:peak,carriedBoxPeakFraction:fraction,
      carriedBoxObstacle:obstacle,carriedBoxMeasuredFrames:count}=m;
    if (!integer(count,0,frames)) return false;
    if (!value) return value===(count?0:null) && peak===null && fraction===null && obstacle===null;
    return count>0 && finite(value,0,1e6) && integer(obstacle,1,24) &&
      integer(peak,0,frames-1) && finite(fraction,0,1) && fraction<1 && (!fraction || peak+1<frames && count>1);
  }
  const reasons=['unsupported_skeleton','estimated_source','static_motion','insufficient_evidence'];
  const weights={pose:.24,dynamics:.26,tempo:.22,phase:.20,support:.08};
  function reference(v,digest) {
    if (v?.schema!=='ruyi.motion.reference.v1' || v.advisoryOnly!==true || !finite(v.weight,0,1) ||
        v.sourceSha256!==digest || !integer(v.frames,3,9600) || !finite(v.fps,1,240) ||
        !integer(v.joints,22,77) || ({smplx22:22,somaskel30:30,somaskel77:77,g1skel34:34})[v.skeleton]!==v.joints ||
        !Array.isArray(v.angles) || v.angleCount!==v.angles.length || v.angleCount>angles.length ||
        !(v.status==='ready' && v.reason===undefined && v.joints!==34 && v.frames>=6 && v.angleCount>=8 ||
          v.status==='inconclusive' && reasons.includes(v.reason) && !v.angleCount)) return;
    const out=clean(v,['schema','sourceSha256','advisoryOnly','weight','status','reason','frames','fps','joints','skeleton','angleCount']);
    out.angles=[];
    const seen=new Set(), keys=['p05Degrees','p50Degrees','p95Degrees'];
    for (const a of v.angles) {
      if (!angles.includes(a?.metric) || seen.has(a.metric) || !keys.every(k=>finite(a[k],-180,180)) ||
          !finite(a.spanDegrees,0,360)) return;
      // Signed intervals may cross the wrap point. Do not flatten them into
      // ordinary min/max limits or reject a legitimate 179 -> -179 interval.
      const arc=a.p95Degrees-a.p05Degrees;
      if (![arc,arc+360].some(x=>Math.abs(x-a.spanDegrees)<=.0002)) return;
      seen.add(a.metric);
      out.angles.push(clean(a,['metric','spanDegrees',...keys]));
    }
    return out;
  }
  function comparison(c,ref,differs) {
    const v=c.reference, keys=Object.keys(weights);
    if (!v?.components || !keys.every(k=>Object.hasOwn(v.components,k))) return;
    const components=clean(v.components,keys);
    if (v.status==='inconclusive') {
      if (![...reasons,'skeleton_mismatch','reference_unavailable'].includes(v.reason) ||
          v.score!==null || v.phaseOffsetFraction!==null || keys.some(k=>components[k]!==null) ||
          c.selectionScore!==null && !finite(c.selectionScore,0,100)) return;
      if (c.selectionScore!==c.score) differs.add('score');
    } else {
      if (v.status!=='compared' || v.reason!==undefined || ref.status!=='ready' || c.joints!==ref.joints ||
          !finite(v.score,0,100) || !finite(c.selectionScore,0,100) || !finite(v.phaseOffsetFraction,-.125,.125) ||
          !keys.every(k=>finite(components[k],0,100) || k==='support' && components[k]===null)) return;
      const present=keys.filter(k=>components[k]!==null);
      const score=present.reduce((n,k)=>n+components[k]*weights[k],0)/present.reduce((n,k)=>n+weights[k],0);
      if (Math.abs(v.score-score)>.000501 ||
          Math.abs(c.selectionScore-(c.score===null?v.score:.65*c.score+.35*v.score))>.000501) differs.add('score');
    }
    return {...clean(v,['status','score','reason','phaseOffsetFraction']),components};
  }
  const pathMetrics=['trajectoryErrorMetres','trajectoryPeakFrame','trajectoryMeasuredFrames'];
  function validPathMetrics(m,frames) {
    if (!pathMetrics.some(k=>k in m)) return true;
    return m.trajectoryMeasuredFrames===0 ? m.trajectoryErrorMetres===null && m.trajectoryPeakFrame===null :
      integer(m.trajectoryMeasuredFrames,1,frames) && integer(m.trajectoryPeakFrame,0,frames-1) &&
      finite(m.trajectoryErrorMetres,0,1e12);
  }
  function validGripMetrics(m,frames) {
    if (!['gripErrorMetres','gripPeakFrame','gripPeakFraction'].some(k=>k in m)) return true;
    const {gripErrorMetres:error,gripPeakFrame:peak,gripPeakFraction:fraction}=m;
    if (error===null) return peak===null && (fraction===undefined || fraction===null);
    return finite(error,0,1e6) && integer(peak,0,frames-1) &&
      (fraction===undefined || finite(fraction,0,1) && fraction<1 && (!fraction || peak+1<frames));
  }
  const six='maxSixPointPenetrationMetres';
  const points=['left','right'].flatMap(side=>['ankle','toe-base','toe-end'].map(part=>side+'-'+part));
  function footClearance(v,lo,hi,count) {
    const keys=['status','points','minimumMetres','firstPeakFrame','side','joint','groundMetres','maxPenetrationMetres'];
    if (!v || Array.isArray(v) || typeof v!=='object' || Object.keys(v).length!==keys.length ||
        !keys.every(k=>Object.hasOwn(v,k))) return;
    const {groundMetres:g,minimumMetres:y,maxPenetrationMetres:d,firstPeakFrame:f,side,joint}=v;
    if (g!==null && !finite(g,-10000,10000)) return;
    if (v.status==='unavailable' && v.points===4 && [y,d,f,side,joint].every(x=>x===null)) return clean(v,keys);
    if (v.status!=='measured' || count!==77 || v.points!==6 || !integer(f,lo,hi-1) ||
        !points.includes(joint) || joint.split('-')[0]!==side || !finite(y,-1e5,1e5) ||
        d!==(g===null?null:Math.max(0,g-y))) return;
    return clean(v,keys);
  }
  const auditionMetrics=[six,...pathMetrics,...boxMetrics,...Object.values(motionBounds),'maxContactDriftMetres','maxPenetrationMetres','maxRootAcceleration','peakAngularSpeedDegrees',
    'displacementMetres','riseMetres','footSlideMetres','gripErrorMetres','gripPeakFrame','gripPeakFraction','averageSpeedMetresPerSecond','turnDegrees',
    'sceneMaxContactErrorMetres','sceneMaxPenetrationMetres','spaceMaxPenetrationMetres','spaceMaxReachErrorMetres'];
  const actions=['missing_evidence','sparse_evidence','review_angle','review_speed','review_change','review_grip',
    'review_root','review_acceleration','review_rotation','review_contact','review_support','review_ground',
    'review_effector','review_scene_contact','review_scene_collision','review_space_collision','review_reach',
    'review_loop','review_path','review_carried_box','review_intent','review_trajectory','review_foot_clearance',
    'review_pose_pin'];
  const pinReasons=['outside_clip','missing_neighbour','missing_evidence','estimated_source','unsupported_rig','unsupported_rate'];
  const pinQuantities=['distanceMetres','rotationDegrees','velocityGapMetresPerSecond','angularGapDegreesPerSecond'];
  const pinNonneg=v=>Number.isFinite(v) && v>=0 && !Object.is(v,-0);
  const pinNeighbour=(key,source)=>!key.join?0:
    (key.join.order==='source_then_target')===(source===true)?-1:1;
  function pinLimits(key) {
    const full=key.type==='fullbody', join=key.join!==undefined;
    return {distanceMetres:key.maxDistanceMetres,
      ...(full?{rotationDegrees:key.maxRotationDegrees}:{}),
      ...(join?{velocityGapMetresPerSecond:key.join.maxVelocityGapMetresPerSecond}:{}),
      ...(full&&join?{angularGapDegreesPerSecond:key.join.maxAngularGapDegreesPerSecond}:{})};
  }
  function pinFrames(key) {
    const t=key.targetFrame, n=pinNeighbour(key,false);
    return [Math.min(t,t+n),Math.max(t,t+n)+1];
  }
  function pinSummary(v) {
    if (!v || Array.isArray(v) || typeof v!=='object' || Object.keys(v).length!==5 ||
        !['sourceSha256','frames','fps','skeleton','keys'].every(k=>Object.hasOwn(v,k)) ||
        !hash(v.sourceSha256) || !integer(v.frames,3,9600) || v.fps!==30 || v.skeleton!=='somaskel77' ||
        !validPinTargets({source:'pin.npz',keys:v.keys})) return;
    if (!v.keys.every(k=>{
      const s=k.sourceFrame, adjacent=s+pinNeighbour(k,true);
      return 0<=s && s<v.frames && 0<=adjacent && adjacent<v.frames;
    })) return;
    return clean(v,['sourceSha256','frames','fps','skeleton','keys']);
  }
  function pinExpectedRow(row,key,frames) {
    if (!row || Array.isArray(row) || typeof row!=='object' || Object.keys(row).length!==6 ||
        !['status','distanceMetres','rotationDegrees','velocityGapMetresPerSecond','angularGapDegreesPerSecond','reason']
          .every(k=>Object.hasOwn(row,k))) return;
    const t=key.targetFrame, nb=t+pinNeighbour(key,false);
    const inside=t>=0 && t<frames, adjacent=nb>=0 && nb<frames;
    if (row.status==='inconclusive') {
      if ([row.distanceMetres,row.rotationDegrees,row.velocityGapMetresPerSecond,row.angularGapDegreesPerSecond]
            .some(n=>n!==null) || !pinReasons.includes(row.reason) ||
          row.reason==='outside_clip' && inside ||
          row.reason==='missing_neighbour' && !(inside && !adjacent)) return;
      return 'inconclusive';
    }
    if (!inside || !adjacent || row.reason!==null) return;
    const full=key.type==='fullbody', join=key.join!==undefined;
    if (!pinNonneg(row.distanceMetres) ||
        (full ? !pinNonneg(row.rotationDegrees) || row.rotationDegrees>180 : row.rotationDegrees!==null) ||
        (join ? !pinNonneg(row.velocityGapMetresPerSecond) : row.velocityGapMetresPerSecond!==null) ||
        (full&&join ? !pinNonneg(row.angularGapDegreesPerSecond) : row.angularGapDegreesPerSecond!==null)) return;
    const limits=pinLimits(key);
    return pinQuantities.some(k=>Object.hasOwn(limits,k) && row[k]>limits[k])?'failed':'passed';
  }
  function pinRows(raw,keys,frames) {
    if (!Array.isArray(raw) || raw.length!==keys.length || !integer(frames,3,9600)) return;
    const rows=[];
    for (const [i,r] of raw.entries()) {
      const status=pinExpectedRow(r,keys[i],frames);
      if (!status || status!==r.status) return;
      rows.push(clean(r,['status','distanceMetres','rotationDegrees','velocityGapMetresPerSecond',
        'angularGapDegreesPerSecond','reason']));
    }
    return rows;
  }
  // Whether the report speaks about the files of this job. Everything else in it is an opinion about them.
  function bound(link) {
    const v=link.audition, names=link.sources, digestOf=name=>link.sourceHashes?.[name];
    if (!Array.isArray(names) || new Set(names).size!==names.length || !names.every(s=>typeof s==='string' && hash(digestOf(s)))) return false;
    return (Array.isArray(v?.candidates)?v.candidates:[]).every(c=>typeof names[c?.index-1]==='string' && c.sha256===digestOf(names[c.index-1])) &&
      (v?.reference===undefined || v.reference?.sourceSha256===digestOf(names.at(-1))) &&
      (v?.pinTargets===undefined || names.some(s=>digestOf(s)===v.pinTargets?.sourceSha256));
  }
  function audition(link,qualityLimits,same,differs=new Set()) {
    const v=link.audition;
    if (v?.schema!=='ruyi.motion.audition.v1' || !integer(v.count,1,12) || !outcomes.includes(v.status) ||
        !Array.isArray(v.candidates) || v.candidates.length!==v.count || v.reviewRequired!==true ||
        !Array.isArray(link.sources) ||
        new Set(link.sources).size!==link.sources.length ||
        !link.sources.every(s=>typeof s==='string' && hash(link.sourceHashes?.[s])) ||
        v.briefId!==undefined && !hash(v.briefId)) return;
    let pin;
    if (v.pinTargets!==undefined) {
      pin=pinSummary(v.pinTargets);
      if (!pin) return;
      const request=link.request?.criteria?.pinTargets||link.request?.pinTargets||link.criteria?.pinTargets;
      const top=link.request??link.criteria;
      if (request!==undefined && top?.sourceFps!==undefined && top.sourceFps!==30) return;
      if ((link.request!==undefined||link.criteria!==undefined) && request===undefined ||
          request!==undefined && (!validPinTargets(request) ||
          !link.sources.includes(request.source) || !link.sourceHashes?.[request.source] ||
          link.sourceHashes[request.source]!==pin.sourceSha256 ||
          !same(request.keys,pin.keys))) return;
      const n=v.count,r=Number(v.reference!==undefined);
      if (link.sources.length!==n+r && link.sources.length!==n+r+1) return;
      if (link.sources.length===n+r+1) {
        if (link.sourceHashes[link.sources[n]]!==pin.sourceSha256) return;
      } else if (!link.sources.slice(0,n).some(s=>link.sourceHashes[s]===pin.sourceSha256) &&
                 !(r===1 && link.sourceHashes[link.sources.at(-1)]===pin.sourceSha256)) return;
    } else {
      if (link.sources.length!==v.count+Number(v.reference!==undefined) ||
          (link.request?.criteria?.pinTargets||link.request?.pinTargets||link.criteria?.pinTargets)!==undefined) return;
    }
    if (v.intent!==undefined && !RuyiMotionPolicy.intents.includes(v.intent)) return;
    if ((v.phaseCount!==undefined || v.phasesSha256!==undefined) &&
        (v.intent!==undefined || !integer(v.phaseCount,2,8) || v.phaseCount*v.count>24 || !hash(v.phasesSha256))) return;
    const out=clean(v,['schema','count','eligibleCount','recommendedIndex','briefId','status','reviewRequired','intent','phaseCount','phasesSha256']);
    if (pin) out.pinTargets=pin;
    if (v.reference!==undefined) {
      out.reference=reference(v.reference,link.sourceHashes[link.sources.at(-1)]);
      if (!out.reference) return;
    }
    const seen=new Set(), issuesAllowed=[...Object.keys(criterionBounds),'grip','carriedBox','trajectoryXZ','pinTargets',...angles,...Object.keys(qualityLimits),
      'targetErrorMetres','spaceReachErrorMetres','spacePenetrationMetres','sceneContactErrorMetres','scenePenetrationMetres'];
    const numKeys=[...auditionMetrics,'steps','frames','horizontalPathMetres','targetErrorMetres',...Object.keys(qualityLimits)];
    function pinGates(rows,keys) {
      const issues=[];
      for (const [i,m] of rows.entries()) {
        if (m.status==='inconclusive') {
          issues.push({metric:'pinTargets',action:'missing_evidence',value:null,limit:null,pin:i,frames:null});
        } else if (m.status==='failed') {
          const key=keys[i], limits=pinLimits(key);
          const quantity=pinQuantities.find(k=>Object.hasOwn(limits,k) && m[k]>limits[k]);
          issues.push({metric:'pinTargets',action:'review_pose_pin',value:m[quantity],limit:limits[quantity],
            pin:i,quantity,frames:pinFrames(key)});
        }
      }
      return issues;
    }
    function pinExempt(c,phased) {
      if (!c.metrics || typeof c.metrics!=='object' || Array.isArray(c.metrics) || Object.keys(c.metrics).length) return false;
      if (!c.checks || typeof c.checks!=='object' || Array.isArray(c.checks) ||
          !Object.keys(c.checks).every(k=>k==='phases')) return false;
      if (c.eligible!==false || !['failed','inconclusive'].includes(c.status)) return false;
      if (!Array.isArray(c.issues) || !c.issues.length ||
          !c.issues.every(i=>i?.metric!=='pinTargets') ||
          c.issues[0]?.action!=='missing_evidence' || c.issues[0]?.metric==='pinTargets') return false;
      if (!Number.isSafeInteger(c.issueCount) || c.issueCount<c.issues.length) return false;
      if ((c.phases!==undefined)!==phased) return false;
      if (!phased && (c.status!=='inconclusive' || c.issues.length!==1 || c.issueCount!==1)) return false;
      return true;
    }
    function readMetrics(raw,lo,hi,scoped=false,frames=hi,count) {
      if (!raw || typeof raw!=='object' || Array.isArray(raw)) return;
      const values=clean(raw,numKeys);
      const m={...values,...clean(raw,['stepSupportStatus','stepFrames','stepContext'])};
      if (Object.hasOwn(raw,'pinTargets')) {
        if (scoped || !out.pinTargets) return;
        const rows=pinRows(raw.pinTargets,out.pinTargets.keys,frames);
        if (!rows) return;
        m.pinTargets=rows;
      }
      if (raw.footClearance!==undefined || Object.hasOwn(raw,six)) {
        const proof=footClearance(raw.footClearance,lo,hi,count);
        if (!proof || proof.groundMetres===null || proof.maxPenetrationMetres!==m[six]) return;
        m.footClearance=proof;
      }
      if (!Object.values(values).every(n=>n===null || number(n)) || !validBoxMetrics(m,hi) ||
          !validPathMetrics(m,hi) || !validGripMetrics(m,hi) ||
          m.forwardFraction!=null && !finite(m.forwardFraction,-1,1) ||
          // A negative slide would lift a take above better ones.
          m.footSlideMetres!=null && !finite(m.footSlideMetres,0,1e6) ||
          !phase.steps(m,lo,hi,scoped?frames:null)) return;
      if (scoped && Object.entries(m).some(([key,n])=>n!==null &&
          (key.endsWith('PeakFrame') && n<lo || key.endsWith('MeasuredFrames') && n>hi-lo))) return;
      return m;
    }
    function readIssue(a,row,lo,hi,index,missing) {
      if (a?.phaseIndex!==index) return;
      if (missing) return a.metric==='phaseWindow' && a.value===null && a.frames===null &&
        a.action==='missing_evidence'?clean(a,['phaseIndex','metric','value','action','frames']):undefined;
      const pinIssue=a?.metric==='pinTargets';
      if (!issuesAllowed.includes(a?.metric) || !actions.includes(a.action) ||
          !pinIssue && a.value!==null && !number(a.value) || !pinIssue && a.limit!==undefined && !number(a.limit) ||
          pinIssue && (a.limit!==null && !number(a.limit) || index!==undefined || a.joint!==undefined ||
            !['missing_evidence','review_pose_pin'].includes(a.action)) ||
          !pinIssue && (a.pin!==undefined || a.quantity!==undefined) ||
          a.action==='review_pose_pin' && !pinIssue ||
          a.joint!==undefined && !(a.metric===six?points:joints).includes(a.joint) ||
          a.action==='review_foot_clearance' && a.metric!==six ||
          !pinIssue && a.frames!==null && !(Array.isArray(a.frames) && a.frames.length===2 &&
          integer(a.frames[0],lo,hi-1) && integer(a.frames[1],a.frames[0]+1,hi))) return;
      if (pinIssue) {
        const rows=row.metrics.pinTargets;
        if (!rows || !integer(a.pin,0,rows.length-1)) return;
        const key=out.pinTargets.keys[a.pin], m=rows[a.pin];
        if (a.action==='missing_evidence') {
          if (m.status!=='inconclusive' || a.value!==null || a.limit!==null ||
              a.quantity!==undefined || a.frames!==null) return;
        } else {
          if (m.status!=='failed') return;
          const frames=pinFrames(key), limits=pinLimits(key);
          const first=pinQuantities.find(k=>Object.hasOwn(limits,k) && m[k]>limits[k]);
          if (!Array.isArray(a.frames) || a.frames.length!==2 ||
              a.frames[0]!==frames[0] || a.frames[1]!==frames[1] ||
              !integer(row.frames,1,9600) || frames[0]<0 || frames[1]>row.frames ||
              first!==a.quantity || a.value!==m[a.quantity] || a.limit!==limits[a.quantity]) return;
        }
        return clean(a,['phaseIndex','metric','action','value','limit','joint','pin','quantity','frames']);
      }
      if (a.metric===six) {
        const f=row.metrics.footClearance;
        if (!f || a.value!==row.metrics[six] || !finite(a.limit,0,10) ||
            (a.value===null?a.action!=='missing_evidence' || a.frames!==null || a.joint!==undefined:
              a.action!=='review_foot_clearance' || !(a.value>a.limit) || a.joint!==f.joint ||
              a.frames?.[0]!==f.firstPeakFrame || a.frames[1]!==f.firstPeakFrame+1)) return;
      }
      if (a.metric==='carriedBox' && (a.value!==row.metrics.carriedBoxPenetrationMetres ||
          (a.value===null ? a.action!=='missing_evidence' : a.action!=='review_carried_box' ||
            !(a.value>a.limit) || a.frames?.[0]!==row.metrics.carriedBoxPeakFrame ||
            a.frames[1]-a.frames[0]!==1+Number(row.metrics.carriedBoxPeakFraction>0)))) return;
      if (a.metric==='grip' && (a.value!==row.metrics.gripErrorMetres || !finite(a.limit,0,1) ||
          (a.value===null?a.action!=='missing_evidence' || a.frames!==null :
            a.action!=='review_grip' || !(a.value>a.limit) || a.frames?.[0]!==row.metrics.gripPeakFrame ||
            a.frames[1]-a.frames[0]!==1+Number(row.metrics.gripPeakFraction>0)))) return;
      if (a.metric==='trajectoryXZ' && (a.value!==row.metrics.trajectoryErrorMetres ||
          !finite(a.limit,0,1000) || (a.value===null?a.action!=='missing_evidence' || a.frames!==null :
            a.action!=='review_trajectory' || !(a.value>a.limit) || a.frames?.[0]!==row.metrics.trajectoryPeakFrame ||
            a.frames[1]!==a.frames[0]+1))) return;
      if (Object.hasOwn(motionBounds,a.metric) &&
          (a.value!==row.metrics[motionBounds[a.metric]] || !finite(a.limit,...criterionBounds[a.metric]) ||
            (a.value===null?a.action!=='missing_evidence':a.action!=='review_intent' ||
              (a.metric.includes('Max')?a.value<=a.limit:a.value>=a.limit)))) return;
      if (a.metric==='stepsMin' || a.metric==='stepsMax') {
        if (a.value!==row.metrics.steps || !integer(a.limit,0,9600) || a.frames!==null ||
            (a.value===null?a.action!=='missing_evidence':a.action!=='review_intent' ||
              (a.metric==='stepsMin'?a.value>=a.limit:a.value<=a.limit))) return;
      }
      if (index && Object.hasOwn(phase.measured,a.metric) && a.value!==row.metrics[phase.measured[a.metric]]) return;
      return clean(a,['phaseIndex','metric','action','value','limit','joint','pin','quantity','frames']);
    }
    out.candidates=[];
    for (const c of v.candidates) {
      if (!integer(c?.index,1,v.count) || seen.has(c.index) || c.sha256!==link.sourceHashes[link.sources[c.index-1]] ||
          typeof c.status!=='string' || !Object.hasOwn(tier,c.status) || c.eligible!==eligible(c.status) ||
          c.score!==null && !finite(c.score,0,100) || !integer(c.issueCount,0,256*(1+(out.phaseCount||0))) ||
          !Array.isArray(c.issues) || c.issues.length!==Math.min(c.issueCount,3) ||
          c.eligible!==!c.issueCount || !c.metrics || !c.checks) return;
      seen.add(c.index);
      const row=clean(c,['index','sha256','status','eligible','score','issueCount']);
      if (out.reference) {
        row.reference=comparison(c,out.reference,differs);
        if (!row.reference || c.sha256===out.reference.sourceSha256) return;
        row.selectionScore=c.selectionScore;
      } else if (c.reference!==undefined || c.selectionScore!==undefined) return;
      if (c.frames!==undefined) {
        if (!integer(c.frames,3,9600) || !finite(c.fps,1,240) || ![22,30,34,77].includes(c.joints)) return;
        Object.assign(row,clean(c,['frames','fps','joints']));
      } else if (c.status!=='inconclusive' || c.issues[0]?.action!=='missing_evidence') return;
      row.metrics=readMetrics(c.metrics,0,c.frames,false,c.frames,c.joints);
      if (!row.metrics) return;
      const phases=phase.verify(c,out,{intent,intentOrder,readMetrics,readIssue});
      if (!phases) return;
      Object.assign(row,phases);
      if (out.intent) {
        row.intent=intent(c.intent,out.intent,c.frames,row.metrics);
        if (!row.intent) return;
      } else if (c.intent!==undefined) return;
      row.checks=clean(c.checks,['space','scene','biomechanics','criteria','phases']);
      if (row.metrics.footClearance && (!row.checks.criteria ||
          row.metrics.footClearance.status==='unavailable' && row.checks.criteria==='passed')) return;
      if (out.pinTargets) {
        if (row.metrics.pinTargets) {
          const failed=row.metrics.pinTargets.some(r=>r.status==='failed');
          const unknown=row.metrics.pinTargets.some(r=>r.status==='inconclusive');
          if (!row.checks.criteria || failed && (row.checks.criteria!=='failed' || row.eligible) ||
              unknown && (row.checks.criteria==='passed' || row.eligible)) return;
        } else if (!pinExempt(c,out.phaseCount!==undefined)) return;
      }
      const checks=Object.values(row.checks);
      if (!checks.every(s=>typeof s==='string' && Object.hasOwn(tier,s)) ||
          checks.includes('failed') && c.status!=='failed' ||
          c.eligible && !checks.every(eligible)) return;
      row.issues=[];
      for (const a of c.issues) {
        const p=a?.phaseIndex;
        const detail=p===undefined?row:row.phases?.[p-1];
        if (!detail || p!==undefined && !integer(p,1,row.phases.length)) return;
        const issue=readIssue(a,detail,detail.startFrame??0,detail.endFrame??c.frames,p,
          detail.endFrame>c.frames);
        if (!issue) return;
        row.issues.push(issue);
      }
      if (out.pinTargets && row.metrics.pinTargets) {
        const expected=pinGates(row.metrics.pinTargets,out.pinTargets.keys);
        const present=row.issues.filter(i=>i.metric==='pinTargets');
        if (c.issueCount<expected.length ||
            present.some((x,i)=>present.findIndex(y=>same(x,y))!==i) ||
            !present.every(x=>expected.some(y=>same(x,y))) ||
            c.issueCount===c.issues.length && present.length!==expected.length) return;
      }
      out.candidates.push(row);
    }
    if (out.reference && out.reference.weight!==.35) differs.add('score');
    // What follows from the candidates themselves. Their order and the pick stay as the engine gave them, but a take
    // that did not pass is never the recommended one, and nothing passes because a report says so in one place only.
    const own=[...out.candidates].sort(order), hits=own.filter(c=>c.eligible), first=hits[0];
    const expected=first?.status==='passed'?'passed':first || own.some(c=>c.status==='inconclusive')?'inconclusive':'failed';
    const suits=c=>c.eligible && phase.cueStatus(c)!=='conflict', pick=own.find(suits);
    if (!same(out.candidates,own)) differs.add('order');
    if (expected!==out.status || hits.length!==out.eligibleCount) {
      differs.add('count');
      Object.assign(out,{status:expected,eligibleCount:hits.length});
    }
    if ((pick?.index??null)!==out.recommendedIndex) {
      differs.add('recommendation');
      if (!own.some(c=>c.index===out.recommendedIndex && suits(c))) out.recommendedIndex=null;
    }
    if (v.timeMapSuggestion!==undefined) {
      out.timeMapSuggestion=RuyiMotionTiming.suggestion(v.timeMapSuggestion,out,same);
      if (!out.timeMapSuggestion) return;
    }
    return out;
  }
  // Compact generation summaries and detailed diagnostic evidence both
  // require matching producer checks. A score never overrides a hard gate.
  // False only for other files or sources. Whatever else does not fit together is no evidence: it is left out, and the
  // job stays done with a warning ('report').
  function reconcile(row,link,limits,evidence) {
    const generated=row.operation==='kimodo_generate', diagnostic=row.operation==='motion_analyze';
    const editing=['motion_compose','motion_loop','motion_keyframe'].includes(row.operation);
    const masters=row.artifacts.filter(a=>a.role==='master' && a.type==='motion.clip');
    const check=(name,status)=>{
      const found=row.checks.filter(c=>c.name===name);
      return status?found.length===1 && found[0].status===status:found.length===0;
    };
    const differs=new Set(row.differs), doubt=(rows=[],...keys)=>{
      differs.add('report');
      for (const r of rows) for (const k of r?keys:[]) delete r[k];
    };
    const timed=RuyiMotionTiming.reconcile(row,link,check);
    if (timed==='source') return false;
    if (!timed) doubt();
    if (row.operation==='motion_audition') {
      if (!row.artifacts.some(a=>a.type==='motion.audition' && a.role==='metadata' &&
          a.path==='jobs/'+row.jobId+'/audition.json') || !bound(link)) return false;
      const read=audition(link,limits,evidence.sameSettings,differs);
      if (read) row.audition=read;
      // Words this build does not know, or a report that contradicts itself: no evidence, and no reason to lose the job.
      else { differs.clear(); differs.add('report'); }
      if (read && !check('audition_constraints',read.status)) differs.add('count');
    } else if (link.audition!==undefined || !check('audition_constraints')) doubt();
    for (const [i,file] of link.artifacts.slice(0,row.artifacts.length).entries()) {
      for (const key of ['space','biomechanics','sceneSummary','spaceSummary']) {
        if (file[key]===undefined) continue;
        if (!row.artifacts[i]?.[key] || file.role!=='master' || file.type!=='motion.clip' ||
            !(key==='biomechanics'?generated||editing:key==='space'?editing:generated)) doubt([row.artifacts[i]],key);
      }
    }
    for (const k of ['space','scene']) {
      if (k==='scene' && !generated) continue;
      const delivered=masters.filter(a=>a[k+'Summary']!==undefined);
      const report=diagnostic?row.analysis?.[k]:masters[0]?.[k];
      if (generated && delivered.length) {
        if (delivered.length!==masters.length || delivered.some(m=>m[k+'Summary'].status!=='passed') ||
            !check(k+'_constraints','passed')) doubt(masters,k+'Summary');
      } else if (!check(k+'_constraints',report?.status)) doubt([diagnostic?row.analysis:masters[0]],k);
      if (editing && (link.settings?.[k]!==undefined || report)) {
        if (masters.length!==1 || !row.settings?.[k] || !space(report,0,masters[0].frames,row.settings[k],evidence.sameSettings)) doubt(masters,k);
      }
    }
    const bio=diagnostic?row.analysis?.biomechanics:masters[0]?.biomechanics, measured=diagnostic?[row.analysis]:masters;
    if (!check('biomechanics_limits',bio?.status==='measured'?undefined:bio?.status)) doubt(measured,'biomechanics');
    else if (generated && (bio || masters.some(m=>m.biomechanics))) {
      if (!bio || masters.some(m=>!m.biomechanics?.eligible || m.biomechanics.status!==bio.status ||
        m.biomechanics.activity!==bio.activity || m.biomechanics.style!==bio.style)) doubt(measured,'biomechanics');
      else if (!row.promptBatch) {
        row.ranking=ranking(link.ranking,masters,differs);
        if (!row.ranking) { delete row.ranking; differs.add('report'); }
      } else if (link.ranking!==undefined) doubt();
    } else if (link.ranking!==undefined && row.operation!=='kimodo_score') doubt();
    if (editing && (bio || link.settings?.biomechanics!==undefined || link.settings?.repairBiomechanics)) {
      const policy=row.settings?.biomechanics;
      if (!bio || !policy || (policy.activity??'general')!==bio.activity || (policy.style??'neutral')!==bio.style ||
          !!policy.limits?.some(r=>r.kind==='hard')!==(bio.status!=='measured')) doubt(masters,'biomechanics');
    }
    if (differs.size) row.differs=['order','recommendation','score','count','report'].filter(k=>differs.has(k));
    return true;
  }
  // Editor reload proves the asset was stored correctly. Relative landmark
  // offsets and target support drift quantify a different question: how well
  // a character with different proportions preserves contact and silhouette.
  function rigComparison(v,frames,mode) {
    const frame=n=>integer(n,0,frames-1), m=n=>finite(n,0,1e6);
    const foot=k=>['left-foot','right-foot','left-toes','right-toes'].includes(k);
    if (v?.schema!=='ruyi.motion.rig-comparison.v1' || v.framesChecked!==frames ||
        !finite(v.nativePositionMaxMetres,0,.002) || !frame(v.nativePeakFrame) ||
        !integer(v.supportFrames,0,frames) || !integer(v.supportRuns,0,v.supportFrames*4)) return;
    const keys=['schema','framesChecked','nativePositionMaxMetres','nativePeakFrame','supportFrames','supportRuns'];
    for (const joint of ['wrist','ankle']) {
      const p=joint+'OffsetP95Metres',peak=joint+'OffsetMaxMetres',at=joint+'PeakFrame',side=joint+'PeakSide';
      if (!m(v[p]) || !m(v[peak]) || v[p]>v[peak] || !frame(v[at]) || !['left','right'].includes(v[side])) return;
      keys.push(p,peak,at,side);
    }
    const height=['supportHeightP95Metres','supportHeightMaxMetres','supportPeakFrame','supportPeakJoint'];
    const drift=['scaledSourceDriftMetres','targetDriftMetres','driftPeakFrame','driftPeakJoint','driftWindow'];
    if (!v.supportFrames) {
      if (height.some(k=>v[k]!==null)) return;
    } else if (!m(v.supportHeightP95Metres) || !m(v.supportHeightMaxMetres) ||
        v.supportHeightP95Metres>v.supportHeightMaxMetres || !frame(v.supportPeakFrame) || !foot(v.supportPeakJoint)) return;
    if (mode==='inPlace' || !v.supportRuns) {
      if (drift.some(k=>v[k]!==null)) return;
    } else {
      const w=v.driftWindow;
      if (!m(v.scaledSourceDriftMetres) || !m(v.targetDriftMetres) || !foot(v.driftPeakJoint) || !frame(v.driftPeakFrame) ||
          !Array.isArray(w) || w.length!==2 || !frame(w[0]) || !integer(w[1],w[0]+2,frames) ||
          w[1]-w[0]>v.supportFrames || !integer(v.driftPeakFrame,w[0],w[1]-1)) return;
    }
    return clean(v,[...keys,...height,...drift]);
  }
  function footLock(v,rig) {
    const c=rig?.comparison;
    if (!c || rig.rootMotion!=='travel' || v?.schema!=='ruyi.motion.foot-lock.v1' ||
        !integer(v.adjustedFrames,0,c.framesChecked) || !integer(v.adjustedRuns,0,c.supportRuns) ||
        !finite(v.maxCorrectionMetres,0,.030001) || !finite(v.maxRotationDegrees,0,5) ||
        v.afterDriftMetres!==c.targetDriftMetres ||
        (v.afterDriftMetres===null?v.beforeDriftMetres!==null:!finite(v.beforeDriftMetres,0,1e6))) return;
    if (v.status==='applied') {
      if (v.reason!=='improved' || !v.adjustedFrames || !v.adjustedRuns || !v.maxCorrectionMetres ||
          !v.maxRotationDegrees || c.nativePositionMaxMetres>.0001 || !(v.afterDriftMetres<v.beforeDriftMetres)) return;
    } else {
      if (!(v.status==='skipped' && ['no_sustained_contact','protected','no_extra_drift','unsupported_pose'].includes(v.reason) ||
            v.status==='rejected' && ['unreachable','quality_guard'].includes(v.reason)) ||
          v.adjustedFrames || v.adjustedRuns || v.maxCorrectionMetres || v.maxRotationDegrees) return;
    }
    return clean(v,['schema','status','reason','adjustedFrames','adjustedRuns','maxCorrectionMetres',
      'maxRotationDegrees','beforeDriftMetres','afterDriftMetres']);
  }
  // A small, opted-in correction of two keys on the native target. The
  // velocity threshold belongs to this readback check, not to anatomy.
  function cycleClosure(v,rig) {
    const c=rig?.comparison;
    if (!c || rig.footLock || v?.schema!=='ruyi.motion.target-cycle.v1') return;
    const {reason,status,periodFrames,adjustedTracks,maxCorrectionDegrees,
      beforeAngularVelocityGapDegreesPerSecond:before,afterAngularVelocityGapDegreesPerSecond:after,
      nativeBoundaryErrorDegrees:gap}=v;
    if (reason==='improved') {
      if (status!=='applied' || !integer(adjustedTracks,1,6) || !finite(maxCorrectionDegrees,0,.01) ||
          !maxCorrectionDegrees || !(before>.05) || !(after<=.05)) return;
    } else if (adjustedTracks!==0 || maxCorrectionDegrees!==0 ||
        !(status==='skipped' && ['not_motion_loop','already_closed','protected'].includes(reason) ||
          status==='rejected' && ['source_not_closed','target_not_closed','outside_scope','correction_limit','quality_guard'].includes(reason))) return;
    if (reason==='not_motion_loop' || reason==='source_not_closed') {
      if ([periodFrames,before,after,gap].some(n=>n!==null)) return;
    } else if (periodFrames!==c.framesChecked-1 || !integer(periodFrames,5,9599) ||
        !finite(gap,0,.001) || !finite(before,0,43200) || !finite(after,0,43200) ||
        reason==='already_closed' && (before>.05 || after>.05)) return;
    return clean(v,['schema','status','reason','periodFrames','adjustedTracks','maxCorrectionDegrees',
      'beforeAngularVelocityGapDegreesPerSecond','afterAngularVelocityGapDegreesPerSecond','nativeBoundaryErrorDegrees']);
  }
  return Object.freeze({biomechanics,space,summary,diagnosticIssues,ranking,audition,reconcile,motionBounds,rigComparison,footLock,cycleClosure,footClearance});
})();
