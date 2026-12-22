// Bounded receipt projections. No tool arguments, paths or untrusted text become actions.
export const runId = value => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
export const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export const refRun = ref => typeof ref === 'string' && /^rlink:([a-f0-9]{32}):\d{1,3}$/.exec(ref)?.[1];
export const count = n => Number.isSafeInteger(n) && n >= 0;
export const positive = n => count(n) && n > 0;
export const trackName = name => typeof name === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(name);
export const skeletonName = name => typeof name === 'string' && /^[A-Za-z0-9_.-]{1,48}$/.test(name);
export const supportPhases = ['both','left','right','none','unknown'];
export const rows = (items, limit = 40) => Array.isArray(items) ? items.slice(0, limit) : [];

// Only suggest a name. The visible page of tracks can be incomplete and the
// caller must still check the target revision before enabling any save.
export function copyTrackName(value,tracks) {
  const names=new Set(rows(tracks,80).map(row=>row?.track));
  names.add(value);
  for (let i=1;i<=names.size+1;i++) {
    const suffix=i===1?'_copy':'_copy'+i;
    const name=value.slice(0,40-suffix.length)+suffix;
    if (!names.has(name)) return name;
  }
}

export function validClip(item) {
  return runId(item?.run) && refRun(item.ref) === item.run && digest(item.sha256)
    && item.type === 'motion.clip' && item.role === 'master' && ['done','partial'].includes(item.state)
    && positive(item.frames) && positive(item.fps) && positive(item.joints)
    && (item.candidate == null || positive(item.candidate));
}

// The clip a fresh library view opens on. The list is newest first; a take whose quality gate or analysis failed,
// or that is not finished, is a rejected candidate and must not be what the user sees first. Falls back to the
// first row when every clip is like that.
export function preferredClip(clips) {
  const list = Array.isArray(clips) ? clips : [];
  return list.find(item => item?.state === 'done' && item.quality_gate !== 'fail' && item.analysis?.status !== 'failed') || list[0];
}

// A partial delivery can still have met every requested motion-quality target.
export function reviewFailure(item) {
  if (item?.state!=='partial') return null;
  const info=item.reviewUnavailable || rows(item.checks).find(c=>c?.name==='preview_unavailable' && c.status==='not_verified');
  if (info?.reason!=='preview_failed') return null;
  return {candidate:positive(info.candidate)?info.candidate:null,
    applies:!positive(item.candidate) || !positive(info.candidate) || item.candidate===info.candidate};
}

// The proxy can come from another review job. Its own artifact hash is distinct
// from the identity of the master it depicts. Old unbound MP4s cannot be guessed.
export function matchingPreviews(item) {
  if (!validClip(item)) return [];
  const failed=reviewFailure(item)?.applies;
  return rows(item.previews, 128).filter(p => p?.type === 'video' && p.role === 'preview'
    && refRun(p.ref) && digest(p.sha256) && p.sourceSha256 === item.sha256
    && !(failed && refRun(p.ref)===item.run)
    && p.sourceFps === item.fps && count(p.sourceStart) && positive(p.sourceEnd)
    && p.sourceEnd <= item.frames && p.sourceEnd > p.sourceStart
    && positive(p.fps) && positive(p.frames)
    && (p.candidate == null || (positive(p.candidate) && p.candidate === item.candidate)))
    .sort((a,b) => (b.sourceEnd - b.sourceStart) - (a.sourceEnd - a.sourceStart));
}

// Numerical gates only cover configured checks. Never project missing data as zero,
// or present a batch average as the selected sample's measurement.
export function candidateMetrics(item) {
  const m = item?.metrics;
  if (!m || typeof m !== 'object') return [];
  const output = [];
  const evidence=contactSignal(m);
  for (const key of ['maxContactDriftMetres', 'maxPenetrationMetres', 'maxContactStepMetres', 'maxRootStepMetres', 'peakRotationDegrees',
    'maxContactPathMetres','maxContactNetMetres','maxRootAcceleration','peakAngularSpeedDegrees']) {
    const v = m[key];
    if (key.startsWith('maxContact') && ['unavailable','no_support'].includes(evidence?.status)) continue;
    if (!Number.isFinite(v) || v < 0) continue;
    const length = key.endsWith('Metres');
    const limit = item.quality?.limits?.[key];
    const unit = length ? 'mm' : key==='maxRootAcceleration' ? 'm/s²' : key==='peakAngularSpeedDegrees' ? '°/s' : '°';
    output.push({ key, value: Math.round(v * (length ? 10000 : 10)) / 10,
      unit, exceeds: Number.isFinite(limit) && v > limit });
  }
  if (count(m.contactChannelPairs) && count(m.contactPairs)) {
    // The old producer used the same key for two different counters.
    output.push({ key:'contactPairs', value:m.contactPairs }, { key:'contactChannelPairs', value:m.contactChannelPairs });
  }
  if (evidence?.coverage!=null) {
    output.push({key:'contactCoverage',value:Math.round(evidence.coverage*1000)/10,unit:'%'});
    for (const key of ['supportedFrames','sustainedFrames','longestRunFrames']) {
      if (count(evidence[key])) output.push({key,value:evidence[key]});
    }
  }
  return output;
}

