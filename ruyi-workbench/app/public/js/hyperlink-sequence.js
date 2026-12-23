import { el } from './util.js';
import { text, note, heading, label, numberField, group, button, badge } from './hyperlink-controls.js';
import { clipTitle, coverageDetails, stepDetails, soleLimitField, soleDetails, shortlistDetails, versionDetails } from './hyperlink-evidence.js';
import { runId, refRun } from './hyperlink-core.js';
import { styles, skeletons, inventorySource, budgetMax, reasonCodes } from './hyperlink-brief-model.js';
import { phaseActivities, sequencePresets, sequenceLayout, sequenceRequest, sampleLimit, measuredSource } from './hyperlink-sequence-model.js';
import { beatEvidence, gestureInput, gestureChoice } from './hyperlink-dialogue.js';
import { timingEditor, showTiming } from './hyperlink-timing.js';

const options=(name,pairs,value)=>{
  const control=el('select');
  control.name=name;
  for (const [key,caption] of pairs) control.add(new Option(caption,key));
  if (value!==undefined) control.value=value;
  return control;
};
const choices=(name,prefix,keys,value)=>options(name,keys.map(k=>[k,text(prefix+'.'+k)]),value);
const activity=key=>text(key==='stop'?'setStop':'activity.'+key);
const coverage=p=>text('coverage',{start:p.startFrame,end:p.endFrame-1});
const duration=frames=>text('seqFrames',{seconds:Number((frames/30).toFixed(2)),frames});
const previewNote=(frames,cap)=>text('seqPreview',{need:Math.ceil(frames/240),cap});
const optionalNumber=field=>field.value==='' && !field.validity.badInput?undefined:field.valueAsNumber;

function phaseRow(value,move) {
  const row=el('li');
  const line=el('div','hl-phase-line');
  const index=el('span','hl-sub');
  const motion=options('activity',phaseActivities.map(k=>[k,activity(k)]),value.activity);
  const seconds=numberField('briefSeconds',value.seconds,1,10);
  seconds.name='seconds';
  seconds.step='any';
  seconds.required=true;
  const gesture=gestureInput(value);
  const edit=el('div','hl-stack hl-phase-edit');
  const toggle=button('…',()=>expand(edit.hidden));
  toggle.dataset.edit='phase';
  const expand=open=>{
    edit.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
  };
  expand(false);
  line.append(index,motion,seconds,gesture,toggle);
  const bar=el('div','hl-line');
  const controls=el('div','hl-tools');
  const range=note('');
  const up=button(text('seqUp'),()=>move(row,-1));
  const down=button(text('seqDown'),()=>move(row,1));
  const remove=button(text('seqDelete'),()=>move(row,0));
  up.dataset.move='up';
  down.dataset.move='down';
  remove.dataset.move='delete';
  controls.append(up,down,remove);
  bar.append(range,controls);
  const limits=el('div','hl-brief-limit');
  const bounds=['speedMin','speedMax','stepsMin','stepsMax'].map(name=>{
    const field=numberField(name,value[name]??'',0,name.startsWith('steps')?9600:1000);
    field.name=name;
    if (name.startsWith('speed')) field.step='any';
    limits.append(label(name,field));
    return field;
  });
  const footLimits=bounds.slice(2);
  const foot=soleLimitField(value);
  bounds.push(foot);
  limits.append(label('solePhase',foot));
  const fixed=note(text('stepOnly'));
  let previous=value.previousSteps || (value.activity==='step'?['','']:null);
  function updateSteps() {
    const single=motion.value==='step';
    if (single && !previous) previous=footLimits.map(f=>f.value);
    for (const [i,input] of footLimits.entries()) {
      input.readOnly=single;
      if (single) input.value='1';
      else if (previous) input.value=previous[i];
    }
    if (!single) previous=null;
    fixed.hidden=!single;
  }
  updateSteps();
  motion.addEventListener('input',updateSteps);
  const json=el('textarea');
  json.name='constraints';
  json.rows=2;
  json.maxLength=16384;
  json.spellcheck=false;
  json.dir='ltr';
  json.value=value.json??'';
  edit.append(bar,limits,fixed,note(text('solePhaseHint')),label('seqJson',json),note(text('seqAbsolute')));
  row.append(line,edit);
  function refresh(i,n,p) {
    row.dataset.phase=index.textContent=String(i+1);
    up.disabled=i===0;
    down.disabled=i===n-1;
    remove.disabled=n===2;
    range.textContent=p?coverage(p):text('seqInvalid');
    const title=text('seqNumber',{n:i+1});
    foot.setAttribute('aria-label',title+' · '+text('solePhase'));
    for (const [field,key] of [[motion,'briefActivity'],[seconds,'briefSeconds'],[gesture,'seqGesture'],[toggle,'seqEdit']]) {
      field.setAttribute('aria-label',title+' · '+text(key));
    }
    toggle.title=title+' · '+range.textContent+' · '+text('seqEdit');
    toggle.classList.toggle('hl-phase-custom',!!json.value.trim() || bounds.some(f=>f.value!==''));
  }
  const save=()=>({activity:motion.value,seconds:seconds.value,...gestureChoice(gesture),json:json.value,
    ...(previous?{previousSteps:previous}:{}),
    ...Object.fromEntries(bounds.map(f=>[f.name,f.value]))});
  const read=()=>({activity:motion.value,seconds:seconds.valueAsNumber,...gestureChoice(gesture),json:json.value,
    ...Object.fromEntries(bounds.map(f=>[f.name,optionalNumber(f)]))});
  return {row,motion,toggle,refresh,save,read,reveal:()=>expand(true),focus:()=>{
    expand(true);
    const invalid=bounds.find((f,i)=>!f.validity.valid || i%2 && bounds[i-1].valueAsNumber>f.valueAsNumber);
    (invalid||json).focus();
  }};
}

