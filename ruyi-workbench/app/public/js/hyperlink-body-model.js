import { soleEvidence } from './hyperlink-model.js';
import { count, positive, digest, refRun, rows } from './hyperlink-core.js';
import { activities, styles, angleMetrics, cueActivities, cueReasons } from './hyperlink-brief-model.js';
import { gestures, stepEvidence } from './hyperlink-sequence-model.js';

const states=['passed','failed','inconclusive','measured'];
const within=(v,lo,hi)=>Number.isFinite(v) && v>=lo && v<=hi;
const frame=(v,start,end)=>count(v) && v>=start && v<end;
const state=(failed,uncertain)=>failed?'failed':uncertain?'inconclusive':'passed';
const joints=['body','head','torso','pelvis','left-arm','right-arm','left-leg','right-leg','left-hand','right-hand','left-foot','right-foot'];
const extra=['averageSpeedMetresPerSecond','terminalSpeedMetresPerSecond','endSpeedMetresPerSecond',
  'airFraction','turnDegrees','rootVerticalSpanMetres'];
const actions=['review_angle','review_speed','review_change','review_reversal','review_support','review_activity','missing_evidence'];
const bounds=['minDegrees','maxDegrees','maxSpeedDegreesPerSecond','maxChangeDegreesPerFrame'];

export function bioIssue(row,start,end) {
  if (![...angleMetrics,...extra].includes(row?.metric) || !['hard','soft'].includes(row.kind) ||
      !['passed','failed','inconclusive'].includes(row.status) || !actions.includes(row.action) ||
      row.bound!=null && !bounds.includes(row.bound) || !Number.isFinite(row.limit) ||
      (row.status==='inconclusive' ? row.value!==null : !Number.isFinite(row.value))) return null;
  if (row.peakFrame==null || row.status==='inconclusive') return {row};
  const first=row.peakFrame-Number(['review_speed','review_change','review_reversal'].includes(row.action));
  const last=row.peakFrame+Number(row.action==='review_reversal');
  if (!frame(first,start,end) || !frame(last,start,end) || !frame(row.peakFrame,start,end)) return null;
  return {row,start:first,end:last+1};
}

export function bodyEvidence(v,start,end) {
  if (v?.schema!=='ruyi.motion.biomechanics.v1' || !activities.includes(v.activity) || !styles.includes(v.style) ||
      !count(start) || !positive(end) || end<=start || v.sourceStart!==start || v.sourceEnd!==end ||
      !states.includes(v.status) || v.eligible!==['measured','passed'].includes(v.status) ||
      v.score!==null && !within(v.score,0,100) || ![v.hardFailures,v.unknownCount,v.softWarnings].every(count) ||
      (v.status==='failed')!==!!v.hardFailures || v.status==='inconclusive' && !v.unknownCount ||
      !Array.isArray(v.highlights) || v.highlights.length>4) return null;
  const highlights=v.highlights.map(r=>bioIssue(r,start,end));
  if (highlights.some(p=>!p || v.eligible && p.row.kind==='hard') ||
      v.hardFailures && highlights[0]?.row.kind!=='hard') return null;
  const angles=rows(v.angles,40).filter(r=>angleMetrics.includes(r?.metric) && count(r.measuredFrames) &&
    r.measuredFrames<=end-start && (!r.measuredFrames || within(r.minDegrees,-180,180) &&
    within(r.maxDegrees,r.minDegrees,180) && within(r.spanDegrees,0,2e6)));
  return {v,highlights,angles,limits:rows(v.limits,96).map(r=>bioIssue(r,start,end)).filter(Boolean)};
}

export function bodyRank(item) {
  const r=item.ranking, b=item.biomechanics;
  if (!r || item.promptBatch || !positive(r.rank) || r.rank>8 || !positive(r.candidate) ||
      r.candidate!==item.candidate || !r.eligible || !bodyEvidence(b,0,item.frames) ||
      !b.eligible || r.status!==b.status || r.score!==b.score || b.score===null) return null;
  return r.rank;
}

