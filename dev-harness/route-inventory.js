#!/usr/bin/env node
// 路由清册生成器(第 103 波 103a · 路由与 command surface 收敛)。
//
// 为什么存在(23 号方案 §2 103a):ROUTE_AUTH(01-config.js)声明鉴权、handleApi/域路由(13*)用 if 链匹配
// handler,两张事实源各自演进会漂移 —— 新增路由忘登记鉴权 = deny-by-default 死路由;删了 handler 留鉴权行
// = 死配置。本生成器把「鉴权表 + handler 判定点」机械扫成一份可生成/可校验的清册:
//   · docs/architecture/route-inventory.json —— 机器可读(method/路径形态/auth/handler 位置/域/测试覆盖);
//   · docs/architecture/route-inventory.md  —— 人读表(按域分组)。
// route-inventory.static.e2e.js 独立重算并与提交件逐字节比对,漂移即红(同 facts.json 的 46f 纪律)。
//
// 扫描口径(只认现行代码风格,出现新写法时宁可报错也不猜):
//   · 精确:  pathname === '/api/...'(含 u.pathname === '/health' 顶层探活);
//   · 前缀:  pathname.startsWith('/api/...');
//   · 正则:  pathname.match(/^...$/) —— 需在 REGEX_ROUTE_SAMPLES 登记代表路径(用于鉴权首配模拟);
//   · 方法改写: x-http-method === 'DELETE'/'PATCH' 记为 wire POST + 原生 DELETE/PATCH 双通道;
//   · 块内分派: 条件里没有 req.method 时(如 /api/sessions/ 前缀块),扫 if 块体内的 req.method === 'X'。
// 双向交叉校验:
//   (1) 鉴权→handler:每条 ROUTE_AUTH 至少命中一个判定点(死鉴权行 = 漂移);
//   (2) handler→鉴权:每个判定点每个 wire 方法都被 ROUTE_AUTH 首配命中(否则运行期 403 死路由)。
//
// 用法: node dev-harness/route-inventory.js          # 重算并覆写 docs/architecture/route-inventory.{json,md}
//       node dev-harness/route-inventory.js --check  # 只校验不写文件(静态门用;也可直接 require computeInventory)
//
// 行号不入库(架构还债批 2):提交件里不记 app/src 的行号 —— 判定点/委派行以「文件 + 所在顶层函数名(handler)」
// 为锚,顺序按文件内出现先后。于是在源码里增删一行注释/空行不会让清册漂移,只有路由/鉴权/handler 归属真的变了
// 才需要重生成。行号只留在不入库的诊断里(problems 的 stderr 文案、未登记正则路由的报错)。
// generatedAt:重生成时若除时间戳外内容未变,沿用提交件里的旧时间戳 —— 重跑生成器不产生纯时间戳噪声。
'use strict';
const fs = require('fs');
const { functionBlock, bracedBlock } = require('./lib/source-slice');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'ruyi-workbench', 'app', 'src');
const OUT_DIR = path.join(ROOT, 'docs', 'architecture');
const JSON_PATH = path.join(OUT_DIR, 'route-inventory.json');
const MD_PATH = path.join(OUT_DIR, 'route-inventory.md');

