'use strict';

// EC-D：运行时引擎状态、Provider 配置、设置保存与诊断领域。
import { isNextLook } from './look.js';
import { state } from './state.js';
import { downloadPrivacyExport } from './privacy-export.js';
import { mountPrivacySettings, renderPrivacyIndicators as renderSavedPrivacyIndicators } from './privacy-settings.js';
import { mountDataBackupSettings } from './data-backup-settings.js';
import { bindModelSelect, providerModels, agentModels, publishProviderModels, publishAgentModels, refreshModelSelects } from './model-catalog.js';
import { fillProviderSelect } from './model-catalog.js';   // W6：「模型分配」每一行服务商下拉的唯一选项构建器

import { api, apiErrorInfo, openPlace } from './net.js';   // 107-S2：掩码闸的拒绝要按【码】分支，不按中文（否则又是一句「请求失败。」）
import { $, el, autoGrow, setStatus, setStatusDetail, toast, chatProviders, presetDisplayLabel, stripWrappingQuotes, looksAbsolutePath, workspaceKey } from './util.js';
import { visibleText } from './permission-summary.js';
import { tellMcpRest } from './settings-operations.js';
import { createSettingsGate, REBASED_SETTINGS, newestConfig, rebaseSettings, canonicalJson, rebaseProvidersDraft, parseContextWindow, announceConfigChanged, pathMiddleEllipsis } from './util.js';   // 走查 P0：配置换新的那一个事件（管家「先接模型」闸听它）；走查 P1：长路径中间省略
import { detectLocale, getLocale, hasTranslation, ownName, setLocale, t, tCount } from './i18n.js';
import { componentFailure, componentLines, componentNews, componentNewsMark } from './component-rules.js';   // 扩展组件自己声明的规矩与「先更新哪一个」,写成句子
import { componentWordsParts, keepComponentsPlace, toolboxSaver, withName } from './component-words.js';   // 组件带来的触发词、短规则、只读申请
// 118b: 体检项 id -> 人话(label/hint/next/severity)的唯一映射表,以及「怎么办」的落点定义。
import { describeHealthItem, healthSummaryText, HEALTH_ACTIONS, HEALTH_ALIAS_IDS } from './health-i18n.js';
// 118b: 「怎么办」跳手册时复用经典壳登记的那一个阅读器实例(见 help-viewer.js 的登记处说明)。
import { openSharedHelpDoc } from './help-viewer.js';
// 118e: 本机零配置预设(Ollama / LM Studio)的三条纯判定 -- 免 Key、探测失败的人话、手册小节锚点。
// 事实源在 onboarding-wizard.js(零 import 的纯函数层),设置页与向导共用同一口径,不各写一份。
import { providerKeyOptional, localEndpointDownKey, LOCAL_MODELS_ANCHOR_KEY, ONBOARDING_MANUAL_DOC_ID, validateBaseUrlShape } from './onboarding-wizard.js';
// 每个 Agent CLI 的知识（品牌名、路径键、思考强度档位、头像字母……）只问这一张登记表（ENGINEERING-SPEC §11.1）。
import { AGENT_CLI_DEFAULT_ID, agentCliMeta, agentCliRetired, knownAgentCliMeta, normalizeAgentCliType, offeredAgentCli, offeredAgentCliIds } from './agent-cli-registry.js';
import { claudeCodeHidden, paintClaudeCodeStatus, showClaudeLeftBehind } from './claude-code-use.js';
import { answererOf, modelStateOf, settingsChoose, unroutedRoute } from './model-choice.js';
import { createAgentCliFollow } from './boot-failure.js'; import { showDesktopHands } from './desktop-hands.js';
// 服务商线协议(provider.apiStyle)只问这一张表(58 号方案批 1;键集合与服务端 04i PROVIDER_WIRE_PROTOCOLS 相同)。
import { PROVIDER_API_STYLE_DEFAULT, PROVIDER_API_STYLES, normalizeProviderApiStyle, providerApiStyleMeta, providerDisplayLabel, PROVIDER_REASONING_EFFORT_CHOICES, ANTHROPIC_THINKING_CHOICES } from './provider-api-styles.js';
import { connectionParts, failureActions, forgetConnectionRows, placeText, problemsText, setKeyPlace } from './provider-connection.js';   // 3.4：这家服务怎么连（地址照写、参数、密钥放哪、请求头、备用地址）
import { stripProviderEndpointSuffix, inferProviderApiStyleFromUrl, isAnthropicOfficialUrl, stepAutoProviderStyle, providerBaseIsLocalOrLan } from './provider-api-styles.js';
// 2026-10 设置补全：修前没有任何控件的约 70 个 config 键，由这一张目录统一渲染、回填、即存。
import { mountSettingsCatalog, fillSettingsCatalog, catalogPatch, showComponentEntryGap, formFields, mountSettingsForms, fillSettingsForms, formStored, formShown, bindSettingChange } from './settings-catalog.js';
import { mountReadAloudSettings } from './read-aloud.js'; import { typedIn } from './settings-unsaved.js';

export function renderPrivacyIndicators(onOpen) {
  renderSavedPrivacyIndicators(state.config, onOpen);
}

// 118a: the ONE place a PROVIDER_PRESETS template turns into a providers[] entry. Extracted from
// addProviderFromPreset() verbatim (zero behavior change) so the welcome wizard writes byte-identical
// provider entries instead of growing a second serializer. `existingIds` is the list of ids already in
// the draft/config; a collision gets the historical `<id>-2`, `<id>-3` suffix.
export function providerDraftFromPreset(preset, existingIds = []) {
  if (!preset) return null;
  const taken = new Set((Array.isArray(existingIds) ? existingIds : []).map(value => String(value || '')));
  let id = preset.id;
  let n = 2;
  while (taken.has(id)) { id = `${preset.id}-${n++}`; }
  return {
    // 第三波 M4：显示名按界面语言取（presetDisplayLabel 查 provider.preset.<id>.label，查不到才退回服务端那句中文），
    // 否则英文界面里新建的「自定义」卡名字是「自定义 (OpenAI 兼容 / 内网自建)」并随之落盘。
    id, label: presetDisplayLabel('provider', preset) || preset.label || id, type: 'openai-compat',
    baseUrl: preset.baseUrl || '', apiKey: '',
    model: preset.defaultModel || (preset.models && preset.models[0] && preset.models[0].id) || '',
    models: (preset.models || []).map(m => ({ id: m.id, label: m.label || m.id })),
    reasoning: !!preset.reasoning, systemPrompt: '', temperature: '',
    // v1.7: DeepSeek 预设模板带 apiStyle:'responses'(走官方新增的 Responses API, Codex/agent 工具循环)。
    // 其它预设不带 → providerCard 里默认 chat, 行为与旧版完全一致。
    ...(preset.apiStyle ? { apiStyle: preset.apiStyle } : {}),
    // v1.8.2: DeepSeek 预设声明 serverWebSearch:true(Responses 服务端 web_search)。
    // 透传进草稿,否则从 UI 添加的 DeepSeek 会静默退化为本地搜索保底(后端 sanitize 兜底默认 false)。
    ...(preset.serverWebSearch ? { serverWebSearch: true } : {}),
    connection: {},   // 这家没有另设怎么连。编号可能是刚删掉的那家用过的：不写明，服务端会当成“不知道有这一项”而沿用旧的
  };
}

// 2026-10(用户报「Anthropic API 接入有问题、太复杂」):向导与设置页共用的「按地址收拾草稿」—— 剥掉粘进来的端点后缀
// (…/v1/messages、…/chat/completions、…/responses),草稿没写协议(缺省 chat)而地址明显是另一种协议时补上(如
// https://api.deepseek.com/anthropic → anthropic)。只在草稿上改,返回同一个对象。
export function normalizeProviderDraftEndpoint(draft) {
  if (!draft || typeof draft !== 'object') return draft;
  const raw = String(draft.baseUrl || '');
  const inferred = inferProviderApiStyleFromUrl(raw);
  if (!draft.apiStyle && inferred && inferred !== PROVIDER_API_STYLE_DEFAULT) draft.apiStyle = inferred;
  draft.baseUrl = draft.connection?.exact === true ? raw.trim() : stripProviderEndpointSuffix(raw);
  return draft;
}

// 2026-10:服务端按稳定 code 报「测试连接」的失败(密钥 / 地址 / 模型 / 连不上 / 缺模型名),这里取本地化文案;地址不对时再按协议
// 补一句 Base URL 的写法。没有 code 的老形状照旧取服务端那句。
const PROVIDER_TEST_ERROR_KEYS = Object.freeze({
  'provider.test_unauthorized': 'unauthorized', 'provider.test_not_found': 'notFound', 'provider.test_model_rejected': 'modelRejected',
  'provider.test_unreachable': 'unreachable', 'provider.test_needs_model': 'needsModel', 'provider.test_failed': 'failed',
  'provider.test_wrong_protocol': 'wrongProtocol', 'provider.test_no_credit': 'noCredit',
  'provider.test_key_place': 'keyPlace', 'provider.test_no_place': 'noPlace', 'provider.test_redirected': 'redirected', 'provider.test_certificate': 'certificate', 'provider.test_certificate_unknown': 'certificateUnknown',
  'provider.test_unreachable_proxy': 'unreachableProxy', 'provider.test_proxy_failed': 'proxyFailed', 'provider.test_proxy_refused': 'proxyRefused', 'provider.test_proxy_password': 'proxyPassword',
});
// 这次没通、而设置「网络」里有一项帮得上(服务端 11h 在回包里点名):一枚带过去的按钮。
export function networkSettingButtons(payload, openTab) {
  const key = payload && payload.setting;
  if (key !== 'trustSystemCertificates' && key !== 'networkProxyMode') return [];
  const button = el('button', 'btn-sm prov-network-setting', t('provider.testError.openNetwork.' + key));
  button.type = 'button';
  button.onclick = () => { openTab('network', true); $('setcat_' + key)?.scrollIntoView({ block: 'center' }); $('setcat_' + key)?.focus(); };
  return [button];
}
// 住在模块顶层并导出:设置页(下面工厂里的 paintProviderTestFailure)与向导(session-experience.js 注入)「测试连接」的失败文案同一张表、同一个函数,不各写一份。
export function providerTestErrorText(payload) {
  if (payload?.code === 'provider.connection_invalid') return problemsText(payload.problems);
  const coded = payload && PROVIDER_TEST_ERROR_KEYS[payload.code];
  if (coded) {
    const line = t('provider.testError.' + coded, { detail: String(payload.detail || ''), target: String(payload.target || ''), proxy: String(payload.proxy || ''), asked: Number(payload.asked) || 0, current: t(providerApiStyleMeta(payload.apiStyle).labelKey), working: t(providerApiStyleMeta(payload.workingApiStyle).labelKey) });
    const has = coded === 'modelRejected' && Array.isArray(payload.models) ? payload.models.map(model => String(model?.id || '')).filter(Boolean) : [];
    if (has.length) return line + ' ' + t('provider.testError.modelNames', { names: has.slice(0, 8).join(t('common.listSeparator')) + (has.length > 8 ? '…' : '') });
    return coded === 'notFound' ? line + (payload.address ? ' ' + t('provider.testError.askedAddress', { address: payload.address }) : '') + ' ' + t('provider.apiStyle.urlHint.' + normalizeProviderApiStyle(payload.apiStyle)) : line;
  }
  const raw = payload && payload.error;
  if (typeof raw === 'string' && raw) return raw;
  if (raw && typeof raw === 'object' && raw.message) return String(raw.message);
  return t('provider.testFailure');
}

// 有人正在这张卡的手动模型清单里写字：测试找到的模型等他离开那格再并进来，否则下一个字就把它们从草稿里抹掉。
function whenManualListIsLeft(card, work) {
  const list = document.activeElement;
  if (list?.dataset?.provField !== 'manualModels' || !card?.contains(list)) { work(); return; }
  const left = () => {
    if (document.activeElement === list) return;   // 只是切走了窗口，光标还在这格里
    list.removeEventListener('blur', left);
    work();
  };
  list.addEventListener('blur', left);
}

// 数据不在平时的位置(13bp startNotice):设置页「备份与恢复」有同一句话;要带用户去别处看的两句,条上另有说法。
const START_NOTICE_DATA = Object.freeze({ 'place-missing': 'dataBackup.noticeBar.place-missing', 'move-unreadable': 'dataBackup.noticeBar.move-unreadable',
  'move-cancelled': 'dataBackup.notice.move-cancelled', 'move-waits': 'dataBackup.notice.move-waits' });
// 3.3：QQ 与飞书机器人去掉了。配置过的人在启动条里读到一次：消息和密钥还在哪里。关掉那条就不再说（按浏览器记）。
const FORMER_BOTS_READ = 'wcw.formerBotsRead';
export function formerBotsEntry(bots) {
  if (!bots || typeof bots !== 'object') return null;
  try { if (localStorage.getItem(FORMER_BOTS_READ) === '1') return null; } catch { /* storage unavailable */ }
  const parts = [t('startNotice.formerBots')], connections = Number(bots.connections) || 0, messages = Number(bots.messages) || 0;
  if (connections) parts.push(tCount('startNotice.formerBotsConnections', connections));
  if (messages) parts.push(tCount('startNotice.formerBotsMessages', messages));
  if (bots.file) parts.push(...(connections || messages ? [] : [t('startNotice.formerBotsPlain')]), t('startNotice.formerBotsFile', { file: String(bots.file) }));   // 数不出来就不说数目
  if (bots.keys) parts.push(t('startNotice.formerBotsKeys'));
  return { text: parts.join(' '), next: t('startNotice.formerBotsNext') };
}
function rememberFormerBots(bots) { if (bots) try { localStorage.setItem(FORMER_BOTS_READ, '1'); } catch { /* said again next time */ } }
// 上一次没启动起来时的第二句:怎么办。文件里那句(13 startErrorNextText)只有中文,而且说的是「再启动一次」,看到这条时已经启动好了。
const START_NOTICE_NEXT = Object.freeze({ 'port-unavailable': 'startNotice.next.portUnavailable', 'data-dir-unwritable': 'startNotice.next.dataDirUnwritable', 'startup-failed': 'startNotice.next.startupFailed' });
// 导入一个连接器（从文件夹、从缺清单那张卡）。同一个 id 已经有了：先把新旧两条命令摆出来问，点了头才换；回 null = 不换。问的这会儿哪一份变了，服务端会再问一次。
// send(点头的那一份, 它的 id)：第一次两个都是空。
async function importMcpAsked(send, confirmed = '', id = '') {
  try { return await send(confirmed, id); }
  catch (error) {
    const { code, params: was } = apiErrorInfo(error);
    if (code !== 'mcp.id_exists') throw error;
    const plain = text => visibleText(String(text).replace(/[\r\n\u0085\u2028\u2029]+/g, ' ⏎ '));   // 清单里的换行不能装成下一行字
    const line = one => plain(one.command) + (one.folder ? '\n' + t('mcp.replace.folder', { p1: plain(one.folder) }) : '');
    const names = (key, list) => (list.length ? t(key, { p1: list.slice(0, 20).map(plain).join(t('common.listSeparator')) + (list.length > 20 ? ' …[+' + (list.length - 20) + ']' : '') }) : '');
    const ask = [t('mcp.replace.question', { p1: plain(was.label), p2: plain(was.id) }), ...(was.sameStart ? [t('mcp.replace.sameStart') + '\n' + line(was.now)] : [t('mcp.replace.now') + '\n' + line(was.now), t('mcp.replace.next') + '\n' + line(was.next)]),
      ...(was.steers?.length ? [t('mcp.replace.steers') + '\n' + was.steers.slice(0, 8).map(plain).join('\n') + (was.steers.length > 8 ? '\n…[+' + (was.steers.length - 8) + ']' : '')] : []), names('mcp.replace.goes', was.goes), names('mcp.replace.sets', was.sets), names('mcp.replace.lost', was.lost), t('mcp.replace.keeps')].filter(Boolean).join('\n\n');
    return confirm(ask) ? importMcpAsked(send, was.confirm, was.id) : null;
  }
}
const importMcpFolder = folder => importMcpAsked(confirmed => api('/api/mcp/import-folder', { method: 'POST', body: JSON.stringify({ path: folder, ...(confirmed ? { confirm: confirmed } : {}) }) }));
const importMcpServer = server => importMcpAsked((confirmed, id) => api('/api/mcp/import-config/apply', { method: 'POST', body: JSON.stringify({ servers: [server], ...(confirmed ? { confirm: { [id]: confirmed } } : {}) }) }));
// visionNow describes the selected model. Only the service-wide choice is saved.
function visionChoice(p) {
  const box = el('label', 'prov-cap-field prov-effort prov-vision'), pick = el('select'), note = el('p', 'field-help muted prov-cap-hint');
  for (const mode of ['auto', 'on', 'off']) { const one = el('option', '', t('provider.media.' + mode)); one.value = mode; pick.append(one); }
  pick.value = p.vision === undefined ? 'auto' : p.vision ? 'on' : 'off';
  box.say = () => {
    const now = p.visionNow || {}, model = p.model || providerModels(p)[0]?.id || '', known = model && now.model === model && now.by !== 'person';
    note.textContent = pick.value === 'off' ? t('provider.vision.off') : pick.value === 'on' ? '' : (known ? t(`provider.vision.now.${now.by}.${now.vision ? 'yes' : 'no'}`, { model }) + ' ' : '') + t('provider.vision.auto');
  };
  // A choice of the person is not an old card: the snapshot it was made against goes, or a save would take it for one.
  pick.onchange = () => { if (pick.value === 'auto') delete p.vision; else { p.vision = pick.value === 'on'; delete p.visionNow; } box.say(); };
  box.append(el('span', 'prov-cap-caption', t('provider.vision')), pick, note); box.say();
  return box;
}
// 没起来的那一句人话；机器自己的话（代号、它最后打印的几行）收在「技术详情」里。
function failureParts(failure) {
  if (!failure) return [];
  const detail = el('details', 'error-card-detail');
  detail.append(el('summary', '', t('health.tech.toggle')), el('div', 'error-card-raw', failure.detail));
  return [el('p', 'field-help toolbox-error', failure.text), detail];
}
// 失败卡上的「改密钥」：直接到不认密钥的那一家，光标在它的密钥框里。那一格里是掩码（服务端不把密钥发到页面上来），整个选中，
// 贴进去就是换掉。这条路从不把那一格亮出来：上次点开过小眼睛，也先合上。没有这一家（删了、或是命令行引擎）就停在这一页。
function focusProviderKey(providerId) {
  const card = [...($('providersList')?.querySelectorAll('.prov-card') || [])].find(node => providerId && node.dataset.providerId === String(providerId));
  const field = card?.querySelector('.prov-key-wrap input');
  if (!field) return false;
  field.type = 'password'; card.querySelector('.prov-key-eye')?.classList.remove('on');
  card.scrollIntoView({ block: 'nearest' }); field.focus(); field.select();
  return true;
}
// 一张服务商卡的密钥框。卡上记下它是哪一家（focusProviderKey 照着找），框自己带上说得出是哪一家的名字。
function providerKeyInput(card, p, keyOptional) {
  card.dataset.providerId = p.id;
  const ki = el('input'); ki.type = 'password'; ki.autocomplete = 'off'; ki.value = p.apiKey || '';
  ki.placeholder = keyOptional ? t('provider.apiKeyOptionalPlaceholder') : 'sk-...';
  ki.setAttribute('aria-label', (p.label || p.id) + ' · ' + t('provider.apiKey'));
  ki.oninput = () => { p.apiKey = ki.value; };
  return ki;
}

// What the search for the command line programs found (boot-failure.js createAgentCliFollow): only that is taken over, not the
// settings as a whole. In the two path boxes of the settings it replaces what the page had put there itself, not what somebody
// is typing. writing: a save of the settings is on its way, and its answer brings the newer paths.
function keepCliSearch(state, fresh, writing) {
  if (!state.status) return false;
  const paths = formFields().filter(field => field.cliPath).map(field => ({ field, node: $(field.id), shown: formShown(field, state.config, state.status) }));
  for (const key of ['health', 'detectedClaudePath']) state.status[key] = fresh[key];
  delete state.status.agentCliSearching;
  // A switch change from another window can arrive while the path probe is in flight.
  const keys = ['claudePath'];
  if (state.config.useClaudeCode == null) keys.push('useClaudeCode', 'activeProvider', 'lastUsedEngineRoute');
  if (!writing) for (const key of keys) if (fresh.config?.[key] !== undefined) state.config[key] = fresh.config[key];
  for (const { field, node, shown } of paths) if (node && node !== document.activeElement && node.value === shown) node.value = formShown(field, state.config, state.status);
  paintClaudeCodeStatus({ t, config: state.config, status: state.status });
  return true;
}
// 设置 →「集成 / MCP」里桌面组件那一行状态。128f-③ 从 fillSettings 里单拎出来:探测跟进拿到结果后只重画这一行,
// 不整页回填(fillSettings 会把用户正在改的输入框冲回服务端的值)。
function renderDesktopMcpStatus() {
  const dmStat = $('cfgDesktopMcpStatus');
  if (!dmStat) return;
  const info = (state.status && state.status.desktopMcp) || null;
  if (!info || info.enabled === false) dmStat.textContent = t('mcp.notEnabled');
  else if (info.probing) dmStat.textContent = t('mcp.probing');
  else if (info.resolved && info.resolved.command) dmStat.textContent = t('mcp.desktopFound') + info.resolved.command + (info.resolved.args && info.resolved.args.length ? ' ' + info.resolved.args.join(' ') : '');
  else if (info.detected && info.detected.command) dmStat.textContent = t('mcp.probed') + info.detected.command + (info.detected.args && info.detected.args.length ? ' ' + info.detected.args.join(' ') : '');
  else dmStat.textContent = t('mcp.notFound');
}

function adoptProvidersInPlace(current, next) {
  const live = new Map(current.filter(p => p?.id).map(p => [String(p.id), p]));
  return next.map(p => {
    const same = p?.id ? live.get(String(p.id)) : null;
    if (!same || same === p) return p;
    for (const key of Object.keys(same)) if (!Object.prototype.hasOwnProperty.call(p, key)) delete same[key];
    Object.assign(same, p);
    return same;
  });
}
function providersListFocused() {
  const box = $('providersList');
  const active = document.activeElement;
  return Boolean(box && active && active !== document.body && box.contains(active));
}

