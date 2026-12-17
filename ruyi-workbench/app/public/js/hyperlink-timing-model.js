import { count, positive, digest, refRun, frameRange } from './hyperlink-model.js';

const knownRig={somaskel77:77,somaskel30:30,smplx22:22};
const between=(n,lo,hi)=>Number.isFinite(n) && n>=lo && n<=hi;
const scalar=n=>Number.isFinite(n) && n>=0;
const exactly=(o,keys)=>!!o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const signedRateTolerance=1e-8;

export const revertedTime=item=>item?.delivery==='time_map_reverted' || item?.timeMap?.status==='reverted';

export function timingSource(s) {
  return !!s && !revertedTime(s) && refRun(s.ref)===s.run && !!s.run && digest(s.sha256) && s.fps===30 &&
    Object.hasOwn(knownRig,s.skeleton) && knownRig[s.skeleton]===s.joints &&
    ['generated','native_skeleton','retargeted'].includes(s.fidelity) &&
    ['kimodo_generate','motion_compose','motion_loop'].includes(s.operation) &&
    positive(s.frames) && s.frames>=30 && s.frames<=900;
}

// Each horizontal coordinate is an output frame. The vertical coordinate
// is the source frame to read. Pin both endpoints at 1x and interpolate
// the interior using weighted harmonic tangents, as in the motion solver.
export function timeCurve(spec,frames) {
  if (!exactly(spec,['startFrame','endFrame','keys']) || !positive(frames) || frames>3600 ||
      !frameRange(spec.startFrame,spec.endFrame,frames) || spec.endFrame-spec.startFrame<5) return {error:'mapWindow'};
  const {startFrame:a,endFrame,keys}=spec,b=endFrame-1;
  if (!Array.isArray(keys) || !keys.length || keys.length>16) return {error:'mapCount'};
  const points=[{frame:a,sourceFrame:a}];
  for (const [i,k] of keys.entries()) {
    if (!exactly(k,['frame','sourceFrame']) || !count(k.frame) || !Number.isFinite(k.sourceFrame) ||
        k.frame<=a || k.frame>=b || k.sourceFrame<=a || k.sourceFrame>=b) return {error:'mapBounds',i};
    const last=points.at(-1);
    if (k.frame<=last.frame || k.sourceFrame<last.sourceFrame) return {error:'mapOrder',i};
    points.push({frame:k.frame,sourceFrame:k.sourceFrame});
  }
  if (!keys.some(k=>k.frame!==k.sourceFrame)) return {error:'mapUnchanged'};
  points.push({frame:b,sourceFrame:b});
  const widths=[],rates=[],tangents=[1];
  for (const [i,p] of points.slice(1).entries()) {
    const width=p.frame-points[i].frame;
    widths.push(width);
    rates.push((p.sourceFrame-points[i].sourceFrame)/width);
    if (!i) continue;
    const left=rates[i-1],right=rates[i],w1=2*width+widths[i-1],w2=width+2*widths[i-1];
    tangents.push(left && right?(w1+w2)/(w1/left+w2/right):0);
  }
  tangents.push(1);
  let minRate=Math.min(...tangents),maxRate=Math.max(...tangents),maxShiftFrames=0;
  const samples=[],holds=new Set();
  for (const [i,width] of widths.entries()) {
    const m=tangents[i],n=tangents[i+1],c=3*rates[i]-2*m-n,d=m+n-2*rates[i];
    // The vertex of the quadratic derivative can be between two samples.
    const turn=d?-c/(3*d):0;
    if (turn>0 && turn<1) {
      const rate=m+turn*(2*c+turn*3*d);
      minRate=Math.min(minRate,rate);
      maxRate=Math.max(maxRate,rate);
    }
    for (let j=0;j<width;j++) {
      const x=j/width, mapped=points[i].sourceFrame+width*x*(m+x*(c+x*d));
      const source=Math.abs(mapped-Math.round(mapped))<1e-10?Math.round(mapped):mapped;
      const frame=points[i].frame+j;
      if (samples.at(-1)===source) { holds.add(frame);holds.add(frame-1); }
      samples.push(source);
      maxShiftFrames=Math.max(maxShiftFrames,Math.abs(source-frame));
    }
  }
  if (samples.at(-1)===b) { holds.add(b-1);holds.add(b); }
  samples.push(b);
  if (!maxShiftFrames) return {error:'mapUnchanged'};
  if (minRate < -signedRateTolerance || maxRate>2+signedRateTolerance) return {error:'mapRate',minRate,maxRate};
  return {minRate:Math.max(0,minRate),maxRate:Math.min(2,maxRate),holdFrames:holds.size,maxShiftFrames,samples};
}