export function supportInfo(s,start,end) {
  if (s?.status!=='estimated' || s.source!=='fk_velocity_height' || !count(s.transitions) ||
      s.transitions>=end-start) return null;
  const fields=['left','right','double','air'];
  const fractions=fields.map(key=>s[key+'Fraction']);
  if (!fractions.every(v=>within(v,0,1)) || Math.abs(fractions.reduce((a,b)=>a+b,0)-1)>1e-6) return null;
  const parts=fields.map((key,i)=>({key,fraction:fractions[i]}));
  const runs=rows(s.runs,48);
  let cursor=start, previous=null;
  if (!runs.length || runs.length!==Math.min(s.transitions+1,48)) return {parts};
  const totals={left:0,right:0,both:0,none:0};
  for (const r of runs) {
    if (r?.startFrame!==cursor || !frame(r.endFrame,cursor+1,end+1) ||
        !['left','right','both','none'].includes(r.state) || r.state===previous) return {parts};
    totals[r.state]+=r.endFrame-cursor;
    previous=r.state;
    cursor=r.endFrame;
  }
  if (s.truncated!==false || cursor!==end ||
      Object.values(totals).some((n,i)=>Math.abs(n/(end-start)-fractions[i])>1e-6)) return {parts};
  return {parts,runs};
}

export function spaceEvidence(v,lo,hi) {
  if (v?.schema!=='ruyi.motion.space.v1' || v.interpolation!=='linear_joint_positions' ||
      v.unit!=='m' || v.up!=='Y' || !count(lo) || !positive(hi) || lo>=hi ||
      !Array.isArray(v.constraints) || !v.constraints.length || v.constraints.length>24) return null;
  const out=[];
  for (const [i,row] of v.constraints.entries()) {
    if (row?.index!==i+1 || !['avoid','inside','reach'].includes(row.mode) || !joints.includes(row.joint) ||
        !count(row.startFrame) || !positive(row.endFrame) || row.endFrame<=row.startFrame ||
        !within(row.toleranceMetres,0,.25) || ![row.measuredFrames,row.missingFrames,row.violatedIntervals,row.unresolvedIntervals].every(count) ||
        row.measuredFrames+row.missingFrames!==row.endFrame-row.startFrame ||
        row.violatedIntervals+row.unresolvedIntervals>=row.endFrame-row.startFrame ||
        row.mode==='inside' && (row.violatedIntervals || row.unresolvedIntervals) ||
        row.violatedIntervals+row.unresolvedIntervals>Math.max(0,row.measuredFrames-1) ||
        row.status!==state(row.violatedFrames || row.violatedIntervals,row.missingFrames || row.unresolvedIntervals)) return null;
    const key=row.mode==='reach'?'maxReachErrorMetres':'maxPenetrationMetres';
    const low=Math.max(row.startFrame,lo), high=Math.min(row.endFrame,hi);
    if (!row.measuredFrames) {
      if (row.violatedFrames!=null || row.peakFrame!=null || row.peakFraction!=null || row[key]!=null ||
          row.violatedIntervals || row.unresolvedIntervals) return null;
      out.push({row,key});
      continue;
    }
    if (!count(row.violatedFrames) || row.measuredFrames>high-low || row.violatedFrames>row.measuredFrames ||
        !Number.isFinite(row[key]) || row[key]<0 || (row[key]>row.toleranceMetres)!==(row.status==='failed') ||
        !frame(row.peakFrame,low,high) || !within(row.peakFraction,0,1) || row.peakFraction===1 ||
        row.peakFraction && (row.mode==='inside' || row.peakFrame+1>=high || row.measuredFrames<2)) return null;
    out.push({row,key,start:row.peakFrame,end:row.peakFrame+(row.peakFraction?2:1)});
  }
  const failed=out.filter(p=>p.row.status==='failed').length, unknown=out.filter(p=>p.row.status==='inconclusive').length;
  return v.status===state(failed,unknown) && failed===v.failedCount && unknown===v.unknownCount ? out : null;
}

export function compactCheck(v) {
  return count(v?.failedCount) && count(v.unknownCount) && v.failedCount+v.unknownCount<=24 &&
    v.status===state(v.failedCount,v.unknownCount) ? v : null;
}

export const styleReasons=['reference_unavailable','skeleton_mismatch','unsupported_skeleton','estimated_source',
  'static_motion','insufficient_evidence'];
