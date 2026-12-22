import { soleEvidence } from './hyperlink-model.js';
import { count, positive, digest, refRun, runId } from './hyperlink-core.js';
import { skeletons, checkedBrief, shortlistValid, soleParams, unmetLabels } from './hyperlink-brief-model.js';

export const setActivities=['idle','walk','run','stop','turn','jump','slide'];
export const gamePreset={idle:2,walk:2,run:2,stop:2.5,turn:2};
export const setStates=['pending','matching','shortlisted','duplicate_master','missing_evidence','intent_unconfirmed','hard_failure'];
export const setStages=['blocked','audition','generate','resume','stop','shortlist'];
export const setMax={generations:1,candidates:7,auditions:14,frameSteps:3600000,repairs:0,reviews:0};
export const setCaps=['candidates','auditions','frameSteps'];
export const setFrames=seconds=>Math.floor(seconds*30+1e-8);
const tools={generate:'kimodo_generate',audition:'motion_audition',resume:'kimodo_status'};
const bounded=(n,max)=>count(n) && n<=max;
const validFrames=n=>bounded(n,300) && n>=30;

// Build a small, independent request. Never carry a previous single motion's
// prompt, selected clip, reference or advanced JSON into a batch.
export function setParams({actions,steps,effort,skeleton,caps={},soleMm,groundMetres}) {
  if (!Array.isArray(actions) || actions.length<2 || actions.length>7 || !positive(steps) || steps>1000 ||
      !skeletons.includes(skeleton) || !['stock','reuse'].includes(effort) || !caps ||
      !Object.keys(caps).every(k=>setCaps.includes(k) && bounded(caps[k],setMax[k]))) return null;
  const foot=soleParams({},soleMm,groundMetres);
  if (!foot) return null;
  const moves=[];
  let frames=0;
  for (const item of actions) {
    if (!setActivities.includes(item?.activity) || moves.some(r=>r.activity===item.activity) ||
        !Number.isFinite(item.seconds) || item.seconds<1 || item.seconds>10) return null;
    moves.push({activity:item.activity,seconds:item.seconds,...foot});
    frames+=setFrames(item.seconds);
  }
  const stock=effort==='stock';
  const ceiling=(key,n)=>Math.min(n,caps[key]??n);
  const candidates=stock?0:ceiling('candidates',moves.length);
  const frameSteps=stock?0:ceiling('frameSteps',frames*steps);
  const auditions=ceiling('auditions',moves.length+(stock?0:candidates));
  const generate=!!(candidates && frameSteps && auditions);
  return {actions:moves,steps,skeleton,budget:{
    generations:generate?1:0,candidates:generate?candidates:0,frameSteps:generate?frameSteps:0,
    auditions,repairs:0,reviews:0
  }};
}

export function checkedLookup(data,id) {
  const ref=data?.reference;
  return digest(id) && id===data?.briefId && data.items===undefined && checkedBrief(data) &&
    (!ref || ref.advisoryOnly===true && refRun(ref.ref) && digest(ref.sha256) &&
      positive(ref.frames) && ref.frames<=3600) && shortlistValid(data.matches,null,ref);
}

function validItems(items,request) {
  const refs=new Set(),hashes=new Set(),moves=new Set(),trials=new Set();
  for (const [i,row] of items.entries()) {
    const asked=request.actions?.[i];
    if (!setActivities.includes(row?.activity) || moves.has(row.activity) || !validFrames(row.frames) ||
        !setStates.includes(row.status) || asked && (asked.activity!==row.activity || setFrames(asked.seconds)!==row.frames)) return false;
    moves.add(row.activity);
    // A pending row may have an audition receipt when replay stopped on a
    // changed source. It never becomes a clip until the assignment is final.
    if (row.status!=='pending' || row.audition!==undefined || row.source!==undefined) {
      if (!runId(row.audition) || trials.has(row.audition) || !['library','generated'].includes(row.source) ||
          row.status==='matching' && row.source!=='library') return false;
      trials.add(row.audition);
    }
    if (row.status!=='shortlisted') {
      if (row.ref!==undefined || row.sha256!==undefined || row.candidate!==undefined || row.footClearance!==undefined ||
          row.delivery!==undefined) return false;
      continue;
    }
    if (!refRun(row.ref) || !digest(row.sha256) || refs.has(row.ref) || hashes.has(row.sha256) ||
        row.intent!=='supported' || row.delivery!==undefined && !Object.hasOwn(unmetLabels,row.delivery) || row.candidate!==undefined && (!positive(row.candidate) || row.candidate>8) ||
        row.score!=null && (!Number.isFinite(row.score) || row.score<0 || row.score>100)) return false;
    const foot=row.footClearance;
    if (foot!==undefined && (!soleEvidence(foot,0,row.frames) || foot.status!=='measured' || foot.groundMetres===null)) return false;
    if (asked?.criteria?.maxSixPointPenetrationMetres!==undefined &&
        (!foot || foot.groundMetres!==asked.groundMetres || foot.maxPenetrationMetres>asked.criteria.maxSixPointPenetrationMetres)) return false;
    refs.add(row.ref);
    hashes.add(row.sha256);
  }
  return true;
}

