#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离（见 lib 头注）

// 真实浏览器 E2E：还没接模型时，管家首页不许让人走进死胡同（体验走查 #1）。
//
// 走查原话：全新安装 → 不走向导、直接在管家输入框发一句话 → 「管家本版只支持 OpenAI 兼容端点，当前主端点是
// claude；请在设置里为管家单独指定一个 OpenAI 兼容端点(stewardProviderId)」＋ 顶部红点「上一步失败」。
//
// 覆盖：
//   N1 没有任何 OpenAI 兼容端点：管家首页是「先接一个模型」那张卡（一枚主按钮），不是自我介绍／问候；
//   N2 输入框置灰，占位说清原因（不能先发一句再失败）；
//   N3 卡片与页面上都不出现配置键名（stewardProviderId）与用户没选过的「claude」；
//   N4 点「接一个模型」→ 向导打开、直接落在「用哪种引擎」那一步；
//   N5 接上一个端点（写 config）并刷新 → 卡片消失、输入框可用、回到首跑那条自我介绍；
//   N6 服务端那句兜底也说人话：/api/steward/message 在没模型时回的 message 不含配置键名；
//   N8/N9 管家页开着时模型掉线又接回：当场换成「先接一个模型」卡，接回后重新到访（代码走查 C15）；
//   N10 管家视角下提示条不压右栏、点击穿透（走查 U13）；N11 用户新开的空线程落「新开的」不落「排队」（走查 U2）；
//   N12（2026-12 走查 P0）从「接一个模型」进向导、真把服务商配上并走完 —— 【不刷新页面】管家这一页就放开（卡片撤掉、输入框可用、
//      首跑自我介绍），修前一直挂着「我还没接上能用的模型」、输入框灰着，再点那张卡还从头开向导；
//      N12b（走查 P2）向导管家那一步：选着「跟随」时没有模型名框，「另挑一个」挂上一步找到的模型作候选；
//   N13（同 P0）设置页「保存服务商」那条写口同样当场重判那道闸（不刷新页面）：这台的主模型已被显式设成命令行引擎，
//      所以闸仍关着，但卡片当场从「先接一个模型」换成「改用 X」（理由变了就重画）；点它 → 管家改用那一家、输入框可用；
//      N13p（审查发现）理由变了只重画一次：画完那张卡就算「已到访」，下一个与闸无关的配置事件不再清屏重画（卡里写的失败原因留着）。
// 判定行：`STEWARD NO MODEL BROWSER E2E: ALL PASS`。
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };

