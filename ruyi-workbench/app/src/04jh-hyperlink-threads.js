// Ruyi HyperLink: which thread still waits for a job, and what a thread got since its last turn ended.
// Receipts belong to a project folder. Whether a thread still waits for one lives in this process only: nothing here is
// written to disk, asks a component or starts a turn. After a restart it is empty, the records of the project are not. The end of a
// job that outlived its turn is kept with its news in the ledger of background work (11g), so that one survives.
const HyperLinkThreads=(()=>{
  const pending=['submitting','running','cancelling'], maxThreads=512, maxRows=64;
  const waiting=new Map(), results=new Map(), hearing=new Map();
  // A turn and a request carry what they may do along with every timer and promise they start, and it ends with them.
  // Work that goes on after them starts from here instead, with nothing of theirs.
  const plain=new (require('node:async_hooks').AsyncResource)('ruyi-hyperlink');
  const outside=work=>plain.runInAsyncScope(work);
  // The steward has a runner of its own and no turn that could be woken.
  const threadOf=ctx=>ctx?.session?.id && ctx.session.kind!=='steward'?String(ctx.session.id):'';
  const keyOf=(profile,id)=>profile+'/'+id;
  // The newest entry stands last, so the oldest thread and the oldest row go first.
  function keep(map,thread,key,value) {
    const rows=map.get(thread)||new Map();
    map.delete(thread); map.set(thread,rows);
    rows.delete(key); rows.set(key,value);
    while (rows.size>maxRows) rows.delete(rows.keys().next().value);
    while (map.size>maxThreads) map.delete(map.keys().next().value);
  }
  // Only what a later look needs of the caller. A whole conversation is not kept alive for a job.
  const turnOf=ctx=>Number(ctx.turnSeq ?? ctx.session.turnSeq)||0;
  // Where a work was made, for its receipt (04jc): the numbers of the thread and of the round, never what was said there.
  const madeIn=ctx=>{ const thread=threadOf(ctx), round=thread?turnOf(ctx):0; return /^[\w-]{1,80}$/.test(thread) && Number.isSafeInteger(round) && round>0?{thread,round}:{}; };
  const callerOf=ctx=>({session:{id:ctx.session.id,cwd:ctx.session.cwd,...(Array.isArray(ctx.session.mcpServers)?{mcpServers:[...ctx.session.mcpServers]}:{})},
    workingDir:ctx.workingDir,...(ctx.projectDir?{projectDir:ctx.projectDir}:{}),...(ctx.rlinkDenied?{rlinkDenied:ctx.rlinkDenied}:{})});
  function wait(ctx,{module,row,args,client,submits}) {
    const thread=threadOf(ctx), key=keyOf(module.id,row.jobId), old=waiting.get(thread)?.get(key), now=Date.now();
    if (!thread) return;
    // `turn`: the one that submitted it, also when a later turn asked again. Unknown when this process only heard of the
    // job by a question, as after a restart. `first`: the turn since which the thread waits.
    keep(waiting,thread,key,{thread,key,module,server:module.server,id:row.jobId,run:row.run,args,client,ctx:callerOf(ctx),turn:old?old.turn:submits?turnOf(ctx):undefined,first:old?.first ?? turnOf(ctx),
      operation:row.operation || old?.operation,identity:row.identity || old?.identity,mute:0,state:row.state,stage:row.stage,since:old?.since||now,heard:now,moved:now});
    for (const wake of listeners) wake();
  }
  function settle(thread,profile,id) {
    const rows=waiting.get(thread);
    if (!rows?.delete(keyOf(profile,id))) return false;
    if (!rows.size) waiting.delete(thread);
    return true;
  }
  // Whether this thread waits for the job, or without a thread whether anybody does.
  const waits=(profile,id,thread)=>(thread?[waiting.get(thread)]:[...waiting.values()]).some(rows=>rows?.has(keyOf(profile,id)));
  // The jobs of this thread that nobody has told it the end of. Read-only: it asks and changes nothing.
  const open=thread=>[...(waiting.get(String(thread||''))||new Map()).values()]
    .map(job=>({run:job.run,jobId:job.id,component:job.module.id,name:job.module.name,state:job.state,...(job.stage?{stage:job.stage}:{}),since:job.since}));
  // What a card of the turn needs of a receipt. No path, no name a component gave, no words of the user. A job that will
  // leave nothing to open (module.makes), such as a review, is no work at any time.
  function work(ctx,module,row) {
    const thread=threadOf(ctx);
    const job=waiting.get(thread)?.get(keyOf(module.id,row?.jobId)), operation=row?.operation || job?.operation;
    if (!thread || !row?.run || !row.jobId || module.makes({...row,operation})===false) return null;
    const {run,profile,identity=job?.identity,jobId,state,scope,quality_gate}=row, turn=turnOf(ctx);
    return {run,profile,identity,jobId,operation,state,scope,quality_gate,turn,
      artifacts:pending.includes(state)?[]:(row.artifacts||[]).filter(a=>a.role==='master').map(({ref,role,type})=>({ref,role,type}))};
  }
  function result(ctx,module,row) {
    const heard=work(ctx,module,row);
    if (heard) keep(results,threadOf(ctx),heard.run,heard);
  }
  // For the summary of the turn that ends now: what was heard in it or before, and never what a newer turn has heard while
  // this one took its time. The rows stay until that turn is saved (told). One that is not saved leaves them to the next.
  const heard=(thread,turn)=>[...(results.get(String(thread||''))?.values()||[])].filter(row=>!(row.turn>turn));
  function told(thread,rows) {
    const mine=results.get(String(thread||''));
    // The same job may have been heard of again meanwhile. That row is for the next turn.
    for (const row of rows) if (mine?.get(row.run)===row) mine.delete(row.run);
    if (mine && !mine.size) results.delete(String(thread));
  }
  // An answer that is still being written down (04k overheard) belongs to the turn in which it came. Its end waits for it,
  // but not for ever: what comes later is told by the next turn.
  function hear(thread,writing) {
    const id=String(thread||''), all=hearing.get(id)||new Set(); hearing.set(id,all);
    const over=writing.catch(()=>{}).finally(()=>{ all.delete(over); if (!all.size && hearing.get(id)===all) hearing.delete(id); });
    all.add(over);
    return over;
  }
  async function quiet(thread,limit) {
    const all=hearing.get(String(thread||''));
    if (!all?.size) return;
    let timer; const late=new Promise(resolve=>{ timer=setTimeout(resolve,limit); });
    await Promise.race([Promise.all(all),late]); clearTimeout(timer);
  }
  // These turns were taken back: the conversation no longer knows what it submitted there. A job of an earlier turn that
  // was only asked about there stays. The jobs go on and their
  // records are completed by the page, but nobody is woken for them.
  function forget(thread,turns) {
    const gone=new Set(turns||[]);
    for (const map of [waiting,results]) {
      const rows=map.get(String(thread||''));
      for (const [key,row] of rows||[]) if (gone.has(row.turn)) rows.delete(key);
      if (rows && !rows.size) map.delete(String(thread));
    }
  }
  const listeners=[], ledger={news:async()=>[]};
  return Object.freeze({pending,outside,madeIn,wait,settle,waits,open,jobs:()=>[...waiting.values()].flatMap(rows=>[...rows.values()]),work,result,heard,told,hear,quiet,forget,onWait:fn=>{ listeners.push(fn); },
    // The ends that came after their turn: [{id, work}] (11g fills this in).
    ledger});
})();
