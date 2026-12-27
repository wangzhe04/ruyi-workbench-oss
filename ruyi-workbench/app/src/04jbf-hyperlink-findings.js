// Ruyi HyperLink: the conclusions of a finished job, in the words of its component (docs/components/findings-v1).
// They lie beside the files of a receipt. They never end it, they are not part of its digest, and nothing here is judged
// again: a list is read, bounded, kept with its files and shortened before anything else.
const HyperLinkFindings=(()=>{
  const most=64, bytes=24*1024, status=['failed','inconclusive','measured','passed'];
  // The last entry of a component that did not write everything. It is a remark about the list, not a conclusion.
  const remark='not_everything';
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
  // Why a job failed, as data: a code, and how much there was and how much it needed. The page has the words for the codes.
  function causeOf(raw) {
    if (!raw || typeof raw!=='object' || typeof raw.code!=='string' || !name.test(raw.code)) return null;
    return {code:raw.code,...Object.fromEntries(['value','limit'].filter(key=>Number.isFinite(raw[key])).map(key=>[key,raw[key]])),
      ...(typeof raw.unit==='string' && sentence(raw.unit,12)?{unit:sentence(raw.unit,12)}:{})};
  }
  // One entry, or null when something in it is of another kind. What points at a file that is not there loses the place and
  // keeps its sentence. `source` counts the files that were handed in, and `handed` says where the record has each of them.
  function entry(raw, files, handed) {
    if (!raw || typeof raw!=='object' || Array.isArray(raw)) return null;
    const {code,group,level,of,source,frames,at,unit,args,fix}=raw, given=value=>value!==undefined && value!==null, text=sentence(raw.text,300);
    if (typeof code!=='string' || !name.test(code) || !status.includes(raw.status) || !text) return null;
    if (given(group) && (typeof group!=='string' || !name.test(group)) || given(of) && !whole(of) || given(source) && !whole(source) || given(level) && typeof level!=='string' || given(at) && !whole(at) ||
        given(unit) && typeof unit!=='string' || given(fix) && typeof fix!=='string' || given(args) && !values(args) ||
        ['value','limit','before'].some(key=>given(raw[key]) && !Number.isFinite(raw[key])) ||
        given(frames) && !(Array.isArray(frames) && frames.length===2 && frames.every(whole) && frames[0]<=frames[1])) return null;
    const row={code,status:raw.status,text};
    if (raw.status==='measured' && ['warning','note'].includes(level)) row.level=level;
    if (given(group)) row.group=group;
    // Never both: then nobody knows which file is meant.
    const own=given(of) && !given(source) && of<files, theirs=given(source) && !given(of) && handed[source]>=0;
    if (own || theirs) {
      if (own) row.of=of; else row.source=handed[source];
      if (given(frames)) row.frames=[...frames];
      if (given(frames) && given(at) && at>=frames[0] && at<=frames[1]) row.at=at;
    }
    for (const key of ['value','limit','before']) if (given(raw[key])) row[key]=raw[key];
    if (given(unit) && sentence(unit,12)) row.unit=sentence(unit,12);
    if (given(args) && Object.keys(args).length) row.args=values(args);
    if (given(fix) && sentence(fix,300)) row.fix=sentence(fix,300);
    return row;
  }
  // The part of a list that has room: what failed first, in the order of the component. The remark that something is missing
  // has its place before all others.
  function chosen(list, count, room) {
    const kept=new Set(), said=list.filter(f=>f.code!==remark), order=status.flatMap(word=>said.filter(f=>f.status===word));
    let left=room-2;
    for (const f of [...list.filter(f=>f.code===remark),...order]) {
      left-=Buffer.byteLength(JSON.stringify(f))+1;
      if (left<0 || kept.size>=count) break;
      kept.add(f);
    }
    return list.filter(f=>kept.has(f));
  }
  const counted=(list,all,more=0)=>({findings:list,...(all-list.length+more>0?{findingsLeft:all-list.length+more}:{})});
  // The fields of a receipt for the list of an answer. Without a list there are none. The record names a file that was handed
  // in by its path or only by its digest, and not always in the same place, so its number is looked up in `sources`.
  function read(link, files, sources) {
    if (!Array.isArray(link?.findings)) return {};
    const handed=(Array.isArray(link.sources)?link.sources.slice(0,1024):[]).map(s=>{
      const there=(sources||[]).indexOf(s?.sha256??s);
      return there<0 && typeof s==='string' && link.sourceHashes?.[s]?(sources||[]).indexOf(link.sourceHashes[s]):there;
    });
    const all=link.findings, list=[...all.slice(0,1023),...all.slice(1023).slice(-1)].map(raw=>entry(raw,files,handed)).filter(Boolean);
    const last=list.findLast(f=>f.code===remark), once=list.filter(f=>f.code!==remark || f===last);
    return counted(chosen(once,most,bytes),once.length,Math.max(0,all.length-1024));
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
  // A conclusion without its place.
  const adrift=({of,source,frames,at,...rest})=>rest;
  // The same conclusions for files that stand in another order. `find(i)` is the new place of file i, or -1, and `handed(i)`
  // that of a file that was handed in.
  const placed=(said,find,handed)=>({...said,findings:said.findings.map(f=>{
    if (f.of===undefined && f.source===undefined) return f;
    const now=f.of===undefined?handed(f.source):find(f.of);
    return now<0?adrift(f):{...f,...(f.of===undefined?{source:now}:{of:now})};
  })});
  // What a model gets: nothing that passed, and of a long list the first.
  function brief(row, count) {
    const [rest,said]=apart(row);
    if (!said) return row;
    const open=said.findings.filter(f=>f.status!=='passed');
    return {...rest,...counted(chosen(open,count,bytes),open.length,said.findingsLeft)};
  }
  // The conclusions about one file: its own, and those about the whole job. Frames of a file that was handed in are no place
  // in this one.
  function about(row, a) {
    if (!row.findings) return {};
    const place=row.artifacts.indexOf(a);
    return {findings:row.findings.filter(f=>f.of===undefined || f.of===place).map(f=>f.source===undefined?f:adrift(f)),
      ...(row.findingsLeft?{findingsLeft:row.findingsLeft}:{})};
  }
  // The conclusions about a file, and after them those of a later job that was given this file. That job counts its files in
  // its own way, so a place in this file gets the number that it has here. Together they are no longer than one list.
  function joined(row, a, later, frames) {
    const own=about(row,a), place=row.artifacts.indexOf(a);
    if (!later?.findings) return own;
    const list=[...(own.findings||[]),...later.findings.map(f=>f.source!==undefined && later.sources?.[f.source]===a.path && f.frames?.[1]<frames?
      {...adrift(f),of:place,frames:f.frames,...(f.at===undefined?{}:{at:f.at})}:adrift(f))];
    return counted(chosen(list,most,bytes),list.length,(own.findingsLeft||0)+(later.findingsLeft||0));
  }
  return Object.freeze({wish,sentence,causeOf,read,apart,beside,placed,brief,about,joined});
})();
