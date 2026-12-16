#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 31 版「辅助调用跟上推理模型」四件事里的三件服务端行为(第四件是设置页,见 runtime-optimization.static [F6] 与 i18n 静态门)。
// 全程进程内:假端点是 lib/fake-openai-provider 与 lib/fake-anthropic-provider,从不打真付费接口。
//   [A] 推理模型拒收 temperature:主回合流式请求(openAiStreamOnce)收到「Unsupported value: 'temperature' …」的 400 后去掉采样参数
//       重打一次就成功,之后同一端点 + 同一模型不再发;摘要调用同样能自愈(修前:主回合每一发都 400,摘要直接失败)。
//       [A6] 再走一遍真回合(runSessionTurn → runOpenAiTurn):第一回合 400 + 重打,第二回合一发即中、不带 temperature。
//   [B] 辅助调用(providerRawCompletion:线程起名 / 记忆审稿 / 起草 / JSON 修复)不再沿用主回合的推理档:已知模型取最低档并带
//       aux 输出档位,命中上限升一档;端点不认推理字段时去掉重打并记住;本机 / 内网上的未知模型保持修前形状(用户的推理档照发)。
//   [C] Claude 摘要:callPolicy 有了 Claude 行 —— 16K 起步、命中 max_tokens 升到 32K,推理档 low;网关学到的上限照样封顶;
//       辅助调用同样走 Claude 行(修前 8192 + 继承主回合的 max 档)。
//   [C'] Claude 行在兼容网关上:还没学到的输出上限按 400 学、不把输出档位当成不支持;不认 output_config 的网关去掉并记住;
//       被上限封住的升档不白发;协议去掉的字段(thinking)不会在升档那一发里回来。
// 反向验证:RUYI_TEST_SERVER_JS=<修前产物> 跑本件(lib/server-internals 认这个变量),[A][B][C] 的判据应当成片变红。
// 判定行:`LLM AUX CALLS E2E: ALL PASS`。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, usageFrame } = require('./lib/fake-openai-provider');
const { startFakeAnthropic, messageEvents } = require('./lib/fake-anthropic-provider');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-llm-aux-'));
// 家目录、两个 AppData、数据根一并隔离(真回合 [A6] 会读写配置与会话)。
Object.assign(process.env, require('./lib/release-checks').releaseEnvironment(path.join(ROOT, 'home'), path.join(ROOT, 'data')));
const srv = require('./lib/server-internals').loadServerInternals(['openAiStreamOnce', 'PROVIDER_WIRE_PROTOCOLS', 'providerSummaryCall', 'providerRawCompletion',
  'resolveSummaryCallPolicy', 'runSessionTurn', 'createSession', 'mutateConfig'], { withEval: true });
const t = createRunner('LLM AUX CALLS');
const { ok } = t;

const SUMMARY = '【目标】测试目标与关键约束\n【已确认的决定】已拍板的事项\n【未完成事项】待办与悬而未决\n【当前执行状态】已完成：无；正在进行：测试；阻塞：无；下一步：继续\n【关键文件与上下文】涉及文件与要点';
const TEMP_400 = { status: 400, json: { error: { message: "Unsupported value: 'temperature' does not support 0.7 with this model. Only the default (1) value is supported.", type: 'invalid_request_error', param: 'temperature', code: 'unsupported_value' } } };
const EFFORT_400 = { status: 400, json: { error: { message: "Unsupported parameter: 'reasoning_effort' is not supported with this model.", type: 'invalid_request_error', param: 'reasoning_effort', code: 'unsupported_parameter' } } };
const has = (obj, key) => Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
const user = content => ({ role: 'user', content });

async function streamOnce(chatUrl, body) {
  return srv.openAiStreamOnce({ chatUrl, headers: { 'content-type': 'application/json' }, body, ctrl: new AbortController(),
    onEvent: () => {}, markUsage: () => {}, rawSeqRef: { n: 0 }, touch: () => {}, protocol: srv.PROVIDER_WIRE_PROTOCOLS.chat });
}

