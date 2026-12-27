import { el } from './util.js';
import { auditionTiming } from './hyperlink-timing.js';
import { checkedAnalysis, sceneEvidence, candidateMetrics } from './hyperlink-model.js';
import { count, positive, rows, refRun } from './hyperlink-core.js';
import { failedChecks } from './chat-render-primitives.js';
import { text, note, heading, label, group, badge, button } from './hyperlink-controls.js';
import { stepDetails, soleDetails } from './hyperlink-evidence.js';
import { angleMetrics, cueBounds } from './hyperlink-brief-model.js';
import { bodyEvidence, bodyRank, supportInfo, spaceEvidence, compactCheck, auditionEvidence, referenceEvidence,
  styleComparison, styleReasons, styleComponents, propEvidence, cueSignals, trajectoryEvidence, gripEvidence,
  footfalls, cueTier, cueStates } from './hyperlink-body-model.js';

const format=(n,digits=1)=>String(Number(n.toFixed(digits)));
const mm=v=>v>0 && v<.0001?'<0.1 mm':format(v*1000)+' mm';
const state=s=>badge(text('analysis.'+s),['failed','inconclusive'].includes(s)?'warn':'');
const frameLabel=(start,end)=>end===start+1?text('frame',{frame:start}):text('coverage',{start,end:end-1});
const score=v=>v.eligible && Number.isFinite(v.score)?text('bodyScore',{n:format(v.score)}):'';
const span=(f,lo,hi)=>count(f) && f>=lo && f<hi;
const labelFor=key=>text('bioMetric.'+key);
const bodyExtra=['airFraction','rootVerticalSpanMetres','averageSpeedMetresPerSecond','terminalSpeedMetresPerSecond','endSpeedMetresPerSecond','turnDegrees'];
const metrics=new Set([...angleMetrics,...bodyExtra]);
function value(r,v) {
  if (!Number.isFinite(v)) return '—';
  if (r.metric==='airFraction') return format(v*100)+'%';
  if (r.metric.endsWith('MetresPerSecond')) return format(v,2)+' m/s';
  if (r.metric.endsWith('Metres')) return format(v,3)+' m';
  const unit=r.action==='review_speed' || r.bound==='maxSpeedDegreesPerSecond'?'°/s':
    r.action==='review_change' || r.bound==='maxChangeDegreesPerFrame'?text('degreeStep'):'°';
  return format(v,2)+unit;
}

function point(caption,start,end,select,key) {
  if (!count(start) || !positive(end)) return note(caption);
  const full=caption+' · '+frameLabel(start,end);
  if (!select) return note(full);
  const jump=button(full,()=>select(start,end));
  jump.dataset.inspect=key;
  return jump;
}

function issueLine({row:r,start,end},select) {
  const line=el('div','hl-line');
  const main=el('div','hl-tools');
  const kind=badge(text('bioKind.'+r.kind),r.status==='passed'?'':'warn');
  main.append(kind,el('strong','',labelFor(r.metric)),note(text('bioAction.'+r.action)));
  const label=r.bound==='minDegrees'?'bodyMin':r.bound?'bodyMax':'bodyReference';
  const measurement=value(r,r.value)+' · '+text(label,{n:value(r,r.limit)});
  const values=el('div','hl-tools');
  if (r.status==='inconclusive') values.append(state(r.status));
  else {
    values.append(point(measurement,start,end,select,r.metric));
    if (r.violatedFrames) values.append(badge(text('violatedFrames',{n:r.violatedFrames}),'warn'));
  }
  line.append(main,values);
  return line;
}

function supportChart(panel,s,lo,hi,select) {
  const evidence=supportInfo(s,lo,hi);
  if (!evidence) {
    const kind=['sparse','no_support'].includes(s?.status)?s.status:'unavailable';
    panel.append(note(text('support.'+kind)));
    return;
  }
  const {parts,runs}=evidence;
  const box=el('div','hl-stack hl-footing');
  const labels=el('div','hl-tools');
  for (const {key,fraction} of parts) {
    const entry=el('span','hl-fraction');
    entry.dataset.phase=key;
    entry.append(text('foot.'+key)+' '+format(fraction*100)+'%');
    labels.append(entry);
  }
  box.append(el('strong','',text('supportTitle',{n:s.transitions})),labels);
  const band=el('div','hl-support-band');
  band.setAttribute('aria-hidden','true');
  const blocks=runs?.map(r=>({key:({left:'left',right:'right',both:'double',none:'air'})[r.state],
    fraction:(r.endFrame-r.startFrame)/(hi-lo)})) || parts;
  for (const {key,fraction} of blocks) {
    const bar=el('span');
    bar.dataset.phase=key;
    bar.style.width=100*fraction+'%';
    band.append(bar);
  }
  box.append(band);
  if (runs && select) {
    const seek=el('div','hl-tools');
    const picker=el('select');
    for (const [i,r] of runs.entries()) picker.add(new Option(
      text('foot.'+({left:'left',right:'right',both:'double',none:'air'})[r.state])+' · '+
      frameLabel(r.startFrame,r.endFrame),String(i)));
    const go=button(text('supportJump'),()=>{
      const r=runs[picker.selectedIndex];
      if (r) select(r.startFrame,r.endFrame);
    });
    go.dataset.inspect='support';
    seek.append(label('supportPhase',picker),go);
    box.append(seek);
  }
  box.append(note(text(runs?'supportTimeNote':'supportShareNote')));
  panel.append(box);
}

