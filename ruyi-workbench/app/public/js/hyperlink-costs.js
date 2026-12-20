import { el } from './util.js';
import { text, label, group, heading, note, button, badge, progress, feedback } from './hyperlink-controls.js';
import { costIds, checkedCosts, costStates, costKeys } from './hyperlink-cost-model.js';

const short=id=>id.slice(0,8)+'…'+id.slice(-4);
const ms=n=>n===null?'—':n>=1000?Number((n/1000).toFixed(3))+' s':n+' ms';
const currentKind=(data,request,previous)=>data.items?'set':data.estimate.generatedFrames!==undefined?'patch':
  data.timeMapSuggestion || request?.suggestTimeMap?'advice':data.timeMap || request?.timeMap?'timing':
    previous || (data.sequence?'sequence':'clip');

function stats(entries) {
  const list=el('dl','hl-metrics');
  for (const [key,n] of entries) {
    const row=el('div');
    row.append(el('dt','',text(key)),el('dd','',n===null?'—':String(n)));
    list.append(row);
  }
  return list;
}

function costBreakdown(host,c) {
  const {reserved:r,engine:e,states:s,auditions:a,generation:g,batch:b,timingEdits:t}=c;
  const title=heading(text('costCount',{n:c.briefs.length,jobs:c.jobs}));
  title.setAttribute('role','status');
  host.append(title,note(text('costProvider')));
  if (!c.jobs) { host.append(note(text('costNone')));return; }
  host.append(stats([['costReserved',r.frameSteps],['costEngine',ms(e.summedMs)],
    ['costPass',a.passedAtLeastOnce+' / '+a.distinctSources],['costSupported',a.supportedAtLeastOnce+' / '+a.distinctSources]]));
  if (!e.complete) host.append(badge(text('costTimingGap',{n:e.missingJobs,total:c.jobs}),'warn'));
  if (s.unresolved) host.append(badge(text('costPending',{n:s.unresolved}),'warn'));
  host.append(note(text('costScope',{n:a.checks,recommended:a.recommendedAtLeastOnce})));
  const {wrap,panel}=group('costJobs');
  panel.append(stats(costKeys.map(k=>['budget.'+k,r[k]])),note(text('costReservations')),
    stats(costStates.map(k=>['costState.'+k,s[k]])));
  if (b.reported) panel.append(note(text('costBatch',{n:b.reported,loads:b.modelLoads,reuse:b.reuses})));
  if (t.trials || t.proposals || t.rolledBack) {
    panel.append(note(text('costTrials',{n:t.trials,proposals:t.proposals,reverted:t.rolledBack})));
  }
  host.append(wrap);
  if (r.generations) {
    const outcome=group('costGenerated');
    outcome.panel.append(note(text('costDistinct',{total:g.distinctOutputs,passed:g.passedAtLeastOnce,
      supported:g.supportedAtLeastOnce})),stats([['costPerPass',g.reservedFrameStepsPerPass],
      ['costPerSupported',g.reservedFrameStepsPerSupported]]),note(text('costRatio')));
    host.append(outcome.wrap);
  }
  if (e.measuredJobs) {
    const clocks=group('costClocks');
    clocks.panel.append(note(text('costClockScope',{n:e.measuredJobs,total:c.jobs})));
    if (e.stages.length) clocks.panel.append(stats(e.stages.map(k=>['timing.'+k.name,ms(k.ms)+' · '+k.observations])));
    host.append(clocks.wrap);
  }
  if (c.briefs.length>1) {
    const byId=group('costBreakdown');
    for (const v of c.briefs) {
      const row=el('div','hl-stack');
      const name=el('strong','',text('costKind.'+v.kind)+' · '+short(v.id));
      name.title=v.id;
      row.append(name,note(text('costLine',{n:v.reserved.frameSteps,timed:v.measuredJobs,jobs:v.jobs,time:ms(v.engineMs)})));
      byId.panel.append(row);
    }
    host.append(byId.wrap);
  }
}

// A separate disclosure and an explicit read keep this off the normal
// preflight path. Recent IDs are scoped to this modal, never to storage.
export function costPanel(data,ctx,request) {
  const id=data.briefId,recentCosts=ctx.memory.recentCosts||[];
  const kind=currentKind(data,request,recentCosts.find(r=>r.id===id)?.kind);
  const saved=recentCosts.filter(r=>r.id!==id).slice(0,11);
  ctx.memory.recentCosts=[{id,kind},...saved];
  const {wrap,panel}=group('costTitle');
  const more=el('textarea');
  more.dataset.cost='ids';
  more.rows=2;
  more.maxLength=2048;
  more.dir='ltr';
  more.spellcheck=false;
  more.autocomplete='off';
  const run=button(text('costRun'),read);
  run.dataset.cost='read';
  const output=el('section','hl-stack');
  output.dataset.cost='result';
  output.setAttribute('aria-label',text('costTitle'));
  const count=note('');
  count.setAttribute('role','status');
  const status=note(text('costHint',{id:short(id)}));
  const recent=el('select','hl-lookup');
  if (saved.length) {
    recent.add(new Option(text('costChoose'),''));
    for (const r of saved) recent.add(new Option(text('costKind.'+r.kind)+' · '+short(r.id),r.id));
    recent.dataset.cost='recent';
    recent.addEventListener('change',()=>{
      const ids=costIds(id,more.value);
      if (!ids || !recent.value || ids.length>=12 || ids.includes(recent.value)) return;
      more.value=[...ids.slice(1),recent.value].join('\n');
      recent.value='';
      invalidate();
    });
  }
  const controls=el('div','hl-tools');
  controls.append(run,count);
  panel.append(status);
  if (saved.length) panel.append(label('costRecent',recent));
  panel.append(label('costMore',more),controls,output);
  let ticket=0;
  function invalidate() {
    ticket++;
    output.replaceChildren();
    const ids=costIds(id,more.value);
    run.disabled=!ids;
    more.setAttribute('aria-invalid',String(!ids));
    recent.disabled=!ids || ids.length>=12;
    for (const o of recent.options) if (o.value) o.disabled=!!ids?.includes(o.value);
    count.textContent=ids?text('costIds',{n:ids.length}):text('costInvalid');
    count.classList.toggle('hl-halt',!ids);
  }
  more.addEventListener('input',invalidate);
  invalidate();
  async function read() {
    const ids=costIds(id,more.value);
    if (!ids || run.disabled || !wrap.isConnected) return;
    const index=++ticket,initial=more.value;
    const current=()=>index===ticket && initial===more.value && wrap.isConnected && !ctx.signal.aborted && ctx.current();
    if (!current()) return;
    run.disabled=true;
    output.replaceChildren(progress());
    try {
      const result=await ctx.query('brief',{brief:{costs:ids}},ctx.signal);
      if (!current()) return;
      const summary=checkedCosts(result,ids);
      output.replaceChildren();
      if (summary) {
        for (const row of ctx.memory.recentCosts) {
          const entry=summary.briefs.find(v=>v.id===row.id);
          if (entry) row.kind=entry.kind;
        }
        costBreakdown(output,summary);
      }
      else {
        const invalid=note(text('costUnverified'));
        invalid.setAttribute('role','alert');
        output.append(invalid);
      }
    } catch (e) {
      if (!current()) return;
      feedback(output,e.detail||e);
      output.append(note(text('costUnavailable')));
    } finally {
      if (current()) {
        run.disabled=false;
        output.scrollIntoView({block:'nearest'});
      }
    }
  }
  return wrap;
}