export function createProviderSettingsDomain({
  visibleThreadId = () => String(state.currentSession?.id || ''),
  apiErrText = error => String(error && error.message || error || ''),
  // 121-K5：顶栏那枚 #modelChip 退役，这条注入随之改名 —— 要刷的是线程头那一组 chip（会话级），
  // 刷的理由一字未变：全局配置刚变，「跟随全局」的显示值要跟上。
  onEngineConfigChanged = () => {},
  // 128f-⑫（审计 D）：缺清单弹窗「一键应用」之后「MCP 运维」那张表重读（settings-operations 那一份）。
  refreshMcpOps = async () => {},
  updateAgentTeamButton = () => {},
  applyTheme = () => {},
  applyUiMode = () => {},
  renderWorkspacePicker = () => {},
  fetchCapabilities = async () => null,
  updateSkillBadge = () => {},
  buildEmptyState = () => null,
  popover = () => null,
  populateSubagentPreferenceSelects = () => {},
  buildModal = () => null,
  refreshSessions = async () => {},
  openSession = async () => {},
  switchTab = () => {},
  // 118b: 体检行「怎么办」要能切到设置里的目标页签。走注入而不是在 DOM 里点那个按钮,是因为需要 force:
  // 简易模式会把非白名单页签(集成 / MCP、更新中心)收敛回「基础」,而体检页的「怎么办」正是 SPEC 说的
  // 「明确的排障逃生门」,必须直达。
  switchSettingsTab = () => {},
  openToolPane = () => {},
  runTool = async () => {},
  updateContextMeter = () => {},
  // 117a: 管家壳是第三种壳模式，它的可选性由 config.stewardEnabledV1 决定。config 只在这里刷新，
  // 所以「第三项能不能选」的同步点也只有这里一处（判据住 steward-shell.js，本文件不复制门）。
  syncStewardShellAvailability = () => {},
  // 117e: the steward settings tab re-seeds from the same config refresh (its own panels lazy-load).
  fillStewardSettings = () => {},
} = {}) {
  // app.js 装载时就到这里，语言文件要到 boot() 才读：还没有的文字先空着（i18n 的 setLocale 按 data-i18n 补上），不向 t() 要。
  if (typeof document !== 'undefined' && typeof document.querySelector === 'function') mountSettingsForms({ t: key => (hasTranslation(key) ? t(key) : '') });
// 128f-③(48 号文 §2-c):服务端在桌面组件的 Python 探测还在飞时不再让 /api/status 等它,而是回 desktopMcp.probing。
// 这里起一个【有界】跟进(每 1.5 s 一发,至多 60 s,同一时刻只一条),拿到非 probing 的那一份后【只】替换
// desktopMcp／health／mcpConfigPath 三个字段、只重画桌面那一行与体检面板 —— 不调 fillSettings、不动别的字段。
const { settingsUnread, settingsRead, builtOnNothing, ...gate } = createSettingsGate({ state, saved: () => configWriteSeq > 0, read: () => readStatus(), fill: () => fillSettings() });
let desktopProbeFollow = null; const followAgentCliSearch = createAgentCliFollow({ api, state, take: fresh => { if (keepCliSearch(state, fresh, configWritesInFlight)) { updateEngineDependentUI(); announceConfigChanged('status'); renderStatusLine(); renderDoctor(); } } });   // updateEngineDependentUI: also the empty state and the head of the thread
const DESKTOP_PROBE_FOLLOW_MS = 1500;
const DESKTOP_PROBE_FOLLOW_TRIES = 40;
function followDesktopMcpProbe() {
  if (desktopProbeFollow || !(state.status && state.status.desktopMcp && state.status.desktopMcp.probing)) return;
  desktopProbeFollow = (async () => {
    try {
      for (let i = 0; i < DESKTOP_PROBE_FOLLOW_TRIES; i++) {
        await new Promise(resolve => setTimeout(resolve, DESKTOP_PROBE_FOLLOW_MS));
        if (!(state.status && state.status.desktopMcp && state.status.desktopMcp.probing)) return; // 别处已刷到结果
        let fresh = null;
        try { fresh = await api('/api/status'); } catch { continue; }
        if (!fresh || !fresh.desktopMcp || fresh.desktopMcp.probing) continue;
        if (!state.status) return;
        state.status.desktopMcp = fresh.desktopMcp;
        state.status.health = fresh.health;
        state.status.mcpConfigPath = fresh.mcpConfigPath;
        renderDesktopMcpStatus();
        renderDoctor();
        return;
      }
    } finally { desktopProbeFollow = null; }
  })();
}
// W6：设置页改成「改了就存」之后，一发慢的 GET /api/status（体检页、导入 MCP 之后都会拉）若在几次即存【之后】才回来，
// 会把 state.config 换回发请求那一刻的旧快照 —— 下一次即存的补丁（主模型写 providers[].model、管家两档合并
// stewardThreadModels、工作区清单）就从这份旧值上构造，等于把刚存的改动又写回去（真浏览器件 settings-ia 抓到过）。
// 判据：请求在飞期间有一次配置保存落了盘，就保留那次保存回包里的 config（它更新），状态其余字段照常换新。
// 补一种:保存【还在飞】(没回包)时状态先回来 —— 修前只认「已落盘」那一种,于是旧快照照样换进 state.config,
// 下面 fillSettings() 又按旧值重画设置页:主模型下拉被画回上一家,保存回包之后也没人再画(settings-ia S2b
// 在慢机器上稳定复现:下拉停在 fake、配置里已是 qwen)。在飞期间保留当前 state.config,也不重画设置页 ——
// 页上此刻显示的就是用户刚选的值,那次保存回包会把 state.config 换成服务端的新值。
let configWriteSeq = 0, configWritesInFlight = 0, statusSeq = 0, appliedStatus = 0;
const afterWrites = new Set();
function refreshStatus(options) { return options?.settingsOnly ? readStatus(true) : gate.refreshStatus(); }
async function readStatus(settingsOnly = false) {
  const request = ++statusSeq, seqAtRequest = configWriteSeq;
  const fresh = await api('/api/status', isNextLook() && $('lookSettingsSearch') ? { signal: AbortSignal.timeout(15000) } : {});
  if (request < appliedStatus) return;
  if (!fresh?.config || typeof fresh.config !== 'object' || Array.isArray(fresh.config)) throw new Error('Incomplete settings status');
  appliedStatus = request;
  const first = settingsUnread(), writeRaced = !first && (configWriteSeq !== seqAtRequest || configWritesInFlight > 0);   // 头一回读到：手里那份是空的，不能拿它盖掉读回来的
  // A push can be newer than the reply to our own save. Read it again once that reply has landed.
  if (settingsOnly && writeRaced) {
    if (configWritesInFlight) await new Promise(done => afterWrites.add(done));
    return request === appliedStatus ? readStatus(true) : undefined;
  }
  if (writeRaced) fresh.config = state.config;
  state.status = fresh; state.config = fresh.config;
  renderPrivacyIndicators();
  for (const provider of state.config.providers || []) provider.models = providerModels(provider);
  applyTheme(state.config.theme || 'dark');
  applyUiMode(state.config.uiMode || 'pro'); // v0.9-S1 (C1)
  renderWorkspacePicker(); // v0.9-S3 (C3): reflect the default/session workspace once config is loaded
  // 121-K5：顶栏那两枚 chip（#modelChip / #permChip）与隐藏的 #permSelect 一起退役 —— 线程的
  // 权限／模型／引擎由线程头那一组 chip 画（会话级），新任务的两个默认值在盾牌与模型菜单里改。
  onEngineConfigChanged();
  updateEngineDependentUI();
  if (first || configWritesInFlight === 0) fillSettings();
  announceConfigChanged('status');   // 走查 P0：依赖 config 的读面（管家「先接一个模型」闸）听这一个事件重判
  renderStatusLine();
  renderStartNotice(); // 118c: 启动提示条(上次启动失败 / 本次改用端口)
  renderDoctor();
  if (settingsOnly) return; // A settings write does not require another provider probe.
  refreshModels(); // background: enrich the model list from the proxy without blocking status
  fetchCapabilities(false); // v0.8-S6: refresh the capability badge (cached; one-shot on status refresh)
  followDesktopMcpProbe(); followAgentCliSearch(); // 128f-③: 桌面组件还在探测时有界跟进,拿到结果只重画那两处;命令行程序同理
  try { announceNewToolboxComponents(); } catch (error) { console.warn('[toolbox] announce failed', error); }
  followToolboxStartup(); // toolbox 组件还在起时有界跟进:起好之后语音识别会被自动配上,页面得知道
}
// 开箱即用的最后一步在页面这头:桌面壳一见服务就绪就加载页面,而 toolbox 组件(本地语音识别之类)这时多半还在起 ——
// 服务端要等它健康了才把它配成语音识别端点。不跟进的话,用户看到的是一枚「待开启」的灰麦克风,要刷新页面才变亮。
// 与 followDesktopMcpProbe 同模具:有界(每 1.5 s 一发、至多 30 s、同一时刻只一条),等到没有组件处在 starting／idle 就
// 整份 refreshStatus 一次(config 变了,麦克风、设置页、提示都靠那一趟);自己不改任何状态。
let toolboxFollow = null;
const toolboxSettling = status => ((status && status.toolbox && status.toolbox.components) || []).some(c => c.enabled !== false && (c.state === 'starting' || c.state === 'idle'));
function followToolboxStartup() {
  if (toolboxFollow || !toolboxSettling(state.status)) return;
  toolboxFollow = (async () => {
    try {
      for (let i = 0; i < 20; i++) {
        await new Promise(resolve => setTimeout(resolve, 1500));
        let fresh = null;
        try { fresh = await api('/api/status'); } catch { continue; }
        if (toolboxSettling(fresh)) continue;
        toolboxFollow = null;
        await refreshStatus();
        return;
      }
    } finally { toolboxFollow = null; }
  })();
}
function normalizeConversationRoute(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const model = String(raw.model || '').trim();
  if (raw.engine === 'openai') {
    const providerId = String(raw.providerId || '').trim();
    return providerId ? { engine: 'openai', providerId, model } : null;
  }
  if (raw.engine === 'agent' || raw.engine === 'claude') {
    return { engine: 'agent', agentCliType: normalizeAgentCliType(raw.agentCliType), model };
  }
  return null;
}
function currentConversationRoute() {
  const explicit = normalizeConversationRoute(state.currentSession?.engineRoute);
  if (explicit) return explicit;
  const messages = Array.isArray(state.currentSession?.messages) ? state.currentSession.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.role !== 'assistant') continue;
    const inferred = normalizeConversationRoute(answererOf(msg));
    if (inferred) return inferred;
  }
  const providerId = String(state.config?.activeProvider || '').trim(), follow = unroutedRoute(state.config);
  if (follow !== undefined) return follow || { engine: 'none', model: '' };   // no model is chosen, or it was in another thread
  if (providerId && providerId !== 'claude-cli') {
    const provider = (state.config?.providers || []).find(item => item && item.id === providerId);
    return { engine: 'openai', providerId, model: String(provider?.model || '') };
  }
  return { engine: 'agent', agentCliType: normalizeAgentCliType(state.config?.agentCliType), model: String(state.config?.model || '') };
}
// The model id currently in effect for the opened conversation. Global config is only the fallback used
// before a session exists; switching sessions restores that session's pinned route.
function currentModelId() { return currentConversationRoute().model || ''; }
// True when a native OpenAI-compatible provider is the active engine (activeProvider is a non-empty
// string other than the legacy 'claude-cli' sentinel). This is the single gate for provider-mode UI.
function isProviderMode() {
  return currentConversationRoute().engine === 'openai';
}
// The active provider object (or null in Claude mode / if the id is missing).
function activeProviderObj() {
  if (!isProviderMode()) return null;
  const route = currentConversationRoute();
  return (state.config.providers || []).find(p => p.id === route.providerId) || null;
}
function currentAgentCliType() {
  return normalizeAgentCliType(String(currentConversationRoute().agentCliType || offeredAgentCli(state.config?.agentCliType)));
}
function currentAgentCliLabel() {
  return agentCliMeta(currentAgentCliType()).label;
}
function currentAgentCliPath() {
  const { pathKey, detectedKey } = agentCliMeta(currentAgentCliType());
  return state.config?.[pathKey] || state.status?.[detectedKey] || '';
}
// W6：「用哪个命令行引擎」并进了「模型分配」的主模型那一行（原 #cfgAgentCliType 那枚选择器退役），所以这里按
// 【全局】config.agentCliType 显隐 —— 设置页讲的是全局默认，不是正在看的那条线程（修前退回 currentAgentCliType()
// 会跟着线程路由走）。命令行引擎页顶上那一行说明也在这里写（写的是哪一个、去哪儿换）。
function settingsAgentCliType() {
  return offeredAgentCli(state.config?.agentCliType);
}
function updateAgentCliSettingsVisibility() {
  const type = settingsAgentCliType();
  { const note = $('agentCliCurrentHint'); if (note) note.textContent = t('settings.agentCli.current', { name: agentCliMeta(type).label }); }
  document.querySelectorAll('[data-agent-cli-path]').forEach(node => node.classList.toggle('hidden', node.dataset.agentCliPath !== type));
  document.querySelectorAll('[data-agent-cli-only]').forEach(node => node.classList.toggle('hidden', node.dataset.agentCliOnly !== type));
  const effort = $('cfgThinkingEffort');
  if (effort) {
    const supported = agentCliMeta(type).settingsThinkingEfforts;   // null = 全部档位可用
    for (const option of effort.options) {
      const unavailable = Boolean(supported && !supported.includes(option.value));
      option.disabled = unavailable;
      option.hidden = unavailable;
    }
    if (supported && !supported.includes(effort.value)) effort.value = '';
  }
  const hint = $('agentCliCapabilityHint');
  if (hint) hint.textContent = t(`settings.agentCli.hint.${type}`);
}
// 123-N2:设置页那一行说明 —— 「上次用的」现在【具体是什么】。没有这一行,那个选项就是一句
// 无法验证的承诺(用户看不出它记住的是哪一个),而这正是用户报的那条病的反面。
// 人话【不另起炉灶】:走本文件既有的 engineVisual(meta).label(线程头 chip、消息徽标用的同一份),
// 模型名附在后面。零 innerHTML —— 调用点写的是 textContent。
function lastUsedEngineText() {
  const c = state.config || {};
  const raw = c.lastUsedEngineRoute;
  if (!raw || typeof raw !== 'object') return t('settings.newThreadEngine.lastNone'); if (agentCliRetired(raw.agentCliType)) return t('modelChoice.none');
  let meta;
  if (raw.engine === 'openai' && raw.providerId) {
    const p = (c.providers || []).find(item => item && item.id === raw.providerId) || null;
    meta = { engine: 'openai', providerId: String(raw.providerId), providerLabel: (p && (p.label || p.id)) || String(raw.providerId), model: String(raw.model || '') };
  } else {
    const cli = agentCliMeta(raw.agentCliType);
    meta = { engine: 'claude', agentCliType: cli.id, agentCliLabel: cli.label, model: String(raw.model || '') };
  }
  const label = engineVisual(meta).label;
  return t('settings.newThreadEngine.lastIs', { p1: meta.model ? `${label} · ${meta.model}` : label });
}
// 133d（用户 2026-09-21「默认的对话主模型似乎没法在设置里改」）：「对话主模型」—— 全局主端点（activeProvider）
// 与主模型。顶栏 #modelChip 退役（121-K5）后这两个键再没有界面能改；线程头 chip 写的是会话级路由，不动它们。
// 两枚选择器【选中即存】：
//   · 引擎 = 两个命令行引擎之一，或某个能对话的服务商（只做语音的、toolbox- 自动接入的不列）；
//   · 模型 = 该服务商 models 里的一条（写进 providers[].model），命令行引擎时是它自己的模型清单（写 config.model）。
// W6（引擎三处合一处）：修前「用哪个命令行引擎」是 Agent CLI 页另一枚 #cfgAgentCliType（走页脚整份保存），与这里那一项
// 「Agent CLI（兼容用）」、Agent CLI 页的「新线程默认引擎」三处各管一截。现在两个命令行引擎在这枚下拉里各是一项：
// 选它 = 一次写 activeProvider:'claude-cli' ＋ agentCliType ＋ config.model；一个模型都没选过时，最上面一项是「还没选」；「新线程默认引擎」就在这一行正下方。
// 这一行随「模型分配」页搬家；服务商草稿不再需要在这里手动同步 —— saveConfigPartial 成功之后统一三方合并（见 syncProvidersDraft）。
// 命令行两项的值带一个 US 分隔符前缀（fromCharCode(31) 构造，与 ASR_VALUE_SEP 同一条纪律），不会与任何服务商 id 撞车。
const CLI_ENGINE_PREFIX = String.fromCharCode(31) + 'cli:';
const cliEngineValue = type => CLI_ENGINE_PREFIX + type;
function parseMainEngineValue(value) {
  const raw = String(value || '');
  if (raw.startsWith(CLI_ENGINE_PREFIX)) {
    const type = raw.slice(CLI_ENGINE_PREFIX.length);
    return { cli: normalizeAgentCliType(type), providerId: '' };
  }
  return { cli: '', providerId: raw };   // both empty: the entry "no model chosen"
}
function fillMainEngineSelects() {
  const provSel = $('cfgMainProvider'), modelSel = $('cfgMainModel'), hint = $('mainEngineHint');
  if (!provSel || !modelSel) return;
  const c = state.config || {};
  const cur = String(c.activeProvider || '');
  const pid = cur && cur !== 'claude-cli' ? cur : '', none = !settingsChoose(c);
  fillProviderSelect(provSel, {
    follow: none ? t('modelChoice.noneShort') : null, lead: offeredAgentCliIds(c).map(type => ({ value: cliEngineValue(type), label: t('settings.models.cliOption', { name: agentCliMeta(type).label }) })),
    providers: chatProviders(c),
    value: pid || (none ? '' : cliEngineValue(settingsAgentCliType())),
    savedLabel: value => t('settings.steward.providerSaved', { value }),
  });
  const fillModels = () => {
    const pick = parseMainEngineValue(provSel.value), nobody = none && !provSel.value; modelSel.disabled = nobody;
    const provider = () => (state.config.providers || []).find(p => p.id === pick.providerId);
    // 换到另一个命令行引擎时，旧引擎的模型名对新引擎没有意义：清成它自己的缺省。
    const sameCli = Boolean(pick.cli) && pick.cli === settingsAgentCliType();
    bindModelSelect(modelSel, {
      provider,
      ...(pick.providerId ? {} : { models: () => (pick.cli ? agentModels(pick.cli, sameCli ? (state.status?.models || []) : []) : []) }),
      value: pick.providerId ? provider()?.model || '' : (sameCli ? state.config.model || '' : ''),
      emptyLabel: () => (pick.providerId ? t('settings.models.firstInList') : nobody ? t('modelChoice.noneShort') : t('settings.mainEngine.defaultModel', { name: agentCliMeta(pick.cli).label })),   // 服务商留空＝清单第一个；命令行引擎留空＝它自带的默认
    });
  };
  fillModels();
  if (hint) hint.textContent = t(c.newThreadEngine === 'global' ? 'settings.mainEngine.hintGlobal' : 'settings.mainEngine.hintLast');
  provSel.onchange = () => { fillModels(); void setGlobalEngineDefault(provSel.value, modelSel.value); };
  modelSel.onchange = () => { void setGlobalEngineDefault(provSel.value, modelSel.value); };
}
async function setGlobalEngineDefault(engineValue, modelId) {
  const pick = parseMainEngineValue(engineValue);
  if (!pick.cli && !pick.providerId) return false;   // "no model chosen" is not something that can be saved
  const pid = pick.providerId, model = String(modelId || '');
  // 只送这一家的这一个字段：手里的整张清单可能是旧的（06k）
  const patch = pid ? { activeProvider: pid, providerChange: { id: pid, fields: { model } } } : { activeProvider: 'claude-cli', model, agentCliType: pick.cli };
  const cliChanged = !pid && pick.cli !== settingsAgentCliType();
  // 修前页脚「保存」里的那一段原样搬来：全局命令行引擎换了、而正打开的这条线程走的就是命令行引擎 —— 这条线程跟着换。
  // 判据必须在落盘【之前】取：没钉路由的线程会回落到全局，落盘之后再问就问成了新值。
  const followOpened = cliChanged && Boolean(state.currentSession?.id && currentConversationRoute().engine === 'agent');
  const provSel = $('cfgMainProvider'), modelSel = $('cfgMainModel');
  if (provSel) provSel.disabled = true; if (modelSel) modelSel.disabled = true;
  const saved = await saveConfigPartial(patch);
  if (provSel) provSel.disabled = false; if (modelSel) modelSel.disabled = false;
  if (!saved) { fillMainEngineSelects(); return false; }
  if (cliChanged) {
    updateAgentCliSettingsVisibility();
    if (followOpened) await followOpenedAgentRoute(pick.cli);
    void refreshModels();
  }
  fillMainEngineSelects();   // after a first choice the entry "no model chosen" goes away
  updateEngineDependentUI();
  toast(t('settings.mainEngine.toast'), 'ok');
  return true;
}
async function followOpenedAgentRoute(type) {
  const id = state.currentSession?.id; if (!id) return;
  const engineRoute = { engine: 'agent', agentCliType: normalizeAgentCliType(type), model: currentModelId() };
  try {
    const result = await api(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-http-method': 'PATCH' }, body: JSON.stringify({ engineRoute }),
    });
    if (state.currentSession?.id !== id) return;   // another thread is on the page by now
    if (result?.session) state.currentSession = result.session; else state.currentSession.engineRoute = engineRoute;
  } catch (error) { toast(t('toast.saveFail', { p1: apiErrText(error) }), 'err'); }
}
// W6「模型分配」里 provider-settings 管的另两行：上下文压缩、子代理（管家三行归 steward-settings.js，句尾改错归语音那一段）。
// 同一个组件：左边 fillProviderSelect、右边 bindModelSelect；服务商一换模型清空（＝那一家的缺省模型），选中即存。
function bindAssignRow(provSel, modelSel, { providers, providerValue, modelValue, follow, followModelKey, onPick }) {
  if (!provSel || !modelSel) return;
  fillProviderSelect(provSel, { providers: providers(), value: providerValue, follow, savedLabel: value => t('settings.steward.providerSaved', { value }) });
  const fillModels = value => bindModelSelect(modelSel, {
    provider: () => providers().find(p => p && p.id === provSel.value) || null,
    value, emptyLabel: () => t(provSel.value ? 'settings.models.providerDefault' : followModelKey),
  });
  fillModels(String(modelValue || ''));
  provSel.onchange = () => { fillModels(''); void onPick({ provider: String(provSel.value || ''), model: '' }); };
  modelSel.onchange = () => { void onPick({ provider: String(provSel.value || ''), model: String(modelSel.value || '') }); };
}
function fillCompactAssignRow() {
  const c = state.config || {};
  bindAssignRow($('cfgCompactProviderId'), $('cfgCompactModel'), {
    // 与电量表弹层那一枚同一份候选（能对话、没停用的服务商）；两处写的是同一对键。
    providers: () => chatProviders(state.config).filter(p => p.enabled !== false),
    providerValue: c.compactProviderId, modelValue: c.compactModel,
    follow: t('settings.models.compactFollow'), followModelKey: 'settings.models.followModel',
    onPick: ({ provider, model }) => saveConfigPartial({ compactProviderId: provider, compactModel: provider ? model : '' }),
  });
}
// 子代理那一行的选项与模型清单仍由 agent-roles.js 的 populateSubagentPreferenceSelects 建（D32 锁：那个函数归角色域），
// 这里只接「选中即存」。服务商一换，模型【一并】写空 —— 不读模型下拉的当前值（那枚下拉与这里谁先被通知不确定）。
let subagentRowWired = false;
function wireSubagentAssignRow() {
  if (subagentRowWired) return;
  const provSel = $('cfgSubagentPreferredProvider'), modelSel = $('cfgSubagentPreferredModel');
  if (!provSel || !modelSel) return;
  subagentRowWired = true;
  provSel.addEventListener('change', () => { void saveConfigPartial({ subagentPreferredProvider: String(provSel.value || '').trim().slice(0, 120), subagentPreferredModel: '' }); });
  modelSel.addEventListener('change', () => { void saveConfigPartial({ subagentPreferredModel: String(modelSel.value || '').trim().slice(0, 160) }); });
}
// Human-readable name of the current engine: the provider's label (fallback id) or selected Agent CLI.
function engineLabel() {
  const route = currentConversationRoute();
  const p = activeProviderObj();
  if (p) return providerDisplayLabel(p, t);
  return isProviderMode() ? route.providerId : route.engine === 'none' ? t('modelChoice.noneShort') : currentAgentCliLabel();
}
// Meta describing the CURRENT engine, shaped like the per-message meta the server now sends, so the
// live streaming container and empty state can reuse the same badge/avatar renderer.
function currentEngineMeta() {
  const route = currentConversationRoute();
  const p = activeProviderObj();
  if (p) return { engine: 'openai', providerId: p.id, providerLabel: p.label || p.id, agentCliLabel: currentAgentCliLabel(), model: route.model || p.model || '' };
  if (isProviderMode()) return { engine: 'openai', providerId: route.providerId, providerLabel: route.providerId, agentCliLabel: currentAgentCliLabel(), model: route.model };
  return route.engine === 'none' ? { engine: 'none', model: '' } : { engine: 'claude', agentCliType: route.agentCliType, agentCliLabel: currentAgentCliLabel(), model: route.model };
}
// Map an engine meta -> { letter, colorVar, label } for the avatar + badge (§3). Providers are keyed
// by id/label keyword so DeepSeek/Qwen/GLM get their brand color; anything else is the neutral custom.
function engineVisual(meta) {
  meta = meta || {}; if (meta.engine === 'none') return { letter: '·', colorVar: 'var(--muted)', label: t('modelChoice.noneShort') };
  if (meta.engine === 'claude' || (!meta.engine && !meta.providerId)) {
    const type = meta.agentCliType || currentAgentCliType();
    const label = meta.agentCliLabel || knownAgentCliMeta(type)?.label || 'Agent CLI';
    return { letter: agentCliMeta(type).avatarLetter, colorVar: 'var(--accent)', label }; // Agent CLI drivers share the local-engine color family.
  }
  const id = String(meta.providerId || '').toLowerCase();
  const label = meta.providerLabel || meta.providerId || 'provider';
  if (/deepseek/.test(id)) return { letter: 'DS', colorVar: 'var(--eng-deepseek)', label };
  if (/dashscope|qwen|tongyi/.test(id)) return { letter: 'Q', colorVar: 'var(--eng-qwen)', label };
  if (/glm|zhipu|bigmodel/.test(id)) return { letter: 'G', colorVar: 'var(--eng-glm)', label };
  const two = (meta.providerId || 'P').replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || 'P';
  return { letter: two, colorVar: 'var(--eng-custom)', label };
}
// Recompute every piece of engine-dependent UI: provider mode hides Claude-only composer buttons and
// swaps the placeholder + proc-dot title to the active engine. Called after status refresh + engine
// switch so the two stay in lockstep.
function updateEngineDependentUI() {
  const prov = isProviderMode();
  // §5.2 (v0.7b): compactBtn is now visible in BOTH engines (provider goes through the server summary
  // endpoint). skillBtn stays Claude-only (A2: /skill is a CLI concept). Titles follow the engine.
  const compactBtn = $('compactBtn');
  if (compactBtn) { compactBtn.classList.remove('hidden'); const route = currentConversationRoute(); compactBtn.title = t(route.engine === 'agent' && !agentCliRetired(route.agentCliType) ? 'chat.compactContextClaude' : 'chat.compactContextProvider'); }
  // v1 技能体系: 「技能库」在两个引擎都可用(技能面板承载技能开关 + 命令 + Playbook),不再 Claude-only 隐藏。
  const skillBtn = $('skillBtn'); if (skillBtn) skillBtn.classList.remove('hidden');
  updateSkillBadge();
  updateAgentTeamButton();
  // A3: composer placeholder follows the active engine label.
  const ta = $('promptInput');
  if (ta) ta.placeholder = t('chat.placeholder');
  onEngineConfigChanged();
  // If the empty state is currently showing, rebuild it so its engine line + CTA track the switch.
  const box = $('messages');
  if (box && box.querySelector('.empty-state') && (!state.currentSession || !(state.currentSession.messages || []).length)) {
    box.innerHTML = ''; box.appendChild(buildEmptyState());
  }
}
// Enrich the model list from GET /api/models (proxy ∪ offline for Claude; provider models ∪ live for a
// provider). Best-effort. For a provider it also folds the fresh models into that provider's config
// entry so the chip popover shows them. `announce` shows a toast (used by the popover's ↻ action).
async function refreshModels(announce, context = {}) {
  // 124（用户 2026-09-14 走查①的前端那一半，与 GET /api/models 的服务端改动成对）：刷新要打在
  // 【正在看的这条会话】的引擎路由上 —— 服务端现在认 ?sessionId=（与 GET /api/status 同一个判据），
  // 不带会话时才退回全局路由。切换会话后仍更新原服务商目录，只有当前会话的状态栏刷新需要作废。
  const routeSessionId = String(context.sessionId || state.currentSession?.id || '');
  const requestedProvider = context.route?.engine === 'openai' ? (state.config.providers || []).find(p => p.id === context.route.providerId) : activeProviderObj();
  const requestedEndpoint = requestedProvider ? { ...requestedProvider } : null;
  const routeQuery = routeSessionId ? `?sessionId=${encodeURIComponent(routeSessionId)}` : '';
  try {
    const r = await api('/api/models' + routeQuery);
    const fresh = r && Array.isArray(r.models) ? r.models : [];
    // ok:false 只说明【探测那一步】没成，载荷里的 models 仍是这个端点
    // 自己的离线兜底清单 —— 有货就照样折回列表，只有「既没成也没货」才算刷新失败。
    if (r && r.ok === false && !fresh.length) throw new Error(apiErrText(r.error) || t('modelMenu.refreshUnchanged'));
    if (fresh.length) {
      if (r.engine === 'openai' && r.provider) {
        // Fold the live list into the ROUTED provider's models so the chip popover reflects it.
        // 修前 r.provider 是【全局 activeProvider】那一个，折回的也就是全局那一份；线程头把这条线程切到
        // 别的 provider 之后，菜单读的是自己那条路由的 providers[].models —— 两边永不见面。
        // 2026-09-20：折回时按 id 把原来那条的 caps（能力标记，如 ['asr']）带上 —— 刷新回来的清单是「名字清单」，
        // 不是能力的事实源；修前一折回，语音识别选择器的候选就从内存里消失，随后的整份保存再把盘上的也抹掉。
        const provider = (state.config.providers || []).find(p => p.id === r.provider);
        if (provider && requestedEndpoint?.id === provider.id && requestedEndpoint.baseUrl === provider.baseUrl && requestedEndpoint.apiKey === provider.apiKey) publishProviderModels(provider, fresh, state.providersDraft || []);
      } else if (state.status) {
        publishAgentModels(r.agentCliType || AGENT_CLI_DEFAULT_ID, fresh);
        if (!routeSessionId || state.currentSession?.id === routeSessionId) state.status.models = fresh;
      }
      onEngineConfigChanged();
      if (announce) toast(r.proxyCount ? tCount('modelMenu.refreshSuccessProxy', r.proxyCount) : t('modelMenu.refreshSuccessBuiltin'), 'ok');
    } else if (announce) { toast(t('modelMenu.refreshUnchanged'), ''); }
    // /api/models may have populated the server's per-model context probe cache. Pull just the freshly
    // resolved limit so the context meter does not keep the pre-refresh table/fallback value.
    // 这一发也要带 sessionId：不带拿回来的是【新任务默认值】那条路由的分母，会把这条线程刚对齐好的
    // 电量分母又盖回全局那一个（session-experience.js 换会话时用的正是带 sessionId 的同一条路）。
    try {
      const status = await api('/api/status' + (routeQuery ? routeQuery + '&' : '?') + 'view=conversation');
      if (routeSessionId && state.currentSession?.id !== routeSessionId) return;
      if (state.status && status) state.status.contextWindowResolved = status.contextWindowResolved;
      updateContextMeter();
    } catch { /* model discovery still succeeded; keep the previous best-effort denominator */ }
  } catch (e) { if (announce) toast(t('modelMenu.refreshFailed', { error: apiErrText(e) }), 'err'); }
}
// Keep the compact sidebar status line language-aware as well as engine-aware. It is invoked after
// status refreshes and on locale changes, rather than leaving a startup-language string behind.
// 118c: 启动提示条。事实源是 GET /api/status 的 startNotice(进程内一次性数据 -- 服务端读出
// last-start-error.json 后立刻把文件删了,所以整台机器上同一条失败只会说一次)。
// kind -> 文案键走查表:kind 是带连字符的机器码,文案键保持点号 + 驼峰的目录习惯。
const START_NOTICE_ERROR_KEYS = Object.freeze({
  'port-unavailable': 'startNotice.error.portUnavailable',
  'data-dir-unwritable': 'startNotice.error.dataDirUnwritable',
  'startup-failed': 'startNotice.error.startupFailed',
});
let startNoticeDismissed = false;
function startNoticeEntries() {
  const notice = state.status && state.status.startNotice;
  const out = [];
  if (!notice || typeof notice !== 'object') return out;
  const fallback = notice.portFallback;
  if (fallback && Number.isFinite(Number(fallback.actual)) && Number.isFinite(Number(fallback.requested))) {
    out.push({ text: t('startNotice.portFallback', { actual: String(fallback.actual), requested: String(fallback.requested) }), next: '' });
  }
  const failure = notice.lastError;
  if (failure && typeof failure === 'object' && failure.kind) {
    const key = failure.kind === 'data-place' ? START_NOTICE_DATA[failure.notice] : START_NOTICE_ERROR_KEYS[failure.kind];
    // 未知 kind(旧版本写的文件/手工改过)时退回服务端写在文件里的那句话 -- 它本来就是给用户看的人话。
    out.push({ text: key ? t(key, { path: String(failure.path || '') }) : String(failure.message || ''), next: START_NOTICE_NEXT[failure.kind] ? t(START_NOTICE_NEXT[failure.kind]) : String(failure.next || '') });
  }
  return out.concat(formerBotsEntry(notice.formerBots) || []).filter(entry => entry.text);
}
function renderStartNotice() { showDesktopHands(state.status?.desktopHands);   // 3.4：按了停止键，在你点「让它继续」之前一直写着
  const bar = $('startNoticeBar');
  const body = $('startNoticeBody');
  if (!bar || !body) return;
  const entries = startNoticeDismissed ? [] : startNoticeEntries();
  bar.classList.toggle('hidden', entries.length === 0);
  body.replaceChildren(...entries.map(entry => {
    const row = el('div', 'start-notice-row');
    row.append(el('span', 'start-notice-text', entry.text));
    if (entry.next) row.append(el('span', 'start-notice-next muted', entry.next));
    return row;
  }));
  const dismiss = $('startNoticeDismiss');
  if (dismiss) dismiss.onclick = () => { rememberFormerBots(state.status?.startNotice?.formerBots); startNoticeDismissed = true; renderStartNotice(); };
}
// 121-K5（§13.7 登记⑦）：这一行从「服务商 · 模型」改回它本来该说的那件事 —— 【连上了没有】。
// 它现在落在线程头第二行右端那个真看得见的位置（K4 之前它是侧栏底部、K4 之后是顶栏里一个 sr-only
// 的藏身处），所以印什么就真的会被看见：模型名（§2.2 末条）与命令行引擎的可执行文件路径
// （§8.1 第 4 条）都不许上可见层，它们进 title（setStatusDetail）——悬停与读屏照样问得到。
function renderStatusLine() {
  if (isProviderMode()) {
    const p = activeProviderObj();
    const label = (p && (p.label || p.id)) || t('status.currentProvider');
    // 121 走查1-⑤：两个来源的次序修前反了 —— p.model 是【新线程的默认值】（全局 config），
    // currentModelId() 才是【正在看的这条线程】真会用的那一个（currentConversationRoute() 先读
    // state.currentSession.engineRoute）。次序反着写时，在线程头把这条线程切到别的模型，这一行的
    // title 仍然报全局默认那一个（真浏览器实测 walkthrough-round1.browser 的 F6）。
    const model = currentModelId() || (p && p.model) || t('provider.defaultModel');
    setStatus(t('status.connected'), 'ok');
    setStatusDetail(`${label} · ${model}`);
    return;
  }
  const ok = currentAgentCliPath(), nobody = modelStateOf(state.currentSession, state.config); if (nobody !== 'ready') { setStatus(t('modelChoice.noneShort'), 'warn'); setStatusDetail(t(nobody === 'retired' ? 'modelChoice.retired' : 'modelChoice.none', { engine: currentAgentCliLabel() })); return; }
  if (ok) {
    setStatus(t('status.connected'), 'ok');
    setStatusDetail(`${currentAgentCliLabel()}: ${ok}`);
    return;
  }
  const looking = state.status?.agentCliSearching; setStatus(t(looking ? 'status.agentCliSearching' : 'status.agentCliMissing', { engine: currentAgentCliLabel() }), looking ? '' : 'warn');
  setStatusDetail('');
}
/* ---------------- 121-K5（34 号文 §2.5／§3.1）：权限自此只有两处 ---------------- */
// 顶栏那枚 #permChip、它背后的隐藏载体 #permSelect／#permSelectHost 与那张四档单选卡一起退役。
// 修前同一屏上有两套权限控件、两种语义：顶栏那一套改的是【新会话的默认值】（POST /api/config），
// 线程 chip 改的是【这条线程】（PATCH /api/sessions/:id）—— 33 号文 §0 记下的那笔账。收法：
//   · 新任务默认权限 → 外框顶栏的盾牌（js/steward-settings.js 的 setDefaultPermission，唯一写口）；
//   · 这条线程的权限 → 线程头那一枚 chip（js/steward-chips.js，唯一写口）。
// 本函数留着【名字与调用点】（命令面板的「权限」、错误恢复的「去改权限」、118a 向导），把人送到
// 线程那一枚上 —— 「这一步被拒了」要改的是这条线程，不是以后所有的新线程。
function openPermPopover() {
  const chip = document.querySelector('#threadChips [data-chip="permission"]');
  if (!chip) return false;
  chip.click();
  return true;
}
// 用一份新的模型清单换掉旧的时候，按 id 把旧条目上的能力标记（caps）带过去。新清单自己带了 caps 的以新的为准。
function keepModelCaps(next, previous) {
  const caps = new Map();
  for (const m of (Array.isArray(previous) ? previous : [])) {
    if (m && typeof m === 'object' && Array.isArray(m.caps) && m.caps.length) caps.set(String(m.id || ''), m.caps);
  }
  if (!caps.size) return next;
  const out = (Array.isArray(next) ? next : []).map(m => (m && typeof m === 'object' && !Array.isArray(m.caps) && caps.has(String(m.id || '')) ? { ...m, caps: caps.get(String(m.id || '')).slice() } : m));
  // 2026-09-21（用户真机）：刷新回来的是服务商的「名字清单」，用户亲手标成可语音识别的模型未必在里面（手填的
  // qwen3-asr-flash、百炼清单里没有的名字）。修前一折回它就从内存里没了 → 选择器回落「无候选」→ 再添加、再折回，
  // 永远配不上。带标记的条目是用户标的、不是发现来的，不在新清单里就补回末尾（盘上那份本来就还有它）。
  // 手动清单那条路（用户逐行删）在调用处自己按打出来的行再筛一遍，删除语义不受这里影响。
  const have = new Set(out.map(m => String((m && typeof m === 'object' ? m.id : m) || '')));
  for (const m of (Array.isArray(previous) ? previous : [])) {
    if (m && typeof m === 'object' && Array.isArray(m.caps) && m.caps.length && !have.has(String(m.id || ''))) out.push(m);
  }
  return out;
}
// drawn：这次改动是照着哪一份画出来的清单做的；不给就是 state.config。
async function saveConfigPartial(patch, drawn = {}) {
  // 设置还没读到：值是一整张清单／一整张表的改动是照着空的算出来的，存下去就把原来的盖掉了（providerChange 只说改哪一家的哪一格，不在此列）。
  if (builtOnNothing(patch)) { toast(t('toast.settingsNotRead'), 'err'); return false; }
  const shown = { ...state.config, ...drawn }; configWritesInFlight += 1;
  try {
    if (REBASED_SETTINGS.some(key => patch[key])) patch = rebaseSettings(patch, shown, await newestConfig(api, shown));
    const res = await api('/api/config', { method: 'POST', body: JSON.stringify(patch) });
    state.config = res.config;
    // 别处改过的文件夹与规则要重画：不然下一次勾选又照着旧的一张算。
    if (REBASED_SETTINGS.some(key => canonicalJson(shown[key]) !== canonicalJson(state.config[key]))) { renderWorkspacePerms(); refreshSettingsCatalog(); }
    configWriteSeq += 1; gate.fillPageOnce();   // W6：在飞的 refreshStatus 回来时认得出「我那份 config 已经过期」（见 refreshStatus 头注）
    for (const provider of state.config.providers || []) provider.models = providerModels(provider);
    refreshModelSelects();
    // 117j B2（权限口径同步）：谁写全局配置都在这一处刷一次读面，不必给每个调用方各补一遍
    // （那正是当初漏掉三处的原因）。121-K5：要刷的那一面从退役的 #permChip 换成线程头那一组
    // chip —— 权限档与引擎路由的「跟随全局」显示值都是从 state.config 读出来的。
    onEngineConfigChanged();
    // W6（修「草稿过期会回滚」）：同一个道理用在设置页的服务商草稿上 —— 推理强度、线程头「设为新任务默认」之外的
    // 全局写口、删模型行、主模型、语音识别……都经这里，所以草稿在这一处统一对齐一次，不再逐个写口各补一段。
    syncProvidersDraft(state.config.providers);
    flashSettingsSaved();
    // 走查 P0：设置页存服务商（以及任何经这里的写口）之后，管家「先接一个模型」那道闸要跟着放开 ——
    // 不靠后面那一趟 refreshStatus 碰巧跑到 fillSettings（写口在飞时它会被跳过）。
    announceConfigChanged('save');
    return true;
  } catch (e) {
    // 107-S2（46 号文 §5 ⑦b M5）：服务端拒绝了这一次保存，因为某条 Provider 的地址变了、而密钥框里
    // 回传的还是掩码。这一族【不能只用 toast】——toast 2 秒就没了，而用户接下来要做的是「回到那条
    // Provider 重填一次密钥」。所以同一句话再写进设置页的状态行（常驻到下一次保存），并且按稳定码
    // 分支、不匹配中文。服务端已经给了完整人话，前端不另造第二份文案（也就不新增 i18n 键）。
    const info = apiErrorInfo(e);
    if (info.code === 'config.masked_secret_vector_changed') {
      const bar = $('settingsStatus');
      if (bar) bar.textContent = info.message;
    }
    toast(t("toast.saveFail", { p1: info.code === 'provider.connection_invalid' ? String(info.params?.label || '') + ' ' + problemsText(info.params?.problems) : apiErrText(e) }), 'err');
    return false;
  } finally {
    if (--configWritesInFlight === 0) { for (const done of afterWrites) done(); afterWrites.clear(); }
  }
}

