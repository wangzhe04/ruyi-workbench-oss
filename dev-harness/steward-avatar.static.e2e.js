#!/usr/bin/env node
'use strict';

// 第117波 117b 静态契约(27 号文 §5 117b 行/§8.3「avatar 状态与动效规格」)：管家的七态各有一幅图
// （一头卷发、两只眼睛、旁边的记号）、reduced-motion 降级、DOM 结构（button/svg/hair/eyes/aria-live）、
// 零 canvas/WebGL/第三方动画库、零 innerHTML、零硬编码色、定时器只在 isStewardMode() 门控内、
// i18n 七键中英对称、新样式层的三处登记（styles.css @import / read-frontend-css 清单 / overlay 清单）。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'ruyi-workbench', 'app', 'public');
const read = relative => fs.readFileSync(path.join(PUBLIC, ...relative.split('/')), 'utf8');
const html = read('index.html');
const stewardShell = read('js/steward-shell.js');
const stewardPresenceSrc = read('js/steward-presence.js');
const css = read('css/views/steward-avatar.css');
const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, '');
const avatarSrc = read('js/steward-avatar.js');
const styles = read('styles.css');
const zh = JSON.parse(read('locales/zh-CN.json'));
const en = JSON.parse(read('locales/en-US.json'));
const stewardBoard = read('js/steward-board.js');
// 架构还债批 3·D:载荷登记断言读打包器运行时遍历的那份数组(build-overlay.js 被 require 时零副作用),
// 不再在打包器源码里找 'app/…' 字面量(表改成派生或换引号就静默失明)。
const overlayPayload = new Set(require(path.join(ROOT, 'ruyi-workbench', 'tools', 'build-overlay.js')).PAYLOAD_FILES);
const readFrontendCss = fs.readFileSync(path.join(__dirname, 'read-frontend-css.js'), 'utf8');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

