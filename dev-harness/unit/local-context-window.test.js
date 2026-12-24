'use strict';
require('../lib/self-isolate-home.js');
// 3.1 本机模型的窗口与工具结果预算要「说实话」(Ollama / LM Studio / llama.cpp / vLLM 在 localhost 或局域网)。
//   [L1] 本机 / 局域网端点(04h providerBaseIsLocalOrLan)不吃远端的 1M 口径:名称表用原值,未知模型 32K;远端照旧 ≥1M
//        (用户 2026-09-22 的拍板只管远端)。
//   [L2] Ollama 优先【运行时】窗口:/api/ps 的 context_length、/api/show parameters 的 num_ctx 胜过 model_info 的训练长度;
//        只知道训练长度时按 32K 封顶,手动覆盖(contextWindowOverrides)仍然优先。
//   [L3] 探测缓存 10 分钟 TTL 过期后,本机端点不退回任何更大的默认值;回合边界的 refreshLocalContextProbe 重探并拿到新值。
//        远端过期仍按旧行为丢弃。
//   [L3b] Ollama 空闲卸载模型(默认 keep_alive 5 分钟 < TTL):过期重探时 /api/ps 不再列它、只拿到 /api/show 的训练长度 ——
//        训练长度不覆盖已知的运行时窗口;条目仍算过期,模型再加载后的重探更新它。远端维持后写覆盖。
//   [L4] 工具结果预算:窗口 ≥128K(或未知)时所有站点保持今日数值,16K 窗口同比例缩小;被截的结果仍带续读游标/提示。
//   [L4b] 同上,git_diff(40K diff / 6K stat)与 agent_result 的页(resultCap)两处源头。
//   [L4c] 同上,管家三件读(steward_web_fetch / steward_file_read / steward_thread_artifact_read)的 12000 页:≥128K 与未知窗口
//        逐字不变;小窗口每页原样放得进模型上限(不被从中间挖洞),按 nextOffset 逐页拼回原文;行模式同样放得进。
//   [L5] 前端 ctxWindowGuess 的表与判据、前端 providerBaseIsLocalOrLan 与服务端逐行/逐条一致;设置页本机提示两语两份一致,
//        并点名 llama.cpp --ctx-size 与本机 / 局域网上的中转网关(要手填上游窗口)。
//   [L6] 结构锁:主回合里普通原生工具与代理编排两条结果编码路径按本批实际窗口收口;控制面(目录骨架)保持平口径;
//        主回合与子代理都在判压缩预算之前调 refreshLocalContextProbe(迭代边界重探)。
// 反向验证:RUYI_TEST_SERVER_JS=<修前 server.js> 跑本件,[L1]–[L5] 全红(新符号缺席时按 null 处理,红在断言上);[L6] 读 src,
// 修前 09 的原生工具 / 代理编排两处编码不带窗口、两处循环都不重探 → 红。[L3b] / [L4c] 在复核前的实现上也红(训练长度覆盖
// 运行时值 → 32K 兜底;管家页恒 12000 → 小窗口上限从中间挖洞)。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const HOME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-local-ctx-'));
process.env.RUYI_HOME = HOME_DIR;
process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME_DIR;
process.env.WCW_TEST_ALLOW_LOOPBACK = '1';   // web_fetch 读本机夹具页(只本件进程内生效)
for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) delete process.env[key];

const { loadServerInternals } = require('../lib/server-internals');
const { functionBlock } = require('../lib/source-slice');
const S = loadServerInternals(['resolveContextWindow', 'contextWindowFromTable', 'providerContextWindow', 'providerConversationContextWindow',
  'agentNodeContextWindow', 'fetchOpenAiModels', 'cachedContextLength', 'cacheContextLength', 'modelTextReadMax', 'truncateToolResult',
  'toolCall', 'DesktopShell', 'CONTEXT_WINDOW_FALLBACK', 'MODEL_CONTEXT_TABLE', 'providerBaseIsLocalOrLan',
  'gitDiff', 'activeAgentRuns', 'archiveAgentNodeResult', 'agentRunResultSlice', 'createSession', 'saveSession'], { withEval: true });
// 新符号:修前不存在时拿到 null,断言照常执行、红在断言上(而不是整件加载失败)。
const optional = name => S.__eval(`typeof ${name} === 'undefined' ? null : ${name}`);
const toolResultBudgetChars = optional('toolResultBudgetChars');
const refreshLocalContextProbe = optional('refreshLocalContextProbe');
const LOCAL_FALLBACK = optional('LOCAL_CONTEXT_WINDOW_FALLBACK');

const REPO = path.resolve(__dirname, '../..');
const overrideKey = (engine, routeId, model) => JSON.stringify([engine, routeId, model]);
const servers = [];
after(async () => {
  for (const s of servers) await new Promise(resolve => s.close(resolve));
  fs.rmSync(HOME_DIR, { recursive: true, force: true });
});

