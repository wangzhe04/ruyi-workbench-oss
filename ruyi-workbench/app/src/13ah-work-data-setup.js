// Setup owns admission and in-memory job progress. The cold worker owns all base
// mutation, durable results and process handoff. A warm server never flips paths.
const WorkDataSetup = (() => {
  const ID = /^[a-f0-9]{48}$/, SHA = /^[a-f0-9]{64}$/, PACKAGE = /^\/api\/work-data\/results\/[a-f0-9]{48}\/package$/;
  // 150 W14: the longest a maintenance job waits for already-admitted work before
  // it gives up and resumes intake. The busy counters 13ag snapshots are the
  // blocker kinds the panel can name; anything else is reported as "other".
  const DRAIN_LIMIT_MS = 120000;
  const BLOCKER_KINDS = Object.freeze(['turns','agentRuns','scheduler','steward','externalBots','consumers','internalMcp','index','shells','services','helperRequests']);
  const fail = (suffix, statusCode = 409) => Object.assign(Error('work_data_setup.' + suffix), { code:'work_data_setup.' + suffix, apiCode:'work_data_setup.' + suffix, statusCode, retry:false });
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const exact = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));
  const validText = value => typeof value === 'string' && Buffer.from(value).toString('utf8') === value && !value.includes('\0');
  function authority(value) {
    if (!exact(value,['generation','id','mode','sha256']) || Object.keys(value).length !== 4 || !Number.isSafeInteger(value.generation) || value.generation < 0
      || !['plain','encrypted'].includes(value.mode) || (value.generation === 0 ? value.id !== null || value.sha256 !== null : !ID.test(value.id || '') || !SHA.test(value.sha256 || ''))) throw fail('authority_invalid',400);
    return Object.freeze({generation:value.generation,id:value.id,mode:value.mode,sha256:value.sha256});
  }
  const same = (a,b) => a.generation===b.generation && a.id===b.id && a.mode===b.mode && a.sha256===b.sha256;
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
    if(host.infrastructure!==undefined&&(!host.infrastructure||['prepareInfrastructure','closeInfrastructure','resumeInfrastructure'].some(name=>typeof host.infrastructure[name]!=='function')))throw fail('infrastructure_unavailable',503);
    const jobs=new Map(),cachedBodies=new WeakMap();let active=null,creating=false,receiving=false,desktopClosing=false,observedResult=null;
    // 150 W14: draining waits for admitted work, never aborts it, but no longer
    // without bound. The view names who is still running, how many and for how
    // long; past the limit the job fails with drain_timeout, intake resumes and
    // the snapshot of blockers at that moment stays on the failed job.
    const drainLimit=Number.isSafeInteger(host.drainLimitMs)&&host.drainLimitMs>0?host.drainLimitMs:DRAIN_LIMIT_MS;
    const timers=host.timers&&typeof host.timers.setTimeout==='function'&&typeof host.timers.clearTimeout==='function'?host.timers
      :typeof setTimeout==='function'&&typeof clearTimeout==='function'?{setTimeout,clearTimeout}:null;
    const clock=typeof host.clock==='function'?host.clock:()=>Date.now();
    function blockers(){
      let observed;try{observed=host.maintenance.status();}catch{return [];}
      if(!object(observed))return [];
      const rows=[],count=value=>Number.isSafeInteger(value)&&value>0?value:0;
      if(object(observed.busy))for(const [kind,value] of Object.entries(observed.busy)){const n=count(value);if(n)rows.push({kind:BLOCKER_KINDS.includes(kind)?kind:'other',count:n});}
      const open=Array.isArray(observed.owners?.open)?observed.owners.open:[];
      // Only HTTP and receipt owners are requests; every other admitted kind (scheduler tick, steward intake,
      // a turn) is already counted by its own busy counter, and is named as "other" only when nothing else is.
      const requests=open.filter(row=>object(row)&&(row.kind==='http'||row.kind==='receipt')).length,writers=count(observed.writers);
      const unnamed=open.filter(row=>object(row)&&!['http','receipt','writer'].includes(row.kind)).length;
      if(requests)rows.push({kind:'requests',count:requests});if(writers)rows.push({kind:'writes',count:writers});
      if(unnamed&&!rows.length)rows.push({kind:'other',count:unnamed});
      if(count(observed.dirty))rows.push({kind:'pendingWrites',count:1});
      const merged=new Map();for(const row of rows)merged.set(row.kind,(merged.get(row.kind)||0)+row.count);
      return [...merged].map(([kind,value])=>Object.freeze({kind,count:value}));
    }
    const drainView=job=>{
      if(job.drainTimedOut)return job.drainTimedOut;
      if(job.state!=='draining'||!Number.isSafeInteger(job.drainStartedMs))return null;
      return Object.freeze({startedAt:new Date(job.drainStartedMs).toISOString(),waitedMs:Math.max(0,Math.round(clock()-job.drainStartedMs)),limitMs:drainLimit,
        timedOut:false,blockers:Object.freeze(blockers())});
    };
    const view=job=>{const drain=drainView(job);return Object.freeze({id:job.id,operation:job.operation,state:job.state,createdAt:job.createdAt,cancellable:!job.committed&&!job.cancelRequested&&!['failed','cancelled'].includes(job.state),
      takeover:job.committed,retry:false,error:job.error||null,operationMayHaveExecuted:job.committed,...(drain?{drain}:{})});};
    const ensureExpected=async expected=>{const current=await host.inspect();if(!same(expected,authority(current.authority)))throw fail('authority_changed');return current;};
    const code=error=>/^work_data(?:_[a-z0-9]+)*\.[a-z0-9_.-]{1,96}$/.test(String(error?.code||''))?error.code:'work_data_setup.worker_failed';
    const cancelled=job=>{if(job.cancelRequested)throw fail('cancelled');};
    const uncertainJob=(job,error)=>{
      if(job.uncertainFailure)return;
      job.uncertainFailure=true;job.error=code(error);job.state='uncertain';
      if(typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.reportUncertain){
        try{void Promise.resolve(DesktopLifetimeHooks.reportUncertain()).catch(()=>{});}catch{/* Keep the original authority and pending close. */}
      }
    };
    const workerFailed=job=>{if(job.workerFailure)throw job.workerFailure.error;};
    const awaitReady=(job,ready)=>new Promise((resolve,reject)=>{
      const cleanup=()=>job.abort.signal.removeEventListener('abort',abort),abort=()=>{cleanup();reject(fail('cancelled'));};
      job.abort.signal.addEventListener('abort',abort,{once:true});if(job.abort.signal.aborted)return abort();
      ready.then(value=>{cleanup();resolve(value);},error=>{cleanup();reject(error);});
    });
    // Bounded drain (150 W14). A timeout takes the same path as a user cancel during
    // drain: the lease's own abort listener resumes intake and no admitted business
    // owner is aborted; the blocker snapshot is frozen onto the job first.
    const drained=job=>{
      if(!timers)return job.lease.idle();
      return new Promise((resolve,reject)=>{
        let settled=false,timer=null;
        timer=timers.setTimeout(()=>{
          if(settled)return;settled=true;
          // The snapshot is diagnosis only: whatever it throws, the drain still ends and intake resumes.
          let startedAt=null,waitedMs=drainLimit;const named=Object.freeze(blockers());
          try{const waited=Math.round(clock()-job.drainStartedMs);startedAt=new Date(job.drainStartedMs).toISOString();if(Number.isSafeInteger(waited)&&waited>=0)waitedMs=waited;}catch{/* a bad clock only loses the timing */}
          job.drainTimedOut=Object.freeze({startedAt,waitedMs,limitMs:drainLimit,timedOut:true,blockers:named});
          try{job.abort.abort();}finally{reject(fail('drain_timeout'));}
        },drainLimit);
        try{if(timer&&typeof timer.unref==='function')timer.unref();}catch{/* a timer without unref still fires once */}
        job.lease.idle().then(value=>{if(settled)return;settled=true;timers.clearTimeout(timer);resolve(value);},
          error=>{if(settled)return;settled=true;timers.clearTimeout(timer);reject(error);});
      });
    };
    async function execute(job) {
      let failed;
      try {
        cancelled(job);await ensureExpected(job.args.expectedAuthority);cancelled(job);
        job.lease=host.maintenance.begin({signal:job.abort.signal});job.state='draining';job.drainStartedMs=clock();await drained(job);cancelled(job);
        await ensureExpected(job.args.expectedAuthority);cancelled(job);job.state='preparing';
        const worker=host.worker();if(typeof worker.start!=='function')throw fail('worker_unavailable',501);
        job.handle=await worker.start({...job.args,id:job.id,password:job.secret.toString('utf8')});job.secret.fill(0);job.secret=null;
        if(!job.handle || !job.handle.ready || typeof job.handle.ready.then!=='function' || typeof job.handle.cancel!=='function' || typeof job.handle.handoff!=='function')throw fail('worker_contract_invalid');
        if(host.infrastructure&&(typeof job.handle.commit!=='function'||typeof job.handle.assertArmed!=='function'||typeof job.handle.failure?.then!=='function'))throw fail('worker_contract_invalid');
        if(job.handle.failure){
          const observe=error=>{if(!job.workerFailure)job.workerFailure={error};if(job.committed)uncertainJob(job,job.workerFailure.error);};
          void Promise.resolve(job.handle.failure).then(observe,observe);
        }
        const ready=Promise.resolve(job.handle.ready);ready.catch(()=>{});cancelled(job);await awaitReady(job,ready);cancelled(job);workerFailed(job);job.state='ready';
        if(host.infrastructure?.prepareInfrastructure)job.infrastructure=host.infrastructure.prepareInfrastructure();
        // This synchronous boundary is indivisible with respect to cancel HTTP.
        // Once commitment begins no timeout or uncertain result may reopen warm IO.
        job.lease.assertIdle();job.committed=true;job.state='handoff';
        // Acknowledge the original go/armed commitment before resident close. The
        // cold worker's short ready-to-go deadline must not time helper shutdown.
        if(host.infrastructure)await job.handle.commit();workerFailed(job);
        // Closing resident helpers loses process-local state, so it belongs after
        // the existing non-cancellable boundary, before retirement and parent exit.
        if(job.infrastructure){job.infrastructureClose=host.infrastructure.closeInfrastructure(job.infrastructure);await job.infrastructureClose;workerFailed(job);await job.lease.idle();workerFailed(job);job.lease.assertIdle();job.handle.assertArmed();}
        job.lease.retire();
        await job.handle.handoff();
        // Handoff completion is not conversion completion. Success is reported
        // only by a successor reading the cold worker's durable receipt.
      }catch(error){failed=error;
        if(job.committed)uncertainJob(job,error);
        else if(job.drainTimedOut&&!job.cancelRequested){job.error='work_data_setup.drain_timeout';job.state='failed';}
        else{job.error=code(error);job.state=job.cancelRequested?'cancelled':'failed';}
      }
      finally {
        if(job.secret){job.secret.fill(0);job.secret=null;}job.args=null;
        if(!job.committed){
          try{if(job.handle)await job.handle.cancel();}catch(error){job.error=code(error);job.state='failed';}
          try{if(job.infrastructure)host.infrastructure.resumeInfrastructure(job.infrastructure);}catch{job.error='work_data_setup.resume_failed';job.state='failed';}
          try{if(job.lease && !job.abort.signal.aborted)job.lease.resume();}catch{job.error='work_data_setup.resume_failed';job.state='failed';}
          if(active===job)active=null;
        }
      }
      return failed;
    }
    async function submit(body) {
      if(typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.admissionOpen&&DesktopLifetimeHooks.admissionOpen()!==true)throw fail('busy');
      // 151 阶段 3G:数据根残留的移入/撤销正在改名文件时不接新的维护作业(反过来那条在 hygiene() 里)。
      if(desktopClosing||creating||active||hygieneWriting>0||!host.maintenance.accepting())throw fail('busy');creating=true;
      let secret;
      try {
        if(!exact(body,['operation','password','expectedAuthority','backupDirectory','targetDirectory','uploadId','confirmPlaintext']) || !['enable','disable','export','restore'].includes(body.operation))throw fail('request_invalid',400);
        if(!validText(body.password)||body.password.length<12||Buffer.byteLength(body.password)>1024)throw fail('password_invalid',400);
        secret=Buffer.from(body.password);body.password='';
        const expectedAuthority=authority(body.expectedAuthority),observed=await ensureExpected(expectedAuthority);
        if(body.operation==='enable'&&expectedAuthority.mode!=='plain'||body.operation==='disable'&&expectedAuthority.mode!=='encrypted')throw fail('mode_conflict');
        if(body.operation==='disable'&&body.confirmPlaintext!==true)throw fail('plaintext_confirmation_required',400);
        if(body.confirmPlaintext!==undefined&&typeof body.confirmPlaintext!=='boolean')throw fail('request_invalid',400);
        if(!validText(body.backupDirectory)||!body.backupDirectory.length||body.backupDirectory.length>1024)throw fail('path_invalid',400);
        const jobId=host.id();if(!ID.test(jobId)||jobs.has(jobId))throw fail('id_invalid');
        if(body.operation==='restore'){
          if(!validText(body.targetDirectory)||!body.targetDirectory.length||body.targetDirectory.length>1024||!ID.test(body.uploadId||''))throw fail('restore_input_invalid',400);
        }else if(body.targetDirectory!==undefined||body.uploadId!==undefined)throw fail('request_invalid',400);
        const worker=host.worker();if(typeof worker.start!=='function')throw fail('worker_unavailable',501);
        // 155 号文拍板 1(2026-12-23):工作数据加密分版本退出,3.1.0 起不再接受新的启用。到这里为止只做过只读检查(请求形状、
        // 口令形状、authority 复核、worker 能力),目录探测与作业都还没开始,所以拒绝时什么都没改。只拦 enable:转明文(disable)、
        // 导出与恢复照常 —— 已加密的用户任何时候都能把数据导出或转回明文。enableFixture 只有测试进程里才为真(见文件尾)。
        if(body.operation==='enable'&&!(typeof host.enableFixture==='function'&&host.enableFixture()===true))throw fail('enable_withdrawn');
        // A restore needs the broker-backed upload pair before any grant can exist.
        if(body.operation==='restore'&&(typeof worker.resolveUpload!=='function'||typeof WorkDataRestoreUploads==='undefined'
          ||typeof WorkDataRestoreUploads.ownsGrant!=='function'))throw fail('upload_unavailable',501);
        await host.validateDirectories({base:observed.base,backupDirectory:body.backupDirectory,targetDirectory:body.targetDirectory});
        await ensureExpected(expectedAuthority);
        // The grant is job-bound and resolved only after every admission check, so a
        // refused worker, directory or changed authority never consumes an upload.
        let uploadGrant;
        if(body.operation==='restore'){
          uploadGrant=await worker.resolveUpload(body.uploadId,{jobId});
          if(WorkDataRestoreUploads.ownsGrant(uploadGrant,{uploadId:body.uploadId,jobId})!==true)throw fail('upload_unavailable',501);
        }
        const job={id:jobId,operation:body.operation,state:'queued',createdAt:host.now(),committed:false,cancelRequested:false,abort:new AbortController(),secret,
          args:{operation:body.operation,expectedAuthority,backupDirectory:body.backupDirectory,confirmPlaintext:body.confirmPlaintext===true,
            ...(body.operation==='restore'?{targetDirectory:body.targetDirectory,uploadId:body.uploadId,uploadGrant}:{})}};
        if(!ID.test(job.id)||jobs.has(job.id))throw fail('id_invalid');secret=null;
        while(jobs.size>=32){const oldest=[...jobs.values()].find(row=>['failed','cancelled'].includes(row.state));if(!oldest)throw fail('capacity');jobs.delete(oldest.id);}
        jobs.set(job.id,job);active=job;host.defer(()=>{job.done=execute(job);});return view(job);
      }finally {secret?.fill(0);creating=false;}
    }
    async function cancel(id) {
      const job=jobs.get(id);if(!job)throw fail('job_not_found',404);
      if(job.committed)throw fail('cancel_too_late');
      if(!['cancelled','failed'].includes(job.state)){job.cancelRequested=true;job.state='cancel_requested';job.abort.abort();}
      return view(job);
    }
    async function closeForDesktop() {
      desktopClosing=true;
      // A submit/upload already admitted owns its cleanup; do not retire underneath it.
      while(creating||receiving)await new Promise(resolve=>setTimeout(resolve,25));
      const job=active;if(!job)return true;
      if(job.committed)return false;
      await cancel(job.id);
      while(active===job){if(job.done)await job.done;else await new Promise(resolve=>setTimeout(resolve,25));}
      return true;
    }
    async function status() {
      const observed=await host.inspect(),worker=host.worker();let lastResult=null,lastResultError=null;
      // 150 W2/W9: the completion record is an observation, never a precondition of
      // status. While a job is admitted, preparing or handing off (or intake is
      // closed) status does not read at all and reports the last record this
      // process observed for the same authority; otherwise a failed read becomes
      // lastResult:null plus a stable lastResultError, never a 503 for the panel.
      const reader=typeof worker.observeResult==='function'?worker.observeResult:typeof worker.readResult==='function'?worker.readResult:null;
      const current=authority(observed.authority),cached=()=>observedResult&&same(observedResult.authority,current)?observedResult.value:null;
      // The cached observation is reused only while this setup itself owns a job, an
      // admission or the desktop close. A deferral from anywhere else (closed intake, a
      // runtime refusal with no job here) is reported, never papered over with old data.
      const ownTransition=()=>!!active||creating||desktopClosing;
      if(reader){
        if(ownTransition())lastResult=cached();
        else if(!host.maintenance.accepting()){lastResult=null;lastResultError='work_data_setup.result_deferred';}
        else{
          try{lastResult=await reader();observedResult={authority:current,value:lastResult};}
          catch(error){const failure=code(error);
            if(failure==='work_data_setup.result_deferred'&&ownTransition())lastResult=cached();
            else if(failure==='work_data_setup.result_deferred'){lastResult=null;lastResultError=failure;}
            else{lastResult=null;observedResult=null;lastResultError=failure==='work_data_setup.worker_failed'?'work_data_setup.result_unavailable':failure;}}
        }
      }
      // The worker capability is advertised only while the process runtime reports
      // real readiness. Package transfer follows the warm install itself (the marker
      // written together with the method) and still needs a current verified result
      // to name; a caller-supplied method alone never advertises it.
      let started=typeof worker.start==='function';
      if(started&&typeof host.workerReady==='function'){try{started=host.workerReady()===true;}catch{started=false;}}
      const transfer=()=>{try{return worker.packageTransfer===true&&typeof worker.downloadPackage==='function';}catch{return false;}};
      const canUpload=typeof worker.putUpload==='function'&&typeof worker.resolveUpload==='function';
      // These are observations of the selected root and the receiver's actual
      // budget. A restored plain root may have the same generation-zero authority
      // as its source, so authority alone cannot tell the browser which base serves.
      const maximum=canUpload&&typeof WorkDataRecovery!=='undefined'?WorkDataRecovery.LIMITS.serialized:null;
      return {ok:true,authority:authority(observed.authority),configMirror:observed.configMirror,maintenance:host.maintenance.status(),...(host.restart?.()?{restart:host.restart()}:{}),job:active?view(active):null,
        selectedBase:observed.base,uploadMaxBytes:Number.isSafeInteger(maximum)&&maximum>0?maximum:null,
        lastResult,...(lastResultError?{lastResultError}:{}),capabilities:{worker:started,upload:canUpload,
          download:transfer()&&lastResult!==null&&!ownTransition()&&(lastResult.backupState===undefined||lastResult.backupState==='present')},processRestartRequired:true};
    }
    // The transfer routes additionally bind the actual loopback socket, the same-port
    // Host and a same-origin browser Origin. The router's token gate runs first.
    function loopbackSameOrigin(req,refusal) {
      const headers=req.headers||{},port=req.socket?.localPort;
      const peer=String(req.socket?.remoteAddress||'').toLowerCase(),name=headers.host;
      if(!Number.isInteger(port)||port<1||port>65535||!['127.0.0.1','::ffff:127.0.0.1','::1'].includes(peer)
        ||typeof name!=='string'||![`127.0.0.1:${port}`,`localhost:${port}`,`[::1]:${port}`].includes(name.toLowerCase()))throw fail(refusal,403);
      if(headers.origin!==undefined){let origin;try{origin=new URL(headers.origin);}catch{throw fail(refusal,403);}
        if(origin.protocol!=='http:'||origin.host.toLowerCase()!==name.toLowerCase()||origin.origin!==headers.origin)throw fail(refusal,403);}
      if(headers['sec-fetch-site']!==undefined&&!['same-origin','none'].includes(headers['sec-fetch-site']))throw fail(refusal,403);
      return headers;
    }
    async function downloadPackage(req,res,pathname) {
      // Same admission as every other transfer: no job may be preparing and the
      // process must still be accepting. The path carries an id only; the runtime
      // resolves the one current result and verifies the bytes before any header.
      if(desktopClosing||active||creating||receiving||!host.maintenance.accepting())throw fail('busy');
      const worker=host.worker();
      if(typeof worker.downloadPackage!=='function')throw fail('download_unavailable',501);
      const headers=loopbackSameOrigin(req,'package_origin_invalid'),id=pathname.slice('/api/work-data/results/'.length,-'/package'.length);
      if(req.url!==pathname)throw fail('request_invalid',400);
      // No Range/ETag semantics: a partially negotiated body would contradict the
      // verified content-length this route promises.
      if(headers.range!==undefined)throw fail('package_range_unsupported',400);
      if(headers['transfer-encoding']!==undefined||headers['content-length']!==undefined&&headers['content-length']!=='0')throw fail('request_invalid',400);
      let pkg,bytes=null;
      try{ pkg=await host.maintenance.run('http',async()=>{const value=await worker.downloadPackage(id);if(Buffer.isBuffer(value?.bytes))bytes=value.bytes;return value;}); }
      catch(error){
        if(bytes)bytes.fill(0);
        const failure=String(error?.code||'');
        if(failure==='work_data.maintenance_busy'||failure==='work_data.maintenance_stale_continuation')throw fail('busy');
        if(/^work_data_setup\.(?:package_not_found|package_missing|package_unavailable|download_unavailable|busy)$/.test(failure))
          throw Object.assign(Error(failure),{code:failure,apiCode:failure,statusCode:error.statusCode||503,retry:false});
        throw fail('package_unavailable',503);
      }
      if(!pkg||!Buffer.isBuffer(pkg.bytes)||pkg.id!==id||typeof host.respondPackage!=='function'){
        if(pkg&&Buffer.isBuffer(pkg.bytes))pkg.bytes.fill(0);
        throw fail('package_unavailable',503);
      }
      try{host.respondPackage(res,pkg);return true;}catch(error){pkg.bytes.fill(0);throw error;}
    }
    async function receiveUpload(req) {
      // The main router authenticates the header token before this handler. This
      // route additionally binds the actual loopback socket and same-port Origin.
      if(desktopClosing||active||creating||receiving||!host.maintenance.accepting())throw fail('busy');
      const worker=host.worker();
      if(typeof worker.putUpload!=='function'||typeof worker.resolveUpload!=='function')throw fail('upload_unavailable',501);
      const headers=loopbackSameOrigin(req,'upload_origin_invalid');
      if(req.url!=='/api/work-data/uploads'||headers['content-type']!=='application/octet-stream'
        ||headers['transfer-encoding']!==undefined||headers['content-encoding']!==undefined||headers['content-disposition']!==undefined)throw fail('upload_headers_invalid',400);
      const length=headers['content-length'];
      if(typeof length!=='string'||!(/^[1-9][0-9]{0,9}$/).test(length))throw fail('upload_length_required',411);
      const maximum=WorkDataRecovery.LIMITS.serialized,size=Number(length);
      if(!Number.isSafeInteger(size)||size>maximum)throw fail('body_too_large',413);
      // One admitted receiver per process. The maintenance drain includes both
      // bounded ingestion and the real broker's fsync/native flush publication.
      receiving=true;
      try{return await host.maintenance.run('http',async()=>{
        const bytes=Buffer.alloc(size);let used=0;
        try{
          for await(const chunk of req){
            if(!Buffer.isBuffer(chunk)||chunk.length>size-used)throw fail('body_too_large',413);
            chunk.copy(bytes,used);used+=chunk.length;
          }
          if(used!==size||req.aborted===true)throw fail('upload_incomplete',400);
          const uploadId=await worker.putUpload(bytes);
          if(!ID.test(uploadId||''))throw fail('upload_contract_invalid');
          return {ok:true,uploadId};
        }finally{bytes.fill(0);}
      });}finally{receiving=false;}
    }
    // 151 阶段 3G(150 W3/W4):数据根体检(01ac inspect,只读)、残留移入隔离区(plan → 用户确认 → quarantine)与撤销的
    // HTTP 入口。01ac 自己不持闸,这里替它持:
    //   · 与维护作业互斥 —— 有作业在准备/交接、正在接收上传、桌面正在关闭或维护已不收活时一律 busy;移入/撤销进行中
    //     submit 也回 busy(见上)。整段跑在 maintenance.run('http') 里,所以之后开始的作业会在 drain 里等它做完。
    //   · 同一数据根上的体检/计划/移入/撤销按 runKeyedChain 串行(读也排队:别让体检读到改名到一半的状态)。
    //   · 数据根取 authority 绑定时的 canonicalBase(ServerOwnership.canonicalRoot 的结果,01ac realBase 只认规范路径),
    //     再与 canonicalRoot(dataRoot()) 当场对一次;对不上就拒绝,不猜。写操作还要带 expectedAuthority,面板过期就拒。
    // 01ac 之外的意外错误(例如改名时 EPERM)一律换成稳定码 work_data_hygiene.operation_failed:原始 message 里有路径。
    const hygieneChains=new Map();let hygieneWriting=0;
    const HYGIENE_CODE=/^work_data_hygiene\.[a-z_]{1,64}$/;
    const hygieneUnavailable=()=>Object.assign(Error('work_data_hygiene.unavailable'),{code:'work_data_hygiene.unavailable',apiCode:'work_data_hygiene.unavailable',statusCode:501,retry:false});
    const hygieneEngine=()=>{const engine=host.hygiene;
      if(!engine||['inspect','planQuarantine','quarantine','undoQuarantine'].some(name=>typeof engine[name]!=='function')||typeof runKeyedChain!=='function')throw hygieneUnavailable();
      return engine;};
    const rootKey=value=>typeof process!=='undefined'&&process.platform==='win32'?String(value).toLowerCase():String(value);
    const hygieneAdmit=()=>{
      if(typeof DesktopLifetimeHooks!=='undefined'&&DesktopLifetimeHooks.admissionOpen&&DesktopLifetimeHooks.admissionOpen()!==true)throw fail('busy');
      if(desktopClosing||creating||active||receiving||!host.maintenance.accepting())throw fail('busy');
    };
    const hygieneFailure=error=>{
      const value=String(error?.code||'');
      if(value==='work_data.maintenance_busy'||value==='work_data.maintenance_stale_continuation')return fail('busy');
      if(/^work_data_setup\.[a-z_]{1,64}$/.test(value)&&error.apiCode===value)return error;
      // 01ac 把所有拒绝都标成 409;请求本身不对(request_invalid)是 400,打不开数据根(base_unavailable)是 503。
      if(HYGIENE_CODE.test(value))return Object.assign(Error(value),{code:value,apiCode:value,
        statusCode:value==='work_data_hygiene.request_invalid'?400:value==='work_data_hygiene.base_unavailable'?503:Number.isInteger(error.statusCode)?error.statusCode:409,retry:false});
      return Object.assign(Error('work_data_hygiene.operation_failed'),{code:'work_data_hygiene.operation_failed',apiCode:'work_data_hygiene.operation_failed',statusCode:500,retry:false});
    };
    const LIST=200,slice=(rows,max)=>Array.isArray(rows)?rows.slice(0,max):[];
    async function hygiene(kind,body){
      const engine=hygieneEngine(),write=kind==='quarantine'||kind==='undo';
      let expected=null;
      const shaped=keys=>exact(body,keys)&&Object.keys(body).length===keys.length;
      if(kind==='quarantine'&&(!shaped(['token','expectedAuthority'])||typeof body.token!=='string'||!SHA.test(body.token)))throw fail('request_invalid',400);
      if(kind==='undo'&&(!shaped(['stamp','root','expectedAuthority'])||typeof body.stamp!=='string'||body.stamp.length>64||typeof body.root!=='string'||body.root.length>96))throw fail('request_invalid',400);
      if(write)expected=authority(body.expectedAuthority);
      hygieneAdmit();
      if(write)hygieneWriting++;
      try{
        return await host.maintenance.run('http',async()=>{
          const observed=await host.inspect(),current=authority(observed.authority);
          if(expected&&!same(expected,current))throw fail('authority_changed');
          const base=observed.base;
          if(typeof base!=='string'||!base)throw fail('root_unavailable',503);
          if(typeof host.hygieneBase==='function'&&rootKey(await host.hygieneBase())!==rootKey(base))throw fail('root_unavailable',503);
          return runKeyedChain(hygieneChains,rootKey(base),async()=>{
            // A job admitted while this request waited in the chain owns the root from here on.
            if(active||creating||desktopClosing)throw fail('busy');
            if(kind==='inspect')return {ok:true,inspection:await engine.inspect({base})};
            if(kind==='plan'){
              const plan=await engine.planQuarantine({base});
              return {ok:true,plan:{schema:plan.schema,token:plan.token,files:plan.files,bytes:plan.bytes,roots:plan.roots,items:slice(plan.items,LIST),
                itemsTruncated:plan.items.length>LIST,skipped:slice(plan.skipped,LIST),skippedCount:plan.skipped.length}};
            }
            if(kind==='quarantine')return {ok:true,result:await engine.quarantine({base,token:body.token})};
            const undone=await engine.undoQuarantine({base,stamp:body.stamp,root:body.root});
            return {ok:true,result:{schema:undone.schema,restored:undone.restored,kept:slice(undone.kept,LIST),keptCount:undone.kept.length}};
          });
        });
      }catch(error){throw hygieneFailure(error);}
      finally{if(write)hygieneWriting--;}
    }
    async function handle(req,res,pathname) {
      let response,statusCode=200;
      if(req.method==='GET'&&pathname==='/api/work-data/hygiene')response=await hygiene('inspect');
      else if(req.method==='GET'&&pathname==='/api/work-data/hygiene/plan')response=await hygiene('plan');
      else if(req.method==='POST'&&pathname==='/api/work-data/hygiene/quarantine')response=await hygiene('quarantine',await readJson(req,1024));
      else if(req.method==='POST'&&pathname==='/api/work-data/hygiene/undo')response=await hygiene('undo',await readJson(req,1024));
      else if(req.method==='GET'&&pathname==='/api/work-data/status')response=await status();
      else if(req.method==='GET'&&pathname.startsWith('/api/work-data/results/')&&PACKAGE.test(pathname))return downloadPackage(req,res,pathname);
      else if(req.method==='POST'&&pathname==='/api/work-data/jobs'){response={ok:true,job:await submit(await readJson(req))};statusCode=202;}
      else if(req.method==='POST'&&pathname==='/api/work-data/uploads'){response=await receiveUpload(req);statusCode=201;}
      else if((req.method==='GET'||req.method==='POST')&&pathname.startsWith('/api/work-data/jobs/')) {
        const match=/^\/api\/work-data\/jobs\/([a-f0-9]{48})(\/cancel)?$/.exec(pathname);if(!match)throw fail('job_not_found',404);
        if(req.method==='GET'&&!match[2]){const job=jobs.get(match[1]);if(job)response={ok:true,job:view(job)};else{const recovered=recoveredJob(match[1]);if(!recovered)throw fail('job_not_found',404);response={ok:true,job:recovered};}}
        else if(req.method==='POST'&&match[2]){const body=await readJson(req,256);if(Object.keys(body).length)throw fail('request_invalid',400);response={ok:true,job:await cancel(match[1])};}
        else throw fail('method_not_allowed',405);
      }else return false;
      host.respond(res,response,statusCode);return true;
    }
    // 151 阶段 3A(150 号文 W1):冷端证明失败无残留后由恢复型后继接回原根,那次没做成的作业只作为
    // 终态读数留在本进程(13am completeSuccessor 写进 worker hooks),浏览器按原作业号还能读到「失败 + 原因」,
    // 而不是 job_not_found。只认同号、同形状的终态失败;它不是活动作业,不占用提交、不可取消。
    function recoveredJob(id) {
      let value;try{value=host.worker()?.recoveredJob;}catch{return null;}
      if(!object(value)||value.id!==id||!ID.test(id)||!['enable','disable','export','restore'].includes(value.operation)||value.state!=='failed'
        ||value.recovered!==true||value.cancellable!==false||value.takeover!==false||value.retry!==false||value.operationMayHaveExecuted!==false
        ||!/^work_data(?:_[a-z0-9]+)*\.[a-z0-9_.-]{1,96}$/.test(String(value.error||'')))return null;
      const reason=typeof value.reason==='string'&&/^work_data(?:_[a-z0-9]+)*\.[a-z0-9_.-]{1,96}$/.test(value.reason)?value.reason:null;
      const detail=object(value.reasonDetail)&&/^\d{1,20}$/.test(String(value.reasonDetail.requiredBytes))&&/^\d{1,20}$/.test(String(value.reasonDetail.availableBytes))
        ?{requiredBytes:String(value.reasonDetail.requiredBytes),availableBytes:String(value.reasonDetail.availableBytes)}:null;
      return Object.freeze({id:value.id,operation:value.operation,state:'failed',createdAt:typeof value.createdAt==='string'?value.createdAt:null,cancellable:false,
        takeover:false,retry:false,error:value.error,operationMayHaveExecuted:false,recovered:true,...(reason?{reason}:{}),...(reason&&detail?{reasonDetail:detail}:{})});
    }
    const bypasses=(req,pathname)=>pathname==='/api/mcp/internal/request'||req.method==='POST'&&pathname==='/api/memory-cli'
      ||req.method==='GET'&&['/api/events/stream','/api/chat/follow'].includes(pathname)||req.method==='POST'&&pathname==='/api/bootstrap';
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
    return Object.freeze({submit,cancel,status,handle,runHttp,bypasses,closeForDesktop,cachedBody:req=>cachedBodies.get(req)});
  }
  return Object.freeze({create,authority,readJson});
})();

