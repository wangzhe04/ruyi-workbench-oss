#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离（见 lib 头注）

// 真实浏览器 E2E：两处「局部变量 t 遮住 i18n 的 t()」的回归（2026-09 README 截图走查时撞见）。
//
// ① 工作流图形编辑器的节点检查器：五个下拉的选项表写成 `for (const [v, t] of [['', t('…')], …])` ——
//    for…of 头里的绑定名 t 在求值右边那张表时还处于暂时性死区，`t('…')` 抛 ReferenceError。
//    后果：打开编辑器（它会选中第一个节点）或点任何一个节点，检查器整块空白，节点的任务 / 角色 / 引擎 /
//    质量门都改不了。原来那件 agent-workflow-editor-ui.e2e 只读源码字面量，从没真跑过这段。
// ② 命令面板「把当前输入存为模板」：函数里 `const t = getTemplates()` 让同一函数里前面的 `t('…')`
//    落进死区，一按就抛错，模板从来存不进去。
//
// 覆盖：
//   W1 打开编辑器零未捕获异常，检查器里真画出了任务框和引擎下拉（引擎下拉带「OpenAI Provider」一项）；
//   W2 点另一张节点卡，检查器跟着换成那个节点的任务，且不抛 setPointerCapture 的 InvalidStateError（③ 同批修的小洞）；
//   W3 质量门 / 失败策略 / 依赖策略 / 工具级别四个下拉都画出来了（同一族写法的另外四处）；
//   W5 1280×720 默认尺寸下编辑器可用（按钮不被底栏盖住、画布够高）；W6 无已存副本时「删除保存」置灰并说明；
//   W4 草稿有未保存改动时「新建空白」/「编辑所选」先确认（取消不动、确认后才替换、没改动不问）；
//   W6b/W6c 被同 id 项目副本遮住的个人副本仍能按「个人」范围删除；W7 507px / 390px 英文界面底栏五枚按钮都点得到；
//   P1 命令面板存模板：localStorage 里多出这条模板，零未捕获异常；
//   R 运行记录标题：运行列表与班组画布同一口径（翻译后的模板名 → run.title → 首个任务首行）。
// 判定行：`WORKFLOW EDITOR INSPECTOR BROWSER E2E: ALL PASS`。
const fs = require('fs');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('WORKFLOW EDITOR INSPECTOR BROWSER');
const { ok } = t;

