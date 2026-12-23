#!/usr/bin/env node
'use strict';
// 静态锁(第118波 118d/118g):前端不得再出现「给路径 / 给命令,让用户自己去别处打开」的出口。
//
// 事实源是 §2 的 UX 红线(用户 2026-09-03 拍板):用户不该为完成一件事离开如意。手册在应用内读、
// 文件夹由如意替你打开、日志在应用内看、连接器一键写进配置。本件把这条红线钉在三个面上:
//
//   ① 文案面:app/public/** 的【用户可见文案】(四个 locale 的值 + index.html 的文本/属性 + JS 里的中文串)
//      不得出现「复制路径 / 请打开 / 自行打开 / 手动打开 / copy the path / open it yourself」这类
//      把动作推给用户的说法。注释里可以出现(说明为什么不这么做),所以扫描跳过注释行。
//   ② 行为面:剪贴板写入点必须在白名单里,且每条都写明「复制的是内容,不是路径」的理由;
//      「打开数据目录」不得再把客户端持有的路径串交给 runTool('browser_open'),必须走 /api/open-path 枚举。
//   ③ 接线面:常驻帮助入口(侧栏「帮助」+ 设置页「?」)存在且四项聚合齐备;上下文帮助的锚点文案
//      与两份手册的 `##` 小节标题【逐字相符】(手册改标题而这里没跟着改,门就红)。
//   ④ 118g:MCP 模板卡从「复制走、去别处粘」改成「一键应用到配置」,写入前有变更摘要,
//      「复制 JSON(排错用)」保留为次要动作。
//
// 白名单例外逐条写明理由,见下方 ALLOWED_* 常量。
// 判定行:`COPY PATH GUARD STATIC E2E: ALL PASS`。
const fs = require('fs');
const path = require('path');
const { functionBlock } = require('./lib/source-slice.js');

const ROOT = path.resolve(__dirname, '..');
const WB = path.join(ROOT, 'ruyi-workbench');
const PUBLIC = path.join(WB, 'app', 'public');
const MANUALS = path.join(WB, 'docs', 'manuals');

let fail = 0;
const ok = (condition, label) => { if (condition) console.log('PASS ' + label); else { fail += 1; console.log('FAIL ' + label); } };
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');

const indexHtml = read(PUBLIC, 'index.html');
const appSrc = read(PUBLIC, 'app.js');
const navSrc = read(PUBLIC, 'js', 'navigation-controls.js');
// 117q-B3a(P1-7，30 号文 §4.7)登记：「压缩」整片文案漏 t() 的教训——这四个文件此前不在本守卫
// 任何一张扫描名单里，见下方 ⑤ 节。
const chatStreamSrc = read(PUBLIC, 'js', 'chat-stream-runtime.js');
const workbenchSrc = read(PUBLIC, 'js', 'workbench.js');
const agentRolesSrc = read(PUBLIC, 'js', 'agent-roles.js');
const menuSrc = read(PUBLIC, 'js', 'help-menu.js');
const viewerSrc = read(PUBLIC, 'js', 'help-viewer.js');
const wizardSrc = read(PUBLIC, 'js', 'onboarding-wizard.js');
const sessionSrc = read(PUBLIC, 'js', 'session-experience.js');
const providerSrc = read(PUBLIC, 'js', 'provider-settings.js');
// 架构还债批 3·D:载荷登记断言读打包器运行时遍历的那份数组(build-overlay.js 被 require 时零副作用),
// 不再在打包器源码里找 'app/…' 字面量(表改成派生或换引号就静默失明)。
const overlayPayload = new Set(require(path.join(ROOT, 'ruyi-workbench', 'tools', 'build-overlay.js')).PAYLOAD_FILES);
const onboardingCss = read(PUBLIC, 'css', 'components', 'onboarding.css');
const locales = {
  'zh-CN': readJson(path.join(PUBLIC, 'locales', 'zh-CN.json')),
  'en-US': readJson(path.join(PUBLIC, 'locales', 'en-US.json')),
};
const docsLocales = {
  'zh-CN': readJson(path.join(ROOT, 'docs', 'i18n', 'locales', 'zh-CN.json')),
  'en-US': readJson(path.join(ROOT, 'docs', 'i18n', 'locales', 'en-US.json')),
};

/* ═══════════════ ① 文案面:反模式说法一律不许进用户可见文案 ═══════════════ */

// 「把动作推给用户」的说法。注意只收【指示型】表达:「复制路径」「请打开」「自行打开」「手动打开」等。
// 「粘贴 xxx」不在此列 : 那是用户把东西【交给】如意的输入侧,方向相反(见 ALLOWED_INPUT_SIDE 说明)。
const ANTIPATTERN = [
  /复制路径/,
  /复制上面的路径/,
  /请(自行)?打开(?!始)/,
  /自行打开/,
  /自己打开/,
  /手动打开/,
  /自己去(找|开|打开)/,
  /到.{0,8}目录下(找|打开)/,
  /copy (the )?path/i,
  /open it yourself/i,
  /manually open/i,
  /paste (it|this) into/i,
  /go (and )?(find|open) (the|this) (file|folder)/i,
];

// 白名单例外 : 每条写明理由。命中反模式正则但判定为【允许】的用户可见文案键。
const ALLOWED_COPY_KEYS = Object.freeze({
  // 「复制失败，请手动选择文本复制」:这是【复制内容】失败时的兜底提示,与路径无关,
  // 而且用户本来就在复制内容(代码/消息/日志),不是被打发去别处开文件。
  'toast.copyFail': '复制内容失败的兜底提示,与路径无关',
});

