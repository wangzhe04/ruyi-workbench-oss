// Ruyi HyperLink: the conclusions of a finished job, in the words of its component (docs/components/findings-v1).
// They lie beside the files of a receipt. They never end it, they are not part of its digest, and nothing here is judged
// again: a list is read, bounded, kept with its files and shortened before anything else.
const HyperLinkFindings=(()=>{
  const most=64, bytes=24*1024, status=['failed','inconclusive','measured','passed'];
  const name=/^[a-z][a-z0-9_.-]{0,47}$/;
  const whole=n=>Number.isSafeInteger(n) && n>=0;
  // What a call says to a component that can make the list. One that does not know the word ignores it.
  const wish=Object.freeze({'ruyi.hyperlink/host':{findings:[1]}});
  // One plain line of a component: no control or direction characters, not longer than max.
  function sentence(value, max) {
    const text = typeof value === 'string' ? value.slice(0, 4096).replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069\s]+/g, ' ').trim() : '';
    return [...text].length > max ? [...text].slice(0, max - 1).join('') + '\u2026' : text;
  }
  // The values that fill the places of a phrase, or nothing when one of them is something else.
  function values(args) {
    if (!args || typeof args!=='object' || Array.isArray(args)) return null;
    const out={};
    for (const [key,value] of Object.entries(args).slice(0,6)) {
      if (!name.test(key) || typeof value!=='string' && !Number.isFinite(value)) return null;
      out[key]=typeof value==='string'?sentence(value,80):value;
    }
    return out;
  }
  // One entry, or null when something in it is of another kind. What points at a file that is not there loses the place and
  // keeps its sentence.
  function entry(raw, files) {
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) return null;
    const {code,group,of,frames,at,unit,args,fix}=raw, given=value=>value!==undefined && value!==null, text=sentence(raw.text,300);
    if (typeof code!=='string' || !name.test(code) || !status.includes(raw.status) || !text) return null;
    if (given(group) && (typeof group!=='string' || !name.test(group)) || given(of) && !whole(of) || given(at) && !whole(at) ||
        given(unit) && typeof unit!=='string' || given(fix) && typeof fix!=='string' || given(args) && !values(args) ||
        ['value','limit','before'].some(key=>given(raw[key]) && !Number.isFinite(raw[key])) ||
        given(frames) && !(Array.isArray(frames) && frames.length===2 && frames.every(whole) && frames[0]<=frames[1])) return null;
    const row={code,status:raw.status,text};
    if (given(group)) row.group=group;
    if (given(of) && of<files) {
      row.of=of;
      if (given(frames)) row.frames=[...frames];
      if (given(frames) && given(at) && at>=frames[0] && at<=frames[1]) row.at=at;
    }
    for (const key of ['value','limit','before']) if (given(raw[key])) row[key]=raw[key];
    if (given(unit) && sentence(unit,12)) row.unit=sentence(unit,12);
    if (given(args) && Object.keys(args).length) row.args=values(args);
    if (given(fix) && sentence(fix,300)) row.fix=sentence(fix,300);
    return row;
  }
  // The part of a list that has room: what failed first, in the order of the component.
  function chosen(list, count, room) {
    const kept=new Set(), order=status.flatMap(word=>list.filter(f=>f.status===word));
    let left=room-2;
    for (const f of order) {
      left-=Buffer.byteLength(JSON.stringify(f))+1;
      if (left<0 || kept.size>=count) break;
      kept.add(f);
    }
    return list.filter(f=>kept.has(f));
  }
  const counted=(list,all,more=0)=>({findings:list,...(all-list.length+more>0?{findingsLeft:all-list.length+more}:{})});
  // The fields of a receipt for the list of an answer. Without a list there are none.
  function read(link, files) {
    if (!Array.isArray(link?.findings)) return {};
    const list=link.findings.slice(0,1024).map(raw=>entry(raw,files)).filter(Boolean);
    return counted(chosen(list,most,bytes),list.length,Math.max(0,link.findings.length-1024));
  }
  // A receipt without its conclusions, and these alone.
  function apart(row) {
    if (!row?.findings) return [row,null];
    const {findings,findingsLeft,...rest}=row;
    return [rest,counted(findings,findings.length,findingsLeft)];
  }
  // Together again. The conclusions get the room that the rest leaves, and they stand last.
  function beside(row, said, limit) {
    const room=limit-Buffer.byteLength(JSON.stringify(row));
    if (!said || room<64) return row;
    return {...row,...counted(chosen(said.findings,most,Math.min(bytes,room-64)),said.findings.length,said.findingsLeft)};
  }
  // The same conclusions for files that stand in another order. `find(i)` is the new place of file i, or -1.
  const placed=(said,find)=>({...said,findings:said.findings.map(f=>{
    if (f.of===undefined) return f;
    const {of,frames,at,...rest}=f, now=find(of);
    return now<0?rest:{...f,of:now};
  })});
  // What a model gets: nothing that passed, and of a long list the first.
  function brief(row, count) {
    const [rest,said]=apart(row);
    if (!said) return row;
    const open=said.findings.filter(f=>f.status!=='passed');
    return {...rest,...counted(chosen(open,count,bytes),open.length,said.findingsLeft)};
  }
  // The conclusions about one file: its own, and those about the whole job.
  function about(row, a) {
    if (!row.findings) return {};
    const place=row.artifacts.indexOf(a);
    return {findings:row.findings.filter(f=>f.of===undefined || f.of===place),...(row.findingsLeft?{findingsLeft:row.findingsLeft}:{})};
  }
  return Object.freeze({wish,sentence,read,apart,beside,placed,brief,about});
})();
