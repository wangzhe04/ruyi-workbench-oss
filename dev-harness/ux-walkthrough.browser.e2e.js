#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.1 收尾体验走查，真页面真服务（假模型）。每一段都是走查里一次真的停顿：
//   L 配置还没到时就停在管家视角，不闪一屏「去配置 API Key」；选了英文的人刷新后不先看见中文
//   E 密钥不对：当场与刷新后都是「谁不认这把密钥 ＋ 改密钥／重试」，没有整段 JSON；普通回答下面不挂空的「本轮变更」与「记忆：0 0 0」
//   T 说完之后几步过程收成一行，点开、跳转都还找得到
//   N 别的线程来要权限：不弹窗盖住手上的事，小窗自己展开、写着整条命令，就地「允许」真的放行；看着的那条照旧弹窗；停下的那一轮原地说一句
//   H 助手在干活：卡片上一人一行（谁、在做什么）
//   F 右栏「文件」跟着线程走；新线程从头显示、首屏只摆六个任务
//   K Ctrl+K：等你的排最前，敲几个字回车就到那条线程
//   D 草稿跟着线程走
//   O 事项待决：打开就停在第一条上，按钮不用再点开
const fs = require('fs');
const http = require('http');
const path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { getFreePort } = require('./free-port.js');
const runner = createRunner('UX WALKTHROUGH BROWSER');
const { ok } = runner;

// 自己的假模型：按最后一句用户的话里的记号决定怎么回，401 走真的 HTTP 状态码。
function provider(port) {
  const text = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.map(p => (p && p.text) || '').join('') : '');
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    if (req.url.includes('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"fake-model"}]}'); }
    const body = JSON.parse(raw || '{}'), messages = body.messages || [], at = messages.findLastIndex(m => m.role === 'user');
    const said = text(messages[at]?.content), used = messages.slice(at + 1).filter(m => m.role === 'tool').length;
    const helper = messages.some(m => m.role === 'system' && text(m.content).includes('子任务执行体'));
    if (said.includes('BADKEY')) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"Incorrect API key provided: sk-xx","type":"invalid_request_error","code":"invalid_api_key"}}'); }
    if (body.stream === false) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: '{}' }, finish_reason: 'stop' }] })); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = value => { try { res.write('data: ' + JSON.stringify(value) + '\n\n'); } catch { /* 对端走了 */ } };
    const say = content => send({ choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] });
    const call = (name, args) => { send({ choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: 'c' + used + name, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: null }] }); send({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }); };
    const stop = () => { send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }); send({ choices: [], usage: { prompt_tokens: 8, completion_tokens: 4 } }); };
    if (helper) { if (used < 1) call('powershell_run', { command: 'Start-Sleep -Seconds ' + (said.includes('快') ? 1 : 25) + '; Write-Output ok' }); else { say('做完了。'); stop(); } }
    else if (/^CREW/.test(said) && !used) call('orchestrate_agents', { nodes: [{ id: 'api', task: '查接口', toolTier: 'exec' }, { id: 'test', task: '跑测试', toolTier: 'exec', dependsOn: ['api'] }] });
    else if (/^QUICK/.test(said) && !used) call('orchestrate_agents', { nodes: [{ id: 'quick1', task: '快查接口', toolTier: 'exec' }, { id: 'quick2', task: '快跑测试', toolTier: 'exec', dependsOn: ['quick1'] }] });
    else if (/^ASKPERM/.test(said) && !used) call('powershell_run', { command: 'Remove-Item -Force -Path old.txt -ErrorAction SilentlyContinue; Set-Content -Path allowed.txt -Value ok' });
    else if (said.includes('STEPS') && used < 4) call('file_list', { path: used % 2 ? '.' : 'a.txt' });
    else if (said.includes('SLOW')) { for (let i = 0; i < 200 && !res.destroyed; i++) { say('第' + i + '句。'); await sleep(100); } stop(); }
    else { say('好的。'); stop(); }
    res.end('data: [DONE]\n\n');
  });
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