// 输入侧说法(用户把路径【交给】如意)。这些不是「出口」,方向相反,一律允许并在此登记。
const ALLOWED_INPUT_SIDE = Object.freeze({
  'workspace.pastePath': '工作文件夹选择器的兜底输入框;主力动作是旁边的「浏览文件夹…」原生选择器',
  'workspace.favorites.empty': '同上,空态提示指向同一个选择器',
  'skills.playbook.filePlaceholder': 'Playbook 输入框的 placeholder,用户把路径交给如意',
  'skills.playbook.folderPlaceholder': '同上',
  'toast.dragPathLost': '拖放拿不到深层路径时的输入侧兜底,旁边就是原生选择器',
  'onboarding.wizard.provider.apiKeyPlaceholder': '密钥输入框,与路径无关',
  'onboarding.wizard.validate.keyMasked': '密钥校验提示,与路径无关',
  'onboarding.wizard.validate.keyTooLong': '同上',
  'onboarding.wizard.validate.keyWhitespace': '同上',
  'onboarding.wizard.validate.keyPrefixWarning': '同上',
  'onboarding.wizard.validate.keyTooShort': '同上',
  'onboarding.wizard.engine.hint': '同上',
});

// 「如意替用户打开」的真动作文案。§2 明确允许:是应用替你做,不是让你自己去做。
const ALLOWED_REAL_ACTIONS = Object.freeze({
  'file.reveal': 'POST /api/file/reveal:如意替用户在资源管理器里定位文件',
  // 121-K1：交办台收活台那一条（previewShell.finishArtifactExpand）随它退役，键已删除，白名单一并清。
  'palette.openDataDirectory': '命令面板项,走 /api/open-path 枚举通道由服务端打开',
  'settings.advanced.openDataDirectory': '高级页按钮,同上',
  'help.menu.openDataDir': '帮助菜单项,同上',
  'help.menu.openLogsDir': '帮助菜单项,同上',
});

const localeHits = [];
for (const [lang, catalog] of Object.entries(locales)) {
  for (const [key, value] of Object.entries(catalog)) {
    if (typeof value !== 'string') continue;
    if (ALLOWED_COPY_KEYS[key] || ALLOWED_INPUT_SIDE[key] || ALLOWED_REAL_ACTIONS[key]) continue;
    if (ANTIPATTERN.some(re => re.test(value))) localeHits.push(`${lang} ${key} = ${value}`);
  }
}
ok(localeHits.length === 0, '① 四个 locale 的用户可见文案零「自己去打开」出口' + (localeHits.length ? ' -- ' + localeHits.join(' | ') : ''));

// index.html 的可见文本与属性(跳过注释行:注释里说明「为什么不这么做」是允许的)。
const htmlHits = indexHtml.split(/\r?\n/)
  .filter(line => !line.trim().startsWith('<!--'))
  .filter(line => ANTIPATTERN.some(re => re.test(line)));
ok(htmlHits.length === 0, '① index.html 零「自己去打开」出口' + (htmlHits.length ? ' -- ' + htmlHits.join(' | ') : ''));

// public/js/**/*.js 与 app.js 的【代码行】(跳过 // 与 /* */ 行注释)。
function codeLines(src) {
  return src.split(/\r?\n/).filter(line => {
    const trimmed = line.trim();
    return trimmed && !trimmed.startsWith('//') && !trimmed.startsWith('*') && !trimmed.startsWith('/*');
  });
}
const jsDir = path.join(PUBLIC, 'js');
const jsFiles = ['app.js', ...fs.readdirSync(jsDir).filter(n => n.endsWith('.js')).map(n => path.join('js', n))];
const jsHits = [];
for (const rel of jsFiles) {
  for (const line of codeLines(read(PUBLIC, rel))) {
    if (ANTIPATTERN.some(re => re.test(line))) jsHits.push(`${rel}: ${line.trim().slice(0, 110)}`);
  }
}
ok(jsHits.length === 0, `① public/**/*.js 的代码行零「自己去打开」出口(扫了 ${jsFiles.length} 个文件)` + (jsHits.length ? ' -- ' + jsHits.join(' | ') : ''));

/* ═══════════════ ② 行为面:剪贴板白名单 + 打开目录必须走枚举 ═══════════════ */

// 剪贴板写入白名单 : 每条写明「复制的是内容,不是路径」。
const ALLOWED_CLIPBOARD = Object.freeze({
  'external-bot-setup.js': '显式管理用途：仅复制平台协议相对HTTP回调地址与短时配对能力挑战；不是一般会话外发许可，不能用本机状态冒充外部验证。',
  'disclosure-source.js': '共享ClipboardItem activation reservation；仅接收宿主proof核验副本或固定安全摘要，未知来源须宿主核验OFF且不还原任何引用。',
  'provider-settings.js': '118g 后是「复制 JSON(排错用)」次要动作:复制的是模板内容,主动作已改为一键应用',
});
const clipboardFiles = fs.readdirSync(jsDir)
  .filter(n => n.endsWith('.js'))
  .filter(n => /(navigator\s*&&\s*globalThis\.navigator\.clipboard|navigator\??\.clipboard|clipboard\.writeText)/.test(read(jsDir, n)));
