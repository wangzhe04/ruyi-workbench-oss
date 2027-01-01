// The motion panel: one take, its records, and the motion studio. Loaded when a motion is opened for the first time.
import { el } from './util.js';
import { t } from './i18n.js';
import { count, positive, runId, rows } from './hyperlink-core.js';
import { matchingPreviews, coverage, editorVerified, aligned, semanticScore, validClip, preferredClip, promptBatch, castOf } from './hyperlink-model.js';
import { mountPlayback } from './hyperlink-playback.js';
import { mountDelivery } from './hyperlink-delivery.js';
import { mountCatalog, catalogLine } from './hyperlink-catalog.js';
import { timingSource, revertedTime } from './hyperlink-timing-model.js';
import { referenceSource, inventorySource } from './hyperlink-brief-model.js';
import { auditionDetails, constraintWarnings, olderFindings, evidenceShortcut, unmeasuredDraft } from './hyperlink-body.js';
import { conclusions, mountFindings, flagged, whose, summary as concluded } from './hyperlink-findings.js';
import { saying } from './hyperlink-sayings.js';
import { bodyRank } from './hyperlink-body-model.js';
import { mountSelection, mountIntervals, showComparison } from './hyperlink-actions.js';
import { mountSearch, motionDetails, editorDetails, playbackDetails, reportSummary, jobTiming } from './hyperlink-library.js';
import { text, note, heading, button, opName, statusText, date, feedback, badge, group } from './hyperlink-controls.js';
import { metricList, clipTitle, clipKind, partialStatus } from './hyperlink-evidence.js';
import { mountLook, stageMarks, takePicture, restPictures } from './hyperlink-look.js';
import { aboutLine, entryNote, nameLine } from './hyperlink-rename.js';
import { coverOf, readCovers } from './work-covers.js';

const stale=()=>Object.assign(new Error('stale'),{detail:{code:'rlink.stale'}});

function receiptNote(item) {
  const info=el('details','hl-meta');
  info.append(el('summary','',text('identity')));
  const tokens=[item.ref,item.sha256?'SHA-256  '+item.sha256:'',runId(item.jobId)?'ID  '+item.jobId:''];
  for (const value of tokens.filter(Boolean)) info.append(el('code','',value));
  return info;
}

// How a take looks in the list: its name, what it is, and only what needs attention.
function entry(row) {
  const line=el('span','hl-line'), caption=el('strong','',clipTitle(row)), parts=[line];
  caption.prepend(el('span','hl-role'));
  // Two lines for each: the name with its length, and what is different about it, or when it was made.
  const said=entryNote(row.work);
  line.append(caption,el('span','hl-id',(row.frames/row.fps).toFixed(1)+' s'));
  parts.push(el('span','hl-sub'+(said?' hl-said':''),said || [date(row.updated),row.work?.name?'':row.run.slice(0,6)].filter(Boolean).join(' · ')));
  if (row.state==='partial') parts.push(badge(partialStatus(row),'warn'));
  if (row.fit?.passed===false && !unmeasuredDraft(row)) parts.push(badge(text('fitFailed'),'warn'));
  if (row.scope==='masters') parts.push(badge(text('masterReceipt'),'warn'));
  if (row.quality_gate==='fail') parts.push(badge(text('qualityFail'),'warn'));
  if (row.awaitingVerification) parts.push(badge(text('needsVerification'),'warn'));
  const warnings=constraintWarnings(row);
  if (warnings.length) {
    const alert=badge('','warn');
    alert.title=warnings.join(' · ');
    alert.append(el('span','hl-flag-full',alert.title),el('span','hl-flag-short',text('warningCount',{n:warnings.length})));
    parts.push(alert);
  }
  // Nothing above has a word for it: a fault that only the list of the engine names.
  if (parts.length===2 && rows(row.findings,64).some(f=>f?.status==='failed')) parts.push(badge(text('file.flagged'),'warn'));
  const rank=bodyRank(row);
  if (rank) parts.push(badge(text('bodyRank',{n:rank}),'rank'));
  return parts;
}

