// Motion: the Motion Engine (toolbox component kimodo) and the video reference worker as HyperLink modules.
// This file knows the tools of the engine, what its reports contain and which of its checks prove a file. It reaches the
// core through the helpers in `core` only. The engine can describe a new tool by itself (_meta in its tool list), so a
// tool that is missing in the table below is still waited for and recorded.

// Which editor an authorized project alias opens, and its project file when the grant names one (06ga).
async function motionEditorProject(files,entry,alias) {
  if (!entry?.cwd || !/^[a-z][a-z0-9_-]{0,31}$/.test(alias)) return null;
  const grant=await files.readJson(entry.cwd,['editor-projects','project-'+alias+'.json']);
  return grant ? {engine:grant.engine,file:Object.values(grant).find(v=>typeof v==='string' && /\.uproject$/i.test(v))} : null;
}
const RuyiMotionModule=core=>{
  const {schema,token,digestPattern,idPattern,bounded,problem,fileFields,sizes,delivered,resolveRef,files}=core;
  const {safePath,bodyParts,metricKeys,metricsView,qualityView,qualityLimits}=RuyiMotionLibrary, library=RuyiMotionLibrary, {proof,broken,unclear,stands,doubt,doubted}=RuyiMotionEvidence;
  // Existing animation: shown only while the connected engine offers the import.
  const assetGuide = "Check kimodo_info for inbox, paths and actual tools. Read motion_guide topics=['engine'] to choose a workflow and topics=['assets'] for animation files. "
    + 'Sample a granted UE sequence with motion_asset_ue. Read any other file with motion_asset_inspect. Then motion_asset_import with its next.arguments, or next.common plus your action and mapping, including expectedSources. '
    + 'Open a missing tool by name first (tool_open, or tool_search in a CLI engine). Edit and export the returned master motion.npz with motion_compose. Check it with motion_analyze and kimodo_review, and read exportReadback. '
    + "Read topics=['delivery'] before writing to a project, which needs separate authorization.";
  // CPU editors that deliver one finished master with their settings.
  const editing = new Set(['motion_compose', 'motion_loop', 'motion_keyframe']);
  const submit={role:'submit',key:'idempotencyKey'}, onCard={...submit,gpu:true,cpu:{argument:'device',value:'cpu'}};
  // keeps: the call never opens a program. grant: it writes to a project and needs its own authorization.
  const tools={
    kimodo_info:{role:'info'}, motion_plan:{role:'query'}, motion_guide:{role:'query'}, motion_editor_inspect:{role:'query',keeps:true},
    kimodo_status:{role:'status',id:'id',wait:'wait',brief:true,keeps:true}, kimodo_cancel:{role:'cancel',id:'id'},
    kimodo_generate:{...onCard,brief:true}, kimodo_score:onCard,
    kimodo_convert:submit, kimodo_review:{...submit,brief:true},
    motion_compose:{...submit,brief:true}, motion_loop:submit, motion_keyframe:submit, motion_follow:submit,
    // Several performers, one take for each car or door, a performance on a finished take, beats and words of a sound.
    motion_scene:submit, motion_fit:submit, motion_perform:submit, motion_listen:submit,
    motion_analyze:submit, motion_audition:{...submit,brief:true},
    motion_asset_inspect:submit, motion_asset_import:submit, motion_asset_ue:submit,
    motion_editor_import:{...submit,grant:true}, motion_editor_playback:{...submit,grant:true},
  };
  const isMain=a=>a?.role==='master' && a.type==='motion.clip';
  // Operations whose masters may be downloaded.
  const masterful=new Set(['kimodo_generate','kimodo_convert','motion_follow','motion_asset_import',...editing,'motion_scene','motion_fit','motion_perform']);

  // ---- receipts ----
  function artifact(row,a,link) {
    if (typeof a?.fidelity === 'string' && token.test(a.fidelity)) row.fidelity = a.fidelity;
    if (a?.unit === 'm') row.unit = 'm';
    if (a?.up === 'Y') row.up = 'Y';
    if (a?.representation === 'local_rotation_matrices') row.representation = a.representation;
    // Eight samples of one generation, twelve cars or doors of one fit.
    if (bounded(a?.candidate,link.operation==='motion_fit'?12:8) && a.candidate) row.candidate = a.candidate;
    // The name a performer has in its scene.
    if (typeof a?.performer==='string' && /^[a-z][a-z0-9_]{0,15}$/.test(a.performer)) row.performer=a.performer;
    if (row.role==='master') {
      for (const key of ['seed','batch','sample','batchSize']) if (bounded(a[key],key==='seed'?0xffffffff:64)) row[key]=a[key];
      if (a.metrics && typeof a.metrics==='object') row.metrics=metricsView(a.metrics);
      if (a.profile) row.profile=RuyiMotionEvidence.profile(a.profile);
      if (typeof a.generationFingerprint==='string' && digestPattern.test(a.generationFingerprint)) row.generationFingerprint=a.generationFingerprint;
      if (a.loop) row.loop=RuyiMotionEvidence.loop(a.loop,a.frames);
      if (a.targets) row.targets=RuyiMotionEvidence.targets(a.targets,0,a.frames);
      if (a.scene) row.scene=RuyiMotionEvidence.scene(a.scene,0,a.frames);
      if (a.space) row.space=RuyiMotionAssessment.space(a.space,0,a.frames);
      if (a.sceneSummary) row.sceneSummary=RuyiMotionAssessment.summary(a.sceneSummary,false);
      if (a.spaceSummary) row.spaceSummary=RuyiMotionAssessment.summary(a.spaceSummary,true);
      if (a.biomechanics) row.biomechanics=RuyiMotionAssessment.biomechanics(a.biomechanics,0,a.frames,a.fps);
      // One take for each car or door. What its poses reached is said per take, not per job.
      if (row.candidate && a.keys?.schema==='ruyi.motion.keys.v1' && typeof a.keys.passed==='boolean')
        row.fit={...(a.keys.draft===true?{draft:true}:{passed:a.keys.passed}),...Object.fromEntries(['failedTargets','failedContacts','outOfReach','overlaps'].filter(k=>bounded(a.keys[k],9600)).map(k=>[k,a.keys[k]]))};
      if (a.repair) row.repair=RuyiMotionEvidence.repair(a.repair,metricsView);
      if (a.timeMap && typeof a.sourceSha256==='string' && digestPattern.test(a.sourceSha256)) {
        row.timeMap=RuyiMotionTiming.report(a.timeMap,link.settings?.timeMap,a.frames);
        row.sourceSha256=a.sourceSha256;
      }
    }
    if (['proxy','preview'].includes(row.role) && typeof a?.sourceSha256==='string' && digestPattern.test(a.sourceSha256)) {
      row.sourceSha256=a.sourceSha256;
      if (bounded(a.sourceStart,9599) && bounded(a.sourceEnd,9600) && a.sourceEnd>a.sourceStart &&
          Number.isFinite(a.sourceFps) && a.sourceFps>0 && a.sourceFps<=240) {
        row.sourceStart=a.sourceStart;
        row.sourceEnd=a.sourceEnd;
        row.sourceFps=a.sourceFps;
        row.frameAligned=a.frameAligned===true && a.fps===a.sourceFps && a.frames===a.sourceEnd-a.sourceStart;
      }
    }
    if (row.type==='motion.view' && bounded(a.characters,16) && a.characters>1) row.characters=a.characters;
    if (library.companion(row) && typeof a.sourceSha256==='string' && digestPattern.test(a.sourceSha256)) row.sourceSha256=a.sourceSha256;
    fileFields(this,row,a);
    if (typeof a?.skeleton === 'string' && /^[a-zA-Z0-9_.-]{1,48}$/.test(a.skeleton)) row.skeleton = a.skeleton;
    return sizes(row,a,['bytes', 'fps', 'frames', 'joints']);
  }
  function receipt(item,link) {
    if (link.sourceHashes) {
      // Retain hashes of inbox inputs without storing their filenames.
      const inputs=Object.entries(link.sourceHashes).filter(([key,val])=>!safePath(key) && digestPattern.test(val)).map(([,val])=>val);
      item.sources=[...new Set([...(item.sources||[]),...inputs])].slice(0,128);
    }
    if (Array.isArray(link.timeline?.ranges)) {
      item.timeline = { unit: 'frames', fps: 30, ranges: link.timeline.ranges.slice(0,24).map(x => ({
        ...(safePath(x?.source) ? { source: x.source } : {}),
        ...Object.fromEntries(['sourceStart','sourceEnd','sourceFps','startFrame','endExclusive']
          .filter(k => Number.isFinite(x?.[k])).map(k => [k,x[k]]))
      })) };
      if (Array.isArray(link.timeline.requestedRanges)) {
        item.timeline.requestedRanges=link.timeline.requestedRanges.slice(0,24).filter(r=>safePath(r?.source) &&
          bounded(r.sourceStart,9599) && bounded(r.sourceEnd,9600) && r.sourceStart<r.sourceEnd &&
          Number.isFinite(r.sourceFps) && r.sourceFps>0 && r.sourceFps<=240).map(({source,sourceStart,sourceEnd,sourceFps})=>
            ({source,sourceStart,sourceEnd,sourceFps}));
      }
    }
    if (Array.isArray(link.seams)) item.seams = link.seams.slice(0, 23).filter(s =>
      bounded(s?.startFrame, 3599) && bounded(s.endExclusive, 3600) && s.endExclusive > s.startFrame).map(s => {
        const seam = { startFrame: s.startFrame, endExclusive: s.endExclusive };
        for (const key of [...metricKeys,'contactCorrectionMetres']) {
          if (Number.isFinite(s[key])) seam[key] = s[key];
        }
        for (const key of ['peakPair','rotationPeakPair','contactPeakPair']) {
          const pair=s[key];
          if (Array.isArray(pair) && pair.length===2 && pair.every(n=>bounded(n,3599) && n>=s.startFrame && n<s.endExclusive) &&
              pair[1]===pair[0]+1) seam[key]=pair;
        }
        return seam;
      });
  }
  const shortBatch = row=>row.quality?.mode==='per_candidate' && row.quality.passed===false &&
    row.quality.acceptedCount>0 && row.quality.acceptedCount<row.quality.targetAccepted;
  const partial = row => row.operation==='kimodo_generate' && (shortBatch(row) || row.reviewUnavailable?.reason==='preview_failed') ||
    !!row.differs?.includes('report') && !!row.artifacts?.some(isMain);
  // Everything the engine reports about a finished job beside its files. Only other files, other sources, another job or
  // another project than the request asked for end the receipt.
  function finish(row,link,{name,args,id,result,part}) {
    const odd=link.checks.some(c=>typeof c?.name!=='string' || !token.test(c.name) || typeof c.status!=='string' || !token.test(c.status)) ||
      link.artifacts.some(a=>typeof a.type!=='string' || typeof a.role!=='string' || !token.test(a.type) || !token.test(a.role)) ||
      row.unlisted || !library.listsFiles(result.files,link.artifacts) || RuyiMotionEvidence.left(row,link) || RuyiMotionEvidence.misplaced(link.checks,link.operation,link);
    delete row.unlisted;
    if (odd) doubt(row);
    if (link.timing) row.timing=RuyiMotionEvidence.timing(link.timing);
    // The name of the car or door stands beside the take. It is no part of the digest.
    if (row.operation==='motion_fit') for (const take of Array.isArray(result.result?.takes)?result.result.takes.slice(0,12):[]) {
      const a=row.artifacts.find(a=>isMain(a) && a.path===take?.path);
      if (a && typeof take.kit==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _.,()'+-]{0,199}$/u.test(take.kit)) a.kit=take.kit.length>80?take.kit.slice(0,79)+'\u2026':take.kit;
    }
    if (row.operation==='kimodo_review' && result.result?.source==='video') {
      const review=result.result;
      const video=row.artifacts.find(a=>a.type==='video' && a.role==='preview');
      const paired=video && video.frames===review.frameCount && video.fps===review.fps &&
        digestPattern.test(video.sourceSha256) && video.sourceSha256===review.sourceSha256;
      row.facingEvidence=RuyiMotionEvidence.facing(paired && review.facingEvidence,video?.frames,review.sideCorrections);
    }
    if (link.promptBatch!==undefined) {
      const masters=row.artifacts.filter(a=>a.role==='master' && a.type==='motion.clip');
      row.promptBatch=RuyiMotionEvidence.promptBatch(link.promptBatch,masters);
      if (!row.promptBatch || row.operation!=='kimodo_generate') { delete row.promptBatch; doubt(row); }
    }
    if (part) { row.scope='masters'; row.originDigest=link.originDigest; }
    if (link.sourceHashes && row.sources) row.sourceHashes = Object.fromEntries(row.sources.filter(p => safePath(p) &&
      digestPattern.test(link.sourceHashes[p])).map(p => [p, link.sourceHashes[p]]));
    if (row.operation==='kimodo_score' && Array.isArray(result.result?.ranking)) {
      row.ranking=result.result.ranking.slice(0,32).filter(s=>safePath(s?.source) && row.sourceHashes?.[s.source] &&
        Number.isFinite(s.cosine) && Math.abs(s.cosine)<=1.00001).map(s=>({source:s.source,sha256:row.sourceHashes[s.source],cosine:s.cosine}));
    }
    row.delivery = row.artifacts.some(a => a.type === 'unreal.bundle') ? 'ue_package_only' : 'engine_output';
    if (row.operation === 'motion_editor_import') {
      const {engine,project,asset,frames,fps,tracks,revision,sha256,bytes,sampledFrames,reloaded,verifyOnlyId} = link.editor || {};
      // The asset has to come from the file, and lie in the project, that were asked for.
      const asked=name!=='motion_editor_import' || project===args.project && row.sources?.length===1 && args.source===row.sources[0] &&
        args.expectedSources?.[args.source]===row.sourceHashes?.[args.source] && verifyOnlyId===args.verifyOnlyId;
      if (!asked) Object.assign(row,{state:'invalid',contradicted:'request'});
      // Also one performer of a scene and one take of a fit.
      else if (row.sources?.length!==1 || !/^jobs\/[a-f0-9]{32}\/(?:\d{2}\/)?motion\.npz$/.test(row.sources[0]) || !row.sourceHashes?.[row.sources[0]] ||
          verifyOnlyId!==undefined && (typeof verifyOnlyId!=='string' || !idPattern.test(verifyOnlyId) || verifyOnlyId===id) ||
          reloaded!==true || !['ue','blender','godot'].includes(engine) || asset!=='Ruyi_'+(verifyOnlyId??id) ||
          typeof project!=='string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(project) ||
          !bounded(frames,3600) || frames<3 || fps!==30 || !bounded(tracks,1024) || !tracks ||
          !digestPattern.test(revision) || !digestPattern.test(sha256) || !bounded(bytes,2**40) || !bytes ||
          !Array.isArray(sampledFrames) || !sampledFrames.length || sampledFrames.length>128 ||
          !sampledFrames.every(i=>bounded(i,frames-1)) || !row.checks.some(c=>c.name==='editor_asset_reload' && c.status==='passed') ||
          !row.artifacts.some(a=>a.type==='editor.report')) doubt(row);
      else {
        row.editor={engine,project,asset,frames,fps,tracks,revision,sha256,bytes,sampledFrames,reloaded};
        if (verifyOnlyId) row.editor.verifyOnlyId=verifyOnlyId;
        // Present only when the actor must be moved to meet the objects.
        const spot=link.editor.placement, size=link.editor.characterScale;
        const near=(v,max)=>Number.isFinite(v) && Math.abs(v)<=max;
        if (spot!==undefined) {
          if (near(spot?.xMetres,10000) && near(spot.zMetres,10000) && (spot.yawDegrees===undefined || near(spot.yawDegrees,180)))
            row.editor.placement={xMetres:spot.xMetres,zMetres:spot.zMetres,
              ...(spot.yawDegrees!==undefined?{yawDegrees:spot.yawDegrees}:{})};
          else doubt(row);
        }
        if (size!==undefined) {
          // The asset is already in the project. An odd size is for the user to see, not a reason to import again.
          if (near(size,100) && size>0) row.editor.characterScale=size;
          else doubt(row);
        }
        const rig=link.editor.targetRig;
        if (rig && typeof rig.profile==='string' && digestPattern.test(rig.profile) && bounded(rig.mapped,1024) &&
            Number.isFinite(rig.scale) && rig.scale>0 && ['travel','inPlace'].includes(rig.rootMotion) &&
            bounded(rig.skinnedMeshes,4096) && [rig.maxPositionErrorMetres,rig.maxRotationErrorDegrees].every(v=>Number.isFinite(v)&&v>=0)) {
          row.editor.targetRig={profile:rig.profile,mapped:rig.mapped,scale:rig.scale,rootMotion:rig.rootMotion,
            skinnedMeshes:rig.skinnedMeshes,maxPositionErrorMetres:rig.maxPositionErrorMetres,maxRotationErrorDegrees:rig.maxRotationErrorDegrees};
          if (bounded(rig.supportFrames,frames)) {
            row.editor.targetRig.supportFrames=rig.supportFrames;
            if (Number.isFinite(rig.heightOffsetMetres)) row.editor.targetRig.heightOffsetMetres=rig.heightOffsetMetres;
            if (rig.supportFrames && Number.isFinite(rig.supportHeightP95Metres) && rig.supportHeightP95Metres>=0)
              row.editor.targetRig.supportHeightP95Metres=rig.supportHeightP95Metres;
          }
        }
        if (rig && !row.editor.targetRig) doubt(row); else if (rig?.comparison!==undefined) {
          const checked=engine==='godot' && row.editor.targetRig &&
            RuyiMotionAssessment.rigComparison(rig.comparison,frames,rig.rootMotion);
          if (!checked) doubt(row);
          else row.editor.targetRig.comparison=checked;
        }
        if (rig?.footLock!==undefined) {
          const lock=RuyiMotionAssessment.footLock(rig.footLock,row.editor.targetRig);
          if (!lock) doubt(row);
          else row.editor.targetRig.footLock=lock;
        }
        if (rig?.cycleClosure!==undefined) {
          const cycle=RuyiMotionAssessment.cycleClosure(rig.cycleClosure,row.editor.targetRig);
          if (!cycle) doubt(row);
          else row.editor.targetRig.cycleClosure=cycle;
        }
        row.delivery='editor_asset_reloaded';
      }
    }
    if (row.operation==='motion_editor_playback') {
      const submitted=name==='motion_editor_playback'?args:null, editor=RuyiMotionEvidence.playback(link.editor,row,submitted);
      if (RuyiMotionEvidence.otherPlayback(link.editor,row,submitted)) Object.assign(row,{state:'invalid',contradicted:'request'});
      else if (!editor) doubt(row);
      else { row.editor=editor; row.delivery='editor_playback_verified'; }
    }
    if (row.operation==='motion_analyze') {
      const a=link.artifacts.find(a=>a.path.endsWith('/analysis.json')), src=row.sources?.[0];
      const analysis=RuyiMotionEvidence.analysis(link.analysis,metricsView,qualityLimits);
      const numeric=analysis?.numericStatus??analysis?.status;
      const from=[...Object.values(row.sourceHashes||{}),...(row.sources||[])].filter(v=>digestPattern.test(v)), measured=digestPattern.test(a?.sourceSha256) && from.length>0;
      if (measured && !from.includes(a.sourceSha256)) row.state='invalid';
      else if (!analysis || row.sources?.length!==1 || !measured ||
          !['measured','passed'].includes(numeric) && !row.checks.some(c=>c.name==='analysis_limits' && c.status===numeric)) doubt(row);
      else row.analysis=analysis;
    }
    if (editing.has(row.operation) && link.settings!==undefined) {
      row.settings=RuyiMotionEvidence.settings(link.settings,()=>doubt(row));
      if (!row.settings) { delete row.settings; doubt(row); }
    }
    const scenes=row.checks.filter(c=>c.name==='scene_constraints');
    const authored=link.artifacts.filter(a=>a.scene!==undefined);
    const diagnostic=row.operation==='motion_analyze';
    if (scenes.length && row.operation!=='kimodo_generate' || authored.length || link.settings?.scene!==undefined || link.settings?.repairScene ||
        link.analysis?.scene!==undefined) {
      const file=authored[0];
      const measured=diagnostic ? row.analysis?.scene :
        file && RuyiMotionEvidence.scene(file.scene,0,file.frames,row.settings?.scene);
      if (!measured || scenes.length!==1 || measured.status!==scenes[0].status ||
          (diagnostic ? authored.length || measured.repair.requested :
            !['motion_compose','motion_loop'].includes(row.operation) || authored.length!==1 || file.role!=='master' ||
            !row.settings?.scene || measured.repair.requested!==!!row.settings.repairScene)) {
        if (row.analysis) delete row.analysis.scene;
        for (const a of row.artifacts) delete a.scene;
        doubt(row);
      }
    }
    if (!row.legacy && !RuyiMotionAssessment.reconcile(row,link,qualityLimits,RuyiMotionEvidence)) row.state='invalid';
    row.delivery=RuyiMotionEvidence.missed(row)[0]||row.delivery;
    if (row.operation==='kimodo_generate' && link.replaceRange) {
      const {source,startFrame,endFrame,generatedFrames,preservedFrames,bodyPart='fullbody',strength=1,blendFrames}=link.replaceRange;
      if (safePath(source) && row.sourceHashes?.[source] && bounded(startFrame,9599) && bounded(endFrame,9600) &&
          endFrame>startFrame && endFrame-startFrame===generatedFrames && bounded(preservedFrames,9600) &&
          row.artifacts.some(a=>a.role==='master' && a.frames===generatedFrames+preservedFrames && a.frames>=endFrame) &&
          row.checks.some(c=>c.name==='outside_unchanged' && c.status==='passed') &&
          bodyParts.has(bodyPart) && Number.isFinite(strength) && strength>=.01 && strength<=1 &&
          (blendFrames===undefined || bounded(blendFrames,Math.min(120,Math.floor(generatedFrames/2))) && blendFrames>=2) &&
          (bodyPart==='fullbody'||row.checks.some(c=>c.name==='unselected_unchanged' && c.status==='passed')))
        row.replaceRange={source,startFrame,endFrame,generatedFrames,preservedFrames,bodyPart,strength,
          ...(blendFrames!==undefined?{blendFrames}:{})};
      else doubt(row);
    }
    if (link.quality && !(row.quality=qualityView(link.quality))) { delete row.quality; doubt(row); }
    const previewCheck=link.checks.find(c=>c?.name==='preview_unavailable');
    if (result.state==='partial') {
      const masters=row.artifacts.filter(a=>a.type==='motion.clip' && a.role==='master');
      if (previewCheck && previewCheck.status==='not_verified' && bounded(previewCheck.candidate,8) && previewCheck.candidate>0 &&
          previewCheck.reason===(masters.length>=previewCheck.candidate?'preview_failed':'candidate_not_accepted') &&
          !row.artifacts.some(a=>a.role==='preview' || a.role==='proxy'))
        row.reviewUnavailable={candidate:previewCheck.candidate,reason:previewCheck.reason};
      const approved=shortBatch(row)?
        row.checks.some(c=>c.name==='numerical_quality' && c.status==='partial') && masters.length===row.quality.acceptedCount:
        row.reviewUnavailable?.reason==='preview_failed' && (!link.quality || row.quality?.passed===true &&
          row.checks.some(c=>c.name==='numerical_quality' && c.status==='passed') && masters.length===row.quality.acceptedCount);
      if (row.state==='done' && row.operation==='kimodo_generate' && result.code==='motion.partial' && approved &&
          (!previewCheck || row.reviewUnavailable) && masters.length>0 && masters.every((m,i)=>m.candidate===i+1 && m.metrics)) row.state='partial';
      // Not finished for a reason that is new here. What it made can still be looked at.
      else if (row.state==='done' && masters.length) { row.state='partial'; doubt(row); }
      else row.state='invalid';
    } else if (row.quality?.passed===false || previewCheck) doubt(row);
  }
  // Execution, file integrity and artistic/functional checks are independent.
  // Persist only bounded codes, never free-form notes from the engine.
  function verdict(row, report = {}) {
    const candidates = Array.isArray(row.audition?.candidates) ? row.audition.candidates.slice(0,64) : [];
    const conflicts = [];
    const warnings = [];
    const conflict = v => (v?.status ?? v) === 'conflict';
    for (const c of candidates) {
      if (!c) continue;
      if (conflict(c.intent)) conflicts.push({ candidate:c.index, kind:'intent' });
      const start=conflicts.length;
      for (const p of Array.isArray(c.phases)?c.phases.slice(0,64):[]) {
        if (!p) continue;
        for (const kind of ['gesture','intent']) if (conflict(p[kind]))
          conflicts.push({ candidate:c.index, phase:p.index, kind });
      }
      if (start===conflicts.length && (conflict(c.phaseIntentStatus)||conflict(c.phaseGestureStatus)))
        conflicts.push({candidate:c.index,kind:'phase'});
    }
    const keys = report?.keys;
    const warningCount = [keys?.warnings, report?.warnings].reduce((n,v)=>Math.max(n,Array.isArray(v)?v.length:0),0);
    if (warningCount) warnings.push({ kind:'engine', count:warningCount });
    if (row.artifacts?.some(a=>a.type==='motion.proxy' && (a.joints===15 || !a.joints && row.operation==='kimodo_review')))
      warnings.push({kind:'proxy_15_joints_no_fingers'});
    for (const check of RuyiMotionEvidence.judged(row)) {
      if (['failed','invalid'].includes(check.status)) conflicts.push({kind:check.name});
      else if (['inconclusive','not_verified'].includes(check.status)) warnings.push({kind:check.name});
    }
    // The engine and this build do not come to the same order, pick or score (04jt).
    if (row.differs?.length) warnings.push({kind:'assessment_differs',parts:row.differs});
    if (keys?.passed===false && !RuyiMotionEvidence.draft(row)) conflicts.push({kind:'keyframe_targets'});
    const failed = conflicts.length || row.quality?.passed===false || row.audition?.status==='failed';
    // A scene says it for all performers, a fit counts its takes, a performance compares the contacts with its source.
    const together = row.operation==='motion_scene' && report?.passed===true || row.operation==='motion_fit' && report?.count>0 && report.passed===report.count ||
      row.operation==='motion_perform' && row.checks?.some(c=>c.name==='contacts_kept' && c.status==='passed');
    const evaluated = keys?.passed===true || row.quality?.passed===true || row.audition?.status==='passed' || together;
    const gate = failed ? 'fail' : row.state==='done' && evaluated && !row.differs?.length &&
      !row.checks?.some(c=>c.status==='inconclusive') ? 'pass' : 'not_evaluated';
    return { execution_state:row.state, quality_gate:gate, conflicts:conflicts.slice(0,32), warnings:warnings.slice(0,24) };
  }
  // The numbers behind a join (support mismatch, foot slides, push on the body), also for this answer only.
  const numbers=(v,depth=3)=>typeof v==='number'?Number.isFinite(v)?v:undefined:typeof v==='boolean'?v:
    typeof v==='string'?/^[a-z][a-z0-9_. -]{0,47}$/i.test(v)?v:undefined:!v || !depth?undefined:
    Array.isArray(v)?v.slice(0,8).map(x=>numbers(x,depth-1)).filter(x=>x!==undefined):
    Object.fromEntries(Object.entries(v).slice(0,16).filter(([k])=>/^[a-z][a-zA-Z0-9]{0,47}$/.test(k))
      .map(([k,x])=>[k,numbers(x,depth-1)]).filter(([,x])=>x!==undefined));
  function joins(seams,link,body) {
    const told=Array.isArray(body?.seams)?body.seams:[];
    return seams.map(s=>{
      const from={...told.find(x=>x?.startFrame===s.startFrame && x.startFrame+x.frames===s.endExclusive),
        ...link.seams.find(x=>x?.startFrame===s.startFrame && x.endExclusive===s.endExclusive)};
      return {...s,...Object.fromEntries(['phase','feet','boundary','sourceHorizontalAcceleration',
        'headingDeltaDegrees','headingAlignedBy','preEditMaxRootStepMetres']
        .map(k=>[k,numbers(from[k])]).filter(([,v])=>v!==undefined))};
    });
  }
  // The receipt in the same answer already has these parts of a finished edit, so they are not sent twice.
  function unrepeated(result,row) {
    const body=result.result, masters=row.artifacts?.filter(a=>a.role==='master')||[];
    if (!body || typeof body!=='object' || Array.isArray(body) || !masters.length) return result;
    const {timing,...rest}=result;
    const twice=k=>k==='seams'?row.seams?.length>0:masters.length===1 && ['metrics','profile','repair'].includes(k) && !!masters[0][k];
    return {...rest,...(timing && !row.timing?{timing}:{}),result:Object.fromEntries(Object.entries(body).filter(([k])=>!twice(k)))};
  }
  function outcome(answer,row,notes=new Map()) {
    if (!row) return answer;
    const fields = row.quality_gate ? {execution_state:row.state,quality_gate:row.quality_gate,
      conflicts:row.conflicts||[],warnings:row.warnings||[]} : verdict(row);
    for (const key of ['conflicts','warnings'])
      fields[key]=fields[key].map(x=>notes.has(x.kind)?{...x,reason:notes.get(x.kind)}:x);
    const result={...answer,...fields};
    const look=answer.result?.look;
    if (Array.isArray(look)) {
      const groups=new Map();
      for (const item of look.slice(0,200)) {
        if (!Number.isInteger(item?.frame) || !['depth','hidden-hand'].includes(item.kind)) continue;
        const side=item.side || (typeof item.limb==='string'?item.limb.split('-')[0]:undefined);
        const key=[item.frame,side].join('/');
        if (!groups.has(key)) groups.set(key,{frame:item.frame,side,signals:[],options:[]});
        const group=groups.get(key);
        group.signals.push(item.kind);
        if (Array.isArray(item.notes)) group.options.push(...item.notes.slice(0,4));
      }
      result.occlusions=[...groups.values()].filter(g=>new Set(g.signals).size>1);
    }
    if (fields.quality_gate==='fail') {
      if (answer.eligibility) {
        const affected = new Set(fields.conflicts.map(c=>c.candidate).filter(Boolean));
        const usable=row.audition?.candidates?.filter(c=>c.eligible && !affected.has(c.index))||[];
        const eligible=usable.length;
        result.eligibility={...answer.eligibility,numericalStatus:answer.eligibility.status,
          status:eligible?'passed_with_conflicts':'failed',eligible,...(eligible && !affected.has(answer.eligibility.recommendedIndex)?{}:{recommendedIndex:null})};
      }
      result.nextActions=['Inspect conflicts before use. Correct the failed phase or key poses and reassess. A preview is not approval.'];
    }
    if (row.differs?.includes('report')) result.nextActions=[...(Array.isArray(result.nextActions)?result.nextActions:[]),'The files are verified. This workbench could not use a part of the engine report and left it out. Show the result to the user before relying on it.'];
    if (answer.reasons?.includes('insufficient_budget') && answer.reasons.includes('review_required'))
      result.nextActions=[...(Array.isArray(result.nextActions)?result.nextActions:[]),'Review budget exhausted. Preview existing files locally or ask before increasing budget.reviews. Do not regenerate.'];
    return result;
  }

  // ---- the engine while it works ----
  // Engines before 2.2 say in words where a job stands in the line.
  function queue(result) {
    const match = typeof result.stage === 'string' && /^queued( for GPU)? \((\d{1,2}) ahead\)$/.exec(result.stage);
    if (match && bounded(Number(match[2]), 63)) return { lane: match[1] ? 'gpu' : 'studio', ahead: Number(match[2]) };
    if (result.stage === 'queued') return { lane: 'studio',
      ...(bounded(result.queuePosition, 64) && result.queuePosition > 0 ? { ahead: result.queuePosition - 1 } : {}) };
  }
  // Only stages of the engine that are known word for word are kept. Its text can name files.
  const stages = new RegExp(('^(?:queued|loading|GPU memory preflight|text encoding and diffusion|diffusion N/N|exporting|exporting prompt N/N|Blender|' +
    'reading clip N|reading key poses|reading animation asset|reading UE Animation Sequence|retargeting source skeleton to SOMA 77|' +
    'solving bodies, hands and contacts|solving wrist and ankle targets|rebuilding joint and contact tracks|' +
    'measuring reference motion|measuring pinned poses|measuring motion preferences N/N|checking motion N/N|checking cyclic pose and velocity|' +
    'checking local timing, support and motion peaks against the source|checking bounded repairs against the original support intervals|' +
    'checking bounded scene corrections|checking bounded local joint corrections|' +
    'preparing UE animation|baking full skeleton in Blender|finalizing|publishing)$').replace(/N/g, '\\d{1,4}'));
  function stage(text) {
    const known = typeof text === 'string' ? text.replace(/^loading [^\n]{1,100}$/, 'loading') : '';
    return stages.test(known) ? known : undefined;
  }
  // Local status is advisory only. It can retire a spinner but cannot create
  // a verified master or publish a selection. Only kimodo_status can do that.
  async function localState(root,row) {
    if (!['submitting','running','cancelling'].includes(row?.state)) return;
    const told=await localStatus(root,row.jobId);
    if (['failed','cancelled','done','partial'].includes(told?.state)) return told.state;
  }
  // The state in that file and when it was written, or nothing without a readable file. The engine finds out that a
  // worker died only when it is asked, so an old 'running' proves little.
  async function localStatus(root,id) {
    if (!root || !idPattern.test(id)) return;
    const status=await files.readJson(root,['jobs',id,'status.json']);
    if (status?.id!==id || typeof status.state!=='string') return;
    const written=await fsp.stat(path.join(root,'jobs',id,'status.json')).catch(()=>null);
    return {state:status.state,at:written?.mtimeMs||0,words:JSON.stringify([status.state,status.stage,status.progress]).slice(0,400)};
  }
  // The engine has no code for an id it does not know. It raises an error in plain words, and there is no such job on the disk.
  const disowns=async(result,root,id)=>result?.ok===false && result.executed!==false && !result.state && !!root && !await localStatus(root,id);
  function studio(entry) {
    const real=p=>{ try { return fs.realpathSync.native(p); } catch { return ''; } };
    if (!entry?.cwd || !path.isAbsolute(entry.cwd)) return '';
    return real(path.join(entry.cwd,'studio')) || path.join(real(entry.cwd) || entry.cwd,'studio');
  }
  // A receipt from before the identity changed belongs to this studio when the engine's record of the job lies here and
  // names the same files. The job folder alone is not enough: two studios given the same idempotencyKey use the same job ID.
  async function adopts(receipt,root) {
    const status = idPattern.test(receipt.jobId) && await files.readJson(root, ['jobs',receipt.jobId,'status.json']);
    if (!status || status.id !== receipt.jobId) return false;
    const hashes = new Set(Array.isArray(status.rlink?.artifacts) ? status.rlink.artifacts.map(a => a?.sha256) : []);
    return !(receipt.invalidated || receipt.artifacts || []).some(a => a.sha256 && !hashes.has(a.sha256));
  }
  // Only the masters of a job, verified again without its previews and reports. That is a receipt of its own.
  const scoped=(name,args)=>name==='kimodo_status' && args.scope==='masters'?{name:'masters',suffix:'/masters',args:{scope:'masters'}}:null;
  const asPart=suffix=>suffix==='/masters'?{scope:'masters'}:undefined;
  function wrongScope(result,link,part) {
  return !!part!==!!result.scope || !!part!==!!link?.scope || !!part &&
      (result.scope!=='masters' || link.scope!=='masters' || !digestPattern.test(link.originDigest) ||
      !['motion.master_verified','motion.partial'].includes(result.code) || !link.artifacts.length ||
      !link.artifacts.every(a=>a.role==='master' && a.type==='motion.clip' && a.path.endsWith('/motion.npz')) ||
      !link.checks.some(c=>c?.name==='master_integrity' && c.status==='passed') ||
      !link.checks.some(c=>c?.name==='auxiliary_integrity' && c.status==='not_verified'));
  }

  // ---- kimodo_info, the grants and Motion Studio ----
  async function legacyDigest(root,relative,budget) {
    if (!/^jobs\/[a-f0-9]{32}\/(?:\d{2}\/)?motion\.npz$/.test(relative)) return;
    try {
      let dir=await fsp.realpath(root);
      for (const part of relative.split('/').slice(0,-1)) {
        dir=path.join(dir,part);
        if (!(await fsp.lstat(dir)).isDirectory()) return;
      }
      const file=path.join(dir,'motion.npz'), before=await fsp.lstat(file);
      if (!before.isFile() || before.nlink!==1 || !before.size || before.size>Math.min(budget.bytes,32*1024*1024)) return;
      const handle=await fsp.open(file,'r');
      try {
        const st=await handle.stat();
        if (st.dev!==before.dev || st.ino!==before.ino || st.size!==before.size) return;
        budget.bytes-=st.size;
        const bytes=Buffer.alloc(st.size);
        if ((await handle.read(bytes,0,bytes.length,0)).bytesRead===st.size)
          return crypto.createHash('sha256').update(bytes).digest('hex');
      } finally {await handle.close();}
    } catch { return undefined; }
  }
  async function studioReport({args,ctx,config,row}) {
    const {entry}=row;
    if (!entry?.cwd || !mcpToolAllowed(entry,'kimodo_status') || !mcpToolAllowed(entry,'kimodo_info'))
      return problem('disabled','Motion Engine is unavailable for this project.');
    const root=path.join(entry.cwd,'studio');
    const referenceWorker=workerState(config,entry);
    const grants=[];
    if (mcpToolAllowed(entry,'motion_editor_inspect')) {
      const dir=path.join(entry.cwd,'editor-projects');
      const st=await fsp.lstat(dir).catch(()=>null);
      if (st?.isDirectory() && !st.isSymbolicLink()) {
        for (const name of (await fsp.readdir(dir)).filter(n=>/^project-[a-z][a-z0-9_-]{0,31}\.json$/.test(n)).slice(0,128)) {
          const g=await files.readJson(entry.cwd,['editor-projects',name]);
          if (['ue','godot','blender'].includes(g?.engine))
            grants.push({alias:name.slice(8,-5),engine:g.engine,writable:g.write===true});
        }
      }
    }
    const info={ok:true,referenceWorker,grants,studio:root,items:[]};
    if (!args.scan) return info;
    const dir=path.join(root,'jobs'), st=await fsp.lstat(dir).catch(()=>null);
    if (!st?.isDirectory() || st.isSymbolicLink()) return info;
    const ids=(await fsp.readdir(dir)).filter(id=>idPattern.test(id)).sort();
    const offset=bounded(args.offset,1e6)?args.offset:0;
    info.jobCount=ids.length;
    if (offset+120<ids.length) info.nextOffset=offset+120;
    const budget={bytes:256*1024*1024};
    for (const id of ids.slice(offset,offset+120)) {
      ctx.signal?.throwIfAborted();
      const status=await files.readJson(root,['jobs',id,'status.json']);
      if (status?.id!==id || !['done','partial'].includes(status.state)) continue;
      const link=library.manifest(status);
      if (!link) continue; else link.checks=link.checks.filter(c=>c && typeof c.name==='string');
      const gate=verdict({...link,state:status.state},status.result);
      for (const a of link.artifacts) {
        if (a.type!=='motion.clip' || !a.path.endsWith('/motion.npz')) continue;
        if (link.legacy) a.sha256=await legacyDigest(root,a.path,budget);
        if ((!link.legacy && a.role!=='master') || !digestPattern.test(a.sha256)) continue;
        info.items.push({id,path:a.path,sha256:a.sha256,legacy:!!link.legacy,operation:tools[link.operation]?.role==='submit'?link.operation:undefined,
          seconds:bounded(a.frames,1000000) && bounded(a.fps,240) && a.fps ? a.frames/a.fps : undefined,
          quality_gate:gate.quality_gate});
      }
    }
    return info;
  }
  function workerState(config, entry) {
    const enabled = enabledToolboxComponents(config);
    const engine = enabled.find(c=>c.id==='kimodo' && c.kind==='mcp');
    const worker = enabled.find(c=>c.id==='motion-reference' && c.kind==='worker');
    const same = worker && worker.run.command===entry.command && worker.run.cwd===entry.cwd &&
      worker.run.args.includes('ruyi_motion_reference');
    const modern = /^2\./.test(engine?.version);
    return { engine:engine?.version, registered:worker?.version, command:worker?.run.command,
      bundled:modern ? entry.command : undefined,
      status:!worker?'unavailable':!modern?'standalone':same?'bundled':'separate_registration',
      recommended:!!(modern && same && config.allowCommandTools!==false),
      nextActions:modern && !same?['Check the bundled worker in Motion Studio before switching. No registration was changed.']:[] };
  }
  function infoView(data, sections, offset, config, entry) {
    if (!data?.ok) return data;
    const referenceWorker=workerState(config,entry);
    if (sections.includes('all')) return {...data,referenceWorker};
    const out={ok:true,engine:data.engine,version:data.version,default:data.default,...(typeof data.installation==='string'?{installation:data.installation.slice(0,400)}:{}),referenceWorker,
      counts:{models:Object.keys(data.models||{}).length,inbox:data.inbox?.length,recent:data.recent?.length},
      availableSections:['identity','compute','models','inbox','recent','workflow','capabilities','all']};
    if (sections.includes('identity')) Object.assign(out,{root:data.root,editor:data.editor,ruyiLibrary:data.ruyiLibrary});
    for (const key of ['models','compute']) if (sections.includes(key)) out[key]=data[key];
    for (const key of ['recent','inbox']) if (sections.includes(key)) {
      out[key]=(data[key]||[]).slice(offset,offset+10);
      if (out.counts[key]>offset+10) out.nextOffset=offset+10;
    }
    if (sections.includes('capabilities')) out.rlink=data.rlink;
    if (sections.includes('workflow')) Object.assign(out,{workflow:data.workflow,example:data.example,constraints:data.constraints,
      video:'Use the bundled Python with -I -m ruyi_motion_reference read <video> <studio>/inbox/<name>.npz, then motion_follow with source inbox/<name>.npz. A 15-joint proxy cannot verify fingers.'});
    if (data.smplxUse) out.smplxUse=data.smplxUse;
    return out;
  }
  const direct={
    async kimodo_info({direct,requested,client,entry,config}) {
      const {sections=['identity','compute'],offset=0,schemaTool,...native}=requested;
      if (schemaTool!==undefined) {
        const tool=client.tools.find(t=>t.name===schemaTool);
        if (!tool || !mcpToolAllowed(entry,schemaTool)) return problem('disabled','Unknown or unavailable Motion tool.');
        return {ok:true,name:tool.name,description:tool.description,inputSchema:tool.inputSchema};
      }
      if (!Array.isArray(sections) || !sections.every(x=>infoSections.includes(x)) ||
          !bounded(offset,1000000)) return problem('arguments','Use named sections and a nonnegative offset.');
      return infoView(await direct(native),sections,offset,config,entry);
    },
    async motion_editor_inspect({direct,input}) {
      const result=await direct(input);
      if (result?.ok===false) {
        const grants=input?.project && await direct({});
        return {...result,...(grants?.ok?{availableProjects:grants.projects}:{}),nextActions:['Call motion_editor_inspect without project to list local grants.',
          'Check the project alias, editor and version in Motion Studio. A local grant is required before writing.']};
      }
      return result;
    }
  };
  const infoSections=['identity','compute','models','inbox','recent','workflow','capabilities','all'];
  // How the engine's tools are shown to a model. The full prose of the largest schemas is available on demand.
  function offer({tool,row,tracked,list,description,parameters}) {
    if (tool.name==='kimodo_info') return {description:'Motion summary and active reference worker. Request sections for details, all for full output. schemaTool returns one enabled tool schema.',
      parameters:{ ...parameters, properties: { ...parameters.properties,
        schemaTool:{type:'string',description:'Original Motion tool name, e.g. motion_keyframe.'},
        sections:{type:'array',items:{type:'string',enum:infoSections}},
        offset:{type:'integer',minimum:0,description:'Start of the next 10 inbox or recent items.'}
      } }};
    // Keep JSON Schema constraints.
    const large=tracked && ['motion_keyframe','motion_scene','motion_follow','motion_asset_import'].includes(tool.name);
    if (large) parameters=JSON.parse(JSON.stringify(parameters,(k,v)=>k==='description' && typeof v==='string' && v.length>150 ? v.slice(0,147)+'…' : v));
    return {description:description+(large?' Full schema via kimodo_info schemaTool.':''),parameters,
      extra:tracked && row.brief?{rlinkBrief:{type:'object',description:'Exact ticket from hyperlink brief. Keep its arguments unchanged. Add rlinkWork.'}}:{},
      more:tool.name==='kimodo_generate'?' First use hyperlink action=brief. Check constraints, reuse and budget. Call only its next step.'+
        (list.some(x=>x?.name==='motion_keyframe')?' Only pins returned by motion_keyframe go here directly.':''):''};
  }

  // ---- what a model reads before it starts ----
  const available=about=>!!about.row.identity && about.persistence;
  const allowed=({row,offered})=>offered(row);
  const imports=about=>allowed(about).includes('motion_asset_import')?{motionGuide:assetGuide}:{};
  const planning=about=>RuyiMotionBrief.planning(allowed(about));
  const guides={
    // Files that already hold animation need neither the generation brief nor its pose rules.
    summary(about) {
      const {version,persistence,profiles}=about, tools=allowed(about).sort();
      return {ok:true,schema,version,profiles,persistence,
        etag:core.short(JSON.stringify([profiles,tools,!persistence])),queries:['motion','actions','edits','sequence',...(tools.includes('motion_asset_import')?['assets']:[])],
        tools,guide:'Before a brief read capabilities without query, the full guide. motion adds only units and metric names, sequence is one take with phases, '+
          'actions is a set of separate clips, edits changes a finished take. Use kimodo_info sections to expand engine details.'};
    },
    motion(about) {
      const {criteria,constraints,path}=RuyiMotionBrief.capabilities;
      return {ok:true,schema,version:about.version,available:available(about),
        guide:'Units, metrics and definitions only. Omit query for how to write a brief.',brief:{criteria,constraints,path},measurements:RuyiMotionCoach.guide};
    },
    actions:about=>({ok:true,schema,version:about.version,available:available(about),brief:RuyiMotionSet.capabilities}),
    edits:about=>({ok:true,schema,version:about.version,available:available(about),brief:RuyiMotionRevision.capabilities}),
    sequence:about=>({ok:true,schema,version:about.version,available:available(about),brief:{...RuyiMotionSequence.capabilities,...planning(about)}}),
    assets(about) {
      const guide=imports(about);
      return {ok:true,schema,version:about.version,available:!!guide.motionGuide,...guide};
    },
    ''(about) {
      const {help,version,persistence,profiles}=about;
      return { ok: true, schema, version, persistence, projectActions:help.projectActions,
        brief:{...RuyiMotionBrief.capabilities,...planning(about)},...imports(about),
        suggestions:'Use action suggest with suggestion {cueLayer, pauseMs, mode:events|motion, motionIndex?, sourceFrame?, startMs?, endMs?}. Gesture times estimate cue midpoints. Save with preserveLayers and suggestion including proposalId. Use restoreRevision to copy an older revision.',
        sync:help.sync,selectionTransfer:help.selectionTransfer,
        catalog:'Filter library by query: the name the user says ("wave 2" is one work), category/tag text, speedMin, speedMax (m/s), favorite, loopMode and support. Only save labels on explicit request with hyperlink_select track=library, ref, run, digest, expectedRevision=catalog.revision (0 without one) and catalog {category,tags,favorite} or {name,change}. No track changes.',
        localAssets:help.localAssets, profiles, exactFrames:help.exactFrames, alignment:help.alignment, plans:help.plans,
        patch:{bodyPart:[...bodyParts],strength:[.01,1],qualityLimits},
        motion: { waitSeconds: [0,300], resume: 'kimodo_status', cancel: 'kimodo_cancel', delivery: 'UE packages are not imports. Explicitly grant an editor project, inspect and import, then verify editor_asset_reload.' } };
    }
  };

  // ---- actions of the project panel and of the hyperlink tool ----
  const live=tools=>tools?{tools,auditionFields:tools.find(t=>t.name==='motion_audition')?.inputSchema?.properties}:{};
  const openBrief=desk=>RuyiMotionBrief.create({...desk,module:motion,qualityLimits,...live(desk.tools)});
  const actions={
    studio:studioReport,
    library:desk=>library.candidates(desk),
    async brief(desk) {
      const {args}=desk;
      const flow=openBrief({...desk,search:(options,refs,sizes)=>library.candidates({...desk,args:options},refs,sizes)});
      const reply=await flow.inspect(args.brief,args.prompt);
      if (reply?.reasons?.includes('insufficient_budget') && reply.reasons.includes('review_required'))
        reply.nextActions=['Existing takes remain available. Preview locally or ask before increasing budget.reviews. Do not regenerate.'];
      if (reply?.reasons?.includes('intent_conflict')) {
        if (reply.eligibility?.status==='passed') reply.eligibility={...reply.eligibility,numericalStatus:'passed',
          status:'failed',eligible:0,recommendedIndex:null};
        reply.quality_gate='fail';
        reply.conflicts=reply.audition?.phases?.filter(p=>p.intent==='conflict'||p.gesture==='conflict')||[];
      }
      return reply;
    },
    async compose({args,lookup,of},missing) {
      const selected = new Map();
      if (!Array.isArray(args.clips) || args.clips.length > 24) return problem('clips', 'Use at most 24 clips.');
      for (const c of args.clips) {
        const ref = /^rlink:([a-f0-9]{32}):([0-9]{1,3})$/.exec(c?.ref);
        const row = ref && await lookup(ref[1]);
        const a = row?.artifacts?.[Number(ref?.[2])];
        if (row?.profile !== motion.id || !delivered(row) || !a || a.ref !== c.ref) return missing(); else if (RuyiMotionEvidence.draft(row)) return problem('candidate',RuyiMotionBrief.draftNote);
        selected.set(c.ref, a);
      }
      return library.proposal(args, selected);
    },
    patch:async ({args,lookup,tools:list})=>{ const item=await resolveRef(lookup,args.ref); return RuyiMotionBrief.cannotMake(item?.row,list)||library.patchPlan(args,item); },
  };
  // One receipt in full: which takes of this project its report speaks about.
  async function detail(receipt,row,args,{lookup,jobRun}) {
    const localMaster=async (p,digest)=>{
      if (!p || !digest || row.sourceHashes?.[p]!==digest) return;
      for (const suffix of ['','/masters']) {
        const source=await lookup(await jobRun(motion,p.split('/')[1],suffix));
        if (!delivered(source) || source.legacy ||
            !source.checks?.some(c=>c.name==='artifact_integrity' && c.status==='passed')) continue;
        const m=source.artifacts.find(a=>a.path===p && a.role==='master' && a.type==='motion.clip' && a.sha256===digest);
        if (m) return {ref:m.ref,sha256:m.sha256,frames:m.frames,fps:m.fps};
      }
    };
    if (row.operation==='motion_editor_import' && row.editor && delivered(row)) {
      const p=row.sources?.[0], m=await localMaster(p,row.sourceHashes?.[p]);
      if (m && m.frames===row.editor.frames && m.fps===row.editor.fps) receipt.editor={...row.editor,source:m};
    }
    if (row.audition) {
      const items=[];
      for (const c of row.audition.candidates) {
        const match=await localMaster(row.sources[c.index-1],c.sha256);
        items.push(match?{...c,ref:match.ref}:c);
      }
      receipt.audition={...row.audition,candidates:items};
      if (row.audition.reference) {
        const r=row.audition.reference,m=await localMaster(row.sources.at(-1),r.sourceSha256);
        if (m && m.frames===r.frames && m.fps===r.fps) receipt.audition.reference={...r,ref:m.ref};
      }
    }
    if (typeof args.query==='string' && /^motion(?::|$)/.test(args.query)) {
      if (!delivered(row) || row.legacy)
        return problem('unavailable','Only delivered motion evidence has a summary.');
      const summary=RuyiMotionCoach.describe(receipt,args.query,problem);
      if (summary?.ok===false) return summary;
      return outcome({ok:true,receipt:summary,cached:true,recheck:'kimodo_status'},row);
    }
  }
  const mastersOf=x=>x.artifacts?.filter(a => a.role === 'master');
  const summary=x=>({run:x.run,state:x.state,delivery:x.delivery,checks:x.checks,seams:x.seams,timeline:x.timeline,masters:mastersOf(x)});
  function observe(row,args) {
    const seam = row.seams?.[args.seam ?? 0];
    if (!seam || row.state !== 'done') return problem('seam','No such seam.');
    return library.observation(seam);
  }

  // ---- files, films and moving a selection to another project ----
  const isFilm=a=>a?.type==='video' && a.role==='preview';
  const portableFields=['skeleton','joints','fidelity','sourceSha256','sourceStart','sourceEnd','sourceFps','frameAligned'];
  function portableValid(a) {
    return !(a.sourceSha256!==undefined && (typeof a.sourceSha256!=='string' || !digestPattern.test(a.sourceSha256)) ||
      ['joints','sourceStart','sourceEnd','sourceFps'].some(k=>a[k]!==undefined && !bounded(a[k],2**40)) ||
      a.skeleton!==undefined && (typeof a.skeleton!=='string' || !/^[a-zA-Z0-9_.-]{1,48}$/.test(a.skeleton)) ||
      a.fidelity!==undefined && (typeof a.fidelity!=='string' || !token.test(a.fidelity)) ||
      a.frameAligned!==undefined && typeof a.frameAligned!=='boolean');
  }
  // The master that a film shows. A film of a generation shows its own candidate.
  async function filmSource({row,a},{lookup,jobRun}) {
    const find=parent=>{
      if (!delivered(parent) || parent.legacy) return;
      const clip=parent.artifacts?.find(m=>library.shows(row,a,parent,m));
      return clip && {row:parent,a:clip};
    };
    if (row.operation==='kimodo_generate') return find(row);
    const source=row.sources?.[0];
    if (row.operation!=='kimodo_review' || !safePath(source)) return;
    const id=source.split('/')[1];
    return find(await lookup(await jobRun(motion,id))) || find(await lookup(await jobRun(motion,id,'/masters')));
  }
  // The receipts that must hold for this download, or nothing. A film, a viewer file and a GLB count only together with
  // the take they belong to.
  async function serves(row,a,download,{lookup,runOf}) {
    if (!idPattern.test(row.jobId) || !safePath(a.path) || a.path.split('/')[1]!==row.jobId || !a.bytes ||
        !row.checks?.some(c=>c.name==='artifact_integrity' && c.status==='passed')) return null;
    if (download && a.type!=='glb') return masterful.has(row.operation) &&
      isMain(a) && /^jobs\/[a-f0-9]{32}\/(?:\d{2}\/)?motion\.npz$/.test(a.path)?[row]:null;
    const fits=parent=>delivered(parent) && !parent.legacy &&
      parent.artifacts.some(m=>library.companion(a)?library.belongs(row,a,parent,m):library.shows(row,a,parent,m));
    if (library.companion(a) && fits(row)) return [row];
    let parent=row;
    if ((library.companion(a) || row.operation==='kimodo_review' && row.sources?.length===1) && safePath(row.sources?.[0]) &&
        (library.companion(a) || row.sourceHashes?.[row.sources[0]]===a.sourceSha256)) {
      const job=row.sources[0].split('/')[1];
      parent=await lookup(await runOf(job));
      if (!delivered(parent)) parent=await lookup(await runOf(job,'/masters'));
    }
    return fits(parent)?[row,parent]:null;
  }

  const motion={
    id:'motion',component:'kimodo',kind:'mcp',name:'Motion Engine',noun:'engine',panel:'motion',halves:['tasks','files'],graded:true,rowsAsStored:true,batches:true,
    tools,suffixes:['/masters'],startFlag:'canStartMotion',
    roles:[{role:'master',type:'motion.clip'},{role:'preview',type:'video'},{role:'preview',type:'image'},{role:'proxy',type:'motion.proxy'},
      {role:'view',type:'motion.view'},{role:'export',type:'glb'},{role:'export',type:'unreal.bundle'},{role:'export',type:'blender'},{role:'metadata',type:'motion.audition'},{role:'metadata',type:'editor.report'}],
    types:{'motion.clip':'model','motion.scene':'data','sound.report':'data','motion.view':'data',glb:'model','motion.proxy':'data','motion.audition':'data','motion.sampled':'model','motion.analysis':'data','unreal.bundle':'model',blender:'model','editor.report':'data'},
    files:{roots:['jobs','motions'],master:['motion.clip'],preview:['video']},
    clock:{unit:'frames',fps:30},
    studio,adopts,jobId:id=>typeof id==='string' && idPattern.test(id),
    keyOf:(tool,properties)=>tool?.key && properties?.idempotencyKey && properties.expectedSources?tool.key:'',
    path:safePath,isMain,partial,artifact,receipt,byFiles:true,proof,unclear,stands,doubted,broken,manifest:library.manifest,finish,
    failed(row,result) { if (row.state==='failed') { if (result.quality) row.quality=qualityView(result.quality); const cause=RuyiMotionCauses.read(result); if (cause) row.cause=cause; } },
    verdict,outcome,unrepeated,stage,queue,localState,localStatus,disowns,makes:row=>!row.operation || masterful.has(row.operation),scoped,asPart,wrongScope,
    enrich(rlink,row,link,result) { if (row.seams?.length && Array.isArray(link?.seams)) rlink.seams=joins(row.seams,link,result.result); },
    refused:result=>result?.ok===false && result.code==='motion.refused' && result.executed===false,
    recovery:part=>part?' and scope:"masters".':', or add scope:"masters" to deliver only the motion again, under a new ref.',
    card:(name,args,{entry,...about})=>RuyiMotionCard.facts(name,args,{...about,project:alias=>motionEditorProject(files,entry,alias)}),
    direct,offer,guides,actions,detail,summary,observe,concise:library.concise,drafts:{dialogue:library.dialogue},
    brief:{tools:new Set(Object.keys(tools).filter(name=>tools[name].brief)),ready:client=>client.tools.some(t=>t.name==='motion_audition'),open:openBrief,
      needs:'Use an accessible Motion 2 session with protected submissions and status access.',stale:'Cannot establish a fresh durable motion job. No work submitted.'},
    retired:(a,where)=>a?.timeMap?.status!=='reverted'?'':where==='timeline'?'This timing edit was rolled back. Add the original master instead.':
      'This edit was rolled back. Select the original master.',
    media:()=>false,
    marks:(row,a)=>a.role==='master' && row.seams?.length?{name:'seams',
      spans:row.seams.map(s=>({startMs:Math.floor(s.startFrame*1000/30),endMs:Math.ceil(s.endExclusive*1000/30)}))}:null,
    isFilm,shows:library.shows,filmSource,portable:(row,a)=>isMain(a) || isFilm(a) && !!a.sourceSha256 && !!a.sourceEnd && !row.sources?.[0]?.endsWith('/scene.json'),portableFields,portableValid,
    interchangeable:library.interchangeable,replacementHint:'Select two matching, verified 30 fps master refs.',
    influence:library.influenceRanges,untouched:library.untouched,provenEdit:library.provenEdit,reusable:library.reuseCandidate,rebuild:library.rebuild,
    serves,opens:a=>a.type==='motion.view',
    downloadName:(row,a)=>isMain(a) || a.type==='glb'?'Ruyi-'+row.jobId.slice(0,8)+'-'+(bounded(a.candidate,12)&&a.candidate||a.performer||(a.path.endsWith('/scene.glb')?'scene':'clip'))+(a.type==='glb'?'.glb':'.npz'):'',
    viewable:parts=>parts.length>2 && parts.length<5 && /^(?:jobs|motions)$/.test(parts[0]) && idPattern.test(parts[1]) && /\.(?:png|jpe?g|webp|gif|mp4|webm)$/i.test(parts.at(-1)),
    // Which open program a call needs. Godot and Blender run as a copy of their own, Unreal is the one that is open.
    async programs(tool,input,entry) {
      if (tool.keeps) return {touch:true};
      if (!tool.grant || typeof input.project!=='string') return {};
      const editor=await motionEditorProject(files,entry,input.project);
      return {connector:true,needs:editor?.engine==='ue'?[{program:'unreal',file:editor.file}]:[]};
    },
    // An import goes into one granted project. Without a valid alias the ordinary rules decide.
    leases:(tool,input)=>!tool.grant || typeof input.project==='string' && /^[a-z][a-z0-9_-]{0,31}$/.test(input.project)?[]:null,
  };
  return motion;
};
RuyiHyperLinkModules.add('motion',RuyiMotionModule);

// The video reference worker (motion_build). It has no job of its own, so only its files take part.
RuyiHyperLinkModules.add('reference',({schema,sha,bounded,problem,delivered,fileFields,sizes,capture})=>({
  component:'motion-reference',kind:'worker',name:'Motion reference',halves:['files'],
  tools:{motion_build:{role:'submit',native:true}},
  roles:[{role:'preview',type:'video'},{role:'proxy',type:'motion.proxy'},{role:'proxy',type:'blender'},{role:'metadata',type:'report'}],
  types:{'motion.proxy':'data',blender:'model'},clock:{unit:'frames',fps:30},
  allowed:config=>config.allowCommandTools!==false,onShelf:a=>a.type==='video',
  artifact(row,a) { return sizes(fileFields(this,row,a),a,['bytes','fps','frames','joints']); },
  receipt(item,link) {
    if (link.facingEvidence) item.facingEvidence=RuyiMotionEvidence.facing(link.facingEvidence,
      item.artifacts.find(a=>a.type==='video')?.frames,link.facingEvidence.correctionFrames);
  },
  async detail(receipt,row,args) {
    if (typeof args.query!=='string' || !/^motion(?::|$)/.test(args.query)) return;
    if (!delivered(row) || row.legacy) return problem('unavailable','Only delivered motion evidence has a summary.');
    const summary=RuyiMotionCoach.describe(receipt,args.query,problem);
    return summary?.ok===false?summary:{ok:true,receipt:summary,cached:true,recheck:'kimodo_status'};
  },
  portable:()=>true,portableFields:['joints'],portableValid:a=>a.joints===undefined || bounded(a.joints,2**40),
  async record(files,summary,ctx,config) {
    const artifacts = Object.entries(files).map(([name, data]) => ({
      type: ({ 'motion.json': 'motion.proxy', 'review.mp4': 'video', 'animation.blend': 'blender', 'report.json': 'report' })[name],
      role: name === 'review.mp4' ? 'preview' : name === 'report.json' ? 'metadata' : 'proxy',
      sha256: sha(data), bytes: data.length, frames: summary.frameCount, fps: summary.fps, joints: 15
    }));
    const facing=summary.source==='video'?RuyiMotionEvidence.facing(summary.facingEvidence,summary.frameCount,summary.sideCorrections):null;
    return capture({ schema, profile: 'reference', artifacts, checks: [{ name: 'worker_format', status: 'passed' }],
      ...(facing?{facingEvidence:facing}:{}) }, ctx, config);
  }
}));
Object.assign(RuyiHyperLink,{
  reference:(files,summary,ctx,config)=>RuyiHyperLinkModules.builtin('reference').record(files,summary,ctx,config),
});
