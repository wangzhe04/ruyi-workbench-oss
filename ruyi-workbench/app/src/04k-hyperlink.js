// Ruyi HyperLink v1. The ledger contains bounded receipts only. No prompts,
// recordings, transcript text, arbitrary paths or model/provider credentials.
Object.assign(RuyiHyperLink, (() => {
  const schema = 'ruyi.hyperlink.v1';
  const server = 'toolbox-kimodo';
  const jobs = new Set(['kimodo_generate', 'kimodo_convert', 'kimodo_review', 'kimodo_score', 'motion_compose']);
  const idPattern = /^[a-f0-9]{32}$/;
  const digestPattern = /^[a-f0-9]{64}$/;
  const token = /^[a-z][a-z0-9_.-]{0,47}$/;
  const sha = value => crypto.createHash('sha256').update(value).digest('hex');
  const short = value => sha(value).slice(0, 32);
  const bounded = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max;
  const safePath = p => typeof p === 'string' && /^(jobs|motions)\/[0-9a-f]{32}\/(?:[0-9]{2}\/)?[a-zA-Z0-9_-]{1,60}(?:\.[a-zA-Z0-9_-]{1,16}){1,3}$/.test(p);
  const problem = (code, error, extra) => ({ ok: false, code: 'rlink.' + code, error, ...extra });
  const enabled = config => process.env.RUYI_HYPERLINK !== '0' && config?.toolbox?.autoDiscover !== false &&
    (!config?.privacyModeV1 || config.privacyModeV1 === 'off') && !PrivacyGateway.active() && !ManagedMcp.active();
  function entryFor(config, ctx) {
    if (ctx?.rlinkMotionDenied) return null;
    if (Array.isArray(ctx?.session?.mcpServers) && !ctx.session.mcpServers.includes(server)) return null;
    return resolveExternalMcpServers(config).find(e => e.id === server && e._toolbox === 'kimodo');
  }
  const motionIdentity = entry => short(mcpEntryFingerprint(entry));
  function scopeFor(profile, config, ctx) {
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
    const real = await fsp.realpath(home);
    const key = sha(process.platform === 'win32' ? real.toLowerCase() : real);
    const parent = path.join(paths.data, 'hyperlink');
    const dir = path.join(parent, key);
    for (const p of [parent, dir]) {
      try { await fsp.mkdir(p, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      const st = await fsp.lstat(p);
      if (st.isSymbolicLink() || !st.isDirectory()) throw Error('invalid project');
    }
    return dir;
  }
  async function read(dir, name) {
    const file = path.join(dir, name);
    try {
      const st = await fsp.lstat(file);
      if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.size > 131072) throw Error('invalid receipt');
      const value = JSON.parse(await fsp.readFile(file, 'utf8'));
      if (value?.schema !== schema || !idPattern.test(value.run)) throw Error('unknown receipt');
      return value;
    } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  }
  // Serialize writes in this process. A terminal receipt always wins over a
  // late progress response. A changed content digest invalidates the run.
  const writers = new Map();
  async function put(dir, item) {
    const file = path.join(dir, item.run + '.json');
    const prev = writers.get(file);
    const writing = (prev || Promise.resolve()).catch(() => {}).then(async () => {
      const old = await read(dir, item.run + '.json');
      if (old && (old.identity !== item.identity || old.profile !== item.profile)) throw Error('receipt identity changed');
      if (old?.state === 'invalid') return old;
      if (old?.state === 'done' && (['invalid','failed','cancelled'].includes(item.state) || item.state === 'done' && item.digest !== old.digest)) {
        item = { ...old, state: 'invalid', artifacts: [], checks: [{ name: 'artifact_integrity', status: 'failed' }] };
      } else if (old && ['done', 'failed', 'cancelled'].includes(old.state)) return old;
      if (old && old.state === item.state && old.stage === item.stage && old.jobId === item.jobId) return old;
      item.created = old?.created || Date.now();
      item.updated = Date.now();
      if (Buffer.byteLength(JSON.stringify(item)) > 131072) throw Error('receipt too large');
      await atomicWriteJson(file, item);
      return item;
    });
    writers.set(file, writing);
    try { return await writing; } finally { if (writers.get(file) === writing) writers.delete(file); }
  }
  function artifact(a, i, run) {
    const row = { ref: 'rlink:' + run + ':' + i, type: typeof a?.type === 'string' && token.test(a.type) ? a.type : 'file',
      role: typeof a?.role === 'string' && token.test(a.role) ? a.role : 'unknown' };
    if (typeof a?.fidelity === 'string' && token.test(a.fidelity)) row.fidelity = a.fidelity;
    if (a?.unit === 'm') row.unit = 'm';
    if (a?.up === 'Y') row.up = 'Y';
    if (a?.representation === 'local_rotation_matrices') row.representation = a.representation;
    if (bounded(a?.candidate,8) && a.candidate) row.candidate = a.candidate;
    if (safePath(a?.path)) row.path = a.path;
    if (digestPattern.test(a?.sha256)) row.sha256 = a.sha256;
    if (typeof a?.skeleton === 'string' && /^[a-zA-Z0-9_.-]{1,48}$/.test(a.skeleton)) row.skeleton = a.skeleton;
    for (const name of ['bytes', 'fps', 'frames', 'joints']) if (bounded(a?.[name], 2 ** 40)) row[name] = a[name];
    return row;
  }
  function compact(link, run, identity) {
    const artifacts = (Array.isArray(link.artifacts) ? link.artifacts : []).slice(0, 128).map((a,i) => artifact(a, i, run));
    const checks = (Array.isArray(link.checks) ? link.checks : []).slice(0, 24)
      .filter(c => typeof c?.name === 'string' && token.test(c.name) && typeof c.status === 'string' && token.test(c.status))
      .map(c => ({ name: c.name, status: c.status }));
    const item = { schema, run, identity, profile: link.profile, state: 'done', artifacts, checks,
      digest: sha(JSON.stringify(artifacts)) };
    if (Array.isArray(link.sources)) item.sources = link.sources.slice(0, 128)
      .map(s => safePath(s) ? s : digestPattern.test(s?.sha256) ? s.sha256 : null).filter(Boolean);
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
    if (link.profile === 'motion' && Array.isArray(link.timeline?.ranges)) {
      item.timeline = { unit: 'frames', fps: 30, ranges: link.timeline.ranges.slice(0,24).map(x => ({
        ...(safePath(x?.source) ? { source: x.source } : {}),
        ...Object.fromEntries(['sourceStart','sourceEnd','sourceFps','startFrame','endExclusive']
          .filter(k => Number.isFinite(x?.[k])).map(k => [k,x[k]]))
      })) };
    }
    if (Array.isArray(link.seams)) item.seams = link.seams.slice(0, 23).filter(s =>
      bounded(s?.startFrame, 3599) && bounded(s.endExclusive, 3600) && s.endExclusive > s.startFrame).map(s => {
        const seam = { startFrame: s.startFrame, endExclusive: s.endExclusive };
        for (const key of ['maxRootStepMetres','contactCorrectionMetres','contactPairs','maxContactStepMetres','minFootHeightMetres','peakRotationDegrees']) {
          if (Number.isFinite(s[key])) seam[key] = s[key];
        }
        if (Array.isArray(s.peakPair) && s.peakPair.length === 2 && s.peakPair.every(n => bounded(n, 3599))) seam.peakPair = s.peakPair;
        return seam;
      });
    if (checks.some(c => c.status === 'failed' || c.status === 'invalid')) item.state = 'invalid';
    return item;
  }
  function view({ identity, ...row }) { return row; }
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
    return capture({ schema, profile: 'reference', artifacts, checks: [{ name: 'worker_format', status: 'passed' }] }, ctx, config);
  }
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
  // The original, permission-checked bridge owns every submission. The host can
  // only query that exact job on the same connection, never resubmit or cancel.
  async function call(client, bridge, input, ctx) {
    const name = bridge.toolName;
    const signal = ctx?.signal;
    const rpc = (tool, args) => client.callTool(tool, args, undefined, { signal });
    if (bridge.serverId !== server || !client.toolboxKimodo) return rpc(name, input);
    const entry = entryFor(ctx.config, ctx);
    if (!entry || !mcpToolAllowed(entry, name)) return problem('disabled', 'Toolbox component or tool disabled.');
    const { rlinkWait, ...args } = input || {};
    if (!jobs.has(name) && !['kimodo_status', 'kimodo_cancel'].includes(name)) return rpc(name, input);
    if (!enabled(ctx.config) || !ctx.session || ctx.restricted) return rpc(name, args);
    const identity = motionIdentity(entry);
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
    if (modern && args.idempotencyKey === undefined) args.idempotencyKey = crypto.randomBytes(16).toString('hex');
    const anticipated = modern && typeof args.idempotencyKey === 'string' && idPattern.test(args.idempotencyKey)
      ? short(schema + '/motion/' + args.idempotencyKey) : jobs.has(name) ? null : args.id;
    const runFor = id => short(identity + '/' + id);
    let dir;
    try { if (!ctx.config.workDataEncryptionV1) dir = await project(ctx); } catch { /* the actual engine is still usable */ }
    const save = async row => {
      if (!dir) return { ...row, recorded: false };
      try { return await put(dir, row); } catch { return { ...row, recorded: false }; }
    };
    const base = id => ({ schema, identity, profile: 'motion', run: runFor(id), jobId: id });
    // The configuration may change during a long model operation. Recheck
    // both the tool grant and the identity at every result boundary.
    const authorize = async polling => {
      if (ctx.recheck) await ctx.recheck();
      const current = await readConfig();
      if (current.workDataEncryptionV1) dir = null;
      return active(current) && (!polling || ctx.canPoll(current));
    };
    const revoked = () => problem('changed', 'Permission or connection changed. The operation may have run. Do not retry blindly.');
    if (modern && anticipated) await save({ ...base(anticipated), state: 'submitting' });
    signal?.throwIfAborted();
    if (!await authorize(false)) return revoked();
    signal?.throwIfAborted();
    let result = await rpc(name, args);
    if (!await authorize(false)) return revoked();
    if (!result?.ok || !idPattern.test(result.id) || typeof result.id !== 'string' ||
        (anticipated && result.id !== anticipated)) {
      if (jobs.has(name)) {
        const run = anticipated ? runFor(anticipated) : crypto.randomBytes(16).toString('hex');
        const row = await save({ schema, identity, profile: 'motion', run, state: 'unknown', ...(anticipated ? { jobId: anticipated } : {}) });
        return { ...result, ok: false, rlink: view(row), hint: 'Check the job before retrying. No automatic resubmission.' };
      }
      return result?.ok ? problem('invalid_response', 'Wrong job identity.') : result;
    }
    const id = result.id;
    const stop = Date.now() + budget * 1000;
    let lastStage, polled = false;
    let reason = 'wait_budget';
    while (result.state === 'running' || result.state === 'cancelling') {
      const stage = typeof result.stage === 'string' &&
        /^(queued|loading|text encoding and diffusion|exporting|Blender|reading clip \d{1,2}|rebuilding joint and contact tracks|preparing UE animation|baking full skeleton in Blender|finalizing|publishing)$/.test(result.stage)
          ? result.stage : result.state;
      if (stage !== lastStage) {
        await save({ ...base(id), state: result.state, stage });
        lastStage = stage;
      }
      if (!budget || Date.now() >= stop || name === 'kimodo_cancel') break;
      if (signal?.aborted) { reason = 'interrupted'; break; }
      if (!client.tools.some(t => t.name === 'kimodo_status') || !mcpToolAllowed(client, 'kimodo_status') ||
          !ctx.canPoll || !ctx.canPoll()) { reason = 'status_unavailable'; break; }
      const before = Date.now();
      try {
        const config = await readConfig();
        if (!active(config) || !mcpToolAllowed(entry, 'kimodo_status') || !ctx.canPoll(config)) { reason = 'access_changed'; break; }
        if (ctx.recheck) await ctx.recheck();
        if (signal?.aborted) { reason = 'interrupted'; break; }
        if (!active(config) || !ctx.canPoll(config)) { reason = 'access_changed'; break; }
        const remaining = Math.max(0, Math.floor((stop - Date.now()) / 1000));
        // Stop waiting without turning a UI interrupt into a kill of the
        // engine process tree. Polling RPCs have a bounded duration.
        const next = await client.callTool('kimodo_status', { id, wait: Math.min(3, remaining) });
        polled = true;
        if (signal?.aborted) { reason = 'interrupted'; break; }
        if (!await authorize(true)) return revoked();
        if (!next?.ok || next.id !== id) { reason = 'status_unavailable'; break; }
        result = next;
      } catch { reason = 'status_unavailable'; break; }
      if (result.state === 'running' && Date.now() - before < 250) await wait(Math.min(500, Math.max(0, stop-Date.now())), signal);
    }
    if (!await authorize(polled)) return revoked();
    const done = result.state === 'done';
    const link = done && manifestFor(result);
    let row;
    if (link) {
      row = { ...compact(link, runFor(id), identity), jobId: id, legacy: !!link.legacy };
      if (jobs.has(link.operation)) row.operation = link.operation;
      if (link.sourceHashes && row.sources) row.sourceHashes = Object.fromEntries(row.sources.filter(p => safePath(p) &&
        digestPattern.test(link.sourceHashes[p])).map(p => [p, link.sourceHashes[p]]));
      row.delivery = row.artifacts.some(a => a.type === 'unreal.bundle') ? 'ue_package_only' : 'engine_output';
    } else {
      const state = result.code === 'motion.artifact_changed' || done ? 'invalid' :
        ['running', 'cancelling', 'cancelled', 'failed'].includes(result.state) ? result.state : 'unknown';
      row = { ...base(id), state };
      if (lastStage) row.stage = lastStage;
    }
    const received = row.state;
    row = await save(row);
    if (row.state !== received && row.state !== 'invalid') return problem('stale_response', 'Engine state conflicts with the recorded terminal job.', {id, rlink: view(row)});
    const pending = ['running', 'cancelling'].includes(row.state);
    const rlink = { ...view(row), ...(pending ? { reason, resume: { tool: 'kimodo_status', id, rlinkWait: 120 } } : {}) };
    if (row.state === 'invalid' || row.state === 'unknown') return problem(row.state, 'Receipt is incomplete or changed. Recheck the engine job.', { id, state: row.state, rlink });
    return { ...result, ok: row.state === 'done' || pending, rlink,
      ...(pending ? { pending: true, hint: 'Job accepted, not delivered. Resume by ID. Do not resubmit.' } : {}) };
  }
  function proposal(args, selected) {
    if (!Array.isArray(args.clips) || args.clips.length < 1 || args.clips.length > 24) return problem('clips', 'Supply 1–24 master clip references.');
    const clips = [], expectedSources = {};
    let frames = 0, lastFrames = 0, previousOverlap = 0, robot = null;
    for (let i=0; i<args.clips.length; ++i) {
      const c = args.clips[i], a = selected.get(c?.ref);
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
  async function inspect(args, ctx, config, select = false) {
    if (!enabled(config)) return problem('disabled', 'HyperLink unavailable for this context.');
    ctx?.signal?.throwIfAborted();
    const identities = new Map(['motion','reference','asr'].map(p => [p, scopeFor(p, config, ctx)]));
    if (!select && args.action === 'capabilities') return { ok: true, schema, persistence: !config.workDataEncryptionV1,
      profiles: [...identities].filter(([,id])=>id).map(([p])=>p), exactFrames: { tool: 'file_read', as: 'image', videoMode: 'frames', max: 24 },
      motion: { waitSeconds: [0,300], resume: 'kimodo_status', cancel: 'kimodo_cancel', delivery: 'UE package, no automatic import' } };
    if (config.workDataEncryptionV1) return problem('protected', 'HyperLink receipt history is disabled for encrypted work data.');
    try {
      const dir = await project(ctx);
      const visible = row => !!row?.identity && identities.get(row.profile) === row.identity;
      const lookup = async id => {
        if (typeof id !== 'string' || !idPattern.test(id)) return null;
        const row = await read(dir, id + '.json');
        return row?.run === id && visible(row) ? row : null;
      };
      const names = await fsp.readdir(dir);
      if (!select && args.action === 'list') {
        const ids = names.filter(n => /^[a-f0-9]{32}\.json$/.test(n));
        const latest = [];
        for (const id of ids) {
          ctx.signal?.throwIfAborted();
          const item = await lookup(id.slice(0,32));
          if (!item || args.profile && args.profile !== item.profile) continue;
          const { run, jobId, operation, profile, state, updated, stage, delivery } = item;
          latest.push({ run, jobId, operation, profile, state, updated, stage, delivery, artifacts: item.artifacts?.length || 0 });
        }
        latest.sort((a,b) => b.updated-a.updated);
        const offset = bounded(args.offset, 1e6) ? args.offset : 0;
        return { ok: true, schema, total:latest.length, items: latest.slice(offset,offset+20) };
      }
      const missing = () => problem('not_found', 'No visible receipt in this project.');
      if (!select && args.action === 'compose') {
        const selected = new Map();
        if (!Array.isArray(args.clips) || args.clips.length > 24) return problem('clips', 'Use at most 24 clips.');
        for (const c of args.clips) {
          const ref = /^rlink:([a-f0-9]{32}):([0-9]{1,3})$/.exec(c?.ref);
          const row = ref && await lookup(ref[1]);
          const a = row?.artifacts?.[Number(ref?.[2])];
          if (row?.profile !== 'motion' || row.state !== 'done' || !a || a.ref !== c.ref) return missing();
          selected.set(c.ref, a);
        }
        return proposal(args, selected);
      }
      if (select || args.action === 'selected') {
        if (typeof args.track !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(args.track)) return problem('track','Use a lowercase track name.');
        const prefix = 'track-' + sha(args.track) + '-';
        const revision = names.reduce((n,f) => f.startsWith(prefix) && /^\d{1,9}\.json$/.test(f.slice(prefix.length))
          ? Math.max(n, Number(f.slice(prefix.length, -5))) : n, 0);
        const requested = !select && args.revision !== undefined ? args.revision : revision;
        if (!bounded(requested,revision) || (!requested && revision)) return missing();
        const head = requested && await read(dir, prefix + requested + '.json');
        if (requested && !head) return missing();
        if (head && !visible(head)) return missing();
        if (!select) {
          const current = head && await lookup(head.run);
          return { ok: true, schema, revision: requested, latestRevision: revision, run: head?.run, ref: head?.ref,
            state: current?.state, digest: current?.digest };
        }
        if (args.expectedRevision !== revision) return problem('conflict', 'Selection changed. Read the selected revision before retrying.', {revision});
        const item = await lookup(args.run);
        if (!item) return missing();
        if (item.state !== 'done' || item.legacy || item.digest !== args.digest || !item.artifacts?.length) return problem('stale','A completed matching receipt is required.');
        const masters = item.artifacts.filter(a => a.role === 'master');
        if ((args.ref !== undefined && !item.artifacts.some(a => a.ref === args.ref)) ||
            (args.ref === undefined && masters.length > 1)) return problem('candidate', 'Select a specific ref from this run.');
        const ref = args.ref ?? masters[0]?.ref;
        // Immutable head history. Atomic create-if-absent across processes.
        const dest = path.join(dir, prefix + (revision+1) + '.json');
        const temp = path.join(dir, crypto.randomBytes(16).toString('hex') + '.tmp');
        const { run, profile, identity, digest } = item;
        ctx.signal?.throwIfAborted();
        await fsp.writeFile(temp, JSON.stringify({schema,run,profile,identity,digest,ref}), {flag:'wx',mode:0o600});
        try { await fsp.link(temp, dest); }
        catch (e) { if (e.code === 'EEXIST') return problem('conflict', 'Selection already advanced.'); throw e; }
        finally { await fsp.unlink(temp).catch(()=>{}); }
        return { ok: true, schema, revision: revision+1, run, ref, scope: 'selection_only' };
      }
      const row = await lookup(args.run);
      if (!row) return missing();
      if (args.action === 'inspect') return { ok: true, receipt: view(row), cached: true, recheck: row.jobId ? 'kimodo_status' : undefined };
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
        const firstFrame = seam.startFrame, endFrame = Math.min(firstFrame + 20, seam.endExclusive);
        return { ok: true, seam, partial: endFrame !== seam.endExclusive, requires: 'Frame-aligned preview of this version at 30 fps',
          file_read: { as:'image', videoMode:'frames', firstFrame, endFrame, overviewCount:4 },
          note: 'Numerical evidence only. No video has been read or sent.' };
      }
      return problem('action','Unknown operation.');
    } catch { return problem('unavailable','Project receipt storage unavailable.'); }
  }
  return { call, inspect, capture, reference };
})());