/* ---------------- W6：服务商草稿（设置页唯一一处还要「改完再保存」的地方）---------------- */
// 草稿三件事：
//   · providersDraftBase  —— 草稿上一次与配置对齐时那份 providers 的快照（三方合并的共同祖先）；
//   · providersDraftDirty —— 用户在卡片上真的动过（输入、增删卡片）；只有这种改动才需要「保存服务商」；
//   · 对齐（syncProvidersDraft）—— 配置一变（任何写口经 saveConfigPartial、refreshStatus、打开设置），草稿干净就整份换成新值，
//     草稿脏就三方合并（util.js 的 rebaseProvidersDraft）：用户没动过的字段跟新值走、动过的留用户的。
// 修前（缺陷①）：推理强度、全局切模型、删模型行、线程头「设为新任务默认」这几个写口只改 config 不碰草稿，openModal 又在
// fillSettings 之前摘 hidden（「弹窗隐藏才播种」恒为假）—— 草稿停在第一次打开设置时的样子，之后按页脚「保存」就把旧的
// model／reasoningEffort／hiddenModels 整份写回去。草稿对象【就地】更新（卡片的输入回调抓着的就是它们），焦点在卡片里时不重画。
const isToolboxProvider = p => Boolean(p && String(p.id || '').startsWith('toolbox-'));
const cloneJson = value => JSON.parse(JSON.stringify(value));
let pendingProviders;
function seedProvidersDraft(providers) {
  pendingProviders = null;
  forgetIncompleteModelPrices();
  state.providersDraft = cloneJson(Array.isArray(providers) ? providers : []);
  state.providersDraftBase = cloneJson(Array.isArray(providers) ? providers : []);
  state.providersDraftDirty = false;
}
function syncProvidersDraft(nextProviders, force = false) {
  if (state.providersDraftSeeded !== true || !Array.isArray(state.providersDraft) || !Array.isArray(nextProviders)) return false;
  // Keep the mounted cards and their merge base together. On leaving, a card removed
  // elsewhere is dropped only if it is still untouched (rebaseProvidersDraft).
  if (!force && providersListFocused()) { pendingProviders = nextProviders; return false; }
  pendingProviders = null;
  const merged = state.providersDraftDirty
    ? rebaseProvidersDraft(state.providersDraftBase || [], state.providersDraft, nextProviders, { serverOwned: isToolboxProvider }) : null;
  const changed = merged ? merged.changed : canonicalJson(state.providersDraft) !== canonicalJson(nextProviders);
  if (changed) state.providersDraft = adoptProvidersInPlace(state.providersDraft, merged?.providers || cloneJson(nextProviders));
  if (changed) pruneIncompleteModelPrices(state.providersDraft);
  state.providersDraftBase = cloneJson(nextProviders);
  if (changed) renderProviders();
  paintProvidersDirty();
  return changed;
}
function markProvidersDirty() {
  if (state.providersDraftSeeded !== true) return;
  state.providersDraftDirty = true;
  paintProvidersDirty();
}
// 保存条、导航页签上的小圆点与两枚按钮读同一个真值：草稿有没有用户动过、还没存的改动。
function paintProvidersDirty() {
  const dirty = state.providersDraftSeeded === true && state.providersDraftDirty === true;
  const bar = $('providersSaveBar'); if (bar) bar.dataset.dirty = dirty ? 'true' : 'false';
  const note = $('providersDirtyNote'); if (note) note.textContent = t(dirty ? 'settings.providers.dirty' : 'settings.providers.clean');
  const save = $('saveConfigBtn'); if (save) save.disabled = !dirty;
  const discard = $('providersDiscardBtn'); if (discard) discard.disabled = !dirty;
  const tab = document.querySelector('#settingsTabs button[data-stab="providers"]');
  if (tab) { if (dirty) tab.dataset.dirty = 'true'; else delete tab.dataset.dirty; }
}
function discardProvidersDraft() {
  const providers = state.config && state.config.providers;
  seedProvidersDraft(providers);
  state.providersDraftSeeded = Array.isArray(providers);
  renderProviders();
  paintProvidersDirty();
}
let providersDraftUiWired = false;
function wireProvidersDraftUi() {
  if (providersDraftUiWired) return;
  const box = $('providersList');
  if (!box) return;
  providersDraftUiWired = true;
  // 事件委托：卡片会整张重画，监听挂在容器上。只认用户的输入／选择（程序回填下拉不派发事件）。
  box.addEventListener('input', markProvidersDirty);
  box.addEventListener('change', markProvidersDirty);
  box.addEventListener('blur', () => {
    if (pendingProviders) setTimeout(() => { if (pendingProviders && !providersListFocused()) syncProvidersDraft(pendingProviders); }, 0);
  }, true);
  const discard = $('providersDiscardBtn');
  if (discard) discard.onclick = () => discardProvidersDraft();
}
// 保存成功的轻量回执：设置弹窗开着时在页脚状态行闪一句（每一处「改了就存」共用这一句，不各自弹 toast）。
let settingsSavedTimer = null;
function flashSettingsSaved() {
  const modal = $('settingsModal');
  const bar = $('settingsStatus');
  if (!modal || !bar || modal.classList.contains('hidden')) return;
  bar.textContent = `${t('common.saved')} ✓`;
  if (settingsSavedTimer) clearTimeout(settingsSavedTimer);
  settingsSavedTimer = setTimeout(() => { settingsSavedTimer = null; if (bar.textContent === `${t('common.saved')} ✓`) bar.textContent = ''; }, 2000);
}
// 等你回话的两条时限（permissionTimeoutMs／questionTimeoutMs；0 = 不限时是出厂值）。档位只是候选：落盘值不在档位里（手改过
// config.json、或管家改过）就补一条显示它本身，不静默改写；钳位只在服务端 normalizeConfig 做。
function waitChoiceLabel(ms) {
  if (!(ms > 0)) return t('settings.security.wait.none');
  // 走复数表：英文「1 minute」不是「1 minutes」（60 秒那一档就是 1 分钟）。
  return ms % 60000 === 0 ? tCount('settings.security.wait.minutes', ms / 60000) : tCount('settings.security.wait.seconds', Math.round(ms / 1000));
}
function fillWaitSelect(id, choices, current) {
  const select = $(id);
  if (!select) return;
  const value = Number(current) > 0 ? Math.round(Number(current)) : 0;
  const values = choices.includes(value) ? [...choices] : [...choices, value].sort((a, b) => a - b);
  select.replaceChildren(...values.map(ms => { const option = el('option', '', waitChoiceLabel(ms)); option.value = String(ms); return option; }));
  select.value = String(value);
}

