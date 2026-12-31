require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
(async () => {
'use strict';
// E2E(第 116 波 116-5a · 27 号文 §11.8「线程自动摘要」):每开一条新线程自动生成一个 ≤24 字的
// 名字与一句 ≤80 字的概括,写进会话头 threadBrief。
//
// 用户证据(2026-09-06 夜截图):线程搜索结果里整条是用户原话「帮我分析一下AMD——按美股超威半导体…」,
// 一屏放不下三条,看不出哪条是哪件事。
//
// 结构:全程进程内(直调 runSessionTurn / listSessions / sessionDisplayTitle)+ 一个假 OpenAI 端点。
// 那个假端点按【系统提示词里的口令】把「起名字的那一发」与「真回合」分开计数,所以每一条断言里的
// 调用次数都是可判定的。
//
// 覆盖:
//  (A) 正常路径:首轮之后 threadBrief 落盘(title/gist/at/model/stage 五字段齐)、**只调一次模型**;
//      session.title 仍是用户原话(红线:brief 绝不改写原话);sessionMeta 带出 brief;
//      sessionDisplayTitle 用生成的名字。
//  (B) 第二回合不再调(一条线程只起一次名字)。
//  (C) 用户改名:titleSource:'user' 落盘,显示名字换成用户起的那个,brief 本身不动。
//  (D) 模型吐非 JSON:150 U6 起只问一次就放弃(修前首回合机会性的一发 + 收工三发 = 4 次),brief 留空,
//      **回合照常收工**(红线:摘要绝不阻塞回合);端点没回话(HTTP 500)才退避重试,最多 3 次。
//  (U6) 150 U6:起名排在主回合之后 —— 首回合跑着时端点只收到主回合那一发;起名请求在主回合收工之后才到;
//      线程上又有回合在跑时起名先让路,等它收工再发。
//  (E) 开关关(stewardThreadBriefV1:false):零调用、零字段。
//  (F) 管家会话不起名(它不是线程)。
//  (G) 端点解析:配了 stewardProviderId 就用它(模型跟 stewardModel);配了却不在 providers 列表
//      -> 不生成(fail-closed,不静默换成别的端点)。
//  (H) 记账:aux 台账里是 note:'thread-brief',**不是** 'steward'(不算在管家今天用的 token 里)。
//  (I) 解析器 parseThreadBrief:围栏/前后杂字/数组/缺 title/空串。
//  (J) 落盘时就夹死上限:超长 title/gist 在会话头上已经是 24/80 字。
//  (K) 116-5b 消费面:事项卡片(看板/抽屉/「现在这一件」读的那一份)带 displayTitle 与 brief、
//      title 仍是原话;管家的线程搜索结果带 brief、title 仍是原话。
//
// 判定行:`THREAD BRIEF E2E: ALL PASS`。
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { getFreePort } = require('./free-port.js');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const SERVER = path.join(WB, 'app', 'server.js');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-brief-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

const PROVIDER_PORT = await getFreePort();
const TITLE = 'AMD 收盘分析';
const GIST = '拉 AMD 最新行情与新闻,给博物影业格式的结论';
let briefHits = 0, turnHits = 0, lastBriefModel = '';
let turnDelay = 0, briefDelay = 0;
let briefMode = 'json';          // json | garbage | oversize | http500
// 150 U6:每一发到达/收尾的时刻(同一个 Date.now() 钟),用来判「起名排在主回合之后」。
const hitLog = [];
const providerServer = http.createServer(async (req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  await new Promise(r => req.on('end', r));
  if (req.url.includes('/models')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ data: [{ id: 'fake-model' }, { id: 'brief-model' }] }));
  }
  let body = null; try { body = JSON.parse(raw); } catch { body = null; }
  const text = String(((body && body.messages) || []).map(m => m && m.content).join(' '));
  // 起名字那一发的口令来自 06-provider-engine 的 buildThreadBriefMessages 系统层。
  if (text.includes('你给一条对话线程起名字') || text.includes('You name a conversation thread')) {
    briefHits += 1;
    hitLog.push({ kind: 'brief', at: Date.now() });
    if (briefDelay) await sleep(briefDelay);
    lastBriefModel = String((body && body.model) || '');
    let content = '```json\n' + JSON.stringify({ title: TITLE, gist: GIST }) + '\n```';
    if (briefMode === 'garbage') content = '这不是 JSON,只是一段解释性的话。';
    if (briefMode === 'oversize') content = JSON.stringify({ title: '标'.repeat(60), gist: '概'.repeat(200) });
    if (briefMode === 'http500') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"upstream down"}}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    if (briefMode === 'denied') return res.end(JSON.stringify({ error: { code: 'invalid_api_key', message: 'denied' } }));
    return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }], usage: { prompt_tokens: 120, completion_tokens: 30 } }));
  }
  turnHits += 1;
  hitLog.push({ kind: 'turn', at: Date.now() });
  if (turnDelay) await sleep(turnDelay);
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  const frame = o => res.write('data: ' + JSON.stringify(o) + '\n\n');
  frame({ choices: [{ index: 0, delta: { content: 'AMD 今天收在 168.2,量能放大。' } }] });
  frame({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
  frame({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } });
  res.write('data: [DONE]\n\n');
  res.end();
  hitLog.push({ kind: 'turn-end', at: Date.now() });
});
await new Promise(r => providerServer.listen(PROVIDER_PORT, '127.0.0.1', r));