(async () => {
  let fx, model;
  const ids = {};
  try {
    const port = await getFreePort();
    model = await provider(port);
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-ux-walk-', width: 1280, height: 900,
      config: { theme: 'light', permissionMode: 'auto', stewardProviderId: 'fake', stewardModel: 'fake-model',
        providers: [{ id: 'other', label: '别家', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + port + '/other', apiKey: 'other-fixture-key', model: 'other-model', models: [{ id: 'other-model', label: 'Other' }] }, { id: 'fake', label: 'DeepSeek', type: 'openai-compat', baseUrl: 'http://127.0.0.1:' + port, apiKey: 'browser-fixture-auth-only', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }] },
      prepare: async f => {
        for (const [key, title] of [['a', '甲线程'], ['b', '乙线程'], ['c', '丙线程']]) {
          const cwd = path.join(f.root, key + '-folder'); fs.mkdirSync(cwd); fs.writeFileSync(path.join(cwd, key + '.txt'), key);
          ids[key] = (await f.request('POST', '/api/sessions', { title, cwd })).json.session.id;
        }
      },
    });
    const ev = fx.evaluate, until = (expression, n = 300) => fx.waitForEval(expression, n);
    const open = async key => { await ev(`document.querySelector('#railList .steward-board-thread[data-session-id="${ids[key]}"] .steward-board-thread-title').click(), true`); return until(`window.state.currentSession?.id === '${ids[key]}' ? 1 : null`); };
    const send = async text => { await ev(`(() => { const box = document.getElementById('promptInput'); box.focus(); box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`); };
    const idle = () => until('!window.state.streaming ? 1 : null', 600);
    const seen = selector => `(() => { const n = document.querySelector(${JSON.stringify(selector)}); return n && n.getClientRects().length ? 1 : null; })()`;

    // ── L 首屏 ───────────────────────────────────────────────────────────────
    let hold = true; const held = [];
    fx.cdp.on('Fetch.requestPaused', event => {
      if (hold) { held.push(event.requestId); return; }
      fx.cdp.send('Fetch.continueRequest', { requestId: event.requestId }).catch(() => {});
    });
    await ev(`localStorage.removeItem('wcw.shellMode'), true`);
    await fx.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/status*' }] });
    await fx.cdp.send('Page.reload');
    await until(`document.readyState !== 'loading' && window.state && document.querySelector('#lensSeg [data-lens]')?.onclick ? 1 : null`, 600);
    const seenModes = [];
    for (let i = 0; i < 12; i++) { seenModes.push(await ev(`document.documentElement.getAttribute('data-shell-mode')`)); await sleep(60); }
    ok(seenModes.every(mode => mode === 'steward'), 'L1 配置扣着的时候一直停在管家视角（' + [...new Set(seenModes)].join('→') + '）');
    ok(await ev(`!document.querySelector('.onboard-start-guide') && !document.getElementById('messages').textContent.includes('API Key')`), 'L2 不拿空配置画「第一步…去配置 API Key」');
    hold = false; for (const requestId of held) await fx.cdp.send('Fetch.continueRequest', { requestId }).catch(() => {});
    ok(Boolean(await until(`window.state?.status && document.getElementById('stewardFeed').children.length && !document.getElementById('stewardShell').hasAttribute('data-boot') ? 1 : null`, 600)), 'L3 配置到了照常到访，问候画出来');
    await fx.cdp.send('Fetch.disable');
    await fx.request('POST', '/api/config', { locale: 'en-US' });
    await fx.cdp.send('Page.reload'); await until(`window.state?.status ? 1 : null`, 600); await until(`document.documentElement.lang === 'en-US' ? 1 : null`);
    ok(await ev(`localStorage.getItem('wcw.locale')`) === 'en-US', 'L4 记住上一次的语言，下次开机头一拍就用它');
    await fx.request('POST', '/api/config', { locale: 'zh-CN' });
    await fx.cdp.send('Page.reload'); await until(`window.state?.status && document.documentElement.lang === 'zh-CN' && document.querySelectorAll('#railList .steward-board-thread').length >= 3 ? 1 : null`, 600);
    await fx.setLens('classic');

    // ── E 失败说人话；普通回答下面不挂空卡 ───────────────────────────────────────
    await open('a'); await send('随便说一句'); await idle();
    ok(await until(`document.querySelector('#messages .message:last-child')?.innerText.includes('好的。') ? 1 : null`)
      && await ev(`!document.querySelector('#messages .turn-summary') && [...document.querySelectorAll('#messages .message.assistant')].at(-1).querySelector('.msg-actions') && ![...document.querySelectorAll('#messages .msg-main > :not(.msg-actions)')].some(n => /记忆/.test(n.innerText))`), 'E1 没改文件、没带记忆的回答下面什么都不挂，只有它的操作条（里面有「存为记忆」那枚钮）');
    await send('BADKEY 看看价格'); await until(seen('.turn-error-card'));  await idle();
    const card = `(() => { const c = [...document.querySelectorAll('.turn-error-card')].at(-1); if (!c) return null; const row = c.closest('.message'); return { title: c.querySelector('.error-card-title').textContent, buttons: [...c.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.textContent), raw: /\\{"error"/.test(row.innerText), banner: !document.getElementById('resumeBanner').classList.contains('hidden') }; })()`;
    const live = await ev(card);
    ok(live && live.title === 'DeepSeek 不认这把密钥' && live.buttons.join() === '改密钥,重试' && !live.raw && !live.banner, 'E2 当场：说清是谁、给两枚钮，不出整段 JSON，也不再叠一条「上次任务未完成」 ' + JSON.stringify(live));
    await fx.cdp.send('Page.reload'); await until(seen('.turn-error-card'), 600);
    const again = await ev(card);
    ok(again && again.title === live.title && again.buttons.join() === live.buttons.join() && !again.raw, 'E3 刷新之后还是同一张卡 ' + JSON.stringify(again));
    await ev(`[...document.querySelectorAll('.turn-error-card button')].find(b => b.textContent === '重试').click(), true`);
    ok(Boolean(await until(`document.querySelectorAll('#messages .message.user').length === 3 ? 1 : null`)), 'E4 「重试」把那句话再发一遍'); await idle();
    ok(await ev(`[...document.querySelectorAll('.turn-error-card [data-act]')].filter(b => b.offsetParent).length`) === 1, 'E5 只有最后一条错误还请人按');

    // E6 「改密钥」：三个地方按下去都到不认密钥的那一家（它不是第一家），光标在密钥框里、整格选中；哪儿都不出现密钥，那一格也不亮出来。
    const keys = ['browser-fixture-auth-only', 'other-fixture-key'], landed = async button => {
      await ev(`(document.querySelectorAll('.prov-key-eye').forEach(n => { if (n.previousElementSibling.type === 'password') n.click(); }), (${button}).click(), true)`); await sleep(400);
      const at = await ev(`(() => { const n = document.activeElement, card = n.closest('.prov-card'); return { card: card?.querySelector('.prov-label').value, key: Boolean(n.closest('.prov-key-wrap')), type: n.type, all: n.selectionStart === 0 && n.selectionEnd === n.value.length && n.value.length > 0,
        name: n.getAttribute('aria-label'), seen: Boolean(n.getClientRects().length), leaked: ${JSON.stringify(keys)}.some(k => document.documentElement.outerHTML.includes(k) || [...document.querySelectorAll('input, textarea')].some(x => x.value.includes(k))) }; })()`);
      await ev(`document.querySelector('#settingsModal .modal-head button').click(), true`); return at;
    };
    const right = at => at && at.card === 'DeepSeek' && at.key && at.type === 'password' && at.all && at.seen && /DeepSeek/.test(at.name) && !at.leaked;
    let at = await landed(`[...document.querySelectorAll('#messages .turn-error-card button')].filter(b => b.textContent === '改密钥').at(-1)`);
    ok(right(at), 'E6 工作台的失败卡：「改密钥」到了 DeepSeek 的密钥框 ' + JSON.stringify(at));
    await fx.setLens('steward'); await ev(`document.querySelector('#railList .steward-board-thread[data-session-id="${ids.a}"] .steward-board-thread-title').click(), true`);
    await until(seen('#stewardDrawerFailure .error-card-actions button'), 400);
    at = await landed(`document.querySelector('#stewardDrawerFailure .error-card-actions button')`); ok(right(at), 'E6b 管家的右栏里也是 ' + JSON.stringify(at));
    await ev(`(() => { const n = document.getElementById('stewardComposerInput'); n.value = 'BADKEY 你好'; n.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('stewardComposerSend').click(); return true; })()`);
    const inTalk = `[...document.querySelectorAll('#stewardFeed .steward-act')].filter(b => b.textContent === '改密钥').at(-1)`;
    await until(`${inTalk} ? 1 : null`, 600); at = await landed(inTalk); ok(right(at), 'E6c 管家自己答不上来时也是 ' + JSON.stringify(at));
    await fx.setLens('classic'); await open('a');

    // ── T 过程收成一行 ───────────────────────────────────────────────────────
    await send('STEPS'); await until(`document.querySelector('#messages .message:last-child')?.innerText.includes('好的。') ? 1 : null`, 900); await idle();
    const steps = `(() => { const m = [...document.querySelectorAll('#messages .message.assistant')].at(-1); const g = m.querySelector('.narrative-process-group'); return { label: g?.querySelector('.narrative-process-label').textContent, open: g?.open, loose: [...m.querySelectorAll('.tool-card')].filter(c => !c.closest('.narrative-process-group')).length, record: m.querySelectorAll('.turn-record').length }; })()`;
    const folded = await ev(steps);
    ok(/^做了 4 步/.test(folded.label || '') && folded.open === false && folded.loose === 0 && folded.record === 1, 'T1 说完之后，连着的几步收成一行，留下的是结论 ' + JSON.stringify(folded));
    await ev(`[...document.querySelectorAll('#messages .turn-record-jump')].at(-1).click(), true`); await sleep(400);
    ok((await ev(steps)).open === true, 'T2 从「本轮记录」跳过去，收着的那一段会打开');

    // ── N 等你处理 ──────────────────────────────────────────────────────────
    await open('b');
    void fx.request('POST', '/api/chat/stream', { sessionId: ids.c, cwd: path.join(fx.root, 'c-folder'), message: 'ASKPERM' }, 120000);
    ok(Boolean(await until(seen('.prompt-dock-panel .pd-allow'), 900)), 'N1 别的线程来要权限：小窗自己展开');
    const dock = await ev(`({ modal: Boolean(document.querySelector('.prompt-queue-modal')), text: document.querySelector('.prompt-dock-panel').innerText, focus: document.activeElement?.id || document.activeElement?.tagName })`);
    ok(!dock.modal && dock.text.includes('丙线程') && dock.text.includes('Set-Content -Path allowed.txt -Value ok') && dock.text.includes('删数据'), 'N2 没有弹窗盖住手上的事；写着哪条线程、整条命令、为什么来问 ' + JSON.stringify(dock));
    await until(seen(`#railList .steward-board-thread[data-session-id="${ids.c}"] .is-asks-you`), 600);
    const row = await ev(`(() => { const r = document.querySelector('#railList .steward-board-thread[data-session-id="${ids.c}"]'); return { sub: r.querySelector('.steward-board-sub')?.textContent, wait: Boolean(r.querySelector('.steward-board-wait')?.getClientRects().length), height: Math.round(r.getBoundingClientRect().height) }; })()`);
    ok(row.sub === '执行命令' && !row.wait && row.height <= 72, 'N3 左栏那一行只说要做什么，不把「等你」说四遍 ' + JSON.stringify(row));

    // ── K / D 趁它等着 ───────────────────────────────────────────────────────
    await ev(`(() => { const box = document.getElementById('promptInput'); box.value = '写给乙的半句'; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await fx.key('k', { code: 'KeyK', keyCode: 75, modifiers: 2 });
    await until(seen('#paletteList .palette-item'));
    const palette = await ev(`[...document.querySelectorAll('#paletteList > *')].slice(0, 3).map(n => n.innerText.replace(/\\s+/g, ' ').trim())`);
    ok(palette[0] === '等你' && palette[1].startsWith('丙线程') && palette[2] === '线程', 'K1 Ctrl+K 第一组就是等你的 ' + JSON.stringify(palette));
    await fx.cdp.send('Input.insertText', { text: '甲' });
    await until(`document.querySelector('#paletteList .palette-item.sel')?.innerText.includes('甲线程') ? 1 : null`);
    await fx.enter();
    ok(Boolean(await until(`window.state.currentSession?.id === '${ids.a}' && document.getElementById('paletteModal').classList.contains('hidden') ? 1 : null`)), 'K2 敲一个字、回车，就到那条线程');
    ok(Boolean(await until(`document.getElementById('promptInput').value === '' ? 1 : null`)), 'D1 乙的半句没有跟到甲来');
    ok(Boolean(await until(`document.getElementById('fileTreeRoot').textContent.includes('a-folder') && document.getElementById('fileTree').innerText.includes('a.txt') ? 1 : null`)), 'F1 右栏「文件」换成了甲的文件夹');
    await open('b');
    ok(Boolean(await until(`document.getElementById('promptInput').value === '写给乙的半句' ? 1 : null`)), 'D2 回到乙，半句还在');

    // ── N 就地放行 ─────────────────────────────────────────────────────────
    await until(`document.querySelector('.pd-list').dataset.settling ? null : 1`);   // 名单刚摆出来的 600 毫秒里按了不算（prompt-press.js）
    await ev(`document.querySelector('.prompt-dock-panel .pd-allow').click(), true`);
    let written = false; for (let i = 0; i < 200 && !written; i++) { written = fs.existsSync(path.join(fx.root, 'c-folder', 'allowed.txt')); if (!written) await sleep(50); }
    ok(written && Boolean(await until(`!document.querySelector('.prompt-dock') || document.querySelector('.prompt-dock').hidden ? 1 : null`)), 'N4 小窗里按「允许」，命令真的跑了，小窗收起');
    await ev(`(() => { const box = document.getElementById('promptInput'); box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await send('ASKPERM');
    ok(Boolean(await until(seen('.permission-modal'), 900)) && await ev(`document.querySelector('.permission-modal h3').textContent`) === '等你同意', 'N5 正看着的这条线程来要权限，照旧弹窗问');
    await sleep(700);   // 弹窗刚出现的 600 毫秒里按了不算（prompt-press.js）
    await ev(`[...document.querySelectorAll('.permission-modal .modal-foot button')].find(b => b.textContent === '拒绝').click(), true`);
    ok(Boolean(await until(`document.querySelector('.permission-modal') ? null : 1`)), 'N5 按「拒绝」以后弹窗收起'); await idle();

    // ── 停止 ───────────────────────────────────────────────────────────────
    await send('SLOW'); await until(`/第3句/.test(document.getElementById('messages').innerText) ? 1 : null`, 600);
    const writing = await until(`document.querySelector('.turn-activity .ta-text')?.textContent === '正在写回答' ? 1 : null`, 300);
    ok(Boolean(writing), 'S1 正文在往外写时状态条说「正在写回答」 ' + JSON.stringify(await ev(`document.querySelector('.turn-activity .ta-text')?.textContent || ''`)));
    await ev(`document.getElementById('sendBtn').click(), true`); await idle();
    ok(await until(seen('.turn-stopped')) && await ev(`document.querySelectorAll('.turn-stopped').length`) === 1, 'S2 停下的那一轮在原地说一句，带「接着做」');

    // ── H 助手 ─────────────────────────────────────────────────────────────
    await open('c'); await send('CREW 分头做');
    const lines = await until(`(() => { const rows = [...document.querySelectorAll('#messages .bg-helper')].map(r => [r.dataset.tone, r.children[1].textContent, r.children[2].textContent]); return rows.length === 2 && rows[0][0] === 'running' && rows[0][2] === '执行命令' ? rows : null; })()`, 900);
    ok(Boolean(lines) && lines[0][1] === '查接口' && lines[1][2] === '等前面的做完', 'H1 卡片上一人一行：谁、在做什么、谁在等 ' + JSON.stringify(lines || await ev(`[...document.querySelectorAll('#messages .subagent-card, #messages .bg-helper, .bg-tray')].map(n => n.innerText)`)));
    ok(await ev(`document.querySelector('.bg-tray-count')?.textContent`) === '1 个助手在干活', 'H2 输入框上那一枚数的是在干活的人');
    const single = `[...document.querySelectorAll('#messages .subagent-card[data-agent-key]')].map(n => ({ shown: n.getClientRects().length > 0, text: n.querySelector('.subagent-head').innerText }))`;
    ok((await ev(single)).length > 0 && (await ev(single)).every(n => !n.shown), 'H3 同一批人的单张卡先收着，不再各说各的 ' + JSON.stringify(await ev(single)));

    // 做完、刷新以后：说的是派了什么活，不是 [quick1] 这种编号
    await open('a'); await send('QUICK 快做两件'); await until(`!window.state.streaming && /做完了|好的/.test(document.querySelector('#messages .message:last-child')?.innerText || '') ? 1 : null`, 900);
    await fx.cdp.send('Page.reload'); await until(`window.state?.status && document.querySelector('#railList .steward-board-thread[data-session-id="${ids.a}"] .steward-board-thread-title') ? 1 : null`, 600);
    if (await ev(`window.state.currentSession?.id !== '${ids.a}'`)) await open('a');
    await until(`document.querySelectorAll('#messages .narrative-workflow .sa-title').length >= 2 ? 1 : null`, 400);
    const done = await ev(`[...document.querySelectorAll('#messages .narrative-workflow .sa-title')].map(n => n.textContent)`);
    ok(done.length === 2 && done.includes('快查接口') && done.includes('快跑测试') && !done.some(n => n.includes('[')), 'H4 刷新以后用派的活来称呼 ' + JSON.stringify(done));
    if (process.env.RUYI_SHOT_DIR) fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'ux-helpers.png'), await fx.screenshot());

    // 图标栏：「N 项运行提示」缩成一颗点，不把行撑高
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(500);
    const chip = await ev(`(() => { const head = document.querySelector('.task-rail .steward-board-thread-head'), before = head.getBoundingClientRect().height; const n = document.createElement('button'); n.className = 'steward-health-badge'; n.textContent = '1 项运行提示'; head.append(n); const r = n.getBoundingClientRect(), rail = document.querySelector('.task-rail').getBoundingClientRect(), after = head.getBoundingClientRect().height; n.remove(); return { width: r.width, right: r.right, rail: rail.right, before, after }; })()`);
    ok(chip.width <= 14 && chip.right <= chip.rail && chip.after === chip.before, 'R1 窄窗口的图标栏里，运行提示是一颗点 ' + JSON.stringify(chip));
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await sleep(300);

    // ── F 新线程 ────────────────────────────────────────────────────────────
    await ev(`document.getElementById('newSessionBtn').click(), true`);
    ok(Boolean(await until(`document.querySelector('#messages .empty-state .pb-card') ? 1 : null`)), 'F2 新线程给起始页'); await sleep(500);
    const start = await ev(`({ top: document.getElementById('messages').scrollTop, cards: [...document.querySelectorAll('.pb-card')].filter(c => c.offsetParent).length, all: document.querySelectorAll('.pb-card').length, guide: Boolean(document.querySelector('.onboard-start-guide')) })`);
    ok(start.top === 0 && start.cards <= 6 && start.all > start.cards && !start.guide, 'F3 从头显示，只摆六张，其余收在「还有 N 个任务」；引导走完了不再说第一步 ' + JSON.stringify(start));
    await ev(`document.querySelector('.pb-more').click(), true`);
    ok(await ev(`[...document.querySelectorAll('.pb-card')].filter(c => c.offsetParent).length`) === start.all, 'F4 点开就是全部');

    ok(fx.exceptions.length === 0, '页面没有未捕获异常 ' + JSON.stringify(fx.exceptions.slice(0, 3)));
    if (process.env.RUYI_SHOT_DIR) fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'ux-walkthrough.png'), await fx.screenshot());
  } catch (error) {
    runner.fail(error.stack || String(error));
    if (fx && process.env.RUYI_SHOT_DIR) { try { fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'ux-walkthrough-fail.png'), await fx.screenshot()); } catch { /* 浏览器没了 */ } }
  } finally {
    if (fx) await fx.close();
    if (model) { model.closeAllConnections?.(); model.close(); }
  }
  runner.done({ exit: true });
})();