/* 第61波：Agent 角色设置与子代理偏好选择已拆入 ./js/agent-roles.js。 */
function fillSettings() {
  mountDataBackupSettings(); // 3.2：备份与恢复
  mountPrivacySettings({ onSaved: () => refreshStatus() });
  renderPrivacyIndicators(() => {
    $('openSettingsBtn')?.click();
    switchSettingsTab('security', true);
    window.dispatchEvent(new Event('privacy:open'));
  });
  const c = state.config;
  // W6：fillSettings 会在弹窗开着时重入（打开、任一次 refreshStatus）。别处的控件都已「改了就存」，唯一会丢的是
  // 【正在打字、还没失焦】的那一格 —— 回填前记下它，回填后原样放回去。
  const focused = document.activeElement;
  const keepTyping = focused && /^(INPUT|TEXTAREA)$/.test(focused.tagName) && !/^(checkbox|radio)$/.test(focused.type || '')
    && $('settingsModal') && $('settingsModal').contains(focused) && !($('providersList') && $('providersList').contains(focused))
    ? { node: focused, value: focused.value } : null;
  bindInstantSettings();
  refreshSettingsCatalog();
  wireProvidersDraftUi();
  wireSubagentAssignRow();
  updateAgentTeamButton();
  $('workspaceInput').value = c.defaultWorkspace || '';
  renderWorkspacePerms(); // v2.7 workspace permissions
  // 目录里自己有位置的那些字段（settings-catalog.js SETTINGS_FORMS）。先按当前 CLI 收窄思考强度再回填：反过来，落盘的档位会被清成「默认」。
  updateAgentCliSettingsVisibility();
  fillSettingsForms({ config: c, status: state.status || null });
  for (const field of formFields()) if (field.type === 'wait') fillWaitSelect(field.id, field.choices, c[field.key]);
  try { fillCompactAssignRow(); } catch (err) { console.warn('compact assign row', err); }   // W6：模型分配 · 上下文压缩
  // 123-N2:新线程默认引擎(last/global)＋「上次用的」现在是什么。
  { const el0 = $('cfgNewThreadEngine'); if (el0) el0.value = c.newThreadEngine === 'global' ? 'global' : 'last'; }
  { const el0 = $('newThreadEngineHint'); if (el0) el0.textContent = lastUsedEngineText(); }
  try { fillMainEngineSelects(); } catch (err) { console.warn('main engine selects', err); }   // 133d：「对话主模型」（W6 起在模型分配页）
  populateClaudeEndpointPresets();
  populateSubagentPreferenceSelects(c.subagentPreferredProvider, c.subagentPreferredModel);
  updateSearchBackendVisibility();
  renderDesktopMcpStatus();
  // Advanced tab: read-only diagnostics.
  const s = state.status || {};
  const dr = $('advDataRoot'); if (dr) dr.textContent = s.dataRoot || '';
  const av = $('advVersion'); if (av) av.textContent = 'v' + (s.version || '') + ' · ' + (s.launchMode || '');
  const ao = $('advOverlayId'); if (ao) ao.textContent = s.overlayId || '';
  populateProviderPresets();
  // 114a: 「语音识别」选择器随 config 重渲染(有可语音识别模型才出现;纯读 state.config,不碰 providers 草稿)。
  // 与 117j 管家旁路同款保护:这里抛错不该带走后面的草稿播种与 renderProviders()。
  renderMediaGeneration();
  try { renderAsrSettings(); }
  catch (error) { console.warn('[asr] renderAsrSettings failed', error); }
  try { renderAsrFixAssignRow(); }   // W6：模型分配 · 句尾改错那一行（同一层旁路保护）
  catch (error) { console.warn('[asr] renderAsrFixAssignRow failed', error); }
  try { renderToolboxSettings(); }   // ruyi-toolbox 扩展组件一栏(没登记任何组件时整块不渲染)
  catch (error) { console.warn('[toolbox] renderToolboxSettings failed', error); }
  // 117j classic-2（经典壳回归审查 P1）：这两条是【管家壳的】旁路，谁抛错都不该把它后面的
  // 草稿播种与 renderProviders() 一起带走 —— 那两样是经典壳设置页的正事。各自包一层，只 warn。
  try { syncStewardShellAvailability(); } // 117a: 壳模式第三项（管家）随 stewardEnabledV1 置灰/放开
  catch (error) { console.warn('[steward] syncStewardShellAvailability failed', error); }
  try { fillStewardSettings(); }          // 117e: 设置页「管家」页签的控件随 config 回填（面板数据懒加载）
  catch (error) { console.warn('[steward] fillStewardSettings failed', error); }
  // 117j B2：下面这段注释的第一句原本说「后台有个定时器在调 refreshStatus() → fillSettings」。
  // 全仓已经没有那个定时器了（refreshStatus 的调用点只剩 boot、按钮、命令面板与保存之后），
  // 但它引出的那道守卫仍然是活的、也仍然是必要的 —— 重入 fillSettings 的入口换成了 openModal 与
  // 「保存后重拉 config」。所以这里只改掉那句已经不成立的话，守卫与 2026-09-06 的事故记录原样保留。
  // A8: fillSettings() 会被重入（openModal 打开设置页、以及任一次保存后的 refreshStatus）。若设置弹窗
  // 正开着，用户可能正在编辑某个 provider 草稿 —— 这里重新播种会把他没保存的编辑悄悄丢掉。
  // user may be mid-edit on a provider draft — re-seeding it here would silently discard their edits.
  // 2026-09-06 事故根因（对抗审查 P0-1）：navigation-controls 的 openModal 先摘 hidden 再调 fillSettings，
  // 「弹窗隐藏才播种」这条守卫在用户点开设置那一刻恒为假 —— 草稿只有被后台定时刷新碰巧播种过才有值。
  // W6（缺陷①）：那道「已播种且弹窗开着就跳过」的守卫正是草稿过期的另一半 —— 跳过之后草稿就再也追不上别处的写口。
  // 现在已播种时一律【对齐】（syncProvidersDraft：没动过就整份换新、动过就三方合并，用户的编辑一个字不丢）；
  // 从未播种时照旧播种（此时不可能有用户未保存的编辑可丢）。
  if (state.providersDraftSeeded !== true) {
    seedProvidersDraft(c.providers);
    // 2026-09-06 事故：草稿从未由 config 播种（initial []）时被整份保存写成 providers: []，用户的五个
    // Provider 连同密钥被清空。此后 saveSettings 只在「草稿确实来自 config 或用户手动改过」时才上传
    // providers（见 providersDraftSeeded），否则省略该键让服务端保留现值。
    // 117k（2026-09-07 走查复现）：那道守卫只问「播种过没有」，没问「播种的是不是【真的 config】」。
    // 剩下的洞：在 config 还没到达时打开设置弹窗 —— fillSettings 被 state.config（此刻 {}）调一次，
    // c.providers 是 undefined，草稿播成 []【并被标成已播种】；config 随后到了，可这次「弹窗开着」
    // 分支跳过重播，草稿就一直空着。此时点保存 = 把用户的整份 Provider 连同密钥写成 []。
    // 实测（真机）：页面加载后 2ms 打开设置 → 5s 后 config 到齐、草稿仍是 [] → 一次保存清空。
    // 判据改成「这次拿到的确实是一份带 providers 数组的 config」：没到就别声称播过种，
    // saveSettings 会省略该键（服务端保留现值），下一次 fillSettings 也还会补播。
    state.providersDraftSeeded = Array.isArray(c.providers);
    renderProviders();
  } else if (Array.isArray(c.providers) && Array.isArray(state.providersDraft)) {
    // 2026-09-21：`toolbox-` 服务商归自动发现所有，用户在卡片上改不了它 —— 弹窗开着时也照 config 同步这几条
    // （补上刚接入的、撤掉已停用的），别的卡片上没存的编辑原样保留（编辑值住在草稿对象上）。服务端另有一道闸保证
    // 整份保存撤不掉它（13 applyConfigPatch）。W6：这一条并进了通用的对齐（rebaseProvidersDraft 的 serverOwned）。
    syncProvidersDraft(c.providers);
  }
  paintProvidersDirty();
  if (keepTyping && keepTyping.node.value !== keepTyping.value) keepTyping.node.value = keepTyping.value; gate.pageDrawn();
}
// 114a(45 号文 §2 ①/§7): 设置页「语音识别」选择器 —— 服务商页签内,provider+模型一对,选中即存
// (saveConfigPartial 部分补丁,与 compactProviderId 选择器同模具)。只列 models[].caps 含 'asr' 的模型;
// 一个候选都没有时【整块不渲染】(未配置=不可见:无 asr 模型的存量配置,设置页 DOM 逐字节零变化),
// 所以这里没有任何静态标记,节点全由本函数动态建/拆。判据(26 号文冻结边界):asrProviderId 与
// asrModel 皆非空才算「已配置」。
// 分隔符照 compactProviderId 选择器的 \u001f 模具,但按 32 号文 §16-bis 纪律用 fromCharCode 构造
// (源码零控制字符、零转义序列 —— 补丁传输层会把 \uXXXX 当转义解释落成裸字节,那次事故的修法)。
const ASR_VALUE_SEP = String.fromCharCode(31);
let asrSettingsBlock = null;
function asrCapableOptions() {
  const out = [];
  for (const p of (state.config && state.config.providers) || []) {
    if (!p || !p.id) continue;
    for (const m of providerModels(p)) {
      if (!m || typeof m !== 'object') continue;
      const caps = Array.isArray(m.caps) ? m.caps : [];
      if (!caps.includes('asr')) continue;
      const id = String(m.id || '').trim(); if (!id) continue;
      out.push({ providerId: p.id, providerLabel: p.label || p.id, modelId: id, modelLabel: String(m.label || id) });
    }
  }
  return out;
}
// 128f-⑭（用户 2026-09-19 拍板 A）：修前「无候选整块不渲染」，而界面上又没有任何地方能把一个模型标成「可语音识别」——
// 一台正常装好的机器上这一栏永远不出现，输入框的麦克风也就永远不出现（只能手改 config.json）。现在这一栏始终渲染：
// 有候选时照旧是选择器；无候选时说一句怎么办；两种情况下面都有一行「添加语音识别模型」（选服务商、填模型名、添加并启用）。
// 输入框里那枚待开启的灰麦克风被点时，组合根经 focusAsrSettings() 把人带到这里。
function asrProviderChoices() {
  // toolbox- 服务商归自动发现所有（模型清单由组件登记决定，设置页改不了），不进「添加语音识别模型」的候选。
  return ((state.config && state.config.providers) || []).filter(p => p && p.id && p.id !== 'claude-cli' && !String(p.id).startsWith('toolbox-'));
}
// 把 modelId 标成可语音识别：该服务商的模型清单里已有它就给它加上 asr 能力，没有就追加一条；同时把它选成语音识别模型。
// 2026-09-20（用户实报两件）：
//   ①「保存了语音模型后，再点保存会消失」—— 修前这里只经部分补丁写了 config，没碰设置弹窗里那份 providersDraft；
//      弹窗开着时 fillSettings 不重播草稿（A8 守卫，防丢用户没存的编辑），于是底部「保存」把【旧草稿】整份盖回去，
//      刚加的 caps:['asr'] 被抹掉，选择器回落「无候选」，而 asrProviderId／asrModel 还留着。现在同一处改动
//      【并进】草稿（不是重播 —— 用户在别的卡片上没存的编辑原样保留），两份从此一致。
//   ②「点了语音输入收不到字」—— 百炼／MiMo 这类服务商没有 /audio/transcriptions，缺省接口类型打过去就是 404；
//      而接口类型藏在服务商卡片的「协议与能力」折叠里，添加语音模型的人根本不知道有这回事。现在添加这一行
//      自带「接口类型」，按服务商地址预选，和模型一起写进去。
function withAsrModel(providers, providerId, modelId, protocol) {
  return (Array.isArray(providers) ? providers : []).map(p => {
    if (!p || p.id !== providerId) return p;
    const models = Array.isArray(p.models) ? p.models.slice() : [];
    const at = models.findIndex(m => (m && typeof m === 'object' ? String(m.id || '') : String(m || '')) === modelId);
    if (at < 0) models.push({ id: modelId, label: modelId, caps: ['asr'] });
    else if (models[at] && typeof models[at] === 'object') {
      const caps = Array.isArray(models[at].caps) ? models[at].caps : [];
      models[at] = { ...models[at], caps: caps.includes('asr') ? caps : [...caps, 'asr'] };
    } else models[at] = { id: modelId, label: modelId, caps: ['asr'] };
    const next = { ...p, models };
    // 与服务商卡片里那枚选择器同模具：缺省值不写字段（存量 config 零漂移）。protocol 不传＝不动它。
    if (protocol === 'chat-audio') next.asrProtocol = 'chat-audio';
    else if (protocol === 'transcriptions') delete next.asrProtocol;
    return next;
  });
}
// 接口类型的预选：这家已经选过对话式就照旧；没选过的按地址认 —— 百炼与 MiMo 实测只有对话式（Whisper 形 404）。
// 百炼除了 dashscope(-intl).aliyuncs.com 还有业务空间专属地址 {WorkspaceId}.cn-beijing.maas.aliyuncs.com（2026-10 用户实报：
// 修前这类地址被预选成通用型，第一次加模型就 404）。百炼的 Fun-ASR 也选对话型，服务端会替它改走原生口（05 asrUsesDashscopeNative）。
function asrProtocolGuess(p) {
  if (p && p.asrProtocol === 'chat-audio') return 'chat-audio';
  const base = String((p && (p.audioBaseUrl || p.baseUrl)) || '').toLowerCase();
  return /dashscope(-intl)?\.aliyuncs\.com|\.maas\.aliyuncs\.com|xiaomimimo\.com/.test(base) ? 'chat-audio' : 'transcriptions';
}
async function addAsrModel(providerId, modelId, protocol) {
  const next = withAsrModel(state.config && state.config.providers, providerId, modelId, protocol).find(p => p && p.id === providerId);
  const saved = await saveConfigPartial({ providerChange: { id: providerId, fields: { models: next?.models, asrProtocol: next?.asrProtocol || '' } }, asrProviderId: providerId, asrModel: modelId });
  if (saved && state.providersDraftSeeded === true && Array.isArray(state.providersDraft)) {
    state.providersDraft = withAsrModel(state.providersDraft, providerId, modelId, protocol);
    renderProviders();   // 卡片里的接口类型与模型清单跟着变（编辑值住在草稿对象上，重画不丢）
  }
  return saved;
}
function buildAsrAddRow() {
  const wrap = el('div', 'asr-add');
  wrap.appendChild(el('p', 'field-help', t('settings.asr.addTitle')));
  const providers = asrProviderChoices();
  if (!providers.length) { wrap.appendChild(el('p', 'field-help muted', t('settings.asr.noProvider'))); return wrap; }
  const providerSelect = el('select', 'asr-add-provider');
  providerSelect.setAttribute('aria-label', t('settings.asr.addProvider'));
  for (const p of providers) { const o = el('option'); o.value = p.id; o.textContent = p.label || p.id; providerSelect.appendChild(o); }
  // 走查 W1-11：这里原是只能选的 <select>，服务商的模型清单为空（语音模型常常不在 /models 里）时既没法选也没法输，
  // 而文案（settings.asr.none）说的是「填模型名」。改成文本框 + datalist：清单里有的当候选，没有的直接手填。
  const modelInput = el('input', 'asr-add-model');
  modelInput.type = 'text';
  modelInput.setAttribute('list', 'asrAddModelList');
  modelInput.autocomplete = 'off';
  modelInput.spellcheck = false;
  modelInput.placeholder = t('settings.asr.addPlaceholder');
  const modelList = el('datalist'); modelList.id = 'asrAddModelList';
  const fillAsrModels = () => {
    const owner = (state.config.providers || []).find(p => p.id === providerSelect.value);
    modelList.replaceChildren(...providerModels(owner).map(m => { const o = el('option'); o.value = m.id; if (m.label && m.label !== m.id) o.label = m.label; return o; }));
  };
  fillAsrModels();
  modelInput.setAttribute('aria-label', t('settings.asr.addModel'));
  // 接口类型：跟着所选服务商预选；用户亲手改过之后换服务商才重新预选。
  const protocolSelect = el('select', 'asr-add-protocol');
  protocolSelect.setAttribute('aria-label', t('settings.asr.addProtocol'));
  for (const [val, key] of [['transcriptions', 'provider.asrProtocol.transcriptions'], ['chat-audio', 'provider.asrProtocol.chatAudio']]) {
    const o = el('option'); o.value = val; o.textContent = t(key); protocolSelect.appendChild(o);
  }
  const syncProtocol = () => { protocolSelect.value = asrProtocolGuess(providers.find(p => p.id === providerSelect.value)); };
  providerSelect.onchange = () => { syncProtocol(); modelInput.value = ''; fillAsrModels(); };
  syncProtocol();
  const add = el('button', 'asr-add-btn', t('settings.asr.addButton'));
  add.type = 'button';
  add.onclick = async () => {
    const providerId = String(providerSelect.value || '');
    const modelId = String(modelInput.value || '').trim();
    if (!providerId || !modelId) { toast(t('settings.asr.addNeedFields'), 'err'); modelInput.focus(); return; }
    // 名字里带 realtime 的是【实时流式】型号（走 WebSocket），语音输入是「录完一段再转」，用它上游只会报错。
    // 用户 2026-09-20 手填的正是 qwen3-asr-flash-realtime —— 当场拦下并说清楚，好过存进去之后一句「未成功」。
    if (/realtime/i.test(modelId)) { toast(t('settings.asr.addRealtime'), 'err'); modelInput.focus(); return; }
    add.disabled = true;
    const saved = await addAsrModel(providerId, modelId, protocolSelect.value);
    add.disabled = false;
    if (!saved) return;   // saveConfigPartial 自己已经把原因说了
    toast(t('settings.asr.added', { model: modelId }), 'ok'); modelInput.value = '';
    renderAsrSettings();
  };
  const row = el('div', 'asr-add-row');
  row.append(providerSelect, modelInput, modelList, protocolSelect, add);
  wrap.appendChild(row);
  return wrap;
}
function focusAsrSettings() {
  renderAsrSettings();
  if (!asrSettingsBlock) return false;
  const adv = asrSettingsBlock.querySelector('.asr-advanced');   // 133c：从灰麦克风跳过来是要逐项配，先把高级区打开
  if (adv) adv.open = true;
  try { asrSettingsBlock.scrollIntoView({ block: 'center' }); } catch { /* 老宿主没有 scrollIntoView 选项 */ }
  const target = asrSettingsBlock.querySelector('.asr-select') || asrSettingsBlock.querySelector('.asr-add-model');
  if (target) { try { target.focus(); } catch { /* 节点不可聚焦 */ } }
  return true;
}
// 130（51 号文 §2.3）：实时识别（流式）候选 —— 只列 caps 含 asr-stream 的模型；今天只有 toolbox 的 asr-stream 组件会产生它。
function asrStreamCapableOptions() {
  const out = [];
  for (const p of (state.config && state.config.providers) || []) {
    if (!p || !p.id) continue;
    for (const m of providerModels(p)) {
      if (!m || typeof m !== 'object' || !(Array.isArray(m.caps) && m.caps.includes('asr-stream'))) continue;
      const id = String(m.id || '').trim(); if (!id) continue;
      out.push({ providerId: p.id, providerLabel: p.label || p.id, modelId: id, modelLabel: String(m.label || id) });
    }
  }
  return out;
}
// 「实时识别」那一栏：与下面「语音识别」同模具（选中即存部分补丁）；无候选时只说一句怎么装（没有添加口 —— 流式端点只能由组件登记）。
function buildAsrStreamBlock() {
  const block = el('div', 'field-block asr-stream-block');
  const label = el('label', '', t('settings.asrStream.title'));
  const options = asrStreamCapableOptions();
  if (!options.length) { block.append(label, el('p', 'field-help muted', t('settings.asrStream.none'))); return block; }
  const select = el('select', 'asr-stream-select');
  const opt = (text, value) => { const o = el('option'); o.textContent = text; o.value = value; return o; };
  const curP = String(state.config && state.config.asrStreamProviderId || ''), curM = String(state.config && state.config.asrStreamModel || '');
  const curValue = (curP && curM) ? curP + ASR_VALUE_SEP + curM : '';
  bindModelSelect(select, {
    models: () => asrStreamCapableOptions().map(o => ({ id: o.providerId + ASR_VALUE_SEP + o.modelId, label: o.providerLabel + ' / ' + o.modelLabel })),
    value: curValue, labelOnly: true, emptyLabel: () => t('settings.asrStream.disabled'),
  });
  const hint = el('p', 'field-help muted', select.value ? t('settings.asrStream.hintSet') : t('settings.asrStream.hintUnset'));
  select.onchange = async () => {
    const [asrStreamProviderId = '', asrStreamModel = ''] = select.value.split(ASR_VALUE_SEP);
    select.disabled = true;
    const saved = await saveConfigPartial({ asrStreamProviderId, asrStreamModel });
    select.disabled = false;
    if (saved) {
      hint.textContent = select.value ? t('settings.asrStream.hintSet') : t('settings.asrStream.hintUnset');
      toast(t(asrStreamProviderId ? 'settings.asrStream.toastSet' : 'settings.asrStream.toastReset'), 'ok');
    }
  };
  block.append(label, select, hint);
  return block;
}
// 131b（52 号文 §5；用户 2026-09-21 拍板 2「加进设置里可以配置，但要重新设计选项方式，也不要和现有的冲突」）：
// 「句尾改错」独立成第三栏。上面两栏各回答一个「用哪个模型」（实时出字／整段识别），它们的键一个不动；这一栏回答
// 「说完一句之后怎么改错」—— 方式四选一（自动／只重听／只让大模型改字／关）＋ 改字用哪个大模型（缺省跟随对话主端点）。
// 不新增模型标记、不给 toolbox- 服务商加能力；选中即存部分补丁，与前两栏同模具。提示行按当前配置算出「现在会怎么走」。
const ASR_FIX_MODES = ['auto', 'audio', 'llm', 'off'];
function asrFixLlmProvider(providerId) {
  const id = String(providerId || (state.config && state.config.activeProvider) || '');
  return asrProviderChoices().find(p => p.id === id) || null;   // 非 CLI、非 toolbox- 的才算「能改字」
}
function asrFixHintText(mode, providerId) {
  if (mode === 'off') return t('settings.asrFix.hint.off');
  const cfg = state.config || {};
  const audioOk = Boolean(String(cfg.asrProviderId || '').trim() && String(cfg.asrModel || '').trim());
  const audio = audioOk ? String(cfg.asrModel) : '';
  const p = asrFixLlmProvider(providerId);
  const llm = p ? ((p.label || p.id) + (String(cfg.asrFixModel || '').trim() ? ' / ' + String(cfg.asrFixModel).trim() : '')) : '';
  const useAudio = mode !== 'llm' && audioOk, useLlm = mode !== 'audio' && Boolean(p);
  if (useAudio && useLlm) return t('settings.asrFix.hint.both', { audio, llm });
  if (useAudio) return t('settings.asrFix.hint.audio', { audio });
  if (useLlm) return t('settings.asrFix.hint.llm', { llm });
  return t('settings.asrFix.hint.none');
}
// W6：这一栏拆成两半 —— 「怎么改」（方式四选一）留在语音区；「改字用哪个大模型」是一次模型分配，搬进「模型分配」
// 那张表的末行（renderAsrFixAssignRow，与其余几行同一个组件）。语音区这里留一句指路，点了直达那一行。
function buildAsrFixBlock() {
  const block = el('div', 'field-block asr-fix-block');
  block.appendChild(el('label', '', t('settings.asrFix.title')));
  const cfg = state.config || {};
  const opt = (text, value) => { const o = el('option'); o.textContent = text; o.value = value; return o; };
  const modeSel = el('select', 'asr-fix-mode');
  modeSel.setAttribute('aria-label', t('settings.asrFix.title'));
  for (const m of ASR_FIX_MODES) modeSel.appendChild(opt(t('settings.asrFix.mode.' + m), m));
  modeSel.value = ASR_FIX_MODES.includes(cfg.asrFixMode) ? cfg.asrFixMode : 'auto';
  const hint = el('p', 'field-help muted', asrFixHintText(modeSel.value, cfg.asrFixProviderId));
  const save = async patch => {
    modeSel.disabled = true;
    const saved = await saveConfigPartial(patch);
    modeSel.disabled = false;
    if (saved) { hint.textContent = asrFixHintText(modeSel.value, (state.config || {}).asrFixProviderId); toast(t('settings.asrFix.toast'), 'ok'); }
    return saved;
  };
  modeSel.onchange = () => { void save({ asrFixMode: modeSel.value }); };
  const where = el('button', 'btn btn-sm asr-fix-goto', t('settings.asrFix.gotoAssign'));
  where.type = 'button';
  where.onclick = () => { switchSettingsTab('models', true); const row = $('modelAssignList') && $('modelAssignList').querySelector('[data-assign="asrFix"]'); if (row) { try { row.scrollIntoView({ block: 'center' }); } catch { /* 老宿主 */ } } };
  const row1 = el('div', 'asr-add-row'); row1.append(modeSel, where);
  block.append(row1, hint);
  return block;
}
// 「模型分配」表末行：句尾改错用哪个大模型（asrFixProviderId／asrFixModel）。index.html 对语音零静态标记（asr-config-ui.static
// 钉着），所以这一行由本函数现建、只建一次，之后每次 fillSettings 只重填两枚下拉。候选口径不变：非命令行、非 toolbox- 的服务商。
function renderAsrFixAssignRow() {
  const list = $('modelAssignList');
  if (!list) return;
  let row = list.querySelector('[data-assign="asrFix"]');
  if (!row) {
    row = el('div', 'model-assign-row');
    row.dataset.assign = 'asrFix';
    const label = el('div', 'model-assign-label');
    const title = el('label', '', t('settings.models.row.asrFix'));
    const pick = el('div', 'model-assign-pick');
    const provSel0 = el('select', 'asr-fix-provider');
    provSel0.id = 'asrFixAssignProvider';   // 只给 <label for> 用；取节点一律经这一行的 querySelector（dom-contract 只认静态 id）
    title.htmlFor = provSel0.id;
    label.append(title, el('p', 'field-help muted', t('settings.models.row.asrFixHint')));
    pick.append(provSel0, el('select', 'asr-fix-model'));
    row.append(label, pick);
    list.appendChild(row);
  }
  const cfg = state.config || {};
  const provSel = row.querySelector('select.asr-fix-provider'), modelSel = row.querySelector('select.asr-fix-model');
  if (!provSel || !modelSel) return;
  row.querySelector('.model-assign-label label').textContent = t('settings.models.row.asrFix');
  row.querySelector('.model-assign-label .field-help').textContent = t('settings.models.row.asrFixHint');
  provSel.setAttribute('aria-label', t('settings.asrFix.providerLabel'));
  modelSel.setAttribute('aria-label', t('settings.asrFix.providerLabel'));
  const main = asrFixLlmProvider('');
  fillProviderSelect(provSel, {
    providers: asrProviderChoices(), value: cfg.asrFixProviderId,
    follow: t('settings.asrFix.followMain', { name: main ? (main.label || main.id) : t('settings.asrFix.noMain') }),
    savedLabel: value => t('settings.steward.providerSaved', { value }),
  });
  const fillModels = value => bindModelSelect(modelSel, {
    provider: () => asrFixLlmProvider(provSel.value),
    value, emptyLabel: () => t(provSel.value ? 'settings.models.providerDefault' : 'settings.models.followModel'),
  });
  fillModels(String(cfg.asrFixModel || ''));
  const save = async patch => {
    provSel.disabled = modelSel.disabled = true;
    const saved = await saveConfigPartial(patch);
    provSel.disabled = modelSel.disabled = false;
    if (saved) toast(t('settings.asrFix.toast'), 'ok');
    return saved;
  };
  provSel.onchange = () => { fillModels(''); void save({ asrFixProviderId: provSel.value, asrFixModel: '' }); };
  modelSel.onchange = () => { void save({ asrFixModel: modelSel.value }); };
}
// 133c（54 号文 §4；用户 2026-09-21「分几个轻度/重度的语音识别选项…这套设置选项确实有点复杂了」）：
// 语音输入先选【档位】，逐项指定收进折叠的「高级」区。档位【不是新配置键】—— 由现有三对键推算（选档位＝一次写这几对键），
// 所以老配置、管家改键、手工改 config.json 都不会与它打架；对不上任何一档就显示「自定义」。
//   关闭  = 实时识别与整段识别都不选
//   轻度  = 流式（zipformer，CPU）+ SenseVoice 重听（CPU）+ 大模型合成 —— 不占显存
//   标准  = 流式 + Qwen3-ASR 0.6B 重听（约 2 GB 显存）+ 大模型合成
//   重度  = 流式 + Qwen3-ASR 1.7B 重听（约 5 GB 显存，最准）+ 大模型合成
// 三档都只认 toolbox 组件登记的模型（云端 ASR 走「自定义」）；改字用的大模型不在档位里（缺省跟随主端点，高级区可改）。
const ASR_PRESETS = ['light', 'standard', 'heavy'];
const ASR_PRESET_ASR_MATCH = {
  light: [/sensevoice/i],
  standard: [/^qwen3-asr-0\.6b$/i, /^qwen3-asr-auto$/i],   // 老登记只有 auto（今天 auto 就是 0.6B）
  heavy: [/^qwen3-asr-1\.7b$/i],
};
function asrPresetTargets() {
  const isTb = o => String(o.providerId || '').startsWith('toolbox-');
  const stream = asrStreamCapableOptions().find(isTb) || null;
  const asr = asrCapableOptions().filter(isTb);
  const pick = res => { for (const re of res) { const hit = asr.find(o => re.test(o.modelId)); if (hit) return hit; } return null; };
  const out = {};
  // asr = 选这一档时写进去的那份(表里靠前的优先:标准档写显式 0.6B);asrAny = 判「现在是哪一档」时都算数的几份
  // (升级后自动选中的是 qwen3-asr-auto,今天 auto 就是 0.6B,不该显示成「自定义」—— 2026-09-21 实拍)。
  for (const p of ASR_PRESETS) out[p] = { stream, asr: pick(ASR_PRESET_ASR_MATCH[p]), asrAny: asr.filter(o => ASR_PRESET_ASR_MATCH[p].some(re => re.test(o.modelId))) };
  return out;
}
function asrPresetAvailable(target) { return Boolean(target && target.stream && target.asr); }
function asrPresetPatch(target) {
  return { asrStreamProviderId: target.stream.providerId, asrStreamModel: target.stream.modelId, asrProviderId: target.asr.providerId, asrModel: target.asr.modelId, asrFixMode: 'auto' };
}
function asrCurrentPreset(cfg, targets) {
  const c = cfg || {};
  const sp = String(c.asrStreamProviderId || ''), sm = String(c.asrStreamModel || ''), ap = String(c.asrProviderId || ''), am = String(c.asrModel || '');
  if (!(sp && sm) && !(ap && am)) return 'off';
  for (const p of ASR_PRESETS) {
    const tg = targets[p];
    if (!asrPresetAvailable(tg)) continue;
    const asrHit = (Array.isArray(tg.asrAny) && tg.asrAny.length ? tg.asrAny : [tg.asr]).some(o => o && ap === o.providerId && am === o.modelId);
    if (sp === tg.stream.providerId && sm === tg.stream.modelId && asrHit && String(c.asrFixMode || 'auto') === 'auto') return p;
  }
  return 'custom';
}
function asrPresetHintText(preset, targets) {
  const cfg = state.config || {};
  const p = asrFixLlmProvider('');
  const llmName = p ? ((p.label || p.id) + (String(cfg.asrFixModel || '').trim() ? ' / ' + String(cfg.asrFixModel).trim() : '')) : '';
  const llm = llmName ? t('settings.asrPreset.llmYes', { llm: llmName }) : t('settings.asrPreset.llmNo');
  if (preset === 'off') return t('settings.asrPreset.hint.off');
  if (preset === 'custom') return t('settings.asrPreset.hint.custom', { detail: asrFixHintText(String(cfg.asrFixMode || 'auto'), cfg.asrFixProviderId) });
  return t('settings.asrPreset.hint.' + preset, { llm });
}
function buildAsrPresetBlock(advanced) {
  const block = el('div', 'field-block asr-preset-block');
  block.appendChild(el('label', '', t('settings.asrPreset.title')));
  const targets = asrPresetTargets();
  const current = asrCurrentPreset(state.config, targets);
  const row = el('div', 'asr-preset-row');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', t('settings.asrPreset.title'));
  const hint = el('p', 'field-help muted asr-preset-hint', asrPresetHintText(current, targets));
  const buttons = [];
  const paint = active => { for (const b of buttons) b.setAttribute('aria-pressed', b.dataset.preset === active ? 'true' : 'false'); hint.textContent = asrPresetHintText(active, targets); };
  const save = async (patch, active) => {
    for (const b of buttons) b.disabled = true;
    const saved = await saveConfigPartial(patch);
    for (const b of buttons) b.disabled = !asrPresetAvailable(targets[b.dataset.preset]) && ASR_PRESETS.includes(b.dataset.preset);
    if (saved) { paint(active); toast(t('settings.asrPreset.toast'), 'ok'); renderAsrSettings(); }
  };
  for (const p of ['off', ...ASR_PRESETS, 'custom']) {
    const b = el('button', 'asr-preset-btn', t('settings.asrPreset.' + p));
    b.type = 'button'; b.dataset.preset = p;
    b.setAttribute('aria-pressed', p === current ? 'true' : 'false');
    if (ASR_PRESETS.includes(p) && !asrPresetAvailable(targets[p])) { b.disabled = true; b.title = t('settings.asrPreset.need.' + p); }
    b.onclick = () => {
      if (p === 'custom') { advanced.open = true; paint('custom'); const first = advanced.querySelector('select'); if (first) { try { first.focus(); } catch { /* 不可聚焦 */ } } return; }
      if (p === 'off') { void save({ asrStreamProviderId: '', asrStreamModel: '', asrProviderId: '', asrModel: '' }, 'off'); return; }
      void save(asrPresetPatch(targets[p]), p);
    };
    buttons.push(b); row.appendChild(b);
  }
  block.append(row, hint);
  return block;
}
// 59 号文：语音词库 —— 个人词（一行一条「词 = 被听成的样子1, 样子2」）＋ 内置常用词表开关。数据不在 config 里（单独一份
// <data>/voice-lexicon.json，经 GET/POST /api/audio/lexicon 读写），所以不进底部「保存」那份整体补丁：文本框有自己的「保存词库」，
// 内置表开关选中即存。块只建一次、挂在上面几栏之后 —— renderAsrSettings 每存一次语音配置都会重画上面几栏，编辑到一半的词不能被冲掉；
// 文本框没动过才从服务端重读（第二步从修改里学来的词会在这里冒出来）。index.html 照旧零静态 asr 标记。
let asrLexiconBlock = null;
let asrLexiconDirty = false;
let asrLexiconLoad = null;
let asrLexiconRelabel = null;
function asrLexiconErrorKey(e) {
  const code = apiErrorInfo(e).code;
  if (code === 'voice.lexicon_too_many') return 'settings.asrLexicon.error.tooMany';
  if (code === 'voice.lexicon_too_large') return 'settings.asrLexicon.error.tooLarge';
  return 'settings.asrLexicon.error.failed';
}
function buildAsrLexiconBlock() {
  const block = el('div', 'field-block asr-lexicon');
  const title = el('label', '', '');
  const help = el('p', 'field-help muted', '');
  const area = el('textarea', 'asr-lexicon-text');
  area.rows = 6;
  area.spellcheck = false;
  const save = el('button', 'asr-lexicon-save', '');
  save.type = 'button';
  const count = el('span', 'field-help muted asr-lexicon-count', '');
  const actions = el('div', 'asr-lexicon-actions');
  actions.append(save, count);
  // 59 号文 §6：从我的修改里学（缺省开；关掉只是不再学，学会的词留着）。与内置表开关同一个模具：选中即存。
  const learnRow = el('label', 'asr-lexicon-toggle asr-lexicon-learn');
  const learnBox = el('input');
  learnBox.type = 'checkbox';
  const learnText = el('span', '', '');
  learnRow.append(learnBox, learnText);
  const baseRow = el('label', 'asr-lexicon-toggle asr-lexicon-base');
  const baseBox = el('input');
  baseBox.type = 'checkbox';
  const baseText = el('span', '', '');
  baseRow.append(baseBox, baseText);
  const viewBase = el('button', 'asr-lexicon-view-base', '');
  viewBase.type = 'button';
  const baseList = el('pre', 'asr-lexicon-base-list');
  baseList.hidden = true;
  const note = el('p', 'field-help muted', '');
  block.append(title, help, area, actions, learnRow, baseRow, viewBase, baseList, note);
  let last = null;   // 最近一次从服务端拿到的视图（换界面语言时重写计数与内置表那一行要用）
  // 块只建一次，所以文案不能只在建的时候写一遍：每次 renderAsrSettings 都重写（换了界面语言也跟着换）。
  asrLexiconRelabel = () => {
    title.textContent = t('settings.asrLexicon.title');
    help.textContent = t('settings.asrLexicon.help');
    note.textContent = t('settings.asrLexicon.note');
    area.placeholder = t('settings.asrLexicon.placeholder');
    area.setAttribute('aria-label', t('settings.asrLexicon.title'));
    save.textContent = t('settings.asrLexicon.save');
    viewBase.textContent = t(baseList.hidden ? 'settings.asrLexicon.viewBase' : 'settings.asrLexicon.hideBase');
    learnText.textContent = t('settings.asrLexicon.learn');
    if (last) {
      const learned = Number(last.learned) || 0, typed = Number(last.typed) || 0, pending = Number(last.pending) || 0;
      count.textContent = learned || typed || pending
        ? tCount('settings.asrLexicon.countLearned', Number(last.count) || 0, { learned, typed, pending })
        : tCount('settings.asrLexicon.count', Number(last.count) || 0);
      baseText.textContent = t('settings.asrLexicon.base', { count: Number(last.base && last.base.count) || 0 });
    }
  };
  // keepText：读回来的时候用户已经动了文本框（打开设置后抢先打了字）→ 只更新计数与开关，不覆盖他打的字。
  const paint = (view, keepText = false) => {
    if (!view) return;
    last = view;
    if (!keepText) { area.value = String(view.text || ''); asrLexiconDirty = false; area.dispatchEvent(new Event('settings:clean', { bubbles: true })); }
    baseBox.checked = !(view.base && view.base.enabled === false);
    learnBox.checked = view.learn !== false;
    asrLexiconRelabel();
  };
  area.addEventListener('input', () => { asrLexiconDirty = true; }); area.addEventListener('settings:discard', () => { asrLexiconDirty = false; });   // settings-unsaved.js
  asrLexiconLoad = async () => {
    try { const view = await api('/api/audio/lexicon'); paint(view, asrLexiconDirty); }
    catch { count.textContent = t('settings.asrLexicon.loadFailed'); }
  };
  save.onclick = async () => {
    save.disabled = true;
    try {
      const r = await api('/api/audio/lexicon', { method: 'POST', body: JSON.stringify({ text: area.value }) });
      paint(r);
      toast(r.skipped ? tCount('settings.asrLexicon.savedSkipped', r.count, { skipped: r.skipped }) : tCount('settings.asrLexicon.saved', r.count), 'ok');
    } catch (e) {
      toast(t(asrLexiconErrorKey(e), apiErrorInfo(e).params || {}), 'err');
    } finally { save.disabled = false; }
  };
  // 两个开关同一个模具：选中即存，只回写开关与计数（文本框里没存的改动留着）；存不上就把勾还原。
  const bindToggle = (box, field, onKey, offKey) => {
    box.onchange = async () => {
      const want = box.checked;
      box.disabled = true;
      try {
        const r = await api('/api/audio/lexicon', { method: 'POST', body: JSON.stringify({ [field]: want }) });
        paint(r, true);
        toast(t(box.checked ? onKey : offKey), 'ok');
      } catch {
        box.checked = !want;
        toast(t('settings.asrLexicon.error.failed'), 'err');
      } finally { box.disabled = false; }
    };
  };
  bindToggle(learnBox, 'learn', 'settings.asrLexicon.learnOn', 'settings.asrLexicon.learnOff');
  bindToggle(baseBox, 'base', 'settings.asrLexicon.baseOn', 'settings.asrLexicon.baseOff');
  viewBase.onclick = async () => {
    if (!baseList.hidden) { baseList.hidden = true; asrLexiconRelabel(); return; }
    try {
      const r = await api('/api/audio/lexicon?base=1');
      baseList.textContent = String((r.base && r.base.text) || '');
      baseList.hidden = false;
      asrLexiconRelabel();
    } catch { toast(t('settings.asrLexicon.loadFailed'), 'err'); }
  };
  asrLexiconRelabel();
  return block;
}
function renderAsrLexicon(host) {
  if (!asrLexiconBlock) asrLexiconBlock = buildAsrLexiconBlock();
  if (asrLexiconBlock.parentNode !== host || asrSettingsBlock.nextSibling !== asrLexiconBlock) host.insertBefore(asrLexiconBlock, asrSettingsBlock.nextSibling);
  if (asrLexiconRelabel) asrLexiconRelabel();
  if (!asrLexiconDirty && asrLexiconLoad) void asrLexiconLoad();
}
function mediaProtocolFor(kind, provider, model, protocol) {
  if (kind === 'speech' || kind === 'sound') return kind;
  if (kind === 'video' && /(?:^|-)(?:i2v|r2v|v2v|edit|motion-control|humanactor|omni|o1|vision-video)(?:-|$)|^minimax-video-v2\.3-fast$/i.test(model)) return 'needsInput';
  if (protocol) return protocol;
  const url = provider?.baseUrl || '';
  if (/^https:\/\/generativelanguage\.googleapis\.com(?:\/|$)/i.test(url)) return 'gemini';
  if (kind === 'video') {
    if (/^https:\/\/tokenhub\.tencentmaas\.com(?:\/|$)/i.test(url)) return 'tokenhub';
    if (/^https:\/\/ark\.[a-z0-9-]+\.volces\.com(?:\/|$)/i.test(url)) return 'ark';
    if (/^wan\d/i.test(model) || (/^https:\/\/[\w.-]+\.(?:aliyuncs|aliyun)\.com(?:\/|$)/i.test(url) && /^(wan|happyhorse)/i.test(model))) return 'wan';
  }
  if (kind === 'image' && /^(gpt-image|dall-e)/i.test(model)) return 'images';
  // A catalog entry alone is insufficient evidence that a gateway can return media over chat.
  if (/veo[-.]|nano[-_ ]?banana|gemini.*image|seedance|happyhorse|kling|wan-v|vidu-video|pixverse-video|minimax-video|hy-video/i.test(model)) return 'choose';
  return provider?.apiStyle && ['chat','responses'].includes(provider.apiStyle) ? provider.apiStyle : 'chat';
}