export function contactSignal(metrics) {
  const c=metrics?.contactEvidence;
  if (!c) return null;
  if (!['estimated','sparse','no_support'].includes(c.status) || !Number.isFinite(c.coverage) || c.coverage<0 || c.coverage>1 ||
      !count(c.supportedFrames) || !count(c.longestRunFrames) || c.longestRunFrames>c.supportedFrames ||
      c.sustainedFrames!=null && (!count(c.sustainedFrames) || c.sustainedFrames>c.supportedFrames)) return {status:'unavailable'};
  return c;
}

export function metricRanges(item) {
  const list=[],m=item?.metrics;
  if (!m) return list;
  for (const key of ['peakPair','rotationPeakPair','contactPeakPair','pathWindow','driftWindow']) {
    const pair=m[key], adjacent=key.endsWith('Pair');
    if (!Array.isArray(pair) || pair.length!==2 || !count(pair[1]) || (adjacent && pair[1]!==pair[0]+1)) continue;
    const end=pair[1]+(adjacent?1:0);
    if (frameRange(pair[0],end,item.frames)) list.push({key,start:pair[0],end});
  }
  for (const key of ['accelerationFrame','penetrationFrame','driftPeakFrame']) {
    if (count(m[key]) && m[key]<item.frames) list.push({key,start:m[key],end:m[key]+1});
  }
  return list;
}

const rigFoot=['left-foot','right-foot','left-toes','right-toes'];
const rigMetres=n=>Number.isFinite(n) && n>=0 && n<=1e6;
const ordered=(p95,peak)=>rigMetres(p95) && rigMetres(peak) && p95<=peak;

export function rigEvidence(editor) {
  const rig=editor?.targetRig, c=rig?.comparison, frames=editor?.frames;
  const frame=n=>count(n) && n<frames;
  if (editor?.engine!=='godot' || editor.reloaded!==true || editor.fps!==30 ||
      !positive(frames) || frames<3 || frames>3600 || !['travel','inPlace'].includes(rig?.rootMotion) ||
      c?.schema!=='ruyi.motion.rig-comparison.v1' || c.framesChecked!==frames ||
      !rigMetres(c.nativePositionMaxMetres) || c.nativePositionMaxMetres>.002 || !frame(c.nativePeakFrame) ||
      !count(c.supportFrames) || c.supportFrames>frames || !count(c.supportRuns) || c.supportRuns>c.supportFrames*4) return null;
  for (const joint of ['wrist','ankle']) {
    if (!ordered(c[joint+'OffsetP95Metres'],c[joint+'OffsetMaxMetres']) || !frame(c[joint+'PeakFrame']) ||
        !['left','right'].includes(c[joint+'PeakSide'])) return null;
  }
  if (!c.supportFrames) {
    if ([c.supportHeightP95Metres,c.supportHeightMaxMetres,c.supportPeakFrame,c.supportPeakJoint].some(v=>v!==null)) return null;
  } else if (!ordered(c.supportHeightP95Metres,c.supportHeightMaxMetres) ||
      !frame(c.supportPeakFrame) || !rigFoot.includes(c.supportPeakJoint)) return null;
  const window=c.driftWindow;
  if (!c.supportRuns || rig.rootMotion==='inPlace') {
    if ([c.scaledSourceDriftMetres,c.targetDriftMetres,c.driftPeakFrame,c.driftPeakJoint,window].some(v=>v!==null)) return null;
  } else if (!rigMetres(c.scaledSourceDriftMetres) || !rigMetres(c.targetDriftMetres) ||
      !Array.isArray(window) || window.length!==2 || !frame(window[0]) || !count(window[1]) || window[1]>frames ||
      window[1]-window[0]<2 || window[1]-window[0]>c.supportFrames || !frame(c.driftPeakFrame) ||
      c.driftPeakFrame<window[0] || c.driftPeakFrame>=window[1] || !rigFoot.includes(c.driftPeakJoint)) return null;
  const source=editor.source;
  const bound=refRun(source?.ref) && digest(source.sha256) && source.frames===frames && source.fps===editor.fps;
  return {comparison:c,source:bound?source:null};
}

export const footLockReasons={applied:['improved'],skipped:['no_sustained_contact','protected','no_extra_drift','unsupported_pose'],
  rejected:['unreachable','quality_guard']};
