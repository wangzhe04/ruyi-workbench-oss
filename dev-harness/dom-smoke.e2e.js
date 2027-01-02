'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// E2E (第46波46c): 浏览器 DOM 冒烟 v1 —— 真实浏览器渲染真实前端,零依赖。
//
// 路线:系统 Edge/Chrome headless `--dump-dom --virtual-time-budget`(Windows 必装 Edge,
// CI windows-latest 同),不引入 Playwright/npm 依赖。01 方案说"Playwright 已捆绑"实测不成立
// (无 node_modules / 无 npm 包 / 无 python playwright),且本仓零依赖纪律优先 —— 视觉回归门
// (第50波)届时也可用同款 headless --screenshot 延续零依赖,或再评估引入 Playwright。
//
// v1 断言三层:
//   (A) 静态资源完整:/ /app.js /styles.css /locales/zh-CN.json 全 200(抓 404/MIME 回归)
//   (B) 渲染后 DOM 结构:sidebar/railList/messages/promptInput/sendBtn/modelChip/
//       workflowEditorBtn/newSessionBtn 在;__WCW_TOKEN__ 占位符已替换(抓 token 注入回归)
//   (C) JS 真启动:modelChip 的 title 由 app.js 拉 /api/status 后渲染("Claude CLI · 默认"),
//       它在静态 index.html 里不存在 —— 在 = JS boot + API 通路 + 渲染管线全活。
//
// v1 不覆盖(留给第50波视觉回归门的 v2): 控制台错误捕获、交互(点开弹层/DAG 编辑器)、截图对比。
// dump-dom 无交互能力,这是刻意取舍而非遗漏。
(async () => {
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');
const { stopRuyiTestBrowsers } = require('./lib/browser-cleanup');
const { CSS_COMPAT_ROUTES, CSS_ROUTES, LOOK_CSS_ROUTES } = require('./read-frontend-css.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HOME = path.join(os.tmpdir(), 'wcw-dom-smoke-e2e');
const PORT = await getFreePort();
const sleep = ms => new Promise(r => setTimeout(r, ms));

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

function get(p) {
  return new Promise(res => {
    const r = http.get({ host: '127.0.0.1', port: PORT, path: p, timeout: 3000 }, resp => {
      let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => res({ status: resp.statusCode, body: b }));
    });
    r.on('error', () => res({ status: 0, body: '' })); r.on('timeout', () => { r.destroy(); res({ status: 0, body: '' }); });
  });
}

function post(p, body, headers = {}) {
  return new Promise(resolve => {
    const payload = JSON.stringify(body || {});
    const req = http.request({
      host: '127.0.0.1',
      port: PORT,
      path: p,
      method: 'POST',
      timeout: 3000,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), ...headers },
    }, resp => {
      let raw = '';
      resp.on('data', chunk => { raw += chunk; });
      resp.on('end', () => resolve({ status: resp.statusCode, body: raw }));
    });
    req.on('error', () => resolve({ status: 0, body: '' }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: '' }); });
    req.end(payload);
  });
}

// 浏览器探测:Edge(Win 必装) -> Chrome -> 明确 FAIL(不静默跳过,沉默的跳过 = 假绿)。
const { findBrowserExecutable } = require('./lib/browser-path');
const findBrowser = findBrowserExecutable;

function dumpDom(browser, url, profileDir) {
  const edgeCompat = /msedge\.exe$/i.test(browser) ? ['--edge-skip-compat-layer-relaunch'] : [];
  const r = cp.spawnSync(browser, [
    ...edgeCompat,
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-sync', '--disable-background-networking',
    '--user-data-dir=' + profileDir,
    '--virtual-time-budget=10000', // 虚拟时间快进:等 fetch /api/status + 渲染尘埃落定
    '--dump-dom', url,
  ], { encoding: 'utf8', timeout: 90000, windowsHide: true });
  return { dom: r.stdout || '', error: r.error ? String(r.error) : '', status: r.status };
}

fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
// 121 波 K0（34 号文 §8.4）：stewardEnabledV1 默认翻成 true、首开默认落管家视角。本件是【经典壳】的
// 冒烟（#modelChip 已渲染、#promptInput 有 placeholder、无故障卡），管家开着虽然也能过（那些节点在
// DOM 里只是被藏起来），但那就成了「名字说经典、实际拍的是管家」的假绿。显式关掉管家。
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ newLook: false, configSchema: 7, version: '1.0.0', permissionMode: 'bypass', stewardEnabledV1: false, useClaudeCode: true }));
const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(PORT)], { cwd: WB, env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true });
wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
const profile = path.join(os.tmpdir(), 'wcw-dom-smoke-profile-' + PORT);

