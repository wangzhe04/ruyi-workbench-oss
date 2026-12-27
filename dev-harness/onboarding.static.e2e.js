#!/usr/bin/env node
'use strict';
// 静态锁 + DOM 桩行为件(第118波 118a):壳无关欢迎向导。
//
// 断言七个方向:
//   ① 模块导出面:纯函数 shouldShowOnboarding / onboardingStepsFor / validateApiKeyShape /
//      validateBaseUrlShape + 版本常量 + 工厂 createOnboardingWizardDomain(117 管家可直接复用纯函数)。
//   ② 步骤定义:恒为 6 步、次序固定,done 位只由 config 派生(不读 UI 运行态)。
//   ③ 前置校验:key 形状(空/空白/遮盖/过短/过长/前缀提示)与 URL 形状(空/空格/协议)。
//   ④ DOM 桩行为(不需要浏览器/服务):模态骨架(role=dialog + aria-modal + aria-live 状态行)、
//      六步导航、Esc/取消 -> onboarding{skipped:true}、走到完成页 -> {completedAt,version:1}、
//      预设保存复用注入的 providerDraftFromPreset 并 POST providers + activeProvider、保存后密钥不留存。
//   ⑤ 零 innerHTML:模块源码不含 innerHTML/insertAdjacentHTML/document.write,DOM 走 el()+replaceChildren。
//   ⑥ 两壳与设置页共用同一个模块(经典壳持有实例并导出入口;预览壳与设置运维域由组合根注入同一入口)。
//   ⑦ i18n 四文件齐 + CSS 层已在 index.html/styles.css/read-frontend-css/build-overlay 注册且尊重 reduced-motion。
//
// 判定行:`ONBOARDING STATIC E2E: ALL PASS`。
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC = path.join(ROOT, 'ruyi-workbench', 'app', 'public');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

const modulePath = path.join(PUBLIC, 'js', 'onboarding-wizard.js');
const moduleSrc = fs.readFileSync(modulePath, 'utf8');
// 118a-fix: 应用内手册阅读器(完成页「打开手册」的落点)。
const helpViewerPath = path.join(PUBLIC, 'js', 'help-viewer.js');
const helpViewerSrc = fs.readFileSync(helpViewerPath, 'utf8');
const sessionSrc = fs.readFileSync(path.join(PUBLIC, 'js', 'session-experience.js'), 'utf8');
const settingsOpsSrc = fs.readFileSync(path.join(PUBLIC, 'js', 'settings-operations.js'), 'utf8');
const providerSrc = fs.readFileSync(path.join(PUBLIC, 'js', 'provider-settings.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(PUBLIC, 'app.js'), 'utf8');
const indexHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const stylesManifest = fs.readFileSync(path.join(PUBLIC, 'styles.css'), 'utf8');
const cssSrc = fs.readFileSync(path.join(PUBLIC, 'css', 'components', 'onboarding.css'), 'utf8');
const cssHarness = fs.readFileSync(path.join(__dirname, 'read-frontend-css.js'), 'utf8');
// 架构还债批 3·D:载荷登记断言读打包器运行时遍历的那份数组(build-overlay.js 被 require 时零副作用),
// 不再在打包器源码里找 'app/…' 字面量(表改成派生或换引号就静默失明)。
const overlayPayload = new Set(require(path.join(ROOT, 'ruyi-workbench', 'tools', 'build-overlay.js')).PAYLOAD_FILES);

/* ═══════════ ⑤ 零 innerHTML(源码级) ═══════════ */
ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(moduleSrc),
  'E1 向导模块零 innerHTML / insertAdjacentHTML / document.write');
ok(moduleSrc.includes('replaceChildren(') && moduleSrc.includes("el('"),
  'E2 DOM 全部经 el() 与 replaceChildren() 构建');
ok(!/^import\s/m.test(moduleSrc),
  'E3 模块零 import(壳无关:每个环境依赖都从工厂注入,117 管家可零 DOM 复用纯函数)');
// 118a-fix: 「复制路径让用户自己去打开」的反模式在向导里彻底消失(键、类名、剪贴板调用三处一起锁)。
ok(!/onboarding\.wizard\.done\.(copyPath|copied|copyFailed)/.test(moduleSrc)
  && !/onboard-wiz-copy/.test(moduleSrc)
  && !/clipboard/i.test(moduleSrc)
  && !/ONBOARDING_MANUAL_PATHS/.test(moduleSrc)
  && !/docs\/manuals\//.test(moduleSrc),
  'E4 向导零「复制路径」出口(无 copyPath/copied/copyFailed 键、无 onboard-wiz-copy、无 clipboard、无手册相对路径)');
ok(moduleSrc.includes('openHelpViewer({ docId: ONBOARDING_MANUAL_DOC_ID })')
  && moduleSrc.includes("export const ONBOARDING_MANUAL_DOC_ID = 'user-guide'"),
  'E5 完成页手册入口改为调用注入的 openHelpViewer(应用内阅读器)');
ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(helpViewerSrc),
  'E6 手册阅读器零 innerHTML / insertAdjacentHTML / document.write');
ok(!/^import\s/m.test(helpViewerSrc) && helpViewerSrc.includes('renderMarkdownInto')
  && !/clipboard/i.test(helpViewerSrc),
  'E7 阅读器零 import、markdown 只经注入的 renderMarkdownInto 落 DOM、零剪贴板出口');
