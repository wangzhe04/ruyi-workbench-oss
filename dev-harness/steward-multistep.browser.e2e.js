'use strict';
require('./lib/self-isolate-home');
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, READY } = require('./lib/browser-fixture');
const t = createRunner('STEWARD MULTISTEP BROWSER'); const { ok } = t;
const USER_TEXT = 'MULTISTEP_UI 先核对资料，再写比较报告，请作为一件事分两步办理。';
// 3.1 走查：收口那段话带 Markdown 列表 —— 右栏「它最后说」要渲染成列表，不能把 `- 要点一` 原样印出来。
const FINAL_TEXT = '统一交付：两步均已完成。\n\n- 要点一：资料已核对\n- 要点二：比较报告已写好';
async function exercise(outcome) {
  let fx, release, sid;
  const exceptions = [];
  try {
    fx = await startBrowserFixture({ prefix: 'ruyi-multistep-ui-', ok, width: 1440,
      config: { newLook: false, subagentMaxPerTurn: 4, stewardPollMs: 120000 },
      provider: async ctx => {
        const last = ctx.messages.findLastIndex(m => m.role === 'user'), text = String(ctx.messages[last]?.content || '');
        const tools = ctx.messages.slice(last + 1).filter(m => m.role === 'tool');
        if (text.includes('UI_FIRST')) { ctx.text('第一步核对中'); await new Promise(resolve => { release = () => { ctx.stop(); resolve(); }; }); }
        else if (text.includes('UI_SECOND') && outcome === 'partial') ctx.sse({ error: { message: 'second step unavailable', type: 'server_error', code: 'server_error' } });
        else if (text.includes('UI_SECOND')) { ctx.text('第二步已收到第一步结论。'); ctx.stop(); }
        else if (text.includes('MULTISTEP_UI')) {
          // 只开一次：线程收工后管家的收件箱回合也会带着原话里的 MULTISTEP_UI 进来，那一轮不许再开第二条线程
          // （修前这一支会再开一条、把 sid／release 换成新线程的，后面的断言就对着错的线程）。
          if (sid) { ctx.text(JSON.stringify({ say: '收到。', why: '', actions: [], acts: [] })); ctx.stop(); }
          else if (!tools.length) ctx.toolCall('steward_thread_new', { title: '资料汇总后写报告', brief: { userText: USER_TEXT }, steps: [{ task: 'UI_FIRST 先核对资料' }, { task: 'UI_SECOND 再写比较报告' }] });
          else { const receipt = JSON.parse(tools[0].content); sid = receipt.sessionId; ctx.text(JSON.stringify({ say: '已交办，先核对资料，再写报告；尚未完成。', why: '', actions: [], acts: [{ kind: 'open_thread', sessionId: sid, label: '查看任务' }] })); ctx.stop(); }
        } else { ctx.text(outcome === 'succeeded' ? FINAL_TEXT : '任务尚未完成。'); ctx.stop(); }
      }, prepare: async fixture => { fx = fixture; } });
    fx.cdp.on('Runtime.exceptionThrown', event => exceptions.push(event.exceptionDetails?.text || 'exception'));
    await fx.setLens('steward');
    await fx.evaluate("(() => { const i=document.getElementById('stewardComposerInput'); i.value='MULTISTEP_UI 先核对资料，再写比较报告，请作为一件事分两步办理。'; i.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('stewardComposerSend').click(); return true; })()");
    for (let i = 0; i < 300 && (!sid || !release); i++) await new Promise(resolve => setTimeout(resolve, 40));
    if (!sid || !release) throw Error('真实管家工具循环未创建单事项并启动第一步');
    ok(true, '真实管家工具循环创建单事项并启动第一步');
    await fx.setLens('classic');
    await fx.waitForEval(`document.querySelector('#railList [data-session-id="${sid}"] .steward-board-thread-title')?1:null`, 240);
    await fx.evaluate(`document.querySelector('#railList [data-session-id="${sid}"] .steward-board-thread-title').click(); true`);
    await fx.waitForEval(`window.state.currentSession?.id===${JSON.stringify(sid)}?1:null`, 160);
    await fx.evaluate("document.querySelector('[data-tab=\"agent-runs\"]').click();true");
    ok(await fx.waitForEval("document.querySelectorAll('#agentRunsList .agent-node').length===2?1:null", 240), '原有工作流面板显示同一 run 的两个步骤');
    const runs = (await fx.request('GET', '/api/agent-runs?sessionId=' + sid)).json.runs;
    ok(runs.length === 1 && runs[0].nodes[0].status === 'running' && runs[0].nodes[1].status === 'queued', '页面所读权威运行中，后序仍排队');
    if (outcome === 'succeeded') {
      await fx.evaluate("document.getElementById('mainViewTabCanvas').click();true");
      ok(await fx.waitForEval("document.querySelectorAll('#workbenchView .wb-node').length===2?1:null", 240), '班组画布可直接查看两步骤');
      for (const width of [1440, 768, 390]) {
        await fx.resize(width, 960);
        ok(await fx.evaluate("(() => {const v=document.getElementById('workbenchView');return v.getBoundingClientRect().width>0&&getComputedStyle(v).display!=='none'&&v.querySelectorAll('.wb-node').length===2;})()"), width + 'px 可见画布中的两步骤状态仍可查看');
        fs.writeFileSync(path.join(fx.root, 'steps-' + width + '.png'), await fx.screenshot());
      }
      await fx.resize(1440, 960);
      await fx.cdp.send('Page.reload'); await fx.waitForEval(READY, 240);
      ok((await fx.request('GET', '/api/agent-runs?sessionId=' + sid)).json.runs.length === 1, '处理中刷新不重复创建 run');
    }
    // ── 3.1 走查：同一件事，四处一种说法 ──────────────────────────────────────────────
    // 修前：对话流卡头挂上时按信封填一次「进行中」、之后再不动（16 分钟后还说进行中）；左右栏把一次成功的
    // 两步交付说成红色的「已停工」（有账本、验收项没齐、末回合成功的线程掉进五态兜底）；左栏按不核 seq 的
    // 失败账分组。修后：卡头读左栏同源的登记表、收工那一刻就地改；四处同说「待验收」。
    await fx.setLens('steward');
    const HEADS = `[...document.querySelectorAll('#stewardFeed .steward-thread-head')].filter(n => n.dataset.sessionId === ${JSON.stringify(sid)})`;
    ok(await fx.waitForEval(`(() => { const heads = ${HEADS}; return heads.length && heads.every(n => n.querySelector('.steward-thread-state').dataset.state === 'running') ? 1 : null; })()`, 400),
      '第一步还在跑：对话流卡头说「进行中」');
    const headsBefore = await fx.evaluate(`(${HEADS}).length`);
    if (outcome === 'stopped') {
      const stop = await fx.request('POST', '/api/agent-runs/' + runs[0].id, { sessionId: sid, action: 'stop' });
      ok(stop.json?.ok === true, '执行第一步时从班组面板停止任务');
    }
    release(); release = null;
    for (let i = 0; i < 300; i++) { const r = (await fx.request('GET', '/api/agent-runs?sessionId=' + sid)).json.runs[0]; if (r.status === outcome) break; await new Promise(resolve => setTimeout(resolve, 40)); }
    const completed = (await fx.request('GET', '/api/agent-runs?sessionId=' + sid)).json.runs[0];
    if (outcome === 'partial') ok(completed.status === 'partial' && completed.nodes[0].status === 'succeeded' && completed.nodes[1].status === 'failed', '第二步服务错误，前一步的成功不能掩盖后一步失败');
    else if (outcome === 'stopped') ok(completed.status === 'stopped' && !completed.nodes.some(n => n.status === 'succeeded'), '停止后没有步骤被记成成功');
    else ok(completed.status === 'succeeded' && completed.nodes.every(n => n.status === 'succeeded'), '刷新后既有执行继续，最终两步真实成功');
    let row = null;
    for (let i = 0; i < 300 && !row; i++) {
      const found = ((await fx.request('GET', '/api/missions')).json.missions || []).find(r => r.sessionId === sid);
      if (found && found.lastRun?.status === outcome && !found.lastRun.live && !found.activeTurn && found.lastTurn && found.lastTurn.ok === true && found.lastTurn.seq >= found.turnSeq && found.turnSeq >= 1) row = found;
      else await new Promise(resolve => setTimeout(resolve, 40));
    }
    ok(Boolean(row) && row.status === 'idle' && row.mission.milestonesTotal === 2 && row.mission.done === 0 && !row.mission.result,
      '交付后账本仍是两条待验收的里程碑、没有结果章（验收项没人核过，不盖 complete）' + (row ? '' : ' —— 没等到收工的行'));
    const delivered = outcome === 'succeeded';
    const expected = delivered ? 'review' : 'stopped', label = delivered ? '待验收' : '停下了';
    ok(Boolean(row) && row.aggregateState === (delivered ? 'done' : 'stopped'), `${outcome} 协调回合成功，事项聚合态仍以班组运行结果为准（got ${row && row.aggregateState}）`);
    ok(await fx.waitForEval(`(() => { const heads = ${HEADS}; return heads.length === ${headsBefore} && heads.every(n => { const s = n.querySelector('.steward-thread-state'); return !s.hidden && s.dataset.state === "${expected}" && s.textContent === "${label}"; }) ? 1 : null; })()`, 600),
      outcome + ' 不刷新页面，对话流卡头就地改成' + label);
    const RAIL_ROW = `document.querySelector('#railList [data-session-id=${JSON.stringify(sid)}]')`;
    ok(await fx.waitForEval(`(() => { const r = ${RAIL_ROW}; const p = r && r.querySelector('.steward-board-pill'); return p && p.dataset.state === "${expected}" && p.textContent.trim() === "${label}" ? 1 : null; })()`, 400),
      outcome + ' 左栏这一行同说' + label);
    ok(await fx.evaluate(`(() => { const r = ${RAIL_ROW}; const g = r && r.closest('.rail-group'); return Boolean(g) && g.dataset.group === '${delivered ? 'doneToday' : 'unfinished'}'; })()`),
      outcome + ' 左栏归在' + (delivered ? '今天收工' : '今天没做完'));
    await fx.evaluate(`(() => { const r = ${RAIL_ROW}; (r.querySelector('.steward-board-thread-title') || r).click(); return true; })()`);
    ok(await fx.waitForEval(`(() => { const d = document.getElementById('stewardDrawer'); const s = document.getElementById('stewardDrawerState');
      return d && d.dataset.sessionId === ${JSON.stringify(sid)} && s && s.dataset.state === "${expected}" && s.textContent.trim() === "${label}" ? 1 : null; })()`, 400),
      outcome + ' 右栏线程详情同说' + label);
    if (!delivered) {
      ok(exceptions.length === 0, outcome + ' 浏览器无未捕获异常');
      return;
    }
    ok(await fx.waitForEval(`(() => { const n = document.getElementById('stewardDrawerMissionAcceptance'); return n && !n.hidden && n.textContent.includes('0/2') ? 1 : null; })()`, 200),
      '右栏元信息说得出还差几项（验收 0/2）');
    const quote = await fx.waitForEval(`(() => { const q = document.getElementById('stewardDrawerLastSayText'); return q && q.querySelectorAll('li').length === 2
      ? { text: q.textContent, md: q.classList.contains('md'), scripts: q.querySelectorAll('script').length } : null; })()`, 400);
    ok(Boolean(quote) && quote.md && quote.scripts === 0 && !quote.text.includes('- 要点') && quote.text.includes('要点一：资料已核对'),
      '右栏「它最后说」经共享渲染器画成列表，不再印出原样的 Markdown 记号 ' + JSON.stringify(quote));
    ok(await fx.evaluate(`(() => { const host = document.getElementById('stewardDrawerChips'); return Boolean(host) && [...host.querySelectorAll('.steward-chip-value')].filter(n => n.offsetParent !== null && n.textContent.trim()).length === 3; })()`),
      '右栏「权限 · 模型 · 引擎」三个标签后面都印着值');
    fs.writeFileSync(path.join(fx.root, 'steps-review-steward.png'), await fx.screenshot());
    await fx.setLens('classic');
    ok(await fx.waitForEval(`(() => { const p = document.getElementById('threadState'); return window.state.currentSession?.id === ${JSON.stringify(sid)} && p && !p.hidden && p.dataset.state === 'review' && p.textContent.trim() === '待验收' ? 1 : null; })()`, 400),
      '工作台线程头同说「待验收」');
    await fx.evaluate("import('/js/i18n.js').then(m=>m.setLocale('en-US'))");
    await fx.evaluate("document.documentElement.dataset.theme='light';true");
    fs.writeFileSync(path.join(fx.root, 'steps-en-light.png'), await fx.screenshot());
    ok(exceptions.length === 0, '浏览器无未捕获异常');
    console.log('ARTIFACTS ' + fx.root);
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { if (release) release(); if (fx) await fx.close({ keepRoot: outcome === 'succeeded' }); }
}
(async () => {
  for (const outcome of ['succeeded', 'partial', 'stopped']) await exercise(outcome);
  t.done({ exit: true });
})();
