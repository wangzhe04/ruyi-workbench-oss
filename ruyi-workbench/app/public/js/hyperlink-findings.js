// The conclusions of a finished job, in the words of the component that measured it: one quiet line for each, the most
// important first. Works for every component. Nothing is judged here, and a sentence of a component is plain text.
import { el } from './util.js';
import { count, positive, rows, plain, refRun } from './hyperlink-core.js';
import { text, note, button } from './hyperlink-controls.js';

const grades=['failed','inconclusive','measured','passed'];
const span=f=>Array.isArray(f.frames) && f.frames.length===2 && f.frames.every(count) && f.frames[0]<=f.frames[1]?f.frames:null;
// What breaks no limit and will still be seen comes before the bare numbers.
const weight=f=>f.status==='measured'?f.level==='warning'?2:3:f.status==='passed'?4:grades.indexOf(f.status);
// The last entry of a component that did not write everything: a remark about the list, in no count.
const remark='not_everything';

// The list of a job or of one of its files, or null for an answer without one. `older` is what the workbench found in the
// checks by itself, as {code,status,text}. What the component left out of its own list is added, so nothing gets lost.
export function conclusions(row,older=[]) {
  const all=rows(row?.findings,64).filter(f=>typeof f?.code==='string' && grades.includes(f.status) && plain(f.text,300));
  if (!all.length) return null;
  const said=all.filter(f=>f.code!==remark), remarks=[...new Set(all.filter(f=>f.code===remark).map(f=>plain(f.text,300)))];
  // What the component has explained in any way is not undecided once more. Only a failure has to be open there, too.
  const open=['failed','inconclusive'], lines=[...older.filter(o=>!said.some(f=>f.code===o.code && (o.status!=='failed' || open.includes(f.status)))),...said];
  const score=said.find(f=>f.code==='score' && f.status==='measured' && Number.isFinite(f.value));
  const sorted=lines.filter(f=>f!==score).map((f,i)=>[f,i]).sort(([a,i],[b,j])=>weight(a)-weight(b) || i-j).map(([f])=>f);
  const number=status=>sorted.filter(f=>f.status===status).length;
  return {lines:score?[...sorted,score]:sorted,shown:sorted,score,failed:number('failed'),open:number('inconclusive'),
    warned:sorted.filter(f=>weight(f)===2).length,remarks,left:positive(row.findingsLeft)?row.findingsLeft:0};
}
export function summary(list) {
  const {score}=list, rules=score?.args?.rules;
  return [list.failed?text('findings.failed',{n:list.failed}):'',list.open?text('findings.open',{n:list.open}):'',
    list.warned?text('findings.warned',{n:list.warned}):'',score?text(Number.isFinite(rules)?'findings.scoreRules':'findings.score',{n:score.value,rules}):''].filter(Boolean).join(' · ') || text(list.left || list.remarks.length?'findings.cut':'findings.fine');
}
// Something in the list wants to be looked at.
export const flagged=list=>list.failed+list.open+list.warned>0;
// Which take or file of a job a line is about, or nothing where there is only one.
export const whose=row=>f=>{
  const files=rows(row?.artifacts,128), file=files[f.of], given=rows(row?.sources,128)[f.source];
  const who=plain(f.args?.performer,40), take=positive(f.args?.take)?f.args.take:file?.candidate;
  if (!who && !positive(f.args?.take) && (f.source===undefined?files.filter(a=>a?.role==='master').length<2:rows(row.sources,2).length<2)) return '';
  const base=typeof (file?.path ?? given)==='string'?(file?.path ?? given).split('/').pop():'';
  return who?text('performer',{name:who}):positive(take)?text('candidate',{n:take}):plain(file?.name) || (/^[a-f0-9]{64}$/.test(base)?'':plain(base));
};
const seconds=ms=>(ms/1000).toFixed(2)+' s';
// `timed`: the frames of this file are milliseconds.
function place(f,timed) {
  const at=span(f);
  if (!at) return '';
  if (timed) return seconds(at[0])+(at[1]>at[0]?'–'+seconds(at[1]):'');
  return at[0]===at[1]?text('findings.frame',{frame:at[0]}):text('findings.frames',{start:at[0],end:at[1]});
}
// Draws the list. `jump(first,last,at)` shows a place, `draft` and `ref` offer to have it changed: only words for the
// message box, no job starts. `most` lines are on the page at once, the rest waits behind one button. `named(f)` says which
// take or file a line is about. `say(f)` tells it in the language of the page, where the page has words for the codes of this
// component: {main, about, own, at} as in hyperlink-sayings.js.
export function mountFindings(host,list,{jump,draft,ref,timed=false,most=6,label='',named=()=>'',say=()=>null}={}) {
  const box=el('section','hl-findings'), head=note([label,summary(list)].filter(Boolean).join(' · ')), items=el('ul');
  box.dataset.failed=String(list.failed);
  box.append(head,items);
  const add=f=>{
    const line=el('li'), sign=el('span','hl-finding-sign'), told=say(f), own=plain(f.text,300), said=told?told.main:own, fix=plain(f.fix,300), frames=place(f,timed), at=told?.at || frames;
    const where=[named(f),told?.about,at].filter(Boolean).join(' · ');
    line.dataset.status=weight(f)===2?'warning':f.status;
    line.dataset.code=f.code;
    sign.setAttribute('role','img');
    sign.setAttribute('aria-label',text('findings.status.'+line.dataset.status));
    line.append(sign);
    if (at && jump) {
      const go=button(said,()=>jump(f.frames[0],f.frames[1],count(f.at)?f.at:f.frames[0]),'hl-finding-text');
      go.title=text('findings.show',{place:at})+(told?'\n'+own:'');
      line.append(go);
    } else line.append(el('span','hl-finding-text',said));
    if (where) line.append(el('span','hl-sub',where));
    // Our words name only the kind of it. What the engine said about it stands below, as it said it.
    if (told?.own) line.append(el('span','hl-sub hl-finding-own',told.own));
    if (draft && refRun(ref) && ['failed','warning'].includes(line.dataset.status)) {
      const ask=button(text('findings.fix'),()=>draft(text('findings.fixDraft',{ref,place:where?text('findings.at',{place:[where,told && frames!==at?frames:''].filter(Boolean).join(' · ')}):'',what:told && own && own!==said?said+' ('+own+')':said,fix:fix && fix!==own?' '+fix:''})),'hl-finding-fix');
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
  for (const said of list.remarks) box.append(note(say({code:remark})?.main || said));
  host.append(box);
  return box;
}
// Under a result in the conversation. The answer holds the first of them, the project window all.
export function mountAnswer(host,link,say) {
  const list=conclusions(link);
  if (list) mountFindings(host,list,{most:3,named:whose(link),say,timed:link.profile!=='motion' && !rows(link.artifacts,128).some(a=>positive(a?.frames))});
}
