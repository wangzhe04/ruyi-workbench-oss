import { el } from './util.js';
import { text, note, heading, label, numberField, group, badge, button, progress, feedback, clipTitle } from './hyperlink-controls.js';
import { count, positive, rows, refRun, digest, runId } from './hyperlink-model.js';
import { activities, styles, purposes, skeletons, budgetMax, defaultBudget, reasonCodes, briefParams, briefConstraints, checkedBrief } from './hyperlink-brief-model.js';

const example = {
  groundMetres:0, limits:{maxPenetrationMetres:0.01},
  scene:[{joint:'right-hand',mode:'contact',position:[0.4,1.1,0.3],startFrame:30,endFrame:36,toleranceMetres:0.02}],
  space:[{joint:'body',mode:'inside',boxMin:[-1,-0.2,-1],boxMax:[1,2.2,1],radiusMetres:0.06}],
  biomechanics:{limits:[{metric:'rightElbowFlexion',minDegrees:5,maxDegrees:140,kind:'soft'}]}
};

function exampleFor(purpose,seconds) {
  const last=Math.floor(seconds*30+1e-8)-1, middle=Math.floor(last/2);
  const position=[0.4,1.1,0.3];
  switch (purpose) {
    case 'reach': return {targets:[{joint:'right-hand',frame:middle,position,toleranceMetres:.02}],
      fixedReach:[{joint:'right-hand',anchor:[.17,1.35,0],maxMetres:.65}]};
    case 'sit': return {scene:[{joint:'pelvis',mode:'contact',position:[0,.55,.1],startFrame:middle,endFrame:last+1,toleranceMetres:.03}]};
    case 'carry': return {criteria:{speedMax:1.5,grip:{distanceMetres:.4,toleranceMetres:.04,startFrame:middle,endFrame:last+1}}};
    case 'stairs': return {criteria:{riseMinMetres:.1,riseMaxMetres:.3},
      targets:[{joint:'left-foot',frame:middle,position:[-.12,.18,.3],toleranceMetres:.025}]};
    case 'passage': return {space:[{joint:'body',mode:'inside',boxMin:[-.6,-.2,-1],boxMax:[.6,2.2,3],radiusMetres:.06}],
      rootPath:[{frame:0,x:0,z:0},{frame:last,x:0,z:1.5}]};
    case 'slide': return {criteria:{displacementMinMetres:.35},rootPath:[{frame:0,x:0,z:0},{frame:last,x:.75,z:0}]};
    default: return {...example,scene:[{...example.scene[0],startFrame:middle,endFrame:middle+6}]};
  }
}

function options(name,keys,prefix,selected) {
  const control=el('select');
  control.name=name;
  for (const key of keys) control.add(new Option(text(key?prefix+key:'all'),key));
  if (keys.includes(selected)) control.value=selected;
  return control;
}

function toggle(caption,name,checked) {
  const field=el('label','hl-toggle');
  const input=el('input');
  input.name=name;
  input.type='checkbox';
  input.checked=checked;
  field.append(input,el('span','',caption));
  return field;
}