ok(overlayPayload.has('app/public/js/help-viewer.js'), 'E8 overlay 离线载荷含手册阅读器模块');
ok(/\.help-viewer-toc-link\s*\{/.test(cssSrc) && /\.modal\.help-viewer\s*\{/.test(cssSrc)
  && cssSrc.includes('@media (max-width: 720px)'),
  'E9 阅读器样式在已注册的 onboarding.css 层内(含窄屏单栏收敛),不新增样式层');
ok(sessionSrc.includes("from './help-viewer.js'") && sessionSrc.includes('createHelpViewerDomain({')
  && sessionSrc.includes('openHelpViewer: (...args) => openHelpViewer(...args)')
  && appSrc.includes('renderMarkdownInto: (...args) => renderMarkdownInto(...args), highlightIn: (...args) => highlightIn(...args)'),
  'E10 阅读器实例与向导同一接线口径:经典壳持有,组合根只透传 markdown 渲染原语');

/* ═══════════ ⑥ 两壳与设置页共用同一模块 ═══════════ */
ok(sessionSrc.includes("from './onboarding-wizard.js'") && sessionSrc.includes('createOnboardingWizardDomain({'),
  'F1 经典壳(session-experience)持有唯一向导实例');
ok(sessionSrc.includes("t('onboarding.wizard.start')") && sessionSrc.includes('openOnboardingWizard()'),
  'F2 经典首跑卡有「开始引导」主按钮');
ok(/openOnboardingWizard,\n/.test(sessionSrc) || sessionSrc.includes('    openOnboardingWizard,'),
  'F3 经典壳导出 openOnboardingWizard 供组合根分发');
// 121-K1(34 号文 §8.1):F4 原本钉「交办台首跑引导用注入的【同一个】向导实例」。交办台退役后
// 那第二个消费方没了 —— 判据改成反向钉:全仓不许再长出第二套引导(向导的实现只有
// onboarding-wizard.js 一处,谁要用都从组合根拿注入)。这是收紧,不是放宽。
const wizardImplFiles = fs.readdirSync(path.join(PUBLIC, 'js'))
  .filter(name => name.endsWith('.js') && name !== 'onboarding-wizard.js')
  .filter(name => /function createOnboardingWizard|onboarding\.wizard\.step/.test(fs.readFileSync(path.join(PUBLIC, 'js', name), 'utf8')));
ok(wizardImplFiles.length === 0,
  `F4 引导的实现只住 onboarding-wizard.js 一处，别的模块只从组合根拿注入（实测另起实现的文件 ${JSON.stringify(wizardImplFiles)}）`);
ok(settingsOpsSrc.includes("$('reopenOnboardingBtn')") && settingsOpsSrc.includes('openOnboarding()'),
  'F5 设置页「重新打开引导」按钮由运维域接线');
// 121-K1：交办台退役后组合根只剩设置运维域这一个注入口（原来还有一条注给交办台）。判据不变 ——
// 注进去的仍然必须是组合根自己那一个 openOnboardingWizard 实例，不是各注一个新的。
ok(appSrc.includes('openOnboarding: () => openOnboardingWizard()')
  && /^\s*openOnboardingWizard,$/m.test(appSrc)
  // 重钉（体验走查 #1）：入口多收一个 options（管家「先接一个模型」卡要直达引擎那一步：{ startStep: 'engine' }），
  // 仍是同一个实例原样转交 —— 判据要守的「全仓只有这一个」一字没松。
  && sessionSrc.includes('function openOnboardingWizard(options) { return onboardingWizard.openOnboardingWizard(options || {}); }'),
  'F6 组合根把经典壳导出的那一个向导入口注入设置运维域（全仓只有这一个实例）');
ok(indexHtml.includes('id="reopenOnboardingBtn"') && indexHtml.includes('data-i18n="onboarding.wizard.reopen"'),
  'F7 index.html 设置基础页含可重开入口且文案走 i18n');
ok(providerSrc.includes('export function providerDraftFromPreset(')
  && providerSrc.includes('providerDraftFromPreset(preset, state.providersDraft.map(p => p.id))')
  && sessionSrc.includes("import { providerDraftFromPreset } from './provider-settings.js'"),
  'F8 provider 序列化只有一份实现,设置页与向导共用');
// 118b: 首跑卡的体检摘要红点。新手不会自己想到「设置里有一页体检」,所以待办数直接摆在首屏,
// 且必须是可点的真动作(直达体检页),不是一句「去设置里看看」。
ok(sessionSrc.includes("import { healthSummaryText } from './health-i18n.js'")
  && sessionSrc.includes('function buildHealthSummaryChip()')
  && /const healthSummary = buildHealthSummaryChip\(\);\s*\n\s*if \(healthSummary\) wrap\.appendChild\(healthSummary\);/.test(sessionSrc),
  'F9 首跑卡渲染体检摘要红点(无待办时 buildHealthSummaryChip 返回 null,不渲染)');
ok(/chip\.onclick = \(\) => \{ openModal\('settingsModal'\); switchSettingsTab\('doctor', true\); \};/.test(sessionSrc)
  && sessionSrc.includes("t('health.summary.open')"),
  'F10 红点可点且直达体检页签(force=true,不被简易模式收敛弹回基础页)');

/* ═══════════ ⑦ CSS 注册与 reduced-motion ═══════════ */
ok(indexHtml.includes('<link rel="stylesheet" href="/css/components/onboarding.css" />'), 'G1 index.html 已加载新样式层');
ok(stylesManifest.includes('@import url("/css/components/onboarding.css");'), 'G2 styles.css 兼容清单同步');
ok(cssHarness.includes("'css/components/onboarding.css'"), 'G3 CSS 载荷组清单登记新层');
ok(overlayPayload.has('app/public/css/components/onboarding.css') && overlayPayload.has('app/public/js/onboarding-wizard.js'),
  'G4 overlay 离线载荷含新模块与新样式层');
ok(/\.onboard-wiz-card\s*\{/.test(cssSrc) && /\.onboard-wiz-rail\s*\{/.test(cssSrc) && /\.onboard-wiz-status\s*\{/.test(cssSrc),
  'G5 样式层含卡片/步骤条/状态行规则');
ok(!/animation\s*:/.test(cssSrc) && cssSrc.includes('@media (prefers-reduced-motion: reduce)'),
  'G6 无自带动画且显式尊重 reduced-motion');
ok(cssSrc.includes('@media (max-width: 520px)'), 'G7 含窄屏(390px 档)收敛规则');

/* ═══════════ ①②③④ 动态加载 ═══════════ */
class FakeClassList {
  constructor(owner) { this.owner = owner; this.values = new Set(); }
  add(...names) { for (const name of names) if (name) this.values.add(String(name)); this.sync(); }
  remove(...names) { for (const name of names) this.values.delete(String(name)); this.sync(); }
  contains(name) { return this.values.has(String(name)); }
  toggle(name, force) {
    const next = force === undefined ? !this.values.has(String(name)) : Boolean(force);
    if (next) this.values.add(String(name)); else this.values.delete(String(name));
    this.sync();
    return next;
  }
  setFrom(value) { this.values = new Set(String(value || '').split(/\s+/).filter(Boolean)); this.sync(); }
  sync() { this.owner._className = [...this.values].join(' '); }
}
class FakeElement {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = {};
    this.attributes = {};
    this._className = '';
    this.classList = new FakeClassList(this);
    this._textContent = '';
    this.listeners = {};
    this.offsetParent = this; // every shim node counts as visible
  }
  get className() { return this._className; }
  set className(value) { this.classList.setFrom(value); }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  appendChild(node) {
    if (!node) return node;
    if (node.parentNode) node.remove();
    node.parentNode = this;
    this.children.push(node);
    return node;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.parentNode = null;
    this.children = [];
    this._textContent = '';
    for (const node of nodes) this.appendChild(node);
  }
  remove() {
    if (!this.parentNode) return;
    const index = this.parentNode.children.indexOf(this);
    if (index >= 0) this.parentNode.children.splice(index, 1);
    this.parentNode = null;
  }
  contains(node) { let cur = node; while (cur) { if (cur === this) return true; cur = cur.parentNode; } return false; }
  set textContent(value) { this._textContent = String(value ?? ''); this.children = []; }
  get textContent() {
    if (this._textContent) return this._textContent;
    if (this.children.length) return this.children.map(child => child.textContent).join('');
    return '';
  }
  setAttribute(name, value) { this.attributes[String(name)] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  addEventListener(type, handler) { (this.listeners[type] = this.listeners[type] || []).push(handler); }
  focus() { fakeDoc.activeElement = this; }
  // 只支持这两类选择器:纯标签名(118a-fix 阅读器建目录用 'h2'),其余一律按「可聚焦控件集合」处理
  // (向导与阅读器的焦点陷阱只用这一种)。递归收集 input/select/textarea/button。
  querySelectorAll(selector) {
    const tag = /^[a-z][a-z0-9]*$/i.test(String(selector || '')) ? String(selector).toUpperCase() : '';
    const found = [];
    const visit = node => {
      for (const child of node.children) {
        if (tag ? child.tagName === tag : ['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(child.tagName)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }
}
const fakeEl = (tag, cls, text) => {
  const e = new FakeElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const fakeDoc = { body: new FakeElement('body'), activeElement: null };
function findAll(node, cls) {
  const found = [];
  const visit = n => { for (const child of n.children) { if (child.classList.contains(cls)) found.push(child); visit(child); } };
  visit(node);
  return found;
}
const findOne = (node, cls) => findAll(node, cls)[0] || null;
const flush = () => new Promise(resolve => setImmediate(resolve));

(async () => {
  const mod = await import(`data:text/javascript;base64,${Buffer.from(moduleSrc).toString('base64')}`);

  /* ① 导出面 */
  for (const name of ['ONBOARDING_VERSION', 'ONBOARDING_STEP_IDS', 'ONBOARDING_SAFETY_MODES', 'ONBOARDING_PLAYBOOK_IDS',
    'shouldShowOnboarding', 'onboardingStepsFor', 'validateApiKeyShape', 'validateBaseUrlShape', 'createOnboardingWizardDomain',
    'stewardModelCandidates']) {
    ok(mod[name] !== undefined, `A1 导出 ${name}`);
  }
  ok(mod.ONBOARDING_VERSION === 1, 'A2 ONBOARDING_VERSION === 1');
  ok(mod.ONBOARDING_PLAYBOOK_IDS.join(',') === 'clean-downloads,meeting-minutes,translate-document',
    'A3 完成页三张任务卡 = 清理下载文件夹/整理会议纪要/翻译文档');
  ok(mod.LOCAL_ENDPOINT_EXAMPLE === 'http://127.0.0.1:11434/v1', 'A4 本地端点示例是 Ollama 默认地址(仅预填,需用户确认)');
  ok(mod.errorMessageOf({ error: '密钥无效' }) === '密钥无效'
    && mod.errorMessageOf({ error: { code: 'api.request_failed', message: '密钥无效或无权限(HTTP 401)' } }) === '密钥无效或无权限(HTTP 401)'
    && mod.errorMessageOf({}) === '',
  'A4b errorMessageOf 同时读裸字符串与 {code,params,message} 信封(不渲染 [object Object])');

  /* 首跑判定 */
  ok(mod.shouldShowOnboarding({}, []) === true, 'A5 空配置 + 无会话 -> 提示引导');
  ok(mod.shouldShowOnboarding({}, [{ id: 's1' }]) === false, 'A6 已有会话 -> 不再提示');
  ok(mod.shouldShowOnboarding({ recentWorkspaces: ['C:/x'] }, []) === false, 'A7 已有最近工作区 -> 不再提示');
  ok(mod.shouldShowOnboarding({ onboarding: { completedAt: '2026-09-03T00:00:00.000Z', version: 1, skipped: false } }, []) === false,
    'A8 已完成 -> 不再提示');
  ok(mod.shouldShowOnboarding({ onboarding: { completedAt: null, version: 1, skipped: true } }, []) === false,
    'A9 已跳过 -> 不再自动提示(仍可从设置重开)');

  /* ② 步骤定义 */
  const steps = mod.onboardingStepsFor({});
  // 121-K7 翻面重钉（34 号文 §8.4 拍板③与 §13.1 登记）：stewardEnabledV1 默认改 true 之后，
  // 新装的第一天管家就在后台跑回合，那是要花钱的 —— 向导因此多一步「管家用哪个模型」，
  // 插在 provider 之后（那一步刚把服务商配好）。七步、顺序固定，不是放宽旧契约。
  ok(steps.length === 7, `B1 步骤定义恒为 7 步（实测 ${steps.length}）`);
  ok(steps.map(s => s.id).join(',') === 'language,engine,provider,steward,workspace,safety,done',
    `B2 步骤次序 = 语言/引擎/密钥/管家模型/文件夹/安全档/完成（实测 ${steps.map(s => s.id).join(',')}）`);
  ok(steps.every((s, i) => s.index === i && typeof s.titleKey === 'string' && s.titleKey.startsWith('onboarding.wizard.')),
    'B3 每步带 index 与 onboarding.wizard.* 文案键(117 管家可直接复用)');
  const doneSteps = mod.onboardingStepsFor({
    locale: 'zh-CN', providers: [{ id: 'p' }], defaultWorkspace: 'C:/w', permissionMode: 'default',
    onboarding: { completedAt: '2026-09-03T00:00:00.000Z', version: 1, skipped: false },
  });
  ok(doneSteps.every(s => s.done === true), 'B4 done 位纯由 config 派生(全配齐 -> 六步全绿)');
  ok(mod.onboardingStepsFor({ locale: 'auto' })[0].done === false, 'B5 locale=auto 不算已选语言');
  // 2026-10:出厂档改成智能自动,「不等于 default」不再是「选过」的凭据 —— 看显式键(或向导走完)。
  const safetyDone = cfg => mod.onboardingStepsFor(cfg).find(s => s.id === 'safety').done;
  ok(safetyDone({ permissionMode: 'auto' }) === false && safetyDone({ permissionMode: 'auto', configExplicitKeysV1: ['permissionMode'] }) === true
    && safetyDone({ permissionMode: 'default', configExplicitKeysV1: ['permissionMode'] }) === true,
    'B6 安全档:出厂的智能自动不算选过;显式键里有 permissionMode 才算');

  /* ③ 前置校验 */
  ok(mod.validateApiKeyShape('openai-compatible', '').ok === false && mod.validateApiKeyShape('openai-compatible', '').code === 'keyEmpty', 'C1 空 key 被拦');
  ok(mod.validateApiKeyShape('local', '').ok === true, 'C2 本地端点允许空 key');
  ok(mod.validateApiKeyShape('openai-compatible', 'sk-abc def123').code === 'keyWhitespace', 'C3 含空格 -> keyWhitespace');
  ok(mod.validateApiKeyShape('openai-compatible', 'sk-abc\ndef123').code === 'keyWhitespace', 'C4 含换行 -> keyWhitespace');
  ok(mod.validateApiKeyShape('openai-compatible', '\u2022\u2022\u2022\u20221234').code === 'keyMasked', 'C5 遮盖值 -> keyMasked');
  ok(mod.validateApiKeyShape('openai-compatible', 'sk-abc').code === 'keyTooShort', 'C6 过短 -> keyTooShort');
  ok(mod.validateApiKeyShape('openai-compatible', 'sk-' + 'a'.repeat(8190)).code === 'keyTooLong' && mod.validateApiKeyShape('openai-compatible', 'sk-' + 'a'.repeat(3000)).ok, 'C7 过长 -> keyTooLong');
  ok(mod.validateApiKeyShape('openai-compatible', 'sk-1234567890').ok === true && mod.validateApiKeyShape('openai-compatible', 'sk-1234567890').warn === '',
    'C8 正常 sk- key 通过且无提示');
  ok(mod.validateApiKeyShape('openai-compatible', 'abcdefghij').ok === true && mod.validateApiKeyShape('openai-compatible', 'abcdefghij').warn === 'keyPrefixWarning',
    'C9 非 sk- 前缀只提示不拦(自建端点合法)');
  ok(mod.validateApiKeyShape('glm', 'abcdefghij').warn === '', 'C10 非 sk- 家族(其它 id)不做前缀提示');
  ok(mod.validateBaseUrlShape('').code === 'urlEmpty', 'C11 空地址 -> urlEmpty');
  ok(mod.validateBaseUrlShape('api.deepseek.com').code === 'urlScheme', 'C12 缺协议 -> urlScheme');
  ok(mod.validateBaseUrlShape('http://127.0.0.1:11434 /v1').code === 'urlSpace', 'C13 含空格 -> urlSpace');
  ok(mod.validateBaseUrlShape('http://127.0.0.1:11434/v1').ok === true && mod.validateBaseUrlShape('https://api.deepseek.com').ok === true,
    'C14 合法 http/https 地址通过');
  // 118e 本地零配置预设(只加断言,不改既有口径)。
  ok(mod.KEY_OPTIONAL_PRESET_IDS.join(',') === 'ollama,lmstudio', 'C15 免 Key 预设 = ollama + lmstudio');
  ok(mod.presetAllowsEmptyKey('ollama') === true && mod.presetAllowsEmptyKey('lmstudio') === true
    && mod.presetAllowsEmptyKey('local') === true && mod.presetAllowsEmptyKey('openai-compatible') === false,
    'C16 presetAllowsEmptyKey 只对本地端点与两个本机预设放行');
  ok(mod.validateApiKeyShape('ollama', '').ok === true && mod.validateApiKeyShape('lmstudio', '').ok === true
    && mod.validateApiKeyShape('openai-compatible', '').ok === false,
    'C17 两个本机预设允许空 Key,云端预设照旧要求填');
  ok(mod.localEndpointDownKey('ollama') === 'onboarding.wizard.provider.localDown.ollama'
    && mod.localEndpointDownKey('lmstudio') === 'onboarding.wizard.provider.localDown.lmstudio'
    && mod.localEndpointDownKey('openai-compatible') === '' && mod.localEndpointDownKey('local') === '',
    'C18 只有本机预设有「没在跑」的人话,云端端点仍用服务端那句');
  ok(mod.isLocalEndpointUrl('http://127.0.0.1:11434/v1') === true && mod.isLocalEndpointUrl('http://localhost:1234/v1') === true
    && mod.isLocalEndpointUrl('https://api.deepseek.com') === false && mod.isLocalEndpointUrl('') === false,
    'C19 isLocalEndpointUrl 认回环地址,不认云端域名');
  ok(mod.providerKeyOptional({ id: 'ollama-2', baseUrl: 'http://127.0.0.1:11434/v1' }) === true
    && mod.providerKeyOptional({ id: 'openai-compatible', baseUrl: 'https://api.deepseek.com' }) === false,
    'C20 设置页判定认 <id>-2 去重副本,也认手搭的本机端点');

  /* ④ DOM 桩行为 */
  const helpOpens = [];
  const presets = [{ id: 'fakeco', label: 'FakeCo', baseUrl: 'http://127.0.0.1:9/v1', defaultModel: 'fake-model', reasoning: true, models: [{ id: 'fake-model', label: 'Fake Model' }] }];
  function makeHost(overrides = {}) {
    const calls = [];
    const pickCalls = [];
    const state = { config: { locale: 'zh-CN', permissionMode: 'default', providers: [], ...(overrides.config || {}) }, sessions: [],
      status: { providerPresets: presets, ...(overrides.status || {}) }, playbooks: [] };
    const api = async (url, init) => {
      const body = init && init.body ? JSON.parse(init.body) : null;
      calls.push({ url, body });
      if (url === '/api/status') return { config: state.config };
      if (url === '/api/config') {
        // W6：照服务端 applyConfigPatch 那道门（116-3 B1）—— 切「全自动」缺 confirm:true 就 409 permission.confirm_required。
        // 修前这个桩一律放行，于是「向导选智能自动必然 409」这件事在这一层永远看不见（缺陷②）。
        if (body && body.permissionMode === 'auto' && body.confirm !== true) {
          throw Object.assign(new Error('permission.confirm_required'), { code: 'permission.confirm_required', status: 409 });
        }
        const { confirm: _confirm, ...patch } = body || {};
        state.config = { ...state.config, ...patch };
        return { ok: true, config: state.config };
      }
      if (url === '/api/provider/test') return overrides.testResult || { ok: true, models: [{ id: 'fake-model' }, { id: 'fake-reasoner' }] };
      if (url === '/api/workspace/dedicated') return { ok: true, path: 'C:/Users/u/Documents/如意工作区' };
      return { ok: true };
    };
    const domain = mod.createOnboardingWizardDomain({
      state, api, el: fakeEl,
      // t 桩：把 params 拼回文本，以便断言「怎么办」行确实嵌入了 errorClass 对应的目录键。
      t: (key, params) => key + (params && Object.keys(params).length ? '{' + Object.entries(params).map(([k, v]) => k + '=' + v).join(',') + '}' : ''),
      toast: () => {},
      getLocale: () => 'zh-CN',
      setLocale: async locale => locale,
      providerDraftFromPreset: (preset, existing) => ({
        id: existing.includes(preset.id) ? preset.id + '-2' : preset.id,
        label: preset.label, type: 'openai-compat', baseUrl: preset.baseUrl || '', apiKey: '',
        model: preset.defaultModel || '', models: (preset.models || []).map(m => ({ id: m.id, label: m.label || m.id })),
        reasoning: !!preset.reasoning, systemPrompt: '', temperature: '',
      }),
      // 走查 P1：两个工作区写口都记下向导带过来的 opts（replaceHomeDefault）；overrides.workspaceResult 模拟宿主回的
      // { ok, removedHome }（宿主真的拿掉了首跑默认那一行时）。
      pickWorkspace: async opts => { pickCalls.push({ via: 'pick', opts: opts || null }); state.config.defaultWorkspace = 'C:/chosen'; return overrides.workspaceResult || { ok: true, path: 'C:/chosen' }; },
      setWorkspacePath: async (dir, opts) => { pickCalls.push({ via: 'path', dir, opts: opts || null }); state.config.defaultWorkspace = dir; return overrides.workspaceResult || { ok: true, path: dir }; },
      openSettings: () => {},
      openPlaybook: () => {},
      // 118a-fix: 完成页手册入口注入的是应用内阅读器,不再有剪贴板/路径出口。
      openHelpViewer: options => { helpOpens.push(options || {}); },
      doc: fakeDoc,
    });
    return { domain, state, calls, pickCalls };
  }

  // 骨架 + a11y
  const host1 = makeHost();
  const backdrop = host1.domain.openOnboardingWizard();
  await flush();
  const modal = findOne(backdrop, 'onboard-wizard');
  ok(!!modal && modal.getAttribute('role') === 'dialog' && modal.getAttribute('aria-modal') === 'true',
    'D1 模态是 role=dialog + aria-modal=true');
  const status = findOne(backdrop, 'onboard-wiz-status');
  ok(!!status && status.getAttribute('aria-live') === 'polite' && status.getAttribute('role') === 'status',
    'D2 状态行是 aria-live=polite 的 live region');
  ok(fakeDoc.body.children.includes(backdrop), 'D3 模态已挂载到 document.body');
  ok(typeof backdrop.__cancel === 'function' && typeof backdrop.__close === 'function',
    'D4 backdrop 暴露 __cancel/__close(全局 Esc 处理器据此把 Esc 当「以后再说」)');
  ok(findAll(backdrop, 'onboard-wiz-rail-item').length === 7, 'D5 步骤条 7 格（121-K7 加了「管家用哪个模型」那一步）');
  ok(host1.domain.openOnboardingWizard() === backdrop, 'D6 已有向导打开时不叠第二个');

  // 语言步 -> 引擎步 -> 密钥步(跳过) -> 文件夹 -> 安全 -> 完成
  ok(findOne(backdrop, 'onboard-wiz-locale') !== null, 'D7 第 1 步是语言选择');
  findOne(backdrop, 'onboard-wiz-next').onclick();
  await flush();
  ok(findAll(backdrop, 'onboard-wiz-card').length >= 3, 'D8 第 2 步是引擎三选一');
  findOne(backdrop, 'onboard-wiz-next').onclick();
  await flush();
  ok(findOne(backdrop, 'onboard-wiz-key') !== null && findOne(backdrop, 'onboard-wiz-key').type === 'password',
    'D9 第 3 步只显示密码型 API Key 输入');
  ok(findOne(backdrop, 'onboard-wiz-advanced') !== null && findOne(backdrop, 'onboard-wiz-advanced').open === false,
    'D10 baseUrl/模型收在默认折叠的「高级」里');
  ok(findOne(backdrop, 'onboard-wiz-skipstep') !== null, 'D11 密钥步可跳过(无 key 也能走完向导)');
  findOne(backdrop, 'onboard-wiz-skipstep').onclick();
  await flush();
  // 121-K7：密钥步之后先是「管家用哪个模型」（两张卡 + 一个模型名框），再是文件夹。
  const stewardCards = findAll(backdrop, 'onboard-wiz-card');
  const findById = (node, id) => { let hit = null; const visit = n => { for (const c of n.children) { if (c.id === id) hit = c; visit(c); } }; visit(node); return hit; };
  // 走查 P2：选着「跟随对话主模型」（默认）时没有模型名框 —— 修前两张卡下面常驻一个可编辑的框。
  ok(findOne(backdrop, 'onboard-wiz-steward') !== null && stewardCards.length === 2 && stewardCards[0].getAttribute('aria-checked') === 'true'
    && findById(backdrop, 'onboardStewardModel') === null,
    'D11b 第 4 步是「管家用哪个模型」（跟随主端点 / 另挑一个 两张卡）；默认「跟随」，此时不露模型名框');
  stewardCards[1].onclick();
  await flush();
  const stewardInput = findById(backdrop, 'onboardStewardModel');
  ok(Boolean(stewardInput) && findAll(backdrop, 'onboard-wiz-card')[1].getAttribute('aria-checked') === 'true'
    && stewardInput.getAttribute('list') === null && stewardInput.placeholder === 'onboarding.wizard.steward.modelPlaceholder',
    'D11b-ter 点「另挑一个」才露出模型名框；这台还没有任何已知模型（密钥步跳过了）时只留手填，不挂空候选清单');
  // 123-P1 ③（38 号文；用户 2026-09-14 真机 bug 的上游）：那台机器配的是 deepseek-v4-flash 这个
  // 快档，模型七轮都只回一个 say 键、一个工具都不调，却把动作说成已办。系统侧只兜得住「说清楚」，
  // 兜不出一个能用的管家 —— 真正的修法是别在这一步挑一个守不住输出契约的模型。所以这句提示挂在
  // 选模型的当口。**只加一句提示**：卡数、模型名框、写口与步数一个字没动（上一条 D11b 同时看着）。
  const stewardHints = findAll(backdrop, 'onboard-wiz-step-hint').map(node => node.textContent);
  ok(stewardHints.length === 2 && stewardHints[1] === 'onboarding.wizard.steward.contractHint',
    `D11b-bis 这一步在既有那句提示之外，多一句「快档模型可能守不住输出契约，建议选强档」（实测 ${JSON.stringify(stewardHints)}）`);
  stewardInput.value = 'cheap-model';
  await stewardInput.onchange();
  await flush();
  ok(host1.state.config.stewardModel === 'cheap-model',
    `D11c 填模型名即落 config.stewardModel（与设置·管家页同一个字段；实测 ${host1.state.config.stewardModel}）`);
  await findAll(backdrop, 'onboard-wiz-card')[0].onclick();
  await flush();
  ok(host1.state.config.stewardModel === '' && findById(backdrop, 'onboardStewardModel') === null,
    `D11d 「跟随主端点」写空串，模型名框随之收起（实测 ${JSON.stringify(host1.state.config.stewardModel)}）`);
  findOne(backdrop, 'onboard-wiz-next').onclick();
  await flush();
  ok(findOne(backdrop, 'onboard-wiz-drop') !== null, 'D12 第 5 步是工作文件夹拖放/选择区');
  await findOne(backdrop, 'onboard-wiz-pick').onclick();
  await flush();
  ok(host1.state.config.defaultWorkspace === 'C:/chosen', 'D13 「选择文件夹」走注入的原生选择器');
  ok(host1.pickCalls.length === 1 && host1.pickCalls[0].opts && host1.pickCalls[0].opts.alsoDefault === true && host1.pickCalls[0].opts.replaceHomeDefault === true,
    `D13b 选择器那条路带 replaceHomeDefault（宿主据此拿掉首跑默认的「整个用户目录」那一行；实测 ${JSON.stringify(host1.pickCalls)}）`);
  ok(findOne(backdrop, 'onboard-wiz-status').textContent === '', 'D13c 宿主没拿掉任何一行时不说「已拿掉」');
  findOne(backdrop, 'onboard-wiz-next').onclick();
  await flush();
  const safetyCards = findAll(backdrop, 'onboard-wiz-card');
  const cardOf = mode => safetyCards[mod.ONBOARDING_SAFETY_MODES.indexOf(mode)];
  ok(safetyCards.length === 4 && mod.ONBOARDING_SAFETY_MODES[0] === 'auto' && cardOf('default').getAttribute('aria-checked') === 'true',
    'D14 第 5 步是四档安全单选,默认「每步都问」');
  await cardOf('acceptEdits').onclick();
  await flush();
  ok(host1.state.config.permissionMode === 'acceptEdits', 'D15 选安全档立即落 permissionMode');
  // W6（缺陷②）：选「智能自动」先在本步就地确认，确认之后才带 confirm:true 落盘；取消 = 什么都不写。
  // 修前：点下去直接 persist({ permissionMode:'auto' }) → 服务端 409（上面的桩照服务端那道门写），卡片却已标成选中。
  {
    const autoIndex = mod.ONBOARDING_SAFETY_MODES.indexOf('auto');
    const configCalls = () => host1.calls.filter(c => c.url === '/api/config' && c.body && c.body.permissionMode === 'auto').length;
    await findAll(backdrop, 'onboard-wiz-card')[autoIndex].onclick();
    await flush();
    const confirmBox = findOne(backdrop, 'onboard-wiz-safety-confirm');
    ok(Boolean(confirmBox) && configCalls() === 0 && host1.state.config.permissionMode === 'acceptEdits'
      && findAll(backdrop, 'onboard-wiz-card')[autoIndex].getAttribute('aria-checked') === 'false',
      'D15b 点「智能自动」先就地展开确认，不落盘、卡片也不标成选中');
    findOne(backdrop, 'onboard-wiz-safety-cancel').onclick();
    await flush();
    ok(findOne(backdrop, 'onboard-wiz-safety-confirm') === null && configCalls() === 0 && host1.state.config.permissionMode === 'acceptEdits',
      'D15c 「再想想」收起确认，配置不变');
    await findAll(backdrop, 'onboard-wiz-card')[autoIndex].onclick();
    await flush();
    await findOne(backdrop, 'onboard-wiz-safety-ok').onclick();
    await flush();
    const autoCall = host1.calls.filter(c => c.url === '/api/config' && c.body && c.body.permissionMode === 'auto').pop();
    ok(host1.state.config.permissionMode === 'auto' && autoCall && autoCall.body.confirm === true
      && findAll(backdrop, 'onboard-wiz-card')[autoIndex].getAttribute('aria-checked') === 'true'
      && findOne(backdrop, 'onboard-wiz-safety-confirm') === null,
      'D15d 确认之后带 confirm:true 落盘成功（桩照服务端的 409 门写），卡片标成选中、确认收起');
    // 2026-10:出厂档是智能自动,新用户会点那张已选中的卡 —— 不许再不带 confirm 回写 auto(会被 409 挡回、只剩一句报错)。
    const before = host1.calls.length;
    await findAll(backdrop, 'onboard-wiz-card')[autoIndex].onclick();
    await flush();
    ok(host1.calls.length === before && findOne(backdrop, 'onboard-wiz-safety-confirm') === null, 'D15e 点已选中的那张卡:不落盘、不弹确认');
  }
  findOne(backdrop, 'onboard-wiz-next').onclick();
  await flush();
  // 3.3:这一趟跳过了密钥,什么都没接上 —— 最后一页说缺什么、给一枚回去接的按钮,不摆做不了的任务卡(接上并答过话才有三张,见 unit/onboarding-wizard-page)。
  const doneTitle = findOne(backdrop, 'onboard-wiz-step-title');
  ok(doneTitle && doneTitle.textContent === 'onboarding.wizard.done.missing.title' && Boolean(findOne(backdrop, 'onboard-wiz-connect'))
    && findAll(backdrop, 'onboard-wiz-playbook').length === 0, 'D16 没接上模型时完成页说缺什么、能回去接,不说「都配好了」');
  // 118a-fix: 完成页不再印相对路径、不再有复制按钮;只有一个「打开手册」,点了就在应用内读。
  ok(findOne(backdrop, 'onboard-wiz-manual-path') === null && findOne(backdrop, 'onboard-wiz-copy') === null,
    'D17 完成页已无手册路径文本与复制按钮(反模式已消除)');
  const manualBtn = findOne(backdrop, 'onboard-wiz-manual-open');
  ok(!!manualBtn && manualBtn.textContent === 'help.doc.open', 'D18 完成页手册入口是「打开手册」按钮');
  manualBtn.onclick();
  ok(helpOpens.length === 1 && helpOpens[0].docId === 'user-guide',
    'D18b 点「打开手册」调注入的 openHelpViewer({docId:user-guide}),不碰剪贴板/文件管理器');
  await findOne(backdrop, 'onboard-wiz-finish').onclick();
  await flush();
  const record = host1.state.config.onboarding;
  ok(record && typeof record.completedAt === 'string' && record.version === 1 && record.skipped === false,
    'D19 「完成」写入 onboarding{completedAt,version:1,skipped:false}');
  ok(!fakeDoc.body.children.includes(backdrop), 'D20 完成后模态关闭并从 body 摘除');

  // 「以后再说」/Esc -> skipped:true 且仍可重开
  const host2 = makeHost();
  const backdrop2 = host2.domain.openOnboardingWizard();
  await flush();
  await findOne(backdrop2, 'onboard-wiz-skip').onclick();
  await flush();
  ok(host2.state.config.onboarding && host2.state.config.onboarding.skipped === true && host2.state.config.onboarding.completedAt === null,
    'D21 「以后再说」写入 skipped:true(completedAt 留空)');
  ok(mod.shouldShowOnboarding(host2.state.config, []) === false && host2.domain.openOnboardingWizard() !== null,
    'D22 跳过后不再自动提示,但仍可显式重开');
  const backdrop2b = fakeDoc.body.children[fakeDoc.body.children.length - 1];
  backdrop2b.__cancel();
  await flush();

  // 预设保存:复用注入的 providerDraftFromPreset,POST providers + activeProvider,保存后不留密钥
  const host3 = makeHost();
  const backdrop3 = host3.domain.openOnboardingWizard();
  await flush();
  findOne(backdrop3, 'onboard-wiz-next').onclick(); await flush();
  findOne(backdrop3, 'onboard-wiz-next').onclick(); await flush();
  const keyInput = findOne(backdrop3, 'onboard-wiz-key');
  keyInput.value = 'sk-onboarding-test-key';
  keyInput.oninput();
  await findOne(backdrop3, 'onboard-wiz-test').onclick();
  await flush();
  const testCall = host3.calls.find(c => c.url === '/api/provider/test');
  ok(!!testCall && testCall.body.provider.baseUrl === 'http://127.0.0.1:9/v1' && testCall.body.provider.apiKey === 'sk-onboarding-test-key',
    'D23 「测试连接」走既有 /api/provider/test,带上草稿与明文密钥');
  const modelSelect = findOne(backdrop3, 'onboard-wiz-model');
  ok(!!modelSelect && modelSelect.tagName === 'SELECT' && modelSelect.children.length === 2,
    'D24 测试成功后模型输入变成服务端返回的可选清单');
  await findOne(backdrop3, 'onboard-wiz-save').onclick();
  await flush();
  const saveCall = [...host3.calls].reverse().find(c => c.url === '/api/config' && c.body && c.body.providers);
  ok(!!saveCall && saveCall.body.providers.length === 1 && saveCall.body.activeProvider === 'fakeco',
    'D25 保存写 providers[] 并把新端点设为活动引擎');
  ok(saveCall.body.providers[0].type === 'openai-compat' && saveCall.body.providers[0].reasoning === true,
    'D26 provider 形状来自注入的设置页序列化器(不是第二套)');
  ok(saveCall.body.providers[0].apiKey === 'sk-onboarding-test-key', 'D27 明文密钥只在这一次请求里发给本机服务');
  const afterSaveKey = findOne(backdrop3, 'onboard-wiz-key');
  ok(!afterSaveKey || afterSaveKey.value === '', 'D28 保存后界面不再持有/回显密钥');
  findOne(backdrop3, 'onboard-wiz-skip') && findOne(backdrop3, 'onboard-wiz-skip').onclick();
  await flush();

  // 重开向导、对同一端点再存一次：就地更新那一条，不追加 fakeco-2（真机走查：连存 5 次得到 local…local-5）。
  // 服务端回给页面的是掩码，这里照样子把已存密钥换成掩码；不重填密钥时原样回传，由服务端按同 id 同地址还原。
  host3.state.config.providers = host3.state.config.providers.map(p => ({ ...p, apiKey: '••••-key' }));
  if (typeof backdrop3.__cancel === 'function') backdrop3.__cancel();
  await flush();
  const savesBefore = host3.calls.filter(c => c.url === '/api/config' && c.body && c.body.providers).length;
  const backdrop3b = host3.domain.openOnboardingWizard();
  await flush();
  findOne(backdrop3b, 'onboard-wiz-next').onclick(); await flush();
  findOne(backdrop3b, 'onboard-wiz-next').onclick(); await flush();
  await findOne(backdrop3b, 'onboard-wiz-save').onclick();
  await flush();
  const resave = [...host3.calls].reverse().find(c => c.url === '/api/config' && c.body && c.body.providers);
  ok(backdrop3b !== backdrop3 && host3.calls.filter(c => c.url === '/api/config' && c.body && c.body.providers).length === savesBefore + 1
    && !!resave && resave.body.providers.length === 1 && resave.body.providers[0].id === 'fakeco' && resave.body.activeProvider === 'fakeco',
    'D28b 同一端点再存一次：仍只有一条 fakeco，不新增 fakeco-2');
  ok(!!resave && resave.body.providers[0].apiKey === '••••-key', 'D28c 没重填密钥时回传掩码（服务端据此保留原密钥），不把密钥清空');
  if (typeof backdrop3b.__cancel === 'function') backdrop3b.__cancel();
  await flush();
  const pool = [{ id: 'local', baseUrl: 'http://127.0.0.1:11434/v1' }, { id: 'local-3', baseUrl: 'http://127.0.0.1:8911/v1/' }, { id: 'localhost-x', baseUrl: 'http://127.0.0.1:8911/v1' }];
  ok(mod.reusableProviderFor(pool, 'local', 'HTTP://127.0.0.1:8911/v1') === pool[1]
    && mod.reusableProviderFor(pool, 'local', 'http://127.0.0.1:8911/V1') === null
    && mod.reusableProviderFor(pool, 'local', 'http://127.0.0.1:9999/v1') === null
    && mod.reusableProviderFor(pool, 'openai', 'http://127.0.0.1:11434/v1') === null
    && mod.reusableProviderFor(pool, '', 'http://127.0.0.1:11434/v1') === null,
  'D28d 复用判据：同谱系（id 或 id-N，不含 localhost-x 这种前缀撞名）＋同地址（忽略末尾斜杠、协议和主机名的大小写）');

  // 失败路径:服务端人话 + 「怎么办」
  const host4 = makeHost({ testResult: { ok: false, error: { code: 'api.request_failed', params: {}, message: '密钥无效或无权限(HTTP 401)' }, errorClass: 'provider_misconfigured' } });
  const backdrop4 = host4.domain.openOnboardingWizard();
  await flush();
  findOne(backdrop4, 'onboard-wiz-next').onclick(); await flush();
  findOne(backdrop4, 'onboard-wiz-next').onclick(); await flush();
  const key4 = findOne(backdrop4, 'onboard-wiz-key');
  key4.value = 'sk-bad-key-value'; key4.oninput();
  await findOne(backdrop4, 'onboard-wiz-test').onclick();
  await flush();
  const status4 = findOne(backdrop4, 'onboard-wiz-status');
  ok(status4.textContent.includes('HTTP 401') && status4.textContent.includes('error.providerMisconfigured.next'),
    'D29 测试失败显示服务端人话 + 复用 errorClass 的「怎么办」文案');
  ok(status4.classList.contains('err'), 'D30 失败态状态行带 err 样式钩子');
  // 校验前置:空 key 根本不发请求
  const before = host4.calls.length;
  key4.value = ''; key4.oninput();
  await findOne(backdrop4, 'onboard-wiz-test').onclick();
  await flush();
  ok(host4.calls.length === before && findOne(backdrop4, 'onboard-wiz-status').textContent === 'onboarding.wizard.validate.keyEmpty',
    'D31 前置校验不通过时不发网络请求');
  findOne(backdrop4, 'onboard-wiz-skip').onclick();
  await flush();
  // opts.startStep:设置深链/117 管家可以从指定步骤打开。
  const hostDeep = makeHost();
  const deep = hostDeep.domain.openOnboardingWizard({ startStep: 'safety' });
  await flush();
  ok(findOne(deep, 'onboard-wiz-safety') !== null && findAll(deep, 'onboard-wiz-card').length === 4,
    'D6b openOnboardingWizard({startStep}) 直接打开指定步骤');
  // 3.1 走查(P1 披露):安全步就地说一句「没人看着的智能自动线程,管家可以按规则替你批停问的动作」与在哪儿关。
  {
    const note = findOne(deep, 'onboard-wiz-safety-delegation');
    ok(note !== null && note.tagName === 'P' && note.textContent === 'onboarding.wizard.safety.stewardDelegation'
      && findAll(deep, 'onboard-wiz-safety-delegation').length === 1,
      'D6b2 安全步带一句管家代批的披露(onboarding.wizard.safety.stewardDelegation),只一句');
  }
  deep.__cancel();
  await flush();
  // 2026-10:全自动(不在四张卡里)的用户:一张卡都不亮;点「每步都问」要真的落盘收紧(修前档被折成 'default' 显示选中,
  // 「已是这一档就不落盘」的短路让这一下变成空操作)。
  {
    const hostBypass = makeHost();
    hostBypass.state.config.permissionMode = 'bypass';
    const wizB = hostBypass.domain.openOnboardingWizard({ startStep: 'safety' });
    await flush();
    const cardsB = findAll(wizB, 'onboard-wiz-card');
    ok(cardsB.length === 4 && cardsB.every(c => c.getAttribute('aria-checked') === 'false'), 'D6c 全自动用户打开安全步:四张卡都不亮');
    await cardsB[mod.ONBOARDING_SAFETY_MODES.indexOf('default')].onclick();
    await flush();
    ok(hostBypass.state.config.permissionMode === 'default', 'D6d 全自动用户点「每步都问」真的落盘收紧');
    wizB.__cancel();
    await flush();
  }

  // 走查 P2：管家步「另挑一个」的候选 = 管家那个服务商（显式 stewardProviderId，否则主端点）已知的模型，
  // 上一步测试连接探到、随「保存并继续」并进 models 的那份也在里面；去重保序，删过的与只做语音的不进。
  {
    const cfg = {
      activeProvider: 'fakeco',
      providers: [
        { id: 'fakeco', model: 'fake-model', models: [{ id: 'fake-model' }, { id: 'fake-reasoner' }, { id: 'gone' }, { id: 'asr-1', caps: ['asr'] }, 'fake-model'], hiddenModels: ['gone'] },
        { id: 'other', model: 'other-model', models: [{ id: 'other-model' }, { id: 'other-mini' }] },
      ],
    };
    ok(JSON.stringify(mod.stewardModelCandidates(cfg)) === JSON.stringify(['fake-model', 'fake-reasoner']),
      `S1 跟随主端点：候选是主端点的模型（去重、删过的与只做语音的不进；实测 ${JSON.stringify(mod.stewardModelCandidates(cfg))}）`);
    ok(JSON.stringify(mod.stewardModelCandidates({ ...cfg, stewardProviderId: 'other' })) === JSON.stringify(['other-model', 'other-mini']),
      'S2 显式挑过管家服务商：候选换成那一家的');
    ok(mod.stewardModelCandidates({ ...cfg, activeProvider: 'claude-cli' }).length === 0 && mod.stewardModelCandidates({}).length === 0
      && mod.stewardModelCandidates(null).length === 0, 'S3 主端点不是一个已知服务商（命令行引擎／空配置）：没有候选，只留手填');

    const hostS = makeHost({ config: cfg });
    const wizS = hostS.domain.openOnboardingWizard({ startStep: 'steward' });
    await flush();
    const byIdS = id => { let hit = null; const visit = n => { for (const c of n.children) { if (c.id === id) hit = c; visit(c); } }; visit(wizS); return hit; };
    ok(findOne(wizS, 'onboard-wiz-steward') !== null && byIdS('onboardStewardModel') === null && byIdS('onboardStewardModelList') === null,
      'S4 「跟随」选中：既没有模型名框，也没有候选清单');
    findAll(wizS, 'onboard-wiz-card')[1].onclick();
    await flush();
    const inputS = byIdS('onboardStewardModel');
    const listS = byIdS('onboardStewardModelList');
    ok(Boolean(inputS) && Boolean(listS) && listS.tagName === 'DATALIST' && inputS.getAttribute('list') === 'onboardStewardModelList'
      && JSON.stringify(listS.children.map(o => o.value)) === JSON.stringify(['fake-model', 'fake-reasoner'])
      && inputS.placeholder === 'onboarding.wizard.steward.modelPickPlaceholder',
      `S5 「另挑一个」：模型名框挂上 datalist，候选就是上一步找到的模型，占位说「从已找到的里挑或直接填」（实测 ${JSON.stringify(listS && listS.children.map(o => o.value))}）`);
    // 逐字敲（insertText）到一半不存；从候选里点选（Chromium：insertReplacementText 的 input 事件）当场就存，不等失焦。
    const writes = () => hostS.calls.filter(c => c.url === '/api/config' && c.body && 'stewardModel' in c.body).length;
    inputS.value = 'fake';
    inputS.oninput({ inputType: 'insertText' });
    await flush();
    ok(writes() === 0 && !hostS.state.config.stewardModel, 'S6 逐字敲到一半：不落盘');
    inputS.value = 'fake-reasoner';
    inputS.oninput({ inputType: 'insertReplacementText' });
    await flush();
    ok(hostS.state.config.stewardModel === 'fake-reasoner' && writes() === 1 && byIdS('onboardStewardModel') && byIdS('onboardStewardModel').value === 'fake-reasoner'
      && findOne(wizS, 'onboard-wiz-status').textContent === 'onboarding.wizard.steward.saved{model=fake-reasoner}',
      'S6b 从候选里点选一项：当场落 config.stewardModel（同一条写口）并回执，重画后框里是它、卡片仍是「另挑一个」');
    await inputS.onchange();
    await flush();
    ok(writes() === 1, 'S6c 点选之后那一下失焦（change）不再重复写盘');
    wizS.__cancel();
    await flush();
  }

  // 走查 P1：「整个用户目录」提示下的「用一个专用文件夹」与手填那条路都带 replaceHomeDefault；宿主回了 removedHome
  // （真的拿掉了首跑默认那一行）就在状态行说一句「拿掉了，在哪能加回来」，没拿就不说。
  {
    const HOME = 'C:/Users/u';
    const hostW = makeHost({ config: { defaultWorkspace: HOME, workspaces: [{ path: HOME, read: true, write: true, execute: true }] }, status: { homeDir: HOME },
      workspaceResult: { ok: true, path: 'C:/Users/u/Documents/如意工作区', removedHome: HOME } });
    const wizW = hostW.domain.openOnboardingWizard({ startStep: 'workspace' });
    await flush();
    const dedicated = findOne(wizW, 'onboard-wiz-dedicated');
    ok(Boolean(dedicated) && findOne(wizW, 'onboard-wiz-warn') !== null, 'W1s 默认工作区是整个用户目录：醒目提示＋「用一个专用文件夹」');
    await dedicated.onclick();
    await flush();
    const viaDedicated = hostW.pickCalls.find(c => c.via === 'path');
    ok(Boolean(viaDedicated) && viaDedicated.dir === 'C:/Users/u/Documents/如意工作区' && viaDedicated.opts && viaDedicated.opts.replaceHomeDefault === true,
      `W2s 「用一个专用文件夹」把服务端建好的那个文件夹交给 setWorkspacePath，并带 replaceHomeDefault（实测 ${JSON.stringify(hostW.pickCalls)}）`);
    const statusW = findOne(wizW, 'onboard-wiz-status');
    ok(statusW.textContent === 'onboarding.wizard.workspace.homeRemoved{path=' + HOME + '}' && statusW.classList.contains('ok')
      && findOne(wizW, 'onboard-wiz-warn') === null,
      `W3s 拿掉了就在状态行说一句（带被拿掉的路径）、提示随之消失（实测 ${JSON.stringify(statusW.textContent)}）`);
    const input = findOne(wizW, 'onboard-wiz-path-input');
    input.value = 'D:\\work\\reports';
    input.oninput();
    await findOne(wizW, 'onboard-wiz-path-use').onclick();
    await flush();
    const viaPath = hostW.pickCalls.filter(c => c.via === 'path').pop();
    ok(viaPath && viaPath.dir === 'D:\\work\\reports' && viaPath.opts && viaPath.opts.replaceHomeDefault === true,
      `W4s 手填那条路同样带 replaceHomeDefault（实测 ${JSON.stringify(viaPath)}）`);
    wizW.__cancel();
    await flush();
  }

  /* ⑧ 手册阅读器(118a-fix):导出面 + 纯函数 + DOM 桩行为 */
  const help = await import(`data:text/javascript;base64,${Buffer.from(helpViewerSrc).toString('base64')}`);
  for (const name of ['HELP_DOC_IDS', 'HELP_LOCALES', 'helpDocRequestPath', 'helpAnchorId', 'helpDocRefFor',
    'isCrossOriginHref', 'createHelpViewerDomain']) {
    ok(help[name] !== undefined, `I1 阅读器导出 ${name}`);
  }
  ok(help.HELP_DOC_IDS.join(',') === 'user-guide,admin-guide', 'I2 文档 id 是写死的白名单枚举');
  ok(help.helpDocRequestPath('user-guide', 'zh-CN') === '/api/help/doc?id=user-guide&lang=zh-CN'
    && help.helpDocRequestPath('user-guide', '') === '/api/help/doc?id=user-guide',
    'I3 取文 URL 只带 id/lang 两个受控参数(不带任何路径)');
  ok(help.helpDocRequestPath('../../..', 'zh-CN') === ''
    && help.helpDocRequestPath('user-guide/../../etc', 'zh-CN') === ''
    && help.helpDocRequestPath('', '') === '',
    'I4 非白名单 id(含穿越串)在前端就被挡住,连请求都不发');
  ok(help.helpAnchorId('2. 开始一个任务', 1) === 'help-sec-1-2-开始一个任务'
    && help.helpAnchorId('Getting Started (fast)', 0) === 'help-sec-0-getting-started-fast',
    'I5 锚点 id 由标题文本推导(中英都可用,目录跳转与 anchor 参数同一套)');

  // DOM 桩:阅读器自带 document(要 addEventListener 才能装 Esc 捕获处理器)。
  const helpDoc = {
    body: new FakeElement('body'), activeElement: null, listeners: [],
    addEventListener: (type, handler, capture) => { helpDoc.listeners.push({ type, handler, capture }); },
    removeEventListener: (type, handler) => { helpDoc.listeners = helpDoc.listeners.filter(l => l.handler !== handler); },
  };
  const helpCalls = [];
  const helpApi = async url => {
    helpCalls.push(url);
    if (url.includes('lang=en-US')) {
      return { ok: true, id: 'user-guide', lang: 'en-US', available: ['zh-CN', 'en-US'], title: 'User Guide', markdown: '# User Guide' };
    }
    return { ok: true, id: 'user-guide', lang: 'zh-CN', available: ['zh-CN', 'en-US'], title: '如意使用手册', markdown: '# 如意使用手册' };
  };
  // renderMarkdownInto 桩:模拟消毒后的正文(两个 h2),阅读器据此补锚点并建目录。
  const fakeRender = (container, value) => {
    container.replaceChildren();
    container.append(fakeEl('h1', '', String(value || '').replace(/^#\s+/, '')));
    container.append(fakeEl('h2', '', '第一步 选文件夹'));
    container.append(fakeEl('h2', '', '第二步 交任务'));
    return container;
  };
  const helpDomain = help.createHelpViewerDomain({
    api: helpApi, el: fakeEl, t: key => key, toast: () => {},
    getLocale: () => 'zh-CN', renderMarkdownInto: fakeRender, highlightIn: () => {}, doc: helpDoc,
  });
  const helpBackdrop = helpDomain.openHelpViewer({ docId: 'user-guide' });
  await flush();
  await flush();
  const helpModal = findOne(helpBackdrop, 'help-viewer');
  ok(!!helpModal && helpModal.getAttribute('role') === 'dialog' && helpModal.getAttribute('aria-modal') === 'true',
    'I6 阅读器是 role=dialog + aria-modal=true 的模态');
  ok(helpCalls.length === 1 && helpCalls[0] === '/api/help/doc?id=user-guide&lang=zh-CN',
    'I7 打开即按当前语言请求手册正文');
  ok(findOne(helpBackdrop, 'help-viewer-title').textContent === '如意使用手册', 'I8 抬头用服务端返回的文档标题');
  const tocLinks = findAll(helpBackdrop, 'help-viewer-toc-link');
  ok(tocLinks.length === 2 && tocLinks[0].textContent === '第一步 选文件夹' && tocLinks[0].tagName === 'BUTTON',
    'I9 目录由正文 h2 生成,条目是可键盘到达的按钮');
  const langBtns = findAll(helpBackdrop, 'help-viewer-lang');
  ok(langBtns.length === 2, 'I10 两种语言都在时给出中英切换');
  langBtns.find(b => !b.classList.contains('active')).onclick();
  await flush();
  await flush();
  ok(helpCalls.length === 2 && helpCalls[1].includes('lang=en-US'), 'I11 切换语言重取同一份文档的另一语种');
  ok(helpDomain.openHelpViewer({ docId: 'user-guide' }) === helpBackdrop, 'I12 已打开时不叠第二个阅读器');
  // Esc 只关最上面这一层:捕获相位处理器停止冒泡,底下的向导不会被顺手当「以后再说」关掉。
  const escHandler = helpDoc.listeners.find(l => l.type === 'keydown' && l.capture === true);
  let propagationStopped = false;
  ok(!!escHandler, 'I13 阅读器在 document 捕获相位自持 Esc(叠层语义)');
  escHandler.handler({ key: 'Escape', stopPropagation: () => { propagationStopped = true; }, preventDefault: () => {} });
  ok(propagationStopped && !helpDoc.body.children.includes(helpBackdrop),
    'I14 Esc 关掉阅读器并阻止冒泡(全局 Esc 不会连带取消底下的向导)');
  ok(helpDoc.listeners.length === 0, 'I15 关闭后摘掉 Esc 监听(不泄漏处理器)');
  // 手册文件缺失(精简包):降级文案仍是应用内的下一步,不是「自己去某个路径打开」。
  const missingDomain = help.createHelpViewerDomain({
    api: async () => ({ ok: false, error: 'help.doc_missing' }), el: fakeEl, t: key => key, toast: () => {},
    getLocale: () => 'zh-CN', renderMarkdownInto: fakeRender, highlightIn: () => {}, doc: helpDoc,
  });
  const missingBackdrop = missingDomain.openHelpViewer({ docId: 'user-guide' });
  await flush();
  await flush();
  ok(findOne(missingBackdrop, 'help-viewer-missing-body') !== null
    && findOne(missingBackdrop, 'help-viewer-missing-body').textContent === 'help.doc.missingBody',
    'I16 手册文件缺失时给应用内解释(help.doc.missingBody),不给路径');
  missingBackdrop.__close();
  ok(help.helpDocRequestPath('admin-guide', 'en-US') === '/api/help/doc?id=admin-guide&lang=en-US',
    'I17 管理员手册同一条通道(白名单第二项)');
  // 正文里的相对链接收口:手册互引 -> 应用内切换;其余相对链接 -> 摘掉 href;跨站 http(s) -> 放行给新标签页。
  ok(JSON.stringify(help.helpDocRefFor('USER-GUIDE_CN.md')) === '{"id":"user-guide","lang":"zh-CN"}'
    && JSON.stringify(help.helpDocRefFor('./ADMIN-GUIDE_EN.md#x')) === '{"id":"admin-guide","lang":"en-US"}'
    && help.helpDocRefFor('../../../SECURITY.md') === null
    && help.helpDocRefFor('') === null,
    'I18 手册互引的磁盘文件名被翻译成应用内 {id,lang}(非手册的相对链接不认领)');
  ok(help.isCrossOriginHref('https://example.com/x', 'http://127.0.0.1:8793/') === true
    && help.isCrossOriginHref('USER-GUIDE_CN.md', 'http://127.0.0.1:8793/') === false
    && help.isCrossOriginHref('http://127.0.0.1:8793/a', 'http://127.0.0.1:8793/') === false,
    'I19 跨站判定:只有真外站算外链(相对链接与同源一律按应用内处理)');
  ok(helpViewerSrc.includes('help-viewer-doclink') && helpViewerSrc.includes('help-viewer-deadlink')
    && /\.help-viewer-doclink\s*\{/.test(cssSrc),
    'I20 正文相对链接不留死链(手册互引变按钮,其余降级为文字)且样式已就位');

  /* ⑦ i18n 四文件 */
  const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const zh = readJson(path.join(PUBLIC, 'locales', 'zh-CN.json'));
  const en = readJson(path.join(PUBLIC, 'locales', 'en-US.json'));
  const docsZh = readJson(path.join(ROOT, 'docs', 'i18n', 'locales', 'zh-CN.json'));
  const docsEn = readJson(path.join(ROOT, 'docs', 'i18n', 'locales', 'en-US.json'));
  const wizardKeys = Object.keys(zh).filter(key => key.startsWith('onboarding.wizard.'));
  ok(wizardKeys.length >= 80, `H1 onboarding.wizard.* 键齐(${wizardKeys.length} 条)`);
  const missing = wizardKeys.filter(key => !(typeof en[key] === 'string' && en[key]) || docsZh[key] !== zh[key] || docsEn[key] !== en[key]);
  ok(missing.length === 0, 'H2 四个 locale 文件逐字一致' + (missing.length ? ' (缺: ' + missing.slice(0, 3).join(', ') + ')' : ''));
  // 源码里引用的每个 onboarding.wizard.* 静态键都必须可解析(动态拼接的键单独枚举)。
  const referenced = new Set([...moduleSrc.matchAll(/'(onboarding\.wizard\.[A-Za-z0-9_.-]+)'/g)].map(m => m[1]));
  for (const mode of mod.ONBOARDING_SAFETY_MODES) { referenced.add('onboarding.wizard.safety.' + mode + '.title'); referenced.add('onboarding.wizard.safety.' + mode + '.description'); }
  for (const id of mod.ONBOARDING_PLAYBOOK_IDS) { referenced.add('onboarding.wizard.done.playbook.' + id); referenced.add('onboarding.wizard.done.playbookHint.' + id); }
  for (const code of ['keyEmpty', 'keyWhitespace', 'keyMasked', 'keyTooShort', 'keyTooLong', 'keyPrefixWarning', 'urlEmpty', 'urlSpace', 'urlScheme']) referenced.add('onboarding.wizard.validate.' + code);
  for (const id of mod.ONBOARDING_STEP_IDS) referenced.add('onboarding.wizard.step.' + id);
  // 剥掉字符串拼接前缀（如 'onboarding.wizard.validate.' + code），只校完整键。
  const unresolved = [...referenced].filter(key => !key.endsWith('.')).filter(key => typeof zh[key] !== 'string');
  // 118a-fix: 阅读器文案键四文件齐;退役的复制路径键必须从四个文件里一起消失。
  const helpDocKeys = [...new Set([...helpViewerSrc.matchAll(/'(help\.doc\.[A-Za-z0-9_.-]+)'/g)].map(m => m[1]))]
    .filter(key => !key.endsWith('.'))
    .concat(['help.doc.open', 'help.doc.lang.zh-CN', 'help.doc.lang.en-US']);
  const helpMissing = helpDocKeys.filter(key => typeof zh[key] !== 'string' || typeof en[key] !== 'string'
    || docsZh[key] !== zh[key] || docsEn[key] !== en[key]);
  ok(helpMissing.length === 0, 'H4 help.doc.* 文案键四文件齐'
    + (helpMissing.length ? ' (缺: ' + helpMissing.slice(0, 3).join(', ') + ')' : ''));
  const retired = ['onboarding.wizard.done.copyPath', 'onboarding.wizard.done.copied', 'onboarding.wizard.done.copyFailed'];
  const stillThere = retired.filter(key => key in zh || key in en || key in docsZh || key in docsEn);
  ok(stillThere.length === 0, 'H5 复制路径相关文案键已从四个 locale 文件里删除'
    + (stillThere.length ? ' (残留: ' + stillThere.join(', ') + ')' : ''));
  ok(!/复制/.test(zh['onboarding.wizard.done.manualHint'] || '') && !/copy/i.test(en['onboarding.wizard.done.manualHint'] || ''),
    'H6 完成页手册提示语不再教用户复制路径');

  // 3.1 走查(P1 披露):那句话指的关闭位置必须与设置页上真实的页签名、分组名逐字一致(改了界面名这里会红,提醒同步改披露)。
  {
    const key = 'onboarding.wizard.safety.stewardDelegation';
    const pointsAt = (catalog) => typeof catalog[key] === 'string' && catalog[key].includes(catalog['settings.steward.tab'])
      && catalog[key].includes(catalog['settings.steward.group.auto']);
    ok(pointsAt(zh) && pointsAt(en), 'H7 安全步的管家代批披露指向设置页真实的「管家」页签与「管家可以自己做的事」分组(中英两份)');
  }
  // 3.1 复核第三轮:智能自动的停问是按命令文字的规则认【常见写法】(先存进变量 / 写成脚本再跑这类认不全,见 SECURITY.md),
  // 卡片上的承诺不能写成「一律」—— 中英两份都要带上限定。
  {
    const key = 'onboarding.wizard.safety.auto.description';
    ok(/常见写法/.test(zh[key] || '') && /不是沙箱/.test(zh[key] || '') && /common forms/.test(en[key] || '') && /not a sandbox/.test(en[key] || ''),
      'H8 智能自动卡片的停问承诺带「常见写法 / 不是沙箱」的限定(中英两份)');
  }
  ok(unresolved.length === 0, 'H3 模块引用的每个向导文案键都能解析' + (unresolved.length ? ' (缺: ' + unresolved.join(', ') + ')' : ''));

  console.log('\nONBOARDING STATIC E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
  process.exit(fail ? 1 : 0);
})().catch(error => {
  console.error('ONBOARDING STATIC E2E: FAIL');
  console.error(error.stack || error);
  process.exit(1);
});
