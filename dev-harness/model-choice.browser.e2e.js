#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// "No model is chosen" and threads of a program that Ruyi does not start any more, as a person sees them (plan 167, 引1): real server,
// real browser, real mouse. Every button is pressed where it is drawn.
//   M1 a thread of Kimi Code: its answers and its name as before, a line above the input box says why nobody answers; a message is not sent and
//      stays in the box, and nothing goes to any service
//   M2 no model chosen: the settings say so and offer no Kimi Code; a thread without a model says so too
//   M3 "choose a model" opens the menu with the models of the services; after the choice the line says once what does not come along,
//      the next message is answered and carries the history
//   M4 the thread that had none follows the first choice
//   M5 a schedule that wanted to go on in such a thread is paused and leaves a card in the list of what waits; the card leads to the thread
//   M6 the column of the steward: the same line, its menu, the same refusal
//   M7 after a choice in the settings the entry "no model chosen" is gone
//   M8 untouched settings (they give Claude Code), Kimi Code picked in threads only: a thread made then goes to the service chosen later, also for a schedule
// What the server does: unit/model-choice.test.js. 判定行:`MODEL CHOICE BROWSER E2E: ALL PASS`。MODEL_CHOICE_OUT=<folder> keeps a picture of every step.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness'), { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('MODEL CHOICE BROWSER'), { ok } = runner, q = JSON.stringify;

