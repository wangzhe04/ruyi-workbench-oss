// Kimi Code integration. Turns use the official ACP JSON-RPC/NDJSON protocol; the local Server API remains
// operation-scoped for native compaction, and the documented wire transcript supplements ACP's usage update
// with exact compaction/failure state. A separate ACP process is kept for the whole Ruyi turn so reverse RPC
// (permissions/questions) and queued follow-up steering share one live native Kimi session.
const kimiBridgeState = { child: null, port: 0, token: '', starting: null, signalHooked: false, modelWindows: new Map(), modelsAt: 0, modelsTriedAt: 0 };
const kimiHttpControllers = new Set(), kimiChildCloses = new WeakMap();
let kimiServerClosing = false;
const { fileURLToPath } = require('url');

function kimiCodeHome() {
  return process.env.KIMI_CODE_HOME || path.join(os.homedir(), '.kimi-code');
}

async function freeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && address.port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function kimiHttp(port, token, method, pathname, body) {
  if(kimiServerClosing)throw Error('desktop_lifetime.closing');
  const controller=new AbortController();kimiHttpControllers.add(controller);
  try {
  const headers = { authorization: `Bearer ${token}` };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal:controller.signal,
  });
  const raw = await response.text();
  const payload = raw ? safeJsonParse(raw) : null;
  if (!response.ok) {
    const detail = payload && (payload.msg || payload.message || payload.detail);
    throw new Error(`Kimi Server HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  if (payload && Number(payload.code) !== 0) throw new Error(payload.msg || payload.message || `Kimi Server code ${payload.code}`);
  return payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
  }finally{kimiHttpControllers.delete(controller);}
}

async function ensureKimiServer(config) {
  if(kimiServerClosing)throw Error('desktop_lifetime.closing');
  if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
  if (kimiBridgeState.port && kimiBridgeState.token) {
    try {
      await kimiHttp(kimiBridgeState.port, kimiBridgeState.token, 'GET', '/api/v1/sessions');
      return kimiBridgeState;
    } catch { /* restart below */ }
  }
  if (kimiBridgeState.starting) return kimiBridgeState.starting;
  kimiBridgeState.starting = (async () => {
    const tokenFile = path.join(kimiCodeHome(), 'server.token');
    let token = '';
    try { token = String(await fsp.readFile(tokenFile, 'utf8')).trim(); } catch { /* login/server may create it */ }
    const driver = selectedAgentCli({ ...config, agentCliType: 'kimi' });
    if (!driver.path || !(await agentCliLauncherUsable(driver.path))) throw new Error('未检测到 Kimi Code CLI');   // 异步 + 记忆,超时不算缺失(见 01 agentCliLauncherUsable)
    const port = await freeLoopbackPort();
    const cwd = normalizeCwd(config.defaultWorkspace, os.homedir());
    const launch = prepareAgentCliSpawn('kimi', driver.path, ['web', '--port', String(port), '--no-open', '--log-level', 'warn'], { cwd });
    if(kimiServerClosing)throw Error('desktop_lifetime.closing');
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
    const child = cp.spawn(launch.command, launch.args, {
      cwd, env: process.env,
      windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'], ...launchOptions(launch),
    });
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.trackChild)WorkDataMaintenanceHooks.trackChild(child);
    kimiChildCloses.set(child,new Promise((resolve,reject)=>{
      child.once('close',resolve);child.once('error',error=>{if(!child.pid)resolve();else reject(error);});
    }));
    void kimiChildCloses.get(child).catch(()=>{});
    child.on('error', () => {});
    kimiBridgeState.child = child;
    kimiBridgeState.port = port;
    if (!kimiBridgeState.signalHooked) {
      kimiBridgeState.signalHooked = true;
      // startServer owns the actual process.exit signal handlers. This listener only closes the direct
      // Node child first; spawning taskkill from process 'exit' is unsafe in libuv's closing phase.
      const closeOnSignal = () => { try { if (kimiBridgeState.child) kimiBridgeState.child.kill(); } catch { /* ignore */ } };
      process.once('SIGINT', closeOnSignal);
      process.once('SIGTERM', closeOnSignal);
    }
    let lastError = null;
    for (let i = 0; i < 80; i++) {
      if(kimiServerClosing)break;
      if (!token) { try { token = String(await fsp.readFile(tokenFile, 'utf8')).trim(); } catch { /* retry */ } }
      if (token) {
        try {
          await kimiHttp(port, token, 'GET', '/api/v1/sessions');
          kimiBridgeState.token = token;
          return kimiBridgeState;
        } catch (error) { lastError = error; }
      }
      if (child.exitCode != null) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    try { if (child.pid) killChildTree(child.pid); } catch { /* ignore */ }
    kimiBridgeState.child = null; kimiBridgeState.port = 0; kimiBridgeState.token = '';
    throw lastError || new Error('Kimi Server 启动超时；请先运行 kimi login');
  })();
  try { return await kimiBridgeState.starting; } finally { kimiBridgeState.starting = null; }
}

async function stopKimiServer({ shutdown = false } = {}) {
  if(shutdown){
    kimiServerClosing=true;
    for(const controller of kimiHttpControllers)controller.abort();
    if(kimiBridgeState.starting)await kimiBridgeState.starting.catch(()=>{});
  }
  const child = kimiBridgeState.child;
  if (!child) return;
  const close=kimiChildCloses.get(child);if(!close)throw Error('desktop_lifetime.kimi_close_unobserved');
  let deadline;
  try{
    // Keep the launcher alive until the existing creation-time-aware tree owner
    // captures it. Killing a .cmd wrapper first can orphan the actual server.
    if(child.exitCode===null&&child.signalCode===null&&child.pid)killChildTree(child.pid);
    await Promise.race([close,new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('desktop_lifetime.kimi_close_timeout')),10000);})]);
    if(kimiBridgeState.child===child){kimiBridgeState.child=null;kimiBridgeState.port=0;kimiBridgeState.token='';}
  }finally{clearTimeout(deadline);}
}

async function kimiApi(config, method, pathname, body) {
  const bridge = await ensureKimiServer(config);
  if (method === 'POST' && pathname.endsWith(':compact') && typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertSupported(await readConfig(), 'cli');
  return kimiHttp(bridge.port, bridge.token, method, pathname, body);
}

async function syncKimiTurnPreferences(config) {
  const effort = String(config && config.claudeThinkingEffort || '');
  if (!['low', 'high', 'max'].includes(effort)) return false;
  try {
    await kimiApi(config, 'POST', '/api/v1/config', { thinking: { enabled: true, effort } });
    return true;
  } finally { await stopKimiServer(); }
}

function normalizeKimiStatus(data) {
  const contextTokens = Number(data && data.context_tokens) || 0;
  const contextWindow = Number(data && data.max_context_tokens) || 0;
  return {
    busy: Boolean(data && data.busy),
    model: String(data && data.model || ''),
    thinkingLevel: String(data && data.thinking_level || ''),
    permission: String(data && data.permission || ''),
    planMode: Boolean(data && data.plan_mode),
    contextTokens,
    contextWindow,
    contextUsage: Number(data && data.context_usage) || (contextWindow > 0 ? contextTokens / contextWindow : 0),
  };
}

async function readKimiWireRuntime(nativeSessionId) {
  const file = kimiWireFile(nativeSessionId);
  if (!file) return null;
  let handle;
  try {
    handle = await fsp.open(file, 'r');
    const stat = await handle.stat();
    const length = Math.min(stat.size, 1024 * 1024);
    const offset = stat.size - length;
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, offset);
    const lines = buffer.toString('utf8').split(/\r?\n/);
    if (offset > 0) lines.shift(); // first tail fragment is not a complete JSON row
    let tokens = 0;
    let busy = false;
    let compactionBegins = 0;
    let compactionCompletes = 0;
    for (const line of lines) {
      const row = safeJsonParse(line);
      if (!row) continue;
      if (row.type === 'turn.prompt') busy = true;
      else if (row.type === 'full_compaction.begin') { busy = true; compactionBegins++; }
      else if (row.type === 'turn.ended') busy = false;
      else if (row.type === 'full_compaction.complete') { busy = false; compactionCompletes++; }
      else if (row.type === 'full_compaction.cancel' || row.type === 'full_compaction.cancelled') { busy = false; compactionCompletes++; }
      if ((row.type === 'token_counting.measured' || row.type === 'token_counting.rebased') && Number(row.tokens) > 0) tokens = Number(row.tokens);
      else if (row.type === 'context.apply_compaction' && Number(row.tokensAfter) > 0) tokens = Number(row.tokensAfter);
    }
    return tokens > 0 ? { tokens, busy, file, size: stat.size, compactionBegins, compactionCompletes } : null;
  } catch { return null; } finally { if (handle) await handle.close().catch(() => {}); }
}

async function kimiContextWindow(config, model) {
  const id = String(model || config && config.model || '').trim();
  const lower = id.toLowerCase();
  if (/k3-256k|kimi-for-coding/.test(lower)) return 262144;
  if (/(^|[\/-])k3$/.test(lower)) return 1048576;   // 含 'kimi-k3'：k3 的 256K 变体已在上一行拦走
  // 3.0 预览收口:修前条件是「超过 60 s 或当前 id 不在表里」—— 默认模型 id 是 ''、清单外的别名也永远不在表里,
  // 于是每次 /api/status 都真起一趟 `kimi provider list --json`(实测 ~950 ms;探测失败也不记时间,照样每次起)。
  // 现在按「上次尝试」节流:60 s 内全量不再探;当前 id 不在表里时最多 10 s 探一次。先记尝试时间再 await,并发请求不叠发。
  const sinceTry = Date.now() - kimiBridgeState.modelsTriedAt;
  if (sinceTry > 60000 || (!kimiBridgeState.modelWindows.has(id) && sinceTry > 10000)) {
    kimiBridgeState.modelsTriedAt = Date.now();
    try {
      const discovered = await discoverKimiModels(config);
      if (discovered && Array.isArray(discovered.models)) {
        for (const item of discovered.models) if (item && item.id && Number(item.contextLength) > 0) kimiBridgeState.modelWindows.set(item.id, Number(item.contextLength));
        kimiBridgeState.modelsAt = Date.now();
      }
    } catch { /* use conservative fallback */ }
  }
  return kimiBridgeState.modelWindows.get(id) || 262144;
}

async function kimiSessionStatus(config, nativeSessionId, modelHint) {
  if (!nativeSessionId) return { ok: false, error: 'Kimi 原生会话尚未建立' };
  const wire = await readKimiWireRuntime(nativeSessionId);
  if (wire) {
    const model = String(modelHint || config && config.model || '');
    const contextWindow = await kimiContextWindow(config, model);
    return {
      ok: true, busy: wire.busy, model, thinkingLevel: String(config && config.claudeThinkingEffort || ''),
      permission: String(config && config.permissionMode || ''), planMode: config && config.permissionMode === 'plan',
      contextTokens: wire.tokens, contextWindow, contextUsage: contextWindow > 0 ? wire.tokens / contextWindow : 0,
      source: 'kimi-wire',
    };
  }
  try {
    const data = await kimiApi(config, 'GET', `/api/v1/sessions/${encodeURIComponent(nativeSessionId)}/status`);
    return { ok: true, ...normalizeKimiStatus(data) };
  } catch (error) { return { ok: false, error: (error && error.message) || '读取 Kimi 状态失败' }; }
  finally { await stopKimiServer(); }
}

function kimiUsageFromStatus(status) {
  return {
    usage: {},
    contextTokens: Number(status && status.contextTokens) || 0,
    contextWindow: Number(status && status.contextWindow) || 0,
    model: String(status && status.model || ''),
    contextEngine: 'agent',
    contextAgentCliType: 'kimi',
    contextModel: String(status && status.model || ''),
    source: 'kimi-native',
  };
}

function applyKimiStatusToSession(session, status) {
  if (!session || !status || !status.ok) return null;
  const usage = kimiUsageFromStatus(status);
  session.kimiContextStatus = { ...status, updatedAt: nowIso() };
  const messages = Array.isArray(session.messages) ? session.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i] && messages[i].role === 'assistant') { messages[i].usage = usage; break; }
  }
  return usage;
}

// 会话上「Kimi 上下文状态」的指纹(kimiContextStatus 去掉每次都变的 updatedAt + 最后一条 assistant 的 usage):
// /api/kimi/status 只在指纹变了才落盘(见 13-http-router)。
function kimiStatusFingerprint(session) {
  const st = session && session.kimiContextStatus;
  const { updatedAt: _ts, ...rest } = (st && typeof st === 'object') ? st : {};
  const messages = Array.isArray(session && session.messages) ? session.messages : [];
  let usage = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i] && messages[i].role === 'assistant') { usage = messages[i].usage || null; break; }
  }
  return JSON.stringify([st ? rest : null, usage]);
}

async function syncKimiSessionUsage(session, config, onEvent) {
  const status = await kimiSessionStatus(config, session && session.claudeSessionId, session && session.claudeSessionModel);
  if (!status.ok) return null;
  const usage = applyKimiStatusToSession(session, status);
  if (usage && onEvent) onEvent({ type: 'usage', ...usage });
  return usage;
}

async function compactKimiNative(config, nativeSessionId, instruction, onEvent) {
  if (typeof PrivacyGateway !== 'undefined') { PrivacyGateway.assertSupported(config, 'cli'); PrivacyGateway.assertSupported(await readConfig(), 'cli'); }
  const before = await kimiSessionStatus(config, nativeSessionId);
  if (!before.ok) return before;
  const beforeWire = await readKimiWireRuntime(nativeSessionId);
  if (onEvent) onEvent({ type: 'compact', mode: 'kimi-native', phase: 'started', trigger: 'manual', beforeTokens: before.contextTokens, contextWindow: before.contextWindow });
  try {
    // A long-lived Kimi Web process caches the session snapshot it loaded. Always start this operation
    // from a fresh process so compaction includes turns appended by Ruyi's separate CLI child.
    await stopKimiServer();
    if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertSupported(await readConfig(), 'cli');
    await kimiApi(config, 'POST', `/api/v1/sessions/${encodeURIComponent(nativeSessionId)}:compact`, instruction ? { instruction } : {});
  } catch (error) {
    const message = (error && error.message) || 'Kimi 压缩请求失败';
    if (onEvent) onEvent({ type: 'compact', mode: 'kimi-native', phase: 'failed', error: message });
    await stopKimiServer();
    return { ok: false, error: message };
  }
  let after = before;
  let sawBusy = false;
  let operationDone = false;
  for (let i = 0; i < 360; i++) {
    await new Promise(resolve => setTimeout(resolve, 500));
    after = await kimiSessionStatus(config, nativeSessionId);
    if (!after.ok) continue;
    if (after.busy) sawBusy = true;
    const wireNow = await readKimiWireRuntime(nativeSessionId);
    const completedAfterStart = Boolean(wireNow && beforeWire && wireNow.compactionCompletes > beforeWire.compactionCompletes);
    const tokensChanged = after.contextTokens > 0 && after.contextTokens !== before.contextTokens;
    if (!after.busy && (sawBusy || completedAfterStart || tokensChanged)) { operationDone = true; break; }
    if (onEvent && i > 0 && i % 10 === 0) onEvent({ type: 'compact', mode: 'kimi-native', phase: 'running', elapsedMs: (i + 1) * 500, beforeTokens: before.contextTokens });
  }
  if (!operationDone || !after.ok || after.busy) { await stopKimiServer(); return { ok: false, error: 'Kimi 压缩等待超时' }; }
  if (onEvent) onEvent({ type: 'compact', mode: 'kimi-native', phase: 'completed', beforeTokens: before.contextTokens, afterTokens: after.contextTokens, contextWindow: after.contextWindow });
  await stopKimiServer();
  return { ok: true, mode: 'kimi-native', beforeTokens: before.contextTokens, afterTokens: after.contextTokens, contextWindow: after.contextWindow, status: after };
}

async function runKimiCompact(sessionId, configOverride, trigger = 'manual', onEvent) {
  const config = configOverride || await readConfig();
  let session;
  try { session = await loadSession(String(sessionId || '')); } catch { return { ok: false, error: 'session not found' }; }
  if (!session) return { ok: false, error: 'session not found' };
  if (config.compactProviderId) return runAgentExternalCompact(session.id, config, trigger);
  if (!session.claudeSessionId) return { ok: false, error: 'Kimi 原生会话尚未建立，暂无可压缩上下文' };
  const nativeId = session.claudeSessionId;
  const result = await compactKimiNative(config, nativeId, '', onEvent);
  if (!result.ok) return result;
  // 128b:压缩发生在 Kimi 那边的原生会话里(不管本地撤没撤回,它都已经发生了),这里落的只是本地的记录 ——
  // 走 mutateSession 重放到新读的副本上,不被闸静默丢掉;新副本若已不再指向同一个原生会话(期间被重置),这条记录就不适用。
  let written;
  try {
    written = await mutateSession(session.id, fresh => {
      if (fresh.claudeSessionId !== nativeId) return { abort: 'native_session_changed' };
      applyKimiStatusToSession(fresh, result.status);
      upsertCompactMarker(fresh, {
        kind: 'kimi', label: `Kimi ${trigger === 'auto' ? '自动' : '手动'}压缩`, approx: false, accuracy: '原生会话实测',
        beforeTokens: result.beforeTokens, afterTokens: result.afterTokens,
      });
      fresh.autoCompactWatermark = result.afterTokens; // 压后实测值作为滞回水位(provider 引擎同款口径)
      return undefined;
    }, { writer: 'kimi_compact' });
  } catch (error) {
    if (error && error.code === 'session.rewound_during_write') return { ok: false, error: error.code };
    throw error;
  }
  if (!written.session) return { ok: false, error: 'session not found' };
  logEvent({ kind: 'kimi_compact', trigger, sessionId: session.id, nativeSessionId: session.claudeSessionId, beforeTokens: result.beforeTokens, afterTokens: result.afterTokens });
  return result;
}

async function replaceSessionObject(target, fresh) {
  if (!target || !fresh) return;
  for (const key of Object.keys(target)) if (!Object.prototype.hasOwnProperty.call(fresh, key)) delete target[key];
  Object.assign(target, fresh);
}

// hunt2-engines#7:Agent CLI 回合前自动压缩的滞回与失败退避。修前每个回合都会重判、重试:Kimi 原生压缩坏了时
// 每回合开头都要白等最多 3 分钟(compactKimiNative 的轮询上限),外部摘要模型坏了时每回合都再烧一次摘要调用。
//   ① 成功后:runKimiCompact / runAgentExternalCompact 已把压后实测写进 session.autoCompactWatermark,这里照 10
//      runAutoCompaction 的口径把触发线抬到 max(阈值线, 水位 + max(2K, 2% 窗口)) —— 两路引擎同一种滞回。
//   ② 失败后:只在内存里记「哪条会话、在多少 token 时、何时失败」(不进会话头:它是运行时退避,重启即清零合理);
//      冷却期内且上下文没有再涨过一个重武装余量,就不再尝试。
const AGENT_AUTO_COMPACT_FAIL_COOLDOWN_MS = 10 * 60 * 1000;
const agentAutoCompactFailures = new Map();   // sessionId -> { at, tokens }
function agentAutoCompactTrigger(session, threshold, limit) {
  const base = threshold * limit;
  const rearmMargin = Math.max(2000, Math.round(limit * 0.02));
  const wm = Number(session && session.autoCompactWatermark);
  return { trigger: Number.isFinite(wm) && wm > 0 ? Math.max(base, wm + rearmMargin) : base, rearmMargin };
}
function agentAutoCompactBackingOff(sessionId, used, rearmMargin) {
  const failed = agentAutoCompactFailures.get(String(sessionId || ''));
  if (!failed) return false;
  if (Date.now() - failed.at >= AGENT_AUTO_COMPACT_FAIL_COOLDOWN_MS || used >= failed.tokens + rearmMargin) {
    agentAutoCompactFailures.delete(String(sessionId || ''));
    return false;
  }
  return true;
}
function noteAgentAutoCompactFailure(sessionId, used) {
  agentAutoCompactFailures.set(String(sessionId || ''), { at: Date.now(), tokens: Number(used) || 0 });
  while (agentAutoCompactFailures.size > 500) agentAutoCompactFailures.delete(agentAutoCompactFailures.keys().next().value);
}

// Called before an Agent CLI turn. A CLI with a native status surface (adapter.contextStatus; Kimi) uses its
// authoritative status; Claude can opt into an external model and uses the latest measured CLI usage. The
// default Claude path remains Claude's own auto-compact.
// 架构还债批 4:第三个参数由 CLI 类型名改成该 CLI 的适配器(05 runClaudeTurn 传入;05b 不反向引用 05 的符号)。
async function maybeAutoCompactAgentSession(session, config, cliAdapter, onEvent) {
  const nativeStatus = cliAdapter.contextStatus;
  const nativeCompact = cliAdapter.nativeCompact;
  try {
    const threshold = Number(config.autoCompactThreshold) || 0.85;
    if (config.compactProviderId) {
      let used = lastSessionContextTokens(session);
      const contextMeta = await agentConversationContextMeta({ ...config, agentCliType: cliAdapter.id }, session);
      let limit = contextMeta.contextWindow;
      if (nativeStatus && session.claudeSessionId) {
        const status = await nativeStatus.read(config, session);
        if (status.ok) {
          used = status.contextTokens;
          if (contextMeta.contextWindowSource !== 'manual' && status.contextWindow > 0) limit = status.contextWindow;
          nativeStatus.apply(session, status);
        }
      }
      const armed = limit > 0 ? agentAutoCompactTrigger(session, threshold, limit) : null;
      if (used > 0 && armed && used >= armed.trigger && !agentAutoCompactBackingOff(session.id, used, armed.rearmMargin)) {
        onEvent({ type: 'compact', mode: 'external-summary', phase: 'started', trigger: 'auto', beforeTokens: used, contextWindow: limit });
        const result = await runAgentExternalCompact(session.id, config, 'auto');
        if (!result.ok) {
          noteAgentAutoCompactFailure(session.id, used);
          onEvent({ type: 'compact', mode: 'external-summary', phase: 'failed', error: result.error });
          return false;
        }
        agentAutoCompactFailures.delete(String(session.id));
        const fresh = await loadSession(session.id);
        await replaceSessionObject(session, fresh);
        onEvent({ type: 'compact', mode: 'external-summary', phase: 'completed', trigger: 'auto', beforeTokens: result.beforeTokens, afterTokens: result.afterTokens });
        return true;
      }
      return false;
    }
    if (!nativeStatus || !nativeCompact || !session.claudeSessionId) return false;
    const status = await nativeStatus.read(config, session);
    if (!status.ok) return false;
    nativeStatus.apply(session, status);
    onEvent({ type: 'usage', ...nativeStatus.usage(status) });
    const armed = status.contextWindow > 0 ? agentAutoCompactTrigger(session, threshold, status.contextWindow) : null;
    if (armed && status.contextTokens >= armed.trigger && !agentAutoCompactBackingOff(session.id, status.contextTokens, armed.rearmMargin)) {
      const result = await nativeCompact.run(session.id, config, 'auto', onEvent);
      if (!result.ok) {
        noteAgentAutoCompactFailure(session.id, status.contextTokens);
        onEvent({ type: 'compact', mode: nativeCompact.mode, phase: 'failed', error: result.error });
        return false;
      }
      agentAutoCompactFailures.delete(String(session.id));
      const fresh = await loadSession(session.id);
      await replaceSessionObject(session, fresh);
      return true;
    }
    return false;
  } catch (error) {
    try { onEvent({ type: 'compact', mode: nativeCompact ? nativeCompact.mode : 'external-summary', phase: 'failed', error: (error && error.message) || String(error) }); } catch { /* ignore */ }
    return false;
  }
}

function kimiWireSessionDir(nativeSessionId) {
  try {
    const indexFile = path.join(kimiCodeHome(), 'session_index.jsonl');
    const lines = fs.readFileSync(indexFile, 'utf8').split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const row = safeJsonParse(lines[i]);
      if (row && row.sessionId === nativeSessionId && row.sessionDir) return String(row.sessionDir);
    }
  } catch { /* absent native index */ }
  return '';
}

// Kimi's native plan mode stores one markdown file below either the active ACP session's
// agents/<agent>/plans directory or (for older runtimes) the workspace's plan directory.
// These files are protocol state, not arbitrary out-of-workspace file access: EnterPlanMode
// deliberately reads the file before it has been created, and Kimi expects that first read
// to behave like an empty document. Keep the exception constrained to one direct .md child
// of those exact directories so normal ACP filesystem requests still use the shared guard.
function isKimiAcpPlanFilePath(rawPath, context) {
  if (!rawPath || !path.isAbsolute(rawPath)) return false;
  const absPath = path.resolve(String(rawPath));
  const filename = path.basename(absPath);
  if (!filename || filename.startsWith('.') || filename.length > 200 || !/\.md$/i.test(filename)) return false;
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(filename)) return false;

  const nativeSessionId = String(context && context.reg && context.reg.nativeSessionId || '');
  const nativeDirRaw = nativeSessionId ? kimiWireSessionDir(nativeSessionId) : '';
  if (nativeDirRaw && path.isAbsolute(nativeDirRaw)) {
    const nativeDir = path.resolve(nativeDirRaw);
    const kimiHome = path.resolve(kimiCodeHome());
    const agentsRoot = path.join(nativeDir, 'agents');
    const relative = path.relative(agentsRoot, absPath);
    const parts = relative.split(path.sep);
    if (pathWithinRoot(nativeDir, kimiHome) && pathWithinRoot(absPath, agentsRoot)
      && parts.length === 3 && /^[A-Za-z0-9_-]{1,128}$/.test(parts[0])
      && parts[1].toLowerCase() === 'plans') return true;
  }

  // Legacy runtimes do not expose the session tree. Keep this compatibility path tied to the exact
  // current file named by the ACP plan update; an arbitrary cwd/plan/*.md must stay on the normal guard.
  const known = context && context.reg && context.reg.kimiAcpPlanFile;
  if (!known || !kimiAcpSamePath(known, absPath)) return false;
  const cwdRaw = context && context.session && context.session.cwd;
  if (!cwdRaw) return false;
  const legacyPlanDir = path.join(path.resolve(cwdRaw), 'plan');
  const relative = path.relative(legacyPlanDir, absPath);
  return pathWithinRoot(absPath, legacyPlanDir) && relative !== '' && !relative.includes(path.sep);
}

function kimiAcpSamePath(left, right) {
  const a = path.resolve(String(left || ''));
  const b = path.resolve(String(right || ''));
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

// The synchronous shape check above is kept for the offline contract test and for early rejection. The
// actual ACP exception must go through this async canonical check before it bypasses guardFileToolPath:
// resolve the nearest existing ancestor so a missing plan file can still be created, but a symlink/junction
// in either the session tree or its parent cannot redirect the write outside KIMI_CODE_HOME/session state.
async function resolveKimiAcpPlanFilePath(rawPath, context) {
  if (!isKimiAcpPlanFilePath(rawPath, context)) return '';
  const absPath = path.resolve(String(rawPath));
  const realPath = await realpathForContainment(absPath);
  const nativeSessionId = String(context && context.reg && context.reg.nativeSessionId || '');
  const nativeDirRaw = nativeSessionId ? kimiWireSessionDir(nativeSessionId) : '';
  if (nativeDirRaw && path.isAbsolute(nativeDirRaw)) {
    const nativeDir = await realpathForContainment(nativeDirRaw);
    const home = await realpathForContainment(kimiCodeHome());
    // Resolve the root from its lexical session path, then prove both containment edges. In particular,
    // do not treat a realpath'd agents directory as trusted merely because it contains the plan file:
    // agents itself may be a junction to an external tree.
    const agentsRoot = await realpathForContainment(path.join(path.resolve(nativeDirRaw), 'agents'));
    const expectedAgentsRoot = path.join(nativeDir, 'agents');
    const relative = path.relative(agentsRoot, realPath);
    const parts = relative ? relative.split(path.sep) : [];
    if (pathWithinRoot(nativeDir, home) && pathWithinRoot(agentsRoot, nativeDir)
      && kimiAcpSamePath(agentsRoot, expectedAgentsRoot) && pathWithinRoot(realPath, agentsRoot)
      && parts.length === 3 && /^[A-Za-z0-9_-]{1,128}$/.test(parts[0])
      && parts[1].toLowerCase() === 'plans') return realPath;
  }

  // Legacy cwd/plan is only an exception after the ACP plan update identified the exact current file.
  // Unknown legacy .md paths deliberately fall back to the ordinary read/write guard.
  const known = context && context.reg && context.reg.kimiAcpPlanFile;
  if (!known || !kimiAcpSamePath(known, absPath)) return '';
  const cwdRaw = context && context.session && context.session.cwd;
  if (!cwdRaw) return '';
  const cwd = await realpathForContainment(cwdRaw);
  const legacyRoot = await realpathForContainment(path.join(path.resolve(cwdRaw), 'plan'));
  const expectedLegacyRoot = path.join(cwd, 'plan');
  const relative = path.relative(legacyRoot, realPath);
  return pathWithinRoot(legacyRoot, cwd) && kimiAcpSamePath(legacyRoot, expectedLegacyRoot)
    && pathWithinRoot(realPath, legacyRoot) && relative && !relative.includes(path.sep) ? realPath : '';
}

function kimiWireFile(nativeSessionId) {
  const dir = kimiWireSessionDir(nativeSessionId);
  return dir ? path.join(dir, 'agents', 'main', 'wire.jsonl') : '';
}

function parseKimiWireCompaction(row, contextWindow) {
  if (!row || typeof row !== 'object') return null;
  if (row.type === 'full_compaction.begin') return { type: 'compact', mode: 'kimi-native', phase: 'started', trigger: row.source || 'auto' };
  if (row.type === 'context.apply_compaction') return { type: 'compact', mode: 'kimi-native', phase: 'applied', beforeTokens: Number(row.tokensBefore) || 0, afterTokens: Number(row.tokensAfter) || 0, compactedCount: Number(row.compactedCount) || 0 };
  if (row.type === 'token_counting.rebased') return { type: 'usage', usage: {}, contextTokens: Number(row.tokens) || 0, contextWindow: Number(contextWindow) || undefined, source: 'kimi-wire' };
  if (row.type === 'full_compaction.complete') return { type: 'compact', mode: 'kimi-native', phase: 'completed' };
  if (row.type === 'full_compaction.cancel' || row.type === 'full_compaction.cancelled') return { type: 'compact', mode: 'kimi-native', phase: 'failed', error: row.reason || 'Kimi 压缩已取消' };
  return null;
}

function kimiWireLoopEvent(row) {
  if (!row || typeof row !== 'object') return null;
  if (row.type === 'context.append_loop_event' && row.event && typeof row.event === 'object') return row.event;
  return row;
}

function kimiWireSubagentId(nativeId) {
  return `kimi:${String(nativeId || '').trim()}`;
}

function ensureKimiWireSubagent(state, nativeId, patch = {}) {
  const key = String(nativeId || '').trim();
  if (!key) return { agent: null, created: false };
  if (!state.subagents) state.subagents = new Map();
  let agent = state.subagents.get(key);
  const created = !agent;
  if (!agent) {
    agent = {
      id: kimiWireSubagentId(key), nativeId: key, name: '', description: '', parentToolCallId: '', parentAgentId: '',
      runInBackground: false, model: '', thinkingEffort: '', startedAt: Date.now(), running: true, settled: false, lastProgressAt: 0,
    };
    state.subagents.set(key, agent);
  }
  for (const [name, value] of Object.entries(patch)) {
    if (value !== undefined && value !== null && value !== '') agent[name] = value;
  }
  return { agent, created };
}

function kimiWireSubagentStart(agent) {
  return {
    type: 'subagent', id: agent.id, state: 'start', task: agent.description || agent.name || `Kimi 子代理 ${agent.nativeId}`,
    roleId: agent.name || 'subagent', roleLabel: agent.name || 'Kimi 子代理', model: agent.model || undefined,
    thinkingEffort: agent.thinkingEffort || undefined, engine: 'kimi', native: true, agentId: agent.nativeId,
    parentToolCallId: agent.parentToolCallId || undefined, parentAgentId: agent.parentAgentId || undefined,
  };
}

// ACP's session/update schema deliberately has no subagent variants. Kimi does persist those native events
// in every agent's wire.jsonl, including the child tool lifecycle. Translate that authoritative local stream
// into Ruyi's existing subagent/card event contract rather than inventing a parallel UI protocol.
function parseKimiWireAgentEvents(row, wireAgentId, state = {}) {
  const event = kimiWireLoopEvent(row);
  if (!event || typeof event !== 'object') return [];
  const out = [];
  const type = String(event.type || '');
  const startIfNeeded = (agent, created) => { if (agent && created) out.push(kimiWireSubagentStart(agent)); };
  if (type === 'subagent.spawned') {
    const { agent, created } = ensureKimiWireSubagent(state, event.subagentId, {
      name: String(event.subagentName || ''), description: String(event.description || ''),
      parentToolCallId: String(event.parentToolCallId || ''), parentAgentId: String(event.parentAgentId || ''),
      runInBackground: event.runInBackground === true, model: String(event.model || ''), thinkingEffort: String(event.thinkingEffort || ''),
    });
    startIfNeeded(agent, created);
    if (agent && event.runInBackground === true) out.push({ type: 'subagent', id: agent.id, state: 'background', task: agent.description || agent.name, engine: 'kimi', native: true, agentId: agent.nativeId });
    return out;
  }
  if (type === 'subagent.started' || type === 'subagent.suspended' || type === 'subagent.completed' || type === 'subagent.failed') {
    const { agent, created } = ensureKimiWireSubagent(state, event.subagentId);
    if (!agent) return out;
    startIfNeeded(agent, created);
    if (type === 'subagent.started') {
      agent.running = true; agent.lastProgressAt = Date.now();
      out.push({ type: 'subagent_progress', subagentId: agent.id, state: 'running', note: 'Kimi 子代理运行中', noteCode: 'kimiRunning', engine: 'kimi', native: true, agentId: agent.nativeId });
    } else if (type === 'subagent.suspended') {
      agent.running = true;
      out.push({ type: 'subagent_progress', subagentId: agent.id, state: 'waiting', note: `Kimi 子代理已暂停：${String(event.reason || '等待继续')}`, noteCode: event.reason ? 'kimiPaused' : 'kimiPausedWaiting', reason: String(event.reason || ''), engine: 'kimi', native: true, agentId: agent.nativeId });
    } else if (!agent.settled) {
      agent.running = false; agent.settled = true;
      const ok = type === 'subagent.completed';
      const result = ok ? String(event.resultSummary || '') : String(event.error || 'Kimi 子代理执行失败');
      out.push({
        type: 'subagent', id: agent.id, state: 'end', ok, task: agent.description || agent.name || '', result,
        resultChars: result.length, usage: event.usage || undefined, contextTokens: Number(event.contextTokens) || undefined,
        engine: 'kimi', native: true, agentId: agent.nativeId,
      });
    }
    return out;
  }
  // Main-agent tools already arrive through ACP. Child wires are the missing half: nest their native
  // Glob/Grep/Bash/etc. cards under the corresponding subagent without duplicating the parent tool stream.
  const childId = String(wireAgentId || '');
  if (!childId || childId === 'main' || (type !== 'tool.call' && type !== 'tool.result')) return out;
  if (!state.childTools) state.childTools = new Map();
  const { agent, created } = ensureKimiWireSubagent(state, childId);
  if (!agent) return out;
  startIfNeeded(agent, created);
  const nativeToolId = String(event.toolCallId || '');
  if (!nativeToolId) return out;
  const key = `${childId}\u0000${nativeToolId}`;
  let tool = state.childTools.get(key);
  if (type === 'tool.call') {
    const input = event.args && typeof event.args === 'object' ? event.args : {};
    if (!tool) {
      tool = { id: `kimi:${childId}:${nativeToolId}`, name: String(event.name || 'KimiTool'), input, settled: false };
      state.childTools.set(key, tool);
      out.push({ type: 'tool_use', id: tool.id, name: tool.name, input: tool.input, subagentId: agent.id, engine: 'kimi', native: true });
    } else if (tool.name !== event.name || tool.input !== input) {
      tool.name = String(event.name || tool.name); tool.input = input;
      out.push({ type: 'tool_use_update', id: tool.id, name: tool.name, input: tool.input, subagentId: agent.id, engine: 'kimi', native: true });
    }
  } else if (!tool || !tool.settled) {
    if (!tool) {
      tool = { id: `kimi:${childId}:${nativeToolId}`, name: 'KimiTool', input: {}, settled: false };
      state.childTools.set(key, tool);
      out.push({ type: 'tool_use', id: tool.id, name: tool.name, input: tool.input, subagentId: agent.id, engine: 'kimi', native: true });
    }
    tool.settled = true;
    const result = event.result;
    out.push({
      type: 'tool_result', id: tool.id, subagentId: agent.id,
      content: result && typeof result === 'object' && Object.prototype.hasOwnProperty.call(result, 'output') ? result.output : result,
      isError: Boolean(event.isError || (result && result.isError)), engine: 'kimi', native: true,
    });
  }
  return out;
}

function watchKimiWire(nativeSessionId, onEvent, contextWindow, state = {}) {
  const sessionDir = kimiWireSessionDir(nativeSessionId);
  const agentsDir = sessionDir && path.join(sessionDir, 'agents');
  if (!agentsDir || !fs.existsSync(agentsDir)) return () => {};
  const files = new Map();
  const addWireFile = (file, agentId, replay) => {
    if (!file || files.has(file) || !fs.existsSync(file)) return;
    // hunt2-engines#15:每个文件一只 StringDecoder —— 两次轮询之间的读窗口边界不保证落在字符边界上,各窗口单独
    // toString('utf8') 会把被切开的汉字变成 U+FFFD(子代理结论、工具输出里的中文就此乱码)。
    try { files.set(file, { file, agentId, offset: replay ? 0 : fs.statSync(file).size, pending: '', decoder: new StringDecoder('utf8') }); } catch { /* race with child cleanup */ }
  };
  const discover = replayNew => {
    let entries = [];
    try { entries = fs.readdirSync(agentsDir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const file = path.join(agentsDir, entry.name, 'wire.jsonl');
      addWireFile(file, entry.name, replayNew);
    }
  };
  discover(false);
  let reading = false;
  const timer = setInterval(async () => {
    if (reading) return;
    reading = true;
    try {
      discover(true);
      for (const track of files.values()) {
        const size = (await fsp.stat(track.file)).size;
        if (size < track.offset) { track.offset = 0; track.pending = ''; track.decoder = new StringDecoder('utf8'); }
        if (size <= track.offset) continue;
        const handle = await fsp.open(track.file, 'r');
        try {
          const buffer = Buffer.alloc(size - track.offset);
          await handle.read(buffer, 0, buffer.length, track.offset);
          track.offset = size;
          const lines = (track.pending + track.decoder.write(buffer)).split(/\r?\n/);
          track.pending = lines.pop() || '';
          for (const line of lines) {
            const row = safeJsonParse(line);
            if (!row) continue;
            if (track.agentId === 'main') {
              const compact = parseKimiWireCompaction(row, contextWindow);
              if (compact) onEvent(compact);
            }
            for (const event of parseKimiWireAgentEvents(row, track.agentId, state)) onEvent(event);
          }
        } finally { await handle.close(); }
      }
      const now = Date.now();
      for (const agent of state.subagents instanceof Map ? state.subagents.values() : []) {
        if (agent.running && !agent.settled && now - agent.lastProgressAt >= 2000) {
          agent.lastProgressAt = now;
          onEvent({ type: 'subagent_progress', subagentId: agent.id, state: 'running', note: `Kimi 子代理运行中 · ${Math.max(1, Math.round((now - agent.startedAt) / 1000))}s`, noteCode: 'kimiRunningFor', secs: Math.max(1, Math.round((now - agent.startedAt) / 1000)), engine: 'kimi', native: true, agentId: agent.nativeId });
        }
      }
    } catch { /* wire updates are best-effort */ } finally { reading = false; }
  }, 250);
  return () => clearInterval(timer);
}

function kimiAcpContentText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(kimiAcpContentText).filter(Boolean).join('\n');
  if (typeof value !== 'object') return String(value);
  if (typeof value.text === 'string') return value.text;
  if (value.content !== undefined) return kimiAcpContentText(value.content);
  if (value.rawOutput !== undefined) return kimiAcpContentText(value.rawOutput);
  try { return JSON.stringify(value); } catch { return String(value); }
}

function kimiAcpRpcError(payload, method) {
  const detail = payload && payload.error || payload || {};
  const error = new Error(String(detail.message || `Kimi ACP ${method} failed`));
  error.code = detail.code;
  error.data = detail.data;
  error.method = method;
  return error;
}

// hunt2-engines#13:结算【一条】如意侧待决(权限拒绝 / 提问取消 / 计划驳回),走与 04 clearPending* 同一个命令核心
// (runAutomaticInterventionDecision → 同一份 CAS 与收尾顺序)。命令核心失败时不另做兜底:回合收尾那三句 clearPending*
// 一定会把它清掉,最坏只是卡片多挂到回合结束,不会误清同会话里别的待决。
function cancelKimiAcpIntervention(sessionId, interventionId, kind, note) {
  const message = String(note || 'Kimi cancelled the request').slice(0, 500);
  const payload = kind === 'permission' ? { action: 'deny', message }
    : kind === 'question' ? { action: 'answer', normalizedAnswer: { ok: false, answers: [], content: message } }
      : kind === 'plan' ? { action: 'reject', feedback: message } : null;
  if (!payload) return;
  runAutomaticInterventionDecision({
    missionId: sessionId, interventionId, source: `clear_${kind}`, decidedBy: 'clear',
    idempotencyKey: `clear:${interventionId}`, payload,
  }, () => { /* 回合收尾兜底,见上 */ });
}

// ACP uses one JSON-RPC object per line. This small client deliberately keeps reverse requests on the same
// transport: Kimi can pause session/prompt, ask Ruyi for permission/input, then continue after our response.
function createKimiAcpRpc(child, handlers = {}) {
  let nextId = 0;
  let closed = false;
  const pending = new Map();
  const reversePending = new Map();
  // 子进程先关了 stdin/已退出而流还没标 destroyed 时,write 的 EPIPE 是 stdin 上的【异步】'error' 事件,
  // 下面的 destroyed 守卫与调用方的 try/catch 都接不住 —— 没监听者就是 uncaughtException 带走整个服务。
  // 与 05 Claude 引擎、07 工作流、04 MCP 客户端同一处理;子进程退出本身另有 exit/close 收尾。
  if (child && child.stdin) child.stdin.on('error', () => {});
  const write = payload => {
    if (closed || !child.stdin || child.stdin.destroyed || child.stdin.writableEnded) throw new Error('Kimi ACP input channel is closed');
    if (payload.method !== 'session/cancel' && typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertCliAllowed();
    child.stdin.write(JSON.stringify(payload) + '\n', 'utf8');
  };
  // hunt2-engines#3:子进程先死、管道还没被标 destroyed 的那一瞬间写进去,EPIPE 是在 stdin 流上【异步】抛的 'error' ——
  // 没有监听者就成了未捕获异常,整个服务 process.exit(1),所有会话的回合一起断(05/07 的 CLI 子进程早就挂了同款空监听)。
  // 这里吞掉并把通道记成关闭:后续 write 走上面那句同步抛,由各调用点既有的 try/catch 与 close 事件收尾。
  if (child.stdin && typeof child.stdin.on === 'function') child.stdin.on('error', () => { closed = true; });
  const rejectPending = error => {
    for (const [, item] of pending) { clearTimeout(item.timer); item.reject(error); }
    pending.clear();
    for (const [, item] of reversePending) item.controller.abort(error);
    reversePending.clear();
  };
  const dispatch = message => {
    if (!message || typeof message !== 'object') return;
    if (message.id !== undefined && !message.method) {
      const item = pending.get(String(message.id));
      if (!item) return;
      pending.delete(String(message.id));
      clearTimeout(item.timer);
      if (message.error) item.reject(kimiAcpRpcError(message, item.method));
      else item.resolve(message.result);
      return;
    }
    if (message.method && message.id !== undefined) {
      const key = String(message.id);
      const controller = new AbortController();
      reversePending.set(key, { controller, method: message.method });
      Promise.resolve().then(() => handlers.onRequest
        ? handlers.onRequest(message.method, message.params || {}, { requestId: message.id, signal: controller.signal }) : {})
        .then(result => {
          if (controller.signal.aborted) {
            const cancelled = new Error('Kimi ACP reverse request cancelled'); cancelled.code = -32800; throw cancelled;
          }
          write({ jsonrpc: '2.0', id: message.id, result: result === undefined ? {} : result });
        })
        .catch(error => {
          const cancelled = controller.signal.aborted;
          const code = cancelled ? -32800 : (Number.isInteger(error && error.code) ? error.code : -32603);
          const errorMessage = cancelled ? 'Request cancelled' : String(error && error.message || error);
          try { write({ jsonrpc: '2.0', id: message.id, error: { code, message: errorMessage } }); } catch { /* transport gone */ }
        })
        .finally(() => reversePending.delete(key));
      return;
    }
    if (message.method === '$/cancel_request') {
      const requestId = String(message.params && message.params.requestId);
      const item = reversePending.get(requestId);
      if (item) item.controller.abort(new Error('remote cancellation'));
      if (handlers.onCancel) handlers.onCancel(message.params && message.params.requestId, item && item.method);
      return;
    }
    if (message.method && handlers.onNotification) handlers.onNotification(message.method, message.params || {});
  };
  // 117q-B1(30 号文 §4.1):与 05/07 同一缺陷,同一个 createNdjsonLineFeeder 修法——chunk 边界不保证落在
  // 字符边界上,被切开的 CJK 字节不能各自独立解码。
  const consumeAcpLine = line => {
    if (!line.trim()) return;
    if (handlers.onLine) handlers.onLine(line);
    const message = safeJsonParse(line);
    if (message) dispatch(message);
  };
  const stdoutFeeder = createNdjsonLineFeeder(consumeAcpLine);
  child.stdout.on('data', chunk => { stdoutFeeder.push(chunk); });
  // 附带修的漂移(30 号文 §4.1):05/07 都在子进程 close 后 flush 残留半行,这里原来没有——三者协议都是
  // 「一行一个 JSON」,没理由 ACP 单独在半行 JSON 上突然退出时把最后一条消息静默丢掉。flush 放在
  // rejectPending 之前,让最后一行(若恰好是某个 pending 请求的响应)先有机会被 dispatch 结算。
  child.once('error', error => { stdoutFeeder.flush(); closed = true; rejectPending(error); });
  child.once('close', code => {
    stdoutFeeder.flush();
    closed = true;
    rejectPending(new Error(`Kimi ACP process exited${code == null ? '' : ` (${code})`}`));
  });
  return {
    request(method, params, timeoutMs = 30000) {
      const id = String(++nextId);
      return new Promise((resolve, reject) => {
        const timer = timeoutMs > 0 ? setTimeout(() => {
          pending.delete(id);
          reject(new Error(`Kimi ACP ${method} timed out`));
        }, timeoutMs) : null;
        pending.set(id, { resolve, reject, timer, method });
        try { write({ jsonrpc: '2.0', id, method, params }); }
        catch (error) { pending.delete(id); clearTimeout(timer); reject(error); }
      });
    },
    notify(method, params) {
      try { write({ jsonrpc: '2.0', method, params }); return true; } catch { return false; }
    },
    cancelReverseRequests(reason) {
      for (const [, item] of reversePending) item.controller.abort(reason || new Error('ACP connection closing'));
      reversePending.clear();
    },
    isClosed: () => closed,
  };
}

function kimiAcpMode(permissionMode) {
  if (permissionMode === 'plan') return 'plan';
  if (permissionMode === 'bypass') return 'yolo';
  // Kimi's auto mode is a stronger native policy that suppresses execution questions. Only Ruyi's
  // acceptEdits needs translation to ACP default so AskUser remains interactive and exec stays gated.
  if (permissionMode === 'auto') return 'auto';
  if (permissionMode === 'acceptEdits') return 'default';
  return 'default';
}

function kimiAcpPlanApprovalGrantsCurrentTurn(optionId) {
  const id = String(optionId || '');
  // ExitPlanMode's stable option ids are either the explicit approval or one of Kimi's selectable plan
  // variants. Revise, reject-and-exit and cancel are decisions, never execution authorization.
  return id === 'plan_approve' || /^plan_opt_\d+$/.test(id);
}

function contextResetKimiAcpPlanApproval(reg) {
  if (!reg) return;
  reg.kimiAcpPlanApproved = false;
  reg.kimiAcpPlanApprovalTurn = 0;
}

function kimiAcpObserveNativeMode(reg, modeId) {
  if (!reg) return;
  const next = String(modeId || '');
  const previous = String(reg.kimiAcpNativeMode || '');
  reg.kimiAcpNativeMode = next;
  if (next) reg.kimiAcpLatestModeId = next;
  if (next === 'plan' && previous && previous !== 'plan') {
    contextResetKimiAcpPlanApproval(reg);
    reg.kimiAcpPlanFile = '';
  }
}

function kimiAcpToolTier(toolCall) {
  const kind = String(toolCall && toolCall.kind || '').toLowerCase();
  if (kind === 'read' || kind === 'search' || kind === 'fetch') return 'read';
  if (kind === 'edit' || kind === 'delete' || kind === 'move') return 'edit';
  const name = String(toolCall && toolCall.title || '').replace(/^.+?__/, '').toLowerCase();
  if (/^(read|glob|grep|readmediafile|websearch|fetchurl|tasklist|taskoutput|todolist|getgoal)$/.test(name)) return 'read';
  if (/^(write|edit)$/.test(name)) return 'edit';
  return 'exec';
}

function kimiAcpObjectInput(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}

// rawInput is authoritative when it is concrete; args is the older ACP spelling, and input is
// retained as a final compatibility spelling. Empty objects are missing concrete input, so a later
// content recovery may still fill them without overriding a real explicit payload.
function kimiAcpExplicitToolInput(toolCall) {
  let empty = null;
  for (const key of ['rawInput', 'args', 'input']) {
    const value = kimiAcpObjectInput(toolCall && toolCall[key]);
    if (!value) continue;
    if (Object.keys(value).length) return value;
    if (!empty) empty = value;
  }
  return empty || {};
}

// ACP's reverse permission request is a second gate after the host-side fs/terminal guard. Kimi marks
// real file mutations with kind=edit, but title alone is not a safe capability signal: an arbitrary
// MCP/tool title containing "write" must remain interactive. Keep the acceptEdits auto-path narrow to
// the two native file tools and a concrete path-shaped rawInput.
async function kimiAcpConcreteEditGuard(toolCall, context) {
  if (String(toolCall && toolCall.kind || '').trim().toLowerCase() !== 'edit') return { ok: false, reason: 'ACP permission kind is not edit' };
  // The permission request title comes from req.toolName. Do not recover a permissive name from a
  // prefixed/description-like string: MCP tools and arbitrary descriptions containing "write" stay manual.
  const exactName = String(toolCall && toolCall.title || '').trim().toLowerCase();
  if (exactName !== 'write' && exactName !== 'edit') return { ok: false, reason: 'ACP permission title is not the native Write/Edit tool' };
  const input = toolCall && toolCall.rawInput && typeof toolCall.rawInput === 'object' && !Array.isArray(toolCall.rawInput)
    ? toolCall.rawInput : null;
  if (!input) return { ok: false, reason: 'ACP permission rawInput is missing' };
  const filePath = input.path || input.file_path || input.filePath;
  if (typeof filePath !== 'string' || !filePath.trim()) return { ok: false, reason: 'ACP permission rawInput has no file path' };
  if (Object.prototype.hasOwnProperty.call(input, 'command') || Object.prototype.hasOwnProperty.call(input, 'cmd')) return { ok: false, reason: 'ACP permission rawInput contains a command' };
  const base = context && context.session && (context.session.cwd || context.session.claudeSessionCwd)
    || context && context.workingDir
    || context && context.config && context.config.defaultWorkspace
    || process.cwd();
  const resolved = path.isAbsolute(filePath.trim()) ? path.resolve(filePath.trim()) : path.resolve(base, filePath.trim());
  const guard = await guardFileToolPath(resolved, { session: context.session, config: context.config }, { tool: 'kimi_acp_accept_edits', write: true });
  if (!guard || !guard.ok) return { ok: false, reason: String(guard && guard.error || 'normal write guard denied the path') };
  return { ok: true, absPath: guard.absPath };
}

function kimiAcpContentJsonTexts(value, out = [], depth = 0) {
  if (depth > 12 || value == null) return out;
  if (typeof value === 'string') { out.push(value); return out; }
  if (Array.isArray(value)) {
    for (const item of value) kimiAcpContentJsonTexts(item, out, depth + 1);
    return out;
  }
  if (typeof value !== 'object') return out;
  if (typeof value.text === 'string') out.push(value.text);
  for (const key of ['content', 'children', 'items']) {
    if (Object.prototype.hasOwnProperty.call(value, key)) kimiAcpContentJsonTexts(value[key], out, depth + 1);
  }
  return out;
}

function kimiAcpInferConcreteToolInput(toolCall) {
  const title = String(toolCall && (toolCall.nativeName || toolCall.title || toolCall.name) || '').trim().toLowerCase();
  const kind = String(toolCall && toolCall.kind || '').trim().toLowerCase();
  const isEdit = (title === 'write' || title === 'edit') && kind === 'edit';
  const isBash = title === 'bash' && kind === 'execute';
  if (!isEdit && !isBash) return null;
  const parsed = [];
  let invalidObjectJson = false;
  for (const text of kimiAcpContentJsonTexts(toolCall && toolCall.content)) {
    const source = String(text || '').trim();
    if (!source.startsWith('{') || !source.endsWith('}')) continue;
    let value;
    try { value = JSON.parse(source); } catch { invalidObjectJson = true; continue; }
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    if (isEdit) {
      const pathKeys = ['path', 'file_path', 'filePath'];
      const paths = pathKeys.filter(key => Object.prototype.hasOwnProperty.call(value, key));
      if (paths.length !== 1 || typeof value[paths[0]] !== 'string' || !value[paths[0]].trim()
        || pathKeys.some(key => key !== paths[0] && Object.prototype.hasOwnProperty.call(value, key))
        || Object.prototype.hasOwnProperty.call(value, 'command') || Object.prototype.hasOwnProperty.call(value, 'cmd')) continue;
      parsed.push(value);
    } else {
      const commandKeys = ['command', 'cmd'];
      const commands = commandKeys.filter(key => Object.prototype.hasOwnProperty.call(value, key));
      if (commands.length !== 1 || typeof value[commands[0]] !== 'string' || !value[commands[0]].trim()
        || commandKeys.some(key => key !== commands[0] && Object.prototype.hasOwnProperty.call(value, key))
        || Object.prototype.hasOwnProperty.call(value, 'path')
        || Object.prototype.hasOwnProperty.call(value, 'file_path') || Object.prototype.hasOwnProperty.call(value, 'filePath')) continue;
      parsed.push(value);
    }
  }
  if (invalidObjectJson) return null;
  const unique = new Map(parsed.map(value => [JSON.stringify(value), value]));
  return unique.size === 1 ? [...unique.values()][0] : null;
}

// What the card shows when the request itself carries no values. Kimi sends them before it, as the text of the same call, and a helper's
// call sends only a sentence or a diff. This is for the eyes: approvals and the automatic edit go by rawInput and never read it.
function kimiAcpCardInput(input, toolCall) {
  if (Object.keys(input).length) return input;
  const streamed = kimiAcpContentJsonTexts(toolCall.streamedArguments).map(text => { try { return kimiAcpObjectInput(JSON.parse(text)); } catch { return null; } }).filter(Boolean);
  if (streamed.length === 1) return streamed[0];
  const [diff, more] = (Array.isArray(toolCall.content) ? toolCall.content : []).filter(row => row && row.type === 'diff' && row.path);
  if (diff && !more) return { path: String(diff.path), ...(diff.oldText == null ? {} : { oldText: String(diff.oldText) }), newText: String(diff.newText ?? '') };
  const request = kimiAcpContentText(toolCall.content).trim();
  return { ...(request ? { request } : {}), valuesUnknown: true };
}

function kimiAcpPermissionToolCall(params, context) {
  const raw = params && params.toolCall && typeof params.toolCall === 'object' ? params.toolCall : {};
  const id = String(raw.toolCallId || params && params.toolCallId || '');
  const state = context && context.state;
  const prior = id && state && state.toolMap && typeof state.toolMap.get === 'function'
    ? state.toolMap.get(id) : null;
  const activePrior = prior && !prior.__settled ? prior : null;
  const priorInput = activePrior ? kimiAcpObjectInput(activePrior.input) : null;
  const rawInput = kimiAcpExplicitToolInput(raw);
  const inferred = activePrior && (!priorInput || !Object.keys(priorInput).length) && !Object.keys(rawInput).length
    ? kimiAcpInferConcreteToolInput({ nativeName: activePrior.nativeName, kind: activePrior.kind, content: activePrior.content })
    : null;
  if (activePrior && inferred) activePrior.input = inferred;
  const stableName = activePrior && activePrior.nativeName ? String(activePrior.nativeName) : '';
  const mergedInput = Object.keys(rawInput).length
    ? rawInput
    : (inferred || (priorInput && Object.keys(priorInput).length ? priorInput : {}));
  // ACP 0.37 sends kind/rawInput on tool_call, then permission only carries toolCallId/title/content.
  // Merge only the same id; never borrow the latest/another tool's input.
  return {
    ...(activePrior && typeof activePrior === 'object' ? {
      ...(stableName ? { title: stableName, name: stableName } : {}),
      kind: activePrior.kind, rawInput: mergedInput, content: activePrior.content,
    } : {}),
    ...raw,
    ...(stableName ? { title: stableName, name: stableName } : {}),
    ...(raw.kind == null && activePrior ? { kind: activePrior.kind } : {}),
    ...(Object.keys(rawInput).length ? { rawInput: rawInput } : { rawInput: mergedInput }),
    ...(raw.content == null && activePrior ? { content: activePrior.content } : {}),
    streamedArguments: activePrior ? activePrior.content : undefined,
    ...(id ? { toolCallId: id } : {}),
  };
}

function kimiAcpQuestionKind(params) {
  const options = Array.isArray(params && params.options) ? params.options : [];
  const ids = options.map(option => String(option && option.optionId || ''));
  const title = String(params && params.toolCall && params.toolCall.title || '');
  if (title === 'AskUserQuestion' || ids.some(id => /^q\d+_(?:opt_\d+|skip)$/.test(id))) return 'question';
  if (ids.some(id => /^plan_(?:opt_\d+|approve|revise|reject_and_exit)$/.test(id))) return 'plan';
  return 'permission';
}

async function handleKimiAcpPermissionRequest(params, context) {
  const options = (Array.isArray(params && params.options) ? params.options : []).filter(Boolean);
  const toolCall = kimiAcpPermissionToolCall(params, context);
  const kind = kimiAcpQuestionKind(params);
  context.reg.pausePending = true;
  context.reg.lastEventAt = Date.now();
  try {
    if (kind === 'question' || kind === 'plan') {
      const text = kimiAcpContentText(toolCall.content).trim()
        || (kind === 'plan' ? '请选择如何处理 Kimi 的计划。' : 'Kimi 需要你的选择。');
      const answer = await requestUserQuestion(
        context.session.id,
        String(toolCall.toolCallId || makeId('kimi_question')),
        [{
          id: kind === 'plan' ? 'kimi_plan' : 'kimi_question',
          header: kind === 'plan' ? 'Kimi 计划确认' : 'Kimi 提问',
          question: text,
          answerMode: 'single',
          allowOther: false,
          options: options.map(option => ({
            id: String(option.optionId || ''),
            label: String(option.name || option.optionId || ''),
            description: String(option.description || ''),
          })).filter(option => option.id && option.label),
        }],
        context.onEvent,
        context.config.questionTimeoutMs,
        context.state.assistantText,
      );
      const selected = answer && answer.ok !== false && answer.answers && answer.answers[0]
        && answer.answers[0].selectedOptionIds && answer.answers[0].selectedOptionIds[0];
      if (!selected) return { outcome: { outcome: 'cancelled' } };
      if (kind === 'plan') {
        const selectedOption = options.find(option => String(option.optionId || '') === String(selected));
        if (!selectedOption) return { outcome: { outcome: 'cancelled' } };
        const title = String(toolCall.title || '').trim().toLowerCase();
        if (title === 'enterplanmode' && String(selectedOption.kind || '').startsWith('allow')) {
          contextResetKimiAcpPlanApproval(context.reg);
          context.reg.kimiAcpNativeMode = 'plan';
          context.reg.kimiAcpPlanFile = '';
        } else if (title !== 'enterplanmode' && kimiAcpPlanApprovalGrantsCurrentTurn(selected)) {
          // This is deliberately turn-local. Do not persist it in config.permissionMode or infer it from
          // current_mode_update/config_option_update; the next user turn must re-enter plan mode when its
          // Ruyi config still says plan.
          context.reg.kimiAcpPlanApproved = true;
          context.reg.kimiAcpPlanApprovalTurn = Number(context.session.turnSeq) || 0;
        }
        context.onEvent({ type: 'kimi_plan_decision', planId: String(toolCall.toolCallId || ''), optionId: String(selected) });
      }
      return { outcome: { outcome: 'selected', optionId: String(selected) } };
    }
    const title = String(toolCall.title || 'KimiTool');
    const input = kimiAcpPermissionInput(toolCall, context), shown = kimiAcpCardInput(input, toolCall);
    const tier = kimiAcpToolTier(toolCall);
    const nativeBash = kimiAcpNativeBashApprovalDescriptor(toolCall, input, context);
    const acceptEditsCandidate = String(context.config && context.config.permissionMode || '') === 'acceptEdits'
      ? await kimiAcpConcreteEditGuard(toolCall, context)
      : null;
    let acceptEditsAuto = Boolean(acceptEditsCandidate && acceptEditsCandidate.ok === true);
    const autoEditRequested = acceptEditsAuto;
    // 写到工作文件夹外面的(或看不出写到哪儿的),每一次都由人来答;不许写的位置仍由写文件那一步拒。计划文件是 Kimi 自己的,照旧。
    const alwaysAsk = tier === 'edit' && !await resolveKimiAcpPlanFilePath(input.path, context) && Object.keys(await cliWriteTarget({ path: input.path }, context, 'kimi_acp_ask')).length > 0;
    // Native ACP still expects a permission outcome even though Ruyi's acceptEdits policy has already
    // authorized this exact Write/Edit operation. Return allow_once only; never manufacture a session
    // grant, and leave question/plan/exec/unknown requests on the normal interactive path.
    let decision = acceptEditsAuto
      ? { behavior: 'allow', scope: 'once', kimiAutoEdit: true }
      : await requestNativePermission(
        context.session.id, title, shown, context.onEvent, permissionWaitMs(context.session.id, context.config, context.session), tier, undefined, { alwaysAsk, owner: context.reg?.executionOwner }   // 128f-⑪
      );
    // A native agent that omits allow_once cannot be safely auto-approved: selecting allow_always would
    // widen the scope beyond Ruyi's acceptEdits policy. Fall back to the ordinary UI permission request.
    const autoEditFallback = autoEditRequested
      && !options.some(option => String(option && option.kind || '') === 'allow_once');
    if (autoEditFallback) {
      acceptEditsAuto = false;
      decision = await requestNativePermission(
        context.session.id, title, shown, context.onEvent, permissionWaitMs(context.session.id, context.config, context.session), tier, undefined, { alwaysAsk, owner: context.reg?.executionOwner }   // 128f-⑪
      );
    }
    if (!decision || decision.behavior !== 'allow') {
      const reject = options.find(option => String(option.kind || '').startsWith('reject'))
        || options.find(option => String(option.optionId || '') === 'reject');
      return reject
        ? { outcome: { outcome: 'selected', optionId: reject.optionId } }
        : { outcome: { outcome: 'cancelled' } };
    }
    // "This thread" for a web tool stays with Ruyi. Kimi would never ask again after allow_always, also not for an address that carries data.
    const webTool = String(toolCall.kind || '').toLowerCase() === 'fetch' || /^(fetchurl|web_?fetch|web_?search)$/i.test(title.replace(/^.+?__/, ''));
    const explicitSession = decision.scope === 'session' && !webTool && !alwaysAsk && (!autoEditRequested || autoEditFallback);
    const wantedKind = autoEditRequested ? 'allow_once' : (explicitSession ? 'allow_always' : 'allow_once');
    // Exact scope matching is fail-closed for a once decision: never turn a user's one-shot approval into
    // an ACP allow_always merely because that is the only advertised option. A requested session scope may
    // conservatively degrade to allow_once when the agent has no session option.
    const allow = options.find(option => String(option && option.kind || '') === wantedKind)
      || (explicitSession ? options.find(option => String(option && option.kind || '') === 'allow_once') : null);
    if (!allow) return { outcome: { outcome: 'cancelled' } };
    if (!acceptEditsAuto) {
      if (!Array.isArray(context.reg.kimiAcpApprovals)) context.reg.kimiAcpApprovals = [];
      context.reg.kimiAcpApprovals.push({
        title: title.toLowerCase(), tier: kimiAcpToolTier(toolCall), input,
        toolCallId: String(toolCall.toolCallId || ''),
        nativeBash: nativeBash || null,
        scope: String(allow && allow.kind || '') === 'allow_always' && decision.scope === 'session' ? 'session' : 'once', at: Date.now(),
      });
      if (context.reg.kimiAcpApprovals.length > 32) context.reg.kimiAcpApprovals.splice(0, context.reg.kimiAcpApprovals.length - 32);
    }
    return { outcome: { outcome: 'selected', optionId: allow.optionId } };
  } finally {
    context.reg.pausePending = false;
    context.reg.lastEventAt = Date.now();
  }
}

function kimiAcpRequestError(code, message) {
  const error = new Error(String(message || 'Kimi ACP request failed'));
  error.code = code;
  return error;
}

function kimiAcpAssertSession(params, context) {
  const expected = String(context && context.reg && context.reg.nativeSessionId || '');
  const actual = String(params && params.sessionId || '');
  if (!actual) throw kimiAcpRequestError(-32602, 'sessionId is required');
  if (expected && actual !== expected) throw kimiAcpRequestError(-32602, 'sessionId does not match the active Kimi session');
}

function kimiAcpApprovalValue(input, kind) {
  if (!input || typeof input !== 'object') return '';
  if (kind === 'terminal') return String(input.command || input.cmd || '').trim();
  return String(input.path || input.file_path || input.filePath || '').trim();
}

function consumeKimiAcpApproval(context, kind, input) {
  const approvals = context && context.reg && Array.isArray(context.reg.kimiAcpApprovals) ? context.reg.kimiAcpApprovals : [];
  const expectedTier = kind === 'write' ? 'edit' : 'exec';
  let wanted = kimiAcpApprovalValue(input, kind);
  if (kind === 'write' && wanted) {
    const base = context.session && (context.session.cwd || context.session.claudeSessionCwd)
      || context.workingDir || context.config && context.config.defaultWorkspace || process.cwd();
    wanted = path.resolve(path.isAbsolute(wanted) ? wanted : path.resolve(base, wanted));
  }
  const titlePattern = kind === 'terminal' ? /bash|shell|terminal/ : /write|edit|file/;
  const nativeWrapper = input && input.__kimiAcpNativeBashWrapper;
  const sessionMatches = [];
  const onceMatches = [];
  const toolMap = context && context.state && context.state.toolMap;
  for (let index = approvals.length - 1; index >= 0; index--) {
    const row = approvals[index];
    if (!row || Date.now() - Number(row.at || 0) > 10 * 60 * 1000) {
      if (row) approvals.splice(index, 1);
      continue;
    }
    if (String(row.tier || '') !== expectedTier || !titlePattern.test(String(row.title || ''))) continue;
    const isSession = row.scope === 'session';
    if (!isSession) {
      const toolCallId = String(row.toolCallId || '');
      const nativeTool = toolCallId && toolMap && typeof toolMap.get === 'function' ? toolMap.get(toolCallId) : null;
      // A one-shot decision is owned by its live native tool call. Missing/settled owners are stale,
      // never a wildcard for a later tool with the same path or command.
      if (!toolCallId || !nativeTool || nativeTool.__settled) {
        approvals.splice(index, 1);
        continue;
      }
    }
    let granted = kimiAcpApprovalValue(row.input, kind);
    if (kind === 'write' && granted) {
      const base = context.session && (context.session.cwd || context.session.claudeSessionCwd)
        || context.workingDir || context.config && context.config.defaultWorkspace || process.cwd();
      granted = path.resolve(path.isAbsolute(granted) ? granted : path.resolve(base, granted));
    }
    let sameValue = Boolean(granted && wanted && granted === wanted);
    if (kind === 'write' && granted && wanted) {
      sameValue = process.platform === 'win32' ? granted.toLowerCase() === wanted.toLowerCase() : granted === wanted;
    }
    if (kind === 'terminal') {
      if (nativeWrapper) {
        if (!kimiAcpNativeBashWrapperMatches(row, nativeWrapper)) continue;
        sameValue = true;
      } else if (row.nativeBash) {
        continue;
      }
    }
    // Both scopes require a concrete exact value. Session remains reusable only because the user
    // explicitly selected session scope; it still cannot cross tier or become a wildcard.
    if (!wanted || !granted || !sameValue) continue;
    if (isSession) sessionMatches.push(row);
    else onceMatches.push({ index, row });
  }
  if (sessionMatches.length) return true;
  // Two live one-shot approvals for the same value are ambiguous: do not guess the latest owner.
  if (onceMatches.length !== 1) return false;
  approvals.splice(onceMatches[0].index, 1);
  return true;
}

function kimiAcpToolUpdateHasError(value, depth = 0) {
  if (depth > 8 || value == null || typeof value !== 'object') return false;
  if (value.isError === true) return true;
  if (value.error != null && value.error !== '' && value.error !== false) return true;
  if (typeof value.status === 'string' && /^(?:error|failed)$/i.test(value.status.trim())) return true;
  for (const child of Object.values(value)) if (kimiAcpToolUpdateHasError(child, depth + 1)) return true;
  return false;
}

function kimiAcpToolUpdateSucceeded(update) {
  return String(update && update.status || '') === 'completed' && !kimiAcpToolUpdateHasError(update);
}

function kimiAcpSuccessfulEnterPlanMode(toolCall, update) {
  return String(toolCall && toolCall.nativeName || '').trim().toLowerCase() === 'enterplanmode'
    && kimiAcpToolUpdateSucceeded(update);
}

function kimiAcpEffectiveCwd(rawCwd, context) {
  const base = context && context.session && (context.session.cwd || context.session.claudeSessionCwd)
    || context && context.workingDir
    || context && context.config && context.config.defaultWorkspace
    || process.cwd();
  let value = String(rawCwd || '').trim() || String(base || '').trim();
  if (!value) return '';
  value = gitBashPathToWindows(value);
  if (!path.isAbsolute(value)) value = path.resolve(base, value);
  return path.isAbsolute(value) ? path.resolve(value) : '';
}

function kimiAcpNativeShellQuote(value) {
  return "'" + String(value).replaceAll("'", "'\\''") + "'";
}

function kimiAcpNativeWindowsPathToPosixPath(rawPath) {
  const value = String(rawPath);
  if (value.startsWith('\\\\')) return value.replaceAll('\\', '/');
  const driveMatch = /^([A-Za-z]):(?:[\\/]|$)/.exec(value);
  if (driveMatch !== null) {
    const drive = driveMatch[1].toLowerCase();
    const rest = value.slice(2).replaceAll('\\', '/');
    return '/' + drive + (rest.startsWith('/') ? rest : '/' + rest);
  }
  return value.replaceAll('\\', '/');
}

function kimiAcpNativeBashWrapperCwdTexts(cwd) {
  const raw = String(cwd);
  if (process.platform !== 'win32') return [raw];
  const slash = raw.replaceAll('\\', '/');
  const values = [kimiAcpNativeWindowsPathToPosixPath(raw)];
  const drive = /^([A-Za-z]):(?:\/|$)/.exec(slash);
  if (drive) values.push(slash);
  else {
    const msysDrive = /^\/([A-Za-z])(?:\/|$)/.exec(slash);
    if (msysDrive) values.push(msysDrive[1].toUpperCase() + ':' + (slash.slice(2) || '/'));
  }
  return [...new Set(values)];
}

function kimiAcpNativeBashWrapperTexts(command, cwd) {
  return kimiAcpNativeBashWrapperCwdTexts(cwd).map(cwdText =>
    'cd ' + kimiAcpNativeShellQuote(cwdText) + ' && ' + String(command));
}

function kimiAcpCanonicalExecutable(rawPath) {
  try {
    const absolute = path.resolve(String(rawPath));
    const real = fs.realpathSync(absolute);
    return fs.statSync(real).isFile() ? real : '';
  } catch { return ''; }
}

function kimiAcpNativeBashRootPairs(context) {
  const rawRoots = [];
  const add = value => { if (typeof value === 'string' && value.trim()) rawRoots.push(value.trim()); };
  const addMany = values => { for (const value of (Array.isArray(values) ? values : [])) add(value); };
  const session = context && context.session;
  const config = context && context.config;
  add(session && session.cwd);
  add(session && session.claudeSessionCwd);
  add(context && context.workingDir);
  add(config && config.defaultWorkspace);
  add(context && context.dataRoot);
  add(context && context.paths && context.paths.data);
  addMany(context && context.additionalDirectories);
  addMany(context && context.additionalDirs);
  addMany(config && config.additionalDirectories);
  addMany(context && context.allowedRoots);
  addMany(context && context.writeRoots);
  if (typeof fileAllowedRoots === 'function') {
    try { addMany(fileAllowedRoots(session, config)); } catch { /* fail closed through explicit roots */ }
  }
  if (typeof workspaceWriteRoots === 'function') {
    try { addMany(workspaceWriteRoots(session, config)); } catch { /* fail closed through explicit roots */ }
  }
  if (typeof dataRoot === 'function') {
    try { add(dataRoot()); } catch { /* fail closed through explicit roots */ }
  }
  const seen = new Set();
  const pairs = [];
  for (const raw of rawRoots) {
    let lexical;
    try { lexical = path.resolve(raw); } catch { continue; }
    let canonical = lexical;
    try { canonical = fs.realpathSync(lexical); } catch { /* root may not exist yet */ }
    const key = process.platform === 'win32' ? lexical.toLowerCase() + '\0' + canonical.toLowerCase() : lexical + '\0' + canonical;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ lexical, canonical });
  }
  return pairs;
}

function kimiAcpNativeBashPathExcluded(rawPath, canonical, context) {
  const candidates = [];
  for (const value of [rawPath, canonical]) {
    if (!value) continue;
    try { candidates.push(path.resolve(String(value))); } catch { return true; }
  }
  if (!candidates.length) return true;
  try {
    return kimiAcpNativeBashRootPairs(context).some(root =>
      candidates.some(candidate => pathWithinRoot(candidate, root.lexical) || pathWithinRoot(candidate, root.canonical))
    );
  } catch { return true; }
}

function kimiAcpTrustedNativeBashPath(canonical, context, rawPath) {
  if (!canonical) return false;
  if (kimiAcpNativeBashPathExcluded(rawPath, canonical, context)) return false;
  const name = path.basename(canonical).toLowerCase();
  if (process.platform === 'win32') {
    if (name !== 'bash.exe') return false;
    const normalized = canonical.replaceAll('/', '\\').toLowerCase();
    const standard = [
      'c:\\program files\\git\\bin\\bash.exe',
      'c:\\program files\\git\\usr\\bin\\bash.exe',
      'c:\\program files (x86)\\git\\bin\\bash.exe',
      'c:\\program files (x86)\\git\\usr\\bin\\bash.exe',
    ];
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
      standard.push(path.join(root, 'Git', 'bin', 'bash.exe').toLowerCase());
      standard.push(path.join(root, 'Git', 'usr', 'bin', 'bash.exe').toLowerCase());
    }
    const localAppData = String(process.env.LOCALAPPDATA || '').trim();
    if (localAppData) standard.push(path.join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe').toLowerCase());
    if (standard.some(candidate => candidate === normalized)) return true;
    const configured = String(process.env.KIMI_SHELL_PATH || '').trim();
    const configuredCanonical = configured && kimiAcpCanonicalExecutable(configured);
    return Boolean(configuredCanonical && kimiAcpSamePath(configuredCanonical, canonical));
  }
  if (name !== 'bash') return false;
  const standard = ['/bin/bash', '/usr/bin/bash', '/usr/local/bin/bash'];
  const configured = String(process.env.KIMI_SHELL_PATH || '').trim();
  const configuredCanonical = configured && kimiAcpCanonicalExecutable(configured);
  return standard.some(candidate => kimiAcpSamePath(candidate, canonical))
    || Boolean(configuredCanonical && kimiAcpSamePath(configuredCanonical, canonical));
}

function kimiAcpTrustedNativeBashExecutable(command, context) {
  const raw = String(command || '').trim();
  if (!raw) return '';
  const absolute = path.isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw);
  if (!absolute) return '';
  const canonical = kimiAcpCanonicalExecutable(raw);
  return kimiAcpTrustedNativeBashPath(canonical, context, raw) ? canonical : '';
}

function kimiAcpNativeBashEnvSafe(rawEnv, canonicalExecutable) {
  if (rawEnv === undefined) return true;
  if (!Array.isArray(rawEnv)) return false;
  const safeNames = new Set(['NO_COLOR', 'TERM', 'GIT_TERMINAL_PROMPT', 'SHELL']);
  const seen = new Set();
  for (const item of rawEnv) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const name = String(item.name || '');
    const value = String(item.value || '');
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || value.length > 32768 || value.includes('\0')) return false;
    const upper = name.toUpperCase();
    if (seen.has(upper) || !safeNames.has(upper)) return false;
    seen.add(upper);
    if (upper === 'SHELL') {
      const shell = kimiAcpCanonicalExecutable(value);
      if (!shell || !canonicalExecutable || !kimiAcpSamePath(shell, canonicalExecutable)) return false;
    }
  }
  return true;
}

function kimiAcpNativeBashApprovalDescriptor(toolCall, input, context) {
  if (String(toolCall && toolCall.title || '').trim().toLowerCase() !== 'bash'
    || String(toolCall && toolCall.kind || '').trim().toLowerCase() !== 'execute') return null;
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const keys = ['command', 'cmd'].filter(key => Object.prototype.hasOwnProperty.call(source, key));
  if (keys.length !== 1 || typeof source[keys[0]] !== 'string' || !source[keys[0]].trim()) return null;
  const cwd = kimiAcpEffectiveCwd(source.cwd, context);
  return cwd ? { command: source[keys[0]], cwd } : null;
}

function kimiAcpNativeBashWrapperCandidate(value, context) {
  const command = String(value && value.command || '');
  const args = value && Array.isArray(value.args) ? value.args : null;
  if (!command || !args || args.length !== 2 || args[0] !== '-c' || typeof args[1] !== 'string'
    || !args[1].trim() || args.some(arg => typeof arg !== 'string' || arg.includes('\0'))) return null;
  const executable = kimiAcpTrustedNativeBashExecutable(command, context);
  const cwd = kimiAcpEffectiveCwd(value && value.cwd, context);
  if (!executable || !cwd || !kimiAcpNativeBashEnvSafe(value && value.env, executable)) return null;
  return { executable: command, canonicalExecutable: executable, argv: args.slice(), cwd };
}

function kimiAcpNativeBashWrapperMatches(row, candidate) {
  const approved = row && row.nativeBash;
  if (!approved || !candidate || typeof approved.command !== 'string' || !approved.command.trim()
    || !approved.cwd || !kimiAcpSamePath(approved.cwd, candidate.cwd)) return false;
  if (candidate.argv.length !== 2 || candidate.argv[0] !== '-c') return false;
  return kimiAcpNativeBashWrapperTexts(approved.command, approved.cwd).includes(candidate.argv[1]);
}

function kimiAcpPermissionInput(toolCall, context) {
  const source = kimiAcpExplicitToolInput(toolCall);
  const input = { ...source };
  const name = String(toolCall && toolCall.title || '').trim().toLowerCase();
  if (name === 'write' || name === 'edit' || String(toolCall && toolCall.kind || '').trim().toLowerCase() === 'edit') {
    const key = ['path', 'file_path', 'filePath'].find(candidate => typeof input[candidate] === 'string' && input[candidate].trim());
    if (key) {
      const base = context && context.session && (context.session.cwd || context.session.claudeSessionCwd)
        || context && context.workingDir
        || context && context.config && context.config.defaultWorkspace
        || process.cwd();
      input.path = path.resolve(path.isAbsolute(input[key].trim()) ? input[key].trim() : path.resolve(base, input[key].trim()));
    }
  }
  return input;
}

// 回合中途改了档位或开关(05a)。写文件和跑命令都经如意,当场按新的判;它自己的 MCP 工具要它换了模式才会来问,全自动 / 智能自动下关掉的
// 桌面工具它不来问,拦不到,只能说清楚。
function followKimiTurn(reg, { config, session, onEvent, setMode }) {
  const rights = (mode, now) => ({ mode, off: [...(now.allowCommandTools === false ? ['Bash'] : []), ...accPolicyHiddenToolNames(now, sessionDesktopToolsOf(session))] });
  const began = rights(String(config.permissionMode || 'default'), config);
  let engine = kimiAcpMode(began.mode), seen = began.mode;   // engine:Kimi 确认过的模式,'' = 说不准
  return followCliRights({ events: RUYI_EVENTS, log: logEvent, id: makeId }, {
    began,
    wanted: async () => { const now = await configAtCall(config, session); return rights(permissionModeNow(session.id, config), now); },
    apply: async (next, before) => {
      if (permissionModeStricter(next.mode, seen)) reg.kimiAcpApprovals = [];   // 「这条线程里不再问我」放行过的,改严之后照问
      seen = next.mode;
      const want = kimiAcpMode(next.mode);
      if (want !== engine) { engine = ''; engine = await Promise.resolve(setMode(next.mode)).then(() => want, () => ''); }
      const mode = engine === want, added = next.off.filter(name => !began.off.includes(name));   // 关掉的工具递不进去:会来问的模式由如意拒,Bash 也经如意跑
      return { mode, off: !added.length || !['auto', 'bypass'].includes(mode ? next.mode : before.mode) || added.every(name => name === 'Bash') };
    },
    onTaken: next => { reg.permissionModeTaken = next.mode; },
    onMissed: () => onEvent({ type: 'cli_rights', agentCliType: 'kimi', agentCliLabel: AGENT_CLI_TYPES.kimi.label, state: 'kept' }),
  });
}

async function ensureKimiAcpOperationPermission(context, kind, input) {
  const mode = String(context.config && context.config.permissionMode || 'default');
  if (mode === 'bypass' || mode === 'auto' || (mode === 'acceptEdits' && kind === 'write')) return;
  if (mode === 'plan') {
    const approvedThisTurn = context.reg && context.reg.kimiAcpPlanApproved === true
      && Number(context.reg.kimiAcpPlanApprovalTurn) === (Number(context.session && context.session.turnSeq) || 0);
    if (!approvedThisTurn) throw kimiAcpRequestError(-32000, `Kimi ${kind === 'terminal' ? 'terminal execution' : 'file write'} is disabled in plan mode; approve ExitPlanMode in this turn first`);
    // Approval only lifts the host plan block for this turn. Continue through the ordinary manual gate;
    // it must not silently become bypass/auto execution authorization.
  }
  if (consumeKimiAcpApproval(context, kind === 'write' ? 'write' : 'terminal', input)) return;
  const visibleInput = input && typeof input === 'object' && !Array.isArray(input) ? { ...input } : input;
  if (visibleInput && typeof visibleInput === 'object') delete visibleInput.__kimiAcpNativeBashWrapper;
  const alwaysAsk = kind !== 'terminal' && Object.keys(await cliWriteTarget({ path: input.path }, context, 'kimi_acp_ask')).length > 0;
  const decision = await requestNativePermission(
    context.session.id, kind === 'terminal' ? 'Bash' : 'Write', visibleInput,
    context.onEvent, permissionWaitMs(context.session.id, context.config, context.session), kind === 'terminal' ? 'exec' : 'edit', undefined, { alwaysAsk, owner: context.reg?.executionOwner }   // 128f-⑪
  );
  if (!decision || decision.behavior !== 'allow') throw kimiAcpRequestError(-32000, 'Operation denied by user');
  if (blockedSinceAsked(mode, String(context.config.permissionMode || 'default'), kind === 'terminal' ? 'exec' : 'edit', kind === 'terminal' ? 'Bash' : 'Write', visibleInput)) throw kimiAcpRequestError(-32000, 'The user set this thread to plan mode while the question was open; nothing was run');
  if (decision.scope === 'session') {
    if (!Array.isArray(context.reg.kimiAcpApprovals)) context.reg.kimiAcpApprovals = [];
    context.reg.kimiAcpApprovals.push({
      title: kind === 'terminal' ? 'bash' : 'write', tier: kind === 'terminal' ? 'exec' : 'edit',
      input: visibleInput, scope: 'session', at: Date.now(), toolCallId: '', nativeBash: null,
    });
  }
}

function kimiAcpTerminal(context, params) {
  kimiAcpAssertSession(params, context);
  const id = String(params && params.terminalId || '');
  const terminal = context.reg.kimiAcpTerminals && context.reg.kimiAcpTerminals.get(id);
  if (!terminal || terminal.released) throw kimiAcpRequestError(-32602, `Unknown or released terminalId: ${id}`);
  if (terminal.sessionId !== String(params.sessionId)) throw kimiAcpRequestError(-32602, 'terminalId belongs to a different session');
  return terminal;
}

function kimiAcpTerminalRef(value) {
  const pending = [value];
  const seen = new Set();
  for (let visited = 0; pending.length && visited < 64; visited++) {
    const row = pending.shift();
    if (!row || typeof row !== 'object' || seen.has(row)) continue;
    seen.add(row);
    if (row.type === 'terminal' && row.terminalId) return String(row.terminalId);
    if (Array.isArray(row)) pending.push(...row.slice(0, 32));
    else if (row.content) pending.push(row.content);
  }
  return '';
}

function kimiAcpTerminalDisplayResult(reg, terminalId) {
  if (!reg || !terminalId) return null;
  const active = reg.kimiAcpTerminals && reg.kimiAcpTerminals.get(terminalId);
  const snapshot = active || (reg.kimiAcpTerminalResults && reg.kimiAcpTerminalResults.get(terminalId));
  if (!snapshot) return null;
  const output = String((active ? kimiAcpTerminalOutputText(active) : snapshot.output) || '');
  if (output) return output;
  const code = snapshot.exitCode;
  const signal = snapshot.signal;
  return signal ? `[terminal exited: ${signal}]` : `[terminal exited: ${code == null ? 'unknown' : code}; no output]`;
}

function rememberKimiAcpTerminal(reg, terminal) {
  if (!reg || !terminal) return;
  if (!reg.kimiAcpTerminalResults) reg.kimiAcpTerminalResults = new Map();
  reg.kimiAcpTerminalResults.set(terminal.id, {
    output: kimiAcpTerminalOutputText(terminal), truncated: terminal.truncated, exitCode: terminal.exitCode, signal: terminal.signal, at: Date.now(),
  });
  while (reg.kimiAcpTerminalResults.size > 32) reg.kimiAcpTerminalResults.delete(reg.kimiAcpTerminalResults.keys().next().value);
}

// hunt2-engines#5:修前每来一块输出就把【整个】缓冲重新编码一遍再比长度 —— 输出量 N、上限 L 时是 O(N·L/块长),
// 8MB 上限下 100MB 输出要阻塞事件循环四十多秒(整个服务跟着卡)。现在只累计新块的字节数,超过 2 倍上限才裁一次
// (每次裁掉至少 L 字节,摊还线性);读的一侧经 kimiAcpTerminalOutputText 先裁到上限,对外口径与修前一致(≤ 上限、
// 从头部裁、不切半个 UTF-8 字符、truncated 置位)。
function trimKimiAcpTerminalOutput(terminal) {
  if (!(terminal.outputBytes > terminal.outputByteLimit)) return;
  const bytes = Buffer.from(terminal.output, 'utf8');
  let start = bytes.length - terminal.outputByteLimit;
  while (start < bytes.length && (bytes[start] & 0xc0) === 0x80) start += 1;
  terminal.output = bytes.subarray(start).toString('utf8');
  terminal.outputBytes = bytes.length - start;
  terminal.truncated = true;
}
function appendKimiAcpTerminalOutput(terminal, text) {
  if (!text) return;
  terminal.output += text;
  terminal.outputBytes = (Number(terminal.outputBytes) || 0) + Buffer.byteLength(text, 'utf8');
  if (terminal.outputBytes > terminal.outputByteLimit * 2) trimKimiAcpTerminalOutput(terminal);
}
function kimiAcpTerminalOutputText(terminal) {
  trimKimiAcpTerminalOutput(terminal);
  return terminal.output;
}

function settleKimiAcpTerminal(terminal, exitCode, signal) {
  if (!terminal || terminal.exited) return;
  try { appendKimiAcpTerminalOutput(terminal, terminal.stdoutDecoder.end()); } catch { /* already drained */ }
  try { appendKimiAcpTerminalOutput(terminal, terminal.stderrDecoder.end()); } catch { /* already drained */ }
  terminal.exited = true;
  terminal.exitCode = Number.isInteger(exitCode) && exitCode >= 0 ? exitCode : null;
  terminal.signal = signal == null ? null : String(signal);
  terminal.resolveExit({ exitCode: terminal.exitCode, signal: terminal.signal });
}

async function killKimiAcpTerminal(terminal) {
  if (!terminal || terminal.exited) return;
  try { if (terminal.child && terminal.child.pid) killChildTree(terminal.child.pid); } catch { /* best effort */ }
  await Promise.race([terminal.waitPromise, new Promise(resolve => setTimeout(resolve, 3000))]);
  if (!terminal.exited) {
    try { terminal.child.kill('SIGKILL'); } catch { /* already gone */ }
    await Promise.race([terminal.waitPromise, new Promise(resolve => setTimeout(resolve, 500))]);
  }
  if (!terminal.exited) settleKimiAcpTerminal(terminal, null, 'SIGKILL');
}

function awaitKimiAcpWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(kimiAcpRequestError(-32800, 'Request cancelled'));
  return new Promise((resolve, reject) => {
    const cancel = () => reject(kimiAcpRequestError(-32800, 'Request cancelled'));
    signal.addEventListener('abort', cancel, { once: true });
    promise.then(value => { signal.removeEventListener('abort', cancel); resolve(value); }, error => { signal.removeEventListener('abort', cancel); reject(error); });
  });
}

// 「允许执行命令」关着的 Kimi 线程,任何权限档都不跑命令。三道:
//   · 2.11.0 起 Kimi 认一个环境变量,工具真的被拿掉(kimiToolsOffEnv);那个变量会【顶掉】用户自己在 config.toml 里关掉的工具,所以要一起带上;
//   · 更早的版本没有办法拿掉。Bash(它自己起的子代理也一样)经 terminal/create 交给如意来跑:在那里拒,全自动档也一样;
//   · 会先来问的档位在问的那一步就拒,不拿一个本来就关着的东西去问人。
const kimiAccTool = title => (title.startsWith(`mcp__${DESKTOP_MCP_SERVER_ID}__`) ? title.slice(DESKTOP_MCP_SERVER_ID.length + 7) : '');
// {} = nothing to add: every switch is on, or the user's own list cannot be read for certain, and then theirs must stay as it is.
async function kimiToolsOffEnv(config, session, env = process.env) {
  const off = [...(config.allowCommandTools === false ? ['Bash'] : []),
    ...accPolicyHiddenToolNames(config, sessionDesktopToolsOf(session)).map(name => `mcp__${DESKTOP_MCP_SERVER_ID}__${name}`)];
  if (!off.length) return {};
  const names = text => text.split(',').map(name => name.trim()).filter(Boolean);
  let own = names(String(env.KIMI_CODE_TOOLS_DISABLED || ''));
  if (!own.length) {
    try { own = tomlToolsDisabled(await fsp.readFile(path.join(kimiCodeHome(), 'config.toml'), 'utf8')); }
    catch (error) { if (error?.code !== 'ENOENT') return {}; }
  }
  // Kimi splits the variable at every comma, also inside mcp__x__{a,b}: such a list can only stay in the file.
  return own && !own.some(name => name.includes(',')) ? { KIMI_CODE_TOOLS_DISABLED: [...new Set([...own, ...off])].join(',') } : {};
}
// The settings of this moment count, not those of the start of the turn.
async function kimiSwitchedOff(title, context) {
  const config = await readConfig().catch(() => context.config), tool = kimiAccTool(title); applySessionDesktopToolsOverride(context.session);
  if (tool) return toolDisabledByPolicy(title, config, sessionDesktopToolsOf(context.session), { serverId: DESKTOP_MCP_SERVER_ID, toolName: tool });
  return title === 'Bash' && config.allowCommandTools === false ? 'allowCommandTools=false' : '';
}
// What the model and the tool card read. The line above the thread comes once per turn.
function kimiRefusal(title, reason, context, toolCallId = '') {
  const said = title === 'Bash' ? kimiCommandRefusedText(context.config) : toolDisabledResult(title, reason).error;
  if (toolCallId) (context.reg.kimiRefused ||= new Map()).set(toolCallId, said);
  if (title === 'Bash' && !context.reg.kimiCommandsOffTold) { context.reg.kimiCommandsOffTold = true; context.onEvent({ type: 'commands_off', agentCliType: 'kimi' }); }
  return said;
}
async function refuseKimiPermission(params, context) {
  if (kimiAcpQuestionKind(params) !== 'permission') return null;
  const toolCall = kimiAcpPermissionToolCall(params, context), asked = String(toolCall.title || '').trim();
  const title = /^bash$/i.test(asked) || String(toolCall.kind || '').toLowerCase() === 'execute' ? 'Bash' : asked;
  const reason = await kimiSwitchedOff(title, context);
  if (!reason) return null;
  kimiRefusal(title, reason, context, String(toolCall.toolCallId || ''));
  const reject = (params.options || []).find(option => String(option?.kind || '').startsWith('reject') || option?.optionId === 'reject');
  return { outcome: reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' } };
}
// 问之前看一眼,人点了「允许」之后再看一眼:停着的时候开关可能关了,线程可能改成了只看不动。
async function answerKimiPermission(params, context) {
  const modeNow = () => String(context.config && context.config.permissionMode || 'default'), asked = modeNow();
  const refused = await refuseKimiPermission(params, context);
  if (refused) return refused;
  const answer = await handleKimiAcpPermissionRequest(params, context), options = params.options || [];
  const chosen = options.find(option => option && option.optionId === answer.outcome.optionId);
  if (kimiAcpQuestionKind(params) !== 'permission' || !String(chosen?.kind || '').startsWith('allow')) return answer;
  const toolCall = kimiAcpPermissionToolCall(params, context), off = await refuseKimiPermission(params, context);
  if (!off && !blockedSinceAsked(asked, modeNow(), kimiAcpToolTier(toolCall), String(toolCall.title || ''), kimiAcpPermissionInput(toolCall, context))) return answer;
  context.reg.kimiAcpApprovals = (context.reg.kimiAcpApprovals || []).filter(row => row.toolCallId !== String(toolCall.toolCallId || ''));   // 没放行,就不留着以后用
  const reject = options.find(option => String(option?.kind || '').startsWith('reject'));
  return off || { outcome: reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' } };
}
async function handleKimiAcpTerminalCreate(params, context, requestMeta) {
  kimiAcpAssertSession(params, context);
  let command = String(params && params.command || '');
  const rawArgs = params && params.args === undefined ? [] : params && params.args;
  if (!Array.isArray(rawArgs) || rawArgs.length > 128
    || rawArgs.some(arg => typeof arg !== 'string' || arg.length > 32768 || arg.includes('\0'))) {
    throw kimiAcpRequestError(-32602, 'Invalid terminal arguments');
  }
  let args = rawArgs.slice();
  if (!command || command.length > 4096 || command.includes('\0')) {
    throw kimiAcpRequestError(-32602, 'Invalid terminal command or arguments');
  }
  let cwd = params && params.cwd ? String(params.cwd) : String(context.session.cwd || context.config.defaultWorkspace || os.homedir());
  if (!path.isAbsolute(cwd)) throw kimiAcpRequestError(-32602, 'terminal cwd must be an absolute path');
  let readonlySearch = null, searchRefused = '';
  if (typeof classifyKimiAcpReadonlySearch === 'function') {
    let classified;
    try {
      // The classifier owns argv/cwd/read-root canonicalization. Its success descriptor is the only input
      // accepted by the read-only fast path; caller params.env is intentionally never copied into it.
      classified = await classifyKimiAcpReadonlySearch({ command, args, cwd, env: params && params.env }, context);
    } catch (error) {
      classified = { ok: false, reason: `classifier-error:${String(error && error.message || error)}` };
    }
    if (classified && classified.ok === true
      && typeof classified.command === 'string' && path.isAbsolute(classified.command)
      && Array.isArray(classified.args) && typeof classified.cwd === 'string' && path.isAbsolute(classified.cwd)) {
      readonlySearch = classified;
      command = classified.command;
      args = classified.args.map(value => String(value));
      cwd = classified.cwd;
    } else if (classified && classified.reason
      && (command === 'rg' || command.toLowerCase() === 'rg'
        || (path.isAbsolute(command) && path.basename(command).toLowerCase() === (process.platform === 'win32' ? 'rg.exe' : 'rg')))) {
      searchRefused = redact(String(classified.reason));
      context.onEvent({ type: 'stderr', text: `[Kimi ACP 搜索策略] ${searchRefused}` });
    }
  }
  const stat = await fsp.stat(cwd).catch(() => null);
  if (!stat || !stat.isDirectory()) throw kimiAcpRequestError(-32602, 'terminal cwd does not exist or is not a directory');
  const execGuard = readonlySearch
    ? { ok: true, absPath: cwd }
    : await guardWorkspaceExecute(cwd, { session: context.session, config: context.config });
  if (!execGuard.ok) throw kimiAcpRequestError(-32000, execGuard.error);
  const shellCommand = args.length === 2 && args[0] === '-c' ? args[1] : [command, ...args].join(' ');
  const nativeBashWrapper = kimiAcpNativeBashWrapperCandidate({ command, args, cwd, env: params && params.env }, context);
  if (!readonlySearch || readonlySearch.ask) {
    // Only a command of the model is one: a search that Ruyi cannot check, or the git that Kimi starts for itself, is refused with its own words.
    const refuseWhenOff = async () => {
      const off = !readonlySearch && await kimiSwitchedOff('Bash', context);
      if (off) throw kimiAcpRequestError(-32000, searchRefused ? `Ruyi did not run this search: ${searchRefused}` : args[0] === '-c' && args.length === 2 ? kimiRefusal('Bash', off, context) : kimiCommandRefusedText(context.config));
    };
    await refuseWhenOff();
    await awaitKimiAcpWithSignal(
      ensureKimiAcpOperationPermission(context, 'terminal', {
        command: shellCommand, cwd, ...(nativeBashWrapper ? { __kimiAcpNativeBashWrapper: nativeBashWrapper } : {}),
      }),
      requestMeta && requestMeta.signal,
    );
    await refuseWhenOff();   // the question may have been open for an hour
  }
  let env;
  if (readonlySearch) {
    const blocked = typeof KIMI_ACP_SEARCH_BLOCKED_ENV_RE !== 'undefined' ? KIMI_ACP_SEARCH_BLOCKED_ENV_RE : null;
    env = {};
    for (const [name, value] of Object.entries(process.env)) {
      if (!blocked || !blocked.test(name)) env[name] = value;
    }
    if (readonlySearch.env && typeof readonlySearch.env === 'object' && !Array.isArray(readonlySearch.env)) {
      Object.assign(env, readonlySearch.env);
    }
  } else {
    env = { ...process.env };
    for (const item of (Array.isArray(params.env) ? params.env.slice(0, 128) : [])) {
      const name = String(item && item.name || '');
      const value = String(item && item.value || '');
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && value.length <= 32768 && !value.includes('\0')) env[name] = value;
    }
  }
  const outputByteLimit = Math.min(8 * 1024 * 1024, Math.max(4096, Number(params.outputByteLimit) || 1024 * 1024));
  const terminalId = makeId('kimi_terminal');
  const spawnCommand = nativeBashWrapper ? nativeBashWrapper.canonicalExecutable : inWorkFolder(context.session.cwd, () => programToStart(command, { cwd, env, written: true }));
  const spawnArgs = nativeBashWrapper ? nativeBashWrapper.argv : args;
  let child;
  try {
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
    child = cp.spawn(spawnCommand, spawnArgs, { cwd, env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.trackChild)WorkDataMaintenanceHooks.trackChild(child);
  } catch (error) { throw kimiAcpRequestError(-32000, `Failed to create terminal: ${error && error.message || error}`); }
  let resolveExit;
  const waitPromise = new Promise(resolve => { resolveExit = resolve; });
  const terminal = {
    id: terminalId, sessionId: String(params.sessionId), child, output: '', outputBytes: 0, outputByteLimit, truncated: false,
    exited: false, released: false, exitCode: null, signal: null, resolveExit, waitPromise,
    stdoutDecoder: new StringDecoder('utf8'), stderrDecoder: new StringDecoder('utf8'),
  };
  context.reg.kimiAcpTerminals.set(terminalId, terminal);
  child.stdout.on('data', chunk => { appendKimiAcpTerminalOutput(terminal, terminal.stdoutDecoder.write(chunk)); context.reg.lastEventAt = Date.now(); });
  child.stderr.on('data', chunk => { appendKimiAcpTerminalOutput(terminal, terminal.stderrDecoder.write(chunk)); context.reg.lastEventAt = Date.now(); });
  child.once('error', error => {
    appendKimiAcpTerminalOutput(terminal, `\n[terminal error] ${String(error && error.message || error)}\n`);
    settleKimiAcpTerminal(terminal, null, 'ERROR');
  });
  child.once('close', (code, signal) => settleKimiAcpTerminal(terminal, code, signal));
  await new Promise((resolve, reject) => {
    if (terminal.exited && terminal.signal === 'ERROR') return reject(kimiAcpRequestError(-32000, kimiAcpTerminalOutputText(terminal).trim() || 'Failed to create terminal'));
    const onSpawn = () => { child.removeListener('error', onError); resolve(); };
    const onError = error => { child.removeListener('spawn', onSpawn); reject(kimiAcpRequestError(-32000, `Failed to create terminal: ${error && error.message || error}`)); };
    child.once('spawn', onSpawn); child.once('error', onError);
  }).catch(error => { context.reg.kimiAcpTerminals.delete(terminalId); throw error; });
  if (requestMeta && requestMeta.signal && requestMeta.signal.aborted) {
    context.reg.kimiAcpTerminals.delete(terminalId);
    await killKimiAcpTerminal(terminal);
    throw kimiAcpRequestError(-32800, 'Request cancelled');
  }
  return { terminalId };
}

async function handleKimiAcpTerminalRequest(method, params, context, requestMeta) {
  if (method === 'terminal/create') return handleKimiAcpTerminalCreate(params, context, requestMeta);
  const terminal = kimiAcpTerminal(context, params);
  if (method === 'terminal/output') {
    return {
      output: kimiAcpTerminalOutputText(terminal), truncated: terminal.truncated,
      ...(terminal.exited ? { exitStatus: { exitCode: terminal.exitCode, signal: terminal.signal } } : {}),
    };
  }
  if (method === 'terminal/wait_for_exit') return awaitKimiAcpWithSignal(terminal.waitPromise, requestMeta && requestMeta.signal);
  if (method === 'terminal/kill') { await killKimiAcpTerminal(terminal); return {}; }
  if (method === 'terminal/release') {
    terminal.released = true;
    context.reg.kimiAcpTerminals.delete(terminal.id);
    await killKimiAcpTerminal(terminal);
    rememberKimiAcpTerminal(context.reg, terminal);
    return {};
  }
  throw kimiAcpRequestError(-32601, `Unsupported terminal method: ${method}`);
}

async function cleanupKimiAcpTerminals(reg) {
  const terminals = reg && reg.kimiAcpTerminals ? [...reg.kimiAcpTerminals.values()] : [];
  if (reg && reg.kimiAcpTerminals) reg.kimiAcpTerminals.clear();
  await Promise.all(terminals.map(async terminal => { terminal.released = true; await killKimiAcpTerminal(terminal); }));
}

function kimiAcpTextLines(text) {
  return String(text || '').match(/[^\n]*\n|[^\n]+$/g) || [];
}

async function handleKimiAcpFsRequest(method, params, context) {
  kimiAcpAssertSession(params, context);
  const rawPath = String(params && params.path || '');
  if (!rawPath || !path.isAbsolute(rawPath)) throw kimiAcpRequestError(-32602, 'ACP filesystem path must be absolute');
  const write = method === 'fs/write_text_file';
  const internalPlanPath = await resolveKimiAcpPlanFilePath(rawPath, context);
  const internalPlanFile = Boolean(internalPlanPath);
  const guard = internalPlanFile
    ? { ok: true, absPath: internalPlanPath }
    : await guardFileToolPath(rawPath, { session: context.session, config: context.config }, { tool: write ? 'kimi_acp_write' : 'kimi_acp_read', write });
  if (!guard.ok) throw kimiAcpRequestError(-32000, guard.error);
  if (!write) {
    const stat = await fsp.stat(guard.absPath).catch(() => null);
    if (!stat && internalPlanFile) return { content: '' };
    if (!stat || !stat.isFile()) throw kimiAcpRequestError(-32002, 'Resource not found');
    if (stat.size > 50 * 1024 * 1024) throw kimiAcpRequestError(-32000, 'Text file is larger than the 50 MB ACP read limit');
    const text = await fsp.readFile(guard.absPath, 'utf8');
    if (params.line == null && params.limit == null) return { content: text };
    const line = Math.max(1, Math.trunc(Number(params.line) || 1));
    const limit = params.limit == null ? Number.MAX_SAFE_INTEGER : Math.max(0, Math.trunc(Number(params.limit) || 0));
    return { content: kimiAcpTextLines(text).slice(line - 1, line - 1 + limit).join('') };
  }
  const content = String(params && params.content || '');
  if (Buffer.byteLength(content, 'utf8') > MAX_BODY_BYTES) throw kimiAcpRequestError(-32602, 'ACP file content exceeds the write limit');
  if (internalPlanFile) {
    try {
      await fsp.mkdir(path.dirname(guard.absPath), { recursive: true });
      await fsp.writeFile(guard.absPath, content, 'utf8');
      return {};
    } catch (error) {
      throw kimiAcpRequestError(-32000, error && error.message || 'Plan file write failed');
    }
  }
  await ensureKimiAcpOperationPermission(context, 'write', { path: guard.absPath });
  const result = await toolCall('file_write', { path: guard.absPath, content, createDirs: true }, {
    session: context.session, config: context.config, workingDir: context.session.cwd, fileReader: null,   // 它用自己的方式读文件(上面的 fs/read_text_file)
  });
  if (!result || result.ok === false) throw kimiAcpRequestError(-32000, result && result.error || 'File write failed');
  return {};
}

const KIMI_FORM_WORDS = Object.freeze({ id: 'kimi', yes: '是', no: '否', skip: '跳过此项', skipAbout: '不提交这个可选字段', default: '默认值：', oneOf: '从这些里选，打字填写：', several: '可以写几个：一行一个，或者用逗号隔开' });
async function handleKimiAcpElicitation(params, context, requestMeta) {
  const mode = String(params && params.mode || 'form');
  const message = String(params && params.message || 'Kimi 需要你的输入。');
  if (params && params.sessionId != null) kimiAcpAssertSession(params, context);
  else if (!params || params.requestId == null) throw kimiAcpRequestError(-32602, 'Elicitation requires sessionId or requestId scope');
  context.reg.pausePending = true;
  context.reg.lastEventAt = Date.now();
  try {
    if (mode === 'url') {
      let url;
      try { url = new URL(String(params.url || '')); } catch { throw kimiAcpRequestError(-32602, 'Invalid elicitation URL'); }
      if (!/^https?:$/.test(url.protocol)) throw kimiAcpRequestError(-32602, 'Only HTTP(S) elicitation URLs are supported');
      const answer = await awaitKimiAcpWithSignal(requestUserQuestion(
        context.session.id, String(params.elicitationId || makeId('kimi_elicitation')),
        [{ id: 'kimi_url_elicitation', header: 'Kimi 外部授权', question: `${message}\n\n完整地址：${url.href}`, answerMode: 'single', allowOther: false,
          options: [{ id: 'open', label: '同意并打开', description: `将在系统浏览器打开 ${url.hostname}` }, { id: 'decline', label: '拒绝', description: '不打开此地址' }] }],
        context.onEvent, context.config.questionTimeoutMs, context.state.assistantText
      ), requestMeta && requestMeta.signal);
      const selected = answer && answer.ok !== false && answer.answers && answer.answers[0] && answer.answers[0].selectedOptionIds && answer.answers[0].selectedOptionIds[0];
      if (selected !== 'open') return { action: selected === 'decline' ? 'decline' : 'cancel' };
      try {
        // 异步启动失败(ENOENT/EPERM)也要落进下面的 catch 回 -32000,而不是成为 uncaughtException 带崩服务。
        const started = await openWebAddress(url.href);
        if (!started.ok) throw new Error(started.error);
      }
      catch (error) { throw kimiAcpRequestError(-32000, `Unable to open elicitation URL: ${error && error.message || error}`); }
      context.reg.kimiAcpElicitations.set(String(params.elicitationId || ''), { url: url.href, at: Date.now() });
      return { action: 'accept' };
    }
    if (mode !== 'form') throw kimiAcpRequestError(-32602, `Unsupported elicitation mode: ${mode}`);
    const rows = QuestionForm.read(params && params.requestedSchema, message, KIMI_FORM_WORDS);
    if (rows.length > 60) throw kimiAcpRequestError(-32602, 'Elicitation form exceeds the 60-field Ruyi limit');
    if (rows.some(row => row.unknown)) throw kimiAcpRequestError(-32602, 'Elicitation form has a field that Ruyi cannot draw (an object or a list of objects)');
    const content = Object.create(null);
    for (let start = 0; start < rows.length; start += 3) {
      const batch = rows.slice(start, start + 3);
      const answer = await awaitKimiAcpWithSignal(requestUserQuestion(
        context.session.id, String(params.toolCallId || makeId('kimi_elicitation')), batch.map(row => row.ui),
        context.onEvent, context.config.questionTimeoutMs, context.state.assistantText, { check: answer => QuestionForm.refusal(batch, answer.answers) }
      ), requestMeta && requestMeta.signal);
      if (!answer || answer.ok === false) return { action: 'cancel' };
      for (const row of batch) {
        let result;
        try { result = QuestionForm.value(row, answer.answers); } catch (error) { throw kimiAcpRequestError(-32602, error.message); }
        if (result.present) content[row.key] = result.value;
      }
    }
    return { action: 'accept', content };
  } finally {
    context.reg.pausePending = false;
    context.reg.lastEventAt = Date.now();
  }
}

function kimiAcpApplyPlan(update, session, onEvent) {
  // Stable ACP `plan` carries entries at the update root; the experimental `plan_update` shape nests
  // them under plan:{type:'items', entries}. Preserve the complete native shape even when Ruyi cannot
  // project a future file/markdown plan into its todo list yet.
  const plan = update && update.sessionUpdate === 'plan_update' && update.plan && typeof update.plan === 'object'
    ? update.plan : update;
  session.kimiAcpPlan = plan && typeof plan === 'object' ? plan : null;
  const planId = kimiAcpPlanIdFromUpdate(update);
  if (planId) session.kimiAcpPlanId = planId;
  const rows = Array.isArray(plan && plan.entries) ? plan.entries
    : (Array.isArray(plan && plan.items) ? plan.items : []);
  if (!rows.length) {
    if ((update && update.sessionUpdate === 'plan') || (plan && plan.type === 'items')) {
      session.todos = [];
      onEvent({ type: 'todo', items: [], source: 'kimi-acp' });
    }
    return;
  }
  const items = normalizeTodoItems(rows.map((row, index) => ({
    id: row && (row.id || row.planEntryId) || `kimi-plan-${index + 1}`,
    text: row && (row.content || row.text || row.title) || '',
    status: /complete|done/i.test(String(row && row.status || '')) ? 'done'
      : /progress|active/i.test(String(row && row.status || '')) ? 'in_progress' : 'pending',
  })));
  session.todos = items;
  onEvent({ type: 'todo', items, source: 'kimi-acp' });
}

function kimiAcpPlanFileFromUpdate(update) {
  const plan = update && update.plan && typeof update.plan === 'object' ? update.plan : null;
  if (plan && plan.type === 'file') {
    const uri = String(plan.uri || '').trim();
    if (!uri) return '';
    try {
      const parsed = new URL(uri);
      if (parsed.protocol !== 'file:' || parsed.search || parsed.hash) return '';
      const filePath = fileURLToPath(parsed);
      return path.isAbsolute(filePath) && /\.md$/i.test(path.basename(filePath)) ? path.resolve(filePath) : '';
    } catch {
      return '';
    }
  }
  const candidates = [
    update && update.filePath, update && update.file_path, update && update.planFile, update && update.plan_file,
    update && update.planPath, update && update.plan_path,
    plan && plan.filePath, plan && plan.file_path, plan && plan.planFile, plan && plan.plan_file,
    plan && plan.planPath, plan && plan.plan_path,
  ];
  for (const candidate of candidates) {
    const value = String(candidate || '').trim();
    if (value && path.isAbsolute(value) && /\.md$/i.test(path.basename(value))) return path.resolve(value);
  }
  return '';
}

function kimiAcpPlanIdFromUpdate(update) {
  const plan = update && update.plan && typeof update.plan === 'object' ? update.plan : null;
  return String(update && (update.planId || update.plan_id) || plan && (plan.planId || plan.plan_id) || '');
}

function kimiAcpPlanMarkdownFromItems(plan) {
  const rows = Array.isArray(plan && plan.entries) ? plan.entries
    : (Array.isArray(plan && plan.items) ? plan.items : []);
  return rows.map((row, index) => {
    const text = String(row && (row.content || row.text || row.title) || '').trim();
    if (!text) return '';
    const status = String(row && row.status || '').toLowerCase();
    const mark = /complete|done/.test(status) ? 'x' : /progress|active/.test(status) ? '~' : ' ';
    return `- [${mark}] ${text}`;
  }).filter(Boolean).join('\n');
}

async function kimiAcpReadPlanSnapshotFile(rawPath, context) {
  const internal = await resolveKimiAcpPlanFilePath(rawPath, context);
  const guard = internal
    ? { ok: true, absPath: internal }
    : await guardFileToolPath(rawPath, { session: context.session, config: context.config }, { tool: 'kimi_acp_plan_snapshot', write: false });
  if (!guard || !guard.ok) return { ok: false, reason: String(guard && guard.error || 'plan file is outside the read guard') };
  const stat = await fsp.stat(guard.absPath).catch(() => null);
  if (!stat) return { ok: true, path: guard.absPath, markdown: '' };
  if (!stat.isFile()) return { ok: false, reason: 'plan URI does not resolve to a regular file' };
  if (stat.size > 1024 * 1024) return { ok: false, reason: 'plan snapshot exceeds the 1 MiB read limit' };
  const handle = await fsp.open(guard.absPath, 'r');
  try {
    const buffer = Buffer.alloc(stat.size);
    const read = stat.size ? await handle.read(buffer, 0, stat.size, 0) : { bytesRead: 0 };
    if (read.bytesRead > 1024 * 1024) return { ok: false, reason: 'plan snapshot exceeds the 1 MiB read limit' };
    return { ok: true, path: guard.absPath, markdown: buffer.subarray(0, read.bytesRead).toString('utf8') };
  } finally { await handle.close().catch(() => {}); }
}

async function kimiAcpPlanSnapshotFromUpdate(update, context) {
  const plan = update && update.plan && typeof update.plan === 'object' ? update.plan : null;
  const planId = kimiAcpPlanIdFromUpdate(update);
  if (!plan || !planId) return { ok: false, reason: 'plan update has no planId' };
  if (plan.type === 'markdown') {
    const markdown = String(plan.content || '');
    if (Buffer.byteLength(markdown, 'utf8') > 1024 * 1024) return { ok: false, reason: 'markdown plan exceeds the 1 MiB snapshot limit' };
    return { ok: true, planId, markdown, path: '' };
  }
  if (plan.type === 'items') return { ok: true, planId, markdown: kimiAcpPlanMarkdownFromItems(plan), path: '' };
  if (plan.type === 'file') {
    const filePath = kimiAcpPlanFileFromUpdate(update);
    if (!filePath) return { ok: false, reason: 'plan file URI is not a local absolute file path' };
    const result = await kimiAcpReadPlanSnapshotFile(filePath, context);
    return result.ok ? { ...result, planId } : { ok: false, reason: result.reason };
  }
  return { ok: false, reason: 'unsupported Kimi ACP plan type' };
}

function kimiAcpWireCheckpoint(nativeSessionId) {
  const file = kimiWireFile(nativeSessionId);
  if (!file) return { file: '', size: 0 };
  try { return { file, size: fs.statSync(file).size }; } catch { return { file, size: 0 }; }
}

async function kimiAcpWireOutcome(nativeSessionId, checkpoint) {
  const file = kimiWireFile(nativeSessionId) || checkpoint && checkpoint.file;
  if (!file) return null;
  let handle;
  try {
    handle = await fsp.open(file, 'r');
    const stat = await handle.stat();
    let offset = checkpoint && checkpoint.file === file ? Math.min(Number(checkpoint.size) || 0, stat.size) : 0;
    if (stat.size - offset > 2 * 1024 * 1024) offset = stat.size - 2 * 1024 * 1024;
    const buffer = Buffer.alloc(stat.size - offset);
    await handle.read(buffer, 0, buffer.length, offset);
    const lines = buffer.toString('utf8').split(/\r?\n/);
    if (offset > 0) lines.shift();
    let ended = null;
    for (const line of lines) {
      const row = safeJsonParse(line);
      if (row && row.type === 'turn.ended') ended = row;
    }
    if (!ended) return null;
    const error = ended.error && typeof ended.error === 'object' ? ended.error : {};
    return {
      reason: String(ended.reason || ''),
      error: String(error.message || error.detail || ended.message || error.code || ''),
      code: String(error.code || ''),
    };
  } catch { return null; } finally { if (handle) await handle.close().catch(() => {}); }
}

function kimiAcpCapabilityState(capabilities, key, aliases = []) {
  const roots = [capabilities, capabilities && capabilities.sessionCapabilities].filter(root => root && typeof root === 'object');
  for (const root of roots) {
    for (const candidate of [key, ...aliases]) {
      if (!Object.prototype.hasOwnProperty.call(root, candidate)) continue;
      return root[candidate] !== false && root[candidate] != null;
    }
  }
  return null;
}

function kimiAcpSessionRestoreMethods(capabilities) {
  const sessionCaps = capabilities && capabilities.sessionCapabilities && typeof capabilities.sessionCapabilities === 'object'
    ? capabilities.sessionCapabilities : {};
  const readFlag = (root, key) => Object.prototype.hasOwnProperty.call(root || {}, key) ? Boolean(root[key]) : null;
  const resume = readFlag(sessionCaps, 'resume');
  const load = readFlag(capabilities, 'loadSession') != null
    ? readFlag(capabilities, 'loadSession') : readFlag(sessionCaps, 'loadSession');
  if (resume === true) return { methods: ['session/resume', ...(load === true ? ['session/load'] : [])], declared: true };
  if (load === true) return { methods: ['session/load'], declared: true };
  if (resume === false || load === false) return { methods: [], declared: true };
  // Older ACPs did not advertise these fields. Keep a narrow compatibility attempt, but make the
  // uncertainty visible and never turn an arbitrary restore failure into a new session.
  return { methods: ['session/resume', 'session/load'], declared: false };
}

function kimiAcpMethodNotFound(error) {
  return Number(error && error.code) === -32601;
}

function kimiAcpUnknownSessionError(error, sessionId) {
  return Number(error && error.code) === -32602
    && String(error && error.message || '').trim() === `Unknown sessionId: ${String(sessionId)}`;
}

async function kimiAcpRestoreSession(rpc, nativeSessionId, lifecycle, capabilities, reg, onEvent, flushUpdates) {
  const plan = kimiAcpSessionRestoreMethods(capabilities || {});
  if (!plan.methods.length) {
    throw new Error('Kimi ACP agent explicitly does not support session resume/load; refusing to create a new session');
  }
  if (!plan.declared) onEvent({ type: 'stderr', text: '[Kimi ACP 能力] initialize 未声明 session resume/load；按旧版兼容顺序尝试，非 method-not-found 错误不会新建会话' });
  let lastError = null;
  for (let index = 0; index < plan.methods.length; index++) {
    const method = plan.methods[index];
    if (index > 0) onEvent({ type: 'stderr', text: `[Kimi ACP 能力] ${plan.methods[index - 1]} 不受支持，按 method-not-found 回退到 ${method}` });
    reg.kimiAcpLoadReplay = method === 'session/load';
    try {
      const response = await rpc.request(method, { sessionId: nativeSessionId, ...lifecycle }, 30000);
      if (flushUpdates) await flushUpdates();
      return { response, method };
    } catch (error) {
      lastError = error;
      if (flushUpdates) await flushUpdates().catch(() => {});
      if (!kimiAcpMethodNotFound(error) || index >= plan.methods.length - 1) throw error;
    } finally {
      reg.kimiAcpLoadReplay = false;
    }
  }
  throw lastError || new Error('Kimi ACP session restore failed');
}

function kimiAcpLifecycle(capabilities, workingDir, additionalDirectories, onEvent) {
  const extraState = kimiAcpCapabilityState(capabilities || {}, 'additionalDirectories', ['additionalDirs']);
  // The protocol asks for the list in session/new, session/resume and session/load, also when it is empty. Kimi reads its
  // servers from its own mcp.json (01-config syncMcpServersToKimi).
  const lifecycle = { cwd: workingDir, mcpServers: [] };
  if (extraState === false) {
    onEvent({ type: 'stderr', text: '[Kimi ACP 能力] agent 未声明 additionalDirectories；已省略附加目录' });
  } else {
    if (extraState === null) onEvent({ type: 'stderr', text: '[Kimi ACP 能力] agent 未声明 additionalDirectories；按旧版兼容发送并保留诊断' });
    lifecycle.additionalDirectories = [...new Set((additionalDirectories || []).filter(Boolean))];
  }
  return lifecycle;
}

function kimiAcpFindConfigOption(options, id) {
  return (Array.isArray(options) ? options : []).find(option => option && String(option.id || '') === String(id)) || null;
}

function kimiAcpOptionChoices(option) {
  if (!option || typeof option !== 'object') return [];
  for (const key of ['options', 'values', 'allowedValues', 'enum', 'groups']) {
    if (Array.isArray(option[key])) {
      const flattened = [];
      const visit = values => {
        for (const value of values) {
          // ACP select groups carry groupId and options, and some revisions also put the groups under
          // a top-level `groups` array. A group has no selectable value/currentValue; recurse until the
          // actual choices are reached, preserving the advertised values as the only setter allowlist.
          if (value && typeof value === 'object' && Array.isArray(value.options)
            && value.value == null && value.currentValue == null
            && (value.id == null || value.groupId != null)) visit(value.options);
          else flattened.push(value);
        }
      };
      visit(option[key]);
      return flattened;
    }
    if (option[key] && typeof option[key] === 'object') return Object.keys(option[key]).map(value => ({ value }));
  }
  return [];
}

function kimiAcpOptionAdvertises(option, value) {
  const wanted = String(value);
  return kimiAcpOptionChoices(option).some(candidate => {
    const actual = candidate && typeof candidate === 'object'
      ? (candidate.value != null ? candidate.value : candidate.id != null ? candidate.id : candidate.currentValue)
      : candidate;
    return actual != null && String(actual) === wanted;
  });
}

function kimiAcpActualConfigValue(options, id) {
  const option = kimiAcpFindConfigOption(options, id);
  return option && option.currentValue != null ? String(option.currentValue) : '';
}

function kimiAcpRememberConfigActual(session, id, value) {
  if (!session || value == null || value === '') return;
  const configId = String(id || '');
  const actual = String(value);
  if (!configId || !actual) return;
  if (!Array.isArray(session.kimiAcpConfigOptions)) session.kimiAcpConfigOptions = [];
  const option = kimiAcpFindConfigOption(session.kimiAcpConfigOptions, configId);
  if (option) option.currentValue = actual;
  else session.kimiAcpConfigOptions.push({ id: configId, currentValue: actual });
}

function kimiAcpResponseActualConfigValue(response, id) {
  if (!response || typeof response !== 'object') return '';
  const direct = kimiAcpActualConfigValue(response.configOptions, id);
  if (direct) return direct;
  const configId = String(id || '');
  if (configId === 'mode') return String(response.currentModeId || response.current_mode_id || response.modeId || '');
  if (configId === 'model') return String(response.currentModelId || response.current_model_id || response.modelId || '');
  if (configId === 'thinking') return String(response.currentThinkingId || response.current_thinking_id || response.currentValue || '');
  return String(response.currentValue || '');
}

function kimiAcpActivatedActualConfigValue(activated, id) {
  const direct = kimiAcpResponseActualConfigValue(activated, id);
  if (direct) return direct;
  const modes = activated && activated.modes && typeof activated.modes === 'object' ? activated.modes : {};
  if (String(id || '') === 'mode') return String(modes.currentModeId || '');
  return '';
}

function kimiAcpNoteConfigActual(reg, id, value) {
  if (!reg || value == null || value === '') return;
  const configId = String(id || '');
  if (!configId) return;
  if (!reg.kimiAcpConfigActualSeq || typeof reg.kimiAcpConfigActualSeq !== 'object') reg.kimiAcpConfigActualSeq = Object.create(null);
  if (!reg.kimiAcpLatestConfigActual || typeof reg.kimiAcpLatestConfigActual !== 'object') reg.kimiAcpLatestConfigActual = Object.create(null);
  reg.kimiAcpConfigActualSeq[configId] = Number(reg.kimiAcpConfigActualSeq[configId] || 0) + 1;
  reg.kimiAcpLatestConfigActual[configId] = String(value);
}

function kimiAcpFreshActualForOperation(reg, id, baselineSeq, activationActuals) {
  const configId = String(id || '');
  const currentSeq = Number(reg && reg.kimiAcpConfigActualSeq && reg.kimiAcpConfigActualSeq[configId] || 0);
  const baseline = Number(baselineSeq) || 0;
  if (currentSeq > baseline && reg && reg.kimiAcpLatestConfigActual) {
    const notified = String(reg.kimiAcpLatestConfigActual[configId] || '');
    if (notified) return notified;
  }
  return String(activationActuals && activationActuals[configId] || '');
}

function kimiAcpStoreConfigOptions(session, response) {
  if (response && Array.isArray(response.configOptions)) {
    const incoming = response.configOptions;
    const previous = Array.isArray(session.kimiAcpConfigOptions) ? session.kimiAcpConfigOptions : [];
    const byId = new Map(previous.map(option => [String(option && option.id || ''), option]));
    for (const option of incoming) {
      const id = String(option && option.id || '');
      if (id) byId.set(id, { ...(byId.get(id) || {}), ...option });
    }
    session.kimiAcpConfigOptions = [...byId.values()];
  }
  return Array.isArray(session.kimiAcpConfigOptions) ? session.kimiAcpConfigOptions : [];
}

function kimiAcpSyncActualConfig(state, session, reg, options) {
  for (const option of Array.isArray(options) ? options : []) {
    if (!option || option.currentValue == null) continue;
    const id = String(option.id || '');
    const actual = String(option.currentValue);
    if (id === 'model') {
      kimiAcpRememberConfigActual(session, id, actual);
      state.model = actual;
      session.claudeSessionModel = actual;
    } else if (id === 'mode') {
      kimiAcpRememberConfigActual(session, id, actual);
      session.kimiAcpMode = actual;
      kimiAcpObserveNativeMode(reg, actual);
    } else if (id === 'thinking') {
      kimiAcpRememberConfigActual(session, id, actual);
      session.kimiAcpThinking = actual;
    }
  }
}

function kimiAcpModeOptionFromActivated(activated) {
  const modes = activated && activated.modes && typeof activated.modes === 'object' ? activated.modes : null;
  const available = modes && Array.isArray(modes.availableModes) ? modes.availableModes : [];
  const values = available.map(item => item && typeof item === 'object'
    ? (item.value != null ? item.value : item.id != null ? item.id : item.modeId)
    : item).filter(value => value != null && String(value));
  const current = modes && modes.currentModeId != null ? String(modes.currentModeId) : '';
  if (current && !values.some(value => String(value) === current)) values.push(current);
  if (!values.length) return null;
  return { id: 'mode', currentValue: current, options: values.map(value => ({ value: String(value) })) };
}

async function closeKimiAcpProcess(child, rpc, nativeSessionId, capabilities, onEvent) {
  const closeState = kimiAcpCapabilityState(capabilities || {}, 'close', ['sessionClose', 'closeSession']);
  if (rpc && nativeSessionId && !rpc.isClosed() && closeState === true) {
    await rpc.request('session/close', { sessionId: nativeSessionId }, 3000).catch(error => {
      onEvent({ type: 'stderr', text: `[Kimi ACP close] ${redact(String(error && error.message || error))}` });
    });
  } else if (rpc && nativeSessionId && closeState === null) {
    onEvent({ type: 'stderr', text: '[Kimi ACP 能力] agent 未声明 close；结束当前 ACP 回合但不发送 session/close' });
  }
  try { if (child.stdin && !child.stdin.destroyed) child.stdin.end(); } catch { /* ignore */ }
  if (child.exitCode != null) return;
  await new Promise(resolve => {
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
    const timer = setTimeout(finish, 350);
    child.once('close', finish);
  });
  if (child.exitCode == null) { try { killChildTree(child.pid); } catch { /* ignore */ } }
}

function friendlyKimiAcpError(error) {
  const raw = String(error && error.message || error || 'Kimi ACP 回合失败');
  const detailCode = String(error && error.data && (error.data.code || error.data.errorCode) || '');
  if (/auth(?:entication)?[._ -]?(?:required|error)|login[._ -]?required|token[._ -]?(?:missing|unauthorized)|not authenticated|unauthorized|provisioning_required|model_not_resolved/i.test(`${detailCode}\n${raw}`)) {
    return `Kimi Code 尚未登录或登录已失效。请先在终端运行 kimi login，再重试。\n原始错误：${raw}`;
  }
  return raw;
}

function prepareKimiAcpSpawn(command, at) {
  const base = prepareAgentCliSpawn('kimi', command, ['acp'], at);
  const entry = String(base.args && base.args[0] || '');
  const register = path.join(externalRoot(), 'resources', 'kimi-acp-compat-register.mjs');
  // Only direct npm-package launches can use Node's ESM loader. Native Kimi executables retain their
  // upstream behavior rather than guessing at a binary patch, and the loader itself still verifies the
  // exact source helper before changing anything.
  if (!path.isAbsolute(entry) || !/[\\/]@moonshot-ai[\\/]kimi-code[\\/]dist[\\/]main\.mjs$/i.test(entry)) {
    return {
      ...base, kimiAcpCompat: false, kimiAcpCompatStatus: 'unsupported-install',
      kimiAcpCompatDiagnostic: '未挂载 ACP 兼容层：仅支持标准 npm @moonshot-ai/kimi-code 直连 main.mjs；当前安装方式保持原生行为',
    };
  }
  if (!fs.existsSync(register)) {
    return {
      ...base, kimiAcpCompat: false, kimiAcpCompatStatus: 'resource-missing',
      kimiAcpCompatDiagnostic: '未挂载 ACP 兼容层：resources/kimi-acp-compat-register.mjs 不存在',
    };
  }
  return {
    ...base, args: ['--import', pathToFileURL(register).href, ...base.args], kimiAcpCompat: true,
    kimiAcpCompatStatus: 'loader-attached',
    kimiAcpCompatDiagnostic: '已挂载精确源码匹配的 ACP 兼容层；实际 patch 命中情况由子进程 stderr 报告',
  };
}

// 收下的插话写进对话,页面上那条「插话」也落成。回合里:接着作为下一条 prompt 发给 Kimi。回合结束时还没轮到的也写进来(同 09
// recordSteersAtHardStop):修前只说一句「没有送达」,话就没了。unheard:Kimi 还没读到这一句,读到了就去掉。
function kimiAcpTakeSteers(reg, session, onEvent) {
  return reg.steerQueue.splice(0).map(item => {
    const text = typeof item === 'string' ? item : item.text, attachments = Array.isArray(item.attachments) ? item.attachments : [];
    const row = { role: 'user', content: text, ...(attachments.length ? { attachments } : {}), turnSeq: session.turnSeq, steered: true, unheard: true, createdAt: nowIso() };
    session.messages.push(row);
    try { onEvent({ type: 'steered', text, ...(attachments.length ? { attachments } : {}), queued: false, protocol: 'kimi-acp-followup' }); } catch { /* stream gone */ }
    return row;
  });
}
// 引擎处理这几句可能要几分钟。这段时间里服务没了,盘上不能还写着「没读到」:下一条消息会把同一件事再吩咐一遍,邮件就发两次。
// 所以交出去之前先在盘上去掉标记;到最后都没有回应,再由收尾标回来。只改标记:页面这时写进线程的别的东西都留着。
async function tellWords(session, rows, told = true) {
  if (!rows.length) return;
  const mark = told ? list => wordsWereRead(list, session.turnSeq) : wordsWereNotRead;
  await mutateSession(session.id, saved => mark(saved.messages.filter(m => m?.steered && rows.some(row => row.createdAt === m.createdAt && row.turnSeq === m.turnSeq && row.content === m.content))), { writer: 'words_told' });
  mark(rows);
}
const kimiAcpSaid = state => state.assistantText.length + state.thinkingText.length + state.toolCalls.length;
// 上一回合没轮到读的插话,整句带着附件放在这条消息前面。对话的恢复副本不够:它不带附件,长句会截短,压缩过之后根本不发。
// 斜杠命令必须在最前面,那一回合不带,留到下一条。模型一有回应就算读到了(读过的话再给一遍,事情会做两次);程序自己打出来的话、预算保护的说明不算回应。
function unheardWords(session, slashCommand) {
  const rows = slashCommand ? [] : session.messages.filter(row => row?.unheard === true);
  return { rows, text: rows.map(row => `[用户插话,上一回合没有读到] ${row.content}${buildAttachmentPrompt(row.attachments, { past: true })}\n\n`).join('') };
}

async function runKimiAcpTurnPrepared(context) {
  const {
    session, message, onEvent, toPage, config, executionOwner, cliDriver, agentCliLabel, claude, workingDir, fullPrompt,
    additionalDirectories, internalMcpGrant, turnStartedAt, turnSegments, activeTraceId, currentClaudeModel,
    currentResumeRouteKey, historyRecoveryInjected, indexInjection, indexPayloadHash, memoryPreflight,
    resumeResetReason, promptTaskContext, agentRecoverySummary, attachments, kimiNativeSlashCommand, heard,
  } = context;
  assertSessionExecutionOwner(session.id, executionOwner);
  let workspaceTurnBaseline = context.workspaceTurnBaseline;
  const env = {
    ...process.env,
    RUYI_HOME: dataRoot(),
    WCW_PERMISSION_TIMEOUT_MS: String(permissionWaitMs(session.id, config, session)),   // 128f-⑪:与服务端那一侧同一个数,子进程不先放弃
    WCW_SESSION_ID: session.id,
    WCW_PORT: String(RUNTIME.port),
    WCW_HOST: RUNTIME.host,
    WCW_TOKEN: RUNTIME.token,
  };
  Object.assign(env, InternalMcpHooks.launchEnv(internalMcpGrant));
  if (config.includeWorkbenchMcp) await syncMcpServersToKimi(config);
  else for (const key of ['WCW_SESSION_ID', 'WCW_PORT', 'WCW_HOST', 'WCW_TOKEN', 'RUYI_INTERNAL_MCP_CAP', 'RUYI_INTERNAL_MCP_PORT']) delete env[key];
  const spawn = prepareKimiAcpSpawn(claude, { cwd: workingDir, env });
  if (spawn.kimiAcpCompat) env.RUYI_KIMI_ACP_COMPAT = '1';
  Object.assign(env, await kimiToolsOffEnv(config, session));
  const cwdWarn = cwdWarning(workingDir);
  const state = {
    assistantText: '', gapAfterTools: createToolGap(), thinkingText: '', usage: null, model: String(session.claudeSessionModel || ''),
    usageTick: 0, turnUsage: null, planTouched: false, toolCalls: [], toolMap: new Map(), availableCommands: [], error: null, stopReason: '',
  };
  let rawSeq = 0;
  const stderrCapture = createCappedDiagnosticText();   // hunt2-engines#17:同 05,stderr 头尾截断后才落盘
  const stderrDecodeStream = {};   // hunt2-engines#8:同 05,一条 stderr 一个解码状态
  let nativeSessionId = '';
  let stopKimiWireWatch = () => {}, stopKimiRights = () => {};
  const idleLimitMs = Math.max(1000, Number(process.env.WCW_TURN_IDLE_MS) || config.turnIdleTimeoutMs);
  let watchdog = null;
  let child = null;
  let rpc = null;
  let reg = null;
  let updateQueue = Promise.resolve();
  let undelivered = 0, asking = null;   // 收下了、回合结束时还没轮到的插话有几句;正在问、还没答完的那一条 { rows: 里面有哪几句插话, said: 问之前 Kimi 已经说了多少 }
  let promptDelivered = false;   // session/prompt 已得到 Kimi 的应答(见 catch 里清「已注入索引」hash 的判据)
  const markActivity = () => { if (reg) reg.lastEventAt = Date.now(); };
  const emitUpdate = async params => {
    markActivity();
    const update = params && params.update || {};
    const type = String(update.sessionUpdate || '');
    if (reg && reg.kimiAcpLoadReplay && !['config_option_update', 'current_mode_update', 'session_info_update'].includes(type)) return;
    if (type === 'agent_message_chunk') {
      const text = kimiAcpContentText(update.content);
      if (text) { state.assistantText += state.gapAfterTools(state.assistantText, text, state.toolCalls.length) + text; if (reg) reg.questionContext = state.assistantText; onEvent({ type: 'assistant_delta', text }); }
    } else if (type === 'agent_thought_chunk') {
      const text = kimiAcpContentText(update.content);
      if (text) { state.thinkingText += text; onEvent({ type: 'thinking_delta', text }); }
    } else if (type === 'tool_call' || type === 'tool_call_update') {
      const id = String(update.toolCallId || '');
      if (!id) return;
      const explicitNativeName = update.title || update.name || '';
      const displayName = explicitNativeName || update.description || '';
      const nativeInput = kimiAcpExplicitToolInput(update);
      let record = state.toolMap.get(id);
      if (!record) {
        record = {
          id, name: String(displayName || 'KimiTool'), nativeName: String(explicitNativeName || ''),
          kind: String(update.kind || ''),
          input: nativeInput,
          content: update.content,
        };
        state.toolMap.set(id, record); state.toolCalls.push(record);
        onEvent({ type: 'tool_use', id, name: record.name, input: record.input });
      } else {
        const previousName = record.name;
        const previousInput = record.input;
        const previousKind = record.kind;
        if (displayName) record.name = String(displayName);
        if (nativeInput && Object.keys(nativeInput).length) record.input = nativeInput;
        // The text of a call grows, and each update replaces the last one. What comes with the values or at the end is not arguments any more.
        if (update.content !== undefined && !Object.keys(record.input).length && !['completed', 'failed'].includes(String(update.status || ''))) record.content = update.content;
        if (update.kind) record.kind = String(update.kind);
        if (record.name !== previousName || record.input !== previousInput || record.kind !== previousKind) {
          onEvent({ type: 'tool_use_update', id, name: record.name, input: record.input, kind: record.kind || undefined });
        }
      }
      const status = String(update.status || '');
      if ((status === 'completed' || status === 'failed') && !record.__settled) {
        record.__settled = true;
        if (kimiAcpSuccessfulEnterPlanMode(record, update)) contextResetKimiAcpPlanApproval(reg);
        const terminalId = kimiAcpTerminalRef(update.rawOutput) || kimiAcpTerminalRef(update.content);
        const terminalResult = terminalId ? kimiAcpTerminalDisplayResult(reg, terminalId) : null;
        record.result = terminalResult ?? reg?.kimiRefused?.get(id)
          ?? (update.rawOutput !== undefined ? update.rawOutput : kimiAcpContentText(update.content));
        onEvent({ type: 'tool_result', id, content: record.result, isError: status === 'failed' });
        if (status === 'completed') RuyiHyperLink.overheard([record.nativeName, record.name], record.input, record.result, { session, config, workingDir });
      }
    } else if (type === 'usage_update') {
      const used = Number(update.used) || 0;
      const size = Number(update.size) || 0;
      state.usage = {
        usage: {}, contextTokens: used, contextWindow: size, model: state.model,
        contextEngine: 'agent', contextAgentCliType: 'kimi', contextModel: state.model, source: 'kimi-acp',
      };
      state.usageTick += 1;
      session.kimiContextStatus = {
        ok: true, busy: false, model: state.model, contextTokens: used, contextWindow: size,
        contextUsage: size > 0 ? used / size : 0, source: 'kimi-acp', updatedAt: nowIso(),
      };
      onEvent({ type: 'usage', ...state.usage });
    } else if (type === 'config_option_update') {
      const opts = Array.isArray(update.configOptions) ? update.configOptions : [];
      kimiAcpStoreConfigOptions(session, { configOptions: opts });
      for (const option of opts) {
        if (option && option.id != null && option.currentValue != null) kimiAcpNoteConfigActual(reg, option.id, option.currentValue);
      }
      kimiAcpSyncActualConfig(state, session, reg, opts);
    } else if (type === 'current_mode_update') {
      const modeId = String(update.currentModeId || '');
      if (modeId && reg) {
        reg.kimiAcpLatestModeId = modeId;
        reg.kimiAcpModeUpdateSeq = Number(reg.kimiAcpModeUpdateSeq || 0) + 1;
      }
      kimiAcpNoteConfigActual(reg, 'mode', modeId);
      kimiAcpRememberConfigActual(session, 'mode', modeId);
      session.kimiAcpMode = modeId;
      kimiAcpObserveNativeMode(reg, modeId);
    } else if (type === 'current_thinking_update') {
      const thinkingId = String(update.currentThinkingId || update.currentValue || '');
      if (thinkingId && reg) {
        reg.kimiAcpLatestThinkingId = thinkingId;
        reg.kimiAcpThinkingUpdateSeq = Number(reg.kimiAcpThinkingUpdateSeq || 0) + 1;
      }
      kimiAcpNoteConfigActual(reg, 'thinking', thinkingId);
      kimiAcpRememberConfigActual(session, 'thinking', thinkingId);
      session.kimiAcpThinking = thinkingId;
    } else if (type === 'current_model_update') {
      const modelId = String(update.currentModelId || update.currentValue || '');
      kimiAcpNoteConfigActual(reg, 'model', modelId);
      kimiAcpRememberConfigActual(session, 'model', modelId);
      state.model = modelId;
      session.claudeSessionModel = modelId;
    } else if (type === 'available_commands_update') {
      state.availableCommands = Array.isArray(update.availableCommands) ? update.availableCommands
        : (Array.isArray(update.commands) ? update.commands : []);
      session.kimiAcpCommands = state.availableCommands;
    } else if (type === 'session_info_update') {
      session.kimiNativeTitle = update.title == null ? '' : String(update.title);
    } else if (type === 'plan' || type === 'plan_update') {
      state.planTouched = true;
      const planId = kimiAcpPlanIdFromUpdate(update);
      let planFile = '';
      if (reg) {
        planFile = kimiAcpPlanFileFromUpdate(update);
        if (planFile) {
          reg.kimiAcpPlanFile = planFile;
          if (planId) reg.kimiAcpPlanPaths.set(planId, planFile);
        }
      }
      kimiAcpApplyPlan(update, session, onEvent);
      const snapshot = await kimiAcpPlanSnapshotFromUpdate(update, { session, config, reg });
      if (!snapshot.ok) {
        onEvent({ type: 'stderr', text: `[Kimi ACP 计划快照] ${redact(snapshot.reason || '未能读取计划')}` });
      } else {
        onEvent({ type: 'kimi_plan_snapshot', planId: snapshot.planId, markdown: snapshot.markdown, path: snapshot.path || planFile || '', status: 'active', source: 'kimi-acp' });
      }
    } else if (type === 'plan_removed') {
      state.planTouched = true;
      const planId = kimiAcpPlanIdFromUpdate(update);
      const planFile = reg && planId ? reg.kimiAcpPlanPaths.get(planId) || '' : reg && reg.kimiAcpPlanFile || '';
      if (reg) {
        if (!planId || planId === session.kimiAcpPlanId) reg.kimiAcpPlanFile = '';
        if (planId) reg.kimiAcpPlanPaths.delete(planId);
      }
      if (!planId || !session.kimiAcpPlanId || session.kimiAcpPlanId === planId) {
        session.kimiAcpPlan = null;
        session.kimiAcpPlanId = '';
        session.todos = [];
        onEvent({ type: 'todo', items: [], source: 'kimi-acp' });
      }
      const removedSnapshot = { type: 'kimi_plan_snapshot', planId, status: 'removed', source: 'kimi-acp' };
      if (planFile) removedSnapshot.path = planFile;
      onEvent(removedSnapshot);
    }
  };

  try {
    await fsp.mkdir(workingDir, { recursive: true }).catch(() => {});
    if (!workspaceTurnBaseline && softwareEngineeringTaskProfile(promptTaskContext).relevant) {
      workspaceTurnBaseline = await captureWorkspaceTurnBaseline(workingDir).catch(() => null);
    }
    await watchTurnFiles(session.id, session.turnSeq, workingDir, { background: true });   // the CLI writes files on its own
    if (spawn.kimiAcpCompatDiagnostic && spawn.kimiAcpCompatStatus !== 'loader-attached') {
      onEvent({ type: 'stderr', text: `[Kimi ACP 兼容层] ${spawn.kimiAcpCompatDiagnostic}` });
    }
    onEvent({
      type: 'meta', command: claude, args: ['acp'], cwd: workingDir, model: config.model || '(default)',
      thinkingEffort: config.claudeThinkingEffort || 'default', permissionMode: config.permissionMode,
      historyRecoveryInjected, indexInjected: Boolean(indexInjection), indexHash: indexPayloadHash || undefined,
      memoryCheck: memoryPreflight.status, resumeResetReason: resumeResetReason || undefined,
      resumeRecoveryAttempt: false, agentRoles: [], agentRolesOmitted: [], agentDriver: 'kimi-acp', kimiAcpCompat: Boolean(spawn.kimiAcpCompat),
      kimiAcpCompatStatus: spawn.kimiAcpCompatStatus || 'not-attached', kimiAcpCompatDiagnostic: spawn.kimiAcpCompatDiagnostic || undefined,
      agentCliType: 'kimi', agentCliLabel, experimental: Boolean(cliDriver.experimental), cwdWarning: cwdWarn || undefined,
    });
    logEvent({ kind: 'turn_start', traceId: activeTraceId, sessionId: session.id, turnSeq: session.turnSeq, engine: 'claude', agentDriver: 'kimi-acp', model: config.model || 'default', promptLen: fullPrompt.length });
    await AgentLoopHooks.dispatchAgentLoopHooks('beforeModelCall', {
      traceId: activeTraceId, sessionId: session.id, turnSeq: session.turnSeq, engine: 'claude',
      model: currentClaudeModel || 'default', iteration: 0, resumeRecoveryAttempt: false,
    });
    // hunt2-engines#1:与 05 runClaudeTurn 同一处复查 —— 05 开头那次 supersede 检查到这里隔着多个 await
    // (MCP 同步、基线捕获、hooks),同会话并发的两个回合会各起一个 ACP 子进程。从这行到 activeChildren.set
    // 全是同步代码,在这里判一次就不会有两个子进程同时在册。
    if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertSupported(await readConfig(), 'cli');
    const spawnFence = executionOwner?.prepareDispatch ? await executionOwner.prepareDispatch() : null;
    assertSessionExecutionOwner(session.id, executionOwner);
    if (spawnFence) SessionExecutionHooks.assertDispatch(executionOwner, spawnFence);
    if (activeChildren.has(session.id)) stopSession(session.id, 'superseded');
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
    if (spawnFence) SessionExecutionHooks.assertDispatch(executionOwner, spawnFence);
    child = cp.spawn(spawn.command, spawn.args, { cwd: workingDir, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...launchOptions(spawn, env) });
    if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.trackChild)WorkDataMaintenanceHooks.trackChild(child);
    reg = {
      child, pid: child.pid, exited: false, pausePending: false, state: 'running', startedAt: Date.now(),
      lastEventAt: Date.now(), interactive: true, onEvent: null, session, kind: 'kimi-acp', traceId: activeTraceId,
      permissionModeFromRequest: config.permissionModeFromRequest === true, get permissionMode() { return permissionModeNow(session.id, config); }, permissionModeAtSpawn: String(config.permissionMode || ''),   // 此刻的档;付费的调用由内部转发按它判断该不该问
      questionContext: '', steerQueue: [], acceptingSteer: true, abort: null,
      nativeSessionId: '', kimiAcpApprovals: [], kimiAcpTerminals: new Map(), kimiAcpTerminalResults: new Map(), kimiAcpElicitations: new Map(),
      kimiAcpPlanFile: '', kimiAcpPlanPaths: new Map(), kimiAcpPlanApproved: false, kimiAcpPlanApprovalTurn: 0,
      kimiAcpNativeMode: '', kimiAcpLatestModeId: '', kimiAcpModeUpdateSeq: 0, kimiAcpLatestThinkingId: '', kimiAcpThinkingUpdateSeq: 0,
      kimiAcpConfigActualSeq: Object.create(null), kimiAcpLatestConfigActual: Object.create(null),
      kimiAcpLoadReplay: false,
      kimiAcpWire: { subagents: new Map(), childTools: new Map() } };
    reg.onEvent = event => { reg.lastEventAt = Date.now(); onEvent(event); };
    registerSessionExecutionChild(session.id, reg, executionOwner);
    try { InternalMcpHooks.bind(internalMcpGrant, reg, executionOwner); }
    catch (error) { try { child.stdin.end(); } catch {} killChildTree(child.pid); throw error; }
    // 121-K3(34 号文 §13.4 登记项①):Kimi ACP 这一路在 K2a 漏了起跑/收尾两帧。形状照 05/09 逐字
    // 一样(同一个事件名、同一个载荷键),位置也一样 —— 紧跟 activeChildren.set,此刻这条线程对
    // 任何读 activeChildren 的判据来说都已经是「在跑」了,派晚一行就会出现「订阅者算出来还是停着」。
    RUYI_EVENTS.emit('thread.state', { sessionId: session.id });
    // §6.3 指标 a
    onEvent({ type: 'process', state: 'running', pid: child.pid, interactive: true, protocol: 'acp' });
    child.stderr.on('data', chunk => {
      const text = decodeClaudeCliText(chunk, stderrDecodeStream);
      stderrCapture.append(text);
      markActivity();
      if (text.trim()) onEvent({ type: 'stderr', text: redact(text) });
    });
    const reverseContext = {
      session, get config() { return configWithModeNow(session.id, config); }, workingDir, additionalDirectories,
      dataRoot: typeof dataRoot === 'function' ? dataRoot() : (typeof paths !== 'undefined' ? paths.data : ''),
      onEvent: reg.onEvent, reg, state,
    };
    // hunt2-engines#13:ACP 的 $/cancel_request 只撤【一条】反向请求。修前 onCancel 按会话把全部待决权限/提问/计划
    // 一起清掉 —— Kimi 并行两个工具、只撤其中一个时,另一个还在等用户的卡片也被判成拒绝。这里按 ACP 请求 id
    // 记下它在如意这一侧开出的待决(permission_request / ask_user / plan 事件里的 id),撤销时只结算这几条。
    const reverseInterventions = new Map();   // ACP 反向请求 id -> Map(如意待决 id -> 类型)
    const reverseRequestContext = requestMeta => {
      const key = String(requestMeta && requestMeta.requestId);
      const tracked = new Map();
      reverseInterventions.set(key, tracked);
      return {
        key,
        context: {
          ...reverseContext,
          onEvent: event => {
            let opened = null;
            if (event && event.type === 'permission_request' && event.requestId) opened = [String(event.requestId), 'permission'];
            else if (event && event.type === 'ask_user' && event.id) opened = [String(event.id), 'question'];
            else if (event && event.type === 'plan' && event.planId) opened = [String(event.planId), 'plan'];
            if (opened) tracked.set(opened[0], opened[1]);
            reverseContext.onEvent(event);
            // 撤销先于卡片到达(处理器还在等 updateQueue 时就收到 $/cancel_request):卡片一开出来就按撤销结算。
            if (opened && requestMeta && requestMeta.signal && requestMeta.signal.aborted && reg.state === 'running') {
              cancelKimiAcpIntervention(session.id, opened[0], opened[1], 'Kimi cancelled the request');
            }
          },
        },
      };
    };
    rpc = createKimiAcpRpc(child, {
      onLine: line => { markActivity(); onEvent({ type: 'raw_line', line, seq: rawSeq++ }); },
      onNotification: (method, params) => {
        if (method === 'session/update') {
          updateQueue = updateQueue.then(() => emitUpdate(params)).catch(error => {
            onEvent({ type: 'stderr', text: `[Kimi ACP update] ${redact(String(error && error.message || error))}` });
          });
        }
        else if (method === 'elicitation/complete') {
          const id = String(params && params.elicitationId || '');
          if (id) reg.kimiAcpElicitations.delete(id);
          markActivity();
        }
      },
      onRequest: async (method, params, requestMeta) => {
        markActivity();
        // ACP may put tool_call on the wire immediately before request_permission. The notification
        // reducer is serialized so permission handling must wait for that same queue, otherwise the
        // exact toolCallId merge can observe an empty kind/rawInput. No reducer issues a reverse RPC, so
        // awaiting this queue cannot form a cycle.
        await updateQueue.catch(() => {});
        if (method === 'session/request_permission') {
          const permissionTool = params && params.toolCall && typeof params.toolCall === 'object' ? params.toolCall : {};
          const permissionTitle = String(permissionTool.title || '').trim().toLowerCase();
          if ((permissionTitle === 'write' || permissionTitle === 'edit')
            && (permissionTool.kind == null || permissionTool.rawInput == null)) {
            // ACP may place the pending tool_call notification immediately after this reverse RPC in the
            // same stdout batch. Let the parser finish that batch before taking the exact-ID snapshot.
            await new Promise(resolve => setImmediate(resolve));
            await updateQueue.catch(() => {});
          }
        }
        const scoped = reverseRequestContext(requestMeta);
        try {
          if (method === 'session/request_permission') return await answerKimiPermission(params, scoped.context);
          if (method === 'fs/read_text_file' || method === 'fs/write_text_file') return await handleKimiAcpFsRequest(method, params, scoped.context);
          if (method.startsWith('terminal/')) return await handleKimiAcpTerminalRequest(method, params, scoped.context, requestMeta);
          if (method === 'elicitation/create') return await handleKimiAcpElicitation(params, scoped.context, requestMeta);
          throw kimiAcpRequestError(-32601, `Unsupported Kimi ACP reverse request: ${method}`);
        } finally {
          reverseInterventions.delete(scoped.key);
        }
      },
      onCancel: (requestId, method) => {
        markActivity();
        const tracked = reverseInterventions.get(String(requestId));
        if (!tracked) return;
        const note = method === 'elicitation/create' ? 'Kimi cancelled the elicitation'
          : method === 'session/request_permission' ? 'Kimi cancelled the permission request' : 'Kimi cancelled the operation';
        for (const [interventionId, kind] of tracked) cancelKimiAcpIntervention(session.id, interventionId, kind, note);
        tracked.clear();
      },
    });
    reg.abort = () => {
      reg.exited = true;
      clearPendingPermissions(session.id, 'Ruyi turn cancelled');
      clearPendingQuestions(session.id, 'Ruyi turn cancelled');
      clearPendingPlans(session.id, 'Ruyi turn cancelled');
      rpc.cancelReverseRequests(new Error('Ruyi turn cancelled'));
      reg.kimiAcpCleanupPromise = cleanupKimiAcpTerminals(reg);
      if (nativeSessionId) rpc.notify('session/cancel', { sessionId: nativeSessionId });
      setTimeout(() => { if (child && child.exitCode == null) killChildTree(child.pid); }, 1200);
    };
    watchdog = setInterval(() => {
      if (reg.exited || reg.pausePending || Date.now() - reg.lastEventAt <= idleLimitMs) return;
      if (hasPendingPermissionForSession(session.id)) return;   // 128f-⑪:权限挂着豁免(见 04 的 hasPendingPermissionForSession)
      reg.state = 'watchdog-timeout';
      // hunt2-engines#12:与 05 的 Claude 看门狗同一句可见提示 —— 修前这里静默中止,用户只看到回合「被停止」却不知道是谁停的。
      onEvent({ type: 'stderr', text: `[watchdog] turn idle >${Math.round(idleLimitMs / 1000)}s — terminating` });
      reg.abort();
    }, Math.min(5000, Math.max(500, Math.floor(idleLimitMs / 4))));

    const initialized = await rpc.request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'Ruyi Workbench', version: '2.6' },
      clientCapabilities: {
        auth: { terminal: false }, fs: { readTextFile: true, writeTextFile: true }, terminal: true,
        // ACP renamed this field across schema revisions. Advertising both is harmless and
        // keeps current Kimi plus older compatible agents on the native plan-update path.
        plan: {}, planCapabilities: {}, elicitation: { form: {}, url: {} },
      },
    }, 15000);
    session.kimiAcpAgentInfo = initialized && initialized.agentInfo || null;
    session.kimiAcpCapabilities = initialized && initialized.agentCapabilities || null;
    const lifecycle = kimiAcpLifecycle(session.kimiAcpCapabilities, workingDir, additionalDirectories, onEvent);
    let activated;
    if (config.autoResumeClaudeSessions && session.claudeSessionId) {
      nativeSessionId = String(session.claudeSessionId);
      try {
        const restored = await kimiAcpRestoreSession(
          rpc, nativeSessionId, lifecycle, session.kimiAcpCapabilities, reg, onEvent,
          () => updateQueue,
        );
        activated = restored.response;
      } catch (error) {
        if (!kimiAcpUnknownSessionError(error, nativeSessionId)) throw error;
        session.claudeSessionId = null;
        session.injectedIndexHash = null;
        onEvent({ type: 'resume_recovery', reason: 'kimi-session-not-found', automatic: true });
        activated = await rpc.request('session/new', lifecycle, 30000);
        nativeSessionId = String(activated && activated.sessionId || '');
      }
    } else {
      activated = await rpc.request('session/new', lifecycle, 30000);
      nativeSessionId = String(activated && activated.sessionId || '');
    }
    if (!nativeSessionId) throw new Error('Kimi ACP did not return a sessionId');
    reg.nativeSessionId = nativeSessionId;
    session.claudeSessionId = nativeSessionId;
    // 续接闸(05)比的是这里记下的【请求】模型,而不是下面 kimiAcpSyncActualConfig 会写进 claudeSessionModel 的 Kimi 实际模型:
    // config.model 为空(默认模型)时两者永远不等,每回合都会被误判「模型变了」而重置原生会话。
    session.claudeSessionRequestedModel = String(currentClaudeModel || '');
    session.claudeSessionCwd = workingDir;
    session.claudeSessionRouteKey = currentResumeRouteKey;
    session.kimiAcpConfigOptions = activated && Array.isArray(activated.configOptions) ? activated.configOptions : [];
    if (!kimiAcpFindConfigOption(session.kimiAcpConfigOptions, 'mode')) {
      const modesOption = kimiAcpModeOptionFromActivated(activated);
      if (modesOption) session.kimiAcpConfigOptions.push(modesOption);
    }
    kimiAcpSyncActualConfig(state, session, reg, session.kimiAcpConfigOptions);
    await updateQueue.catch(() => {});
    // These values come only from the current activation response/notifications, never from a prior
    // session object. They are sufficient to prove a no-op mode when an older ACP has no setter/options.
    const activatedActuals = {
      mode: kimiAcpActivatedActualConfigValue(activated, 'mode'),
      model: kimiAcpActivatedActualConfigValue(activated, 'model'),
      thinking: kimiAcpActivatedActualConfigValue(activated, 'thinking'),
    };
    await saveSession(session, { executionOwner });
    const applyOption = async (configId, value) => {
      if (value == null || value === '') return;
      const strictMode = configId === 'mode';
      const option = kimiAcpFindConfigOption(session.kimiAcpConfigOptions, configId);
      if (!option || !kimiAcpOptionAdvertises(option, value)) {
        const message = `[Kimi ACP 设置 ${configId}] agent 未广告 requested value；未发送配置`;
        onEvent({ type: 'stderr', text: message });
        // An empty/unknown advertisement cannot prove that the native mode is safe. In particular, do not
        // inherit an old default that might be auto/yolo: mode changes fail closed unless the requested value
        // is explicitly advertised (including the synthesized activated.modes-only option).
        const confirmedActual = kimiAcpFreshActualForOperation(reg, configId, 0, activatedActuals);
        if (strictMode && confirmedActual === String(value)) {
          onEvent({ type: 'stderr', text: `[Kimi ACP 设置 mode] 当前 activation 已明确 actual=${confirmedActual}，未发送 setter` });
          kimiAcpSyncActualConfig(state, session, reg, [{ id: configId, currentValue: confirmedActual }]);
          return;
        }
        if (strictMode) throw new Error(message);
        return;
      }
      let response;
      const configNotificationSeq = Number(reg && reg.kimiAcpConfigActualSeq && reg.kimiAcpConfigActualSeq[configId] || 0);
      try {
        response = await rpc.request('session/set_config_option', { sessionId: nativeSessionId, configId, value }, 15000);
      } catch (error) {
        if (!kimiAcpMethodNotFound(error)) {
          const message = `[Kimi ACP 设置 ${configId}] ${redact(String(error && error.message || error))}`;
          onEvent({ type: 'stderr', text: message });
          if (strictMode) throw new Error(message);
          return;
        }
        const fallbackMethod = configId === 'mode' ? 'session/set_mode' : configId === 'model' ? 'session/set_model' : '';
        if (!fallbackMethod) {
          const message = `[Kimi ACP 设置 ${configId}] set_config_option 不受支持，未执行未声明的 fallback`;
          onEvent({ type: 'stderr', text: message });
          if (strictMode) throw new Error(message);
          return;
        }
        onEvent({ type: 'stderr', text: `[Kimi ACP 设置 ${configId}] set_config_option 不受支持，按 method-not-found 回退 ${fallbackMethod}` });
        try {
          response = await rpc.request(fallbackMethod, {
            sessionId: nativeSessionId,
            ...(configId === 'mode' ? { modeId: String(value) } : { modelId: String(value) }),
          }, 15000);
        } catch (fallbackError) {
          await updateQueue.catch(() => {});
          const current = configId === 'mode'
            ? kimiAcpFreshActualForOperation(reg, configId, configNotificationSeq, activatedActuals)
            : '';
          if (configId === 'mode' && kimiAcpMethodNotFound(fallbackError) && current === String(value)) {
            onEvent({ type: 'stderr', text: `[Kimi ACP 设置 mode] setter 不受支持，但 modes.currentModeId 已确认 requested；沿用 actual` });
            kimiAcpSyncActualConfig(state, session, reg, [{ id: configId, currentValue: current }]);
            return;
          }
          throw fallbackError;
        }
      }
      // A traditional set_mode/set_model often resolves with {} and publishes the actual value in a
      // current_*_update notification. Flush that serialized reducer before deciding whether the setter
      // succeeded; otherwise the previous config option value can win and falsely abort a valid change.
      await updateQueue.catch(() => {});
      const options = kimiAcpStoreConfigOptions(session, response);
      const responseActual = kimiAcpResponseActualConfigValue(response, configId);
      const notificationActual = kimiAcpFreshActualForOperation(reg, configId, configNotificationSeq, {});
      // Never fall back to `options` here: it may be the pre-setter currentValue preserved by a merged
      // descriptor. Only the setter response or a notification from this operation is fresh evidence.
      let actual = responseActual || notificationActual;
      if (actual) kimiAcpSyncActualConfig(state, session, reg, [{ id: configId, currentValue: actual }]);
      if (!actual || actual !== String(value)) {
        const message = `[Kimi ACP 设置 ${configId}] agent actual value 未确认或与 requested 不同，已中止本回合配置`;
        onEvent({ type: 'stderr', text: message });
        if (strictMode) throw new Error(message);
        return;
      }
      if (configId === 'model') { state.model = actual; session.claudeSessionModel = actual; }
      else if (configId === 'mode') { session.kimiAcpMode = actual; kimiAcpObserveNativeMode(reg, actual); }
      else if (configId === 'thinking') session.kimiAcpThinking = actual;
    };
    await applyOption('mode', kimiAcpMode(config.permissionMode));
    await applyOption('model', config.model);
    await applyOption('thinking', ['low', 'medium', 'high', 'max'].includes(config.claudeThinkingEffort) ? config.claudeThinkingEffort : '');
    stopKimiRights = followKimiTurn(reg, { config, session, onEvent, setMode: mode => applyOption('mode', kimiAcpMode(mode)) });
    if (!state.model) state.model = kimiAcpActualConfigValue(session.kimiAcpConfigOptions, 'model') || String(session.claudeSessionModel || '');
    if (state.model) session.claudeSessionModel = state.model;
    stopKimiWireWatch = watchKimiWire(nativeSessionId, reg.onEvent, session.kimiContextStatus && session.kimiContextStatus.contextWindow, reg.kimiAcpWire);

    const prompts = [{ rows: heard, text: fullPrompt, attachments: Array.isArray(attachments) ? attachments : [], nativeSlash: kimiNativeSlashCommand === true }];
    while (prompts.length && reg.state === 'running') {
      const promptItem = prompts.shift();
      const prompt = typeof promptItem === 'string' ? promptItem : String(promptItem && promptItem.text || '');
      const checkpoint = kimiAcpWireCheckpoint(nativeSessionId);
      const usageTickBefore = state.usageTick;
      const promptParts = typeof buildKimiAcpPromptParts === 'function'
        ? await buildKimiAcpPromptParts(prompt, promptItem && promptItem.attachments || [], session.kimiAcpCapabilities, {
          session, config, workingDir, onEvent: reg.onEvent, kimiNativeSlashCommand: Boolean(promptItem && promptItem.nativeSlash),
        })
        : [{ type: 'text', text: prompt }];
      if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.assertSupported(await readConfig(), 'cli');
      asking = { rows: promptItem.rows, said: Infinity }; await tellWords(session, asking.rows);
      const promptFence = executionOwner?.prepareDispatch ? await executionOwner.prepareDispatch() : null;
      const workspaceView = !promptItem?.nativeSlash ? await ThreadWorkspace.view(await ThreadWorkspace.membership(session, workingDir)) : null;
      const outboundParts = Array.isArray(promptParts) && promptParts.length ? promptParts : [{ type: 'text', text: prompt }];
      assertSessionExecutionOwner(session.id, executionOwner);
      if (promptFence) SessionExecutionHooks.assertDispatch(executionOwner, promptFence, true);
      workspaceView?.assert();
      asking.said = kimiAcpSaid(state);
      const response = await rpc.request('session/prompt', {
        sessionId: nativeSessionId,
        prompt: workspaceView ? [{type:'text', text:ThreadWorkspace.notice(workspaceView)}, ...outboundParts] : outboundParts,
      }, 0);
      promptDelivered = true;
      // Notifications can arrive just before/after the prompt result: keep their order, and show the final plan/config first.
      await updateQueue;
      if (response && response.usage && typeof response.usage === 'object') state.turnUsage = response.usage;
      state.stopReason = String(response && response.stopReason || 'end_turn');
      // Kimi sends the prompt response as soon as turn.ended settles, then computes usage asynchronously.
      // Give that authoritative update a short event-driven grace before closing the native session.
      for (let attempt = 0; attempt < 10 && state.usageTick === usageTickBefore && reg.state === 'running'; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 75));
      }
      const wireOutcome = await kimiAcpWireOutcome(nativeSessionId, checkpoint);
      if (wireOutcome && (wireOutcome.reason === 'failed' || wireOutcome.reason === 'blocked')) {
        throw new Error(wireOutcome.error || `Kimi turn ${wireOutcome.reason}`);
      }
      asking = null; if (state.stopReason === 'cancelled') { if (reg.state === 'running') reg.state = 'cancelled'; break; }
      if (state.stopReason === 'refusal') throw new Error('Kimi 拒绝了本次请求');
      if (reg.steerQueue.length) {
        for (const row of kimiAcpTakeSteers(reg, session, onEvent)) {
          prompts.push({ rows: [row], text: `[用户插话] ${row.content}\n\n请在同一会话中结合刚才已完成的工作继续处理这条补充指令。`, attachments: row.attachments || [], nativeSlash: false });
        }
        await saveSession(session, { executionOwner });
      } else reg.acceptingSteer = false;
    }
  } catch (error) {
    state.error = error;
    // 第35波 P2 的索引去重(05 injectedIndexHash)对 Kimi 同样成立:05 在拼 prompt 时就先把 hash 置上了。session/prompt 还没有得到
    // 应答就失败(进程没起来 / initialize、session/new、session/resume 失败 / 设置项中止 / 管道断了 / 看门狗或 Stop 在应答前杀掉进程),
    // Kimi 的原生会话里多半根本没有本回合注入的技能/记忆/编排索引 —— 不清 hash,下回合会因「内容没变」而不再补发,模型从此看不到索引。
    // 与 05 的 Claude 路径同一处理(那边:进程没启动 → 清 hash)。宁可多补发一次(重复无害)也不丢。
    // 例外:Kimi 对 session/prompt 回了 JSON-RPC 错误(额度/鉴权等)= prompt 已送达并进了它的转录,不清。
    const promptReachedAgent = Boolean(error && error.method === 'session/prompt' && error.code !== undefined);
    if (!promptDelivered && !promptReachedAgent) session.injectedIndexHash = null;
  } finally {
    // hunt2-engines#6:循环以 break / throw / 看门狗中止离开时,acceptingSteer 原先还是 true —— 下面的收尾要等好几个
    // await(队列、终端清理、关进程最多 350ms),这期间 /api/steer 仍回 queued:1,然后插话随回合结束被静默丢掉。
    // 一进收尾就关门,晚到的插话拿到 kimiSettling 拒绝(请作为下一条消息发送);已经收下的写进对话。
    if (asking && !(kimiAcpSaid(state) > asking.said)) wordsWereNotRead(asking.rows);   // 问到一半被叫停,它也还没有回应这一句
    if (reg) {
      reg.acceptingSteer = false;
      undelivered = kimiAcpTakeSteers(reg, session, onEvent).length;
      if (undelivered) onEvent({ type: 'stderr', text: `[插话] 这一回合不再调用模型了,${undelivered} 条插话已记入会话,下一条消息时模型会看到` });
    }
    await updateQueue.catch(() => {});
    if (watchdog) clearInterval(watchdog); stopKimiWireWatch(); stopKimiRights();
    if (reg && activeChildren.get(session.id) === reg) {
      clearPendingPermissions(session.id, 'turn ended');
      clearPendingQuestions(session.id, 'turn ended');
      clearPendingPlans(session.id, 'turn ended');
    }
    if (rpc) rpc.cancelReverseRequests(new Error('Kimi ACP turn ended'));
    if (reg && reg.kimiAcpCleanupPromise) await reg.kimiAcpCleanupPromise;
    if (reg) await cleanupKimiAcpTerminals(reg);
    if (child) await closeKimiAcpProcess(child, rpc, nativeSessionId, session.kimiAcpCapabilities, onEvent);
    if (activeChildren.get(session.id) === reg) activeChildren.delete(session.id);
  }

  // 在两次问 Kimi 之间被叫停。什么都还没发生的交给 10 按「已停止」收;已经有回答、或收下过插话的照平常收尾,不然它们都丢了。
  if (state.error?.code === 'STEWARD_TURN_CANCELLED' && !promptDelivered && !undelivered && !asking?.rows.length) throw state.error;
  const wasStopped = Boolean(reg && reg.state !== 'running');
  // ACP 0.37+ emits authoritative used/size after every turn. Only fall back to wire/Server API when an
  // older adapter omitted that update; otherwise starting a separate Web bridge adds latency and can read a
  // stale pre-close snapshot.
  if (nativeSessionId && !state.usage) {
    const measured = await syncKimiSessionUsage(session, config, onEvent).catch(() => null);
    if (measured) state.usage = measured;
  }
  if (state.turnUsage) {
    if (state.usage) state.usage.usage = state.turnUsage;
    else state.usage = {
      usage: state.turnUsage, model: state.model,
      contextEngine: 'agent', contextAgentCliType: 'kimi', contextModel: state.model, source: 'kimi-acp',
    };
  }
  // hunt2-engines#12:用户 Stop(或看门狗)中止后,ACP 子进程被杀,挂着的 session/prompt 以「Kimi ACP process exited」
  // 拒绝 —— 那是中止的【结果】,不是失败原因。修前它被写成失败进了正文;被停的回合只按「已停止」收尾。
  const errorText = state.error && !wasStopped ? friendlyKimiAcpError(state.error) : '';
  stderrCapture.append(decodeClaudeCliText(null, stderrDecodeStream));
  const turnOk = !state.error && !wasStopped, toolCalls = state.toolCalls.map(({ __settled, ...toolCall }) => toolCall);
  await SessionExecutionHooks.endTurn({
    session, message, executionOwner, onEvent, toPage, segments: turnSegments, workingDir, baseline: workspaceTurnBaseline, startedAt: turnStartedAt, traceId: activeTraceId, writer: 'kimi-turn-final',
    who: { engine: 'claude', agentCliType: 'kimi', agentCliLabel, model: state.model || config.model || '' }, source: 'kimi-acp', log: { agentDriver: 'kimi-acp' },
    text: state.assistantText.trim(), thinking: state.thinkingText.trim(), toolCalls, usage: state.usage, usageOf: state.usage && state.usage.usage ? { ...state.usage.usage } : undefined, stderr: stderrCapture.toString().trim(),
    ok: turnOk, stopped: wasStopped, exitCode: turnOk ? 0 : 1, errorClass: turnOk || wasStopped ? undefined : 'kimi_acp_error', error: turnOk || wasStopped ? undefined : redact(errorText).slice(0, 2000),
    idleMs: reg && reg.state === 'watchdog-timeout' ? idleLimitMs : 0, ownTodos: state.planTouched, recovered: Boolean(agentRecoverySummary && kimiNativeSlashCommand !== true),
  });
}