(async () => {
  let openai = null, anthropic = null;
  try {
    // 一个按请求体分支的 OpenAI 兼容假端点:剧本由 provider.model 决定,请求按到达顺序记在 openai.requests。
    openai = await startFakeProvider({
      handler(req) {
        const b = req.body;
        const model = String(b.model || '');
        if (model.startsWith('o3-') || model.startsWith('o4-')) return has(b, 'temperature') ? TEMP_400 : (req.stream ? 'ok' : SUMMARY);
        if (model === 'deepseek-v4-pro') return has(b, 'reasoning_effort') ? EFFORT_400 : '{"title":"名字","gist":"一句话"}';
        if (model === 'deepseek-v4-flash' && b.max_tokens <= 8192 && String(JSON.stringify(b.messages)).includes('LONG-DRAFT')) {
          return [...textFrames('{"title":"截', { finish: 'length' }), usageFrame(40, 8192)];
        }
        return [...textFrames('{"title":"名字","gist":"一句话"}'), usageFrame(30, 12)];
      },
    });
    const chatUrl = srv.PROVIDER_WIRE_PROTOCOLS.chat.completionUrl(openai.url);
    const chat = srv.PROVIDER_WIRE_PROTOCOLS.chat;

    // ── [A] temperature ─────────────────────────────────────────────────────────────────────────
    {
      const model = 'o3-aux-e2e';
      const body = chat.applyTemperature(chat.encodeMessages({ model, messages: [user('hi')], stream: true }), 0.7, { url: chatUrl });
      chat.applyTools(body, [{ type: 'function', function: { name: 'file_read', parameters: { type: 'object', properties: {} } } }]);
      const n0 = openai.requests.length;
      const call = await streamOnce(chatUrl, body);
      const sent = openai.requests.slice(n0);
      ok(!call.httpError && call.text === 'ok', `A1 主回合:推理模型拒收 temperature 的 400 之后自愈成功(${JSON.stringify(call.httpError || call.text)})`);
      ok(sent.length === 2 && sent[0].body.temperature === 0.7 && !has(sent[1].body, 'temperature') && has(sent[1].body, 'stream_options') && sent[1].tools.length === 1,
        `A2 只重打一次,只去掉采样参数(stream_options、tools 原样)(${sent.map(r => JSON.stringify({ t: r.body.temperature, so: has(r.body, 'stream_options') })).join(' ')})`);
      const next = chat.applyTemperature(chat.encodeMessages({ model, messages: [user('again')], stream: true }), 0.7, { url: chatUrl });
      const n1 = openai.requests.length;
      const again = await streamOnce(chatUrl, next);
      ok(!has(next, 'temperature') && !again.httpError && openai.requests.length - n1 === 1, 'A3 同一端点 + 同一模型的下一回合直接不发 temperature,一发即中');
      ok(chat.applyTemperature({ model: 'gpt-4.1' }, 0.7, { url: chatUrl }).temperature === 0.7, 'A4 同一端点上的别的模型照发用户配的温度');
      const n2 = openai.requests.length;
      const sum = await srv.providerSummaryCall({ id: 'sum-temp', baseUrl: openai.url, apiStyle: 'chat', apiKey: 'k', model: 'o4-mini-sum-e2e', temperature: 0.7, contextWindow: 128000 },
        [user('摘要温度自愈测试')], { config: {} });
      const sumSent = openai.requests.slice(n2);
      ok(sum.ok && sumSent.length === 2 && sumSent[0].body.temperature === 0.7 && !has(sumSent[1].body, 'temperature'),
        `A5 摘要调用:拒收 temperature 后去掉重打一次成功(${JSON.stringify({ ok: sum.ok, error: sum.error, n: sumSent.length })})`);
    }

    // ── [A6] 真回合:用户给推理模型配了温度 ────────────────────────────────────────────────────────
    {
      srv.__eval('networkAnchors = () => [];');   // 能力探测不出网;模型流量只到本机假端点
      const model = 'o3-turn-e2e';
      const provider = { id: 'turn-temp', label: 'Synthetic reasoning route', type: 'openai-compat', apiStyle: 'chat', baseUrl: openai.url, apiKey: 'synthetic-key',
        model, models: [{ id: model }], temperature: 0.7 };
      await srv.mutateConfig(config => Object.assign(config, { privacyModeV1: 'off', providers: [provider], activeProvider: provider.id, defaultWorkspace: ROOT,
        workspaces: [], recentWorkspaces: [], permissionMode: 'acceptEdits', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, externalMcpServers: [],
        desktopMcp: { enabled: false, autodetect: false }, schedulerEnabledV1: false, stewardThreadBriefV1: false }));
      const session = await srv.createSession({ cwd: ROOT, title: 'temperature turn' });
      const turnRequests = async message => {
        const n0 = openai.requests.length;
        const events = [];
        await srv.runSessionTurn({ sessionId: session.id, message, cwd: ROOT, onEvent: e => events.push(e) });
        return { sent: openai.requests.slice(n0).filter(r => r.stream && r.body.model === model), events };
      };
      const first = await turnRequests('第一回合');
      const result1 = first.events.find(e => e && e.type === 'result');
      ok(result1 && result1.ok === true && first.sent.length === 2 && first.sent[0].body.temperature === 0.7 && !has(first.sent[1].body, 'temperature'),
        `A6 真回合:拒收 temperature 的 400 之后去掉重打一次,回合成功(修前每回合都失败)(${JSON.stringify({ ok: result1 && result1.ok, t: first.sent.map(r => r.body.temperature) })})`);
      const second = await turnRequests('第二回合');
      const result2 = second.events.find(e => e && e.type === 'result');
      ok(result2 && result2.ok === true && second.sent.length === 1 && !has(second.sent[0].body, 'temperature'),
        `A7 下一回合按「端点 + 模型」记住了,一发即中、不带 temperature(${JSON.stringify({ ok: result2 && result2.ok, t: second.sent.map(r => r.body.temperature) })})`);
    }

    // ── [B] 辅助调用的调用策略 ───────────────────────────────────────────────────────────────────
    {
      const known = { id: 'aux-known', baseUrl: openai.url, apiStyle: 'chat', apiKey: 'k', model: 'deepseek-v4-flash', reasoning: true, reasoningEffort: 'xhigh' };
      const n0 = openai.requests.length;
      const r1 = await srv.providerRawCompletion(known, [user('起个名字')]);
      const b1 = openai.requests[n0] && openai.requests[n0].body;
      ok(r1.ok && b1 && b1.reasoning_effort === 'minimal' && b1.max_tokens === 8192 && openai.requests.length - n0 === 1,
        `B1 已知模型的辅助调用取最低推理档 + aux 输出档(修前沿用主回合 xhigh、不限输出)(${JSON.stringify(b1 && { e: b1.reasoning_effort, m: b1.max_tokens })})`);
      const n1 = openai.requests.length;
      const r2 = await srv.providerRawCompletion(known, [user('LONG-DRAFT 起草一份长的')]);
      const sent2 = openai.requests.slice(n1);
      ok(r2.ok && sent2.length === 2 && sent2[0].body.max_tokens === 8192 && sent2[1].body.max_tokens === 16384 && sent2[1].body.reasoning_effort === 'minimal',
        `B2 命中输出上限只升一档(8192 → 16384)(${sent2.map(r => r.body.max_tokens).join(' → ')})`);
      ok(r2.usage && r2.usage.prompt_tokens === 70 && r2.usage.completion_tokens === 8204 && r2.usage.aggregated === true,
        `B3 两发的用量合起来交给 aux 台账(被截断的那一发也花了钱)(${JSON.stringify(r2.usage)})`);
      const rejecting = { ...known, id: 'aux-reject', model: 'deepseek-v4-pro', reasoningEffort: 'high' };
      const n2 = openai.requests.length;
      const r3 = await srv.providerRawCompletion(rejecting, [user('审一下')]);
      const sent3 = openai.requests.slice(n2);
      ok(r3.ok && sent3.length === 2 && sent3[0].body.reasoning_effort === 'minimal' && !has(sent3[1].body, 'reasoning_effort') && sent3[1].body.max_tokens === 8192,
        `B4 端点不认推理字段:只去掉它重打一次(${JSON.stringify(sent3.map(r => r.body.reasoning_effort || '-'))} / ${JSON.stringify(r3.error || '')})`);
      const n3 = openai.requests.length;
      const r4 = await srv.providerRawCompletion(rejecting, [user('再审一下')]);
      ok(r4.ok && openai.requests.length - n3 === 1 && !has(openai.requests[n3].body, 'reasoning_effort'), 'B5 记住了:同一端点 + 模型的下一次辅助调用直接不发推理字段');
      const local = { id: 'aux-local', baseUrl: openai.url, apiStyle: 'chat', apiKey: 'k', model: 'qwen3:8b', reasoning: true, reasoningEffort: 'low' };
      const n4 = openai.requests.length;
      const r5 = await srv.providerRawCompletion(local, [user('本地模型')]);
      const b5 = openai.requests[n4] && openai.requests[n4].body;
      ok(r5.ok && b5 && b5.reasoning_effort === 'low' && !has(b5, 'max_tokens'), 'B6 本机端点上的未知模型保持修前形状(用户配的推理档照发、不加输出上限)');
      const remote = srv.resolveSummaryCallPolicy({ id: 'r', baseUrl: 'https://vendor.example/v1', reasoningEffort: 'xhigh' }, 'vendor-model', 'chat', 'aux');
      ok(!remote.known && remote.stage === 'aux' && remote.reasoning.mode === 'omit' && remote.output.field === '', 'B7 远端未知模型的辅助调用不发推理 / 输出字段');
      // B8 用户自己压低的推理档(none / minimal / low)照发:不发的话刻意调低的用户反倒回到服务端缺省档;摘要阶段仍按未知模型不发
      const lowered = effort => srv.resolveSummaryCallPolicy({ id: 'r-' + effort, baseUrl: 'https://vendor.example/v1', reasoningEffort: effort }, 'vendor-model', 'chat', 'aux').reasoning;
      const loweredSummary = srv.resolveSummaryCallPolicy({ id: 'r-sum', baseUrl: 'https://vendor.example/v1', reasoningEffort: 'minimal' }, 'vendor-model', 'chat', 'single').reasoning;
      ok(['none', 'minimal', 'low'].every(e => lowered(e).mode === 'effort' && lowered(e).value === e) && ['medium', 'high', 'max'].every(e => lowered(e).mode === 'omit') && loweredSummary.mode === 'omit',
        `B8 远端未知模型:用户压到 none / minimal / low 的辅助调用照发,更高的不发;摘要不受影响(${JSON.stringify({ minimal: lowered('minimal'), medium: lowered('medium'), summary: loweredSummary })})`);
    }

    // ── [C] Claude ──────────────────────────────────────────────────────────────────────────────
    const anthropicError = message => ({ status: 400, json: { type: 'error', error: { type: 'invalid_request_error', message } } });
    anthropic = await startFakeAnthropic({
      handler(req) {
        const b = req.body;
        // 网关剧本按路径分(每个剧本一个端点,学到的上限 / 记住的拒收互不串):
        //   /gw-cap/     输出上限 8192,超了回「max_tokens: N > 8192」(还没从主回合学到)
        //   /gw-strict/  不认 output_config(严格的兼容网关)
        //   /gw-clamp/   总是写满 max_tokens(上限另由 retryOn400 教成 12000)
        //   /gw-nothink/ 不认 thinking;16000 写不完、32000 写得完
        if (req.url.includes('/gw-cap/')) return b.max_tokens > 8192 ? anthropicError(`max_tokens: ${b.max_tokens} > 8192, which is the maximum allowed number of output tokens for ${b.model}`) : SUMMARY;
        if (req.url.includes('/gw-strict/')) return has(b, 'output_config') ? anthropicError('output_config: Extra inputs are not permitted') : SUMMARY;
        if (req.url.includes('/gw-clamp/')) return messageEvents({ model: b.model, text: '【目标】写到一半', stop: 'max_tokens', usage: { input_tokens: 50, output_tokens: b.max_tokens } });
        if (req.url.includes('/gw-nothink/')) {
          if (has(b, 'thinking')) return anthropicError('thinking: Extra inputs are not permitted');
          return b.max_tokens <= 16000 ? messageEvents({ model: b.model, text: '【目标】写到一半', stop: 'max_tokens', usage: { input_tokens: 50, output_tokens: b.max_tokens } }) : SUMMARY;
        }
        if (b.model === 'claude-sonnet-5-5' && !req.stream && b.max_tokens <= 16000) {
          return messageEvents({ model: b.model, text: '【目标】写到一半', stop: 'max_tokens', usage: { input_tokens: 50, output_tokens: b.max_tokens } });
        }
        return messageEvents({ model: b.model, text: req.stream ? 'ok' : (b.system && String(JSON.stringify(b.messages)).includes('起名') ? '{"title":"名字","gist":"一句话"}' : SUMMARY) });
      },
    });
    const awire = srv.PROVIDER_WIRE_PROTOCOLS.anthropic;
    const claude = model => ({ id: 'claude-' + model, apiStyle: 'anthropic', baseUrl: anthropic.url + '/anthropic', apiKey: 'sk-ant-fake', model, reasoningEffort: 'max', contextWindow: 200000 });
    {
      const n0 = anthropic.requests.length;
      const sum = await srv.providerSummaryCall(claude('claude-sonnet-5-5'), [user('Claude 长摘要测试')], { config: {} });
      const sent = anthropic.requests.slice(n0);
      ok(sum.ok && sent.length === 2, `C1 Claude 摘要命中 max_tokens 后升档重打成功(修前 8192 且无升档,L2 失败)(${JSON.stringify({ ok: sum.ok, error: sum.error, n: sent.length })})`);
      ok(sent[0] && sent[0].body.max_tokens === 16000 && sent[1] && sent[1].body.max_tokens === 32000,
        `C2 档位 16000 → 32000(${sent.map(r => r.body.max_tokens).join(' → ')})`);
      ok(sent[0] && sent[0].body.output_config && sent[0].body.output_config.effort === 'low' && sent[0].body.thinking && sent[0].body.thinking.type === 'adaptive',
        `C3 推理档 low 经 output_config 写进请求体(自适应思考照开)(${JSON.stringify(sent[0] && { oc: sent[0].body.output_config, th: sent[0].body.thinking })})`);
      ok(sum.summaryPolicy && sum.summaryPolicy.knownModel === true && sum.summaryPolicy.reasoning === 'low' && sum.summaryPolicy.outputField === 'max_tokens',
        `C4 摘要元数据记下 Claude 行(${JSON.stringify(sum.summaryPolicy)})`);
      // 网关从主回合 400 里学到的 max_tokens 上限:摘要的档位照样被它封顶
      const capped = claude('claude-opus-5-5');
      awire.retryOn400({ model: capped.model, max_tokens: 64000, messages: [] }, 'HTTP 400: max_tokens: 64000 > 12000, which is the maximum allowed number of output tokens', { url: awire.completionUrl(capped.baseUrl) });
      const n1 = anthropic.requests.length;
      const sum2 = await srv.providerSummaryCall(capped, [user('网关上限测试')], { config: {} });
      const b2 = anthropic.requests[n1] && anthropic.requests[n1].body;
      ok(sum2.ok && b2 && b2.max_tokens === 12000, `C5 网关学到的上限封顶摘要档位(${b2 && b2.max_tokens})`);
      const n2 = anthropic.requests.length;
      const aux = await srv.providerRawCompletion(claude('claude-fable-5-1'), [user('起名')]);
      const b3 = anthropic.requests[n2] && anthropic.requests[n2].body;
      ok(aux.ok && b3 && b3.max_tokens === 16000 && b3.output_config && b3.output_config.effort === 'low',
        `C6 Claude 辅助调用:16000 + effort low(修前 8192 + 继承主回合 max)(${JSON.stringify(b3 && { m: b3.max_tokens, oc: b3.output_config })})`);
      const viaChat = srv.resolveSummaryCallPolicy({ id: 'or', baseUrl: 'https://router.example/v1' }, 'anthropic/claude-sonnet-5-5', 'chat', 'single');
      ok(!viaChat.known && viaChat.reasoning.mode === 'omit' && viaChat.output.field === '', 'C7 经 OpenAI 兼容网关转的 Claude 不套 Claude 行(按未知模型)');
      const haiku = srv.resolveSummaryCallPolicy({ id: 'h', baseUrl: 'https://api.anthropic.com' }, 'claude-haiku-4-5', 'anthropic', 'map');
      ok(haiku.known && haiku.reasoning.value === 'low' && haiku.output.field === 'max_tokens' && haiku.output.tiers.join() === '16000,32000', 'C8 haiku 行:effort low + 输出档位 16000→32000');
      // 认不认 output_config.effort 由协议按型号把关:haiku 4.5 收到它会 400,不写;haiku 5.5 缺省 medium,辅助调用压到 low。
      const n3 = anthropic.requests.length;
      const oldHaiku = await srv.providerRawCompletion(claude('claude-haiku-4-5'), [user('起名')]);
      const newHaiku = await srv.providerRawCompletion(claude('claude-haiku-5-5'), [user('起名')]);
      const [h45, h55] = anthropic.requests.slice(n3).map(r => r.body);
      ok(oldHaiku.ok && newHaiku.ok && h45 && h55 && h45.max_tokens === 16000 && !has(h45, 'output_config') && h55.output_config && h55.output_config.effort === 'low',
        `C8b haiku 4.5 不写 output_config(它不认 effort),haiku 5.5 写 effort low(${JSON.stringify({ h45: h45 && h45.output_config, h55: h55 && h55.output_config })})`);
    }
    // ── [C'] Claude 行在兼容网关上:协议自己的 400 知识先于调用策略的判据 ────────────────────────────────────
    const gateway = (route, model) => ({ id: 'gw-' + route, apiStyle: 'anthropic', baseUrl: anthropic.url + '/' + route + '/anthropic', apiKey: 'sk-gw', model, contextWindow: 200000 });
    {
      // C9 网关输出上限比 Claude 档位小、主回合还没学到:按报文学到上限重打,输出字段照发(修前被当成「不认 max_tokens」整进程丢掉输出档位)
      const capGw = gateway('gw-cap', 'claude-sonnet-5-5');
      const n0 = anthropic.requests.length;
      const sum = await srv.providerSummaryCall(capGw, [user('网关上限未学到')], { config: {} });
      const sent = anthropic.requests.slice(n0);
      ok(sum.ok && sent.length === 2 && sent[0].body.max_tokens === 16000 && sent[1].body.max_tokens === 8192 && sum.summaryPolicy && sum.summaryPolicy.outputField === 'max_tokens',
        `C9 网关 max_tokens 上限:学到 8192 重打一次,输出档位不被当成不支持(${JSON.stringify({ ok: sum.ok, m: sent.map(r => r.body.max_tokens), p: sum.summaryPolicy && sum.summaryPolicy.outputField })})`);
      const n1 = anthropic.requests.length;
      const aux = await srv.providerRawCompletion(capGw, [user('起名')]);
      const auxSent = anthropic.requests.slice(n1);
      ok(aux.ok && auxSent.length === 1 && auxSent[0].body.max_tokens === 8192, `C10 之后同一网关上的辅助调用直接按学到的上限发,一发即中(${auxSent.map(r => r.body.max_tokens).join(',')})`);

      // C11 严格网关不认 output_config:去掉重打一次,并记住(下一次不再发);修前策略判据认不出这句报文,摘要 / 辅助调用直接失败
      const strictGw = gateway('gw-strict', 'claude-opus-5-5');
      const n2 = anthropic.requests.length;
      const first = await srv.providerRawCompletion(strictGw, [user('起名')]);
      const firstSent = anthropic.requests.slice(n2);
      ok(first.ok && firstSent.length === 2 && has(firstSent[0].body, 'output_config') && !has(firstSent[1].body, 'output_config') && firstSent[1].body.max_tokens === 16000,
        `C11 网关不认 output_config:只去掉它重打一次,输出档位照旧(${JSON.stringify({ ok: first.ok, error: first.error, oc: firstSent.map(r => has(r.body, 'output_config')) })})`);
      const n3 = anthropic.requests.length;
      const sum2 = await srv.providerSummaryCall(strictGw, [user('严格网关摘要')], { config: {} });
      const sumSent = anthropic.requests.slice(n3);
      ok(sum2.ok && sumSent.length === 1 && !has(sumSent[0].body, 'output_config'), `C12 记住了:同一网关 + 模型的摘要不再发 output_config(${sumSent.length} 发)`);

      // C13 学到的上限把两档封成同一个数:命中上限不再白发一次一模一样的请求
      const clampGw = gateway('gw-clamp', 'claude-sonnet-5-5');
      awire.retryOn400({ model: clampGw.model, max_tokens: 64000, messages: [] }, 'HTTP 400: max_tokens: 64000 > 12000, which is the maximum allowed number of output tokens', { url: awire.completionUrl(clampGw.baseUrl) });
      const n4 = anthropic.requests.length;
      const sum3 = await srv.providerSummaryCall(clampGw, [user('封顶升档')], { config: {} });
      const clampSent = anthropic.requests.slice(n4);
      ok(!sum3.ok && clampSent.length === 1 && clampSent[0].body.max_tokens === 12000,
        `C13 档位被网关上限封住时不升档重发(${clampSent.map(r => r.body.max_tokens).join(' → ')})`);
      const n5 = anthropic.requests.length;
      await srv.providerRawCompletion(clampGw, [user('起名')]);
      ok(anthropic.requests.length - n5 === 1, `C14 辅助调用同样不白发(${anthropic.requests.length - n5} 发)`);

      // C15 协议去掉的字段(网关不认 thinking)在升档那一发里不会回来:修前升档现编请求体,thinking 回来、再吃一次 400
      const noThinkGw = gateway('gw-nothink', 'claude-opus-5-5');
      const n6 = anthropic.requests.length;
      const sum4 = await srv.providerSummaryCall(noThinkGw, [user('不认思考的网关')], { config: {} });
      const ntSent = anthropic.requests.slice(n6);
      ok(sum4.ok && ntSent.length === 3 && has(ntSent[0].body, 'thinking') && !has(ntSent[1].body, 'thinking') && !has(ntSent[2].body, 'thinking') && ntSent[2].body.max_tokens === 32000,
        `C15 去掉 thinking 重打,升档那一发不带回 thinking(${JSON.stringify({ ok: sum4.ok, error: sum4.error, th: ntSent.map(r => has(r.body, 'thinking')), m: ntSent.map(r => r.body.max_tokens) })})`);
      // C15b 网关只是不认 thinking,output_config.effort 它收:重打与升档都照发 effort low(修前裸 thinking 被当成「推理控制被拒」,
      // 整进程丢掉 output_config,Claude 回到模型缺省的推理档 —— Opus 5.5 是 medium、多数型号是 high)
      const effortOf = r => r && r.body.output_config && r.body.output_config.effort;
      ok(ntSent.every(r => effortOf(r) === 'low') && sum4.summaryPolicy && sum4.summaryPolicy.reasoning === 'low',
        `C15b 网关不认 thinking:effort low 照发,策略不把推理档当成不支持(${JSON.stringify({ oc: ntSent.map(effortOf), p: sum4.summaryPolicy && sum4.summaryPolicy.reasoning })})`);
      // C16 记住了「这个网关 + 模型不认 thinking」:之后的摘要与辅助调用不带 thinking,不再先吃一次 400(修前每一发都 400 + 重打)。
      // 这个网关 16000 写不完:没有 400 时恰好两发(16000 → 32000),带 thinking 被 400 的话会多出一发。
      const shape = list => list.map(r => [has(r.body, 'thinking'), effortOf(r), r.body.max_tokens]);
      const noThinkTwoShots = list => list.length === 2 && list.every(r => !has(r.body, 'thinking') && effortOf(r) === 'low') && list[0].body.max_tokens === 16000 && list[1].body.max_tokens === 32000;
      const n7 = anthropic.requests.length;
      const sum5 = await srv.providerSummaryCall(noThinkGw, [user('不认思考的网关·第二次')], { config: {} });
      const later = anthropic.requests.slice(n7);
      const n8 = anthropic.requests.length;
      const aux2 = await srv.providerRawCompletion(noThinkGw, [user('起名')]);
      const auxLater = anthropic.requests.slice(n8);
      ok(sum5.ok && noThinkTwoShots(later) && aux2.ok && noThinkTwoShots(auxLater),
        `C16 之后的摘要 / 辅助调用一开始就不带 thinking、照带 effort low,不再吃 400(${JSON.stringify({ sum: shape(later), aux: shape(auxLater) })})`);
    }
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
  } finally {
    if (openai) await openai.close();
    if (anthropic) await anthropic.close();
    try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch { /* 留给系统清理 */ }
  }
  t.done({ exit: true });
})();
