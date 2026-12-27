import { el, fmtTime } from './util.js';
import { apiErrorInfo } from './net.js';
import { apiErrorCopyKey } from './api-error-i18n.js';
import { t } from './i18n.js';
import { beginClipboardWrite } from './disclosure-source.js';
import { positive, refText } from './hyperlink-core.js';

export const text = (key, values) => t('hl.' + key, values);
export const note = caption => el('p','hl-sub',caption);
export const heading = caption => el('h4','hl-heading',caption);
const operationNames = new Set(['kimodo_generate','kimodo_review','kimodo_score','kimodo_convert','motion_compose','motion_editor_import','motion_editor_playback','motion_analyze','motion_audition','motion_loop','motion_keyframe','motion_follow','motion_asset_inspect','motion_asset_import','motion_asset_ue','motion_scene','motion_fit','motion_perform','motion_listen']);
const states = new Set(['done','partial','running','queued','failed','invalid','cancelled','unknown','pending','not_submitted','ready','waiting','review','reuse','stale']);
// A job of a declared module goes by the name of its tool, as plain words.
// In a row of the motion library `profile` is the measured path of the take, in a job it is the module.
const plainOperation = row => typeof row.profile === 'string' && row.profile && !['motion','asr','reference','asset','generated'].includes(row.profile) &&
  typeof row.operation === 'string' && /^[A-Za-z][\w.-]{1,63}$/.test(row.operation) ? row.operation.replace(/[_.-]+/g,' ') : '';
export const opName = row => plainOperation(row) || text(row.operation==='motion_editor_import' && row.editor?.verifyOnlyId ? 'motion_editor_verify' :
  operationNames.has(row.operation) ? row.operation : ['asr','reference','asset','generated'].includes(row.profile) ? row.profile : 'task');
// What the page calls each kind of work, for a search on the server: it finds what stands on the page.
export const kindTitles=()=>Object.fromEntries([...[...operationNames].map(name=>[name,text(name)]),...['audio','video','image','text','model','data'].map(kind=>[kind,text('kind.'+kind)]),['candidate',text('candidate',{n:''}).trim()]]);
export const statusText = status => text('state.'+(states.has(status) ? status : 'unknown'));
export const date = value => positive(value) && value < 8.64e15 ? fmtTime(value) : '';
export function button(caption, action, cls = 'mini') {
  const b = el('button',cls,caption);
  b.type = 'button';
  b.onclick = action;
  return b;
}

// `projectCopyText` builds the only text that may be copied. It must refuse everything it cannot prove.
export function projectCopyButton(source,output,current,projectCopyText=refText) {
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

export function trackInput(value='') {
  const field = el('input');
  field.type = 'text'; field.maxLength = 40; field.placeholder = 'walk';
  field.autocomplete = 'off'; field.spellcheck = false;
  field.value = value;
  field.setAttribute('aria-label',text('track'));
  return field;
}