function preview(result,data,request,ctx) {
  const {stage,reasons,budget,estimate:e}=data;
  const summary=el('div','hl-stack');
  const status=heading(text('briefStage.'+stage));
  status.setAttribute('role','status');
  summary.append(status);
  for (const reason of new Set(rows(reasons,24))) {
    summary.append(note(text(reasonCodes.includes(reason)?'briefReason.'+reason:'briefUnknown')));
  }
  if (stage==='blocked' || stage==='stop') status.classList.add('hl-halt');
  const estimate=el('div','hl-stack hl-estimate');
  estimate.append(el('strong','',text(stage==='generate'?'briefWork':'briefPotential',{n:e.frameSteps})),
    note(text('briefFormula',{frames:e.frames,samples:e.candidates,steps:e.steps,cap:e.previewCap})),
    note(text('briefUnit')));
  if (request.samples>e.candidates) {
    estimate.append(badge(text('briefReduced',{asked:request.samples,available:e.candidates}),'warn'));
  }
  const details=group('briefUsage');
  const list=el('dl','hl-metrics');
  for (const key of Object.keys(budgetMax)) {
    const row=el('div');
    row.append(el('dt','',text('budget.'+key)),el('dd','',budget.used[key]+' / '+budget.limits[key]));
    list.append(row);
  }
  details.panel.append(list);
  result.replaceChildren(summary,estimate,details.wrap);
  if (stage==='blocked') return;
  const active=()=>result.isConnected && !ctx.signal.aborted && ctx.current();
  if (runId(data.audition?.run)) {
    const trial=button(text('briefTrial'),()=>{ if (active()) ctx.history(data.audition.run); });
    result.append(trial);
  }
  if (refRun(data.candidate) && ['ready','review','resume'].includes(stage)) {
    result.append(button(text('briefChosen'),()=>{ if (active()) ctx.openClip(data.candidate); }));
  }
  const matches=rows(data.matches,12).filter(m=>refRun(m?.ref) && positive(m.frames) && positive(m.fps) &&
    (m.sha256===undefined || digest(m.sha256)) &&
    count(m.previews) && m.verified===false);
  if (matches.length) {
    const group=el('section','hl-stack');
    group.append(heading(text('briefMatches')),note(text('briefMatchNote')));
    for (const m of matches) {
      const row=el('div','hl-line');
      const id=refRun(m.ref).slice(0,8)+' · '+(positive(m.candidate) && m.candidate<=8?clipTitle(m):text('briefAsset',{n:m.ref.split(':')[2]}));
      const open=button(text('briefView',{id}),()=>{ if (active()) ctx.openClip(m.ref,m.sha256); });
      open.dataset.match=m.ref;
      row.append(open,badge(text('briefMatch',{seconds:(m.frames/m.fps).toFixed(2),n:m.previews})));
      group.append(row);
    }
    result.append(group);
  }
  const expected={generate:'kimodo_generate',audition:'motion_audition',repair:'motion_compose',
    review:'kimodo_review',resume:'kimodo_status'}[stage];
  if (expected && data.next?.tool===expected) {
    const draft=button(text('briefDraftBtn'),()=>{
      if (active() && result.contains(draft)) ctx.draft(text('briefDraft',{id:data.briefId}));
    });
    draft.dataset.draft='brief';
    result.append(draft,note(text('briefLifetime')));
  }
}