(async () => {

// ─── A 常量表：七态是唯一真源 ─────────────────────────────────────────────────────
const mod = await import(`data:text/javascript;base64,${Buffer.from(stewardPresenceSrc).toString('base64')}`);
const { STEWARD_PRESENCE_STATES } = mod;
ok(Array.isArray(STEWARD_PRESENCE_STATES) && STEWARD_PRESENCE_STATES.length === 7
  && Object.isFrozen(STEWARD_PRESENCE_STATES),
  'A1 STEWARD_PRESENCE_STATES 是冻结的七态');

// ─── B 七态各有一幅图，图与态一一对应 ────────────────────────────────────────────
const { STEWARD_FIGURE } = await import(`data:text/javascript;base64,${Buffer.from(read('js/steward-figure.js')).toString('base64')}`);
const SIZES = Object.keys(STEWARD_FIGURE);
ok(JSON.stringify(SIZES) === '["L","M","S"]', 'B0 三个大小各有自己的图（40px 以上、24～39px、更小）');
for (const size of SIZES) {
  const drawn = Object.keys(STEWARD_FIGURE[size]).filter(key => key !== 'viewBox');
  ok(JSON.stringify([...drawn].sort()) === JSON.stringify([...STEWARD_PRESENCE_STATES].sort()),
    `B1 ${size}：七态每态恰有一幅图，也没有程序不知道的态（实测 ${drawn.join(',')}）`);
  ok(new Set(drawn.map(state => JSON.stringify(STEWARD_FIGURE[size][state]))).size === 7, `B2 ${size}：七幅图各不相同（不靠颜色也分得开）`);
  ok(drawn.every(state => STEWARD_FIGURE[size][state].hair && STEWARD_FIGURE[size][state].eyes.length === 2), `B3 ${size}：每一幅都是一头头发、两只眼睛`);
  // 金色只有一个意思：它在等你。
  ok(drawn.filter(state => STEWARD_FIGURE[size][state].tone === 'gold').join() === 'waiting_you', `B3b ${size}：金色只出现在 waiting_you`);
}
const cssStates = [...new Set([...cssCode.matchAll(/\[data-state="([a-z_]+)"\]/g)].map(m => m[1]))];
ok(cssStates.every(state => STEWARD_PRESENCE_STATES.includes(state)),
  `B3c CSS 里没有枚举之外的 data-state(多出: ${cssStates.filter(s => !STEWARD_PRESENCE_STATES.includes(s)).join(',') || '无'})`);
ok(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*animation: none !important;[\s\S]*transition: none !important;/.test(css),
  'B4 reduced-motion 分支存在且关闭 animation/transition');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'B5 avatar CSS 全部使用主题/语义 token，无硬编码色值');
ok(!/canvas|WebGL|webgl/.test(css) && !/canvas|WebGL|webgl/.test(html.slice(html.indexOf('id="stewardShell"'), html.indexOf('</section>', html.indexOf('id="stewardShell"')))),
  'B6 零 canvas/WebGL(CSS 与管家壳 DOM 均无)');

// ─── C DOM 结构：button/svg/ring/body/eyes/aria-live ─────────────────────────────
const headerStart = html.indexOf('id="stewardHeader"');
const headerEnd = html.indexOf('</header>', headerStart);
const header = html.slice(headerStart, headerEnd);
ok(/<button type="button" id="stewardAvatar" class="steward-avatar" data-state="idle"/.test(header),
  'C1 #stewardAvatar 是可聚焦的 <button>，初始 data-state="idle"');
const stillFigures = [...header.matchAll(/<svg class="sa-svg" data-size="([LM])"[^>]* aria-hidden="true">([\s\S]*?)<\/svg>/g)];
ok(stillFigures.map(m => m[1]).join() === 'L,M', 'C2 脚本还没跑时就有人：大小两份 SVG，装饰性(aria-hidden)');
ok(stillFigures.every(([, size, body]) => body.includes(`<path class="sa-hair" d="${STEWARD_FIGURE[size].idle.hair}"/>`)
  && STEWARD_FIGURE[size].idle.eyes.every(d => body.includes(`<path class="sa-eye" d="${d}"/>`))),
  'C3 静态那两份就是 steward-figure.js 里 idle 的图（同一个人，不是第二份手抄）');
ok(!/<circle|<ellipse|<rect/.test(header.slice(0, header.indexOf('steward-header-text'))) && !/border-radius: 50%|stroke/.test(cssCode),
  'C4 它是一个人形：没有环、没有圆底、没有描边');
ok(/\.steward-avslot \.steward-avatar \.sa-svg \+ \.sa-svg \{ display: block; \}/.test(cssCode), 'C5 话旁边（36px）用小一号的那份图，不把大图缩小');
ok(/id="stewardPresenceText" class="steward-presence-text" aria-live="polite"/.test(header),
  'C6 #stewardPresenceText 是 aria-live="polite" 的状态文字（avatar 不可用时的文字等价）');
ok(/data-i18n-attr="aria-label:stewardShell\.avatarLabel"/.test(header), 'C7 avatar 的 aria-label 走 i18n');

// ─── D 零 innerHTML、模块内零第三方 import ────────────────────────────────────────
ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(stewardShell + avatarSrc),
  'D1 steward-shell.js 与 steward-avatar.js 零 innerHTML/insertAdjacentHTML/document.write');
