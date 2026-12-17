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