function renderMediaGeneration() {
  const host = $('mediaGenerationRows'), save = $('saveMediaGeneration');
  if (!host || !save || typedIn(host)) return;   // 有没保存的改动：别的刷新不重画
  const providers = (state.config?.providers || []).filter(p => p.type === 'openai-compat');
  const controls = [];
  const key = (kind, provider, model) => JSON.stringify([kind, provider, model]);
  const profiles = new Map((state.config?.mediaProtocolProfiles || []).map(p => [key(p.kind,p.providerId,p.model),p]));
  const remember = (kind, providerId, model, protocol) => {
    if (!providerId || !model) return;
    const id = key(kind,providerId,model);
    profiles.delete(id);
    if (protocol) profiles.set(id,{kind,providerId,model,protocol});
  };
  host.replaceChildren();
  for (const [kind, example, label, match, adapters] of [
    ['video', 'veo-3.1-fast-generate', t('media.wan'), /veo|sora|wan[.-]?[v\d]|t2v|i2v|r2v|happyhorse|kling|seedance|video|视频/i, ['tower-web', 'tower', 'gemini', 'ark', 'wan', 'tokenhub', 'videos', 'chat', 'responses']],
    ['image', 'gemini-nano-banana-2.1', t('media.image'), /image|banana|flux|dall-e|seedream|t2i|生图/i, ['tower-web', 'tower', 'gemini', 'images', 'chat', 'responses']],
    ['speech', 'gpt-4o-mini-tts', t('media.speech'), /tts|speech|voice|语音/i, []],
    ['sound', 'eleven_text_to_sound_v2', t('media.sound'), /sound|sfx|音效/i, []],
  ]) {
    const current = state.config?.mediaGeneration?.[kind];
    const row = el('div', 'model-assign-row'), pick = el('div', 'model-assign-pick');
    row.dataset.mediaKind = kind;
    const provider = el('select'), model = el('select'), manual = el('input'), protocol = el('select');
    provider.setAttribute('aria-label', label);
    model.setAttribute('aria-label', label + ' · ' + t('media.model'));
    manual.setAttribute('aria-label', label + ' · ' + t('media.manual'));
    protocol.setAttribute('aria-label', label + ' · ' + t('media.protocol'));
    const autoLimit = el('select');
    autoLimit.setAttribute('aria-label',label+' · '+t('media.towerApproval'));
    autoLimit.add(new Option(t('media.towerManual'),'0'));
    for (const count of [1,2,3,5]) autoLimit.add(new Option(t('media.towerAuto',{count}),String(count)));
    autoLimit.style.gridColumn = '1 / -1';
    autoLimit.title = t('media.towerAutoHint');
    fillProviderSelect(provider, { providers, value: current?.providerId, follow: t('media.off') });
    manual.placeholder = example;
    manual.maxLength = 160;
    const names = { 'tower-web': t('media.towerWeb'), tower: t('media.towerApi'), chat: 'Chat Completions', responses: 'Responses', gemini: 'Gemini API', images: '/images/generations', videos: '/videos', wan: 'DashScope · Wan / HappyHorse', ark: 'Ark · Seedance', tokenhub: 'Tencent TokenHub', choose: t('media.choose'), needsInput: t('media.needsInput') };
    for (const key of ['', ...adapters]) protocol.add(new Option(names[key] || t('media.auto'), key));
    const selected = () => providers.find(p => p.id === provider.value);
    const profileRows = () => [...profiles.values()].filter(p => p.kind === kind && p.providerId === provider.value);
    const models = () => {
      const list = providerModels(selected());
      for (const entry of profileRows()) {
        if (!list.some(m => m.id === entry.model) && !selected()?.hiddenModels?.includes(entry.model)) list.push({id:entry.model,label:entry.model});
      }
      const rank = m => mediaProtocolFor(kind, selected(), m.id) === 'needsInput' ? 2 : match.test(m.id) ? 0 : 1;
      return list.sort((a,b) => rank(a) - rank(b)).map(m => {
        const saved = profiles.get(key(kind,provider.value,m.id));
        const note = rank(m) === 2 ? names.needsInput : saved ? names[saved.protocol] : '';
        return note ? {...m, label:m.label + ' · ' + note} : m;
      });
    };
    const chosen = () => model.value || manual.value.trim();
    const sync = () => {
      model.disabled = protocol.disabled = !provider.value;
      manual.hidden = !provider.value || !!model.value;
      const tower = /^(?:https:\/\/tower-ai(?:-private)?\.yottastudios\.com(?::443)?|http:\/\/tower-ai-private\.yottastudios\.com(?::80)?)(?:\/|$)/i.test(selected()?.baseUrl || '');
      for (const option of protocol.options) {
        if (option.value.startsWith('tower')) option.hidden = option.disabled = !tower;
      }
      if (!tower && protocol.value.startsWith('tower')) protocol.value = '';
      autoLimit.hidden = !tower || protocol.value !== 'tower-web';
      autoLimit.disabled = autoLimit.hidden;
      if (autoLimit.hidden) autoLimit.value = '0';
      const mode = mediaProtocolFor(kind,selected(),chosen());
      protocol.options[0].text = provider.value && chosen() && adapters.length
        ? (mode === 'choose' || mode === 'needsInput' ? names[mode] : t('media.auto') + ' · ' + names[mode])
        : t('media.auto');
    };
    const restore = () => {
      protocol.value = profiles.get(key(kind,provider.value,chosen()))?.protocol || '';
      autoLimit.value = current?.providerId === provider.value && current?.model === chosen() ? String(current.autoLimit || 0) : '0';
      sync();
    };
    const fill = saved => {
      bindModelSelect(model, { models, value: saved?.model || '', emptyLabel: () => t('media.manual'), onRefresh: sync });
      manual.value = '';
      restore();
    };
    // 比较服务商时保留当前设置页的草稿。模型和手填值按服务商隔离，自动批准额度不跨模型迁移。
    const drafts = new Map();
    let activeProvider = provider.value;
    let manualProtocol = '';
    provider.onchange = () => {
      drafts.set(activeProvider, { model: model.value, manual: manual.value, manualProtocol, limit: autoLimit.value });
      activeProvider = provider.value;
      const draft = drafts.get(activeProvider);
      fill(draft || (activeProvider === current?.providerId ? current : null));
      manualProtocol = draft?.manualProtocol || '';
      if (draft) {
        manual.value = draft.manual;
        restore();
        if (manualProtocol && !model.value && !profiles.has(key(kind, provider.value, chosen()))) protocol.value = manualProtocol;
        sync();
        if (!autoLimit.disabled) autoLimit.value = draft.limit;
      }
    };
    model.onchange = () => { manualProtocol = ''; restore(); };
    manual.oninput = () => {
      // 允许先选协议再填写模型；已有明确模型配置时按该模型恢复。
      if (!manualProtocol || profiles.has(key(kind, provider.value, chosen()))) {
        restore();
      } else {
        protocol.value = manualProtocol;
        autoLimit.value = '0';
        sync();
      }
    };
    protocol.onchange = () => {
      manualProtocol = !chosen() ? protocol.value : '';
      remember(kind,provider.value,chosen(),protocol.value);
      autoLimit.value = '0';
      sync();
    };
    fill(current);
    controls.push({ kind, provider, model, manual, protocol, autoLimit });
    pick.append(provider, model, manual);
    if (adapters.length) pick.append(protocol, autoLimit);
    row.append(el('div', 'model-assign-label', label), pick);
    host.appendChild(row);
  }
  save.onclick = async () => {
    const mediaGeneration = {};
    for (const { kind, provider, model, manual, protocol, autoLimit } of controls) {
      if (!provider.value) continue;
      const id = model.value || manual.value.trim();
      if (!id || id.length > 160) { (model.value ? model : manual).focus(); toast(t('media.modelRequired'), 'err'); return; }
      const selected = providers.find(p => p.id === provider.value);
      const mode = mediaProtocolFor(kind,selected,id,protocol.value);
      if (mode === 'choose' || mode === 'needsInput') {
        (mode === 'choose' ? protocol : model).focus(); toast(t(mode === 'choose' ? 'media.choose' : 'media.needsInput'), 'err'); return;
      }
      remember(kind,provider.value,id,protocol.value);
      mediaGeneration[kind] = { providerId: provider.value, model: id, ...(protocol.value ? {protocol:protocol.value} : {}),
        ...(protocol.value === 'tower-web' && !autoLimit.disabled && Number(autoLimit.value) ? {autoLimit:Number(autoLimit.value)} : {}) };
    }
    save.disabled = true;
    try {
      if (await saveConfigPartial({ mediaGeneration, mediaProtocolProfiles:[...profiles.values()] })) {
        host.dispatchEvent(new Event('settings:clean', { bubbles: true })); renderMediaGeneration();
        toast(t('media.saved'), 'ok');
      }
    } finally { save.disabled = false; }
  };
}

function renderAsrSettings() {
  // 2026-10 设置补全：语音识别有了自己的页签 #stab-voice（修前追加在服务商页最底下，被服务商卡片淹没）。
  const host = $('stab-voice') || $('stab-providers');
  if (!host || typedIn(asrSettingsBlock?.querySelector('.asr-add-model'))) return;   // 名字填了一半：不重画
  const options = asrCapableOptions();
  if (!asrSettingsBlock) { asrSettingsBlock = el('div', 'asr-settings'); host.appendChild(asrSettingsBlock); }
  renderAsrLexicon(host);   // 59 号文：语音词库挂在下面几栏之后（只建一次，见 buildAsrLexiconBlock 头注）
  const wasOpen = Boolean(asrSettingsBlock.querySelector('.asr-advanced[open]'));
  asrSettingsBlock.textContent = '';
  const streamBlock = buildAsrStreamBlock();   // 130：实时识别在前（先出字），整段识别／校正在后
  const fixBlock = buildAsrFixBlock();         // 131b：句尾改错最后（说完一句之后怎么改）
  // 133c：三栏收进折叠的「高级」区；档位对不上任何一档（自定义）时默认展开，否则记住用户刚才开没开
  const advanced = el('details', 'asr-advanced');
  advanced.appendChild(el('summary', '', t('settings.asrPreset.advanced')));
  const presetBlock = buildAsrPresetBlock(advanced);
  advanced.open = wasOpen || asrCurrentPreset(state.config, asrPresetTargets()) === 'custom';
  const block = el('div', 'field-block');
  const label = el('label', '', t('settings.asr.title'));
  const roleHint = el('p', 'field-help muted', t('settings.asr.roleHint'));
  if (!options.length) {
    block.append(label, roleHint, el('p', 'field-help muted', t('settings.asr.none')), buildAsrAddRow());
    advanced.append(streamBlock, block, fixBlock);
    asrSettingsBlock.append(presetBlock, advanced);
    return;
  }
  const select = el('select', 'asr-select');
  const opt = (text, value) => { const o = el('option'); o.textContent = text; o.value = value; return o; };
  const curP = String(state.config && state.config.asrProviderId || ''), curM = String(state.config && state.config.asrModel || '');
  const curValue = (curP && curM) ? curP + ASR_VALUE_SEP + curM : '';
  bindModelSelect(select, {
    models: () => asrCapableOptions().map(o => ({ id: o.providerId + ASR_VALUE_SEP + o.modelId, label: o.providerLabel + ' / ' + o.modelLabel })),
    value: curValue, emptyLabel: () => t('settings.asr.disabled'), labelOnly: true,   // 值是「服务商␟模型」拼的，不能再拼进可见文字（修前显示成「… · openai-compatible□fun-asr…」）
  });
  const hint = el('p', 'field-help muted', select.value ? t('settings.asr.hintSet') : t('settings.asr.hintUnset'));
  select.onchange = async () => {
    const [asrProviderId = '', asrModel = ''] = select.value.split(ASR_VALUE_SEP);
    select.disabled = true;
    const saved = await saveConfigPartial({ asrProviderId, asrModel });
    select.disabled = false;
    if (saved) {
      hint.textContent = select.value ? t('settings.asr.hintSet') : t('settings.asr.hintUnset');
      toast(t(asrProviderId ? 'settings.asr.toastSet' : 'settings.asr.toastReset'), 'ok');
    }
  };
  block.append(label, roleHint, select, hint, buildAsrAddRow());
  advanced.append(streamBlock, block, fixBlock);
  asrSettingsBlock.append(presetBlock, advanced);
}
// ruyi-toolbox 扩展组件(用户 2026-09-21:「toolbox 下的都自动识别接入,开箱即用」)。服务端 04f 在启动时已经把登记过的组件
// 拉起／接好了,这里只做两件事:① 设置页「MCP」页签底部画一栏「扩展组件」—— 看得见接了什么、各自什么状态,能逐个停用、
// 能整体关掉自动发现(「自动,但不是悄悄」);② 第一次见到某个组件时给一句看得见的提示。与语音识别那一栏同模具:
// index.html 零静态标记,节点全由本函数动态建;一个组件都没登记时整块不渲染(没装 toolbox 的人设置页逐字节不变)。
// 命令行不在这里出现 —— /api/status 的视图本来就不带,能改的只有「接不接」。
let toolboxSettingsBlock = null;
const TOOLBOX_STATE_KEYS = { running: 'settings.toolbox.state.running', starting: 'settings.toolbox.state.starting', failed: 'settings.toolbox.state.failed', exited: 'settings.toolbox.state.failed', stopped: 'settings.toolbox.state.stopped', idle: 'settings.toolbox.state.starting', disabled: 'settings.toolbox.state.disabled', registered: 'settings.toolbox.state.registered', withheld: 'settings.toolbox.state.withheld' };
const saveToolboxPatch = toolboxSaver({ state, saveConfigPartial, refreshStatus });
function renderToolboxSettings() {
  // 2026-10 设置补全：#toolboxSettingsHost 搬进独立的「扩展组件」页签；没有组件时那一页显示空态句（#toolboxSettingsEmpty）。
  const host = $('toolboxSettingsHost') || $('stab-integrations');
  const view = (state.status && state.status.toolbox) || null;
  const components = (view && Array.isArray(view.components)) ? view.components : [];
  { const empty = $('toolboxSettingsEmpty'); if (empty) empty.hidden = components.length > 0; }
  if (!host || !components.length) { if (toolboxSettingsBlock) { toolboxSettingsBlock.remove(); toolboxSettingsBlock = null; } return; }
  if (!toolboxSettingsBlock) { toolboxSettingsBlock = el('div', 'toolbox-settings'); host.appendChild(toolboxSettingsBlock); }
  const restorePlace = keepComponentsPlace(toolboxSettingsBlock);
  toolboxSettingsBlock.textContent = '';
  const block = el('div', 'field-block');
  block.append(el('label', '', t('settings.toolbox.title')), el('p', 'field-help muted', t('settings.toolbox.hint')));
  const master = el('label', 'check toolbox-master');
  const masterBox = el('input'); masterBox.type = 'checkbox'; masterBox.checked = view.autoDiscover !== false;
  masterBox.onchange = async () => { masterBox.disabled = true; const okSaved = await saveToolboxPatch(() => ({ autoDiscover: masterBox.checked })); masterBox.disabled = false; if (!okSaved) masterBox.checked = !masterBox.checked; };
  master.append(masterBox, document.createTextNode(' ' + t('settings.toolbox.autoDiscover')));
  block.appendChild(master);
  const list = el('div', 'toolbox-list');
  for (const c of components) {
    const row = el('div', 'toolbox-row'); row.dataset.state = String(c.state || ''); row.dataset.id = c.id;
    const toggle = el('input'); toggle.type = 'checkbox'; toggle.checked = c.enabled !== false; toggle.disabled = view.autoDiscover === false;
    toggle.setAttribute('aria-label', t('settings.toolbox.enable', { name: ownName(c) || c.id }));
    toggle.onchange = async () => {
      toggle.disabled = true;
      const okSaved = await saveToolboxPatch(current => ({ disabled: withName(current.disabled, c.id, !toggle.checked) }));
      toggle.disabled = false;
      if (!okSaved) toggle.checked = !toggle.checked;
    };
    const provides = c.provides || [];
    const kind = c.bundled ? t('settings.toolbox.kind.bundled') : provides.includes('motion') ? t('settings.toolbox.kind.motion') : provides.includes('mcp') ? t('settings.toolbox.kind.mcp')
      : (provides.includes('asr') ? t('settings.toolbox.kind.asr') : (provides.includes('asr-stream') ? t('settings.toolbox.kind.asrStream') : t('settings.toolbox.kind.service')));
    const name = el('span', 'toolbox-name', (ownName(c) || c.id) + (c.version ? ' · ' + c.version : ''));
    const meta = el('span', 'toolbox-meta muted', kind + ' · ' + t(TOOLBOX_STATE_KEYS[c.state] || 'settings.toolbox.state.starting'));
    row.append(toggle, name, meta);
    for (const line of componentLines(c, t)) row.appendChild(el('p', 'field-help muted', line));
    if (c.folder) {   // 随包组件做过的东西在哪：停用、加密、隐私保护开着时也打得开
      const line = el('p', 'field-help muted toolbox-folder', t('settings.toolbox.folder', { path: c.folder }) + ' ');
      const open = el('button', 'mini', t('settings.toolbox.openFolder')); open.type = 'button';
      open.onclick = () => openPlace('components/' + c.id).catch(error => toast(t('file.open.failed', { reason: apiErrText(error) }), 'err'));
      line.appendChild(open); row.appendChild(line);
    }
    row.append(...failureParts(componentFailure(c, t)), ...componentWordsParts(c, { t, locale: getLocale(), agreed: state.config?.toolbox?.readOnly?.[c.id], save: (tool, on) => saveToolboxPatch(current => ({ readOnly: { ...current.readOnly, [c.id]: withName(current.readOnly?.[c.id], tool, on) } })) }));
    list.appendChild(row);
  }
  block.appendChild(list);
  toolboxSettingsBlock.append(block);
  restorePlace();
}
// 第一次见到某个已经接好的组件、或它开始等更新(本来好好的,更新后要更新的如意)→ 说一句。记在 localStorage(每个浏览器说一次就够,不值得为它开一条服务端路由)。
function announceNewToolboxComponents() {
  const components = (state.status && state.status.toolbox && state.status.toolbox.components) || [];
  let told = [];
  try { told = JSON.parse(localStorage.getItem('wcw.toolbox.announced') || '[]'); } catch { told = []; }
  if (!Array.isArray(told)) told = [];
  // 随工作台一起装的组件不是「新发现」,不打招呼。
  const fresh = components.filter(c => c.enabled !== false && !c.bundled && (c.state === 'running' || c.state === 'registered' || c.withheld === 'version') && !told.includes(componentNewsMark(c)));
  if (!fresh.length) return;
  try { localStorage.setItem('wcw.toolbox.announced', JSON.stringify([...told, ...fresh.map(componentNewsMark)].slice(-50))); } catch { /* 隐私模式：下次再说一遍也无妨 */ }
  void (state.config?.locale && state.config.locale !== 'auto' ? setLocale(state.config.locale) : Promise.resolve()).then(() => { for (const c of fresh) { const news = componentNews(c, ownName(c) || c.id, t); toast(news.text, news.kind, news.kind === 'warn' ? { label: t('common.gotIt'), onClick() {} } : null); } });   // 开机这一刻页面可能还没换到选定的语言
}
// v1.0-S3 (B1): 按搜索服务类型联动显隐相关字段。searxng/custom → 显 Base URL；bing/brave → 显 API 密钥；
// none → 都藏。不改任何值，只切 .hidden。
// v1.0-S6 (A): tavily/bocha → 显 API 密钥 + 显 Base URL（Base URL 可选，留空用官方地址）。Base URL 的 label
// 文案随类型切换：tavily/bocha 时注明「可选」，其余类型保持「Base URL」。
const SEARCH_TYPES_WITH_KEY = ['bing', 'brave', 'tavily', 'bocha', 'deepseek'];
function updateSearchBackendVisibility() {
  const sel = $('cfgSearchType'); if (!sel) return;
  const type = sel.value;
  const baseRow = $('cfgSearchBaseUrlRow');
  const keyRow = $('cfgSearchApiKeyRow');
  const optionalBase = type === 'tavily' || type === 'bocha' || type === 'deepseek'; // 官方地址已内置 → baseUrl 仅作覆写，可留空
  const showBase = type === 'searxng' || type === 'custom' || optionalBase;
  const showKey = SEARCH_TYPES_WITH_KEY.includes(type);
  if (baseRow) {
    baseRow.classList.toggle('hidden', !showBase);
    const lbl = baseRow.querySelector('label');
    if (lbl) lbl.textContent = optionalBase ? t('mcp.baseUrl') : 'Base URL';
  }
  if (keyRow) keyRow.classList.toggle('hidden', !showKey);
}
/* ---------------- v2.7 workspace permissions ---------------- */
let _wsPermsWired = false;
function wireWorkspacePerms() {
  if (_wsPermsWired) return; _wsPermsWired = true;
  const addBtn = $('workspaceAddBtn');
  const addInput = $('workspaceAddInput');
  if (addBtn) addBtn.addEventListener('click', () => addWorkspace());
  if (addInput) addInput.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); addWorkspace(); } });
}
function syncPrimaryInput() {
  const ws = Array.isArray(state.config.workspaces) ? state.config.workspaces : [];
  const wi = $('workspaceInput');
  // 清单删空时主工作区框也要跟着清：修前只在「还有行」时同步，删掉唯一一行后框里还留着旧路径，
  // workspacePatch 又把它当主工作区塞回清单 —— 这一行怎么删都删不掉。
  if (wi && wi !== document.activeElement) wi.value = ws.length ? (ws[0].path || '') : '';
}
function renderWorkspacePerms() {
  wireWorkspacePerms();
  const list = $('workspacePermList'); if (!list) return;
  const ws = Array.isArray(state.config.workspaces) ? state.config.workspaces : [];
  list.innerHTML = '';
  if (!ws.length) { list.append(el('p', 'muted', t('settings.workspacePerm.empty'))); }
  ws.forEach((w, i) => {
    const row = el('div', 'ws-perm-row');
    row.append(el('span', 'ws-perm-idx', String(i + 1)));
    // 走查 P1：长路径从【中间】省略，最后一级文件夹名永远完整（修前从尾部截断，同一父目录下的两行看起来一字不差）。
    row.append(pathMiddleEllipsis(String(w.path || ''), 'ws-perm-path'));
    for (const k of ['read', 'write', 'execute']) {
      const lab = el('label', 'check ws-perm-check');
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = w[k] !== false;
      cb.addEventListener('change', () => {
        void saveWorkspaces(workspacePatch(ws.map((item, index) => index === i ? { ...item, [k]: cb.checked } : item)));
      });
      lab.append(cb, el('span', '', t('settings.workspacePerm.' + k)));
      row.append(lab);
    }
    const up = el('button', 'icon-btn ws-perm-btn', '↑'); up.type = 'button'; up.title = t('settings.workspacePerm.up'); up.disabled = i === 0;
    up.addEventListener('click', () => moveWorkspace(i, i - 1));
    const down = el('button', 'icon-btn ws-perm-btn', '↓'); down.type = 'button'; down.title = t('settings.workspacePerm.down'); down.disabled = i === ws.length - 1;
    down.addEventListener('click', () => moveWorkspace(i, i + 1));
    const rm = el('button', 'icon-btn ws-perm-btn ws-perm-rm', '×'); rm.type = 'button'; rm.title = t('settings.workspacePerm.remove');
    rm.addEventListener('click', () => { void saveWorkspaces(workspacePatch(ws.filter((_, index) => index !== i))); });
    row.append(up, down, rm);
    list.append(row);
  });
  const outside = $('cfgAllowOutsideWorkspace'); if (outside) outside.checked = state.config.allowOutsideWorkspace === true;
}
// W6：工作区清单的每一个动作（勾选、挪位、删、加）改完就存。修前它们只改内存里的 state.config.workspaces、等页脚「保存」，
// 期间顶部工作区选择器若也改了清单，页脚一存就把它盖回去（同键两路写）。补丁构造原样搬自修前的页脚保存。
// 走查 W1-6：设置页的「默认工作文件夹」手填口原来不校验绝对路径（顶栏那条有 looksAbsolutePath ＋ workspace.pathAbsoluteRequired）：
// 敲个 abc 就存成相对路径的工作区。同一判据：不通过 → toast，输入框回填落盘值，这一格按落盘值走（同一次补丁里别的改动照存）。
// 单拎成一个函数而不是塞进 workspacePatch：后者被 unit/frontend-failure-paths 单独切出来在最小上下文里跑，它只该管「构造补丁」。
function sanitizePrimaryWorkspaceInput() {
  const node = $('workspaceInput');
  if (!node) return;
  const value = stripWrappingQuotes(node.value);
  if (value && !looksAbsolutePath(value)) {
    toast(t('workspace.pathAbsoluteRequired'), 'err');
    node.value = String((state.config && state.config.defaultWorkspace) || '');
  } else if (value !== node.value) node.value = value;
}
function workspacePatch(rows) {
  // 列表操作以候选清单为准，不能把输入框里尚未更新的旧首行加回来。
  const source = rows || state.config.workspaces;
  const ws = Array.isArray(source) ? source.map(w => ({
    path: String(w.path || ''), read: w.read !== false, write: w.write !== false, execute: w.execute !== false,
    ...(w.note ? { note: w.note } : {}),
  })) : [];
  if (rows) return { defaultWorkspace: ws[0]?.path || '', workspaces: ws };
  const primaryPath = $('workspaceInput') ? $('workspaceInput').value.trim() : '';
  if (primaryPath) {
    const idx = ws.findIndex(w => workspaceKey(w.path) === workspaceKey(primaryPath));
    if (idx > 0) { const [x] = ws.splice(idx, 1); ws.unshift(x); }
    else if (idx < 0) ws.unshift({ path: primaryPath, read: true, write: true, execute: true });
  }
  return { defaultWorkspace: ws[0]?.path || '', workspaces: ws };
}
let workspaceSaving = false;
async function saveWorkspaces(patch) {
  if (workspaceSaving) return false;
  workspaceSaving = true;
  const controls = [$('workspaceInput'), $('workspaceAddBtn'), $('cfgAllowOutsideWorkspace'),
    ...($('workspacePermList')?.querySelectorAll('input,button') || [])].filter(node => node && !node.disabled);
  for (const node of controls) node.disabled = true;
  try {
    return await saveConfigPartial(patch);
  } finally {
    workspaceSaving = false;
    for (const node of controls) node.disabled = false;
    syncPrimaryInput();
    renderWorkspacePerms();
    try { renderWorkspacePicker(); } catch (error) { console.warn('[settings] renderWorkspacePicker failed', error); }
  }
}
function moveWorkspace(from, to) {
  const ws = (state.config.workspaces || []).slice();
  if (to < 0 || to >= ws.length) return;
  const [x] = ws.splice(from, 1); ws.splice(to, 0, x);
  void saveWorkspaces(workspacePatch(ws));
}
async function addWorkspace() {
  const input = $('workspaceAddInput');
  let dir = input ? String(input.value).trim() : '';
  if (!dir) {
    const pickBody = JSON.stringify({ title: t('workspace.chooseTitle'), initialDir: (state.config && state.config.defaultWorkspace) || '' });
    try { const r = await api('/api/pick-folder', { method: 'POST', body: pickBody }); if (r && r.ok && r.path) dir = r.path; } catch { /* ignore */ }
  }
  if (!dir) { toast(t('settings.workspacePerm.pathRequired'), 'err'); return; }
  // 走查 W1-6：手填的路径与顶栏同一判据（原生选择器给的一定是绝对路径，不受影响）；不通过就 toast，输入框原样留着让用户改。
  dir = stripWrappingQuotes(dir);
  if (!looksAbsolutePath(dir)) { toast(t('workspace.pathAbsoluteRequired'), 'err'); if (input) input.focus(); return; }
  const ws = (state.config.workspaces || []).slice();
  if (!ws.some(w => workspaceKey(w.path) === workspaceKey(dir))) {
    ws.push({ path: dir, read: true, write: true, execute: true });
  }
  const submitted = input?.value;
  if (await saveWorkspaces(workspacePatch(ws)) && input && submitted === input.value) input.value = '';
}
// W6：修前的页脚「保存」一次提交约 45 个键 —— 整份表单快照。任何别处（线程头的思考强度、齿轮菜单的界面切换、向导的语言、
// 工作区选择器）在弹窗开着期间改过的同一个键，都会被这份快照写回去；而页签之间切换（体检页会 refreshStatus）又会把
// 还没保存的输入冲掉。现在除服务商卡片外，每个控件（或必须一起写的一组）一条补丁构造器，改了（change）就存。
// 补丁构造器的内容原样搬自修前的页脚保存（钳位与缺省值一个没改）；after 是存成功之后要跟着刷的那一面。
const lineList = id => ($(id) ? $(id).value.split('\n').map(s => s.trim()).filter(Boolean) : []);
// 走查 W1：最大轮次 / 思考预算是纯文本框，填 abc 会原样落盘并变成 `--max-turns abc` 传给 CLI。留空 = 不限/自适应；
// 其余必须是正整数 —— 不是就不写盘，toast 说明并把框回填成落盘值。
function digitsOrEmptyPatch(id, key) {
  const node = $(id);
  const raw = node ? node.value.trim() : '';
  if (raw === '' || /^[1-9]\d{0,8}$/.test(raw)) return { [key]: raw };
  toast(t('settings.positiveIntegerOnly'), 'err');
  if (node) node.value = String((state.config && state.config[key]) || '');
  return null;
}
function claudeEndpointPatch() {
  // 地址、密钥、鉴权方式一起写：服务端的掩码闸按「密钥会去的地址变没变」判（107-S2），拆开写会误判。
  return {
    modelsApiBase: $('cfgModelsApiBase') ? $('cfgModelsApiBase').value.trim() : '',
    modelsApiKey: $('cfgModelsApiKey') ? $('cfgModelsApiKey').value : '',
    claudeAuthMode: $('cfgClaudeAuthMode') ? $('cfgClaudeAuthMode').value : (state.config.claudeAuthMode || 'auto'),
  };
}
// 写盘要多做一步的字段；其余按类型直接取控件的值（settings-catalog.js formStored）。
const SAVE_PATCH = Object.freeze({
  locale: () => ({ locale: $('cfgLocale').value === 'auto' ? detectLocale() : $('cfgLocale').value }),
  maxTurns: () => digitsOrEmptyPatch('cfgMaxTurns', 'maxTurns'),
  thinkingBudget: () => digitsOrEmptyPatch('cfgThinkBudget', 'thinkingBudget'),
});
const AFTER_SAVE = Object.freeze({
  locale: async patch => { await setLocale(patch.locale); fillSettings(); },
  uiMode: patch => applyUiMode(patch.uiMode),   // v0.9-S1 (C1)
  claudePath: refreshStatus,
  discoverModelsFromProxy: () => refreshModels(),
  extraModels: () => refreshModels(),
});
const INSTANT_SETTINGS = Object.freeze([
  // 一个字段一条（全局默认权限与管家那几格的写口在 steward-settings.js，切「全自动」要就地二次确认）。
  ...formFields().filter(field => !field.group).map(field => ({ ids: [field.id], after: AFTER_SAVE[field.key],
    patch: SAVE_PATCH[field.key] || (() => ({ [field.key]: formStored(field, field.type === 'check' ? $(field.id).checked : $(field.id).value) })) })),
  // 必须一起写的几组，和不在表里的两处（工作区、新线程默认引擎）。
  { ids: ['workspaceInput'], patch: () => { sanitizePrimaryWorkspaceInput(); return workspacePatch(); }, save: saveWorkspaces },
  { ids: ['cfgAllowOutsideWorkspace'], patch: () => ({ allowOutsideWorkspace: $('cfgAllowOutsideWorkspace').checked }), save: saveWorkspaces },
  // 月度成本预算：留空 → null（不设预算，用量看板不显进度）。后端接纳 {monthly,currency}。
  { ids: ['cfgUsageBudgetMonthly', 'cfgUsageBudgetCurrency'], whole: true, patch: () => ({
    usageBudget: (() => {
      const m = $('cfgUsageBudgetMonthly'); const cur = $('cfgUsageBudgetCurrency');
      const v = m ? m.value.trim() : '';
      if (v === '') return null;
      const n = Number(v);
      return { monthly: Number.isFinite(n) ? Math.max(0, n) : 0, currency: cur ? cur.value : 'CNY' };
    })(),
  }), after: () => {
    // 走查 W1-15：预算存了，但用量面板还拿着改前拉的那份缓存（预算进度条用的就是旧预算）。通知它作废缓存、
    // 面板正显示着就当场重拉（usage-dashboard.js 听这个事件；两个模块不互相 import）。
    try { document.dispatchEvent(new CustomEvent('ruyi:usage-budget-changed')); } catch { /* 无 document（单测）时不派 */ }
  } },
  // 123-N2:新线程默认引擎。后端 normalizeConfig 再钳一次白名单(非法值回落 'last')。
  { ids: ['cfgNewThreadEngine'], patch: () => ({ newThreadEngine: $('cfgNewThreadEngine').value === 'global' ? 'global' : 'last' }), after: () => fillMainEngineSelects() },
  { ids: ['cfgModelsApiBase', 'cfgModelsApiKey', 'cfgClaudeAuthMode'], whole: true, patch: () => claudeEndpointPatch(), after: () => refreshModels() },
  // Claude 第三方端点可选单价（次要）：两项皆空 → null。后端若支持 config.claudePricing 则据以估算成本。
  { ids: ['cfgClaudePriceIn', 'cfgClaudePriceOut', 'cfgClaudePriceCurrency'], whole: true, patch: () => ({
    claudePricing: (() => {
      const pi = $('cfgClaudePriceIn'), po = $('cfgClaudePriceOut'), pc = $('cfgClaudePriceCurrency');
      const iv = pi ? pi.value.trim() : '', ov = po ? po.value.trim() : '';
      if (iv === '' && ov === '') return null;
      const out = { currency: pc ? pc.value : 'CNY' };
      if (iv !== '') { const n = Number(iv); if (Number.isFinite(n)) out.inputPerM = Math.max(0, n); }
      if (ov !== '') { const n = Number(ov); if (Number.isFinite(n)) out.outputPerM = Math.max(0, n); }
      return out;
    })(),
  }) },
  // 联网搜索：apiKey 走 providers 同款掩码回存 —— 框内仍是 ••••<last4>（用户没动它）就原样回传，后端 unmaskSecrets 还原真 key。
  // 换到不用密钥的那几种（不启用、内置、SearXNG、自定义）时密钥一起清掉：掩码跟着换了的类型回传会被服务端整份拒绝，而密钥框这时是藏起来的。
  { ids: ['cfgSearchType', 'cfgSearchBaseUrl', 'cfgSearchApiKey'], patch: () => ({
    searchBackend: {
      type: $('cfgSearchType') ? $('cfgSearchType').value : ((state.config.searchBackend && state.config.searchBackend.type) || 'none'),
      baseUrl: $('cfgSearchBaseUrl') ? $('cfgSearchBaseUrl').value.trim() : '',
      apiKey: $('cfgSearchApiKey') && (SEARCH_TYPES_WITH_KEY.includes($('cfgSearchType')?.value) || $('cfgSearchType')?.value === state.config.searchBackend?.type) ? $('cfgSearchApiKey').value : '',
      ...(state.config.searchBackend && state.config.searchBackend.fallbackToBuiltin === true ? { fallbackToBuiltin: true } : {}),   // 无界面开关,保存时别丢
    },
  }), after: () => { if ($('cfgSearchApiKeyRow')?.classList.contains('hidden')) $('cfgSearchApiKey').value = state.config.searchBackend?.apiKey || ''; } },
  // v0.7d: autodetect stays on so a blank command keeps auto-discovering.
  { ids: ['cfgDesktopMcpEnabled', 'cfgDesktopMcpCommand', 'cfgDesktopMcpArgs', 'cfgDesktopMcpCwd'], patch: () => ({
    desktopMcp: {
      enabled: $('cfgDesktopMcpEnabled') ? $('cfgDesktopMcpEnabled').checked : true,
      command: $('cfgDesktopMcpCommand') ? $('cfgDesktopMcpCommand').value.trim() : '',
      args: lineList('cfgDesktopMcpArgs'),
      cwd: $('cfgDesktopMcpCwd') ? $('cfgDesktopMcpCwd').value.trim() : '',
      autodetect: true,
    },
  }), after: refreshStatus },
  { ids: ['cfgBrowserMode', 'cfgBrowserExecutable', 'cfgBrowserCdpUrl'], patch: () => ({
    browserAutomation: {
      mode: $('cfgBrowserMode') ? $('cfgBrowserMode').value : 'system',
      executable: $('cfgBrowserExecutable') ? $('cfgBrowserExecutable').value.trim() : '',
      cdpUrl: $('cfgBrowserCdpUrl') ? $('cfgBrowserCdpUrl').value.trim() : 'http://127.0.0.1:9222',
    },
  }) },
]);
// 2026-10 设置补全：目录里每一项都是「改了就存」，与上面这张即存表同一个口径（saveConfigPartial 一处写盘、一处刷读面）。
// 输入无效（数字框清空、非数字）→ 不写盘，直接按落盘值回显。存完重填一次：依赖项的置灰态、总是允许清单都跟着变。
async function saveCatalogField(field, stored, drawn) {
  if (stored === undefined) { if (field.refusedKey) toast(t(field.refusedKey), 'err'); refreshSettingsCatalog(); return false; }
  const saved = await saveConfigPartial(catalogPatch(field, stored, state.config), drawn && { [field.key]: drawn });
  if (saved && field.key === 'theme') applyTheme(stored); if (saved && field.key === 'useClaudeCode') void refreshStatus().then(() => showClaudeLeftBehind({ t, api, toast, config: () => state.config, errText: apiErrText }));   // the server looks for the program now
  refreshSettingsCatalog(); if (saved && ['allowCommandTools', 'allowDesktopTools'].includes(field.key)) void showComponentEntryGap({ t, tCount, api, toast, errText: apiErrText });
  return saved;
}
function refreshSettingsCatalog() {
  mountSettingsCatalog({ t, onSave: saveCatalogField, lang: document.documentElement.lang + (isNextLook() ? '+next' : '') + (claudeCodeHidden() ? '+plain' : '') }); mountReadAloudSettings();
  fillSettingsCatalog({ t, config: state.config || {}, onSave: saveCatalogField, status: state.status || null }); paintClaudeCodeStatus({ t, config: state.config, status: state.status });   // 150 U10：语义模型状态句读 status.semanticRuntime
}
let instantSettingsBound = false;
function bindInstantSettings() {
  if (instantSettingsBound) return;
  instantSettingsBound = true;
  for (const entry of INSTANT_SETTINGS) {
    for (const id of entry.ids) {
      const node = $(id);
      if (node) bindSettingChange(node, () => saveInstantSetting(entry));
    }
  }
}
async function saveInstantSetting(entry) {
  if ((entry.whole || entry.ids.length > 1) && !gate.pageFilled()) { toast(t('toast.settingsNotRead'), 'err'); settingsRead()?.catch(() => {}); return false; }   // a group writes its other fields too, and those are still empty
  if (entry.save) return entry.save(entry.patch());
  const patch = await entry.patch(); if (!patch) return false;
  const saved = await saveConfigPartial(patch);
  if (!saved && patch.locale) $('cfgLocale').value = state.config.locale || 'auto';
  if (saved && typeof entry.after === 'function') {
    try { await entry.after(patch); } catch (error) { console.warn('[settings] after-save failed', error); }
  }
  return saved;
}
// W6：只剩「保存服务商」（#saveConfigBtn，挪到了卡片正下方）。保存前先取一次最新配置、把草稿对齐上去 —— 别的写口（线程头
// 「设为新任务默认」、管家改配置、另一个标签页）改 providers 时不一定经过本页的 saveConfigPartial，不对齐就会把它们回滚。
// 对齐是三方合并：用户在卡片上改过的字段留用户的，没改过的跟最新值走。成功后草稿按落盘值重新播种、保存条回到干净。
async function saveSettings() {
  const invalidRow = $('providersList')?.querySelector?.('.prov-conn [aria-invalid="true"]');
  if (invalidRow) { toast(t('provider.connection.fixFirst'), 'err'); invalidRow.focus(); return false; }
  const invalidWindow = $('providersList')?.querySelector?.('[data-prov-field="contextWindow"][aria-invalid="true"]');
  if (invalidWindow) {
    toast(t('ctx.invalidLimit'), 'err');
    invalidWindow.focus();
    return false;
  }
  if (state.providersDraftSeeded === true && Array.isArray(state.providersDraft)) {
    try {
      const fresh = await api('/api/status');
      const latest = fresh && fresh.config && Array.isArray(fresh.config.providers) ? fresh.config.providers : null;
      if (latest) {
        for (const provider of latest) provider.models = providerModels(provider);
        syncProvidersDraft(latest, true);
      }
    } catch { /* 取不到最新值就按手上这份存：服务端仍有缩水备份与掩码闸兜底 */ }
    if (pendingProviders) syncProvidersDraft(pendingProviders, true);
  }
  // 走查 W1-8：服务商卡没有必填校验 —— 空 Base URL 也能「已保存」，还会进主模型下拉；之后第一条消息才报一句生硬的英文。
  // 与欢迎向导同一个判据（validateBaseUrlShape）：点名第一张不合格的卡、把焦点放到它的地址框，整次保存中止（不写盘）。
  // toolbox- 服务商归自动发现所有（地址由组件登记决定），不查。
  if (state.providersDraftSeeded === true && Array.isArray(state.providersDraft)) {
    const badIdx = state.providersDraft.findIndex(item => item && !isToolboxProvider(item) && !validateBaseUrlShape(item.baseUrl).ok);
    if (badIdx >= 0) {
      const bad = state.providersDraft[badIdx];
      toast(t('provider.baseUrlInvalid', { name: bad.label || bad.id, reason: t('onboarding.wizard.validate.' + validateBaseUrlShape(bad.baseUrl).code) }), 'err');
      const card = $('providersList') && $('providersList').children[badIdx];
      const field = card && card.querySelector('[data-prov-field="baseUrl"]');
      if (field) { try { field.scrollIntoView({ block: 'center' }); field.focus(); } catch { /* 无焦点宿主 */ } }
      return false;
    }
  }
  const patch = {
    // 2026-09-06 事故后的守门：草稿没被 config 播种过（页面加载时设置弹窗开着、或 fillSettings 半途
    // 中断）就不上传 providers —— JSON.stringify 会省略 undefined，服务端 {...current, ...body} 保留现值。
    // 用户在服务商页手动增删（renderProviders 只在播种后才画卡片）都会经过播种，不受影响。
    providers: state.providersDraftSeeded === true ? (state.providersDraft || []) : undefined,
  };
  if (patch.providers === undefined) return false;
  // Only the first unselected, unique chat provider may become the main engine.
  // The server checks its current configuration under the existing write lock.
  patch.selectFirstChatProvider = true;
  const button = $('saveConfigBtn');
  if (button) button.disabled = true;
  const saved = await saveConfigPartial(patch);
  if (!saved) { paintProvidersDirty(); return false; }
  seedProvidersDraft(state.config.providers);
  renderProviders();
  paintProvidersDirty();
  toast(t('settings.providers.saved'), 'ok');
  await refreshStatus();
  return true;
}

