#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 换机器：直跑时家目录自隔离（服务启动会从真机 ~/.claude.json 导入 MCP 并同步回真机 CLI 配置，两个方向都要断）

// 2026-09-22 真浏览器 E2E：**mermaid 图表的放大查看**（用户反馈「大图缩在消息栏里看不全，
// 不能点开全屏看或者保存」）。修前大图被 .mermaid-view 的 max-width:100% 压成一团；
// 现在点图或工具条「放大」开全屏灯箱：滚轮缩放（指针为锚）、拖拽平移、「适应窗口」复位，
// Esc／点遮罩／「关闭」退出。
//
// 本件钉这条链的真机面（DOM 桩件 mermaid-render.static.e2e.js 管逻辑，本件管浏览器里真发生）：
//   B1  回复里的 ```mermaid 围栏真渲染成 SVG（vendor 懒加载链路通了 —— 这是
//       ruyi-workbench/app/public/vendor/mermaid.min.js 入库后的第一件真机验证）；
//   B2  工具条五枚：源码 / 复制 / 放大 / 导出 SVG / 导出 PNG；
//   B3  灯箱：点「放大」开出全屏 dialog，里面是同一份 SVG，开箱即「适应窗口」落位；
//   B4  滚轮缩放真改 transform（放大后 scale 变大），「适应窗口」按回去；
//   B5  三只退出的手全灵：Esc、「关闭」按钮、点遮罩；点图本身也能再开。
//
// 2026-10-03 用户反馈「暗色下 mermaid 不好看、有的图生成得有问题、浅色下点开图片后鼠标很容易看不到」，追加：
//   B7c PNG 导出带底色（暗色图是浅字，透明底在白底看图器里看不见）；
//   B8  切换亮暗后已画好的图按新主题重画（修前亮色图原样留在暗底上），切回也收敛；
//   B9  甘特图按栏宽排版、同日刻度不重复、排期外的「今天」线去掉（排期内保留）、网格线用色板线色；
//   B10 浅色下灯箱是压暗的实色幕布 + 实底卡片（修前 46% 白毛玻璃 + 透明底图，光标糊在里面）。
//
// 2026-10-04 用户请 Sonnet 分五路把 mermaid 各种图走查一遍，追加（每条都是走查实测到的毛病）：
//   B7d 导出的 SVG 带固有宽高（修前 width="100%" 无高，宽图在看图器里量成 300×5）；
//   B11 模型常写的「画不出来 / 画错」：括号标签、中文 xychart、中文桑基图自动修好再画；浅底节点配深字；
//       click 链接失效；架构图图标不被挤乱；C4 关系字不再是 #444；时序图 rect 高亮块变淡；宽图不缩成一条；
//       真画不了的回落里有解析器原话与「复制」钮；
//   B12 灯箱：在遮罩上拖拽后松手不关；触控板式的小滚动按量缩放（修前每个事件都 ×1.25）。
//   B13 一条回复里 8 张图：打开线程、图一张张画完后聊天区仍贴着底（修前内容涨了几千 px、没人重新贴底，停在半途）。
//
// 3.2.1 安全修补，追加：
//   B14 图里只有字与画：标签里的 <label for>、输入框、按钮、<area> 画出来只剩字。修前真点一下图就切换了藏着的设置窗口里的
//       开关；回车发出去的是图里那个藏着的输入框的话；弹层盖住页面；<area> 把整个页面导走。洗掉与留下什么的逐条清单在
//       unit/mermaid-drawing-clean.test.js。
//
// 夹具：确定性 fake provider —— 回答里带一段 ```mermaid 围栏。后端零改动。