// A preflight only projects local evidence. Returned tool arguments, arbitrary
// reasons and authored constraint text never become executable UI or a draft.
// An explicit review draft passes only the validated brief ID.
export function renderBrief(host,ctx,item,memory) {
  const {signal}=ctx;
  const active=()=>!signal.aborted && host.isConnected && ctx.current();
  const wrap=el('div','hl-timeline hl-brief');
  const form=el('form','hl-stack');
  form.autocomplete='off';
  form.noValidate=true;
  const result=el('section','hl-stack hl-channel hl-brief-result');
  result.setAttribute('aria-label',text('briefReport'));
  result.tabIndex=-1;
  const values=memory.fields || {};
  const input=(name,initial,min,max,key=name)=>{
    const field=numberField(key,values[name]??initial,min,max);
    field.name=name;
    field.required=name!=='frameSteps';
    return field;
  };
  const top=el('div','hl-stack');
  top.append(heading(text('briefTitle')),note(text('briefIntro')));
  const base=el('div','hl-brief-base');
  const seconds=input('seconds',2,1,10,'briefSeconds');
  const purpose=options('purpose',purposes,'purpose.',values.purpose);
  const goal=note('');
  seconds.step='any';
  base.append(label('briefActivity',options('activity',activities,'activity.',values.activity)),
    label('briefStyle',options('style',styles,'style.',values.style)),
    label('briefPurpose',purpose),
    label('briefSeconds',seconds),label('briefSamples',input('samples',2,1,8,'briefSamples')),
    label('briefSteps',input('steps',24,1,1000,'briefSteps')));
  const query=el('input');
  query.name='query';
  query.type='search';
  query.maxLength=128;
  query.placeholder=text('briefQueryHint');
  query.value=values.query||'';
  form.append(top,base,goal,label('briefQuery',query));
  if (item) {
    const name=clipTitle(item)+' · '+item.run.slice(0,8);
    form.append(toggle(text('briefUse',{name}),'reuse',memory.ref===item.ref && memory.sha===item.sha256));
  }
  const budget=group('briefBudget');
  const fields=el('div','hl-brief-limit');
  for (const [key,limit] of Object.entries(budgetMax)) {
    const field=input(key,defaultBudget[key]??'',0,limit,'budget.'+key);
    if (key==='frameSteps') field.placeholder=text('briefAuto');
    fields.append(label('budget.'+key,field));
  }
  budget.panel.append(fields,note(text('briefBudgetNote')));
  const advanced=group('briefAdvanced');
  const skeleton=el('select');
  skeleton.name='skeleton';
  skeleton.add(new Option(text('briefSkeleton'),''));
  for (const id of skeletons) skeleton.add(new Option(id,id));
  skeleton.value=values.skeleton||'';
  const kinds=el('div','hl-tools');
  kinds.append(label('skeleton',skeleton),label('loopMode',options('loopMode',['','travel','inPlace'],'root.',values.loopMode)));
  const json=el('textarea');
  json.name='constraints';
  json.rows=6;
  json.maxLength=16384;
  json.spellcheck=false;
  json.value=values.constraints||'';
  const edit=el('div','hl-tools');
  const sample=button(text('briefExample'),()=>{
    if (json.value.trim()) return;
    json.value=JSON.stringify(exampleFor(purpose.value,seconds.checkValidity()?seconds.valueAsNumber:2),null,2);
    changed();
  });
  const clear=button(text('briefClear'),()=>{ json.value=''; changed(); });
  edit.append(sample,clear);
  advanced.panel.append(kinds,toggle(text('briefConstrained'),'constrained',values.constrained===true),
    toggle(text('briefLock'),'lockFeet',values.lockFeet===true),
    label('briefJson',json),edit,note(text('briefJsonNote')));
  const submit=button(text('briefRun'),null,'primary');
  submit.type='submit';
  const warning=note('');
  warning.setAttribute('role','alert');
  warning.hidden=true;
  form.append(budget.wrap,advanced.wrap,warning,submit);
  wrap.append(form,result);
  host.append(wrap);
  let ticket=0;
  function changed() {
    ++ticket;
    submit.disabled=false;
    warning.hidden=true;
    sample.disabled=!!json.value.trim();
    clear.disabled=!json.value;
    const fields={};
    for (const f of form.elements) if (f.name) fields[f.name]=f.type==='checkbox'?f.checked:f.value;
    memory.fields=fields;
    memory.ref=fields.reuse?item?.ref:null;
    memory.sha=fields.reuse?item?.sha256:null;
    query.disabled=!!memory.ref;
    goal.hidden=purpose.value==='general';
    goal.textContent=goal.hidden?'':text('purposeTip.'+purpose.value);
    result.replaceChildren(heading(text('briefReport')),note(text('briefWait')));
  }
  changed();
  form.addEventListener('input',changed);
  form.onsubmit=async event=>{
    event.preventDefault();
    if (!active() || submit.disabled) return;
    changed();
    const v=memory.fields;
    const number=name=>form.elements.namedItem(name).valueAsNumber;
    const limits={};
    for (const key of Object.keys(budgetMax)) {
      if (key!=='frameSteps' || v[key]!=='' || form.elements.namedItem(key).validity.badInput) limits[key]=number(key);
    }
    const brief=briefParams({...v,ref:memory.ref,query:memory.ref?'':v.query.trim(),skeleton:v.skeleton.trim(),
      steps:number('steps'),samples:number('samples'),seconds:number('seconds'),budget:limits});
    if (!brief || !form.checkValidity()) {
      const invalid=form.querySelector(':invalid');
      const badJSON=!briefConstraints(json.value,seconds.valueAsNumber,v.loopMode);
      const field=invalid || (badJSON?json:skeleton);
      const parent=field.closest('details');
      if (parent) parent.open=true;
      warning.textContent=text(badJSON?'briefBadJson':'briefBad');
      warning.hidden=false;
      field.focus();
      return;
    }
    const id=++ticket;
    submit.disabled=true;
    result.replaceChildren(progress());
    try {
      const data=await ctx.query('brief',{brief},signal);
      if (id!==ticket || !active()) return;
      if (!checkedBrief(data,brief)) throw new Error();
      preview(result,data,brief,ctx);
    } catch (err) {
      if (id!==ticket || !active()) return;
      feedback(result,err.detail || err);
    } finally {
      if (id===ticket && active()) {
        submit.disabled=false;
        result.focus({preventScroll:true});
        result.scrollIntoView({block:'nearest'});
      }
    }
  };
}