(async () => {
  let fx = null;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-wf-inspector-', config: { newLook: false, useClaudeCode: true } });   // W1b: three engines for who uses Claude Code
    // W6b 的夹具：同一个 id 各存一份个人与项目副本（合并库里项目副本遮住个人副本）。先于打开编辑器，编辑器打开时会重读库。
    const shadowWf = { id: 'wf-shadow', title: '遮挡探针', description: '', nodes: [{ id: 's1', task: '占位任务', role: 'rolle-weg' }] };
    // 存的时候项目里还有这个角色,之后它的文件不在了(或正被别的程序占着)。
    const roleFile = path.join(fx.work, '.ruyi', 'agents.json'); fs.mkdirSync(path.dirname(roleFile), { recursive: true }); fs.writeFileSync(roleFile, JSON.stringify({ schemaVersion: 1, roles: [{ id: 'rolle-weg', label: 'Weg', prompt: 'p' }] }));
    const seededP = await fx.request('POST', '/api/agent-workflows', { scope: 'personal', cwd: fx.work, workflow: shadowWf });
    const seededJ = await fx.request('POST', '/api/agent-workflows', { scope: 'project', cwd: fx.work, workflow: { ...shadowWf, title: '遮挡探针（项目）' } });
    ok(seededP?.json?.ok === true && seededJ?.json?.ok === true, `W6b 夹具：个人与项目各存一份同 id 模板（${seededP?.status}/${seededJ?.status} ${JSON.stringify(seededP?.json?.error || "")}）`);
    fs.rmSync(roleFile);
    await fx.waitForEval(`document.getElementById('workflowEditorBtn')?.onclick ? 1 : null`, 300);   // the button is in index.html, but the page takes it over only when it has started
    await sleep(300);
    const before = fx.exceptions.length;
    await fx.evaluate(`document.getElementById('workflowEditorBtn').click()`);
    const opened = await fx.waitForEval(`document.querySelector('textarea[data-wf-field="task"]') ? 1 : null`);   // the roles are asked for first, and on a busy computer that answer takes its time
    const w1 = await fx.evaluate(`(() => {
      const task = document.querySelector('textarea[data-wf-field="task"]');
      const selects = [...document.querySelectorAll('select')].filter(s => s.offsetParent);
      const engine = selects.find(s => [...s.options].some(o => o.value === 'openai'));
      return { task: task ? task.value.slice(0, 60) : null, engineLabels: engine ? [...engine.options].map(o => o.textContent) : null };
    })()`);
    ok(opened === 1 && fx.exceptions.length === before,
      `W1 打开编辑器：检查器画出任务框、零未捕获异常（异常 ${JSON.stringify(fx.exceptions.slice(before))}）`);
    ok(Array.isArray(w1.engineLabels) && w1.engineLabels.includes('AI 服务') && w1.engineLabels.includes('Claude Code') && w1.engineLabels.length === 3 && w1.engineLabels[0].length > 0,
      `W1b 引擎下拉三项、第一项是本地化的「自动」文案（实测 ${JSON.stringify(w1.engineLabels)}）`);

    // 点另一张节点卡（与用户点卡片同一条 pointerdown 路径）。换选时 flushInspector 会重画图、被点的那张卡
    // 已脱离文档，修前 setPointerCapture 在这里抛 InvalidStateError（未捕获异常，这一下拖不动）。
    const w2 = await fx.evaluate(`(async () => {
      const cards = [...document.querySelectorAll('[data-node-id]')].filter(c => c.offsetParent);
      const other = cards.find(c => !c.classList.contains('selected') && !c.classList.contains('sel')) || cards[1];
      if (!other) return { error: 'no second card' };
      const r = other.getBoundingClientRect();
      const opts = { button: 0, buttons: 1, bubbles: true, pointerId: 1, clientX: r.left + 10, clientY: r.top + 10 };
      other.dispatchEvent(new PointerEvent('pointerdown', opts));
      document.dispatchEvent(new PointerEvent('pointerup', opts));
      window.dispatchEvent(new PointerEvent('pointerup', opts));
      await new Promise(r => setTimeout(r, 300));
      const all = [...document.querySelectorAll('textarea[data-wf-field="task"]')];
      const task = all.find(x => x.offsetParent) || all[0];
      return { picked: other.dataset.nodeId, task: task ? task.value.slice(0, 60) : null };
    })()`);
    ok(!w2.error && w2.task !== null && w2.task !== w1.task && fx.exceptions.length === before,
      `W2 点另一张节点卡（${w2.picked}）后检查器换成它的任务、零未捕获异常（前「${w1.task}」→ 后「${w2.task}」；异常 ${JSON.stringify(fx.exceptions.slice(before))}）`);

    const w3 = await fx.evaluate(`(() => {
      const selects = [...document.querySelectorAll('select')].filter(s => s.offsetParent);
      const has = values => selects.some(s => values.every(v => [...s.options].some(o => o.value === v)));
      return { gate: has(['review', 'verify']), failure: has(['block', 'continue', 'retry']), deps: has(['all_success', 'all_settled']), tier: has(['read', 'edit']) };
    })()`);
    ok(w3.gate && w3.failure && w3.deps && w3.tier, `W3 质量门 / 失败策略 / 依赖策略 / 工具级别四个下拉都画出来了（${JSON.stringify(w3)}）`);
    // W5 默认 1280×720（未最大化）：画布够高、检查器自己滚动、「应用节点设置」「适应视图」不被底栏盖住。
    await fx.resize(1280, 720); await sleep(300);
    const w5 = await fx.evaluate(`(() => {
      const vis = s => [...document.querySelectorAll(s)].find(e => e.offsetParent);
      const hit = el => { el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === el || el.contains(h)); };
      const apply = vis('.wf-apply'), fit = [...document.querySelectorAll('button')].find(b => b.offsetParent && /^(适应视图|Fit view)$/.test(b.textContent.trim()));
      const graph = vis('.workflow-graph'), insp = vis('.workflow-inspector'), foot = vis('.workflow-editor-foot');
      const gr = graph.getBoundingClientRect(), fr = foot.getBoundingClientRect(), ir = insp.getBoundingClientRect();
      return { applyHit: apply ? hit(apply) : null, fitHit: fit ? hit(fit) : null, graphH: Math.round(gr.height), graphBottom: Math.round(gr.bottom), footTop: Math.round(fr.top), inspBottom: Math.round(ir.bottom), inspScrolls: insp.scrollHeight > insp.clientHeight, footH: Math.round(fr.height) };
    })()`);
    ok(w5.applyHit === true && w5.fitHit === true && w5.graphH >= 330 && w5.graphBottom <= w5.footTop && w5.inspBottom <= w5.footTop && w5.inspScrolls,
      `W5 1280×720 默认尺寸：两枚按钮不被底栏盖住、画布≥330px、检查器自滚动（${JSON.stringify(w5)}）`);
    // W6 「删除保存」：没有已保存的个人/项目副本时置灰并说明，点它不再先弹「无法撤销」确认。
    const w6 = await fx.evaluate(`(async () => {
      const del = [...document.querySelectorAll('button')].find(b => b.offsetParent && /^(删除保存|Delete saved)/.test(b.textContent.trim()));
      let calls = 0; const real = window.confirm; window.confirm = () => { calls++; return true; };
      try { del.click(); } finally { window.confirm = real; }
      return { found: !!del, disabled: del && del.disabled, title: del && del.title, calls };
    })()`);
    ok(w6.found && w6.disabled && w6.title.length > 0 && w6.calls === 0, `W6 内置模板载入的草稿「删除保存」置灰、带说明、不弹确认（${JSON.stringify(w6)}）`);
    // W4 「新建空白」「编辑所选」会整份换掉草稿：有没存的改动先确认，取消则原样不动；没改动时直接切换。
    const w4 = await fx.evaluate(`(async () => {
      const meta = [...document.querySelectorAll('.workflow-meta')].find(m => m.offsetParent);
      const titleInput = meta.querySelectorAll('input')[1];
      const btn = re => [...document.querySelectorAll('button.workflow-btn')].find(b => b.offsetParent && re.test(b.textContent.trim()));
      const blank = btn(/^(新建空白|New blank)$/), edit = btn(/^(编辑所选模板|Edit selected template)$/);
      let calls = 0, answer = false; const realConfirm = window.confirm;
      window.confirm = () => { calls++; return answer; };
      const out = {};
      try {
        titleInput.value = 'DIRTY-DRAFT';
        const selBefore = document.querySelectorAll('.selected, .sel').length;
        answer = false; blank.click(); out.cancelBlank = { calls, title: titleInput.value };
        edit.click(); out.cancelEdit = { calls, title: titleInput.value };
        out.selStable = document.querySelectorAll('.selected, .sel').length === selBefore;
        answer = true; blank.click(); out.acceptBlank = { calls, title: titleInput.value };
        blank.click(); out.cleanBlank = { calls };
        titleInput.value = 'DIRTY-AGAIN'; edit.click(); out.acceptEdit = { calls, title: titleInput.value };
      } finally { window.confirm = realConfirm; }
      return out;
    })()`);
    ok(w4.cancelBlank.calls === 1 && w4.cancelBlank.title === 'DIRTY-DRAFT' && w4.cancelEdit.calls === 2 && w4.cancelEdit.title === 'DIRTY-DRAFT' && w4.selStable,
      `W4a 草稿有未保存改动时「新建空白」「编辑所选」先确认，取消后草稿与选中不动（${JSON.stringify(w4)}）`);
    ok(w4.acceptBlank.calls === 3 && w4.acceptBlank.title !== 'DIRTY-DRAFT' && w4.cleanBlank.calls === 3 && w4.acceptEdit.calls === 4 && w4.acceptEdit.title !== 'DIRTY-AGAIN',
      `W4b 确认后才替换；替换后草稿视为干净、再点不再追问（${JSON.stringify(w4)}）`);
    // W6b 被同 id 项目副本遮住的个人副本：载入后切到「个人」范围，「删除保存」仍可用，删掉的是个人那份、项目那份还在
    //   （修前按合并库判，合并库里只有项目那份 → 切到个人就置灰，删除路由明明按范围能删）。改成库里没有的 id 时照样置灰。
    const w6b = await fx.evaluate(`(async () => {
      const meta = [...document.querySelectorAll('.workflow-meta')].find(m => m.offsetParent);
      const idInput = meta.querySelectorAll('input')[0], scope = meta.querySelector('select');
      const tpl = [...document.querySelectorAll('.workflow-editor-toolbar select')].find(s => s.offsetParent && [...s.options].some(o => o.value === 'wf-shadow'));
      const btn = re => [...document.querySelectorAll('button')].find(b => b.offsetParent && re.test(b.textContent.trim()));
      const edit = btn(/^(编辑所选模板|Edit selected template)$/), del = btn(/^(删除保存|Delete saved)/);
      if (!tpl || !edit || !del) return { error: 'missing controls', tpl: !!tpl, edit: !!edit, del: !!del };
      let calls = 0; const realConfirm = window.confirm; window.confirm = () => { calls++; return true; };
      const out = {};
      try {
        tpl.value = 'wf-shadow'; edit.click();
        out.loadedScope = scope.value; out.projectEnabled = !del.disabled;
        await new Promise(r => setTimeout(r, 200)); out.role = [...document.querySelectorAll('select')].find(s => s.offsetParent && [...s.options].some(o => o.value === 'rolle-weg'))?.value || '';
        scope.value = 'personal'; scope.dispatchEvent(new Event('change'));
        out.personalEnabled = !del.disabled;
        idInput.value = 'wf-shadow-none'; idInput.dispatchEvent(new Event('input'));
        out.unknownDisabled = del.disabled;
        idInput.value = 'wf-shadow'; idInput.dispatchEvent(new Event('input'));
        const before = calls; del.click();
        for (let i = 0; i < 40 && document.querySelector('.modal.workflow-modal'); i++) await new Promise(r => setTimeout(r, 100));
        out.deleteConfirms = calls - before; out.closed = !document.querySelector('.modal.workflow-modal');
      } finally { window.confirm = realConfirm; }
      return out;
    })()`);
    const afterDelete = await fx.request('GET', '/api/agent-workflows?cwd=' + encodeURIComponent(fx.work));
    const savedAfter = afterDelete?.json?.saved || {};
    ok(!w6b.error && w6b.loadedScope === 'project' && w6b.projectEnabled && w6b.personalEnabled && w6b.unknownDisabled,
      `W6b 被项目副本遮住的个人副本：切到个人范围「删除保存」可用，库里没有的 id 置灰（${JSON.stringify(w6b)}）`);
    ok(w6b.role === 'rolle-weg', `W6d 节点的角色不在角色库里（名单此刻读不了、或角色已删）：下拉照样列着它，存回去不会悄悄变成「无角色」（${JSON.stringify(w6b.role)}）`);
    ok(w6b.deleteConfirms === 1 && w6b.closed && Array.isArray(savedAfter.personal) && !savedAfter.personal.includes('wf-shadow') && (savedAfter.project || []).includes('wf-shadow'),
      `W6c 删掉的是个人那份、项目那份还在（${JSON.stringify(savedAfter)}）`);
    await fx.evaluate(`(() => { const x = [...document.querySelectorAll('button')].find(b => b.offsetParent && /^(取消|Cancel)$/.test(b.textContent.trim())); if (x) x.click(); return true; })()`);
    await sleep(300);

    // W7 窄窗英文界面：桌面壳最小宽 760 物理像素，150% 缩放约 507 CSS px；再压到 390px。底栏五枚按钮都要在弹层内、点得到
    //   （修前底栏强制单行 nowrap，「Save and run」被挤出弹层右缘，弹层 overflow:hidden，点不到）。
    await fx.evaluate(`(async () => { await (await import('/js/i18n.js')).setLocale('en-US'); document.getElementById('toastTray')?.replaceChildren(); return true; })()`);
    const footAt = async (w, h) => {
      await fx.resize(w, h); await sleep(300);
      await fx.evaluate(`document.getElementById('workflowEditorBtn').click()`);
      await fx.waitForEval(`(() => { const f = document.querySelector('.modal.workflow-modal .workflow-editor-foot'); return f && f.offsetParent ? 1 : null; })()`, 200);
      await sleep(300);
      // 不调 scrollIntoView：它连 overflow:hidden 的容器也会横向滚动，把被挤出弹层的按钮滚回来，测不出「点不到」。
      // 按用户看到的原样量：按钮整块落在弹层与视口里、正中命中它自己，底栏自身不横向溢出。
      const rows = await fx.evaluate(`(() => {
        const modal = [...document.querySelectorAll('.modal.workflow-modal')].find(m => m.offsetParent);
        const foot = modal.querySelector('.workflow-editor-foot');
        const mr = modal.getBoundingClientRect();
        const buttons = [...foot.querySelectorAll('button')].map(b => {
          const r = b.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { text: b.textContent.trim(), inside: r.left >= mr.left - 1 && r.right <= mr.right + 1 && r.top >= 0 && r.bottom <= innerHeight + 1, hit: !!h && (h === b || b.contains(h)) };
        });
        return { buttons, footOverflow: foot.scrollWidth > foot.clientWidth + 1 };
      })()`);
      await fx.evaluate(`(() => { const x = [...document.querySelectorAll('.workflow-editor-foot button')].find(b => b.offsetParent && /^(取消|Cancel)$/.test(b.textContent.trim())); if (x) x.click(); return true; })()`);
      await sleep(300);
      return rows;
    };
    const w7a = await footAt(507, 700);
    const w7b = await footAt(390, 800);
    ok(w7a.buttons.length === 5 && !w7a.footOverflow && w7a.buttons.every(b => b.inside && b.hit) && w7a.buttons.some(b => b.text === 'Save and run'), `W7 507px 英文：底栏五枚按钮都在弹层内且点得到（${JSON.stringify(w7a)}）`);
    ok(w7b.buttons.length === 5 && !w7b.footOverflow && w7b.buttons.every(b => b.inside && b.hit), `W7b 390px 英文：底栏五枚按钮都在弹层内且点得到（${JSON.stringify(w7b)}）`);
    await fx.evaluate(`(async () => { await (await import('/js/i18n.js')).setLocale('zh-CN'); return true; })()`);
    await fx.resize(1280, 900); await sleep(300);

    const p0 = fx.exceptions.length;
    const p1 = await fx.evaluate(`(async () => {
      try { localStorage.removeItem('wcw.templates'); } catch {}
      window.prompt = () => '回归模板';
      const input = document.getElementById('promptInput');
      input.value = '每周一把上周新增文件整理成清单';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
      await new Promise(r => setTimeout(r, 300));
      const q = document.getElementById('paletteInput');
      if (!q) return { error: 'no palette' };
      const items = [...document.querySelectorAll('#paletteList .palette-item')];
      const item = items.find(i => /模板|template/i.test(i.textContent));
      if (!item) return { error: 'no template item', items: items.map(i => i.textContent).slice(0, 20) };
      item.click();
      await new Promise(r => setTimeout(r, 300));
      let saved = [];
      try { saved = JSON.parse(localStorage.getItem('wcw.templates') || '[]'); } catch {}
      return { saved };
    })()`);
    ok(!p1.error && Array.isArray(p1.saved) && p1.saved.some(x => x && x.name === '回归模板') && fx.exceptions.length === p0,
      `P1 命令面板「把当前输入存为模板」真存进去了、零未捕获异常（${JSON.stringify(p1)}；异常 ${JSON.stringify(fx.exceptions.slice(p0))}）`);

    // R 运行记录的标题：运行列表与班组画布同一口径 —— 模板 run 显示按当前语言翻译的模板名（修前班组读 run.title，英文界面
    //   露中文模板名）；没存标题与模板 id 的旧记录取首个任务首行（修前列表只露运行 ID、班组只显示「工作流」占位）。
    //   run 文件直接落进隔离数据根，经真服务端读出、真生产域渲染。
    const sid = (await fx.request('POST', '/api/sessions', { title: '运行标题', cwd: fx.work }))?.json?.session?.id;
    ok(Boolean(sid), 'R0 夹具会话建好');
    const runDir = path.join(fx.home, 'agent-runs', sid); fs.mkdirSync(runDir, { recursive: true });
    const seedRun = (id, extra, nodes) => fs.writeFileSync(path.join(runDir, id + '.json'), JSON.stringify({ id, sessionId: sid, status: 'succeeded', eventSeq: 1,
      createdAt: '2026-12-16T01:00:00Z', updatedAt: '2026-12-16T01:00:00Z', completedAt: '2026-12-16T01:05:00Z', nodes, taskPool: [], messages: [], ...extra }));
    seedRun('run_ab01', { workflowId: 'debate-and-judge', title: '正反辩论 → 裁决' }, [{ id: 'judge', roleLabel: '裁决', status: 'succeeded', task: '给出裁决' }]);
    seedRun('run_ab02', {}, [{ id: 'a', status: 'succeeded', task: '整理上周的会议纪要\n第二行不进标题' }]);
    await fx.setLens('classic');
    const runTitles = () => fx.evaluate(`(async () => {
      const { api } = await import('/js/net.js');
      state.currentSession = (await api('/api/sessions/${sid}')).session;
      if (!window.titleDomain) { window.titleDomain = (await import('/js/agent-workflows.js')).createAgentWorkflowsDomain(); titleDomain.bindWorkbench(); }
      await titleDomain.loadAgentWorkflows(); await titleDomain.loadAgentRuns(true);
      document.getElementById('mainViewTabCanvas').click();
      await new Promise(r => setTimeout(r, 300));
      const list = Object.fromEntries([...document.querySelectorAll('#agentRunsList .agent-run-card')].map(c => [c.dataset.runId, c.querySelector('.ar-title')?.textContent || '']));
      const crew = Object.fromEntries([...document.querySelectorAll('#wbRunbar .wb-chip')].map(c => [String(c.dataset.fk || '').replace(/^run:/, ''), c.querySelector('.wb-rc-name')?.textContent || '']));
      return { list, crew };
    })()`);
    const rZh = await runTitles();
    ok(rZh.list.run_ab01 === '正反辩论 → 裁决' && rZh.crew.run_ab01 === '正反辩论 → 裁决' && rZh.list.run_ab02 === '整理上周的会议纪要' && rZh.crew.run_ab02 === '整理上周的会议纪要',
      `R1 中文：模板 run 显示模板名，旧记录取首个任务首行（运行列表与班组一致）（${JSON.stringify(rZh)}）`);
    await fx.evaluate(`(async () => { await (await import('/js/i18n.js')).setLocale('en-US'); return true; })()`);
    const rEn = await runTitles();
    ok(rEn.list.run_ab01 === 'Debate (Pro vs Con) → Verdict' && rEn.crew.run_ab01 === 'Debate (Pro vs Con) → Verdict' && rEn.crew.run_ab02 === '整理上周的会议纪要',
      `R2 英文：运行列表与班组画布都显示翻译后的模板名，不露中文源名（${JSON.stringify(rEn)}）`);
    ok(fx.exceptions.length === p0, `R3 零未捕获异常（${JSON.stringify(fx.exceptions.slice(p0))}）`);
  } catch (error) {
    t.fail('fatal: ' + (error && error.stack || error));
  } finally {
    if (fx) await fx.close({ keepRoot: t.failures > 0 });
  }
  t.done({ exit: true });
})();
