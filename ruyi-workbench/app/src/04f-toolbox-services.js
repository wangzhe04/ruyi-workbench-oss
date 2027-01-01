// ── 04f · ruyi-toolbox 服务类组件:拉起、探活、接成能力端点、回收 ─────────────────────────────────────────
// 用户 2026-09-21:「如意启动时自动探测本机上是否有这个 asr shim,有的话自动拉起并自动配置好,开箱即用」,
// 随后扩成「toolbox 下的都是这样」。对接面只有 ruyi-toolbox 仓的 docs/00-component-registry.md;登记文件的读取与
// 校验住 04(scanToolboxComponents),MCP 类组件也在 04 并进外部 MCP 清单 —— 本模块只管 kind:'service'。
// 这是 26 号文 114d 后半(「本地 HTTP 助手进程」管理器)的落地,形状比当时写的更一般:不再是 provider 上的
// localCommand 字段,而是一份住在用户主目录下的登记文件 —— 命令【只来自磁盘】,没有任何 HTTP 途径写它。
//
// 纪律:
//   ① 绝不阻塞启动。startServer 里 void 调用;探活用 toolboxSend(异步),拉起用 spawn(异步),一发 spawnSync 都没有
//      (128f-⑬ 的教训:同步探测会把整个服务钉住)。进程退出那一刻的收尾也走 killChildTree(发出去就算,不等它)—— 那时已经没有请求要服务了。
//   ② 已经有人起好了就不起第二个:端口上站着的 /health 回 component 对得上、而且那个进程和如意是同一个 Windows 账户的 → 直接用
//      (owned:false,退出时也不杀它)。问不出是谁的就不用它,自己另起一个。
//      自己起的那个第一次答话时也问一遍:它还在加载的那几秒里,端口可能已经被别人拿走。是别人的就收掉它,换一个空闲端口再起一次。
//   ③ 端口被【别人】占了 → 另挑空闲端口经 portEnv 告诉组件。component 对不上的端口绝不配成端点。
//   ④ 不经 shell、不拼接参数、不展开变量;windowsHide;stdin 忽略;stderr 只留尾巴给设置页看,不进日志正文。
//   ⑤ 自动选成语音识别端点【每个组件只发生一次】(config.toolbox.seen),且只在用户还没配过语音识别时;
//      用户后来关掉或换走,绝不再替他选回来。已经配了别的 → 只列为候选。
//   ⑥ 自动生成的服务商 id 一律 `toolbox-<id>`,这个前缀归自动发现所有:组件被停用／卸载,条目跟着撤。
//      组件只是【这次没起来】不撤条目 —— 否则一次偶发失败就会把用户的语音识别选择永久清掉(⑤ 不会再选回来)。
//   ⑦ 每次拉起／接管／失败／停止都记审计日志(组件 id、pid、端口、结果),不是悄悄的。
// 约定 §2.2 第 4 条:健康轮询 ≤ 20 秒。测试口 WCW_TEST_TOOLBOX_HEALTH_DEADLINE_MS 把窗口缩短(toolbox-discovery I3 的
// 「起来了却永不答 /health」不必真等 20 秒);产品里恒为 20 s。
const TOOLBOX_HEALTH_DEADLINE_MS = (() => {
  const raw = Number(process.env.WCW_TEST_TOOLBOX_HEALTH_DEADLINE_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 20000;
})();
const TOOLBOX_HEALTH_POLL_MS = 400;
const TOOLBOX_PROBE_TIMEOUT_MS = 1500;
const TOOLBOX_STDERR_TAIL = 2000;
const toolboxServices = new Map();          // id → { component, state, port, owned, child, pid, error, stderrTail, starting, stopping, startedAt, program }

function toolboxProviderId(componentId) { return 'toolbox-' + componentId; }

// 'ours' = 端口上站着的就是这个组件;'other' = 有人报了【别的】组件名;'busy' = 有人占着、说不清是谁(可能就是它:正忙、还在加载);'down' = 端口空着。
async function toolboxAsk(port, healthPath, componentTag, seen = {}) {
  try {
    const res = await toolboxSend(new URL('http://127.0.0.1:' + port + healthPath), { method: 'GET', signal: AbortSignal.timeout(TOOLBOX_PROBE_TIMEOUT_MS) });
    const text = (await res.text()).slice(0, 262144);
    const body = safeJsonParse(text, null);
    if (res.ok && body && typeof body === 'object' && body.component === componentTag) { seen.version = body.version; return 'ours'; }
    return typeof body?.component === 'string' && body.component && body.component !== componentTag ? 'other' : 'busy';
  } catch { return ''; }
}
// 没人答的时候,端口空不空要自己监听一下才知道。等组件起来的那段不许用它(只用 toolboxAsk):组件恰好在那一瞬间去监听,
// 拿到的就是「端口被占」,当场退出 —— 占着的正是我们自己。忙的电脑上几十次里就有一次「没有启动成功」。
async function toolboxProbe(port, healthPath, componentTag, seen) {
  return await toolboxAsk(port, healthPath, componentTag, seen) || ((await toolboxPortFree(port)) ? 'down' : 'busy');
}
function toolboxListenOnce(port) {
  return new Promise(resolve => {
    const probe = http.createServer();
    probe.once('error', () => resolve(0));
    probe.listen(port, '127.0.0.1', () => { const got = probe.address().port; probe.close(() => resolve(got)); });
  });
}
// ── 端口上答话的是谁家的 ──
// 端口是整台电脑共用的,/health 谁都能看、谁都能照着答:名字对得上什么也证明不了。所以接管一个不是我们起的程序之前,
// 先问 Windows:在这个端口上监听的是哪个进程,它和如意是不是同一个账户。监听的可以不止一个(0.0.0.0 和 127.0.0.1 各一个),
// 要每一个都是。前后各看一遍监听的是谁:中间换了人就不算。回进程号 = 是我们账户的;-1 = Windows 说不是;0 = 问不出来(超时、PowerShell 被禁用)。
// 只用 Windows 自带的那两个模块,并且指名装入:让 PowerShell 自己去找命令,它头一次会把电脑上装的模块全分析一遍,装得多的要几十秒,
// 这里就问不出来了。只用 cmdlet,不调 .NET 方法:受限语言模式的电脑上也问得出来。环境只给最少的:别的 PowerShell 留下的 PSModulePath 会让它找错模块。
// 接管或起一次问一次;之后只看那个进程还在不在(见 toolboxPidAlive)。别的系统上照旧只认名字(回自己的 pid,永远「还在」)。
// 谁在监听,问 netstat(0.1 秒)。CIM 里说同一件事的那个类每问一次都把整台电脑的连接走一遍,两千多条时一次要 5 秒,修前一趟问两次:
// 组件早就答话了,十几秒后才算起来(2027-01-01 实测)。netstat 用不了的电脑上照旧问它。
// child:我们刚起的那个进程,还在跑。监听的就是它自己时不必再问账户;venv 的 python 是它的子进程,照旧要问。
const TOOLBOX_OWNER_TIMEOUT_MS = 20000, TOOLBOX_LISTENING_TIMEOUT_MS = 5000;
const TOOLBOX_OWNER_HEAD = `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; $PSModuleAutoLoadingPreference = 'None'
Import-Module Microsoft.PowerShell.Utility, CimCmdlets
function Listening { @(Get-CimInstance -Namespace root/StandardCimv2 -ClassName MSFT_NetTCPConnection -Filter 'LocalPort=PORT AND State=2' | Where-Object { '127.0.0.1', '0.0.0.0', '::', '::ffff:127.0.0.1' -contains $_.LocalAddress } | ForEach-Object { $_.OwningProcess } | Sort-Object -Unique) }
function Account($id) { (Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId=' + $id) | Invoke-CimMethod -MethodName GetOwnerSid).Sid }
$mine = Account $PID; $first = @(FIRST)
if (-not $mine) { exit 3 }
if (-not $first.Count) { exit 4 }
foreach ($id in $first) { if ((Account $id) -ne $mine) { exit 4 } }`;
const TOOLBOX_OWNER_SCRIPT = (port, listening) => TOOLBOX_OWNER_HEAD.replace('PORT', String(Number(port))).replace('FIRST', listening ? listening.map(Number).join(', ') : 'Listening')
  + (listening ? '' : "\nif (($first -join ',') -ne (@(Listening) -join ',')) { exit 4 }") + "\n'own ' + $first[0]";
// 只用 Windows 自己文件夹里的程序,环境只给最少的。回 { error, text, whole }。whole:它说的话读完了 —— 如意正忙、超时那一刻它已经正常退出时,
// Node 会扔掉没读的那半截,却不报错。
async function toolboxAskWindows(program, args, timeout) {
  if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.admitHelper) WorkDataMaintenanceHooks.admitHelper();
  const windows = process.env.SystemRoot || 'C:\\Windows', system = path.join(windows, 'System32'), env = { SystemRoot: windows, WINDIR: windows, PATH: system, PSModulePath: path.join(system, 'WindowsPowerShell', 'v1.0', 'Modules') };
  for (const key of ['SystemDrive', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'ProgramData', 'ProgramFiles']) if (process.env[key]) env[key] = process.env[key];
  return new Promise(resolve => {
    const child = cp.execFile(path.join(system, program), args, { cwd: system, env, windowsHide: true, timeout, encoding: 'latin1', maxBuffer: 32 * 1024 * 1024 }, (error, stdout) => resolve({ error, text: String(stdout || ''), whole: child.stdout?.readableEnded === true }));
    if (typeof WorkDataMaintenanceHooks !== 'undefined' && WorkDataMaintenanceHooks.trackChild) WorkDataMaintenanceHooks.trackChild(child);
  });
}
// 在这个端口上听本机的那几个进程号(从小到大);null = netstat 说不出来。状态那一栏的词各语言不同,不认它:只有监听的那一行对端端口是 0。
function toolboxListeningRows(text, port) {
  const rows = String(text).split(/\r?\n/).map(line => /^\s*TCP\s+(\S+):(\d+)\s+\S+:(\d+)\s.*?(\d+)\s*$/.exec(line)).filter(Boolean);
  if (!rows.length) return null;
  return [...new Set(rows.filter(row => Number(row[2]) === Number(port) && row[3] === '0' && ['127.0.0.1', '0.0.0.0', '[::]', '[::ffff:127.0.0.1]'].includes(row[1])).map(row => Number(row[4])))].sort((a, b) => a - b);
}
async function toolboxListening(port) {
  // 半截的单子不算:少掉的可能正是别人那一行。这台电脑不许起它(权限、AppLocker)也算说不出来;维护开始了那一种照旧往外抛。
  const said = await toolboxAskWindows('netstat.exe', ['-ano'], TOOLBOX_LISTENING_TIMEOUT_MS).catch(error => { if (String(error?.syscall || '').startsWith('spawn')) return null; throw error; });
  return !said || said.error || !said.whole ? null : toolboxListeningRows(said.text, port);
}
async function toolboxAskAccount(port, listening) {
  const { error, text } = await toolboxAskWindows(path.join('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', TOOLBOX_OWNER_SCRIPT(port, listening)], TOOLBOX_OWNER_TIMEOUT_MS);
  const said = /^own (\d+)\s*$/.exec(text);
  return !error && said ? Number(said[1]) : error?.code === 4 ? -1 : 0;
}
async function toolboxOwnListener(port, child = 0) {
  if (process.platform !== 'win32') return process.pid;
  const first = await toolboxListening(port);
  if (!first) return toolboxAskAccount(port, null);
  if (!first.length) return -1;
  if (first.length === 1 && first[0] === child) return child;
  const whose = await toolboxAskAccount(port, first);
  if (whose <= 0) return whose;
  const again = await toolboxListening(port);
  return !again ? toolboxAskAccount(port, null) : again.join() === first.join() ? whose : -1;
}
// 接管来的那个进程还在 = 端口还是它的。不在了,下一个在那里答话的就得从头问起。别的账户的进程问不动(EPERM),也算不在。
function toolboxPidAlive(pid) { if (!(pid > 0)) return false; try { process.kill(pid, 0); return true; } catch { return false; } }
// 进程号会被重新发给别的程序,所以平时也隔几秒看一眼,而不是等到下一段录音才看。
function toolboxWatchAdopted(entry) {
  clearInterval(entry.watch);
  entry.watch = setInterval(() => { if (!entry.owned && toolboxPidAlive(entry.listener)) return; clearInterval(entry.watch); entry.listener = 0; }, 5000);
  entry.watch.unref?.();
}
async function toolboxPortFree(port) { return (await toolboxListenOnce(port)) === port; }
async function toolboxFreePort() { return toolboxListenOnce(0); }

