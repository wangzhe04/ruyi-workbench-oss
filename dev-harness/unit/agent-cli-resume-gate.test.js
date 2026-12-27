'use strict';
// 走查 W1 #2 / #5 / #6(01 启动器探测;05 runClaudeTurn 的续接闸与索引去重)。真源码、临时 HOME、零网络;claude 用本件里的一个小假程序。
// 换模型、换目录才另起原生会话另由 claude-resume-recovery.e2e.js 照测。
// 未导出的内部函数经 lib/server-internals.js 取(它【代替】对 server.js 的 require)。
//   [L] 回合入口的 CLI 在位判据 agentCliLauncherUsable:异步(探测期间事件循环照常转)、只有「缺失」才拒绝、
//       超时算「在,只是慢」、「在」按 60 s 记忆、缺失不记(刚装好立刻能用);探测结果三态由 agentCliProbeVerdict 给出。
//   [G] 没有 claudeSessionRequestedModel 的老会话:续接闸退回 claudeSessionModel 比较。
//   [H] 提示词没送到程序(起不来、交出去之前被停下)时清「已注入索引」hash,下回合补发索引;送到以后的失败不清。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cli-gate-'));
const home = path.join(root, 'home');
const data = path.join(root, 'data');
const work = path.join(root, 'work');
for (const d of [home, data, work]) fs.mkdirSync(d, { recursive: true });
process.env.WIN_CLAUDE_WORKBENCH_HOME = data;
process.env.RUYI_HOME = data;
process.env.HOME = home;
process.env.USERPROFILE = home;
for (const k of ['WCW_FAKE_CLAUDE', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_MODEL']) delete process.env[k];

const writeConfig = patch => fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
  configSchema: 11, defaultWorkspace: work, includeWorkbenchMcp: false, autoResumeClaudeSessions: true, autoImportClaudeCodeMcp: false,
  killPortOnStart: false, permissionMode: 'default', engineMode: 'legacy', providers: [], activeProvider: '', ...patch,
}, null, 2));
writeConfig({});

const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals([
  'agentCliLauncherUsable', 'agentCliProbeVerdict', 'invalidateAgentCliPathCaches', 'runSessionTurn', 'createSession', 'loadSession', 'mutateSession',
  'AgentLoopHooks', 'requestSessionExecutionStop', 'sessionExecutionSnapshot',
]);
const { agentCliLauncherUsable, agentCliProbeVerdict, invalidateAgentCliPathCaches, runSessionTurn, createSession, loadSession, mutateSession } = app;

const collect = () => { const events = []; return { events, onEvent: e => events.push(e) }; };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ───────────── [L] ─────────────
// .cjs 启动器:agentCliProbeSpawn 对它用 process.execPath 跑「<script> --version」,跨平台、不依赖 .cmd / 可执行位。
const launcher = (name, body) => { const file = path.join(root, name); fs.writeFileSync(file, body); return file; };

test('[L1] 三态判定:启动不起来 / 非 0 退出 = missing,超时被杀(status=null 无 error)与 ETIMEDOUT = slow,0 = ok', () => {
  assert.equal(agentCliProbeVerdict({ error: null, status: 0 }), 'ok');
  assert.equal(agentCliProbeVerdict({ error: null, status: null }), 'slow', '超时被杀:不算缺失');
  assert.equal(agentCliProbeVerdict({ error: { code: 'ETIMEDOUT' }, status: null }), 'slow');
  assert.equal(agentCliProbeVerdict({ error: { code: 'ENOENT' }, status: null }), 'missing');
  assert.equal(agentCliProbeVerdict({ error: { code: 'EACCES' }, status: null }), 'missing');
  assert.equal(agentCliProbeVerdict({ error: null, status: 1 }), 'missing', '退出码非 0 = 装坏了');
  assert.equal(agentCliProbeVerdict(null), 'missing');
});

