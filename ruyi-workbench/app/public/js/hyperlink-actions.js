import { el } from './util.js';
import { getLocale } from './i18n.js';
import { revertedTime } from './hyperlink-timing-model.js';
import { markers, metricRanges, editRange, bestPair, candidateMetrics, semanticScore, selection, contactSignal } from './hyperlink-model.js';
import { runId, rows, positive, count, trackName, copyTrackName } from './hyperlink-core.js';
import { text, note, heading, button, opName, statusText, badge, feedback, numberField, label, group, progress, trackInput } from './hyperlink-controls.js';
import { clipTitle, clipKind, partialStatus } from './hyperlink-evidence.js';
import { saying } from './hyperlink-sayings.js';
import { mountPlayback } from './hyperlink-playback.js';
import { mountLook } from './hyperlink-look.js';
import { pairEvidence, compareBody, constraintWarnings, olderFindings } from './hyperlink-body.js';
import { conclusions, mountFindings } from './hyperlink-findings.js';

const title = item => clipTitle(item) + (item.work?.name ? '' : ' · ' + item.run.slice(0,6));
function jobList(items) {
  const list = el('ul','hl-jobs');
  for (const row of items) {
    const line = el('li','hl-line');
    line.append(el('span','',row.title),el('span','hl-id',row.code));
    list.append(line);
  }
  return list;
}

function comparisons(first,second) {
  const table = el('table','hl-compare');
  const top = table.createTHead().insertRow();
  for (const label of [text('comparison'),'A · '+title(first),'B · '+title(second)]) {
    const th = el('th','',label);
    th.scope = 'col';
    top.append(th);
  }
  const body = table.createTBody();
  function append(label, a, b) {
    const tr = body.insertRow();
    const th = el('th','',text(label));
    th.scope = 'row';
    tr.append(th, el('td','',a || '—'),el('td','',b || '—'));
  }
  append('structure',clipKind(first),clipKind(second));
  const [left,right]=[first,second].map(compareBody);
  for (const key of ['body','bodyFocus','scene','space','analysis']) {
    if (left[key] || right[key]) append(key,left[key],right[key]);
  }
  const support=item=>{
    const evidence=contactSignal(item.metrics);
    return evidence?text('support.'+evidence.status):'';
  };
  if (support(first) || support(second)) append('supportEvidence',support(first),support(second));
  const [a,b] = [first,second].map(semanticScore);
  if (a || b) {
    const show = v => v && v.value + ' · ' + v.run.slice(0,6);
    append('cosine',show(a),show(b));
  }
  const [x,y] = [first,second].map(candidateMetrics);
  for (const key of new Set([...x,...y].map(m=>m.key))) {
    const show = ms => {
      const m = ms.find(row => row.key===key);
      return m && m.value + (m.unit ? ' '+m.unit : '') + (m.exceeds ? ' · '+text('exceeds') : '');
    };
    append(key,show(x),show(y));
  }
  const extra = el('div','hl-stack');
  extra.append(table);
  if (left.body || right.body) extra.append(note(text('pairScoreNote')));
  if (a && b && a.run !== b.run) extra.append(note(text('differentScores')));
  return extra;
}