export const styleComponents=['pose','dynamics','tempo','phase','support'];
export function referenceEvidence(a) {
  const r=a?.reference;
  if (!r || r.schema!=='ruyi.motion.reference.v1' || !digest(r.sourceSha256) || r.advisoryOnly!==true ||
      !['ready','inconclusive'].includes(r.status) || r.weight!==.35 ||
      !positive(r.frames) || !positive(r.fps) || !positive(r.joints) || !count(r.angleCount) || r.angleCount>40 ||
      !Array.isArray(a.candidates) || a.candidates.some(c=>c?.sha256===r.sourceSha256)) return null;
  return r;
}

// A reference changes soft ordering only. A failed hard check cannot acquire
// eligibility from a high reference score, including an otherwise perfect one.
export function styleComparison(reference,c) {
  const r=c?.reference;
  if (!reference || reference.status!=='ready' || r?.status!=='compared' || !within(r.score,0,100) ||
      !within(c.selectionScore,0,100) || (c.score!==null && !within(c.score,0,100)) ||
      (r.phaseOffsetFraction!==null && !within(r.phaseOffsetFraction,-.125,.125)) ||
      !r.components || !styleComponents.every(k=>r.components[k]===null || within(r.components[k],0,100))) return null;
  const expected=c.score===null?r.score:(1-reference.weight)*c.score+reference.weight*r.score;
  if (Math.abs(expected-c.selectionScore)>.001) return null;
  return r;
}

export function trajectoryEvidence(c) {
  const m=c?.metrics;
  const issue=c?.issues?.find(i=>i.metric==='trajectoryXZ');
  if (!m || !['trajectoryErrorMetres','trajectoryPeakFrame','trajectoryMeasuredFrames'].some(k=>Object.hasOwn(m,k))) {
    return issue?{missing:true}:null;
  }
  const {trajectoryErrorMetres:error,trajectoryPeakFrame:start,trajectoryMeasuredFrames:measured}=m;
  if (!positive(measured) || measured>c.frames || !frame(start,0,c.frames) || !within(error,0,1e12)) return {missing:true};
  if (issue && (issue.value!==error || issue.action!=='review_trajectory' || !within(issue.limit,0,1000) ||
      error<=issue.limit || !Array.isArray(issue.frames) || issue.frames.length!==2 ||
      issue.frames[0]!==start || issue.frames[1]!==start+1)) return {missing:true};
  return {error,start,measured,limit:issue?.limit};
}

export function gripEvidence(c) {
  const m=c?.metrics;
  if (!m || !['gripErrorMetres','gripPeakFrame','gripPeakFraction'].some(k=>Object.hasOwn(m,k))) return null;
  const {gripErrorMetres:error,gripPeakFrame:start,gripPeakFraction:fraction=0}=m;
  if (!within(error,0,1e6) || !frame(start,0,c.frames) || !within(fraction,0,1) ||
      fraction===1 || fraction && start+1>=c.frames) return {missing:true};
  const end=start+(fraction?2:1),issue=c?.issues?.find(i=>i.metric==='grip');
  if (issue && (issue.action!=='review_grip' || issue.value!==error || !within(issue.limit,0,1) ||
      error<=issue.limit || !Array.isArray(issue.frames) || issue.frames.length!==2 ||
      issue.frames[0]!==start || issue.frames[1]!==end)) return {missing:true};
  return {error,start,end,fraction,limit:issue?.limit};
}

export function propEvidence(c) {
  const m=c?.metrics;
  if (!m || !Object.hasOwn(m,'carriedBoxPenetrationMetres')) return null;
  const loss=m.carriedBoxPenetrationMetres;
  if (!within(loss,0,1e6) || !positive(m.carriedBoxMeasuredFrames) || m.carriedBoxMeasuredFrames>c.frames) return {missing:true};
  if (loss===0) return {loss};
  const start=m.carriedBoxPeakFrame, fraction=m.carriedBoxPeakFraction;
  if (!frame(start,0,c.frames) || !within(fraction,0,1) || fraction===1 ||
      (fraction && start+1>=c.frames) || !positive(m.carriedBoxObstacle) || m.carriedBoxObstacle>24) return {missing:true};
  return {loss,start,end:start+(fraction?2:1),fraction,obstacle:m.carriedBoxObstacle};
}

