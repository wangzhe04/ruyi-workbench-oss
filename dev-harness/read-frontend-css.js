'use strict';

const fs = require('fs');
const path = require('path');

const PUBLIC = path.resolve(__dirname, '..', 'ruyi-workbench', 'app', 'public');
const CHAT_CSS_ROUTES = Object.freeze([
  'css/views/chat-shell.css',
  'css/components/chat-primitives.css',
  'css/views/chat-narrative.css',
  'css/states/chat-live.css',
  'css/components/chat-composer.css',
]);
const CSS_PAYLOAD_GROUPS = Object.freeze([
  'css/tokens.css',
  'css/themes/color-schemes.css',
  'css/base.css',
  'css/layout.css',
  CHAT_CSS_ROUTES,
  'css/components/tool-pane.css',
  'css/themes/ui-modes.css',
  'css/views/workspace.css',
  'css/views/usage.css',
  'css/views/workbench.css',
  // 118a: onboarding wizard layer (own component sheet, appended last so it can lean on every token above).
  'css/components/onboarding.css',
  // 117a: steward shell layer (third shell mode; own sheet, appended last for the same reason).
  'css/views/steward-shell.css',
  // 117b: steward avatar layer (the seven-state 2D avatar; its own sheet since the rule count exceeds
  // what fits comfortably in steward-shell.css). Appended last for the same reason.
  'css/views/steward-avatar.css',
  // 117c: steward conversation + composer layer (bubbles, the one-row action buttons, the ※ popover,
  // the "···" placeholder, the hand-off target chip and its listbox). Appended last for the same reason.
  'css/views/steward-conversation.css',
  // 117d: steward thread-drawer layer (the right-hand 390px drawer, the quick-switch chips shared with
  // 117g/117h, the block stack from the item row down to the direct composer). Appended last for the
  // same reason: it leans on every token above and owns no classic selector.
  'css/views/steward-drawer.css',
  // 117e: steward settings layer (the settings modal's 管家 tab — six groups, memory panel, action-log
  // table — plus the shell header's shield and always-on stop button). Appended last for the same reason.
  'css/views/steward-settings.css',
  // 123-S1: settings modal redesign layer (left grouped nav + right content panel, wider dialog,
  // save-hint footer, ≤640px horizontal-nav collapse). Override-only: it owns the new
  // .settings-main/.settings-nav-label selectors and higher-specificity #settingsTabs overrides;
  // no existing layer's rules were touched. Appended right after the layer it visually extends.
  'css/views/settings.css',
  // 117g/117h: steward board layer (the one-line status, the drop-down board with its per-mission groups,
  // the docked "current one" rail, and the 2.0-window return band that lives in the classic pane).
  // Appended last for the same reason.
  'css/views/steward-board.css',
  // 121-K6a: quiet-card layer (the "one quiet card at a time" toast §4.3 relies on for the workbench
  // lens — its own sheet since it's the one place besides floating popovers allowed to use --glass-*
  // per §7.1's closing line). Appended last for the same reason.
  'css/views/quiet-card.css',
  // 135: prompt-dock layer (the bottom-right 'waiting for you' queue of thread questions and permission
  // requests, plus the queue status line inside those two modals). Appended last for the same reason.
  'css/views/prompt-dock.css',
  // 135c: background-tray layer (the per-thread 'background tasks' chip on the composer's top edge and the
  // rail '⟳N' mark for other threads). Appended last for the same reason.
  'css/views/background-tray.css',
  // W2: migration-center layer (the #migrationCenter block appended to the settings Integrations tab at runtime
  // and the one-time first-run card host #migrationCardHost shared by both lenses; the card itself reuses the
  // .quiet-card classes). Appended last for the same reason.
  'css/views/migration.css',
  'css/views/hyperlink.css',
  'css/views/thread-memory.css',
]);
const CSS_ROUTES = Object.freeze(CSS_PAYLOAD_GROUPS.flatMap(group => Array.isArray(group) ? group : [group]));
// The new look (3.5 面1) stands behind all of them and is NOT part of the payload below: every rule of it is held under :root[data-look="next"] (next-look.static), so the pin
// keeps saying that the sheets of the old page are untouched. When the old look goes (面14) it moves into the groups above.
const LOOK_CSS_ROUTES = Object.freeze(['css/looks/next.css']);
const CSS_COMPAT_ROUTES = Object.freeze(['css/views/chat.css']);
// ── CSS 载荷锁 LEGACY_STYLES_SHA256 ────────────────────────────────────────────────────────────────
// 钉的是 sha256(readLayerPayload()):CSS_PAYLOAD_GROUPS 各层去首行后按组拼接的整份载荷。消费方是
// frontend-domains.static D51 与 live-full-text.static F3 —— 任何一层 CSS 改动都会让它们双红,这是有意的:
// 改样式必须是【有意】的,并在这里留一条说明。
//
// 重钉流程(每次都照做):
//   1. 算法自证(先自证再替换):拦截 fs.readFileSync,让本文件自己的 readLayerPayload() 读改动前的
//      `git show HEAD:<css>`(或把新增的层从 CSS_ROUTES 里临时去掉)重算,结果必须与下面的旧值逐字相同;
//   2. 按工作区重算,把新值写进 LEGACY_STYLES_SHA256;
//   3. 反向验证:随手改坏一条规则,确认 D51 与 F3 当场红,再还原;
//   4. 在下面追加一条:「<波次> 重钉/续钉(前值 <旧值前 8 位>…):改了哪几层、为什么;算法自证:…」,
//      并把最老的一条挪进 read-frontend-css.PIN-HISTORY.md 末尾(这里只留最近三条)。
//   同一波里只让一处改 CSS 的改动自己重钉;几刀都动 CSS 时由主会话在都落地之后统一重钉一次。
// 更早的全部记录(第66波起,七百多行)见同目录 read-frontend-css.PIN-HISTORY.md。最近三条:
// 3.3 旧的加密设置面板没有了（前值 62421d16…）：views/settings.css 去掉只有它用的样式（.work-data-hygiene*、-scope、-retained、-unavailable、-blockers、-path、
// -submit-reason，以及面板里的 form、select 和确认框里的列表）。将该层替回 621c46557 复现前值 62421d16…（算法自证已做）。
// 3.3 去掉机器人（前值 62421d16…）：views/steward-settings.css 删去机器人的卡片与向导；layout.css 在两个视角上方留一行给启动提示条（没有提示时高 0），components/onboarding.css 只改注释。
// 将这三层替回 int/3.3（621c46557）复现前值 62421d16…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 同一刀的复核：components/onboarding.css 给启动提示条的正文封顶 40vh，views/migration.css 让「发现旧版本」那张卡在提示条收起以后才出来。
// 将这两层替回 c9d077d4e 复现前值 4ddee203…（算法自证已做）。
// 3.2.1 并入 3.3（两边的前值 058afc02… 与 95f3cef1…）：上面 3.2.1 提醒的两层与 3.3 的五层没有同一层，合到一起后统一重钉一次。
// 把 3.3 的五层换成 a916c765c 的，复现 058afc02…；把 3.2.1 的两层换成 0d928d68f 的，复现 95f3cef1…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 界面清扫：删掉没有任何节点会用到的 52 条规则、34 个没人读的变量（两套主题各 17 个），一条新规则都没有加。改了 13 层。
// 将这些层替回 claude/w33-live 的样子，复现前值 15c9b00f…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 界面清扫并入（两边的前值 6350b436… 与 e620ef96…）：清扫的 13 层与上面的 7 层里有两层都改过（components/tool-pane.css、views/steward-settings.css），改的不是同一处，合到一起后统一重钉一次。
// 把清扫的 13 层换成 929f1b858 的，复现 6350b436…；把上面的 7 层换成 b5dc1b8f6 的，复现 e620ef96…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 去掉加密与上面两刀并入（两边的前值 84554bef… 与 386b2ef3…）：两边只有 views/settings.css 是面板那一刀改的，合到一起后统一重钉一次。
// 把 views/settings.css 换成 int/3.3（59d9112f3）的，复现 84554bef…（算法自证已做）。
// 3.3 窄左栏：layout.css 在 ≤980 时把展开着的任务的线程点摆出来（小一号、居中）。其余层未动。
// 将该层替回 530acd21a 复现前值 058afc02…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 窄左栏并入（两边的前值 84554bef… 与 b4197e43…）：layout.css 两边都改过，改的不是同一处，合到一起后重钉。
// 把 layout.css 换成 d436f6763 的，复现 84554bef…；把此前改过的 16 层换成 024deaa85 的，复现 b4197e43…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 去掉加密再并入 int/3.3（两边的前值 5d7f125d… 与 f0f2ef67…）：layout.css 来自窄左栏，views/settings.css 来自去掉加密，合到一起后重钉。
// 把 layout.css 换成 d4aa5f7d1 的，复现 5d7f125d…；把 views/settings.css 换成 b9d23495a 的，复现 f0f2ef67…（算法自证已做）。
// 3.3 线程头：views/chat-shell.css 让连接那一句、对话已用、引擎与权限先让位，模型名最后才省略；连得好好的只留一颗点。其余层未动。
// 将该层替回 int/3.3（40aa951b0）复现前值 f0f2ef67…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 会话搜索分两组（前值 5d683b24…）：views/steward-board.css 加 .rail-search-note（组标题下那一句）和 .rail-search-more（「再看几条」），删去 .rail-search-match-semantic / -both。其余层未动。
// 将该层替回 0060e7506 复现前值 5d683b24…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 窄左栏里的搜索（前值 82a002b7…）：layout.css 在 ≤980 时收起两组的说明与「再看几条」，「可能相关」那一组的点画成空心、上面一条细线。其余层未动。
// 将该层替回 3e3219fe1 复现前值 82a002b7…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 页面还没接上线时的点击（前值 a9e14145…）：layout.css 加一条 .early-held（按下去先变淡、光标在等）。其余层未动。
// 将该层替回 int/3.3（d18541db5）复现前值 a9e14145…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 去掉加密第三次并入 int/3.3（两边的前值 985001f1… 与 a9e14145…）：layout.css、views/chat-shell.css、views/steward-board.css 来自 int/3.3，views/settings.css 来自去掉加密，合到一起后重钉。
// 把前三层换成 2c81ace8e 的，复现 985001f1…；把 views/settings.css 换成 d4424c3fc 的，复现 a9e14145…（算法自证已做）。
// 3.3 去掉加密并入（两边的前值 a235a783… 与 a5b5b3fb…）：layout.css 来自 int/3.3，views/settings.css 来自去掉加密，合到一起后重钉。
// 按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做）。
// 3.3 连接器要打开的网页（前值 a9e14145…）：components/tool-pane.css 加 .ask-direct-site（网站单独一行，末尾那一段加重）和 .ask-direct-here（本机程序的网页）。其余层未动。
// 将该层替回 d18541db5 复现前值 a9e14145…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 上面两条合到一起（两边的前值 a235a783… 与 b0f7edff…），改的不是同一层，统一重钉一次。
// 把 tool-pane.css 换成 d18541db5 的复现 a235a783…，把 layout.css 换成 d18541db5 的复现 b0f7edff…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 上面两边并到一起（两边的前值 06a56206… 与 31c101aa…）：只有 components/tool-pane.css 来自连接器那一刀，重钉。按 HEAD 和 MERGE_HEAD 重算，两个前值都复现（算法自证已做）。
// 3.4 做过什么的记录：views/workspace.css 加了上面那段说明与一行一件事的样子（.audit-intro、.audit-older、.act-row）。其余层未动。
// 将该层替回 int/3.3（3e3219fe1）复现前值 82a002b7…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.4 并入做过什么的记录（两边的前值 a9e14145… 与 574a3cdb…）：layout.css 的窄左栏搜索与 views/workspace.css 的记录样式没有同一层，合到一起后统一重钉一次。
// 把 views/workspace.css 换成合并前的 int/3.4，复现 a9e14145…；把 layout.css 换成 3e3219fe1 的，复现 574a3cdb…（算法自证已做）。
// 3.4 并入 int/3.3 的页面启动点击（两边的前值 29b32af7… 与 a235a783…）：layout.css 的 .early-held 与 views/workspace.css 的记录样式没有同一层，合到一起后统一重钉一次。
// 把 layout.css 换成合并前的 int/3.4，复现 29b32af7…；把 views/workspace.css 换成 int/3.3 的，复现 a235a783…（算法自证已做）。
// 3.4 并入去掉加密后的 int/3.3（两边的前值 77b338b4… 与 94cf4fda…）：components/tool-pane.css 与 views/settings.css 来自 int/3.3，views/workspace.css 的记录样式来自 3.4，合到一起后统一重钉一次。
// 把前两层换成合并前的 int/3.4，复现 77b338b4…；把 views/workspace.css 换成 int/3.3 的，复现 94cf4fda…（算法自证已做）。
// 上面两刀并到一起（两边的前值 a5b5b3fb… 与 a235a783…）：layout.css 来自 int/3.3，views/settings.css 来自去掉加密，合到一起后重钉。
// 把 layout.css 换成 6b56a1ff2 的，复现 a5b5b3fb…；把 views/settings.css 换成 81f100638 的，复现 a235a783…（算法自证已做）。
// 3.4 新标与新管家（前值 9a2c0079…）：views/steward-avatar.css 整层重写（一个人形，没有环与底），tokens.css 的 --ruyi-cloud 换成新标的轮廓，
// themes/color-schemes.css 的 --brand-qh、--brand-au 换成标的颜色，components/chat-primitives.css 去掉标下面那块浅底、同一处不叠两枚标，layout.css 只改注释。
// 将这五层替回 int/3.4（d211f493e）复现前值 9a2c0079…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 合并（两边的前值 9a2c0079… 与 3f24d865…）：css/tokens.css  = MERGE_HEAD；css/themes/color-schemes.css  = MERGE_HEAD；css/layout.css  = MERGE_HEAD；css/components/chat-primitives.css  = MERGE_HEAD；css/views/steward-avatar.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 3f24d865… 与 e0c7049b…）：css/tokens.css = HEAD；css/themes/color-schemes.css = HEAD；css/layout.css = HEAD；css/components/chat-primitives.css = HEAD；css/states/chat-live.css  = MERGE_HEAD；css/views/workspace.css = HEAD；css/views/steward-avatar.css = HEAD；css/views/prompt-dock.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.4 作业的结论列表（前值 c4f2302d…）：views/hyperlink.css 加结论几行的样子。其余层未动。
// 将该层替回 90406e8a4 复现前值 c4f2302d…（算法自证已做）。
// 3.5 提问窗口的新控件（前值 b0f7edff…）：components/tool-pane.css 加 .ask-field*、.ask-pick*（可搜索的长列表）和 .ask-switch（开关）。其余层未动。
// 将该层替回 claude/w33-page-3（e71d021a9）复现前值 b0f7edff…（算法自证已做）。
// 合并（两边的前值 616e82cc… 与 a39168b2…）：css/tokens.css = HEAD；css/themes/color-schemes.css = HEAD；css/layout.css = HEAD；css/components/chat-primitives.css = HEAD；css/states/chat-live.css = HEAD；css/components/tool-pane.css  = MERGE_HEAD；css/views/workspace.css = HEAD；css/views/steward-avatar.css = HEAD；css/views/settings.css = HEAD；css/views/prompt-dock.css = HEAD；css/views/hyperlink.css = HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.4 等文件夹时说清谁占着（前值 fe86281c…）：components/chat-composer.css 加等待那一行的样子。其余层未动。
// 将该层替回 109d70672 复现前值 fe86281c…（算法自证已做）。
// 3.4 记忆跟着项目走（前值 4713d9cd…）：components/tool-pane.css 加记忆页顶上那一行（用谁的记忆）的样子。其余层未动；换回合并前的这一层，复现前值（算法自证已做）。
// 3.4 服务怎么连（前值 4713d9cd…）：views/settings.css 加 .prov-real（实际会请求）、.prov-conn-*（密钥放在哪、请求头、网址参数、备用地址，每项一行字）与 .prov-report（给 IT 看的那一段）。其余层未动。
// 将该层替回 b553243c3 复现前值 4713d9cd…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 合并（两边的前值 2d653b1b… 与 d526c1cf…）：css/components/tool-pane.css = HEAD；css/views/settings.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.4 你不在的时候（前值 5ac3c0ef…）：views/steward-shell.css 加「管家今天花了多少」那一行（中栏多一行网格，行号写死）；views/steward-conversation.css 加那一段与「看更早的」的样子。
// 其余层未动；将这两层替回 a14833ffe 复现前值 5ac3c0ef…（css-now.js HEAD 已证）。
// 同一片复核后（前值 580d2f42…）：views/steward-conversation.css 的 .steward-away 去掉多出来的 margin-bottom，「没有新事」那一句下面的按钮回到原处。替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 3.4 开工前可以用自己的副本（前值 5ac3c0ef…）：components/chat-composer.css 给那一行加两条换行规则（#ownCopyLine）。其余层未动。
// 合并（两边的前值 3bc8204f… 与 9a7f5e92…）：css/components/chat-composer.css  = MERGE_HEAD；css/views/steward-shell.css = HEAD；css/views/steward-conversation.css = HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.5 拖进来的文件夹有两个一样的（前值 ca1dd3c8…）：views/workspace.css 的 .ws-match-item 允许换行，两条长路径不再在同一处被切断。其余层未动；替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 3.5 汇总（前值 4b23da56…）：views/hyperlink.css 给「做成循环」的三个格子加了三行,别的层没动。
// 合并（两边的前值 9ebda8e7… 与 9a7f5e92…）：css/components/chat-composer.css  = MERGE_HEAD；css/views/steward-conversation.css = HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 ca1dd3c8… 与 72cf9a04…）：css/views/steward-shell.css = HEAD；css/views/steward-conversation.css。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 e4bb859b… 与 efeaa275…）：css/views/workspace.css = HEAD；css/views/steward-conversation.css  = MERGE_HEAD；css/views/hyperlink.css = HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.5 「做成循环」的三个格子（48eb0e541，views/hyperlink.css）当时没有重钉，合并时留下的是只含上一条的那个值（4b23da56…）。
// 将该层替回 0bac8a1ba^2 复现前值 4b23da56…（css-now.js 0bac8a1ba^2 已证）。
// 3.5 没用过 Claude Code 的人看不到它（css/base.css 一条规则，js/claude-code-use.js）。将该层替回 HEAD 复现前值 1501a2f5…（css-now.js HEAD 已证）。
// 3.5 窄窗口里动作的小图（前值 1501a2f5…）：views/hyperlink.css 的那一格由 44×40 改成 48×36，和小图同一个形状，两边不再被切掉。其余层未动；替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 合并（两边的前值 3580da93… 与 4dd0dcb2…）：css/base.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.5 一个计划一张卡（前值 1501a2f5…）：states/chat-live.css 的 .plan-card*（正文收在 <details> 里）、views/chat-narrative.css 一行。其余层未动；替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 3.5 一队助手一张卡（前值 d5dd48bd…）：states/chat-live.css 的 .sa-title 两条规则也管 .crew-title。其余层未动；替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 3.5 任务停下来的原因写在顶上那一条里（前值 8c721838…）：views/chat-shell.css 的 .mission-bar-* 三行，窄窗口里那句话自己占一行。其余层未动；替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 合并（两边的前值 549a70cf… 与 4dd0dcb2…）：css/views/chat-shell.css = HEAD；css/views/chat-narrative.css = HEAD；css/states/chat-live.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.5 面7乙（前值 bb3e2cb6…）：views/workspace.css 增加 Office 预览和卡片摘录。替回 HEAD 复现前值。
// 合并（两边的前值 097ff856… 与 bb3e2cb6…）：css/views/chat-shell.css  = MERGE_HEAD；css/views/chat-narrative.css  = MERGE_HEAD；css/states/chat-live.css  = MERGE_HEAD；css/views/hyperlink.css = HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 9b65d128… 与 99e07241…）：css/views/workspace.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.5 作品页的缩略图、版本对比和窄窗口布局（前值 99e07241…）。仅将 views/hyperlink.css 换回 cf95e9c0a 即复现前值。
// 3.5 作品页版本历史、对比和窄窗口布局续钉（前值 8a76d175…）：views/hyperlink.css 后续作品页样式调整，按当前工作区载荷重钉。
// 合并（两边的前值 fb370531… 与 bbd2347c…）：css/views/workspace.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 3.5 记忆页按项目（前值 bb3e2cb6…）：components/tool-pane.css 去掉预算条，加上项目抬头、操作和其他项目；四个数字和卡片上的按钮放不下时换行。其余层未动；替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 合并（两边的前值 378fe578… 与 bb3e2cb6…）：css/base.css = HEAD；css/views/chat-shell.css  = MERGE_HEAD；css/views/chat-narrative.css  = MERGE_HEAD；css/states/chat-live.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 9ff25857… 与 99e07241…）：css/base.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 35eb63e4… 与 bbd2347c…）：css/base.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 fc936bb4… 与 4e27c191…）：css/base.css  = MERGE_HEAD；css/components/tool-pane.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 652c1276… 与 516e4f73…）：css/views/workspace.css = HEAD；css/base.css = MERGE_HEAD；css/components/tool-pane.css = MERGE_HEAD；css/views/hyperlink.css = MERGE_HEAD。合并后的载荷没有重算：下面的值还是合并前 HEAD 的，须按工作区重算 sha256(readLayerPayload()) 后再替换，并照流程做 D51／F3／next-look 的反向验证。
// 3.5 文件对比（前值 bb3e2cb6…）：views/workspace.css 增加两侧行号、行内标记、折叠按钮、长行滚动和窄栏换行。
// 仅将该层替回 aa1474b07 即复现前值。
// 3.5 作品页里在做的、没做成的、名字，和对话里那张卡的小图（前值 4dd0dcb2…）：views/hyperlink.css。其余层未动；替回 HEAD 复现前值（css-now.js HEAD 已证）。
// 合并（两边的前值 d6780452… 与 99e07241…）：css/views/workspace.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 46ede0b0… 与 bbd2347c…）：css/views/workspace.css = HEAD；css/views/hyperlink.css  = MERGE_HEAD。按 HEAD 和 MERGE_HEAD 的各层重算，两个前值都复现（算法自证已做），重钉。
// 合并（两边的前值 4cf17ef… 与 516e4f73…）：css/views/workspace.css = HEAD；css/base.css、css/components/tool-pane.css、css/views/hyperlink.css = MERGE_HEAD。两边改的不是同一层，合到一起后统一重钉一次。
// 上一条合并写了重钉说明但常量仍是前值 516e4f73…：各层即合并结果，无新 CSS 改动，按当前工作区载荷重算重钉为 4f7a36b7…。
// 合并 claude/w35-collect 入 claude/w35-office（两边的前值 652c1276… 与 4f7a36b7…）：两边的 CSS 改动都保留，css/views/workspace.css 里 Office 预览与卡片摘录、文件对比两段都在。合并后的载荷没有重算：下面仍是合并前 HEAD 的值，须按工作区重算 sha256(readLayerPayload()) 后再替换，并照流程做 D51／F3／next-look 的反向验证。
// Motion dragging adds .md-* to views/hyperlink.css. Restoring the 3.5 sheet reproduces d24e2f1e...
// 4.0 preview: views/hyperlink.css adds split view, editable timelines and Bézier controls. views/settings.css and views/steward-conversation.css handle the backup list and actual routing receipts. Restoring these sheets at HEAD reproduces b2bdfb8d…
// 4.0 preview: views/hyperlink.css enlarges the curve beside the viewport. Restoring the previous sheet reproduces 5904460b… D51 and F3 detect the change.
// 4.0 思考档位：views/settings.css 加 .effort-*（服务商卡片里的档位下拉和「改档位」）。其余层未动。（前值 287f4add…，替回 HEAD 已复现）
// 4.0 卡顿：会让浏览器把整页样式重算一遍的 :has() 换成脚本放的类（js/page-marks.js），改了 layout.css、views/hyperlink.css、views/migration.css；views/steward-avatar.css 的眨眼不再是 infinite，两轮之间歇着。
// 将这四层替回 HEAD 复现前值 66590dfa…（算法自证已做）。单独改坏一条规则，D51、F3 和 next-look 均拒绝。
// 4.0 卡顿复核：layout.css 的「页面本身不滚」只说有外框的那一页（html.is-app、body.is-app），改动对比的独立窗口又能往下滚。其余层未动；替回 HEAD 复现前值 0f715370…。
// 4.0 卡顿复核：views/steward-avatar.css 会重复的动作加 forwards（播完没被画出来时脚本还找得到它，接着排下一轮）。其余层未动；替回 HEAD 复现前值 05eda447…。
// 4.0 folders: the line of folders under the box (.folder-row) in views/workspace.css. Restoring HEAD reproduces 66590dfa… .
// 4.0 走查：管家输入框「@」列表的行改成 36px、两栏，问句行 .steward-act-ask；续钉（前值 43d5c197…，替回 HEAD 已复现）：「有新的话」小药丸 .steward-new-below，列表里文件夹先让（都在 css/views/steward-conversation.css）。
// 4.0 线程的记忆：多了一层 views/thread-memory.css（右栏「这条线程用的记忆」和那枚「记忆 3」）。其余层未动，拿掉这一层即前值 66590dfa…。
// 4.0 线程的记忆（复核）：只动 views/thread-memory.css——名单套一层 .thread-memory-body、「全部显示」那枚、点「记忆 N」时标题不落到页签底下。替回修前的这一层即前值 a8a7ca8c…。
const LEGACY_STYLES_SHA256 = 'b4e44d0d42f54c861e743f5e158caed2c06d76cec7e913638dac073939d3d706';

function cssSourceFiles() {
  return CSS_ROUTES.map(route => path.join(PUBLIC, ...route.split('/')));
}

function readFrontendCss() {
  return cssSourceFiles()
    .map((file, index) => {
      const source = fs.readFileSync(file, 'utf8');
      return `/* ==== dev-harness CSS layer ${index + 1}: ${CSS_ROUTES[index]} ==== */\n${source}`;
    })
    .join('\n');
}

function readLayerPayload() {
  const payloadFor = route => {
    const file = path.join(PUBLIC, ...route.split('/'));
    const source = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    return source.slice(source.indexOf('\n') + 1);
  };
  return CSS_PAYLOAD_GROUPS
    .map(group => (Array.isArray(group) ? group : [group]).map(payloadFor).join(''))
    .join('\n');
}

module.exports = {
  CHAT_CSS_ROUTES,
  CSS_COMPAT_ROUTES,
  CSS_ROUTES,
  LEGACY_STYLES_SHA256,
  LOOK_CSS_ROUTES,
  PUBLIC,
  cssSourceFiles,
  readFrontendCss,
  readLayerPayload,
};
