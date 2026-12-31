require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
'use strict';
// E2E(第 116 波 116f · 27 号文 §3.5/§8.9/§11.2/§11.3):管家回合运行器、输出契约、熔断与到访。
//
// 结构:前半用【真服务 + 真 fake-openai 子进程】跑三条新路由(/api/steward/{message,visit,act});
// 后半关掉服务,在【进程内】直调 runStewardTurn/stewardVisit 跑契约、降级、抢占、来源校验等矩阵
// (单进程 = 单份运行时状态与单份投影缓存,时序断言才可判定)。两半共用同一个 HOME 与同一个 fake。
//
// fake 的剧本能力:本件给 dev-harness/fake-openai.js 新加了 FAKE_REPLY_SEQUENCE(照 FAKE_SUMMARY_SEQUENCE
// 同款:第 N 个【流式】请求返回第 N 条最终文本,超出钳到末条;条目可为 {text,delayMs} 做慢回合)。
// 管家回合的剧本文本里【不含】任何 tool_call,所以「一个管家回合 = 一个流式请求」,序号可判定。
//
// 覆盖:
//  (A) 开关关:visit/message/act 三条路由 409 steward.disabled,<data>/steward 零文件,普通会话工具面不变。
//  (B) 开关开:首次 message 懒建管家会话(kind:'steward');会话列表 / 113b 内容搜索 / 13e 投影 / 收件箱
//      四个排除面都不含它;真实请求体里的系统提示是管家包(稳定层+记忆块+总览行)、工具面只有 steward_*。
//  (C) 输出契约:JSON -> say/why/acts 解析正确且 acts ≤3;非 JSON -> say 取原文。
//  (D) actions:default 权限线程的 decide -> propose_required 并【降级成一条 act】(不算失败);
//      auto 权限线程 -> 真执行并落决策日志;relay 没勾选时 thread_continue -> 自理清单挡下并降级。
//  (E) 收件箱回合:events -> 一条 origin:'inbox' 的 user 消息;拿它当记忆来源 -> source_not_user。
//  (F) 用户消息抢占在途收件箱回合(fake 慢响应):被抢占的回合 steward.cancelled,事件重排不丢。
//  (G) 到访:静默判定、归档文件出现、历史清空、待决仍在、「你不在的时候」一起下发。
//  (H) 熔断:117m-A1 起小时窗【只节流 trigger !== 'user' 的自主回合】—— stewardMaxTurnsPerHour=1 打满后
//      用户自己的 message 照样放行且真的调模型(H1/H1b/H2),停机这条熔断对用户仍成立(H3b);
//      自主回合被挡时不调模型、文案带「去设置·管家页调高每小时上限」(H7 系列,进程内);
//      连续 5 次零进展的收件箱回合后退避到下一次用户消息(no_progress)。
//  (K) 记账:管家回合在用量台账里是 kind:'aux' + note:'steward'(「管家今天用了多少 token」按这条口径累计)。
//  (I) 上下文预算分叉:管家预算 = min(配置, 模型窗口) × 60%。
//  (J) CLI 引擎主端点 -> steward.unsupported_engine。
//
// 端口全部 getFreePort() 动态取。判定行:`STEWARD RUNNER E2E: ALL PASS`。
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const cp = require('child_process'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { getFreePort } = require('./free-port.js');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const SERVER = path.join(WB, 'app', 'server.js');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-runner-'));
const CAPTURE = path.join(HOME, 'capture');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
function kill(c) { if (c && c.pid) { try { killOwnTree(c); } catch { /* already gone */ } } }

const PROVIDER_PORT = await getFreePort();
const WB_PORT = await getFreePort();
const stewardDir = path.join(HOME, 'steward');
const visitsDir = path.join(stewardDir, 'visits');
const decisionsFile = path.join(stewardDir, 'decisions-v1.ndjson');
const inboxFile = path.join(stewardDir, 'inbox-v1.ndjson');

// ── 剧本(顺序即断言基础;超出末条时 fake 钳到末条)────────────────────────────────────────────
const CONTRACT_A = JSON.stringify({
  say: '有三条线程在跑,一条在等你。',
  why: '来自收件箱事件与线程总览',
  acts: [
    { label: '打开周报', kind: 'open_thread', sessionId: 'sess_demo', primary: true },
    { label: '知道了', kind: 'dismiss' },
    { label: '重试', kind: 'tool', tool: 'steward_run_action', args: { sessionId: 'sess_demo', runId: 'run_x', action: 'retry_node' }, primary: true },
    { label: '越权', kind: 'tool', tool: 'file_write', args: { path: 'C:/x' } },
    { label: '第四个', kind: 'dismiss' },
  ],
  actions: [],
});
const PLAIN_TEXT = '这不是 JSON,只是一段大白话。';
// 117y-S1(27 号文 §11.18.5 第 1、2 条):say 的长度不再由运行期裁。两条剧本 ——
//   · SAY_700  : 700 字。修前那把 `.slice(0, 600)` 会在第 600 字处无声断掉,这条【必红】;
//   · SAY_5000 : 5000 字,超过旧的 4000 字上限，完整显示。
// 两段都由整句拼成(结尾是全角句号 U+3002),故「切在句号上」是可判定的,不是碰运气。
const SAY_700_SENTENCE = '这是管家要说完的第七件事。';                       // 13 字
const SAY_700 = SAY_700_SENTENCE.repeat(54).slice(0, 700);
// 句子取 11 字(不是 15):11 除不尽 600 —— 于是【修前】那把 slice(0,600) 会切在半句上,
// C10e 自己也是可证伪的。用 15 字句时 600 恰好是整句边界,C10e 会在修前假绿(本刀实测)。
const SAY_5000 = '管家把这件事讲清楚了。'.repeat(455).slice(0, 5000);  // 11 字 × N,裁到 5000
const CONTRACT_SAY_700 = JSON.stringify({ say: SAY_700, why: '本回合用来验 700 字不被裁', acts: [], actions: [] });
const CONTRACT_SAY_5000 = JSON.stringify({ say: SAY_5000, why: '本回合用来验天花板句界裁剪', acts: [], actions: [] });
const contractDecide = (missionId, interventionId, extraActions) => JSON.stringify({
  say: '这条线程在问能不能改文件,我看可以。',
  why: '待决 ' + interventionId,
  acts: [],
  actions: [{ tool: 'steward_decide', args: { missionId, interventionId, action: 'allow' } }, ...(extraActions || [])],
});
const CONTRACT_MIN = JSON.stringify({ say: '暂时没有需要打扰你的事。', why: '收件箱里都是收工事件', acts: [], actions: [] });
const contractRelay = sessionId => JSON.stringify({
  say: '我想接着让它办。',
  why: '失败事件',
  acts: [],
  actions: [{ tool: 'steward_thread_continue', args: { sessionId, message: '接着做' } }],
});

let THREAD_ID = '';   // 进程内阶段建好后回填(剧本里用到它的两条在建好之后才被消费)

// ── 起 fake-openai ──────────────────────────────────────────────────────────────────────────
// 剧本条目在下面按消费顺序排列。THREAD_ID 在进程内阶段才知道,故 decide/relay 两条改用「占位 →
// 起服务前无法确定」的方案不可行 —— 改为:先起 fake 只带前两条,进程内阶段用到 decide 时【重启】fake?
// 不必:decide 的 missionId 只在 args 里,fake 原样回放我们给它的文本,故这里把整份剧本先写成文件,
// 由 fake 从环境变量读一次即可 —— 于是把线程 id 定死为下面这个固定值,进程内阶段用同一个 id 建线程。
const FIXED_THREAD = 'sess_stewardrunner01';
THREAD_ID = FIXED_THREAD;
const REPLY_SEQUENCE = [
  CONTRACT_A,                                          // [0] 服务端 /api/steward/message
  CONTRACT_MIN,                                        // [1] 服务端 (H):小时窗打满时【用户】那一条 —— 117m-A1 起它不再被熔断挡下,
                                                       //     于是它真的会消耗一条剧本(这一条就是为它加的,后面的序号整体后移一位)
  PLAIN_TEXT,                                          // [2] 进程内:非 JSON
  // 117y-S1 的两条插在这里(而不是末尾):fake 在剧本耗尽后【钳到末条】,追加在末尾会把后面
  // 所有本该拿 CONTRACT_MIN 的回合一并换成长文。插在 [3]/[4] 并把对应的两个回合紧跟在 (C-2)
  // 之后跑,序号才仍然可判定 —— 下面 [5..11] 就是修前的 [3..9],一条剧本都没换。
  CONTRACT_SAY_700,                                    // [3] 进程内:700 字的 say(修前必红)
  CONTRACT_SAY_5000,                                   // [4] 进程内:5000 字的 say(超过旧上限)
  contractDecide(FIXED_THREAD, 'perm_default'),        // [5] 进程内:default 权限 -> 降级
  contractDecide(FIXED_THREAD, 'perm_auto', [{ tool: 'steward_thread_rename', args: { sessionId: FIXED_THREAD, title: '周报-W36 · 收尾' } }]),
                                                       // [6] 进程内:auto 权限 -> 过档位门 + 一条真落账的写动作
  CONTRACT_MIN,                                        // [7] 进程内:收件箱回合
  { text: CONTRACT_MIN, delayMs: 3000 },               // [8] 进程内:慢的收件箱回合(被抢占)
  CONTRACT_MIN,                                        // [9] 进程内:抢占的用户回合
  contractRelay(FIXED_THREAD),                         // [10] 进程内:自理清单(relay 未勾选)
  CONTRACT_MIN,                                        // [11+] 其余钳到末条
];

const fake = cp.spawn(process.execPath, [path.join(__dirname, 'fake-openai.js'), String(PROVIDER_PORT)], {
  env: { ...process.env, FAKE_REPLY_SEQUENCE: JSON.stringify(REPLY_SEQUENCE), FAKE_CAPTURE_DIR: CAPTURE },
  windowsHide: true,
});
fake.stderr.on('data', d => String(d).trim() && console.error('[fake!] ' + String(d).trim()));
await sleep(600);

// ── config ──────────────────────────────────────────────────────────────────────────────────
function writeConfig(patch) {
  const config = {
    configSchema: 7, activeProvider: 'fake', engineMode: 'interactive',
    permissionMode: 'default', permissionTimeoutMs: 120000,
    includeWorkbenchMcp: false, defaultWorkspace: HOME, recentWorkspaces: [],
    subagentMaxPerTurn: 0, killOnDisconnect: false,
    stewardEnabledV1: true, stewardPollMs: 120000,
    stewardMaxTurnsPerHour: 12,
    stewardContextBudgetTokens: 200000, stewardReadBudgetChars: 48000,
    stewardVisitIdleMinutes: 60, stewardConversationRetention: 'visit',
    // 3.1:假端点在 127.0.0.1 是本机端点,未知模型按 32K 保守兜底 —— 管家预算随之缩到窗口的六成,本件这么长的管家对话会中途
    // 压缩(压缩记账是 note:'compact',K2 的口径就对不上)。本件钉的不是窗口,显式给 1M(修前远端兜底的同一数值)。
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${PROVIDER_PORT}`, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], contextWindow: 1000000 }],
    ...patch,
  };
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify(config, null, 2), 'utf8');
  return config;
}
// 直接写文件会和「读旧配置、规范化、写回」撞上:写回晚到就把这一份盖掉(实测 60 次里 32 次)。隔一会儿再读还在才算写上。
async function settleConfig(patch) {
  const kept = config => Object.keys(patch).every(k => JSON.stringify(config[k]) === JSON.stringify(patch[k]));
  for (let i = 0; i < 20; i++) {
    writeConfig(patch);
    const first = kept(await srv.readConfig());
    await sleep(150);
    if (first && kept(await srv.readConfig())) return;
  }
}
fs.mkdirSync(HOME, { recursive: true });
writeConfig({ stewardEnabledV1: false });

// ── HTTP 小工具 ─────────────────────────────────────────────────────────────────────────────
function token() { try { return JSON.parse(fs.readFileSync(path.join(HOME, 'runtime.json'), 'utf8')).token || ''; } catch { return ''; } }
function request(method, urlPath, body) {
  return new Promise(resolve => {
    const payload = body === undefined ? null : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port: WB_PORT, path: urlPath, method,
      headers: { 'x-wcw-token': token(), ...(payload ? { 'content-type': 'application/json' } : {}) },
    }, res => {
      let text = '';
      res.on('data', c => { text += c; });
      res.on('end', () => {
        let json = null; try { json = JSON.parse(text); } catch { json = null; }
        resolve({ status: res.statusCode, text, json, lines: text.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) });
      });
    });
    req.on('error', () => resolve({ status: 0, text: '', json: null, lines: [] }));
    if (payload) req.write(payload);
    req.end();
  });
}
function countFiles(dir) { try { return fs.readdirSync(dir).length; } catch { return -1; } }

let wb = null;
try {
  /* ═════════ (A) 开关关 ═════════ */
  console.log('── (A) 开关关 ──');
  wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WB_PORT)], {
    cwd: WB, env: { ...process.env, RUYI_HOME: HOME, WIN_CLAUDE_WORKBENCH_HOME: HOME }, windowsHide: true,
  });
  wb.stderr.on('data', d => String(d).trim() && console.error('[wb!] ' + String(d).trim()));
  let up = null;
  for (let i = 0; i < 100 && !up; i++) { await sleep(150); const r = await request('GET', '/api/status'); up = r.status === 200 ? r : null; }
  ok(!!up, 'A0 工作台起来了');

  {
    const visit = await request('POST', '/api/steward/visit', {});
    const message = await request('POST', '/api/steward/message', { message: '在吗' });
    const act = await request('POST', '/api/steward/act', { act: { kind: 'dismiss' } });
    ok(visit.status === 409 && visit.json && visit.json.error && visit.json.error.code === 'steward.disabled', `A1 开关关:visit -> 409 steward.disabled(got ${visit.status})`);
    ok(message.status === 409 && message.json && message.json.error && message.json.error.code === 'steward.disabled', `A2 开关关:message -> 409 steward.disabled(got ${message.status})`);
    ok(act.status === 409 && act.json && act.json.error && act.json.error.code === 'steward.disabled', `A3 开关关:act -> 409 steward.disabled(got ${act.status})`);
    ok(!fs.existsSync(stewardDir), 'A4 开关关:<data>/steward 目录不存在(零写入)');
    ok(!fs.existsSync(path.join(HOME, 'sessions', 'steward.json')), 'A5 开关关:不建管家会话');
    const sessions = await request('GET', '/api/sessions');
    ok(sessions.status === 200 && Array.isArray(sessions.json.sessions) && sessions.json.sessions.length === 0, 'A6 开关关:会话列表仍是空的');
  }

  /* ═════════ (B) 开关开:懒建会话 + 四个排除面 + 提示词与工具面 ═════════ */
  console.log('── (B) 开关开:管家会话与提示词 ──');
  writeConfig({});
  let firstReply = null;
  {
    const res = await request('POST', '/api/steward/message', { message: '你在看什么' });
    ok(res.status === 200, `B0 message 返回 200 NDJSON 流(got ${res.status})`);
    firstReply = res.lines.find(l => l && l.type === 'steward_reply') || null;
    ok(!!firstReply, 'B1 流末尾有一条 steward_reply 事件');
    ok(res.lines.some(l => l && l.type === 'session'), 'B1b 流形态与 /api/chat/stream 同款(session/assistant_delta/result 等既有事件照常)');
    const head = (() => { try { return JSON.parse(fs.readFileSync(path.join(HOME, 'sessions', 'steward.json'), 'utf8')); } catch { return null; } })();
    ok(head && head.kind === 'steward' && head.id === 'steward' && head.title === '如意管家',
      'B2 首次 message 懒建管家会话(固定 id steward、kind:steward、标题「如意管家」)');
    ok(head && head.permissionMode === 'steward', "B2b 管家会话的 permissionMode 是独立模式 'steward'(不进 PERMISSION_MODES)");

    const sessions = await request('GET', '/api/sessions');
    ok(sessions.json && !sessions.json.sessions.some(s => s.id === 'steward'), 'B3 排除面 1:/api/sessions 会话列表不含管家会话');
    const search = await request('GET', '/api/sessions/search?q=' + encodeURIComponent('如意管家'));
    ok(search.status === 200 && search.json && !(search.json.results || []).some(r => r.id === 'steward'), 'B4 排除面 2:113b 内容搜索不含管家会话');
    const missions = await request('GET', '/api/missions');
    ok(missions.status === 200 && !(missions.json.missions || []).some(m => m.sessionId === 'steward'), 'B5 排除面 3:13e 投影(/api/missions)不含管家会话');
    const inboxRows = (() => { try { return fs.readFileSync(inboxFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } })();
    ok(!inboxRows.some(r => r && r.sessionId === 'steward'), 'B6 排除面 4:116b 收件箱不含管家会话(否则回合自激励成环)');
  }
  {
    // 真实请求体:管家包整段替换了普通会话的身份/工具协议层,工具面只有 steward_*。
    const files = fs.readdirSync(CAPTURE).filter(f => f.endsWith('.json')).sort();
    const bodies = files.map(f => { try { return JSON.parse(fs.readFileSync(path.join(CAPTURE, f), 'utf8')); } catch { return null; } }).filter(Boolean);
    const stewardBody = bodies.find(b => Array.isArray(b.tools) && b.tools.length && b.tools.every(t => String(t.function && t.function.name).startsWith('steward_')));
    ok(!!stewardBody, 'B7 工具面:管家回合的请求体里只有 steward_* 工具(零文件/shell/桌面/联网/元工具)');
    // 116-2a 重钉:17 → 18(新增 steward_thread_permission);116-2b 重钉:18 → 19(新增 steward_thread_note);
    // 116g 重钉:19 → 20(新增 steward_missions);116h 重钉:20 → 21(新增 steward_thread_prioritize,27 号文 §3.1 116h 行)。
    // 117m-A4 重钉:26 → 27(新增 steward_thread_stop)。伴随一条更强的:请求体里【真的】有那个工具名 ——
    // 只钉个数的话,「加了一个别的工具、漏了 thread_stop」也会绿。
    // 123-M2 重钉:27 -> 33(六件定时任务 steward_schedule_*)。
    // 129b 重钉:33 -> 36(三张只读清单);129d 重钉:36 -> 40(眼睛四件);129e 重钉:40 -> 41(改线程工作目录);129f 重钉:41 -> 42(主动叫人)。
    // 67 added one bot-setup tool, 3.3 removed it with the bots: 43.
    ok(stewardBody && stewardBody.tools.length === 44, `B7b 管家回合拿到全部 44 个 steward_*(按需装载对管家强制 full;got ${stewardBody && stewardBody.tools.length})`);
    ok(stewardBody && stewardBody.tools.some(t => String(t.function && t.function.name) === 'steward_thread_stop'),
      'B7c 117m-A4:管家回合的请求体里有 steward_thread_stop(线程级停止原语真的到了模型手里)');
    const sys = stewardBody ? String((stewardBody.messages.find(m => m.role === 'system') || {}).content || '') : '';
    ok(/我是如意/.test(sys) && /永久豁免/.test(sys) && /输出契约/.test(sys), 'B8 稳定层:身份/永久豁免/输出契约都在系统提示里');
    ok(!/工具协议守则：/.test(sys) && !/当前能力：/.test(sys), 'B8b 稳定层【整段替换】普通包(不含工具协议层与能力层)');
    const firstUser = stewardBody ? String((stewardBody.messages.find(m => m.role === 'user') || {}).content || '') : '';
    ok(/我记得的关于用户的事|还没有记下/.test(firstUser), 'B9 半稳定层:记忆块在第一条 user 消息前缀里(易变内容后置)');
    // 不随消息变的纪律在系统提示里吃前缀缓存;修前它和记忆、总览拼在一起,每条消息按原价重发约 1.8k token。
    ok(/补充纪律/.test(sys) && /隐私识别模式/.test(sys) && !/补充纪律|隐私识别模式/.test(firstUser), 'B9b 固定规则在稳定层,不在 user 消息里');
    ok(/线程总览|当前没有线程/.test(firstUser) && /steward_thread_read/.test(firstUser), 'B10 到访层:线程总览 + 「更多细节用 steward_thread_read」尾句');
  }

  /* ═════════ (C) 输出契约(服务端这一条:acts 归一) ═════════ */
  console.log('── (C) 输出契约 ──');
  {
    ok(firstReply && firstReply.say === '有三条线程在跑,一条在等你。', 'C1 say 解析正确');
    ok(firstReply && firstReply.why === '来自收件箱事件与线程总览', 'C2 why 解析正确');
    ok(firstReply && Array.isArray(firstReply.acts) && firstReply.acts.length === 4, `C3 按得动的一枚不丢,按不动的不画(got ${firstReply && firstReply.acts.length})`);
    ok(firstReply && firstReply.acts.every(a => a.kind !== 'tool' || String(a.tool).startsWith('steward_')), 'C4 acts 里的 tool 只认 steward_*(file_write 那条被丢弃)');
    ok(firstReply && firstReply.acts.filter(a => a.primary).length === 1, 'C5 主动作只有一个(第一个 primary 胜出)');
    ok(firstReply && firstReply.parsed === true, 'C6 parsed:true');
  }

  /* ═════════ (G-1) 到访:确定性摘要 + 归档 ═════════ */
  console.log('── (G) 到访 ──');
  {
    const visit = await request('POST', '/api/steward/visit', { force: true });
    ok(visit.status === 200 && visit.json && visit.json.ok === true, 'G1 visit 返回 200');
    ok(visit.json && visit.json.newVisit === true, 'G2 force:true -> 新到访');
    ok(visit.json && visit.json.away && Array.isArray(visit.json.away.threads) && visit.json.away.unread.length === 0 && visit.json.spent && Number.isFinite(visit.json.spent.today), 'G3 「你不在的时候」随到访一起下发,每一部分都读得出来(170-9;由程序拼,不调模型)');
    ok(visit.json && Array.isArray(visit.json.pending), 'G4 待决列表随到访一起下发');
    // 124 还债④（40 号文 §8.5 ④）：修前这里钉的是「返回 focus」—— 服务端自己挑一条「现在这一件」。
    // 那一份与界面的 focusThreadFor 判的是同一个问题、第三档却不一样（它的行序把 dispatching 顶在
    // 「其余」之前），同一个问题两处判。现在服务端只投影事实，挑哪一条由前端那一份纯函数判，
    // 所以这条断言跟着翻面：**必须有 threads、且必须没有 focus**。
    ok(visit.json && Array.isArray(visit.json.threads) && 'visit' in visit.json,
      'G5 返回 threads 投影与 visit 时间戳');
    ok(visit.json && !('focus' in visit.json),
      'G5b 到访响应里【没有】focus —— 服务端不再替界面挑「现在这一件」（§8.5 ④）');
    // 形状的主锁在 steward-runner.static ⑥（按源码钉四个键）；这里是行为面的复核。
    // 行数一起打印：这个夹具此刻可能一条线程都没有，那样它就是空转 —— 空转要看得见，不能装绿。
    const g5rows = (visit.json && visit.json.threads) || [];
    ok(g5rows.every(row => Object.keys(row).sort().join(',') === 'sessionId,state,title,updatedAt'),
      `G5c threads 行恰好四个键 sessionId/title/state/updatedAt（本夹具此刻 ${g5rows.length} 行）`);
    ok(countFiles(visitsDir) === 1, `G6 归档文件出现在 <data>/steward/visits/(got ${countFiles(visitsDir)})`);
    const head = JSON.parse(fs.readFileSync(path.join(HOME, 'sessions', 'steward.json'), 'utf8'));
    ok(head.messageCount === 0, `G7 retention:'visit' -> 归档后管家历史清空(messageCount ${head.messageCount})`);
    const archived = JSON.parse(fs.readFileSync(path.join(visitsDir, fs.readdirSync(visitsDir)[0]), 'utf8'));
    ok(archived.schema === 1 && Array.isArray(archived.messages) && archived.messages.length >= 2, 'G8 归档文件里是完整的这次到访对话');
  }

  /* ═════════ (D-1) act 落定:dismiss 只记日志、tool 走 13g 同一实现 ═════════ */
  console.log('── (D) act 落定 ──');
  {
    const dismissed = await request('POST', '/api/steward/act', { act: { kind: 'dismiss', label: '知道了' } });
    ok(dismissed.status === 200 && dismissed.json && dismissed.json.kind === 'dismiss', 'D1 act:dismiss 只记日志');
    const opened = await request('POST', '/api/steward/act', { act: { kind: 'open_thread', sessionId: FIXED_THREAD } });
    ok(opened.status === 200 && opened.json && opened.json.sessionId === FIXED_THREAD, 'D2 act:open_thread 只回 sessionId(切换由 UI 完成)');
    const forbidden = await request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'file_write', args: {} } });
    ok(forbidden.status === 400 && forbidden.json && forbidden.json.error && forbidden.json.error.code === 'not_allowed', 'D3 act:非管家工具 -> not_allowed(动世界的工具永远进不来)');
    const memVeto = await request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_memory_veto', args: { id: 'smem_nope' } } });
    ok(memVeto.status === 200 && memVeto.json && memVeto.json.result && memVeto.json.result.error === 'not_found', 'D4 act:tool 走 13g 的同一实现(稳定信封原样回传)');
  }

  /* ═════════ (H) 熔断 ═════════ */
  console.log('── (H) 熔断 ──');
  {
    // 117m-A1 重钉(用户第六轮走查⑦「这个熔断也不对吧」):H1/H2 原来钉的是【用户消息也被小时窗挡】
    // —— 那正是用户真机上撞到的 bug(日志里两条 steward_circuit{circuit:'turns_per_hour',trigger:'user'}
    // 就是他那两句「还在正常运转吗」),同一个函数下面几行的 no_progress 却写着「用户消息永远优先」。
    // 小时窗从此只节流 trigger !== 'user' 的自主回合,H1/H2 按新纪律重钉,并补三条【更强】的伴随断言:
    //   · H1b:放行不是「假装放行」—— 模型真的被调了(capture +1);
    //   · H2b(进程内 H-3):真正该被挡的 inbox 回合仍被挡、且【确实没调模型】(原 H2 的强度搬到那里,
    //     它验的是真正的节流路径,比在用户路径上验更有意义);
    //   · H3b:停机这条熔断对用户回合仍然成立(state 带 circuit 的能力仍被真值证明,而且是原先没测过的分支)。
    const capturedBefore = countFiles(CAPTURE);
    writeConfig({ stewardMaxTurnsPerHour: 1 });
    const res = await request('POST', '/api/steward/message', { message: '再看一眼' });
    const reply = res.lines.find(l => l && l.type === 'steward_reply') || null;
    ok(reply && !reply.circuit,
      `H1 每小时回合上限=1 且本小时已跑满 -> 用户自己的 message 【不】被挡(小时窗只节流自主回合;got ${reply && JSON.stringify(reply.circuit)})`);
    ok(reply && typeof reply.say === 'string' && reply.say.length > 0, 'H1b 用户真的拿到了一句回答(不是空信封)');
    ok(countFiles(CAPTURE) > capturedBefore, 'H2 而且模型真的被调了(fake 收到新请求)—— 放行不是假装放行');
    const state = await request('GET', '/api/steward/state');
    ok(state.status === 200 && state.json && 'circuit' in state.json && !state.json.circuit,
      'H3 用户回合放行后 /api/steward/state 的 circuit 键仍在、值为空(形状不变)');
    ok(state.json && state.json.visit && state.json.turns && Number.isFinite(state.json.spent) && !('cost' in state.json) && 'lastReply' in state.json, 'H4 /api/steward/state 扩展了 visit/turns/spent(token 数)/lastReply,没有金额');
    // H3b:停机是【用户自己按的】,它对用户回合当然仍然成立 —— 「state 带 circuit」这条能力照旧被真值钉住。
    const stopped = await request('POST', '/api/steward/stop', {});
    ok(stopped.status === 200, 'H3b 停机 200');
    const capturedAfterStop = countFiles(CAPTURE);
    const res2 = await request('POST', '/api/steward/message', { message: '停机之后再说一句' });
    const reply2 = res2.lines.find(l => l && l.type === 'steward_reply') || null;
    ok(reply2 && reply2.circuit && reply2.circuit.kind === 'stopped',
      `H3b 停机后连用户消息也得 circuit:stopped(用户自己按的停机 > 用户说话;got ${reply2 && JSON.stringify(reply2.circuit)})`);
    ok(countFiles(CAPTURE) === capturedAfterStop, 'H3b 停机熔断时不再调模型(fake 没有收到新请求)');
    const state2 = await request('GET', '/api/steward/state');
    ok(state2.status === 200 && state2.json && state2.json.circuit && state2.json.circuit.kind === 'stopped', 'H3b /api/steward/state 带 circuit');
    ok((await request('POST', '/api/steward/start', {})).status === 200, 'H3b 恢复运行(后续相位不受影响)');
    writeConfig({});
  }
} finally {
  kill(wb);
  wb = null;
}
await sleep(400);

/* ═════════════════════ 进程内阶段 ═════════════════════ */
console.log('── 进程内阶段(单进程运行时,时序可判定)──');
process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME;
process.env.RUYI_HOME = HOME;
const srv = require(SERVER);
const readDecisions = () => { try { return fs.readFileSync(decisionsFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
const stewardCtx = () => ({ session: { id: 'steward', kind: 'steward', providerHistory: [] } });

try {
  // 建一条真线程(固定 id,剧本里 decide/relay 用的就是它),再手工放三条待决进它的干预日志。
  {
    const now = new Date().toISOString();
    fs.writeFileSync(path.join(HOME, 'sessions', FIXED_THREAD + '.json'), JSON.stringify({
      id: FIXED_THREAD, schemaVersion: 3, storageVersion: 2, turnSeq: 1, title: '周报-W36', summary: '上一步在等华南的表',
      pinned: false, cwd: HOME, createdAt: now, updatedAt: now, claudeSessionId: null, attachments: [],
      messageCount: 0, providerHistoryCount: 0, mission: null, missionId: FIXED_THREAD, kind: 'quick_ask',
    }, null, 2), 'utf8');
    // 存储 v2:头是提交点,两个正文文件缺失 = 头不可信(loadSession 会把它隔离成 .corrupt)。
    // 合成线程也必须把空正文写出来,否则 rename/decide 全部 not_found。
    fs.writeFileSync(path.join(HOME, 'sessions', FIXED_THREAD + '.messages.ndjson'), '', 'utf8');
    fs.writeFileSync(path.join(HOME, 'sessions', FIXED_THREAD + '.provider.ndjson'), '', 'utf8');
    const ivFile = path.join(HOME, 'sessions', FIXED_THREAD + '.interventions.ndjson');
    const putIv = (id, extra) => fs.appendFileSync(ivFile, JSON.stringify({
      id, type: 'permission', sessionId: FIXED_THREAD, status: 'pending', requestedAt: now,
      decidedAt: '', decidedBy: '', interventionVersion: 0, ...extra,
    }) + '\n', 'utf8');
    putIv('perm_default', { toolName: 'file_write', tier: 'edit' });
    putIv('perm_auto', { toolName: 'file_write', tier: 'edit' });
  }

  /* ═════════ (C-2) 非 JSON -> say 取原文 ═════════ */
  {
    const r = await srv.runStewardTurn({ trigger: 'user', message: '随便说点什么' });
    ok(r && r.ok === true && r.parsed === false && r.say === PLAIN_TEXT, `C7 非 JSON 输出 -> say 取原文、acts 空(got parsed=${r && r.parsed})`);
    ok(r && r.acts.length === 0 && r.actions.length === 0, 'C8 非 JSON 时不臆造按钮与动作');
  }

  /* ═════════ (C-3) 117y-S1:说得完 —— 700 字不裁,5000 字也不裁 ═════════ */
  // 用户第十一轮拍板②:「得保证话能说全,不要硬截,用户体验不好」。这一段是 §11.18.5 第 1、2 条,
  // 走的是【真夹具驱动的真回合】(fake-openai 子进程回放剧本 → runStewardTurn → 落盘),
  // 不是对纯函数的第二次单测(纯函数面在 unit/steward-core.test.js ④/⑤ 段)。
  {
    const r = await srv.runStewardTurn({ trigger: 'user', message: '把那件事完整讲一遍' });
    ok(r && r.ok === true && r.parsed === true, `C9 700 字回合正常收尾(got ok=${r && r.ok} parsed=${r && r.parsed})`);
    ok(r && r.say.length === 700, `C9b 700 字的 say 一个字都不少(修前会是 600;got ${r && r.say.length})`);
    ok(r && r.say === SAY_700, 'C9c 而且逐字相同 —— 不是「长度对了但内容被改写」');
    // 落盘面:结构化回执写在管家会话最后一条助手消息的 meta 上(13p stewardStampReply)。
    // 正文不在会话头里 —— 02 的布局是 <id>.json(头)+ <id>.messages.ndjson(正文,一行一条)。
    const rows = fs.readFileSync(path.join(HOME, 'sessions', 'steward.messages.ndjson'), 'utf8')
      .split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } });
    let stamped = null;
    for (let i = rows.length - 1; i >= 0; i--) { if (rows[i] && rows[i].role === 'assistant' && rows[i].steward) { stamped = rows[i].steward; break; } }
    ok(stamped && typeof stamped.say === 'string' && stamped.say.length === 700 && stamped.say === SAY_700,
      `C9d 700 字【落盘】也一个字不少(steward.messages.ndjson 上的回执 meta;got ${stamped && stamped.say && stamped.say.length})`);
  }
  {
    const r = await srv.runStewardTurn({ trigger: 'user', message: '这次你尽量长地说' });
    ok(r && r.ok === true && r.parsed === true, `C10 5000 字回合正常收尾(got ok=${r && r.ok})`);
    const say = (r && r.say) || '';
    ok(say === SAY_5000, 'C10b 5000 字回答逐字保留');
  }

  /* ═════════ (D-2) actions:降级 / 执行 / 自理清单 ═════════ */
  {
    const before = readDecisions().length;
    const r = await srv.runStewardTurn({ trigger: 'user', message: '看看那条待决' });
    const executed = (r.actions || [])[0];
    ok(executed && executed.tool === 'steward_decide' && executed.result && executed.result.error === 'propose_required',
      `D5 default 权限线程的 decide -> propose_required(got ${executed && executed.result && executed.result.error})`);
    // 2026-12-22:这里原来是一枚「允许」按钮。它走 /api/steward/act,与模型直调过同一套闸,在「每步都问」的线程上按下去还是
    // propose_required —— 按不动的按钮。现在换成「去线程里看」,用户到线程里亲自按。
    ok(r.acts.some(a => a.kind === 'open_thread' && a.sessionId === FIXED_THREAD) && !r.acts.some(a => a.tool === 'steward_decide'),
      `D6 propose_required 降级成一条按得动的 act:去线程里看(got ${JSON.stringify(r.acts).slice(0, 160)})`);
    ok(r.ok === true, 'D7 降级不算失败(回合照常返回 ok)');
    ok(readDecisions().length === before, 'D8 propose_required 不落决策日志');
  }
  {
    writeConfig({ permissionMode: 'auto' });
    const before = readDecisions().length;
    const r = await srv.runStewardTurn({ trigger: 'user', message: '这条可以放行' });
    const executed = (r.actions || [])[0];
    ok(executed && executed.result && executed.result.error !== 'propose_required',
      `D9 auto 权限线程的 decide 过档位门、进命令核心(合成待决没有活回合可投递 -> delivery_unavailable,不是被权限挡下;got ${executed && JSON.stringify(executed.result && executed.result.error || 'ok')})`);
    const renamed = (r.actions || [])[1];
    ok(renamed && renamed.tool === 'steward_thread_rename' && renamed.result && renamed.result.ok === true,
      'D10 同一回合里的写动作真的执行了(thread_rename 成功)');
    // 116-3 copy P1-1(§8.1 原则 7):actions 行带人话标签,前端的 ※ 脚注不再吐 `steward_thread_rename`
    // 这种内部标识符(它优先读 label,读不到才回落工具名)。
    ok(renamed && renamed.label === '改标题', `D10b actions 行带人话标签(got ${renamed && renamed.label})`);
    const rows = readDecisions();
    ok(rows.length > before && rows.some(r2 => r2.tool === 'steward_thread_rename' && r2.targetSessionId === FIXED_THREAD && typeof r2.permissionMode === 'string' && r2.undoRef),
      'D10b 执行后落一行决策日志(含目标线程、权限档与 undoRef)');
    writeConfig({});
  }

  /* ═════════ (E) 收件箱回合与来源校验 ═════════ */
  console.log('── (E) 收件箱回合 ──');
  let inboxTurnSeq = 0;
  {
    const events = [
      { inboxSeq: 1, kind: 'failed', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 3, at: new Date().toISOString(), payload: { summary: '节点 build 失败' }, count: 1 },
      { inboxSeq: 2, kind: 'done', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 4, at: new Date().toISOString(), payload: { summary: '另一条收工' }, count: 2 },
    ];
    const r = await srv.runStewardTurn({ trigger: 'inbox', events });
    ok(r && r.ok === true && r.trigger === 'inbox', 'E1 收件箱回合跑通');
    const rows = fs.readFileSync(path.join(HOME, 'sessions', 'steward.messages.ndjson'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    const lastUser = [...rows].reverse().find(m => m && m.role === 'user');
    inboxTurnSeq = Number(lastUser && lastUser.turnSeq) || 0;
    ok(lastUser && lastUser.meta && lastUser.meta.origin === 'inbox', 'E2 收件箱事件以一条 origin:inbox 的 user 消息注入(元数据随正文落盘)');
    ok(lastUser && /收件箱/.test(String(lastUser.content)) && /不是用户说的话/.test(String(lastUser.content)), 'E3 消息文本自己就说清了「这不是用户说的话」');
    const write = await srv.toolCall('steward_memory_write', {
      kind: 'preference', text: '用户喜欢一页纸摘要', sourceRef: { sessionId: 'steward', turnSeq: inboxTurnSeq, quote: String(lastUser && lastUser.content || '').slice(0, 12) }, // 走查 #14:带 quote(角色闸仍先于 quote 闸)
    }, stewardCtx());
    ok(write && write.ok === false && write.error === 'source_not_user',
      `E4 拿 origin:inbox 的回合当记忆来源 -> source_not_user(got ${write && write.error})`);
    const userTurn = [...rows].reverse().find(m => m && m.role === 'user' && !(m.meta && m.meta.origin === 'inbox'));
    const said = String(userTurn && userTurn.content || '').slice(0, 12);
    const write2 = await srv.toolCall('steward_memory_write', {
      // 走查 #14:写进库的话要与来源原话有共同用词 —— 这句话的措辞取自用户那一回合的原话
      kind: 'preference', text: '用户说过「' + said + '」', sourceRef: { sessionId: 'steward', turnSeq: Number(userTurn && userTurn.turnSeq) || 0, quote: said },
    }, stewardCtx());
    ok(write2 && write2.ok === true, `E5 同一会话里用户【本人】那一回合仍是合法来源(got ${write2 && write2.error})`);

  }

  /* ═════════ (F) 用户消息抢占在途收件箱回合 ═════════ */
  console.log('── (F) 抢占 ──');
  {
    const events = [{ inboxSeq: 9, kind: 'stalled', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 9, at: new Date().toISOString(), payload: { summary: '停住了' }, count: 1 }];
    const capturedBefore = countFiles(CAPTURE);
    const slow = srv.runStewardTurn({ trigger: 'inbox', events });
    // 等假端点收到慢请求再抢占，否则后面的递话回合会拿到上一条空回复。
    const deadline = Date.now() + 15000;
    while (countFiles(CAPTURE) <= capturedBefore && Date.now() < deadline) await sleep(20);
    ok(countFiles(CAPTURE) > capturedBefore, 'F0 抢占前假端点已收到收件箱请求');
    const fast = await srv.runStewardTurn({ trigger: 'user', message: '别管它了,先跟我说话' });
    const slowResult = await slow;
    ok(fast && fast.ok === true && fast.trigger === 'user', 'F1 用户回合抢占后照常跑完(用户永远优先)');
    ok(slowResult && slowResult.ok === false && slowResult.error === 'steward.cancelled',
      `F2 在途收件箱回合被就地取消(got ${slowResult && slowResult.error})`);
    const state = await srv.StewardHooks.runnerState(srv.normalizeConfig(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'))).config);
    ok(state && state.queued >= 1, `F3 被抢占那批事件重排进队列不丢(queued=${state && state.queued})`);
  }

  /* ═════════ (D-3) 自理清单:relay 未勾选 -> 只提议 ═════════ */
  {
    // 136:relay 的【默认值】翻成开了(01-config 默认表;用户 2026-09-23 拍板「更省心」),但「没勾就只
    // 提议」这道闸本身一字未变 —— 本段显式把 relay 关上,钉的仍是那道闸。跑完复位,不污染后面的段。
    // 2026-12-22:失败重试在 default 档也自动做了,它起的回合会吃掉假模型的下一条剧本;这一段只钉 relay 与 retry 两个勾,所以把 retry 也关上。
    await settleConfig({ stewardAutoActions: { retry: false, resume: null, relay: false, newThread: true, answer: false, continueUnfinished: true, schedule: true } });   // 写全:少一格就等不到「配置已生效」,白等几秒,剧本次序会被收件箱排空挤乱
    // 失败自动重试只碰交给管家的线程(13p ③a)。
    await srv.updateSessionMeta(FIXED_THREAD, { stewardWatch: true });
    const events = [{ inboxSeq: 20, kind: 'failed', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 20, at: new Date().toISOString(), payload: { summary: '又失败了' }, count: 1 }];
    const r = await srv.runStewardTurn({ trigger: 'inbox', events });
    // 116-2b 重钉:自理动作(确定性处置)排在【模型 actions 之前】,故不能再按下标 0 取模型那条。
    // 断言本意一字未改 —— 找的仍是「模型提的 thread_continue 被自理清单 relay 那道闸挡下」这一条。
    const executed = (r.actions || []).find(a => a && a.result && a.result.reason === 'self_serve_off');
    ok(executed && executed.tool === 'steward_thread_continue' && executed.result && executed.result.error === 'propose_required' && executed.result.reason === 'self_serve_off',
      `D11 自理清单里 relay 未勾选 -> 无人值守回合的递话只提议(got ${executed && executed.result && executed.result.error})`);
    // 116-2b 追加:同一批里工作台自己那条确定性重试,被「失败自动重试」没勾选挡下。
    const selfServed = (r.actions || []).find(a => a && a.auto === true);
    ok(selfServed && selfServed.tool === 'steward_thread_continue' && selfServed.args.message === '继续'
      && selfServed.result && selfServed.result.reason === 'self_serve_gate',
      `D11b 「失败自动重试」没勾选 -> 自理重试只提议(got ${selfServed && selfServed.result && selfServed.result.reason})`);
    ok(r.acts.some(a => a.tool === 'steward_thread_continue' && a.label === '接着办'), 'D12 自理清单挡下的 action 同样降级成一条按钮');
    writeConfig({});
  }

  /* ═════════ (G-2) 到访:静默判定与预算重置 ═════════ */
  {
    const notNew = await srv.stewardVisit({});
    ok(notNew && notNew.ok === true && notNew.newVisit === false, 'G9 刚活动过(未静默 60 分钟)-> 不是新到访,只回当前状态');
    const forced = await srv.stewardVisit({ force: true });
    ok(forced && forced.newVisit === true && countFiles(visitsDir) >= 2, `G10 force -> 又一个归档文件(got ${countFiles(visitsDir)})`);
    const pendingStill = (forced.pending || []).some(p => p.sessionId === FIXED_THREAD);
    ok(pendingStill, 'G11 到访清空对话,但待决仍在(待决持久化,重开必现)');
  }

  /* ═════════ (K) 记账口径 ═════════ */
  console.log('── (K) 记账 ──');
  {
    const usageDir = path.join(HOME, 'usage');
    const rows = (fs.existsSync(usageDir) ? fs.readdirSync(usageDir) : [])
      .filter(f => f.endsWith('.jsonl'))
      .flatMap(f => fs.readFileSync(path.join(usageDir, f), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }))
      .filter(Boolean);
    const stewardRows = rows.filter(r => r.sessionId === 'steward');
    ok(stewardRows.length > 0, `K1 管家回合进了用量台账(got ${stewardRows.length} 行)`);
    ok(stewardRows.every(r => r.kind === 'aux' && r.note === 'steward'),
      "K2 管家回合一律 kind:'aux' + note:'steward'(不是用户的聊天回合)");
    ok(rows.filter(r => r.sessionId === FIXED_THREAD).every(r => r.note !== 'steward'),
      'K3 线程自己的回合不带 steward 记号(管家开销与线程开销分得开)');
  }

  /* ═════════ (H-2) 无进展熔断 ═════════ */
  {
    // 前面的相位已经跑掉十几个回合,先把每小时上限抬高 —— 否则「回合上限」会抢在「无进展」之前命中,
    // 这一相位测的就不再是无进展那条闸了。此后的相位都不测回合上限,故不再调回 12。
    await settleConfig({ stewardMaxTurnsPerHour: 100 });
    // 剧本已钳到末条 CONTRACT_MIN(零 acts 零 actions)= 连续零进展。第 5 次之后退避。
    let lastResult = null;
    for (let i = 0; i < 6; i++) {
      lastResult = await srv.runStewardTurn({ trigger: 'inbox', events: [{ inboxSeq: 100 + i, kind: 'done', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 100 + i, at: new Date().toISOString(), payload: { summary: '收工' }, count: 1 }] });
      if (lastResult && lastResult.circuit) break;
    }
    ok(lastResult && lastResult.ok === true && !lastResult.circuit,
      'H5 连续 6 批无需动作的通知不停止后续监工');
    const afterUser = await srv.runStewardTurn({ trigger: 'user', message: '你还在吗' });
    ok(afterUser && afterUser.ok === true && !afterUser.circuit, 'H6 用户消息永远优先:一说话就解除无进展退避');
  }

  /* ═════════ (H-3) 117m-A1:小时窗只节流自主回合 ═════════ */
  {
    // 前面的相位已经跑掉几十个回合,窗口里必然满。把上限压到 1 → 小时窗必然打满。
    writeConfig({ stewardMaxTurnsPerHour: 1 });
    const capturedBefore = countFiles(CAPTURE);
    const inboxEvent = i => ({ inboxSeq: 900 + i, kind: 'done', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 900 + i, at: new Date().toISOString(), payload: { summary: '收工' }, count: 1 });
    const blocked = await srv.runStewardTurn({ trigger: 'inbox', events: [inboxEvent(1)] });
    ok(blocked && blocked.circuit && blocked.circuit.kind === 'turns_per_hour',
      `H7 小时窗打满 -> trigger:'inbox' 的自主回合【仍被挡】(got ${blocked && JSON.stringify(blocked.circuit)})`);
    ok(countFiles(CAPTURE) === capturedBefore, 'H7b 被挡的自主回合确实没调模型(原 H2 的强度搬到真正该被挡的这条路径上)');
    ok(blocked && typeof blocked.say === 'string' && /设置/.test(blocked.say) && /管家/.test(blocked.say) && /每小时/.test(blocked.say),
      `H7c 挡下自主回合那句话告诉用户去哪儿调(带「设置·管家页 / 每小时最多回合数」);got ${blocked && JSON.stringify(blocked.say)}`);
    ok(blocked && /不受这条限制/.test(String(blocked.say)), 'H7d 并且说清楚「你随时可以直接跟我说话」—— 别让用户以为自己也被锁了');
    const passed = await srv.runStewardTurn({ trigger: 'user', message: '还在正常运转吗' });
    ok(passed && passed.ok === true && !passed.circuit,
      `H8 同一时刻 trigger:'user' 【放行】(小时窗不是用户的说话额度;got ${passed && JSON.stringify(passed.circuit)})`);
    ok(countFiles(CAPTURE) > capturedBefore, 'H8b 用户那一句真的调了模型');
    // 纯函数真值表(不经回合运行器,判据本身逐条钉死)。
    const cfg = srv.normalizeConfig(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'))).config;
    const asUser = await srv.stewardCircuitCheck(cfg, 'user');
    const asInbox = await srv.stewardCircuitCheck(cfg, 'inbox');
    const asOther = await srv.stewardCircuitCheck(cfg, 'timer');
    ok(asUser === null, `H9 stewardCircuitCheck(cfg,'user') === null(小时窗对用户不生效;got ${JSON.stringify(asUser)})`);
    ok(asInbox && asInbox.kind === 'turns_per_hour' && asInbox.limit === 1, 'H9b stewardCircuitCheck(cfg,\'inbox\') 命中 turns_per_hour 且回报 limit');
    ok(asOther && asOther.kind === 'turns_per_hour', "H9c 未知 trigger(非 'user')按【自主回合】处理 —— 白名单式放行,新调用面不会误当成用户");
    writeConfig({ stewardMaxTurnsPerHour: 100 });
  }

  /* ═════════ (L) 125-P1:失败说得出原因 ═════════ */
  // 放在【最后】而不是插在 (E) 里:这一段要自己跑两发收件箱回合,而收件箱回合会动无进展计数、
  // 小时窗与该目标的自理 attempts —— 插在中间会把 (F) 抢占与 (D-3) 自理清单那几条的前提悄悄改掉
  // (第一版就是这么红的:E 全绿,F2/F3/D11/D12 无辜转红)。夹具里「我这一段借了全局状态」这件事,
  // 要么还回去,要么排到没人再用它之后。
  {
    writeConfig({ stewardMaxTurnsPerHour: 100 });
    // ── 125-P1(42 号文 §1 ②):失败的原因与下一步,由工作台给,不由模型编 ──────────────────
    // 判的是【真的喂进模型的那条消息】(origin:inbox 的 user 消息正文),不是某个中间函数的返回值。
    const explained = await srv.runStewardTurn({ trigger: 'inbox', events: [{
      inboxSeq: 31, kind: 'failed', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 31,
      at: new Date().toISOString(), payload: { summary: '会话第 31 回合失败', errorClass: 'idle_timeout' }, count: 1,
    }] });
    ok(explained && explained.ok === true, `E6 带 errorClass 的收件箱回合跑通(got ${explained && explained.error})`);
    const rows2 = fs.readFileSync(path.join(HOME, 'sessions', 'steward.messages.ndjson'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    const injected = String(([...rows2].reverse().find(m => m && m.role === 'user' && m.meta && m.meta.origin === 'inbox') || {}).content || '');
    ok(injected.includes(srv.ERROR_CLASSES.idle_timeout.zh), `E7 事件行带上人话原因(逐字来自 ERROR_CLASSES;实得 ${JSON.stringify(injected.slice(-160))})`);
    ok(injected.includes('下一步:' + srv.ERROR_CLASSES.idle_timeout.next), 'E8 连「下一步」一起给 —— 修前这半句模型根本看不见');
    ok(!injected.includes('idle_timeout'), 'E9 裸机器词不再进模型的回合层(它留在 payload 里,给去重与取证用)');

    const unknown = await srv.runStewardTurn({ trigger: 'inbox', events: [{
      inboxSeq: 32, kind: 'failed', sessionId: FIXED_THREAD, missionId: FIXED_THREAD, seq: 32,
      at: new Date().toISOString(), payload: { summary: '会话第 32 回合失败', errorClass: 'totally_made_up' }, count: 1,
    }] });
    ok(unknown && unknown.ok === true, `E10 表里没有的类照样跑通(got ${unknown && unknown.error})`);
    const rows3 = fs.readFileSync(path.join(HOME, 'sessions', 'steward.messages.ndjson'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
    const injected2 = String(([...rows3].reverse().find(m => m && m.role === 'user' && m.meta && m.meta.origin === 'inbox') || {}).content || '');
    ok(injected2.includes('未知类别(totally_made_up)'),
      `E11 查不到就如实说未知并带上原词 —— 宁可说不知道,也不编一个听起来像那么回事的原因(实得 ${JSON.stringify(injected2.slice(-120))})`);
  }
  /* ═════════ (I) 上下文预算分叉 ═════════ */
  console.log('── (I) 预算分叉 ──');
  {
    const config = srv.normalizeConfig(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'))).config;
    const session = { id: 'steward', kind: 'steward' };
    const big = srv.stewardContextBudget(session, config, 1000000);
    const small = srv.stewardContextBudget(session, config, 50000);
    ok(big === Math.round(1000000 * 0.6), `I1 模型窗口够大时预算 = stewardContextBudgetTokens × 60%(got ${big})`);
    ok(small === Math.round(50000 * 0.6), `I2 模型窗口更小时取小值 × 60%(got ${small})`);
    // 136(用户 2026-09-23「上下文太紧」):触发线系数可配。这里直传 raw 键值(不走 normalize),
    // 顺便钉住 13o 那道「防旁路」的再夹。
    ok(srv.stewardContextBudget(session, { ...config, stewardContextBudgetRatio: 0.9 }, 1000000) === Math.round(1000000 * 0.9),
      `I5 136 系数可配:0.9 → ${Math.round(1000000 * 0.9)}(got ${srv.stewardContextBudget(session, { ...config, stewardContextBudgetRatio: 0.9 }, 1000000)})`);
    ok(srv.stewardContextBudget(session, { ...config, stewardContextBudgetRatio: 0.01 }, 1000000) === Math.round(1000000 * 0.3),
      'I6 136 系数越界低,夹到下限 0.3(不经过 normalize 也守得住)');
    ok(typeof srv.StewardHooks.contextBudget === 'function' && typeof srv.StewardHooks.visitNotesPrompt === 'function',
      'I3 分叉经 StewardHooks 挂接(10-context-governance 不认识 13h)');
    ok(/交接笔记|已经做出的决定/.test(String(srv.StewardHooks.visitNotesPrompt(config))), 'I4 到访内 L2 压缩用 steward.visitNotes 摘要 prompt');
  }

  /* ═════════ (J) CLI 引擎主端点 ═════════ */
  console.log('── (J) 引擎守卫 ──');
  {
    writeConfig({ activeProvider: '', agentCliType: 'claude', stewardProviderId: '', stewardMaxTurnsPerHour: 100 });
    const resolved = srv.stewardResolveRoute(srv.normalizeConfig(JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8'))).config);
    ok(resolved && resolved.ok === false && resolved.error === 'steward.unsupported_engine', 'J1 主端点是 Claude CLI -> stewardResolveRoute 稳定信封');
    const r = await srv.runStewardTurn({ trigger: 'user', message: '在吗' });
    ok(r && r.ok === false && r.error === 'steward.unsupported_engine', `J2 回合入口同样 fail-closed(got ${r && r.error})`);
    writeConfig({ stewardMaxTurnsPerHour: 100 });
  }

  /* ═════════ (G-3) 116-3 P0-6:到访归档与在途回合的互斥 ═════════ */
  // 修前:stewardVisit 全文不读 stewardRunnerRuntime.inflight,所以 POST /api/steward/visit 可以和一个
  // 在途 runStewardTurn 并发跑。两边各自 loadSession 拿到【不同的一份内存快照】,saveSession 的串行链
  // 只保证落盘不交错、不合并快照 —— 谁排在后面谁整份覆盖。后果是归档件与活会话里同一条回复双双消失,
  // 或者已归档的旧消息被复活。修后:归档前等在途回合收尾,等不到就 steward.busy(不归档、不重置到访)。
  {
    writeConfig({ stewardMaxTurnsPerHour: 100, stewardConversationRetention: 'visit' });
    const liveText = () => { try { return fs.readFileSync(path.join(HOME, 'sessions', 'steward.messages.ndjson'), 'utf8'); } catch { return ''; } };
    const archivedText = () => (fs.existsSync(visitsDir) ? fs.readdirSync(visitsDir) : [])
      .map(f => { try { return fs.readFileSync(path.join(visitsDir, f), 'utf8'); } catch { return ''; } }).join('\n');
    const countIn = (text, needle) => text.split(needle).length - 1;

    // 先落一个锚点回合,再 force 一次到访把它归档掉 —— 之后活会话里【不该】再有这句话。
    await srv.runStewardTurn({ trigger: 'user', message: '锚点消息-P06' });
    await srv.stewardVisit({ force: true });
    ok(!liveText().includes('锚点消息-P06'), 'G12 前置:锚点回合已经被归档,活会话里没有它了');

    // 并发:一个在途回合 + 一次强制到访。sleep 让回合先把 inflight 挂上(它要先过熔断与会话装载)。
    const turn = srv.runStewardTurn({ trigger: 'user', message: '并发消息-P06' });
    await sleep(120);
    const visit = await srv.stewardVisit({ force: true });
    const turnResult = await turn;
    ok(turnResult && turnResult.ok === true, `G13 并发的用户回合照常跑完(got ${turnResult && (turnResult.error || 'ok')})`);
    ok(visit && (visit.ok === true || visit.error === 'steward.busy'),
      `G14 到访要么等到回合收尾再归档、要么如实回 steward.busy(got ${visit && (visit.error || 'ok')})`);

    const inLive = countIn(liveText(), '并发消息-P06');
    const inArchive = countIn(archivedText(), '并发消息-P06');
    ok(inLive + inArchive >= 1, `G15 并发写的那条消息没丢(活会话 ${inLive} 处 / 归档 ${inArchive} 处)`);
    ok(inLive + inArchive === 1, `G16 也没有被写进两个地方(总共 ${inLive + inArchive} 处)`);
    ok(!liveText().includes('锚点消息-P06'),
      'G17 已归档的旧消息没有被在途回合的陈旧快照复活(修前这里会把整段历史盖回活会话)');
  }

  /* ═════════ (G-4) 116-3 P2-14:归档失败不推进到访时间戳 ═════════ */
  // 修前 `archive = await stewardArchiveConversation(...).catch(() => ({...}))` 把写文件失败吞成
  // 「归档成功的新到访」:紧接着的时间戳重置照常执行,于是基于 stewardVisitIdleMinutes(默认 60 分钟)
  // 的下一次自动到访要再等一整个静默窗口才重试,期间没有任何错误呈现给用户。
  // 故障注入:把 <data>/steward/visits 这个【目录】换成一个同名文件 —— 归档时的 mkdir 直接抛。
  {
    writeConfig({ stewardMaxTurnsPerHour: 100, stewardConversationRetention: 'visit' });
    await srv.runStewardTurn({ trigger: 'user', message: '归档失败演练的锚点' });
    const before = await srv.stewardVisit({});           // 不强制:只读当前到访状态
    fs.rmSync(visitsDir, { recursive: true, force: true });
    fs.writeFileSync(visitsDir, 'not a directory', 'utf8');   // 同名文件 -> mkdir 必抛
    const failed = await srv.stewardVisit({ force: true });
    ok(failed && failed.ok === true && failed.archive && typeof failed.archive.error === 'string' && failed.archive.error,
      `G18 归档失败如实回 archive.error(修前静默吞掉;got ${failed && failed.archive && JSON.stringify(failed.archive.error)})`);
    ok(failed && failed.newVisit === false,
      `G19 归档没成 -> 这次到访不算真的开始(newVisit:false;got ${failed && failed.newVisit})`);
    ok(failed && failed.visit && failed.visit.startedAt === before.visit.startedAt,
      `G20 到访时间戳没被推进(下一次调用可以立刻重试,不必再等一个静默窗口;got ${failed && failed.visit && failed.visit.startedAt})`);

    fs.rmSync(visitsDir, { force: true });               // 拿掉故障,证明它只是被推迟不是被丢掉
    const retried = await srv.stewardVisit({ force: true });
    ok(retried && retried.newVisit === true && retried.archive && !retried.archive.error && retried.archive.archived > 0,
      `G21 故障排除后立刻重试成功(归档 ${retried && retried.archive && retried.archive.archived} 条)`);
  }

  /* ═════════ (B-2) 定时任务关着:工具照带 —— 用户开口要排一件事,管家当场打开开关就能接着建(2026-12-22 真模型走查:不带的话它打开了也建不成)═════════ */
  {
    await settleConfig({ schedulerEnabledV1: false, stewardMaxTurnsPerHour: 100 });
    const from = new Set(fs.readdirSync(CAPTURE));
    await srv.runStewardTurn({ trigger: 'user', message: '在吗' });
    const body = fs.readdirSync(CAPTURE).filter(f => f.endsWith('.json') && !from.has(f)).map(f => JSON.parse(fs.readFileSync(path.join(CAPTURE, f), 'utf8'))).find(b => Array.isArray(b.tools) && b.tools.length);
    const names = (body ? body.tools : []).map(t => t.function.name);
    ok(names.length === 44 && names.includes('steward_schedule_create'), `B11 关着时工具一件不少(got ${names.length})`);
    ok(body && /定时任务和提醒功能现在关着/.test(body.messages[0].content), 'B12 系统提示照样说明它关着、怎么打开');
    const catalog = await srv.StewardHooks.selfStatus({ section: 'capabilities', tool: 'steward_schedule_create' }, { session: { id: 'steward', kind: 'steward' } });
    ok(/定时任务功能关着/.test(JSON.stringify(catalog)), `B13 能力目录仍给出原因(got ${JSON.stringify(catalog).slice(0, 200)})`);
  }

  /* ═════════ (A-2) 开关关时回合入口零副作用 ═════════ */
  {
    writeConfig({ stewardEnabledV1: false, stewardMaxTurnsPerHour: 100 });
    const r = await srv.runStewardTurn({ trigger: 'user', message: '在吗' });
    ok(r && r.ok === false && r.error === 'steward.disabled', 'A7 开关关:runStewardTurn 直接 steward.disabled');
    const v = await srv.stewardVisit({ force: true });
    ok(v && v.ok === false && v.error === 'steward.disabled', 'A8 开关关:stewardVisit 直接 steward.disabled(不建归档)');
    writeConfig({ stewardMaxTurnsPerHour: 100 });
  }
} finally {
  kill(fake);
}

console.log('');
if (fail) { console.log(`STEWARD RUNNER E2E: ${fail} FAILURE(S)`); process.exit(1); }
console.log('STEWARD RUNNER E2E: ALL PASS');
process.exit(0);
})();
