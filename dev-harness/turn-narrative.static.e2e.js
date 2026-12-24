'use strict';
require('./lib/self-isolate-home.js'); // 本件 require 产物 server.js 取 createTurnSegmentBuilder;直跑时家目录自隔离

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
// 110-3b: createTurnSegmentBuilder 已搬至 02c-turn-segments.js。
// 架构还债批 3·D:修前从 02c 的 `function createTurnSegmentBuilder()` 切到文件末尾进 vm 跑 —— 02c 里再添一个
// 函数、或构建器挪回别的模块,切片就带进无关代码或切空。它本来就经 14-main 导出,现在直接取产物里的那一个;
// 断言与期望值一字未改。
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-narrative-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME || home;
process.env.RUYI_HOME = process.env.RUYI_HOME || home;
const { createTurnSegmentBuilder } = require(path.join(ROOT, 'ruyi-workbench', 'app', 'server.js'));
const claude = read('ruyi-workbench/app/src/05-claude-engine.js');
const provider = read('ruyi-workbench/app/src/09-workflow.js');
const app = [
  read('ruyi-workbench/app/public/app.js'),
  read('ruyi-workbench/app/public/js/chat-render-primitives.js'),
  read('ruyi-workbench/app/public/js/chat-static-renderer.js'),
  read('ruyi-workbench/app/public/js/chat-stream-runtime.js'),
].join('\n');
const index = read('ruyi-workbench/app/public/index.html');
const narrativeModule = read('ruyi-workbench/app/public/js/turn-narrative.js');
const icons = read('ruyi-workbench/app/public/js/icons.js');
const css = require('./read-frontend-css.js').readFrontendCss();
const zh = JSON.parse(read('ruyi-workbench/app/public/locales/zh-CN.json'));
const en = JSON.parse(read('ruyi-workbench/app/public/locales/en-US.json'));

let failed = 0;
function ok(condition, label) {
  if (condition) console.log('PASS ' + label);
  else { console.error('FAIL ' + label); failed += 1; }
}

ok(typeof createTurnSegmentBuilder === 'function', 'N1 TurnSegmentBuilder 在 session store(产物导出)');
const builder = createTurnSegmentBuilder();
const batch = builder.createBatchId('openai');
builder.consume({ type: 'assistant_delta', text: '先说明。' });
builder.consume({ type: 'tool_use', id: 'a', name: 'file_read', batchId: batch });
builder.consume({ type: 'tool_result', id: 'a', content: 'A' });
builder.consume({ type: 'tool_use', id: 'b', name: 'git_status', batchId: batch });
builder.consume({ type: 'tool_result', id: 'b', content: 'B' });
builder.consume({ type: 'assistant_delta', text: '再总结。' });
const segments = builder.snapshot();
ok(segments.map(segment => segment.type).join(',') === 'text,tool,tool,text', 'N2 文本→工具→工具→文本顺序持久化');
ok(segments[1].batchId === segments[2].batchId && segments[1].status === 'done' && segments[2].status === 'done', 'N3 同响应工具共享 batchId 且结果回填');

const planBuilder = createTurnSegmentBuilder();
planBuilder.consume({ type: 'assistant_delta', text: 'PLAN: do it' });
planBuilder.consume({ type: 'plan', planId: 'p1', markdown: 'PLAN: do it' });
ok(planBuilder.snapshot().map(segment => segment.type).join(',') === 'plan', 'N4 plan 语义段替换重复文本');
planBuilder.consume({ type: 'plan_decision', planId: 'p1', decision: 'approve', note: '先跑测试' });
ok(planBuilder.snapshot()[0].status === 'approved' && planBuilder.snapshot()[0].note === '先跑测试', 'N4b plan 决定状态持久化');

const stateBuilder = createTurnSegmentBuilder();
stateBuilder.consume({ type: 'permission_request', requestId: 'perm1', toolName: 'file_write', tier: 'edit', revertible: true });
stateBuilder.consume({ type: 'permission_decision', requestId: 'perm1', behavior: 'allow' });
stateBuilder.consume({ type: 'ask_user', questionId: 'q1', questions: [{ question: '继续吗？' }] });
stateBuilder.consume({ type: 'question_answer', questionId: 'q1', ok: true, summary: '继续' });
stateBuilder.consume({ type: 'agent_workflow', id: 'wf1', state: 'start', nodeCount: 3 });
stateBuilder.consume({ type: 'agent_workflow', id: 'wf1', state: 'end', status: 'completed', succeeded: 3, failed: 0 });
stateBuilder.consume({ type: 'mission', mission: { id: 'm1', goal: '交付', milestones: [{ status: 'done' }, { status: 'pending' }] } });
stateBuilder.consume({ type: 'mission', state: 'complete', mission: { id: 'm1', goal: '交付', milestones: [{ status: 'done' }, { status: 'done' }] } });
const stateSegments = stateBuilder.snapshot();
ok(stateSegments.map(segment => segment.type).join(',') === 'permission,question,workflow,mission', 'N4c 权限/提问/工作流/Mission 进入同一语义序列');
ok(stateSegments[0].status === 'allowed' && stateSegments[1].status === 'answered'
  && stateSegments[2].status === 'done' && stateSegments[3].status === 'done', 'N4d 低频过程事件最终状态可静态复原');