export function footLockEvidence(rig,c) {
  const v=rig?.footLock;
  if (!c || rig?.rootMotion!=='travel' || v?.schema!=='ruyi.motion.foot-lock.v1' ||
      !Object.hasOwn(footLockReasons,v.status) || !footLockReasons[v.status].includes(v.reason) ||
      !count(v.adjustedFrames) || v.adjustedFrames>c.framesChecked || !count(v.adjustedRuns) ||
      v.adjustedRuns>c.supportRuns || !rigMetres(v.maxCorrectionMetres) || v.maxCorrectionMetres>.030001 ||
      !rigMetres(v.maxRotationDegrees) || v.maxRotationDegrees>5 || v.afterDriftMetres!==c.targetDriftMetres) return null;
  const {beforeDriftMetres:before,afterDriftMetres:after}=v;
  if (after===null?before!==null:!rigMetres(before) || !rigMetres(after)) return null;
  if (v.status==='applied') {
    if (!v.adjustedFrames || !v.adjustedRuns || !v.maxCorrectionMetres || !v.maxRotationDegrees ||
        !rigMetres(c.nativePositionMaxMetres) || c.nativePositionMaxMetres>.0001 || before===null || !(before>after)) return null;
  } else if (v.adjustedFrames || v.adjustedRuns || v.maxCorrectionMetres || v.maxRotationDegrees) return null;
  return v;
}

export const cycleReasons={applied:['improved'],skipped:['already_closed','not_motion_loop','protected'],
  rejected:['source_not_closed','target_not_closed','outside_scope','correction_limit','quality_guard']};
export function cycleEvidence(rig,c) {
  const v=rig?.cycleClosure;
  if (!c || rig?.footLock || v?.schema!=='ruyi.motion.target-cycle.v1' ||
      !Object.hasOwn(cycleReasons,v.status) || !cycleReasons[v.status].includes(v.reason)) return null;
  const {beforeAngularVelocityGapDegreesPerSecond:before,afterAngularVelocityGapDegreesPerSecond:after,
    maxCorrectionDegrees:angle,nativeBoundaryErrorDegrees:gap,adjustedTracks:tracks,periodFrames:n}=v;
  if (v.status==='applied'?!positive(tracks) || tracks>6 || !Number.isFinite(angle) || angle<=0 || angle>.01 ||
      !(before>.05) || !(after<=.05):tracks!==0 || angle!==0) return null;
  if (v.reason==='not_motion_loop' || v.reason==='source_not_closed') {
    return [before,after,gap,n].every(value=>value===null)?v:null;
  }
  if (!positive(n) || n<5 || n>9599 || n!==c.framesChecked-1 || !Number.isFinite(gap) || gap<0 || gap>.001 ||
      [before,after].some(value=>!Number.isFinite(value) || value<0 || value>43200) ||
      v.reason==='already_closed' && (before>.05 || after>.05)) return null;
  return v;
}

export function editorVerified(receipt) {
  return receipt?.state === 'done' && receipt.delivery === 'editor_asset_reloaded'
    && receipt.editor?.reloaded === true && positive(receipt.editor.tracks)
    && rows(receipt.checks).some(check => check?.name === 'editor_asset_reload' && check.status === 'passed');
}

export function playbackVerified(r) {
  const p=r?.editor;
  return r?.state==='done' && r.operation==='motion_editor_playback' && r.delivery==='editor_playback_verified' &&
    p?.engine==='godot' && p.reloaded===true && digest(p.profile) && digest(p.revision) && digest(p.sha256) &&
    positive(p.framesChecked) && positive(p.skinnedMeshes) && count(p.blendFrames) && positive(p.transitions) &&
    Array.isArray(p.names) && p.names.length<=24 && p.transitions===p.names.length-1 &&
    p.names.every(name=>typeof name==='string' && /^[A-Za-z][A-Za-z0-9_-]{0,47}$/.test(name)) &&
    Array.isArray(p.seams) && p.seams.length===p.transitions &&
    p.seams.every((s,i)=>s?.name===p.names[i+1] && count(s.startFrame) && count(s.endFrame) &&
      s.endFrame-s.startFrame===p.blendFrames && s.endFrame<p.framesChecked) &&
    rows(r.checks).some(c=>c?.name==='editor_asset_reload' && c.status==='passed');
}

export function frameRange(start, end, frames) {
  return count(start) && positive(end) && start < end && end <= frames;
}

// Source intervals are zero-based and half-open. Preview fps can differ from
// source fps. Limit playback to the actual media span as well as declared coverage.
export function coverage(p) {
  if (!positive(p?.fps) || !positive(p.sourceFps) || !positive(p.frames)
      || !count(p.sourceStart) || !positive(p.sourceEnd)) return null;
  const end = Math.min(p.sourceEnd, p.sourceStart + Math.ceil(p.frames * p.sourceFps / p.fps));
  return end > p.sourceStart ? { start:p.sourceStart, end, fps:p.sourceFps } : null;
}

