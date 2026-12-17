import { el, fmtTime } from './util.js';
import { apiErrorInfo } from './net.js';
import { apiErrorCopyKey } from './api-error-i18n.js';
import { t } from './i18n.js';
import { beginClipboardWrite } from './disclosure-source.js';
import { projectCopyText, previewCoverage } from './hyperlink-brief-model.js';
import { count, positive, candidateMetrics, skeletonName, reviewFailure, matchingPreviews, contactSignal } from './hyperlink-model.js';

export const text = (key, values) => t('hl.' + key, values);
export const note = caption => el('p','hl-sub',caption);
export const heading = caption => el('h4','hl-heading',caption);
const operationNames = new Set(['kimodo_generate','kimodo_review','kimodo_score','kimodo_convert','motion_compose','motion_editor_import','motion_editor_playback','motion_analyze','motion_audition','motion_loop']);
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
