// Restore upload custody/bridge used by the HTTP upload route and the warm runtime host.
// Ingestion, admission and activation stay with WorkDataSetup / WorkDataRuntimeHost.
const WorkDataRestoreUploads = ((io,p,c) => {
  const OWNER='restore-upload-owner.json',ID=/^[a-f0-9]{48}$/,SHA=/^[a-f0-9]{64}$/,brokers=new WeakSet(),grants=new WeakMap();
  const fail=name=>Object.assign(Error('work_data_upload.'+name),{code:'work_data_upload.'+name,apiCode:'work_data_upload.'+name,statusCode:409,retry:false});
  const hash=b=>c.createHash('sha256').update(b).digest('hex'),fold=v=>process.platform==='win32'?v.toLowerCase():v;
  const shape=(v,s)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')===s;
  const absolute=v=>typeof v==='string'&&v.length<=4096&&!/[\0\r\n]/.test(v)&&p.isAbsolute(v)&&p.resolve(v)===v&&p.parse(v).root!==v;
  const inside=(a,b)=>{const r=p.relative(fold(a),fold(b));return r===''||r!=='..'&&!r.startsWith('..'+p.sep)&&!p.isAbsolute(r);};
  const alias=st=>st.isSymbolicLink()||st.reparsePoint===true||typeof st.reparseTag==='number'&&st.reparseTag!==0;
  const identity=s=>({dev:String(s.dev),ino:String(s.ino)}),same=(a,b)=>a.dev===b.dev&&a.ino===b.ino;
  async function directory(root){const parsed=p.parse(root);let cursor=parsed.root;const rows=[];for(const part of ['',...root.slice(cursor.length).split(p.sep).filter(Boolean)]){if(part)cursor=p.join(cursor,part);const st=await io.lstat(cursor,{bigint:true});if(!st.isDirectory()||alias(st)||fold(await io.realpath(cursor))!==fold(cursor))throw fail('path_alias');rows.push({path:cursor,...identity(st)});}return rows;}
  function ownerCheck({base,root,ownership,assertExclusive}){if(!absolute(base)||!absolute(root)||inside(base,root)||inside(root,base)||!ownership||!Array.isArray(ownership.roots)||![base,root].every(x=>ownership.roots.some(y=>fold(y)===fold(x)))||typeof assertExclusive!=='function')throw fail('owner_required');return async()=>{if(await assertExclusive(ownership)!==true)throw fail('owner_required');};}
  async function capture(file,maximum,admit){await admit();const before=await io.lstat(file,{bigint:true});if(!before.isFile()||alias(before)||before.nlink!==1n||before.size<1n||before.size>BigInt(maximum)||fold(await io.realpath(file))!==fold(file))throw fail('file_invalid');const handle=await io.open(file,'r');let raw;try{const opened=await handle.stat({bigint:true});if(!same(identity(before),identity(opened)))throw fail('file_changed');raw=Buffer.alloc(Number(before.size)+1);let used=0;while(used<raw.length){const result=await handle.read(raw,used,raw.length-used,null);if(!result.bytesRead)break;used+=result.bytesRead;}const after=await handle.stat({bigint:true}),visible=await io.lstat(file,{bigint:true});if(used!==Number(before.size)||!visible.isFile()||alias(visible)||[opened,after,visible].some(st=>st.nlink!==1n||['dev','ino','size','mtimeNs','ctimeNs'].some(k=>st[k]!==before[k])))throw fail('file_changed');await admit();const bytes=Buffer.from(raw.subarray(0,used));return{bytes,identity:identity(after),size:used,sha256:hash(bytes)};}finally{if(raw)raw.fill(0);await handle.close();}}
  // `undo`: a file that could not be written completely (a full disk) is taken back, and nothing was accepted.
  async function write(file,bytes,admit,flush,{created=()=>{},undo=false}={}){await admit();let handle=null;
    try{handle=await io.open(file,'wx',0o600);created();try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}}
    catch(error){if(!undo)throw error;if(handle)try{await admit();await io.unlink(file);}catch{ /* an unlisted package; the next start sweeps it */ }throw Object.assign(fail('root_unavailable'),{cause:error});}
    await admit();await flush([p.dirname(file)]);await admit();}
  function validateHandoff(value,{base,jobId,nonce}){if(!shape(value,'base,bytes,file,identity,jobId,marker,nonce,root,rootIdentity,rootNonce,schema,sha256,uploadId')||value.schema!==1||value.base!==base||value.jobId!==jobId||value.nonce!==nonce||!ID.test(jobId)||!SHA.test(nonce)||!ID.test(value.uploadId)||!SHA.test(value.rootNonce)||!SHA.test(value.sha256)||!absolute(value.root)||!absolute(value.file)||inside(base,value.root)||inside(value.root,base)||value.file!==p.join(value.root,'restore-upload-'+value.uploadId+'.sealed')||!Number.isSafeInteger(value.bytes)||value.bytes<1||value.bytes>WorkDataRecovery.LIMITS.serialized||!shape(value.rootIdentity,'dev,ino')||![value.rootIdentity.dev,value.rootIdentity.ino].every(x=>typeof x==='string'&&/^\d+$/.test(x))||!shape(value.identity,'dev,ino')||!shape(value.marker,'dev,ino,sha256')||![value.identity.dev,value.identity.ino,value.marker.dev,value.marker.ino].every(x=>typeof x==='string'&&/^\d+$/.test(x))||!SHA.test(value.marker.sha256))throw fail('handoff_invalid');return value;}
  async function verifyHandoff(value,host){validateHandoff(value,host);const check=ownerCheck({...host,root:value.root});await check();const original=await directory(value.root);if(!same(original.at(-1),value.rootIdentity))throw fail('root_changed');const admit=async()=>{await check();if(JSON.stringify(await directory(value.root))!==JSON.stringify(original))throw fail('root_changed');};await admit();const marker=await capture(p.join(value.root,OWNER),16384,admit);try{if(!same(marker.identity,value.marker)||marker.sha256!==value.marker.sha256)throw fail('owner_changed');const data=JSON.parse(marker.bytes.toString('utf8'));if(!shape(data,'base,nonce,root,schema')||data.schema!==1||data.base!==host.base||data.root!==value.root||data.nonce!==value.rootNonce)throw fail('owner_changed');}finally{marker.bytes.fill(0);}const receipt=await capture(p.join(value.root,'handoff-'+host.jobId+'-'+host.nonce+'.json'),32768,admit);try{if(receipt.bytes.toString('utf8')!==JSON.stringify(value))throw fail('handoff_changed');}finally{receipt.bytes.fill(0);}const file=await capture(value.file,WorkDataRecovery.LIMITS.serialized,admit);try{if(!same(file.identity,value.identity)||file.size!==value.bytes||file.sha256!==value.sha256)throw fail('upload_changed');const text=file.bytes.toString('utf8');if(!Buffer.from(text).equals(file.bytes)||WorkDataRecovery.inspectSealed(text)!==true)throw fail('sealed_required');}finally{file.bytes.fill(0);}return true;}
  // 退役一个上传文件夹(155 号文 BS-03)。只认自己写的东西:标记里登记的就是这个文件夹,其余每一项都是普通文件、
  // 名字是本模块写出来的上传包。多一样别的(用户放的文件、目录、别名、交接记录)就整个不动。标记最后删,中断了下次还认得。
  // 有交接记录的一律留着:没做完的恢复还要靠它。调用方必须先拿到这个文件夹的独占权。
  const PACKAGE=/^restore-upload-[a-f0-9]{48}\.sealed$/;
  const ownMarker=(bytes,root)=>{let data;try{data=JSON.parse(bytes.toString('utf8'));}catch{return false;}
    return !!shape(data,'base,nonce,root,schema')&&data.schema===1&&absolute(data.base)&&typeof data.root==='string'&&fold(data.root)===fold(root)&&SHA.test(data.nonce);};
  const ownEntry=st=>st.isFile()&&!alias(st)&&st.nlink===1n;
  async function retire(root,{packages=false}={}){
    const names=await io.readdir(root);
    if(!names.includes(OWNER)||names.some(name=>name!==OWNER&&!(packages&&PACKAGE.test(name))))return false;
    await directory(root);
    for(const name of names)if(!ownEntry(await io.lstat(p.join(root,name),{bigint:true})))return false;
    const marker=await capture(p.join(root,OWNER),16384,async()=>{});
    try{if(!ownMarker(marker.bytes,root))return false;}finally{marker.bytes.fill(0);}
    for(const name of names)if(name!==OWNER)await io.unlink(p.join(root,name));
    await io.unlink(p.join(root,OWNER));await io.rmdir(root);return true;   // never recursive
  }
  // The same for the process 'exit' event, which allows only synchronous work: marker only, no packages.
  function retireEmptySync(root,sync){
    const names=sync.readdirSync(root),file=p.join(root,OWNER);
    if(names.length!==1||names[0]!==OWNER)return false;
    const st=sync.lstatSync(file,{bigint:true});
    if(!ownEntry(st)||st.size>16384n||!ownMarker(sync.readFileSync(file),root))return false;
    sync.unlinkSync(file);sync.rmdirSync(root);return true;
  }
  // With `prepare` the folder and its owner marker wait for the first valid package, so a
  // start that never uploads leaves nothing in TEMP. The caller already owns the name.
  async function create({base,root,ownership,assertExclusive,flush,prepare=null,maxBytes=WorkDataRecovery.LIMITS.serialized}={}){if(typeof flush!=='function'||prepare!==null&&typeof prepare!=='function'||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>WorkDataRecovery.LIMITS.serialized)throw fail('host_invalid');const check=ownerCheck({base,root,ownership,assertExclusive});await check();
    let original=null,nonce='',markerProof=null;
    const admit=async()=>{await check();if(!original||JSON.stringify(await directory(root))!==JSON.stringify(original))throw fail('root_changed');};
    const occupy=async(created,flushNew=flush)=>{
      original=await directory(root);if((await io.readdir(root)).length)throw fail('root_not_fresh');
      nonce=c.randomBytes(32).toString('hex');const markerFile=p.join(root,OWNER);
      await write(markerFile,Buffer.from(JSON.stringify({schema:1,base,root,nonce})),admit,flushNew,{created});
      const marker=await capture(markerFile,16384,admit);markerProof={...marker.identity,sha256:marker.sha256};marker.bytes.fill(0);
    };
    async function open(){
      if(markerProof)return;
      if(!prepare)return occupy();
      let made=false,marked=false;
      try{await prepare();made=true;await occupy(()=>{marked=true;},directories=>flush(directories,{preparing:true}));}
      catch(error){
        original=null;markerProof=null;
        if(error?.helperMayStillRun===true||error?.ownershipRetained===true)throw error;
        // Nothing was accepted yet. Take back only what this call made, so a retry starts clean: the folder
        // (exclusive mkdir) and the marker (exclusive create), which a full disk leaves empty or half written.
        if(made)try{await directory(root);if(marked)await io.unlink(p.join(root,OWNER));await io.rmdir(root);}catch{ /* anything else in it stays */ }
        throw Object.assign(fail('root_unavailable'),{cause:error});
      }
    }
    if(!prepare)await open();
    const uploads=new Map();let chain=Promise.resolve(),api,reservations=0;const serial=work=>{const next=chain.catch(()=>{}).then(work);chain=next.catch(()=>{});return next;};
    async function recheck(row){const actual=await capture(row.file,maxBytes,admit);try{if(!same(actual.identity,row.identity)||actual.size!==row.size||actual.sha256!==row.sha256)throw fail('upload_changed');}finally{actual.bytes.fill(0);}}
    api=Object.freeze({async put(bytes){if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>maxBytes)throw fail('capacity');if(uploads.size+reservations>=32)throw fail('capacity');reservations++;let owned;try{owned=Buffer.from(bytes);}catch(error){reservations--;throw error;}return serial(async()=>{try{await check();const text=owned.toString('utf8');if(!Buffer.from(text).equals(owned)||WorkDataRecovery.inspectSealed(text)!==true)throw fail('sealed_required');await open();await admit();const id=c.randomBytes(24).toString('hex'),file=p.join(root,'restore-upload-'+id+'.sealed');await write(file,owned,admit,flush,{undo:true});const selected=await capture(file,maxBytes,admit);try{if(!selected.bytes.equals(owned))throw fail('upload_changed');uploads.set(id,{id,file,identity:selected.identity,size:selected.size,sha256:selected.sha256});return id;}finally{selected.bytes.fill(0);}}finally{owned.fill(0);reservations--;}});},resolveUpload(id,{jobId}={}){return serial(async()=>{if(!ID.test(id)||!ID.test(jobId)||!uploads.has(id))throw fail('grant_unavailable');const row=uploads.get(id);await recheck(row);const grant=Object.freeze({});grants.set(grant,{broker:api,row,jobId,handed:null});return grant;});},handoff(grant,{jobId,nonce:workerNonce,base:requestedBase}){return serial(async()=>{const known=grants.get(grant);if(!known||known.broker!==api||known.jobId!==jobId||requestedBase!==base||!SHA.test(workerNonce))throw fail('grant_unavailable');await recheck(known.row);if(known.handed){if(known.handed.nonce!==workerNonce)throw fail('grant_consumed');return known.handed;}const row=known.row,value=Object.freeze({schema:1,base,root,rootIdentity:Object.freeze({dev:original.at(-1).dev,ino:original.at(-1).ino}),rootNonce:nonce,uploadId:row.id,jobId,nonce:workerNonce,file:row.file,identity:Object.freeze({...row.identity}),bytes:row.size,sha256:row.sha256,marker:Object.freeze({...markerProof})});validateHandoff(value,{base,jobId,nonce:workerNonce});await write(p.join(root,'handoff-'+jobId+'-'+workerNonce+'.json'),Buffer.from(JSON.stringify(value)),admit,flush);await recheck(row);known.handed=value;return value;});}});brokers.add(api);return api;}
  return Object.freeze({create,retire,retireEmptySync,isBroker:value=>brokers.has(value),ownsGrant:(value,{uploadId,jobId})=>{const known=grants.get(value);return!!known&&known.row.id===uploadId&&known.jobId===jobId;},validateHandoff,verifyHandoff});
})(require('node:fs/promises'),require('node:path'),require('node:crypto'));
