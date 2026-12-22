import { el } from './util.js';
import { text, note, heading, label, numberField, group, badge, button, progress, feedback } from './hyperlink-controls.js';
import { soleFields, soleDetails } from './hyperlink-evidence.js';
import { digest, rows, runId } from './hyperlink-core.js';
import { skeletons, reasonCodes, budgetMax, unmetLabels } from './hyperlink-brief-model.js';
import { setActivities, setCaps, setMax, gamePreset, setFrames, setParams, checkedLookup, checkedSet } from './hyperlink-set-model.js';
import { checkedSequence } from './hyperlink-sequence-model.js';
import { sequenceControls, showSequence } from './hyperlink-sequence.js';
import { verifyTimingSource, rememberTiming } from './hyperlink-timing.js';
import { costPanel } from './hyperlink-costs.js';

const move=key=>text(key==='stop'?'setStop':'activity.'+key);
const describe=reason=>text(reasonCodes.includes(reason)?'briefReason.'+reason:'briefUnknown');

export function usageDetails(budget,asSet=false) {
  const details=group('briefUsage');
  const list=el('dl','hl-metrics');
  for (const key of Object.keys(budgetMax)) {
    // Single briefs reserve separate edit/review capacity. Sets never do.
    if (asSet && !setMax[key]) continue;
    const row=el('div');
    row.append(el('dt','',text('budget.'+key)),el('dd','',budget.used[key]+' / '+budget.limits[key]));
    list.append(row);
  }
  details.panel.append(list);
  return details.wrap;
}

// This is deliberately a reference-only handoff. Never expose the proposed
// arguments (including file paths and authorization tickets) to the composer.
export function briefHandoff(result,actions,data,ctx,request) {
  const expected={generate:'kimodo_generate',audition:'motion_audition',repair:'motion_compose',
    review:'kimodo_review',compare:'kimodo_review',resume:'kimodo_status'}[data.stage];
  const next=expected && data.next?.tool===expected;
  if (!next && !(data.step>1)) return;
  const id=data.briefId;
  ctx.memory.lastId=id;
  if (next) {
    const draft=button(text('briefDraftBtn'),()=>{
      if (draft.isConnected && result.contains(draft) && !ctx.signal.aborted && ctx.current())
        ctx.draft(text('briefDraft',{id}));
    });
    draft.dataset.draft='brief';
    actions.prepend(draft);
  }
  const info=group('briefId');
  const value=el('input');
  value.readOnly=true;
  value.value=id;
  value.dir='ltr';
  value.setAttribute('aria-label',text('briefId'));
  value.addEventListener('focus',()=>value.select());
  info.panel.append(value,note(text('briefLifetime')));
  result.append(info.wrap,costPanel(data,ctx,request));
}

function resultItem(item,ctx) {
  const entry=el('section','hl-set-item');
  entry.dataset.activity=item.activity;
  const top=el('div','hl-line');
  const title=el('div','hl-tools');
  const name=move(item.activity);
  title.append(el('strong','',name),el('span','hl-sub',text('frames',{n:item.frames})));
  const warn=!['pending','matching','shortlisted'].includes(item.status);
  top.append(title,badge(text('setState.'+item.status),warn?'warn':''));
  if (item.delivery) title.append(badge(text(unmetLabels[item.delivery]),'warn'));
  entry.append(top);
  if (!item.audition) return entry;
  const bottom=el('div','hl-line');
  const source=[text('setSource.'+item.source)];
  const actions=el('div','hl-tools');
  function action(key,kind,fn) {
    const caption=text(key);
    const link=button(caption,()=>{
      if (link.isConnected && !ctx.signal.aborted && ctx.current()) fn();
    });
    link.dataset.view=kind;
    link.setAttribute('aria-label',caption+' · '+name);
    actions.append(link);
  }
  if (item.status==='shortlisted') {
    if (item.candidate) source.push(text('candidate',{n:item.candidate}));
    action('setClip','clip',()=>ctx.openClip(item.ref,item.sha256,{frames:item.frames,fps:30,candidate:item.candidate}));
  }
  action('setTrial','trial',()=>ctx.history(item.audition));
  bottom.append(note(source.join(' · ')),actions);
  entry.append(bottom);
  soleDetails(entry,item.footClearance,f=>{
    if (entry.isConnected && !ctx.signal.aborted && ctx.current()) ctx.openClip(item.ref,item.sha256,
      {frames:item.frames,fps:30,candidate:item.candidate,start:f,end:f+1});
  });
  return entry;
}

