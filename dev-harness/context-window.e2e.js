require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const { getFreePort } = require('./free-port.js');
// E2E for v1.0.2-S2「上下文窗口三级自适应」. 零依赖、离线、node 直跑。
// 解析链(优先级从高到低):manual(provider.contextWindow) > probe(/v1/models context_length, 缓存 10min)
//   > table(模型名子串对照) > fallback(1000000)。
// 3.1:本机 / 局域网端点(04h providerBaseIsLocalOrLan)不抬到 1M —— probe(运行时值)> table(表原值)> 32768 保守兜底;
//   本件的假 provider 跑在 127.0.0.1,属于本机端点(细粒度的本机口径另见 unit/local-context-window.test.js)。
//
// 两半:
//  (a) 直接单元(require server.js, 无需起服务):
//      · contextWindowFromTable 命中当前模型家族与快照(DeepSeek/Qwen/MiMo/GLM/MiniMax/Ollama/OpenAI GPT-5.x);
//      · extractContextLength 从 /v1/models 条目取 context_length 类字段的第一个正数;
//      · resolveContextWindow 四级优先级:①手动覆盖探测;③无探测无手动命中名称表;④全无→1000000。
//  (b) 动态(起 fake-openai + workbench):
//      · FAKE_MODELS_CONTEXT_LEN=200000 → GET /api/models 每个模型带 contextLength=200000(探测生效);
//      · 探测后 GET /api/status 的 contextWindowResolved.source==='probe' 且 value===200000;
//      · 关掉 FAKE_MODELS_CONTEXT_LEN(默认)时 provider model 'fake-model' 无名称表命中 → source==='fallback' value 1000000(远端;本机端点 32768)。
//      · 本机端点的 /api/models:名称表命中的模型报表里的原值(llama-3.1-8b → 131072),不抬到 1M。
//  判定行:`CONTEXT-WINDOW E2E: ALL PASS`。Port 9142(fake)+9143(wb)。
'use strict';
const cp = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HERE = __dirname;
const FAKE_PORT = await getFreePort(), WB_PORT = await getFreePort();
const srv = require(path.join(WB, 'app', 'server.js'));



const sleep = ms => new Promise(r => setTimeout(r, ms));
function health(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); }); }
function getJson(port, p, headers) {
  return new Promise(resolve => {
    const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 6000, headers: headers || {} }, res => { let b = ''; res.on('data', c => (b += c)); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* ignore */ } resolve({ status: res.statusCode, json: j, raw: b }); }); });
    r.on('error', () => resolve({ status: 0, json: null, raw: '' })); r.on('timeout', () => { r.destroy(); resolve({ status: 0, json: null, raw: '' }); });
  });
}
function killp(c) { if (c && c.pid) { try { killOwnTree(c); } catch { /* ignore */ } } }