// Front-facing locator only. A summary of joint limits cannot reconstruct a
// measured pose. Keep the marked region separate from actual preview frames.
function jointMap() {
  const ns='http://www.w3.org/2000/svg';
  function node(tag,attrs) {
    const shape=document.createElementNS(ns,tag);
    for (const [k,v] of Object.entries(attrs)) shape.setAttribute(k,String(v));
    return shape;
  }
  const figure=el('figure','hl-joint-map');
  const svg=node('svg',{viewBox:'0 0 98 165','aria-hidden':'true'});
  const outline=node('g',{fill:'none',stroke:'currentColor','stroke-width':3,
    'stroke-linecap':'round','stroke-linejoin':'round'});
  outline.append(node('circle',{cx:49,cy:14,r:10}),
    node('path',{d:'M49 24V79 M33 36Q49 30 65 36 M33 36L21 62 12 87 8 97 M65 36L77 62 86 87 90 97 M33 36Q31 48 39 61L38 81Q49 87 60 81L59 61Q67 48 65 36 M38 81L34 116 30 151 24 157 M60 81L64 116 68 151 74 157'}));
  for (const [cx,cy] of [[33,36],[65,36],[21,62],[77,62],[12,87],[86,87],[38,81],[60,81],[34,116],[64,116],[30,151],[68,151]]) {
    outline.append(node('circle',{cx,cy,r:3.5,fill:'var(--panel-2)','stroke-width':2}));
  }
  const marker=node('g',{fill:'currentColor'});
  marker.append(node('circle',{r:11,opacity:.24}),node('circle',{r:5}));
  svg.append(outline,marker);
  figure.append(svg,el('figcaption','',text('jointMap')));
  return {figure,locate(metric,warn) {
    // The character's left side is on the viewer's right.
    const side=metric.startsWith('left')?1:-1;
    const region=metric.replace(/^(left|right)/,'').replace(/(Swing|Twist)$/,'');
    const [dx,y]=({ElbowFlexion:[28,62],KneeFlexion:[15,116],UpperArm:[22,49],Forearm:[33,75],
      Wrist:[37,87],Thigh:[13,99],Shin:[17,134],Ankle:[19,151],trunkLean:[0,53],pelvisTilt:[0,80],
      shoulderTilt:[0,34],shoulderPelvisYaw:[0,56],neck:[0,29],upperSpine:[0,44],middleSpine:[0,56],
      lowerSpine:[0,70]})[region];
    marker.setAttribute('transform','translate('+(49+side*dx)+' '+y+')');
    marker.setAttribute('color',warn?'var(--warn-fg)':'var(--link)');
  }};
}

function anglePicker(panel,info,lo,hi,select) {
  const {angles,highlights}=info;
  if (!angles.length) return;
  const box=el('div','hl-stack hl-angle');
  const map=jointMap();
  const fields=el('div','hl-stack');
  const picker=el('select');
  const display=el('div','hl-stack');
  for (const r of angles) picker.add(new Option(labelFor(r.metric),r.metric));
  const featured=highlights.find(h=>angles.some(a=>a.metric===h.row.metric));
  if (featured) picker.value=featured.row.metric;
  function refresh() {
    const r=angles[picker.selectedIndex];
    display.replaceChildren();
    if (!r) return;
    map.locate(r.metric,highlights.some(h=>h.row.metric===r.metric));
    if (!r?.measuredFrames) { display.append(note(text('noSignal')));return; }
    display.append(note(text('angleSpan',{n:format(r.spanDegrees),measured:r.measuredFrames,total:hi-lo})));
    const peaks=el('div','hl-tools');
    for (const [key,field,unit,before,after] of [['minDegrees','minFrame','°',0,0],['maxDegrees','maxFrame','°',0,0],
      ['peakSpeedDegreesPerSecond','speedPeakFrame','°/s',1,0],['maxChangeDegreesPerFrame','changePeakFrame',text('degreeStep'),1,0],
      ['peakReversalDegrees','reversalFrame','°',1,1],['peakAccelerationDegreesPerSecondSquared','accelerationPeakFrame','°/s²',1,1]]) {
      if (!Number.isFinite(r[key])) continue;
      const at=r[field], caption=text('angle.'+key)+' '+format(r[key],2)+unit;
      if (span(at,lo+before,hi-after)) peaks.append(point(caption,at-before,at+after+1,select,key));
      else peaks.append(note(caption));
    }
    display.append(peaks,note(text('angleNote')));
  }
  picker.onchange=refresh;
  refresh();
  fields.append(label('anglePicker',picker),display);
  box.append(map.figure,fields);
  panel.append(box);
}

export function bodyDetails(host,data,lo,hi,select,item) {
  if (!data) return;
  const {wrap,panel}=group('body');
  host.append(wrap);
  const info=bodyEvidence(data,lo,hi);
  if (!info) {
    wrap.firstChild.append(' · ',state('inconclusive'));
    panel.append(note(text('noSignal')));
    return;
  }
  const {v,highlights,limits}=info;
  wrap.firstChild.append(' · ',state(v.status));
  const summary=el('div','hl-tools');
  summary.append(el('strong','',text('activity.'+v.activity)+' · '+text('style.'+v.style)));
  for (const key of ['hardFailures','unknownCount','softWarnings']) {
    if (v[key]) summary.append(badge(text('body.'+key,{n:v[key]}),'warn'));
  }
  if (score(v)) summary.append(badge(score(v)));
  const rank=item && bodyRank(item);
  if (rank) summary.append(badge(text('bodyRank',{n:rank})));
  panel.append(summary);
  for (const h of highlights) panel.append(issueLine(h,select));
  panel.append(note(text('bodyNote')));
  if (v.reason==='unsupported_human_skeleton') panel.append(note(text('bodyUnsupported')));
  if (limits.length) {
    const details=group('bodyLimits');
    for (const l of limits) details.panel.append(issueLine(l,select));
    panel.append(details.wrap);
  }
  anglePicker(panel,info,lo,hi,select);
  supportChart(panel,v.support,lo,hi,select);
  if (!info.angles.length) panel.append(note(text('bodyAnalysisHint')));
}

