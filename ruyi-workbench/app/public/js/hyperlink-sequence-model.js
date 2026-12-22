import { soleEvidence } from './hyperlink-model.js';
import { count, positive, digest, refRun, runId } from './hyperlink-core.js';
import { styles, skeletons, briefConstraints, budgetMax, checkedWork, shortlistValid, soleParams } from './hyperlink-brief-model.js';
import { gamePreset, setFrames } from './hyperlink-set-model.js';

export const phaseActivities=['idle','walk','step','run','stop','turn','jump','slide','general','interaction'];
export const gestures=['wave','point','look-up','stop-hand','lower-hand'];
export const sequencePresets={
  game:Object.entries(gamePreset).map(([activity,seconds])=>({activity,seconds})),
  dialogue:[{activity:'idle',seconds:1},{activity:'interaction',seconds:2,gesture:'wave'},
    {activity:'interaction',seconds:2,gesture:'point'},{activity:'idle',seconds:1,gesture:'lower-hand'}],
  free:[{activity:'general',seconds:1},{activity:'general',seconds:1}]
};
const bounded=(n,max)=>count(n) && n<=max;
const validType=a=>phaseActivities.includes(a?.activity) && (a.gesture===undefined || gestures.includes(a.gesture)) &&
  (a.hand===undefined || a.gesture && a.gesture!=='look-up' && ['left','right'].includes(a.hand));
const side=a=>a.gesture && a.gesture!=='look-up'?a.hand??'right':undefined;
export const sampleLimit=n=>Math.min(8,Math.floor(24/n));

export function sequenceLayout(rows) {
  if (!Array.isArray(rows) || rows.length<2 || rows.length>8) return null;
  let frames=0;
  const phases=[];
  for (const [i,a] of rows.entries()) {
    if (!validType(a) || !Number.isFinite(a.seconds) || a.seconds<1 || a.seconds>10) return null;
    const startFrame=frames;
    frames+=setFrames(a.seconds);
    phases.push({index:i+1,startFrame,endFrame:frames,activity:a.activity,gesture:a.gesture,hand:side(a)});
  }
  return {frames,phases};
}

// A phase references the absolute clock of a whole take. Moving a row does
// not retime targets, checks or authored windows to a different part of it.
function phaseParams(row,span,frames) {
  const fields=soleParams(briefConstraints(row.json??'',frames/30),row.soleMm);
  if (!fields || Object.keys(fields).some(k=>!['criteria','limits','scene','space','targets'].includes(k))) return null;
  const inside=frame=>count(frame) && frame>=span.startFrame && frame<span.endFrame;
  const c=fields.criteria||{};
  for (const item of [...(fields.scene||[]),...(fields.space||[]),c.grip,c.carriedBox].filter(Boolean)) {
    if (item.startFrame!==undefined && !inside(item.startFrame) ||
        item.endFrame!==undefined && !inside(item.endFrame-1)) return null;
  }
  for (const item of [...(fields.targets||[]),...(c.trajectoryXZ?.points||[])]) if (!inside(item.frame)) return null;
  for (const name of ['speedMin','speedMax','stepsMin','stepsMax']) {
    const value=row[name];
    if (value===undefined) continue;
    if (name.startsWith('steps') ? !bounded(value,9600) : !Number.isFinite(value) || value<0 || value>1000) return null;
    if (c[name]!==undefined && c[name]!==value) return null;
    c[name]=value;
  }
  if (row.activity==='step') {
    if ([c.stepsMin,c.stepsMax].some(n=>n!==undefined && n!==1)) return null;
    c.stepsMin=c.stepsMax=1;
  }
  if (c.speedMin>c.speedMax || c.stepsMin>c.stepsMax) return null;
  if (Object.keys(c).length) fields.criteria=c;
  return {activity:row.activity,seconds:row.seconds,...(row.gesture?{gesture:row.gesture}:{}),
    ...(side(row)?{hand:side(row)}:{}),...fields};
}

