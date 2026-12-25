// Serve ownership is an OS-held IPC handle, not a heartbeat file or an expiring lease.
// Only serve acquires it; legitimate MCP children continue to share the data directory.
const ServerOwnership = ((netModule, fsModule, pathModule, osModule, cryptoModule) => {
  async function canonicalRoot(root) {
    let cursor = pathModule.resolve(root);
    const missing = [];
    for (;;) {
      try {
        const real = await fsModule.promises.realpath(cursor);
        const joined = pathModule.join(real, ...missing);
        return process.platform === 'win32' ? joined.toLowerCase() : joined;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        const parent = pathModule.dirname(cursor);
        if (parent === cursor) throw error;
        missing.unshift(pathModule.basename(cursor));
        cursor = parent;
      }
    }
  }
  function endpointFor(canonical, platform = process.platform, nodeVersion = process.versions.node) {
    const digest = cryptoModule.createHash('sha256').update(canonical).digest('hex');
    if (platform === 'win32') return '\\\\.\\pipe\\ruyi-serve-' + digest;
    const [major, minor] = nodeVersion.split('.').map(Number);
    if (platform === 'linux' && (major > 20 || (major === 20 && minor >= 8))) return '\0ruyi-serve-' + digest;
    // Portable fallback, also for Linux 20.0–20.7: normal close unlinks our socket.
    // A crash can leave a socket file. Never unlink an unknown owner's endpoint automatically.
    return pathModule.join(osModule.tmpdir(), 'ruyi-serve-' + digest.slice(0, 32) + '.sock');
  }
  function ownershipError(code, message) {
    return Object.assign(new Error(message), { code, ruyiStartErrorKind: 'data-dir-owned' });
  }
  // Whoever finds the folder taken may ask the lock: `holds` (a server, one that still starts, a command, the maintenance
  // worker) or `closing`, said from the moment on when an ordinary shutdown begins. While the data is being moved, and from
  // then on until the end, it stays at `holds` (Hooks.dataMoves, 13bp): a start that waits has read the old place already.
  let closing = false;
  const announceClosing = () => { closing = true; };
  async function bind(canonical, onUnknown) {
    const endpoint = endpointFor(canonical);
    // Release waits until every connection is closed, so an open question must not outlive the lock or hold it up.
    const asking = new Set();
    const server = netModule.createServer(socket => {
      asking.add(socket); socket.on('error', () => {}); socket.once('close', () => asking.delete(socket));
      socket.end(closing && Hooks.dataMoves?.() !== true ? 'closing' : 'holds'); leaseClock.setTimeout(() => socket.destroy(), 1000).unref?.();
    });
    let bound = false, released = false, uncertain = false, ending = null;
    server.on('error', error => { uncertain = true; if (bound) onUnknown(error); });
    server.on('close', () => { if (bound && !released) { uncertain = true; onUnknown(ownershipError('DATA_ROOT_OWNER_CLOSED', 'Ownership handle closed unexpectedly.')); } });
    try {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(endpoint, () => { bound = true; server.removeListener('error', reject); resolve(); });
      });
    } catch (error) {
      try { server.close(); } catch { /* unbound */ }
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
        const residual = endpoint.endsWith('.sock') ? ' 如确认没有实例运行，请核实并清理残留 socket：' + endpoint + '。' : '';
        throw Object.assign(ownershipError('DATA_ROOT_IN_USE', '这个数据目录已有如意服务持有独占权，未启动第二个实例：' + canonical + '。请使用已打开的如意，或先退出它。 / Data directory already in use.' + residual), { held: { root: canonical, endpoint } });
      }
      throw error;
    }
    return Object.freeze({canonical, endpoint,
      held: () => bound && !released && !uncertain && server.listening === true,
      release() {
        if (ending) return ending;
        released = true; // Only this captured server can be closed; no endpoint unlink/rebind.
        ending = new Promise((resolve, reject) => {
          const failed = error => { uncertain = true; onUnknown(error); reject(error); };
          try { server.close(error => { if (error) failed(error); else resolve(); }); for (const socket of asking) socket.destroy(); }
          catch (error) { failed(error); }
        });
        ending.catch(() => {}); return ending;
      },
    });
  }
  const Hooks = {};
  const windowsFileTime = /^[1-9][0-9]{16,18}$/;
  function windowsProcessStart(pid = process.pid, timeout = 5000) {
    if (process.platform !== 'win32' || !Number.isSafeInteger(pid) || pid <= 0) return Promise.resolve('');
    const executable = pathModule.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    // No cmdlet: the first one makes PowerShell look through every module of the computer, which is most of its time.
    // Where a company locks PowerShell down (constrained language), only the cmdlet may ask; its module is named for the same reason.
    const command = `try { [Diagnostics.Process]::GetProcessById(${pid}).StartTime.ToFileTimeUtc() } catch { $PSModuleAutoLoadingPreference = 'None'; `
      + `Import-Module Microsoft.PowerShell.Management; (Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc() }`;
    return new Promise(resolve => {
      require('node:child_process').execFile(executable, ['-NoProfile', '-NonInteractive', '-Command', command],
        { encoding: 'utf8', timeout, windowsHide: true }, (error, stdout) => {
          const stamp = stdout.trim();
          resolve(!error && windowsFileTime.test(stamp) ? stamp : '');
        });
    });
  }
  async function checkLegacyRuntime(root, preserveRuntime) {
    const file = pathModule.join(root, 'runtime.json');
    let runtimeText;
    try {
      if (preserveRuntime && process.platform === 'win32') {
        await fsModule.promises.lstat(file);
        if (typeof Hooks.readLegacyRuntimePreserved !== 'function') throw ownershipError('DATA_ROOT_OWNER_UNKNOWN', 'Preserved runtime reader unavailable.');
        runtimeText = await Hooks.readLegacyRuntimePreserved(file);
      } else runtimeText = await fsModule.promises.readFile(file, 'utf8');
    }
    catch (error) {
      if (error?.code === 'ENOENT') return;
      if (error?.helperMayStillRun === true || error?.ownershipRetained === true) throw error;
      throw ownershipError('DATA_ROOT_OWNER_UNKNOWN', '无法读取旧服务身份记录；为保护任务，本次没有执行启动恢复。 / Cannot verify the previous data directory owner.');
    }
    let record;
    // The caller holds this folder's lock. A text that is no JSON (empty, zeros, half a record: what a power cut leaves)
    // names no server. A read that gave no text at all stays unknown, and so does a whole record without a process number.
    try { if (typeof runtimeText === 'string') record = JSON.parse(runtimeText); } catch { return; }
    if (!record || !Number.isInteger(record.pid) || record.pid <= 0) {
      throw ownershipError('DATA_ROOT_OWNER_UNKNOWN', '无法确认数据目录中旧服务的身份；为保护任务，本次没有执行启动恢复。请先确认旧服务已退出并检查 runtime.json。 / Previous data directory owner is unknown.');
    }
    if (record.pid === process.pid) return;
    // Only versions that hold the lock write processStartFileTime, and every version from 3.1 on holds it, also one that
    // could not read its own start time. The lock is held by this start now, so whatever has that number today, a Windows
    // service after a restart perhaps, is not a server of this folder. By version on Windows only: see endpointFor.
    if (typeof record.processStartFileTime === 'string' && windowsFileTime.test(record.processStartFileTime)) return;
    if (process.platform === 'win32' && /^(3\.[1-9]|[4-9]\.)/.test(record.version)) return;
    try { process.kill(record.pid, 0); }
    catch (error) { if (error.code === 'ESRCH') return; } // EPERM and all other uncertainty fail closed.
    if (process.platform === 'win32' && !Object.hasOwn(record, 'processStartFileTime')
      && typeof record.startedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(record.startedAt)) {
      // Older servers publish startedAt after listening. Require independent
      // file evidence too. An ambiguous PID, recent rewrite or bad clock still blocks.
      const published = Date.parse(record.startedAt);
      const stat = await fsModule.promises.lstat(file).catch(() => null);
      if (stat?.isFile() && Number.isFinite(published) && new Date(published).toISOString() === record.startedAt
        && Math.abs(stat.mtimeMs - published) <= 60000) {
        const start = await windowsProcessStart(record.pid);
        if (start) {
          const created = Number(BigInt(start) / 10000n - 11644473600000n);
          if (created > Math.max(published, stat.mtimeMs) + 2000 && created <= Date.now()) {
            const latest = preserveRuntime ? await Hooks.readLegacyRuntimePreserved(file) : await fsModule.promises.readFile(file, 'utf8');
            if (latest === runtimeText) return;
          }
        }
      }
    }
    throw ownershipError('DATA_ROOT_IN_USE', `数据目录登记的旧如意进程仍存活或无法确认（PID ${record.pid}），本次没有接管或结束它。 / Previous service may still be running.`);
  }
    // Genuine leases and source pins are private capabilities, never roots-shaped objects.
  const leaseStates = new WeakMap(), keeperStates = new WeakMap(), retainedStates = new Set();
  const leaseClock = require('node:timers');
  function uncertainError(cause) {
    return Object.assign(ownershipError('DATA_ROOT_OWNER_UNCERTAIN', 'Source ownership cannot be safely released or authorized.'),
      {ownershipRetained:true, operationMayHaveExecuted:true, retry:false, ...(cause === undefined ? {} : {cause})});
  }
  function retainState(state, cause) {
    state.uncertain = true; state.phase = 'unknown';
    if (!state.failureSet) { state.failureSet = true; state.failure = cause; }
    retainedStates.add(state);
    if (state.hold === null) { state.hold = leaseClock.setInterval(() => { void state; },60000); state.hold.ref(); }
    if (state.rejectRelease && !state.releaseSettled) { state.releaseSettled = true; state.rejectRelease(uncertainError(state.failure)); }
  }
  function isLease(value) { return leaseStates.has(value); }
  const rootKey = root => typeof root === 'string' && process.platform === 'win32' ? root.toLowerCase() : root;
  function owns(value, root) {
    const state = leaseStates.get(value);
    if (!state || state.roots.length === 0 || root !== undefined && (typeof root !== 'string' || !state.roots.includes(rootKey(root)))
      || state.phase !== 'held' || state.uncertain) return false;
    if (!state.handles.every(handle => handle.held())) { retainState(state, ownershipError('DATA_ROOT_OWNER_CLOSED','Ownership handle is not held.')); return false; }
    return true;
  }
  function beginRelease(state) {
    if (!state.releaseRequested || state.pins.size || state.phase === 'closing' || state.releaseSettled) return;
    if (state.uncertain || !state.handles.every(handle => handle.held())) { retainState(state, state.failure); return; }
    state.phase = 'closing'; // Revoke permission synchronously before the first close.
    Promise.allSettled(state.handles.map(handle => handle.release())).then(results => {
      const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
      if (errors.length || state.uncertain) { retainState(state,errors.length ? new AggregateError(errors,'Ownership close failed.') : state.failure); return; }
      state.phase = 'released'; state.releaseSettled = true; state.resolveRelease();
    }, error => retainState(state,error));
  }
  function requestRelease(state) {
    if (state.releasePromise) return state.releasePromise;
    state.releaseRequested = true;
    state.releasePromise = new Promise((resolve,reject) => { state.resolveRelease = resolve; state.rejectRelease = reject; });
    state.releasePromise.catch(() => {}); // Internal close errors stay observed; callers still receive the rejection.
    if (state.uncertain) retainState(state,state.failure); else beginRelease(state);
    return state.releasePromise;
  }
  function createSourceKeeper(lease, base) {
    base = rootKey(base);
    const state = leaseStates.get(lease);
    if (!state || typeof base !== 'string' || !owns(lease,base) || state.releaseRequested)
      throw ownershipError('DATA_ROOT_KEEPER_INVALID','A live genuine source owner is required.');
    const pin = {lease,base,released:false,retained:false,checked:false,finalizing:false,finished:null}; state.pins.add(pin);
    const keeper = Object.freeze({ownership:lease,base,
      assertExclusive: candidate => candidate === lease && !pin.released && !pin.retained && owns(lease,base),
      retainUnknown(cause) { if (pin.released && !pin.checked && !pin.retained) throw uncertainError(cause); pin.retained = true; retainState(state,cause); },
      release() { return finish(null,false); },
      releaseChecked(assertSafe) { return finish(assertSafe,false); },
      releaseOwner(assertSafe) { return finish(assertSafe,true); },
    });
    function finish(assertSafe, releaseOwner) {
      if (assertSafe !== null && typeof assertSafe !== 'function' || releaseOwner && assertSafe === null)
        return Promise.reject(ownershipError('DATA_ROOT_KEEPER_INVALID','A synchronous final safety assertion is required.'));
      if (pin.released) return assertSafe !== null ? Promise.reject(uncertainError(state.failure)) : pin.finished;
      if (pin.retained || state.uncertain) return Promise.reject(uncertainError(state.failure));
      if (assertSafe) {
        try {
          if (assertSafe() !== true || !owns(lease,base) || releaseOwner && state.pins.size !== 1) throw uncertainError(state.failure);
        } catch (error) { pin.retained = true; retainState(state,error); return Promise.reject(error); }
      }
      pin.checked = assertSafe !== null; pin.finalizing = pin.checked;
      // Last real check, queued release, pin removal and actual close initiation are one synchronous segment.
      if (releaseOwner) requestRelease(state); // Still pinned here: cannot close before the final pin is removed.
      pin.released = true; state.pins.delete(pin); beginRelease(state);
      const completion = state.releaseRequested && state.pins.size === 0 ? state.releasePromise : Promise.resolve();
      if (!assertSafe) { pin.finished = completion; return completion; }
      pin.finished = Promise.resolve(completion).then(() => {
        if (assertSafe() !== true || state.uncertain) throw uncertainError(state.failure);
        pin.finalizing = false;
      }).catch(error => {
        // A close that already began cannot be undone. Retain references and reject success; never rebind/reclose.
        pin.retained = true; retainState(state,error); pin.finalizing = false; throw error;
      });
      return pin.finished;
    }
    keeperStates.set(keeper,pin); return keeper;
  }
  function isSourceKeeper(value, lease, base) {
    const pin = keeperStates.get(value);
    return !!pin && pin.lease === lease && pin.base === rootKey(base) && !pin.released && !pin.retained && owns(lease,base);
  }
  // 155 §4.3: reopening right after closing. The server that was closed keeps its folder a moment longer: it winds down, or
  // Windows has reported it gone before it closed its handles. That is not a second instance, and a start may wait for it.
  // The OS lock still decides; this only says how long asking again makes sense, in ms. A holder that says `holds` is refused
  // at once, whatever it is: a start that waits for the maintenance worker would take the folder from its successor.
  // No word at all: a version from before 3.2, one that is blocked in its last cleanup, or a process that is just ending.
  // Then the record of the last server helps. It stays on the disk after a normal end, so "that process is gone" alone
  // proves little and is worth a few seconds only, from the first time it is seen: Windows needs less to close the handles.
  // An open port alone says nothing: a blocked server still accepts connections and never answers.
  const LEAVING_MS = 30_000, HANDLES_MS = 3000;
  function word(endpoint) {
    return new Promise(resolve => {
      const socket = netModule.connect(endpoint); let said = '';
      const done = value => { leaseClock.clearTimeout(limit); socket.destroy(); resolve(value); };
      const limit = leaseClock.setTimeout(done, 1000, '');
      socket.on('data', part => { said = (said + part).slice(0, 16); });
      // A socket file that nobody listens on was left by a crash. It does not go away by waiting.
      socket.once('error', error => done(endpoint.endsWith('.sock') && error.code === 'ECONNREFUSED' ? 'holds' : ''));
      socket.once('close', () => done(said));
    });
  }
  function answers(port, host) {
    return new Promise(resolve => {
      const target = ['', '0.0.0.0', '::'].includes(host) ? '127.0.0.1' : host, socket = netModule.connect({ port, host: target });
      const done = value => { socket.destroy(); resolve(value); };
      const limit = leaseClock.setTimeout(done, 1000, false); limit.unref?.();
      socket.once('connect', () => socket.write('GET /health HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nConnection: close\r\n\r\n'));
      socket.once('data', () => done(true)); socket.once('error', () => done(false)); socket.once('close', () => done(false));
    });
  }
  async function leaving({ root, endpoint }) {
    const said = await word(endpoint);
    if (said) return said === 'closing' ? LEAVING_MS : 0;
    let record; try { record = JSON.parse(await fsModule.promises.readFile(pathModule.join(root, 'runtime.json'), 'utf8')); } catch { return 0; }
    if (!Number.isInteger(record?.pid) || record.pid <= 0 || record.pid === process.pid) return 0;
    try { process.kill(record.pid, 0); } catch (error) { return error.code === 'ESRCH' ? HANDLES_MS : 0; }
    if (!Number.isInteger(record.port) || record.port <= 0 || record.port > 65535) return 0;
    return await answers(record.port, typeof record.host === 'string' ? record.host : '') ? 0 : LEAVING_MS;
  }
  // The very beginning of a start (14 serveWithWorkDataBootRecovery), and only that: the one that closes may still move the
  // data. Whatever is wrong with the folder is found, and said, when the start takes the lock itself.
  // Windows closes the handles of an ended process one after the other. A short pause after a wait lets the others follow:
  // the start may need a second folder of the same Ruyi.
  async function waitForClosing(roots) {
    let waited = false;
    try { await (await acquire(roots, { leavingMs: LEAVING_MS, onWait: () => { waited = true; } })).release(); } catch { return; }
    if (waited) await new Promise(resolve => { leaseClock.setTimeout(resolve, 500); });
  }
  async function acquire(roots, options = {}) {
    const since = Date.now(), until = since + (options.leavingMs || 0); let told = false, gone = 0;
    const over = async held => {
      const patience = await leaving(held);
      gone = patience === HANDLES_MS ? gone || Date.now() : 0;
      return Date.now() - (gone || since) >= patience;
    };
    for (;;) {
      try { return await acquireOnce(roots, options); }
      catch (error) {
        if (!error?.held || error.ownershipRetained === true || Date.now() >= until || await over(error.held)) throw error;
        if (!told) { told = true; options.onWait?.(); console.log('[start] the previous Ruyi is still closing; waiting for it'); }
      }
      await new Promise(resolve => { leaseClock.setTimeout(resolve, 150); });
    }
  }
  async function acquireOnce(roots, { preserveRuntime = false } = {}) {
    const canonical = [...new Set(await Promise.all(roots.map(canonicalRoot)))].sort();
    const handles = [], state = {roots:Object.freeze(canonical),handles,pins:new Set(),phase:'acquiring',uncertain:false,
      failureSet:false,failure:undefined,hold:null,releaseRequested:false,releasePromise:null,releaseSettled:false};
    try {
      for (const root of canonical) handles.push(await bind(root,error => retainState(state,error)));
      // Preserve original sorted acquisition and legacy-owner checks before issuing a lease.
      for (const root of canonical) await checkLegacyRuntime(root, preserveRuntime === true);
      if (state.uncertain || !handles.every(handle => handle.held())) throw uncertainError(state.failure);
    } catch (error) {
      if (state.uncertain || error?.helperMayStillRun === true || error?.ownershipRetained === true) {
        retainState(state,error); throw uncertainError(error);
      }
      const cleanup = await Promise.allSettled(handles.map(handle => handle.release()));
      const errors = cleanup.filter(result => result.status === 'rejected').map(result => result.reason);
      if (errors.length || state.uncertain) { const failure = new AggregateError([error,...errors],'Ownership acquisition cleanup failed.',{cause:error}); state.acquisitionFailure = failure; retainState(state,failure); throw uncertainError(failure); }
      throw error;
    }
    state.phase = 'held';
    const lease = Object.freeze({roots:state.roots,portable:handles.some(handle => handle.endpoint.endsWith('.sock')),
      release: () => requestRelease(state)});
    leaseStates.set(lease,state); return lease;
  }
  return Object.freeze({ acquire, waitForClosing, announceClosing, canonicalRoot, endpointFor, isLease, owns, createSourceKeeper, isSourceKeeper, windowsProcessStart, Hooks });
})(require('net'), require('fs'), require('path'), require('os'), require('crypto'));
