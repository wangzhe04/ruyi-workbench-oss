// A batch moves each motion as one rigid clip. Every point is tied to the
// original source frame and cue boundary, independent of display rounding.
import { count, positive, digest, refRun, timedLayer, cuePlacement } from './hyperlink-model.js';

const maxMs=86400000;
const layerNumber=n=>count(n) && n<48;
const signed=(n,limit)=>Number.isSafeInteger(n) && Math.abs(n)<=limit;
const time=n=>count(n) && n<=maxMs;
const pointKey=a=>a.motionIndex+'/'+a.sourceFrame;
const validPoint=a=>layerNumber(a?.motionIndex) && count(a.sourceFrame) && count(a.cueIndex) &&
  ['start','end'].includes(a.edge) && signed(a.offsetMs,60000);

export function measurePoints(layer,lanes,anchors) {
  if (!timedLayer(layer) || !Array.isArray(lanes) || !Array.isArray(anchors) ||
      anchors.length<1 || anchors.length>24) return null;
  const points=new Map(), groups=new Map();
  for (const a of anchors) {
    if (!validPoint(a) || points.has(pointKey(a)) || layer.index===a.motionIndex) return null;
    const motion=lanes.find(m=>m?.index===a.motionIndex);
    const cue=layer.cues.find(c=>c.index===a.cueIndex);
    const place=cuePlacement(motion,layer,cue,a.edge);
    if (!place || !refRun(motion.ref) || !digest(motion.sha256) || a.sourceFrame<place.min ||
        a.sourceFrame>place.max || !time(place.atMs)) return null;
    const originalMs=motion.atMs+Math.round(a.sourceFrame*1000/motion.fps)-motion.inMs;
    const deltaMs=place.atMs+a.offsetMs-originalMs;
    points.set(pointKey(a),{a,originalMs,cueMs:place.atMs});
    if (!groups.has(motion.index)) groups.set(motion.index,{motion,deltas:[]});
    groups.get(motion.index).deltas.push(deltaMs);
  }
  // Lower bound only. The service additionally protects manual sync and
  // dependencies and checks the active project before approving a preview.
  let minimumMs=0;
  for (const {motion,deltas} of groups.values()) {
    const lo=Math.min(...deltas),hi=Math.max(...deltas);
    const last=maxMs-motion.outMs+motion.inMs-motion.atMs;
    minimumMs=Math.max(minimumMs,Math.ceil((hi-lo)/2),-motion.atMs-lo,hi-last);
  }
  return {minimumMs,points,groups};
}

// The same compact evidence is available after a save, even when a later
// inspection window no longer contains every layer.
export function anchorEvidenceValid(p) {
  if (p?.mode!=='anchors' || !digest(p.proposalId) || !layerNumber(p.cueLayer) || !refRun(p.cueRef) ||
      !digest(p.cueSha256) || !['cue','chunk','energy'].includes(p.precision) ||
      !count(p.toleranceMs) || p.toleranceMs>1000 || !count(p.maxErrorMs) || p.maxErrorMs>p.toleranceMs ||
      p.total!==0 || p.partial!==false || p.shift!=null ||
      !Array.isArray(p.anchors) || p.anchors.length<2 || p.anchors.length>24 ||
      !Array.isArray(p.shifts) || !p.shifts.length || p.shifts.length>p.anchors.length) return false;
  const seen=new Set(), maxima=new Map();
  for (const a of p.anchors) {
    if (!validPoint(a) || seen.has(pointKey(a)) || a.motionIndex===p.cueLayer ||
        !time(a.frameMs) || !time(a.cueMs) || !signed(a.errorMs,p.toleranceMs) ||
        a.frameMs!==a.cueMs+a.offsetMs+a.errorMs) return false;
    seen.add(pointKey(a));
    maxima.set(a.motionIndex,Math.max(maxima.get(a.motionIndex)||0,Math.abs(a.errorMs)));
  }
  if (maxima.size!==p.shifts.length || Math.max(...maxima.values())!==p.maxErrorMs) return false;
  for (const s of p.shifts) {
    if (!maxima.has(s?.motionIndex) || s.maxErrorMs!==maxima.get(s.motionIndex) ||
        !refRun(s.motionRef) || !digest(s.motionSha256) || !time(s.fromMs) || !time(s.toMs) ||
        s.deltaMs!==s.toMs-s.fromMs) return false;
    maxima.delete(s.motionIndex);
  }
  return true;
}

export function validPointPlan(p,head,layer,lanes,options) {
  if (!anchorEvidenceValid(p) || !positive(head?.revision) || p.revision!==head.revision ||
      p.latestRevision!==head.revision || !Array.isArray(p.items) || p.items.length ||
      !Array.isArray(p.affected) || options?.mode!=='anchors' || p.toleranceMs!==options.toleranceMs ||
      p.cueLayer!==options.cueLayer || p.cueLayer!==layer?.index || p.precision!==layer.precision ||
      p.cueRef!==layer.ref || p.cueSha256!==layer.sha256) return false;
  const measurement=measurePoints(layer,lanes,options.anchors);
  if (!measurement || p.anchors.length!==measurement.points.size) return false;
  const moved=[];
  for (const s of p.shifts) {
    const m=measurement.groups.get(s.motionIndex)?.motion;
    if (!m || s.motionRef!==m.ref || s.motionSha256!==m.sha256 || s.fromMs!==m.atMs ||
        s.toMs+m.outMs-m.inMs>maxMs) return false;
    if (s.deltaMs) moved.push(s.motionIndex);
  }
  if (p.affected.length!==moved.length || moved.some((n,i)=>p.affected[i]!==n)) return false;
  return p.anchors.every(a=>{
    const point=measurement.points.get(pointKey(a));
    const s=p.shifts.find(shift=>shift.motionIndex===a.motionIndex);
    return point && a.cueIndex===point.a.cueIndex && a.edge===point.a.edge && a.offsetMs===point.a.offsetMs &&
      a.cueMs===point.cueMs && a.frameMs===point.originalMs+s.deltaMs;
  });
}