export function sequenceRequest(v) {
  const layout=sequenceLayout(v?.phases);
  if (!layout) return {error:'seqInvalid'};
  if (layout.frames>900) return {error:'seqDuration'};
  const phases=[];
  for (const [i,row] of v.phases.entries()) {
    const phase=phaseParams(row,layout.phases[i],layout.frames);
    if (!phase) return {error:'seqCondition',phase:i};
    phases.push(phase);
  }
  const {style,skeleton,transition,steps,samples,effort,source,query,caps={},groundMetres}=v;
  const shared=soleParams(briefConstraints(v.wholeJson??'',layout.frames/30),v.soleMm);
  if (!shared || Object.keys(shared).some(k=>!['limits','scene','space','targets','biomechanics','criteria'].includes(k)) ||
      Object.keys(shared.criteria||{}).some(k=>k!=='maxSixPointPenetrationMetres') ||
      [...(shared.space||[]),...(shared.scene||[])].some(r=>r.startFrame>=layout.frames || r.endFrame>layout.frames) ||
      shared.targets?.some(r=>r.frame>=layout.frames) ||
      groundMetres!==undefined && (!Number.isFinite(groundMetres) || Math.abs(groundMetres)>10000)) {
    return {error:'seqWholeCheck'};
  }
  if (groundMetres!==undefined) shared.groundMetres=groundMetres;
  const {wholeStepsMin:min,wholeStepsMax:max}=v;
  if (min!==undefined || max!==undefined) {
    if (min!==undefined && !bounded(min,9600) || max!==undefined && !bounded(max,9600) || min>max)
      return {error:'beatStepsError'};
    shared.criteria={...shared.criteria,...(min!==undefined?{stepsMin:min}:{}),...(max!==undefined?{stepsMax:max}:{})};
  }
  if (!styles.includes(style) || !skeletons.includes(skeleton) || !positive(transition) || transition>29 ||
      !positive(steps) || steps>1000 || !positive(samples) || samples>sampleLimit(phases.length) ||
      typeof query!=='string' || query.length>128 || !['stock','reuse'].includes(effort) || !caps ||
      !Object.keys(caps).every(k=>Object.hasOwn(budgetMax,k) && bounded(caps[k],budgetMax[k]))) {
    return {error:'seqInvalid'};
  }
  if (source && (!refRun(source.ref) || !digest(source.sha256) || source.fps!==30 || source.skeleton!==skeleton ||
      source.frames!==layout.frames || query.trim())) return {error:'seqSourceMismatch'};
  const stock=effort==='stock';
  const budget={generations:1,candidates:samples,auditions:3,repairs:1,reviews:1,...caps};
  budget.frameSteps??=Math.min(budgetMax.frameSteps,layout.frames*budget.candidates*steps);
  if (stock) Object.assign(budget,{generations:0,candidates:0,repairs:0,reviews:0,frameSteps:0});
  const brief={phases,transition,steps,samples,style,skeleton,budget,...shared,
    ...(source?{refs:[source.ref]}:{}),...(query.trim()?{query:query.trim()}:{})};
  if (new TextEncoder().encode(JSON.stringify(brief)).length>60*1024) return {error:'seqTooLarge'};
  return {brief};
}

const states=['passed','measured','inconclusive','failed'];
const signals=['supported','weak','inconclusive','conflict'];
// Continuous walking and one explicit foot transfer have different evidence.
// Keep the discrete count independent of the motion cue (e.g. apex contact).
export const stepScores={single_step:90,subtle_step:55,in_place:45,stance_unsteady:35,step_count:0,
  apex_contact:0,two_foot_takeoff:0,sliding_foot:0,ground_conflict:0,missing_evidence:null,support_uncertain:null,step_window:null};
const stepDetails=['stepFoot','takeoffFrame','landingFrame','swingLiftMetres','swingTravelMetres','stanceDriftMetres'];
export function stepEvidence(p,report,total,raw=false) {
  if (!p || !report || raw && (!report.metrics || !report.checks)) return false;
  const evidence=raw?report.intent?.signals:report.step;
  const reason=raw?report.intent?.reasons?.[0]:evidence?.reason;
  if (!evidence || typeof reason!=='string' || !Object.hasOwn(stepScores,reason)) return false;
  const {startFrame:lo,endFrame:hi}=p,score=stepScores[reason];
  const status=score===null?'inconclusive':score===0?'conflict':score<70?'weak':'supported';
  const {steps:n,stepFrames:events}=raw?report.metrics:report;
  if (raw && (report.intent.reasons.length!==1 || report.intent.score!==score ||
      !report.checks.criteria || hi>total && reason!=='missing_evidence')) return false;
  if ((raw?report.intent.status:report.intent)!==status || report.status==='measured' ||
      n!==1 && (raw?report.checks.criteria:report.status)==='passed') return false;
  if (!['single_step','subtle_step','in_place','stance_unsteady','sliding_foot'].includes(reason)) {
    return stepDetails.every(k=>evidence[k]===(raw?null:undefined)) &&
      (reason!=='step_count' || bounded(n,hi-lo) && n!==1) && (reason!=='two_foot_takeoff' || n===1) &&
      (reason!=='apex_contact' || n>1);
  }
  const {stepFoot,takeoffFrame:a,landingFrame:b,swingLiftMetres:lift,swingTravelMetres:travel}=evidence;
  return (!raw || evidence.supportStatus==='estimated') && ['left','right'].includes(stepFoot) &&
    n===1 && events?.length===1 && events[0]===b && count(a) && count(b) && a>=lo+2 && b>=a+2 && b<=hi-2 &&
    stepDetails.slice(3).every(k=>Number.isFinite(evidence[k]) && evidence[k]>=0 && evidence[k]<=1e6) &&
    (reason!=='single_step' || b-a>=3 && lift>0 && travel>0);
}

function phaseSteps(requested,report,total) {
  const {startFrame:lo,endFrame:hi}=requested;
  const {steps:n,stepFrames:events}=report;
  if (n!==undefined || events!==undefined) {
    if (!Array.isArray(events) || n!==null && !bounded(n,hi-lo) || events.length!==Math.min(n??0,12) ||
        !events.every((f,i)=>count(f) && f>=Math.max(2,lo) && f<Math.min(total-1,hi) && (!i || f>events[i-1]))) return false;
  }
  return requested.activity==='step'?stepEvidence(requested,report,total):report.step===undefined;
}

