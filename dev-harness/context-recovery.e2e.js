'use strict';
require('./lib/self-isolate-home');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, usageFrame } = require('./lib/fake-openai-provider');
const { startFakeAnthropic } = require('./lib/fake-anthropic-provider');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-context-recovery-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const srv = require('../ruyi-workbench/app/server');
const t = createRunner('CONTEXT RECOVERY');
const { ok } = t;
const summary = '【目标】验证恢复\n【已确认的决定】保留约束\n【未完成事项】确认\n【当前执行状态】已完成：读取；正在进行：验证；阻塞：无；下一步：确认\n【关键文件与上下文】report.txt';
const mixed = [
  { role: 'user', content: [{ type: 'text', text: 'TASK_KEEP' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,PRIVATE_IMAGE' } }] },
  { role: 'assistant', content: '', reasoning_content: 'PRIVATE_REASONING', tool_calls: [{ id: 'old.1', type: 'function', function: { name: 'file_read', arguments: '{"path":"report.txt"}' } }] },
  { role: 'tool', tool_call_id: 'old.1', content: 'READ_RESULT' },
  { role: 'assistant', content: 'FINISHED', providerBlocks: { protocol: 'anthropic', signature: 'PRIVATE_SIGNATURE' }, reasoning_content: 'PRIVATE_THINKING' },
];
const clean = raw => ['TASK_KEEP', 'file_read', 'READ_RESULT', 'FINISHED'].every(x => raw.includes(x))
  && !/PRIVATE_|"tool_calls"|"tool_call_id"|"function_call(_output)?"|"thinking":\s*"PRIVATE_|"providerBlocks"|"reasoning_content"/.test(raw);
const chatError = { status: 400, json: { error: { message: 'context_length_exceeded' } } };
const responses = [];
let scenario = '', hits = 0, resetSummary = 0, chat, anthropic;
function handleChat(req) {
  if (!req.stream) {
    if (req.body.model === 'summary-reset' && ++resetSummary === 1) { req.res.destroy(); return; }
    if (req.body.model === 'narrow' && req.raw.length > 11000) return chatError;
    if (req.body.model === 'map-limit' && req.raw.length > 20000) return chatError;
    return textFrames(summary);
  }
  hits++;
  if (scenario === 'always') return chatError;
  if (scenario==='frames-chat' && req.raw.includes('data:image/')) return {status:413};
  if (hits === 1) {
    if (scenario === 'sub413') return { status: 413 };
    if (scenario === 'sub422') return { status: 422, json: { error: 'prompt is too long including tool definitions' } };
    if (scenario === 'tool-window') return { status: 400, json: { error: { code: 'context_window_exceeded', message: 'reduce tools' } } };
    if (scenario === 'late') return { status: 400, json: { extra: 'z'.repeat(700), error: { code: 'context_length_exceeded' } } };
    if (scenario === 'partial') return [...textFrames('部分回答', { finish: null }), { error: { code: 'context_length_exceeded' } }];
    if (scenario === 'silent') return { frames: [], done: false };
    if (scenario === 'header-reset') { req.res.destroy(); return; }
    if (scenario === 'json-reset') {
      req.res.writeHead(200, { 'content-type': 'application/json' });
      req.res.write('{"choices":[');
      setTimeout(() => req.res.destroy(), 30);
      return;
    }
    if (scenario === 'reset') {
      req.sse({ choices: [{ delta: { role: 'assistant' } }] });
      setTimeout(() => req.res.destroy(), 30);
      return;
    }
    if (scenario === 'usage') return [...textFrames('before'), usageFrame(90000, 1)];
  }
  return textFrames('RECOVERED');
}
async function handleResponses(req, res) {
  if (!req.url.endsWith('/responses')) { res.writeHead(404); res.end(); return; }
  let raw = '';
  req.setEncoding('utf8');
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  responses.push({ body, raw });
  if (body.stream) {
    if (scenario==='frames-responses') {
      hits++;
      if (raw.includes('data:image/')) {res.writeHead(413);res.end();return;}
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const events = scenario!=='frames-responses' && ++hits === 1
      ? [{ type: 'response.failed', response: { error: { code: 'context_length_exceeded', message: 'shorten your request' } } }]
      : [{ type: 'response.output_text.delta', delta: 'RECOVERED' }, { type: 'response.completed', response: { status: 'completed' } }];
    res.end(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''));
  } else {
    res.writeHead(200, { 'content-type': 'application/json' });
    if (body.model.endsWith('-flat')) {res.end(JSON.stringify({status:'completed',output_text:summary}));return;}
    res.end(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: summary }] }] }));
  }
}
async function main() {
  chat = await startFakeProvider({ handler: handleChat, fallback: handleResponses });
  anthropic = await startFakeAnthropic({ handler(req) {
    if (!req.stream) return summary;
    if (++hits === 1) return [{ type: 'message_delta', delta: { stop_reason: 'model_context_window_exceeded' } }, { type: 'message_stop' }];
    if (req.messages.at(-1)?.role !== 'user') return { status: 400, json: { error: 'assistant prefill is unsupported' } };
    return 'RECOVERED';
  } });
  const providers = ['chat', 'responses', 'anthropic'].map(apiStyle => ({
    apiStyle, id: 'test-' + apiStyle, model: 'fake-' + apiStyle, type: 'openai-compat', apiKey: 'k',
    baseUrl: apiStyle === 'anthropic' ? anthropic.url : chat.url, contextWindow: 100000,
  }));
  const config = { configSchema: 13, defaultWorkspace: root, permissionMode: 'bypass', desktopMcp: { enabled: false },
    providers, activeProvider: providers[0].id, stewardThreadBriefV1: false, runtimeSummarySingleShotV1: true, runtimeSummaryEntityCheckV1: false, runtimeSummaryRefineV1: false };
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify(config));
  for (const [i, requests] of [chat.requests, responses, anthropic.requests].entries()) {
    const before = JSON.stringify(mixed);
    const result = await srv.providerSummaryCall(providers[i], mixed, { config });
    ok(result.ok && clean(requests.at(-1)?.raw || '') && JSON.stringify(mixed) === before,
      providers[i].apiStyle + ' mixed history preserves text and tool evidence without replay fields or mutation');
  }
  for (const [model, size] of [['narrow', 15000], ['map-limit', 44000]]) {
    const result = await srv.providerSummaryCall({ ...providers[0], model }, [{ role: 'user', content: 'a'.repeat(size) }],
      { config: { ...config, summarySingleShotMaxTokensV1: 8192, summaryMaxConcurrentV1: 1 } });
    ok(result.ok && result.mapReduce?.chunks > 1, model + ' overflow retries smaller fragments and completes');
  }
  const resetResult = await srv.providerSummaryCall({ ...providers[0], model: 'summary-reset' }, mixed, { config });
  ok(resetResult.ok && resetSummary === 2, 'reset during summary retries once on the selected provider');
  const windowKey = srv.contextWindowOverrideKey('openai', providers[2].id, 'claude-sonnet-4-6');
  const small = await srv.providerSummaryCall({ ...providers[2], model: 'claude-sonnet-4-6' }, mixed,
    { config: { ...config, contextWindowOverrides: { [windowKey]: 8192 } } });
  const max = anthropic.requests.at(-1).body.max_tokens;
  ok(small.ok && max > 0 && max < 8192, 'summary output fits the selected model override');
  for (const tag of ['sub413', 'sub422']) {
    scenario = tag;
    hits = 0;
    const events = [];
    const result = await srv.runSubAgentCore({
      parentSession: { id: 'sess_' + tag, cwd: root, turnSeq: 1 }, provider: { ...providers[0], model: tag },
      config, task: 'check ' + tag, toolTier: 'read', maxIters: 3, onEvent: e => events.push(e),
      subagentId: 'sa_' + tag, depth: 1, ctrl: new AbortController(), runId: 'run_' + tag,
    });
    ok(result?.ok && hits === 2 && events.some(e => e.mode === 'forced_400' && e.phase === 'completed'),
      tag + ' subagent uses the shared recovery path');
  }
  async function run(tag, from, to, extra = {}, seed) {
    // 让每个剧本的窗口学习和估算校准相互独立。
    const routes = providers.map(p => ({ ...p, vision:tag.startsWith('frames-'), model: p.model + '-' + tag }));
    const next = { ...config, providers: routes, activeProvider: providers[from].id, compactProviderId: providers[to].id, ...extra };
    await srv.mutateConfig(() => ({ next }));
    scenario = tag;
    hits = 0;
    const session = await srv.createSession({ title: 'case-' + tag, cwd: root });
    if (seed) { session.providerHistory = seed; await srv.saveSession(session); }
    const events = [];
    const turn = message => srv.runSessionTurn({ sessionId: session.id, message, cwd: root, source: 'http', onEvent: e => events.push(e) });
    if (tag === 'usage') { await turn('first'); events.length = 0; }
    await turn('CURRENT_REQUEST ' + tag);
    return { result: events.find(e => e.type === 'result'), compact: events.filter(e => e.type === 'compact'), history: (await srv.loadSession(session.id)).providerHistory };
  }
  for (const [tag, from, to] of [['tool-window', 0, 1], ['late', 0, 1], ['responses', 1, 2], ['anthropic', 2, 0]]) {
    const requests = [chat.requests, responses, anthropic.requests][to];
    const start = requests.length;
    const { result, compact, history } = await run(tag, from, to, {}, mixed);
    ok(requests.slice(start).some(r => r.body.stream !== true && r.body.model.endsWith('-' + tag) && clean(r.raw)),
      tag + ' only text and tool evidence reach the selected summary route');
    ok(history.some(m => m.role === 'user' && String(m.content).includes('CURRENT_REQUEST')), tag + ' keeps current input');
    ok(result?.ok && hits === 2 && compact.map(e => e.phase).join() === 'started,completed'
      && history.some(m => String(m.content).includes('RECOVERED')), tag + ' overflow → selected compactor → exactly one retry');
  }
  const image='data:image/jpeg;base64,'+'a'.repeat(48000);
  const frames=Array.from({length:20},()=>[
    {role:'user',content:[{type:'text',text:'older screenshot'},{type:'image_url',image_url:{url:image}}]},
    {role:'assistant',content:'done'},
  ]).flat();
  for (const [from,to] of [[0,1],[1,0]]) {
    const label=providers[from].apiStyle, requests=from?responses:chat.requests;
    const start=requests.length;
    const retried=await run('frames-'+label,from,to,{},frames);
    const sends=requests.slice(start).filter(r=>r.body.stream);
    ok(retried.result?.ok && hits===2 && sends.length===2 && sends[0].raw.includes('data:image/')
      && !sends[1].raw.includes('data:image/') && sends[1].raw.includes('CURRENT_REQUEST'),
      label+' 413 retry drops old frames and keeps the new request');
    const summaryStart=requests.length;
    const flat=await srv.providerSummaryCall({...providers[from],model:providers[from].model+'-flat'},[
      {role:'user',content:'keep this '+image+' end'},
      {role:'assistant',content:'read data:video/mp4;base64,'+'b'.repeat(8000)}],{config});
    const sent=requests.slice(summaryStart).find(r=>!r.body.stream);
    ok(flat.ok && sent?.raw.includes('keep this') && sent.raw.includes(' end') && !sent.raw.includes('base64,'),
      label+' summary strips inline media and accepts complete non-streamed text');
  }
  const fresh = await run('anthropic-fresh', 2, 0);
  ok(fresh.result?.ok && hits === 2 && fresh.history.at(-1)?.content === 'RECOVERED',
    'first request overflow does not send a synthetic assistant prefill to Anthropic');
  const partial = await run('partial', 0, 2);
  ok(!partial.result?.ok && hits === 1 && !partial.compact.length, 'partial output never replayed');
  const repeated = await run('always', 0, 1);
  ok(!repeated.result?.ok && hits === 2 && repeated.compact.length === 2, 'second overflow stops');
  const silent = await run('silent', 0, 2);
  ok(silent.result?.ok && hits === 2 && !silent.compact.length, 'low occupancy disconnect before any output is retried and leaves history alone');
  const usage = await run('usage', 0, 1);
  ok(usage.result?.ok && usage.compact.some(e => e.trigger === 'auto' && e.phase === 'started' && e.beforeTokens === 90001), 'actual occupancy triggers before estimator calibration');
  const large = [{ role: 'user', content: 'old task' }, { role: 'assistant', content: 'z'.repeat(300000) }];
  const auto = await run('auto', 0, 1, {}, large);
  ok(auto.result?.ok && hits === 1 && auto.compact.some(e => e.trigger === 'auto' && e.phase === 'started'
    && e.beforeTokens >= 85000 && e.beforeTokens < 95000), 'default preflight compresses between 85% and 95%');
  for (const tag of ['reset', 'header-reset', 'json-reset']) {
    const reset = await run(tag, 0, 2, { autoCompactThreshold: 0.95, runtimeEstimateBucketsV1: false }, large);
    ok(reset.result?.ok && hits === 2 && reset.compact.length === 2 && reset.compact.some(e => e.mode === 'forced_400'
      && e.phase === 'completed' && e.afterTokens < e.beforeTokens), tag + ' high occupancy reset compresses before replay');
  }
}
main().catch(error => t.fail(error.stack)).finally(async () => {
  await Promise.all([chat?.close(), anthropic?.close()]);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  t.done({ exit: true });
});