function showSet(result,data,ctx) {
  const {stage,items,coverage:c,budget,estimate:e}=data;
  const title=heading(text('setStage.'+stage));
  title.setAttribute('role','status');
  const headingLine=el('div','hl-line');
  const count=items.filter(r=>r.status==='shortlisted').length;
  headingLine.append(title,badge(text('setCount',{n:count,total:items.length})));
  result.replaceChildren(headingLine);
  if (stage==='blocked' || stage==='stop') title.classList.add('hl-halt');
  if (stage==='audition') {
    result.append(note(text(data.reasons.includes('verify_generated')?'setNew':'setExisting',{name:move(data.checking)})));
  } else if (stage==='shortlist') {
    result.append(note(text('setReview')));
  } else if (stage==='resume') {
    result.append(note(text('setPending')));
  } else if (stage==='blocked' || stage==='stop') {
    const messages=rows(data.blockers,32).map(b=>move(b.activity)+' · '+describe(b.reason));
    if (!messages.length) {
      for (const reason of rows(data.reasons,24)) {
        // Per-action failures already have a dedicated explanation below.
        if (items.some(row=>row.status===reason)) continue;
        if (reason==='insufficient_budget' && !budget.limits.generations && e.candidates)
          messages.push(text('setNoFill'));
        else messages.push(describe(reason));
      }
    }
    for (const message of new Set(messages)) result.append(note(message));
  }
  if (e.candidates) {
    const estimate=el('div','hl-stack hl-estimate');
    estimate.append(el('strong','',text('setGaps',{moves:data.missing.map(move).join(' · ')})),
      note(text('setCost',{frames:e.frames,steps:e.steps,work:e.frameSteps})));
    result.append(estimate);
  }
  const coverage=note(text('setCoverage',{n:c.considered,scanned:c.scanned,total:c.total}));
  if (c.truncated) coverage.append(' ',text('setLimited'));
  result.append(coverage);
  const list=el('div','hl-set-list');
  for (const row of items) list.append(resultItem(row,ctx));
  result.append(list);
  const actions=el('div','hl-tools');
  if (runId(data.last?.run)) {
    const last=button(text('setLast'),()=>{
      if (last.isConnected && !ctx.signal.aborted && ctx.current()) ctx.history(data.last.run);
    });
    actions.append(last);
  }
  result.append(usageDetails(budget,true));
  briefHandoff(result,actions,data,ctx);
  if (actions.childElementCount) result.insertBefore(actions,list);
}

function lookupControls(form,memory) {
  const id=el('input','hl-lookup');
  id.name='id';
  id.type='text';
  id.dir='ltr';
  id.required=true;
  id.spellcheck=false;
  id.autocapitalize='off';
  id.value=memory.lastId || '';
  id.placeholder=text('lookupPattern');
  form.append(heading(text('lookupTitle')),note(text('lookupHint')),label('briefId',id),note(text('briefLifetime')));
  return {
    read:()=>digest(id.value.trim())?{id:id.value.trim()}:null,
    focus:()=>id.focus()
  };
}

function setControls(form,memory) {
  const values=memory.set || {};
  const headingLine=el('div','hl-line');
  const reset=button(text('setPreset'),()=>{
    for (const {key,checked,seconds} of controls) {
      checked.checked=Object.hasOwn(gamePreset,key);
      seconds.value=gamePreset[key]??2;
    }
    form.dispatchEvent(new Event('input'));
  });
  reset.dataset.preset='game';
  headingLine.append(heading(text('setTitle')),reset);
  const grid=el('div','hl-set-grid');
  const controls=[];
  for (const key of setActivities) {
    const row=el('div','hl-set-row');
    const field=el('label','hl-toggle');
    const checked=el('input');
    checked.type='checkbox';
    checked.name=key;
    checked.checked=values[key]??Object.hasOwn(gamePreset,key);
    field.append(checked,el('span','',move(key)));
    const name=key+'Seconds';
    const seconds=numberField('briefSeconds',values[name]??gamePreset[key]??2,1,10);
    seconds.name=name;
    seconds.step='any';
    seconds.required=true;
    seconds.setAttribute('aria-label',move(key)+' · '+text('briefSeconds'));
    const frames=el('span','hl-sub');
    controls.push({key,checked,seconds,frames});
    row.append(field,seconds,frames);
    grid.append(row);
  }
  const base=el('div','hl-brief-base');
  const effort=el('select');
  effort.name='effort';
  effort.add(new Option(text('setReuse'),'reuse'));
  effort.add(new Option(text('effort.stock'),'stock'));
  effort.value=values.effort||'reuse';
  const steps=numberField('briefSteps',values.steps??24,1,1000);
  steps.name='steps';
  steps.required=true;
  const skeleton=el('select');
  skeleton.name='skeleton';
  for (const id of skeletons) skeleton.add(new Option(id,id));
  skeleton.value=values.skeleton||'somaskel77';
  base.append(label('effort',effort),label('skeleton',skeleton),label('briefSteps',steps));
  const limits=group('briefBudget');
  const fields=el('div','hl-brief-limit');
  const ceilings=[];
  for (const key of setCaps) {
    const input=numberField('budget.'+key,values[key]??'',0,setMax[key]);
    input.name=key;
    input.placeholder=text('briefAuto');
    fields.append(label('budget.'+key,input));
    ceilings.push(input);
  }
  limits.panel.append(fields,note(text('setLimitHelp')));
  const total=note('');
  total.setAttribute('role','status');
  const foot=soleFields(values);
  limits.wrap.firstChild.textContent=text('setChecks');
  limits.panel.append(foot.wrap);
  form.append(headingLine,note(text('setIntro')),grid,base,limits.wrap,total);
  const read=()=>{
    const stock=effort.value==='stock';
    const actions=[];
    for (const {key,checked,seconds,frames} of controls) {
      seconds.disabled=!checked.checked;
      frames.textContent=seconds.disabled || !seconds.validity.valid?'':text('frames',{n:setFrames(seconds.valueAsNumber)});
      if (checked.checked) actions.push({activity:key,seconds:seconds.valueAsNumber});
    }
    const caps={};
    steps.disabled=stock;
    steps.closest('label').hidden=stock;
    for (const field of ceilings) {
      field.disabled=stock && field.name!=='auditions';
      field.closest('label').hidden=field.disabled;
      if (!field.disabled && (field.value!=='' || field.validity.badInput)) caps[field.name]=field.valueAsNumber;
    }
    const saved={};
    for (const field of form.elements) if (field.name) saved[field.name]=field.type==='checkbox'?field.checked:field.value;
    memory.set=saved;
    const request=setParams({actions,caps,...foot.read(),steps:stock?24:steps.valueAsNumber,skeleton:skeleton.value,effort:effort.value});
    total.textContent=request?text('setTotal',{n:actions.length,...request.budget}):text(actions.length<2?'setFew':'setInvalid');
    return request;
  };
  return {read,focus:()=>(controls.find(c=>!c.checked.checked)||controls[0]).checked.focus()};
}

