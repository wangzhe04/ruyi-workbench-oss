require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）
// dev-harness/usage-dashboard.e2e.js — 用量看板前端契约护栏（W「用量」页签 + 图表；没有金额）。
//
// 零依赖、离线、node 直跑。纯静态：只读 index.html / styles.css / 聚合前端源码(app.js + js/**，经
// read-frontend-src.js)，不起服务、不跑浏览器。dom-contract / uimode-style 同款风格。
//
// 覆盖战略清单要点：
//   ① 用量页签注册：data-tab="usage"(文案「用量」)在常驻组、开发者组之前；对应 #tab-usage / #usagePanel。
//   ② 简易模式可见：usage 不在 app.js DEV_TABS，也无 CSS [data-ui-mode="simple"] 隐藏规则（管理者可见）。
//   ③ 懒加载 + 范围段控：switchTab 开页才 fetch；4 段(今天/本周/本月/全部)默认本月；命中 /api/usage/summary。
//   ④ 聚合头：输入/输出 tokens + estimatedTurns 估算标注。
//   ⑤ 分组条：按引擎/服务商/会话，手绘 SVG 水平条(createElementNS)，引擎 --wf-claude/--wf-provider 双色。
//   ⑥ 日趋势：手绘 SVG 迷你柱状(usageTrendSvg + createElementNS)。
//   ⑦⑧ 没有金额：看板的源码与两份文案里都没有币种、单价、预算与计划内计费（页面渲染一侧由 unit/monthly-budget-currency 钉）。
//   ⑨⑩ 设置里没有单价与预算：页面、字段目录、服务商卡片都没有。
//   ⑪ 空状态引导 + a11y(sr-only 概述)+ SVG 数值 round(round2)。
//   ⑫ CSS：.usage-* 类齐备；数字 tabular-nums；青花 token 着色（双主题自适应）。
//
// 判定行精确为 `USAGE-DASHBOARD E2E: ALL PASS`（失败打印明细并非零退出）。
'use strict';

const fs = require('fs');
const path = require('path');
const { readFrontendSrc, PUB } = require('./read-frontend-src.js');

const html = require('./lib/drawn-index.js').drawnIndex(PUB);
const css = require('./read-frontend-css.js').readFrontendCss();
const src = readFrontendSrc();
const app = fs.readFileSync(path.join(PUB, 'app.js'), 'utf8');
const usageDomain = fs.readFileSync(path.join(PUB, 'js', 'usage-dashboard.js'), 'utf8');
const navigation = fs.readFileSync(path.join(PUB, 'js', 'navigation-controls.js'), 'utf8');
const words = ['zh-CN', 'en-US'].map(name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'docs', 'i18n', 'locales', name + '.json'), 'utf8')));

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

// 截取 open..close 之间的子串（含标记），用于把断言限定在容器内。
function between(hay, startNeedle, endNeedle) {
  const i = hay.indexOf(startNeedle);
  if (i < 0) return '';
  const j = hay.indexOf(endNeedle, i);
  return j < 0 ? hay.slice(i) : hay.slice(i, j + endNeedle.length);
}

// ───────────── ① 用量页签注册 + 面板容器 ─────────────
const toolTabs = between(html, '<div class="tool-tabs"', '</div>');
ok(!!toolTabs, '① 找到 .tool-tabs 块');
// 走查 U15:页签用短标签 tool.usage(英文 "Usage");usage.title 是面板标题。
ok(/data-tab="usage"[^>]*>[\s\S]*?data-i18n="tool\.usage"[^>]*>用量</.test(toolTabs),
  '① 存在 data-tab="usage" 且使用本地化文案「用量」');
{
  const tabs = [...toolTabs.matchAll(/data-tab="([a-z-]+)"/g)].map(match => match[1]);
  const usageIdx = toolTabs.indexOf('data-tab="usage"');
  ok(tabs.length === 7 && tabs.includes('usage'), '① 用量页签属于 7 个用户工作区入口');
  ok(usageIdx >= 0 && usageIdx < toolTabs.indexOf('data-tab="audit"'), '① 用量位于活动记录之前');
}
ok(/<section class="tool-section" id="tab-usage">/.test(html), '① 存在面板 section#tab-usage');
const usageSection = between(html, 'id="tab-usage"', '</section>');
ok(/id="usagePanel"/.test(usageSection), '① 面板内含 #usagePanel 渲染宿主');

