// Maintenance pauses intake, never aborts a business owner. A fresh worker must
// still observe this process exit and acquire the stable base OS owner before census.
const WorkDataMaintenance = ((AsyncLocalStorage) => {
  const failure = suffix => Object.assign(Error('work_data.maintenance_' + suffix), { code: 'work_data.maintenance_' + suffix, statusCode: 409 });
  // 151 阶段 1E:桌面正在关闭时拒收新活,内部语义仍是「不收」(code/message 不变:04f、13ah 与桌面诊断按它分支),
  // 但对用户那不是「正在维护」—— HTTP 面改报自己的稳定码 desktop_lifetime.closing(01-config sendError 只认 apiCode)。
  const refusal = host => { const error = failure('busy'); if (host.closing?.() === true) error.apiCode = 'desktop_lifetime.closing'; return error; };
  function create(host) {
    const context = new AsyncLocalStorage(), live = new Set(), writes = new Map(); let ownerSeq = 0, admittedTotal = 0, releasedTotal = 0;
    let phase = 'open', epoch = 0, lease = null;
    const changed = () => { epoch++; if (phase === 'idle') phase = 'waiting'; };
    const accepting = () => phase === 'open' && host.extraAdmission?.() !== false;
    const active = () => { const token = context.getStore()?.token; return !!token && live.has(token); };
    const entered = kind => active() && context.getStore().kind === kind;
    async function run(kind, work) {
      const inherited = context.getStore();
      if (inherited && !active()) throw failure('stale_continuation');
      if (phase === 'retired' || !inherited && !accepting()) throw refusal(host);
      const token = inherited?.token || { refs: 0 }; if (token.refs === 0) { token.ownerId = ++ownerSeq; token.ownerKind = kind; admittedTotal++; } token.refs++; live.add(token); changed();
      try { return await context.run({ token, kind }, work); }
      finally { if (--token.refs === 0) { live.delete(token); releasedTotal++; } changed(); }
    }
    function continueOwner(owner, work) {
      if (phase === 'retired' || phase === 'idle' || !host.owns(owner)) return Promise.reject(failure('owner_unavailable'));
      // Only a caller that just validated an intrinsic registered owner can enter
      // here. No HTTP body/environment field is accepted as that capability.
      return context.run(null, async () => {
        const token = { refs: 1, ownerId: ++ownerSeq, ownerKind: 'receipt' }; admittedTotal++; live.add(token); changed();
        try { return await context.run({ token, kind: 'receipt' }, work); }
        finally { if (--token.refs === 0) { live.delete(token); releasedTotal++; } changed(); }
      });
    }
    function track(pending, target) {
      if (!pending || typeof pending.then !== 'function') throw TypeError('pending writer must be a promise');
      if (writes.has(pending)) return pending;
      const owner = context.getStore()?.token;
      writes.set(pending, Object.freeze({ id: ++ownerSeq, kind: 'writer', ownerId: live.has(owner) ? owner.ownerId : null,
        target: typeof target === 'string' ? target : null }));
      admittedTotal++; changed();
      pending.then(() => { writes.delete(pending); releasedTotal++; changed(); }, () => { writes.delete(pending); releasedTotal++; changed(); });
      return pending;
    }
    function status() {
      const observed = host.snapshot();
      const open = [...live].map(token => Object.freeze({ id: token.ownerId, kind: token.ownerKind })).concat([...writes.values()]);
      return Object.freeze({ phase, epoch, admitted: live.size, writers: writes.size,
        owners: Object.freeze({ open: Object.freeze(open), admittedTotal, releasedTotal, delta: admittedTotal - releasedTotal }),
        dirty: observed.dirty || 0, busy: Object.freeze({ ...observed.busy }), processExitRequired: true });
    }
    function begin({ signal } = {}) {
      if (context.getStore()) throw failure('nested');
      if (phase !== 'open' || lease) throw failure('busy');
      if (signal?.aborted) throw failure('cancelled');
      phase = 'waiting'; changed();
      let paused, valid = true, draining = null;
      const check = () => { if (signal?.aborted) throw failure('cancelled'); if (!valid || lease !== current) throw failure('lease_expired'); };
      const wait = pending => new Promise((resolve, reject) => {
        const abort = () => { cleanup(); reject(failure('cancelled')); };
        const cleanup = () => signal?.removeEventListener('abort', abort);
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) return abort();
        Promise.resolve(pending).then(value => { cleanup(); resolve(value); }, error => { cleanup(); reject(error); });
      });
      const current = Object.freeze({
        async idle() {
          check();
          if (draining) return draining;
          draining = (async () => {
            let stable = 0, previous = null;
            while (true) {
              check(); await wait(host.progress?.()); check();
              const before = host.snapshot();
              if (live.size || Object.values(before.busy).some(value => value > 0)) {
                stable = 0; previous = null; await wait(host.yield()); continue;
              }
              // A flusher can enqueue a later physical write chain. Re-read all
              // producer counts and chain identities after every drain and yield.
              const stamp = epoch;
              await wait(host.flush()); check();
              const pending = [...new Set([...host.snapshot().pending, ...writes.keys()])];
              for (const item of pending) { await wait(item); check(); }
              await wait(host.yield()); check();
              const after = host.snapshot(), identities = [...new Set(after.pending)];
              const same = previous && previous.length === identities.length && previous.every((item, index) => item === identities[index]);
              const quiet = !live.size && !writes.size && !after.dirty && !Object.values(after.busy).some(value => value > 0) && stamp === epoch;
              stable = quiet && same ? stable + 1 : 0; previous = identities;
              if (stable >= 2) { phase = 'idle'; return status(); }
            }
          })().finally(() => { draining = null; });
          return draining;
        },
        assertIdle() {
          check(); const observed = status();
          if (phase !== 'idle' || observed.admitted || observed.writers || observed.dirty || observed.owners.open.length
            || observed.owners.delta !== 0 || Object.values(observed.busy).some(value => value > 0)) throw failure('not_idle');
          return observed;
        },
        resume() {
          if (!valid || lease !== current || phase === 'retired') throw failure('lease_expired');
          valid = false; lease = null; phase = 'open'; signal?.removeEventListener('abort', onAbort); changed(); host.resume(paused);
        },
        retire() { current.assertIdle(); valid = false; phase = 'retired'; signal?.removeEventListener('abort', onAbort); changed(); },
      });
      const onAbort = () => { if (valid && lease === current && phase !== 'retired') current.resume(); };
      lease = current;
      try { paused = host.pause(); signal?.addEventListener('abort', onAbort, { once: true }); if (signal?.aborted) onAbort(); }
      catch (error) { valid = false; lease = null; phase = 'open'; throw error; }
      return current;
    }
    const fresh = (kind, work) => context.run(null, () => run(kind, work));
    return Object.freeze({ accepting, active, entered, run, fresh, continueOwner, track, status, begin });
  }
  return Object.freeze({ create });
})(require('node:async_hooks').AsyncLocalStorage);

