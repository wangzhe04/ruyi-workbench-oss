import { validClip, soleEvidence } from './hyperlink-model.js';
import { count, positive, digest, refRun, runId } from './hyperlink-core.js';
import { timingReceipt, revertedTime, patchReceipt } from './hyperlink-timing-model.js';

export const activities=['general','walk','idle','run','turn','stop','slide','jump','interaction','dance'];
export const cueActivities=['idle','walk','run','turn','stop','jump','slide'];
export const cueKeys={stop:['startSpeedMin','endSpeedMax','brakingMinFraction'],jump:['apexMinMetres'],
  turn:['absTurnMinDegrees'],slide:['sidewaysMinFraction']};
export const cueReasons=['quiet_root','travelling','little_travel','alternating_steps','no_alternation','fast_pace',
  'steady_pace','slowing','still_moving','clear_turn','little_turn','lift_and_land','little_lift',
  'lateral_motion','little_lateral','support_uncertain','weak_cues','missing_evidence'];
export const directionKeys=['forwardMinFraction','forwardMaxFraction'];
export const cueBounds={startSpeedMin:[0,1000],endSpeedMax:[0,1000],brakingMinFraction:[0,1],
  forwardMinFraction:[-1,1],forwardMaxFraction:[-1,1],
  sidewaysMinFraction:[0,1],apexMinMetres:[0,1000],absTurnMinDegrees:[0,36000]};
export const styles=['neutral','restrained','expressive'];
export const purposes=['general','reach','sit','carry','stairs','passage','slide'];
export const skeletons=['somaskel77','somaskel30','smplx22','g1skel34'];
export const budgetMax={generations:3,candidates:12,repairs:3,reviews:4,auditions:8,frameSteps:3600000};
export const defaultBudget={generations:1,candidates:2,repairs:1,reviews:1,auditions:3};
export const efforts=['custom','stock','one'];
const presets={
  stock:{generations:0,candidates:0,repairs:0,reviews:0,auditions:1,frameSteps:0},
  one:{generations:1,candidates:1,repairs:0,reviews:1,auditions:2}
};

// Apply a temporary ceiling to the user's original settings. Switching
// presets must never restore a disabled operation or raise an explicit cap.
export function presetLimits(mode,original) {
  if (!efforts.includes(mode) || !positive(original?.samples) || original.samples>8) return null;
  const budget={};
  for (const [key,max] of Object.entries(budgetMax)) {
    const n=original.budget?.[key], cap=presets[mode]?.[key];
    if (key==='frameSteps' && n===undefined) {
      if (cap!==undefined) budget[key]=cap;
      continue;
    }
    if (!count(n) || n>max) return null;
    budget[key]=cap===undefined?n:Math.min(n,cap);
  }
  return {samples:mode==='custom'?original.samples:1,budget};
}
export const stages=['blocked','audition','generate','repair','review','compare','stop','ready','resume'];
export const reasonCodes=['missing_contact','missing_space','window_outside_motion','box_too_small','contact_conflict',
  'contact_blocked','reach_exceeded','ground_required','insufficient_budget','source_unavailable','pin_source_unavailable','no_match',
  'verify_existing','verify_generated','hard_failure','missing_evidence','retry_blocked','review_required',
  'verify_edit','confirmed_preview','scope_changed','intent_conflict','unsupported_rig',
  'reference_unavailable','skeleton_mismatch','duplicate_reference','angle_domain','route_step_conflict',
  'sequence_requires_local_edit','preview_incomplete','local_edit','timing_suggested','timing_unavailable','time_map_reverted','show_all',
  'versions_unseen','preview_failed','targets_unmet','clearance_unmet','reach_unmet','scene_unmet','space_unmet','biomechanics_unmet','draft_unchecked','models_missing'];