/* ---------------- Claude CLI third-party endpoint presets (Coding Plan) ---------------- */
// Fills the flat modelsApiBase/modelsApiKey/claudeAuthMode/extraModels fields for the Claude CLI engine
// (not a Provider — those stay in providersDraft). One click replaces the manual setx steps in
// docs/manuals/ADMIN-GUIDE_CN.md §2.1.1.
function populateClaudeEndpointPresets() {
  const sel = $('cfgClaudeEndpointPreset'); if (!sel) return;
  const previous = sel.value;
  sel.innerHTML = '';
  const presets = (state.status && state.status.claudeEndpointPresets) || [];
  for (const p of presets) { const o = el('option'); o.value = p.id; o.textContent = presetDisplayLabel('claudeEndpoint', p); sel.appendChild(o); }
  if (presets.some(p => p.id === previous)) sel.value = previous;
}
function applyClaudeEndpointPreset() {
  const sel = $('cfgClaudeEndpointPreset'); if (!sel) return;
  const presets = (state.status && state.status.claudeEndpointPresets) || [];
  const preset = presets.find(p => p.id === sel.value) || presets[0];
  if (!preset) return;
  $('cfgModelsApiBase').value = preset.baseUrl || '';
  const authSel = $('cfgClaudeAuthMode'); if (authSel) authSel.value = ['auto', 'bearer', 'x-api-key'].includes(preset.authMode) ? preset.authMode : 'auto';
  // Never clobber a key the user already typed; a preset only ever supplies endpoint/model shape, not secrets.
  const keyInput = $('cfgModelsApiKey');
  if (keyInput && !keyInput.value.trim() && preset.authKeyHint) keyInput.placeholder = preset.authKeyHint;
  if (preset.models && preset.models.length) {
    $('cfgExtraModels').value = preset.models.filter(m => m.id).map(m => `${m.id}|${m.label || m.id}`).join('\n');
  }
  toast(t("toast.presetApplied", { p1: presetDisplayLabel('claudeEndpoint', preset), p2: preset.defaultModelHint ? t('toast.presetHint', { m: preset.defaultModelHint }) : '' }), 'ok');
  // W6：页脚整份保存退役之后，「应用预设」填进来的几格当场存（与手改这几格同一条即存路径）。地址换了而密钥框还是掩码时，
  // 服务端掩码闸会拒绝并说清楚要重填哪一格 —— 这正是它该做的，不绕开。
  void saveConfigPartial({ ...claudeEndpointPatch(), extraModels: lineList('cfgExtraModels') }).then(saved => { if (saved) void refreshModels(); });
}
/* ---------------- providers (native OpenAI-compatible engines) ---------------- */
function populateProviderPresets() {
  const sel = $('providerPresetSelect'); if (!sel) return;
  const selected = sel.value;
  sel.innerHTML = '';
  const presets = (state.status && state.status.providerPresets) || [];
  for (const p of presets) { const o = el('option'); o.value = p.id; o.textContent = presetDisplayLabel('provider', p); sel.appendChild(o); }
  if (presets.some(p => p.id === selected)) sel.value = selected;
}
function addProviderFromPreset() {
  const sel = $('providerPresetSelect'); if (!sel) return;
  const presets = (state.status && state.status.providerPresets) || [];
  const preset = presets.find(p => p.id === sel.value) || presets[0];
  if (!preset) return;
  // 2026-09-06 设置弹窗子审查：草稿从未播种时直接 `|| []` 再 push，会把「原有 5 个」变成「只剩新加的 1 个」
  // 并在下一次保存时整份覆盖（缩水不是清空，旧的备份门也不触发）。先从 config 播种，再在其上追加。
  if (state.providersDraftSeeded !== true || !Array.isArray(state.providersDraft)) {
    state.providersDraft = JSON.parse(JSON.stringify((state.config && state.config.providers) || []));
  }
  state.providersDraftSeeded = true;   // 用户亲手添加 Provider：草稿从此是用户意图，保存时照常上传
  // 118a: 序列化下沉到模块级 providerDraftFromPreset()(与欢迎向导共用同一实现,零行为变化)。
  const draft = providerDraftFromPreset(preset, state.providersDraft.map(p => p.id));
  if (!draft) return;
  state.providersDraft.push(draft);
  renderProviders();
  markProvidersDirty();   // W6：加了一张卡 = 有没存的改动，保存条亮起
}
// Provider 单价编辑器的受控币种清单；属于设置写模型，不随只读用量看板迁移。
const PRICING_CURRENCIES = ['CNY', 'USD', 'EUR', 'GBP', 'JPY'];
// 对抗轮(critic B):prov-cap 折叠分组的 open 状态记忆。renderProviders 全量 innerHTML='' 重建会丢
// open 状态(旧头部开关常驻可见,无此问题;收进折叠组后,locale 切换/加卡/删卡/测连都会整组收起)。
// 用 provider id 作键的模块级 Map,重绘后恢复 —— 不入 draft、不入库,纯 UI 状态。
const providerCapOpen = new Map();
// Unfinished model-specific price rows (model or price missing) kept by provider id across redraws; never enters draft/config or holds secrets.
const incompleteModelPrices = new Map();
const saveIncompleteModelPrices = (id, rows) => {
  if (!id) return;
  if (rows.length) incompleteModelPrices.set(id, rows);
  else incompleteModelPrices.delete(id);
};
const forgetIncompleteModelPrices = id => (id === undefined ? incompleteModelPrices.clear() : incompleteModelPrices.delete(id));
const pruneIncompleteModelPrices = providers => {
  const live = new Set((providers || []).map(p => p?.id).filter(Boolean));
  for (const id of incompleteModelPrices.keys()) if (!live.has(id)) incompleteModelPrices.delete(id);
};
const rawModelPriceRow = row => ({
  model: String(row.querySelector('[data-model-price-model]')?.value || '').trim(),
  inputPerM: String(row.querySelector('[data-model-price-input]')?.value ?? ''),
  cachedInputPerM: String(row.querySelector('[data-model-price-cached]')?.value ?? ''),
  outputPerM: String(row.querySelector('[data-model-price-output]')?.value ?? ''),
});
function renderProviders() {
  const box = $('providersList'); if (!box) return;
  box.innerHTML = '';
  const list = state.providersDraft || [];
  if (!list.length) { box.appendChild(el('div', 'muted', t('provider.empty'))); return; }
  list.forEach((p, idx) => box.appendChild(providerCard(p, idx)));
}
function removeProvider(id) {
  const index = state.providersDraft.findIndex(row => row.id === id);
  if (index < 0 || !confirm(t('provider.deleteConfirm', { name: state.providersDraft[index].label || id }))) return;
  state.providersDraft.splice(index, 1);
  providerCapOpen.delete(id);
  forgetConnectionRows(id);
  forgetIncompleteModelPrices(id);
  markProvidersDirty();
  if (!syncProvidersDraft(pendingProviders, true)) renderProviders();
}
function providerCard(p, idx) {
  const card = el('div', 'prov-card');
  const head = el('div', 'prov-head');
  const labelIn = el('input', 'prov-label'); labelIn.value = p.label || ''; labelIn.placeholder = t('provider.displayNamePlaceholder'); labelIn.oninput = () => { p.label = labelIn.value; };
  const idTag = el('span', 'prov-id', p.id);
  const modChip = el('span', 'prov-modct', tCount('provider.modelCount', providerModels(p).length));
  const testBtn = el('button', 'file-label', t('provider.testConnection')); testBtn.type = 'button'; testBtn.onclick = () => testProvider(p.id, testBtn);
  const delBtn = el('button', 'file-label prov-del', t('common.delete')); delBtn.type = 'button';
  // A6: deleting a provider also drops its API key — confirm so a misclick can't silently lose it.
  // 对抗轮(reverify A):删卡时清 providerCapOpen 记忆,避免 id 复用时新卡继承旧卡折叠状态。
  delBtn.onclick = () => removeProvider(p.id);
  head.append(labelIn, idTag, modChip, testBtn, delBtn);

  // v1.8.2 重构:把零散的「协议与能力」开关(reasoning / vision / apiStyle / serverWebSearch)从头部收进
  // 一个折叠分组,头部只留身份 + 操作按钮。原有文本模式( t('provider.vision')
  // / card.append(...priceB) )全部保留,不破坏前端契约断言。
  const cap = el('details', 'prov-cap'); cap.append(el('summary', '', t('provider.capabilities')));
  // 对抗轮(critic B):重绘后恢复 open 状态;toggle 时写入记忆 Map(按 provider id)。
  if (providerCapOpen.get(p.id)) cap.open = true;
  cap.addEventListener('toggle', () => providerCapOpen.set(p.id, cap.open));
  const reason = el('label', 'check prov-reason'); const rc = el('input'); rc.type = 'checkbox'; rc.checked = !!p.reasoning;
  reason.appendChild(rc); reason.appendChild(document.createTextNode(' ' + t('provider.reasoning')));
  // 服务商的默认思考强度。对话单独选过强度时，使用对话的选择。
  // 只有「支持思考」打开时才会被发出去 → 关着时置灰不隐藏（用户能看见它存在、知道先开哪个）。空 = 按模型默认、不发送。
  const effortLbl = el('label', 'prov-cap-field prov-effort');
  effortLbl.append(el('span', 'prov-cap-caption', t('provider.reasoningEffort')));
  const effortSel = el('select', 'prov-effort-select');
  for (const value of PROVIDER_REASONING_EFFORT_CHOICES) {
    const o = el('option'); o.value = value; o.textContent = t(`provider.reasoningEffort.${value || 'default'}`); effortSel.appendChild(o);
  }
  effortSel.value = PROVIDER_REASONING_EFFORT_CHOICES.includes(p.reasoningEffort) ? p.reasoningEffort : '';
  effortSel.onchange = () => { p.reasoningEffort = effortSel.value; };
  effortLbl.append(effortSel, el('p', 'field-help muted prov-cap-hint', t('provider.reasoningEffort.hint')));
  // 思考强度只在思考开着时发:通用协议看「推理链」;Anthropic 协议看「思考」选择(不是「关」就可选)。
  let syncEffortEnabled = () => { effortSel.disabled = !rc.checked; effortLbl.classList.toggle('is-disabled', !rc.checked); };
  rc.onchange = () => { p.reasoning = rc.checked; syncEffortEnabled(); };
  syncEffortEnabled();
  // v1.7: protocol 选择,选项由协议登记表生成(provider-api-styles.js;chat 缺省)。存 p.apiStyle;
  // 后端 sanitizeProvider 经 normalizeProviderApiStyle 归一。
  // 2026-10:协议决定 Base URL 怎么填、要哪些设置 —— 从折叠的「能力」组里搬到 Base URL 正下方,常驻可见;填地址时按地址自动识别
  // (用户手动选过就不再自动改),旁边一行按协议说清 Base URL 的写法。
  const styleLbl = el('label', 'check prov-style'); styleLbl.appendChild(document.createTextNode(' ' + t('provider.apiStyle') + ' '));
  const sc = el('select'); sc.className = 'prov-style-select'; sc.title = t('provider.apiStyle.hint');
  for (const style of Object.values(PROVIDER_API_STYLES)) {
    const o = el('option'); o.value = style.id; o.textContent = t(style.labelKey); sc.appendChild(o);
  }
  sc.value = normalizeProviderApiStyle(p.apiStyle);
  // v1.8.2: 协议与能力联动 —— 只有登记表里 serverWebSearch 为 true 的协议才可能用服务端 web_search;切到别的协议自动隐藏该开关。
  // 对抗轮(critic C):sync 只做【显隐 + 视觉 uncheck】,绝不 delete p.serverWebSearch —— 否则渲染期
  // (locale 切换/加卡/测连触发 renderProviders)会静默丢弃用户已勾选的意图,responses→chat→responses
  // 往返后已持久化的 true 会被降为 false。删除语义只发生在用户显式切换协议时(sc.onchange 里 delete)。
  const serverSearchLbl = el('label', 'check prov-server-search');
  const ssc = el('input'); ssc.type = 'checkbox'; ssc.checked = !!p.serverWebSearch;
  const syncServerSearchVisibility = () => {
    const searchable = providerApiStyleMeta(sc.value).serverWebSearch;
    serverSearchLbl.style.display = searchable ? '' : 'none';
    if (!searchable) ssc.checked = false; // 视觉 uncheck;字段留给显式用户操作
    // 对抗轮(reverify B):能服务端搜索时让显示镜像字段(外部手编 chat+true 切到 responses 时,显示与落盘一致)。
    else ssc.checked = !!p.serverWebSearch;
  };
  // 缺省协议不落字段(存量 config 零漂移);切到不支持服务端搜索的协议时连同 serverWebSearch 一起删(显式用户操作)。
  let styleTouched = false;   // 用户亲手选过协议:之后填地址不再自动改
  let autoStyle = null;       // { from, to }:协议是被地址自动切过去的(见 stepAutoProviderStyle);推断落空时据此切回。手动选过之后恒为 null
  let conn = null;            // 「怎么连」那几行(provider-connection.js);密钥框画好之后才有
  let autoSws;                // 第一次自动切走那一刻的 p.serverWebSearch(applyStyle 切到不支持服务端搜索的协议会删它;切回时还回去)
  const applyStyle = value => {
    sc.value = normalizeProviderApiStyle(value);
    if (sc.value !== PROVIDER_API_STYLE_DEFAULT) p.apiStyle = sc.value; else delete p.apiStyle;
    if (!providerApiStyleMeta(sc.value).serverWebSearch) delete p.serverWebSearch;
    syncServerSearchVisibility();
    syncAnthropicVisibility();
    conn?.redraw();
  };
  sc.onchange = () => { styleTouched = true; autoStyle = null; autoSws = undefined; applyStyle(sc.value); };
  styleLbl.appendChild(sc);
  // 按协议说清 Base URL 怎么填(provider.apiStyle.hint 那段总说明挂在下拉的 title 上)。
  const styleHint = el('p', 'field-help muted prov-style-hint');
  const urlNote = el('p', 'field-help prov-url-note'); urlNote.hidden = true;   // 「已按地址切到 X 协议」「已去掉端点后缀」
  styleLbl.appendChild(styleHint);
  const visionLbl = visionChoice(p);
  // v1.8.2: serverWebSearch —— 仅 DeepSeek Responses 端点支持服务端 web_search({type:'web_search'})。
  // 开启后 web_search 由服务端执行(更省一轮往返);关闭/不支持时自动回退本地内置搜索(builtin/searxng/…)。
  ssc.onchange = () => { p.serverWebSearch = ssc.checked; };
  serverSearchLbl.appendChild(ssc); serverSearchLbl.appendChild(document.createTextNode(' ' + t('provider.serverWebSearch')));
  const serverSearchHint = el('p', 'field-help muted prov-server-search-hint'); serverSearchHint.textContent = t('provider.serverWebSearch.hint');
  serverSearchLbl.appendChild(serverSearchHint);
  // 107-A1(45 号文 §9.6.3 实测):asrProtocol —— 这家 provider 的【转写协议】。Whisper 形
  // (POST /audio/transcriptions,缺省)与 chat-audio 形(POST /chat/completions + input_audio data URI,
  // MiMo/百炼官方文档协议)。实测:四个 ASR 模型走 Whisper 形全 404,按文档协议直调 200 且字准确率 100%。
  // 与 apiStyle 同模具:缺省值【不写字段】(delete),存量 config 零漂移。
  const asrLbl = el('label', 'check prov-asr-protocol'); asrLbl.appendChild(document.createTextNode(' ' + t('provider.asrProtocol') + ' '));
  const ac = el('select'); ac.className = 'prov-asr-protocol-select';
  for (const [val, key] of [['transcriptions', 'provider.asrProtocol.transcriptions'], ['chat-audio', 'provider.asrProtocol.chatAudio']]) {
    const o = el('option'); o.value = val; o.textContent = t(key); ac.appendChild(o);
  }
  ac.value = p.asrProtocol === 'chat-audio' ? 'chat-audio' : 'transcriptions';
  ac.onchange = () => { if (ac.value === 'chat-audio') p.asrProtocol = 'chat-audio'; else delete p.asrProtocol; };
  asrLbl.appendChild(ac);
  const asrHint = el('p', 'field-help muted prov-asr-protocol-hint'); asrHint.textContent = t('provider.asrProtocol.hint');
  asrLbl.appendChild(asrHint);
  // 2026-10 补字段：语音转写端点 / 子代理模型（所有协议都有）。草稿写法同卡片里别的字段：就地改 p，空值不写成空串
  // （audioBaseUrl 服务端空不落字段，这里空就 delete；subagentModel 服务端缺省就是 ''，与 p.model 同款直接赋值）。
  const audioLbl = el('label', 'prov-cap-field prov-audio-base');
  audioLbl.append(el('span', 'prov-cap-caption', t('provider.audioBaseUrl')));
  const audioIn = el('input'); audioIn.type = 'text'; audioIn.value = p.audioBaseUrl || ''; audioIn.placeholder = t('provider.audioBaseUrl.placeholder');
  audioIn.oninput = () => { const v = audioIn.value.trim(); if (v) p.audioBaseUrl = v; else delete p.audioBaseUrl; };
  audioLbl.append(audioIn, el('p', 'field-help muted prov-cap-hint', t('provider.audioBaseUrl.hint')));
  const subLbl = el('label', 'prov-cap-field prov-subagent-model');
  subLbl.append(el('span', 'prov-cap-caption', t('provider.subagentModel')));
  const subSel = el('select', 'prov-subagent-select');
  bindModelSelect(subSel, { provider: () => p, value: p.subagentModel || '', emptyLabel: () => t('provider.subagentModel.follow') });
  subSel.onchange = () => { p.subagentModel = subSel.value; };
  subLbl.append(subSel, el('p', 'field-help muted prov-cap-hint', t('provider.subagentModel.hint')));
  const extraGrid = el('div', 'prov-cap-grid'); extraGrid.append(audioLbl, subLbl);

  // 2026-10 补字段：Anthropic 协议专属三项（认证方式 / 思考方式 / 拒答自动改派）。是否显示只问协议登记表的 anthropicOptions 能力位。
  // 与「服务端搜索」同口径：切协议只改显隐，不删已存的值。空 = 缺省、不落字段（存量 config 零漂移）。
  // 2026-10 简化:这一组搬到主区(Base URL 下面),只露一个「思考」;认证方式在 3.4 并进「密钥放在哪」那一行,「连接细节」里只剩拒答改派,
  // 拒答改派只在官方地址上显示(别处它不生效)。Anthropic 协议下通用的「推理链」开关隐藏 —— 思考只认这一个选择,不再两处打架。
  const anthropicBox = el('div', 'prov-cap-grid prov-anthropic-opts');
  const choiceField = (cls, captionKey, hintKey, choices, labelKeyOf, field) => {
    const lbl = el('label', 'prov-cap-field ' + cls); lbl.append(el('span', 'prov-cap-caption', t(captionKey)));
    const sel = el('select');
    for (const value of choices) { const o = el('option'); o.value = value; o.textContent = t(labelKeyOf(value)); sel.appendChild(o); }
    sel.value = choices.includes(p[field]) ? p[field] : '';
    sel.onchange = () => { if (sel.value) p[field] = sel.value; else delete p[field]; };
    lbl.append(sel, el('p', 'field-help muted prov-cap-hint', t(hintKey)));
    return lbl;
  };
  const thinkingField = choiceField('prov-anthropic-thinking', 'provider.anthropicThinking', 'provider.anthropicThinking.hint', ANTHROPIC_THINKING_CHOICES,
    v => ({ '': 'provider.anthropicThinking.auto', adaptive: 'provider.anthropicThinking.adaptive', off: 'provider.anthropicThinking.off' })[v], 'anthropicThinking');
  const thinkingSel = thinkingField.querySelector('select');
  thinkingSel.addEventListener('change', () => syncEffortEnabled());
  const more = el('details', 'prov-anthropic-more'); more.append(el('summary', '', t('provider.anthropic.more')));
  const fbLbl = el('label', 'check prov-cap-field prov-anthropic-fallbacks');
  const fbc = el('input'); fbc.type = 'checkbox'; fbc.checked = p.anthropicFallbacks !== 'off';
  fbc.onchange = () => { if (fbc.checked) delete p.anthropicFallbacks; else p.anthropicFallbacks = 'off'; };
  fbLbl.append(fbc, document.createTextNode(' ' + t('provider.anthropicFallbacks')), el('p', 'field-help muted prov-cap-hint', t('provider.anthropicFallbacks.hint')));
  more.append(fbLbl);
  anthropicBox.append(thinkingField, more);
  const isAnthropic = () => providerApiStyleMeta(sc.value).anthropicOptions;
  syncEffortEnabled = () => {
    const on = isAnthropic() ? thinkingSel.value !== 'off' : rc.checked;
    effortSel.disabled = !on; effortLbl.classList.toggle('is-disabled', !on);
  };
  const mediaBox = el('div', 'field-block');
  const syncAnthropicVisibility = () => {
    const anth = isAnthropic();
    mediaBox.hidden = anth;
    anthropicBox.style.display = anth ? '' : 'none';
    more.style.display = isAnthropicOfficialUrl(p.baseUrl) ? '' : 'none';   // 里面只剩「拒答改派」，别处它不生效
    // Anthropic 协议:思考只认上面那一个选择;语音转写(协议 / 地址)是 OpenAI 形端点的能力,Anthropic 端点没有。
    reason.style.display = anth ? 'none' : '';
    asrLbl.style.display = anth ? 'none' : '';
    audioLbl.style.display = anth ? 'none' : '';
    styleHint.textContent = t('provider.apiStyle.urlHint.' + normalizeProviderApiStyle(sc.value));
    bi.placeholder = t('provider.baseUrlPlaceholder.' + normalizeProviderApiStyle(sc.value));
    syncEffortEnabled();
  };

  cap.append(reason, effortLbl, visionLbl, serverSearchLbl, asrLbl, extraGrid, mediaBox);

  const b2 = el('div', 'field-block'); b2.append(el('label', '', 'Base URL'));
  let localCtxHint = null;   // 上下文窗口字段下的本机端点提示(见 cwB);Base URL 改动时即时显隐
  const syncLocalContextHint = () => { if (localCtxHint) localCtxHint.hidden = !providerBaseIsLocalOrLan(p.baseUrl); };
  const bi = el('input'); bi.type = 'text'; bi.dataset.provField = 'baseUrl'; bi.value = p.baseUrl || '';
  const showUrlNote = text => { urlNote.textContent = text; urlNote.hidden = !text; };
  // 按地址认协议(输入时逐键跑、失焦时在剥后缀之前最后跑一次):用户没手动选过协议,地址明显是另一种协议(…/anthropic、api.anthropic.com、
  // …/v1/messages、…/chat/completions、…/responses)就切过去并记下是自动切的;之后地址不再指向它(逐键敲 …/anthropic-proxy/v1 敲过了 /anthropic、
  // 或改粘了别的地址)就切回切换前的协议。状态机见 provider-api-styles.js 的 stepAutoProviderStyle。返回是否动了协议(动了 applyStyle 已同步过显隐)。
  const autoStyleFromUrl = url => {
    const step = stepAutoProviderStyle({ style: normalizeProviderApiStyle(sc.value), touched: styleTouched, auto: autoStyle }, url);
    autoStyle = step.auto;
    if (!step.action) return false;
    if (step.action === 'switched' && autoSws === undefined) autoSws = p.serverWebSearch === undefined ? null : p.serverWebSearch;
    if (step.action === 'reverted') {
      if (autoSws !== undefined && autoSws !== null && providerApiStyleMeta(step.style).serverWebSearch) p.serverWebSearch = autoSws;
      autoSws = undefined;
    }
    applyStyle(step.style);
    showUrlNote(step.action === 'switched' ? t('provider.apiStyle.autoSwitched', { name: t(providerApiStyleMeta(step.style).labelKey) }) : '');
    return true;
  };
  bi.oninput = () => {
    p.baseUrl = bi.value.trim();
    if (!autoStyleFromUrl(p.baseUrl)) syncAnthropicVisibility();
    conn?.ask();
    syncLocalContextHint();
  };
  // 失焦:先按【粘进来的原文】做最后一次协议推断(完整端点 …/v1/messages 本身就是证据),再剥掉端点后缀(服务端会自己补),免得拼成 …/v1/messages/v1/messages。
  bi.onchange = () => {
    const raw = bi.value.trim();
    p.baseUrl = raw;
    autoStyleFromUrl(raw);
    const stripped = p.connection?.exact === true ? raw : stripProviderEndpointSuffix(bi.value);
    void conn.addressLeft();
    if (stripped !== raw) {
      bi.value = stripped; p.baseUrl = stripped;
      // 证据随后缀一起剥掉了:剥完的地址不再说明协议时,这次自动切换就定下来 —— 之后接着编辑不再因为「推断落空」把它切回去。
      if (autoStyle && !inferProviderApiStyleFromUrl(stripped)) autoStyle = null;
      showUrlNote(t('provider.baseUrlSuffixStripped')); syncAnthropicVisibility();
    }
  };
  syncServerSearchVisibility();
  syncAnthropicVisibility();

  const grid = el('div', 'field-grid');
  const kb = el('div', 'field-block'); kb.append(el('label', '', t('provider.apiKey')));
  const keyWrap = el('div', 'prov-key-wrap');
  // 118e: 本机模型端点(Ollama / LM Studio / 回环自建)不需要 API Key。这里只改【提示】,不加任何拦截:
  // 服务端 sanitizeProvider 本来就接受空 apiKey,保存路径一行未动,所以 sk-... 的占位符是唯一会
  // 让新手以为「必须填」的东西。
  const keyOptional = providerKeyOptional(p);
  const ki = providerKeyInput(card, p, keyOptional);
  const eye = el('button', 'prov-key-eye', '👁'); eye.type = 'button'; eye.title = t('provider.toggleApiKeyVisibility');
  eye.onclick = () => { const show = ki.type === 'password'; ki.type = show ? 'text' : 'password'; eye.classList.toggle('on', show); };
  keyWrap.append(ki, eye); kb.append(keyWrap);
  conn = connectionParts({ p, addressInput: bi, keyInput: ki, changed: markProvidersDirty }); connections.set(p, conn);
  b2.append(bi, conn.exact, conn.real, conn.general, styleLbl, urlNote);
  if (keyOptional) kb.append(el('p', 'field-help muted prov-key-optional', t('provider.apiKeyOptionalHint')));
  const mb = el('div', 'field-block'); mb.append(el('label', '', t('provider.model')));
  const mi = el('select');
  // Edit one model's input capabilities without changing the conversation route.
  const mediaModel = el('select');
  mediaModel.dataset.provField = 'mediaModel';
  const mediaGrid = el('div', 'field-grid');
  const mediaFields = ['audio-input', 'video-input'].map(tag => {
    const label = el('label', 'field-block', t('provider.media.' + tag));
    const input = el('select');
    input.dataset.provField = tag;
    for (const mode of ['auto', 'on', 'off']) {
      const option = el('option', '', t('provider.media.' + mode));
      option.value = mode;
      input.append(option);
    }
    input.onchange = () => {
      const id = mediaModel.value;
      if (!id) return;
      const list = p.models ||= [];
      const index = list.findIndex(m => (typeof m === 'string' ? m : m.id) === id);
      const row = typeof list[index] === 'object' ? { ...list[index] } : { id, label: id };
      const caps = (row.caps || []).filter(v => v !== tag && v !== 'no-' + tag);
      if (input.value !== 'auto') caps.push(input.value === 'on' ? tag : 'no-' + tag);
      if (caps.length) row.caps = caps; else delete row.caps;
      if (index >= 0) list[index] = row; else list.push(row);
    };
    label.append(input);
    mediaGrid.append(label);
    return { input, tag };
  });
  const syncMediaFields = () => {
    const tags = p.models?.find(m => m.id === mediaModel.value)?.caps || [];
    for (const { input, tag } of mediaFields) {
      input.disabled = !mediaModel.value;
      input.value = tags.includes('no-' + tag) ? 'off' : tags.includes(tag) ? 'on' : 'auto';
    }
  };
  const refreshMediaModels = (selected = mediaModel.value || p.model) => {
    mediaModel.replaceChildren();
    for (const { id } of providerModels(p)) {
      const option = el('option', '', id);
      option.value = id;
      mediaModel.append(option);
      if (id === selected) mediaModel.value = id;
    }
    syncMediaFields();
  };
  mediaModel.onchange = syncMediaFields;
  const mediaLabel = el('label', '', t('provider.media.model'));
  mediaLabel.append(mediaModel);
  mediaBox.append(mediaLabel, mediaGrid, el('p', 'field-help muted', t('provider.media.help')));
  refreshMediaModels();
  bindModelSelect(mi, { provider: () => p, value: p.model || '', emptyLabel: () => t('settings.models.firstInList'), onRefresh: () => {
    refreshMediaModels();
    modChip.textContent = tCount('provider.modelCount', providerModels(p).length);
    if (document.activeElement === modelListI) return;   // 光标在里面就不换字，对照用的清单也不换：不然没见过的新模型在离开时会被当成「被删掉的」
    modelListI.value = providerModels(p).map(m => m.id).join('\n');
    if (!listDirty) listBaseline = providerModels(p).map(m => m.id);
  } });
  mi.onchange = () => { p.model = mi.value; refreshMediaModels(p.model); visionLbl.say(); };
  mb.append(mi); grid.append(kb, mb);

  // A provider can be used even when its /models endpoint is unavailable or incomplete. Keep a manual list
  // of model IDs alongside the shared model selector. Custom IDs can be registered here.
  const modelListB = el('div', 'field-block'); modelListB.append(el('label', '', t('provider.manualModels')));
  const modelListI = el('textarea'); modelListI.rows = 3; modelListI.placeholder = t('provider.manualModelsPlaceholder'); modelListI.dataset.provField = 'manualModels';
  modelListI.value = providerModels(p).map(m => m.id).join('\n');
  // 走查 W1-1：逐字输入时 oninput 每一下都跑「补默认模型」与「算 removed → hiddenModels」，于是敲第一个字母就把 p.model 永久
  // 设成 'd'，每敲一下又把上一个半截名字当成「被移除」写进隐藏名单。现在 oninput 只重建 p.models 并刷新下拉（半截内容无副作用）；
  // 「补默认模型」与「已移除 → hiddenModels」搬到 change（失焦/提交）里，removed 对照的是【聚焦时】记下的清单，不是敲到一半的。
  let listBaseline = providerModels(p).map(m => m.id);
  let listDirty = false;
  const parseManualList = () => {
    const seen = new Set();
    const models = [];
    for (const line of modelListI.value.split('\n')) {
      const id = line.trim().slice(0, 120);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      models.push({ id, label: id });
    }
    return { seen, models };
  };
  modelListI.addEventListener('focus', () => { if (!listDirty) listBaseline = [...parseManualList().seen]; });   // 以框里写着的为准：切走窗口再回来也会再来一次 focus
  modelListI.oninput = () => {
    listDirty = true;
    const { seen, models } = parseManualList();
    p.models = keepModelCaps(models, p.models);   // 2026-09-20：改这份名字清单不该顺手把「可语音识别」的标记抹掉
    p.models = p.models.filter(m => seen.has(String((m && m.id) || '')));   // 但用户亲手删掉的那一行就是删了（keepModelCaps 会把带标记的补回来，这条路不要）
    refreshModelSelects();
    mi.value = p.model || '';
  };
  modelListI.onchange = () => {
    const { seen, models } = parseManualList();
    const removed = listBaseline.filter(id => !seen.has(id));
    p.hiddenModels = [...new Set([...(p.hiddenModels || []), ...removed])];
    // 手动清单里重新打出来的那一行 = 用户又想要它了 → 从「已移除」名单里放出来。线程头那枚「×」写的
    // 就是 providers[].hiddenModels，而菜单里没有反方向的「恢复」按钮 —— 这条是唯一的回头路。
    p.hiddenModels = p.hiddenModels.filter(v => !seen.has(String(v || '').trim()));
    if (!p.hiddenModels.length) delete p.hiddenModels;
    if (!p.model && models.length) p.model = models[0].id;
    refreshMediaModels();
    listDirty = false;
    refreshModelSelects();
    mi.value = p.model || '';
    listBaseline = providerModels(p).map(m => m.id);
  };
  modelListB.append(modelListI, el('p', 'field-help muted', t('provider.manualModelsHint')));

  // v1.0.2 (G5b): 上下文窗口手动覆盖(留空=自动检测)。其下小字显示当前生效值(仅当前激活 provider 有,取
  // /api/status.contextWindowResolved),source 人话映射。空串保存时删该字段(providerCard 写 p.contextWindow)。
  const cwB = el('div', 'field-block'); cwB.append(el('label', '', t('provider.contextWindow')));
  const cwi = el('input'); cwi.type = 'text'; cwi.value = (p.contextWindow === 0 || p.contextWindow) ? String(p.contextWindow) : '';
  cwi.placeholder = t('provider.autoDetect');
  cwi.dataset.provField = 'contextWindow';
  cwi.setAttribute('aria-label', t('provider.contextWindow'));
  cwi.oninput = () => {
    const n = parseContextWindow(cwi.value);
    cwi.setAttribute('aria-invalid', String(!Number.isFinite(n)));
    if (n === 0) delete p.contextWindow;
    else if (Number.isFinite(n)) p.contextWindow = n;
  };
  cwB.append(cwi);
  cwB.append(contextResolvedHint(p));
  // 本机 / 局域网端点(Ollama、LM Studio、llama.cpp、vLLM…):真实窗口是服务端运行时的设置,超窗时服务端多半静默截断、
  // 不回报错。提示用户把服务端的上下文长度调够,或在上面手填窗口(工作台据此提前压缩)。随 Base URL 编辑即时显隐。
  localCtxHint = el('p', 'field-help muted prov-ctx-local-hint', t('provider.contextLocalHint'));
  cwB.append(localCtxHint);
  syncLocalContextHint();

  const visualBudget = el('div', 'field-block');
  const visualBudgetInput = el('input');
  visualBudgetInput.type = 'number';
  visualBudgetInput.dataset.provField = 'visionHistoryBudgetMiB';
  visualBudgetInput.min = '8';
  visualBudgetInput.max = '96';
  visualBudgetInput.step = '1';
  visualBudgetInput.placeholder = t('provider.autoDetect');
  visualBudgetInput.value = p.visionHistoryBudgetMiB ?? '';
  visualBudgetInput.setAttribute('aria-label', t('provider.visionHistoryBudget'));
  visualBudgetInput.oninput = () => {
    if (visualBudgetInput.value === '') delete p.visionHistoryBudgetMiB;
    else p.visionHistoryBudgetMiB = Math.max(8, Math.min(96, Math.round(visualBudgetInput.valueAsNumber)));
  };
  visualBudgetInput.onchange = () => { visualBudgetInput.value = p.visionHistoryBudgetMiB ?? ''; };
  visualBudget.append(el('label', '', t('provider.visionHistoryBudget')), visualBudgetInput,
    el('p', 'field-help muted', t('provider.visionHistoryBudget.help')));

  // Provider 默认价 + 精确模型覆盖。缓存命中价留空时后端按普通输入价保守估算。
  const priceB = el('div', 'field-block prov-pricing');
  priceB.append(el('label', '', t('provider.pricing.title')));
  const pr = p.pricing || {};
  const pgrid = el('div', 'prov-pricing-grid');
  const inCell = el('label', 'prov-pricing-cell'); inCell.append(el('span', 'prov-pricing-cap', t('provider.pricing.inputPerM')));
  const inI = el('input'); inI.type = 'number'; inI.min = '0'; inI.step = '0.01'; inI.placeholder = t('provider.pricing.inputPlaceholder'); inI.value = (pr.inputPerM === 0 || pr.inputPerM) ? String(pr.inputPerM) : ''; inCell.append(inI);
  const cachedCell = el('label', 'prov-pricing-cell'); cachedCell.append(el('span', 'prov-pricing-cap', t('provider.pricing.cachedInputPerM')));
  const cachedI = el('input'); cachedI.type = 'number'; cachedI.min = '0'; cachedI.step = '0.01'; cachedI.placeholder = t('provider.pricing.cachedPlaceholder'); cachedI.value = (pr.cachedInputPerM === 0 || pr.cachedInputPerM) ? String(pr.cachedInputPerM) : ''; cachedCell.append(cachedI);
  const outCell = el('label', 'prov-pricing-cell'); outCell.append(el('span', 'prov-pricing-cap', t('provider.pricing.outputPerM')));
  const outI = el('input'); outI.type = 'number'; outI.min = '0'; outI.step = '0.01'; outI.placeholder = t('provider.pricing.outputPlaceholder'); outI.value = (pr.outputPerM === 0 || pr.outputPerM) ? String(pr.outputPerM) : ''; outCell.append(outI);
  const curCell = el('label', 'prov-pricing-cell'); curCell.append(el('span', 'prov-pricing-cap', t('provider.pricing.currency')));
  const curSel = el('select'); for (const code of PRICING_CURRENCIES) { const o = el('option'); o.value = code; o.textContent = t('settings.currency.' + code); curSel.appendChild(o); } curSel.value = pr.currency || 'CNY'; curCell.append(curSel);
  pgrid.append(inCell, cachedCell, outCell, curCell); priceB.append(pgrid);
  priceB.append(el('p', 'field-help muted', t('provider.pricing.help')));

  const modelPricing = el('details', 'prov-model-pricing');
  const modelSummary = el('summary', '', '');
  const modelSummaryLabel = el('span', '', t('provider.pricing.modelOverrides'));
  const modelSummaryCount = el('span', 'prov-model-pricing-count', '0');
  modelSummary.append(modelSummaryLabel, modelSummaryCount);
  const modelHelp = el('p', 'field-help muted', t('provider.pricing.modelHelp'));
  const modelRows = el('div', 'prov-model-pricing-rows');
  const addModelPrice = el('button', 'file-label prov-model-pricing-add', t('provider.pricing.addModel')); addModelPrice.type = 'button';
  modelPricing.append(modelSummary, modelHelp, modelRows, addModelPrice);
  priceB.append(modelPricing);

  const initialModelPrices = Array.isArray(pr.models) ? pr.models.map(row => ({ ...row })) : [];
  const pendingModelPrices = (incompleteModelPrices.get(p.id) || []).map(row => ({ ...row }));
  const rateValue = input => {
    const value = input.value.trim();
    const number = Number(value);
    return value !== '' && Number.isFinite(number) ? Math.max(0, number) : null;
  };
  const syncPricing = () => {
    const inputPrice = rateValue(inI), cachedPrice = rateValue(cachedI), outputPrice = rateValue(outI);
    const models = [], incomplete = [];
    for (const row of modelRows.querySelectorAll('.prov-model-price-row')) {
      const model = String(row.querySelector('[data-model-price-model]')?.value || '').trim();
      const inputPerM = rateValue(row.querySelector('[data-model-price-input]'));
      const cachedInputPerM = rateValue(row.querySelector('[data-model-price-cached]'));
      const outputPerM = rateValue(row.querySelector('[data-model-price-output]'));
      if (!model || (inputPerM == null && cachedInputPerM == null && outputPerM == null)) { incomplete.push(rawModelPriceRow(row)); continue; }
      models.push({ model, ...(inputPerM == null ? {} : { inputPerM }), ...(cachedInputPerM == null ? {} : { cachedInputPerM }), ...(outputPerM == null ? {} : { outputPerM }) });
    }
    saveIncompleteModelPrices(p.id, incomplete);
    modelSummaryCount.textContent = String(models.length);
    if (inputPrice == null && cachedPrice == null && outputPrice == null && !models.length) { delete p.pricing; return; }
    p.pricing = {
      ...(inputPrice == null ? {} : { inputPerM: inputPrice }),
      ...(cachedPrice == null ? {} : { cachedInputPerM: cachedPrice }),
      ...(outputPrice == null ? {} : { outputPerM: outputPrice }),
      currency: curSel.value || 'CNY',
      ...(models.length ? { models } : {}),
    };
  };
  const appendModelPriceRow = (value = {}) => {
    const row = el('div', 'prov-model-price-row');
    const modelInput = el('select'); modelInput.dataset.modelPriceModel = 'true';
    bindModelSelect(modelInput, { provider: () => p, value: value.model || '', emptyLabel: () => t('provider.pricing.modelPlaceholder') });
    const rowInput = el('input'); rowInput.type = 'number'; rowInput.min = '0'; rowInput.step = '0.01'; rowInput.placeholder = t('provider.pricing.inputShort'); rowInput.value = value.inputPerM === 0 || value.inputPerM ? String(value.inputPerM) : ''; rowInput.dataset.modelPriceInput = 'true';
    const rowCached = el('input'); rowCached.type = 'number'; rowCached.min = '0'; rowCached.step = '0.01'; rowCached.placeholder = t('provider.pricing.cachedShort'); rowCached.value = value.cachedInputPerM === 0 || value.cachedInputPerM ? String(value.cachedInputPerM) : ''; rowCached.dataset.modelPriceCached = 'true';
    const rowOutput = el('input'); rowOutput.type = 'number'; rowOutput.min = '0'; rowOutput.step = '0.01'; rowOutput.placeholder = t('provider.pricing.outputShort'); rowOutput.value = value.outputPerM === 0 || value.outputPerM ? String(value.outputPerM) : ''; rowOutput.dataset.modelPriceOutput = 'true';
    const remove = el('button', 'prov-model-price-remove', '×'); remove.type = 'button'; remove.title = t('provider.pricing.removeModel'); remove.setAttribute('aria-label', remove.title);
    for (const input of [modelInput, rowInput, rowCached, rowOutput]) input.oninput = syncPricing;
    remove.onclick = () => { row.remove(); syncPricing(); markProvidersDirty(); };   // 点一下不派发 input/change，保存条要自己点亮
    row.append(modelInput, rowInput, rowCached, rowOutput, remove); modelRows.appendChild(row);
  };
  for (const row of [...initialModelPrices, ...pendingModelPrices]) appendModelPriceRow(row);
  if (pendingModelPrices.length) modelPricing.open = true;
  addModelPrice.onclick = () => { appendModelPriceRow({ model: p.model || '' }); modelPricing.open = true; modelRows.lastElementChild?.querySelector('input')?.focus(); syncPricing(); };
  inI.oninput = syncPricing; cachedI.oninput = syncPricing; outI.oninput = syncPricing; curSel.onchange = syncPricing;
  modelSummaryCount.textContent = String(initialModelPrices.length);

  const adv = el('details', 'prov-adv'); adv.append(el('summary', '', t('provider.advanced')));
  const sb = el('div', 'field-block'); sb.append(el('label', '', t('provider.systemPrompt')));
  const st = el('textarea'); st.rows = 2; st.value = p.systemPrompt || ''; st.oninput = () => { p.systemPrompt = st.value; }; sb.append(st);
  const tb = el('div', 'field-block'); tb.append(el('label', '', t('provider.temperature')));
  const ti = el('input'); ti.type = 'text'; ti.value = (p.temperature === 0 || p.temperature) ? String(p.temperature) : ''; ti.placeholder = t('provider.temperaturePlaceholder');
  ti.oninput = () => { const v = ti.value.trim(); p.temperature = v === '' ? '' : (Number.isFinite(Number(v)) ? Number(v) : ''); }; tb.append(ti);
  adv.append(sb, tb);

  const status = el('div', 'prov-status muted'); status.id = `provStatus_${idx}`;
  // 第三波 M6：测试结果紧跟卡头（「测试连接」钮就在卡头）。原先在卡片最底，卡高 ~900px 时结果在视口外，像「点了没反应」。
  card.append(head, status, b2, anthropicBox, grid, conn.rows, modelListB, cap, cwB, visualBudget, priceB, adv);
  return card;
}
// v1.0.2 (G5b): 「当前生效」小字。仅当此 provider 是当前激活引擎时,从 /api/status.contextWindowResolved 取
// 生效值 + 来源。source 人话:manual=手动 / probe=接口探测 / table=内置表 / fallback=保守默认。非激活 provider
// 或无数据时给一句静态说明(手动填的值下一次该引擎生效时才会体现在这里)。返回一个 .prov-ctx-hint 元素。
const CTX_SOURCE_KEY = { manual: 'provider.contextSource.manual', probe: 'provider.contextSource.probe', table: 'provider.contextSource.table', fallback: 'provider.contextSource.fallback' };
function contextResolvedHint(p) {
  const hint = el('div', 'prov-ctx-hint muted');
  const r = state.status && state.status.contextWindowResolved;
  if (r && r.provider && p && r.provider === p.id && Number(r.value) > 0) {
    const src = t(CTX_SOURCE_KEY[r.source] || 'provider.contextSource.unknown');
    hint.textContent = t('provider.contextResolved', { value: Number(r.value).toLocaleString(getLocale()), source: src });
  } else {
    hint.textContent = t('provider.contextAutoHint');
  }
  return hint;
}
// 118e: 测试连接失败态的渲染。两件事:
//  ① 原写法 `${r.error}` 直接插值 -- 服务端的 {ok:false,error:'<人话>'} 被 00-boot 的 normalizeApiErrorPayload
//     统一改写成 {code:'api.request_failed',message:'<人话>'} 之后,这里恒印 [object Object](与 118d 在
//     MCP 导入路径上修掉的是同一条信封坑)。先按 message/字符串两种形状取词。
//  ② 本机预设(Ollama / LM Studio)连不上时,「连不上端点(fetch failed)」对小白毫无意义:真实含义只有一个 --
//     本机没在跑那个服务。换成人话,并在旁边给一个【应用内】手册按钮(不给命令行、不给下载链接)。
function paintProviderTestFailure(status, provider, payload) {
  status.classList.remove('good');
  status.classList.add('bad');
  const downKey = localEndpointDownKey(String((provider && provider.id) || '').replace(/-\d+$/, ''), provider && provider.baseUrl);
  const local = downKey && payload && payload.errorClass === 'network_down';
  const sentence = local ? t(downKey) : providerTestErrorText(payload), line = el('span', '', '✗ ' + sentence);
  if (!downKey) { status.replaceChildren(line, ...nextSteps(provider, payload, sentence)); return; }
  const readBtn = el('button', 'btn-sm prov-local-manual', t('onboarding.wizard.provider.localDown.readManual'));
  readBtn.type = 'button';
  readBtn.onclick = () => { openSharedHelpDoc({ docId: ONBOARDING_MANUAL_DOC_ID, anchor: t(LOCAL_MODELS_ANCHOR_KEY) }); };
  status.replaceChildren(line, readBtn);
}
// 失败那句话旁边能直接做的事：照写地址、给密钥换个地方再试、把经过抄给公司的 IT（provider-connection.js）。
const connections = new WeakMap();   // 草稿里的一家服务 → 它卡片上「怎么连」那几行
function nextSteps(p, payload, sentence) {
  const card = [...($('providersList')?.children || [])].find(node => node.dataset?.providerId === p.id);
  if (!card || !payload) return [];
  return [...networkSettingButtons(payload, switchSettingsTab), ...failureActions({ payload, sentence, p, again: () => testProvider(p.id), tryPlaces: () => testProvider(p.id, null, true),
    useExact: () => { p.connection = { ...(p.connection || {}), exact: true }; connections.get(p)?.redraw(); markProvidersDirty(); } })];
}
// [换一种试试] 答上来了：这种放法进卡片；用的是已存的密钥时服务端当场就记住了，这里只把最新设置取回来。
async function placeFound(p, found) {
  setKeyPlace(p, found.auth, found.authHeader || ''); connections.get(p)?.redraw();
  if (found.remembered) await refreshStatus(); else markProvidersDirty();
  return t(found.remembered ? 'provider.fix.placeKept' : 'provider.fix.placeFound', { place: placeText(p) });
}
async function testProvider(id, btn, otherPlaces = false) {
  const p = state.providersDraft.find(row => row.id === id); if (!p) return;
  // 等回包的这段时间卡片可能重画、可能删掉一张：结果写到这家服务商【现在】的那张卡上。
  const statusNow = () => $(`provStatus_${(state.providersDraft || []).findIndex(row => row.id === p.id)}`);
  // 走查 W1-8：空地址不发请求（服务端会回一句生硬的英文 no base URL）—— 当场用本地化人话说清。
  if (!String(p.baseUrl || '').trim()) {
    const status = statusNow();
    if (status) { status.textContent = '✗ ' + t('onboarding.wizard.validate.urlEmpty'); status.classList.remove('good'); status.classList.add('bad'); }
    return;
  }
  const snapshot = { baseUrl: p.baseUrl, apiKey: p.apiKey }, running = statusNow();
  if (!btn && running) { running.textContent = t('provider.testing'); running.classList.remove('good', 'bad'); }
  const requested = normalizeProviderDraftEndpoint({ ...p });   // 粘进来的完整端点照样能测(与保存口径一致)
  if (btn) { btn.disabled = true; btn.textContent = t('provider.testing'); }
  try {
    const r = await api('/api/provider/test', { method: 'POST', body: JSON.stringify({ provider: requested, ...(otherPlaces ? { otherPlaces: true } : {}) }) });
    if (p.baseUrl !== snapshot.baseUrl || p.apiKey !== snapshot.apiKey) return;
    // 模型名不对时服务也给了名单：一样并进「模型」那个下拉，当场就能换一个。
    if (Array.isArray(r?.models) && r.models.length) whenManualListIsLeft(statusNow()?.closest('.prov-card'), () => {
      publishProviderModels(p, r.models, [...(state.config.providers || []), ...(state.providersDraft || [])]);
      onEngineConfigChanged();
    });
    if (r && r.ok) {
      // 不整张重画：publishProviderModels 已经把这张卡的清单、下拉与计数刷新；重画会打断别的卡里正在填的密钥，也擦掉别的卡的测试结果。
      const fresh = statusNow();
      const okText = otherPlaces ? await placeFound(p, r) : r.modelsUnavailable ? t('provider.testSuccessNoList', { model: String(r.model || '') })
        : tCount('provider.testSuccess', r.models ? r.models.length : 0) + (r.modelSlow ? ' ' + t('provider.testSuccessSlow', { model: String(r.model || '') }) : '');
      if (fresh) { fresh.textContent = okText; fresh.classList.remove('bad'); fresh.classList.add('good'); }
    } else { const status = statusNow(); if (status) paintProviderTestFailure(status, p, r); }
  } catch (e) { const status = statusNow(); if (status) { status.textContent = `✗ ${apiErrText(e)}`; status.classList.add('bad'); } }
  finally { if (btn) { btn.disabled = false; btn.textContent = t('provider.testConnection'); } }
}