export function stopPhase(seq) {
  if (!seq || !positive(seq.frames) || seq.frames>600 || !Array.isArray(seq.phases)) return null;
  const stops=seq.phases.filter(p=>p?.activity==='stop');
  const p=stops[0];
  return stops.length===1 && positive(p.index) && frameRange(p.startFrame,p.endFrame,seq.frames-1) &&
    p.endFrame-p.startFrame<240?p:null;
}

function authorized(seq,v) {
  const stop=stopPhase(seq);
  return !!stop && exactly(v,['startFrame','endFrame','maxRootOffsetMetres']) &&
    frameRange(v.startFrame,v.endFrame,seq.frames) && v.startFrame<=stop.startFrame && v.endFrame>stop.endFrame &&
    v.endFrame-v.startFrame>=5 && v.endFrame-v.startFrame<=240 && scalar(v.maxRootOffsetMetres) &&
    v.maxRootOffsetMetres>0 && v.maxRootOffsetMetres<=1;
}

export function timingRequest(base,source,seq,v) {
  const frames=seq?.frames??Math.floor(base?.seconds*30+1e-8);
  if (!base || !timingSource(source) || source.frames!==frames || base.refs?.length!==1 ||
      base.refs[0]!==source.ref || base.skeleton && base.skeleton!==source.skeleton ||
      !!base.phases!==!!seq || base.referenceRef || base.query || base.patch || base.timeMap || base.suggestTimeMap ||
      base.lockFeet || base.rootPath && base.pathToleranceMetres===undefined && !base.criteria?.trajectoryXZ)
    return {error:'mapSource'};
  const groundMetres=v?.groundMetres??base.groundMetres;
  if (!between(groundMetres,-10000,10000) || base.groundMetres!==undefined && groundMetres!==base.groundMetres)
    return {error:'mapGround'};
  const budget={generations:0,candidates:0,repairs:0,reviews:0,auditions:1,frameSteps:0};
  const brief={...base,groundMetres,budget,skeleton:source.skeleton,samples:1};
  if (v.mode==='suggest') {
    if (!stopPhase(seq)) return {error:'mapStop'};
    const auth={startFrame:v.startFrame,endFrame:v.endFrame,maxRootOffsetMetres:v.maxRootOffsetMetres};
    if (!authorized(seq,auth)) return {error:'mapAuth'};
    brief.suggestTimeMap=auth;
  } else if (v.mode==='keys') {
    const map={startFrame:v.startFrame,endFrame:v.endFrame,keys:v.keys};
    const curve=timeCurve(map,frames);
    if (curve.error) return curve;
    brief.timeMap=map;
    budget.repairs=1;
  } else return {error:'mapInvalid'};
  if (new TextEncoder().encode(JSON.stringify(brief)).length>60*1024) return {error:'seqTooLarge'};
  return {brief};
}

export const timeReasons=['unsupported_source','window_outside_motion','budget_exceeded','already_supported',
  'insufficient_braking','missing_support','insufficient_room','other_conflict','offset_limit','guard_rejected',
  'no_progress','constraints_unmet'];
export const mapMetrics=['maxRootStepMetres','maxRootAcceleration','maxHorizontalAcceleration','peakRotationDegrees',
  'maxContactStepMetres','maxContactDriftMetres','maxContactPathMetres','maxPenetrationMetres'];

export function timeSuggestion(v,seq,source) {
  const stop=stopPhase(seq),auth=v?.authorization;
  if (!stop || !authorized(seq,auth) || v.phaseIndex!==stop.index || !digest(v.sourceSha256) ||
      !digest(source?.sha256) || source.sha256!==v.sourceSha256 ||
      v.sourceRef!==undefined && (!refRun(v.sourceRef) || v.sourceRef!==source.ref) ||
      v.schema!=='ruyi.motion.time-map-suggestion.v1' || v.reviewRequired!==true || v.advisoryOnly!==true ||
      !count(v.trialCount) || v.trialCount>6) return false;
  if (v.status==='unavailable') {
    const attempted=['guard_rejected','offset_limit','no_progress','constraints_unmet'].includes(v.reason);
    return timeReasons.includes(v.reason) && v.rechecked===(v.reason==='constraints_unmet') &&
      !!v.trialCount===attempted && v.timeMap===undefined && v.after===undefined && v.before===undefined;
  }
  const {before,after,timeMap:map}=v;
  if (v.status!=='proposed' || v.reason!=='improved_stop' || v.rechecked!==true || !v.trialCount ||
      !['passed','measured'].includes(v.trialStatus) || !['supported','weak'].includes(v.phaseIntentStatus) ||
      v.phaseGestureStatus!==undefined && !['supported','weak'].includes(v.phaseGestureStatus) ||
      !between(v.maxRootOffsetMetres,0,auth.maxRootOffsetMetres) ||
      !['conflict','weak'].includes(before?.status) || !between(before.score,0,100) ||
      !between(before.brakingFraction,.5,1) || !scalar(before.endSpeedMetresPerSecond) || before.endSpeedMetresPerSecond<.3 ||
      after?.status!=='supported' || !between(after.score,Math.max(70,before.score+10),100) ||
      !between(after.brakingFraction,before.brakingFraction,1) ||
      !between(after.endSpeedMetresPerSecond,0,before.endSpeedMetresPerSecond*.8) ||
      map?.startFrame!==auth.startFrame || map.endFrame!==auth.endFrame || v.holdFrames!==6 ||
      !between(v.holdSourceFrame,stop.endFrame-8,stop.endFrame+4) || v.holdSourceFrame%1!==.5 ||
      timeCurve(map,seq.frames).holdFrames!==v.holdFrames) return false;
  return [stop.endFrame-4,stop.endFrame+1].every(frame=>
    map.keys.some(k=>k.frame===frame && k.sourceFrame===v.holdSourceFrame));
}