const reasons=['window_outside_motion','missing_evidence','unsupported_skeleton','sweep_uncertain','box_too_small','out_of_reach'];
function errorName(r) {
  return text(r.mode==='reach'?'reachError':r.mode==='inside'?'outsideError':'scene.maxPenetrationMetres');
}
function coordinates(vector) {
  return Array.isArray(vector) && vector.length===3 && vector.every(Number.isFinite)
    ? '('+vector.map(n=>format(n,4)).join(', ')+') m':'';
}
export function spaceDetails(host,data,lo,hi,select) {
  if (!data) return;
  const {wrap,panel}=group('space');
  host.append(wrap);
  const parts=spaceEvidence(data,lo,hi);
  if (!parts) {
    wrap.firstChild.append(' · ',state('inconclusive'));
    panel.append(note(text('noSignal')));
    return;
  }
  wrap.firstChild.append(' · ',state(data.status));
  panel.append(note(text('spaceNote')));
  const list=el('ol','hl-jobs');
  for (const {row:r,start,end,key} of parts) {
    const line=el('li','hl-line');
    const stack=el('div','hl-stack');
    const title=el('div','hl-tools');
    title.append(el('strong','',r.index+' · '+text('joint.'+r.joint)+' · '+text('space.'+r.mode)),
      state(r.status),note(frameLabel(r.startFrame,r.endFrame)));
    const counts=el('div','hl-tools');
    counts.append(note(text('sceneTolerance',{value:mm(r.toleranceMetres)})));
    if (count(r.violatedFrames)) counts.append(badge(text('violatedFrames',{n:r.violatedFrames}),r.violatedFrames?'warn':''));
    if (r.missingFrames) counts.append(badge(text('missingSamples',{n:r.missingFrames}),'warn'));
    for (const name of ['violatedIntervals','unresolvedIntervals']) if (r[name]) {
      const label=r.mode==='reach' && name==='violatedIntervals'?'space.reachIntervals':'space.'+name;
      counts.append(badge(text(label,{n:r[name]}),'warn'));
    }
    stack.append(title,counts);
    if (reasons.includes(r.reason)) stack.append(note(text('spaceReason.'+r.reason)));
    if (count(start)) {
      stack.append(point(errorName(r)+' '+mm(r[key]),start,end,select,'space'));
      if (r.peakFraction>0) {
        stack.append(note(text('spaceInterpolation',{start,end:end-1,n:format(r.peakFraction*100,3)})));
      }
    }
    const info=group('spaceGeometry');
    const target=coordinates(r.position), min=coordinates(r.boxMin), max=coordinates(r.boxMax);
    if (target) info.panel.append(note(text('spacePoint',{target})));
    else if (min && max) info.panel.append(note(text('spaceBox',{min,max})));
    if (Number.isFinite(r.radiusMetres)) info.panel.append(note(text('spaceRadius',{value:mm(r.radiusMetres)})));
    if (r.mode==='reach' && Number.isFinite(r.minReachMetres) && Number.isFinite(r.maxReachMetres)) {
      info.panel.append(note(text('spaceReach',{min:mm(r.minReachMetres),max:mm(r.maxReachMetres)})));
    }
    if (r.peakSegment?.length===2 && Array.isArray(r.peakSegment) && r.peakSegment.every(count)) {
      info.panel.append(note(text('spaceSegment',{segment:r.peakSegment.join('–')})));
    }
    if (info.panel.childElementCount) stack.append(info.wrap);
    line.append(stack);
    list.append(line);
  }
  panel.append(list);
}

export function shortDetails(host,item) {
  for (const name of ['scene','space']) {
    const data=compactCheck(item[name+'Summary']);
    if (!data || item[name]) continue;
    const {wrap,panel}=group(name);
    wrap.firstChild.append(' · ',state(data.status));
    panel.append(note(text('summaryCounts',{n:data.failedCount,missing:data.unknownCount})));
    for (const key of ['maxPenetrationMetres','maxContactErrorMetres','maxReachErrorMetres','maxHoverMetres']) {
      if (!Number.isFinite(data[key]) || data[key]<0) continue;
      const label=key==='maxReachErrorMetres'?'reachError':key==='maxPenetrationMetres' && name==='space'?'spaceError':'scene.'+key;
      panel.append(note(text(label)+' '+mm(data[key])));
    }
    panel.append(note(text('shortScope')));
    host.append(wrap);
  }
}

