// The works of a turn: what a component made for a thread (motion, voice, video), one row each. The same rows stand in
// the card at the end of a turn, in the delivery card and in the steward's column. The files lie in the folder of the
// component, so a row opens the window of the thread that made them. The summary of a turn holds no path and no words of a
// user (02), and it only knows how things stood when the turn ended. So a list that comes into view asks once how its works
// are called now, how they stand and for their small pictures.
import { hasTranslation, t, tCount } from './i18n.js';
import { api } from './net.js';
import { workNote, workTitle } from './work-names.js';
import { againDraft, canRepeat, causeText } from './work-causes.js';
import { coverOf, coverRequest, heardCover } from './work-covers.js';

const states=['done','partial','running','failed','invalid','cancelled','unknown'];
const lists=new WeakMap();
// The page has loaded the opener long before a row is on screen. It is fetched by name only so that this file, and what
// uses it, can also be read outside a page.
const opener=()=>import('./hyperlink-open.js');
// Opens the window of a thread: {thread:{id,cwd,draft}, run?, history?}.
export const openWorks=options=>opener().then(m=>m.openHyperLinkProject(options));
export function warmWorks(entry) {
  const early=()=>{ opener().then(m=>m.prefetchHyperLink()).catch(()=>{}); };
  for (const name of ['pointerenter','focus']) entry?.addEventListener(name,early,{once:true});
}

