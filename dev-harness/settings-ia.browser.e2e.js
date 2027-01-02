#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// W6 设置重组（用户 2026-09-24「设置里的内容有点乱，把重复／类似的设置统一成公用的设置」）的真浏览器件。
// 真起工作台 ＋ 无头 Edge，走一遍新结构，每一条都读服务端落盘值（GET /api/status），不信界面自己说的：
//   S1 专家档：13 枚页签按新顺序排、逐枚点过去面板真的切过去且不空；「MCP 运维」已并进「集成与 MCP」（旧名改投新家）；
//   S2 「模型分配」表每一行都能选、选中即存：主模型（服务商与命令行引擎两种）、新线程默认引擎、管家、强／快两档、
//      子代理、上下文压缩、句尾改错；「不单独选」那一项按实际落到哪个模型说人话，服务商卡片上的也一样（S2p–S2u）；
//   S3 「权限与安全」：切「智能自动」在本页就地展开确认（确认前不落盘，确认后带 confirm:true 落盘），两条等待时限即存；
//   S4 「用量与限额」：没有按金额的格子，回合看门狗即存；
//   S5 缺陷①（草稿过期会回滚）：设置页第一次打开之后，别的写口（弹窗外的一次 POST /api/config —— 线程头「设为新任务
//      默认」、管家改配置走的都是这种路）改了服务商的推理强度与缺省模型；再打开设置、改一张卡片、期间又有一次外部改动，
//      按「保存服务商」—— 三处外部改动与用户的改动都在盘上，一个字没回滚；保存条与导航小圆点跟着干净；
//   S6 「放弃改动」把卡片与保存条都还原；
//   S7 简易档（2026-10 设置补全翻面重钉）：全部页签都看得见、五组都没有空组头、页内原 .settings-expert-only 的行也照常显示；
//   S8 全程页面上没有未捕获异常、没有 console.error。
// 判定行：`SETTINGS IA BROWSER E2E: ALL PASS`。
const fs = require('fs');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');

let fail = 0;
const ok = (condition, label) => {
  if (condition) console.log('PASS ' + label);
  else { fail += 1; console.log('FAIL ' + label); }
};

// 2026-10 设置补全：新增语音识别／扩展组件／技能与模板／迁移中心／存储与数据五枚；简易档与专家档看得见的是同一份。
const PRO_TABS = ['basic', 'security', 'limits', 'steward', 'models', 'providers', 'voice', 'claude', 'agents', 'network', 'integrations', 'toolbox', 'skills', 'migration', 'doctor', 'storage', 'advanced', 'update'];
const SIMPLE_TABS = PRO_TABS;

