import { el } from './util.js';
import { text, note, heading, button, opName, statusText, badge, feedback, numberField, date, label, group, progress, trackInput } from './hyperlink-controls.js';
import { runId, trackName, rows, count, positive, digest, refRun, frameRange, cueEvents, soundEvents, timedLayer, mediaKind } from './hyperlink-core.js';
import { trackEditor, mountMedia, motionLanes, cueButtons, anchorEvidence } from './hyperlink-alignment.js';
import { mountTransfer, exportButton } from './hyperlink-transfer.js';
import { mountSuggestions, suggestionEvidence, eventName } from './hyperlink-orchestration.js';

const identifier = value => typeof value === 'string' && /^[a-z][a-z0-9_.-]{0,47}$/.test(value);
const times = (start,end) => text('times',{start,end});
const seconds = ms => (ms/1000).toFixed(3)+' s';
const reasons = new Set(['delivery_unavailable','authorization_required','parameters_missing',
  'upstream_changed','blocked','unverified','failed','editorial']);
const layers = {'motion.clip':'layerMotion','motion.proxy':'layerProxy','video':'layerVideo','audio':'layerAudio',
  'subtitle':'layerSubtitle','transcript':'layerTranscript','image':'kind.image','text':'kind.text'};
const layerName = type => Object.hasOwn(layers,type) ? text(layers[type]) : Object.hasOwn(layers,mediaKind(type)) ? text(layers[mediaKind(type)]) : text('asset');

function meter(band,start,end,lo,hi,cls) {
  if (!count(start) || !positive(end) || start>=hi || end<=lo || end<=start) return;
  const bar = el('span',cls);
  bar.style.left = (100*(Math.max(start,lo)-lo)/(hi-lo))+'%';
  bar.style.width = (100*(Math.min(end,hi)-Math.max(start,lo))/(hi-lo))+'%';
  band.append(bar);
}

function showLayer(host,layer,lo,hi,narrow,openClip,lanes,editor) {
  if (!layer || !frameRange(layer.atMs,layer.endMs,86400000)) return;
  const row = el('div','hl-channel');
  const info = el('div','hl-line');
  const name = identifier(layer.lane) ? layer.lane : text('layer');
  const type = layerName(layer.type);
  const anchor = el('strong','',(count(layer.index) ? text('laneIndex',{n:layer.index+1})+' · ' : '')+name+' · '+type);
  info.append(anchor,el('span','hl-id',times(Math.max(lo,layer.atMs),Math.min(hi,layer.endMs))));
  const band = el('div','hl-band');
  meter(band,layer.atMs,layer.endMs,lo,hi,'hl-extent');
  row.append(info,band);
  const meta = el('div','hl-tools');
  if (refRun(layer.ref) && layer.type==='motion.clip') {
    meta.append(button(text('viewMotion'),()=>openClip(layer.ref)));
  }
  if (Array.isArray(layer.sourceFrames) && layer.sourceFrames.length===2 && frameRange(...layer.sourceFrames,1e6)) {
    meta.append(badge(text('coverage',{start:layer.sourceFrames[0],end:layer.sourceFrames[1]-1})));
  }
  for (const s of rows(layer.seams,24)) {
    if (s && frameRange(s.startMs,s.endMs,hi) && s.startMs>=lo) {
      meter(band,s.startMs,s.endMs,lo,hi,'hl-mark');
      meta.append(button(text('seamTime',{start:s.startMs,end:s.endMs}),()=>narrow(s.startMs,s.endMs)));
    }
  }
  if (meta.childElementCount) row.append(meta);
  const cues = rows(layer.cues,32).filter(c=>frameRange(c?.startMs,c?.endMs,hi) && c.startMs>=lo);
  for (const cue of cues) meter(band,cue.startMs,cue.endMs,lo,hi,'hl-cue');
  if (cues.length) {
    const {wrap,panel} = group('cueIntervals');
    cueButtons(panel,layer,cues,narrow,lanes,editor);
    if (cues.length<=4) wrap.open=true;
    if (layer.partial) panel.append(note(text('zoomHint')));
    row.append(wrap);
  }
  if (layer.precision === 'chunk') row.append(note(text('asrLimit')));
  if (mediaKind(layer.type)==='audio' && layer.precision==='energy') {
    const hint=el('div','hl-tools');
    hint.append(badge(text('precision.energy')),note(text(timedLayer(layer)?'soundHint':'soundWindowEmpty')));
    row.append(hint);
  }
  if (layer.precision === 'declared') row.append(note(text('declared')));
  host.append(row);
}

