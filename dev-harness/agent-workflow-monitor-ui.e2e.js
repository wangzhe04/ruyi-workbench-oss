'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// dev-harness/agent-workflow-monitor-ui.e2e.js — Agent 工作流「运行监控」重设计的前端契约护栏（v1.5）。
//
// 零依赖、离线、node 直跑、无端口。纯静态:只读聚合前端源码(read-frontend-src.js:app.js + js/**/*.js)
// 与 styles.css,不起服务不跑浏览器。dom-contract 风格的字面量断言:把 §2 编排实时监控重设计里
// 「关键 class / 结构 / 文案 / 一键处置 wire / 语义 token 着色 / 防御式 rejected / XSS 安全」这些
// 落点固化为契约,防后续拆分/改动把它们搬没或回退。真实渲染由指挥官用 preview 工具截图核验。
//
// 判定行:`AGENT WORKFLOW MONITOR UI E2E: ALL PASS`(失败打印明细并非零退出)。
const fs = require('fs');
const path = require('path');
const { readFrontendSrc, PUB } = require('./read-frontend-src.js');

const src = readFrontendSrc();
const css = require('./read-frontend-css.js').readFrontendCss();
const zh = JSON.parse(fs.readFileSync(path.join(PUB, 'locales', 'zh-CN.json'), 'utf8'));

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
const has = (s, ...subs) => subs.every(x => s.includes(x));

// renderAgentRuns 函数体切片(供 XSS / 结构断言精确定位,避免全文件误命中)。
const rStart = src.indexOf('function renderAgentRuns(');
const rEnd = src.indexOf('async function loadAgentRuns', rStart);
ok(rStart >= 0 && rEnd > rStart, 'renderAgentRuns 函数存在且边界可定位');
const renderBody = rStart >= 0 ? src.slice(rStart, rEnd > rStart ? rEnd : undefined) : '';

// 运行记录标题:运行列表与班组画布同一口径(agentRunTitleText:翻译后的模板名 → run.title → 首个任务首行),列表最后才退到运行 ID。
// 结构锁只钉「两处共用同一个函数」;取值行为由 workflow-editor-inspector.browser 的 R1/R2 在真浏览器里钉(中英文、列表与班组)。
ok(has(renderBody, 'agentRunDisplayTitle(run)') && has(src, 'function agentRunTitleText(run)', 'return agentRunTitleText(run) || run.id;', 'runTitleText: agentRunTitleText'),
  '运行记录标题走 agentRunDisplayTitle,班组画布经 runTitleText 注入同一个 agentRunTitleText');

// ───────────── ① 聚合头（§2.7）：状态 chip + 节点 done/total + 时长 +（若有）token ─────────────
ok(has(renderBody, "'ar-agg'", 'ar-agg-chip st-', "'ar-agg-nodes'"),
  '① 聚合头容器 + 状态 chip(.ar-agg-chip.st-<status>)+ 节点计数');
ok(has(renderBody, "'ar-agg-time'") && has(src, 'function runElapsedMs', 'function fmtDuration'),
  '① 已运行时长 chip + runElapsedMs/fmtDuration 计时工具');
ok(has(renderBody, "'ar-agg-cost'") && has(src, 'function runTokenLabel'),
  '① 累计 token chip(runTokenLabel;字段缺失时返回空不显示——defensive)');

// ───────────── ② 节点卡状态徽标（§2.3）+ 全状态色标 ─────────────
ok(has(renderBody, 'wf-status-badge st-') && has(src, 'function agentStatusIcon', 'const AGENT_STATUS_ICON'),
  '② 状态徽标 .wf-status-badge.st-<status> + 图标映射');
// 各状态色标必须在 CSS 中以语义 token 上色(queued/running/succeeded/failed/rejected/skipped/waiting/cancelled/degraded)。
for (const s of ['st-running', 'st-succeeded', 'st-failed', 'st-rejected', 'st-skipped', 'st-waiting_resource', 'st-degraded'])
  ok(css.includes(s), `② CSS 定义状态色标 .${s}`);
