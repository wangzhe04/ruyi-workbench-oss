'use strict';
import { agentModels, enabledServices, modelName, serviceName } from './model-catalog.js';
import { providerForSelectedModel, providerModelChoices } from './model-protocol-selection.js';
import { providerDisplayLabel } from './provider-api-styles.js';

// 第117波 117d：快切 chip（权限／模型／引擎）。
//
// §8.6「每条线程一个『权限』chip，在看板行、抽屉、2.0 视窗顶栏三处是【同一控件】」——所以它住在
// 自己的模块里，而不是抽屉里：117d 抽屉、117g 的 2.0 顶栏、117h 的看板行各自 mount 一份实例，
// 读同一份数据、走同一条 PATCH，改哪里都是改会话本身（没有第二套状态）。
//
// 边界：
//   · 本模块是【唯一】改线程 permissionMode / engineRoute 的地方（抽屉不自己实现 PATCH）；
//   · 零 innerHTML（全部 createElement + textContent）；零 setInterval / setTimeout —— chip 不轮询，
//     数据由宿主（抽屉的刷新循环）用 setSession() 喂进来；
//   · 切「全自动」必须先出二次确认（§8.6 五条人话），确认后才带 confirm:true 发出；服务端
//     （13d PATCH /api/sessions/:id）还有同一道门，UI 弹没弹过窗它不信。
//   · 模型／引擎的候选来源【复用经典壳那一份】：Claude 侧是 state.status.models，provider 侧是
//     state.config.providers[].models（navigation-controls.js 的模型菜单读的就是这两处），不另写一份。

// ── 117j UX-F3/F4（§8.8 键盘可达）：Esc 逐层 ────────────────────────────────────────────
// 修前的两个毛病：
//   ① 抽屉与看板各挂了一处 document keydown 且各自 stopPropagation —— 抽屉开着时再打开一个
//      chip 菜单，Esc 关掉的是【抽屉】，菜单还在。谁先关取决于谁先注册，不是取决于谁在上面。
//   ② ※ 浮层与三个菜单（chip／盾牌／头像）的 Esc 要么挂在自己身上（焦点不在里面就收不到），
//      要么根本没有。
// 改成一个栈：浮层与菜单各自 push 自己的关闭器、关掉时 remove，由 steward-shell.js 那【一处】
// keydown 从栈顶往下关一层。抽屉与看板那两处 document keydown 保留不动 —— 它们天然是最底层，
// 而栈的监听【注册在它们之前】，所以「栈顶先关」自然成立：栈里有东西就关栈顶并 stopPropagation，
// 栈是空的才轮到抽屉／看板自己那一路。这样既拿到逐层语义，又不必动它们已被静态锁逐字钉住的形状。
// 32 号文 §4：模型行（button 骨架 / 当前项标记 / 标签→徽标→副行的落位）两壳共用 —— 2.0 顶栏那颗模型
// 弹层的每一行也从这里出。只 import 本域内相对路径（抽屉静态锁 B2 钉着本模块的 import 全是 './…'）。
import { buildModelMenuRow, MODEL_MENU_CLASSES } from './model-menu.js';
// 32 号文 §4（M1-b）：浮层原语（开／关／Esc／点外／定位／焦点归还／同一时刻只允许一个）两壳共用同一份，
// 住在 js/popover.js。本模块只从它取那套【开合】，并把 3.0 自己的 .steward-chip-menu 经 opts.layer 交给
// 它 —— 容器、类名、data-kind、role、[hidden] 与「就地在 .steward-chip-wrap 里」一个字不改。
import { popover, closePopover } from './popover.js';
import { apiErrorInfo, apiErrText } from './net.js';
import { createApiErrorPresenter } from './api-error-i18n.js';   // 走查 S-05：失败回执取人话（api() 抛的是整段 JSON／「Failed to fetch」），不再 String(error.message) 直落
import { privacyFailure } from './privacy-failure.js';
import { stewardSwitchesNow } from './steward-rights.js';
import { getLocale } from './i18n.js';
import { chatProviders, announceConfigChanged, elementById } from './util.js';   // 纯函数:只做语音的服务商不进引擎菜单；走查 P0：改了全局默认要广播「配置换新了」
// Agent CLI 的品牌名与「有哪几个 CLI」只问这一张登记表（ENGINEERING-SPEC §11.1；与 provider-settings.js 同源）。
import { agentCliMeta, agentCliRetired, agentCliShown, agentCliState, normalizeAgentCliType, offeredAgentCli, offeredAgentCliIds } from './agent-cli-registry.js';
import { modelStateOf, newTaskPatch, noteFirstChoice, threadRouteOf, unroutedRoute } from './model-choice.js';
// 33 号文 §4（M3-a）：确认类知识（§8.6 那五条文案键 + 「哪一档要二次确认」的判据数据）的
// 【唯一登记表】住在危险操作确认的共用件 js/confirm-panel.js。本模块只从那边取，再 re-export
// 维持 117d 起的公开面（settings 与经典壳仍从本模块 import 同名导出，拿到的是同一个数组对象）。
import { STEWARD_CONFIRM_KEYS, STEWARD_PERMISSION_CONFIRM_MODES, confirmSays, permissionConfirmSpec } from './confirm-panel.js';

// 复数:口径同 i18n.js 的 tCount(按当前语言的 Intl.PluralRules 在 `${key}.one` / `${key}.other` 里挑),
// 但文案函数用本模块注入的 t(单测的假壳靠它读 zh 目录)。英文「1 days ago / 1 turns」就是漏了这一步。
function tPlural(translate, key, count, params = {}) {
  const category = new Intl.PluralRules(getLocale()).select(Number(count));
  return translate(`${key}.${category === 'one' ? 'one' : 'other'}`, { ...params, count });
}

const escapeLayers = [];
export const stewardEscapeStack = Object.freeze({
  // 返回一个「注销自己」的函数（调用方存起来，关闭时调一次）。同一层重复 push 会得到两个独立句柄，
  // 但关闭器是幂等的（自己不开着就返回 false），所以多注册一次只是多问一句。
  // 117k：第二个参数 owns(node) = 「这次点击落在我自己身上吗」（菜单本体或触发它的那颗键）。
  // 给了它的层才参与「点别处就收回」；不给的层只有 Esc 关得掉（保守：宁可不关，不误关）。
  push(close, owns) {
    if (typeof close !== 'function') return () => {};
    const layer = { close, owns: typeof owns === 'function' ? owns : null };
    escapeLayers.push(layer);
    return () => {
      const index = escapeLayers.indexOf(layer);
      if (index >= 0) escapeLayers.splice(index, 1);
    };
  },
  // 从栈顶往下找第一个【真的关掉了什么】的层。关闭器返回 false = 「我现在没开着」，继续往下问；
  // 抛错也当没关掉（一个坏掉的浮层不该把 Esc 整条吃掉）。
  handleEscape() {
    for (let i = escapeLayers.length - 1; i >= 0; i -= 1) {
      let closed = false;
      try { closed = escapeLayers[i].close() !== false; } catch { closed = false; }
      if (closed) return true;
    }
    return false;
  },
  // 117k（用户要求：所有菜单点了界面别的地方都要自动收回）：从栈顶往下，把每一层「这次点击
  // 不属于我」的都关掉。判据抛错一律当【点在里面】—— 一个坏掉的判据可以让菜单关不掉，
  // 但绝不能让它把用户正在点的菜单关掉。close() 会把自己从栈里摘掉，所以只能【倒着】走。
  handleOutsideClick(node) {
    let closed = 0;
    for (let i = escapeLayers.length - 1; i >= 0; i -= 1) {
      const layer = escapeLayers[i];
      if (!layer || !layer.owns) continue;
      let inside = true;
      try { inside = layer.owns(node) === true; } catch { inside = true; }
      if (inside) continue;
      try { if (layer.close() !== false) closed += 1; } catch { /* 坏掉的浮层不吃掉这次点击 */ }
    }
    return closed;
  },
  size: () => escapeLayers.length,
});

// 2026-10：bypass（全自动）回到界面 —— 121-K5 拆掉经典壳 #permSelect 之后它只剩后端认、界面选不到，
// 已经是 bypass 的线程 chip 还显示成「跟随全局」。顺序按「线程自己能做的事」由少到多（与 06i 的 RANK 同序走向）。
export const STEWARD_PERMISSION_MODES = Object.freeze(['default', 'acceptEdits', 'plan', 'auto', 'bypass']);
// 「哪一档要二次确认」的判据数据与 §8.6 那五条文案键都不在本模块定义（下面那行 re-export）：
// 正身在 js/confirm-panel.js，这里只把同一个数组对象再导出一次，公开面与 117d 起一致。
export { STEWARD_CONFIRM_KEYS, STEWARD_PERMISSION_CONFIRM_MODES, permissionConfirmSpec };
// 117v-V2（27 号文 §11.16.2 V2 行；§11.16.5 经主会话裁决后的那一版）：切模型／引擎的那句说明摆在
// 哪两个菜单里。这句话是【无条件常显】的一句事实陈述，不接任何「在不在跑」的信号，理由三条：
//   ① 「下一回合生效、不打断正在跑的回合」在两种情形下都为真：在跑时它回答「会不会打断」，
//      不在跑时它同样准确（下一回合本来就是下一回合）。恒真的话没有理由依赖一个判断；
//   ② 本仓的活性判据【已知不可靠】，而且代码自己把这件事写在注释里 —— steward-drawer.js 的
//      renderLastSay 那段说明 isLive() 拿不到 resumable.live 就回落到五态，挂在提问上的回合
//      五态是 needs_you，于是恒判成不在跑。把一句本来无条件为真的话押在这种信号上，是拿一个
//      已知坏掉的判据去守它；
//   ③ chip 有三个宿主（抽屉、看板行、2.0 顶栏），看板行手里只有 GET /api/missions 的卡片
//      （连 engineRoute 都没有，见本文件 createQuickSwitchChips 的 hydrate 参数那段如实记）。
//      要让三面都判活性就得给 chip 喂第四种数据 —— 为一句恒真的话付这个代价不值。
// 事实本身（09-workflow 已核到行）：provider 在【回合入口】绑定，`for (let iter…)` 循环体内不再
// 重新取 config/provider，所以在跑的回合用旧模型跑完、新模型下一回合生效；13d 的 PATCH 只有
// 「会话级档位」与「切全自动要 confirm:true」两道门，没有「有活回合就拒」——切换不打断任何东西。
export const STEWARD_SWITCH_NOTE_KINDS = Object.freeze(['model', 'engine']);
export const STEWARD_SWITCH_NOTE_KEY = 'stewardShell.chips.switchTakesEffect';

// 121-K6a（34 号文 §13.8 K5 登记③）：本文件曾经导出的两个「切全自动要不要二次确认」判据函数
// （117j classic-1 立的）是给经典壳顶栏权限下拉（#permSelect）用的。121-K5 把那条下拉连同
// #permChip／#permSelect／四档单选卡一起删了（§3.2）——「切全自动要不要确认」如今只剩两个读点
// （顶栏盾牌「新任务默认」、线程头那枚 chip 的确认闸），两处判据都直接问 STEWARD_PERMISSION_
// CONFIRM_MODES／showPermissionConfirm（steward-settings.js），零处再调这两个函数，本刀整段删除
// （验收：仓内 `public/` 对它们的旧导出名零命中；测试文件里钉真值表的条目已改钉「不存在」——见
// steward-walkthrough.static.e2e.js F1）。STEWARD_PERMISSION_CONFIRM_MODES／STEWARD_CONFIRM_KEYS
// 两个常量仍有真实调用点，不动。