export function showComparison(host,a,b,ctx) {
  const {signal, draft, query} = ctx;
  const pair = bestPair(a,b);
  const head=el('div','hl-head'), tabs=el('div','ms-group hl-look-tabs');
  head.append(heading(text('compare')),tabs);
  host.append(head);
  const choices=el('div','hl-stack');
  const buttons=el('div','hl-tools');
  choices.append(buttons,note(text('chooseHelp')));
  for (const [role,item] of [['A',a],['B',b]]) {
    const pick=button(text('useTake',{role,name:title(item)}),()=>ctx.choose(item.ref));
    pick.dataset.choice=role;
    buttons.append(pick);
    if (item.scope==='masters') choices.append(badge(role+' · '+text('mastersOnly'),'warn'));
    const list=conclusions(item,olderFindings(item));
    for (const warning of constraintWarnings(item,!!list)) choices.append(badge(role+' · '+warning,'warn'));
    if (list) mountFindings(choices,list,{label:role,most:3,say:f=>saying(f,item.fps),jump:(first,last,at)=>watch.seek(at)});
    if (item.state==='partial') choices.append(note(role+' · '+partialStatus(item)));
  }
  const stage = el('section','hl-media'), peaks=el('div','hl-stack');
  let playback;
  // Both takes on one clock, side by side or laid over each other. The two films stand in when 3D is not possible.
  const look=mountLook(host,[{item:a,label:'A · '+title(a)},{item:b,label:'B · '+title(b)}],{...ctx,film:stage,hasFilm:!!pair,tabs,onReady:()=>paintPeaks(),seekFilm:frame=>playback?.seek(frame)});
  const watch={seek:frame=>look.stage?look.seek(frame):playback?.seek(frame) || false,
    get span() { return look.stage?{start:0,end:Math.max(a.frames,b.frames)}:playback?.span; }};
  const paintPeaks=()=>{ peaks.replaceChildren(); pairEvidence(peaks,watch.span?watch:null,look.stage?look.root:stage,[a,b]); };
  host.append(choices);
  if (pair) {
    stage.append(heading(text('overlap',{start:pair.span.start,end:pair.span.end-1})));
    const player = el('div','hl-player');
    stage.append(player);
    playback=mountPlayback(player,[{label:'A · '+title(a),preview:pair.a},{label:'B · '+title(b),preview:pair.b}],ctx);
  } else {
    stage.append(heading(text('noOverlap')), note(text('needAligned')),
      button(text('pairReview'),()=>draft(text('pairDraft',{a:a.ref,b:b.ref}))));
  }
  host.append(peaks);
  paintPeaks();
  const table=comparisons(a,b);
  // Revision A remains the baseline. Never substitute a take with a different
  // source length or skeleton in a downstream composition.
  if (a.joints!==b.joints || a.frames!==b.frames || a.fps!==30 || b.fps!==30) {
    host.append(note(text('incompatible')),table);
    return;
  }
  const {wrap,panel} = group('rebuild');
  panel.append(note(text('replaceDirection',{from:title(a),to:title(b)})));
  const tasks = el('div','hl-stack');
  const inspect = button(text('inspectRebuild'),async () => {
    inspect.disabled = true;
    tasks.replaceChildren(progress());
    try {
      const plan = await query('rebuild',{ref:a.ref,replacement:b.ref},signal);
      if (signal.aborted) return;
      const actions = rows(plan.tasks,80), reuse = rows(plan.reused,80);
      const lines = actions.filter(s=>runId(s?.run)).map(s=>({title:text(s.action==='recompose' ? 'recompose' : 'reviewNeeded'),code:s.run.slice(0,8)}));
      for (const id of reuse.filter(runId)) lines.push({title:text('reusePossible'),code:id.slice(0,8)});
      tasks.replaceChildren(lines.length ? jobList(lines) : note(text('noRebuild')), note(text('recheck')));
      if (plan.tasks?.length > 80 || plan.reused?.length > 80 || positive(plan.unreadable)) tasks.append(note(text('partialList')));
      if (actions.length || reuse.length) mountSelection(tasks,b,ctx,a);
    } catch (e) { if (!signal.aborted) feedback(tasks,e.detail || e); }
    finally { inspect.disabled = false; }
  });
  panel.append(inspect,tasks);
  host.append(wrap,table);
}

