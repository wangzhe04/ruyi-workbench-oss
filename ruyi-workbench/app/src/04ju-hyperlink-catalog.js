// Versioned, user-authored labels are separate from producer evidence. A
// successful master-only verification may refer to the same bytes as a full
// delivery. Two candidates with identical bytes but different paths stay distinct.
// The name of a work and the line about what is different (04jbn) stand beside the labels, as `work`. What a call said when
// it made the work belongs to the job, so that a work in progress has it too, and what a person writes belongs to the file.
// Revisions are immutable. A label-only revision can follow a rename.
const hyperlinkLabels=new Map();
function createHyperLinkCatalog({dir,ctx,lookup,visible,read,trackChains,of}) {
  const {schema,sha,bounded,problem,damaged}=HyperLinkReceipts, {resolveRef}=HyperLinkTimeline;
  const label=v=>typeof v==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_ -]{0,23}$/u.test(v) && v===v.trim();
  const valid=v=>v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).every(k=>['category','tags','favorite'].includes(k)) &&
    (v.category===''||label(v.category)) && typeof v.favorite==='boolean' &&
    Array.isArray(v.tags) && v.tags.length<=8 && v.tags.every(label) &&
    new Set(v.tags.map(t=>t.normalize('NFKC').toLowerCase())).size===v.tags.length;
  const key=(row,a)=>sha(JSON.stringify(a?[row.identity,a.path||row.run,a.sha256]:[row.identity,'job',row.jobId||row.run]));
  const prefix=k=>'catalog-'+k+'-';
  function versions(files) {
    const map=new Map();
    for (const name of files) {
      const m=/^catalog-([a-f0-9]{64})-([1-9]\d{0,8})\.json$/.exec(name);
      if (!m) continue;
      if (!map.has(m[1])) map.set(m[1],[]);
      map.get(m[1]).push(+m[2]);
    }
    return map;
  }
  const empty={category:'',tags:[],favorite:false,revision:0};
  // One filing decision per catalog revision. It stays with the file even if its name or tags change.
  function edition(value) {
    const {number,version}=value || {};
    const place=bounded(number,1e6) && number && bounded(version,1e6) && version?{number,version}:{};
    if (['use','clear','split'].includes(value?.action)) return {action:value.action,...place};
    if (value?.action==='join' && typeof value.ref==='string' && /^rlink:[a-f0-9]{32}:\d{1,3}$/.test(value.ref)) return {action:'join',ref:value.ref,...place};
    const file=value?.action==='take' && HyperLinkFindings.sentence(value.file,120);
    return file && !/[\\/:*?"<>|]/.test(file)?{action:'take',file,...place}:null;
  }
  // One file of the catalog, or nothing where it is damaged or belongs to something else.
  async function one(k,version,row,a) {
    const at=path.join(dir,prefix(k)+version+'.json'), saved=hyperlinkLabels.get(at) || await read(dir,prefix(k)+version+'.json');
    if (saved && saved!==damaged) { hyperlinkLabels.delete(at); hyperlinkLabels.set(at,saved); if (hyperlinkLabels.size>8192) hyperlinkLabels.delete(hyperlinkLabels.keys().next().value); }
    return saved && saved!==damaged && saved.identity===row.identity && saved.path===a?.path && saved.sha256===a?.sha256 &&
      saved.revision===version && valid(saved.catalog)?saved:null;
  }
  // A stop between reservation and publication leaves an empty file. Keep its number for conflict checks.
  async function history(k,entries,row,a,search=false) {
    let saved,work,namedAt,olderName=false;
    const names=new Set(), edits=[];
    for (const v of entries.sort((x,y)=>y-x)) {
      ctx.signal?.throwIfAborted();
      const entry=await one(k,v,row,a);
      if (!entry || !visible(entry)) continue;
      saved ||= entry;
      const label=HyperLinkNames.stored(entry.work);
      work ||= label;
      if (ctx.series && work?.by==='user' && label?.name && !olderName) {
        olderName=label.name!==work.name || label.by!=='user';
        if (!olderName) namedAt=entry.updated;
      }
      if (ctx.series && entry.edition && bounded(entry.updated,Number.MAX_SAFE_INTEGER)) {
        const edit=edition(entry.edition);
        if (edit) edits.push({...edit,at:entry.updated});
      }
      if (work && !search && !ctx.series) break;
      if (search && label?.name) names.add(label.name);
    }
    return {saved,work,revision:entries[0]||0,names:[...names],edits:edits.reverse(),namedAt};
  }
  // The labels of these works: a function (row,a) -> labels, and (row,a).work with the name. Without `a` those of the job.
  async function load(files,masters) {
    const latest=versions(files), values=new Map();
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
        const [k,{row,a}]=queue[next++];
        const {saved,work,revision,names,edits,namedAt}=await runKeyedChain(trackChains,path.join(dir,prefix(k)),()=>history(k,latest.get(k),row,a,ctx.searchNames));
        values.set(k,!saved?{...empty,revision,unavailable:(await fsp.lstat(path.join(dir,prefix(k)+revision+'.json')).catch(()=>null))?.size!==0}:
          {...saved.catalog,revision,...(bounded(saved.updated,Number.MAX_SAFE_INTEGER)?{updated:saved.updated}:{}),...(work || edits.length?{work:{...work,names,...(ctx.series?{edits,namedAt}:{})}}:{})});
      }
    }
    for (let i=0;i<Math.min(12,queue.length);i++) workers.push(worker());
    await Promise.all(workers);
    return (r,a)=>{
      const own=a && values.get(key(r,a)), job=values.get(key(r))?.work, {work,...card}=own||empty;
      return job || work?{...card,work:{...job,...work,names:[...job?.names||[],...work?.names||[]]}}:card;
    };
  }
  // Writes the next revision of one entry. A half-written one is taken back.
  async function write(k,row,a,revision,catalog,work,edit) {
    const updated=Date.now(), dest=path.join(dir,prefix(k)+revision+'.json');
    const entry={schema,identity:row.identity,profile:row.profile,run:row.run,path:a?.path,sha256:a?.sha256,revision,updated,catalog,...(work?{work}:{})};
    if (edit) entry.edition=edit;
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
  async function save(args,book) {
    // The page sends the name as `work`. A model writes it into catalog, so that its tool needs no field more.
    const {name,change,...rest}=args.catalog || {}, asked=args.work ?? (name===undefined && change===undefined?undefined:{name,change});
    const named=asked===undefined?null:HyperLinkNames.given(asked,!!ctx.recheckProject), labels=asked!==undefined && !Object.keys(rest).length?undefined:args.catalog && rest;
    const edit=ctx.recheckProject && edition(args.work?.edition);
    if (args.work?.edition!==undefined && (!edit || named || args.catalog!==undefined || args.putAway)) return problem('range','Use one filing action.');
    if ((labels===undefined?!named && !edit:!valid(labels)) || asked!==undefined && !named && !edit || args.track!=='library' || !bounded(args.expectedRevision,999999998) ||
        ['layers','marker','anchor','addLayer','planFrom','manifest','suggestion','restoreRevision','preserveLayers'].some(k=>args[k]!==undefined))
      return problem('range','Use one category, up to eight distinct short tags and a favorite flag. A work has a name of 2-8 characters that says what it is.');
    const selected=await resolveRef(lookup,args.ref);
    const {row,a}=selected||{};
    if (!row || row.run!==args.run || !(labels===undefined?of(row.profile).onShelf(a):of(row.profile).isMain(a) && a.path))
      return problem('candidate','Select a visible master first.');
    if (args.digest!==row.digest) return problem('stale','Master digest changed.');
    const k=key(row,a), stem=prefix(k);
    const commit=()=>runKeyedChain(trackChains,path.join(dir,stem),async()=>{
      const {saved:before,work:old,revision:current}=await history(k,versions(await fsp.readdir(dir)).get(k)||[],row,a);
      if (current!==args.expectedRevision) return problem('conflict','Catalog changed. Refresh before retrying.',{revision:current});
      const check=await resolveRef(lookup,a.ref);
      if (check?.row.digest!==row.digest || key(check.row,check.a)!==k) return problem('stale','Master changed.');
      if (ctx.recheckProject && !await ctx.recheckProject()) return problem('changed','Project access changed.');
      ctx.signal?.throwIfAborted();
      const by=ctx.recheckProject?'user':'model';
      if (named?.name && by==='model' && (old?.by==='user' || !old?.name && before?.catalog.tags.length)) return problem('named','The user gave this work its name, so it stays.',{name:old?.name||before.catalog.tags[0]});
      const {category,tags,favorite}=labels||before?.catalog||empty, catalog={category,tags,favorite}, work=named?{...old,...named,...(named.name?{by}:{})}:old;
      const done=await write(k,row,a,current+1,catalog,work,edit);
      return done.ok?{ok:true,schema,ref:a.ref,run:row.run,catalog:{...catalog,revision:current+1,updated:done.updated},...(work?{work}:{}),scope:'catalog_only'}:done;
    });
    if (!edit) return commit();
    // Two windows can change the same work through different files. Check their shared history before the file revision.
    return runKeyedChain(trackChains,path.join(dir,'editions'),async()=>{
      const series=(await book()).series(), item=series.find(v=>v.ref===a.ref);
      if (!item || args.expectedFiling!==item.filing) return problem('conflict','Refresh before retrying.');
      if (edit.action==='join' && !series.some(v=>v.ref===edit.ref && v.file!==item.file && v.thread===item.thread && v.profile===item.profile && v.type===item.type))
        return problem('candidate','Select another work of the same kind.');
      return commit();
    });
  }
  // The person has seen that a job made nothing. Its line goes from the shelf, the record stays.
  async function putAway(args) {
    const row=ctx.recheckProject && args.track==='library' && await lookup(args.run);
    if (!row || HyperLinkReceipts.delivered(row) || HyperLinkThreads.pending.includes(row.state)) return problem('not_found','No such job.');
    const k=key(row);
    return runKeyedChain(trackChains,path.join(dir,prefix(k)),async()=>{
      const {work,revision}=await history(k,versions(await fsp.readdir(dir)).get(k)||[],row), {category,tags,favorite}=empty;
      if (!await ctx.recheckProject()) return problem('changed','Project access changed.');
      const done=work?.hidden?{ok:true}:await write(k,row,undefined,revision+1,{category,tags,favorite},{...work,hidden:true});
      return done.ok?{ok:true,schema,run:row.run,scope:'catalog_only'}:done;
    });
  }
  return {save,load,nameJob,putAway};
}
