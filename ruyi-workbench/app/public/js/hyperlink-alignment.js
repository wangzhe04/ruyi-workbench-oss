import { el } from './util.js';
import { text, button, label, numberField, note, badge, group, date, progress, feedback } from './hyperlink-controls.js';
import { rows, positive, count, refRun, digest, cuePlacement, timedLayer, alignedEdit, mediaKind, cuePrecisions } from './hyperlink-core.js';
import { pointEditor } from './hyperlink-anchors.js';

const kinds={subtitle:'layerSubtitle',transcript:'layerTranscript',audio:'layerAudio',video:'layerVideo',image:'kind.image',text:'kind.text'};
const precision=p=>text('precision.'+([...cuePrecisions,'declared'].includes(p)?p:'unknown'));
const signed=n=>(n>0?'+':'')+n;
const active=(ctx,host)=>!ctx.signal.aborted && host.isConnected;
const moving=(move,p)=>text(move==='motion'?'moveMotion':p==='energy'?'moveSound':'moveCue');
const shiftText=a=>text('shift',{what:moving(a.move,a.precision),from:a.fromMs,to:a.toMs,by:signed(a.deltaMs)});

export function anchorEvidence(host,anchor) {
  if (!anchor || !['motion','cue'].includes(anchor.move) || !count(anchor.fromMs) || !count(anchor.toMs) ||
      anchor.toMs-anchor.fromMs!==anchor.deltaMs || !cuePrecisions.includes(anchor.precision)) return;
  const summary=el('div','hl-tools hl-anchor');
  summary.append(badge(text('alignmentSaved')),note(shiftText(anchor)),badge(precision(anchor.precision)));
  if (count(anchor.sourceFrame)) summary.append(badge(text('frame',{frame:anchor.sourceFrame})));
  if (count(anchor.frameMs) && count(anchor.cueMs)) summary.append(
    note(text(anchor.precision==='energy'?'soundTimes':'anchorTimes',{motion:anchor.frameMs,cue:anchor.cueMs})));
  host.append(summary);
}

export function trackEditor(head,track,ctx,reload) {
  if (head.revision!==head.latestRevision || !positive(head.revision) || !digest(head.digest) ||
      !refRun(head.ref) || head.run!==refRun(head.ref)) return null;
  const {query,signal,draft,editAllowed}=ctx;
  const base={track,ref:head.ref,run:head.run,digest:head.digest,preserveLayers:true,expectedRevision:head.revision};
  let saving=false;
  async function commit(host,action,payload,request) {
    if (!active(ctx,host) || saving) return;
    if (!editAllowed) return draft(request);
    saving=true;
    action.disabled=true;
    host.replaceChildren(progress());
    try {
      const result=await query('select',{...base,...payload},signal);
      if (!active(ctx,host)) return;
      if (result.revision!==head.revision+1) throw Error('revision');
      if (payload.suggestion && result.suggestion?.proposalId!==payload.suggestion.proposalId) throw Error('proposal');
      reload(result.revision);
    } catch (e) {
      if (active(ctx,host)) {
        feedback(host,e.detail || e);
        host.append(note(text('checkBeforeRetry')),button(text('checkVersion'),()=>reload()));
      }
    } finally { saving=false; }
  }
  return {...ctx,head,track,commit};
}

function mediaTitle(item) {
  return [text(kinds[mediaKind(item.type)]),date(item.updated),item.sha256.slice(0,8)].filter(Boolean).join(' · ');
}

