#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）

// 113b: 会话内容搜索的第一件 e2e。
//
// 摸底时这条路径【一件测试都没有】—— 侧栏搜索是纯前端子串过滤,只看 title/summary/cwd,
// 会话正文一个字都不查。本件同时补上「新端点」与「此前没有的现状覆盖」两件事。
//
// 夹具直接往数据目录写会话 head + messages.ndjson,不走真实回合:本件要验的是索引与检索,
// 不是引擎。这样也让「正文里有什么」完全可控(脱敏断言需要一个确定的假密钥)。

(async () => {
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { getFreePort } = require('./free-port.js');

const packageArg = process.argv.indexOf('--gemma2-package');
if (packageArg >= 0 && !process.argv[packageArg + 1]) throw Error('--gemma2-package requires an extracted package directory');
const packaged = packageArg >= 0;
const WB = packaged ? fs.realpathSync(process.argv[packageArg + 1]) : path.resolve(__dirname, '..', 'ruyi-workbench');
const packagedExe = packaged && process.argv.includes('--package-exe');
const node = packagedExe ? path.join(WB, 'Ruyi.exe') : packaged ? path.join(WB, 'runtime', 'node', 'node.exe') : process.execPath;
const serverArgs = packagedExe ? ['serve'] : [path.join(WB, 'app', 'server.js')];
// Source and packaged checks may run concurrently. Each owns its own homes.
const runRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-session-search-'));
const HOME = path.join(runRoot, 'on');
const HOME_OFF = path.join(runRoot, 'off');
const PORT = await getFreePort();
const PORT_OFF = await getFreePort();

let failed = 0;
const ok = (condition, label) => { if (condition) console.log('PASS ' + label); else { failed += 1; console.error('FAIL ' + label); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
function kill(child) { if (child && child.pid) { try { killOwnTree(child); } catch { /* already gone */ } } }
function lifetime(child) { let exited = false, closed = false, finish; const done = new Promise(resolve => { finish = resolve; }); const check = () => { if (exited && closed) finish(true); }; child.once('exit', () => { exited = true; check(); }); child.once('close', () => { closed = true; check(); }); return done; }

function get(port, route, headers = {}) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: route, timeout: 8000, headers }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(body) }); } catch { resolve({ status: res.statusCode, json: null }); } });
    });
    req.on('error', () => resolve({ status: 0, json: null }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, json: null }); });
  });
}
function post(port, route, body, headers = {}) {
  return new Promise(resolve => {
    const raw = JSON.stringify(body || {});
    const req = http.request({ host: '127.0.0.1', port, path: route, method: 'POST', timeout: 8000,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => {
      let out = '';
      res.on('data', chunk => { out += chunk; });
      res.on('end', () => { try { resolve(JSON.parse(out)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(raw); req.end();
  });
}
async function up(port) { // 117q:预算 80×150ms=12s 余量对本机冷启动实测 4.6-6.3s 偏窄,抬到 30 号文 P1-31 建议的量级(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { const r = await get(port, '/health'); if (r.json) return true; await sleep(150); } return false; }
function isolatedEnv(home) {
  return { ...process.env, RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, HOME: home, USERPROFILE: home,
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'), KIMI_CODE_HOME: path.join(home, '.kimi') };
}

// ── 夹具:直接写会话文件 ────────────────────────────────────────────────────────────────────
const FAKE_KEY = 'sk-' + 'abcdefghijklmnopqrstuvwxyz012345';
const SESSIONS = [
  {
    // 116-5b:唯一带线程摘要的夹具。名字与概括都用了【正文里没有的词】(「字节序标记」),
    // 所以下面 G2 能证明摘要真的进了检索单元,而不是碰巧被正文命中。
    id: 'sess-alpha', title: '无关标题甲', summary: '', cwd: 'C:/work/alpha',
    threadBrief: { schema: 1, title: 'CSV 导出乱码', gist: '给导出的表格补上字节序标记', at: '2026-09-01T00:00:00.000Z', model: 'fixture', stage: 'settled' },
    messages: [
      { role: 'user', content: '帮我把导出的 CSV 加上 BOM,Excel 打开老是乱码' },
      { role: 'assistant', content: '已经在导出函数里补了 UTF-8 BOM,再导一次试试。' },
    ],
  },
  {
    id: 'sess-beta', title: '无关标题乙', summary: '', cwd: 'C:/work/beta',
    messages: [
      { role: 'user', content: '把 powershell 脚本里的多行字符串改成 here-string' },
      { role: 'assistant', content: '改好了,单引号 here-string 不会展开变量。' },
    ],
  },
  {
    id: 'sess-gamma', title: '无关标题丙', summary: '', cwd: 'C:/work/gamma',
    messages: [
      { role: 'user', content: `这是我的密钥 ${FAKE_KEY},帮我配置一下 provider 的超时时间` },
      { role: 'assistant', content: 'provider 超时已经设成 60 秒,首字节 20 秒。' },
    ],
  },
  {
    id: 'sess-delta', title: '无关标题丁', summary: '', cwd: 'C:/work/delta',
    messages: [
      { role: 'user', content: '灰度发布应该放多少流量' },
      { role: 'assistant', content: '先放 10%,观察一小时再全量。' },
      { role: 'user', content: '工单 ZX-7194 是证书过期引起的,已经续上。' },
    ],
  },
  // v2 索引:长对话中间问过的事(v1 只收首条 user + 末尾 6 条,这一句永远搜不到);系统行 / 后台回执不进索引。
  {
    id: 'sess-epsilon', title: '无关标题戊', summary: '', cwd: 'C:/work/epsilon',
    messages: [
      { role: 'user', content: '先帮我看看项目结构' },
      { role: 'assistant', content: '项目分三层。' },
      { role: 'user', content: '下载器要支持断点续传,中断后从已下载的字节接着拉' },
      { role: 'assistant', content: '用 Range 请求头实现了。' },
      { role: 'system', content: '[代理完成通知 succeeded] 噪声回执独有词 ZXQJ', backgroundJobId: 'agent:run_x' },
      ...Array.from({ length: 8 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `后续闲聊第 ${i} 条` })),
    ],
  },
  // 中文夹着命令和英文术语,按字母数算成英文(B6c)。
  {
    id: 'sess-zeta', title: '无关标题己', summary: '', cwd: 'C:/work/zeta',
    messages: [
      { role: 'user', content: 'rebase 搞乱了就 git reflog,找到 HEAD@{5},git reset --hard HEAD@{5},commit 都还在。' },
    ],
  },
];

function seed(home) {
  fs.mkdirSync(path.join(home, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({
    configSchema: 6, version: '1.0.0', permissionMode: 'bypass', autoImportClaudeCodeMcp: false,
  }, null, 2));
  SESSIONS.forEach((fixture, index) => {
    const updatedAt = `2026-09-0${index + 1}T00:00:00.000Z`;
    fs.writeFileSync(path.join(home, 'sessions', `${fixture.id}.json`), JSON.stringify({
      id: fixture.id, storageVersion: 2, title: fixture.title, summary: fixture.summary, cwd: fixture.cwd,
      ...(fixture.threadBrief ? { threadBrief: fixture.threadBrief } : {}),
      pinned: false, createdAt: updatedAt, updatedAt, turnSeq: 1,
      messageCount: fixture.messages.length, providerHistoryCount: 0, messages: [], providerHistory: [],
    }, null, 2));
    fs.writeFileSync(path.join(home, 'sessions', `${fixture.id}.messages.ndjson`),
      fixture.messages.map(m => JSON.stringify({ ...m, createdAt: updatedAt, turnSeq: 1 })).join('\n') + '\n');
  });
}

seed(HOME);
seed(HOME_OFF);
fs.writeFileSync(path.join(HOME_OFF, 'config.json'), JSON.stringify({
  configSchema: 6, version: '1.0.0', permissionMode: 'bypass', autoImportClaudeCodeMcp: false,
  sessionSearchIndexV1: false,
}, null, 2));

const server = cp.spawn(node, serverArgs,
  { env: { ...isolatedEnv(HOME), PORT: String(PORT), WCW_NO_BROWSER: '1' }, cwd: WB, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const serverDone = lifetime(server);
server.stdout.on('data', () => {});
server.stderr.on('data', () => {});
const serverOff = cp.spawn(node, serverArgs,
  { env: { ...isolatedEnv(HOME_OFF), PORT: String(PORT_OFF), WCW_NO_BROWSER: '1' }, cwd: WB, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const serverOffDone = lifetime(serverOff);
serverOff.stdout.on('data', () => {});
serverOff.stderr.on('data', () => {});

try {
  ok(await up(PORT), 'S0 工作台已启动(开关默认开)');
  ok(await up(PORT_OFF), 'S0b 第二实例已启动(开关显式关)');
  const token = (await post(PORT, '/api/bootstrap', {}))?.token;
  const tokenOff = (await post(PORT_OFF, '/api/bootstrap', {}))?.token;
  ok(typeof token === 'string' && token.length > 0, 'S1 取到工作台 token');
  const auth = { 'x-wcw-token': token };
  const sourceBound = process.env.RUYI_DISABLE_SEMANTIC !== '1';
  const gemma2 = process.env.RUYI_DISABLE_SEMANTIC !== '1' && (packaged || Boolean(process.env.RUYI_SEMANTIC_GEMMA2_ROOT) || fs.existsSync(path.join(WB, 'resources/gemma2/portable-lock.json')));
  // --require-semantic:没有随包模型的机器上也坚持要「可能相关」那一组真的算完。
  const withModel = gemma2 || process.argv.includes('--require-semantic');
  const search = query => get(PORT, '/api/sessions/search?q=' + encodeURIComponent(query), auth);
  const ids = rows => (rows || []).map(row => row.id);
  // 「可能相关」是单独一发。模型装载、旧对话还没换算完时它会明说,等它说全部准备好再断言召回。
  async function relatedSearch(query) {
    const deadline = Date.now() + (withModel ? 60000 : 1);
    for (;;) {
      const { status, json } = await get(PORT, '/api/sessions/search?part=related&q=' + encodeURIComponent(query), auth);
      const settled = json?.state === 'ready' && json.count.prepared === json.count.sessions;
      if (settled || Date.now() >= deadline) return { status, json, settled };
      await sleep(300);
    }
  }

  // ── A 鉴权与入参 ──────────────────────────────────────────────────────────────────────────
  const noToken = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('乱码'));
  ok(noToken.status === 403, `A1 无 token -> 403(实得 ${noToken.status})`);

  const short = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('乱'), auth);
  ok(short.json && short.json.ok === true && Array.isArray(short.json.results) && short.json.results.length === 0
    && short.json.reason === 'query_too_short',
    'A2 查询短于 2 字符 -> 空结果 + 明确原因(不是报错)');

  // ── B 正文命中:这四条会话的 title/summary/cwd 里都没有查询词,只有正文里有 ───────────────
  const bom = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('Excel 乱码'), auth);
  const bomIds = (bom.json?.results || []).map(r => r.id);
  ok(bom.json?.ok === true && bomIds[0] === 'sess-alpha',
    `B1 只在正文里出现的词能命中且排第一(实得 ${JSON.stringify(bomIds)})`);
  ok((bom.json?.results?.[0]?.snippet || '').includes('乱码'),
    'B2 结果带正文摘录(命中词落在摘录里)');

  const hereString = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('here-string'), auth);
  ok((hereString.json?.results || [])[0]?.id === 'sess-beta', 'B3 ASCII 词命中正文');

  // 两组分工(3.3):字面命中要求同一处写着全部的词;只写着一部分的另放 some,只作提示;按意思相近的走 part=related。
  const strong = await search('灰度发布 流量');
  ok(ids(strong.json?.results).includes('sess-delta') && strong.json.results.every(row => row.match === 'words'), 'B4a 同条消息内的多词证据可召回');
  const canary = await search('流量 观察');
  ok(!ids(canary.json?.results).includes('sess-delta') && canary.json?.some?.some(row => row.id === 'sess-delta' && row.match === 'some'),
    `B4 两个词分在两条消息里:不算字面命中,作为「只有部分词」提示(实得 ${JSON.stringify([ids(canary.json?.results), ids(canary.json?.some)])})`);
  const typo = await search('powersell here string');
  ok(!ids(typo.json?.results).includes('sess-beta') && ids(typo.json?.some).includes('sess-beta'),
    `B5 拼写漂移(powersell):不冒充字面命中,仍作为提示出现(实得 ${JSON.stringify([ids(typo.json?.results), ids(typo.json?.some)])})`);
  // 编号写在别的语言的一句话里:问句里其余的词一个都对不上,编号自己就要把线程带出来;差一位的编号不行。
  const ticket = await search('What caused ticket ZX-7194?'), wrongTicket = await search('What caused ticket ZX-7195?');
  ok(ticket.json?.results?.length === 0 && ids(ticket.json?.some).join() === 'sess-delta' && !ids(wrongTicket.json?.some).length,
    `B5b 英文问句带编号:写着这个编号的中文线程作为提示出现(实得 ${JSON.stringify([ids(ticket.json?.results), ids(ticket.json?.some), ids(wrongTicket.json?.some)])})`);
  const near = await relatedSearch('流量 观察'), drift = await relatedSearch('powersell here string');
  if (withModel) ok(near.settled && ids(near.json.results).includes('sess-delta') && drift.settled && ids(drift.json.results).includes('sess-beta') && [...near.json.results, ...drift.json.results].every(row => row.match === 'related'),
    `B6 模型可用:两条都在「可能相关」里(${near.json?.state} ${JSON.stringify([ids(near.json?.results), ids(drift.json?.results)])})`);
  if (withModel) {
    // 用另一种语言问,一个词都对不上:只能靠意思找到。
    const english = await relatedSearch('How big should the first group for a new release be?'), download = await relatedSearch('How do we carry on after an interrupted download?');
    ok(english.settled && ids(english.json.results)[0] === 'sess-delta' && ids(download.json?.results)[0] === 'sess-epsilon', `B6b 模型可用:英文问句排第一的是那条中文线程(实得 ${JSON.stringify([ids(english.json?.results), ids(download.json?.results)])})`);
    // 中文里夹着一半以上的命令和英文词,按字母数算成英文:中文问句照样要找到它。
    const jargon = await relatedSearch('提交记录弄丢了怎么找回来？');
    ok(jargon.settled && ids(jargon.json.results)[0] === 'sess-zeta', `B6c 模型可用:答案里大半是命令和英文术语的中文线程排第一(实得 ${JSON.stringify(ids(jargon.json?.results))})`);
    // 问的事根本不存在,只是有一条线程里也有 reset 这个词:先给出过这条提示,第二组随后说它意思不近,页面就不列。
    const oven = 'Where is the oven reset?', shared = await search(oven), nothing = await relatedSearch(oven), S = await import(require('node:url').pathToFileURL(path.join(WB, 'app/public/js/session-search-state.js')).href);
    const page = S.searchSections({ results: shared.json?.results, some: shared.json?.some, related: nothing.json });
    ok(ids(shared.json?.some).includes('sess-zeta') && shared.json.asks === true && nothing.settled && nothing.json.far?.includes('sess-zeta') && !page.words.length && !page.related.length,
      `B6d 模型可用:整句问话只沾上一个寻常词的线程不列(实得 ${JSON.stringify([ids(shared.json?.some), nothing.json?.far, ids(page.related)])})`);
  }
  if (!withModel) ok(near.status === 200 && near.json?.ok === true && near.json.results.length === 0 && typeof near.json.state === 'string' && near.json.state !== 'ready',
    `B6 没有模型:「可能相关」为空并说明原因(${near.json?.state}),字面命中不受影响`);

  // ── C 脱敏:正文里粘过的密钥不能因为"搜了一下"就漏出去 ─────────────────────────────────
  const secret = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('provider 超时'), auth);
  const secretBody = JSON.stringify(secret.json || {});
  ok((secret.json?.results || []).some(r => r.id === 'sess-gamma'), 'C1 含密钥的会话本身能被搜到');
  ok(!secretBody.includes(FAKE_KEY), 'C2 响应里不含明文密钥(摘录过 redact,与 /api/audit 同一条脱敏路径)');

  // ── D 索引落盘与增量 ──────────────────────────────────────────────────────────────────────
  const indexRoot = path.join(HOME, 'sessions', '_fulltext-index-v1');
  function readTypedIndex() {
    const entries = {};
    for (const sid of fs.readdirSync(indexRoot)) {
      if (sid === 'state.json') continue;
      const manifest = path.join(indexRoot, sid, 'manifest.json');
      if (fs.existsSync(manifest)) entries[sid] = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    }
    return { state: JSON.parse(fs.readFileSync(path.join(indexRoot, 'state.json'), 'utf8')), entries };
  }
  ok(fs.existsSync(path.join(indexRoot, 'state.json')), 'D1 owned全文索引状态已落盘');
  const index1 = readTypedIndex();
  const listed = (await get(PORT, '/api/sessions', auth)).json?.sessions || [];
  ok(index1.state.schema === 1 && Object.keys(index1.entries).length === listed.length && Object.entries(index1.entries).every(([sid, entry]) => entry.schema === 1 && entry.format === 3 && entry.sessionId === sid && /^[a-f0-9]{32}$/.test(entry.generation) && Array.isArray(entry.shards)),
    `D2 typed manifest format3/schema1 且与会话列表一一对应(索引 ${Object.keys(index1.entries).length} 条 / 列表 ${listed.length} 条)`);
  ok(SESSIONS.every(fixture => fixture.id in index1.entries), 'D2b 夹具会话全在索引里');
  ok(Object.entries(index1.entries).every(([sid, entry]) => entry.shards.every(ref => {
    const bytes = fs.readFileSync(path.join(indexRoot, sid, entry.generation + '.' + ref.ordinal + '.json'));
    const shard = JSON.parse(bytes.toString('utf8'));
    return bytes.length <= 256 * 1024 && shard.schema === 1 && shard.sessionId === sid && shard.generation === entry.generation && shard.ordinal === ref.ordinal && shard.rows.length === ref.records && shard.rows.length <= 64 && shard.rows.every(row => typeof row.text === 'string' && row.text.length <= 4096 && Array.isArray(row.ranges) && row.ranges.length <= 4096);
  })), 'D3 完整全文使用有界256KiB shards和4096 canonical units窗口,没有8K会话采样上限');

  // 改一条会话的正文与 updatedAt -> 只有它的 stamp 变
  const betaHead = JSON.parse(fs.readFileSync(path.join(HOME, 'sessions', 'sess-beta.json'), 'utf8'));
  betaHead.updatedAt = '2026-09-09T00:00:00.000Z';
  betaHead.messageCount = 3;
  fs.writeFileSync(path.join(HOME, 'sessions', 'sess-beta.json'), JSON.stringify(betaHead, null, 2));
  fs.appendFileSync(path.join(HOME, 'sessions', 'sess-beta.messages.ndjson'),
    JSON.stringify({ role: 'user', content: '再加一条:顺便把编码统一成 UTF-8 无 BOM', createdAt: betaHead.updatedAt, turnSeq: 2 }) + '\n');
  fs.rmSync(path.join(HOME, 'sessions', 'index.json'), { force: true }); // 强制 listSessions 重扫,读到新的 head
  await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('编码统一'), auth);
  const index2 = readTypedIndex();
  const changedIds = Object.keys(index2.entries).filter(id => index2.entries[id].generation !== index1.entries[id]?.generation);
  ok(changedIds.length === 1 && changedIds[0] === 'sess-beta',
    `D4 只有被改动会话的generation改变(实得 ${JSON.stringify(changedIds)})`);
  const afterEdit = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('无 BOM 编码统一'), auth);
  ok((afterEdit.json?.results || []).some(r => r.id === 'sess-beta'), 'D5 新追加的正文立刻可搜到');

  // 只破坏已认证读取后的派生manifest JSON,保持原源/身份/AAD合同。
  const betaManifest = path.join(indexRoot, 'sess-beta', 'manifest.json');
  const betaBeforeRepair = index2.entries['sess-beta'];
  const betaSourceBeforeRepair = ['sess-beta.json', 'sess-beta.messages.ndjson'].map(name => ({ file: path.join(HOME, 'sessions', name), bytes: fs.readFileSync(path.join(HOME, 'sessions', name)) }));
  fs.writeFileSync(betaManifest, '{ this is not json');
  const afterCorrupt = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('here-string'), auth);
  ok(afterCorrupt.status === 200 && (afterCorrupt.json?.results || [])[0]?.id === 'sess-beta', 'D6 派生manifest JSON损坏时自动重建,搜索结果不受影响');
  const repaired = readTypedIndex().entries['sess-beta'];
  ok(repaired.schema === 1 && repaired.format === 3 && repaired.sessionId === 'sess-beta' && repaired.generation !== betaBeforeRepair.generation && betaSourceBeforeRepair.every(row => fs.readFileSync(row.file).equals(row.bytes)) && betaBeforeRepair.shards.every(ref => !fs.existsSync(path.join(indexRoot, 'sess-beta', betaBeforeRepair.generation + '.' + ref.ordinal + '.json'))), 'D7 损坏manifest已按完整原源proof发布合法新generation,源字节不变且旧shards已退役');

  // ── E 上限与形状 ──────────────────────────────────────────────────────────────────────────
  const limited = await get(PORT, '/api/sessions/search?limit=1&q=' + encodeURIComponent('一下'), auth);
  ok((limited.json?.results || []).length <= 1, 'E1 limit 生效');
  const shape = (bom.json?.results || [])[0] || {};
  ok(['id', 'title', 'cwd', 'updatedAt', 'pinned', 'messageCount', 'score', 'snippet'].every(key => key in shape),
    `E2 结果字段齐全(实得 ${Object.keys(shape).join(',')})`);

  // ── F 开关显式关 ──────────────────────────────────────────────────────────────────────────
  const off = await get(PORT_OFF, '/api/sessions/search?q=' + encodeURIComponent('here-string'), { 'x-wcw-token': tokenOff });
  // 错误体有两种形状:裸字符串,或被统一错误信封包成 {code,message,params}。
  // 118 波在 help.doc_missing 上栓过这一下(只判裸字符串 -> 恒假 -> 界面直接印 [object Object]),
  // 所以这里两种形状都接受；前端也只看 ok 不看 error 形状，任何一种都会回退子串过滤。
  const offError = off.json && (typeof off.json.error === 'string' ? off.json.error : off.json.error?.code);
  ok(off.json && off.json.ok === false && offError === 'session_search.disabled',
    `F1 显式关闭时端点明确回「已关闭」(实得 ${JSON.stringify(off.json)})`);
  ok(!fs.existsSync(path.join(HOME_OFF, 'sessions', '_search-index-v1.json')) && !fs.existsSync(path.join(HOME_OFF, 'sessions', '_fulltext-index-v1')),
    'F2 关闭时不建索引(零新增持久化面)');
  // ── G 116-5b 线程摘要:结果带名字与概括,且它们也进检索单元 ────────────────────────────
  const alphaRow = (bom.json?.results || []).find(r => r.id === 'sess-alpha') || {};
  ok(alphaRow.briefTitle === 'CSV 导出乱码' && alphaRow.briefGist === (sourceBound ? '' : '给导出的表格补上字节序标记'),
    `G1 摘要字段遵循当前模式的来源准入(实得 ${JSON.stringify({ briefTitle: alphaRow.briefTitle, briefGist: alphaRow.briefGist })})`);
  ok(alphaRow.title === '无关标题甲', 'G1b title 仍是原话(它是权威,也是 hover 全文与回退)');
  const byBrief = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('字节序标记'), auth);
  ok(byBrief.json?.results?.[0]?.id === 'sess-alpha' && byBrief.json.results[0].briefGist === '给导出的表格补上字节序标记',
    `G2 只出现在摘要里的词也能搜到(摘要进了检索单元,顺带提召回;实得 ${JSON.stringify((byBrief.json?.results || []).map(r => r.id))})`);
  const betaRow = (hereString.json?.results || []).find(r => r.id === 'sess-beta') || {};
  ok(!('briefTitle' in betaRow) && !('briefGist' in betaRow),
    'G3 没有摘要的会话这两个键根本不出现(存量载荷逐字节不变)');

  // ── H 搜得全、不搜垃圾(v2 索引与排序)─────────────────────────────────────────────────────────
  const middle = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('断点续传'), auth);
  ok((middle.json?.results || [])[0]?.id === 'sess-epsilon', `H1 长对话中间问过的事能搜到(${JSON.stringify((middle.json?.results || []).map(r => r.id))})`);
  ok(/断点续传/.test((middle.json?.results || [])[0]?.snippet || ''), 'H1b 摘录落在命中处');
  const noiseQuery = '噪声回执独有词 ZXQJ';
  const noisePreview = await get(PORT, '/api/sessions/search?preview=1&q=' + encodeURIComponent(noiseQuery), auth);
  ok(noisePreview.status === 200 && noisePreview.json?.lexicalPreview === true && noisePreview.json.coverage?.complete === true && noisePreview.json.results?.length === 0,
    `H2 后台回执 / 系统行不进词法索引(HTTP ${noisePreview.status}，索引完整 ${noisePreview.json?.coverage?.complete})`);
  const noise = await search(noiseQuery), noiseNear = await relatedSearch(noiseQuery);
  const shown = [...(noise.json?.results || []), ...(noise.json?.some || []), ...(noiseNear.json?.results || [])].map(row => row.snippet);
  ok(noise.json?.results?.length === 0 && !shown.some(text => /ZXQJ|噪声回执/.test(text)),
    `H2b 完整搜索与「可能相关」同样不拿回执来答(${JSON.stringify(shown)})`);
  // 只沾一个常见词的会话不算命中:「导出」只在 alpha 里出现,但查询另外两个词它都没有
  const weak = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('导出 季度报表 同比'), auth);
  ok(!(weak.json?.results || []).some(r => r.id === 'sess-alpha'), `H3 只沾一个词的会话不进结果(${JSON.stringify((weak.json?.results || []).map(r => r.id))})`);
  // 摘录取命中词最多的那一段
  const multi = await get(PORT, '/api/sessions/search?q=' + encodeURIComponent('Range 请求头'), auth);
  ok(/Range 请求头/.test((multi.json?.results || [])[0]?.snippet || ''), 'H4 摘录取命中查询词最多的那一段');

  const needle = 'OriginalUploadTailCitation', prefix = 'earlier '.repeat(2000), attachmentText = prefix + needle;
  const uploaded = await post(PORT, '/api/upload', { name: 'long-note.txt', data: Buffer.from(attachmentText).toString('base64') }, auth);
  const attachment = uploaded?.file;
  const ownedUpload = uploaded?.ok === true && /^file_[a-f0-9]{16}$/.test(attachment?.id || '') && attachment.name === 'long-note.txt';
  ok(ownedUpload && !attachment.textPreview.includes(needle), 'I1 真实上传的正文尾部不在持久化预览里');
  if (ownedUpload) {
    const sessionFile = path.join(HOME, 'sessions', 'sess-alpha.json');
    const head = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
    fs.appendFileSync(path.join(HOME, 'sessions', 'sess-alpha.messages.ndjson'), JSON.stringify({
      id: 'attachment_search_source', role: 'user', content: '资料附件', turnSeq: 2, attachments: [attachment],
    }) + '\n');
    fs.writeFileSync(sessionFile, JSON.stringify({ ...head, messageCount: head.messageCount + 1 }));
    const attachmentQuery = '/api/sessions/search?q=' + encodeURIComponent(needle);
    const found = await get(PORT, attachmentQuery, auth);
    const hit = found.json?.results?.find(row => row.id === 'sess-alpha');
    ok(found.status === 200 && hit?.reference?.messageId === 'attachment_search_source' && hit.reference.source === 'attachments.0.extractedText'
      && hit.reference.matchStart === prefix.length && hit.reference.matchEnd === attachmentText.length
      && found.json.coverage.attachments.unverifiedFullText === 0 && found.json.coverage.complete === true,
    'I2 搜索返回附件完整正文坐标和已验证覆盖率');
    const before = readTypedIndex().entries['sess-alpha'];
    fs.unlinkSync(path.join(HOME, 'uploads', attachment.id, attachment.name));
    const missing = await get(PORT, attachmentQuery, auth), after = readTypedIndex().entries['sess-alpha'];
    ok(missing.status === 200 && missing.json.results.length === 0 && missing.json.coverage.attachments.unverifiedFullText === 1
      && missing.json.coverage.complete === false && before.generation !== after.generation
      && before.shards.every(ref => !fs.existsSync(path.join(indexRoot, 'sess-alpha', before.generation + '.' + ref.ordinal + '.json'))),
    'I3 附件消失后拒绝旧命中并退役对应分片');
  }
  const pause = await post(PORT, '/api/config', { sessionSearchIndexPausedV1: true }, auth);
  ok(pause?.ok === true && pause.config.sessionSearchIndexPausedV1 === true
    && JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8')).sessionSearchIndexPausedV1 === true,
  'J1 用户的暂停选择经配置入口持久化');
  const pendingFile = path.join(HOME, 'sessions', 'sess-delta.json');
  const pendingHead = JSON.parse(fs.readFileSync(pendingFile, 'utf8'));
  fs.appendFileSync(path.join(HOME, 'sessions', 'sess-delta.messages.ndjson'), JSON.stringify({
    id: 'session_pending_search_source', role: 'user', content: 'PendingIndexSourceNeedle', turnSeq: 2,
  }) + '\n');
  fs.writeFileSync(pendingFile, JSON.stringify({ ...pendingHead, messageCount: pendingHead.messageCount + 1 }));
  const pausedReady = await get(PORT, '/api/sessions/search?q=here-string', auth);
  const pausedNew = await get(PORT, '/api/sessions/search?q=PendingIndexSourceNeedle', auth);
  ok(pausedReady.status === 200 && pausedReady.json?.results?.[0]?.id === 'sess-beta'
    && pausedNew.status === 200 && pausedNew.json.coverage.phase === 'paused'
    && pausedNew.json.coverage.pendingSessions >= 1 && pausedNew.json.results.length === 0,
  'J2 暂停期间已有分片可查，变更后的源明确显示待构建 '+JSON.stringify({existing:pausedReady.json?.results?.map(r=>r.id),pending:pausedNew.json?.coverage?.pendingSessions,results:pausedNew.json?.results?.map(r=>r.id),status:[pausedReady.status,pausedNew.status]}));
  const resume = await post(PORT, '/api/config', { sessionSearchIndexPausedV1: false }, auth);
  const resumed = await get(PORT, '/api/sessions/search?q=PendingIndexSourceNeedle', auth);
  ok(resume?.ok === true && resume.config.sessionSearchIndexPausedV1 === false
    && resumed.status === 200 && resumed.json.coverage.phase === 'idle'
    && resumed.json.results[0]?.reference?.messageId === 'session_pending_search_source',
  'J3 恢复后下一次搜索会从已提交的新源构建分片');
} finally {
  kill(server);
  kill(serverOff);
  let terminalTimer; const terminal = await Promise.race([Promise.all([serverDone, serverOffDone]).then(() => true), new Promise(resolve => { terminalTimer = setTimeout(() => resolve(false), 5000); })]); clearTimeout(terminalTimer);
  ok(terminal, 'L1 两个owned服务均实际exit+close后结束,有界5s且不将cleanup当成功');
  if (terminal) fs.rmSync(runRoot, { recursive: true, force: true, maxRetries: 3 });
}

console.log(`SESSION SEARCH E2E: ${failed ? 'FAIL (' + failed + ')' : 'ALL PASS'}`);
process.exit(failed ? 1 : 0);
})();