function facts(item,listed) {
  const hints=el('div','hl-tools hl-facts');
  if (revertedTime(item)) hints.append(badge(text('mapRevertedNotice'),'warn'));
  const cast=castOf(item);
  if (cast) hints.append(badge(text('castCount',{n:cast.count})));
  if (!listed && item.fit?.passed===false && !unmeasuredDraft(item)) hints.append(badge(text('fitFailed'),'warn'));
  if (item.state==='partial') hints.append(badge(partialStatus(item),'warn'));
  if (item.scope==='masters') hints.append(badge(text('mastersOnly'),'warn'));
  for (const warning of constraintWarnings(item,listed)) hints.append(badge(warning,'warn'));
  return hints;
}
function origin(item) {
  const list=el('div','hl-tools');
  list.append(badge(clipKind(item)),badge(item.fps+' fps'));
  if (item.fidelity==='contains_estimated_pose') list.append(badge(t('hyperlink.estimated'),'warn'));
  if (item.fidelity==='untracked' || !item.fidelity) list.append(badge(text('uncertain'),'warn'));
  if (item.fidelity==='retargeted') list.append(badge(text('retargeted')));
  if (count(item.seed)) list.append(badge(text('seed',{seed:item.seed})));
  if (count(item.batch) && count(item.sample)) list.append(badge(text('sample',{batch:item.batch,n:item.sample})));
  const batch=promptBatch(item);
  if (batch && positive(item.candidate)) list.append(badge(text('promptIndex',{n:item.candidate,total:batch.count})));
  const score=semanticScore(item);
  if (score) list.append(badge(text('cosine')+' '+score.value));
  for (const label of rows(item.labels,8)) if (typeof label==='string' && /^[\p{L}\p{N}_.-]{1,48}$/u.test(label)) list.append(badge('#'+label));
  return list;
}

