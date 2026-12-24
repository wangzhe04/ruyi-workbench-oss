'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
/*
 * E2E: Steer 双引擎 —— 对话与工作流 Claude 节点都通过 stream-json stdin 即时注入。
 *
 *  A 段 对话·Claude interactive 全路径:fake-claude 'steer' 剧本(慢滴正文留窗口)→ POST /api/steer
 *     → 断言:①响应 injected:true;②fake 捕获的第二条 stdin user envelope 内容恰为 '[用户插话] <text>'
 *     (注入纪律:前缀只能服务端加);③流事件含 steered;④会话正文持久化 steered:true(静态重渲染不丢);
 *     ⑤每回合计数上限 12(第 13 条被拒)。
 *  B 段 分流纪律:AskUser 提问挂起中 steer 被拒('请先回答当前提问',防插话被误收为答案);回答后
 *     该特定拒绝消失(放行或回合已结束均可,唯独不能再是"提问挂起"拒)。
 *  C 段 print 模式拒绝:engineMode=print 的 Claude 回合 steer → 人话错误(无 stdin 通道)。
 *  D 段 工作台·Claude 节点实时插话:DAG claude 节点 c1 + openai 下游 o2。steer_node c1 进入实时队列，
 *     fake Claude 回传插话文本，c1 progressLog 留下投递里程碑。
 *  S 段 静态锁:reg kind / 路由分派 / 分流函数 / 工作流实时输入 / 前端去门 / i18n 双键。
 *
 * Run: node dev-harness/steering-claude.e2e.js
 */
const { killOwnTree } = require('./lib/kill-own-tree'); // 128c:只杀自己的树(核创建时间),取代 taskkill /T
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { getFreePort } = require('./free-port.js');
const { readFrontendSrc } = require('./read-frontend-src.js');
const { fixture: composerFixture } = require('./lib/composer-race-fixture.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const SERVER = path.join(WB, 'app', 'server.js');
const FAKE_CLAUDE = path.join(WB, 'tools', 'fake-claude.js');
const HOME = path.join(os.tmpdir(), 'ruyi-steering-claude');
const CAPS = path.join(HOME, 'caps');
const STEER_CAPTURE = path.join(HOME, 'steer-capture.jsonl');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (v, label) => { if (v) console.log('PASS ' + label); else { failures++; console.error('FAIL ' + label); } };
function kill(p) { if (p && p.pid) try { killOwnTree(p); } catch {} }
// 服务器把 {ok:false,error:'str'} 规范成 {error:{code,message}} 包络 —— 两种形状都取文本。
const errText = v => typeof v === 'string' ? v : String(v && (v.message || v.code) || '');

function get(port, p, headers = {}) {
  return new Promise(resolve => {
    const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 4000, headers }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } });
    });
    r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); });
  });
}
function post(port, p, body, headers = {}) {
  return new Promise(resolve => {
    const raw = JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', timeout: 15000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), ...headers } }, res => {
      let b = ''; res.on('data', c => b += c); res.on('end', () => { try { resolve({ status: res.statusCode, ...(JSON.parse(b) || {}) }); } catch { resolve({ status: res.statusCode }); } });
    });
    r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); });
    r.write(raw); r.end();
  });
}
// 流式回合:返回 { events, done } —— 调用方可在流进行中并发操作(如发 steer)。
function streamChat(port, payload) {
  const events = [];
  const done = new Promise((resolve, reject) => {
    const raw = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', timeout: 90000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
      let buf = '';
      res.on('data', c => { buf += c; let nl; while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); if (line.trim()) { try { events.push(JSON.parse(line)); } catch { /* ignore */ } } } });
      res.on('end', () => { if (buf.trim()) { try { events.push(JSON.parse(buf)); } catch { /* ignore */ } } resolve(events); });
    });
    req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('stream timeout')); });
    req.write(raw); req.end();
  });
  return { events, done };
}
async function up(port) { // 117q:预算 50×120ms=6s 小于本机冷启动实测 4.6-6.3s,是「FAIL workbench up」假红的根(30 号文 P1-31)
  for (let i = 0; i < 300; i++) { if (await get(port, '/health')) return true; await sleep(120); } return false; }
async function getToken(port) {
  const html = await new Promise(resolve => http.get({ host: '127.0.0.1', port, path: '/' }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve(b)); }));
  return (html.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1] || '';
}

