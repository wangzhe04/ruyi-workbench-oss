import { el } from './util.js';
import { text, note, heading, button, badge, numberField, label, group, clipTitle } from './hyperlink-controls.js';
import { refRun, rows } from './hyperlink-model.js';
import { referenceSource } from './hyperlink-brief-model.js';
import { timingSource, timeCurve, stopPhase, timingRequest, mapMetrics, timeEvidence, timeSuggestion } from './hyperlink-timing-model.js';

const rounded=(n,places=3)=>Number(n.toFixed(places));
const mm=n=>rounded(n*1000,2)+' mm';
const span=(start,end)=>text('coverage',{start,end:end-1});
const keyLabel=k=>text('mapKey',{out:k.frame,source:k.sourceFrame});
const speedLine=s=>text('mapSpeed',{low:rounded(s.minRate),high:rounded(s.maxRate),n:s.holdFrames});

// A remembered reference may outlive the library page that selected it.
// Re-read metadata through the same project and require one exact match.
export async function verifyTimingSource(ctx,s) {
  if (!timingSource(s)) return false;
  const response=await ctx.query('library',{run:s.run,query:s.ref,limit:40},ctx.signal);
  const matches=rows(response.items).map(referenceSource).filter(m=>m?.ref===s.ref);
  return matches.length===1 && ['sha256','skeleton','frames','candidate','joints','fps','fidelity','operation']
    .every(k=>s[k]===matches[0][k]);
}

function showCurve(host,map,curve) {
  const graph=el('div','hl-route-plot');
  const make=(name,attrs)=>{
    const shape=document.createElementNS('http://www.w3.org/2000/svg',name);
    for (const [key,v] of Object.entries(attrs)) shape.setAttribute(key,String(v));
    return shape;
  };
  const svg=make('svg',{viewBox:'0 0 150 88','aria-hidden':'true'});
  const scale=136/(curve.samples.length-1), dy=36/curve.maxShiftFrames;
  const y=(i,v)=>44-(v-map.startFrame-i)*dy;
  svg.append(make('line',{x1:7,y1:44,x2:143,y2:44,stroke:'currentColor','stroke-dasharray':'4 4',opacity:.5}));
  const samples=curve.samples.map((v,i)=>(7+i*scale)+','+y(i,v));
  svg.append(make('polyline',{fill:'none',stroke:'currentColor','stroke-width':2,points:samples.join(' ')}));
  for (const key of map.keys) {
    const i=key.frame-map.startFrame;
    svg.append(make('circle',{cx:7+i*scale,cy:y(i,key.sourceFrame),r:3,fill:'var(--panel-2)',stroke:'currentColor'}));
  }
  const info=el('div','hl-stack');
  info.append(el('strong','',speedLine(curve)),note(text('mapPlot',{n:rounded(curve.maxShiftFrames)})));
  graph.append(svg,info);
  host.append(graph);
}