function showTake(pane,item,shell,{signal,editAllowed,choose,range}) {
  const {sessionId,query,current,draft,openTrack,openPlans,openClip,memory}=shell;
  const ctx={sessionId,signal,current,query,draft,editAllowed,openTrack,openPlans,choose,taken:shell.taken};
  const same=()=>!signal.aborted && current() && shell.take?.ref===item.ref && shell.take.sha256===item.sha256;
  const head=el('div','hl-head'), summary=el('div','hl-take-says'), pinned=shell.pinned;
  const role=pinned?(pinned.ref===item.ref?'A':'B')+' · ':'';
  const about=aboutLine(item,ref=>choose(ref));
  summary.append(nameLine(item,clipTitle,{...ctx,...shell.renaming(item)},role),...(about?[about]:[]),note(text('frames',{n:item.frames})+' · '+(item.frames/item.fps).toFixed(2)+' s'));
  if (pinned && pinned.ref!==item.ref) summary.append(note('A · '+pinned.label));
  const actions=el('div','hl-tools hl-pinning'), error=el('div','hl-error');
  const pin=button(text(pinned?'unpin':'pin'),()=>{
    if (signal.aborted) return;
    shell.pinned=pinned?null:{ref:item.ref,sha256:item.sha256,source:referenceSource(item),label:clipTitle(item)+(item.work?.name?'':' · '+item.run.slice(0,6))};
    choose(item.ref);
    pane.querySelector('.hl-pinning button:last-child')?.focus({preventScroll:true});
  });
  if (pinned && pinned.ref!==item.ref) {
    const compare=button(text('compare'),async()=>{
      compare.disabled=true;
      try {
        const {candidates}=await query('compare',{ref:pinned.ref,otherRef:item.ref},signal);
        if (signal.aborted || pinned!==shell.pinned) return;
        const [a,b]=rows(candidates,2);
        if (!validClip(a) || !validClip(b) || a.ref!==pinned.ref || a.sha256!==pinned.sha256 || b.ref!==item.ref || b.sha256!==item.sha256) throw stale();
        const child=shell.newDetail();
        pane.replaceChildren();
        pane.scrollTop=0;
        showComparison(pane,a,b,{...ctx,signal:child});
        pane.querySelector('[data-choice=A]')?.focus({preventScroll:true});
      } catch (e) {
        if (!signal.aborted) feedback(error,e.detail || e);
      } finally { compare.disabled=false; }
    },'primary');
    actions.append(compare);
  }
  const how=el('div','ms-group hl-look-tabs'), side=el('div','hl-tools');
  actions.append(pin);
  side.append(how,actions);
  head.append(summary,side);
  const take=el('div','hl-take');
  pane.append(take);
  take.append(head);
  if (pinned?.ref===item.ref) take.append(note(text('pinned')));
  take.append(error);
  const list=conclusions(item,olderFindings(item)), hints=facts(item,!!list);
  if (list) {
    const go=button(concluded(list),()=>{
      const lines=pane.querySelector('.hl-findings');
      lines?.scrollIntoView({block:'start'});
      (lines?.querySelector('button') || lines?.closest('.hl-pane'))?.focus({preventScroll:true});
    });
    go.dataset.go='evidence';
    if (flagged(list)) go.classList.add('hl-flag');
    hints.append(go);
  } else evidenceShortcut(hints,pane,item);
  if (hints.childElementCount) take.append(hints);

  // ---- see it: the 3D view first, the rendered film one click away
  const media=el('section','hl-media');
  // Without the engine nothing can be opened. The small picture is what is left to look at.
  if (shell.away()) { pin.hidden=true; showLeft(pane,item,shell,signal); return; }
  let intervals=null, movie=null, playback=null, playhead=null;
  const look=mountLook(take,[{item,label:clipTitle(item)}],{...ctx,openClip,refusal:shell.refusal,dragFrame:shell.takeDragFrame?.(item.ref),
    marks:stageMarks(item),film:media,hasFilm:matchingPreviews(item).length>0,tabs:how,
    onRange:bounds=>intervals?.setRange(bounds),seekFilm:frame=>seekFilm(frame)});
  signal.addEventListener('abort',()=>movie?.abort(),{once:true});
  const previews=matchingPreviews(item);
  const renderPreview=index=>{
    movie?.abort();
    movie=new AbortController();
    playback=null;
    playhead=null;
    const preview=previews[index];
    media.replaceChildren();
    if (!preview) {
      media.append(heading(text('unreviewed')),note(text('noPreview')));
      if (!revertedTime(item)) media.append(button(text('askReview'),()=>draft(text('reviewDraft',{ref:item.ref}))));
      return;
    }
    const span=coverage(preview), tools=el('div','hl-tools');
    if (previews.length>1) {
      const picker=el('select');
      picker.setAttribute('aria-label',text('choosePreview'));
      previews.forEach((p,i)=>picker.add(new Option(text('coverage',{start:p.sourceStart,end:p.sourceEnd-1}),String(i),false,i===index)));
      picker.onchange=()=>renderPreview(Number(picker.value));
      tools.append(picker);
    } else tools.append(el('strong','',text('coverage',{start:span.start,end:span.end-1})));
    tools.append(badge(text(aligned(preview)?'aligned':'approximate')));
    if (preview.joints===15) tools.append(badge(text('proxy')));
    media.append(tools);
    const player=el('div','hl-player');
    media.append(player);
    const align=button(text('goAlign'),()=>openTrack(''));
    align.dataset.go='align';
    const pick=button(text('pickFrame'),()=>{
      if (!count(playhead)) return;
      playback?.freeze();
      shell.pickedFrame={ref:item.ref,sha256:item.sha256,frame:playhead};
      intervals.setFrame(playhead);
      intervals.open();
      tools.append(align);
      shell.say(text('frameHeld',{frame:playhead}));
    });
    if (aligned(preview)) tools.append(pick);
    playback=mountPlayback(player,[{label:clipTitle(item),preview}],{sessionId,signal:movie.signal,current,
      onFrame:frame=>{ playhead=frame; },onReady:ready=>{ pick.disabled=!ready; }});
  };
  renderPreview(0);

  // ---- use it
  const delivery=el('section','hl-stack hl-delivery'), direct=inventorySource(item);
  if (timingSource(direct)) ctx.beginTiming=range2=>{
    if (!same()) return;
    const sequence=direct.frames>300;
    const store=sequence?(memory.beats?.active?memory.beats:memory.sequence??={drafts:{}}):memory;
    const fields=store.fields??={};
    fields.skeleton=direct.skeleton;
    if (sequence) store.source=direct;
    else {
      store.ref=direct.ref;
      store.sha=direct.sha256;
      fields.seconds=direct.frames/30;
    }
    store.local={key:direct.ref+'@'+direct.sha256,mode:'off',open:true,first:range2.startFrame,last:range2.endFrame-1};
    memory.mode=sequence?'sequence':'single';
    shell.showTab('brief').then(()=>shell.root.querySelector('[data-time=mode]')?.focus());
  };
  mountDelivery(delivery,item,{...ctx,preflight:direct && (()=>{
    if (!same()) return;
    const fields=memory.fields??={};
    fields.skeleton ||= direct.skeleton;
    const seconds=item.frames/item.fps;
    if (seconds>=1 && seconds<=10) fields.seconds ??= seconds;
    memory.ref=direct.ref;
    memory.sha=direct.sha256;
    memory.mode='single';
    shell.showTab('brief').then(()=>shell.root.querySelector('.hl-brief [name=effort]')?.focus({preventScroll:true}));
  })});
  take.append(delivery);
  const options=el('section','hl-stack hl-options');
  mountSelection(options,item,ctx);
  mountCatalog(options,item,{...ctx,openClip,catalogChanged:shell.renaming(item).changed,refresh:shell.refresh,filtered:shell.filtered});
  pane.append(options);

  function seekFilm(frame) {
    const selected=Number(media.querySelector('select')?.value || 0);
    const target=previews.findIndex(p=>aligned(p) && p.sourceStart<=frame && p.sourceEnd>frame);
    if (target<0) return false;
    if (target!==selected) renderPreview(target);
    return playback?.seek(frame) || false;
  }
  intervals=mountIntervals(pane,item,ctx,(frame,end)=>look.seek(frame,end) || seekFilm(frame));

  // ---- check it
  pane.append(heading(text('evidence')));
  // With a list of conclusions the measurements behind them are one closed box.
  let numbers=pane;
  if (list) {
    mountFindings(pane,list,{draft,ref:item.ref,say:f=>saying(f,item.fps),named:f=>f.args?.take===item.candidate?'':whose()(f),jump:(first,last)=>{ if (last<item.frames) intervals.select(first,last+1); }});
    const {wrap,panel}=group('findings.numbers');
    pane.append(wrap);
    numbers=panel;
  }
  numbers.append(metricList(item));
  motionDetails(numbers,item,intervals);
  if (item.delivery==='ue_package_only') pane.append(note(t('hyperlink.package')));
  if (!list && rows(item.checks).some(c=>c?.name==='seam_sliding' && c.status==='inconclusive')) pane.append(note(t('hyperlink.contact')));
  const from=origin(item);
  if (from.childElementCount) pane.append(from);
  pane.append(receiptNote(item));
  const records=el('div','hl-tools');
  for (const [key,id] of [['inspectTask',item.run],['analysisRecord',item.analysis?.run],['editorRecord',item.editor?.run]]) {
    if (runId(id)) records.append(button(text(key),()=>shell.record(id)));
  }
  pane.append(records);
  if (range?.ref===item.ref && range.sha256===item.sha256 && range.frames===item.frames &&
      (range.fps===undefined || range.fps===item.fps) && count(range.start) && count(range.end) &&
      range.start<range.end && range.end<=item.frames) intervals.select(range.start,range.end);
}