(async () => {
  let fx = null;
  try {
    // 夹具默认带一个 fake 端点；这里把它拿掉 —— 与全新安装同一个起点（主端点落回命令行引擎）。
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-steward-nomodel-', config: { newLook: false, activeProvider: undefined, providers: undefined, useClaudeCode: true } });   // N13: whose default is Claude Code. For everybody else the first service is the default (unit/claude-code-use)
    await fx.setLens('steward');
    const PROBE = `(() => {
      const feed = document.getElementById('stewardFeed');
      const input = document.getElementById('stewardComposerInput');
      const acts = feed ? [...feed.querySelectorAll('.steward-act')].map(n => n.textContent.trim()) : [];
      return { text: feed ? feed.textContent : '', acts, disabled: input ? input.disabled : null, placeholder: input ? input.placeholder : '',
        examples: feed ? feed.querySelectorAll('.steward-example').length : 0 };
    })()`;
    const gate = await fx.waitForEval(`(() => { const p = ${PROBE}; return p.acts.includes('接一个模型') ? p : null; })()`, 400) || await fx.evaluate(PROBE);
    ok(gate && gate.acts.includes('接一个模型') && gate.examples === 0 && !/你回来了/.test(gate.text),
      `N1 没接模型：管家首页是「先接一个模型」卡（实测 ${JSON.stringify(gate && { acts: gate.acts, text: gate.text.slice(0, 80) })}）`);
    ok(gate && gate.disabled === true && /先接一个模型/.test(gate.placeholder),
      `N2 输入框置灰、占位说清原因（实测 disabled=${gate && gate.disabled} placeholder=${JSON.stringify(gate && gate.placeholder)}）`);
    // N2b（Windows CI 首跑红过一次：disabled=true 但占位还是默认那句）：语言包晚到时会按 data-i18n-attr 把全页重新套一遍，
    // 修前它把「先接一个模型」写回默认句。这里确定性地重新套一遍再量。
    const reapplied = await fx.evaluate(`import('/js/i18n.js').then(m => { m.applyTranslations(document); const i = document.getElementById('stewardComposerInput'); return { disabled: i.disabled, placeholder: i.placeholder }; })`);
    ok(reapplied && reapplied.disabled === true && /先接一个模型/.test(reapplied.placeholder),
      `N2b 语言包重新套用之后占位仍说清原因（实测 ${JSON.stringify(reapplied)}）`);
    const switched = await fx.evaluate(`(async () => {
      const m = await import('/js/i18n.js');
      const valid = () => { const input = document.getElementById('stewardComposerInput'); return input.disabled && input.placeholder === m.t('stewardShell.compose.needModel'); };
      await m.setLocale('en-US'); const english = valid();
      await m.setLocale('zh-CN'); return { english, chinese: valid() };
    })()`);
    ok(switched.english && switched.chinese, 'N2c 真实语言切换事件不会用普通输入占位覆盖缺模型提示');
    ok(gate && !/stewardProviderId/.test(gate.text) && !/claude/i.test(gate.text),
      'N3 不出配置键名，也不出用户没选过的「claude」');
    // N1b（走查 U12）：没接模型时左栏空态也别说「直接说你想做什么」—— 输入框是灰的，说了发不出去。
    const railEmpty = await fx.waitForEval(`(() => { const n = document.querySelector('.steward-board-empty-say'); return n && n.textContent ? n.textContent : null; })()`, 200);
    ok(Boolean(railEmpty) && /先接一个模型/.test(railEmpty), `N1b 没接模型：左栏空态先说「先接一个模型」（实测 ${JSON.stringify(railEmpty)}）`);

    await fx.evaluate(`(() => { const b = [...document.querySelectorAll('#stewardFeed .steward-act')].find(n => n.textContent.trim() === '接一个模型'); b && b.click(); return true; })()`);
    const wizard = await fx.waitForEval(`(() => {
      const w = document.querySelector('.modal.onboard-wizard');
      if (!w) return null;
      const cur = w.querySelector('.onboard-wiz-rail-item.current');
      return { step: cur ? cur.textContent : '' };
    })()`, 300);
    ok(Boolean(wizard) && wizard.step === '引擎', `N4 点它 → 向导打开、直接落在「引擎」那一步（实测 ${JSON.stringify(wizard)}）`);
    await fx.evaluate(`(() => { const bd = document.querySelector('.onboard-wizard-backdrop'); if (bd && bd.__close) bd.__close(); return true; })()`);

    const turn = await fx.request('POST', '/api/steward/message', { text: '你好', message: '你好' });
    const turnText = JSON.stringify(turn && turn.json || {});
    ok(!/stewardProviderId/.test(turnText) && /模型/.test(turnText), `N6 服务端兜底那句也说人话（实测 ${turnText.slice(0, 200)}）`);

    // N12（走查 P0）：从管家首页点「接一个模型」→ 在向导里把服务商真的配上（测试连接、保存并继续）→ 走完。
    // 修前：向导只刷了工作台那两面；视角本来就是管家（data-shell-mode 没变、观察者不响），这一页原样挂着。
    const clickIn = selector => fx.evaluate(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n || n.disabled) return false; n.click(); return true; })()`);
    const typeIn = (selector, value) => fx.evaluate(`(() => { const n = document.querySelector(${JSON.stringify(selector)}); if (!n) return false;
      n.value = ${JSON.stringify(value)}; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await fx.evaluate(`(() => { const b = [...document.querySelectorAll('#stewardFeed .steward-act')].find(n => n.textContent.trim() === '接一个模型'); b && b.click(); return true; })()`);
    ok(Boolean(await fx.waitForEval(`document.querySelector('.onboard-wizard .onboard-wiz-engine') ? 1 : null`, 300)), 'N12-0 再点「接一个模型」：向导落在「引擎」那一步');
    await clickIn('.onboard-wizard .onboard-wiz-next');   // 引擎（默认云端）→ 服务商
    await fx.waitForEval(`document.querySelector('.onboard-wizard .onboard-wiz-key') ? 1 : null`, 300);
    await typeIn('.onboard-wiz-key', 'sk-wizard-12345678');
    await typeIn('.onboard-wiz-baseurl', `http://127.0.0.1:${fx.providerPort}/v1`);
    await clickIn('.onboard-wiz-test');
    const probed = await fx.waitForEval(`(() => { const m = document.querySelector('.onboard-wizard select.onboard-wiz-model'); return m && m.value ? m.value : null; })()`, 300);
    ok(probed === 'fake-model', `N12-1 测试连接通过，探到的模型可选（实测 ${JSON.stringify(probed)}）`);
    await clickIn('.onboard-wiz-save');
    ok(Boolean(await fx.waitForEval(`document.querySelector('.onboard-wizard .onboard-wiz-steward') ? 1 : null`, 300)), 'N12-2 保存并继续 → 管家那一步');
    // 向导还开着，管家这一页就已经放开了：服务商一落盘，配置换新的那一个事件就叫醒了那道闸。
    const midWizard = await fx.waitForEval(`(() => { const p = ${PROBE}; return !p.acts.includes('接一个模型') && p.disabled === false ? p : null; })()`, 300) || await fx.evaluate(PROBE);
    ok(midWizard && !midWizard.acts.includes('接一个模型') && midWizard.disabled === false && !/先接一个模型/.test(midWizard.placeholder),
      `N12a 服务商一存好（向导还开着）：管家页的卡片撤掉、输入框可用（实测 ${JSON.stringify(midWizard && { acts: midWizard.acts, disabled: midWizard.disabled, placeholder: midWizard.placeholder })}）`);
    // N12b（走查 P2）：「跟随」时没有模型名框；「另挑一个」的框挂着上一步找到的模型作候选；点回「跟随」框收起、写回空串。
    const followProbe = await fx.evaluate(`(() => ({ input: Boolean(document.getElementById('onboardStewardModel')),
      follow: (document.querySelector('.onboard-wiz-steward-cards .onboard-wiz-card') || { getAttribute() { return null; } }).getAttribute('aria-checked') }))()`);
    ok(followProbe.input === false && followProbe.follow === 'true', `N12b 管家步默认「跟随」，不露模型名框（实测 ${JSON.stringify(followProbe)}）`);
    await clickIn('.onboard-wiz-steward-cards .onboard-wiz-card:nth-child(2)');
    const customProbe = await fx.waitForEval(`(() => { const i = document.getElementById('onboardStewardModel'); if (!i) return null;
      const list = i.list; return { list: i.getAttribute('list'), options: list ? [...list.options].map(o => o.value) : [], placeholder: i.placeholder }; })()`, 200);
    ok(Boolean(customProbe) && customProbe.list === 'onboardStewardModelList' && customProbe.options.includes('fake-model') && /挑/.test(customProbe.placeholder),
      `N12b-2 「另挑一个」：模型名框挂上一步找到的模型作候选（datalist），也能手填（实测 ${JSON.stringify(customProbe)}）`);
    await clickIn('.onboard-wiz-steward-cards .onboard-wiz-card:nth-child(1)');
    ok(Boolean(await fx.waitForEval(`!document.getElementById('onboardStewardModel') && window.state.config.stewardModel === '' ? 1 : null`, 200)), 'N12b-3 点回「跟随」：模型名框收起，管家模型写回空串');
    for (let i = 0; i < 5; i++) {
      if (await fx.evaluate(`Boolean(document.querySelector('.onboard-wiz-finish'))`)) break;
      await clickIn('.onboard-wizard .onboard-wiz-next');
      await sleep(200);
    }
    // N12e: the guide has only seen a list of models so far. "Ready" comes with a real answer, when the person asks for it.
    const doneTitle = () => fx.evaluate(`document.querySelector('.onboard-wiz-done h4')?.textContent || ''`);
    const notYet = await doneTitle(), readyTitle = require('../ruyi-workbench/app/public/locales/zh-CN.json')['onboarding.wizard.done.title'];
    if (process.env.RUYI_SHOT) require('fs').writeFileSync(process.env.RUYI_SHOT, Buffer.from((await fx.cdp.send('Page.captureScreenshot', {})).data, 'base64'));
    ok(Boolean(notYet) && notYet !== readyTitle && await fx.evaluate(`document.querySelectorAll('.onboard-wiz-playbook').length`) === 0, `N12e 模型还没答过话：最后一页不说「都配好了」（实测「${notYet}」）`);
    await clickIn('.onboard-wiz-ask');
    ok(Boolean(await fx.waitForEval(`document.querySelector('.onboard-wiz-done h4')?.textContent === ${JSON.stringify(readyTitle)} && document.querySelectorAll('.onboard-wiz-playbook').length === 3 ? 1 : null`, 300)),
      `N12f 按「现在问一句试试」、模型真的答了 → 才说「都配好了」，任务卡出来（实测「${await doneTitle()}」）`);
    await clickIn('.onboard-wiz-finish');
    await fx.waitForEval(`!document.querySelector('.onboard-wizard-backdrop') ? 1 : null`, 300);
    const afterWizard = await fx.waitForEval(`(() => { const p = ${PROBE}; return p.examples === 3 && p.disabled === false ? p : null; })()`, 400) || await fx.evaluate(PROBE);
    ok(afterWizard && !afterWizard.acts.includes('接一个模型') && afterWizard.disabled === false && afterWizard.examples === 3 && !/还没接上能用的模型/.test(afterWizard.text),
      `N12 走完向导、不刷新页面：管家回到首跑那条自我介绍、输入框可用、「先接一个模型」卡不再挂着（实测 ${JSON.stringify(afterWizard && { acts: afterWizard.acts, disabled: afterWizard.disabled, examples: afterWizard.examples, text: afterWizard.text.slice(0, 60) })}）`);

    // 接上一个端点：写 config（与向导「保存并继续」写的是同一组字段），刷新后管家应当回到首跑那条。
    const saved = await fx.request('POST', '/api/config', {
      activeProvider: 'fake',
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${fx.providerPort}`, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }],
    });
    ok(Boolean(saved && saved.status === 200), `N5a 写入一个端点（HTTP ${saved && saved.status}）`);
    await fx.cdp.send('Page.reload', { ignoreCache: true });
    await fx.waitForEval(`window.state && window.state.config && window.state.config.activeProvider === 'fake' ? 1 : null`, 300);
    await fx.waitForEval(`document.documentElement.getAttribute('data-shell-mode') === 'steward' ? 1 : null`);
    const ready = await fx.waitForEval(`(() => { const p = ${PROBE}; return p.examples === 3 ? p : null; })()`, 400) || await fx.evaluate(PROBE);
    ok(ready && ready.examples === 3 && !ready.acts.includes('接一个模型') && ready.disabled === false,
      `N5 接上之后：卡片消失、输入框可用、回到首跑那条自我介绍（实测 ${JSON.stringify(ready && { acts: ready.acts, disabled: ready.disabled, examples: ready.examples })}）`);
    // N7（走查 #19）：首跑那三条示例看起来要像能点的按钮 —— 常驻一道可见边框，不是透明边框＋灰字。
    const chip = await fx.evaluate(`(() => {
      const b = document.querySelector('#stewardFeed .steward-example');
      if (!b) return null;
      const cs = getComputedStyle(b);
      const m = cs.borderTopColor.match(/rgba?\\(([^)]+)\\)/);
      const alpha = m ? (m[1].split(',').length === 4 ? Number(m[1].split(',')[3]) : 1) : 0;
      return { tag: b.tagName, border: cs.borderTopWidth, color: cs.borderTopColor, alpha, cursor: cs.cursor };
    })()`);
    ok(chip && chip.tag === 'BUTTON' && chip.border !== '0px' && chip.alpha > 0 && chip.cursor === 'pointer',
      `N7 首跑示例长得像按钮：可见边框、手形光标（实测 ${JSON.stringify(chip)}）`);
    // N8/N9（代码走查 C15）：管家页开着的时候模型掉线又接回来 —— 不切视角、不刷新页面，只是配置刷新了一次。
    // 修前：掉线时只把输入框置灰、不画「先接一个模型」卡；接回来之后也不重新到访（到访门一直关着）。
    const refreshConfig = () => fx.evaluate(`(() => { const b = document.querySelector('#settingsTabs button[data-stab="doctor"]'); b && b.click(); return Boolean(b); })()`);
    const offline = await fx.request('POST', '/api/config', { activeProvider: '', providers: [] });
    ok(Boolean(offline && offline.status === 200), `N8a 把端点撤掉（HTTP ${offline && offline.status}）`);
    await refreshConfig();
    const gated = await fx.waitForEval(`(() => { const p = ${PROBE}; return p.acts.includes('接一个模型') ? p : null; })()`, 300) || await fx.evaluate(PROBE);
    ok(gated && gated.acts.includes('接一个模型') && gated.disabled === true,
      `N8 管家页开着时模型掉线 → 当场换成「先接一个模型」卡、输入框置灰（实测 ${JSON.stringify(gated && { acts: gated.acts, disabled: gated.disabled })}）`);
    await fx.request('POST', '/api/config', {
      activeProvider: 'fake',
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: `http://127.0.0.1:${fx.providerPort}`, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }],
    });
    await refreshConfig();
    const back = await fx.waitForEval(`(() => { const p = ${PROBE}; return !p.acts.includes('接一个模型') && p.disabled === false && p.examples === 3 ? p : null; })()`, 300) || await fx.evaluate(PROBE);
    ok(back && !back.acts.includes('接一个模型') && back.disabled === false && back.examples === 3,
      `N9 接回来 → 卡片撤掉、重新到访、输入框可用（实测 ${JSON.stringify(back && { acts: back.acts, disabled: back.disabled, examples: back.examples })}）`);
    // N10（走查 U13）：管家视角下提示条不压右栏（修前「引导完成」压着右栏底部的「停止」），而且点击穿过去。
    const toastBox = await fx.evaluate(`import('/js/util.js').then(m => {
      m.toast('提示条位置探针');
      const tray = document.getElementById('toastTray');
      const side = document.getElementById('stewardSide');
      const t = tray.getBoundingClientRect(), s = side ? side.getBoundingClientRect() : null;
      return { pe: getComputedStyle(tray).pointerEvents, right: t.right, bottom: t.bottom, vw: innerWidth, vh: innerHeight, sideLeft: s && s.width ? s.left : null };
    })`);
    ok(Boolean(toastBox) && toastBox.pe === 'none' && toastBox.right < toastBox.vw - 100 && toastBox.bottom <= toastBox.vh - 90
      && (toastBox.sideLeft === null || toastBox.right <= toastBox.sideLeft),
      `N10 管家视角：提示条不压右栏、点击穿透（实测 ${JSON.stringify(toastBox)}）`);
    // N11（走查 U2）：用户自己新开、还没开口的空线程不是「排队」：左栏落「新开的」，右栏不挂「在排队」那一段与插队／并发上限。
    // 反向验证：stewardThreadStateOf 里去掉 threadIsBlank 那一句 → 落回「排队」、⑧ 那一段露出来，N11 红。
    const blank = await fx.request('POST', '/api/sessions', { title: '空线程探针' });
    const blankId = blank && blank.json && blank.json.session && blank.json.session.id;
    const railProbe = `(() => { const row = document.querySelector('#railList .steward-board-thread[data-session-id="${blankId}"]');
      const group = row && row.closest('.rail-group'); return group ? group.dataset.group : null; })()`;
    const blankGroup = await fx.waitForEval(railProbe, 300) || await fx.evaluate(railProbe);
    await fx.evaluate(`(document.querySelector('#railList .steward-board-thread[data-session-id="${blankId}"]') || { click() {} }).click(), true`);
    const drawer = await fx.waitForEval(`(() => { const s = document.getElementById('stewardDrawerState'); const q = document.getElementById('stewardDrawerQueue');
      return s && s.textContent.trim() ? { state: s.textContent.trim(), queueHidden: !q || q.hidden } : null; })()`, 100);
    ok(Boolean(blankId) && blankGroup === 'fresh' && drawer && drawer.state === '还没开始' && drawer.queueHidden === true,
      `N11 空线程落「新开的」、态是「还没开始」、没有排队那一段（实测 组=${blankGroup} ${JSON.stringify(drawer)}）`);
    // N13（走查 P0）：设置页「保存服务商」那条写口。先撤掉端点让那道闸关上（N8a 起主模型已被显式写成空＝命令行引擎），
    // 再在设置页加一张「自定义」卡、填好、保存 —— 不刷新页面、不切视角：闸仍关着（主模型是命令行，判据没错），但卡片
    // 当场换成「改用 X」，不再留着一张「先接一个模型」把人引回向导；点它 → 管家改用那一家，输入框当场可用。
    await fx.request('POST', '/api/config', { activeProvider: '', providers: [] });
    await refreshConfig();
    const regated = await fx.waitForEval(`(() => { const p = ${PROBE}; return p.disabled === true && p.acts.includes('接一个模型') ? p : null; })()`, 300) || await fx.evaluate(PROBE);
    ok(regated && regated.disabled === true && regated.acts.includes('接一个模型'), `N13-0 撤掉端点后又是「先接一个模型」卡、输入框灰（实测 ${JSON.stringify(regated && { acts: regated.acts, disabled: regated.disabled })}）`);
    // N13p（审查发现）：闸的理由变了只重画【一次】。修前 enterVisit 开头那句 syncEngineGate 还拿着旧理由，画完「改用 X」卡
    // 又把「已到访」拨回 false —— 下一个配置事件（随便哪一次 /api/status 重拉、页签切换）再 clearFeed 重画一遍，「改用 X」
    // 失败时 showActProblem 写进卡里的那句原因跟着被抹掉。管家快捷切换（steward-chips）那条写口存完只派【一个】事件，
    // 后面没有 refreshStatus 兜着，门就一直开着。这里在页内同步地连派：理由变 → 卡换成「改用 X」→ 卡里写一句原因 → 再派一个
    // 与闸无关的配置事件 → 那张卡（连同原因）必须原样在；最后把 config 换回去，卡回到「先接一个模型」。
    const reasonOnce = await fx.evaluate(`import('/js/util.js').then(m => {
      const original = window.state.config;
      const useBtn = () => [...document.querySelectorAll('#stewardFeed .steward-act')].find(n => /^改用「/.test(n.textContent.trim())) || null;
      window.state.config = { ...original, activeProvider: '', stewardProviderId: '',
        providers: [{ id: 'probe', label: 'Probe', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', model: 'probe-model', models: [{ id: 'probe-model' }] }] };
      m.announceConfigChanged('probe');
      const btn = useBtn();
      const row = btn && btn.closest('.steward-acts') && btn.closest('.steward-acts').parentNode;
      let note = null;
      if (row) { note = document.createElement('p'); note.className = 'steward-act-problem'; note.textContent = '探针：改用失败的原因'; row.insertBefore(note, btn.closest('.steward-acts')); }
      m.announceConfigChanged('probe-unrelated');
      const out = { swapped: Boolean(btn), cardKept: Boolean(btn && btn.isConnected), noteKept: Boolean(note && note.isConnected),
        disabled: document.getElementById('stewardComposerInput').disabled };
      window.state.config = original;
      m.announceConfigChanged('probe-restore');
      out.restored = [...document.querySelectorAll('#stewardFeed .steward-act')].some(n => n.textContent.trim() === '接一个模型') && !useBtn();
      return out;
    })`);
    ok(reasonOnce && reasonOnce.swapped && reasonOnce.disabled === true, `N13p-1 理由变了（多一个端点、主模型仍是命令行）：一个事件就换成「改用 X」卡（实测 ${JSON.stringify(reasonOnce)}）`);
    ok(reasonOnce && reasonOnce.cardKept && reasonOnce.noteKept, `N13p-2 下一个与闸无关的配置事件不重画那张卡，卡里写的原因还在（实测 ${JSON.stringify(reasonOnce)}）`);
    ok(reasonOnce && reasonOnce.restored, `N13p-3 config 换回去：卡回到「先接一个模型」（实测 ${JSON.stringify(reasonOnce)}）`);
    await fx.evaluate(`(() => { document.getElementById('openSettingsBtn').click(); document.querySelectorAll('#settingsTabs .settings-nav-group').forEach(g => g.classList.add('is-open'));
      const b = document.querySelector('#settingsTabs [data-stab=providers]'); if (b) b.click(); return true; })()`);
    await fx.waitForEval(`!document.getElementById('settingsModal').classList.contains('hidden') ? 1 : null`, 200);
    await typeIn('#providerPresetSelect', 'openai-compatible');
    await clickIn('#addProviderBtn');
    await fx.waitForEval(`document.querySelectorAll('#providersList .prov-card').length === 1 ? 1 : null`, 200);
    await typeIn('#providersList [data-prov-field=baseUrl]', `http://127.0.0.1:${fx.providerPort}/v1`);
    await typeIn('#providersList input[type=password]', 'sk-settings-12345678');
    await typeIn('#providersList textarea', 'fake-model');
    await clickIn('#saveConfigBtn');
    await fx.waitForEval(`(window.state.config.providers || []).length === 1 && !window.state.providersDraftDirty ? 1 : null`, 300);
    await fx.evaluate(`(() => { document.querySelectorAll('#settingsModal [data-close-modal]').forEach(b => b.click()); return true; })()`);
    const reason = await fx.waitForEval(`(() => { const p = ${PROBE}; return p.acts.some(a => /^改用「/.test(a)) ? p : null; })()`, 300) || await fx.evaluate(PROBE);
    ok(reason && !reason.acts.includes('接一个模型') && reason.acts.some(a => /^改用「/.test(a)) && reason.disabled === true,
      `N13a 设置页存好一个端点（主模型仍是命令行）：卡片当场换成「改用 X」，不再是「先接一个模型」（实测 ${JSON.stringify(reason && { acts: reason.acts, disabled: reason.disabled })}）`);
    await fx.evaluate(`(() => { const b = [...document.querySelectorAll('#stewardFeed .steward-act')].find(n => /^改用「/.test(n.textContent.trim())); b && b.click(); return true; })()`);
    const viaSettings = await fx.waitForEval(`(() => { const p = ${PROBE}; return p.disabled === false && !p.acts.some(a => a === '接一个模型' || /^改用「/.test(a)) ? p : null; })()`, 300) || await fx.evaluate(PROBE);
    ok(viaSettings && viaSettings.disabled === false && !/先接一个模型/.test(viaSettings.placeholder),
      `N13b 点「改用 X」→ 管家改用那一家，输入框当场可用（实测 ${JSON.stringify(viaSettings && { acts: viaSettings.acts, disabled: viaSettings.disabled, placeholder: viaSettings.placeholder })}）`);
    ok(fx.exceptions.length === 0, `F1 零未捕获异常（${JSON.stringify(fx.exceptions)}）`);
  } catch (error) {
    fail++;
    console.log('FAIL fatal: ' + (error && error.stack || error));
  } finally {
    if (fx) await fx.close({ keepRoot: fail > 0 });
  }
  console.log('\nSTEWARD NO MODEL BROWSER E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
  process.exit(fail ? 1 : 0);
})();