function addMarker(host,track,head,window,ctx,reload) {
  if (head.revision !== head.latestRevision || !digest(head.digest) || head.run !== refRun(head.ref)) return;
  const {wrap,panel} = group('addMarker');
  const {signal,query,editAllowed,draft} = ctx;
  const form = el('form','hl-tools');
  const name = trackInput('beat');
  name.maxLength=48;
  name.setAttribute('aria-label',text('event'));
  const at = numberField('atMs',window[0],window[0],window[1]-1);
  const submit = button(text(editAllowed ? 'saveMarker' : 'draftMarker'));
  submit.type='submit';
  const status = el('div','hl-stack');
  form.append(label('event',name),label('atMs',at), submit);
  form.onsubmit = async e => {
    e.preventDefault();
    const event = name.value.trim(), atMs = at.valueAsNumber;
    if (!identifier(event) || !count(atMs) || atMs<window[0] || atMs>=window[1]) {
      status.replaceChildren(progress(text('badEvent'))); return;
    }
    if (!editAllowed) return draft(text('markerDraft',{track,event,atMs,n:head.revision}));
    submit.disabled = true;
    status.replaceChildren(progress());
    try {
      const result = await query('select',{track,run:head.run,ref:head.ref,digest:head.digest,
        expectedRevision:head.revision,preserveLayers:true,marker:{event,atMs}},signal);
      if (signal.aborted || !host.isConnected) return;
      if (result.revision !== head.revision+1) throw Error('revision');
      reload(result.revision);
    } catch (e) {
      if (!signal.aborted && host.isConnected) {
        feedback(status,e.detail || e);
        status.append(note(text('checkBeforeRetry')),button(text('checkVersion'),()=>reload()));
      }
    }
  };
  panel.append(note(text('markerHint')),form,status);
  host.append(wrap);
}