// A first look at key poses: solved once, and all three checks of the poses say that nothing was measured.
const posesChecked=['effector_targets','limb_reach','body_clearance'];
export const unmeasuredDraft=item=>{
  const open=name=>rows(item?.checks).some(c=>c?.name===name && c.status==='not_verified');
  return item?.operation==='motion_fit' && open('fit_takes') || posesChecked.every(open);
};
// What was asked for and not met, by the name of its check.
function unmetChecks(item) {
  const draft=unmeasuredDraft(item), found=[];
  for (const [name,check,delivery,unmet] of [['targets','effector_targets','targets_unmet','targetsUnmet'],
    ['clearance','body_clearance','clearance_unmet','clearanceUnmet'],
    ['reach','limb_reach','reach_unmet','reachUnmet'],['scene','scene_constraints','scene_unmet','sceneUnmet'],
    ['space','space_constraints','space_unmet','spaceUnmet'],['biomechanics','biomechanics_limits','biomechanics_unmet','bodyUnmet']]) {
    if (draft && posesChecked.includes(check)) continue;
    const status=rows(item?.checks).find(c=>c?.name===check)?.status;
    const problem=v=>['failed','inconclusive','not_verified'].includes(v);
    if (item?.delivery===delivery || problem(status) || problem(item?.[name]?.status) ||
        problem(item?.[name+'Summary']?.status)) found.push({code:check,text:text(unmet),
      status:item?.delivery===delivery || [status,item?.[name]?.status,item?.[name+'Summary']?.status].includes('failed')?'failed':'inconclusive'});
  }
  return found;
}
// `listed`: the conclusions stand in a list (olderFindings), so only what is no conclusion is named here.
export function constraintWarnings(item,listed=false) {
  const labels=[...(unmeasuredDraft(item)?[text('draftUnchecked')]:[]),...(listed?[]:unmetChecks(item).map(c=>c.text))];
  const other=rows(item?.warnings).find(w=>w?.kind==='assessment_differs');
  if (other) labels.push(text(rows(other.parts,8).includes('report')?'assessmentUnread':'assessmentDiffers'));
  return [...labels,...(listed?[]:failedChecks(item).map(name=>text('checkFailed',{name})))];
}
// Everything that the boxes below a take call failed or undecided, as conclusions. They stand in for what the list of the
// engine leaves out, so a take with a list never shows less than one without.
export function olderFindings(item) {
  const found=unmetChecks(item), add=(code,status,caption)=>{ if (!found.some(f=>f.code===code)) found.push({code,status,text:caption}); };
  const draft=unmeasuredDraft(item), report=checkedAnalysis(item)?.report;
  for (const [key,code,caption] of [['biomechanics','biomechanics_limits','bodyUnmet'],['space','space_constraints','spaceUnmet'],['scene','scene_constraints','sceneUnmet']])
    if (['failed','inconclusive'].includes(report?.[key]?.status)) add(code,report[key].status,text(caption));
  if (item?.fit?.passed===false && !draft) add('fit_takes','failed',text('fitFailed'));
  for (const c of rows(item?.checks,24)) {
    if (typeof c?.name!=='string' || !/^[a-z][a-z0-9_.-]{0,47}$/.test(c.name) || draft && [...posesChecked,'fit_takes'].includes(c.name)) continue;
    if (['failed','invalid'].includes(c.status)) add(c.name,'failed',text('checkFailed',{name:c.name}));
    else if (c.status==='inconclusive') add(c.name,'inconclusive',text('findings.undecided',{name:c.name}));
  }
  if (['failed','inconclusive'].includes(report?.status) && !found.length) add('analysis_limits',report.status,text('analysis')+' · '+text('analysis.'+report.status));
  for (const m of candidateMetrics(item)) if (m.exceeds)
    add(m.key.replace(/[A-Z]/g,c=>'_'+c.toLowerCase()),'failed',text(m.key)+' '+m.value+(m.unit?' '+m.unit:'')+' · '+text('exceeds'));
  return found;
}

export function evidenceShortcut(hints,pane,item) {
  const report=checkedAnalysis(item)?.report;
  const relevant=report?.space || report?.biomechanics || report?.scene;
  const master=item.space || item.biomechanics || item.spaceSummary || item.scene || item.sceneSummary;
  if (!relevant && !master) return;
  const src=relevant?report:item;
  const title=relevant?text('reviewRange',{state:text('analysis.'+report.status),
    start:report.sourceStart,end:report.sourceEnd-1}):text('quickCheck');
  const pick=button(title,()=>{
    const scope=relevant?pane.querySelector('[data-group=analysis]'):pane;
    if (!scope) return;
    if (relevant) scope.open=true;
    const sections=[['body',src.biomechanics],['space',src.space || src.spaceSummary],['scene',src.scene || src.sceneSummary]];
    const selected=sections.find(([,d])=>['failed','inconclusive'].includes(d?.status)) || sections.find(([,d])=>d);
    const target=selected && scope.querySelector('[data-group="'+selected[0]+'"]');
    if (target) {
      target.open=true;
      target.firstElementChild.focus({preventScroll:true});
      target.scrollIntoView({block:'start'});
    }
  });
  pick.dataset.go='evidence';
  if (['failed','inconclusive'].includes(report?.status)) pick.classList.add('hl-flag');
  hints.append(pick);
}

function reviewPeaks(item) {
  const peaks=[];
  const source=checkedAnalysis(item)?.report;
  for (const r of [item,source]) {
    if (!r) continue;
    const start=r===item?0:r.sourceStart, end=r===item?item.frames:r.sourceEnd;
    const add=(name,span,priority)=>{
      if (!count(span.start) || !positive(span.end)) return;
      peaks.push({name,start:span.start,end:span.end,priority});
    };
    const bio=bodyEvidence(r.biomechanics,start,end);
    for (const part of bio?.highlights || []) {
      add(labelFor(part.row.metric),part,part.row.kind==='hard'?0:2);
    }
    for (const part of spaceEvidence(r.space,start,end) || []) {
      if (part.row.status==='failed') add(text('joint.'+part.row.joint)+' · '+errorName(part.row),part,0);
    }
    for (const part of sceneEvidence(r.scene,start,end) || []) {
      if (part.row.status==='failed') add(text('joint.'+part.row.joint)+' · '+text('scene.'+part.row.mode),
        {start:part.row.peakFrame,end:part.row.peakFrame+(part.row.peakFraction?2:1)},1);
    }
  }
  return peaks.sort((a,b)=>a.priority-b.priority);
}

