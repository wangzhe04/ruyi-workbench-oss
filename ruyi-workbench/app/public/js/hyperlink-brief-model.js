import { count, positive, digest, refRun, skeletonName } from './hyperlink-model.js';

export const activities=['general','walk','idle','run','turn','stop','slide','jump','interaction','dance'];
export const styles=['neutral','restrained','expressive'];
export const budgetMax={generations:3,candidates:12,repairs:3,reviews:3,auditions:8,frameSteps:3600000};
export const defaultBudget={generations:1,candidates:2,repairs:1,reviews:1,auditions:3};
export const stages=['blocked','audition','generate','repair','review','stop','ready','resume'];
export const reasonCodes=['missing_contact','missing_space','window_outside_motion','box_too_small','contact_conflict',
  'contact_blocked','reach_exceeded','ground_required','insufficient_budget','source_unavailable','no_match',
  'verify_existing','verify_generated','hard_failure','missing_evidence','retry_blocked','review_required',
  'verify_edit','confirmed_preview','scope_changed'];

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
export function briefConstraints(input) {
  if (typeof input!=='string' || input.length>16384) return null;
  if (!input.trim()) return {};
  try {
    const o=JSON.parse(input);
    if (!exact(o,['scene','space','limits','biomechanics','groundMetres']) ||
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

export function briefParams(v) {
  const {activity,style,seconds,steps,samples,loopMode,skeleton,query,ref,budget,constrained}=v;
  if (!activities.includes(activity) || !styles.includes(style) || !Number.isFinite(seconds) || seconds<1 || seconds>10 ||
      !positive(steps) || steps>1000 || !positive(samples) || samples>8 || ![undefined,'','travel','inPlace'].includes(loopMode) ||
      (skeleton && !skeletonName(skeleton)) || typeof query!=='string' || query.length>128 ||
      (ref!=null && !refRun(ref)) || !budget || typeof constrained!=='boolean') return null;
  const limits={};
  for (const [key,max] of Object.entries(budgetMax)) {
    const value=budget[key];
    if (key==='frameSteps' && value===undefined) continue;
    if (!count(value) || value>max) return null;
    limits[key]=value;
  }
  const extra=briefConstraints(v.constraints);
  if (!extra) return null;
  return {activity,style,seconds,steps,samples,budget:limits,...extra,
    ...(skeleton?{skeleton}:{}),...(loopMode?{loopMode}:{}),...(query.trim()?{query:query.trim()}:{}),
    ...(ref?{refs:[ref]}:{}),...(constrained?{constrained:true}:{})};
}

export function checkedBrief(data,request) {
  const e=data?.estimate;
  if (!digest(data?.briefId) || data.executed!==false || !stages.includes(data.stage) ||
      !Array.isArray(data.matches) || !Array.isArray(data.reasons) ||
      !data.budget?.limits || !data.budget?.used || !e || e.unit!=='frame_steps' || e.providerTokens!==null ||
      !positive(e.frames) || e.frames>300 || !count(e.candidates) || e.candidates>8 ||
      !positive(e.steps) || e.steps>1000 || e.frameSteps!==e.frames*e.candidates*e.steps ||
      !count(e.previewCap) || e.previewCap>budgetMax.reviews) return false;
  if (request && (e.steps!==request.steps || e.candidates>request.samples)) return false;
  for (const [key,max] of Object.entries(budgetMax)) {
    const limit=data.budget.limits[key];
    const used=data.budget.used[key];
    if (!count(limit) || limit>max || !count(used) || used>max) return false;
    if (request?.budget?.[key]!==undefined && limit!==request.budget[key]) return false;
  }
  return true;
}