// 2026-10：chip 菜单往哪边展开。.steward-chip-menu 是就地浮层（popover 的 layer 模式，位置交给 CSS 的 top:100%），
// 2.0 那条路径的「底部放不下就翻上去」它从来没有 —— 权限菜单变成五档、带说明之后更高了，左栏靠下那几行的菜单
// 被线程列表这个滚动容器裁掉，底下「口袋」那一格叠在它上面（walkthrough-round1.browser 的 E4，CI 实测）。
// 判法：从菜单往上找第一层会裁切的祖先（overflow 不是 visible），连同视口一起取可见范围；往下放不下、
// 而上面空间比下面大，就加 .is-flip-up 往上展开；哪边都放不全时把高度收到那一侧的空间（菜单本来就能竖向滚动）。
// 只在打开 / 换内容时判一次，不跟滚动重定位（与 layer 模式「位置交给 CSS」的约定一致）。
const CHIP_MENU_EDGE = 8;
function chipMenuClipBounds(menu) {
  const view = globalThis.innerHeight || (menu.ownerDocument && menu.ownerDocument.documentElement.clientHeight) || 0;
  let top = 0;
  let bottom = view;
  const win = menu.ownerDocument && menu.ownerDocument.defaultView;
  for (let node = menu.parentElement; node && node !== menu.ownerDocument.body; node = node.parentElement) {
    let overflowY = 'visible';
    try { overflowY = win.getComputedStyle(node).overflowY; } catch { overflowY = 'visible'; }
    if (overflowY === 'visible') continue;
    const rect = node.getBoundingClientRect();
    top = Math.max(top, rect.top);
    bottom = Math.min(bottom, rect.bottom);
  }
  return { top, bottom };
}
function placeChipMenu(menu) {
  if (!menu || menu.hidden || typeof menu.getBoundingClientRect !== 'function') return;
  try {
    menu.classList.remove('is-flip-up');
    menu.style.maxHeight = '';
    // 量的是菜单真正的包含块（offsetParent：top:100% / bottom:100% 相对的那一层），不是外面那层 wrap ——
    // 左栏行里两者差着一截（实测 wrap 底 386、菜单顶 416），拿 wrap 量会把空间多算一截、照样被裁。
    const anchor = (menu.offsetParent || menu.parentElement || menu).getBoundingClientRect();
    const height = menu.getBoundingClientRect().height;
    const bounds = chipMenuClipBounds(menu);
    const below = bounds.bottom - anchor.bottom - CHIP_MENU_EDGE;
    const above = anchor.top - bounds.top - CHIP_MENU_EDGE;
    if (height <= below) return;
    const up = above > below;
    if (up) menu.classList.add('is-flip-up');
    const room = up ? above : below;
    if (height > room && room > 0) menu.style.maxHeight = Math.max(120, Math.floor(room)) + 'px';
  } catch { /* 量不出来就按 CSS 缺省往下展开 —— 与修前一致 */ }
}

// Going back to what new tasks have is a change of level like any other: when that asks less than the thread does now, and is one of the two that nobody comes to without a question, it is asked about, too.
// Returns the level to ask about, or ''. The program holds to the same (13d), and wants to be told which level the person saw.
export function followAsks(session, config) {
  const wide = STEWARD_PERMISSION_CONFIRM_MODES, level = from => wide.indexOf(String(from?.permissionMode || '')), goes = level(config);
  return session?.permissionMode && goes > level(session) ? wide[goes] : '';
}
// A level for new tasks is the level of every thread without one of its own (01e), and those may be on either kind of engine: Claude Code, or a service of one's own.
// newTasksSay: what is said beside it wherever it is chosen (the menu below the box, the steward's shield): whom it reaches, and what does not follow at once. Who has no Claude Code does not hear of it.
// otherKindSays: at "asks before risky steps" the two kinds do different things; the question speaks of the kind new tasks begin with, and this is the sentence about the other one.
const hasCliThread = (state, session = state?.currentSession) => activeCliRoute(threadRouteOf(session)) || state?.sessions?.some(row => row.usesClaudeCode);
const cliThere = (config, state, session) => hasCliThread(state, session)
  || agentCliShown(config) && (resolveEngineRoute(null, config).engine === 'agent' || agentCliState(config, state?.status, offeredAgentCli(config?.agentCliType)) !== 'missing');
export const together = sentences => sentences.filter(Boolean).join(getLocale() === 'en-US' ? ' ' : '');
export const newTasksSay = (config, state, session) => ['look.rights.everywhere.also', cliThere(config, state, session) && 'look.rights.everywhere.cli'].filter(Boolean);
export function otherKindSays(mode, config, state, session) {
  if (mode !== 'auto') return '';
  if (resolveEngineRoute(null, config).engine === 'agent') return chatProviders(config).length ? 'look.rights.everywhere.api' : '';
  return cliThere(config, state, session) ? 'look.rights.everywhere.self' : '';
}
// He answers a thread's questions when that is allowed (13k stewardAnswerGate); at the two levels that ask least this is said beforehand, and only then.
export const answers = (session, config) => config?.stewardEnabledV1 === true && stewardSwitchesNow(config).answer === true && session?.stewardWatch !== false;
// Keep the exception in both layouts when existing threads use Claude Code.
export function questionSays(spec, mode, config, state) {
  const keys = confirmSays(spec, answers(null, config));
  const other = otherKindSays(mode, config, state);
  return other ? [...keys.slice(0, -2), other, ...keys.slice(-2)] : keys;
}
// "Do not ask again" in any thread, for one kind of tool: such a call is not asked about (09). It holds for a service of one's own; Claude Code asks all the same (13ae). route: of the thread; without one, of any.
export const saidForGood = (config, route = null) => (route ? route.engine === 'openai' : chatProviders(config).length > 0) && Object.values(config?.toolAllowRules || {}).includes('allow');

// It said no, because the default is another one by now than this window knew: the window knows it from here on, and its menu asks about the right one.
function learnDefault(state, patch, error) {
  const { code, params } = apiErrorInfo(error), now = String(params?.permissionMode || '');
  if (patch.permissionMode !== null || code !== 'permission.confirm_required' || !STEWARD_PERMISSION_MODES.includes(now) || !state?.config) return;
  state.config.permissionMode = now; rerenderAllQuickSwitchChips(); announceConfigChanged('push');
}

// At this level Claude Code judges by itself and asks nobody (05 buildArgs). Whoever knows the engine — of the thread, or the one new tasks begin with — hands its route over,
// and the name, the line below it and the question say so. Without a route only the general level is known.
export const activeCliRoute = route => route?.engine === 'agent' && !agentCliRetired(route.agentCliType);
export const judgesItself = (mode, route) => mode === 'auto' && activeCliRoute(route);
export function permissionLabelKey(mode, route = null) {
  if (judgesItself(mode, route)) return 'look.rights.auto.self';
  return STEWARD_PERMISSION_MODES.includes(mode) ? `stewardShell.permission.${mode}.label` : '';
}
export function permissionHintKey(mode, route = null) {
  if (judgesItself(mode, route)) return 'look.rights.auto.self.hint';
  return STEWARD_PERMISSION_MODES.includes(mode) ? `stewardShell.permission.${mode}.hint` : '';
}

// 会话的生效引擎路由：会话级 engineRoute 优先，否则回落全局（与 02-session-store 的
// sessionEngineRouteFromConfig 同一判据；chip 只做展示，不落盘这个回落值）。一个模型都没选过时 engine 是 'none'（model-choice.js）。
export function resolveEngineRoute(session, config) {
  const raw = session && session.engineRoute;
  if (raw && raw.engine === 'openai' && raw.providerId) {
    return { engine: 'openai', providerId: String(raw.providerId), model: String(raw.model || '') };
  }
  if (raw && (raw.engine === 'agent' || raw.engine === 'claude')) {
    return { engine: 'agent', agentCliType: normalizeAgentCliType(raw.agentCliType), model: String(raw.model || '') };
  }
  const cfg = config && typeof config === 'object' ? config : {}, follow = unroutedRoute(cfg);
  if (follow !== undefined) return follow || { engine: 'none', model: '' };
  const providerId = String(cfg.activeProvider || '').trim();
  if (providerId && providerId !== 'claude-cli') {
    const provider = (cfg.providers || []).find(item => item && item.id === providerId) || null;
    return { engine: 'openai', providerId, model: String((provider && provider.model) || '') };
  }
  return { engine: 'agent', agentCliType: normalizeAgentCliType(cfg.agentCliType), model: String(cfg.model || '') };
}

// What the menu of models is about. A thread that nobody answers has no service of its own to choose within: then all of them are listed.
function pickableRoute(session, config) {
  return modelStateOf(session, config) === 'ready' ? resolveEngineRoute(session, config) : { engine: 'openai', providerId: '', model: '', none: true };
}

// 117u-G3（27 号文 §11.15.7；用户 2026-09-09「这个也不印默认值吧」）：这条会话的权限与模型
// 跟全局【一样吗】—— 一样就不值得印（§11.15.2 病 3「元信息是一串等重灰字」：满屏「权限 跟随
// 全局 · 模型 ⟨全局默认⟩」信息量为零，墨量却与线程名争重心）。
//
// 为什么住在这里：G2 先把这段判据写在 steward-board.js 的闭包里，G3 要给【看板与线程详情栏】
// 共用，而抽屉【不能】 import 看板（steward-board.js 已经 import 抽屉，反向引用即成环）。
// 本模块是这两面【已经】在 import 的零 import 叶子，且 resolveEngineRoute —— 全仓唯一那份
// 「会话级 ＞ 全局回落」—— 与 chip 工厂本来就住这儿，是它的自然归宿。搬家不改一个字的判据，
// 也不许再长出第三条：
//   · 模型：resolveEngineRoute 拿【这条会话】与【一份没有会话的空位】各算一次 —— 两次生效路由
//     一样，就说明这条线程根本没定过自己的模型／引擎，印出来的是全局默认值，印它等于没印；
//   · 权限：chips 的 render() 已经把「定过会话级档位」这件事画成 .is-pinned（它给 chip 上色
//     用的就是这一个事实），宿主 mount 完读一次它自己的输出即可 —— 不在这里第二次去认
//     session.permissionMode，那就是第二份判据。
//
// 一处能力边界：会话【元数据】（state.sessions，GET /api/sessions 的 sessionMeta）带 permissionMode 但【不带】 engineRoute。
// 任务卡（GET /api/missions）4.0 起带 engineRoute，新界面的看板读它，认得出答话的是谁就写出来（steward-board.js railRowChips），
// 不经这里判「跟全局一样不一样」。旧界面不读那一格：模型这一半只有在这条会话真被补齐过（chip 菜单开过一次的 hydrate，或改完档回填的
// onChanged）之后才判得准；补齐之前它回落成「与全局相同」，只会【少说】，不会【说错】。抽屉的 session 来自 GET /api/sessions/:id 的
// 全量会话头，engineRoute 在里面。
export function chipsWorthPrinting(session, config, chipHost) {
  const cfg = (config && typeof config === 'object') ? config : {};
  const mine = JSON.stringify(resolveEngineRoute(session, cfg));
  const global = JSON.stringify(resolveEngineRoute(null, cfg));
  return mine !== global || Boolean(chipHost && chipHost.querySelector('.steward-chip.is-pinned'));
}