export function sharedRange(previews) {
  const spans = previews.map(coverage);
  if (!spans.length || spans.some(s => !s || s.fps !== spans[0].fps)) return null;
  const start = Math.max(...spans.map(s => s.start));
  const end = Math.min(...spans.map(s => s.end));
  return start < end ? {start, end, fps:spans[0].fps} : null;
}

export function videoSeconds(p, frame) {
  return (frame - p.sourceStart) / p.sourceFps;
}

export function aligned(p) {
  return p?.frameAligned === true && p.fps === p.sourceFps && p.frames === p.sourceEnd-p.sourceStart;
}

// Prefer the widest shared frame interval, not the two most recent review files.
export function bestPair(first, second) {
  if (first?.ref === second?.ref) return null;
  let choice = null;
  const other = matchingPreviews(second).filter(aligned);
  for (const a of matchingPreviews(first).filter(aligned)) {
    for (const b of other) {
      const span = sharedRange([a,b]);
      if (span && (!choice || span.end-span.start > choice.span.end-choice.span.start)) choice = {a,b,span};
    }
  }
  return choice;
}

export function semanticScore(item) {
  const s = item?.score;
  return runId(s?.run) && Number.isFinite(s.cosine) && Math.abs(s.cosine) < 1.00001
    ? {run:s.run, value:s.cosine.toFixed(3)} : null;
}

export function markers(item) {
  const output = [];
  for (const seam of rows(item?.seams,24)) {
    if (!frameRange(seam?.startFrame,seam?.endExclusive,item.frames)) continue;
    const peaks = [];
    for (const key of ['peakPair','rotationPeakPair','contactPeakPair']) {
      const pair = seam[key];
      if (!Array.isArray(pair) || pair.length !== 2 || !count(pair[0]) || pair[1] !== pair[0]+1 ||
        pair[0] < seam.startFrame || pair[1] >= seam.endExclusive) continue;
      peaks.push({key,start:pair[0],end:pair[1]+1});
    }
    output.push({start:seam.startFrame,end:seam.endExclusive,peaks});
  }
  return output;
}

// The UI displays inclusive first and last frames. The protocol always excludes endFrame.
export function editRange(first,last,frames) {
  return count(first) && count(last) && frameRange(first,last+1,frames) ? {startFrame:first,endFrame:last+1} : null;
}

export function selection(item,track,current,original) {
  if (!validClip(item) || !trackName(track) || !digest(item.digest) || !count(current?.revision) ||
      current.revision !== current.latestRevision || current.ref === item.ref) return null;
  const base = {track,run:item.run,ref:item.ref,digest:item.digest,expectedRevision:current.revision};
  if (original) {
    if (!validClip(original) || original.ref===item.ref || original.frames!==item.frames ||
      original.joints!==item.joints || item.fps!==30 || original.fps!==30 ||
      (current.revision && current.ref!==original.ref)) return null;
    return {...base,planFrom:original.ref};
  }
  return current.revision ? {...base,preserveLayers:true} : {...base,layers:[{ref:item.ref,atMs:0,lane:'main'}]};
}

export function libraryFilter({query,framesMin,framesMax,skeleton,startSupport,endSupport,favorite,speedMin,speedMax,loopMode}) {
  const args={};
  if (query?.trim()) args.query=query.trim().slice(0,128);
  if (skeleton?.trim()) {
    if (!skeletonName(skeleton.trim())) return null;
    args.skeleton=skeleton.trim();
  }
  for (const [name,value] of Object.entries({framesMin,framesMax})) {
    if (value==='' || value==null) continue;
    if (!positive(Number(value)) || Number(value)>1e6) return null;
    args[name]=Number(value);
  }
  if (args.framesMin > args.framesMax) return null;
  for (const [name,value] of Object.entries({speedMin,speedMax})) {
    if (value==='' || value==null) continue;
    const n=Number(value);
    if (!Number.isFinite(n) || n<0 || n>1000) return null;
    args[name]=n;
  }
  if (args.speedMin>args.speedMax || (loopMode && !['travel','inPlace'].includes(loopMode))) return null;
  if (loopMode) args.loopMode=loopMode;
  if (favorite===true) args.favorite=true;
  for (const [key,value] of Object.entries({startSupport,endSupport})) {
    if (value && !supportPhases.includes(value)) return null;
    if (value) args[key]=value;
  }
  return args;
}