// A check the job that made a take has missed. Shown with the take, never a verdict of the brief.
export const unmetLabels={targets_unmet:'targetsUnmet',clearance_unmet:'clearanceUnmet',reach_unmet:'reachUnmet',scene_unmet:'sceneUnmet',space_unmet:'spaceUnmet',biomechanics_unmet:'bodyUnmet',draft_unchecked:'draftUnchecked'};

const exact=(entry,allowed)=>entry && typeof entry==='object' && !Array.isArray(entry) &&
  Object.keys(entry).every(k=>allowed.includes(k));
const limbs=['left-hand','right-hand','left-foot','right-foot'];
const body=['body','head','torso','left-arm','right-arm','left-leg','right-leg'];
const within=(v,min,max)=>Number.isFinite(v) && v>=min && v<=max;
const vector=v=>Array.isArray(v) && v.length===3 && v.every(n=>within(n,-10000,10000));
const numeric=(o,keys)=>keys.every(k=>o[k]===undefined || Number.isFinite(o[k]));
const geometry=['joint','mode','boxMin','boxMax','position','radiusMetres','toleranceMetres','startFrame','endFrame'];
function geometryInput(c,space) {
  if (!exact(c,geometry) || !numeric(c,['radiusMetres','toleranceMetres']) ||
      !['startFrame','endFrame'].every(k=>c[k]===undefined || count(c[k])) ||
      ![...limbs,'pelvis',...(space?body:[])].includes(c.joint) ||
      !(space?['avoid','inside','reach']:['avoid','contact']).includes(c.mode)) return false;
  if ((c.endFrame??9600)<=(c.startFrame??0) || (c.endFrame??9600)>9600 ||
      !within(c.toleranceMetres??0,0,.25)) return false;
  if (space) {
    if (c.mode==='reach' ? !limbs.includes(c.joint) || c.radiusMetres!==undefined :
        !within(c.radiusMetres,0,.5) || !c.radiusMetres) return false;
  } else if (!within(c.radiusMetres??0,0,.25)) return false;
  const point=['contact','reach'].includes(c.mode) && !c.radiusMetres && vector(c.position) &&
    c.boxMin===undefined && c.boxMax===undefined;
  return point || (c.position===undefined && vector(c.boxMin) && vector(c.boxMax) && c.boxMin.every((n,i)=>n<c.boxMax[i]));
}

const quality={maxRootStepMetres:10,peakRotationDegrees:180,maxContactStepMetres:5,maxContactDriftMetres:20,
  maxContactPathMetres:1000,maxPenetrationMetres:10,maxRootAcceleration:10000,peakAngularSpeedDegrees:5400};
const bounds={minDegrees:[-180,180],maxDegrees:[-180,180],maxSpeedDegreesPerSecond:[0,43200],maxChangeDegreesPerFrame:[0,180]};
const both=names=>['left','right'].flatMap(side=>names.map(name=>side+name));
const bones=['lowerSpine','middleSpine','upperSpine','neck',...both(['UpperArm','Forearm','Wrist','Thigh','Shin','Ankle'])];
export const angleMetrics=[...both(['ElbowFlexion','KneeFlexion']),'trunkLean','pelvisTilt','shoulderTilt','shoulderPelvisYaw',
  ...bones.flatMap(name=>[name+'Swing',name+'Twist'])];
const criteriaBounds={
  ...cueBounds,
  maxSixPointPenetrationMetres:[0,10],
  stepsMin:[0,9600],stepsMax:[0,9600],
  framesMin:[3,9600],framesMax:[3,9600],speedMin:[0,1000],speedMax:[0,1000],
  turnMinDegrees:[-36000,36000],turnMaxDegrees:[-36000,36000],pathMinMetres:[0,10000],pathMaxMetres:[0,10000],
  displacementMinMetres:[0,10000],displacementMaxMetres:[0,10000],riseMinMetres:[-1000,1000],riseMaxMetres:[-1000,1000],
  maxLoopRootGapMetres:[0,100],maxLoopFootGapMetres:[0,100],maxLoopVelocityGap:[0,1000],
  maxLoopRotationDegrees:[0,180],maxLoopContactMismatch:[0,4]
};
const span=r=>[r.startFrame,r.endFrame].every(n=>n===undefined || count(n)) &&
  (r.startFrame??0)<(r.endFrame??9600) && (r.endFrame??9600)<=9600;
