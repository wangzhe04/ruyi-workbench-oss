import { el } from './util.js';
import { text, note, heading, button, badge, group, numberField, label, progress, feedback } from './hyperlink-controls.js';
import { count } from './hyperlink-model.js';
import { measurePoints, validPointPlan } from './hyperlink-anchor-model.js';

const lane=index=>text('laneIndex',{n:index+1});
const signed=n=>(n>0?'+':'')+n;
const caption=a=>text('pointTitle',{layer:lane(a.motionIndex),frame:a.sourceFrame,n:a.cueIndex+1,
  edge:text(a.edge==='start'?'cueStart':'cueEnd'),ms:signed(a.offsetMs)});

// Show the actual resulting times and signed errors for every point. The
// collapsed version history keeps the same numbers without the edit controls.
export function pointEvidence(host,p,preview=false) {
  const summary=el('div','hl-tools');
  summary.append(heading(text('pointSummary',{n:p.anchors.length,layers:p.shifts.length})),
    badge(text('pointMaximum',{ms:p.maxErrorMs,limit:p.toleranceMs})));
  host.append(summary);
  for (const s of p.shifts) host.append(note(text('shift',{what:lane(s.motionIndex),
    from:s.fromMs,to:s.toMs,by:signed(s.deltaMs)})));
  const {wrap,panel}=group('pointTimes');
  const list=el('ol','hl-jobs');
  for (const a of p.anchors) {
    const row=el('li','hl-line');
    row.append(el('strong','',caption(a)),note(text('pointTimesRow',{frame:a.frameMs,cue:a.cueMs})),
      badge(text('pointError',{ms:signed(a.errorMs)})));
    list.append(row);
  }
  panel.append(note(text('pointDirection')),list);
  wrap.open=preview;
  host.append(wrap);
}

// Points belong only to this source layer, revision and visible window.
// A new inspection detaches this editor and discards its temporary basket.
export function pointEditor(layer,lanes,ctx) {
  const {head,track,query,signal}=ctx;
  const host=el('div','hl-stack hl-points');
  const anchors=[];
  const list=el('ol','hl-jobs');
  const form=el('form','hl-tools');
  const tolerance=numberField('pointTolerance',0,0,1000);
  tolerance.required=true;
  const submit=button(text('pointPreview'));
  submit.type='submit';
  const message=note('');
  const result=el('div','hl-stack');
  result.setAttribute('aria-live','polite');
  message.setAttribute('role','status');
  const title=heading('');
  let ticket=0,busy=false;
  const current=token=>token===ticket && !signal.aborted && host.isConnected && ctx.current();
  function invalidate() { if (!busy) { ticket++;result.replaceChildren(); } }
  function refresh() {
    invalidate();
    const ms=tolerance.valueAsNumber;
    const measure=measurePoints(layer,lanes,anchors);
    submit.disabled=busy || anchors.length<2 || !measure || !count(ms) || ms>1000 || ms<measure.minimumMs;
    message.textContent=text(anchors.length<2?'pointMore':
      !count(ms) || ms>1000?'pointRange':ms<measure?.minimumMs?'pointIncompatible':'pointHint',
      {ms:measure?.minimumMs});
  }
  function render() {
    host.hidden=!anchors.length;
    title.textContent=text('pointCount',{n:anchors.length});
    list.replaceChildren();
    for (const [i,a] of anchors.entries()) {
      const row=el('li','hl-line'), name=caption(a);
      const remove=button(text('pointRemove'),()=>{
        if (busy) return;
        anchors.splice(i,1);
        render();
        const next=list.children[Math.min(i,anchors.length-1)]?.querySelector('button');
        (next || host.parentNode.querySelector('[data-add-point]'))?.focus();
      });
      remove.setAttribute('aria-label',text('pointRemoveWhich',{name}));
      row.append(note(name),remove);
      list.append(row);
    }
    refresh();
  }
  function add(a) {
    if (busy) return;
    invalidate();
    if (anchors.some(b=>b.motionIndex===a.motionIndex && b.sourceFrame===a.sourceFrame)) {
      message.textContent=text('pointDuplicate');
    } else if (anchors.length>=24) {
      message.textContent=text('pointFull');
    } else if (!measurePoints(layer,lanes,[a])) {
      return;
    } else {
      anchors.push(a);
      render();
    }
    message.scrollIntoView({block:'nearest'});
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    if (busy || submit.disabled) return;
    const suggestion={mode:'anchors',cueLayer:layer.index,anchors:anchors.slice(),toleranceMs:tolerance.valueAsNumber};
    const token=++ticket;
    result.replaceChildren(progress());
    try {
      const p=await query('suggest',{track,revision:head.revision,suggestion},signal);
      if (!current(token)) return;
      if (!validPointPlan(p,head,layer,lanes,suggestion)) {
        feedback(result,{code:p.latestRevision===head.revision?'rlink.changed':'rlink.conflict'});
        result.append(button(text('checkVersion'),()=>ctx.openTrack(track)));
        return;
      }
      const box=el('div','hl-stack hl-proposal-preview');
      pointEvidence(box,p,true);
      result.replaceChildren(box);
      if (!p.affected.length) {
        result.append(note(text('pointNoMove')));
      } else {
        const confirmation=el('div','hl-stack');
        const edit=ctx.editAllowed && p.editAllowed===true;
        const save=button(text(edit?'publishSuggestion':'draftSuggestion',{n:head.revision+1}),async()=>{
          if (!current(token) || busy) return;
          const params={...suggestion,proposalId:p.proposalId};
          const draft=text('pointDraft',{track,n:head.revision,params:JSON.stringify(params)});
          if (!edit) return ctx.draft(draft);
          busy=true;
          const controls=Array.from(host.querySelectorAll('input,button')).filter(c=>!c.disabled);
          for (const control of controls) control.disabled=true;
          try { await ctx.commit(confirmation,save,{suggestion:params},draft); }
          finally {
            busy=false;
            for (const control of controls) control.disabled=false;
          }
        },'primary');
        if (!edit) confirmation.append(note(text('editNeeded')));
        const actions=el('div','hl-tools');
        actions.append(save,button(text('dismissSuggestion'),()=>{invalidate();submit.focus();}));
        confirmation.append(note(text('previewHint')),actions);
        result.append(confirmation);
      }
      result.scrollIntoView({block:'nearest'});
    } catch (error) {
      if (!current(token)) return;
      feedback(result,error.detail || error);
      result.append(note(text('pointBlocked')),button(text('checkVersion'),()=>ctx.openTrack(track)));
    }
  };
  tolerance.oninput=refresh;
  const clear=button(text('pointClear'),()=>{
    if (busy) return;
    anchors.length=0;
    tolerance.value='0';
    render();
    host.parentNode.querySelector('[data-add-point]')?.focus();
  });
  form.append(label('pointTolerance',tolerance),submit,clear);
  host.append(title,list,form,message,result);
  host.hidden=true;
  return {host,add,invalidate};
}