// 整棵树:Windows 上 venv 的 python.exe 是个启动器,真正的解释器是它的子进程 —— 只 kill 启动器会留下孤儿(还占着显存)。
// 走查 W1·F12:收尸一律走 04 的 killChildTree(128i:按创建时间只认自己的子孙,动手前核启动时间;发出去就算,服务正在退出时也能跑完),
// 不再自己 `taskkill /PID /T /F`(/T 按父号认子孙,父号过期撞号会带走别人的树 —— 128i 把其余 14 处调用点都换掉了,这一处当时漏了)。
// 也不再接一句立即的 child.kill():Windows 上它会在 killChildTree 的 PowerShell 做进程表快照之前先把根杀掉,孙辈就认不出来了(ROOT-GONE)。
// 进程退出那一刻的收尾同样走它(同步 / 异步没有区别,所以不再有 sync 形参)。
function toolboxKillTree(child) {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode) return;
  killChildTree(child.pid);
}

// ── 录音只留在这台电脑上(155 号文 §4.3)──
// 发送前保护开着时,03a 的闸在每一次发送前问这里:这个地址是不是一个【正在跑的、声明了东西不出这台电脑】的组件。
// 都要成立,少一条就不发:地址就是它自己的端口(不认名字,不认别的本机程序 —— 本机地址本身什么也证明不了,本机程序照样能转发);
// 它在跑;跑着的程序和现在的登记是同一份(声明跟着程序走:登记换成了新版、或只改了声明,而旧程序还在跑,旧程序没说过这话);声明是「不外传」。
// 两份登记可以写同一个端口、同一个程序,所以这个端口上的每一份都得这样声明。
// 记着的状态不等于此刻谁在听(识别程序死了、启动器还在,端口已被别的程序拿走):每次发送前先问一声 /health,名字和版本都对才发,
// 而且只用这一条连接接着发 —— 答话的和收录音的是同一个程序;它答完就挂断的话不另连,下一个来接的没被问过。没答上来也不发。
const TOOLBOX_CONFIRM_TIMEOUT_MS = 5000;
// 接管来的不是我们起的,登记里的话说明不了它:保护开着时从不算在内,ensure 会另起自己的那个。
function toolboxProgram(component) { return JSON.stringify([component.id, component.version, component.run, component.service.component, component.rules.sendsOut]); }
const toolboxChildAlive = entry => Boolean(entry.child && entry.child.exitCode === null && !entry.child.signalCode);
function toolboxLocalRecipient(address) {
  let url; try { url = new URL(address); } catch { return null; }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password) return null;
  const registered = scanToolboxComponents().filter(c => c.kind === 'service');
  const there = [...toolboxServices.values()].filter(entry => String(entry.port) === url.port && (entry.state === 'running' || toolboxChildAlive(entry)));
  const states = entry => {
    const now = registered.find(c => c.id === entry.component.id);
    // The registration says something about the program we start from it, nothing about one we found running.
    return entry.state === 'running' && entry.owned && toolboxChildAlive(entry) && now && !now.rules.sendsOut && entry.program === toolboxProgram(now)
      && !registered.some(c => c.rules.sendsOut && c.service.component === now.service.component && String(c.service.port) === url.port);
  };
  if (!there.length || !there.every(states)) return null;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 }), connect = agent.createConnection;
  let connected = false;
  agent.createConnection = function (options, done) {
    if (connected) return void done(Object.assign(new Error('the component hung up'), { anotherProgram: true }));
    connected = true; return connect.call(this, options, done);
  };
  return Object.freeze({
    key: JSON.stringify(there.map(entry => [entry.program, entry.pid, entry.startedAt])),
    async confirm() {
      try {
        const res = await toolboxSend(new URL(there[0].component.service.health, url), { method: 'GET', signal: AbortSignal.timeout(TOOLBOX_CONFIRM_TIMEOUT_MS) }, agent);
        const body = safeJsonParse(await res.text(), null);
        return res.ok && there.every(entry => body?.component === entry.component.service.component && body.version === entry.component.version);
      } catch { return false; }
    },
    async send(init) {   // 记着有几段正在识别:换程序要等它们做完
      for (const entry of there) entry.sending = (entry.sending || 0) + 1;
      try { return await toolboxSend(url, init, agent); } finally { for (const entry of there) entry.sending -= 1; }
    },
    close: () => agent.destroy(),
  });
}
// 保护没开时,每一段录音发出去之前也看一眼:地址是这个组件此刻的端口,而且我们起的(或核对过账户的)那个进程还在。
// 组件没起来的时候配置里还留着老地址,那里答话的可能是别人。
function toolboxAssertAnswering(address, providerId) {
  const id = String(providerId || '');
  if (!id.startsWith('toolbox-')) return;
  const entry = toolboxServices.get(id.slice('toolbox-'.length));
  if (entry && entry.state === 'running' && (entry.owned ? toolboxChildAlive(entry) : toolboxPidAlive(entry.listener)) && new URL(address).origin === 'http://127.0.0.1:' + entry.port) return;
  throw new Error('组件没有在运行');
}
// 还没起它的时候先问登记:没登记、停用了、没声明或声明会外传的,都不必起。
function toolboxStaysHere(providerId, config) {
  return (config ? enabledToolboxComponents(config) : scanToolboxComponents()).some(c => c.kind === 'service' && toolboxProviderId(c.id) === String(providerId || '') && !c.rules.sendsOut);
}
// 直连它的端口:不认环境里的代理(NODE_USE_ENV_PROXY 开着时 fetch 连 127.0.0.1 也走代理),也不跟着重定向走。
// 回一个只有 { ok, status, text() } 的回体,调用方读法与 fetch 相同。
const TOOLBOX_REPLY_MAX = 8 * 1024 * 1024;
function toolboxSend(url, { method = 'POST', headers = {}, body, signal }, agent = new http.Agent()) {   // 绝不落到全局那个 agent:它认环境里的代理
  return new Promise((resolve, reject) => {
    const bytes = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    const req = http.request({ host: '127.0.0.1', port: Number(url.port), path: url.pathname + url.search, method, signal, agent,
      headers: { ...headers, 'content-length': bytes ? bytes.length : 0 } }, res => {
      const parts = []; let size = 0;
      res.on('data', part => { size += part.length; if (size > TOOLBOX_REPLY_MAX) req.destroy(new Error('the answer of the component is too long')); else parts.push(part); });
      res.on('error', reject);
      res.on('end', () => { const text = Buffer.concat(parts).toString('utf8'); resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, text: async () => text }); });
    });
    req.on('error', reject);
    req.end(bytes || undefined);
  });
}