function carriedBox(r) {
  return exact(r,['anchor','sizeMetres','offsetMetres','obstacles','toleranceMetres','startFrame','endFrame']) &&
    ['both-hands','left-hand','right-hand'].includes(r.anchor) && span(r) &&
    vector(r.sizeMetres) && r.sizeMetres.every(n=>n>0 && n<=10) &&
    (r.offsetMetres===undefined || vector(r.offsetMetres) && r.offsetMetres.every(n=>Math.abs(n)<=10)) &&
    (r.toleranceMetres===undefined || within(r.toleranceMetres,0,.25)) &&
    Array.isArray(r.obstacles) && r.obstacles.length>=1 && r.obstacles.length<=24 &&
    r.obstacles.every(b=>exact(b,['boxMin','boxMax']) && vector(b.boxMin) && vector(b.boxMax) &&
      b.boxMin.every((n,i)=>n<b.boxMax[i]));
}
export const routeModes=['off','guide','keys','linear'];
function pathPoints(points,frames,min) {
  return positive(frames) && Array.isArray(points) && points.length>=min && points.length<=64 &&
    points.every((p,i)=>exact(p,['frame','x','z']) && count(p.frame) && p.frame<frames &&
      (!i || p.frame>points[i-1].frame) && within(p.x,-10000,10000) && within(p.z,-10000,10000));
}
const samePath=(a,b)=>a.length===b.length && a.every((p,i)=>
  p.x===b[i].x && p.z===b[i].z && p.frame===b[i].frame);

export function routeSettings(input,seconds,advanced={}) {
  if (!input || !routeModes.includes(input.mode) || !within(seconds,1,10)) return null;
  if (input.mode==='off') return {};
  const n=Math.floor(seconds*30+1e-8), rootPath=[{frame:0,x:input.fromX,z:input.fromZ}];
  if (input.viaX!==undefined || input.viaZ!==undefined) {
    rootPath.push({frame:Math.floor((n-1)/2),x:input.viaX,z:input.viaZ});
  }
  rootPath.push({frame:n-1,x:input.toX,z:input.toZ});
  const existing=advanced.criteria?.trajectoryXZ;
  const previous=advanced.rootPath||existing?.points;
  if (!pathPoints(rootPath,n,2) || previous && !samePath(previous,rootPath)) return null;
  const otherLimit=advanced.pathToleranceMetres??existing?.toleranceMetres;
  if (input.mode==='guide') return otherLimit===undefined?{rootPath}:null;
  if (!within(input.toleranceCm,0,100000)) return null;
  const tolerance=input.toleranceCm/100;
  if (otherLimit!==undefined && (otherLimit!==tolerance ||
      (advanced.pathMode??existing?.mode??'keys')!==input.mode)) return null;
  return {rootPath,pathToleranceMetres:tolerance,pathMode:input.mode};
}

function validCriteria(c,loopMode,frames) {
  if (!exact(c,['grip','carriedBox','trajectoryXZ',...Object.keys(criteriaBounds)]) || !Object.keys(c).length) return false;
  for (const [key,val] of Object.entries(c)) {
    if (key==='trajectoryXZ') {
      if (!exact(val,['mode','points','toleranceMetres']) || !['keys','linear'].includes(val.mode) ||
          !within(val.toleranceMetres,0,1000) || !pathPoints(val.points,frames,1)) return false;
    } else if (key==='carriedBox') {
      if (!carriedBox(val)) return false;
    } else if (key==='grip') {
      if (!exact(val,['distanceMetres','toleranceMetres','startFrame','endFrame']) ||
          !within(val.distanceMetres,0,5) || !within(val.toleranceMetres,0,1) || !span(val)) return false;
    } else if (!within(val,...criteriaBounds[key]) ||
        (key.startsWith('frames') || key.startsWith('steps') || key==='maxLoopContactMismatch') && !count(val) ||
        key.startsWith('maxLoop') && !loopMode || key.includes('Min') && val>c[key.replace('Min','Max')]) return false;
  }
  return true;
}