test('[L2] 缺失不放行、不记忆;装好后立刻可用;「在」按 60 s 记忆', async () => {
  invalidateAgentCliPathCaches();
  const file = path.join(root, 'late-claude.cjs');
  assert.equal(await agentCliLauncherUsable(file), false, '启动器不存在 → 缺失');
  assert.equal(await agentCliLauncherUsable(''), false, '空路径 → 缺失');
  fs.writeFileSync(file, 'process.exit(0)');   // 「刚装好」
  assert.equal(await agentCliLauncherUsable(file), true, '缺失结果不记忆:装好后下一次立刻可用');
  fs.rmSync(file);
  assert.equal(await agentCliLauncherUsable(file), true, '「在」的结果记忆期内不再重探(文件删了仍答在)');
  invalidateAgentCliPathCaches();
  assert.equal(await agentCliLauncherUsable(file), false, '设置保存 / 重新检测作废记忆后重新探');
  const broken = launcher('broken-claude.cjs', 'process.exit(3)');
  assert.equal(await agentCliLauncherUsable(broken), false, '退出码非 0 → 缺失');
});

test('[L3] 慢启动器(--version 超过 4 s 探测上限):算「在」放行,且探测期间事件循环照常转', async () => {
  invalidateAgentCliPathCaches();
  const slow = launcher('slow-claude.cjs', 'setTimeout(() => process.exit(0), 9000);');
  let maxGap = 0, last = Date.now();
  const ticker = setInterval(() => { const now = Date.now(); maxGap = Math.max(maxGap, now - last); last = now; }, 25);
  const t0 = Date.now();
  let usable;
  try { usable = await agentCliLauncherUsable(slow); } finally { clearInterval(ticker); }
  const took = Date.now() - t0;
  assert.equal(usable, true, '超时不再被误判成「未检测到 CLI」');
  assert.ok(took >= 3500 && took < 8500, `探测在 4 s 上限处结束(实际 ${took}ms)`);
  assert.ok(maxGap < 1000, `探测期间事件循环没被钉住(最长一次停顿 ${maxGap}ms;修前同步 spawnSync 会停满 4 s)`);
  const t1 = Date.now();
  assert.equal(await agentCliLauncherUsable(slow), true);
  assert.ok(Date.now() - t1 < 500, '慢启动器的「在」同样记忆,下一回合不再付 4 s');
});

test('[L4] 回合入口:CLI 真缺失仍走引导卡(code cli-missing);超时慢的不会挡回合', async () => {
  invalidateAgentCliPathCaches();
  writeConfig({ agentCliType: 'claude', claudePath: path.join(root, 'no-such-claude.cjs') });
  const session = await createSession({ title: 'missing', cwd: work });
  const sink = collect();
  await runSessionTurn({ sessionId: session.id, message: 'hello', cwd: work, onEvent: sink.onEvent });
  const result = sink.events.find(e => e.type === 'result');
  assert.ok(result && result.ok === false && result.code === 'cli-missing', `缺失:引导卡(实际 ${JSON.stringify(result)})`);
  assert.ok(sink.events.some(e => e.type === 'assistant_delta' && /未检测到/.test(e.text)), '给出可操作的中文说明');
});



