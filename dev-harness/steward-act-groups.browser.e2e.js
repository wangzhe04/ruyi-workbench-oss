#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home');
// 2026-12-22 用户:「管家有时候给出的按钮似乎和说的不对,尤其是在信息和按钮多的时候」。两个病根都在画按钮这一步:后端给三枚、前端只画两枚,
// 第三枚悄悄没了;按下一枚,整排都换成回执,别的线程的按钮跟着消失。真页面里看:
//   G1 五枚按钮一枚不少;G2 两条线程各成一组,组头写明是哪条;G3 按下一枚只落定它那一组,另一条线程的按钮还在、还按得动;
//   G4 只有一枚「去线程里看」时不加组头;G5 被挡下来变成按钮的那一枚,旁边说得清为什么要你点;
//   G6 不属于任何线程的按钮(定时任务、设置)按它要动的那一样东西分组:停了日报,停周报那枚还在;说的是同一样的几枚仍是一组;
//   G7 「放行」的确认面板逐项列出要执行的东西(人话工具名、命令、参数、多行内容),确认键就叫「放行」;
//   G8 没办成时说人话:登记过的说清楚怎么回事,没登记的内部代号也不露给用户;
//   G9 没登记的码:服务端给了人话就照着说,写给模型看的话、程序报错不给用户看;已经处理过的请求把按钮收起,没存下来的说可以再试;
//   G10 同一条线程的几枚:只有互为另一个答案的(同一条请求的放行与拒绝、同一项设置的两个值、「先不用」)一起落定,「去线程里看」一直在;
//   G11 英文界面里,改线程权限的按钮、确认行、回执都是英文;G12 替用户答提问的按钮先摆出题目与答案,确认键叫「就这么答」;
//   G13 线程在等一个选择、话递不进去:说清要在卡片上选,按钮换成打开这条线程。
//   G15 他自己调工具做的、被挡回来的、摆不下成按钮的(4.0):回答下面各有一行,写着是哪条线程;摆不下的超过三件,其余合成一行写明几件。刷新以后一样。
//   G14 改一条线程的记忆:先逐条摆出给它记住哪句、不再给它哪句,取消就一个请求都不发;不说成「放行」。
const fs = require('fs');
const path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const runner = createRunner('STEWARD ACT GROUPS BROWSER'), { ok } = runner;

