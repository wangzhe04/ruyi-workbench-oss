'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E(全离线):Anthropic 兼容网关的接入 —— 2026-10 用户报「Anthropic API 的设置接入似乎有问题而且太复杂」,给的是
// DeepSeek 的 https://api.deepseek.com/anthropic。假端点按这类网关的真实脾气写得很「严」(lib/fake-anthropic-provider.js,
// models:null):
//   · 不提供模型清单(GET …/anthropic/v1/models → 404);
//   · 只认 x-api-key(没有或不对 → 401);
//   · max_tokens 超过 8192 → 400「Invalid max_tokens value, the valid range of max_tokens is [1, 8192]」(DeepSeek 的原话);
//   · 思考只认经典形 {type:'enabled'|'disabled'}(adaptive 等 → 400);不认 output_config(→ 400)。
//  G1 测试连接:没填模型 → code provider.test_needs_model(不再报「端点地址可能不对」);
//  G2 测试连接:填了模型 → 列清单 404 后用这个模型发一次最小补全,ok + modelsUnavailable;
//  G3 测试连接:密钥不对 → code provider.test_unauthorized;
//  G4 测试连接:Base URL 粘的是完整端点(…/anthropic/v1/messages)也通;
//  G5 一个真回合(思考:开 + 工具循环):首发 max_tokens 撞上限 → 按报文的上限重打一次就过;思考走经典形、不带 output_config;
//     工具真跑了、最终回答落盘;思考块进 thinking 事件;
//  G6 第二个回合:学到的上限直接用,不再吃 400。
//  G7 测试连接(第三波复核):补全试探的 404 正文点名了模型(Anthropic 官方 / OpenAI / vLLM 对未知模型都回 404)→ provider.test_model_rejected,
//     不再说「端点地址可能不对」;裸 404(地址错)仍是 provider.test_not_found;
//  G8 /models 回 200 但不是 JSON(SPA 兜底页 / 空体)的网关:当作「没有清单」走补全试探,不报「Unexpected token '<'」;
//  G10 有模型清单、协议选错:清单照样回 200,修前就算测通、之后每个回合 404;现在用选定的协议发一次补全,404 时试另外两种并点名能通的那个;
//  G11 有清单也要测选中的模型与密钥:余额用尽报 provider.test_no_credit;
//  G12 只做语音识别的服务(模型的 caps 只有 asr / asr-stream):没有对话接口。拿到模型清单就算通过,不发对话补全;清单也拿不到才报错;
//      同一家里别的对话模型照旧用补全去测;
//  G9 网关把用户的 key / 自定义头的值原样回显进 400 正文:detail 与 error 里不出现明文(模式表认不出的 key 形态也要抹)。
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { createRunner } = require('./lib/harness');
const { startFakeAnthropic, messageEvents } = require('./lib/fake-anthropic-provider');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-anthropic-gw-'));
const HOME = path.join(ROOT, 'home');
const WORK = path.join(ROOT, 'work');
fs.mkdirSync(HOME, { recursive: true });
fs.mkdirSync(WORK, { recursive: true });
const FILE_A = path.join(WORK, 'a.txt');
fs.writeFileSync(FILE_A, 'marker GATEWAY-5521', 'utf8');
const KEY = 'sk-gateway-test';
const MODEL = 'ds-reasoner-gw';
const ECHO_KEY = 'zk9.AbCdEfGh1234567890XyZ';       // 不是 sk- 形、前面也没有 key:/api_key= 标签:模式表抹不掉,只能按字面抹
const ECHO_HEADER = 'tenantvalue-98765';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t = createRunner('ANTHROPIC GATEWAY SETUP');
const { ok } = t;