const clipboardUnexpected = clipboardFiles.filter(n => !ALLOWED_CLIPBOARD[n]);
const clipboardStale = Object.keys(ALLOWED_CLIPBOARD).filter(n => !clipboardFiles.includes(n));
ok(clipboardUnexpected.length === 0 && clipboardStale.length === 0,
  `② 剪贴板写入只在白名单 ${Object.keys(ALLOWED_CLIPBOARD).length} 处(${clipboardFiles.join(', ')})` + (clipboardUnexpected.length ? ' -- 未登记: ' + clipboardUnexpected.join(', ') : ''));
const copyPrimitives = read(PUBLIC, 'js', 'chat-render-primitives.js'), copyPolicy = read(PUBLIC, 'js', 'privacy-export.js');
ok(!/navigator\??\.clipboard/.test(copyPrimitives) && ['block', 'pre', 'copy'].every(node => copyPrimitives.includes(`copyDisclosure(${node},`))
  && copyPolicy.includes('if (!intent.knownUsableOff)') && copyPolicy.includes('privacyPolicyRecoveryRequiredV1 !== true')
  && copyPolicy.includes("kind: 'clipboard-local'") && copyPolicy.includes('expectedTextHash')
  && copyPolicy.includes('await validatedCopy(request,') && copyPolicy.includes('expectedMessageHash'),
  '② 消息/代码/工具统一经来源与proof验证；未知来源OFF也须宿主proof，暂停OFF不能复制原文');
