// Ruyi HyperLink: what the page of works needs beside the finished files: every name in the folder, what is still being
// made, what did not work out, and the small pictures the page has drawn. Only the page asks for these. They are read
// from the records and their labels, nothing here starts or asks a component.
const HyperLinkShelf=(()=>{
  const {delivered,damaged}=HyperLinkReceipts, {pending}=HyperLinkThreads;
  const filesOf=(module,row)=>delivered(row) && !row.legacy?row.artifacts.filter(a=>a.sha256 && (module.isMain(a) || module.onShelf(a))):[];
  // All works of a folder with their names: work(row,a), told(row,a) as the one who asks may hear it, and labels(row,a). Without
  // `a` a job that has no file. The page and a model count the names in the same way.
  async function names({rows,files,catalog,visible,of,ctx}) {
    const works=[];
    for (const row of rows.values()) {
      if (row===damaged || !visible(row)) continue;
      const module=of(row.profile), made=filesOf(module,row), making=!!(row.jobId || module.works) && (made.length>0 || !delivered(row)) && module.makes(row)!==false;
      works.push(...(made.length?made.map(a=>({row,a,making})):[{row,making}]));
    }
    // Before 3.5 the only name that a person could give was a label, and the first one was the title.
    const all=await catalog.load(files,works), label=(row,a)=>{ const {work,tags}=all(row,a); return work?.name || !tags.length?work:{...work,name:tags[0],by:'user'}; };
    const reader=ctx.recheckProject?undefined:String(ctx.session?.id || ''), work=await HyperLinkNames.called(works,label,ctx.said,reader);
    return {work,told:reader===undefined?work:(row,a)=>HyperLinkNames.told(work(row,a)),labels:(row,a)=>{ const {work:_,...card}=all(row,a); return card; },hidden:row=>all(row).work?.hidden===true};
  }
  // What is still being made for a shelf, and what did not work out in the last week. A failure is left out once the person
  // has put it away, once it was tried again, or once the same thread has made something of that name after all. Older versions
  // did not write down why something failed, so their failures stay in the records.
  const recent=7*86400000, most=8;
  function underWay({rows,waiting},shown,{of,visible,work,hidden}) {
    const seen=new Set(), once=row=>{ const key=row.profile+'/'+(row.jobId||row.run); return !seen.has(key) && !!seen.add(key); };
    const line=(row,more)=>({run:row.run,jobId:row.jobId,profile:row.profile,operation:row.operation,state:row.state,updated:row.updated,...(work(row)?{work:work(row)}:{}),...more});
    const making=[], failed=[], later=[], retried=new Set();
    for (const {row,module,ended,limited} of waiting) {
      const now=rows.get(row.run);
      if (pending.includes(now?.state) && module.makes(row) && shown(row) && once(row)) making.push(line(now,{stage:now.stage,progress:now.progress,queue:now.queue,kind:limited?'unasked':ended?'waiting':'running'}));
    }
    for (const row of rows.values()) {
      if (row===damaged || row.scope || !visible(row) || !shown(row)) continue;
      const module=of(row.profile), files=filesOf(module,row), again=work(row,files[0])?.again;
      if (again) retried.add(again);
      if (delivered(row)) later.push(...files.map(a=>({row,name:work(row,a)?.name})));
      else if (['failed','unknown','invalid'].includes(row.state) && (row.thread || row.cause) && module.makes(row) && Date.now()-row.updated<recent && !hidden(row) && once(row)) failed.push(row);
    }
    const open=failed.filter(row=>{ const name=work(row)?.name; return ![row.jobId,row.run.slice(0,8)].some(id=>retried.has(id)) && (!name || !later.some(l=>l.name===name && l.row.thread===row.thread && l.row.created>row.created)); }).sort((a,b)=>b.updated-a.updated);
    const count=kind=>making.filter(m=>m.kind===kind).length, [running,ready,unasked]=['running','waiting','unasked'].map(count);
    return {...(making.length?{unfinished:{running,waiting:ready,...(unasked?{unasked}:{})},making:making.slice(0,most*2)}:{}),
      ...(open.length?{failed:open.slice(0,most).map(row=>line(row,{cause:row.cause,reason:row.reason})),...(open.length>most?{failedMore:open.length-most}:{})}:{})};
  }

  // ---- small pictures ----
  // <folder of the records>/covers/<sha256 of the file>-<style>-<light|dark>.png, as the page drew them. `style` is a number
  // that goes up when the page draws them in another way. They can be drawn again, except where the component is gone.
  const faces=['light','dark'], heaviest=48*1024, mostPictures=4000, fileOf=(dir,sha,style,face)=>path.join(dir,'covers',sha+'-'+style+'-'+face+'.png');
  const styleOf=value=>Number.isInteger(value) && value>0 && value<100?value:1;
  const small=data=>data.length>60 && data.length<=heaviest && data.readUInt32BE(0)===0x89504e47 && data.readUInt32BE(4)===0x0d0a1a0a &&
    data.toString('latin1',12,16)==='IHDR' && data.readUInt32BE(16)<=512 && data.readUInt32BE(20)<=512;
  async function keep(dir,sha,style,face,text) {
    const data=typeof text==='string' && text.length<=heaviest*1.4?Buffer.from(text,'base64'):Buffer.alloc(0), at=fileOf(dir,sha,styleOf(style),face), folder=path.dirname(at);
    if (!faces.includes(face) || !small(data)) return false;
    await fsp.mkdir(folder,{mode:0o700}).catch(e=>{ if (e.code!=='EEXIST') throw e; });
    if (!(await fsp.lstat(folder)).isDirectory()) return false;
    const held=await fsp.readdir(folder);
    if (held.length>=mostPictures) {
      const old=await Promise.all(held.map(async name=>({name,at:(await fsp.lstat(path.join(folder,name)).catch(()=>null))?.mtimeMs||0})));
      for (const {name} of old.sort((a,b)=>a.at-b.at).slice(0,mostPictures/10)) await fsp.unlink(path.join(folder,name)).catch(()=>{});
    }
    await atomicWriteJson(at,async function* () { yield data; },{stream:true,mode:0o600});
    return true;
  }
  // The picture of this file, or the one for the other theme or in an older style: each has a ground of its own and can be
  // seen on both.
  async function picture(dir,sha,wanted,face) {
    const both=[face,...faces.filter(f=>f!==face)];
    for (const [style,one] of Array.from({length:styleOf(wanted)},(_,i)=>styleOf(wanted)-i).flatMap(style=>both.map(one=>[style,one]))) {
      const at=fileOf(dir,sha,style,one), st=await fsp.lstat(at).catch(()=>null);
      if (!st?.isFile() || st.nlink!==1 || st.size>heaviest) continue;
      const data=await fsp.readFile(at).catch(()=>null);
      if (data && small(data)) return {face:one,style,image:'data:image/png;base64,'+data.toString('base64')};
    }
    return null;
  }
  return Object.freeze({names,underWay,faces,keep,picture});
})();