// 假 Ollama:OpenAI 兼容的 /v1/models 不带窗口;原生 /api/ps、/api/show 的应答由 state 决定;记下每条请求。
async function fakeOllama(state) {
  const hits = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      hits.push(req.method + ' ' + req.url);
      res.setHeader('content-type', 'application/json');
      if (req.method === 'GET' && req.url === '/v1/models') return res.end(JSON.stringify({ object: 'list', data: state.models.map(id => ({ id, object: 'model' })) }));
      if (req.method === 'GET' && req.url === '/api/ps') {
        if (!state.ps) { res.statusCode = 404; return res.end('{}'); }
        return res.end(JSON.stringify({ models: Object.entries(state.ps).map(([name, context_length]) => ({ name, model: name, context_length })) }));
      }
      if (req.method === 'POST' && req.url === '/api/show') {
        const model = JSON.parse(raw || '{}').model;
        return res.end(JSON.stringify({ parameters: state.numCtx ? `stop "<|eot_id|>"\nnum_ctx                        ${state.numCtx}` : 'stop "<|eot_id|>"',
          model_info: { 'general.architecture': 'llama', 'llama.context_length': state.training, 'general.name': model } }));
      }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${server.address().port}`, hits };
}

test('[L1] 本机 / 局域网端点不抬到 1M:表原值、未知模型保守 32K;远端口径不变', () => {
  for (const baseUrl of ['http://127.0.0.1:11434/v1', 'http://localhost:1234/v1', 'http://192.168.1.20:8000/v1', 'http://ollama:11434', 'http://gpu-box.lan:8080/v1']) {
    const known = { id: 'local', baseUrl, model: 'llama3.1:8b' };
    assert.deepEqual(S.resolveContextWindow(known), { value: 131072, source: 'table' }, baseUrl + ' known model');
    assert.equal(S.contextWindowFromTable('llama3.1:8b', known), 131072);
    const unknown = { id: 'local', baseUrl, model: 'my-finetune' };
    assert.deepEqual(S.resolveContextWindow(unknown), { value: 32768, source: 'fallback' }, baseUrl + ' unknown model');
    assert.equal(S.providerContextWindow(unknown, 'my-finetune'), 32768);
    assert.equal(S.agentNodeContextWindow({ engine: 'openai', model: 'my-finetune' }, unknown, {}), 32768);
    assert.equal(S.resolveContextWindow({ ...unknown, model: 'qwen3.5-27b' }).value, 32768, 'table value as written (qwen3.5 = 32768)');
  }
  // 远端(含不带 baseUrl 的调用方)保持 2026-09-22 的拍板:名称猜测至少 1M,未知 1M。
  const remote = { id: 'remote', baseUrl: 'https://api.example.com/v1', model: 'llama3.1:8b' };
  assert.deepEqual(S.resolveContextWindow(remote), { value: 1000000, source: 'table' });
  assert.deepEqual(S.resolveContextWindow({ ...remote, model: 'my-finetune' }), { value: S.CONTEXT_WINDOW_FALLBACK, source: 'fallback' });
  assert.equal(S.CONTEXT_WINDOW_FALLBACK, 1000000);
  assert.equal(S.contextWindowFromTable('llama3.1:8b'), 1000000);
  assert.equal(S.resolveContextWindow(null, 'my-finetune').value, 1000000, 'Agent CLI 路由(无 provider)不受影响');
  assert.equal(LOCAL_FALLBACK, 32768, 'LOCAL_CONTEXT_WINDOW_FALLBACK');
  // 手动窗口与会话覆盖仍然优先。
  assert.deepEqual(S.resolveContextWindow({ id: 'local', baseUrl: 'http://127.0.0.1:11434/v1', model: 'x', contextWindow: 65536 }), { value: 65536, source: 'manual' });
  const config = { contextWindowOverrides: { [overrideKey('openai', 'local', 'my-finetune')]: 200000 } };
  assert.equal(S.providerConversationContextWindow(config, { id: 'local', baseUrl: 'http://127.0.0.1:11434/v1', model: 'my-finetune' }, 'my-finetune'), 200000);
});

test('[L2] Ollama:运行时窗口(/api/ps、num_ctx)胜过训练长度;只知训练长度时封顶 32K,手动覆盖仍优先', async () => {
  const state = { models: ['llama3.1:8b', 'qwen3:8b', 'gemma4:e2b'], ps: { 'llama3.1:8b': 8192 }, training: 131072, numCtx: 0 };
  const o = await fakeOllama(state);
  const provider = { id: 'ollama', label: 'Ollama', baseUrl: o.url + '/v1', model: 'llama3.1:8b' };
  const listed = await S.fetchOpenAiModels(provider, 4000);
  assert.equal(listed.ok, true);
  const byId = Object.fromEntries(listed.models.map(m => [m.id, m.contextLength]));
  assert.equal(byId['llama3.1:8b'], 8192, '已加载模型取 /api/ps 的运行时窗口,不取 131072 训练长度');
  assert.equal(byId['qwen3:8b'], 32768, '只知训练长度:清单报的也是封顶后的生效值');
  assert.deepEqual(S.resolveContextWindow(provider), { value: 8192, source: 'probe' });
  assert.deepEqual(S.resolveContextWindow({ ...provider, model: 'qwen3:8b' }), { value: 32768, source: 'fallback' }, '训练长度 131072 封顶到 32K,来源仍算猜测');
  const config = { contextWindowOverrides: { [overrideKey('openai', 'ollama', 'qwen3:8b')]: 131072 } };
  assert.equal(S.providerConversationContextWindow(config, { ...provider, model: 'qwen3:8b' }, 'qwen3:8b'), 131072, '用户显式覆盖优先于封顶');
  // Modelfile 写死的 num_ctx 也是运行时值(换一个端点,缓存键不同)。
  const pinned = await fakeOllama({ models: ['mistral:7b'], ps: null, training: 32768, numCtx: 16384 });
  const p2 = { id: 'ollama-2', label: 'Ollama', baseUrl: pinned.url + '/v1', model: 'mistral:7b' };
  await S.fetchOpenAiModels(p2, 4000);
  assert.deepEqual(S.resolveContextWindow(p2), { value: 16384, source: 'probe' });
  // 先问 /api/ps(一次),只有没加载的模型才去 /api/show。
  assert.equal(o.hits.filter(h => h === 'GET /api/ps').length, 1);
  assert.equal(o.hits.filter(h => h === 'POST /api/show').length, 2);
});

test('[L3] TTL 过期:本机端点不退回 1M,回合边界重探拿到服务端的新窗口;远端过期照旧丢弃', async (t) => {
  const state = { models: ['phi4:14b'], ps: { 'phi4:14b': 8192 }, training: 16384, numCtx: 0 };
  const o = await fakeOllama(state);
  const provider = { id: 'ollama-ttl', label: 'Ollama', baseUrl: o.url + '/v1', model: 'phi4:14b' };
  // 先走既有的探测入口(/api/models 与测试连接用的那一个),再快进时钟过 TTL。
  await S.fetchOpenAiModels(provider, 4000);
  const probed = S.resolveContextWindow(provider);
  assert.equal(probed.source, 'probe');
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; });
  const at = realNow();
  Date.now = () => at + 11 * 60 * 1000;   // 过了 10 分钟 TTL
  const stale = S.resolveContextWindow(provider);
  assert.deepEqual(stale, probed, '过期后保留最近一次已知的探测值,不退回 1M / 表值');
  assert.notEqual(S.providerContextWindow(provider, 'phi4:14b'), 1000000);
  assert.deepEqual(stale, { value: 8192, source: 'probe' }, '而且是 /api/ps 的运行时值');
  // 回合边界的重探:过期 / 缺失才探,新鲜的运行时值不探。
  assert.equal(typeof refreshLocalContextProbe, 'function', 'refreshLocalContextProbe');
  state.ps['phi4:14b'] = 4096;   // 用户把 OLLAMA_CONTEXT_LENGTH 调小后重启了服务端
  const before = o.hits.filter(h => h === 'GET /api/ps').length;
  assert.equal(await refreshLocalContextProbe(provider, 'phi4:14b'), true, '过期 → 重探');
  assert.equal(o.hits.filter(h => h === 'GET /api/ps').length, before + 1);
  assert.deepEqual(S.resolveContextWindow(provider), { value: 4096, source: 'probe' });
  assert.equal(await refreshLocalContextProbe(provider, 'phi4:14b'), false, '刚探到的运行时值是新鲜的,不再重探');
  const fresh = { id: 'ollama-cold', label: 'Ollama', baseUrl: o.url + '/v1', model: 'phi4:14b' };
  assert.equal(await refreshLocalContextProbe(fresh, 'phi4:14b'), true, '冷启动(缓存缺失)时回合边界会探');
  assert.equal(S.resolveContextWindow(fresh).value, 4096);
  // 从没报过窗口的通用本机端点(LM Studio、llama.cpp、测试假件…):回合边界不冷探(不多打 GET /models);
  // 摘要内核在窗口是兜底值时仍冷探(opts.cold,修前同义)。
  const generic = { id: 'lmstudio', label: 'LM Studio', baseUrl: o.url + '/v1', model: 'phi4:14b' };
  const hitsBefore = o.hits.length;
  assert.equal(await refreshLocalContextProbe(generic, 'phi4:14b'), false, '通用本机端点冷启动不在回合边界探');
  assert.equal(o.hits.length, hitsBefore, '没有发出任何请求');
  assert.equal(await refreshLocalContextProbe(generic, 'phi4:14b', 2500, { cold: true }), true, '摘要内核冷探');
  assert.deepEqual(o.hits.slice(hitsBefore), ['GET /v1/models'], '非 Ollama 端点只问 OpenAI 兼容清单,不碰 /api/ps、/api/show');
  assert.deepEqual(S.resolveContextWindow(generic), { value: 32768, source: 'fallback' }, '清单不报窗口 → 本机保守兜底');
  // 远端:过期的探测值照旧丢弃(行为不变),回到远端的 1M 口径;refreshLocalContextProbe 不碰远端。
  const remote = { id: 'remote-ttl', baseUrl: 'https://api.example.com/v1', model: 'my-remote' };
  S.cacheContextLength(remote, 'my-remote', 200000);
  assert.equal(S.resolveContextWindow(remote).value, 200000);
  Date.now = () => at + 22 * 60 * 1000;
  assert.deepEqual(S.resolveContextWindow(remote), { value: 1000000, source: 'fallback' });
  assert.equal(await refreshLocalContextProbe(remote, 'my-remote'), false);
});

test('[L3b] Ollama 空闲卸载模型后重探只拿到训练长度:保留已知运行时窗口,模型再加载后的重探再更新', async (t) => {
  const state = { models: ['llama3.1:8b'], ps: { 'llama3.1:8b': 8192 }, training: 131072, numCtx: 0 };
  const o = await fakeOllama(state);
  const provider = { id: 'ollama-keepalive', label: 'Ollama', baseUrl: o.url + '/v1', model: 'llama3.1:8b' };
  await S.fetchOpenAiModels(provider, 4000);
  assert.deepEqual(S.resolveContextWindow(provider), { value: 8192, source: 'probe' }, '模型已加载:/api/ps 的运行时窗口');
  const realNow = Date.now;
  t.after(() => { Date.now = realNow; });
  const at = realNow();
  Date.now = () => at + 11 * 60 * 1000;   // 过了 10 分钟 TTL;Ollama 默认 keep_alive 5 分钟,模型早已卸载
  state.ps = {};
  assert.equal(typeof refreshLocalContextProbe, 'function', 'refreshLocalContextProbe');
  const shows = () => o.hits.filter(h => h === 'POST /api/show').length;
  const showsBefore = shows();
  assert.equal(await refreshLocalContextProbe(provider, 'llama3.1:8b'), true, '过期 → 回合边界重探');
  assert.equal(shows(), showsBefore + 1, '/api/ps 不再列这个模型,重探落到 /api/show(只有训练长度 131072)');
  assert.deepEqual(S.resolveContextWindow(provider), { value: 8192, source: 'probe' }, '训练长度不覆盖已知的运行时窗口(修前:32768 fallback)');
  assert.equal(S.providerConversationContextWindow({}, provider, 'llama3.1:8b'), 8192);
  assert.equal(S.modelTextReadMax({}, provider, 'llama3.1:8b', 1), toolResultBudgetChars(8192, 50000), 'file_read 页仍按 8K 窗口缩');
  // 设置页 / 测试连接的同一探测入口,清单里报的也是保留下来的运行时窗口。
  const listed = await S.fetchOpenAiModels(provider, 4000);
  assert.equal(listed.models.find(m => m.id === 'llama3.1:8b').contextLength, 8192);
  // 条目仍算过期(at 没被训练长度读数刷新):下一个迭代(过了 60s 节流)模型已被这一回合的请求加载,重探拿到新的运行时值。
  state.ps = { 'llama3.1:8b': 16384 };
  Date.now = () => at + 12 * 60 * 1000 + 1;
  assert.equal(await refreshLocalContextProbe(provider, 'llama3.1:8b'), true, '仍过期 → 再探');
  assert.deepEqual(S.resolveContextWindow(provider), { value: 16384, source: 'probe' });
  assert.equal(await refreshLocalContextProbe(provider, 'llama3.1:8b'), false, '新鲜的运行时值不再探');
  // 没有运行时值时,训练长度照常记下(封顶兜底,同 [L2]);远端维持修前的后写覆盖。
  const remote = { id: 'remote-kind', baseUrl: 'https://api.example.com/v1', model: 'm' };
  S.cacheContextLength(remote, 'm', 8192, 'runtime');
  S.cacheContextLength(remote, 'm', 131072, 'training');
  assert.deepEqual(S.resolveContextWindow(remote), { value: 131072, source: 'probe' });
});

test('[L4] 工具结果预算:≥128K 与未知窗口保持今日数值,16K 窗口同比例缩小;截断仍可续读', async () => {
  const big = JSON.stringify({ ok: true, code: 0, stdout: 'line of build output\n'.repeat(6000), stderr: 'boom', timedOut: false });
  assert.equal(S.truncateToolResult('powershell_run', big, 0, 1000000), S.truncateToolResult('powershell_run', big), '大窗口与修前同一结果');
  assert.ok(S.truncateToolResult('powershell_run', big, 0, 131072).length > 50000);
  const small = JSON.parse(S.truncateToolResult('powershell_run', big, 0, 16384));
  assert.ok(JSON.stringify(small).length <= 3538, 'length ' + JSON.stringify(small).length);
  assert.equal(small.stderr, 'boom');
  assert.match(small._truncated.hint, /file_read/);

  assert.equal(typeof toolResultBudgetChars, 'function', 'toolResultBudgetChars');
  for (const w of [0, undefined, 128000, 131072, 262144, 1000000]) {
    assert.equal(toolResultBudgetChars(w), 60000, `generic cap @${w}`);
    assert.equal(toolResultBudgetChars(w, 50000), 50000);
    assert.equal(toolResultBudgetChars(w, 44000), 44000);
    assert.equal(toolResultBudgetChars(w, 40000), 40000);
    assert.equal(toolResultBudgetChars(w, 20000), 20000);
  }
  // 16K:通用上限 ≈ 窗口 6% 的 token 折成字符(16384 × 0.06 × 3.6 ≈ 3538),其余站点同一比例。
  assert.equal(toolResultBudgetChars(16384), 3538);
  assert.equal(toolResultBudgetChars(16384, 50000), 2949);
  assert.ok(toolResultBudgetChars(8000) === 3000 && toolResultBudgetChars(4096) === 3000, '下限 3000 字符');


  // file_read 页:大窗口 50K(修前的硬下限),16K 窗口缩到同比例的页。
  const local = { id: 'lm', baseUrl: 'http://127.0.0.1:1234/v1', model: 'my-finetune', contextWindow: 16384 };
  assert.equal(S.modelTextReadMax({}, { ...local, contextWindow: 1000000 }, 'my-finetune', 1), 200000);
  assert.equal(S.modelTextReadMax({}, { id: 'r', baseUrl: 'https://api.example.com/v1', model: 'm' }, 'm', 1), 50000);
  assert.equal(S.modelTextReadMax({}, local, 'my-finetune', 1), 3276, '16K 窗口:页 = max(比例页, 窗口/5)');

  // web_fetch(真分发):16K 窗口的页放得进模型上限,带 nextOffset 续读;不知道窗口时仍是 20K 默认页。
  const text = '正文段落 paragraph\n'.repeat(4000);
  const page = http.createServer((req, res) => { res.setHeader('content-type', 'text/plain; charset=utf-8'); res.end(text); });
  await new Promise(resolve => page.listen(0, '127.0.0.1', resolve)); servers.push(page);
  const url = `http://127.0.0.1:${page.address().port}/doc.txt`;
  const wide = await S.toolCall('web_fetch', { url }, { contextWindow: 1000000 });
  assert.equal(wide.ok, true, JSON.stringify(wide).slice(0, 300));
  assert.equal(wide.text.length, 20000, '大窗口默认页不变');
  const narrow = await S.toolCall('web_fetch', { url }, { contextWindow: 16384 });
  const encoded = S.truncateToolResult('web_fetch', JSON.stringify(narrow), 0, 16384);
  assert.equal(encoded, JSON.stringify(narrow), '小窗口的页本身就放得进模型上限,不会被从中间挖洞');
  assert.ok(narrow.text.length < 3538 && narrow.nextOffset === narrow.text.length && narrow.truncated === true);
  const next = await S.toolCall('web_fetch', { url, offset: narrow.nextOffset }, { contextWindow: 16384 });
  assert.equal(next.offset, narrow.nextOffset);
  assert.equal(narrow.text + next.text, text.slice(0, next.nextOffset), '续读无缝');

  // 命令输出(04 runProcess 的源头整形):16K 窗口的合计上限按同一比例缩。
  const script = path.join(HOME_DIR, 'chatty.js');
  fs.writeFileSync(script, "process.stdout.write('x'.repeat(200000) + '\\nTAIL-MARKER\\n'); process.stderr.write('warn\\n');");
  const budget = w => base => toolResultBudgetChars(w, base);
  const full = await S.DesktopShell.runProcess(process.execPath, [script], { shape: true, timeoutMs: 30000 });
  const sameAsToday = await S.DesktopShell.runProcess(process.execPath, [script], { shape: true, timeoutMs: 30000, budget: budget(1000000) });
  const scaled = await S.DesktopShell.runProcess(process.execPath, [script], { shape: true, timeoutMs: 30000, budget: budget(16384) });
  assert.equal(sameAsToday.stdout, full.stdout, '大窗口:与不传预算逐字一致');
  assert.ok(full.stdout.length > 30000 && scaled.stdout.length < 3000, `full ${full.stdout.length} / scaled ${scaled.stdout.length}`);
  assert.ok(scaled.stdout.endsWith('TAIL-MARKER\n') && /已省略/.test(scaled.stdout) && /file_read/.test(scaled.hint), '头尾 + 省略标记 + 续读提示');
});