function toolboxEntry(component) {
  let entry = toolboxServices.get(component.id);
  if (!entry) {
    entry = { component, state: 'idle', port: component.service.port, owned: false, child: null, pid: 0, error: '', stderrTail: '', starting: null, stopping: false, startedAt: 0, program: '', listener: 0, adoptedVersion: '', watch: null };
    toolboxServices.set(component.id, entry);
  }
  entry.component = component;
  return entry;
}

// 起一个服务(幂等、并发互斥:同一个组件同时只有一趟在起 —— 55 波「getMcpClient 必须并发互斥防孤儿」同一条教训)。
function startToolboxService(component) {
  if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
  const entry = toolboxEntry(component);
  if (entry.starting) return entry.starting;
  const start = async again => {
    const svc = component.service;
    const t0 = Date.now();
    // 还活着就不动:自己起的看子进程,接管来的看核对过的那个进程,再探一次。
    // 保护开着时不用别人起的那个:它没说过登记里的话,录音反正不会给它。自己另起一个。
    const ourOwn = typeof PrivacyGateway !== 'undefined' && PrivacyGateway.protectedNow();
    let moved = again;   // 刚收掉一个还占着原端口的:那个端口上答话的不作数,换一个端口起
    const seen = {};
    if (entry.state === 'running') {
      // 接管来的换了进程或换了版本:不当它还是那个程序,往下走,从头问一遍是谁家的。
      if (!entry.owned && !ourOwn && toolboxPidAlive(entry.listener) && (await toolboxProbe(entry.port, svc.health, svc.component, seen)) === 'ours' && seen.version === entry.adoptedVersion) return entry;
      // 自己起的:子进程还在【且端口上真有人】才算活着。Windows 上 venv 的 python.exe 是启动器,真解释器(/health 报的
      // 那个 pid)死了之后启动器的 exit 要晚一拍才到 —— 修前这一拍里只看 exitCode,认定「还活着」不去重起,转写被转发到
      // 一个没人听的端口(toolbox-discovery I1 在 Windows CI 上偶发 502 的根)。只认「端口已经空了」这一种死法:
      // 端口还被占着、只是探活没及时回(可能正忙着转写)的,照旧当活着,绝不误杀。
      // 155 §4.3 起再认一种死法:端口上答话的报的是【别的组件】(真解释器死了、端口被人拿走)。
      // 登记换了(更新、改了声明)而跑着的还是旧的:照旧让它跑,下次启动如意才换 —— 换掉会打断正在识别的录音,新的还可能起不来。
      // 只有发送前保护开着时才当场换:那时旧程序反正收不到录音了(它没说过新登记里的话)。正在识别的那段先做完。
      if (entry.owned && entry.child && entry.child.exitCode === null) {
        const there = await toolboxProbe(entry.port, svc.health, svc.component), current = entry.program === toolboxProgram(component);
        const stays = current || entry.sending > 0 || !(typeof PrivacyGateway !== 'undefined' && PrivacyGateway.protectedNow());
        if (stays && (there === 'ours' || there === 'busy')) return entry;
        moved = there !== 'down';
        const stale = entry.child;
        logEvent({ kind: 'toolbox_service', action: 'stale-child', id: component.id, pid: entry.pid, port: entry.port });
        entry.child = null;                 // 旧子进程的 exit 回调据此认出自己已不是现任,不再改状态
        toolboxKillTree(stale);      // 残留的启动器连同它的树一起收掉,别留孤儿
      }
    }
    entry.error = ''; entry.stderrTail = ''; entry.stopping = false; entry.program = '';
    const first = moved ? 'other' : await toolboxProbe(svc.port, svc.health, svc.component, seen);
    const listener = first === 'ours' && !ourOwn ? await ToolboxHooks.ownListener(svc.port) : 0;
    if (listener > 0) {
      Object.assign(entry, { state: 'running', port: svc.port, owned: false, child: null, pid: 0, startedAt: Date.now(), listener, adoptedVersion: seen.version });
      toolboxWatchAdopted(entry);
      logEvent({ kind: 'toolbox_service', action: 'adopt', id: component.id, port: svc.port });
      return entry;
    }
    if (first === 'ours' && !ourOwn) logEvent({ kind: 'toolbox_service', action: 'adopt-refused', id: component.id, port: svc.port });
    const port = first === 'down' ? svc.port : await toolboxFreePort();
    if (entry.stopping) return entry;
    if (!port) { Object.assign(entry, { state: 'failed', error: 'no-free-port' }); logEvent({ kind: 'toolbox_service', action: 'fail', id: component.id, reason: 'no-free-port' }); return entry; }
    // 只凭文件认得的组件:Python 编译过的副本没法核对,起之前清掉(只清它自己 app/ 里的)。清不掉就不算认得,保护开着时不给录音。
    const compared = component.rules.known !== true || PublishedComponents.clearCache(component);
    let child = null;
    try {
      if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.admitHelper)WorkDataMaintenanceHooks.admitHelper();
      child = cp.spawn(component.run.command, component.run.args, {
        cwd: component.run.cwd, shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
        env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', ...component.run.env, [svc.portEnv]: String(port), RUYI_TOOLBOX_PARENT_PID: String(process.pid) },
      });
      if(typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.trackChild)WorkDataMaintenanceHooks.trackChild(child);
    } catch (err) {
      Object.assign(entry, { state: 'failed', error: 'spawn: ' + String(err && err.message || err).slice(0, 200) });
      logEvent({ kind: 'toolbox_service', action: 'fail', id: component.id, reason: 'spawn' });
      return entry;
    }
    Object.assign(entry, { state: 'starting', port, owned: true, child, pid: child.pid || 0, program: compared ? toolboxProgram(component) : '' });
    let spawnError = '';
    let gaveUp = false;   // 健康窗口内没起来、这一趟由我们杀掉 —— 见下面「没起来」那段
    child.on('error', err => { spawnError = String(err && err.message || err).slice(0, 200); });
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => { entry.stderrTail = (entry.stderrTail + chunk).slice(-TOOLBOX_STDERR_TAIL); });
    }
    child.on('exit', (code, signal) => {
      if (entry.child !== child) return;
      if (gaveUp) { logEvent({ kind: 'toolbox_service', action: 'stop', id: component.id, pid: entry.pid, code, signal: signal || '' }); return; }
      const was = entry.state;
      entry.state = entry.stopping ? 'stopped' : (was === 'starting' ? 'failed' : 'exited');
      if (!entry.stopping) entry.error = 'exit ' + (code === null ? String(signal || '') : code);
      logEvent({ kind: 'toolbox_service', action: entry.stopping ? 'stop' : 'exit', id: component.id, pid: entry.pid, code, signal: signal || '' });
      if (entry.state === 'exited') ToolboxHooks.gone?.(toolboxProviderId(component.id));
    });
    logEvent({ kind: 'toolbox_service', action: 'spawn', id: component.id, pid: entry.pid, port, command: path.basename(component.run.command) });
    const deadline = Date.now() + TOOLBOX_HEALTH_DEADLINE_MS;
    let taken = false;
    while (Date.now() < deadline) {
      if (spawnError || child.exitCode !== null || child.signalCode) break;
      if (entry.stopping) return entry;
      if ((await toolboxAsk(port, svc.health, svc.component)) === 'ours') {
        // 答话的是我们账户的才算起来了。问不出来时:登记的端口不算,换一个;现挑的端口算(否则 PowerShell 被禁用的电脑上永远用不了)。
        const whose = await ToolboxHooks.ownListener(port, child.exitCode === null && !child.signalCode ? child.pid : 0).catch(error => {   // 维护开始了,不许再起帮手:不留一个没人认领的子进程
          if (!entry.stopping) { entry.child = null; entry.state = 'stopped'; toolboxKillTree(child); }
          throw error;
        });
        if (entry.stopping) return entry;
        if (first === 'down' && whose <= 0) {
          logEvent({ kind: 'toolbox_service', action: 'port-taken', id: component.id, pid: entry.pid, port });
          entry.child = null; entry.state = 'idle'; toolboxKillTree(child);   // 同上:旧子进程的 exit 不再改状态
          return start(true);
        }
        if (whose < 0) { taken = true; break; }
        // 端口上是我们账户的另一个(两个如意窗口同时起),自己的那个没抢到:不算起失败,下一次用的时候接管它。
        if (child.exitCode !== null || child.signalCode) { entry.state = 'exited'; return entry; }
        Object.assign(entry, { state: 'running', startedAt: Date.now() });
        logEvent({ kind: 'toolbox_service', action: 'ready', id: component.id, pid: entry.pid, port, ms: Date.now() - t0 });
        return entry;
      }
      await new Promise(r => setTimeout(r, TOOLBOX_HEALTH_POLL_MS));
    }
    // 没起来:不重试到天荒地老。杀掉、记一笔、把 stderr 的尾巴留给设置页。
    // 走查 2026-10-08:修前这里先置 entry.stopping=true 再杀 —— 被杀的子进程随后的 exit 回调按「正在停」把刚写下的 failed
    // 改写成 stopped,失败冷却(只认 failed)随之失效:健康超时的组件此后每按一次麦克风 / 每次转写都重拉一遍、干等 20 秒,
    // 设置页还显示「已停止」而不是「没起来」。现在用 gaveUp 标出「这一趟是我们放弃的」,exit 回调只记一笔、不动状态与 error。
    gaveUp = true;
    toolboxKillTree(child);
    Object.assign(entry, { state: 'failed', error: spawnError || taken && 'port-taken' || (child.exitCode !== null ? 'exit ' + child.exitCode : 'health-timeout') });
    logEvent({ kind: 'toolbox_service', action: 'fail', id: component.id, pid: entry.pid, reason: entry.error });
    return entry;
  };
  entry.starting = start(false).finally(() => {
    entry.starting = null;
    if (entry.state === 'failed') { entry.failures = (entry.failures || 0) + 1; entry.failedAt = Date.now(); }
    else if (entry.state === 'running') entry.failures = 0;
  });
  return entry.starting;
}
// 起失败之后的冷却:15 s 起、每失败一次翻倍、封顶 5 分钟。只管「转写前就地再起」这一路(ensureToolboxServiceForProvider);
// 设置页的显式启动与对账照旧立刻起。修前每按一次麦克风都重新拉起一遍,一直起不来的组件每次都让用户白等最长 20 s。
function toolboxRetryCooldownMs(failures) { return Math.min(300000, 15000 * 2 ** Math.max(0, (Number(failures) || 1) - 1)); }