function phaseEditor(form,memory,preset) {
  const list=el('ol','hl-phase-list');
  list.setAttribute('aria-label',text('seqOrder'));
  const legend=el('div','hl-phase-line hl-sub');
  legend.setAttribute('aria-hidden','true');
  for (const key of ['briefActivity','seqSeconds','seqGesture']) legend.append(el('span','',text(key)));
  const changed=()=>form.dispatchEvent(new Event('input'));
  const rows=[];
  const move=(row,offset)=>{
    const i=rows.findIndex(r=>r.row===row);
    if (i<0 || i+offset<0 || i+offset>=rows.length || !offset && rows.length<=2) return;
    const [entry]=rows.splice(i,1);
    if (offset) rows.splice(i+offset,0,entry);
    list.replaceChildren(...rows.map(r=>r.row));
    changed();
    (offset?entry:rows[Math.min(i,rows.length-1)]).toggle.focus();
  };
  function load() {
    const values=memory.drafts[preset.value]??sequencePresets[preset.value];
    rows.length=0;
    for (const v of values) rows.push(phaseRow(v,move));
    list.replaceChildren(...rows.map(r=>r.row));
  }
  preset.addEventListener('input',load);
  load();
  const add=button(text('seqAdd'),()=>{
    if (rows.length>=8) return;
    const entry=phaseRow({activity:'general',seconds:1},move);
    rows.push(entry);
    list.append(entry.row);
    changed();
    entry.motion.focus();
  });
  add.dataset.add='phase';
  const editor=el('div');
  editor.append(legend,list);
  function read() {
    const phases=rows.map(r=>r.read());
    const layout=sequenceLayout(phases);
    rows.forEach((entry,i)=>entry.refresh(i,rows.length,layout?.phases[i]));
    memory.drafts[preset.value]=rows.map(r=>r.save());
    add.disabled=rows.length>=8;
    return {phases,layout};
  }
  return {editor,add,read,rows};
}

function sourcePicker(ctx,item,memory) {
  const choices=new Map();
  const entries=[['',text('seqFind')]];
  for (const [name,m] of [['saved',memory.source],['current',inventorySource(item)],['A',ctx.pinned]]) {
    if (!m || choices.has(m.ref)) continue;
    choices.set(m.ref,{...m,fps:30});
    entries.push([m.ref,[text('refSource.'+name),clipTitle(m),duration(m.frames),m.run.slice(0,8)].join(' · ')]);
  }
  const picker=options('whole',entries,memory.source?.ref);
  const query=el('input');
  query.type='search';
  query.name='query';
  query.maxLength=128;
  query.placeholder=text('briefQueryHint');
  query.value=memory.fields?.query??'';
  const read=()=>{
    memory.source=choices.get(picker.value);
    query.disabled=!!memory.source;
    query.closest('label').hidden=query.disabled;
    return {source:memory.source,query:query.disabled?'':query.value};
  };
  return {picker,query,read};
}