// 117c／117d 重钉（语义不变，只是本域内又多了一个子模块）：steward-shell.js 组装 117c 的对话区与
// 输入区、117d 的线程抽屉、117e 的设置页，import 由 1 条 → 3 条 → 4 条 → 5 条。断言仍是「只从【本域内】的相对路径取值、
// 零第三方库、零裸包名」—— 每条 import 的来源必须逐字落在这份白名单里
// （来源：117c／117d 交付，27 号文 §5 117c／117d 行）。
const importLines = [...stewardShell.matchAll(/^import .*$/gm)].map(match => match[0]);
ok(JSON.stringify(importLines) === JSON.stringify([
  "import { derivePresence, presenceLabelKey } from './steward-presence.js';",
  // 3.4 新标与新管家：换状态就换图，图与 thread-head.js 用同一个 showStewardFigure。形态不变：本域内相对路径、零第三方库、零裸包名。
  "import { greetStewardState, nodStewardFigure, showStewardFigure } from './steward-avatar.js';",
  "import { createStewardConversation } from './steward-conversation.js';",
  "import { createStewardComposer } from './steward-composer.js';",
  "import { createStewardDrawer, STEWARD_NEW_THREAD_EVENT } from './steward-drawer.js';",
  // 117e：设置页「管家」页签 + 头部盾牌与常驻停机键。白名单加第五条（只加，形态不变：仍是
  // 本域内的相对路径、零第三方库、零裸包名）。
  "import { createStewardSettingsDomain } from './steward-settings.js';",
  // 117g／117h（重钉来源：本波交付，27 号文 §5 117g／117h 行）：白名单加第六、七条 —— 一行状态与
  // 看板与「现在这一件」、2.0 视窗与返回带。形态仍然不变：本域内相对路径、零第三方库、零裸包名。
  // 2026-09-24 重钉（用户：「打开线程……默认直接打开工作台里的对应线程」的回程）：这一条多带一个名字
  // STEWARD_FOCUS_THREAD_EVENT —— 工作台线程头「回到管家」派的焦点事件名从【同一条】import 取
  // （事件名的登记只有 steward-board.js 那一份；本仓已登记过「同模块两条 import 行绕开锁」是债，
  // 所以不另起第二条）。形态仍然不变：本域内相对路径、零第三方库、零裸包名。
  "import { createStewardBoard, STEWARD_FOCUS_THREAD_EVENT } from './steward-board.js';   // 2026-09-24：线程头「回到管家」派的焦点事件名从同一条 import 取（同一份登记，不另起第二条 import 行）",
  // 121-K5（34 号文 §2.5／§3）：「2.0 视窗与返回带」那一片（steward-classic-window.js）退役，
  // 位置由工作台线程头接手（一套 chip ＋「任务 › 线程」＋ 管家条）。形态仍然不变：本域内相对
  // 路径、零第三方库、零裸包名。
  "import { createThreadHead } from './thread-head.js';",
  // 121-K6a（34 号文 §4.3）：安静卡——工作台里管家的唯一打扰形态。形态仍然不变：本域内相对路径、
  // 零第三方库、零裸包名。
  "import { createQuietCard } from './quiet-card.js';",
  "import { createStewardDecisions } from './steward-decisions.js';",
  // 3.3: "Earlier conversations" next to "New conversation" (a list to read; the module holds no state of the shell).
  "import { agreementsPage, openAgreements } from './steward-agreements.js';",
  // 4.0 新外观：管家的定时、约定、流水、记忆住进对话旁边那一栏（js/look-steward.js），设置里的那几节借过去、关掉时还回来；
  // 从那一栏里点一条线程走管家视角自己的事件。形态不变：本域内相对路径、零第三方库、零裸包名。
  "import { STEWARD_OPEN_THREAD_EVENT } from './steward-conversation.js';",
  "import { bindStewardPages, openStewardPage, renewStewardPage, shutStewardPage } from './look-steward.js';   // the new look: his pages stand in the column beside the talk",
  // 4.0: in the new look the thread beside the steward is the workbench itself; both are leaves of this domain.
  "import { createThreadBeside } from './thread-beside.js';   // the new look: the thread beside him is the workbench itself",
  "import { threadBeside } from './beside.js';",
  "import { bindOldTalks } from './steward-old-talks.js';",
  // 3.4 (170-4): the line that says the model of the steward does not answer. Same form: a relative path of this area, no library.
  "import { showStewardRetry } from './steward-retry-line.js';",
  // 3.4 (170-9): the line at the head that says what the steward itself has cost today. Same form.
  "import { showStewardSpent } from './steward-away.js';",
  // 3.5: the steward's own part of "stop all" and "wake" in the new look; same form.
  "import { createStewardRest } from './steward-rest.js';",
  // 4.0: the model he answers with, under his box in the new look. Same form.
  "import { bindStewardModel } from './look-steward-model.js';",
  // 123-M2（37 号文 §3.5）：安静卡的「稍后」改成真 snooze 之后，建不成那条 reminder 要 toast
  // 一句（成功才收卡）。toast 住 util.js（零 import 的叶子）。形态仍然不变：本域内相对路径、
  // 零第三方库、零裸包名。
  // 2026-12 走查 P0 重钉：同一条 util.js import 多带一个名字 CONFIG_CHANGED_EVENT —— 配置换新的那一个事件（向导一步一存、
  // 设置页保存、状态重拉都派它），壳层听它重判「先接一个模型」那道闸。仍是【同一条】import（不另起第二条）；
  // 形态不变：本域内相对路径、零第三方库、零裸包名。
  "import { toast, CONFIG_CHANGED_EVENT } from './util.js';   // 123-M2：安静卡「稍后」建不成那条 reminder 时的一句提示；走查 P0：配置换新的那一个事件名",
  // 117j UX-F3（重钉来源：本波交付，27 号文 §11.7 走查 P2）：白名单加第八条 —— Esc 逐层的那个栈。
  // 它住 steward-chips.js（零 import 的叶子），壳层 import 它是为了出【那一处】 document keydown。
  // 形态仍然不变：本域内相对路径、零第三方库、零裸包名。
  // 33 号文 §4 再重钉（本波交付）：白名单第八条这次多带了三个名字 —— 管家三处轮询（壳层／看板／
  // 抽屉）那一组逐字相同的常量（下限／默认／容差）收进了 steward-chips.js 叶子，壳层从【同一条】
  // import 取，不另起第二条（本仓已登记过「同模块两条 import 行绕开锁」是债）。形态仍然不变：
  // 本域内相对路径、零第三方库、零裸包名。反向验证过：往 steward-shell.js 里加一条
  // `import x from 'lodash';` 立刻真红，删掉即绿。
  // 121-K2b（34 号文 §6.2）重钉：白名单第八条又多带一个名字 STEWARD_POLL_MS_CONNECTED —— 事件流连着时
  // 四处兜底轮询的节拍（30 s）也收进了 steward-chips.js 那一份，壳层从【同一条】import 取。形态仍然不变：
  // 本域内相对路径、零第三方库、零裸包名（反向验证过：往 steward-shell.js 里加一条 `import x from 'lodash';` 立刻真红）。
  // 轮询生命周期收编（前端架构债第一批）重钉：白名单第八条再多带一个名字 createPollLifecycle —— 三处手写的
  // pollTimer ＋ start/stop/syncPolling 收进 steward-chips.js 那一份，壳层仍从【同一条】import 取。形态不变。
  "import { stewardEscapeStack, byId, STEWARD_POLL_MS_MIN, STEWARD_POLL_MS_DEFAULT, STEWARD_POLL_MS_CONNECTED, STEWARD_POLL_DUE_SLACK_MS as POLL_DUE_SLACK_MS, createPollLifecycle } from './steward-chips.js';   // 117j UX-F3：Esc 逐层的唯一监听点；33 号文 §4：轮询常量（下限/默认/容差）也只有那一份；121-K2b：事件流连着时的兜底节拍同源；轮询生命周期（启停／门控）同一份",
  // 33 号文 §4 重钉（117 波交付）：白名单加第九条 —— 视角模式本机偏好的那一枚键。原来
  // steward-shell.js 自带一份 byId 与两个 'wcw.shellMode' 字面量，与那份定义逐字重复；现在两样都
  // 只留一份定义（byId 归上一条 steward-chips.js）。
  // 121-K1（34 号文 §8.2）重钉：那份定义随交办台退役从 preview-shell.js 搬进叶子 js/shell-mode.js
  // ——【取法一个字未变】，只换来源，而且新来源是一片零 import 的叶子，连「跨壳反向 import」这笔
  // 债都一并还了（shell-mode.js 不 import 任何 steward-* 模块，故不构成循环）。
  // 形态仍然不变：相对路径、零第三方库、零裸包名。
  "import { SHELL_MODE_STORAGE_KEY } from './shell-mode.js';",
  // 151 阶段 1E：管家输入框的 disabled 与工作数据维护闸门共管。来源是零 import 的纯叶子（不 import 任何 steward-* 模块，
  // 不构成循环）；形态仍是本域内相对路径、零第三方库、零裸包名。
  "import { setComposerDisabled } from './work-data-maintenance-gate.js';   // 151 阶段 1E：管家输入框的 disabled 与维护闸门共管",
]), `D2 steward-shell.js 的 import 只有本域内相对路径、零第三方库、零裸包名：实测 ${JSON.stringify(importLines)}`);
ok(stewardShell.includes("import { derivePresence, presenceLabelKey } from './steward-presence.js';"),
  'D3 derivePresence/presenceLabelKey 来自 steward-presence.js（渲染只是纯函数结果的落地）');