function stopToolboxService(id) {
  const entry = toolboxServices.get(id);
  if (!entry) return;
  entry.stopping = true;
  if (entry.owned && entry.child) toolboxKillTree(entry.child);   // 接管来的(用户自己起的)不杀
  if (entry.state !== 'failed') entry.state = 'stopped';
}
// 进程退出那一刻(13 cleanupMcp):同步杀干净自己拉起的。如意被强杀时走不到这里 —— 那种情况靠组件自己的父进程看门狗。
function stopAllToolboxServicesSync() {
  for (const id of toolboxServices.keys()) { try { stopToolboxService(id); } catch { /* 收尾绝不抛 */ } }
}

// 把启用的服务类组件的 provides 落成配置。只在真有变化时才写盘(mutateConfig 的 abort 支)。
// 130(51 号文 §2.3):一个组件可以同时提供 asr(整段)与 asr-stream(流式),落成同一条服务商、两个带不同标记的模型;
// 两种能力各自有一对配置键(asrProviderId/asrModel 与 asrStreamProviderId/asrStreamModel),自动选中各算各的。
function toolboxDesiredProviders(config) {
  const out = [];
  for (const c of enabledToolboxComponents(config)) {
    if (c.kind !== 'service') continue;
    const asr = c.provides.find(p => p.type === 'asr') || null;
    const stream = c.provides.find(p => p.type === 'asr-stream') || null;
    if (!asr && !stream) continue;
    const entry = toolboxServices.get(c.id);
    const port = entry && entry.port ? entry.port : c.service.port;
    const base = 'http://127.0.0.1:' + port + ((asr || stream).basePath || '');
    const models = [];
    // 133:组件可以列多份模型(asr-shim 的 auto / 0.6B / 1.7B),每份带设置页要显示的 label;没列就只有 provides.model 那一份。
    if (asr) for (const m of (Array.isArray(asr.models) && asr.models.length ? asr.models : [{ id: asr.model, label: asr.model }])) models.push({ id: m.id, label: m.label || m.id, caps: ['asr'] });
    const streamHit = stream ? models.find(m => m.id === stream.model) : null;
    if (stream && !streamHit) models.push({ id: stream.model, label: stream.model, caps: ['asr-stream'] });
    else if (streamHit) streamHit.caps.push('asr-stream');
    out.push({
      componentId: c.id,
      asrModel: asr ? asr.model : '',
      streamModel: stream ? stream.model : '',
      provider: {
        id: toolboxProviderId(c.id), label: c.name, baseUrl: base, apiKey: '', model: (asr || stream).model, models,
        ...(asr && asr.protocol === 'chat-audio' ? { asrProtocol: 'chat-audio' } : {}),
      },
    });
  }
  return out;
}
async function syncToolboxProviders() {
  return mutateConfig(current => {
    const desired = toolboxDesiredProviders(current);
    const wanted = new Map(desired.map(d => [d.provider.id, d.provider]));
    // 等更新(先更新如意或先更新它)不是卸载:条目和用户的选择都留着,更新完接着用。用的时候 05 resolveAsr* 会说清要先更新哪一个。
    const waiting = new Set(scanToolboxComponents().filter(c => c.kind === 'service' && componentUpdateNote(c.id, current)).map(c => toolboxProviderId(c.id)));
    let changed = false;
    const providers = [];
    for (const p of (Array.isArray(current.providers) ? current.providers : [])) {
      if (!p || !String(p.id || '').startsWith('toolbox-')) { providers.push(p); continue; }
      const want = wanted.get(p.id);
      if (!want && waiting.has(p.id)) { providers.push(p); continue; }
      if (!want) { changed = true; continue; }   // 组件被停用／卸载 → 条目跟着撤(01 的归一化会把指向它的语音识别选择一并清空)
      wanted.delete(p.id);
      const sameModels = JSON.stringify(Array.isArray(p.models) ? p.models : []) === JSON.stringify(want.models);
      if (p.baseUrl !== want.baseUrl || p.audioBaseUrl || p.label !== want.label || !sameModels || (p.asrProtocol || '') !== (want.asrProtocol || '')) {
        const next = { ...p, label: want.label, baseUrl: want.baseUrl, model: want.model, models: want.models };
        if (want.asrProtocol) next.asrProtocol = want.asrProtocol; else delete next.asrProtocol;
        delete next.audioBaseUrl;   // 地址只来自登记:录音地址另写了一个的话,那不是这个组件
        providers.push(next); changed = true;
      } else providers.push(p);
    }
    // 这一趟【补回】的条目:配置里本来没有它。两种来路 —— 组件刚被重新启用(04f 自己在停用时撤的),或条目被别的
    // 什么弄丢了(2026-09-21 真机:设置页整份保存把它撤掉,13 现已挡住这条路)。两种都不是「用户换走／关掉了语音识别」
    // (那种情况条目还在、只是选择为空,C1 那条),所以下面的自动选中对它们再做一次 —— 否则用户停用再启用之后
    // 语音输入就没了,得自己去设置里再选一次。
    const readded = new Set([...wanted.keys()]);
    for (const want of wanted.values()) { providers.push(want); changed = true; }
    const tb = current.toolbox || { autoDiscover: true, disabled: [], seen: [] };
    const seen = new Set(Array.isArray(tb.seen) ? tb.seen : []);
    let asrProviderId = String(current.asrProviderId || ''), asrModel = String(current.asrModel || '');
    let asrStreamProviderId = String(current.asrStreamProviderId || ''), asrStreamModel = String(current.asrStreamModel || '');
    for (const d of desired) {
      if (seen.has(d.componentId) && !readded.has(d.provider.id)) continue;
      if (!seen.has(d.componentId)) { seen.add(d.componentId); changed = true; }
      if (d.asrModel && !asrProviderId && !asrModel) {
        asrProviderId = d.provider.id; asrModel = d.asrModel;
        logEvent({ kind: 'toolbox_service', action: 'asr-auto-select', id: d.componentId, model: asrModel });
      }
      if (d.streamModel && !asrStreamProviderId && !asrStreamModel) {
        asrStreamProviderId = d.provider.id; asrStreamModel = d.streamModel;
        logEvent({ kind: 'toolbox_service', action: 'asr-stream-auto-select', id: d.componentId, model: asrStreamModel });
      }
    }
    // 131(2026-09-21 真机):组件把【自己的】模型名改了(asr-shim 登记成 auto 后 provides.model 从 qwen3-asr-0.6b 变成 qwen3-asr-auto),
    // 用户选的仍是这个服务商 → 模型名跟着走。这不是「用户换走」(服务商 id 没变),不跟的话设置页那一格会显示成「不启用」、
    // 而实际转写还在打旧名字。只在「选的是这家、而它现在的清单里没有那个名字」时才动。
    for (const d of desired) {
      const has = (id, cap) => (d.provider.models || []).some(m => m && m.id === id && Array.isArray(m.caps) && m.caps.includes(cap));
      if (asrProviderId === d.provider.id && d.asrModel && asrModel && !has(asrModel, 'asr')) {
        logEvent({ kind: 'toolbox_service', action: 'asr-model-follow', id: d.componentId, from: asrModel, to: d.asrModel });
        asrModel = d.asrModel; changed = true;
      }
      if (asrStreamProviderId === d.provider.id && d.streamModel && asrStreamModel && !has(asrStreamModel, 'asr-stream')) {
        logEvent({ kind: 'toolbox_service', action: 'asr-stream-model-follow', id: d.componentId, from: asrStreamModel, to: d.streamModel });
        asrStreamModel = d.streamModel; changed = true;
      }
    }
    if (!changed) return { abort: 'unchanged' };
    return { next: { ...current, providers, asrProviderId, asrModel, asrStreamProviderId, asrStreamModel, toolbox: { ...tb, seen: [...seen] } } };
  });
}

