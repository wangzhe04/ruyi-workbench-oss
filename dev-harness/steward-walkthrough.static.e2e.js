#!/usr/bin/env node
'use strict';

// 静态锁（第 117 波 117j · 27 号文 §11.7「用户第二轮走查（2026-09-06，两张截图）」）：
// 用户亲眼看到的五条 W2-1～W2-5 的结构性契约。行为由三件浏览器 e2e 与一处纯函数断言跑出来验，
// 本件只看住「修法本身没有被后来的改动悄悄绕开」。
//
//   A W2-1 管家开了线程就直接展示：只认【已执行】的 actions，不认降级成按钮的 acts。
//   B W2-2 候选列表开合：[hidden] 守卫（根因）、点外面收起、按标题去重。
//   C W2-3 头像跟着话走：搬的是同一个节点、四个销毁点都先 park、头部有 6px 状态点。
//   D W2-4 收件箱回合实时进对话流：走 116-4 的 ?since= 增量，只认 trigger==='inbox'。
//   E W2-5 刷新节拍：三个计时器统一「表按 5s 下限起，真要不要拉由这一拍自己判」。
//   F 第二批（UX-F1/F2/F5、copy-P1-1、classic-1/2、B2、copy-P3-3）：确认闸、文案分支、口径同步。
//   G 第三批（UX-F3/F4、copy-P2-2/3/4/5、copy-P3-1/4、classic-3/4）：Esc 逐层与读屏噪音。
//   H 117k（用户第三轮走查 · 2026-09-07 真机端到端）：简易模式的死键、恢复位那句假话、
//     递送 chip 与抽屉事项行的显示名、抽屉第一帧的占位事实、以及「点界面别的地方，
//     所有菜单／浮层自动收回」（与 Esc 同一个栈、同一处监听）。
//
// 判定行：`STEWARD WALKTHROUGH STATIC E2E: ALL PASS`。

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { functionBlock } = require('./lib/source-slice');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'ruyi-workbench', 'app', 'public');
const read = relative => fs.readFileSync(path.join(PUBLIC, ...relative.split('/')), 'utf8');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