const turnEnd = read('ruyi-workbench/app/src/10b-turn-end.js');
ok(/segments:\s*turn\.segments\.snapshot\(\)/.test(turnEnd) && /segments:\s*turnSegments\b/.test(claude), 'N5 Claude CLI 持久化 segments');
ok(/segments:\s*turnSegments\b/.test(provider), 'N6 OpenAI 兼容引擎持久化 segments');
ok(/activeProviderBatchId\s*=\s*call\.toolCalls/.test(provider), 'N7 OpenAI 同响应批次标识');
ok(/function renderStaticTurnNarrative\(/.test(app) && /validTurnSegments\(msg\)/.test(app), 'N8 静态重进走同一有序叙事渲染器');
ok(/registerNarrativeTool\(live, evt, card\)/.test(app) && /sealLiveTextSegment\(live\)/.test(app), 'N9 流式工具边界封存当前文本段');
ok(/function turnToolIndexCard\(/.test(app) && /narrativeToolAnchor/.test(app), 'N10 回合尾部工具索引可定位过程');
ok(/function revealNarrativeTarget\(/.test(app)
  && /for \(const details of ancestors\.reverse\(\)\) details\.open = true/.test(app)
  && /target\.open = true/.test(app)
  && /scopeHost\.querySelector\(`#\$\{CSS\.escape\(item\.anchorId\)\}`\)/.test(app)
  && /target\.focus\(\{\s*preventScroll:\s*true\s*\}\)/.test(app)
  && /narrative-located/.test(app), 'N10b 尾部定位逐层展开过程组与工具，并给出键盘焦点和可见反馈');
ok(/role="log"[^>]*aria-live="polite"/.test(index) && /role === 'assistant' \? 'article'/.test(app), 'N10c 消息区 role=log 且助手回合使用 article');
const sessions = read('ruyi-workbench/app/public/js/session-experience.js');   // 画整条线程的那个模块在用它们
ok(/messageDomKey\(/.test(sessions) && /captureScrollAnchor\(/.test(sessions) && /restoreScrollAnchor\(/.test(sessions)
  && /export function messageRenderSignature/.test(narrativeModule), 'N10d keyed 消息更新与滚动锚点已拆入叙事模块');
ok(/consecutive\.length > 1/.test(app) && /live\.completedRun\.length === 2/.test(app)
  && /owner\.items\.every\(entry => entry\.done\)/.test(app)
  && /narrative-completed-run/.test(app), 'N10e Claude 与兼容引擎的连续工具从第 2 项起自动收成工具组，运行项留在组外');
ok(/function compactNarrativeProcessRuns\(/.test(app)
  && /settled\.length < 5/.test(app)
  && /stats\.thinking < 2/.test(app)
  && /\.narrative-process-group/.test(css), 'N10e2 长思考与工具交替阶段自动收成一行过程记录');
ok(/function scheduleLiveThinkingFollow\(/.test(app)
  && /live\.thinkingEl\.scrollTop = live\.thinkingEl\.scrollHeight/.test(app)
  && /maybeScrollToBottom\(\)/.test(app)
  && !/followThinkingMessages/.test(app), 'N10e3 流式思考框与消息区统一走粘性控制器(无事件期位置快照)');
ok(/trace:\s*\[\['path'/.test(icons) && /icon\('trace', 13\)/.test(app)
  && !css.includes('🧠') && !css.includes('💭'), 'N10f 思考片段使用冷色线性轨迹图标且无脑形 emoji');
ok(/function isThinkingNarrativeBoundary\(/.test(app) && /context_estimate/.test(app)
  && /isThinkingNarrativeBoundary\(evt\)/.test(app) && !/firstDeltaSeen/.test(app),
  'N10g 思考面板只在新叙事段落处结算，遥测事件不再拆段');
ok(/\.thinking\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent/.test(css)
  && /\.thinking > summary\s*\{[^}]*min-height:\s*26px/.test(css), 'N10h 思考摘要降级为紧凑无整框样式');
ok(/\.tool-card\s*\{[^}]*border:\s*0;[^}]*background:\s*transparent/.test(css)
  && /\.tool-card > summary\s*\{[^}]*min-height:\s*28px/.test(css)
  && !/card\.d\.open = true/.test(app) && !/done && tc\.isError\) d\.open = true/.test(app)
  && !/owner\.group\.open =/.test(app),
  'N10i 工具片段为紧凑默认收起行，失败项也不自动展开');
ok(/\.message\s*\{\s*width:\s*min\(1320px,\s*94%\)/.test(css), 'N11 全屏聊天宽度提升至 min(1320px,94%)');
for (const key of ['chat.turnRecord', 'chat.jumpToTool', 'chat.processStage', 'chat.planSegment', 'chat.questionSegment',
  'chat.conversationAria', 'chat.assistantTurnAria', 'narrative.permission', 'narrative.workflow',
  'narrative.mission', 'narrative.status.answered']) {
  ok(Boolean(zh[key] && en[key]), 'N12 双语键 ' + key);
}
ok(fs.existsSync(path.join(ROOT, 'dev-harness/dom-screenshot.e2e.js'))
  && fs.existsSync(path.join(ROOT, 'dev-harness/visual-baselines/workbench-shell-v2.json')), 'N13 双主题像素回归门 v2 与基线已落地');

// N14 后台 run 的卡片不切开思考段(召出子 agent 后思维链被切碎)。后台节点什么时候起不由父回合决定,常常正好落在父回合
// 还在写思考的当口 —— 同一段连续思考不许因此落盘成 thinking | subagent | thinking。
const ambient = createTurnSegmentBuilder();
ambient.consume({ type: 'thinking_delta', text: 'A' });
ambient.consume({ type: 'subagent', id: 's1', state: 'start', background: true });
ambient.consume({ type: 'tool_use', id: 'sx', name: 'file_read', subagentId: 's1', background: true });
ambient.consume({ type: 'thinking_delta', text: 'B' });
ambient.consume({ type: 'agent_workflow', id: 'w1', state: 'start', background: true, nodeCount: 2 });
ambient.consume({ type: 'thinking_delta', text: 'C' });
const ambientSegments = ambient.snapshot();
ok(ambientSegments.filter(segment => segment.type === 'thinking').length === 1
  && ambientSegments.find(segment => segment.type === 'thinking').text === 'ABC', 'N14 后台节点 / 工作流卡落在思考中途:思考仍是一段(文本 ABC)');
ok(ambientSegments.some(segment => segment.type === 'subagent' && segment.background === true)
  && ambientSegments.some(segment => segment.type === 'workflow' && segment.background === true), 'N14b 后台卡本身照常记账(只是不再切开思考)');
const foreground = createTurnSegmentBuilder();
foreground.consume({ type: 'thinking_delta', text: 'A' });
foreground.consume({ type: 'subagent', id: 's1', state: 'start' });
foreground.consume({ type: 'thinking_delta', text: 'B' });
ok(foreground.snapshot().map(segment => segment.type).join(',') === 'thinking,subagent,thinking', 'N14c 前台子代理卡仍是切分点(只有后台卡是环境卡)');
const toolBetween = createTurnSegmentBuilder();
toolBetween.consume({ type: 'thinking_delta', text: 'A' });
toolBetween.consume({ type: 'subagent', id: 's1', state: 'start', background: true });
toolBetween.consume({ type: 'tool_use', id: 't1', name: 'file_read' });
toolBetween.consume({ type: 'thinking_delta', text: 'B' });
ok(toolBetween.snapshot().map(segment => segment.type).join(',') === 'thinking,subagent,tool,thinking', 'N14d 父回合自己的工具仍把思考隔成两段');
const textAround = createTurnSegmentBuilder();
textAround.consume({ type: 'assistant_delta', text: '前' });
textAround.consume({ type: 'subagent', id: 's1', state: 'start', background: true });
textAround.consume({ type: 'assistant_delta', text: '后' });
ok(textAround.snapshot().map(segment => segment.type).join(',') === 'text,subagent,text', 'N14e 正文段照旧被后台卡按事件顺序隔开(环境卡规则只对思考生效)');

if (failed) {
  console.error(`\nTURN NARRATIVE STATIC E2E: ${failed} FAILED`);
  process.exit(1);
}
console.log('\nTURN NARRATIVE STATIC E2E: ALL PASS');
try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* best-effort */ }
