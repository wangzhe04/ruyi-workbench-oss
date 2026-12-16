// Resident local embedding transport and shared provider. Server dependencies are Node built-ins.
const SemanticRuntimeClient = (() => {
// Pure built-ins, intended for the production06hb transport. No idle timer exists.
const cp=require('node:child_process'),path=require('node:path'),crypto=require('node:crypto'),{promisify}=require('node:util');
const owners=new Map(),WARM=Symbol('public-startup-warmup'),SOFT_TIMEOUT=Symbol('soft-timeout'),CALLER_ABORT=Symbol('caller-abort'),LEASE_RANK=Object.freeze({query:0,interactive:1,background:2}),WARM_TEXT='Local semantic runtime warmup.',unavailable=(reason,state=reason)=>({ok:false,available:false,reason,state}),fault=code=>Object.assign(Error(code),{code});
function aborted(signal){if(signal?.aborted)throw signal.reason===undefined?fault('ABORT_ERR'):signal.reason;}
async function observeProcess(pid) {
 if (!Number.isSafeInteger(pid) || pid < 1) throw fault('semantic.invalid_pid');
 if (process.platform !== 'win32') throw fault('semantic.process_observer_unavailable');
 const script = `$ErrorActionPreference = "Stop"
try { $p = Get-Process -Id ${pid} } catch {
 if ($_.FullyQualifiedErrorId -cne "NoProcessFoundForGivenId,Microsoft.PowerShell.Commands.GetProcessCommand") { throw }
 [ordered]@{exists=$false} | ConvertTo-Json -Compress
 return
}
[ordered]@{exists=$true;pid=$p.Id;creationFileTime=[string]$p.StartTime.ToUniversalTime().ToFileTimeUtc()} | ConvertTo-Json -Compress`;
 const powershell = path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
 const result = await promisify(cp.execFile)(powershell,['-NoProfile','-NonInteractive','-Command',script],{cwd:path.dirname(process.execPath),windowsHide:true,encoding:'utf8',timeout:10000});
 return JSON.parse(result.stdout);
}
function checkedObservation(row, pid) {
 const {exists, pid: reportedPid, creationFileTime} = row || {};
 if (!Number.isSafeInteger(pid) || pid < 1) throw fault('semantic.owner_identity');
 if (exists === false && (reportedPid === undefined || reportedPid === pid) && creationFileTime == null) {
  return reportedPid === undefined ? {exists:false} : {exists:false, pid};
 }
 // ToFileTimeUtc() emits decimal ticks through 9999-12-31 UTC. Different spellings must never imply PID reuse.
 if (exists !== true || reportedPid !== pid || typeof creationFileTime !== 'string' ||
     !/^[1-9][0-9]{0,18}$/.test(creationFileTime) ||
     (creationFileTime.length === 19 && creationFileTime > '2650467743999999999')) throw fault('semantic.owner_identity');
 return {exists:true, pid, creationFileTime};
}
function create(host){const pending=new Map(),observe=host.observe||observeProcess,spawn=host.spawn||cp.spawn;let owner=null,starting=null,startingFailure=null,generation=0,serial=0,disposed=false,busy=false,waitSerial=0,faulted=false,faultUntil=0,faultStreak=0,descriptorValue={available:false,state:'cold',modelFingerprint:''};const recent={query:100,document:110},metrics={starts:0,requests:0,kills:0,stops:0,cleanupFailures:0,queryTexts:0,documentTexts:0,warmupTexts:0,unknownExits:0,peakRssBytes:0,faultRetries:0,softTimeouts:0,softTrips:0,queueWaits:0,startupTimeouts:0,coldStartRetries:0,callerAborts:0},waiters=[];
 // 150 号文 S1:可用性失败(进程在观测前就退出、ready ok:false、资产缺失、起不来、预热失败)只让运行时进入带退避的
 // 冷却期,冷却过后下一次请求重新尝试启动 —— 资产修好后不重启应用也能恢复。契约违例(ready 契约、校验失败等)仍记
 // startingFailure,由消费方降级为关键词基线;配置/模型变化与 restart 照旧清零。
 const availabilityCodes=new Set(['semantic.owner_identity','semantic.invalid_pid','semantic.process_observer_unavailable','semantic.warmup_unavailable','ENOENT','EACCES','EPERM','EBUSY','ENOEXEC','UNKNOWN']),availabilityErrors=new WeakSet();
 function availabilityFailure(e){return !!e&&(typeof e==='object'&&availabilityErrors.has(e)||availabilityCodes.has(e.code)||host.isAvailabilityFailure?.(e)===true);}
 function stableFor(record){return !!record&&Number.isFinite(record.readyAt)&&Date.now()-record.readyAt>=(Number.isFinite(host.faultStableMs)?Math.max(0,host.faultStableMs):60000);}
 function markFaulted(){if(!faulted){/* 150 S10: a worker that stayed up for the stable window earned forgiveness even if it was idle. */if(stableFor(owner))faultStreak=0;faultStreak=Math.min(faultStreak+1,6);const base=Number.isFinite(host.faultRetryMs)?Math.max(0,host.faultRetryMs):30000,cap=Number.isFinite(host.faultRetryMaxMs)?Math.max(base,host.faultRetryMaxMs):300000;faultUntil=Date.now()+Math.min(cap,base*2**(faultStreak-1));}faulted=true;}
 function clearFault(){faulted=false;faultStreak=0;faultUntil=0;}
 function descriptor(){return {...descriptorValue,resident:true};}
 // 151 first start (gemma-first-start-unavailable, full-first-cold-start-timeout): on the first launch after unzipping or
 // a reboot, host verification (hashing the pinned model and runtime, contract verify, resident homes recovery, observing
 // this server) ran inside the 20 s post-spawn startup timer. A cold disk or an antivirus scan made that first attempt time
 // out, the timeout entered the fault cooldown, and search and memory recall said "unavailable" for 30 s or more.
 //  (A) Every attempt records monotonic stage marks; stats().lastStartup keeps the last one (stage names, milliseconds and
 //      a diagnostic code only, never a path or text). A startup timeout reports semantic.startup_timeout and its stage.
 //  (B) Host verification has its own cancellable budget (verifyMs, 120 s); the startupMs timer starts at spawn.
 //  (C) A timeout before this client ever had a warm worker is a cold start, not a fault: no cooldown, the descriptor keeps
 //      saying loading and one prompt retry is due (coldRetryMs), at most coldStartRetries times; later timeouts take the
 //      ordinary backoff. Any other stop cancels a scheduled retry.
 const VERIFY_STAGES=new Set(['lockHash','contractVerify','homesRecover','serviceObserve']),SAFE_CODE=/^[A-Za-z0-9_.:-]{1,80}$/;
 const monotonicNow=typeof host.monotonicNow==='function'?host.monotonicNow:(perf=>()=>perf.now())(require('node:perf_hooks').performance);
 let everReady=false,coldTimeouts=0,coldRetryTimer=null,startupAttempts=0,lastStartup=null;
 const verifyBudgetMs=()=>Number.isFinite(host.verifyMs)?Math.max(1,host.verifyMs):120000;
 const coldRetryLimit=()=>Number.isSafeInteger(host.coldStartRetries)?Math.max(0,host.coldStartRetries):2;
 const coldRetryDelayMs=()=>Number.isFinite(host.coldRetryMs)?Math.max(0,host.coldRetryMs):1000;
 function traceElapsed(t){return Math.max(0,Math.round(monotonicNow()-t.t0));}
 // Marks are the time each stage began, in ms since the attempt began; `stage` is the one still running.
 function traceEnter(record,stage){const t=record.trace;if(!t||t.done)return;t.stage=stage;if(t.marks[stage]===undefined)t.marks[stage]=traceElapsed(t);}
 function traceFinish(record,outcome,code){const t=record.trace;if(!t||t.done)return;t.done=true;lastStartup=Object.freeze({attempt:t.attempt,cold:t.cold,outcome,startupStage:t.stage,elapsedMs:traceElapsed(t),marks:Object.freeze({...t.marks}),...(typeof code==='string'&&SAFE_CODE.test(code)?{diagnosticCode:code}:{})});}
 function clearColdRetry(){if(coldRetryTimer){clearTimeout(coldRetryTimer);coldRetryTimer=null;}}
 // What a stopped record leaves in the descriptor. A cold-start timeout keeps saying loading: its retry is already due.
 function stoppedDescriptor(r,state){const t=r?.timedOut;return {available:false,state:t?.cold?'loading':state,modelFingerprint:'',...(t?{diagnosticCode:'semantic.startup_timeout',startupStage:t.stage}:{})};}
 function startupTimedOut(record){
  if(record.cancelled||record.stopReason||disposed||owner!==record)return;
  const cold=!everReady&&coldTimeouts<coldRetryLimit();
  if(cold)coldTimeouts++;
  record.timedOut=Object.freeze({cold,stage:record.trace.stage});record.cancelled=true;metrics.startupTimeouts++;
  traceFinish(record,'timeout','semantic.startup_timeout');
  // stop() skips the fault cooldown for this record's cold timeout (see there); its generation bump comes first.
  const stopping=stop('timeout'),g=generation;
  void stopping.then(result=>{if(cold&&!disposed&&g===generation&&result?.cleanupStatus==='observed'&&result.workerExited===true)scheduleColdRetry();},()=>{});
 }
 function scheduleColdRetry(){clearColdRetry();const g=generation;coldRetryTimer=setTimeout(()=>{coldRetryTimer=null;if(disposed||g!==generation||starting||owner)return;metrics.coldStartRetries++;void prepare({budgetMs:20000,deadline:Date.now()+20000}).catch(()=>{});},coldRetryDelayMs());coldRetryTimer.unref?.();}
 // 152 L5a: one worker lease, handed to the oldest waiter of the best rank (query > interactive > background).
 // A waiter gives up at its own deadline less one estimated encode; maxWaitMs:0 keeps the old reply-overloaded-now contract.
 // 152 L5b soft-timeout breaker, half-open since 2026-12-01: three consecutive soft timeouts pause admission briefly
 // (softTimeoutProbeMs, 1 s), then requests are admitted again one lease at a time as probes. The first success closes
 // the breaker; every further soft timeout before that success doubles the pause up to softTimeoutCooldownMs (30 s).
 // The old fixed 30 s pause admitted nothing, so nothing could show the worker was healthy: three long messages that
 // each exceed their own send budget (a request-size timeout, not worker distress) kept every short send on the
 // keyword baseline for 30 s. Sustained slowness still converges to the 30 s pause.
 let softStreak=0, softCooldownUntil=0, softTrips=0;
 const softCap=()=>Number.isFinite(host.softTimeoutCooldownMs)?Math.max(0,host.softTimeoutCooldownMs):30000;
 function softPauseMs(){
  const cap=softCap();
  const base=Math.min(cap,Number.isFinite(host.softTimeoutProbeMs)?Math.max(0,host.softTimeoutProbeMs):1000);
  return Math.min(cap,base*2**Math.min(softTrips-1,16));
 }
 function softTimeout(admittedAt){
  metrics.softTimeouts++;
  // Half-open long enough to have sat out a full capped pause before this request was even admitted: the old episode
  // is over. Measured at admission, so a slow probe's own run time never counts as idle time.
  if(softTrips>0&&Number.isFinite(admittedAt)&&admittedAt-softCooldownUntil>softCap())softTrips=0;
  if(softTrips>0||++softStreak>=3){
   softTrips++;metrics.softTrips++;
   softCooldownUntil=Date.now()+softPauseMs();
   softStreak=0;
  }
  return unavailable('timeout');
 }
 function softReset(){softStreak=0;softTrips=0;softCooldownUntil=0;}
 // Callers that poll on 'overloaded' learn how long the pause still lasts instead of spinning through their budget.
 function softPaused(){const left=softCooldownUntil-Date.now();return left>0?{...unavailable('overloaded'),retryAfterMs:left}:null;}
 function release(){
  const now=Date.now();
  for(const waiter of [...waiters])if(waiter.until<=now){waiter.leave();waiter.resolve(false);}
  let best=-1;for(let n=0;n<waiters.length;n++){const w=waiters[n];if(best<0||w.rank<waiters[best].rank||w.rank===waiters[best].rank&&w.seq<waiters[best].seq)best=n;}if(best<0){busy=false;return;}const w=waiters[best];w.leave();busy=true;w.resolve(true);}
 function acquire(options,deadline,role,texts){if(!busy){busy=true;return true;}const now=Date.now(),wait=Number.isFinite(options.maxWaitMs)?Math.max(0,options.maxWaitMs):Infinity,until=Math.min(deadline-estimateEncodingBudget(role,texts.length,role==='query'?texts:undefined),now+wait);if(!(until>now)||waiters.length>=16)return false;metrics.queueWaits++;
  const rank=Object.hasOwn(LEASE_RANK,options.priority)?LEASE_RANK[options.priority]:role==='query'?0:1;
  return new Promise((resolve,reject)=>{const w={rank,until,seq:++waitSerial,resolve};w.leave=()=>{const at=waiters.indexOf(w);if(at>=0)waiters.splice(at,1);clearTimeout(w.timer);options.signal?.removeEventListener('abort',w.abort);};w.timer=setTimeout(()=>{w.leave();resolve(false);},until-now);w.timer.unref?.();w.abort=()=>{w.leave();reject(options.signal.reason===undefined?fault('ABORT_ERR'):options.signal.reason);};options.signal?.addEventListener('abort',w.abort,{once:true});waiters.push(w);if(options.signal?.aborted)w.abort();});}
 // 152 L5b: the worker checks deadlineMs itself and answers timeout after its current text. Only a worker that stays
 // silent past the deadline plus this grace is treated as hung and reaped; a late but answered request is a soft timeout.
 function grace(){return Math.min(5000,Math.max(500,Math.ceil(2*Math.max(recent.query,recent.document))));}
 // A stalled parent may see both timers overdue while the worker's reply is already
 // buffered in the pipe. Give I/O a turn and recheck the same in-flight lease.
 function checkHungWorker(record,id){
  const request=pending.get(id);
  if(!request)return;
  require('node:timers').setImmediate(()=>{
   if(pending.get(id)!==request || owner!==record || record.stopReason)return;
   const stopping=stop('timeout');
   settle(id,unavailable('timeout'));
   void stopping.catch(()=>{});
  });
 }
 function settle(id,value,error,rejected=false){const r=pending.get(id);if(!r)return;pending.delete(id);clearTimeout(r.timer);rejected?r.reject(error):r.resolve(value);}
 function current(record,signal){aborted(signal);if(!record||owner!==record||owners.get(record.key)!==record||record.state!=='ready')throw fault('semantic.owner_changed');}
 // 152 end (2026-12-01, maintainer decision "long messages get a budget by length"): a query's encode cost grows with
 // its tokens. Measured on D5 Gemma (Ryzen 5 5500) it is about 15 ms + 1.07 ms/token for Chinese, English, code and
 // mixed text alike. The client learns fixed + per-token cost from replies (tokenCounts, workerEncodeMs) and, given the
 // query texts, estimates from a token count predicted before encoding (deliberately on the long side). The prediction
 // stops at the model's 512-token limit: the worker refuses longer queries outright, so no query needs more than that.
 // The per-text average stays for count-only callers and documents: averaged over long messages it would make every
 // later short query look as expensive.
 const QUERY_COST_PRIOR=Object.freeze({fixedMs:15,msPerToken:1.1}),QUERY_TOKEN_LIMIT=512,querySamples=[];let queryTokenRatio=1;
 // Raw prediction: CJK/Hangul/full-width 0.85 token per unit, everything else 0.34, plus 10 for the task prefix. At
 // 0.34 per unit or more, 1,500 units already pass the limit, so longer text is not scanned.
 function rawQueryTokens(query){if(query.length>1500)return Infinity;let dense=0;for(let n=0;n<query.length;n++){const c=query.charCodeAt(n);if(c>=0x2e80&&c<=0x9fff||c>=0xac00&&c<=0xd7af||c>=0xd800&&c<=0xdfff||c>=0xf900&&c<=0xfaff||c>=0xff00&&c<=0xffef)dense++;}return 10+dense*0.85+(query.length-dense)*0.34;}
 // Scripts the fixed rates undercount (Cyrillic, Thai, base64, ...) raise a learned ratio; the ratio never lowers the
 // prediction, because one language's overestimate must not shorten the next message in another.
 function predictQueryTokens(query){return Math.min(QUERY_TOKEN_LIMIT,Math.ceil(rawQueryTokens(query)*Math.max(1,queryTokenRatio)));}
 // Samples are {tokens, ms, at} from replies, or {tokens, ms, at, censored:true} lower bounds from timeouts (below).
 // Every sample expires: replies after querySampleTtlMs (5 min), bounds after queryCensorTtlMs (2 min). A query refused
 // before dispatch adds no sample, so expiry is what lets an estimate set by a slow period come down again. (The learned
 // token ratio does not expire; it moves only with replies, and the clamps below hold at its maximum.)
 function liveQuerySamples(){const now=Date.now(),ttl=s=>s.censored?(Number.isFinite(host.queryCensorTtlMs)?Math.max(0,host.queryCensorTtlMs):120000):(Number.isFinite(host.querySampleTtlMs)?Math.max(0,host.querySampleTtlMs):300000);for(let n=querySamples.length-1;n>=0;n--){const s=querySamples[n];if(!(now-s.at>=0&&now-s.at<ttl(s)))querySamples.splice(n,1);}return querySamples;}
 // Review rounds 3-5: a mean, and then a Theil-Sen fit, both let a few slow replies (contention during an explicit search
 // with an 8 s budget) set the line, until short or mid-length sends were refused before dispatch. Replies are now fitted
 // in two groups. Short replies (<128 tokens) set the fixed cost, long replies set the per-token cost, each as a median,
 // alternated a few times so each uses the other's current value. With three or more replies in a group, one slow reply
 // moves neither median; with one or two, the clamps are what bound it. The clamps keep short sends going whatever the
 // samples say: fixed <= 300 ms and per-token <= 5x the reference, so a query of up to 89 predicted tokens (about 35
 // ASCII or 14 CJK characters even at the maximum learned token ratio, far more at the usual one) is estimated at <=
 // (300 + 5.5*89)*1.3 + 20 = 1047 ms, which fits the 1200 ms send cap with its 150 ms overhead. It is always dispatched
 // and keeps the model fed. Timeout bounds are not fitted: they are floors applied afterwards (below).
 const QUERY_FIXED_MAX_MS=300,QUERY_SLOPE_MAX=5,QUERY_LONG_TOKENS=128;
 function medianOf(values){const s=values.slice().sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:(s[m-1]+s[m])/2;}
 function queryCostModel(){
  const samples=liveQuerySamples(),prior=QUERY_COST_PRIOR;
  const replies=samples.filter(s=>!s.censored),short=replies.filter(s=>s.tokens<QUERY_LONG_TOKENS),long=replies.filter(s=>s.tokens>=QUERY_LONG_TOKENS);
  let fixed=prior.fixedMs,b=prior.msPerToken;
  for(let round=0;round<4;round++){
   if(short.length)fixed=Math.min(QUERY_FIXED_MAX_MS,Math.max(0,medianOf(short.map(s=>s.ms-b*s.tokens))));
   if(long.length)b=Math.min(QUERY_SLOPE_MAX*prior.msPerToken,Math.max(0.5*prior.msPerToken,medianOf(long.map(s=>(s.ms-fixed)/s.tokens))));
  }
  return {fixedMs:fixed,msPerToken:b,bounds:samples.filter(s=>s.censored)};
 }
 // A live timeout bound for a size at or below this one is a floor, scaled by tokens (as if it had no fixed cost, so it
 // never overstates a longer query). Bounds start at 128 predicted tokens, so short queries never see one.
 function queryCostMs(model,tokens){let ms=model.fixedMs+model.msPerToken*tokens;for(const s of model.bounds)if(s.tokens<=tokens)ms=Math.max(ms,s.ms*tokens/s.tokens);return ms;}
 function pushQuerySample(sample){querySamples.push(sample);if(querySamples.length>16)querySamples.shift();return sample;}
 // elapsedMs (the client's wall time) is used only for an on-time reply from a worker that reports no workerEncodeMs;
 // the packaged Gemma worker reports it (monotonic, immune to client stalls and clock jumps). Returns whether a sample
 // was recorded.
 function learnQueryCost(value,texts,elapsedMs){
  const tokens=value?.ok===true&&Array.isArray(value.tokenCounts)&&texts.length===1?value.tokenCounts[0]:NaN,reported=value?.metrics?.workerEncodeMs;
  const ms=Number.isFinite(reported)?reported:elapsedMs;
  if(!Number.isSafeInteger(tokens)||tokens<1||tokens>4096||!Number.isFinite(ms)||ms<=0||ms>=60000)return false;
  pushQuerySample({tokens,ms,at:Date.now()});
  const raw=rawQueryTokens(texts[0]);if(raw<QUERY_TOKEN_LIMIT)queryTokenRatio=queryTokenRatio*0.7+Math.min(4,Math.max(0.25,tokens/raw))*0.3;
  return true;
 }
 // A timed-out query: the live worker answers past its deadline with EG2_DEADLINE and no token count or worker time, so
 // the only evidence is that the predicted tokens took longer than the time reserved for them. For a long prediction
 // (>=128 tokens: the undercounted long message this exists for) record a lower bound of 1.25x the reserved estimate
 // (never the floor-padded budget, never wall time past it: a main-thread stall, sleep or clock jump is not encode cost;
 // at most 1.25 s). As a floor it lifts that size's estimate (and, scaled, longer ones) to about 1.6x the reserved time
 // with the 1.3 margin, however many ordinary long replies are live. Short queries cost tens of ms, so their timeouts are
 // stalls and teach nothing. A new bound replaces earlier, lower bounds for the same predicted size; it expires after
 // queryCensorTtlMs (2 min) and is dropped once the same request's late reply records a real sample.
 function learnQueryTimeout(texts,elapsedMs,budgetMs,reservedMs){
  if(texts.length!==1)return null;const tokens=predictQueryTokens(texts[0]),spent=Math.min(elapsedMs,budgetMs,reservedMs,1000);
  if(tokens<QUERY_LONG_TOKENS||!Number.isFinite(spent)||spent<=0)return null;
  const ms=spent*1.25;
  for(let n=querySamples.length-1;n>=0;n--){const s=querySamples[n];if(s.censored&&s.tokens===tokens&&s.ms<=ms)querySamples.splice(n,1);}
  return pushQuerySample({tokens,ms,at:Date.now(),censored:true});
 }
 function dropQuerySample(sample){const at=querySamples.indexOf(sample);if(at>=0)querySamples.splice(at,1);}
 function estimateEncodingBudget(role,count,texts){if(!['query','document'].includes(role)||!Number.isSafeInteger(count)||count<0||count>16)throw TypeError('semantic.invalid_budget_estimate');
  if(role==='query'&&texts!==undefined){if(!Array.isArray(texts)||texts.length!==count||texts.some(x=>typeof x!=='string'))throw TypeError('semantic.invalid_budget_estimate');const c=queryCostModel();let ms=0;for(const query of texts)ms+=queryCostMs(c,predictQueryTokens(query));return count?Math.min(60000,Math.ceil(ms*1.3+20)):0;}
  return count?Math.min(60000,Math.ceil(recent[role]*count*1.3+20)):0;}
 async function finalize(r){if(r.finalizing)return r.finalizing;r.finalizing=(async()=>{let observation,observed=false;try{if(r.identityReady)await r.identityReady.catch(e=>{if(!r.absentAtIdentity&&!r.identity)throw e;});if(r.closed&&r.identity){observation=await observe(r.identity.pid);const checked=checkedObservation(observation,r.identity.pid);observed=!checked.exists||checked.creationFileTime!==r.identity.creationFileTime;}else if(r.closed&&r.absentAtIdentity){/* S1: the child closed and the OS table already showed its pid absent before identity: observed exit. */observation=r.absentAtIdentity;observed=true;}}catch(e){r.cleanupFailure={value:e};}const outcome={cleanupStatus:observed?'observed':'unknown',workerExited:observed,identity:r.identity||null,postStopOs:observation||null,close:{observed:!!r.closed,code:r.code??null,signal:r.signal??null}};r.cleanup=outcome;if(!observed){r.state='unknown';metrics.unknownExits++;descriptorValue={available:false,state:'unknown',modelFingerprint:descriptorValue.modelFingerprint};return outcome;}if(r.settings.onObservedExit)try{await r.settings.onObservedExit();}catch(e){r.cleanupFailure={value:e};r.state='cleanup-failed';descriptorValue={available:false,state:r.state,modelFingerprint:descriptorValue.modelFingerprint};return {...outcome,cleanupFailed:true};}r.state='closed';if(owners.get(r.key)===r)owners.delete(r.key);if(owner===r)owner=null;return outcome;})();return r.finalizing;}
 async function stop(reason='disabled'){if(reason==='idle')throw fault('semantic.idle_unload_disabled');generation++;softReset();clearColdRetry();/* 152 L5b: any stop settles every pending request itself. Disarm their hung-worker timers first: a timer left from a
   soft-timed-out request must not fire stop('timeout') mid-way and re-mark the fault an explicit restart just cleared. */for(const p of pending.values())clearTimeout(p.timer);metrics.stops++;const r=owner;/* 151 (C): neither the cold-start timeout nor a fault reported by that record while it is being stopped enters the cooldown. */if(['fault','timeout'].includes(reason)){if(r?.timedOut?.cold!==true)markFaulted();}else if(['disabled','model-change','config-change'].includes(reason))clearFault();if(!r){if(starting){const s=starting;s.cancelled=true;await s.staged;if(s.child)return stop(reason);}descriptorValue={available:false,state:reason,modelFingerprint:''};return {ok:true,cleanupStatus:'observed',workerExited:true,state:reason};}if(r.stopPromise)return r.stopPromise;r.state='stopping';descriptorValue={...descriptorValue,available:false,state:r.timedOut?.cold?'loading':'stopping'};r.stopReason=reason;r.stopPromise=(async()=>{if(!r.child){r.cancelled=true;await r.staged;if(!r.child){descriptorValue=stoppedDescriptor(r,reason);return {ok:true,cleanupStatus:'observed',workerExited:true,state:reason};}}// Keep the newly spawned process available to its bounded initial identity probe.
try{await r.identityReady;}catch{/* Missing identity remains unproved. */}try{r.child.stdin.end();}catch{}let timer;await Promise.race([r.exited,new Promise(resolve=>{timer=setTimeout(resolve,150);})]);clearTimeout(timer);if(!r.closed&&r.identity){metrics.kills++;try{r.child.kill();}catch(e){r.cleanupFailure={value:e};}}await Promise.race([r.exited,new Promise(resolve=>{timer=setTimeout(resolve,host.stopMs??5000);})]);clearTimeout(timer);const cleanup=r.closed?await finalize(r):{cleanupStatus:'unknown',workerExited:false,identity:r.identity||null};if(cleanup.cleanupStatus!=='observed'){r.state='unknown';r.cleanup=cleanup;descriptorValue={...descriptorValue,available:false,state:'unknown'};}else if(owner===null)descriptorValue=stoppedDescriptor(r,faulted?'failed':reason);for(const id of [...pending.keys()])settle(id,unavailable(reason==='timeout'?'timeout':reason==='disabled'?'disabled':'unavailable'));return {ok:cleanup.cleanupStatus==='observed'&&!cleanup.cleanupFailed,...cleanup,state:reason};})();return r.stopPromise;}
 function start(){if(starting)return starting.promise;if(owner?.warmPromise&&!descriptorValue.available)return owner.warmPromise;if(owner?.state==='ready'&&descriptorValue.available)return Promise.resolve({ok:true,...descriptor()});if(faulted){if(Date.now()<faultUntil)return Promise.resolve(unavailable('unavailable','failed'));faulted=false;metrics.faultRetries++;}clearColdRetry();let staged;const record={state:'preparing',cancelled:false,child:null,staged:new Promise(resolve=>staged=resolve),trace:{attempt:++startupAttempts,cold:!everReady,t0:monotonicNow(),stage:'settings',marks:{settings:0},done:false}};starting=record;descriptorValue={available:false,state:'loading',modelFingerprint:''};const run=(async()=>{let timer,verifyTimer,settings,primaryFailure=null;
  try{settings=await host.settings();if(record.cancelled||disposed)return unavailable('disabled');if(!settings){markFaulted();descriptorValue={available:false,state:'failed',modelFingerprint:'',diagnosticCode:'semantic.assets_unavailable'};return unavailable('unavailable','failed');}const key=typeof host.key==='function'?host.key(settings):crypto.createHash('sha256').update(JSON.stringify([settings.command,settings.args,settings.cwd])).digest('hex');if(owners.has(key)){descriptorValue={available:false,state:'unknown',modelFingerprint:''};return unavailable('unavailable','unknown');}record.key=key;record.settings=settings;owners.set(key,record);owner=record;const check=()=>{if(record.cancelled||disposed)throw fault('semantic.preparation_stopped');};
   // 151 (B): host verification runs on its own cancellable budget, outside the post-spawn startup timer.
   if(host.verify){traceEnter(record,'verify');verifyTimer=setTimeout(()=>startupTimedOut(record),verifyBudgetMs());verifyTimer.unref?.();await host.verify(settings,check,stage=>traceEnter(record,VERIFY_STAGES.has(stage)?stage:'verify'));clearTimeout(verifyTimer);}check();
   traceEnter(record,'spawn');timer=setTimeout(()=>startupTimedOut(record),host.startupMs||20000);timer.unref?.();
   let child;try{child=spawn(settings.command,settings.args,{cwd:settings.cwd,env:settings.env,windowsHide:true,stdio:['pipe','pipe','pipe']});}catch(e){throw e;}record.child=child;metrics.starts++;traceEnter(record,'identity');let close,ready,rejectReady;record.exited=new Promise(resolve=>close=resolve);const readyPromise=new Promise((resolve,reject)=>{ready=resolve;rejectReady=reject;});readyPromise.catch(()=>{});let buffer='';
   // A record already being stopped (or no longer the owner) does not stop again as a fault: that would re-enter the
   // cooldown a cold-start timeout or an explicit disable just decided against, or stop a successor.
   const faultStop=()=>{if(owner===record&&!record.stopReason)void stop('fault');};
   const publish=()=>{if(record.messageReady&&record.identityPublished&&record.state==='preparing'&&!record.cancelled&&!disposed&&owner===record){record.state='ready';traceEnter(record,'warmup');descriptorValue={...record.messageReady,available:false,state:'warming',loaded:true,warmupComplete:false};record.warmPromise=encode([WARM_TEXT],{role:'query',budgetMs:1000,deadline:Date.now()+1000,[WARM]:true}).then(value=>{if(!value.ok)throw Object.assign(fault('semantic.warmup_unavailable'),{warmupTimeout:value.reason==='timeout'});current(record);descriptorValue={...record.messageReady,available:true,state:'ready',loaded:true,warmupComplete:true};record.readyAt=Date.now();everReady=true;traceFinish(record,'ready');return {ok:true,...descriptor()};}).catch(async e=>{/* The startup budget covers warmup: a warmup that timed out is a startup timeout (cold or not). */if(e?.warmupTimeout===true)startupTimedOut(record);if(!record.stopReason){try{await stop('fault');}catch{}}throw e;});record.warmPromise.then(ready,rejectReady);}};
   child.once('close',(code,signal)=>{record.closed=true;record.code=code;record.signal=signal;record.state='closing';if(!record.stopReason){/* The next worker starts with a closed soft-timeout breaker, as after stop(). */if(owner===record)softReset();markFaulted();descriptorValue={...descriptorValue,available:false,state:'failed',diagnosticCode:'semantic.worker_exited'};}close();void finalize(record).then(()=>{ready(unavailable(record.stopReason==='timeout'?'timeout':'unavailable'));for(const id of [...pending.keys()])settle(id,unavailable(record.stopReason==='timeout'?'timeout':'unavailable'));},e=>{record.cleanupFailure={value:e};record.state='unknown';ready(unavailable('unavailable','unknown'));});});child.once('error',e=>{rejectReady(e);faultStop();});child.stdin.on('error',()=>{faultStop();});child.stderr.on('data',()=>{});child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{buffer+=chunk;if(Buffer.byteLength(buffer)>2*1024*1024){rejectReady(fault('semantic.response_limit'));faultStop();return;}let at;while((at=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,at);buffer=buffer.slice(at+1);let value;try{value=JSON.parse(line);}catch{rejectReady(fault('semantic.invalid_ndjson'));faultStop();return;}if(value.type==='ready'||value.event==='ready'||value.op==='ready'){try{if(value.ok===false){record.unavailableCode=value.error?.code;ready(unavailable('unavailable'));faultStop();continue;}if(!/^(?:sha256:)?[a-f0-9]{64}$/.test(value.modelFingerprint||'')||!Number.isSafeInteger(value.dimensions)||value.dimensions<8||value.dimensions>4096)throw fault('semantic.ready_contract');if(host.validateReady)host.validateReady(value,settings);const score=x=>typeof x==='number'&&Number.isFinite(x)&&x>=-1&&x<=1?x:null;record.messageReady={available:true,state:'ready',modelFingerprint:value.modelFingerprint,dimensions:value.dimensions,modelId:String(value.modelId||''),retrievalThresholds:{search:score(value.retrievalThresholds?.search),automatic:score(value.retrievalThresholds?.automatic)},recommendedChunkChars:Math.max(32,Math.min(256,value.limits?.recommendedChunkChars||96))};publish();}catch(e){rejectReady(e);faultStop();}continue;}if(pending.has(value.requestId))settle(value.requestId,value);}});
   record.identityReady=Promise.resolve().then(()=>observe(child.pid)).then(identity=>{const checked=checkedObservation(identity,child.pid);if(!checked.exists){record.absentAtIdentity=checked;throw fault('semantic.owner_identity');}record.identity=checked;return settings.onWorkerIdentity?.(checked);}).catch(e=>{if(e&&typeof e==='object')availabilityErrors.add(e);throw e;});staged();await record.identityReady;record.identityPublished=true;traceEnter(record,'ready');publish();return await readyPromise;
  }catch(e){primaryFailure={value:e};
   // 151 review: host verification observes this server (serviceObserve) with the same process observer as the worker's
   // identity, PowerShell under a 10 s execFile timeout, and on a cold first boot that first powershell.exe can outlast it.
   // Verification spawns no other process, so a child killed there with no exit code is that timeout: a startup timeout at
   // its stage (cold: a prompt retry; later: the cooldown). Any other failure to observe this server is an availability
   // failure, as at the identity stage. Neither is a contract failure that sticks until the app restarts.
   let observerFailure=false;const stage=record.trace.stage;if(!record.child&&!record.cancelled&&!disposed&&(stage==='verify'||VERIFY_STAGES.has(stage))&&e?.code!=='semantic.preparation_stopped'){if(e?.killed===true&&e.code==null)startupTimedOut(record);else if(stage==='serviceObserve'&&e&&typeof e==='object'){availabilityErrors.add(e);observerFailure=true;}}
   if(record.child){try{await (record.stopPromise||stop('fault'));}catch{}}else{if(record.key&&owners.get(record.key)===record)owners.delete(record.key);if(owner===record)owner=null;}
   // A timed-out start already chose its outcome: the cooldown (stop('timeout')) or, cold, an immediate retry. It is never
   // a contract failure, and the error thrown by the stop it caused must not re-mark a fault.
   if(record.timedOut)return record.timedOut.cold?unavailable('unavailable','loading'):unavailable('timeout');
   // A start a stop cancelled before it spawned ends as that stop decided. A verification step that failed instead of reaching
   // its next check() is no contract failure either; the next start verifies again.
   if(e?.code==='semantic.preparation_stopped'||!record.child&&record.cancelled)return unavailable('unavailable');if(availabilityFailure(e)){markFaulted();descriptorValue={available:false,state:'failed',modelFingerprint:'',diagnosticCode:observerFailure?'semantic.process_observer_unavailable':e?.code||'unavailable'};return unavailable('unavailable');}startingFailure={value:e};descriptorValue={available:false,state:'failed',modelFingerprint:'',diagnosticCode:typeof e?.code==='string'?e.code:'semantic.startup_failed'};throw e;}finally{clearTimeout(timer);clearTimeout(verifyTimer);let cleanupFailure=null;if(!record.child&&settings?.onSpawnFailure)try{await settings.onSpawnFailure();}catch(e){record.cleanupFailure={value:e};cleanupFailure={value:e};metrics.cleanupFailures++;}staged();if(starting===record)starting=null;if(cleanupFailure&&!primaryFailure){startingFailure=cleanupFailure;throw cleanupFailure.value;}}})();
  // Every attempt leaves its stage marks in lastStartup; callers that waited on a cold-start timeout hear "loading".
  record.promise=run.then(value=>{traceFinish(record,value?.ok===true?'ready':record.cancelled?'stopped':'unavailable',descriptorValue.diagnosticCode);return record.timedOut?.cold&&value?.ok!==true?unavailable('unavailable','loading'):value;},e=>{traceFinish(record,'failed',typeof e?.code==='string'?e.code:'semantic.startup_failed');throw e;});record.promise.catch(()=>{});return record.promise;}
 async function prepare(options={}){const g=generation;aborted(options.signal);const enabled=await host.enabled();aborted(options.signal);if(enabled!==true){await stop('disabled');aborted(options.signal);return unavailable('disabled');}if(startingFailure)throw startingFailure.value;if(disposed)return unavailable('disabled');if(g!==generation)return unavailable('unavailable');const remaining=Math.min(Number.isFinite(options.deadline)?options.deadline-Date.now():20000,Number.isFinite(options.budgetMs)?Math.max(0,options.budgetMs):250);if(remaining<=0)return unavailable('timeout');if(owner&&['unknown','stopping','closing','cleanup-failed'].includes(owner.state))return unavailable('unavailable',owner.timedOut?.cold&&['stopping','closing'].includes(owner.state)?'loading':owner.state);const task=start();if(owner?.state==='ready'&&descriptorValue.available)return {ok:true,...descriptor()};return new Promise((resolve,reject)=>{let done=false;const finish=(v,e,failed=false)=>{if(done)return;done=true;clearTimeout(timer);options.signal?.removeEventListener('abort',cancel);if(failed)reject(e);else if(options.signal?.aborted)reject(options.signal.reason===undefined?fault('ABORT_ERR'):options.signal.reason);else resolve(v);},/* 151 review: the start is shared by every thread. A caller's abort only stops this caller waiting for it. */cancel=()=>finish(null,options.signal.reason===undefined?fault('ABORT_ERR'):options.signal.reason,true),timer=setTimeout(()=>finish(unavailable('unavailable','loading')),Math.min(20000,remaining));options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted)cancel();task.then(v=>finish(v),e=>finish(null,e,true));});}
 async function encode(texts,options={}){aborted(options.signal);if(!Array.isArray(texts)||!texts.length||texts.length>16||texts.some(x=>typeof x!=='string'||x.length>8192)||texts.reduce((n,x)=>n+x.length,0)>32768)throw TypeError('semantic.invalid_texts');if(!['query','document'].includes(options.role))throw TypeError('semantic.invalid_role');const deadline=Math.min(Number.isFinite(options.deadline)?options.deadline:Infinity,Date.now()+(Number.isFinite(options.budgetMs)?Math.max(0,Math.min(8000,options.budgetMs)):1000));let r,lease=false,wrote=false,callbackFailure=false,sentAt=0,inflight=null;const guard=async()=>{if(options.beforeEncode)try{await options.beforeEncode();}catch(e){callbackFailure=true;throw e;}};const enabled=async()=>{try{return await host.enabled();}catch(e){callbackFailure=true;throw e;}};
  try{const d=options[WARM]?{available:true}:await prepare({...options,deadline,budgetMs:Math.max(0,deadline-Date.now())});aborted(options.signal);if(!d.available)return d;{const paused=softPaused();if(paused)return paused;}if(!await acquire(options,deadline,options.role,texts))return unavailable('overloaded');lease=true;aborted(options.signal);{const paused=softPaused();if(paused)return paused;}if(owner?.state!=='ready'||!options[WARM]&&descriptorValue.available!==true)return unavailable('unavailable');r=owner;const on=await enabled();aborted(options.signal);await guard();aborted(options.signal);if(on!==true){await stop('disabled');return unavailable('disabled');}current(r,options.signal);const queryTexts=options.role==='query'&&!options[WARM]?texts:undefined,minimum=Math.max(estimateEncodingBudget(options.role,texts.length,queryTexts),Number.isFinite(options.minimumBudgetMs)?Math.max(0,Math.min(60000,options.minimumBudgetMs)):0);if(deadline-Date.now()<minimum)return unavailable('timeout');const id=String(++serial),reply=new Promise((resolve,reject)=>{const timer=setTimeout(()=>checkHungWorker(r,id),Math.max(1,deadline-Date.now())+grace());pending.set(id,{resolve,reject,timer});try{current(r,options.signal);wrote=true;metrics.requests++;metrics[options[WARM]?'warmupTexts':options.role==='query'?'queryTexts':'documentTexts']+=texts.length;sentAt=Date.now();r.child.stdin.write(JSON.stringify({requestId:id,op:'encode',role:options.role,texts,deadlineMs:deadline})+'\n');}catch(e){settle(id,null,e,true);}});
   // 152 L5b: answer the caller at its own deadline; the lease stays held until the worker replies or is reaped.
   // 151 review: the caller's abort is answered the same way. It cancels this request only and its reply is dropped;
   // stopping here killed the process-wide shared worker, so one Stop in one thread broke semantic search in all others.
   let softTimer,onAbort;const soft=new Promise(resolve=>{softTimer=setTimeout(()=>resolve(SOFT_TIMEOUT),Math.max(1,deadline-Date.now()));onAbort=()=>resolve(CALLER_ABORT);options.signal?.addEventListener('abort',onAbort,{once:true});if(options.signal?.aborted)onAbort();});let value;try{value=await Promise.race([reply,soft]);}finally{clearTimeout(softTimer);options.signal?.removeEventListener('abort',onAbort);}
   if(value===CALLER_ABORT){metrics.callerAborts++;inflight=reply.then(()=>{},()=>{});aborted(options.signal);}
   if(value===SOFT_TIMEOUT){const censored=queryTexts?learnQueryTimeout(texts,Date.now()-sentAt,deadline-sentAt,minimum):null;/* A late successful reply (a worker that does not stop at its deadline) replaces that bound with a real sample. */inflight=reply.then(late=>{if(queryTexts&&late?.ok===true&&learnQueryCost(late,texts,NaN))dropQuerySample(censored);},()=>{});aborted(options.signal);return softTimeout(sentAt);}
   const repliedAt=Date.now();
   aborted(options.signal);const onAfter=await enabled();aborted(options.signal);await guard();aborted(options.signal);if(onAfter!==true){await stop('disabled');return unavailable('disabled');}if(value.ok!==true){if(!r.stopReason&&(value.reason==='timeout'||/deadline|timeout/i.test(value.error?.code||''))){if(queryTexts)learnQueryTimeout(texts,repliedAt-sentAt,deadline-sentAt,minimum);return softTimeout(sentAt);}return unavailable(value.reason==='timeout'?'timeout':'unavailable');}current(r,options.signal);const dimension=descriptorValue.dimensions;if(value.modelFingerprint!==descriptorValue.modelFingerprint||!Array.isArray(value.vectors)||value.vectors.length!==texts.length||value.vectors.some(v=>!Array.isArray(v)||v.length!==dimension||!v.every(Number.isFinite)||Math.abs(Math.hypot(...v)-1)>1e-4))throw fault('semantic.vector_contract');if(value.truncated!==undefined&&(!Array.isArray(value.truncated)||value.truncated.length!==texts.length||value.truncated.some(x=>typeof x!=='boolean')))throw fault('semantic.token_contract');if(host.validateReply)host.validateReply(value,texts,r.settings);if(!options[WARM])softReset();/* 150 S9: 修时的 worker 不回 metrics.workerEncodeMs,修前估计永远停在初值(文档 110 ms/条,4 条要留 592 ms)。没有就用写入到回包的往返计时。(152 文末复核:现行打包的 Gemma worker 已回报该字段。) */const reported=value.metrics?.workerEncodeMs,cost=(Number.isFinite(reported)?reported:repliedAt-sentAt)/texts.length;if(queryTexts)learnQueryCost(value,texts,repliedAt-sentAt);if(!options[WARM]&&Number.isFinite(cost)&&cost>0&&cost<60000)recent[options.role]=Math.min(5000,Math.max(1,recent[options.role]*.6+cost*.4));metrics.peakRssBytes=Math.max(metrics.peakRssBytes,Number.isFinite(value.metrics?.peakRssBytes)?value.metrics.peakRssBytes:0);/* 150 S10: passing warmup is not stability. A worker that warms up then dies on its first real encode must keep doubling its cooldown, so the streak is forgiven only after a real encode on a worker alive for the stable window. */if(!options[WARM]&&faultStreak>0&&stableFor(r))faultStreak=0;return value;
  }catch(e){/* After a write, only a worker failure stops the shared worker; the caller's own abort (checks run synchronously
    after every await, so an aborted signal here means that abort threw) never does. */if(wrote&&!callbackFailure&&!options.signal?.aborted){try{await stop('fault');}catch{}}throw e;}finally{if(lease){if(inflight)void inflight.then(release);else release();}}}
 return Object.freeze({descriptor,prepare,encode,stop,estimateEncodingBudget,identity:()=>owner?.identity?{...owner.identity,state:owner.state}:null,stats:()=>({...metrics,queryTokenRatio:queryTokenRatio,querySamples:querySamples.length,queryCensoredSamples:querySamples.filter(x=>x.censored).length,ownership:owner?.state||(starting?'loading':'observed-none'),pending:pending.size,resident:true,startupStage:starting?.trace&&!starting.trace.done?starting.trace.stage:null,lastStartup}),prewarm:()=>{const task=prepare({budgetMs:20000,deadline:Date.now()+20000});task.catch(()=>{});return task;},restart:async()=>{const result=await stop('model-change');if(!result.workerExited||result.cleanupStatus!=='observed')return unavailable('unavailable','unknown');startingFailure=null;return prepare({budgetMs:20000,deadline:Date.now()+20000});},shutdown:async()=>{disposed=true;return stop('shutdown');}});}