function showLeft(pane,item,shell,signal) {
  const picture=el('div'), records=el('div','hl-tools'), {wrap,panel}=group('findings.numbers');
  records.append(button(text('inspectTask'),()=>shell.record(item.run)));
  panel.append(metricList(item),origin(item));
  const about=note('');
  pane.append(picture,about,wrap,records);
  void readCovers([item],shell.query,signal).then(()=>{
    if (signal.aborted) return;
    const cover=coverOf(item)?.image, image=cover && el('img','hl-left-cover');
    about.textContent=text(image?'away.picture':'away.noPicture');
    if (!image) return;
    image.src=cover;
    image.alt=clipTitle(item);
    picture.append(image);
  });
}
function showRecord(pane,r,shell) {
  const {draft,openClip}=shell;
  if (r.quality_gate==='fail') pane.append(badge(text('qualityFail'),'warn'));
  if (r.awaitingVerification) pane.append(badge(text('needsVerification'),'warn'));
  const list=conclusions(r,olderFindings(r));
  // A conflict of one candidate or phase has no line of its own in the list. The others are the checks once more.
  for (const c of rows(r.conflicts).filter(c=>!list || c.candidate!=null || c.phase!=null)) pane.append(note([c.kind,c.phase!=null?text('conflictPhase',{n:c.phase}):''].filter(Boolean).join(' · ')));
  const verified=editorVerified(r), scoped=r.scope==='masters';
  if (r.operation==='motion_editor_playback') playbackDetails(pane,r);
  else if (r.operation==='motion_editor_import' || r.editor) {
    const section=el('section','hl-media');
    section.append(heading(text(verified?'editorVerified':'editorUnverified')));
    if (verified) {
      const frames=rows(r.editor.sampledFrames,16).filter(count);
      section.append(note(t('hyperlink.editor.other',{count:r.editor.tracks})+(frames.length?' · '+text('samples',{frames:frames.join(', ')}):'')));
      section.append(note(text('checkLimit')));
      editorDetails(section,r.editor,openClip);
    } else section.append(note(text('recoveryHint')));
    const importId=r.editor?.verifyOnlyId || r.jobId;
    if (runId(importId)) section.append(button(text('verifyDraftBtn'),()=>draft(text('verifyDraft',{job:importId}))));
    pane.append(section);
  }
  if (r.delivery==='ue_package_only') pane.append(note(t('hyperlink.package')));
  for (const warning of constraintWarnings(r,!!list)) pane.append(badge(warning,'warn'));
  if (list) mountFindings(pane,list,{named:whose(r),say:f=>saying(f)});
  const batch=promptBatch(r);
  if (batch) pane.append(note(text('promptBatch',{n:batch.count,reuses:batch.reuses,frames:batch.frames.join(', ')})));
  if (scoped && ['done','partial'].includes(r.state)) pane.append(badge(text('mastersOnly'),'warn'));
  if (r.operation==='motion_analyze' && r.state==='done') reportSummary(pane,r.analysis);
  if (r.operation==='motion_audition' && r.state==='done') auditionDetails(pane,r.audition,openClip,rows(r.differs,8));
  jobTiming(pane,r.timing);
  const masters=rows(r.artifacts,128).filter(a=>a?.type==='motion.clip' && a.role==='master');
  if (['done','partial'].includes(r.state) && masters.length && !r.legacy) {
    pane.append(button(text('openCandidates',{n:masters.length}),()=>shell.openRun(r.run),'primary'));
  }
  if (r.replaceRange && positive(r.replaceRange.generatedFrames) && count(r.replaceRange.preservedFrames)) pane.append(
    note(t('hyperlink.patch.other',{count:r.replaceRange.generatedFrames,preserved:r.replaceRange.preservedFrames})));
  if (r.state==='partial') pane.append(badge(partialStatus(r),'warn'));
  else if (r.quality?.passed===false) pane.append(note(text('notPassed')));
}

