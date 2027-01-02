'use strict';
// 128d(48 号文 §1):真浏览器件的公共夹具 —— 起假 provider、起隔离家目录的工作台、起无头 Edge/Chrome、
// CDP 客户端(单命令看门狗 ＋ readyState 闸 ＋ 事件订阅)、收尸只杀自己的树。
//
// 为什么要有它:在它之前,每件浏览器测试各自复制一份 CdpClient/startProvider/killTree(27 份,见
// process-safety.static 的 CDP_OWNERS)—— 128c 修「socket 关了静默挂死」与「taskkill /T 撞号」就得改 27 处。
// 新件一律用这里的,不再复制第 28 份。
//
// run-all 的约定:开浏览器的件要拿一个属于自己的 profile 根(107-F9b)。run-all 按件的源码认「开不开浏览器」——
// 源码里有 `--user-data-dir=` 或 require 了本文件。profile 一律建在 os.tmpdir() 下(run-all 装的范围把它指到本件的根)。
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { getFreePort } = require('../free-port.js');
const { stopRuyiTestBrowsers } = require('./browser-cleanup');
const { findBrowserExecutable } = require('./browser-path');
const { killOwnTree } = require('./kill-own-tree');
const { switchLens } = require('./switch-lens');
const { aggregate } = require('./fake-openai-provider');

const ROOT = path.resolve(__dirname, '..', '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const CDP_COMMAND_TIMEOUT_MS = 90000;

function request(port, method, pathname, body, token, timeoutMs = 30000) {
  return new Promise(resolve => {
    const raw = body == null ? '' : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: pathname, method, timeout: timeoutMs,
      headers: {
        ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}),
        ...(token ? { 'x-wcw-token': token } : {}),
      },
    }, response => {
      let text = '';
      response.on('data', chunk => { text += chunk; });
      response.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch { /* non-json */ }
        resolve({ status: response.statusCode, text, json });
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    if (raw) req.write(raw);
    req.end();
  });
}

// 假 provider:`script(ctx)` 决定这一发怎么回。ctx = { body, messages, answered(有 tool 结果), sse, text, toolCall, stop }。
// 不给 script 时每一发都只回一句「好。」。
async function startProvider(port, script) {
  const server = http.createServer(async (req, res) => {
    if ((req.url || '').includes('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"data":[{"id":"fake-model"}]}');
    }
    if (!(req.url || '').includes('/chat/completions')) { res.writeHead(404); return res.end(); }
    req.setEncoding('utf8'); let raw = ''; for await (const chunk of req) raw += chunk;
    let body = {}; try { body = JSON.parse(raw || '{}'); } catch { body = {}; }
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const streaming = body.stream !== false, frames = [];
    res.writeHead(200, { 'content-type': streaming ? 'text/event-stream' : 'application/json', 'cache-control': 'no-cache' });
    const sse = value => { if (!streaming) { frames.push(value); return; } try { res.write('data: ' + JSON.stringify(value) + '\n\n'); } catch { /* client gone */ } };
    const ctx = {
      body, messages,
      answered: messages.some(m => m && m.role === 'tool'),
      sse,
      text: t => sse({ choices: [{ index: 0, delta: { role: 'assistant', content: t }, finish_reason: null }] }),
      toolCall: (name, args, id = 'call_' + name) => {
        sse({ choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: '' } }] }, finish_reason: null }] });
        sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args || {}) } }] }, finish_reason: null }] });
        sse({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] });
      },
      stop: () => {
        sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
        sse({ choices: [], usage: { prompt_tokens: 8, completion_tokens: 4 } });
      },
    };
    try {
      if (typeof script === 'function') await script(ctx);
      else { ctx.text('好。'); ctx.stop(); }
    } catch { /* 脚本自己的错不该让 provider 挂住 */ }
    try { if (streaming) { res.write('data: [DONE]\n\n'); res.end(); } else res.end(JSON.stringify(aggregate(frames, body.model))); } catch { /* client gone */ }
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  return server;
}