const workDataDeferredAgentWakes = new Map();
let workDataDeferredStewardWake = false;
let workDataDeferredBootWarmup = null;
const workDataMaintenance = WorkDataMaintenance.create({
  extraAdmission:()=>workDataInfrastructurePhase==='open'&&(typeof DesktopLifetimeHooks==='undefined'||!DesktopLifetimeHooks.canAdmit||DesktopLifetimeHooks.canAdmit()),
  closing:workDataDesktopClosing,
  owns(owner) {
    return !!owner && ([...turnSettlers.values()].includes(owner) || [...activeAgentRuns.values()].includes(owner)
      || [...shellSessions.values()].includes(owner) && owner.running === true
      || owner === stewardRunnerRuntime && (owner.queue.length > 0 || owner.inflight || owner.viewHeld.length > 0)
      || owner === stewardRuntime && (owner.ticking || owner.carry.length > 0 || owner.adopted.length > 0));
  },
  snapshot() {
    const scalar = [configMutateChain, configWriteChain, usageLedgerChain, engineTranscriptLedgerChain,
      sessionIndexChain, memoryUsageWriteChain, agentInstructionChain, toolboxReconcileChain,
      stewardDecisionChain, stewardMemoryChain, stewardAppendChain, schedulerTasksChain, schedulerFiresChain, migrationChain, pretenderIndexRuntime.writeChain];
    const maps = [kimiMcpSyncChains, sessionWriteChains, sessionNotesWriteChains, sessionScratchpadChains,
      interventionWriteChains, missionChangeWriteChains, sessionMetaDeferChains, sessionMutateChains,
      journalWriteChains, journalRevertChains, missionContainerChains, voiceLexiconChains,
      memoryProposalStateChains, memoryItemWriteChains, agentRunWriteChains, agentRunEventChains, backgroundJobChains,
      fileToolWriteChains, proxyModelsCacheChains, stewardArchiveChains, externalBotChains];
    const consumers = McpConsumers.maintenanceState();
    const fulltext = SessionFullTextHooks.maintenanceState ? SessionFullTextHooks.maintenanceState() : { pending: [], active: 0 };
    return { pending: [...scalar, ...maps.flatMap(map => [...map.values()]), ...consumers.pending, ...fulltext.pending], dirty: pendingSessionIndex.size + Number(!!sessionIndexFlushTimer) + Number(!!pretenderIndexRuntime.persistTimer) + Number(!!pretenderIndexRuntime.value && !pretenderIndexRuntime.persisted && !pretenderIndexRuntime.writeFailed && fs.existsSync(paths.sessions)) + (logStream?.writableLength || 0), busy: {
      turns: turnSettlers.size + activeChildren.size + turnOutcomePending.size,
      agentRuns: activeAgentRuns.size,
      scheduler: Number(schedulerRuntime.ticking) + schedulerRuntime.inFlightTaskIds.size,
      steward: Number(stewardRuntime.ticking) + Number(!!stewardRunnerRuntime.inflight) + stewardUserWaiters.length + Number(stewardArbiter.draining)
        + (stewardRuntime.running ? stewardRuntime.carry.length + stewardRuntime.adopted.length : 0) + stewardQueuedWork() + stewardRunnerRuntime.viewHeld.length,
      externalBots: externalBotInflight + Number(externalBotWorkerBusy) + Number(externalBotDiscoveryBusy)
        + externalBotActiveActors.size + externalBotUnsettled.size + externalBotDeliveries.size,
      consumers: consumers.active, internalMcp: InternalMcpHooks.maintenanceState().active,
      index: fulltext.active + inflightSessionIndex.size + sessionIndexRebuildsActive + Number(!!pretenderIndexRuntime.building) + pretenderIndexRuntime.writers,
      shells: [...shellSessions.values()].filter(row => row.running).length,
      services: [...toolboxServices.values()].filter(row => row.starting || row.stopping && row.owned && row.child?.pid && row.child.exitCode === null && row.child.signalCode === null).length,
      helperRequests:Number(!!kimiBridgeState.starting)+kimiHttpControllers.size+kimiModelProbeChildren.size,
    } };
  },
  pause() {
    const saved = { schedulerTimer: !!schedulerRuntime.timer, stewardTimer: !!stewardRuntime.timer, externalWorker: externalBotWorkerBusy || externalBotWorkerAgain,
      fulltext: SessionFullTextHooks.maintenancePause ? SessionFullTextHooks.maintenancePause() : null,
      projectionVerify: !!pretenderIndexRuntime.verifyTimer, projectionPersist: !!pretenderIndexRuntime.persistTimer };
    if (schedulerRuntime.timer) { clearInterval(schedulerRuntime.timer); schedulerRuntime.timer = null; }
    if (stewardRuntime.timer) { clearInterval(stewardRuntime.timer); stewardRuntime.timer = null; }
    if (stewardRuntime.wakeTimers.length) workDataDeferredStewardWake = true;
    stewardClearWake();
    for (const key of ['verifyTimer', 'persistTimer']) if (pretenderIndexRuntime[key]) { clearTimeout(pretenderIndexRuntime[key]); pretenderIndexRuntime[key] = null; }
    for (const [sessionId, timer] of agentWakeTimers) { clearTimeout(timer); workDataDeferredAgentWakes.set(sessionId, 'maintenance_resume'); }
    agentWakeTimers.clear();
    return saved;
  },
  async progress() {
    if (!stewardRuntime.ticking && (stewardRuntime.carry.length || stewardRuntime.adopted.length)) {
      await workDataMaintenance.continueOwner(stewardRuntime, () => stewardRunTick());
    }
  },
  async flush() {
    if (sessionIndexFlushTimer) { clearTimeout(sessionIndexFlushTimer); sessionIndexFlushTimer = null; }
    // 3.2:可重建的索引上一次没写成就不在暂停里反复写(每写一次都要从头等安静);日志写不进去也不能挡住备份。
    await flushSessionIndex(); if (!pretenderIndexRuntime.writeFailed) await flushPretenderPersist(); await flushWorkbenchLogs({ allowFailure: true });
  },
  yield: () => new Promise(resolve => setTimeout(resolve, 25)),
  resume(saved) {
    if (SessionFullTextHooks.maintenanceResume) SessionFullTextHooks.maintenanceResume(saved.fulltext);
    if (saved.schedulerTimer && schedulerRuntime.started) schedulerEnsureTimer();
    if (saved.stewardTimer && stewardRuntime.running && !stewardRuntime.timer) {
      stewardRuntime.timer = setInterval(() => { void WorkDataMaintenanceHooks.stewardTick(); }, stewardRuntime.pollMs); stewardRuntime.timer.unref?.();
    }
    if (workDataDeferredStewardWake && stewardRuntime.running) { workDataDeferredStewardWake = false; stewardScheduleWake(); }
    if (stewardRunnerRuntime.queue.length) stewardScheduleInboxDrain();
    if (saved.projectionVerify) pretenderScheduleVerify();
    if (saved.projectionPersist || pretenderIndexRuntime.value && !pretenderIndexRuntime.persisted) schedulePretenderPersist();
    for (const [sessionId, reason] of workDataDeferredAgentWakes) scheduleAgentWake(sessionId, reason);
    workDataDeferredAgentWakes.clear();
    if (saved.externalWorker || externalBotWorkerAgain) externalBotWakeWorker();
    if(workDataDeferredBootWarmup){const work=workDataDeferredBootWarmup;workDataDeferredBootWarmup=null;queueMicrotask(()=>{
      if(workDataMaintenance.accepting())void workDataMaintenance.fresh('boot-warmup',work).catch(()=>{});
      else workDataDeferredBootWarmup=work;
    });}
  },
});
Object.assign(WorkDataMaintenanceHooks, workDataMaintenance);
// Completion obligations belong to the existing maintenance owner. This is not a
// process monitor: only the original ChildProcess object can create a row and only
// its close event (or a proven no-PID spawn error) can settle it. No PID lookups.
const workDataChildClosures=new Map(),workDataInfrastructureRetained=new Set();
let workDataInfrastructurePhase='open',workDataInfrastructureTicket=null,workDataInfrastructureFailureSet=false,workDataInfrastructureCause;
function workDataInfrastructureFailure(error){
  if(!workDataInfrastructureFailureSet){workDataInfrastructureFailureSet=true;workDataInfrastructureCause=error;}
  workDataInfrastructureRetained.add({children:workDataChildClosures,error});
}
function workDataTrackChildClose(child){
  if(!child||typeof child.once!=='function'||workDataChildClosures.has(child))return child;
  let resolve,reject;const done=new Promise((yes,no)=>{resolve=yes;reject=no;});void done.catch(()=>{});
  workDataChildClosures.set(child,{child,done});
  child.once('close',()=>{workDataChildClosures.delete(child);resolve();});
  child.once('error',error=>{
    if(!Number.isSafeInteger(child.pid)||child.pid<1){workDataChildClosures.delete(child);resolve();}
    else{workDataInfrastructureFailure(error);reject(error);}
  });return child;
}
// 151 阶段 1E:桌面关闭(或关闭未完成)期间的拒收对用户说「正在关闭」,不说「正在维护」。读 13ax 的 closingCopy():
// 它在关闭让位给已提交的维护交接(deferred)时为假 —— 那时正在跑的是维护,仍按维护说。只决定文案,不参与准入。
function workDataDesktopClosing(){
  try{return typeof DesktopLifetimeHooks!=='undefined'&&typeof DesktopLifetimeHooks.closingCopy==='function'&&DesktopLifetimeHooks.closingCopy()===true;}catch{return false;}
}
function workDataAdmitHelper(){
  if(workDataInfrastructurePhase!=='open'||workDataInfrastructureFailureSet
    ||typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.canAdmit&&DesktopLifetimeHooks.canAdmit()!==true)
    throw Object.assign(Error('work_data.maintenance_busy'),{code:'work_data.maintenance_busy',statusCode:409,...(workDataDesktopClosing()?{apiCode:'desktop_lifetime.closing'}:{})});
}
function workDataPrepareInfrastructure({normalClose=false}={}){
  if(workDataInfrastructurePhase!=='open'||workDataInfrastructureFailureSet)throw Error('work_data.maintenance_infrastructure_unavailable');
  const phase=workDataMaintenance.status().phase;
  if(phase!=='idle'&&!(normalClose&&typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.normalCloseRequested?.()===true))throw Error('work_data.maintenance_not_idle');
  workDataInfrastructurePhase='paused';workDataInfrastructureTicket=Object.freeze({normalClose});return workDataInfrastructureTicket;
}
function workDataResumeInfrastructure(ticket){
  if(ticket!==workDataInfrastructureTicket||workDataInfrastructurePhase!=='paused'||workDataInfrastructureFailureSet)throw Error('work_data.maintenance_infrastructure_uncertain');
  workDataInfrastructureTicket=null;workDataInfrastructurePhase='open';
}
async function workDataCloseInfrastructure(ticket){
  if(ticket!==workDataInfrastructureTicket||workDataInfrastructurePhase!=='paused'||workDataInfrastructureFailureSet)throw Error('work_data.maintenance_infrastructure_uncertain');
  workDataInfrastructurePhase='closing';
  try{
    // Desktop normal close already stops the model before preparing this ticket.
    // For a maintenance handoff, wait for the model while the old owner is alive.
    if(!ticket.normalClose&&typeof SemanticRuntimeHooks!=='undefined'&&typeof SemanticRuntimeHooks.shutdown==='function'){
      const semantic=await SemanticRuntimeHooks.shutdown();
      if(semantic?.cleanupStatus!=='observed'||semantic?.workerExited!==true||semantic.cleanupFailed===true)
        throw Object.assign(Error('work_data.maintenance_infrastructure_uncertain'),{code:'work_data.maintenance_infrastructure_uncertain'});
    }
    PrivacyLocalDriveProbe.stopSync();
    await ToolboxHooks.stopAll();stopKimiModelProbes();await stopKimiServer({shutdown:true});
    killAllMcpClients();killAllShellSessions();
    while(workDataChildClosures.size)await Promise.all([...workDataChildClosures.values()].map(row=>row.done));
    if(workDataInfrastructureFailureSet)throw workDataInfrastructureCause;
    workDataInfrastructurePhase='closed';
  }catch(error){workDataInfrastructureFailure(error);throw error;}
}
// Media owns its permanent uncertainty; maintenance only observes the existing
// late-bound hook. Missing/uninitialized media has not created a helper.
function workDataHelpersMayStillRun(){
  if(workDataInfrastructureFailureSet)return true;
  try{
    if(typeof MediaImageHooks==='undefined')return false;
    const inspect=MediaImageHooks.helperMayStillRun;
    return inspect!==undefined&&(typeof inspect!=='function'||inspect.call(MediaImageHooks)!==false);
  }catch{return true;}
}
// Every owner of helper processes, asked when the program closes (13ax) and when its start fails (13). Each one is asked, also
// when another has said yes already: the host of the old encryption jobs remembers what it has heard. The last two go with
// the old encryption: without the question they have no helpers. An owner that cannot answer counts as running.
function workDataAnyHelperMayStillRun(){
  let running=workDataHelpersMayStillRun();
  try{if(LocalSecretCrypto.helperMayStillRun()!==false)running=true;}catch{running=true;}
  for(const owner of [MigrationHooks,WorkDataMaintenanceRuntimeHooks])try{
    const ask=owner.helperMayStillRun;if(ask!==undefined&&(typeof ask!=='function'||ask.call(owner)!==false))running=true;
  }catch{running=true;}
  return running;
}
Object.assign(WorkDataMaintenanceHooks,{anyHelperMayStillRun:workDataAnyHelperMayStillRun,trackChild:workDataTrackChildClose,awaitChild:child=>workDataChildClosures.get(child)?.done||Promise.resolve(),
  admitHelper:workDataAdmitHelper,prepareInfrastructure:workDataPrepareInfrastructure,resumeInfrastructure:workDataResumeInfrastructure,
  closeInfrastructure:workDataCloseInfrastructure,helperMayStillRun:workDataHelpersMayStillRun});