export function pairEvidence(host,player,stage,items) {
  const parts=el('div','hl-stack hl-pair-peaks');
  let unavailable=false;
  items.forEach((item,index)=>{
    const peaks=reviewPeaks(item);
    const buttons=el('div','hl-tools');
    const seen=new Set();
    for (const p of peaks) {
      const key=p.name+' '+p.start+' '+p.end;
      if (seen.has(key)) continue;
      if (!player || p.start<player.span.start || p.end>player.span.end || seen.size>=3) {
        unavailable=true;
        continue;
      }
      seen.add(key);
      const role=index?'B':'A';
      const jump=point(role+' · '+p.name,p.start,p.end,()=>{
        if (player.seek(p.start)) stage.scrollIntoView({block:'center'});
      },role);
      buttons.append(jump);
    }
    if (buttons.childElementCount) parts.append(buttons);
  });
  if (parts.childElementCount) parts.prepend(note(text('pairEvidence')));
  if (unavailable) parts.append(note(text('pairUncovered')));
  if (parts.childElementCount) host.append(parts);
}

export function compareBody(item) {
  const analysis=checkedAnalysis(item);
  const report=analysis?.full && analysis.report;
  const direct=bodyEvidence(item.biomechanics,0,item.frames);
  const info=bodyEvidence(report?.biomechanics,0,item.frames) || direct;
  const parts={};
  if (info) {
    const v=info.v, name=text('activity.'+v.activity)+' · '+text('style.'+v.style);
    parts.body=[name,text('analysis.'+v.status),score(v)].filter(Boolean).join(' · ');
    if (info.highlights.length) parts.bodyFocus=info.highlights.map(p=>labelFor(p.row.metric)).join(' · ');
  }
  const scene=report?.scene || item.scene, space=report?.space || item.space;
  if (sceneEvidence(scene,0,item.frames)) parts.scene=text('analysis.'+scene.status);
  else if (compactCheck(item.sceneSummary)) parts.scene=text('analysis.'+item.sceneSummary.status);
  const values=spaceEvidence(space,0,item.frames);
  if (values) {
    const signals=values.filter(p=>count(p.start)).sort((a,b)=>b.row[b.key]-a.row[a.key]);
    const top=signals[0];
    parts.space=text('analysis.'+space.status)+(top?' · '+errorName(top.row)+' '+mm(top.row[top.key]):'');
  } else if (compactCheck(item.spaceSummary)) parts.space=text('analysis.'+item.spaceSummary.status);
  if (analysis && !analysis.full && (analysis.report.space || analysis.report.biomechanics)) {
    parts.analysis=frameLabel(analysis.report.sourceStart,analysis.report.sourceEnd);
  }
  return parts;
}

function referenceNote(info) {
  return text('styleReason.'+(styleReasons.includes(info?.reason)?info.reason:'insufficient_evidence'));
}

function referenceDetails(host,source,openClip) {
  const {wrap,panel}=group('styleReference');
  const ready=source?.status==='ready';
  wrap.firstChild.append(' · ',badge(text(ready?'styleReady':'analysis.inconclusive'),ready?'':'warn'));
  if (!ready) panel.append(note(referenceNote(source)));
  if (source) {
    const labels=el('div','hl-tools');
    labels.append(badge(text('frames',{n:source.frames})),badge(source.fps+' fps'),
      badge(text('joints',{n:source.joints})),badge(text('styleAngles',{n:source.angleCount})),
      el('span','hl-id','SHA-256 · '+source.sourceSha256.slice(0,12)));
    panel.append(labels);
    if (refRun(source.ref)) {
      const open=button(text('openReference'),()=>openClip(source.ref,source.sourceSha256));
      open.dataset.go='reference';
      panel.append(open);
    }
  }
  panel.append(note(text('styleScope')));
  host.append(wrap);
}

function preferenceDetails(panel,summary,source,c) {
  if (!source) return;
  const comparison=styleComparison(source,c);
  if (!comparison) {
    panel.append(note(referenceNote(c.reference||source)));
    return;
  }
  const score=text('referenceScore',{n:format(comparison.score)});
  if (c.eligible) summary.append(badge(score));
  else panel.append(note(text('styleFailed',{score})));
  if (c.eligible && c.score!==null) panel.append(note(text('styleWeighted',{n:format(c.selectionScore)})));
  const scores=el('dl','hl-metrics');
  for (const component of styleComponents) {
    const v=comparison.components[component];
    const row=el('div');
    row.append(el('dt','',text('stylePart.'+component)),el('dd','',v===null?'—':format(v)));
    scores.append(row);
  }
  panel.append(scores);
  const offset=comparison.phaseOffsetFraction;
  if (offset!==null) {
    panel.append(note(text(offset>0?'styleLate':offset<0?'styleEarly':'styleAligned',{n:format(Math.abs(offset)*100,2)})));
  }
}

const cueMetric={startSpeedMin:'startSpeedMetresPerSecond',endSpeedMax:'endSpeedMetresPerSecond',
  brakingMinFraction:'brakingFraction',sidewaysMinFraction:'sidewaysFraction',
  forwardMinFraction:'forwardFraction',forwardMaxFraction:'forwardFraction',
  apexMinMetres:'apexMetres',absTurnMinDegrees:'absTurnDegrees'};
function signalValue(key,n) {
  if (key==='forwardFraction') {
    if (!Number.isFinite(n) || n < -1 || n>1) return text('directionMissing');
    if (n===0) return '0%';
    const value=Math.abs(n)<.0001?(n<0?'>−0.01':'<0.01'):format(n*100,2);
    return text(n>0?'directionForwards':'directionBackwards',{n:value});
  }
  if (!Number.isFinite(n)) return '—';
  if (key.endsWith('Fraction')) return format(n*100,2)+'%';
  if (key.endsWith('MetresPerSecond')) return format(n,3)+' m/s';
  if (key.endsWith('Metres')) return mm(n);
  return format(n,2)+(key.endsWith('Degrees')?'°':'');
}

