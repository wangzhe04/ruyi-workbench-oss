// Fresh maintenance-worker composition. Caller owns drain, OS ownership, durable
// full backup and maintenance intent. This module never rebinds warm globals.
const WorkDataMigrationHost = ((io,p,c) => {
  const fail=(suffix,details={})=>{throw Object.assign(Error('work_data_migration_host.'+suffix),{code:'work_data_migration_host.'+suffix,apiCode:'work_data_migration_host.'+suffix,statusCode:409,...details});};
  const hash=bytes=>c.createHash('sha256').update(bytes).digest('hex');
  const key=name=>process.platform==='win32'?name.toLowerCase():name;
  const inside=(root,name)=>{const rel=p.relative(key(root),key(name));return rel===''||rel!=='..'&&!rel.startsWith('..'+p.sep)&&!p.isAbsolute(rel);};
  const relative=name=>typeof name==='string'&&name&&!name.includes('\\')&&!p.isAbsolute(name)&&name.split('/').every(part=>part&&part!=='.'&&part!=='..'&&!/[<>:"|?*\x00-\x1f]/.test(part)&&!/[. ]$/.test(part));
  const strict=bytes=>{const text=bytes.toString('utf8');if(!Buffer.from(text).equals(bytes))fail('utf8_invalid');return text;};
  const nativeScope=name=>{const folded=key(name);return folded==='migrations/skill-backup-bindings-v2.sealed'||folded==='migrations/skill-backups'||folded.startsWith('migrations/skill-backups/')||folded==='.work-data/skill-backups'||folded.startsWith('.work-data/skill-backups/');};
  function classify(name,legacy,directory=false){
    const folded=key(name);
    if(directory&&/^media-derived-v1(?:\/|$)/i.test(name)){
      if(/^media-derived-v1(?:\/[a-f0-9]{32})?$/.test(name))return {kind:'media-directory'};
      fail('special_owner_required',{file:name});
    }
    if(nativeScope(name))return {kind:'special-backup'};
    // Data-root policy (01aa rootScope): regenerable/out-of-band trees and crash
    // leftovers stay in the source root and never enter the new generation.
    const scoped=WorkDataTree.rootScope.classify(name,{base:legacy});if(scoped)return {kind:'excluded',scope:scoped};
    if(/(?:\.corrupt(?:[.-]|$)|\.tmp(?:[.-]|$)|\.sealed-stage-|\.work-data-stage-|\.migration-codec-|\.sealed-stage$)/.test(folded))fail('special_owner_required',{file:name});
    // The tree census supplies this flag; a file cannot borrow directory admission.
    if(directory&&/^sessions\/_fulltext-index-v1(?:\/|$)/.test(folded)){
      if(folded==='sessions/_fulltext-index-v1')return {kind:'fulltext-directory'};
      let descriptor;try{descriptor=WorkDataMigrationCodecs.describe(name+'/manifest.json');}catch{}
      if(descriptor?.family==='session-fulltext-manifest')return {kind:'fulltext-directory'};
      fail('special_owner_required',{file:name});
    }
    if(legacy&&['runtime.json','mcp-host-v1.json'].includes(folded))return {kind:'stable-owner'};
    if(folded==='.work-data'||folded.startsWith('.work-data/')){
      if(legacy&&(folded==='.work-data'||folded==='.work-data/generations'||folded==='.work-data/active-v1.json'||folded==='.work-data/maintenance-v1.json'||folded==='.work-data/maintenance-result-v1.json'||/^\.work-data\/generations\/[a-f0-9]{48}(?:\/|$)/.test(folded)))return {kind:'stable-owner'};
      fail('special_owner_required',{file:name});
    }
    try{const descriptor=WorkDataMigrationCodecs.describe(name);if(descriptor.codec==='special-owner-required'){
      if(key(name).endsWith('.prevbody'))return {kind:'retained',descriptor:WorkDataMigrationCodecs.describeRetained(name)};
      fail('special_owner_required',{file:name});
    }return {kind:'codec',descriptor};}catch(error){if(error?.code!=='work_data_migration.path_unmapped')throw error;}
    if(key(name).endsWith('.prevbody'))fail('special_owner_required',{file:name});
    const retained=new RegExp('^(.*\\.(?:json|md|ndjson|gz))[^/]+$',process.platform==='win32'?'i':'').exec(name);
    if(retained){let owner;try{owner=WorkDataMigrationCodecs.describe(retained[1]);}catch(error){if(error?.code!=='work_data_migration.path_unmapped')throw error;}if(owner)fail('special_owner_required',{file:name});}
    return {kind:folded==='config.json'?'config':'raw'};
  }
  // Replace only top-level flag value spans. Unrelated numeric spellings,
  // duplicate keys, whitespace and credential references retain their raw text.
  function configMirror(text,enabled){
    let parsed;try{parsed=JSON.parse(text.replace(/^\uFEFF/,''));}catch{fail('config_invalid');}
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))fail('config_invalid');
    const spans=[];let pos=0;const ws=()=>{while(/\s/.test(text[pos]||'')&&pos<text.length)pos++;};
    const stringEnd=start=>{let cursor=start+1;for(;cursor<text.length;cursor++){if(text[cursor]==='\\'){cursor++;continue;}if(text[cursor]==='"')return cursor+1;}fail('config_invalid');};
    ws();if(text[pos++]!=='{')fail('config_invalid');ws();
    while(text[pos]!=='}'){
      if(text[pos]!=='"')fail('config_invalid');const begin=pos;pos=stringEnd(pos);const name=JSON.parse(text.slice(begin,pos));ws();if(text[pos++]!==':')fail('config_invalid');ws();const valueStart=pos;let depth=0;
      for(;pos<text.length;pos++){const ch=text[pos];if(ch==='"'){pos=stringEnd(pos)-1;continue;}if(ch==='{'||ch==='[')depth++;else if(ch==='}'||ch===']'){if(depth===0)break;depth--;}else if(ch===','&&depth===0)break;}
      let end=pos;while(end>valueStart&&/\s/.test(text[end-1]))end--;if(name==='workDataEncryptionV1')spans.push([valueStart,end]);
      if(text[pos]===','){pos++;ws();}else if(text[pos]!=='}')fail('config_invalid');
    }
    const value=enabled?'true':'false';if(spans.length){for(const[start,end]of spans.reverse())text=text.slice(0,start)+value+text.slice(end);return text;}
    return text.slice(0,pos)+(Object.keys(parsed).length?',':'')+'"workDataEncryptionV1":'+value+text.slice(pos);
  }
  function create({base,ownership,assertExclusive,assertExclusiveSync,preservedRead,manifest,protector,assertDurableBackup,assertIntent,onCandidate,onKeyReady,onSpecialPrepared,onSpecialReady,specialOwnerFactory,uploadsOwnerFactory,uploadsRestoreFactory,assertSpecialCoverage,maintenanceResultOwner,writeJson,limits={}}={}){
    if(typeof base!=='string'||!p.isAbsolute(base)||!ownership||!Array.isArray(ownership.roots)||!ownership.roots.some(root=>key(p.resolve(root))===key(p.resolve(base)))
      ||[assertExclusive,assertDurableBackup,assertIntent,onCandidate,onKeyReady,specialOwnerFactory,assertSpecialCoverage,writeJson].some(fn=>typeof fn!=='function')
      ||!manifest||['readActive','prepare','commit'].some(name=>typeof manifest[name]!=='function')||!protector)fail('host_invalid');
    if(assertExclusiveSync!==undefined&&typeof assertExclusiveSync!=='function')fail('host_invalid');
    if(uploadsOwnerFactory!==undefined&&typeof uploadsOwnerFactory!=='function')fail('host_invalid');
    if(uploadsRestoreFactory!==undefined&&typeof uploadsRestoreFactory!=='function')fail('host_invalid');
    if(onSpecialPrepared!==undefined&&typeof onSpecialPrepared!=='function')fail('host_invalid');
    if(onSpecialReady!==undefined&&typeof onSpecialReady!=='function')fail('host_invalid');
    if(preservedRead!==undefined&&(preservedRead?.profile!=='bounded-native-v1'||typeof preservedRead.capturePreserved!=='function'||typeof WorkDataTree.createPreserved!=='function'))fail('preserved_reader_invalid');
    base=p.resolve(base);const candidatePlans=new WeakMap(),tree=WorkDataTree.create(limits),sourceTree=preservedRead===undefined?tree:WorkDataTree.createPreserved({capturePreserved:preservedRead.capturePreserved,ownership,assertExclusive,assertExclusiveSync,limits,candidateAuthority:(candidate,root)=>{const plan=candidatePlans.get(candidate);if(!plan||!busy||key(p.resolve(root))!==key(base)||typeof assertExclusiveSync!=='function'||assertExclusiveSync(ownership)!==true||typeof manifest.candidateBoundary!=='function')fail('candidate_invalid');return manifest.candidateBoundary(candidate,plan.sourceProof);}}),issued=new WeakMap(),published=new WeakMap();let busy=false;
    const admission=async()=>{if(await assertExclusive(ownership)!==true)fail('ownership_required');};
    // A preserved source lease can fail to close. Keep its primary failure,
    // even when falsy, and never convert uncertain cleanup into a safe release.
    const sourceUnknown = value => {
      const active=new Set(),done=new Set();let visited=0;
      // Shared completed evidence is a DAG; only a back edge is a cycle.
      const visit=item=>{
        if(item===null||!['object','function'].includes(typeof item))return false;
        if(require('node:util').types.isProxy(item))return true;
        if(active.has(item))return true;if(done.has(item))return false;
        if(++visited>64)return true;active.add(item);
        if(Array.isArray(item)) {
          const length=Object.getOwnPropertyDescriptor(item,'length');if(!length||!Object.hasOwn(length,'value')||length.value>64)return true;
          for(let index=0;index<length.value;index++){const entry=Object.getOwnPropertyDescriptor(item,String(index));if(!entry||!Object.hasOwn(entry,'value')||visit(entry.value))return true;}
        }
        let current=item;
        for(let depth=0;current!==null;depth++) {
          if(depth>=8||require('node:util').types.isProxy(current))return true;
          for(const name of ['helperMayStillRun','cause','errors']) {
            const descriptor=Object.getOwnPropertyDescriptor(current,name);if(!descriptor)continue;
            if(!Object.hasOwn(descriptor,'value'))return true;
            if(name==='helperMayStillRun'){if(descriptor.value!==false&&descriptor.value!==undefined)return true;}
            else if(name==='cause'){if(visit(descriptor.value))return true;}
            else if(descriptor.value!==undefined) {
              const list=descriptor.value;if(!Array.isArray(list)||require('node:util').types.isProxy(list))return true;
              const length=Object.getOwnPropertyDescriptor(list,'length');if(!length||!Object.hasOwn(length,'value')||length.value>64)return true;
              for(let index=0;index<length.value;index++){const entry=Object.getOwnPropertyDescriptor(list,String(index));if(!entry||!Object.hasOwn(entry,'value')||visit(entry.value))return true;}
            }
          }
          current=Object.getPrototypeOf(current);
        }
        active.delete(item);done.add(item);return false;
      };
      try{return visit(value);}catch{return true;}
    };
    const sourceFailure=(primary,failed,errors,releaseFailed)=>{
      const causes=[...(failed?[primary]:[]),...errors],code='work_data_migration_host.source_cleanup';
      return Object.assign(new AggregateError(causes,code,{cause:causes[0]}),{code,apiCode:code,statusCode:503,cleanupFailed:true,ownershipRetained:true,helperMayStillRun:releaseFailed||sourceUnknown(causes)});
    };
    // Observe rejection only for a descriptor-checked native Promise. Calling
    // even the intrinsic then on an unchecked Promise runs constructor/species.
    // Observation never makes a non-void synchronous release an accepted close.
    function observeSourcePromise(value){
      const types=require('node:util').types;
      try{
        if(types.isProxy(value)||!types.isPromise(value))return;
        const data=(object,name)=>{
          let found=false,result;const seen=new Set();
          for(let depth=0;object!==null;depth++){
            if(depth>=8||types.isProxy(object)||seen.has(object))throw new Error('source_promise_untrusted');seen.add(object);
            const descriptor=Object.getOwnPropertyDescriptor(object,name);
            if(!found&&descriptor){if(!Object.hasOwn(descriptor,'value'))throw new Error('source_promise_untrusted');found=true;result=descriptor.value;}
            object=Object.getPrototypeOf(object);
          }
          if(!found)throw new Error('source_promise_untrusted');return result;
        };
        const ctor=data(value,'constructor'),then=data(value,'then'),nativeText=fn=>Function.prototype.toString.call(fn);
        if(typeof ctor!=='function'||typeof then!=='function'||types.isProxy(ctor)||types.isProxy(then)
          ||nativeText(ctor)!=='function Promise() { [native code] }'||nativeText(then)!=='function then() { [native code] }')return;
        const species=Object.getOwnPropertyDescriptor(ctor,Symbol.species);
        if(!species)return;
        if(Object.hasOwn(species,'value')){if(species.value!==undefined&&species.value!==null&&species.value!==ctor)return;}
        else if(typeof species.get!=='function'||types.isProxy(species.get)||species.set!==undefined
          ||nativeText(species.get)!=='function get [Symbol.species]() { [native code] }')return;
        Reflect.apply(then,value,[()=>{},()=>{}]);
      }catch{/* Untrusted promises remain unobserved and the release remains uncertain. */}
    }
    function closeSource(value,primary,failed){
      const errors=[];let releaseFailed=false;
      try{const result=value.release();if(result!==undefined){
        observeSourcePromise(result);
        releaseFailed=true;throw new Error('source_release_unproven');
      }}catch(cause){releaseFailed=true;errors.push(cause);}
      if(errors.length)throw sourceFailure(primary,failed,errors,releaseFailed);
      if(failed)throw primary;
    }
    async function usingSource(value,work){
      if(preservedRead===undefined){try{return await work(value);}finally{value.release();}}
      let result,primary,failed=false;try{result=await work(value);}catch(cause){failed=true;primary=cause;}
      closeSource(value,primary,failed);return result;
    }
    async function usingPlanSource(plan,release,work){
      if(preservedRead===undefined)return work();
      let result,primary,failed=false;try{result=await work();}catch(cause){failed=true;primary=cause;}
      if(release()&&plan.sourceCapture){const source=plan.sourceCapture;plan.sourceCapture=null;closeSource(source,primary,failed);}
      else if(failed)throw primary;return result;
    }
    const current=async expected=>{await admission();const actual=await manifest.readActive();if(actual.proof.raw!==expected.proof.raw||actual.proof.sha256!==expected.proof.sha256)fail('manifest_changed');if(actual.id!==null&&!/^[a-f0-9]{48}$/.test(actual.id||''))fail('authority_root_invalid');const root=actual.id===null?base:p.join(base,'.work-data','generations',actual.id);if(key(p.resolve(actual.root))!==key(root))fail('authority_root_invalid');return actual;};
    const run=async work=>{if(busy)fail('busy');busy=true;try{await admission();return await work();}finally{busy=false;}};
    async function acceptIntent(value){const owned=value?.ownedFile;if(!owned||owned.name!=='.work-data/maintenance-v1.json'||!/^[a-f0-9]{64}$/.test(owned.sha256||'')||!owned.identity)fail('intent_receipt_invalid');
      const file=p.join(base,...owned.name.split('/')),stat=await io.lstat(file,{bigint:true});if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size>1048576n||String(stat.dev)!==String(owned.identity.dev)||String(stat.ino)!==String(owned.identity.ino))fail('intent_changed');
      const handle=await io.open(file,'r'),scratch=Buffer.alloc(65536),digest=c.createHash('sha256');let bytes=0;try{const opened=await handle.stat({bigint:true});if(String(opened.dev)!==String(stat.dev)||String(opened.ino)!==String(stat.ino)||opened.nlink!==1n)fail('intent_changed');for(;;){const part=await handle.read(scratch,0,Math.min(scratch.length,1048576-bytes+1),null);if(!part.bytesRead)break;bytes+=part.bytesRead;if(bytes>1048576)fail('intent_changed');digest.update(scratch.subarray(0,part.bytesRead));}const after=await handle.stat({bigint:true});if(bytes!==Number(stat.size)||after.mtimeNs!==opened.mtimeNs||after.ctimeNs!==opened.ctimeNs||digest.digest('hex')!==owned.sha256)fail('intent_changed');}finally{scratch.fill(0);await handle.close();}
      return Object.freeze({name:owned.name,sha256:owned.sha256,identity:String(stat.dev)+':'+String(stat.ino)});}
    const receipt=expected=>Object.freeze({...expected,proof:Object.freeze({...expected.proof})});
    async function assertPlanIntent(plan){
      await admission();
      const [dev,ino]=plan.intent.identity.split(':');
      await acceptIntent({ownedFile:{name:plan.intent.name,sha256:plan.intent.sha256,identity:{dev,ino}}});
      await admission();
      return true;
    }
    async function capturePlanBase(plan){return sourceTree.capture(base,typeof manifest.candidateBoundary === "function" ? plan.candidate || undefined : undefined);}
    async function checkSource(plan){
      await current(plan.expected);await assertPlanIntent(plan);
      return usingSource(await capturePlanBase(plan),snapshot=>validateSource(plan,snapshot));
    }
    async function validateSource(plan,snapshot){
        const files=new Map(plan.sourceProof.sourceFiles.map(row=>[key(row.path),row])),dirs=new Map(plan.sourceProof.sourceDirectories.map(row=>[key(row.path),row]));
        for(const {before,after} of plan.specialDeltas||[]){
          if(before)(before.dir?dirs:files).delete(key(before.path));
          if(after)(after.dir?dirs:files).set(key(after.path),after);
        }
        const candidate=name=>plan.candidate&&inside(plan.candidate.root,p.join(base,...name.split('/')));
        for(const file of snapshot.files){const prior=files.get(key(file.path));if(candidate(file.path))continue;
          const owned=plan.specialFiles?.get(key(file.path));if(owned){const stat=await io.lstat(p.join(base,...file.path.split('/')),{bigint:true});if(owned.sha256!==file.sha256||owned.identity!==String(stat.dev)+':'+String(stat.ino))fail('special_owner_changed');continue;}
          if(key(file.path)===key(plan.intent.name)){if(file.sha256!==plan.intent.sha256)fail('intent_changed');continue;}
          if(!prior||prior.sha256!==file.sha256)fail('source_changed',{file:file.path});const stat=await io.lstat(p.join(base,...file.path.split('/')),{bigint:true});if(prior.identity!==String(stat.dev)+':'+String(stat.ino)||prior.mtimeNs!==String(stat.mtimeNs)||prior.ctimeNs!==String(stat.ctimeNs))fail('source_changed',{file:file.path});files.delete(key(file.path));
        }
        for(const row of files.values())fail('source_changed',{file:row.path});
        for(const name of ['',...snapshot.directories]){const prior=dirs.get(key(name));if(candidate(name))continue;
          const owned=plan.specialDirectories?.get(key(name));if(owned){const stat=await io.lstat(p.join(base,...name.split('/')),{bigint:true});if(owned.identity!==String(stat.dev)+':'+String(stat.ino))fail('special_owner_changed');continue;}
          if(!prior){if(name==='.work-data'||name==='.work-data/generations'||plan.special&&name==='migrations')continue;fail('source_changed',{file:name});}
          const stat=await io.lstat(p.join(base,...name.split('/')),{bigint:true});if(prior.identity!==String(stat.dev)+':'+String(stat.ino))fail('source_changed',{file:name});dirs.delete(key(name));
        }
        for(const row of dirs.values())fail('source_changed',{file:row.path});
    }
    function acceptSpecialDelta(plan,deltas){
      if(!Array.isArray(deltas)||!deltas.length)fail('special_owner_change_proof_required');
      const originals=new Map([...plan.sourceProof.sourceFiles,...plan.sourceProof.sourceDirectories].map(row=>[key(row.path),row]));
      const seen=new Set();
      for(const delta of deltas){
        const {before,after}=delta,name=before?.path||after?.path;
        const folded=typeof name==='string'?key(name):'';
        const validScope=folded.startsWith('.work-data/skill-backups/')||plan.legacySpecial&&
          (folded==='.work-data/skill-backups'||folded==='migrations/skill-backups'||folded.startsWith('migrations/skill-backups/'));
        if(!relative(name)||!validScope||seen.has(folded)
          ||before&&after&&key(before.path)!==key(after.path))fail('special_owner_changed');
        seen.add(key(name));
        const original=originals.get(key(name));
        if(Boolean(original)!==Boolean(before)||before&&(original.identity!==before.identity||Boolean(original.sha256)===before.dir
          ||!before.dir&&['sha256','mtimeNs','ctimeNs'].some(field=>original[field]!==before[field])))fail('special_owner_changed');
      }
      plan.specialDeltas=deltas;
    }
    async function verifySpecialSource(plan){
      if(typeof plan.special.capturePortable!=='function')fail('special_owner_change_proof_required');
      await usingSource(await capturePlanBase(plan),async complete=>{
        await validateSource(plan,complete);
        const candidate=name=>plan.candidate&&inside(plan.candidate.root,p.join(base,...name.split('/')));
        const files=complete.files.filter(row=>!candidate(row.path)),directories=complete.directories.filter(name=>!candidate(name));
        const source=WorkDataRecovery.skillBackupSource(files,directories);
        if(source.sourcePath!==plan.specialCoverage.sourcePath||source.sourceSha256!==plan.specialCoverage.sourceSha256)fail('special_owner_changed');
        const physicalRows=new Map(complete.files.map(row=>[row.path,row]));
        const readCaptured=async(row,d)=>{
          // The capsule owner passes authenticated embedded provenance as
          // independent bytes. It cannot reopen the enclosing archive as text.
          if(physicalRows.get(row.path)?.data!==row.data){
            if(typeof plan.special.readInlineProvenance!=='function')fail('special_owner_change_proof_required');
            return plan.special.readInlineProvenance(row.data,d);
          }
          const file=p.join(base,...row.path.split('/'));let authenticated=false;
          const text=await WorkDataStore.createText({...d,file:()=>file,maxPlaintextBytes:d.maxPlaintextBytes||256*1024*1024,
            ...(preservedRead===undefined?{}:{capturedFile:()=>WorkDataTree.borrowCapturedFile(complete,file,ownership,{maxBytes:256*1024*1024})}),
            keys:plan.keys,enabled:()=>false,writeJson,validateSealedText:()=>{authenticated=true;return true;}}).read();
          return{text,authenticated};
        };
        const verifyPortable=async()=>{
          const portable=await plan.special.capturePortable({files,directories,source,readCaptured,expected:plan.expected});
          await usingSource(portable,async()=>{
            const value=JSON.parse(strict(portable.data));
            const catalog=value.records.some(row=>row.kind==='catalog');
            const legacyNative=plan.legacySpecial&&!catalog&&value.rawTrees?.length&&value.rawTrees.every(row=>key(row.path).startsWith('migrations/skill-backups/'))
              &&!value.originals?.length&&!value.terminalCapsules?.length&&!value.settledRepresentations?.length;
            if((plan.legacySpecial?!legacyNative:!catalog)||portable.profile.originalObjects!==plan.specialCoverage.originalObjects
              ||(!plan.nonemptySpecial&&value.records.some(row=>row.kind==='history'||row.kind==='binding'&&row.value.entries.length)))fail('special_owner_change_proof_required');
            if(plan.nonemptySpecial&&portable.nativeWitnessSha256!==plan.specialCoverage.portableSha256)fail('special_owner_changed');
          });
        };
        if(preservedRead===undefined){
          await verifyPortable();await sourceTree.verify(complete);
        }else{
          // The capsule reader authenticates several files from this same
          // immutable source. Close the whole-tree proof before conversion.
          await WorkDataTree.readCapturedScope(complete,ownership,verifyPortable);
        }
        await validateSource(plan,complete);
      });
    }
    function codecGrant(plan,captured) {
      // 151 阶段 3D:按折叠后的路径建一次索引(原来每次授予都线性扫两份清单,10 万文件是平方级)。
      // 同名折叠冲突在普查里已被拒(namespace_conflict),所以「第一个命中」与原来的 find 语义一致。
      const index=rows=>{const map=new Map();for(const row of rows){const folded=key(row.path);if(!map.has(folded))map.set(folded,row);}return map;};
      const priors=index(plan.sourceProof.sourceFiles),capturedRows=index(captured.files);
      return async file=>{
        if(typeof file!=='string'||!p.isAbsolute(file)||!inside(plan.expected.root,file))fail('source_changed');
        const name=p.relative(base,file).split(p.sep).join('/'),relative=p.relative(captured.root,file).split(p.sep).join('/');
        const prior=priors.get(key(name));
        const row=capturedRows.get(key(relative));
        if(!prior||!row||prior.sha256!==row.sha256)fail('source_changed',{file:name});
        const stat=await io.lstat(file,{bigint:true});
        if(prior.identity!==String(stat.dev)+':'+String(stat.ino)||prior.mtimeNs!==String(stat.mtimeNs)||prior.ctimeNs!==String(stat.ctimeNs))
          fail('source_changed',{file:name});
        return WorkDataTree.borrowCapturedFile(captured,file,ownership,{maxBytes:256*1024*1024});
      };
    }
    // A legacy source contains the shadow and the intent. Each read therefore
    // retains its own whole-base scope around the source-only part of the codec.
    function codecSourceScope(plan){
      if(preservedRead===undefined)return {};
      return {withSourceReadScope:async work=>{
        await current(plan.expected);await assertPlanIntent(plan);
        return usingSource(await capturePlanBase(plan),async captured=>{
          await validateSource(plan,captured);
          const result=await WorkDataTree.readCapturedScope(captured,ownership,()=>work(codecGrant(plan,captured)));
          await validateSource(plan,captured);return result;
        });
      }};
    }
    // 151 阶段 3D(150 号文 W11):旧的明文根(第 0 代)以前对每一个编解码行各做一遍整根捕获+整根复核
    // (每行两次整根原生普查,1 万个会话就是 2 万次整根普查)。这里改成整轮只捕获一次:候选代已经分配,
    // 捕获带着候选边界(候选子树只作为一个不透明的边界对象出现,循环里写进候选的东西不改变这份证明);
    // 循环前做一次 validateSource,全部读取在同一个 readCapturedScope 里,作用域结束时整根复核一次,
    // 复核不过就抛错 —— 与已发布代的分支(下面)同一种「一次捕获、离开前闭合整份物理证明」的形状。
    // 循环里只有候选子树被写入;源根其余部分(含意向文件)在循环中不变,变了就在最后的复核里被拒。
    function legacyTransformSourceScope(plan,work){
      return (async()=>{
        await current(plan.expected);await assertPlanIntent(plan);
        return usingSource(await capturePlanBase(plan),async captured=>{
          await validateSource(plan,captured);
          const grant=codecGrant(plan,captured);
          const result=await WorkDataTree.readCapturedScope(captured,ownership,()=>work({
            withSourceReadScope:async read=>{await current(plan.expected);await assertPlanIntent(plan);return read(grant);},
          }));
          // v2(审查):不再在这里第二次 validateSource —— 它核对的仍是同一份内存捕获。离开 readCapturedScope 时
          // 已对源根做了整根复核(与捕获逐项比对身份、大小、哈希,并比对原生指纹),源根的任何变化都在那里被拒。
          return result;
        });
      })();
    }
    function transformSourceScope(plan,work){
      if(preservedRead!==undefined&&plan.expected.id===null&&plan.candidate&&typeof manifest.candidateBoundary==='function')return legacyTransformSourceScope(plan,work);
      if(preservedRead===undefined||plan.expected.id===null)return work(codecSourceScope(plan));
      // A published generation is disjoint from all writes in this loop. Use
      // its existing capture and close the full physical proof before advancing.
      const grant=codecGrant(plan,plan.sourceCapture);
      return WorkDataTree.readCapturedScope(plan.sourceCapture,ownership,()=>work({
        withSourceReadScope:async read=>{
          await current(plan.expected);await assertPlanIntent(plan);
          return read(grant);
        },
      }));
    }
    async function writeNew(file,data){const handle=await io.open(file,'wx',0o600);try{await handle.writeFile(data);await handle.sync();}finally{await handle.close();}}
    async function emptyStoreProof(plan){
      const prefix='.work-data/skill-backups',root=p.join(base,...prefix.split('/')),snapshot=await tree.capture(root);try{
        // The ordinary host can prove only the newly owned empty V3 store.
        // Existing original objects and historical controls require the complete
        // portable/closed-census owner adapter before any transition mutation.
        if(snapshot.files.some(row=>row.path!=='relocation-v1.sealed')||snapshot.directories.some(name=>name!=='objects-v1'))fail('special_owner_change_proof_required');
        plan.specialFiles=new Map();plan.specialDirectories=new Map();
        for(const file of snapshot.files){const name=prefix+'/'+file.path,stat=await io.lstat(p.join(base,...name.split('/')),{bigint:true});plan.specialFiles.set(key(name),{sha256:file.sha256,identity:String(stat.dev)+':'+String(stat.ino)});}
        for(const relative of ['',...snapshot.directories]){const name=relative?prefix+'/'+relative:prefix,stat=await io.lstat(p.join(base,...name.split('/')),{bigint:true});plan.specialDirectories.set(key(name),{identity:String(stat.dev)+':'+String(stat.ino)});}
      }finally{snapshot.release();}
    }
    function targetEntry(plan,name,sha256){if(plan.targetHashes.has(key(name)))fail('target_conflict',{file:name});plan.targetHashes.set(key(name),{path:name,sha256});const pieces=name.split('/');pieces.pop();while(pieces.length){plan.targetDirectories.add(key(pieces.join('/')));pieces.pop();}}
    async function plannedWrite(plan,name,data){if(!relative(name)||plan.targetHashes.has(key(name)))fail('target_conflict',{file:name});const file=p.join(plan.candidate.root,...name.split('/'));await io.mkdir(p.dirname(file),{recursive:true});if(key(await io.realpath(p.dirname(file)))!==key(p.dirname(file)))fail('target_alias');await writeNew(file,data);targetEntry(plan,name,hash(data));}
    async function verifyDomain(plan,rows){
      const canonical=new Map(),decoded=new Map();
      const add=id=>{if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(id)||canonical.has(key(id))&&canonical.get(key(id))!==id)fail('session_owner_required');canonical.set(key(id),id);};
      const read=async row=>{if(decoded.has(row.path))return decoded.get(row.path);const d=row.descriptor,store=WorkDataStore.createText({file:()=>p.join(plan.candidate.root,...row.path.split('/')),purpose:d.purpose,schema:d.schema,scopeId:d.scopeId,recordId:d.recordId,chunked:d.chunked,maxPlaintextBytes:256*1024*1024,keys:plan.keys,enabled:()=>plan.candidate.mode==='encrypted',writeJson}),value=JSON.parse((await store.read()).replace(/^\uFEFF/,''));decoded.set(row.path,value);return value;};
      for(const row of rows.filter(row=>row.descriptor?.family==='session-index'))for(const entry of await read(row))if(entry&&Object.hasOwn(entry,'id'))add(entry.id);
      for(const row of rows.filter(row=>row.descriptor?.family==='session-head')){const head=await read(row),id=row.descriptor.recordId;if(head.id!==undefined&&head.id!==id)fail('session_owner_required',{file:row.path});add(id);}
      for(const row of rows){const d=row.descriptor;if(!d)continue;const sid=['session-messages','session-provider','session-interventions','session-changes','session-v1-backup','background-job-ledger','journal-index','journal-reverts','journal-observation-owners','journal-history','agent-run-events','agent-run-snapshot'].includes(d.family)?d.scopeId:d.family==='session-scratchpad'?d.recordId:null;if(sid&&canonical.has(key(sid))&&canonical.get(key(sid))!==sid)fail('session_owner_required',{file:row.path});if(d.family==='agent-run-snapshot'){const value=await read(row);if(value.id!==d.recordId.slice('agent-run:'.length)||value.sessionId!==d.scopeId)fail('run_owner_required',{file:row.path});}if(d.family==='journal-observation-owners'){const value=await read(row),items=value?.items;if(!value||Object.keys(value).sort().join(',')!=='anchor,items,mac,rewindGen,schema,sessionId'||value.schema!==1||value.sessionId!==d.scopeId||!/^[a-f0-9]{64}$/.test(value.mac||'')||!/^[a-f0-9]{64}$/.test(value.anchor||'')||!Number.isSafeInteger(value.rewindGen)||value.rewindGen<0||!Array.isArray(items)||items.length>128||new Set(items.map(item=>item?.prefix)).size!==items.length||items.some(item=>!item||Object.keys(item).sort().join(',')!=='digest,prefix'||!/^history:\d+:[a-f0-9]{16}$/.test(item.prefix||'')||!/^[a-f0-9]{64}$/.test(item.digest||'')||!item.prefix.endsWith(':'+item.digest.slice(0,16))))fail('session_owner_required',{file:row.path});}}

      for(const row of rows.filter(row=>row.descriptor?.family==='session-head')){
        const d=row.descriptor,headStore=WorkDataStore.createText({file:()=>p.join(plan.candidate.root,...row.path.split('/')),purpose:d.purpose,schema:d.schema,scopeId:d.scopeId,recordId:d.recordId,chunked:d.chunked,keys:plan.keys,enabled:()=>plan.candidate.mode==='encrypted',writeJson}),head=JSON.parse((await headStore.read()).replace(/^\uFEFF/,''));if(head.storageVersion!==2)continue;
        for(const[kind,field]of[['messages','messageCount'],['provider','providerHistoryCount']]){
          // A body absent from the copy while the head counts zero rows is an empty body: backup and
          // sync tools often skip 0-byte files, and loadSession reads it as empty (02 sessionBodyAbsentAsEmpty).
          const name='sessions/'+d.recordId+'.'+kind+'.ndjson';if(!plan.targetHashes.has(key(name))){if(head[field]===0)continue;fail('session_owner_required',{file:name});}
          const bytes=await io.readFile(p.join(plan.candidate.root,...name.split('/'))),text=strict(bytes),count=text?text.slice(0,-1).split('\n').length:0;if(text&&!text.endsWith('\n'))fail('session_owner_required',{file:name});
          if(head[field]!==undefined&&(!Number.isSafeInteger(head[field])||head[field]<0||head[field]!==count))fail('session_owner_required',{file:row.path});
        }
      }
    }
    async function prepare({expected,targetMode,backupReceipt,sourceProof}={}){
      return run(async()=>{
        if(!['plain','encrypted'].includes(targetMode)||!expected?.proof||!sourceProof||!Array.isArray(sourceProof.sourceFiles)||!Array.isArray(sourceProof.sourceDirectories))fail('request_invalid');
        if(await assertDurableBackup({backupReceipt,sourceProof,expected})!==true)fail('backup_required');expected=await current(expected);
        const plan={expected:receipt(expected),backupReceipt,sourceProof:JSON.parse(JSON.stringify({sourceFiles:sourceProof.sourceFiles,sourceDirectories:sourceProof.sourceDirectories})),intent:await acceptIntent(await assertIntent({backupReceipt,expected})),candidate:null,special:null,disposable:[],targetProof:null,targetHashes:new Map(),targetDirectories:new Set()};
        await checkSource(plan);const source=await sourceTree.capture(expected.root);if(preservedRead===undefined)plan.disposable.push(source);else plan.sourceCapture=source;
        try{
          const legacy=key(p.resolve(expected.root))===key(base),rows=source.files.map(file=>({...file,...classify(file.path,legacy)}));
          for(const name of source.directories){if(key(name)==='.work-data/maintenance-result-v1.json')fail('control_owner_required');classify(name,legacy,true);} // reserved paths and unresolved stages cannot hide in an empty directory.
          for(const row of rows)if(key(row.path)==='.work-data/maintenance-result-v1.json'){if(typeof maintenanceResultOwner?.decode!=='function')fail('control_owner_required');maintenanceResultOwner.decode(row.data);}
          const specialPaths=[...new Set([...source.directories,...source.files.map(row=>row.path),...plan.sourceProof.sourceDirectories.map(row=>row.path),...plan.sourceProof.sourceFiles.map(row=>row.path)].filter(nativeScope))];
          if(specialPaths.length){
            if(await assertSpecialCoverage({backupReceipt,sourceProof,sourcePaths:Object.freeze(specialPaths)})!==true
              ||sourceProof.specialCoverage?.type!=='skill-backup-portable'||!['refused','new-owned-portable'].includes(sourceProof.specialCoverage.originalObjects))fail('special_backup_coverage_required');
            plan.existingSpecial=true;plan.specialCoverage=Object.freeze({...sourceProof.specialCoverage});
            plan.nonemptySpecial=plan.specialCoverage.originalObjects==='new-owned-portable';
            plan.legacySpecial=plan.nonemptySpecial&&expected.id===null&&key(plan.specialCoverage.sourcePath)==='migrations/skill-backups';
            if(plan.nonemptySpecial&&(!onSpecialPrepared||!onSpecialReady||!preservedRead||!/^[a-f0-9]{64}$/.test(plan.specialCoverage.portableSha256||'')))fail('special_owner_change_proof_required');
            if(plan.nonemptySpecial&&expected.id!==null){
              const local='.work-data/generations/'+expected.id+'/migrations/skill-backups/';
              if([...plan.sourceProof.sourceFiles,...plan.sourceProof.sourceDirectories].some(row=>key(row.path).startsWith(local)))
                fail('special_owner_change_proof_required');
            }
          }
          plan.mutationStarted=true;plan.candidate=await manifest.prepare({expected:plan.expected,mode:targetMode});candidatePlans.set(plan.candidate,plan);if(!/^[a-f0-9]{48}$/.test(plan.candidate.id||'')||key(plan.candidate.root)!==key(p.join(base,'.work-data','generations',plan.candidate.id))||plan.candidate.generation!==expected.generation+1||plan.candidate.mode!==targetMode)fail('candidate_invalid');await admission();plan.intent=await acceptIntent(await onCandidate({backupReceipt,expected:plan.expected,candidate:plan.candidate}));await checkSource(plan);
          const headerRow=rows.find(row=>key(row.path)==='work-data-key-v1.json'),sourceHeader=headerRow?JSON.parse(strict(headerRow.data)):WorkDataKeys.empty();if(!WorkDataKeys.validate(sourceHeader))fail('key_header_invalid');
          const oldKeys=WorkDataKeys.create({protector,enabled:()=>false,store:{read:async()=>sourceHeader}});plan.disposable.push(oldKeys);let targetHeader,staged;
          if(sourceHeader.instanceId){const lease=await oldKeys.snapshot();try{staged=await oldKeys.stageRecovered({instanceId:lease.instanceId,key:lease.key});}finally{lease.release();}}
          else{if(targetMode!=='encrypted')fail('mode_unchanged');staged=await oldKeys.stageNew();}
          targetHeader=staged.header;plan.targetInstanceId=targetHeader.instanceId;staged.lease.release();plan.keys=WorkDataKeys.create({protector,enabled:()=>targetMode==='encrypted',store:{read:async()=>targetHeader}});plan.disposable.push(plan.keys);const sourceKeys=sourceHeader.instanceId?oldKeys:plan.keys;
          await plannedWrite(plan,'work-data-key-v1.json',Buffer.from(JSON.stringify(targetHeader)));await admission();plan.intent=await acceptIntent(await onKeyReady({backupReceipt,expected:plan.expected,candidate:plan.candidate,headerSha256:hash(JSON.stringify(targetHeader))}));await checkSource(plan);
          // stageRecovered above proves the unchanged work master/instance. The
          // V3 native owner intentionally requires one identical keys object;
          // independent old/new header factories remain confined to the codecs.
          const ownerRead=plan.nonemptySpecial?{preservedRead,ownership,assertExclusive,assertExclusiveSync}:{};
          plan.special=await specialOwnerFactory({base,readActive:()=>manifest.readActive(),sourceKeys:plan.keys,targetKeys:plan.keys,...ownerRead});if(!plan.special||['prepare','prepareRepresentation','prepareBindings','recover','recoverRepresentation','activate','verifyPublished'].some(name=>typeof plan.special[name]!=='function'))fail('special_owner_invalid');
          if(plan.existingSpecial&&!plan.nonemptySpecial)await verifySpecialSource(plan);
          plan.specialToken=await plan.special.prepare({expected:plan.expected,candidate:plan.candidate,requireEstablished:plan.nonemptySpecial,
            deferLegacyRelocation:plan.legacySpecial});await admission();if(!plan.existingSpecial)await emptyStoreProof(plan);
          const transformed=[];
          await transformSourceScope(plan,async readScope=>{
            const bridge=WorkDataMigrationCodecs.create({sourceRoot:plan.expected.root,targetRoot:plan.candidate.root,sourceKeys,targetKeys:plan.keys,writeJson,...readScope});
            for(const row of rows){
              if(row.kind==='stable-owner'||row.kind==='special-backup'||row.kind==='excluded'||key(row.path)==='work-data-key-v1.json')continue;
              await admission();
              if(row.kind==='codec'||row.kind==='retained'){
                const result=await bridge[row.kind==='retained'?'transformRetained':'transform']({relative:row.path,targetMode});
                targetEntry(plan,row.path,result.targetPhysicalHash);
                transformed.push(Object.freeze({path:row.path,...result}));
              }else await plannedWrite(plan,row.path,row.kind==='config'?Buffer.from(configMirror(strict(row.data),targetMode==='encrypted')):row.data);
            }
          });
          if(!rows.some(row=>row.kind==='config'))await plannedWrite(plan,'config.json',Buffer.from(configMirror('{}',targetMode==='encrypted')));
          for(const name of source.directories){const kind=classify(name,legacy,true).kind;if(kind!=='stable-owner'&&kind!=='special-backup'&&kind!=='excluded'){await io.mkdir(p.join(plan.candidate.root,...name.split('/')),{recursive:true});plan.targetDirectories.add(key(name));}}
          // Uploads owner (M3 attachments): the raw copy above is replaced by a
          // sealed tree; every produced file/directory is re-registered so the
          // existing target census still proves the whole candidate generation.
          const rebuildUploads=async()=>{
            for(const name of [...plan.targetHashes.keys(),...plan.targetDirectories])if(name==='uploads'||name.startsWith('uploads/')){plan.targetHashes.delete(name);plan.targetDirectories.delete(name);}
            const walk=async rel=>{const dir=p.join(plan.candidate.root,'uploads',...rel.split('/').filter(Boolean));let entries;try{entries=await io.readdir(dir,{withFileTypes:true});}catch(error){if(error&&error.code==='ENOENT')return;throw error;}
              for(const entry of entries){const child=rel?rel+'/'+entry.name:entry.name;if(entry.isDirectory()){plan.targetDirectories.add(key('uploads/'+child));await walk(child);continue;}if(!entry.isFile())fail('uploads_owner_invalid');const bytes=await io.readFile(p.join(dir,entry.name));targetEntry(plan,'uploads/'+child,hash(bytes));}};
            await walk('');
            try{const stat=await io.lstat(p.join(plan.candidate.root,'uploads'));if(stat.isDirectory())plan.targetDirectories.add(key('uploads'));}catch(error){if(!error||error.code!=='ENOENT')throw error;}
          };
          if(uploadsOwnerFactory&&targetMode==='encrypted'){
            const owner=await uploadsOwnerFactory({root:p.join(plan.candidate.root,'uploads'),keys:plan.keys});
            if(!owner||typeof owner.sealAll!=='function')fail('uploads_owner_invalid');
            await owner.sealAll();await admission();
            await rebuildUploads();
          }
          if(uploadsRestoreFactory&&targetMode==='plain'){
            const restorer=await uploadsRestoreFactory({sourceRoot:p.join(plan.expected.root,'uploads'),targetRoot:p.join(plan.candidate.root,'uploads'),keys:plan.keys});
            if(!restorer||typeof restorer.replaceInto!=='function'||typeof restorer.hasSealed!=='function')fail('uploads_owner_invalid');
            if(await restorer.hasSealed()){
              await restorer.replaceInto({target:p.join(plan.candidate.root,'uploads')});await admission();
              await rebuildUploads();
            }
          }
          const onPrepared=plan.nonemptySpecial?async transition=>{
            await admission();
            plan.intent=await acceptIntent(await onSpecialPrepared({candidate:plan.candidate,transition}));
            plan.transition=transition;
            await admission();
            return true;
          }:undefined;
          if(plan.nonemptySpecial)await verifySpecialSource(plan);
          await plan.special.prepareRepresentation(plan.specialToken,{mode:targetMode,onPrepared,assertPrepared:()=>assertPlanIntent(plan),
            ...(plan.legacySpecial?{legacyWitnessSha256:plan.specialCoverage.portableSha256}:{})});await admission();const binding=await plan.special.prepareBindings(plan.specialToken);if(binding.ready!==true)fail('special_owner_required');
          // Re-enter the same owner to authenticate its durable candidate binding,
          // rather than treating a successful write or arbitrary current bytes as proof.
          if((await plan.special.prepareBindings(plan.specialToken)).ready!==true)fail('special_owner_required');
          if(plan.nonemptySpecial){
            if(typeof plan.special.preparedDelta!=='function')fail('special_owner_change_proof_required');
            acceptSpecialDelta(plan,await plan.special.preparedDelta(plan.specialToken));
          }
          const bindingName='migrations/skill-backup-bindings-v2.sealed',bindingBytes=await io.readFile(p.join(plan.candidate.root,...bindingName.split('/')));targetEntry(plan,bindingName,hash(bindingBytes));
          const targetReader=plan.nonemptySpecial?sourceTree:tree,target=await targetReader.capture(plan.candidate.root);plan.disposable.push(target);plan.target=target;if(target.files.length!==plan.targetHashes.size||target.files.some(file=>plan.targetHashes.get(key(file.path))?.sha256!==file.sha256)||target.directories.length!==plan.targetDirectories.size||target.directories.some(name=>!plan.targetDirectories.has(key(name))))fail('target_verification',{expected:plan.targetHashes.size,actual:target.files.length,mismatch:target.files.filter(file=>plan.targetHashes.get(key(file.path))?.sha256!==file.sha256).map(file=>file.path)});await verifyDomain(plan,rows);plan.targetProof=await targetReader.verify(target);await checkSource(plan);
          if(plan.nonemptySpecial){
            if(!plan.transition||!/^[a-f0-9]{64}$/.test(plan.targetProof.nativeSha256||''))fail('special_owner_change_proof_required');
            const transitionReady=Object.freeze({schema:1,targetSha256:plan.targetProof.sha256,targetNativeSha256:plan.targetProof.nativeSha256});
            plan.intent=await acceptIntent(await onSpecialReady({candidate:plan.candidate,transitionReady}));
            await checkSource(plan);
          }
          const prepared=Object.freeze({candidate:plan.candidate,sourceGeneration:expected.generation,targetMode,files:target.files.length,directories:target.directories.length,transformed:Object.freeze(transformed),sourceHashes:Object.freeze(rows.map(row=>Object.freeze({path:row.path,sha256:row.sha256}))),targetHashes:Object.freeze([...plan.targetHashes.values()].map(row=>Object.freeze({...row}))),retainedPlainDisclosure:'Old roots and durable backups are retained; enabling does not erase existing plaintext.',processExitRequired:true});issued.set(prepared,plan);return prepared;
        }catch(cause){for(const item of plan.disposable.reverse()){try{item.release?.();item.clear?.();}catch{}}if(preservedRead!==undefined&&plan.sourceCapture){const source=plan.sourceCapture;plan.sourceCapture=null;try{closeSource(source,cause,true);}catch(failure){cause=failure;}}if(!plan.mutationStarted)throw cause;let code='work_data_migration_host.prepare_failed';try{if(typeof cause?.code==='string'&&/^[a-zA-Z0-9_.-]{1,128}$/.test(cause.code))code=cause.code;}catch{}throw Object.assign(Error(code,{cause}),{code,apiCode:code,statusCode:409,operationMayHaveExecuted:true,resultUnavailable:true,retry:false,candidateRetained:plan.candidate?.root||null,...(preservedRead!==undefined&&sourceUnknown(cause)?{helperMayStillRun:true,ownershipRetained:true}:{})});}
      });
    }
    async function finishSpecialTransition(plan,disposition){
      if(!plan.transition||typeof plan.special.recoverPreparedTransition!=='function')fail('special_owner_change_proof_required');
      const state={transition:plan.transition,expectedAuthority:{id:plan.expected.id,sha256:plan.expected.proof.sha256},
        candidate:{id:plan.candidate.id,mode:plan.candidate.mode,pointerSha256:plan.candidate.pointerProof.sha256}};
      const includePublishedProof=disposition==='forward';
      const result=await plan.special.recoverPreparedTransition({state,disposition,includePublishedProof,assertUnchanged:()=>assertPlanIntent(plan)});
      if(result?.operationId!==plan.transition.operationId||result.disposition!==disposition)fail('special_owner_changed');
      if(includePublishedProof&&(result.publishedProof?.generationId!==plan.candidate.id||result.publishedProof?.mode!==plan.candidate.mode
        ||result.publishedProof?.readOnly!==true))fail('special_owner_changed');
      return result.publishedProof;
    }
    async function publish(prepared){return run(async()=>{const plan=issued.get(prepared);if(!plan)fail('prepared_invalid');if(plan.commitStarted)fail('publish_already_attempted',{commitUncertain:true,retry:false});let publishing=false;try{await checkSource(plan);const target=await (plan.nonemptySpecial?sourceTree:tree).verify(plan.target);if(plan.nonemptySpecial&&target.nativeSha256!==plan.targetProof.nativeSha256)fail('target_verification');}catch(cause){if(preservedRead!==undefined&&plan.sourceCapture){const source=plan.sourceCapture;plan.sourceCapture=null;closeSource(source,cause,true);}throw cause;}return usingPlanSource(plan,()=>publishing,async()=>{try{
        await admission();publishing=true;plan.commitStarted=true;
        const result=await manifest.commit({expected:plan.expected,candidate:plan.candidate});
        let specialProof;
        if(plan.nonemptySpecial){
          // The cold process does not serve the new generation. Bind the
          // conversion's closed proof here and activate in the warm successor.
          specialProof=await finishSpecialTransition(plan,'forward');
        }else{
          await plan.special.recover();await plan.special.activate();
          specialProof=await plan.special.verifyPublished({expected:result});
        }
        const reader=plan.nonemptySpecial?sourceTree:tree;
        const specialSha=await usingSource(await reader.capture(p.join(base,'.work-data','skill-backups')),async capture=>
          (plan.nonemptySpecial?reader.fingerprint(capture):await reader.verify(capture)).sha256);
        published.set(prepared,Object.freeze({expected:receipt(result),targetSha:plan.targetProof.sha256,targetNativeSha:plan.nonemptySpecial?plan.targetProof.nativeSha256:null,specialSha,specialProof:Object.freeze({...specialProof}),instanceId:plan.targetInstanceId,transformed:prepared.transformed,nonemptySpecial:plan.nonemptySpecial}));
        issued.delete(prepared);return Object.freeze({active:result,processExitRequired:true});}catch(cause){throw Object.assign(Error('work_data_migration_host.publish_failed',{cause}),{code:'work_data_migration_host.publish_failed',commitUncertain:true,retry:false,...(preservedRead!==undefined&&sourceUnknown(cause)?{helperMayStillRun:true,ownershipRetained:true}:{})});}finally{if(publishing)for(const item of plan.disposable.reverse()){try{item.release?.();item.clear?.();}catch{}}}});});}
    async function cancel(prepared){return run(async()=>{const plan=issued.get(prepared);if(!plan)fail('prepared_invalid');if(plan.commitStarted)fail('publish_already_attempted',{commitUncertain:true,retry:false});await current(plan.expected);return usingPlanSource(plan,()=>true,async()=>{try{if(plan.nonemptySpecial)await finishSpecialTransition(plan,'inverse');else{await plan.special.recoverRepresentation();await plan.special.recover();}issued.delete(prepared);return Object.freeze({canceled:true,candidateRetained:plan.candidate.root});}finally{for(const item of plan.disposable.reverse()){try{item.release?.();item.clear?.();}catch{}}}});});}
    const qualifiedPublication = new WeakMap();
    async function verifyPublished(prepared, { recheck = false } = {}) { return run(async()=>{
      const proof=published.get(prepared);if(!proof)fail('published_token_invalid');const selected=await current(proof.expected);
      const specialRoot=p.join(base,'.work-data','skill-backups');
      const prior=qualifiedPublication.get(prepared);
      if(recheck&&prior){
        // The cold qualification already decoded every record and proved
        // the selected key and special owner. The final intent fence binds
        // those results to two fresh preserved censuses and the same pointer.
        // 151 阶段 3A(150 号文 W5 / 149 号文 r48):字节、名字、身份都没变、只有原生元数据(NTFS 四项时间、属性)
        // 漂移时,不再当作「发布被改」拒收尾 —— 那是杀毒、索引、预读之类的观测副作用。这种情形回落到下面的
        // 完整重新资格审查:逐条重新解码、重验密钥头与特殊所有者,通过后才放行收尾;内容一变照旧拒绝。
        const drift=await usingSource(await sourceTree.capture(selected.root),async active=>{
          const target=sourceTree.fingerprint(active);
          if(target.sha256!==proof.targetSha)fail('published_target_changed');
          return usingSource(await sourceTree.capture(specialRoot),async special=>{
            const actual=sourceTree.fingerprint(special);
            if(actual.sha256!==proof.specialSha)fail('published_special_changed');
            await current(proof.expected);
            return target.nativeSha256!==prior.targetNativeSha256||actual.nativeSha256!==prior.specialNativeSha256;
          });
        });
        if(!drift)return prior.result;
      }
      qualifiedPublication.delete(prepared);
      const target=await sourceTree.capture(selected.root);let keys,specialTree,primary,qualification,failed=false;
      const checkTarget=actual=>{
        if(actual.sha256!==proof.targetSha||proof.targetNativeSha&&actual.nativeSha256!==proof.targetNativeSha)fail('published_target_changed');
        return actual;
      };
      const result=await usingSource(target,async()=>{try{
        checkTarget(preservedRead===undefined?await sourceTree.verify(target):sourceTree.fingerprint(target));
        const headerRow=target.files.find(row=>key(row.path)==='work-data-key-v1.json');let header;try{header=JSON.parse(strict(headerRow.data));}catch{fail('key_header_invalid');}
        if(!WorkDataKeys.validate(header)||header.instanceId!==proof.instanceId)fail('key_header_invalid');
        keys=WorkDataKeys.create({protector,enabled:()=>selected.mode==='encrypted',store:{read:async()=>header}});const lease=await keys.snapshot();try{if(lease.instanceId!==proof.instanceId)fail('key_header_invalid');}finally{lease.release();}
        const verifyLogical=async()=>{
          const bridge=WorkDataMigrationCodecs.create({sourceRoot:selected.root,targetRoot:base,sourceKeys:keys,targetKeys:keys,writeJson,
            ...(preservedRead===undefined?{}:{withSourceReadScope:work=>work(file=>WorkDataTree.borrowCapturedFile(target,file,ownership,{maxBytes:256*1024*1024}))})});
          for(const row of proof.transformed){await admission();const result=await bridge[key(row.path).endsWith('.prevbody')?'verifyRetained':'verify']({relative:row.path,targetMode:selected.mode});if(result.logicalHash!==row.logicalHash||result.logicalBytes!==row.logicalBytes||result.physicalHash!==row.targetPhysicalHash)fail('published_logical_changed',{file:row.path});}
        };
        if(preservedRead===undefined)await verifyLogical();
        else await WorkDataTree.readCapturedScope(target,ownership,verifyLogical);
        const ownerRead=proof.nonemptySpecial?{preservedRead,ownership,assertExclusive,assertExclusiveSync}:{};
        const owner=await specialOwnerFactory({base,readActive:()=>manifest.readActive(),sourceKeys:keys,targetKeys:keys,...ownerRead});if(typeof owner?.verifyPublished!=='function')fail('special_owner_invalid');const actualSpecial=await owner.verifyPublished({expected:selected});
        if(JSON.stringify(actualSpecial)!==JSON.stringify(proof.specialProof))fail('published_special_changed');
        specialTree=await sourceTree.capture(specialRoot);
        if((preservedRead===undefined?await sourceTree.verify(specialTree):sourceTree.fingerprint(specialTree)).sha256!==proof.specialSha)
          fail('published_special_changed');
        await current(proof.expected);
        const finalTarget=checkTarget(await sourceTree.verify(target)), finalSpecial=await sourceTree.verify(specialTree);
        if(finalSpecial.sha256!==proof.specialSha)fail('published_special_changed');
        const result=Object.freeze({active:selected,candidateId:selected.id,generation:selected.generation,mode:selected.mode,targetSha256:proof.targetSha,specialSha256:proof.specialSha,logicalFiles:proof.transformed.length,readOnly:true,processExitRequired:true});
        if(preservedRead!==undefined)qualification={result,targetNativeSha256:finalTarget.nativeSha256,specialNativeSha256:finalSpecial.nativeSha256};
        return result;
      }catch(cause){failed=true;primary=cause;throw cause;}finally{
        const errors=[];try{keys?.clear();}catch(cause){errors.push(cause);}
        if(specialTree)try{closeSource(specialTree,undefined,false);}catch(cause){errors.push(cause);}
        if(errors.length)throw sourceFailure(primary,failed,errors,errors.some(sourceUnknown));
      }});
      if(qualification)qualifiedPublication.set(prepared,qualification);
      return result;
    });}
    return Object.freeze({prepare,publish,cancel,verifyPublished});
  }
  return Object.freeze({create});
})(require('node:fs/promises'),require('node:path'),require('node:crypto'));
