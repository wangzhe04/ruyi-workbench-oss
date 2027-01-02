#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离（见 lib 头注）

// 真实浏览器 E2E：聊天里「本轮变更」卡的撤销（体验走查 #13 / #14）。
//
// 走查原话：
//   #13 撤销确认用的是浏览器原生 confirm()，标题「127.0.0.1:8790 显示」，像钓鱼框；而且撤销一个【新建】的
//       文件，文案写「恢复到改动前的内容」—— 实际是把它删掉。
//   #14 撤销之后刷新页面，变更卡上的「撤销」「打开 report.md」又恢复成可点，文件却已经不在了。
//
// 覆盖：
//   A 一个回合新建 report.md（假模型调 file_write），卡片上有「撤销」；
//   B 点「撤销」→ 应用内确认面板（不是原生 confirm，原生那条一次都没被叫到），正文说的是「删除」；
//     点确认 → 文件真的没了、按钮变「已撤销」；
//   C 刷新页面、重开线程 → 卡片上那一行画「已撤销」（不是可点的按钮）、「撤销整轮」也不再可点、
//     产物 chip 不再给已经删掉的 report.md 一个「打开」。
//   D（代码走查 C6／走查 U9）整轮撤销只撤回了一部分 → 如实说；撤回的那几行当场改成「已撤销」；
//   M 输入框发真实工具回合，分别检查流末与硬刷新后的四个产物、同名路径及逐文件动作。
//   T（走查 U10）工作文件夹包含如意的数据目录时，文件树里不列出它；
//   E（走查 #9）本机端点（127.0.0.1、没填密钥）时，工作台空状态不再催「填写 … 密钥」；
//   E2（走查 #19）用不了的「一键任务」卡排在能用的后面。
// 反向验证：把 session-experience.js 里 f.reverted 那一支删掉 → C1 当场红；把 confirmDanger 换回 confirm → B1 红。
//
// 判定行：`TURN UNDO BROWSER E2E: ALL PASS`。
const fs = require('fs');
const http = require('http');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');

let fail = 0;
const ok = (c, l) => { if (c) console.log('PASS ' + l); else { fail++; console.log('FAIL ' + l); } };
const THREAD = '撤销走查线程';
const THREAD2 = '部分撤销线程';
const MERGED_TURN = '按地区汇总并生成四份文件';
const OUTPUTS = [
  ['北区/汇总.md', '北区合成报告'],
  ['南区/汇总.md', '南区合成报告'],
  ['索引.md', '合成索引'],
  ['附录.md', '合成附录'],
];