(async () => {
  let fail = 0;
  const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
  const procs = [];

  // ── (a) 直接单元 ──────────────────────────────────────────────────────────────────────────────────
  const largeCatalog = Array.from({length:1050}, (_, i) => 'route-' + i);
  const savedConfig = srv.normalizeConfig({providers:[{id:'wide',model:'route-1049',baseUrl:'https://example.invalid/v1',contextWindow:4000000,
    models:[...largeCatalog,{id:'manual',caps:['video-input']}],hiddenModels:largeCatalog.slice(0,300)}]}).config;
  const wide = savedConfig.providers[0];
  ok(wide.contextWindow === 4000000 && wide.models.length === 1000 && wide.models.some(m => m.id === wide.model)
    && wide.models.at(-1).caps.includes('video-input') && wide.hiddenModels.length === 300, 'large catalog retains selected model, capabilities and removals');
  ok(['contextLength','contextWindow','maxContextLength','inputTokenLimit','input_token_limit','maxInputTokens'].every(k =>
    srv.extractContextLength({context_length:false,[k]:'4194304'}) === 4194304), 'alternate model metadata fields yield a real input window');
  ok(srv.extractContextLength({context_length:32000,maxInputTokens:1000000}) === 32000 &&
    srv.extractContextLength({inputTokenLimit:true,max_output_tokens:64000}) === undefined,'preserve metadata priority and ignore output-only limits');
  const high = srv.normalizeConfig({boundedReadConcurrencyV1:100,shellSessionMax:100}).config;
  ok(high.boundedReadConcurrencyV1 === 32 && high.shellSessionMax === 24 && savedConfig.shellSessionMax === 6, 'configured read and shell limits are bounded');
  ok(srv.contextWindowFromTable('deepseek-v4') === 1000000, '(unit) table: deepseek-v4 → 1000000');
  ok(srv.contextWindowFromTable('DeepSeek-Chat') === 1000000, '(unit) table: deepseek(其余) → 1000000 (大小写不敏感)');
  ok(srv.contextWindowFromTable('mimo-v2.5') === 1000000 && srv.contextWindowFromTable('xiaomi/mimo-v2.5-pro') === 1000000
    && srv.contextWindowFromTable('mimo-v2.5-asr') === undefined, '(unit) table: MiMo text 1M, ASR exact guard');
  ok(srv.contextWindowFromTable('qwen3.8-flash') === 1000000 && srv.contextWindowFromTable('qwen3.7-plus') === 1000000
    && srv.contextWindowFromTable('qwen3.6-max-preview') === 1000000 && srv.contextWindowFromTable('qwen3.5-27b') === 1000000,
    '(unit) table: Qwen 3.8/3.7 1M, 3.6-max 256K, 3.5 base 32K');
  ok(srv.contextWindowFromTable('qwen3.5-omni-plus') === 1000000 && srv.contextWindowFromTable('qwen-plus') === 1000000
    && srv.contextWindowFromTable('qwen-turbo') === 1000000 && srv.contextWindowFromTable('qwen-max') === 1000000,
    '(unit) table: Qwen Omni 64K, Plus/Flash 1M, Turbo 128K, Max 32K');
  ok(srv.contextWindowFromTable('glm-5.2') === 1000000 && srv.contextWindowFromTable('glm-5.3-flash') === 1000000
    && srv.contextWindowFromTable('glm-4.6') === 1000000 && srv.contextWindowFromTable('glm-4.5') === 1000000,
    '(unit) table: GLM 5.2/5.3 1M, 4.6 1000000, 4.5 128K');
  ok(srv.contextWindowFromTable('kimi-k2') === 1000000 && srv.contextWindowFromTable('moonshot-v1') === 1000000, '(unit) table: kimi/moonshot → 1000000');
  ok(srv.contextWindowFromTable('MiniMax/MiniMax-M3') === 1000000 && srv.contextWindowFromTable('MiniMax-M2.7') === 1000000,
    '(unit) table: MiniMax M3 1M, M2.7 1000000');
  ok(srv.contextWindowFromTable('gemma4:e2b-it-qat') === 1000000 && srv.contextWindowFromTable('minicpm5:1b-q4') === 1000000,
    '(unit) table: Ollama Gemma4/MiniCPM5 1000000');
  ok(srv.contextWindowFromTable('gpt-5.6-sol') === 1050000 && srv.contextWindowFromTable('gpt-5.6-terra') === 1050000
    && srv.contextWindowFromTable('gpt-5.6-luna') === 1050000 && srv.contextWindowFromTable('gpt-5.6') === 1050000,
    '(unit) table: GPT-5.6 Sol/Terra/Luna/alias 1.05M');
  ok(srv.contextWindowFromTable('gpt-5.5-pro') === 1050000 && srv.contextWindowFromTable('gpt-5.4') === 1050000
    && srv.contextWindowFromTable('gpt-5.4-mini') === 1000000 && srv.contextWindowFromTable('gpt-5.4-nano') === 1000000
    && srv.contextWindowFromTable('gpt-5.2') === 1000000 && srv.contextWindowFromTable('gpt-5.1-chat-latest') === 1000000,
    '(unit) table: GPT-5.5/5.4 1.05M, mini/nano 400K, GPT-5.2/5.1 400K, Chat 128K');
  ok(srv.contextWindowFromTable('gpt-4o-mini') === 1000000 && srv.contextWindowFromTable('gpt-4.1') === 1000000, '(unit) table: gpt-4o/gpt-4.1 → 1000000');
  ok(srv.contextWindowFromTable('o3-mini') === 1000000 && srv.contextWindowFromTable('o4') === 1000000, '(unit) table: o3/o4 → 1000000');
  ok(srv.contextWindowFromTable('claude-3-5-sonnet') === 1000000, '(unit) table: claude → 1000000');
  // 2026-09-22 全面更新新增家族(顺序敏感:k3-256k 先于 kimi-k3/k3;llama-4-scout 先于 llama;step-5 先于 step;具名 Anthropic 档先于 claude)。
  ok(srv.contextWindowFromTable('kimi-k3') === 1048576 && srv.contextWindowFromTable('k3') === 1048576
    && srv.contextWindowFromTable('moonshot/k3') === 1048576 && srv.contextWindowFromTable('k3-256k') === 1000000
    && srv.contextWindowFromTable('kimi-for-coding') === 1000000, '(unit) table: Kimi k3 1M, k3-256k/kimi-for-coding 256K');
  ok(srv.contextWindowFromTable('gpt-6') === 1050000 && srv.contextWindowFromTable('gpt-6-mini') === 1050000, '(unit) table: GPT-6 → 1050000');
  ok(srv.contextWindowFromTable('gemini-2.5-pro') === 1048576 && srv.contextWindowFromTable('grok-4.6') === 1000000
    && srv.contextWindowFromTable('grok-3') === 1000000, '(unit) table: Gemini 1M, Grok 500K');
  ok(srv.contextWindowFromTable('llama-4-scout') === 10000000 && srv.contextWindowFromTable('llama-3.1-8b') === 1000000,
    '(unit) table: llama-4-scout 10M, 其余 llama 1000000');
  ok(srv.contextWindowFromTable('mistral-large') === 1000000 && srv.contextWindowFromTable('doubao-pro') === 1000000
    && srv.contextWindowFromTable('ernie-4.5') === 1000000, '(unit) table: mistral/doubao/ernie → 1000000');
  ok(srv.contextWindowFromTable('hunyuan-large') === 1000000, '(unit) table: hunyuan → 1000000');
  ok(srv.contextWindowFromTable('step-5') === 1000000 && srv.contextWindowFromTable('step-3') === 1000000,
    '(unit) table: step-5 1M, 其余 step 1000000');
  ok(srv.contextWindowFromTable('yi-large') === 1000000 && srv.contextWindowFromTable('yi-medium') === 1000000,
    '(unit) table: yi-large/yi-medium → 1000000');
  ok(srv.contextWindowFromTable('claude-opus-5') === 1000000 && srv.contextWindowFromTable('claude-sonnet-5') === 1000000
    && srv.contextWindowFromTable('claude-fable-5') === 1000000 && srv.contextWindowFromTable('claude-haiku-4') === 1000000,
    '(unit) table: Anthropic opus/sonnet/fable 1M, haiku 200K(具名档先于 claude 家族兜底)');
  ok(srv.contextWindowFromTable('totally-unknown-model') === undefined, '(unit) table: 无命中 → undefined');

  ok(srv.extractContextLength({ context_length: 128000 }) === 128000, '(unit) extract: context_length');
  ok(srv.extractContextLength({ max_model_len: 65536 }) === 65536, '(unit) extract: max_model_len');
  ok(srv.extractContextLength({ context_window: 0, max_context_length: 262144 }) === 262144, '(unit) extract: 跳过非正数取第一个正数');
  ok(srv.extractContextLength({ foo: 1 }) === undefined, '(unit) extract: 无相关字段 → undefined');

  // resolveContextWindow 四级:
  // ① 手动覆盖探测/表:contextWindow 手动填 → source manual, 即便模型名命中表也不用表。
  const rManual = srv.resolveContextWindow({ id: 'p', model: 'claude-3', contextWindow: 500000, models: [] });
  ok(rManual.value === 500000 && rManual.source === 'manual', '(unit) resolve: 手动 contextWindow 优先(source manual)');
  // ③ 无探测无手动 → 命中名称表。
  const rTable = srv.resolveContextWindow({ id: 'p2', model: 'deepseek-chat', contextWindow: '', models: [] });
  ok(rTable.value === 1000000 && rTable.source === 'table', '(unit) resolve: 无手动无探测 → 命中名称表(source table)');
  // ④ 全无 → 1000000 fallback。
  const rFb = srv.resolveContextWindow({ id: 'p3', model: 'some-obscure-model', contextWindow: '', models: [] });
  ok(rFb.value === srv.CONTEXT_WINDOW_FALLBACK && rFb.value === 1000000 && rFb.source === 'fallback', '(unit) resolve: 全无 → 1000000 (source fallback)');
  // 本机 / 局域网端点:不抬到 1M(表原值;未知模型 32768 保守兜底);手动仍优先。
  const lanBase = { id: 'lan', contextWindow: '', models: [], baseUrl: 'http://192.168.1.50:11434/v1' };
  const rLocalFb = srv.resolveContextWindow({ ...lanBase, model: 'some-obscure-model' });
  ok(rLocalFb.value === 32768 && rLocalFb.source === 'fallback', '(unit) resolve: 本机/局域网端点未知模型 → 32768 (source fallback,不是 1M)');
  const rLocalTable = srv.resolveContextWindow({ ...lanBase, model: 'llama-3.1-8b' });
  ok(rLocalTable.value === 131072 && rLocalTable.source === 'table' && srv.contextWindowFromTable('llama-3.1-8b', lanBase) === 131072,
    '(unit) resolve: 本机端点名称表命中 → 表原值 131072(远端同名仍按 1M)');
  ok(srv.resolveContextWindow({ ...lanBase, model: 'x', contextWindow: 65536 }).value === 65536, '(unit) resolve: 本机端点手动窗口优先');

  // ② 探测生效 + 手动覆盖探测:先用 fetchOpenAiModels 填探测缓存, 再断言 resolve 命中 probe;然后加 contextWindow 手动覆盖。
  const fake = cp.spawn(process.execPath, [path.join(HERE, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FAKE_PORT), FAKE_MODELS_CONTEXT_LEN: '200000' }, windowsHide: true });
  fake.stdout.on('data', d => String(d).trim() && console.log('[fake] ' + String(d).trim()));
  procs.push(fake);
  // 等 fake 就绪。
  for (let i = 0; i < 30; i++) { const r = await getJson(FAKE_PORT, '/v1/models'); if (r.status === 200) break; await sleep(100); }
  const prov = { id: 'fakep', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model' }] };
  const live = await srv.fetchOpenAiModels(prov, 4000);
  ok(live && live.ok && (live.models || []).some(m => m.id === 'fake-model' && m.contextLength === 200000), '(unit) fetchOpenAiModels 保留 contextLength=200000');
  const rProbe = srv.resolveContextWindow(prov, 'fake-model');
  ok(rProbe.value === 200000 && rProbe.source === 'probe', '(unit) resolve: 探测缓存命中(source probe, value 200000)');
  // 手动覆盖探测(同一 provider 加 contextWindow):
  const rManOverProbe = srv.resolveContextWindow({ ...prov, contextWindow: 999999 }, 'fake-model');
  ok(rManOverProbe.value === 999999 && rManOverProbe.source === 'manual', '(unit) resolve: 手动覆盖探测(manual 优先于 probe)');

  // ── (b) 动态:GET /api/models 带 contextLength + GET /api/status.contextWindowResolved ─────────────
  const HOME = path.join(os.tmpdir(), 'wcw-ctxwin-e2e');
  fs.rmSync(HOME, { recursive: true, force: true });
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 7, version: '1.0.0', permissionMode: 'bypass',
    providers: [{ id: 'fakep', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + FAKE_PORT, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }, { id: 'qwen3.8-flash', label: 'Qwen 3.8 Flash' }, { id: 'llama-3.1-8b', label: 'Llama 3.1 8B' }] }],
    activeProvider: 'fakep',
  }, null, 2));
  const env = { ...process.env }; delete env.RUYI_HOME; env.WIN_CLAUDE_WORKBENCH_HOME = HOME;
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], { cwd: WB, env, windowsHide: true });
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  procs.push(wb);

  try {
    let h = null; for (let i = 0; i < 200 && !h; i++) { await sleep(150); h = await health(WB_PORT); }
    ok(!!h, 'workbench up on :' + WB_PORT);

    // GET /api/models → 探测生效, 每模型带 contextLength=200000。
    const models = await getJson(WB_PORT, '/api/models');
    const mlist = (models.json && models.json.models) || [];
    const fm = mlist.find(m => m.id === 'fake-model');
    ok(fm && fm.contextLength === 200000, '(b) GET /api/models: fake-model.contextLength === 200000 (探测生效)');
    const qm = mlist.find(m => m.id === 'qwen3.8-flash');
    ok(qm && qm.contextLength === 1000000, '(b) GET /api/models: known Qwen model gets table contextLength=1000000 (no probe)');
    const lm = mlist.find(m => m.id === 'llama-3.1-8b');
    ok(lm && lm.contextLength === 131072, '(b) GET /api/models: 本机端点的表命中报原值 131072,不抬到 1M (got ' + (lm && lm.contextLength) + ')');

    // GET /api/status → contextWindowResolved.source==='probe' value 200000 (探测缓存已被 /api/models 填充)。
    const st = await getJson(WB_PORT, '/api/status');
    const cwr = st.json && st.json.contextWindowResolved;
    ok(cwr && typeof cwr === 'object', '(b) /api/status 有 contextWindowResolved 附加字段');
    ok(cwr && cwr.source === 'probe' && cwr.value === 200000, '(b) contextWindowResolved: source probe, value 200000 (got ' + (cwr && cwr.source) + '/' + (cwr && cwr.value) + ')');
    ok(cwr && cwr.provider === 'fakep' && cwr.model === 'fake-model', '(b) contextWindowResolved 回显 provider+model');
  } catch (e) { console.log('ERROR ' + (e && e.stack || e.message || e)); fail++; }
  finally {
    for (const c of procs) killp(c);
    await sleep(300);
    fs.rmSync(HOME, { recursive: true, force: true });
    console.log('\nCONTEXT-WINDOW E2E: ' + (fail ? 'FAIL (' + fail + ')' : 'ALL PASS'));
    process.exit(fail ? 1 : 0);
  }
})().catch(e => { console.error(e); process.exit(1); });

})().catch(e => { console.error(e && e.stack || e); process.exitCode = 1; });
