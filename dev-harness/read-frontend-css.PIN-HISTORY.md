# `LEGACY_STYLES_SHA256` 钉值来历(历史存档)

本文件是 [`read-frontend-css.js`](read-frontend-css.js) 里 CSS 载荷锁 `LEGACY_STYLES_SHA256` 的**历次重钉/续钉记录**,
从该文件的注释原样搬出(2026-09,架构债第一批:注释只增不减,已涨到七百多行)。
`read-frontend-css.js` 里只留重钉流程与最近三条;**新的一条照旧写在那里**,把最老的一条挪到本文件末尾。

没有任何测试解析这些注释:消费方(`frontend-domains.static` D51、`live-full-text.static` F3)只比对
`sha256(readLayerPayload())` 与钉值;`steward-*.static` / `onboarding.static` 读 `read-frontend-css.js` 源码,
认的是分组表里的层路径字面量,不是这里的历史。

下面按原顺序(最老在上)逐行保留原文,只去掉了行首的 `// `。

2026-11(151 阶段 1E 整理):此前追加在代码块之外、仍带 `// ` 前缀的 156 行已并入同一代码块并去掉前缀,另从 `read-frontend-css.js` 挪来最老的一条(M5-B1;随后 1E 续钉按流程又挪来 M5 retention);文字逐字未改,空行保留。

