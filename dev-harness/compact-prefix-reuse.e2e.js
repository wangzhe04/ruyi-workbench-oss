'use strict';
require('./lib/self-isolate-home.js'); // 家目录自隔离(见 lib 头注)
/*
 * 自动压缩的摘要接着上一次请求往下问(10 prefixSummaryCall,09 登记的 summaryRequestBuilders)—— 真服务 + 假 provider。
 *
 * 服务商按「与上一次请求逐字相同的前缀」给缓存价。修前每次摘要都把历史压成纯文本另发一遍,一个字都命中不了。
 *   P1 摘要请求 = 上一次主请求的全部消息(逐字不变)+ 之后新增的 + 末尾一条指令,工具表也相同;压完下一次主请求带着摘要;
 *   P2 模型不写摘要、去调工具:退回另起一次的摘要,压缩照常完成;同一回合不再为它多付;两次都入账,压缩指示只开合一次;
 *   P3 开关关掉、另选了摘要模型:始终另起一次;
 *   P4 摘要漏掉的原文由代码补在末尾,不再付第二次调用;会话笔记里不带这一行。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('./lib/fake-openai-provider');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const t = createRunner('COMPACT PREFIX REUSE');
const { ok } = t;
const SUMMARY = '【目标】把十个文件写完\n【已确认的决定】无\n【未完成事项】接着写\n【当前执行状态】已完成：前几个；正在进行：无；阻塞：无；下一步：继续\n【关键文件与上下文】无';
const isSummary = r => r.stream === false && JSON.stringify(r.messages.at(-1) || '').includes('结构化摘要');

function request(port, method, route, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const raw = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: route, method, timeout: 120000,
      headers: { ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}), ...headers },
    }, res => {
      let text = ''; res.on('data', c => { text += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { json = null; } resolve({ status: res.statusCode, text, json }); });
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(new Error('timeout ' + route)); });
    if (raw) req.write(raw);
    req.end();
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, tries = 100, gap = 120) {
  for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await sleep(gap); }
  return null;
}

// 两个回合,每个回合连着写几个文件:写入的正文在调用参数里,蒸发动不了,只能靠摘要。
async function scenario(name, { config = {}, prefixReply = () => textFrames(SUMMARY) } = {}) {
  const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-prefix-reuse-' + name + '-'));
  let writes = 0;
  const fake = await startFakeProvider({
    rawToolCalls: true,
    handler(req) {
      if (isSummary(req)) return [...(req.tools.length ? prefixReply(req) : textFrames(SUMMARY)), usageFrame(900, 100)];
      const last = req.messages.findLastIndex(m => m.role === 'user');
      if (req.messages.slice(last).filter(m => m.role === 'tool').length >= 5) return textFrames('写好了');
      writes += 1;
      return toolCallFrames('file_write', { path: `part-${writes}.txt`, content: `第 ${writes} 份 `.repeat(1200) }, 'call_' + writes);
    },
  });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 9, permissionMode: 'bypass', defaultWorkspace: HOME, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, locale: 'zh-CN',
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', contextWindow: 64000 }],
    activeProvider: 'fake', autoCompactThreshold: 0.5, ...config,
  }));
  const port = await getFreePort();
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, env: { ...process.env, RUYI_HOME: HOME } });
  try {
    if (!await waitFor(() => request(port, 'GET', '/health').then(r => r.json).catch(() => null))) throw new Error('workbench did not start');
    const token = ((await request(port, 'GET', '/')).text.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1];
    const headers = { 'x-wcw-token': token };
    const sid = (await request(port, 'POST', '/api/sessions', { headers, body: { title: name, cwd: HOME } })).json.session.id;
    const events = [];
    for (const message of ['写前几个文件,参照 `spec-alpha.md` 与 `spec-beta.md`,编号 `ZX-4471`', '接着写后面几个']) {
      const streamed = await request(port, 'POST', '/api/chat/stream', { headers, body: { sessionId: sid, message, cwd: HOME } });
      events.push(...streamed.text.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean));
    }
    const find = (dir, re) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? find(path.join(dir, e.name), re) : re.test(e.name) ? [path.join(dir, e.name)] : []));
    const ledger = find(HOME, /\.jsonl$/).flatMap(f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))).filter(r => r.note === 'compact');
    const notes = find(HOME, /\.session-notes\.md$/).map(f => fs.readFileSync(f, 'utf8')).join('\n');
    return { requests: fake.requests, events: events.filter(e => e.type === 'compact' && e.mode === 'summary'), results: events.filter(e => e.type === 'result'), ledger, notes };
  } finally {
    await killOwnTree(wb);
    await fake.close();
    fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
const wire = m => JSON.stringify(m);

(async () => {
  const a = await scenario('reuse');
  const at = a.requests.findIndex(isSummary), first = a.requests[at];
  ok(at > 0 && a.results.length === 2 && a.results.every(r => r.ok !== false), 'P1 前提:发生了自动压缩,两个回合都正常收尾');
  if (first) {
    const prev = a.requests[at - 1], head = prev.messages.map(wire);
    ok(head.length > 3 && head.every((row, i) => row === wire(first.messages[i])), `P1 上一次请求的 ${head.length} 条消息原样排在摘要请求最前面`);
    ok(first.tools.length > 0 && wire(first.tools) === wire(prev.tools), 'P1 工具表逐字相同');
    ok(first.messages.at(-1).role === 'user' && /^\[系统操作指令/.test(first.messages.at(-1).content) && first.messages.slice(0, -1).every(m => !/系统操作指令/.test(wire(m))), 'P1 末尾只多一条指令');
    ok(first.body.reasoning_effort === prev.body.reasoning_effort && first.body.max_tokens === prev.body.max_tokens, 'P1 推理档与输出上限不变');
    const next = a.requests[at + 1];
    ok(next && next.stream !== false && next.messages.length < first.messages.length && wire(next.messages).includes('把十个文件写完'), 'P1 下一次主请求带着摘要,历史变短');
  }
  const summaries = a.requests.filter(isSummary);
  ok(summaries.every(r => r.tools.length > 0), `P1 每次摘要都接着上一次请求(${summaries.length} 次)`);
  ok(a.ledger.length === summaries.length, `P1 每次摘要记一笔账(${a.ledger.length})`);

  ok(wire(a.requests[at + 1]?.messages || '').includes('ZX-4471 ') || /摘要没有提到的原文[^"]*ZX-4471/.test(wire(a.requests[at + 1]?.messages || '')), 'P4 漏掉的编号补在摘要末尾');
  ok(a.requests.filter(r => r.stream === false && !isSummary(r) && /摘要修订器/.test(wire(r.messages))).length === 0, 'P4 没有为补漏再付一次调用');
  ok(a.notes.includes('接着写') && !a.notes.includes('摘要没有提到的原文'), 'P4 会话笔记里没有补漏那一行');

  const b = await scenario('refuse', { prefixReply: () => toolCallFrames('file_list', { path: '.' }, 'call_x') });
  const kinds = b.requests.filter(isSummary).map(r => (r.tools.length ? 'prefix' : 'plain'));
  ok(kinds[0] === 'prefix' && kinds[1] === 'plain', `P2 模型去调工具 → 立刻退回另起一次(${kinds.join(',')})`);
  ok(kinds.filter(k => k === 'prefix').length <= 2, 'P2 每个回合最多多试一次');
  ok(b.results.length === 2 && b.results.every(r => r.ok !== false) && b.events.some(e => e.phase === 'completed'), 'P2 压缩照常完成,回合正常收尾');
  ok(b.ledger.length === kinds.length, `P2 没用上的那次也入账(${b.ledger.length}/${kinds.length})`);
  ok(b.events.filter(e => e.phase === 'started').length === b.events.filter(e => e.phase !== 'started').length
    && b.events.filter(e => e.phase === 'started').length === kinds.filter(k => k === 'plain').length, `P2 压缩指示一开一合(${b.events.map(e => e.phase).join(',')})`);

  const off = await scenario('off', { config: { runtimeCompactPrefixReuseV1: false } });
  ok(off.requests.filter(isSummary).length > 0 && off.requests.filter(isSummary).every(r => !r.tools.length), 'P3 开关关掉:另起一次');
  const other = await scenario('other', { config: { compactProviderId: 'fake', compactModel: 'other-model' } });
  ok(other.requests.filter(isSummary).length > 0 && other.requests.filter(isSummary).every(r => !r.tools.length && r.body.model === 'other-model'), 'P3 另选了摘要模型:用那个模型另起一次');
})().catch(e => t.fail('fatal: ' + (e && e.stack || e))).finally(() => t.done({ exit: true }));