const bootCopySource = read(PUBLIC, 'js', 'boot-failure.js');
// HyperLink uses the shared activation reservation. Only a bound master
// reference or a local summary of verified counts may reach that reservation.
const hyperlinkControls = read(jsDir, 'hyperlink-controls.js');
const hyperlinkWrite = functionBlock(hyperlinkControls, 'projectCopyButton');
const hyperlinkCopy = functionBlock(read(jsDir, 'hyperlink-brief-model.js'), 'projectCopyText');
const hyperlinkModules = fs.readdirSync(jsDir).filter(n => /^hyperlink-.*\.js$/.test(n));
const hyperlinkSites = hyperlinkModules.flatMap(n => [...read(jsDir,n).matchAll(/\bbeginClipboardWrite\s*\(/g)].map(() => n));
ok(hyperlinkSites.length===1 && hyperlinkSites[0]==='hyperlink-controls.js' &&
  hyperlinkWrite.includes('const safe=projectCopyText(source,text)') && hyperlinkWrite.includes('if (!safe)') &&
  hyperlinkWrite.includes("clipboard.resolve(new Blob([safe],{type:'text/plain'}))") &&
  hyperlinkWrite.includes('if (!active() || projectCopyText(source,text)!==safe) return') &&
  hyperlinkWrite.includes('field.readOnly=true') && hyperlinkWrite.includes('field.value=safe') &&
  !/navigator|writeText|textContent|innerText|innerHTML/.test(hyperlinkWrite) &&
  (hyperlinkWrite.match(/\.resolve\(/g)||[]).length===1 && (hyperlinkWrite.match(/\.value\s*=/g)||[]).length===1,
  '② HyperLink 仅在当前视图允许复制，单次纯文本写入和被拒后的只读内容必须来自同一安全投影');
ok(hyperlinkCopy.includes("source?.kind==='ref'") && hyperlinkCopy.includes('validClip(clip)') &&
  hyperlinkCopy.includes('clip.ref===source.ref && clip.sha256===source.sha256?clip.ref:null') &&
  hyperlinkCopy.includes("source?.kind!=='brief'") && hyperlinkCopy.includes('checkedBrief(data,request)') &&
  hyperlinkCopy.includes('activities.includes(request?.activity)') && hyperlinkCopy.includes('reasonCodes.includes(r)') &&
  !/\.query|\.path|\.next|\.arguments|\.criteria|\.tags|\.prompt|\.briefId|\.value|innerText|textContent|JSON\.stringify/.test(hyperlinkCopy),
  '② HyperLink 只复制绑定的主动作引用，或经校验的预检用量与本地固定说明，拒绝路径、工具输入及用户原文');
ok(!/writeText|selectNodeContents|knownOff|privacyState/.test(bootCopySource) && bootCopySource.includes('safeBootDiagText(err)') && bootCopySource.includes('beginClipboardWrite()'),
  '② 启动诊断按钮一律固定安全摘要，无原文复制或自动选择回退');
// This narrow exception cannot expand into copying passwords, files, commands or arbitrary form values.
const botSetupSrc = read(PUBLIC, 'js', 'external-bot-setup.js');
const botSetupCopy = functionBlock(botSetupSrc, 'copy');
const botCopyArgs = [...botSetupSrc.matchAll(/\bcopy\(([^)]*)\)/g)].map(match => match[1].trim());
ok(botSetupCopy.length > 0 && JSON.stringify(botCopyArgs) === JSON.stringify(['value', 'connection.callbackPath', 'pairing.code'])
  && (botSetupSrc.match(/clipboard\??\.writeText\(/g) || []).length === 1
  && /clipboard\??\.writeText\(value\)/.test(botSetupCopy)
  && !/(passwords|credentials|\.value|body|localStorage|sessionStorage|filePath|absolutePath)/i.test(botSetupCopy),
  '② 机器人复制例外严格限于服务端回调地址与配对挑战；秘密、文件路径、命令和表单内容无剪贴板出口');
const botSetupSnapshot = functionBlock(read(WB, 'app', 'src', '13w-external-bots.js'), 'externalBotSetupSnapshot');
ok(botSetupSnapshot.includes("callbackPath: '/api/external-bots/callback/' + connection.platform + '?connectionId=' + encodeURIComponent(connection.id)"),
  '② 机器人回调复制来源固定为平台协议相对HTTP地址，不能替换成本机文件路径');
ok(!/clipboard/i.test(wizardSrc) && !/clipboard/i.test(viewerSrc),
  '② 向导与手册阅读器仍然零剪贴板(118a-fix 的红线不回潮)');

// 「打开数据目录」不得再把客户端持有的路径串交给 runTool。
ok(!/runTool\('browser_open', \{ url: dr \}\)/.test(appSrc) && !/runTool\('browser_open', \{ url: dr \}\)/.test(navSrc),
  "② 「打开数据目录」不再走 runTool('browser_open', {url: dataRoot})");
ok(navSrc.includes("helpMenu.openWorkbenchFolder('data')") && menuSrc.includes("api('/api/open-path'"),
  '② 改走 /api/open-path 枚举通道(前端不再经手绝对路径)');
ok(menuSrc.includes("export const HELP_OPEN_TARGETS = Object.freeze(['data', 'logs', 'workspace', 'manuals'])")
  && /if \(!HELP_OPEN_TARGETS\.includes\(name\)\) return '';/.test(menuSrc),
  '② 前端也只发四个枚举 key,枚举外连请求都不发');
ok(!/openPathRequestBody\([^)]*path/.test(menuSrc) && !/body: JSON\.stringify\(\{[^}]*path:/.test(menuSrc),
  '② 请求体里没有任何 path 字段(服务端也不接受)');

/* ═══════════════ ③ 接线面:常驻帮助入口 + 四项聚合 ═══════════════ */

ok(/id="helpMenuBtn"[^>]*aria-haspopup="menu"/.test(indexHtml) && indexHtml.includes('data-i18n="help.menu.title"'),
  '③ 侧栏有常驻「帮助」入口 #helpMenuBtn(aria-haspopup=menu)');
const tabsBlock = indexHtml.slice(indexHtml.indexOf('id="settingsTabs"'), indexHtml.indexOf('id="stab-basic"'));
ok(/id="settingsHelpBtn"/.test(tabsBlock) && !/id="settingsHelpBtn"[^>]*data-stab/.test(tabsBlock),
  '③ 设置页签排尾有「?」#settingsHelpBtn,且不带 data-stab(不参与页签切换)');
ok(appSrc.includes("querySelectorAll('#settingsTabs button[data-stab]')")
  && navSrc.includes("querySelectorAll('#settingsTabs button[data-stab]')"),
  '③ 页签接线与 active 切换都只认 [data-stab],不会把「?」当成页签');
ok(navSrc.includes("from './help-menu.js'") && navSrc.includes("from './help-viewer.js'") && navSrc.includes("from './onboarding-wizard.js'")
  && navSrc.includes('createHelpMenuDomain({') && navSrc.includes('openSharedHelpDoc(options)') && navSrc.includes('openSharedOnboarding()'),
  '③ 帮助菜单复用手册阅读器与向导的共用实例(不另造第二个)');
ok(wizardSrc.includes('export function registerOnboardingWizard(') && wizardSrc.includes('export function openSharedOnboarding(')
  && sessionSrc.includes('registerOnboardingWizard(createOnboardingWizardDomain({'),
  '③ 向导共用实例登记处与 help-viewer 的 registerHelpViewer 同一口径');
ok(navSrc.includes('function initHelpEntries()') && navSrc.includes("$('helpMenuBtn')") && navSrc.includes("$('settingsHelpBtn')")
  && navSrc.includes("$('openDataDirBtn')") && appSrc.includes('initHelpEntries();'),
  '③ 三个入口在 initHelpEntries() 里一次接线,组合根只加一行');

// 四项聚合:使用手册 / 管理员手册 / 重新打开引导 / 看日志 + 打开数据目录。
const MENU_ITEM_IDS = ['user-guide', 'admin-guide', 'reopen-wizard', 'view-logs', 'open-data-dir'];
ok(MENU_ITEM_IDS.every(id => menuSrc.includes(`id: '${id}'`)),
  `③ 帮助菜单聚合五个真动作条目(${MENU_ITEM_IDS.join(' / ')})`);
ok(menuSrc.includes("openHelpDoc({ docId: 'user-guide' })") && menuSrc.includes("openHelpDoc({ docId: 'admin-guide' })"),
  '③ 管理员手册终于有了 UI 入口(118a-fix 打通通道但没有按钮)');
ok(menuSrc.includes("api(logTailRequestPath(select.value))") && menuSrc.includes("openWorkbenchFolder('logs')")
  && menuSrc.includes("t('privacy.copy.latestLogs')") && menuSrc.includes("kind: 'log-tail-copy'")
  && !/expectedFile|expectedText/.test(menuSrc),
  '③ 日志面板三件套:应用内看内容 + 宿主核验最新尾部副本 + 打开日志目录(真动作)');
ok(!/\.innerHTML\s*=|insertAdjacentHTML|document\.write/.test(menuSrc), '③ help-menu.js 零 innerHTML');
ok(!/^import\s/m.test(menuSrc), '③ help-menu.js 零 import(壳无关工厂,环境依赖全注入)');
ok(overlayPayload.has('app/public/js/help-menu.js'), '③ overlay 离线载荷登记 help-menu.js');
ok(onboardingCss.includes('.help-menu-item') && onboardingCss.includes('.settings-tab-help') && onboardingCss.includes('.help-logs-pre')
  && onboardingCss.includes('@media (max-width: 520px)'),
  '③ 118d 样式落在已注册的 onboarding.css 层内(含窄屏收敛),不新开样式表');

/* ═══════════════ ③b 上下文帮助锚点 vs 手册 ## 标题逐字比对 ═══════════════ */

const stabIds = [...tabsBlock.matchAll(/data-stab="([a-z-]+)"/g)].map(m => m[1]);
const anchorTable = menuSrc.slice(menuSrc.indexOf('SETTINGS_TAB_HELP_ANCHORS = Object.freeze({'), menuSrc.indexOf('});', menuSrc.indexOf('SETTINGS_TAB_HELP_ANCHORS')));
const mappedTabs = [...anchorTable.matchAll(/^\s{2}([a-z-]+):\s*'([\w.]+)',$/gm)].map(m => [m[1], m[2]]);
const mappedNames = mappedTabs.map(([name]) => name);
ok(stabIds.length > 0 && stabIds.every(id => mappedNames.includes(id)),
  `③b 设置页每个页签都有锚点映射(${stabIds.length} 个页签: ${stabIds.join(', ')})`);

const headings = lang => read(MANUALS, lang === 'zh-CN' ? 'USER-GUIDE_CN.md' : 'USER-GUIDE_EN.md')
  .split(/\r?\n/).filter(l => /^##\s+\S/.test(l)).map(l => l.replace(/^##\s+/, '').trim());
const anchorKeys = [...new Set(mappedTabs.map(([, key]) => key))];
const anchorProblems = [];
for (const key of anchorKeys) {
  for (const lang of ['zh-CN', 'en-US']) {
    const value = locales[lang][key];
    if (typeof value !== 'string') { anchorProblems.push(`${lang} 缺键 ${key}`); continue; }
    if (docsLocales[lang][key] !== value) { anchorProblems.push(`${lang} ${key} 与 docs/i18n 不一致`); continue; }
    if (!headings(lang).includes(value)) anchorProblems.push(`${lang} ${key}="${value}" 不是手册的 ## 标题`);
  }
}
ok(anchorProblems.length === 0,
  `③b 锚点文案(${anchorKeys.join(', ')})与两份手册的 ## 标题逐字相符` + (anchorProblems.length ? ' -- ' + anchorProblems.join(' | ') : ''));
ok(menuSrc.includes("openHelpDoc({ docId: 'user-guide', anchor: t(helpAnchorKeyForTab(tab)) })"),
  '③b 「?」打开的是手册对应小节(anchor 取自映射表的文案键,不是硬编码标题)');

/* ═══════════════ ④ 118g:MCP 模板卡改成一键应用 ═══════════════ */

const tplStart = providerSrc.indexOf('function showMcpTemplateModal(');
const tplBlock = tplStart >= 0 ? providerSrc.slice(tplStart, providerSrc.indexOf('\n}\n', tplStart)) : '';
ok(!!tplBlock && tplBlock.includes("t('mcp.apply.apply')") && tplBlock.includes("api('/api/mcp/import-config/apply'"),
  '④ MCP 模板卡的主动作是「一键应用到配置」,走 import-config/apply 写入路径');
ok(tplBlock.includes("t('mcp.apply.willAdd'") && tplBlock.includes("t('mcp.apply.willOverwrite'") && tplBlock.includes('syncSummary()'),
  '④ 写入前原位展示变更摘要(新增 / 覆盖了哪个连接器),跟着 id 实时更新');
ok(tplBlock.includes("toast(t('mcp.apply.done'") && tplBlock.includes('await refreshStatus()') && tplBlock.includes("t('mcp.apply.failed'"),
  '④ 成功 toast + 刷新列表,失败给人话');
ok(tplBlock.includes("t('mcp.apply.copyJson')") && !tplBlock.includes("t('common.copy')"),
  '④ 「复制」降级为次要动作并改名「复制 JSON(排错用)」');
ok(!/setTimeout\(\(\) => \{ copyBtn\.textContent = '复制'; \}/.test(providerSrc),
  '④ 复制按钮不再回填硬编码中文「复制」(旧写法绕过了 i18n)');
// 真机走查发现的两处:错误信封与失败原因。normalizeApiErrorPayload 把服务端人话包成结构化信封,
// 直接插值印 [object Object];而 apply 失败时真正有用的是 skipped[0].reason(例如「已达上限(10)」)。
ok(providerSrc.includes('function mcpErrText(error)') && providerSrc.includes("error.code === 'api.request_failed' && error.message")
  && !/showMcpTemplateModal\(r\.error \|\| /.test(providerSrc),
  '④ MCP 导入错误走 mcpErrText 取人话(不再 [object Object],也不被兜底 code 翻成泛泛的「请求失败」)');
ok(tplBlock.includes('const skipReason = r && Array.isArray(r.skipped)') && tplBlock.includes('skipReason ||'),
  '④ 应用失败优先显示 skipped[0].reason(那句才说明为什么没写进去)');
ok(menuSrc.includes("classList.add('help-logs-modal')") && onboardingCss.includes('.modal.help-logs-modal'),
  '④ 日志面板是实底面板(浮层玻璃档会把背后的文字透上来,密排等宽日志读不下去)');
for (const lang of ['zh-CN', 'en-US']) {
  const hint = locales[lang]['mcp.createManifestHint'] || '';
  ok(!/创建一个|再重新导入|Create a ruyi-mcp\.json/.test(hint) && hint.length > 0,
    `④ ${lang} 的 mcp.createManifestHint 不再教用户去建文件: ${hint.slice(0, 40)}…`);
}
const applyKeys = ['mcp.apply.apply', 'mcp.apply.copyJson', 'mcp.apply.willAdd', 'mcp.apply.willOverwrite',
  'mcp.apply.needFields', 'mcp.apply.done', 'mcp.apply.failed', 'mcp.apply.id', 'mcp.apply.label',
  'mcp.apply.command', 'mcp.apply.args', 'mcp.apply.cwd'];
const applyMissing = applyKeys.filter(k => ['zh-CN', 'en-US'].some(l => !locales[l][k] || docsLocales[l][k] !== locales[l][k]));
ok(applyMissing.length === 0, `④ ${applyKeys.length} 条 mcp.apply.* 键在四个 locale 齐备且逐字一致` + (applyMissing.length ? ' -- 缺: ' + applyMissing.join(', ') : ''));

const helpKeys = ['help.menu.title', 'help.menu.userGuide', 'help.menu.adminGuide', 'help.menu.viewLogs',
  'help.menu.openDataDir', 'help.menu.openLogsDir', 'help.logs.title', 'help.logs.hint', 'help.logs.copyAll',
  'help.logs.lines', 'help.logs.loading', 'help.logs.empty', 'help.logs.none', 'help.logs.loadFailed', 'help.logs.readFailed',
  'help.logs.fileLabel', 'help.open.ok', 'help.open.failed', 'help.open.unknownTarget', 'help.tabHelp'];
const helpMissing = helpKeys.filter(k => ['zh-CN', 'en-US'].some(l => !locales[l][k] || docsLocales[l][k] !== locales[l][k]));
ok(helpMissing.length === 0, `④ ${helpKeys.length} 条 help.menu/logs/open/tabHelp 键在四个 locale 齐备且逐字一致` + (helpMissing.length ? ' -- 缺: ' + helpMissing.join(', ') : ''));

/* ═══════════════ ⑤ 117q-B3a(30 号文 §4.7)：压缩文案漏 t() 的硬编码中文回归锁 ═══════════════ */
// 教训：「压缩」整片文案一半走了 t()、另一半是硬编码中文字面量，英文界面下用户先看到英文字符串，
// 一有进度事件又被中文覆盖。①的 ANTIPATTERN 扫描只认「自己去打开」这一类【说法】，不认「压根没走
// i18n」这一类【缺陷】——这四个文件此前不在任何判「硬编码中文」的名单里。本节新增（纯新增，不改
// 既有 ①～④ 任何判据）：剥注释后逐行找中文字符——本仓所有标识符都是 ASCII，t('key') 的 key 也是
// ASCII 点号路径，翻译文案只活在四份 locale.json 里，所以「代码行里出现中文字符」本身就等价于
// 「这段文案没走 catalog」，不需要更复杂的 AST 判断。
//
// 纳入后确实扫出本刀 P1-7 范围外的既有硬编码中文（下方按行号登记，逐条写了不改的理由）——不在本
// 刀顺手全改，会让「apiRaw 重放 + 压缩文案 i18n」这两件事失焦；清单已经列进 117q-B3a 的验收报告，
// 由另一刀专门清。
const stripCjkScanComments = source => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const CJK_CODE_RE = /[一-龥]/;
function cjkCodeLineNumbers(source) {
  return stripCjkScanComments(source).split(/\r?\n/)
    .map((line, index) => ({ line: index + 1, text: line.trim() }))
    .filter(entry => CJK_CODE_RE.test(entry.text));
}
// 白名单：117q-B3a 走查时扫出的既有硬编码中文，逐条登记理由。键是文件名，值是「行号 -> 理由」。
// 「行号」按剥注释后的原始行号数（不删行，只清空注释内容，行号与源文件一一对应）。
const ALLOWED_CJK_CODE = Object.freeze({
  'chat-stream-runtime.js': {
    // 124 走查（`589cdb1`，用户 2026-09-14）：本文件在 :325 之前与 :1051 一带共插入 10 行 ——
    // 下面十条登记行号整体 +10（逐行 byte 比对过：与位移前的 325/1051/1365/1399/1409/1436/1440/
    // 1465/1498/1499 逐字相同，是位移不是新增，同 117s-G 那次 +41 与 navigation-controls 那次 +63 的先例）。
    // 124 真机 bug（用户 2026-09-15「回合结束后新发送东西，却显示插话且插话失败」）：回合末的 finally 与 steerPrompt
    // 两处共插入 26 行 —— 下面九条登记行号整体 +26（已逐行 byte 比对：与位移前的
    // 1061/1375/1409/1419/1446/1450/1475/1508/1509 逐字相同，是位移不是新增）。335 在插入点之前，不动。
    // 125-P2(缓存徽标):本文件在 :96 一带插了 3 行(注入口)、在 :1210 一带插了 3 行(tool_result 里那一行
    // 补渲染)—— 于是 335／1087 整体 +3,1401 之后整体 +6。**逐行 byte 比对过**(与位移前的
    // 335/1087/1401/1435/1445/1472/1476/1501/1534/1535 逐字相同,是位移不是新增),同上面两次先例。
    // 134（后台推送/插话分档）：本文件在 :386 一带插了 15 行（steerDeliveryMode 下拉）、在 :846 一带净 +2 行
    // （steerPrompt 取 mode）—— 下面九条登记行号整体 +17（逐行 byte 比对过：与位移前的
    // 1090/1407/1441/1451/1478/1482/1507/1540/1541 逐字相同，是位移不是新增，同上面各次先例）。
    // 135（等你处理队列）：本文件在 :338 之前共插入 14 行（settlePrompt 注入口、后台线程权限入队、重放前先记已决），
    // 在 :1400 一带又各插 1 行（question_answer / permission_decision 出队）—— 前两条 +14、其后八条 +16。
    // 逐行 byte 比对过（与位移前的 338/1107/1424/1458/1468/1495/1499/1524/1557/1558 逐字相同，是位移不是新增）。
    // 代理模式 v2（2026-09-24，W1）：本文件在 :1200 一带插 1 行（带 subagentId 又没子卡的 tool_use 不画到顶层）、在 :1361
    // 一带插 9 行（compact 分支先判 subagentId）、在 :1531 一带插 6 行（后台节点子卡样式）—— 1440/1474/1484/1511/1515 各 +10，
    // 1540/1573/1574 各 +16（逐行 byte 比对过：内容仍是原来那几处「已按你的补充意见继续」/正则词表/「生成中」/「依赖」/
    // 「执行中…」/「重试中」/「后台执行中」/「✓ 完成」，是位移不是新增，同上面各次先例）。352/1121 在插入点之前，不动。
    // U14（英文 UI 走查）：本文件在 :401 一带净插 7 行（updateSendBtn 里把 steerDeliveryMode 的
    // aria-label/option 文案挪出「只建一次」分支，加了几行头注解释为什么——见该函数头注）——352 在插入点
    // 之前不动，其余九条整体 +7（逐行 byte 比对过：与位移前的 1121/1450/1484/1494/1521/1525/1556/
    // 1589/1590 逐字相同，是位移不是新增，同上面各次先例）。
    // 前端架构债第一批（i18n 收口）：上面登记的九处子代理卡／进程状态／调试回显／补充意见文案已全部改走 t()
    // （status.processState、chat.subagent.*、chat.meta.modelPermission、chat.planNoteContinued），登记随之撤掉；
    // 只剩下面这一条正则词表（它匹配的是 SSE 文本，不是渲染给用户的文案）。行号未动（改动都在原行内）。
    // ENGINEERING-SPEC §11.1（前端 Agent CLI 登记表）：工厂 deps 解构里在 :50 一带插 2 行（agentCliMeta 注入口 + 头注）
    // —— 这一条 1491 → 1493（逐行 byte 比对过：与位移前的 1491 逐字相同，是位移不是新增，同上面各次先例）。
    // 前端 bug 扫查批（2026-09-29）：本文件在 :265 一带插 disposeLive（切回重建实时壳前停旧壳计时器）、在 :480 一带
    // 给压缩指示条加「流内起的不挂超时」选项、compactContext 加插话/排队门、sendPrompt 回合末与 catch 各补一处
    // 「按当前会话/当前壳」—— 这一条 1493 → 1532（逐行 byte 比对过：与位移前的 1493 逐字相同，是位移不是新增）。
    // 长回复 / 思维链分块(sealTextTailChunk,前面加了 21 行)—— 1532 → 1553,同一行原样位移。
    // 回合收尾增量取(perf):sendPrompt 回合末那一发与 catch 里那一发各多一行(注释 / 链式 .then 换行)—— 1553 → 1555,
    // 逐行 byte 比对过(与位移前的 1553 逐字相同,是位移不是新增)。
    // 回合起点 session 事件增量(perf round 4 S3):发送前记 knownMessages 5 行、session 事件分支展开 8 行 —— 1555 → 1569,同一行原样位移。
    // review 跟进:rememberTurnLine / surfaceBackgroundQuestion 先按子串筛再解析(+4 行)—— 1569 → 1573,同一行原样位移。
    // 全仓走查修复(回合收尾只收拾自己、中止后装回会话、重放不重复副作用、await 后再判会话)共 +24 行 —— 1573 → 1597,同一行原样位移。
    // 前端走查第一波·聊天区(W1-chat):计划卡收尾 / 发送前置互斥 / 回放工具耗时 / plan_decision 收卡等共 +48 行(都在这一行之前)——
    // 1597 → 1645,同一行原样位移(逐行 byte 比对过:仍是那条 SSE 词表正则,是位移不是新增)。
    // 子代理事件不再切碎父回合的思考块(2026-10):isThinkingNarrativeBoundary 头上多 1 行注释(其余改动都在原行内:同一行里加判据,不增删行)——
    // 1645 → 1646,同一行原样位移(逐行 byte 比对过:仍是那条 SSE 词表正则,是位移不是新增)。
    // 会话选择/插话竞态修复：同一条 SSE 词表原样位移 1646 → 1666，未新增中文文案。
    // 执行身份接线：同一正则词表逐字位移 1666 → 1689，未新增中文文案。
    // 图片插话附件接线：同一正则词表逐字位移 1689 → 1711，未新增中文文案。
    // 同一 SSE 正则词表逐字位移 1720 → 1722；HEAD 源码已有该位移，未新增中文文案。
    // 3.1 预览检查点（ce9b329d）在此行之前净增 5 行 —— 1722 → 1727（逐行 byte 比对过：与 1b94cfc6 的 1722 逐字相同，
    // 全文件该词表仅此一处，是位移不是新增）。151 号文阶段 0 门禁复绿。
    // 150 号文 S1/S11：记忆回执多分两支（语义不可用、stale 重算，都走 t()），在此行之前净增 2 行 —— 1727 → 1729，是位移不是新增。
    // 发送前等待技能保存增加 8 行，SSE 词表原样从 1753 移至 1761。
    // 3.1 收尾走查：失败文案收进错误卡、停止说明等在此行之前净增 19 行 —— 1769 → 1788，是位移。
    248:'正则字面量（认出服务端写进正文的「[X 请求失败] …」那一段，好从气泡里收走、只在错误卡上说一遍），不是渲染给用户的文案',
    // 新建线程时交给旧线程的话不跟过去（announceComposerTaken）在此行之前加 3 行 —— 1788 → 1791，是位移。
    // 「新建」后立刻回车那次修复加 5 行、停止 / 压缩先问屏幕上是哪条线程加 2 行 —— 1791 → 1798，是位移（上一条 247 → 248 同此）。
    1798:'正则字面量（匹配 SSE 文本用的「后台/异步/代理/任务/已启动/运行中」词表），不是渲染给用户的文案，不受本锁约束',
  },
  // 前端架构债第一批：节点 aria-label／判定／置信度／依赖四处已改走 t()（workflow.node.ariaLabel、
  // workflow.detail.verdict、workflow.meta.confidence、workflow.node.dependsOn），白名单清空。
  'workbench.js': {},
  'agent-roles.js': {},
  // 前端架构债第一批：ctx-pop 用量行的两处（渲染点与 Kimi 状态刷新点）已改走 t('ctx.pop.usage')／
  // t('ctx.pop.usageUnknown')，白名单清空（此前的行号位移史见 git log）。
  'navigation-controls.js': {},
});
// 前端架构债第一批（i18n 收口）新增扫描面（纯新增，白名单一律为空）：本批把这些文件里剩下的硬编码中文
// 全部改走 t()／tCount()，这里把它们也纳入「代码行零中文」的门，防止回潮。
const CJK_CLEANED_FILES = ['agent-workflows.js', 'artifact-changes.js', 'chat-render-primitives.js',
  'chat-static-renderer.js', 'session-experience.js', 'settings-operations.js', 'usage-dashboard.js',
  'steward-settings.js', 'turn-activity.js'];
const CJK_SCAN_TARGETS = [
  ['chat-stream-runtime.js', chatStreamSrc],
  ['workbench.js', workbenchSrc],
  ['agent-roles.js', agentRolesSrc],
  ['navigation-controls.js', navSrc],
  ...CJK_CLEANED_FILES.map(name => [name, read(PUBLIC, 'js', name)]),
  ['app.js', appSrc],
];
for (const [name, source] of CJK_SCAN_TARGETS) {
  const allowed = ALLOWED_CJK_CODE[name] || {};
  const hits = cjkCodeLineNumbers(source);
  const unexpected = hits.filter(hit => !(hit.line in allowed));
  ok(unexpected.length === 0,
    `⑤ ${name} 的硬编码中文只剩白名单登记的既有项，零新增` +
    (unexpected.length ? ' -- 新增未登记: ' + unexpected.map(h => `${h.line}: ${h.text.slice(0, 80)}`).join(' | ') : ''));
}
// 白名单本身不许悄悄膨胀成藏污纳垢的地方：登记的每一行必须真的还命中中文，且必须是刚才那三个
// 「本刀已修」的文件之外的行——否则白名单会在没人注意的情况下越攒越旧，失去「登记，待另刀」的意义。
const staleAllowlist = [];
for (const [name, source] of CJK_SCAN_TARGETS) {
  const allowed = ALLOWED_CJK_CODE[name] || {};
  const hitLines = new Set(cjkCodeLineNumbers(source).map(h => h.line));
  for (const lineNo of Object.keys(allowed)) {
    if (!hitLines.has(Number(lineNo))) staleAllowlist.push(`${name}:${lineNo}`);
  }
}
ok(staleAllowlist.length === 0,
  '⑤ 白名单零陈旧登记（每一条都对应当前源码里真实存在的中文命中，不是摆设）' +
  (staleAllowlist.length ? ' -- 已不命中，该从白名单删掉: ' + staleAllowlist.join(', ') : ''));
// 本刀实际修掉的四处不许再出现在白名单里——防止「白名单反手把自己刚修的 bug 又豁免回来」这种
// 悄悄回潮。
const p17FixedLines = {
  'chat-stream-runtime.js': [1311, 1315, 1316, 1320, 1334],   // 技能预检 +8 行，逐行核对内容不变。117s-G 在 :529/:537 前后插了 41 行,登记行整体 +41;124 走查(`589cdb1`)再 +10;代理模式 v2 在 :1200 一带再 +1 —— 三次都逐行 byte 比对过
  'workbench.js': [462, 465],
  'agent-roles.js': [45],
  'navigation-controls.js': [513, 515, 516, 539, 541, 543, 545, 546, 554],   // 124 走查：本波在它们之前插入 63 行 —— 九条各 +63（逐行 byte 比对过，内容未变；上一档 M1-b 续的 +10 已含在旧数里）
};
const reintroduced = [];
for (const [name] of CJK_SCAN_TARGETS) {
  const allowed = ALLOWED_CJK_CODE[name] || {};
  for (const lineNo of p17FixedLines[name] || []) {
    if (lineNo in allowed) reintroduced.push(`${name}:${lineNo}`);
  }
}
ok(reintroduced.length === 0,
  '⑤ P1-7 本刀已修的行号零一个出现在白名单里（不许用白名单把刚修的 bug 豁免回来）' +
  (reintroduced.length ? ' -- 违规: ' + reintroduced.join(', ') : ''));

console.log('\nCOPY PATH GUARD STATIC E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
process.exit(fail ? 1 : 0);