ok(has(css, '.st-running', 'animation: pulse'), '② running 徽标脉冲动画(受全局 reduced-motion 收敛)');

// ───────────── ③ 引擎徽标（§3.2）：Claude 青花蓝 / Provider 釉里红赭 双色 ─────────────
ok(has(src, 'function agentEngineBadge') && has(renderBody, 'agentEngineBadge('),
  '③ 引擎徽标构建器 agentEngineBadge 被节点卡调用');
ok(has(src, "'wf-engine-badge eng-claude'", "'wf-engine-badge eng-provider'"),
  '③ 双引擎徽标类 eng-claude / eng-provider');
ok(has(css, '--wf-claude: var(--accent)', '--wf-provider: var(--eng-claude)'),
  '③ 引擎徽标 token 别名(Claude=--accent 青花蓝 / Provider=--eng-claude 釉里红,主题感知)');
ok(has(css, '.wf-engine-badge.eng-claude', 'var(--wf-claude)') && has(css, '.wf-engine-badge.eng-provider', 'var(--wf-provider)'),
  '③ 引擎徽标以 token 着色(不硬编码)');

// ───────────── ④ 状态语义分离（§2.4）：failed / rejected / skipped 三分 + defensive ─────────────
ok(has(src, 'function nodeDisplayStatus'), '④ nodeDisplayStatus 展示态状态派生存在');
const ndStart = src.indexOf('function nodeDisplayStatus');
const ndBody = ndStart >= 0 ? src.slice(ndStart, ndStart + 600) : '';
ok(has(ndBody, "=== 'rejected'") && has(ndBody, 'gateVerdict') && has(ndBody, 'verdict') && has(ndBody, "=== 'fail'"),
  '④ defensive:后端直发 rejected 用之;仍发 failed+gateVerdict/verdict==="fail" 时派生为 rejected');
ok(css.includes('.agent-run-card.ar-rejected') && css.includes('.agent-node.an-rejected'),
  '④ rejected 在 run/node 两级都有琥珀色标(≠failed 的红)');
ok(has(css, '.agent-node.an-rejected', 'var(--warn)') && has(css, '.agent-node.an-failed', 'var(--danger)'),
  '④ 三态分色:rejected=--warn(琥珀)、failed=--danger(红)、skipped=--muted(灰,已有 an-skipped)');
ok(css.includes('.agent-node.an-skipped'), '④ skipped 灰色标存在');

// ───────────── ⑤ 停滞/失败横幅（§2.5）：idleAborted 或等待资源+blocker ─────────────
const health = fs.readFileSync(path.join(PUB, 'js', 'run-health.js'), 'utf8');
ok(has(renderBody, 'appendRunFaults(card, run,', 'nodeStatus: nodeDisplayStatus') && has(health, 'run.persistenceDegraded', 'run.idleAborted', 'waiting_resource', 'resourceBlockers'),
  '⑤ 工具箱调用共享运行故障判据，持久化/空闲中止/资源阻塞均保留');
ok(has(health, "'workflow.health.' + fault.kind", 'for (const fault of faults)') && !!zh['workflow.health.idle'] && !!zh['workflow.health.resource'], '⑤ 并存故障逐条显示双语文案');
// 32 号文 §4（M2-b）：停止键由字面量 `t('workflow.stop')` 改为从 js/run-state.js 的唯一登记表取
// （`t(WORKFLOW_KEYS.stop)`），键值不变。原判据钉的是「源码里字面量长什么样」——属脆锁（本仓纪律 5
// 「锁不要钉文本长什么样，要钉哪件事必须成立」）。重钉为更强的结构判定：把判据**收进横幅切片**，
// 免得运行控制区那几枚 stop 按钮把断言「代答」（旧判据在全函数体里找，删掉横幅那处也照样过）。
const stallStart = renderBody.indexOf('appendRunFaults(card, run,');
const stallSlice = stallStart >= 0 ? renderBody.slice(stallStart, stallStart + 2400) : '';
ok(stallSlice.length > 0
  && has(stallSlice, 'onView:', 'revealNode(')
  && /t\(WORKFLOW_KEYS\.stop\)|t\('workflow\.stop'\)/.test(stallSlice)
  && has(stallSlice, "agentRunAction(run.id, 'stop')")
  && /stop:\s*'workflow\.stop'/.test(src),
  '⑤ 共享故障提供查看成员，紧随的运行控制保留停止动作与单一文案登记');