function motionInputs(o,seconds,loopMode) {
  const frames=Math.floor(seconds*30+1e-8);
  if (o.criteria!==undefined && !validCriteria(o.criteria,loopMode,frames)) return false;
  if (o.targets!==undefined) {
    if (!Array.isArray(o.targets) || !o.targets.length || o.targets.length>32 || !o.targets.every(t=>
        exact(t,['joint','frame','position','toleranceMetres','falloffFrames']) && limbs.includes(t.joint) &&
        vector(t.position) && count(t.frame) && t.frame<9600 &&
        (t.toleranceMetres===undefined || within(t.toleranceMetres,0,10)) &&
        (t.falloffFrames===undefined || positive(t.falloffFrames) && t.falloffFrames<=120)) ||
        new Set(o.targets.map(t=>t.joint+'/'+t.frame)).size!==o.targets.length) return false;
  }
  if (o.fixedReach!==undefined && (!Array.isArray(o.fixedReach) || !o.fixedReach.length || o.fixedReach.length>12 ||
      !o.fixedReach.every(r=>exact(r,['joint','anchor','maxMetres','startFrame','endFrame']) && limbs.includes(r.joint) &&
        vector(r.anchor) && within(r.maxMetres,0,10) && span(r)))) return false;
  const {rootPath,pathToleranceMetres:t,pathMode,criteria}=o;
  if (rootPath===undefined) return t===undefined && pathMode===undefined;
  if (!pathPoints(rootPath,frames,2) || t!==undefined && !within(t,0,1000) ||
      pathMode!==undefined && (t===undefined || !['keys','linear'].includes(pathMode))) return false;
  const check=criteria?.trajectoryXZ;
  return !check || samePath(rootPath,check.points) &&
    (t===undefined || check.toleranceMetres===t && check.mode===(pathMode??'keys'));
}

export function briefConstraints(input,seconds=2,loopMode='') {
  if (typeof input!=='string' || input.length>16384) return null;
  if (!input.trim()) return {};
  try {
    const o=JSON.parse(input);
    if (!exact(o,['scene','space','limits','biomechanics','groundMetres','criteria','targets',
        'rootPath','pathMode','pathToleranceMetres','fixedReach']) ||
        !motionInputs(o,seconds,loopMode) ||
        o.groundMetres!==undefined && !within(o.groundMetres,-10000,10000)) return null;
    for (const name of ['scene','space']) {
      if (o[name]===undefined) continue;
      if (!Array.isArray(o[name]) || o[name].length>24 || !o[name].length ||
          !o[name].every(c=>geometryInput(c,name==='space'))) return null;
    }
    if (o.limits!==undefined && (!exact(o.limits,Object.keys(quality)) || !Object.keys(o.limits).length ||
        Object.entries(o.limits).some(([key,val])=>!within(val,0,quality[key])))) return null;
    if (o.biomechanics!==undefined) {
      if (!exact(o.biomechanics,['limits']) || !Array.isArray(o.biomechanics.limits)) return null;
      const list=o.biomechanics.limits;
      const keys=Object.keys(bounds);
      if (!list.length || list.length>24 || !list.every(l=>
          exact(l,['metric','kind','weight',...keys]) && angleMetrics.includes(l.metric) &&
          ['soft','hard'].includes(l.kind) && !(l.minDegrees>l.maxDegrees) &&
          (l.weight===undefined || l.kind==='soft' && within(l.weight,.1,10)) &&
          keys.some(k=>l[k]!==undefined) && keys.every(k=>l[k]===undefined || within(l[k],...bounds[k]))) ||
          new Set(list.map(l=>l.kind+'/'+l.metric)).size!==list.length) return null;
    }
    return o;
  } catch { return null; }
}