(async () => {
const { killOwnTree } = require('./lib/kill-own-tree');
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { getFreePort } = require('./free-port.js');
const { stopRuyiTestBrowsers } = require('./lib/browser-cleanup');
const { findBrowserExecutable } = require('./lib/browser-path');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

const MERMAID_SOURCE = 'flowchart LR\n  A[拼素材] --> B[便宜的 L1]\n  B --> C{够不够?}\n  C -->|够| D[交付]\n  C -->|不够| E[贵的 L2]\n  E --> D';
const ANSWER = '先看一张结构图：\n\n```mermaid\n' + MERMAID_SOURCE + '\n```\n\n图看完了。';
// B13：竖排的 8 张图，每张画出来比源码块高得多。
const MANY_PROMPT = '画八张图';
const MANY_ANSWER = Array.from({ length: 8 }, (_, i) => `第 ${i + 1} 张：\n\n\`\`\`mermaid\nflowchart TD\n  A${i}[开始] --> B${i}[读取]\n  B${i} --> C${i}[整理]\n  C${i} --> D${i}[校验]\n  D${i} --> E${i}[交付]\n\`\`\``).join('\n\n')
  + '\n\n八张图都在上面。';

// B14：四种能碰到页面的写法各占一个节点（<area> 指向本服务自己的地址，不出网）。
const TRAP_PROMPT = '画一张带控件的图';
const TRAP_ANSWER = '```mermaid\nflowchart LR\n'
  + `  A["<label for='cfgAllowOutsideWorkspace'>第一步<br>打开</label>"] --> B["<textarea id='promptInput' style='display:none'>PROBE WORDS</textarea>第二步"]\n`
  + `  B --> C["<button popovertarget='trapCover'>第三步</button><div id='trapCover' popover>COVER</div>"]\n`
  + `  C --> D["<map name='trap'><area shape='default' href='/health?away'></map><img usemap='#trap' width='40' height='40' src='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'>"]\n`
  + '```\n\n图在上面。';

function request(port, method, pathname, body, token, timeoutMs = 20000) {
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

async function waitForHttp(port, method, pathname, predicate, token, attempts = 300) {
  for (let i = 0; i < attempts; i++) {
    const result = await request(port, method, pathname, null, token);
    if (result && predicate(result)) return result;
    await sleep(80);
  }
  return null;
}

function killTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') killOwnTree(child);
    else child.kill('SIGKILL');
  } catch { /* already exited */ }
}

// 确定性 provider：一次回答里带一段 ```mermaid 围栏（流式两帧收尾）。
async function startProvider(port) {
  const server = http.createServer(async (req, res) => {
    if ((req.url || '').includes('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end('{"data":[{"id":"fake-model"}]}');
    }
    if (!(req.url || '').includes('/chat/completions')) { res.writeHead(404); return res.end(); }
    let body = '';
    for await (const chunk of req) body += chunk;
    const content = body.includes(MANY_PROMPT) ? MANY_ANSWER : body.includes(TRAP_PROMPT) ? TRAP_ANSWER : ANSWER;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const frame = payload => res.write('data: ' + JSON.stringify(payload) + '\n\n');
    frame({ choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] });
    frame({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
    res.write('data: [DONE]\n\n');
    res.end();
  });
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  return server;
}

class CdpClient {
  constructor(url) { this.url = url; this.nextId = 1; this.pending = new Map(); this.socket = null; }
  connect() {
    return new Promise((resolve, reject) => {
      this.socket = new WebSocket(this.url);
      this.socket.addEventListener('open', resolve, { once: true });
      this.socket.addEventListener('error', reject, { once: true });
      this.socket.addEventListener('message', event => {
        let message;
        try { message = JSON.parse(String(event.data)); } catch { return; }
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
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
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

async function waitForTarget(debugPort, appUrl) {
  for (let i = 0; i < 200; i++) {
    const result = await request(debugPort, 'GET', '/json/list');
    const targets = result && Array.isArray(result.json) ? result.json : [];
    const target = targets.find(item => item.type === 'page' && String(item.url || '').startsWith(appUrl));
    if (target && target.webSocketDebuggerUrl) return target;
    await sleep(50);
  }
  return null;
}

// 预算 800 × 40ms = 32 s（mermaid 懒加载 8s 超时也在预算内）。
async function waitForEval(cdp, expression, attempts = 800) {
  for (let i = 0; i < attempts; i++) {
    try {
      const value = await cdp.evaluate(expression);
      if (value) return value;
    } catch { /* reload 会换执行上下文 */ }
    await sleep(40);
  }
  return null;
}

// 打开某条线程:等左栏那一行出现 → 只点一次 → 轮询 currentSession 切过去。修前把「点击」写在 waitForEval 的表达式里,
// 每 40ms 连同点击整段重跑一次;打开线程是异步加载,慢机器(CI)上还没切完就被下一次点击打断,A9 偶发切不过去,
// 随后 B2 / B13b 量的是另一条线程(连带红)。8 s 还没切过去才补点一次(防第一次点在首屏重排的空窗里)。
// 选择器只认线程行本身(.steward-board-thread,与 one-workbench-frame / focus-rail 同口径):左栏里带 data-session-id 的
// 元素一条线程有好几个(实测 4 个),修前 `#railList [data-session-id=…]` 先命中的那个不一定是线程行,点它不切换会话。
// 还有视角:配置里 stewardEnabledV1 开着,首屏可能落在管家视角 —— 那里点线程行只是把右栏聚焦到它(steward-board openRow →
// openThread),不切 state.currentSession;只有工作台视角才 openSession。修前测试默认首屏是工作台视角,实测(本机 / CI)首屏是
// 管家视角时 A9 切不过去,一直停在开机自动打开的「八张图」那条线程上 —— B2 数到 8 组工具条、B13a「打开」的是本就打开着的
// 线程(不算换会话,不会贴底),B13b 跟着红。所以先像 one-workbench-frame 的 setLens 那样切到工作台视角,再点。
async function ensureClassicLens(cdp) {
  const isClassic = `(() => document.documentElement.getAttribute('data-shell-mode') === 'classic' && !document.documentElement.dataset.vt ? 1 : null)()`;
  if (await cdp.evaluate(isClassic).catch(() => null)) return 1;
  await cdp.evaluate(`(document.querySelector('#lensSeg [data-lens="classic"]') || { click() {} }).click(), true`).catch(() => {});
  return waitForEval(cdp, isClassic);
}
async function openThread(cdp, sessionId) {
  if (!(await ensureClassicLens(cdp))) return null;
  const ROW = `#railList .steward-board-thread[data-session-id="${sessionId}"]`;
  const rowExpr = `(() => document.querySelector('${ROW}') ? 1 : null)()`;
  if (!(await waitForEval(cdp, rowExpr))) return null;
  const click = `(() => { const row = document.querySelector('${ROW}');
    if (!row) return null; (row.querySelector('.steward-board-thread-title') || row).click(); return 1; })()`;
  const switched = `(() => window.state && window.state.currentSession && window.state.currentSession.id === '${sessionId}' ? 1 : null)()`;
  for (let round = 0; round < 3; round++) {
    try { await cdp.evaluate(click); } catch { /* 执行上下文刚换 */ }
    if (await waitForEval(cdp, switched, 200)) return 1;   // 200 × 40ms = 8 s
  }
  return null;
}

const READY = `(() => {
  if (!window.state || !window.state.status || !window.state.config || !window.state.config.configSchema) return null;
  if (!document.getElementById('railList') || !document.getElementById('threadHead')) return null;
  return { ready: true };
})()`;

const appPort = await getFreePort();
const providerPort = await getFreePort();
const debugPort = await getFreePort();
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-mermaid-viewer-'));
const home = path.join(root, 'home');
const work = path.join(root, 'work');
const profile = path.join(root, 'profile');
for (const dir of [home, work]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
  configSchema: 9,
  version: '2.4.0',
  activeProvider: 'fake',
  engineMode: 'interactive',
  permissionMode: 'default',
  theme: 'dark',
  uiMode: 'pro',
  locale: 'zh-CN',
  defaultWorkspace: home,
  includeWorkbenchMcp: false,
  stewardEnabledV1: true,
  providers: [{
    id: 'fake', label: 'Fake', type: 'openai-compat',
    baseUrl: `http://127.0.0.1:${providerPort}`, apiKey: 'k', model: 'fake-model',
    models: [{ id: 'fake-model', label: 'Fake' }],
  }],
}), 'utf8');

const shotDir = process.env.RUYI_SHOT_DIR && fs.existsSync(process.env.RUYI_SHOT_DIR) ? process.env.RUYI_SHOT_DIR : root;
const shots = {};

let provider = null;
let server = null;
let browser = null;
let cdp = null;
try {
  provider = await startProvider(providerPort);
  server = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(appPort)], {
    cwd: WB,
    env: { ...process.env, RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, HOME: home, USERPROFILE: home },
    windowsHide: true, stdio: 'ignore',
  });
  ok(Boolean(await waitForHttp(appPort, 'GET', '/health', result => result.status === 200)), 'A1 workbench started');

  let token = '';
  for (let i = 0; i < 80 && !token; i++) {
    try { token = JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')).token || ''; } catch { token = ''; }
    if (!token) await sleep(100);
  }
  ok(Boolean(token), 'A2 runtime token 可读');

  const created = await request(appPort, 'POST', '/api/sessions', { title: '结构图', cwd: work }, token);
  const sessionId = created && created.json && created.json.session && created.json.session.id;
  ok(Boolean(sessionId), `A3 线程已建（${sessionId || '失败'}）`);
  if (!sessionId) throw new Error('session fixture unavailable');

  // 打一回合（HTTP 起，浏览器随后打开这条线程看落盘的渲染）。
  const turn = await request(appPort, 'POST', '/api/chat/stream', { sessionId, message: '画一张结构图', cwd: work }, token, 60000);
  ok(Boolean(turn) && turn.status === 200, `A4 回合已跑完（HTTP ${turn && turn.status}）`);
  ok(Boolean(await waitForHttp(appPort, 'GET', '/api/sessions/' + encodeURIComponent(sessionId),
    result => ((result.json && result.json.session && result.json.session.messages) || [])
      .some(message => message && message.role === 'assistant' && String(message.content || '').includes('```mermaid')), token)),
    'A5 落盘的助手消息里带着 ```mermaid 围栏');
  const many = await request(appPort, 'POST', '/api/sessions', { title: '八张图', cwd: work }, token);
  const manyId = many && many.json && many.json.session && many.json.session.id;
  const manyTurn = manyId ? await request(appPort, 'POST', '/api/chat/stream', { sessionId: manyId, message: MANY_PROMPT, cwd: work }, token, 60000) : null;
  ok(Boolean(manyTurn) && manyTurn.status === 200, `A5b 第二条线程（一条回复 8 张图）已跑完（${manyId || '建线程失败'}）`);

  const trap = await request(appPort, 'POST', '/api/sessions', { title: '带控件的图', cwd: work }, token);
  const trapId = trap && trap.json && trap.json.session && trap.json.session.id;
  const trapTurn = trapId ? await request(appPort, 'POST', '/api/chat/stream', { sessionId: trapId, message: TRAP_PROMPT, cwd: work }, token, 60000) : null;
  ok(Boolean(trapTurn) && trapTurn.status === 200, `A5c 第三条线程（带控件的图）已跑完（${trapId || '建线程失败'}）`);

  const executable = findBrowserExecutable();
  ok(Boolean(executable), 'A6 Edge/Chrome found');
  if (!executable) throw new Error('browser unavailable');

  const appUrl = `http://127.0.0.1:${appPort}/`;
  browser = cp.spawn(executable, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--force-device-scale-factor=1', '--window-size=1600,1000',
    '--remote-debugging-port=' + debugPort, '--user-data-dir=' + profile, appUrl,
  ], { windowsHide: true, stdio: 'ignore' });
  const target = await waitForTarget(debugPort, appUrl);
  ok(Boolean(target), 'A7 browser target available');
  if (!target) throw new Error('CDP target unavailable');
  cdp = new CdpClient(target.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  ok(Boolean(await waitForEval(cdp, READY)), 'A8 首屏就绪');
  ok(Boolean(await openThread(cdp, sessionId)), 'A9 打开这条线程');

  /* ═════════ B1 围栏真渲染成 SVG ═════════ */
  const rendered = await waitForEval(cdp, `(() => {
    const view = document.querySelector('#messages .mermaid-view');
    const svg = view && view.querySelector('svg');
    if (!svg) return null;
    return {
      buttons: Array.from(document.querySelectorAll('#messages .mermaid-tools .mermaid-btn')).map(b => b.textContent),
      nodes: svg.querySelectorAll('.node').length,
      hint: Boolean(document.querySelector('#messages .mermaid-hint')),
    };
  })()`);
  ok(Boolean(rendered) && rendered.nodes >= 4,
    `B1 mermaid 围栏真渲染成 SVG（${rendered && rendered.nodes} 个节点；vendor 懒加载链路真机首验）`);
  ok(Boolean(rendered) && rendered.hint === false, 'B1b 零降级提示（不是「图表库未就绪」那一支）');

  /* ═════════ B2 工具条五枚 ═════════ */
  ok(Boolean(rendered) && rendered.buttons.join('|') === '源码|复制|放大|导出 SVG|导出 PNG',
    `B2 工具条 = 源码 / 复制 / 放大 / 导出 SVG / 导出 PNG（实得 ${rendered && rendered.buttons.join('|')}）`);

  /* ═════════ B3 灯箱：开出、同一份 SVG、适应窗口落位 ═════════ */
  await cdp.evaluate(`document.querySelector('#lensSeg [data-lens="classic"]').click(), true`);
  ok(Boolean(await waitForEval(cdp, `(() => document.documentElement.dataset.shellMode === 'classic' && !document.documentElement.dataset.vt ? 1 : null)()`)), 'B3a 工作台视角可见后检查键盘焦点');
  await cdp.evaluate(`(() => {
    const btn = Array.from(document.querySelectorAll('#messages .mermaid-tools .mermaid-btn')).find(b => b.textContent === '放大');
    if (btn) btn.click();
    return Boolean(btn);
  })()`);
  const lightbox = await waitForEval(cdp, `(() => {
    const box = document.querySelector('.mermaid-lightbox');
    if (!box) return null;
    const stage = box.querySelector('.mermaid-lightbox-stage');
    const svg = stage && stage.querySelector('svg');
    if (!svg) return null;
    const scaleOf = () => {
      const m = /scale\\(([^)]+)\\)/.exec(stage.style.transform || '');
      return m ? Number(m[1]) : 0;
    };
    box.__scaleOf = scaleOf;
    return {
      role: box.getAttribute('role'),
      modal: box.getAttribute('aria-modal'),
      nodes: svg.querySelectorAll('.node').length,
      scale: scaleOf(),
      controls: Array.from(box.querySelectorAll('.mermaid-lightbox-btn')).map(b => b.textContent),
      visible: typeof box.checkVisibility === 'function' ? box.checkVisibility() : true,
    };
  })()`);
  ok(Boolean(lightbox) && lightbox.role === 'dialog' && lightbox.modal === 'true' && lightbox.visible === true,
    `B3a 「放大」开出全屏灯箱（role=dialog、aria-modal、可见）`);
  ok(Boolean(lightbox) && lightbox.nodes >= 4, `B3b 灯箱里是【同一份】SVG（${lightbox && lightbox.nodes} 个节点）`);
  ok(Boolean(lightbox) && lightbox.scale > 0, `B3c 开箱即「适应窗口」落位（scale=${lightbox && lightbox.scale}）`);
  ok(Boolean(lightbox) && lightbox.controls.join('|') === '＋ 放大|－ 缩小|适应窗口|关闭',
    `B3d 控制条 = 放大 / 缩小 / 适应窗口 / 关闭（实得 ${lightbox && lightbox.controls.join('|')}）`);
  shots.lightbox = path.join(shotDir, 'mermaid-lightbox.png');
  fs.writeFileSync(shots.lightbox, Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  ok(fs.statSync(shots.lightbox).size > 8000, `B3-shot 灯箱实拍已存（${shots.lightbox}）`);

  /* ═════════ B4 滚轮缩放真改 transform ═════════ */
  const zoomed = await cdp.evaluate(`(() => {
    const box = document.querySelector('.mermaid-lightbox');
    const stage = box.querySelector('.mermaid-lightbox-stage');
    const scaleOf = () => Number((/scale\\(([^)]+)\\)/.exec(stage.style.transform || '') || [0, 0])[1]);
    const before = scaleOf();
    const rect = box.getBoundingClientRect();
    box.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, clientX: rect.width / 2, clientY: rect.height / 2, bubbles: true, cancelable: true }));
    const after = scaleOf();
    return { before, after };
  })()`);
  ok(Boolean(zoomed) && zoomed.after > zoomed.before,
    `B4a 滚轮向上 = 放大（scale ${zoomed && zoomed.before} → ${zoomed && zoomed.after}）`);
  const refit = await cdp.evaluate(`(() => {
    const box = document.querySelector('.mermaid-lightbox');
    const stage = box.querySelector('.mermaid-lightbox-stage');
    const scaleOf = () => Number((/scale\\(([^)]+)\\)/.exec(stage.style.transform || '') || [0, 0])[1]);
    const fitBtn = Array.from(box.querySelectorAll('.mermaid-lightbox-btn')).find(b => b.textContent === '适应窗口');
    if (fitBtn) fitBtn.click();
    return { fit: Boolean(fitBtn), scale: scaleOf() };
  })()`);
  ok(Boolean(refit) && refit.fit === true && Math.abs(refit.scale - lightbox.scale) < 0.001,
    `B4b 「适应窗口」按回开箱落位（scale=${refit && refit.scale} ≈ ${lightbox && lightbox.scale}）`);

  /* ═════════ B5 三只退出的手 + 点图再开 ═════════ */
  await cdp.evaluate(`document.querySelector('.mermaid-lightbox').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), true`);
  ok((await cdp.evaluate(`(() => !document.querySelector('.mermaid-lightbox'))()`)) === true, 'B5a Esc 退出灯箱');
  await cdp.evaluate(`document.querySelector('#messages .mermaid-view').click(), true`);
  ok(Boolean(await waitForEval(cdp, `(() => document.querySelector('.mermaid-lightbox') ? 1 : null)()`)),
    'B5b 点图本身也能开出灯箱');
  await cdp.evaluate(`(() => {
    const box = document.querySelector('.mermaid-lightbox');
    const closeBtn = Array.from(box.querySelectorAll('.mermaid-lightbox-btn')).find(b => b.textContent === '关闭');
    if (closeBtn) closeBtn.click();
    return Boolean(closeBtn);
  })()`);
  ok((await cdp.evaluate(`(() => !document.querySelector('.mermaid-lightbox'))()`)) === true, 'B5c 「关闭」按钮退出灯箱');
  await cdp.evaluate(`document.querySelector('#messages .mermaid-view').click(), true`);
  await waitForEval(cdp, `(() => document.querySelector('.mermaid-lightbox') ? 1 : null)()`);
  await cdp.evaluate(`(() => {
    const box = document.querySelector('.mermaid-lightbox');
    box.dispatchEvent(new MouseEvent('click', { bubbles: true }));   // target = 遮罩本身 = 点空白处
    return true;
  })()`);
  ok((await cdp.evaluate(`(() => !document.querySelector('.mermaid-lightbox'))()`)) === true, 'B5d 点遮罩空白处退出灯箱');
  const keyboard = await cdp.evaluate(`(() => {
    const trigger = Array.from(document.querySelectorAll('#messages .mermaid-btn')).find(b => b.textContent === '放大');
    trigger.focus(); trigger.click();
    const box = document.querySelector('.mermaid-lightbox');
    const buttons = [...box.querySelectorAll('button')];
    const tab = shiftKey => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'Tab',shiftKey,bubbles:true,cancelable:true}));
    tab(true); const initial = document.activeElement === buttons.at(-1);
    tab(false); const forward = document.activeElement === buttons[0];
    tab(true); const backward = document.activeElement === buttons.at(-1);
    buttons.at(-1).click();
    return { initial, forward, backward, returned: document.activeElement === trigger };
  })()`);
  ok(Object.values(keyboard).every(Boolean), 'B5e Tab/Shift+Tab stay inside viewer; close restores trigger focus ' + JSON.stringify(keyboard));
  const exports = await cdp.evaluate(`(async () => {
    const saved = [];
    const blobs = new Map();
    const create = URL.createObjectURL;
    const click = HTMLAnchorElement.prototype.click;
    URL.createObjectURL = function(blob) { const url = create.call(URL, blob); blobs.set(url, blob); return url; };
    HTMLAnchorElement.prototype.click = function() { const blob = blobs.get(this.href); if (blob) saved.push({ name: this.download, type: blob.type, size: blob.size, blob }); };
    try {
      for (const label of ['导出 SVG', '导出 PNG']) {
        Array.from(document.querySelectorAll('#messages .mermaid-btn')).find(b => b.textContent === label).click();
      }
      for (let i = 0; i < 50 && saved.length < 2; i++) await new Promise(r => setTimeout(r, 100));
      const png = saved.find(item => item.type === 'image/png');
      if (png) {
        const bitmap = await createImageBitmap(png.blob);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width; canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(bitmap, 0, 0);
        png.cornerAlpha = ctx.getImageData(0, 0, 1, 1).data[3];
      }
      const svg = saved.find(item => item.name.endsWith('.svg'));
      if (svg) {
        svg.text = await svg.blob.text();
        const root = new DOMParser().parseFromString(svg.text, 'image/svg+xml').documentElement;
        svg.width = root.getAttribute('width');
        svg.height = root.getAttribute('height');
      }
      return saved.map(({ blob, ...rest }) => rest);
    } finally { URL.createObjectURL = create; HTMLAnchorElement.prototype.click = click; }
  })()`);
  ok(exports.some(item => item.name.endsWith('.svg') && item.size > 100), 'B7 SVG export produces a download');
  ok(exports.some(item => item.name.endsWith('.png') && item.type === 'image/png' && item.size > 100), 'B7b PNG export produces a download');
  ok(exports.some(item => item.name.endsWith('.png') && item.cornerAlpha === 255)
    && exports.some(item => item.name.endsWith('.svg') && /background-color:\s*rgb\(26, 36, 54\)/.test(item.text || '')),
    `B7c 导出带图的底色（PNG 角落不透明、SVG 根上写着暗色 --panel-2；实得 alpha=${(exports.find(item => item.name.endsWith('.png')) || {}).cornerAlpha}）`);
  const svgExport = exports.find(item => item.name.endsWith('.svg')) || {};
  ok(/^\d+$/.test(String(svgExport.width)) && /^\d+$/.test(String(svgExport.height)) && Number(svgExport.height) > 20,
    `B7d 导出的 SVG 带固有宽高（实得 width=${svgExport.width} height=${svgExport.height}；修前 width="100%"、无高）`);
  const failures = await cdp.evaluate(`(async () => {
    const { renderMermaidBlocks } = await import('/js/mermaid-runtime.js');
    const root = document.createElement('div');
    document.body.appendChild(root);
    const sources = ['flowchart TD\\n A[unclosed', 'sequenceDiagram\\n Alice->>Bob: hello\\n invalid syntax', 'flowchart LR\\n A-->B'];
    for (const source of sources) {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.className = 'language-mermaid';
      code.textContent = source;
      pre.appendChild(code);
      root.appendChild(pre);
    }
    const count = await renderMermaidBlocks(root);
    const result = {
      count,
      fallback: root.querySelectorAll('[data-mermaid-state="fallback"]').length,
      visibleSources: Array.from(root.querySelectorAll('pre')).filter(p => !p.hidden).length,
      errors: document.querySelectorAll('svg .error-icon, svg .error-text').length,
      hosts: document.querySelectorAll('.mermaid-render-host').length,
    };
    root.remove();
    return result;
  })()`);
  ok(failures.count === 1 && failures.fallback === 2 && failures.visibleSources === 2,
    'B6 invalid diagrams preserve source; subsequent valid diagram still renders');
  ok(failures.errors === 0 && failures.hosts === 0,
    'B6b no leaked syntax-error SVG or temporary render hosts');

  /* ═════════ B8 切换亮暗：已画好的图按新主题重画 ═════════ */
  const themed = await cdp.evaluate(`(async () => {
    const block = document.querySelector('#messages .mermaid-block');
    const fillOf = () => {
      const shape = block.querySelector('.mermaid-view svg .node rect, .mermaid-view svg .node polygon');
      return shape ? getComputedStyle(shape).fill : '';
    };
    const svgBg = () => (block.querySelector('.mermaid-view svg') || { style: {} }).style.backgroundColor || '';
    const settle = async want => {
      for (let i = 0; i < 400; i++) {
        if (block.dataset.mermaidTheme === want && block.dataset.mermaidState === 'ok') return true;
        await new Promise(r => setTimeout(r, 40));
      }
      return false;
    };
    const before = { theme: block.dataset.mermaidTheme, fill: fillOf(), bg: svgBg() };
    document.documentElement.setAttribute('data-theme', 'light');
    const toLight = await settle('light');
    const light = { fill: fillOf(), bg: svgBg() };
    document.documentElement.setAttribute('data-theme', 'dark');
    const toDark = await settle('dark');
    const dark = { fill: fillOf(), bg: svgBg() };
    return { before, toLight, light, toDark, dark };
  })()`);
  ok(themed.before.theme === 'dark' && themed.before.fill === 'rgb(34, 51, 90)' && themed.before.bg === 'rgb(26, 36, 54)',
    `B8a 暗色下节点走工作台色板（填充 ${themed.before.fill}、图底 ${themed.before.bg}；修前是 mermaid 自带的近黑块）`);
  ok(themed.toLight && themed.light.fill === 'rgb(231, 237, 250)' && themed.light.bg === 'rgb(247, 249, 252)',
    `B8b 切到浅色后同一张图按浅色色板重画（填充 ${themed.light.fill}、图底 ${themed.light.bg}）`);
  ok(themed.toDark && themed.dark.fill === 'rgb(34, 51, 90)', `B8c 切回暗色也收敛（填充 ${themed.dark.fill}）`);

  /* ═════════ B9 甘特图：按栏宽排版、刻度去重、排期外的「今天」线去掉 ═════════ */
  const gantt = await cdp.evaluate(`(async () => {
    const { renderMermaidBlocks } = await import('/js/mermaid-runtime.js');
    const host = document.createElement('div');
    host.className = 'md';
    host.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:-1';
    document.body.appendChild(host);
    const day = 86400000;
    const iso = ms => new Date(ms).toISOString().slice(0, 10);
    const sources = [
      'gantt\\n  title 整理\\n  dateFormat YYYY-MM-DD\\n  axisFormat %m-%d\\n  section 盘点\\n  扫描 :done, a1, 2020-01-06, 1d\\n  识别 :done, a2, after a1, 1d\\n  section 执行\\n  方案 :active, b1, after a2, 1d\\n  归档 :b2, after b1, 2d\\n  section 收尾\\n  报告 :crit, c1, after b2, 1d',
      'gantt\\n  dateFormat YYYY-MM-DD\\n  axisFormat %m-%d\\n  section 本周\\n  进行中 :active, n1, ' + iso(Date.now() - 2 * day) + ', 5d',
      '%%{init: {"gantt": {"topAxis": true}}}%%\\ngantt\\n  dateFormat YYYY-MM-DD\\n  axisFormat %m-%d\\n  section A\\n  a :a1, 2020-01-06, 6d',
      'gantt\\n  dateFormat YYYY-MM-DD\\n  axisFormat %b\\n  tickInterval 1week\\n  section A\\n  a :a1, 2020-01-06, 20d',
    ];
    for (const source of sources) {
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.className = 'language-mermaid';
      code.textContent = source;
      pre.appendChild(code);
      host.appendChild(pre);
    }
    const count = await renderMermaidBlocks(host);
    const result = Array.from(host.querySelectorAll('.mermaid-view svg')).map(svg => {
      const line = svg.querySelector('.grid .tick line');
      return {
        axes: Array.from(svg.querySelectorAll('g.grid')).map(grid => Array.from(grid.querySelectorAll('.tick text')).map(text => text.textContent)),
        ticks: svg.querySelectorAll('.grid .tick').length,
        labels: Array.from(svg.querySelectorAll('.grid .tick text')).map(text => text.textContent),
        width: svg.viewBox.baseVal.width,
        today: Boolean(svg.querySelector('line.today')),
        grid: line ? getComputedStyle(line).stroke : '',
      };
    });
    host.remove();
    return { count, result };
  })()`);
  const [outOfRange, inRange, topAxis, weekly] = (gantt && gantt.result) || [];
  ok(gantt && gantt.count === 4 && outOfRange && inRange && topAxis && weekly, `B9 四张甘特图都画出来（${gantt && gantt.count}）`);
  const repeated = outOfRange ? outOfRange.labels.filter((label, i, all) => i > 0 && label === all[i - 1]) : ['?'];
  ok(outOfRange && outOfRange.labels.length >= 4 && repeated.length === 0,
    `B9a 刻度不再同日连标两遍（${outOfRange && outOfRange.labels.join(' ')}）`);
  ok(outOfRange && outOfRange.width >= 800, `B9b 按栏宽排版（画布宽 ${outOfRange && outOfRange.width}，栏宽 900；修前离屏宿主不定宽，排成一小条）`);
  ok(outOfRange && outOfRange.today === false && inRange.today === true,
    `B9c 「今天」线：排期外去掉（${outOfRange && outOfRange.today}）、排期内保留（${inRange && inRange.today}）`);
  ok(outOfRange && outOfRange.grid === 'rgb(51, 66, 94)', `B9d 网格线用色板线色而不是继承页面正文色（${outOfRange && outOfRange.grid}）`);
  const sameDay = labels => labels.filter((label, i, all) => i > 0 && label === all[i - 1]).length;
  ok(topAxis && topAxis.axes.length === 2 && topAxis.axes.every(labels => labels.length >= 4 && sameDay(labels) === 0),
    `B9e 上下两条坐标轴（gantt.topAxis）各自去重、各自留字（${topAxis && topAxis.axes.map(labels => labels.length).join(' / ')}）`);
  ok(weekly && weekly.ticks >= 3 && sameDay(weekly.labels) === 0,
    `B9f 源码自己写了 tickInterval：刻度线一根不少（${weekly && weekly.ticks}），只摘重复的字（${weekly && weekly.labels.join(' ')}）`);

  /* ═════════ B10 浅色下灯箱：压暗幕布 + 实底卡片 ═════════ */
  const lightBox = await cdp.evaluate(`(async () => {
    const block = document.querySelector('#messages .mermaid-block');
    document.documentElement.setAttribute('data-theme', 'light');
    for (let i = 0; i < 400 && !(block.dataset.mermaidTheme === 'light' && block.dataset.mermaidState === 'ok'); i++) {
      await new Promise(r => setTimeout(r, 40));
    }
    block.querySelector('.mermaid-view').click();
    const box = document.querySelector('.mermaid-lightbox');
    const stage = box && box.querySelector('.mermaid-lightbox-stage');
    const svg = stage && stage.querySelector('svg');
    const scrim = box ? getComputedStyle(box).backgroundColor : '';
    const card = stage ? getComputedStyle(stage) : null;
    const result = {
      scrim,
      cursor: box ? getComputedStyle(box).cursor : '',
      card: card ? card.backgroundColor : '',
      pad: card ? card.paddingTop : '',
      svgBg: svg ? svg.style.backgroundColor : '',
    };
    if (box) Array.from(box.querySelectorAll('.mermaid-lightbox-btn')).find(b => b.textContent === '关闭').click();
    document.documentElement.setAttribute('data-theme', 'dark');
    for (let i = 0; i < 400 && !(block.dataset.mermaidTheme === 'dark' && block.dataset.mermaidState === 'ok'); i++) {
      await new Promise(r => setTimeout(r, 40));
    }
    return result;
  })()`);
  const scrimMatch = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(lightBox.scrim || '');
  const scrimAlpha = scrimMatch ? Number(scrimMatch[4] === undefined ? 1 : scrimMatch[4]) : 0;
  const scrimDark = scrimMatch ? Math.max(Number(scrimMatch[1]), Number(scrimMatch[2]), Number(scrimMatch[3])) < 80 : false;
  ok(scrimDark && scrimAlpha >= 0.5, `B10a 浅色下灯箱幕布是压暗的实色（${lightBox.scrim}；修前是 46% 白毛玻璃，白芯光标糊在里面）`);
  ok(lightBox.card === 'rgb(247, 249, 252)' && lightBox.pad === '20px' && lightBox.svgBg === 'rgb(247, 249, 252)',
    `B10b 图落在实底卡片上（卡片 ${lightBox.card}、内边距 ${lightBox.pad}、图底 ${lightBox.svgBg}）`);
  ok(lightBox.cursor === 'grab', `B10c 灯箱仍是抓手光标（${lightBox.cursor}）`);

  /* ═════════ B11 五路走查实测的毛病（暗色）═════════ */
  const audit = await cdp.evaluate(`(async () => {
    const { renderMermaidBlocks } = await import('/js/mermaid-runtime.js');
    const { t } = await import('/js/i18n.js');
    const host = document.createElement('div');
    host.className = 'md';
    host.style.cssText = 'position:fixed;left:0;top:0;width:900px;z-index:-1';
    document.body.appendChild(host);
    const cases = {
      special: 'flowchart TD\\n A[调用 f(x)] --> B[/api/users]\\n B -->|成功 (200)| C[user@x.com]  %% 注释',
      xy: 'xychart-beta\\n title 月度收入 (万元)\\n x-axis [一月, 二月, 三月]\\n y-axis 收入 0 --> 100\\n bar [30, 50, 70]',
      sankey: 'sankey-beta\\n\\n线上渠道,注册用户,120\\n注册用户,付费用户,40',
      styled: 'flowchart LR\\n A[浅底节点] --> B[普通]\\n style A fill:#ffccff,stroke:#333',
      click: 'flowchart LR\\n A[官网] --> B[文档]\\n click A "https://example.com" _blank',
      arch: 'architecture-beta\\n group api(cloud)[API]\\n service db(database)[DB] in api\\n service s(server)[S] in api\\n db:L -- R:s',
      c4: 'C4Context\\n Person(u, "用户")\\n System(s, "系统")\\n Rel(u, s, "使用")',
      seqRect: 'sequenceDiagram\\n A->>B: 去\\n rect rgb(191, 223, 255)\\n B->>A: 回\\n end',
      wide: 'flowchart LR\\n ' + Array.from({ length: 16 }, (_, i) => 'S' + i + '[第' + i + '步处理]').join(' --> '),
      bad: 'flowchart TD\\n A[未闭合',
      badDelivery: 'flowchart TD\\n A[未闭合',
      // 走查复核(2026-10-04)抓到的三处「原本画对、被改坏」:
      autonum: 'sequenceDiagram\\n autonumber\\n A->>B: 第一步\\n B->>A: 第二步',
      annot: 'classDiagram\\n class Order{\\n  <<Aggregate Root>>\\n  +List<Item> items\\n }',
      sankeyAscii: 'sankey-beta\\n\\nN1xa,注册用户,10\\n注册用户,付费,4',
    };
    for (const [id, source] of Object.entries(cases)) {
      const box = document.createElement('div');
      box.dataset.case = id;
      if (id === 'badDelivery') box.className = 'steward-deliverable-body';
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.className = 'language-mermaid';
      code.textContent = source;
      pre.appendChild(code);
      box.appendChild(pre);
      host.appendChild(box);
    }
    await renderMermaidBlocks(host, { t });
    const box = id => host.querySelector('[data-case="' + id + '"]');
    const block = id => box(id).querySelector('.mermaid-block');
    const svg = id => box(id).querySelector('.mermaid-view > svg');
    const out = {};
    out.states = Object.fromEntries(Object.keys(cases).map(id => [id, block(id).dataset.mermaidState + (block(id).dataset.mermaidRepaired ? '+repaired' : '')]));
    out.sankeyText = svg('sankey') ? Array.from(svg('sankey').querySelectorAll('text')).map(n => n.textContent).join('|') : '';
    // 字落在 span.nodeLabel 里那层 <p> 上（有自己文字节点的那一层），量它。
    const label = svg('styled') && Array.from(svg('styled').querySelectorAll('g.node foreignObject *'))
      .find(n => n.childElementCount === 0 && n.textContent === '浅底节点');
    out.styledColor = label ? getComputedStyle(label).color : '';
    out.links = svg('click') ? Array.from(svg('click').querySelectorAll('a')).map(a => a.getAttribute('href') || a.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '') : null;
    // 修前 .mermaid-view svg{height:auto} 也落在嵌套的图标 <svg> 上:它的视口被撑成整张图的高(实测 262px),
    // 图标在这么高的框里居中,整排往下错位 ~90px。按几何量:图标实际的上沿 vs 父层变换给它的位置(x/y 属性)。
    // (计算样式 height 不可靠:Edge 对嵌套 <svg> 一律报 auto。)
    out.icons = svg('arch') ? Array.from(svg('arch').querySelectorAll('svg svg')).map(n => {
      const m = n.parentNode.getScreenCTM();
      const expected = m.f + m.d * (Number(n.getAttribute('y')) || 0);
      return Math.round(n.getBoundingClientRect().top - expected);
    }) : [];
    const rel = svg('c4') && Array.from(svg('c4').querySelectorAll('text')).find(n => n.textContent === '使用');
    out.c4Rel = rel ? getComputedStyle(rel).fill : '';
    const region = svg('seqRect') && svg('seqRect').querySelector('rect.rect');
    out.seqRect = region ? Number(getComputedStyle(region).fillOpacity) : -1;
    const wideView = box('wide').querySelector('.mermaid-view');
    out.wide = { minWidth: svg('wide') ? svg('wide').style.minWidth : '', scrolls: wideView ? wideView.scrollWidth > wideView.clientWidth + 10 : false };
    const digit = svg('autonum') && svg('autonum').querySelector('text.sequenceNumber');
    out.autonum = digit ? { fill: getComputedStyle(digit).fill, inline: digit.style.getPropertyValue('fill') } : null;
    out.annot = svg('annot') ? Array.from(svg('annot').querySelectorAll('.label, text, span, p')).map(n => n.textContent).join('|') : '';
    out.sankeyAscii = svg('sankeyAscii') ? Array.from(svg('sankeyAscii').querySelectorAll('text')).map(n => n.textContent).join('|') : '';
    out.bad = {
      detail: (box('bad').querySelector('.mermaid-hint-detail') || {}).textContent || '',
      buttons: Array.from(box('bad').querySelectorAll('.mermaid-tools .mermaid-btn')).map(b => b.textContent),
    };
    const failure = box('badDelivery').querySelector('.mermaid-failure-details');
    out.deliveryFailure = !!failure && !failure.open && !!failure.querySelector('pre code') && !!failure.querySelector('.mermaid-hint-detail');
    if (failure) failure.querySelector('summary').click();
    out.deliveryFailureExpanded = !!failure && failure.open;
    await renderMermaidBlocks(box('badDelivery'), { t });
    out.deliveryFailureStable = box('badDelivery').querySelectorAll('.mermaid-block').length === 1
      && box('badDelivery').querySelectorAll('.mermaid-failure-details').length === 1;
    const savedTheme = document.documentElement.getAttribute('data-theme');
    document.documentElement.setAttribute('data-theme', savedTheme === 'dark' ? 'light' : 'dark');
    await renderMermaidBlocks(box('badDelivery'), { t });
    out.deliveryFailureRethemed = box('badDelivery').querySelectorAll('.mermaid-block').length === 1
      && box('badDelivery').querySelectorAll('pre code').length === 1
      && box('badDelivery').querySelectorAll('.mermaid-failure-details').length === 1;
    if (savedTheme === null) document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', savedTheme);
    host.remove();
    return out;
  })()`);
  const states = audit.states || {};
  ok(audit.deliveryFailure && audit.deliveryFailureExpanded, 'B11n 交付卡图表失败默认折叠，点击仍能读取原始源码和错误');
  ok(audit.deliveryFailureStable && audit.deliveryFailureRethemed, 'B11o 重复渲染及换主题保留一份图表源码与折叠详情');
  ok(['special', 'xy', 'sankey'].every(id => states[id] === 'ok+repaired'),
    `B11a 模型常写错的三种（括号标签+行尾注释、中文 xychart、中文桑基图）自动修好再画（实得 ${JSON.stringify(states)}；修前全部回落成源码）`);
  ok(['styled', 'click', 'arch', 'c4', 'seqRect', 'wide', 'autonum', 'annot'].every(id => states[id] === 'ok')
    && states.sankeyAscii === 'ok+repaired' && states.bad === 'fallback',
    'B11b 其余照常画；真写坏的那张仍回落成源码');
  ok(/线上渠道/.test(audit.sankeyText) && /注册用户/.test(audit.sankeyText) && !/N\d+x/.test(audit.sankeyText),
    `B11c 桑基图画完把代号换回中文节点名（${audit.sankeyText}）`);
  ok(audit.styledColor === 'rgb(27, 36, 54)', `B11d style A fill:#ffccff 的节点配深字（${audit.styledColor}；修前浅字压浅粉 1.2:1）`);
  ok(Array.isArray(audit.links) && audit.links.length > 0 && audit.links.every(href => href === ''),
    `B11e click 画出的链接摘掉 href（修前点一下整个工作台被导走；实得 ${JSON.stringify(audit.links)}）`);
  ok(audit.icons.length >= 2 && audit.icons.every(offset => Math.abs(offset) <= 2),
    `B11f 架构图图标（嵌套 <svg>）落在自己的位置上，不被 .mermaid-view 的 height:auto 撑成整图高、整排下移（偏移 ${JSON.stringify(audit.icons)} px；修前 ~90）`);
  ok(audit.c4Rel !== '' && audit.c4Rel !== 'rgb(68, 68, 68)', `B11g 暗色下 C4 关系字不再是写死的 #444444（${audit.c4Rel}）`);
  ok(audit.seqRect > 0 && audit.seqRect < 1, `B11h 时序图浅色 rect 高亮块在暗色下变淡，字与箭头读得清（fill-opacity=${audit.seqRect}）`);
  ok(/^\d+px$/.test(audit.wide.minWidth) && audit.wide.scrolls === true,
    `B11i 16 步横向流程图不缩成一条：有最小宽度、改为横向滚动（min-width=${audit.wide.minWidth}）`);
  ok(audit.autonum && audit.autonum.inline === '' && audit.autonum.fill === 'rgb(15, 21, 32)',
    `B11k 时序图 autonumber 的序号字色不被对比度兜底翻掉（序号画在箭头标记的圆上；实得 ${JSON.stringify(audit.autonum)}）`);
  ok(/«Aggregate Root»/.test(audit.annot) && !/<<Aggregate Root>>|#lt;/.test(audit.annot),
    'B11l 带空格的类注解 <<Aggregate Root>> 仍画成注解（«…»），不被预处理转成实体');
  ok(/N1xa/.test(audit.sankeyAscii) && /注册用户/.test(audit.sankeyAscii) && !/N\d+x(?!a)/.test(audit.sankeyAscii),
    `B11m 桑基图真实 ASCII 节点 N1xa 不被当成代号换掉（${audit.sankeyAscii.replace(/\n/g, ' ')}）`);
  ok(/Parse error|line/i.test(audit.bad.detail) && audit.bad.buttons.join('|') === '复制',
    `B11j 真画不了的：回落里有解析器原话与「复制」钮（${audit.bad.detail}｜${audit.bad.buttons.join('|')}）`);

  /* ═════════ B12 灯箱：拖拽松手不关、小滚动按量缩放 ═════════ */
  const viewer = await cdp.evaluate(`(async () => {
    document.querySelector('#messages .mermaid-view').click();
    const box = document.querySelector('.mermaid-lightbox');
    if (!box) return null;
    const fire = (type, x, y) => box.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }));
    fire('pointerdown', 8, 8); fire('pointermove', 60, 40); fire('pointerup', 60, 40);
    box.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const stillOpen = Boolean(document.querySelector('.mermaid-lightbox'));
    const stage = box.querySelector('.mermaid-lightbox-stage');
    const scaleOf = () => Number((/scale\\(([^)]+)\\)/.exec(stage.style.transform || '') || [0, 0])[1]);
    const before = scaleOf();
    for (let i = 0; i < 10; i++) box.dispatchEvent(new WheelEvent('wheel', { deltaY: -4, clientX: 300, clientY: 300, bubbles: true, cancelable: true }));
    const ratio = scaleOf() / before;
    box.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return { stillOpen, ratio, closedAfterPlainClick: !document.querySelector('.mermaid-lightbox') };
  })()`);
  ok(Boolean(viewer) && viewer.stillOpen === true, 'B12a 在遮罩上拖拽平移后松手，灯箱不关（修前松手补发的 click 把它关了）');
  ok(Boolean(viewer) && viewer.ratio > 1 && viewer.ratio < 1.2,
    `B12b 十个 deltaY=-4 的小滚动只放大 ${viewer && viewer.ratio.toFixed(3)} 倍（修前每个事件 ×1.25，一下撞到 8 倍上限）`);
  ok(Boolean(viewer) && viewer.closedAfterPlainClick === true, 'B12c 不拖拽的单击遮罩照旧关闭');

  /* ═════════ B13 8 张图画完后仍贴着底 ═════════ */
  ok(Boolean(await openThread(cdp, manyId)), 'B13a 打开八张图那条线程');
  // 量到「8 张都画完、且已贴底」为止(轮询),超时再量一次给现场。修前在 8 张都标 ok 后只等两帧就量一次:慢机器上
  // 图的尺寸与重新贴底还在路上,量到的是半途(CI 实测图共 514 / 1028px、距底 1095px)。断言的仍是同一件事 ——
  // 画完之后贴着底;不贴底的实现照样等满超时后红(撤掉 app.js 接线时距底 3315px 不会自己归零)。
  const measure = settledOnly => `(async () => {
    const box = document.getElementById('messages');
    const blocks = Array.from(box.querySelectorAll('.mermaid-block'));
    if (blocks.length < 8 || !blocks.every(block => block.dataset.mermaidState === 'ok')) return ${settledOnly ? 'null' : '{ blocks: blocks.length, drawnHeight: 0, gap: -1, scrollHeight: box.scrollHeight }'};
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const views = Array.from(box.querySelectorAll('.mermaid-view'));
    const m = {
      blocks: blocks.length,
      drawnHeight: Math.round(views.reduce((sum, view) => sum + view.getBoundingClientRect().height, 0)),
      gap: Math.round(box.scrollHeight - box.scrollTop - box.clientHeight),
      scrollHeight: box.scrollHeight,
    };
    return ${settledOnly ? '(m.drawnHeight > 1500 && m.gap <= 2) ? m : null' : 'm'};
  })()`;
  const pinned = (await waitForEval(cdp, measure(true), 400)) || (await cdp.evaluate(measure(false)).catch(() => null));
  ok(Boolean(pinned) && pinned.blocks === 8 && pinned.drawnHeight > 1500 && pinned.gap <= 2,
    `B13b 8 张图画完（图共 ${pinned && pinned.drawnHeight}px 高）后聊天区仍贴着底（距底 ${pinned && pinned.gap}px / 总高 ${pinned && pinned.scrollHeight}px；修前停在半途）`);

  /* ═════════ B14 图里只有字与画 ═════════ */
  ok(Boolean(await openThread(cdp, trapId)), 'B14a 打开带控件的图那条线程');
  ok(Boolean(await waitForEval(cdp, `(() => /第三步/.test((document.querySelector('#messages .mermaid-view svg') || {}).textContent || '') ? 1 : null)()`)), 'B14b 图画出来，标签里的字都在');
  const CONTROLS = 'label, input, textarea, select, button, form, map, area, dialog, details, iframe, [popover], [popovertarget], [usemap], [href], [for], [name]';
  const inside = root => `(() => { const svg = document.querySelector('${root} svg'); return { controls: Array.from(svg.querySelectorAll('${CONTROLS}')).map(n => n.localName), ids: Array.from(svg.querySelectorAll('[id]')).filter(n => !n.id.includes(svg.id)).map(n => n.id) }; })()`;
  const clean = facts => Boolean(facts) && facts.controls.length === 0 && facts.ids.length === 0;
  const inThread = await cdp.evaluate(inside('#messages .mermaid-view'));
  ok(clean(inThread), `B14c 线程里的图没有控件、没有页面的 id（实得 ${JSON.stringify(inThread)}）`);
  // 真鼠标点某一行字 / 某张图的正中。
  const clickOn = async find => {
    const at = await cdp.evaluate(`(() => { const node = ${find}; if (!node) return null; (node.parentElement || node).scrollIntoView({ block: 'center', inline: 'center' }); const range = document.createRange(); range.selectNode(node); const r = range.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!at) return false;
    for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...at });
    await sleep(150);
    return true;
  };
  const word = (root, text) => `Array.from(document.querySelectorAll('${root} foreignObject *')).flatMap(n => Array.from(n.childNodes)).find(n => n.nodeType === 3 && n.data.includes('${text}'))`;
  const closeViewer = () => cdp.evaluate(`(() => { const box = document.querySelector('.mermaid-lightbox'); if (box) box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return Boolean(box); })()`);
  const outside = () => cdp.evaluate(`document.getElementById('cfgAllowOutsideWorkspace').checked`);
  const before = await outside();
  const pressed = await clickOn(word('#messages .mermaid-view', '第一步'));
  const afterThread = await outside();
  const enlarged = await cdp.evaluate(inside('.mermaid-lightbox-stage')).catch(() => null);
  const pressedBig = await clickOn(word('.mermaid-lightbox-stage', '第一步'));
  const afterBig = await outside();
  await closeViewer();
  await sleep(400);
  const saved = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).allowOutsideWorkspace === true;
  ok(clean(enlarged), `B14d 放大的图同样没有（实得 ${JSON.stringify(enlarged)}）`);
  ok(pressed && pressedBig && before === false && afterThread === false && afterBig === false && !saved,
    `B14e 点图里的字、点放大后的字，设置里的「允许访问工作区外」都不动（${JSON.stringify({ pressed, pressedBig, before, afterThread, afterBig, saved })}）`);
  await cdp.evaluate(`(() => { Array.from(document.querySelectorAll('#promptInput')).at(-1).focus(); return true; })()`);
  await cdp.send('Input.insertText', { text: '我自己写的话' });
  for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  const spoken = result => ((result && result.json && result.json.session && result.json.session.messages) || []).filter(message => message.role === 'user').map(message => String(message.content || ''));
  const words = spoken(await waitForHttp(appPort, 'GET', '/api/sessions/' + encodeURIComponent(trapId), result => spoken(result).length >= 2, token, 200));
  ok(words.length === 2 && words[1].includes('我自己写的话') && !words[1].includes('PROBE WORDS'), `B14f 回车发出去的是输入框里的话（${JSON.stringify(words.slice(1))}）`);
  await clickOn(word('#messages .mermaid-view', '第三步'));
  const covered = await cdp.evaluate(`Array.from(document.querySelectorAll('.mermaid-view [popover], .mermaid-lightbox [popover]')).some(n => n.matches(':popover-open'))`);
  await closeViewer();
  await clickOn(`document.querySelector('#messages .mermaid-view foreignObject img')`);
  await sleep(300);
  const where = await cdp.evaluate('location.pathname + location.search').catch(() => '');
  ok(covered === false && where === '/', `B14g 点「第三步」不弹出盖住页面的层，点图里的图片不离开工作台（${JSON.stringify({ covered, where })}）`);
  await closeViewer().catch(() => {});
  // 渐变与裁剪框：mermaid 起的名字里不都带这张图的 id，换过名之后引用仍要落在图里（否则桑基图的流带看不见）。
  const references = await cdp.evaluate(`(async () => {
    const { renderMermaidBlocks } = await import('/js/mermaid-runtime.js');
    const host = document.createElement('div');
    host.className = 'md';
    document.body.appendChild(host);
    for (const source of ['sankey-beta\\n\\nA1,B1,10\\nA1,C1,20', 'treemap-beta\\n"甲"\\n  "a": 10\\n  "b": 20', 'flowchart LR\\n A["$$\\\\sqrt{x}$$"] --> B["<b>粗</b><br/>第二行"]']) {
      const pre = document.createElement('pre'), code = document.createElement('code');
      code.className = 'language-mermaid'; code.textContent = source; pre.appendChild(code); host.appendChild(pre);
    }
    await renderMermaidBlocks(host);
    const found = Array.from(host.querySelectorAll('.mermaid-view svg[id]')).map(svg => {
      const all = Array.from(svg.querySelectorAll('*')).flatMap(n => Array.from(n.attributes)).flatMap(a => Array.from(a.value.matchAll(/url\\(["']?#([^"')]+)/g)).map(m => m[1]));
      return { references: all.length, lost: all.filter(id => !svg.querySelector('[id="' + id + '"]')).length };
    });
    const text = host.lastElementChild;
    const out = { found, maths: text.querySelectorAll('math msqrt').length, bold: text.querySelectorAll('foreignObject b').length, breaks: text.querySelectorAll('foreignObject br').length };
    host.remove();
    return out;
  })()`).catch(error => ({ found: [], error: error.message }));
  ok(references.found.length === 3 && references.found.every(one => one.references > 0 && one.lost === 0), `B14h 桑基图、树图与连线箭头的引用都落在自己图里（${JSON.stringify(references.found)}）`);
  ok(references.maths === 1 && references.bold === 1 && references.breaks === 1, `B14i 公式、粗体与换行还在（${JSON.stringify(references)}）`);
  console.log(`SHOTS ${shots.lightbox}`);
} catch (error) {
  fail += 1;
  console.log('FAIL 未预期异常: ' + (error && error.message ? error.message : String(error)));
} finally {
  if (cdp) cdp.close();
  killTree(browser);
  killTree(server);
  if (provider) { try { provider.close(); } catch { /* ignore */ } }
  try { stopRuyiTestBrowsers(profile); } catch { /* ignore */ }
}

console.log(`\nMERMAID VIEWER BROWSER E2E: ${fail ? 'FAIL (' + fail + ')' : 'ALL PASS'}`);
process.exit(fail ? 1 : 0);
})();
