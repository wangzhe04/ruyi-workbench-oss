import { el } from './util.js';
import { text, note, heading, label, numberField, group, badge, button, progress, feedback, projectCopyButton } from './hyperlink-controls.js';
import { clipTitle, coverageDetails, soleFields, shortlistDetails, versionDetails } from './hyperlink-evidence.js';
import { positive, rows, refRun, runId } from './hyperlink-core.js';
import { briefHandoff, usageDetails, renderBriefList } from './hyperlink-set.js';
import { timingEditor, showTiming, verifyTimingSource } from './hyperlink-timing.js';
import { projectCopyText, activities, styles, purposes, skeletons, budgetMax, defaultBudget, efforts, presetLimits, reasonCodes, briefParams, briefConstraints,
  checkedBrief, referenceSource, referenceProblem, referenceProof, shortlistValid, cueKeys, cueBounds, cueConstraints,
  routeModes, routeSettings, directionKeys, soleParams
} from './hyperlink-brief-model.js';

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
    case 'carry': return {criteria:{speedMax:1.5,grip:{distanceMetres:.4,toleranceMetres:.04,startFrame:middle,endFrame:last+1},
      carriedBox:{anchor:'both-hands',sizeMetres:[.4,.3,.35],offsetMetres:[0,-.1,.1],startFrame:middle,endFrame:last+1,
        obstacles:[{boxMin:[.7,0,.3],boxMax:[.9,1.2,1]}]}}};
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

function routePlot(host,path,linear) {
  const make=(tag,attrs)=>{
    const shape=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [key,v] of Object.entries(attrs)) shape.setAttribute(key,String(v));
    return shape;
  };
  const axes=['x','z'].map(k=>path.map(p=>p[k]));
  const [mx,mz]=axes.map(ns=>(Math.min(...ns)+Math.max(...ns))/2);
  const [dx,dz]=axes.map(ns=>Math.max(...ns)-Math.min(...ns));
  const scale=1/Math.max(dx/130,dz/70,1e-8);
  const points=path.map(p=>[75+(p.x-mx)*scale,45-(p.z-mz)*scale]);
  const svg=make('svg',{viewBox:'0 0 150 90','aria-hidden':'true'});
  svg.append(make('polyline',{fill:'none',stroke:'currentColor','stroke-width':2,
    points:points.map(pair=>pair.join(',')).join(' '),'stroke-dasharray':linear?'none':'4 3'}));
  points.forEach(([x,y],i)=>{
    if (i===points.length-1) svg.append(make('path',{fill:'currentColor',d:'M '+x+' '+(y-4)+' l 4 4 -4 4 -4 -4 Z'}));
    else svg.append(make('circle',{cx:x,cy:y,r:i?3:6,fill:'var(--panel-2)',stroke:'currentColor','stroke-width':2}));
  });
  const length=path.reduce((n,p,i)=>i?n+Math.hypot(p.x-path[i-1].x,p.z-path[i-1].z):0,0);
  const caption=el('div','hl-stack');
  caption.append(el('strong','',text('routeLength',{n:Number(length.toFixed(3))})),
    note(text('routeMap',{frames:path.map(p=>p.frame).join(' → ')})));
  host.replaceChildren(svg,caption);
}