// 118d: MCP 导入路径的错误取词。服务端写给用户看的人话(「该文件夹缺少有效的 ruyi-mcp.json 清单」)
// 经 00-boot 的 normalizeApiErrorPayload 会变成 {code:'api.request_failed', message:'<原句>'} :
// 直接插值印 [object Object],交给注入的 apiErrText 又会把这个兜底 code 翻成泛泛的「请求失败。」,
// 把原句丢掉。所以:兜底 code 优先用 message(那才是写给用户的那句),真 code 才交给 apiErrText 本地化。
function mcpErrText(error) {
  if (error && typeof error === 'object' && error.code === 'api.request_failed' && error.message) return apiErrText(error);   // 那句话本身；页面不是中文时由那边说明
  return apiErrText(error);
}
// v1.0.2 (G5c): 从文件夹导入外部 MCP。POST /api/pick-folder(原生选择器)→ 取 path → POST /api/mcp/import-folder。
// 成功 toast「已添加/已更新 <label|id>」+ 刷新状态(refreshStatus 会重拉 config → fillSettings)。失败且响应
// 带 template 时弹说明 modal(可复制的模板 JSON,textContent 渲染)。
async function importMcpFromFolder(btn) {
  if (btn) { btn.disabled = true; }
  let pf;
  try { pf = await api('/api/pick-folder', { method: 'POST', body: '{}' }); }
  catch (e) { toast(t("toast.error", { p1: apiErrText(e) }), 'err'); if (btn) btn.disabled = false; return; }
  if (!pf || !pf.ok) { toast(t('toast.pickerOpenFail', { err: apiErrText(pf && pf.error) || t('common.unknownError') }), 'err'); if (btn) btn.disabled = false; return; }
  if (pf.cancelled || !pf.path) { if (btn) btn.disabled = false; return; } // user backed out
  try {
    const r = await importMcpFolder(pf.path); if (!r) return;
    if (r.ok) {
      const srv = r.server || {};
      const name = srv.label || srv.id || t('mcp.external');
      toast((r.updated ? t('mcp.updated') : t('mcp.added')) + name, 'ok'); tellMcpRest(r, srv.id);
      await refreshStatus(); // re-pull config → fillSettings re-seeds the integrations view
    } else {
      // 缺少/无效清单 → 弹模板说明 modal(若响应带 template);否则纯 toast。
      // 118d: r.error 已被服务端的 normalizeApiErrorPayload 改写成结构化信封,直接插值会印 [object Object]。
      if (r && r.template) showMcpTemplateModal(r.error ? mcpErrText(r.error) : t('mcp.missingManifest'), r.template, pf.path);
      else toast(t('toast.importFail', { err: r && r.error ? mcpErrText(r.error) : t('common.unknownError') }), 'err');
    }
  } catch (e) {
    toast(t('toast.importFail', { err: apiErrText(e) }), 'err');
  } finally { if (btn) btn.disabled = false; }
}
// v1.0.2 (G5c) / 118g: 缺清单说明 modal。
//
// 118g 治理:原来这里只印一段 ruyi-mcp.json 模板 + 一个「复制」按钮 -- 用户拿到一段文本,还得自己去
// 那个文件夹里新建文件、粘进去、再回来重导一次。这是 §2 UX 红线里典型的「复制走、去别处粘」交接。
// 改成【一键应用到配置】:直接在这张卡里确认几项,走 /api/mcp/import-config/apply(与配置导入器同一条
// 写入路径)把连接器登记进配置;写入前原位说明「将新增 / 将覆盖哪个连接器」,成功 toast + 刷新列表,
// 失败给人话。「复制 JSON(排错用)」保留为次要动作 -- 复制内容供排错是正常功能,复制完让用户自己去
// 别处粘才是反模式。DOM 仍全部 textContent 构建,绝不 innerHTML 拼接。
function showMcpTemplateModal(reason, template, folder) {
  const tpl = (template && typeof template === 'object') ? template : {};
  const body = el('div', 'mcp-tpl-body');
  body.append(el('p', 'mcp-tpl-reason', reason));
  body.append(el('p', 'muted', t('mcp.createManifestHint')));

  const field = (labelKey, value, cls) => {
    const wrap = el('div', 'field-block mcp-tpl-field');
    wrap.append(el('label', '', t(labelKey)));
    const input = el('input', cls || '');
    input.type = 'text';
    input.value = String(value == null ? '' : value);
    wrap.append(input);
    body.append(wrap);
    return input;
  };
  const idInput = field('mcp.apply.id', tpl.id || '');
  const labelInput = field('mcp.apply.label', tpl.label || '');
  const commandInput = field('mcp.apply.command', tpl.command || '');
  const argsInput = field('mcp.apply.args', Array.isArray(tpl.args) ? tpl.args.join(' ') : '');
  const cwd = String(folder || tpl.cwd || '');
  const cwdRow = el('p', 'muted mcp-tpl-cwd', t('mcp.apply.cwd') + ' ' + cwd);
  body.append(cwdRow);

  // 写入前的变更摘要:这一次到底是新增还是覆盖,哪个连接器。跟着 id 输入实时更新。
  const summary = el('p', 'mcp-tpl-summary', '');
  const existingIds = () => (Array.isArray(state.config && state.config.externalMcpServers) ? state.config.externalMcpServers : [])
    .map(s => String((s && s.id) || ''));
  const syncSummary = () => {
    const id = idInput.value.trim();
    summary.textContent = !id ? t('mcp.apply.needFields')
      : existingIds().includes(id) ? t('mcp.apply.willOverwrite', { id })
        : t('mcp.apply.willAdd', { id });
  };
  idInput.oninput = syncSummary;
  syncSummary();
  body.append(summary);

  let tplText = '';
  try { tplText = JSON.stringify(template, null, 2); } catch { tplText = String(template); }
  const preWrap = el('div', 'mcp-tpl-pre-wrap');
  const pre = el('pre', 'mcp-tpl-pre');
  pre.textContent = tplText; // XSS: textContent, never innerHTML
  preWrap.append(pre);
  body.append(preWrap);

  const foot = el('div', 'confirm-foot');
  // 不复用 .mcp-tpl-copy: 那条既有规则是 position:absolute(原来贴在 <pre> 右上角),放进页脚会飘到弹层右上。
  const copyBtn = el('button', 'btn btn-sm', t('mcp.apply.copyJson'));
  copyBtn.type = 'button';
  copyBtn.onclick = async () => {
    try { await navigator.clipboard.writeText(tplText); copyBtn.textContent = t('common.copied'); setTimeout(() => { copyBtn.textContent = t('mcp.apply.copyJson'); }, 1500); }
    catch { toast(t("toast.copyFail"), 'err'); }
  };
  const applyBtn = el('button', 'primary mcp-tpl-apply', t('mcp.apply.apply'));
  applyBtn.type = 'button';
  const ok = el('button', 'btn btn-sm', t('common.gotIt'));
  ok.type = 'button';
  foot.append(copyBtn, applyBtn, ok);

  const m = buildModal(t('mcp.missingManifestTitle'), body, foot);
  ok.onclick = () => m.close();
  applyBtn.onclick = async () => {
    const id = idInput.value.trim();
    const command = commandInput.value.trim();
    if (!id || !command) { summary.textContent = t('mcp.apply.needFields'); toast(t('mcp.apply.needFields'), 'err'); return; }
    const server = {
      id, label: labelInput.value.trim() || id, command,
      args: argsInput.value.trim() ? argsInput.value.trim().split(/\s+/) : [],
      env: {}, cwd,
    };
    applyBtn.disabled = true;
    try {
      const r = await importMcpServer(server); if (!r) return;   // 不换：卡片留着，可以改个标识再来
      if (r.ok) {
        toast(t('mcp.apply.done', { id }), 'ok'); tellMcpRest({ claudeKeeps: r.claudeKeeps?.[id] }, id);
        m.close();
        await refreshStatus(); // 重拉 config -> fillSettings 重新渲染集成 / MCP 列表
        try { await refreshMcpOps(false); } catch { /* 128f-⑫（审计 D）：「MCP 运维」那张表读的是自己那份缓存，不跟 config 走 */ }
      } else {
        // skipped[0].reason 才是「为什么没写进去」的那句(例如「外部 MCP 数量已达上限(10)」);
        // r.error 在这条路径上只是笼统的「没有可导入的条目」,优先级更低。
        const skipped = r && Array.isArray(r.skipped) && r.skipped[0], skipReason = skipped && apiErrText({ code: skipped.code, message: skipped.reason });
        const why = skipReason || (r && r.error ? mcpErrText(r.error) : t('common.unknownError'));
        toast(t('mcp.apply.failed', { reason: why }), 'err');
      }
    } catch (e) {
      toast(t('mcp.apply.failed', { reason: apiErrText(e) }), 'err');
    } finally { applyBtn.disabled = false; }
  };
}

