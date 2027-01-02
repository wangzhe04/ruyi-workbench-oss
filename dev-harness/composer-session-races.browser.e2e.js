#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home');
// 真页面、隔离家目录：CDP 扣住创建/插话/撤回回包，构造跨会话竞态，不靠请求偶然变慢。
// N 创建迟到、创建逆序、自动创建被取代、创建后的列表请求被取代；
// S 插话成功/「它其实空着」跨会话与 A→B→A、同会话编辑草稿；C 批量/单条撤回的归属。
// E 回车那一刻的字与文件：线程还在建、还在打开时按的；打开到一半刷新页面。
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const runner = createRunner('COMPOSER SESSION RACES BROWSER');
const { ok } = runner;

(async () => {
  let fx;
  const ids = {};
  const creates = [], lists = [], steers = [], streams = [], cancellations = [], prepares = [];
  let holdCreates = false, holdList = false, holdOpen = null;   // holdOpen：扣住打开线程的那一发 GET
  const until = async predicate => {
    for (let i = 0; i < 200; i++) { if (predicate()) return true; await sleep(20); }
    throw new Error('held request not observed');
  };
  try {
    fx = await startBrowserFixture({ config: { newLook: false },
      ok, prefix: 'ruyi-composer-session-races-', width: 1440, height: 900,
      prepare: async f => {
        for (const name of ['A', 'B']) {
          const result = await f.request('POST', '/api/sessions', { title: 'Race ' + name, cwd: f.work });
          ids[name] = result.json.session.id;
        }
      },
    });
    await fx.setLens('classic');
    const select = async name => {
      await fx.waitForEval(`Boolean(document.querySelector('#railList .steward-board-thread[data-session-id="${ids[name]}"] .steward-board-thread-title'))`);   // the list may still be on its way
      await fx.evaluate(`(() => { window.__selectionBefore = window.state.currentSession; const n = document.querySelector('#railList .steward-board-thread[data-session-id="${ids[name]}"] .steward-board-thread-title'); if (!n) throw new Error('missing rail row'); n.click(); return true; })()`);
      if (!await fx.waitForEval(`window.state.currentSession !== window.__selectionBefore && window.state.currentSession?.id === ${JSON.stringify(ids[name])} ? 1 : null`)) throw new Error('selection not completed');
    };
    const draft = text => fx.evaluate(`(() => { const n = document.getElementById('promptInput'); n.value = ${JSON.stringify(text)}; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    const snapshot = () => fx.evaluate(`({ sid: window.state.currentSession?.id, draft: document.getElementById('promptInput').value, rows: [...document.querySelectorAll('[data-steered="true"]')].map(n => n.textContent), queue: document.getElementById('composerHint').textContent, saved: localStorage.getItem('wcw.draft') })`);
    await select('A');
    await fx.evaluate(`(() => { const raw = window.fetch; window.__jsonSettled = []; window.fetch = async (...args) => { const response = await raw(...args); const json = response.json.bind(response); response.json = async () => { try { return await json(); } finally { window.__jsonSettled.push({ url: String(args[0]), method: args[1]?.method || 'GET' }); } }; return response; }; return true; })()`);
    const settledCount = (url, method) => fx.evaluate(`window.__jsonSettled.filter(r => r.url === ${JSON.stringify(url)} && r.method === ${JSON.stringify(method)}).length`);
    const waitSettled = (url, method, before) => fx.waitForEval(`window.__jsonSettled.filter(r => r.url === ${JSON.stringify(url)} && r.method === ${JSON.stringify(method)}).length > ${before} ? 1 : null`);

    fx.cdp.on('Fetch.requestPaused', async event => {
      const url = new URL(event.request.url).pathname;
      const method = event.request.method;
      const id = event.requestId;
      try {
        if (url === '/api/sessions' && method === 'POST' && holdCreates) {
          const raw = await fx.cdp.send('Fetch.getResponseBody', { requestId: id });
          const body = JSON.parse(raw.base64Encoded ? Buffer.from(raw.body, 'base64').toString('utf8') : raw.body);
          creates.push({ id, session: body.session });
        } else if (url === '/api/sessions' && method === 'GET' && holdList) lists.push(id);
        else if (holdOpen && method === 'GET' && /^\/api\/sessions\/[^/]+$/.test(url) && event.request.url.includes('view=transcript')) holdOpen.push(id);
        else if (url === '/api/media/images/prepare') prepares.push(id);
        else if (url === '/api/steer') cancellations.push({ id, body: JSON.parse(event.request.postData), method, url });
        else if (url === '/api/chat/say' && JSON.parse(event.request.postData).whenIdle === 'tell') steers.push({ id, body: JSON.parse(event.request.postData), method, url });
        else {
          if (url === '/api/chat/say') streams.push(JSON.parse(event.request.postData));
          await fx.cdp.send('Fetch.continueRequest', { requestId: id });
        }
      } catch (error) { if (!/Fetch domain is not enabled/.test(error.message)) runner.fail('CDP pause: ' + error.message); }   // the page asked just before the pausing was switched off
    });
    await fx.cdp.send('Fetch.enable', { patterns: [
      { urlPattern: '*/api/sessions', requestStage: 'Response' },
      { urlPattern: '*/api/steer', requestStage: 'Request' },
      { urlPattern: '*/api/chat/say', requestStage: 'Request' }, { urlPattern: '*/api/sessions/*view=transcript*', requestStage: 'Request' },
    ] });
    const releaseCreate = async item => {
      const before = await settledCount('/api/sessions', 'POST');
      await fx.cdp.send('Fetch.continueRequest', { requestId: item.id });
      if (!await waitSettled('/api/sessions', 'POST', before)) throw new Error('creation did not settle');
    };
    const reply = async (request, result, responseCode = 200) => {
      const before = await settledCount(request.url, request.method);
      await fx.cdp.send('Fetch.fulfillRequest', { requestId: request.id, responseCode, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(result)).toString('base64') });
      // A refusal consumes response.text(), so the JSON counter only observes successful replies.
      const settled = responseCode === 409
        ? await fx.waitForEval("import('/js/composer-drafts.js').then(m => !m.draftsOf(document.getElementById('promptInput')).pending(window.state.currentSession.id))")
        : await waitSettled(request.url, request.method, before);
      if (!settled) throw new Error('steer did not settle');
    };
    const sendSteer = async (text, queued = false) => {
      await fx.evaluate(`(() => { const s = window.state; s.sessionRelay = { sessionId: s.currentSession.id, live: true, channel: 'steer' }; s.streaming = ${queued}; return true; })()`);
      await draft(text);
      const before = steers.length;
      await fx.evaluate(`document.getElementById('sendBtn').click(), true`);
      await until(() => steers.length > before);
      return steers[before];
    };
    const queueSteer = async text => {
      await reply(await sendSteer(text, true), { ok: true, channel: 'steer', queued: 1 });
      if (!await fx.waitForEval(`document.getElementById('composerHint').textContent.includes(${JSON.stringify(text)}) ? 1 : null`)) throw new Error('steer queue not rendered');
    };

    holdCreates = true;
    await fx.evaluate(`document.getElementById('newSessionBtn').click(), true`);
    await until(() => creates.length === 1);
    await select('B'); await draft('B draft');
    await releaseCreate(creates[0]);
    let page = await snapshot();
    ok(page.sid === ids.B && page.draft === 'B draft', 'N1 迟到创建不能夺回后来选择的 B');
    ok(await fx.evaluate(`localStorage.getItem('wcw.lastSession')`) === ids.B, 'N1 上次会话仍是用户选的 B');

    await fx.evaluate(`document.getElementById('newSessionBtn').click(), true`);
    await until(() => creates.length === 2);
    await fx.evaluate(`document.getElementById('newSessionBtn').click(), true`);
    await until(() => creates.length === 3);
    await releaseCreate(creates[2]);
    await fx.waitForEval(`window.state.currentSession?.id === ${JSON.stringify(creates[2].session.id)} ? 1 : null`);
    await releaseCreate(creates[1]);
    ok((await snapshot()).sid === creates[2].session.id, 'N2 两次创建逆序回来仍选择最后一次');

    await select('A');
    await fx.evaluate(`window.state.currentSession = null, window.state.sessionRelay = null, true`);
    await draft('automatic original');
    const streamBeforeCreation = streams.length;
    await fx.evaluate(`document.getElementById('sendBtn').click(), true`);
    await until(() => creates.length === 4);
    await select('B'); await draft('B automatic draft');
    await releaseCreate(creates[3]);
    page = await snapshot();
    ok(page.sid === ids.B && page.draft === 'B automatic draft' && streams.length === streamBeforeCreation, 'N3 自动创建被取代后不能把旧话发进 B');

    await select('A');
    await fx.evaluate(`window.state.currentSession = null, window.state.sessionRelay = null, true`);
    await draft('list-wait original');
    await fx.evaluate(`document.getElementById('sendBtn').click(), true`);
    await until(() => creates.length === 5);
    holdList = true; await releaseCreate(creates[4]);
    await until(() => lists.length > 0);
    await select('B'); await draft('B list-wait draft');
    const beforeList = await settledCount('/api/sessions', 'GET');
    const releasedLists = lists.length;
    holdList = false;
    for (const id of lists.splice(0)) await fx.cdp.send('Fetch.continueRequest', { requestId: id });
    if (!await waitSettled('/api/sessions', 'GET', beforeList + releasedLists - 1)) throw new Error('creation list refresh did not settle');
    page = await snapshot();
    // newSession 已把刷新列表移到后台。创建成功后消息立即投给新线程，晚回的列表不能重发或影响 B。
    const createdStreams = streams.slice(streamBeforeCreation);
    ok(page.sid === ids.B && page.draft === 'B list-wait draft' && createdStreams.length === 1 &&
      createdStreams[0].sessionId === creates[4].session.id && createdStreams[0].message === 'list-wait original',
      'N4 后台列表延迟期间仅发送给刚创建的线程一次，B 的草稿保持原样');
    holdCreates = false;

    await select('A');
    let request = await sendSteer('A stale success');
    await select('B'); await draft('B new draft');
    await reply(request, { ok: true, channel: 'steer', queued: 1 });
    page = await snapshot();
    ok(page.sid === ids.B && page.draft === 'B new draft' && !page.rows.some(text => text.includes('A stale success')), 'S1 成功插话回包不清 B 草稿、不在 B 画 A 的话');

    await select('A'); request = await sendSteer('A stale fallback');
    await select('B'); await draft('B unsent draft');
    const beforeFallback = streams.length;
    await reply(request, { ok: true, channel: 'turn', started: false });
    ok((await snapshot()).draft === 'B unsent draft' && streams.length === beforeFallback, 'S2 「它其实空着」迟到不能自动发送 B 的未发送草稿');

    await select('A'); request = await sendSteer('A previous visit');
    await select('B'); await select('A'); await draft('A new visit');
    await reply(request, { ok: true, channel: 'steer', queued: 1 });
    page = await snapshot();
    ok(page.draft === 'A new visit' && !page.rows.some(text => text.includes('A previous visit')), 'S3 A→B→A 仍不接纳旧现场的回包');

    request = await sendSteer('A sent original');
    const beforeRepeat = steers.length;
    await fx.evaluate("document.getElementById('sendBtn').click(),true");
    await sleep(180);
    ok(steers.length === beforeRepeat, 'Same steer cannot be enqueued twice while the first POST is pending');
    await draft('A edited draft');
    await reply(request, { ok: true, channel: 'steer', queued: 1 });
    page = await snapshot();
    ok(page.draft === 'A edited draft' && page.saved === 'A edited draft' && page.rows.some(text => text.includes('A sent original')), 'S4 同会话成功回包保留新草稿、显示发送的原话');
    request = await sendSteer('fallback captured original'); await draft('fallback edited draft');
    await reply(request, { ok: true, channel: 'turn', started: false });
    await until(() => streams.length > beforeFallback);
    ok(streams[streams.length - 1].sessionId === ids.A && streams[streams.length - 1].message === 'fallback captured original', 'S5 同会话「它其实空着」重发捕获的原话');
    await fx.waitForEval(`!window.state.streaming ? 1 : null`);
    ok((await snapshot()).draft === 'fallback edited draft', 'S5 新草稿未被重发消费');

    await select('A');
    for (const text of ['cancel first', 'cancel same']) await queueSteer(text);
    const cancellationBefore = cancellations.length;
    await fx.evaluate(`void window.cancelSteer('', true), true`);
    await until(() => cancellations.length > cancellationBefore);
    await select('B'); await queueSteer('cancel same');
    await reply(cancellations[cancellationBefore], { ok: true });
    await until(() => cancellations.length > cancellationBefore + 1);
    await reply(cancellations[cancellationBefore + 1], { ok: true });
    ok(cancellations.slice(cancellationBefore).every(item => item.body.sessionId === ids.A), 'C1 批量撤回跨会话期间每条 DELETE 都属于 A');
    ok((await snapshot()).queue.includes('cancel same'), 'C1 B 的同文插话仍在队列中');

    await select('A'); await queueSteer('single same');
    const singleBefore = cancellations.length;
    await fx.evaluate(`void window.cancelSteer(encodeURIComponent('single same')), true`);
    await until(() => cancellations.length > singleBefore);
    await select('B'); await queueSteer('single same');
    await reply(cancellations[singleBefore], { ok: true });
    ok((await snapshot()).queue.includes('single same'), 'C2 单条撤回迟到回包不能删 B 的同文项');

    // E：回车那一刻的字和文件。真的键盘、真的上传。
    const type = text => fx.cdp.send('Input.insertText', { text }), enter = async () => { for (const kind of ['keyDown', 'keyUp']) await fx.cdp.send('Input.dispatchKeyEvent', { type: kind, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(kind === 'keyDown' ? { text: '\r' } : {}) }); };
    const focus = () => fx.evaluate(`(() => { const n = document.getElementById('promptInput'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); return true; })()`);
    const files = () => fx.evaluate(`[...document.querySelectorAll('#attachmentTray .attachment-pill')].map(n => n.textContent).join()`);
    const addFile = async name => { await fx.evaluate(`(() => { const dt = new DataTransfer(); dt.items.add(new File(['x'], ${JSON.stringify(name)}, { type: 'text/plain' })); const n = document.getElementById('fileInput'); n.files = dt.files; n.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); if (!await fx.waitForEval(`window.state.attachments.some(f => f.name === ${JSON.stringify(name)}) && !window.state.uploading ? 1 : null`)) throw new Error('not uploaded'); };
    const click = name => fx.evaluate(`document.querySelector('#railList .steward-board-thread[data-session-id="${ids[name]}"] .steward-board-thread-title').click(), true`);
    const notSent = await fx.evaluate(`(async () => (await (await fetch('/locales/zh-CN.json')).json())['ownCopy.notSent'])()`), told = () => fx.evaluate(`document.body.textContent.includes(${JSON.stringify(notSent)})`);
    const open = async name => { const waiting = holdOpen; holdOpen = null; for (const id of waiting) await fx.cdp.send('Fetch.continueRequest', { requestId: id }); if (!await fx.waitForEval(`window.state.currentSession?.id === ${JSON.stringify(ids[name])} && !window.state.openingThread ? 1 : null`)) throw new Error('not opened'); await sleep(250); };
    const newThread = async () => { const n = creates.length; holdCreates = true; await fx.evaluate(`document.getElementById('newSessionBtn').click(), true`); await until(() => creates.length > n); return creates[n]; };
    const arrive = async made => { holdCreates = false; await releaseCreate(made); await fx.waitForEval(`window.state.currentSession?.id === ${JSON.stringify(made.session.id)} ? 1 : null`); await sleep(250); };
    await select('A'); await addFile('clip.txt');
    request = await sendSteer('read the clip');
    await fx.evaluate("document.querySelector('#attachmentTray .attach-x').click(), true");
    await reply(request, { ok:false, error:'refused' }, 409);
    ok(request.body.attachments[0]?.name === 'clip.txt' && await files() === '', 'A refused steer respects removal from the tray');
    request = await sendSteer('read the clip');
    ok(!request.body.attachments?.length, 'Retry leaves out the removed file');
    await reply(request, { ok:true, channel:'answer', said:'' });
    await select('B'); await draft(''); await select('A'); await draft('');
    let made = await newThread(), sentBefore = streams.length;
    await focus(); await type('first'); await enter(); await type(' and a private edit');
    await fx.evaluate("document.getElementById('promptInput').blur(), true");
    ok(!(await snapshot()).saved && await fx.evaluate("sessionStorage.getItem('wcw.newDraft') === 'first and a private edit'"), 'E1 新建完成前，另存刚写的字，原线程仍为空');
    await arrive(made);
    page = await snapshot();
    ok(streams.length === sentBefore && page.sid === made.session.id && page.draft === 'first and a private edit' && await told(), 'E1 新线程还没建好就回车、又接着写：没按过发送的那几个字不发，都留在框里，页面说了一声');
    await draft(''); made = await newThread(); await focus(); await type('second'); await enter(); await enter(); await arrive(made);
    ok(streams.length === sentBefore + 1 && streams.at(-1).sessionId === made.session.id && streams.at(-1).message === 'second' && (await snapshot()).draft === '', 'E2 没有再改：建好就发，两下回车只发一次');

    await select('B'); await addFile('private.txt'); await select('A'); await draft('own '); sentBefore = streams.length;
    holdOpen = []; await click('B'); await until(() => holdOpen.length > 0); const seen = await files();
    await focus(); await type('hello'); await enter(); await open('B');
    page = await snapshot();
    ok(seen === '' && streams.length === sentBefore && page.sid === ids.B && page.draft === 'hello' && (await files()).includes('private.txt'), 'E3 线程还没打开就回车，它的托盘里早有一个文件：人没看见过，不跟着发');
    ok((await fx.evaluate(`JSON.parse(localStorage.getItem('wcw.drafts'))[${JSON.stringify(ids.A)}]`)) === 'own ', 'E3 原来那条的草稿还是它自己的');
    await enter(); await until(() => streams.length > sentBefore);
    ok(streams.length === sentBefore + 1 && streams.at(-1).sessionId === ids.B && streams.at(-1).message === 'hello' && streams.at(-1).attachments.map(f => f.name).join() === 'private.txt' && await files() === '', 'E4 看见了再按一次：字和文件一起发出去，框和托盘都空了');

    // 框里那时还是 A 的草稿：全选了重写，写的就是给 B 的，A 的草稿留着。
    await fx.waitForEval(`!window.state.streaming ? 1 : null`); await select('A'); holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await fx.evaluate(`(() => { const n = document.getElementById('promptInput'); n.focus(); n.select(); return true; })()`); await type('instead');
    const typedAt = await fx.evaluate('Date.now()'); await open('B');
    page = await snapshot(); const kept = () => fx.evaluate(`JSON.parse(localStorage.getItem('wcw.drafts') || '{}')[${JSON.stringify(ids.A)}]`);
    ok(page.draft === 'instead' && await kept() === 'own ', `E6 整段换掉再写：给刚点的那条，原来的草稿不丢（${JSON.stringify([page.draft, await kept()])}）`);
    const begun = await fx.evaluate(`import('/js/composer-drafts.js').then(m => m.draftsOf(document.getElementById('promptInput')).begun('${ids.B}'))`);
    ok(begun > 0 && begun <= typedAt, 'E6 动笔时间在打开完成之前');
    await draft(''); await select('A'); holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await focus(); await fx.evaluate("document.getElementById('promptInput').select(), true"); await type('replacement');
    ok(await fx.evaluate("document.execCommand('undo')") && (await snapshot()).draft === 'own ', 'E9 撤销整段替换后，框里仍是原草稿');
    await focus(); await type('only B'); await enter(); await open('B');
    ok(streams.at(-1).sessionId === ids.B && streams.at(-1).message === 'only B' && await kept() === 'own ', 'E9 撤销后接着写再回车，只发送新写的字');
    await fx.waitForEval(`!window.state.streaming ? 1 : null`);
    await select('A'); await draft('own !'); sentBefore = streams.length;
    holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await draft('own '); await focus(); await fx.evaluate("document.getElementById('promptInput').select(), true"); await type('replacement');
    ok(await fx.evaluate("document.execCommand('undo')") && (await snapshot()).draft === 'own ', 'E11 撤销回到修改过的草稿');
    await focus(); await enter(); await open('B');
    ok(streams.length === sentBefore && (await snapshot()).draft === '' && await kept() === 'own ', 'E11 修改后再整段替换、撤销和回车，原草稿留在原线程');

    await select('A'); await draft('private note'); holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await draft('private'); await focus();
    for (const kind of ['rawKeyDown', 'keyUp']) await fx.cdp.send('Input.dispatchKeyEvent', { type: kind, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, modifiers: 2 });
    ok((await snapshot()).draft === '' && await fx.evaluate("document.execCommand('undo')") && (await snapshot()).draft === 'private', 'E15 按词删除最后一个词再撤销，恢复删除前的草稿');
    await enter(); await open('B');
    ok(streams.length === sentBefore && (await snapshot()).draft === '' && await kept() === 'private', 'E15 撤销后回车不把原线程的字发到新打开的线程');

    await select('A'); made = await newThread();
    await focus(); await fx.evaluate("document.getElementById('promptInput').select(), true"); await type('replacement');
    await select('B'); holdCreates = false; await releaseCreate(made);
    ok(await kept() === 'private\nreplacement' && (await snapshot()).draft === '', 'E16 新建期间替换草稿再改选线程，原文和新写的字都留在原线程');

    await select('A'); await draft('own '); holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await focus(); await type('run'); await enter();
    const removeDraft = sentElsewhere => fx.evaluate(`(() => { document.getElementById('promptInput').blur();
      const key = 'wcw.drafts', all = JSON.parse(localStorage.getItem(key)), sent = all['${ids.B}']; delete all['${ids.B}'];
      if (${sentElsewhere}) window.dispatchEvent(new StorageEvent('storage', { key: 'wcw.draftSent', newValue: JSON.stringify(['${ids.B}', sent]) }));
      const newValue = JSON.stringify(all); localStorage.setItem(key, newValue); window.dispatchEvent(new StorageEvent('storage', { key, newValue })); return sent; })()`);
    const published = await removeDraft(true);
    await open('B');
    ok(published === 'run' && streams.length === sentBefore && (await snapshot()).draft === '' && await kept() === 'own ', 'E12 另一扇窗已发送的草稿不会再出现或再发送');
    await select('A'); holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await focus(); await type('unsent'); await enter(); const missing = await removeDraft(false); await open('B');
    ok(missing === 'unsent' && streams.length === sentBefore && (await snapshot()).draft === 'unsent' && await kept() === 'own ' && await told(), 'E14 存储中少了这份草稿，无法确认已发送，保留原文并提示重新确认');
    await draft(''); await select('A'); holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await fx.evaluate(`(() => { const key = 'wcw.drafts', all = JSON.parse(localStorage.getItem(key) || '{}'); all['${ids.B}'] = 'other window';
      const newValue = JSON.stringify(all); localStorage.setItem(key, newValue); window.dispatchEvent(new StorageEvent('storage', { key, newValue })); return true; })()`);
    await open('B');
    ok((await snapshot()).draft === 'other window' && await kept() === 'own ' && await fx.evaluate(`JSON.parse(localStorage.getItem('wcw.drafts'))['${ids.B}'] === 'other window'`), 'E8 打开期间别的窗口保存的草稿显示出来，也留在盘上');
    // 只贴一个文件、不打字，照样发给刚点的那条。
    await draft(''); await select('A'); sentBefore = streams.length; holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await addFile('only.txt'); await focus(); await enter(); await open('B'); await until(() => streams.length > sentBefore);
    ok(streams.at(-1).sessionId === ids.B && streams.at(-1).message === '' && streams.at(-1).attachments.map(f => f.name).join() === 'only.txt' && await kept() === 'own ', 'E7 只有一个文件的那句，也在它打开以后发出去');

    await fx.waitForEval(`!window.state.streaming ? 1 : null`); await select('A'); holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await addFile('for-B.txt'); await focus(); await type('for B');
    // 刷新前禁用 Fetch 会放行 B，让它成为上次打开的线程。只放行新请求，让刷新取消旧请求。
    holdOpen = null; await fx.reload();
    await fx.waitForEval(`window.state.currentSession && document.getElementById('promptInput').value ? 1 : null`);
    page = await snapshot(); const drafts = await fx.evaluate(`JSON.parse(localStorage.getItem('wcw.drafts'))`);
    ok(page.sid === ids.A && page.draft === 'own ' && drafts[ids.A] === 'own ' && drafts[ids.B] === 'for B', `E5 线程打开到一半刷新页面：两份草稿各在各的线程（${JSON.stringify([page.draft, drafts[ids.A], drafts[ids.B]])}）`);
    holdOpen = []; await click('B'); await until(() => holdOpen.length > 0);
    await focus(); await type('x'.repeat(100000) + 'IMPORTANT TAIL');
    holdOpen = null; await fx.reload(); await fx.cdp.send('Fetch.disable');
    await fx.waitForEval(`window.state.currentSession?.id === '${ids.A}' ? 1 : null`);
    await select('B');
    ok(Boolean(await fx.waitForEval(`document.getElementById('promptInput').value === 'for B\\n' + 'x'.repeat(100000) + 'IMPORTANT TAIL' && !sessionStorage.getItem('wcw.openingDraft') ? 1 : null`)), 'E13 打开途中刷新后，新贴的长草稿在目标线程恢复全文');
    await draft(''); await select('A');
    await fx.evaluate(`(() => { const n = document.getElementById('promptInput'); n.value = 'x'.repeat(99999) + '🌍THE END'; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await fx.reload();
    ok(Boolean(await fx.waitForEval(`window.state.currentSession?.id === '${ids.A}' && document.getElementById('promptInput').value === 'x'.repeat(99999) + '🌍THE END' ? 1 : null`)), 'E10 刷新后输入框里的长草稿保留全文');
    // The very first sentence: there is no thread, Enter makes one.
    await draft(''); for (const row of (await fx.request('GET', '/api/sessions')).json.sessions) await fx.request('DELETE', '/api/sessions/' + row.id);
    await fx.reload(); await fx.waitForEval(`window.state.config && !window.state.currentSession ? 1 : null`);
    await addFile('first.txt'); await focus(); await type('first of all'); await enter();
    const wentOut = Boolean(await fx.waitForEval(`[...document.querySelectorAll('#messages .message.user, #messages .msg.user')].some(n => n.textContent.includes('first of all')) ? 1 : null`));
    page = await snapshot(); const left = await fx.evaluate(`[window.state.attachments.length, JSON.parse(localStorage.getItem('wcw.drafts') || '{}')[window.state.currentSession.id] || '']`);
    ok(wentOut && page.draft === '' && left[0] === 0 && left[1] === '', `E17 一条线程都没有时发出第一句：框和附件都清空（${JSON.stringify([wentOut, page.draft, left])}）`);
    // The thread in front is deleted while words and a file for it still stand there: what is in sight goes with the next Enter.
    const gone = async () => { const id = await fx.evaluate('window.state.currentSession.id'); await fx.request('DELETE', '/api/sessions/' + id);
      await fx.evaluate(`(() => { window.state.currentSession = null; document.dispatchEvent(new CustomEvent('ruyi:thread-gone', { detail: { id: '${id}' } })); return true; })()`); };
    holdCreates = false; holdList = false; holdOpen = null;
    await fx.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/sessions', requestStage: 'Response' }, { urlPattern: '*/api/chat/say', requestStage: 'Request' }] });
    await fx.waitForEval('!window.state.streaming ? 1 : null'); await addFile('left.txt'); await focus(); await type('with the file'); await gone();
    sentBefore = streams.length; await focus(); await enter(); await until(() => streams.length > sentBefore);
    const emptied = Boolean(await fx.waitForEval(`document.getElementById('promptInput').value === '' && !window.state.attachments.length ? 1 : null`));
    ok(streams.at(-1).message === 'with the file' && (streams.at(-1).attachments || []).map(f => f.name).join() === 'left.txt' && emptied, 'E18 线程删掉时还摆着的字和附件，回车一起发出去，框和附件都清空');
    // Enter with no thread, "New" and Enter again while that one is still being made: the words go out once.
    await fx.waitForEval('!window.state.streaming ? 1 : null'); await gone();
    for (const row of (await fx.request('GET', '/api/sessions')).json.sessions) await fx.request('DELETE', '/api/sessions/' + row.id);
    await fx.reload(); await fx.waitForEval(`window.state.config && !window.state.currentSession ? 1 : null`);
    sentBefore = streams.length; creates.length = 0; holdCreates = true;
    await focus(); await type('one two'); await enter(); await until(() => creates.length === 1);
    await fx.evaluate("(document.getElementById('newSessionBtn').click(), true)"); await until(() => creates.length === 2); await focus(); await enter();
    holdCreates = false; for (const item of creates) { await fx.cdp.send('Fetch.continueRequest', { requestId: item.id }); await sleep(200); }
    await until(() => streams.length > sentBefore); await sleep(300);
    ok(streams.slice(sentBefore).map(body => body.message).join('|') === 'one two' && (await snapshot()).draft === '', 'E19 第一条还在建时又按「新建」再回车：那句话只发一次，框清空');
    // A picture that has to be prepared first (privacy mode), for the thread that Enter has just made: the preparation fails, later it works.
    await fx.waitForEval('!window.state.streaming ? 1 : null'); await addFile('shot.png'); await focus(); await type('look at this'); await gone();
    await fx.evaluate(`(() => { window.state.config.privacyModeV1 = 'basic'; return true; })()`);
    await fx.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/sessions', requestStage: 'Response' }, { urlPattern: '*/api/chat/say', requestStage: 'Request' }, { urlPattern: '*/api/media/images/prepare', requestStage: 'Request' }] });
    prepares.length = 0; sentBefore = streams.length; await focus(); await enter(); await until(() => prepares.length === 1); await sleep(300);
    await fx.cdp.send('Fetch.fulfillRequest', { requestId: prepares[0], responseCode: 500, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ ok: false, error: { code: 'privacy.failed', message: 'no' } })).toString('base64') }); await sleep(300);
    page = await snapshot(); const still = await fx.evaluate('window.state.attachments.map(f => f.name).join()');
    ok(page.sid && streams.length === sentBefore && page.draft === 'look at this' && still === 'shot.png', `E20 线程删掉后回车、图没处理成：字和图都还在新线程里（${JSON.stringify([page.draft, still])}）`);
    await fx.evaluate(`(() => { window.state.config.privacyModeV1 = 'off'; return true; })()`); await focus(); await enter(); await until(() => streams.length > sentBefore);
    ok(streams.at(-1).message === 'look at this' && (streams.at(-1).attachments || []).map(f => f.name).join() === 'shot.png' && streams.length === sentBefore + 1, 'E21 再按一次回车：字和图一起发出去，只发一次');
    ok(fx.exceptions.length === 0, '页面无未捕获异常: ' + fx.exceptions.join(' | '));
  } catch (error) { runner.fail(error.stack || error); }
  finally { if (fx) await fx.close({ keepRoot: false }); }
  runner.done({ exit: true });
})();
