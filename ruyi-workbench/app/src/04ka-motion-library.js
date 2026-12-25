// Motion: the library of takes and everything that is planned from it. Proposals only, nothing here is executed.
const RuyiMotionLibrary=(()=>{
  const {schema,token,digestPattern,bounded,problem,short,delivered,maxMs}=HyperLinkReceipts, {resolveRef}=HyperLinkTimeline;
  // jobs/<job>/…  or motions/<job>/… inside the studio of the engine.
  const safePath = p => typeof p === 'string' && /^(jobs|motions)\/[0-9a-f]{32}\/(?:[0-9]{2}\/)?[a-zA-Z0-9_-]{1,60}(?:\.[a-zA-Z0-9_-]{1,16}){1,3}$/.test(p);
  // Only wrong files or another job make a report useless. What this build does not know in it is left out or kept
  // without a path, and the rest counts.
  const ownFile = (p,id) => typeof p==='string' && p.length<=1024 && ['jobs/','motions/'].some(root=>p.startsWith(root+id+'/')) && !p.split('/').some(part=>!part || part==='.' || part==='..');
  function manifest(status) {
    const link = status.rlink;
    if (link === undefined) {
      const files = status.files;
      if (!Array.isArray(files) || files.length > 128 || new Set(files).size !== files.length || !files.every(p => safePath(p) && p.split('/')[1] === status.id)) return null;
      // v1.1.0 names are useful for navigation, never for a verified edit.
      return { profile: 'motion', artifacts: files.map(p => ({
        path: p, type: p.endsWith('/motion.npz') ? 'motion.clip' : p.endsWith('/motion.json') ? 'motion.proxy' : 'file',
        role: p.endsWith('/motion.json') ? 'proxy' : 'unknown'
      })), checks: [{ name: 'artifact_integrity', status: 'not_verified' }], legacy: true };
    }
    // The digests stand in `artifacts`. The plain list of names beside it proves nothing (listsFiles).
    const files = link?.artifacts;
    if (link?.schema !== schema || link.profile !== 'motion' || !Array.isArray(files) || files.length > 512 ||
        new Set(files.map(a => a?.path)).size !== files.length || (!files.length && link.operation !== 'kimodo_score') || !Array.isArray(link.checks) ||
        // What a proof of the files says has to be readable.
        link.checks.some(c => RuyiMotionEvidence.proof(c) && (typeof c.status !== 'string' || !token.test(c.status))) ||
        (files.length && !link.checks.some(c => c?.name === 'artifact_integrity' && c.status === 'passed')) ||
        !files.every(a => (safePath(a?.path) ? a.path.split('/')[1] === status.id : ownFile(a?.path,status.id)) && bounded(a.bytes, 2 ** 40) && typeof a.sha256 === 'string' && digestPattern.test(a.sha256))) return null;
    return link;
  }
  // Whether the plain list of names is about the same files.
  const listsFiles = (names,artifacts) => Array.isArray(names) && names.length === artifacts.length && artifacts.every(a => names.includes(a.path));
  const bodyParts = new Set(['fullbody','upper-body','lower-body','left-arm','right-arm','left-hand','right-hand','left-leg','right-leg','head']);
  const metricKeys = ['maxRootStepMetres','peakRotationDegrees','maxContactStepMetres','contactPairs','contactChannelPairs',
    'maxContactDriftMetres','maxContactPathMetres','maxContactNetMetres','maxPenetrationMetres','minFootHeightMetres','groundMetres',
    'rotationJoint','contactPeakChannel','driftPeakFrame','driftChannel','penetrationFrame','maxRootAcceleration','accelerationFrame','peakAngularSpeedDegrees'];
  function metricsView(obj) {
    const result=Object.fromEntries(metricKeys.filter(k=>Number.isFinite(obj?.[k]) || obj?.[k]===null).map(k=>[k,obj[k]]));
    const contact=obj?.contactEvidence;
    if (contact?.status==='unavailable') result.contactEvidence={status:'unavailable',source:'unavailable',
      supportedFrames:null,sustainedFrames:null,coverage:null,longestRunFrames:null};
    else if (['no_support','sparse','estimated'].includes(contact?.status) &&
        typeof contact.source==='string' && token.test(contact.source) && bounded(contact.supportedFrames,9600) &&
        bounded(contact.longestRunFrames,contact.supportedFrames) && Number.isFinite(contact.coverage) && contact.coverage>=0 && contact.coverage<=1) {
      const {source,status,supportedFrames,coverage,longestRunFrames}=contact;
      result.contactEvidence={source,status,supportedFrames,coverage,longestRunFrames,
        sustainedFrames:bounded(contact.sustainedFrames,supportedFrames)?contact.sustainedFrames:null};
    }
    for (const k of ['peakPair','rotationPeakPair','contactPeakPair','pathWindow','driftWindow']) {
      const a=obj?.[k];
      if (Array.isArray(a) && a.length===2 && bounded(a[0],9599) && bounded(a[1],9600) &&
          (k.endsWith('Pair')?a[1]===a[0]+1:a[1]>a[0])) result[k]=a;
    }
    return result;
  }
  function qualityView(data) {
    if (!Array.isArray(data.attempts) || data.attempts.length>4) return undefined;
    const counts={};
    if (data.mode==='per_candidate' || data.mode==='strict') counts.mode=data.mode;
    for (const key of ['acceptedCount','targetAccepted','totalSamples','maxTotalSamples'])
      if (bounded(data[key],key.endsWith('Samples')?32:8)) counts[key]=data[key];
    return {...counts,passed:data.passed===true,limits:metricsView(data.limits),attempts:data.attempts.map(x=>({
      passed:x?.passed===true,seed:bounded(x?.seed,4294967295)?x.seed:null,
      metrics:Array.isArray(x?.metrics)?x.metrics.slice(0,8).map(metricsView):[]
    }))};
  }
  const qualityLimits = Object.freeze({maxRootStepMetres:10,peakRotationDegrees:180,maxContactStepMetres:5,
    maxContactDriftMetres:20,maxContactPathMetres:1000,maxPenetrationMetres:10,maxRootAcceleration:10000,peakAngularSpeedDegrees:5400});
  function validQuality(q) {
    if (!q || typeof q!=='object' || Array.isArray(q) || !Object.keys(q).some(k=>Object.hasOwn(qualityLimits,k))) return false;
    for (const [k,v] of Object.entries(q)) {
      if (k==='mode' && ['per_candidate','strict'].includes(v)) continue;
      if (k==='attempts' && v>=1 && bounded(v,4)) continue;
      if (k==='groundMetres' && Number.isFinite(v) && Math.abs(v)<=10000) continue;
      if (Object.hasOwn(qualityLimits,k) && Number.isFinite(v) && v>=0 && v<=qualityLimits[k]) continue;
      if (q.mode==='per_candidate') {
        // Patches propose one sample per attempt.
        if (k==='targetAccepted' && v>=1 && bounded(v,q.attempts??4)) continue;
        if (k==='maxTotalSamples' && v>=(q.targetAccepted??1) && bounded(v,32)) continue;
        if (k==='maxSeconds' && Number.isFinite(v) && v>=1 && v<=86400) continue;
      }
      return false;
    }
    return q.maxPenetrationMetres===undefined || q.groundMetres!==undefined;
  }
  // Every reader (library, player and selection import) must agree which
  // candidate a preview shows. Delivery state and access are checked by callers.
  // Several performers in one job: each has a master, and scene.json names them all. A film, a viewer file or a GLB of
  // the scene belongs to every one of them.
  const sceneOf=row=>row?.profile==='motion' && row.artifacts?.find(a=>a.type==='motion.scene' && a.sha256 && a.path==='jobs/'+row.jobId+'/scene.json')||null;
  const performers=row=>row.artifacts.filter(a=>a.role==='master' && a.type==='motion.clip');
  const madeFrom=(producer,file)=>producer.sources?.[0]===file.path && producer.sourceHashes?.[file.path]===file.sha256;
  function shows(producer,video,parent,master) {
    const scene=sceneOf(parent);
    if (scene && video?.sourceSha256===scene.sha256) return video.type==='video' && video.role==='preview' && video.path==='motions/'+producer?.jobId+'/review.mp4' &&
      producer.profile==='motion' && producer.operation==='kimodo_review' && producer.sources?.length===1 && madeFrom(producer,scene) &&
      performers(parent).some(m=>m.ref===master?.ref) && video.sourceFps===master.fps && bounded(video.sourceStart,9599) && video.sourceEnd>video.sourceStart && video.sourceEnd<=master.frames;
    if (producer?.profile!=='motion' || parent?.profile!=='motion' ||
        video?.type!=='video' || video.role!=='preview' || video.path!=='motions/'+producer.jobId+'/review.mp4' ||
        master?.role!=='master' || master.type!=='motion.clip' || !master.path || !master.sha256 ||
        video.sourceSha256!==master.sha256 || video.sourceFps!==master.fps || !(master.fps>0) ||
        !Number.isInteger(video.sourceStart) || !Number.isInteger(video.sourceEnd) || video.sourceStart<0 ||
        video.sourceEnd<=video.sourceStart || !(video.sourceEnd<=master.frames)) return false;
    if (producer.operation==='kimodo_generate')
      return producer.run===parent.run && video.candidate!==undefined && video.candidate===master.candidate;
    return producer.operation==='kimodo_review' && producer.sources?.length===1 && producer.sources[0]===master.path &&
      producer.sourceHashes?.[master.path]===master.sha256 &&
      (video.candidate===undefined || video.candidate===master.candidate);
  }
  // The viewer file (view.json) or the GLB of a take. Both name the bytes they were made from. They come with the job of
  // the take or from a later one that had this take as its first source.
  const companion=a=>a?.type==='motion.view' && a.role==='view' || a?.type==='glb' && a.role==='export';
  function belongs(producer,a,parent,master) {
    if (shared(producer,a,parent)) return performers(parent).some(m=>m.ref===master?.ref);
    return companion(a) && producer?.profile==='motion' && parent?.profile==='motion' && master?.role==='master' && master.type==='motion.clip' &&
      !!master.sha256 && a.sourceSha256===master.sha256 && (a.candidate===undefined || master.candidate===undefined || a.candidate===master.candidate) &&
      (producer.jobId===parent.jobId || producer.sources?.[0]===master.path && producer.sourceHashes?.[master.path]===master.sha256);
  }
  // The viewer file or the GLB with all performers of a scene.
  function shared(producer,a,parent) {
    const scene=companion(a) && producer?.profile==='motion' && sceneOf(parent);
    return !!scene && (producer.jobId===parent.jobId ? /\/(?:view\.json|scene\.glb)$/.test(a.path||'') && a.path.split('/').length===3 : !sceneOf(producer) && madeFrom(producer,scene));
  }
  function proposal(args, selected) {
    if (!Array.isArray(args.clips) || args.clips.length < 1 || args.clips.length > 24) return problem('clips', 'Supply 1–24 master clip references.');
    const clips = [], expectedSources = {};
    let frames = 0, lastFrames = 0, previousOverlap = 0, robot = null;
    for (let i=0; i<args.clips.length; ++i) {
      const c = args.clips[i], a = selected.get(c?.ref);
      if (a?.timeMap?.status==='reverted') return problem('candidate','This timing edit was rolled back. Use the original master.');
      if (a?.fidelity === 'contains_estimated_pose') return problem('precision', 'Estimated poses are proxy-derived. Use original masters for a verified edit.');
      if (!a || a.role !== 'master' || a.type !== 'motion.clip' || !a.path?.endsWith('/motion.npz') ||
          !a.sha256 || !a.frames || a.fps !== 30 || ![22,30,34,77].includes(a.joints)) return problem('precision', 'Use a verified 30 fps NPZ master. Legacy paths remain available via motion_compose.');
      if (robot !== null && robot !== (a.joints === 34)) return problem('skeleton', 'G1 requires only G1 sources.');
      robot = a.joints === 34;
      const startFrame = c.startFrame ?? 0, endFrame = c.endFrame ?? a.frames;
      const length = endFrame - startFrame;
      const overlap = i ? (c.blendFrames ?? Math.max(3, Math.min(12, Math.floor(length/2), Math.floor(lastFrames/2)))) : 0;
      if (!bounded(startFrame, Math.min(9599,a.frames)) || !bounded(endFrame, Math.min(9600,a.frames)) || length < 3 || length > 3600 || (!i && c.blendFrames != null) ||
          (i && (!bounded(overlap,120) || overlap < 3 || overlap >= Math.min(lastFrames,length) || overlap + previousOverlap > lastFrames))) {
        return problem('range', 'Invalid frame interval or overlapping transitions.');
      }
      clips.push({ source: a.path, startFrame, endFrame, ...(i ? { blendFrames: overlap } : {}) });
      expectedSources[a.path] = a.sha256;
      frames += length - overlap;
      lastFrames = length;
      previousOverlap = overlap;
    }
    if (frames > 3600 || (args.expectedFrames != null && args.expectedFrames !== frames)) return problem('duration', 'Planned output violates the requested duration.', { frames });
    if (robot && args.unreal === true) return problem('skeleton', 'G1 has no UE export.');
    const request = { clips, expectedSources, expectedFrames: frames, unreal: !robot && args.unreal !== false };
    if (typeof args.stabilizeFeet === 'boolean') request.stabilizeFeet = args.stabilizeFeet;
    return { ok: true, schema, mode: 'proposal', executed: false, tool: 'motion_compose', arguments: request,
      fidelity: [...new Set([...selected.values()].map(a => a.fidelity || 'untracked'))],
      constraints: ['source_hashes', 'duration'], unchecked: ['hand_pose', 'foot_sliding', 'ue_asset_reload'] };
  }
  function patchPlan(args, item) {
    const a = item?.a;
    if (a?.timeMap?.status==='reverted') return problem('candidate','Patch the original master after rollback.');
    const startFrame=args.startFrame, endFrame=args.endFrame, n=endFrame-startFrame;
    if (item?.row?.profile!=='motion' || a.type!=='motion.clip' || a.role!=='master' || !safePath(a.path) || a.fps!==30 ||
        !['generated','native_skeleton','retargeted'].includes(a.fidelity)) return problem('precision','Use a full, verified engine master.');
    if (!bounded(startFrame,a.frames) || !bounded(endFrame,a.frames) || n<4 || n>300 || ![22,34,77].includes(a.joints))
      return problem('range','Use a 4–300 frame interval on a supported 30 fps generator skeleton.');
    if (typeof args.prompt!=='string' || !args.prompt.trim() || args.prompt.length>512) return problem('prompt','Supply an English replacement prompt.');
    if (args.bodyPart!==undefined && (!bodyParts.has(args.bodyPart) || a.joints===34 && args.bodyPart==='head') ||
        args.strength!==undefined && (!Number.isFinite(args.strength) || args.strength<.01 || args.strength>1))
      return problem('mask','Use a supported body part with strength between 0.01 and 1.');
    if (args.quality!==undefined && !validQuality(args.quality)) return problem('quality','Use bounded kimodo_generate quality limits.');
    const model = ({22:'Kimodo-SMPLX-RP-v1',34:'Kimodo-G1-RP-v1',77:'Kimodo-SOMA-RP-v1.2'})[a.joints];
    const request = {model,segments:[{text:args.prompt,seconds:Math.min(10,Math.max(1,(n+0.001)/30))}],
      replaceRange:{source:a.path,startFrame,endFrame,blendFrames:Math.min(6,Math.floor(n/2)),
        ...(args.bodyPart!==undefined?{bodyPart:args.bodyPart}:{}),...(args.strength!==undefined?{strength:args.strength}:{})},
      expectedSources:{[a.path]:a.sha256},quality:args.quality??{attempts:2,peakRotationDegrees:120}};
    return {ok:true,schema,mode:'proposal',executed:false,tool:'kimodo_generate',arguments:request,
      unchanged:[[0,startFrame],[endFrame,a.frames]],note:'Preview and recheck the new output before selecting. No track will be replaced.'};
  }
  // A finished take that can stand in a new edit without a second look at what made it.
  function reuseCandidate(row) {
    return row?.state==='done' && row.quality_gate!=='fail' && !row.scope && !RuyiMotionEvidence.unclear(row) &&
      row.delivery!=='time_map_reverted' && !RuyiMotionEvidence.missed(row).length && row.artifacts?.length>0 &&
      row.artifacts.every(a=>digestPattern.test(a.sha256)) &&
      row.checks?.some(c=>c.name==='artifact_integrity' && c.status==='passed');
  }
  const missesEdit=(s,lo,hi)=>s.sourceFps===30 && bounded(s.sourceStart,9599) &&
    bounded(s.sourceEnd,9600) && s.sourceStart<s.sourceEnd && (s.sourceEnd<=lo || s.sourceStart>=hi);
  function influenceRanges(row) {
    const actual=row.timeline?.ranges;
    // Single poses borrowed from a source are not listed as ranges, so every
    // edit of that source can reach this take.
    if (['motion_keyframe','motion_scene','motion_fit'].includes(row.operation) || sceneOf(row)) return;
    if (row.operation!=='motion_loop' || !row.settings?.searchFrames) return actual;
    const requested=row.timeline?.requestedRanges;
    if (actual?.length!==1 || requested?.length!==1 || requested[0].source!==actual[0].source ||
        requested[0].sourceFps!==actual[0].sourceFps || requested[0].sourceStart>actual[0].sourceStart ||
        requested[0].sourceEnd<actual[0].sourceEnd) return;
    return requested;
  }
  // The conclusions about a take: those of its own job, and of the newest analysis that measured this very file. An analysis
  // has the take as its source and not among its files, so it names file and frames in words of its own.
  function conclusions(row,a,report,measured) {
    const own=HyperLinkFindings.about(row,a);
    if (!measured || !report?.findings) return own;
    const later=report.findings.map(f=>{
      const {source,first,last,...args}=f.args||{};
      return source===a.path && bounded(first,a.frames-1) && bounded(last,a.frames-1) && first<=last?{...f,args,frames:[first,last]}:f;
    });
    const left=(own.findingsLeft||0)+(report.findingsLeft||0);
    return {findings:[...(own.findings||[]),...later],...(left?{findingsLeft:left}:{})};
  }
  // Materialize only summaries in the project panel. A review belongs to a
  // master through its recorded source path AND bytes, never by recency.
  async function candidates({dir,lookup,args,ctx,names,catalog}, onlyRefs, frameCounts) {
    if (args.favorite!==undefined && typeof args.favorite!=='boolean' ||
        args.loopMode!==undefined && !['travel','inPlace'].includes(args.loopMode) ||
        [args.speedMin,args.speedMax].some(v=>v!==undefined && (!Number.isFinite(v) || v<0 || v>1000)) ||
        args.speedMin>args.speedMax || args.framesMin>args.framesMax)
      return problem('range','Use an ordered speed range in metres per second, frame range and a valid loop mode.');
    const masters=[], previews=new Map(), companions=new Map(), casts=new Map(), scores=new Map(), analysisByPath=new Map(), full=new Set(), editors=new Map();
    for (const name of names||await fsp.readdir(dir)) {
      if (!/^[a-f0-9]{32}\.json$/.test(name)) continue;
      ctx.signal?.throwIfAborted();
      const row=await lookup(name.slice(0,32));
      if (row?.profile!=='motion'||!delivered(row)||row.legacy) continue;
      for (const a of row.artifacts||[]) {
        if (a.role==='master' && a.type==='motion.clip' && a.path && a.sha256) {
          if ((!onlyRefs || onlyRefs.has(a.ref)) && (!frameCounts || frameCounts.has(a.frames))) masters.push({row,a});
          if (!row.scope) full.add(a.path+'/'+a.sha256);
        } else if (a.role==='preview' && a.type==='video' && a.sourceSha256 && a.sourceEnd && a.path==='motions/'+row.jobId+'/review.mp4') {
          const key=a.sourceSha256;
          if (!previews.has(key)) previews.set(key,[]);
          previews.get(key).push({row,a});
        } else if (companion(a) && a.path && a.sha256) {
          // A cut of a scene is a scene of its own. A film or a viewer file made later belongs to its source.
          const from=sceneOf(row)?.sha256 || row.sources?.[0]?.endsWith('/scene.json') && row.sourceHashes?.[row.sources[0]];
          if (from) casts.set(from,[...(casts.get(from)||[]),{row,a}]);
          if (!companions.has(a.sourceSha256)) companions.set(a.sourceSha256,[]);
          companions.get(a.sourceSha256).push({row,a});
        }
      }
      if (row.operation==='kimodo_score') for (const s of row.ranking||[]) {
        if (!scores.has(s.source)||scores.get(s.source).updated<row.updated) scores.set(s.source,{...s,updated:row.updated,run:row.run});
      }
      if (row.analysis || row.editor) for (const src of row.sources||[]) {
        const key=src+'/'+row.sourceHashes?.[src], collection=row.analysis?analysisByPath:editors;
        if (!collection.has(key) || collection.get(key).updated<row.updated) collection.set(key,row);
      }
    }
    const details=a=>{
      const key=a.path+'/'+a.sha256, report=analysisByPath.get(key), editor=editors.get(key);
      const analysis=report?.analysis;
      const compatible=analysis?.fps===a.fps && analysis.joints===a.joints && analysis.sourceEnd<=a.frames;
      return {...(compatible?{analysis:{...analysis,run:report.run}}:{}),
        ...(!a.profile && compatible && !analysis.sourceStart && analysis.sourceEnd===a.frames && analysis.profile?{profile:analysis.profile}:{}),
        ...(editor?{editor:{...editor.editor,run:editor.run}}:{})};
    };
    const filters = typeof args.query==='string' ? args.query.trim().slice(0,128).toLowerCase().split(/\s+/) : [];
    const wanted=args.action==='compare' ? [args.ref,args.otherRef] : null;
    const annotations=await catalog().load(names,wanted?masters.filter(m=>wanted.includes(m.a.ref)):masters);
    // Older builds could record one file twice. Show the record with labels, otherwise the newest.
    const shown=new Map(), better=(x,y)=>(annotations(x.row,x.a).revision>0)-(annotations(y.row,y.a).revision>0) || x.row.updated-y.row.updated;
    if (!wanted && !onlyRefs && !args.run) for (const m of masters) {
      const file=[m.a.path,m.a.sha256,m.row.scope].join('|');
      if (!shown.has(file) || better(m,shown.get(file))>0) shown.set(file,m);
    }
    const hits=(shown.size?[...shown.values()]:masters).filter(({row,a})=>{
      if (wanted) return wanted.includes(a.ref);
      if (!onlyRefs && !args.run && row.scope && full.has(a.path+'/'+a.sha256)) return false;
      const profile=a.profile||details(a).profile;
      const card=annotations(row,a);
      const speed=profile?.averageSpeedMetresPerSecond;
      if (args.favorite===true && !card.favorite || args.loopMode && args.loopMode!==a.loop?.after?.mode ||
          args.speedMin!==undefined && !(speed>=args.speedMin) || args.speedMax!==undefined && !(speed<=args.speedMax)) return false;
      if (args.startSupport && profile?.startSupport!==args.startSupport ||
          args.endSupport && profile?.endSupport!==args.endSupport) return false;
      if (args.run && args.run!==row.run || args.skeleton && args.skeleton!==a.skeleton ||
          args.framesMin>a.frames || args.framesMax<a.frames) return false;
      const text=[row.operation,row.run,row.jobId,a.ref,a.skeleton,a.fidelity,a.candidate,a.seed,a.performer,a.kit,
        a.frames+'f',a.fps+'fps',profile?.startSupport,profile?.endSupport,a.loop?.after?.mode,
        a.biomechanics?.activity,a.biomechanics?.style,card.category,...card.tags].join(' ').toLowerCase();
      return filters.every(word=>text.includes(word));
    }).sort((x,y)=>y.row.updated-x.row.updated||x.row.run.localeCompare(y.row.run)||x.a.ref.localeCompare(y.a.ref, 'en', {numeric:true}));
    const offset=!wanted && bounded(args.offset,1e6)?args.offset:0;
    const limit=bounded(args.limit,40) && args.limit && !wanted?args.limit:20;
    const items=hits.slice(offset,offset+limit).map(({row,a})=>{
      const scene=sceneOf(row), matches=[...(previews.get(a.sha256)||[]),...(previews.get(scene?.sha256)||[])].filter(({row:producer,a:p})=>shows(producer,p,row,a));
      const score=scores.get(a.path);
      // The newest one, but the one of the same job first.
      const newest=(x,y)=>Number(y.row.jobId===row.jobId)-Number(x.row.jobId===row.jobId) || y.row.updated-x.row.updated;
      const one=(list,type)=>{ const c=list.find(c=>c.a.type===type)?.a; return c && {ref:c.ref,sha256:c.sha256,bytes:c.bytes,frames:c.frames,fps:c.fps}; };
      const near=(companions.get(a.sha256)||[]).filter(c=>belongs(c.row,c.a,row,a)).sort(newest);
      const view=one(near,'motion.view'), glb=one(near,'glb');
      const all=scene?(casts.get(scene.sha256)||[]).filter(c=>shared(c.row,c.a,row)).sort(newest):[], allView=one(all,'motion.view'), allGlb=one(all,'glb');
      const cast=scene && {ref:scene.ref,sha256:scene.sha256,index:performers(row).findIndex(m=>m.ref===a.ref)+1,count:performers(row).length,
        ...(allView?{view:allView}:{}),...(allGlb?{glb:allGlb}:{})};
      const quality=row.quality?{limits:row.quality.limits,passed:row.quality.passed,mode:row.quality.mode,
        acceptedCount:row.quality.acceptedCount,targetAccepted:row.quality.targetAccepted}:undefined;
      const judged=ctx.recheckProject?conclusions(row,a,analysisByPath.get(a.path+'/'+a.sha256),details(a).analysis):{};
      const patch=row.replaceRange && {...row.replaceRange,sourceSha256:row.sourceHashes?.[row.replaceRange.source]};
      if (patch) delete patch.source;
      return {...a,...details(a),run:row.run,jobId:row.jobId,digest:row.digest,operation:row.operation,state:row.state,
        ...(patch?{patch}:{}),
        quality_gate:row.quality_gate,differs:row.differs,conflicts:row.conflicts,warnings:row.warnings,scope:row.scope,delivery:row.delivery,timing:row.timing,reviewUnavailable:row.reviewUnavailable,promptBatch:row.promptBatch,
        updated:row.updated,checks:row.checks,seams:row.seams,quality,catalog:annotations(row,a),...judged,
        ...(row.operation==='kimodo_generate' && row.ranking?{ranking:row.ranking.find(r=>r.candidate===a.candidate)}:{}),
        ...(score?.sha256===a.sha256?{score:{run:score.run,cosine:score.cosine}}:{}),
        ...(cast?{cast}:{}),...(view?{view}:{}),...(glb?{glb}:{}),
        previews:matches.sort((x,y)=>y.row.updated-x.row.updated).slice(0,8).map(p=>p.a)};
    });
    if (wanted) {
      const compared=wanted.map(ref=>items.find(a=>a.ref===ref));
      if (compared.some(x=>!x) || compared[0].path===compared[1].path) return problem('candidate','Use two distinct visible master references.');
      return {ok:true,schema,cached:true,candidates:compared};
    }
    return {ok:true,schema,cached:true,items,total:hits.length,offset,...(!hits.length?{nextActions:[
      'Clear filters or use Motion Studio to scan earlier jobs. Recheck selected job IDs with kimodo_status before reusing.']}: {})};
  }
  // The page draws whole library rows. A model gets what it needs to choose a take, about a fifth of the size.
  // The rows of one named run stay whole.
  function concise(args,reply) {
    if (args?.action!=='library' || args.run || !Array.isArray(reply?.items)) return reply;
    const items=reply.items.map(a=>{
      const {ref,path,sha256,run,jobId,digest,operation,candidate,seed,frames,fps,skeleton,fidelity,state,updated,quality_gate,delivery,scope,profile}=a;
      const failed=a.checks?.filter(c=>c.status==='failed').map(c=>c.name)||[];
      return {ref,path,sha256,run,jobId,digest,operation,candidate,seed,frames,fps,skeleton,fidelity,state,updated,quality_gate,delivery,scope,profile,
        activity:a.biomechanics?.activity,style:a.biomechanics?.style,loopMode:a.loop?.after?.mode,
        performer:a.performer,...(a.cast?{scene:{ref:a.cast.ref,performer:a.cast.index,of:a.cast.count}}:{}),kit:a.kit,fit:a.fit,
        ...(failed.length?{failed}:{}),...(a.differs?{differs:a.differs}:{}),...(a.catalog?.revision?{catalog:a.catalog}:{}),...(a.score?{score:a.score}:{}),
        previews:a.previews.map(p=>({ref:p.ref,startFrame:p.sourceStart,endFrame:p.sourceEnd}))};
    });
    return {...reply,items,details:'Short rows. Add run to library for the measurements, analysis and repair of one job.'};
  }
  function observation(seam) {
    const {startFrame:firstFrame,endExclusive:end}=seam;
    const window=(lo,hi)=>({as:'image',videoMode:'frames',firstFrame:lo,endFrame:hi,overviewCount:4});
    const plans=[window(firstFrame,Math.min(firstFrame+20,end))];
    // Long cross-fades may peak after the first 20 frames. Return separate
    // bounded reads, including the outgoing edge. They are proposals only.
    for (const pair of [seam.peakPair,seam.rotationPeakPair,seam.contactPeakPair,[end-2,end-1]]) {
      if (!pair || plans.some(w=>pair[0]>=w.firstFrame && pair[1]<w.endFrame)) continue;
      const lo=Math.max(firstFrame,Math.min(end-20,pair[0]-9));
      plans.push(window(lo,Math.min(end,lo+20)));
    }
    return {ok:true,seam,partial:plans[0].endFrame!==end,requires:'Frame-aligned preview of this version at 30 fps',
      file_read:plans[0],windows:plans,note:'Numerical evidence only. No video has been read or sent.'};
  }
  // Compile only the timings and the caller's explicit acting choices. An ASR
  // chunk or an energy interval cannot decide which word or speaker owns a cue.
  // This read-only draft has no confirmation token and never edits the ledger.
  async function dialogue(layers,options,lookup,of) {
    const {cueLayer,beats:input}=options;
    const invalid=(beatIndex,reason)=>problem('timing','Check dialogue order, visible cue edges and phase durations.',
      {beatIndex,reason});
    if (!bounded(cueLayer,layers.length-1) || !Array.isArray(input) || input.length<2 || input.length>8 ||
        Object.keys(options).some(k=>!['mode','cueLayer','beats','startMs','endMs'].includes(k)))
      return invalid(0,'duration');
    const layer=layers[cueLayer],record=await resolveRef(lookup,layer.ref);
    const precision=record && of(record.row.profile).precision(record.row,record.a),cues=record?.row.timeline?.segments;
    if (!precision || !cues?.length) return invalid(0,'outside');
    const offset=layer.atMs-layer.inMs,beats=[],phases=[];
    const visible=s=>s.startMs<layer.outMs && s.endMs>layer.inMs;
    const handGestures=['stop-hand','lower-hand','wave','point'];
    for (const [i,raw] of input.entries()) {
      if (!raw || typeof raw!=='object' || Array.isArray(raw) ||
          Object.keys(raw).some(k=>!['cueIndex','edge','action','hand','offsetMs'].includes(k))) return invalid(i,'outside');
      const {cueIndex,edge,offsetMs=0,action}=raw;
      const sided=handGestures.includes(action);
      if (!bounded(cueIndex,cues.length-1) || !['start','end'].includes(edge) ||
          !Number.isSafeInteger(offsetMs) || Math.abs(offsetMs)>60000 ||
          !sided && !['look-up','step','pause'].includes(action) ||
          raw.hand!==undefined && (!sided || !['left','right'].includes(raw.hand))) return invalid(i,'outside');
      const cue=cues[cueIndex],time=cue[edge==='start'?'startMs':'endMs'];
      if (!visible(cue) || time<layer.inMs || time>layer.outMs) return invalid(i,'outside');
      const cueMs=time+offset,targetMs=cueMs+offsetMs;
      if (!bounded(targetMs,maxMs-1)) return invalid(i,'outside');
      if (i && targetMs<=beats.at(-1).targetMs) return invalid(i,'order');
      beats.push({cueIndex,edge,offsetMs,action,...(sided?{hand:raw.hand??'right'}:{}),cueMs,targetMs});
    }
    const {startMs=beats[0].targetMs,endMs=Math.min(layer.outMs,Math.max(...cues.filter(visible).map(s=>s.endMs)))+offset}=options;
    if (!bounded(startMs,maxMs-1) || !bounded(endMs,maxMs) || startMs>=endMs) return invalid(0,'duration');
    const frameAt=ms=>Math.round(((ms-startMs)*30)/1000);
    const frames=frameAt(endMs);
    if (frames>900 || frames<1 || endMs-startMs>30000) return invalid(beats.length-1,'duration');
    for (const [i,b] of beats.entries()) {
      if (b.targetMs<startMs || b.targetMs>=endMs) return invalid(i,'outside');
      b.sourceFrame=frameAt(b.targetMs);
      b.errorMs=startMs+Math.round((b.sourceFrame*1000)/30)-b.targetMs;
    }
    const lead=beats[0].sourceFrame;
    if (beats[0].targetMs>startMs) {
      if (lead<30 || lead>300) return invalid(0,lead<30?'short':'long');
      if (beats.length===8) return invalid(0,'duration');
      phases.push({activity:'idle',seconds:lead/30});
    }
    for (const [i,b] of beats.entries()) {
      b.endFrame=beats[i+1]?.sourceFrame??frames;
      const count=b.endFrame-b.sourceFrame,seconds=count/30;
      if (count<30 || count>300) return invalid(i,count<30?'short':'long');
      if (b.action==='pause') phases.push({activity:'idle',seconds});
      else if (b.action==='step') phases.push({activity:'step',seconds,criteria:{stepsMin:1,stepsMax:1}});
      else phases.push({activity:'interaction',seconds,gesture:b.action,...(b.hand?{hand:b.hand}:{})});
    }
    const budget={generations:0,candidates:0,repairs:0,auditions:1,reviews:0,frameSteps:0};
    // In a step-by-step acting draft the named steps account for the whole
    // blocking. A landing outside the selected walk must still be counted.
    const steps=beats.filter(b=>b.action==='step').length;
    const blocking=steps?{criteria:{stepsMin:steps,stepsMax:steps}}:{};
    return {ok:true,mode:'dialogue',precision,cueLayer,cueRef:record.a.ref,cueSha256:record.a.sha256,
      startMs,endMs,frames,beats,brief:{phases,transition:5,...blocking,budget}};
  }
  // Two takes that can take each other's place in an edit.
  function interchangeable(a,b) {
    return !!a?.path && !!b?.path && a.role==='master' && b.role==='master' && a.type==='motion.clip' &&
      b.type===a.type && a.joints===b.joints && a.frames===b.frames && a.fps===30 && b.fps===30 &&
      a.fidelity!=='contains_estimated_pose' && b.fidelity!=='contains_estimated_pose';
  }
  // The compose request that makes this take again from other sources, or nothing.
  function request(row,output,{paths,replacements,dir}) {
    const ranges=row.timeline?.ranges;
    // Timing keys are approved for a particular take. Its replacement
    // can have different support, speed and contact events at those frames.
    if (row.operation!=='motion_compose' || !output || !row.settings || row.settings.incomplete || row.settings.timeMap ||
        !ranges?.length || ranges.some(r=>r.sourceFps!==30 || !r.source)) return null;
    const selected=new Map(),clips=[];
    for (const [i,r] of ranges.entries()) {
      const original=paths.get(r.source);
      if (!original || original.sha256!==row.sourceHashes?.[r.source]) return null;
      const a=replacements.get(original.ref)||original;
      selected.set(a.ref,a);
      clips.push({ref:a.ref,startFrame:r.sourceStart,endFrame:r.sourceEnd,...(i?{blendFrames:ranges[i-1].endExclusive-r.startFrame}:{})});
    }
    const plan=proposal({...row.settings,clips,expectedFrames:output.frames},selected);
    if (!plan.ok) return null;
    const args={...plan.arguments,...row.settings};
    args.idempotencyKey=short(JSON.stringify(['incremental/v1',path.basename(dir),row.run,args]));
    return args;
  }
  // Whether a finished job is exactly what that request asked for.
  function made(row,output,original,before,args) {
    const {clips,expectedSources,idempotencyKey,...settings}=args;
    if (row.operation!=='motion_compose' || !interchangeable(output,before) ||
        !row.settings || !clips.length || row.timeline?.ranges?.length!==clips.length ||
        Object.keys(row.sourceHashes||{}).length!==Object.keys(expectedSources).length ||
        !Object.entries(expectedSources).every(([p,hash])=>row.sourceHashes?.[p]===hash) ||
        !RuyiMotionEvidence.sameSettings(settings,{expectedFrames:output.frames,...row.settings})) return false;
    let end=0;
    return args.clips.every((c,i)=>{
      const r=row.timeline.ranges[i];
      const start=end-(c.blendFrames||0);
      end=start+c.endFrame-c.startFrame;
      return r.source===c.source && r.sourceStart===c.startFrame && r.sourceEnd===c.endFrame && r.sourceFps===30 &&
        r.startFrame===start && r.endExclusive===end;
    }) && end===args.expectedFrames;
  }
  // What to do with everything that was built from one take when another replaces it.
  async function tasks({args,origin,interval,focus,rows,byFrom,byTo,source,dir,lookup,ctx,of}) {
    const replacement=await resolveRef(lookup,args.replacement);
    const old=origin?.a, fresh=replacement?.a;
    if (fresh?.timeMap?.status==='reverted') return problem('candidate','A rollback cannot replace the original master.');
    if (!old || !fresh || !old.path || !fresh.path || old.role!=='master' || fresh.role!=='master' ||
        old.type!=='motion.clip'||fresh.type!==old.type||old.joints!==fresh.joints||old.frames!==fresh.frames||
        old.fps!==30||fresh.fps!==30||old.path===fresh.path||old.fidelity==='contains_estimated_pose'||
        fresh.fidelity==='contains_estimated_pose') return problem('replacement','Use two distinct matched full skeleton master refs.');
    // Skipping work needs producer evidence, never trust an asserted edit window.
    const edit=replacement.row.replaceRange;
    const verified=edit?.source===old.path && replacement.row.sourceHashes?.[old.path]===old.sha256;
    if (interval && !(verified && args.startFrame<=edit.startFrame && args.endFrame>=edit.endFrame))
      return problem('range','Use the producer-verified replacement range or omit it.');
    const kinds=hyperlinkAffectedBranches({rows,byFrom},origin,replacement,{of,ctx});
    const tasks=[],reused=[];
    for(const to of new Set((byFrom.get(focus.run)||[]).filter(e=>e.kind==='input'&&e.ref===old.ref).map(e=>e.to))) {
      const row=rows.get(to);
      const ranges=row.timeline?.ranges;
      if (to===replacement.row.run) continue;
      if (!reuseCandidate(row)) {
        tasks.push({run:to,action:'review',operation:row.operation,reason:'delivery_unavailable',state:row.state});
        continue;
      }
      if (kinds.get(to)==='reuse') { reused.push(to); continue; }
      if ((byTo.get(to)||[]).some(e=>e.kind==='input' && kinds.get(e.from)==='rebuild')) {
        tasks.push({run:to,action:'review',operation:row.operation,reason:'blocked'}); continue;
      }
      if (row.settings?.timeMap) {
        tasks.push({run:to,action:'review',operation:row.operation,reason:'timing_source_changed'});continue;
      }
      if (row.operation!=='motion_compose' || !row.settings || row.settings.incomplete || row.state!=='done' || !ranges?.length || ranges.some(r=>r.sourceFps!==30)) {
        tasks.push({run:to,action:'review',operation:row.operation});continue;
      }
      const clips=[], selected=new Map();
      for (const [i,r] of ranges.entries()) {
        const current=source(row,r.source);
        const input=r.source===old.path?replacement:current;
        if (!delivered(input?.row)||!current||current.a.sha256!==row.sourceHashes?.[r.source]) return problem('stale','Refresh upstream receipts.');
        selected.set(input.a.ref,input.a);
        clips.push({ref:input.a.ref,startFrame:r.sourceStart,endFrame:r.sourceEnd,...(i?{blendFrames:ranges[i-1].endExclusive-r.startFrame}:{})});
      }
      const plan=proposal({clips,expectedFrames:row.artifacts.find(a=>a.role==='master')?.frames,...row.settings},selected);
      if(!plan.ok) return plan;
      const request={...plan.arguments,...row.settings};
      request.idempotencyKey=short(JSON.stringify(['incremental/v1',path.basename(dir),to,request]));
      tasks.push({run:to,action:'recompose',tool:plan.tool,arguments:request});
    }
    return {ok:true,schema,cached:true,executed:false,verifiedWindow:verified?edit:undefined,tasks,reused,
      recheck:reused.map(run=>({run,tool:'kimodo_status',id:rows.get(run).jobId})),
      note:'Reused means outside the edit in cached records. Verify each delivery with kimodo_status before use. Run tasks via normal permissions. Editor imports need fresh authorization.'};
  }
  const provenEdit=(old,next)=>{
    const edit=next.row.replaceRange;
    return edit?.source===old.a.path && next.row.sourceHashes?.[old.a.path]===old.a.sha256?edit:null;
  };
  const untouched=(a,spans,lo,hi)=>a.fps===30 && spans.every(s=>missesEdit(s,lo,hi));
  return Object.freeze({safePath,manifest,listsFiles,bodyParts,metricKeys,metricsView,qualityView,qualityLimits,shows,companion,belongs,sceneOf,proposal,patchPlan,reuseCandidate,
    influenceRanges,candidates,concise,observation,dialogue,interchangeable,provenEdit,untouched,rebuild:Object.freeze({tool:'motion_compose',request,made,tasks})});
})();