export function inventorySource(item) {
  if (!validClip(item) || revertedTime(item) || item.fps!==30 || item.frames<3 || item.frames>3600 ||
      !['generated','native_skeleton','retargeted'].includes(item.fidelity) ||
      !skeletons.includes(item.skeleton) ||
      !Array.isArray(item.checks) || !item.checks.some(c=>c?.name==='artifact_integrity' && c.status==='passed')) return null;
  const {ref,sha256,run,skeleton,candidate,operation,frames,fps,joints,fidelity}=item;
  return {ref,sha256,run,skeleton,candidate,operation,frames,fps,joints,fidelity};
}

export function referenceSource(item) {
  return item?.skeleton==='g1skel34'?null:inventorySource(item);
}

// The simple controls use percentages. Both paths produce the same API units.
// Conflicting advanced values require a choice, never an implicit overwrite.
export function cueConstraints(activity,values,criteria={}) {
  const keys=Object.hasOwn(cueKeys,activity)?cueKeys[activity]:[];
  if (!exact(values,[...keys,...directionKeys])) return null;
  const merged={...criteria};
  for (const [key,value] of Object.entries(values)) {
    const scaled=key.endsWith('Fraction')?value/100:value;
    if (!Number.isFinite(value) || !within(scaled,...cueBounds[key]) ||
        Object.hasOwn(merged,key) && Math.abs(merged[key]-scaled)>1e-10) return null;
    merged[key]=scaled;
  }
  return merged.forwardMinFraction>merged.forwardMaxFraction?null:merged;
}

export function referenceProblem(source,target,skeleton) {
  if (!source) return '';
  if (source.ref===target?.ref || source.sha256===target?.sha256) return 'duplicate_reference';
  if (source.skeleton!==(skeleton||'somaskel77') || target && source.skeleton!==target.skeleton) return 'skeleton_mismatch';
  return '';
}

export function referenceProof(data,source) {
  const ref=data.reference;
  if (!ref) return !source || data.stage==='blocked';
  return !!source && ref.advisoryOnly===true && ref.ref===source.ref &&
    ref.sha256===source.sha256 && ref.frames===source.frames;
}

// Visible controls are in millimetres. An empty control never turns on a
// check, and settings supplied in advanced JSON are not silently replaced.
export function soleParams(extra,mm,ground) {
  if (!extra || ground!==undefined && (!within(ground,-10000,10000) ||
      extra.groundMetres!==undefined && extra.groundMetres!==ground)) return null;
  const values={...extra};
  if (ground!==undefined) values.groundMetres=ground;
  if (mm!==undefined) {
    // Round to 15 significant digits so 2.1 mm becomes 0.0021 exactly as JSON would parse it.
    const limit=Number((mm/1000).toPrecision(15)),other=extra.criteria?.maxSixPointPenetrationMetres;
    if (!within(mm,0,10000) || other!==undefined && other!==limit) return null;
    values.criteria={...extra.criteria,maxSixPointPenetrationMetres:limit};
  }
  return values;
}

