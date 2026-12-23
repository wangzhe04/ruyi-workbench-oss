#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 子代理并行调用现有工具会不会锁死(2026-12-22 用户问)。6 个子代理同时跑,每轮一次发 4 个调用,把能在临时文件夹里安全执行的内建工具
// 打乱着用,故意抢同一批文件、同一个文件夹、同一个仓库;两个子代理还全程占着各自的文件夹,主会话此时也在同一处干活。
//   L1 全部子代理在时限内跑完;L2 没有哪个调用等到兜底超时、也没有「检测到等待环」以外的死法;L3 跑完之后没有留下任何占用;
//   L4 被拒(资源忙)的调用重试后都成了,没有谁从头到尾轮不到。
const { killOwnTree } = require('./lib/kill-own-tree');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const { getFreePort } = require('./free-port.js');
const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const t = createRunner('AGENT PARALLEL TOOLS'); const { ok } = t;
const HELPERS = 6, ROUNDS = Number(process.env.PARALLEL_TOOLS_ROUNDS) || 6, PER_ROUND = 4, SEED = Number(process.env.PARALLEL_TOOLS_SEED) || 20261222;
const ID = { id: 'chatcmpl-par' };
const rng = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const win = process.platform === 'win32';

// name -> 参数。n = 子代理号,r = 轮次,pick 从共用的几份文件里挑:抢得越凶越好。
const TOOLS = {
  file_read: p => ({ path: p.shared }), file_list: () => ({ root: '.', recursive: true }), file_search: () => ({ pattern: 'alpha', root: '.' }), glob: () => ({ pattern: '**/*.md' }),
  file_write: p => ({ path: p.own + '.md', content: 'alpha ' + p.tag }), file_edit: p => ({ path: p.shared, oldText: 'line ' + p.n + '\n', newText: 'line ' + p.n + '\n' }),
  file_copy: p => ({ from: p.shared, to: p.own + '-copy.md', overwrite: true }), file_move: p => ({ items: [{ from: p.seed(0), to: p.seed(1) }] }), file_delete: p => ({ paths: [p.seed(2)] }),
  archive_zip: p => ({ paths: ['shared'], dest: p.own + '.zip' }), project_snapshot: () => ({ root: '.' }), docs_search: () => ({ query: 'alpha' }), code_check: () => ({ path: 'shared/x.js' }),
  codebase_symbol_search: () => ({ symbol: 'alpha' }), dependency_inventory: () => ({ root: '.' }), code_review_scan: () => ({ root: '.' }), data_profile: () => ({ path: 'shared/t.csv' }),
  git_status: () => ({}), git_diff: () => ({}), git_log: () => ({ maxCount: 2 }), git_commit: p => ({ message: 'c ' + p.tag, paths: ['shared'] }),
  ...(win ? { powershell_run: p => ({ command: `Add-Content -LiteralPath '${p.own}-log.txt' -Value '${p.tag}'; Start-Sleep -Milliseconds 300` }) } : {}),
  script_run: p => ({ language: 'node', code: `require('fs').appendFileSync(${JSON.stringify(p.own + '-log.txt')}, ${JSON.stringify(p.tag + '\n')})` }),
  todo_write: p => ({ items: [{ text: p.tag, status: 'pending' }] }), workbench_memory_list: () => ({}), workbench_self_status: () => ({}), skill_list: () => ({}), playbook_list: () => ({}), mcp_list: () => ({}), checkpoint_list: () => ({}), shell_list: () => ({}),
};
const tally = {}, slow = [], stuck = [], notOffered = new Set(), queued = new Map();
const plan = (n, r) => {
  const next = rng(SEED + n * 101 + r * 7), names = Object.keys(TOOLS), calls = [];
  // 每轮至少一个写和一个命令,别让全是只读的轮次稀释争用。
  const musts = [['file_edit', 'file_write', 'file_copy', 'archive_zip'][Math.floor(next() * 4)], [win ? 'powershell_run' : 'script_run', 'script_run', 'git_commit'][Math.floor(next() * 3)]];
  while (calls.length < PER_ROUND) calls.push(musts.shift() || names[Math.floor(next() * names.length)]);
  const p = { n, tag: `h${n}r${r}`, own: `out/h${n}`, shared: ['shared/a.md', 'shared/b.md'][Math.floor(next() * 2)], seed: k => `seeds/h${n}-${r}-${k}.md` };
  return calls.sort(() => next() - 0.5).map((name, i) => ({ id: `c_${n}_${r}_${i}`, name, args: TOOLS[name](p) }));
};
const frames = calls => [{ ...ID, choices: [{ index: 0, delta: { role: 'assistant', tool_calls: calls.map((c, i) => ({ index: i, id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) }, finish_reason: null }] },
  { ...ID, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }, { ...ID, choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }];
const textOf = m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');

const rounds = new Map(), started = new Map(), launched = { done: false };
function helperTurn(req, n) {
  const messages = req.messages, offered = new Set((req.body?.tools || req.tools || []).map(x => x.function?.name)), answers = new Map(messages.filter(m => m.role === 'tool').map(m => [m.tool_call_id, textOf(m)]));
  for (const [id, call] of started) if (id.startsWith(`c_${n}_`) && answers.has(id)) {
    const body = answers.get(id), took = Date.now() - call.at, busy = /resource_busy|Resource busy/.test(body), dead = /资源死锁|RESOURCE_DEADLOCK|资源等待超时|RESOURCE_TIMEOUT/.test(body);
    started.delete(id); const row = tally[call.name] ||= { n: 0, ok: 0, busy: 0, dead: 0, err: 0, maxMs: 0 };
    row.n++; row.maxMs = Math.max(row.maxMs, took); if (dead) row.dead++; else if (busy) row.busy++; else if (/"ok":\s*false/.test(body.slice(0, 400))) { row.err++; row.why ||= body.slice(0, 200); } else row.ok++;
    if (took > 30000) slow.push(`${call.name} ${took}ms`);
    if (busy && call.tries < 6) (queued.get(n) || queued.set(n, []).get(n)).push({ ...call, tries: call.tries + 1 });
    else if (busy) stuck.push(call.name);
  }
  const state = rounds.get(n) || { r: 0, k: 0 }; rounds.set(n, state);
  let calls = [];
  const waiting = queued.get(n) || []; if (waiting.length) { calls = waiting.splice(0, PER_ROUND).map(c => ({ ...c, id: `c_${n}_x${state.k++}_${c.name}` })); }
  else if (state.r < ROUNDS) calls = plan(n, state.r++).filter(c => { if (offered.size && !offered.has(c.name)) { notOffered.add(c.name); return false; } return true; });
  if (!calls.length) return state.r < ROUNDS ? helperTurn(req, n) : textFrames(`h${n} 全部做完`, ID);
  for (const c of calls) started.set(c.id, { ...c, at: Date.now(), tries: c.tries || 0 });
  return frames(calls);
}
function handle(req) {
  const messages = req.messages || [], sys = String((messages.find(m => m.role === 'system') || {}).content || '');
  const all = messages.filter(m => m.role === 'user').map(textOf).join('\n');
  if (sys.includes('你是子任务执行体')) return helperTurn(req, Number((/HELPER-(\d)/.exec(all) || [])[1] || 0));
  if (!launched.done) {
    launched.done = true;
    const nodes = Array.from({ length: HELPERS }, (_, n) => ({ id: 'h' + n, task: `HELPER-${n} 并行改文件、跑命令`, toolTier: 'exec', maxIters: 60, ...(n < 2 ? { resources: ['workspace:out/res' + n] } : {}) }));
    return frames([{ id: 'c_main', name: 'orchestrate_agents', args: { nodes } }]);
  }
  return textFrames('都做完了。', ID);
}

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-par-')), work = path.join(home, 'work');
  for (const d of ['shared', 'out/res0', 'out/res1', 'seeds']) fs.mkdirSync(path.join(work, d), { recursive: true });
  const lines = 'alpha\n' + Array.from({ length: HELPERS }, (_, n) => `line ${n}\n`).join('');
  fs.writeFileSync(path.join(work, 'shared/a.md'), lines); fs.writeFileSync(path.join(work, 'shared/b.md'), lines); fs.writeFileSync(path.join(work, 'shared/x.js'), 'const alpha = 1;\n'); fs.writeFileSync(path.join(work, 'shared/t.csv'), 'a,b\n1,2\n');
  for (let n = 0; n < HELPERS; n++) for (let r = 0; r < ROUNDS; r++) for (const k of [0, 2]) fs.writeFileSync(path.join(work, `seeds/h${n}-${r}-${k}.md`), 'alpha seed\n');
  const git = (...a) => cp.spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-C', work, ...a], { windowsHide: true, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.name', 't'); git('config', 'user.email', 't@t'); git('add', '-A'); git('commit', '-qm', 'base');
  const fake = await startFakeProvider({ handler: handle }), port = await getFreePort();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: work, stewardEnabledV1: false, subagentMaxConcurrent: HELPERS, subagentMaxPerTurn: 20, agentWorkflowMaxNodes: 16,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], contextWindow: 1000000 }], activeProvider: 'fake' }));
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, stdio: 'ignore', env: { ...process.env, RUYI_HOME: home } });
  const call = (method, route, body, headers = {}, ms = 30000) => new Promise(resolve => {
    const raw = body == null ? '' : JSON.stringify(body), req = http.request({ host: '127.0.0.1', port, path: route, method, timeout: ms, headers: { ...headers, ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => resolve(b)); });
    req.on('error', () => resolve('')); req.on('timeout', () => { req.destroy(); resolve('TIMEOUT'); }); if (raw) req.write(raw); req.end();
  });
  try {
    for (let i = 0; i < 200 && !(await call('GET', '/health')).includes('ok'); i++) await new Promise(r => setTimeout(r, 100));
    const auth = { 'x-wcw-token': JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')).token };
    const sid = JSON.parse(await call('POST', '/api/sessions', { title: 'par', cwd: work }, auth)).session.id;
    const at = Date.now(), limit = Number(process.env.PARALLEL_TOOLS_LIMIT_MS) || 240000;
    const events = (await call('POST', '/api/chat/stream', { sessionId: sid, message: '并行干活', cwd: work }, auth, limit)).split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {}; } });
    const result = events.find(e => e.type === 'result'), took = Date.now() - at;
    // 这里量的不是快慢,是「有没有卡死」;界取一次命令最长等待(15 秒)的十几倍,卡死时会一直等到这个界。
    ok(result?.ok === true, `L1 ${HELPERS} 个子代理、每轮 ${PER_ROUND} 个并行调用,全部跑完(${took} ms;没完成的调用:${[...started.values()].map(c => c.name).join(',') || '无'})`);
    const run = JSON.parse(await call('GET', '/api/agent-runs?sessionId=' + sid, null, auth)).runs?.[0];
    ok(run?.nodes?.every(node => node.status === 'succeeded'), 'L1 每个子代理都是正常收工 ' + JSON.stringify(run?.nodes?.map(node => [node.id, node.status, String(node.error || '').slice(0, 80)])));
    const total = Object.values(tally).reduce((sum, row) => sum + row.n, 0), dead = Object.entries(tally).filter(([, row]) => row.dead);
    ok(!dead.length && !slow.length, `L2 ${total} 个调用里没有死锁或等到兜底超时的 ` + JSON.stringify([dead.map(([k]) => k), slow]));
    ok(!stuck.length, 'L4 被拒的调用重试后都轮到了 ' + JSON.stringify(stuck));
    const again = await call('POST', '/api/chat/stream', { sessionId: sid, message: '再说一句', cwd: work }, auth, 30000);
    ok(/"type":"result"[^\n]*"ok":true/.test(again), 'L3 跑完之后主会话照常可用');
    for (const [name, row] of Object.entries(tally).sort((a, b) => b[1].maxMs - a[1].maxMs)) console.log('  ' + name.padEnd(24) + JSON.stringify({ ...row, why: row.why && row.why.slice(0, 130) }));
    if (notOffered.size) console.log('  未提供给子代理:' + [...notOffered].join(','));
  } catch (error) { t.fail('fatal ' + (error && error.stack || error)); }
  finally { try { killOwnTree(wb); } catch { /* gone */ } await fake.close(); await new Promise(r => setTimeout(r, 300)); try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* handles */ } }
  t.done({ exit: true });
})();
