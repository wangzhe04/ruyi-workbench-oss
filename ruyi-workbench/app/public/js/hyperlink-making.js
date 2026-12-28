// Above the works: what is still being made, by name and with how far it is, and what did not work out, each in one line
// with the reason. The server says both with the library (src/04jub). While something is being made this block asks again
// every few seconds, and only itself changes: the work that is open stays as it is.
import { el } from './util.js';
import { t, tCount } from './i18n.js';
import { count, rows, runId } from './hyperlink-core.js';
import { button, opName } from './hyperlink-controls.js';
import { stateLine } from './hyperlink-cards.js';
import { workTitle } from './work-names.js';
import { againDraft, canRepeat, causeText, whyDraft } from './work-causes.js';

export const nameOf=row=>workTitle(row.work) || opName(row);
const sign=kind=>{ const s=el('span','hl-sign'); s.dataset.sign=kind; s.setAttribute('aria-hidden','true'); return s; };
export function howFar(row) {
  if (row.kind==='waiting') return t('hl.making.waiting');
  if (row.kind==='unasked') return t('hl.making.unasked');
  if (row.queue || row.state==='cancelling') return stateLine(row);
  return Number.isFinite(row.progress) && row.progress>0 && row.progress<=1?t('hl.making.working_of',{part:Math.round(row.progress*100)+'%'}):t('hl.making.working');
}
//   data      the answer of the library
//   ctx       query, signal, current, draft, record(run), openRun(run), openFile(profile,ref,run), params,
//             able() whether this thread could make something now, awaitFirst() to refresh an empty shelf
export function mountMaking(host,data,ctx) {
  const {query,signal,current,draft}=ctx, box=el('section','hl-making');
  let making=rows(data.making,16).filter(row=>runId(row?.run)), failed=rows(data.failed,8).filter(row=>runId(row?.run)), more=count(data.failedMore)?data.failedMore:0, ready=[];
  if (!making.length && !failed.length && !ctx.awaitFirst) return null;
  box.setAttribute('aria-label',t('hl.making.title'));
  const lines=el('div','hl-making-lines'), toggle=button('',()=>{
    toggle.setAttribute('aria-expanded',String(toggle.getAttribute('aria-expanded')!=='true'));
  },'mini hl-making-toggle');
  toggle.setAttribute('aria-expanded','false');
  box.append(toggle,lines);
  const dismissed=new Set();
  function lineOf(row,done) {
    const line=el('div','hl-making-one'), name=nameOf(row);
    line.dataset.run=row.run;
    line.append(sign(done?'done':'run'),el('strong','',name));
    const state=el('span','hl-sub',done?t(row.state==='partial'?'works.state.partial':'hl.making.ready'):howFar(row));
    state.setAttribute('role','status');
    const open=()=>typeof row.profile==='string' && row.profile!=='motion'?ctx.openFile(row.profile,row.ref || row.main?.ref,row.run):ctx.openRun(row.run);
    const go=done?button(t('hl.making.look'),open):button(t('hl.making.record'),()=>ctx.record(row.run),'mini hl-word');
    line.append(state,go);
    return line;
  }
  function failure(row) {
    const one=el('span','hl-failed-one'), name=nameOf(row), repeat=canRepeat(row) && ctx.able(), ask=button(t(repeat?'hl.making.again':'hl.making.why'),()=>draft((repeat?againDraft:whyDraft)(row,name)),'mini hl-word');
    one.dataset.run=row.run;
    ask.dataset.draft=repeat?'again':'why';
    ask.setAttribute('aria-label',t(repeat?'hl.making.again_named':'hl.making.why_named',{name}));
    one.append(el('strong','',name),' ',el('span','',causeText(row)));
    if (repeat || ctx.able()) one.append(ask);
    if (ctx.putAway) {
      const away=button('×',async()=>{
        away.disabled=true;
        try {
          await query('select',{track:'library',run:row.run,putAway:true});
          dismissed.add(row.run);
          failed=failed.filter(f=>f.run!==row.run);
          if (!signal.aborted && current()) paint();
        } catch { away.disabled=false; }
      },'mini hl-word hl-seen');
      away.setAttribute('aria-label',t('hl.making.seen',{name}));
      away.title=away.getAttribute('aria-label');
      one.append(away);
    }
    return one;
  }
  function paint() {
    const focused=box.contains(document.activeElement)?document.activeElement.closest('[data-run]')?.dataset.run:'';
    const counts={running:making.length,failed:failed.length+more,finished:ready.length};
    toggle.textContent=Object.entries(counts).filter(([,n])=>n).map(([key,n])=>tCount('hl.making.'+key,n)).join(' · ');
    lines.replaceChildren(...ready.map(row=>lineOf(row,true)),...making.map(row=>lineOf(row,false)));
    if (counts.failed) {
      const line=el('div','hl-failed'), most=3, left=more+Math.max(0,failed.length-most);
      line.append(sign('fail'),el('span','hl-sub',tCount('hl.making.failed',failed.length+more)),...failed.slice(0,most).map(failure));
      if (left) line.append(button(tCount('hl.making.failedMore',left),()=>ctx.record(''),'mini hl-word'));
      lines.append(line);
    }
    box.hidden=!lines.childElementCount;
    box.dispatchEvent(new CustomEvent('hl-progress',{detail:{making,ready}}));
    if (focused) box.querySelector(`[data-run="${focused}"] button`)?.focus({preventScroll:true});
  }
  paint();
  host.append(box);
  let timer;
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
  function again() {
    if ((!making.length && !ctx.awaitFirst) || ctx.watch===false || signal.aborted) return;
    timer=setTimeout(async()=>{
      if (signal.aborted || !current()) return;
      if (document.hidden) { again(); return; }
      try {
        const now=await query('library',{...ctx.params,limit:1},signal), next=rows(now.making,16).filter(row=>runId(row?.run)), broken=rows(now.failed,8).filter(row=>runId(row?.run));
        if (signal.aborted || !current()) return;
        if (ctx.awaitFirst && (now.total>0 || JSON.stringify(now.unfinished)!==JSON.stringify(data.unfinished)) && ctx.awaitFirst()!==false) return;   // false: somebody is typing, look again later
        const over=making.filter(row=>!next.some(n=>n.run===row.run) && !broken.some(f=>f.run===row.run));
        // A job can also disappear after a stop or when the list is full.
        const made=new Map(rows(now.items,1).map(item=>[item.run,item]));
        const missing=over.map(row=>row.run).filter(run=>!made.has(run));
        while (missing.length) {
          const answer=await query('works',{runs:missing.splice(0,12)},signal);
          for (const row of rows(answer.works,12)) if (row.main) made.set(row.run,row);
        }
        if (signal.aborted || !current()) return;
        const before=JSON.stringify([making,failed,more]);
        ready.push(...over.filter(row=>made.has(row.run)).map(row=>made.get(row.run)));
        making=next; failed=broken.filter(row=>!dismissed.has(row.run)); more=count(now.failedMore)?now.failedMore:0;
        if (before!==JSON.stringify([making,failed,more])) paint();
      } catch { /* keep following after a missed answer */ }
      again();
    },4000);
  }
  again();
  return box;
}