```text
第66波修复:845bb8c 把 chat.css 拆成 5 个聊天层文件并改了载荷拼接,却漏更新本锁 → D51 自 HEAD 起恒红。
逐行 diff 旧单体载荷(f667405d…) vs 新分层载荷:仅丢 2 行空行(拆文件后组内以 '' 拼接,原段间空行随边界消失),
0 条规则漂移,符合 D51「无 CSS 漂移」本意。第76波新增独立 preview-shell 层；第77波在同层
加全宽任务单/原始镜头/只读收活台布局后重钉载荷 SHA，经典样式路由与规则未改。
Wave 78 extends the same owned layer with the dispatch home, confirmation card, familiar-work shelf,
responsive containment, and the verified celadon/glacier dual-theme redesign. Wave 79 adds the deterministic
return log and grouped archive ledger in that same isolated Preview layer. Wave 80 adds only recovery-action
spacing and narrow-rail containment to the owned Preview layer. Wave 81 adds the global Needs-you drawer,
in-place approval confirmation, typed-question, stopped-result, and 390px containment styles. Wave 82 adds
the bounded crew-stage map, asymmetric member badges, inline note composer, and vertical narrow-screen flow.
Wave 83 adds the three-lens switch, append-only duty-log timeline, expandable evidence rows, responsive
teleprinter flow, and the shell-neutral local-notification settings block.
Wave 84 adds the scoped Mission/Run telegraphs, inline confirmations, and bounded checkpoint flight-recorder
tape in the same isolated Preview layer; classic chat/style layers remain unchanged.
Wave 85 adds the closeout dossier, aligned option-first question rows and context note, a dock create seal,
the classic-to-desk switch, and responsive provider model-pricing rows in their owning layers.
Wave 86 unifies the Preview palette to brand qinghua-blue + gold (retiring the celadon/orange accents),
adds the live activity-brief bar with blue/gold pulse, and lists result artifact filenames in the same
isolated Preview layer; classic chat/style layers remain unchanged.
Wave 87 polishes dispatch-home/task-sheet UX in the same owned Preview layer only: auto-growing dispatch
box (no more 166px empty block), compact pill metrics, mini progress bars on continue cards, denser
shelves, clearer dock-seal focus and lens tabs, reduced-motion containment. No structure class removed.
Wave 88 lands the verified findings of a 5-way deepseek-v4-flash read-only UX audit (IA / interaction /
a11y / visual-state / lifecycle): fixes confirmation-rail cross-task bleed, extends reduced-motion to all
infinite pulses + loading spinner, colors the done seal green and per-state progress bars, makes the
activity brief a clickable needs entry, hides the control deck on terminal tasks, adds a loading spinner,
Esc-closes confirmations, and completes finish/stop card unfinished details. Same owned Preview layer.
Waves 95-98 add Preview-only quick actions, follow-up and attachment controls, task-sheet polish, and
live narrative motion. Re-pin the intentional payload while keeping every classic style layer unchanged.
Wave 99 separates dock navigation from hover actions, folds the artifact explorer, and gives the task
continuation footer its own responsive visual hierarchy. Classic layers remain unchanged.
v1.8.2 adds the provider "协议与能力" collapsed group (.prov-cap) styles next to its sibling .prov-adv
in the classic chat-shell layer (provider settings UI lives there). Re-pin the intentional payload.
Perf 波（聊天卡顿/滚动修复）：chat-primitives.css 的 .messages 移除 scroll-behavior:smooth
（流式跟随时程序化滚动的 smooth 动画会派发跨帧 scroll 事件风暴、误杀"跟随最新"粘性），
chat-live.css 的 .think-body 增加 contain: layout style（超长思维链重排不再冒泡整条消息树）。
两条均为有意样式变更，重钉载荷锁。classic 层规则无漂移。
未完成任务横幅新增可关闭按钮；规则留在 chat-composer 所有权层，并保持 token 化字号/颜色。
P2 波（归档页/原始镜头性能）：preview-shell.css 的 .preview-archive-card 加 content-visibility:auto
（无界归档列表跳过离屏卡片渲染，contain-intrinsic-size:auto 记忆实际尺寸减少滚动漂移）+ .preview-seal-ring
加 contain: layout style paint（隔离 conic-gradient 重绘到 46x46 自身边界）。两条均为 Preview 层有意样式
变更，重钉载荷锁。classic 层规则无漂移。
滚动抖动修复波：.messages 加 overflow-anchor:none（滚动完全由 chat-scroll 粘性控制器接管，关掉浏览器
原生 scroll anchoring 与程序化跟随互相拉扯导致的流式上下抖动）+ scrollbar-gutter:stable（滚动条出现/
消失不再改内容宽度）；.think-body 与 .preview-raw-messages 同加 overflow-anchor:none（内层/原始镜头跟随
同理独占滚动写入）。三条均为有意样式变更，重钉载荷锁。
工作区信息架构刷新：tool-pane.css 将 6 个用户入口收束为稳定三列，补充面板标题、自然语言提示、
设置体检折叠区和移动端关闭按钮样式；均为工具面板所有权层的有意变更，重钉载荷锁。
第100波任务单三段式重构只改 Preview 所有权层，并把浅色任务台收敛为暖月白纸面；经典层未改。
2026-08-10 af028e7 只在 Preview 所有权层稳定历史报告与 dock 操作；补钉当时遗漏的载荷锁。
2026-08-11 变更中心增加本机 Diff 的整轮操作组布局；仅 workspace 所有权层变化。
R4-S3 增加低打扰记忆候选卡；规则只进入 chat-live 所有权层，未改变既有选择器语义。
2026-08-12 工具箱新增核心记忆管理模块；全部规则限定在 tool-pane 所有权层并保持 token 化与窄屏约束。
第101波 (workspace permissions): tool-pane.css 新增工作区权限管理列表样式(.workspace-perm-*)，
均为 tool-pane 所有权层的有意变更，重钉载荷锁。classic/Preview 其它层未改。
v2.7.2 (常用工作区优先级): workspace.css 新增 .wp-fav-* popover 列表与 .ws-fav-* 文件面板 chips 样式，
均为 workspace 所有权层的有意变更，重钉载荷锁。
v2.6 通用压缩模型选择器在 chat-shell 所有权层增加标签/下拉框三条规则；仅为上下文弹层布局，
不改变其它经典或 Preview 层选择器，重钉有意载荷。
109b905 (session experience/attachment UI): chat-primitives adds .msg-attachment-* strip/thumb rules,
chat-composer adds .attachment-pill thumb + .ask-countdown countdown rules. Same owned layers, re-pin payload lock.
109a: chat-narrative.css 追加 mermaid 图表块样式(.mermaid-block/.mermaid-view/.mermaid-tools/.mermaid-hint)。
全部为该所有权层的新增规则,未改动任何既有选择器;token 化配色,亮暗双主题共用。重钉有意载荷。
109b: chat-live.css 追加工具结果图内联缩略图样式(.tool-image/.tool-image img/.tool-image.expanded/
.tool-image-toggle/.tool-image-openbtn)。全部为该所有权层的新增规则,未改动任何既有选择器;
token 化配色,亮暗双主题共用。重钉有意载荷。
118a: new owned layer css/components/onboarding.css (welcome wizard dialog, step rail, choice cards,
live status line, 390px + reduced-motion containment). Additive only: no existing layer's rules were
touched, the link/@import/overlay order gained exactly one trailing entry. Re-pin the intentional payload.
118a-fix: the in-app manual reader's .help-viewer-* rules were appended to the SAME already-registered
layer (css/components/onboarding.css) rather than opening a new sheet, and two now-dead rules for the
retired path/copy affordance (.onboard-wiz-manual-path) were removed. Additive plus that deletion: no
other layer's rules were touched and the link/@import/overlay order is unchanged. Re-pin the payload.
118b: 人话体检的样式全部落进【已注册的所有权层】,不新开样式层 -- 体检行(.h-head/.h-pill/.h-next/
.h-tech/.health-summary-line)进 tool-pane.css(体检面板本来就归它),首跑卡的 .health-summary-chip
进 chat-primitives.css(空态/首跑卡所有权层),侧栏「设置」按钮上的 .health-entry-dot 进 layout.css
(.sidebar-foot 所有权层)。三处均为纯新增规则,未改动任何既有选择器;link/@import/overlay 顺序不变。
重钉有意载荷。
118d/118g: 常驻帮助菜单(.help-menu*)、设置页签排尾的「?」(.settings-tab-help)与应用内日志面板
(.help-logs-*)的规则同样追加到【已注册的】css/components/onboarding.css 层(118 波自己的层),
不新开样式表。纯新增规则,未改动任何既有选择器;link/@import/overlay 顺序不变。重钉有意载荷。
118e/118c: 又一批规则追加进【已注册的】css/components/onboarding.css 层(本波自己的层),不新开样式表 ——
向导状态行从纯文本变成可带一个应用内动作按钮(.onboard-wiz-status-action)、设置页 Provider 卡的
「免 Key」小字与同款按钮(.prov-key-optional / .prov-local-manual)、以及 118c 的启动提示条
(.start-notice*,含 520px 收敛)。纯新增规则,未改动任何既有选择器;link/@import/overlay 顺序不变。
重钉有意载荷。
118f: 向导面板 .modal.onboard-wizard 由玻璃档改实底(background: var(--panel) + backdrop-filter: none),
与本层已有的 .modal.help-viewer / .modal.help-logs-modal 同一判断 —— 玻璃档只有 8.6% 不透明度,背后
首跑卡的大号标题会整段透上来(118a 与 118f 两次真机走查都看到,计算样式实测确认非动画残留)。
只改本层这一条规则,不动全站浮层口径;link/@import/overlay 顺序不变。重钉有意载荷。
112b/112c: 三个【已注册的所有权层】各加了一小段纯新增规则,不新开样式表 —— composer 层拿到统一活动
状态条(.turn-activity*),chat-live 层给工具卡片状态与子代理状态行补上此前缺失的 warn 档(只有 ok/err
两色时,时间预算软警告只能借用错误红,语义不对),preview-shell 层给任务单指标条的「上下文」电量按水位改色。
三处均未改动任何既有选择器;link/@import/overlay 顺序不变。重钉有意载荷。
113b: layout.css 的 .sidebar 所有权层追加一条纯新增规则 —— 侧栏搜索命中的正文摘录行
(.session-item .s-snippet)。未改动任何既有选择器;link/@import/overlay 顺序不变。重钉有意载荷。
117a: new owned layer css/views/steward-shell.css (the third shell mode's mode/container skeleton:
three-shell mutual exclusion by :root[data-shell-mode], header/feed/composer/status slots, 390px and
reduced-motion containment). Additive only: no existing layer's rules were touched, and the
link/@import/overlay order gained exactly one trailing entry. Re-pin the intentional payload.
117b: the header's avatar placeholder (.steward-avatar-slot) is retired from steward-shell.css (its
two rules removed) and replaced by a real avatar; the seven-state 2D avatar itself (ring/body/eyes,
per-state animation, reduced-motion containment) lands in a new owned layer css/views/steward-avatar.css
appended last for the same reason as every other owned layer. Net: one deletion + one new layer.
Re-pin the intentional payload.
117c: one more new owned layer, css/views/steward-conversation.css (the steward conversation feed's
bubbles / one-row action buttons / ※ popover / "···" placeholder, plus the composer's hand-off target
chip and candidate listbox). Additive only: no existing layer's rules were touched, and the
link/@import/overlay order gained exactly one trailing entry. Re-pin the intentional payload.
117d: one more new owned layer, css/views/steward-drawer.css (the thread drawer's container and the
eleven-block stack, plus the quick-switch chips shared by 117d/117g/117h). Additive only: no existing
layer's rules were touched, and the link/@import/overlay order gained exactly one trailing entry.
Re-pin the intentional payload.
117e: one more new owned layer, css/views/steward-settings.css (the settings modal's steward tab: the
six groups, the memory panel, the action-log table; plus the shell header's shield and always-on stop
button). Additive only: no existing layer's rules were touched, and the link/@import/overlay order
gained exactly one trailing entry. Re-pin the intentional payload.
Waves 117g/117h append the steward board layer (one-line status, the drop-down board, the docked
"current one" rail and the 2.0-window return band). Additive only: no existing layer's rules were
touched, and the link/@import/overlay order gained exactly one trailing entry. Re-pin the payload.
117i（管家壳视觉对齐 115 波定稿原型 docs/mockups/steward-shell.html）重钉：改动全部落在管家壳
自己的五个所有权层（steward-shell / steward-avatar / steward-conversation / steward-drawer /
steward-settings / steward-board），外加 tokens 层的两套主题各补三枚语义「极淡底」
（--gold-soft / --ok-soft / --danger-soft，theme.e2e 的键集对称锁照旧）。
无新样式层、link/@import/overlay 顺序不变，经典与 Preview 层规则零漂移。重钉有意载荷。
117 走查修正（用户 2026-09-06）重钉：steward-avatar.css / steward-settings.css 头注释里的
「--dur-*/--ease-out」把注释提前关掉、吞掉了各自后面的第一条规则（头像被撑到 300 多像素），改写注释；
steward-conversation.css 末尾追加按钮与候选项的一行截断。既有层规则零改动。
117j（前端走查修复，用户 2026-09-06 第二轮走查 W2-2/W2-3）重钉，两处都落在管家壳自己的所有权层：
  · steward-conversation.css：① 补 .steward-target-picker[hidden]{display:none} —— 上面那条 display:flex
    是作者样式，压过了 UA 表的 [hidden]，JS 写的 picker.hidden 只改了 DOM 没改屏幕（W2-2「候选列表
    关不掉、进壳就自己弹出来」的根因）；本仓已有四处同款守卫（.steward-drawer / .steward-chip-menu /
    .steward-shield-menu / .steward-now），这里补上漏掉的第五处。② W2-3 的 36px 头像槽
    （.steward-avslot，绝对定位，历史消息靠 :empty::before 画静态点）。
  · steward-shell.css：W2-3 头部那枚 6px 状态点（.steward-presence-dot，七态颜色与 avatar 层同令牌）。
无新样式层、link/@import/overlay 顺序不变，经典与 Preview 层规则零漂移。重钉有意载荷。
117k(用户走查:「每次切进管家壳都冒出那张有设置的小纸」)重钉,一处,仍落在管家壳自己的所有权层:
  · steward-conversation.css:补 .steward-menu[hidden]{display:none} —— 与上面 W2-2 同一条根因的
    第六处。头像菜单建出来就 menu.hidden = true,可 .steward-menu 那条 display:flex 是作者样式,
    压过 UA 表的 [hidden] —— 于是它一直画在屏幕上盖住问候语,Esc 与点菜单项都关不掉(只改了 DOM)。
无新样式层、link/@import/overlay 顺序不变。重钉有意载荷。
  · 再加一处定位锚（.steward-menu 的 top/left 与 .steward-header 的 position:relative）:
    这张菜单原先没有 top/left，用的是「静态位置」，实测落在 y=-20px 首项被窗口上沿切掉。
117l-B1（用户第四轮走查①③④⑥）重钉，全部落在管家壳自己的三个所有权层，经典与 Preview 层零漂移。
steward-conversation.css（走查④⑥）：
  · .steward-why-h —— ※ 浮层里「依据／已办」两个小标题（走查④：※ 没有标明标题）；
  · .steward-msg-user.is-queued 与 .steward-queued —— 连发时排队那一行的淡化档与右下角小标
    （走查⑥：管家在流时用户的第二句此前被静默丢弃，现在立刻上屏并标「排队中」）；
  · .steward-composer-note —— 队列满时输入区下面那一行小字（绝对定位，不进胶囊那一行 flex）。
steward-drawer.css（走查①③）：
  · .steward-drawer-ask 一族 ——「它在问你」卡（浅金底，与主动作同色系）＋ 必配的
    .steward-drawer-ask[hidden]{display:none} 守卫（作者 display:flex 会压过 UA 表的 [hidden]，
    这是本仓第七处同款根因）；
  · .steward-drawer-more / -summary ——「更多」折叠区（走查③「线程页内容太多太杂」）。
    注意它【故意】不给 <details> 写 display:flex —— 那会让收起来的内容照样画出来；
  · .steward-drawer-btn.is-primary —— 问答卡那枚「回答」的金色档。
steward-board.css（走查①）：
  · .steward-board-pill.is-asks-you —— 行上「它在问你」的可点 pill。
无新样式层、link/@import/overlay 顺序不变。重钉有意载荷。
117l-B2 第①批（用户第五轮走查 1／3／4）重钉，三个所有权层，经典与 Preview 层零漂移。
steward-avatar.css（走查 1「线程返回信息给管家时，最好给 avatar 一个小动效」）：
  · .steward-avatar 加 position:relative（光环 ::after 的定位上下文，对布局零影响）；
  · 一次性类 .is-nudged —— ::after 一道 600ms 扩散光环 ＋ .sa-body 一次 1→1.06→1 的起伏，
    两个 @keyframes（sa-nudge-halo / sa-nudge-bob）；reduced-motion 分支里只关起伏、留光环
    （摘类靠 animationend，两个都关掉的话事件永远不来，类会永远挂着）。七态枚举一个字没动。
steward-conversation.css（走查 3「为啥点 Avatar，显示面板是在最上面」＋ 走查 4「边边那个点」）：
  · .steward-menu 从 absolute+top:100%（117k 的顶栏锚点）改成 fixed，锚点由 JS 按头像 rect
    逐次写行内样式；[hidden] 守卫原样保留；
  · .steward-avslot:empty::before 那条「历史行画 8px 灰点」整条删除（走查 4 说的就是它）；
  · 新增组呈现：.steward-feed 的 gap --sp-4 → --sp-1，.steward-msg 补 margin-top --sp-3
    （两者相加＝原来的 16px，组与组之间一个像素没变），.steward-msg-ruyi:not(.is-group-start)
    归零；组的左侧 2px 淡竖线（::before，含头像所在最新组的 :has() 排除）；
  · .is-stale 行的 act 幽灵档（只改样式，不 disabled、不 pointer-events:none）。
steward-shell.css：只改了 .steward-header{position:relative} 那一条的注释（说明它不再是菜单的锚）。
无新样式层、link/@import/overlay 顺序不变。重钉有意载荷。
117l-B2 第②批（用户第五轮走查 2「这个限制界面（看板）优化美观一下」）重钉，只动 steward-board.css
这一个所有权层，经典与 Preview 层零漂移：
  · .steward-board-top 从一排裸文字变成一条玻璃底 toolbar（--glass-bg-3 + 圆角边框），
    新增 .steward-board-maxwrap（带标签的并发数胶囊，48px 输入框、focus-within 高亮）与
    .steward-board-tools（两个动作键推到右侧）；
  · .steward-board-pill 加 is-live／is-quiet 两档（在跑一颗 --accent 色点、排队安静），
    并补 :empty{display:none}（首帧还没数字时不留一枚空胶囊）；
  · .steward-board-btn:disabled（「全部暂停」没东西可暂停时的灰档）；
  · .steward-board-mission 从「细分隔线上的一行小字」改成一张玻璃卡，卡头 meta 用「·」相连；
  · .steward-board-thread 缩进 --sp-4、行间 1px 分隔线、hover 微亮；线程名 min-width:5em 且
    .steward-board-thread-head 可换行（390px 下不换行会把名字挤成 0 宽，实测截图里名字消失）；
  · .steward-board-pill.is-asks-you 从金色实底改成金色描边 + --gold-soft 极淡金底；
  · .steward-board-empty 从一行灰字改成「一句话 ＋ ＋线程」的虚线框空态；
  · 390px 与 reduced-motion 两个既有分支各补了本波新增的那几条。
**一条 backdrop-filter 都没加**：toolbar 与事项卡只用玻璃底色，同屏模糊预算（§3.2-E，
ui-v4-glass G2 的使用点白名单）一个字没动。无新样式层、link/@import/overlay 顺序不变。重钉有意载荷。
117m-A5（用户第六轮走查①「点开线程的看全文，还是啥也看不到」）重钉，只动 css/states/chat-live.css
这一个【已注册的】所有权层（在途回合本来就归它），文件末尾追加 12 条纯新增规则：
  · .message.live-turn .avatar.live-turn-avatar / .message.live-turn .msg-main —— 在途回合那张
    临时气泡的虚线边界与弱底色（它长得就该和落盘消息不一样，用户一眼看出「这还没定稿」）；
  · .live-turn-title / .live-turn-iter(+:empty) —— 标题行与「第 N 轮工具」；
  · .live-turn-body(+.is-empty) —— 正文（pre-wrap、420px 封顶自滚，长回合不把页面撑爆）；
  · .live-turn-tool —— 「正在用：<工具名>」一行；
  · .live-turn-actions / .live-turn-stop(+:hover:not(:disabled) / :disabled) —— 「停止」。
全 token 化配色、零动画（故不需要 reduced-motion 分支）、无新样式层、link/@import/overlay 顺序不变，
其余每一层规则零漂移。重钉有意载荷。
117m-A2（用户第六轮走查⑤⑥「需要我允许的也没在线程中」）重钉，只动两个【已注册的】所有权层，
全部是纯新增规则，其余每一层零漂移：
  · css/views/steward-drawer.css —— 「它在问你」卡片吃下 permission/plan/pool 之后多出来的四组：
    .steward-drawer-ask-meta(+[hidden])、.steward-drawer-ask-meta-line
    (+[data-revertible="0"] 用 --warn 说「这一步无法自动撤销」)、.steward-drawer-ask-answer
    (+[hidden]，permission 那三类把自由输入整块收起)；
  · css/views/steward-board.css —— 状态行旁边那枚「去处理」：.steward-status-needsyou
    (+[hidden] 守卫 / :hover / :focus-visible)，金色描边族，与行上的「它在问你」pill 同色系。
两处都是 token 化配色、**零 transition**（故 reduced-motion 的关闭清单一个字没加）、无新样式层、
link/@import/overlay 顺序不变。重钉有意载荷。
117n-M1③（用户「看板圆点看不出已完成」走查）重钉，只动 css/views/steward-board.css 这一个
【已注册的】所有权层，纯新增规则，其余每一层零漂移：
  · .steward-board-dot[data-tone="settled"] —— 看板圆点第四档「已完成」，复用抽屉 done 那一档
    同一个语义 token（--ok），不新造颜色；只在 paintDot 显式传 settleDone:true 时才会出现。
无新样式层、link/@import/overlay 顺序不变。重钉有意载荷。
117o-A7（用户第七轮「为啥这个查看全文，不能像 2.0 那样显示呢」）重钉，只动
css/states/chat-live.css 这一个【已注册的】所有权层，纯新增两条规则，其余每一层零漂移：
  · .live-turn-narrative —— 在途回合正文的宿主（内容由 renderStaticMessage 生成，与落盘助手消息
    同一个渲染器），只给一个 max-height:520px + overflow:auto 的滚动上限，不带任何排版意见；
  · .live-turn-truncated —— 「更早的内容已省略」那一行，--muted + --fs-xs，零新颜色。
无新样式层、零 transition（reduced-motion 关闭清单一个字没加）、link/@import/overlay 顺序不变。
117r-D3／D4 重钉（**一次钉两刀**：这两刀同波各改一个【已注册的】所有权层，而本常量是全部 CSS 层的
联合载荷哈希 —— 两边各自重钉必然撞车，所以两刀都不碰它，由主会话在双双落地之后统一钉一次）：
  · css/states/chat-live.css（117r-D4，用户第八轮走查④「为啥在运行时会显示这段对话是在一个框里」）：
    - `.message.live-turn .msg-main` 整条【删除】（虚线边框＋弱底色＋内边距）—— A5 当初加它的理由是
      「长得就该和落盘消息不一样」，而 117o-A7 把正文换成 renderStaticMessage()（画落盘助手消息的
      同一个渲染器）之后，这圈框成了唯一的差别，读起来不是「草稿」而是「窗中窗」；
    - `.live-turn-narrative` 整条【删除】（原 max-height:520px + overflow:auto）—— 那条内滚动条正是
      用户看到的子窗口；宿主自此一条规则都不剩，名副其实地不带任何排版意见；
    - `.live-turn-body` 去掉 max-height:420px + overflow:auto（同上，A5 那条回落路径的正文）；
    - `.live-turn-title` 从「粗体 --fs-md / --ink-2」降成状态行（--muted + --fs-xs，取值对齐
      chat-primitives.css 的 .msg-head .when）。零新颜色、零新 token。
  · css/views/steward-shell.css（117r-D3，用户第八轮走查②「不要和输入框放同一行，会把输入框内容挤没」）：
    - `.steward-composer` 从单行 flex 改成 flex-direction:column + align-items:stretch（chip 一行、
      输入行一行）；
    - 新增 `.steward-composer-row`（第二行：input/plus/send）。**刻意不声明 position** ——
      #stewardTargetPicker 的定位基准仍是 .steward-composer 自己。
  · css/views/steward-conversation.css（117r-D3）：
    - `.steward-target` 加 align-self:flex-start（column 布局下不被拉成整行宽的大按钮）与 max-width:100%；
    - 新增 `.steward-target-label`（min-width:0 / overflow:hidden / text-overflow:ellipsis）——
      标题截短（steward-composer.js 走 stewardShortTitle）之外的第二道兜底；
    - `.steward-target-clear` 加 flex:0 0 auto（× 不许被省略号吃掉，它是「关掉这次匹配」的唯一出口）；
    - 删掉 620px 断点里的 `.steward-target { max-width: 45vw }` —— 那是「chip 与输入框同行」时代的
      硬编码，现在整行都归 chip，留着就是一个脱节的断点。
三层都是既有所有权层，无新样式层、无新硬编码色（全 token / color-mix）、零新增 transition
（reduced-motion 关闭清单一个字没加）、link/@import/overlay 顺序不变。重钉有意载荷。
117s-C（用户第九轮走查⑦「输出要支持 markdown、制图」／27 号文 §11.13 D5）重钉，只动
css/views/steward-conversation.css 这一个【已注册的】所有权层，纯新增规则，其余每一层零漂移
（本波只有这一刀碰 CSS，不存在 117r-D3/D4 那种「两刀各钉一次必撞车」的情形，故由本刀自己钉）：
  · `.steward-say.md` —— 管家的话改由【注入的】共享渲染器（chat-render-primitives 的
    renderMarkdownInto ＋ highlightIn）上屏之后，节点带 `md` 类：标题／段落／列表／引用／代码块／
    表格／mermaid 的排版【整套复用】 chat-narrative.css 的 .md 与 .mermaid-* 两族（同源取值，
    零新配色、零新 token）。本层只补它们没有、或在气泡里必须收口的三件：
      - white-space:normal ＋ min-width:0（纯文本时代的 pre-wrap 会把块间换行画成真空行；
        min-width:0 是「宽内容能在 flex 子项里收窄」的前提）；
      - h4（.md 只写到 h3，h4 会掉到浏览器缺省的粗体＋大外边距），取值照 h1-h3 那一族；
      - table / pre / .mermaid-block / .mermaid-view / img 的 max-width:100%
        —— 它们各自本来就带 overflow-x:auto，这一刀只保证横滚发生在【气泡内部】，
        不会把 .steward-msg 撑开、进而顶宽整页。
  · `.steward-source` —— 收件箱触发的那条回复顶上那枚「来自线程『X』」小头（点它＝
    steward:focus-thread）。安静档：--muted 文字 ＋ --line-2 细描边 ＋ 无实底，hover/focus 走
    --accent 与 --ring，全 token 化、**零 transition**（故 reduced-motion 的关闭清单一个字没加）。
无新样式层、无新硬编码色、link/@import/overlay 顺序不变。重钉有意载荷。
117s-H2（用户第三轮回话「线程的交付管家能不能看全」／27 号文 §11.13.3 H2）重钉，同样只动
css/views/steward-conversation.css 这一个【已注册的】所有权层，纯新增规则（追加在文件末尾，
既有规则一行未改），其余每一层零漂移（本波碰 CSS 的仍然只有管家对话这一条线，故由本刀自己钉）：
  · `.steward-deliverable` —— 收件箱触发的那条回复里嵌的「线程自己交付的原文」。它**不是一个
    盒子**（§8.1「少一个盒子」）：只有一条 2px 的 --line-2 左描边把原文与管家的按语分开，
    引用的观感而不是卡片的；min-width:0 是「宽内容只在气泡里横滚」的前提。
  · `.steward-deliverable-head` / `-body` —— 卡头是 --muted + --fs-xs 的状态行（与 .steward-source
    同一档）；正文默认 pre-wrap（没有渲染器时回落 textContent，原文的换行要保住）。
  · `.steward-deliverable-body.is-clamped { max-height: 12.8em }` —— 约 8 行的折叠（§11.13.3 H2），
    展开＝去掉这个类，零动效。
  · `.steward-deliverable-body.md` 一族 —— 交付原文与管家的话走同一个渲染器，所以排版同样整套
    复用 chat-narrative.css 的 .md（同源取值）；这里只重复 117s-C 给 .steward-say.md 补的那三件
    （pre-wrap 退场、h4、宽内容 max-width:100%），换一个宿主选择器 —— 刻意不与 .steward-say.md
    并成一条规则，因为那几行被 117s-C 的静态锁 O9 逐字钉着。
  · `.steward-deliverable-acts` 与两枚安静档文字键（「展开」「看全文」）—— --muted 文字、无实底、
    hover 走 --accent、focus 走 --ring。
全 token（零 `#` 硬编码色）、**零 transition／零 animation**（故 reduced-motion 的关闭清单一个字
没加）、无新样式层、link/@import/overlay 顺序不变。重钉有意载荷。
117t F2「频道条」＋ F5a「图标集」统一重钉（前值 99b9ad4b…）。按 117t 的先例（`b922f33`）：同一波
有两片改了 CSS，两片各自钉必撞车，所以由【后落地的那一片】一次钉完两份有意载荷：
  · F5a（`bd52e5a`，已入库）改了 steward-settings / steward-drawer / steward-board 三层
    —— 它按分工没有碰本文件，于是锁在它那一个 commit 上是红的；
  · F2（本刀）改的是 steward-conversation.css：频道条 chip、过滤那条 display:none、卡头只长在
    段首那条，外加把 --thread-color 那条声明多挂一个选择器（chip 的色点要读同一个颜色，且整层
    仍然只有一处 hsl()）。
