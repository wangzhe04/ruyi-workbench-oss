import { $, el, autoGrow, toast, fileBasename } from './util.js';
import { api } from './net.js';
import { t } from './i18n.js';
import { state } from './state.js';
import { buildModal } from './modal.js';
import { icon } from './icons.js';
import { count, positive, runId, refRun, rows, matchingPreviews, coverage, editorVerified, aligned, semanticScore, validClip, preferredClip, promptBatch } from './hyperlink-model.js';
import { mountPlayback } from './hyperlink-playback.js';
import { mountDelivery } from './hyperlink-transfer.js';
import { mountCatalog, catalogLine } from './hyperlink-catalog.js';
import { renderBrief } from './hyperlink-brief.js';
import { timingSource, revertedTime } from './hyperlink-timing-model.js';
import { beatDraft } from './hyperlink-dialogue-model.js';
import { referenceSource, inventorySource } from './hyperlink-brief-model.js';
import { auditionDetails, constraintWarnings, evidenceShortcut } from './hyperlink-body.js';
import { bodyRank } from './hyperlink-body-model.js';
import { mountSelection, mountIntervals, showComparison } from './hyperlink-actions.js';
import { renderTimeline, renderPlans } from './hyperlink-timeline.js';
import { mountSearch, motionDetails, editorDetails, playbackDetails, reportSummary, jobTiming } from './hyperlink-library.js';
import { text, note, heading, button, opName, statusText, date, metricList, feedback, badge,
  clipTitle, clipKind, partialStatus } from './hyperlink-controls.js';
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
  let activeRef = '', pinned = null, activeTrack = '', linked = '', focusPlan = '';
  let filters = {};
  let currentTake=null;
  let linkedSha='';
  let linkedRange=null;
  const briefMemory={};
  let pickedFrame = null;
  const limit = 20;
  function showTab(key,planId='') {
    view = key; offset = 0; filterRun = ''; focusRun = ''; activeRef = ''; linked = '';
    linkedSha=''; linkedRange=null;
    focusPlan=planId;
    refresh();
  }
  function openClip(ref,sha='',range=null) {
    linkedSha=sha;
    linkedRange=range;
    view='library'; offset=0; filterRun=refRun(ref); activeRef=ref; linked=ref; refresh();
  }
  function openPlans(id) { showTab('plans',id); }
  function openTrack(name) {
    activeTrack = name;
    showTab('timeline');
  }
  for (const key of ['library','brief','timeline','plans','history','studio']) {
    const tab = button(text(key), () => showTab(key));
    tab.dataset.section = key;
    toolbar.append(tab);
    tabs.set(key,tab);
  }
  // Reveal both sides when adjacent. If the pair is wider than the strip,
  // give priority to the active clip. The horizontal order stays unchanged.
  const compact=window.matchMedia('(max-width: 710px)');
  function reveal(entry) {
    if (!entry) return;
    const near={block:'nearest',inline:'nearest'};
    if (compact.matches && entry.dataset.role==='B') {
      stage.querySelector('.hl-entry[data-role="A"]')?.scrollIntoView(near);
    }
    entry.scrollIntoView(near);
  }
  compact.addEventListener('change',()=>{
    reveal(stage.querySelector('.hl-entry[aria-pressed="true"]'));
  },{signal:lifetime.signal});
  const reload = button('', () => refresh(), 'mini hl-refresh');
  reload.title=t('common.refresh');
  reload.setAttribute('aria-label',reload.title);
  reload.append(icon('refresh',14),el('span','',reload.title));
  toolbar.append(reload);
  function newDetail() {
    detail?.abort();
    detail = new AbortController();
    return detail.signal;
  }
  function pager(total, step) {
    const nav = el('div','hl-tools hl-pages');
    const move = next => { if (view==='timeline') activeTrack=''; offset=next; refresh(); };
    const back = button(text('prevPage'), () => move(Math.max(0,offset-step)));
    const next = button(text('nextPage'), () => move(offset+step));
    back.disabled = offset === 0;
    next.disabled = offset+step >= total;
    nav.append(back, el('span','hl-sub',text('page',{page:1+Math.floor(offset/step),total:Math.ceil(total/step)})),next);
    return nav;
  }
  async function showStudio(section,signal) {
    const studio=await query('studio',{},signal);
    const worker=studio.referenceWorker;
    const info=el('div','hl-stack');
    info.append(heading(text('connection')),note(studio.studio),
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
    const results=el('div','hl-stack'), selected=new Set();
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
          line.append(check,el('span','hl-sub',[item.operation,item.path,item.seconds?item.seconds.toFixed(2)+' s':'',
            'SHA-256 '+item.sha256].filter(Boolean).join(' · ')));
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
    const actions=el('div','hl-tools');
    actions.append(scan,importButton,button(text('followVideo'),()=>draft(text('followDraft'))));
    info.append(heading(text('scanJobs')),note(text('historyHint')),actions,results);
    section.append(info);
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
    // Replacing a focused subtree otherwise drops keyboard focus onto body.
    const restoreSearch=stage.contains(document.activeElement) && document.activeElement.closest('.hl-search, .hl-empty');
    if (stage.contains(document.activeElement)) tabs.get(view)?.focus({preventScroll:true});
    stage.replaceChildren(section);
    try {
      if (view==='studio') {
        await showStudio(section,signal);
        if (!signal.aborted) message.textContent=text('localOnly');
        return;
      }
      if (view==='brief') {
        renderBrief(section,{query,signal,current,openClip,draft,pinned:pinned?.source,
          history:id=>{ view='history'; offset=0; filterRun=''; focusRun=id; refresh(); }
        },revertedTime(currentTake)?null:currentTake,briefMemory);
        message.textContent=text('briefFooter');
        return;
      }
      if (view==='timeline' || view==='plans') {
        await (view==='timeline' ? renderTimeline : renderPlans)(section,{
          query, signal, activeTrack, offset, draft, pager, pickedFrame, openTrack, current, openClip, focusPlan, openPlans,
          hasBeats:!!briefMemory.beats,
          openBeats:(plan,track)=>{
            if (signal.aborted || !current()) return;
            briefMemory.mode='sequence';
            briefMemory.beats={...beatDraft(plan),track};
            showTab('brief');
            stage.querySelector('.hl-sequence [name=preset]')?.focus({preventScroll:true});
          },
          rememberTrack:name=>{ activeTrack=name; },
          history:id=>{ view='history'; offset=0; filterRun=''; focusRun=id; refresh(); }
        });
        if (!signal.aborted) message.textContent=text('cached');
        return;
      }
      const search = next => {
        if (!current() || signal.aborted) return;
        filters=next;
        showTab('library');
      };
      const resultCount = view==='library' ? mountSearch(section,filters,search,filterRun) : null;
      if (restoreSearch) section.querySelector('input[type="search"]')?.focus({preventScroll:true});
      let data = view === 'library'
        ? await query('library',{offset,limit,...(filterRun ? {run:filterRun} : filters)},signal)
        : await query('list',{offset},signal);
      if (view==='library' && linked && !rows(data.items,limit).some(r=>r?.ref===linked && validClip(r))) {
        // A reference on a later page or one no longer available must never
        // silently open a different take from the same batch.
        if (data.total>limit) data=await query('library',{query:linked,run:filterRun,limit},signal);
        const items=rows(data.items,limit).filter(r=>r?.ref===linked && validClip(r));
        data={...data,items,total:items.length};
      }
      if (signal.aborted || !current()) return;
      const total = count(data.total) ? data.total : 0;
      if (view==='library' && linked && linkedSha &&
          !rows(data.items,limit).some(r=>r?.ref===linked && r.sha256===linkedSha && validClip(r) &&
            (!linkedRange || linkedRange.frames===r.frames && (linkedRange.fps===undefined || linkedRange.fps===r.fps) &&
              (linkedRange.candidate===undefined || linkedRange.candidate===r.candidate)))) {
        throw errorCode({code:'rlink.stale'});
      }
      if (offset && offset >= total) { offset = 0; return refresh(); }
      message.textContent = text('cached') + (positive(data.unreadable) ? ' · '+text('unreadable',{n:data.unreadable}) : '');
      const list = rows(data.items,limit).filter(row => view==='library' ? validClip(row) : runId(row?.run));
      resultCount?.(total);
      if (!list.length && !(view === 'history' && focusRun)) {
        const empty = el('div','hl-empty');
        if (view==='library' && !filterRun && Object.keys(filters).length) {
          empty.append(heading(text('noMatch')),button(text('clear'),()=>search({})));
        } else {
          const actions=el('div','hl-tools');
          if (!filterRun && view==='library') {
            const plan=button(text('planFirst'),()=>{ briefMemory.mode='single'; showTab('brief'); },'primary');
            plan.dataset.go='brief';
            actions.append(plan);
          }
          actions.append(button(text('scanJobs'),()=>showTab('studio')));
          actions.append(button(text('checkSetup'),() => draft(text('setupDraft'))));
          empty.append(heading(text(filterRun ? 'missing' : view==='library' ? 'emptyLibrary' : 'emptyHistory')),
            note(text('emptyHelp')),actions);
        }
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
        for (const [key,b] of controls) {
          b.setAttribute('aria-pressed',String(key===id));
          if (view==='library') {
            const role=pinned && (pinned.ref===key?'A':key===id?'B':'');
            b.dataset.role=role || '';
            b.querySelector('.hl-role').textContent=role || '';
          }
        }
        reveal(controls.get(id));
        const child = newDetail();
        pane.replaceChildren();
        pane.scrollTop = 0;
        if (view === 'library') {
          currentTake=row;
          activeRef = id;
          linked = '';
          const choose=ref=>{
            if (!current() || signal.aborted) return;
            if (!controls.has(ref)) { openClip(ref);return; }
            controls.get(ref).click();
            pane.querySelector('[data-download=master]:enabled, [data-copy=ref]')?.focus({preventScroll:true});
          };
          const catalogChanged=item=>catalogLine(controls.get(id),item.catalog);
          const range=linkedRange;
          linkedRange=null;
          displayClip(pane,row,child,data.editAllowed === true,choose,catalogChanged,range);
        } else {
          focusRun = '';
          showHistory(pane,id,child);
        }
      };
      for (const row of list) {
        const clip = view === 'library';
        const id = clip ? row.ref : row.run;
        const entry = button('', () => selectItem(row,id),'hl-entry');
        if (clip && positive(row.candidate)) entry.dataset.candidate=String(row.candidate);
        const line = el('span','hl-line');
        const caption=el('strong','',clip ? clipTitle(row) : opName(row));
        if (clip) caption.prepend(el('span','hl-role'));
        const scoped=row.scope==='masters';
        line.append(caption,clip ? el('span','hl-id',row.run.slice(0,6)) :
          badge(scoped && row.state==='done' ? text('masterReceipt') : statusText(row.state),scoped || row.state==='invalid' ? 'warn' : ''));
        entry.append(line, el('span','hl-sub',clip ? [clipKind(row),date(row.updated)].filter(Boolean).join(' · ') : [date(row.updated),row.run.slice(0,8)].filter(Boolean).join(' · ')));
        if (clip && row.state === 'partial') entry.append(badge(partialStatus(row),'warn'));
        if (clip && scoped) entry.append(badge(text('masterReceipt'),'warn'));
        if (row.quality_gate==='fail') entry.append(badge(text('qualityFail'),'warn'));
        if (row.awaitingVerification) entry.append(badge(text('needsVerification'),'warn'));
        const warnings=constraintWarnings(row);
        if (warnings.length) {
          const alert=badge('','warn');
          alert.title=warnings.join(' · ');
          alert.append(el('span','hl-flag-full',alert.title),el('span','hl-flag-short',text('warningCount',{n:warnings.length})));
          entry.append(alert);
        }
        const rank=clip && bodyRank(row);
        if (rank) entry.append(badge(text('bodyRank',{n:rank}),'rank'));
        if (clip) catalogLine(entry,row.catalog);
        controls.set(id,entry);
        sidebar.append(entry);
      }
      const initial = view === 'library' ? activeRef : focusRun;
      if (view === 'history' && initial && !controls.has(initial)) selectItem(null,initial);
      else (controls.get(initial) || (view === 'library' && controls.get(preferredClip(list)?.ref)) || controls.values().next().value)?.click();
    } catch (e) {
      if (signal.aborted || !current()) return;
      message.textContent = '';
      if (section.contains(document.activeElement)) tabs.get(view)?.focus({preventScroll:true});
      feedback(section,e.detail || e);
    } finally {
      section.removeAttribute('aria-busy');
    }
  }
  function displayClip(pane,item,signal,editAllowed,choose,catalogChanged,range) {
    const ctx = {sessionId,signal,current,query,draft,editAllowed,openTrack,openPlans,choose};
    const head = el('div','hl-head');
    const summary = el('div');
    const role=pinned ? (pinned.ref===item.ref?'A':'B')+' · ' : '';
    summary.append(heading(role+clipTitle(item)),note(clipKind(item)+' · '+text('frames',{n:item.frames})+' · '+item.fps+' fps'));
    if (pinned && pinned.ref!==item.ref) summary.append(note('A · '+pinned.label));
    const actions = el('div','hl-tools hl-pinning');
    const pin = button(text(pinned ? 'unpin' : 'pin'), () => {
      if (signal.aborted) return;
      pinned = pinned ? null : {ref:item.ref,sha256:item.sha256,source:referenceSource(item),
        label:clipTitle(item)+' · '+item.run.slice(0,6)};
      choose(item.ref);
      pane.querySelector('.hl-pinning button:last-child')?.focus({preventScroll:true});
    });
    const error = el('div','hl-error');
    if (pinned && pinned.ref!==item.ref) {
      const compare = button(text('compare'),async () => {
        compare.disabled = true;
        try {
          const base = pinned;
          const {candidates} = await query('compare',{ref:base.ref,otherRef:item.ref},signal);
          if (signal.aborted || base!==pinned) return;
          const [a,b] = rows(candidates,2);
          if (!validClip(a) || !validClip(b) || a.ref!==base.ref || a.sha256!==base.sha256 ||
              b.ref!==item.ref || b.sha256!==item.sha256) throw errorCode({code:'rlink.stale'});
          const child = newDetail();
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
    actions.append(pin);
    head.append(summary,actions);
    pane.append(head);
    if (pinned?.ref === item.ref) pane.append(note(text('pinned')));
    pane.append(error);
    const hints = el('div','hl-tools');
    if (revertedTime(item)) hints.append(badge(text('mapRevertedNotice'),'warn'));
    if (item.state === 'partial') hints.append(badge(partialStatus(item),'warn'));
    if (item.scope === 'masters') hints.append(badge(text('mastersOnly'),'warn'));
    for (const warning of constraintWarnings(item)) hints.append(badge(warning,'warn'));
    evidenceShortcut(hints,pane,item);
    if (item.fidelity === 'contains_estimated_pose') hints.append(badge(t('hyperlink.estimated'),'warn'));
    if (item.fidelity === 'untracked' || !item.fidelity) hints.append(badge(text('uncertain'),'warn'));
    if (item.fidelity === 'retargeted') hints.append(badge(text('retargeted')));
    if (count(item.seed)) hints.append(badge(text('seed',{seed:item.seed})));
    if (count(item.batch) && count(item.sample)) hints.append(badge(text('sample',{batch:item.batch,n:item.sample})));
    const batch=promptBatch(item);
    if (batch && positive(item.candidate)) hints.append(badge(text('promptIndex',{n:item.candidate,total:batch.count})));
    const score = semanticScore(item);
    if (score) hints.append(badge(text('cosine')+' '+score.value));
    for (const label of rows(item.labels,8)) if (typeof label==='string' && /^[\p{L}\p{N}_.-]{1,48}$/u.test(label)) {
      hints.append(badge('#'+label));
    }
    if (hints.childElementCount) pane.append(hints);
    const delivery=el('section','hl-stack hl-delivery');
    const direct=inventorySource(item);
    if (timingSource(direct)) ctx.beginTiming=range=>{
      if (signal.aborted || !current() || currentTake?.ref!==direct.ref || currentTake.sha256!==direct.sha256) return;
      const sequence=direct.frames>300;
      const memory=sequence?(briefMemory.beats?.active?briefMemory.beats:briefMemory.sequence??={drafts:{}}):briefMemory;
      const fields=memory.fields??={};
      fields.skeleton=direct.skeleton;
      if (sequence) memory.source=direct;
      else {
        memory.ref=direct.ref;
        memory.sha=direct.sha256;
        fields.seconds=direct.frames/30;
      }
      memory.local={key:direct.ref+'@'+direct.sha256,mode:'off',open:true,first:range.startFrame,last:range.endFrame-1};
      briefMemory.mode=sequence?'sequence':'single';
      showTab('brief');
      modal.backdrop.querySelector('[data-time=mode]')?.focus();
    };
    mountDelivery(delivery,item,{...ctx,preflight:direct && (()=>{
      if (signal.aborted || !current() || currentTake?.ref!==item.ref || currentTake.sha256!==item.sha256) return;
      const fields=briefMemory.fields??={};
      fields.skeleton ||= direct.skeleton;
      const seconds=item.frames/item.fps;
      if (seconds>=1 && seconds<=10) fields.seconds ??= seconds;
      briefMemory.ref=direct.ref;
      briefMemory.sha=direct.sha256;
      briefMemory.mode='single';
      showTab('brief');
      modal.backdrop.querySelector('.hl-brief [name=effort]')?.focus({preventScroll:true});
    })});
    mountSelection(delivery,item,ctx);
    mountCatalog(delivery,item,{...ctx,openClip,catalogChanged,refresh,filtered:!filterRun && !!(filters.favorite || filters.query)});
    pane.append(delivery);
    const previews = matchingPreviews(item);
    const stage = el('section','hl-media');
    pane.append(stage);
    let movie, playback = null, playhead = null;
    signal.addEventListener('abort', () => movie?.abort(), {once:true});
    const renderPreview = index => {
      movie?.abort();
      movie = new AbortController();
      playback = null;
      playhead = null;
      const preview = previews[index];
      stage.replaceChildren();
      if (!preview) {
        stage.append(heading(text('unreviewed')), note(text('noPreview')));
        if (!revertedTime(item)) stage.append(button(text('askReview'), () => draft(text('reviewDraft',{ref:item.ref}))));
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
      tools.append(badge(text(aligned(preview) ? 'aligned' : 'approximate')));
      if (preview.joints === 15) tools.append(badge(text('proxy')));
      stage.append(tools);
      const player = el('div','hl-player');
      stage.append(player);
      const align=button(text('goAlign'),()=>openTrack(''));
      align.dataset.go='align';
      const pick = button(text('pickFrame'),()=>{
        if (!count(playhead)) return;
        playback?.freeze();
        pickedFrame={ref:item.ref,sha256:item.sha256,frame:playhead};
        intervals.setFrame(playhead);
        intervals.open();
        tools.append(align);
        message.textContent=text('frameHeld',{frame:playhead});
      });
      if (aligned(preview)) tools.append(pick);
      playback = mountPlayback(player,[{label:clipTitle(item),preview}],{sessionId,signal:movie.signal,current,
        onFrame:frame=>{playhead=frame;}, onReady:ready=>{pick.disabled=!ready;}});
    };
    renderPreview(0);
    const intervals = mountIntervals(pane,item,ctx,frame=>{
      const selected = Number(stage.querySelector('select')?.value || 0);
      const target = previews.findIndex(p => aligned(p) && p.sourceStart<=frame && p.sourceEnd>frame);
      if (target<0) return false;
      if (target!==selected) renderPreview(target);
      return playback?.seek(frame) || false;
    });
    pane.append(heading(text('evidence')),metricList(item));
    motionDetails(pane,item,intervals);
    if (item.delivery === 'ue_package_only') pane.append(note(t('hyperlink.package')));
    if (rows(item.checks).some(c => c?.name === 'seam_sliding' && c.status === 'inconclusive')) pane.append(note(t('hyperlink.contact')));
    pane.append(receiptNote(item));
    const records=el('div','hl-tools');
    for (const [key,id] of [['inspectTask',item.run],['analysisRecord',item.analysis?.run],['editorRecord',item.editor?.run]]) {
      if (runId(id)) records.append(button(text(key), () => {
        view='history'; offset=0; focusRun=id; filterRun=''; refresh();
      }));
    }
    pane.append(records);
    if (range?.ref===item.ref && range.sha256===item.sha256 && range.frames===item.frames &&
        (range.fps===undefined || range.fps===item.fps) && count(range.start) && count(range.end) &&
        range.start<range.end && range.end<=item.frames) {
      intervals.select(range.start,range.end);
    }
  }
  async function showHistory(pane, id, signal) {
    pane.append(note(text('loading')));
    try {
      const {receipt:r} = await query('inspect',{run:id},signal);
      if (signal.aborted || !current()) return;
      if (!r || r.run !== id) throw Error('stale');
      const head = el('div','hl-head');
      const scoped=r.scope==='masters';
      head.append(heading(opName(r)),badge(scoped && r.state==='done' ? text('masterReceipt') : statusText(r.state),
        scoped || r.state==='invalid' ? 'warn' : ''));
      pane.replaceChildren(head, note([date(r.updated),r.run].filter(Boolean).join(' · ')));
      if (r.quality_gate==='fail') pane.append(badge(text('qualityFail'),'warn'));
      if (r.awaitingVerification) pane.append(badge(text('needsVerification'),'warn'));
      for (const c of rows(r.conflicts)) pane.append(note([c.kind,c.phase!=null?text('conflictPhase',{n:c.phase}):''].filter(Boolean).join(' · ')));
      const verified = editorVerified(r);
      if (r.operation==='motion_editor_playback') playbackDetails(pane,r);
      else if (r.operation==='motion_editor_import' || r.editor) {
        const group = el('section','hl-media');
        group.append(heading(text(verified ? 'editorVerified' : 'editorUnverified')));
        if (verified) {
          const frames = rows(r.editor.sampledFrames,16).filter(count);
          group.append(note(t('hyperlink.editor.other',{count:r.editor.tracks}) + (frames.length ? ' · '+text('samples',{frames:frames.join(', ')}) : '')));
          group.append(note(text('checkLimit')));
          editorDetails(group,r.editor,openClip);
        } else group.append(note(text('recoveryHint')));
        const importId = r.editor?.verifyOnlyId || r.jobId;
        if (runId(importId)) group.append(button(text('verifyDraftBtn'), () => draft(text('verifyDraft',{job:importId}))));
        pane.append(group);
      }
      if (r.delivery === 'ue_package_only') pane.append(note(t('hyperlink.package')));
      for (const warning of constraintWarnings(r)) pane.append(badge(warning,'warn'));
      const batch=promptBatch(r);
      if (batch) pane.append(note(text('promptBatch',{n:batch.count,reuses:batch.reuses,frames:batch.frames.join(', ')})));
      if (scoped && ['done','partial'].includes(r.state)) pane.append(badge(text('mastersOnly'),'warn'));
      if (r.operation==='motion_analyze' && r.state==='done') reportSummary(pane,r.analysis);
      if (r.operation==='motion_audition' && r.state==='done') auditionDetails(pane,r.audition,openClip);
      jobTiming(pane,r.timing);
      if (r.state === 'invalid') pane.append(note(text('stale')));
      if (r.legacy) pane.append(note(t('hyperlink.legacy')));
      const masters = rows(r.artifacts,128).filter(a => a?.type==='motion.clip' && a.role==='master');
      if (['done','partial'].includes(r.state) && masters.length && !r.legacy) {
        pane.append(button(text('openCandidates',{n:masters.length}), () => {
          view = 'library'; offset = 0; filterRun = id; activeRef = ''; refresh();
        },'primary'));
      }
      if (runId(r.jobId)) pane.append(button(text('askStatus'), () => draft(text(scoped?'statusMasterDraft':'statusDraft',{job:r.jobId}))));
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
