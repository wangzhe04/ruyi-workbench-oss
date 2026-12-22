import { el } from './util.js';
import { text, note, heading, button, badge, group, numberField, label, progress, feedback } from './hyperlink-controls.js';
import { rows, positive, count, refRun, digest, cueEvents, timedLayer, validSuggestion, cuePrecisions } from './hyperlink-core.js';
import { anchorEvidenceValid } from './hyperlink-anchor-model.js';
import { pointEvidence } from './hyperlink-anchors.js';

export const eventName=(kind,sound)=>text((sound && kind!=='gesture'?'soundEvent.':'event.')+kind);
const lane=i=>text('laneIndex',{n:i+1});
const clock=ms=>(ms/1000).toFixed(3)+' s';
const precision=p=>text('precision.'+p);
const shiftLine=s=>text('shift',{what:lane(s.motionIndex)+' · '+text('frame',{frame:s.sourceFrame}),
  from:s.fromMs,to:s.toMs,by:(s.deltaMs>0?'+':'')+s.deltaMs});
const active=(ctx,node)=>!ctx.signal.aborted && node.isConnected && ctx.current();

function field(name,choices) {
  const select=el('select');
  select.setAttribute('aria-label',text(name));
  for (const [value,caption] of choices) select.add(new Option(caption,String(value)));
  return select;
}

function counts(proposal) {
  const chips=el('div','hl-tools');
  for (const kind of Object.keys(cueEvents)) {
    const n=proposal.items.filter(e=>e.kind===kind).length;
    if (n) chips.append(badge(eventName(kind,proposal.precision==='energy')+' × '+n));
  }
  return chips;
}

function limits(host,p,n) {
  if (p.partial) host.append(badge(text('proposalLimit',{n,total:p.total}),'warn'));
  if (p.precision==='chunk') host.append(note(text('asrLimit')));
  host.append(note(text(p.precision==='energy'?'soundGesture':'gestureHint')));
}

// Display a dry run in project time, including the entire shifted clip even if
// its proposed end falls outside the currently visible subtitle range.
function drawPreview(host,data,proposal,motion) {
  const shift=proposal.shift;
  const duration=motion && motion.outMs-motion.inMs;
  const lo=Math.min(proposal.startMs,shift?.fromMs??Infinity,shift?.toMs??Infinity);
  const hi=shift ? Math.max(proposal.endMs,Math.max(shift.fromMs,shift.toMs)+duration) : proposal.endMs;
  const box=el('div','hl-stack hl-proposal-preview');
  const title=el('div','hl-line');
  title.append(heading(text('previewChanges')),badge(text('times',{start:lo,end:hi})));
  box.append(title);
  function band(name) {
    const track=el('div','hl-band');
    track.setAttribute('aria-hidden','true');
    const row=el('div','hl-proposal-lane');
    row.append(el('span','hl-sub',name),track);
    box.append(row);
    return (from,to,cls)=>{
      if (to<=lo || from>=hi) return;
      const item=el('span',cls);
      item.style.left=(100*(Math.max(lo,from)-lo)/(hi-lo))+'%';
      item.style.width=(100*(Math.min(hi,to)-Math.max(lo,from))/(hi-lo))+'%';
      track.append(item);
    };
  }
  const previous=rows(data.events,48).filter(e=>count(e?.atMs));
  if (previous.length) {
    const add=band(text('existingEvents'));
    for (const e of previous) add(e.atMs,e.atMs+1,'hl-mark');
  }
  if (shift) {
    band(text('motionBefore'))(shift.fromMs,shift.fromMs+duration,'hl-extent');
    band(text('motionAfter'))(shift.toMs,shift.toMs+duration,'hl-cue');
  }
  if (proposal.items.length) {
    const add=band(text('newEvents',{n:proposal.items.length}));
    const list=el('ol','hl-jobs hl-event-preview');
    for (const e of proposal.items) {
      add(e.atMs,e.atMs+1,e.kind==='gesture'?'hl-mark':'hl-cue');
      const row=el('li','hl-line');
      row.append(el('strong','',clock(e.atMs)+' · '+eventName(e.kind,proposal.precision==='energy')),
        note(text('sourceCue',{n:e.cueIndex+1,start:e.startMs,end:e.endMs})));
      if (e.kind==='pause') row.append(badge(text('pauseLength',{ms:e.pauseMs})));
      list.append(row);
    }
    box.append(list);
  }
  box.append(note(text('previewHint')));
  host.append(box);
}