function intentDetails(panel,summary,v,c,openClip) {
  const name=text('activity.'+v.activity);
  summary.append(badge(name+' · '+text('cueState.'+v.status),v.status==='supported'?'':'warn'));
  const why=el('div','hl-tools');
  if (Number.isFinite(v.score)) why.append(el('strong','',text('cueScore',{n:format(v.score)})));
  if (v.activity!=='step') for (const reason of v.reasons) why.append(badge(text('cueReason.'+reason)));
  panel.append(why);
  const s=v.signals;
  if (v.activity==='step') stepDetails(panel,{...s,reason:v.reasons[0]},c?.ref && (frame=>{
    openClip(c.ref,c.sha256,{ref:c.ref,sha256:c.sha256,frames:c.frames,start:frame,end:frame+1});
  }));
  if (['stop','walk','run'].includes(v.activity)) {
    const speeds=cueSignals.slice(0,3).map(key=>Number.isFinite(s[key])?format(s[key],3):'—');
    panel.append(note(text('cueSpeed',{values:speeds.join(' → ')})));
  }
  const top={stop:'brakingFraction',turn:'absTurnDegrees',jump:'apexMetres',slide:'sidewaysFraction',
    walk:'stepAlternations',run:'stepAlternations',idle:'doubleSupportFraction',step:'doubleSupportFraction'}[v.activity];
  const {wrap,panel:body}=group('cueSignals');
  wrap.firstChild.append(' · ',text('cueSignal.'+top)+' '+signalValue(top,s[top]));
  const list=el('dl','hl-metrics');
  for (const key of cueSignals) {
    if (key==='forwardFraction' && !Object.hasOwn(s,key)) continue;
    const row=el('div');
    row.append(el('dt','',text('cueSignal.'+key)),el('dd','',signalValue(key,s[key])));
    list.append(row);
  }
  body.append(list,note(text('cueScope')));
  if (Object.hasOwn(s,'forwardFraction')) body.append(note(text('directionHelp')));
  panel.append(wrap);
}

function trialIssueLabel(issue) {
  const key=issue.metric;
  if (typeof key==='string' && Object.hasOwn(cueBounds,key)) {
    const name=cueMetric[key];
    const limit=Number.isFinite(issue.limit)?' · '+text(key.includes('Min')?'bodyMin':'bodyMax',{n:signalValue(name,issue.limit)}):'';
    return text('cueSignal.'+name)+' · '+signalValue(name,issue.value)+limit;
  }
  const conditions={
    framesMin:['frames',''],framesMax:['frames',''],speedMin:['speed',' m/s'],speedMax:['speed',' m/s'],
    stepsMin:['steps',''],stepsMax:['steps',''],
    turnMinDegrees:['turn','°'],turnMaxDegrees:['turn','°'],pathMinMetres:['path',' m'],pathMaxMetres:['path',' m'],
    displacementMinMetres:['displacement',' m'],displacementMaxMetres:['displacement',' m'],
    riseMinMetres:['rise',' m'],riseMaxMetres:['rise',' m'],maxLoopRootGapMetres:['rootGap',' m'],
    maxLoopFootGapMetres:['footGap',' m'],maxLoopVelocityGap:['loopVelocity',' m/s'],
    maxLoopRotationDegrees:['loopRotation','°'],maxLoopContactMismatch:['loopContacts',''],
    grip:['grip',' m'],spaceReachErrorMetres:['reach',' m'],spacePenetrationMetres:['space',' m'],
    sceneContactErrorMetres:['contact',' m'],scenePenetrationMetres:['penetration',' m'],targetErrorMetres:['target',' m']
  };
  if (typeof key==='string' && Object.hasOwn(conditions,key)) {
    const [name,unit]=conditions[key];
    const actual=Number.isFinite(issue.value)?format(issue.value,3)+unit:text('noSignal');
    const limit=Number.isFinite(issue.limit)?' · '+text(key.includes('Min')?'bodyMin':'bodyMax',{n:format(issue.limit,3)+unit}):'';
    return text('trialMetric.'+name)+' · '+actual+limit;
  }
  if (metrics.has(key)) {
    const result=Number.isFinite(issue.value)?' · '+value(issue,issue.value):'';
    const limit=Number.isFinite(issue.limit)?' · '+text('trialLimit',{n:value(issue,issue.limit)}):'';
    return labelFor(key)+result+limit;
  }
  if (['maxContactDriftMetres','maxPenetrationMetres','maxRootAcceleration','peakAngularSpeedDegrees','maxRootStepMetres',
    'peakRotationDegrees','maxContactStepMetres','maxContactPathMetres'].includes(key)) {
    const unit=key==='maxRootAcceleration'?' m/s²':key==='peakAngularSpeedDegrees'?'°/s':key.endsWith('Metres')?' m':'°';
    const actual=Number.isFinite(issue.value)?format(issue.value,3)+unit:text('noSignal');
    const limit=Number.isFinite(issue.limit)?' · '+text('bodyMax',{n:format(issue.limit,3)+unit}):'';
    return text(key)+' · '+actual+limit;
  }
  return ['review_grip','review_path','review_space_collision','review_reach','review_loop','review_scene_contact',
    'review_scene_collision','missing_evidence','sparse_evidence'].includes(issue.action)?text('trial.'+issue.action):text('trialIssue');
}

