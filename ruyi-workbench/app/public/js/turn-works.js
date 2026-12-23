// The works of a turn: what a component made for a thread (motion, voice, video), one row each. The same rows stand in
// the card at the end of a turn, in the delivery card and in the steward's column. The files lie in the folder of the
// component, so a row opens the window of the thread that made them. The server sends no path and no words of a user (02).
import { hasTranslation, t, tCount } from './i18n.js';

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
function paint(list) {
  const {works,thread,now}=lists.get(list), document_=list.ownerDocument, make=(tag,cls,text)=>{ const node=document_.createElement(tag); node.className=cls; node.textContent=text; return node; };
  list.setAttribute('aria-label',t('works.title'));
  list.replaceChildren(...works.map(work=>{
    const row=make('li','turn-work',''), name=workName(work), open=make('button','turn-work-open',t('works.open'));
    row.dataset.run=work.run;
    row.dataset.state=work.state;
    if (work.verdict==='fail') row.dataset.verdict='fail';
    open.type='button';
    open.setAttribute('aria-label',t('works.openNamed',{name}));
    open.setAttribute('aria-haspopup','dialog');
    // A motion opens in the works. Everything else, and a job without a result yet, opens its record, which shows the files too.
    open.onclick=()=>openWorks({run:work.run,history:work.component!=='motion' || !work.main,thread:thread()});
    warmWorks(open);
    row.append(make('span','turn-work-name',name),make('span','turn-work-state',workState(work,now)),open);
    return row;
  }));
}
// `thread` gives the thread at the moment of the click: {id, cwd, draft} (js/hyperlink-open.js).
export function worksList(works,{thread,now=false,limit=12}={}) {
  const rows=(Array.isArray(works)?works:[]).filter(validWork).slice(0,limit);
  if (!rows.length || typeof thread!=='function') return null;
  const list=document.createElement('ul');
  list.className='turn-works';
  lists.set(list,{works:rows,thread,now});
  paint(list);
  return list;
}
try { globalThis.addEventListener('i18n:change',event=>{ if (event.detail?.changed) for (const list of document.querySelectorAll('.turn-works')) if (lists.has(list)) paint(list); }); }
catch { /* read without a page */ }
