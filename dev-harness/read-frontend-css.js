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
]);
const CSS_ROUTES = Object.freeze(CSS_PAYLOAD_GROUPS.flatMap(group => Array.isArray(group) ? group : [group]));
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
// 右栏抽屉档（≤1180）：css/layout.css 加一条 `.app-shell .tool-pane { bottom: var(--side-clear, 0px) }`，抽屉只盖到输入区上沿。
// 前值 ff89dec0…（算法自证未单独做：只加了这一条规则，其余各层未动）。
// rc.14：HyperLink 作品页的模块与 3D 播放器、右下角处理权限的小窗、管家按线程分组的按钮、步骤折叠、配音与确认面板。改了 17 层：
// components/chat-composer.css、components/chat-primitives.css、components/onboarding.css、components/tool-pane.css、layout.css、states/chat-live.css、themes/ui-modes.css、views/background-tray.css、views/chat-narrative.css、views/chat-shell.css、views/hyperlink.css、views/prompt-dock.css、views/steward-board.css、views/steward-conversation.css、views/steward-shell.css、views/workbench.css、views/workspace.css。
// 将这些层替回 HEAD 复现前值 746c61ed…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.1.0 作品行：css/views/hyperlink.css 末尾加 .turn-works / .turn-work 一族（回合卡、交付卡、管家右栏三处同一份行），其余规则未动。
// 将这一层替回 28fe140fe 复现前值 9848e79b…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.1.0 首屏定形闸：css/views/steward-shell.css 加一条容器查询，≤1180 关着的滑出层不归兜底动画露出来（屏外的「允许」不许拿到焦点）。
// 将这一层替回 a2c2167ca 复现前值 1426859f…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.2：views/settings.css 加「备份与恢复」的卡片、列表与忙时进度条，并让隐藏的旧加密面板真的不占位。
// 将该层替回 release/3.1.0（a75f503a2）的样子，复现前值 e0a139fe…（算法自证已做）。
// 3.2 一条线程：css/views/steward-drawer.css 加右栏的几页（.steward-drawer-pages / .steward-drawer-page），css/views/hyperlink.css 加 .hl-home（以前的文件夹、只能看）。其余规则未动。
// 将这些层替回 4d3d4892e 复现前值 e0a139fe…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.2 过程页：css/views/steward-drawer.css 加 .thread-transcript（工作台的消息行搬进窄栏），css/views/chat-shell.css 的 brief-fence 四条同时认它。其余规则未动。
// 将这些层替回 65a3fb1a3 复现前值 b5d0e3b3…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.2 合并：上面三条（设置页的备份卡片、右栏的几页、过程页）来自两条分支，合到一起后统一重钉一次。
// 3.3 连接器提问（前值 15c9b00f…）：css/components/tool-pane.css 加 .ask-direct-*（服务的网页地址、密码类拒填、隐私保护二次确认），.ask-question-text 保留换行。其余层未动。
// 将该层替回 v3.2.0 复现前值 15c9b00f…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 3.3 去掉机器人（前值 62421d16…）：views/steward-settings.css 删去机器人的卡片与向导；layout.css 在两个视角上方留一行给启动提示条（没有提示时高 0），components/onboarding.css 只改注释。
// 将这三层替回 int/3.3（621c46557）复现前值 62421d16…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
// 同一刀的复核：components/onboarding.css 给启动提示条的正文封顶 40vh，views/migration.css 让「发现旧版本」那张卡在提示条收起以后才出来。
// 将这两层替回 c9d077d4e 复现前值 4ddee203…（算法自证已做）。
const LEGACY_STYLES_SHA256 = '95f3cef1859b826526bb573a7ea97349be7502ea5f37cbb94e6837503d50ccbd';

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
  PUBLIC,
  cssSourceFiles,
  readFrontendCss,
  readLayerPayload,
};