// Mode-specific controls are separate from regular budgets. Merely opening
// the panel, selecting a range or seeing a suggestion never requests a tool.
export function timingEditor(form,ctx,memory,sequence) {
  const {wrap,panel}=group('localTiming');
  const prior=memory.local||{};
  const chip=badge('');
  wrap.firstChild.append(' ',chip);
  const mode=el('select');
  mode.dataset.time='mode';
  mode.add(new Option(text('mapOff'),'off'));
  mode.add(new Option(text('mapManual'),'keys'));
  if (sequence) mode.add(new Option(text('mapSuggest'),'suggest'));
  mode.value=prior.mode||'off';
  const cost=note('');
  const identity=note('');
  const fields=el('div','hl-stack');
  const grid=el('div','hl-brief-base');
  function number(name,value,lo,hi,fraction) {
    const field=numberField(name,value,lo,hi);
    field.dataset.time=name;
    if (fraction) field.step='any';
    return field;
  }
  const first=number('first',prior.first??0,0,899);
  const last=number('last',prior.last??0,0,899);
  const ground=number('seqGround',prior.ground??'',-10000,10000,true);
  const distance=number('mapMaxOffset',prior.distance??'',0,1,true);
  const cap=label('mapMaxOffset',distance);
  grid.append(label('first',first),label('last',last),label('seqGround',ground),cap);
  const stopNote=note('');
  const keys=el('div','hl-stack');
  const list=el('ol','hl-phase-list hl-map-keys');
  const plot=el('div','hl-stack');
  plot.setAttribute('aria-live','polite');
  const entries=[];
  const changed=()=>form.dispatchEvent(new Event('input'));
  let identityKey=prior.key,source,layout,range,attempt;
  function addKey(k) {
    const li=el('li','hl-line');
    const out=number('mapOut',k?.frame??'',1,898),src=number('mapOrigin',k?.sourceFrame??'',0,899,true);
    const remove=button('×',()=>{
      const index=entries.findIndex(e=>e.li===li);
      if (index<0 || entries.length<=1) return;
      entries.splice(index,1);
      li.remove();
      changed();
      entries[Math.min(index,entries.length-1)].out.focus();
    });
    li.append(label('mapOut',out),label('mapOrigin',src),remove);
    entries.push({li,out,src,remove});
    list.append(li);
  }
  for (const k of prior.keys||[]) addKey(k);
  if (!entries.length) addKey();
  const add=button(text('mapAdd'),()=>{
    if (entries.length>=16) return;
    addKey();
    changed();
    entries.at(-1).out.focus();
  });
  add.dataset.time='add';
  keys.append(note(text('mapHint')),list,add);
  fields.append(cost,grid,keys,plot,note(text('mapSupport')));
  panel.append(identity,label('mapMethod',mode),stopNote,fields);
  if (prior.open) wrap.open=true;
  const active=()=>mode.value!=='off';
  function chooseWindow() {
    const stop=stopPhase(layout);
    if (mode.value!=='suggest' || !stop) return;
    first.value=String(stop.startFrame);
    last.value=String(Math.min(layout.frames-1,stop.startFrame+239,stop.endFrame+29));
  }
  mode.addEventListener('input',()=>{
    if (active() && !identityKey) identityKey=source?.ref+'@'+source?.sha256;
    chooseWindow();
  });
  function sync(s,seq,baseGround) {
    source=s;
    layout=seq;
    const bound=timingSource(s) && (sequence || s.frames<=300);
    const key=bound?s.ref+'@'+s.sha256:null;
    const editable=active();
    wrap.hidden=!bound && !editable;
    const stop=stopPhase(seq);
    if (sequence) mode.querySelector('[value=suggest]').disabled=!stop;
    if (bound && !editable && identityKey!==key) {
      identityKey=key;
      first.value='0';
      last.value=String(s.frames-1);
      ground.value='';
      distance.value='';
      entries.length=0;
      list.replaceChildren();
      addKey();
    }
    identity.textContent=bound?text('mapSourceClip',{name:clipTitle(s),n:s.frames,sha:s.sha256.slice(0,8)}):text('mapSource');
    const suggest=mode.value==='suggest';
    fields.hidden=chip.hidden=!editable;
    keys.hidden=suggest;
    cap.hidden=!suggest;
    first.max=last.max=String((s?.frames||900)-1);
    if (baseGround!==undefined && Number.isFinite(baseGround)) {
      ground.value=String(baseGround);
      ground.readOnly=true;
    } else if (ground.readOnly) {
      ground.value='';
      ground.readOnly=false;
    }
    stopNote.hidden=!sequence || mode.value==='keys';
    stopNote.textContent=stop?text('mapStopSpan',{span:span(stop.startFrame,stop.endFrame)}):text('mapStop');
    chip.textContent=text(suggest?'mapSuggest':'mapManual');
    cost.textContent=text(suggest?'mapSuggestCost':'mapRepairCost');
    const startFrame=first.valueAsNumber,endFrame=last.valueAsNumber+1;
    const tuple=e=>({frame:e.out.valueAsNumber,sourceFrame:e.src.valueAsNumber});
    range={mode:mode.value,startFrame,endFrame,groundMetres:ground.value===''?undefined:ground.valueAsNumber,
      keys:entries.map(tuple),maxRootOffsetMetres:distance.valueAsNumber};
    for (const f of [first,last,ground,distance]) {
      f.disabled=!editable || f===distance && !suggest;
      f.required=!f.disabled;
    }
    for (const [i,e] of entries.entries()) {
      const n=i+1;
      e.remove.disabled=entries.length<=1;
      e.remove.setAttribute('aria-label',text('mapRemove',{n}));
      for (const [field,label] of [[e.out,'mapOut'],[e.src,'mapOrigin']]) {
        field.disabled=!editable || suggest;
        field.required=!field.disabled;
        field.setAttribute('aria-label',text('mapPoint',{n,field:text(label)}));
      }
    }
    add.disabled=entries.length>=16;
    plot.replaceChildren();
    if (editable && !suggest && bound) {
      const map={startFrame,endFrame,keys:range.keys};
      const curve=timeCurve(map,s.frames);
      if (!curve.error) showCurve(plot,map,curve);
      else if (entries.every(e=>e.out.value && e.src.value)) plot.append(note(text(curve.error)));
    }
    memory.local={key:identityKey,open:wrap.open,mode:mode.value,first:first.value,last:last.value,
      ground:ground.value,distance:distance.value,keys:entries.map(e=>({frame:e.out.value,sourceFrame:e.src.value}))};
    return editable;
  }
  function apply(brief) {
    if (!active()) return {brief};
    attempt=identityKey!==source?.ref+'@'+source?.sha256?{error:'mapSource'}:
      timingRequest(brief,source,layout,range);
    return attempt;
  }
  function focus(invalid) {
    wrap.open=true;
    const target=invalid || (attempt?.error==='mapGround'?ground:attempt?.error==='mapAuth'?distance:
      attempt?.error==='mapWindow'?first:attempt?.error==='mapSource' || attempt?.error==='mapStop'?mode:
      entries[attempt?.i??0]?.out);
    (target||mode).focus();
  }
  return {wrap,active,sync,apply,focus,memory};
}