export function checkedSet(data,request) {
  if (!request || data?.sequence!==undefined || !digest(data?.briefId) || data.executed!==false || data.reviewRequired!==true ||
      !setStages.includes(data.stage) || !Array.isArray(data.reasons) || !Array.isArray(data.items) ||
      data.matches!==undefined || data.items.length<2 || data.items.length>7 || !positive(data.step) ||
      (request.id!==undefined ? request.id!==data.briefId : request.actions?.length!==data.items.length) ||
      !validItems(data.items,request)) return false;
  const {stage,items,coverage:c,stockCount,estimate:e,budget,missing=[],blockers=[]}=data;
  if (!c || !bounded(c.scanned,40) || !count(c.total) || c.scanned>c.total ||
      !bounded(c.considered,12) || stockCount!==c.considered || c.considered>c.scanned ||
      typeof c.truncated!=='boolean' || !c.truncated && c.scanned<c.total ||
      !Array.isArray(blockers) || !blockers.every(b=>items.some(r=>r.activity===b?.activity)) ||
      !budget?.used || !budget.limits) return false;
  for (const [key,max] of Object.entries(setMax)) {
    const limit=budget.limits[key];
    if (!bounded(limit,max) || !bounded(budget.used[key],limit) ||
        request.actions && limit!==request.budget?.[key]) return false;
  }
  const {limits,used}=budget;
  const remain=key=>limits[key]-used[key];
  const trials=items.filter(r=>r.audition);
  const stock=trials.filter(r=>r.source==='library');
  const filling=trials.length-stock.length;
  const assigned=items.filter(r=>r.status==='shortlisted');
  if (trials.length>used.auditions || filling>used.candidates || stock.length && !stockCount ||
      assigned.length && (items.some(r=>r.status==='matching') ||
        stage==='audition' && data.reasons.includes('verify_existing')) ||
      (used.generations ? !used.candidates || !used.frameSteps : used.candidates || used.frameSteps)) return false;
  const hasMove=activity=>items.some(r=>r.activity===activity && !['matching','shortlisted','missing_evidence'].includes(r.status));
  if (!Array.isArray(missing) || missing.length>items.length || new Set(missing).size!==missing.length ||
      !missing.every(hasMove) || !positive(e?.steps) || e.steps>1000 || request.actions && e.steps!==request.steps ||
      e.unit!=='frame_steps' || e.previewCap!==0 || e.providerTokens!==null || e.candidates!==missing.length ||
      data.step!==used.generations+used.auditions+1) return false;
  const frames=items.reduce((n,r)=>n+(missing.includes(r.activity)?r.frames:0),0);
  if ((e.frames??0)!==frames || e.frameSteps!==frames*e.steps ||
      missing.length && (items.some(r=>r.status==='matching') ||
        missing.length!==items.filter(r=>hasMove(r.activity)).length)) return false;
  // A stopped stock-only plan may still quote the entire unfilled gap.
  // Only an actionable proposal must fit in the remaining approved limits.
  if (stage==='generate' && (!frames || !remain('generations') || e.candidates>remain('candidates') ||
      e.candidates>remain('auditions') || e.frameSteps>remain('frameSteps')) ||
      stage==='audition' && (!remain('auditions') || !hasMove(data.checking)) ||
      stage==='shortlist' && !items.every(r=>r.status==='shortlisted') ||
      missing.length && !['stop','generate'].includes(stage)) return false;
  return Object.hasOwn(tools,stage) ? data.next?.tool===tools[stage] : !data.next;
}
