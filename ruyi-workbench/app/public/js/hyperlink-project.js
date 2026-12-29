// The HyperLink panel: lists, tabs, comparison marks and guards that hold for every module. What a result looks like comes
// from a panel: the general cards, or a rich one that is only loaded when such a result is opened (motion).
import { $, el, fileBasename } from './util.js';
import { api } from './net.js';
import { t, tCount } from './i18n.js';
import { state } from './state.js';
import { icon } from './icons.js';
import { count, positive, runId, refRun, rows } from './hyperlink-core.js';
import { text, note, heading, button, opName, date, feedback, badge, statusText, kindTitles } from './hyperlink-controls.js';
import * as general from './hyperlink-cards.js';
import { createHome } from './hyperlink-home.js';
import { mountMaking } from './hyperlink-making.js';
import { fillPictures } from './hyperlink-pictures.js';
import { renewal } from './hyperlink-rename.js';
import { workTitle } from './work-names.js';

// Module panels that ship with the workbench. A declared module has none and gets the general cards.
const rich={motion:()=>import('./hyperlink-motion.js')};
const loaded=new Map();
const briefs=new Map();
export async function panelOf(id) {
  if (!Object.hasOwn(rich,id)) return general.panel;
  if (!loaded.has(id)) loaded.set(id,rich[id]().then(m=>m.panel,error=>{ loaded.delete(id); throw error; }));
  return loaded.get(id);
}
const stale=()=>Object.assign(new Error('stale'),{detail:{code:'rlink.stale'}});
const limit=20;

// What is installed, and what of it this thread may use.
function moduleList(section,offered) {
  const list=el('ul','hl-jobs hl-modules');
  for (const m of offered.values()) {
    const line=el('li','hl-stack'), top=el('div','hl-line'), wrong=rows(m.errors,20);
    top.append(el('strong','',[general.moduleName(m),general.plain(m.version,20)].filter(Boolean).join(' · ')),
      badge(text(wrong.length?'module.wrong':m.limited?'module.limited':m.available?'module.ready':'module.off'),wrong.length?'warn':''));
    line.append(top);
    for (const e of wrong) line.append(note(general.plain(e?.field,80)+'  '+general.plain(e?.message,240)));
    list.append(line);
  }
  if (list.childElementCount) section.append(heading(text('module.title')),list);
}

function shelves(bar,offered,shelf,totals,noMotion,choose) {
  const list=[...offered.values()].filter(m=>m.id==='motion' && !noMotion() || positive(totals.get(m.id)) || m.id===shelf || m.source==='declared' && m.available && rows(m.halves,4).includes('files'));
  bar.replaceChildren();
  bar.hidden=list.length<2;
  for (const m of list) {
    const b=button(general.moduleName(m),()=>choose(m.id));
    b.dataset.module=m.id;
    b.setAttribute('aria-pressed',String(m.id===shelf));
    const n=totals.get(m.id);
    if (positive(n)) b.append(' ',el('span','hl-id',String(n)));
    bar.append(b);
  }
}

function emptySearch(box,filters,search) {
  const words=filters.query && Object.keys(filters).length===1;
  box.append(heading(words?text('noResults',{query:filters.query}):text('noMatch')),
    button(text(words?'clearSearch':'clear'),()=>search({})));
}

function wordsOf(row,panel) {
  const words=el('span','hl-words');
  words.append(...panel.entry(row));
  panel.labels(words,row);
  words.title=[row.work?.said?text('name.said',{said:general.plain(row.work.said,160)}):'',date(row.updated)].filter(Boolean).join('\n');
  return words;
}

// A job can hold more files than one page: the page that `ref` is on, otherwise the first one.
async function pageWith(ref,data,limit,more) {
  const held=page=>rows(page.items,limit).some(r=>r?.ref===ref);
  for (let from=limit; !held(data) && positive(data.total) && from<data.total; from+=limit) {
    const page=await more(from);
    if (held(page)) return {data:page,offset:from};
  }
  return {data,offset:0};
}

// A dragged motion was kept while the person already looked at something else, also in a window that was opened since (motion-drag.js). Its line
// joins the list, and nothing that is open changes. Works of an earlier folder are on screen: the new one is not among them.
function hearKept({sessionId,current,refusal,openClip},signal,message,join) {
  window.addEventListener('motion:kept',async({detail:{sessionId:from,ref,away,error,message:outcome}})=>{
    if (from!==sessionId || !current()) return;
    if (!refusal()) await join()?.catch(()=>{ /* the next visit reads again */ });
    if (!away || !current()) return;
    if (outcome) message.replaceChildren(text('drag.'+outcome));
    else if (error) feedback(message,error);
    else message.replaceChildren(text('drag.there'),...(refusal()?[]:[' ',button(text('drag.see'),()=>openClip(ref))]));
  },{signal});
}