test('[L4b] git_diff 与 agent_result 两处源头预算:≥128K 与修前逐字一致,16K 窗口按同一比例缩、仍可续读', async () => {
  assert.equal(typeof toolResultBudgetChars, 'function', 'toolResultBudgetChars');
  const budget = w => base => toolResultBudgetChars(w, base);
  // git_diff:今日 40K diff / 6K stat;16K 窗口同比例缩,truncated:true + stat 仍在(工具说明:Big diffs → truncated + stat; use path)。
  const repo = fs.mkdtempSync(path.join(HOME_DIR, 'repo-'));
  const git = (...args) => require('node:child_process').execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { stdio: 'pipe' });
  git('init', '-q');
  for (const name of ['a.txt', 'b.txt']) fs.writeFileSync(path.join(repo, name), 'base\n');
  git('add', '.'); git('commit', '-q', '-m', 'base');
  for (const name of ['a.txt', 'b.txt']) fs.writeFileSync(path.join(repo, name), Array.from({ length: 3000 }, (_, i) => `changed line ${i} of ${name}`).join('\n') + '\n');
  const today = await S.gitDiff({ cwd: repo });
  const wide = await S.gitDiff({ cwd: repo }, { budget: budget(1000000) });
  assert.equal(today.ok, true, JSON.stringify(today).slice(0, 300));
  assert.equal(JSON.stringify(wide), JSON.stringify(today), '大窗口与不传预算逐字一致');
  assert.ok(today.truncated === true && JSON.stringify(today.diff).length > 30000, 'fixture diff exceeds today\'s 40K budget');
  const narrow = await S.gitDiff({ cwd: repo }, { budget: budget(16384) });
  assert.equal(narrow.truncated, true);
  assert.ok(JSON.stringify(narrow.diff).length <= toolResultBudgetChars(16384, 40000), 'diff ' + JSON.stringify(narrow.diff).length);
  assert.match(narrow.stat, /a\.txt/, 'stat 仍列出每个文件,模型可按 path 逐个看');
  assert.ok(JSON.stringify(narrow).length <= toolResultBudgetChars(16384), 'whole result fits the model-visible cap: ' + JSON.stringify(narrow).length);

  // agent_result:页按 resultCap 缩;小窗口下每页本身放得进模型上限(10 的通用收缩不再挖洞),逐页拼回原文。
  const node = { id: 'worker', status: 'succeeded' };
  const run = { id: 'run_local_window', sessionId: 'session_local_window', nodes: [node], status: 'succeeded' };
  S.activeAgentRuns.set(run.id, { run });
  try {
    const full = '本机小窗口的子代理产出 "quoted" \\ path\n'.repeat(1500);
    S.archiveAgentNodeResult(node, full);
    const slice = (offset, resultCap) => S.agentRunResultSlice({ sessionId: run.sessionId, runId: run.id, offset, maxChars: 40000, ...(resultCap === undefined ? {} : { resultCap }) });
    assert.deepEqual(await slice(0, toolResultBudgetChars(1000000)), await slice(0), '大窗口与修前同一页');
    const cap = toolResultBudgetChars(16384);
    let assembled = '', pages = 0;
    for (let page = await slice(0, cap); ; page = await slice(page.nextOffset, cap)) {
      const encoded = S.truncateToolResult('agent_result', JSON.stringify(page), 0, 16384);
      assert.equal(encoded, JSON.stringify(page), 'page ' + pages + ' is not shrunk by the model-visible cap');
      assert.equal(page.offset, assembled.length);
      assembled += page.text; pages++;
      if (!page.truncated) break;
      assert.ok(pages < 200);
    }
    assert.equal(assembled, full, '逐页拼回原文,没有洞');
    assert.ok(pages > 10, 'pages ' + pages);

    // 失败节点也可分页回读。错误副本、结构化结果、长路径清单本身就可能超过 8K 模型的整页预算。
    node.status = 'failed';
    node.result = '';
    node.error = '请求失败\n'.repeat(1000);
    node.structuredResult = { extra: '长'.repeat(1600) };
    node.artifacts = Array.from({ length: 20 }, (_, i) => 'path/' + i + '/' + 'b'.repeat(180));
    const cap8k = toolResultBudgetChars(8192);
    const wide = await slice(0, toolResultBudgetChars(131072));
    assert.equal(wide.error.length, 4000);
    assert.equal(wide.artifacts.length, 20);
    assert.deepEqual(wide.structuredResult, node.structuredResult);
    let error = '';
    do {
      const page = await slice(error.length, cap8k);
      assert.equal(page.status, 'failed');
      assert.equal(page.offset, error.length);
      assert.ok(page.text.length > 0 && page.text.length <= node.error.length - error.length);
      assert.equal(S.truncateToolResult('agent_result', JSON.stringify(page), 0, 8192), JSON.stringify(page));
      error += page.text;
      assert.equal(page.nextOffset, error.length < node.error.length ? error.length : undefined);
    } while (error.length < node.error.length);
    assert.equal(error, node.error);
  } finally { S.activeAgentRuns.delete(run.id); }
});