(async () => {
  try {
    let up = false;
    for (let i = 0; i < 300 && !up; i++) { await sleep(150); up = (await get('/health')).status === 200; } // 117q:预算 40×150ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
    ok(up, 'workbench up on :' + PORT);
    const bootstrap = await post('/api/bootstrap', {});
    let token = '';
    try { token = JSON.parse(bootstrap.body).token || ''; } catch { /* asserted below */ }
    const seeded = token
      ? await post('/api/sessions', { title: 'DOM smoke startup', cwd: '' }, { 'x-wcw-token': token })
      : { status: 0, body: '' };
    ok(bootstrap.status === 200 && !!token && seeded.status === 200,
      'workbench seeded with an existing session (exercise openSession boot path)');

    // ── A 段: 静态资源完整 ──
    console.log('── A 段: 静态资源全 200 ──');
    for (const p of ['/', '/app.js', '/js/turn-narrative.js', '/styles.css',
      ...CSS_ROUTES.map(route => '/' + route), ...LOOK_CSS_ROUTES.map(route => '/' + route), ...CSS_COMPAT_ROUTES.map(route => '/' + route),
      '/locales/zh-CN.json', '/locales/en-US.json']) {
      const r = await get(p);
      ok(r.status === 200 && r.body.length > 100, 'A GET ' + p + ' -> 200 (' + r.body.length + 'B) got ' + r.status);
    }

    // ── B/C 段: 真实浏览器渲染 ──
    console.log('── B/C 段: headless 渲染 DOM ──');
    const browser = findBrowser();
    ok(!!browser, 'B0 找到系统浏览器(Edge/Chrome headless)' + (browser ? ' -> ' + path.basename(browser) : ' —— 无浏览器则本件无法成立,明确 FAIL 不静默跳过'));
    if (browser) {
      const { dom, error, status } = dumpDom(browser, 'http://127.0.0.1:' + PORT + '/', profile);
      ok(!error && status === 0 && dom.length > 50000, 'B1 dump-dom 完成 (' + dom.length + 'B, status=' + status + (error ? ', ' + error : '') + ')');
      ok(!!dom && !dom.includes('__WCW_TOKEN__'), 'B2 token 占位符已替换(__WCW_TOKEN__ 绝迹,抓 S1 注入回归)');
      ok(dom.includes('wcw-token'), 'B3 wcw-token meta 在(前端启动凭据送达)');
      // 121-K4：2.0 的会话列表 #sessionList 由左栏的任务索引 #railList 取代（§2.3 末条）。
      // 121-K5：顶栏那枚 #modelChip 由线程头那一组 chip（#threadChips）取代（§2.5／§3.1）。
      for (const id of ['sidebar', 'railList', 'messages', 'promptInput', 'sendBtn', 'threadChips', 'workflowEditorBtn', 'newSessionBtn']) {
        ok(dom.includes('id="' + id + '"'), 'B4 结构节点 #' + id + ' 在渲染后 DOM 中');
      }
      // 48d(01 Step 1 验收#5): data-testid 语义契约--为 50 波 FE 全量拆分铺路(重构时断言不绑死文本/结构)。
      // testid 与 id 同值,零视觉变化;断言 testid 存在 = 解放后续搬家被文本级断言绑死。
      for (const tid of ['sidebar', 'messages', 'promptInput', 'sendBtn', 'workflowEditorBtn']) {
        ok(dom.includes('data-testid="' + tid + '"'), 'B5 data-testid="' + tid + '" 语义契约在(50 波拆分重构锚点)');
      }
      // C 段: JS 真启动 —— 线程头那三枚 chip 是 js/thread-head.js 在 bind 时用 steward-chips.js
      // 的工厂建出来的（静态 HTML 里 #threadChips 是个空 div），引擎那一枚的值由 /api/status 的
      // 引擎路由现算。121-K5：判据从退役的 #modelChip 的 title 换成它 —— 钉的事实一个字没变：
      // JS boot ＋ API ＋ 渲染这一整条链活着。
      const chipHost = dom.match(/<div id="threadChips"[\s\S]*?<div id="contextMeter"/);   // the chip of the remembered things stands between the two
      // 走查 U15:芯片的值带上了 title(英文长值被省略号截断时悬停能看全),span 上多一个属性 —— 正则放宽到允许属性。
      const engineChip = chipHost && chipHost[0].match(/data-chip="engine"[\s\S]*?<span class="steward-chip-value"[^>]*>([^<]*)</);
      ok(!!engineChip && /Claude (?:CLI|Code)|Kimi/.test(engineChip[1]),
        'C1 线程头那组 chip 已按 /api/status 渲染引擎标签(engine="' + (engineChip && engineChip[1]) + '") = JS boot + API + 渲染全活');
      ok(dom.includes('提示词、计划或问题') || dom.includes('placeholder="描述你要做的事') || /placeholder="[^"]{4,}"/.test(dom.match(/id="promptInput"[^>]*/)?.[0] || ''),
        'C2 输入框 placeholder 就位(i18n/静态文案管线活)');
      ok(!dom.includes('class="boot-failure"') && !dom.includes('无法连接本地服务'),
        'C3 bootData 全链完成，未被前端运行时异常误报为本地服务断连');
      ok(dom.includes('DOM smoke startup'),
        'C4 已有会话启动路径完成渲染（跨聊天模块依赖接线完整）');
    }
  } catch (e) { console.log('ERROR ' + (e && e.stack || e)); fail++; }
  finally {
    if (wb && wb.pid) { try { killOwnTree(wb); } catch { /* ignore */ } }
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
    stopRuyiTestBrowsers(profile);
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch { /* best-effort */ }
    console.log('\nDOM-SMOKE E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exit(fail ? 1 : 0);
  }
})();
})();