// 路由判定点所在模块(顺序即 manifest 声明顺序;13e 只有索引助手、无判定点,扫出来是空,保留在口径里防漏)。
const ROUTER_FILES = [
  '13-http-router.js',
  '13b-api-domain-routes.js',
  '13c-overlay-routes.js',
  '13d-core-domain-routes.js',
  '13e-pretender-index.js',
  // 第 116 波 116b:管家 /api/steward/* 域路由(13g 拼接顺序在 13 之后,经 StewardHooks 延迟绑定挂接)。
  '13g-steward.js',
  // 第 116 波 116f：管家回合与到访路由（13h 拼接顺序在 13g 之后，经 13g 的处理器末尾转交）。
  '13h-steward-runner.js',
  // 3.4 (plan 170): the list of what was agreed with the steward (over StewardHooks, from 13h).
  '13o1-steward-agreements.js',
  // 第 121 波 K2a：事件流 GET /api/events/stream（13r 拼接顺序在 13 之后，经 00-boot 的
  // EventStreamHooks 延迟绑定挂接，与 13g 的 StewardHooks 同款）。
  '13r-event-stream.js',
  // 第 123 波 M1（37 号文 §3.3）：定时任务六条 /api/scheduler/tasks（13s 拼接顺序在 13 之后，
  // 经 handleApi 里一行 `await handleSchedulerApiRoutes(...)` 直调委派，同 13b/13c/13d）。
  '13s-scheduler.js',
  '13ab-privacy-api.js',
  '13ac-mcp-consumer.js',
  '13be-media-image-host.js',
  // 3.4（方案 167）：「测试连接」与「实际会请求哪个地址」（经 01w 的 ProviderCheckHooks 延迟绑定挂接）。
  '13bv-provider-check.js',
  // 3.4: the person allows the desktop again after the stop key (over DesktopHandsHooks of 00-boot).
  '13by-desktop-hands.js',
  // 4.0: live talk (over LiveTalkHooks of 00-boot).
  '13ce-live-talk.js',
  '13cf-talk-line.js',
  '13bp-data-backup-host.js',
  '13bu-memory-folders.js',
  '13k1-thread-memory.js',
];
const ROUTE_AUTH_FILE = '01b-route-auth.js';

// 正则路由的代表路径(鉴权首配模拟用):key = 正则源码原文,value = 具体化样例路径。
// 新增正则路由而不登记样例 -> 生成器直接报错,指路此处。
const REGEX_ROUTE_SAMPLES = {
  // 单条会话的 GET / PATCH / DELETE(13d handleSessionApiRoutes)。修前是前缀 + path.basename,多段路径都成了 <id> 的别名。
  '^\\/api\\/sessions\\/([^/]+)$': '/api/sessions/:id',
  '^\\/api\\/missions\\/([^/]+)\\/interventions\\/([^/]+)\\/decision$': '/api/missions/:missionId/interventions/:interventionId/decision',
  // 第 116 波 116g:事项容器写面(§3.1 事项跨会话升格)。
  '^\\/api\\/missions\\/([^/]+)$': '/api/missions/:missionId',
  '^\\/api\\/missions\\/([^/]+)\\/threads$': '/api/missions/:missionId/threads',
  // 单条事项详情 / 单会话 Intervention 旁路记录(13d):修前是前缀 + path.basename,多段路径都成了 <id> 的别名。
  '^\\/api\\/interventions\\/([^/]+)$': '/api/interventions/:sessionId',
  '^\\/api\\/missions\\/([^/]+)\\/merge$': '/api/missions/:missionId/merge',
  '^\\/api\\/missions\\/([^/]+)\\/split$': '/api/missions/:missionId/split',
  // 第 123 波 M1（37 号文 §3.3）：定时任务的三条带 :id 的路由。改/删共用第一条（PATCH 与
  // DELETE 各一个判定点，方法改写双通道同 13d 的 /api/missions/:missionId）。
  '^\\/api\\/scheduler\\/tasks\\/([^/]+)$': '/api/scheduler/tasks/:taskId',
  '^\\/api\\/scheduler\\/tasks\\/([^/]+)\\/run-now$': '/api/scheduler/tasks/:taskId/run-now',
  '^\\/api\\/scheduler\\/tasks\\/([^/]+)\\/runs$': '/api/scheduler/tasks/:taskId/runs',
};