function trialFinding(panel,c,title,f,openClip) {
  const range=Array.isArray(f) && f.length===2 && count(f[0]) && positive(f[1]) && f[0]<f[1] && f[1]<=c.frames;
  if (!range || !c.ref) {
    panel.append(note(title+(range?' · '+frameLabel(...f):'')));
    return;
  }
  const jump=button(title+' · '+frameLabel(...f),()=>openClip(c.ref,c.sha256,
    {ref:c.ref,sha256:c.sha256,frames:c.frames,start:f[0],end:f[1]}));
  jump.dataset.trialIssue=String(c.index);
  panel.append(jump);
}

function routeDetails(panel,c,openClip) {
  const record=trajectoryEvidence(c);
  if (!record) return;
  if (record.missing) { panel.append(note(text('routeMissing'))); return; }
  let title=text('routeError',{n:record.measured,value:mm(record.error)});
  if (Number.isFinite(record.limit)) title+=' · '+text('sceneTolerance',{value:mm(record.limit)});
  trialFinding(panel,c,title,[record.start,record.start+1],openClip);
}

function gripDetails(panel,c,openClip) {
  const g=gripEvidence(c);
  if (!g) return false;
  if (g.missing) { panel.append(note(text('trialMetric.grip')+' · '+text('noSignal')));return true; }
  let title=text('trialMetric.grip')+' · '+mm(g.error);
  if (Number.isFinite(g.limit)) title+=' · '+text('sceneTolerance',{value:mm(g.limit)});
  trialFinding(panel,c,title,[g.start,g.end],openClip);
  if (g.fraction) panel.append(note(text('spaceInterpolation',{start:g.start,end:g.end-1,n:format(g.fraction*100,3)})));
  return true;
}

function propDetails(panel,c,openClip) {
  const measurement=propEvidence(c);
  const issue=c.issues.find(i=>i.metric==='carriedBox');
  if (!measurement && !issue) return;
  let title=text('trial.carriedBox');
  const loss=measurement?.loss??issue?.value;
  if (Number.isFinite(loss) && loss>=0) title+=' · '+mm(loss);
  else title+=' · '+text('noSignal');
  if (Number.isFinite(issue?.limit) && issue.limit>=0) title+=' · '+text('sceneTolerance',{value:mm(issue.limit)});
  const start=measurement?.start,end=measurement?.end;
  trialFinding(panel,c,title,count(start)?[start,end]:issue?.frames,openClip);
  if (measurement?.obstacle) panel.append(note(text('trial.obstacle',{n:measurement.obstacle})));
  if (measurement?.fraction>0) panel.append(note(text('spaceInterpolation',{start,end:end-1,n:format(measurement.fraction*100,3)})));
  panel.append(note(text('trial.boxScope')));
}

function footfallDetails(panel,c,openClip,lo=0,hi=c.frames) {
  const data=footfalls(c.metrics,lo,hi,c.frames);
  if (!data) return;
  const {n,events}=data;
  const line=el('div','hl-tools');
  line.append(el('strong','',text('trialMetric.steps')+' · '+(n??text('noSignal'))));
  for (const frame of events) {
    const title=text('frame',{frame});
    if (!c.ref) { line.append(badge(title)); continue; }
    const jump=button(title,()=>openClip(c.ref,c.sha256,{ref:c.ref,sha256:c.sha256,frames:c.frames,start:frame,end:frame+1}));
    jump.dataset.footfall=String(frame);
    jump.setAttribute('aria-label',text('stepOpen',{frame}));
    line.append(jump);
  }
  panel.append(line,note(text(n===null?'stepMissing':n>events.length?'stepLimited':'stepScope')));
  if (data.shared) panel.append(note(text('stepShared')));
}

function trialChecks(panel,c,openClip,window) {
  const tests=el('div','hl-tools');
  for (const name of ['biomechanics','scene','space','criteria','limits','targets','phases']) {
    const flag=c.checks?.[name];
    if (['passed','failed','inconclusive','measured'].includes(flag)) {
      tests.append(badge(text('trial.'+name)+' · '+text('analysis.'+flag),['failed','inconclusive'].includes(flag)?'warn':''));
    }
  }
  if (tests.childElementCount) panel.append(tests);
  footfallDetails(panel,c,openClip,window?.startFrame,window?.endFrame);
  const issue=c.issues.find(i=>i.metric==='maxSixPointPenetrationMetres');
  const jump=c.ref && (f=>openClip(c.ref,c.sha256,{ref:c.ref,sha256:c.sha256,frames:c.frames,start:f,end:f+1}));
  soleDetails(panel,c.metrics?.footClearance,jump,issue?.limit);
  propDetails(panel,c,openClip);
  routeDetails(panel,c,openClip);
  const grip=gripDetails(panel,c,openClip);
  const direction=c.metrics && Object.hasOwn(c.metrics,'forwardFraction');
  if (direction && !c.intent && !c.issues.some(issue=>cueMetric[issue.metric]==='forwardFraction')) {
    panel.append(note(text('cueSignal.forwardFraction')+' · '+signalValue('forwardFraction',c.metrics.forwardFraction)));
  }
  for (const issue of c.issues) {
    if (issue.metric==='carriedBox' || issue.metric==='trajectoryXZ' || issue.metric==='maxSixPointPenetrationMetres' ||
        grip && issue.metric==='grip') continue;
    trialFinding(panel,c,trialIssueLabel(issue),issue.frames,openClip);
  }
  if (direction && !c.intent) panel.append(note(text('directionHelp')));
  if (c.issueCount>c.issues.length) panel.append(note(text(window?'phaseMore':c.phases?'trialPhaseMore':'trialMore',{n:c.issueCount})));
}