const labelValue=v=>typeof v==='string' && /^[\p{L}\p{N}][\p{L}\p{M}\p{N}_ -]{0,23}$/u.test(v) && v===v.trim();
const tagKey=v=>v.normalize('NFKC').toLowerCase();
export function validCatalog(card) {
  return !!card && count(card.revision) && card.revision<=999999999 && !card.unavailable &&
    typeof card.favorite==='boolean' && (card.category==='' || labelValue(card.category)) &&
    Array.isArray(card.tags) && card.tags.length<=8 && card.tags.every(labelValue) &&
    new Set(card.tags.map(tagKey)).size===card.tags.length;
}
export function editCatalog(category,value,favorite) {
  if (typeof category!=='string' || typeof value!=='string' || typeof favorite!=='boolean') return null;
  const tags=new Map();
  for (const raw of value.split(/[,，、]/)) {
    const tag=raw.trim();
    if (tag && !tags.has(tagKey(tag))) tags.set(tagKey(tag),tag);
  }
  const card={category:category.trim(),tags:Array.from(tags.values()),favorite};
  return validCatalog({...card,revision:0})?card:null;
}

export function catalogRequest(item,card) {
  if (!validClip(item) || !digest(item.digest) || !validCatalog(item.catalog) || item.catalog.revision>=999999999 ||
      !card || !validCatalog({...card,revision:0})) return null;
  const {category,tags,favorite}=card;
  return {track:'library',ref:item.ref,run:item.run,digest:item.digest,expectedRevision:item.catalog.revision,
    catalog:{category,tags:[...tags],favorite}};
}

export function matchesCatalog(reply,args) {
  const card=reply?.catalog;
  return !!args && reply?.ref===args.ref && reply?.run===args.run && reply.scope==='catalog_only' && validCatalog(card) &&
    card.revision===args.expectedRevision+1 && card.favorite===args.catalog.favorite && card.category===args.catalog.category &&
    card.tags.length===args.catalog.tags.length && card.tags.every((t,i)=>t===args.catalog.tags[i]);
}

export const soleJoints=['left','right'].flatMap(side=>['ankle','toe-base','toe-end'].map(part=>side+'-'+part));

// These are absolute Y positions on the source clock. Four points cannot
// establish toe-tip clearance. A missing ground plane cannot establish depth.
export function soleEvidence(v,lo,hi,joints) {
  if (!v || typeof v!=='object' || Array.isArray(v) || Object.keys(v).length!==8 ||
      !count(lo) || !positive(hi) || lo>=hi) return null;
  const {minimumMetres:y,firstPeakFrame:f,groundMetres:g,maxPenetrationMetres:d,side,joint}=v;
  if (g!==null && (!Number.isFinite(g) || Math.abs(g)>10000)) return null;
  if (v.status==='unavailable') return v.points===4 && [y,f,d,side,joint].every(x=>x===null)?v:null;
  if (v.status!=='measured' || v.points!==6 || joints!==undefined && joints!==77 ||
      !count(f) || f<lo || f>=hi || !soleJoints.includes(joint) || joint.split('-')[0]!==side ||
      !Number.isFinite(y) || Math.abs(y)>1e5 || d!==(g===null?null:Math.max(0,g-y))) return null;
  return v;
}

export function checkedAnalysis(item) {
  const report=item?.analysis;
  if (!report || !frameRange(report.sourceStart,report.sourceEnd,item.frames) ||
      (report.fps!=null && report.fps!==item.fps) ||
      !['measured','inconclusive','passed','failed'].includes(report.status)) return null;
  const sole=report.metrics?.footClearance;
  if (sole!==undefined && (!soleEvidence(sole,report.sourceStart,report.sourceEnd,report.joints??item.joints) ||
      sole.groundMetres!==report.metrics.groundMetres)) return null;
  return {report,full:report.sourceStart===0 && report.sourceEnd===item.frames};
}