export async function renderTimeline(host,ctx) {
  const {signal,query,draft,activeTrack,pager,offset,openClip} = ctx;
  const {tracks,total,editAllowed,unreadable} = await query('tracks',{offset},signal);
  if (signal.aborted) return;
  const wrap = el('div','hl-timeline hl-stack');
  const form = el('form','hl-tools hl-track');
  const matches=ctx.pickedFrame && rows(tracks,80).filter(r=>r?.ref===ctx.pickedFrame.ref && trackName(r.track));
  const name = trackInput(activeTrack || (matches?.length===1 && total<=80 ? matches[0].track : ''));
  const picker = el('select');
  picker.setAttribute('aria-label',text('tracks'));
  picker.add(new Option(text('knownTracks'),''));
  for (const row of rows(tracks,80)) if (trackName(row?.track)) {
    picker.add(new Option(row.track+' · '+text('revision',{n:row.revision}),row.track));
  }
  if (picker.options.length>1) {
    if (!name.value && !ctx.pickedFrame) name.value=picker.options[1].value;
    picker.value=name.value;
    form.append(picker);
  }
  const open = button(text('openTrack'));
  open.type = 'submit';
  const called=label('track',name);
  form.append(called,open);
  const details = el('div','hl-stack');
  // With a list to choose from, the name is only typed for a timeline that is not in it.
  const typed=on=>{ called.hidden=open.hidden=!on; };
  if (picker.options.length>1) {
    const other=button(text('trackOther'),()=>{ typed(called.hidden); if (!called.hidden) name.focus(); });
    form.append(other);
    typed(false);
  } else form.hidden=true;
  wrap.append(form);
  if (total>80) wrap.append(pager(total,80));
  if (positive(unreadable)) wrap.append(note(text('unreadable',{n:unreadable})));
  wrap.append(details);
  mountTransfer(wrap,{...ctx,tracks,editAllowed:editAllowed===true});
  host.append(wrap);
  let ticket = 0, playing=null;
  // The player ends with the version it shows, not with the page.
  const endWatch=()=>{ playing?.abort(); playing=null; };
  signal.addEventListener('abort',endWatch,{once:true});
  async function inspect(track,revision) {
    const token=++ticket;
    endWatch();
    if (!trackName(track)) { details.replaceChildren(progress(text('trackHint'))); return; }
    const valid = () => !signal.aborted && token===ticket;
    ctx.rememberTrack(track);
    details.replaceChildren(progress());
    try {
      const head = await query('selected',{track,revision},signal);
      if (!valid()) return;
      if (!positive(head.revision) || !positive(head.latestRevision)) {
        details.replaceChildren(note(text('noTrack'))); return;
      }
      const option = Array.from(picker.options).find(o=>o.value===track);
      if (option) {
        option.text=track+' · '+text('revision',{n:head.latestRevision});
        picker.value=track;
      }
      const controls = el('form','hl-tools hl-revision');
      const number = numberField('revisionLabel',head.revision,1,head.latestRevision);
      const read = button(text('readRevision'));
      read.type='submit';
      controls.append(label('revisionLabel',number),read,
        button(text('latestRevision',{n:head.latestRevision}),()=>inspect(track)));
      controls.onsubmit = e => { e.preventDefault(); inspect(track,number.valueAsNumber); };
      if (head.revision!==head.latestRevision) controls.append(badge(text('oldRevision'),'warn'));
      // Older versions and the export are there when they are needed, the picture comes first.
      const versions=el('details','hl-meta hl-versions'), summary=el('summary','',text('versionNow',{n:head.revision,total:head.latestRevision}));
      versions.open=head.revision!==head.latestRevision;
      versions.append(summary,controls);
      details.replaceChildren(versions);
      if (!['done','partial'].includes(head.state)) {
        details.append(note(text('stale'))); return;
      }
      if (runId(head.run) && head.run===refRun(head.ref)) {
        const source=el('details','hl-meta');
        source.append(el('summary','',text('selectionId',{ref:head.run.slice(0,8)+'…'})),el('code','',head.ref));
        versions.append(source);
      }
      if (!positive(head.layers)) {
        details.append(note(text('noLayers')),
          button(text('draftLayers'),()=>draft(text('layersDraft',{track,n:head.revision}))));
        return;
      }
      exportButton(track,head.revision,controls,ctx);
      let request = 0;
      const pane = el('div','hl-stack'), watch=el('div','hl-look hl-watch');
      let shown=false;
      details.append(watch,pane);
      async function show(startMs,endMs) {
        const next=++request;
        pane.replaceChildren(progress());
        try {
          const data = await query('timeline',{track,revision:head.revision,startMs,endMs},signal);
          if (!valid() || next!==request) return;
          const [lo,hi]=rows(data.window,2);
          if (!positive(data.durationMs) || data.revision!==head.revision || !frameRange(lo,hi,data.durationMs)) throw Error('timeline range');
          const range = el('form','hl-tools hl-window');
          const from = numberField('msFrom',lo,0,data.durationMs-1), to = numberField('msTo',hi,1,data.durationMs);
          const inspectRange = button(text('readWindow'));
          inspectRange.type='submit';
          const status = progress('');
          range.onsubmit = e => {
            e.preventDefault();
            if (frameRange(from.valueAsNumber,to.valueAsNumber,data.durationMs)) show(from.valueAsNumber,to.valueAsNumber);
            else status.textContent=text('windowError');
          };
          range.append(label('msFrom',from),label('msTo',to),inspectRange,button(text('resetWindow'),()=>show()),status);
          const header = el('div','hl-head');
          header.append(heading(seconds(lo)+' – '+seconds(hi)),badge(text('duration',{ms:data.durationMs})));
          pane.replaceChildren(header,range);
          if (!shown && rows(data.tracks,48).some(l=>l?.type==='motion.clip')) {
            shown=true;
            const start=async()=>{
              endWatch();
              const life=playing=new AbortController();
              go.disabled=true;
              const {mountWatch}=await import('./hyperlink-watch.js');
              // The whole timeline, whatever part of it is listed below.
              const all=lo===0 && hi===data.durationMs?data:await query('timeline',{track,revision:head.revision},signal).catch(()=>data);
              if (valid() && !life.signal.aborted) await mountWatch(watch,all,{...ctx,signal:life.signal,again:start});
              go.disabled=false;
            };
            const go=button(text('watch.go'),start,'primary');
            go.dataset.go='watch';
            watch.replaceChildren(go);
          }
          const events=el('div','hl-tools hl-events'), marks=el('div','hl-band hl-event-band');
          const visible=rows(data.events,48).filter(e=>identifier(e?.event) && count(e.atMs) && e.atMs>=lo && e.atMs<hi);
          for (const e of visible.sort((a,b)=>a.atMs-b.atMs)) {
            meter(marks,e.atMs,e.atMs+1,lo,hi,'hl-mark');
            const names=e.lane==='sound'?soundEvents:e.lane==='voice'?cueEvents:null;
            const kind=names && Object.keys(names).find(k=>names[k]===e.event);
            const name=kind?eventName(kind,names===soundEvents):e.event;
            const jump=button(name+' · '+seconds(e.atMs),()=>show(Math.max(0,e.atMs-500),Math.min(data.durationMs,e.atMs+500)));
            if (kind) jump.title=e.event;
            events.append(jump);
          }
          if (events.childElementCount) pane.append(events,marks);
          const lanes=motionLanes(data);
          const editable=data.latestRevision===head.revision;
          const editCtx={...ctx,editAllowed:editAllowed===true && head.editAllowed!==false && data.editAllowed!==false};
          const editor=editable && trackEditor(head,track,editCtx,n=>inspect(track,n));
          anchorEvidence(pane,data.anchor);
          suggestionEvidence(pane,data,head,track,editCtx,n=>inspect(track,n));
          if (editor) mountSuggestions(pane,data,lanes,editor);
          if (editor && ctx.openBeats && lanes.length) {
            const {mountBeatPlanner}=await import('./hyperlink-dialogue.js');
            if (!valid() || next!==request) return;
            mountBeatPlanner(pane,data,editor);
          }
          for (const layer of rows(data.tracks,48)) showLayer(pane,layer,lo,hi,show,openClip,lanes,editor);
          if (!events.childElementCount && !data.tracks?.length) pane.append(note(text('noLayerInWindow')));
          if (editor) {
            addMarker(pane,track,head,[lo,hi],editCtx,n=>inspect(track,n));
            mountMedia(pane,editor);
          }
          pane.append(button(text('askSync'),()=>draft(text('syncDraft',{track,n:head.revision,start:lo,end:hi}))));
        } catch (e) { if (valid() && next===request) feedback(pane,e.detail || e); }
      }
      await show();
    } catch (e) { if (valid()) feedback(details,e.detail || e); }
  }
  form.onsubmit = e => { e.preventDefault(); inspect(name.value.trim()); };
  picker.onchange = () => { name.value=picker.value; if (picker.value) inspect(picker.value); };
  name.oninput = () => { ticket++; endWatch(); picker.value=''; details.replaceChildren(); };
  if (name.value) await inspect(name.value);
  else if (ctx.pickedFrame) details.append(note(text('chooseFrameTrack',{frame:ctx.pickedFrame.frame})),
    button(text('viewMotion'),()=>openClip(ctx.pickedFrame.ref)));
  else {
    const empty=el('div','hl-empty'), byName=button(text('trackOther'),()=>{ form.hidden=false; typed(true); name.focus(); });
    empty.append(heading(text('noTracks')),note(text('noTracksHelp')),button(text('noTracksGo'),()=>ctx.openLibrary(),'primary'),byName);
    details.append(empty);
  }
}

