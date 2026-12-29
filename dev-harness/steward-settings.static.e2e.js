#!/usr/bin/env node
'use strict';

// 第117波 117e 静态契约（27 号文 §5 117e 行／§8.6「权限的界面表达」／§4「面板」／§11.1 拍板 6·7）：
// 管家设置页与壳头部两个常驻控件的机械口径。
//   A 页签存在且顺序（W6 起：通用三页 → 管家 → 模型组）、八组 <section> 与全部 cfgSteward* 控件 id（W6 起分住四页）；
//   B 四档表与全自动确认文案【从 steward-chips.js import】——settings 模块不定义第二份四档表；
//   C 开关的启停顺序锚（打开：save → start；关闭：stop → save）；
//   D 零 innerHTML、零计时器、`<a download>` 只用于记忆导出这一处；
//   E 头部盾牌与常驻停机键的骨架 + 头像菜单三项；
//   F 组合根口径：app.js 净增 ≤2 行（1280 护栏内）、provider-settings 只多一处调用；
//   G 新样式层三处登记 + 零硬编码色 + reduced-motion + 390px；
//   H i18n 两组键中英对称 + 禁词 + 引用到的键都齐备；
//   I 只调既有路由 + 117e 第 0 步那一条新只读面，零其它新增后端面；
//   J 117l-A3：新开线程用什么模型（强/快两档）——六个新 id、fillProviderOptions 三处 select
//     共用一份定义、写口整对象上传、六个新 i18n 键中英都非空且挂在面板里。
const fs = require('fs');
const path = require('path');
const { functionBlock } = require('./lib/source-slice');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'ruyi-workbench', 'app', 'public');
const read = relative => fs.readFileSync(path.join(PUBLIC, ...relative.split('/')), 'utf8');
const html = read('index.html');
const app = read('app.js');
const settings = read('js/steward-settings.js');
const chips = read('js/steward-chips.js');
const conversation = read('js/steward-conversation.js');
const stewardShell = read('js/steward-shell.js');
const providerSettings = read('js/provider-settings.js');
const css = read('css/views/steward-settings.css');
const styles = read('styles.css');
const zh = JSON.parse(read('locales/zh-CN.json'));
const en = JSON.parse(read('locales/en-US.json'));
// 架构还债批 3·D:载荷登记断言读打包器运行时遍历的那份数组(build-overlay.js 被 require 时零副作用),
// 不再在打包器源码里找 'app/…' 字面量(表改成派生或换引号就静默失明)。
const overlayPayload = new Set(require(path.join(ROOT, 'ruyi-workbench', 'tools', 'build-overlay.js')).PAYLOAD_FILES);
const readFrontendCss = fs.readFileSync(path.join(__dirname, 'read-frontend-css.js'), 'utf8');

// 注释里要写清楚「零 innerHTML」这类纪律本身，扫危险 API 前先把注释剥掉（与 117c/117d 同一手法）。
const stripComments = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const settingsCode = stripComments(settings);
const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, '');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