function gestureDetails(panel,summary,c,g,openClip) {
  const name=[g.hand && text('joint.'+g.hand+'-hand'),text('seqGesture.'+g.kind)].filter(Boolean).join(' · ');
  summary.append(' ',badge(name+' · '+text('cueState.'+g.status),g.status==='supported'?'':'warn'));
  const title=text('gestureReason.'+g.reason);
  const m=g.metrics;
  if (g.status==='inconclusive') { panel.append(note(title)); return; }
  const head=g.kind==='look-up';
  trialFinding(panel,c,title,[m.peakFrame,m.peakFrame+1],openClip);
  const details=group('gestureMeasures');
  const main=head?'peakPitchDegrees':{wave:'reversals',point:'maxForward','lower-hand':'heightDrop','stop-hand':'maxHeight'}[g.kind];
  const display=key=>m[key]===null?text('noSignal'):format(m[key],3)+(key==='peakPitchDegrees'?'°':'');
  details.wrap.firstChild.append(' · '+text('gestureMetric.'+main)+' '+display(main));
  const list=el('dl','hl-metrics');
  for (const key of head?['peakPitchDegrees','holdFrames']:['maxHeight','maxForward','maxReach','heightDrop','lateralSpan','reversals','handUp','holdFrames']) {
    const field=el('div');
    field.append(el('dt','',text('gestureMetric.'+key)),el('dd','',display(key)));
    list.append(field);
  }
  details.panel.append(list,note(text(head?'gestureHeadScope':'gestureArmScope')));
  panel.append(details.wrap);
}

function phaseDetails(panel,c,openClip) {
  for (const p of c.phases) {
    const {wrap,panel:body}=group('trial.phases');
    wrap.dataset.trialPhase=String(p.index);
    const title=text('seqNumber',{n:p.index});
    const summary=wrap.firstChild;
    summary.replaceChildren(title+' · '+frameLabel(p.startFrame,p.endFrame)+' ',state(p.status));
    panel.append(wrap);
    if (p.endFrame>c.frames) {
      if (p.gesture) gestureDetails(body,summary,c,p.gesture,openClip);
      body.append(note(text('phaseMissing')));
      continue;
    }
    // Do not combine top-level values or failures with a local measurement.
    // Absolute frame numbers resolve against the same verified whole master.
    const segment={...p,index:c.index,ref:c.ref,sha256:c.sha256,frames:c.frames};
    if (c.ref) trialFinding(body,c,text('phaseView'),[p.startFrame,p.endFrame],openClip);
    if (p.gesture) gestureDetails(body,summary,c,p.gesture,openClip);
    trialChecks(body,segment,openClip,p);
    if (p.intent) intentDetails(body,summary,p.intent,c,openClip);
  }
}

export function auditionDetails(host,a,openClip,differs=[]) {
  if (!auditionEvidence(a,differs)) { host.append(note(text('noSignal'))); return; }
  const reference=referenceEvidence(a);
  const list=el('ol','hl-jobs hl-audition');
  host.append(heading(text('trialCount',{hits:a.eligibleCount,total:a.count})),note(text('trialScope')));
  if (a.intent || a.phaseCount) {
    const recommendation=a.candidates.find(c=>c.index===a.recommendedIndex);
    const cue=cueStates[cueTier(recommendation)];
    if (a.eligibleCount && !recommendation) host.append(badge(text('cueNoPick'),'warn'));
    else if (cue && cue!=='supported') host.append(badge(text('cueReview'),'warn'));
    host.append(note(a.intent?text('cuePurpose',{name:text('activity.'+a.intent)}):text('phaseScope',{n:a.phaseCount})));
  }
  if (a.reference) referenceDetails(host,reference,openClip);
  auditionTiming(host,a,openClip);
  host.append(list);
  for (const c of a.candidates) {
    const row=el('li','hl-line'), box=el('div','hl-stack'), summary=el('div','hl-tools');
    const title=text('trialSource',{n:c.index});
    const conflict=cueStates[cueTier(c)]==='conflict';
    summary.append(el('strong','',title),conflict?badge(text('qualityFail'),'warn'):state(c.status));
    if (score(c)) summary.append(badge(score(c),conflict?'warn':''));
    box.append(summary);
    const details=group('trialChecks');
    if (c.phases) {
      if (c.phaseIntentStatus) summary.append(badge(text('trial.phases')+' · '+text('cueState.'+c.phaseIntentStatus),
        c.phaseIntentStatus==='supported'?'':'warn'));
      if (c.phaseGestureStatus) summary.append(badge(text('seqGesture')+' · '+text('cueState.'+c.phaseGestureStatus),
        c.phaseGestureStatus==='supported'?'':'warn'));
      trialChecks(details.panel,{...c,issues:c.issues.filter(v=>!v.phaseIndex)},openClip);
      phaseDetails(details.panel,c,openClip);
    } else trialChecks(details.panel,c,openClip);
    if (c.intent) intentDetails(details.panel,summary,c.intent);
    preferenceDetails(details.panel,summary,reference,c);
    if (c.index===a.recommendedIndex && (!a.reference || reference &&
        (c.reference?.status==='inconclusive' || styleComparison(reference,c)))) summary.append(badge(text('trialFirst')));
    if (c.ref) {
      const open=button(text('trialOpen'),()=>openClip(c.ref,c.sha256));
      open.dataset.trial=String(c.index);
      summary.append(open);
    } else summary.append(note(text('trialAbsent')));
    details.panel.append(el('span','hl-id','SHA-256 · '+c.sha256.slice(0,12)));
    box.append(details.wrap);
    row.append(box);
    list.append(row);
  }
}