const BASE_CONFIG = {
  configSchema: 7, activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'default',
  includeWorkbenchMcp: false, defaultWorkspace: HOME, recentWorkspaces: [], subagentMaxPerTurn: 0,
  providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${PROVIDER_PORT}`, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }, { id: 'brief-model', label: 'Brief' }] }],
};
fs.mkdirSync(HOME, { recursive: true });
const writeConfig = extra => fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ ...BASE_CONFIG, ...(extra || {}) }, null, 2), 'utf8');
writeConfig();

process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME;
process.env.RUYI_HOME = HOME;
const { loadServerInternals } = require('./lib/server-internals');
const srv = loadServerInternals(['createSession','getPretenderProjectionIndex','listSessions','loadSession','maybeWriteThreadBrief','parseThreadBrief','runSessionTurn','saveSession','sessionDisplayTitle','StewardHooks','updateSessionMeta','updateAutomaticThreadTitle','eventStreamEmitThreadState','eventStreamRing','readMissionSessionHead'], { withEval: true });

const headOf = id => JSON.parse(fs.readFileSync(path.join(HOME, 'sessions', id + '.json'), 'utf8'));
const newSession = async () => { const s = await srv.createSession({ title: '', cwd: HOME }); await srv.saveSession(s); return s.id; };
const waitBrief = async (id, ms = 12000) => {
  for (let i = 0; i < Math.ceil(ms / 200); i++) {
    const h = headOf(id);
    if (h.threadBrief && String(h.threadBrief.title || '').trim()) return h.threadBrief;
    await sleep(200);
  }
  return null;
};
const usageRows = () => {
  const dir = path.join(HOME, 'usage');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean)
    .map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean));
};

const RAW = '帮我分析一下AMD——按美股超威半导体，今天收盘怎么样，有什么新闻';

try {
  // 150 U6: a long first turn is named only after it settles — the naming request never races the main turn
  // for the provider (single-slot local endpoints queue the main request behind it). Before U6 this block
  // asserted the opposite (the generated title was visible while the first turn was still running).
  turnDelay = 2000;
  const liveId = await newSession();
  let settled = false;
  const liveBriefBefore = briefHits, liveTurnBefore = turnHits;
  const liveTurn = srv.runSessionTurn({ sessionId: liveId, message: RAW, cwd: HOME, onEvent: () => {} }).then(() => { settled = true; });
  // 等主回合那一发真到了端点(负载下可能要好几百毫秒),再看起名请求有没有抢在它前面或与它并行 —— 判据不靠固定墙钟。
  for (let i = 0; i < 200 && !settled && turnHits - liveTurnBefore < 1; i++) await sleep(50);
  await sleep(300);
  const liveHead = await srv.loadSession(liveId);
  ok(!settled && briefHits - liveBriefBefore === 0 && turnHits - liveTurnBefore === 1 && srv.sessionDisplayTitle(liveHead) !== TITLE,
    `M1 U6: while the first turn runs only its main request has reached the provider (brief ${briefHits - liveBriefBefore}, turn ${turnHits - liveTurnBefore})`);
  await srv.updateSessionMeta(liveId, { title: 'Live manual name' });
  ok(srv.sessionDisplayTitle(await srv.loadSession(liveId)) === 'Live manual name', 'M2 manual rename immediately wins during streaming');
  await liveTurn; await sleep(300);
  ok(headOf(liveId).title === 'Live manual name' && !headOf(liveId).threadBrief && briefHits - liveBriefBefore === 0,
    'M3 final save preserves the manual title; a thread the user named during its first turn is not named again (zero naming calls)');
  ok((await srv.updateAutomaticThreadTitle({ sessionId: liveId, title: 'Should not win' })).updated === false, 'M4 agent cannot replace manual title');
  // A delayed first naming reply cannot overwrite an explicit newer automatic title.
  briefDelay = 900;
  const dynamicId = await newSession();
  const dynamicTurn = srv.runSessionTurn({ sessionId: dynamicId, message: RAW, cwd: HOME, onEvent: () => {} });
  await sleep(300);
  const updated = await srv.updateAutomaticThreadTitle({ sessionId: dynamicId, title: 'New catalog objective', gist: 'User explicitly replaced the objective.' });
  ok(updated.updated && srv.sessionDisplayTitle(await srv.loadSession(dynamicId)) === 'New catalog objective', 'M5 explicit agent update is immediately visible');
  await dynamicTurn; await sleep(300);
  ok(headOf(dynamicId).threadBrief?.title === 'New catalog objective', 'M6 delayed initial naming and final save preserve newer automatic title');
  const titleOnly = await srv.updateAutomaticThreadTitle({ sessionId: dynamicId, title: 'Replacement title only' });
  ok(titleOnly.updated && (await srv.loadSession(dynamicId)).threadBrief.gist === '', 'M7 title-only objective change clears obsolete gist');
  const staleId = await newSession();
  const staleBrief = srv.maybeWriteThreadBrief({ sessionId: staleId, message: RAW, config: BASE_CONFIG, threadProvider: BASE_CONFIG.providers[0] });
  await sleep(250);
  await srv.saveSession(await srv.loadSession(staleId), { rewindBump: true });
  await staleBrief;
  const staleMeta = (await srv.listSessions()).find(row => row.id === staleId);
  ok(!(await srv.readMissionSessionHead(staleId)).threadBrief && !staleMeta?.brief, 'M8 pre-rewind asynchronous title does not publish to head/list');
  // Freeze exactly after loadSession has produced an old snapshot, before its caller resumes.
  briefDelay = 0;
  for (const entry of [{ label: 'dynamic', pauseAt: 1 }, { label: 'first naming', pauseAt: 2 }]) {
    const raceId = await newSession();
    globalThis.__titleRace = { id: raceId, pauseAt: entry.pauseAt, count: 0, held: false };
    srv.__eval(`globalThis.__titleRace.original = loadSession; loadSession = async (...args) => {
      const snapshot = await globalThis.__titleRace.original(...args);
      const gate = globalThis.__titleRace;
      if (args[0] === gate.id && ++gate.count === gate.pauseAt) {
        gate.held = true; await new Promise(resolve => { gate.release = resolve; });
      }
      return snapshot;
    };`);
    try {
      const pending = entry.label === 'dynamic'
        ? srv.updateAutomaticThreadTitle({ sessionId: raceId, title: 'Obsolete automatic title' })
        : srv.maybeWriteThreadBrief({ sessionId: raceId, message: RAW, config: BASE_CONFIG, threadProvider: BASE_CONFIG.providers[0] });
      for (let i = 0; i < 100 && !globalThis.__titleRace.held; i++) await sleep(20);
      ok(globalThis.__titleRace.held, `M9 ${entry.label} snapshot pause reached`);
      await srv.updateSessionMeta(raceId, { title: 'Concurrent manual title' });
      globalThis.__titleRace.release();
      const result = await pending;
      ok(entry.label === 'dynamic' ? result.updated === false : result === null, `M10 ${entry.label} refuses to replace new manual authority`);
      ok(srv.sessionDisplayTitle(await srv.loadSession(raceId)) === 'Concurrent manual title', `M11 ${entry.label} retains manual title after resuming stale snapshot`);
    } finally {
      srv.__eval('loadSession = globalThis.__titleRace.original;');
      delete globalThis.__titleRace;
    }
  }
  briefDelay = 0; turnDelay = 0;

  /* ═════════ (A) 正常路径 ═════════ */
  console.log('── (A) 首轮之后自动起名字 ──');
  const idA = await newSession();
  const briefCallsBefore = briefHits;
  const logFromA = hitLog.length;
  await srv.runSessionTurn({ sessionId: idA, message: RAW, cwd: HOME, onEvent: () => {} });
  const brief = await waitBrief(idA);
  ok(!!brief, 'A1 首轮之后 threadBrief 落盘');
  ok(brief && brief.title === TITLE, `A2 title 是任务的名字(got ${brief && JSON.stringify(brief.title)})`);
  ok(brief && brief.gist === GIST, 'A3 gist 是一句人话概括');
  ok(brief && brief.schema === 1 && !!brief.at && !!brief.model && brief.stage === 'settled',
    `A4 五字段齐且 stage 是收工那次(150 U6 起唯一的一次;got ${brief && JSON.stringify({ schema: brief.schema, at: !!brief.at, model: brief.model, stage: brief.stage })})`);
  ok(briefHits - briefCallsBefore === 1,
    `A5 常见路径【只调一次】模型(got ${briefHits - briefCallsBefore})`);
  {
    const seq = hitLog.slice(logFromA);
    const turnEnd = seq.find(h => h.kind === 'turn-end'), firstBrief = seq.find(h => h.kind === 'brief');
    ok(seq[0] && seq[0].kind === 'turn' && turnEnd && firstBrief && firstBrief.at >= turnEnd.at,
      `A5b 150 U6:端点先收到主回合那一发,起名请求在主回合回完之后才到(got ${JSON.stringify(seq.map(h => h.kind))})`);
    await srv.eventStreamEmitThreadState(idA);
    ok(srv.eventStreamRing.findLast(frame => frame.event === 'thread.state' && frame.data.sessionId === idA)?.data.title === TITLE, 'M1b SSE frame exposes the generated title once it lands');
  }
  ok(headOf(idA).title === RAW, 'A6 红线:session.title 仍是用户原话,brief 绝不改写它');
  const metaA = (await srv.listSessions()).find(m => m.id === idA);
  ok(metaA && metaA.brief && metaA.brief.title === TITLE && metaA.brief.gist === GIST,
    'A7 sessionMeta 带出 brief(经典壳侧栏与 113b 会话搜索共用这一份)');
  ok(metaA && !('titleSource' in metaA), 'A8 没改过名的线程不带 titleSource(载荷只在需要时扩张)');
  ok(srv.sessionDisplayTitle(headOf(idA)) === TITLE, 'A9 sessionDisplayTitle 用生成的名字');
  ok(srv.sessionDisplayTitle(metaA) === TITLE, 'A9b 索引条目形态也认(快路径喂进来的是它)');

  /* ═════════ (B) 一条线程只起一次名字 ═════════ */
  console.log('── (B) 第二回合不再调 ──');
  {
    const before = briefHits;
    await srv.runSessionTurn({ sessionId: idA, message: '再看看它的竞品', cwd: HOME, onEvent: () => {} });
    await sleep(800);
    ok(briefHits - before === 0, `B1 第二回合零调用(got ${briefHits - before})`);
    ok(headOf(idA).threadBrief.at === brief.at, 'B2 原来的 brief 一字未动');
  }

  /* ═════════ (C) 用户改名压过生成的名字 ═════════ */
  console.log('── (C) 用户改名 ──');
  {
    await srv.updateSessionMeta(idA, { title: '我自己起的名字' });
    const head = headOf(idA);
    ok(head.titleSource === 'user', "C1 改名落下 titleSource:'user'");
    ok(srv.sessionDisplayTitle(head) === '我自己起的名字', 'C2 显示优先级:人起的名字 > 生成的名字');
    ok(head.threadBrief && head.threadBrief.title === TITLE, 'C3 brief 本身不被删(只是不再显示)');
    const metaC = (await srv.listSessions()).find(m => m.id === idA);
    ok(metaC && metaC.titleSource === 'user' && srv.sessionDisplayTitle(metaC) === '我自己起的名字', 'C4 索引条目同口径');
  }

  /* ═════════ (D) 模型吐非 JSON:放弃,但绝不阻塞回合 ═════════ */
  console.log('── (D) 模型吐非 JSON ──');
  {
    briefMode = 'garbage';
    const idD = await newSession();
    const before = briefHits;
    const result = await srv.runSessionTurn({ sessionId: idD, message: '看看 README 里写了什么', cwd: HOME, onEvent: () => {} });
    ok(result && result.ok === true && result.result && result.result.ok === true,
      'D1 红线:摘要失败绝不阻塞回合(回合照常收工)');
    await sleep(6500);   // 修前这里要等收工那次的 1s + 4s 两次退避;150 U6 起模型乱答不再重试,等够这段证明没有补发
    ok(briefHits - before === 1,
      `D2 150 U6:模型回了非 JSON 只问一次就放弃(修前首回合一发 + 收工三发 = 4 次;got ${briefHits - before})`);
    ok(!headOf(idD).threadBrief, 'D3 解析不出就留空,绝不拿整段原文当名字');
    ok(srv.sessionDisplayTitle(headOf(idD)) === headOf(idD).title, 'D4 brief 缺席时显示回落到原话');
    // 端点没回话(HTTP 500)才退避重试:首发 + 1 s + 4 s,共 3 次,然后放弃;回合照常收工。
    briefMode = 'http500';
    const idD5 = await newSession();
    const beforeD5 = briefHits;
    const resultD5 = await srv.runSessionTurn({ sessionId: idD5, message: '端点起名接口挂了的线程', cwd: HOME, onEvent: () => {} });
    await sleep(6500);
    ok(resultD5 && resultD5.ok === true && briefHits - beforeD5 === 3 && !headOf(idD5).threadBrief,
      `D5 端点没回话才退避重试,最多 3 次后放弃,回合照常收工(got ${briefHits - beforeD5})`);
    briefMode = 'denied';
    const idD6 = await newSession(), beforeD6 = briefHits;
    await srv.maybeWriteThreadBrief({ sessionId: idD6, message: RAW, stage: 'settled', config: BASE_CONFIG, threadProvider: BASE_CONFIG.providers[0] });
    ok(briefHits - beforeD6 === 1 && !headOf(idD6).threadBrief, 'D6 a permanent authentication error ends title retries even with HTTP 200');
    briefMode = 'json';
  }

  /* ═════════ (U6) 起名让路给正在跑的回合 ═════════ */
  console.log('── (U6) 起名让路 ──');
  {
    // 先在开关关着时跑完首回合(不起名),再打开开关:让这条线程「没有名字、但已经不是首回合」,
    // 然后在它第二回合跑着的时候直调起名 —— 起名请求必须等这一回合回完才发出。
    writeConfig({ stewardThreadBriefV1: false });
    const idY = await newSession();
    await srv.runSessionTurn({ sessionId: idY, message: '先跑一回合,不起名', cwd: HOME, onEvent: () => {} });
    writeConfig();
    turnDelay = 1500;
    const logFrom = hitLog.length, beforeY = briefHits;
    const turnBeforeY = turnHits;
    const second = srv.runSessionTurn({ sessionId: idY, message: '第二回合跑得慢', cwd: HOME, onEvent: () => {} });
    // 等第二回合那一发到了端点(此时它一定已登记为这条线程的在跑回合),再直调起名 —— 不靠固定墙钟(负载下 300 ms 不够)。
    for (let i = 0; i < 200 && turnHits - turnBeforeY < 1; i++) await sleep(50);
    const naming = srv.maybeWriteThreadBrief({ sessionId: idY, message: RAW, stage: 'settled', config: BASE_CONFIG, threadProvider: BASE_CONFIG.providers[0] });
    await sleep(600);
    ok(briefHits - beforeY === 0, `U6a 线程上有回合在跑时起名先让路,端点没有收到起名请求(got ${briefHits - beforeY})`);
    await second;
    const yielded = await naming;
    const seq = hitLog.slice(logFrom), turnEnd = seq.find(h => h.kind === 'turn-end'), firstBrief = seq.find(h => h.kind === 'brief');
    ok(yielded && yielded.title === TITLE && turnEnd && firstBrief && firstBrief.at >= turnEnd.at,
      `U6b 那一回合回完之后起名照常落地(got ${JSON.stringify(seq.map(h => h.kind))})`);
    turnDelay = 0;
  }

  /* ═════════ (E) 开关关 ═════════ */
  console.log('── (E) 开关关 ──');
  {
    writeConfig({ stewardThreadBriefV1: false });
    const idE = await newSession();
    const before = briefHits;
    await srv.runSessionTurn({ sessionId: idE, message: '开关关着的时候开的线程', cwd: HOME, onEvent: () => {} });
    await sleep(1500);
    ok(briefHits - before === 0, `E1 零调用(got ${briefHits - before})`);
    ok(!headOf(idE).threadBrief, 'E2 零字段');
    const metaE = (await srv.listSessions()).find(m => m.id === idE);
    ok(metaE && !('brief' in metaE), 'E3 sessionMeta 载荷逐字节不变(brief 键根本不出现)');
    writeConfig();
  }

  /* ═════════ (F) 管家会话不起名 ═════════ */
  console.log('── (F) 管家会话 ──');
  {
    const stewardSession = await srv.createSession({ title: '管家', cwd: HOME });
    stewardSession.kind = 'steward';
    await srv.saveSession(stewardSession);
    const before = briefHits;
    const r = await srv.maybeWriteThreadBrief({ sessionId: stewardSession.id, message: '在吗', stage: 'first_turn', config: JSON.parse(fs.readFileSync(path.join(HOME, 'config.json'), 'utf8')), threadProvider: BASE_CONFIG.providers[0] });
    ok(r === null && briefHits - before === 0, 'F1 管家会话不是线程,不起名字也不调模型');
  }

  /* ═════════ (G) 端点解析 ═════════ */
  console.log('── (G) 端点解析 ──');
  {
    writeConfig({ stewardProviderId: 'fake', stewardModel: 'brief-model' });
    const idG = await newSession();
    await srv.runSessionTurn({ sessionId: idG, message: '走管家端点的线程', cwd: HOME, onEvent: () => {} });
    ok(!!(await waitBrief(idG)), 'G1 配了 stewardProviderId 照常生成');
    ok(lastBriefModel === 'brief-model', `G2 模型跟 stewardModel(got ${lastBriefModel})`);

    writeConfig({ stewardProviderId: 'not-in-list' });
    const idG2 = await newSession();
    const before = briefHits;
    await srv.runSessionTurn({ sessionId: idG2, message: '管家端点配错了的线程', cwd: HOME, onEvent: () => {} });
    await sleep(1500);
    ok(briefHits - before === 0, `G3 配了却不在 providers 列表 -> 不生成(fail-closed,不静默换成别的端点;got ${briefHits - before})`);
    ok(!headOf(idG2).threadBrief, 'G4 零字段');
    writeConfig();
  }

  /* ═════════ (H) 记账 ═════════ */
  console.log('── (H) aux 台账 ──');
  {
    const rows = usageRows();
    const mine = rows.filter(r => r.note === 'thread-brief');
    ok(mine.length > 0, `H1 起名字的调用进了用量台账(got ${mine.length} 行)`);
    ok(mine.every(r => r.kind === 'aux'), "H2 记的是 kind:'aux'(与 playbook-draft / json-repair 同款)");
    ok(mine.every(r => r.note !== 'steward'), 'H3 **不是** steward —— 它不是管家回合,不该算在管家今天用的 token 里');
  }

  /* ═════════ (I) 解析器 ═════════ */
  console.log('── (I) parseThreadBrief ──');
  {
    const p = srv.parseThreadBrief;
    ok(p('```json\n{"title":"甲","gist":"乙"}\n```').title === '甲', 'I1 代码围栏容忍');
    ok(p('好的,这是结果:{"title":"甲","gist":"乙"} 以上。').gist === '乙', 'I2 前后杂字容忍');
    ok(p('[{"title":"甲"}]').title === '甲', 'I3 单元素数组被拆开(与围栏同一条宽容:少一次失败就少两次模型调用)');
    ok(p('[{"title":"甲"},{"title":"乙"}]') === null, 'I3b 多元素数组仍是失败(切出来的不是合法 JSON)');
    ok(p('{"gist":"只有概括"}') === null, 'I4 没有 title 不算成功');
    ok(p('{"title":"甲"}').gist === '', 'I5 只有 title 也算成功(概括可以空)');
    ok(p('') === null && p(null) === null && p('这不是 JSON') === null, 'I6 空/非法一律 null');
    ok(p('{"title":" 甲  乙 ","gist":"丙\\n丁"}').title === '甲 乙', 'I7 空白折叠');
  }

  /* ═════════ (J) 上限在落盘时就夹死 ═════════ */
  console.log('── (J) 字数上限 ──');
  {
    briefMode = 'oversize';
    const idJ = await newSession();
    await srv.runSessionTurn({ sessionId: idJ, message: '会吐超长摘要的线程', cwd: HOME, onEvent: () => {} });
    const b = await waitBrief(idJ);
    ok(b && b.title.length === 24, `J1 title 落盘时就夹到 24 字(got ${b && b.title.length})`);
    ok(b && b.gist.length === 80, `J2 gist 落盘时就夹到 80 字(got ${b && b.gist.length})`);
    briefMode = 'json';
  }
  /* ═════════ (K) 116-5b 消费面:服务端一处装配、多处消费 ═════════ */
  console.log('── (K) 消费面 ──');
  {
    writeConfig({ stewardEnabledV1: true });
    // 投影【只给 kind:'mission' 的会话建卡片】,而看板/抽屉/「现在这一件」读的就是那张卡片 ——
    // 前面几组用的都是 quick_ask 会话(createSession 的默认档),它们没有卡片,测不到这一面。
    const sK = await srv.createSession({ title: '', cwd: HOME });
    sK.kind = 'mission';
    await srv.saveSession(sK);
    const idK = sK.id;
    await srv.runSessionTurn({ sessionId: idK, message: RAW, cwd: HOME, onEvent: () => {} });
    ok(!!(await waitBrief(idK)), 'K0 事项线程同样起名字(摘要不挑 kind,只挑「有没有人给的名字」)');

    // ① 事项卡片:13d buildMissionCard -> 13e 投影 -> GET /api/missions -> 看板行/抽屉页签/「现在这一件」
    const index = await srv.getPretenderProjectionIndex();
    const slice = ((index && index.sessions) || []).find(r => r && r.sessionId === idK);
    const card = slice && slice.card;
    ok(card && card.displayTitle === TITLE, `K1 卡片带服务端算好的显示名(got ${card && JSON.stringify(card.displayTitle)})`);
    ok(card && card.title === RAW, 'K2 卡片的 title 仍是原话(它是权威,也是壳层的 hover 全文)');
    ok(card && card.brief && card.brief.gist === GIST, 'K3 卡片带那句概括(抽屉与搜索结果要用)');

    // ② 管家的线程搜索:13g steward_threads_search
    // 这个工具只在【管家会话的模型作用域】里可读(13as modelAuthority:真 session.id + kind='steward'
    // + stewardEnabledV1)。早先这里只写 { session:{ kind:'steward' } },搜索会以
    // session_search.model_scope_required 直接失败(!ok、results 空),而那两条红 K4/K5 只看
    // 「带没带 brief」,于是被误读成「结果不带 brief」——基线红了很久没人翻到真因。
    const stewardCaller = await srv.createSession({ title: '', cwd: HOME });
    stewardCaller.kind = 'steward';
    await srv.saveSession(stewardCaller);
    // 150 U6 起名字在首回合收工之后才落盘(修前在回合当中就落了),搜索那一侧的会话索引按落盘事件追上;负载下给它
    // 有界的几秒追上(判据仍是「结果带 brief」,只是不再假定它与收工同一拍可见)。
    let found = null;
    for (let i = 0; i < 25; i++) {
      found = await srv.StewardHooks.threadsSearch({ q: 'AMD' }, { session: { id: stewardCaller.id, kind: 'steward' } });
      const hit = ((found && found.results) || []).find(r => r && r.sessionId === idK);
      if (hit && hit.brief) break;
      await sleep(200);
    }
    ok(found && found.ok === true, `K3b 线程搜索真的跑起来了(不是作用域拒绝;got ${JSON.stringify(found && (found.message || found.ok))})`);
    const rowK = ((found && found.results) || []).find(r => r && r.sessionId === idK);
    ok(rowK && rowK.brief && rowK.brief.title === TITLE && rowK.brief.gist === GIST,
      `K4 线程搜索结果带 brief(got ${rowK && JSON.stringify(rowK.brief)})`);
    ok(rowK && rowK.title === RAW,
      'K5 线程搜索的 title 仍是原话 —— 管家要凭它认出用户当时的原始说法,压过的名字只是【多】给的');
    writeConfig();
  }

  /* ═════════ (L) 占位标题不是名字 ═════════ */
  // 117l-A1-fix ②(§11.9):未命名线程在第一回合结束、摘要生成之前,raw 就是后端占位符 'New session' ——
  // 于是收件箱事件行写「线程「New session」(sess_x)」,routeHint 块与 humanize 出来的 say/why 也全是
  // 「New session」,用户真机上管家说「十几条 New session 还在交办中」。占位符不是名字,它是「还没有名字」。
  // 纯函数,直调判据单点(02 的 sessionDisplayTitle)—— 不需要跑回合。
  console.log('── (L) 占位标题 + 有正文 → 首条用户消息摘录 ──');
  {
    const LONG = '帮我把这个季度的销售数据整理成一张表,并给出三条结论和下一步建议';
    const msgs = t => [{ role: 'assistant', content: '(系统提示)' }, { role: 'user', content: t }];
    ok(srv.sessionDisplayTitle({ id: 'sess_l1', title: 'New session', messages: msgs(LONG) }) === LONG.slice(0, 24) + '…',
      `L1 占位标题 + 有首条用户消息 → 前 24 字 + …(got ${JSON.stringify(srv.sessionDisplayTitle({ id: 'sess_l1', title: 'New session', messages: msgs(LONG) }))})`);
    ok(srv.sessionDisplayTitle({ id: 'sess_l2', title: '新会话', messages: msgs('看一下 README') }) === '看一下 README',
      'L2 中文占位符同样认;不到 24 字不加省略号');
    ok(srv.sessionDisplayTitle({ id: 'sess_l3', title: 'New chat', messages: msgs('第一行\n第二行') }) === '第一行 第二行',
      'L3 换行折成空格(标题是一行)');
    ok(srv.sessionDisplayTitle({ id: 'sess_l4', title: 'New session' }) === 'New session',
      'L4 占位标题 + 拿不到正文(只有会话头/索引条目的调用面)→ 仍是占位,不去多读一次正文');
    ok(srv.sessionDisplayTitle({ id: 'sess_l5', title: 'New session', messages: [{ role: 'assistant', content: '你好' }] }) === 'New session',
      'L5 正文里没有用户消息 → 仍是占位');
    ok(srv.sessionDisplayTitle({ id: 'sess_l6', title: '我自己起的名字', titleSource: 'user', messages: msgs(LONG) }) === '我自己起的名字',
      'L6 红线:用户手改的标题一律不动(titleSource 为 user 时第一行就返回了)');
    ok(srv.sessionDisplayTitle({ id: 'sess_l7', title: 'New session', threadBrief: { title: 'AMD 收盘复盘' }, messages: msgs(LONG) }) === 'AMD 收盘复盘',
      'L7 优先级不变:生成的名字仍压过摘录(摘录只是占位符的兜底)');
    ok(srv.sessionDisplayTitle({ id: 'sess_l8', title: '预算报告解读', messages: msgs(LONG) }) === '预算报告解读',
      'L8 companion:raw 不是占位符时,摘录一步都不走(既有的「生成的名字 > 原话」逐字不变)');
    ok(srv.sessionDisplayTitle({ id: 'sess_l9', title: 'New session', brief: { title: '索引条目形态' } }) === '索引条目形态',
      'L9 索引条目形态(brief)照旧认');
  }
} catch (e) {
  console.log('ERROR ' + ((e && e.stack) || e));
  fail++;
} finally {
  try { providerServer.close(); } catch { /* ignore */ }
  await sleep(200);
}

console.log('');
if (fail) { console.log(`THREAD BRIEF E2E: ${fail} FAILURE(S)`); process.exit(1); }
console.log('THREAD BRIEF E2E: ALL PASS');
process.exit(0);
})();