(async () => {

// ─── A 页签顺序、六组 section、全部控件 id ────────────────────────────────────────
const tabs = [...html.matchAll(/data-stab="([a-z]+)"/g)].map(match => match[1]);
// W6 设置重组翻面重钉（用户 2026-09-24「设置里的内容有点乱，把重复／类似的统一成公用设置」）：「通用」一组从一页
// 变成三页（基础／权限与安全／用量与限额），「模型」一组以「模型分配」打头。117e 钉的那条阅读顺序语义不变 ——
// 管家页签紧跟「通用」一组、在「模型」一组（首页＝模型分配，Agent CLI 在同组）之前 —— 只是两侧邻居换了人。
ok(JSON.stringify(tabs.slice(0, 3)) === JSON.stringify(['basic', 'security', 'limits'])
  && tabs.indexOf('steward') === tabs.indexOf('limits') + 1 && tabs.indexOf('models') === tabs.indexOf('steward') + 1
  && tabs.indexOf('claude') > tabs.indexOf('models'),
  `A1 页签顺序是「基础 → 权限与安全 → 用量与限额 → 管家 → 模型分配 …（Agent CLI 在模型组里）」（实测 ${JSON.stringify(tabs.slice(0, 6))}）`);
ok(/<div class="settings-tab" id="stab-steward">/.test(html), 'A2 #stab-steward 面板存在');

// 面板切片：从本面板开头到【下一个】面板开头（W6 之后管家面板后面紧跟的是「模型分配」，不再是 Agent CLI）。
const panelOf = id => {
  const start = html.indexOf(`<div class="settings-tab" id="${id}">`);
  const end = start >= 0 ? html.indexOf('<div class="settings-tab"', start + 1) : -1;
  return start >= 0 ? html.slice(start, end > start ? end : html.length) : '';
};
const panelStart = html.indexOf('id="stab-steward"');
const panel = panelOf('stab-steward');
const securityPanel = panelOf('stab-security');
const limitsPanel = panelOf('stab-limits');
const modelsPanel = panelOf('stab-models');
ok(panelStart > 0 && panel.length > 0 && securityPanel && limitsPanel && modelsPanel,
  'A3 管家面板与三枚公用页（权限与安全／用量与限额／模型分配）的边界都可定位');

// 117l-A3 重钉：旧断言钉的是「117e 那一版」六组面板。117l-A3 在「模型与预算」之后插入第七组
// 「新开线程用什么模型」（强/快两档，§11.9）——新契约是七组、顺序固定，不是放宽旧契约，是把新组
// 纳入同一条「齐全且顺序固定」的判据（companion 见下面 A4b，单独钉住新组的插入位置）。
// 121-K7 翻面重钉（34 号文 §13.5 登记③与 §7.2 表首行）：在「新开线程用什么模型」之后
// 插入两组 ——「任务索引」（threadIndexRecent 的设置入口）与「定时任务」（口袋第一项与
// 焦点栏「接下来」落到的那一面）。新契约是八组、顺序固定，不是放宽旧契约。
// 136 翻面重钉（用户 2026-09-23「言行不够拟人」）：在「管家总开关」之后插入「管家人设」
// （名字/口吻偏好，01-config 的 stewardPersonaName/stewardPersonaStyle）。人设是身份，跟着总开关走;
// 新契约是十组、顺序固定，不是放宽旧契约（A4c companion 单独钉它的插入位置）。
// W6 翻面重钉：管家页只留管家自己的事，十组变八组 ——「新线程默认权限」整段（连 id）搬去「权限与安全」，
// 「新开线程用什么模型」随「管家用的模型」一起搬去「模型分配」那张表；原「模型与预算」组（id 不变）只剩
// 管家自己的节奏与上下文，花费／回合／并发三类上限去了「用量与限额」。新契约是八组、顺序固定，不是放宽旧契约：
// 搬走的两组由下面 A4d 在新页里逐个钉住（id、aria-labelledby、所在页），一组都不许丢。
const GROUP_IDS = ['cfgStewardGroupPower', 'cfgStewardGroupPersona', 'cfgStewardGroupAuto',
  'cfgStewardGroupBudget', 'cfgStewardGroupIndex', 'cfgStewardGroupSchedule',
  'cfgStewardGroupMemory', 'cfgStewardGroupDecisions'];
const groupOrder = [...panel.matchAll(/<section class="steward-settings-group(?: [^"]+)?" id="(cfgStewardGroup[A-Za-z]+)"/g)].map(m => m[1]);
ok(JSON.stringify(groupOrder) === JSON.stringify(GROUP_IDS),
  `A4 八组 <section> 齐全且顺序固定（实测 ${JSON.stringify(groupOrder)}）`);
// A4c companion（136）：人设组必须紧跟「管家总开关」—— 它是身份，不许插到预算或记忆旁边（那是事实与钱，
// 不是它是谁）。W6：其后原是「新线程默认权限」，那一组搬去了「权限与安全」，现在紧跟的是「管家可以自己做的事」。
ok(groupOrder.indexOf('cfgStewardGroupPersona') === groupOrder.indexOf('cfgStewardGroupPower') + 1
  && groupOrder.indexOf('cfgStewardGroupAuto') === groupOrder.indexOf('cfgStewardGroupPersona') + 1,
  'A4c 136：「管家人设」紧跟「管家总开关」,其后是「管家可以自己做的事」');
// A4b companion：阅读顺序 节奏与上下文 → 任务索引 → 定时任务 → 记忆 → 流水（W6 之前中间还夹着「新开线程用什么模型」）。
ok(groupOrder.indexOf('cfgStewardGroupIndex') === groupOrder.indexOf('cfgStewardGroupBudget') + 1
  && groupOrder.indexOf('cfgStewardGroupSchedule') === groupOrder.indexOf('cfgStewardGroupIndex') + 1
  && groupOrder.indexOf('cfgStewardGroupMemory') === groupOrder.indexOf('cfgStewardGroupSchedule') + 1,
  'A4b 117l-A3＋121-K7＋W6：「节奏与上下文」之后依次是「任务索引」「定时任务」「管家记得的关于你」');
// A4d（W6 新增）：搬走的两组在新家里原样在 —— 权限组仍是带 aria-labelledby 的 <section>、住「权限与安全」；
// 强／快两档的组 id 住「模型分配」那张表里（是 role=group 的外壳，不再是一整段 section），且两页都不在管家页里。
ok(new RegExp('<section class="steward-settings-group" id="cfgStewardGroupPermission" aria-labelledby="').test(securityPanel)
  && /id="cfgStewardGroupThreadModels" role="group" aria-labelledby="cfgStewardThreadModelsHeading"/.test(modelsPanel)
  && !/id="cfgStewardGroupPermission"|id="cfgStewardGroupThreadModels"/.test(panel),
  'A4d W6：「新线程默认权限」整段住「权限与安全」、「新开线程用什么模型」住「模型分配」，管家页里都不再有');

// 每一组都必须是真的 <section>（不是 div 冒充）且带 aria-labelledby（§8.8 无障碍）。
ok(GROUP_IDS.every(id => new RegExp(`<section class="steward-settings-group(?: [^"]+)?" id="${id}" aria-labelledby="`).test(panel)),
  'A5 每组 <section> 都有 aria-labelledby');

// W6：steward-settings.js 仍按 id 接线全部 cfgSteward* 控件（本模块不认识它们在哪一页），所以这张名单一个都没少，
// 只是按【现住哪一页】分四段核：管家页／权限与安全／用量与限额／模型分配。
const CONTROL_IDS = [
  'cfgStewardEnabled', 'cfgStewardShellBtn', 'cfgStewardStopBtn', 'cfgStewardRunState',
  'cfgStewardAutoRetry', 'cfgStewardAutoResume', 'cfgStewardAutoRelay', 'cfgStewardAutoNewThread',
  // 127 波 2-quater B2：管家代批开关（顶层键 stewardExemptDelegationV1，住「管家可以自己做的事」组）。
  'cfgStewardExemptDelegation',
  'cfgStewardPollMs', 'cfgStewardVisitIdle', 'cfgStewardRetention',
  // 136：人设组两格（名字/口吻）与「节奏与上下文」组里的上下文预算两格（预算 token/触发系数）。
  // tokens 键在 06i 是 forbidden（密钥正则兜底）,管家自己改不了 —— 这个字段是它唯一的设置入口。
  'cfgStewardPersonaName', 'cfgStewardPersonaStyle', 'cfgStewardContextBudget', 'cfgStewardBudgetRatio',
  'cfgStewardMemoryPanel', 'cfgStewardMemoryRefreshBtn', 'cfgStewardMemoryExportBtn',
  'cfgStewardMemoryClearBtn', 'cfgStewardMemoryClearConfirm', 'cfgStewardMemoryClearInput',
  'cfgStewardMemoryClearCancel', 'cfgStewardMemoryClearOk',
  'cfgStewardDecisions', 'cfgStewardDecisionsThread', 'cfgStewardDecisionsDate',
  'cfgStewardDecisionsRefreshBtn', 'cfgStewardDecisionsMoreBtn', 'cfgStewardNote',
];
const SECURITY_CONTROL_IDS = ['cfgStewardDefaultPermission', 'cfgStewardPermissionHint', 'cfgStewardPermissionConfirm',
  'cfgStewardPermissionConfirmList', 'cfgStewardPermissionCancel', 'cfgStewardPermissionOk'];
const LIMITS_CONTROL_IDS = ['cfgStewardMaxTurnsPerHour', 'cfgStewardMaxCostPerDay', 'cfgStewardMaxParallelThreads',
  'cfgStewardGlobalMaxTurnsPerHour', 'cfgStewardGlobalMaxCostPerDay'];
// 117l-A3：新开线程「强模型」／「快速模型」两档，各自服务商 + 模型名；以及管家自己的服务商与模型。
const MODELS_CONTROL_IDS = ['cfgStewardProviderId', 'cfgStewardModel',
  'cfgStewardStrongProviderId', 'cfgStewardStrongModel', 'cfgStewardFastProviderId', 'cfgStewardFastModel'];
const missingIn = (ids, host) => ids.filter(id => !new RegExp(`id="${id}"`).test(host));
const missingControls = [
  ...missingIn(CONTROL_IDS, panel), ...missingIn(SECURITY_CONTROL_IDS, securityPanel),
  ...missingIn(LIMITS_CONTROL_IDS, limitsPanel), ...missingIn(MODELS_CONTROL_IDS, modelsPanel),
];
const total = CONTROL_IDS.length + SECURITY_CONTROL_IDS.length + LIMITS_CONTROL_IDS.length + MODELS_CONTROL_IDS.length;
ok(missingControls.length === 0 && total === 47,
  `A6 ${total} 个 cfgSteward* 控件一个没少，各在自己的页里（管家 ${CONTROL_IDS.length}／权限 ${SECURITY_CONTROL_IDS.length}／限额 ${LIMITS_CONTROL_IDS.length}／模型 ${MODELS_CONTROL_IDS.length}；缺: ${missingControls.join(',') || '无'}）`);
// 每个 id 全页只出现一次（搬家不许留下旧副本 —— 两枚同 id 的控件，按 id 接线的只会接到第一枚）。
const duplicated = [...CONTROL_IDS, ...SECURITY_CONTROL_IDS, ...LIMITS_CONTROL_IDS, ...MODELS_CONTROL_IDS]
  .filter(id => (html.match(new RegExp(`id="${id}"`, 'g')) || []).length !== 1);
ok(duplicated.length === 0, `A6b 每个 cfgSteward* 控件全页恰好一枚（重复: ${duplicated.join(',') || '无'}）`);
// 控件命名纪律：面板里的 id 一律 cfgSteward 前缀（防日后混进不带前缀的散装 id）。
const panelIds = [...panel.matchAll(/\sid="([A-Za-z0-9_]+)"/g)].map(m => m[1]);
ok(panelIds.every(id => id.startsWith('cfgSteward')), `A7 面板内所有 id 都是 cfgSteward* 前缀（实测异类 ${panelIds.filter(id => !id.startsWith('cfgSteward')).join(',') || '无'}）`);
// 对话保留三档与到访静默都在「模型与预算」组里（§5 117e 行逐条点名的两项）。
ok(/id="cfgStewardRetention"[\s\S]{0,400}value="visit"[\s\S]{0,200}value="24h"[\s\S]{0,200}value="forever"/.test(panel),
  'A8 对话保留三档 visit/24h/forever 齐全且顺序固定');

// ─── B 四档表只有一份：settings 从 chips import，自己不再列举 ────────────────────
const mod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-settings.js')).href);
const chipsMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-chips.js')).href);
// 33 号文 §4（M3-a）：确认类知识（§8.6 那五条文案键 + 「哪一档要二次确认」）登记表的正身 —— B5* 组正面查它。
const confirmPanelMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'confirm-panel.js')).href);
const imports = [...settings.matchAll(/^import \{([\s\S]*?)\} from '([^']+)';$/gm)]
  .map(match => ({ names: match[1].split(',').map(name => name.trim()).filter(Boolean), from: match[2] }));
