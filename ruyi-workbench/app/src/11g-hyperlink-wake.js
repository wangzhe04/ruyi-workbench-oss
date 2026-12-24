// Ruyi HyperLink: a job that outlives its turn wakes its thread once.
// While the job goes on the thread is not finished: RuyiHyperLink.openJobs(threadId) says so to whoever wants to call it
// done (13i). When the job ends its result goes into the ledger of background work (11 persistBackgroundJob), and that
// wakes the thread as it does for a command or a helper (10 scheduleAgentWake). So the same guards hold: not after Stop
// or a rewind, not with agentAutoWake off, and only a few times in a row before the user speaks again. The result then
// waits in the ledger for the next turn. Nothing is asked while a turn or a helper of the thread runs: they ask themselves.
const HyperLinkWake=(()=>{
  const span=(name,usual)=>{ const n=Number(process.env[name]); return n>0?n:usual; };
  const every=span('RUYI_HYPERLINK_JOB_CHECK_MS',15000);
  // No answer for so long, or not one new word for so long: whatever became of the job, the thread stops waiting for it.
  const silence=span('RUYI_HYPERLINK_GPU_SILENCE_MS',10*60000), standstill=span('RUYI_HYPERLINK_JOB_STANDSTILL_MS',6*3600000);
  let timer=null, round=false;
  const looking=new Set();
  const busy=thread=>turnSettlers.has(thread) || activeChildren.has(thread) ||
    [...activeAgentRuns.values()].some(live=>live?.run?.sessionId===thread && !AGENT_RUN_TERMINAL.has(String(live.run.status||'')));
  // One turn of a command-line engine runs tools in a process of its own. Only the server wakes threads.
  function arm() {
    if (timer || round || RUNTIME.isMcpChild || !RUNTIME.token || !HyperLinkThreads.jobs().length) return;
    timer=HyperLinkThreads.outside(()=>setTimeout(()=>{ timer=null; void look(); },every));
    timer.unref?.();
  }
  // While work data is moved nothing new starts. The jobs wait for the next look.
  const hooks=()=>typeof WorkDataMaintenanceHooks!=='undefined'?WorkDataMaintenanceHooks:{};
  async function look() {
    // One round at a time, and one look at each job. A thread that starts to wait meanwhile is in the next round.
    if (round) return;
    round=true;
    try {
      if (hooks().accepting && !hooks().accepting()) return;
      const jobs=HyperLinkThreads.jobs().filter(job=>!looking.has(job.thread+job.key) && !busy(job.thread));
      const config=jobs.length?await readConfig():null;
      // Each job on its own: a component that answers slowly holds up nobody else's news.
      for (const job of jobs) {
        const key=job.thread+job.key;
        // Reading the settings took a moment.
        if (looking.has(key) || busy(job.thread) || !HyperLinkThreads.waits(job.module.id,job.id,job.thread)) continue;
        looking.add(key);
        void (hooks().fresh?hooks().fresh('hyperlink-wake',()=>check(job,config)):check(job,config)).catch(error=>logEvent({kind:'hyperlink_wake_error',sessionId:job.thread,error:String(error?.message||error).slice(0,300)}))
          .finally(()=>looking.delete(key));
      }
    } catch { /* the next look reads the settings again */ }
    finally { round=false; arm(); }
  }
  async function check(job,config) {
    const said=await RuyiHyperLink.lookAfter(job,config), now=Date.now();
    // The thread asked itself meanwhile, or works again. Then it has the answer, or the next look comes later.
    if (!HyperLinkThreads.waits(job.module.id,job.id,job.thread) || busy(job.thread)) return;
    if (said.gone) { HyperLinkThreads.settle(job.thread,job.module.id,job.id); return; }
    if (said.running) {
      // Only other words are progress. A worker in a line writes the same ones twice a second.
      const {words}=said;
      Object.assign(job,{heard:now,...(said.state?{state:said.state,stage:said.stage}:{}),...(words!==job.words?{words,moved:now}:{})});
      if (now-job.moved<standstill) return;
    }
    // Its own files say that it ended. The component gets a few more looks to answer for the result.
    if (said.state && !said.ended && !said.running) { job.ended??=now; if (now-job.ended<4*every) return; }
    else if (!said.ended && !said.running && now-job.heard<silence) return;
    await tell(job,said);
  }
  async function tell(job,said) {
    if (!fs.existsSync(sessionPath(job.thread))) { HyperLinkThreads.settle(job.thread,job.module.id,job.id); return; }
    const {row}=said, state=said.running?'running':said.state||'unknown', {statusTool}=job.module;
    const mains=(row?.artifacts||[]).filter(a=>job.module.isMain(a));
    // What the next card needs stands in the same row as the news, so neither comes without the other, also after a restart.
    const caller={...job.ctx,turnSeq:job.turn ?? job.first}, end=row||{run:job.run,profile:job.module.id,jobId:job.id,operation:job.operation,state:'unknown'};
    const work=HyperLinkThreads.work(caller,job.module,end);
    const report={component:job.module.id,job:job.id,state,...(row?{run:row.run,...(row.quality_gate?{quality_gate:row.quality_gate}:{}),...(row.reason?{reason:row.reason}:{})}:{}),
      ...(mains.length?{files:mains.length,main:{ref:mains[0].ref,type:mains[0].type}}:{}),
      next:row?'hyperlink {"action":"inspect","run":"'+row.run+'"}':said.waits?said.waits+' The job cannot be asked about before that. Do not submit it again.':'The result is not checked yet. Call '+statusTool+' with this job once. Do not submit it again.'};
    const status={done:'succeeded',partial:'succeeded',cancelled:'cancelled',failed:'failed',invalid:'failed'}[state]||'unknown';
    // Each piece of news has an id of its own. After "no answer" the thread may ask and wait for the same job again, and
    // the real end must not count as already delivered.
    const saved=await persistBackgroundJob({id:'component:'+job.run+'@'+Date.now().toString(36),kind:'component',sessionId:job.thread,name:job.module.name,job:job.id,status,exitCode:null,
      output:JSON.stringify(report),truncated:false,completedAt:nowIso(),wakeParent:true,...(work?{work}:{})});
    // A ledger that cannot be written is tried again a few times, then the thread is let go. Its card hears it all the same.
    const over=saved || (job.tries=(job.tries||0)+1)>=5;
    if (saved) HyperLinkThreads.told(job.thread,HyperLinkThreads.heard(job.thread).filter(old=>old.run===job.run));
    else if (over) HyperLinkThreads.result(caller,job.module,end);
    if (over) HyperLinkThreads.settle(job.thread,job.module.id,job.id);
  }
  // The news that this conversation has been told (11 marks it as seen), with the work of each.
  HyperLinkThreads.ledger.news=async session=>{
    const seen=new Set((session.backgroundJobSeen||[]).filter(id=>String(id).startsWith('component:')));
    return seen.size?(await readBackgroundJobs(session.id)).filter(row=>row.kind==='component' && row.work && seen.has(row.id)).map(({id,work})=>({id,work})):[];
  };
  HyperLinkThreads.onWait(arm);
  return Object.freeze({look});
})();