(async () => {
  let fx = null, configReader = null;
  try {
    fx = await startBrowserFixture({
      ok,
      prefix: 'ruyi-settings-ia-',
      width: 1440,
      height: 900,
      config: { newLook: false, useClaudeCode: true, uiMode: 'pro', credentialEncryptionV1: process.platform === 'win32' },   // who uses Claude Code sees all pages (who does not: claude-code-out-of-sight.browser)
      prepare: async f => {
        const saved = await f.request('POST', '/api/config', {
          activeProvider: 'fake',
          providers: [
            { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${f.providerPort}`, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }, { id: 'fake-pro', label: 'Fake Pro' }] },
            { id: 'qwen', label: 'Qwen', type: 'openai-compat', baseUrl: `http://127.0.0.1:${f.providerPort}`, apiKey: 'k2', model: 'qwen-plus', models: [{ id: 'qwen-plus', label: 'qwen-plus' }, { id: 'qwen-turbo', label: 'qwen-turbo' }] },
          ],
        });
        ok(Boolean(saved && saved.status === 200), 'S0 两家服务商已写进配置');
      },
    });
    const ev = expr => fx.evaluate(expr);
    const status = async () => { const r = await fx.request('GET', '/api/status'); return (r && r.json && r.json.config) || {}; };
    const waitConfig = async (pred, tries = 150) => {
      for (let i = 0; i < tries; i++) {
        const c = await status();
        try { if (pred(c)) return c; } catch { /* 还没到 */ }
        await sleep(80);
      }
      return null;
    };
    // 服务端落盘了还不够：页面这一侧要等保存的回包回来（state.config 换成新值、保存期间置灰的下拉恢复）再点下一枚 ——
    // 真人手速不会在几十毫秒里连点两枚，测试会，不等就是在量竞态而不是在量功能。
    const settled = (selector, clientPred) => fx.waitForEval(`(() => {
      // S2 只操作模型分配表。生成设置未选服务商时，模型和协议始终置灰，与分配表的保存无关。
      const list = document.querySelector('#settingsModal #modelAssignList');
      const target = document.querySelector(${JSON.stringify(selector)});
      if (!target || target.disabled || !list?.contains(target)) return null;
      // 这三枚模型下拉在同一行没选服务商（「自动」、还没挑备用）时本来就置灰，不是在保存；选了服务商还灰着就照样算没存完。
      const needsProvider = { cfgStewardStrongModel: 'cfgStewardStrongProviderId', cfgStewardFastModel: 'cfgStewardFastProviderId', cfgStewardFallbackModel: 'cfgStewardFallbackProvider' };
      if ([...list.querySelectorAll('select:disabled')].some(s => { const by = document.getElementById(needsProvider[s.id] || ''); return !by || by.disabled || by.value !== ''; })) return null;
      const c = (window.state && window.state.config) || {};
      try { return (${clientPred})(c) ? 1 : null; } catch { return null; }
    })()`, 150);
    const pickSaved = async (selector, value, serverPred, clientPred) => {
      if (!(await pick(selector, value))) return false;
      if (!(await waitConfig(serverPred))) return false;
      return Boolean(await settled(selector, clientPred || String(serverPred)));
    };
    configReader = await require('./lib/privacy-backup-fixture').createConfigRecoveryReader(fx.home);
    const diskConfig = () => configReader.recover(JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')));
    const provider = (c, id) => ((c && c.providers) || []).find(p => p && p.id === id) || {};
    // 选中一枚下拉的某个值并派发 change（值不存在就回 false —— 「能选」本身也是被量的事）。
    const pick = (selector, value) => ev(`(() => {
      const s = document.querySelector(${JSON.stringify(selector)});
      if (!s) return false;
      const want = ${JSON.stringify(value)};
      const opt = [...s.options].find(o => o.value === want || (want.startsWith('~') && o.value.endsWith(want.slice(1))));
      if (!opt) return false;
      s.value = opt.value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    const setInput = (selector, value) => ev(`(() => {
      const i = document.querySelector(${JSON.stringify(selector)});
      if (!i) return false;
      i.value = ${JSON.stringify(value)};
      i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    const openSettings = async () => {
      await ev(`(() => { document.getElementById('openSettingsBtn').click(); return true; })()`);
      return fx.waitForEval(`(() => !document.getElementById('settingsModal').classList.contains('hidden') ? 1 : null)()`, 200);
    };
    const closeSettings = async () => {
      await ev(`(() => { document.querySelector('#settingsModal .modal-foot [data-close-modal]').click(); return true; })()`);
      return fx.waitForEval(`(() => document.getElementById('settingsModal').classList.contains('hidden') ? 1 : null)()`, 200);
    };
    const switchTab = async stab => {
      await ev(`(() => { document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open')); const b = document.querySelector('#settingsTabs button[data-stab="${stab}"]'); if (b) b.click(); return true; })()`);
      return fx.waitForEval(`(() => { const a = document.querySelector('.settings-tab.active'); return a && a.id === 'stab-${stab}' ? { text: (a.innerText || '').trim().length } : null; })()`, 100);
    };
    const visible = selector => ev(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); return Boolean(n) && n.offsetParent !== null && getComputedStyle(n).display !== 'none'; })()`);

    /* ═════════ S1 专家档：13 枚页签、新顺序、逐枚切得过去 ═════════ */
    ok(Boolean(await openSettings()), 'S1a 设置弹窗打开了');
    const tabs = await ev(`[...document.querySelectorAll('#settingsTabs button[data-stab]')].map(b => b.dataset.stab)`);
    ok(JSON.stringify(tabs) === JSON.stringify(PRO_TABS), `S1b ${PRO_TABS.length} 枚页签按新结构排（实见 ${JSON.stringify(tabs)}）`);
    for (const stab of PRO_TABS) {
      const panel = await switchTab(stab);
      ok(Boolean(panel) && panel.text > 20, `S1c 点「${stab}」面板真的切过去且不是空的（${panel ? panel.text + ' 字' : '没切过去'}）`);
    }
    ok(!(await ev(`Boolean(document.getElementById('stab-mcp')) || Boolean(document.querySelector('#settingsTabs button[data-stab="mcp"]'))`))
      && await ev(`Boolean(document.querySelector('#stab-integrations #mcpConnList')) && document.querySelectorAll('#settingsModal [id="mcpImportBtn"]').length === 1 && !document.getElementById('importMcpFolderBtn')`),
      'S1d 「MCP 运维」并进了「集成与 MCP」：旧页签与旧面板都不在，连接器清单在集成页，导入按钮只剩一枚');
    ok(await ev(`Boolean(document.querySelector('#stab-migration #migrationCenter'))`) && !(await ev(`Boolean(document.querySelector('#stab-integrations #migrationCenter'))`))
      && !(await ev(`Boolean(document.querySelector('.modal-foot #saveConfigBtn'))`)),
      'S1e 迁移中心住自己的页签 #stab-migration（不再追加在「集成与 MCP」末尾）；页脚不再有整份「保存」（保存键在服务商卡片下方）');

    /* ═════════ S2 模型分配：每一行能选、选中即存 ═════════ */
    await switchTab('models');
    const qwenModel = c => ((c.providers || []).find(p => p && p.id === 'qwen') || {}).model;
    ok(await pickSaved('#cfgMainProvider', 'qwen', c => c.activeProvider === 'qwen', "c => c.activeProvider === 'qwen'"),
      'S2a 主模型选「Qwen」→ activeProvider 落盘');
    ok(await pickSaved('#cfgMainModel', 'qwen-turbo', c => c.activeProvider === 'qwen' && qwenModel(c) === 'qwen-turbo',
      "c => ((c.providers || []).find(p => p && p.id === 'qwen') || {}).model === 'qwen-turbo'"),
      'S2b 主模型的模型选 qwen-turbo → providers[qwen].model 落盘');
    const cliOptions = await ev(`[...document.getElementById('cfgMainProvider').options].map(o => o.textContent)`);
    ok(cliOptions.filter(text => /Claude Code/.test(text)).length === 1 && !cliOptions.some(text => /Kimi Code/.test(text)), `S2c 命令行引擎在主模型下拉里是一项，停用的 Kimi Code 不在里面（引擎三处合一处；实见 ${JSON.stringify(cliOptions)}）`);
    ok(await pickSaved('#cfgMainProvider', '~cli:claude', c => c.activeProvider === 'claude-cli' && c.agentCliType === 'claude', "c => c.activeProvider === 'claude-cli'"),
      'S2d 选 Claude Code → 一次写 activeProvider:"claude-cli" ＋ agentCliType:claude（空值从此只表示「还没选」）');
    ok(/Claude Code/.test(await ev(`(document.getElementById('agentCliCurrentHint') || {}).textContent || ''`)),
      'S2e Agent CLI 页顶上那句说「这里是 Claude Code 的设置」');
    ok(await pickSaved('#cfgMainProvider', 'qwen', c => c.activeProvider === 'qwen' && qwenModel(c) === 'qwen-turbo', "c => c.activeProvider === 'qwen'"),
      'S2f 换回 Qwen（它的缺省模型仍是刚才选的 qwen-turbo）');
    ok(await pickSaved('#cfgNewThreadEngine', 'global', c => c.newThreadEngine === 'global', "c => c.newThreadEngine === 'global'"), 'S2g 新线程默认引擎即存');
    ok(await pickSaved('#cfgStewardProviderId', 'qwen', c => c.stewardProviderId === 'qwen', "c => c.stewardProviderId === 'qwen'"), 'S2h 管家用的服务商即存');
    ok(await pickSaved('#cfgStewardModel', 'qwen-plus', c => c.stewardModel === 'qwen-plus', "c => c.stewardModel === 'qwen-plus'"), 'S2i 管家用的模型即存');
    const tier = (c, name) => (c.stewardThreadModels && c.stewardThreadModels[name]) || {};
    ok(await pickSaved('#cfgStewardStrongProviderId', 'fake', c => tier(c, 'strong').providerId === 'fake',
      "c => ((c.stewardThreadModels || {}).strong || {}).providerId === 'fake'")
      && await pickSaved('#cfgStewardStrongModel', 'fake-pro', c => tier(c, 'strong').providerId === 'fake' && tier(c, 'strong').model === 'fake-pro',
        "c => ((c.stewardThreadModels || {}).strong || {}).model === 'fake-pro'"),
      'S2j 复杂任务 · 强模型两枚即存');
    ok(await pickSaved('#cfgStewardFastProviderId', 'qwen', c => tier(c, 'fast').providerId === 'qwen',
      "c => ((c.stewardThreadModels || {}).fast || {}).providerId === 'qwen'")
      && await pickSaved('#cfgStewardFastModel', 'qwen-turbo',
        c => tier(c, 'fast').providerId === 'qwen' && tier(c, 'fast').model === 'qwen-turbo' && tier(c, 'strong').model === 'fake-pro',
        "c => ((c.stewardThreadModels || {}).fast || {}).model === 'qwen-turbo'"),
      'S2k 简单任务 · 快速模型两枚即存（强模型那一档没被冲掉）');
    ok(await pickSaved('#cfgSubagentPreferredProvider', 'qwen', c => c.subagentPreferredProvider === 'qwen' && c.subagentPreferredModel === '',
      "c => c.subagentPreferredProvider === 'qwen'")
      && await pickSaved('#cfgSubagentPreferredModel', 'qwen-plus', c => c.subagentPreferredModel === 'qwen-plus', "c => c.subagentPreferredModel === 'qwen-plus'"),
      'S2l 子代理两枚即存（换服务商时模型一并清空）');
    ok(await pickSaved('#cfgCompactProviderId', 'fake', c => c.compactProviderId === 'fake', "c => c.compactProviderId === 'fake'")
      && await pickSaved('#cfgCompactModel', 'fake-pro', c => c.compactProviderId === 'fake' && c.compactModel === 'fake-pro', "c => c.compactModel === 'fake-pro'"),
      'S2m 上下文压缩两枚即存（与电量表弹层写同一对键）');
    ok(await visible('#modelAssignList [data-assign="asrFix"]')
      && await pickSaved('#modelAssignList [data-assign="asrFix"] select.asr-fix-provider', 'qwen', c => c.asrFixProviderId === 'qwen', "c => c.asrFixProviderId === 'qwen'")
      && await pickSaved('#modelAssignList [data-assign="asrFix"] select.asr-fix-model', 'qwen-turbo', c => c.asrFixProviderId === 'qwen' && c.asrFixModel === 'qwen-turbo',
        "c => c.asrFixModel === 'qwen-turbo'"),
      'S2n 句尾改错那一行（运行时追加在表末）两枚即存');
    const assignRows = await ev(`[...document.querySelectorAll('#modelAssignList .model-assign-row')].map(r => r.dataset.assign)`);
    ok(JSON.stringify(assignRows) === JSON.stringify(['main', 'newThread', 'steward', 'strong', 'fast', 'subagent', 'compact', 'asrFix']),
      `S2o 表里八行、顺序固定（实见 ${JSON.stringify(assignRows)}）`);
    // 用户 2026-10-06「缺省模型有点不太像人话」：模型下拉里「不单独选」那一项按它【实际落到哪个模型】说人话 ——
    // 服务商留空＝它模型清单里的第一个；命令行引擎留空＝引擎自带的默认；分配行（管家、压缩…）选了服务商留空＝那家的默认模型
    // （服务商卡片上的「默认模型」）；跟随时说跟随谁。修前一律「缺省模型」，服务商卡片上还写成「CLI 缺省模型」（那张卡根本不是 CLI）。
    const firstOption = selector => `(() => { const s = document.querySelector(${JSON.stringify(selector)}); return s && s.options[0] && s.options[0].value === '' ? s.options[0].textContent : null; })()`;
    const optionIs = async (selector, want) => {
      const got = await fx.waitForEval(`(() => { const t = ${firstOption(selector)}; return t === ${JSON.stringify(want)} ? t : null; })()`, 40);
      return got === want ? true : `实见 ${JSON.stringify(await ev(firstOption(selector)))}`;
    };
    const s2p = await optionIs('#cfgMainModel', '不指定（用清单第一个）');
    ok(s2p === true, `S2p 主模型选的是服务商：留空那一项说「不指定（用清单第一个）」（${s2p}）`);
    const s2q = (await pickSaved('#cfgMainProvider', '~cli:claude', c => c.activeProvider === 'claude-cli', "c => c.activeProvider === 'claude-cli'"))
      && await optionIs('#cfgMainModel', 'Claude Code 自带的默认模型');
    ok(s2q === true && await pickSaved('#cfgMainProvider', 'qwen', c => c.activeProvider === 'qwen' && qwenModel(c) === 'qwen-turbo', "c => c.activeProvider === 'qwen'"),
      `S2q 主模型选的是命令行引擎：留空那一项说「Claude Code 自带的默认模型」，换回 Qwen 不丢它的模型（${s2q}）`);
    const s2r = [await optionIs('#cfgStewardModel', '用这家服务商的默认模型'), await optionIs('#cfgCompactModel', '用这家服务商的默认模型')];
    ok(s2r.every(r => r === true), `S2r 管家、压缩两行选了服务商：留空那一项说「用这家服务商的默认模型」（${JSON.stringify(s2r)}）`);
    const s2s = (await pickSaved('#cfgStewardProviderId', '', c => c.stewardProviderId === '' && c.stewardModel === '', "c => c.stewardProviderId === ''"))
      && await optionIs('#cfgStewardModel', '（跟随）');
    ok(s2s === true && await pickSaved('#cfgStewardProviderId', 'qwen', c => c.stewardProviderId === 'qwen', "c => c.stewardProviderId === 'qwen'")
      && await pickSaved('#cfgStewardModel', 'qwen-plus', c => c.stewardModel === 'qwen-plus', "c => c.stewardModel === 'qwen-plus'"),
      `S2s 管家服务商选「跟随对话主模型」：模型留空那一项与同页别的行一样说「（跟随）」（${s2s}）`);
    const jargon = await ev(`(document.getElementById('stab-models').textContent.match(/缺省|主端点|Provider/g) || [])`);
    ok(jargon.length === 0, `S2t 模型分配页（含每枚下拉的全部选项与说明）不再出现「缺省」「主端点」「Provider」（实见 ${JSON.stringify(jargon)}）`);
    await switchTab('providers');
    const cardModelFirst = await fx.waitForEval(`(() => {
      const blocks = [...document.querySelectorAll('#stab-providers .field-block')].filter(b => (b.querySelector(':scope > label') || {}).textContent === '默认模型');
      const firsts = blocks.map(b => { const s = b.querySelector('select'); return s && s.options[0] ? s.options[0].textContent : null; });
      return firsts.length >= 2 ? firsts : null;
    })()`, 100);
    ok(Array.isArray(cardModelFirst) && cardModelFirst.every(text => text === '不指定（用清单第一个）'),
      `S2u 服务商卡片：模型那一格叫「默认模型」，留空那一项说「不指定（用清单第一个）」，不再写成「CLI 缺省模型」（实见 ${JSON.stringify(cardModelFirst)}）`);
    await switchTab('models');

    /* ═════════ S3 权限与安全：就地确认 ＋ 两条等待时限 ═════════ */
    await switchTab('security');
    const before = (await status()).permissionMode;
    ok(await pick('#cfgStewardDefaultPermission', 'auto'), 'S3a 在「权限与安全」页把默认权限切到「智能自动」');
    const confirmShown = await fx.waitForEval(`(() => { const box = document.getElementById('cfgStewardPermissionConfirm'); return box && !box.hidden && box.offsetParent !== null && box.closest('#stab-security') ? 1 : null; })()`, 100);
    await sleep(300);
    ok(Boolean(confirmShown) && (await status()).permissionMode === before, `S3b 确认就地展开在本页（看得见），确认前不落盘（仍是 ${before}）`);
    await ev(`(document.getElementById('cfgStewardPermissionOk').click(), true)`);
    ok(Boolean(await waitConfig(c => c.permissionMode === 'auto')), 'S3c 点「确认」后落盘 auto（带 confirm:true 过了服务端那道门）');
    ok(await pick('#cfgPermissionTimeout', '60000') && Boolean(await waitConfig(c => c.permissionTimeoutMs === 60000)), 'S3d 权限请求等多久即存（60000 ms）');
    ok(await pick('#cfgQuestionTimeout', '300000') && Boolean(await waitConfig(c => c.questionTimeoutMs === 300000)), 'S3e 提问等多久即存（300000 ms）');
    ok(await pick('#cfgPermissionTimeout', '0') && Boolean(await waitConfig(c => c.permissionTimeoutMs === 0)), 'S3f 改回「不限时」= 0');

    /* ═════════ S4 用量与限额 ═════════ */
    await switchTab('limits');
    ok(await ev(`!document.querySelector('#settingsSecSpend, [id^="cfgUsageBudget"], [id^="cfgClaudePrice"], [id$="MaxCostPerDay"]') && !/花费|月度|单价|币种|金额/.test(document.getElementById('stab-limits').innerText)`), 'S4a 用量与限额里没有按金额的上限、预算与单价');
    ok(await setInput('#cfgTurnIdleMinutes', '5') && Boolean(await waitConfig(c => c.turnIdleTimeoutMs === 300000)), 'S4b 回合看门狗（分钟）即存为 300000 ms');
    ok(await setInput('#cfgStewardMaxParallelThreads', '3') && Boolean(await waitConfig(c => c.stewardMaxParallelThreads === 3)), 'S4c 并发上限（管家那一格搬来了，仍由管家域接线）即存');

    /* ═════════ S5 缺陷①：草稿过期不再回滚 ═════════ */
    await switchTab('providers');
    ok(Boolean(await closeSettings()), 'S5a 关掉设置（草稿此前已播种过）');
    // 弹窗外的写口：直接 POST /api/config（线程头「设为新任务默认」与管家改配置都不经设置页的 saveConfigPartial）。
    const external = async mutate => {
      const disk = diskConfig();
      const providers = (disk.providers || []).map(p => ({ ...p }));
      mutate(providers);
      const r = await fx.request('POST', '/api/config', { providers });
      return Boolean(r && r.status === 200);
    };
    ok(await external(list => { const f = list.find(p => p.id === 'fake'); f.reasoningEffort = 'high'; f.model = 'fake-pro'; }),
      'S5b 弹窗外改了 fake 的推理强度与缺省模型');
    ok(Boolean(await openSettings()) && Boolean(await switchTab('providers')), 'S5c 重新打开设置、到服务商页');
    ok(await ev(`(() => { const b = document.getElementById('saveConfigBtn'); return Boolean(b) && b.disabled === true && document.getElementById('providersSaveBar').dataset.dirty === 'false'; })()`),
      'S5d 没动卡片时保存条是干净的（保存键灰着）');
    ok(await setInput('#providersList .prov-card:first-child .prov-label', 'Fake Renamed'), 'S5e 改第一张卡的名字');
    ok(await ev(`(() => { const b = document.getElementById('saveConfigBtn'); const tab = document.querySelector('#settingsTabs button[data-stab="providers"]'); return b && !b.disabled && document.getElementById('providersSaveBar').dataset.dirty === 'true' && tab.dataset.dirty === 'true'; })()`),
      'S5f 有没存的改动：保存条亮起、导航「服务商」带小圆点');
    ok(await external(list => { const q = list.find(p => p.id === 'qwen'); q.reasoningEffort = 'medium'; }), 'S5g 卡片改到一半时，弹窗外又改了 qwen 的推理强度');
    await ev(`(document.getElementById('saveConfigBtn').click(), true)`);
    const afterSave = await waitConfig(c => provider(c, 'fake').label === 'Fake Renamed');
    ok(Boolean(afterSave), 'S5h 按「保存服务商」后卡片上的改名落盘');
    const disk = diskConfig();
    const fake = provider(disk, 'fake'), qwen = provider(disk, 'qwen');
    ok(fake.reasoningEffort === 'high' && fake.model === 'fake-pro',
      `S5i 弹窗外那次改动没被旧草稿回滚（fake.reasoningEffort=${fake.reasoningEffort} model=${fake.model}）`);
    ok(qwen.reasoningEffort === 'medium' && qwen.model === 'qwen-turbo',
      `S5j 编辑期间的外部改动、以及「模型分配」主模型那一行写的 qwen-turbo 都在（qwen.reasoningEffort=${qwen.reasoningEffort} model=${qwen.model}）`);
    ok(fake.apiKey === 'k' && qwen.apiKey === 'k2', 'S5k 密钥没被掩码或空值冲掉');
    if (process.platform === 'win32') {
      const rawDisk = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8'));
      const physicalFiles = ['config.json', 'config.json.prev', 'credential-vault-v1.json'].filter(name => fs.existsSync(path.join(fx.home, name)));
      // 短夹具值不能对子串搜 k;只比 JSON 字符串值,避免把普通键名或密文中的字母当作泄露。
      const hasPlainKey = value => typeof value === 'string' ? value === 'k' || value === 'k2'
        : value && typeof value === 'object' ? Object.values(value).some(hasPlainKey) : false;
      ok(rawDisk.credentialRefsV1?.version === 1 && provider(rawDisk, 'fake').apiKey === '' && provider(rawDisk, 'qwen').apiKey === ''
        && physicalFiles.every(name => !hasPlainKey(JSON.parse(fs.readFileSync(path.join(fx.home, name), 'utf8')))),
      'S5k1 Windows 主配置、备份和凭据库使用密文引用,无精确密钥明文');
    }
    ok(Boolean(await fx.waitForEval(`(() => { const b = document.getElementById('saveConfigBtn'); const tab = document.querySelector('#settingsTabs button[data-stab="providers"]'); return b && b.disabled && document.getElementById('providersSaveBar').dataset.dirty === 'false' && !tab.dataset.dirty ? 1 : null; })()`, 100)),
      'S5l 保存之后保存条回到干净、小圆点消失');

    /* ═════════ S6 放弃改动 ═════════ */
    ok(await setInput('#providersList .prov-card:first-child .prov-label', 'Throwaway'), 'S6a 再改一次名字');
    await ev(`(document.getElementById('providersDiscardBtn').click(), true)`);
    const discarded = await fx.waitForEval(`(() => { const i = document.querySelector('#providersList .prov-card:first-child .prov-label'); return i && i.value === 'Fake Renamed' && document.getElementById('providersSaveBar').dataset.dirty === 'false' ? 1 : null; })()`, 100);
    ok(Boolean(discarded) && provider(diskConfig(), 'fake').label === 'Fake Renamed', 'S6b 「放弃改动」把卡片还原成落盘值，盘上不动');

    /* ═════════ S7 简易档 ═════════ */
    await switchTab('basic');
    ok(await pick('#cfgUiMode', 'simple') && Boolean(await waitConfig(c => c.uiMode === 'simple'))
      && Boolean(await fx.waitForEval(`document.documentElement.getAttribute('data-ui-mode') === 'simple' ? 1 : null`, 100)),
      'S7a 基础页把界面模式切成简易：即存且当场生效');
    await ev(`(() => { document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open')); return true; })()`);
    await sleep(150);
    const nav = await ev(`(() => ({
      shown: [...document.querySelectorAll('#settingsTabs button[data-stab]')].filter(b => b.offsetParent !== null && getComputedStyle(b).display !== 'none').map(b => b.dataset.stab),
      emptyGroups: [...document.querySelectorAll('#settingsTabs .settings-nav-group')].filter(g => getComputedStyle(g).display !== 'none'
        && ![...g.querySelectorAll('button[data-stab]')].some(b => b.offsetParent !== null && getComputedStyle(b).display !== 'none')).map(g => g.dataset.group),
    }))()`);
    ok(JSON.stringify(nav.shown) === JSON.stringify(SIMPLE_TABS), `S7b 简易档看得见全部 ${SIMPLE_TABS.length} 枚页签（实见 ${JSON.stringify(nav.shown)}）`);
    ok(nav.emptyGroups.length === 0, `S7c 没有空组头（实见 ${JSON.stringify(nav.emptyGroups)}）`);
    await switchTab('models');
    ok(await visible('#modelAssignList [data-assign="subagent"]') && await visible('#modelAssignList [data-assign="steward"]'),
      'S7d 模型分配：子代理那一行简易档也看得见（不再收起），管家那一行照常');
    await switchTab('limits');
    ok(await visible('#cfgOpenaiMaxToolIterations') && await visible('#settingsSecWorkflow'),
      'S7e 用量与限额：工具调用起始轮数、工作流简易档都看得见');
    const budgetCopy = await ev(`document.getElementById('cfgOpenaiMaxToolIterations').closest('.field-block').innerText`);
    ok(/工具调用起始轮数/.test(budgetCopy) && /1–200/.test(budgetCopy) && /每次加 50 轮/.test(budgetCopy) &&
      /无固定总上限/.test(budgetCopy) && !/300/.test(budgetCopy), 'S7e2 显示起始范围和续增规则，移除旧的 300 轮上限');
    await switchTab('security');
    // 命令行引擎那一段只对 Claude Code 显示（data-agent-cli-only）—— 这里只钉「简易档不再额外藏它」：
    // 它若不显示，唯一的原因只能是按引擎显隐的 .hidden。
    ok(await visible('#cfgStewardDefaultPermission')
      && await ev(`(() => { const n = document.getElementById('settingsSecCliPermission'); return Boolean(n) && (n.offsetParent !== null || n.classList.contains('hidden')); })()`),
      'S7f 权限与安全：全局默认权限简易档够得着；命令行引擎那一段不再被简易档藏（只按命令行引擎显隐）');
    await ev(`(() => { document.querySelector('#settingsTabs button[data-stab="advanced"]').click(); return true; })()`);
    await sleep(150);
    ok((await ev(`(document.querySelector('.settings-tab.active') || {}).id || ''`)) === 'stab-advanced', 'S7g 简易档点「高级」就落在「高级」（不再被拦回「基础」）');
    await switchTab('basic');
    ok(await pick('#cfgUiMode', 'pro') && Boolean(await waitConfig(c => c.uiMode === 'pro')), 'S7h 切回专家档');

    /* ═════════ S9 保存在飞时刷新状态，不许把主模型下拉画回上一家 ═════════ */
    // 慢机器上 S2b 的真根：切主模型那次保存还没回包，一发 GET /api/status 先回来带着旧配置，fillSettings()
    // 按旧值重画设置页，下拉停在上一家、保存回包后也没人再画。这里用 CDP Fetch 把那次 POST 扣在请求阶段
    // （服务端还没收到 → 状态回的一定是旧配置），期间点体检页的「重新体检」触发 refreshStatus，再放行。
    await switchTab('models');
    const beforeS9 = (await status()).activeProvider;
    const targetS9 = beforeS9 === 'qwen' ? 'fake' : 'qwen';
    let heldS9 = null;
    fx.cdp.on('Fetch.requestPaused', p => {
      if (!heldS9 && p.request && p.request.method === 'POST') { heldS9 = p.requestId; return; }
      fx.cdp.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
    });
    await fx.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/config*', requestStage: 'Request' }] });
    ok(await pick('#cfgMainProvider', targetS9), `S9a 主模型换到「${targetS9}」`);
    for (let i = 0; i < 100 && !heldS9; i++) await sleep(50);
    ok(Boolean(heldS9), 'S9b 那次保存被扣在请求阶段（服务端还没收到）');
    await ev(`(() => { window.__s9Status = window.state.status; document.getElementById('refreshDoctorBtn').click(); return true; })()`);
    ok(Boolean(await fx.waitForEval(`window.state.status !== window.__s9Status ? 1 : null`, 150)), 'S9c 保存在飞期间，一次状态刷新回来了');
    if (heldS9) await fx.cdp.send('Fetch.continueRequest', { requestId: heldS9 });
    await fx.cdp.send('Fetch.disable');
    ok(Boolean(await waitConfig(c => c.activeProvider === targetS9)), 'S9d 放行后那次保存落了盘');
    const s9 = await fx.waitForEval(`(() => {
      const prov = document.getElementById('cfgMainProvider');
      if (!prov || prov.disabled) return null;
      return { prov: prov.value, active: window.state.config.activeProvider };
    })()`, 150);
    ok(Boolean(s9) && s9.active === targetS9 && s9.prov === targetS9,
      `S9e 主模型下拉与落盘一致，没被在飞期间的旧状态画回「${beforeS9}」（实测下拉 ${s9 && s9.prov}，配置 ${s9 && s9.active}）`);

    /* ═════════ S8 干净 ═════════ */
    ok(fx.exceptions.length === 0, `S8a 页面没有未捕获异常（${fx.exceptions.slice(0, 3).join(' | ') || '无'}）`);
    ok(fx.consoleErrors.length === 0, `S8b 页面没有 console.error（${fx.consoleErrors.slice(0, 3).join(' | ') || '无'}）`);
  } catch (error) {
    fail += 1;
    console.log('FAIL 未捕获异常:' + (error && error.stack || error));
  } finally {
    configReader?.close();
    if (fx) await fx.close();
  }
  console.log(fail === 0 ? 'SETTINGS IA BROWSER E2E: ALL PASS' : `SETTINGS IA BROWSER E2E: FAILURES ${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