const fromChips = imports.find(entry => entry.from === './steward-chips.js');
ok(Boolean(fromChips), 'B1 steward-settings.js 从 steward-chips.js import 权限档位');
// 2026-10 重钉 B2：确认文案改按档取（permissionConfirmSpec：智能自动仍是 STEWARD_CONFIRM_KEYS 那五条，全自动另有四条），
// settings 不再直接 import STEWARD_CONFIRM_KEYS，改 import 取文案的那一个函数。
ok(fromChips && ['STEWARD_PERMISSION_MODES', 'STEWARD_PERMISSION_CONFIRM_MODES', 'permissionConfirmSpec',
  'permissionLabelKey', 'permissionHintKey'].every(name => fromChips.names.includes(name)),
  `B2 四档表、确认档、确认文案键、两个人话键全部复用（实测 ${JSON.stringify(fromChips && fromChips.names)}）`);
ok(imports.every(entry => entry.from.startsWith('./')), 'B3 import 全部是本域内相对路径（零第三方库）');
// 「不定义第二份四档表」的机械判据：settings 模块里不许出现四档枚举的字面量。
ok(!/'acceptEdits'/.test(settingsCode) && !/'plan'/.test(settingsCode) && !/'auto'/.test(settingsCode),
  'B4 settings 模块零四档字面量（枚举只有 steward-chips.js 那一份）');
// M3-a **重钉 B5**（33 号文 §4）：旧判据是 chips 的字面计数（`(chips.match(/…confirm1/g) || []).length === 1`）
// ——它把「这五条只在 chips 里列一次」钉成「谁抄了这几行」。键搬进 js/confirm-panel.js（危险操作确认的
// 共用件）之后 chips 计数变 0，这条锁必然真红。新判据不数 chips，改成三条【结构判定】（比旧判据强）：
//   ① 前端 js 源码里那五条键的字面量只许出现在 confirm-panel.js（locales 里的译文键不算编码面）；
//   ② chips 里不再有那份定义，只剩「import … from './confirm-panel.js'」与 re-export 两行；
//   ③ 运行时同一性：chips 导出的就是 confirm-panel 那个数组对象本身，settings 只引用常量（零字面量）。
const confirmPanel = read('js/confirm-panel.js');
const countConfirmKeys = source => (stripComments(source).match(/stewardShell\.permission\.confirm[1-5]/g) || []).length;
const jsFiles = [];
(function walkJs(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'locales') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full);
    else if (entry.name.endsWith('.js')) jsFiles.push(full);
  }
})(PUBLIC);
const strayKeyFiles = jsFiles
  .filter(file => path.basename(file) !== 'confirm-panel.js' && countConfirmKeys(fs.readFileSync(file, 'utf8')) > 0)
  .map(file => path.relative(PUBLIC, file));
ok(countConfirmKeys(confirmPanel) === 5 && strayKeyFiles.length === 0,
  `B5 §8.6 那五条确认文案键全仓只在 js/confirm-panel.js 登记一次（实测 confirm-panel=${countConfirmKeys(confirmPanel)}，别处 ${strayKeyFiles.join(',') || '零'}）`);
ok(/^import \{[^}]*\bSTEWARD_CONFIRM_KEYS\b[^}]*\} from '\.\/confirm-panel\.js';$/m.test(chips)
  && /export \{[^}]*\bSTEWARD_CONFIRM_KEYS\b[^}]*\};/.test(chips)
  && !/export const STEWARD_CONFIRM_KEYS/.test(chips),
  'B5b chips 不再自列那五条：从 confirm-panel.js import 后原样 re-export（117d 起的公开面一字未改）');
ok(chipsMod.STEWARD_CONFIRM_KEYS === confirmPanelMod.STEWARD_CONFIRM_KEYS
  && chipsMod.STEWARD_CONFIRM_KEYS.length === 5
  && chipsMod.permissionConfirmSpec === confirmPanelMod.permissionConfirmSpec
  && confirmPanelMod.permissionConfirmSpec('auto').listKeys === confirmPanelMod.STEWARD_CONFIRM_KEYS
  && !/confirmTitle[\s\S]{0,200}confirm1/.test(settingsCode)
  && !/permission\.bypassConfirm/.test(settingsCode)
  && (settingsCode.match(/permissionConfirmSpec\(mode, judgesItself\(mode, newTasks\(\)\)\)/g) || []).length === 2,
  'B5c 运行时同一性：chips 那份就是 confirm-panel 登记表那个数组（同一个对象），settings 只引用常量、不复制文案');
// 「要不要二次确认」的判据也只有一份：chips 菜单口与 settings 两处判定（onPermissionChange / toggleShield）
// 读的是同一个数组对象；判据表达式的形状仍由 K8 与 steward-drawer.static 的 E10 逐字钉着（没放宽）。
ok(chipsMod.STEWARD_PERMISSION_CONFIRM_MODES === confirmPanelMod.STEWARD_PERMISSION_CONFIRM_MODES
  && !/export const STEWARD_PERMISSION_CONFIRM_MODES/.test(chips),
  'B5d 「哪一档要二次确认」同样只有一份定义（confirm-panel.js），chips 与 settings 读同一个数组对象');
// 2026-10 重钉 B6：117d 那四档末尾加回 bypass（全自动），前四档顺序不动。
ok(JSON.stringify(chipsMod.STEWARD_PERMISSION_MODES) === JSON.stringify(['default', 'acceptEdits', 'plan', 'auto', 'bypass'])
  && JSON.stringify(chipsMod.STEWARD_PERMISSION_CONFIRM_MODES) === JSON.stringify(['auto', 'bypass']),
  'B6 复用到的档位表：117d 的四档顺序不动，末尾加回全自动；智能自动与全自动都要二次确认');
ok(Array.isArray(mod.STEWARD_MEMORY_KINDS)
  && JSON.stringify(mod.STEWARD_MEMORY_KINDS) === JSON.stringify(['profile', 'preference', 'habit', 'focus', 'policy']),
  'B7 记忆五类与后端 STEWARD_MEMORY_KINDS 同序');