export const cueStates=['supported','weak','inconclusive','conflict'];
export { cueReasons };
export const cueSignals=['startSpeedMetresPerSecond','middleSpeedMetresPerSecond','endSpeedMetresPerSecond',
  'brakingFraction','apexMetres','sidewaysFraction','forwardFraction','absTurnDegrees','footLiftMetres','stepAlternations','doubleSupportFraction'];

export function cueEvidence(activity,candidate,phase) {
  const v=candidate?.intent;
  const single=activity==='step' && !!phase;
  if (!single && !cueActivities.includes(activity) || v?.activity!==activity || !cueStates.includes(v.status) ||
      !Array.isArray(v.reasons) || !v.reasons.length || v.reasons.length>4 ||
      (!single && !v.reasons.every(r=>cueReasons.includes(r)))) return null;
  const s=v.signals;
  if (single && !stepEvidence(phase,phase,candidate.total,true)) return null;
  if (v.status==='inconclusive'?v.score!==null || !single && !v.reasons.includes('missing_evidence'):
      !positive(candidate.frames) || !within(v.score,0,100) || v.reasons.includes('missing_evidence') ||
      v.status!==(v.score>=70?'supported':v.score>=25?'weak':'conflict')) return null;
  if (!['estimated','sparse','no_support','unavailable'].includes(s?.supportStatus) ||
      (s.supportStatus==='estimated')!==(s.doubleSupportFraction!==null)) return null;
  for (const key of cueSignals) {
    const n=s[key];
    if (key==='forwardFraction' && n===undefined) continue; // Older receipts.
    if (n===null) continue;
    if (key==='stepAlternations'?!frame(n,0,candidate.frames):!within(n,key==='forwardFraction'?-1:0,key.endsWith('Fraction')?1:1e12)) return null;
  }
  return v;
}

const priority=['failed','inconclusive','passed','measured'];
const worst=flags=>priority.find(s=>flags.includes(s))||'measured';
const hardChecks=['criteria','limits','targets','scene','space'];
const soleMetric='maxSixPointPenetrationMetres';

function trialSole(row,lo,hi,joints) {
  const m=row.metrics;
  const issues=row.issues.filter(i=>i.metric===soleMetric && (!i.phaseIndex || i.phaseIndex===row.index && row.startFrame===lo));
  if (m?.footClearance===undefined) return m?.[soleMetric]===undefined && !issues.length;
  const v=soleEvidence(m.footClearance,lo,hi,joints);
  if (!v || v.groundMetres===null || v.maxPenetrationMetres!==m[soleMetric] || !row.checks?.criteria ||
      v.status==='unavailable' && row.checks.criteria==='passed') return false;
  return issues.every(i=>within(i.limit,0,10) && i.value===v.maxPenetrationMetres &&
    (v.status==='unavailable'?i.action==='missing_evidence' && i.frames===null:
      i.action==='review_foot_clearance' && i.joint===v.joint && i.value>i.limit && Array.isArray(i.frames) &&
        i.frames.length===2 && i.frames[0]===v.firstPeakFrame && i.frames[1]===v.firstPeakFrame+1));
}

export function footfalls(m,lo,hi,total) {
  if (!m || !['steps','stepFrames','stepSupportStatus','stepContext'].some(k=>Object.hasOwn(m,k))) return null;
  const {steps:n,stepFrames:events,stepSupportStatus:status}=m;
  const shared=m.stepContext!==undefined;
  if (shared && (m.stepContext!=='source_2off_2on_v1' || !positive(total))) return false;
  if (!count(lo) || !positive(hi) || lo>=hi || !Array.isArray(events) ||
      !['estimated','sparse','no_support','unavailable'].includes(status)) return false;
  if (n===null) return !events.length && status!=='estimated'?{status,n,events}:false;
  const first=shared?Math.max(lo,2):lo+2;
  const end=shared?Math.min(hi,total-1):hi-1;
  if (!count(n) || n>hi-lo || status!=='estimated' || events.length!==Math.min(n,12) ||
      !events.every((f,i)=>frame(f,first,end) && (!i || events[i-1]<f))) return false;
  return {status,n,events,shared};
}