// 域归属:按 handler 所在函数名归域(与 23 号方案 103a「按域分批」的批次单位一致)。
const DOMAIN_BY_HANDLER = [
  ['handleMcpApiRoutes', 'mcp'],
  ['handleCheckpointApiRoutes', 'checkpoint-storage'],
  ['handleSteerApiRoute', 'steer'],
  ['handleOverlayApiRoutes', 'overlay'],
  ['handleSessionApiRoutes', 'session'],
  ['handleMissionsApiRoutes', 'mission'],
  ['handleInterventionApiRoutes', 'intervention'],
  ['handleAgentRunApiRoutes', 'agent-run'],
  ['handleStewardApiRoutes', 'steward'],
  ['handleStewardRunnerApiRoutes', 'steward'],
  ['handleEventStreamApiRoutes', 'event-stream'],
  ['handleSchedulerApiRoutes', 'scheduler'],
  ['handleProviderCheckApiRoutes', 'provider-check'],
];
const DOMAIN_BY_FILE = {
  '13-http-router.js': 'core-inline',
  '13b-api-domain-routes.js': 'mcp/checkpoint-storage/steer',
  '13c-overlay-routes.js': 'overlay',
  '13d-core-domain-routes.js': 'core-domain',
  '13e-pretender-index.js': 'pretender-index',
  '13g-steward.js': 'steward',
  '13h-steward-runner.js': 'steward',
  '13o1-steward-agreements.js': 'steward',
  '13r-event-stream.js': 'event-stream',
  '13s-scheduler.js': 'scheduler',
  '13ac-mcp-consumer.js': 'mcp-consumer',
  '13bv-provider-check.js': 'provider-check',
  '13bp-data-backup-host.js': 'data-backup',
  '13bu-memory-folders.js': 'memory-folders',
  '13k1-thread-memory.js': 'thread-memory',
};

// ─────────────────────────────────────────────────────────────────────────────
// 解析 ROUTE_AUTH(01-config.js 的字面量数组,每条单行:{ m, p, auth[, prefix] })。
// ─────────────────────────────────────────────────────────────────────────────
function parseRouteAuth(srcText) {
  const start = srcText.indexOf('const ROUTE_AUTH = [');
  if (start < 0) throw new Error('未找到 const ROUTE_AUTH = [ —— 01-config.js 结构变了,先更新生成器口径');
  const end = srcText.indexOf('\n];', start);
  if (end < 0) throw new Error('ROUTE_AUTH 数组未闭合(找不到 \\n];)');
  const block = srcText.slice(start, end);
  const entries = [];
  const re = /\{\s*m:\s*'([^']+)',\s*p:\s*'([^']+)',\s*auth:\s*'([^']+)'(?:\s*,\s*prefix:\s*(true|false))?\s*\}/g;
  let m;
  while ((m = re.exec(block))) {
    entries.push({ m: m[1], p: m[2], auth: m[3], prefix: m[4] === 'true' });
  }
  if (!entries.length) throw new Error('ROUTE_AUTH 解析出 0 条 —— 条目写法变了,先更新生成器口径');
  return entries;
}