算法自证：只按 HEAD 全量重算 = 0760861e…（＝ F5a 落地后、本刀未落地时消费者实际会算出来的值），
「HEAD ＋ 本刀这一层」= 下面这个值，两者只差 steward-conversation.css 一层。
反向验证：往本层追加一条无关规则 → live-full-text F3 与 frontend-domains D51 当场双双转红；
还原后该文件 sha256 与追加前逐字节相同、两个消费者都回绿。
F5b「撤回三态」重钉（前值 275e775e…）。本波只有这一刀碰 CSS，且只碰
css/views/steward-conversation.css 这一个【已注册的】所有权层，纯新增三条规则（追加在文件末尾，
既有规则一行未改）：
  · `.steward-undo-face` —— 撤回按钮里那圈随秒消退的环（conic-gradient ＋ 中心挖空的 mask）。
    它是本刀的全部要害：JS 每秒只写 `--steward-undo-left` 这一个 0–1 的比例，文字一个字都不重写，
    按钮宽度因此不再跳。**零 transition／零 animation**（故 reduced-motion 的关闭清单一个字没加），
    颜色只有 currentColor 与 --glass-border-strong 两个既有取值（零硬编码色）。
  · `.steward-act-switch .ic` / `.steward-receipt .ic` —— 到期那枚「⇄」与落定那枚「✓」的排布
    （base.css 的 .ic 已经给了 inline-block/vertical-align，这里只补 flex 收缩与一个字距）。
算法自证（本条锁上一任被working-tree 值污染过一次，故写死流程）：只按 HEAD 全量重算
= 275e775e…（＝本刀未落地时消费者实际会算出来的值，与被替换的旧值逐字相同，证明算法与消费者
同源）；「HEAD ＋ 本刀这一层」= 下面这个值，两者只差 steward-conversation.css 一层。
反向验证：往本层追加一条无关规则 → live-full-text F3 与 frontend-domains D51 当场双双转红；
还原后该文件 sha256 与追加前逐字节相同、两个消费者都回绿。
117u「一枚线程卡，三种密度」统一重钉（前值 c7bd24b3…）。本波两刀各改一层 CSS，按 117t（`b922f33`）
与 117r（`72873e4`）的先例，两刀都不许自己钉（各自钉必撞车），由【主会话】在两刀都落地后一次钉完：
  · G1（`0170b71`）改 steward-conversation.css ＋ steward-drawer.css —— 把线程卡的骨架
    （3px 色条 ＋ 卡头：色点/名/五态药丸/最后动静/主动作）提成与「面」无关的 .steward-tcard-*，
    色号映射从「对话流那一族选择器」改钉在 [data-thread-hue="N"] 属性本身（因此 chip 那份重复的
    三条映射被删掉），并给抽屉加 D2 的卡内 callout 与 D3 的动作分级；
  · G2（`eb5d3cf`）改 steward-board.css —— 看板卡接同一组 .steward-tcard-*，加分组缩进
    （.is-grouped，宽屏与 390px 两档各限定一次）与卡尾一行 .steward-board-tail。
算法自证（本条锁上一任被 working-tree 值污染过一次，故流程写死、每次照做）：只按【两刀落地之前
那个 ref】（`f3dd960`）全量重算 = c7bd24b3…，与被替换的旧值【逐字相同】—— 这证明重算脚本与两个
消费者（live-full-text F3、frontend-domains D51）同源；再按 HEAD（`eb5d3cf`，含两刀）算得下面这个值。
中间态留档：只含 G1 那一刀时 = d566049a…（若将来要二分定位是哪一刀改动了载荷，从这个值查起）。
反向验证：往 steward-board.css 追加一条无关规则 → F3 与 D51 当场双双转红；还原后该层 sha256 与
追加前逐字节相同、两个消费者都回绿。
117u-G3／G3b 续钉（前值 2431350b…）：同一波第三、四刀又动了 steward-drawer.css 一层 ——
  · G3（`c4d3169`）加 `.steward-drawer-chips[hidden] { display: none; }`（display:flex 是作者样式，
    会盖掉 UA 的 [hidden] 规则，本层已有三处踩过同一个坑）；
  · G3b（`9462e5d`，主会话裁决）加 `.steward-drawer-chips.is-default .steward-chip-value{display:none}`
    —— 详情栏只收 chip 的【值】那半，键与按钮留着（那一行是「给这条线程单独定一档」的入口，
    不是元信息；看板那一面仍然整条不印）。
算法自证照旧：按【上一次钉的那个 commit】(`c3a8fc3`) 全量重算 = 2431350b…，与被替换的旧值逐字
相同；再按 HEAD 算得下面这个值。反向验证：往 steward-drawer.css 追加一条无关规则 → F3 与 D51
双双转红；还原后该层与 HEAD 逐字节相同、两个消费者回绿。
117v-V4 续钉（前值 6c0c0b04…）：V4（`112757b`）改 steward-conversation.css 一层 —— 四档间距
（新增卡内块间与卡间两条，组内/组间两档一个像素没动）＋频道条重做（chip 进可换行的滚动容器、
加高度上限 --steward-channels-max-h、删掉 scrollbar-width:none 与 ::-webkit-scrollbar{height:0}，
「全部线程」提成 bar 的直接子节点故恒可达）。算法自证照旧：按上一次钉的那个 commit(`e78d8af`)
全量重算 = 6c0c0b04…，与被替换的旧值逐字相同；再按 HEAD 算得下面这个值 —— 它与 V4 在自己那一侧
独立算出的值【逐字相同】，两条路互相印证。反向验证：往该层追加一条无关规则 → F3 与 D51 双双转红。
117x-M2 续钉（前值 801d85e5…）：M2（`12b0df1`）改 steward-drawer.css 一层 —— 模型选择器重做：搜索框、
「常用」段、按 provider 分组、非文本端点折叠区（[hidden] 守卫照抄本层既有三处的同款）、副行、「默认」徽标；
全部走 token、零硬编码色（G4 绿）。P1（拆 13h）与本刀同波并行但一个 CSS 字节没动。
算法自证（本条锁上一任被 working-tree 值污染过一次，故流程写死）：这次改为【不重写算法】——
拦截 fs.readFileSync 让消费者自己的 readLayerPayload() 直接读 git blob，同一份代码换数据源；
按上一次钉的那个 commit（`8e54128`）算 = 801d85e5…，与被替换的旧值逐字相同；按 HEAD 算得下面这个值，
它与 M2 在自己那一侧独立算出的值【逐字相同】，两条路互证。（主会话第一次手写复现用错了函数——
复现的是 readFrontendCss 而消费者哈希的是 readLayerPayload，自证当场不过，故改为拦截法。）
反向验证：往 steward-drawer.css 追加一条无关规则 → F3 与 D51 双双转红；还原后该层与 HEAD 逐字节相同、回绿。
117y-S3 续钉（前值 07e82fa0…）：主会话清掉 steward-conversation.css 里两条死规则（.steward-say.is-clamped、
.steward-say-acts —— S3 让 finishSay 不再折叠后 JS 侧零消费方，static Q6a 钉着）并把 F4 头注 ④ 改成事实。
交付卡的折叠与其样式一字不动。算法自证照旧（拦截 fs.readFileSync 让 readLayerPayload 读 git blob）：
按上一次钉的那个 commit（`12b0df1`）算 = 07e82fa0…，与被替换的旧值逐字相同；按 HEAD 算得下面这个值。
反向验证：往该层追加一条无关规则 → F3 与 D51 双双转红；还原后该层与 HEAD 逐字节相同、回绿。
121-K1 续钉（前值 37efa1e5…）：K1（34 号文 §8.1）交办台退役 —— `css/views/preview-shell.css`
整层（1985 行）从路由表与载荷分组里删除，另加三处随之而来的真改动：
  ① `css/components/onboarding.css` 删孤儿规则 `.preview-first-run-guide-btn`（它的按钮没了）；
  ② `css/views/steward-shell.css` 删 `body > .preview-shell` 那条隐藏规则与头注里的「三壳」措辞；
  ③ `css/tokens.css` 删重新零引用的 `--sp-7`（50a 清障过一次，第90波因 preview-shell.css 才复活）；
  ④ `css/components/tool-pane.css` 收进「提醒」设置块那 10 条规则（原住 preview-shell.css 的
     `.preview-notification-*`，随设置块改名 `.notify-*`；它属于设置弹窗，不属于任何视角层）。
算法自证（沿用本锁上一任定下的拦截法）：拦 fs.readFileSync 让消费者自己的 readLayerPayload()
去读 git blob，同一份代码换数据源 —— 按 HEAD（`1519fd3`）的锁代码 + HEAD 的 blob 算 =
37efa1e5…，与被替换的旧值【逐字相同】；再按工作树的锁代码 + 工作树文件算得下面这个值。
反向验证：往 tool-pane.css 追加一条无关规则 → F3 与 D51 双双转红；还原后逐字节相同、回绿。
121-K4-1 续钉（前值 859860b3…）：K4-1 外框与顶栏（34 号文 §2.2／§7.1／§7.3）改三层 ——
  ① `css/layout.css`：新增应用外框（.app-frame 顶栏 46px ＋ .app-body 两轨 ＋ .app-views 单格）、
     §2.2 顶栏（品牌、视角分段钮与它的 220ms 滑块、全局状态胶囊、齿轮就地菜单）、§2.3 左栏头与
     口袋槽位、§7.3 三档容器查询（≥1600 右栏 440／≤1180 右栏成抽屉／≤980 左栏 56px 图标栏）；
     .app-shell 从三轨收成两轨、--right-w 的定义点挪到 .app-frame（两视角共用一个宽度）、
     侧栏折叠与 .brand/.sidebar-foot 那几条随手动折叠退役而删除；
  ② `css/views/steward-shell.css`：场景层＋玻璃舞台卡＋1280/800 钉宽退役，改成「中栏 ｜ 右栏」
     两列（列宽与 .app-shell 逐字相同）＋ 中栏读宽 880px ＋ 右栏空时 :has() 收轨；
  ③ `css/views/steward-board.css`：浮层「现在这几件」（fixed 玻璃 ＋ 标题条）退役，改成栅格里
     常驻的 .steward-side 一列，并就地覆盖抽屉那条「开着就补白 390px」的居中时代让位；
  ④ `css/components/tool-pane.css`：≤1180／≤760 两档里改栅格与折叠侧栏的那 9 条规则删除 ——
     栅格现在由外框那一层统一给（右栏收抽屉两个视角同一套开合），左栏没有「手动折叠」这回事了。
算法自证（沿用 117x-M2 定下的拦截法）：拦 fs.readFileSync 让消费者自己的 readLayerPayload() 去读
git blob，同一份代码换数据源 —— 按 HEAD（`c8b3c3b`）算 = 859860b3…，与被替换的旧值【逐字相同】；
再按工作树算得下面这个值。反向验证：往 layout.css 追加一条无关规则 → F3 与 D51 双双转红。
121-K4-2 续钉（前值 bc6876b6…）：K4-2 左栏任务索引（§2.3）改四层 ——
  ① `css/views/steward-board.css`：看板浮层（.steward-board）与它的 toolbar／事项卡／正文容器
     整族删除，换成左栏那一族（.rail-list／.rail-board-head／.rail-group／.rail-gh／.rail-tasks／
     .rail-task-count／.rail-chev／.rail-threads 的 0fr→1fr 展开／.rail-origin／.steward-board-sub），
     行的基元（.steward-board-thread 与它的卡头／药丸／chip／卡尾／动作）声明一个字没改，
     只多了「选中行一层点色底」与「左栏里动作组 display:none 直到悬停」两条；
  ② `css/layout.css`：.session-list／.session-item 那一族（含 .s-title/.s-sub/.s-actions/.s-snippet）
     随会话列表退役；≤980 图标栏的隐藏清单改指左栏真实的类名，色点用 --thread-color；
     --rail-w／--right-w 的断点覆盖从 .app-frame 挪到 .app-body（容器查询改不了容器自己）；
  ③ `css/base.css`：触达高度清单里的 .session-item → .steward-board-thread（同一件事换宿主）；
  ④ `css/components/tool-pane.css`：触屏常显清单里的 .session-item .s-actions → .steward-board-actions。
算法自证（沿用拦截法）：按上一次钉的那个 commit（`69a505b`）算 = bc6876b6…，与被替换的旧值
【逐字相同】；再按工作树算得下面这个值。反向验证：往 layout.css 追加一条无关规则 → F3 与 D51 双红。

121-K4-3 续钉（前值 66e8d9a7…）：K4-3 视角切换动效与频道条退役（§2.9／§2.4）改两层 ——
  ① `css/layout.css`：新增 §2.9 那一整块 View Transitions（关掉 root 默认交叉淡入、顶栏与左栏
     各自独立快照且不动、中栏两个方向的平移淡入淡出、右栏只淡不移、共享元素 thread-title／
     thread-bar 的 260ms 变形、六条 vt-* keyframes），并在既有的 prefers-reduced-motion 块里
     补上 ::view-transition-group/old/new(*) 的 animation:none（第二道保险；第一道是
     js/shell-mode.js 的 runShellTransition 直接不起过渡）；
  ②b `css/layout.css` 的 ≤980 图标栏那一档多一条 `.task-rail .steward-board-pill.has-icon
     { display: none }`：带字形的药丸自己那条 inline-flex 住在后加载的 steward-board.css 里、
     与原来那条同分（0,2,0），于是 56px 栏里还看得见「需要你」「已停工」两截字
     （one-workbench-frame.browser 的 D5c 实测）；这一条 0,3,0 压过它。
  ② `css/views/steward-conversation.css`：频道条那一族（.steward-channels／-scroll／-label／
     .steward-channel 含 -dot／-name／-state／.is-on／.steward-channels-board ＋ 那条
     .steward-msg.is-channel-out 过滤规则 ＋ 390px 那一档三条 ＋ :root 上只服务它的
     --steward-channels-max-h）整族删除；留下的是「卡头只长在段首那一行」那条规则。