// 行动流水的「做了什么」列：与 13h 的 STEWARD_TOOL_LABELS 同一批键，但人话住 i18n。117n-M1
// （用户「查下有没有能合并的功能」走查）从 steward-settings.js 搬到这里：它是纯常量表，本来就该
// 住零 import 的叶子模块——settings/conversation 两个消费方都已经在 import 本文件的别的导出，
// 搬过来不新增任何模块依赖边。搬家本身切断了 conversation → settings 这条边（conversation 原来
// 为了这张表才 import settings.js），是给 ②「错误信封解包改引用权威实现」腾出的第一步：
// settings/board 接下来要反过来 import steward-conversation.js 的 stewardErrorText 等函数，
// 不先切断这条边就会造出循环 import。settings.js 仍然 export 这个名字（re-export），
// 老的 mod.STEWARD_TOOL_LABEL_KEYS 用法不受影响。
export const STEWARD_TOOL_LABEL_KEYS = Object.freeze({
  steward_thread_new: 'settings.steward.tool.threadNew',
  steward_thread_continue: 'settings.steward.tool.threadContinue',
  steward_thread_rename: 'settings.steward.tool.threadRename',
  // 129e：改线程工作目录。它在非 auto 档恒回 propose_required -> 降级成按钮，同 thread_permission
  // 那一条的模具；漏登记这里 = steward-settings.static H5 红，且「行动流水」把内部 id 原样显给用户。
  steward_thread_workspace: 'settings.steward.tool.threadWorkspace',
  steward_thread_prioritize: 'settings.steward.tool.threadPrioritize',
  steward_memory_write: 'settings.steward.tool.memoryWrite',
  steward_memory_veto: 'settings.steward.tool.memoryVeto',
  steward_thread_memory_set: 'settings.steward.tool.threadMemory',
  steward_agreement: 'settings.steward.tool.agreement',
  steward_config_set: 'settings.steward.tool.configSet',
  steward_skill_toggle: 'settings.steward.tool.skillToggle',
  steward_decide: 'settings.steward.tool.decide',
  steward_run_action: 'settings.steward.tool.runAction',
  // 117m-A4 新增的线程级停止原语。漏登记在这里 = 「行动流水」那一列把
  // steward_thread_stop 这个内部 id 原样显给用户（§8.1 原则 7：界面不出现系统内部词）。
  steward_thread_stop: 'settings.steward.tool.threadStop',
  steward_thread_note: 'settings.steward.tool.threadNote',
  // 「没做完就续一轮」达到上限(或计划没往前走)而停下时落的那一行流水 —— 不是 13m 的 ACTION_HOOKS 工具,
  // 只是行动流水里要给用户一句人话:为什么管家没再自动续。
  steward_continue_stopped: 'settings.steward.tool.continueStopped',
  // 117z-E2b 提交①：线程权限进了 13m 的 STEWARD_ACTION_HOOKS（desktop:true 恒提议 -> 降级成按钮），
  // 漏登记在这里 = steward-settings.static H5 红，且「行动流水」把 steward_thread_permission 原样显给用户。
  steward_thread_permission: 'settings.steward.tool.threadPermission',
  steward_quick_ask: 'settings.steward.tool.quickAsk',
  steward_playbook_draft: 'settings.steward.tool.playbookDraft',
  steward_memory_panel_edit: 'settings.steward.tool.memoryEdit',
  steward_memory_panel_restore: 'settings.steward.tool.memoryRestore',
  steward_memory_panel_clear: 'settings.steward.tool.memoryClear',
  // 124 走查：五个写类定时任务工具随 13m 的 STEWARD_ACTION_HOOKS 一起登记进来。漏了这里 =
  // steward-settings.static H5 红，且「行动流水」那一列把 steward_schedule_create 这个内部 id
  // 原样显给用户（§8.1 原则 7：界面不出现系统内部词）—— 与上面 thread_stop／thread_permission
  // 两条注释记的是同一笔账，这已经是第三次。
  steward_schedule_create: 'settings.steward.tool.scheduleCreate',
  steward_schedule_pause: 'settings.steward.tool.schedulePause',
  steward_schedule_resume: 'settings.steward.tool.scheduleResume',
  steward_schedule_run_now: 'settings.steward.tool.scheduleRunNow',
  steward_schedule_delete: 'settings.steward.tool.scheduleDelete',
});

// 117n-M1①（用户「查下有没有能合并的功能，比如对话输入框，通常应该都是一样的，应该要能做成
// 复用的」走查）：DOM 基础件三兄弟 doc()/byId()/el()，外加 clear()/button()，逐字复制在
// composer/drawer/conversation/board/classic-window/settings 六个消费方里（此前本模块自己在
// createQuickSwitchChips 内部也重复一份）。本模块是这六个消费方【已经】在 import 的叶子，收进来不新增
// 他们各自的依赖边（本模块自己的 import 只有文件头那一条：model-menu.js 的模型行工厂）。doc() 用
// globalThis.document || null 是刻意的（非浏览器宿主——比如 Node 里的静态契约测试——不炸），
// 六个消费方原来的写法逐字一致，保留。
export const doc = () => globalThis.document || null;
// 失败的原因，与工作台那一份（app.js 注入的 apiErrText）说法相同：给手上只有 t 的管家侧模块用。
export const apiErrorWords = (error, t) => createApiErrorPresenter({ t, apiErrorInfo, rawApiErrText: apiErrText, privacyFailure })(error);
export const byId = id => (doc() ? elementById(doc(), id) : null);
export function el(tag, className, text) {
  const node = doc().createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = String(text);
  return node;
}
export function clear(node) {
  if (!node) return null;
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}
export function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

// 33 号文 §4「note()×5 收一」：chips／看板／抽屉／输入区／设置页五处「往某个 #...Note 元素写一行
// 小字」原本各写一份（取元素 → textContent = String(text || '')），逐字相同，只有目标 id 不同。
// 设置页那处多一句 dataset.tone —— 故意留在调用方：它只对那一个元素有意义，收进来会让其余四处
// 顺带把别人的 tone 清掉。返回目标节点，调用方要接着做别的事（比如写 tone）时不必再取一次。
export function writeNote(id, text) {
  const target = byId(id);
  if (!target) return null;
  target.textContent = String(text || '');
  return target;
}

// 33 号文 §4「轮询常量收进叶子」：管家三处轮询（壳层状态、看板、抽屉）各写了一份同一组字面量 ——
// 下限 5000（与 01-config 的 stewardPollMs 同一 clamp）、容差 250（setInterval 会比标称早几毫秒
// 回来，不留容差就会整整推迟一拍）、默认 5000（配置还没到达时的兜底）。三者都以 chips.js 为既有
// 依赖，收进来不新增任何模块依赖边。三处的【本地名字】刻意保留（STEWARD_DRAWER_POLL_MS_MIN 等）：
// 三把逐字锁钉的是 pollStewardTick／pollSlice／pollTick 的函数体、起表那一处与 clamp 写法，
// 改名等于把锁全钉红；这一项收的是【值】不是名字 —— 本模块是这组数字的唯一来源。
export const STEWARD_POLL_MS_MIN = 5000;
export const STEWARD_POLL_MS_DEFAULT = 5000;
export const STEWARD_POLL_DUE_SLACK_MS = 250;
// 121-K2b（34 号文 §6.2「三条轮询保留为兜底」）：事件流连着的时候，轮询不再是「怎么知道事情变了」
// 的路 —— 它只是【兜底心跳】（推送漏了、环补不上、ETag 口径与推送不同步时的自愈）。所以连接正常
// 时四处统一降到 30 s，断开时各自恢复今天的节奏（5 s 下限 / config.stewardPollMs）。
// 这个数只有这一份：四个消费者（壳层／看板／抽屉／2.0 在途卡）都从本叶子 import，不各写一遍。
// 表（setInterval 的周期）一个字没动 —— 变的只是每一拍自己判「该不该拉」的那个 due。
export const STEWARD_POLL_MS_CONNECTED = 30000;

// 轮询生命周期（壳层状态／看板／抽屉三处共用）：三个模块原来各手写一份逐字同形的
// `let pollTimer = 0` ＋ startPolling／stopPolling／syncPolling —— 幂等启停、唯一门控、停表后归零。
// 收成这一份之后，三处的差异只剩真正不同的那几样，各自当参数传进来：
//   · shouldRun —— 门控（壳层／看板：管家模式 && 页面可见；抽屉多一条「抽屉开着」）；
//   · onStart   —— 起表那一刻要不要先拉一次（只有壳层要：pollStewardState 当场一次，再起表）；
//   · arm／disarm —— 表本身。**计时器仍由调用方起**：setInterval／clearInterval 各自在三个模块里恰好
//     一处（F1／C1／C2a 那几把锁钉的纪律不变），本模块照旧零 setInterval／setTimeout（chip 不轮询）。
// 节拍（due、事件流连着时的 30 s 兜底、容差）不在这里：那是每一拍 tick 自己判的，三处的判据与水位
// 各不相同（壳层回包才推水位、抽屉拉之前就推），所以留在各自模块里原样不动。
export function createPollLifecycle({ shouldRun, arm, disarm, onStart = null }) {
  let timer = 0;
  function stop() {
    if (!timer) return;
    disarm(timer);
    timer = 0;
  }
  function start() {
    if (timer) return;
    if (onStart) onStart();
    timer = arm();
  }
  function sync() {
    if (shouldRun()) start();
    else stop();
  }
  return Object.freeze({ start, stop, sync, isRunning: () => Boolean(timer) });
}

// 33 号文 §4「Enter/isComposing 守卫 ×3 抽 bindEnterToSubmit」：管家壳里「回车发送」的规矩原本在
// 三处各写一遍（composer 一处、抽屉底部输入框与问答框各一处），三份逐字同形。这里收成一处判据：
//   · Enter 且不按 Shift（Shift+Enter 在文本框里换行）；
//   · 且 **不在输入法组合中**（event.isComposing）—— 这是中文优先的产品里最要紧的一条：中文用户
//     选候选词按的那一下回车，绝不能把半句话发出去（117m-A6 用一次真事故换来的）。
// isSubmitEnter 是那条纯判据；bindEnterToSubmit 是它的「整框接线」形态（抽屉两次用）。composer 的
// keydown 还兼管 Esc 与 Tab，所以它读判据、不换监听器 —— 判据仍然只有一份。
export function isSubmitEnter(event) {
  return Boolean(event) && event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229;
}

export function bindEnterToSubmit(node, handler) {
  if (!node || typeof node.addEventListener !== 'function') return false;
  node.addEventListener('keydown', event => {
    if (!isSubmitEnter(event)) return;
    event.preventDefault();
    handler(event);
  });
  return true;
}

// ── 117x-M2 模型选择器（27 号文 §11.17）：能说什么、说给谁听，判据全在这一段纯函数里 ──────
// §11.17.1 划死了界面能说的话：我们真握着的只有 id／label、它属于哪个 provider、当前引擎、当前
// 选中项与全局默认值，外加账本里【按模型】的真实用量（M1 给 /api/usage/summary 补的第六个维度
// byModel）。没握着的一个字都不许出现 —— 上下文窗口、价格、速度、per-model 的能力（能力矩阵是
// provider 级的 provider.vision / provider.reasoning，不是模型级；给某个模型标「支持视觉」是编）。
//
// 「看起来不是文本模型」的 id 子串表：全仓【唯一一处】（§11.17.3 硬纪律二 —— 本仓为「第二份表」
// 栽过四次）。它只用来【折叠】，绝不用来过滤（硬纪律一）：判据是按名字猜的，猜错的代价是用户找不到
// 一个真实存在的端点，所以折叠区标题明写「按名字猜的，可能猜错」，里面的项照样能选、照样被搜索命中。
export const STEWARD_NON_TEXT_MODEL_HINTS = Object.freeze([
  'audio', 'realtime', 'image', 'ocr', 'tts', 'embed', 'rerank', 'livetranslate', 'video',
]);
export function looksNonTextModel(id) {
  const text = String(id == null ? '' : id).toLowerCase();
  return STEWARD_NON_TEXT_MODEL_HINTS.some(hint => text.includes(hint));
}

// 「常用」的两条裁剪与搜索框的出场门槛。后端【不切片】（M1 交付记录写明：byModel 全量返回），
// 「最近 30 天／最多 5 条」是前端这一处的事，所以它们是常量而不是散落的字面量。
export const STEWARD_MODEL_RECENT_DAYS = 30;
export const STEWARD_MODEL_RECENT_MAX = 5;
// 候选 > 8 项才出搜索框（少的时候多一个框是噪音，§11.17.2 ①）。
export const STEWARD_MODEL_SEARCH_MIN = 8;
const DAY_MS = 24 * 60 * 60 * 1000;

// Match the ledger's engine/provider/model tuple, including when IDs contain separators.
const usageKey = (engine, provider, model) => JSON.stringify([engine, provider, model]);
const rowEngine = row => row.engine || (row.group?.startsWith('agent:') ? row.group.slice(6) : 'openai');
const rowProvider = row => row.providerId ?? (rowEngine(row) === 'openai' ? row.group : 'claude-cli');
const rowKey = row => usageKey(rowEngine(row), rowProvider(row), row.id);
export function stewardModelUsageIndex(byModel) {
  const index = new Map();
  for (const entry of (Array.isArray(byModel) ? byModel : [])) {
    if (!entry?.model) continue;
    const key = usageKey(entry.engine || 'openai', entry.provider || '', entry.model);
    const previous = index.get(key) || { turns: 0, lastMs: 0 };
    const at = Date.parse(entry.lastAt || '');
    index.set(key, {
      turns: previous.turns + (Number(entry.turns) || 0),
      lastMs: Number.isFinite(at) ? Math.max(previous.lastMs, at) : previous.lastMs,
    });
  }
  return index;
}