export const validWork=work=>/^[a-f0-9]{32}$/.test(String(work?.run || '')) && /^[a-z0-9][a-z0-9_.-]{0,47}$/.test(String(work.component || '')) && states.includes(work.state);
// The newest account of every work in these messages, the last turn first. A job that a later turn finished is finished.
export function worksOf(messages) {
  const works=new Map();
  for (const message of [...(Array.isArray(messages)?messages:[])].reverse()) {
    if (message?.role!=='assistant' || message.meta?.imported) continue;
    for (const work of Array.isArray(message.turnSummary?.works)?message.turnSummary.works:[]) if (validWork(work) && !works.has(work.run)) works.set(work.run,work);
  }
  return [...works.values()];
}
// "Motion · Compose". A component that does not ship with the workbench goes by its id, its tool names are no words for a user.
export function workName(work) {
  const module='hl.module.'+work.component, kind='hl.'+work.title;
  const name=hasTranslation(module)?t(module):work.component.replace(/[_.-]+/g,' ');
  return work.title && hasTranslation(kind)?name+' · '+t(kind):name;
}
// `now`: the state was read a moment ago. A summary only knows how things stood when its turn ended.
export function workState(work,now=false) {
  return [t('works.state.'+(work.state==='running' && !now?'then':work.state)),
    work.files>1?tCount('works.files',work.files):'',work.state!=='running' && ['pass','fail'].includes(work.verdict)?t('works.verdict.'+work.verdict):''].filter(Boolean).join(' · ');
}
// What the workbench said about a work the last time, for a list that is drawn anew. Newer than a summary, older than now.
const lately=new Map(), renamed=new Map(), fresh=15000, keyOf=(sessionId,run)=>sessionId+'/'+run;
// A delivery outranks conflicting lookups started before it, even if they finish later.
let sequence=0;
function cached(sessionId,work,delivered) {
  const live=lately.get(keyOf(sessionId,work.run));
  if (delivered && live && live.state!==work.state && (live.checked<delivered || live.state==='running')) return;
  return live;
}
function remember(sessionId,live,checked) {
  const key=keyOf(sessionId,live.run);
  if (lately.get(key)?.checked>checked) return;
  // A lookup may still bring a newer status even if its name is out of date.
  const name=live.main && renamed.get(keyOf(sessionId,live.main.ref));
  if (name?.changed>checked) live={...live,work:name.work};
  lately.delete(key);
  lately.set(key,{...live,checked,heard:Date.now()});
  if (lately.size>400) lately.delete(lately.keys().next().value);
}
// The picture of a finished work: the kept one, a picture itself, or a motion that is drawn here for the first time.
async function pictureOf(live,sessionId,signal) {
  const main=live.main;
  if (!main) return '';
  if (main.kind==='image') return import('./hyperlink-cards.js').then(m=>m.panel.picture(main,sessionId,signal));
  if (live.profile!=='motion') return '';
  const kept=coverOf(main);
  if (kept?.exact || live.limited) return kept?.image || '';
  const [{takePicture,restPictures},data]=await Promise.all([import('./hyperlink-look.js'),api('/api/hyperlink/project',{method:'POST',cache:'no-store',signal,body:JSON.stringify({sessionId,action:'library',run:live.run,limit:1})})]);
  const item=(data?.items||[]).find(row=>row?.sha256===main.sha256);
  try { return item?await takePicture(item,sessionId,signal):kept?.image || ''; } finally { restPictures(); }
}
function picture(row,url) {
  const thumb=row.querySelector('.turn-work-thumb');
  if (!thumb || !url) return;
  const image=thumb.ownerDocument.createElement('img');
  image.alt='';
  image.src=url;
  thumb.replaceChildren(image);
  thumb.dataset.drawn='true';
}
const kindOf=(work,live)=>live?.main?.kind || (work.component==='motion'?'motion':'file');
// Only a short recording on screen gets a player. The ordinary Open button stays available.
async function listenHere(row,live,sessionId,thread) {
  const [{shortSound,audioPlayer},{artifactBlob}]=await Promise.all([import('./hyperlink-cards.js'),import('./hyperlink-files.js')]);
  const main=live.main;
  if (!shortSound(main) || !row.isConnected || !row.closest('.messages .turn-summary')) return;
  let life;
  const watch=new IntersectionObserver(async entries=>{
    if (!row.isConnected || thread()?.id!==sessionId) { life?.abort(); watch.disconnect(); return; }
    if (!entries.at(-1).isIntersecting) { life?.abort(); life=null; return; }
    if (life) return;
    life=new AbortController();
    const {signal}=life;
    try {
      const blob=await artifactBlob(sessionId,main,AbortSignal.any([signal,AbortSignal.timeout(10000)]),'audio');
      if (signal.aborted || !row.isConnected || thread()?.id!==sessionId) return;
      const {node}=audioPlayer(blob,{...main,work:live.work},signal);
      signal.addEventListener('abort',()=>node.remove(),{once:true});
      row.prepend(node);
    } catch { if (!signal.aborted) watch.disconnect(); }
  });
  watch.observe(row);
}
function paint(list) {
  const {works,thread,delivered}=lists.get(list), document_=list.ownerDocument, make=(tag,cls,text)=>{ const node=document_.createElement(tag); node.className=cls; node.textContent=text; return node; };
  const sessionId=thread()?.id;
  list.setAttribute('aria-label',t('works.title'));
  list.replaceChildren(...works.map(work=>{
    const live=cached(sessionId,work,delivered), shown=live?{...work,state:states.includes(live.state)?live.state:work.state,...(live.quality_gate?{verdict:live.quality_gate}:{})}:work;
    const row=make('li','turn-work',''), name=workTitle(live?.work) || workName(work), open=make('button','turn-work-open',t('works.open')), thumb=make('span','turn-work-thumb',''), words=make('span','turn-work-words','');
    const next=document_.documentElement.dataset.look==='next' && !!thread()?.draft;
    row.dataset.run=work.run;
    row.dataset.state=shown.state;
    if (shown.verdict==='fail') row.dataset.verdict='fail';
    thumb.dataset.kind=kindOf(work,live);
    thumb.setAttribute('aria-hidden','true');
    open.type='button';
    open.setAttribute('aria-label',t('works.openNamed',{name}));
    open.setAttribute('aria-haspopup','dialog');
    // A motion opens in the works. Everything else, and a job without a result yet, opens its record, which shows the files too.
    open.onclick=()=>openWorks({run:work.run,history:work.component!=='motion' || !(live?.main || work.main),thread:thread()});
    warmWorks(open);
    words.append(make('span','turn-work-name',name));
    // What the person said stands above the card. Only the difference is news here.
    const note=workNote(live?.work,()=>'');
    if (note) words.append(make('span','turn-work-note',note));
    words.append(make('span','turn-work-state',['failed','unknown','invalid'].includes(shown.state) && live?causeText(live):workState(shown,!!delivered || !!live)));
    row.append(thumb,words);
    if (next && live?.main?.kind==='audio' && !live.limited) void listenHere(row,live,sessionId,thread).catch(()=>{});
    if (next && live?.state==='running' && live.progress>0 && live.progress<=1)
      words.lastElementChild.textContent=t('hl.making.working_of',{part:Math.round(live.progress*100)+'%'});
    if (next && live?.canStop && live.state==='running') {
      const stop=make('button','turn-work-open',t('look.work.stop'));
      stop.type='button';
      stop.setAttribute('aria-label',t('look.work.askStop',{name}));
      stop.onclick=()=>thread()?.draft?.(t('look.work.stopDraft',{name,job:live.jobId}))?.focus();
      row.append(stop);
    }
    if (live && canRepeat(live) && !live.limited && thread()?.draft) {
      const again=make('button','turn-work-open turn-work-again',t('hl.making.again'));
      again.type='button';
      again.setAttribute('aria-label',t('hl.making.again_named',{name}));
      again.onclick=()=>{ const field=thread()?.draft?.(againDraft(live,name)); field?.focus?.(); };
      row.append(again);
    }
    row.append(open);
    if (live?.main) picture(row,coverOf(live.main)?.image);
    return row;
  }));
}
// Asks once, when the list can be seen. A card far up in a long conversation costs nothing.
function whenSeen(list,work) {
  if (typeof IntersectionObserver!=='function') { setTimeout(work,0); return; }
  const watch=new IntersectionObserver(entries=>{ if (entries.some(entry=>entry.isIntersecting)) { watch.disconnect(); void work(); } },{rootMargin:'200px'});
  watch.observe(list);
}
async function refresh(list) {
  const {works,thread,delivered}=lists.get(list), sessionId=thread()?.id;
  // A conversation is drawn anew now and then. What was heard a moment ago stands there already.
  if (!sessionId || !list.isConnected || works.every(work=>cached(sessionId,work,delivered)?.heard>Date.now()-fresh)) return;
  const checked=++sequence;
  const data=await api('/api/hyperlink/project',{method:'POST',cache:'no-store',body:JSON.stringify({sessionId,action:'works',runs:works.map(work=>work.run),...coverRequest()})}).catch(()=>null);
  const lives=(Array.isArray(data?.works)?data.works:[]).filter(live=>works.some(work=>work.run===live?.run));
  if (!lives.length || !list.isConnected || thread()?.id!==sessionId) return;
  for (const live of lives) { remember(sessionId,live,checked); if (live.main) heardCover(live.main,live.cover); }
  // Drawn anew only where nobody is at work in it. The focus stays on its row.
  const at=list.contains(document.activeElement)?document.activeElement.closest('.turn-work')?.dataset.run:'';
  paint(list);
  if (at) list.querySelector(`[data-run="${at}"] .turn-work-open:not(.turn-work-again)`)?.focus({preventScroll:true});
  const life=new AbortController();
  for (const live of lives) {
    if (!list.isConnected) { life.abort(); return; }
    if (live.main && !coverOf(live.main)?.exact) try { picture(list.querySelector(`[data-run="${live.run}"]`),await pictureOf(live,sessionId,life.signal)); } catch { /* it keeps its sign */ }
  }
}
// `thread` gives the thread at the moment of the click: {id, cwd, draft} (js/hyperlink-open.js).
export function worksList(works,{thread,now=false,limit=12}={}) {
  const rows=(Array.isArray(works)?works:[]).filter(validWork).slice(0,limit);
  if (!rows.length || typeof thread!=='function') return null;
  const list=document.createElement('ul');
  list.className='turn-works';
  lists.set(list,{works:rows,thread,delivered:now?++sequence:0});
  paint(list);
  whenSeen(list,()=>refresh(list));
  return list;
}
const redraw=run=>{ for (const list of document.querySelectorAll('.turn-works')) if (lists.has(list) && (!run || lists.get(list).works.some(work=>work.run===run))) paint(list); };
try {
  globalThis.addEventListener('i18n:change',event=>{ if (event.detail?.changed) redraw(); });
  globalThis.addEventListener('ruyi:work-named',event=>{
    const {run,ref,work,sessionId}=event.detail||{}, live=lately.get(keyOf(sessionId,run));
    if (!sessionId || !ref) return;
    const key=keyOf(sessionId,ref);
    renamed.delete(key);
    renamed.set(key,{work,changed:++sequence});
    if (renamed.size>400) renamed.delete(renamed.keys().next().value);
    if (!live || live.main?.ref!==ref) return;
    live.work=work;
    redraw(run);
  });
}
catch { /* read without a page */ }