// A command had no answer: is the browser gone, does the page hang, or does it only draw no more pictures (then whoever waits for requestAnimationFrame waits for ever)?
async function whyNoAnswer(url) {
  const ask = (params, ms) => new Promise(resolve => {
    const socket = new WebSocket(url), end = word => { clearTimeout(timer); try { socket.close(); } catch { /* gone */ } resolve(word); }, timer = setTimeout(() => end('silent'), ms);
    socket.addEventListener('open', () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params })));
    socket.addEventListener('message', event => { try { if (JSON.parse(String(event.data)).id === 1) end('answers'); } catch { /* not ours */ } });
    socket.addEventListener('error', () => end('closed'));
  });
  const browser = await fetch(new URL(url).origin.replace(/^ws/, 'http') + '/json/version', { signal: AbortSignal.timeout(5000) }).then(r => r.ok, () => false);
  if (!browser) return '浏览器已经没了';
  const page = await ask({ expression: '1' }, 5000);
  if (page !== 'answers') return '浏览器还在，页面不答话(脚本停不下来，或它的进程没了)：' + page;
  const draws = await ask({ expression: 'new Promise(done => requestAnimationFrame(() => done(1)))', awaitPromise: true }, 5000);
  return draws === 'answers' ? '浏览器和页面都还好，是这一句自己没有等到结果' : '页面答话，但不再画新的一帧，等 requestAnimationFrame 的都等不到';
}

class CdpClient {
  constructor(url) { this.url = url; this.nextId = 1; this.pending = new Map(); this.socket = null; this.listeners = new Map(); this.gone = ''; }
  connect() {
    return new Promise((resolve, reject) => {
      this.socket = new WebSocket(this.url);
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
      this.socket.addEventListener('message', event => {
        let message;
        try { message = JSON.parse(String(event.data)); } catch { return; }
        if (message.method) {
          // The process of the page has ended (somebody ended it, or it crashed), the browser lives on: nothing would answer any more. Said at once, not after 90 s.
          if (message.method === 'Inspector.targetCrashed') {
            this.gone = '页面的进程没了（被别人结束，或自己崩溃），浏览器还在';
            for (const pending of this.pending.values()) pending.reject(new Error('CDP: ' + this.gone));
            this.pending.clear();
          } else if (message.method === 'Inspector.targetReloadedAfterCrash') this.gone = '';
          for (const fn of this.listeners.get(message.method) || []) { try { fn(message.params || {}); } catch { /* listener */ } }
          return;
        }
        if (!message.id || !this.pending.has(message.id)) return;
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message || 'cdp error'));
        else pending.resolve(message.result || {});
      });
      this.socket.addEventListener('close', () => {
        for (const pending of this.pending.values()) pending.reject(new Error('CDP socket closed'));
        this.pending.clear();
      });
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  // 重载算完成 = 新的那一页画出来了。在那以前是旧页面在答话,而它早就「就绪」了:下一句问的是旧页面,再下一句就落在还没画的新页面上。
  // 新页面 5 秒还没来(测试自己拦着它)就照常往下走,由测试自己去等。
  async reload(params, timeoutMs) {
    await this.send('Runtime.evaluate', { expression: 'window.__pageBefore = true' }).catch(() => {});
    const answer = await this.send('Page.reload', params, timeoutMs, true);
    for (const until = Date.now() + 5000; Date.now() < until; await sleep(25)) {
      const here = await this.send('Runtime.evaluate', { expression: "!window.__pageBefore && !!document.body && document.readyState !== 'loading'", returnByValue: true }, 5000).catch(() => null);
      if (here?.result?.value === true) break;
    }
    if (this.gone) throw new Error('CDP: ' + this.gone + '：Page.reload');
    return answer;
  }
  // 单命令看门狗(36 号文 §5.2):无头浏览器偶发中途整个没了,没有这只狗 evaluate 会永远挂着。
  send(method, params = {}, timeoutMs = CDP_COMMAND_TIMEOUT_MS, plain = false) {
    if (method === 'Page.reload' && !plain) return this.reload(params, timeoutMs);
    if (this.gone && !/^Page\.(?:reload|navigate)$/.test(method)) return Promise.reject(new Error('CDP: ' + this.gone + '：' + method));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        const about = method + (params.expression ? ' ' + String(params.expression).replace(/\s+/g, ' ').slice(0, 160) : '');
        whyNoAnswer(this.url).then(why => reject(new Error('CDP 命令超时(' + timeoutMs + ' ms):' + about + ' —— ' + why)));
      }, timeoutMs);
      const settle = fn => value => { clearTimeout(timer); fn(value); };
      this.pending.set(id, { resolve: settle(resolve), reject: settle(reject) });
      // 128c:socket 已关时 WebSocket.send() 按规范静默丢弃 —— 当场拒绝,带上方法名。
      if (!this.socket || this.socket.readyState !== 1) { const p = this.pending.get(id); this.pending.delete(id); (p ? p.reject : reject)(new Error('CDP socket not open (readyState=' + (this.socket ? this.socket.readyState : 'none') + '): ' + method)); return; }
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression, awaitPromise = true) {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'evaluate failed');
    }
    return result.result && result.result.value;
  }
  close() { try { this.socket && this.socket.close(); } catch { /* ignore */ } }
}

