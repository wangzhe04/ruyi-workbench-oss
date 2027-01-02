#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// Claude Code stays for who uses it, and nobody else meets it (plan 167, 引4 and 引6), as people see it: real server, real browser.
//   A  somebody new, with the program installed and no service: no page, no menu, no setting speaks of it; a sentence that is typed too early
//      stays in the box, with the way to connect a service; nothing is written into ~/.claude; Ctrl+K finds the switch by its name only
//   B  the switch: the program is looked for at once, the menus have it, its page in the settings is there again; and off again
//   C  the first service is the default, and the sentence is answered
//   D  Ctrl+K says what a choice changes: this thread only; new tasks by the button behind the sentence
//   E  a thread: "stop" stands in its menu only while it runs; the question before deleting names it and says that it does not come back
//   N  the same person in the new look (3.5)
//   S  a first start on a slow computer: the page is open before it is known who uses it, and leaves it out by itself as soon as it is
//   G  the guide of the first start: a small line only, "no key, but a Claude subscription?", and it leads there
//   F  who uses it (one paid answer in the ledger, settings never touched): everything as it was, and nothing is asked
// Who is who: unit/claude-code-use.test.js. 判定行:`CLAUDE CODE OUT OF SIGHT BROWSER E2E: ALL PASS`。CLAUDE_SIGHT_OUT=<folder> keeps a picture of every step.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness'), { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('CLAUDE CODE OUT OF SIGHT BROWSER'), { ok } = runner, q = JSON.stringify;
const windows = process.env.SystemRoot ? [path.join(process.env.SystemRoot, 'System32'), process.env.SystemRoot].join(path.delimiter) : process.env.PATH;
// Text of the page that names the program, a "command line engine", or an English "Provider" in the Chinese page: [place, sentence].
const NAMES = `(() => { const out = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node; while (node = walk.nextNode()) { const text = node.textContent.trim();
  if (/claude|agent cli|命令行引擎|\\bprovider\\b/i.test(text) && node.parentElement.checkVisibility()) out.push([node.parentElement.closest('[data-key], [id]')?.dataset?.key || node.parentElement.closest('[id]')?.id || '', text.slice(0, 90)]); } return out; })()`;