// All words must match, in any order. Highlight the first one visible in the model name.
function modelMatch(label, id, service, needle) {
  const text = [label, id, service].join(' ').toLowerCase();
  const words = needle.split(/\s+/).filter(Boolean);
  if (!words.every(word => text.includes(word))) return null;
  const name = label.toLowerCase(), hit = words.find(word => name.includes(word));
  const start = hit ? name.indexOf(hit) : -1;
  return { start, end: hit ? start + hit.length : -1 };
}

// 菜单里【此刻真看得见】的选项。折叠起来的那些【在 DOM 里但不在这份名单里】：它们照样能被点、
// 被搜索命中，只是键盘不该跳进一个收起来的抽屉。不走 querySelectorAll 是刻意的 —— 一层层走
// children 才能一路看住祖先的 hidden（选择器只认元素自己那一个属性）。
export function stewardVisibleOptions(node, out = []) {
  for (const child of Array.from((node && node.children) || [])) {
    if (child.hidden) continue;
    if (String(child.className || '').split(' ').includes('steward-chip-option')) out.push(child);
    stewardVisibleOptions(child, out);
  }
  return out;
}

// Where a key goes from the field in which one looks for a model: to the first model that was found. The engines above the field, "follow the default" and "make it the default" are
// no results: Enter took the first line of the whole menu, and that was another engine. Nothing typed: the arrows go to the first line below the field, Enter does nothing.
function fromSearch(field, enter) {
  const list = Array.from(field.parentNode?.children || []).find(node => String(node.className || '').split(' ').includes('steward-chip-list')), below = stewardVisibleOptions(list);
  return String(field.value || '').trim() ? below.find(node => node.dataset.modelId) || null : enter ? null : below[0] || null;
}

// 菜单要画成什么样，全部在这里算完；渲染那一半只是把它翻译成节点（一处判据，三个宿主同一份）。
// 入参 options 是「这个端点的全部模型」，顺序即分组顺序（当前 route 的 provider 排在前）。
export function stewardModelMenuView({
  options = [],
  usage = null,
  currentModel = '',
  currentGroup = '',
  defaultModel = '',
  defaultGroup = '',
  filter = '',
  now = Date.now(),
  foldOpen = false,
} = {}) {
  const index = usage instanceof Map ? usage : stewardModelUsageIndex(usage);
  const needle = String(filter || '').trim().toLowerCase();
  const current = String(currentModel || '');
  const fallback = String(defaultModel || '');
  const rows = [], owners = new Map(), services = new Map();
  const candidates = Array.isArray(options) ? options.filter(o => o?.id) : [];
  for (const option of candidates) {
    const key = usageKey(rowEngine(option), '', option.id);
    if (!owners.has(key)) owners.set(key, new Set());
    owners.get(key).add(rowProvider(option));
    services.set(option.group, { id: option.group, label: option.groupLabel });
  }
  const groupsById = [...services.values()];
  for (const option of candidates) {
    const id = String((option && option.id) || '');
    if (!id) continue;                       // 空 id 那一条由「跟随全局」代表，不重复摆一行
    const label = String((option && option.label) || id);
    const key = rowKey(option), legacyKey = usageKey(rowEngine(option), '', id);
    const fact = { ...index.get(key) };
    const legacy = index.get(legacyKey);
    if (legacy && key !== legacyKey && owners.get(legacyKey)?.size === 1) {
      fact.turns = (fact.turns || 0) + legacy.turns;
      fact.lastMs = Math.max(fact.lastMs || 0, legacy.lastMs);
    }
    const service = serviceName(groupsById, services.get(option.group)) || '';
    const match = modelMatch(label, id, service + ' ' + (option.group || ''), needle);
    rows.push({
      id,
      label,
      group: String((option && option.group) || ''),
      groupLabel: service, key,
      title: [label, service, label !== id && id].filter(Boolean).join(' · '),
      nonText: looksNonTextModel(id),
      current: id === current && (!currentGroup || option.group === currentGroup),
      isDefault: Boolean(fallback) && id === fallback && (!defaultGroup || option.group === defaultGroup),
      // 副行：没有用量就是 null —— 不出「0 回合」，那是把「不知道」说成「零」（§11.17.2）。
      // days < 0 ＝ 有回合数但不知道上次是什么时候（lastAt 那一档为空）。
      usage: fact && fact.turns > 0
        ? { turns: fact.turns, lastMs: fact.lastMs, days: fact.lastMs > 0 ? Math.max(0, Math.floor((now - fact.lastMs) / DAY_MS)) : -1 }
        : null,
      match,
      hit: match !== null,
    });
  }
  const visible = needle ? rows.filter(row => row.hit) : rows;
  // 常用：最近 30 天用过的，按最近一次使用时间倒序，最多 5 条。一条都没有时【整段不出现】
  // （不摆一个空标题）——渲染那一半只需照抄 recent.length。用过的非文本模型【照样进这一段】，
  // 也【不折叠】：折叠是给「你大概不想要的东西」用的，用过的东西不属于那一类。
  const recent = visible
    .filter(row => row.usage && row.usage.days >= 0 && row.usage.days <= STEWARD_MODEL_RECENT_DAYS)
    .sort((a, b) => (b.usage.lastMs - a.usage.lastMs) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, STEWARD_MODEL_RECENT_MAX);
  // 折叠区【排除已经进了「常用」的那些】（§11.17.8 裁决：「常用」赢）。同一屏印两次是重复不是
  // 强调；去重之后折叠标题那个「× N」才是「还没露面的有 N 个」的真数。搜索时同样成立——过滤
  // 后的 recent 里有的，折叠区不再重复一份。key 是 (provider, model)：分组标的就是 provider，
  // 两件事实合起来才叫「一行」。
  const inRecent = new Set(recent.map(row => row.key));
  const folded = visible.filter(row => row.nonText && !inRecent.has(row.key));
  if (services.size > 1) {
    for (const row of needle ? visible : [...recent, ...folded]) row.label += ' · ' + row.groupLabel;
  }
  const groups = [];
  for (const row of visible) {
    if (row.nonText) continue;
    // 124（用户 2026-09-14 走查②「模型菜单里选择的高亮和行没对上」）：同一个模型在同一屏只许出现
    // 一行 —— 这条判据原来【只】落在折叠区头上（上面那行 inRecent），普通分组段漏了，于是最近用过的
    // 那个模型在【常用】与【provider 分组】里各画一行：当前项的描边（aria-checked → border-accent）
    // 画在上面那一份，用户指针停在下面同名那一行上，整段还常被「常用」那几行往下顶一格 —— 看起来就
    // 是「高亮偏了一行 / 和行对不上」。这里补上同一条去重（「常用」赢，与 §11.17.8 的裁决同向）。
    if (inRecent.has(row.key)) continue;
    let group = groups.find(item => item.key === row.group);
    if (!group) groups.push(group = { key: row.group, label: row.groupLabel, rows: [] });
    group.rows.push(row);
  }
  return {
    // 门槛看的是【全部候选】而不是过滤后的那几条：搜索框不许在你打字打到只剩三条时自己消失。
    search: services.size > 1 || rows.length > STEWARD_MODEL_SEARCH_MIN,
    filtered: Boolean(needle),
    recent,
    groups,
    // 折叠区：在搜索时【自动展开】—— 否则命中了却看不见，就成了「看不见也摸不着」的项
    // （§11.16.4 追加③ 同一条纪律）。rows 一直在，展不展开只决定 body 的 hidden。
    fold: { rows: folded, open: Boolean(foldOpen) || (Boolean(needle) && folded.length > 0) },
    empty: visible.length === 0,
  };
}

// 常用置顶要的那份事实：GET /api/usage/summary 的 byModel。一次页面生命周期只拉一次（模块级缓存，
// 三个宿主各自 mount 出来的实例共用同一份 —— 看板给每条线程各建一个工厂实例，不共用就是一行一趟）。
// 拉的是 range=all：「最近 30 天」跨月，而端点只有 today／week／month／all 四档，month 是【本自然月】，
// 月初会把上个月用过的全判成没用过。失败不缓存（下次开菜单再试一次），也绝不编 —— 没有用量就是
// 不出常用段、不出副行。这不是轮询：它只在【第一次打开模型菜单】时发生一次，chip 仍然零计时器。
let usageRowsMemo = null;
let usageRowsPending = null;
function loadUsageRows(api) {
  if (usageRowsMemo) return Promise.resolve(usageRowsMemo);
  if (!usageRowsPending) {
    usageRowsPending = Promise.resolve()
      .then(() => api('/api/usage/summary?range=all'))
      // 自防：兜底分支已对齐会给 byModel，但别假设键一定在（usage-dashboard.js:80 同一写法）。
      .then(data => { usageRowsMemo = (data && Array.isArray(data.byModel)) ? data.byModel : []; return usageRowsMemo; })
      .catch(() => [])
      .then(rows => { usageRowsPending = null; return rows; });
  }
  return usageRowsPending;
}

// 3.0 的行类名：只有 row / label / badge / hint 四处与 2.0 弹层不同，其余用不到也无害（公共默认值在
// model-menu.js 的 MODEL_MENU_CLASSES —— 两壳的行【骨架】是同一份，类名才是壳自己的事）。
const STEWARD_MODEL_ROW_CLASSES = Object.freeze({
  ...MODEL_MENU_CLASSES,
  row: 'steward-chip-option',
  label: 'steward-chip-option-label',
  badge: 'steward-chip-badge',
  hint: 'steward-chip-option-hint',
});

// 128f-⑫（用户 2026-09-19「操作之后没有及时的界面反馈」；审计 C 类）：同一条线程的 chip 在屏上可以同时有好几份
// （线程头、焦点栏、左栏那一行），各自拿着一份会话副本。修前一份改完只有它自己和它的宿主知道，其余几份要等换线程
// 才重喂 —— 在左栏行上把权限改成「全自动」，线程头还写着原来那一档。写口只有本工厂里那两个（patchSession／
// setAsNewDefault），所以同步也只在这里做：改成功之后，同一条线程上的其它实例就地换上新会话并通知各自的宿主；
// 改的是全局默认时，所有实例按新配置重画。登记表只增不减的上界 = 屏上画过 chip 的线程数（左栏每行一份）。
// New look (3.5): the open menu is written again in its place, and the keyboard stays where it was.
function redrawChoice(menu, draw) {
  const { level } = menu.contains(doc()?.activeElement) ? doc().activeElement.dataset : {}; clear(menu); draw();   // back to a default nobody knows: no level is marked
  ((level && menu.querySelector(`.look-seg [data-level="${level}"]`)) || menu.querySelector('.look-seg [aria-pressed="true"]'))?.focus();
}

const LIVE_CHIPS = new Set();
// A choice that was made somewhere else on the page (Ctrl+K): the chips of that thread hold a copy of their own and would go on showing the former one.
export function adoptInAllChips(session) { for (const peer of LIVE_CHIPS) if (session?.id && peer.sessionIdOf() === String(session.id)) peer.adopt(session); }
export function rerenderAllQuickSwitchChips() {
  for (const peer of LIVE_CHIPS) { try { peer.rerender(); } catch { /* 一份画不出来不该拖住其余 */ } }
  return LIVE_CHIPS.size;
}
// U14/U16 走查：运行时切语言（不刷新页面）时，屏上已经建好的每一份 chip（线程头／焦点栏／
// 左栏看板行……）都要跟着重画一遍 kind 标签与当前值，不然停在切语言前那一刻的语言。本模块只在
// 【加载时】挂这一次（不是每个 createQuickSwitchChips() 实例各挂一次）——听的是 i18n.js setLocale
// 末尾派的那一发全局 i18n:change，与 rail-pocket.js／composer-voice.js 同一条路；LIVE_CHIPS 登记表
// 本来就是给「一处改、全体重画」用的（见上面 128f-⑫ 头注），这里只是多一个触发源。
try { globalThis.addEventListener('i18n:change', () => { rerenderAllQuickSwitchChips(); }); } catch { /* ignore */ }