ok(has(css, '.workflow-run-health', 'var(--warn)'), '⑤ 共享横幅以 --warn 琥珀着色');

// ───────────── ⑥ 迭代/预算 mini 进度 + 计时 + 质量门 + 资源锁（§2.3）─────────────
ok(has(renderBody, "'wf-node-budget'", "'wf-budget-fill'") && has(renderBody, 'loopIteration', 'maxIters'),
  '⑥ 迭代/预算 mini 进度(loop 显 loopIteration,否则 iters/maxIters)');
ok(has(renderBody, "'wf-node-timer'", 'startedAt'), '⑥ 节点计时 now-startedAt');
ok(has(renderBody, "'wf-node-gate'", 'wf-gate-verdict gv-', 'wf-gate-conf') && has(renderBody, 'confidence'),
  '⑥ 质量门 verdict + 置信度环');
ok(has(renderBody, "waitingSet.has(resource)", 'blocking'), '⑥ 资源锁 chip 高亮 blocker(.blocking)');
ok(has(css, '.agent-resource-chip.blocking', 'var(--warn)'), '⑥ blocker chip 以 --warn 高亮');

// ───────────── ⑦ 失败一键处置（§5.3）：wire 到已有端点动作 ─────────────
ok(has(renderBody, "agentRunAction(run.id, 'pause')", "agentRunAction(run.id, 'resume')", "agentRunAction(run.id, 'stop')"),
  '⑦ 运行中 run:暂停/继续/停止 wire 到 pause/resume/stop');
ok(has(renderBody, "'retry_node'", '仅重试此节点', '重试此节点及下游'),
  '⑦ 失败/结束节点:重试此节点/及下游 wire 到 retry_node');
ok(has(renderBody, "t('workflow.viewError')") && /查看错误/.test(zh['workflow.viewError'] || '') && has(renderBody, "disp === 'failed' || disp === 'rejected'"),
  '⑦ 失败/判否节点另给「查看错误」');

// ───────────── ⑧ 无障碍 + XSS 安全 ─────────────
ok(has(renderBody, "setAttribute('aria-label'"), '⑧ 处置按钮带 aria-label(无障碍)');
ok(!renderBody.includes('.innerHTML'), '⑧ renderAgentRuns 不使用 innerHTML(结果/错误经 el()/textContent,XSS 安全)');

// ───────────── ⑨ 兼容:不破坏轮询协议 / 复用展开态保存 ─────────────
ok(has(src, 'function renderAgentRuns', 'async function loadAgentRuns', 'function agentRunAction'),
  '⑨ 核心函数仍在(renderAgentRuns/loadAgentRuns/agentRunAction)');
ok(has(renderBody, "'.agent-run-card'", "'.agent-node'") && has(renderBody, 'dataset.runId', 'dataset.nodeId'),
  '⑨ 保留 .agent-run-card/.agent-node 基类 + data-run-id/data-node-id(展开态保存不回归)');
// frontend2(hunt2):心跳经 agentRunsTick(列表不在屏上的那一拍跳过),周期与请求协议不变。
ok(has(src, 'setInterval(agentRunsTick, 2000)') && /function agentRunsTick\(\)\s*\{[^}]*loadAgentRuns\(\)/.test(src), '⑨ 2s 轮询协议未改');

if (fail === 0) console.log('\nAGENT WORKFLOW MONITOR UI E2E: ALL PASS');
else { console.log(`\nAGENT WORKFLOW MONITOR UI E2E: ${fail} FAIL`); process.exitCode = 1; }
