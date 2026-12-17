import { count, digest } from './hyperlink-model.js';
import { budgetMax } from './hyperlink-brief-model.js';
import { setMax } from './hyperlink-set-model.js';

export const costKinds=['clip','sequence','set','advice','timing','patch'];
export const costClocks=['workerQueueMs','gpuQueueMs','modelLoadMs','inferenceMs','exportMs','previewMs','analysisMs','validationMs'];
export const costStates=['done','partial','failed','cancelled','unresolved'];
export const costKeys=Object.keys(budgetMax);
const groups=['generations','repairs','reviews','auditions'];
const sum=(items,get)=>items.reduce((v,item)=>v+get(item),0);
const bounded=(n,limit)=>count(n) && n<=limit;
const measured=n=>Number.isFinite(n) && n>=0 && n<=Number.MAX_SAFE_INTEGER;
const time=(n,ms)=>n?measured(ms):ms===null;
const ratio=(value,denominator)=>denominator?Math.round(value/denominator*1000)/1000:null;

export function costIds(id,more='') {
  if (!digest(id) || typeof more!=='string' || more.length>2048) return null;
  const ids=[...new Set([id,...more.split(/[\s,，;；]+/u).filter(Boolean)])];
  return ids.length<=12 && ids.every(digest)?ids:null;
}

// Use the ledger's reservations. A timeout can leave work outstanding, and
// individual clocks overlap. Neither is a basis for a monetary estimate.
export function checkedCosts(data,ids) {
  const c=data?.costs;
  if (!Array.isArray(ids) || !ids.length || ids.length>12 || !ids.every(digest) || new Set(ids).size!==ids.length ||
      data?.executed!==false || data.next!==undefined || c?.schema!=='ruyi.motion.costs.v1' || c.reviewRequired!==true ||
      c.providerTokens!==null || c.providerBilling!=='not_attributed' || !Array.isArray(c.briefs) || c.briefs.length!==ids.length ||
      !c.briefs.every((v,i)=>{
        if (v?.id!==ids[i] || !costKinds.includes(v.kind) || !bounded(v.jobs,18) || !bounded(v.measuredJobs,v.jobs) ||
            !time(v.measuredJobs,v.engineMs)) return false;
        const max=v.kind==='set'?setMax:budgetMax;
        return costKeys.every(k=>bounded(v.reserved?.[k],max[k])) && sum(groups,k=>v.reserved[k])===v.jobs;
      })) return null;
  const {engine:e,batch:b,timingEdits:t,auditions:a,generation:g,reserved:r,states:s,jobs}=c;
  if (!r || !s || !e || !b || !t || !a || !g || jobs!==sum(c.briefs,v=>v.jobs) ||
      !costKeys.every(k=>r[k]===sum(c.briefs,v=>v.reserved[k])) ||
      !costStates.every(k=>bounded(s[k],jobs)) || sum(costStates,k=>s[k])!==jobs ||
      e.measuredJobs!==sum(c.briefs,v=>v.measuredJobs) || e.measuredJobs>jobs-s.unresolved ||
      e.missingJobs!==jobs-e.measuredJobs || e.complete!==(jobs>0 && !e.missingJobs) ||
      !time(e.measuredJobs,e.summedMs) || e.measuredJobs && Math.abs(e.summedMs-sum(c.briefs,v=>v.engineMs??0))>.001*ids.length ||
      !Array.isArray(e.stages) || e.stages.length>costClocks.length ||
      !e.stages.every(k=>costClocks.includes(k?.name) && measured(k.ms) && k.observations>0 && bounded(k.observations,e.measuredJobs)) ||
      new Set(e.stages.map(k=>k.name)).size!==e.stages.length) return null;
  if (!bounded(b.reported,r.generations) || (b.reported?!count(b.modelLoads) || !count(b.reuses):b.modelLoads!==null || b.reuses!==null) ||
      !bounded(t.trials,r.auditions*6) || !bounded(t.proposals,Math.min(t.trials,r.auditions)) || !bounded(t.rolledBack,r.repairs) ||
      !bounded(a.checks,r.auditions*12) || !bounded(a.distinctSources,a.checks) ||
      !bounded(a.passedAtLeastOnce,a.distinctSources) || !bounded(a.supportedAtLeastOnce,a.passedAtLeastOnce) ||
      !bounded(a.recommendedAtLeastOnce,Math.min(a.passedAtLeastOnce,r.auditions)) ||
      !bounded(g.distinctOutputs,r.candidates) || !bounded(g.passedAtLeastOnce,Math.min(a.passedAtLeastOnce,g.distinctOutputs)) ||
      !bounded(g.supportedAtLeastOnce,Math.min(g.passedAtLeastOnce,a.supportedAtLeastOnce)) ||
      g.reservedFrameStepsPerPass!==ratio(r.frameSteps,g.passedAtLeastOnce) ||
      g.reservedFrameStepsPerSupported!==ratio(r.frameSteps,g.supportedAtLeastOnce)) return null;
  return c;
}