export const gestureReasons={
  supported:['sustained_raise','lateral_reversals','sustained_drop','head_pitch','forward_extension'],
  weak:['partial_cues','transient'],
  conflict:['no_match','opposite_hand'],
  inconclusive:['window_outside_motion','insufficient_samples','estimated_source','unsupported_skeleton',
    'missing_reference','head_orientation_unknown']
};
const supportedGesture={'stop-hand':'sustained_raise',wave:'lateral_reversals','lower-hand':'sustained_drop',
  'look-up':'head_pitch',point:'forward_extension'};

export function gestureEvidence(g,lo,hi,frames) {
  const head=g?.kind==='look-up';
  if (!gestures.includes(g?.kind) || (head?g.hand!==null:!['left','right'].includes(g.hand)) ||
      !cueStates.includes(g.status) || !gestureReasons[g.status].includes(g.reason) ||
      g.status==='supported' && supportedGesture[g.kind]!==g.reason ||
      head && g.reason==='opposite_hand' || !head && g.reason==='head_orientation_unknown' ||
      !count(lo) || !positive(hi) || lo>=hi || !positive(frames) ||
      (hi>frames)!==(g.reason==='window_outside_motion')) return null;
  const v=g.metrics;
  if (!v || typeof v!=='object' || Array.isArray(v)) return null;
  if (g.status==='inconclusive') return Object.keys(v).length?null:g;
  if (!frame(v.peakFrame,lo,hi) || !count(v.holdFrames) || v.holdFrames>hi-lo) return null;
  if (head) return within(v.peakPitchDegrees,-90,90) && Object.keys(v).length===3?g:null;
  if (v.handUp!==null && !within(v.handUp,-1,1) || Object.keys(v).length!==9) return null;
  return ['maxHeight','maxForward','heightDrop'].every(k=>within(v[k],-1e12,1e12)) &&
    ['maxReach','lateralSpan'].every(k=>within(v[k],0,1e12)) && count(v.reversals) && v.reversals<hi-lo?g:null;
}

export const cueTier=c=>Math.max(cueStates.indexOf(c?.intent?.status),cueStates.indexOf(c?.phaseIntentStatus),
  cueStates.indexOf(c?.phaseGestureStatus));

function insideFinding(issue,phase,frames) {
  if (!phase || typeof issue?.action!=='string' || issue.phaseIndex!==phase.index) return false;
  const f=issue.frames;
  return f==null || Array.isArray(f) && f.length===2 && count(f[0]) && positive(f[1]) &&
    f[0]>=phase.startFrame && f[0]<f[1] && f[1]<=Math.min(phase.endFrame,frames);
}

// A recommendation belongs to one ordered set of time windows. A short
// source may describe its missing windows but must not link to absent frames.
function phasesValid(c,n) {
  const list=c.phases;
  if (!n) return list===undefined && c.checks?.phases===undefined && c.phaseIntentStatus===undefined && c.phaseGestureStatus===undefined &&
    !c.issues.some(v=>v.phaseIndex!==undefined);
  if (!Array.isArray(list) || list.length!==n || !positive(c.frames)) return false;
  let previous=0,issues=0,cue=-1,gesture=-1;
  for (const [i,p] of list.entries()) {
    const {startFrame:lo,endFrame:hi,checks,metrics}=p||{};
    if (p?.index!==i+1 || !count(lo) || !positive(hi) || lo<previous || hi-lo<3 || hi>9600 ||
        !checks || typeof checks!=='object' || Array.isArray(checks) ||
        !Object.entries(checks).every(([k,v])=>hardChecks.includes(k) && priority.slice(0,3).includes(v)) ||
        (!p.intent && !p.gesture && !Object.keys(checks).length) || !count(p.issueCount) || p.issueCount>256 ||
        (p.issueCount>0)!==['failed','inconclusive'].includes(p.status) || !Array.isArray(p.issues) ||
        p.issues.length!==Math.min(p.issueCount,2) || !p.issues.every(v=>insideFinding(v,p,c.frames)) ||
        !metrics || typeof metrics!=='object' || Array.isArray(metrics) || footfalls(metrics,lo,hi,c.frames)===false ||
        metrics.frames!==undefined && metrics.frames!==hi-lo || !trialSole(p,lo,hi,c.joints)) return false;
    if (hi>c.frames) {
      if (p.status!=='inconclusive' || Object.values(checks).some(x=>x!=='inconclusive') ||
          Object.keys(metrics).length || p.issueCount!==1 || p.issues[0]?.metric!=='phaseWindow' ||
          p.issues[0].frames!==null || p.issues[0].value!==null || p.issues[0].action!=='missing_evidence' ||
          p.intent && p.intent.status!=='inconclusive') return false;
    } else if (p.status!==worst(Object.values(checks))) return false;
    for (const key of ['trajectory','grip','carriedBox']) {
      const peak=metrics[key+'PeakFrame'];
      if (peak!=null && !frame(peak,lo,hi-(metrics[key+'PeakFraction']?1:0))) return false;
    }
    if (p.intent!==undefined) {
      if (!cueEvidence(p.intent?.activity,{frames:hi-lo,intent:p.intent,total:c.frames},p)) return false;
      cue=Math.max(cue,cueStates.indexOf(p.intent.status));
    }
    if (p.gesture!==undefined) {
      if (!gestureEvidence(p.gesture,lo,hi,c.frames)) return false;
      gesture=Math.max(gesture,cueStates.indexOf(p.gesture.status));
    }
    previous=hi;
    issues+=p.issueCount;
  }
  const status=worst(list.map(p=>p.status));
  return cueStates[cue]===c.phaseIntentStatus && cueStates[gesture]===c.phaseGestureStatus &&
    c.checks?.phases===status && c.issueCount>=issues &&
    c.status===worst([status,c.status]) && c.issues.every(v=>v.phaseIndex===undefined ||
      positive(v.phaseIndex) && insideFinding(v,list[v.phaseIndex-1],c.frames));
}