// 管家回合同样是 09 runOpenAiTurn 的原生工具批:ctx.contextWindow 进管家工具,编码按同一窗口收口([L6] 钉调用点)。
// 修前管家三件读的源头页恒为 12000(工作区文件的行模式整页预算 52K):本机 32K 窗口的模型可见上限只有约 7K,通用收缩从
// 页中间挖掉约 5.5K,nextOffset 却指向页尾之后 —— 管家照 nextOffset 续读,那段永远补不上。
test('[L4c] 管家三件读:≥128K 与未知窗口页长不变;小窗口每页原样放得进模型上限,逐页拼回原文', async () => {
  assert.equal(typeof toolResultBudgetChars, 'function', 'toolResultBudgetChars');
  const ws = fs.mkdtempSync(path.join(HOME_DIR, 'steward-ws-'));
  const fileText = ('管家读页 steward "page" \\ 路径 line\n').repeat(700);
  const file = path.join(ws, 'notes.txt');
  fs.writeFileSync(file, fileText);
  fs.writeFileSync(path.join(HOME_DIR, 'config.json'), JSON.stringify({ stewardEnabledV1: true, stewardReadBudgetChars: 400000,
    defaultWorkspace: ws, workspaces: [{ path: ws, read: true }] }));
  const delivered = await S.createSession({ title: 'local-window delivered', cwd: ws });
  delivered.mission = { result: { status: 'complete', artifacts: [{ path: file, kind: 'file', turnSeq: 1 }] } };
  await S.saveSession(delivered);
  const page = http.createServer((req, res) => { res.setHeader('content-type', 'text/plain; charset=utf-8'); res.end(fileText); });
  await new Promise(resolve => page.listen(0, '127.0.0.1', resolve)); servers.push(page);
  const url = `http://127.0.0.1:${page.address().port}/steward.txt`;
  let seq = 0;   // 每次一个新回合:管家读预算按回合记账,别让本件自己把预算吃光
  const ctx = contextWindow => ({ session: { id: 'steward', kind: 'steward', turnSeq: 5000 + (++seq) }, ...(contextWindow === undefined ? {} : { contextWindow }) });
  const unwrap = content => content.split('\n').slice(2, -1).join('\n');   // 去掉 <external-content> 围栏的开头两行与结尾一行
  const tools = [
    ['steward_web_fetch', offset => ({ url, offset })],
    ['steward_file_read', offset => ({ path: file, offset })],
    ['steward_thread_artifact_read', offset => ({ sessionId: delivered.id, path: file, offset })],
  ];
  for (const [name, args] of tools) {
    for (const w of [undefined, 131072, 1000000]) {
      const first = await S.toolCall(name, args(0), ctx(w));
      assert.equal(first.ok, true, name + ' ' + JSON.stringify(first).slice(0, 300));
      assert.equal(unwrap(first.content).length, 12000, `${name} @${w}: today's 12000-char page`);
      assert.equal(first.nextOffset, 12000);
    }
    for (const w of [32768, 16384, 8192]) {
      const expectedPage = toolResultBudgetChars(w, 12000);
      let assembled = '', pages = 0;
      for (let offset = 0; ; ) {
        const result = await S.toolCall(name, args(offset), ctx(w));
        assert.equal(result.ok, true, name + ' ' + JSON.stringify(result).slice(0, 300));
        const text = unwrap(result.content);
        assert.equal(result.offset, assembled.length, `${name} @${w} page ${pages} offset`);
        assert.ok(text.length > 0 && text.length <= expectedPage, `${name} @${w} page ${pages}: ${text.length} > ${expectedPage}`);
        const encoded = S.truncateToolResult(name, JSON.stringify(result), 0, w);
        assert.equal(encoded, JSON.stringify(result), `${name} @${w} page ${pages} passes the model-visible cap unchanged (no middle hole)`);
        assembled += text; pages++;
        if (result.nextOffset === undefined) break;
        assert.equal(result.nextOffset, assembled.length, `${name} @${w} cursor`);
        offset = result.nextOffset;
        assert.ok(pages < 200);
      }
      assert.equal(assembled, fileText, `${name} @${w}: pages reassemble the source`);
      assert.ok(pages > 1, `${name} @${w} pages ${pages}`);
    }
  }
  // 工作区文件 / 交付文件的行模式(不传 offset):今日行模式整页预算 52K,小窗口也压到管家页,原样放得进(含 CJK 收紧的上限)。
  for (const [name, args] of [['steward_file_read', { path: file }], ['steward_thread_artifact_read', { sessionId: delivered.id, path: file }]]) {
    const wide = await S.toolCall(name, args, ctx(1000000));
    assert.equal(wide.mode, 'lines');
    assert.equal(unwrap(wide.content).split('\n').length, 200, name + ': default 200 lines at a large window');
    for (const w of [32768, 16384]) {
      const narrow = await S.toolCall(name, args, ctx(w));
      assert.equal(narrow.mode, 'lines', name);
      assert.ok(narrow.truncated === true && Number.isFinite(narrow.nextLine) && /lineOffset=/.test(narrow.hint), name + ' @' + w + ' continues by line');
      assert.equal(S.truncateToolResult(name, JSON.stringify(narrow), 0, w), JSON.stringify(narrow), `${name} @${w} line page fits the model-visible cap`);
    }
  }
  // 8K 窗口的中文长行此前即使在源头缩过,也会被通用 CJK 限额二次截断。
  const cjk = '文'.repeat(12000);
  fs.writeFileSync(file, cjk);
  for (const [name, args] of tools.slice(1)) {
    const lineArgs = args(undefined);
    const first = await S.toolCall(name, lineArgs, ctx(8192));
    assert.equal(first.mode, 'lines');
    assert.ok(first.lineTruncated?.nextOffset > 0);
    assert.equal(S.truncateToolResult(name, JSON.stringify(first), 0, 8192), JSON.stringify(first), name + ' CJK line reaches the model intact');
    assert.equal(unwrap(first.content).split('\t').at(-1), cjk.slice(0, first.lineTruncated.nextOffset));
  }
  // 线程回读(steward_thread_read;thread_read 走同一实现):游标从最新往回翻。页长同样随窗口缩,小窗口每页原样放得进上限,
  // 按 nextCursor 逐页拼回整段历史;大窗口与未知窗口仍是今日的 12000 字一页。
  const thread = await S.createSession({ title: 'local-window thread', cwd: ws });
  const turns = Array.from({ length: 4 }, (_, i) => i + 1);
  thread.messages = turns.flatMap(seq => [
    { role: 'user', turnSeq: seq, content: `第 ${seq} 回合的请求 request ` + '用户原话 words '.repeat(40) },
    { role: 'assistant', turnSeq: seq, content: `第 ${seq} 回合的答复 reply\n` + ('助手长答复 answer line ' + seq + '\n').repeat(220) },
  ]);
  await S.saveSession(thread);
  const readThread = async (w, cursor) => S.toolCall('steward_thread_read', { sessionId: thread.id, maxChars: 12000, ...(cursor ? { cursor } : {}) }, ctx(w));
  for (const w of [undefined, 1000000]) {
    const wide = await readThread(w);
    assert.equal(wide.ok, true, JSON.stringify(wide).slice(0, 300));
    assert.ok(wide.chars > 11000 && wide.chars <= 12000 && wide.hasMore === true, `thread page @${w}: ${wide.chars}`);
  }
  const rowsText = page => page.rows.map(r => `${r.rowIndex}:${r.startChar}-${r.endChar}`);
  for (const w of [32768, 16384]) {
    const seen = new Map();   // rowIndex → 已读到的 [start, end) 区间
    let pages = 0;
    for (let cursor = null; ; ) {
      const page = await readThread(w, cursor);
      assert.equal(page.ok, true, JSON.stringify(page).slice(0, 300));
      assert.ok(page.chars > 0 && page.chars <= toolResultBudgetChars(w, 12000), `thread @${w} page ${pages}: ${page.chars} chars (${rowsText(page)})`);
      assert.equal(S.truncateToolResult('steward_thread_read', JSON.stringify(page), 0, w), JSON.stringify(page), `thread @${w} page ${pages} passes the model-visible cap unchanged`);
      for (const r of page.rows) {
        const prior = seen.get(r.rowIndex);
        assert.ok(!prior || prior.start === r.endChar, `thread @${w}: row ${r.rowIndex} continues exactly where the previous page stopped`);
        seen.set(r.rowIndex, { start: r.startChar, end: prior ? prior.end : r.endChar });
      }
      pages++;
      if (!page.hasMore) break;
      cursor = page.nextCursor;
      assert.ok(pages < 300);
    }
    assert.ok(pages > 2, `thread @${w} pages ${pages}`);
    assert.ok([...seen.values()].every(span => span.start === 0), `thread @${w}: every row read back to its first character`);
  }
  // 很多短消息的 JSON 行头合计比正文更长,也要在给出游标前计入预算。
  thread.messages = Array.from({ length: 20 }, (_, i) => [
    { role: 'user', turnSeq: i + 1, content: '用户' },
    { role: 'assistant', turnSeq: i + 1, content: '短回复。' },
  ]).flat();
  await S.saveSession(thread);
  for (const w of [8192, 16384]) {
    let cursor = null, seen = [];
    do {
      const part = await S.toolCall('steward_thread_read', { sessionId: thread.id, tail: 20, cursor }, ctx(w));
      assert.equal(part.ok, true);
      assert.equal(S.truncateToolResult('steward_thread_read', JSON.stringify(part), 0, w), JSON.stringify(part), 'no rows dropped by JSON shrink');
      assert.ok(part.rows.length > 0);
      seen = [...part.rows.map(row => row.rowIndex), ...seen];
      assert.ok(seen.length <= 40);
      cursor = part.nextCursor;
    } while (cursor);
    assert.deepEqual(seen, thread.messages.map((_, i) => i));
  }
});