export async function renderPlans(host,ctx) {
  const {signal,query,draft,pager,offset} = ctx;
  const focused=runId(ctx.focusPlan);
  const data = focused ? await query('plan',{planId:ctx.focusPlan,offset:0},signal) : await query('plans',{offset,limit:20},signal);
  if (signal.aborted) return;
  const list = el('div','hl-timeline hl-stack');
  if (focused) {
    if (data.plan?.id!==ctx.focusPlan) throw Error('plan changed');
    list.append(button(text('allPlans'),()=>ctx.openPlans()));
  }
  list.append(note(text('planHint')));
  const plans = focused ? [data.plan] : rows(data.items,20).filter(p=>runId(p?.id));
  if (!plans.length) {
    const empty=el('div','hl-empty');
    empty.append(heading(text('emptyPlans')),note(text('emptyPlansHelp')),button(text('noTracksGo'),()=>ctx.openLibrary(),'primary'));
    list.replaceChildren(...(focused?list.children:[]),empty);
  }
  for (const p of plans) {
    const {wrap,panel} = group('plans');
    const summary = wrap.querySelector('summary');
    const line = [statusText(p.state), trackName(p.track) ? p.track : '', p.id.slice(0,8),date(p.updated)];
    if (count(p.done) && count(p.total)) line.push(text('completed',{done:p.done,n:p.total}));
    summary.textContent=line.filter(Boolean).join(' · ');
    if (positive(p.blocked)) summary.append(' · '+text('blocked',{n:p.blocked}));
    let fetched=false;
    wrap.ontoggle = () => { if (wrap.open && !fetched) loadNodes(0); };
    async function loadNodes(from,initial) {
      fetched=true;
      panel.replaceChildren(progress());
      try {
        const {plan} = initial || await query('plan',{planId:p.id,offset:from},signal);
        if (signal.aborted) return;
        if (!plan || plan.id !== p.id || !Array.isArray(plan.nodes)) throw Error('plan changed');
        const jobs = el('ol','hl-jobs');
        for (const node of rows(plan.nodes,24)) {
          if (!runId(node?.run)) continue;
          const item = el('li','hl-line');
          item.append(el('span','',opName(node)+' · '+node.run.slice(0,8)),
            badge(statusText(node.state),['failed','stale','review'].includes(node.state) ? 'warn' : ''));
          if (reasons.has(node.reason)) item.append(note(text('reason.'+node.reason)));
          const parents=rows(node.parents,24).filter(runId).map(run=>run.slice(0,8));
          if (parents.length) item.append(note(text('parents',{runs:parents.join(', ')})));
          item.append(button(text('inspectTask'),()=>ctx.history(node.run)));
          if (runId(node.resultRun) && node.resultRun!==node.run && node.state!=='ready') {
            item.append(button(text('openResult'),()=>ctx.history(node.resultRun)));
          }
          jobs.append(item);
        }
        panel.replaceChildren(note(text('planId',{id:p.id})));
        if (trackName(plan.track) && count(plan.expectedRevision)) panel.append(note(text('planVersions',{track:plan.track,n:plan.expectedRevision})));
        if (refRun(plan.ref) && refRun(plan.replacement)) panel.append(
          note(text('planSource',{ref:plan.ref})), note(text('planReplacement',{ref:plan.replacement})));
        panel.append(jobs);
        if (from>0 || plan.partial) {
          const nav=el('div','hl-tools');
          if (from>0) nav.append(button(text('prevPage'),()=>loadNodes(Math.max(0,from-24))));
          if (positive(plan.total)) nav.append(note(text('page',{page:1+Math.floor(from/24),total:Math.ceil(plan.total/24)})));
          if (plan.partial) nav.append(button(text('nextPage'),()=>loadNodes(from+24)));
          panel.append(nav);
        }
        if (plan.nodes.length > jobs.childElementCount) panel.append(note(text('partialList')));
        panel.append(button(text(plan.state==='done' ? 'reviewPlan' : 'resumePlan'),
          ()=>draft(text(plan.state==='done' ? 'planCheckDraft' : 'planResumeDraft',{id:p.id}))));
      } catch (e) {
        fetched=false;
        if (!signal.aborted) {
          feedback(panel,e.detail || e);
          panel.append(button(text('retry'),()=>loadNodes(from)));
        }
      }
    }
    list.append(wrap);
    if (focused) {
      wrap.open=true;
      await loadNodes(0,data);
    }
  }
  if (data.total>20) list.append(pager(data.total,20));
  host.append(list);
}