// `differs` names where the workbench came to another result than the engine. Those parts are shown as the engine gave them.
export function auditionEvidence(a,differs=[]) {
  if (a?.schema!=='ruyi.motion.audition.v1' || !positive(a.count) || a.count>12 || a.reviewRequired!==true ||
      !Array.isArray(a.candidates) || a.candidates.length!==a.count) return null;
  if (a.phaseCount!==undefined ? !positive(a.phaseCount) || a.phaseCount<2 || a.phaseCount>8 ||
      a.phaseCount*a.count>24 || a.intent!==undefined || !digest(a.phasesSha256) : a.phasesSha256!==undefined) return null;
  const seen=new Set();
  let last=-1;
  for (const r of a.candidates) {
    if (!positive(r?.index) || r.index>a.count || seen.has(r.index) || !digest(r.sha256) ||
        !states.includes(r.status) || r.eligible!==['measured','passed'].includes(r.status) ||
        r.score!==null && !within(r.score,0,100) || !count(r.issueCount) || r.eligible!==!r.issueCount ||
        !Array.isArray(r.issues) || r.issues.length!==Math.min(r.issueCount,3) ||
        r.issues.some(v=>typeof v?.action!=='string') ||
        r.eligible && Object.values(r.checks||{}).some(status=>!['passed','measured'].includes(status)) ||
        r.ref!=null && !refRun(r.ref)) return null;
    if (a.intent!==undefined && !cueEvidence(a.intent,r) || a.intent===undefined && r.intent!==undefined) return null;
    if (!phasesValid(r,a.phaseCount) || footfalls(r.metrics,0,r.frames)===false || !trialSole(r,0,r.frames,r.joints)) return null;
    const tier=['passed','measured','inconclusive','failed'].indexOf(r.status)*4+
      Math.max(0,cueTier(r));
    if (tier<last && !differs.includes('order')) return null;
    last=tier;
    seen.add(r.index);
  }
  const hits=a.candidates.filter(r=>r.eligible);
  if (hits.length && hits[0]!==a.candidates[0] && !differs.includes('order')) return null;
  const status=hits.some(r=>r.status==='passed') && differs.includes('order')?'passed':hits[0]?.status==='passed'?'passed':hits.length || a.candidates.some(r=>r.status==='inconclusive')?'inconclusive':'failed';
  const pick=hits.find(r=>cueStates[cueTier(r)]!=='conflict');
  return status===a.status && hits.length===a.eligibleCount && (differs.some(k=>['order','recommendation'].includes(k)) ?
    a.recommendedIndex===null || hits.some(r=>r.index===a.recommendedIndex) : (pick?.index??null)===a.recommendedIndex)?a:null;
}
