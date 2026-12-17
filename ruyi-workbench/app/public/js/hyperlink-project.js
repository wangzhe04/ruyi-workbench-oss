import { $, el, autoGrow, toast, fileBasename, fmtTime } from './util.js';
import { api, apiErrorInfo } from './net.js';
import { t } from './i18n.js';
import { state } from './state.js';
import { buildModal } from './modal.js';
import { count, positive, runId, rows, matchingPreviews, coverage, editorVerified, candidateMetrics, validClip } from './hyperlink-model.js';
import { mountPlayback } from './hyperlink-playback.js';

const text = (key, values) => t('hl.' + key, values);
const note = caption => el('p','hl-sub',caption);
const heading = caption => el('h4','hl-heading',caption);
const operationNames = new Set(['kimodo_generate','kimodo_review','kimodo_score','kimodo_convert','motion_compose','motion_editor_import','motion_editor_verify']);
const states = new Set(['done','partial','running','queued','failed','invalid','cancelled','unknown','pending','not_submitted']);
const opName = row => text(operationNames.has(row.operation) ? row.operation : ['asr','reference','asset'].includes(row.profile) ? row.profile : 'task');
const statusText = status => text('state.'+(states.has(status) ? status : 'unknown'));
const date = value => positive(value) && value < 8.64e15 ? fmtTime(value) : '';
function button(caption, action, cls = 'mini') {
  const b = el('button',cls,caption);
  b.type = 'button';
  b.onclick = action;
  return b;
}
function metricList(item) {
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
function feedback(host, error) {
  const code = apiErrorInfo(error).code || '';
  const key = ({ 'rlink.protected':'protected','rlink.disabled':'disabled','rlink.conflict':'conflict',
    'rlink.stale':'stale','rlink.damaged':'damaged','rlink.not_found':'missing','rlink.layers':'layers' })[code];
  const warning = note(text(typeof key === 'string' ? key : error?.status === 403 ? 'denied' : 'unavailable'));
  warning.setAttribute('role','alert');
  host.replaceChildren(warning);
}
function badge(value, kind = '') {
  return el('span','hl-badge' + (kind ? ' hl-' + kind : ''),value);
}
function clipTitle(item) {
  return positive(item.candidate) ? text('candidate',{n:item.candidate}) : opName(item);
}
function partialStatus(item) {
  const q = item.quality;
  return count(q?.acceptedCount) && positive(q?.targetAccepted) ?
    text('shortfall',{accepted:q.acceptedCount,target:q.targetAccepted}) : statusText('partial');
}
function clipKind(item) {
  const name = typeof item.skeleton === 'string' && /^[A-Za-z0-9_.-]{1,48}$/.test(item.skeleton) ? item.skeleton : '';
  const skeleton = ({somaskel77:'SOMA 77',somaskel30:'SOMA 30',g1skel34:'G1 34',smplx22:'SMPL-X 22'})[name];
  return (typeof skeleton === 'string' ? skeleton : name || text('joints',{n:item.joints})) +
    ' · ' + (item.frames/item.fps).toFixed(2) + ' s';
}
function receiptNote(item) {
  const info = el('details','hl-meta');
  info.append(el('summary','',text('identity')));
  const tokens = [item.ref, item.sha256 ? 'SHA-256  ' + item.sha256 : '', runId(item.jobId) ? 'ID  ' + item.jobId : ''];
  for (const value of tokens.filter(Boolean)) info.append(el('code','',value));
  return info;
}
function errorCode(response) {
  const error = new Error();
  error.detail = response;
  return error;
}

let closeActive = null;
export function openHyperLinkProject({run, history = false} = {}) {
  closeActive?.();
  const sessionId = state.currentSession?.id;
  const workspace = () => state.currentSession?.cwd || state.config?.defaultWorkspace || '';
  const cwd = workspace();
  if (!sessionId) return toast(text('needSession'),'warn');
  const body = el('div','hl-project');
  const toolbar = el('div','hl-tools hl-nav');
  const stage = el('div','hl-stage');
  stage.setAttribute('aria-live','off');
  const footer = el('div','hl-tools hl-footer');
  const folder = el('span','hl-folder',fileBasename(cwd) || t('tool.workspaceFolder'));
  folder.title = cwd;
  const message = el('span','hl-sub');
  message.setAttribute('role','status');
  footer.append(folder,message);
  body.append(toolbar,stage);
  const modal = buildModal({ title:text('title'), body, foot:footer, size:'hl-dialog', extraClass:'dynamic hl-backdrop', onCancel:destroy });
  const lifetime = new AbortController();
  const context = () => JSON.stringify([state.currentSession?.id,workspace(),state.currentSession?.mcpServers,
    state.currentSession?.permissionMode,state.config?.permissionMode,state.config?.privacyModeV1,
    state.config?.privacyPolicyRecoveryRequiredV1,state.config?.workDataEncryptionV1,state.config?.toolbox?.autoDiscover]);
  const scope = context();
  let page = null, detail = null;
  function destroy() {
    if (lifetime.signal.aborted) return;
    lifetime.abort();
    page?.abort();
    detail?.abort();
    observer.disconnect();
    if (closeActive === close) closeActive = null;
  }
  function close() { destroy(); modal.close(); }
  function current() {
    if (lifetime.signal.aborted) return false;
    if (!modal.backdrop.isConnected || context() !== scope) { close(); return false; }
    return true;
  }
  closeActive = close;
  // A global shortcut can change thread while the dialog is open. Guard every
  // response/action and dispose loaded previews on the session repaint as well.
  const observer = new MutationObserver(current);
  observer.observe(document.body,{childList:true});
  for (const node of [$('workspacePicker'),$('sessionMeta'),$('threadChips'),$('sessionTitle')]) {
    if (node) observer.observe(node,{childList:true,subtree:true,attributes:true,characterData:true});
  }
  window.addEventListener('pagehide',close,{once:true,signal:lifetime.signal});
  window.addEventListener('i18n:change', event => { if (event.detail?.changed) close(); },{signal:lifetime.signal});
  async function query(action, params, signal) {
    if (!current() || signal.aborted) throw new DOMException('','AbortError');
    const data = await api('/api/hyperlink/project',{method:'POST', signal, cache:'no-store',
      body:JSON.stringify({...params,action,sessionId})});
    if (!current() || signal.aborted) throw new DOMException('','AbortError');
    if (data?.ok !== true) throw errorCode(data);
    return data;
  }
  function draft(value) {
    if (!current()) return;
    const input = $('promptInput');
    if (!input || input.disabled || input.readOnly) { message.textContent = text('draftBusy'); return; }
    close();
    if (state.currentSession?.id !== sessionId) return;
    input.value += (input.value ? '\n' : '') + value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    autoGrow(input);
    input.focus();
    input.setSelectionRange(input.value.length,input.value.length);
  }
  const tabs = new Map();
  let view = history ? 'history' : 'library', offset = 0, filterRun = runId(run) ? run : '';
  let focusRun = history ? filterRun : '';
  if (history) filterRun = '';
  let activeRef = '';
  const limit = 20;
  function showTab(key) {
    view = key; offset = 0; filterRun = ''; focusRun = ''; activeRef = '';
    refresh();
  }
  for (const key of ['library','history']) {
    const tab = button(text(key), () => showTab(key));
    tab.dataset.section = key;
    toolbar.append(tab);
    tabs.set(key,tab);
  }
  toolbar.append(button(t('common.refresh'), () => refresh(), 'mini hl-refresh'));
  function newDetail() {
    detail?.abort();
    detail = new AbortController();
    return detail.signal;
  }
  function pager(total, step) {
    const nav = el('div','hl-tools hl-pages');
    const back = button(text('prevPage'), () => { offset = Math.max(0,offset-step); refresh(); });
    const next = button(text('nextPage'), () => { offset += step; refresh(); });
    back.disabled = offset === 0;
    next.disabled = offset+step >= total;
    nav.append(back, el('span','hl-sub',text('page',{page:1+Math.floor(offset/step),total:Math.ceil(total/step)})),next);
    return nav;
  }
  async function refresh() {
    if (!current()) return;
    page?.abort();
    detail?.abort();
    page = new AbortController();
    const {signal} = page;
    message.textContent = text('loading');
    for (const [key,b] of tabs) b.setAttribute('aria-pressed',String(view===key));
    const section = el('section','hl-content');
    section.setAttribute('aria-label',text(view));
    section.setAttribute('aria-busy','true');
    stage.replaceChildren(section);
    try {
      const data = view === 'library'
        ? await query('library',{offset,limit,...(filterRun ? {run:filterRun} : {})},signal)
        : await query('list',{offset},signal);
      if (signal.aborted || !current()) return;
      const total = count(data.total) ? data.total : 0;
      if (offset && offset >= total) { offset = 0; return refresh(); }
      message.textContent = text('cached') + (positive(data.unreadable) ? ' · '+text('unreadable',{n:data.unreadable}) : '');
      const list = rows(data.items,limit).filter(row => view==='library' ? validClip(row) : runId(row?.run));
      if (view === 'library' && filterRun) section.append(button(text('allClips'), () => showTab('library'),'mini hl-reset'));
      if (!list.length && !(view === 'history' && focusRun)) {
        const empty = el('div','hl-empty');
        empty.append(heading(text(filterRun ? 'missing' : view==='library' ? 'emptyLibrary' : 'emptyHistory')),
          note(text('emptyHelp')),button(text('checkSetup'),() => draft(text('setupDraft'))));
        section.append(empty);
        return;
      }
      const split = el('div','hl-split'), rail = el('div','hl-rail'), sidebar = el('div','hl-list'), pane = el('div','hl-pane');
      rail.append(sidebar);
      split.append(rail,pane);
      section.append(split);
      if (total > limit) rail.append(pager(total,limit));
      const controls = new Map();
      const selectItem = (row, id) => {
        if (!current() || signal.aborted) return;
        for (const [key,b] of controls) b.setAttribute('aria-pressed',String(key===id));
        const child = newDetail();
        pane.replaceChildren();
        pane.scrollTop = 0;
        if (view === 'library') {
          activeRef = id;
          displayClip(pane,row,child);
        } else {
          focusRun = '';
          showHistory(pane,id,child);
        }
      };
      for (const row of list) {
        const clip = view === 'library';
        const id = clip ? row.ref : row.run;
        const entry = button('', () => selectItem(row,id),'hl-entry');
        const line = el('span','hl-line');
        line.append(el('strong','',clip ? clipTitle(row) : opName(row)),
          clip ? el('span','hl-id',row.run.slice(0,6)) : badge(statusText(row.state),row.state === 'invalid' ? 'warn' : ''));
        entry.append(line, el('span','hl-sub',clip ? clipKind(row) : date(row.updated)+' · '+row.run.slice(0,8)));
        if (clip && row.state === 'partial') entry.append(badge(partialStatus(row),'warn'));
        controls.set(id,entry);
        sidebar.append(entry);
      }
      const initial = view === 'library' ? activeRef : focusRun;
      if (view === 'history' && initial && !controls.has(initial)) selectItem(null,initial);
      else (controls.get(initial) || controls.values().next().value)?.click();
    } catch (e) {
      if (signal.aborted || !current()) return;
      message.textContent = '';
      feedback(section,e.detail || e);
    } finally {
      section.removeAttribute('aria-busy');
    }
  }
  function displayClip(pane,item,signal) {
    const head = el('div','hl-head');
    const summary = el('div');
    summary.append(heading(clipTitle(item)),note(clipKind(item)+' · '+text('frames',{n:item.frames})+' · '+item.fps+' fps'));
    head.append(summary,badge(text('snapshot')));
    pane.append(head);
    const hints = el('div','hl-tools');
    if (item.state === 'partial') hints.append(badge(partialStatus(item),'warn'));
    if (item.fidelity === 'contains_estimated_pose') hints.append(badge(t('hyperlink.estimated'),'warn'));
    if (item.fidelity === 'untracked' || !item.fidelity) hints.append(badge(text('uncertain'),'warn'));
    if (item.fidelity === 'retargeted') hints.append(badge(text('retargeted')));
    if (count(item.seed)) hints.append(badge(text('seed',{seed:item.seed})));
    if (count(item.batch) && count(item.sample)) hints.append(badge(text('sample',{batch:item.batch,n:item.sample})));
    if (hints.childElementCount) pane.append(hints);
    const previews = matchingPreviews(item);
    const stage = el('section','hl-media');
    pane.append(stage);
    let movie;
    signal.addEventListener('abort', () => movie?.abort(), {once:true});
    const renderPreview = index => {
      movie?.abort();
      movie = new AbortController();
      const preview = previews[index];
      stage.replaceChildren();
      if (!preview) {
        stage.append(heading(text('unreviewed')), note(text('noPreview')),
          button(text('askReview'), () => draft(text('reviewDraft',{ref:item.ref}))));
        return;
      }
      const range = coverage(preview);
      const tools = el('div','hl-tools');
      if (previews.length > 1) {
        const picker = el('select');
        picker.setAttribute('aria-label',text('choosePreview'));
        previews.forEach((p,i) => picker.add(new Option(text('coverage',{start:p.sourceStart,end:p.sourceEnd-1}),String(i),false,i===index)));
        picker.onchange = () => renderPreview(Number(picker.value));
        tools.append(picker);
      } else tools.append(el('strong','',text('coverage',{start:range.start,end:range.end-1})));
      const aligned = preview.frameAligned === true && preview.sourceFps===preview.fps && preview.frames === preview.sourceEnd-preview.sourceStart;
      tools.append(badge(text(aligned ? 'aligned' : 'approximate')));
      if (preview.joints === 15) tools.append(badge(text('proxy')));
      stage.append(tools);
      const player = el('div','hl-player');
      stage.append(player);
      mountPlayback(player,[{label:clipTitle(item),preview}],{sessionId,signal:movie.signal,current});
    };
    renderPreview(0);
    pane.append(heading(text('evidence')),metricList(item));
    if (item.delivery === 'ue_package_only') pane.append(note(t('hyperlink.package')));
    if (rows(item.checks).some(c => c?.name === 'seam_sliding' && c.status === 'inconclusive')) pane.append(note(t('hyperlink.contact')));
    pane.append(receiptNote(item));
    pane.append(button(text('inspectTask'), () => {
      view = 'history'; offset = 0; focusRun = item.run; filterRun = ''; refresh();
    }));
  }
  async function showHistory(pane, id, signal) {
    pane.append(note(text('loading')));
    try {
      const {receipt:r} = await query('inspect',{run:id},signal);
      if (signal.aborted || !current()) return;
      if (!r || r.run !== id) throw Error('stale');
      const head = el('div','hl-head');
      head.append(heading(opName(r)),badge(statusText(r.state),r.state === 'invalid' ? 'warn' : ''));
      pane.replaceChildren(head, note([date(r.updated),r.run].filter(Boolean).join(' · ')));
      const verified = editorVerified(r);
      if (r.operation === 'motion_editor_import' || r.operation === 'motion_editor_verify' || r.editor) {
        const group = el('section','hl-media');
        group.append(heading(text(verified ? 'editorVerified' : 'editorUnverified')));
        if (verified) {
          const frames = rows(r.editor.sampledFrames,16).filter(count);
          group.append(note(t('hyperlink.editor.other',{count:r.editor.tracks}) + (frames.length ? ' · '+text('samples',{frames:frames.join(', ')}) : '')));
          group.append(note(text('checkLimit')));
        } else group.append(note(text('recoveryHint')));
        if (runId(r.jobId)) group.append(button(text('verifyDraftBtn'), () => draft(text('verifyDraft',{job:r.jobId}))));
        pane.append(group);
      }
      if (r.delivery === 'ue_package_only') pane.append(note(t('hyperlink.package')));
      if (r.state === 'invalid') pane.append(note(text('stale')));
      if (r.legacy) pane.append(note(t('hyperlink.legacy')));
      const masters = rows(r.artifacts,128).filter(a => a?.type==='motion.clip' && a.role==='master');
      if (['done','partial'].includes(r.state) && masters.length && !r.legacy) {
        pane.append(button(text('openCandidates',{n:masters.length}), () => {
          view = 'library'; offset = 0; filterRun = id; activeRef = ''; refresh();
        },'primary'));
      }
      if (runId(r.jobId)) pane.append(button(text('askStatus'), () => draft(text('statusDraft',{job:r.jobId}))));
      if (r.profile === 'asr') pane.append(note(text('asrLimit')));
      if (r.replaceRange && positive(r.replaceRange.generatedFrames) && count(r.replaceRange.preservedFrames)) pane.append(
        note(t('hyperlink.patch.other',{count:r.replaceRange.generatedFrames,preserved:r.replaceRange.preservedFrames})));
      if (r.state === 'partial') pane.append(badge(partialStatus(r),'warn'));
      else if (r.quality?.passed === false) pane.append(note(text('notPassed')));
    } catch (e) {
      if (!signal.aborted && current()) feedback(pane,e.detail || e);
    }
  }
  refresh();
}
