import { el } from './util.js';
import { apiErrorInfo } from './net.js';
import { rows, count, timedLayer } from './hyperlink-core.js';
import { text, note, heading, button, badge, group, numberField, label, progress, feedback } from './hyperlink-controls.js';
import { gestures } from './hyperlink-sequence-model.js';
import { beatEdges, beatIssues, checkedBeats } from './hyperlink-dialogue-model.js';

const signed=n=>(n>0?'+':'')+n;
const lane=n=>text('laneIndex',{n:n+1});
const edgeTitle=b=>text('beatEdge',{n:b.cueIndex+1,edge:text(b.edge==='start'?'cueStart':'cueEnd'),ms:b.cueMs});
const actionName=k=>text(k==='step'?'beatStep':k==='pause'?'beatPause':'seqGesture.'+k);
const intent=b=>b.hand?text('seqHand.'+b.hand,{name:actionName(b.action)}):actionName(b.action);

// A single choice names both the gesture and its side. Clearing a gesture
// or switching to head motion also clears the side without a hidden default.
export function gestureInput(value,beats=false) {
  const control=el('select');
  control.name=beats?'action':'gesture';
  if (beats) {
    for (const kind of ['step','pause']) control.add(new Option(actionName(kind),kind));
  } else control.add(new Option(text('seqNone'),''));
  control.add(new Option(actionName('look-up'),'look-up'));
  for (const hand of ['right','left']) {
    const group=el('optgroup');
    group.label=text('joint.'+hand+'-hand');
    for (const kind of gestures.filter(k=>k!=='look-up')) {
      const title=intent({action:kind,hand});
      const item=new Option(title,hand==='right'?kind:'left:'+kind);
      item.title=group.label+' · '+actionName(kind);
      group.append(item);
    }
    control.append(group);
  }
  control.value=value.gesture?(value.hand==='left'?'left:':'')+value.gesture:'';
  return control;
}

export function gestureChoice(input) {
  const selected=input.value;
  if (!selected || ['look-up','step','pause'].includes(selected)) return {gesture:selected||undefined};
  return {gesture:selected.replace(/^left:/,''),hand:selected.startsWith('left:')?'left':'right'};
}

export function beatEvidence(host,p) {
  const summary=el('div','hl-tools');
  summary.append(badge(text('precision.'+p.precision)),note(lane(p.cueLayer)+' · '+text('revision',{n:p.revision})),
    note(text('times',{start:p.startMs,end:p.endMs})+' · '+text('seqFrames',{seconds:Number((p.frames/30).toFixed(2)),frames:p.frames})));
  host.append(summary,note(text('beatVerify')));
  const list=el('ol','hl-jobs');
  if (p.beats[0].sourceFrame) {
    const row=el('li','hl-line');
    row.append(heading(text('beatLead')),note(text('coverage',{start:0,end:p.beats[0].sourceFrame-1})));
    list.append(row);
  }
  for (const [i,b] of p.beats.entries()) {
    const row=el('li','hl-line');
    const info=el('div','hl-stack');
    info.append(el('strong','',text('beatNumber',{n:i+1})+' · '+intent(b)),
      note(edgeTitle(b)+' · '+text('beatClock',{by:signed(b.offsetMs),to:b.targetMs})));
    const numbers=el('div','hl-tools');
    numbers.append(note(text('coverage',{start:b.sourceFrame,end:b.endFrame-1})),badge(text('pointError',{ms:signed(b.errorMs)})));
    row.append(info,numbers);
    list.append(row);
  }
  host.append(list);
}