(async () => {
  const html = read('index.html');
  const conversation = read('js/steward-conversation.js');
  const composer = read('js/steward-composer.js');
  const drawer = read('js/steward-drawer.js');
  const drawerOpenBody = functionBlock(drawer, 'openThread');
  const board = read('js/steward-board.js');
  const shell = read('js/steward-shell.js');
  const convCss = read('css/views/steward-conversation.css');
  const shellCss = read('css/views/steward-shell.css');
  const convMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-conversation.js')).href);

  /* ── A：W2-1 管家开了线程就直接展示 ─────────────────────────────────────────── */
  {
    const { executedThreadSessionId, STEWARD_THREAD_OPENING_TOOLS } = convMod;
    ok(typeof executedThreadSessionId === 'function'
      && JSON.stringify(STEWARD_THREAD_OPENING_TOOLS) === JSON.stringify(['steward_thread_new', 'steward_quick_ask', 'steward_thread_continue']),
      'A1 三个「开线程」工具是可 Node import 的冻结常量表（不是散落字面量）');
    ok(executedThreadSessionId([{ tool: 'steward_thread_new', result: { ok: true, sessionId: 's1' } }]) === 's1',
      'A2 执行成功的 thread_new 给出 result.sessionId');
    ok(executedThreadSessionId([{ tool: 'steward_thread_continue', args: { sessionId: 's2' }, result: { ok: true } }]) === 's2',
      'A3 result 里没有 sessionId 时回落到 args.sessionId（thread_continue 的形状）');
    ok(executedThreadSessionId([{ tool: 'steward_thread_new', result: { ok: false, error: 'propose_required', sessionId: 's3' } }]) === '',
      'A4 **降级成按钮的不算开出来**（propose_required 是「还没发生」，自动展示会抢在用户判断前面）');
    ok(executedThreadSessionId([{ tool: 'steward_memory_write', result: { ok: true, sessionId: 's4' } }]) === '',
      'A5 不在表里的工具一概不触发展示');
    ok(executedThreadSessionId([
      { tool: 'steward_thread_new', result: { ok: true, sessionId: 'first' } },
      { tool: 'steward_quick_ask', result: { ok: true, sessionId: 'last' } },
    ]) === 'last', 'A6 一回合动了多条时取最后一条（事情发生的顺序）');
    ok(executedThreadSessionId(null) === '' && executedThreadSessionId([]) === '' && executedThreadSessionId([null]) === '',
      'A7 空/畸形输入一律空串，不抛');
    // 117v-V1 ③ 重钉：原判据把两句连写的字面量钉死了，而那一支现在还要多做一件事（当场挂线程卡，
    // 频道条才会当场多一枚 chip）。要成立的事实是【回合结束、真开出线程时派 focusThread】，
    // 而不是那两句挨在一起。锚在 finishReply 的函数体里：整文件匹配的话，appendSince 那一处
    // 同形调用会把本条养成假绿（把 finishReply 里这一句整个删掉也照样绿）。
    const finishReplyRule = conversation.slice(conversation.indexOf('function finishReply('),
      conversation.indexOf('function actionWhyLines'));
    ok(finishReplyRule.length > 0
      && /const opened = executedThreadSessionId\(reply\.actions\);/.test(finishReplyRule)
      && /focusThread\(opened, true, false, chosenThen\);/.test(finishReplyRule)
      && /if \(opened\) focusThread\(opened, true, false, chosenUntil\(begun\)\);/.test(conversation) && /focusThread\(sid, isNextLook\(\), false, since\);/.test(conversation),
      'A8 回合结束、且这一回合真开出了线程就派 steward:focus-thread，标明是管家自己换的（3.2：人正写着字就不换；人点的不带这个标）（宽屏切「现在这一件」，窄屏开抽屉，两者接同一个事件）');
  }

  /* ── B：W2-2 候选列表开合 ───────────────────────────────────────────────────── */
  {
    ok(/\.steward-target-picker\[hidden\] \{ display: none; \}/.test(convCss),
      'B1 **根因守卫**：.steward-target-picker[hidden] 必须显式 display:none —— 同一规则集里那条 display:flex 是作者样式，会压过 UA 表的 [hidden]');
    // 同款守卫在本仓已有四处先例，一并看住，防止将来某一处被删掉。
    for (const [file, selector] of [
      ['css/views/steward-drawer.css', '.steward-drawer[hidden]'],
      ['css/views/steward-drawer.css', '.steward-chip-menu[hidden]'],
      ['css/views/steward-settings.css', '.steward-shield-menu[hidden]'],
      // 121-K4：右栏从浮层 #stewardNow 改成外框栅格里常驻的一列 #stewardSide，守卫跟着改名（同款仍在）。
      ['css/views/steward-board.css', '.steward-side[hidden]'],
      // 117k：用户走查「每次切进管家壳都冒出那张设置小纸」的根因 —— 头像菜单是第六处同款，
      // 建出来就 menu.hidden = true，却一直画在屏幕上盖住问候语（.steward-menu 那条 display:flex
      // 压过 UA 表的 [hidden]）。补上守卫并在这里钉住。
      ['css/views/steward-conversation.css', '.steward-menu[hidden]'],
      // 117x-M2（§11.17.3）：模型菜单里「看起来不是文本模型」那个折叠区是第七处同款 —— 它收起来
      // 靠的就是 body.hidden，而 .steward-chip-fold-body 那条 display:flex 是作者样式。少这一条
      // 守卫，折叠区就永远是展开的：折叠区没了，那些端点又回到扁平裸列表里（那正是这一刀在修的病）。
      ['css/views/steward-drawer.css', '.steward-chip-fold-body[hidden]'],
    ]) ok(read(file).includes(selector + ' { display: none; }'), `B1b 既有同款守卫仍在：${selector}`);
    // 32 号文 §4（M2）重钉 B2/B2b/B2c：composer 自己那条 document click 监听撤了 ——「点列表【外】
    // 任意处收起」现在归两处、共用本层 push 的那一份 owns 判据：
    //   ① popover 原语的捕获阶段 mousedown（判「既不在节点里、也不是锚点」就关）；
    //   ② steward-shell.js 那处捕获阶段 click（handleOutsideClick 把 owns 为假的层全关，H7b 已钉）。
    // 旧三条只问 composer 源码里有没有那三行字面量，于是监听被搬走、甚至整条删掉它照样绿；这里改成
    // 四件一起问：① 原语真做了点外关；② 那唯一一处 document click 是捕获阶段的 shell；③ composer
    // 里不再留第二路（两路都关虽然幂等，但次序假设又回来了 —— W2-2 那次就是栽在次序上）。
    const popoverSrc = read('js/popover.js');
    ok(/const onDown = e => \{ if \(!node\.contains\(e\.target\) && e\.target !== anchorEl && !anchorEl\.contains\(e\.target\)\) close\(\); \};/.test(popoverSrc)
      && /globalThis\.document\.addEventListener\('click', event => \{[\s\S]{0,220}stewardEscapeStack\.handleOutsideClick\(event && event\.target\);[\s\S]{0,40}\}, true\);/.test(shell)
      && !/doc\(\)\.addEventListener\('click'/.test(composer)
      && !/if \(!open \|\| open\.hidden\) return;/.test(composer),
      'B2 点列表外任意处收起（M2 起归 popover 原语的 mousedown ＋ shell 那处捕获阶段 click；composer 不再留第二路）');
    // 62 号第三轮 E04（2026-10-17）：117j W2-2 的「按标题去重」被推翻 —— 同名但不同 session 是两件事，
    // 折成一行等于用户没法选。候选改成按 sessionId 保留身份，重名行追加可分辨后缀（时间／sessionId 尾段）。
    ok(/export function stewardCandidateRows/.test(composer) && !/const titles = new Set\(\);/.test(composer)
      && /counts\.get\(row\.title\) < 2/.test(composer) && /row\.title \+ ' · ' \+/.test(composer),
      'B3 候选按 sessionId 保留身份（62 号 E04：同名不再折叠，重名行带可分辨后缀）');
    ok(/if \(event\.key === 'Escape'\) \{ closePicker\(true\); return; \}/.test(composer),
      'B4 Esc 收起');
    ok(composer.includes('closePicker(); targetList.clear();\n    try {'), 'B5 发送前先收起');
  }

  /* ── C：W2-3 头像跟着话走 ───────────────────────────────────────────────────── */
  {
    ok(/function parkAvatar\(\) \{[\s\S]{0,320}header\.insertBefore\(avatar, header\.firstChild\);/.test(conversation),
      'C1 park：把【同一个】头像节点送回头部');
    ok(/function moveAvatarTo\(row\) \{[\s\S]{0,320}slot\.appendChild\(avatar\);/.test(conversation),
      'C2 move：搬的是同一个节点，不复制 SVG（presence 的 data-state/.pulse/.shake 因此原样生效）');
    ok(!/createElement\('svg'\)|cloneNode/.test(conversation),
      'C2b 对话流里零 SVG 复制、零 cloneNode（历史消息的小圆点由 CSS 画）');
    // 七个销毁点：「重试」那一行（流失败与被退回的共用一处 offerRetry）、没送到的那句连同「重试」回到输入框、feed 整清、流失败移除那一行、熔断/引擎不支持移除那一行、首跑那一行随语言切换重画、重置时移除在途回复(走查 U14 引入,
    // 修前漏了 park —— 运行时切语言后头像跟着被删,locale-en-us U14d 钉行为)。少一个，头像就会被一起销毁。
    // 170-9 第八个：页面一直开着、人又回来时，还没往下说过话的那份「你不在的时候」换成新的一份（cameBack）。
    const parkSites = (conversation.match(/parkAvatar\(\);/g) || []).length;
    ok(parkSites === 8, `C3 八个销毁点各 park 一次（实测 ${parkSites}）—— 漏一个头像就跟着那一行没了，之后 presence 再也画不出来`);
    ok(/parkAvatar\(\);\s*activeStreamRow\.parentNode\.removeChild\(activeStreamRow\)/.test(conversation), 'C3c 新对话移除在途回复之前先 park');
    ok(/const redraw = \(row, draw\) => \{\s*parkAvatar\(\);[^\n]*\n\s*row\.remove\(\);/.test(conversation)
      && /firstRunRow = null;\s*redraw\(row, \(\) => renderFirstRun\(\)\)/.test(conversation),
      'C3 首跑那一行随语言重画之前先 park（同一个 redraw 先 park 再摘行；首跑与到访问候两条路都走它）');
    // 170-7：清屏时可以留下几行（你回来以后说的、按的），所以是一行一行拿走；送头像仍排在最前面。
    ok(/function clearFeed\(goes = \(\) => true\) \{\s*parkAvatar\(\);[^\n]*\n\s*for \(const row of [^\n]*if \(goes\(row\)\) row\.remove\(\);/.test(conversation),
      'C3b clearFeed 里 park 排在清空之前');
    ok(/if \(kind === 'ruyi'\) row\.appendChild\(el\('span', 'steward-avslot'\)\);/.test(conversation),
      'C4 只有管家的话有槽（用户气泡不留 36px 空位）');
    // 117l-B2 ④ 重钉（用户第五轮走查 4「很多轮的看起来有点奇怪，尤其是边边那个点」）：
    // 旧断言钉的是 117j W2-3 当时的做法 ——「历史消息的空槽画一个 8px 静态点」。用户看了十几轮
    // 之后的真实效果，判定那一列点本身就是噪音，于是那条规则整条删除（不是改样式，是不画了）。
    // 断言因此从「必须有那条规则」翻成「必须没有」；槽的尺寸契约（36px）原样保留在同一行里，
    // 由下面的 C5b/C5c companion 把「删掉点之后，正文左缘与视觉锚都还在」重新钉住。
    // 注意扫的是【剥掉注释】的 CSS：修法注释里逐字写了那条被删的选择器，不剥的话它会自己判红。
    const convCssCode = convCss.replace(/\/\*[\s\S]*?\*\//g, '');
    ok(!/\.steward-avslot:empty::before/.test(convCssCode)
      && /\.steward-avslot \.steward-avatar \{ width: 36px; height: 36px; \}/.test(convCssCode),
      'C5 历史消息的空槽不再画点（那一列灰点已删）；真头像在槽里仍缩到 36px');
    ok(/\.steward-avslot \{[\s\S]{0,200}width: 36px;/.test(convCssCode)
      && /\.steward-msg-ruyi \{ position: relative; padding-inline-start: 44px; \}/.test(convCssCode),
      'C5b companion：槽位与 44px 左内边距一个像素没动 —— 删的只是点，正文左缘不会跟着左移');
    ok(/\.steward-msg-ruyi:not\(\.is-group-start\.is-group-end\)::before \{/.test(convCssCode)
      && /background: var\(--glass-border\);/.test(convCssCode),
      'C5c companion：「这是如意在说」的视觉锚改由组的左侧竖线承担（117l-B2 ④），不是白删了一个信号');
    ok(html.includes('id="stewardPresenceDot"') && /\.steward-presence-dot \{/.test(shellCss),
      'C6 头部有那枚 6px 状态点（头像搬走之后它是头部唯一的状态投影）');
    ok(/const dot = byId\('stewardPresenceDot'\);\s*if \(dot\) dot\.dataset\.state = next;/.test(shell),
      'C7 状态点与 avatar 读同一处算出来的 next —— 一处 presence，不另起判据');
    for (const state of ['waiting_you', 'error', 'sleeping']) {
      ok(shellCss.includes(`.steward-presence-dot[data-state="${state}"]`), `C7b 状态点覆盖 ${state}`);
    }
  }

  /* ── D：W2-4 收件箱回合实时进对话流 ─────────────────────────────────────────── */
  {
    ok(/api\('\/api\/sessions\/steward\?since=' \+ encodeURIComponent\(since\) \+ '&view=transcript'\)/.test(conversation),
      'D1 走 116-4 新加的 ?since= 增量（整份拉一条长会话是几百 KB 的重复载荷）');
    ok(/let lastRenderedAt = '';/.test(conversation)
      && /if \(stampAt && stampAt > lastRenderedAt\) lastRenderedAt = stampAt;/.test(conversation),
      'D2 去重靠 createdAt 水位（ISO 8601 定长 UTC 串，字典序即时间序）');
    ok(/lastRenderedAt = '';   \/\/ 117j W2-4/.test(conversation),
      'D2b 整屏重画时水位归零（clearFeed 之后由 renderHistorySince 重新推上去）');
    // 117l-B2 ① 重钉（语义只加不改）：旧断言逐字钉的是【那一行只做一件事】—— 单语句
    // `void conversation.appendSince('')`。它钉的是 117j W2-4 当时的形状；本波在【同一个分支里】
    // 多了一件事（nudgeAvatar()：头像那记「点一下」），语句块因此从单语句变成 `{ … ; … }`。
    // 判据本身（!firstSeen && 管家模式 && trigger==='inbox'）一个字没动，所以这里只把「一行」
    // 放宽成「这个分支」，并用下面的 D3c/D3d companion 把「多出来的那件事到底是什么、有没有
    // 跑到别的分支去」重新钉死 —— 不是放宽正则让它过，是把断言拆成条件与动作两半各钉一遍。
    ok(/if \(isStewardMode\(\) && !firstSeen && lastReply\.trigger === 'inbox'\) \{[^}]*void conversation\.appendSince\(''\);[^}]*\}/.test(shell),
      'D3 只认 trigger===\'inbox\'：用户自己发的那一条是 sendToSteward 当场画的，再追加一次就重了');
    // companion ①：nudge 全文件只被调用一次，且就在这一个分支里 —— 用户自己说完一句、
    // 首次轮询、非管家模式，一律不播（否则头像会在用户打字时莫名其妙地亮一下）。
    const nudgeCalls = (shell.match(/nudgeAvatar\(\)/g) || []).length;
    ok(nudgeCalls === 2
      && /!firstSeen && lastReply\.trigger === 'inbox'\) \{ nudgeAvatar\(\);/.test(shell),
      `D3c companion：nudgeAvatar 只有「定义 1 ＋ 调用 1」两处，调用点就在 inbox 那一分支的第一句（实测 ${nudgeCalls} 处）`);
    // companion ②：这记动效【零计时器】—— 类由 animationend 摘，本文件的 setTimeout 仍然是 0
    // （setInterval 恰好一处那条由 steward-avatar.static F1 / steward-shell.static C2a 各钉一遍）。
    ok((shell.match(/setTimeout\(/g) || []).length === 0
      && /return nodStewardFigure\(byId\('stewardAvatar'\)\);/.test(shell) && !/setTimeout|setInterval/.test(read('js/steward-avatar.js'))
      && /addEventListener\('animationend', event => \{ if \(ONCE\[event\.animationName\]\)/.test(read('js/steward-avatar.js')),
      'D3d companion：nudge 靠 animationend 摘类，steward-shell.js 仍然零 setTimeout');
    ok(/const firstLook = !lastStateAt;\s*lastStateAt = Date\.now\(\);/.test(shell) && /const firstSeen = firstLook;/.test(shell),
      'D3b 首次轮询跳过（那一条属于进壳之前，enterVisit 已经画过）；第一眼还没有回话的，后来到的第一条不算首次');
    ok(/appendSince,/.test(conversation),
      'D4 对话流的写口只有 conversation 模块，壳层不碰 feed 的 DOM');
  }

  /* ── E：W2-5 刷新节拍 ───────────────────────────────────────────────────────── */
  {
    // 三个模块统一：表按各自的 5s 下限起，真要不要拉由每一拍自己判。动态换表会多一处 clearInterval
    // 或多一个 start/stop 调用点，撞上 steward-avatar.static C2a 与 steward-drawer.static C1/C3b。
    // 轮询生命周期收编（前端架构债第一批）重钉 E1／E2／E3 的前半句：起表那一处从 `pollTimer = setInterval(…)`
    // 搬进 createPollLifecycle 的 arm（steward-chips.js 一份），周期参数一个字没动。
    ok(/arm: \(\) => setInterval\(pollSlice, STEWARD_DRAWER_POLL_MS_MIN\),/.test(drawer),
      'E1 抽屉的表按 5s 下限起');
    // 121-K2b（34 号文 §6.2／§6.4）**重钉 E1b／E2／E3**：三处 due 都多了最外面一档 —— 事件流连着时
    // 它们只是【兜底心跳】（STEWARD_POLL_MS_CONNECTED＝30 s，常量仍只有 steward-chips.js 那一份），
    // 断开才回到今天那两档。被钉的事一个字没变：表按 5 s 下限起（E1／E2／E3 的前半句），真要不要拉
    // 由每一拍自己判，而且后端下限没动（E4，pollIntervalMs 仍在最里层）。
    // 反向验证（三条各做过）：把 STEWARD_POLL_MS_CONNECTED 换回各自的 *_POLL_MS_MIN → 本条真红。
    ok(/const due = streamConnected \? STEWARD_POLL_MS_CONNECTED : \(wasLive \? STEWARD_DRAWER_POLL_MS_MIN : pollIntervalMs\(\)\);/.test(drawer),
      'E1b 连接时 30 s 兜底；断开后有在跑的回合就每拍都拉，否则仍按 config.stewardPollMs');
    // 117s-B 把「真→假」那一支改成了对称的边沿判定：live 只要变了（真→假 = 刚收工，假→真 = 递话后又活了）
    // 当拍都重拉事项切片。钉的是「边沿变化那一拍重拉」这件事，不再钉旧的一行写法。
    ok(/const nowLive = isLive\(\);\s*\n\s*if \(wasLive !== nowLive\) await loadMissionSlice\(\);/.test(drawer),
      'E1c 回合刚结束（live 真→假）当拍把事项行与快照一并重拉 —— 「已收工」要立刻看见');
    ok(/arm: \(\) => setInterval\(\(\) => \{ void pollTick\(\); \}, STEWARD_BOARD_POLL_MS_MIN\),/.test(board)
      && /const due = streamConnected \? STEWARD_POLL_MS_CONNECTED : \(anyThreadRunning\(\) \? STEWARD_BOARD_POLL_MS_MIN : pollIntervalMs\(\)\);/.test(board),
      'E2 看板同一条节拍纪律');
    ok(/arm: \(\) => setInterval\(pollStewardTick, STEWARD_POLL_MS_MIN\),/.test(shell)
      && /const due = streamConnected \? STEWARD_POLL_MS_CONNECTED : \(stewardPollFast\(\) \? STEWARD_POLL_MS_MIN : pollIntervalMs\(\)\);/.test(shell),
      'E3 壳层状态轮询同一条节拍纪律');
    // 121-K2b 新钉（§6.4 的三条语义）：四处兜底轮询的「连接时那一档」是【同一个常量】，而且它
    // ≥30 s；四个文件仍然各自恰好一处 setInterval／一处 clearInterval（推送不许换来第二套计时）。
    const experience = read('js/session-experience.js');
    const chipsMod2 = await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-chips.js')).href);
    const countOf = (source, re) => (source.match(re) || []).length;
    ok(chipsMod2.STEWARD_POLL_MS_CONNECTED >= 30000
      && [drawer, board, shell].every(src => /STEWARD_POLL_MS_CONNECTED/.test(src))
      && countOf(read('js/steward-chips.js'), /STEWARD_POLL_MS_CONNECTED = /g) === 1,
      `E6 连接时的兜底节拍 ≥30 s 且只有一份定义（实测 ${chipsMod2.STEWARD_POLL_MS_CONNECTED} ms，定义处 1）`);
    ok([drawer, board, shell, experience].every(src => countOf(src, /setInterval\(/g) === 1 && countOf(src, /clearInterval\(/g) === 1),
      `E7 四个消费者各自仍然恰好一处 setInterval／一处 clearInterval（实测 ${[drawer, board, shell, experience].map(src => `${countOf(src, /setInterval\(/g)}:${countOf(src, /clearInterval\(/g)}`).join(' ')}）`);
    // 2.0 那张「它正在跑」卡是唯一一处【连接时连表都不开】的：它的每一次变化都有一帧 thread.live
    // 打头（§6.1 每会话 ≥500 ms），3 s 一拍比推送慢，纯属白烧。断连即回到 3 s（C5 仍钉着那个数）。
    ok(/if \(liveStreamConnected\) return false;/.test(experience)
      && /const LIVE_TURN_POLL_MS = 3000;/.test(experience),
      'E8 2.0 在途卡：连接时不开表（liveTurnPollable 第二道门），断连即回到 3 s');
    // 121-K2b 新钉：新叶子 js/event-stream.js 的两件事 ——
    //   ① 帧解析是【纯函数】，可 Node import 跑真值表（SSE 的四种行、多行 data、注释行心跳、
    //      坏 JSON 不掀翻；`id` 只认真带 id 的那一帧 —— presence.ack 不带 id 是 13r 刻意的，
    //      把它当成 Last-Event-ID 的新位置会让断线补发跳过别人没收到的帧）；
    //   ② 它只 import net.js 的 apiRaw（零第三方库、零 token 自拼、零全局写入、零 innerHTML）。
    const streamSrc = read('js/event-stream.js');
    const streamMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'event-stream.js')).href);
    const framePing = streamMod.parseEventStreamBlock(': ping');
    const frameFull = streamMod.parseEventStreamBlock('id: 7\nevent: thread.state\ndata: {"sessionId":"s1","state":"running"}');
    const frameMulti = streamMod.parseEventStreamBlock('event: thread.done\ndata: {"a":\ndata: 1}');
    const frameAck = streamMod.parseEventStreamBlock('event: presence.ack\ndata: {"lens":"steward"}');
    const frameBad = streamMod.parseEventStreamBlock('id: 9\nevent: thread.live\ndata: {oops');
    ok(framePing === null
      && Boolean(frameFull) && frameFull.id === '7' && frameFull.event === 'thread.state' && frameFull.data.state === 'running'
      && Boolean(frameMulti) && frameMulti.data && frameMulti.data.a === 1
      && Boolean(frameAck) && frameAck.id === '' && frameAck.data.lens === 'steward'
      && Boolean(frameBad) && frameBad.event === 'thread.live' && frameBad.data === null,
      `E9 帧解析真值表：注释行（心跳）不是帧、id/event/data 三行齐全、多行 data 按 \\n 拼、presence.ack 不带 id、坏 JSON 丢载荷保事件名（实测 ${JSON.stringify([framePing, frameFull, frameMulti, frameAck, frameBad])}）`);
    const streamImports = [...streamSrc.matchAll(/^import .*from '([^']+)';$/gm)].map(match => match[1]);
    // 扫的是【剥掉注释】的源码：文件头注释里逐字写着「要带 x-wcw-token 请求头」「不直调 fetch」，
    // 不剥的话写下纪律的那几句会把自己判红（与本仓其它 static 件同一条 stripComments 纪律）。
    const streamCode = streamSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    ok(JSON.stringify(streamImports) === JSON.stringify(['./net.js'])
      && !/\bfetch\(/.test(streamCode) && !/authHeaders\(/.test(streamCode) && !/x-wcw-token/.test(streamCode)
      && !/globalThis\.[A-Za-z_$][\w$]*\s*=/.test(streamCode) && !/\.innerHTML\s*=/.test(streamCode)
      && streamMod.EVENT_STREAM_ROW_EVENTS.length === 6   // 128f-⑫ 5 → 6:thread.removed(删除修前一帧都不派)
      && streamMod.EVENT_STREAM_ROW_EVENTS.includes('thread.adopted')
      && streamMod.EVENT_STREAM_ROW_EVENTS.includes('thread.removed')
      && streamMod.EVENT_STREAM_LIVE_EVENT === 'thread.live'
      && streamMod.EVENT_STREAM_RETRY_MAX_MS === 30000,
      `E10 新叶子只 import net.js 的 apiRaw（零裸 fetch、零 token 自拼、零全局写入、零 innerHTML）；线上事件名登记表 6+1 条、退避封顶 30 s（实测 imports=${JSON.stringify(streamImports)}）`);
    ok(/Math\.max\(STEWARD_DRAWER_POLL_MS_MIN, raw\)/.test(drawer)
      && /Math\.max\(STEWARD_BOARD_POLL_MS_MIN, raw\)/.test(board)
      && /Math\.max\(STEWARD_POLL_MS_MIN, raw\)/.test(shell),
      'E4 **后端下限一个字没动**：pollIntervalMs 仍是 config.stewardPollMs 按 5000 clamp，5s 只是前端节拍');
    ok(/function settledHead\(\) \{[\s\S]{0,400}if \(!\(Number\(session && session\.turnSeq\) > 0\)\) return '';/.test(drawer),
      'E5 三问的「已收工 · 用时 X」只在真跑过回合时才说（一回合没跑过说「收工」是撒谎）');
    ok(/\(view && view\.head\) \|\| settledHead\(\) \|\| t\('stewardShell\.drawer\.none'\)/.test(drawer),
      'E5b 优先级：真活动 > 已收工 > 暂无（绝不因为「线程在跑」就编一个 thinking）');
  }

  /* ── F：117j 第二批（其余 P1 + 顺手的 P3-3）───────────────────────────────────── */
  {
    const app = read('app.js');
    const providerSettings = read('js/provider-settings.js');
    const chipsMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-chips.js')).href);
    const chipsSrc = read('js/steward-chips.js');

    // 121-K6a（34 号文 §13.8 K5 登记③）：classic-1 立的 permissionSwitchNeedsConfirm／
    // permissionConfirmText 随 121-K5 删掉的 #permSelect 一起零应用调用点，本刀删除两函数体。
    // F1–F1d 从「钉真值表」改钉「不存在」——反向验证：把两个函数任写回一个 → 本条当场红。
    ok(chipsMod.permissionSwitchNeedsConfirm === undefined && chipsMod.permissionConfirmText === undefined
      && !/export function permissionSwitchNeedsConfirm/.test(chipsSrc)
      && !/export function permissionConfirmText/.test(chipsSrc),
      'F1 permissionSwitchNeedsConfirm／permissionConfirmText 已删（121-K5 的 #permSelect 退役后零应用调用点）');
    // 121-K5（34 号文 §3.1）：经典壳顶栏那条 #permSelect 下拉（连同 #permChip 与那张四档单选卡）
    // 退役 —— 权限只剩两处：顶栏盾牌（新任务默认）与线程头那一枚 chip（这条线程）。确认闸因此
    // 也只剩两个读点，判据仍然是 steward-chips.js 那一份（F1–F1d 逐条钉着它的真值表）。
    // 反向验证：把 steward-settings 的 STEWARD_PERMISSION_CONFIRM_MODES 判定拆掉 → 本条当场红。
    const stewardSettingsSrc = read('js/steward-settings.js');
    ok(/STEWARD_PERMISSION_CONFIRM_MODES\.includes\(mode\)/.test(stewardSettingsSrc)
      && /showPermissionConfirm\(mode, accepted => setDefaultPermission\(accepted\)/.test(stewardSettingsSrc)
      && !/permissionSwitchNeedsConfirm\(e\.target\.value/.test(app),
      'F1e 全自动的确认闸读的就是这个单点：盾牌那一路在（2.0 顶栏那条下拉已退役）');
    // 117s-C：组合根多了两行——把 renderMarkdownInto/highlightIn 注入管家壳（全仓唯一的 markdown+XSS 净化路径
    // 就是靠注入拿到的，经典壳六个消费面同款）。上限随之 1277→1279；frontend-domains D45 的硬顶 1280 仍在，
    // 再长一行就得拆 app.js。
    ok(app.trimEnd().split(/\r?\n/).length <= 1279,
      `F1f 组合根没有因为本片长胖（117j 纪律「app.js 不增行」；实测 ${app.trimEnd().split(/\r?\n/).length} 行）`);

    // B2：全局配置写完就刷一次读面，落在【唯一写口】里 = 谁写都刷（当初漏掉三处就是因为
    // 让每个调用方各补一次）。121-K5：要刷的那一面从退役的 #permChip 换成线程头那一组 chip ——
    // 「跟随全局」的权限档与引擎路由都是从 state.config 读出来的，全局一变它就该跟上。
    ok(/^\s*onEngineConfigChanged\(\);$/m.test(providerSettings)
      && /state\.config = res\.config;/.test(providerSettings)
      && !/renderPermChip/.test(providerSettings),
      'F2 B2：任何一处写全局配置都会刷新线程头那组 chip（放在 saveConfigPartial 里 = 谁写都刷）');

    // UX-F2：引擎问题分两种人话，后端给了 message 就原文照登（3.3：不是页面的语言就不登，按下面几种情形说）。
    ok(/const message = sayable\(String\(\(info && info\.message\) \|\| ''\)\.trim\(\), t\);\s*if \(message\) return message;/.test(conversation),
      'F3 UX-F2：后端的 message 原文照登（它比前端更知道是哪一种）');
    ok(/t\('stewardShell\.chat\.engineNotListed', \{ provider: configured \}\)/.test(conversation)
      && /: t\(settingsChoose\(cfg\) \? 'stewardShell\.chat\.engineUnsupported' : 'stewardShell\.chat\.chooseModel'\)/.test(conversation),
      'F3b 没有 message 时按「管家端点配了却不在列表里」二选一；设置里还没选过模型的（3.4），说去给管家选一个');
    for (const loc of ['zh-CN', 'en-US']) {
      const cat = JSON.parse(read('locales/' + loc + '.json'));
      ok(typeof cat['stewardShell.chat.engineNotListed'] === 'string' && cat['stewardShell.chat.engineNotListed'].length > 0,
        `F3c ${loc} 有 engineNotListed`);
    }
    ok(/use\.classList\.add\(STEWARD_PRIMARY_CLASS\);/.test(conversation),
      'F3d copy-P3-3：主动作（真能解决问题的那一个）用统一的金色主按钮类');

    // copy-P1-1：※ 里不再漏工具 id。
    // 117n-M1 重钉（用户「查下有没有能合并的功能」走查）：STEWARD_TOOL_LABEL_KEYS 这张纯常量表从
    // steward-settings.js 搬到了 steward-chips.js（零 import 的叶子模块，settings/conversation 两个
    // 消费方原本就已经在 import 它的别的导出）。搬家切断了「conversation → settings」这条边——
    // conversation 原来【只】为了这张表才 import settings.js；这一步是给「settings/board 反过来
    // import steward-conversation.js 的 stewardErrorText 等函数」腾位置，不切断这条边就会造出循环
    // import。表本身一个字没变：settings.js 仍然 import 它并原样 re-export，老的
    // `mod.STEWARD_TOOL_LABEL_KEYS` 用法（steward-settings.static.e2e.js 的 H4）不受影响——
    // 新判据比原来更强：不但要求「前端只有一份」，还要求 conversation.js 不再对 settings.js 有
    // 任何依赖（模块依赖边被真的切断了，不只是表没抄两份）。
    // 117q 重钉（理由：117o 那一刀把 stewardSayFromPartial 也搬进 steward-chips.js 这个零 import 的叶子
    // 模块，于是 conversation.js 的那行 import 从 `{ STEWARD_TOOL_LABEL_KEYS }` 变成
    // `{ STEWARD_TOOL_LABEL_KEYS, stewardSayFromPartial }` —— 原判据是**整行逐字匹配**，一加符号就假红，
    // 而它想守的事实（这张表来自 chips、conversation 不依赖 settings）一秒都没被破坏。当时没重钉，
    // 这条自那时起一直红着。重钉后判据只锁「从哪个模块拿」，不再锁「那一行还有没有别的符号」，
    // 并补 F4a 把原判据真正想守的那件事钉得比修前更严：这张表在整个前端**只有一处定义**。
    ok(/import \{[^}]*\bSTEWARD_TOOL_LABEL_KEYS\b[^}]*\} from '\.\/steward-chips\.js';/.test(conversation)
      && !/from '\.\/steward-settings\.js';/.test(conversation)
      && !/(const|let|var)\s+STEWARD_TOOL_LABEL_KEYS\s*=/.test(conversation),
      'F4 工具人话表前端只有一份，住 steward-chips.js（从行动流水那边复用，不抄第二份）；conversation.js 不再依赖 steward-settings.js');
    {
      // F4a（新加的更强伴随断言）：整个 public/js 里这张表的**定义**必须恰好一处，且就在 steward-chips.js。
      // 修前只锁了 conversation.js 那一行长什么样 —— 别的文件再抄一份出来它是看不见的。
      const jsDir = path.join(ROOT, 'ruyi-workbench', 'app', 'public', 'js');
      const definers = fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).filter(f => {
        const src = fs.readFileSync(path.join(jsDir, f), 'utf8');
        return /(const|let|var)\s+STEWARD_TOOL_LABEL_KEYS\s*=/.test(src);
      });
      ok(definers.length === 1 && definers[0] === 'steward-chips.js',
        `F4a 这张表在整个 public/js 里只有一处定义，且就在 steward-chips.js（实测定义方：${definers.join(', ') || '无'}）`);
    }
    // 三级回落：后端标签（是页面的语言才用）> 前端 i18n 表 > 工具 id（前两道都落空才用 id，那是诚实兜底）。
    // 段落用 functionBlock 切出来核，不手写跨行切片；permissionActText 带 state/t，按钮才会说页面的语言。
    const labelFn = functionBlock(conversation, 'toolLabelOf');
    ok(labelFn.includes("const backend = String((row && row.label) || '').trim();")
      && labelFn.includes('if (backend && speaksPage(backend, t)) return backend;')
      && labelFn.includes("const key = STEWARD_TOOL_LABEL_KEYS[String((row && row.tool) || '')];")
      && labelFn.includes("return backend && (permissionActText(row, state, t)?.label || serverReceiptText(row, t)) || (key ? String(t(key)) : backend || String((row && row.tool) || ''));"),
      'F4b 三级回落：后端标签（是页面的语言才用）> 前端 i18n 表 > 工具 id（前两道都落空才用 id，那是诚实兜底）');
    ok(/tool: toolLabelOf\(row\),/.test(conversation),
      'F4c ※ 浮层那一行读的就是它');

    // UX-F5：回执说线程名，不说按钮全文。
    ok(/stewardShortTitle\(act\.sessionTitle \|\| act\.label \|\| act\.sessionId\)/.test(conversation),
      'F5 UX-F5：open_thread 回执优先读 sessionTitle —— 否则会出「打开了「打开「X」」」');
    // sessionTitle 的值由 steward-talk-kept.test.js 在点击后核对，兼容对象属性简写。
    const openThread = /\bkind\s*:\s*['"]open_thread['"]/g;
    const digestActs = functionBlock(conversation, 'renderDigestActs');
    ok((conversation.match(openThread) || []).length === 1
      && /kind: 'open_thread', sessionId: String\(focus\.sessionId\), primary: true, sessionTitle,/.test(digestActs),
      'F5b 只有问候区的 renderDigestActs 构造 open_thread 动作，并带上线程名');
  }

  /* ── G：117j 第三批（P2/P3 + classic-3/4）───────────────────────────────────── */
  {
    const chips = read('js/steward-chips.js');
    // 32 号文 §4（M1-b）：G4 的 chip 那一条改问 popover 原语（焦点归还搬去了那里）。
    const popoverSrc = read('js/popover.js');
    const settings = read('js/steward-settings.js');
    // 121-K5：steward-classic-window.js 整文件退役（见下面 G9）。
    const shellMode = read('js/shell-mode.js');
    const chipsMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-chips.js')).href);
    const { stewardEscapeStack } = chipsMod;

    // UX-F3/F4：Esc 逐层。栈是纯内存的，可以直接在 Node 里跑真值表。
    ok(typeof stewardEscapeStack === 'object' && typeof stewardEscapeStack.push === 'function',
      'G1 Esc 栈是可 Node import 的共享原语（住零 import 的叶子模块，四个子域直接 import）');
    {
      const order = [];
      const releaseA = stewardEscapeStack.push(() => { order.push('a'); return true; });
      const releaseB = stewardEscapeStack.push(() => { order.push('b'); return true; });
      ok(stewardEscapeStack.handleEscape() === true && order.join(',') === 'b',
        `G1b 栈顶先关（后 push 的先响应；实测 ${JSON.stringify(order)}）`);
      releaseB();
      order.length = 0;
      ok(stewardEscapeStack.handleEscape() === true && order.join(',') === 'a',
        'G1c 注销之后轮到下一层');
      releaseA();
      const closedNothing = stewardEscapeStack.push(() => false);
      const real = stewardEscapeStack.push(() => { order.push('real'); return true; });
      order.length = 0;
      ok(stewardEscapeStack.handleEscape() === true && order.join(',') === 'real',
        'G1d 返回 false 的层表示「我没开着」，继续往下问');
      real(); closedNothing();
      const boom = stewardEscapeStack.push(() => { throw new Error('boom'); });
      ok(stewardEscapeStack.handleEscape() === false,
        'G1e 一个抛错的层不会把 Esc 整条吃掉（当它没关掉，继续往下）');
      boom();
      ok(stewardEscapeStack.size() === 0, 'G1f 用例自己清干净了（栈是模块级共享状态）');
    }
    ok(/if \(event\.key !== 'Escape' \|\| !isStewardMode\(\)\) return;\s*if \(stewardEscapeStack\.handleEscape\(\)\) event\.stopImmediatePropagation\(\);/.test(shell),
      'G2 唯一那处 keydown 住 steward-shell.js；栈里没东西就不拦，抽屉/看板自己那两路照常收到');
    ok(shell.indexOf("addEventListener('keydown'") < shell.indexOf('composer.bindStewardComposer()'),
      'G2b 它【注册在抽屉/看板之前】—— 同型监听按注册顺序触发，这就是「栈顶先关」成立的原因');
    for (const [name, source] of [['chip 菜单', chips], ['盾牌菜单', settings], ['※ 浮层与头像菜单', conversation], ['候选列表', composer]]) {
      ok(/stewardEscapeStack\.push\(/.test(source), `G3 ${name} 进 Esc 栈`);
    }
    ok((conversation.match(/stewardEscapeStack\.push\(/g) || []).length === 2,
      'G3b ※ 浮层与头像菜单各一处（两个都要，不是只挂一个）');
    // 32 号文 §4（M1-b）重钉「chip」那一条：开合（含焦点归还）搬进了两壳共用的 popover 原语 ——
    // 焦点归还这件事一秒都没消失，只是从 chips 的 closeMenu 挪进了 popover.js 的 closePopover，
    // 锚点就是那颗 chip。原判据只问「chips 源码里有没有 owner.button.focus() 这个字面量」，
    // 这里补成三件一起问：① popover 原语里真把焦点还给 anchor；② chips 开菜单时用的 anchor 就是
    // 那颗 chip 按钮（popover(chip.button, …)）；③ chips 里不再留第二处 focus（不许两路竞争）。
    // 比原来强：原来那条就算 focus 被搬走、甚至没人再归还焦点，也照样绿。
    ok(popoverSrc.includes('anchor.focus()')
      && /popover\(chip\.button,/.test(chips)
      && !/owner\.button\.focus\(\)/.test(chips),
      'G4 copy-P2-4/5：chip 关掉时把焦点还回触发它的控件（M1-b 起由 popover 原语的锚点归还，且只有这一处）');
    // 32 号文 §4（M2）重钉「※」那一条：※ 浮层的开合（含焦点归还）也搬进了两壳共用的 popover 原语
    // —— 焦点归还这件事一秒都没消失，只是从 closeWhy 挪进了 popover.js 的 closePopover，锚点就是那枚
    // ※ 触发器。与上面 G4 的 chip／头像两条同口径、同样比原来强：原来那条只问「conversation 源码里
    // 有没有 trigger.focus() 这个字面量」，焦点被搬走、甚至没人再归还它也照样绿。这里补成三件一起问：
    // ① 原语里真把焦点还给 anchor；② 开浮层用的 anchor 就是那枚 ※（popover(trigger, …)）；③ 本模块
    // 里不再留第二处 focus（不许两路竞争）。
    for (const [name, source, needle] of [
      ['盾牌', settings, 'btn.focus()'],
    ]) ok(source.includes(needle), `G4 copy-P2-4/5：${name} 关掉时把焦点还回触发它的控件`);
    ok(/popover\(avatar, /.test(conversation) && !/avatar\.focus\(\)/.test(conversation),
      'G4 copy-P2-4/5：头像菜单关掉时把焦点还回头像（M2 起由 popover 原语的锚点归还，且只有这一处）');
    ok(/popover\(trigger, /.test(conversation) && !/trigger\.focus\(\)/.test(conversation),
      'G4 copy-P2-4/5：※ 浮层关掉时把焦点还回句尾那枚 ※（M2 起由 popover 原语的锚点归还，且只有这一处）');
    ok(/avatar\.setAttribute\('aria-controls', menu\.id\)/.test(conversation)
      && /btn\.setAttribute\('aria-controls', 'stewardShieldMenu'\)/.test(settings)
      && /chip\.setAttribute\('aria-controls', 'stewardTargetPicker'\)/.test(composer),
      'G4b 三处浮层都有 aria-controls（读屏要知道这颗按钮控制的是哪一块）');

    // copy-P2-2：倒计时不在 aria-live 区刷屏。
    ok(/face\.setAttribute\('aria-hidden', 'true'\);/.test(conversation)
      && /btn\.setAttribute\('aria-label', t\('stewardShell\.chat\.undo'\)\);/.test(conversation)
      && !/btn\.textContent = t\('stewardShell\.chat\.undoCountdown'/.test(conversation),
      'G5 copy-P2-2：数字进 aria-hidden 的 span，按钮 aria-label 固定「撤回」（feed 是 aria-live 区，每秒改一次文本读屏会一路念下去）');

    // copy-P2-3：presence 文案没变就不重写。
    ok(/if \(text && text\.textContent !== label\) text\.textContent = label;/.test(shell),
      'G6 copy-P2-3：presence 文案先比再写（它也在 aria-live 区，赋同样的值也会被念一遍）');

    // copy-P3-1 / P3-4。
    ok(conversation.includes("names.join(t('stewardShell.chat.listSeparator'))"), 'G7 附件列表分隔符走 i18n');
    for (const loc of ['zh-CN', 'en-US']) {
      const cat = JSON.parse(read('locales/' + loc + '.json'));
      ok(typeof cat['stewardShell.chat.listSeparator'] === 'string', `G7b ${loc} 有 listSeparator`);
    }
    ok(/const keys = \{ ArrowLeft: -1, ArrowRight: 1 \};/.test(drawer) && /event\.key === 'Home'/.test(drawer) && /event\.key === 'End'/.test(drawer),
      'G8 copy-P3-4：抽屉页签支持 ←/→ 与 Home/End（它已经是正经 tablist，此前只能一个个 Tab 过去）');

    // classic-3 / classic-4。
    // 121-K5：G9 翻面 —— 117j classic-3 修的是「返回标记残留」，而返回标记本身随
    // steward-classic-window.js 整文件退役了（§3.2）。没有标记就没有残留：「在工作台打开」
    // 收成 shell-mode.js 的 openInWorkbench 两步（切视角 ＋ openSession），零 sessionStorage。
    // 反向验证：谁把 sessionStorage 写回 shell-mode.js（想再造一条返回带）→ 本条当场红。
    // 比对【剥过注释】的源码：头注里正写着「原来外带一个 sessionStorage 返回标记」——
    // 不剥注释就会被自己的说明文字判红（117q-B3b 踩过同一个坑的反面）。
    const shellModeCode = shellMode.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    ok(/async function openInWorkbench\(sessionId\) \{/.test(shellModeCode)
      && /applyShellMode\('classic'\);/.test(shellModeCode)
      && !/sessionStorage/.test(shellModeCode),
      'G9 classic-3：返回标记这件事整段退役（「在工作台打开」＝切视角＋openSession，零 sessionStorage）');
    ok(/if \(visit\.newVisit !== true\) \{\s*try \{ history = await api\('\/api\/sessions\/steward' \+ '\?view=transcript'\); \}/.test(conversation),
      'G10 classic-4：新到访不去拉那条还没落盘的管家会话（那一发必然 404，而 newVisit 分支压根不用 messages）');
  }


  /* ── H：117k（用户第三轮走查 · 2026-09-07 真机端到端）───────────────────────── */
  {
    const chips = read('js/steward-chips.js');
    const settings = read('js/steward-settings.js');
    const nav = read('js/navigation-controls.js');
    const uiModeCss = read('css/themes/ui-modes.css');

    // H1 简易模式下的「死键」（117k）：修前靠 JS 白名单与 CSS 隐藏清单互补来防。2026-10 设置补全之后设置页不再按界面模式
    // 藏页签，两张表都退役 —— 死键这一族从根上没了；这里改钉「两张表都不在了」，防有人只回退一半又造出死键。
    const stabs = [...html.matchAll(/data-stab="([a-z]+)"/g)].map(m => m[1]);
    const hidden = [...uiModeCss.matchAll(/:root\[data-ui-mode="simple"\] #settingsTabs button\[data-stab="([a-z]+)"\]/g)].map(m => m[1]);
    ok(stabs.length > 0 && hidden.length === 0 && !/SETTINGS_SIMPLE_TABS/.test(nav),
      'H1 简易模式没有死键：设置页签既没有 CSS 隐藏清单、也没有 JS 白名单' + (hidden.length ? '（仍被藏：' + hidden.join('、') + '）' : ''));
    ok(stabs.includes('steward') && !hidden.includes('steward'), 'H1c 管家页签在简易模式可达（管家总开关是它唯一的入口）');

    // H2 恢复位那句话只写不清 → 进得去就擦掉。
    ok(/const clearStatusText = \(\) => \{/.test(shell) && /clearStatusText\(\);/.test(shell)
      && /available = canEnterSteward\(\);\s*\n\s*if \(available\) \{\s*\n\s*clearStatusText\(\);/.test(shell),
      'H2 准入通过就擦掉「管家还没打开，已回到经典布局」（它是 role=status aria-live，留着就是一句会被念出来的假话）');

    ok(composer.includes('return picked;') && composer.includes('if (target) await conversation.handOff('), 'H3 手选直递');
    ok(composer.includes('stewardShortTitle(target.title)'), '手选使用显示短名');

    // H4 抽屉的任务名：读行里的 missionTitle（116-5b 已经加了）。
    // 121-K6b：那句回落搬进 missionName()，落点从「① 事项行」换成【卡头的面包屑】（§2.6，只在
    // 多线程任务时出现）；末级回落从 missionId 改成空串 —— 界面上永远不该出现内部 id，读不到
    // 名字就整段不出面包屑。判据本身一个字没松：仍然是 missionTitle > displayTitle > title。
    ok(/threadShownTitle\(\{ displayTitle: root\.missionTitle \|\| root\.displayTitle, title: root\.title \}/.test(drawer)
      && /function missionName\(\)/.test(drawer),
      'H4 抽屉的任务名读行里的 missionTitle（显式容器＝用户起的名；派生＝那条线程的显示名）');

    // H5 抽屉第一帧不拿内部 id 冒充名字。
    // 显示占位的 loading 闸由发起打开的代际释放；回答框可以在更新的刷新交付数据时聚焦。
    const currentOpenReady = 'if (sessionId === id && drawerReadGeneration === openGeneration) { loading = false; renderAll(); }';
    ok(/let loading = false;/.test(drawer) && /loading = true;/.test(drawer)
      && drawerOpenBody.includes(currentOpenReady),
      'H5 抽屉有「读取中」闸：数据到之前不画占位事实');
    const drawerRefreshAt = drawerOpenBody.indexOf('try { await refreshOnce(); }');
    const requestFocusAt = drawerOpenBody.indexOf("pendingAskFocus = wantFocus || emptiesAskBox ? id : '';");
    ok(requestFocusAt >= 0 && drawerRefreshAt > requestFocusAt && drawerOpenBody.indexOf(currentOpenReady) > drawerRefreshAt
      && !drawerOpenBody.includes('focusAsk()'),
      'H5d 打开线程只登记待交付的焦点；首次刷新结束时仅当前代际可以撤下占位');
    // 3.1 走查重钉：「它最后说」的原话改经注入的 markdown 渲染器画（paintQuote），占位句仍走纯文本 ——
    // 闸一个字没松：有原话就画原话，没有时读取中说「读取中」、读完了才说「还没说过话」。
    ok(/titleNode\.textContent = name \|\| \(loading \? t\('stewardShell\.drawer\.loading'\) : sessionId\);/.test(drawer)
      && /if \(said\) \{ paintQuote\(quote, withCutMark\(said, whole\)\); return; \}\s*\n\s*paintQuote\(quote, loading \? t\('stewardShell\.drawer\.loading'\) : t\('stewardShell\.drawer\.lastSayEmpty'\), \{ plain: true \}\);/.test(drawer),
      'H5b 三处占位都过闸：标题不落回 sess_xxxx、事项行不说「未归事项」、它刚说不说「它还没说过话」');
    for (const loc of ['zh-CN', 'en-US']) {
      const cat = JSON.parse(read('locales/' + loc + '.json'));
      ok(typeof cat['stewardShell.drawer.loading'] === 'string', `H5c ${loc} 有 drawer.loading`);
    }

    // H6 答完待决补一次延迟复读。
    ok(/await refreshOnce\(\);\n[\s\S]{0,400}lastPollAt = 0;\n  \}/.test(drawer) && !/setTimeout\(/.test(drawer),
      'H6 答完待决后把节拍闸清零，让已经在跑的那张表下一拍真的去拉一次（不加新计时器：抽屉零 setTimeout 是 C2 的契约）');

    // H7「点界面别的地方，所有菜单自动收回」：一处监听、一处判定、五处浮层各自给 owns。
    ok(/handleOutsideClick\(node\) \{/.test(chips) && /if \(!layer \|\| !layer\.owns\) continue;/.test(chips)
      && /try \{ inside = layer\.owns\(node\) === true; \} catch \{ inside = true; \}/.test(chips),
      'H7 Esc 栈同时管「点别处收回」：判据抛错一律当【点在里面】（宁可不关，绝不误关用户正在点的那个）');
    ok(/globalThis\.document\.addEventListener\('click', event => \{[\s\S]{0,220}stewardEscapeStack\.handleOutsideClick\(event && event\.target\);[\s\S]{0,40}\}, true\);/.test(shell),
      'H7b 只有一处 document click，且是【捕获阶段】（冒泡的话，同一次点击里刚被别的处理器打开的菜单会当场被关掉）');
    ok(/stewardEscapeStack\.push\(\s*\(\) => \{ if \(!openMenu\) return false; closeMenu\(\); return true; \},/.test(chips)
      && /stewardEscapeStack\.push\(closeWhy,/.test(conversation)
      && /stewardEscapeStack\.push\(closeMenu,/.test(conversation)
      && /stewardEscapeStack\.push\(\s*\(\) => \{ if \(!shieldOpen\) return false; closeShield\(\); return true; \},/.test(settings)
      && /\}, node => \{\s*\n\s*const own = byId\('stewardTargetPicker'\);/.test(composer),
      'H7c 五处浮层（chip 菜单／※／头像菜单／盾牌／递送候选）都带上了 owns 判据');
  }

  /* ── I：117l（用户第四轮走查 · 2026-09-07 下午，三张截图）───────────────────── */
  // I1 ② 每句话都到管家；I2 ⑥ 连发不再被吞；I3 ① 线程的提问要有问答框；I4 ①⑥ 递话单口不再猜通道。
  {
    ok(!composer.includes('preroute') && !conversation.includes('routeHint'), '普通消息没有话题预判');
    ok(conversation.includes('JSON.stringify({ message, ...(atts ? { attachments: atts } : {}), ...(opts && opts.startNew ? { startNew: opts.startNew } : {}), ...(opts && opts.spoken ? { spoken: true } : {}) })'), '消息、附件、「另起一件」与「是说出来的」各是各的');

    ok(convMod.STEWARD_SEND_QUEUE_MAX === 5
      && /if \(sendQueue\.length >= STEWARD_SEND_QUEUE_MAX\)/.test(conversation)
      && /if \(streaming\) \{[\s\S]{0,320}sendQueue\.push\(/.test(conversation),
      'I2 ⑥ 管家在流时用户还能接着说：第二句入队而不是被静默丢弃');
    ok(/drainQueue\(\);\s*\}\s*\}\s*\n\s*function finishReply/.test(conversation),
      'I2b 队列在当前这条流的 finally 里 shift（按序发，不并发）');

    // I3 ①「线程里的提问出来时…并没有 2.0 的那种问答框」：③ 之下多一张卡，打开线程即给焦点。
    const drawerMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-drawer.js')).href);
    ok(drawerMod.STEWARD_DRAWER_BLOCK_IDS.indexOf('stewardDrawerAsk') === 3
      && html.includes('id="stewardDrawerAskInput"')
      && /\.steward-drawer-ask\[hidden\] \{ display: none; \}/.test(read('css/views/steward-drawer.css')),
      'I3 ① 问答卡排在线程头之后，骨架在 index.html，显隐配了 [hidden] 守卫');
    const loadThread = functionBlock(drawer, 'loadThreadSlice');
    const acceptRead = loadThread.indexOf('if (id !== sessionId || generation !== drawerReadGeneration || seq !== threadReadSeq) return;');
    ok(drawerOpenBody.includes('const openGeneration = drawerReadGeneration;') && acceptRead >= 0
      && loadThread.indexOf('if (sessionRes?.ok === true') > acceptRead
      && functionBlock(drawer, 'renderAll').includes('deliverAskFocus();')
      && functionBlock(drawer, 'deliverAskFocus').includes("if (!sessionId || pendingAskFocus !== sessionId || drawerReadQuality.session.state !== 'ok' || drawerReadQuality.pending.state !== 'ok') return;")
      && functionBlock(drawer, 'closeDrawer').includes("pendingAskFocus = '';"),
      'I3b 打开线程、同代际数据到齐才聚焦问答框；旧进程/旧打开请求不得抢当前输入焦点');

    // I4 ①⑥ 递话单口：抽屉不再自己在 /api/steer 与 /api/chat/stream 之间猜通道。
    ok(/createThreadComposer\(\{/.test(drawer) && !/'\/api\/chat\/(?:say|stream)'/.test(drawer)
      && !/api\('\/api\/steer'/.test(drawer),
      'I4 ①⑥ 「直接对这条线程说」走 steward-thread-composer → /api/chat/say 单口（修前猜错就 supersede 掉待决提问）');
    ok(/t\([^?]*\? 'stewardShell\.drawer\.stoppedSince' : 'stewardShell\.drawer\.settledSince', \{ elapsed: ago \}\)/.test(drawer),
      'I4b ③ 「已收工 · 最近动过 X 前」（修前从建会话算起，真机上是「用时 770h 35m」）');
  }

  /* ── J：W4b（用户 2026-09-25 走查⑤「两颗点意义不明」）：一处 presence、一处投影 ────────────── */
  {
    const avatarCss = read('css/views/steward-avatar.css');
    const layoutCss = read('css/layout.css');
    ok(!/\.steward-presence-text::before/.test(avatarCss) && /\.steward-presence-dot \{/.test(shellCss),
      'J1 头部的状态点只有 #stewardPresenceDot 一颗：steward-avatar.css 里那枚靠 ~ 兄弟选择器取色的 ::before（头像搬进对话流后永远选不中、恒灰）整族退役');
    ok(/\.steward-shell \{ --steward-col-w: 900px; \}/.test(shellCss) && /max-width: var\(--steward-col-w\);/.test(shellCss) && /width: 100%;/.test(shellCss),
      'J2 用户走测：读宽共用一个 900 token，四行居中并受可用宽度约束');
    ok(/@container frame \(max-width: 640px\) \{\s*\.app-topbar \{ grid-template-columns: auto minmax\(0, 1fr\) auto;/.test(layoutCss)
      && /@container frame \(max-width: 480px\) \{[\s\S]{0,600}\.lens-btn > span,\s*\.app-topbar \.steward-shield-label \{[\s\S]{0,300}clip-path: inset\(50%\);/.test(layoutCss)
      && /@container frame \(max-width: 480px\) \{[\s\S]{0,900}\.app-topbar \.app-status-chip \{ display: none; \}/.test(layoutCss),
      'J3 走查⑧：≤640 顶栏三格改 auto｜1fr｜auto，≤480 分段钮与盾牌只留字形（人话收成读屏文字，不删）、状态胶囊收起');
  }

  console.log(`\nSTEWARD WALKTHROUGH STATIC E2E: ${fail ? `FAIL (${fail})` : 'ALL PASS'}`);
  process.exitCode = fail ? 1 : 0;
})().catch(error => { console.error(error && error.stack || error); process.exitCode = 1; });