WorkDataMaintenanceHooks.deferStewardWake = () => { workDataDeferredStewardWake = true; };
WorkDataMaintenanceHooks.deferBootWarmup = work => { if(typeof work!=='function')throw TypeError('boot warmup');workDataDeferredBootWarmup=work; };
WorkDataMaintenanceHooks.stewardTick = () => workDataMaintenance.accepting() ? workDataMaintenance.fresh('steward-intake', () => stewardRunTick()) : Promise.resolve({ skipped: true });
WorkDataMaintenanceHooks.schedulerTick = () => workDataMaintenance.accepting() ? workDataMaintenance.fresh('scheduler-tick', () => schedulerTick()) : Promise.resolve({ skipped: true });
WorkDataMaintenanceHooks.deferWake = (sessionId, reason) => { workDataDeferredAgentWakes.set(sessionId, reason); };
InternalMcpHooks.Hooks.run = (work, owner) => workDataMaintenance.continueOwner(owner, work);
MemoryCliHooks.Hooks.run = (work, owner) => workDataMaintenance.continueOwner(owner, work);
// Every request passes here (handleApi). While a backup, a switch or a move pauses the program, a new request is refused
// before anything is done for it, a GET as well: reading can write a cache. What running work needs to come to its end gets
// through: the answer to its question, its stop button, its own tools. The body of such a request is read here, to find out
// whose it is, and the route gets it from cachedBody (01 readJsonBody), because a body can be read only once.
const WorkDataIntake = (() => {
  // A body that is damaged or too large has the general codes: it has nothing to do with the pause.
  const fail = (suffix, statusCode = 409) => { const code=(/^body_/.test(suffix)?'api.':'work_data_setup.')+suffix;return Object.assign(Error(code),{code,apiCode:code,statusCode,retry:false}); };
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  async function readJson(req, max = 16384) {
    const chunks=[];let bytes=0;
    try {
      for await (const value of req) { const chunk=Buffer.from(value);bytes+=chunk.length;if(bytes>max) { chunk.fill(0);throw fail('body_too_large',413); }chunks.push(chunk); }
      const raw=Buffer.concat(chunks,bytes);try { const text=raw.toString('utf8');if(!Buffer.from(text).equals(raw))throw fail('body_invalid',400);let parsed;
        try { parsed=text.trim()?JSON.parse(text):{}; }catch { throw fail('body_invalid',400); }if(!object(parsed))throw fail('body_invalid',400);return parsed;
      }finally {raw.fill(0);}
    }finally {for(const chunk of chunks)chunk.fill(0);}
  }
  function create(host) {
    const cachedBodies=new WeakMap();
    const bypasses=(req,pathname)=>pathname==='/api/mcp/internal/request'||req.method==='POST'&&pathname==='/api/memory-cli'
      ||req.method==='GET'&&pathname==='/api/events/stream'||req.method==='POST'&&pathname==='/api/bootstrap';
    async function runHttp(req,pathname,work) {
      if(host.maintenance.entered('http'))return work();
      if(bypasses(req,pathname))return work(); // own signed grants, or finite setup; never wait for stream lifetime
      if(host.maintenance.accepting())return host.maintenance.run('http',work);
      // Only these finite receipt routes may read a body while closed. Every
      // other request, including GETs that can rebuild caches, refuses before IO.
      if(req.method!=='POST'||!host.receiptPath(pathname))throw fail('busy');
      const body=await readJson(req,65536),owner=host.receiptOwner(pathname,body);if(!owner)throw fail('receipt_owner_unavailable');
      cachedBodies.set(req,body);
      try{return await host.maintenance.continueOwner(owner,()=>host.maintenance.run('http',work));}
      finally{cachedBodies.delete(req);}
    }
    return Object.freeze({runHttp,bypasses,cachedBody:req=>cachedBodies.get(req)});
  }
  return Object.freeze({create,readJson});
})();
function workDataReceiptPath(pathname) {
  return ['/api/stop','/api/chat/answer','/api/question/heartbeat','/api/permission/decision','/api/plan/decision'].includes(pathname)
    || /^\/api\/missions\/[^/]+\/interventions\/[^/]+\/decision$/.test(pathname)||/^\/api\/agent-runs\/[^/]+$/.test(pathname)
    || /^\/api\/sessions\/[^/]+\/background\/stop$/.test(pathname);
}
function workDataReceiptOwner(pathname,body) {
  const proposedOwner=(live,sid,poolId)=>live&&live.run&&live.run.sessionId===sid&&!live.closing&&!live.stopRequested&&!live.ctrl?.signal?.aborted
    && !(typeof AGENT_RUN_TERMINAL!=='undefined'&&AGENT_RUN_TERMINAL.has(live.run.status))
    && typeof poolId==='string'&&poolId.length>0&&poolId.length<=128&&Array.isArray(live.run.taskPool)
    && live.run.taskPool.some(item=>item&&item.id===poolId&&item.status==='proposed')?live:null;
  if(pathname==='/api/stop'){const sid=safeSessionId(body.sessionId),checked=sid?sessionExecutionCheck(sid,body.expectedExecution):null;return checked?.ok?checked.owner:null;}
  let entry;
  if(pathname==='/api/chat/answer'||pathname==='/api/question/heartbeat')entry=pendingQuestions.get(String(body.questionId||body.toolUseId||''));
  else if(pathname==='/api/permission/decision')entry=pendingPermissions.get(String(body.requestId||''));
  else if(pathname==='/api/plan/decision')entry=pendingPlans.get(String(body.planId||''));
  else {
    const contract=/^\/api\/missions\/([^/]+)\/interventions\/([^/]+)\/decision$/.exec(pathname);
    if(contract){let sid,id;try{sid=decodeURIComponent(contract[1]);id=decodeURIComponent(contract[2]);}catch{return null;}entry=pendingPermissions.get(id)||pendingQuestions.get(id)||pendingPlans.get(id);
      if(!entry){if(!['approve','reject'].includes(body.action)||body.sessionId!==undefined&&body.sessionId!==sid)return null;const owners=[...activeAgentRuns.values()].filter(live=>proposedOwner(live,sid,id));return owners.length===1?owners[0]:null;}
      if(entry.sessionId!==sid)return null;}
    const run=/^\/api\/agent-runs\/([^/]+)$/.exec(pathname);
    if(run){const live=activeAgentRuns.get(run[1]);if(['pool_approve','pool_reject'].includes(body.action))return proposedOwner(live,body.sessionId,body.poolId);return body.action==='stop'&&live?.run?.sessionId===body.sessionId?live:null;}
    const background=/^\/api\/sessions\/([^/]+)\/background\/stop$/.exec(pathname);
    if(background){let sid;try{sid=decodeURIComponent(background[1]);}catch{return null;}if(typeof body.id!=='string')return null;
      if(body.id.startsWith('run:')){const live=activeAgentRuns.get(body.id.slice(4));return live?.run?.sessionId===sid?live:null;}
      if(body.id.startsWith('shell:')){const shell=shellSessions.get(body.id.slice(6));return shell?.running&&shell.sessionId===sid?shell:null;}
    }
  }
  if(!entry||body.sessionId!==undefined&&entry.sessionId!==body.sessionId)return null;
  return turnSettlers.get(entry.sessionId)||null;
}
Object.assign(WorkDataSetupHooks,WorkDataIntake.create({maintenance:WorkDataMaintenanceHooks,receiptPath:workDataReceiptPath,receiptOwner:workDataReceiptOwner}));
// The foundation probe already owns a late-bound host. Bind this same maintenance
// owner here rather than creating a foundation -> bootstrap dependency cycle.
PrivacyLocalDriveProbe.setHost({admitHelper:workDataAdmitHelper,trackChild:workDataTrackChildClose});