// ─── E 一次性动效类：进入态才补，且各只出现在对应状态里 ───────────────────────────
ok(/\.steward-avatar\[data-state="waiting_you"\]\.pulse \.sa-sign \{ animation: sa-pulse/.test(cssCode),
  'E1 waiting_you 的一次性提示(.pulse)只在该态生效，跳的是那点金');
ok(/\.steward-avatar\[data-state="error"\]\.shake \.sa-figure \{ animation: sa-shake/.test(cssCode),
  'E2 error 的一次性摇头(.shake)只在该态生效');
ok(/if \(entering\) greetStewardState\(avatar, next\);/.test(stewardShell)
  && /if \(state === 'waiting_you'\) playOnce\(host, 'pulse'\);\s*else if \(state === 'error'\) playOnce\(host, 'shake'\);/.test(avatarSrc)
  && /const entering = next !== presenceState;/.test(stewardShell),
  'E3 renderPresence 只在真正切换到该态(entering)时才补一次性类，同态内重复渲染不重放动效');

// 117l-B2 ①（用户第五轮走查 1「线程返回信息给管家时，最好给 avatar 一个小动效」）：
// 第三个一次性类 .is-nudged。它【不是】第八个状态（B1/B2 的七态枚举一个字没动，见上面）——
// 线程回报时 data-state 多半仍是 idle，所以只能是类，不能是态。
ok(/\.steward-avatar\.is-nudged \{ animation: sa-nod \.6s var\(--ease-out\) 1; \}/.test(cssCode)
  && /@keyframes sa-nod \{/.test(cssCode) && !/is-nudged::after/.test(cssCode),
  'E4 nudge 是人点一下头（600ms 一次），没有光环、没有多出来的节点');
// 减少动态效果时什么都不动，但摘类靠的是 animationend —— 所以换成一段什么都不改变的动画，事件才回得来。
const reducedBlock = cssCode.slice(cssCode.indexOf('@media (prefers-reduced-motion: reduce)'));
ok(/\.steward-avatar\.is-nudged \{ animation: sa-still \.01s linear 1 !important; \}/.test(reducedBlock)
  && /@keyframes sa-still \{ from, to \{ opacity: 1; \} \}/.test(cssCode),
  'E5 reduced-motion 下 .is-nudged 仍有一段（什么都不改变的）动画，animationend 才回得来');
ok(['sa-figure', 'sa-look', 'sa-eye', 'sa-sign'].every(part => reducedBlock.includes(`.steward-avatar .${part}`)),
  'E6 reduced-motion 下会动的四个部件都不动');
// 动作少而短：一次性的不超过 600ms；会重复的那几条，动的那一段也不超过 600ms，两轮之间没有动画在跑（4.0：写成 infinite 时，空闲的页面每一帧都重算样式）。
const rounds = [...cssCode.matchAll(/(sa-[a-z-]+) ([\d.]+)s ease-in-out(?: ([\d.]+)s)? 1 forwards; --sa-every: (\d+);/g)].map(m => ({ name: m[1], moving: Number(m[2]), wait: Number(m[3] || 0), every: Number(m[4]) }));
const single = [...cssCode.matchAll(/(sa-[a-z-]+) ([\d.]+)s (?:var\(--ease-out\)|linear) 1\b/g)].map(m => ({ name: m[1], moving: Number(m[2]) }));
ok(new Set(single.map(r => r.name)).size === 5 && single.every(r => r.moving <= 0.6), `E6a 一次性动作不超过 600ms（实测 ${single.map(r => `${r.name} ${r.moving * 1000}ms`).join('、')}）`);
ok(['idle', 'listening', 'thinking', 'working', 'waiting_you'].every(state => new RegExp(`\\.steward-avatar\\[data-state="${state}"\\] \\.sa-[a-z]+ \\{ animation: `).test(cssCode))
  && /\.steward-avatar\[data-state="sleeping"\] \.sa-eye \{ fill: var\(--muted\);/.test(cssCode), 'E6c 在动的五态各有自己的动作，休息是灰的');
ok(rounds.length >= 7 && rounds.every(r => r.moving <= 0.6 && r.every >= 4800) && !/\binfinite\b/.test(cssCode), `E6b 会重复的动作每次不超过 600ms，两轮之间至少隔 4.8 秒，没有一条是 infinite（实测 ${rounds.map(r => `${r.name} ${Math.round(r.moving * 1000)}ms/${r.every / 1000}s`).join('、')}）`);
// 一个动作要么在脚本的 ONCE 里（播完摘类），要么在它那一态、那个部件上写了 --sa-every 和 forwards。两样都没有的只动一次就再也不动，没人会知道。
const once = new Set([...avatarSrc.slice(avatarSrc.indexOf('const ONCE ='), avatarSrc.indexOf('});', avatarSrc.indexOf('const ONCE ='))).matchAll(/'(sa-[a-z-]+)':/g)].map(m => m[1]));
const motionless = css => {
  const moving = [...css.slice(0, css.indexOf('@media (prefers-reduced-motion')).matchAll(/([^{}]+)\{([^{}]*\banimation(?:-name)?:[^{}]*)\}/g)].map(m => ({ selector: m[1].trim(), body: m[2] }));
  const place = selector => `${(selector.match(/\[data-state="([a-z_]+)"\]/) || [])[1]} ${(selector.match(/\.(sa-[a-z]+)$/) || [])[1]}`, timed = new Set(moving.filter(rule => /--sa-every: \d+/.test(rule.body)).map(rule => place(rule.selector)));
  return moving.flatMap(rule => rule.body.match(/\banimation(?:-name)?:([^;]*)/)[1].split(/,(?![^(]*\))/).map(one => one.trim())
    .filter(one => !once.has(one.split(' ')[0]) && !(timed.has(place(rule.selector)) && / forwards$/.test(one))).map(one => `${rule.selector}: ${one}`));
};
const silent = ['.steward-avatar[data-state="error"] .sa-eye { animation: sa-blink .384s ease-in-out 4s 1 forwards; }', '.steward-avatar[data-state="idle"] .sa-look { animation: sa-look .6s ease-in-out 1 forwards; }', '.steward-avatar[data-state="idle"] .sa-eye { animation: sa-blink .384s ease-in-out 4.608s 1; }'];
ok(once.size === 5 && !motionless(cssCode).length && silent.every(rule => motionless(rule + '\n' + cssCode).length === 1), `E6d 每个动作都有人管它的下一次（${motionless(cssCode).join(' ;; ') || '没有漏的'}；故意漏写的 ${silent.length} 条都认得出来）`);
// 触发点唯一性：nudge 只在壳层轮询判定 trigger==='inbox' 的那一分支里发一次。
ok(/!firstSeen && lastReply\.trigger === 'inbox'\) \{ nudgeAvatar\(\);/.test(stewardShell)
  && (stewardShell.match(/nudgeAvatar\(\)/g) || []).length === 2,
  'E7 nudgeAvatar 只有「定义 1 ＋ 调用 1」两处，调用点就在 trigger===\'inbox\' 那一分支');
// 摘类的判据真的跑一遍：点头不被别的动作的结束事件（冒泡上来的）截断，播完恰好摘掉自己。
const figureUrl = `data:text/javascript;base64,${Buffer.from(read('js/steward-figure.js')).toString('base64')}`;
const avatarMod = await import(`data:text/javascript;base64,${Buffer.from(avatarSrc.replace("'./steward-figure.js'", JSON.stringify(figureUrl))).toString('base64')}`);
{
  const classes = new Set(), ends = [];
  const host = { offsetWidth: 0, classList: { add: (...n) => n.forEach(x => classes.add(x)), remove: (...n) => n.forEach(x => classes.delete(x)) }, addEventListener: (type, run) => { if (type === 'animationend') ends.push(run); } };
  const end = animationName => ends.forEach(run => run({ animationName }));
  avatarMod.greetStewardState(host, 'waiting_you'); avatarMod.nodStewardFigure(host); avatarMod.nodStewardFigure(host);
  end('sa-arrive'); end('sa-blink'); end('sa-pulse');
  const kept = classes.has('is-nudged') && !classes.has('pulse');
  end('sa-nod');
  ok(kept && classes.size === 0 && ends.length === 1 && (stewardShell.match(/setTimeout\(/g) || []).length === 0,
    'E8 nudge 零计时器：每个一次性的类只由自己那段动画的结束来摘，监听只装一次（steward-shell.js 仍然零 setTimeout）');
}
// 重复的排法真的跑一遍：下一轮从这一轮开始的时刻往后整数轮；开始和结束一起报到（页面藏着、卡住）也接着排，不多跳一轮；一次性的、没写 --sa-every 的、已经换掉的图都不管。
{
  const starts = [], host = { offsetWidth: 0, dataset: {}, classList: { add() {}, remove() {} }, replaceChildren() {}, addEventListener: (type, run) => { if (type === 'animationstart') starts.push(run); } };
  const had = { doc: globalThis.document, style: globalThis.getComputedStyle }, part = () => ({ setAttribute() {}, append() {} }), timeline = { currentTime: 0 };
  globalThis.document = { createElementNS: part, timeline }; globalThis.getComputedStyle = target => ({ getPropertyValue: () => target.every });
  // 一段在 1000 开始、先等 4608、动 384 的动画；end() 是它播完、浏览器来报的那一下。
  const animation = name => { const it = { animationName: name, ends: [], plays: 0, startTime: 1000, playState: 'running', effect: { getComputedTiming: () => ({ delay: 4608, endTime: 4992 }) }, addEventListener: (type, run) => it.ends.push(run), play: () => { it.plays += 1; it.playState = 'running'; it.startTime = null; }, end: () => it.ends.forEach(run => run()) }; return it; };
  const seat = one => ({ every: ' 9600', isConnected: true, getAnimations: () => [one] }), begin = (target, animationName) => starts[0]({ target, animationName });
  try {
    avatarMod.showStewardFigure(host, 'idle'); avatarMod.showStewardFigure(host, 'thinking');
    const blink = animation('sa-blink'), eye = seat(blink), once = animation('sa-arrive'), plain = animation('sa-read');
    for (let i = 0; i < 2; i++) begin(eye, 'sa-blink');
    begin(seat(once), 'sa-arrive'); begin({ ...seat(plain), every: '' }, 'sa-read');
    timeline.currentTime = 6000; blink.playState = 'finished'; blink.end();
    const again = blink.plays === 1 && blink.startTime === 1000 + 9600; eye.isConnected = false; blink.playState = 'finished'; blink.end();
    ok(starts.length === 1 && blink.ends.length === 1 && again && blink.plays === 1 && !once.ends.length && !plain.ends.length, 'E8a 播完的眨眼隔够一整轮才再来一次，监听各装一次，图换掉以后不再排');
    // 页面藏了 50 秒才回来：开始和结束一起到，报开始时它已经播完了；那段动画自己的 finish 随后还会来一次。
    const late = [animation('sa-look'), animation('sa-slow-blink')]; late[1].startTime += 4800; timeline.currentTime = 51000;
    for (const one of late) { one.playState = 'finished'; begin(seat(one), one.animationName); one.end(); }
    ok(late.every(one => one.plays === 1 && one.startTime + 4608 >= 51000 && one.startTime + 4608 < 51000 + 9600) && Math.abs(late[1].startTime - late[0].startTime) === 4800, `E8b 没被画出来的一段也接着排：赶上最近的那一轮，几个动作之间还差原来那么多（${late.map(one => one.startTime)}）`);
  } finally { globalThis.document = had.doc; globalThis.getComputedStyle = had.style; }
}
ok(!/nudge/.test(stewardPresenceSrc),
  'E9 nudge 一个字都没进 steward-presence.js —— 那是零 DOM 的纯投影，不该长出「播过没有」这种记忆');

// ─── F 定时器只在 isStewardMode() 门控内(重钉锚点，与 steward-shell.static.e2e.js C2/C3 呼应) ───
const setIntervalSites = (stewardShell.match(/setInterval\(/g) || []).length;
const clearIntervalSites = (stewardShell.match(/clearInterval\(/g) || []).length;
ok(setIntervalSites === 1 && clearIntervalSites === 1,
  'F1 全文件恰好一处 setInterval、一处 clearInterval');
// 轮询生命周期收编（前端架构债第一批）重钉 F2／F3／F4：pollTimer ＋ startPolling／stopPolling 收进
// steward-chips.js 的 createPollLifecycle（壳层／看板／抽屉同一份）。钉的事不变：setInterval 住在起表
// 那一处且起表前先拉一次；clearInterval 住在停表那一处、停表把句柄归零（每次 start 都有对应的 stop
// 可清）；唯一入口 syncPolling 的门控第一件事是 isStewardMode()。
const chipsSrcF = read('js/steward-chips.js');
ok(/const polling = createPollLifecycle\(\{\s*shouldRun: [^\n]*,\s*onStart: pollStewardState,\s*arm: \(\) => setInterval\(/.test(stewardShell)
  && /function start\(\) \{\s*if \(timer\) return;\s*if \(onStart\) onStart\(\);\s*timer = arm\(\);\s*\}/.test(chipsSrcF),
  'F2 setInterval 住在起表那一处（createPollLifecycle 的 arm；工厂 start() 幂等、先 onStart 再 arm）');
ok(/disarm: timer => clearInterval\(timer\),/.test(stewardShell)
  && /function stop\(\) \{\s*if \(!timer\) return;\s*disarm\(timer\);\s*timer = 0;\s*\}/.test(chipsSrcF),
  'F3 clearInterval 住在停表那一处（disarm；工厂 stop() 幂等且归零，每次 start 都有对应的 stop 可清）');
ok(/function syncPolling\(\) \{\s*polling\.sync\(\);\s*\}/.test(stewardShell)
  && /shouldRun: \(\) => isStewardMode\(\)/.test(stewardShell)
  && /function sync\(\) \{\s*if \(shouldRun\(\)\) start\(\);\s*else stop\(\);\s*\}/.test(chipsSrcF),
  'F4 唯一入口 syncPolling 第一件事就是 isStewardMode() 判定（门控 shouldRun 打头即 isStewardMode()）');
ok(/new MutationObserver\(syncPolling\)/.test(stewardShell)
  && /addEventListener\('visibilitychange', syncPolling\)/.test(stewardShell),
  'F5 syncPolling 由 data-shell-mode 属性变化(MutationObserver)与页面可见性(visibilitychange)两路触发');

// ─── G i18n：presence 七键中英对称，且不提前暴露内部代号 ──────────────────────────
const presenceKeysZh = STEWARD_PRESENCE_STATES.map(state => `stewardShell.presence.${state}`);
ok(presenceKeysZh.every(key => typeof zh[key] === 'string' && zh[key].length > 0),
  'G1 zh-CN 七个 stewardShell.presence.* 键齐备且非空');
ok(presenceKeysZh.every(key => typeof en[key] === 'string' && en[key].length > 0),
  'G2 en-US 七个 stewardShell.presence.* 键齐备且非空');
ok(presenceKeysZh.every(key => !/Pretender|3\.0/.test(String(zh[key])) && !/Pretender|3\.0/.test(String(en[key]))),
  'G3 presence 文案不提前暴露内部代号与保留大版本号');
ok(typeof zh['stewardShell.avatarLabel'] === 'string' && typeof en['stewardShell.avatarLabel'] === 'string',
  'G4 avatarLabel 键中英齐备');

// ─── H 新样式层三处登记：styles.css @import / read-frontend-css 清单 / overlay 清单 ────
ok(styles.includes('@import url("/css/views/steward-avatar.css");')
  && html.includes('<link rel="stylesheet" href="/css/views/steward-avatar.css" />'),
  'H1 styles.css @import 与 index.html 直链同步收录 steward-avatar.css');
ok(readFrontendCss.includes("'css/views/steward-avatar.css',"),
  'H2 read-frontend-css.js 的 CSS_PAYLOAD_GROUPS 收录 steward-avatar.css');
ok(overlayPayload.has('app/public/css/views/steward-avatar.css') && overlayPayload.has('app/public/js/steward-presence.js'),
  'H3 离线包清单收录 steward-avatar.css 与 steward-presence.js');
ok(['steward-avatar.js', 'steward-figure.js', 'brand-mark.js'].every(name => overlayPayload.has(`app/public/js/${name}`)),
  'H4 离线包清单收录 steward-avatar.js、steward-figure.js 与 brand-mark.js');

// ─── I 117m-A3：线程级「等你」真的进头像（needsYouCount 修前是个死字段）──────
// derivePresence 早就把 needsYouCount>0 判成 waiting_you，但全仓没有一处【写】它 —— 于是用户那 14 条
// permission 挂在线程上时，头像照旧一副没事人的样子（用户第六轮走查⑤⑥ 的另一半）。
// 这三条钉住「有一个写口、且它读的是看板已经算好的那一份」，不许再退回死字段。
ok(stewardBoard.includes('needsYouCount: () => needsYouIds.length,'),
  'I1 看板开放只读句柄 needsYouCount()，值就是状态行算出的那份名单长度（不新开计数源）');
ok(stewardShell.includes('needsYouCount: boardNeedsYouCount(),') && stewardShell.includes('function boardNeedsYouCount()'),
  'I2 壳层把它喂进 setPresenceInputs（needsYouCount 有且只有这一个写口）');
ok((stewardShell.match(/needsYouCount/g) || []).length === 3,
  'I3 壳层里 needsYouCount 恰好三处：声明、取值函数、喂给 presence（没有第二条拉取路径）');

console.log(`\nSTEWARD AVATAR STATIC E2E: ${fail ? `FAIL (${fail})` : 'ALL PASS'}`);
process.exitCode = fail ? 1 : 0;
})().catch(error => { console.error(error && error.stack || error); process.exitCode = 1; });