function pathEditor(values,seconds) {
  const {wrap,panel}=group('routeTitle');
  const marker=badge('');
  wrap.firstChild.append(' ',marker);
  const mode=options('routeMode',routeModes,'routeMode.',values.routeMode);
  const controls=new Map();
  const make=(key,value,min=-10000,max=10000)=>{
    const input=numberField('routeField.'+key,values[key]??value,min,max);
    input.name=key;
    input.step='any';
    controls.set(key,input);
    return label('routeField.'+key,input);
  };
  const pair=el('div','hl-tools hl-brief-lookup');
  const tolerance=make('toleranceCm','',0,100000);
  pair.append(label('routeMode',mode),tolerance);
  const grid=el('div','hl-brief-limit');
  for (const axis of ['X','Z']) grid.append(make('from'+axis,0),make('via'+axis,''),make('to'+axis,''));
  const help=note('');
  const plot=el('div','hl-route-plot');
  panel.append(pair,help,grid,plot);
  const read=()=>{
    const v={mode:mode.value};
    for (const [key,input] of controls) if (!input.disabled && input.value!=='') v[key]=input.valueAsNumber;
    return v;
  };
  function update() {
    const active=mode.value!=='off';
    const check=['keys','linear'].includes(mode.value);
    marker.hidden=grid.hidden=!active;
    marker.textContent=active?text('routeMode.'+mode.value):'';
    help.textContent=text('routeHint.'+mode.value);
    tolerance.hidden=!check;
    const via=!!(controls.get('viaX').value || controls.get('viaZ').value);
    for (const [key,input] of controls) {
      input.disabled=!active || key==='toleranceCm' && !check;
      input.required=!input.disabled && (!key.startsWith('via') || via);
    }
    const route=routeSettings(read(),seconds.valueAsNumber);
    plot.hidden=!route?.rootPath;
    if (!plot.hidden) routePlot(plot,route.rootPath,mode.value==='linear');
    else plot.replaceChildren();
  }
  return {wrap,read,update};
}

function copyReport(result,active,data,request) {
  const actions=el('div','hl-tools');
  if (!request) return actions;
  const copied=el('div','hl-stack');
  copied.setAttribute('role','status');
  const copy=projectCopyButton({kind:'brief',data,request},copied,active,projectCopyText);
  actions.append(copy);
  result.append(actions,copied);
  return actions;
}

function preview(result,data,request,ctx) {
  const {stage,reasons,budget,estimate:e}=data;
  const summary=el('div','hl-stack');
  const status=heading(text('briefStage.'+stage));
  status.setAttribute('role','status');
  summary.append(status);
  const explanations=[...new Set(rows(reasons,24).map(r=>text(reasonCodes.includes(r)?'briefReason.'+r:'briefUnknown')))];
  for (const line of explanations) summary.append(note(line));
  if (stage==='blocked' || stage==='stop') status.classList.add('hl-halt');
  const route=request?.criteria?.trajectoryXZ;
  if (request?.rootPath || route) {
    const mode=route?.mode??(request.pathToleranceMetres===undefined?'guide':request.pathMode??'keys');
    const tolerance=route?.toleranceMetres??request.pathToleranceMetres;
    summary.append(note(text('routeMode.'+mode)+' · '+(mode==='guide'?text('routeUnverified'):
      text('routeReview',{n:(route?.points||request.rootPath).length,value:Number((tolerance*100).toFixed(6))}))));
  }
  if (data.reference) {
    const advisory=note(text('briefAdvisory',{hash:data.reference.sha256.slice(0,8)}));
    advisory.dataset.reference=data.reference.ref;
    summary.append(advisory);
  }
  const estimate=el('div','hl-stack hl-estimate');
  const work=e.candidates?text(stage==='generate'?'briefWork':'briefPotential',{n:e.frameSteps}):text('briefNone');
  const operations=text('briefOps',{auditions:budget.limits.auditions,repairs:budget.limits.repairs,reviews:budget.limits.reviews});
  estimate.append(el('strong','',work));
  estimate.append(note(e.candidates?text('briefFormula',{frames:e.generatedFrames??e.frames,samples:e.candidates,steps:e.steps,cap:e.previewCap}):operations));
  estimate.append(note(text('briefUnit')));
  coverageDetails(estimate,data);
  if (e.candidates && request?.samples>e.candidates) {
    estimate.append(badge(text('briefReduced',{asked:request.samples,available:e.candidates}),'warn'));
  }
  result.replaceChildren(summary,estimate,usageDetails(budget));
  showTiming(result,data,ctx,request);
  shortlistDetails(result,data,ctx);
  versionDetails(result,data,ctx);
  const active=()=>result.isConnected && !ctx.signal.aborted && ctx.current();
  if (stage==='blocked') { copyReport(result,active,data,request); return; }
  if (runId(data.audition?.run)) {
    const trial=button(text('briefTrial'),()=>{ if (active()) ctx.history(data.audition.run); });
    result.append(trial);
  }
  if (refRun(data.candidate) && ['ready','review','resume'].includes(stage)) {
    result.append(button(text('briefChosen'),()=>{ if (active()) ctx.openClip(data.candidate); }));
  }
  const matches=data.matches;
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
  const actions=copyReport(result,active,data,request);
  if (!request) result.append(actions);
  briefHandoff(result,actions,data,ctx,request);
}