算法自证（同一条拦截法）：按上一次钉的那个 commit（`87a0d2f`）算 = 66e8d9a7…，与被替换的旧值
【逐字相同】；再按工作树算得下面这个值。反向验证：把 vt-fade-in 那条 keyframes 改一个数字
→ F3 与 D51 双红。

121-K5 续钉（前值 4182a40f…）：K5 工作台线程头（§2.5／§3）改两层 ——
  ① `css/views/chat-shell.css`：新增 .topbar.thread-head 那一族（两行结构 ＋ 3px 色条 ＋
     「任务 › 线程」面包屑 ＋ 五态药丸／来源图形的 [hidden] 收口 ＋ 管家条 .th-steward 一族
     ＋ 连接态 .th-conn 的那颗点），另加两条模型菜单尾部的行样式（「设为新任务默认」上面那道
     分隔线、刷新／管理服务商两枚动作的次级墨色）。**两行是结构不是换行**：§13.7 登记①那条
     「1200 宽线程头折行」由此关闭；
  ② `css/layout.css`：`.app-topbar #statusLine` 那条视觉隐藏规则整条退役 —— 连接态搬进线程头
     第二行右端那个真看得见的位置（§13.7 登记⑦），藏起来这件事本身不再需要。
  ③ 第一轮 1200 实测出的两处收尾（同一刀内）：面包屑改一行读完（.th-crumb）、chip 行只收不切。
  注：随 #modelChip／#permChip 退役而失去消费者的 `.model-chip`／`.perm-chip`／`.perm-select-host`／
  `.perm-pop` 一族【本刀不删】（登记给 K8：CSS 与文案刷新那一刀独占样式层的清理，一次重钉）。
算法自证（同一条拦截法）：按 HEAD（`46684b7`）算 = 4182a40f…，与被替换的旧值【逐字相同】；
再按工作树算得下面这个值。反向验证：往 chat-shell.css 的 .th-conn 改一个像素 → F3 与 D51 双红。
121-K6a 续钉（前值 aba7e98f…）：K6a 新增独立层 `css/views/quiet-card.css`（安静卡，§4.3／§2.6）——
附加在 CSS_PAYLOAD_GROUPS 末尾（steward-board.css 之后），理由与其余「自己的样式表」层相同：
它是继浮层弹层之后【第二个】允许用 --glass-* 的面（§7.1 末句），且不拥有任何经典选择器。
本刀没有改动任何既有 CSS 层一个字节——16 个既有文件在工作树与 HEAD（`306fcdd`）逐字节相同，
只新增一层。算法自证（同一条拦截法）：按 HEAD 的旧分组表（无 quiet-card.css）+ HEAD 的 git blob
算 = aba7e98f…，与被替换的旧值【逐字相同】；再按工作树的新分组表（多一层）+ 工作树文件算得
下面这个值。反向验证：往 quiet-card.css 追加一条无关规则 → F3 与 D51 双红；把新层从
CSS_PAYLOAD_GROUPS 里去掉 → 离线包已经在引用它、锁却读不到 → 两处失配当场红。
121-K6b 续钉（前值 f08cbe54…）：本刀按 34 号文 §2.6／§2.4 改了三个既有层，**零新增层**——
  ① `css/views/steward-drawer.css`：抽屉改成常驻【焦点卡】。元信息一行（nowrap 一行读完、
     来源图形那一枚）、卡头的「任务 › 线程」面包屑（`::after` 画 ›，分隔符不进 textContent）、
     在跑那一段的当前动作行（`--mono` 等宽，因为那三个数每半秒跳一次）、区块的 [hidden] 守卫；
     卡头的标题补一行省略号（面包屑挤进来之后长名字会把药丸顶出去）。
  ② `css/views/steward-conversation.css`：卡头那枚「打开」改图标钮（inline-grid 居中、次级墨），
     加 `.steward-thread-crumb` 面包屑一族（与 ① 同一条口径，两面各自的层各写各的皮）。
  ③ `css/views/steward-board.css`：一条规则 —— docked 挂法下把「关掉」那一栏收掉
     （常驻焦点栏不存在「关」，§13.7 ③）。
算法自证（同一条拦截法）：按 HEAD（`84fee4b`）的 git blob ＋ 同一张分组表算 = f08cbe54…，
与被替换的旧值【逐字相同】；再按工作树算得下面这个值。
反向验证：往 steward-drawer.css 的 .steward-drawer-acting 改一个像素 → F3 与 D51 双红。
121-K8 续钉（前值 690afbfd…）：本刀按 34 号文 §2.10 改了【八个既有层】，**零新增、零删除层**
（分组表一个字节没动，仍是 18 组 22 层）：
  ① `css/tokens.css`：字阶 rem → 整像素五档 12/13/14/15/17（--fs-xl/--fs-2xl 降为 --fs-lg 别名），
     新增 :root[data-ui-mode="simple"] 的 +1px 覆盖块与三枚行高 token（§2.10.2）。
  ② `css/base.css`：按钮/单行输入框圆角 → 胶囊、.icon-btn → 圆钮，多行 textarea 例外走卡片圆角。
  ③ `css/layout.css`：品牌槽 24 见方 → 26×16，新增 .brand-cloud/.brand-pearl 两条上色（云头品牌标）。
  ④ `css/components/chat-composer.css`：.composer-box 两层方盒 → 一行胶囊（高 50、圆角 26），
     工具键改圆钮/小胶囊，.composer-hint 移出胶囊后改块级 + :empty 收高。
  ⑤ `css/views/steward-shell.css`：.steward-composer column → row wrap 的同款胶囊，
     focus-within 描边与光晕对齐 ④。
  ⑥ `css/views/steward-conversation.css`／`steward-drawer.css`／`steward-board.css`／`workbench.css`：
     组头去 uppercase/letter-spacing 改 12px 加粗次级墨色、发送圆钮 32→36、来源图形去鎏金/青花。
  ⑦ `css/views/chat-shell.css`：`.model-chip`／`.perm-*` 两族与模型菜单容器 `.mc-*` 一族整段删除
     （§13.8 K8 ①／§13.11 K8 ①，提交前逐族 git grep 证零生产者），`.mc-del` 拆掉够不着的祖先。
  ⑧ `css/components/tool-pane.css`：≤760 降级块里随 ⑦ 失去宿主的两条规则删除。
算法自证（同一条拦截法）：按上一波收口提交 `5c129cd` 的 git blob ＋ 同一张分组表算
= 690afbfd05b05e478cdf6c9431a732bce338c27e4e7e881ef26b27aa810a6126，与被替换的旧值【逐字相同】；
再按本刀 CSS 全部落盘之后的 HEAD（`5a6c584`）算得下面这个值（两次都从 git blob 算，不从工作区算 ——
32 号文 §4 纪律 4）。反向验证：往 tokens.css 把 --fs-base 改回 1rem → F3 与 D51 双红。
121-K7 续钉（前值 b9852892…）：本刀按 34 号文 §2.3 末段／§7.3／§13.13 K8 登记② 改了【四个既有层】，
**零新增、零删除层**（分组表一个字节没动，仍是 18 组 22 层）：
  ① `css/layout.css`：口袋那一族（.rail-pocket-item／-label／-n／-new：一行 = 字形 ＋ 短词 ＋
     计数／「新」；计数与组头那几枚同一档灰底小胶囊，「新」走鎏金），外加 ≤980 那一档里
     把三个文字节点收起、按钮改单列居中（§7.3「口袋成图标」）。
  ② `css/components/tool-pane.css`：右栏七枚页签 三列 → **四列**（§2.6「七页签不动」是前提，
     所以改的是列数不是枚数：ceil(7/4) = 两行），精简档 两列 → 三列（那一档收起「用量」「记录」
     两枚，剩五枚 ceil(5/3) = 两行），按钮的内边距与间隙各收 1px 给四列腾宽。
  ③ `css/views/steward-board.css`：焦点栏最底下的「接下来」一族（.steward-upnext*，§2.6 末条）。
  ④ `css/views/steward-settings.css`：设置·管家页新增「定时任务」只读表那一族（.steward-schedule*）。
算法自证（同一条拦截法）：按 K8 收口后的 HEAD `9f0222d`（本刀开工时是 `984623c`，两处 CSS 逐字节
相同，两个 ref 算出来的旧值一样）的 git blob ＋ 同一张
分组表算 = b9852892aae00ab8ffd348ccc928447960ab9cfeb4872f69077e75501cdde9b7，与被替换的旧值
【逐字相同】；再按本刀 CSS 全部落盘之后的 blob 算得下面这个值（两次都从 git blob 算，不从工作区
算 —— 32 号文 §4 纪律 4）。反向验证：把 tool-tabs 的列数改回 3 → F3 与 D51 双红。
121 走查修复第一轮续钉（前值 cc9fc48a…）：本轮按用户 2026-09-13 走查的五条改了【四个既有层】，
**零新增、零删除层**（分组表一个字节没动，仍是 18 组 22 层）：
  ① `css/layout.css`：.app-topbar 加 position:relative + z-index:42（走查①：顶栏里那两块就地
     浮层被右栏盖住 —— 它们的 z-index 被关在顶栏那个 view-transition-name 造出来的层叠上下文里）；
     外加 #newSessionBtn[data-lens="steward"] 那一族（走查③：管家那一枚「＋」改鎏金描边次级钮）。
  ② `css/views/steward-board.css`：走查② —— 两条 hover 规则加 .app-frame.rail-board 前缀
     （悬停动作栏只属看板密度）、普通密度 .is-actions-open 的竖排浮层、行尾「⋯」一族、
     「浮层开着的那一行 z-index:3」与 .rail-threads-inner 的 :has() 松裁，@media (hover:none) 分档。
  ③ `css/views/steward-drawer.css`：走查④ —— .steward-chip-menu 的 z-index 2 → 30。
  ④ `css/views/chat-shell.css`：走查④ —— .topbar.thread-head 加 z-index:12（.topbar 带
     backdrop-filter，本来就是个 z-index:auto 的层叠上下文，菜单那一层出不了这个头）。
算法自证（同一条拦截法）：按本轮开工时的 HEAD `2c8f953` 的 git blob ＋ 同一张分组表算
= cc9fc48a0fe37aa618d0c3824575f62e568cba8d91b8353c7cef291d38e2b615，与被替换的旧值【逐字相同】；
再按五个 fix 提交全部落盘之后的 HEAD 的 blob 算得下面这个值（两次都从 git blob 算，不从工作区算
—— 32 号文 §4 纪律 4）。反向验证：把 .app-topbar 的 z-index 拔掉 → F3 与 D51 双红。
122 波 §2.9（36 号文）待续钉（前值即下面这个 7738fe50…，本刀不重钉 —— 32 号文 §4「不重钉」纪律：
主会话 cherry-pick 后按 HEAD 统一重钉）：本刀改了【八个既有层】，**零新增、零删除层**
（分组表一个字节没动，仍是 18 组 22 层）：
  ① `css/tokens.css`：删 --fs-xl／--fs-2xl 两个 --fs-lg 别名声明（连同两段引用它们的注释）。
  ② `css/components/chat-primitives.css`／`css/components/onboarding.css`／
     `css/components/tool-pane.css`／`css/views/workbench.css`：七处消费点从 --fs-xl／--fs-2xl
     改直接引用 --fs-lg（字面量不变,仍是 17px,纯改名）。
  ③ `css/components/onboarding.css`／`tool-pane.css`／`chat-primitives.css`／`workbench.css`／
     `workspace.css`／`layout.css`／`states/chat-live.css`／`themes/ui-modes.css`：非独占层的
     letter-spacing／text-transform:uppercase 22 处里删 19 处（3 处留：tool-pane 两处 ≥17px 标题
     负字距、workbench 一处等宽代码负字距,理由见 css-typography-debt.static.e2e.js);连带删掉
     `states/chat-live.css` 里因此变成死代码的 `.ts-undo-all` 覆盖规则(它原本只用来撤销
     `.turn-summary-head` 的 uppercase,父规则的 uppercase 已经删了)。
算法自证留给主会话按本刀落盘之后的 HEAD 重算(本刀不动 LEGACY_STYLES_SHA256 本身)。
122 波主会话重钉（L3 四提交 cherry-pick 为 956b025→c785a3e 后，按干净 HEAD 的载荷重算；与 L3 报告里
「仅供核对」的 f082de2e… 逐字相同；L1a／L2 均未碰 CSS）。前值 7738fe50…。
122-L1b 重钉（前值即上面那个 f082de2e…）：**零新增、零删除层**（分组表一个字节没动，仍是 18 组 22 层），
只改了两个既有层：
  ① `css/views/steward-drawer.css`（§2.11）：`.steward-chip-option` 加 `white-space: normal`
     —— 它是个 <button>，继承 base.css 那条全局 `button { white-space: nowrap }`，四档权限的提示
     横着捅出菜单（实测 scrollWidth 351 对 clientWidth 253）。
  ② `css/layout.css`（§2.12＋§2.14）：删 `.app-gear-menu > #capBadge/#themeToggle/#uiModeToggle
     { display:none }`（齿轮菜单收成一层七项，那三枚不再是隐藏载体）、补 `.app-gear-menu > #capBadge`
     两条排版微调，并新增 `.skip-link`／`.skip-link:focus`（U05 走查抓到的跳转链接）。
算法自证：改动全部落盘（提交 e7763a2／a91187f／f65d43d）之后，在【干净工作区】上按 HEAD 的 blob 逐层
重算 —— 把 fs.readFileSync 换成 `git show HEAD:<path>` 再跑本文件自己的 readLayerPayload()，
得到的值与直接读工作区【逐字相同】（22 层全部走 HEAD），所以下面这个值是 HEAD 的值，不是工作区的值
（32 号文 §4 纪律 4）。反向验证：删掉 `.steward-chip-option` 那行 white-space → 本值与实算不符，
frontend-domains D51 与 live-full-text F3 双红。
123-M2 重钉（前值即上面那个 e586a9b3…）：**零新增、零删除层**（分组表一个字节没动，仍是 18 组
22 层），只改了一个既有层 —— `css/views/steward-settings.css`（37 号文 §3.6）：设置页的定时任务
块从只读改成可建可改，每行从「一行」变成「标题行 ＋ 动作行 ＋ 展开的最近几次」三层，于是
`.steward-schedule-row` 从 flex 一行改成竖排的卡片，原来那一行的排布逐字挪进新的
`.steward-schedule-head`；连带新增上次结果徽标（颜色只是冗余，文字本身就写着结果）、行内动作条、
最近几次那一列与新建表单的栅格。
算法自证：改动落盘（提交 a1add96）之后，在【干净工作区】上按 HEAD 的 blob 逐层重算 —— 把
fs.readFileSync 换成 `git show HEAD:<path>` 再跑本文件自己的 readLayerPayload() 的同一份拼接，
得到的值与直接读工作区【逐字相同】（22 层全部走 HEAD），所以下面这个值是 HEAD 的值，不是工作区
的值（32 号文 §4 纪律 4）。反向验证：删掉 `.steward-schedule-badge[data-outcome="unknown"]` 那条
规则 → 本值与实算不符，frontend-domains D51 与 live-full-text F3 双红。
2026-09-14 重钉（前值即上面那个 065948bd…；用户走查「管家切工作台时线程名过渡缺失／重影」）：
**零新增、零删除层**（分组表一个字节没动，仍是 18 组 22 层），只改了一个既有层 ——
`css/layout.css` 的 §2.9 共享元素时序：
  ① `::view-transition-group(thread-title)`／`(thread-bar)` 补上 260ms ease-out —— 修前 group
     吃 UA 默认 0.25s ease，与 old/new 的 260ms ease-out 不同步（位置飞到了、透明还在走）；
  ② old/new 从等权交叉叠化改成错开淡变（旧快照前 40% 出净、新快照 45% 才进场）—— 两张
     字号／宽度不同的文字位图等权叠化就是重影；新增 vt-shared-out／vt-shared-in 两条 keyframes。
