// Media: transcripts, files registered from the project and generated files as HyperLink modules.
// None of them has a job of its own here. They bring sound, pictures and timed text into the same ledger and onto the
// same timeline. Receipts hold digests and times, never a subtitle or a transcript, and of a generated file its bare name.
(()=>{
  const {schema,bounded,problem,maxMs}=HyperLinkReceipts;
  const audio=['wav','mp3','m4a','flac','ogg','aac','opus','webm','mp4'];
  // Estimate sound activity from bounded, uncompressed PCM only. This does
  // not classify speech, detect words, or transmit audio to a provider.
  async function waveform(buf,signal) {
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
  // SRT and WebVTT. Only the times are read.
  function cuesOf(text) {
    const cues = [];
    const stamp = /^(?:(\d{1,2}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/;
    const ms = m => ((Number(m[1]||0)*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4]);
    for (const line of text.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts[1] !== '-->') {
        if (line.includes('-->')) return problem('subtitle','Invalid subtitle timing separator.');
        continue;
      }
      const a = stamp.exec(parts[0]), b = stamp.exec(parts[2]);
      if (!a || !b || ms(a)>=ms(b) || ms(b)>maxMs || cues.length>=1024) return problem('subtitle','Invalid subtitle timing or more than 1024 cues.');
      cues.push({startMs:ms(a),endMs:ms(b)});
    }
    return cues.length ? {unit:'ms',segments:cues,durationMs:Math.max(...cues.map(c=>c.endMs))} : problem('subtitle','No SRT or WebVTT cues.');
  }

  // Speech recognition by the local service. The receipt was checked against the exact bytes before it comes here (05).
  const asr=({sizes,fileFields})=>({
    component:'asr-shim',kind:'service',name:'Speech recognition',halves:['files'],clock:{unit:'ms'},listens:true,
    tools:{audio_transcribe:{role:'submit',gpu:true,native:true}},
    roles:[{role:'master',type:'transcript'}],
    receipt(item,link) {
      if (!link.timeline) return;
      item.legacy = link.origin === 'legacy';
      item.durationSource = link.durationSource === 'pcm' ? 'pcm' : 'component';
      item.origin = ['component','legacy'].includes(link.origin) ? link.origin : 'invalid';
      if (typeof link.resolvedModel === 'string' && /^qwen3-asr-\d{1,3}(?:\.\d{1,3})?b$/.test(link.resolvedModel)) item.resolvedModel = link.resolvedModel;
      const t = link.timeline;
      item.timeline = { unit: 'ms', precision: t.precision === 'chunk' ? 'chunk' : 'unavailable',
        durationMs: bounded(t.durationMs, maxMs) ? t.durationMs : null, count: Array.isArray(t.segments) ? t.segments.length : 0 };
      item.timeline.segments = (Array.isArray(t.segments) ? t.segments : []).slice(0, 128)
        .filter(s => bounded(s?.startMs, maxMs) && bounded(s?.endMs, maxMs) && s.startMs < s.endMs)
        .map(s => ({ startMs: s.startMs, endMs: s.endMs, ...(bounded(s.startByte, 1e8) && bounded(s.endByte, 1e8)
          ? { startByte: s.startByte, endByte: s.endByte } : {}) }));
    },
    artifact(row,a) { return sizes(fileFields(this,row,a),a,['bytes']); },
    media:()=>true,
    precision:row=>row.timeline?.precision==='chunk'?'chunk':undefined,
    // Byte ranges stay whole decoder chunks even for a clipped window.
    layerFields:row=>({audioSha256:row.sources[0]}),
    // What a transcript belongs to. Listening to it means to play this file.
    soundOf:row=>row.sources?.[0]?{sha256:row.sources[0],type:'audio',extensions:audio}:null,
    portable:()=>true,portableTiming:(row,stamp)=>({audioSha256:row.sources?.[0],timingSha256:stamp(row.timeline)}),
    observe(row,args) {
      const { durationMs, segments, precision } = row.timeline || {};
      if (row.state !== 'done' || precision !== 'chunk') return problem('timing', 'No verified transcript timing available.');
      const start = args.startMs ?? 0, end = args.endMs ?? durationMs;
      if (!bounded(start,durationMs) || !bounded(end,durationMs) || start >= end) return problem('range', 'Use a nonempty interval in milliseconds.');
      return { ok:true, schema, cached:true, unit:'ms', requested:[start,end], precision,
        segments: segments.filter(s=>s.endMs > start && s.startMs < end), source:row.sources?.[0],
        transcript:row.artifacts[0], note:'Use UTF-8 byte ranges on the matching transcript only. Timing refers to decoder chunks, not individual words.' };
    },
  });

  // A file of the project, registered on request with file_read hyperlinkAsset.
  const asset=({short,sizes,fileFields,capture,enabled,files,projectRoots})=>({
    name:'Project file',halves:['files'],clock:{unit:'ms'},input:true,identity:short('workspace-media-v1'),
    tools:{file_read:{role:'submit',native:true}},
    roles:['video','audio','subtitle','animation'].map(type=>({role:'source',type})),
    artifact(row,a) { return sizes(fileFields(this,row,a),a,['bytes']); },
    receipt(item,link) { if (link.timeline) item.timeline=link.timeline; },
    onShelf:()=>true,
    media:(row,a)=>['audio','subtitle','video'].includes(a.type),
    precision:(row,a)=>a.type==='subtitle'?'cue':a.type==='audio' && row.timeline?.precision==='energy'?'energy':undefined,
    portable:(row,a)=>['audio','subtitle','video','animation'].includes(a.type),
    // file_read has already applied its normal path and role guards. Hash a
    // bounded local snapshot. Never store file names, subtitles or raw bytes.
    async record(file,ctx,config) {
      if (!enabled(config)) return problem('disabled', 'Local asset receipts disabled.');
      // Same containers as MediaInspection's video formats (11d).
      const type = /\.(mp4|m4v|mov|mkv|webm|avi)$/i.test(file) ? 'video' :
        /\.(wav|mp3|m4a|flac|ogg|aac|opus)$/i.test(file) ? 'audio' :
        /\.(srt|vtt)$/i.test(file) ? 'subtitle' : /\.(npz|bvh|fbx|glb|blend)$/i.test(file) ? 'animation' : null;
      if (!type) return problem('type','Use a supported motion, video, audio or SRT/VTT file.');
      const real = await fsp.realpath(file);
      if (!(await projectRoots(ctx)).some(root=>files.contains(root,real))) return problem('scope','Use a file in this project.');
      const st = await fsp.stat(real), limit = type === 'subtitle' ? 2097152 : 2**31;
      if (!st.isFile() || st.nlink !== 1 || !st.size || st.size > limit) return problem('size','Use a single ordinary file within the size limit.');
      const buffers = [], measure = type==='audio' && /\.wav$/i.test(file) && st.size<=24*1024*1024;
      const {first,bytes,sha256,steady} = await files.digest(real,ctx.signal,type === 'subtitle' || measure ? part=>buffers.push(Buffer.from(part)) : undefined);
      if (!steady || first.size !== st.size || first.ino !== st.ino) return problem('changed','Source changed during registration.');
      const link = {schema,profile:'asset',artifacts:[{type,role:'source',bytes,sha256}],
        checks:[{name:'content_hash',status:'passed'}]};
      if (measure) {
        const t=await waveform(Buffer.concat(buffers,bytes),ctx.signal);
        if (t) link.timeline=t;
      }
      if (type === 'subtitle') {
        const cues=cuesOf(Buffer.concat(buffers).toString('utf8'));
        if (cues.ok === false) return cues;
        link.timeline=cues;
      }
      const latest = await readConfig();
      if (!enabled(latest)) return problem('changed','Project access changed.');
      const rlink = await capture(link, ctx, latest, real);
      return rlink?.run ? { ok:true, rlink, contentReadByModel:false } : problem('unavailable','Asset was not recorded.');
    }
  });

  // The result of media_generate. It is recorded when the file is in its place, so it can be compared, chosen and laid
  // on a timeline like the work of a local component. A paid submission is never repeated from here.
  const generated=({short,capture,files,general})=>({
    // Not worth a word in the guide while no generation is set up. Earlier results stay visible.
    name:'Generated media',quiet:config=>!Object.keys(config.mediaGeneration||{}).length,halves:['files'],clock:{unit:'ms'},input:true,identity:short('generated-media-v1'),
    tools:{media_generate:{role:'submit',paid:true,network:true,native:true}},
    roles:['video','image','audio'].map(type=>({role:'master',type})),files:{roots:[],master:['video','image','audio'],preview:[]},
    path:()=>false,works:true,
    // The name of the file, without its folder. The person knows the picture by it.
    artifact(row,a) { const name=HyperLinkFindings.sentence(a.name,80); general.artifact.call(this,row,a); if (name) row.name=name; return row; },
    receipt(item,link) { item.operation=link.operation; },
    // `asked`: what media_generate was called with. A sound is called by what it says, unless the call has a name for it.
    async record(file,ctx,config,asked) {
      const type={video:'video',image:'image',audio:'audio'}[files.mimeOf(file).split('/')[0]];
      if (!type) return undefined;
      const real=await fsp.realpath(file), {bytes,sha256,steady}=await files.digest(real,ctx?.signal);
      if (!steady) return undefined;
      const spoken=asked?.kind==='speech' && HyperLinkNames.spoken(asked.prompt), work={...(spoken?{name:spoken}:{}),...HyperLinkNames.given(HyperLinkNames.loose(asked?.work))};
      const done=await capture({schema,profile:'generated',operation:'media_generate',artifacts:[{type,role:'master',bytes,sha256,name:path.basename(real)}],
        checks:[{name:'content_hash',status:'passed'}]},ctx,config,real,work);
      if (!done?.run) return undefined;
      const {run,digest,state,artifacts}=done;
      return {schema,profile:'generated',run,digest,state,artifacts};
    }
  });
  RuyiHyperLinkModules.add('asr',asr);
  RuyiHyperLinkModules.add('asset',asset);
  RuyiHyperLinkModules.add('generated',generated);
  const record=(id,...args)=>RuyiHyperLinkModules.builtin(id).record(...args);
  Object.assign(RuyiHyperLink,{asset:(file,ctx,config)=>record('asset',file,ctx,config),
    generated:(file,ctx,config,asked)=>record('generated',file,ctx,config,asked).catch(()=>undefined)});
})();