return Object.freeze({create,observeProcess});
})();
const SemanticRuntimeProviders = (() => {
// One resident backend for all sessions. Factories are trusted in-process code,
// never a module path or function from model/tool/HTTP arguments.
function create({factories,selection,invalidate=()=>{}}){const registered=new Map(Object.entries(factories));let active=null,selected=null,changing=Promise.resolve(),epoch=0,disposed=false,fenced=false,state='cold';
 const unavailable=(reason,detail=reason)=>({ok:false,available:false,reason,state:detail});
 function abort(signal){if(signal?.aborted)throw signal.reason===undefined?Object.assign(Error('semantic.aborted'),{code:'ABORT_ERR'}):signal.reason;}
 async function ensure(options={}){const g=epoch;abort(options.signal);const choice=await selection();abort(options.signal);if(g!==epoch||disposed)return unavailable('disabled');if(!choice||choice.enabled===false){await stop('disabled');return unavailable('disabled');}if(typeof choice.id!=='string'||typeof choice.signature!=='string')throw Error('semantic.provider_selection');const desired=choice.id+'\0'+choice.signature,keep=()=>active&&selected===desired&&!fenced&&active.retryExpired?.()!==true;if(keep())return active;if(fenced)return unavailable('unavailable','unknown');
  // 3.1 (search continuation 409): re-probing an expired unavailable placeholder under the same selection is not a model change.
  // A placeholder never issued a codec result, so while the probe is still unavailable nothing is cleared and the transport lifecycle
  // stays put. Before, every 30 s retry rotated it, and the search or recall whose own encode triggered the retry refused itself with
  // session_search.destination_changed although nothing had changed. A probe that finds a real provider takes the ordinary path below.
  const contract=value=>!!value&&['prepare','encode','stop','descriptor','prewarm','estimateEncodingBudget'].every(k=>typeof value[k]==='function');
  const transition=changing.catch(()=>{}).then(async()=>{abort(options.signal);if(g!==epoch||disposed)return unavailable('disabled');if(keep())return active;const factory=registered.get(choice.id);
   const probe=active?.placeholder===true&&selected===desired&&typeof factory==='function'?factory():null;if(probe&&!contract(probe))throw Error('semantic.provider_contract');if(probe?.placeholder===true){active=probe;return active;}
   if(active){let failed=null;try{await invalidate();}catch(e){failed={value:e};}const result=await active.stop('model-change');if(result?.cleanupStatus!=='observed'||result.workerExited!==true){fenced=true;state='unknown';if(failed)throw failed.value;return unavailable('unavailable','unknown');}active=null;if(failed)throw failed.value;}if(typeof factory!=='function'){state='failed';return unavailable('unavailable','unsupported-provider');}active=probe||factory();if(!contract(active))throw Error('semantic.provider_contract');selected=desired;state='loading';return active;});changing=transition.then(()=>{},()=>{});return transition;}
 async function stop(reason='disabled'){epoch++;let failed=null;try{await invalidate();}catch(e){failed={value:e};}const wait=changing;await wait.catch(()=>{});if(!active){state=reason;if(failed)throw failed.value;return {ok:true,cleanupStatus:'observed',workerExited:true,state:reason};}const result=await active.stop(reason);if(result?.cleanupStatus!=='observed'||result.workerExited!==true){fenced=true;state='unknown';if(failed)throw failed.value;return {...result,ok:false};}fenced=false;active=null;selected=null;state=reason;if(failed)throw failed.value;return result;}
 async function invoke(name,args,options={}){const g=epoch,provider=await ensure(options);abort(options.signal);if(!provider||typeof provider[name]!=='function')return provider;const result=await provider[name](...args);abort(options.signal);if(g!==epoch&&name==='encode')throw Object.assign(Error('semantic.provider_changed'),{code:'semantic.provider_changed'});return result;}
 return Object.freeze({descriptor:()=>active?{...active.descriptor(),providerId:selected?.split('\0')[0]||'',resident:true}:{available:false,state,modelFingerprint:'',resident:true},prepare:options=>invoke('prepare',[options||{}],options),encode:(texts,options={})=>invoke('encode',[texts,options],options),prewarm:()=>{const task=invoke('prewarm',[]);task.catch(()=>{});return task;},estimateEncodingBudget:(role,count,texts)=>active?.estimateEncodingBudget(role,count,texts)??Math.min(60000,Math.max(64,count*160)),stop,reconfigure:async()=>{const result=await stop('config-change');return result.workerExited===true&&result.cleanupStatus==='observed'?invoke('prewarm',[]):unavailable('unavailable','unknown');},shutdown:async()=>{disposed=true;return stop('shutdown');},register:(id,factory)=>{if(active||selected)throw Error('semantic.provider_already_started');if(typeof id!=='string'||typeof factory!=='function')throw TypeError('semantic.provider_invalid');registered.set(id,factory);},identity:()=>active?.identity?.()||null,stats:()=>({state:active?.descriptor?.().state||state,fenced,provider:selected?.split('\0')[0]||null,backend:active?.stats?.()||null})});}
return Object.freeze({create});
})();

