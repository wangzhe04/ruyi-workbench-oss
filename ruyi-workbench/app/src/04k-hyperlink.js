// Ruyi HyperLink 2.0 uses the backward-compatible v1 receipt format.
// The ledger contains bounded receipts only. No prompts,
// recordings, transcript text, arbitrary paths or model/provider credentials.
Object.assign(RuyiHyperLink, (() => {
  const schema = 'ruyi.hyperlink.v1';
  const server = 'toolbox-kimodo';
  const jobs = new Set(['kimodo_generate', 'kimodo_convert', 'kimodo_review', 'kimodo_score', 'motion_compose', 'motion_editor_import', 'motion_editor_playback', 'motion_analyze', 'motion_audition', 'motion_loop', 'motion_keyframe', 'motion_follow',
    'motion_asset_inspect', 'motion_asset_import', 'motion_asset_ue']);
  // Existing animation: shown only while the connected engine offers the import.
  const assetGuide = "Check kimodo_info for inbox, paths and actual tools. Read motion_guide topics=['engine'] to choose a workflow and topics=['assets'] for animation files. "
    + 'Sample a granted UE sequence with motion_asset_ue. Read any other file with motion_asset_inspect. Then motion_asset_import with its next.arguments, or next.common plus your action and mapping, including expectedSources. '
    + 'Open a missing tool by name first (tool_open, or tool_search in a CLI engine). Edit and export the returned master motion.npz with motion_compose. Check it with motion_analyze and kimodo_review, and read exportReadback. '
    + "Read topics=['delivery'] before writing to a project, which needs separate authorization.";
  // CPU editors that deliver one finished master with their settings.
  const editing = new Set(['motion_compose', 'motion_loop', 'motion_keyframe']);
  const idPattern = /^[a-f0-9]{32}$/;
  const digestPattern = /^[a-f0-9]{64}$/;
  const token = /^[a-z][a-z0-9_.-]{0,47}$/;
  const sha = value => crypto.createHash('sha256').update(value).digest('hex');
  const short = value => sha(value).slice(0, 32);
  const bounded = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const safePath = p => typeof p === 'string' && /^(jobs|motions)\/[0-9a-f]{32}\/(?:[0-9]{2}\/)?[a-zA-Z0-9_-]{1,60}(?:\.[a-zA-Z0-9_-]{1,16}){1,3}$/.test(p);
  const problem = (code, error, extra) => ({ ok: false, code: 'rlink.' + code, error, ...extra });
  // Every native provider turn and subagent runs inside ManagedMcp.runTurn.
  // That binding is not a privacy context and must not switch HyperLink off;
  // privacy mode and an active PrivacyGateway scope still do.
  const enabled = config => process.env.RUYI_HYPERLINK !== '0' && config?.toolbox?.autoDiscover !== false &&
    (!config?.privacyModeV1 || config.privacyModeV1 === 'off') && !PrivacyGateway.active();
  function entryFor(config, ctx) {
    if (ctx?.rlinkMotionDenied) return null;
    if (Array.isArray(ctx?.session?.mcpServers) && !ctx.session.mcpServers.includes(server)) return null;
    return resolveExternalMcpServers(config).find(e => e.id === server && e._toolbox === 'kimodo');
  }
  const motionIdentity = entry => short(mcpEntryFingerprint(entry));
  function scopeFor(profile, config, ctx) {
    if (profile === 'asset') return short('workspace-media-v1');
    if (profile === 'motion') {
      const entry = entryFor(config, ctx);
      return entry && mcpToolAllowed(entry, 'kimodo_status') ? motionIdentity(entry) : '';
    }
    const component = enabledToolboxComponents(config).find(c => profile === 'asr'
      ? c.kind === 'service' && c.id === 'asr-shim'
      : profile === 'reference' && c.id === 'motion-reference' && c.kind === 'worker' && config.allowCommandTools !== false);
    return component ? short(JSON.stringify(component.run)) : '';
  }
  async function project(ctx) {
    const home = ctx?.workingDir || ctx?.session?.cwd;
    if (!home || !path.isAbsolute(home)) throw Error('missing project');
    // realpath already returns the on-disk spelling (8.3, \\?\ and junction
    // forms resolve to it). Case folding would only merge distinct folders of
    // a case-sensitive directory, or names that only Unicode folding equates.
    const real = await fsp.realpath(home);
    const parent = path.join(paths.data, 'hyperlink');
    const dir = path.join(parent, sha(real));
    for (const p of [parent, dir]) {
      if (p === dir) await adoptFolded(parent, dir, real);
      try { await fsp.mkdir(p, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      const st = await fsp.lstat(p);
      if (st.isSymbolicLink() || !st.isDirectory()) throw Error('invalid project');
    }
    return dir;
  }
  // Pre-release builds keyed Windows projects by the lower-cased real path.
  // Adopt such a directory only while this project has none and both folded
  // spellings resolve to this very folder: the path is case-insensitive, so
  // the old key named this workspace alone. Under a case-sensitive folder it
  // may mix two workspaces' histories, so it is left untouched.
  async function adoptFolded(parent, dir, real) {
    if (process.platform !== 'win32' || real.toLowerCase() === real) return;
    try {
      await fsp.lstat(dir);
      return;
    } catch (e) { if (e.code !== 'ENOENT') return; }
    try {
      for (const spelling of [real.toLowerCase(), real.toUpperCase()]) if (await fsp.realpath(spelling) !== real) return;
      const legacy = path.join(parent, sha(real.toLowerCase()));
      const st = await fsp.lstat(legacy);
      if (st.isDirectory() && !st.isSymbolicLink()) await fsp.rename(legacy, dir);
    } catch { /* absent, adopted concurrently or no longer resolvable */ }
  }
  // Settled damage is a miss for that file only, as in DurableJsonStore: one
  // bad receipt never disables the project. Bad JSON within the size limit is
  // copied once to <name>.corrupt (a data-root hygiene leftover). Links,
  // non-files, oversized files and empty revision claims are never copied.
  // Transient I/O errors still propagate.
  const damaged = Object.freeze({ damaged: true });
  async function read(dir, name, known) {
    const file = path.join(dir, name);
    let text;
    let handle;
    try {
      const st=known||await fsp.lstat(file,{bigint:true});
      if (!st.isFile() || st.nlink!==1n || st.size<1n || st.size>131072n) return damaged;
      handle=await fsp.open(file,'r');
      const compare=s=>s.isFile() && s.nlink===1n && s.dev===st.dev && s.ino===st.ino && s.size===st.size &&
        s.mtimeNs===st.mtimeNs && s.ctimeNs===st.ctimeNs;
      if (!compare(await handle.stat({bigint:true}))) return damaged;
      const buf=Buffer.alloc(Number(st.size));
      let pos=0;
      while (pos<buf.length) {
        const count=(await handle.read(buf,pos,buf.length-pos,pos)).bytesRead;
        if (!count) return damaged;
        pos+=count;
      }
      if (!compare(await handle.stat({bigint:true}))) return damaged;
      text=buf.toString('utf8');
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    finally { if (handle) await handle.close(); }
    let value = null;
    try { value = JSON.parse(text); } catch { /* settled damage */ }
    if (value?.schema === schema && idPattern.test(value.run)) return value;
    await fsp.writeFile(file+'.corrupt',text,{flag:'wx',mode:0o600}).catch(()=>{});
    return damaged;
  }
  // Serialize writes in this process. A terminal receipt always wins over a
  // late progress response. A changed content digest invalidates the run.
  const writers = new Map();
  // The reader, index and writer share one byte limit. Write the checked
  // representation verbatim, including on a later integrity refresh.
  async function saveReceipt(file,item) {
    const payload=JSON.stringify(item);
    if (Buffer.byteLength(payload)>131072) throw Error('receipt too large');
    await atomicWriteJson(file,payload);
    HyperLinkIndex.forget(file);
  }
  async function put(dir, item, masterFailure=false) {
    const file = path.join(dir, item.run + '.json');
    return runKeyedChain(writers, file, async () => {
      let old = await read(dir, item.run + '.json');
      if (old === damaged) old = null;
      if (old && (old.identity !== item.identity || old.profile !== item.profile)) throw Error('receipt identity changed');
      // A master-only probe of an editor report or a review has no masters to
      // verify and must not revoke the independent delivery.
      if (masterFailure && (!delivered(old) || !old.artifacts?.some(a=>a.role==='master' && a.type==='motion.clip'))) return old;
      if (old?.state === 'invalid') return old;
      if (delivered(old) && (['invalid','failed','cancelled'].includes(item.state) ||
          delivered(item) && (item.digest !== old.digest || old.state!==item.state ||
            ['operation','sources','sourceHashes','timeline','replaceRange','originDigest','scope'].some(k=>
              old[k]!==undefined && JSON.stringify(old[k])!==JSON.stringify(item[k])) ||
            old.settings && !RuyiMotionEvidence.agrees(old.settings,item.settings)))) {
        item = { ...old, state: 'invalid', invalidated: old.artifacts, artifacts: [], checks: [{ name: 'artifact_integrity', status: 'failed' }] };
      } else if (old && ['done', 'partial', 'failed', 'cancelled'].includes(old.state)) {
        // A plan may only rely on a cached side branch after the engine
        // rehashed it. Never advance the watermark for a late progress packet.
        if (delivered(old) && delivered(item)) {
          const fresh=item.verifiedAt>(old.verifiedAt||0);
          // The digest matches, so this is the same report read by a host that understands all of it.
          const learned=old.settings?.incomplete && item.settings && !item.settings.incomplete;
          if (fresh) old.verifiedAt=item.verifiedAt;
          if (learned) old.settings=item.settings;
          const assessed = item.quality_gate && (!old.quality_gate || old.quality_gate!=='fail' && item.quality_gate==='fail');
          if (assessed) Object.assign(old,{execution_state:item.state,quality_gate:item.quality_gate,conflicts:item.conflicts,warnings:item.warnings});
          if (fresh || learned || assessed) await saveReceipt(file,old);
        }
        return old;
      }
      if (old && old.state === item.state && old.stage === item.stage && old.jobId === item.jobId &&
          old.queue?.lane === item.queue?.lane && old.queue?.ahead === item.queue?.ahead) return old;
      item.created = old?.created || Date.now();
      item.updated = Date.now();
      await saveReceipt(file,item);
      return item;
    });
  }
  // Crash leftovers only: atomicWriteJson stages (<name>.<pid>.<8hex>.tmp) and
  // the hard-link stages of pre-release selection writers (<32hex>.tmp).
  const staging = /^(?:(?:(?:plan-)?[a-f0-9]{32}|track-[a-f0-9]{64}-\d{1,9})\.json\.\d{1,10}\.[a-f0-9]{8}|[a-f0-9]{32})\.tmp$/;
  async function sweep(dir, names) {
    for (const name of names) {
      if (!staging.test(name)) continue;
      try {
        const st = await fsp.lstat(path.join(dir, name));
        if (st.isFile() && Date.now() - st.mtimeMs > 600000) await fsp.unlink(path.join(dir, name));
      } catch { /* in use, already gone or replaced */ }
    }
  }
  function artifact(a, i, run, settings) {
    const row = { ref: 'rlink:' + run + ':' + i, type: typeof a?.type === 'string' && token.test(a.type) ? a.type : 'file',
      role: typeof a?.role === 'string' && token.test(a.role) ? a.role : 'unknown' };
    if (typeof a?.fidelity === 'string' && token.test(a.fidelity)) row.fidelity = a.fidelity;
    if (a?.unit === 'm') row.unit = 'm';
    if (a?.up === 'Y') row.up = 'Y';
    if (a?.representation === 'local_rotation_matrices') row.representation = a.representation;
    if (bounded(a?.candidate,8) && a.candidate) row.candidate = a.candidate;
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
      if (a.repair) row.repair=RuyiMotionEvidence.repair(a.repair,metricsView);
      if (a.timeMap && typeof a.sourceSha256==='string' && digestPattern.test(a.sourceSha256)) {
        row.timeMap=RuyiMotionTiming.report(a.timeMap,settings?.timeMap,a.frames);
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
    if (safePath(a?.path)) row.path = a.path;
    if (digestPattern.test(a?.sha256)) row.sha256 = a.sha256;
    if (typeof a?.skeleton === 'string' && /^[a-zA-Z0-9_.-]{1,48}$/.test(a.skeleton)) row.skeleton = a.skeleton;
    for (const name of ['bytes', 'fps', 'frames', 'joints']) if (bounded(a?.[name], 2 ** 40)) row[name] = a[name];
    return row;
  }
  function compact(link, run, identity) {
    const artifacts = (Array.isArray(link.artifacts) ? link.artifacts : []).slice(0, 128).map((a,i) => artifact(a, i, run,link.settings));
    const checks = (Array.isArray(link.checks) ? link.checks : []).slice(0, 24)
      .filter(c => typeof c?.name === 'string' && token.test(c.name) && typeof c.status === 'string' && token.test(c.status))
      .map(c => ({ name: c.name, status: c.status }));
    const item = { schema, run, identity, profile: link.profile, state: 'done', artifacts, checks,
      digest: sha(JSON.stringify(artifacts)) };
    if (Array.isArray(link.sources)) item.sources = link.sources.slice(0, 128)
      .map(s => safePath(s) ? s : digestPattern.test(s?.sha256) ? s.sha256 : null).filter(Boolean);
    if (link.profile==='asset' && link.timeline) item.timeline=link.timeline;
    if (link.profile==='reference' && link.facingEvidence) {
      item.facingEvidence=RuyiMotionEvidence.facing(link.facingEvidence,
        artifacts.find(a=>a.type==='video')?.frames,link.facingEvidence.correctionFrames);
    }
    if (link.profile === 'asr' && link.timeline) {
      item.legacy = link.origin === 'legacy';
      item.durationSource = link.durationSource === 'pcm' ? 'pcm' : 'component';
      item.origin = ['component','legacy'].includes(link.origin) ? link.origin : 'invalid';
      if (typeof link.resolvedModel === 'string' && /^qwen3-asr-\d{1,3}(?:\.\d{1,3})?b$/.test(link.resolvedModel)) item.resolvedModel = link.resolvedModel;
      const t = link.timeline;
      item.timeline = { unit: 'ms', precision: t.precision === 'chunk' ? 'chunk' : 'unavailable',
        durationMs: bounded(t.durationMs, 86400000) ? t.durationMs : null, count: Array.isArray(t.segments) ? t.segments.length : 0 };
      item.timeline.segments = (Array.isArray(t.segments) ? t.segments : []).slice(0, 128)
        .filter(s => bounded(s?.startMs, 86400000) && bounded(s?.endMs, 86400000) && s.startMs < s.endMs)
        .map(s => ({ startMs: s.startMs, endMs: s.endMs, ...(bounded(s.startByte, 1e8) && bounded(s.endByte, 1e8)
          ? { startByte: s.startByte, endByte: s.endByte } : {}) }));
    }
    if (link.profile==='motion' && link.sourceHashes) {
      // Retain hashes of inbox inputs without storing their filenames.
      const inputs=Object.entries(link.sourceHashes).filter(([key,val])=>!safePath(key) && digestPattern.test(val)).map(([,val])=>val);
      item.sources=[...new Set([...(item.sources||[]),...inputs])].slice(0,128);
    }
    if (link.profile === 'motion' && Array.isArray(link.timeline?.ranges)) {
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
    // A negative result is valid diagnostic evidence. Keep the measured
    // issue, never turn a failed constraint into a positive delivery check.
    if (checks.some(c => c.status === 'invalid' || c.status==='failed' &&
        !(['scene_constraints','space_constraints','biomechanics_limits'].includes(c.name) &&
          ['motion_analyze','motion_loop','motion_compose'].includes(link.operation)) &&
        !(c.name==='audition_constraints' && link.operation==='motion_audition') &&
        !(c.name==='time_map_guard' && link.operation==='motion_compose') &&
        !(link.operation==='motion_analyze' && c.name==='analysis_limits') &&
        !(editing.has(link.operation) && c.name==='effector_targets') &&
        !(link.operation==='motion_keyframe' && ['limb_reach','body_clearance'].includes(c.name)))) item.state = 'invalid';
    return item;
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
    for (const check of row.checks || []) {
      if (check.status==='failed') conflicts.push({kind:check.name});
      else if (['inconclusive','not_verified'].includes(check.status)) warnings.push({kind:check.name});
    }
    if (keys?.passed===false) conflicts.push({kind:'keyframe_targets'});
    const failed = conflicts.length || row.quality?.passed===false || row.audition?.status==='failed';
    const evaluated = keys?.passed===true || row.quality?.passed===true || row.audition?.status==='passed';
    const gate = failed ? 'fail' : row.state==='done' && evaluated &&
      !row.checks?.some(c=>c.status==='inconclusive') ? 'pass' : 'not_evaluated';
    return { execution_state:row.state, quality_gate:gate, conflicts:conflicts.slice(0,32), warnings:warnings.slice(0,24) };
  }
  function outcome(answer,row) {
    if (!row || row.profile!=='motion') return answer;
    const fields = row.quality_gate ? {execution_state:row.state,quality_gate:row.quality_gate,
      conflicts:row.conflicts||[],warnings:row.warnings||[]} : verdict(row);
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
    if (answer.reasons?.includes('insufficient_budget') && answer.reasons.includes('review_required'))
      result.nextActions=[...(result.nextActions||[]),'Review budget exhausted. Preview existing files locally or ask before increasing budget.reviews. Do not regenerate.'];
    return result;
  }
  function view({ identity, invalidated, ...row }) { return row; }
  async function capture(link, ctx, config) {
    if (!enabled(config) || link?.schema !== schema) return undefined;
    try {
      const identity = scopeFor(link.profile, config, ctx);
      if (!identity || config.workDataEncryptionV1) return { ...link, recorded: false };
      const run = short(JSON.stringify([identity, link]));
      const item = await put(await project(ctx), compact(link, run, identity));
      return { ...link, run, digest: item.digest, artifacts: item.artifacts, state: item.state };
    } catch { return { ...link, recorded: false }; }
  }
  async function reference(files, summary, ctx, config) {
    const artifacts = Object.entries(files).map(([name, data]) => ({
      type: ({ 'motion.json': 'motion.proxy', 'review.mp4': 'video', 'animation.blend': 'blender', 'report.json': 'report' })[name],
      role: name === 'review.mp4' ? 'preview' : name === 'report.json' ? 'metadata' : 'proxy',
      sha256: sha(data), bytes: data.length, frames: summary.frameCount, fps: summary.fps, joints: 15
    }));
    const facing=summary.source==='video'?RuyiMotionEvidence.facing(summary.facingEvidence,summary.frameCount,summary.sideCorrections):null;
    return capture({ schema, profile: 'reference', artifacts, checks: [{ name: 'worker_format', status: 'passed' }],
      ...(facing?{facingEvidence:facing}:{}) }, ctx, config);
  }
  const shortBatch = row=>row.quality?.mode==='per_candidate' && row.quality.passed===false &&
    row.quality.acceptedCount>0 && row.quality.acceptedCount<row.quality.targetAccepted;
  const delivered = row => row?.state==='done' || row?.state==='partial' && row?.operation==='kimodo_generate' &&
    (shortBatch(row) || row.reviewUnavailable?.reason==='preview_failed');
  function manifestFor(status) {
    const link = status.rlink;
    const files = status.files;
    if (!Array.isArray(files) || files.length > 128 || new Set(files).size !== files.length ||
        !files.every(p => safePath(p) && p.split('/')[1] === status.id)) return null;
    if (link === undefined) {
      // v1.1.0 names are useful for navigation, never for a verified edit.
      return { profile: 'motion', artifacts: files.map(p => ({
        path: p, type: p.endsWith('/motion.npz') ? 'motion.clip' : p.endsWith('/motion.json') ? 'motion.proxy' : 'file',
        role: p.endsWith('/motion.json') ? 'proxy' : 'unknown'
      })), checks: [{ name: 'artifact_integrity', status: 'not_verified' }], legacy: true };
    }
    if (link?.schema !== schema || link.profile !== 'motion' || !Array.isArray(link.artifacts) ||
        (!files.length && link.operation !== 'kimodo_score') ||
        link.artifacts.length !== files.length || !Array.isArray(link.checks) || link.checks.length > 24 ||
        !link.checks.every(c => typeof c?.name === 'string' && token.test(c.name) && typeof c.status === 'string' && token.test(c.status)) ||
        (files.length && !link.checks.some(c => c.name === 'artifact_integrity' && c.status === 'passed')) ||
        !link.artifacts.every((a, i) => a?.path === files[i] && bounded(a.bytes, 2 ** 40) && a.bytes > 0 &&
          typeof a.sha256 === 'string' && digestPattern.test(a.sha256) && typeof a.type === 'string' && typeof a.role === 'string' && token.test(a.type) && token.test(a.role))) return null;
    return link;
  }
  function wait(ms, signal) {
    return new Promise(resolve => {
      const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve(); };
      const timer = setTimeout(finish, ms);
      signal?.addEventListener('abort', finish, { once: true });
      if (signal?.aborted) finish();
    });
  }
  // The shim and reference worker each accept one request. The studio accepts
  // one submission at a time; it owns the job after the acknowledgement. Its
  // worker lock and ruyi.compute tickets, not a polling caller, guard the GPU.
  const activeCalls = new Map(), pendingGpu = new Map(), connections = new WeakMap();
  // Sessions share one connection. A submission of another session is accepted
  // within a moment, so wait for it here instead of sending the model away.
  // 0 means no wait.
  const admissionSetting = String(process.env.WCW_RLINK_ADMISSION_MS ?? '').trim();
  const admissionMs = admissionSetting && Number(admissionSetting) >= 0 && Number.isFinite(Number(admissionSetting)) ? Number(admissionSetting) : 20000;
  const slotWaiters = new Set();
  function computeSnapshot(value) {
    if (value?.schema !== 'ruyi.compute.v1' || !bounded(value.waiting, 63)) return null;
    if (value.state === 'idle' ? value.owner != null || value.waiting :
        value.state !== 'busy' || !['asr','motion','editor'].includes(value.owner)) return null;
    return { owner: value.owner || null, waiting: value.waiting, at: Date.now() };
  }
  function admit(kind, ctx, gpu = false, snapshot = null) {
    const snapshotFresh = snapshot && bounded(Date.now() - snapshot.at, 5000);
    const busy = (resource, owner, queueAhead = 0) => ({
      busy: { ok: false, code: 'resource_busy', executed: false, retryable: true, resourceTypes: [resource],
        holder: owner ? { group: owner.group, heldMs: Math.max(0, Date.now() - owner.start) } : null,
        queueAhead, retryAfterMs: 2000, error: 'Local compute is busy. Nothing was submitted.',
        hint: 'Do other work before retrying. Have the submitting session check accepted jobs by ID with kimodo_status. Use kimodo_info to refresh device availability.' }
    });
    if (activeCalls.has(kind)) return busy(kind, activeCalls.get(kind));
    if (gpu) {
      // v1 has 64 tickets including the owner. Each component must independently
      // demonstrate the shared arbiter. Without that evidence even a detached
      // legacy job counts against the single local device until a terminal status.
      if (snapshotFresh && snapshot.waiting === 63)
        return busy('toolbox-gpu', {group:snapshot.owner,start:snapshot.at},64);
      for (const owner of [...activeCalls.values(), ...pendingGpu.values()]) {
        // A live connection retains the v1 capability, never an old queue depth.
        if (owner.gpu && !(owner.guarded && snapshot)) return busy('toolbox-gpu', owner);
      }
      if (pendingGpu.size >= 64) return busy('toolbox-gpu', pendingGpu.values().next().value, pendingGpu.size);
    }
    const actor = ctx?.session?.id || ctx?.sessionId;
    const owner = { group: actor ? kind + ':' + short(String(actor)).slice(0, 10) : kind,
      start: Date.now(), gpu, guarded: !!snapshot };
    activeCalls.set(kind, owner);
    return { owner, release: () => {
      if (activeCalls.get(kind) !== owner) return;
      activeCalls.delete(kind);
      for (const wake of [...slotWaiters]) wake();
    } };
  }
  // Waiters try again in the order in which they came.
  async function admitSubmission(ctx, gpu, connection, signal) {
    const until = Date.now() + admissionMs;
    for (let waited = false; ; waited = true) {
      signal?.throwIfAborted();
      const slot = admit('motion-submit', ctx, gpu, connection.snapshot), left = until - Date.now();
      if (!slot.busy || !activeCalls.has('motion-submit') || left <= 0) return { ...slot, waited };
      await new Promise(resolve => {
        const wake = () => { clearTimeout(timer); slotWaiters.delete(wake); signal?.removeEventListener('abort', wake); resolve(); };
        const timer = setTimeout(wake, left);
        slotWaiters.add(wake);
        signal?.addEventListener('abort', wake, { once: true });
        if (signal?.aborted) wake();
      });
    }
  }
  function queueView(result) {
    const match = typeof result.stage === 'string' && /^queued for GPU \((\d{1,2}) ahead\)$/.exec(result.stage);
    if (match && bounded(Number(match[1]), 63)) return { lane: 'gpu', ahead: Number(match[1]) };
    if (result.stage === 'queued') return { lane: 'studio',
      ...(bounded(result.queuePosition, 64) && result.queuePosition > 0 ? { ahead: result.queuePosition - 1 } : {}) };
  }
  // A Motion Engine RPC never carries the turn's abort signal: an aborted MCP
  // call ends the engine's whole process tree (McpClient.callTool) and with it
  // the running GPU jobs of every session. A steer or stop only stops waiting
  // for the answer. The call still completes in the engine, where it is checked
  // or resumed by ID. Cancellation stays explicit (kimodo_cancel).
  const INTERRUPTED = Symbol('interrupted');
  function answer(sent, signal) {
    if (!signal) return sent;
    return new Promise((resolve, reject) => {
      const stop = () => resolve(INTERRUPTED);
      signal.addEventListener('abort', stop, { once: true });
      sent.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
      if (signal.aborted) stop();
    });
  }
  // The original, permission-checked bridge owns every submission. The host can
  // only query that exact job on the same connection, never resubmit or cancel.
  // Local status is advisory only. It can retire a spinner but cannot create
  // a verified master or publish a selection. Only kimodo_status can do that.
  async function studioJson(root,parts) {
    try {
      let dir=await fsp.realpath(root);
      for (const part of parts.slice(0,-1)) {
        dir=path.join(dir,part);
        const st=await fsp.lstat(dir);
        if (!st.isDirectory() || st.isSymbolicLink()) return;
      }
      const file=path.join(dir,parts.at(-1)), before=await fsp.lstat(file);
      if (!before.isFile() || before.nlink!==1 || before.size>4*1024*1024 || before.size<2) return;
      const handle=await fsp.open(file,'r');
      try {
        const after=await handle.stat();
        if (before.dev!==after.dev || before.ino!==after.ino || before.size!==after.size) return;
        const data=Buffer.alloc(after.size);
        if ((await handle.read(data,0,data.length,0)).bytesRead!==data.length) return;
        return JSON.parse(data.toString('utf8').replace(/^\uFEFF/,''));
      } finally { await handle.close(); }
    } catch { return undefined; }
  }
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
  async function localTerminal(entry,row) {
    if (!entry?.cwd || !idPattern.test(row?.jobId) || !['submitting','running','cancelling'].includes(row.state)) return;
    const status=await studioJson(path.join(entry.cwd,'studio'),['jobs',row.jobId,'status.json']);
    if (status?.id===row.jobId && ['failed','cancelled','done','partial'].includes(status.state)) return status.state;
  }
  async function studioReport(args,ctx,config) {
    const entry=entryFor(config,ctx);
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
          const g=await studioJson(entry.cwd,['editor-projects',name]);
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
      const status=await studioJson(root,['jobs',id,'status.json']);
      if (status?.id!==id || !['done','partial'].includes(status.state)) continue;
      const link=manifestFor(status);
      if (!link) continue;
      const gate=verdict({...link,state:status.state},status.result);
      for (const a of link.artifacts) {
        if (a.type!=='motion.clip' || !a.path.endsWith('/motion.npz')) continue;
        if (link.legacy) a.sha256=await legacyDigest(root,a.path,budget);
        if ((!link.legacy && a.role!=='master') || !digestPattern.test(a.sha256)) continue;
        info.items.push({id,path:a.path,sha256:a.sha256,legacy:!!link.legacy,operation:jobs.has(link.operation)?link.operation:undefined,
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
    const out={ok:true,engine:data.engine,version:data.version,default:data.default,referenceWorker,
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
  async function call(client, bridge, input, ctx) {
    const name = bridge.toolName;
    const signal = ctx?.signal;
    if (bridge.serverId !== server || !client.toolboxKimodo) return client.callTool(name, input, undefined, { signal });
    const entry = entryFor(ctx.config, ctx);
    if (!entry || !mcpToolAllowed(entry, name)) return problem('disabled', 'Toolbox component or tool disabled.');
    const { rlinkWait, rlinkBrief, ...requested } = input || {};
    let args=requested,managed;
    const identity = motionIdentity(entry);
    if (!connections.has(client)) connections.set(client, { snapshot:null });
    const connection = connections.get(client);
    const scope = ctx?.session?.id && short(JSON.stringify([identity,ctx.session.id,ctx.workingDir || ctx.session.cwd]));
    let refused, recheckJob;
    const rpc = async (tool, value, prepare) => {
      signal?.throwIfAborted();
      const options = client.tools.find(t => t.name === tool)?.inputSchema?.properties;
      const cpuOnly = value?.device === 'cpu' && Array.isArray(options?.device?.enum) && options.device.enum.includes('cpu');
      const gpu = (tool === 'kimodo_generate' || tool === 'kimodo_score') && !cpuOnly;
      let slot = jobs.has(tool) ? await admitSubmission(ctx, gpu, connection, signal) : null;
      if (gpu && slot?.busy && recheckJob && ctx.canPoll() && !activeCalls.has('motion-submit')) {
        const stale = [...pendingGpu.values()].find(owner => owner.connection === connection &&
          owner.scope && owner.scope === scope && !owner.polls && (!owner.guarded || pendingGpu.size >= 64));
        if (stale) {
          refused = await recheckJob(stale.id);
          if (refused) return refused;
          slot = admit('motion-submit', ctx, gpu, connection.snapshot);
        }
      }
      if (slot?.busy) { refused = slot.busy; return refused; }
      if (gpu) Object.assign(slot.owner,{connection,scope});
      if (gpu && options?.idempotencyKey && options.expectedSources &&
          typeof value.idempotencyKey === 'string' && idPattern.test(value.idempotencyKey)) {
        slot.owner.anticipated = identity + '/' + short(schema + '/motion/' + value.idempotencyKey);
      }
      // Do not write a 'submitting' receipt for work refused at admission.
      try {
        // The grant was checked before the wait. It may be gone by now.
        if (slot?.waited && !await authorize(false)) {
          slot.release();
          refused = problem('changed', 'Permission or connection changed while waiting. Nothing was sent.');
          return refused;
        }
        if (prepare) {
          const failure=await prepare();
          if (failure) { slot?.release(); refused=failure; return refused; }
        }
        signal?.throwIfAborted();
      } catch (error) { slot?.release(); throw error; }
      const dispatch = async () => {
        const tracking = tool === 'kimodo_status' && pendingGpu.get(identity + '/' + value.id);
        if (tracking) tracking.polls = (tracking.polls || 0) + 1;
        try {
          const result = await client.callTool(tool, value);
          if (tool === 'kimodo_info') {
            connection.snapshot = result?.ok ? computeSnapshot(result.compute) : null;
            // A job can predate our first authorized capability query.
            for (const owner of [...activeCalls.values(), ...pendingGpu.values()]) {
              if (owner.connection === connection) owner.guarded = !!connection.snapshot;
            }
          }
          if (result?.ok && typeof result.id === 'string' && idPattern.test(result.id)) {
            const key = identity + '/' + result.id;
            if (gpu && ['running','cancelling'].includes(result.state) && slot.owner.terminal !== key) {
              slot.owner.id = result.id;
              pendingGpu.set(key, slot.owner);
            }
            if ((tool === 'kimodo_status' || tool === 'kimodo_cancel') && value.id === result.id &&
                ['done','partial','failed','cancelled'].includes(result.state)) {
              pendingGpu.delete(key);
              // An interrupted modern submit can be resumed by its deterministic
              // ID before the original RPC returns a stale 'running' answer.
              const current = activeCalls.get('motion-submit');
              if (current?.anticipated === key) current.terminal = key;
            }
          }
          return result;
        } finally {
          if (tracking) tracking.polls--;
          slot?.release();
        }
      };
      return answer(dispatch(), signal);
    };
    const stopped = (id, extra) => problem('interrupted', 'Stopped waiting for the Motion Engine. Nothing was cancelled and the call may still '
      + 'complete in the engine. ' + (id ? 'Check job ' + id + ' with kimodo_status before repeating anything.' : 'Check its jobs before repeating the call.'),
      { ...(id ? { id } : {}), ...extra });
    const direct = async value => { const result = await rpc(name, value); return result === INTERRUPTED ? stopped(typeof value?.id === 'string' && idPattern.test(value.id) ? value.id : '') : result; };
    if (rlinkBrief!==undefined && (!enabled(ctx.config) || !ctx.session || ctx.restricted ||
        !['motion_audition','kimodo_generate','motion_compose','kimodo_review','kimodo_status'].includes(name)))
      return problem('brief','Controlled work needs the original visible project, session and tool.');
    if (name==='kimodo_info') {
      const {sections=['identity','compute'],offset=0,schemaTool,...native}=requested;
      if (schemaTool!==undefined) {
        const tool=client.tools.find(t=>t.name===schemaTool);
        if (!tool || !mcpToolAllowed(entry,schemaTool)) return problem('disabled','Unknown or unavailable Motion tool.');
        return {ok:true,name:tool.name,description:tool.description,inputSchema:tool.inputSchema};
      }
      if (!Array.isArray(sections) || !sections.every(x=>['identity','compute','models','inbox','recent','workflow','capabilities','all'].includes(x)) ||
          !bounded(offset,1000000)) return problem('arguments','Use named sections and a nonnegative offset.');
      return infoView(await direct(native),sections,offset,ctx.config,entry);
    }
    if (name==='motion_editor_inspect') {
      const result=await direct(input);
      if (result?.ok===false) {
        const grants=input?.project && await direct({});
        return {...result,...(grants?.ok?{availableProjects:grants.projects}:{}),nextActions:['Call motion_editor_inspect without project to list local grants.',
        'Check the project alias, editor and version in Motion Studio. A local grant is required before writing.']};
      }
      return result;
    }
    if (!jobs.has(name) && !['kimodo_status', 'kimodo_cancel'].includes(name)) return direct(input);
    if (!enabled(ctx.config) || !ctx.session || ctx.restricted) return direct(args);
    const active = config => {
      const now = entryFor(config, ctx);
      return enabled(config) && now && motionIdentity(now) === identity && mcpClients.get(server) === client &&
        !client.dead && mcpClientFingerprints.get(server) === mcpEntryFingerprint(now);
    };
    if (!active(ctx.config) || !mcpToolAllowed(entry, name)) return problem('changed', 'Toolbox component changed. Refresh tools.');
    if (rlinkWait !== undefined && !bounded(rlinkWait, 300)) return problem('invalid_wait', 'Use 0–300 seconds.');
    const budget = rlinkWait ?? (jobs.has(name) ? 120 : 0);
    const properties = client.tools.find(t => t.name === name)?.inputSchema?.properties;
    const modern = jobs.has(name) && properties?.idempotencyKey && properties.expectedSources;
    let dir;
    try { if (!ctx.config.workDataEncryptionV1) dir = await project(ctx); } catch { /* the actual engine is still usable */ }
    if (rlinkBrief!==undefined) {
      if (!dir || !ctx.canPoll?.(ctx.config) || !mcpToolAllowed(entry,'kimodo_status') || !mcpToolAllowed(client,'kimodo_status') ||
          !client.tools.some(t=>t.name==='motion_audition') || name!=='kimodo_status' && !modern)
        return problem('brief','Use an accessible Motion 2 session with protected submissions and status access.');
      try {
        managed=await RuyiMotionBrief.create({dir,ctx,schema,identity,read,damaged,sha,short,qualityLimits,
          resolveRef,delivered,problem,tools:client.tools,auditionFields:client.tools.find(t=>t.name==='motion_audition')?.inputSchema?.properties})
          .submission(name,args,rlinkBrief);
      } catch { return problem('brief','Brief evidence unavailable. No work submitted.'); }
      if (!managed.ok) return managed;
      args=managed.expanded;
    }
    if (modern && args.idempotencyKey === undefined) args.idempotencyKey = crypto.randomBytes(16).toString('hex');
    const anticipated = modern && typeof args.idempotencyKey === 'string' && idPattern.test(args.idempotencyKey)
      ? short(schema + '/motion/' + args.idempotencyKey) : jobs.has(name) ? null : args.id;
    const mastersOnly=name==='kimodo_status' && args.scope==='masters';
    const runFor = id => short(identity + '/' + id + (mastersOnly?'/masters':''));
    const save = async row => {
      if (!dir) return { ...row, recorded: false };
      try { return await put(dir, row); } catch { return { ...row, recorded: false }; }
    };
    const base = id => ({ schema, identity, profile: 'motion', run: runFor(id), jobId: id });
    // The configuration may change during a long model operation. Recheck
    // both the tool grant and the identity at every result boundary.
    let replaced = false;
    const authorize = async polling => {
      let denied;
      replaced = false;
      try { if (ctx.recheck) await ctx.recheck(); } catch (error) { denied = { error }; }
      const current = await readConfig();
      // Before any receipt of a refusal, too.
      if (current.workDataEncryptionV1) dir = null;
      if (denied) throw denied.error;
      if (active(current) && (!managed || dir && ctx.canPoll(current)) && (!polling || ctx.canPoll(current))) return true;
      const now = entryFor(current, ctx);
      replaced = enabled(current) && !!now && motionIdentity(now) === identity && mcpToolAllowed(now, 'kimodo_status') &&
        !!ctx.canPoll?.(current) && (client.dead || mcpClients.get(server) !== client);
      return false;
    };
    // The engine may have been restarted while several sessions waited. The job is their own and can go on, so name it.
    // Not when access was taken away: then the caller may not ask for it either.
    const revoked = () => replaced && typeof anticipated === 'string' && idPattern.test(anticipated)
      ? problem('changed', 'The engine connection was replaced while waiting. The job may still run. Check job ' + anticipated + ' with kimodo_status before repeating anything.', { id: anticipated })
      : problem('changed', 'Permission or connection changed. The operation may have run. Do not retry blindly.');
    // Reconcile at most one older submission from this exact session, project
    // and connection. Never probe for voice, restricted callers or another
    // session; never expose the old result or submit on a revoked grant.
    if (ctx.canPoll && client.tools.some(t => t.name === 'kimodo_status') &&
        mcpToolAllowed(client,'kimodo_status') && mcpToolAllowed(entry,'kimodo_status')) {
      recheckJob = async id => {
        if (!await authorize(true)) return problem('changed','Status access changed. Nothing was sent.');
        try { await rpc('kimodo_status',{id,wait:0}); } catch { /* retain the busy reservation */ }
        signal?.throwIfAborted();
        if (!await authorize(false)) return problem('changed','Permission changed. Nothing was submitted.');
      };
    }
    // Final pre-submit checks run before the write-ahead receipt, so a refused
    // or interrupted call never leaves a 'submitting' job that was not sent.
    signal?.throwIfAborted();
    if (!await authorize(false)) return problem('changed', 'Permission or connection changed before submission. Nothing was sent.');
    signal?.throwIfAborted();
    let result = await rpc(name, args, modern && anticipated ? async () => {
      if (managed) {
        const failed=await managed.reserve();
        if (failed) return failed;
        // The step is already paid for. Say that it never ran, or the brief would look for its job forever.
        let allowed=false;
        try { allowed=await authorize(false); }
        finally { if (!allowed) await save({ ...base(anticipated), state: 'not_submitted' }); }
        if (!allowed) return problem('changed','Access changed. Nothing was sent. This step of the brief is used up. Start a new brief.');
      }
      const opening=await save({ ...base(anticipated), state: 'submitting' });
      if (managed && (opening.recorded===false || opening.state!=='submitting'))
        return problem('brief','Cannot establish a fresh durable motion job. No work submitted.');
      // An interrupt while the receipt was written means nothing is sent:
      // record that this submission never reached the engine.
      if (signal?.aborted) {
        await save({ ...base(anticipated), state: 'not_submitted' });
        signal.throwIfAborted();
      }
    } : undefined);
    if (refused) return refused;
    if (result === INTERRUPTED) {
      // The request was sent, so a job may exist. Hand back its ID (modern
      // submissions know it in advance) for a resume, never a resubmission.
      const id = typeof anticipated === 'string' && idPattern.test(anticipated) ? anticipated : '';
      if (!id || name === 'kimodo_cancel') return stopped(id);
      return stopped(id, { pending: true, rlink: { schema, profile: 'motion', run: runFor(id), jobId: id,
        ...(jobs.has(name) ? { state: 'submitting' } : {}), reason: 'interrupted', resume: { tool: 'kimodo_status', id, rlinkWait: 120 } } });
    }
    // The engine checked the request and created no job. There is nothing to look up, whatever happened to the grant.
    const declined = jobs.has(name) && result?.ok === false && result.code === 'motion.refused' && result.executed === false && anticipated;
    let allowed = false;
    try { allowed = await authorize(false); }
    finally { if (declined) await save({ ...base(anticipated), state: 'not_submitted' }); }
    if (!allowed) return declined ? problem('changed', 'Permission or connection changed. Nothing was submitted.') : revoked();
    if (!result?.ok || !idPattern.test(result.id) || typeof result.id !== 'string' ||
        (anticipated && result.id !== anticipated)) {
      if (declined) {
        return { ...result, hint: managed ? 'Nothing was submitted. This step of the brief is used up. Start a new brief, or leave out rlinkBrief.'
          : 'Nothing was submitted. Correct the request and send it again.' };
      }
      if (jobs.has(name)) {
        const run = anticipated ? runFor(anticipated) : crypto.randomBytes(16).toString('hex');
        const row = await save({ schema, identity, profile: 'motion', run, state: 'unknown', ...(anticipated ? { jobId: anticipated } : {}) });
        return { ...result, ok: false, rlink: view(row), hint: 'Check the job before retrying. No automatic resubmission.' };
      }
      return result?.ok ? problem('invalid_response', 'Wrong job identity.') : result;
    }
    const id = result.id;
    const waitingSince = Date.now(), stop = waitingSince + budget * 1000;
    let lastStage, lastQueue, polled = false;
    let reason = 'wait_budget';
    while (result.state === 'running' || result.state === 'cancelling') {
      const stage = typeof result.stage === 'string' &&
        /^(queued|loading|reading key poses|solving bodies, hands and contacts|text encoding and diffusion|exporting|Blender|reading clip \d{1,2}|rebuilding joint and contact tracks|preparing UE animation|baking full skeleton in Blender|finalizing|publishing)$/.test(result.stage)
          ? result.stage : result.state;
      const queue = queueView(result);
      if (stage !== lastStage || queue?.ahead !== lastQueue?.ahead || queue?.lane !== lastQueue?.lane) {
        await save({ ...base(id), state: result.state, stage, ...(queue ? {queue} : {}) });
        lastStage = stage;
        lastQueue = queue;
      }
      // A plain 'queued' is also the normal acceptance response on an idle
      // studio. Only yield the implicit wait when there is actual work ahead.
      if (rlinkWait === undefined && jobs.has(name) && queue?.ahead > 0) { reason = 'queued'; break; }
      if (!budget || Date.now() >= stop || name === 'kimodo_cancel') break;
      if (signal?.aborted) { reason = 'interrupted'; break; }
      if (!client.tools.some(t => t.name === 'kimodo_status') || !mcpToolAllowed(client, 'kimodo_status') ||
          !ctx.canPoll || !ctx.canPoll()) { reason = 'status_unavailable'; break; }
      try {
        const config = await readConfig();
        if (!active(config) || !mcpToolAllowed(entry, 'kimodo_status') || !ctx.canPoll(config)) { reason = 'access_changed'; break; }
        if (ctx.recheck) await ctx.recheck();
        if (signal?.aborted) { reason = 'interrupted'; break; }
        if (!active(config) || !ctx.canPoll(config)) { reason = 'access_changed'; break; }
        // Stop waiting without turning a UI interrupt into a kill of the
        // engine process tree. Wait here, never in the engine: it answers one
        // call after the other, and other sessions use the same connection.
        const next = await rpc('kimodo_status', { id, wait: 0, ...(mastersOnly?{scope:'masters'}:{}) });
        polled = true;
        if (next === INTERRUPTED || signal?.aborted) { reason = 'interrupted'; break; }
        if (!await authorize(true)) return revoked();
        if (!next?.ok || next.id !== id) { reason = 'status_unavailable'; break; }
        result = next;
      } catch { reason = 'status_unavailable'; break; }
      if (result.state === 'running' || result.state === 'cancelling') {
        const pause = Math.min(2000, 500 + (Date.now() - waitingSince) / 20);
        await wait(Math.min(pause, Math.max(0, stop-Date.now())), signal);
      }
    }
    if (!await authorize(polled)) return revoked();
    const done = result.state === 'done' || result.state==='partial';
    const link = done && manifestFor(result);
    if (done && (mastersOnly!==!!result.scope || mastersOnly!==!!link?.scope || mastersOnly &&
        (result.scope!=='masters' || link.scope!=='masters' || !digestPattern.test(link.originDigest) ||
        !['motion.master_verified','motion.partial'].includes(result.code) || !link.artifacts.length ||
        !link.artifacts.every(a=>a.role==='master' && a.type==='motion.clip' && a.path.endsWith('/motion.npz')) ||
        !link.checks.some(c=>c.name==='master_integrity' && c.status==='passed') ||
        !link.checks.some(c=>c.name==='auxiliary_integrity' && c.status==='not_verified'))))
      return problem('scope','The requested integrity scope was not verified.');
    let row;
    if (link) {
      row = { ...compact(link, runFor(id), identity), jobId: id, legacy: !!link.legacy };
      if (jobs.has(link.operation)) row.operation = link.operation;
      if (link.timing) row.timing=RuyiMotionEvidence.timing(link.timing);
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
        if (!row.promptBatch || row.operation!=='kimodo_generate') row.state='invalid';
      }
      if (mastersOnly) { row.scope='masters'; row.originDigest=link.originDigest; }
      if (link.sourceHashes && row.sources) row.sourceHashes = Object.fromEntries(row.sources.filter(p => safePath(p) &&
        digestPattern.test(link.sourceHashes[p])).map(p => [p, link.sourceHashes[p]]));
      if (row.operation==='kimodo_score' && Array.isArray(result.result?.ranking)) {
        row.ranking=result.result.ranking.slice(0,32).filter(s=>safePath(s?.source) && row.sourceHashes?.[s.source] &&
          Number.isFinite(s.cosine) && Math.abs(s.cosine)<=1.00001).map(s=>({source:s.source,sha256:row.sourceHashes[s.source],cosine:s.cosine}));
      }
      row.delivery = row.artifacts.some(a => a.type === 'unreal.bundle') ? 'ue_package_only' : 'engine_output';
      if (row.operation === 'motion_editor_import') {
        const {engine,project,asset,frames,fps,tracks,revision,sha256,bytes,sampledFrames,reloaded,verifyOnlyId} = link.editor || {};
        if (row.sources?.length!==1 || !/^jobs\/[a-f0-9]{32}\/motion\.npz$/.test(row.sources[0]) || !row.sourceHashes?.[row.sources[0]] ||
            name==='motion_editor_import' && (project!==args.project || args.source!==row.sources[0] || args.expectedSources?.[args.source]!==row.sourceHashes[args.source]) ||
            verifyOnlyId!==undefined && (typeof verifyOnlyId!=='string' || !idPattern.test(verifyOnlyId) || verifyOnlyId===id) ||
            name==='motion_editor_import' && verifyOnlyId!==args.verifyOnlyId ||
            reloaded!==true || !['ue','blender','godot'].includes(engine) || asset!=='Ruyi_'+(verifyOnlyId??id) ||
            typeof project!=='string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(project) ||
            !bounded(frames,3600) || frames<3 || fps!==30 || !bounded(tracks,1024) || !tracks ||
            !digestPattern.test(revision) || !digestPattern.test(sha256) || !bounded(bytes,2**40) || !bytes ||
            !Array.isArray(sampledFrames) || !sampledFrames.length || sampledFrames.length>128 ||
            !sampledFrames.every(i=>bounded(i,frames-1)) || !row.checks.some(c=>c.name==='editor_asset_reload' && c.status==='passed') ||
            row.artifacts.length!==1 || row.artifacts[0].type!=='editor.report') row.state='invalid';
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
            else row.state='invalid';
          }
          if (size!==undefined) {
            // The asset is already in the project. An odd size is for the user to see, not a reason to import again.
            if (near(size,100) && size>0) row.editor.characterScale=size;
            else row.state='invalid';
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
          if (rig?.comparison!==undefined) {
            const checked=engine==='godot' && row.editor.targetRig &&
              RuyiMotionAssessment.rigComparison(rig.comparison,frames,rig.rootMotion);
            if (!checked) row.state='invalid';
            else row.editor.targetRig.comparison=checked;
          }
          if (rig?.footLock!==undefined) {
            const lock=RuyiMotionAssessment.footLock(rig.footLock,row.editor.targetRig);
            if (!lock) row.state='invalid';
            else row.editor.targetRig.footLock=lock;
          }
          if (rig?.cycleClosure!==undefined) {
            const cycle=RuyiMotionAssessment.cycleClosure(rig.cycleClosure,row.editor.targetRig);
            if (!cycle) row.state='invalid';
            else row.editor.targetRig.cycleClosure=cycle;
          }
          row.delivery='editor_asset_reloaded';
        }
      }
      if (row.operation==='motion_editor_playback') {
        const editor=RuyiMotionEvidence.playback(link.editor,row,name==='motion_editor_playback'?args:null);
        if (!editor) row.state='invalid';
        else { row.editor=editor; row.delivery='editor_playback_verified'; }
      }
      if (row.operation==='motion_analyze') {
        const a=link.artifacts[0], src=row.sources?.[0];
        const analysis=RuyiMotionEvidence.analysis(link.analysis,metricsView,qualityLimits);
        const numeric=analysis?.numericStatus??analysis?.status;
        if (!analysis || row.sources?.length!==1 || !a?.sourceSha256 || !digestPattern.test(a.sourceSha256) ||
            (row.sourceHashes?.[src]||src)!==a.sourceSha256 || !a.path.endsWith('/analysis.json') ||
            !['measured','passed'].includes(numeric) && !row.checks.some(c=>c.name==='analysis_limits' && c.status===numeric))
          row.state='invalid';
        else row.analysis=analysis;
      }
      if (editing.has(row.operation) && link.settings!==undefined) {
        row.settings=RuyiMotionEvidence.settings(link.settings);
        if (!row.settings) row.state='invalid';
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
              !row.settings?.scene || measured.repair.requested!==!!row.settings.repairScene))
          row.state='invalid';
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
        else row.state='invalid';
      }
      if (link.quality) row.quality=qualityView(link.quality);
      const previewCheck=link.checks?.find(c=>c.name==='preview_unavailable');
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
        else row.state='invalid';
      } else if (row.quality?.passed===false || previewCheck) row.state='invalid';
    } else {
      const state = result.code === 'motion.artifact_changed' || done ? 'invalid' :
        ['running', 'cancelling', 'cancelled', 'failed'].includes(result.state) ? result.state : 'unknown';
      row = { ...base(id), state };
      if (lastStage) row.stage = lastStage;
      if (lastQueue && ['running','cancelling'].includes(state)) row.queue = lastQueue;
    }
    if (row.state==='failed' && result.quality) row.quality=qualityView(result.quality);
    if (dir && mastersOnly && result.scope==='masters' && result.state==='failed' && result.code==='motion.artifact_changed') {
      // An auxiliary failure can leave verified masters intact. Failure to
      // verify the masters themselves revokes both views of those same bytes.
      try { await put(dir,{...base(id),run:short(identity+'/'+id),state:'invalid'},true); }
      catch { return problem('unavailable','Could not invalidate the master delivery.'); }
    }
    if (delivered(row) && !row.legacy && (name==='kimodo_status' || polled)) row.verifiedAt=Date.now();
    if (done && delivered(row)) Object.assign(row,verdict(row,result.result));
    const received = row.state;
    row = await save(row);
    if (row.state !== received && row.state !== 'invalid') return problem('stale_response', 'Engine state conflicts with the recorded terminal job.', {id, rlink: view(row)});
    const pending = ['running', 'cancelling'].includes(row.state);
    const rlink = { ...view(row), ...(pending ? { reason, resume: { tool: 'kimodo_status', id, rlinkWait: 120, ...(mastersOnly?{scope:'masters'}:{}) } } : {}) };
    if (row.state === 'invalid' || row.state === 'unknown') return problem(row.state, 'Receipt is incomplete or changed. Recheck the engine job.', { id, state: row.state, rlink });
    if (managed) {
      const receipt=RuyiMotionBrief.compact(rlinkBrief,row,pending?{reason,resume:rlink.resume}:{},pending);
      if (!managed.advance || row.recorded===false) return outcome(receipt,row);
      let next;
      try { next=await managed.advance(receipt); } catch { next=receipt; }
      return await authorize(false)?outcome(next,row):revoked();
    }
    return outcome({ ...result, ok: row.state === 'done' || pending, rlink,
      ...(pending ? { pending: true, hint: 'Job accepted, not delivered. Resume by ID. Do not resubmit.' } : {}) },row);
  }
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
  // file_read has already applied its normal path and role guards. Hash a
  // bounded local snapshot. Never store file names, subtitles or raw bytes.
  async function asset(file, ctx, config) {
    if (!enabled(config) || config.workDataEncryptionV1) return problem('disabled', 'Local asset receipts disabled.');
    // Same containers as MediaInspection's video formats (11d).
    const type = /\.(mp4|m4v|mov|mkv|webm|avi)$/i.test(file) ? 'video' :
      /\.(wav|mp3|m4a|flac|ogg|aac|opus)$/i.test(file) ? 'audio' :
      /\.(srt|vtt)$/i.test(file) ? 'subtitle' : /\.(npz|bvh|fbx|glb|blend)$/i.test(file) ? 'animation' : null;
    if (!type) return problem('type','Use a supported motion, video, audio or SRT/VTT file.');
    const real = await fsp.realpath(file);
    const rel = path.relative(await fsp.realpath(ctx.workingDir || ctx.session.cwd),real);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return problem('scope','Use a file in this project.');
    const hash = crypto.createHash('sha256'), buffers = [];
    const fp = await fsp.open(real,'r');
    let bytes = 0;
    try {
      const first = await fp.stat(), limit = type === 'subtitle' ? 2097152 : 2**31;
      if (!first.isFile() || first.nlink !== 1 || !first.size || first.size > limit) return problem('size','Use a single ordinary file within the size limit.');
      const measure=type==='audio' && /\.wav$/i.test(file) && first.size<=24*1024*1024;
      const buf = Buffer.alloc(256*1024);
      while (bytes < first.size) {
        ctx.signal?.throwIfAborted();
        const n = (await fp.read(buf,0,Math.min(first.size-bytes,buf.length),bytes)).bytesRead;
        if (!n) break;
        bytes += n;
        hash.update(buf.subarray(0,n));
        if (type === 'subtitle' || measure) buffers.push(Buffer.from(buf.subarray(0,n)));
      }
      const last = await fp.stat();
      if (first.mtimeMs !== last.mtimeMs || last.size !== bytes || bytes !== first.size) return problem('changed','Source changed during registration.');
    } finally { await fp.close(); }
    const link = {schema,profile:'asset',artifacts:[{type,role:'source',bytes,sha256:hash.digest('hex')}],
      checks:[{name:'content_hash',status:'passed'}]};
    if (type==='audio' && buffers.length) {
      const t=await hyperlinkWaveform(Buffer.concat(buffers,bytes),ctx.signal);
      if (t) link.timeline=t;
    }
    if (type === 'subtitle') {
      const cues = [];
      const stamp = /^(?:(\d{1,2}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/;
      const ms = m => ((Number(m[1]||0)*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4]);
      for (const line of Buffer.concat(buffers).toString('utf8').split(/\r?\n/)) {
        const parts = line.trim().split(/\s+/);
        if (parts[1] !== '-->') {
          if (line.includes('-->')) return problem('subtitle','Invalid subtitle timing separator.');
          continue;
        }
        const a = stamp.exec(parts[0]), b = stamp.exec(parts[2]);
        if (!a || !b || ms(a)>=ms(b) || ms(b)>86400000 || cues.length>=1024) return problem('subtitle','Invalid subtitle timing or more than 1024 cues.');
        cues.push({startMs:ms(a),endMs:ms(b)});
      }
      if (!cues.length) return problem('subtitle','No SRT or WebVTT cues.');
      link.timeline = {unit:'ms',segments:cues,durationMs:Math.max(...cues.map(c=>c.endMs))};
    }
    const latest = await readConfig();
    if (!enabled(latest) || latest.workDataEncryptionV1) return problem('changed','Project access changed.');
    const rlink = await capture(link, ctx, latest);
    return rlink?.run ? { ok:true, rlink, contentReadByModel:false } : problem('unavailable','Asset was not recorded.');
  }
  const parseRef = ref => typeof ref === 'string' && /^rlink:([a-f0-9]{32}):(\d{1,3})$/.exec(ref);
  async function resolveRef(lookup, ref) {
    const m = parseRef(ref);
    if (!m) return null;
    const row = await lookup(m[1]);
    const a = row?.artifacts?.[Number(m?.[2])];
    return delivered(row) && !row.legacy && a?.ref === ref && a.sha256 ? { row, a } : null;
  }
  // One project clock, in integer milliseconds. Frames/cues are projected
  // directly from the source clock, never by summing rounded frame times.
  const maxMs = 86400000;
  async function timeline(layers, lookup, args, saving=false) {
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
      if (saving && found.a.timeMap?.status==='reverted')
        return problem('candidate','This timing edit was rolled back. Add the original master instead.');
      const {row,a} = found;
      const timed = a.fps && a.frames;
      const known = timed ? Math.ceil(a.frames*1000/a.fps) : row.timeline?.durationMs;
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
      tracks.push({...item,index,endMs,type:a.type,precision:timed?'frame':row.timeline?.precision || (known?'cue':'declared'),a,row});
    }
    if (saving) return {ok:true,layers:markers,durationMs};
    const start = args.startMs ?? 0, end = args.endMs ?? durationMs;
    if (!bounded(start,durationMs)||!bounded(end,durationMs)||start>=end) return problem('range','Use a valid timeline window.');
    const visible = [];
    for (const {row,a,...item} of tracks) {
      if (item.endMs<=start || item.atMs>=end) continue;
      const offset = item.atMs-item.inMs;
      const from = Math.max(start,item.atMs)-offset, to = Math.min(end,item.endMs)-offset;
      const intersects = x=>x.startMs<to && x.endMs>from;
      const projectTime = x=>({...x,startMs:Math.max(from,x.startMs)+offset,endMs:Math.min(to,x.endMs)+offset});
      const view = {...item,sourceWindowMs:[from,to],sha256:a.sha256};
      if (a.fps && a.frames) {
        view.fps=a.fps;
        view.sourceFrames=[Math.floor(from*a.fps/1000),Math.min(a.frames,Math.ceil(to*a.fps/1000))];
      }
      if (a.role==='master' && row.seams?.length) {
        view.seams=row.seams.map(s=>({startMs:Math.floor(s.startFrame*1000/30),endMs:Math.ceil(s.endExclusive*1000/30)}))
          .filter(intersects).map(projectTime);
        priorities.push(...view.seams);
      }
      if (row.timeline?.segments) {
        const cues = row.timeline.segments.map((x,i)=>({...x,index:i})).filter(intersects);
        view.cues = cues.slice(0,32).map(x=>({...projectTime(x),sourceStartMs:x.startMs,sourceEndMs:x.endMs}));
        view.cueCount = cues.length;
        view.partial = cues.length>32;
        // ASR byte ranges remain whole decoder chunks even for a clipped window.
        if (row.profile==='asr') view.audioSha256=row.sources[0];
      }
      visible.push(view);
    }
    const points=events.filter(e=>e.atMs>=start&&e.atMs<end);
    for (const e of points) priorities.push({startMs:Math.max(start,e.atMs-100),endMs:Math.min(end,e.atMs+101)});
    for (const v of visible.filter(v=>v.type==='video')) {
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
  function reuseCandidate(row) {
    return row?.state==='done' && row.quality_gate!=='fail' && !row.scope && !row.legacy && !row.settings?.incomplete &&
      row.delivery!=='time_map_reverted' && !RuyiMotionEvidence.missed(row).length && row.artifacts?.length>0 &&
      row.artifacts.every(a=>digestPattern.test(a.sha256)) &&
      row.checks?.some(c=>c.name==='artifact_integrity' && c.status==='passed');
  }
  const missesEdit=(s,lo,hi)=>s.sourceFps===30 && bounded(s.sourceStart,9599) &&
    bounded(s.sourceEnd,9600) && s.sourceStart<s.sourceEnd && (s.sourceEnd<=lo || s.sourceStart>=hi);
  async function dependencyView(args, dir, names, lookup, visible, ctx, readHead) {
    const origin = args.ref ? await resolveRef(lookup,args.ref) : null;
    const focus = origin?.row || await lookup(args.run);
    if (!focus || args.ref && !origin || args.run && args.run!==focus.run) return problem('not_found','Use a visible project receipt.');
    const rows = new Map(), byPath = new Map(), byHash = new Map(), edges=[], tracks=new Map();
    const add = (from,to,kind,ref,extra={})=>{ if(from!==to) edges.push({from,to,kind,ref,...extra}); };
    for (const name of names) {
      ctx.signal?.throwIfAborted();
      if (/^[a-f0-9]{32}\.json$/.test(name)) {
        const row = await lookup(name.slice(0,32));
        if (!row) continue;
        rows.set(row.run,row);
        for (const a of row.invalidated||row.artifacts||[]) {
          if (!a.sha256) continue;
          if (a.path) {
            const previous=byPath.get(a.path)?.row;
            // A masters-only recovery can share a path with an invalidated
            // full delivery. Prefer the requested ref, then a complete receipt.
            if (!previous || row.run===focus.run || previous.run!==focus.run &&
                (!delivered(previous) && delivered(row) || previous.scope && delivered(row) && !row.scope)) byPath.set(a.path,{row,a});
          }
          if (row.profile==='asset') {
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
      for (const src of row.sources||[]) {
        const digest=row.sourceHashes?.[src]||src;
        const entry=byPath.get(src);
        if (entry && entry.a.sha256===digest) {
          const spans = influenceRanges(row)?.filter(r=>r.source===src);
          add(entry.row.run,row.run,'input',entry.a.ref,spans?.length?{spans}:{});
        }
        for (const match of byHash.get(digest)||[]) {
          if (row.profile!=='asr' || match.a.type==='audio') add(match.row.run,row.run,'matching_content',match.a.ref);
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
    if (args.action==='plan_snapshot') return {ok:true,rows,byFrom,byTo,byPath};
    const interval=args.startFrame!==undefined || args.endFrame!==undefined;
    if (interval && (!origin?.a?.fps || !bounded(args.startFrame,origin.a.frames) || !bounded(args.endFrame,origin.a.frames) ||
        args.endFrame<=args.startFrame)) return problem('range','Supply a framed source ref and a valid half-open edit.');
    const linked=new Set(), skipped=new Set(), repairs=new Set();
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
            if (interval && origin.a.fps===30 && e.spans && e.spans.every(s=>missesEdit(s,args.startFrame,args.endFrame))) {
              if (reuseCandidate(rows.get(next))) { skipped.add(next); continue; }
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
      const kinds=hyperlinkAffectedBranches({rows,byFrom},origin,replacement,{reuseCandidate,missesEdit,ctx});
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
          const current=byPath.get(r.source);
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
    const offset=bounded(args.offset,1e6)?args.offset:0;
    const reusable=[...skipped].filter(x=>!found.has(x));
    return {ok:true,schema,cached:!nodes.some(n=>n.awaitingVerification),focus:focus.run,nodes:nodes.slice(offset,offset+80),edges:[...linked].slice(offset,offset+80),
      nodeCount:nodes.length,edgeCount:linked.size,offset,partial:Math.max(nodes.length,linked.size,reusable.length,repairs.size)>offset+80,
      downstream:descendants.slice(offset,offset+80),upstream:ancestors.slice(offset,offset+80),reusable:reusable.slice(offset,offset+80),
      needsRepair:[...repairs].slice(offset,offset+80),
      note:'Input edges match recorded SHA-256. Editorial edges are user-declared. Impact is conservative beyond the first edit. Recheck cached reuse candidates with kimodo_status before using them.'};
  }


  function influenceRanges(row) {
    const actual=row.timeline?.ranges;
    // Single poses borrowed from a source are not listed as ranges, so every
    // edit of that source can reach this take.
    if (row.operation==='motion_keyframe') return;
    if (row.operation!=='motion_loop' || !row.settings?.searchFrames) return actual;
    const requested=row.timeline?.requestedRanges;
    if (actual?.length!==1 || requested?.length!==1 || requested[0].source!==actual[0].source ||
        requested[0].sourceFps!==actual[0].sourceFps || requested[0].sourceStart>actual[0].sourceStart ||
        requested[0].sourceEnd<actual[0].sourceEnd) return;
    return requested;
  }
  // Materialize only summaries in the project panel. A review belongs to a
  // master through its recorded source path AND bytes, never by recency.
  async function candidates(dir, lookup, args, ctx, names, catalog, onlyRefs, frameCounts) {
    if (args.favorite!==undefined && typeof args.favorite!=='boolean' ||
        args.loopMode!==undefined && !['travel','inPlace'].includes(args.loopMode) ||
        [args.speedMin,args.speedMax].some(v=>v!==undefined && (!Number.isFinite(v) || v<0 || v>1000)) ||
        args.speedMin>args.speedMax || args.framesMin>args.framesMax)
      return problem('range','Use an ordered speed range in metres per second, frame range and a valid loop mode.');
    const masters=[], previews=new Map(), scores=new Map(), analysisByPath=new Map(), full=new Set(), editors=new Map();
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
    const annotations=await catalog.load(names,wanted?masters.filter(m=>wanted.includes(m.a.ref)):masters);
    const hits=masters.filter(({row,a})=>{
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
      const text=[row.operation,row.run,row.jobId,a.ref,a.skeleton,a.fidelity,a.candidate,a.seed,
        a.frames+'f',a.fps+'fps',profile?.startSupport,profile?.endSupport,a.loop?.after?.mode,
        a.biomechanics?.activity,a.biomechanics?.style,card.category,...card.tags].join(' ').toLowerCase();
      return filters.every(word=>text.includes(word));
    }).sort((x,y)=>y.row.updated-x.row.updated||x.row.run.localeCompare(y.row.run)||x.a.ref.localeCompare(y.a.ref, 'en', {numeric:true}));
    const offset=!wanted && bounded(args.offset,1e6)?args.offset:0;
    const limit=bounded(args.limit,40) && args.limit && !wanted?args.limit:20;
    const items=hits.slice(offset,offset+limit).map(({row,a})=>{
      const matches=(previews.get(a.sha256)||[]).filter(({row:producer,a:p})=>hyperlinkPreviewMatches(producer,p,row,a));
      const score=scores.get(a.path);
      const quality=row.quality?{limits:row.quality.limits,passed:row.quality.passed,mode:row.quality.mode,
        acceptedCount:row.quality.acceptedCount,targetAccepted:row.quality.targetAccepted}:undefined;
      const patch=row.replaceRange && {...row.replaceRange,sourceSha256:row.sourceHashes?.[row.replaceRange.source]};
      if (patch) delete patch.source;
      return {...a,...details(a),run:row.run,jobId:row.jobId,digest:row.digest,operation:row.operation,state:row.state,
        ...(patch?{patch}:{}),
        quality_gate:row.quality_gate,conflicts:row.conflicts,warnings:row.warnings,scope:row.scope,delivery:row.delivery,timing:row.timing,reviewUnavailable:row.reviewUnavailable,promptBatch:row.promptBatch,
        updated:row.updated,checks:row.checks,seams:row.seams,quality,catalog:annotations(row,a),
        ...(row.operation==='kimodo_generate' && row.ranking?{ranking:row.ranking.find(r=>r.candidate===a.candidate)}:{}),
        ...(score?.sha256===a.sha256?{score:{run:score.run,cosine:score.cosine}}:{}),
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
  const trackChains = new Map();
  async function inspect(args, ctx, config, select = false) {
    if (!enabled(config) || config?.workDataEncryptionV1) { HyperLinkIndex.clear(); RuyiMotionBrief.clear(); }
    if (!enabled(config)) return problem('disabled', 'HyperLink unavailable for this context.');
    ctx?.signal?.throwIfAborted();
    const identities = new Map(['motion','reference','asr','asset'].map(p => [p, scopeFor(p, config, ctx)]));
    // Documented only while the connected engine offers the tools.
    const offered=()=>{
      const entry=identities.get('motion') && entryFor(config,ctx);
      return entry?(mcpClients.get(server)?.tools||[]).map(t=>t.name).filter(name=>mcpToolAllowed(entry,name)):[];
    };
    const planning=()=>RuyiMotionBrief.planning(offered());
    const imports=()=>offered().includes('motion_asset_import')?{motionGuide:assetGuide}:{};
    // Files that already hold animation need neither the generation brief nor its pose rules.
    if (!select && args.action==='capabilities' && args.query==='assets') {
      const guide=imports();
      return {ok:true,schema,version:'2.0.0',available:!!guide.motionGuide,...guide};
    }
    if (!select && args.action==='capabilities' && args.query==='summary') {
      const profiles=[...identities].filter(([,value])=>value).map(([name])=>name);
      const tools=identities.get('motion')?(mcpClients.get(server)?.tools||[]).map(t=>t.name)
        .filter(name=>mcpToolAllowed(entryFor(config,ctx),name)).sort():[];
      return {ok:true,schema,version:'2.0.0',profiles,persistence:!config.workDataEncryptionV1,
        etag:short(JSON.stringify([profiles,tools,!!config.workDataEncryptionV1])),queries:['motion','actions','edits','sequence',...(tools.includes('motion_asset_import')?['assets']:[])],
        tools,guide:'Omit query for the full guide. Use kimodo_info sections to expand engine details.'};
    }
    if (!select && args.action==='capabilities' && args.query==='edits')
      return {ok:true,schema,version:'2.0.0',available:!!identities.get('motion') && !config.workDataEncryptionV1,
        brief:RuyiMotionRevision.capabilities};
    if (!select && args.action==='capabilities' && args.query==='sequence')
      return {ok:true,schema,version:'2.0.0',available:!!identities.get('motion') && !config.workDataEncryptionV1,
        brief:{...RuyiMotionSequence.capabilities,...planning()}};
    if (!select && args.action==='capabilities' && args.query==='actions')
      return {ok:true,schema,version:'2.0.0',available:!!identities.get('motion') && !config.workDataEncryptionV1,
        brief:RuyiMotionSet.capabilities};
    if (!select && args.action==='capabilities' && args.query==='motion')
      return {ok:true,schema,version:'2.0.0',available:!!identities.get('motion') && !config.workDataEncryptionV1,
        brief:{...RuyiMotionBrief.capabilities,...planning()},...imports(),measurements:RuyiMotionCoach.guide};
    if (!select && args.action === 'capabilities') return { ok: true, schema, version:'2.0.0', persistence: !config.workDataEncryptionV1,
      projectActions:['graph','impact','timeline','patch','rebuild','library','tracks','plans','plan','media','align','suggest','brief'],
      brief:{...RuyiMotionBrief.capabilities,...planning()},...imports(),
      suggestions:'Use action suggest with suggestion {cueLayer, pauseMs, mode:events|motion, motionIndex?, sourceFrame?, startMs?, endMs?}. Gesture times estimate cue midpoints. Save with preserveLayers and suggestion including proposalId. Use restoreRevision to copy an older revision.',
      sync:'For 2–24 explicit points use suggest with suggestion {mode:anchors,cueLayer,anchors:[{motionIndex,sourceFrame,cueIndex,edge:start|end,offsetMs?}],toleranceMs?}. Preview one time shift per clip and the worst residual. Save only by proposalId on that revision. For 16-bit PCM WAV up to 120s, file_read hyperlinkAsset can estimate sound activity (energy). Neither activity nor decoder chunks identify words or speakers.',
      selectionTransfer:{via:'project panel',schema:'ruyi.hyperlink.selection.v1',maxAssets:48,mediaIncluded:false},
      catalog:'Filter library by category/tag text, speedMin, speedMax (m/s), favorite, loopMode and support. Only save labels on explicit request with hyperlink_select track=library, ref, run, digest, expectedRevision=catalog.revision and catalog {category,tags,favorite}. No track changes.',
      localAssets:'file_read hyperlinkAsset=true', profiles: [...identities].filter(([,id])=>id).map(([p])=>p), exactFrames: { tool: 'file_read', as: 'image', videoMode: 'frames', max: 24 },
      alignment:'Preview align with track, revision, anchor {motionIndex,sourceFrame,cueLayer,cueIndex,edge:start|end,offsetMs?,move:motion|cue}. Save via hyperlink_select preserveLayers + anchor. Chunks are not word timestamps.',
      plans:'hyperlink_select planFrom saves a plan without changing a track. Inspect planId to resume. Require separate authorization for editor work.',
      patch:{bodyPart:[...bodyParts],strength:[.01,1],qualityLimits},
      motion: { waitSeconds: [0,300], resume: 'kimodo_status', cancel: 'kimodo_cancel', delivery: 'UE packages are not imports. Explicitly grant an editor project, inspect and import, then verify editor_asset_reload.' } };
    if (config.workDataEncryptionV1) return problem('protected', 'HyperLink receipt history is disabled for encrypted work data.');
    if (!select && args.action==='studio' && ctx.recheckProject) return studioReport(args,ctx,config);
    try {
      const dir = await project(ctx);
      const visible = row => !!row?.identity && identities.get(row.profile) === row.identity;
      const unreadable = new Set();
      const summary=!select && (['library','list','impact','graph','media','rebuild'].includes(args.action) ||
        args.action==='brief' && !args.brief?.id && args.brief?.costs===undefined ||
        args.action==='compare' && (args.ref || args.otherRef));
      const names=summary?await fsp.readdir(dir):null;
      const index=summary?await HyperLinkIndex.scan(dir,names,read,damaged,ctx):null;
      const localMotion=identities.get('motion') && entryFor(config,ctx);
      const lookup = async id => {
        if (typeof id !== 'string' || !idPattern.test(id)) return null;
        const row = index?index.get(id):await read(dir, id + '.json');
        if (row === damaged) { unreadable.add(id); return null; }
        if (row?.run!==id || !visible(row)) return null;
        if (row.profile==='motion' && ['inspect','graph','list'].includes(args.action)) {
          const terminal=await localTerminal(localMotion,row);
          if (terminal) return {...row,execution_state:terminal,awaitingVerification:true};
        }
        return row;
      };
      // Skipped damaged receipts and selection heads are counted, never named
      // or parsed further.
      const counted = result => unreadable.size && result?.ok ? { ...result, unreadable: unreadable.size } : result;
      const readHead = async (prefix, revision) => {
        const name = prefix + revision + '.json';
        const head = await runKeyedChain(trackChains, path.join(dir, prefix), () => read(dir, name));
        if (head === damaged) unreadable.add(name);
        return head;
      };
      const align=(layers,anchor,measureOnly)=>hyperlinkAlignment(layers,anchor,lookup,{resolveRef,bounded,maxMs,problem},measureOnly);
      const suggest=(head,revision,params)=>hyperlinkCuePlan(head,args.track,revision,params,lookup,{resolveRef,bounded,maxMs,problem,align,sha});
      const inventory=async()=>{
        const current=await HyperLinkIndex.scan(dir,await fsp.readdir(dir),read,damaged,ctx);
        return Array.from(current.values()).filter(visible);
      };
      const transfer=()=>createHyperLinkTransfer({ctx,lookup,resolveRef,problem,timeline,sha,bounded,token,safePath,parseRef,delivered,align,inventory});
      const catalog=()=>createHyperLinkCatalog({schema,dir,ctx,lookup,visible,read,resolveRef,sha,bounded,problem,damaged,trackChains});
      if (select && args.catalog!==undefined) return catalog().save(args);
      if (!select && args.action==='brief') {
        const flow=RuyiMotionBrief.create({dir,ctx,schema,identity:identities.get('motion'),read,damaged,sha,short,
          qualityLimits,resolveRef,delivered,problem,
          search:(options,refs,sizes)=>candidates(dir,lookup,options,ctx,names,catalog(),refs,sizes)});
        const reply=await flow.inspect(args.brief,args.prompt);
        if (reply?.reasons?.includes('insufficient_budget') && reply.reasons.includes('review_required'))
          reply.nextActions=['Existing takes remain available. Preview locally or ask before increasing budget.reviews. Do not regenerate.'];
        if (reply?.reasons?.includes('intent_conflict')) {
          if (reply.eligibility?.status==='passed') reply.eligibility={...reply.eligibility,numericalStatus:'passed',
            status:'failed',eligible:0,recommendedIndex:null};
          reply.quality_gate='fail';
          reply.conflicts=reply.audition?.phases?.filter(p=>p.intent==='conflict'||p.gesture==='conflict')||[];
        }
        return counted(reply);
      }
      if (!select && args.action==='rebind') return counted(await transfer().rebind(args));
      const planner=()=>createHyperLinkPlanner({schema,dir,read,sha,short,problem,visible,lookup,ctx,resolveRef,
        reuseCandidate,missesEdit,proposal,idPattern,parseRef,damaged,bounded});
      if (!select && ['plan','plans'].includes(args.action)) return counted(await planner().inspect(args));
      if (!select && (args.action==='library' || args.action==='compare' && (args.ref || args.otherRef)))
        return counted(await candidates(dir,lookup,args,ctx,names,catalog()));
      if (!select && args.action==='media') {
        const media=[];
        for (const name of names) {
          ctx.signal?.throwIfAborted();
          if (!/^[0-9a-f]{32}\.json$/.test(name)) continue;
          const row=await lookup(name.slice(0,32));
          if (!delivered(row) || row.legacy || !['asr','asset'].includes(row.profile)) continue;
          for (const a of row.artifacts) {
            if (!a.sha256 || !(row.profile==='asr' || ['audio','subtitle','video'].includes(a.type))) continue;
            media.push({ref:a.ref,type:a.type,sha256:a.sha256,updated:row.updated,profile:row.profile,
              durationMs:row.timeline?.durationMs??null,precision:row.timeline?.precision||(a.type==='subtitle'?'cue':'declared'),
              cueCount:row.timeline?.segments?.length??0});
          }
        }
        const offset=bounded(args.offset,1e6)?args.offset:0;
        return counted({ok:true,schema,cached:true,items:media.sort((a,b)=>b.updated-a.updated || a.ref.localeCompare(b.ref)).slice(offset,offset+20),
          offset,total:media.length});
      }
      if (!select && args.action==='tracks') {
        const tracks=[],latest=new Map();
        for (const file of await fsp.readdir(dir)) {
          const m=/^(track-[a-f0-9]{64}-)(\d{1,9})\.json$/.exec(file);
          if (m) latest.set(m[1],Math.max(latest.get(m[1])||0,Number(m[2])));
        }
        for (const [prefix,revision] of latest) {
          const head=await readHead(prefix,revision);
          if (!head || head===damaged || !visible(head) || typeof head.track!=='string' ||
              !/^[a-z][a-z0-9_-]{0,39}$/.test(head.track) || prefix!=='track-'+sha(head.track)+'-') continue;
          const current=await lookup(head.run);
          if (current) tracks.push({track:head.track,revision,ref:head.ref,run:head.run,state:current.state,layers:head.layers?.length||0});
        }
        const offset=bounded(args.offset,1e6)?args.offset:0;
        return counted({ok:true,schema,tracks:tracks.sort((a,b)=>a.track.localeCompare(b.track)).slice(offset,offset+80),offset,total:tracks.length});
      }
      if (!select && args.action === 'list') {
        const ids = names.filter(n => /^[a-f0-9]{32}\.json$/.test(n));
        const latest = [];
        for (const id of ids) {
          ctx.signal?.throwIfAborted();
          const item = await lookup(id.slice(0,32));
          if (!item || args.profile && args.profile !== item.profile) continue;
          const { run, jobId, operation, profile, state, updated, stage, delivery } = item;
          latest.push({ run, jobId, operation, profile, state:item.awaitingVerification?item.execution_state:state, awaitingVerification:item.awaitingVerification, updated, stage:item.awaitingVerification?undefined:stage, delivery, quality_gate:item.quality_gate, scope:item.scope, artifacts: item.artifacts?.length || 0 });
        }
        latest.sort((a,b) => b.updated-a.updated);
        const offset = bounded(args.offset, 1e6) ? args.offset : 0;
        return counted({ ok: true, schema, total:latest.length, items: latest.slice(offset,offset+20) });
      }
      const missing = () => problem('not_found', 'No visible receipt in this project.', {
        nextActions:['Check the current workspace and enabled studio. Use hyperlink action=list or kimodo_status with the engine job ID.']
      });
      if (!select && args.action === 'compose') {
        const selected = new Map();
        if (!Array.isArray(args.clips) || args.clips.length > 24) return problem('clips', 'Use at most 24 clips.');
        for (const c of args.clips) {
          const ref = /^rlink:([a-f0-9]{32}):([0-9]{1,3})$/.exec(c?.ref);
          const row = ref && await lookup(ref[1]);
          const a = row?.artifacts?.[Number(ref?.[2])];
          if (row?.profile !== 'motion' || !delivered(row) || !a || a.ref !== c.ref) return missing();
          selected.set(c.ref, a);
        }
        return proposal(args, selected);
      }
      if (!select && ['graph','impact','rebuild'].includes(args.action)) return counted(await dependencyView(args,dir,names||await fsp.readdir(dir),lookup,visible,ctx,readHead));
      if (!select && args.action==='patch') return patchPlan(args,await resolveRef(lookup,args.ref));
      if (select || ['selected','timeline','align','export','suggest'].includes(args.action)) {
        if (typeof args.track !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(args.track)) return problem('track','Use a lowercase track name.');
        const prefix = 'track-' + sha(args.track) + '-';
        // Keep the snapshot and publication in one queue per canonical project and track.
        // An active wx claim must not look like a crashed revision to another session.
        return await runKeyedChain(trackChains, path.join(dir, prefix), () => inspectTrack(prefix));
      }
      async function inspectTrack(prefix) {
        ctx.signal?.throwIfAborted();
        const names = await fsp.readdir(dir);
        const revision = names.reduce((n,f) => f.startsWith(prefix) && /^\d{1,9}\.json$/.test(f.slice(prefix.length))
          ? Math.max(n, Number(f.slice(prefix.length, -5))) : n, 0);
        const requested = !select && args.revision !== undefined ? args.revision : revision;
        if (!bounded(requested,revision) || (!requested && revision)) return missing();
        if (select) await sweep(dir, names);
        const head = requested && await read(dir, prefix + requested + '.json');
        if (requested && !head) return missing();
        // An interrupted or damaged revision blocks only itself: reads report
        // it, and a new selection may still advance the track past it.
        if (head === damaged) {
          if (!select) return problem('damaged', 'This selection revision is unreadable. Select again to create a newer revision.', {revision:requested, latestRevision:revision});
        } else if (head && !visible(head)) return missing();
        if (!select && args.action==='export') return transfer().exportSelection(head,args.track,requested);
        if (!select && ['timeline','align','suggest'].includes(args.action)) {
          if (!head?.layers) return problem('timeline','This revision has no timeline. Save layers with hyperlink_select.');
          const primary=await lookup(head.run);
          if (!delivered(primary) || primary.digest!==head.digest) return problem('stale','Primary selection changed.');
          const view=await timeline(head.layers,lookup,args);
          if (!view.ok) return view;
          if (args.action==='align') return {...await align(head.layers,args.anchor),revision:requested,latestRevision:revision};
          if (args.action==='suggest') {
            const options=args.suggestion===undefined?args:args.suggestion;
            if (!options || typeof options!=='object' || Array.isArray(options)) return problem('timing','Supply cue options.');
            return {...await suggest(head,requested,options),revision:requested,latestRevision:revision};
          }
          return {...view,anchor:head.anchor,suggestion:head.suggestion,restoredFrom:head.restoredFrom,revision:requested,latestRevision:revision};
        }
        if (!select) {
          const current = head && await lookup(head.run);
          return { ok: true, schema, revision: requested, latestRevision: revision, run: head?.run, ref: head?.ref,
            state: current?.state, digest: current?.digest, layers:head?.layers?.length };
        }
        if (args.expectedRevision !== revision) return problem('conflict', 'Selection changed. Read the selected revision before retrying.', {revision});
        let item = await lookup(args.run);
        if (!item) return missing();
        if (!delivered(item) || item.legacy || item.digest !== args.digest || !item.artifacts?.length) return problem('stale','A completed matching receipt is required.');
        if (item.artifacts.some(a=>a.timeMap?.status==='reverted'))
          return problem('candidate','This edit was rolled back. Select the original master.');
        const masters = item.artifacts.filter(a => a.role === 'master');
        if (item.state==='partial' && !masters.some(a=>a.ref===args.ref)) return problem('candidate','Explicitly select one accepted master from the incomplete batch.');
        if ((args.ref !== undefined && !item.artifacts.some(a => a.ref === args.ref)) ||
            (args.ref === undefined && masters.length > 1)) return problem('candidate', 'Select a specific ref from this run.');
        let ref = args.ref ?? masters[0]?.ref ?? (item.artifacts.length===1 ? item.artifacts[0].ref : undefined);
        if (!ref) return problem('candidate','Select an explicit artifact ref.');
        const operations=['marker','anchor','addLayer','planFrom','manifest','suggestion','restoreRevision'].filter(k=>args[k]!==undefined);
        if (operations.length>1) return problem('layers','Use one timeline change per revision.');
        if (args.planFrom!==undefined) {
          if (head===damaged || revision && head?.ref!==args.planFrom || !args.ref || args.marker!==undefined ||
              args.layers!==undefined || args.preserveLayers) return problem('conflict','Use the current ref and revision to save a plan without changing layers.');
          // The track lock is already held. Read immutable heads directly here.
          const snapshot=await HyperLinkIndex.scan(dir,names,read,damaged,ctx);
          const fromSnapshot=async id=>{
            const row=snapshot.get(id);
            if (row===damaged) unreadable.add(id);
            return row?.run===id && visible(row)?row:null;
          };
          const graph=await dependencyView({ref:args.planFrom,action:'plan_snapshot'},dir,names,fromSnapshot,visible,ctx,
            (key,n)=>read(dir,key+n+'.json'));
          if (!graph.ok) return graph;
          return planner().create(args,graph,head);
        }
        let layers, proposed=args.layers, anchor, suggestion, restoredFrom;
        if (args.manifest!==undefined) {
          if (!args.ref || args.preserveLayers || proposed!==undefined) return problem('manifest','Import one verified timeline at a time.');
          const imported=await transfer().rebind(args,true);
          if (!imported.ok) return imported;
          proposed=imported.layers;
          anchor=imported.anchor;
        }
        if (args.preserveLayers && proposed!==undefined) return problem('layers','Choose either preserveLayers or explicit layers.');
        if (args.preserveLayers && head?.layers) {
          if (ref!==head.ref) {
            if (head.anchor && [head.anchor.cueRef,head.anchor.motionRef].includes(head.ref))
              return problem('anchor','Confirm the sync point in an explicit replacement timeline.');
            const changed=new Set();
            const previous=await resolveRef(lookup,head.ref);
            for (const [index,l] of head.layers.entries()) {
              if (l.ref===head.ref || l.dependsOn?.some(parent=>changed.has(parent))) changed.add(index);
              if (l.ref && l.ref!==head.ref) {
                const linked=await resolveRef(lookup,l.ref);
                if (linked?.a?.sourceSha256 && linked.a.sourceSha256===previous?.a?.sha256)
                  return problem('layers','Replace or remove the old bound preview in an explicit timeline.');
              }
            }
            if (changed.size!==1) return problem('layers','Multiple placements or dependent layers need an explicit timeline.');
          }
          proposed=head.layers.map(l=>l.ref===head.ref?{...l,ref}:l);
          anchor=head.anchor;
        }
        if (args.restoreRevision!==undefined) {
          if (!bounded(args.restoreRevision,revision-1) || !args.restoreRevision || args.layers!==undefined ||
              !head || head.ref!==ref || head.run!==item.run || head.digest!==item.digest)
            return problem('conflict','Restore an earlier revision from the current selection.');
          const previous=await read(dir,prefix+args.restoreRevision+'.json');
          if (!previous || previous===damaged || !visible(previous)) return missing();
          const source=await resolveRef(lookup,previous.ref);
          if (!source || source.row.run!==previous.run || source.row.digest!==previous.digest)
            return problem('stale','The original selected file is no longer available.');
          item=source.row;
          ref=source.a.ref;
          proposed=previous.layers;
          anchor=previous.anchor;
          suggestion=previous.suggestion;
          restoredFrom=args.restoreRevision;
        }
        if (args.suggestion!==undefined) {
          const options=args.suggestion;
          if (!args.preserveLayers || !head?.layers || head.ref!==ref || head.digest!==item.digest || !options ||
              typeof options!=='object' || Array.isArray(options) || !digestPattern.test(options.proposalId) ||
              Object.keys(options).some(k=>!['proposalId','cueLayer','motionIndex','sourceFrame','startMs','endMs','pauseMs','mode','anchors','toleranceMs'].includes(k)))
            return problem('layers','Save only a previewed cue proposal on the current revision.');
          const result=await suggest(head,revision,options);
          if (!result.ok) return result;
          const {proposalId,items,precision,cueLayer,total,partial,mode,shift}=result;
          if (proposalId!==options.proposalId) return problem('conflict','The cue proposal changed. Preview it again.');
          if (!items.length && !shift?.deltaMs && !result.shifts?.some(s=>s.deltaMs)) return problem('layers','No new events or shifts fit this revision.');
          if (shift?.deltaMs) proposed[shift.motionIndex].atMs=shift.toMs;
          for (const s of result.shifts||[]) proposed[s.motionIndex].atMs=s.toMs;
          for (const {event,atMs} of items) proposed.push({event,atMs,lane:precision==='energy'?'sound':'voice'});
          suggestion={proposalId,precision,cueLayer,total,partial,mode,shift,events:items.length,baseRevision:revision};
          if (mode==='anchors') Object.assign(suggestion,{anchors:result.anchors,shifts:result.shifts,
            cueRef:result.cueRef,cueSha256:result.cueSha256,toleranceMs:result.toleranceMs,maxErrorMs:result.maxErrorMs});
        }
        if (args.addLayer!==undefined || args.anchor!==undefined) {
          if (!args.preserveLayers || !head?.layers || ref!==head.ref || head.digest!==item.digest)
            return problem('layers','Edit the current revision using preserveLayers.');
          if (args.addLayer!==undefined) {
            const layer=args.addLayer, asset=await resolveRef(lookup,layer?.ref);
            if (!asset || !(asset.row.profile==='asr' || asset.row.profile==='asset' && ['audio','video','subtitle'].includes(asset.a.type)) ||
                Object.keys(layer).some(k=>!['atMs','inMs','outMs','lane','ref'].includes(k))) return problem('layers','Use a registered media ref and its timing.');
            proposed.push(layer);
          } else {
            const result=await align(proposed,args.anchor);
            if (!result.ok) return result;
            const {ok,...change}=result;
            anchor=change;
            proposed[change.affected[0]].atMs=change.toMs;
          }
        }
        if (args.marker!==undefined) {
          if (!args.preserveLayers || !head?.layers || ref!==head.ref || !args.marker || typeof args.marker.event!=='string')
            return problem('layers','Add a marker to the current selection with preserveLayers.');
          proposed.push({event:args.marker.event,atMs:args.marker.atMs,lane:'marks'});
        }
        if (proposed!==undefined) {
          const plan=await timeline(proposed,lookup,{},true);
          if (!plan.ok) return plan;
          layers=plan.layers;
          if (!ref || !layers.some(l=>l.ref===ref)) return problem('anchor','Include the selected ref in the timeline.');
        }
        // Immutable head history. An exclusive empty file claims the revision
        // across processes; the content is then published by an atomic rename
        // over that claim. Readers see an empty claim or a complete head, and
        // no second hard link is ever left behind.
        const dest = path.join(dir, prefix + (revision+1) + '.json');
        const { run, profile, identity, digest } = item;
        if (ctx.recheckProject && !await ctx.recheckProject()) return problem('changed','Selection access changed.');
        ctx.signal?.throwIfAborted();
        try { await (await fsp.open(dest, 'wx', 0o600)).close(); }
        catch (e) { if (e.code === 'EEXIST') return problem('conflict', 'Selection already advanced.', {revision:revision+1}); throw e; }
        try { await atomicWriteJson(dest, {schema,run,profile,identity,digest,ref,layers,anchor,suggestion,restoredFrom,track:args.track}, { syncBeforeRename: true, mode: 0o600 }); }
        catch {
          // Withdraw only the claim, never a published head. A claim that
          // cannot be withdrawn reads as damaged and the next selection skips it.
          try { if (!(await fsp.lstat(dest)).size) await fsp.unlink(dest); } catch { /* reported below */ }
          return problem('unpublished', 'The selection was not recorded. Read the selected revision before retrying.');
        }
        return { ok: true, schema, revision:revision+1, run, ref, digest, ...(anchor?{anchor}:{}), suggestion,restoredFrom,scope:'selection_only' };
      }
      const reference = args.action==='inspect' && args.ref !== undefined ? parseRef(args.ref) : null;
      if (args.action==='inspect' && args.ref !== undefined && (!reference || args.run && reference[1]!==args.run))
        return problem('ref','Use the full rlink:<32 hex run>:<index> and the same run.',{nextActions:['hyperlink action=list']});
      const row = await lookup(reference?.[1] || args.run);
      if (!row) return missing();
      if (args.action === 'inspect') {
        if (reference && !row.awaitingVerification && row.artifacts?.[Number(reference[2])]?.ref!==args.ref)
          return problem('not_found','No such artifact in this visible receipt.',{run:row.run,state:row.state,jobId:row.jobId,
            nextActions:[row.jobId?'Call kimodo_status with this jobId, then inspect by run.':'Inspect by run to list current refs.']});
        const receipt=view(row);
        if (row.profile==='motion' && !receipt.quality_gate) Object.assign(receipt,verdict(row));
        if (row.awaitingVerification) return {ok:true,cached:false,execution_state:row.execution_state,
          quality_gate:'not_evaluated',receipt:{...receipt,state:row.execution_state,stage:undefined},recheck:'kimodo_status',
          nextActions:[{tool:'kimodo_status',arguments:{id:row.jobId,rlinkWait:0}}]};
        const localMaster=async (p,digest)=>{
          if (!p || !digest || row.sourceHashes?.[p]!==digest) return;
          for (const suffix of ['','/masters']) {
            const source=await lookup(short(row.identity+'/'+p.split('/')[1]+suffix));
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
          if (!['motion','reference'].includes(row.profile) || !delivered(row) || row.legacy)
            return problem('unavailable','Only delivered motion evidence has a summary.');
          const summary=RuyiMotionCoach.describe(receipt,args.query,problem);
          if (summary?.ok===false) return summary;
          return outcome({ok:true,receipt:summary,cached:true,recheck:'kimodo_status'},row);
        }
        return outcome({ ok:true,receipt,cached:true,recheck:row.jobId?'kimodo_status':undefined },row);
      }
      if (args.action === 'compare') {
        const other = await lookup(args.other);
        if (!other || row.profile !== other.profile) return missing();
        const summarize = x => ({run:x.run,state:x.state,delivery:x.delivery,checks:x.checks,seams:x.seams,timeline:x.timeline,
          masters:x.artifacts?.filter(a => a.role === 'master') });
        return { ok: true, cached: true, candidates:[summarize(row),summarize(other)] };
      }
      if (args.action === 'observe' && row.profile === 'asr') {
        const { durationMs, segments, precision } = row.timeline || {};
        if (row.state !== 'done' || precision !== 'chunk') return problem('timing', 'No verified transcript timing available.');
        const start = args.startMs ?? 0, end = args.endMs ?? durationMs;
        if (!bounded(start,durationMs) || !bounded(end,durationMs) || start >= end) return problem('range', 'Use a nonempty interval in milliseconds.');
        return { ok:true, schema, cached:true, unit:'ms', requested:[start,end], precision,
          segments: segments.filter(s=>s.endMs > start && s.startMs < end), source:row.sources?.[0],
          transcript:row.artifacts[0], note:'Use UTF-8 byte ranges on the matching transcript only. Timing refers to decoder chunks, not individual words.' };
      }
      if (args.action === 'observe') {
        const seam = row.seams?.[args.seam ?? 0];
        if (!seam || row.state !== 'done') return problem('seam','No such seam.');
        return observation(seam);
      }
      return problem('action','Unknown operation.');
    } catch { return problem('unavailable','Project receipt storage unavailable.'); }
  }
  // Token-gated local downloads accept receipt references only. The browser
  // cannot choose a root, path, file extension, arbitrary MCP server or command.
  async function artifactBytes(args,ctx,config,master) {
    const entry=entryFor(config,ctx), parsed=parseRef(args.ref);
    if (!enabled(config)||config.workDataEncryptionV1||!parsed||!entry?.cwd ||
        !path.isAbsolute(entry.cwd)||typeof args.sha256!=='string'||!digestPattern.test(args.sha256)) return null;
    const dir=await project(ctx), identity=scopeFor('motion',config,ctx);
    const lookup=async id=>{
      const row=await read(dir,id+'.json');
      return identity && row?.profile==='motion' && row.run===id && row.identity===identity?row:null;
    };
    const match=await resolveRef(lookup,args.ref);
    if (!match || !idPattern.test(match.row.jobId)) return null;
    const {row,a}=match;
    if (a.sha256!==args.sha256 || !bounded(a.bytes,128*1024*1024) || !a.bytes || !safePath(a.path) ||
        a.path.split('/')[1]!==row.jobId || !row.checks?.some(c=>c.name==='artifact_integrity' && c.status==='passed')) return null;
    let parent=row;
    if (master) {
      if (!['kimodo_generate','kimodo_convert','motion_follow','motion_asset_import',...editing].includes(row.operation) ||
          a.role!=='master' || a.type!=='motion.clip' || !/^jobs\/[a-f0-9]{32}\/(?:\d{2}\/)?motion\.npz$/.test(a.path)) return null;
    } else {
      if (row.operation==='kimodo_review' && row.sources?.length===1 && safePath(row.sources[0]) &&
          row.sourceHashes?.[row.sources[0]]===a.sourceSha256) {
        const job=identity+'/'+row.sources[0].split('/')[1];
        parent=await lookup(short(job));
        if (!delivered(parent)) parent=await lookup(short(job+'/masters'));
      }
      if (!delivered(parent) || parent.legacy || !parent.artifacts.some(m=>hyperlinkPreviewMatches(row,a,parent,m))) return null;
    }
    const parts=a.path.split('/'), name=parts.pop();
    let folder=await fsp.realpath(entry.cwd);
    for (const part of ['studio',...parts]) {
      folder=path.join(folder,part);
      const st=await fsp.lstat(folder);
      if (!st.isDirectory()||st.isSymbolicLink()) return null;
    }
    const file=path.join(folder,name), before=await fsp.lstat(file);
    if (!before.isFile()||before.nlink!==1||before.size!==a.bytes||await fsp.realpath(file)!==file) return null;
    const handle=await fsp.open(file,'r');
    try {
      const st=await handle.stat();
      if (st.dev!==before.dev || st.ino!==before.ino || st.size!==a.bytes || st.nlink!==1) return null;
      const bytes=Buffer.alloc(a.bytes);
      let count=0;
      while (count<bytes.length) {
        const part=await handle.read(bytes,count,bytes.length-count,count);
        if (!part.bytesRead) return null;
        count+=part.bytesRead;
      }
      const after=await handle.stat(), latest=await fsp.lstat(file);
      if (after.size!==bytes.length || after.nlink!==1 || !latest.isFile() || latest.dev!==after.dev || latest.ino!==after.ino ||
          after.mtimeMs!==st.mtimeMs || after.ctimeMs!==st.ctimeMs || sha(bytes)!==args.sha256) return null;
      for (const saved of new Set([row,parent])) {
        const current=await lookup(saved.run);
        if (!delivered(current) || current.digest!==saved.digest) return null;
      }
      return master?{bytes,name:'Ruyi-'+row.jobId.slice(0,8)+'-'+(bounded(a.candidate,8)&&a.candidate||'clip')+'.npz'}:bytes;
    } finally { await handle.close(); }
  }
  // Pictures and films of the enabled motion engine, for the ordinary file preview (chat, Artifacts tab). The engine
  // keeps them in its own studio, outside every workspace. `real` is a resolved path; nothing else there is readable.
  async function studioMedia(real, config, session) {
    const entry = entryFor(config, {session});
    if (!entry?.cwd || !path.isAbsolute(entry.cwd) || config.workDataEncryptionV1 || !/\.(?:png|jpe?g|webp|gif|mp4|webm)$/i.test(real)) return false;
    try {
      const parts = path.relative(await fsp.realpath(path.join(entry.cwd,'studio')), real).split(path.sep);
      if (parts.length < 3 || parts.length > 4 || !/^(?:jobs|motions)$/.test(parts[0]) || !idPattern.test(parts[1])) return false;
      const st = await fsp.lstat(real);
      return st.isFile() && st.nlink === 1;
    } catch { return false; }
  }
  const preview=(args,ctx,config)=>artifactBytes(args,ctx,config,false);
  const master=(args,ctx,config)=>artifactBytes(args,ctx,config,true);
  function scopeStamp(config,ctx) {
    return enabled(config) && !config.workDataEncryptionV1 ? sha(JSON.stringify([ctx.session.cwd,
      ...['asset','motion','asr','reference'].map(p=>scopeFor(p,config,ctx))])) : '';
  }
  return { call, inspect, capture, reference, asset, admit, computeSnapshot, preview, master, studioMedia, scopeStamp };
})());
