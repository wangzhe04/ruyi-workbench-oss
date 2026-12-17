// Estimate sound activity from bounded, uncompressed PCM only. This does
// not classify speech, detect words, or transmit audio to a provider.
async function hyperlinkWaveform(buf,signal) {
  if (!buf || buf.length<44 || buf.readUInt32LE(4)!==buf.length-8) return;
  const tag=(at,s)=>buf.toString('latin1',at,at+4)===s;
  if (!tag(0,'RIFF') || !tag(8,'WAVE')) return;
  let pos=12, channels, rate, stride, at, count, chunks=0;
  while (pos<buf.length) {
    if (++chunks>256 || pos+8>buf.length) return;
    const size=buf.readUInt32LE(pos+4), from=pos+8, next=from+size+(size&1);
    if (next>buf.length) return;
    if (tag(pos,'fmt ')) {
      if (rate || ![16,18].includes(size) || (size===18 && buf.readUInt16LE(from+16)) || buf.readUInt16LE(from)!==1) return;
      channels=buf.readUInt16LE(from+2);
      rate=buf.readUInt32LE(from+4);
      stride=channels*2;
      if (![1,2].includes(channels) || rate<8000 || rate>48000 || buf.readUInt16LE(from+14)!==16 ||
          buf.readUInt32LE(from+8)!==rate*stride || buf.readUInt16LE(from+12)!==stride) return;
    } else if (tag(pos,'data')) {
      if (!rate || at || !size || size%stride || size>120*rate*stride) return;
      at=from;
      count=size/stride;
    }
    pos=next;
  }
  if (!at || count<rate/10) return;
  const durationMs=Math.round((count*1000)/rate), levels=[];
  // 5 ms windows with a separate DC estimate per channel. Mixing stereo
  // before measuring energy would erase phase-inverted channels.
  for (let k=0,lo=0;lo<count;k++) {
    if (!(k%1024)) {
      signal?.throwIfAborted();
      if (k) await new Promise(resolve=>setImmediate(resolve));
    }
    const hi=Math.min(count,Math.round((k+1)*rate/200)), n=hi-lo;
    let level=0;
    for (let c=0;c<channels;c++) {
      let sum=0, squares=0;
      for (let p=at+lo*stride+c*2,end=at+hi*stride;p<end;p+=stride) {
        const v=buf.readInt16LE(p);
        sum+=v;
        squares+=v*v;
      }
      level=Math.max(level,squares/n-(sum/n)**2);
    }
    levels.push(Math.sqrt(level));
    lo=hi;
  }
  const ordered=[...levels].sort((a,b)=>a-b);
  const quiet=ordered[Math.floor(ordered.length*.1)], active=ordered[Math.floor(ordered.length*.95)];
  const weak=Math.max(48,quiet*2,active*.015), strong=Math.max(110,quiet*3,active*.05);
  const segments=[];
  // Discard isolated clicks before bridging short gaps inside a phrase.
  // Require at least 50 ms of activity and 30 ms above the high threshold.
  let group;
  const close=()=>{
    if (group && group.on>=10 && group.high>=6) segments.push({startMs:group.start*5,endMs:Math.min(durationMs,group.end*5)});
  };
  for (let i=0;i<levels.length;) {
    if (levels[i]<weak) {i++;continue;}
    const start=i;
    let high=0;
    while (i<levels.length && levels[i]>=weak) if (levels[i++]>=strong) high++;
    if (i-start<3) continue;
    if (!group || start-group.end>40) {
      close();
      group={start,on:0,high:0};
    }
    group.on+=i-start;
    group.high+=high;
    group.end=i;
  }
  close();
  return {unit:'ms',precision:'energy',durationMs,segments};
}

function hyperlinkCuePrecision(record) {
  if (record?.a.type==='subtitle') return 'cue';
  if (record?.row.profile==='asr' && record.row.timeline?.precision==='chunk') return 'chunk';
  if (record?.row.profile==='asset' && record.a.type==='audio' && record.row.timeline?.precision==='energy') return 'energy';
}

// One editable sync point binds a measured sound, decoder chunk or subtitle cue to
// one source frame, in the selected revision. No subtitle text is persisted.
async function hyperlinkAlignment(layers,a,lookup,{resolveRef,bounded,maxMs,problem},measureOnly=false) {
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
      !hyperlinkCuePrecision(c) ||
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
  if (!measureOnly && (!bounded(toMs,maxMs-1) || toMs+layer.outMs-layer.inMs>maxMs))
    return problem('timing','This shift falls outside the project. Move the other layer or add lead-in time.');
  for (const [i,l] of layers.entries()) if (l.dependsOn?.some(parent=>affected.includes(parent))) affected.push(i);
  if (!measureOnly && deltaMs && (affected.length>1 || layer.dependsOn?.length))
    return problem('dependency','Explicitly edit dependent layers before shifting this event.');
  const anchor={motionIndex:a.motionIndex,sourceFrame:a.sourceFrame,cueLayer:a.cueLayer,cueIndex:a.cueIndex,edge:a.edge,
    move,offsetMs,deltaMs,fromMs,toMs,affected,precision:hyperlinkCuePrecision(c),manual:true,
    motionRef:m.a.ref,cueRef:c.a.ref,motionSha256:m.a.sha256,cueSha256:c.a.sha256,
    frameMs:frameAt+(move==='motion'?deltaMs:0),cueMs:cueAt+(move==='cue'?deltaMs:0)};
  return {ok:true,...anchor};
}

// Compile only the timings and the caller's explicit acting choices. An ASR
// chunk or an energy interval cannot decide which word or speaker owns a cue.
// This read-only draft has no confirmation token and never edits the ledger.
async function hyperlinkDialoguePlan(layers,options,lookup,{resolveRef,bounded,maxMs,problem}) {
  const {cueLayer,beats:input}=options;
  const invalid=(beatIndex,reason)=>problem('timing','Check dialogue order, visible cue edges and phase durations.',
    {beatIndex,reason});
  if (!bounded(cueLayer,layers.length-1) || !Array.isArray(input) || input.length<2 || input.length>8 ||
      Object.keys(options).some(k=>!['mode','cueLayer','beats','startMs','endMs'].includes(k)))
    return invalid(0,'duration');
  const layer=layers[cueLayer],record=await resolveRef(lookup,layer.ref);
  const precision=hyperlinkCuePrecision(record),cues=record?.row.timeline?.segments;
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
    else if (b.action==='step') phases.push({activity:'walk',seconds,criteria:{stepsMin:1,stepsMax:1}});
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

// Preview and publication derive timing from the requested ledger revision.
// Only the event and anchor modes can be published.
async function hyperlinkCuePlan(head,track,revision,options,lookup,{resolveRef,bounded,maxMs,problem,align,sha}) {
  const {layers}=head, {cueLayer,motionIndex,sourceFrame,startMs=0,endMs=maxMs,pauseMs=500,mode='events'}=options;
  if (mode==='dialogue') return hyperlinkDialoguePlan(layers,options,lookup,{resolveRef,bounded,maxMs,problem});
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
  const precision=hyperlinkCuePrecision(text);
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
