// A reservation is a ceiling already charged to a controlled brief. It
// survives a lost reply. Engine durations come from terminal receipts only.
// The provider can bill the surrounding conversation independently.
const RuyiMotionCosts=(()=>{
  const keys=['generations','candidates','repairs','reviews','auditions','frameSteps'];
  const clocks=['totalMs','workerQueueMs','gpuQueueMs','modelLoadMs','inferenceMs','exportMs',
    'previewMs','analysisMs','validationMs'];
  const zero=()=>Object.fromEntries(keys.map(k=>[k,0]));
  const places=n=>Math.round(n*1000)/1000;
  const ratio=(value,n)=>n?places(value/n):null;
  function summarize(states) {
    const reserved=zero(),jobs=new Set(),sources=new Set(),generated=new Set();
    const technical=new Set(),supported=new Set(),selected=new Set();
    const counts={done:0,partial:0,failed:0,cancelled:0,unresolved:0};
    const timing={},observations={};
    let proposals=0,trials=0,rolledBack=0,checks=0,modelLoads=0,reuses=0,batches=0;
    const briefs=[];
    for (const [id,state] of states) {
      const {history,plan:{intent:p}}=state, totals=zero();
      const kind=p.actions?'set':p.edit?.suggestTimeMap?'advice':p.edit?.timeMap?'timing':
        p.edit?.patch?'patch':p.sequence?'sequence':'clip';
      let ms=0,measured=0;
      for (const {row,claim} of history) {
        if (jobs.has(claim.run) || row?.operation && row.operation!==claim.tool) return;
        jobs.add(claim.run);
        for (const k of keys) {
          reserved[k]+=claim.cost[k];
          totals[k]+=claim.cost[k];
        }
        const status=row?.state;
        if (!['done','partial','failed','cancelled'].includes(status)) {counts.unresolved++;continue;}
        counts[status]++;
        if (row.timing && Number.isFinite(row.timing.totalMs)) {
          ms+=row.timing.totalMs;
          measured++;
          for (const k of clocks) if (Number.isFinite(row.timing[k])) {
            timing[k]=(timing[k]||0)+row.timing[k];
            observations[k]=(observations[k]||0)+1;
          }
        }
        if (status!=='done' && status!=='partial') continue;
        if (claim.tool==='kimodo_generate') {
          if (row.promptBatch) {
            batches++;
            modelLoads+=row.promptBatch.modelLoads;
            reuses+=row.promptBatch.reuses;
          }
          for (const a of row.artifacts)
            if (a.type==='motion.clip' && a.role==='master') generated.add(a.sha256);
        }
        if (row.artifacts?.some(a=>a.timeMap?.status==='reverted')) rolledBack++;
        const audit=row.audition;
        if (!audit || audit.briefId!==id || claim.tool!=='motion_audition') continue;
        if (audit.timeMapSuggestion) {
          trials+=audit.timeMapSuggestion.trialCount;
          if (audit.timeMapSuggestion.status==='proposed') proposals++;
        }
        for (const c of audit.candidates) {
          checks++;
          sources.add(c.sha256);
          if (c.status!=='passed' || !c.eligible) continue;
          technical.add(c.sha256);
          if (RuyiMotionPhases.cueStatus(c)==='supported') supported.add(c.sha256);
          if (c.index===audit.recommendedIndex) selected.add(c.sha256);
        }
      }
      briefs.push({id,kind,jobs:history.length,reserved:totals,measuredJobs:measured,
        engineMs:measured?places(ms):null});
    }
    const timed=observations.totalMs||0,all=jobs.size>0 && timed===jobs.size;
    const generatedPasses=[...generated].filter(h=>technical.has(h)).length;
    const generatedSupported=[...generated].filter(h=>supported.has(h)).length;
    return {schema:'ruyi.motion.costs.v1',briefs,reserved,jobs:jobs.size,states:counts,
      providerTokens:null,providerBilling:'not_attributed',engine:{measuredJobs:timed,missingJobs:jobs.size-timed,
        summedMs:timed?places(timing.totalMs):null,complete:all,stages:clocks.slice(1).filter(k=>observations[k])
          .map(k=>({name:k,ms:places(timing[k]),observations:observations[k]}))},
      batch:{reported:batches,modelLoads:batches?modelLoads:null,reuses:batches?reuses:null},
      timingEdits:{proposals,trials,rolledBack},
      auditions:{checks,distinctSources:sources.size,passedAtLeastOnce:technical.size,
        supportedAtLeastOnce:supported.size,recommendedAtLeastOnce:selected.size},
      generation:{distinctOutputs:generated.size,passedAtLeastOnce:generatedPasses,supportedAtLeastOnce:generatedSupported,
        reservedFrameStepsPerPass:ratio(reserved.frameSteps,generatedPasses),
        reservedFrameStepsPerSupported:ratio(reserved.frameSteps,generatedSupported)},
      reviewRequired:true};
  }
  return Object.freeze({summarize});
})();