// 结构锁(调用点要不要带窗口是结构判据,运行时拿不到):主回合里承载【真实结果】的两条编码路径 —— 普通原生工具、代理编排
// (orchestrate_agents / wait_agents / agent_result)—— 都按本批的实际窗口收口。修前代理编排走平口径 60K:本机 32K 窗口里
// 一次 wait_agents 的信封就能吃掉大半个窗口。控制面(tool_search / tool_load 的目录骨架)刻意保持平口径:骨架被截,模型就
// 调不对工具(tool_search 的命中条数本就有界);拒绝 / 跳过类的小结果也不在此列。
test('[L6] 主回合里带真实结果的编码点都传本批窗口(普通工具、代理编排;控制面保持平口径)', () => {
  const src = fs.readFileSync(path.join(REPO, 'ruyi-workbench/app/src/09-workflow.js'), 'utf8');
  const turn = functionBlock(src, 'runOpenAiTurn');
  assert.ok(turn.length > 10000, 'runOpenAiTurn sliced');
  // 每条结果都从 settleToolCall 出去,sizes 就是编码的后两个参数(单页上限, 窗口)。
  assert.match(turn, /encodeModelToolResult\(tc\.name, kept, \.\.\.sizes\)/, 'settleToolCall encodes with the sizes it is given');
  const lane = how => {
    const calls = turn.split('await settleToolCall(').slice(1).filter(text => text.slice(0, 200).includes(`iter, '${how}'`)).map(text => text.slice(0, text.indexOf('\n          ', text.indexOf(');'))));
    assert.ok(calls.length, how + ' lane found');
    return calls;
  };
  assert.ok(lane('executed').every(text => text.includes('sizes: [textReadMax, contextWindow]')), 'native tool results');
  assert.ok(lane('agent_orchestration').every(text => text.includes('sizes: [0, contextWindow]')), 'agent_orchestration');
  assert.ok(lane('control_plane').every(text => !text.includes('sizes')), 'control_plane keeps the flat cap');
  // [L3] 的重探要真接在迭代边界上:主回合与子代理都在判压缩预算【之前】问一次(修前两处都不探,TTL 一过就回 1M)。
  const probeBefore = (body, probe, compact, label) => {
    const at = body.indexOf(probe), compactAt = body.indexOf(compact);
    assert.ok(at > 0 && compactAt > at && compactAt - at < 600, label + ': re-probe sits right before the compaction budget check');
  };
  probeBefore(turn, 'await refreshLocalContextProbe(requestProvider, model);', 'await maybeAutoCompact(session, requestProvider,', 'runOpenAiTurn');
  const sub = functionBlock(fs.readFileSync(path.join(REPO, 'ruyi-workbench/app/src/08-agent-runs.js'), 'utf8'), 'runSubAgentCoreBody');
  probeBefore(sub, 'await refreshLocalContextProbe(provider, subModel);', 'await maybeCompactSubHistory({', 'runSubAgentCoreBody');
});

