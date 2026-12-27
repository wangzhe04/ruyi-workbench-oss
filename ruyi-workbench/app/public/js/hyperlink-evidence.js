// What the motion panel shows about a take: measurements, soles, steps, versions, coverage. Motion only.
import { el } from './util.js';
import { text, note, heading, button, badge, group, label, numberField, opName, statusText } from './hyperlink-controls.js';
import { previewCoverage, shortlistSoles, unmetLabels, versionRows } from './hyperlink-brief-model.js';
import { count, positive } from './hyperlink-core.js';
import { workTitle } from './work-names.js';
import { candidateMetrics, skeletonName, reviewFailure, matchingPreviews, contactSignal, performerName } from './hyperlink-model.js';

export function metricList(item) {
  const metrics = candidateMetrics(item);
  const evidence=contactSignal(item?.metrics);
  const parts=document.createDocumentFragment();
  if (evidence) parts.append(note(text('support.'+evidence.status)));
  if (!metrics.length) {
    if (!evidence) parts.append(note(text('noMetrics')));
    return parts;
  }
  const list = el('dl','hl-metrics');
  for (const m of metrics) {
    const term = el('div',m.exceeds ? 'hl-over' : '');
    term.append(el('dt','',text(m.key)),el('dd','',m.value + (m.unit ? ' ' + m.unit : '') + (m.exceeds ? ' · '+text('exceeds') : '')));
    list.append(term);
  }
  parts.append(list);
  return parts;
}
// What a take is called: by its name (work-names.js). Without one by a label or category, then which candidate it is or how it
// was made. Where the person's sentence stands below because it gave no name, its kind says more than "candidate 1". Someone in a scene, or the car or door of a fit, is told beside it.
export function clipTitle(item) {
  const word=v=>typeof v==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_ .-]{0,47}$/u.test(v)?v:'';
  const own=word(item.name) || word(item.labels?.[0]) || word(item.catalog?.tags?.[0]) || word(item.catalog?.category);
  const who=performerName(item), kit=typeof item.kit==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_ .,()'+\u2026-]{0,79}$/u.test(item.kit)?item.kit:'';
  const called=workTitle(item.work);
  if (called) return [called,who && text('performer',{name:who}),kit].filter(Boolean).join(' · ');
  const take=positive(item.candidate)?text('candidate',{n:item.candidate}):'', rest=item.work?.said && !own?[opName(item),item.candidate>1?take:''].filter(Boolean).join(' · '):take || (own || who || kit?'':opName(item));
  return [own,who && text('performer',{name:who}),kit,rest].filter(Boolean).join(' · ');
}
export function soleLimitField(values) {
  const field=numberField('soleMm',values.soleMm??'',0,10000);
  field.name='soleMm';
  field.step='any';
  field.placeholder=text('soleOff');
  return field;
}

export function soleFields(values) {
  const {wrap,panel}=group('soleTitle');
  const grid=el('div','hl-brief-limit');
  const ground=numberField('seqGround',values.groundMetres??'',-10000,10000);
  ground.name='groundMetres';
  ground.step='any';
  const limit=soleLimitField(values);
  const chip=badge('');
  wrap.firstChild.append(' ',chip);
  grid.append(label('seqGround',ground),label('soleMm',limit));
  panel.append(grid,note(text('soleHint')));
  const optional=field=>field.value==='' && !field.validity.badInput?undefined:field.valueAsNumber;
  const read=()=>{
    const soleMm=optional(limit),groundMetres=optional(ground);
    chip.hidden=soleMm===undefined;
    chip.textContent=Number.isFinite(soleMm)?soleMm+' mm':'';
    return {soleMm,groundMetres};
  };
  return {wrap,ground,limit,read};
}

function soleMm(value) {
  const mm=value*1000;
  return (mm!==0 && Math.abs(mm)<.001?mm.toExponential(1):Number(mm.toFixed(3)))+' mm';
}

// Proof is validated against the whole clip or the selected absolute window
// before rendering. Depth is not a verdict about an authored tolerance.
export function soleDetails(host,v,jump,limit,index) {
  if (!v) return;
  const {wrap,panel}=group('soleTitle');
  const {firstPeakFrame:f,groundMetres:g,maxPenetrationMetres:d}=v;
  const known=v.status==='measured';
  wrap.dataset.sole=v.status;
  const status=!known?text('soleUnknown'):g===null?text('soleNoGround'):text('soleDepth',{value:soleMm(d)});
  const title=wrap.firstChild;
  if (index) title.textContent=text('soleShortlist',{n:index});
  title.append(' · ',badge(status,!known || g===null || d>0?'warn':''));
  if (known) {
    const line=el('div','hl-tools');
    const caption=text('solePoint',{joint:text('soleJoint.'+v.joint),frame:f});
    const locate=jump?button(caption,()=>jump(f)):badge(caption);
    locate.dataset.soleFrame=String(f);
    line.append(locate);
    panel.append(line,note(text('soleHeight',{y:soleMm(v.minimumMetres),ground:g===null?'—':soleMm(g)})));
    if (!jump && index) panel.append(note(text('soleTrial')));
  }
  if (Number.isFinite(limit)) panel.append(note(text('soleThreshold',{value:soleMm(limit)})));
  panel.append(note(text(known?'soleScope':'soleMissing')));
  host.append(wrap);
}