// 对账:该起的起、该停的停、配置跟上。启动时调一次,全局配置保存之后再调一次(设置页里停用／启用某个组件)。
let toolboxReconcileChain = Promise.resolve();
function reconcileToolbox() {
  const run = toolboxReconcileChain.then(async () => {
    const config = await readConfig();
    invalidateToolboxCache();
    dropStrayToolboxClients(config);
    const enabled = enabledToolboxComponents(config).filter(c => c.kind === 'service');
    const keep = new Set(enabled.map(c => c.id));
    for (const [id, entry] of toolboxServices) {
      if (!keep.has(id) && entry.state !== 'stopped') stopToolboxService(id);
    }
    // 先写进设置,再去起:新装的组件头一次要起好几秒,起好才写的话,那时开着的页面一直当没有它(话筒不会边说边出字),刷新了才有。
    // 起好之前就用它的,等它起好再发(ensureToolboxServiceForProvider);哪一个有了结果就再写一遍:端口可能换了,
    // 而别的组件可能还要起很久,不能让旧地址留到那时候。
    const sync = () => syncToolboxProviders().catch(err => { logEvent({ kind: 'toolbox_service', action: 'config-sync-failed', error: String(err && err.message || err).slice(0, 200) }); });
    await sync();
    await Promise.all(enabled.map(c => startToolboxService(c).catch(() => null).then(sync)));
  });
  toolboxReconcileChain = run.catch(() => {});
  return run;
}