export function briefParams(v) {
  const {activity,style,purpose='general',seconds,steps,samples,loopMode,skeleton,query,ref,budget,constrained,lockFeet=false}=v;
  const referenceRef=v.referenceRef;
  if (!activities.includes(activity) || !styles.includes(style) || !Number.isFinite(seconds) || seconds<1 || seconds>10 ||
      !positive(steps) || steps>1000 || !positive(samples) || samples>8 || ![undefined,'','travel','inPlace'].includes(loopMode) ||
      (skeleton && !skeletons.includes(skeleton)) || typeof query!=='string' || query.length>128 ||
      !purposes.includes(purpose) || typeof lockFeet!=='boolean' ||
      referenceRef && (!refRun(referenceRef) || referenceRef===ref || skeleton==='g1skel34') ||
      (ref!=null && !refRun(ref)) || !budget || typeof constrained!=='boolean') return null;
  const limits={};
  for (const [key,max] of Object.entries(budgetMax)) {
    const value=budget[key];
    if (key==='frameSteps' && value===undefined) continue;
    if (!count(value) || value>max) return null;
    limits[key]=value;
  }
  const extra=soleParams(briefConstraints(v.constraints,seconds,loopMode),v.soleMm,v.groundMetres);
  if (!extra) return null;
  if (v.route!==undefined) {
    const route=routeSettings(v.route,seconds,extra);
    if (!route) return null;
    Object.assign(extra,route);
  }
  if (v.cues!==undefined) {
    const criteria=cueConstraints(activity,v.cues,extra.criteria);
    if (!criteria) return null;
    if (Object.keys(criteria).length) extra.criteria=criteria;
  }
  return {activity,style,seconds,steps,samples,budget:limits,...extra,
    ...(purpose!=='general'?{purpose}:{}),...(lockFeet?{lockFeet:true}:{}),
    ...(referenceRef?{referenceRef}:{}),
    ...(skeleton?{skeleton}:{}),...(loopMode?{loopMode}:{}),...(query.trim()?{query:query.trim()}:{}),
    ...(ref?{refs:[ref]}:{}),...(constrained?{constrained:true}:{})};
}

export function shortlistValid(matches,choice,reference) {
  if (!Array.isArray(matches) || matches.length>12) return false;
  const seen=new Set(),hashes=new Set();
  for (const m of matches) {
    if (!refRun(m?.ref) || m.verified!==false || !positive(m.frames) || !positive(m.fps) || !count(m.previews) ||
        !digest(m.sha256) || hashes.has(m.sha256) ||
        m.candidate!==undefined && (!positive(m.candidate) || m.candidate>8) || seen.has(m.ref)) return false;
    if (choice && (m.ref!==choice.ref || m.sha256!==choice.sha256 ||
        (m.candidate??null)!==(choice.candidate??null) || m.frames!==choice.frames || m.fps!==choice.fps)) return false;
    if (reference && (m.ref===reference.ref || m.sha256===reference.sha256)) return false;
    seen.add(m.ref);
    hashes.add(m.sha256);
  }
  return true;
}

// Coverage counts verified preview files, never a person's approval. A
// missing region stays missing even when the newest slice is valid on its own.
export function previewCoverage(data,expected) {
  const c=data?.coverage;
  // Library scan coverage in earlier receipts has no preview information.
  if (data?.previews===undefined && (c===undefined || c?.reviewedFrames===undefined && count(c?.scanned))) return null;
  if (!c || !positive(c.frames) || c.frames>3600 || c.frames<=240 ||
      expected!==undefined && c.frames!==expected || !count(c.reviewedFrames) || c.reviewedFrames>c.frames ||
      c.full!==(c.reviewedFrames===c.frames) || c.full!==(data.stage==='ready') ||
      !Array.isArray(c.pending) || c.pending.length!==(c.full?0:1) ||
      !Array.isArray(data.previews) || data.previews.length>12 || !refRun(data.candidate)) return false;
  let end=0;
  const refs=new Set();
  for (const p of data.previews) {
    if (!refRun(p?.ref) || refs.has(p.ref) || p.startFrame!==end || !positive(p.endFrame) ||
        p.endFrame>end+240 || p.endFrame<end+3 || p.endFrame>c.frames || p.full!==false) return false;
    refs.add(p.ref);
    end=p.endFrame;
  }
  if (c.reviewedFrames!==end || !c.full && (c.pending[0]?.startFrame!==end || c.pending[0]?.endFrame!==c.frames)) return false;
  return c;
}