export function sequenceControls(form,ctx,item) {
  const original=ctx.memory.sequence??={drafts:{}};
  const beats=ctx.memory.beats;
  const memory=beats?.active?beats:original;
  const values=memory.fields??{};
  const presets=Object.keys(sequencePresets);
  if (beats) presets.push('beats');
  const preset=choices('preset','seqPreset',presets,values.preset);
  if (beats) {
    // Keep the imported plan's source, checks and budget apart from the
    // user's existing presets, even across tab changes and async lookups.
    preset.addEventListener('input',event=>{
      const next=preset.value==='beats';
      if (next===beats.active) return;
      event.stopImmediatePropagation();
      beats.active=next;
      if (!next) (original.fields??={}).preset=preset.value;
      ctx.reload();
    });
  }
  const effort=options('effort',[['reuse',text('setReuse')],['stock',text('effort.stock')]],values.effort);
  const base=el('div','hl-brief-base');
  base.append(label('seqPreset',preset),label('effort',effort));
  const phases=phaseEditor(form,memory,preset);
  const summary=el('div','hl-line');
  const count=heading('');
  const total=note('');
  const meter=el('div','hl-stack hl-phase-meter');
  meter.setAttribute('role','status');
  meter.append(count,total);
  summary.append(meter,phases.add);
  const stock=sourcePicker(ctx,item,memory);
  const settings=group('seqOptions');
  const grid=el('div','hl-brief-base');
  const skeleton=options('skeleton',skeletons.map(k=>[k,k]),values.skeleton||'somaskel77');
  const style=choices('style','style',styles,values.style);
  const transition=numberField('seqBlend',values.transition??5,1,29);
  const ground=numberField('seqGround',values.groundMetres??'',-10000,10000);
  ground.name='groundMetres';
  ground.step='any';
  const foot=soleLimitField(values);
  foot.setAttribute('aria-label',text('soleWhole'));
  const shared=el('textarea');
  shared.name='wholeJson';
  shared.rows=2;
  shared.maxLength=16384;
  shared.value=values.wholeJson??'';
  shared.spellcheck=false;
  shared.dir='ltr';
  const steps=numberField('briefSteps',values.steps??24,1,1000);
  const samples=numberField('briefSamples',values.samples??1,1,8);
  for (const [name,field] of Object.entries({transition,steps,samples})) {
    field.name=name;
    field.required=true;
  }
  grid.append(label('skeleton',skeleton),label('briefStyle',style),label('seqBlend',transition),
    label('briefSteps',steps),label('briefSamples',samples),label('seqGround',ground),label('soleWhole',foot));
  const blendHelp=note('');
  settings.panel.append(label('seqWhole',stock.picker),label('briefQuery',stock.query),grid,note(text('soleHint')),blendHelp,
    label('seqShared',shared),note(text('seqSharedHelp')));
  const budget=group('briefBudget');
  const limits=el('div','hl-brief-limit');
  const fields=Object.entries(budgetMax).map(([key,max])=>{
    const field=numberField('budget.'+key,values[key]??'',0,max);
    field.name=key;
    field.placeholder=text('briefAuto');
    limits.append(label('budget.'+key,field));
    return field;
  });
  budget.panel.append(limits,note(text('briefBudgetNote')));
  form.classList.add('hl-sequence');
  form.append(base,summary,phases.editor);
  const totals=[];
  if (beats?.active && beats.plan.stepCount) {
    const grid=el('div','hl-brief-base');
    for (const key of ['wholeStepsMin','wholeStepsMax']) {
      const field=numberField(key,values[key]??'',0,9600);
      field.name=key;
      totals.push(field);
      grid.append(label(key,field));
    }
    form.append(grid,note(text('beatStepsHint')));
  }
  if (beats?.active) {
    const original=group('beatOrigins');
    original.panel.append(note(text('beatSourceNote',{track:beats.track})));
    beatEvidence(original.panel,beats.plan);
    form.append(original.wrap);
  }
  const timing=timingEditor(form,ctx,memory,true);
  form.append(settings.wrap,timing.wrap,budget.wrap);
  let params;
  function read() {
    const {phases:rows,layout}=phases.read();
    const source=stock.read();
    const editing=timing.sync(source.source,layout,optionalNumber(ground));
    const only=editing || effort.value==='stock';
    effort.disabled=effort.closest('label').hidden=budget.wrap.hidden=editing;
    const caps={};
    samples.max=String(sampleLimit(rows.length));
    for (const field of [steps,samples,transition,style,...fields]) {
      field.disabled=editing || only && field.name!=='auditions';
      field.closest('label').hidden=field.disabled;
      if (fields.includes(field) && !field.disabled && optionalNumber(field)!==undefined) caps[field.name]=field.valueAsNumber;
    }
    const wholeCounts=Object.fromEntries(totals.map(f=>[f.name,optionalNumber(f)]));
    params=sequenceRequest({phases:rows,...wholeCounts,...source,caps,skeleton:skeleton.value,effort:only?'stock':effort.value,
      groundMetres:optionalNumber(ground),soleMm:optionalNumber(foot),wholeJson:shared.value,
      style:only?'neutral':style.value,transition:only?5:transition.valueAsNumber,
      steps:only?24:steps.valueAsNumber,samples:only?1:samples.valueAsNumber});
    if (editing && params.brief) params=timing.apply(params.brief);
    memory.fields=Object.fromEntries([preset,effort,skeleton,style,transition,steps,samples,ground,foot,shared,stock.query,...fields,...totals].map(f=>[f.name,f.value]));
    count.textContent=layout?text('seqCount',{n:rows.length,time:duration(layout.frames)}):text('seqOrder');
    if (params.error) total.textContent=error();
    else {
      const {budget,samples,steps}=params.brief;
      const work=(params.brief.patch?params.brief.patch.endFrame-params.brief.patch.startFrame:layout.frames)*steps;
      const takes=budget.generations && budget.auditions?Math.min(samples,budget.candidates,Math.floor(budget.frameSteps/work)):0;
      total.textContent=text('seqTotal',{auditions:budget.auditions,frameSteps:takes*work});
    }
    blendHelp.hidden=only;
    blendHelp.textContent=text('seqBlendNote',{max:sampleLimit(rows.length)});
    if (layout && !params.error && layout.frames>240 && !only) {
      total.textContent+=' '+previewNote(layout.frames,params.brief.budget.reviews);
    }
    total.classList.toggle('hl-halt',!!params.error);
    return params.brief;
  }
  const error=()=>text(params.error||'seqInvalid',{n:params.phase+1});
  function focus(invalid) {
    if (invalid) {
      phases.rows.find(r=>r.row.contains(invalid) && invalid.closest('.hl-phase-edit'))?.reveal();
      invalid.focus();
    } else if (params.error?.startsWith('map') || params.error?.startsWith('patch')) timing.focus();
    else if (params.phase!==undefined) phases.rows[params.phase].focus();
    else if (params.error==='seqSourceMismatch') { settings.wrap.open=true;stock.picker.focus(); }
    else if (params.error==='seqWholeCheck') { settings.wrap.open=true;shared.focus(); }
    else if (params.error==='beatStepsError') totals[0]?.focus();
    else phases.rows[0].motion.focus();
  }
  const edit=problem=>{
    if (problem.reasons.includes('ground_required')) { settings.wrap.open=true;ground.focus(); }
    else phases.rows[problem.index-1]?.focus();
  };
  return {read,error,focus,source:()=>memory.source,edit,timing,prompt:()=>params?.prompt};
}