(async () => {
  let ids = {}, sched = {}, pending = '';
  const asks = [{ permissionMode: 'default' }, { stewardAutoActions: { retry: false } }, { activeProvider: 'other' }, { enableMcpDropIn: true }, { engineMode: 'print' }, { compactModel: 'm3' }, { stewardThreadBriefV1: true }, { subagentPreferredModel: 'm4' }, { browserAutomation: { target: 'edge' } }, { agentCliType: 'kimi' }, { compactProviderId: 'other' }];
  const told = () => [['steward_thread_rename', { sessionId: ids.ledger, title: '对账第三版' }], ['steward_run_action', { missionId: ids.weekly, runId: 'run_none', action: 'pause' }], ...asks.map(patch => ['steward_config_set', { patch }])];
  const reply = body => JSON.stringify({ why: '看了两条线程', acts: [], actions: [], ...body });
  const fx = await startBrowserFixture({
    prefix: 'ruyi-actgroup-', ok, config: { newLook: false, permissionMode: 'auto', stewardEnabledV1: true, stewardPollMs: 120000, uiMode: 'pro', stewardThreadBriefV1: false, onboarding: { completedAt: '2026-09-13T00:00:00.000Z', version: 1, skipped: false } },
    provider(c) {
      const last = String(JSON.stringify(c.messages.at(-1)?.content) || ''), from = c.messages.findLastIndex(m => m.role === 'user');
      if (/TOLDALL/.test(JSON.stringify(c.messages[from]?.content) || '')) { const step = told()[c.messages.slice(from).filter(m => m.role === 'tool').length]; if (step) return c.toolCall(...step, 'told_' + c.messages.length); c.text(reply({ say: '理好了。' })); return c.stop(); }
      if (/MANY/.test(last)) c.text(reply({ say: '周报和对账两条都在等你。', acts: [
        { label: '去线程里看', kind: 'open_thread', sessionId: ids.weekly }, { label: '去线程里看', kind: 'open_thread', sessionId: ids.ledger },
        { label: '接着办', kind: 'tool', tool: 'steward_thread_rename', args: { sessionId: ids.weekly, title: '周报第二版' }, primary: true },
        { label: '停掉它', kind: 'tool', tool: 'steward_thread_stop', args: { sessionId: ids.ledger } }, { label: '改个名', kind: 'tool', tool: 'steward_thread_rename', args: { sessionId: ids.ledger, title: '对账第二版' } }] }));
      else if (/ONE/.test(last)) c.text(reply({ say: '周报跑完了。', acts: [{ label: '去线程里看', kind: 'open_thread', sessionId: ids.weekly }] }));
      else if (/BLOCKED/.test(last)) c.text(reply({ say: '我把周报放开。', actions: [{ tool: 'steward_thread_permission', args: { sessionId: ids.weekly, permissionMode: 'bypass' } }] }));
      else if (/SCHEDULES/.test(last)) c.text(reply({ say: '两条定时任务都可以停。', acts: [
        { label: '停掉日报', kind: 'tool', tool: 'steward_schedule_pause', args: { id: sched.daily } }, { label: '删掉日报', kind: 'tool', tool: 'steward_schedule_delete', args: { id: sched.daily } },
        { label: '停掉周报', kind: 'tool', tool: 'steward_schedule_pause', args: { id: sched.weekly } },
        { label: '开大一点', kind: 'tool', tool: 'steward_config_set', args: { patch: { stewardMaxParallelThreads: 7 } } }, { label: '改短一点', kind: 'tool', tool: 'steward_config_set', args: { patch: { stewardMaxParallelThreads: 2 } } }] }));
      else if (/ALLOWIT/.test(last)) c.text(reply({ say: '它停着等你放行。', acts: [{ label: '放行', kind: 'tool', tool: 'steward_decide', args: { missionId: ids.stuck, interventionId: pending, action: 'allow' } }] }));
      else if (/WRITEIT/.test(last) && !c.answered) return c.toolCall('file_write', { path: path.join(ids.work, 'note.txt'), content: 'first\nsecond' });
      else c.text('好的');
      c.stop();
    },
  });
  ids.work = fx.work;
  const ev = expr => fx.evaluate(expr), sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const api = (method, route, body) => ev(`fetch(${JSON.stringify(route)}, { method: ${JSON.stringify(method)}, headers: { 'content-type': 'application/json', 'x-wcw-token': window.__WCW_TOKEN__ || document.querySelector('meta[name="wcw-token"]')?.content || '' }, ${body ? `body: ${JSON.stringify(JSON.stringify(body))}` : ''} }).then(r => r.json())`);
  // 管家自己也会说一句「有一条要看」(带「知道了」):那不是对这句话的答复,不算。忙的时候一回合能过八秒。
  const LAST = `(() => { const rows = [...document.querySelectorAll('#stewardFeed .steward-msg-ruyi')].filter(r => r.querySelector('.steward-act-group') && ![...r.querySelectorAll('.steward-act')].some(b => b.textContent === '知道了')); const row = rows.at(-1); return row ? { n: rows.length, groups: [...row.querySelectorAll('.steward-act-group')].map(g => ({ about: g.querySelector('.steward-act-about')?.textContent || '', need: g.querySelector('.steward-act-need')?.textContent || '', acts: [...g.querySelectorAll('.steward-act')].map(b => b.textContent), off: [...g.querySelectorAll('.steward-act')].filter(b => b.disabled).length, receipt: g.querySelector('.steward-receipt')?.textContent || '', problem: g.querySelector('.steward-act-problem')?.textContent || '', ask: g.querySelector('.steward-act-ask')?.textContent || '' })) } : { n: 0, groups: [] }; })()`;
  const ROUND = 1500;   // how often to look (40 ms apart) for what a round of the steward brings: his first one takes more than 8 s on a computer at full load
  const say = async words => {
    const before = (await ev(LAST)).n;
    await ev(`(() => { const i = document.getElementById('stewardComposerInput'); i.focus(); i.value = ${JSON.stringify(words)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true; })()`);
    return fx.waitForEval(`(() => { const x = ${LAST}; return x.n > ${before} ? x : null; })()`, ROUND);
  };
  try {
    for (const [key, title] of [['weekly', '周报'], ['ledger', '对账']]) ids[key] = (await fx.request('POST', '/api/sessions', { title, cwd: fx.work })).json.session.id;
    await fx.setLens('steward');
    const many = await say('MANY');
    ok(many && many.groups.flatMap(g => g.acts).length === 5, `G1 五枚按钮一枚不少(${JSON.stringify(many && many.groups)})`);
    ok(many && many.groups.length === 2 && many.groups[0].about === '周报' && many.groups[1].about === '对账' && many.groups[0].acts.join() === '去线程里看,接着办', 'G2 两条线程各成一组,组头写明是哪条');
    if (process.env.ACT_GROUPS_OUT) fs.writeFileSync(path.join(process.env.ACT_GROUPS_OUT, 'act-groups.png'), Buffer.from((await fx.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await ev(`(() => { const row = [...document.querySelectorAll('#stewardFeed .steward-act')].filter(b => b.textContent === '接着办').at(-1); row.click(); return true; })()`);
    const after = await fx.waitForEval(`(() => { const x = ${LAST}; return x.groups[0] && x.groups[0].receipt ? x : null; })()`, ROUND);
    ok(after && after.groups[0].acts.join() === '去线程里看' && after.groups[1].acts.length === 3 && after.groups[1].off === 0, `G3 只落定按下的那一枚,「去线程里看」和另一条线程的三枚都还在(${JSON.stringify(after && after.groups)})`);
    const one = await say('ONE');
    ok(one && one.groups.length === 1 && one.groups[0].about === '' && one.groups[0].acts.length === 1, `G4 只有一枚去看线程的,不加组头(${JSON.stringify(one && one.groups)})`);
    const blocked = await say('BLOCKED');
    ok(blocked && blocked.groups[0].about === '' && /权限改成/.test(blocked.groups[0].acts.join()) && blocked.groups[0].need === '' && /周报第二版.*？$/.test(blocked.groups[0].ask), `G5 被挡下来的那一枚说清要做什么、为什么要你点(${JSON.stringify(blocked && blocked.groups)})`);

    // G6 没有线程的按钮
    for (const [key, title] of [['daily', '日报'], ['weekly', '周报']]) sched[key] = (await fx.request('POST', '/api/scheduler/tasks', { title, schedule: { kind: 'daily', at: '09:00' }, payload: { kind: 'prompt', text: title } })).json.task.id;
    const press = label => ev(`(() => { const b = [...document.querySelectorAll('#stewardFeed .steward-act')].filter(x => x.textContent === ${JSON.stringify(label)} && !x.disabled).at(-1); if (b) b.click(); return !!b; })()`);
    const free = await say('SCHEDULES');
    ok(free && JSON.stringify(free.groups.map(g => g.acts)) === JSON.stringify([['停掉日报', '删掉日报'], ['停掉周报'], ['开大一点', '改短一点']]), `G6 按要动的东西分组(${JSON.stringify(free && free.groups.map(g => g.acts))})`);
    await press('停掉日报');
    const one1 = await fx.waitForEval(`(() => { const x = ${LAST}; return x.groups.some(g => g.receipt) ? x : null; })()`, ROUND);
    ok(one1 && one1.groups[0].receipt && one1.groups[0].acts.join() === '删掉日报' && one1.groups[1].acts.join() === '停掉周报' && one1.groups[2].acts.length === 2, `G6b 停了日报,别的按钮都还在(${JSON.stringify(one1 && one1.groups)})`);
    await press('停掉周报'); await fx.waitForEval(`(() => { const x = ${LAST}; return x.groups[1] && x.groups[1].receipt ? x : null; })()`, ROUND);
    const tasks = (await fx.request('GET', '/api/scheduler/tasks')).json.tasks;
    ok(tasks.length === 2 && tasks.every(task => task.enabled === false), `G6c 剩下那枚照样按得动(${JSON.stringify(tasks.map(task => [task.title, task.enabled]))})`);

    // G7 放行前先看清要执行什么。用户自己那张权限弹窗与右栏先收起来:这里看的是管家给的那一枚。
    ids.stuck = (await fx.request('POST', '/api/sessions', { title: '写便签', cwd: fx.work, permissionMode: 'default' })).json.session.id;
    await fx.request('PATCH', '/api/sessions/' + ids.stuck, { permissionMode: 'default' });
    void fx.request('POST', '/api/chat/stream', { sessionId: ids.stuck, message: 'WRITEIT', cwd: fx.work }, 60000);
    for (let i = 0; i < 80 && !pending; i++) { await sleep(150); pending = (((await fx.request('GET', '/api/interventions?sessionId=' + ids.stuck)) || {}).json?.pending || []).find(row => row.type === 'permission')?.id || ''; }
    ok(Boolean(pending), 'G7 线程停在一条权限请求上');
    const aside = () => ev(`(() => { [...document.querySelectorAll('.modal-backdrop button')].find(b => b.textContent === '稍后处理')?.click(); const d = document.getElementById('stewardDrawer'); d.hidden = true; document.dispatchEvent(new Event('steward:decisions-view')); return true; })()`);
    await sleep(1500); await aside(); await sleep(2500);
    // 逐项的那份清单由服务端给。这里补一份固定的,专看页面怎么摆:认得的参数、认不得的参数、多行内容、超长内容。
    await ev(`(() => { const parse = JSON.parse, F = 'stewardShell.acts.decideField.'; const fields = [[F + 'tool', '', 'file_write'], [F + 'path', '', 'note.txt'], [F + 'content', '', 'first\\nsecond\\n' + 'line\\n'.repeat(200) + '<b id="injected">x</b>'], [F + 'other', 'dryRun', 'false']].map(([labelKey, label, value]) => ({ labelKey, label, value }));
      JSON.parse = (text, ...rest) => { const value = parse(text, ...rest); const walk = v => { if (!v || typeof v !== 'object') return; if (v.confirm === 'decide') { v.confirmFields = fields; v.confirmItems = fields.map(f => f.value); } Object.values(v).forEach(walk); }; walk(value); return value; }; })()`);
    const offer = await say('ALLOWIT'); await aside();
    ok(offer && offer.groups[0].acts.join() === '放行', `G7a 有「放行」这一枚(${JSON.stringify(offer && offer.groups)})`);
    await press('放行');
    const panel = await fx.waitForEval(`(() => { const p = document.querySelector('.modal-backdrop.confirm-panel'); if (!p) return null; const box = [...p.querySelectorAll('.confirm-field-value')]; return {
      labels: [...p.querySelectorAll('.confirm-field-label')].map(n => n.textContent), values: box.map(n => n.textContent.slice(0, 40)), space: box.map(n => getComputedStyle(n).whiteSpace), scroll: box.map(n => n.scrollHeight > n.clientHeight + 1), fits: p.querySelector('.confirm-body').getBoundingClientRect().bottom <= innerHeight, injected: !!document.getElementById('injected'),
      ok: p.querySelector('[data-confirm="ok"]').textContent, cancel: p.querySelector('[data-confirm="cancel"]').textContent }; })()`, 60).catch(() => null);
    if (process.env.ACT_GROUPS_OUT) fs.writeFileSync(path.join(process.env.ACT_GROUPS_OUT, 'act-confirm.png'), Buffer.from((await fx.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    ok(panel && JSON.stringify(panel.labels) === JSON.stringify(['工具', '文件', '内容', 'dryRun']) && panel.values[0] === '写入文件' && panel.values[1] === 'note.txt' && panel.values[3] === 'false', `G7b 逐项列出,工具说人话,认不出的参数用原名(${JSON.stringify(panel && [panel.labels, panel.values])})`);
    ok(panel && panel.values[2].startsWith('first\nsecond\n') && /pre/.test(panel.space[2]) && panel.scroll[2] && panel.fits && !panel.injected, `G7c 长内容保留换行、自己滚动、不当 HTML 用(${JSON.stringify(panel && [panel.space[2], panel.scroll, panel.fits, panel.injected])})`);
    ok(panel && panel.ok === '放行' && panel.cancel === '取消', `G7d 确认键叫「放行」(${JSON.stringify(panel && [panel.ok, panel.cancel])})`);
    if (panel) await ev(`(document.querySelector('.modal-backdrop.confirm-panel [data-confirm="cancel"]').click(), true)`);

    // G8 没办成的那句话
    const failed = async error => {
      await ev(`(() => { const old = window.__realFetch || (window.__realFetch = window.fetch); window.fetch = (input, init) => String(input).endsWith('/api/steward/act') ? Promise.resolve(new Response(JSON.stringify({ ok: true, result: { ok: false, error: ${JSON.stringify(error)} } }), { headers: { 'content-type': 'application/json' } })) : old(input, init); })()`);
      await press('开大一点'); await sleep(600);
      return ev(`[...document.querySelectorAll('.steward-act-problem')].map(n => n.textContent).at(-1) || ''`);
    };
    const seated = await failed('seated_by_user'), unknown = await failed('brand_new_reason');
    ok(/摆在你面前/.test(seated) && !/seated/.test(seated), `G8a 登记过的说清楚(${seated})`);
    ok(/没做成/.test(unknown) && !/brand_new_reason/.test(unknown), `G8b 没登记的内部代号不露给用户(${unknown})`);
    await ev('(window.fetch = window.__realFetch, true)');

    // G9–G12 用页面里真的那一份模块单独起一条对话,只把请求换成固定的回答。
    await ev(`(async () => { const mod = await import('/js/steward-conversation.js'), { t } = await import('/js/i18n.js');
      const lab = window.__lab = { reply: {}, calls: [] };
      lab.conv = mod.createStewardConversation({ api: async (url, init) => { lab.calls.push(JSON.parse(init.body).act); return { ok: true, result: lab.reply }; }, t, isStewardMode: () => true, humanizeToolName: n => n });
      lab.show = acts => { lab.row = lab.conv.appendSteward('lab', ''); lab.conv.renderActs(lab.row, acts); };
      lab.see = () => ({ acts: [...lab.row.querySelectorAll('.steward-act')].filter(b => !b.disabled).map(b => b.textContent), said: [...lab.row.querySelectorAll('.steward-receipt, .steward-act-problem')].map(n => n.textContent) });
      return true; })()`);
    const lab = async (acts, label, reply, answer = 'ok') => {
      await ev(`(async () => { const lab = window.__lab; lab.calls.length = 0; if (${JSON.stringify(Boolean(acts))}) lab.show(${JSON.stringify(acts)}); lab.reply = ${JSON.stringify(reply)}; [...lab.row.querySelectorAll('.steward-act')].find(b => b.textContent === ${JSON.stringify(label)}).click(); return true; })()`);
      const shown = await fx.waitForEval(`(() => { const p = document.querySelector('.modal-backdrop.confirm-panel'); if (p) return { title: p.querySelector('.modal-head h3').textContent, text: p.querySelector('.confirm-body').textContent, labels: [...p.querySelectorAll('.confirm-field-label')].map(n => n.textContent), values: [...p.querySelectorAll('.confirm-field-value')].map(n => n.textContent), ok: p.querySelector('[data-confirm="ok"]').textContent, sent: window.__lab.calls.length }; return window.__lab.calls.length ? { sent: window.__lab.calls.length } : null; })()`, 60);
      if (shown.title) await ev(`(document.querySelector('.modal-backdrop.confirm-panel [data-confirm="${answer}"]').click(), true)`);
      await sleep(250);
      return { panel: shown.title ? shown : null, ...await ev('window.__lab.see()'), sent: await ev('window.__lab.calls.length') };
    };
    const at = { sessionId: 'sess_00000000000000aa', about: '周报' }, tool = (label, name, args, more = {}) => ({ label, kind: 'tool', tool: name, args: { sessionId: at.sessionId, ...args }, ...at, ...more });
    const decide = (label, id, action, more = {}) => ({ label, kind: 'tool', tool: 'steward_decide', args: { missionId: at.sessionId, interventionId: id, action }, ...at, ...more });
    const look = { label: '去线程里看', kind: 'open_thread', ...at }, retry = [tool('重试', 'steward_run_action', { runId: 'r', action: 'retry_node', nodeId: 'a' }), look];
    let got = await lab(retry, '重试', { ok: false, error: 'run_action_failed', message: '请先等待或停止当前运行' });
    ok(got.said.join().includes('请先等待或停止当前运行') && got.acts.includes('重试'), `G9a 没登记的码:用服务端给的人话(${JSON.stringify(got)})`);
    for (const message of ['不能自动重试,把它作为提议交给用户,不要重试', "Cannot read properties of undefined (reading 'id')", 'brand_new_reason', '']) {
      got = await lab(retry, '重试', { ok: false, error: 'run_action_failed', message });
      ok(/原因|班组没有接受这一步/.test(got.said.join()) && !/提议|不要重试|undefined|brand_new/.test(got.said.join()), `G9b 写给模型的话、程序报错不给用户看(${JSON.stringify([message, got.said])})`);
    }
    const pair = [decide('放行', 'p1', 'allow'), decide('拒绝', 'p1', 'deny'), decide('放行第二条', 'p2', 'allow'), look];
    for (const error of ['already_terminal', 'expired', 'not_pending']) {
      got = await lab(pair, '放行', { ok: false, error, message: 'intervention is already terminal' });
      ok(/已经处理过/.test(got.said.join()) && got.acts.join() === '放行第二条,去线程里看', `G9c ${error}:说已经处理过了,这条请求的按钮收起(${JSON.stringify(got)})`);
    }
    got = await lab(pair, '放行', { ok: false, error: 'persist_failed', message: 'could not record the decision on disk; nothing was applied, try again' });
    ok(/没有生效/.test(got.said.join()) && /再试/.test(got.said.join()) && got.acts.length === 4, `G9d 没存下来:说明没有生效、可以再试,按钮还在(${JSON.stringify(got)})`);

    got = await lab(pair, '放行', { ok: true });
    ok(got.acts.join() === '放行第二条,去线程里看' && got.said.length === 1, `G10a 放行之后,同一条请求的「拒绝」一起收起,另一条请求和「去线程里看」还在(${JSON.stringify(got)})`);
    got = await lab([tool('改成甲', 'steward_thread_rename', { title: '甲' }), tool('改成乙', 'steward_thread_rename', { title: '乙' }), tool('停掉它', 'steward_thread_stop', { expectedExecution: { serverInstanceId: 'x', driverRunId: 'y' } }), look], '改成甲', { ok: true });
    ok(got.acts.join() === '停掉它,去线程里看', `G10b 同一项的两个值一起落定,别的事不受影响(${JSON.stringify(got)})`);
    got = await lab([tool('接着办', 'steward_thread_continue', { message: '继续' }), look, { label: '先不用', kind: 'dismiss' }], '接着办', { ok: true });
    ok(got.acts.join() === '去线程里看', `G10c 只有一件事时,「先不用」跟着落定(${JSON.stringify(got)})`);
    got = await lab([look, { label: '知道了', kind: 'dismiss' }], '知道了', { ok: true });
    ok(got.acts.join() === '去线程里看', `G10d 说「知道了」之后还能去线程里看(${JSON.stringify(got)})`);

    got = await lab([tool('接着办', 'steward_thread_continue', { message: '就走 A' })], '接着办', { ok: false, error: 'choose_by_option', sessionId: at.sessionId, message: '用 steward_decide 按选项编号回答' });
    ok(/卡片/.test(got.said.join()) && !/steward_|不确定/.test(got.said.join()) && got.acts.join() === '打开这条线程', `G13 线程在等一个选择:说清要在卡片上选,按钮换成打开它(${JSON.stringify(got)})`);

    const fields = [['tool', '', 'x'], ['question', '', '用收盘价还是均价?'], ['answer', '', '收盘价\n当天的']].slice(1).map(([key, label, value]) => ({ labelKey: 'stewardShell.acts.decideField.' + key, label, value }));
    got = await lab([decide('收盘价', 'q1', 'answer', { confirm: 'decide', confirmFields: fields, confirmItems: fields.map(f => f.value) }), decide('均价', 'q1', 'answer', { confirm: 'decide', confirmFields: fields, confirmItems: fields.map(f => f.value) }), look], '收盘价', { ok: true }, 'cancel');
    ok(got.panel && got.panel.sent === 0 && got.sent === 0 && got.panel.ok === '就这么答' && got.panel.labels.join() === '它问的是,答案' && got.panel.values[1] === '收盘价\n当天的' && !/放行/.test(got.panel.title + got.panel.text), `G12a 答提问的按钮先摆出题目与答案,取消就一个请求都不发(${JSON.stringify(got.panel)})`);
    got = await lab(null, '收盘价', { ok: true });
    ok(got.sent === 1 && got.acts.join() === '去线程里看', `G12b 点了才递出去,同一道题的另一个答案跟着收起(${JSON.stringify(got)})`);
    got = await lab([decide('收盘价', 'q1', 'answer', { confirm: 'decide' })], '收盘价', { ok: true }, 'cancel');
    ok(got.panel && got.sent === 0, `G12c 服务端说要先问、却没给明细时也先问(${JSON.stringify(got.panel)})`);

    const remembers = [['give', '给它记住', '数字用千为单位 (因为这条线程做季报)'], ['take', '不再给它', '页面用蓝色']].map(([key, label, value]) => ({ labelKey: 'stewardShell.acts.memoryField.' + key, label, value })); remembers.push({ labelKey: 'stewardShell.acts.memoryField.outside', label: '提醒', valueKey: 'stewardShell.acts.memoryOutside', value: 'x' });
    got = await lab([tool('改这条线程的记忆', 'steward_thread_memory_set', { give: [{ id: 'units' }], take: ['blue'] }, { confirmFields: remembers, confirmItems: remembers.map(f => f.value) })], '改这条线程的记忆', { ok: true }, 'cancel');
    ok(got.panel && got.sent === 0 && got.panel.labels.join() === '给它记住,不再给它,提醒' && got.panel.values[0] === remembers[0].value && /外部内容|外面/.test(got.panel.values[2]) && !/放行/.test(got.panel.title + got.panel.text), `G14 给线程记住什么,按下去之前逐条看得到(${JSON.stringify(got.panel)})`);

    const LINES = "(() => { const row = [...document.querySelectorAll('#stewardFeed .steward-msg-ruyi')].filter(r => r.textContent.includes('理好了')).at(-1); return row ? { lines: [...row.querySelectorAll('.steward-receipt')].map(x => x.textContent), acts: row.querySelectorAll('.steward-act').length } : null; })()";
    await ev("document.querySelectorAll('.confirm-panel, .toast').forEach(x => x.remove())"); await say('TOLDALL');
    const live = await ev(LINES);
    ok(live && live.acts === 6 && live.lines.length === 6 && /^已办：.*对账第三版/.test(live.lines[0]) && /^没有做：.*周报/.test(live.lines[1]) && /^还有 2 件要你点头/.test(live.lines[5]) && !/steward_|sess_/.test(live.lines.join()), `G15a 做成的、被挡回来的、摆不下的都有一行(${JSON.stringify(live)})`);
    if (process.env.ACT_GROUPS_OUT) fs.writeFileSync(path.join(process.env.ACT_GROUPS_OUT, 'told.png'), Buffer.from((await fx.cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    await ev(`import('/js/i18n.js').then(m => m.setLocale('en-US'))`);
    const inEnglish = [tool('改这条线程的记忆', 'steward_thread_memory_set', { give: [{ id: 'units' }], take: ['blue'] }, { confirmFields: remembers.map((f, i) => ({ ...f, value: f.valueKey ? '中文' : 'words ' + i })), confirmItems: ['中文'] })];
    got = await lab(null, await ev(`(() => { window.__lab.show(${JSON.stringify(inEnglish)}); return window.__lab.see().acts[0]; })()`), { ok: true }, 'cancel');
    ok(got.panel && got.panel.labels.length === 3 && !/[\u4e00-\u9fff]/.test(got.panel.labels.join() + got.panel.values.join()), `G14b 英文界面:每一条前面的字和提醒都是英文(${JSON.stringify(got.panel)})`);
    const wide = (label, args, items) => tool(label, 'steward_thread_permission', args, { confirmItems: items });
    got = await lab([wide('权限改成全自动', { permissionMode: 'bypass' }, ['这条任务的权限改成「全自动」'])], 'Switch it to Fully automatic', { ok: true });
    ok(got.panel && !/[\u4e00-\u9fff]/.test((got.panel.title + got.panel.text + got.panel.ok + got.said.join()).replaceAll('周报', '')) && /Fully automatic/.test(got.panel.text) && /周报/.test(got.panel.text), `G11a 英文界面:按钮、确认行、回执都是英文,也写明是哪条线程(${JSON.stringify(got)})`);
    for (const [args, label] of [[{ capabilities: { desktop: true } }, '给它开桌面'], [{ capabilities: { watch: true } }, '交给管家盯'], [{ capabilities: { watch: false } }, '停止看管']]) {
      const name = await ev(`(() => { window.__lab.show(${JSON.stringify([wide(label, args, ['中文'])])}); return window.__lab.see().acts[0]; })()`);
      got = await lab(null, name, { ok: true });
      ok(!/[\u4e00-\u9fff]/.test(name) && got.panel && !/[\u4e00-\u9fff]/.test((got.panel.text + got.said.join()).replaceAll('周报', '')), `G11b ${label} 同样有英文(${JSON.stringify([name, got.panel && got.panel.text])})`);
    }
    got = await lab([retry[0]], '重试', { ok: false, error: 'run_action_failed', message: '请先等待或停止当前运行' });
    ok(!/[\u4e00-\u9fff]/.test(got.said.join()), `G11c 英文界面不把服务端的中文原因摆出来(${JSON.stringify(got.said)})`);
    await ev(`import('/js/i18n.js').then(m => m.setLocale('zh-CN'))`);
    const zhName = await ev(`(() => { window.__lab.show(${JSON.stringify([wide('权限改成全自动', { permissionMode: 'bypass' }, ['这条任务的权限改成「全自动」'])])}); return window.__lab.see().acts[0]; })()`);
    ok(zhName === '权限改成全自动', `G11d 中文界面照旧(${zhName})`);
    await ev('location.reload()'); await fx.waitForEval("document.readyState === 'complete' && !!document.querySelector('#stewardFeed')", ROUND); await fx.setLens('steward');
    const again = await fx.waitForEval(`(() => { const x = ${LINES}; return x && x.lines.length ? x : null; })()`, ROUND);
    ok(again && JSON.stringify(again.lines) === JSON.stringify(live.lines), `G15b 刷新以后还是这几行(${JSON.stringify(again)})`);
  } catch (error) { ok(false, '未预期异常:' + (error && error.stack || error)); }
  await fx.close();
  runner.done({ exit: true });
})();
