// Ruyi HyperLink: references, one project clock and what depends on what.
const HyperLinkTimeline=(()=>{
  const {schema,token,bounded,problem,maxMs,delivered,damaged}=HyperLinkReceipts;
  const {kindOf}=RuyiHyperLinkModules;
  // A file can be one piece of the timeline of its receipt, such as a single line of a conversation. Its cues then count
  // from the start of that piece and keep their numbers. Those of other pieces lie outside the file and never match.
  const ownClock = (row, a) => a.startMs !== undefined && row.timeline?.segments ? { ...row, timeline: { ...row.timeline, durationMs: a.durationMs ?? null,
    segments: row.timeline.segments.map(s => ({ startMs: s.startMs-a.startMs, endMs: s.endMs-a.startMs })) } } : row;
  const parseRef = ref => typeof ref === 'string' && /^rlink:([a-f0-9]{32}):(\d{1,3})$/.exec(ref);
  async function resolveRef(lookup, ref) {
    const m = parseRef(ref);
    if (!m) return null;
    const row = await lookup(m[1]);
    const a = row?.artifacts?.[Number(m?.[2])];
    return delivered(row) && !row.legacy && a?.ref === ref && a.sha256 ? { row: ownClock(row, a), a } : null;
  }
  // One project clock, in integer milliseconds. Frames and cues are projected
  // directly from the source clock, never by summing rounded frame times.
  // of(profile) gives the module of a receipt, place(row,a) the file of a layer if it is at hand.
  async function timeline(layers, lookup, args, { of, place }, saving=false) {
    if (!Array.isArray(layers) || !layers.length || layers.length>48) return problem('layers','Supply 1–48 timeline layers.');
    const tracks = [], events = [], markers = [], priorities = [];
    let durationMs = 0;
    for (const [index,l] of layers.entries()) {
      if (!l || !bounded(l.atMs,maxMs-1) || l.lane!==undefined && (typeof l.lane!=='string' || !token.test(l.lane))) return problem('layer','Invalid lane or time.');
      const lane = l.lane || 'main';
      if (typeof l.event === 'string' && token.test(l.event) && !l.ref && l.inMs===undefined && l.outMs===undefined && l.dependsOn===undefined) {
        events.push({index,lane,event:l.event,atMs:l.atMs});
        markers.push({lane,event:l.event,atMs:l.atMs});
        durationMs=Math.max(durationMs,l.atMs+1);
        continue;
      }
      const found = !l.event && await resolveRef(lookup,l.ref);
      if (!found) return problem('stale','A timeline layer is unavailable or changed.');
      const {row,a} = found, module = of(row.profile);
      if (saving && module.retired(a)) return problem('candidate',module.retired(a,'timeline'));
      const timed = a.fps && a.frames;
      const known = timed ? Math.ceil(a.frames*1000/a.fps) : a.durationMs ?? row.timeline?.durationMs;
      const start = l.inMs ?? 0, end = l.outMs ?? known;
      if (!bounded(start,maxMs) || !bounded(end,known ?? maxMs) || end<=start || l.atMs+end-start>maxMs)
        return problem('timing','Specify valid inMs/outMs, including an explicit end for sources without measured duration.');
      const item = {ref:l.ref,lane,atMs:l.atMs,inMs:start,outMs:end};
      if (l.dependsOn!==undefined) {
        // Only earlier media layers may be parents. Dependencies describe
        // editorial intent in this revision, never proven producer provenance.
        if (!Array.isArray(l.dependsOn) || l.dependsOn.length>8 || new Set(l.dependsOn).size!==l.dependsOn.length ||
            !l.dependsOn.every(i=>bounded(i,index-1)&&markers[i]?.ref)) return problem('dependency','Use indices of earlier media layers.');
        item.dependsOn = l.dependsOn;
      }
      markers.push(item);
      const endMs=l.atMs+end-start;
      durationMs=Math.max(durationMs,endMs);
      tracks.push({...item,index,endMs,type:a.type,precision:timed?'frame':row.timeline?.precision || (known?'cue':'declared'),a,row,module});
    }
    if (saving) return {ok:true,layers:markers,durationMs};
    const start = args.startMs ?? 0, end = args.endMs ?? durationMs;
    if (!bounded(start,durationMs)||!bounded(end,durationMs)||start>=end) return problem('range','Use a valid timeline window.');
    const visible = [], films = [];
    for (const {row,a,module,...item} of tracks) {
      if (item.endMs<=start || item.atMs>=end) continue;
      const offset = item.atMs-item.inMs;
      const from = Math.max(start,item.atMs)-offset, to = Math.min(end,item.endMs)-offset;
      const intersects = x=>x.startMs<to && x.endMs>from;
      const projectTime = x=>({...x,startMs:Math.max(from,x.startMs)+offset,endMs:Math.min(to,x.endMs)+offset});
      const view = {...item,sourceWindowMs:[from,to],sha256:a.sha256,...(a.name?{name:a.name}:{})};
      if (a.fps && a.frames) {
        view.fps=a.fps;
        view.sourceFrames=[Math.floor(from*a.fps/1000),Math.min(a.frames,Math.ceil(to*a.fps/1000))];
      }
      const marks = module.marks(row,a);
      if (marks) {
        view[marks.name]=marks.spans.filter(intersects).map(projectTime);
        priorities.push(...view[marks.name]);
      }
      if (row.timeline?.segments) {
        const cues = row.timeline.segments.map((x,i)=>({...x,index:i})).filter(intersects);
        view.cues = cues.slice(0,32).map(x=>({...projectTime(x),sourceStartMs:x.startMs,sourceEndMs:x.endMs}));
        view.cueCount = cues.length;
        view.partial = cues.length>32;
        Object.assign(view,module.layerFields(row,a));
      }
      const kind = kindOf(module,a), file = ['video','audio','image'].includes(kind) ? await place?.(row,a) : '';
      if (file) view.path=file;
      if (kind==='video') films.push(view);
      visible.push(view);
    }
    const points=events.filter(e=>e.atMs>=start&&e.atMs<end);
    for (const e of points) priorities.push({startMs:Math.max(start,e.atMs-100),endMs:Math.min(end,e.atMs+101)});
    for (const v of films) {
      const offset=v.atMs-v.inMs, [lo,hi]=v.sourceWindowMs;
      const ranges=priorities.map(p=>({startMs:Math.max(lo,p.startMs-offset),endMs:Math.min(hi,p.endMs-offset)})).filter(p=>p.startMs<p.endMs);
      // Read only the visible source slice. Adaptive mode would scan the whole
      // registered file (at most 6000 frames in one 30 s decode) for any slice.
      const span=hi-lo, count=Math.min(8,Math.max(1,Math.ceil(span/250))), step=Math.min(30000,Math.max(250,Math.floor(span/count)));
      v.file_read={as:'image',videoMode:'window',startSeconds:lo/1000,intervalSeconds:step/1000,frameCount:count};
      if (step===30000 && count*step<span) v.windowPartial=true;
      if (ranges.length) v.priorityRanges=ranges.slice(0,8);
      v.priorityPartial=ranges.length>8;
    }
    return {ok:true,schema,unit:'ms',endExclusive:true,durationMs,window:[start,end],tracks:visible,events:points,
      note:'Layer times are editorial. Verify the source hash when reading media. ASR byte ranges describe full chunks. Video reads use source time: narrow a window to a priority range for detail.'};
  }

  // ---- dependencies ----
  async function graph(args, { dir, names, lookup, visible, ctx, readHead, of }) {
    const origin = args.ref ? await resolveRef(lookup,args.ref) : null;
    const focus = origin?.row || await lookup(args.run);
    if (!focus || args.ref && !origin || args.run && args.run!==focus.run) return problem('not_found','Use a visible project receipt.');
    const rows = new Map(), byPath = new Map(), byHash = new Map(), edges=[], tracks=new Map();
    const add = (from,to,kind,ref,extra={})=>{ if(from!==to) edges.push({from,to,kind,ref,...extra}); };
    // Relative paths of two studios can be equal, so a path counts inside its own module only.
    const place = (row,p) => (of(row.profile).id||row.profile)+'|'+p;
    for (const name of names) {
      ctx.signal?.throwIfAborted();
      if (/^[a-f0-9]{32}\.json$/.test(name)) {
        const row = await lookup(name.slice(0,32));
        if (!row) continue;
        rows.set(row.run,row);
        for (const a of row.invalidated||row.artifacts||[]) {
          if (!a.sha256) continue;
          if (a.path) {
            const key=place(row,a.path), previous=byPath.get(key)?.row;
            // A recovery of the main files alone can share a path with an invalidated
            // full delivery. Prefer the requested ref, then a complete receipt.
            if (!previous || row.run===focus.run || previous.run!==focus.run &&
                (!delivered(previous) && delivered(row) || previous.scope && delivered(row) && !row.scope)) byPath.set(key,{row,a});
          }
          if (of(row.profile).input) {
            if (!byHash.has(a.sha256)) byHash.set(a.sha256,[]);
            byHash.get(a.sha256).push({row,a});
          }
        }
      } else {
        const m=/^track-([a-f0-9]{64})-(\d{1,9})\.json$/.exec(name);
        if (m) {
          if (!tracks.has(m[1])) tracks.set(m[1],[]);
          tracks.get(m[1]).push(Number(m[2]));
        }
      }
    }
    for (const row of rows.values()) {
      const module=of(row.profile);
      for (const src of row.sources||[]) {
        const digest=row.sourceHashes?.[src]||src;
        const entry=byPath.get(place(row,src));
        if (entry && entry.a.sha256===digest) {
          const spans = module.influence(row)?.filter(r=>r.source===src);
          add(entry.row.run,row.run,'input',entry.a.ref,spans?.length?{spans}:{});
        }
        for (const match of byHash.get(digest)||[]) {
          if (!module.listens || match.a.type==='audio') add(match.row.run,row.run,'matching_content',match.a.ref);
        }
      }
    }
    for (const [hash,revisions] of tracks) {
      // The newest readable revision is the selection in force. A damaged
      // newer head (an interrupted claim, bad JSON) is counted as unreadable
      // and skipped, so its track's edges are never silently dropped.
      let head=null, revision=0;
      for (const r of revisions.sort((a,b)=>b-a)) {
        ctx.signal?.throwIfAborted();
        const row=await readHead('track-'+hash+'-', r);
        if (row===damaged || !row) continue;
        head=row; revision=r; break;
      }
      if (!visible(head) || !rows.has(head.run)) continue;
      const selection='track:'+hash.slice(0,32)+':'+revision;
      const layers=head.layers||[];
      const ids=layers.map(l=>parseRef(l.ref)?.[1]);
      if (layers.some((l,i)=>l.ref && !rows.has(ids[i]))) continue;
      add(head.run,selection,'selected',head.ref);
      for (const [index,l] of layers.entries()) {
        if (!ids[index]) continue;
        add(ids[index],selection,'placed',l.ref,{atMs:l.atMs,inMs:l.inMs,outMs:l.outMs});
        for (const p of l.dependsOn||[]) if (ids[p]) add(ids[p],ids[index],'editorial',layers[p].ref,{selection,targetRef:l.ref});
      }
    }
    const byFrom=new Map(), byTo=new Map();
    for(const e of edges) {
      if(!byFrom.has(e.from)) byFrom.set(e.from,[]);
      if(!byTo.has(e.to)) byTo.set(e.to,[]);
      byFrom.get(e.from).push(e); byTo.get(e.to).push(e);
    }
    const source=(row,p)=>byPath.get(place(row,p));
    if (args.action==='plan_snapshot') return {ok:true,rows,byFrom,byTo};
    const interval=args.startFrame!==undefined || args.endFrame!==undefined;
    if (interval && (!origin?.a?.fps || !bounded(args.startFrame,origin.a.frames) || !bounded(args.endFrame,origin.a.frames) ||
        args.endFrame<=args.startFrame)) return problem('range','Supply a framed source ref and a valid half-open edit.');
    const linked=new Set(), skipped=new Set(), repairs=new Set();
    const reusable=row=>!!row && of(row.profile).reusable(row);
    // An unchanged interval says nothing about the downstream delivery.
    // Keep broken edges for diagnosis, never offer those jobs for reuse.
    function walk(down) {
      const seen=new Set([focus.run]), queue=[focus.run];
      for (let i=0;i<queue.length;i++) {
        const run=queue[i];
        for (const e of (down?byFrom:byTo).get(run)||[]) {
          const next=down?e.to:e.from;
          if (down && origin && run===focus.run) {
            if (e.ref && e.ref!==origin.a.ref) continue;
            if (interval && e.spans && of(origin.row.profile).untouched(origin.a,e.spans,args.startFrame,args.endFrame)) {
              if (reusable(rows.get(next))) { skipped.add(next); continue; }
              repairs.add(next);
            }
          }
          linked.add(e);
          if (!seen.has(next)) {seen.add(next);queue.push(next);}
        }
      }
      return queue.slice(1);
    }
    const descendants=walk(true), ancestors=args.action==='graph'?walk(false):[];
    const found=new Set([focus.run,...descendants,...ancestors]);
    const nodes=[...found].map(run=>{
      const r=rows.get(run);
      return r?{run,profile:r.profile,operation:r.operation,state:r.awaitingVerification?r.execution_state:r.state,awaitingVerification:r.awaitingVerification,jobId:r.jobId,quality_gate:r.quality_gate,editor:r.editor?.engine}:{run,profile:'selection'};
    });
    if (args.action==='rebuild') {
      const module=of(focus.profile);
      if (!module.rebuild) return problem('replacement','Nothing can be rebuilt from this kind of file. Make the later steps again.');
      return module.rebuild.tasks({args,origin,interval,focus,rows,byFrom,byTo,source,dir,lookup,ctx,of});
    }
    const offset=bounded(args.offset,1e6)?args.offset:0;
    const reuse=[...skipped].filter(x=>!found.has(x));
    const tools=[...new Set([...reuse,...found].map(run=>rows.get(run)).map(row=>row && of(row.profile).statusTool).filter(Boolean))];
    return {ok:true,schema,cached:!nodes.some(n=>n.awaitingVerification),focus:focus.run,nodes:nodes.slice(offset,offset+80),edges:[...linked].slice(offset,offset+80),
      nodeCount:nodes.length,edgeCount:linked.size,offset,partial:Math.max(nodes.length,linked.size,reuse.length,repairs.size)>offset+80,
      downstream:descendants.slice(offset,offset+80),upstream:ancestors.slice(offset,offset+80),reusable:reuse.slice(offset,offset+80),
      needsRepair:[...repairs].slice(offset,offset+80),
      note:'Input edges match recorded SHA-256. Editorial edges are user-declared. Impact is conservative beyond the first edit. Recheck cached reuse candidates '+
        (tools.length?'with '+tools.join(' or ')+' ':'')+'before using them.'};
  }

  // ---- the general shelf ----
  // Main files, newest first. pick(row) gives the module of a receipt that belongs on this shelf, or nothing.
  const shelfRow=(module,row,a)=>({ref:a.ref,sha256:a.sha256,kind:kindOf(module,a),type:a.type,role:a.role,name:a.name,bytes:a.bytes,
    durationMs:a.durationMs??(a.fps && a.frames?Math.ceil(a.frames*1000/a.fps):row.timeline?.durationMs??undefined),fps:a.fps,frames:a.frames,
    run:row.run,jobId:row.jobId,digest:row.digest,operation:row.operation,profile:row.profile,state:row.state,updated:row.updated,
    checks:row.checks,quality_gate:row.quality_gate});
  // The file a card shows: a main file, otherwise the first one with a digest.
  function mainOf(module,row) {
    const all=row.artifacts||[];
    return all.find(a=>module.onShelf(a) && a.sha256) || all.find(a=>a.sha256) || null;
  }
  async function shelf(pick,names,lookup,args,ctx,{work,told,labels}) {
    const wanted=args.action==='compare'?[args.ref,args.otherRef]:null, found=[];
    const words=typeof args.query==='string'?args.query.trim().slice(0,128).toLowerCase().split(/\s+/).filter(Boolean):[];
    for (const name of names) {
      if (!/^[a-f0-9]{32}\.json$/.test(name)) continue;
      ctx.signal?.throwIfAborted();
      const row=await lookup(name.slice(0,32));
      const module=row && pick(row);
      if (!module || !delivered(row) || row.legacy || args.run && args.run!==row.run) continue;
      for (const a of row.artifacts||[]) {
        if (!a.sha256 || !module.onShelf(a) && !wanted?.includes(a.ref)) continue;
        if (!wanted && ctx.recheckProject && Array.isArray(args.pieces) && !args.pieces.slice(0,40).includes(a.ref)) continue;
        const own=work(row,a), text=wanted?'':[row.operation,row.run,row.jobId,a.ref,a.type,a.role,a.name,...HyperLinkNames.findable(own,row,{...a,kind:kindOf(module,a)},ctx.recheckProject && args.titles)].join(' ').toLowerCase();
        if (wanted ? !wanted.includes(a.ref) : !words.every(w=>text.includes(w))) continue;
        // Only the page draws them. A model reads the record of the job.
        found.push({...shelfRow(module,row,a),...(told(row,a)?{work:told(row,a)}:{}),...(wanted && row.timeline?{timeline:row.timeline}:{}),...(ctx.recheckProject?{catalog:labels(row,a),...HyperLinkFindings.about(row,a)}:{})});
      }
    }
    if (wanted) {
      const pair=wanted.map(ref=>found.find(x=>x.ref===ref));
      if (pair.some(x=>!x) || pair[0].ref===pair[1].ref || pair[0].profile!==pair[1].profile) return problem('candidate','Use two different files of one component.');
      return {ok:true,schema,cached:true,candidates:pair};
    }
    const hits=HyperLinkNames.exactly(args.query,found,x=>x.work).sort((x,y)=>y.updated-x.updated||x.run.localeCompare(y.run)||x.ref.localeCompare(y.ref,'en',{numeric:true}));
    const offset=bounded(args.offset,1e6)?args.offset:0, limit=bounded(args.limit,40) && args.limit?args.limit:20;
    return {ok:true,schema,cached:true,items:hits.slice(offset,offset+limit),total:hits.length,offset};
  }
  return Object.freeze({parseRef,resolveRef,ownClock,timeline,graph,shelf,mainOf});
})();
