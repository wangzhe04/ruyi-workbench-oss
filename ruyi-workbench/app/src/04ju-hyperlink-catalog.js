// Versioned, user-authored labels are separate from producer evidence. A
// successful master-only verification may refer to the same bytes as a full
// delivery. Two candidates with identical bytes but different paths stay distinct.
function createHyperLinkCatalog({dir,ctx,lookup,visible,read,trackChains,of}) {
  const {schema,sha,bounded,problem,damaged}=HyperLinkReceipts, {resolveRef}=HyperLinkTimeline;
  const label=v=>typeof v==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_ -]{0,23}$/u.test(v) && v===v.trim();
  const valid=v=>v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).every(k=>['category','tags','favorite'].includes(k)) &&
    (v.category===''||label(v.category)) && typeof v.favorite==='boolean' &&
    Array.isArray(v.tags) && v.tags.length<=8 && v.tags.every(label) &&
    new Set(v.tags.map(t=>t.normalize('NFKC').toLowerCase())).size===v.tags.length;
  const key=(row,a)=>sha(JSON.stringify([row.identity,a.path,a.sha256]));
  const prefix=k=>'catalog-'+k+'-';
  function heads(files) {
    const map=new Map();
    for (const name of files) {
      const m=/^catalog-([a-f0-9]{64})-([1-9]\d{0,8})\.json$/.exec(name);
      if (m) map.set(m[1],Math.max(+m[2],map.get(m[1])||0));
    }
    return map;
  }
  async function load(files,masters) {
    const latest=heads(files), values=new Map();
    const empty={category:'',tags:[],favorite:false,revision:0};
    if (!latest.size) return ()=>empty;
    const wanted=new Map();
    for (const m of masters) {
      const k=key(m.row,m.a);
      if (latest.has(k)) wanted.set(k,m);
    }
    const queue=Array.from(wanted),workers=[];
    let next=0;
    async function worker() {
      while (next<queue.length) {
        ctx.signal?.throwIfAborted();
        const [k,{row,a}]=queue[next++], version=latest.get(k);
        const name=prefix(k)+version+'.json';
        const saved=await runKeyedChain(trackChains,path.join(dir,prefix(k)),()=>read(dir,name));
        if (!saved || saved===damaged || !visible(saved) || saved.identity!==row.identity || saved.path!==a.path ||
            saved.sha256!==a.sha256 || saved.revision!==version || !valid(saved.catalog)) {
          values.set(k,{...empty,revision:version,unavailable:true});
          continue;
        }
        values.set(k,{...saved.catalog,revision:version,...(bounded(saved.updated,Number.MAX_SAFE_INTEGER)?{updated:saved.updated}:{})});
      }
    }
    for (let i=0;i<Math.min(12,queue.length);i++) workers.push(worker());
    await Promise.all(workers);
    return (r,a)=>values.get(key(r,a))||empty;
  }
  async function save(args) {
    if (!valid(args.catalog) || args.track!=='library' || !bounded(args.expectedRevision,999999998) ||
        ['layers','marker','anchor','addLayer','planFrom','manifest','suggestion','restoreRevision','preserveLayers'].some(k=>args[k]!==undefined))
      return problem('range','Use one category, up to eight distinct short tags and a favorite flag.');
    const selected=await resolveRef(lookup,args.ref);
    const {row,a}=selected||{};
    if (!row || row.run!==args.run || !of(row.profile).isMain(a) || !a.path)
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
      const revision=current+1, updated=Date.now(), dest=path.join(dir,stem+revision+'.json');
      const {category,tags,favorite}=args.catalog, catalog={category,tags,favorite};
      const entry={schema,identity:row.identity,profile:row.profile,run:row.run,path:a.path,sha256:a.sha256,revision,updated,catalog};
      try { await (await fsp.open(dest,'wx',0o600)).close(); }
      catch (e) { if (e.code==='EEXIST') return problem('conflict','Catalog changed. Refresh before retrying.'); throw e; }
      try { await atomicWriteJson(dest,entry,{syncBeforeRename:true,mode:0o600}); }
      catch {
        try { if (!(await fsp.lstat(dest)).size) await fsp.unlink(dest); } catch {}
        return problem('unpublished','Could not save the catalog entry.');
      }
      return {ok:true,schema,ref:a.ref,run:row.run,catalog:{...catalog,revision,updated},scope:'catalog_only'};
    });
  }
  return {save,load};
}
