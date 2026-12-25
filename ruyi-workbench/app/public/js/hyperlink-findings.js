// The conclusions of a finished job, in the words of the component that measured it: one quiet line for each, the most
// important first. Works for every component. Nothing is judged here, and a sentence of a component is plain text.
import { el } from './util.js';
import { count, positive, rows, plain, refRun } from './hyperlink-core.js';
import { text, note, button } from './hyperlink-controls.js';

const grades=['failed','inconclusive','measured','passed'];
const span=f=>Array.isArray(f.frames) && f.frames.length===2 && f.frames.every(count) && f.frames[0]<=f.frames[1]?f.frames:null;
// What breaks no limit and will still be seen comes before the bare numbers.
const weight=f=>f.status==='measured'?f.args?.level==='warning'?2:3:f.status==='passed'?4:grades.indexOf(f.status);

// The list of a job or of one of its files, or null for an answer without one. `older` is what the workbench found in the
// checks by itself, as {code,status,text}. What the component left out of its own list is added, so nothing gets lost.
export function conclusions(row,older=[]) {
  const said=rows(row?.findings,64).filter(f=>typeof f?.code==='string' && grades.includes(f.status) && plain(f.text,300));
  if (!said.length) return null;
  const open=said.filter(f=>['failed','inconclusive'].includes(f.status)), lines=[...older.filter(o=>!open.some(f=>f.code===o.code)),...said];
  const score=said.find(f=>f.code==='score' && f.status==='measured' && Number.isFinite(f.value));
  const sorted=lines.filter(f=>f!==score).map((f,i)=>[f,i]).sort(([a,i],[b,j])=>weight(a)-weight(b) || i-j).map(([f])=>f);
  const number=status=>sorted.filter(f=>f.status===status).length;
  return {lines:score?[...sorted,score]:sorted,shown:sorted,score,failed:number('failed'),open:number('inconclusive'),left:positive(row.findingsLeft)?row.findingsLeft:0};
}
export function summary(list) {
  const {score}=list, rules=score?.args?.rules;
  return [list.failed?text('findings.failed',{n:list.failed}):'',list.open?text('findings.open',{n:list.open}):'',
    score?text(Number.isFinite(rules)?'findings.scoreRules':'findings.score',{n:score.value,rules}):''].filter(Boolean).join(' · ') || text('findings.fine');
}
const seconds=ms=>(ms/1000).toFixed(2)+' s';
// `timed`: the frames of this file are milliseconds.
function place(f,timed) {
  const at=span(f);
  if (!at) return '';
  if (timed) return seconds(at[0])+(at[1]>at[0]?'–'+seconds(at[1]):'');
  return at[0]===at[1]?text('findings.frame',{frame:at[0]}):text('findings.frames',{start:at[0],end:at[1]});
}
// Draws the list. `jump(first,last,at)` shows a place, `draft` and `ref` offer to have it changed: only words for the
// message box, no job starts. `most` lines are on the page at once, the rest waits behind one button.
export function mountFindings(host,list,{jump,draft,ref,timed=false,most=6,label=''}={}) {
  const box=el('section','hl-findings'), head=note([label,summary(list)].filter(Boolean).join(' · ')), items=el('ul');
  box.dataset.failed=String(list.failed);
  box.append(head,items);
  const add=f=>{
    const line=el('li'), sign=el('span','hl-finding-sign'), said=plain(f.text,300), fix=plain(f.fix,300), at=place(f,timed);
    line.dataset.status=f.args?.level==='warning' && f.status==='measured'?'warning':f.status;
    line.dataset.code=f.code;
    sign.setAttribute('role','img');
    sign.setAttribute('aria-label',text('findings.status.'+line.dataset.status));
    line.append(sign);
    if (at && jump) {
      const go=button(said,()=>jump(f.frames[0],f.frames[1],count(f.at)?f.at:f.frames[0]),'hl-finding-text');
      go.title=text('findings.show',{place:at});
      line.append(go);
    } else line.append(el('span','hl-finding-text',said));
    if (at) line.append(el('span','hl-sub',at));
    if (draft && refRun(ref) && ['failed','warning'].includes(line.dataset.status)) {
      const ask=button(text('findings.fix'),()=>draft(text('findings.fixDraft',{ref,place:at?text('findings.at',{place:at}):'',what:said,fix:fix && fix!==said?' '+fix:''})),'hl-finding-fix');
      ask.title=fix || text('findings.fixHint');
      ask.dataset.draft='fix';
      line.append(ask);
    }
    items.append(line);
    return line;
  };
  // What is not wrong waits, too: a take with nothing open stays one line.
  const wrong=list.shown.filter(f=>weight(f)<3), first=wrong.slice(0,most), rest=list.shown.filter(f=>!first.includes(f));
  first.forEach(add);
  if (rest.length) {
    const more=button(text('findings.more',{n:rest.length}),()=>{
      const added=rest.map(add);
      more.remove();
      added[0].tabIndex=-1;
      added[0].focus({preventScroll:true});
    });
    more.dataset.go='findings';
    box.append(more);
  }
  if (list.left) box.append(note(text('findings.left',{n:list.left})));
  host.append(box);
  return box;
}
// Under a result in the conversation. The answer holds the first of them, the project window all.
export function mountAnswer(host,link) {
  const list=conclusions(link);
  if (list) mountFindings(host,list,{most:3,timed:link.profile!=='motion' && !rows(link.artifacts,128).some(a=>positive(a?.frames))});
}
