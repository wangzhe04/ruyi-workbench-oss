// One editable sync point binds a named decoder chunk or a subtitle cue to
// one source frame, in the selected revision. No subtitle text is persisted.
async function hyperlinkAlignment(layers,a,lookup,{resolveRef,bounded,maxMs,problem}) {
  if (!a || typeof a!=='object' || Array.isArray(a) ||
      Object.keys(a).some(k=>!['motionIndex','sourceFrame','cueLayer','cueIndex','edge','offsetMs','move'].includes(k)) ||
      !bounded(a.motionIndex,layers.length-1) || !bounded(a.cueLayer,layers.length-1) || a.motionIndex===a.cueLayer ||
      !['start','end'].includes(a.edge) || a.move!==undefined && !['motion','cue'].includes(a.move) ||
      a.offsetMs!==undefined && (!Number.isInteger(a.offsetMs) || Math.abs(a.offsetMs)>60000))
    return problem('anchor','Use one visible source frame, one cue edge and an optional offset within 60 seconds.');
  const motion=layers[a.motionIndex], text=layers[a.cueLayer];
  const m=await resolveRef(lookup,motion?.ref), c=await resolveRef(lookup,text?.ref);
  const segments=c?.row.timeline?.segments;
  if (m?.row.profile!=='motion' || m.a.type!=='motion.clip' || m.a.role!=='master' || !(m.a.fps>0) ||
      !(m.a.frames>0) || !bounded(a.sourceFrame,m.a.frames-1) ||
      !(c?.a.type==='subtitle' || c?.row.profile==='asr' && c.row.timeline?.precision==='chunk') ||
      !segments || !bounded(a.cueIndex,segments.length-1)) return problem('anchor','Choose a master and a timed cue.');
  const cue=segments[a.cueIndex];
  const time=cue[a.edge==='start'?'startMs':'endMs'];
  const rawFrameTime=a.sourceFrame*1000/m.a.fps;
  if (rawFrameTime<motion.inMs || rawFrameTime>=motion.outMs || !bounded(time,text.outMs) || time<text.inMs ||
      cue.endMs<=text.inMs || cue.startMs>=text.outMs)
    return problem('timing','The requested source instant is outside this layer.');
  // Always project the source frame from zero before rounding. Repeated
  // previews / confirmations cannot accumulate fractional frame error.
  const frameAt=motion.atMs+Math.round(rawFrameTime)-motion.inMs, cueAt=text.atMs+time-text.inMs;
  const move=a.move||'motion', offsetMs=a.offsetMs??0, index=move==='motion'?a.motionIndex:a.cueLayer;
  const deltaMs=move==='motion'?cueAt+offsetMs-frameAt:frameAt-offsetMs-cueAt;
  const affected=[index], layer=layers[index], fromMs=layer.atMs, toMs=fromMs+deltaMs;
  if (!bounded(toMs,maxMs-1) || toMs+layer.outMs-layer.inMs>maxMs)
    return problem('timing','This shift falls outside the project. Move the other layer or add lead-in time.');
  for (const [i,l] of layers.entries()) if (l.dependsOn?.some(parent=>affected.includes(parent))) affected.push(i);
  if (deltaMs && (affected.length>1 || layer.dependsOn?.length))
    return problem('dependency','Explicitly edit dependent layers before shifting this event.');
  const anchor={motionIndex:a.motionIndex,sourceFrame:a.sourceFrame,cueLayer:a.cueLayer,cueIndex:a.cueIndex,edge:a.edge,
    move,offsetMs,deltaMs,fromMs,toMs,affected,precision:c.row.profile==='asr'?'chunk':'cue',manual:true,
    motionRef:m.a.ref,cueRef:c.a.ref,motionSha256:m.a.sha256,cueSha256:c.a.sha256,
    frameMs:frameAt+(move==='motion'?deltaMs:0),cueMs:cueAt+(move==='cue'?deltaMs:0)};
  return {ok:true,...anchor};
}

// Derive timings from cue boundaries only. Do not infer word timestamps,
// emotional emphasis or phonemes from text or from an ASR decoder chunk.
// Both preview and publication compute the proposal from the current ledger.
async function hyperlinkCuePlan(head,track,revision,options,lookup,{resolveRef,bounded,maxMs,problem,align,sha}) {
  const {layers}=head, {cueLayer,motionIndex,sourceFrame,startMs=0,endMs=maxMs,pauseMs=500,mode='events'}=options;
  if (!bounded(cueLayer,layers.length-1) || !bounded(startMs,maxMs-1) || !bounded(endMs,maxMs) || endMs<=startMs ||
      !bounded(pauseMs,5000) || pauseMs<100 || !['events','motion'].includes(mode))
    return problem('timing','Choose a cue layer, a valid window and a pause of 100 to 5000 ms.');
  const layer=layers[cueLayer], text=await resolveRef(lookup,layer?.ref);
  const asr=text?.row.profile==='asr' && text.row.timeline?.precision==='chunk';
  if (!(asr || text?.a.type==='subtitle') || !text.row.timeline?.segments?.length)
    return problem('anchor','Use a timed subtitle or speech layer.');
  const precision=asr?'chunk':'cue', offset=layer.atMs-layer.inMs;
  const spans=[];
  for (const [cueIndex,cue] of text.row.timeline.segments.entries()) {
    const lo=Math.max(layer.inMs,cue.startMs), hi=Math.min(layer.outMs,cue.endMs);
    if (hi>lo && hi+offset>startMs && lo+offset<endMs)
      spans.push({cueIndex,startMs:lo+offset,endMs:hi+offset,fullStart:lo===cue.startMs,fullEnd:hi===cue.endMs});
  }
  spans.sort((a,b)=>a.startMs-b.startMs||a.endMs-b.endMs||a.cueIndex-b.cueIndex);
  if (!spans.length) return problem('timing','The selected window contains no speech.');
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
      add('pause','voice_pause',previous.endMs,previous,{pauseMs:span.startMs-previous.endMs});
    if (span.fullStart && (!previous || span.startMs-previous.endMs>=pauseMs))
      add('start','voice_start',span.startMs,span);
    if (span.endMs-span.startMs>=100 && span.fullStart && span.fullEnd)
      add('gesture','gesture',Math.floor((span.startMs+span.endMs)/2),span);
    if (!previous || previous.endMs<span.endMs) previous=span;
  }
  if (previous.fullEnd) add('end','voice_end',previous.endMs-1,previous);
  items.sort((a,b)=>a.atMs-b.atMs||a.cueIndex-b.cueIndex);
  let shift;
  if (mode==='motion') {
    const first=spans.find(s=>s.fullStart && s.startMs>=startMs);
    if (!first || !bounded(motionIndex,layers.length-1))
      return problem('anchor','Choose a visible cue start and a master layer.');
    const motion=layers[motionIndex], selected=await resolveRef(lookup,motion.ref);
    if (!selected?.a?.fps) return problem('anchor','Choose a framed master.');
    const source=sourceFrame??Math.ceil(motion.inMs*selected.a.fps/1000);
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