export function shortlistDetails(host,data,ctx) {
  for (const {source,sole,index} of shortlistSoles(data)||[]) {
    const jump=source && (frame=>{
      if (host.isConnected && ctx.current() && !ctx.signal.aborted)
        ctx.openClip(source.ref,source.sha256,{...source,start:frame,end:frame+1});
    });
    soleDetails(host,sole,jump,undefined,index);
  }
}

export function versionDetails(host,data,ctx) {
  const list=versionRows(data);
  if (!list?.length) return;
  const items=el('ol','hl-phase-list');
  items.setAttribute('aria-label',text('versions'));
  for (const v of list) {
    const row=el('li','hl-tools');
    row.dataset.version=String(v.version);
    const open=button(text('versionOpen',{n:v.version}),()=>{
      if (host.isConnected && ctx.current() && !ctx.signal.aborted) ctx.openClip(v.ref,v.sha256);
    });
    row.append(open,badge(text('analysis.'+v.status),v.status==='passed'?'':'warn'));
    if (v.draft) row.append(badge(text('versionDraft'),'warn'));
    if (v.delivery) row.append(badge(text(unmetLabels[v.delivery]),'warn'));
    if (v.intent) row.append(...[text('cueState.'+v.intent.status),...v.intent.reasons.map(r=>text('cueReason.'+r))].map(s=>badge(s,'warn')));
    row.append(badge(text(v.full?'versionSeen':v.previews.length?'versionPart':'versionUnseen'),v.full?'':'warn'));
    if (v.previewFailed) row.append(badge(text('versionLost'),'warn'));
    items.append(row);
  }
  host.append(heading(text('versions')),items,note(text('versionHint')));
}

// Show the measured transfer separately from the number of detected landings.
// Frames are absolute positions in the same source, including the earlier lift.
export function stepDetails(host,step,jump) {
  if (!step) return;
  const {stepFoot:side,takeoffFrame,landingFrame}=step;
  const reason=note(text('stepReason.'+step.reason));
  reason.dataset.stepReason=step.reason;
  host.append(reason);
  if (!side) return;
  const line=el('div','hl-tools');
  line.append(el('strong','',text('joint.'+side+'-foot')));
  for (const [key,frame] of [['takeoff',takeoffFrame],['landing',landingFrame]]) {
    const title=text('stepFrame.'+key,{frame});
    const link=jump?button(title,()=>jump(frame)):badge(title);
    link.dataset.step=key;
    line.append(link);
  }
  const mm=n=>n>0 && n<.0001?'<0.1':Number((n*1000).toFixed(1));
  host.append(line,note(text('stepDistances',{lift:mm(step.swingLiftMetres),
    travel:mm(step.swingTravelMetres),drift:mm(step.stanceDriftMetres)})),note(text('stepCheck')));
}

export function coverageDetails(host,data) {
  const c=previewCoverage(data,data.sequence?.frames);
  if (!c) return;
  const line=el('div','hl-tools');
  line.dataset.coverage=c.full?'full':'partial';
  line.append(badge(text('seqCovered',{n:c.reviewedFrames,total:c.frames}),c.full?'':'warn'));
  if (c.full) line.append(note(text('seqCoveredReview')));
  else line.append(note(text('seqGap',{start:c.reviewedFrames,end:c.frames-1})));
  host.append(line);
}
export function partialStatus(item) {
  const q = item.quality;
  const messages=[];
  if (count(q?.acceptedCount) && positive(q?.targetAccepted) && q.acceptedCount<q.targetAccepted) {
    messages.push(text('shortfall',{accepted:q.acceptedCount,target:q.targetAccepted}));
  }
  const failed=reviewFailure(item);
  if (failed) {
    if (!failed.applies) messages.push(text('otherPreviewFailed',{n:failed.candidate}));
    else messages.push(text(matchingPreviews(item).length ? 'laterPreview' : 'masterPreviewFailed'));
  }
  return messages.join(' · ') || statusText('partial');
}
export function clipKind(item) {
  const name = skeletonName(item.skeleton) ? item.skeleton : '';
  const skeleton = ({somaskel77:'SOMA 77',somaskel30:'SOMA 30',g1skel34:'G1 34',smplx22:'SMPL-X 22'})[name];
  return (typeof skeleton === 'string' ? skeleton : name || text('joints',{n:item.joints})) +
    ' · ' + (item.frames/item.fps).toFixed(2) + ' s';
}