function hands(fx) {
  const ev = expr => fx.evaluate(expr), until = (expr, n = 200) => fx.waitForEval(expr, n); let shots = 0;
  return { ev, until,
    shot: async name => { if (process.env.CLAUDE_SIGHT_OUT) { await sleep(350); fs.writeFileSync(path.join(process.env.CLAUDE_SIGHT_OUT, `${path.basename(fx.root).slice(5, 12)}-${String(++shots).padStart(2, '0')}-${name}.png`), await fx.screenshot()); } },
    click: async expr => { const done = await until(`(() => { const node = ${expr}; if (!node || node.disabled || !node.checkVisibility()) return null; node.click(); return true; })()`, 100); if (!done) ok(false, `not there to click: ${expr}`); },
    type: (id, words) => ev(`(() => { const input = document.getElementById('${id}'); input.focus(); input.value = ${q(words)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`),
    settings: async tab => { await ev(`(document.querySelector('#settingsModal:not(.hidden)') || document.getElementById('openSettingsBtn').click(), document.querySelector('#settingsTabs button[data-stab="${tab}"]').click(), true)`); await sleep(350); },
    menu: async kind => { await ev(`(document.querySelector('#threadChips [data-chip="${kind}"]').click(), true)`); const text = await until(`[...document.querySelectorAll('#threadChips .steward-chip-menu')].find(node => node.checkVisibility())?.innerText || null`); await fx.escape(); return text || ''; },
    palette: async words => { await ev(`document.querySelector('#paletteModal:not(.hidden)') ? true : (document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })), true)`); await until(`document.querySelector('#paletteModal:not(.hidden)') ? 1 : null`);
      await ev(`(() => { const input = document.getElementById('paletteInput'); input.value = ${q(words)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await sleep(250); return ev(`[...document.querySelectorAll('#paletteList .p-label')].map(node => node.textContent)`); },
    config: async () => (await fx.request('GET', '/api/status')).json.config,
  };
}
const tidyAnswer = ({ text, stop }) => { text('服务答的。'); stop(); };

(async () => {
  let fx = null, hold = null;
  /* ── A to E: somebody new ── */
  try {
    const claudeAt = f => path.join(f.home, 'AppData', 'Roaming', 'npm', 'claude.cmd'), env = { PATH: windows, Path: windows, CLAUDE_CLI_PATH: '', WCW_FAKE_CLAUDE: '' };
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-sight-new-', width: 1500, height: 950, config: { newLook: false, providers: [], activeProvider: undefined, engineMode: undefined, stewardThreadBriefV1: false, semanticRetrievalV1: false, schedulerEnabledV1: false },
      provider: async ctx => { if (hold) await hold; tidyAnswer(ctx); }, serverEnv: env,
      async beforeServe(f) { fs.mkdirSync(path.dirname(claudeAt(f)), { recursive: true }); fs.writeFileSync(claudeAt(f), '@exit /b 0\r\n'); Object.assign(env, { APPDATA: path.join(f.home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(f.home, 'AppData', 'Local') }); },
    });
    const { ev, until, shot, click, type, settings, menu, palette, config } = hands(fx);
    const quiet = async where => { const said = await ev(NAMES); ok(said.length === 0, `${where}（${q(said.slice(0, 4))}）`); };
    await until(`window.state.config.useClaudeCode === false ? 1 : null`);
    ok((await config()).useClaudeCode === false, 'A1 新装的、装着 Claude Code 也没用过它：记成没有人在用');
    await fx.setLens('steward'); await sleep(400); await quiet('A2 管家那一页不提它');
    await fx.setLens('classic'); await sleep(400); await quiet('A3 工作台首页不提它');
    await click(`document.getElementById('newSessionBtn')`); await until(`window.state.currentSession?.id ? 1 : null`); await sleep(400); await quiet('A4 新线程不提它'); await shot('new-thread');
    const line = await until(`(node => node.checkVisibility() ? [node.innerText, node.querySelectorAll('button').length] : null)(document.getElementById('modelLine'))`);
    ok(line && /还没接上 AI 服务/.test(line[0]) && line[1] === 1, `A5 输入框上方说要先接一个 AI 服务，只有这一枚按钮（${q(line)}）`);
    await click(`document.getElementById('contextMeter')`);
    ok(await until(`document.querySelector('.ctx-compact-model option')?.textContent`) === '先选一个模型，才能压缩', 'A5b 未选模型时不提供原生压缩');
    await fx.escape();
    await type('promptInput', '帮我看看这个文件夹'); await click(`document.getElementById('sendBtn')`);
    ok(Boolean(await until(`document.getElementById('toastTray').textContent.includes('没有开始') ? 1 : null`)), 'A6 太早说了一句：当场说没有开始'); await sleep(400);
    ok(await ev(`document.getElementById('promptInput').value`) === '帮我看看这个文件夹' && !(await ev(`document.getElementById('messages').innerText`)).includes('帮我看看'), 'A7 话还在输入框里，对话里没有多出失败的一轮'); await quiet('A8 这句提醒也不提它'); await shot('too-early');
    for (const kind of ['model', 'engine']) { const text = await menu(kind); ok(!/claude/i.test(text) && /还没接上 AI 服务/.test(text), `A9 「${kind}」菜单里没有它，说的是先接服务（${text.slice(0, 80)}）`); }
    ok(!(await palette('')).some(row => /claude/i.test(row)), 'A10 Ctrl+K 里没有它');
    ok(!(await palette('设置')).some(row => /claude/i.test(row)), 'A10b 搜索设置也不显示 Claude Code');
    const found = await palette('claude code'); ok(found.some(row => row === '设置 · 使用这台电脑上的 Claude Code'), `A11 按名字找得到那个开关（${q(found)}）`);
    for (const tab of (await ev(`[...document.querySelectorAll('#settingsTabs button[data-stab]')].map(node => node.dataset.stab)`)).filter(name => !['claude', 'migration', 'skills'].includes(name))) {   // bringing things over from it is another matter
      if (tab === 'basic') { await click(`[...document.querySelectorAll('#paletteList .palette-item')].find(node => /Claude Code/.test(node.textContent))`); await until(`document.activeElement?.id === 'setcat_useClaudeCode' ? 1 : null`); ok(await ev(`document.activeElement?.id`) === 'setcat_useClaudeCode', 'A12 点它就到那个开关'); await shot('switch-off'); }
      await settings(tab); const said = (await ev(NAMES)).filter(([place]) => place !== 'useClaudeCode' && place !== 'settingsSecUpdateInstall'); ok(said.length === 0, `A13 设置「${tab}」不提它（${q(said.slice(0, 3))}）`);
    }
    ok(!(await ev(`document.querySelector('#settingsTabs button[data-stab="claude"]').checkVisibility()`)), 'A14 设置里没有「Agent CLI」那一页');
    ok(!fs.existsSync(path.join(fx.home, '.claude')), 'A15 没有往 ~/.claude 写任何东西');

    /* ── B ── */
    await settings('models'); await click(`document.getElementById('setcat_useClaudeCode')`);
    const status = await until(`(text => /找到了/.test(text) ? text : null)(document.getElementById('setcat_useClaudeCode_status')?.textContent || '')`, 500); ok(Boolean(status) && status.includes('claude.cmd'), `B1 打开开关：当场找到了它（${status || await ev(`document.getElementById('setcat_useClaudeCode_status')?.textContent`)}）`); await shot('switch-on');
    ok(await ev(`document.querySelector('#settingsTabs button[data-stab="claude"]').checkVisibility()`) && await ev(`[...document.getElementById('cfgMainProvider').options].some(row => /Claude Code/.test(row.textContent))`), 'B2 它自己那一页和主模型里的一项都回来了');
    await settings('agents'); ok((await ev(NAMES)).some(([, text]) => /\.claude\/agents/.test(text)), 'B3 说到它的那几句也回来了');
    await fx.escape(); await until(`document.querySelector('#settingsModal:not(.hidden)') ? null : 1`);
    ok(/Claude Code/.test(await menu('engine')), 'B4 线程的菜单里有它');
    await settings('models'); await click(`document.getElementById('setcat_useClaudeCode')`); await until(`document.documentElement.dataset.claudeCode === 'off' ? 1 : null`);
    ok((await config()).useClaudeCode === false && await until(`document.querySelector('#settingsTabs button[data-stab="claude"]').checkVisibility() ? null : 1`) === 1, 'B5 再关上：又都收起来了');
    const agents = path.join(fx.home, '.claude', 'agents'), left = await until(`document.getElementById('claudeLeftBehind')?.innerText || null`); await shot('left-behind');
    ok(/角色 \d+ 个/.test(left || '') && fs.readdirSync(agents).length > 5, `B5a 开着时写进它文件夹里的，列在开关下面（${left}）`);
    await click(`document.querySelector('#claudeLeftBehind button')`); ok(await until(`document.getElementById('claudeLeftBehind') ? null : 1`) === 1 && fs.readdirSync(agents).length === 0, 'B5b 点「取出来」就拿走了');
    await fx.escape(); await until(`document.querySelector('#settingsModal:not(.hidden)') ? null : 1`); ok(!/claude/i.test(await menu('engine')), 'B6 菜单里也没有了');

    /* ── C ── */
    const service = (id, label, models) => ({ id, label, type: 'openai-compat', baseUrl: `http://127.0.0.1:${fx.providerPort}`, apiKey: 'browser-fixture-auth-only', model: models[0], models: models.map(name => ({ id: name, label: name })) });
    const first = (await fx.request('POST', '/api/config', { providers: [service('one', '甲服务', ['fake-model', 'fake-large'])], selectFirstChatProvider: true })).json?.config;
    ok(first?.activeProvider === 'one', `C1 先说过一句话的人，接上的第一家也自动成为默认（${first?.activeProvider}）`);
    await fx.reload(); await fx.setLens('classic'); const id = (await fx.request('GET', '/api/sessions')).json.sessions[0].id;
    await click(`document.querySelector('#railList [data-session-id="${id}"] .steward-board-thread-title')`); await until(`window.state.currentSession?.id === '${id}' ? 1 : null`);
    ok(await until(`document.getElementById('modelLine').checkVisibility() ? null : 1`) === 1, 'C2 那条线程不用再选一次');
    await type('promptInput', '帮我看看这个文件夹'); await click(`document.getElementById('sendBtn')`); ok(Boolean(await until(`document.getElementById('messages').innerText.includes('服务答的') ? 1 : null`)), 'C3 有回答了');

    /* ── D ── */
    const rows = await palette('模型'); ok(rows.includes('这条线程改用 甲服务 · fake-large') && !rows.some(row => /claude/i.test(row)), `D1 Ctrl+K 的每一项都说改的是这条线程（${q(rows)}）`);
    await click(`[...document.querySelectorAll('#paletteList .palette-item')].find(node => /fake-large/.test(node.textContent))`);
    const told = await until(`(node => node && /fake-large/.test(node.textContent) ? node.textContent : null)([...document.querySelectorAll('#toastTray .toast')].at(-1))`); ok(/这条线程从下一回合起用 甲服务 · fake-large。新任务不变。/.test(told || ''), `D2 选了以后说清楚改了什么（${told}）`); await shot('palette-chosen');
    ok(await until(`/fake-large/.test(document.querySelector('#threadChips [data-chip="model"]').textContent) ? 1 : null`, 50) === 1, `D2b 线程头上马上就是新的模型（${await ev(`document.querySelector('#threadChips [data-chip="model"]').textContent`)}）`);
    const kept = await config(); ok(kept.providers[0].model === 'fake-model' && kept.lastUsedEngineRoute.model === 'fake-model', 'D3 新任务的默认模型没变');
    await click(`[...document.querySelectorAll('#toastTray .toast button')].find(node => /新任务/.test(node.textContent))`); ok(Boolean(await until(`document.getElementById('toastTray').textContent.includes('新任务改用 甲服务 · fake-large') ? 1 : null`)), 'D4 后面那枚按钮才改新任务，也说一声');
    ok((await config()).providers[0].model === 'fake-large', 'D5 新任务的默认换了');
    // Check the saved thread after clicking the timed button. A live turn can defer the thread write.
    let stored; for (let n = 0; n < 100; n++) {
      stored = (await fx.request('GET', '/api/sessions/' + id)).json?.session;
      if (stored?.engineRoute?.model === 'fake-large' && stored.engineRouteScope === 'thread') break;
      await sleep(100);
    }
    ok(stored?.engineRoute?.model === 'fake-large' && stored.engineRouteScope === 'thread', 'D6 线程自己的模型选择已经保存');

    /* ── E ── */
    const more = () => ev(`(document.querySelector('#railList [data-session-id="${id}"] .steward-board-more')?.click(), true)`), stop = `(node => node ? node.checkVisibility() : null)([...document.querySelectorAll('[data-session-id="${id}"] [data-action="stop"]')].at(-1))`;
    const inMenu = async () => { await more(); await sleep(400); const seen = await ev(`[${stop}, [...document.querySelectorAll('[data-session-id="${id}"] [data-session-action="delete"]')].some(node => node.checkVisibility())]`); await shot('row-menu'); await fx.escape(); await sleep(200); return seen; };
    const idle = await inMenu(); ok(idle[0] === false && idle[1] === true, `E1 没在跑的线程，菜单里没有「停止」（${q(idle)}）`);
    let free; hold = new Promise(resolve => { free = resolve; }); await type('promptInput', '再来一次'); await click(`document.getElementById('sendBtn')`);
    let busy = null; for (let n = 0; n < 20 && busy?.[0] !== true; n++) { await sleep(400); busy = await inMenu(); } ok(busy?.[0] === true, `E2 跑着的时候有（${q(busy)}）`); hold = null; free();
    await until(`[...document.querySelectorAll('#messages .message.assistant')].filter(node => node.innerText.includes('服务答的')).length === 2 ? 1 : null`);
    const name = await ev(`document.querySelector('#railList [data-session-id="${id}"] .steward-board-thread-title').textContent.trim()`);
    await ev(`(window.asked = '', window.confirm = text => { window.asked = text; return false; }, true)`); await more(); await sleep(400); await click(`[...document.querySelectorAll('[data-session-id="${id}"] [data-session-action="delete"]')].at(-1)`);
    const asked = await until(`window.asked || null`); ok(Boolean(name) && asked?.includes(`删除线程「${name}」`) && asked.includes('找不回来') && asked.includes('文件不删'), `E3 删除前问的话里有它的名字，也说了找不回来（${q(asked)}）`);
    ok((await fx.request('GET', '/api/sessions/' + id)).status === 200, 'E4 说不删就不删');

    /* ── N ── */
    await fx.request('POST', '/api/config', { newLook: true }); await fx.reload(); await until(`document.documentElement.dataset.look === 'next' && window.state.currentSession?.id ? 1 : null`); await sleep(400); await quiet('N1 新界面里也不提它'); await shot('new-look');
    for (const kind of ['model', 'permission']) { const text = await menu(kind); ok(text && !/claude/i.test(text), `N2 新界面的「${kind}」菜单也不提它（${text.slice(0, 80)}）`); }
    for (const tab of ['basic', 'security', 'steward', 'models']) { await settings(tab); const said = (await ev(NAMES)).filter(([place]) => place !== 'useClaudeCode'); ok(said.length === 0, `N3 新界面的设置「${tab}」不提它（${q(said.slice(0, 3))}）`); }
    ok(fx.exceptions.length === 0, `E5 页面没有未捕获的异常（${fx.exceptions.join(' | ')}）`);
  } catch (error) { ok(false, '未捕获异常：' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); fx = null; }

  try {
    const id = 'sess_pick1';
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-sight-choice-', width: 1500, height: 950, provider: tidyAnswer,
      config: { newLook: false, engineMode: undefined, newThreadEngine: 'global', semanticRetrievalV1: false, stewardThreadBriefV1: false },
      serverEnv: { PATH: windows, Path: windows, CLAUDE_CLI_PATH: '', WCW_FAKE_CLAUDE: '' },
      beforeServe(f) {
        fs.mkdirSync(path.join(f.home, 'sessions'), { recursive: true });
        fs.writeFileSync(path.join(f.home, 'sessions', id + '.json'), q({ id, cwd: f.work, title: 'Ctrl+K',
          engineRoute: { engine: 'agent', agentCliType: 'claude', model: '' },
          messages: [{ role: 'assistant', engine: 'claude', agentCliType: 'kimi', content: '已完成' }] }));
      },
    });
    const { until, config, palette, click } = hands(fx);
    await until(`typeof window.state.config.useClaudeCode === 'boolean' ? 1 : null`);
    const saved = (await fx.request('GET', '/api/sessions/' + id)).json?.session;
    ok((await config()).useClaudeCode === true && saved?.engineRoute?.agentCliType === 'claude', 'R1 Kimi 回答后选的 Claude Code 在启动后保留');
    await fx.request('POST', '/api/config', { useClaudeCode: false });
    await fx.request('POST', '/api/config', { activeProvider: '', providerChange: { id: 'fake', fields: { models: ['fake-model', 'fake-large'] } } });
    await fx.reload(); await fx.setLens('classic');
    await click(`document.getElementById('newSessionBtn')`);
    await until(`window.state.currentSession?.id && window.state.currentSession.id !== '${id}' ? 1 : null`);
    await palette('fake-large');
    await click(`[...document.querySelectorAll('#paletteList .palette-item')].find(node => /fake-large/.test(node.textContent))`);
    ok(await until(`document.getElementById('toastTray').textContent.includes('新任务也用它') ? 1 : null`) === 1, 'R2 首次选择也用于新任务');
    for (let n = 0; n < 100 && (await config()).activeProvider !== 'fake'; n++) await sleep(100);
    const next = (await fx.request('POST', '/api/sessions', { cwd: fx.work, title: '新任务' })).json?.session;
    ok(next?.engineRoute?.providerId === 'fake' && next.engineRoute.model === 'fake-large', 'R3 跟随全局设置的新任务使用所选的具体模型');
  } catch (error) { ok(false, '未捕获异常：' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); fx = null; }

  /* ── S: a first start on a slow computer ── */
  try {
    const env = { PATH: windows, Path: windows, CLAUDE_CLI_PATH: '', WCW_FAKE_CLAUDE: '' };
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-sight-slow-', width: 1300, height: 900, config: { newLook: false, providers: [], activeProvider: undefined, engineMode: undefined, semanticRetrievalV1: false }, serverEnv: env,
      async beforeServe(f) { const slow = path.join(f.root, 'slow.js'); fs.writeFileSync(slow, `const fs = require('fs'), was = fs.promises.readdir; fs.promises.readdir = async (...args) => { if (/inThreads/.test(new Error().stack)) while (!fs.existsSync(${q(path.join(f.root, 'go-on'))})) await new Promise(done => setTimeout(done, 20)); return was.apply(fs.promises, args); };`); env.NODE_OPTIONS = `--require "${slow.replace(/\\/g, '/')}"`; } });
    const { ev, until, shot, config } = hands(fx); await fx.setLens('classic'); await sleep(400);
    ok((await config()).useClaudeCode === null && await ev(`document.documentElement.dataset.claudeCode || ''`) === '' && !fs.existsSync(path.join(fx.home, '.claude')), 'S1 还不知道有没有人在用：页面先照旧，也还没有往 ~/.claude 写东西'); await shot('still-looking');
    fs.writeFileSync(path.join(fx.root, 'go-on'), ''); ok(await until(`document.documentElement.dataset.claudeCode === 'off' ? 1 : null`, 600) === 1, 'S2 一知道没有人在用，开着的页面自己就不提它了');
    await sleep(400); const said = await ev(NAMES); ok(said.length === 0 && await ev(`window.state.config.useClaudeCode`) === false, `S3 首页的字也换过来了（${q(said.slice(0, 4))}）`); await shot('known');
    ok(!fs.existsSync(path.join(fx.home, '.claude')), 'S4 后来也没有往 ~/.claude 写任何东西');
    await fx.request('POST', '/api/config', { useClaudeCode: true });
    ok(await until(`window.state.config.useClaudeCode === true && !document.documentElement.dataset.claudeCode ? 1 : null`) === 1, 'S4b 另一处打开开关后，本页也能选 Claude Code');
    const missing = path.join(fx.root, 'missing', 'claude.exe');
    await fx.request('POST', '/api/config', { claudePath: missing });
    await fx.reload(); await hands(fx).settings('models');
    const failed = await until(`document.getElementById('setcat_useClaudeCode_status')?.textContent.includes(${q(missing)}) ? document.getElementById('setcat_useClaudeCode_status').textContent : null`);
    ok(failed && failed.includes('无法') && !failed.includes('找到了'), 'S4c 指定的路径无法启动时显示路径和失败原因');
    ok(fx.exceptions.length === 0, `S5 页面没有未捕获的异常（${fx.exceptions.join(' | ')}）`);
  } catch (error) { ok(false, '未捕获异常：' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); fx = null; }

  /* ── G: the guide of the first start ── */
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-sight-guide-', width: 1300, height: 900, config: { newLook: false, providers: [], activeProvider: undefined, engineMode: undefined, onboarding: undefined, stewardEnabledV1: false, semanticRetrievalV1: false }, serverEnv: { PATH: windows, Path: windows, CLAUDE_CLI_PATH: '', WCW_FAKE_CLAUDE: '' } });
    const { ev, until, shot, click, config } = hands(fx), titles = `[...document.querySelectorAll('.onboard-wiz-engine .onboard-wiz-cards button')].map(node => [node.innerText.split('\\n')[0], node.getAttribute('aria-pressed') || node.getAttribute('aria-checked') || String(node.className.includes('selected'))])`;
    await click(`document.querySelector('.onboard-start-guide')`); await until(`document.querySelector('.onboard-wiz-language') ? 1 : null`); await click(`document.querySelector('.onboard-wiz-next')`); await until(`document.querySelector('.onboard-wiz-engine') ? 1 : null`); await shot('guide');
    const before = await ev(titles), summary = await ev(`document.querySelector('.onboard-wiz-details summary').textContent`);
    ok(before.length === 2 && !/claude|命令行/i.test(q(before)) && summary === '没有密钥，只有 Claude 订阅？', `G1 引擎这一步两张卡，下面一行小字（${q(before)} ${summary}）`);
    await click(`document.querySelector('.onboard-wiz-details summary')`); await click(`document.querySelector('.onboard-wiz-details button')`);
    const after = await until(`(list => list.length === 3 ? list : null)(${titles})`); await shot('guide-claude');
    ok(Boolean(after) && /命令行/.test(after[2][0]) && after[2][1] === 'true' && (await config()).useClaudeCode === true, `G2 点了那一行里的按钮：多出它的一张卡，已经选中（${q(after)}）`); ok(fx.exceptions.length === 0, `G3 页面没有未捕获的异常（${fx.exceptions.join(' | ')}）`);
  } catch (error) { ok(false, '未捕获异常：' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); fx = null; }

  /* ── F: who uses it ── */
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-sight-user-', width: 1500, height: 950, config: { newLook: false, providers: [], activeProvider: undefined, engineMode: undefined, semanticRetrievalV1: false }, provider: tidyAnswer, serverEnv: { PATH: windows, Path: windows, CLAUDE_CLI_PATH: '', WCW_FAKE_CLAUDE: '', RUYI_USAGE_CACHE: '0' },
      async beforeServe(f) { fs.mkdirSync(path.join(f.home, 'usage'), { recursive: true }); fs.writeFileSync(path.join(f.home, 'usage', '2026-10.jsonl'), JSON.stringify({ ts: '2026-10-02T08:00:00.000Z', sessionId: 'sess_deleted', engine: 'claude', provider: 'claude-cli', model: '', inTok: 12, outTok: 30, cost: 0.01, currency: 'USD', kind: 'turn' }) + '\n'); },
    });
    const { ev, until, shot, click, settings, menu, palette, config } = hands(fx);
    await until(`window.state.config.useClaudeCode === true ? 1 : null`); const now = await config();
    ok(now.useClaudeCode === true && now.activeProvider === '', `F1 用过它的人：认出来了，默认没有被改写（${q([now.useClaudeCode, now.activeProvider])}）`);
    await fx.setLens('classic'); await click(`document.getElementById('newSessionBtn')`); await until(`window.state.currentSession?.id ? 1 : null`); await sleep(400); await shot('user');
    ok(await ev(`document.getElementById('threadChips').innerText.includes('Claude Code') && !document.getElementById('modelLine').checkVisibility()`), 'F2 新线程照旧用它，没有让他再选一次');
    ok(/Claude Code/.test(await menu('engine')) && (await palette('claude')).includes('这条线程改用 Claude Code · 默认'), 'F3 菜单和 Ctrl+K 里照旧有它'); await fx.escape();
    await settings('models'); ok(await ev(`document.getElementById('setcat_useClaudeCode').checked && document.querySelector('#settingsTabs button[data-stab="claude"]').checkVisibility()`), 'F4 开关是开着的，它那一页也在');
    ok(fs.existsSync(path.join(fx.home, '.claude', 'agents')), 'F5 往它的文件夹里写的照旧'); ok(fx.exceptions.length === 0, `F6 页面没有未捕获的异常（${fx.exceptions.join(' | ')}）`);
  } catch (error) { ok(false, '未捕获异常：' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
