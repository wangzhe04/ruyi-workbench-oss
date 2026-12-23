// A portable selection contains timing and file fingerprints only. It can
// describe a cut but cannot grant a component, name a local root, or install
// receipts. Resolve against the receiving project's own authorized ledger.
// of(profile) gives the module of a file. timeline and align are the functions of the open project.
function createHyperLinkTransfer({ctx,lookup,timeline,align,inventory,jobRun,of}) {
  const {sha,bounded,token,problem,delivered}=HyperLinkReceipts, {resolveRef,parseRef,ownClock}=HyperLinkTimeline;
  const schema='ruyi.hyperlink.selection.v1', limit=60*1024;
  const plain=v=>!!v && typeof v==='object' && !Array.isArray(v);
  const exact=(o,fields)=>plain(o) && Object.keys(o).every(k=>fields.includes(k));
  const validHash=h=>typeof h==='string' && /^[0-9a-f]{64}$/.test(h);
  const invalid=()=>problem('manifest','Invalid selection manifest, unsupported field or checksum mismatch.');
  const keyName=i=>'a'+(i+1);
  const shows=(film,main)=>of(film.row.profile).shows(film.row,film.a,main.row,main.a);
  // A component with a declaration that is not installed here. Its files are missing, and the manifest is not wrong.
  const absent=module=>module===HyperLinkReceipts.general;
  const plainPath=p=>typeof p==='string' && p.length<=240 && /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}(?:\/[^\\/:*?"<>|\u0000-\u001f]{1,80}){2,7}$/.test(p) && !p.split('/').some(part=>/^\.+$/.test(part));
  // A film of a main file is only worth something together with the proof which file it shows.
  const review=a=>!!a && of(a.profile).isFilm(a);
  const common=['fps','frames'];
  function encode(v,depth=0) {
    if (depth>12) throw Error('excessive nesting');
    if (Array.isArray(v)) return '['+v.map(x=>encode(x,depth+1)).join(',')+']';
    if (plain(v)) return '{'+Object.keys(v).filter(k=>v[k]!==undefined).sort()
      .map(k=>JSON.stringify(k)+':'+encode(v[k],depth+1)).join(',')+'}';
    return JSON.stringify(v);
  }
  function signature(row,a) {
    if (!delivered(row) || row.legacy || !validHash(a?.sha256) || !a.ref || !a.type || !a.role ||
        !token.test(a.type) || !token.test(a.role) || !bounded(a.bytes,2**40) || !a.bytes) return;
    const module=of(row.profile);
    if (!module.portable(row,a)) return;
    const info={profile:row.profile,type:a.type,role:a.role,sha256:a.sha256,bytes:a.bytes};
    for (const k of [...common,...module.portableFields]) if (a[k]!==undefined) info[k]=a[k];
    return Object.assign(info,module.portableTiming(row,t=>sha(encode(t))));
  }
  function params(v) {
    if (!v) return;
    const {motionIndex,sourceFrame,cueLayer,cueIndex,edge,offsetMs,move}=v;
    return {motionIndex,sourceFrame,cueLayer,cueIndex,edge,offsetMs,move};
  }
  async function exportSelection(head,track,revision) {
    if (!head?.ref || !head.layers?.length) return problem('layers','Save a selection with a timeline first.');
    const checked=await timeline(head.layers,{},true);
    if (!checked.ok) return checked;
    const ids=new Map(),assets=[],layers=[],local=new Map();
    function register(found) {
      const info=found && signature(found.row,found.a);
      if (!info || found.a.ref===head.ref && found.row.digest!==head.digest) return;
      const key=keyName(assets.length);
      local.set(key,found);
      ids.set(found.a.ref,key);
      assets.push({key,...info,...(found.a.candidate?{candidate:found.a.candidate}:{}),
        ...(of(info.profile).path(found.a.path)?{studioPath:found.a.path}:{})});
      return key;
    }
    for (const l of checked.layers) {
      if (!l.ref) {layers.push(l);continue;}
      const {ref,...layer}=l;
      if (!ids.has(ref) && !register(await resolveRef(lookup,ref)))
        return problem('binding','Every layer needs a verified media file. Editor reports cannot be transferred.');
      layers.push({key:ids.get(ref),...layer});
    }
    for (const item of assets.filter(review)) {
      const video=local.get(item.key);
      // A standalone review still needs its parent proof on the receiving
      // project. Include it as a dependency without placing an extra layer.
      const parent=[...local.values()].find(m=>shows(video,m)) || await of(item.profile).filmSource(video,{lookup,jobRun});
      const sourceKey=parent && (ids.get(parent.a.ref) || register(parent));
      if (!sourceKey) return problem('binding','Register the exact reviewed master before exporting.');
      item.sourceKey=sourceKey;
    }
    if (assets.length>48) return problem('limit','At most 48 assets including reviewed masters.');
    const primary=ids.get(head.ref);
    if (!primary) return invalid();
    const manifest={schema,track,revision,primary,assets,layers,...(head.anchor?{anchor:params(head.anchor)}:{})};
    manifest.checksum=sha(encode(manifest));
    if (Buffer.byteLength(JSON.stringify(manifest))>limit) return problem('limit','Selection manifest too large.');
    return {ok:true,manifest};
  }
  function validate(v) {
    if (!exact(v,['schema','track','revision','primary','assets','layers','anchor','checksum']) ||
        v.schema!==schema || !validHash(v.checksum) || typeof v.track!=='string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(v.track) ||
        !bounded(v.revision,999999999) || !v.revision || !Array.isArray(v.assets) || !v.assets.length || v.assets.length>48 ||
        !Array.isArray(v.layers) || !v.layers.length || v.layers.length>48) return false;
    const {checksum,...body}=v;
    if (Buffer.byteLength(JSON.stringify(v))>limit || sha(encode(body))!==checksum) return false;
    const keys=new Set();
    for (const [i,a] of v.assets.entries()) {
      // The component of a file need not be installed here. Its file is then missing, not the manifest wrong.
      const module=typeof a?.profile==='string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(a.profile) && of(a.profile);
      if (!module || !exact(a,['key','profile','type','role','sha256','bytes',...common,'candidate','sourceKey','studioPath','audioSha256','timingSha256',
          ...module.portableFields]) ||
          a.key!==keyName(i) || !validHash(a.sha256) || !bounded(a.bytes,2**40) || !a.bytes ||
          typeof a.type!=='string' || !token.test(a.type) ||
          a.candidate!==undefined && (!module.batches || !bounded(a.candidate,12) || !a.candidate) ||
          a.sourceKey!==undefined && (!review(a) || typeof a.sourceKey!=='string') ||
          typeof a.role!=='string' || !token.test(a.role) || a.studioPath!==undefined && !(absent(module)?plainPath(a.studioPath):module.path(a.studioPath)) ||
          ['audioSha256','timingSha256'].some(k=>a[k]!==undefined && !validHash(a[k])) ||
          common.some(k=>a[k]!==undefined && !bounded(a[k],2**40)) || !module.portableValid(a)) return false;
      keys.add(a.key);
    }
    const used=new Set();
    for (const [i,l] of v.layers.entries()) {
      if (!bounded(l?.atMs,86399999) || typeof l.lane!=='string' || !token.test(l.lane)) return false;
      if (l.event!==undefined) {
        if (!exact(l,['event','lane','atMs']) || typeof l.event!=='string' || !token.test(l.event)) return false;
      } else {
        if (!exact(l,['key','lane','atMs','inMs','outMs','dependsOn']) || !keys.has(l.key) ||
            !bounded(l.inMs,86400000) || !bounded(l.outMs,86400000) || l.inMs>=l.outMs ||
            l.dependsOn!==undefined && (!Array.isArray(l.dependsOn) || l.dependsOn.length>8 ||
            new Set(l.dependsOn).size!==l.dependsOn.length || !l.dependsOn.every(n=>bounded(n,i-1)&&v.layers[n].key))) return false;
        used.add(l.key);
      }
    }
    if (!used.has(v.primary)) return false;
    for (const video of v.assets.filter(review)) {
      if (!used.has(video.key)) return false;
      if (!video.sourceKey) {
        if (video.sourceKey!==undefined) return false;
        continue;
      }
      const clip=v.assets.find(a=>a.key===video.sourceKey);
      if (!clip || clip.profile!==video.profile || !of(clip.profile).isMain(clip) || clip.sha256!==video.sourceSha256 || clip.fps!==video.sourceFps ||
          video.sourceEnd>clip.frames || video.candidate!==undefined && video.candidate!==clip.candidate) return false;
      used.add(video.sourceKey);
    }
    return used.size===keys.size &&
      (v.anchor===undefined || exact(v.anchor,Object.keys(params({}))));
  }
  async function rebind(args,writing=false) {
    const v=args.manifest,bindings=args.bindings??{};
    try { if (!validate(v)) return invalid(); } catch { return invalid(); }
    if (!exact(bindings,v.assets.map(a=>a.key)) || Object.values(bindings).some(ref=>!parseRef(ref)))
      return problem('binding','Use only the asset keys and locally registered references.');
    const needed=new Set(v.assets.map(a=>a.sha256)), local=new Map(), assigned=new Map(), items=new Map();
    // Candidate discovery is read-only. Always re-read the final binding
    // directly before preparing a revision, even after a cached lookup.
    for (const stored of await inventory()) {
      ctx.signal?.throwIfAborted();
      for (const a of stored.artifacts||[]) {
        if (!needed.has(a.sha256)) continue;
        const row=ownClock(stored,a);
        const info=signature(row,a);
        if (!info) continue;
        const key=encode(info);
        if (!local.has(key)) local.set(key,[]);
        local.get(key).push({row,a});
      }
    }
    // Bind every master first, even if its preview is the first visible layer.
    for (const {key,studioPath,candidate,sourceKey,...info} of [...v.assets].sort((a,b)=>Number(review(a))-Number(review(b)))) {
      let parent;
      if (review(info)) {
        if (sourceKey) parent=assigned.get(sourceKey);
        else {
          // Old manifests lacked an explicit relationship. Only the same
          // registered jobs with a unique matching master can prove that pair.
          const possible=v.assets.filter(a=>a.profile===info.profile && of(a.profile).isMain(a) && a.sha256===info.sourceSha256);
          if (possible.length!==1 || !studioPath || !possible[0].studioPath)
            return problem('binding','Re-export this review with its verified master.');
          parent=assigned.get(possible[0].key);
          if (parent && parent.a.path!==possible[0].studioPath)
            return problem('binding','This older selection cannot prove a different review source. Re-export it.');
        }
      }
      const matches=({row,a})=>(candidate===undefined || candidate===a.candidate) &&
        (!review(info) || (!parent || shows({row,a},parent)) &&
          (sourceKey!==undefined || studioPath===a.path));
      const choices=(local.get(encode(info))||[]).filter(matches).map(({row,a})=>({ref:a.ref,run:row.run}))
        .sort((a,b)=>a.ref.localeCompare(b.ref));
      const choice=Object.hasOwn(bindings,key)?choices.find(c=>c.ref===bindings[key]):choices.length===1?choices[0]:undefined;
      if (Object.hasOwn(bindings,key) && !choice) return problem('binding','A selected file no longer matches the manifest.');
      const current=choice && await resolveRef(lookup,choice.ref);
      if (choice && (!current || !matches(current) || encode(signature(current.row,current.a))!==encode(info)))
        return problem('binding','A selected file changed. Refresh the binding.');
      if (current) assigned.set(key,current);
      items.set(key,{key,type:info.type,sha256:info.sha256,...(absent(of(info.profile))?{missingComponent:info.profile}:{}),state:choice?'bound':choices.length?'ambiguous':'missing',
        ref:choice?.ref,choices:choices.slice(0,16),choiceCount:choices.length});
    }
    const results=v.assets.map(a=>items.get(a.key));
    const ready=results.length===assigned.size;
    if (!ready) return writing?problem('binding','Register the missing files or confirm a unique local selection.'):{ok:true,ready,items:results};
    const primary=assigned.get(v.primary);
    const selection={run:primary.row.run,digest:primary.row.digest,ref:primary.a.ref};
    const layers=v.layers.map(({key,...l})=>key?{ref:assigned.get(key).a.ref,...l}:l);
    const checked=await timeline(layers,{},true);
    if (!checked.ok) return checked;
    let anchor;
    if (v.anchor) {
      const check=await align(checked.layers,v.anchor);
      if (!check.ok || check.deltaMs!==0) return problem('binding','The sync point does not match the bound layers.');
      const {ok,...point}=check;
      anchor=point;
    }
    if (!writing) return {ok:true,ready:true,items:results,selection,cached:true};
    if (Object.keys(selection).some(k=>args[k]!==selection[k])) return problem('binding','The primary file changed since preview.');
    return {ok:true,layers:checked.layers,anchor};
  }
  return {exportSelection,rebind};
}
