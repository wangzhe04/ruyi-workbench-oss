// Rebuildable process-local index for project summary queries. The filesystem
// is authoritative. Verify every filename and full file stamp per query, even
// after external writes. No directory watcher or on-disk permission cache.
const HyperLinkIndex=(()=>{
  const rows=new Map(), maxBytes=48*1024*1024, maxFiles=16384;
  let bytes=0;
  function forget(key) {
    const old=rows.get(key);
    if (old) { rows.delete(key); bytes-=old.bytes; }
  }
  function remember(key,entry) {
    forget(key);
    bytes+=entry.bytes;
    rows.set(key,entry);
    while (bytes>maxBytes || rows.size>maxFiles) forget(rows.keys().next().value);
  }
  function clear() {rows.clear();bytes=0;}
  function stamp(st) {
    return [st.dev,st.ino,st.size,st.mtimeNs,st.ctimeNs,st.birthtimeNs].join('/');
  }
  async function scan(dir,names,read,damaged,ctx) {
    const files=names.filter(name=>/^[a-f0-9]{32}\.json$/.test(name));
    // Two same-length, in-place writes can share the same filesystem tick
    // (notably on Windows). Re-read recent files until that tick has passed.
    // Never promote a previously cached, potentially ambiguous observation.
    const stableBefore=BigInt(Date.now()-2000)*1000000n;
    const result=new Map();
    let index=0;
    async function worker() {
      while (index<files.length) {
        ctx.signal?.throwIfAborted();
        const name=files[index++],id=name.slice(0,32),key=path.join(dir,name);
        const stat=await fsp.lstat(key,{bigint:true}).catch(e=>{ if (e.code!=='ENOENT') throw e; });
        if (!stat || !stat.isFile() || stat.nlink!==1n || stat.size<1n || stat.size>131072n) {
          forget(key);
          if (stat) result.set(id,damaged);
          continue;
        }
        const signature=stamp(stat);
        const entry=rows.get(key);
        const stable=stat.ctimeNs<stableBefore && stat.mtimeNs<stableBefore && stat.birthtimeNs<stableBefore;
        if (stable && entry?.signature===signature) {
          result.set(id,entry.value);
          continue;
        }
        const value=await read(dir,name,stat);
        if (value && value!==damaged && value.run===id) {
          if (stable) remember(key,{signature,bytes:Number(stat.size),value});
          else forget(key);
          result.set(id,value);
        } else {
          forget(key);
          if (value) result.set(id,damaged);
        }
      }
    }
    // Never dispatch one promise per file or monopolize the work pool.
    await Promise.all(Array.from({length:Math.min(16,files.length)},worker));
    return result;
  }
  return Object.freeze({scan,forget,clear});
})();