// A preflight only projects local evidence. Returned tool arguments, arbitrary
// reasons and authored constraint text never become executable UI or a draft.
// An explicit review draft passes only the validated brief ID.
export function renderBrief(host,ctx,item,memory) {
  const modes=el('div','hl-tools hl-brief-modes');
  modes.setAttribute('role','group');
  modes.setAttribute('aria-label',text('briefModes'));
  const tabs=new Map();
  let current;
  ctx.signal.addEventListener('abort',()=>current?.abort(),{once:true});
  const show=(mode,refresh=false)=>{
    if (ctx.signal.aborted || !ctx.current() || !refresh && mode===memory.mode && current) return;
    current?.abort();
    current=new AbortController();
    memory.mode=mode;
    for (const [key,tab] of tabs) tab.setAttribute('aria-pressed',String(mode===key));
    host.querySelector('.hl-brief')?.remove();
    const local={...ctx,memory,signal:current.signal,reload:()=>show(mode,true),openSequence:()=>{
      show('sequence',true);
      host.querySelector('[data-time=mapOut]')?.focus();
    }};
    if (mode==='ask') renderAsk(host,local,item,memory);
    else if (mode==='single') renderSingle(host,local,item,memory);
    else renderBriefList(host,local,mode,preview,item);
    if (refresh) host.querySelector('.hl-sequence [name=preset]')?.focus();
  };
  for (const key of ['ask','single','set','sequence','lookup']) {
    const tab=button(text('briefMode.'+key),()=>show(key));
    tab.dataset.mode=key;
    tabs.set(key,tab);
    modes.append(tab);
  }
  host.append(modes);
  show(memory.mode||'ask');
}

// The short way: say what the character does. The agent plans, makes and checks the motion.
const examples=['chair','car','sword','wave'];
function renderAsk(host,ctx,item,memory) {
  const wrap=el('div','hl-timeline hl-brief hl-ask'), form=el('form','hl-stack'), box=el('textarea'), seconds=numberField('briefSeconds',memory.askSeconds ?? '',1,60), ideas=el('div','hl-tools'), like=item?toggle(text('ask.like',{name:clipTitle(item)}),'like',false):null;
  box.name='what';
  box.rows=4;
  box.maxLength=2000;
  box.placeholder=text('ask.placeholder');
  box.setAttribute('aria-label',text('ask.what'));
  box.value=memory.ask || '';
  box.oninput=()=>{ memory.ask=box.value; go.disabled=!box.value.trim(); };
  seconds.name='askSeconds';
  seconds.placeholder=text('ask.anyLength');
  seconds.oninput=()=>{ memory.askSeconds=seconds.value; };
  for (const key of examples) ideas.append(button(text('ask.example.'+key),()=>{ box.value=memory.ask=text('ask.example.'+key); go.disabled=false; box.dispatchEvent(new Event('input',{bubbles:true})); box.focus(); }));
  const go=button(text('ask.go'),null,'primary');
  go.type='submit';
  go.disabled=!box.value.trim();
  form.append(heading(text('ask.what')),box,note(text('ask.ideas')),ideas,label('ask.length',seconds));
  if (like) form.append(like);
  form.append(go,note(text('ask.hint')));
  form.onsubmit=event=>{
    event.preventDefault();
    const what=box.value.trim(), n=seconds.valueAsNumber;
    if (!what) return;
    const parts=[text('ask.draft',{what})];
    if (Number.isFinite(n) && n>=1 && n<=60) parts.push(text('ask.draftLength',{n}));
    if (like?.querySelector('input').checked) parts.push(text('ask.draftLike',{ref:item.ref}));
    ctx.draft(parts.join('\n'));
  };
  wrap.append(form);
  host.append(wrap);
}

