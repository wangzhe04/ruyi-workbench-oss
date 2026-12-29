// Ruyi HyperLink: the core. Tasks, receipts, references, choices and one timeline for any component.
// What a component is, which tools it has and what its files mean stands in the module table (04ja) and in the files of
// the modules (*-motion-*, *-media-*). Nothing here names one of them. dev-harness/unit/hyperlink-core-boundary.test.js
// keeps it that way. Receipts use the backward-compatible format ruyi.hyperlink.v1.
Object.assign(RuyiHyperLink, (() => {
  const {schema,idPattern,digestPattern,sha,short,bounded,problem,maxMs,project,read,put,mayReturn,inFull,sweep,damaged,delivered,compact,advice,view,general}=HyperLinkReceipts;
  const {wait,INTERRUPTED,answer,settled,ending,reserve,heard,holds,queueOf,stageOf,connectionOf,computeSnapshot,admit,admitSubmission,lineOf,activeCalls,pendingGpu,over}=HyperLinkTasks;
  const {parseRef,resolveRef,mainOf}=HyperLinkTimeline;
  const {toolOf,kindOf}=RuyiHyperLinkModules;
  // Every native provider turn and subagent runs inside ManagedMcp.runTurn.
  // That binding is not a privacy context and must not switch HyperLink off;
  // privacy mode and an active PrivacyGateway scope still do.
  const enabled = config => process.env.RUYI_HYPERLINK !== '0' && config?.toolbox?.autoDiscover !== false &&
    (!config?.privacyModeV1 || config.privacyModeV1 === 'off') && !PrivacyGateway.active();

  // ---- who may use which component ----
  function entryFor(module, config, ctx) {
    if (!module?.server || ctx?.rlinkDenied?.includes(module.server)) return null;
    if (Array.isArray(ctx?.session?.mcpServers) && !ctx.session.mcpServers.includes(module.server)) return null;
    return resolveExternalMcpServers(config).find(e => e.id === module.server && e._toolbox === module.component) || null;
  }
  // Receipts belong to a studio, not to the command that starts it. A new variable, a moved interpreter or an upgrade
  // that links its studio to the old folder must not hide the history of a project.
  const launchIdentity = entry => short(mcpEntryFingerprint(entry));
  function moduleIdentity(module, entry) {
    const root = module.studio?.(entry);
    return root ? short(JSON.stringify([module.component,root])) : module.source === 'declared' ? short(JSON.stringify([module.component])) : launchIdentity(entry);
  }
  // Older builds put every launch detail into the identity, so one studio may have receipts under several. They count
  // as its own when the record of the job in this studio names the same files (module.adopts). Stored files are never rewritten.
  const adopted = new Set();
  function studioOf(module, entry) {
    const root = module.studio?.(entry) || '', identity = moduleIdentity(module, entry);
    // A bundled component works below <data folder>-components: after a restore or a move that is another studio, but the
    // records and files are the same ones.
    const places = root && DataBackupHooks.former?.().works || [], real = file => { try { return fs.realpathSync.native(file); } catch { return path.resolve(file); } };
    const inside = (outer, inner) => { const rel = path.relative(outer, inner); return rel.startsWith('..') || path.isAbsolute(rel) ? '' : rel; };
    const own = places.length ? inside(componentWorkRoot(), root) || inside(real(componentWorkRoot()), real(root)) : '';
    const former = own ? places.map(place => short(JSON.stringify([module.component, (/^(?:[a-z]:|\\\\)/i.test(place) ? path.win32 : path).join(place, ...own.split(path.sep))]))) : [];
    const known = [...new Set([identity, ...(module.adopts ? [launchIdentity(entry)] : []), ...former])];
    const names = new Set(known), key = row => [root,row.identity,row.run].join('|');
    const owns = row => typeof row?.identity === 'string' && (known.includes(row.identity) || adopted.has(key(row)));
    // A selection, a plan, a label and a step of a brief name their receipt and are judged by it.
    async function recognise(dir, row) {
      if (!module.adopts || typeof row?.identity !== 'string' || row.profile && row.profile !== module.id || owns(row)) return;
      const receipt = row.state ? row : await read(dir, row.run + '.json');
      if (!receipt || receipt === damaged || receipt.profile !== module.id || receipt.identity !== row.identity) return;
      if (!await module.adopts(receipt, root)) return;
      if (adopted.size >= 16384) adopted.clear();
      adopted.add(key(row));
    }
    async function settle(dir, rows) {
      if (!module.adopts) return rows;
      const strange = [...rows.values()].filter(row => row !== damaged && row.profile === module.id && !known.includes(row.identity));
      for (let i = 0; i < strange.length; i += 16) await Promise.all(strange.slice(i,i+16).map(row => recognise(dir, row)));
      for (const row of strange) if (owns(row)) names.add(row.identity);
      return rows;
    }
    const scan = async (dir, files, ctx) => settle(dir, await HyperLinkIndex.scan(dir, files, read, damaged, ctx));
    // Every record of one job, newest first.
    async function records(dir, id) {
      const rows = await scan(dir, await fsp.readdir(dir), {});
      return [...rows.values()].filter(row => row !== damaged && row.jobId === id && row.profile === module.id && owns(row))
        .sort((a,b) => (b.updated||0)-(a.updated||0));
    }
    // A job stays filed under the identity of its first record. Refs, selections and labels name that run.
    async function identityOf(dir, id) {
      if (known.length === 1) return identity;
      for (const name of known) for (const suffix of ['',...(module.suffixes||[])])
        if (await fsp.lstat(path.join(dir, short(name+'/'+id+suffix)+'.json')).catch(() => null)) return name;
      return module.adopts && (await records(dir, id))[0]?.identity || identity;
    }
    return { module, identity, root, names, owns, scan, settle, recognise, records, identityOf,
      runOf: async (dir, id, suffix = '') => short(await identityOf(dir, id)+'/'+id+suffix),
      read: async (dir, name) => {
        const row = await read(dir, name);
        if (row !== damaged) await recognise(dir, row);
        return row;
      } };
  }
  // The modules this caller can use now, each with the identity its receipts carry. An empty identity means no access.
  function access(config, ctx) {
    // A component that waits for an update is not called by anybody. The person still sees what it made, and can only look.
    const rows = new Map(), waiting = ctx?.viewer ? componentsWaiting(config) : [];
    for (const found of RuyiHyperLinkModules.list([...enabledToolboxComponents(config), ...waiting])) {
      const {module,component} = found;
      if (!module) continue;
      let entry = null, studio = null, identity = '';
      const late = waiting.includes(component);
      // It is no longer installed: what it made is told to the person all the same, by its records, names and small pictures.
      // There is no studio to open a file in, or to ask whose record it is. All of them lie in the ledger of this folder.
      // A component that the person has switched off is another matter: that hides its works, as ever.
      if (ctx?.viewer && module.server && !component && !scanToolboxComponents().some(c => c.id === module.component)) { rows.set(module.id, {...found, entry, studio, identity:'away', limited:true, away:true}); continue; }
      if (module.server) {
        entry = component && entryFor(module, config, ctx);
        // The person at the page sees what a component made also when this thread may not use it (13bq). Without entry
        // nothing is asked, called or offered.
        const known = entry || ctx?.viewer && component && (late ? toolboxMcpEntry(component) : entryFor(module, config, {...ctx, session:null}));
        if (known && (!module.statusTool || mcpToolAllowed(known, module.statusTool))) {
          studio = studioOf(module, known);
          identity = studio.identity;
        }
      } else if (!module.component) identity = module.identity;
      else if (component && module.allowed?.(config) !== false) identity = short(JSON.stringify(component.run));
      rows.set(module.id, {...found, entry, studio, identity, limited:!entry && !!studio || late && !!identity});
    }
    const get = id => rows.get(id);
    const of = id => rows.get(id)?.module || general;
    const studios = [...rows.values()].map(row => row.studio).filter(Boolean);
    return { rows, get, of, studios,
      // Transcripts and video references have no studio. They belong to the component in this project, whatever command
      // started it when they were made.
      visible: row => { const mine=row?.identity && rows.get(row.profile); return !!mine && !!mine.identity && !row.dragIntermediate &&
        (mine.away ? true : mine.studio ? mine.studio.owns(row) : !!mine.module.component || mine.identity === row.identity) &&
        (!ctx?.only || ctx.only.has(row.run) || ctx.only.has(row.identity+'/'+row.jobId)); },
      read: async (dir, name) => {
        const row = await read(dir, name);
        if (row !== damaged) for (const studio of studios) await studio.recognise(dir, row);
        return row;
      },
      scan: async (dir, files) => {
        const found = await HyperLinkIndex.scan(dir, files, read, damaged, ctx);
        for (const studio of studios) await studio.settle(dir, found);
        return found;
      } };
  }
  // The live tool list of this registration. Nothing while the component is not connected.
  function connected(row) {
    const client = row?.entry && mcpClients.get(row.module.server);
    return client && !client.dead && mcpClientFingerprints.get(row.module.server) === mcpEntryFingerprint(row.entry) ? client.tools : null;
  }
  // Names of the tools that this thread may call at the connected component.
  function offered(row) {
    return row?.identity && row.entry ? (mcpClients.get(row.module.server)?.tools||[]).map(t => t.name).filter(name => mcpToolAllowed(row.entry, name)) : [];
  }
  const moduleFor = (server, config) => typeof server === 'string' && server.startsWith('toolbox-') ?
    RuyiHyperLinkModules.find(enabledToolboxComponents(config), m => m.server === server) : null;

  // ---- receipts that do not come from a component's own answer ----
  // `file` is where the described bytes lie now. That is remembered in this process only.
  async function capture(link, ctx, config, file, work) {
    if (!enabled(config) || link?.schema !== schema) return undefined;
    try {
      const row = access(config, ctx).get(link.profile), identity = row?.identity;
      if (!identity) return { ...link, recorded: false };
      const run = short(JSON.stringify([identity, link]));
      const dir = await project(ctx), item = await put(row.module, dir, {...compact(row.module, link, run, identity), ...(row.module.works ? HyperLinkThreads.madeIn(ctx) : {})});
      await label(dir, item, work);
      const heard = (link.sources||link.artifacts)?.[0]?.sha256;
      if (file && digestPattern.test(heard)) HyperLinkFiles.remember(heard, file);
      return { ...link, run, digest: item.digest, artifacts: item.artifacts, state: item.state };
    } catch { return { ...link, recorded: false }; }
  }

  // What the call said about its work goes to the labels (04ju). A work without a name is still a work.
  const label = async (dir, row, work) => { if (Object.keys(work||{}).length && row?.identity && row.state !== 'not_submitted') await createHyperLinkCatalog({dir,ctx:{},trackChains,read}).nameJob(row, work).catch(() => null); };

  // ---- calling a component ----
  const progressOf = r => Number.isFinite(r.progress) && r.progress >= 0 && r.progress <= 1 ? { progress: Math.round(r.progress*100)/100 } : {};
  // One answer of a component about one job as a receipt. `base` says which job of whom it is.
  function readAnswer(module, result, base, {toolRow,name,args,part,stage,queue}) {
    const done = result.state === 'done' || result.state==='partial';
    const report = done && module.manifest(result);
    const link = report && typeof report === 'object' ? report : null, fault = typeof report === 'string' ? report : '';
    const changedFiles = /(?:^|\.)artifact_changed$/.test(result.code);
    if (done && module.wrongScope?.(result,link,part)) return {done,wrongScope:true};
    let row;
    if (link) {
      row = { ...compact(module, link, base.run, base.identity), jobId: base.jobId, legacy: !!link.legacy };
      if (toolRow(link.operation)?.role === 'submit') row.operation = link.operation;
      for (const key of ['ownJob','thread','round']) if (base[key]) row[key] = base[key];
      module.finish(row, link, {name,args,id:base.jobId,result,part});
      Object.assign(row, HyperLinkFindings.read(link, row.artifacts.length, row.sources));
    } else {
      const state = changedFiles || done ? 'invalid' :
        ['running', 'cancelling', 'cancelled', 'failed'].includes(result.state) ? result.state : 'unknown';
      row = { ...base, state };
      if (stage) row.stage = stage;
      if (queue && ['running','cancelling'].includes(state)) row.queue = queue;
      if (['running','cancelling'].includes(state)) Object.assign(row, progressOf(result));
    }
    module.failed?.(row, result);
    return {done,link,fault,changedFiles,row};
  }
  // Writes down an answer that somebody else asked for. Never waits, never asks again, never changes the answer, and a
  // failure here is nobody's concern. `own` says that the answer came over the connection of the workbench. Anything else
  // counts only when the component's own files say the same. Returns the record, or nothing.
  async function note({module,entry,toolRow,name,args,result,ctx,config,asked=0,own=false}) {
    try {
      const spec = toolRow(name), id = result?.id ?? (result?.ok === false && args?.[spec?.id]);
      if (!enabled(config) || !['submit','status','cancel'].includes(spec?.role) || !module.jobId(id)) return;
      if (spec.role !== 'submit' && args?.[spec.id] !== id) return;
      const answer = ending(module, settled(result)), studio = studioOf(module, entry), lost = !answer.ok && own && await unknownJob(module, studio.root, id, answer);
      if (!answer.ok && !lost) return;
      const dir = await project(ctx), part = module.scoped(name,args||{});
      const identity = await studio.identityOf(dir, id), run = short(identity + '/' + id + (part?.suffix || ''));
      if (lost) return await forgotten(module, dir, { schema, identity, profile: module.id, run, jobId: id });
      const queue = queueOf(module, answer), stage = ['running','cancelling'].includes(answer.state) ? stageOf(module, answer, queue) : undefined;
      const said = readAnswer(module, answer, { schema, identity, profile: module.id, run, jobId: id, ...(spec.role === 'submit' ? { operation: name, ownJob: true, ...HyperLinkThreads.madeIn(ctx) } : {}) }, {toolRow,name,args,part,stage,queue});
      const {row,done} = said;
      if (said.wrongScope || row.state === 'unknown') return;
      // Nothing proves that a job failed. It may end a record that is still open, and never one with a delivery. A module
      // with a state file of its own reads that instead (localState).
      const since = Date.now(), open = async () => { const old = await read(dir, run + '.json'); return old && old !== damaged && ['submitting','running','cancelling'].includes(old.state); };
      if (!own && row.state !== 'running' && !(!module.localState && ['failed','cancelled'].includes(row.state) && await open()) &&
        !await proven(module, studio.root, row)) return;
      if (own && delivered(row) && !row.legacy && spec.role === 'status') row.verifiedAt = Date.now();
      if (done && delivered(row)) Object.assign(row, module.verdict(row, answer.result));
      // Nobody knows how old an overheard answer is. It brings back a record that had ended when its files lie there now.
      // What the engine brought into another program is not looked at; its next answer to the workbench itself shows that.
      const back = !own && delivered(row) && mayReturn(module, await read(dir, run + '.json')) && await lie(studio.root, row);
      const kept = await put(module, dir, row, false, back ? since : asked, back);
      if (spec.role === 'submit') await label(dir, kept, ctx.work);
      return kept;
    } catch { /* the answer itself is what counts */ }
  }
  // Whether the component says that it has no such job: with the code for it (<component>.unknown_job), or in the way the
  // module knows. A refused cancel of a finished job is no such answer.
  const unknownJob = async (module, root, id, result) => result?.ok === false && result.executed !== false &&
    (/(?:^|[._])unknown_job$/.test(String(result.code||'')) || !!await module.disowns?.(result, root, id));
  // The component does not know this job (any more). A record that waits for its end stops waiting. 'unknown' is no end:
  // should the component find the job again, its answer still counts. A record that failed or was cancelled keeps its end,
  // and that is what the thread hears. A delivery is not repeated on the word of a component that knows nothing of it.
  async function forgotten(module, dir, row) {
    const old = await read(dir, row.run + '.json');
    if (!old || old === damaged || delivered(old)) return undefined;
    return HyperLinkThreads.pending.includes(old.state) ? await put(module, dir, { ...row, state: 'unknown' }) : old;
  }
  // Whether the receipt belongs to this studio: the list of its job names the same files, or they lie there.
  const proven = async (module, root, row) => module.adopts && root ? !!row.artifacts?.length && await module.adopts(row, root) : await lie(root, row);
  // Whether the files of a receipt really lie in this studio, byte for byte.
  async function lie(root, row) {
    if (!root) return false;
    for (const a of row.artifacts||[]) {
      const at = a.bytes <= HyperLinkFiles.limit && await HyperLinkFiles.inStudio(root, a.path).catch(() => null);
      if (!at || at.st.size !== a.bytes || (await HyperLinkFiles.digest(at.file)).sha256 !== a.sha256) return false;
    }
    return !!row.artifacts?.length;
  }
  // What a thread was told about a job. While the job goes on the thread is not finished (04jh, 11g wakes it at the end).
  // Only its own submissions count, or a job it asked about that no other thread waits for, as after a restart.
  // `unheard`: the thread submitted the job and never saw the answer.
  function threadHeard(ctx, module, row, {submits=false, args, client, unheard=false}={}) {
    // What a person began at the page is nothing the thread waits for or tells about.
    if (!row || !module.statusTool || !module.jobId(row.jobId) || !ctx?.session?.id || ctx.byPerson) return;
    const thread = String(ctx.session.id), {waits, pending} = HyperLinkThreads;
    if (!unheard) HyperLinkThreads.result(ctx, module, row);
    if (!unheard && !pending.includes(row.state)) HyperLinkThreads.settle(thread, module.id, row.jobId);
    else if (submits || waits(module.id, row.jobId, thread) || !waits(module.id, row.jobId)) HyperLinkThreads.wait(ctx, {module, row, args, client, submits});
  }
  // Claude Code and Kimi Code can also run a component themselves. Then only the events of their session show what it
  // answered. names: how the tool may be called there (mcp__<server>__<tool>).
  const overheard=(names,input,content,ctx)=>HyperLinkThreads.hear(ctx.session?.id,writeOverheard(names,input,content,ctx));
  async function writeOverheard(names, input, content, {session, config, workingDir}) {
    if (!session || !enabled(config)) return;
    const m = names.map(name => /^mcp__(toolbox-[a-z0-9-]{1,40})__([A-Za-z0-9_.-]{1,64})$/.exec(String(name||''))).find(Boolean);
    const found = m && moduleFor(m[1], config), ctx = {session, workingDir}, entry = found && entryFor(found.module, config, ctx);
    if (!entry || !mcpToolAllowed(entry, m[2])) return;
    const inner = Array.isArray(content?.content) ? content.content : content;
    const blocks = Array.isArray(inner) ? inner : [{ type: 'text', text: typeof inner === 'string' ? inner : JSON.stringify(inner?.structuredContent || inner || '') }];
    if (blocks.reduce((n, b) => n + String(b?.text||'').length, 0) > 4*1024*1024) return;
    const result = normalizeMcpToolResult({ content: blocks }), {module} = found, client = mcpClients.get(m[1]);
    const toolRow = tool => toolOf(module, tool, {component:found.component,tools:client?.tools}), role = toolRow(m[2])?.role;
    const kept = await note({module, entry, toolRow, name: m[2], args: input, result, ctx, config});
    // The engine saw this answer, recorded or not. Whether its job ends can only be found out later over a state file or
    // a connection of the workbench itself.
    const state = settled(result)?.state, row = kept || (role !== 'cancel' && over(settled(result)) && module.jobId(result.id) ? {jobId: result.id, state} : null);
    if (row && ['submit','status','cancel'].includes(role) && (module.localState || client && !client.dead || !HyperLinkThreads.pending.includes(row.state)))
      threadHeard(ctx, module, row, {submits: role === 'submit', client});
  }
  // Before a submission is sent away: is the card really taken? Asks each declared component once about its own job. A
  // built-in module is never asked for another thread, its state file is read instead (localState). Only whether the
  // job ended is used. True when something became free.
  async function askHolders() {
    let free = false;
    await Promise.all([...pendingGpu].filter(([,owner]) => !owner.guarded && owner.heard).slice(0,8).map(async ([key,owner]) => {
      const {module} = owner, now = mcpClients.get(owner.server), alive = now && !now.dead ? now : null;
      if (module.source !== 'declared') {
        const state = await module.localState?.(owner.root, {jobId:owner.id,profile:module.id,state:'running'}).catch(() => undefined);
        if (state && heard(key, {ok:true,state})) free = true;
        return;
      }
      // Its program is gone and so is the work it did. One that leaves work behind has to take part in ruyi.compute.v1.
      if (!alive) { pendingGpu.delete(key); free = true; return; }
      if (Date.now() - (owner.asked||0) < 2000) return;
      owner.asked = Date.now();
      // Switched off, or without a status tool, it cannot be asked. That counts as no answer.
      const config = await readConfig(), entry = entryFor(module, config, {}), late = Symbol();
      const listen = async result => {
        const freed = heard(key, result, alive !== owner.client);
        if (freed && over(result)) await owner.tell(result, config);
        return freed;
      };
      const asking = entry && mcpToolAllowed(entry, module.statusTool) ? ask(alive, module, owner.id).catch(() => null) : Promise.resolve(null);
      const said = await Promise.race([asking, wait(4000).then(() => late)]);
      if (said !== late) { if (await listen(said)) free = true; return; }
      // Nobody waits longer than that. An answer that comes later still ends the silence.
      if (heard(key, null)) free = true;
      void asking.then(result => result && pendingGpu.get(key) === owner && listen(result)).catch(() => {});
    }));
    return free;
  }
  // A tool was stopped while the component still works on jobs, perhaps of other threads. Its program goes on until the
  // last job has ended. If the stopped call never answered by then, the program is ended (04 retire).
  async function endWhenFree(client, module) {
    if (client.watched) return;
    client.watched = true;
    try {
      while (!client.dead && client._abandoned?.size && (client.openJobs?.size || client.submitting > 0)) {
        for (const id of [...client.openJobs || []]) if (!client.dead) await ask(client, module, id).catch(() => null);
        if (client.openJobs?.size || client.submitting > 0) await new Promise(resolve => { setTimeout(resolve, jobCheckMs).unref?.(); });
      }
      if (!client.dead) client._retireWhenIdle?.();
    } finally { client.watched = false; }
  }
  const jobCheckMs = Number(process.env.RUYI_HYPERLINK_JOB_CHECK_MS) || 15000;
  // Which jobs a component has accepted and not ended, by its own words. Its program must not be ended meanwhile.
  function track(client, module, id, result) {
    if (module.source !== 'declared' || !module.jobId(id)) return;
    if (['running','cancelling'].includes(result?.state)) (client.openJobs ||= new Set()).add(id);
    else if (over(result)) client.openJobs?.delete(id);
  }
  // Asks for one job in the name of the workbench. Nobody sees the answer.
  async function ask(client, module, id, part) {
    const row = module.tools.get(module.statusTool);
    if (!row || !client.tools?.some(t => t.name === row.name)) return null;
    const said = await client.callTool(row.name, {[row.id]:id,...(row.wait?{[row.wait]:0}:{}),...part}, undefined, {meta:HyperLinkFindings.wish});
    const result = said && typeof said === 'object' && (said.id === undefined || said.id === id) ? ending(module, settled(said)) : null;
    track(client, module, id, result);
    return result;
  }
  // ---- jobs whose turn is over ----
  // A turn can end before its job, and then nobody asks for the result any more. Two do instead: the page when it is
  // looked at, and the thread itself, which is woken once (11g). Both ask the component over the connection that is there,
  // with the status tool only. Nothing is started, submitted or cancelled for it, and one job has one question at a time.
  const span = (name, usual) => { const n = Number(process.env[name]); return n > 0 ? n : usual; };
  const askWaitMs = span('RUYI_HYPERLINK_ASK_WAIT_MS', 3000), askAgainMs = span('RUYI_HYPERLINK_ASK_AGAIN_MS', 15000);
  // A state file that says 'running' for so long without being written, or that is not there, proves nothing: the worker
  // may be dead. Then the component is asked, at this pace. Without a connection the file is believed ten times as long.
  const staleMs = span('RUYI_HYPERLINK_STALE_MS', 3*60000);
  const asking = new Map(), noting = new Map(), lately = new Map();
  function connection(module, entry) {
    const client = mcpClients.get(module.server);
    return client && !client.dead && mcpClientFingerprints.get(module.server) === mcpEntryFingerprint(entry) && module.statusTool &&
      mcpToolAllowed(entry, module.statusTool) && mcpToolAllowed(client, module.statusTool) && client.tools?.some(t => t.name === module.statusTool) ? client : null;
  }
  // One at a time for each key, for everybody who wants it meanwhile. It goes on when the request or the turn that wanted
  // it has ended, so it runs apart from them, and announced: while work data is moved nothing is written behind its back.
  function shared(map, key, work) {
    if (!map.has(key)) map.set(key, {since: Date.now(), end: HyperLinkThreads.outside(async () => {
      const hooks = typeof WorkDataMaintenanceHooks !== 'undefined' ? WorkDataMaintenanceHooks : {};
      try { return hooks.fresh ? await hooks.fresh('hyperlink-ask', work) : await work(); } catch { return null; }
    }).finally(() => map.delete(key))});
    return map.get(key).end;
  }
  const questionOf = ({module, id, part}) => [module.server, id, JSON.stringify(part||0)].join('|');
  const recordOf = job => questionOf(job) + '|' + job.dir;
  // Since when somebody asks about this job, or writes the answer down, right now. To join them costs no further question.
  const underway = job => (noting.get(recordOf(job)) || asking.get(questionOf(job)))?.since;
  // Resolves to {result, row, client}: what the component said and the record of it in this project. `dir` is the folder of
  // its records, two threads may spell the project itself differently. The same job can have a record in two projects: one
  // question, two records. While an answer is being written down the question is over already, and the record is what
  // everybody waits for.
  function learn(job) {
    const {module, component, entry, id, part, ctx, config} = job, client = connection(module, entry), told = noting.get(recordOf(job));
    if (told) return told.end;
    if (!client) return null;
    const question = shared(asking, questionOf(job), async () => {
      const asked = Date.now(), said = await ask(client, module, id, part), {root, identity} = studioOf(module, entry);
      const result = said && await unknownJob(module, root, id, said) ? {...said, code: 'unknown_job'} : said;
      if (result && (over(result) || ['running','cancelling'].includes(result.state))) heard(identity + '/' + id, result);
      return result && {result, asked};
    });
    return shared(noting, recordOf(job), async () => {
      const said = await question;
      if (!said) return null;
      const toolRow = tool => toolOf(module, tool, {component,tools:client.tools}), status = toolRow(module.statusTool);
      const row = await note({module,entry,toolRow,name:module.statusTool,args:{[status.id]:id,...part},result:said.result,ctx,config,asked:said.asked,own:true});
      return {result:said.result, row, client};
    });
  }
  // The arguments that ask about the part of a job this record stands for.
  const partOf = (module, row) => { for (const suffix of module.suffixes||[]) if (row.run === short(row.identity + '/' + row.jobId + suffix)) return module.asPart?.(suffix); };
  // What the component's own files say about a job: {ended} with the state they end in, {at} when they were last written.
  // Without such files (or a component that has none) nothing.
  async function filesSay(module, root, id) {
    if (!module.localStatus) return {};
    const told = await module.localStatus(root, id);
    return told ? {told:true, at:told.at, words:told.words, ended: over({state:told.state}) ? told.state : ''} : {};
  }
  // The records of this project that still wait for an end, newest first: `ended` by the files of the component, or
  // `quiet` when those say nothing (new) any more. A component without such files is quiet from the start, except for a
  // submission that may still be on its way.
  async function unfinished(open, rows) {
    const list = [...rows.values()].filter(row => row !== damaged && row.jobId && HyperLinkThreads.pending.includes(row.state) && open.visible(row))
      .sort((a,b) => (b.updated||0)-(a.updated||0)).slice(0, 64);
    return await Promise.all(list.map(async row => {
      const {module,studio,limited} = open.get(row.profile), {ended='',at=0} = studio ? await filesSay(module, studio.root, row.jobId) : {};
      return {row, module, ended, limited, quiet: !ended && (!module.localStatus && row.state !== 'submitting' || Date.now() - Math.max(at, row.updated||0) > staleMs)};
    }));
  }
  // The page looks at the project: a component whose own files say that a job ended is asked for the result, one whose
  // files are silent is asked now and then. The page waits a moment, a later answer is still written down. Returns what
  // was read, so the page reads the folder once.
  // Several pages look at the same time. The one that comes second asks nothing, but it waits for the question of the
  // first until the answer is written down. The moment counts from the question, so a component that hangs does not hold
  // every look again. And the rows are older than all this: another page, the thread or a model may have written down an
  // end since the scan. So at last every record that was open then is read again, asked about or not.
  async function catchUp(open, dir, ctx, config) {
    const names = await fsp.readdir(dir), rows = await open.scan(dir, names), waiting = await unfinished(open, rows), due = [];
    let questions = 0;
    for (const {row,module,ended,quiet} of waiting) {
      const {component,entry,studio} = open.get(row.profile), key = dir + row.run;
      if (!studio || !entry || !ended && !quiet) continue;
      const job = {dir,module,component,entry,id:row.jobId,part:partOf(module,row),ctx:{session:ctx.session,workingDir:ctx.workingDir,projectDir:ctx.projectDir},config};
      const since = underway(job), pause = ended || !module.localStatus ? askAgainMs : Math.max(askAgainMs, staleMs/3);
      const asked = since || questions < 8 && Date.now() - (lately.get(key)||0) >= pause ? learn(job) : null;
      if (!asked) continue;
      if (!since) questions++;
      if (lately.size >= 4096) lately.clear();
      lately.set(key, Date.now());
      due.push(since ? Promise.race([asked, wait(Math.max(0, since + askWaitMs - Date.now()))]) : asked);
    }
    if (due.length) await Promise.race([Promise.allSettled(due), wait(askWaitMs)]);
    await Promise.all(waiting.map(async ({row:{run}}) => {
      const now = await open.read(dir, run + '.json').catch(() => null);
      if (now && now !== damaged) rows.set(run, now);
    }));
    return {names, rows, waiting};
  }
  // One look at a job that a thread left behind. {ended, state, row} when it is over, {running} while the component says
  // so, {gone} when this thread may not know any more, and {} for no answer. Without a connection only the state file of
  // the component tells, so there is an end without a checked record.
  async function lookAfter(job, config) {
    const found = enabled(config) ? moduleFor(job.server, config) : null, entry = found && entryFor(found.module, config, job.ctx);
    if (!entry) {
      // Its component was replaced by a version that waits for an update: nobody can be asked now, but the job is not forgotten,
      // and its own state file can still tell the end.
      const late = enabled(config) && componentsWaiting(config).find(c => c.id === job.module.component), known = late && toolboxMcpEntry(late);
      if (!known) return {gone:true};
      const {ended} = await filesSay(job.module, studioOf(job.module, known).root, job.id);
      return {waits:componentUpdateNote(late.id, config), ...(ended ? {state:ended} : {})};
    }
    const {module,component} = found, client = connection(module, entry), root = studioOf(module, entry).root, now = Date.now();
    const {told, at=0, ended, words} = await filesSay(module, root, job.id);
    // A question went unanswered. Until the component answers or writes its file again, silence is what there is.
    if (at > job.mute) job.mute = 0;
    if (module.localStatus && !ended) {
      const fresh = now - Math.max(at, job.since) < staleMs;
      if (!client) return told && now - at < staleMs*10 ? {running:true, words} : {};
      if (client === job.client && (fresh || now - (job.asked||0) < staleMs)) return job.mute ? {} : {running:true, words};
      job.asked = now;
    }
    const dir = await project(job.ctx).catch(() => '');
    const said = await learn({dir,module,component,entry,id:job.id,part:job.args,ctx:job.ctx,config}), result = said?.result;
    if (over(result)) return {ended:true, state: said.row?.state || result.state || 'unknown', row:said.row};
    if (['running','cancelling'].includes(result?.state)) {
      Object.assign(job, {client:said.client, mute:0});
      return {running:true, state:result.state, stage:result.stage, words: words ?? JSON.stringify([result.state, result.stage, result.progress])};
    }
    job.mute ||= now;
    return ended ? {state:ended} : {};
  }
  // The original, permission-checked bridge owns every submission. The host can
  // only query that exact job on the same connection, never resubmit or cancel.
  // A call that acts on the desktop first passes the stop key of the person (13by).
  const call = (client, bridge, input, ctx) => DesktopHandsHooks.around ? DesktopHandsHooks.around(bridge, input, ctx, given => callComponent(client, bridge, given, ctx)) : callComponent(client, bridge, input, ctx);
  async function callComponent(client, bridge, input, ctx) {
    const found = moduleFor(bridge.serverId, ctx?.config), module = found?.module;
    if (module?.source !== 'declared' || toolOf(module, bridge.toolName, {component:found.component,tools:client.tools})?.role !== 'submit') return answerCall(client, bridge, input, ctx);
    // The program also stays until the caller has the answer: a job of a second would otherwise end it before that.
    client.submitting = (client.submitting || 0) + 1;
    try { return await answerCall(client, bridge, input, ctx); }
    finally { client.submitting--; if (client._abandoned?.size) void endWhenFree(client, module); }
  }
  // What a call would really make, for the card that asks the user first (07 requestNativePermission). Nothing is started,
  // sent or spent here, and the component need not run. {job}: facts without a sentence, the page has the words. {refused}:
  // a step of a plan that is no longer valid, so nobody has to be asked. {digest}: goes along with the yes, and the call
  // sends only what stood on the card. release() has to be called once the user has answered: until then the plan is kept.
  // job.sent: the arguments a step of a plan really goes out with, the call itself only names the step.
  async function describe(bridge, input, ctx) {
    const found = moduleFor(bridge?.serverId, ctx?.config), module = found?.module, entry = module?.card && entryFor(module, ctx.config, ctx), name = bridge?.toolName;
    if (!entry) return null;   // a tool that nobody here knows has a card too, and it says so
    const {rlinkWait, rlinkBrief, rlinkWork, ...requested} = input && typeof input === 'object' ? input : {};
    const studio = studioOf(module, entry), tools = connected({module,entry}) || undefined, planned = rlinkBrief !== undefined;
    let args = requested, stage = '', about = '', dir = '';
    if (planned && uncontrolled(module, name, ctx)) return {refused:unstarted(uncontrolled(module, name, ctx))};
    if (enabled(ctx.config) && ctx.session) dir = await (planned ? project(ctx) : existingProject(ctx)).catch(() => '');
    // Whatever else is wrong with a step is told by the call.
    const release = planned ? HyperLinkTickets.hold(rlinkBrief?.id) : () => {};
    try {
      if (planned) {
        if (!dir) { release(); return null; }
        const step = await module.brief.open({dir,ctx,studio,read:studio.read,tools,offline:!tools}).submission(name,args,rlinkBrief);
        if (!step.ok) { release(); return {refused:{...step,step:'expired'}}; }
        ({expanded:args,stage='',about=''} = step);
      }
      const source = async file => {
        const id = dir && typeof file === 'string' && /^jobs[\\/]([a-f0-9]{32})[\\/]/.exec(file)?.[1];
        return id ? {id, rows:(await Promise.all(['',...(module.suffixes||[])].map(async suffix => studio.read(dir, await studio.runOf(dir,id,suffix)+'.json').catch(() => null)))).filter(delivered)} : null;
      };
      return {job:{...await module.card(name, args, {source,stage,about,entry}),...(planned?{planned,sent:args}:{})}, digest:agreedOn(bridge,args), release};
    } catch { release(); return null; }
  }
  const agreedOn = ({serverId,toolName}, args) => short(HyperLinkTickets.stable([serverId,toolName,args]));
  // Says in a result that nothing was started, and why: what it would make has 'changed', or the step of the plan has 'expired'.
  const unstarted = (failure, step = 'expired') => ({step, ...failure});
  const uncontrolled = (module, name, ctx) => (!enabled(ctx.config) || !ctx.session || ctx.restricted || !module.brief?.tools.has(name)) &&
    problem('brief', 'Controlled work needs the original visible project, session and tool.');
  // Says no when the user agreed to something else than these arguments (describe). Without a card there is nothing to compare.
  const notAgreed = (bridge, args, ctx) => !!ctx?.agreed?.digest && ctx.agreed.digest !== agreedOn(bridge, args) &&
    unstarted(problem('changed', 'What this call would make now is not what the user agreed to. Nothing was sent. Look at the plan again, then ask again.'), 'changed');
  // The step of a plan as it goes out now. Without ok it says why nothing is sent.
  async function controlledStep({module, entry, bridge, ctx, dir, studio, args, ticket, submits}) {
    let step;
    try {
      step = await module.brief.open({dir,ctx,studio,read:studio.read,tools:connected({module,entry})}).submission(bridge.toolName,args,ticket);
    } catch { step = problem('brief','Brief evidence unavailable. No work submitted.'); }
    if (!step.ok) return submits ? unstarted(step) : step;
    return notAgreed(bridge, step.expanded, ctx) || step;
  }
  // The records of a project that has some. Asking what a call would make must not begin a history.
  async function existingProject(ctx) {
    const dir = path.join(paths.data, 'hyperlink', sha(await fsp.realpath(ctx.projectDir || ctx.workingDir || ctx.session.cwd)));
    return (await fsp.lstat(dir)).isDirectory() ? dir : '';
  }
  async function answerCall(client, bridge, input, ctx) {
    const name = bridge.toolName, signal = ctx?.signal, server = bridge.serverId;
    const found = moduleFor(server, ctx?.config), module = found?.module;
    // A tool that the declaration leaves out is an ordinary MCP tool: Stop ends it, its answer goes through as it is, and
    // it does not matter whether the caller may use the status tool. The built-in modules answer for all their tools.
    if (module?.source === 'declared' && !toolOf(module, name, {component:found.component,tools:client.tools})) {
      const own = entryFor(module, ctx.config, {...ctx,rlinkDenied:undefined});
      if (!own || !mcpToolAllowed(own, name)) return problem('disabled', 'Toolbox component or tool disabled.');
      const result = await client.callTool(name, input, undefined, { signal, ask: ctx?.ask, stopped: ctx?.stopped });
      if (client.openJobs?.size && client._abandoned?.size) void endWhenFree(client, module);
      return result;
    }
    const entry = module && entryFor(module, ctx.config, ctx);
    // A connector of the user with the same id is not the component.
    if (!module || !entry && resolveExternalMcpServers(ctx.config).some(e => e.id === server && !e._toolbox)) return client.callTool(name, input, undefined, { signal, ask: ctx?.ask, stopped: ctx?.stopped });
    if (!entry || !mcpToolAllowed(entry, name)) return problem('disabled', 'Toolbox component or tool disabled.');
    const [clean,work]=HyperLinkNames.apart(input), { rlinkWait, rlinkBrief, ...requested } = clean || {};
    if (work) ctx={...ctx,work};
    let args=requested,managed;
    if (rlinkBrief === undefined && notAgreed(bridge, args, ctx)) return notAgreed(bridge, args, ctx);
    const toolRow = tool => toolOf(module, tool, {component:found.component,tools:client.tools});
    const {statusTool,cancelTool} = module, role = toolRow(name)?.role, submits = role === 'submit';
    const studio = studioOf(module, entry), launch = launchIdentity(entry), {identity} = studio, connection = connectionOf(client);
    const scope = ctx?.session?.id && short(JSON.stringify([identity,ctx.session.id,ctx.projectDir || ctx.workingDir || ctx.session.cwd]));
    const line = lineOf(module), what = module.noun || 'component';
    let refused, recheckJob, asked = 0;
    // Whether the grant and the connection still hold after a wait. A tracked call checks more, see below.
    let authorize = async () => {
      if (ctx.recheck) await ctx.recheck();
      const now = entryFor(module, await readConfig(), ctx);
      return !!now && launchIdentity(now) === launch && mcpToolAllowed(now, name) && !client.dead;
    };
    // The arguments that ask about one job.
    const about = (id, extra) => { const t = toolRow(statusTool); return { [t.id]: id, ...(t.wait ? { [t.wait]: 0 } : {}), ...extra }; };
    const rpc = async (tool, value, prepare) => {
      signal?.throwIfAborted();
      const spec = toolRow(tool), options = client.tools.find(t => t.name === tool)?.inputSchema?.properties;
      const cpuOnly = !!spec?.cpu && value?.[spec.cpu.argument] === spec.cpu.value &&
        Array.isArray(options?.[spec.cpu.argument]?.enum) && options[spec.cpu.argument].enum.includes(spec.cpu.value);
      const gpu = !!spec?.gpu && !cpuOnly;
      let slot = spec?.role === 'submit' ? await admitSubmission(module, ctx, gpu, connection, signal) : null;
      if (gpu && slot?.busy && recheckJob && ctx.canPoll() && !activeCalls.has(line)) {
        const stale = [...pendingGpu.values()].find(owner => owner.connection === connection &&
          owner.scope && owner.scope === scope && !owner.polls && (!owner.guarded || pendingGpu.size >= 64));
        if (stale) {
          refused = await recheckJob(stale.id);
          if (refused) return refused;
          slot = admit(line, ctx, gpu, connection.snapshot, module);
        }
      }
      if (gpu && slot?.busy && !activeCalls.has(line) && await askHolders()) slot = await admitSubmission(module, ctx, gpu, connection, signal);
      if (slot?.busy) { refused = slot.busy; return refused; }
      if (gpu) Object.assign(slot.owner,{connection,scope});
      const keyName = gpu ? module.keyOf(spec, options) : '';
      if (keyName && typeof value[keyName] === 'string' && idPattern.test(value[keyName])) slot.owner.anticipated = identity + '/' + module.keyed(value[keyName]);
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
      let left = false;
      const dispatch = async () => {
        const asks = ['status','cancel'].includes(spec?.role) ? value?.[spec.id] : undefined;
        const tracking = spec?.role === 'status' && pendingGpu.get(identity + '/' + asks);
        if (tracking) tracking.polls = (tracking.polls || 0) + 1;
        asked = Date.now();
        // An order on its way counts as work: nobody may end the program between the order and its answer (04 retire).
        const ordering = module.source === 'declared' && spec?.role === 'submit';
        if (ordering) client.submitting = (client.submitting || 0) + 1;
        try {
          const raw = await client.callTool(tool, value, undefined, ['submit','status'].includes(spec?.role) ? {meta:HyperLinkFindings.wish} : undefined);
          const result = ['submit','status','cancel'].includes(spec?.role) ? ending(module, settled(raw)) : raw;
          // Another question of this kind says nothing about the card.
          if (spec?.role === 'info' && result?.compute !== undefined) {
            connection.snapshot = result.ok ? computeSnapshot(result.compute) : null;
            // A job can predate our first authorized capability query.
            for (const owner of [...activeCalls.values(), ...pendingGpu.values()]) {
              if (owner.connection === connection) owner.guarded = !!connection.snapshot;
            }
          }
          // Only the status tool tells whether a declared job still runs. A refused or accepted cancel does not, and an
          // unclear answer to a question of somebody else is no silence either.
          if (asks !== undefined && result && (result.id === undefined || result.id === asks)) {
            const tells = spec.role === 'status' || !module.words;
            if (tells && (over(result) || ['running','cancelling'].includes(result.state))) heard(identity + '/' + asks, result);
            if (tells) track(client, module, asks, result);
          }
          if (spec?.role === 'submit' && result?.ok) track(client, module, result.id, result);
          if (result?.ok && module.jobId(result.id)) {
            const key = identity + '/' + result.id;
            if (gpu && ['running','cancelling'].includes(result.state) && slot.owner.terminal !== key) {
              Object.assign(slot.owner, { id: result.id, server, client, identity, root: studio.root,
                // The history learns the end too, whoever asked.
                tell: (answer, config) => note({module,entry,toolRow,name:statusTool,args:about(result.id),result:answer,ctx,config,asked:Date.now(),own:true}) });
              reserve(key, slot.owner);
              slot.owner.listed = !!ctx.session && enabled(ctx.config);
            }
            // Stop was pressed before the component answered, so nobody wrote the job down. note checks the settings of now.
            if (left && spec.role === 'submit' && ctx.session) {
              const kept = await note({module,entry,toolRow,name:tool,args:value,result,ctx,config:await readConfig(),own:true});
              threadHeard(ctx, module, kept, {submits:true, client, unheard:true});
            }
            if (asks !== undefined && asks === result.id && ['done','partial','failed','cancelled'].includes(result.state)) {
              // An interrupted submit can be resumed by its deterministic
              // ID before the original call returns a stale 'running' answer.
              const current = activeCalls.get(line);
              if (current?.anticipated === key) current.terminal = key;
            }
          }
          return result;
        } finally {
          if (tracking) tracking.polls--;
          if (ordering) { client.submitting--; if (client._abandoned?.size) void endWhenFree(client, module); }
          slot?.release();
        }
      };
      const out = await answer(dispatch(), signal);
      if (out === INTERRUPTED) left = true;
      return out;
    };
    const stopped = (id, extra) => problem('interrupted', 'Stopped waiting for the ' + module.name + '. Nothing was cancelled and the call may still '
      + 'complete in the ' + what + '. ' + (id ? 'Check job ' + id + (statusTool ? ' with ' + statusTool : '') + ' before repeating anything.' : 'Check its jobs before repeating the call.'),
      { ...(id ? { id } : {}), ...extra });
    const direct = async value => { const result = await rpc(name, value); return result === INTERRUPTED ? stopped(module.jobId(value?.id) ? value.id : '') : result; };
    if (rlinkBrief!==undefined && uncontrolled(module, name, ctx)) return uncontrolled(module, name, ctx);
    if (module.direct && Object.hasOwn(module.direct,name)) return module.direct[name]({direct,input,requested,client,entry,config:ctx.config});
    if (!['submit','status','cancel'].includes(role)) return direct(input);
    // A component that keeps the user's own words answers only the project it worked for. An id from elsewhere leaves no
    // record here either: a record opens the files of the job, see made().
    if (!submits && found.component.bundled && found.component.rules.storesText && enabled(ctx.config)) {
      const id = args[toolRow(name).id];
      const ours = async () => (await studio.records(await project(ctx), id)).some(row => row.state !== 'not_submitted');
      if (module.jobId(id) && !await ours().catch(() => false))
        return problem('not_found', 'This project has no such job. Its jobs: hyperlink {"action":"list","profile":"' + module.id + '"}.');
    }
    if (!enabled(ctx.config) || !ctx.session) return direct(args);
    if (ctx.restricted) {
      // A command-line engine asks through the workbench. It gets the plain answer and nobody waits for it, but the
      // project remembers the job.
      const since = Date.now(), result = await direct(args);
      const kept = await note({module,entry,toolRow,name,args,result,ctx,config:ctx.config,asked:since,own:true});
      threadHeard(ctx, module, kept || role !== 'cancel' && over(result) && module.jobId(args[toolRow(name).id]) && {jobId:args[toolRow(name).id],state:'unknown'}, {submits, client});
      return result;
    }
    const active = config => {
      const now = entryFor(module, config, ctx);
      return enabled(config) && now && launchIdentity(now) === launch && mcpClients.get(server) === client &&
        !client.dead && mcpClientFingerprints.get(server) === mcpEntryFingerprint(now);
    };
    if (!active(ctx.config) || !mcpToolAllowed(entry, name)) return problem('changed', 'Toolbox component changed. Refresh tools.');
    if (rlinkWait !== undefined && !bounded(rlinkWait, 300)) return problem('invalid_wait', 'Use 0–300 seconds.');
    const budget = rlinkWait ?? (submits ? 120 : 0);
    const properties = client.tools.find(t => t.name === name)?.inputSchema?.properties;
    // A component that takes a request key gives the job an id that is known before anything is sent.
    const keyName = submits ? module.keyOf(toolRow(name), properties) : '';
    let dir;
    try { dir = await project(ctx); } catch { /* the actual component is still usable */ }
    if (rlinkBrief!==undefined) {
      if (!dir || !ctx.canPoll?.(ctx.config) || !mcpToolAllowed(entry,statusTool) || !mcpToolAllowed(client,statusTool) ||
          !module.brief.ready(client) || name!==statusTool && !keyName)
        return problem('brief',module.brief.needs);
      managed=await controlledStep({module,entry,bridge,ctx,dir,studio,args,ticket:rlinkBrief,submits});
      if (!managed.ok) return managed;
      args=managed.expanded;
    }
    const minted = !!keyName && args[keyName] === undefined;
    if (minted) args[keyName] = crypto.randomBytes(16).toString('hex');
    const anticipated = keyName && typeof args[keyName] === 'string' && idPattern.test(args[keyName])
      ? module.keyed(args[keyName]) : submits ? null : args[toolRow(name).id];
    // A module can answer for a part of a job. That part has a receipt of its own.
    const part = module.scoped(name,args), suffix = part?.suffix || '';
    const filed = new Map();
    const file = async id => {
      if (dir && module.jobId(id) && !filed.has(id)) filed.set(id, await studio.identityOf(dir, id).catch(() => identity));
    };
    if (minted) filed.set(anticipated, identity);
    else if (typeof anticipated === 'string') await file(anticipated);
    const ownerOf = id => filed.get(id) || identity;
    const runFor = id => short(ownerOf(id) + '/' + id + suffix);
    const save = async row => {
      if (!dir) return { ...row, recorded: false };
      try {
        const kept = await put(module, dir, ctx.dragIntermediate ? { ...row, dragIntermediate: true } : row, false, asked); if (submits) await label(dir, kept, ctx.work);
        // The caller still gets everything the component measured, under the digest of the shortened record.
        return kept.reduced && kept.state === row.state ? inFull(row, kept) : kept;
      } catch { return { ...row, recorded: false }; }
    };
    const base = id => ({ schema, identity: ownerOf(id), profile: module.id, run: runFor(id), jobId: id, ...(submits ? { operation: name, ownJob: true, ...HyperLinkThreads.madeIn(ctx) } : {}) });
    const resume = (id, extra) => { const t = toolRow(statusTool); return { tool: statusTool, id, rlinkWait: 120, ...extra, ...(t.id !== 'id' ? { arguments: { [t.id]: id, rlinkWait: 120 } } : {}) }; };
    // The configuration may change during a long model operation. Recheck
    // both the tool grant and the launch details at every result boundary.
    let replaced = false;
    authorize = async polling => {
      let denied;
      replaced = false;
      try { if (ctx.recheck) await ctx.recheck(); } catch (error) { denied = { error }; }
      const current = await readConfig();
      if (denied) throw denied.error;
      if (active(current) && (!managed || dir && ctx.canPoll(current)) && (!polling || ctx.canPoll(current))) return true;
      const now = entryFor(module, current, ctx);
      replaced = enabled(current) && !!now && launchIdentity(now) === launch && !!statusTool && mcpToolAllowed(now, statusTool) &&
        !!ctx.canPoll?.(current) && (client.dead || mcpClients.get(server) !== client);
      return false;
    };
    // The component may have been restarted while several sessions waited. The job is their own and can go on, so name it.
    // Not when access was taken away: then the caller may not ask for it either.
    const revoked = () => replaced && module.jobId(anticipated)
      ? problem('changed', 'The ' + what + ' connection was replaced while waiting. The job may still run. Check job ' + anticipated + ' with ' + statusTool + ' before repeating anything.', { id: anticipated })
      : problem('changed', 'Permission or connection changed. The operation may have run. Do not retry blindly.');
    // Reconcile at most one older submission from this exact session, project
    // and connection. Never probe for voice, restricted callers or another
    // session; never expose the old result or submit on a revoked grant.
    const canAsk = () => !!statusTool && client.tools.some(t => t.name === statusTool) && mcpToolAllowed(client,statusTool);
    if (ctx.canPoll && canAsk() && mcpToolAllowed(entry,statusTool)) {
      recheckJob = async id => {
        if (!await authorize(true)) return problem('changed','Status access changed. Nothing was sent.');
        try { await rpc(statusTool,about(id)); } catch { /* retain the busy reservation */ }
        signal?.throwIfAborted();
        if (!await authorize(false)) return problem('changed','Permission changed. Nothing was submitted.');
      };
    }
    // Final pre-submit checks run before the write-ahead receipt, so a refused
    // or interrupted call never leaves a 'submitting' job that was not sent.
    signal?.throwIfAborted();
    if (!await authorize(false)) return problem('changed', 'Permission or connection changed before submission. Nothing was sent.');
    signal?.throwIfAborted();
    let result = await rpc(name, args, keyName && anticipated ? async () => {
      if (managed) {
        const failed=await managed.reserve();
        if (failed) return failed;
        // The step is already paid for. Say that it never ran, or the brief would look for its job forever.
        let allowed=false;
        try { allowed=await authorize(false); }
        finally { if (!allowed) await save({ ...base(anticipated), state: 'not_submitted' }); }
        if (!allowed) return unstarted(problem('changed','Access changed. Nothing was sent. This step of the brief is used up. Start a new brief.'));
      }
      const opening=await save({ ...base(anticipated), state: 'submitting' });
      if (managed && (opening.recorded===false || opening.state!=='submitting'))
        return unstarted(problem('brief',module.brief.stale));
      // An interrupt while the receipt was written means nothing is sent:
      // record that this submission never reached the component.
      if (signal?.aborted) {
        await save({ ...base(anticipated), state: 'not_submitted' });
        signal.throwIfAborted();
      }
    } : undefined);
    if (refused) return refused;
    if (result === INTERRUPTED) {
      // The request was sent, so a job may exist. Hand back its ID (a submission
      // with a request key knows it in advance) for a resume, never a resubmission.
      const id = module.jobId(anticipated) ? anticipated : '';
      if (!id || !statusTool || name === cancelTool) return stopped(id);
      return stopped(id, { pending: true, rlink: { schema, profile: module.id, run: runFor(id), jobId: id,
        ...(submits ? { state: 'submitting' } : {}), reason: 'interrupted', resume: resume(id) } });
    }
    // The component checked the request and created no job. There is nothing to look up, whatever happened to the grant.
    const declined = submits && module.refused(result) && (anticipated || module.source === 'declared');
    let allowed = false;
    try { allowed = await authorize(false); }
    finally { if (declined && anticipated) await save({ ...base(anticipated), state: 'not_submitted' }); }
    if (!allowed) return declined ? problem('changed', 'Permission or connection changed. Nothing was submitted.') : revoked();
    if (!result?.ok || !module.jobId(result.id) || (anticipated && result.id !== anticipated)) {
      if (declined) {
        return { ...result, hint: managed ? 'Nothing was submitted. This step of the brief is used up. Start a new brief, or leave out rlinkBrief.'
          : 'Nothing was submitted. Correct the request and send it again.' };
      }
      if (submits) {
        const run = anticipated ? runFor(anticipated) : crypto.randomBytes(16).toString('hex');
        const row = await save({ schema, identity: ownerOf(anticipated), profile: module.id, run, state: 'unknown', ...(anticipated ? { jobId: anticipated } : {}) });
        return { ...result, ok: false, rlink: HyperLinkFindings.brief(view(row), 8), hint: 'Check the job before retrying. No automatic resubmission.' };
      }
      // The component does not know this job (any more): nothing to wait for.
      if (!submits && module.jobId(anticipated) && await unknownJob(module, studio.root, anticipated, result)) {
        const kept = dir && await forgotten(module, dir, base(anticipated)).catch(() => null);
        threadHeard(ctx, module, kept || {jobId:anticipated,state:'unknown'});
      }
      return result?.ok ? problem('invalid_response', 'Wrong job identity.') : result;
    }
    const id = result.id;
    await file(id);
    // Whatever cuts the wait short from here on, the job is accepted and belongs to this thread.
    if (dir && submits && ['running','cancelling'].includes(result.state)) threadHeard(ctx, module, {run:runFor(id),jobId:id,profile:module.id,identity:ownerOf(id),operation:name,state:result.state}, {submits, client});
    const waitingSince = Date.now(), stop = waitingSince + budget * 1000;
    let lastStage, lastQueue, lastProgress, polled = false;
    let reason = 'wait_budget';
    while (result.state === 'running' || result.state === 'cancelling') {
      const queue = queueOf(module, result), stage = stageOf(module, result, queue), {progress} = progressOf(result);
      if (stage !== lastStage || queue?.ahead !== lastQueue?.ahead || queue?.lane !== lastQueue?.lane || progress !== lastProgress) {
        await save({ ...base(id), state: result.state, stage, ...(queue ? {queue} : {}), ...progressOf(result) });
        lastStage = stage;
        lastQueue = queue;
        lastProgress = progress;
      }
      // A plain 'queued' is also the normal acceptance response on an idle
      // studio. Only yield the implicit wait when there is actual work ahead.
      if (rlinkWait === undefined && submits && queue?.ahead > 0) { reason = 'queued'; break; }
      if (!budget || Date.now() >= stop || name === cancelTool) break;
      if (signal?.aborted) { reason = 'interrupted'; break; }
      if (!canAsk() || !ctx.canPoll || !ctx.canPoll()) { reason = 'status_unavailable'; break; }
      try {
        const config = await readConfig();
        if (!active(config) || !mcpToolAllowed(entry, statusTool) || !ctx.canPoll(config)) { reason = 'access_changed'; break; }
        if (ctx.recheck) await ctx.recheck();
        if (signal?.aborted) { reason = 'interrupted'; break; }
        if (!active(config) || !ctx.canPoll(config)) { reason = 'access_changed'; break; }
        // Stop waiting without turning a UI interrupt into a kill of the
        // component's process tree. Wait here, never in the component: it answers one
        // call after the other, and other sessions use the same connection.
        const next = await rpc(statusTool, about(id, part?.args));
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
    const {done,link,fault,changedFiles,row:told,wrongScope} = readAnswer(module, result, base(id), {toolRow,name,args,part,stage:lastStage,queue:lastQueue});
    if (wrongScope) return problem('scope','The requested integrity scope was not verified.');
    let row = told;
    if (dir && part && result.scope===part.name && result.state==='failed' && changedFiles) {
      // An auxiliary failure can leave verified main files intact. Failure to
      // verify the main files themselves revokes both views of those same bytes.
      try { await put(module,dir,{...base(id),run:short(ownerOf(id)+'/'+id),state:'invalid'},true); }
      catch { return problem('unavailable','Could not invalidate the master delivery.'); }
    }
    if (delivered(row) && !row.legacy && (name===statusTool || polled)) row.verifiedAt=Date.now();
    if (done && delivered(row)) Object.assign(row,module.verdict(row,result.result));
    const received = row.state, reread = !!row.verifiedAt;
    row = await save(row);
    if (dir) threadHeard(ctx, module, row, {submits, args:part?.args, client});
    // Older builds recorded a job again after each change of its launch command. A changed file holds for all of them.
    if (dir && received === 'invalid' && module.adopts) for (const copy of await studio.records(dir, id).catch(() => []))
      if (copy.run !== row.run && delivered(copy) && !!copy.scope === !!part)
        await put(module, dir, { ...base(id), identity: copy.identity, run: copy.run, state: 'invalid' }).catch(() => {});
    if (row.state !== received && row.state !== 'invalid' && !(delivered(row) && delivered(told))) return problem('stale_response', 'Engine state conflicts with the recorded terminal job.', {id, rlink: HyperLinkFindings.brief(view(row), 8)});
    const pending = ['running', 'cancelling'].includes(row.state);
    const rlink = { ...HyperLinkFindings.brief(view(row), 8), ...(pending ? { reason, ...(statusTool ? { resume: resume(id, part?.args) } : {}) } : {}) };
    const notes = advice(link);
    if (row.state === 'invalid') {
      const failed = link ? module.broken(link.checks, link.operation, link) : [];
      const why = failed.length ? 'The ' + what + ' reports a failed check: ' + failed.map(n => n + (notes.has(n) ? ' (' + notes.get(n) + ')' : '')).join(', ') + '.' :
        received === 'invalid' ? done ? fault ? 'The report of the component is not usable: ' + fault : 'The report of the ' + what + ' contradicts itself.' : 'A file of this job is missing or was changed.' :
        reread ? 'The ' + what + ' now reports another result than the recorded delivery.' : 'A change was seen in this job before.';
      return problem('invalid', why + ' Do not use this result. Restore the original files and call ' + (statusTool||'the component') + ' with this id' + (module.recovery?.(part)||'.'), { id, state: row.state, rlink });
    }
    if (row.state === 'unknown') return problem(row.state, 'Receipt is incomplete or changed. Recheck the ' + what + ' job.', { id, state: row.state, rlink });
    if (link) module.enrich(rlink, row, link, result);
    if (managed) {
      const receipt=managed.receipt(row,pending?{reason,resume:rlink.resume}:{},pending);
      if (!managed.advance || row.recorded===false) return module.outcome(receipt,row,notes);
      let next;
      try { next=await managed.advance(receipt); } catch { next=receipt; }
      return await authorize(false)?module.outcome(next,row,notes):revoked();
    }
    return module.outcome({ ...module.unrepeated(result, row), ok: row.state === 'done' || pending, rlink,
      ...(pending ? { pending: true, hint: 'Job accepted, not delivered. Resume by ID. Do not resubmit.' } : {}) },row,notes);
  }

  // ---- reading and choosing ----
  const trackChains = new Map(), trackName = /^[a-z][a-z0-9_-]{0,39}$/;
  // Reading aids that hold for every module. The module that has a guide puts them in its own order.
  const help = {
    projectActions:['graph','impact','timeline','patch','rebuild','library','tracks','plans','plan','media','align','suggest','brief'],
    sync:'For 2–24 explicit points use suggest with suggestion {mode:anchors,cueLayer,anchors:[{motionIndex,sourceFrame,cueIndex,edge:start|end,offsetMs?}],toleranceMs?}. Preview one time shift per clip and the worst residual. Save only by proposalId on that revision. For 16-bit PCM WAV up to 120s, file_read hyperlinkAsset can estimate sound activity (energy). Neither activity nor decoder chunks identify words or speakers.',
    selectionTransfer:{via:'project panel',schema:'ruyi.hyperlink.selection.v1',maxAssets:48,mediaIncluded:false},
    localAssets:'file_read hyperlinkAsset=true',
    exactFrames:{ tool: 'file_read', as: 'image', videoMode: 'frames', max: 24 },
    alignment:'Preview align with track, revision, anchor {motionIndex,sourceFrame,cueLayer,cueIndex,edge:start|end,offsetMs?,move:motion|cue}. Save via hyperlink_select preserveLayers + anchor. Chunks are not word timestamps, precision=word is.',
    plans:'hyperlink_select planFrom saves a plan without changing a track. Inspect planId to resume. Require separate authorization for editor work.',
  };
  // What a model needs to know about components that only have a declaration.
  function declaredHelp(open) {
    const rows=[...open.rows.values()].filter(row=>row.module.source==='declared' && row.identity);
    return rows.length?{components:rows.map(row=>({profile:row.module.id,name:row.module.name,tools:offered(row).filter(name=>row.module.tools.has(name)),
      status:row.module.statusTool||undefined,files:row.module.files?.master,clock:row.module.clock?.unit})),
      componentHelp:'Call submit tools directly, the host waits. Resume a pending job by the status tool with rlinkWait. List work with action=library profile=<component>. action=file ref=<ref> gives the local path. An answer with segmentCount left its times out: action=observe run=<run> startMs endMs reads them. Place files with hyperlink_select layers.'}:{};
  }
  // Installed components that cannot be used until one side is updated: said here, so that nobody goes looking for them.
  function waitingForUpdate(config) {
    const waiting=scanToolboxComponents().map(c=>componentUpdateNote(c.id,config)).filter(Boolean);
    return waiting.length?{waitingForUpdate:waiting}:{};
  }
  function capabilities(args,open,config) {
    const persistence=true, version='2.0.0';
    const profiles=[...open.rows.values()].filter(row=>row.identity && !row.module.quiet?.(config)).map(row=>row.module.id);
    const about={schema,version,persistence,profiles,help,open,offered};
    const all=[...open.rows.values()].filter(row=>row.module.guides), guides=all.filter(row=>row.identity);
    const query=typeof args.query==='string' && args.query.trim()?args.query:'';
    for (const row of guides) if (Object.hasOwn(row.module.guides,query)) return {...row.module.guides[query]({...about,row}),...(query===''||query==='summary'?{...declaredHelp(open),...waitingForUpdate(config)}:{})};
    const absent=query && all.find(row=>Object.hasOwn(row.module.guides,query));
    const waits=absent && componentUpdateNote(absent.module.component,config);
    if (waits) return problem('disabled',waits,{profiles});
    if (absent) return problem('disabled',absent.module.name+' is not available here. It is not installed, switched off or not allowed in this thread.',{profiles});
    if (query) return problem('query','There is no guide with this name. Use one of queries, or omit query for the full guide.',
      {queries:guides.flatMap(row=>Object.keys(row.module.guides)).filter(Boolean)});
    return {ok:true,schema,version,persistence,...help,profiles,...declaredHelp(open),...waitingForUpdate(config)};
  }
  // The table itself, for the page.
  function modules(open) {
    return {ok:true,schema,contract:RuyiHyperLinkModules.contract,modules:RuyiHyperLinkModules.list(scanToolboxComponents()).map(({module,component,errors,warnings})=>{
      if (!module) return {id:component.id,name:component.name,nameEn:component.nameEn,source:'declared',available:false,component:component.id,version:component.version,panel:null,
        halves:[],clock:null,timeline:false,roles:[],tools:[],statusTool:null,cancelTool:null,errors,warnings};
      const row=open.get(module.id), live=connected(row), names=new Set(offered(row)), tools=new Map(module.tools);
      for (const t of live||[]) { const known=toolOf(module,t.name,{component,tools:live}); if (known) tools.set(t.name,known); }
      const roles=(module.roles||[...(module.files?.master||[]).map(type=>({role:'master',type})),...(module.files?.preview||[]).map(type=>({role:'preview',type}))])
        .map(({role,type})=>({role,type,kind:kindOf(module,{type})}));
      const missing=live && module.source==='declared'?[...module.tools.keys()].filter(name=>!live.some(t=>t.name===name))
        .map(name=>({field:'tools.'+name,code:'missing_tool',message:'The connected component has no tool with this name.'})):[];
      return {id:module.id,name:module.name,nameEn:module.source==='declared'?component?.nameEn:undefined,source:module.source,available:!!row?.identity && !row.away,...(row?.limited?{limited:true}:{}),...(row?.away?{away:true}:{}),component:module.component,version:component?.version||'',panel:module.panel,
        halves:module.halves,clock:module.clock||null,timeline:module.halves.includes('files') && (!!module.clock || roles.some(r=>['audio','video'].includes(r.kind))),roles,
        tools:[...tools.values()].map(t=>({name:t.name,role:t.role==='query'?'info':t.role,gpu:!!t.gpu,paid:!!t.paid,network:!!t.network,...(t.native?{native:true}:{}),offered:t.native?!!row?.identity:names.has(t.name)}))
          .sort((a,b)=>a.name.localeCompare(b.name)),
        statusTool:module.statusTool,cancelTool:module.cancelTool,errors,warnings:[...warnings,...missing]};
    })};
  }
  const needsIndex=args=>['library','list','impact','graph','media','rebuild'].includes(args.action) ||
    args.action==='brief' && !args.brief?.id && args.brief?.costs===undefined ||
    args.action==='compare' && (args.ref || args.otherRef);
  // The delivered files of this project that a module may list: newest first, one page at a time.
  async function mediaPage({args,names,ctx,lookup,of,counted}) {
    const media=[];
    for (const name of names) {
      ctx.signal?.throwIfAborted();
      if (!/^[0-9a-f]{32}\.json$/.test(name)) continue;
      const row=await lookup(name.slice(0,32));
      if (!delivered(row) || row.legacy) continue;
      const module=of(row.profile);
      for (const a of row.artifacts) {
        if (!a.sha256 || !module.media(row,a)) continue;
        media.push({ref:a.ref,type:a.type,sha256:a.sha256,updated:row.updated,profile:row.profile,
          durationMs:a.durationMs??row.timeline?.durationMs??null,precision:row.timeline?.precision||(a.type==='subtitle'?'cue':'declared'),
          cueCount:row.timeline?.segments?.length??0});
      }
    }
    const offset=bounded(args.offset,1e6)?args.offset:0;
    return counted({ok:true,schema,cached:true,items:media.sort((a,b)=>b.updated-a.updated || a.ref.localeCompare(b.ref)).slice(offset,offset+20),
      offset,total:media.length});
  }
  const canStopJob=(row,component)=>!!row.jobId && HyperLinkThreads.pending.includes(row.state) && row.state!=='cancelling' && !component.limited &&
    !!connected(component)?.some(tool=>tool.name===component.module.cancelTool && mcpToolAllowed(component.entry,tool.name));
  function threadShelf(page,shelf,open,id) {
    const own=new Set(shelf.work.series().filter(v=>v.thread===id).map(v=>v.row.run));
    const status=HyperLinkShelf.underWay(page,row=>own.has(row.run),{of:open.of,visible:open.visible,...shelf});
    for (const item of [...status.making||[],...status.failed||[]]) {
      const component=open.get(item.profile);
      item.able=!!component?.entry && !component.limited && !component.away;
      item.canStop=item.able && canStopJob(item,component);
    }
    for (const {module,entry,identity,limited} of open.rows.values()) if (module.startFlag) status[module.startFlag]=!!entry && !!identity && !limited;
    const series=shelf.series().filter(v=>v.here);
    for (const item of series) if (open.get(item.profile)?.limited) item.limited=true;
    return {ok:true,series,...status};
  }
  async function inspect(args, ctx, config, select = false) {
    if (!enabled(config)) { HyperLinkIndex.clear(); HyperLinkTickets.clear(); return problem('disabled', 'HyperLink unavailable for this context.'); }
    ctx?.signal?.throwIfAborted();
    const open = access(config, ctx), {of} = open;
    if (!select && args.action==='capabilities') return capabilities(args,open,config);
    if (!select && args.action==='modules') return modules(open);
    // An action that only one module has. A named profile decides, otherwise the first module that has it.
    const special = (action, profile) => [...open.rows.values()].find(({module}) =>
      module.actions && Object.hasOwn(module.actions,action) && (!profile || module.id===profile)) || null;
    if (!select && args.action==='studio' && ctx.recheckProject) return special('studio').module.actions.studio({args,ctx,config,row:special('studio')});
    try {
      const dir = await project(ctx);
      // Only the route of the page brings this check along (13b). A model's own question asks no component.
      const page = !!ctx.recheckProject && !select && ['library','list'].includes(args.action) ? await catchUp(open, dir, ctx, config) : null;
      if (ctx.recheckProject && (select?args.work?.edition!==undefined:args.action==='library' && args.series===true)) ctx={...ctx,series:true};
      const {visible} = open, known = open.read, scan = names => open.scan(dir,names);
      const jobRun = (module,id,suffix) => { const studio=open.get(module.id)?.studio; return studio?studio.runOf(dir,id,suffix):short(''); };
      const unreadable = new Set();
      const summary=!select && needsIndex(args);
      const names=page?page.names:summary?await fsp.readdir(dir):null;
      const index=page?page.rows:summary?await scan(names):null;
      const endings=new Map(page?page.waiting.map(({row,ended})=>[row.run,ended]):[]);
      const lookup = async id => {
        if (typeof id !== 'string' || !idPattern.test(id)) return null;
        const row = index?index.get(id):await known(dir, id + '.json');
        if (row === damaged) { unreadable.add(id); return null; }
        if (row?.run!==id || !visible(row)) return null;
        if (['inspect','graph','list'].includes(args.action) && ['submitting','running','cancelling'].includes(row.state)) {
          const {module,studio} = open.get(row.profile), terminal = studio && (endings.get(id) ?? await module.localState?.(studio.root,row));
          if (terminal) return {...row,execution_state:terminal,awaitingVerification:true};
        }
        return row;
      };
      // Skipped damaged receipts and selection heads are counted, never named
      // or parsed further.
      const counted = result => unreadable.size && result?.ok ? { ...result, unreadable: unreadable.size } : result;
      const readHead = async (prefix, revision) => {
        const name = prefix + revision + '.json';
        const head = await runKeyedChain(trackChains, path.join(dir, prefix), () => known(dir, name));
        if (head === damaged) unreadable.add(name);
        return head;
      };
      // Where a layer lies on this computer, without reading it.
      const place=async (row,a)=>(await placeOf(open,row,a,ctx).catch(()=>null))?.file;
      const timeline=(layers,options,saving)=>HyperLinkTimeline.timeline(layers,lookup,options,{of,place},saving);
      const align=(layers,anchor,measureOnly)=>hyperlinkAlignment(layers,anchor,lookup,of,measureOnly);
      const drafts=Object.assign({},...[...open.rows.values()].map(row=>row.module.drafts||{}));
      const suggest=(head,revision,params)=>hyperlinkCuePlan(head,args.track,revision,params,lookup,{of,align,drafts});
      const inventory=async()=>Array.from((await scan(await fsp.readdir(dir))).values()).filter(visible);
      const transfer=()=>createHyperLinkTransfer({ctx,lookup,timeline,align,inventory,jobRun,of});
      const catalog=()=>createHyperLinkCatalog({dir,ctx,lookup,visible,read:known,trackChains,of}), book=bookOf({dir,ctx,rows:index,files:names,scan,catalog,visible,of});
      if (select && (args.catalog!==undefined || args.work!==undefined || args.putAway)) return args.putAway?catalog().putAway(args):catalog().save(args,book);
      // What a module gets to answer its own actions.
      const desk=row=>({args,ctx,config,dir,names,lookup,catalog,book,of,row,studio:row.studio,read:known,tools:connected(row),jobRun});
      const missing = () => problem('not_found', 'No visible receipt in this project.', {
        nextActions:['Check the current workspace and enabled studio. Use hyperlink action=list or '+(special('library')?.module.statusTool||'the status tool')+' with the engine job ID.']
      });
      if (!select && ['brief','compose','patch'].includes(args.action)) {
        const row=special(args.action);
        if (!row) return problem('action','Unknown operation.');
        return counted(await row.module.actions[args.action](desk(row),missing));
      }
      if (!select && args.action==='rebind') return counted(await transfer().rebind(args));
      const planner=()=>createHyperLinkPlanner({dir,read:known,jobRun,visible,lookup,ctx,of});
      if (!select && ['plan','plans'].includes(args.action)) return counted(await planner().inspect(args));
      if (!select && (args.action==='library' || args.action==='compare' && (args.ref || args.otherRef))) {
        if (page && ctx.series && args.threadOnly===true) return threadShelf(page,await book(),open,ctx.session.id);
        const profile=args.action==='library'?args.profile:(await lookup(parseRef(args.ref)?.[1]))?.profile;
        const own=special('library',profile), named=open.get(profile);
        if (args.action==='library' && profile!==undefined && !named) return problem('not_found','No component with this profile is enabled here.');
        // Without a name: the library of the module that has one. Where that component is missing, whatever else was made here.
        const plain=named && !own || profile===undefined && args.action==='library' && !own?.identity;
        const reply=await (plain?HyperLinkTimeline.shelf(row=>named?row.profile===profile && named.module:of(row.profile),names,lookup,args,ctx,await book()):
          own.module.actions.library(desk(own)));
        const still=page && args.action==='library' && reply?.ok && HyperLinkShelf.underWay(page,row=>(!args.run || row.run===args.run) && (plain?!named || row.profile===profile:row.profile===own.module.id),{of,visible,...await book()});
        if (still && ctx.series) still.series=(await book()).series();
        return counted(still?{...reply,...still}:reply);
      }
      if (!select && args.action==='file') return await usableFile(args.ref);
      // The user takes the graphics card back from a job. Only the page can ask for it. The job itself goes on, or not.
      if (!select && args.action==='release') {
        const row=ctx.recheckProject && await lookup(args.run);
        if (!row?.jobId) return missing();
        return {ok:true,schema,run:row.run,jobId:row.jobId,released:pendingGpu.delete(row.identity+'/'+row.jobId)};
      }
      if (!select && args.action==='media') return await mediaPage({args,names,ctx,lookup,of,counted});
      if (!select && args.action==='tracks') {
        const tracks=[],latest=new Map();
        for (const file of await fsp.readdir(dir)) {
          const m=/^(track-[a-f0-9]{64}-)(\d{1,9})\.json$/.exec(file);
          if (m) latest.set(m[1],Math.max(latest.get(m[1])||0,Number(m[2])));
        }
        for (const [prefix,revision] of latest) {
          const head=await readHead(prefix,revision);
          if (!head || head===damaged || !visible(head) || typeof head.track!=='string' ||
              !trackName.test(head.track) || prefix!=='track-'+sha(head.track)+'-') continue;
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
          const { run, jobId, operation, profile, state, updated, stage, delivery, reason } = item, module = of(profile);
          const main = !module.rowsAsStored && delivered(item) && mainOf(module, item);
          latest.push({ run, jobId, operation, profile, state:item.awaitingVerification?item.execution_state:state, awaitingVerification:item.awaitingVerification, updated, stage:item.awaitingVerification?undefined:stage, delivery, quality_gate:item.quality_gate, scope:item.scope, artifacts: item.artifacts?.length || 0,
            ...(item.queue && !module.rowsAsStored?{queue:item.queue}:{}),...(item.progress!==undefined?{progress:item.progress}:{}),...(reason?{reason}:{}),...(item.cause?{cause:item.cause}:{}),
            ...(jobId && holds(item.identity+'/'+jobId)?{holdsGpu:holds(item.identity+'/'+jobId)}:{}),
            ...(main?{main:{ref:main.ref,sha256:main.sha256,kind:kindOf(module,main),type:main.type,name:main.name,durationMs:main.durationMs??item.timeline?.durationMs??undefined}}:{}) });
        }
        latest.sort((a,b) => b.updated-a.updated);
        const offset = bounded(args.offset, 1e6) ? args.offset : 0;
        return counted({ ok: true, schema, total:latest.length, items: latest.slice(offset,offset+20) });
      }
      if (!select && ['graph','impact','rebuild'].includes(args.action))
        return counted(await HyperLinkTimeline.graph(args,{dir,names:names||await fsp.readdir(dir),lookup,visible,ctx,readHead,of}));
      if (select || ['selected','timeline','align','export','suggest'].includes(args.action)) {
        if (typeof args.track !== 'string' || !trackName.test(args.track)) return problem('track','Use a lowercase track name.');
        const prefix = 'track-' + sha(args.track) + '-';
        // Keep the snapshot and publication in one queue per canonical project and track.
        // An active wx claim must not look like a crashed revision to another session.
        return await runKeyedChain(trackChains, path.join(dir, prefix), () => inspectTrack(prefix));
      }
      // The local file behind a reference, checked against its digest now.
      async function usableFile(ref) {
        const found=await resolveRef(lookup,ref);
        if (!found) return missing();
        const {row,a}=found, module=of(row.profile), target=module.soundOf?.(row,a)||a;
        const at=await placeOf(open,row,a,ctx,true);
        if (!at) return problem('file_missing','The file of this reference is gone, was changed or lies outside this project.',{ref,sha256:target.sha256});
        const kind=kindOf(module,target);
        return {ok:true,schema,ref,profile:row.profile,kind,type:target.type,mime:HyperLinkFiles.mimeOf(at.file,kind),bytes:at.st.size,
          sha256:target.sha256,name:path.basename(at.file),path:at.file};
      }
      async function inspectTrack(prefix) {
        ctx.signal?.throwIfAborted();
        const names = await fsp.readdir(dir);
        const revision = names.reduce((n,f) => f.startsWith(prefix) && /^\d{1,9}\.json$/.test(f.slice(prefix.length))
          ? Math.max(n, Number(f.slice(prefix.length, -5))) : n, 0);
        const requested = !select && args.revision !== undefined ? args.revision : revision;
        if (!bounded(requested,revision) || (!requested && revision)) return missing();
        if (select) await sweep(dir, names);
        const head = requested && await known(dir, prefix + requested + '.json');
        if (requested && !head) return missing();
        // An interrupted or damaged revision blocks only itself: reads report
        // it, and a new selection may still advance the track past it.
        if (head === damaged) {
          if (!select) return problem('damaged', 'This selection revision is unreadable. Select again to create a newer revision.', {revision:requested, latestRevision:revision});
        } else if (head && !visible(head)) return select && open.get(head.profile)?.studio ?
          problem('track','This name belongs to a selection of another studio. Use another track name.') : missing();
        if (!select && args.action==='export') return transfer().exportSelection(head,args.track,requested);
        if (!select && ['timeline','align','suggest'].includes(args.action)) {
          if (!head?.layers) return problem('timeline','This revision has no timeline. Save layers with hyperlink_select.');
          const primary=await lookup(head.run);
          if (!delivered(primary) || primary.digest!==head.digest) return problem('stale','Primary selection changed.');
          const view=await timeline(head.layers,args);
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
        const module = of(item.profile), retired = item.artifacts.find(a=>module.retired(a));
        if (retired) return problem('candidate',module.retired(retired,'selection'));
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
          const snapshot=await scan(names);
          const fromSnapshot=async id=>{
            const row=snapshot.get(id);
            if (row===damaged) unreadable.add(id);
            return row?.run===id && visible(row)?row:null;
          };
          const graph=await HyperLinkTimeline.graph({ref:args.planFrom,action:'plan_snapshot'},{dir,names,lookup:fromSnapshot,visible,ctx,of,
            readHead:(key,n)=>known(dir,key+n+'.json')});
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
          const previous=await known(dir,prefix+args.restoreRevision+'.json');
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
            if (!asset || !of(asset.row.profile).media(asset.row,asset.a) ||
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
          const plan=await timeline(proposed,{},true);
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
      const module = of(row.profile), {statusTool} = module;
      if (args.action === 'inspect') {
        if (reference && !row.awaitingVerification && row.artifacts?.[Number(reference[2])]?.ref!==args.ref)
          return problem('not_found','No such artifact in this visible receipt.',{run:row.run,state:row.state,jobId:row.jobId,
            nextActions:[row.jobId?'Call '+statusTool+' with this jobId, then inspect by run.':'Inspect by run to list current refs.']});
        const receipt=ctx.recheckProject?view(row):HyperLinkFindings.brief(view(row),24);
        if (module.graded && !receipt.quality_gate) Object.assign(receipt,module.verdict(row));
        if (row.awaitingVerification) return {ok:true,cached:false,execution_state:row.execution_state,
          quality_gate:'not_evaluated',receipt:{...receipt,state:row.execution_state,stage:undefined},recheck:statusTool,
          nextActions:[{tool:statusTool,arguments:{[module.tools.get(statusTool).id]:row.jobId,rlinkWait:0}}]};
        const own=await module.detail?.(receipt,row,args,desk(open.get(row.profile)));
        if (own) return own;
        return module.outcome({ ok:true,receipt,cached:true,recheck:row.jobId?statusTool||undefined:undefined },row);
      }
      if (args.action === 'compare') {
        const other = await lookup(args.other);
        if (!other || row.profile !== other.profile) return missing();
        const summarize = x => module.summary?.(x) || {run:x.run,state:x.state,delivery:x.delivery,checks:x.checks,timeline:x.timeline,
          masters:x.artifacts?.filter(a => a.role === 'master') };
        return { ok: true, cached: true, candidates:[summarize(row),summarize(other)] };
      }
      if (args.action === 'observe') {
        const own=module.observe?.(row,args);
        if (own) return own;
        const {durationMs,segments,precision}=row.timeline||{}, end=args.endMs??durationMs, start=args.startMs??0;
        if (!delivered(row) || !segments?.length) return problem('timing','This receipt has no times to look at.');
        if (!bounded(start,maxMs) || !bounded(end,maxMs) || start>=end) return problem('range','Use a nonempty interval in milliseconds.');
        return {ok:true,schema,cached:true,unit:'ms',requested:[start,end],precision,segments:segments.filter(s=>s.endMs>start && s.startMs<end),
          source:mainOf(module,row)?.ref};
      }
      return problem('action','Unknown operation.');
    } catch { return problem('unavailable','Project receipt storage unavailable.'); }
  }

  // The names of all works in one folder, read once for a request and only when they are wanted.
  function bookOf({dir,ctx:asked,rows,files,scan,catalog,visible,of}) {
    // The page brings the words of its thread along. For a model they are looked up in the same way: see `reader` in 04jbn.
    let book=null, ctx=asked.said || !asked.session?.id?asked:{...asked,said:rows=>RuyiHyperLink.said(asked.session,rows)};
    return ()=>book||=(async()=>{ const names=files||await fsp.readdir(dir); return HyperLinkShelf.names({rows:rows||await scan(names),files:names,catalog:catalog(),visible,of,ctx}); })();
  }
  // What the page asks for beside `inspect`: the small pictures of works, kept and read, and the names for records.
  async function forPage(args,ctx,config) {
    if (!enabled(config)) return problem('disabled','HyperLink unavailable for this context.');
    const open=access(config,ctx), dir=await project(ctx), {visible,of}=open, scan=names=>open.scan(dir,names);
    const lookup=async id=>{ const row=await open.read(dir,id+'.json'); return row && row!==damaged && row.run===id && visible(row)?row:null; };
    const face=HyperLinkShelf.faces.includes(args.face)?args.face:'light';
    if (args.records || args.action==='works') {
      const files=await fsp.readdir(dir), rows=await scan(files), catalog=createHyperLinkCatalog({dir,ctx,lookup,visible,read:open.read,trackChains,of});
      const book=await HyperLinkShelf.names({rows,files,catalog,visible,of,ctx}), works=[];
      for (const record of args.records || (Array.isArray(args.runs)?args.runs.slice(0,12).map(run=>({run})):[])) {
        const run=record?.run, row=rows.get(run);
        if (!row || row===damaged || !visible(row)) continue;
        const main=delivered(row) && row.artifacts.find(a=>of(row.profile).onShelf(a) && a.sha256), work=book.work(row,main);
        if (args.records) { if (work) record.work=work; continue; }
        const cover=main && await HyperLinkShelf.picture(dir,main.sha256,args.style,face), {limited}=open.get(row.profile);
        works.push({run,jobId:row.jobId,profile:row.profile,operation:row.operation,state:HyperLinkThreads.pending.includes(row.state)?'running':row.state,progress:row.progress,cause:row.cause,reason:row.reason,quality_gate:row.quality_gate,...(limited?{limited}:{}),
          ...(canStopJob(row,open.get(row.profile))?{canStop:true}:{}),...(work?{work}:{}),...(main?{main:{ref:main.ref,sha256:main.sha256,bytes:main.bytes,type:main.type,kind:kindOf(of(row.profile),main),durationMs:main.durationMs??row.timeline?.durationMs}}:{}),...(cover?{cover}:{})});
      }
      return args.records?null:{ok:true,schema,works,total:works.length};
    }
    const refs=args.action==='cover'?[args.ref]:Array.isArray(args.refs)?args.refs.slice(0,24):[], covers={};
    for (const ref of refs) {
      const found=await resolveRef(lookup,ref);
      if (!found) continue;
      if (args.action==='cover') return await HyperLinkShelf.keep(dir,found.a.sha256,args.style,face,args.image)?{ok:true,schema,ref}:problem('range','This is no small picture.');
      const picture=await HyperLinkShelf.picture(dir,found.a.sha256,args.style,face);
      if (picture) covers[ref]=picture;
    }
    return args.action==='cover'?problem('not_found','No visible work with this reference.'):{ok:true,schema,covers};
  }

  // ---- files ----
  // The folders a project file may lie in.
  async function projectRoots(ctx) {
    const roots=await Promise.all([ctx.workingDir || ctx.session?.cwd, ctx.projectDir].filter(Boolean).map(root => fsp.realpath(root)));
    return [...new Set(roots)];
  }
  // The file of an artifact: in the studio of its component, or anywhere in the project by digest. `exact` reads it.
  async function placeOf(open,row,a,ctx,exact=false) {
    const {module,studio}=open.get(row.profile)||{};
    if (!module) return null;
    if (a.path && module.path(a.path)) {
      if (!studio?.root) return null;
      const at=await HyperLinkFiles.inStudio(studio.root,a.path).catch(()=>null);
      if (!at || a.bytes!==undefined && at.st.size!==a.bytes) return null;
      return !exact || (await HyperLinkFiles.digest(at.file,ctx.signal)).sha256===a.sha256 ? at : null;
    }
    const target=module.soundOf?.(row,a)||a, roots=await projectRoots(ctx);
    return exact ? HyperLinkFiles.find(target,roots,ctx.signal) : HyperLinkFiles.known(target.sha256,target.bytes,roots);
  }
  // Token-gated local downloads accept receipt references only. The browser
  // cannot choose a root, path, file extension, arbitrary MCP server or command.
  async function artifactBytes(args,ctx,config,download) {
    const parsed=parseRef(args.ref);
    if (!enabled(config)||!parsed||typeof args.sha256!=='string'||!digestPattern.test(args.sha256)) return null;
    const open=access(config,ctx), dir=await project(ctx);
    const lookup=async id=>{
      const row=await open.read(dir,id+'.json');
      return row && row!==damaged && row.run===id && open.visible(row)?row:null;
    };
    const match=await resolveRef(lookup,args.ref);
    if (!match) return null;
    const {row,a}=match, {module,studio}=open.get(row.profile);
    // The bytes that go out always have the digest that was asked for. A transcript has no file, only its sound.
    const target=module.soundOf?.(row,a)||a;
    if (target.sha256!==args.sha256) return null;
    // Everything the answer rests on. It is looked up again after the file was read.
    const proof=module.serves?await module.serves(row,a,download,{lookup,runOf:(id,suffix)=>studio.runOf(dir,id,suffix)}):[row];
    if (!proof || !delivered(row)) return null;
    const at=a.path?studio?.root && module.path(a.path) && await HyperLinkFiles.inStudio(studio.root,a.path):await placeOf(open,row,a,ctx,true);
    if (!at) return null;
    if (!download && !HyperLinkFiles.playable(at.file) && !module.opens?.(a)) return null;
    const bytes=await HyperLinkFiles.load(at,{bytes:a.path?a.bytes:at.st.size,sha256:target.sha256});
    if (!bytes) return null;
    for (const saved of new Set(proof)) {
      const current=await lookup(saved.run);
      if (!delivered(current) || current.digest!==saved.digest) return null;
    }
    const ext=HyperLinkFiles.extension(at.file), type=HyperLinkFiles.mimeOf(at.file,kindOf(module,target));
    return {bytes,type,name:module.downloadName?.(row,a)||module.id+'-'+(row.jobId||row.run).slice(0,8)+'-'+parsed[2]+(ext?'.'+ext:'')};
  }
  // The main file behind a reference, for work that a person begins at the page (13cb). Where it lies is found through its record and
  // never comes from the page. `limited`: this thread may look at the works of the component and not use it.
  async function masterOf(args,ctx,config) {
    const parsed=parseRef(args.ref);
    if (!enabled(config)||!parsed||typeof args.sha256!=='string'||!digestPattern.test(args.sha256)) return null;
    const open=access(config,ctx), dir=await project(ctx);
    const match=await resolveRef(async id=>{ const row=await open.read(dir,id+'.json'); return row && row!==damaged && row.run===id && open.visible(row)?row:null; },args.ref);
    const {row,a}=match||{}, {module,entry,studio,limited}=row && open.get(row.profile) || {};
    if (!delivered(row) || !studio?.root || a.sha256!==args.sha256 || !module.isMain(a) || !module.path(a.path)) return null;
    if (limited) return {limited:true};
    const at=await HyperLinkFiles.inStudio(studio.root,a.path).catch(()=>null);
    return at && (await HyperLinkFiles.digest(at.file,ctx.signal)).sha256===a.sha256?{module,entry,row,a}:null;
  }
  // Pictures, films and sound of an enabled component, for the ordinary file preview (chat, Artifacts tab). A component
  // keeps them in its own studio, outside every workspace. `real` is a resolved path; nothing else there is readable.
  async function studioMedia(real, config) {
    if (!HyperLinkFiles.playable(real)) return false;
    const waiting = componentsWaiting(config);
    for (const {module,component} of RuyiHyperLinkModules.list([...enabledToolboxComponents(config), ...waiting])) {
      const entry = module?.files && (waiting.includes(component) ? toolboxMcpEntry(component) : entryFor(module, config));   // whatever the thread may call: the file is there and belongs to the person
      try {
        const root = entry && module.studio?.(entry), relative = root && path.relative(await fsp.realpath(root), real);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !module.viewable(relative.split(path.sep))) continue;
        const st = await fsp.lstat(real);
        if (st.isFile() && st.nlink === 1) return true;
      } catch { /* not in this studio */ }
    }
    return false;
  }

  // ---- what the rest of the workbench asks ----
  const preview=async(args,ctx,config)=>(await artifactBytes(args,ctx,config,false))?.bytes||null;
  const master=(args,ctx,config)=>artifactBytes(args,ctx,config,true);
  function scopeStamp(config,ctx) {
    return enabled(config) ? sha(JSON.stringify([ctx.session.cwd,
      ...[...access(config,ctx).rows.values()].map(row=>row.module.id+row.identity+(row.limited?'!':''))])) : '';
  }
  // The components a person may look at and this thread may not call, and the one whose library answers when none is named.
  function limited(config,ctx) {
    const rows=[...access(config,ctx).rows.values()];
    return {ids:new Set(rows.filter(row=>row.limited && !row.away).map(row=>row.module.id)),away:new Set(rows.filter(row=>row.away).map(row=>row.module.id)),shelf:rows.find(row=>row.module.actions?.library)?.module.id};
  }
  // For the window of a person (13bq): where the records of a folder lie, and the jobs behind some runs in it. Both only read.
  const ledger=real=>{ const key=sha(real); return {id:key.slice(0,16),dir:path.join(paths.data,'hyperlink',key)}; };
  async function family(dir,runs) {
    const only=new Set(runs);
    for (const run of runs) { const row=await read(dir,run+'.json'); if (row && row!==damaged && row.jobId) only.add(row.identity+'/'+row.jobId); }
    return only;
  }
  // A model gets short library rows, the page draws whole ones.
  function concise(args,reply) {
    if (args?.action!=='library' || !Array.isArray(reply?.items)) return reply;
    const module=RuyiHyperLinkModules.ids().map(id=>RuyiHyperLinkModules.builtin(id)).find(m=>m.concise && (args.profile===undefined || args.profile===m.id));
    return module?module.concise(args,reply):reply;
  }
  // How a tool of a component is shown to a model: the wait argument and how to go on with a pending job.
  function offer(entry,tool,list,parameters,config) {
    const found=entry._toolbox && RuyiHyperLinkModules.find(scanToolboxComponents(),m=>m.server===entry.id);
    if (!found) return null;
    const {module,component}=found, row=toolOf(module,tool.name,{component,tools:list});
    const tracked=enabled(config) && ['submit','status'].includes(row?.role);
    let shown={description:tool.description||tool.name,parameters};
    if (module.offer) shown=module.offer({tool,row,tracked,list,...shown});
    const {extra,more,...plain}=shown;
    if (!tracked) return plain;
    return {description:plain.description+' HyperLink waits on submit.'+(module.statusTool?' Resume pending IDs via '+module.statusTool+' with rlinkWait.':'')+' Never resubmit.'+
        (row.paid?' This call costs money. Use it only on explicit request.':'')+(row.network?' It goes online.':'')+(more||''),
      parameters:{ ...plain.parameters, properties: { ...plain.parameters.properties,...extra,...(row.role==='submit' && module.makes({operation:tool.name})?{rlinkWork:HyperLinkNames.argument}:{}),
        rlinkWait: { type:'integer', minimum:0, maximum:300, description:'Host wait seconds, 0 returns immediately. Defaults to 120 for submit, 0 for status.' } } }};
  }
  // The role of a tool at the component behind this server id, or nothing.
  function roleOf(server,tool) {
    const found=typeof server==='string' && server.startsWith('toolbox-')?RuyiHyperLinkModules.find(scanToolboxComponents(),m=>m.server===server):null;
    return found?toolOf(found.module,tool,{component:found.component,tools:componentToolList(server)}):null;
  }
  // Programs of this computer that a call opens, for the queue of shared programs (06ga). Nothing for an unknown tool.
  async function programs(server,tool,input,config) {
    const row=roleOf(server,tool), found=moduleFor(server,config);
    return row && found?.module.programs ? found.module.programs(row,input,entryFor(found.module,config)) : null;
  }
  // Tools of a component keep their state in its own studio, so they take no lease on the project folder. An unknown
  // tool keeps the ordinary rules (null).
  function leases(server,tool,input) {
    const row=roleOf(server,tool);
    return row ? RuyiHyperLinkModules.find(scanToolboxComponents(),m=>m.server===server).module.leases(row,input) : null;
  }
  const speaks=server=>typeof server==='string' && server.startsWith('toolbox-') && !!RuyiHyperLinkModules.find(scanToolboxComponents(),m=>m.server===server);
  const servers=()=>RuyiHyperLinkModules.list(scanToolboxComponents()).map(row=>row.module?.server).filter(Boolean);
  const statusTools=()=>[...new Set(RuyiHyperLinkModules.list(scanToolboxComponents()).map(row=>row.module?.statusTool).filter(Boolean))];
  const statusToolOf=server=>typeof server==='string' && server.startsWith('toolbox-')?RuyiHyperLinkModules.find(scanToolboxComponents(),m=>m.server===server)?.module.statusTool||null:null;
  // The names under which a model or a command-line engine calls one tool of a component. The bridge (04) replaces
  // characters and shortens long names, so the whole name is built here in the same way. A name is never cut apart: a
  // tool called media__make or image.generate is still found, and an equal name at another server never counts.
  function calledAs(server,tool) {
    const prefix=sanitizeServerId(server);
    return [bridgedToolFunctionName(prefix,tool),bridgedToolFunctionName(prefix+'_'+mcpShortHash(server),tool),
      'mcp__'+server+'__'+tool,'mcp__'+server+'__'+tool.replace(/[^A-Za-z0-9_-]/g,'_')];
  }
  // Whether this call is a new submission that costs money. `call` is the name a model uses, or {serverId,toolName}.
  function paidTool(call) {
    const route=call && typeof call==='object'?call:null, name=route?'':String(call||'');
    // Without a route a name may also be the bare one a model used. Then an equal name is enough to ask, unless it is a tool of the workbench.
    const bare=!route && !!name && !/^(?:mcp__|toolbox_)/.test(name) && !isNativeToolName(name);
    if (!route && !bare && !/^(?:mcp__toolbox-|toolbox_)/.test(name)) return false;
    return RuyiHyperLinkModules.list(scanToolboxComponents()).some(({module,component})=>{
      if (!module?.server || route && route.serverId!==module.server) return false;
      const about={component,tools:componentToolList(module.server)};
      return (route?[route.toolName]:RuyiHyperLinkModules.namesOf(module,about)).some(tool=>
        toolOf(module,tool,about)?.paid===true && (route || (bare ? tool===name : calledAs(module.server,tool).includes(name))));
    });
  }
  // Whether a component with a declaration says that this tool starts work. Such a tool is no reading tool, whatever its name.
  const startsWork=route=>{ const found=typeof route?.serverId==='string' && route.serverId.startsWith('toolbox-') &&
      RuyiHyperLinkModules.find(scanToolboxComponents(),m=>m.server===route.serverId);
    return !!found && found.module.source==='declared' && toolOf(found.module,route.toolName,{component:found.component,tools:componentToolList(route.serverId)})?.role==='submit'; };
  // A component with paid tools is never handed to a command-line engine to run by itself: there nobody would ask.
  const paidComponent=server=>typeof server==='string' && server.startsWith('toolbox-') && RuyiHyperLinkModules.list(scanToolboxComponents()).some(({module,component})=>
    module?.server===server && RuyiHyperLinkModules.namesOf(module,{component,tools:componentToolList(server)}).some(toolName=>paidTool({serverId:server,toolName})));
  Object.assign(RuyiHyperLink,{askHolders,startsWork,paidComponent});
  // Problems of the declaration of one component, for the settings page.
  function declaration(component) {
    if (component?.hyperlink===undefined || RuyiHyperLinkModules.owner(component)) return undefined;
    const {errors,warnings}=RuyiHyperLinkModules.declared(component);
    return {ok:!errors.length,errors,warnings};
  }
  // Whether the records of this project have a finished job of a component that ships with the workbench. The file guard
  // asks this before it opens the files of such a component: what was made for a project belongs to that project.
  async function made({id,jobId}, ctx, config) {
    try {
      if (process.env.RUYI_HYPERLINK==='0') return false;
      // Reading a finished file needs no running program: it does not matter whether the component is switched on now.
      const component=bundledComponentOf(id), module=component && RuyiHyperLinkModules.declared(component)?.module;
      if (!module?.studio?.(null)) return false;
      const dir=await project(ctx).catch(error=>error?.code==='ENOENT'?formerProject(ctx):'');
      return !!dir && (await studioOf(module,null).records(dir,jobId)).some(delivered);
    } catch { return false; }
  }
  // The source of a file_copy: one file that an installed component delivered to this project. The record has to name this
  // very file, and it still has to be what was delivered. The job has to have been submitted from here (ownJob): anybody who
  // knows an id can ask for its state, and that writes a record as well. Returns the digest, for a second look at the copy.
  async function deliveredFile(real, ctx, config) {
    try {
      if (!enabled(config)) return '';
      const open=access(config,ctx);
      for (const {module,studio,entry} of open.rows.values()) {
        const root=entry && studio?.root && await fsp.realpath(studio.root).catch(()=>'');
        const name=root ? path.relative(root,real).split(path.sep).join('/') : '', id=name.split('/')[1];
        if (!name || name.startsWith('..') || path.isAbsolute(name) || !module.path(name) || !module.jobId(id)) continue;
        for (const row of await studio.records(await project(ctx),id)) for (const a of row.ownJob===true && delivered(row) && open.visible(row) && row.artifacts || []) {
          if (a.path!==name || !digestPattern.test(a.sha256)) continue;
          const at=await HyperLinkFiles.inStudio(root,name);
          if (at && at.st.size===a.bytes && (await HyperLinkFiles.digest(at.file,ctx?.signal)).sha256===a.sha256) return a.sha256;
        }
      }
    } catch (error) { if (ctx?.signal?.aborted) throw error; /* otherwise: nothing that this project was given */ }
    return '';
  }
  // The records of a project folder that was renamed or moved, for a thread that still names it. Never made new.
  function formerProject(ctx) {
    const home=path.resolve(ctx.projectDir||ctx.workingDir||ctx.session.cwd);
    return path.join(paths.data,'hyperlink',crypto.createHash('sha256').update(home).digest('hex'));
  }
  const takesPart=component=>!!RuyiHyperLinkModules.owner(component) || !!RuyiHyperLinkModules.declared(component)?.module;
  // Modules build on the same helpers instead of reaching into the core.
  const kit={...HyperLinkReceipts,...HyperLinkTasks,...HyperLinkTimeline,capture,launchIdentity,files:HyperLinkFiles,projectRoots,enabled};
  RuyiHyperLinkModules.start(kit);
  // The works that a turn wrote down (02 buildTurnSummary), as the records say now: a job may have ended since, a file may
  // have been changed. What cannot be looked up stays as it was written.
  async function worksNow(works, ctx, config) {
    const list = (Array.isArray(works) ? works : []).filter(work => idPattern.test(work?.run)).slice(0, 12);
    if (!list.length || !enabled(config)) return list;
    try {
      const open = access(config, ctx), dir = await project(ctx);
      return await Promise.all(list.map(async work => {
        const row = await open.read(dir, work.run + '.json');
        if (!row || row === damaged || row.run !== work.run || !open.visible(row)) return work;
        const base = { run: work.run, component: work.component, title: work.title };
        if (!delivered(row)) return { ...base, state: HyperLinkThreads.pending.includes(row.state) ? 'running' : row.state };
        // A job can end well and leave nothing to open, such as a review. It is finished all the same.
        const mains = row.artifacts.filter(a => open.of(row.profile).isMain(a));
        return { ...base, state: row.state, ...(mains.length ? { main: { ref: mains[0].ref, type: mains[0].type }, ...(mains.length > 1 ? { files: mains.length } : {}) } : {}),
          ...(row.quality_gate ? { verdict: row.quality_gate } : {}) };
      }));
    } catch { return list; }
  }
  const openJobs=thread=>HyperLinkThreads.open(thread);
  // What a thread heard since its last turn ended, for the summary of the one that ends now (10b): the answers of its tools,
  // and the ends that came after their turn with the news of them. `late`: the last word of the conversation about this job is
  // that it goes on. Then its end is told whatever it was, or that word stays for ever. The conversation says so and not the
  // memory of this process, which knows nothing of the time before a restart. In the same way `news`, kept with the summary,
  // says which news it has named. Nothing is taken away before `told()`: only a turn that was saved has told anybody. Both get
  // the works of the summary: it has room for twelve, and what it had to cut (02 turnSummaryWorks) waits for the next turn.
  // `hurry`: the user has pressed Stop.
  async function takeResults(session,{hurry=false}={}) {
    await HyperLinkThreads.quiet(session.id,hurry?500:5000);
    const heard=HyperLinkThreads.heard(session.id,Number(session.turnSeq)||0), ended=await HyperLinkThreads.ledger.news(session).catch(()=>[]), said=new Map(), named=new Set();
    if (heard.length || ended.length) for (const message of [...(session.messages||[])].reverse()) {
      const {works,news}=!message?.meta?.imported && message?.turnSummary || {};
      for (const work of Array.isArray(works)?works:[]) if (work && !said.has(work.run)) said.set(work.run,work.state);
      for (const id of Array.isArray(news)?news:[]) named.add(id);
    }
    const fresh=ended.filter(({id})=>!named.has(id));
    // What this process heard of a job came after the news of it (11g), so it stands behind them.
    const links=[...fresh.map(({work})=>work),...heard].map(row=>{
      // The main files of a job have a record of their own (module.suffixes). The conversation has named one of the two, and
      // the end has to come under that name. A finished work goes by the record that has its files.
      const runs=row.identity?['',...(RuyiHyperLinkModules.builtin(row.profile)?.suffixes||[])].map(suffix=>short(row.identity+'/'+row.jobId+suffix)):[row.run];
      const named=runs.find(run=>said.get(run)==='running');
      return {...row,late:!!named,...(named && !row.artifacts.length?{run:named}:{})};
    });
    const fits=works=>row=>!works?.cut?.includes(row.run);
    return {links,news:works=>fresh.filter((_,i)=>fits(works)(links[i])).map(({id})=>id),told:works=>HyperLinkThreads.told(session.id,heard.filter((_,i)=>fits(works)(links[fresh.length+i])))};
  }
  return { contract: RuyiHyperLinkModules.contract, enabled, call, describe, inspect, openJobs, takeResults, worksNow, lookAfter, concise, forPage, capture, admit, computeSnapshot, artifactBytes, masterOf, preview, master, studioMedia, scopeStamp, limited, ledger, family, overheard, offer, roleOf, speaks, servers, statusTools, statusToolOf,
    entryFor, paidTool, programs, leases, declaration, takesPart, made, deliveredFile, digestOf:async file=>(await HyperLinkFiles.digest(file)).sha256, jobId:general.jobId };
})());