// Existing media is registered through the normal file_read tool. The browser
// exchanges reference IDs only and never asks for the file path or cue text.
export function mountMedia(host,ctx) {
  const {query,signal,draft,track,head,editAllowed,commit}=ctx;
  const {wrap,panel}=group('addMedia');
  const register=()=>button(text('registerMedia'),()=>draft(text('registerDraft')));
  let loaded=false;
  async function load(offset) {
    loaded=true;
    panel.replaceChildren(progress());
    try {
      const data=await query('media',{offset},signal);
      if (!active(ctx,panel)) return;
      const items=rows(data.items,20).filter(i=>refRun(i?.ref) && digest(i.sha256) && Object.hasOwn(kinds,mediaKind(i.type)));
      panel.replaceChildren();
      if (items.length) {
        const picker=el('select');
        picker.setAttribute('aria-label',text('mediaSource'));
        for (const item of items) picker.add(new Option(mediaTitle(item),item.ref));
        const details=el('div','hl-stack');
        function select() {
          const item=items.find(i=>i.ref===picker.value);
          if (!item) return;
          const known=positive(item.durationMs);
          const form=el('form','hl-tools');
          const facts=el('div','hl-tools');
          facts.append(badge(precision(item.precision)));
          const sound=item.precision==='energy' && mediaKind(item.type)==='audio';
          if (positive(item.cueCount)) facts.append(badge(text(sound?'soundCount':'cueCount',{n:item.cueCount})));
          if (known) facts.append(badge(text('duration',{ms:item.durationMs})));
          const at=numberField('atMs',0,0,86399999);
          const duration=numberField('mediaDuration',known?item.durationMs:'',1,86400000);
          const submit=button(text(editAllowed?'saveMedia':'draftMedia'));
          submit.type='submit';
          form.append(label('atMs',at));
          if (!known) {
            duration.required=true;
            form.append(label('mediaDuration',duration));
          }
          const status=el('div','hl-stack');
          form.append(submit);
          form.onsubmit=e=>{
            e.preventDefault();
            const atMs=at.valueAsNumber, outMs=duration.valueAsNumber;
            if (!count(atMs) || !positive(outMs) || atMs+outMs>86400000) {
              status.replaceChildren(progress(text('windowError')));return;
            }
            const addLayer={ref:item.ref,atMs,lane:mediaKind(item.type),...(!known ? {outMs} : {})};
            commit(status,submit,{addLayer},text('mediaDraft',{track,n:head.revision,ref:item.ref,atMs,outMs}));
          };
          details.replaceChildren(facts,form,status);
          if (sound) details.append(note(text(positive(item.cueCount)?'soundHint':'soundEmpty')));
          if (!known) details.append(note(text('declared')));
        }
        picker.onchange=select;
        panel.append(label('mediaSource',picker),details);
        select();
      } else panel.append(note(text('noMedia')));
      if (offset>0 || data.total>20) {
        const nav=el('div','hl-tools');
        if (offset>0) nav.append(button(text('prevPage'),()=>load(offset-20)));
        if (data.total>offset+20) nav.append(button(text('nextPage'),()=>load(offset+20)));
        panel.append(nav);
      }
      panel.append(register());
    } catch (e) {
      loaded=false;
      if (active(ctx,panel)) { feedback(panel,e.detail || e); panel.append(register()); }
    }
  }
  wrap.ontoggle=()=>{ if (wrap.open && !loaded) load(0); };
  host.append(wrap);
}

function choice(key,options) {
  const field=el('select');
  field.setAttribute('aria-label',text(key));
  for (const [value,name] of options) field.add(new Option(name,String(value)));
  return field;
}
export function motionLanes(data) {
  return rows(data.tracks,48).filter(m=>m?.type==='motion.clip' && refRun(m.ref) && count(m.index) &&
    positive(m.fps) && count(m.inMs) && positive(m.outMs) && digest(m.sha256));
}