function renderSingle(host,ctx,item,memory) {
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
  const lookup=el('div','hl-tools hl-brief-lookup');
  const effort=options('effort',efforts,'effort.',values.effort);
  const effect=note('');
  effect.setAttribute('role','status');
  lookup.append(label('briefQuery',query),label('effort',effort));
  form.append(top,base,goal,lookup,effect);
  if (item) {
    const name=clipTitle(item)+' · '+item.run.slice(0,8);
    form.append(toggle(text('briefUse',{name}),'reuse',memory.ref===item.ref && memory.sha===item.sha256));
  }
  const timing=timingEditor(form,ctx,memory,false);
  form.append(timing.wrap);
  const cues=group('cueLimits');
  const cueGrid=el('div','hl-brief-limit');
  const directionGrid=el('div','hl-tools');
  const directionChip=badge(text('directionSet'));
  const controls=[];
  for (const [key,[low,high]] of Object.entries(cueBounds)) {
    const scale=key.endsWith('Fraction')?100:1;
    const control=numberField('cueLimit.'+key,values[key]??'',low*scale,high*scale);
    control.name=key;
    control.step='any';
    const holder=label('cueLimit.'+key,control);
    const direction=directionKeys.includes(key);
    (direction?directionGrid:cueGrid).append(holder);
    controls.push({key,control,holder,direction});
  }
  const cueCount=badge('');
  cues.wrap.firstChild.append(' ',cueCount);
  const cueHelp=note('');
  cues.panel.append(cueGrid,cueHelp);
  form.append(cues.wrap);
  const path=pathEditor(values,seconds);
  const foot=soleFields(values);
  form.append(path.wrap,foot.wrap);
  const budget=group('briefBudget');
  const fields=el('div','hl-brief-limit');
  for (const [key,limit] of Object.entries(budgetMax)) {
    const field=input(key,defaultBudget[key]??'',0,limit,'budget.'+key);
    if (key==='frameSteps') field.placeholder=text('briefAuto');
    fields.append(label('budget.'+key,field));
  }
  budget.panel.append(fields,note(text('briefBudgetNote')));
  const advanced=group('briefAdvanced');
  const reference=el('select');
  reference.name='referenceRef';
  reference.add(new Option(text('briefNoReference'),''));
  const choices=new Map();
  for (const [name,source] of [['A',ctx.pinned],['current',referenceSource(item)],['saved',memory.reference]]) {
    if (!source || choices.has(source.ref)) continue;
    const title=text('refSource.'+name)+' · '+clipTitle(source)+' · '+source.run.slice(0,8);
    choices.set(source.ref,source);
    reference.add(new Option(title,source.ref));
  }
  const remembered=memory.reference && choices.get(memory.reference.ref);
  if (remembered && remembered.sha256===memory.reference.sha256) reference.value=remembered.ref;
  reference.disabled=!choices.size;
  const referenceLabel=label('briefReference',reference);
  const referenceInfo=note(text(choices.size?'referenceHelp':'referenceNeed'));
  const referenceChip=badge('');
  advanced.wrap.firstChild.append(' ',referenceChip,' ',directionChip);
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
    json.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const clear=button(text('briefClear'),()=>{ json.value=''; json.dispatchEvent(new Event('input',{bubbles:true})); });
  edit.append(sample,clear);
  advanced.panel.append(referenceLabel,referenceInfo,kinds,directionGrid,note(text('directionInput')),
    toggle(text('briefConstrained'),'constrained',values.constrained===true),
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
  const field=name=>form.elements.namedItem(name);
  const number=name=>field(name).valueAsNumber;
  const limitNames=Object.keys(budgetMax);
  const configured=()=>Object.fromEntries(limitNames
    .filter(key=>key!=='frameSteps' || field(key).value!=='' || field(key).validity.badInput)
    .map(key=>[key,number(key)]));
  const budgetFields=['samples',...limitNames].map(field);
  const lockPreset=()=>{
    for (const input of budgetFields) input.readOnly=effort.value!=='custom';
    for (const key of ['samples','steps']) field(key).closest('label').hidden=effort.value==='stock';
    effect.hidden=effort.value==='custom';
    effect.textContent=effect.hidden?'':text('effortHint.'+effort.value);
  };
  lockPreset();
  effort.addEventListener('input',()=>{
    const original=memory.customLimits || {samples:number('samples'),budget:configured()};
    const adjusted=presetLimits(effort.value,original);
    if (!adjusted) { effort.value='custom'; return; }
    memory.customLimits=effort.value==='custom'?null:original;
    field('samples').value=adjusted.samples;
    for (const key of limitNames) field(key).value=adjusted.budget[key]??'';
    lockPreset();
  });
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
    path.update();
    const keys=Object.hasOwn(cueKeys,fields.activity)?cueKeys[fields.activity]:[];
    cues.wrap.hidden=!keys.length;
    let required=0;
    directionChip.hidden=!directionKeys.some(key=>fields[key]!=='');
    for (const {key,control,holder,direction} of controls) {
      if (direction) continue;
      holder.hidden=control.disabled=!keys.includes(key);
      if (!control.disabled && control.value) ++required;
    }
    cueHelp.textContent=keys.length?text('cueHelp.'+fields.activity):'';
    cueCount.hidden=required===0;
    cueCount.textContent=text('cueLimitCount',{n:required});
    memory.ref=fields.reuse?item?.ref:null;
    memory.sha=fields.reuse?item?.sha256:null;
    const editing=timing.sync(memory.ref?referenceSource(item):null,null,
      foot.read().groundMetres??briefConstraints(json.value,seconds.valueAsNumber,fields.loopMode)?.groundMetres);
    lockPreset();
    for (const input of [...budgetFields,field('steps')]) input.disabled=editing;
    effort.closest('label').hidden=budget.wrap.hidden=editing;
    effort.disabled=editing || budgetFields.some(input=>!input.validity.valid) || !field('steps').validity.valid;
    if (editing) {
      effect.hidden=true;
      for (const key of ['samples','steps']) field(key).closest('label').hidden=true;
    }
    memory.reference=choices.get(reference.value);
    referenceChip.hidden=!memory.reference;
    referenceChip.textContent=memory.reference?clipTitle(memory.reference)+' · '+memory.reference.run.slice(0,6):'';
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
    const source=memory.reference;
    const problem=referenceProblem(source,memory.ref?item:null,v.skeleton);
    if (problem || reference.value && !source) {
      warning.textContent=text('briefReason.'+(problem||'reference_unavailable'));
      referenceLabel.after(warning);
      warning.hidden=false;
      advanced.wrap.open=true;
      reference.focus();
      return;
    }
    if (effort.value==='stock' && !memory.ref && !v.query.trim() && v.activity==='general' && v.purpose==='general') {
      warning.textContent=text('stockNeedsSource');
      lookup.after(warning);
      warning.hidden=false;
      query.focus();
      return;
    }
    const editing=timing.active();
    const limits=editing?{samples:1,budget:defaultBudget}:
      presetLimits(effort.value,memory.customLimits||{samples:number('samples'),budget:configured()});
    const cueValues=Object.fromEntries(controls.filter(({control})=>!control.disabled && control.value!=='')
      .map(({key,control})=>[key,control.valueAsNumber]));
    const sole=foot.read();
    let brief=limits && briefParams({...v,...limits,...sole,cues:cueValues,route:path.read(),ref:memory.ref,query:memory.ref?'':v.query.trim(),
      skeleton:v.skeleton.trim(),steps:editing?24:number('steps'),seconds:number('seconds')});
    let prompt;
    if (brief && editing) {
      const local=timing.apply(brief);
      const invalid=timing.wrap.querySelector(':invalid');
      if (local.error || invalid) {
        warning.textContent=text(local.error||'mapInvalid');
        timing.wrap.after(warning);
        warning.hidden=false;
        timing.focus(invalid);
        return;
      }
      brief=local.brief;
      prompt=local.prompt;
    }
    if (!brief || !form.checkValidity()) {
      const invalid=form.querySelector(':invalid');
      const parsed=briefConstraints(json.value,seconds.valueAsNumber,v.loopMode);
      const directionOrder=cueValues.forwardMinFraction>cueValues.forwardMaxFraction;
      // Like the route check: report a field's own error before a cross-field disagreement.
      const soleConflict=parsed && !invalid && !directionOrder && !soleParams(parsed,sole.soleMm,sole.groundMetres);
      const conflict=parsed && !cueConstraints(v.activity,cueValues,parsed.criteria);
      const routeConflict=parsed && !invalid && !routeSettings(path.read(),seconds.valueAsNumber,parsed);
      const target=invalid || (directionOrder?field('forwardMaxFraction'):!parsed || conflict || routeConflict || soleConflict?json:skeleton);
      const parent=target.closest('details');
      if (parent) parent.open=true;
      if (conflict && !directionOrder && !cues.wrap.hidden) cues.wrap.open=true;
      if (routeConflict) path.wrap.open=true;
      if (soleConflict) foot.wrap.open=true;
      const error=foot.wrap.contains(target)?'soleInvalid':soleConflict?'soleConflict':
        directionGrid.contains(target)?'directionInvalid':invalid && path.wrap.contains(invalid)?'routeBad':routeConflict?'routeConflict':
        invalid && cueGrid.contains(invalid)?'cueLimitBad':conflict?'cueLimitConflict':!parsed?'briefBadJson':'briefBad';
      warning.textContent=text(error);
      target.closest('label')?.after(warning);
      warning.hidden=false;
      target.focus();
      return;
    }
    const id=++ticket;
    submit.disabled=true;
    result.replaceChildren(progress());
    try {
      if (editing) {
        const verified=await verifyTimingSource(ctx,referenceSource(item));
        if (id!==ticket || !active()) return;
        if (!verified) { feedback(result,{code:'rlink.stale'});return; }
      }
      if (source) {
        // A previously selected reference can outlive the library page it
        // came from. Recheck its exact identity before binding a new plan.
        const page=await ctx.query('library',{run:source.run,query:source.ref,limit:40},signal);
        if (id!==ticket || !active()) return;
        const exact=rows(page.items).map(referenceSource).filter(m=>m?.ref===source.ref);
        if (exact.length!==1 || exact[0].sha256!==source.sha256 || exact[0].skeleton!==source.skeleton ||
            exact[0].frames!==source.frames || exact[0].candidate!==source.candidate) {
          const unavailable=note(text('briefReason.reference_unavailable'));
          unavailable.setAttribute('role','alert');
          result.replaceChildren(unavailable);
          return;
        }
      }
      const data=await ctx.query('brief',{brief,...(prompt?{prompt}:{})},signal);
      if (id!==ticket || !active()) return;
      if (!checkedBrief(data,brief)) throw new Error();
      if (!referenceProof(data,source) || data.stage!=='blocked' && !shortlistValid(data.matches,brief.refs?item:null,source)) {
        feedback(result,{code:'rlink.stale'});
        return;
      }
      preview(result,data,brief,ctx);
      if (prompt) timing.offer(result,data,brief,prompt);
    } catch (err) {
      if (id!==ticket || !active()) return;
      feedback(result,err.detail || err);
    } finally {
      if (id===ticket && active()) {
        submit.disabled=false;
        result.focus({preventScroll:true});
        result.scrollIntoView({block:'start'});
      }
    }
  };
}