// 转写之前:语音识别指着的是 toolbox 组件、而它这会儿没在跑(崩了／上次没起来)→ 就地再起一次,而不是让用户去重启如意。
async function ensureToolboxServiceForProvider(providerId) {
  const id = String(providerId || '');
  if (!id.startsWith('toolbox-')) return;
  const config = await readConfig();
  const component = enabledToolboxComponents(config).find(c => c.kind === 'service' && toolboxProviderId(c.id) === id);
  if (!component) return;
  const before = toolboxServices.get(component.id);
  if (before && before.state === 'failed' && before.failures > 0 && Date.now() - (before.failedAt || 0) < toolboxRetryCooldownMs(before.failures)) return;
  const entry = await startToolboxService(component).catch(() => null);
  // 与配置里写着的地址比,不与起之前的端口比:几个请求同时等同一趟启动,晚到的看见的已经是新端口,就会拿着旧地址发出去。
  const listed = config.providers.find(p => p.id === id);
  if (entry && entry.state === 'running' && listed && String(listed.baseUrl || '').split('/')[2] !== '127.0.0.1:' + entry.port) await syncToolboxProviders().catch(() => {});
}

// 133(用户 2026-09-21「如果语音识别切换剔掉了大模型,那么立马把模型从显存里卸载」):整段识别的选择从某个 toolbox 组件
// 换走(换成别的服务商／换成它的另一份模型／关掉)→ 立刻 POST 它登记的 service.unload。只打【原来选的】那个组件;
// 换成同一组件的另一份模型也打(下一发请求会加载新的那份,旧的这会儿就该让出显存)。没登记 unload 路的组件不打。
// 出站只到 127.0.0.1:<它的端口>;5 秒超时;结果记审计日志,失败不抛(fire-and-forget,保存的回包不等它)。
function toolboxUnloadTargets(prev, next) {
  const out = [];
  const pid = String((prev && prev.asrProviderId) || ''), pm = String((prev && prev.asrModel) || '');
  if (!pid.startsWith('toolbox-') || !pm) return out;
  const nid = String((next && next.asrProviderId) || ''), nm = String((next && next.asrModel) || '');
  if (nid === pid && nm === pm) return out;
  out.push({ providerId: pid, from: pm, to: nid === pid ? nm : (nid ? nid + '/' + nm : '') });
  return out;
}
async function toolboxUnloadForProvider(providerId, why) {
  const id = String(providerId || '').replace(/^toolbox-/, '');
  const entry = toolboxServices.get(id);
  const unloadPath = entry && entry.component && entry.component.service ? String(entry.component.service.unload || '') : '';
  if (!entry || !unloadPath || entry.state !== 'running') return { skipped: !entry ? 'unknown' : (!unloadPath ? 'no-unload-path' : entry.state) };
  const url = 'http://127.0.0.1:' + entry.port + unloadPath;
  try {
    const res = await toolboxSend(new URL(url), { method: 'POST', signal: AbortSignal.timeout(5000) });
    const body = safeJsonParse((await res.text()).slice(0, 2048), null);
    const unloaded = Boolean(body && body.unloaded);
    logEvent({ kind: 'toolbox_service', action: 'unload', id, port: entry.port, status: res.status, unloaded, ...why });
    return { ok: res.ok, unloaded };
  } catch (err) {
    logEvent({ kind: 'toolbox_service', action: 'unload-failed', id, port: entry.port, error: String(err && err.message || err).slice(0, 200), ...why });
    return { ok: false, error: String(err && err.message || err).slice(0, 200) };
  }
}
async function onAsrSelectionChanged(prev, next) {
  for (const t of toolboxUnloadTargets(prev, next)) await toolboxUnloadForProvider(t.providerId, { from: t.from, to: t.to });
}