(async () => {
  // ───────────────── S 段: 静态锁 ─────────────────
  console.log('── S 段: 静态锁(后端分派 + 前端去门 + i18n 双键) ──');
  const src = fs.readFileSync(SERVER, 'utf8');
  const app = readFrontendSrc();
  const net = fs.readFileSync(path.join(WB, 'app', 'public', 'js', 'net.js'), 'utf8');
  const zh = fs.readFileSync(path.join(WB, 'app', 'public', 'locales', 'zh-CN.json'), 'utf8');
  const en = fs.readFileSync(path.join(WB, 'app', 'public', 'locales', 'en-US.json'), 'utf8');
  ok(/kind: 'claude' \}/.test(src) || /kind: 'claude',/.test(src) || /kind: 'claude'$/.test(src.trim()) || src.includes("kind: 'claude'"), 'S1 claude 引擎 reg 带 kind 标记(/api/steer 分派依据)');
  ok(src.includes("reg.kind === 'claude'"), 'S2 /api/steer 按引擎分派 claude 分支在');
  ok(src.includes('hasPendingQuestionForSession'), 'S3 提问挂起分流函数在(防插话误收为答案)');
  ok(src.includes("'--input-format', 'stream-json'") && src.includes('drainSteers'), 'S4 Claude 工作流节点持续输入与插话 drain 在');
  ok(src.includes('nodeDeliveryEligibility(live.run, nodeId, { allowClaude: true })'), 'S5 steer_node 为 Claude 工作流节点开启实时投递');
  ok(!app.includes('if (isProviderMode()) return steerPrompt(overrideText); return;'), 'S6 前端 sendPrompt 引擎静默门已去');
  ok(app.includes('r.injected') && app.includes("t('toast.steerInjected')") && app.includes("t('toast.steerQueued')"), 'S7 前端 toast 区分即时/下步生效(50c i18n:toast.steerInjected/Queued)');
  ok(!app.includes("isClaudeNode ? t('workflow.steerDeferred')"), 'S8 工作台 Claude 节点不再显示延迟插话');
  ok(zh.includes('"workflow.steer"') && en.includes('"workflow.steer"'), 'S9 i18n 双语通用 steer 键同交');
  // 116-2b 重钉锚点:插话判定整段零行为抽出成 steerSessionCore(13b,路由体只剩 body 解析与两种应答
  // 形态的翻译),故顺序锁改从核心函数开头切片。判据本意一字未改 —— 仍是「kimi-acp → claude →
  // 通用 fallthrough」这条分派顺序,只是它现在住在核心里。
  const steerRouteSrc = src.slice(src.indexOf('async function steerSessionCore'), src.indexOf('async function steerSessionCore') + 12000);
  ok(steerRouteSrc.indexOf("reg.kind === 'kimi-acp'") > 0
    && steerRouteSrc.indexOf("reg.kind === 'kimi-acp'") < steerRouteSrc.indexOf("reg.kind === 'claude'")
    && steerRouteSrc.indexOf("reg.kind === 'claude'") < steerRouteSrc.indexOf("steerRefusal('engineUnsupported')"),
  'S10 Kimi ACP/Claude 分派均先于通用 fallthrough(不再一刀切)');
  // ── 124 真机 bug（用户 2026-09-15：「回合结束后新发送东西，却显示插话且插话失败」）────────
  // 三层各钉一条。根因是第三条：**发送门的信念会过期，而且没有自纠正。**
  //
  // ① 拒绝理由要有稳定码。修前全是遗留字符串，00-boot 的 normalizeApiErrorPayload 一律派兜底码
  //    api.request_failed，前端 apiErrText 码优先 → 屏幕上只剩「请求失败。」。服务端说的
  //    「当前 Kimi 回合正在收尾，请作为下一条消息发送」把该怎么做都写了，却被吞掉。
  const steerCoreSrc = src.slice(src.indexOf('async function steerSessionCore'), src.indexOf('async function steerSessionCore') + 12000);
  ok(src.includes("noLiveTurn: { code: 'steer.no_live_turn'") && src.includes("kimiSettling: { code: 'steer.kimi_settling'"),
    'S31 插话拒绝理由有稳定码表 STEER_REFUSAL（no_live_turn / kimi_settling 两条至少在）');
  ok(!/error: '[^']+' \} \};/.test(steerCoreSrc.slice(0, steerCoreSrc.indexOf('\n}\n'))),
    'S32 steerSessionCore 里不再有遗留字符串错误（每一处拒绝都走 steerRefusal，否则真原因会被归一抹平）');
  // ② 服务端权威：回合已经结束时，前端不许把用户的话卡在框里 —— 当新回合发出去。
  //    判据是【码】不是中文句子（38 号文 §7 ④ 已裁决不搞关键词表）。
  ok(app.includes("if (r.channel === 'turn') {") && app.includes('skipSteer: true'),
    'S33 服务端说这条线程其实空着 → 作废信念、按普通回合重发（skipSteer 防来回弹跳）');
  ok(!/steerFail[\s\S]{0,400}进行中的回合/.test(app),
    'S34 兜底不靠匹配中文句子');
  // ③ 根因：state.sessionRelay 全仓只有一个写入口（session-experience 的 captureLiveTurn，跟着
  //    GET /api/sessions/:id 回来），而推送驱动的重取 pushLiveTurn 在【本页自己跑流】期间被门掉
  //    （!activeTurns.has(id) && !state.streaming）—— thread.done 恰在这一刻到达，没人接。
  //    于是回合结束后快照永远停在 'steer'，之后每一句话都被路由到 /api/steer。
  //    修法：本页那条流的 finally 里当场作废这条会话的快照，并让按钮在同一拍回到「发送」。
  ok(/activeTurns\.delete\(turnSessionId\);[\s\S]{0,1600}state\.sessionRelay = null;/.test(app),
    'S35 回合末作废 relay 快照（根因：信念的依据没了就不许继续用）');
  ok(/state\.sessionRelay = null;[\s\S]{0,600}updateSendBtn\(\);/.test(app),
    'S36 作废之后同一拍刷新发送键（否则按钮还写着「插话」，直到用户再敲一个字）');
  // Exercise the presenter so its raw-payload filtering can evolve independently.
  const presenterModule = fs.readFileSync(path.join(WB, 'app/public/js/api-error-i18n.js'));
  const { createApiErrorPresenter } = await import('data:text/javascript;base64,' + presenterModule.toString('base64'));
  const present = createApiErrorPresenter({ t: key => key, apiErrorInfo: error => error,
    rawApiErrText: () => '', privacyFailure: () => null });
  const friendly = 'Kimi is finishing; send it as the next message';
  ok(present({ code: 'api.request_failed', message: friendly }) === friendly
    && present({ code: 'api.request_failed', message: '{"nested":true}' }) === 'error.api.unreadableResponse',
  'S37 preserves actionable server messages and hides raw response payloads');
  // 50-fix:三态按钮(用户报告"流式中输入后还是停止,不会变成 Steer")
  ok(app.includes('function updateSendBtn()'), 'S11 updateSendBtn 三态函数在(发送/插话/停止)');
  // 117s-G：插话态不再只看「本页自己在流式」(state.streaming)，改看 live = 本页在流 或 服务端说这条会话有别处起的活回合
  // (state.sessionRelay)。钉的事实不变：有活回合 + 有文本 → 插话；行为层由 classic-window-live-steer.e2e H3 在真浏览器里钉。
  ok(/const steer = live && hasText/.test(app) && /const live = /.test(app.slice(app.indexOf('function updateSendBtn()'), app.indexOf('function updateSendBtn()') + 900)),
    'S12 流式+有文本 → 插话态判定在');
  ok(app.includes("iconTextBtn(btn, 'send', t('chat.steer'))"), 'S13 插话态按钮文案走 chat.steer');
  ok(/ta\.addEventListener\('input'.*updateSendBtn\(\)/.test(app.replace(/\n/g, ' ')) || app.includes("} updateSendBtn(); }); // 50-fix"), 'S14 input 事件即时切换插话/停止');
  ok(zh.includes('"chat.steer"') && en.includes('"chat.steer"') && zh.includes('"chat.steerHint"') && en.includes('"chat.steerHint"'), 'S15 i18n 双语键同交(chat.steer/chat.steerHint)');
  // 跑完整 runtime 的实际插话成功路径；公共草稿 helper 的提取不改变按钮行为。
  const composer = composerFixture();
  composer.runtime.activeTurns.set('A', { engine: 'claude', claudeInteractive: true });
  composer.state.streaming = true;
  const sendingSteer = composer.send('发送的插话');
  composer.response.resolve({ ok: true, injected: true });
  await sendingSteer;
  const clearedBySteer = composer.calls[0]?.say === true && composer.nodes.promptInput.value === '';
  await composer.nodes.sendBtn.onclick({ detail: 1 });   // 双击「插话」的第二下落在同一枚按钮上:不停
  const doubleClickKept = composer.calls.length === 1;
  await composer.nodes.sendBtn.onclick({ detail: 0 });
  ok(clearedBySteer && doubleClickKept && composer.calls[1]?.url === '/api/stop',
  'S16 steerPrompt 清空输入后按钮回落停止(双击的第二下不算)');
  const editedComposer = composerFixture();
  editedComposer.runtime.activeTurns.set('A', { engine: 'claude', claudeInteractive: true });
  editedComposer.state.streaming = true;
  const editingSteer = editedComposer.send('已经递出的插话');
  editedComposer.nodes.promptInput.value = '请求期间写的新草稿';
  editedComposer.response.resolve({ ok: true, injected: true });
  await editingSteer;
  const keptDraft = editedComposer.nodes.promptInput.value === '请求期间写的新草稿';
  await editedComposer.nodes.sendBtn.onclick();
  ok(keptDraft && editedComposer.calls[1]?.say === true
    && editedComposer.calls[1].body.message === '请求期间写的新草稿',
  'S16b 插话请求期间编辑的新草稿保留，按钮仍能把新草稿递为插话');
  // 50-fix(Steer 双消息):回声去重不限时(provider drain 可远超旧 15s 窗)
  ok(!app.includes('now - s.ts < 15000'), 'S17 steered 回声去重无 15s 窗(不限时文本队列)');
  ok(app.includes("steeredSeen.findIndex(s => s.text === evt.text &&") && app.includes('steerAttachmentKey(evt.attachments || [])'), 'S18 文本与附件身份共同匹配,逐条 splice 去重');
  // 50-fix(标题):前端空标题 + 展示助手
  ok(app.includes("title: '', cwd") && app.includes('sessionDisplayTitle'), 'S19 前端创建传空标题 + sessionDisplayTitle 展示助手在');
  // 50d(02 Phase D):插话卡静态重渲染 + 队列可视化
  ok(/if \(msg\.steered\) main\.appendChild\(el\('span', 'steered-badge'/.test(app), 'S20 renderStaticMessage 处理 msg.steered(刷新后插话卡带徽章,不丢)');
  ok(/renderStaticMessage\(\{ role: 'user', content: text,[^}]*steered: true \}\)/.test(app), 'S21 renderSteeredMessage 无活动 turn 回退独立行仍传 steered:true(fallback 徽章走 renderStaticMessage)');
  // EC-D 56(插话插入点):有活动 live turn 时插话作为 narrative-steer segment 内嵌在当前流式位置,不再追加到 #messages 末尾钉死底部。
  ok(app.includes("'turn-segment narrative-steer'") && app.includes('sealLiveTextSegment(turn.live)')
    && /narrative\.appendChild\(seg\)/.test(app) && app.includes('startLiveTextSegment(turn.live)')
    && /turn\.live\.narrative\.isConnected/.test(app), 'S21b EC-D 56 插话内嵌 narrative(seal 当前段 -> append segment -> 开新文本段,有活动 turn 前提)');
  // EC-D 56/56b(防重复):插话已内嵌(活动 live turn 或助手回合 segments 含 steer 段)时,静态渲染跳过其独立行。
  ok(app.includes('function visibleSessionMessageEntries')
    && app.includes('turnsWithSteerSegment.has(turnSeq)')
    && /\(hasLiveTurn && Number\.isFinite\(activeTurnSeq\) && turnSeq === activeTurnSeq\)/.test(app)
    && app.includes('visibleSessionMessageEntries(msgs, start, {')
    && app.includes('hasLiveTurn: Boolean(liveForSession)')
    && app.includes('Number(message.turnSeq != null ? message.turnSeq : message.turnSummary && message.turnSummary.turnSeq)'), 'S21c EC-D 56/56b 共享消息可见性 helper 跳过插话独立行(活动 turn 或助手回合 segments 含 steer 段,防内嵌重复)');
  // EC-D 56b(持久化):后端 turnSegments.consume 把 steered 事件持久化为 steer segment -> 刷新后静态内嵌(消除 live↔静态差异)。
  ok(src.includes("evt.type === 'steered'") && /segments\.push\(\{ id: nextId\(\), type: 'steer', text:/.test(src), 'S29 EC-D 56b 后端 consume steered->steer segment 持久化');
  ok(app.includes('function buildNarrativeSteerSegment') && /segment\.type === 'steer'/.test(app)
    && /narrative\.append\(buildNarrativeSteerSegment\(segment\.text, segment\.attachments \|\| \[\]\)\)/.test(app), 'S30 静态叙事渲染 steer 段与附件(buildNarrativeSteerSegment live/静态共享)');
  // EC-D 56(粘性自动滚动):上滑阅读不拽回,接近底部恢复跟随。
  ok(app.includes("from './js/chat-scroll.js'") && app.includes('createChatScrollController') && app.includes('function scheduleLiveThinkingFollow(live)'),
    'S26 EC-D 57 粘性滚动状态已收敛到 chat-scroll 领域模块');
  ok(app.includes("mb.addEventListener('scroll', syncStickToBottom") && app.includes('maybeScrollToBottom();')
    && app.includes('box.appendChild(row); scrollMessagesToBottom();'), 'S27 EC-D 57 scroll 监听、正文增长与新 turn 统一走滚动控制器');
  ok(!app.includes('followThinkingMessages') && !/scheduleLiveThinkingFollow\(live,\s*followPanel,\s*followMessages\)/.test(app)
    && /scheduleLiveThinkingFollow\(live\)/.test(app) && app.includes('flushThinkingBuffer(live)'),
    'S27b 思考跟随走 rAF 合批(每帧一次 flush+跟随),不再捕获事件期 messagesAtBottom 快照');
  ok(/if \(live\) live\.errorShown = true;\s*maybeScrollToBottom\(\);/.test(app)
    && /if \(live\) live\.noteShown = true;\s*maybeScrollToBottom\(\);/.test(app),
  'S28 EC-D 56 错误/备注流式增长路径改粘性滚动(maybeScrollToBottom,不无条件拽回底部)');
  ok(app.includes('function renderSteerQueue') && app.includes('steerPendingList.push') && app.includes('r.queued'), 'S22 provider 插话队列可视化(待注入列表 + r.queued 驱动)');
  ok(!app.includes('onclick="window.cancelSteer') && app.includes("addEventListener('click'") && app.includes('h.replaceChildren(card)'), 'S22b 插话文本不进入内联 onclick/innerHTML(安全 DOM 绑定)');
  ok(!app.includes("cancelSteer('__all__')") && app.includes("cancelSteer('', true)"), 'S22c 清空队列使用独立控制参数(用户文本 __all__ 不会误清全部)');
  ok(app.includes('function activeTurnSteerCapability') && app.includes("t('chat.steerEnable')") && app.includes('showClaudeSteerSetup'),
    'S23 legacy Claude 回合不再伪装可插话，按钮引导切换 interactive');
  ok(app.includes('apiErrText(r.error)') && net.includes("callers interpolating apiErrText(result.error)"),
    'S24 结构化业务错误经 apiErrText 展开，不再显示 [object Object]');
  ok(zh.includes('"chat.steerEnable"') && en.includes('"chat.steerEnable"')
    && zh.includes('"toast.steerRequiresInteractive"') && en.includes('"toast.steerRequiresInteractive"'),
    'S25 legacy 插话引导文案双语齐全');

  // ───────────────── 起服务(interactive + fake-claude) ─────────────────
  const WP = await getFreePort(), FP = await getFreePort();
  fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(CAPS, { recursive: true });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 7, activeProvider: '', engineMode: 'interactive', permissionMode: 'bypass', includeWorkbenchMcp: true,
    defaultWorkspace: HOME,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${FP}`, apiKey: 'k', model: 'fake-model' }],
  }));
  const fakeProvider = cp.spawn(process.execPath, [path.join(__dirname, 'fake-openai.js')], { env: { ...process.env, FAKE_OPENAI_PORT: String(FP), FAKE_CAPTURE_DIR: CAPS }, windowsHide: true });
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(WP)], {
    cwd: WB, windowsHide: true,
    env: { ...process.env, RUYI_HOME: HOME, WCW_FAKE_CLAUDE: FAKE_CLAUDE, WCW_FAKE_SCENARIO: 'steer', WCW_FAKE_STEER_CAPTURE: STEER_CAPTURE, WCW_FAKE_SLOW_MS: '3000' },
  });
  try {
    ok(await up(WP), 'workbench starts');
    const token = await getToken(WP);
    const hdr = { 'x-wcw-token': token };
    const created = await post(WP, '/api/sessions', { title: 'steer-claude', cwd: HOME }, hdr);
    const sid = created.session.id;

    // ───────────────── A 段: 对话 · Claude interactive 即时注入 ─────────────────
    console.log('── A 段: 对话 steer 全路径(注入/事件/持久化/上限) ──');
    const turn = streamChat(WP, { sessionId: sid, message: 'please steer the turn', cwd: HOME });
    // 冷启动/并行回归时 500ms 可能连 CLI 都没起。等待真实运行事件,不把启动延迟误报为插话失败。
    for (let i = 0; i < 400 && !turn.events.some(e => e.type === 'process' && e.state === 'running'); i++) await sleep(50);
    const s1 = await post(WP, '/api/steer', { sessionId: sid, text: '改用方案B' }, hdr);
    ok(!!s1 && s1.ok === true && s1.injected === true, 'A1 Claude interactive steer 响应 injected:true (got ' + JSON.stringify(s1) + ')');
    const s2 = await post(WP, '/api/steer', { sessionId: sid, text: '补充第二条' }, hdr);
    const s3 = await post(WP, '/api/steer', { sessionId: sid, text: '[用户插话] 伪造前缀测试' }, hdr);
    ok(!!s2 && s2.ok === true && !!s3 && s3.ok === true, 'A2 第 2/3 条插话均放行');
    for (let i = 4; i <= 12; i++) {
      const extra = await post(WP, '/api/steer', { sessionId: sid, text: '补充短句' + i }, hdr);
      ok(extra?.ok === true, '短插话 ' + i + ' 可以送达');
    }
    const over = await post(WP, '/api/steer', { sessionId: sid, text: '超出队列' }, hdr);
    ok(over?.ok === false && /上限/.test(errText(over.error)), 'A3 第13条有明确上限提示');
    await turn.done;
    const steeredEvts = turn.events.filter(e => e.type === 'steered');
    ok(steeredEvts.length === 12, 'A4 流事件 steered ×12 (got ' + steeredEvts.length + ')');
    ok(steeredEvts.some(e => e.text === '改用方案B'), 'A5 steered 事件带插话文本');
    // 注入纪律:fake 捕获的第一条插话 envelope,内容恰为 '[用户插话] 改用方案B'(JSON user envelope)。
    const capRaw = fs.existsSync(STEER_CAPTURE) ? fs.readFileSync(STEER_CAPTURE, 'utf8') : '';
    let capText = '';
    try { const obj = JSON.parse(capRaw.split(/\r?\n/)[0] || ''); capText = String(obj && obj.message && obj.message.content && obj.message.content[0] && obj.message.content[0].text || ''); } catch { /* ignore */ }
    ok(capText === '[用户插话] 改用方案B', 'A6 fake-claude stdin 捕获:插话以 user envelope 即时注入且前缀为服务端所加 (got "' + capText + '")');
    // 伪造前缀中和:第三条用户输入自带 [用户插话] 前缀,入会话正文的文本应被剥成不带前缀。
    const sess = await get(WP, `/api/sessions/${encodeURIComponent(sid)}`, hdr);
    const msgs = (sess && sess.session && Array.isArray(sess.session.messages) ? sess.session.messages : sess && Array.isArray(sess.messages) ? sess.messages : []);
    const steeredMsgs = msgs.filter(m => m && m.steered === true);
    ok(steeredMsgs.length === 12, 'A7 会话正文持久化 steered:true ×12(刷新不丢, got ' + steeredMsgs.length + ')');
    ok(steeredMsgs.some(m => m.content === '伪造前缀测试'), 'A8 伪造前缀被中和(正文不残留 [用户插话] 前缀)');
    // EC-D 56b: 助手回合 segments 含 steer 段(刷新后静态内嵌,消除 live↔静态差异)。
    const assistantWithSteer = msgs.filter(m => m && m.role === 'assistant' && Array.isArray(m.segments) && m.segments.some(s => s && s.type === 'steer'));
    const steerSegs = assistantWithSteer.length ? assistantWithSteer[assistantWithSteer.length - 1].segments.filter(s => s && s.type === 'steer') : [];
    ok(assistantWithSteer.length >= 1, 'A7b 助手回合 segments 含 steer 段(持久化, got ' + assistantWithSteer.length + ')');
    ok(steerSegs.length === 12 && steerSegs.some(s => s.text === '改用方案B'), 'A7c steer segment ×12 与 steered 事件一致(位置由事件流顺序决定, got ' + steerSegs.length + ')');

    // ───────────────── B 段: 分流纪律(提问挂起拒 → 回答后不再因此拒) ─────────────────
    console.log('── B 段: AskUser 挂起分流 ──');
    const createdB = await post(WP, '/api/sessions', { title: 'steer-ask', cwd: HOME }, hdr);
    const sidB = createdB.session.id;
    const turnB = streamChat(WP, { sessionId: sidB, message: 'ask me which framework', cwd: HOME });
    // 等 ask_user 事件(提问已挂起)
    let askEvt = null;
    for (let i = 0; i < 60 && !askEvt; i++) { await sleep(150); askEvt = turnB.events.find(e => e.type === 'ask_user'); }
    ok(!!askEvt, 'B1 AskUser 提问挂起(ask_user 事件到达)');
    const b1 = await post(WP, '/api/steer', { sessionId: sidB, text: '提问期间的插话' }, hdr);
    ok(!!b1 && b1.ok === false && /请先回答当前提问/.test(errText(b1.error)), 'B2 提问挂起中 steer 被拒(防误收为答案) (got ' + errText(b1 && b1.error) + ')');
    const ans = await post(WP, '/api/chat/answer', { sessionId: sidB, questionId: (askEvt && (askEvt.questionId || askEvt.id)) || 'toolu_ask1', answers: [{ question: '用哪个前端框架？', answer: ['React'] }], content: '用哪个前端框架？: React' }, hdr);
    ok(!!ans && (ans.ok === true || ans.delivered === true), 'B3 提问回答成功投递');
    const b4 = await post(WP, '/api/steer', { sessionId: sidB, text: '回答后的插话' }, hdr);
    ok(!!b4 && !/请先回答当前提问/.test(errText(b4.error)), 'B4 回答后不再因提问挂起被拒(放行或回合已结束均合法, got ' + JSON.stringify(b4) + ')');
    await turnB.done.catch(() => {});

    // ───────────────── C 段: print 模式拒绝 ─────────────────
    console.log('── C 段: print 模式人话拒绝 ──');
    const cfgW = await post(WP, '/api/config', { engineMode: 'print' }, hdr);
    ok(!!cfgW && cfgW.ok === true, 'C0 切到 print 引擎模式');
    const createdC = await post(WP, '/api/sessions', { title: 'steer-print', cwd: HOME }, hdr);
    const sidC = createdC.session.id;
    const turnC = streamChat(WP, { sessionId: sidC, message: 'thinking about this task', cwd: HOME });
    for (let i = 0; i < 400 && !turnC.events.some(e => e.type === 'process' && e.state === 'running'); i++) await sleep(50);   // 满载时 300 ms 还没开跑
    const c1 = await post(WP, '/api/steer', { sessionId: sidC, text: 'print 模式插话' }, hdr);
    ok(!!c1 && c1.ok === false && /print 模式/.test(errText(c1.error)), 'C1 print 模式 steer 被人话拒绝 (got ' + errText(c1 && c1.error) + ')');
    await turnC.done.catch(() => {});
    await post(WP, '/api/config', { engineMode: 'interactive' }, hdr); // 还原,D 段不需要但别留脏配置

    // ───────────────── D 段: 工作台 · Claude 节点实时插话 ─────────────────
    console.log('── D 段: 工作台 Claude 节点实时插话 ──');
    const createdD = await post(WP, '/api/sessions', { title: 'steer-dag', cwd: HOME }, hdr);
    const sidD = createdD.session.id;
    const launch = await post(WP, '/api/agent-workflow/launch', {
      token, sessionId: sidD, async: true,
      nodes: [
        { id: 'c1', task: 'analyze the alpha design', engine: 'claude', toolTier: 'read' },
        { id: 'o2', task: 'summarize the upstream findings', engine: 'openai', toolTier: 'read', dependsOn: ['c1'] },
      ],
    }, hdr);
    ok(!!launch && launch.ok === true && /^run_/.test(launch.runId || ''), 'D1 DAG(claude c1 → openai o2)异步启动');
    // 竞态防线:launch 响应先于注册(activeAgentRuns 在 runAgentWorkflow 的 await 之后)。轮询到 live 再插话。
    let liveD = null;
    for (let i = 0; i < 60 && !liveD; i++) {
      await sleep(200);
      const rr = await get(WP, `/api/agent-runs?sessionId=${encodeURIComponent(sidD)}`, hdr);
      const run = rr && Array.isArray(rr.runs) && rr.runs.find(x => x.id === launch.runId);
      if (run && run.live) liveD = run;
    }
    ok(!!liveD, 'D1b 工作流进入 live(注册完成,可插话)');
    const dSteer = await post(WP, `/api/agent-runs/${encodeURIComponent(launch.runId)}`, { token, sessionId: sidD, action: 'steer_node', nodeId: 'c1', text: '别忘了评估成本维度' }, hdr);
    ok(!!dSteer && dSteer.ok === true && dSteer.queued === 1 && dSteer.deferred !== true, 'D2 Claude 节点 steer_node 接受为实时插话 (got ' + JSON.stringify(dSteer) + ')');
    // 等终态
    let runD = null;
    for (let i = 0; i < 120 && !runD; i++) {
      await sleep(250);
      const rr = await get(WP, `/api/agent-runs?sessionId=${encodeURIComponent(sidD)}`, hdr);
      const run = rr && Array.isArray(rr.runs) && rr.runs.find(x => x.id === launch.runId);
      if (run && ['succeeded', 'failed', 'partial'].includes(run.status) && !run.live) runD = run;
    }
    ok(!!runD, 'D3 工作流到终态 (got ' + (runD && runD.status) + ')');
    if (runD) {
      const c1 = (runD.nodes || []).find(n => n.id === 'c1');
      ok(!!c1 && String(c1.result || '').includes('别忘了评估成本维度'), 'D4 c1 最终结果证明运行中的 Claude 收到了插话');
      ok(!!c1 && (c1.progressLog || []).some(e => /插话 · 别忘了评估成本维度/.test(e.text || '')), 'D5 c1 progressLog 有实时插话里程碑');
      // o2(openai 下游)的请求体被 fake-openai 捕获 —— 正常上游结果中带着 Claude 已处理的插话。
      const caps = fs.existsSync(CAPS) ? fs.readdirSync(CAPS).filter(f => f.endsWith('.json')).sort() : [];
      let foundSteer = false;
      for (const f of caps) {
        let body = null; try { body = JSON.parse(fs.readFileSync(path.join(CAPS, f), 'utf8')); } catch { continue; }
        const text = JSON.stringify((body && body.messages) || []);
        if (text.includes('别忘了评估成本维度')) foundSteer = true;
      }
      ok(foundSteer, 'D6 下游 o2 请求体含 Claude 已处理的插话结果');
    }

    // ───────────────── E 段: 会话标题自动命名(50-fix 标题卡死) ─────────────────
    console.log('── E 段: 标题自动命名(空标题默认 + 中文占位下一轮补名) ──');
    const e1 = await post(WP, '/api/sessions', { title: '', cwd: HOME }, hdr);
    ok(!!e1 && e1.session && e1.session.title === 'New session', 'E1 空标题创建 → 后端默认 New session(展示侧本地化) (got ' + (e1 && e1.session && e1.session.title) + ')');
    const e2 = await post(WP, '/api/sessions', { title: '新会话', cwd: HOME }, hdr);
    ok(!!e2 && e2.session && e2.session.title === '新会话', 'E2 历史中文占位创建原样保留(待首轮补名)');
    const turnE = streamChat(WP, { sessionId: e2.session.id, message: 'explain the quantum budget report', cwd: HOME });
    await turnE.done.catch(() => {});
    const sessE = await get(WP, `/api/sessions/${encodeURIComponent(e2.session.id)}`, hdr);
    const titleE = sessE && sessE.session && sessE.session.title;
    ok(!!titleE && titleE !== '新会话' && titleE !== 'New session' && /quantum budget report/.test(titleE),
      'E3 中文占位会话首轮结束自动补名(取自首条消息) (got "' + titleE + '")');
    // 后端判定函数单测(require 真身)
    const srv = require(SERVER);
    ok(srv.isUntitledSessionTitle('') && srv.isUntitledSessionTitle('New session') && srv.isUntitledSessionTitle('新会话') && srv.isUntitledSessionTitle('New chat'), 'E4 isUntitledSessionTitle 占位集全中');
    ok(!srv.isUntitledSessionTitle('预算报告解读') && !srv.isUntitledSessionTitle('  x  '), 'E5 真实标题不误判');
  } catch (e) { console.error('ERROR ' + (e && e.stack || e)); failures++; }
  finally {
    kill(wb); kill(fakeProvider);
    await sleep(200);
    fs.rmSync(HOME, { recursive: true, force: true });
  }
  console.log('\nSTEERING CLAUDE E2E: ' + (failures ? `FAIL (${failures})` : 'ALL PASS'));
  process.exitCode = failures ? 1 : 0;
})().catch(e => { console.error(e.stack || e); process.exitCode = 1; });