// ─── C 开关的启停顺序（打开 save→start；关闭 stop→save）───────────────────────────
// `POST /api/config` 只落盘不启停：打开必须先落盘再 start（start 自己读 config，先 start 必 409），
// 关闭必须先 stop 再落盘（先落盘 false 的话 stop 会被同一道开关闸挡在门外）。
const enableBlock = settings.slice(settings.indexOf('async function toggleEnabled'), settings.indexOf('async function toggleStopped'));
const saveAt = enableBlock.indexOf("saveConfig({ stewardEnabledV1: true })");
const startAt = enableBlock.indexOf('stewardStart()');
ok(saveAt > 0 && startAt > saveAt, 'C1 打开：先 saveConfigPartial({stewardEnabledV1:true}) 再 POST /api/steward/start');
const stopAt = enableBlock.indexOf('stewardStop()');
const saveFalseAt = enableBlock.indexOf("saveConfig({ stewardEnabledV1: false })", stopAt);
ok(stopAt > startAt && saveFalseAt > stopAt, 'C2 关闭：先 POST /api/steward/stop 再落盘 false');
ok(/if \(!await saveConfig\(\{ stewardEnabledV1: true \}\)\) \{ if \(box\) box\.checked = false; return false; \}/.test(settings)
  && /if \(!started\) \{ if \(box\) box\.checked = true|if \(!started\) \{ if \(box\) box\.checked = false;/.test(settings),
  'C3 任一步失败都回滚勾选框（不留下「界面开着、盘上没开」）');
ok(/async function stewardStart\(\) \{ return call\('\/api\/steward\/start', \{ method: 'POST' \}\); \}/.test(settings)
  && /async function stewardStop\(\) \{ return call\('\/api\/steward\/stop', \{ method: 'POST' \}\); \}/.test(settings),
  'C4 启停各只有一个函数封装（别处不许再拼这两条请求）');
// 一键停机只动运行态，不动配置（§8.6「常驻且永远可点」）。
const stopBlock = settings.slice(settings.indexOf('async function toggleStopped'), settings.indexOf('function setStopped'));
ok(!/saveConfig\(/.test(stopBlock), 'C5 一键停机／唤醒不写配置（只动运行态）');

// ─── D 零 innerHTML、零计时器、<a download> 只此一处 ─────────────────────────────
ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(settingsCode),
  'D1 零 innerHTML/insertAdjacentHTML/document.write');
// 117n-M1 重钉：el()/button()/clear() 搬进 steward-chips.js 集中定义（六个消费方零本地重复）之后，
// settings.js 自己不再直接调 .createElement——但它仍然只经从 chips.js import 的共享
// el()/button()/clear() 生成节点，createElement 本体仍可在 chips.js 里查证；同一条 chips import
// 也确实带着 doc/byId/el/clear/button 这五个名字（fromChips 是下面 B 节已经解析好的那份，此处复用
// 不再重新解析一次）。原判据只证明「某处调过 createElement」；新判据在此之上再加两条正面证据
// （五个名字真的都 import 了、零本地重复定义），是更强而不是更弱的版本。
ok(/textContent/.test(settings)
  && /createElement\(/.test(chips)
  && ['doc', 'byId', 'el', 'clear', 'button'].every(name => fromChips.names.includes(name))
  && !/function el\(tag, className, text\) \{/.test(settingsCode)
  && !/function button\(className, text, onClick\) \{/.test(settingsCode)
  && !/function clear\(node\) \{ if \(node\)/.test(settingsCode)
  && !/const doc = \(\) => globalThis\.document \|\| null;/.test(settingsCode)
  && !/const byId = id => \(doc\(\) \? doc\(\)\.getElementById\(id\) : null\);/.test(settingsCode),
  'D2 设置页的节点创建委托给 steward-chips.js 共享的 el()/button()/clear()（117n-M1 去重）：五个名字都从同一条 import 拿、零本地重复定义，createElement 仍可在 chips.js 里查证');
const count = (source, pattern) => (source.match(pattern) || []).length;
ok(count(settingsCode, /setInterval\(/g) === 0 && count(settingsCode, /setTimeout\(/g) === 0,
  'D3 设置页零计时器（不轮询；停机态由壳层那一处已有的 setInterval 喂进来）');
const privacyExport = fs.readFileSync(path.join(PUBLIC, 'js/privacy-export.js'), 'utf8');
const memoryExport = functionBlock(settings, 'exportMemory');
// Mermaid shares the module and proof loop; memory still delegates only to the
// text action, whose final bytes and filename must come from the host artifact.
const textCopyAction = functionBlock(privacyExport, 'downloadPrivacyExport');
ok(count(settingsCode, /\.download = /g) === 0
  && memoryExport.includes("await import('./privacy-export.js')")
  && memoryExport.includes("downloadPrivacyExport({ kind: 'memory', plaintext })")
  && textCopyAction.includes('await validatedCopy({ ...request, expectedPrivacy },')
  && count(stripComments(textCopyAction), /\.download = /g) === 1
  && textCopyAction.includes('link.download = artifact.filename')
  && textCopyAction.includes('new Blob([value.content]'),
  'D4 记忆导出惰性委托唯一受保护下载器；设置模块零原文 Blob/下载，实际字节与文件名来自同一宿主成品');
ok(count(stewardShell, /setInterval\(/g) === 1,
  'D5 steward-shell.js 仍然全文件恰好一处 setInterval（117b 的 C2a 未被 117e 稀释）');
ok(count(stewardShell, /\bapi\(/g) === 1,
  'D6 steward-shell.js 仍然全文件恰好一处 api() 调用（117a 的 C3a 未被稀释；settings 拿到的是注入的引用）');
// 结构化 error 绝不 String() 直落（与 117e 第 0 步给 conversation 立的同一条纪律）。
const afterHelper = settingsCode.slice(settingsCode.indexOf('async function call('));
ok(!/String\([^)]*\berror\b/.test(afterHelper), 'D7 errorText 之外零 String(<error 值>)');
// 117n-M1②：settings.js 原来的本地 errorText 少了 error instanceof Error 分支（api() 抛出的原始
// Error 会退化成「[object Object]」那一类）——它旁边的注释自己也承认「与 steward-conversation
// 同一条纪律」，那就该是【同一份】而不是【抄一份】。现在直接 import steward-conversation.js 的
// stewardErrorText，本文件零第二份错误解包实现。
// 3.3：换成 stewardReason（先按码、两种语言都有；它自己就是 stewardErrorText 加那两张表）。
ok(/import \{ stewardReason \} from '\.\/steward-conversation\.js';/.test(settings),
  'D7b settings.js 的错误信封解包从 steward-conversation.js import，不是自己再写一份');
ok(!/function errorText\(error\) \{/.test(settingsCode),
  'D7c 旧的本地 errorText（漏了 error instanceof Error 分支的弱化版）已经不在了');
ok((settingsCode.match(/stewardReason\(/g) || []).length >= 2,
  'D7d call() 里两处（response.error 分支与 catch 分支）都改用了 stewardReason');

// ─── E 两个常驻控件（121-K4 起住在外框顶栏）+ 头像菜单三项 ──────────────────────
// 121-K4（34 号文 §2.2）：盾牌（新任务默认权限）与一键停机从管家壳头部搬到【两视角共用的顶栏】
// —— 它们管的是全局默认权限与全局停机，不该只在一个视角里够得着。行为与 id 一个字没动
// （js/steward-settings.js 仍按 id 接线），所以这里改的只是「在哪一段 HTML 里找它们」。
const topbarStart_ = html.indexOf('<header class="app-topbar"');
const topbarEnd_ = html.indexOf('</header>', topbarStart_);
const topbar = html.slice(topbarStart_, topbarEnd_);
const stewardStart_ = html.indexOf('<section id="stewardShell"');
const headerEnd = html.indexOf('</header>', stewardStart_);
const header = html.slice(stewardStart_, headerEnd);
ok(/id="stewardShieldBtn"[^>]*aria-haspopup="true"/.test(topbar) && /id="stewardShieldMenu"[^>]*role="menu"/.test(topbar)
  && !/id="stewardShieldBtn"/.test(header),
  'E1 盾牌按钮与四档菜单在外框顶栏里（两视角共用；管家壳头部不再有第二份）');
ok(/id="stewardStopBtn"/.test(topbar) && !/id="stewardStopBtn"/.test(header),
  'E2 一键停机键常驻在外框顶栏里（工作台视角由样式层收起 —— 它是管家专用）');
ok(/class="tb-right"/.test(topbar) && !/class="steward-header-actions"/.test(html),
  'E3 两个常驻控件在顶栏右侧那一组里；壳头部那条 actions 行随搬家退役');
ok(Array.isArray(mod.STEWARD_MEMORY_KINDS) && typeof mod.createStewardSettingsDomain === 'function',
  'E4 设置域是导出的工厂函数');
// 121-K7 翻面重钉（34 号文 §2.3 末段／§2.4／§9 K7 验收「头像菜单只剩『细节』『设置』」）：
// 「记得的关于你」「行动流水」搬进左栏栏底的口袋（js/rail-pocket.js），头像菜单只剩一项。
// **两半一起钉**（否则「搬走」会退化成「删掉」）：这里钉菜单表只剩 settings，下面 E5b 钉那两个
// section 名在口袋那张表里各出现一次、且落在同一个 openStewardPanel 上。
const menuSections = (await import(pathToFileURL(path.join(PUBLIC, 'js', 'steward-conversation.js')).href)).STEWARD_MENU_SECTIONS;
ok(Array.isArray(menuSections) && JSON.stringify(menuSections) === JSON.stringify([
  ['stewardShell.menu.settings', ''],
]), `E5 头像菜单在「细节」之后只剩「设置」一项（实测 ${JSON.stringify(menuSections)}）`);
const pocketMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'rail-pocket.js')).href);
const pocketItems = pocketMod.RAIL_POCKET_ITEMS;
ok(Array.isArray(pocketItems) && pocketItems.length === 5
  && pocketItems.map(item => item.id).join(',') === 'schedule,agreed,decisions,memory,doctor'
  && pocketItems.map(item => item.panel).join(',') === 'schedule,agreed,decisions,memory,',
  `E5b 口袋恰五项、顺序与 section 名固定（§2.3：定时任务／说好的事（3.4，开自己的窗口）／行动流水／记得的关于你／体检 · 用量；实测 ${JSON.stringify(pocketItems.map(i => [i.id, i.panel]))}）`);
const settingsSrc = fs.readFileSync(path.join(PUBLIC, 'js', 'steward-settings.js'), 'utf8');
ok(pocketItems.filter(item => item.panel && item.id !== 'agreed').every(item => new RegExp(`\\n    ${item.panel}: 'cfgStewardGroup`).test(settingsSrc)),
  'E5b2 口袋那三个 section 名在 steward-settings.js 的 PANEL_SECTIONS 表里各有一条落点（deep link 不是死链）');
ok(pocketItems.every(item => typeof pocketMod.RAIL_POCKET_ITEMS === 'object' && zh[item.labelKey] && en[item.labelKey]),
  'E5c 口袋五项的短词四份 locale 齐');
ok(/openStewardPanel\(section\)/.test(conversation) && /openStewardPanel = null,/.test(conversation),
  'E6 对话模块只负责调用注入的 openStewardPanel（不认识设置页的任何 id）');
ok(/openStewardPanel: \(section, providerId\) => settings\.openPanel\(section, providerId\),/.test(stewardShell),
  'E7 注入在 steward-shell.js 内完成（组合根不参与）');

// ─── F 组合根口径 ───────────────────────────────────────────────────────────────
const appLines = app.split(/\r?\n/).length;
ok(appLines <= 1280, `F1 app.js 仍在 1280 行护栏内（实测 ${appLines}）`);
const appStewardLines = app.split('\n').filter(line => /fillStewardSettings|openSettingsTab:/.test(line));
ok(appStewardLines.length === 2 && appStewardLines.every(line => /\/\/ 117e/.test(line)),
  `F2 组合根为 117e 净增恰好两行注入（fillStewardSettings + openSettingsTab；实测 ${appStewardLines.length} 行）`);
// 117j classic-2 重钉：这两条管家侧的旁路各自包了一层 try/catch（谁抛错都不该把它后面的草稿播种与
// renderProviders() 一起带走）。「只多一处调用」这条契约一个字没变，变的是它外面多了一层守卫。
ok(count(providerSettings, /fillStewardSettings\(\)/g) === 1
  && /try \{ fillStewardSettings\(\); \}          \/\/ 117e/.test(providerSettings),
  'F3 provider-settings.js 只多一处 fillStewardSettings() 调用（既有静态锁只加）');
ok(/try \{ syncStewardShellAvailability\(\); \}[\s\S]{0,120}console\.warn\('\[steward\] syncStewardShellAvailability failed'/.test(providerSettings)
  && /try \{ fillStewardSettings\(\); \}[\s\S]{0,120}console\.warn\('\[steward\] fillStewardSettings failed'/.test(providerSettings),
  'F3b 117j classic-2：两条管家旁路各自 try/catch + console.warn，任何抛错不得阻断其后的草稿播种与 renderProviders()');
// 117j UX-F1 重钉：注入表多了 syncShellAvailability（总开关关掉即回经典，判定仍在壳层单点）。
ok(/const settings = createStewardSettingsDomain\(\{\s*api, state, t, saveConfigPartial, openSettingsTab, presence: presenceApi, tCount,\s*syncShellAvailability: \(\) => syncStewardShellAvailability\(\),\s*\}\);/.test(stewardShell),
  'F4 设置域在 steward-shell.js 内组装并注入依赖');
ok(/try \{ syncShellAvailability\(\); \} catch \(error\) \{ console\.warn\('\[steward\] syncShellAvailability failed', error\); \}/.test(settings),
  'F4b 117j UX-F1：总开关落盘之后跑一次准入判定 —— 人在管家壳里就 recoverStewardShell 回经典（状态行说的和看到的必须是同一件事）');

// ─── G 新样式层三处登记 + token / 降级 / 窄屏 ───────────────────────────────────
ok(styles.includes('@import url("/css/views/steward-settings.css");')
  && html.includes('<link rel="stylesheet" href="/css/views/steward-settings.css" />'),
  'G1 styles.css @import 与 index.html 直链同步收录 steward-settings.css');
ok(readFrontendCss.includes("'css/views/steward-settings.css',"),
  'G2 read-frontend-css.js 的 CSS_PAYLOAD_GROUPS 收录 steward-settings.css');
ok(overlayPayload.has('app/public/css/views/steward-settings.css')
  && overlayPayload.has('app/public/js/steward-settings.js'),
  'G3 离线包清单收录 117e 的两个新文件');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(cssCode), 'G4 设置层 CSS 全部使用主题/语义 token，无硬编码色值');
ok(/@media \(prefers-reduced-motion: reduce\)/.test(css), 'G5 reduced-motion 降级分支存在');
ok(/@media \(max-width: 390px\)/.test(css), 'G6 390px 窄屏断点存在');
ok(/\.steward-decisions \{ overflow-x: auto; \}/.test(css), 'G7 宽表自己横向滚（页面不横滚）');

// ─── H i18n：两组键中英对称 + 禁词 + 引用齐备 ──────────────────────────────────
for (const prefix of ['settings.steward.', 'stewardShell.menu.']) {
  const zhKeys = Object.keys(zh).filter(key => key.startsWith(prefix)).sort();
  const enKeys = Object.keys(en).filter(key => key.startsWith(prefix)).sort();
  ok(zhKeys.length > 0 && JSON.stringify(zhKeys) === JSON.stringify(enKeys),
    `H1 ${prefix}* 中英键对称（${zhKeys.length} 条）`);
}
const FORBIDDEN = [/速问/, /不立单/, /已切到档位/, /Pretender/, /3\.0/];
const namespaced = Object.keys(zh).filter(key => key.startsWith('settings.steward.') || key.startsWith('stewardShell.'));
for (const pattern of FORBIDDEN) {
  ok(namespaced.every(key => !pattern.test(String(zh[key])) && !pattern.test(String(en[key])))
    && !pattern.test(settingsCode) && !pattern.test(cssCode),
    `H2 文案与源码零出现 ${pattern.source}`);
}
const usedKeys = [...new Set([...settings.matchAll(/'((?:settings\.steward|stewardShell)\.[a-zA-Z0-9_.]+)'/g)].map(m => m[1]))];
const missingKeys = usedKeys.filter(key => typeof zh[key] !== 'string' || typeof en[key] !== 'string');
ok(missingKeys.length === 0, `H3 模块引用的 ${usedKeys.length} 个 i18n 键中英都齐备（缺: ${missingKeys.join(',') || '无'}）`);
// 两组模板键（记忆 kind 与流水列头）也必须齐备 —— 它们是 `${}` 拼出来的，上面那条扫不到。
const template = [
  ...mod.STEWARD_MEMORY_KINDS.map(kind => `settings.steward.memory.kind.${kind}`),
  ...['at', 'what', 'thread', 'permission', 'basis', 'cost', 'undo'].map(col => `settings.steward.decisions.col.${col}`),
  ...Object.values(mod.STEWARD_TOOL_LABEL_KEYS),
];
const missingTemplate = template.filter(key => typeof zh[key] !== 'string' || typeof en[key] !== 'string');
ok(missingTemplate.length === 0, `H4 模板拼出来的 ${template.length} 个键也齐备（缺: ${missingTemplate.join(',') || '无'}）`);
// H5（117m）：这张表必须盖住 13h 的 STEWARD_ACTION_HOOKS 全部键 —— 逐名对账，不是计数。
// 117m-A4 新增 steward_thread_stop 时就漏了这一条，后果是「行动流水」那一列把内部 id
// 原样显给用户（§8.1 原则 7 明文禁止，上一轮用户就为这类事提过意见）。
// 钉成逐名对账：以后再加管家工具，漏登记会当场红，而不是等用户在界面上看到 id。
// 117 波 T2(32 号文 §5):13h 拆成六个文件(纯搬家),STEWARD_ACTION_HOOKS 这张表随共享常量块
// 搬进 13m-steward-runner-base.js。钉的事实(表里每个工具在前端都有人话标签)一字未改,只换读取来源。
const runnerSrc = fs.readFileSync(path.join(ROOT, 'ruyi-workbench', 'app', 'src', '13m-steward-runner-base.js'), 'utf8');
const hooksBlock = (runnerSrc.split('const STEWARD_ACTION_HOOKS = Object.freeze({')[1] || '').split('});')[0];
const hookNames = [...hooksBlock.matchAll(new RegExp('^\\s*(steward_[a-z_]+):', 'gm'))].map(m => m[1]);
const labelled = new Set(Object.keys(mod.STEWARD_TOOL_LABEL_KEYS));
const unlabelled = hookNames.filter(name => !labelled.has(name));
ok(hookNames.length >= 10 && unlabelled.length === 0,
  `H5 STEWARD_ACTION_HOOKS 的 ${hookNames.length} 个工具在前端都有人话标签（缺: ${unlabelled.join(',') || '无'}）`);


// ─── I 后端面：只用 116 已有的 + 117e 第 0 步那一条 ───────────────────────────────
// Saved Playbooks adds one read in its existing schedule-form owner. Project only that
// exact default-GET expression before applying the unchanged legacy route surface below.
// This is a narrow source-spelling contract, not a general JavaScript scope analyzer.
function beforeSavedSchedulePlaybooks(source) {
  const owner = functionBlock(source, 'fillSchedulePlaybooks');
  const call = "api('/api/playbooks')";
  if (!owner || (source.match(/async function fillSchedulePlaybooks\s*\(/g) || []).length !== 1
    || source.split(call).length !== 2 || owner.split(call).length !== 2
    || (owner.match(/\/api\//g) || []).length !== 1
    || !owner.includes('const response = await ' + call + ';')
    || !owner.includes('scheduleTemplates = response?.playbooks || [];')) return null;
  return source.replace(call, "api('')");
}
function settingsRoutePaths(source) {
  return [...new Set([
    ...[...source.matchAll(/'(\/api\/[a-z/-]+)[^']*'/g)].map(match => match[1]),
    ...[...source.matchAll(/`(\/api\/[a-z/-]+)\?/g)].map(match => match[1]),
  ])].sort();
}
const settingsRouteCode = beforeSavedSchedulePlaybooks(settingsCode);
const routes = [...new Set([
  ...[...(settingsRouteCode || settingsCode).matchAll(/'(\/api\/[a-z/-]+)[^']*'/g)].map(match => match[1]),
  ...[...(settingsRouteCode || settingsCode).matchAll(/`(\/api\/[a-z/-]+)\?/g)].map(match => match[1]),
])].sort();
const ALLOWED = [
  '/api/config-is-not-called-here',  // 占位：配置写口只经注入的 saveConfigPartial，本模块不拼它
  '/api/session/rewind', '/api/steward/decisions', '/api/steward/memory', '/api/steward/memory/clear',
  '/api/steward/memory/edit', '/api/steward/memory/restore',
  '/api/steward/memory/veto', '/api/steward/start', '/api/steward/state', '/api/steward/stop',
  // 123-M2(37 号文 §3.6):定时任务块从只读改成可建可改 —— 六条 /api/scheduler/tasks 里的
  // GET/POST/PATCH/DELETE/run-now/runs 全部落在这一个前缀上(正则只抓到前缀,后面的 /:id 与
  // ?limit= 不入表);另加 /api/missions —— 「在一条已有线程里跑」那个下拉的候选来自左栏
  // 已经在取的那一份,不裸发第二种取数。两者都是【读/写定时任务】这件事本身要的面,不是绕道。
  '/api/missions', '/api/scheduler/tasks',
].filter(route => !route.includes('not-called-here')).sort();
ok(JSON.stringify(routes) === JSON.stringify(ALLOWED),
  `I1 设置模块仅调用现有路由；记忆导出已委托受保护出口（实测 ${JSON.stringify(routes)}）`);
ok(settingsRouteCode !== null, 'I1c Saved Playbooks only adds its exact default-GET call in the schedule-form owner');
const acceptsSettingsRoutes = source => {
  const legacy = beforeSavedSchedulePlaybooks(source);
  return legacy !== null && JSON.stringify(settingsRoutePaths(legacy)) === JSON.stringify(ALLOWED);
};
const playbookCall = "api('/api/playbooks')";
for (const [name, source, expected] of [
  ['owned saved-playbook read', settingsCode, true],
  ['unknown route', settingsCode + "\napi('/api/unknown');", false],
  ['same-prefix route', settingsCode.replace(playbookCall, "api('/api/playbooks/unknown')"), false],
  ['duplicate read outside owner', settingsCode + "\n" + playbookCall + ';', false],
  ['missing owned read', settingsCode.replace(playbookCall, "api('')"), false],
  ['changed method', settingsCode.replace(playbookCall, "api('/api/playbooks', { method: 'POST' })"), false],
  ['moved read', settingsCode.replace(playbookCall, "api('')") + "\n" + playbookCall + ';', false],
  ['unknown route in owner', settingsCode.replace(playbookCall, playbookCall + "; await api('/api/unknown')"), false],
  ['duplicate owner', settingsCode + "\nasync function fillSchedulePlaybooks() {}", false],
]) ok(acceptsSettingsRoutes(source) === expected, 'I1d finite route projection: ' + name);
const exportRoutes = [...new Set([...privacyExport.matchAll(/'(\/api\/[a-z/-]+)'/g)].map(match => match[1]))];
ok(JSON.stringify(exportRoutes) === JSON.stringify(['/api/privacy/export'])
  && privacyExport.includes("op: 'validate'") && !/\bfetch\(/.test(stripComments(privacyExport)),
  'I1b 共用下载器仅经鉴权 api 调唯一 /api/privacy/export，保留最终 validate 无旁路');
ok(!/\/api\/config/.test(settingsCode) && count(settingsCode, /saveConfigPartial\(/g) >= 1,
  'I2 配置写口只经注入的 saveConfigPartial（本模块不自己拼 POST /api/config）');
ok(count(settingsCode, /\bfetch\(/g) === 0, 'I3 零直调 fetch（一律经注入的 api()）');

// ─── J 117l-A3：新开线程用什么模型（强/快两档）──────────────────────────────────
const THREAD_MODEL_IDS = ['cfgStewardGroupThreadModels', 'cfgStewardThreadModelsHeading',
  'cfgStewardStrongProviderId', 'cfgStewardStrongModel', 'cfgStewardFastProviderId', 'cfgStewardFastModel'];
// W6 翻面重钉：这一组随「管家用的模型」一起搬进「模型分配」那张表（谁用哪个模型，一处看全）。
const missingThreadModelIds = THREAD_MODEL_IDS.filter(id => !new RegExp(`id="${id}"`).test(modelsPanel));
ok(missingThreadModelIds.length === 0, `J1 六个 id 都在「模型分配」页里（缺: ${missingThreadModelIds.join(',') || '无'}）`);
const stewardRowIdx = modelsPanel.indexOf('id="cfgStewardProviderId"');
const threadModelsIdx = modelsPanel.indexOf('id="cfgStewardGroupThreadModels"');
ok(stewardRowIdx > 0 && threadModelsIdx > stewardRowIdx && modelsPanel.indexOf('id="cfgMainProvider"') < stewardRowIdx,
  'J2 表里的顺序：对话主模型 → 管家用的模型 → 新开线程两档（钱与模型相关的几行挨着）');
// fillProviderOptions 只有一处定义、三处调用（管家自己／强模型／快模型三个 select 共用同一份填充逻辑，
// 不复制第二份）：字面量出现次数 = 1 处 `function fillProviderOptions(` + 3 处调用 = 4。
ok(count(settingsCode, /function fillProviderOptions\(/g) === 1, 'J3 fillProviderOptions 只有一处定义');
ok(count(settingsCode, /fillProviderOptions\(/g) === 4,
  `J4 fillProviderOptions 恰好三处调用（连同定义共 4 处字面量；实测 ${count(settingsCode, /fillProviderOptions\(/g)}）`);
// stewardThreadModels 整对象上传：merge 出来的补丁必须带上 current（既有的另一档），不是只传半个。
ok(/const current = \(config\(\)\.stewardThreadModels/.test(settings) && /\.\.\.current, \[tier\]:/.test(settings),
  'J5 强/快两档的写口在当前 config 基础上合并整个 stewardThreadModels 对象上传（不是只传半个）');
const THREAD_MODEL_KEYS = [
  'settings.steward.group.threadModels', 'settings.steward.threadModels.strongProvider',
  'settings.steward.threadModels.strongModel', 'settings.steward.threadModels.fastProvider',
  'settings.steward.threadModels.fastModel', 'settings.steward.threadModels.hint',
];
const missingThreadModelKeys = THREAD_MODEL_KEYS.filter(key => !(typeof zh[key] === 'string' && zh[key].length > 0 && typeof en[key] === 'string' && en[key].length > 0));
ok(missingThreadModelKeys.length === 0, `J6 六个新 i18n 键 zh/en 都非空（缺: ${missingThreadModelKeys.join(',') || '无'}）`);
// W6：表里每一行只有一枚可见标签（服务商与模型两枚下拉的名字走 aria-label），所以「×× 服务商」那两个键
// 挂在 data-i18n-attr 的 aria-label 上 —— 仍然是挂着的，不是孤儿翻译。
ok(THREAD_MODEL_KEYS.every(key => modelsPanel.includes(`data-i18n="${key}"`) || modelsPanel.includes(`aria-label:${key}"`)),
  'J7 六个键都在「模型分配」页里挂上（data-i18n 或 aria-label，不是孤儿翻译）');

// ─── K F5a 图标集：头部两枚常驻控件（27 号文 §11.13.1「F 追加」／32 号文 §2.2 F5）──────
// 这一组钉的是【哪件事必须成立】，不是「某个字面量还在不在」（32 号文 §4 纪律 4）：
//   · 本模块零 SVG 路径常量 —— F5a 之前这里躺着 ICON_SHIELD 与 ICON_STOP 两份孤本；
//   · 停机键与线程「停止」【不是同一枚图标】—— 这正是派单要求重钉的那条可证伪事实
//     （修前两处都是「圆里一个方块」，同形不同义）；
//   · 四档各有自己的盾内字形，且字形名【由档位名派生】（本模块仍然零四档字面量，B4 未被稀释）；
//   · 按钮的可及名一个字没变（读屏读到的仍是那句人话，界面上多出来的角标是图标不是文字）。
const iconsSrc = read('js/icons.js');
const iconsMod = await import(pathToFileURL(path.join(PUBLIC, 'js', 'icons.js')).href);
const iconNameSet = new Set(iconsMod.iconNames());
ok(!/ICON_STOP|ICON_SHIELD|SVG_NS/.test(settingsCode)
  && !/M12 3a9 9 0 100 18 9 9 0 000-18z/.test(settings)
  && !/createElementNS/.test(settingsCode)
  && count(settingsCode, /'M\d[\d .a-zA-Z-]{8,}'/g) === 0,
  'K1 本模块零 SVG 路径常量、零 createElementNS：两枚控件的字形全部由 icons.js 的 icon() 建（ICON_STOP 那份孤本已死）');
const settingsIconNames = [...settingsCode.matchAll(/icon\('([A-Za-z]+)'/g)].map(match => match[1]);
ok(settingsIconNames.length >= 1 && settingsIconNames.every(name => iconNameSet.has(name)),
  `K2 本模块取用的每一个字形名都真的在 ICONS 表里（实测 ${JSON.stringify([...new Set(settingsIconNames)])}）`);
ok(/paintIconButton\(node, stopped \? 'powerOff' : 'power', label\)/.test(settingsCode)
  && iconNameSet.has('power') && iconNameSet.has('powerOff')
  && !/'stop'/.test(settingsCode)
  && count(iconsSrc, /M4\.5 19\.5 19\.5 4\.5/g) === 1,
  'K3 停机键与线程「停止」不是同一枚图标：管家停机／唤醒用电源符（已停机加一道斜杠，全表只此一处斜杠），实心方块 stop 只归线程用，本模块一次都不取它');
const permissionGlyphs = chipsMod.STEWARD_PERMISSION_MODES.map(mode => iconsMod.permissionIconName(mode));
ok(permissionGlyphs.every(name => iconNameSet.has(name) && name !== 'shield')
  && new Set(permissionGlyphs).size === chipsMod.STEWARD_PERMISSION_MODES.length,
  `K4 四档【各有】自己的盾内字形：都在表里、两两不同、没有一档退回家族标 shield（实测 ${JSON.stringify(permissionGlyphs)}）`);
const SHIELD_OUTLINE = 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z';
ok(permissionGlyphs.every(name => new RegExp('^ {2}' + name + ': \\[[\\s\\S]{0,120}?'
  + SHIELD_OUTLINE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'm').test(iconsSrc)),
  'K4b 四枚盾牌共享同一条盾牌轮廓（家族标不变，四档只换盾【里面】那个字形）');
ok(/permissionIconName\(mode\)/.test(settingsCode)
  && !/'acceptEdits'/.test(settingsCode) && !/'plan'/.test(settingsCode) && !/'auto'/.test(settingsCode)
  && count(stripComments(iconsSrc), /STEWARD_PERMISSION_MODES|'acceptEdits'|'plan'|'auto'/g) === 0,
  'K4c 盾内字形名【由档位名派生】而不是查第二张表：settings 零四档字面量（B4 未被本刀稀释），icons.js 也不认识那张四档表');
ok(/node\.appendChild\(el\('span', 'steward-icon-label', label\)\);/.test(settingsCode)
  && /node\.title = label;/.test(settingsCode) && /node\.setAttribute\('aria-label', label\);/.test(settingsCode),
  'K5 停机键的可及名一个字没变：只给读屏的 .steward-icon-label ＋ title ＋ aria-label 仍是同一句人话');
ok(/const caret = icon\('caret', 12\);/.test(settingsCode)
  && !/[▾▼⌄∨]/.test(settingsCode) && !/[▾▼]/.test(cssCode)
  && /paintShieldButton\(btn, permissionIconName\(mode\), t\(permissionLabelKey\(mode, newTasks\(\)\)\)\);/.test(settingsCode),
  'K6 胶囊右边的角标是一枚【图标】不是文字字符 —— 否则盾牌按钮的 textContent 就不再逐字等于档位名（既有 C0b 读的就是它）');
ok(/\.steward-shield \{[\s\S]{0,400}?border-radius: var\(--r-pill\);/.test(css)
  && /\.steward-shield-label \{/.test(css) && /\.steward-shield-caret \{/.test(css)
  && /\.steward-stop-btn \{[\s\S]{0,300}?width: 34px;/.test(css),
  'K7 盾牌是「盾＋档位名＋角标」的胶囊（档位名常驻，图标不再是唯一信号）；停机键仍是那颗 34px 圆键');
// 改了外形不许改行为：菜单仍然进同一个 Esc 栈、仍然带自己那份「哪些节点算我的」判据（117j copy-P2-4
// 与 117k 的点别处收回），四档选项仍然是 role="menuitemradio" ＋ aria-checked，全自动仍然先过二次确认。
ok(/releaseShieldEscape = stewardEscapeStack\.push\(/.test(settingsCode)
  && /const own = byId\('stewardShieldMenu'\);/.test(settingsCode)
  && /const trigger = byId\('stewardShieldBtn'\);/.test(settingsCode)
  && /option\.setAttribute\('role', 'menuitemradio'\);/.test(settingsCode)
  && /option\.setAttribute\('aria-checked', current === mode \? 'true' : 'false'\);/.test(settingsCode)
  && /btn\.setAttribute\('aria-controls', 'stewardShieldMenu'\);/.test(settingsCode)
  && /if \(STEWARD_PERMISSION_CONFIRM_MODES\.includes\(mode\)\) \{/.test(settingsCode.slice(settingsCode.indexOf('function toggleShield()'))),
  'K8 换了外形没换行为：菜单仍进同一个 Esc 栈（连「点别处算不算我的」那份判据一起）、四档仍是 menuitemradio ＋ aria-checked ＋ aria-controls，需要二次确认的那一档仍先过确认');

// ─── L 40 号文 P0 三小件（123-M2 登记里够得着的那三条）────────────────────────
// L1 两枚不可逆动作的确认文案键住【登记表】，不在调用点拼键（33 号文 §4「四套收一套」的纪律）。
// 读的是导出的对象本身，不是源码文本 —— 钉的是「这两条确认存在且指向这几个键」这件事。
{
  const table = confirmPanelMod.CONFIRM_TEXT || {};
  ok(table.scheduleRunNow && table.scheduleRunNow.titleKey === 'settings.steward.schedule.runNow'
    && table.scheduleRunNow.bodyKey === 'settings.steward.schedule.runNowConfirm'
    && table.scheduleDelete && table.scheduleDelete.titleKey === 'settings.steward.schedule.delete'
    && table.scheduleDelete.bodyKey === 'settings.steward.schedule.deleteConfirm',
  'L1 定时任务两枚不可逆动作的确认键在 confirm-panel 的登记表里（scheduleRunNow / scheduleDelete）');
}
for (const key of ['settings.steward.schedule.runNowConfirm', 'settings.steward.schedule.deleteConfirm']) {
  ok(typeof zh[key] === 'string' && zh[key].includes('{{title}}')
    && typeof en[key] === 'string' && en[key].includes('{{title}}'),
  `L1b ${key} 中英各一条，且带 {{title}} 占位（i18n 的插值是双花括号——单花括号会原样上屏）`);
}
// L2 调用点：两枚都必须先 await 确认再动手。confirmDanger 的契约是「false = 没得到允许」，
// 少一个 await 就等于点了直接执行 —— 这正是修前的样子。
ok(/async \(\) => \{\s*if \(!await confirmDanger\(\{ name: 'scheduleRunNow', bodyParams: \{ title: taskTitle \} \}\)\) return false;\s*return scheduleAction\(`\$\{SCHEDULE_TASKS_PATH\}\/\$\{id\}\/run-now`/.test(settingsCode),
  'L2 「立即运行」先过确认再发 run-now');
ok(/async \(\) => \{\s*if \(!await confirmDanger\(\{ name: 'scheduleDelete', bodyParams: \{ title: taskTitle \} \}\)\) return false;\s*return scheduleAction\(`\$\{SCHEDULE_TASKS_PATH\}\/\$\{id\}`, \{ method: 'DELETE' \}\)/.test(settingsCode),
  'L2b 「删除」先过确认再发 DELETE');
ok((settingsCode.match(/\/run-now`/g) || []).length === 1
  && (settingsCode.match(/method: 'DELETE'/g) || []).length === 1,
  'L2c 这两条路各只有一处 —— 不存在绕过确认的第二个入口');
// L3 安静卡「稍后」推迟多久：设置里有入口，钳位仍然只由服务端做（客户端不抄第二份）。
ok(/id="cfgStewardQuietSnoozeMinutes" type="number" min="1" max="1440" step="1"/.test(html)
  && /data-i18n="settings\.steward\.quietSnoozeMinutes"/.test(html),
  'L3 「提醒」那一组里有「稍后推迟多久」的入口（min/max 只是浏览器输入提示）');
ok(/snoozeMinutes\.value = Number\.isFinite\(Number\(c\.quietCardSnoozeMinutes\)\)/.test(settingsCode)
  && /onChange\('cfgStewardQuietSnoozeMinutes', async event => \{\s*if \(!await saveConfig\(\{ quietCardSnoozeMinutes: num\(event\.target, 30\) \}\)\) return;/.test(settingsCode)
  && /const clamped = Number\(config\(\)\.quietCardSnoozeMinutes\);/.test(settingsCode),
  'L3b 读服务端的数、写回服务端、再把【服务端钳过的】那个数回填（与 threadIndexRecent 同一个模具）');
ok(typeof zh['settings.steward.quietSnoozeMinutes'] === 'string' && typeof en['settings.steward.quietSnoozeMinutes'] === 'string'
  && typeof zh['settings.steward.quietSnoozeMinutesHint'] === 'string' && typeof en['settings.steward.quietSnoozeMinutesHint'] === 'string',
  'L3c 两条新键中英各一');
// L4 定时任务块订阅推送：口袋与焦点栏早就订了，这一块修前只有「打开／按刷新／做完一个动作」三个时刻。
ok(/setEventStream: stream => \{[\s\S]{0,400}?stream\.on\('schedule\.changed', \(\) => \{ if \(scheduleLoaded\) void loadSchedule\(\); \}\);/.test(settingsCode),
  'L4 设置域订 schedule.changed，且没打开过这一块（scheduleLoaded 假）就不刷');
// 重画不许把用户正展开着的那一格扔掉（改这条之前 scheduler-ui.browser 的 B3/B4 真红过——整张表
// 重画把展开的 runs 一起扔了）。127-F6 把判据收成一处：**「展开着哪一条」必须读在重画这一刻**
// （读在这一趟起跑时就漏掉「在飞期间才展开的」那一条，那正是 F6 抓到的真红），而且推送、按刷新键、
// 做完一个动作三条路都走 loadSchedule 这一处，不许哪条路自己再判一遍。
{
  const body = (settingsCode.split('async function loadSchedule() {')[1] || '').split('\n  }')[0];
  ok(/await api\(SCHEDULE_TASKS_PATH\)[\s\S]*const openId = scheduleOpenRuns;[\s\S]*scheduleOpenRuns = '';[\s\S]*renderSchedule\(scheduleRows\)[\s\S]*if \(openId\) void reopenRuns\(openId\)/.test(body),
    'L4e 重画那一刻才读「展开着哪一条」，重画完展开回来（在飞期间展开的也护得住）');
  // 只此一处：别再长出第二个「重画完自己判一遍」的入口（两处判据分家就是 F6 那个缝的来路）。
  const reopens = (settingsCode.match(/void reopenRuns\(/g) || []).length;
  const clears = (settingsCode.match(/(?<!let )scheduleOpenRuns = '';/g) || []).length;   // 不数那一行声明
  ok(reopens === 1 && clears === 2,
    `L4e2 展开态只由 loadSchedule 与 toggleRuns 两处清空（实得 reopenRuns 调用 ${reopens} 处、清空 ${clears} 处）`);
}
ok((settingsCode.match(/stream\.on\(/g) || []).length === 1,
  'L4b 只订这一帧 —— 设置页不是第二个事件消费中心');
// 取 runs 的那一趟里表可能被重画：落点必须重新找一次，不能往脱离文档的节点上画（B3 的真因）。
ok(/const live = liveRunsHost\(taskId, host\);/.test(settingsCode)
  && /function liveRunsHost\(taskId, host\) \{\s*if \(host && host\.isConnected\) return host;/.test(settingsCode)
  && !/for \(const run of runs\) host\.appendChild/.test(settingsCode),
'L4f runs 一律画进【还在文档里】的那个落点（host 脱离了就按 taskId 重新找）');
ok(/settings\.setEventStream\(eventStream\);/.test(stewardShell),
  'L4c 组合根把同一条流递给它（迟绑定 setter，构造那一行仍被 F4 逐字钉着）');
ok(!/setInterval\(/.test(settingsCode) && !/setTimeout\([^)]*loadSchedule/.test(settingsCode),
  'L4d 仍然零计时器：推送只是多了一个刷新时刻，不是轮询');

console.log(`\nSTEWARD SETTINGS STATIC E2E: ${fail ? `FAIL (${fail})` : 'ALL PASS'}`);
process.exitCode = fail ? 1 : 0;
})().catch(error => { console.error(error && error.stack || error); process.exitCode = 1; });