// ───────────── [G] / [H] 共用的假 claude ─────────────
// 收到什么记什么;FAKE_CLAUDE_MODE=fail 时读完提示词后像没登录那样退出。
const given = path.join(root, 'prompt.txt');
const fake = launcher('fake-claude.cjs', `const fs = require('fs'); let input = '';
process.stdin.on('data', d => { input += d; });
process.stdin.on('end', () => {
  fs.writeFileSync(process.env.FAKE_CLAUDE_GIVEN, input);
  const emit = row => process.stdout.write(JSON.stringify({ session_id: 'native-1', ...row }) + '\\n');
  emit({ type: 'system', subtype: 'init', tools: [], model: 'fake' });
  if (process.env.FAKE_CLAUDE_MODE === 'fail') { process.stderr.write('Please run /login'); process.exit(1); }
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'FAKE_OK' }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'FAKE_OK', duration_ms: 1, num_turns: 1, total_cost_usd: 0 });
});
`);
const claudeConfig = patch => writeConfig({ agentCliType: 'claude', claudePath: fake, permissionMode: 'bypass', ...patch });
// 一个回合:返回页面收到的事件;程序收到的提示词在 given 里(没起来就没有这个文件)。
const turn = async (session, message, mode = '') => {
  process.env.WCW_FAKE_CLAUDE = fake; process.env.FAKE_CLAUDE_GIVEN = given; process.env.FAKE_CLAUDE_MODE = mode;
  fs.rmSync(given, { force: true });
  const sink = collect();
  try { await runSessionTurn({ sessionId: session.id, message, cwd: session.cwd, onEvent: sink.onEvent }); }
  finally { delete process.env.WCW_FAKE_CLAUDE; }
  return sink.events;
};
const prompted = () => fs.existsSync(given) ? fs.readFileSync(given, 'utf8') : '';
// 一条绑定了原生会话、发过一次索引的线程;之后索引变了(盘上记的是旧 hash),下一回合要带着它重发。
const bound = async (title, cwd = work) => {
  claudeConfig({});
  const session = await createSession({ title, cwd });
  await turn(session, '第一回合');
  const saved = await loadSession(session.id);
  assert.equal(saved.claudeSessionId, 'native-1', '绑定了原生会话');
  assert.ok(saved.injectedIndexHash, '第一回合注入了索引并记下 hash');
  await mutateSession(session.id, fresh => { fresh.injectedIndexHash = 'stale'; });
  return loadSession(session.id);
};
const INDEX = /<workbench-context>/;
// 下一回合程序拿没拿到新索引。
const sentAgain = async session => {
  await turn(session, '再来');
  assert.match(prompted(), /再来/);
  return INDEX.test(prompted());
};

test('[G3] 没有 claudeSessionRequestedModel 的老会话:退回 claudeSessionModel 比较,对不上才判模型变了', async () => {
  claudeConfig({ model: 'model-a' });
  const session = await createSession({ title: 'legacy bound', cwd: work });
  await turn(session, '第一回合');
  const reset = async (bindModel) => {
    await mutateSession(session.id, fresh => { delete fresh.claudeSessionRequestedModel; fresh.claudeSessionModel = bindModel; });
    return (await turn(session, '下一回合')).filter(e => e.type === 'resume_recovery').map(e => e.reason);
  };
  assert.deepEqual(await reset('model-a'), [], '与当前请求一致:续接照旧');
  assert.deepEqual(await reset('model-b'), ['model-changed'], '旧字段与当前请求不符 → 判模型变了');
  assert.equal((await loadSession(session.id)).claudeSessionRequestedModel, 'model-a', '重新绑定后记下请求的模型');
});

test('[H1] 程序起不来:索引没送到,下回合补发', { skip: process.platform !== 'win32' && 'needs Windows: on Linux a folder that has become a file ends the turn before the program is started' }, async () => {
  const cwd = path.join(root, 'gone'); fs.mkdirSync(cwd);
  const session = await bound('cannot start', cwd);
  // 工作目录的位置上成了一个文件:进程起不来(spawn error),提示词没有人收到。
  fs.rmSync(cwd, { recursive: true, force: true }); fs.writeFileSync(cwd, '');
  const events = await turn(session, '起不来');
  assert.equal(events.find(e => e.type === 'result')?.ok, false, JSON.stringify(events).slice(0, 600));
  assert.equal(prompted(), '');
  fs.rmSync(cwd); fs.mkdirSync(cwd);
  assert.equal(await sentAgain(session), true);
});

test('[H1] 交出去之前被停下:索引没送到,下回合补发', async () => {
  const session = await bound('stopped before dispatch');
  let stop = true;
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'stop-before-dispatch', timeoutMs: 2000, beforeModelCall: () => { if (!stop) return; stop = false; app.requestSessionExecutionStop(session.id, app.sessionExecutionSnapshot(session.id), 'stopped'); } });
  await turn(session, '别发出去').catch(() => {});
  assert.deepEqual([stop, prompted()], [false, '']);
  assert.equal(await sentAgain(session), true);
});

test('[H2] 提示词已经送到、程序才失败(没登录、额度用尽):不清 hash,下回合不重复发索引', async () => {
  const session = await bound('failed after dispatch');
  const events = await turn(session, '没登录', 'fail');
  assert.equal(events.find(e => e.type === 'result')?.ok, false);
  assert.match(prompted(), INDEX, '这一回合带着新索引送到了');
  assert.equal(await sentAgain(session), false);
});