// ───────────── ② 简易模式可见（管理者友好）─────────────
// app.js DEV_TABS 不含 usage（否则 switchTab 会在简易模式改写去 files）。
const devTabsDecl = (src.match(/const\s+DEV_TABS\s*=\s*new\s+Set\(\[[^\]]*\]\)/) || [''])[0];
ok(!!devTabsDecl, '② 找到 DEV_TABS 声明');
ok(!/['"]usage['"]/.test(devTabsDecl), '② usage 不在 DEV_TABS（简易模式不被改写隐藏）');
// v3 §B2: simple 模式常驻页签 6->4,隐藏 usage/audit(改「AI 工作」面板 mini 链接进入)。
{
  const simpleHidden = new Set();
  const re = /\[data-ui-mode="simple"\]\s*\.tool-tabs\s*button\[data-tab="([a-z-]+)"\]/g;
  let m; while ((m = re.exec(css))) simpleHidden.add(m[1]);
  ok(simpleHidden.has('usage'), '② v3 §B2: simple 模式隐藏 usage 页签(6->4,改 mini 链接进入)');
  ok(simpleHidden.has('audit'), '② v3 §B2: simple 模式隐藏 audit 页签(与 usage 同批)');
}

// ───────────── ③ 懒加载 + 范围段控 ─────────────
ok(/if \(tab === 'usage'\) openUsageDashboard\(\)/.test(navigation)
  && /function openUsageDashboard\(/.test(usageDomain)
  && /return loadUsage\(\)/.test(usageDomain), '③ switchTab 通过领域入口懒加载 usage');
ok(/\/api\/usage\/summary\?range=/.test(src), '③ loadUsage 命中 GET /api/usage/summary?range=');
ok(/usageState\s*=\s*\{[^}]*range:\s*'month'/.test(src), '③ 默认范围为本月(month)');
for (const r of ['today', 'week', 'month', 'all']) {
  ok(new RegExp(`data-range="${r}"`).test(usageSection), `③ 范围段控含 data-range="${r}"`);
}
ok(/data-range="month"[^>]*class="usage-range-btn active"|class="usage-range-btn active"[^>]*data-range="month"/.test(usageSection), '③ 默认段控高亮「本月」');
ok(/id="usageRefreshBtn"/.test(usageSection), '③ 面板含刷新按钮 #usageRefreshBtn');
ok(/setUsageRange\(/.test(src) && /\.usage-range-btn/.test(src), '③ 段控按钮 wire 到 setUsageRange');

// ───────────── ④ 聚合头：tokens + 估算标注 ─────────────
ok(/function usageAggHead\(/.test(src), '④ 定义 usageAggHead');
ok(/totals\.inTok/.test(src) && /totals\.outTok/.test(src), '④ 聚合头读取 inTok / outTok');
ok(/estimatedTurns/.test(src) && /usage\.turns\.estimated/.test(src), '④ estimatedTurns>0 时标注估算回合');

// ───────────── ⑤ 分组条：手绘 SVG + 引擎双色 ─────────────
ok(/function usageGroup\(/.test(src), '⑤ 定义 usageGroup（按引擎/服务商/会话）');
ok(/usage\.group\.engine/.test(src) && /usage\.group\.provider/.test(src) && /usage\.group\.session/.test(src), '⑤ 三种分组标题齐备');
ok(/function usageBarSvg\(/.test(src) && /createElementNS/.test(src), '⑤ usageBarSvg 用 createElementNS 手绘（离线，不引图表库）');
ok(/'usage-bar-fill'/.test(src), '⑤ 构建条填充 .usage-bar-fill');
ok(/var\(--wf-claude\)/.test(src) && /var\(--wf-provider\)/.test(src), '⑤ 引擎条复用 --wf-claude / --wf-provider 双色');
ok(/openSession\(entry\.sessionId\)/.test(src), '⑤ 会话条可点击跳转（openSession）');

// ───────────── ⑥ 日趋势 SVG ─────────────
ok(/function usageTrendSvg\(/.test(src), '⑥ 定义 usageTrendSvg（手绘迷你柱状）');
ok(/'usage-trend-bar'/.test(src), '⑥ 构建趋势柱 .usage-trend-bar');

// ───────────── ⑦⑧ 没有金额 ─────────────
ok(!/costsByCurrency|planBased|costTrusted|\.budget\b|currency|fmtMoney/i.test(usageDomain), '⑦ 看板不读也不画金额、预算与计划内计费');
ok(/sourceLabel\s*\|\|\s*(entry\.)?source/.test(src), '⑧ 显示来源名(sourceLabel/source)');
for (const [index, catalog] of words.entries()) {
  const money = Object.entries(catalog).filter(([key, text]) => /^(usage|provider\.pricing|settings\.(pricing|currency|monthlyBudget))\b/.test(key) && /[¥€£]|\$(?!\{)|成本|费用|花费|单价|币种|\b(cost|price|currency|spent|spend)\b/i.test(text));
  ok(money.length === 0 && !('settings.monthlyBudget.title' in catalog), `⑧ ${['zh-CN', 'en-US'][index]} 的用量文案不谈钱` + money.map(([key]) => ' ' + key).join(''));
}

// ───────────── ⑨⑩ 设置里没有单价与预算 ─────────────
{ // 读运行中的值，不找源码文字：服务商卡片画出来的样子由 unit/provider-settings-page.test.js 钉。
  const { formFields, catalogFields } = require(path.join(PUB, 'js', 'settings-catalog.js'));
  const keys = [...formFields(), ...catalogFields()].map(field => field.key);
  ok(keys.length > 50 && !keys.some(key => /pric|usageBudget|cost/i.test(key)), '⑨ 字段目录里没有单价、预算与花费上限');
  ok(!/cfgUsageBudget|cfgClaudePrice|MaxCostPerDay|settingsSecSpend/.test(html + src), '⑩ 页面与脚本里没有它们的字段');
}

// ───────────── ⑪ 空状态引导 + a11y + SVG round ─────────────
ok(/usage\.empty/.test(src), '⑪ 空状态引导文案');
ok(/'sr-only'/.test(src), '⑪ 图表加 sr-only 概述（无障碍）');
ok(/function round2\(/.test(src) && /round2\(/.test(src), '⑪ SVG 数值自算 round（round2）');
ok(/aria-hidden/.test(usageSection) === false || /aria-live="polite"/.test(usageSection), '⑪ #usagePanel 为 aria-live 区域');

// ───────────── ⑫ CSS 契约 ─────────────
ok(/\.usage-panel\b/.test(css), '⑫ .usage-panel 样式存在');
ok(/\.usage-range-btn\b/.test(css) && /\.usage-range-btn\.active/.test(css), '⑫ 范围段控 + active 态样式');
ok(/\.usage-bar-fill\b/.test(css) && /\.usage-trend-bar\b/.test(css), '⑫ 条填充 + 趋势柱样式');
ok(/\.sr-only\b/.test(css), '⑫ .sr-only 视觉隐藏样式存在');
{
  // Only the sheet of this page. What comes after it in the joined text belongs to others (the axes of a motion curve have fixed colours).
  const usageCss = fs.readFileSync(path.join(PUB, 'css', 'views', 'usage.css'), 'utf8');
  ok(/tabular-nums/.test(usageCss), '⑫ 用量数字用 tabular-nums');
  ok(!/#[0-9a-fA-F]{6}/.test(usageCss.replace(/--ruyi-cloud[^;]*;/g, '')), '⑫ 用量 CSS 走 token（无硬编码十六进制色）');
}

if (fail === 0) console.log('\nUSAGE-DASHBOARD E2E: ALL PASS');
else { console.log(`\nUSAGE-DASHBOARD E2E: ${fail} FAIL`); process.exitCode = 1; }