/* ---------------- doctor ---------------- */
// 118b: 体检页说人话。每行 = 状态灯 + 名称 + 一句话现状(+「怎么办」真动作 + 折叠的「技术详情」)。
// 原始 id 与英文 detail 只活在折叠区里(方便把问题原样转给支持人员),正文里一个英文标识都不出现。
function renderDoctor() {
  const panel = $('doctorPanel'); if (!panel) return;
  panel.replaceChildren();
  const s = state.status || {};
  const items = (s.health || []).filter(h => h && !HEALTH_ALIAS_IDS.includes(h.id));
  const summary = healthSummaryText(items, t);
  if (summary) {
    const line = el('div', `health-summary-line tone-${summary.tone}`);
    line.append(el('span', 'health-summary-dot', '●'), el('span', 'health-summary-text', summary.text));
    panel.appendChild(line);
  }
  panel.appendChild(healthRow(true, t('common.version'), `v${s.version} · ${t('common.launchMode')}=${s.launchMode} · overlay=${s.overlayId}`));
  for (const h of items) panel.appendChild(healthItemRow(h));
  renderHealthEntryBadge();
}
// 单个体检项。severity 决定灯色与状态药丸;next 有内容时才给「怎么办」按钮 -- 一个点了没反应的按钮
// 比没有按钮更伤信任。
function healthItemRow(item) {
  const info = describeHealthItem(item, t);
  const row = el('div', `health-row sev-${info.severity} ${info.severity === 'ok' ? 'ok' : 'bad'}`);
  row.append(el('span', 'h-dot', '●'));
  const body = el('div', 'h-body');
  const head = el('div', 'h-head');
  head.append(el('div', 'h-id', info.label), el('span', `h-pill sev-${info.severity}`, t(`health.status.${info.severity}`)));
  body.appendChild(head);
  body.appendChild(el('div', 'h-detail', info.hint));
  const action = HEALTH_ACTIONS[item.id];
  if (info.severity !== 'ok' && info.next) {
    const next = el('div', 'h-next');
    next.appendChild(el('span', 'h-next-text', info.next));
    if (action) {
      const btn = el('button', 'mini h-howto', t('health.action.howto'));
      btn.type = 'button';
      btn.onclick = () => runHealthAction(action);
      next.appendChild(btn);
    }
    body.appendChild(next);
  }
  const tech = document.createElement('details');
  tech.className = 'h-tech';
  const summary = document.createElement('summary');
  summary.className = 'h-tech-summary';
  summary.textContent = t('health.tech.toggle');
  tech.append(summary, el('div', 'h-tech-body', `${item.id} · ${item.detail || ''}`));
  body.appendChild(tech);
  row.appendChild(body);
  return row;
}
// 「怎么办」= 真动作,不是文案。两种落点:
//   settings 切设置页签(force=true:体检页的「怎么办」是明确的排障逃生门,简易模式的页签收敛不该把
//            用户弹回「基础」)。体检行只在设置弹层里出现,所以不需要再开一次弹层。
//   manual   打开应用内手册阅读器并滚到对应小节(经典壳登记的同一个实例)。锚点走文案键,中英各自
//            对应本语言的小节标题;标题对不上时阅读器就停在开头,仍然停留在如意内部。
function runHealthAction(action) {
  if (!action) return;
  if (action.kind === 'settings') { switchSettingsTab(action.tab, true); return; }
  if (action.kind === 'manual') {
    const anchor = action.anchorKey ? String(t(action.anchorKey) || '') : '';
    const opened = openSharedHelpDoc({ docId: action.docId, anchor: /^\[.*\]$/.test(anchor) ? '' : anchor });
    if (!opened) toast(t('help.doc.unknown'), 'err');
  }
}
// 118b: 侧栏「设置」按钮上的摘要红点 -- 用户还没进设置就能看见有几项要处理。没有待办时移除,
// 一个恒亮徽标会很快变成噪音。按钮里的文字节点自己带 data-i18n,徽标是它的兄弟节点,切语言不会被抹掉。
function renderHealthEntryBadge() {
  const host = $('openSettingsBtn'); if (!host) return;
  const items = ((state.status && state.status.health) || []).filter(h => h && !HEALTH_ALIAS_IDS.includes(h.id));
  const summary = healthSummaryText(items, t);
  let dot = host.querySelector('.health-entry-dot');
  if (!summary) { if (dot) dot.remove(); return; }
  if (!dot) { dot = el('span', 'health-entry-dot'); host.appendChild(dot); }
  dot.className = `health-entry-dot tone-${summary.tone}`;
  dot.textContent = String(summary.count);
  dot.title = summary.text;
}
function healthRow(ok, id, detail) {
  const row = el('div', `health-row ${ok ? 'ok' : 'bad'}`);
  row.append(el('span', 'h-dot', ok ? '●' : '●'));
  const body = el('div', 'h-body'); body.append(el('div', 'h-id', id), el('div', 'h-detail', detail || ''));
  row.appendChild(body);
  return row;
}

/* ---------------- v4: export/import, templates, MCP inspector ---------------- */
function exportSession(fmt, plaintext = false) {
  const sessionId = visibleThreadId();   // 155 F20：导出屏幕上那条；管家视角里没开线程就说一句，不去导出看不见的那条
  if (!sessionId) { toast(t(state.currentSession?.id ? 'toast.noVisibleThread' : 'toast.openSessionFirst'), 'err'); return; }
  return downloadPrivacyExport({ kind: 'session', sessionId, format: fmt, plaintext, locale: getLocale() });   // 读本里工作台自己写的句子按页面语言
}
function importSession() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
  inp.onchange = async () => {
    const file = inp.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const messages = Array.isArray(data.messages) ? data.messages : [];
      // 安全走查 S10:文件里的 cwd 不可信(别人分享来的会话文件写个 '/' 就把文件工具的写根放大到整盘),一律丢弃,
      // 导入的会话落在【当前默认工作区】里 —— 与「新会话」同一个来源(session-experience.js newSession)。messages 在服务端打 meta.imported 标记。
      const res = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ title: (data.title || file.name) + t('session.imported'), cwd: (state.config && state.config.defaultWorkspace) || '', messages }) });
      await refreshSessions(); await openSession(res.session.id); toast(t("toast.sessionImported"), 'ok');
    } catch (e) { toast(t('toast.importFail', { err: apiErrText(e) }), 'err'); }
  };
  inp.click();
}
function getTemplates() { try { return JSON.parse(localStorage.getItem('wcw.templates') || '[]'); } catch { return []; } }
function saveTemplates(t) { try { localStorage.setItem('wcw.templates', JSON.stringify(t)); } catch { /* ignore */ } }
function addTemplateFromPrompt() {
  const text = $('promptInput').value.trim(); if (!text) { toast(t("toast.inputEmpty"), 'err'); return; }
  const name = prompt(t('mcp.templateName'), text.slice(0, 24)); if (!name) return;
  const list = getTemplates(); list.push({ name, text }); saveTemplates(list); toast(t("toast.templateSaved"), 'ok');
}
function insertTemplate(text) { const ta = $('promptInput'); ta.value = text; autoGrow(ta); ta.focus(); }

  // 走查 W1-2：设置目录的 ~20 段只在首次挂载时按当时的语言画（开机先按 navigator.language、读到 config.locale 才 setLocale），
  // 之后切语言它们不跟。i18n.js setLocale 末尾派 i18n:change → 已挂载过就重画一遍（mountSettingsCatalog 按 dataset.lang 判，
  // 语言没变的段原样跳过）；还没挂的（设置从没打开过）不管，首次 fillSettings 自然按当时的语言画。
  try {
    globalThis.addEventListener('ruyi:settings-refresh', () => {
      void refreshStatus().catch(() => toast(t('settingsReceipt.refreshFailed'), 'err'));
    });
    globalThis.addEventListener('i18n:change', event => {
      // config.written can arrive before the save reply or come from another window.
      if (typeof document !== 'undefined' && document.querySelector('.setcat-section') && state.config) { refreshSettingsCatalog(); if (event.detail?.claudeCodeChanged) fillMainEngineSelects(); }
    });
  } catch { /* 无 window（单测）时不挂 */ }

/* ---------------- skill library panel (v1 技能体系) ---------------- */
// 「技能库」三分组:技能支持本会话启用 + 全局常驻;命令点选后插入命令正文作为可编辑任务模板(只有 ~/.claude/commands
// 的用户命令在 Claude Code 下插 /name,见 skills-memory commandInsertionText);一键任务走 Playbook 表单。
  return Object.freeze({
    activeProviderObj,
    addProviderFromPreset,
    addTemplateFromPrompt,   // 命令面板「把当前输入存为模板」(navigation-controls 经组合根取它;修前漏导出,一按就 ReferenceError)
    applyClaudeEndpointPreset,
    currentAgentCliType,   // 技能库点选用户命令时按 CLI 能力(agent-cli-registry claudeUserCommands)决定插 /name 还是插模板
    currentEngineMeta,
    currentModelId,
    engineLabel,
    engineVisual,
    exportSession,
    fillSettings,
    getTemplates,
    importMcpFromFolder,
    importSession,
    insertTemplate,
    isProviderMode,
    openPermPopover,
    refreshModels,
    refreshStatus,
    renderProviders,
    focusProviderKey,
    renderStatusLine, renderStartNotice,
    saveConfigPartial, settingsRead,
    saveSettings,
    saveTemplates,   // 设置页「技能与模板」改名/删除模板写回 wcw.templates 走这一个口
    updateEngineDependentUI,
    updateSearchBackendVisibility,
    focusAsrSettings,   // 128f-⑭：输入框里那枚待开启的麦克风被点时，组合根把人带到语音识别那一栏
  });
}