function pairEditor(host,layer,cue,lanes,ctx,points) {
  const {head,track,query,signal,editAllowed,commit,pickedFrame}=ctx;
  const form=el('form','hl-tools hl-pair');
  const lane=choice('motionLane',lanes.map(m=>[m.index,text('laneIndex',{n:m.index+1})+
    (typeof m.lane==='string' && /^[a-z][a-z0-9_.-]{0,47}$/.test(m.lane) ? ' · '+m.lane : '')]));
  const retained=pickedFrame && lanes.find(m=>cuePlacement(m,layer,cue,'start',pickedFrame)?.retained);
  if (retained) lane.value=String(retained.index);
  const boundary=layer.precision==='energy'?'soundEdge':'cueEdge';
  const edge=choice(boundary,[['start',text('cueStart')],['end',text('cueEnd')]]);
  const move=choice('moveLayer',[['motion',moving('motion')],['cue',moving('cue',layer.precision)]]);
  const frame=numberField('sourceFrame',0,0,1e6);
  const offset=numberField('alignOffset',0,-60000,60000);
  const suggest=button(text('previewAlignment'));
  const collect=button(text('pointAdd'),()=>{
    if (move.value!=='motion' || !form.reportValidity() || !selected()) return;
    invalidate();
    points.add({motionIndex:selected().index,sourceFrame:frame.valueAsNumber,cueIndex:cue.index,
      edge:edge.value,offsetMs:offset.valueAsNumber});
  });
  collect.dataset.addPoint='';
  suggest.type='submit';
  frame.required=offset.required=true;
  const hint=note(''), result=el('div','hl-stack');
  result.setAttribute('aria-live','polite');
  let ticket=0;
  function selected() { return lanes.find(m=>m.index===Number(lane.value)); }
  function invalidate() { ticket++;result.replaceChildren();points.invalidate(); }
  function setPoint() {
    invalidate();
    const motion=selected();
    const placement=cuePlacement(motion,layer,cue,edge.value,pickedFrame);
    suggest.disabled=collect.disabled=!placement;
    if (!placement) { hint.textContent=text('clippedCue');return; }
    frame.min=String(placement.min);
    frame.max=String(placement.max);
    frame.value=String(placement.frame);
    hint.textContent=text('cueAt',{ms:placement.atMs})+' · '+precision(layer.precision)+' · '+
      text(placement.retained?'heldFrame':'suggestedFrame');
  }
  lane.onchange=edge.onchange=setPoint;
  move.onchange=()=>{collect.hidden=move.value!=='motion';invalidate();};
  frame.oninput=offset.oninput=invalidate;
  form.onsubmit=async e=>{
    e.preventDefault();
    const motion=selected(), sourceFrame=frame.valueAsNumber, offsetMs=offset.valueAsNumber;
    if (!motion || !count(sourceFrame) || !Number.isSafeInteger(offsetMs) || Math.abs(offsetMs)>60000) return;
    points.invalidate();
    const token=++ticket;
    const anchor={motionIndex:motion.index,sourceFrame,cueLayer:layer.index,cueIndex:cue.index,
      edge:edge.value,offsetMs,move:move.value};
    result.replaceChildren(progress());
    try {
      const preview=await query('align',{track,revision:head.revision,anchor},signal);
      if (token!==ticket || !active(ctx,result)) return;
      if (preview.latestRevision!==head.revision) {
        feedback(result,{code:'rlink.conflict'});
        return;
      }
      if (!alignedEdit(preview,head,motion,layer,anchor)) throw Error('anchor mismatch');
      result.replaceChildren(note(shiftText(preview)));
      const affected=rows(preview.affected,48).filter(count).map(n=>n+1);
      if (affected.length) result.append(note(text('movedLayers',{layers:affected.join(', ')})));
      if (!preview.deltaMs) result.append(note(text('alignedAlready')));
      const save=button(text(editAllowed?'saveAlignment':'draftAlignment'),()=>{
        if (ticket!==token) return;
        const request=text('alignmentDraft',{track,n:head.revision,...anchor});
        commit(result,save,{anchor},request);
      },'primary');
      result.append(save);
    } catch(e) {
      if (token===ticket && active(ctx,result)) feedback(result,e.detail || e);
    }
  };
  if (lanes.length>1) form.append(label('motionLane',lane));
  form.append(label(boundary,edge),label('sourceFrame',frame),label('moveLayer',move),label('alignOffset',offset),suggest,collect);
  host.replaceChildren(hint,form,result);
  setPoint();
  frame.focus();
}

export function cueButtons(panel,layer,cues,narrow,lanes,ctx) {
  const list=el('div','hl-tools hl-cues');
  const editor=el('div','hl-stack');
  const canAlign=ctx && timedLayer(layer) && lanes.length;
  const points=canAlign && pointEditor(layer,lanes,ctx);
  for (const cue of cues) {
    const line=el('div','hl-tools');
    line.append(button(text('times',{start:cue.startMs,end:cue.endMs}),()=>narrow(cue.startMs,cue.endMs)));
    if (canAlign && count(cue.index)) {
      const open=button(text('alignCue'),()=>{
        for (const b of list.querySelectorAll('[aria-pressed]')) b.setAttribute('aria-pressed',String(b===open));
        pairEditor(editor,layer,cue,lanes,ctx,points);
      });
      open.setAttribute('aria-pressed','false');
      open.setAttribute('aria-label',text('alignCueAt',{start:cue.startMs,end:cue.endMs}));
      line.append(open);
    }
    list.append(line);
  }
  panel.append(list,editor);
  if (points) panel.append(points.host);
  if (ctx && !lanes.length && timedLayer(layer)) panel.append(note(text('noMotionHere')));
}
