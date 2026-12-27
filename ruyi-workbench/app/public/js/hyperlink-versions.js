// A folder in completion order. Filing decisions are catalog revisions, so moving a version
// leaves the numbers already handed out in both works alone.
import { refRun, positive, plain } from './hyperlink-core.js';
import { workTitle } from './work-names.js';

const compatible=(a,b)=>a.thread===b.thread && a.profile===b.profile && a.type===b.type;
export function collectSeries(index) {
  const byRef=new Map(), files=new Map(), events=[], counts=new Map(), groups=[];
  const time=one=>positive(one.at)?one.at:0;
  const order=(a,b)=>time(a)-time(b) || a.ref.localeCompare(b.ref,'en',{numeric:true});
  // The same file may have a second receipt. Keep both links, only one place in the story.
  for (const item of [...index].filter(x=>refRun(x?.ref)).sort(order)) {
    const key=item.file || item.ref, seen=files.get(key);
    if (seen) {
      seen.aliases.push(item.ref);
      // Prefer a complete file for playback. Its later verification did not create a new work.
      if (seen.scope || !item.scope) Object.assign(seen,{ref:item.ref,scope:item.scope});
      continue;
    }
    files.set(key,{...item,aliases:[item.ref]});
  }
  for (const item of files.values()) {
    events.push({item,at:time(item)});
    for (const edit of item.edits || []) if (positive(edit.at)) events.push({item,at:Math.max(edit.at,time(item)),edit});   // a file that was checked again is younger than what was decided about it
  }
  function create(item) {
    const number=(counts.get(item.thread)||0)+1;
    counts.set(item.thread,number);
    const group={number,versions:[],last:0,chosen:null};
    groups.push(group);
    return group;
  }
  function place(item,group) {
    item.group=group;
    item.version=++group.last;
    group.versions.push(item);
  }
  for (const {item,edit} of events.sort((a,b)=>a.at-b.at || Number(!!a.edit)-Number(!!b.edit) || order(a.item,b.item))) {
    if (!edit) {
      const source=byRef.get(item.work?.from?.ref);
      if (source && compatible(item,source)) item.source=source;
      place(item,item.source?.group || create(item));
      for (const ref of item.aliases) byRef.set(ref,item);
      continue;
    }
    const group=item.group;
    if (!group) continue;
    if (edit.action==='split' && group.versions.length>1) {
      group.versions.splice(group.versions.indexOf(item),1);
      const own=create(item);
      place(item,own);
      if (group.chosen===item) { group.chosen=null; own.chosen=item; }
    } else if (edit.action==='join') {
      const target=byRef.get(edit.ref);
      if (!target || !compatible(item,target) || target.group===group) continue;
      const into=target.group;
      into.chosen ||= group.chosen;
      for (const member of group.versions.splice(0)) place(member,into);
    } else if (edit.action==='use' || edit.action==='take') {
      group.chosen=item;
      if (edit.action==='take') {
        item.fileName=plain(edit.file,120);
        item.takenAt=edit.at;
        item.takenVersion=edit.version || item.version;
      }
    } else if (edit.action==='clear' && group.chosen===item) group.chosen=null;
  }
  const works=groups.filter(g=>g.versions.length);
  for (const group of works) {
    const first=group.versions[0];
    group.cover=group.chosen || group.versions.at(-1);
    const named=group.versions.filter(v=>v.work?.by==='user').sort((a,b)=>(b.namedAt||0)-(a.namedAt||0))[0] || group.versions.find(v=>workTitle(v.work));
    group.name=workTitle(named?.work);
    group.here=first.here;
    group.thread=first.thread;
    group.profile=first.profile;
    group.type=first.type;
  }
  return {works,byRef};
}

export function compareSet(group,current) {
  const versions=group.versions, selected=new Set([current,group.chosen,versions.at(-1)].filter(Boolean));
  for (let i=versions.length-1;i>=0 && selected.size<3;i--) selected.add(versions[i]);
  return versions.filter(item=>selected.has(item));
}
export const canJoin=(group,other)=>group!==other && compatible(group,other);