async function verifyMergedTurn(fx, openThread) {
  const title = '合并产物走查';
  const paths = OUTPUTS.map(([relative]) => path.join(fx.work, relative));
  const created = await fx.request('POST', '/api/sessions', { title, cwd: fx.work });
  const sid = created.json.session.id;
  const rail = `[...document.querySelectorAll('#railList .steward-board-thread')].some(n => n.textContent.includes(${JSON.stringify(title)}))`;
  const open = async () => {
    if (!await fx.waitForEval(rail, 300)) throw Error('合并产物线程未进入侧栏');
    await openThread(title);
    if (!await fx.waitForEval(`window.state?.currentSession?.id === ${JSON.stringify(sid)}`, 300)) throw Error('未打开合并产物线程');
  };
  await open();
  const mode = await fx.evaluate("document.documentElement.dataset.uiMode");
  if (mode === 'pro') {
    await fx.evaluate("document.querySelector('#appGearBtn').click(); document.querySelector('#uiModeToggle').click(); true");
    if (!await fx.waitForEval("document.documentElement.dataset.uiMode === 'simple'")) throw Error('未切换到简易模式');
  }

  // Only delay EOF, leaving every original NDJSON byte available to the real stream
  // reader. This lets us inspect the live card before send() can reload history.
  await fx.evaluate(`(() => {
    const original = window.fetch.bind(window);
    const gate = new Promise(resolve => { window.__releaseTurnEOF = resolve; });
    window.fetch = async (...args) => {
      const res = await original(...args);
      if (new URL(args[0], location.href).pathname !== '/api/chat/say') return res;
      window.fetch = original;
      const decoder = new TextDecoder(); let text = '';
      const bytes = res.body.pipeThrough(new TransformStream({
        transform(chunk, controller) { controller.enqueue(chunk); text += decoder.decode(chunk, {stream:true}); },
        flush() {
          const events = (text + decoder.decode()).trim().split(/\\r?\\n/).map(line => JSON.parse(line));
          window.__mergedEvent = events.find(event => event.type === 'turn_summary') || null;
          return gate;
        }
      }));
      return new Response(bytes, {status:res.status, headers:res.headers});
    };
    document.querySelector('#promptInput').focus(); return true;
  })()`);
  await fx.cdp.send('Input.insertText', { text: MERGED_TURN });
  await fx.evaluate("document.querySelector('#sendBtn').click(); true");
  const event = await fx.waitForEval('window.__mergedEvent', 1200);
  const bothSources = summary => ['filesChanged', 'artifacts'].every(field =>
    paths.every(expected => summary?.[field]?.some(item => item.path === expected)));
  ok(event?.cwd === fx.work && bothSources(event), 'M1 真流保存本回合工作区，变更及产物分别包含同一批四个路径');
  const card = `document.querySelector('#messages .turn-summary[data-session-id="${sid}"]')`;
  const row = file => `[...${card}.querySelectorAll('.turn-summary-file')].find(r => r.dataset.path === ${JSON.stringify(file)})`;
  const snap = () => fx.evaluate(`(() => {
    const c = ${card}; if (!c) return null;
    const body = c.querySelector('.turn-summary-body'), toggle = c.querySelector('.ts-toggle');
    const messages = document.querySelector('#messages');
    return { cards: messages.querySelectorAll('.turn-summary').length, count:toggle.textContent,
      folded:toggle.getAttribute('aria-expanded') === 'false' && body.hidden && getComputedStyle(body).display === 'none',
      expanded:toggle.getAttribute('aria-expanded') === 'true' && !body.hidden && body.getClientRects().length > 0,
      extra: [...messages.querySelectorAll('.artifact-chip,.turn-artifacts,.ts-file-action')].filter(n => !c.contains(n)).length,
      width: c.getBoundingClientRect().width,
      rows:[...body.querySelectorAll('.turn-summary-file')].map(r => ({
        path:r.dataset.path,label:r.querySelector('.ts-path').textContent,
        open:!!r.querySelector('[data-mode="open"]'), select:!!r.querySelector('[data-mode="select"]'),
        diff:!!r.querySelector('button.ts-diff'), undo:!!r.querySelector('button.ts-undo'),
        inline:(() => { const pathRect = r.querySelector('.ts-path').getBoundingClientRect();
          let lastRight = pathRect.right;
          return [...r.querySelectorAll('button')].every(b => { const rect = b.getBoundingClientRect();
            const inRow = rect.width > 0 && rect.height > 0 && rect.left >= lastRight-1
              && rect.top <= pathRect.bottom && rect.bottom >= pathRect.top
              && rect.right <= r.getBoundingClientRect().right+1;
            lastRight = rect.right; return inRow;
          });
        })()
      })) };
  })()`);
  const checkCard = async phase => {
    const state = await snap();
    ok(state?.cards === 1 && state.extra === 0 && state.rows.length === 4 && paths.every(p => state.rows.filter(r => r.path === p).length === 1),
      phase + ' 只有一个回合末区域，每个变更及产物共用一行');
    ok(state?.folded && /4/.test(state.count), phase + ' 四个独立文件默认收起且总数可见');
    await fx.evaluate(`${card}.querySelector('.ts-toggle').click(); true`);
    const expanded = await snap();
    ok(expanded.expanded && expanded.rows.every(r => r.open && r.select && r.diff && r.undo), phase + ' 展开后四行均可打开、定位、比较或撤销');
    ok(paths.slice(0,2).every((p,i) => expanded.rows.find(r => r.path === p)?.label.replace(/\\/g,'/') === OUTPUTS[i][0]),
      phase + ' 简易模式用工作区相对路径区分两个同名文件');
    ok(expanded.width >= 350 && expanded.width <= 530 && expanded.rows.every(r => r.inline),
      phase + ' 窄卡中路径与四个操作同一行，按钮彼此不遮挡（' + Math.round(expanded.width) + 'px）');
  };
  const screenshot = async name => {
    const dir = process.env.RUYI_TURN_FILES_SCREENSHOTS;
    if (!dir) return;
    await fx.evaluate(`${card}.scrollIntoView({block:'center',behavior:'instant'}); true`);
    const clip = await fx.evaluate(`(() => { const r = ${card}.getBoundingClientRect();
      const x = Math.max(0,Math.floor(r.left)-5), y = Math.max(0,Math.floor(r.top)-5);
      return {x, y, width:Math.min(innerWidth-x,Math.ceil(r.right)-x+5), height:Math.min(innerHeight-y,Math.ceil(r.bottom)-y+5)};
    })()`);
    fs.mkdirSync(dir, {recursive:true});
    fs.writeFileSync(path.join(dir, name + '.png'), await fx.screenshot(clip));
  };
  try {
    if (!await fx.waitForEval(`Boolean(${card})`, 300)) throw Error('实时消息没有本轮变更卡');
    await screenshot('folded');
    await checkCard('M2 实时');
    await screenshot('expanded');
    await fx.evaluate(`${card}.querySelector('.ts-toggle').click(); true`);
    ok((await snap()).folded, 'M3 点击同一标题可再次收起');
  } finally {
    await fx.evaluate('window.__releaseTurnEOF(); true');
  }
  const saved = await fx.request('GET','/api/sessions/' + sid);
  ok(saved.json.session.messages.some(message => message.turnSummary?.cwd === fx.work && bothSources(message.turnSummary)),
    'M4 实际落盘的消息保存回合工作区及两组文件来源');
  await fx.cdp.send('Page.reload',{ignoreCache:true});
  await fx.waitForEval('window.state?.config', 300);
  await fx.setLens('classic');
  await open();
  if (!await fx.waitForEval(`Boolean(${card})`, 300)) throw Error('重载后的消息没有本轮变更卡');
  await checkCard('M5 重载');
  const {root} = await fx.cdp.send('DOM.getDocument');
  for (const [selector, label] of [['[data-mode=open]',/打开/],['[data-mode=select]',/定位/],['.ts-diff',/改动|差异/],['.ts-undo',/撤销/]]) {
    const button = '#messages .turn-summary-file:first-child button' + selector;
    const title = await fx.evaluate(`document.querySelector(${JSON.stringify(button)})?.title`);
    const {nodeId} = await fx.cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:button});
    const {nodes} = await fx.cdp.send('Accessibility.getPartialAXTree',{nodeId,fetchRelatives:false});
    ok(label.test(title) && nodes.some(n => !n.ignored && n.role?.value === 'button' && label.test(n.name?.value)),
      'M5 图标有鼠标提示和与操作相符的辅助功能名称（' + String(title) + '）');
  }

  // Verify the actual HTTP requests formed by all eight buttons. Fulfil only the
  // OS-launch endpoint at the network boundary so the test leaves no editor or Explorer window.
  const actions = [];
  fx.cdp.on('Fetch.requestPaused', ({requestId, request}) => {
    actions.push({method:request.method, ...JSON.parse(request.postData)});
    fx.cdp.send('Fetch.fulfillRequest', {requestId, responseCode:200,
      responseHeaders:[{name:'Content-Type',value:'application/json'}],
      body: Buffer.from('{"ok":true}').toString('base64')}).catch(() => {});
  });
  await fx.cdp.send('Fetch.enable',{patterns:[{urlPattern:'*/api/file/reveal',requestStage:'Request'}]});
  try {
    for (const file of paths) for (const action of ['open', 'select']) {
      await fx.evaluate(`${row(file)}.querySelector('[data-mode="${action}"]').click(); true`);
    }
    for (let i = 0; actions.length < 8 && i < 100; i++) await sleep(40);
    ok(actions.length === 8 && paths.every(p => ['open','select'].every(mode =>
      actions.filter(a => a.method === 'POST' && a.sessionId === sid && a.path === p && a.mode === mode).length === 1)),
      'M6 八个真实按钮请求各自对应文件、动作和所属线程');
  } finally {
    await fx.cdp.send('Fetch.disable');
  }
  // Keep a handle to the real comparison window (or the normal inline fallback).
  await fx.evaluate("const originalOpen = window.open.bind(window); window.open = (...args) => (window.__mergedPopup = originalOpen(...args)); true");
  await fx.evaluate(`${row(paths[1])}.querySelector('.ts-diff').click(); true`);
  const diff = await fx.waitForEval("(window.__mergedPopup?.document || document).querySelector('.cdiff-body')?.textContent", 300);
  ok(diff?.includes(OUTPUTS[1][1]) && !diff.includes(OUTPUTS[0][1]), 'M7 南区同名文件的比较面板显示南区实际内容');
  await fx.evaluate('window.__mergedPopup?.close(); true');
  await fx.evaluate(`${row(paths[0])}.querySelector('button.ts-undo').click(); true`);
  if (!await fx.waitForEval("Boolean(document.querySelector('.confirm-panel [data-confirm=ok]'))", 200)) throw Error('北区文件撤销确认未出现');
  await fx.evaluate("document.querySelector('.confirm-panel [data-confirm=ok]').click(); true");
  const reverted = await fx.waitForEval(`Boolean(${row(paths[0])}.querySelector('.ts-undo.done'))`, 300);
  ok(reverted && !fs.existsSync(paths[0]) && paths.slice(1).every((p,i) => fs.readFileSync(p,'utf8') === OUTPUTS[i+1][1]),
    'M8 北区行撤销只移除北区的文件，南区及其他文件内容保持正确');
  if (mode === 'pro') await fx.evaluate("document.querySelector('#appGearBtn').click(); document.querySelector('#uiModeToggle').click(); true");
}