export function mountSuggestions(host,data,lanes,ctx) {
  const sources=rows(data.tracks,48).filter(timedLayer);
  if (!sources.length) return;
  const {query,signal,track,head,commit,pickedFrame}=ctx;
  const {wrap,panel}=group('orchestrate');
  if (sources.some(s=>s.precision==='energy')) {
    wrap.querySelector('summary').textContent=text(sources.every(s=>s.precision==='energy')?'soundOrchestrate':'mixedOrchestrate');
  }
  const [startMs,endMs]=data.window;
  const form=el('form','hl-tools hl-suggest');
  const source=field('sourceLayer',sources.map(s=>[s.index,lane(s.index)+' · '+precision(s.precision)]));
  const mode=field('suggestMode',[['events',text('eventsOnly')],...(lanes.length?[['motion',text('eventsAndMotion')]]:[])]);
  const pause=numberField('pauseThreshold',500,100,5000);
  pause.required=true;
  const motion=field('motionLane',lanes.map(m=>[m.index,lane(m.index)+' · '+m.sha256.slice(0,8)]));
  const motionLabel=label('motionLane',motion);
  const frame=numberField('sourceFrame','',0,1e6);
  const frameLabel=label('sourceFrame',frame);
  const request=button(text('getSuggestion'));
  request.type='submit';
  form.append(label('sourceLayer',source),label('suggestMode',mode),label('pauseThreshold',pause),
    motionLabel,frameLabel,request);
  const range=note(text('suggestRange',{start:startMs,end:endMs}));
  const status=el('div','hl-stack hl-proposals');
  status.setAttribute('aria-live','polite');
  const selected=()=>lanes.find(m=>m.index===Number(motion.value));
  const selectedSource=()=>sources.find(s=>s.index===Number(source.value));
  const held=lanes.find(m=>m.ref===pickedFrame?.ref && m.sha256===pickedFrame?.sha256);
  if (held) motion.value=String(held.index);
  let ticket=0, fetched=false;
  function resetMotion() {
    const m=selected();
    const use=mode.value==='motion' && !!m;
    motionLabel.hidden=frameLabel.hidden=!use;
    frame.disabled=motion.disabled=!use;
    if (!use) return;
    const min=Math.ceil(m.inMs*m.fps/1000);
    let max=Math.ceil(m.outMs*m.fps/1000)-1;
    if (m.sourceWindowMs?.[1]===m.outMs && positive(m.sourceFrames?.[1])) max=Math.min(max,m.sourceFrames[1]-1);
    frame.min=String(min);
    frame.max=String(max);
    frame.placeholder=String(min);
    frame.value=m===held && pickedFrame.frame>=min && pickedFrame.frame<=max ? String(pickedFrame.frame) : '';
  }
  function invalidate() {
    ticket++;
    status.replaceChildren(note(text('rerunSuggestion')));
  }
  mode.onchange=motion.onchange=()=>{resetMotion();invalidate();};
  pause.oninput=frame.oninput=source.onchange=invalidate;
  resetMotion();
  form.onsubmit=async e=>{
    e.preventDefault();
    if (!active(ctx,status)) return;
    fetched=true;
    const token=++ticket;
    const layer=selectedSource();
    const m=mode.value==='motion' ? selected() : null;
    const options={cueLayer:layer.index,mode:mode.value,pauseMs:pause.valueAsNumber,startMs,endMs};
    if (m) {
      options.motionIndex=m.index;
      if (frame.value!=='') options.sourceFrame=frame.valueAsNumber;
    }
    const current=()=>token===ticket && active(ctx,status);
    status.replaceChildren(progress());
    try {
      const p=await query('suggest',{track,revision:head.revision,...options},signal);
      if (!current()) return;
      if (!validSuggestion(p,head,layer,m,options)) {
        feedback(status,{code:p.latestRevision===head.revision?'rlink.changed':'rlink.conflict'});
        status.append(button(text('checkVersion'),()=>ctx.openTrack(track)));
        return;
      }
      const n=p.items.length;
      const recap=el('div','hl-tools');
      recap.append(badge(precision(p.precision)),note(text('suggestCount',{n,revision:head.revision})));
      status.replaceChildren(recap);
      if (n) status.append(counts(p));
      if (p.shift) status.append(note(shiftLine(p.shift)));
      limits(status,p,n);
      if (!n && !p.shift?.deltaMs) {
        status.append(note(text(p.partial?'noEventSpace':'noNewEvents')));
        return;
      }
      const preview=button(text('bringIntoPreview'),()=>{
        if (!current()) return;
        preview.remove();
        drawPreview(status,data,p,m);
        const confirmation=el('div','hl-stack');
        const tools=el('div','hl-tools');
        const edit=ctx.editAllowed && p.editAllowed===true;
        const save=button(text(edit?'publishSuggestion':'draftSuggestion',{n:head.revision+1}),async()=>{
          if (!current()) return;
          const suggestion={...options,proposalId:p.proposalId};
          const draft=text('suggestionDraft',{track,n:head.revision,params:JSON.stringify(suggestion)});
          if (!edit) return ctx.draft(draft);
          const enabled=Array.from(form.elements).filter(element=>!element.disabled);
          for (const element of enabled) element.disabled=true;
          try { await commit(confirmation,save,{suggestion},draft); }
          finally { for (const element of enabled) element.disabled=false; }
        },'primary');
        tools.append(save,button(text('dismissSuggestion'),()=>{
          if (!current()) return;
          invalidate();
          request.focus();
        }));
        if (!edit) confirmation.append(note(text('editNeeded')));
        confirmation.append(tools);
        status.append(confirmation);
        status.querySelector('.hl-proposal-preview').scrollIntoView({block:'nearest'});
      });
      preview.dataset.preview='suggestion';
      status.append(preview);
    } catch(error) {
      if (!current()) return;
      feedback(status,error.detail || error);
      if (m) status.append(button(text('eventsOnly'),()=>{
        mode.value='events';
        resetMotion();
        form.requestSubmit();
      }));
    }
  };
  wrap.ontoggle=()=>{ if (wrap.open && !fetched) form.requestSubmit(); };
  panel.append(range,form,status);
  host.append(wrap);
}