function initialDrag(piece) {
  let frame=piece?.dragFrame;
  return ref=>{
    if (piece?.ref!==ref) return;
    const at=frame;
    frame=null;
    return at;
  };
}

function markSelection(entries,key,library,pinned) {
  for (const [k,b] of entries) {
    b.setAttribute('aria-pressed',String(k===key));
    if (library) {
      const role=pinned && (pinned.ref===k?'A':k===key?'B':'');
      b.dataset.role=role || '';
      b.querySelector('.hl-role').textContent=role || '';
    }
  }
}

function dressWork(entry,row,panel) {
  if (positive(row.candidate)) entry.dataset.candidate=String(row.candidate);
  const thumb=el('span','hl-thumb');
  thumb.dataset.kind=panel.kindOf?.(row) || 'motion';
  thumb.setAttribute('aria-hidden','true');
  entry.classList.add('hl-pictured');
  entry.append(thumb,wordsOf(row,panel));
}

function walkEntries(sidebar) {
  // Up and down walk through the list and open what they reach.
  sidebar.onkeydown=e=>{
    if (!['ArrowDown','ArrowUp'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
    const all=[...sidebar.children], next=all[all.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)];
    if (!next || !sidebar.contains(document.activeElement)) return;
    e.preventDefault();
    next.focus();
    next.click();
  };
}

function revealEntry(entry,compact,stage) {
  if (!entry) return;
  const near={block:'nearest',inline:'nearest'};
  if (compact.matches && entry.dataset.role==='B') stage.querySelector('.hl-entry[data-role="A"]')?.scrollIntoView(near);
  entry.scrollIntoView(near);
}

function projectPager(total,step,{offset,move}) {
  const nav=el('div','hl-tools hl-pages');
  const back=button(text('prevPage'),()=>move(Math.max(0,offset()-step))), next=button(text('nextPage'),()=>move(offset()+step));
  back.disabled=offset()===0;
  next.disabled=offset()+step>=total;
  nav.append(back,el('span','hl-sub',text('page',{page:1+Math.floor(offset()/step),total:Math.ceil(total/step)})),next);
  return nav;
}

function motionMissingBox(draft) {
  const box=el('div','hl-stack');
  box.dataset.motion='missing';
  box.append(heading(text('noMotion')),note(text('noMotionHelp')),button(text('checkSetup'),()=>draft(text('setupDraft'))));
  return box;
}

function recordEntryFor(row,offered) {
  const called=workTitle(row.work), line=el('span','hl-line'), caption=el('strong','',called || opName(row)), scoped=row.scope==='masters', pending=general.isPending(row);
  const parts=[line], m=offered.get(row.profile);
  line.append(caption,badge(pending?general.stateLine(row):scoped && row.state==='done'?text('masterReceipt'):statusText(row.state),
    pending?'live':scoped || ['invalid','failed'].includes(row.state)?'warn':''));
  parts.push(el('span','hl-sub',[called?opName(row):'',m && row.profile!=='motion'?general.moduleName(m):'',date(row.updated),row.run.slice(0,8)].filter(Boolean).join(' · ')));
  if (row.quality_gate==='fail') parts.push(badge(text('qualityFail'),'warn'));
  if (row.awaitingVerification) parts.push(badge(text('needsVerification'),'warn'));
  return parts;
}

// One opened result: its receipt, its panel and what a person may do with it.
async function showRecord(pane,wanted,signal,row,{query,current,shell,draft,refresh}) {
  if (!pane.childElementCount) pane.append(note(text('loading')));
  try {
    const {receipt:r}=await query('inspect',{run:wanted},signal);
    if (signal.aborted || !current()) return;
    if (!r || r.run!==wanted) throw Error('stale');
    const id=r.profile || 'motion', panel=await panelOf(id), head=el('div','hl-head'), scoped=r.scope==='masters', pending=general.isPending(r);
    if (signal.aborted || !current()) return;
    head.append(heading(workTitle(r.work) || opName(r)),badge(pending?general.stateLine(r):scoped && r.state==='done'?text('masterReceipt'):statusText(r.state),
      pending?'live':scoped || ['invalid','failed'].includes(r.state)?'warn':''));
    pane.replaceChildren(head,note([date(r.updated),r.run].filter(Boolean).join(' · ')));
    const special=Object.hasOwn(rich,id), module=shell.moduleOf(id);
    if (special && (pending || ['failed','cancelled','unknown'].includes(r.state))) pane.append(general.stateBox(r,{draft,tool:module.statusTool || 'kimodo_status'}));
    panel.record(pane,r,{...shell,signal});
    if (row?.holdsGpu && row.run===r.run) {
      // Every other component waits for this job. Only a person can decide that it is over.
      const box=el('div','hl-run'), out=el('div','hl-stack');
      const free=button(text('release'),async()=>{
        free.disabled=true;
        try {
          const done=await query('release',{run:r.run},signal);
          if (!signal.aborted && current() && done.ok!==false) refresh();
        } catch (e) { if (!signal.aborted && current()) { free.disabled=false; feedback(out,e.detail || e); } }
      });
      free.dataset.go='release';
      box.append(el('strong','',text('holdsGpu')),note(text('releaseHint')),free,out);
      pane.append(box);
    }
    if (r.state==='invalid') pane.append(note(text('stale')));
    if (r.legacy) pane.append(note(t('hyperlink.legacy')));
    if (positive(r.reduced)) pane.append(note(text('reduced')));
    if (r.profile==='asr') pane.append(note(text('asrLimit')));
    if (special && runId(r.jobId) && !pending) pane.append(button(text('askStatus'),()=>draft(text(scoped?'statusMasterDraft':'statusDraft',{job:r.jobId}))));
    return r;
  } catch (e) {
    if (!signal.aborted && current()) feedback(pane,e.detail || e);
  }
}

function initialView(shell,run,piece) {
  if (!run || refRun(piece?.ref)!==run) return shell.refresh;
  return piece.profile==='motion' ? ()=>shell.openClip(piece.ref,piece.sha256) : ()=>shell.openFile(piece.profile,piece.ref,run);
}

export function mountProject(frame,{run,history=false,piece}={}) {
  const {sessionId,thread,body,foot}=frame, root=frame.backdrop;
  const cwd=thread.cwd || '', toolbar=el('div','hl-tools hl-nav'), stage=el('div','hl-stage');
  stage.setAttribute('aria-live','off');
  const folder=el('span','hl-folder',cwd?text('threadFolder',{name:fileBasename(cwd) || cwd}):t('tool.workspaceFolder')), message=el('span','hl-sub');
  folder.title=cwd;
  message.setAttribute('role','status');
  foot.append(folder,message);
  // The records show one job at a time, of any component. Every other page than the library is about motion.
  const home=createHome({module:()=>view==='library'?shelf:view==='history'?recorded:'motion',refresh:()=>{ shelf='motion'; filters={}; shell.pinned=null; return showTab('library'); },
    moved:()=>{ totals.clear(); learned=null; }});
  body.append(toolbar,home.bar,stage);
  // A view switch closes the panel. Keep unfinished plans in this window until discarded or handed off.
  const briefKey=JSON.stringify([sessionId,cwd]), {memory,dirty}=briefs.get(briefKey) || {memory:{},dirty:new Set()};
  frame.unsaved=dirty.size>0;
  stage.addEventListener('input',()=>{
    if (view==='brief') { dirty.add(memory.mode); frame.unsaved=true; }
  });
  const lifetime=new AbortController();
  const context=()=>JSON.stringify([thread.stamp?.(),state.config?.privacyModeV1,state.config?.privacyPolicyRecoveryRequiredV1,
    state.config?.workDataEncryptionV1,state.config?.toolbox?.autoDiscover]);
  const scope=context();
  let page=null, detail=null, poll=0;
  frame.onClose(()=>{
    if (frame.unsaved) briefs.set(briefKey,{memory,dirty});
    else briefs.delete(briefKey);
    lifetime.abort();
    page?.abort();
    detail?.abort();
    clearTimeout(poll);
    observer.disconnect();
  });
  const close=()=>frame.close();
  const newDetail=()=>{ detail?.abort(); return (detail=new AbortController()).signal; };
  const current=()=>lifetime.signal.aborted?false:(!root.isConnected || context()!==scope?(close(),false):true);
  // A global shortcut can change thread while the dialog is open. Guard every
  // response/action and dispose loaded previews on the session repaint as well.
  const observer=new MutationObserver(current);
  observer.observe(document.body,{childList:true});
  for (const node of [$('workspacePicker'),$('sessionMeta'),$('threadChips'),$('sessionTitle')]) {
    if (node) observer.observe(node,{childList:true,subtree:true,attributes:true,characterData:true});
  }
  window.addEventListener('pagehide',close,{once:true,signal:lifetime.signal});
  window.addEventListener('i18n:change',event=>{ if (event.detail?.changed) close(); },{signal:lifetime.signal});
  // Without a signal the question goes on when the page changes or the window closes: something is kept, and nothing is drawn.
  async function query(action,params,signal) {
    if (signal && (!current() || signal.aborted)) throw new DOMException('','AbortError');
    const data=await api('/api/hyperlink/project',{method:'POST',signal,cache:'no-store',body:JSON.stringify({...(action==='modules'?{}:home.params()),...params,...(action==='library' && params.query?{titles:kindTitles()}:{}),action,sessionId})});
    if (signal && (!current() || signal.aborted)) throw new DOMException('','AbortError');
    if (data?.ok!==true) throw Object.assign(new Error(),{detail:data});
    if (!signal) return data;
    if (action==='inspect') recorded=data.receipt?.profile || '';
    home.heard(data,{...params,action});
    fitTabs();
    return data;
  }
  // Every wish to the agent ends in the message box. Nothing is sent before the person sends it.
  function draft(value) {
    if (!current()) return;
    const input=home.refusal()?null:thread.draft?.(value);
    if (!input) { message.textContent=home.refusal() || text('draftBusy'); return; }
    if (view==='brief') {
      dirty.delete(memory.mode);
      frame.unsaved=dirty.size>0;
      if (frame.unsaved) memory.mode=dirty.values().next().value;
    }
    close();
    input.focus();
    input.setSelectionRange(input.value.length,input.value.length);
  }

  const tabs=new Map(), totals=new Map(), offered=new Map();
  let view=history?'history':'library', shelf='motion', recorded='', learned=null, offset=0, filterRun=runId(run)?run:'', focusRun=history?filterRun:'';
  if (history) filterRun='';
  let activeRef='', seek='', activeTrack='', linked='', linkedSha='', linkedRange=null, focusPlan='', filters={}, entries=new Map(), joinList=null;
  const shell={
    sessionId, query, current, draft, openClip, openTrack, openPlans, openFile, openRun, record, showTab, refresh, newDetail, root, pinned:null, take:null, pickedFrame:null, memory, compareRef:piece?.compare && piece.ref,
    refusal:()=>home.refusal(), takeDragFrame:initialDrag(piece),
    say:value=>{ message.textContent=value; }, away:()=>home.away(), renaming:()=>({renames:!home.elsewhere(),say:shell.say,changed:row=>renew(row)}), entryOf:ref=>entries.get(ref), moduleOf:id=>offered.get(id) || {id,name:id},
    get filtered() { return !filterRun && !!(filters.favorite || filters.query); }
  };
  // The list after a work got another name or label.
  let renew=()=>{};
  hearKept(shell,lifetime.signal,message,()=>joinList?.());
  function showTab(key,planId='') {
    view=key; offset=0; filterRun=''; focusRun=''; activeRef=''; linked=''; linkedSha=''; linkedRange=null; focusPlan=planId;
    return refresh();
  }
  function openClip(ref,sha='',range=null) {
    shelf='motion'; linkedSha=sha; linkedRange=range; view='library'; offset=0; filterRun=refRun(ref); activeRef=ref; linked=ref;
    return refresh();
  }
  // Only the files of its job: the shelf opens on the newest 20 of all, and the wanted one may be older.
  function openFile(id,ref,job) { shelf=id; view='library'; offset=0; filterRun=job || ''; activeRef=seek=ref; linked=''; filters={}; return refresh(); }
  function openRun(id) { shelf='motion'; view='library'; offset=0; filterRun=id; activeRef=''; return refresh(); }
  function record(id) { view='history'; offset=0; filterRun=''; focusRun=id; return refresh(); }
  function openPlans(id) { return showTab('plans',id); }
  function openTrack(name) { activeTrack=name; return showTab('timeline'); }

  for (const key of ['library','timeline','history','brief','plans','studio']) {
    const tab=button(text(key),()=>showTab(key));
    tab.dataset.section=key;
    // Pointing at a page already fetches it.
    const early={brief:()=>panelOf('motion').then(p=>p.warm?.()),timeline:()=>import('./hyperlink-timeline.js'),plans:()=>import('./hyperlink-timeline.js'),studio:()=>panelOf('motion')}[key];
    if (early) tab.addEventListener('pointerenter',()=>early().catch(()=>{}),{once:true});
    toolbar.append(tab);
    tabs.set(key,tab);
  }
  // Reveal both sides when adjacent. If the pair is wider than the strip, give
  // priority to the active entry. The horizontal order stays unchanged.
  const compact=window.matchMedia('(max-width: 710px)');
  const reveal=entry=>revealEntry(entry,compact,stage);
  compact.addEventListener('change',()=>reveal(stage.querySelector('.hl-entry[aria-pressed="true"]')),{signal:lifetime.signal});
  const reload=button('',()=>refresh(),'mini hl-refresh');
  reload.title=t('common.refresh');
  reload.setAttribute('aria-label',reload.title);
  reload.append(icon('refresh',14),el('span','',reload.title));
  toolbar.append(reload);

  const pager=(total,step)=>projectPager(total,step,{offset:()=>offset,move:next=>{ if (view==='timeline') activeTrack=''; offset=next; refresh(); }});

  // ---- modules: which ones exist and which have results here --------------------------------------------------------
  // The components belong to the thread, the number of their works to the folder the window looks into. A failure is asked again.
  function learn() {
    if (learned) return learned;
    const mine=learned=(async()=>{
      const {signal}=lifetime, at=home.params().home, tell=(m,n)=>{ if (home.params().home===at) totals.set(m.id,n); }, data=await query('modules',{},signal);
      for (const m of rows(data.modules,32)) if (typeof m?.id==='string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(m.id)) offered.set(m.id,m);
      await Promise.all([...offered.values()].filter(m=>m.id!=='motion' && rows(m.halves,4).includes('files')).map(async m=>{
        if (!at && count(m.files)) { tell(m,m.files); return; }
        try { tell(m,(await query('library',{profile:m.id,limit:1},signal)).total); } catch { /* shown without results */ }
      }));
    })().catch(()=>{ if (learned===mine) learned=null; });
    return mine;
  }
  // Known only after the modules were asked. An installation without the motion component is an ordinary one.
  const noMotion=()=>offered.get('motion')?.available===false;
  function fitTabs() {
    home.paint();
    for (const [key,tab] of tabs) tab.hidden=view!==key && (home.hides(key) || noMotion() && ['brief','plans'].includes(key));
  }
  const motionMissing=()=>motionMissingBox(draft);
  // ---- one page -----------------------------------------------------------------------------------------------------
  async function refresh() {
    if (!current()) return;
    page?.abort();
    detail?.abort();
    clearTimeout(poll);
    page=new AbortController(); joinList=null;
    const {signal}=page;
    message.textContent=text('loading');
    for (const [key,b] of tabs) b.setAttribute('aria-pressed',String(view===key));
    const section=el('section','hl-content');
    section.setAttribute('aria-label',text(view));
    section.setAttribute('aria-busy','true');
    // Replacing a focused subtree otherwise drops keyboard focus onto body.
    const restoreSearch=stage.contains(document.activeElement) && document.activeElement.closest('.hl-search, .hl-empty');
    if (stage.contains(document.activeElement)) tabs.get(view)?.focus({preventScroll:true});
    stage.replaceChildren(section);
    try {
      if (view==='studio') {
        const motion=await panelOf('motion');
        const setup=el('div','hl-timeline hl-stack');
        section.append(setup);
        await learn();
        if (signal.aborted) return;
        // What is connected comes first. It is true whatever the motion component answers.
        moduleList(setup,offered);
        if (noMotion()) setup.append(motionMissing());
        else try { await motion.studio(setup,shell,signal); } catch (e) {
          if (signal.aborted || !offered.size) throw e;
          const failed=el('div','hl-stack');
          feedback(failed,e.detail || e);
          failed.append(button(text('retry'),()=>refresh()));
          setup.append(failed);
        }
        if (!signal.aborted) message.textContent=text('localOnly');
        return;
      }
      if (view==='brief') {
        await (await panelOf('motion')).brief(section,shell,signal);
        if (!signal.aborted) message.textContent=text('briefFooter');
        return;
      }
      if (view==='timeline' || view==='plans') {
        const {renderTimeline,renderPlans}=await import('./hyperlink-timeline.js');
        if (signal.aborted) return;
        await (view==='timeline'?renderTimeline:renderPlans)(section,{
          sessionId, query, signal, activeTrack, offset, draft, pager, pickedFrame:shell.pickedFrame, openTrack, current, openClip, focusPlan, openPlans,
          hasBeats:!!shell.memory.beats,
          openBeats:async(plan,track)=>{
            if (signal.aborted || !current()) return;
            await (await panelOf('motion')).beats(plan,track,shell.memory);
            if (signal.aborted || !current()) return;
            await showTab('brief');
            stage.querySelector('.hl-sequence [name=preset]')?.focus({preventScroll:true});
          },
          rememberTrack:name=>{ activeTrack=name; }, history:record, openLibrary:()=>showTab('library')
        });
        if (!signal.aborted) message.textContent=text('cached');
        return;
      }
      await showList(section,signal,restoreSearch);
    } catch (e) {
      if (signal.aborted || !current()) return;
      message.textContent='';
      if (section.contains(document.activeElement)) tabs.get(view)?.focus({preventScroll:true});
      feedback(section,e.detail || e);
      section.append(button(text('retry'),()=>refresh()));
    } finally {
      section.removeAttribute('aria-busy');
    }
  }

  // Works that are not here yet: still being made, or made and not checked. Their records tell how far they are.
  const unfinishedOf=data=>count(data?.unfinished?.running) && count(data.unfinished.waiting) && data.unfinished.running+data.unfinished.waiting+(positive(data.unfinished.unasked)?data.unfinished.unasked:0)?data.unfinished:null;
  function empty(section,search,data) {
    const box=el('div','hl-empty'), missing=noMotion() && view==='library' && shelf==='motion' && !filterRun;
    const still=view==='library' && !Object.keys(filters).length && unfinishedOf(data);
    if (still) {
      const go=button(t('hl.unfinished.open'),()=>filterRun?record(filterRun):showTab('history'),'primary');
      go.dataset.go='history';
      box.dataset.unfinished=still.running+'/'+still.waiting;
      box.append(heading(['running','waiting','unasked'].filter(k=>still[k]).map(k=>tCount('hl.unfinished.'+k,still[k])).join(' · ')),note(t('hl.unfinished.help')),go);
    } else if (missing) box.append(motionMissing());
    else if (view==='library' && !filterRun && Object.keys(filters).length) {
      for (const b of section.querySelectorAll('.hl-search [data-clear]')) b.hidden=true;
      emptySearch(box,filters,search);
    } else {
      const actions=el('div','hl-tools'), motion=view!=='library' || shelf==='motion';
      if (!filterRun && view==='library' && motion && !home.only()) {
        const plan=button(text('planFirst'),()=>{ shell.memory.mode='single'; showTab('brief'); },'primary');
        plan.dataset.go='brief';
        actions.append(plan);
      }
      if (motion && !home.only()) actions.append(button(text('checkSetup'),()=>draft(text('setupDraft'))),button(text('scanJobs'),()=>showTab('studio')));
      box.append(heading(text(filterRun?'missing':view==='history'?'emptyHistory':motion?'emptyLibrary':'emptyShelf')),note(text(motion?'emptyHelp':'emptyShelfHelp')),actions);
    }
    section.append(box);
  }

  const recordEntry=row=>recordEntryFor(row,offered);

  async function showList(section,signal,restoreSearch) {
    const library=view==='library', id=shelf, panel=library?await panelOf(id):null, motion=library && id==='motion';
    if (signal.aborted) return;
    const search=next=>{
      if (!current() || signal.aborted) return;
      filters=next;
      showTab('library');
    };
    const bar=el('div','ms-group hl-shelves');
    bar.setAttribute('role','group'); bar.setAttribute('aria-label',text('module.shelf'));
    bar.hidden=true;
    const above=el('div','hl-above');
    if (library) { above.append(bar); section.append(above); }
    const resultCount=library?panel.search(above,filters,search,filterRun):null;
    let editing=false;
    above.addEventListener('input',()=>{ editing=true; },{once:true});
    if (restoreSearch) section.querySelector('input[type="search"]')?.focus({preventScroll:true});
    const wish={...(motion?{}:{profile:id}),offset,limit,...(filterRun?{run:filterRun}:filters)};
    let data=library?await query('library',{...wish,series:true},signal):await query('list',{offset},signal);
    const series=data.series;
    if (library && !motion && seek && filterRun) { const at=await pageWith(seek,data,limit,from=>query('library',{profile:id,offset:from,limit,run:filterRun},signal)); if (signal.aborted) return; ({data,offset}=at); seek=''; }
    if (motion && linked && !rows(data.items,limit).some(r=>r?.ref===linked && panel.valid(r))) {
      // A reference on a later page or one no longer available must never
      // silently open a different take from the same batch.
      if (data.total>limit) data=await query('library',{query:linked,run:filterRun,limit},signal);
      const items=rows(data.items,limit).filter(r=>r?.ref===linked && panel.valid(r));
      data={...data,items,total:items.length};
    }
    if (signal.aborted || !current()) return;
    // Without the motion component the server answers with everything else that was made here. That is not a motion.
    const elsewhere=motion && rows(data.items,limit).some(r=>typeof r?.profile==='string' && r.profile!=='motion');
    const total=count(data.total) && !elsewhere?data.total:0;
    if (motion && linked && linkedSha && !rows(data.items,limit).some(r=>r?.ref===linked && r.sha256===linkedSha && panel.valid(r) &&
        (!linkedRange || linkedRange.frames===r.frames && (linkedRange.fps===undefined || linkedRange.fps===r.fps) &&
          (linkedRange.candidate===undefined || linkedRange.candidate===r.candidate)))) throw stale();
    if (offset && offset>=total) { offset=0; return refresh(); }
    if (library && !filterRun && !Object.keys(filters).length) totals.set(id,total);
    // The other modules are looked up after the first page is on screen.
    const first=!learned, chooseShelf=next=>{ shelf=next; filters={}; shell.pinned=null; showTab('library'); };
    learn().then(()=>{
      if (signal.aborted || !current()) return;
      fitTabs();
      if (library) shelves(bar,offered,shelf,totals,noMotion,chooseShelf);
      if (editing) return;
      // Nothing moves yet, but another module has results: show those instead of an empty shelf.
      const other=first && motion && !list.length && !filterRun && !Object.keys(filters).length && [...totals].find(([k,n])=>k!=='motion' && positive(n));
      if (other) { shelf=other[0]; refresh(); }
      else if (first && motion && !list.length && noMotion()) refresh();
    });
    message.textContent=text('cached')+(positive(data.unreadable)?' · '+text('unreadable',{n:data.unreadable}):'');
    const list=rows(data.items,limit).filter(row=>library?panel.valid(row):runId(row?.run));
    resultCount?.(total);
    const asked={...(motion?{}:{profile:id}),...(filterRun?{run:filterRun}:{})};
    let making;
    if (library && !Object.keys(filters).length) {
      const still=unfinishedOf(data), awaitFirst=!list.length && (still?.running || still?.waiting)?()=>{ if (editing) return false; refresh(); }:null;
      making=mountMaking(section,data,{query,signal,current,draft,record:run=>run?record(run):showTab('history'),openRun,openFile,params:asked,
        putAway:!home.elsewhere(),able:()=>!home.only() && !(motion && noMotion()),watch:!!(list.length || awaitFirst),awaitFirst});
    }
    if (!list.length && !(view==='history' && focusRun)) {
      empty(section,search,data);
      return;
    }
    if (library && Array.isArray(series) && series.length) {
      const {mountCollection}=await import('./hyperlink-collection.js');
      if (signal.aborted) return;
      const range=linkedRange; linkedRange=null; linked='';
      return mountCollection(section,{series,panel,shell,signal,end:lifetime.signal,above,making,data,list,id,range,active:activeRef || (filterRun?panel.preferred(list)?.ref:''),activate:ref=>{ activeRef=ref; },
        onKept:fn=>{ if (motion) joinList=fn; },
        wish,filtered:!!(filterRun || Object.keys(filters).length),onlyRun:!!filterRun,search,resultCount,worksCount:n=>{ totals.set(id,n); shelves(bar,offered,shelf,totals,noMotion,chooseShelf); }});
    }
    const split=el('div','hl-split'), rail=el('div','hl-rail'), sidebar=el('div','hl-list'), pane=el('div','hl-pane');
    rail.append(sidebar);
    split.append(rail,pane);
    section.append(split);
    if (total>limit) rail.append(pager(total,limit));
    entries=new Map();
    renew=library?renewal({list,sessionId,entryOf:row=>entries.get(row.ref),words:row=>wordsOf(row,panel),ask:()=>query('library',wish,signal)}):()=>{};
    let latest=list, following='', watching=false;
    const selectItem=(row,key)=>{
      if (!current() || signal.aborted) return;
      markSelection(entries,key,library,shell.pinned);
      reveal(entries.get(key));
      const child=newDetail();
      pane.replaceChildren();
      pane.scrollTop=0;
      if (!library) { focusRun=''; readRecord(key,child); return; }
      if (motion) shell.take=row;
      activeRef=key;
      linked='';
      const choose=ref=>{
        if (!current() || signal.aborted) return;
        if (!entries.has(ref)) { if (motion) openClip(ref); else openFile(id,ref,refRun(ref)); return; }
        entries.get(ref).click();
        pane.querySelector('[data-download]:enabled, [data-copy=ref]')?.focus({preventScroll:true});
      };
      const range=linkedRange; linkedRange=null;
      panel.show(pane,row,shell,{signal:child,editAllowed:data.editAllowed===true,choose,range});
    };
    const enter=row=>{
      const key=library?row.ref:row.run, entry=button('',()=>selectItem(row,key),'hl-entry');
      if (library) dressWork(entry,row,panel); else entry.append(...recordEntry(row));
      entries.set(key,entry);
      return entry;
    };
    for (const row of list) sidebar.append(enter(row));
    const pictures=items=>fillPictures(items,{thumbOf:row=>entries.get(row.ref)?.querySelector('.hl-thumb'),panel,sessionId,query,signal,current,end:lifetime.signal});
    if (motion) joinList=async()=>{
      const data=await query('library',wish,signal), fresh=rows(data.items,limit).filter(row=>panel.valid(row) && !entries.has(row.ref));
      if (signal.aborted || !current()) return;
      list.unshift(...fresh);
      sidebar.prepend(...fresh.map(enter));
      if (count(data.total)) {
        resultCount?.(data.total);
        if (!filterRun && !Object.keys(filters).length) { totals.set(id,data.total); shelves(bar,offered,shelf,totals,noMotion,chooseShelf); }
      }
      void pictures(fresh);
    };
    walkEntries(sidebar);
    const initial=library?activeRef:focusRun;
    if (!library && initial && !entries.has(initial)) selectItem(null,initial);
    else (entries.get(initial) || library && entries.get(panel.preferred(list)?.ref) || entries.values().next().value)?.click();
    // The window opens on its close button. The opened result is the better place to go on from.
    const close=root.querySelector('.modal-head button');
    if (document.activeElement===close) sidebar.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    if (!library) watch();
    else pictures(list);

    async function readRecord(run,child) {
      following='';
      const row=latest.find(r=>r.run===run), receipt=await showRecord(pane,run,child,row,{query,current,shell,draft,refresh});
      if (!receipt || child.aborted) return;
      if (!row) entries.get(run)?.replaceChildren(...recordEntry(receipt));
      if (needsCheck(receipt)) { following=run; watch(); }
    }
    // Only list asks the component for finished results, even for a run outside this page.
    function waiting() { return following || latest.some(needsCheck); }
    function watch() {
      if (watching || signal.aborted || !waiting()) return;
      watching=true;
      poll=setTimeout(async()=>{
        if (signal.aborted || !current()) return;
        try {
          if (document.hidden || !waiting()) return;
          const data=await query('list',{offset},signal), previous=latest;
          latest=rows(data.items,limit).filter(r=>entries.has(r?.run));
          for (const row of latest) {
            const old=previous.find(r=>r.run===row.run), entry=entries.get(row.run);
            if (JSON.stringify(old)===JSON.stringify(row)) continue;
            entry.replaceChildren(...recordEntry(row));
            if (entry.getAttribute('aria-pressed')==='true') readRecord(row.run,newDetail());
          }
          if (following && !latest.some(r=>r.run===following && needsCheck(r))) readRecord(following,newDetail());
        } catch { /* try again while the page is open */ }
        finally { watching=false; watch(); }
      },4000);
    }
  }

  const needsCheck=row=>row.awaitingVerification || general.isPending(row);
  // Opened for one work: where it lies comes first, then the list around it.
  const wanted=filterRun || focusRun;
  (wanted?query('inspect',{run:wanted},lifetime.signal).catch(()=>{}):Promise.resolve()).then(initialView(shell,filterRun,piece));
}
