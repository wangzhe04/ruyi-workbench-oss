// One editable sync point binds a measured sound, decoder chunk or subtitle cue to
// one source frame, in the selected revision. No subtitle text is persisted.
// `of` gives the module of a file: any main file with frames can be moved to any layer with timed cues.
async function hyperlinkAlignment(layers,a,lookup,of,measureOnly=false) {
  const {bounded,maxMs,problem}=HyperLinkReceipts, {resolveRef}=HyperLinkTimeline;
  if (!a || typeof a!=='object' || Array.isArray(a) ||
      Object.keys(a).some(k=>!['motionIndex','sourceFrame','cueLayer','cueIndex','edge','offsetMs','move'].includes(k)) ||
      !bounded(a.motionIndex,layers.length-1) || !bounded(a.cueLayer,layers.length-1) || a.motionIndex===a.cueLayer ||
      !['start','end'].includes(a.edge) || a.move!==undefined && !['motion','cue'].includes(a.move) ||
      a.offsetMs!==undefined && (!Number.isInteger(a.offsetMs) || Math.abs(a.offsetMs)>60000))
    return problem('anchor','Use one visible source frame, one cue edge and an optional offset within 60 seconds.');
  const clip=layers[a.motionIndex], text=layers[a.cueLayer];
  const m=await resolveRef(lookup,clip?.ref), c=await resolveRef(lookup,text?.ref);
  const segments=c?.row.timeline?.segments;
  const precision=c && of(c.row.profile).precision(c.row,c.a);
  if (!m || !of(m.row.profile).isMain(m.a) || !(m.a.fps>0) ||
      !(m.a.frames>0) || !bounded(a.sourceFrame,m.a.frames-1) || !precision ||
      !segments || !bounded(a.cueIndex,segments.length-1)) return problem('anchor','Choose a master and a timed cue.');
  const cue=segments[a.cueIndex];
  const time=cue[a.edge==='start'?'startMs':'endMs'];
  const rawFrameTime=a.sourceFrame*1000/m.a.fps;
  if (rawFrameTime<clip.inMs || rawFrameTime>=clip.outMs || !bounded(time,text.outMs) || time<text.inMs ||
      cue.endMs<=text.inMs || cue.startMs>=text.outMs)
    return problem('timing','The requested source instant is outside this layer.');
  // Always project the source frame from zero before rounding. Repeated
  // previews / confirmations cannot accumulate fractional frame error.
  const frameAt=clip.atMs+Math.round(rawFrameTime)-clip.inMs, cueAt=text.atMs+time-text.inMs;
  const move=a.move||'motion', offsetMs=a.offsetMs??0, index=move==='motion'?a.motionIndex:a.cueLayer;
  const deltaMs=move==='motion'?cueAt+offsetMs-frameAt:frameAt-offsetMs-cueAt;
  const affected=[index], layer=layers[index], fromMs=layer.atMs, toMs=fromMs+deltaMs;
  if (!measureOnly && (!bounded(toMs,maxMs-1) || toMs+layer.outMs-layer.inMs>maxMs))
    return problem('timing','This shift falls outside the project. Move the other layer or add lead-in time.');
  for (const [i,l] of layers.entries()) if (l.dependsOn?.some(parent=>affected.includes(parent))) affected.push(i);
  if (!measureOnly && deltaMs && (affected.length>1 || layer.dependsOn?.length))
    return problem('dependency','Explicitly edit dependent layers before shifting this event.');
  const anchor={motionIndex:a.motionIndex,sourceFrame:a.sourceFrame,cueLayer:a.cueLayer,cueIndex:a.cueIndex,edge:a.edge,
    move,offsetMs,deltaMs,fromMs,toMs,affected,precision,manual:true,
    motionRef:m.a.ref,cueRef:c.a.ref,motionSha256:m.a.sha256,cueSha256:c.a.sha256,
    frameMs:frameAt+(move==='motion'?deltaMs:0),cueMs:cueAt+(move==='cue'?deltaMs:0)};
  return {ok:true,...anchor};
}

