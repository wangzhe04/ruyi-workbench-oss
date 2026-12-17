import { el, fmtTime } from './util.js';
import { apiErrorInfo } from './net.js';
import { t } from './i18n.js';
import { count, positive, candidateMetrics } from './hyperlink-model.js';

export const text = (key, values) => t('hl.' + key, values);
export const note = caption => el('p','hl-sub',caption);
export const heading = caption => el('h4','hl-heading',caption);
const operationNames = new Set(['kimodo_generate','kimodo_review','kimodo_score','kimodo_convert','motion_compose','motion_editor_import','motion_analyze','motion_loop']);
const states = new Set(['done','partial','running','queued','failed','invalid','cancelled','unknown','pending','not_submitted','ready','waiting','review','reuse','stale']);
export const opName = row => text(row.editor?.verifyOnlyId ? 'motion_editor_verify' :
  operationNames.has(row.operation) ? row.operation : ['asr','reference','asset'].includes(row.profile) ? row.profile : 'task');
export const statusText = status => text('state.'+(states.has(status) ? status : 'unknown'));
export const date = value => positive(value) && value < 8.64e15 ? fmtTime(value) : '';
export function button(caption, action, cls = 'mini') {
  const b = el('button',cls,caption);
  b.type = 'button';
  b.onclick = action;
  return b;
}
export function metricList(item) {
  const metrics = candidateMetrics(item);
  if (!metrics.length) return note(text('noMetrics'));
  const list = el('dl','hl-metrics');
  for (const m of metrics) {
    const term = el('div',m.exceeds ? 'hl-over' : '');
    term.append(el('dt','',text(m.key)),el('dd','',m.value + (m.unit ? ' ' + m.unit : '') + (m.exceeds ? ' · '+text('exceeds') : '')));
    list.append(term);
  }
  return list;
}
export function feedback(host, error) {
  const code = apiErrorInfo(error).code || '';
  const key = ({ 'rlink.protected':'protected','rlink.disabled':'disabled','rlink.conflict':'conflict',
    'rlink.stale':'stale','rlink.damaged':'damaged','rlink.not_found':'missing','rlink.layers':'layers' })[code];
  const warning = note(text(typeof key === 'string' ? key : error?.status === 403 ? 'denied' : 'unavailable'));
  warning.setAttribute('role','alert');
  host.replaceChildren(warning);
}
export function badge(value, kind = '') {
  return el('span','hl-badge' + (kind ? ' hl-' + kind : ''),value);
}
export function clipTitle(item) {
  return positive(item.candidate) ? text('candidate',{n:item.candidate}) : opName(item);
}
export function partialStatus(item) {
  const q = item.quality;
  return count(q?.acceptedCount) && positive(q?.targetAccepted) ?
    text('shortfall',{accepted:q.acceptedCount,target:q.targetAccepted}) : statusText('partial');
}
export function clipKind(item) {
  const name = typeof item.skeleton === 'string' && /^[A-Za-z0-9_.-]{1,48}$/.test(item.skeleton) ? item.skeleton : '';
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