// Constraint intervals are absolute source frames. Keep a request outside the
// inspected range visible as inconclusive, but never offer a seek into it.
export function sceneEvidence(scene,lo,hi) {
  if (scene?.schema!=='ruyi.motion.scene.v1' || scene.unit!=='m' || scene.up!=='Y' ||
      !frameRange(lo,hi,1e6) || !Array.isArray(scene.constraints) ||
      !scene.constraints.length || scene.constraints.length>24) return null;
  const valid=n=>Number.isFinite(n) && n>=0;
  const output=[];
  for (const [i,r] of scene.constraints.entries()) {
    if (r?.index!==i+1 || !['contact','avoid'].includes(r.mode) ||
        !['left-hand','right-hand','left-foot','right-foot','pelvis'].includes(r.joint) ||
        !frameRange(r.startFrame,r.endFrame,1e6) || !count(r.measuredFrames) || !count(r.missingFrames) ||
        r.missingFrames+r.measuredFrames!==r.endFrame-r.startFrame || !valid(r.toleranceMetres)) return null;
    const start=Math.max(lo,r.startFrame), end=Math.min(hi,r.endFrame);
    const inside=frame=>count(frame) && frame>=start && frame<end;
    const metric=r.mode==='contact'?'maxContactErrorMetres':'maxPenetrationMetres';
    const swept=['violatedIntervals','peakFraction','penetrationFraction'].some(k=>Object.hasOwn(r,k));
    if (swept) {
      const location=(fraction,frame,available)=>available?inside(frame) && valid(fraction) && fraction<1 &&
        (!fraction || !r.position && r.measuredFrames>=2 && frame+1<end):fraction===null;
      if (!count(r.violatedIntervals) || r.violatedIntervals>Math.max(0,r.measuredFrames-1) ||
          r.violatedIntervals && (r.position || !r.peakFraction && !r.violatedFrames) ||
          !location(r.peakFraction,r.peakFrame,r.measuredFrames) ||
          !location(r.penetrationFraction,r.penetrationFrame,valid(r.maxPenetrationMetres)) ||
          r.peakFraction && (r.peakFraction!==r.penetrationFraction || r.peakFrame!==r.penetrationFrame ||
            r[metric]!==r.maxPenetrationMetres)) return null;
    }
    const failed=!!(r.violatedFrames || r.violatedIntervals);
    if (r.measuredFrames) {
      if (r.measuredFrames>end-start || !count(r.violatedFrames) || r.violatedFrames>r.measuredFrames ||
          !inside(r.peakFrame) || !valid(r[metric]) || (r[metric]>r.toleranceMetres)!==failed) return null;
    } else if (r.violatedFrames!=null || r.peakFrame!=null) return null;
    if (r.status!==(failed?'failed':r.missingFrames?'inconclusive':'passed')) return null;
    const peaks=[];
    for (const [key,field] of [['maxContactErrorMetres','contactPeakFrame'],['maxPenetrationMetres','penetrationFrame'],
      ['maxHoverMetres','hoverFrame']]) {
      if (!r.measuredFrames || !valid(r[key])) continue;
      const frame=key===metric?r.peakFrame:r[field];
      const fraction=key===metric?r.peakFraction:key==='maxPenetrationMetres'?r.penetrationFraction:null;
      peaks.push({key,value:r[key],frame:inside(frame)?frame:null,...(fraction?{fraction}:{})});
    }
    output.push({row:r,peaks});
  }
  const state=output.some(x=>x.row.status==='failed')?'failed':
    output.some(x=>x.row.status==='inconclusive')?'inconclusive':'passed';
  return state===scene.status ? output : null;
}

export function promptBatch(item) {
  const p=item?.promptBatch;
  if (!Array.isArray(p?.frames) || !positive(p.count) || p.count<2 || p.count>8 || p.frames.length!==p.count ||
      !p.frames.every(positive) || p.modelLoads!==1 || p.reuses!==p.count-1 ||
      item.candidate!=null && (!positive(item.candidate) || item.frames!==p.frames[item.candidate-1])) return null;
  return p;
}

export function issueRange(issue,report) {
  const pair=issue?.frames;
  return Array.isArray(pair) && pair.length===2 && frameRange(pair[0],pair[1],report?.sourceEnd) &&
    pair[0]>=report.sourceStart ? {start:pair[0],end:pair[1]} : null;
}

// The visible window may clip a cue. Align to its original start/end,
// never to the edge of the current viewport. Keep decoder chunks coarse.
export function cuePlacement(motion,layer,cue,edge,picked) {
  if (!motion || !layer || !cue || !positive(motion.fps) || !count(motion.atMs) ||
      !count(motion.inMs) || !positive(motion.outMs) || !count(layer.atMs) || !count(layer.inMs) ||
      !['start','end'].includes(edge)) return null;
  const source=edge==='start' ? cue.sourceStartMs : cue.sourceEndMs;
  if (!count(source) || source<layer.inMs || source>layer.outMs) return null;
  const atMs=layer.atMs+source-layer.inMs;
  const min=Math.ceil(motion.inMs*motion.fps/1000);
  let max=Math.ceil(motion.outMs*motion.fps/1000)-1;
  if (motion.sourceWindowMs?.[1]===motion.outMs && positive(motion.sourceFrames?.[1])) max=Math.min(max,motion.sourceFrames[1]-1);
  if (!count(min) || !count(max) || min>max) return null;
  const retained=Boolean(picked && picked.ref===motion.ref && digest(picked.sha256) &&
    picked.sha256===motion.sha256 && count(picked.frame) && picked.frame>=min && picked.frame<=max);
  const suggested=Math.floor((atMs-motion.atMs+motion.inMs)*motion.fps/1000);
  const frame=retained ? picked.frame : Math.min(max,Math.max(min,suggested));
  return {min,max,frame,retained,atMs};
}

