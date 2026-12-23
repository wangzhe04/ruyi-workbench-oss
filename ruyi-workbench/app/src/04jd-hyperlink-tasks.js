// Ruyi HyperLink: submissions, the shared graphics card and waiting.
// A component owns its job after it has accepted it. This file decides who may submit now, reads what a component says
// about its queue and lets a caller stop waiting without ending the work.
const HyperLinkTasks=(()=>{
  const {token,list}=RuyiHyperLinkModules, {short,bounded}=HyperLinkReceipts;
  function wait(ms, signal) {
    return new Promise(resolve => {
      const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', finish); resolve(); };
      const timer = setTimeout(finish, ms);
      signal?.addEventListener('abort', finish, { once: true });
      if (signal?.aborted) finish();
    });
  }
  // A call to a component never carries the turn's abort signal: an aborted MCP
  // call ends the whole process tree of the component (McpClient.callTool) and with it
  // the running GPU jobs of every session. A steer or stop only stops waiting
  // for the answer. The call still completes in the component, where it is checked
  // or resumed by ID. Cancellation stays explicit.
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

  // ---- the words of a task ----
  // queued and running are both unfinished work, so they are one state with a stage. Other spellings are read, not kept.
  const states = { queued:'running', pending:'running', accepted:'running', submitted:'running', working:'running', processing:'running',
    completed:'done', complete:'done', succeeded:'done', success:'done', error:'failed', canceled:'cancelled', canceling:'cancelling' };
  function settled(result) {
    const state = typeof result?.state === 'string' && Object.hasOwn(states, result.state) ? states[result.state] : '';
    if (!state) return result;
    return { ...result, state, ...(['queued','pending'].includes(result.state) && result.stage === undefined ? { stage: 'queued' } : {}) };
  }
  // A declared component may say ok:false about a job that failed or was stopped. That is still an answer about the job.
  function ending(module, result) {
    return module.words && result?.ok === false && result.executed !== false && ['failed','cancelled'].includes(result.state) && module.jobId(result.id) ? { ...result, ok: true } : result;
  }
  // queue: {lane, ahead} is a field of the answer. A module may also read the older wording of its own component.
  function queueOf(module, result) {
    const told = result.queue;
    if (told && typeof told === 'object' && typeof told.lane === 'string' && token.test(told.lane) && ['running','cancelling'].includes(result.state))
      return { lane: told.lane, ...(bounded(told.ahead, 9999) ? { ahead: told.ahead } : {}) };
    return module.queue(result) || (result.stage === 'queued' ? { lane: 'studio' } : undefined);
  }
  function stageOf(module, result, queue) {
    return queue ? 'queued' : module.stage(result.stage) || result.state;
  }

  // ---- one card for everybody ----
  // Each service accepts one request at a time. A studio accepts
  // one submission at a time; it owns the job after the acknowledgement. Its
  // worker lock and ruyi.compute tickets, not a polling caller, guard the GPU.
  const activeCalls = new Map(), pendingGpu = new Map(), connections = new WeakMap();
  // Sessions share one connection. A submission of another session is accepted
  // within a moment, so wait for it here instead of sending the model away.
  // 0 means no wait.
  const admissionSetting = String(process.env.WCW_RLINK_ADMISSION_MS ?? '').trim();
  const admissionMs = admissionSetting && Number(admissionSetting) >= 0 && Number.isFinite(Number(admissionSetting)) ? Number(admissionSetting) : 20000;
  const slotWaiters = new Set();
  function connectionOf(client) {
    if (!connections.has(client)) connections.set(client, { snapshot: null });
    return connections.get(client);
  }
  // ruyi.compute.v1. The owner is the role of a component, so any short word is one.
  function computeSnapshot(value) {
    if (value?.schema !== 'ruyi.compute.v1' || !bounded(value.waiting, 63)) return null;
    if (value.state === 'idle' ? value.owner != null || value.waiting :
        value.state !== 'busy' || typeof value.owner !== 'string' || !token.test(value.owner)) return null;
    return { owner: value.owner || null, waiting: value.waiting, at: Date.now() };
  }
  // The tools that tell about an accepted job. Without a known holder that is the first component that has them.
  // The job of another thread is not for this one to look at or to stop.
  function advice(module, owner, own) {
    const known = module?.statusTool ? module : list([]).map(row => row.module).find(m => m.statusTool && m.infoTool);
    const records = owner?.listed ? ' The user can free the graphics card in the records of ' + (own ? 'this project.' : 'the project where that thread works.') : '';
    return 'Do other work before retrying.' + (owner?.id && known && own ? ' ' + known.name + ' still works on job ' + owner.id + ' of this thread. ' + known.statusTool + ' tells about it' +
      (known.cancelTool ? ', ' + known.cancelTool + ' stops it' : '') + '.' + records : owner?.id && known ?
      ' ' + known.name + ' works for another thread. Do not try to stop that work. Tell the user if it is urgent.' + records : known ? ' Have the submitting session check accepted jobs by ID with ' + known.statusTool + '.' : '') +
      (known?.infoTool ? ' Use ' + known.infoTool + ' to refresh device availability.' : '');
  }
  // ---- how long one job may keep the graphics card from everybody ----
  // Without ruyi.compute.v1 nobody but the component knows when its job ends. The reservation goes when the component
  // says that the job ended or that it does not know it. A job nobody asked about for hours is no reason: the core asks
  // first (04k askHolders). Then the reservation also goes when the component gave no answer for `silence`, or when it
  // kept saying the same words for `standstill`. The job itself is not touched.
  const span = (name, usual) => { const text = String(process.env[name] ?? '').trim(), n = Number(text); return text && Number.isFinite(n) && n >= 0 ? n : usual; };
  const silence = span('RUYI_HYPERLINK_GPU_SILENCE_MS', 10*60000), standstill = span('RUYI_HYPERLINK_GPU_STANDSTILL_MS', 60*60000);
  const ended = ['done','partial','failed','cancelled'];
  function reserve(key, owner) {
    Object.assign(owner, { heard: Date.now(), moved: Date.now(), silentSince: 0 });
    pendingGpu.set(key, owner);
  }
  // Whether an answer of the status tool says for certain that this job is over: a final state, or the code for a job the
  // component does not know (<component>.unknown_job). A refusal (executed:false), an error text or a time-out says nothing.
  const over = result => !!result && result.executed !== false && (ended.includes(result.state) || result.ok === false && /(?:^|[._])unknown_job$/.test(String(result.code||'')));
  // What the component said about this job when it was asked, null for no answer. True when the card is free again.
  // `replaced`: the program that had the job is gone and another one answers.
  function heard(key, result, replaced = false) {
    const owner = pendingGpu.get(key), now = Date.now();
    if (!owner) return false;
    if (over(result)) return pendingGpu.delete(key);
    if (!['running','cancelling'].includes(result?.state)) {
      // Another program answers, and says nothing about a job it never had.
      if (replaced && result && result.executed !== false && result.retryable !== true) return pendingGpu.delete(key);
      owner.silentSince ||= now;
      return now - owner.silentSince >= silence && pendingGpu.delete(key);
    }
    const words = JSON.stringify([result.state, result.stage, result.progress, result.queue]);
    Object.assign(owner, { heard: now, silentSince: 0 });
    if (owner.words !== words) Object.assign(owner, { words, moved: now });
    else if (owner.module?.words && now - owner.moved >= standstill) return pendingGpu.delete(key);
    return false;
  }
  const freeAt = owner => owner.module?.words ? Math.max(Date.now(), owner.silentSince ? owner.silentSince + silence : owner.moved + standstill) : undefined;
  // The reservation of one job, for its row in the history. freeAt: when it goes if nothing changes until then.
  function holds(key) {
    const owner = pendingGpu.get(key);
    return owner && !owner.guarded ? { since: owner.start, quietMs: Date.now() - owner.moved, freeAt: freeAt(owner) } : undefined;
  }
  function admit(kind, ctx, gpu = false, snapshot = null, module = null) {
    const actor = ctx?.session?.id || ctx?.sessionId, mine = owner => !!actor && owner.actor === actor;
    const snapshotFresh = snapshot && bounded(Date.now() - snapshot.at, 5000);
    const busy = (resource, owner, queueAhead = 0) => ({
      busy: { ok: false, code: 'resource_busy', executed: false, retryable: true, resourceTypes: [resource],
        holder: owner ? { group: owner.group, heldMs: Math.max(0, Date.now() - owner.start),
          ...(owner.heard ? { component: owner.module?.name, freeAt: freeAt(owner), ...(mine(owner) ? { jobId: owner.id } : { otherThread: true }) } : {}) } : null,
        queueAhead, retryAfterMs: 2000, error: 'Local compute is busy. Nothing was submitted.', hint: advice(owner?.module || module, owner?.heard && owner.module?.source === 'declared' ? owner : null, !!owner && mine(owner)) }
    });
    if (activeCalls.has(kind)) return busy(kind, activeCalls.get(kind));
    if (gpu) {
      // v1 has 64 tickets including the owner. Each component must independently
      // demonstrate the shared arbiter. Without that evidence even a detached
      // legacy job counts against the single local device until a terminal status.
      if (snapshotFresh && snapshot.waiting === 63)
        return busy('toolbox-gpu', { group: snapshot.owner, start: snapshot.at }, 64);
      for (const owner of [...activeCalls.values(), ...pendingGpu.values()]) {
        // A live connection retains the v1 capability, never an old queue depth.
        if (owner.gpu && !(owner.guarded && snapshot)) return busy('toolbox-gpu', owner);
      }
      if (pendingGpu.size >= 64) return busy('toolbox-gpu', pendingGpu.values().next().value, pendingGpu.size);
    }
    const owner = { actor, group: actor ? kind + ':' + short(String(actor)).slice(0, 10) : kind,
      start: Date.now(), gpu, guarded: !!snapshot, module };
    activeCalls.set(kind, owner);
    return { owner, release: () => {
      if (activeCalls.get(kind) !== owner) return;
      activeCalls.delete(kind);
      for (const wake of [...slotWaiters]) wake();
    } };
  }
  const lineOf = module => module.id + '-submit';
  // Waiters try again in the order in which they came.
  async function admitSubmission(module, ctx, gpu, connection, signal) {
    const kind = lineOf(module), until = Date.now() + admissionMs;
    for (let waited = false; ; waited = true) {
      signal?.throwIfAborted();
      const slot = admit(kind, ctx, gpu, connection.snapshot, module), left = until - Date.now();
      if (!slot.busy || !activeCalls.has(kind) || left <= 0) return { ...slot, waited };
      await new Promise(resolve => {
        const wake = () => { clearTimeout(timer); slotWaiters.delete(wake); signal?.removeEventListener('abort', wake); resolve(); };
        const timer = setTimeout(wake, left);
        slotWaiters.add(wake);
        signal?.addEventListener('abort', wake, { once: true });
        if (signal?.aborted) wake();
      });
    }
  }
  return Object.freeze({wait,INTERRUPTED,answer,settled,ending,reserve,heard,over,holds,queueOf,stageOf,connectionOf,computeSnapshot,admit,admitSubmission,lineOf,activeCalls,pendingGpu});
})();