function keySummary(host,map,frames) {
  const curve=timeCurve(map,frames);
  if (curve.error) return;
  const {wrap,panel}=group('mapPoints');
  wrap.firstChild.append(' · '+map.keys.length);
  showCurve(panel,map,curve);
  const list=el('ol','hl-phase-list');
  for (const k of map.keys) list.append(el('li','hl-line',keyLabel(k)));
  panel.append(list);
  host.append(wrap);
}

function trialValue(name,value) {
  if (value===null) return '—';
  if (name==='peakRotationDegrees') return rounded(value,4)+'°';
  if (name.endsWith('Acceleration')) return rounded(value,4)+' m/s²';
  return mm(value);
}

export function timingEvidence(host,item,select) {
  const v=item.timeMap;
  if (!v) return;
  if (!timeEvidence(v,item.frames)) {
    host.append(badge(text('mapEvidenceUnknown'),'warn'));
    return;
  }
  const {wrap,panel}=group('mapTrial');
  const reverted=v.status==='reverted';
  wrap.firstChild.append(' ',badge(text(reverted?'mapReverted':'mapApplied'),reverted?'warn':''));
  if (reverted) wrap.open=true;
  const range=span(v.startFrame,v.endFrame);
  panel.append(note(text('mapChoice.'+v.reason)),select?
    button(range,()=>select(v.startFrame,v.endFrame)):heading(range));
  panel.append(note(speedLine(v)),note(text('mapChanges',{shift:rounded(v.maxShiftFrames),offset:mm(v.maxRootOffsetMetres)})));
  panel.append(note(text('mapCompare',{span:span(v.guardStartFrame,v.guardEndFrame)})));
  const metrics=el('dl','hl-metrics');
  for (const key of mapMetrics) {
    const title=el('dt','',text(key));
    const entry=el('dd','',[v.before[key],v.trial[key]].map(n=>trialValue(key,n)).join(' → '));
    if (v.regressions.includes(key)) entry.append(' ',badge(text('mapWorse'),'warn'));
    metrics.append(title,entry);
  }
  panel.append(metrics,note(text('mapLost',{frames:v.lostSupportFrames,runs:v.lostSupportRuns})));
  host.append(wrap);
}

function adviceSummary(host,v,seq,source,openClip) {
  const {wrap,panel}=group('mapSuggest');
  wrap.dataset.advice=v.status;
  const proposed=v.status==='proposed';
  wrap.firstChild.append(' ',badge(text(proposed?'mapAdvice':'mapNoAdvice'),proposed?'':'warn'));
  wrap.open=true;
  const a=v.authorization;
  panel.append(note(text('mapLimit',{span:span(a.startFrame,a.endFrame),n:v.trialCount,offset:mm(a.maxRootOffsetMetres)})));
  if (proposed) {
    const values=(key,scale=1)=>[v.before,v.after].map(x=>rounded(x[key]*scale,3)).join(' → ');
    panel.append(note(text('mapProjected',{speed:values('endSpeedMetresPerSecond'),brake:values('brakingFraction',100)})),
      note(text('mapHold',{frame:v.holdSourceFrame,n:v.holdFrames,offset:mm(v.maxRootOffsetMetres)})));
    if ([v.phaseIntentStatus,v.phaseGestureStatus].includes('weak')) panel.append(badge(text('cueReview'),'warn'));
    keySummary(panel,v.timeMap,seq.frames);
  } else panel.append(note(text('mapAdviceReason.'+v.reason)));
  panel.append(note(text('mapReview')));
  if (refRun(source.ref) && openClip) {
    const link=button(text('mapOpen'),()=>openClip(source.ref,source.sha256,{ref:source.ref,sha256:source.sha256,
      frames:seq.frames,fps:30,candidate:source.candidate,start:a.startFrame,end:a.endFrame}));
    link.dataset.time='open';
    panel.append(link);
  }
  host.append(wrap);
  return panel;
}