export function timeEvidence(v,frames) {
  if (!v || !positive(frames) || frames>3600 || v.schema!=='ruyi.motion.time-map.v1' ||
      v.interpolation!=='monotone_cubic' || !frameRange(v.startFrame,v.endFrame,frames) || v.endFrame-v.startFrame<5 ||
      !frameRange(v.guardStartFrame,v.guardEndFrame,frames) ||
      v.guardStartFrame<Math.max(0,v.startFrame-1) || v.guardEndFrame>v.endFrame+1 ||
      !between(v.minRate,0,1) || !between(v.maxRate,1,2) ||
      !count(v.holdFrames) || v.holdFrames>v.endFrame-v.startFrame ||
      !between(v.maxShiftFrames,0,v.endFrame-v.startFrame) || !between(v.maxRootOffsetMetres,0,1e6) ||
      !count(v.lostSupportFrames) || v.lostSupportFrames>frames || !count(v.lostSupportRuns) || v.lostSupportRuns>4*frames ||
      !Array.isArray(v.regressions) || !['applied','reverted'].includes(v.status) ||
      !['accepted','regression','no_change','missing_evidence'].includes(v.reason)) return false;
  const n=v.guardEndFrame-v.guardStartFrame;
  let missing=false;
  for (const s of [v.before,v.trial]) {
    if (!['estimated','sparse','no_support','unavailable'].includes(s?.contactStatus) ||
        !count(s.contactPairs) || s.contactPairs>=n || !count(s.doubleSupportFrames) || s.doubleSupportFrames>n ||
        !mapMetrics.every(k=>!s.contactPairs && k.startsWith('maxContact')?s[k]===null:
          between(s[k],0,k==='peakRotationDegrees'?180.0001:1e8))) return false;
    missing||=s.contactStatus!=='estimated' || !s.contactPairs;
  }
  const regressions=mapMetrics.filter(k=>v.before[k]!==null && v.trial[k]!==null && v.trial[k]>v.before[k]+1e-6);
  for (const k of ['lostSupportFrames','lostSupportRuns']) if (v[k]) regressions.push(k);
  return regressions.length===v.regressions.length && regressions.every(k=>v.regressions.includes(k)) &&
    (v.status==='applied')===(v.reason==='accepted') && (v.reason==='regression')===!!regressions.length &&
    (!missing || ['missing_evidence','regression'].includes(v.reason));
}

export function timingReceipt(data,request) {
  const advice=data.timeMapSuggestion, outcome=data.timeMap;
  if (advice===undefined && outcome===undefined) return true;
  if (advice!==undefined && outcome!==undefined || data.items!==undefined || data.patch!==undefined) return false;
  const v=advice??outcome;
  if (!refRun(v?.sourceRef) || !digest(v.sourceSha256) || !Array.isArray(data.matches)) return false;
  const source=data.matches.find(m=>m?.ref===v.sourceRef);
  if (source && (source.sha256!==v.sourceSha256 || source.frames!==data.estimate?.frames || source.fps!==30)) return false;
  if (request && (request.refs?.length!==1 || request.refs[0]!==v.sourceRef)) return false;
  if (advice!==undefined) {
    const a=data.audition;
    if (!data.sequence || a?.measuredRef!==v.sourceRef || a.measuredSha256!==v.sourceSha256 ||
        data.stage!=='stop' || !data.reasons?.includes(v.status==='proposed'?'timing_suggested':'timing_unavailable') ||
        request && (!request.suggestTimeMap || !Object.keys(request.suggestTimeMap).every(k=>
          request.suggestTimeMap[k]===v.authorization?.[k]))) return false;
    return timeSuggestion(v,data.sequence,{ref:v.sourceRef,sha256:v.sourceSha256});
  }
  return !!refRun(v.ref) && v.ref!==v.sourceRef &&
    (v.status!=='reverted' || data.stage==='stop' && data.reasons?.includes('time_map_reverted')) &&
    (!request || request.timeMap?.startFrame===v.startFrame &&
    request.timeMap?.endFrame===v.endFrame) && timeEvidence(v,data.estimate?.frames);
}