export function renderBriefList(host,ctx,mode,singlePreview,item) {
  const lookup=mode==='lookup';
  const sequence=mode==='sequence';
  const wrap=el('div','hl-timeline hl-brief');
  const form=el('form','hl-stack');
  form.noValidate=true;
  form.autocomplete='off';
  const result=el('section','hl-stack hl-channel hl-brief-result');
  result.tabIndex=-1;
  result.setAttribute('aria-label',text('briefReport'));
  const controls=lookup?lookupControls(form,ctx.memory):sequence?sequenceControls(form,ctx,item):setControls(form,ctx.memory);
  const submit=button(text(lookup?'lookupRun':'briefRun'),null,'primary');
  submit.type='submit';
  const warning=note('');
  warning.setAttribute('role','alert');
  form.append(warning,submit);
  wrap.append(form,result);
  host.append(wrap);
  let ticket=0;
  const active=id=>ticket===id && host.isConnected && !ctx.signal.aborted && ctx.current();
  const changed=()=>{
    ++ticket;
    submit.disabled=false;
    warning.hidden=true;
    controls.read();
    result.replaceChildren(heading(text('briefReport')),note(text(lookup?'lookupWait':sequence?'seqWait':'setWait')));
    if (!lookup) result.append(note(text(sequence?'seqReview':'setBoundaries')),note(text('briefUnit')));
  };
  form.addEventListener('input',changed);
  changed();
  form.onsubmit=async event=>{
    event.preventDefault();
    if (!active(ticket) || submit.disabled) return;
    const brief=controls.read();
    if (!brief || !form.checkValidity()) {
      const invalid=form.querySelector(':invalid');
      for (let d=invalid?.closest('details');d;d=d.parentElement?.closest('details')) d.open=true;
      warning.textContent=sequence?controls.error():text(lookup?'lookupPattern':!invalid?'setFew':'setInvalid');
      warning.hidden=false;
      if (!sequence && invalid) invalid.focus();
      else controls.focus(invalid);
      return;
    }
    const id=++ticket;
    warning.hidden=true;
    submit.disabled=true;
    result.replaceChildren(progress());
    try {
      if (controls.timing?.active()) {
        const verified=await verifyTimingSource(ctx,controls.source());
        if (!active(id)) return;
        if (!verified) { feedback(result,{code:'rlink.stale'});return; }
      }
      const prompt=controls.prompt?.();
      const data=await ctx.query('brief',{brief,...(prompt?{prompt}:{})},ctx.signal);
      if (!active(id)) return;
      if ((sequence || lookup) && checkedSequence(data,brief,controls.source?.())) {
        if (sequence) rememberTiming(ctx.memory,data,brief);
        const actions=showSequence(result,data,ctx,controls.edit,brief);
        result.append(usageDetails(data.budget));
        if (data.stage!=='blocked') briefHandoff(result,actions,data,ctx,brief);
        if (prompt) controls.timing.offer(result,data,brief,prompt);
      }
      else if (!sequence && checkedSet(data,brief)) showSet(result,data,ctx);
      else if (lookup && checkedLookup(data,brief.id)) singlePreview(result,data,null,ctx);
      else feedback(result,{code:'rlink.stale'});
    } catch (err) {
      if (!active(id)) return;
      feedback(result,err.detail||err);
      if (lookup) result.append(note(text('lookupError')));
    } finally {
      if (active(id)) {
        submit.disabled=false;
        result.focus({preventScroll:true});
        result.scrollIntoView({block:'start'});
      }
    }
  };
}