export function mountSelection(host,item,ctx,original) {
  if (revertedTime(item) || revertedTime(original)) return;
  const {signal,query,draft,editAllowed,openTrack} = ctx;
  const {wrap,panel} = group(original ? 'createPlan' : 'selectVersion');
  const form = el('form','hl-tools');
  const name = trackInput();
  const check = button(text('checkVersion'));
  check.type = 'submit';
  form.append(label('track',name),check);
  const result = el('div','hl-stack');
  const pick = el('select');
  pick.setAttribute('aria-label',text('tracks'));
  pick.hidden = true;
  let read = 0;
  function invalidate() {
    read++;
    result.replaceChildren();
    name.removeAttribute('aria-invalid');
  }
  pick.onchange = () => { name.value=pick.value; invalidate(); name.focus(); };
  name.oninput = () => { pick.value=''; invalidate(); };
  let listed = false, tracks=[];
  wrap.ontoggle = async () => {
    if (listed || !wrap.open) return;
    listed=true;
    // The usual wish needs no typing: the timeline that exists, or a first one called main, checked at once.
    const suggest=()=>{ if (!original && !signal.aborted && !name.value && !read) { pick.value=name.value=tracks[0]?.track || 'main'; if (!pick.value) pick.value=''; form.requestSubmit(); } };
    try {
      const data = await query('tracks',{},signal);
      if (signal.aborted) return;
      tracks = rows(data.tracks,80).filter(r=>trackName(r?.track));
      if (!tracks.length) { suggest(); return; }
      pick.add(new Option(text('knownTracks'),''));
      for (const r of tracks) pick.add(new Option(r.track+' · '+text('revision',{n:r.revision}),r.track));
      const matches=original && tracks.filter(r=>r.ref===original.ref);
      if (matches?.length===1 && data.total<=80 && !name.value && !read) pick.value=name.value=matches[0].track;
      pick.hidden = false;
      suggest();
    } catch { /* Manual entry also supports projects from before track names were stored. */ }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const token = ++read, track = name.value.trim();
    if (!trackName(track)) {
      name.setAttribute('aria-invalid','true');
      result.replaceChildren(progress(text('trackHint')));
      return;
    }
    result.replaceChildren(progress());
    try {
      const head = await query('selected',{track},signal);
      if (signal.aborted || token!==read) return;
      const args = selection(item,track,head,original);
      if (!args) {
        result.replaceChildren(progress(text(original ? 'wrongBase' : head.ref===item.ref ? 'alreadySelected' : 'stale')));
        if (!original && head.ref===item.ref) {
          const actions=el('div','hl-tools');
          actions.append(button(text('openTrack'),()=>openTrack(track)),button(text('otherTrack'),()=>{
            name.value=copyTrackName(track,tracks);
            pick.value='';
            invalidate();
            name.select();
          }));
          result.append(actions);
        }
        return;
      }
      result.replaceChildren(note(original ? text('planTarget',{track,n:head.revision}) :
        head.revision ? text('replaceVersion',{track,n:head.revision,layers:head.layers || 0}) : text('newTrack',{track})));
      const ask = () => draft(original ? text('planDraft',{a:original.ref,b:item.ref,track,n:head.revision}) :
        text('selectionDraft',{track,ref:item.ref,n:head.revision}));
      const askLabel = text(original ? 'draftPlan' : 'selectDraft');
      if (!editAllowed || head.editAllowed===false) {
        result.append(note(text('editNeeded')), button(askLabel,ask));
        return;
      }
      const commit = button(text(original ? 'savePlan' : 'commitSelection'), async () => {
        if (signal.aborted || token!==read) return;
        check.disabled = name.disabled = pick.disabled = commit.disabled = true;
        try {
          const saved = await query('select',args,signal);
          if (signal.aborted || token!==read) return;
          if (original) {
            if (!runId(saved.plan?.id)) throw Error('unexpected plan');
            result.replaceChildren(progress(text('planSaved',{id:saved.plan.id})),
              button(text('viewPlan'),()=>ctx.openPlans(saved.plan.id)));
            return;
          }
          if (saved.revision !== head.revision+1) throw Error('unexpected revision');
          result.replaceChildren(progress(text('saved',{track,n:saved.revision})),
            button(text('openTrack'),() => openTrack(track)));
        } catch (e) {
          if (signal.aborted) return;
          feedback(result,e.detail || e);
          const actions=el('div','hl-tools');
          actions.append(button(text('checkVersion'),()=>form.requestSubmit()),button(askLabel,ask));
          result.append(note(text('checkBeforeRetry')),actions);
        } finally { check.disabled = name.disabled = pick.disabled = false; }
      }, 'primary');
      result.append(commit);
    } catch (e) { if (!signal.aborted && read===token) feedback(result,e.detail || e); }
  };
  panel.append(note(text(original ? 'planInfo' : 'selectionInfo')),pick,form,result);
  host.append(wrap);
  if (original) wrap.open=true;
}