async function waitForHttp(port, method, pathname, predicate, token, attempts = 300) {
  for (let i = 0; i < attempts; i++) {
    const result = await request(port, method, pathname, null, token);
    if (result && predicate(result)) return result;
    await sleep(80);
  }
  return null;
}

// 129j:等浏览器把调试目标挂出来。**失败时必须说得出为什么** ——
// 修前它只回 null,调用方打一句「CDP target unavailable」就抛,于是全量里这一类红
// (129b 的 action-feedback.browser、129i 的 boot-failure-kind.browser,签名一字不差)
// **永远查不下去**:浏览器是死了?端口没起来?起来了但页面没开出来?三种修法完全不同,而日志一个字都没有。
// 与 129 波给 run-all 补的「它是怎么死的」同一条治法:把现场留下来,不靠猜。
// 返回 { target } 或 { target: null, why } —— why 是一行可读诊断,调用方原样打出去。
async function waitForTarget(debugPort, appUrl, child) {
  let lastHttp = 'never-responded';   // /json/list 到底回没回过
  let seen = [];                      // 最后一次看到的目标清单(类型 + url 前 60 字)
  let exitedAt = -1;                  // 第一次看见启动器进程退出的轮次(-1 = 还没退)
  // Windows 上 msedge.exe/chrome.exe 的【启动器】进程会立刻退出(exitCode=0),真正的浏览器是它另起的
  // 一个脱离子进程,稍后才把远程调试端口绑上。所以「启动器退了」不等于「没起来」—— 退后再宽限一段,
  // 让 /json/list 有机会回话;只有宽限期内始终 never-responded 才算真死。(清理走 stopRuyiTestBrowsers
  // 按 user-data-dir 杀,不依赖这个已退的启动器句柄。)
  const EXIT_GRACE = 40;              // 退出后再等 40 × 50 ms = 2 s
  for (let i = 0; i < 300; i++) {
    const result = await request(debugPort, 'GET', '/json/list');
    if (result) {
      lastHttp = `status=${result.status === undefined ? '?' : result.status}`;
      const targets = Array.isArray(result.json) ? result.json : [];
      seen = targets.slice(0, 6).map(t => `${t && t.type}:${String((t && t.url) || '').slice(0, 60)}`);
      const target = targets.find(item => item.type === 'page' && String(item.url || '').startsWith(appUrl));
      if (target && target.webSocketDebuggerUrl) return { target };
    }
    if (child && child.exitCode !== null) {
      if (exitedAt < 0) exitedAt = i;
      // 启动器退了但 /json/list 一度回过话 —— 说明真浏览器在起,继续等目标出现,别误判成死。
      const gaveEnoughGrace = i - exitedAt >= EXIT_GRACE;
      if (gaveEnoughGrace && lastHttp === 'never-responded') {
        return { target: null, why: `浏览器进程已退出(exitCode=${child.exitCode}, signal=${child.signalCode || '无'}) —— 不是慢,是没起来;等了 ${i * 50} ms,/json/list ${lastHttp}` };
      }
    }
    await sleep(50);
  }
  const alive = child ? (child.exitCode === null ? '进程还活着(= 慢,不是死)' : `进程已退(exitCode=${child.exitCode})`) : '没拿到进程句柄';
  return {
    target: null,
    why: `等满 15000 ms 仍没有指向 ${appUrl} 的 page 目标;${alive};/json/list ${lastHttp};`
      + `最后看到的目标: ${seen.length ? seen.join(' | ') : '(一个都没有)'}`,
  };
}

// 首屏就绪:config 到了、外框在、视角分段钮已绑上。
const READY = `(() => {
  if (!window.state || !window.state.status || !window.state.config || !window.state.config.configSchema) return null;
  if (!document.getElementById('railList') || !document.getElementById('appFrame')) return null;
  const button = document.querySelector('#lensSeg [data-lens]');
  if (!button || typeof button.onclick !== 'function') return null;
  return { ready: true };
})()`;

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') killOwnTree(child);
    else child.kill('SIGKILL');
  } catch { /* already exited */ }
}