async function showStudio(section,shell,signal) {
  const {query,draft}=shell;
  const studio=await query('studio',{},signal), worker=studio.referenceWorker, info=el('div','hl-stack');
  const actions=el('div','hl-tools'), results=el('div','hl-stack'), selected=new Set();
  const importButton=button(text('checkSelected'),()=>{
    if (selected.size) draft(text('importDraft',{ids:[...selected].join(', ')}));
  });
  importButton.disabled=true;
  let offset=0;
  const scan=button(text('scanJobs'),async()=>{
    scan.disabled=true;
    try {
      const page=await query('studio',{scan:true,offset},signal);
      if (signal.aborted) return;
      for (const item of page.items) {
        const line=el('label','hl-tools'), check=el('input');
        check.type='checkbox';
        check.onchange=()=>{
          if (check.checked) selected.add(item.id); else selected.delete(item.id);
          for (const other of results.querySelectorAll('input')) other.checked=selected.has(other.value);
          importButton.disabled=!selected.size;
        };
        check.value=item.id;
        check.checked=selected.has(item.id);
        line.append(check,el('span','hl-sub',[item.operation,item.path,item.seconds?item.seconds.toFixed(2)+' s':'','SHA-256 '+item.sha256].filter(Boolean).join(' · ')));
        if (item.legacy) line.append(badge(text('needsVerification'),'warn'));
        if (item.quality_gate==='fail') line.append(badge(text('qualityFail'),'warn'));
        results.append(line);
      }
      if (!page.items.length) results.append(note(text('noMasters')));
      offset=page.nextOffset;
      if (offset===undefined) scan.hidden=true;
      else scan.textContent=text('nextPage');
    } catch { if (!signal.aborted) results.append(note(text('scanError'))); }
    finally { scan.disabled=false; }
  });
  scan.dataset.go='scan';
  actions.append(scan,importButton,button(text('followVideo'),()=>draft(text('followDraft'))));
  info.append(heading(text('scanJobs')),note(text('historyHint')),actions,results,
    heading(text('connection')),note(studio.studio),
    note(text('engineVersion',{version:worker.engine||'?',worker:worker.registered||'—'})),
    badge(text(worker.recommended?'workerReady':'workerCheck'),worker.recommended?'':'warn'));
  if (worker.command) info.append(note(worker.command));
  if (worker.bundled) info.append(note(text('bundledPath',{path:worker.bundled})));
  info.append(note(text('localHelper')),heading(text('editorGrants')));
  if (!studio.grants.length) info.append(note(text('noGrants')));
  for (const item of studio.grants) {
    const line=el('div','hl-tools');
    line.append(note([item.alias,item.engine,text(item.writable?'writeGrant':'readGrant')].join(' · ')),
      button(text('checkProject'),()=>draft(text('inspectProject',{project:item.alias}))));
    info.append(line);
  }
  section.append(info);
}

let planning=null;
export const panel={
  valid:validClip, preferred:preferredClip, search:mountSearch, entry, show:showTake, record:showRecord, studio:showStudio,
  labels:(node,row)=>catalogLine(node,row.catalog,row.work?.name), picture:takePicture, rest:restPictures, opName, statusText,
  warm:()=>import('./hyperlink-brief.js'),
  async brief(section,shell,signal) {
    // Fetched once. After that the page stands in the same moment as the click.
    if (!planning) { planning=await import('./hyperlink-brief.js'); if (signal.aborted) return; }
    planning.renderBrief(section,{query:shell.query,signal,current:shell.current,openClip:shell.openClip,draft:shell.draft,pinned:shell.pinned?.source,history:shell.record},
      shell.take && revertedTime(shell.take)?null:shell.take,shell.memory);
  },
  async beats(plan,track,memory) {
    const {beatDraft}=await import('./hyperlink-dialogue-model.js');
    memory.mode='sequence';
    memory.beats={...beatDraft(plan),track};
  }
};