反向验证：把 vt-shared-in 那条 keyframes 改一个数字 → 本值与实算不符，frontend-domains D51
与 live-full-text F3 双红。
123-S1 重钉（前值即上面那个 38f82119…）：本刀做了两件事 ——
  ① **新增一层** `css/views/settings.css`（设置弹窗重设计：左侧竖排分组导航 ＋ 右侧内容面板、
     弹窗 720→920、页脚生效提示、≤640px 导航折叠为横向滚动条），登记在 steward-settings.css
     之后（分组表 18 组 22 层 → 18 组 23 层），index.html 直链 / styles.css @import /
     build-overlay.js 离线清单四处同步；覆盖式写法，八个既有层一个字节没动。
  ② 改两个既有层：`css/themes/ui-modes.css` 在既有简易模式隐藏规则旁加一条「隐藏集成组标签」
     （该组两枚页签在简易模式下全被藏掉，组头不能留空壳）；`css/views/steward-conversation.css`
     四处打磨（用户气泡加细描边与内边距、.steward-say 行高 1.65→1.7 ＋ .md 段落 .8em、
     .steward-deliverable 从左描边引用升级为 --panel 面板、.steward-act 高度下限改跟 --tap-min）。
算法自证：改动全部落盘后在【工作区】按本文件自己的 readLayerPayload() 重算（分组表已含新层）；
反向验证：把 #settingsTabs.settings-tabs 的 flex-basis 改一个像素 → 本值与实算不符，
frontend-domains D51 与 live-full-text F3 双红。
123-S2 续钉（前值即上面那个 a5c2acb5…）：**零新增、零删除层**（分组表一个字节没动，仍是
18 组 23 层），只改了两个既有层 ——
  ① `css/views/settings.css`：五枚分组标签升级为可折叠二级菜单（.settings-nav-group 容器、
     组头按钮化 ＋ chevron 旋转 ＋ 子钮缩进与淡入、窄屏强制全组展开、reduced-motion 关动效），
     新增段内锚点 chip 条（.settings-jumplist）与 stab-basic 折叠分组（details.settings-fold）两族；
  ② `css/themes/ui-modes.css`：简易模式「集成」组隐藏规则从瞄 label 改瞄新的组容器
     （.settings-nav-group[data-group="integrations"]），语义一个字没变。
123-S3 续钉（前值即上面那个 2cbb9335…）：**零新增、零删除层**（仍是 18 组 23 层），只改了
两个既有层 ——
  ① `css/layout.css`：顶栏品牌标五条规则（.brand-mark/.brand-mark svg/.brand-cloud/
     .brand-pearl/.app-brand-name）随 index.html 顶栏品牌区撤下而退役（2026-09-14 用户走查：
     窗口标题栏已印全名，顶栏再印属重复）；
  ② `css/components/chat-primitives.css`：空状态品牌标注释里对 .brand-mark 的过时引用改写，
     规则本身一个字没动。
算法自证：改动全部落盘后在【工作区】按本文件自己的 readLayerPayload() 重算；
反向验证：frontend-domains D51 与 live-full-text F3 复跑转绿。
123-S4 续钉（前值即上面那个 2f033d2d…）：零新增、零删除层，只改 `css/views/settings.css`
一行 —— .settings-nav-label 补 justify-content:flex-start，卸掉从 .tool-tabs button 漏进来的
justify-content:center（2026-09-14 用户走查：组头居中、与子钮左缘不齐，展开后很丑）。
124-P1 续钉（前值即上面那个 fdaa4646…）：零新增、零删除层，只往【已注册的】所有权层
`css/views/steward-drawer.css` 加两条规则 —— 验收项旁边那枚来源徽标（机器检查／人工复核／
自报完成，40 号文 §2 ①）：
  · `.steward-drawer-list li .steward-acc-src` —— inline-block（done 那一档的 line-through 会贯穿
    行内子节点，牌子上的字读不成）＋ --sp-2 起始外边距 ＋ --fs-xs ＋ --muted；
  · `.steward-drawer-list li[data-provenance="machine"] .steward-acc-src` —— 只有「机器检查」那一档
    借 --ok（与看板圆点第四档同一个语义 token），不新造颜色。
无新样式层、零 transition（reduced-motion 关闭清单一个字没加）、link/@import/overlay 顺序不变。
算法自证：改 CSS 【之前】在工作区按本文件自己的 readLayerPayload() 重算 = fdaa4646…，与被替换的
旧值逐字相同（先自证再替换，不是替换完再解释）；改完再算得下面这个值。
反向验证：往 steward-drawer.css 追加一条无关规则 → F3 与 D51 双双转红；还原后逐字节相同、回绿。
124-P2（委托书带 .thread-brief ＋「看原件」落地那一下闪烁 #messages .message.is-revealed，
两处都在 css/views/chat-shell.css）。同款自证：改 CSS 【之前】把 chat-shell.css 从 HEAD 检出、
按本文件自己的 readLayerPayload() 重算 = c9f61a47…，与被替换的旧值逐字相同（先自证再替换）；
换回本刀的 CSS 再算得这个值。**本刀里它动了三次**，如实记下来免得下一个人以为哪一步算错了：
  ① 第一版类名叫 .thread-brief → dedef49c…；
  ② 为躲开 116-5b 线程自动摘要那一族的同名（session.threadBrief / settings.steward.threadBrief /
     thread-brief.static.e2e.js）整族改名 commission，CSS 跟着改 → 0e57c341…；
  ③ 班组视角要把委托书带跟着对话三件套一起收，主视图状态机那一处（workbench.css）加一个
     选择器 → 1c6bdbfa…；
  ④ 124 走查 B（用户三选一选了 B）：委托书线程的第一条消息折成一行 → 下面这个终值。
  ⑤ 125-P2:工具卡摘要行上的缓存徽标(.tc-stale,chat-live.css)—— 没有 data-stale 时整枚
     display:none,其余工具卡逐像素不变 → 下面这个终值。
  ⑥ 126-M02:管家记忆面的「已过期」标(.steward-memory-expired,views/steward-settings.css)——
     新增一条中性色 pill 规则,只在服务端算出 expired:true 时才渲染出这个元素,其余条目逐像素不变 -> 下面这个终值。
127-⑦ B-114c-① 续钉（前值 07031c43…）：零新增、零删除层（分组表一个字节没动），只改两个既有层 ——
  ① `css/components/chat-composer.css`：输入框麦克风 .composer-voice 一族（两个视角共用；空闲／录音
     危险色＋呼吸／转写中主色／失败危险色；reduced-motion 关动效），外加 ≤560px 下
     `.composer-box:has(> .composer-actions > .composer-voice)` 折成两行（390px 实测：胶囊里多这一枚
     输入框只剩 16px、录音态 0px）。节点只在语音识别配好时才由 JS 建，所以未配置时这些规则一条都命中不到；
  ② `css/views/steward-conversation.css`：`.steward-plus` 头注「附件／语音归后续波」改成事实（只改注释）。
算法自证（沿用 117x-M2 的拦截法）：拦 fs.readFileSync 让本文件自己的 readLayerPayload() 去读 HEAD
（`ef3bd57`）的 git blob = 07031c43…，与被替换的旧值逐字相同；再按工作区算得下面这个值。
反向验证：改 CSS 之后、重钉之前 frontend-domains D51 与 live-full-text F3 双红（实测）。
128d 续钉（前值 f762f373…）：零新增、零删除层，只在 `css/components/tool-pane.css` 加一条
  `.tool-tabs button.active:focus-visible { box-shadow: var(--elev-1), var(--ring); }` —— 「当前页签」自带的投影
  比 base.css 那条 :where(button…):focus-visible 焦点环优先级高，键盘焦点落在它上面时与没焦点一模一样
  （keyboard-walkthrough K1 在深色主题查出）。只在键盘焦点落在当前页签上时命中，其余逐像素不变。
算法自证：把 tool-pane.css 从 HEAD 检出、按本文件自己的 readLayerPayload() 重算 = f762f373…，与被替换的旧值逐字相同
（先自证再替换）；换回本刀的 CSS 再算得下面这个值。反向：改 CSS 之后、重钉之前 D51 与 F3 双红（实测，本刀快通道）。
128f-① 续钉（前值 8f57fe64…）：零新增、零删除层，只在 `css/components/chat-primitives.css` 故障卡那一族后面加三条 ——
  `.boot-failure-host`（启动故障卡挂到外框之上的 fixed 浮层：修前画在 #messages，出厂默认的管家视角里整个看不见；
  z-index 58 压过弹窗 50／浮层 55、让 toast 60 照样在上）、`.boot-dismiss, .boot-diag-copy`（两枚新按钮的触控尺寸）、
  `.boot-diag-copy`（上边距）。只有启动时某一步失败、JS 建出这些节点时才命中，其余逐像素不变。
算法自证：把 chat-primitives.css 从 HEAD 检出、按本文件自己的 readLayerPayload() 重算 = 8f57fe64…，与被替换的旧值
逐字相同（先自证再替换）；换回本刀的 CSS 再算得下面这个值。反向：改 CSS 之后、重钉之前 D51 与 F3 双红（实测）。
128f-⑫ 续钉（前值 0b8c083a…）：零新增、零删除层，只在 `css/views/steward-board.css` 的 .is-sel 后面加一条
  `.steward-board-thread.is-removing { opacity: .45; pointer-events: none; }` —— 删除请求在飞时那一行变灰、不接点击
  （用户 2026-09-19「删除线程没有及时的界面反馈」）。只在删除请求在飞的那一瞬命中，其余逐像素不变。
算法自证：把 steward-board.css 从 HEAD 检出、按本文件自己的 readLayerPayload() 重算 = 0b8c083a…，与被替换的旧值逐字相同
（先自证再替换）；换回本刀的 CSS 再算得下面这个值。反向：改 CSS 之后、重钉之前 D51 与 F3 双红（本刀快通道实测）。
128f-⑭ 续钉（前值 fa963691…）：零新增、零删除层，只在 `css/components/chat-composer.css` 麦克风那一族后面加两条 ——
  `.composer-voice[data-state="setup"] { opacity: .55; }` 与它的悬停／键盘焦点恢复常色（语音识别没配时那一枚「待开启」的灰钮；
  用户 2026-09-19 拍板 A），外加那一族头注的一句事实更正。只在语音识别没配时命中，配好之后逐像素不变。
算法自证：把 chat-composer.css 从 HEAD 检出重算 = fa963691…，与被替换的旧值逐字相同；换回本刀的 CSS 再算得下面这个值。
2026-09-20 续钉（前值 1c7827a7…）：零新增、零删除层，只在 `css/views/chat-shell.css` 服务商卡片「协议」那一族后面加两组 ——
  ①「语音转文字接口」一行（.prov-asr-protocol 及其选择器／说明）：修前这一行没有任何样式，落在 .check 的不换行 flex 里，
    长说明把标签挤成一字一行的竖排（用户截图）；现在与「协议」一行同模具，说明独占下一行并正常折行。
  ② 设置页「添加语音识别模型」一行（.asr-add-row）：多了一枚「接口类型」选择器，四个控件一行排、窄了自动折行。
  ③「协议」与「服务端搜索」两条说明补 white-space: normal：修前继承了所在行的 nowrap，长说明把卡片撑出横向滚动条。
算法自证：把 chat-shell.css 从 HEAD 检出重算 = 1c7827a7…，与被替换的旧值逐字相同；换回本刀的 CSS 再算得下面这个值。
2026-09-21 续钉（前值 a8d33ab6…）：零新增、零删除层，只在 `css/views/chat-shell.css` 的 .asr-add-row 后面加一族 .toolbox-*
  —— 设置页「扩展组件（ruyi-toolbox）」一栏（每个组件一行：开关｜名字｜类型与状态，失败原因独占下一行）。
  一个组件都没登记时这一栏整块不渲染，所以没装 toolbox 的人逐像素不变。
算法自证：把 chat-shell.css 从 HEAD 检出重算 = a8d33ab6…，与被替换的旧值逐字相同；换回本刀的 CSS 再算得下面这个值。
132a(53 号文 §1):委托书带分段列表与气泡里折叠块的样式 —— 有意新增,重钉。
134 重钉（前值 b82c6821…）：零新增、零删除层，只在 `css/components/chat-composer.css` 首部加一族 .steer-delivery-mode
  —— 插话送法选择器（排队/立即打断）的下拉样式，主题令牌全走 var()。
算法自证：把 chat-composer.css 从 HEAD 检出重算 = b82c6821…，与被替换的旧值逐字相同；换回本刀的 CSS 再算得下面这个值。
133f 重钉（前值 c0d67eec…）：零新增、零删除层，只在 `css/components/chat-composer.css` 的 .composer-voice 一族里加两段 ——
  加载中态（[data-state="warming"]：主色 + 转圈 + 计时，转圈复用 compact-spin 关键帧）与它的减弱动效分支。主题令牌全走 var()/color-mix。
算法自证：在内存里把这两段抠掉（不碰磁盘）再算 = c0d67eec…，与上一行已钉的旧值逐字相同；换回本刀的 CSS 再算得下面这个值。
2026-09-22 重钉（前值 1fe033a3…）：两处有意改动 —— ① chat-narrative.css 新增 .mermaid-lightbox 一族
  （mermaid 大图全屏灯箱：滚轮缩放/拖拽平移/适应窗口，.mermaid-view 加 cursor:zoom-in）；
  ② 委托书横幅退役：chat-shell.css 删 .thread-commission 全族与 ruyi-reveal-flash/is-revealed（保留
  .brief-fence 折叠块样式），workbench.css 主视图状态机摘掉 #threadCommission 选择器。主题令牌全走 var()/color-mix。
算法自证：把 chat-narrative/chat-shell/workbench 三份 CSS 从 HEAD 检出重算 = 1fe033a3…，与被替换的旧值逐字相同；
  换回本刀的 CSS 再算得下面这个值。
135 续钉（前值 cd3a9d41…）：只在载荷末尾新增一层 css/views/prompt-dock.css（「等你处理」队列小窗）。
算法自证：从本刀的载荷末尾抠掉这一层（换行 + 其去首行正文）重算 = cd3a9d41…，与被替换的旧值逐字相同；
整份再算得下面这个值。
135c 续钉(前值 ac796a20…):只在载荷末尾新增一层 css/views/background-tray.css(线程内后台任务条)。
算法自证同上:抠掉这一层重算 = 前值,逐字相同。
2026-09-24 重钉(前值 abe014de…):零新增、零删除层,只改 `css/views/prompt-dock.css` —— 删掉
  `:root[data-shell-mode="steward"] .prompt-dock { display: none; }` 那一条并改头注(用户要求「等你处理」小窗
  管家视角里也看得到)。