// One clock per source type. In particular, energy in a WAV does not
// establish any dialogue, and silence offers no anchor in this window.
export function timedLayer(layer) {
  const type=layer?.type, p=layer?.precision;
  return (type==='subtitle' && p==='cue' || type==='transcript' && p==='chunk' || type==='audio' && p==='energy') &&
    count(layer.index) && layer.index<48 && !!refRun(layer.ref) && digest(layer.sha256) &&
    Array.isArray(layer.cues) && layer.cues.length>0 && layer.cues.length<=32 &&
    (layer.cueCount==null || count(layer.cueCount) && layer.cueCount>=layer.cues.length) &&
    layer.cues.every(c=>count(c?.index) && frameRange(c.startMs,c.endMs,86400000) &&
      frameRange(c.sourceStartMs,c.sourceEndMs,86400000));
}

export function alignedEdit(reply,head,motion,layer,anchor) {
  return reply?.revision===head.revision && reply.motionRef===motion.ref && reply.cueRef===layer.ref &&
    reply.latestRevision===head.revision && reply.motionSha256===motion.sha256 && reply.cueSha256===layer.sha256 &&
    reply.sourceFrame===anchor.sourceFrame && reply.cueIndex===anchor.cueIndex && reply.edge===anchor.edge &&
    reply.motionIndex===anchor.motionIndex && reply.cueLayer===anchor.cueLayer && reply.manual===true &&
    count(reply.frameMs) && count(reply.cueMs) && reply.frameMs-reply.cueMs===anchor.offsetMs &&
    timedLayer(layer) && reply.precision===layer.precision &&
    reply.fromMs===(anchor.move==='motion' ? motion.atMs : layer.atMs) &&
    count(reply.fromMs) && count(reply.toMs) && reply.deltaMs===reply.toMs-reply.fromMs &&
    reply.move===anchor.move && reply.offsetMs===anchor.offsetMs;
}

// Accept only the events the timeline service can derive from a cue. The
// server recomputes the complete proposal and compares its digest on save.
export const cueEvents=Object.freeze({start:'voice_start',pause:'voice_pause',gesture:'gesture',end:'voice_end'});
export const soundEvents=Object.freeze({start:'sound_start',pause:'sound_pause',gesture:'gesture',end:'sound_end'});
export function validSuggestion(reply,head,layer,motion,options) {
  if (!reply || !positive(head?.revision) || reply.revision!==head.revision || reply.latestRevision!==head.revision ||
      !digest(reply.proposalId) || !refRun(layer?.ref) || !digest(layer.sha256) || reply.cueRef!==layer.ref ||
      reply.cueSha256!==layer.sha256 || !timedLayer(layer) || reply.precision!==layer.precision ||
      !count(layer.index) || layer.index>=48 || reply.cueLayer!==layer.index || !Array.isArray(reply.items) ||
      !count(reply.total) || !positive(head.layers) || head.layers>48 || !Array.isArray(reply.affected) ||
      reply.items.length!==Math.min(48-head.layers,reply.total) || reply.partial!==(reply.total>reply.items.length) ||
      !['events','motion'].includes(reply.mode) || !frameRange(reply.startMs,reply.endMs,86400000) ||
      !count(reply.pauseMs) || reply.pauseMs<100 || reply.pauseMs>5000 ||
      ['cueLayer','mode','startMs','endMs','pauseMs'].some(key=>reply[key]!==options?.[key])) return false;
  const seen=new Set(), events=reply.precision==='energy'?soundEvents:cueEvents;
  for (const row of reply.items) {
    if (!row || !Object.hasOwn(events,row.kind) || events[row.kind]!==row.event || !count(row.cueIndex) ||
        !frameRange(row.startMs,row.endMs,86400000) || !count(row.atMs) ||
        row.atMs<reply.startMs || row.atMs>=reply.endMs || seen.has(row.event+'/'+row.atMs)) return false;
    if (row.kind==='start' && row.atMs!==row.startMs ||
        row.kind==='pause' && (row.atMs!==row.endMs || !count(row.pauseMs) || row.pauseMs<options.pauseMs) ||
        row.kind==='gesture' && row.atMs!==Math.floor((row.startMs+row.endMs)/2) ||
        row.kind==='end' && row.atMs!==row.endMs-1) return false;
    seen.add(row.event+'/'+row.atMs);
  }
  const shift=reply.shift;
  if (options.mode==='events') return !shift && !reply.affected.length;
  return !!shift && count(motion?.index) && motion.index!==layer.index && motion.index===options.motionIndex &&
    motion.index===shift.motionIndex && refRun(motion.ref) && shift.motionRef===motion.ref &&
    digest(motion.sha256) && shift.motionSha256===motion.sha256 && positive(motion.fps) &&
    shift.sourceFrame===(options.sourceFrame??Math.ceil(motion.inMs*motion.fps/1000)) && count(shift.sourceFrame) &&
    shift.sourceFrame*1000>=motion.inMs*motion.fps && shift.sourceFrame*1000<motion.outMs*motion.fps &&
    shift.fromMs===motion.atMs && count(shift.fromMs) && count(shift.toMs) &&
    shift.toMs+motion.outMs-motion.inMs<=86400000 && shift.deltaMs===shift.toMs-shift.fromMs &&
    (shift.deltaMs===0 ? reply.affected.length===0 : reply.affected.length===1 && reply.affected[0]===motion.index);
}