const rejects = [];
const reject = (status, message, type = 'invalid_request_error') => { rejects.push(message); return { status, json: { error: { message, type } } }; };
function handler(ctx) {
  if (ctx.headers['x-api-key'] !== KEY && ctx.headers['x-api-key'] !== ECHO_KEY) return reject(401, 'Authentication Fails, Your api key is invalid', 'authentication_error');
  const b = ctx.body || {};
  if (b.model === 'no-such-model') return { status: 404, json: { type: 'error', error: { type: 'not_found_error', message: 'model: no-such-model' } } };
  if (b.model === 'broke-model') return reject(402, 'Insufficient Balance');
  if (b.model === 'echo-model') return reject(400, 'bad request for model echo-model, key=' + ctx.headers['x-api-key'] + ', tenant=' + ctx.headers['x-tenant']);
  if (Number(b.max_tokens) > 8192) return reject(400, 'Invalid max_tokens value, the valid range of max_tokens is [1, 8192]');
  if (b.thinking && !['enabled', 'disabled'].includes(b.thinking.type)) return reject(400, `thinking.type: unknown variant \`${b.thinking.type}\`, expected \`enabled\` or \`disabled\``);
  if (b.output_config !== undefined) return reject(400, 'output_config: Extra inputs are not permitted');
  const lastUser = [...(ctx.messages || [])].reverse().find(m => m.role === 'user') || {};
  const blocks = Array.isArray(lastUser.content) ? lastUser.content : [{ type: 'text', text: String(lastUser.content || '') }];
  const hasToolResult = blocks.some(x => x && x.type === 'tool_result');
  const text = blocks.filter(x => x && x.type === 'text').map(x => x.text).join('\n');
  if (!ctx.stream) return messageEvents({ text: 'pong', model: b.model });
  if (hasToolResult) return messageEvents({ text: '读到了:GATEWAY-5521', model: b.model });
  if (/CMD_READ/.test(text)) return messageEvents({ thinking: '先读文件', signature: '', toolUses: [{ id: 'toolu_gw1', name: 'file_read', input: { path: FILE_A } }], model: b.model });
  return messageEvents({ text: '你好', model: b.model });
}

let WP = 0;
function request(method, route, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const raw = body == null ? '' : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: WP, path: route, method, timeout: 30000, headers: { ...headers, ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => {
      let d = ''; res.on('data', c => { d += c; }); res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve(d); } });
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('request timeout')); });
    if (raw) req.write(raw); req.end();
  });
}
function streamChat(body) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(body); const events = []; let buf = '';
    const req = http.request({ host: '127.0.0.1', port: WP, path: '/api/chat/stream', method: 'POST', timeout: 60000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
      res.on('data', c => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) try { events.push(JSON.parse(line)); } catch {} } });
      res.on('end', () => resolve(events));
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('chat timeout')); }); req.write(raw); req.end();
  });
}