const describe=r=>text(reasonCodes.includes(r)?'briefReason.'+r:'briefUnknown');
function phaseStatus(p,measured,ctx,active) {
  const line=el('div','hl-tools');
  line.dataset.phaseResult=String(p.index);
  line.append(badge(text('analysis.'+p.status),['passed','measured'].includes(p.status)?'':'warn'));
  for (const [k,key] of [['intent','briefActivity'],['gesture','seqGesture']]) {
    if (p[k]) line.append(badge(text(key)+' · '+text('cueState.'+p[k]),p[k]==='supported'?'':'warn'));
  }
  if (p.steps!==undefined) line.append(badge(text('trialMetric.steps')+' · '+(p.steps??text('noSignal'))));
  const jump=measured && (frame=>{
    if (active()) ctx.openClip(measured.ref,measured.sha256,{...measured,start:frame,end:frame+1});
  });
  if (p.step) stepDetails(line,p.step,jump);
  soleDetails(line,p.footClearance,jump);
  if (!p.step?.stepFoot && p.stepFrames?.length) {
    const {wrap,panel}=group('stepPositions');
    const links=el('div','hl-tools');
    for (const frame of p.stepFrames) {
      const label=text('frame',{frame});
      links.append(jump?button(label,()=>jump(frame)):badge(label));
    }
    panel.append(links,note(text(p.steps>12?'stepLimited':'stepScope')));
    line.append(wrap);
  }
  return line;
}