// Preview and publication derive timing from the requested ledger revision.
// Only the event and anchor modes can be published.
// `drafts` are read-only modes that a module adds, by name.
async function hyperlinkCuePlan(head,track,revision,options,lookup,{of,align,drafts}) {
  const {bounded,maxMs,problem,sha}=HyperLinkReceipts, {resolveRef}=HyperLinkTimeline;
  const {layers}=head, {cueLayer,motionIndex,sourceFrame,startMs=0,endMs=maxMs,pauseMs=500,mode='events'}=options;
  if (Object.hasOwn(drafts,mode)) return drafts[mode](layers,options,lookup,of);
  if (mode==='anchors') {
    const {anchors,toleranceMs=0}=options;
    if (!Array.isArray(anchors) || anchors.length<2 || anchors.length>24 || !bounded(toleranceMs,1000) ||
        !bounded(cueLayer,layers.length-1) ||
        Object.keys(options).some(k=>!['mode','cueLayer','anchors','toleranceMs','proposalId'].includes(k)))
      return problem('anchor','Specify a timed layer and 2 to 24 frame-to-cue anchors. Use a tolerance from 0 to 1000 ms.');
    const groups=new Map(),seen=new Set(),points=[];
    // Read all source points on the same clock before checking the resulting
    // move. An exact individual target can be outside the project even when
    // a shared legal offset satisfies every point within its tolerance.
    for (const a of anchors) {
      if (!a || typeof a!=='object' || Array.isArray(a) ||
          Object.keys(a).some(k=>!['motionIndex','sourceFrame','cueIndex','edge','offsetMs'].includes(k)))
        return problem('anchor','Choose a source frame and cue edge for each anchor.');
      const p=await align(layers,{...a,cueLayer,move:'motion'},true);
      if (!p.ok) return p;
      const key=p.motionIndex+'/'+p.sourceFrame;
      if (seen.has(key)) return problem('anchor','A source frame can have only one cue target.');
      seen.add(key);
      if (!groups.has(p.motionIndex)) groups.set(p.motionIndex,[]);
      groups.get(p.motionIndex).push(p);
      points.push(p);
    }
    const shifts=[],verified=[],conflicts=[];
    let maxErrorMs=0;
    for (const [i,group] of groups) {
      // The integer midpoint minimizes the largest residual for one rigid
      // offset. Prefer the value nearest zero in a tie. Never time-stretch.
      const deltas=group.map(p=>p.deltaMs);
      const sum=Math.min(...deltas)+Math.max(...deltas);
      const first=group[0],layer=layers[i];
      const manual=head.anchor && [head.anchor.cueLayer,head.anchor.motionIndex].includes(i);
      const dependent=first.affected.length>1 || layer.dependsOn?.length;
      const maximum=maxMs-layer.outMs+layer.inMs-first.fromMs;
      const free=Math.max(-first.fromMs,Math.min(maximum,Math.trunc(sum/2)))||0;
      const deltaMs=manual || dependent ? 0 : free;
      const residual=Math.max(...deltas.map(n=>Math.abs(n-deltaMs)));
      maxErrorMs=Math.max(maxErrorMs,residual);
      shifts.push({motionIndex:i,motionRef:first.motionRef,motionSha256:first.motionSha256,
        fromMs:first.fromMs,toMs:first.fromMs+deltaMs,deltaMs,maxErrorMs:residual});
      const projected=[];
      for (const p of group) {
        const errorMs=deltaMs-p.deltaMs;
        const point={sourceFrame:p.sourceFrame,cueIndex:p.cueIndex,edge:p.edge,offsetMs:p.offsetMs,
          cueMs:p.cueMs,frameMs:p.frameMs+errorMs,errorMs};
        verified.push({motionIndex:i,...point});
        projected.push({...point,outsideTolerance:Math.abs(errorMs)>toleranceMs});
      }
      if (residual>toleranceMs) conflicts.push({motionIndex:i,lock:manual?'manual':dependent?'dependency':'none',
        deltaMs,minimumErrorMs:residual,minimumFreeErrorMs:Math.max(...deltas.map(n=>Math.abs(n-free))),points:projected});
    }
    const {precision,cueRef,cueSha256}=points[0];
    if (points.some(p=>p.precision!==precision || p.cueRef!==cueRef || p.cueSha256!==cueSha256))
      return problem('conflict','Cue content changed while measuring the alignment.');
    if (conflicts.length) {
      // Explain all failing groups at once. The result carries no writable
      // proposal ID and cannot edit a track, including an existing anchor.
      const {motionIndex,lock}=conflicts[0];
      const detail={motionIndex,precision,toleranceMs,minimumErrorMs:maxErrorMs,conflicts};
      if (lock==='manual') return problem('anchor','Preserve the existing manual sync point or edit it explicitly.',detail);
      if (lock==='dependency') return problem('dependency','Explicitly edit dependent layers before shifting this event.',detail);
      return problem('timing','The requested cues cannot share one offset. Check timing or split this clip.',detail);
    }
    const proposal={mode,cueLayer,precision,cueRef,cueSha256,toleranceMs,maxErrorMs,anchors:verified,shifts,
      affected:shifts.filter(s=>s.deltaMs).map(s=>s.motionIndex),items:[],total:0,partial:false};
    return {ok:true,proposalId:sha(JSON.stringify(['cue-anchors/v1',track,revision,head.ref,head.digest,
      layers,head.anchor,proposal])),...proposal};
  }
  if (options.anchors!==undefined || options.toleranceMs!==undefined)
    return problem('anchor','Use anchors and toleranceMs only with mode=anchors.');
  if (!bounded(cueLayer,layers.length-1) || !bounded(startMs,maxMs-1) || !bounded(endMs,maxMs) || endMs<=startMs ||
      !bounded(pauseMs,5000) || pauseMs<100 || !['events','motion'].includes(mode))
    return problem('timing','Choose a cue layer, a valid window and a pause of 100 to 5000 ms.');
  const layer=layers[cueLayer], text=await resolveRef(lookup,layer?.ref);
  const precision=text && of(text.row.profile).precision(text.row,text.a);
  if (!precision || !text.row.timeline?.segments?.length)
    return problem('anchor','Use timed subtitles, ASR chunks or a WAV with detected sound activity.');
  const prefix=precision==='energy'?'sound_':'voice_', offset=layer.atMs-layer.inMs;
  const spans=[];
  for (const [cueIndex,cue] of text.row.timeline.segments.entries()) {
    const lo=Math.max(layer.inMs,cue.startMs), hi=Math.min(layer.outMs,cue.endMs);
    if (hi>lo && hi+offset>startMs && lo+offset<endMs)
      spans.push({cueIndex,startMs:lo+offset,endMs:hi+offset,fullStart:lo===cue.startMs,fullEnd:hi===cue.endMs});
  }
  spans.sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs||a.cueIndex-b.cueIndex);
  if (!spans.length) return problem('timing','The selected window contains no active cues.');
  const existing=new Set(layers.filter(l=>l.event).map(l=>l.event+'/'+l.atMs));
  const items=[];
  function add(kind,event,atMs,span,extra={}) {
    const key=event+'/'+atMs;
    if (atMs<startMs || atMs>=endMs || existing.has(key)) return;
    existing.add(key);
    items.push({kind,event,atMs,cueIndex:span.cueIndex,startMs:span.startMs,endMs:span.endMs,...extra});
  }
  let previous;
  for (const span of spans) {
    if (previous && span.startMs-previous.endMs>=pauseMs)
      add('pause',prefix+'pause',previous.endMs,previous,{pauseMs:span.startMs-previous.endMs});
    if (span.fullStart && (!previous || span.startMs-previous.endMs>=pauseMs))
      add('start',prefix+'start',span.startMs,span);
    if (span.endMs-span.startMs>=100 && span.fullStart && span.fullEnd)
      add('gesture','gesture',Math.floor((span.startMs+span.endMs)/2),span);
    if (!previous || previous.endMs<span.endMs) previous=span;
  }
  if (previous.fullEnd) add('end',prefix+'end',previous.endMs-1,previous);
  items.sort((a,b)=>a.atMs-b.atMs||a.cueIndex-b.cueIndex);
  let shift;
  if (mode==='motion') {
    const first=spans.find(s=>s.fullStart && s.startMs>=startMs);
    if (!first || !bounded(motionIndex,layers.length-1))
      return problem('anchor','Choose a visible cue start and a master layer.');
    const clip=layers[motionIndex], selected=await resolveRef(lookup,clip.ref);
    if (!selected?.a?.fps) return problem('anchor','Choose a framed master.');
    const source=sourceFrame??Math.ceil(clip.inMs*selected.a.fps/1000);
    const point=await align(layers,{motionIndex,sourceFrame:source,cueLayer,cueIndex:first.cueIndex,edge:'start'});
    if (!point.ok) return point;
    if (point.deltaMs && head.anchor && [head.anchor.cueLayer,head.anchor.motionIndex].includes(motionIndex))
      return problem('anchor','Preserve the manual sync point or edit it explicitly.');
    shift={motionIndex,motionRef:point.motionRef,motionSha256:point.motionSha256,fromMs:point.fromMs,toMs:point.toMs,
      deltaMs:point.deltaMs,sourceFrame:source};
  }
  const capacity=48-layers.length;
  const proposal={precision,cueLayer,cueRef:text.a.ref,cueSha256:text.a.sha256,mode,startMs,endMs,pauseMs,
    total:items.length,partial:items.length>capacity,items:items.slice(0,capacity),
    affected:shift?.deltaMs?[motionIndex]:[],...(shift?{shift}:{})};
  const proposalId=sha(JSON.stringify(['cue-plan/v1',track,revision,head.ref,head.digest,layers,head.anchor,proposal]));
  return {ok:true,proposalId,...proposal};
}