export function suggestionEvidence(host,data,head,track,ctx,inspect) {
  const p=data.suggestion;
  const section=el('div','hl-stack hl-published');
  const current=head.revision===data.latestRevision;
  if (positive(data.restoredFrom) && data.restoredFrom<head.revision) {
    section.append(heading(text('historyRestored',{n:data.restoredFrom,now:head.revision})));
  }
  const published=!!p && digest(p.proposalId) && count(p.events) && p.events<=48 && count(p.cueLayer) &&
    cuePrecisions.includes(p.precision) && positive(p.baseRevision) && p.baseRevision<head.revision &&
    (p.mode!=='anchors' || p.events===0 && anchorEvidenceValid(p));
  if (published) {
    const line=el('div','hl-tools');
    line.append(heading(text(p.mode==='anchors'?'pointPublished':'publishedEvents',{n:p.events,base:p.baseRevision})),
      badge(lane(p.cueLayer)+' · '+precision(p.precision)));
    section.append(line);
    if (p.shift && count(p.shift.motionIndex) && count(p.shift.sourceFrame) &&
        count(p.shift.fromMs) && count(p.shift.toMs) && p.shift.deltaMs===p.shift.toMs-p.shift.fromMs) {
      section.append(note(shiftLine(p.shift)));
    }
    if (p.mode==='anchors') pointEvidence(section,p);
    else limits(section,p,p.events);
    section.append(button(text('inspectEarlier',{n:p.baseRevision}),()=>inspect(p.baseRevision)));
  }
  if (!current || published && !data.restoredFrom && p.baseRevision===head.revision-1) {
    const source=current?p.baseRevision:head.revision;
    const actions=el('div','hl-stack hl-history-action');
    const confirm=button(text(current?'undoProposal':'useHistorical',{n:source}),async()=>{
      if (!active(ctx,actions)) return;
      actions.replaceChildren(progress());
      try {
        const latest=await ctx.query('selected',{track},ctx.signal);
        if (!active(ctx,actions)) return;
        if (latest.revision!==data.latestRevision || latest.latestRevision!==latest.revision ||
            latest.run!==refRun(latest.ref) || !digest(latest.digest)) {
          feedback(actions,{code:'rlink.conflict'});
          actions.append(button(text('checkVersion'),()=>inspect()));
          return;
        }
        const edit=ctx.editAllowed && latest.editAllowed===true;
        const buttons=el('div','hl-tools');
        const save=button(text(edit?'confirmHistory':'draftHistory',{n:latest.revision+1}),async()=>{
          if (!active(ctx,actions)) return;
          if (!edit) return ctx.draft(text('historyDraft',{track,source,n:latest.revision}));
          actions.replaceChildren(progress());
          try {
            const result=await ctx.query('select',{track,run:latest.run,ref:latest.ref,digest:latest.digest,
              expectedRevision:latest.revision,restoreRevision:source},ctx.signal);
            if (!active(ctx,actions)) return;
            if (result.revision!==latest.revision+1 || result.restoredFrom!==source) throw Error('history');
            inspect(result.revision);
          } catch(e) {
            if (active(ctx,actions)) {
              feedback(actions,e.detail || e);
              actions.append(note(text('checkBeforeRetry')),button(text('checkVersion'),()=>inspect()));
            }
          }
        },'primary');
        buttons.append(save,button(text('keepVersion'),()=>actions.replaceChildren(confirm)));
        actions.replaceChildren(note(text('confirmHistoryHint',{from:source,now:latest.revision,next:latest.revision+1})),buttons);
      } catch(e) {
        if (active(ctx,actions)) { feedback(actions,e.detail || e);actions.append(confirm); }
      }
    });
    actions.append(confirm);
    section.append(actions);
  }
  if (section.childElementCount) host.append(section);
}