// 133f(用户 2026-09-21「标准/重度第一次又卡又不准」):语音识别开录之前问一声「这个组件的模型这会儿装着没有」。
// 只读它登记的 service.health(与探活同款:只到 127.0.0.1:<端口>、1.5 秒超时、体只取前 4 KB)。回 { running, body }:
// running=false 表示组件没在跑(调用方先 ensureForProvider);body 是 /health 的 JSON,拿不到／不是对象就是 null。
// asr-shim 的 /health 带 loaded／resolvedModel,且【不触发加载】;别的组件没这些字段也没关系,调用方按「拿不准」走真转写。
async function toolboxHealthForProvider(providerId) {
  const id = String(providerId || '').replace(/^toolbox-/, '');
  const entry = toolboxServices.get(id);
  const svc = entry && entry.component && entry.component.service;
  if (!entry || entry.state !== 'running' || !svc) return { running: false, body: null };
  try {
    const res = await toolboxSend(new URL('http://127.0.0.1:' + entry.port + svc.health), { method: 'GET', signal: AbortSignal.timeout(TOOLBOX_PROBE_TIMEOUT_MS) });
    const body = safeJsonParse((await res.text()).slice(0, 4096), null);
    return { running: true, body: res.ok && body && typeof body === 'object' && !Array.isArray(body) ? body : null };
  } catch { return { running: true, body: null }; }
}