function impactRows(data) {
  const nodes = new Map(rows(data.nodes,80).filter(row=>runId(row?.run)).map(row=>[row.run,row]));
  const affected = new Set(rows(data.downstream,80));
  const repair = new Set(rows(data.needsRepair,80).filter(runId));
  const lines = [];
  for (const id of repair) lines.push({title:text('repair'),code:id.slice(0,8)});
  for (const id of affected) {
    if (repair.has(id)) continue;
    if (typeof id === 'string' && /^track:[0-9a-f]{32}:\d+$/.test(id)) {
      lines.push({title:text('trackDependency'),code:id.slice(6,14)});
    } else if (runId(id)) {
      const node = nodes.get(id);
      lines.push({title:node ? opName(node)+' · '+statusText(node.state) : text('affected'),code:id.slice(0,8)});
    }
  }
  for (const id of rows(data.reusable,80)) if (runId(id) && !repair.has(id) && !affected.has(id)) {
    lines.push({title:text('reusePossible'),code:id.slice(0,8)});
  }
  return lines;
}

// Local to one interval box: another take or a reopened window builds a fresh one at its defaults.
function trimFrames(value) {
  const raw = String(value ?? '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/－/g,'-').trim();
  const match = raw.match(/-?\d+/);
  return match ? Math.min(30, Math.max(0, Number(match[0]))) : null;
}

function loopDraft(params,choices) {
  const frames = trimFrames(choices.trim);
  const parts = [];
  if (choices.mode === 'travel') parts.push(text('loopDraftModeTravel'));
  if (choices.mode === 'inPlace') parts.push(text('loopDraftModeInPlace'));
  if (frames !== null) parts.push(text('loopDraftTrim',{n:frames}));
  if (choices.foot === 'left') parts.push(text('loopDraftFootLeft'));
  if (choices.foot === 'right') parts.push(text('loopDraftFootRight'));
  if (choices.foot === 'both') parts.push(text('loopDraftFootBoth'));
  if (!parts.length) return text('loopDraft',params);
  return text('loopDraftExtra',{...params,extra:parts.join(getLocale()==='zh-CN'?'':' ')});
}

function loopOptions(ask) {
  const select = (name,caption,entries) => {
    const control = el('select');
    control.name = name;
    control.setAttribute('aria-label',caption);
    for (const [value,optionText] of entries) control.add(new Option(optionText,value));
    control.value = '';
    return control;
  };
  const mode = select('loopMode',text('loopMode'),[['',text('loopAiDefault')],['travel',text('root.travel')],['inPlace',text('root.inPlace')]]);
  const foot = select('loopFoot',text('loopFoot'),[['',text('loopAiDefault')],['left',text('phase.left')],['right',text('phase.right')],['both',text('phase.both')]]);
  // Not type=number: a browser strips full-width digits from it before input. Plain text takes IME digits.
  const trim = el('input');
  trim.type = 'text';
  trim.inputMode = 'numeric';
  trim.autocomplete = 'off';
  trim.maxLength = 4;
  trim.name = 'loopTrim';
  trim.placeholder = text('loopAiDefault');
  trim.value = '';
  trim.setAttribute('aria-label',text('loopTrim'));
  trim.oninput = () => {
    const frames = trimFrames(trim.value), next = frames === null ? '' : String(frames);
    if (trim.value !== next) trim.value = next;
  };
  const wrap = el('div','hl-tools hl-loop-options');
  wrap.dataset.loopOptions = 'true';
  wrap.append(label('loopMode',mode),label('loopTrim',trim),label('loopFoot',foot),
    button(text('askLoop'),()=>ask({mode:mode.value,trim:trim.value,foot:foot.value})));
  return wrap;
}

export function mountIntervals(host,item,ctx,seek) {
  const {signal,draft,query} = ctx;
  const marks = markers(item);
  const {wrap,panel} = group('interval');
  const tools = el('div','hl-tools');
  const from = numberField('first',0,0,item.frames-1);
  const to = numberField('last',item.frames-1,0,item.frames-1);
  const result = el('div','hl-stack');
  const band = el('div','hl-band');
  const bar = el('div','hl-extent');
  const hint = progress('');
  hint.hidden = true;
  band.append(bar);
  let ticket = 0;
  function range() { return editRange(from.valueAsNumber,to.valueAsNumber,item.frames); }
  function update() {
    ticket++;
    const bounds = range();
    result.replaceChildren();
    bar.hidden = !bounds;
    hint.hidden = Boolean(bounds);
    if (!bounds) { hint.textContent=text('rangeError'); return; }
    bar.style.left = (100*bounds.startFrame/item.frames)+'%';
    bar.style.width = (100*(bounds.endFrame-bounds.startFrame)/item.frames)+'%';
  }
  from.oninput = to.oninput = update;
  function select(start,end) {
    from.value = String(start); to.value = String(end-1);
    update();
    if (!seek(start,end)) { hint.hidden=false; hint.textContent=text('missingFrame'); }
  }
  function setFrame(frame) {
    if (!count(frame) || frame>=item.frames) return;
    if (range()?.startFrame===frame && range()?.endFrame===frame+1) return;
    from.value = to.value = String(frame);
    update();
  }
  async function impact(offset=0) {
    const bounds = range();
    if (!bounds) { update(); return; }
    const token = ++ticket;
    result.replaceChildren(progress());
    try {
      const data = await query('impact',{ref:item.ref,...bounds,offset},signal);
      if (signal.aborted || token!==ticket) return;
      const lines = impactRows(data);
      result.replaceChildren(lines.length ? jobList(lines) : note(text('noImpact')));
      if (lines.length) result.append(note(text('recheck')));
      if (data.partial || positive(data.unreadable)) result.append(note(text('partialList')));
      const nav = el('div','hl-tools');
      if (offset>0) nav.append(button(text('prevPage'),()=>impact(offset-80)));
      if (data.partial) nav.append(button(text('nextPage'),()=>impact(offset+80)));
      if (nav.childElementCount) result.append(nav);
    } catch (e) { if (!signal.aborted && token===ticket) feedback(result,e.detail || e); }
  }
  const request = key => {
    const bounds=range();
    if (!bounds) { update(); return; }
    draft(text(key,{ref:item.ref,...bounds}));
  };
  tools.append(label('first',from),label('last',to),
    button(text('seek'),()=>{const v=range(); if (v) select(v.startFrame,v.endFrame); else update();}),
    button(text('impact'),()=>impact()));
  if (ctx.beginTiming) {
    const edit=button(text('mapEdit'),()=>{
      const v=range();
      if (v) ctx.beginTiming(v);
      else update();
    });
    edit.dataset.go='timing';
    tools.append(edit);
  }
  if (!revertedTime(item)) tools.append(button(text('askRange'),()=>request('rangeDraft')));
  panel.append(note(text('rangeHint')),band,tools,hint);
  for (const seam of marks) {
    const mark = el('span','hl-mark');
    mark.style.left = 100*seam.start/item.frames+'%';
    mark.style.width = 100*(seam.end-seam.start)/item.frames+'%';
    band.append(mark);
    const line = el('div','hl-tools hl-peaks');
    line.append(button(text('seam',{start:seam.start,end:seam.end-1}),()=>select(seam.start,seam.end)));
    for (const p of seam.peaks) line.append(button(text(p.key,{frame:p.end-1}),()=>select(p.start,p.end)));
    panel.append(line);
  }
  if (marks.length) wrap.firstChild.append(' · '+text('seams',{n:marks.length}));
  const ranges=metricRanges(item);
  if (ranges.length) {
    const peaks=el('div','hl-tools hl-measurements');
    for (const {key,start,end} of ranges) {
      const title=key.endsWith('Pair') ? text(key,{frame:end-1}) :
        text(key)+' · '+(end===start+1?text('frame',{frame:start}):text('coverage',{start,end:end-1}));
      peaks.append(button(title,()=>select(start,end)));
    }
    panel.append(heading(text('metricRanges')),peaks);
  }
  const requests=el('div','hl-tools');
  requests.append(button(text('askAnalysis'),()=>request('analysisDraft')));
  if (!revertedTime(item)) requests.append(loopOptions(choices=>{
    const bounds=range();
    if (!bounds) { update(); return; }
    draft(loopDraft({ref:item.ref,...bounds},choices));
  }));
  panel.append(requests,result);
  host.append(wrap);
  update();
  // The same range picked on the player's track. No seek: the player is already there.
  function setRange(bounds) {
    from.value=String(bounds?bounds.startFrame:0);
    to.value=String((bounds?bounds.endFrame:item.frames)-1);
    update();
  }
  return {setFrame, setRange, open:()=>{wrap.open=true;}, select:(start,end)=>{
    wrap.open=true;
    select(start,end);
    wrap.scrollIntoView({block:'center'});
    from.focus({preventScroll:true});
  }};
}