(async () => {
  const fake = await startFakeAnthropic({ handler, models: null });
  WP = await getFreePort();
  const base = fake.url + '/anthropic';
  const provider = { id: 'gw', label: 'Gateway', type: 'openai-compat', apiStyle: 'anthropic', baseUrl: base, apiKey: KEY, model: MODEL, models: [{ id: MODEL, label: MODEL }], anthropicThinking: 'adaptive', reasoningEffort: 'high' };
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 12, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: WORK, providers: [provider], activeProvider: 'gw',
  }));
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WP)], { cwd: WB, windowsHide: true, env: { ...process.env, RUYI_HOME: HOME } });
  wb.stderr.on('data', d => String(d).trim() && console.log('[wb!] ' + String(d).trim()));
  try {
    let healthy = false; for (let i = 0; i < 300 && !healthy; i++) { await sleep(120); healthy = !!(await request('GET', '/health').catch(() => null)); }
    ok(healthy, 'workbench starts');
    const html = await request('GET', '/');
    const token = (String(html).match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1];
    const auth = { 'x-wcw-token': token };
    const test = p => request('POST', '/api/provider/test', { provider: p }, auth);

    // ── 测试连接 ──
    const g1 = await test({ ...provider, id: 'draft1', model: '', models: [] });
    ok(g1 && g1.ok === false && g1.code === 'provider.test_needs_model', `G1 no models list + no model → needs_model (got ${JSON.stringify(g1 && { code: g1.code, ok: g1.ok })})`);
    const before = fake.requests.length;
    const g2 = await test({ ...provider, id: 'draft2' });
    ok(g2 && g2.ok === true && g2.modelsUnavailable === true && g2.model === MODEL, `G2 models 404 → completion probe with the configured model succeeds (got ${JSON.stringify(g2)})`);
    const probeReq = fake.requests.slice(before).find(r => r.stream === false);
    ok(!!probeReq && /\/anthropic\/v1\/messages$/.test(probeReq.url) && probeReq.headers['x-api-key'] === KEY, 'G2 the probe hit /anthropic/v1/messages with x-api-key');
    ok(fake.modelRequests.length >= 1, 'G2 the models list was tried first');
    const g3 = await test({ ...provider, id: 'draft3', apiKey: 'sk-wrong' });
    ok(g3 && g3.ok === false && g3.code === 'provider.test_unauthorized' && g3.errorClass === 'provider_misconfigured', `G3 wrong key → unauthorized code (got ${JSON.stringify(g3 && { code: g3.code, cls: g3.errorClass })})`);
    const g4 = await test({ ...provider, id: 'draft4', baseUrl: base + '/v1/messages' });
    ok(g4 && g4.ok === true, `G4 a pasted full endpoint URL still works (got ${JSON.stringify(g4 && { ok: g4.ok, code: g4.code })})`);

    // ── G7 补全试探的 404:点名模型 → 模型名问题;裸 404 → 地址问题 ──
    const g7 = await test({ ...provider, id: 'draft7', model: 'no-such-model', models: [] });
    ok(g7 && g7.ok === false && g7.code === 'provider.test_model_rejected' && g7.errorClass === 'provider_misconfigured',
      `G7 404 + 正文点名模型 → model_rejected(got ${JSON.stringify(g7 && { code: g7.code, detail: g7.detail })})`);
    const g7b = await test({ ...provider, id: 'draft7b', baseUrl: fake.url + '/anthropic/v2' });
    ok(g7b && g7b.ok === false && g7b.code === 'provider.test_not_found', `G7b 裸 404(地址错)仍是 not_found(got ${JSON.stringify(g7b && { code: g7b.code })})`);

    // ── G8 /models 回 200 非 JSON ──
    for (const [label, raw] of [['html', { status: 200, type: 'text/html', body: '<html><body>SPA fallback</body></html>' }], ['empty', { status: 200, type: 'application/json', body: '' }]]) {
      const spaGw = await startFakeAnthropic({ handler, modelsRaw: raw });
      try {
        const g8 = await test({ ...provider, id: 'draft8-' + label, baseUrl: spaGw.url + '/anthropic' });
        ok(g8 && g8.ok === true && g8.modelsUnavailable === true && g8.probe === 'completion',
          `G8 /models 回 200 ${label} → 当作没有清单,补全试探通了(got ${JSON.stringify(g8 && { ok: g8.ok, code: g8.code, detail: g8.detail, modelsUnavailable: g8.modelsUnavailable })})`);
      } finally { await spaGw.close(); }
    }

    // ── G9 回显的 key / 头值不进 detail 与 error ──
    const g9 = await test({ ...provider, id: 'draft9', apiKey: ECHO_KEY, model: 'echo-model', models: [], extraHeaders: { 'x-tenant': ECHO_HEADER } });
    const g9Text = JSON.stringify(g9);
    ok(g9 && g9.ok === false && !!g9.code, `G9 回显场景确实走到了失败分支(got ${JSON.stringify(g9 && { code: g9.code })})`);
    ok(!g9Text.includes(ECHO_KEY) && !g9Text.includes(ECHO_HEADER), `G9 detail / error 里没有明文 key 与自定义头的值(got ${g9Text.slice(0, 300)})`);

    // ── G10 / G11 有清单的端点:协议选错、余额用尽 ──
    const listedGw = await startFakeAnthropic({ handler });
    try {
      for (const apiStyle of ['chat', 'responses']) {
        const g10 = await test({ ...provider, id: 'draft10-' + apiStyle, apiStyle, baseUrl: listedGw.url + '/anthropic', extraHeaders: { 'x-api-key': KEY } });
        ok(g10 && g10.ok === false && g10.code === 'provider.test_wrong_protocol' && g10.workingApiStyle === 'anthropic' && g10.apiStyle === apiStyle && g10.models.length > 0,
          `G10 ${apiStyle} 选错协议 → 点名 anthropic(got ${JSON.stringify(g10 && { ok: g10.ok, code: g10.code, working: g10.workingApiStyle })})`);
      }
      const good = await test({ ...provider, id: 'draft10-ok', baseUrl: listedGw.url + '/anthropic' });
      ok(good && good.ok === true && good.models.length > 0 && good.probe === 'completion', `G10 协议对:清单与补全都通(got ${JSON.stringify(good && { ok: good.ok, probe: good.probe })})`);
      ok(good && good.answered === true, 'G10b the model has really answered, and the reply says so');
      const g11 = await test({ ...provider, id: 'draft11', baseUrl: listedGw.url + '/anthropic', model: 'broke-model' });
      ok(g11 && g11.ok === false && g11.code === 'provider.test_no_credit' && g11.errorClass === 'provider_no_credit', `G11 402 → 余额用尽(got ${JSON.stringify(g11 && { ok: g11.ok, code: g11.code })})`);
    } finally { await listedGw.close(); }

    // ── G13 somebody answers the door, but no model does: a web page or an empty shell with 200 is connected, not answered ──
    for (const [label, type, page] of [['web page', 'text/html', '<html>login</html>'], ['shell', 'application/json', '{"ok":true}']]) {
      const door = http.createServer((req, res) => { req.resume(); const list = /\/models$/.test(req.url || ''); res.writeHead(200, { 'content-type': list ? 'application/json' : type }); res.end(list ? '{"data":[{"id":"m"}]}' : page); });
      await new Promise(resolve => door.listen(0, '127.0.0.1', resolve));
      try {
        const g13 = await test({ id: 'door-' + type.length, label: 'door', type: 'openai-compat', baseUrl: `http://127.0.0.1:${door.address().port}/v1`, model: 'm', models: [] });
        ok(g13 && g13.ok === true && g13.answered === false, `G13 ${label}: no answer is claimed (got ${JSON.stringify(g13 && { ok: g13.ok, answered: g13.answered, code: g13.code })})`);
      } finally { await new Promise(resolve => door.close(resolve)); }
    }

    // ── G12 只做语音识别的服务:没有对话接口,清单拿到就是通了 ──
    let speechList = '{"object":"list","data":[{"id":"qwen3-asr-auto"},{"id":"chatty"}]}', speechChats = 0;
    const speech = http.createServer((req, res) => {
      const listing = /\/models$/.test(req.url || '') && speechList;
      if (!/\/models$/.test(req.url || '')) speechChats += 1;
      req.resume(); res.writeHead(listing ? 200 : 404, { 'content-type': 'application/json' }); res.end(listing || '{"detail":"Not Found"}');
    });
    await new Promise(resolve => speech.listen(0, '127.0.0.1', resolve));
    try {
      const asr = { id: 'my-asr', label: '本地语音识别', type: 'openai-compat', baseUrl: `http://127.0.0.1:${speech.address().port}/v1`, model: 'qwen3-asr-auto', models: [{ id: 'qwen3-asr-auto', caps: ['asr'] }] };
      const live = { ...asr, id: 'my-live', model: 'live-asr', models: [{ id: 'live-asr', caps: ['asr-stream'] }] };
      const mixed = { ...asr, id: 'my-mixed', models: [{ id: 'qwen3-asr-auto', caps: ['asr'] }, { id: 'chatty' }] };
      const picked = await Promise.all([asr, live, mixed].map(test));
      ok(picked.every(r => r && r.ok === true && r.models.length === 2) && speechChats === 0,
        `G12 只做语音识别的:有清单就算通过,不发对话补全(got ${JSON.stringify(picked.map(r => r && [r.ok, r.code]))},对话请求 ${speechChats} 次)`);
      const chatty = await test({ ...mixed, model: 'chatty' });
      ok(chatty && chatty.ok === false && chatty.code === 'provider.test_not_found' && speechChats > 0, `G12b 同一家的对话模型照旧要试一次补全(got ${JSON.stringify(chatty && [chatty.ok, chatty.code])})`);
      speechList = '';
      const gone = await test(asr);
      ok(gone && gone.ok === false && gone.code === 'provider.test_not_found', `G12c 清单也拿不到才报错(got ${JSON.stringify(gone && [gone.ok, gone.code])})`);
    } finally { await new Promise(resolve => speech.close(resolve)); }

    // ── 真回合 ──
    const created = await request('POST', '/api/sessions', { title: 'gateway', cwd: WORK }, auth);
    const sid = created && created.session && created.session.id;
    ok(!!sid, 'session created');
    const rejectsBefore = rejects.length;
    const turnStart = fake.requests.length;
    const ev = await streamChat({ sessionId: sid, message: 'CMD_READ 读一下 a.txt', cwd: WORK });
    ok(ev.some(e => e.type === 'result' && e.ok === true), `G5 the turn completes (errors: ${JSON.stringify(ev.filter(e => e.type === 'error' || (e.type === 'result' && !e.ok)).slice(0, 2))})`);
    const turnRejects = rejects.slice(rejectsBefore);
    // 用户选了思考强度 high:照发一次,这个网关不收 output_config,去掉它重打并记住 —— 与 max_tokens 一样,整回合各只吃一次 400。
    ok(turnRejects.length === 2 && /max_tokens/.test(turnRejects[0]) && /output_config/.test(turnRejects[1]), `G5 each rejected field costs exactly one 400 in the whole turn (got ${JSON.stringify(turnRejects)})`);
    const streamed = fake.requests.slice(turnStart).filter(r => r.stream);
    const accepted = streamed.filter(r => Number(r.body.max_tokens) <= 8192 && r.body.output_config === undefined);
    ok(accepted.length >= 2 && accepted.every(r => r.body.thinking && r.body.thinking.type === 'enabled' && r.body.thinking.budget_tokens < r.body.max_tokens),
      `G5 thinking goes out in the classic {type:'enabled', budget_tokens} form within max_tokens (got ${JSON.stringify(accepted.map(r => [r.body.max_tokens, r.body.thinking]))})`);
    ok(streamed.slice(-accepted.length).every(r => r.body.output_config === undefined && r.body.tools.length > 0), 'G5 once rejected, output_config is not sent again and the tools stay');
    ok(ev.some(e => e.type === 'tool_result' && JSON.stringify(e.content || '').includes('GATEWAY-5521')), 'G5 the file_read tool really ran');
    ok(ev.some(e => e.type === 'thinking_delta' && String(e.text || '').includes('先读文件')), 'G5 the gateway thinking block reaches the thinking stream');
    ok(ev.some(e => e.type === 'assistant_delta' && String(e.text || '').includes('GATEWAY-5521')), 'G5 the final answer streams back');

    const rejects2 = rejects.length;
    const ev2 = await streamChat({ sessionId: sid, message: '再说一句', cwd: WORK });
    ok(ev2.some(e => e.type === 'result' && e.ok === true) && rejects.length === rejects2, `G6 the next turn uses the learned cap directly — no more 400 (new rejects: ${JSON.stringify(rejects.slice(rejects2))})`);
  } catch (e) {
    t.fail('fatal: ' + (e && e.stack || e));
  } finally {
    try { killOwnTree(wb); } catch {}
    await fake.close();
  }
  t.done({ exit: true });
})().catch(e => { console.error(e); process.exit(2); });
