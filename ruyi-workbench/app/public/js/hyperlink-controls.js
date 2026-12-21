import { el, fmtTime } from './util.js';
import { apiErrorInfo } from './net.js';
import { apiErrorCopyKey } from './api-error-i18n.js';
import { t } from './i18n.js';
import { beginClipboardWrite } from './disclosure-source.js';
import { projectCopyText, previewCoverage, shortlistSoles, unmetLabels, versionRows } from './hyperlink-brief-model.js';
import { count, positive, candidateMetrics, skeletonName, reviewFailure, matchingPreviews, contactSignal } from './hyperlink-model.js';

export const text = (key, values) => t('hl.' + key, values);
export const note = caption => el('p','hl-sub',caption);
export const heading = caption => el('h4','hl-heading',caption);
const operationNames = new Set(['kimodo_generate','kimodo_review','kimodo_score','kimodo_convert','motion_compose','motion_editor_import','motion_editor_playback','motion_analyze','motion_audition','motion_loop','motion_keyframe','motion_follow','motion_asset_inspect','motion_asset_import','motion_asset_ue']);
const states = new Set(['done','partial','running','queued','failed','invalid','cancelled','unknown','pending','not_submitted','ready','waiting','review','reuse','stale']);
export const opName = row => text(row.operation==='motion_editor_import' && row.editor?.verifyOnlyId ? 'motion_editor_verify' :
  operationNames.has(row.operation) ? row.operation : ['asr','reference','asset'].includes(row.profile) ? row.profile : 'task');
export const statusText = status => text('state.'+(states.has(status) ? status : 'unknown'));
export const date = value => positive(value) && value < 8.64e15 ? fmtTime(value) : '';
export function button(caption, action, cls = 'mini') {
  const b = el('button',cls,caption);
  b.type = 'button';
  b.onclick = action;
  return b;
}

export function projectCopyButton(source,output,current) {
  const summary=source.kind==='brief';
  const title=text(summary?'copyBrief':'copyRef');
  const active=()=>current() && copy.isConnected && output.isConnected;
  const copy=button(title,async()=>{
    if (!active() || copy.disabled) return;
    output.replaceChildren();
    const safe=projectCopyText(source,text);
    if (!safe) { feedback(output,{code:'rlink.stale'}); return; }
    copy.disabled=true;
    try {
      const clipboard=beginClipboardWrite();
      clipboard.resolve(new Blob([safe],{type:'text/plain'}));
      await clipboard.pending;
      if (active()) output.append(note(text(summary?'briefCopied':'refCopied')));
    } catch {
      if (!active() || projectCopyText(source,text)!==safe) return;
      const field=el(summary?'textarea':'input');
      field.readOnly=true;
      if (summary) field.rows=safe.split('\n').length+1;
      field.value=safe;
      field.setAttribute('aria-label',title);
      output.append(note(text(summary?'manualBrief':'manualCopy')),field);
      field.select();
    } finally { copy.disabled=false; }
  });
  copy.dataset.copy=summary?'brief':'ref';
  return copy;
}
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
export function feedback(host, error) {
  const code = apiErrorInfo(error).code || '';
  const key = code.startsWith('rlink.') && apiErrorCopyKey(code);
  const warning = note(key ? t(key) : text(error?.status === 403 ? 'denied' : 'unavailable'));
  warning.setAttribute('role','alert');
  host.replaceChildren(warning);
}
export function badge(value, kind = '') {
  return el('span','hl-badge' + (kind ? ' hl-' + kind : ''),value);
}
export function clipTitle(item) {
  return positive(item.candidate) ? text('candidate',{n:item.candidate}) : opName(item);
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

export function numberField(name, value, min, max) {
  const input = el('input');
  input.type = 'number';
  input.step = '1';
  input.min = String(min);
  input.max = String(max);
  input.value = String(value);
  input.setAttribute('aria-label',text(name));
  return input;
}
export function label(key, control) {
  const line = el('label','hl-field');
  line.append(el('span','',text(key)),control);
  return line;
}
export function group(key) {
  const wrap = el('details','hl-group');
  wrap.dataset.group=key;
  const panel = el('div','hl-stack');
  wrap.append(el('summary','',text(key)),panel);
  return {wrap,panel};
}
export function progress(caption = text('loading')) {
  const p = note(caption);
  p.setAttribute('role','status');
  return p;
}