算法自证:把 prompt-dock.css 换回 HEAD 重算 = abe014de…,与被替换的旧值逐字相同;换回本刀的 CSS 再算得下面这个值。
2026-09-24 W4 续钉（前值即上面那个 2a787f60…；用户：「右边的线程永远收不起来……打开线程点击了会像没有反应一样」）：
**零新增、零删除层**（分组表一个字节没动），只改了两个既有层 ——
  ① `css/views/steward-shell.css`：右栏收起态的列宽（`:has(> .steward-side[data-collapsed="1"])` →
     `--steward-strip-w` 44px，只在 `@container frame (min-width: 1181px)` 那一档 —— 与 layout.css §7.3
     的 ≤1180 抽屉带是同一条线的两面）；头部下沿多留一档（--sp-2 → --sp-3）、名字与状态行补 2px 行距。
  ② `css/views/steward-board.css`：右栏栏头开关（.steward-side-bar／.steward-side-toggle）、收起态的窄条
     （.steward-side-strip 一族：[hidden] 守卫、两枚 run／you 计数徽标、「有新动静」的鎏金点）、
     `[data-collapsed="1"]` 收起态（同一档容器查询里）、docked 抽屉 padding-top 收一档；
     117g 返回带那一族（.steward-return-*）随 121-K5 退役后零消费方，整族删除，位置由工作台线程头上的
     「回到管家」（.thread-head .th-steward .th-back-steward，鎏金描边小胶囊）接手；reduced-motion 关闭清单
     换成这两枚新钮。
算法自证（同一条拦截法）：拦 fs.readFileSync 让本文件自己的 readLayerPayload() 去读 HEAD（`f8aecfcf`）的
git blob，同一份代码换数据源 —— 算得 2a787f60…，与被替换的旧值【逐字相同】；再按工作树算得下面这个值。
反向验证：把 .steward-side-strip 的 [hidden] 守卫删掉 → frontend-domains D51 与 live-full-text F3 双红。
137x 重钉(前值 92571d5b…＝上一条 W4 续钉,W5「线程视图三处体验」)：零新增、零删除层，三处有意改动 ——
  ① `css/states/chat-live.css` 顶部新增 `.message.live-turn .msg-main::before` 一条规则：运行中回合
    左下角的呼吸小圆点，挂在既有 .live-turn 类上，复用文件内已有的 breathe 关键帧；
  ② `css/views/steward-board.css` 的 `.steward-board-thread-head` 只加一段说明注释（flex-wrap 保留
    不动，理由写在注释里），`.rail-task-count`/`.steward-board-meta` 各加
    `font-variant-numeric: tabular-nums`（`.steward-board-meta` 再加 `white-space: nowrap`）；
  ③ 同文件 `.steward-board-sub` 加一条 `transition: opacity` 并新增 `.steward-board-sub.is-updating`
    （工具名换挡时的短促淡入淡出，行本身不再随每次工具调用插删）。
算法自证：W5 分支上把三个文件换回 f8aecfcf 重算 = 2a787f60…（W4 之前的基线）；合进 wave137 后在 W4 之上重算，与被替换的旧值逐字相同；换回本刀的 CSS 再算得下面这个值。
W6 设置重组重钉(前值 2a787f60…):零新增、零删除层,只改两个既有层 ——
  ① `css/views/settings.css`:公用页分段 .settings-section(与管家页 .steward-settings-group 同一个样子)＋段内小标题
     .settings-minor-head、「模型分配」表 .model-assign-*(一行 = 说明 ＋ 服务商/模型两枚下拉,≤640px 收成一栏)、
     服务商保存条 .prov-savebar(有没存的改动时亮起)与导航「服务商」页签上的未存小圆点;头注补一句事实;
  ② `css/themes/ui-modes.css`:「MCP 运维」页签随合并退役,那一条隐藏选择器删掉;「工具与集成」组里有简易可见的
     「联网搜索」,整组隐藏那一条删掉;新增 `.settings-expert-only` 在简易模式收起(公用页里开发者向的那几行)。
  主题令牌全走 var()/color-mix,零硬编码色,零新增动效。
算法自证:把这两份 CSS 换回 HEAD(拦截 fs.readFileSync 让本文件自己的 readLayerPayload() 读 HEAD 版本)重算
= 2a787f60…,与被替换的旧值逐字相同(先自证再替换);换回本刀的 CSS 再算得下面这个值。
反向:改 CSS 之后、重钉之前 frontend-domains D51 与 live-full-text F3 双红(本刀快通道实测)。
wave137 合并:W6 的重钉建在 f8aecfcf 上;合进 wave137(已含 W4/W5 两次重钉)后按工作树整份重算得下面这个值。
W2 续钉(前值 2a787f60…):只在载荷末尾新增一层 css/views/migration.css(迁移中心区块 + 首启卡挂点),既有层零改动。
算法自证:不登记这一层(CSS_ROUTES 里去掉它)重算 = 2a787f60…,与被替换的旧值逐字相同;登记后整份再算得下面这个值。
wave137 合并:W2 的续钉建在 f8aecfcf 上(新增 migration.css 层);合进 wave137(已含 W4/W5/W6 三次重钉)后按工作树整份重算得下面这个值。
W4b 重钉（前值即上面那个 7d456339…；用户 2026-09-25「重新设计管家界面」第二轮 —— 视觉与信息层级）：
**零新增、零删除层**（分组表一个字节没动），改了六个既有层：
  ① `css/layout.css`：顶栏新增 ≤640／≤480 两档容器查询（三格改 auto｜1fr｜auto；分段钮与盾牌只留字形、
     状态胶囊收起）—— 390px 下分段钮与右侧按钮重叠（走查⑧）；
  ② `css/views/steward-shell.css`：中栏读宽 880 → `--steward-col-w: 720px`（两态同一条居中列，走查③）；
     quiet 态输入行 200px 就与「@」同行；
  ③ `css/views/steward-avatar.css`：`.steward-presence-text::before` 那颗点整族退役（头像搬进对话流后
     兄弟选择器永远选不中、恒灰，与 #stewardPresenceDot 并排成「• • 空闲」，走查⑤）；
  ④ `css/views/steward-conversation.css`：递送 chip 的 `.is-quiet` 皮与 `.steward-target-at`（走查⑥）；
  ⑤ `css/views/steward-drawer.css`：标题 :focus-visible 不画环（走查①）、`.steward-drawer-tabs[hidden]`、
     元信息一行的「·」分隔与 user 来源不画、is-default 的 chip 收成无边小字、`.steward-drawer-say`
     （输入框＋圆形发送键）（走查④⑦）；
  ⑥ `css/views/steward-board.css`：紧凑密度收掉与组头重复的五态药丸与 user 来源（走查②）。
算法自证：改动落盘之前先用拦截法（把 readFileSync 换成 `git show HEAD:<path>` 再跑本文件自己的
readLayerPayload()）按【本分支起点 HEAD】重算，得到的值与上面那个前值逐字相同（自证通过）；随后按工作区
重算得到下面这个值，提交后 HEAD 即工作区（32 号文 §4 纪律 4）。反向验证：删掉 steward-drawer.css 里
`.steward-drawer-title:focus-visible` 那一行 → 本值与实算不符，frontend-domains D51 与 live-full-text F3 双红。
137 集成续钉(前值 b3ac6fd5…＝W4b):零新增、零删除层,只在 `css/views/steward-shell.css` 加一条 ≤480px 媒体查询 ——
  管家输入行录音/预热态让出「+」(W4b 让「@」与输入行同行后,390px 录音态输入框被挤到 106px,composer-voice.browser G5 红)。
算法自证:把 steward-shell.css 换回 HEAD 重算 = b3ac6fd5…,与被替换的旧值逐字相同;换回本刀的 CSS 再算得下面这个值。
W8 重钉(前值 7e223312…＝137 集成续钉):零新增、零删除层,只改 `css/views/migration.css` 一层 ——
  迁移中心技能组「复制到如意」:状态 chip 选择器表加 copied(accent)与 copy-edited / conflict(gold),
  新增 `.migration-skill-result`(复制结果就地显示,纵向排版)。颜色全走既有 token,零新增动效。