function consistentReport(data) {
  const {sequence:seq,phaseBlockers,estimate,audition:a}=data;
  if (estimate.reviewsNeeded!==undefined && estimate.reviewsNeeded!==Math.ceil(seq.frames/240)) return false;
  if (data.stage==='ready' && (seq.frames>240 ? !data.coverage?.full :
      !refRun(data.preview?.ref) || !data.preview.full || data.preview.startFrame!==0 || data.preview.endFrame!==seq.frames)) return false;
  if (phaseBlockers!==undefined) {
    if (data.stage!=='blocked' || !Array.isArray(phaseBlockers) || phaseBlockers.length>seq.phases.length) return false;
    const seen=new Set();
    for (const p of phaseBlockers) {
      if (!positive(p?.index) || p.index>seq.phases.length || seen.has(p.index) ||
          !Array.isArray(p.reasons) || !p.reasons.length || p.reasons.some(reason=>!data.reasons.includes(reason))) return false;
      seen.add(p.index);
    }
  }
  if (a===undefined) return !['ready','review','compare'].includes(data.stage);
  if (!runId(a?.run) || !refRun(a.measuredRef) || !Array.isArray(a.phases) || a.phases.length!==seq.phases.length ||
      a.measuredSha256!==undefined && !digest(a.measuredSha256) ||
      a.measuredCandidate!==undefined && (!positive(a.measuredCandidate) || a.measuredCandidate>8) ||
      data.candidate!==undefined && data.candidate!==a.measuredRef) return false;
  const known=data.matches.find(m=>m.ref===a.measuredRef);
  if (known && (a.measuredSha256 && known.sha256!==a.measuredSha256 ||
      a.measuredCandidate && known.candidate!==a.measuredCandidate)) return false;
  return a.phases.every((p,i)=>{
    const requested=seq.phases[i];
    if (p?.index!==requested.index || !states.includes(p.status) || !phaseSteps(requested,p,seq.frames) ||
        p.footClearance!==undefined && (!soleEvidence(p.footClearance,requested.startFrame,requested.endFrame) ||
          p.footClearance.groundMetres===null || p.footClearance.status==='unavailable' && ['passed','measured'].includes(p.status)) ||
        (requested.gesture?!signals.includes(p.gesture):p.gesture!==undefined) ||
        (['general','interaction'].includes(requested.activity)?p.intent!==undefined:!signals.includes(p.intent))) return false;
    const conflict=p.intent==='conflict' || p.gesture==='conflict' || ['failed','inconclusive'].includes(p.status);
    return !conflict || !['ready','review'].includes(data.stage);
  });
}

export function measuredSource(data) {
  const a=data.audition;
  if (!a) return null;
  const known=data.matches.find(m=>m.ref===a.measuredRef);
  if (known) return known;
  if (!a.measuredSha256) return null;
  return {ref:a.measuredRef,sha256:a.measuredSha256,candidate:a.measuredCandidate,frames:data.sequence.frames,fps:30};
}

// Lookup and new proposals share the same identity and accounting checks.
// A valid single clip, an arbitrary set, or a changed phase can never stand
// in for a previously inspected sequence.
export function checkedSequence(data,request,source) {
  const seq=data?.sequence;
  const ask=request?.id===undefined?sequenceLayout(request?.phases):null;
  if (!seq || !request || (!ask && !digest(request.id)) || data.items!==undefined || data.reference!==undefined ||
      ask && (source?request.refs?.length!==1 || request.refs[0]!==source.ref:request.refs!==undefined) ||
      (!ask ? request.id!==data.briefId:ask.frames!==seq.frames || request.transition!==seq.transition) ||
      !checkedWork(data,ask?request:null,900) || data.estimate.frames!==seq.frames ||
      !positive(seq.transition) || seq.transition>29 || !Array.isArray(seq.phases) ||
      seq.phases.length<2 || seq.phases.length>8 || ask && ask.phases.length!==seq.phases.length ||
      data.estimate.candidates>sampleLimit(seq.phases.length) || data.matches.length>Math.min(12,Math.floor(24/seq.phases.length)) ||
      !shortlistValid(data.matches,source) || data.matches.some(m=>m.frames!==seq.frames || m.fps!==30)) return false;
  let end=0;
  for (const [i,p] of seq.phases.entries()) {
    if (!validType(p) || p.hand!==side(p) || p.index!==i+1 || p.startFrame!==end || !positive(p.endFrame) ||
        p.endFrame-end<30 || p.endFrame-end>300 || p.reviewRequired!==true ||
        p.customPrompt!==undefined && p.customPrompt!==true ||
        ask && !!p.customPrompt!==(request.phases[i].prompt!==undefined) ||
        ask && ['activity','gesture','hand','startFrame','endFrame'].some(k=>p[k]!==ask.phases[i][k])) return false;
    end=p.endFrame;
  }
  return end===seq.frames && consistentReport(data);
}