// A generated master need not be one of the library matches. Show its
// measurements but enable seeking only with a bound, verified clip identity.
export function shortlistSoles(data) {
  const a=data?.audition,items=a?.shortlist;
  if (!Array.isArray(items) || !items.some(i=>i?.footClearance!==undefined)) return [];
  if (!runId(a.run) || items.length>3 || !Array.isArray(data.matches)) return null;
  const list=[],seen=new Set();
  for (const [index,item] of items.entries()) {
    if (!refRun(item?.ref) || seen.has(item.ref)) return null;
    seen.add(item.ref);
    const v=item.footClearance;
    if (v===undefined) continue;
    const match=data.matches.find(m=>m?.ref===item.ref);
    const source=match || (a.measuredRef===item.ref && digest(a.measuredSha256) && data.sequence ?
      {ref:item.ref,sha256:a.measuredSha256,frames:data.sequence.frames,candidate:a.measuredCandidate}:null);
    if (source && !digest(source.sha256) || !soleEvidence(v,0,source?.frames??9600) || v.groundMetres===null ||
        v.status==='unavailable' && ['passed','measured'].includes(item.status)) return null;
    list.push({index:index+1,source,sole:v});
  }
  return list;
}

// A requested preview of every version. Being visible is not a verdict: a
// draft can be opened, but never stands in for the approved candidate. The
// rows must agree with the audition and with each other, or none is shown.
export function versionRows(data) {
  const list=data?.versions;
  if (list===undefined) return data?.stage==='compare'?null:[];
  const a=data.audition,total=a?.total;
  if (!Array.isArray(list) || !positive(total) || total>12 || list.length!==total || !count(a.eligible) || a.eligible>total ||
      list.filter(v=>v?.draft===false).length>a.eligible || data.candidate!==undefined && !a.eligible) return null;
  const numbers=new Set(),refs=new Set(),hashes=new Set();
  let lost=0;
  for (const v of list) {
    if (!positive(v?.version) || v.version>12 || numbers.has(v.version) || !refRun(v.ref) || refs.has(v.ref) ||
        !digest(v.sha256) || hashes.has(v.sha256) || !['passed','failed','inconclusive'].includes(v.status) ||
        v.delivery!==undefined && !Object.hasOwn(unmetLabels,v.delivery) ||
        typeof v.draft!=='boolean' || !v.draft && (v.status!=='passed' || v.missedPhases?.length || v.intent?.status==='conflict') ||
        !positive(v.frames) || v.frames>3600 || data.sequence && v.frames!==data.sequence.frames ||
        v.intent!==undefined && !(['weak','inconclusive','conflict'].includes(v.intent?.status) && Array.isArray(v.intent.reasons) &&
          v.intent.reasons.length<=4 && v.intent.reasons.every(r=>cueReasons.includes(r))) ||
        !Array.isArray(v.previews) || v.previews.length>budgetMax.reviews+12) return null;
    numbers.add(v.version);
    refs.add(v.ref);
    hashes.add(v.sha256);
    let end=0;
    for (const p of v.previews) {
      if (!refRun(p?.ref) || refs.has(p.ref) || p.startFrame!==end || !positive(p.endFrame) || p.endFrame<end+3 ||
          p.endFrame>end+240 || p.endFrame>v.frames) return null;
      refs.add(p.ref);
      end=p.endFrame;
    }
    if (v.full!==(end===v.frames)) return null;
    const f=v.previewFailed;
    if (f!==undefined && (lost++ || data.stage==='compare' || !['failed','cancelled','invalid','not_submitted'].includes(f?.state) ||
        !count(f.startFrame) || f.startFrame<end || !positive(f.endFrame) || f.endFrame<=f.startFrame || f.endFrame>v.frames)) return null;
  }
  if (a.measuredRef!==undefined) {
    const measured=list.find(v=>v.ref===a.measuredRef);
    if (measured?.sha256!==a.measuredSha256 || measured.status==='passed' && a.phases?.some(p=>p?.status==='failed')) return null;
  }
  const chosen=data.candidate===undefined?null:list.find(v=>v.ref===data.candidate);
  if (data.candidate!==undefined && (!chosen || chosen.draft) || data.stage==='ready' && !chosen?.full) return null;
  return list;
}