export const manifestBytes = 60*1024;
const namedFields = (value,names) => value && typeof value==='object' && !Array.isArray(value) &&
  Object.keys(value).every(key=>names.includes(key));
function canonical(value,depth=0) {
  if (depth>12) throw Error('manifest depth');
  if (Array.isArray(value)) return '['+value.map(item=>canonical(item,depth+1)).join(',')+']';
  if (value && typeof value==='object') return '{'+Object.keys(value).sort()
    .map(key=>JSON.stringify(key)+':'+canonical(value[key],depth+1)).join(',')+'}';
  return JSON.stringify(value);
}

// Reject unrelated documents and damaged files before posting anything. The
// project service still validates every field and rechecks every binding.
export async function checkedManifest(data) {
  try {
    if (!namedFields(data,['schema','track','revision','assets','layers','primary','anchor','checksum']) ||
        data.schema!=='ruyi.hyperlink.selection.v1' || !trackName(data.track) || !positive(data.revision) ||
        data.revision>999999999 || !digest(data.checksum) || !Array.isArray(data.assets) ||
        !data.assets.length || data.assets.length>48 || !Array.isArray(data.layers) ||
        !data.layers.length || data.layers.length>48) return false;
    const token=v=>typeof v==='string' && /^[a-z][a-z0-9_.-]{0,47}$/.test(v);
    for (const [index,a] of data.assets.entries()) {
      if (!namedFields(a,['key','type','role','sha256','profile','bytes','fps','frames','joints','skeleton','fidelity','candidate','sourceKey',
        'sourceSha256','sourceStart','sourceEnd','sourceFps','frameAligned','studioPath','audioSha256','timingSha256']) ||
        a.key!=='a'+(index+1) || !digest(a.sha256) || !positive(a.bytes) || !token(a.type) || !token(a.role) ||
        !['motion','asset','asr','reference'].includes(a.profile)) return false;
      if (a.candidate!==undefined && (a.profile!=='motion' || !positive(a.candidate) || a.candidate>8)) return false;
      if (a.sourceKey!==undefined) {
        const parent=data.assets.find(row=>row?.key===a.sourceKey);
        if (a.profile!=='motion' || a.type!=='video' || a.role!=='preview' || parent?.profile!=='motion' ||
            parent.type!=='motion.clip' || parent.role!=='master' || a.sourceSha256!==parent.sha256 ||
            a.sourceFps!==parent.fps || a.sourceEnd>parent.frames ||
            a.candidate!=null && a.candidate!==parent.candidate) return false;
      }
    }
    const keys=new Set(data.assets.map(a=>a.key));
    if (!keys.has(data.primary) || !data.layers.some(l=>l?.key===data.primary)) return false;
    for (const l of data.layers) {
      if (!count(l?.atMs) || !token(l.lane)) return false;
      if (l.event!==undefined) {
        if (!namedFields(l,['lane','event','atMs']) || !token(l.event)) return false;
      } else if (!namedFields(l,['key','lane','atMs','inMs','outMs','dependsOn']) || !keys.has(l.key)) return false;
    }
    if (data.anchor!==undefined && !namedFields(data.anchor,['motionIndex','sourceFrame','cueLayer','cueIndex','edge','offsetMs','move'])) return false;
    const {checksum,...body}=data;
    const encoder=new TextEncoder();
    if (encoder.encode(JSON.stringify(data)).byteLength>manifestBytes) return false;
    const bytes=await crypto.subtle.digest('SHA-256',encoder.encode(canonical(body)));
    return Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('')===checksum;
  } catch { return false; }
}

export function bindSelection(manifest,reply) {
  if (!reply?.ready || !digest(reply.selection?.digest) || !Array.isArray(reply.items) ||
      reply.items.length!==manifest.assets.length) return null;
  const bindings={};
  for (const [i,row] of reply.items.entries()) {
    const a=manifest.assets[i];
    if (row?.state!=='bound' || row.key!==a.key || row.sha256!==a.sha256 || row.type!==a.type || !refRun(row.ref)) return null;
    bindings[a.key]=row.ref;
  }
  const {run,ref,digest:hash}=reply.selection;
  if (!runId(run) || run!==refRun(ref) || ref!==bindings[manifest.primary]) return null;
  return {run,ref,digest:hash,manifest,bindings};
}