async function workDataSetupInspect() {
  try {
  const selected=WorkDataRootAuthority.selected();if(!WorkDataRootHooks.ready()||!selected)throw Object.assign(Error('work_data_setup.root_unavailable'),{code:'work_data_setup.root_unavailable',statusCode:503});
  const current=await WorkDataManifest.create({base:selected.canonicalBase}).readActive();
  if(current.proof.sha256!==selected.proof.sha256||current.generation!==selected.generation||current.id!==selected.id)throw Object.assign(Error('work_data_setup.authority_changed'),{code:'work_data_setup.authority_changed',statusCode:409});
  // readConfig can repair/normalize/migrate and is deliberately excluded here.
  const stat=await fsp.lstat(paths.config);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>4*1024*1024)throw Object.assign(Error('work_data_setup.config_unavailable'),{code:'work_data_setup.config_unavailable',statusCode:503});
  const file=await fsp.open(paths.config,'r');let raw;
  try {const chunks=[];let bytes=0;try{while(true){const chunk=Buffer.alloc(65536),read=await file.read(chunk,0,chunk.length,null);if(!read.bytesRead){chunk.fill(0);break;}bytes+=read.bytesRead;if(bytes>4*1024*1024){chunk.fill(0);throw Error('bounded config');}chunks.push(chunk.subarray(0,read.bytesRead));}const all=Buffer.concat(chunks,bytes);try{const text=all.toString('utf8');if(!Buffer.from(text).equals(all))throw Error('utf8');raw=JSON.parse(text.replace(/^\uFEFF/,''));}finally{all.fill(0);}}finally{for(const chunk of chunks)chunk.fill(0);}}
  catch {throw Object.assign(Error('work_data_setup.config_unavailable'),{code:'work_data_setup.config_unavailable',statusCode:503});}finally{await file.close();}
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.workDataEncryptionV1!==undefined&&typeof raw.workDataEncryptionV1!=='boolean')throw Object.assign(Error('work_data_setup.config_unavailable'),{code:'work_data_setup.config_unavailable',statusCode:503});
  const configMirror=raw.workDataEncryptionV1===true,mode=WorkDataRootAuthority.mode(configMirror)?'encrypted':'plain';
  if(current.generation&&current.mode!==mode)throw Object.assign(Error('work_data_setup.authority_changed'),{code:'work_data_setup.authority_changed',statusCode:409});
  return {base:selected.canonicalBase,authority:{generation:current.generation,id:current.id,mode,sha256:current.proof.sha256},configMirror};
  }catch(error){const code=/^work_data(?:_[a-z0-9]+)*\.[a-z0-9_.-]{1,96}$/.test(String(error?.code||''))?error.code:'work_data_setup.status_unavailable';throw Object.assign(Error(code),{code,apiCode:code,statusCode:Number.isInteger(error?.statusCode)?error.statusCode:503,retry:false});}
}
async function workDataSetupDirectories({base,backupDirectory,targetDirectory}) {
  try {
  const key=value=>process.platform==='win32'?path.resolve(value).toUpperCase():path.resolve(value),inside=(a,b)=>{const rel=path.relative(key(a),key(b));return rel===''||rel!=='..'&&!rel.startsWith('..'+path.sep)&&!path.isAbsolute(rel);};
  const fail=()=>{throw Object.assign(Error('work_data_setup.path_invalid'),{code:'work_data_setup.path_invalid',statusCode:400});};
  async function real(directory){if(!path.isAbsolute(directory))fail();const absolute=path.resolve(directory),parsed=path.parse(absolute);let cursor=parsed.root;for(const part of ['',...absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)]){if(part)cursor=path.join(cursor,part);const stat=await fsp.lstat(cursor);if(!stat.isDirectory()||stat.isSymbolicLink()||key(await fsp.realpath(cursor))!==key(cursor))fail();}}
  await real(backupDirectory);if(inside(base,backupDirectory)||inside(backupDirectory,base))fail();
  if(targetDirectory!==undefined){if(!path.isAbsolute(targetDirectory)||inside(base,targetDirectory)||inside(targetDirectory,base)||inside(targetDirectory,backupDirectory)||inside(backupDirectory,targetDirectory))fail();await real(path.dirname(targetDirectory));let exists=true;try{await fsp.lstat(targetDirectory);}catch(error){if(error.code!=='ENOENT')throw error;exists=false;}if(exists)fail();}
  }catch{throw Object.assign(Error('work_data_setup.path_invalid'),{code:'work_data_setup.path_invalid',apiCode:'work_data_setup.path_invalid',statusCode:400,retry:false});}
  // 151 阶段 3A(150 号文 W8):备份文件夹的卷要在【写出任何字节之前】证明支持冷端要用的目录刷盘语义。
  // 冷端写完备份包后用的就是这同一个原生 flush;exFAT/FAT32/ReFS/网络位置在这里直接拒绝并给人话指引,
  // 而不是先交接、写出备份包再失败。探测只对已校验过的现成目录调用 FlushFileBuffers,不创建、不改名任何东西。
  // 没有原生发布模块(非 Windows、单测的 vm 夹具)时跳过:冷端在写包之前还会再探一次。
  if(process.platform!=='win32'||typeof WorkDataNativePublish==='undefined'||typeof WorkDataNativePublish.createFlush!=='function')return;
  try{await WorkDataNativePublish.createFlush()([path.resolve(backupDirectory)]);}
  catch(error){
    let kind='uncertain';try{kind=WorkDataNativePublish.classifyFlushFailure(error);}catch{kind='uncertain';}
    const code=kind==='volume_unsupported'?'work_data_setup.backup_filesystem_unsupported':'work_data_setup.backup_durability_unavailable';
    throw Object.assign(Error(code),{code,apiCode:code,statusCode:kind==='uncertain'?503:400,retry:false});
  }
  // 151 阶段 3A(review 应改 1):启用/停用/导出的演练放在数据根的【父目录】里(W7,同卷且不在备份文件夹),删除后
  // 要对父目录刷盘。数据根直接在盘符根下(C:\X)时非提权进程刷不了 C:\ —— 在交接之前就拒绝,给人话:把数据文件夹
  // 移进一个子文件夹,或换个数据位置。恢复(restore)不在数据根旁边演练,不探。冷端快照前还会再探一次。
  if(targetDirectory!==undefined)return;
  try{await WorkDataNativePublish.createFlush()([path.dirname(path.resolve(base))]);}
  catch(error){
    let kind='uncertain';try{kind=WorkDataNativePublish.classifyFlushFailure(error);}catch{kind='uncertain';}
    const code=kind==='uncertain'?'work_data_setup.rehearsal_location_unavailable':'work_data_setup.rehearsal_location_unsupported';
    throw Object.assign(Error(code),{code,apiCode:code,statusCode:kind==='uncertain'?503:400,retry:false});
  }
}
function workDataSetupReceiptPath(pathname) {
  return ['/api/stop','/api/chat/answer','/api/question/heartbeat','/api/permission/decision','/api/plan/decision'].includes(pathname)
    || /^\/api\/missions\/[^/]+\/interventions\/[^/]+\/decision$/.test(pathname)||/^\/api\/agent-runs\/[^/]+$/.test(pathname)
    || /^\/api\/sessions\/[^/]+\/background\/stop$/.test(pathname);
}
function workDataSetupReceiptOwner(pathname,body) {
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
const workDataSetup = WorkDataSetup.create({restart:()=>DataBackupHooks.restart?.()||null,maintenance:WorkDataMaintenanceHooks,infrastructure:WorkDataMaintenanceHooks,inspect:workDataSetupInspect,validateDirectories:workDataSetupDirectories,
  workerReady:()=>{
    const hooks=typeof WorkDataMaintenanceRuntimeHooks==='undefined'?null:WorkDataMaintenanceRuntimeHooks;
    return !hooks||typeof hooks.workerReady!=='function'?true:hooks.workerReady()===true;
  },
  // 测试专用:加密退出之前,仍要在真实进程里证明已加密的数据能读写、导出、恢复、转回明文,而密文绑着本机密钥,只能当场造。
  // 两个变量必须同时给;界面、接口、配置与模型都碰不到它。
  enableFixture:()=>process.env.RUYI_TEST_HOOKS==='1'&&process.env.RUYI_TEST_WORK_DATA_ENABLE==='1',
  worker:()=>WorkDataMaintenanceWorkerHooks,id:()=>crypto.randomBytes(24).toString('hex'),now:nowIso,defer:work=>setImmediate(work),respond:(res,body,status)=>send(res,json(body,status)),
  // Verified package bytes only. The id is the record's own 48-hex id, so this
  // header can never be derived from a client path, and the length is the byte
  // count already hashed against the current result.
  respondPackage:(res,pkg)=>{
    const bytes=pkg.bytes;
    res.writeHead(200,{'content-type':'application/octet-stream','content-length':String(bytes.length),
      'content-disposition':'attachment; filename="ruyi-work-data-'+pkg.id+'.ruyi-backup"',
      'cache-control':'no-store','x-content-type-options':'nosniff','connection':'close'});
    res.end(bytes,()=>{try{bytes.fill(0);}catch{ /* the socket owns the flushed copy */ }});
  },
  receiptPath:workDataSetupReceiptPath,receiptOwner:workDataSetupReceiptOwner,
  // 151 阶段 3G:数据根体检与残留隔离(01ac)。hygieneBase 是当场重算的规范数据根,与 authority 绑定时的 canonicalBase 对表。
  hygiene:WorkDataRootHygiene,hygieneBase:()=>ServerOwnership.canonicalRoot(dataRoot())});
Object.assign(WorkDataSetupHooks,workDataSetup);
