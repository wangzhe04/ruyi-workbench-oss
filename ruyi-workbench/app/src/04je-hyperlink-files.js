// Ruyi HyperLink: from a reference back to a file.
// A studio file is found by its recorded path. A file of the project is found again by its digest: receipts keep no
// names, so a moved or renamed file is still the same one. Nothing is handed out before its bytes match the receipt.
const HyperLinkFiles=(()=>{
  const {digestPattern,bounded}=HyperLinkReceipts;
  const limit=128*1024*1024;
  const types={mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm',mkv:'video/x-matroska',avi:'video/x-msvideo',
    mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',opus:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',flac:'audio/flac',
    png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',
    txt:'text/plain; charset=utf-8',srt:'text/plain; charset=utf-8',vtt:'text/vtt; charset=utf-8',json:'application/json'};
  const extension=name=>(/\.([a-z0-9]{1,8})$/i.exec(name)||[])[1]?.toLowerCase()||'';
  const mimeOf=(name,kind)=>kind==='audio' && extension(name)==='webm'?'audio/webm':types[extension(name)]||'application/octet-stream';
  const playable=name=>/^(?:video|audio|image)\//.test(mimeOf(name));

  // A small JSON file below a folder. Advisory only: it can retire a spinner but never create a verified result.
  async function readJson(root,parts) {
    try {
      let dir=await fsp.realpath(root);
      for (const part of parts.slice(0,-1)) {
        dir=path.join(dir,part);
        const st=await fsp.lstat(dir);
        if (!st.isDirectory() || st.isSymbolicLink()) return;
      }
      const file=path.join(dir,parts.at(-1)), before=await fsp.lstat(file);
      if (!before.isFile() || before.nlink!==1 || before.size>4*1024*1024 || before.size<2) return;
      const handle=await fsp.open(file,'r');
      try {
        const after=await handle.stat();
        if (before.dev!==after.dev || before.ino!==after.ino || before.size!==after.size) return;
        const data=Buffer.alloc(after.size);
        if ((await handle.read(data,0,data.length,0)).bytesRead!==data.length) return;
        return JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''));
      } finally { await handle.close(); }
    } catch { return undefined; }
  }
  // The ordinary file behind a relative studio path. No link may stand anywhere below the studio.
  async function inStudio(root,relative) {
    const parts=relative.split('/'), name=parts.pop();
    let folder=await fsp.realpath(root);
    for (const part of parts) {
      folder=path.join(folder,part);
      const st=await fsp.lstat(folder);
      if (!st.isDirectory()||st.isSymbolicLink()) return null;
    }
    const file=path.join(folder,name), st=await fsp.lstat(file);
    return st.isFile() && st.nlink===1 && await fsp.realpath(file)===file ? {file,st} : null;
  }
  // The whole file, if it still has the recorded size and digest and nobody touched it while it was read.
  async function load({file,st:before},{bytes:size,sha256}) {
    if (!bounded(size,limit) || !size || before.size!==size) return null;
    const handle=await fsp.open(file,'r');
    try {
      const st=await handle.stat();
      if (st.dev!==before.dev || st.ino!==before.ino || st.size!==size || st.nlink!==1) return null;
      const bytes=Buffer.alloc(size);
      let count=0;
      while (count<bytes.length) {
        const part=await handle.read(bytes,count,bytes.length-count,count);
        if (!part.bytesRead) return null;
        count+=part.bytesRead;
      }
      const after=await handle.stat(), latest=await fsp.lstat(file);
      if (after.size!==bytes.length || after.nlink!==1 || !latest.isFile() || latest.dev!==after.dev || latest.ino!==after.ino ||
          after.mtimeMs!==st.mtimeMs || after.ctimeMs!==st.ctimeMs || HyperLinkReceipts.sha(bytes)!==sha256) return null;
      return bytes;
    } finally { await handle.close(); }
  }
  // Digest of a file of any size, without holding it in memory.
  async function digest(file,signal,collect) {
    const hash=crypto.createHash('sha256'), handle=await fsp.open(file,'r');
    let bytes=0;
    try {
      const first=await handle.stat(), buf=Buffer.alloc(256*1024);
      while (bytes<first.size) {
        signal?.throwIfAborted();
        const n=(await handle.read(buf,0,Math.min(first.size-bytes,buf.length),bytes)).bytesRead;
        if (!n) break;
        bytes+=n;
        hash.update(buf.subarray(0,n));
        collect?.(buf.subarray(0,n));
      }
      const last=await handle.stat();
      return {first,bytes,sha256:hash.digest('hex'),steady:first.mtimeMs===last.mtimeMs && last.size===bytes && bytes===first.size};
    } finally { await handle.close(); }
  }

  // ---- files of the project, by digest ----
  // Known places live in this process only. Nothing here is written down.
  const places=new Map();
  function remember(sha256,file) {
    places.delete(sha256);
    places.set(sha256,file);
    while (places.size>2048) places.delete(places.keys().next().value);
  }
  const contains=(root,file)=>{ const rel=path.relative(root,file); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel); };
  async function ordinary(file) {
    const st=await fsp.lstat(file).catch(()=>null);
    return st?.isFile() && st.nlink===1 ? st : null;
  }
  // Without a search: the place where this digest was last seen, if a file of that size is still there.
  async function known(sha256,bytes,roots) {
    const file=places.get(sha256), st=file && roots.some(root=>contains(root,file)) && await ordinary(file);
    return st && (bytes===undefined || st.size===bytes) ? {file,st} : null;
  }
  async function find({sha256,bytes,extensions},roots,signal) {
    if (!digestPattern.test(sha256)) return null;
    const seen=await known(sha256,bytes,roots);
    if (seen && (await digest(seen.file,signal)).sha256===sha256) return seen;
    const until=Date.now()+8000, queue=roots.map(dir=>({dir,depth:0}));
    let entries=0, budget=4*1024*1024*1024;
    while (queue.length && entries<40000 && Date.now()<until) {
      signal?.throwIfAborted();
      const {dir,depth}=queue.shift();
      for (const row of await fsp.readdir(dir,{withFileTypes:true}).catch(()=>[])) {
        if (++entries>=40000) break;
        const file=path.join(dir,row.name);
        if (row.isDirectory()) {
          if (depth<10 && !/^(?:\.|node_modules$|\$)/.test(row.name)) queue.push({dir:file,depth:depth+1});
          continue;
        }
        if (!row.isFile() || extensions && !extensions.includes(extension(row.name))) continue;
        const st=await ordinary(file);
        if (!st || !st.size || (bytes===undefined ? st.size>64*1024*1024 : st.size!==bytes) || (budget-=st.size)<0) continue;
        const sum=await digest(file,signal).catch(e=>{ if (e?.name==='AbortError') throw e; });
        if (sum?.sha256!==sha256) continue;
        remember(sha256,file);
        return {file,st};
      }
    }
    return null;
  }
  return Object.freeze({limit,extension,mimeOf,playable,readJson,inStudio,load,digest,remember,contains,known,find});
})();