const SemanticRuntimeCore = (() => {
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),crypto=require('node:crypto');
let host=null;
const transportResults=new WeakMap(),methodToken=Object.freeze({id:'embeddinggemma2-global-eligible-k1-cos070-window-v1'});let transportEpoch=0,transportToken=Object.freeze({});
const selectedMethod=()=>host?.selectedMethod()===true?methodToken:null;

const providerPins=Object.freeze({'gemma2-resident-homes.cjs':'b702f737f4b0590c0235a476c3cb479c55d9394c4bb44a7ed5d3ff42718e052a','gemma2-provider.cjs':'34d343ce5f65016ca333600b3d8edcb6038b6a76f0cbd40d3e406241f0b09866','gemma2-profile-validation.cjs':'461c0d07dcb2b087b1e0e67262d26a712a0f476b36cac956d2f9d7165be0b204','embeddinggemma2-live-contract.cjs':'677ec5efeb2441547cdf61a22087f58fad7c2d84971c9512fa400fbdd86216a2'});
function fixedProvider(file){const loaded=new Map();function load(target){const name=path.basename(target),pin=providerPins[name];if(!pin)throw Error('semantic.provider_source_untrusted');if(loaded.has(target))return loaded.get(target).exports;const stat=fs.lstatSync(target),bytes=fs.readFileSync(target);if(!stat.isFile()||stat.isSymbolicLink()||path.resolve(fs.realpathSync(target)).toLowerCase()!==path.resolve(target).toLowerCase()||crypto.createHash('sha256').update(bytes).digest('hex')!==pin)throw Error('semantic.provider_source_integrity');const module={exports:{}};loaded.set(target,module);const safeRequire=name=>{if(typeof name!=='string')throw Error('semantic.provider_require_contract');if(name.startsWith('node:'))return require(name);const resolved=path.isAbsolute(name)?name:path.resolve(path.dirname(target),name);return load(resolved);};require('node:vm').compileFunction(bytes.toString('utf8'),['require','module','exports','__filename','__dirname'],{filename:target})(safeRequire,module,module.exports,target,path.dirname(target));return module.exports;}return load(file);}

let semanticRuntimeClient = null;
const semanticRuntimeCacheClearers = new Set();
function clearSemanticRuntimeCaches() { transportEpoch++;transportToken=Object.freeze({}); for (const ref of [...semanticRuntimeCacheClearers]) { const clear=ref.deref();if(!clear){semanticRuntimeCacheClearers.delete(ref);continue;}clear(); } }
// S1: a missing/broken profile is an availability failure too; the stub expires so a repaired profile is retried without restart.
// placeholder: it never encodes, so the provider router re-probes it without rotating the transport lifecycle (see ensure).
function unavailableSemanticRuntime(code) { const value=()=>({ok:false,available:false,reason:'unavailable',state:'failed',diagnosticCode:code}),retryAt=Date.now()+30000;return Object.freeze({placeholder:true,retryExpired:()=>Date.now()>=retryAt,prepare:async()=>value(),encode:async()=>value(),prewarm:async()=>value(),descriptor:value,estimateEncodingBudget:(_role,count)=>Math.min(60000,count*160),stop:async()=>({ok:true,cleanupStatus:'observed',workerExited:true}),identity:()=>null,stats:()=>({state:'failed',diagnosticCode:code})}); }
function getSemanticRuntimeClient() {
  if(!host)throw Error('semantic.host_not_installed');if(!semanticRuntimeClient){const enabled=host.enabled;
    semanticRuntimeClient=SemanticRuntimeProviders.create({factories:{gemma2:()=>{const {base,directory,pin,getOwnerRoot}=host.gemma2Settings(),provider=path.join(base,'semantic-runtime','gemma2-provider.cjs');if(!directory||!/^[a-f0-9]{64}$/.test(pin||'')||!fs.existsSync(provider))return unavailableSemanticRuntime('semantic.gemma2_profile_unavailable');let client;try{client=fixedProvider(provider).create({clientFactory:SemanticRuntimeClient.create,directory,lockSha256:pin,enabled,dataRoot:getOwnerRoot,observe:SemanticRuntimeClient.observeProcess});}catch(error){if(['ENOENT','semantic.gemma2_lock_integrity','semantic.gemma2_profile_contract'].includes(error?.code)||error?.name==='SyntaxError')return unavailableSemanticRuntime(error?.code||'semantic.gemma2_profile_contract');throw error;}return Object.freeze({...client,encode:async(texts,options={})=>{const result=await client.encode(texts,options);if(result?.ok===true){const descriptor=client.descriptor();if(descriptor.modelId!=='embeddinggemma-2-text-q4'||result.modelFingerprint!==descriptor.modelFingerprint||!Array.isArray(result.vectors)||result.vectors.length!==texts.length)throw Error('semantic.codec_transport_contract');transportResults.set(result,{epoch:transportEpoch,modelFingerprint:result.modelFingerprint,role:options.role||'query',scopeId:options.scopeId,texts:texts.slice(),vectors:result.vectors.map(v=>v.slice()),dimensions:result.dimensions,tokenCounts:result.tokenCounts.slice(),encodedTokenCounts:result.encodedTokenCounts.slice(),truncated:result.truncated.slice(),tokenSignature:JSON.stringify([result.dimensions,result.tokenCounts,result.encodedTokenCounts,result.truncated])});}return result;}});}},selection:host.selection,invalidate:clearSemanticRuntimeCaches});
  }return semanticRuntimeClient;
}
function semanticRuntimeEffectiveConfig(config) { return JSON.stringify([config?.semanticRetrievalV1!==false,config?.workDataEncryptionV1===true]); }
function semanticRuntimePolicyDescriptor(value) {return host.policyDescriptor(value);}
function installHost(ports){if(host)throw Error('semantic.host_already_installed');if(!ports||Object.keys(ports).sort().join('|')!==['enabled','gemma2Settings','policyDescriptor','selectedMethod','selection'].sort().join('|')||Object.values(ports).some(value=>typeof value!=='function'))throw TypeError('semantic.host_contract');host=Object.freeze({...ports});return Object.freeze({

  descriptor:()=>semanticRuntimeClient?semanticRuntimePolicyDescriptor(semanticRuntimeClient.descriptor()):{available:false,state:'cold',modelFingerprint:'',resident:true},
  prepare:async options=>semanticRuntimePolicyDescriptor(await getSemanticRuntimeClient().prepare(options)),encode:(texts,options)=>getSemanticRuntimeClient().encode(texts,options),
  estimateEncodingBudget:(role,count,texts)=>getSemanticRuntimeClient().estimateEncodingBudget(role,count,texts),
  prewarm:()=>getSemanticRuntimeClient().prewarm(),stop:(reason='disabled')=>semanticRuntimeClient?semanticRuntimeClient.stop(reason):Promise.resolve({ok:true,cleanupStatus:'observed',workerExited:true}),
  shutdown:()=>semanticRuntimeClient?semanticRuntimeClient.shutdown():Promise.resolve({ok:true,cleanupStatus:'observed',workerExited:true}),
  registerCache:clear=>{if(typeof clear!=='function')throw TypeError('semantic.invalid_cache_callback');semanticRuntimeCacheClearers.add(new WeakRef(clear));},
  configChanged:async(before,next)=>{if(semanticRuntimeEffectiveConfig(before)===semanticRuntimeEffectiveConfig(next))return;if(!semanticRuntimeClient){if(next?.semanticRetrievalV1!==false&&await host.enabled()===true)void getSemanticRuntimeClient().prewarm().catch(()=>{});return;}const result=await semanticRuntimeClient.stop(next?.semanticRetrievalV1===false?'disabled':'config-change');if(result.cleanupStatus!=='observed'||result.workerExited!==true)return result;if(next?.semanticRetrievalV1!==false&&await host.enabled()===true)void semanticRuntimeClient.prewarm().catch(()=>{});return result;},
  registerProvider:(id,factory)=>getSemanticRuntimeClient().register(id,factory),identity:()=>semanticRuntimeClient?.identity()||null,stats:()=>semanticRuntimeClient?.stats()||{state:'cold'},
});}


const proof=Object.freeze({method:selectedMethod,isMethod:token=>token===methodToken&&selectedMethod()===token,lifecycle:()=>transportToken,snapshot:model=>{const descriptor=semanticRuntimeClient?.descriptor();if(descriptor?.available!==true||descriptor.modelId!=='embeddinggemma-2-text-q4'||descriptor.modelFingerprint!==model)throw Error('semantic.untrusted_codec_result');return transportToken;},verify:(result,{texts,role,scopeId,modelFingerprint})=>{const proof=transportResults.get(result),descriptor=semanticRuntimeClient?.descriptor();if(!proof||proof.epoch!==transportEpoch||descriptor?.available!==true||descriptor.modelFingerprint!==proof.modelFingerprint||proof.modelFingerprint!==modelFingerprint||proof.role!==role||proof.scopeId!==scopeId||!Array.isArray(texts)||texts.length!==proof.texts.length||texts.some((text,n)=>text!==proof.texts[n])||result.modelFingerprint!==proof.modelFingerprint||!Array.isArray(result.vectors)||result.vectors.length!==proof.vectors.length||result.vectors.some((v,n)=>!Array.isArray(v)||v.length!==proof.vectors[n].length||v.some((x,i)=>x!==proof.vectors[n][i])))throw Error('semantic.untrusted_codec_result');if(JSON.stringify([result.dimensions,result.tokenCounts,result.encodedTokenCounts,result.truncated])!==proof.tokenSignature)throw Error('semantic.untrusted_codec_result');return {ok:true,modelFingerprint:proof.modelFingerprint,vectors:proof.vectors.map(v=>v.slice()),dimensions:proof.dimensions,tokenCounts:proof.tokenCounts.slice(),encodedTokenCounts:proof.encodedTokenCounts.slice(),truncated:proof.truncated.slice()};}});
return Object.freeze({proof,installHost});
})();
const SemanticRuntimeTransportProof=SemanticRuntimeCore.proof;