// authorizeRoute 首配语义的纯函数复刻(01-config.js):method 归一(HEAD→GET)、m '*' 通配、prefix startsWith。
function authFirstMatch(routeAuth, method, pathname) {
  const m = method === 'HEAD' ? 'GET' : method;
  for (const r of routeAuth) {
    if (r.m !== '*' && r.m !== m) continue;
    const match = r.prefix ? pathname.startsWith(r.p) : pathname === r.p;
    if (match) return r;
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 扫单个路由文件的判定点。
// ─────────────────────────────────────────────────────────────────────────────
function stripStringsAndComments(line, inBlock) {
  // 粗略但够用:去 // 行注释与 '...' "..." `...` 内容,防字符串里的花括号干扰深度计数。
  let out = '', i = 0, quote = null;
  while (i < line.length) {
    const c = line[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === '/' && line[i + 1] === '/') break;
    if (c === "'" || c === '"' || c === '`') { quote = c; i++; continue; }
    out += c; i++;
  }
  return out;
}

function blockText(lines, startIdx) {
  // 从判定点行起按花括号深度圈出整个 if 块(用于找块内方法分派/纵深自查)。
  let depth = 0, started = false;
  const body = [];
  for (let i = startIdx; i < lines.length; i++) {
    const clean = stripStringsAndComments(lines[i]);
    for (const ch of clean) {
      if (ch === '{') { depth++; started = true; }
      else if (ch === '}') depth--;
    }
    body.push(lines[i]);
    if (started && depth <= 0) break;
  }
  return body.join('\n');
}

function enclosingFunction(lines, idx) {
  for (let i = idx; i >= 0; i--) {
    const m = lines[i].match(/^(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/) || lines[i].match(/^const\s+([A-Za-z0-9_]+)\s*=\s*(?:async\s*)?\(/);
    if (m) return m[1];
  }
  return '(top-level)';
}

function methodsFromText(text) {
  const wire = new Set();
  for (const m of text.matchAll(/req\.method\s*===\s*'([A-Z]+)'/g)) wire.add(m[1]);
  // 方法改写约定:POST + x-http-method: DELETE/PATCH 与原生 DELETE/PATCH 走同一 handler。
  for (const m of text.matchAll(/x-http-method'\]\s*===\s*'([A-Z]+)'/g)) wire.add(m[1]);
  // 405 反向守卫(`req.method !== 'POST'` -> method not allowed):排除法声明的方法也算服务面。
  if (/method not allowed/.test(text)) {
    for (const m of text.matchAll(/req\.method\s*!==\s*'([A-Z]+)'/g)) wire.add(m[1]);
  }
  return [...wire].sort();
}

// Lexically recognizes literal rejection arrays in req/res/pathname handlers (the current owner has one handle).
// This is not an arbitrary nested-function/control-flow analyzer. Exact auth remains ROUTE_AUTH-owned.
function literalArrayPostRoutes(text) {
  const routes = [];
  for (const fn of text.matchAll(/(?:async\s+)?function\s+(\w+)\s*\(\s*req\s*,\s*res\s*,\s*pathname\s*\)/g)) {
    const block = functionBlock(text.slice(fn.index), fn[1]);
    const guard = block.match(/if\s*\(\s*!\s*\[((?:\s*'[^']+'\s*,?)+)\]\.includes\(pathname\)\s*\)\s*return false;/);
    if (!guard) continue;
    const method = block.match(/if\s*\(req\.method\s*!==\s*'POST'\s*(?:\|\|[^\n]*\)|\))\s*\{/);
    if (!method || !/return true;\s*\}$/.test(bracedBlock(block, method[0].slice(0, -1)))) continue;
    for (const item of guard[1].matchAll(/'([^']+)'/g)) {
      if (!item[1].startsWith('/')) continue;
      routes.push({ path: item[1], handler: fn[1], line: text.slice(0, fn.index + block.indexOf(guard[0])).split('\n').length, selfChecksToken: /tokenOk\(req\)/.test(block) }); // Handler-level lexical signal only; conditional admin checks are not consumer token authority.
    }
  }
  return routes;
}

function scanRouterFile(fileName, srcDir = SRC) {
  const text = fs.readFileSync(path.join(srcDir, fileName), 'utf8');
  // This factory also contains admission/receipt predicates. Only its returned
  // handle(req,res,pathname) is a router; those predicates do not serve routes.
  const source = fileName === '13bp-data-backup-host.js' ? functionBlock(text, 'handle') : text;
  return scanRouterSource(source, fileName);
}

function scanRouterSource(text, fileName = 'fixture.js') {
  const lines = text.split('\n');
  const points = literalArrayPostRoutes(text).map(point => ({ ...point, kind: 'exact', file: fileName, methods: ['POST'], methodOverride: false }));
  const delegations = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
    if (line.includes('return await serveApi(')) continue; // 顶层 /api/ 分派行,不是路由判定点

    // 域路由委派行(handleApi -> 域 handler),记录为域入口。
    const dm = line.match(/await\s+(handle[A-Za-z]+ApiRoutes?|handleSteerApiRoute)\s*\(/);
    if (dm && !/^(async\s+)?function/.test(trimmed)) {
      delegations.push({ file: fileName, handler: enclosingFunction(lines, i), target: dm[1], line: i + 1 });
    }

    let point = null;
    const exact = line.match(/pathname\s*===\s*'([^']+)'/);
    const prefix = line.match(/pathname\.startsWith\(\s*'([^']+)'\s*\)/);
    const regex = line.match(/pathname\.match\(\s*\/(\^.*?)\/([a-z]*)\s*\)/);
    const suffix = line.match(/pathname\.endsWith\(\s*'([^']+)'\s*\)/);
    if (regex) {
      const sample = REGEX_ROUTE_SAMPLES[regex[1]];
      if (!sample) throw new Error(`${fileName}:${i + 1} 出现未登记的正则路由 /${regex[1]}/ —— 请在 route-inventory.js REGEX_ROUTE_SAMPLES 补代表路径`);
      point = { kind: 'regex', pattern: regex[1], path: sample };
    } else if (prefix) {
      point = { kind: 'prefix', path: prefix[1], ...(suffix ? { suffix: suffix[1] } : {}) };
    } else if (exact) {
      if (/^\s*(?:const|let|var)\s/.test(line)) continue; // Derived booleans are not additional route branches.
      point = { kind: 'exact', path: exact[1] };
    }
    if (!point) continue;

    // 方法集合:条件行优先;条件行没有方法(块内分派)时扫整个 if 块。
    const block = blockText(lines, i);
    let methods = methodsFromText(line);
    if (!methods.length) methods = methodsFromText(block);
    if (!methods.length) methods = ['*']; // 无方法判定 = 任意方法(如 /api/mission 块内再分流)

    points.push({
      ...point,
      file: fileName,
      line: i + 1, // 只用于文件内排序与不入库的诊断文案;computeInventory 出口处剥掉
      handler: enclosingFunction(lines, i),
      methods,
      selfChecksToken: /tokenOk\(req\)/.test(block), // handler 内 token 自查(表为主、自查兜底纵深)
      methodOverride: /x-http-method'\]/.test(line) || /x-http-method'\]/.test(block.split('\n')[0]),
    });
  }
  return { points, delegations };
}

// ─────────────────────────────────────────────────────────────────────────────
// 测试覆盖列:dev-harness/*.e2e.js + unit/*.test.js 里出现路径字面量即记名(启发式,只读统计)。
// ─────────────────────────────────────────────────────────────────────────────
function coverageMap(points) {
  const HARNESS = path.join(ROOT, 'dev-harness');
  // 清册里记 Windows 形相对路径(dev-harness\x.e2e.js):入库版本在 Windows 上生成,Linux 上重算也须逐字节一致。
  const files = [];
  for (const f of fs.readdirSync(HARNESS)) {
    // 自引用断环:本清册的静态门自身含有路径字面量(鉴权级别断言),计入覆盖会让每次重生成自漂移。
    if (f.endsWith('.e2e.js') && f !== 'route-inventory.static.e2e.js') files.push(path.win32.join('dev-harness', f));
  }
  const unitDir = path.join(HARNESS, 'unit');
  if (fs.existsSync(unitDir)) for (const f of fs.readdirSync(unitDir)) if (f.endsWith('.test.js')) files.push(path.win32.join('dev-harness', 'unit', f));
  const contents = files.map(f => ({ f, text: fs.readFileSync(path.join(ROOT, ...f.split('\\')), 'utf8') }));
  const out = new Map();
  for (const p of points) {
    // 正则/前缀用静态前缀做检索针;精确用全路径。针太短(<8)宁可空也不误报。
    const needle = p.kind === 'exact' ? p.path
      : p.kind === 'prefix' ? p.path
        : String(p.path.split(':')[0]).replace(/\/$/, '') + '/';
    if (!needle || needle.length < 8) { out.set(p, []); continue; }
    out.set(p, contents.filter(c => c.text.includes(needle)).map(c => c.f).sort());
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// 双向交叉校验(鉴权→handler、handler→鉴权)与结构性告警。
// ─────────────────────────────────────────────────────────────────────────────
function crossCheck(routeAuth, points) {
  const problems = [];
  const warnings = [];

  // (2) handler→鉴权:每个判定点每个 wire 方法必须有首配(非 /api 的 /health 等走 host 门,不在此列)。
  for (const p of points) {
    if (!p.path.startsWith('/api/')) continue;
    for (const method of p.methods) {
      const probe = method === '*'
        ? ['GET', 'POST', 'DELETE', 'PATCH'] // 任意方法判定点:全方法面都必须有首配
        : [method];
      for (const m of probe) {
        const hit = authFirstMatch(routeAuth, m, p.path);
        if (!hit) problems.push(`handler 无鉴权首配(运行期 403 死路由): ${m} ${p.path} (${p.file}:${p.line})`);
      }
    }
  }

  // (1) 鉴权→handler:每条 ROUTE_AUTH 至少命中一个判定点。
  const pointServes = (entry, p) => {
    if (entry.m !== '*' && !p.methods.includes(entry.m) && !p.methods.includes('*')) return false;
    if (p.kind === 'exact' || p.kind === 'regex') return entry.prefix ? p.path.startsWith(entry.p) : entry.p === p.path;
    // prefix 判定点服务 P+ 任意路径:entry 与之有交 = entry.p 以 P 开头或 P 以 entry.p(须为 prefix)开头。
    if (entry.prefix) return entry.p.startsWith(p.path) || p.path.startsWith(entry.p);
    return entry.p.startsWith(p.path);
  };
  for (const entry of routeAuth) {
    if (!points.some(p => pointServes(entry, p))) {
      problems.push(`ROUTE_AUTH 死行(无 handler 命中): ${entry.m} ${entry.p}${entry.prefix ? ' (prefix)' : ''} auth=${entry.auth}`);
    }
  }

  // 结构告警(不阻断,进清册):同方法+同路径重复判定点;鉴权表重复行;首配被前行遮蔽。
  const seen = new Map();
  for (const p of points) {
    if (p.kind !== 'exact') continue;
    for (const m of p.methods) {
      const k = m + ' ' + p.path;
      // 告警会进提交件:以「文件#handler」为锚,不写行号(见文件头「行号不入库」)。
      if (seen.has(k)) warnings.push(`重复精确判定点: ${k} (${seen.get(k)} 与 ${p.file}#${p.handler})`);
      else seen.set(k, `${p.file}#${p.handler}`);
    }
  }
  const authSeen = new Set();
  for (const r of routeAuth) {
    const k = `${r.m} ${r.p} ${r.prefix ? 1 : 0}`;
    if (authSeen.has(k)) warnings.push(`ROUTE_AUTH 重复行: ${k}`);
    authSeen.add(k);
  }
  return { problems, warnings };
}

function domainOf(point) {
  for (const [fn, domain] of DOMAIN_BY_HANDLER) if (point.handler === fn) return domain;
  return DOMAIN_BY_FILE[point.file] || point.file;
}

// ─────────────────────────────────────────────────────────────────────────────
// 主计算:全部数据派生自源码,结果按 (file, 文件内出现先后) 排序保证字节稳定;行号只作排序键,不出现在结果里。
// opts.srcDir:扫另一份 app/src(行号稳定性单测用临时副本);缺省即仓内 app/src。
// ─────────────────────────────────────────────────────────────────────────────
function withoutLine({ line, ...rest }) { return rest; }

function computeInventory(opts = {}) {
  const srcDir = opts.srcDir || SRC;
  const routeAuth = parseRouteAuth(fs.readFileSync(path.join(srcDir, ROUTE_AUTH_FILE), 'utf8'));
  const allPoints = [];
  const allDelegations = [];
  for (const f of ROUTER_FILES) {
    const { points, delegations } = scanRouterFile(f, srcDir);
    allPoints.push(...points);
    allDelegations.push(...delegations);
  }
  allPoints.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

  // 每个判定点记首配 auth(按 wire 方法逐一;同点多方法 auth 不同则逐方法列出)。
  for (const p of allPoints) {
    p.domain = domainOf(p);
    if (p.path.startsWith('/api/')) {
      const byMethod = {};
      for (const m of p.methods) {
        if (m === '*') {
          const levels = new Set(['GET', 'POST', 'DELETE', 'PATCH'].map(x => { const h = authFirstMatch(routeAuth, x, p.path); return h ? h.auth : 'DENY'; }));
          byMethod['*'] = [...levels].sort().join('|');
        } else {
          const hit = authFirstMatch(routeAuth, m, p.path);
          byMethod[m] = hit ? hit.auth : 'DENY';
        }
      }
      const levels = [...new Set(Object.values(byMethod))];
      p.auth = levels.length === 1 ? levels[0] : byMethod;
    } else {
      p.auth = 'host-gate'; // 顶层 host 门(非 /api,不进 ROUTE_AUTH)
    }
  }

  const coverage = coverageMap(allPoints);
  for (const p of allPoints) p.coveredBy = coverage.get(p) || [];

  const { problems, warnings } = crossCheck(routeAuth, allPoints);
  return {
    schema: 1,
    _comment: '第 103 波 103a 路由清册。由 dev-harness/route-inventory.js 机械生成,route-inventory.static.e2e.js 重算比对。改路由/鉴权后请跑生成器,不要手改本文件。',
    generatedAt: new Date().toISOString(),
    sources: { routeAuth: 'ruyi-workbench/app/src/' + ROUTE_AUTH_FILE, routers: ROUTER_FILES.map(f => 'ruyi-workbench/app/src/' + f) },
    summary: {
      routeAuthEntries: routeAuth.length,
      decisionPoints: allPoints.length,
      byKind: {
        exact: allPoints.filter(p => p.kind === 'exact').length,
        prefix: allPoints.filter(p => p.kind === 'prefix').length,
        regex: allPoints.filter(p => p.kind === 'regex').length,
      },
      authLevels: [...new Set(allPoints.flatMap(p => typeof p.auth === 'string' ? [p.auth] : Object.values(p.auth).flatMap(v => String(v).split('|'))))].sort(),
      uncoveredPoints: allPoints.filter(p => !p.coveredBy.length).length,
      problems: problems.length,
      warnings: warnings.length,
    },
    routeAuth,
    decisionPoints: allPoints.map(withoutLine),
    delegations: allDelegations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line).map(withoutLine),
    problems,
    warnings,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 人读表(按域分组)。
// ─────────────────────────────────────────────────────────────────────────────
function renderMarkdown(inv) {
  const L = [];
  L.push('# 路由清册(第 103 波 103a · 机器生成)');
  L.push('');
  L.push('> 由 `dev-harness/route-inventory.js` 生成,`route-inventory.static.e2e.js` 重算比对;手改无效。');
  L.push(`> 判定点 ${inv.summary.decisionPoints}(精确 ${inv.summary.byKind.exact} / 前缀 ${inv.summary.byKind.prefix} / 正则 ${inv.summary.byKind.regex}),ROUTE_AUTH ${inv.summary.routeAuthEntries} 条,生成于 ${inv.generatedAt}。`);
  L.push('');
  L.push('鉴权级别:`open` 低敏读 · `origin` 同源 · `token` 始终 token · `token-browser` 浏览器须 token/loopback 须同源 · `body-token` handler 自查 body token · `host-gate` 顶层 host 门(非 /api)。`self` = handler 内另有 tokenOk 纵深自查。');
  L.push('');
  const byDomain = new Map();
  for (const p of inv.decisionPoints) {
    if (!byDomain.has(p.domain)) byDomain.set(p.domain, []);
    byDomain.get(p.domain).push(p);
  }
  for (const [domain, points] of [...byDomain.entries()].sort()) {
    L.push(`## ${domain}(${points.length})`);
    L.push('');
    L.push('| 方法 | 路径 | 形态 | auth | handler | 测试覆盖 |');
    L.push('|---|---|---|---|---|---|');
    for (const p of points) {
      const auth = typeof p.auth === 'string' ? p.auth : Object.entries(p.auth).map(([m, a]) => `${m}:${a}`).join(' ');
      const shown = p.coveredBy.slice(0, 3).map(f => path.win32.basename(f));
      const tests = p.coveredBy.length ? `${shown.join(', ')}${p.coveredBy.length > 3 ? ` 等 ${p.coveredBy.length} 件` : ''}` : '—';
      const self = p.selfChecksToken ? ' self' : '';
      const shownPath = p.suffix ? `${p.path}…${p.suffix}` : p.path;
      L.push(`| ${p.methods.join('/')} | \`${shownPath}\` | ${p.kind} | ${auth}${self} | ${p.file} · \`${p.handler}\` | ${tests} |`);
    }
    L.push('');
  }
  if (inv.warnings.length) {
    L.push('## 结构告警(不阻断)');
    L.push('');
    for (const w of inv.warnings) L.push(`- ${w}`);
    L.push('');
  }
  L.push('## 域路由委派(handleApi → 域 handler)');
  L.push('');
  for (const d of inv.delegations) L.push(`- ${d.file} · \`${d.handler}\` → \`${d.target}\``);
  L.push('');
  return L.join('\n');
}

// 比对用规范化:剥 generatedAt,其余逐字节。
function canonical(inv) {
  const { generatedAt, ...rest } = inv;
  return JSON.stringify(rest, null, 2) + '\n';
}

function readCommitted() {
  try { return JSON.parse(fs.readFileSync(JSON_PATH, 'utf8')); } catch { return null; }
}

// 内容(剥 generatedAt 后)与提交件一致时沿用提交件的 generatedAt:重跑生成器得到逐字节相同的 JSON 与 MD。
function withStableTimestamp(inv, committed) {
  if (committed && typeof committed.generatedAt === 'string' && canonical(committed) === canonical(inv)) {
    return { ...inv, generatedAt: committed.generatedAt };
  }
  return inv;
}

function main() {
  const checkOnly = process.argv.includes('--check');
  const inv = computeInventory();
  if (inv.problems.length) {
    for (const p of inv.problems) console.error('DRIFT ' + p);
    console.error(`\n路由清册交叉校验 FAIL(${inv.problems.length}):鉴权表与 handler 判定点已漂移`);
    process.exit(1);
  }
  const committedInv = readCommitted();
  if (checkOnly) {
    const committed = committedInv ? canonical(committedInv) : '';
    if (committed !== canonical(inv)) {
      console.error('route-inventory.json 与源码重算不一致 —— 跑 node dev-harness/route-inventory.js 重新生成');
      process.exit(1);
    }
    const md = fs.existsSync(MD_PATH) ? fs.readFileSync(MD_PATH, 'utf8') : '';
    if (md !== renderMarkdown(withStableTimestamp(inv, committedInv))) {
      console.error('route-inventory.md 与 JSON 重渲染不一致 —— 跑 node dev-harness/route-inventory.js 重新生成');
      process.exit(1);
    }
    console.log(`route-inventory --check OK(${inv.summary.decisionPoints} 判定点 / ${inv.summary.routeAuthEntries} 鉴权行,双向校验无漂移)`);
    return;
  }
  const out = withStableTimestamp(inv, committedInv);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(JSON_PATH, JSON.stringify(out, null, 2) + '\n');
  fs.writeFileSync(MD_PATH, renderMarkdown(out));
  console.log(`# route-inventory 已生成: ${inv.summary.decisionPoints} 判定点(exact ${inv.summary.byKind.exact}/prefix ${inv.summary.byKind.prefix}/regex ${inv.summary.byKind.regex}),ROUTE_AUTH ${inv.summary.routeAuthEntries} 条,未覆盖判定点 ${inv.summary.uncoveredPoints},告警 ${inv.summary.warnings}`);
  for (const w of inv.warnings) console.log('#   warn: ' + w);
}

if (require.main === module) main();

module.exports = { literalArrayPostRoutes, scanRouterSource, scanRouterFile, computeInventory, canonical, renderMarkdown, withStableTimestamp, authFirstMatch, parseRouteAuth, JSON_PATH, MD_PATH };