function bindChipKeys(menu) {
  // 117x-M2 键盘：↑↓ 在【看得见的】选项之间移动、Enter 选定（焦点还在搜索框时选搜到的第一个模型，见 fromSearch）。
  // 挂在菜单本体上、且只挂这一次（菜单节点跨开合复用，挂在每次 build 里会越叠越多）。
  // Esc 不在这里 —— 它走 stewardEscapeStack 那条栈（本文件顶部注释写了为什么是栈），不新开通道。
  menu.onkeydown = event => {
    const key = event && event.key;
    const across = key === 'ArrowLeft' || key === 'ArrowRight';
    if (!across && key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Enter') return;
    if (event.isComposing || event.keyCode === 229) return; // 焦点在搜索框里用输入法选字:回车/方向键归输入法
    const on = doc()?.activeElement;
    if (across && (!on?.dataset?.level || event.altKey || event.metaKey || event.ctrlKey)) return;
    if (menu.dataset.kind === 'model' && key !== 'Enter' && !on?.dataset?.chipSearch && menu.querySelector?.('.look-seg')) {
      const buttons = [...menu.querySelectorAll(across ? '.look-seg button' : 'button')].filter(one => !one.disabled && !one.hidden);
      const step = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
      event.preventDefault();
      buttons[(buttons.indexOf(on) + step + buttons.length) % buttons.length]?.focus();
      return;
    }
    const items = stewardVisibleOptions(menu);
    if (!items.length) return;
    const at = items.indexOf(on), searching = Boolean(on && on.dataset && on.dataset.chipSearch);
    // 焦点在菜单里的哪一颗钮上（选项、行尾的「×」、折叠标题、新界面里的档位、「去改」），回车就是按它；下拉的键全归下拉。只有还在搜索框里，才替人按搜到的第一条。
    if (on && on.tagName === 'SELECT' || key === 'Enter' && !searching) return;
    if (event.preventDefault) event.preventDefault();
    if (searching) {
      const found = fromSearch(on, key === 'Enter'); if (found) { if (key === 'Enter') found.click(); else found.focus(); }
      return;
    }
    const next = key === 'ArrowDown'
      ? (at < 0 ? 0 : Math.min(items.length - 1, at + 1))
      : (at <= 0 ? 0 : at - 1);
    try { items[next].focus(); } catch { /* 宿主没有 focus 的环境 */ }
  };
}

function paintChipValue(chip, value, model, detail) {
  if (!model && chip.button.dataset.modelName !== undefined) {
    delete chip.button.dataset.modelName;
    delete chip.button.dataset.modelTitle;
  }
  const full = model && chip.button.dataset.modelTitle || detail || value;
  if (chip.value.textContent !== value) {
    // Where there is much to say the name of the model gives way first; the service and the effort after it stay readable.
    const split = Boolean(model) && value.length > 20 && value.startsWith(model);
    chip.value.classList.toggle('has-model-name', split);
    if (split) chip.value.replaceChildren(el('span', 'look-model-name', model), value.slice(model.length));
    else chip.value.textContent = value;
  }
  if (chip.value.title !== full) chip.value.title = full;
  const title = chip.keyLabel ? `${chip.keyLabel.textContent} ${full}` : full;
  if (chip.button.title !== title) {
    chip.button.title = title;
    chip.button.setAttribute('aria-label', title);
  }
}

function nameOfRoute(route, services, modelOptions, fallback) {
  const cli = route.engine === 'agent' ? agentCliMeta(route.agentCliType).label : '';
  const modelLabel = cli && modelOptions(route).find(o => o.id === route.model)?.label;
  return modelName(services, { ...route, agentCliLabel: cli, modelLabel }, fallback);
}
function usageLine(t, { usage }) {
  if (!usage) return '';
  if (!(usage.days >= 0)) return tPlural(t, 'stewardShell.chips.usageTurns', usage.turns, { turns: usage.turns });
  const when = usage.days === 0 ? t('stewardShell.chips.usedToday') : tPlural(t, 'stewardShell.chips.usedDaysAgo', usage.days, { days: usage.days });
  return tPlural(t, 'stewardShell.chips.usageLine', usage.turns, { when, turns: usage.turns });
}

export function createQuickSwitchChips({
  api = async () => null,
  t = key => key,
  state = null,
  onChanged = () => {},
  // 117h：看板行的紧凑模式 —— 只出【权限】与【模型】两个 chip，引擎收进模型菜单的第一段
  // （§8.10 线程行寸土寸金；抽屉与 2.0 顶栏仍是三个 chip 的完整模式）。
  compact = false,
  // 117h：看板行手里只有 GET /api/missions 的【卡片】（它没有 permissionMode / engineRoute），
  // 会话级档位与引擎路由要按需补齐。给了 hydrate 就在【打开菜单前】补一次（每个会话只补一次），
  // 没给就按宿主喂进来的那份渲染 —— 抽屉与 2.0 顶栏本来拿的就是完整会话，不需要这一步。
  hydrate = null,
  // 121-K5（34 号文 §3.1）：2.0 顶栏那张模型弹层退役时，它【独有】的三件事（思考／推理强度、
  // 删自定义模型、刷新与管理服务商）要有去处 —— 全部落到本菜单的尾部。它们动的是【全局配置】
  // 而不是这条线程，实现因此仍住 navigation-controls.js（saveConfigPartial／refreshModels 都在
  // 那边），本工厂只留一个挂点：
  //   deletableIds(route) -> Set（哪些模型行尾可以带「×」；provider 那一组＝这个端点的候选清单）
  //   onDelete(id, route) -> Promise（删掉它；删完由本工厂【就地重画】菜单，不关）
  //   appendTail(menu, { route, close, redraw }) -> void（强度选择器、刷新、管理服务商…；
  //   redraw 供「刷新模型列表」使用：候选来源换了就在原菜单上重画，不把选择界面关掉）
  // 不注入就一件都不出现（抽屉与左栏看板密度维持原样）。
  modelMenuExtras = null, offers = () => '', stage = null, make = async () => null, choosing = (id, work) => work,   // offers: a new task is on the page (its id). stage: hold a choice until its first message (new-task.js)
  // 121 走查1-⑤：回执写到哪儿由宿主说了算（见下面 note()）。不传就是原来那条路
  // （写 #stewardDrawerNote，管家两处宿主用的就是它）。
  noteSink = null, quiet = () => null,   // quiet: what stands in the new look (3.5) instead of the names and menus of this file (js/quiet-choices.js)
  // 128f-⑫ 续：菜单「不再开着、也不在开的路上」时通知宿主一次 —— 关掉之后（任何关闭路径），或者补读完发现宿主已经换了
  // 会话、不开了。左栏（steward-board）靠它把「菜单开着时暂缓的那一次重画」补上（见那边 railInteractionLive 头注）。
  onMenuIdle = () => {},
} = {}) {
  let sessionId = '';
  let session = null;
  let host = null;
  let openMenu = null, picked = null;  // 同一时刻只允许一个 chip 菜单展开. picked: { words, then }, when the menu was opened to do something with what is chosen in it; `then` is called once, when that is saved
  const chips = new Map();             // kind -> { button, value, menu }

  // 121-K5 尾部那两件（刷新模型列表／行尾「×」）换掉的是【候选来源】而不是这条线程：数据一变，菜单要
  // 就地重画，而不是关掉让用户重新点开（用户走查①「点刷新会直接把选择界面关掉，得重开再切模型」）。
  // buildModelMenu 每次开菜单把重画口登记在这里，forgetOpenMenu 摘掉 —— 菜单不在屏幕上时重画是空转。
  let redrawModelMenu = null;

  function config() { return (state && state.config) || {}; }

  // 117j copy-P2-4/5：菜单开着时进 Esc 栈，关掉时注销并把焦点还给触发它的 chip
  // （键盘用户按完 Esc 得知道自己回到了哪里）。
  let releaseEscape = null;
  // 117x-M2：菜单一打开就把焦点交给搜索框（有搜索框的那张菜单才有）。它必须在 hidden = false
  // 【之后】才 focus —— 藏着的元素 focus() 不动，所以建菜单时只把节点记在这里，开完再交焦点。
  let pendingFocus = null;
  // 32 号文 §4（M1-b）：开合本身（Esc／点外／滚动重定位／焦点归还锚点／同一时刻只允许一张菜单）交给
  // js/popover.js 那条两壳共用的原语。这里只留【3.0 自己的那一份事实】—— 菜单是就地节点
  // （.steward-chip-menu 靠 .steward-chip-wrap 定位、靠节点自己的 [hidden] 开合），所以走 opts.layer：
  // 不新建 .popover、不外挂 body、关闭只 hidden 不 remove。本函数仍是「关掉我自己那张菜单」的唯一入口
  // （抽屉 closeDrawer 与 setSession 都调它），openMenu 非空 ⇔ 那张菜单正开着，所以不会误关别人的浮层。
  function closeMenu() {
    if (!openMenu) return;
    closePopover();
  }

  // 任何一条关闭路径（Esc／点外／自己 close／被下一个浮层顶掉）都到这里：清内容、摘 aria、注销 Esc 层。
  // 焦点归还由 popover 自己做（锚点就是那颗 chip），不必在这里再来一次。
  function forgetOpenMenu() {
    pendingFocus = null; picked = null;
    redrawModelMenu = null;   // 菜单已收：重画口跟着作废，别让迟到的回调去动一张不在屏幕上的菜单
    const menu = openMenu;
    openMenu = null;
    if (menu) {
      while (menu.firstChild) menu.removeChild(menu.firstChild);
      const owner = chips.get(menu.dataset.kind);
      if (owner) owner.button.setAttribute('aria-expanded', 'false');
    }
    if (releaseEscape) { releaseEscape(); releaseEscape = null; }
    try { onMenuIdle(); } catch { /* 宿主补画失败不该把菜单的收尾打回去 */ }
  }

  // 121 走查1-⑤（用户 2026-09-13 走查第 5 条「在线程头切换引擎和模型似乎不直接生效」的一半）：
  // 回执落在哪儿，是【宿主】的事。修前它写死 #stewardDrawerNote —— 那个节点住在管家视角的右栏
  // （index.html 的 <aside>），工作台视角下整块 display:none，于是在线程头改完档【一个字的回执
  // 都看不到】（真浏览器实测 walkthrough-round1.browser 的 F7：改完 .toast-tray 与任何可见处皆空）。
  // 管家两处宿主（焦点卡、左栏行）仍是原来那条路，形状与文案一个字没改。
  // kind：'err' 表示这是一句失败回执（走查 S-05：修前 noteSink 只收文本，工作台那头把失败也套成功样式的 toast）。
  function note(text, kind = '') {
    if (typeof noteSink === 'function') { try { return noteSink(text, kind); } catch { /* 回执写不出去不该把改动打回去 */ } }
    return writeNote('stewardDrawerNote', text);
  }

  // ── 唯一的写口：PATCH /api/sessions/:id ────────────────────────────────────────
  // 权限档与引擎路由是【同一个端点、同一种形状】（13d 的 updateSessionMeta 一起处理），所以这里
  // 只有一个函数；抽屉与 117g/117h 都不许自己再写一条。
  // The answer is about the thread it was asked for: another one may be on the page by then (these chips are used for one after the other), and then neither they nor their host take it
  // for that one. And when two changes were on their way, the older answer does not undo what the newer one said.
  let changesAsked = 0, changeAnswered = 0, routesAsked = 0;
  async function patchSession(patch, receipt = '') {
    if (!sessionId && offers() && stage) { const saved = stage(patch); if (saved) { session = saved; render(); } return saved; }
    if (!sessionId && offers()) return choosing(offers(), make().then(made => (made && made.id === sessionId ? patchSession(patch, receipt) : null))); const id = sessionId, turn = ++changesAsked, wasNone = patch.engineRoute && unroutedRoute(config()) === null; if (!id) return null;
    const failed = error => {
      if (!receipt || id === sessionId && turn >= changeAnswered) note(t('stewardShell.chips.changeFailed', { error: apiErrorWords(error, t) }), 'err');
      return null;
    };
    try {
      const asking = api(`/api/sessions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch.engineRoute ? { ...patch, engineRouteScope: 'thread' } : patch),
      }); choosing(id, Promise.resolve(asking).then(answer => answer?.ok === true, () => false)); const response = await asking;
      if (!response || response.ok !== true) return failed(response?.error || 'failed');
      const saved = response.session || { ...(id === sessionId ? session : null), id }, first = patch.engineRoute && noteFirstChoice(config(), saved.engineRoute, wasNone);
      if (turn < changeAnswered) return saved; else { changeAnswered = turn; if (response.choicesAt) saved.choicesAt = response.choicesAt; }
      if (id === sessionId) { session = saved; render(); try { onChanged(saved); } catch { /* 宿主刷新失败不该把 chip 打回旧值 */ } }
      // The head reconciles this answer with newer changes from other windows before we announce it.
      if (id === sessionId && (!receipt || session?.threadEffort === patch.threadEffort)) {
        if (response.effortDefaultSaved === false) note(t('look.think.threadOnly'), 'err');
        else note(receipt || (patch.engineRoute ? t(first ? 'modelChoice.firstSaved' : 'settingsReceipt.threadSaved', { model: routeName(saved.engineRoute || patch.engineRoute).text }) : t('stewardShell.chips.changed')));
      }
      for (const other of LIVE_CHIPS) if (other !== peer && other.sessionIdOf() === id) other.adopt(saved);
      return saved;
    } catch (error) {
      learnDefault(state, patch, error);
      return failed(error);
    }
  }

  // ── 第二个写口：POST /api/config，【只有】「设为新任务默认」这一项走它 ────────────
  // 121-K5（34 号文 §3.1）：修前 2.0 顶栏那枚模型 chip 切一次模型会【顺带】改全局默认
  // （navigation-controls.js 的 setEngineModel 同时 PATCH 会话与 POST /api/config），而 3.0 那枚
  // 只改本会话 —— 同屏两枚控件两种语义，33 号文 §0 记的就是这笔账。本波把默认收成【显式一项】：
  // 切模型永远只改这条线程（上面那个 patchSession，零 /api/config 请求），要改新任务的默认值
  // 得在菜单里点这一项。装配形状与 setEngineModel 的全局分支逐字同源（activeProvider ＋
  // 按端点写 providers[].model 或 config.model），不另编第二套。只送这一家的这一个字段（providerChange，06k）：
  // 本页手里的整张清单可能是旧的，送回去会把别的窗口刚加的一家连同密钥抹掉。
  async function setAsNewDefault(route) {
    const pid = route.engine === 'openai' ? String(route.providerId || '') : '';
    const model = String(route.model || '');
    const patch = quiet() && newTaskPatch(config(), route, true) || (pid
      ? { activeProvider: pid, providerChange: { id: pid, fields: { model } } }
      : { activeProvider: 'claude-cli', agentCliType: offeredAgentCli(route.agentCliType), model });
    try {
      const response = await api('/api/config', { method: 'POST', body: JSON.stringify(patch) });
      if (!response || !response.config) {
        note(t('stewardShell.chips.changeFailed', { error: apiErrorWords((response && response.error) || 'failed', t) }), 'err');
        return null;
      }
      if (state) state.config = response.config;
      render();
      rerenderAllQuickSwitchChips();   // 128f-⑫：「跟随全局」的那些实例显示的是全局默认 —— 它刚变了
      announceConfigChanged('chips');   // 走查 P0：主端点换了，管家「先接一个模型」那道闸要跟着重判（跟随主端点时它就是管家的模型）
      note(t('stewardShell.chips.defaultSaved'));
      return response.config;
    } catch (error) {
      note(t('stewardShell.chips.changeFailed', { error: apiErrorWords(error, t) }), 'err');
      return null;
    }
  }

  // ── 权限菜单（五档人话 + 智能自动／全自动二次确认） ────────────────────────────────────
  function buildPermissionMenu(menu) {
    const current = session && session.permissionMode ? String(session.permissionMode) : '', route = resolveEngineRoute(session, config());
    for (const mode of STEWARD_PERMISSION_MODES) {
      const option = el('button', 'steward-chip-option');
      option.type = 'button';
      option.setAttribute('role', 'menuitemradio');
      option.setAttribute('aria-checked', current === mode ? 'true' : 'false');
      option.dataset.permissionMode = mode;
      option.append(
        el('span', 'steward-chip-option-label', t(permissionLabelKey(mode, route))),
        el('span', 'steward-chip-option-hint', t(permissionHintKey(mode, route))),
      );
      option.onclick = () => {
        if (STEWARD_PERMISSION_CONFIRM_MODES.includes(mode)) { showAutoConfirm(menu, mode); return; }
        closeMenu();
        patchSession({ permissionMode: mode });
      };
      menu.appendChild(option);
    }
    // 清除会话级设置 → 回落全局默认（null 是后端显式认可的合法值，不是「没改」）。
    const follow = el('button', 'steward-chip-option');
    follow.type = 'button';
    follow.setAttribute('role', 'menuitemradio');
    follow.setAttribute('aria-checked', current ? 'false' : 'true');
    follow.dataset.permissionMode = '';
    follow.appendChild(el('span', 'steward-chip-option-label', t('stewardShell.chips.followGlobal')));
    follow.onclick = () => { const wide = followAsks(session, config()); if (wide) showAutoConfirm(menu, wide, true); else { closeMenu(); patchSession({ permissionMode: null }); } };
    menu.appendChild(follow);
  }

  // 二次确认就地展开在菜单里（不另起模态：抽屉本身已是 dialog，模态套模态会把焦点管理搞坏）。
  function showAutoConfirm(menu, mode, follows = false) {
    while (menu.firstChild) menu.removeChild(menu.firstChild);
    const box = el('div', 'steward-chip-confirm');
    // 智能自动与全自动各有一套文案（confirm-panel.js 的 permissionConfirmSpec），不能共用：两档放开的东西不一样。
    const spec = permissionConfirmSpec(mode, judgesItself(mode, resolveEngineRoute(session, config())));
    box.dataset.permissionMode = mode;
    box.appendChild(el('strong', '', t(spec.titleKey)));
    const list = el('ul');
    for (const key of confirmSays(spec, answers(session, config()))) list.appendChild(el('li', '', t(key)));
    box.appendChild(list);
    const actions = el('div', 'steward-chip-confirm-actions');
    const cancel = el('button', 'steward-drawer-btn', t(spec.cancelKey));
    cancel.type = 'button';
    cancel.dataset.confirm = 'cancel';
    cancel.onclick = () => closeMenu();
    const accept = el('button', 'steward-drawer-btn', t(spec.okKey));
    accept.type = 'button';
    accept.dataset.confirm = 'ok';
    // 服务端要 confirm:true 才肯切（13d：否则 409 permission.confirm_required）。这是那道门的界面一半。
    accept.onclick = () => { closeMenu(); patchSession(follows ? { permissionMode: null, confirm: true, follows: mode } : { permissionMode: mode, confirm: true }); };
    actions.append(cancel, accept);
    box.appendChild(actions);
    menu.appendChild(box);
    placeChipMenu(menu);   // 内容换成了确认区，高度变了 —— 重新判一次往哪边展开
  }

  // ── 引擎菜单 ──────────────────────────────────────────────────────────────────
  const services = () => enabledServices(chatProviders(config()));
  const routeName = route => nameOfRoute(route, services(), modelOptions, t('stewardShell.chips.modelDefault'));
  function engineOptions() {
    // 每个能选的命令行引擎一项（登记顺序），key 形如 'agent:<id>'。
    const options = offeredAgentCliIds(config()).map(id => ({ key: 'agent:' + id, label: agentCliMeta(id).label, route: { engine: 'agent', agentCliType: id, model: '' } }));
    for (const provider of services()) {
      if (!provider || !provider.id) continue;
      options.push({
        key: 'openai:' + provider.id,
        label: providerDisplayLabel({ ...provider, label: serviceName(services(), provider) }, t),
        route: { engine: 'openai', providerId: String(provider.id), model: String(provider.model || '') },
      });
    }
    return options;
  }

  function routeKey(route) {
    return route.engine === 'openai' ? 'openai:' + route.providerId : route.engine + ':' + (route.agentCliType || '');
  }

  function buildEngineMenu(menu) {
    const current = routeKey(resolveEngineRoute(session, config())), options = engineOptions(); if (!options.length) menu.appendChild(el('p', 'steward-chip-option-hint', t('modelChoice.noService')));
    for (const option of options) {
      const row = el('button', 'steward-chip-option');
      row.type = 'button';
      row.setAttribute('role', 'menuitemradio');
      row.setAttribute('aria-checked', current === option.key ? 'true' : 'false');
      row.dataset.engineKey = option.key;
      row.appendChild(el('span', 'steward-chip-option-label', option.label));
      row.onclick = () => selectModelRoute(option.route, true);
      menu.appendChild(row);
    }
  }

  function selectModelRoute(route, explicitEndpoint = false) {
    if (route.engine === 'openai' && route.model) {
      const { provider, protocol } = providerForSelectedModel(services(), route.providerId, route.model);
      if (explicitEndpoint && provider?.id !== route.providerId) {
        const endpoint = services().find(p => p.id === route.providerId);
        note(t('modelMenu.endpointProtocolMismatch', {endpoint: endpoint ? serviceName(services(), endpoint) : route.providerId, model: routeName(route).label, protocol}), 'err');
        return;
      }
      if (!provider || provider.id !== route.providerId) { note(t('modelMenu.noProtocolEndpoint', { model: routeName(route).full, protocol }), 'err'); return; }
    }
    const then = picked?.then; closeMenu();
    const turn = ++routesAsked; return patchSession({ engineRoute: route }).then(saved => { if (saved && turn === routesAsked) then?.(saved); return saved; });   // not when another was chosen after it
  }

  // API candidates can cross configured endpoints. CLI choices remain local to their engine.
  // 117x-M2 只多带两件事实：这一条候选属于哪个 provider（group）、那个 provider 印出来叫什么
  // （groupLabel）。两者都是已经握在手里的（provider.label／引擎品牌名），不是新编的元数据。
  function modelOptions(route) {
    if (route.engine === 'openai') {
      const providers = services();
      return providerModelChoices(providers).map(({ provider, model }) => ({
        id: model.id, label: model.label, engine: route.engine, group: provider.id, groupLabel: serviceName(providers, provider),
      }));
    }
    const models = agentModels(route.agentCliType, state?.status?.models || []);
    const group = 'agent:' + route.agentCliType;
    const groupLabel = agentCliMeta(route.agentCliType).label;
    const providerId = state?.status?.claudeLedgerSource || 'claude-cli';
    return models
      .map(model => ({ id: String(model && model.id || ''), label: String((model && (model.label || model.id)) || t('stewardShell.chips.modelDefault')), group, groupLabel, engine: route.agentCliType, providerId }));
  }

  // 一行模型：主行是 label（等于 id 时就是 id —— 不改写、不美化成别的名字，用户要复制粘贴的是真 id），
  // 命中搜索时把匹配的那一段包进 .steward-chip-hit；副行【只在真有用量时】出现，只说我们真知道的
  // 「上次用 · N 天前 · 共 M 回合」；全局默认那一项挂一枚「默认」徽标。
  // 骨架（button / role / aria-checked / dataset / 标签→徽标→副行的落位 / onclick）与 2.0 顶栏的模型弹层
  // 是【同一份】model-menu.js（32 号文 §4）：这里只交类名与四个挂点 —— 搜索高亮的标签节点、额外属性、
  // 「默认」徽标、用量副行。容器、开合（closeMenu/toggleMenu）与写盘（patchSession）都不在本函数里。
  function modelRow(row, route) {
    if (route.engine === 'openai') route = { engine: 'openai', providerId: row.group, model: route.model };
    return buildModelMenuRow({
      model: row,
      isCurrent: Boolean(row.current),
      onSelect: () => selectModelRoute({ ...route, model: row.id }),
      opts: {
        classNames: STEWARD_MODEL_ROW_CLASSES,
        showCheck: false,   // 当前项由 aria-checked 表达，不摆 2.0 那颗 ✓
        // 121-K5：行尾「×」删模型 —— 2.0 弹层独有的那一件，判据（哪些 id 可删）与动作都由宿主注入，
        // 本工厂只把 model-menu.js 现成的那两个挂点接上（第 44 波就有的能力）。判据与动作都带上【这一张
        // 菜单自己的路由】：命令行引擎那组删的是自定义条目（extraModels ∪ knownModels），provider 那组
        // 删的是这个端点候选清单里的一行（两者都在 navigation-controls.js 的 modelMenuExtras 里分岔）。
        ...(modelMenuExtras && typeof modelMenuExtras.onDelete === 'function' ? {
          deletableIds: typeof modelMenuExtras.deletableIds === 'function' ? (modelMenuExtras.deletableIds(route) || null) : null,
          deleteTitle: t(route && route.engine === 'openai' ? 'modelMenu.deleteEndpointModel' : 'modelMenu.deleteCustomModel'),
          // 删完就地重画，不关菜单：那一行当场消失，「常用」/折叠计数/「默认」徽标跟着重算，用户接着往下选。
          onDelete: async id => { await modelMenuExtras.onDelete(id, route); if (redrawModelMenu) redrawModelMenu(); },
        } : {}),
        attrs: model => ({
          role: 'menuitemradio',
          title: model.title, 'aria-label': [model.title, model.isDefault && t('stewardShell.chips.modelDefault'), usageLine(t, model)].filter(Boolean).join(' · '),
          'aria-checked': model.current ? 'true' : 'false',
          dataset: { modelId: model.id, providerId: model.group, ...(model.nonText ? { modelNonText: '1' } : {}) },
        }),
        label: model => {
          const label = el('span', 'steward-chip-option-label');
          if (model.match && model.match.start >= 0) {
            const head = model.label.slice(0, model.match.start);
            const tail = model.label.slice(model.match.end);
            if (head) label.appendChild(el('span', '', head));
            label.appendChild(el('span', 'steward-chip-hit', model.label.slice(model.match.start, model.match.end)));
            if (tail) label.appendChild(el('span', '', tail));
          } else {
            label.textContent = model.label;
          }
          return label;
        },
        badge: model => (model.isDefault ? { className: 'steward-chip-badge', text: t('stewardShell.chips.modelDefault') } : null),
        hint: model => (model.usage ? { className: 'steward-chip-option-hint', text: usageLine(t, model) } : null),
      },
    });
  }

  function buildModelMenu(menu) {
    redrawModelMenu = null;   // 这张菜单自己的重画口，登记在下面（draw() 就位之后）
    let route = pickableRoute(session, config());
    // 紧凑模式：引擎收进模型菜单的第一段（同一份 engineOptions，不写第二套判据）。
    if (compact || route.none || quiet()) {
      menu.appendChild(el('p', 'steward-chip-group', t('stewardShell.chips.engine')));
      buildEngineMenu(menu);
      menu.appendChild(el('p', 'steward-chip-group', t('stewardShell.chips.model')));
    }
    let options = [];
    let defaultModel = '', defaultGroup = '';
    // 候选来源（providers[].models ／ status.models）会被尾部的「刷新模型列表」与行尾的「×」就地换掉，
    // 所以 route／options／「默认」那一项每次重画都重算一遍，不是建菜单时的一次性快照。
    function syncCandidates() {
      route = pickableRoute(session, config());
      options = modelOptions(route);
      const globalRoute = resolveEngineRoute(null, config());
      defaultGroup = globalRoute.engine === 'openai' ? globalRoute.providerId : 'agent:' + globalRoute.agentCliType;
      defaultModel = String(globalRoute.model || '');
    }
    syncCandidates();
    const nothing = route.none && !engineOptions().length;
    if (!options.length && (nothing || !quiet())) {
      if (nothing) clear(menu);
      menu.appendChild(el('p', 'steward-chip-option-hint', t(nothing ? 'modelChoice.noService' : 'stewardShell.chips.noModels')));
      return;
    }
    let filter = '';
    let foldOpen = false;
    const list = el('div', 'steward-chip-list');
    const view = () => stewardModelMenuView({
      options,
      usage: usageRowsMemo,
      currentModel: String(route.model || ''),
      currentGroup: route.engine === 'openai' ? route.providerId : '',
      defaultModel,
      defaultGroup,
      filter,
      foldOpen,
    });
    // 有多家服务，或候选 > 8 时出现搜索框；它活在重画之外（重画只换 list 的内容），所以打字时焦点与光标不丢。
    let search;
    function addSearch() {
      if (search) return;
      search = el('input', 'steward-chip-search');
      search.type = 'search';
      search.dataset.chipSearch = 'model';
      search.setAttribute('aria-label', t('stewardShell.chips.searchLabel'));
      search.placeholder = t('stewardShell.chips.searchLabel');
      search.oninput = () => { filter = String(search.value || ''); draw(); };
      if (list.parentNode) menu.insertBefore(search, list);
      else { menu.appendChild(search); pendingFocus = search; }
    }
    if (view().search) addSearch();
    menu.appendChild(list);
    function draw() {
      const model = view();
      clear(list);
      if (model.search && quiet()) addSearch();
      if (model.empty && !model.filtered && quiet()) {
        list.appendChild(el('p', 'steward-chip-option-hint', t('stewardShell.chips.noModels')));
        return;
      }
      // ① 跟随全局永远第一项：语义与权限那一枚同一条 —— 这条线程不自己定，用全局那一份。
      //    形状上就是把会话级 engineRoute 的 model 清空（后端 configForSessionEngineRoute 对
      //    openai 端点会回落到 provider.model；agent 端点空模型即 CLI 自己的默认）。
      const follow = el('button', 'steward-chip-option');
      follow.type = 'button';
      follow.setAttribute('role', 'menuitemradio');
      follow.setAttribute('aria-checked', route.model ? 'false' : 'true');
      follow.dataset.modelId = '';
      follow.dataset.modelFollow = '1';
      follow.appendChild(el('span', 'steward-chip-option-label', t('stewardShell.chips.followGlobal')));
      follow.onclick = () => selectModelRoute({ ...route, model: '' });
      if (!route.none) list.appendChild(follow);
      // ② 常用：没有用量就整段不出现（不摆一个空标题）。
      if (model.recent.length) {
        list.appendChild(el('p', 'steward-chip-group', t('stewardShell.chips.groupRecent')));
        for (const row of model.recent) list.appendChild(modelRow(row, route));
      }
      // ③ 这个端点的全部模型（多 provider 时按 provider 分组，组标题就是它的 label）。
      for (const group of model.groups) {
        list.appendChild(el('p', 'steward-chip-group', group.label || t('stewardShell.chips.model')));
        for (const row of group.rows) list.appendChild(modelRow(row, route));
      }
      // ④ 「看起来不是文本模型」：折叠，不是隐藏 —— 行一直在 DOM 里、点了照样能选，
      //    标题明写「按名字猜的，可能猜错」，搜索命中时自动展开。
      if (model.fold.rows.length) {
        const fold = el('div', 'steward-chip-fold');
        const toggle = el('button', 'steward-chip-fold-toggle');
        toggle.type = 'button';
        toggle.dataset.chipFold = 'nonText';
        toggle.setAttribute('aria-expanded', model.fold.open ? 'true' : 'false');
        toggle.append(
          el('span', 'steward-chip-fold-title', t('stewardShell.chips.groupNonText')),
          el('span', 'steward-chip-fold-count', String(model.fold.rows.length)),
        );
        toggle.onclick = () => { foldOpen = !model.fold.open; draw(); };
        const body = el('div', 'steward-chip-fold-body');
        body.hidden = !model.fold.open;
        for (const row of model.fold.rows) body.appendChild(modelRow(row, route));
        fold.append(toggle, body);
        list.appendChild(fold);
      }
      // ⑤ 一条都没匹配上：如实说没匹配，而不是留一张空菜单让人以为坏了。
      if (model.empty && model.filtered) list.appendChild(el('p', 'steward-chip-option-hint', t('stewardShell.chips.noMatch')));
      // ⑥ 121-K5（§3.1 末条）：「设为新任务默认」—— 全菜单里【唯一】动全局的一项，所以它印在
      //    最后、单独一档、写的是这条线程此刻生效的那条路由。其余每一次点选都只 PATCH 本会话
      //    （零 /api/config 请求，这是本刀的反向断言面）。
      const asDefault = el('button', 'steward-chip-option steward-chip-default-action');
      asDefault.type = 'button';
      asDefault.dataset.chipAction = 'setDefault';
      asDefault.appendChild(el('span', 'steward-chip-option-label', t('stewardShell.chips.setAsDefault')));
      asDefault.onclick = () => { closeMenu(); setAsNewDefault(route); };
      if (!route.none) list.appendChild(asDefault);
    }
    draw();
    // 就地重画（尾部的「刷新模型列表」与行尾的「×」用）：只换 list 的内容，搜索框、尾部那三件、焦点
    // 一概不动。菜单已经关掉时 list 已被摘走 —— 与下面用量到货那条同一判据，什么都不做。
    // 注意这里【不】套用下面那条「指针停在菜单里就不重画」的守卫：那是防用量迟到把行序悄悄挪走；
    // 这两件是用户自己按下的，正停在这一行上，必须当场重画。
    redrawModelMenu = () => {
      if (!list.parentNode) return;
      syncCandidates();
      draw();
    };
    // ⑦ 121-K5：2.0 弹层独有的尾巴（思考／推理强度、刷新模型列表、管理服务商…）。宿主没注入
    //    就整段不出现 —— 抽屉与左栏看板密度的那两份菜单一个字没变。ctx 里多带一个 redraw：
    //    刷新换的是【候选来源】，重画在原菜单上进行，不关菜单（用户走查①）。
    if (modelMenuExtras && typeof modelMenuExtras.appendTail === 'function') {
      try { modelMenuExtras.appendTail(menu, { route, sessionId: session?.id, effort: quiet()?.effort?.(own), close: () => closeMenu(), redraw: () => { if (redrawModelMenu) redrawModelMenu(); } }); }
      catch { /* 尾巴画不出来不该把整张菜单拖垮 */ }
    }
    if (route.none && quiet() && !pendingFocus) pendingFocus = menu.querySelector('.steward-chip-option');
    // 用量晚到【一律不重画】这张已经开着的菜单（128f-⑤，Brief §4.2 第 21 条）。「常用」那几行插在列表顶部，
    // 到货时重画就是整段下挪约 43 px。124 起曾经只在「指针悬停在菜单里／焦点落在某一行上」时不重画（修的是
    // 「高亮整体偏了一行」）—— 那条保护只挡得住鼠标，触屏／笔与键盘用户没有悬停，下挪就落在他们手指／光标底下。
    // 晚到的「常用」不丢：缓存已经到货，下一次打开就画出来；而有意图的那一刻（指针进来／按下／焦点落上，见
    // buildChip）就已经在拉了，所以绝大多数第一次打开手上已经有它 —— 只有「一下点开」的那一次会晚一次。
    if (!usageRowsMemo) loadUsageRows(api).catch(() => {});
  }

  const BUILDERS = { permission: buildPermissionMenu, model: buildModelMenu, engine: buildEngineMenu }, own = { session: () => session, options: modelOptions, usage: () => usageRowsMemo, pick: selectModelRoute, patch: patchSession, purpose: () => picked, close: closeMenu, place: placeChipMenu, old: (kind, menu) => BUILDERS[kind](menu), focus: node => { pendingFocus = node; }, again: () => { if (openMenu) redrawChoice(openMenu, () => { quiet()?.menu(openMenu.dataset.kind, openMenu, own); render(); pendingFocus = null; }); }, adopt: next => { if (state) state.config = next; rerenderAllQuickSwitchChips(); announceConfigChanged('chips'); }, sorry: error => note(t('stewardShell.chips.changeFailed', { error: apiErrorWords(error, t) }), 'err') };

  const hydrated = new Set();
  async function toggleMenu(kind, purpose = null) {
    const chip = chips.get(kind);
    if (!chip) return;
    const wasOpen = openMenu === chip.menu;
    closeMenu();
    if (wasOpen || !sessionId && !offers()) return;
    // 补齐会话级事实再开菜单：不补的话紧凑模式下「跟随全局」与「真的定了档」会长得一模一样。
    if (typeof hydrate === 'function' && sessionId && !hydrated.has(sessionId)) {
      const id = sessionId;
      hydrated.add(id);
      const full = await Promise.resolve(hydrate(id)).catch(() => null);
      if (id !== sessionId) { try { onMenuIdle(); } catch { /* 同上 */ } return; }   // 期间宿主换了会话，这一趟作废
      if (full && typeof full === 'object') { session = full; render(); }
    }
    // 32 号文 §4（M1-b）：开合走 js/popover.js 那颗两壳共用的原语。anchor 是那枚 chip（点它一次开、
    // 再点一次关，toggle 由原语判）；layer 给的是【3.0 自己的菜单节点】—— 因此不新建 .popover、
    // 不外挂 body、位置交给 .steward-chip-wrap 那套已定的 CSS（place() 不跑）、关闭只 [hidden]=true
    // 不 remove。容器、类名、data-kind、role、menu.onkeydown 全部留在原地。
    popover(chip.button, () => {
      picked = purpose; if (!quiet()?.menu(kind, chip.menu, own)) BUILDERS[kind](chip.menu);
      // 117v-V2：那句说明摆在【开菜单这一处】，不摆进 buildModelMenu／buildEngineMenu ——
      // 紧凑模式（看板行）把引擎收进模型菜单的第一段（buildModelMenu 会调 buildEngineMenu），
      // 摆在两个 builder 里就会在同一张菜单上出两遍。摆在这里天然「一张菜单一句」，
      // 也不必为紧凑模式补一个 if。判据只认 kind，与「在不在跑」无关（见 STEWARD_SWITCH_NOTE_KINDS）。
      if (STEWARD_SWITCH_NOTE_KINDS.includes(kind) && !quiet()) {
        const switchNote = el('p', 'steward-chip-option-hint', t(STEWARD_SWITCH_NOTE_KEY));
        switchNote.dataset.chipNote = 'switch';   // 静态锁与真夹具都按这个属性数「出没出、出了几遍」
        if (engineOptions().length || resolveEngineRoute(session, config()).engine !== 'none') chip.menu.appendChild(switchNote);   // where there is nothing to choose from it says nothing
      }
    }, {
      layer: { mount: chip.menu.parentNode, node: chip.menu },
      onOpen: () => {
        openMenu = chip.menu;
        chip.button.setAttribute('aria-expanded', 'true');
        // 117j copy-P2-4/5：管家壳的 Esc 只有 steward-shell.js 那一处监听（走 stewardEscapeStack），
        // 所以这张菜单照旧要 push 自己那一个关闭器 + owns —— 改走 popover 之后这条接线【不能省】：
        // 少了它就「Esc 关不掉」，或者两路各关一层。
        releaseEscape = stewardEscapeStack.push(
          () => { if (!openMenu) return false; closeMenu(); return true; },
          // 菜单本体、以及打开它的那枚 chip：点这两处不算「点别处」。
          node => {
            if (!openMenu || !node) return false;
            if (openMenu.contains(node)) return true;
            const owner = chips.get(openMenu.dataset.kind);
            return Boolean(owner && owner.button && owner.button.contains(node));
          },
        );
        // 117x-M2：焦点必须在 hidden = false【之后】才交（藏着的元素 focus() 不动），而 popover 的
        // onOpen 正好跑在那一步之后。pendingFocus 由 buildModelMenu 在刚建菜单时记下（有搜索框才有）。
        if (pendingFocus) { const target = pendingFocus; pendingFocus = null; try { target.focus(); } catch { /* 宿主没有 focus 的环境 */ } }
        placeChipMenu(chip.menu);
      },
      onClose: forgetOpenMenu,
    });
  }

  // chip 上显示的当前值：权限显示档位人话（未设会话级则「跟随全局」），模型／引擎显示生效值。
  function valueFor(kind) {
    if (kind === 'permission') {
      const mode = session && session.permissionMode ? String(session.permissionMode) : '';
      return mode && STEWARD_PERMISSION_MODES.includes(mode)
        ? t(permissionLabelKey(mode, resolveEngineRoute(session, config())))
        : t('stewardShell.chips.followGlobal');
    }
    const route = resolveEngineRoute(session, config());
    if (kind === 'engine') {
      if (route.engine === 'openai') {
        const provider = (config().providers || []).find(item => item && item.id === route.providerId) || null;
        return provider ? providerDisplayLabel({ ...provider, label: serviceName(services(), provider) }, t) : String(route.providerId);
      }
      return route.engine === 'none' ? t('modelChoice.noneShort') : agentCliMeta(route.agentCliType).label;
    }
    return t('modelChoice.choose');
  }

  let shown = true;   // a line that prints no chips gets no words: setSession(next, false)
  function render() {
    for (const [kind, chip] of chips) {
      chip.button.classList.toggle('is-pinned', kind === 'permission' && Boolean(session && session.permissionMode));
      if (!shown) continue;
      const sentence = quiet()?.value(kind, own, chip.button);
      if (!quiet()) delete chip.button.dataset.level;
      if (chip.keyLabel && chip.labelKey && chip.keyLabel.textContent !== t(chip.labelKey)) chip.keyLabel.textContent = t(chip.labelKey);
      const name = kind === 'model' && !sentence && modelStateOf(session, config()) === 'ready' ? routeName(resolveEngineRoute(session, config())) : null;
      paintChipValue(chip, sentence ?? name?.text ?? valueFor(kind), kind === 'model' && sentence && chip.button.dataset.modelName, name?.full);
      chip.button.disabled = !sessionId && !offers();
      chip.button.classList.toggle('is-pinned', kind === 'permission' && Boolean(session && session.permissionMode));
    }
  }

  function buildChip(kind, labelKey) {
    const wrap = el('div', 'steward-chip-wrap');
    const button = el('button', 'steward-chip');
    button.type = 'button';
    button.dataset.chip = kind;
    button.setAttribute('aria-haspopup', 'true');
    button.setAttribute('aria-expanded', 'false');
    const value = el('span', 'steward-chip-value');
    const keyLabel = el('span', 'steward-chip-key', t(labelKey));
    button.append(keyLabel, value);
    button.onclick = () => toggleMenu(kind);
    // 128f-⑤（Brief §4.2 第 21 条「模型菜单首开会挪位」）：「常用」要的用量事实在【有意图】的那一刻就去拉 ——
    // 指针进来、按下、焦点落上 —— 不等菜单打开。修前开了才拉，约 140 ms 后到货、整段下挪约 43 px；指针悬停
    // 那条保护（见 buildModelMenu）挡得住鼠标，挡不住没有悬停的触屏／笔与键盘用户。仍是一次页面生命周期一趟
    // （loadUsageRows 模块级缓存），不轮询、不起计时器。
    if (kind === 'model') {
      const prefetch = () => { if (!usageRowsMemo) loadUsageRows(api).catch(() => {}); };
      for (const type of ['pointerenter', 'pointerdown', 'focusin']) button.addEventListener(type, prefetch);
    }
    const menu = el('div', 'steward-chip-menu');
    menu.setAttribute('role', 'menu');
    menu.dataset.kind = kind;
    bindChipKeys(menu);
    menu.hidden = true;
    wrap.append(button, menu);
    // U14 走查：kind 标签（权限／模型／引擎）是 mount() 那一刻用 t(labelKey) 焊死的 —— 布防在
    // 应用早期先起（可能还没等到 setLocale(en-US) 落定就画完了），从此没人再叫它重算。keyLabel
    // 与 labelKey 一起存进 chips，render() 里跟着值一起刷新，才能吃到 rerenderAllQuickSwitchChips()
    // /i18n:change 那条既有的重画通道（下面模块级只挂一次，见文件尾）。
    chips.set(kind, { button, value, menu, keyLabel, labelKey });
    return wrap;
  }

  function mount(container) {
    if (!container || !doc()) return null;
    host = container;
    chips.clear();
    while (host.firstChild) host.removeChild(host.firstChild);
    host.append(buildChip('permission', 'stewardShell.chips.permission'), buildChip('model', 'stewardShell.chips.model'));
    if (!compact) host.appendChild(buildChip('engine', 'stewardShell.chips.engine'));
    render();
    return host;
  }

  function setSession(next, printed = true) {
    const nextId = String((next && next.id) || '');
    if (nextId !== sessionId) closeMenu();
    sessionId = nextId;
    session = next || null;
    shown = printed;
    render();
    return session;
  }

  // 128f-⑫：登记进 LIVE_CHIPS（见模块头那段）。adopt 只收同一条线程的新会话，并像自己改完那样通知宿主。
  const peer = {
    sessionIdOf: () => sessionId,
    adopt: next => {
      if (!next || String(next.id || '') !== sessionId) return false;
      session = next;
      render();
      try { onChanged(next); } catch { /* 宿主刷新失败不该把 chip 打回旧值 */ }
      return true;
    },
    rerender: () => render(),
  };
  LIVE_CHIPS.add(peer);

  return Object.freeze({
    mount,
    setSession,
    closeMenu, open: (kind, purpose) => { if (!openMenu) void toggleMenu(kind, purpose); },   // the line above the input box (model-choice.js)
    render,
    // 117g/117h 复用时按需读：当前会话与生效路由（只读快照，不给写口）。
    currentRoute: () => resolveEngineRoute(session, config()),
  });
}

// 117o（用户第七轮走查②：「管家在规划的时候会把格式也输出出来，会先出现 {say:...} 这种」）：
// 管家回合的模型输出是一整个 JSON 信封，而 /api/steward/message 的 assistant_delta 是【原样】的
// 模型文本。修前前端把 delta 直接追加上屏，于是用户先看到半截 JSON，等 steward_reply 到了才
// 被替换成人话 —— 信封里的 why/acts 本来就不该在这一刻出现在对话流里（§8.1 原则 7）。
// 本函数只做一件事：从【到此刻为止的原始文本】里增量取出 say 已经吐出的那一段（转义已还原）。
// 取不到就回空串，调用方据此停在「···」：宁可少显示一拍，不许把系统内部格式端给用户。
// 放在这个零 import 的叶子模块里，单测才能脱开整个壳层依赖图直接 import 它。
const STEWARD_SAY_OPEN = new RegExp('"say"\\s*:\\s*"');
export function stewardSayFromPartial(raw) {
  const text = String(raw == null ? '' : raw);
  const open = STEWARD_SAY_OPEN.exec(text);
  if (!open) return '';
  let body = '';
  let escaped = false;
  for (let i = open.index + open[0].length; i < text.length; i++) {
    const ch = text[i];
    if (escaped) { body += '\\' + ch; escaped = false; continue; }
    if (ch === '\\') { escaped = true; continue; }   // 末尾孤立反斜杠：等下一片 delta
    if (ch === '"') break;                              // say 已经收尾
    body += ch;
  }
  // 尾部可能停在半个 unicode 转义上，JSON.parse 会炸 —— 先丢掉那半截。
  const safe = body.replace(new RegExp('\\\\u[0-9a-fA-F]{0,3}$'), '');
  // 路径里没转义的反斜杠（C:\work\new）会让整段解析失败；终态由服务端修好，这里只保证边写边看得见。
  const fixed = body.replace(/[A-Za-z]:(?:\\(?!\\)[^\s"\\]*)+/g, part => part.replace(/\\/g, '\\\\')).replace(/\\\\|\\(?!["\\/bfnrtu])/g, '\\\\');
  for (const text of [safe, fixed]) { try { return JSON.parse('"' + text + '"'); } catch { /* next */ } }
  return '';
}
// 历史里没有盖章的回答（停止、崩溃、旧版本留下的）只有模型的原始文本。是内部信封就取 say，取不到就回空串，绝不把 JSON 端给用户。
export function stewardReadableContent(raw) {
  const text = String(raw == null ? '' : raw);
  if (!/^\s*(?:```\w*\s*)?[{[]/.test(text) && !/"(?:say|acts)"\s*:/.test(text)) return text;
  return stewardSayFromPartial(text);
}
