// Versioned, user-authored labels are separate from producer evidence. A
// successful master-only verification may refer to the same bytes as a full
// delivery. Two candidates with identical bytes but different paths stay distinct.
// The name of a work and the line about what is different (04jbn) stand beside the labels, as `work`. What a call said when
// it made the work belongs to the job, so that a work in progress has it too, and what a person writes belongs to the file.
// A revision is never changed once it is written, so it is read once. This version never leaves the name out of one, but 3.4
// does, because it knows none. So a name is looked for in the older revisions, too.
const hyperlinkLabels=new Map();
function createHyperLinkCatalog({dir,ctx,lookup,visible,read,trackChains,of}) {
  const {schema,sha,bounded,problem,damaged}=HyperLinkReceipts, {resolveRef}=HyperLinkTimeline;
  const label=v=>typeof v==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_ -]{0,23}$/u.test(v) && v===v.trim();
  const valid=v=>v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).every(k=>['category','tags','favorite'].includes(k)) &&
    (v.category===''||label(v.category)) && typeof v.favorite==='boolean' &&
    Array.isArray(v.tags) && v.tags.length<=8 && v.tags.every(label) &&
    new Set(v.tags.map(t=>t.normalize('NFKC').toLowerCase())).size===v.tags.length;
  const key=(row,a)=>sha(JSON.stringify(a?[row.identity,a.path,a.sha256]:[row.identity,'job',row.jobId||row.run]));
  const prefix=k=>'catalog-'+k+'-';
  function heads(files) {
    const map=new Map();
    for (const name of files) {
      const m=/^catalog-([a-f0-9]{64})-([1-9]\d{0,8})\.json$/.exec(name);
      if (m) map.set(m[1],Math.max(+m[2],map.get(m[1])||0));
    }
    return map;
  }
  const empty={category:'',tags:[],favorite:false,revision:0};
  // One file of the catalog, or nothing where it is damaged or belongs to something else.
  async function one(k,version,row,a) {
    const at=path.join(dir,prefix(k)+version+'.json'), saved=hyperlinkLabels.get(at) || await read(dir,prefix(k)+version+'.json');
    if (saved && saved!==damaged) { hyperlinkLabels.delete(at); hyperlinkLabels.set(at,saved); if (hyperlinkLabels.size>8192) hyperlinkLabels.delete(hyperlinkLabels.keys().next().value); }
    return saved && saved!==damaged && saved.identity===row.identity && saved.path===a?.path && saved.sha256===a?.sha256 &&
      saved.revision===version && valid(saved.catalog)?saved:null;
  }
  async function nameIn(k,version,row,a,newest) {
    let work=newest?.work;
    for (let v=version-1;newest && !work && v>0;v--) work=(await one(k,v,row,a))?.work;
    return work?HyperLinkNames.stored(work):null;
  }
  // The labels of these works: a function (row,a) -> labels, and (row,a).work with the name. Without `a` those of the job.
  async function load(files,masters) {
    const latest=heads(files), values=new Map();
    if (!latest.size) return ()=>empty;
    const wanted=new Map();
    for (const m of masters) for (const a of m.a?[m.a,undefined]:[undefined]) {
      const k=key(m.row,a);
      if (latest.has(k)) wanted.set(k,{row:m.row,a});
    }
    const queue=Array.from(wanted),workers=[];
    let next=0;
    async function worker() {
      while (next<queue.length) {
        ctx.signal?.throwIfAborted();
        const [k,{row,a}]=queue[next++], version=latest.get(k);
        const [saved,work]=await runKeyedChain(trackChains,path.join(dir,prefix(k)),async()=>{ const newest=await one(k,version,row,a); return [newest,await nameIn(k,version,row,a,newest)]; });
        values.set(k,!saved || !visible(saved)?{...empty,revision:version,unavailable:true}:
          {...saved.catalog,revision:version,...(bounded(saved.updated,Number.MAX_SAFE_INTEGER)?{updated:saved.updated}:{}),...(work?{work}:{})});
      }
    }
    for (let i=0;i<Math.min(12,queue.length);i++) workers.push(worker());
    await Promise.all(workers);
    return (r,a)=>{
      const own=a && values.get(key(r,a)), job=values.get(key(r))?.work, {work,...card}=own||empty;
      return job || work?{...card,work:{...job,...work}}:card;
    };
  }
  // Writes the next revision of one entry. A half-written one is taken back.
  async function write(k,row,a,revision,catalog,work) {
    const updated=Date.now(), dest=path.join(dir,prefix(k)+revision+'.json');
    const entry={schema,identity:row.identity,profile:row.profile,run:row.run,path:a?.path,sha256:a?.sha256,revision,updated,catalog,...(work?{work}:{})};
    try { await (await fsp.open(dest,'wx',0o600)).close(); }
    catch (e) { if (e.code==='EEXIST') return problem('conflict','Catalog changed. Refresh before retrying.'); throw e; }
    try { await atomicWriteJson(dest,entry,{syncBeforeRename:true,mode:0o600}); }
    catch {
      try { if (!(await fsp.lstat(dest)).size) await fsp.unlink(dest); } catch {}
      return problem('unpublished','Could not save the catalog entry.');
    }
    return {ok:true,updated};
  }
  // What a call said about its work, once for each job. A later question about the same job names nothing anew.
  async function nameJob(row,work) {
    const k=key(row);
    return runKeyedChain(trackChains,path.join(dir,prefix(k)),async()=>{
      const {category,tags,favorite}=empty;
      return fs.existsSync(path.join(dir,prefix(k)+'1.json'))?null:write(k,row,undefined,1,{category,tags,favorite},{...work,by:'model'});
    });
  }
  async function save(args) {
    // The page sends the name as `work`. A model writes it into catalog, so that its tool needs no field more.
    const {name,change,...rest}=args.catalog || {}, asked=args.work ?? (name===undefined && change===undefined?undefined:{name,change});
    const named=asked===undefined?null:HyperLinkNames.given(asked,!!ctx.recheckProject), labels=asked!==undefined && !Object.keys(rest).length?undefined:args.catalog && rest;
    if (labels===undefined?!named:!valid(labels) || asked!==undefined && !named || args.track!=='library' || !bounded(args.expectedRevision,999999998) ||
        ['layers','marker','anchor','addLayer','planFrom','manifest','suggestion','restoreRevision','preserveLayers'].some(k=>args[k]!==undefined))
      return problem('range','Use one category, up to eight distinct short tags and a favorite flag. A work has a name of 2-8 characters that says what it is.');
    const selected=await resolveRef(lookup,args.ref);
    const {row,a}=selected||{};
    if (!row || row.run!==args.run || !of(row.profile).isMain(a) || labels!==undefined && !a.path)
      return problem('candidate','Select a visible master first.');
    if (args.digest!==row.digest) return problem('stale','Master digest changed.');
    const k=key(row,a), stem=prefix(k);
    return runKeyedChain(trackChains,path.join(dir,stem),async()=>{
      const current=heads(await fsp.readdir(dir)).get(k)||0;
      if (current!==args.expectedRevision) return problem('conflict','Catalog changed. Refresh before retrying.',{revision:current});
      const check=await resolveRef(lookup,a.ref);
      if (check?.row.digest!==row.digest || key(check.row,check.a)!==k) return problem('stale','Master changed.');
      if (ctx.recheckProject && !await ctx.recheckProject()) return problem('changed','Project access changed.');
      ctx.signal?.throwIfAborted();
      const before=current?await one(k,current,row,a):null, old=await nameIn(k,current,row,a,before), by=ctx.recheckProject?'user':'model';
      if (named?.name && by==='model' && old?.by==='user') return problem('named','The user gave this work its name, so it stays.',{name:old.name});
      const {category,tags,favorite}=labels||before?.catalog||empty, catalog={category,tags,favorite}, work=named?{...old,...named,...(named.name?{by}:{})}:old;
      const done=await write(k,row,a,current+1,catalog,work);
      return done.ok?{ok:true,schema,ref:a.ref,run:row.run,catalog:{...catalog,revision:current+1,updated:done.updated},...(work?{work}:{}),scope:'catalog_only'}:done;
    });
  }
  // The person has seen that a job made nothing. Its line goes from the shelf, the record stays.
  async function putAway(args) {
    const row=ctx.recheckProject && args.track==='library' && await lookup(args.run);
    if (!row || HyperLinkReceipts.delivered(row) || HyperLinkThreads.pending.includes(row.state)) return problem('not_found','No such job.');
    const k=key(row);
    return runKeyedChain(trackChains,path.join(dir,prefix(k)),async()=>{
      const current=heads(await fsp.readdir(dir)).get(k)||0, before=current?await one(k,current,row):null, {category,tags,favorite}=empty;
      const done=await write(k,row,undefined,current+1,{category,tags,favorite},{...await nameIn(k,current,row,undefined,before),hidden:true});
      return done.ok?{ok:true,schema,run:row.run,scope:'catalog_only'}:done;
    });
  }
  return {save,load,nameJob,putAway};
}