(async () => {
  let fx = null; const threads = {}, asked = [];
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-model-choice-', width: 1500, height: 950,
      config: { newLook: false, activeProvider: '', agentCliType: 'kimi', model: '', stewardEnabledV1: true, stewardPollMs: 120000, stewardThreadBriefV1: false, uiMode: 'pro', schedulerEnabledV1: true, semanticRetrievalV1: false },
      provider: ({ messages, text }) => { asked.push(q(messages)); text('这次由服务来答。'); },
      async prepare(f) {
        const kimi = { engine: 'agent', agentCliType: 'kimi', model: '' };
        for (const name of ['Kimi 甲', 'Kimi 乙', 'Kimi 丙']) threads[name] = (await f.request('POST', '/api/sessions', { title: name, cwd: f.work, engineRoute: kimi, messages: [{ role: 'user', content: '以前说过的话 ' + name }, { role: 'assistant', content: '以前的回答 ' + name, engine: 'claude', agentCliType: 'kimi' }] })).json?.session?.id;
        threads['没有模型'] = (await f.request('POST', '/api/sessions', { title: '没有模型', cwd: f.work })).json?.session?.id;
        ok(Object.values(threads).every(Boolean), 'M0 三条 Kimi 的对话，一条没有模型的');
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n);
    let shots = 0; const shot = async name => { if (process.env.MODEL_CHOICE_OUT) { await sleep(350); fs.writeFileSync(path.join(process.env.MODEL_CHOICE_OUT, String(++shots).padStart(2, '0') + '-' + name + '.png'), await fx.screenshot()); } };
    const press = async (what, expr) => {
      // It has to stand still, too: a line that appears above it moves it between the look and the press.
      const place = await until(`(async () => { const node = ${expr}; if (!node || node.disabled || !node.checkVisibility()) return null; const top = node.getBoundingClientRect().top; await new Promise(resolve => setTimeout(resolve, 120)); if (node.getBoundingClientRect().top !== top) return null; node.scrollIntoView({ block: 'nearest' }); const box = node.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2, hit = document.elementFromPoint(x, y);
        return box.width > 4 && box.height > 4 && hit && (hit === node || node.contains(hit)) ? { x, y } : null; })()`, 100);
      if (!place) { ok(false, `「${what}」按不到（${await ev(`(() => { const node = ${expr}; if (!node) return 'not on the page; open menus: ' + [...document.querySelectorAll('.steward-chip-menu')].filter(menu => menu.checkVisibility()).length; const box = node.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return JSON.stringify({ disabled: !!node.disabled, visible: node.checkVisibility(), box: [box.left, box.top, box.width, box.height].map(Math.round), window: [innerWidth, innerHeight], hit: hit && hit.outerHTML.slice(0, 160) }); })()`)}）`); await shot('stuck'); throw Error('not pressable: ' + what); }
      for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x: place.x, y: place.y, button: 'left', clickCount: 1 });
    };
    const button = (host, word) => `[...document.querySelectorAll('${host} button')].find(node => node.textContent.trim().startsWith(${q(word)}))`;
    const row = name => `document.querySelector('#railList [data-session-id="${threads[name]}"] .steward-board-thread-title')`;
    const open = async name => { await press('线程 ' + name, row(name)); return until(`window.state.currentSession?.id === '${threads[name]}' ? 1 : null`); };
    const line = (id, word) => until(`(() => { const node = document.getElementById('${id}'); return node && node.checkVisibility() && node.textContent.includes(${q(word)}) ? node.textContent : null; })()`), noLine = id => until(`document.getElementById('${id}').checkVisibility() ? null : 1`);
    const type = (id, words) => ev(`(() => { const input = document.getElementById('${id}'); input.focus(); input.value = ${q(words)}; input.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const boxOf = id => ev(`document.getElementById('${id}').value`), route = async name => (await fx.request('GET', '/api/sessions/' + threads[name])).json?.session?.engineRoute;
    const model = host => `[...document.querySelectorAll('${host} .steward-chip-menu .steward-chip-option:not([data-engine-key])')].find(node => node.checkVisibility() && node.textContent.includes('Fake'))`;
    const menuText = host => ev(`[...document.querySelectorAll('${host} .steward-chip-menu')].find(node => node.checkVisibility())?.textContent || ''`);

    await fx.setLens('classic'); await until(`${row('Kimi 甲')} ? 1 : null`);

    /* ── M1 ── */
    await open('Kimi 甲');
    const why = await line('modelLine', '如意不再启动那个程序了'); ok(Boolean(why) && why.includes('这条对话以前靠电脑上的 Kimi Code 程序回答') && why.includes('选一个模型就能接着聊') && why.includes('选模型'), `M1.1 输入框上方说清为什么没人答、怎么办（${why}）`); await shot('retired');
    ok(await ev(`(() => { const a = document.getElementById('modelLine').getBoundingClientRect(), b = document.getElementById('promptInput').getBoundingClientRect(); return a.bottom <= b.top + 1 && a.left >= 0 && a.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth; })()`), 'M1.2 它在输入框上方，不压着、不撑宽');
    const drawn = await ev(`[...document.querySelectorAll('#messages .message.assistant')].at(-1)?.textContent || ''`);
    ok(drawn.includes('以前的回答 Kimi 甲') && drawn.includes('Kimi Code'), `M1.3 旧的回答照旧，写着是 Kimi Code 答的（${drawn}）`);
    await type('promptInput', '还有一件事要问'); await press('发送', `document.getElementById('sendBtn')`);
    ok(Boolean(await until(`document.getElementById('toastTray')?.textContent.includes('没有开始') || document.body.innerText.includes('没有开始。这条对话以前靠 Kimi Code 回答') ? 1 : null`)), 'M1.4 发送：当场说没有开始、为什么'); await shot('refused');
    ok(await until(`document.getElementById('promptInput').value === '还有一件事要问' ? 1 : null`) === 1, 'M1.5 话还在输入框里');
    ok((await fx.request('GET', '/api/sessions/' + threads['Kimi 甲'])).json?.session?.messages.length === 2 && asked.length === 0, `M1.6 线程里没有多出一回合，也没有问过任何服务（${asked.length}）`);

    /* ── M2 ── */
    await open('没有模型'); ok(Boolean(await line('modelLine', '还没选模型')), 'M2.1 没有模型的线程：同一行说还没选模型'); await shot('none');
    await ev(`(document.getElementById('openSettingsBtn').click(), true)`); await until(`document.querySelector('#settingsModal:not(.hidden)') ? 1 : null`); await ev(`(document.querySelector('#settingsTabs button[data-stab="models"]').click(), true)`);   // its group may be folded
    const main = await until(`(() => { const s = document.getElementById('cfgMainProvider'); return s && s.checkVisibility() && s.options.length ? [...s.options].map(o => [o.value, o.textContent, o.selected]) : null; })()`);
    ok(main && main[0][1] === '还没选模型' && main[0][2] && await ev(`(s => s.disabled && s.selectedOptions[0].textContent)(document.getElementById('cfgMainModel'))`) === '还没选模型' && !main.some(o => /Kimi Code|Claude Code/.test(o[1])), `M2.2 设置里主模型：还没选模型；没有 Kimi Code 可选，也没有从没用过的 Claude Code（${JSON.stringify(main)}）`); await shot('settings');
    ok(!/Kimi Code/.test(await ev(`document.getElementById('stab-claude')?.textContent || ''`)), 'M2.3 命令行引擎那一页不再提 Kimi Code');
    await fx.escape(); await until(`document.querySelector('#settingsModal:not(.hidden)') ? null : 1`);

    /* ── M3 ── */
    await open('Kimi 甲'); ok(await boxOf('promptInput') === '还有一件事要问', 'M3.0 换线程回来，话还在');
    await press('选模型', button('#modelLine', '选模型')); await until(`${model('#threadChips')} ? 1 : null`); await shot('menu'); const menu = await menuText('#threadChips');
    ok(/Fake/.test(menu) && !/Kimi Code|Claude Code/.test(menu) && !/思考强度/.test(menu), `M3.1 菜单里有服务的模型，没有 Kimi Code 和从没用过的 Claude Code，也没有一格谁也不归的思考强度（${menu.slice(0, 200)}）`);
    await press('服务的模型', model('#threadChips')); ok(Boolean(await line('modelLine', '它看过的文件和跑过的命令，新模型不知道，需要时会再看一遍')), 'M3.2 选好之后说一次什么没有带过去'); await shot('chosen');
    ok((await route('Kimi 甲'))?.engine === 'openai', 'M3.3 这条线程换到了服务上'); ok(asked.length === 0, 'M3.4 选模型本身不发任何话');
    await press('发送', `document.getElementById('sendBtn')`); ok(Boolean(await until(`[...document.querySelectorAll('#messages .message.assistant')].at(-1)?.textContent.includes('这次由服务来答') ? 1 : null`)), 'M3.5 接着聊：有回答');
    ok(asked.length > 0 && asked[0].includes('以前说过的话 Kimi 甲') && asked[0].includes('以前的回答 Kimi 甲') && asked[0].includes('还有一件事要问') && !asked.join().includes('Kimi 乙'), 'M3.6 带着自己以前的话，只有自己的'); ok(Boolean(await noLine('modelLine')), 'M3.7 那一行收起来了'); await shot('answered');

    /* ── M4 ── */
    await open('没有模型'); ok(Boolean(await noLine('modelLine')), 'M4.1 第一次选的模型也归还没有模型的线程：那一行没了');
    await open('Kimi 乙'); ok(Boolean(await line('modelLine', '如意不再启动那个程序了')), 'M4.2 别的 Kimi 对话不会被悄悄换掉');

    /* ── M5 ── */
    const before = asked.length, task = (await fx.request('POST', '/api/scheduler/tasks', { title: '每天整理', schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'prompt', text: '整理一下' }, target: { mode: 'existing-session', sessionId: threads['Kimi 乙'] } })).json?.task;
    await fx.request('POST', `/api/scheduler/tasks/${task.id}/run-now`, {});
    const state = async () => (await fx.request('GET', '/api/scheduler/tasks')).json?.tasks?.find(item => item.id === task.id)?.state; let now; for (let n = 0; n < 100 && (now = await state())?.enabled !== false; n++) await sleep(100);
    ok(now.enabled === false && now.consecutiveFailures === 0, `M5.1 定时任务暂停了，不算失败（${JSON.stringify(now).slice(0, 200)}）`); ok(asked.length === before, 'M5.2 没有一句话发出去');
    await fx.setLens('steward');
    ok(Boolean(await until(`document.getElementById('stewardDrawer').dataset.sessionId === '${threads['Kimi 乙']}' && document.getElementById('stewardDrawerStopBtn').hidden && document.getElementById('stewardDrawerQueue').hidden ? 1 : null`)), 'M5.3a 右栏不说它在排队，也没有一枚停不了任何东西的「停止」');
    await ev(`(document.getElementById('stewardDecisionsBtn').click(), true)`);
    const card = `.steward-decisions-modal .steward-decision[data-session-id="${threads['Kimi 乙']}"], .steward-decisions-modal .steward-decision`;
    ok(Boolean(await until(`document.querySelector(${q(card)}) ? 1 : null`)), 'M5.3 「等你」的清单里有一张卡'); await ev(`(() => { const row = document.querySelector(${q(card)}); if (!row.open) row.querySelector('summary').click(); return true; })()`); await sleep(200); await shot('card');
    const text = await ev(`document.querySelector('.steward-decisions-modal')?.textContent || ''`); ok(text.includes('选模型') && text.includes('一条定时任务要在这里开工，这次没有跑，任务已经暂停') && !text.includes('这个来源暂时'), `M5.4 说清楚谁在等、等什么（${text.slice(0, 300)}）`);
    await press('卡片上的选模型', button('.steward-decision-model', '选模型')); ok(Boolean(await until(`window.state.currentSession?.id === '${threads['Kimi 乙']}' && !document.querySelector('.steward-decisions-modal') ? 1 : null`)) && Boolean(await line('modelLine', '如意不再启动那个程序了')), 'M5.5 点它就到那条线程，那一行在等着');

    /* ── M6 ── */
    await fx.setLens('steward'); await ev(`(${row('Kimi 丙')}.click(), true)`); await until(`document.getElementById('stewardDrawer').dataset.sessionId === '${threads['Kimi 丙']}' ? 1 : null`);
    ok(Boolean(await line('stewardDrawerModelLine', '如意不再启动那个程序了')), 'M6.1 管家右栏：输入框上方同一行'); await shot('column');
    await type('stewardDrawerInput', '右栏里的一句话'); await press('右栏发送', `document.getElementById('stewardDrawerSendBtn')`);
    ok(Boolean(await until(`document.body.innerText.includes('没有开始。这条对话以前靠 Kimi Code 回答') ? 1 : null`)), 'M6.2 右栏发送：同样当场说为什么'); ok(await boxOf('stewardDrawerInput') === '右栏里的一句话' && asked.length === before, 'M6.3 话还在，没有发出去'); await shot('column-refused');
    await press('右栏的选模型', button('#stewardDrawerModelLine', '选模型')); ok(Boolean(await until(`${model('#stewardDrawer')} ? 1 : null`)), 'M6.3a 右栏的模型菜单打开了，里面有那个服务的模型'); await shot('column-menu'); await press('右栏里的服务模型', model('#stewardDrawer'));
    ok(Boolean(await line('stewardDrawerModelLine', '新模型不知道，需要时会再看一遍')) && (await route('Kimi 丙'))?.engine === 'openai', 'M6.4 选好：同样说一次'); await shot('column-chosen');
    ok(fx.exceptions.length === 0, `M6.5 页面没有未捕获的异常（${fx.exceptions.join(' | ')}）`);

    /* ── M7：设置里选过一次以后，「还没选模型」那一项就没有了 ── */
    await fx.setLens('classic'); await ev(`(document.getElementById('openSettingsBtn').click(), true)`); await until(`document.querySelector('#settingsModal:not(.hidden)') ? 1 : null`); await ev(`(document.querySelector('#settingsTabs button[data-stab="models"]').click(), true)`);
    const options = () => ev(`[...document.getElementById('cfgMainProvider').options].map(o => [o.value, o.textContent])`);
    await until(`(s => s.checkVisibility() && s.options.length ? 1 : null)(document.getElementById('cfgMainProvider'))`);
    ok((await options()).some(o => o[0] === ''), 'M7.1 设置的默认还是「还没选模型」');
    await ev(`(() => { const s = document.getElementById('cfgMainProvider'); s.value = 'fake'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    const stored = async () => (await fx.request('GET', '/api/status')).json?.config;
    for (let n = 0; n < 100 && (await stored())?.activeProvider !== 'fake'; n++) await sleep(100);
    ok(Boolean(await until(`[...document.getElementById('cfgMainProvider').options].some(o => o.value === '') || document.getElementById('cfgMainModel').disabled ? null : 1`, 50)), `M7.2 存下以后列表重画：不再有「还没选模型」（${JSON.stringify(await options())}）`); await shot('settings-chosen');
  } catch (error) { ok(false, '未捕获异常：' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }

  /* ── M8：设置从没动过（给出的是 Claude Code），Kimi Code 只在线程里选过；那时建的线程，跟着后来选的走 ── */
  let second = null; const capture = () => path.join(second.root, 'claude-was-started.json'), words = [], ids = {}; let env = {};
  try {
    second = await startBrowserFixture({
      ok, prefix: 'ruyi-model-unrouted-',
      // As 3.3 writes it for who never touched the settings: agentCliType is not in the file.
      config: { newLook: false, activeProvider: '', lastUsedEngineRoute: { engine: 'agent', agentCliType: 'kimi', model: '' }, schedulerEnabledV1: true, semanticRetrievalV1: false },
      provider: ({ messages, text }) => { words.push(q(messages)); text('服务答的。'); },
      serverEnv: env, async beforeServe(f) { env.WCW_FAKE_CLAUDE = process.env.RUYI_TEST_FAKE_CLAUDE || path.join(__dirname, '..', 'ruyi-workbench', 'tools', 'fake-claude.js'); env.WCW_FAKE_ARGV_CAPTURE = path.join(f.root, 'claude-was-started.json'); },
    });
    const fx2 = second, post = (url, body) => fx2.request('POST', url, body);
    const created = async body => (await post('/api/sessions', { cwd: fx2.work, ...body })).json?.session;
    ids.u = (await created({ title: 'U', engineRoute: { engine: 'agent', agentCliType: 'kimi', model: '' }, messages: [{ role: 'assistant', content: '以前的回答', engine: 'claude', agentCliType: 'kimi' }] }))?.id;
    const t = await created({ title: 'T' }); ids.t = t?.id;
    ok(Boolean(ids.u && ids.t && !t.engineRoute), 'M8.1 没选模型时建的线程没有路由');
    const task = (await post('/api/scheduler/tasks', { title: '每天整理', schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'prompt', text: '定时递的话' }, target: { mode: 'existing-session', sessionId: ids.t } })).json?.task;
    await fx2.request('PATCH', '/api/sessions/' + ids.u, { engineRoute: { engine: 'openai', providerId: 'fake', model: 'fake-model' }, engineRouteScope: 'thread' });
    const chosen = async () => (await fx2.request('GET', '/api/status')).json?.config?.lastUsedEngineRoute?.providerId;   // noted beside the request, not inside it
    for (let n = 0; n < 100 && (await chosen()) !== 'fake'; n++) await sleep(100);
    const n = await created({ title: 'N' });
    ok(n?.engineRoute?.providerId === 'fake', `M8.2 别的线程里选了服务：新线程跟着用（${q(n?.engineRoute)}）`);
    await post(`/api/scheduler/tasks/${task.id}/run-now`, {});
    const last = async () => (await fx2.request('GET', '/api/scheduler/tasks')).json?.tasks?.find(item => item.id === task.id)?.state?.lastResult;
    for (let n = 0; n < 200 && !(await last()); n++) await sleep(100);
    ok(words.some(w => w.includes('定时递的话')) && !fs.existsSync(capture()), `M8.3 指着那条线程的定时任务：话交给服务，Claude Code 没有被启动（结果 ${await last()}）`);
    // 服务从设置里删掉：从没动过的设置不能因此变回 Claude Code；指着那条线程的、和要开新线程的定时任务都停下。
    await post('/api/config', { providers: [] }); words.length = 0;
    const fresh = (await post('/api/scheduler/tasks', { title: '新对话里做', schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'prompt', text: '删掉以后递的话' }, target: { mode: 'new-thread' } })).json?.task;
    for (const item of [task, fresh]) await post(`/api/scheduler/tasks/${item.id}/run-now`, {});
    const of = async id => (await fx2.request('GET', '/api/scheduler/tasks')).json?.tasks?.find(item => item.id === id)?.state;
    for (let n = 0; n < 200 && !((await of(fresh.id))?.lastResult && (await of(task.id))?.lastResult === 'skipped'); n++) await sleep(100);
    ok(!fs.existsSync(capture()) && words.length === 0, `M8.4 服务删掉以后：Claude Code 没有被启动，也没有话发给服务（新线程任务 ${(await of(fresh.id))?.lastResult}）`);
    ok(!(await created({ title: 'N2' }))?.engineRoute, 'M8.5 之后的新对话是「还没选模型」');
  } catch (error) { ok(false, '未捕获异常：' + (error && error.stack || error)); }
  finally { if (second) await second.close(); }
  runner.done({ exit: true });
})();