export function auditionTiming(host,a,openClip) {
  const v=a.timeMapSuggestion;
  if (!v) return;
  const source=a.candidates.length===1 && a.candidates[0];
  const seq={frames:source?.frames,phases:source?.phases?.map(p=>({...p,activity:p.intent?.activity}))};
  if (!timeSuggestion(v,seq,source)) { host.append(note(text('mapEvidenceUnknown')));return; }
  adviceSummary(host,v,seq,source,openClip);
}

// The ID is a receipt, not a template. Reuse proposed keys only when the
// matching editable form (including every other check) is still intact.
const slotName=memory=>memory.beats?.active?'beats':'sequence';
const signature=seq=>JSON.stringify([seq?.transition,seq?.frames,seq?.phases?.map(p=>
  [p.index,p.activity,p.startFrame,p.endFrame,p.gesture,p.hand])]);
export function rememberTiming(memory,data,brief) {
  if (!brief.suggestTimeMap || data.stage!=='audition' || data.next?.tool!=='motion_audition') return;
  const slot=slotName(memory),draft=memory[slot];
  if (draft?.local?.mode!=='suggest') return;
  memory.timeDraft={id:data.briefId,slot,snapshot:JSON.stringify(draft),signature:signature(data.sequence)};
}

export function applicableTiming(memory,data) {
  const saved=memory?.timeDraft,advice=data?.timeMapSuggestion;
  if (!saved || saved.id!==data.briefId || saved.slot!==slotName(memory) || advice?.status!=='proposed' ||
      saved.signature!==signature(data.sequence)) return;
  const draft=memory[saved.slot],s=draft?.source;
  const a=advice.authorization;
  if (!s || !a || saved.snapshot!==JSON.stringify(draft) || s.ref!==advice.sourceRef || s.sha256!==advice.sourceSha256 ||
      s.frames!==data.sequence?.frames || !timeSuggestion(advice,data.sequence,s) || draft.local?.mode!=='suggest' ||
      Number(draft.local.first)!==a.startFrame || Number(draft.local.last)+1!==a.endFrame ||
      Number(draft.local.distance)!==a.maxRootOffsetMetres) return;
  return draft;
}

export function showTiming(host,data,ctx,request) {
  const advice=data.timeMapSuggestion,trial=data.timeMap;
  const active=()=>host.isConnected && !ctx.signal.aborted && ctx.current();
  if (trial) {
    timingEvidence(host,{timeMap:trial,frames:data.estimate.frames});
    const open=button(text('mapResult'),()=>{ if (active()) ctx.openClip(trial.ref); });
    open.dataset.time='result';
    host.append(open);
  } else if (advice) {
    const source=data.matches.find(m=>m.ref===advice.sourceRef) ||
      {ref:advice.sourceRef,sha256:advice.sourceSha256,candidate:data.audition?.measuredCandidate};
    const panel=adviceSummary(host,advice,data.sequence,source,(...args)=>{ if (active()) ctx.openClip(...args); });
    if (advice.status!=='proposed') return;
    if (!applicableTiming(ctx.memory,data)) { panel.append(note(text('mapRestore')));return; }
    const load=button(text('mapUse'),()=>{
      if (!active()) return;
      const draft=applicableTiming(ctx.memory,data);
      if (!draft) { load.replaceWith(note(text('mapRestore')));return; }
      draft.local={...draft.local,open:true,mode:'keys',keys:advice.timeMap.keys.map(k=>({...k}))};
      ctx.openSequence();
    });
    load.dataset.time='load';
    panel.append(load);
  } else if (request && (request.timeMap || request.suggestTimeMap)) {
    const v=request.timeMap||request.suggestTimeMap;
    const line=heading(text(request.timeMap?'mapManual':'mapSuggest')+' · '+span(v.startFrame,v.endFrame));
    line.dataset.time='request';
    host.append(line,note(text(request.timeMap?'mapRepairCost':'mapSuggestCost')));
    if (request.timeMap) keySummary(host,v,data.estimate.frames);
  }
}