export function checkedBrief(data,request) {
  return data?.sequence===undefined && checkedWork(data,request,300);
}

export function checkedWork(data,request,maxFrames) {
  const e=data?.estimate;
  if (!digest(data?.briefId) || data.executed!==false || !stages.includes(data.stage) ||
      data.step!==undefined && (!positive(data.step) || data.step>(data.next?18:19)) ||
      previewCoverage(data,data.sequence?.frames)===false || !timingReceipt(data,request) ||
      !Array.isArray(data.matches) || !Array.isArray(data.reasons) || !shortlistSoles(data) || !versionRows(data) ||
      !data.budget?.limits || !data.budget?.used || !e || e.unit!=='frame_steps' || e.providerTokens!==null ||
      !positive(e.frames) || e.frames>maxFrames || !count(e.candidates) || e.candidates>8 ||
      !positive(e.steps) || e.steps>1000 || !patchReceipt(data,request) ||
      e.frameSteps!==(e.generatedFrames??e.frames)*e.candidates*e.steps ||
      !count(e.previewCap) || e.previewCap>budgetMax.reviews) return false;
  if (request && (e.steps!==request.steps || e.candidates>request.samples ||
      request.seconds!==undefined && e.frames!==Math.floor(request.seconds*30+1e-8))) return false;
  for (const [key,max] of Object.entries(budgetMax)) {
    const limit=data.budget.limits[key];
    const used=data.budget.used[key];
    if (!count(limit) || limit>max || !count(used) || used>limit) return false;
    if (request?.budget?.[key]!==undefined && limit!==request.budget[key]) return false;
  }
  const available=k=>data.budget.limits[k]-data.budget.used[k]>0;
  if ((e.candidates || data.stage==='generate') && (!available('generations') || !available('auditions'))) return false;
  if (data.stage==='generate' && !e.candidates || data.stage==='audition' && !available('auditions') ||
      data.stage==='repair' && !(available('repairs') && available('auditions')) ||
      ['review','compare'].includes(data.stage) && (!available('reviews') || !e.previewCap)) return false;
  return e.previewCap<=data.budget.limits.reviews-data.budget.used.reviews &&
    e.frameSteps<=data.budget.limits.frameSteps-data.budget.used.frameSteps &&
    e.candidates<=data.budget.limits.candidates-data.budget.used.candidates;
}

// Only an exact master reference or typed counts and local labels are allowed
// in a copy. Never derive the text from a mutable DOM node or raw response.
export function projectCopyText(source,label) {
  if (source?.kind==='ref') {
    const clip=source.item;
    return validClip(clip) && clip.ref===source.ref && clip.sha256===source.sha256?clip.ref:null;
  }
  if (source?.kind!=='brief') return null;
  const {data,request}=source;
  if (!activities.includes(request?.activity) || !checkedBrief(data,request) || data.matches.length>12) return null;
  const {stage,estimate:e,budget:{limits}}=data;
  const reasons=[...new Set(data.reasons.slice(0,24).filter(r=>reasonCodes.includes(r)))].slice(0,2);
  const lines=[label('briefSummary',{name:label('activity.'+request.activity),frames:e.frames}),
    label('briefStage.'+stage)];
  if (stage!=='blocked' && data.matches.length) lines.push(label('briefFound',{n:data.matches.length}));
  lines.push(...reasons.map(r=>label('briefReason.'+r)),
    e.candidates?label(stage==='generate'?'briefWork':'briefPotential',{n:e.frameSteps}):label('briefNone'),
    label('briefOps',{auditions:limits.auditions,repairs:limits.repairs,reviews:limits.reviews}),label('briefUnit'));
  return lines.join('\n');
}