function beatRow(edges,index,kind,drop) {
  const row=el('li','hl-beat-row');
  const n=el('span','hl-sub');
  const boundary=el('select');
  boundary.name='boundary';
  for (const [i,edge] of edges.entries()) boundary.add(new Option(edgeTitle(edge),String(i)));
  boundary.selectedIndex=index;
  const action=gestureInput({gesture:kind},true);
  const offset=numberField('alignOffset',0,-60000,60000);
  offset.name='offsetMs';
  offset.required=true;
  const remove=button('×',()=>drop(row));
  row.append(n,boundary,action,offset,remove);
  function update(i,total) {
    n.textContent=row.dataset.beat=String(i+1);
    const key=text('beatNumber',{n:i+1});
    for (const [field,name] of [[boundary,'beatBoundary'],[action,'beatAction'],[offset,'alignOffset'],[remove,'seqDelete']]) {
      field.title=key+' · '+text(name);
      field.setAttribute('aria-label',field.title);
    }
    remove.disabled=total<=2;
  }
  const read=()=>{
    const {cueIndex,edge}=edges[boundary.selectedIndex];
    const {gesture,hand}=gestureChoice(action);
    return {cueIndex,edge,action:gesture,...(hand?{hand}:{}),offsetMs:offset.valueAsNumber};
  };
  return {row,boundary,offset,update,read};
}

// This is a planning surface. It cannot commit a track or launch a job.
// Changing an input invalidates the result, including pending HTTP requests.
export function mountBeatPlanner(host,data,ctx) {
  if (!ctx.openBeats) return;
  const sources=rows(data.tracks,48).filter(s=>timedLayer(s) && beatEdges(s).length);
  if (!sources.length) return;
  const {wrap,panel}=group('beatPlan');
  host.append(wrap);
  wrap.ontoggle=()=>{
    if (!wrap.open || panel.childElementCount) return;
    const pick=el('select');
    for (const s of sources) pick.add(new Option(lane(s.index)+' · '+text('precision.'+s.precision),String(s.index)));
    if (sources.length>1) panel.append(label('sourceLayer',pick));
    const planner=el('div','hl-stack');
    panel.append(planner);
    const layerForms=new Map();
    const select=()=>{
      planner.firstElementChild?.dispatchEvent(new Event('input'));
      if (!layerForms.has(pick.value)) {
        const source=sources.find(s=>String(s.index)===pick.value);
        layerForms.set(pick.value,beatForm(source,ctx));
      }
      planner.replaceChildren(layerForms.get(pick.value));
    };
    pick.onchange=select;
    select();
  };
}