算法自证:拦截 fs.readFileSync 让本文件自己的 readLayerPayload() 读 `git show HEAD:<css>` 重算 = 7e223312…,
与被替换的旧值逐字相同(先自证再替换);按工作区重算得下面这个值。
体验走查 A 批重钉(前值 5230d0fe…＝W8 重钉):零新增、零删除层,只在两层末尾加规则 ——
  ① `css/states/chat-live.css`:「本轮变更」卡刷新后画的「已撤销」是状态不是按钮(span 不给手形)、已撤销那一行
     路径与 op 淡出加删除线(#14);② `css/components/onboarding.css`:向导工作文件夹一步的选择器失败原因
     (--danger-fg)与手填路径一行(#8)。颜色全走既有 token,零新增动效。
算法自证:拦截 fs.readFileSync 让本文件自己的 readLayerPayload() 读 `git show HEAD:<css>` 重算 = 5230d0fe…,
与被替换的旧值逐字相同(先自证再替换);按工作区重算得下面这个值。
体验走查 B 批续钉(前值 5c61b291…＝A 批重钉):零新增、零删除层,只在 `css/components/onboarding.css` 末尾加一条
  `.onboard-wiz-warn`(工作文件夹＝整个用户目录时的醒目提示框,#7)。颜色走既有 warn 三件套 token,零新增动效。
算法自证:同上(HEAD 重算 = 5c61b291…,与被替换的旧值逐字相同),按工作区重算得下面这个值。
体验走查 D 批续钉(前值 35623679…＝B 批续钉):零新增、零删除层,改两层 ——
  ① `css/layout.css`:齿轮菜单里破坏性的「清理历史」前加一道分隔线(`.app-gear-sep`)、危险色(`.gear-danger`)(#21);
  ② `css/views/steward-conversation.css`:首跑示例常驻可见边框、字用正文色,长得像按钮(#19)。
算法自证:同上(HEAD 重算 = 35623679…,与被替换的旧值逐字相同),按工作区重算得下面这个值。
体验走查 #6 续钉(前值 79e72661…＝D 批续钉):零新增、零删除层,改一层 ——
  `css/views/steward-settings.css`:左栏入口打开的「只看这一块」(`#stab-steward[data-only]` 收起其余段落、
  `.steward-only-bar` 说明条 ＋「显示全部」)。颜色走既有 line/ink token,零新增动效。
算法自证:同上(HEAD 重算 = 79e72661…,与被替换的旧值逐字相同),按工作区重算得下面这个值。
体验走查 #5 续钉(前值 b8f38cb4…＝#6 续钉):零新增、零删除层,改一层 ——
  `css/views/chat-narrative.css`:对话里待决权限卡就地的「允许／拒绝」按钮行(`.narrative-perm-actions`)。
算法自证:同上(HEAD 重算 = b8f38cb4…,与被替换的旧值逐字相同),按工作区重算得下面这个值。
走查 U13 续钉(前值 22f8eb52…＝体验走查 #5 续钉):零新增、零删除层,改一层 ——
  `css/components/tool-pane.css`:提示条 `.toast-tray` 点击穿透(pointer-events:none),管家视角下改到中栏输入框上方居中
  (修前「引导完成」那条压着右栏底部的「停止」)。
算法自证:同上(HEAD 重算 = 22f8eb52…,与被替换的旧值逐字相同),按工作区重算得下面这个值。
走查 U17 续钉(前值 3afc1cb2…＝走查 U13 续钉):零新增、零删除层,改一层 ——
  `css/layout.css`:980px 图标栏每行只留居中那一颗色点 —— 收起行头 8px 小点(`.steward-tcard-dot`)与行尾「⋯」。
算法自证:同上(HEAD 重算 = 3afc1cb2…,与被替换的旧值逐字相同),按工作区重算得下面这个值。
N11 续钉(前值 62741739…＝走查 U17 续钉):零新增、零删除层,改一层 ——
  `css/states/chat-live.css`:工具结果富渲染(`.tc-result-rich` / `.tc-res-meta` / `.tc-res-block` / `.tc-res-text` /
  `.tc-res-more`):多行 stdout/stderr 画成真文本块、超 40 行折叠、截图缩略图复用既有 `.tool-image`。颜色全走既有 token,零新增动效。
算法自证:把 chat-live.css 换回 HEAD 重算 = 62741739…,与被替换的旧值逐字相同(先自证再替换);按工作区重算得下面这个值。
2026-10 设置补全续钉(前值 8ace18e5…＝N11 续钉):零新增、零删除层,改两层 ——
  `css/views/settings.css`:设置弹窗定高实底、每段同一张卡(.settings-section／.steward-settings-group／运行时画进来的
  迁移中心、语音识别、扩展组件)、设置目录的行与拨钮(.setcat-*)、锚点条吸顶、按钮一种口径、工作区权限不再横向溢出;
  服务商卡片补字段(思考强度、语音转写地址、子代理模型、Anthropic 三项)与 Agent 角色色块。
  `css/themes/ui-modes.css`:删掉简易模式藏设置页签与 .settings-expert-only 的两条(设置页不再按界面模式收敛)。
算法自证:把两层换回 master(dbe2b228)重算 = 8ace18e5…,与被替换的旧值逐字相同(先自证再替换);按工作区重算得下面这个值。
  同批续钉(前值 80e7178d…):并入「技能与模板」页那一段(settings.css 末尾,规则限定在 #stab-skills 内)。
  算法自证:换回合并前的 HEAD 重算 = 80e7178d…,逐字相同。
59 号文语音词库续钉(前值 45ad3f9e…＝2026-10 设置补全同批续钉):零新增、零删除层,改两层 ——
  `css/views/chat-shell.css`:设置页「语音输入」下的语音词库一块(`.asr-lexicon-*`:等宽文本框、保存钮与计数一行、
  内置表开关、只读的内置表)。颜色走既有 line/muted token,字号走 --fs-sm/--fs-xs,零新增动效。
  `css/views/settings.css`:「运行时画进来的三块也穿同一张卡」那条选择器添一个 `.asr-lexicon`(三块 → 四块)。
算法自证:把两层换回 HEAD 重算 = 45ad3f9e…,与被替换的旧值逐字相同(先自证再替换);按工作区重算得下面这个值。
59 号文 §6 从修改里学续钉(前值 b0b677a3…＝59 号文语音词库续钉):零新增、零删除层,改一层 ——
  `css/views/chat-shell.css`:语音词库卡多了一个开关(「从我的修改里学」),两个开关共用一条 `.asr-lexicon-toggle`
  (原 `.asr-lexicon-base` 的两条规则改名合并;内置表那一行仍带 `.asr-lexicon-base` 这个类名给测试与读屏定位)。规则内容零改动。
算法自证:拦截 fs.readFileSync 让本文件自己的 readLayerPayload() 读 `git show HEAD:<css>` 重算 = b0b677a3…,与被替换的旧值
逐字相同(先自证再替换);按工作区重算得下面这个值。
2026-10 词库框光标续钉(前值 6e88cdc0…＝59 号文 §6 从修改里学续钉):零新增、零删除层,改一层 ——
  `css/views/chat-shell.css`:`.asr-lexicon-text` 添一条 cursor —— 自带白描边的深色 I 形光标(SVG data URI,退回系统 text)。
  用户实报在设置弹窗的白底大框里系统反色 I 形光标被画成白色、看不见。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show HEAD:<chat-shell.css>` 重算 = 6e88cdc0…,与被替换的旧值
逐字相同(先自证再替换);按工作区重算得下面这个值。
2026-10 全自动档回界面续钉(前值 cdcc8edd…＝2026-10 词库框光标续钉):零新增、零删除层,改一层 ——
  `css/views/steward-settings.css`:bypass(全自动)回到权限档位表 —— 盾牌 `[data-permission="bypass"]` 用警示色
  (--danger-fg/--danger-soft/--danger),盾牌菜单与线程 chip 菜单里那一项的档名同色。颜色全走既有 token,零新增动效。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show HEAD:<css>` 重算 = cdcc8edd…,与被替换的旧值
逐字相同(先自证再替换);按工作区重算得下面这个值。
2026-10 chip 菜单往上翻续钉(前值 16c9bd86…＝2026-10 全自动档回界面续钉):零新增、零删除层,改一层 ——
  `css/views/steward-drawer.css`:`.steward-chip-menu.is-flip-up`(top:auto / bottom:100% / 上下外边距互换)。权限菜单五档之后
  更高,左栏靠下那几行的菜单被线程列表(滚动容器)裁掉、底下的口袋叠上来(walkthrough-round1.browser E4,CI 实测);
  js/steward-chips.js 的 placeChipMenu 判「下面放不下、上面更宽敞」才加这个类。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show HEAD:<css>` 重算 = 16c9bd86…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。
2026-10 mermaid 图表配色续钉(前值 5e1ed875…＝2026-10 chip 菜单往上翻续钉):零新增、零删除层,改两层 ——
  `css/views/chat-narrative.css`:mermaid 灯箱 —— 幕布从 `--glass-bg-3`(浅色下 46% 白毛玻璃)换成两套主题都压暗的
  `--viewer-scrim`;`.mermaid-lightbox-stage` 加实底卡片(`--panel-2` 底、`--line-2` 描边、圆角、投影;内边距由 JS 写)。
  用户实报浅色下点开放大后光标糊在发白的背景与透明底图里、看不见。
  `css/themes/color-schemes.css`:两套主题各加一个 `--viewer-scrim`(暗 rgba(8,12,20,.78) / 亮 rgba(20,28,44,.62))。
  其余规则零改动;图本身的配色在 js/mermaid-runtime.js 的色板里(mermaid 只认十六进制,不走 CSS 变量)。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show 366ffa5:<两层>` 重算 = 5e1ed875…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。
2026-10 mermaid 五路走查续钉(前值 331a296d…＝2026-10 mermaid 图表配色续钉):零新增、零删除层,改一层 ——
  `css/views/chat-narrative.css`:`.mermaid-view svg` / `.mermaid-lightbox-stage svg` 收窄成子选择器 `> svg`
  (修前 height:auto 也落在架构图 / 流程图图标那层嵌套 <svg> 上,计算高度撑成整图高、图标整排错位);
  新增 `.mermaid-hint-detail`(回落提示下面那行解析器原话:等宽字、长行可断)。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show HEAD:<chat-narrative.css>` 重算 = 331a296d…,与被替换的旧值
逐字相同(先自证再替换);按工作区重算得下面这个值。
61 号文 C3 记忆批量卡续钉(前值 18e23fa1…＝2026-10 mermaid 五路走查续钉):零新增、零删除层,改一层 ——
  `css/states/chat-live.css`:记忆候选卡下面加批量卡的几条(`.memory-proposal-items` / `-item` / `-item-head` / `-pick` /
  `-body` / `-body-text`):每条一行、行间细分隔线,勾选框与名称同一行,正文收在 <details> 里(限高可滚)。
  颜色全走既有 token / color-mix,零新增动效;单条卡的规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show HEAD:<chat-live.css>` 重算 = 18e23fa1…,与被替换的旧值
逐字相同(先自证再替换);按工作区重算得下面这个值。
2026-10 3.0 收口走查第一波续钉(前值 ecad3e8f…＝61 号文 C3 记忆批量卡续钉):零新增、零删除层,真浏览器走查的布局修复改八层 ——
  `css/views/steward-shell.css`:≤1180 容器查询里补一条与基础规则同选择器的「右栏不占列」(修前特异度输掉,1024 宽中栏 364px＋392px 死列);
  `css/views/chat-shell.css`:线程头管家条可收(flex 0 4 auto)、线程名基准 10em(英文下线程名被挤成 0);
  `css/components/chat-primitives.css` / `css/components/onboarding.css`:拖放区按钮 white-space:normal、向导说明 overflow-wrap:anywhere、
  向导当前步与手册语言钮文字改 --link;`css/views/settings.css`:设置导航当前项文字改 --link(暗色 accent 3.0:1);
  `css/views/steward-settings.css`:星期勾选 / 筛选标签里的 input/select 不吃 width:100%;`css/views/workspace.css`:审计时间线类型名可收;
  `css/views/chat-narrative.css`:markdown 表格单元格 min-width 4.5em;`css/base.css`:复选框 / 单选框 :focus-visible 实线焦点环;
  `css/layout.css`:齿轮菜单里的能力矩阵去掉胶囊边框底色。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show 9bbe566:<css>` 重算 = ecad3e8f…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。
2026-10 3.0 收口走查第一波 · 杂项续钉(前值 c9f20392…＝收口走查第一波续钉):零新增、零删除层,改两层 ——
  `css/views/workspace.css`:文件树文件行的 @ 钮不再吃 button 的 min-height / .tool-section 的 margin(文件行 42px → 22px,与目录行齐),
  新增 `.ftree-main`(文件行可聚焦主体)与 @ 钮 :focus-visible / 行 :focus-within 时可见;
  `css/views/settings.css`:竖排设置导航允许长英文标签折行、导航列不出横向滚动条,≤640px 横排仍 nowrap。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show 9f22cb4:<css>` 重算 = c9f20392…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。
2026-10 3.0 收口走查第一波 · 聊天区续钉(前值 8c959d30…＝2026-10 3.0 收口走查第一波 · 杂项续钉):零新增、零删除层,改两层 ——
  `css/components/chat-composer.css`:附件胶囊的「上传中」占位(`.attachment-pill.uploading`:没有 × 钮,右内边距补齐、半透明斜体);
  `css/components/chat-primitives.css`:附件大图查看器的暗幕打开时接焦点(Esc / 焦点归还),暗幕本身不画焦点框。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show ce7210c:<css>` 重算 = 8c959d30…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。
2026-10 3.0 收口走查 · 记忆作用域续钉(前值 33d8aa55…＝2026-10 3.0 收口走查第一波 · 聊天区续钉):零新增、零删除层,改一层 ——
  `css/states/chat-live.css`:记忆候选卡补作用域选择与说明(`.memory-proposal-scope` / `-scope-note`)、批量卡每条的选项行与「加入核心」开关(`.memory-proposal-opts` / `.memory-proposal-core` 及其 `[aria-pressed]` 态)。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show 77751c2:<css>` 重算 = 33d8aa55…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。

2026-10 3.0 收口走查第二波 · 前端续钉(前值 eb011087…＝2026-10 3.0 收口走查 · 记忆作用域续钉):零新增、零删除层,改四层 ——
  `css/views/chat-shell.css`:线程头钉回 flex-wrap:nowrap 并做 container: thhead / inline-size,按线程头自身宽度分档收起管家话与开关文字(中英各一套阈值,<460px 管家条独占一行);`.topbar-title` 最小宽 6em。
  `css/components/chat-composer.css`:回合进行中胶囊允许折行,输入框以 14em 为基、8em 为底,下拉定宽 8em。
  `css/views/settings.css`:`.settings-nav-label` 允许折行。
  `css/views/steward-board.css`:左栏行「⋯」出流定位,悬停时右端时间 visibility:hidden 不再改行高;hover:none 仍流内常显。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show a77a57e:<css>` 重算 = eb011087…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。

2026-10 3.0 收口走查第三波 · 界面续钉(前值 503807bf…＝2026-10 3.0 收口走查第二波 · 前端续钉):零新增、零删除层,改八层 ——
  `css/layout.css`:顶栏改三列(1fr / auto / max-content),窄档收状态胶囊;抽屉关着时 visibility:hidden(不进 Tab 序、不漏阴影)。
  `css/views/steward-settings.css`:权限档菜单限宽、选项可换行,≤640 改顶栏下方全宽;定时任务表单与星期块的 [hidden] 补 display:none。
  `css/views/steward-board.css`:左栏行标题限宽,「等你放行」胶囊限高省略。
  `css/views/settings.css`:窄屏页签自适应宽度,不再互相叠印。
  `css/states/chat-live.css`:子代理卡头允许换行、标题保底 6em。
  `css/themes/ui-modes.css`:简洁模式工具卡动词不换行。
  `css/views/chat-shell.css`:上下文电量条可收缩;线程头 chip 值在线程头 ≥400 宽时保底 2em,英文窄档标签可换行。
  `css/views/workbench.css`:配合线程头窄档的小调整。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show 3d9067f:<css>` 重算 = 503807bf…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。

2026-10 3.0 收口 · 工作文件夹选择器续钉(前值 ae8f54cb…＝2026-10 3.0 收口走查第三波 · 界面续钉):零新增、零删除层,改一层 ——
  `css/views/workspace.css`:顶栏工作文件夹弹层重做 —— 「浏览文件夹」主按钮(两行:标题 + 说明,可折行)、常用 / 最近每行「图标 + 名字 + 完整路径」
  (`.wp-fav-main` / `-text` / `-nameline` / `-path`(rtl 左省略 + bdi)/ `-badge` / `-icon`)、行尾图标按钮悬停或 focus-within 显出、`.wp-recent-list`、
  就地错误行 `.wp-pop-err` 与输入框 `[aria-invalid]` 态;删去 `.wp-fav-rank`。其余规则零改动。
算法自证:拦截 fs.readFileSync 让 readLayerPayload() 读 `git show 620d76b:<css>` 重算 = ae8f54cb…,与被替换的旧值逐字相同
(先自证再替换);按工作区重算得下面这个值。

2026-10 班组体验走查续钉（前值 76316e75…）：workbench.css 新增概览、角色优先、容器响应式详情及窄屏用量布局；tool-pane.css 保持分类可见、统一标题与按钮间距、显示关闭入口；workbench.css 补历史选择与抽屉网格定位；workspace.css 将审计摘要独立成行。
算法自证：readLayerPayload 读取 git show HEAD 各层得 76316e7541ef3085246d01c76fb3201359dee9aec3e0a2de5315cdcf895f2193，与旧锁一致。
反向验证：仅在读文件时注入错误的 .wb-node opacity，D51 与 F3 均变红；磁盘样式未修改。

2026-10 AI 工作精简续钉（前值 29a7e758…）：workspace.css 新增模板与运行详情折叠入口样式，当前进度可换行，运行列表使用工具箱的单一滚动区域。
算法自证：readLayerPayload 读本轮改动前的 CSS 快照重算 = 29a7e758ddf3d119394c7f9f740c3d3dd9701e42ddb6e0aa7b3a667b952125da，与旧锁逐字相同。
反向验证：内存注入错误样式后 D51/F3 均失败；实际 CSS 文件未改坏。
2026-10 62号运行故障与读取质量续钉（前值 e8b78800…）：仅workbench.css增加两视图共享紧凑故障/读取质量横幅，复用主题token和折行，不改布局骨架。
算法自证：readLayerPayload读取git show HEAD各层得e8b7880080aa4fe5ee0b7d97bfe60457039ef070649e76fba83055af3b56a67c，与旧锁一致。
反向验证：内存注入错误CSS后D51与F3失败，磁盘样式未修改。
65: shared Steward read/fault notices use existing theme tokens and compact wrapping.
Prior HEAD layer payload self-check: 3f3d1fb3cb89fc04e07f91d2aade10958bc4d8935dcd6d93ce647c4101ac35bc; in-memory corrupt-layer probes must fail D51/F3.
66: compact external bot connection/inbox styles use existing typography and theme tokens.
Prior HEAD payload self-check: ef77e97b6ccffed3f9d89d2c09bbc67b32d49db39397649114f0898ccfb9a97d; corrupt-layer probes must fail D51/F3.
67: compact bot setup uses existing settings tokens, with explicit credential, pairing and authorization steps.
Prior HEAD payload self-check: e82f59d0cbf970fa8b94263409d8cf83bdfeea29bb9682ec19e6c00b17b69daa; corrupt-layer probes must fail D51/F3.

73 交付和修订续钉（前值 0256a4ea…）：steward-conversation.css 增加就近文件、检查与修订入口，沿用主题与字体。
算法自证：git show HEAD 各层得 0256a4eaa3dfd4cce8fca6187b15516dfdb03f1cbfbbe3e1a08d99d4041e4097，与旧锁一致。
反向验证：内存注入错误 CSS，D51/F3 均失败；磁盘样式未改坏。

74 事项待决：新增可折叠的逐项决定清单，保留来源、原参数和独立回执。
HEAD 各层自证旧哈希 9b0c698c8c1e74f8621af3703e5ba23301b870c4a3824ee52db5d7ac53ab476e；内存损坏 CSS 后 D51/F3 均失败。

75 设置回执：沿用设置字体，实际值和作用域换行，撤销结果就近显示。
HEAD 各层自证旧哈希 041f6543ce6d7d99c6612039737ff22732f5f50591de18b8e6ffda63bb059328；内存损坏 CSS 后 D51/F3 均失败。
31qc 用户走测续钉：steward-conversation.css 全文主按钮、操作换行、消息适应列宽；steward-shell.css 读宽720→900。
HEAD CSS 自证 5a7668112606c17f86aa0a53dddda173c565e0dc3b84566645b2214acdc63614；反向损坏验证记录见 80 号验收补记。
交付阅读整理：收起降为次级、图表错误折叠、文件入口加粗；HEAD 旧载荷自证 8a38e356…3ba84。
3.1 隐私设置体验续钉（前值 118d4b57…）：仅 settings.css 增加已生效摘要、四档草稿、规则表单与不遮正文的 modal footer，隐私入口复用既有更多菜单。
算法自证：仅用 git HEAD settings.css 替换内存读取后，载荷精确回到旧锁 118d4b57be0bb7f4e34257e4a72aa6aec9e6cb9f0b6e24e707702fe42ba1e6f7；其余层未改。
反向验证：内存注入错误 CSS 后 D51/F3 均失败；磁盘 CSS 未改，证据见 ux4/validation/static-rechecks。

用户反馈「本轮变更」折叠续钉（前值 b98aab33…）：仅 chat-live.css 新增六条隐藏正文、收起分隔线、原生按钮/焦点和箭头样式，默认仍展开。
算法自证：内存仅替换 HEAD chat-live.css 后精确回到旧锁 b98aab331819db3353d3feb1be5447a2b1f25821432199a9f25b2b34fa66ad04；其余层不变、不忽略。
反向验证：内存注入错误 CSS 后 D51/F3 均失败；实际产品 CSS 未修改，记录见 checks/ux-model-turn/34-css-lock-*。
M2-6b3: reviewed 12-line compact clipboard plaintext menu CSS; no other layer changes.
2026-10-23: 生成物并入本轮变更；chat-live.css 新增行内文件动作与窄屏换行，移除独立 chip 样式。
自证：只读 HEAD chat-live.css 时载荷精确回到 0990a6250d726cc0df5a0ac053ccd5ffeb8077af0db8663e31117772fb2f8fa3；内存损坏后 D51/F3 必须失败，磁盘 CSS 不改坏。

M3-3: append only scoped work-data panel settings rules; 1440/768/390 browser layout verified.

M4 explicit image regions original source pin a0b6f51682fbabc3a03352730206589f4a1f29819f993ebadb4ebf20c8a2111b; prior c5ebb proof remains in Git.
M4+8cca combined source pin 3709bb1f71a20235d5672d4b614fad142f51e5b3e520965d13875fde336e9dbf;8cca composer-only substitution restores 03dfe2f7a8aa5e4511c16016a0ae69dcb7016e102e1cef38732f27ef2f4a7c4b.

M4+committed-B2 composition20261030: only the accepted image editor composer CSS is added to8cca.
Exact in-memory replacement with8cca composer restores 03dfe2f7a8aa5e4511c16016a0ae69dcb7016e102e1cef38732f27ef2f4a7c4b; no other CSS layer is replaced.

3.1 精简 P12 重钉(前值 3709bb1f…):仅 chat-shell.css 删去从未渲染的账本状态卡 .mission-card / -ok / -warn / -head / -body 五条规则及其说明注释
(missionStateCard 零调用点,随 6 个 i18n 键一起删除),其余各层逐字未动。算法自证:只把 chat-shell.css 的内存读取替回基线 ce9b329d
字节时精确复现 3709bb1f71a20235d5672d4b614fad142f51e5b3e520965d13875fde336e9dbf;反向检查:内存里改坏 .mission-bar-list li .mb-text 一条规则得到不同摘要,D51/F3 当场拒绝。
M5-B1 投递管理续钉（前值 05fe9874…）：仅 steward-settings.css 追加十行局部样式及分隔空行，布局、窄屏事实列和键盘焦点已实测。
算法自证：仅把该层内存读取替回 HEAD 后精确恢复完整旧锁 05fe987494504fcccdb60676bf0988850c5f702fea9b5861c5fad9570af970ec；其他所有层逐字保留。
反向检查由原 D51/F3 对内存损坏规则执行，实际样式文件不改坏，记录见本批投递管理证据。
M5 retention: steward-settings.css adds three scoped rules for wrapping and narrow layouts.
In-memory HEAD substitution restores 68f1ea1b7b4188b41332f49a23a08900a4f6e50ce6f765239692bab5f8493ee6; D51/F3 in-memory corruption controls reject.
M5 W/T: workbench.css adds only seven scoped thread-relay rules already exercised by the two fresh relay browser journeys.
In-memory HEAD substitution restores 0aef5a1e1e0ffd850215d10d248a4730eb3067850b962d86ae0d3ecdcd70dca6; original D51/F3 assertions reject a one-rule in-memory mutation.
```
M5 W/T: workbench.css adds only seven scoped thread-relay rules already exercised by the two fresh relay browser journeys.
In-memory HEAD substitution restores 0aef5a1e1e0ffd850215d10d248a4730eb3067850b962d86ae0d3ecdcd70dca6; original D51/F3 assertions reject a one-rule in-memory mutation.
151 阶段 1 批 1D 续钉(前值 567eb433…):chat-composer.css 追加维护期输入框说明条两条规则(U3)、chat-live.css 追加记忆尾标六条规则(U4)、
settings.css 追加「需要重启如意」一条规则(U3)、tool-pane.css 的 .toast 一条规则改为 max-width:min(340px,100vw-36px) 并加 overflow-wrap/max-height(U3 toast 溢出)。
算法自证:四层内存读取替回 HEAD 字节时精确复现 567eb433e320bb76d43488dd401ce3de4d983130b6a4b8e6c3332f951f09bb2f;反向检查:内存里改坏 .memory-check-badge 一条规则得到不同摘要。
若同阶段其他批也改 CSS,由主会话合并后统一重钉。
151 阶段 1 批 1E 续钉(前值 716d1eee…):仅 steward-conversation.css 追加一条规则 `.steward-composer > .maintenance-composer-notice`
(管家胶囊里的维护期说明条整行独占、圆角收进胶囊;复审建议 4),其余各层逐字未动。算法自证:只把 steward-conversation.css 的内存读取
替回 HEAD 字节时精确复现 716d1eeeab9d05cf3382b100cabe1a8ac192510baf403f822a67a8eba280bf3f;反向检查:内存里把该规则 flex 改成 1 1 99% 得到不同摘要。
151 阶段 3B 续钉(前值 683c4dc9…):仅 settings.css 追加三条规则(.work-data-confirm 启用加密二次确认、其 ul 与 .work-data-blockers 列表缩进、确认段内按钮行间距;150 W14)。
算法自证:只把 settings.css 的内存读取替回 HEAD 字节时精确复现 683c4dc9bed7f2b60ccc9f63a0e231e7cd0c0c68e62210c778f7bb3c56a30e88;反向检查:内存里把 .work-data-confirm 的 display:grid 改成 flex 得到不同摘要。
若同阶段其他批也改 CSS,由主会话合并后统一重钉。
151 阶段 4 批 4C 续钉(前值 9dea71e9…):三层只追加规则、未改既有规则 —— steward-shell.css 首屏定形闸 [data-boot] 一组(150 U8:头部/对话流/右栏定形前 visibility:hidden、1.5 s 延时动画兜底、减少动效时不设闸、定形期间栅格不过渡)；
settings.css 的 .setcat-status 四条(150 U10 语义开关行的模型状态句)；tool-pane.css 的 .memory-search-note 一条(150 U7 搜索范围说明)。
算法自证:只把这三层的内存读取替回 HEAD 字节时精确复现 9dea71e9220cc7e2a39d093371e78d8cd82b85493ba772349750c05055521a10;反向检查:内存里改坏一条规则即得不同摘要(D51/F3 当场红)。
若同阶段其他批也改 CSS,由主会话合并后统一重钉。
151 阶段 4A 续钉(前值 37ea6107…,即 4C 合入后的值):仅 views/steward-board.css 追加三条规则(.rail-search-match 命中方式小标与其
semantic/both 两色;150 U5),其余各层逐字未动。算法自证:只把 steward-board.css 的内存读取替回 HEAD 字节时精确复现
37ea6107742af0d613e3f6ece9891c89030c75aef079d7878acf70a5e6ccb0d4;反向检查:锁值不符时 D51/F3 当场红(合并时以占位值实测)。

// 151 阶段 3G 续钉(前值 ae511101…,即 4A 合入后的值):仅 views/settings.css 追加规则、未改既有规则 —— .work-data-path 只读路径栏三条与
// .work-data-submit-reason(150 U13:只能用选择器填的栏不再像输入框、灰按钮说原因);.work-data-hygiene 数据根体检一组(区域/判定/隔离区列表、
// 预计结论条、只读回执;150 W3/W4)。算法自证:只把 views/settings.css 的内存读取替回 HEAD 字节时精确复现
// ae5111011bae4b50b96a633c0508aef12ece7c98e5d38600190748b6befc9149;反向检查:锁值不符时 D51/F3 当场红(合并时以占位值实测)。
// workbench.css 支持批量整理线程。chat-live.css 在窄卡片中将文件名与操作图标放在同一行。
// 两层替回 HEAD 字节得到 e2f2d65d1659ea59f666acacc1717d4b943ecfc82096007ec489f4272845d82c。改变窄卡片断点会得到不同摘要。
// SR8 窄框工具抽屉打开时，views/migration.css 暂时隐藏首启迁移卡。将该层换回修改前的字节可复现旧摘要
// c0b1faa74a18f20857bbb5937e74a8819532a37da674b6ca36fd642be2b604fd。将新规则中的 hidden 改为 visible 后，D51 与 F3 均报错。
// 3.1 RC 续钉(前值 d8e7d45a…):workspace.css 仅新增 .ar-blocking-reason，长冲突路径和拒绝原因可换行。
// 算法自证:代入 961369c5 的该层精确命中前值，改坏换行规则时 D51 与 F3 均拒绝。
// RC.10 (b333eae0) adds link menu styling, scopes link color to href, and contains scroll.
// Restoring the three changed layers from 80940dd5 reproduces 9bab46de…
// 参考素材播放器在 states/chat-live.css 增加窄屏工具栏、视频和循环选中态。恢复 HEAD 该层复现 6d25809e…。
// 改变播放器的高度上限会同时触发 D51 和 F3。
// 2026-12 走查 P1 续钉(前值 bc403167…):views/workspace.css 新增 .path-mid／.path-mid-head／.path-mid-tail(长路径中间省略,
// 设置页工作区清单与顶栏选择器弹层共用),.wp-fav-path 去掉 direction:rtl 与 bdi 那条。算法自证:只把该层替回 HEAD 字节精确复现
// 前值 bc4031677185b5f474aee1ae4c536d479dc336a1472edfd2e3ecda6dc46caeb5;反向:.path-mid-tail 的 flex 改成 0 1 auto 时 D51 与 F3 均红。
// 3.1 preview.4 续钉（前值 9931095d…）合并对话、工作区、工作台、隐私设置、管家会话与抽屉样式。
// 将各层替回 8156d8b5 精确复现前值，独立扰动管家待决样式时 D51 与 F3 均拒绝。
// HyperLink 项目视图 P0，views/hyperlink.css 增加候选审片与窄屏布局。移除该层得到 fb8ddd429 的 15fe41cc…。
// 将该分支新增的 views/chat-narrative.css 技能进度样式还原至 Preview 4 后复现前值 3864a6c6…。
// 单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 项目视图 P1，views/hyperlink.css 增加同步对比、选段、时间轴与重建计划的响应式布局。
// 将该层替回 3035acd4c 复现前值 992e6694…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 动作库，views/hyperlink.css 增加项目检索、帧数及支撑范围筛选与窄屏布局。
// 将该层替回 2f7d99588 复现前值 ffe20bb2…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 跨媒体对齐，views/hyperlink.css 增加字幕区间、偏移预估与锚点记录的窄屏换行样式。
// 将该层替回 bf494474d 复现前值 0bedcbfc…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 清单迁移，views/hyperlink.css 增加文件选择器和长素材引用的换行样式。
// 将该层替回 adeda31bc 复现前值 5b7542d4…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 交付前复核，views/hyperlink.css 增加候选标记、主动作导出和版本面板样式。
// 将该层替回 093990027 复现前值 13c68bb9…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 跨媒体编排，views/hyperlink.css 增加事件建议、动作位移对照和窄屏发布预览。
// 将该层替回 3f664c74b 复现前值 a0d7ecb0…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 本地动作库，views/hyperlink.css 增加候选分类、标签、收藏和组合检索样式。
// 将该层替回 b746e8633 复现前值 c6fa4812…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 生成前预检，views/hyperlink.css 增加只读预算设置、复用建议与窄屏提示。
// 将该层替回 cd1b8ff43 复现前值 11d399d8…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 人体证据，views/hyperlink.css 增加关节示意、支撑色带、空间提示与试用检查布局。
// 将该层替回 1f7ce152a 复现前值 0688cb8f…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 参考动作，views/hyperlink.css 调整预检选项、参考分项与窄屏提示。
// 将该层替回 b296633ec 复现前值 780ffe3d…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 限制生成用量，views/hyperlink.css 增加预检方案和只读上限的状态。
// 将该层替回 5d2fcb8ad 复现前值 e121f287…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 角色回读，views/hyperlink.css 补充逐帧量测和锁脚状态的自适应排列。
// 将该层替回 e4c0e388e 复现前值 1dc42f74…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 水平路线，views/hyperlink.css 增加关键点输入与自适应俯视图。
// 将该层替回 1e60a1d25 复现前值 ccfc06de…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 空库引导与窄屏 A/B 双卡同屏，views/hyperlink.css 允许长状态换行。
// 将该层替回 2e7b5eeb4 复现前值 8c4df26d…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 成套动作与按编号续查，views/hyperlink.css 增加模式切换、分项时长和窄屏结果列表。
// 将该层替回 63b653e28 复现前值 2ed4b7c9…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 窄屏成套预检，views/hyperlink.css 压缩行距，突出已选择的时长输入和底部操作。
// 将该层替回 9f3443604 复现前值 9b256598…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 连续镜头，views/hyperlink.css 增加分段顺序、手势、条件和窄屏列表。
// 将该层替回 9302e3cf2 复现前值 b2831d06…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 按片段规划连续镜头，views/hyperlink.css 在窄屏分行显示片段边界、动作和偏移。
// 将该层替回 37bc83338 复现前值 4b02de82…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。
// HyperLink 2.0 局部时间调整，views/hyperlink.css 保留原帧、输出帧与删除按钮的窄屏对齐。
// 将该层替回 cb03e3718 复现前值 5c4a3f58…。单独改变 .hl-dialog 视口上限，D51 和 F3 均拒绝。

// 移除 views/chat-narrative.css 的技能进度和排序控件样式。还原 RC12 该文件可复现 7a21765a…。
// 移除对话流预判目标之后更新 views/steward-conversation.css 与 views/steward-shell.css 的注释，规则没有改变。
// 将这两层替回 05dfffd16 复现前值 4d632c23…。单独改变 .steward-receipt 的间距，D51 和 F3 均拒绝。

// 新用户走查界面修复：css/layout.css（≤980 图标栏：线程标题钮改为只读屏收起而非 display:none、折叠分组的色点照常列出、读数提示收成一颗点）
// 与 css/views/chat-shell.css（任务条停更态、带按钮的提示条）。将这两层替回 HEAD 复现前值 eb27bf72…（算法自证已做）。D51 和 F3 均已按新值重钉。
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
3.2 一条线程：css/views/steward-drawer.css 加右栏的几页（.steward-drawer-pages / .steward-drawer-page），css/views/hyperlink.css 加 .hl-home（以前的文件夹、只能看）。其余规则未动。
将这些层替回 4d3d4892e 复现前值 e0a139fe…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
3.2 过程页：css/views/steward-drawer.css 加 .thread-transcript（工作台的消息行搬进窄栏），css/views/chat-shell.css 的 brief-fence 四条同时认它。其余规则未动。
将这些层替回 65a3fb1a3 复现前值 b5d0e3b3…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
3.2 合并：上面三条（设置页的备份卡片、右栏的几页、过程页）来自两条分支，合到一起后统一重钉一次。
3.2.1 提醒：views/quiet-card.css 在管家视角里不再藏整个挂点，只藏提醒以外的卡（到点的提醒两个视角都看得见）。其余层未动。
将该层替回 HEAD 复现前值 15c9b00f…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
3.2.1 提醒之二（合并后续钉，前值 8a37b6b7…）：views/quiet-card.css 让卡片避开输入框、四张起自己滚动；views/prompt-dock.css 改用同一个底边变量。其余层未动。
将这两层替回 b73c0bf05 复现前值（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
3.3 连接器提问（前值 15c9b00f…）：css/components/tool-pane.css 加 .ask-direct-*（服务的网页地址、密码类拒填、隐私保护二次确认），.ask-question-text 保留换行。其余层未动。
将该层替回 v3.2.0 复现前值 15c9b00f…（算法自证已做）。单独改坏一条规则，D51 和 F3 均拒绝。