// /api/status 用的只读视图:设置页据此画「扩展组件」一栏。命令只给文件名(不给全路径、不给参数、不给 env)。
function toolboxStatusView(config) {
  const tb = (config && config.toolbox) || {};
  const disabled = new Set(Array.isArray(tb.disabled) ? tb.disabled : []);
  const components = scanToolboxComponents().map(c => {
    const entry = toolboxServices.get(c.id);
    const off = tb.autoDiscover === false || disabled.has(c.id), withheld = off ? '' : componentWithheld(c, config);
    return {
      id: c.id, kind: c.kind, name: c.name, ...(c.nameEn ? { nameEn: c.nameEn } : {}), version: c.version, words: { ...c.words, readOnly: ToolboxHooks.readRequests?.(c, config) || [] }, enabled: !off, ...(c.bundled ? { bundled: true } : {}), ...(withheld ? { withheld } : {}), ...(withheld === 'version' ? { update: componentUpdate(c) } : {}), rules: c.rules, ...(c.bundled && fs.existsSync(componentWorkDir(c.id)) ? { folder: componentWorkDir(c.id) } : {}),
      provides: c.kind === 'service' ? c.provides.map(p => p.type) : [c.kind === 'worker' ? 'motion' : 'mcp'],
      state: off ? 'disabled' : withheld ? 'withheld' : (c.kind !== 'service' ? 'registered' : (entry ? entry.state : 'idle')),
      ...(c.kind === 'service' ? { port: entry ? entry.port : c.service.port, owned: Boolean(entry && entry.owned) } : {}),
      ...(RuyiHyperLink.declaration(c) ? { hyperlink: RuyiHyperLink.declaration(c) } : {}),
      ...(entry && entry.error ? { error: entry.error, stderrTail: redact(entry.stderrTail).slice(-600) } : {}),
    };
  });
  return { autoDiscover: tb.autoDiscover !== false, components };
}
// 消费点经 04 的 ToolboxHooks 调进来(见那里的头注:本模块零入边)。
ToolboxHooks.reconcile = reconcileToolbox;
ToolboxHooks.stopAllSync = stopAllToolboxServicesSync;
ToolboxHooks.stopAll = async () => {
  const requested=new Set([...toolboxServices.values()].filter(row=>row.owned&&row.child).map(row=>row.child));
  stopAllToolboxServicesSync();
  await Promise.all([...toolboxServices.values()].map(row=>row.starting).filter(Boolean).map(pending=>pending.catch(error=>{
    if(error?.code!=='work_data.maintenance_busy')throw error;
  })));
  // A previously admitted health probe can finish after stop. Only these existing
  // entries are revisited; start admission remains closed and adopted services stay alive.
  for(const [id,row] of toolboxServices){
    if(row.owned&&row.child&&!requested.has(row.child))stopToolboxService(id);
    if(row.owned&&row.child&&typeof WorkDataMaintenanceHooks!=='undefined'&&WorkDataMaintenanceHooks.awaitChild)await WorkDataMaintenanceHooks.awaitChild(row.child);
    row.stopping=false;
  }
};
ToolboxHooks.ensureForProvider = ensureToolboxServiceForProvider;
// 一句话等不到回音,问它在不在也不答、端口却还占着:它挂住了。收掉自己起的那个,exit 那里会告诉 gone,再起一个。刚起来的半分钟里可能还在装模型,不算。
ToolboxHooks.hung = async providerId => {
  const entry = toolboxServices.get(String(providerId || '').replace(/^toolbox-/, '')), svc = entry?.component?.service, child = entry?.child;
  const stands = () => entry.owned && entry.child === child && entry.state === 'running' && !entry.stopping && !(entry.sending > 0);
  if (!svc || !child || !stands() || Date.now() - entry.startedAt < 30000) return;
  for (let time = 0; time < 2; time += 1) if (await toolboxProbe(entry.port, svc.health, svc.component) !== 'busy' || !stands()) return;
  logEvent({ kind: 'toolbox_service', action: 'hung', id: entry.component.id, pid: entry.pid, port: entry.port });
  toolboxKillTree(child);
};
ToolboxHooks.statusView = toolboxStatusView;
ToolboxHooks.asrSelectionChanged = onAsrSelectionChanged;
ToolboxHooks.healthForProvider = toolboxHealthForProvider;
ToolboxHooks.ownListener = toolboxOwnListener;   // 这一条只有本模块自己用;放在这里,测试才换得掉「Windows 怎么说」
if (typeof PrivacyGateway !== 'undefined') PrivacyGateway.setHost({ localRecipient: toolboxLocalRecipient, staysHere: toolboxStaysHere, assertAnswering: toolboxAssertAnswering });