function beatForm(layer,ctx) {
  const {head,track,signal,query}=ctx;
  const form=el('form','hl-stack hl-beats');
  form.autocomplete='off';
  const source=el('div','hl-tools');
  source.append(badge(lane(layer.index)+' · '+text('precision.'+layer.precision)),note(text('beatHint')));
  form.append(source);
  if (!['cue','word','segment'].includes(layer.precision)) form.append(note(text('beatUncertain')));
  if (layer.partial) form.append(note(text('zoomHint')));
  const edges=beatEdges(layer);
  const starts=edges.map((e,i)=>e.edge==='start'?i:-1).filter(n=>n>=0);
  const items=[];
  const list=el('ol','hl-phase-list');
  list.setAttribute('aria-label',text('beatPlan'));
  const legend=el('div','hl-beat-row hl-sub');
  legend.setAttribute('aria-hidden','true');
  for (const key of ['beatBoundary','beatAction','alignOffset']) legend.append(el('span','',text(key)));
  const actions=el('div','hl-tools');
  const range=group('beatBounds');
  const times=el('div','hl-tools');
  const from=numberField('msFrom','',0,86399999);
  const to=numberField('beatEnd','',1,86400000);
  from.name='startMs';
  to.name='endMs';
  from.placeholder=to.placeholder=text('briefAuto');
  times.append(label('msFrom',from),label('beatEnd',to));
  range.panel.append(times,note(text('beatBoundsHint')));
  const run=button(text('beatPreview'));
  run.type='submit';
  const status=el('div','hl-stack hl-beat-result');
  status.setAttribute('aria-live','polite');
  let ticket=0;
  const current=id=>id===ticket && !signal.aborted && form.isConnected && ctx.current();
  function invalidate() {
    ticket++;
    run.disabled=false;
    status.replaceChildren();
    for (const field of form.querySelectorAll('[aria-invalid]')) field.removeAttribute('aria-invalid');
  }
  function refresh() {
    invalidate();
    items.forEach((item,i)=>item.update(i,items.length));
    list.replaceChildren(...items.map(item=>item.row));
    add.disabled=items.length>=8;
  }
  function drop(row) {
    const i=items.findIndex(item=>item.row===row);
    if (i<0 || items.length<=2) return;
    items.splice(i,1);
    refresh();
    items[Math.min(i,items.length-1)].boundary.focus();
  }
  const append=(n,kind)=>items.push(beatRow(edges,n,kind,drop));
  const add=button(text('beatAdd'),()=>{
    if (items.length>=8) return;
    const last=items.at(-1).boundary.selectedIndex;
    append(starts.find(n=>n>last)??Math.min(last+1,edges.length-1),'pause');
    refresh();
    items.at(-1).boundary.focus();
  });
  add.dataset.add='beat';
  actions.append(add);
  const midEnd=edges.findIndex(e=>e.edge==='end' && e.cueIndex===edges[starts[1]]?.cueIndex);
  if (starts.length>=3 && midEnd>=0) {
    const example=button(text('beatDemo'),()=>{
      items.length=0;
      const indexes=[starts[0],starts[1],midEnd,starts[2]];
      ['stop-hand','step','lower-hand','look-up'].forEach((kind,i)=>append(indexes[i],kind));
      refresh();
      items[0].boundary.focus();
    });
    example.dataset.demo='beats';
    actions.append(example);
  }
  const first=starts[0]??0;
  append(first,'stop-hand');
  append(starts[1]??Math.min(first+1,edges.length-1),'lower-hand');
  refresh();
  const fields=el('div');
  fields.append(legend,list);
  const footer=el('div','hl-line');
  footer.append(actions,run);
  form.append(fields,range.wrap,footer,status);
  form.oninput=invalidate;
  form.addEventListener('invalid',e=>{ if (range.wrap.contains(e.target)) range.wrap.open=true; },true);
  form.onsubmit=async event=>{
    event.preventDefault();
    if (run.disabled || !current(ticket)) return;
    const beats=items.map(item=>item.read());
    const suggestion={mode:'dialogue',cueLayer:layer.index,beats};
    if (from.value!=='') suggestion.startMs=from.valueAsNumber;
    if (to.value!=='') suggestion.endMs=to.valueAsNumber;
    const id=++ticket;
    run.disabled=true;
    status.replaceChildren(progress());
    try {
      const p=await query('suggest',{track,revision:head.revision,suggestion},signal);
      if (!current(id)) return;
      const plan=checkedBeats(p,head,layer,suggestion);
      if (!plan) {
        feedback(status,{code:p?.latestRevision===head.revision?'rlink.changed':'rlink.conflict'});
        status.append(button(text('checkVersion'),()=>ctx.openTrack(track)));
        return;
      }
      const preview=el('section','hl-stack hl-channel');
      preview.append(heading(text('beatPreviewTitle')));
      beatEvidence(preview,plan);
      const take=button(text(ctx.hasBeats?'beatReplace':'beatUse'),()=>{
        if (current(id)) ctx.openBeats(plan,track);
      },'primary');
      take.dataset.apply='beats';
      const bar=el('div','hl-tools');
      bar.append(take,note(text('beatHandoff')));
      preview.append(bar);
      status.replaceChildren(preview);
      preview.scrollIntoView({block:'nearest'});
    } catch (e) {
      if (!current(id)) return;
      const {code,params}=apiErrorInfo(e.detail||e);
      const index=params?.beatIndex,reason=params?.reason;
      if (code==='rlink.timing' && count(index) && index<items.length && beatIssues.includes(reason)) {
        const msg=note(text('beatNumber',{n:index+1})+' · '+text('beatIssue.'+reason));
        msg.setAttribute('role','alert');
        msg.dataset.issue=reason;
        const item=items[index];
        const tail=index===items.length-1 && (reason==='short' || reason==='long');
        const field=tail || reason==='duration'?to:reason==='order'?item.boundary:item.offset;
        field.setAttribute('aria-invalid','true');
        const adjust=button(text('beatAdjust'),()=>{
          if (range.wrap.contains(field)) range.wrap.open=true;
          field.focus();
        });
        status.replaceChildren(msg,adjust);
        status.scrollIntoView({block:'nearest'});
      } else feedback(status,e.detail||e);
    } finally {
      if (id===ticket) run.disabled=false;
    }
  };
  return form;
}