export function showSequence(result,data,ctx,edit,request) {
  const {sequence:seq,stage,estimate:e,matches}=data;
  const active=()=>result.isConnected && !ctx.signal.aborted && ctx.current();
  const status=heading(text('briefStage.'+stage));
  status.setAttribute('role','status');
  if (stage==='blocked' || stage==='stop') status.classList.add('hl-halt');
  const work=el('div','hl-stack hl-estimate');
  const title=e.candidates?text(stage==='generate'?'briefWork':'briefPotential',{n:e.frameSteps}):text('briefNone');
  work.append(el('strong','',title),note(e.candidates?text('briefFormula',{frames:e.generatedFrames??e.frames,samples:e.candidates,steps:e.steps,cap:e.previewCap}):
    text('briefOps',data.budget.limits)),note(text('briefUnit')));
  const actions=el('div','hl-tools');
  result.replaceChildren(status);
  const blocks=data.phaseBlockers||[];
  const {limits,used}=data.budget;
  const noStock=stage==='stop' && !matches.length && !data.audition && limits.generations===0 &&
    used.auditions===0 && limits.auditions>0 && data.reasons.some(r=>['no_match','insufficient_budget'].includes(r));
  const reasons=data.reasons.slice(0,24).filter(r=>!blocks.some(p=>p.reasons.includes(r))).map(r=>
    noStock && ['no_match','insufficient_budget'].includes(r)?text('seqStockEmpty',{frames:seq.frames}):describe(r));
  for (const line of new Set(reasons)) result.append(note(line));
  result.append(work);
  if (seq.frames>240) work.append(note(previewNote(seq.frames,data.budget.limits.reviews)));
  coverageDetails(work,data);
  showTiming(result,data,ctx,request);
  const measured=measuredSource(data);
  if (stage!=='blocked') {
    if (runId(data.audition?.run)) actions.append(button(text('briefTrial'),()=>{ if (active()) ctx.history(data.audition.run); }));
    if (measured && refRun(data.candidate) && ['ready','review','resume'].includes(stage)) {
      actions.append(button(text('briefChosen'),()=>{ if (active()) ctx.openClip(measured.ref,measured.sha256,measured); }));
    }
    result.append(actions);
  }
  let picker;
  if (data.audition) {
    const name=measured?[refRun(measured.ref).slice(0,8),measured.candidate && clipTitle(measured),
      measured.sha256.slice(0,8)].filter(Boolean).join(' · '):text('trialAbsent');
    result.append(note(text('seqMeasured',{name})));
    shortlistDetails(result,data,ctx);
    versionDetails(result,data,ctx);
  } else if (matches.length && stage!=='blocked') {
    picker=options('stockClip',matches.map((m,i)=>{
      const name=m.candidate?clipTitle(m):text('briefAsset',{n:m.ref.split(':')[2]});
      return [String(i),[refRun(m.ref).slice(0,8),name,text('briefMatch',{seconds:(m.frames/30).toFixed(2),n:m.previews})].join(' · ')];
    }));
    result.append(label('briefMatches',picker),note(text('briefMatchNote')));
  }
  const list=el('ol','hl-phase-list');
  list.setAttribute('aria-label',text('seqOrder'));
  for (const p of seq.phases) {
    const row=el('li','hl-line');
    const caption=[p.index,activity(p.activity),p.hand && text('joint.'+p.hand+'-hand'),p.gesture && text('seqGesture.'+p.gesture)];
    const info=el('span','',caption.filter(Boolean).join(' · '));
    row.append(info);
    if (p.customPrompt) row.append(badge(text('seqCustom')));
    if (picker || measured) {
      const open=button(coverage(p),()=>{
        const m=measured||matches[picker.selectedIndex];
        if (!active() || !m) return;
        ctx.openClip(m.ref,m.sha256,{ref:m.ref,sha256:m.sha256,frames:m.frames,fps:m.fps,candidate:m.candidate,start:p.startFrame,end:p.endFrame});
      });
      open.dataset.openPhase=String(p.index);
      open.setAttribute('aria-label',text('seqOpen',{n:p.index,range:coverage(p)}));
      row.append(open);
    } else row.append(note(coverage(p)));
    if (data.audition) row.append(phaseStatus(data.audition.phases[p.index-1],measured,ctx,active));
    const problem=blocks.find(b=>b.index===p.index);
    if (problem) {
      for (const reason of new Set(problem.reasons.map(describe))) row.append(note(reason));
      if (edit) {
        const revise=button(text('seqFix',{n:p.index}),()=>{ if (active()) edit(problem); });
        revise.dataset.fixPhase=String(p.index);
        row.append(revise);
      }
    }
    list.append(row);
  }
  result.append(heading(text('seqCount',{n:seq.phases.length,time:duration(seq.frames)})),list,note(text('seqReview')));
  return actions;
}