// 起一整套:假 provider ＋ 工作台(隔离家目录、随机端口)＋ 无头浏览器 ＋ CDP。
//   opts.prefix     临时根前缀(必须以 ruyi- 开头 —— run-all 的全局收尸按这个认测试浏览器)
//   opts.config     叠在基础配置上的键(基础配置:假 provider、管家开、onboarding 已完成、includeWorkbenchMcp 关)
//   opts.provider   假 provider 的脚本(见 startProvider)
//   opts.width/height 窗口尺寸(默认 1280×900)
//   opts.prepare    浏览器起来之前调一次:async ({ request, token, work, home, appPort }) => {}(建线程、跑回合)
//   opts.waitForTool name of a tool of a component. A turn never waits long for a component, it begins without its tools; on a busy computer
//                   that is the first turn of a test. With this the page opens only when a turn is offered the tool.
//   opts.ok         断言函数(夹具自己的前置步骤也记成 PASS/FAIL 行)
//   opts.serverEnv  叠在工作台子进程环境上的键(128f-③:测试口 WCW_TEST_* 与 TMP 之类;家目录那几个键不许覆盖)
//   opts.workbenchRoot optional packaged Windows workbench root; requires its bundled Node and server.
//   opts.nodeExe    another Node for that root (speed-moments.js: the workbench folder of a checkout has none of its own).
//   opts.beforeServe optional isolated data seeding before the provider/server start.
//   opts.evidenceObserver optional test-only observations; post-ownership callbacks must not throw.
async function startBrowserFixture(opts = {}) {
  // There are two looks (public/js/look.js), and a test stands on one of them: it says which, instead of taking the one that is the default just now.
  // newLook: undefined, written down, is a test of the default itself.
  if (!Object.hasOwn(opts.config || {}, 'newLook')) throw new Error('say on which look this test stands: config: { newLook: true } or { newLook: false }');
  const ok = typeof opts.ok === 'function' ? opts.ok : () => {};
  const prefix = String(opts.prefix || 'ruyi-bfx-');
  if (!prefix.startsWith('ruyi-')) throw new Error('fixture prefix must start with ruyi- (run-all reaps test browsers by it)');
  const width = opts.width || 1280;
  const height = opts.height || 900;
  let workbench = WB;
  let node = process.execPath;
  if (opts.workbenchRoot !== undefined) {
    if (!path.isAbsolute(opts.workbenchRoot)) throw new Error('packaged workbench root must be absolute');
    workbench = fs.realpathSync(opts.workbenchRoot);
    node = opts.nodeExe || path.join(workbench, 'runtime', 'node', 'node.exe');
    for (const file of [node, path.join(workbench, 'app', 'server.js')]) {
      if (!fs.statSync(file).isFile()) throw new Error('missing packaged fixture input: ' + file);
    }
  }
  const appPort = await getFreePort();
  const providerPort = await getFreePort();
  const debugPort = await getFreePort();
  const root = fs.mkdtempSync(path.join(opts.beforeServe ? fs.realpathSync(os.tmpdir()) : os.tmpdir(), prefix));
  const home = path.join(root, 'home');
  const work = path.join(root, 'work');
  const profile = path.join(root, 'profile');
  for (const dir of [home, work]) fs.mkdirSync(dir, { recursive: true });
  const config = {
    configSchema: 12,
    activeProvider: 'fake',
    engineMode: 'interactive',
    permissionMode: 'default',
    theme: 'dark',
    locale: 'zh-CN',
    defaultWorkspace: work,
    includeWorkbenchMcp: false,
    autoImportClaudeCodeMcp: false,
    stewardEnabledV1: true,
    stewardPollMs: 120000,
    stewardVisitIdleMinutes: 60,
    onboarding: { completedAt: '2026-09-13T00:00:00.000Z', version: 1, skipped: false },
    providers: [{
      id: 'fake', label: 'Fake', type: 'openai-compat',
      baseUrl: `http://127.0.0.1:${providerPort}`, apiKey: 'browser-fixture-auth-only', model: 'fake-model',
      models: [{ id: 'fake-model', label: 'Fake' }],
    }],
    ...(opts.config || {}),
  };
  for (const [k, v] of Object.entries(opts.config || {})) if (v === undefined) delete config[k];
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config), 'utf8');

  const fx = {
    root, home, work, profile, appPort, providerPort, debugPort, token: '',
    provider: null, server: null, browser: null, cdp: null,
    exceptions: [], consoleErrors: [],
    request: (method, pathname, body, timeoutMs) => request(appPort, method, pathname, body, fx.token, timeoutMs),
  };
  fx.close = async ({ keepRoot = false } = {}) => {
    if (fx.cdp) fx.cdp.close();
    opts.evidenceObserver?.cleanup(fx, 'browser');
    killTree(fx.browser);
    try { stopRuyiTestBrowsers(profile); } catch { /* best effort */ }
    opts.evidenceObserver?.cleanup(fx, 'server');
    killTree(fx.server);
    opts.evidenceObserver?.cleanup(fx, 'provider');
    if (fx.provider) await new Promise(resolve => fx.provider.close(resolve));
    await sleep(300);
    if (!keepRoot) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* windows 句柄 */ } }
  };

  opts.evidenceObserver?.beforeStart(fx);
  if (typeof opts.beforeServe === 'function') await opts.beforeServe(fx);
  let offered = opts.waitForTool ? [] : null;   // while it is an array the model only says "ready" and notes which tools it was given
  fx.provider = await startProvider(providerPort, !offered ? opts.provider : ctx => {
    if (!offered) return opts.provider(ctx);
    offered.push(...(ctx.body.tools || []).map(tool => tool.function?.name)); ctx.text('ready'); ctx.stop();
  });
  opts.evidenceObserver?.provider(fx);
  const serve = () => cp.spawn(node, ['app/server.js', 'serve', '--port', String(appPort)], {
    cwd: workbench,
    env: { ...process.env, ...(opts.serverEnv || {}), RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, HOME: home, USERPROFILE: home },
    windowsHide: true, stdio: 'ignore',
  });
  const readToken = () => { try { return JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')).token || ''; } catch { return ''; } };
  fx.server = serve();
  opts.evidenceObserver?.child('server', fx.server, { stdio: 'ignore' });
  // 服务突然没了,再开起来;页面一直开着。between 在它不在的时候跑。
  fx.restart = async (between = async () => {}) => {
    const gone = new Promise(resolve => fx.server.once('exit', resolve)); killTree(fx.server); await gone;
    await between(); fx.server = serve();
    const back = await waitForHttp(appPort, 'GET', '/health', result => result.status === 200);
    // 新的 token 可能比 /health 晚写出来一点:拿着旧的去发,每一发都是 403。
    const old = fx.token; for (let i = 0; i < 50 && (fx.token = readToken() || old) === old; i++) await sleep(100);
    return Boolean(back);
  };
  const up = await waitForHttp(appPort, 'GET', '/health', result => result.status === 200);
  ok(Boolean(up), 'F0 工作台起来了');
  if (!up) throw new Error('workbench did not start');
  for (let i = 0; i < 80 && !fx.token; i++) {
    fx.token = readToken();
    if (!fx.token) await sleep(100);
  }
  ok(Boolean(fx.token), 'F0b runtime token 可读');
  try {
    if (offered) {
      for (const end = Date.now() + 90000; !offered.includes(opts.waitForTool) && Date.now() < end; await sleep(2000)) {      // not more often: 120 turns an hour are allowed, and the test itself needs some
        offered.length = 0;
        const sessionId = (await fx.request('POST', '/api/sessions', { title: 'warm up', cwd: work })).json?.session?.id;
        await fx.request('POST', '/api/chat/stream', { sessionId, message: 'ready?', cwd: work }, 60000);
        await fx.request('DELETE', '/api/sessions/' + sessionId);
      }
      ok(offered.includes(opts.waitForTool), 'F0t the component is there: ' + opts.waitForTool);
      offered = null;
    }
    if (typeof opts.prepare === 'function') await opts.prepare(fx);
  } catch (error) { await fx.close({ keepRoot: true }); throw error; }   // nobody has got fx yet who could close it

  const executable = findBrowserExecutable();
  ok(Boolean(executable), 'F0c 找到 Edge/Chrome');
  if (!executable) throw new Error('browser unavailable');
  const appUrl = `http://127.0.0.1:${appPort}/`;
  fx.browser = cp.spawn(executable, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--force-device-scale-factor=1', `--window-size=${width},${height}`,
    // 130:件自己要的额外开关(麦克风件要 --use-fake-device-for-media-stream ＋ --use-fake-ui-for-media-stream);
    // 放这里而不是各自复制一份 CdpClient —— 那正是本夹具存在的理由。
    ...(Array.isArray(opts.browserArgs) ? opts.browserArgs.map(String) : []),
    '--remote-debugging-port=' + debugPort, '--user-data-dir=' + profile, appUrl,
  ], { windowsHide: true, stdio: 'ignore' });
  opts.evidenceObserver?.child('browser', fx.browser, { stdio: 'ignore' });
  // 129j:失败时把 why 打出来再抛 —— 「CDP target unavailable」这七个字什么都没说,
  // 而这一类红在并行全量里反复出现(129b/129i 各一次,签名一字不差)。
  const found = await waitForTarget(debugPort, appUrl, fx.browser);
  const target = found.target;
  if (!target) console.log(`FIXTURE-DIAG ${found.why}`);   // 前缀要能被 run-all 的 failLines 收走(/^[A-Z0-9]+-DIAG/)
  ok(Boolean(target), 'F0d 浏览器 target 可连');
  if (!target) throw new Error('CDP target unavailable: ' + found.why);
  fx.cdp = new CdpClient(target.webSocketDebuggerUrl);
  await fx.cdp.connect();
  // 页面上的未捕获异常与 console.error 一律记下来 —— 「渲染出来了」不等于「没在后台炸」。
  fx.cdp.on('Runtime.exceptionThrown', p => {
    const d = p.exceptionDetails || {};
    fx.exceptions.push(String((d.exception && d.exception.description) || d.text || 'exception').split('\n')[0].slice(0, 240));
  });
  fx.cdp.on('Runtime.consoleAPICalled', p => {
    if (p.type !== 'error') return;
    fx.consoleErrors.push((p.args || []).map(a => a.value !== undefined ? String(a.value) : (a.description || a.type)).join(' ').slice(0, 240));
  });
  await fx.cdp.send('Page.enable');
  await fx.cdp.send('Runtime.enable');
  await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  fx.evaluate = expression => fx.cdp.evaluate(expression);
  fx.waitForEval = async (expression, attempts = 800) => {
    for (let i = 0; i < attempts; i++) {
      try {
        const value = await fx.cdp.evaluate(expression);
        if (value) return value;
      } catch (error) {
        if (String(error && error.message).indexOf('CDP') >= 0) throw error;
      }
      await sleep(40);
    }
    return null;
  };
  fx.resize = async (w, h) => {
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(500);
    return fx.cdp.evaluate('({ w: document.documentElement.clientWidth, h: document.documentElement.clientHeight })');
  };
  // 真键盘:rawKeyDown/keyUp(带 char 的键再补一个 char 事件)。modifiers: 8=Shift。
  fx.key = async (key, { code = key, keyCode = 0, modifiers = 0, text = '' } = {}) => {
    await fx.cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers });
    if (text) await fx.cdp.send('Input.dispatchKeyEvent', { type: 'char', text, modifiers });
    await fx.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers });
  };
  fx.tab = (shift = false) => fx.key('Tab', { keyCode: 9, modifiers: shift ? 8 : 0 });
  fx.enter = () => fx.key('Enter', { keyCode: 13, text: '\r' });
  fx.escape = () => fx.key('Escape', { keyCode: 27 });
  // 重新载入,等到新的那一页听得见点击为止(旧的那一页还在时 READY 也是真的,所以先做个记号)。
  fx.reload = async () => {
    await fx.cdp.evaluate('(window.__oldPage = true, location.reload(), true)');
    if (!await fx.waitForEval(`window.__oldPage ? null : ${READY}`)) throw new Error('the page did not get ready after the reload');
  };
  fx.setLens = lens => switchLens(fx, lens);
  fx.screenshot = async (clip) => {
    const shot = await fx.cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
    return Buffer.from(shot.data || '', 'base64');
  };
  // A target can advertise appUrl while its committed document is still about:blank.
  // Explicit navigation binds readiness to the application document itself.
  try {
    // The page loads more than the 250 resources that the browser notes by default: tests that ask which requests were made would see none of the later ones.
    await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: 'performance.setResourceTimingBufferSize(10000)' });
    const navigation = await fx.cdp.send('Page.navigate', { url: appUrl });
    if (navigation.errorText) throw new Error('Browser navigation failed: ' + navigation.errorText);
  } catch (error) {
    try { await fx.close({ keepRoot: true }); } catch (cleanupError) { error.cleanupError = cleanupError; }
    throw error;
  }
  ok(Boolean(await fx.waitForEval(READY)), 'F0e 首屏就绪');
  return fx;
}

module.exports = { startBrowserFixture, startProvider, CdpClient, request, waitForHttp, waitForTarget, READY, sleep, WB, ROOT };