function runTurn(port, token, sessionId, message, cwd) {
  return new Promise(resolve => {
    const raw = JSON.stringify({ sessionId, message, cwd });
    const req = http.request({
      host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', timeout: 120000,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), 'x-wcw-token': token },
    }, res => { res.on('data', () => {}); res.on('end', () => resolve(true)); });
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(raw); req.end();
  });
}

(async () => {
  let fx = null;
  let workDir = '';
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-turn-undo-',
      // 假模型就在 127.0.0.1 上、密钥留空 —— 与走查 #9 的现场一致（本机端点本来就不要密钥）。
      config: { newLook: false, permissionMode: 'bypass', uiMode: 'pro' },
      prepare: async f => {
        workDir = f.work;
        const cfgPath = path.join(f.home, 'config.json');
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        cfg.providers = cfg.providers.map(p => ({ ...p, apiKey: '' }));
        await f.request('POST', '/api/config', { providers: cfg.providers });
      },
      provider: async ctx => {
        const lastUser = [...ctx.messages].reverse().find(m => m && m.role === 'user');
        if (String(lastUser?.content || '').includes(MERGED_TURN)) {
          const n = ctx.messages.slice(ctx.messages.lastIndexOf(lastUser)).filter(m => m.role === 'tool').length;
          if (n < OUTPUTS.length) {
            const [relative, content] = OUTPUTS[n];
            // The first tool names its output relative to the turn; its journal
            // reports the absolute file. The other three callers use absolute paths.
            ctx.toolCall('file_write', {path:n === 0 ? relative : path.join(workDir,relative),content}, 'report_' + n);
          } else { ctx.text('四份文件已生成。'); ctx.stop(); }
          return;
        }
        if (/改两个文件/.test(String(lastUser && lastUser.content || ''))) {
          const tools = ctx.messages.slice(ctx.messages.lastIndexOf(lastUser)).filter(m => m && m.role === 'tool').length;
          if (tools === 0) { ctx.toolCall('file_write', { path: path.join(workDir, 'big.log'), content: 'short\n' }); return; }
          if (tools === 1) { ctx.toolCall('file_write', { path: path.join(workDir, 'note.md'), content: '# note\n' }); return; }
          ctx.text('改好了。'); ctx.stop(); return;
        }
        if (!ctx.answered) { ctx.toolCall('file_write', { path: path.join(workDir, 'report.md'), content: '# 报告\n一行\n' }); return; }
        if (ctx.messages.slice(ctx.messages.lastIndexOf(lastUser)).filter(m => m.role === 'tool').length === 1) {
          ctx.toolCall('file_edit', { path: path.join(workDir, 'report.md'), oldText: '一行', newText: '两行' }, 'report_edit'); return;
        }
        ctx.text('写好了。'); ctx.stop();
      },
    });
    const target = path.join(fx.work, 'report.md');

    /* ═════════ A 一个回合新建 report.md ═════════ */
    const created = await fx.request('POST', '/api/sessions', { title: THREAD, cwd: fx.work });
    const sid = created && created.json && (created.json.session ? created.json.session.id : created.json.id);
    ok(Boolean(sid), `A0 线程已建（${sid}）`);
    ok(await runTurn(fx.appPort, fx.token, sid, '写一份报告', fx.work), 'A1 回合跑完');
    ok(fs.existsSync(target), 'A2 report.md 真的写出来了');

    await fx.setLens('classic');
    /* ═════════ E 本机端点不催密钥（走查 #9） ═════════ */
    await fx.evaluate(`(document.getElementById('newSessionBtn') || { click() {} }).click(), true`);
    // 空状态先画一版（配置还没到，没有引擎名、也没有按钮），配置到了再重画：等引擎那一行写上 Fake 再量。
    await fx.waitForEval(`(() => { const e = document.querySelector('.empty-state .empty-engine'); return e && /Fake/.test(e.textContent) ? 1 : null; })()`, 300);
    await sleep(500);
    const empty = await fx.waitForEval(`(() => {
      const box = document.querySelector('.empty-state');
      if (!box) return null;
      const cta = box.querySelector('.empty-cta');
      return { cta: cta ? cta.textContent : '', key: String((window.state.config.providers || []).find(p => p.id === window.state.config.activeProvider)?.apiKey || '') };
    })()`, 300);
    ok(Boolean(empty) && empty.key === '' && !/密钥/.test(empty.cta),
      `E1 本机端点、密钥为空：空状态不催「填写 … 密钥」（实测 ${JSON.stringify(empty)}）`);
    // E2（走查 #19）：用不了的「一键任务」卡（需要配置／离线）排在能用的后面，不占首屏位置。
    // 首页任务卡要等能力探测返回。用夹具的标准就绪等待，再检查卡片顺序。
    const cards = await fx.waitForEval(`(() => { const list = [...document.querySelectorAll('.empty-state .pb-grid .pb-card')]; return list.length ? list.map(c => c.classList.contains('unavailable') ? 0 : 1) : null; })()`) || [];
    const firstUnavailable = cards.indexOf(0);
    ok(cards.length > 0 && (firstUnavailable < 0 || cards.slice(firstUnavailable).every(v => v === 0)),
      `E2 用不了的一键任务卡都排在能用的后面（实测 ${JSON.stringify(cards)}）`);
    const openThread = (title = THREAD) => fx.evaluate(`(() => {
      const item = [...document.querySelectorAll('#railList .steward-board-thread')].find(node => node.textContent.includes(${JSON.stringify(title)}));
      if (!item) return false;
      item.querySelector('.steward-board-thread-title').click();
      return true;
    })()`);
    await fx.waitForEval(`[...document.querySelectorAll('#railList .steward-board-thread')].some(n => n.textContent.includes(${JSON.stringify(THREAD)})) ? 1 : null`, 300);
    await openThread();
    const card = await fx.waitForEval(`(() => {
      const row = [...document.querySelectorAll('.turn-summary-file')].find(r => r.textContent.includes('report.md'));
      const btn = row && row.querySelector('button.ts-undo');
      return btn ? { text: btn.textContent } : null;
    })()`, 300);
    ok(Boolean(card), `A3 「本轮变更」卡上 report.md 那一行有「撤销」（实测 ${JSON.stringify(card)}）`);

    await fx.evaluate("document.querySelector('[data-tab=changes]').click(); document.querySelector('#changesRefreshBtn').click(); true");
    const editRow = "document.querySelector('#changesList .change-op.modify')?.closest('.change-row')?.querySelector('.change-undo')";
    await fx.waitForEval('Boolean(' + editRow + ')', 300);
    await fx.evaluate(editRow + '.click(); true');
    await fx.evaluate("document.querySelector('.confirm-foot button.primary').click(); true");
    await fx.waitForEval("window.state.currentSession.messages.some(m => m.turnSummary?.filesChanged?.some(f => f.path.endsWith('report.md') && f.entrySeq === 0))", 300);
    ok(fs.readFileSync(target, 'utf8').includes('一行'), 'Changes restores the first version before summary undo');

    /* ═════════ B 应用内确认，说的是「删除」 ═════════ */
    await fx.evaluate(`(() => { window.__nativeConfirm = 0; window.confirm = () => { window.__nativeConfirm += 1; return true; }; return true; })()`);
    await fx.evaluate(`(() => {
      const row = [...document.querySelectorAll('.turn-summary-file')].find(r => r.textContent.includes('report.md'));
      row.querySelector('button.ts-undo').click();
      return true;
    })()`);
    const panel = await fx.waitForEval(`(() => {
      const p = document.querySelector('.modal-backdrop.confirm-panel');
      return p ? { text: p.textContent, native: window.__nativeConfirm } : null;
    })()`, 200);
    ok(Boolean(panel) && panel.native === 0, `B1 弹的是应用内确认面板，原生 confirm 一次都没叫（实测 native=${panel && panel.native}）`);
    ok(Boolean(panel) && /删除/.test(panel.text) && !/恢复到改动前/.test(panel.text),
      `B2 撤销「新建」的说法是删除，不是「恢复到改动前」（实测 ${JSON.stringify(panel && panel.text.slice(0, 120))}）`);
    await fx.evaluate(`(document.querySelector('.modal-backdrop.confirm-panel [data-confirm="ok"]').click(), true)`);
    let gone = false;
    for (let i = 0; i < 100 && !gone; i++) { gone = !fs.existsSync(target); if (!gone) await sleep(100); }
    ok(gone, 'B3 确认之后 report.md 真的被删掉了');
    const doneLive = await fx.waitForEval(`(() => {
      const row = [...document.querySelectorAll('.turn-summary-file')].find(r => r.textContent.includes('report.md'));
      const b = row && row.querySelector('.ts-undo');
      return b && b.classList.contains('done') ? b.textContent : null;
    })()`, 200);
    ok(Boolean(doneLive), `B4 当场变成「已撤销」（实测 ${JSON.stringify(doneLive)}）`);

    /* ═════════ C 刷新之后仍然是「已撤销」 ═════════ */
    await fx.cdp.send('Page.reload', { ignoreCache: true });
    await fx.waitForEval(`window.state && window.state.config ? 1 : null`, 300);
    await fx.setLens('classic');
    await fx.waitForEval(`[...document.querySelectorAll('#railList .steward-board-thread')].some(n => n.textContent.includes(${JSON.stringify(THREAD)})) ? 1 : null`, 300);
    await openThread();
    const after = await fx.waitForEval(`(() => {
      const row = [...document.querySelectorAll('.turn-summary-file')].find(r => r.textContent.includes('report.md'));
      if (!row) return null;
      const card = row.closest('.turn-summary');
      const undoBtn = row.querySelector('button.ts-undo');
      const undoAllBtn = card && card.querySelector('button.ts-undo-all');
      return { rowText: row.textContent, undoBtn: Boolean(undoBtn), undoAllBtn: Boolean(undoAllBtn), fileActions: row.querySelectorAll('.ts-file-action').length };
    })()`, 300);
    ok(Boolean(after) && !after.undoBtn && /已撤销/.test(after.rowText),
      `C1 刷新后那一行画「已撤销」，不是一枚可点的「撤销」（实测 ${JSON.stringify(after)}）`);
    ok(Boolean(after) && !after.undoAllBtn, 'C2 刷新后「撤销整轮」不再可点（这一轮已经没有可撤的文件）');
    ok(Boolean(after) && after.fileActions === 0, 'C3 已撤销的新建文件行不再提供打开或定位');

    /* ═════════ D 整轮撤销只撤回了一部分（代码走查 C6 / 走查 U9） ═════════ */
    // big.log 改前 6MB，超过留底上限 → 撤不回；note.md 是新建的 → 撤得回。修前：按钮写「已撤销」、提示说成功，
    // 逐个文件的「撤销」按钮也还挂着（再点报「撤销失败」）。
    const big = path.join(fx.work, 'big.log'), note = path.join(fx.work, 'note.md');
    fs.writeFileSync(big, 'x'.repeat(6 * 1024 * 1024));
    const created2 = await fx.request('POST', '/api/sessions', { title: THREAD2, cwd: fx.work });
    const sid2 = created2 && created2.json && (created2.json.session ? created2.json.session.id : created2.json.id);
    ok(await runTurn(fx.appPort, fx.token, sid2, '改两个文件', fx.work) && fs.existsSync(note) && fs.statSync(big).size < 100, 'D0 第二个线程的回合改了两个文件');
    await fx.waitForEval(`[...document.querySelectorAll('#railList .steward-board-thread')].some(n => n.textContent.includes(${JSON.stringify(THREAD2)})) ? 1 : null`, 300);
    await openThread(THREAD2);
    await fx.waitForEval(`document.querySelector('.turn-summary button.ts-undo-all') && [...document.querySelectorAll('.turn-summary-file')].some(r => r.textContent.includes('note.md')) ? 1 : null`, 300);
    await fx.evaluate(`(() => {
      const original = window.fetch;
      window.fetch = async (...args) => {
        if (new URL(args[0], location.href).pathname !== '/api/checkpoints/rollback') return original.apply(window, args);
        window.fetch = original;
        return Response.json({ ok: false, failed: [{ reason: 'workspace_file_changed', recoveryPath: '/work/.rollback-example/file' }] });
      };
      document.querySelector('.turn-summary button.ts-undo-all').click();
      return true;
    })()`);
    await fx.waitForEval(`document.querySelector('.modal-backdrop.confirm-panel [data-confirm="ok"]') ? 1 : null`, 200);
    await fx.evaluate(`(document.querySelector('.modal-backdrop.confirm-panel [data-confirm="ok"]').click(), true)`);
    ok(await fx.waitForEval(`document.querySelector('#toastTray').textContent.includes('/work/.rollback-example/file')`, 300), 'Undo shows the location of a displaced file');
    await fx.evaluate(`(document.querySelector('.turn-summary button.ts-undo-all').click(), true)`);
    await fx.waitForEval(`document.querySelector('.modal-backdrop.confirm-panel [data-confirm="ok"]') ? 1 : null`, 200);
    await fx.evaluate(`(document.querySelector('.modal-backdrop.confirm-panel [data-confirm="ok"]').click(), true)`);
    const partial = await fx.waitForEval(`(() => {
      const toast = [...document.querySelectorAll('#toastTray .toast')].map(n => n.textContent).find(x => /没能撤回/.test(x));
      if (!toast) return null;
      const card = [...document.querySelectorAll('.turn-summary')].find(c => c.textContent.includes('note.md'));
      const row = name => [...card.querySelectorAll('.turn-summary-file')].find(r => r.textContent.includes(name));
      return {
        toast, head: (card.querySelector('.ts-undo-all') || {}).textContent || '',
        noteDone: Boolean(row('note.md').querySelector('.ts-undo.done')) && !row('note.md').querySelector('button.ts-undo'),
        bigText: row('big.log').textContent,
      };
    })()`, 200);
    ok(Boolean(partial) && /撤回了 1 个文件，另有 1 个没能撤回/.test(partial.toast) && /没有留底/.test(partial.toast),
      `D1 一部分撤不回 → 如实说撤回了几个、几个没撤回、为什么（实测 ${JSON.stringify(partial && partial.toast)}）`);
    ok(Boolean(partial) && partial.head === '部分已撤销', `D2 「撤销整轮」改成「部分已撤销」，不说「已撤销」（实测 ${JSON.stringify(partial && partial.head)}）`);
    ok(Boolean(partial) && partial.noteDone, 'D3 撤回了的 note.md 那一行当场改成「已撤销」，不再挂着可点的「撤销」');
    ok(Boolean(partial) && !/已撤销/.test(partial.bigText) && !fs.existsSync(note) && fs.statSync(big).size < 100,
      `D4 撤不回的 big.log 那一行不说「已撤销」；note.md 真的删了、big.log 没被动（实测 ${JSON.stringify(partial && { bigText: partial.bigText, note: fs.existsSync(note), big: fs.statSync(big).size })}）`);

    await verifyMergedTurn(fx, openThread);

    /* ═════════ T 文件树不露如意自己的数据目录（走查 U10） ═════════ */
    // 夹具的数据目录就是 fx.home；把一条线程的工作文件夹设成它的上一级（等价于「工作文件夹 = 整个用户目录」）。
    const THREAD3 = '文件树线程';
    await fx.request('POST', '/api/sessions', { title: THREAD3, cwd: fx.root });
    await fx.waitForEval(`[...document.querySelectorAll('#railList .steward-board-thread')].some(n => n.textContent.includes(${JSON.stringify(THREAD3)})) ? 1 : null`, 300);
    await openThread(THREAD3);
    await fx.waitForEval(`window.state && window.state.currentSession && window.state.currentSession.title === ${JSON.stringify(THREAD3)} ? 1 : null`, 200);
    await fx.evaluate(`(document.querySelector('.tool-pane .tool-tabs button[data-tab="files"]') || { click() {} }).click(), true`);
    await fx.evaluate(`(document.getElementById('fileTreeRefreshBtn') || { click() {} }).click(), true`);
    const treeNames = await fx.waitForEval(`(() => {
      const names = [...document.querySelectorAll('#fileTree .ftree-name')].map(n => n.textContent);
      return names.includes('work') ? names : null;
    })()`, 200);
    if (!treeNames) console.log('# 诊断 T1', JSON.stringify(await fx.evaluate(`({ cur: window.state.currentSession && [window.state.currentSession.title, window.state.currentSession.cwd], tab: Boolean(document.querySelector('.tool-pane .tool-tabs button[data-tab="files"]')), tabs: [...document.querySelectorAll('[data-tab]')].map(b => b.dataset.tab), tree: (document.getElementById('fileTree') || {}).textContent, root: (document.getElementById('fileTreeRoot') || {}).textContent })`)));
    ok(Boolean(treeNames) && !treeNames.includes(path.basename(fx.home)) && treeNames.includes('work'),
      `T1 工作文件夹包含如意的数据目录时，文件树里不列出它（实测 ${JSON.stringify(treeNames)}）`);
    ok(fx.exceptions.length === 0, `F1 零未捕获异常（${JSON.stringify(fx.exceptions)}）`);
  } catch (error) {
    fail++;
    console.log('FAIL fatal: ' + (error && error.stack || error));
  } finally {
    if (fx) await fx.close({ keepRoot: fail > 0 });
  }
  console.log('\nTURN UNDO BROWSER E2E: ' + (fail ? `FAIL (${fail})` : 'ALL PASS'));
  process.exit(fail ? 1 : 0);
})();