test('[L5] 前端兜底猜测与服务端同表同判据;前端本机判据与服务端逐条一致', async () => {
  const client = fs.readFileSync(path.join(REPO, 'ruyi-workbench/app/public/js/chat-render-primitives.js'), 'utf8');
  const guess = vm.runInNewContext('(' + functionBlock(client, 'ctxWindowGuess') + ')');
  const body = functionBlock(client, 'ctxWindowGuess');
  const table = vm.runInNewContext('(' + body.slice(body.indexOf('const table = ') + 'const table = '.length, body.indexOf('];') + 1) + ')');
  // vm 里求出的数组原型属于另一 realm:先转成本 realm 的数组再比。
  assert.deepEqual(Array.from(table, ([needle, size, exact]) => [needle, size, exact === 1]), S.MODEL_CONTEXT_TABLE, '前端表与 context-governance-rules.json 逐行同序');
  const localProvider = { id: 'l', baseUrl: 'http://127.0.0.1:11434/v1' };
  const names = ['', 'some-random-model', 'llama3.1:8b', 'qwen3.5-27b', 'qwen3.9-next', 'gemma4:e2b-it-qat', 'claude-3.5-haiku', 'deepseek-chat', 'k3', 'moonshot/k3',
    'k3-256k', 'mimo-v2.5-asr', 'xiaomi/mimo-v2.5-pro', 'gpt-5.2-chat-latest', 'openai/gpt-5.2-chat-latest', 'gpt-4o-mini', 'o3-mini', 'qwq-32b', 'DeepSeek-V4'];
  for (const name of names) {
    assert.equal(guess(name, true), S.contextWindowFromTable(name, localProvider) || 32768, 'local ' + name);
    assert.equal(guess(name), S.contextWindowFromTable(name) || 1000000, 'remote ' + name);
  }
  const { providerBaseIsLocalOrLan } = await import(pathToFileURL(path.join(REPO, 'ruyi-workbench/app/public/js/provider-api-styles.js')).href);
  for (const url of ['http://127.0.0.1:11434/v1', 'localhost:1234/v1', 'http://[::1]:8000', 'http://[::ffff:7f00:1]/v1', 'http://10.0.0.5', 'http://172.20.1.1:8080',
    'http://172.32.0.1', 'http://192.168.0.2:11434/v1', 'http://169.254.1.1', 'http://100.64.0.1', 'http://ollama:11434', 'http://box.local/v1', 'http://nas.home.arpa',
    'http://user:pw@gpu.lan:8000/v1', 'https://api.deepseek.com/v1', 'https://api.example.com', 'http://8.8.8.8', 'http://[fd00::1]/v1', 'http://[2001:db8::1]', '', 'not a url']) {
    assert.equal(providerBaseIsLocalOrLan(url), S.providerBaseIsLocalOrLan(url), url);
  }
  // 设置页本机提示(两种语言、两份拷贝):除 Ollama / LM Studio 外点名 llama.cpp 的 --ctx-size,并告诉本机 / 局域网上的中转网关
  // (new-api / one-api / LiteLLM,转发到云端模型)用户:本机口径同样套在它们身上,需要手填上游模型的窗口。
  for (const lang of ['zh-CN', 'en-US']) {
    const copies = ['ruyi-workbench/app/public/locales', 'docs/i18n/locales']
      .map(dir => JSON.parse(fs.readFileSync(path.join(REPO, dir, lang + '.json'), 'utf8'))['provider.contextLocalHint']);
    assert.equal(copies[0], copies[1], lang + ': both locale copies match');
    for (const needle of ['OLLAMA_CONTEXT_LENGTH', 'num_ctx', 'LM Studio', '--ctx-size', 'new-api', 'LiteLLM']) assert.ok(copies[0].includes(needle), `${lang} hint mentions ${needle}`);
  }
});
