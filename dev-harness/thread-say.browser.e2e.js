#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 对一条线程说话,两个视角同一个入口、同一份草稿(155 §3.2 第 4 条)。真浏览器;服务端那一半在 thread-say.e2e.js。
//   D 草稿:工作台里写了一半、带了附件,管家右栏打开同一条线程就接着写;反过来也一样;别的线程各是各的;刷新还在。
//   C 右栏发话:空闲、在跑都能带附件;没有递进去时说清原因,话和附件都还在框里。
//   G 右栏的卡旧了:那道题、那个动作在别处已经了结。说的是页面的语言(中文、英文各一遍),那一句不留在下一道题底下。
//   K 右栏里用键盘答:卡片走了,焦点到下一道题上,没有下一道就到说话的框里(框里有旧草稿时到标题上),不掉回页面开头。
//   W 工作台的快照旧了也不会错:它其实在跑 → 话变成插话,没有回合被顶掉;它在等批准 → 话和附件回到框里;它在等回答 → 题摆在这一页上了才是回答,没摆出来的不算。
// 判定行:`THREAD SAY BROWSER E2E: ALL PASS`。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startTwoViews } = require('./lib/two-views-page');
const runner = createRunner('THREAD SAY BROWSER');
const { ok } = runner;

(async () => {
  let p = null;
  try {
    p = await startTwoViews({ config: { newLook: false }, ok, prefix: 'ruyi-thread-say-', follow: false,
      // 「两格的表」:一道五选一,一格写字。「连着问」:答完一道再问一道。
      provider(c) {
        const asked = [...c.messages].reverse().find(m => m.role === 'user'), answered = c.messages.slice(c.messages.lastIndexOf(asked)).filter(m => m.role === 'tool').length;
        if (JSON.stringify(asked?.content || '').includes('连着问') && answered < 2) {
          c.toolCall('request_user_input', { questions: [{ id: 'q' + answered, header: '第' + (answered + 1) + '道', question: ['先走哪条?', '再走哪条?'][answered], answerMode: 'single', options: ['东', '西'].map(n => ({ id: n, label: '往' + n })), allowOther: true }] }, 'call_row_' + answered);
          return true;
        }
        if (!JSON.stringify(asked?.content || '').includes('两格的表') || c.messages.slice(c.messages.lastIndexOf(asked)).some(m => m.role === 'tool')) return false;
        c.toolCall('request_user_input', { questions: [{ id: 'where', header: '发到哪里', question: '发到哪个环境?', answerMode: 'single', allowOther: false, options: ['一', '二', '三', '四', '五'].map(n => ({ id: 'env' + n, label: '环境' + n })) }, { id: 'day', header: '哪一天', question: '哪一天发布?', answerMode: 'text' }] }, 'call_form');
        return true;
      }, beforeServe: (f, config) => config.providers.push({ ...config.providers[0], id: 'gone', label: 'Gone' }) });
    const { fx, a, b, held, at, ev, until, eventually, read, channel, said, kills, bench, column, type, pick, send, holds, note, toasts, elsewhere, sleep } = p, q = JSON.stringify;
    const zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`);

    /* ── D 草稿 ── */
    ok(Boolean(await bench(a)), 'D0 工作台开着甲');
    await type(at.bench, '写了一半'); await pick(at.bench, '说明.txt');
    let [good, now] = await holds(at.bench, '写了一半', ['说明.txt']);
    ok(good, `D1 前提:工作台里半句话和一个附件(got ${q(now)})`);
    await column(a); [good, now] = await holds(at.column, '写了一半', ['说明.txt']);
    ok(good, `D2 右栏打开同一条:半句话和附件都在(got ${q(now)})`);
    if (process.env.THREAD_SAY_OUT) { await sleep(400); fs.writeFileSync(path.join(process.env.THREAD_SAY_OUT, 'column-draft.png'), await fx.screenshot()); }
    await type(at.column, '写了一半,在右栏补完'); await pick(at.column, '第二份.txt');
    [good, now] = await holds(at.column, '写了一半,在右栏补完', ['说明.txt', '第二份.txt']);
    ok(good, `D3 右栏接着写、再带一个附件(got ${q(now)})`);
    await column(b); [good, now] = await holds(at.column, '');
    ok(good, `D4 换到另一条线程:框是空的(got ${q(now)})`);
    await type(at.column, '写给管家那条的');
    await bench(a); [good, now] = await holds(at.bench, '写了一半,在右栏补完', ['说明.txt', '第二份.txt']);
    ok(good, `D5 回到工作台:右栏补的字和附件都在(got ${q(now)})`);
    await ev(`document.querySelector('#attachmentTray .attach-x').click(), true`);
    await bench(b); [good, now] = await holds(at.bench, '写给管家那条的');
    ok(good, `D6 工作台打开管家那条:右栏里给它写的字在(got ${q(now)})`);
    await column(a); [good, now] = await holds(at.column, '写了一半,在右栏补完', ['第二份.txt']);
    ok(good, `D7 工作台里拿掉的附件,右栏里也没了(got ${q(now)})`);
    await p.reload();
    await column(a);
    ok(Boolean(await until(`document.getElementById('stewardDrawerInput').value === '写了一半,在右栏补完' ? 1 : null`)), `D8 刷新之后,字还在(got ${q(await ev(`document.getElementById('stewardDrawerInput').value`))})`);

    // 右栏框里写的字经草稿转一圈,不许再回填进这个框:光标会跳到末尾,开头的空格会被吃掉。
    const key = text => fx.cdp.send('Input.insertText', { text }), box = () => ev(`(() => { const n = document.getElementById('stewardDrawerInput'); return [n.value, n.selectionStart]; })()`);
    for (const thread of [a, b]) {
      await bench(a); await column(thread); const had = (await box())[0]; await type(at.column, '');
      await until(`(n => (n.focus(), document.activeElement === n ? 1 : null))(document.getElementById('stewardDrawerInput'))`); /* 首屏还没摆好时这一栏不收焦点 */ await key(' '); await key('x'); const first = await box();
      await type(at.column, 'abcdef'); await ev(`document.getElementById('stewardDrawerInput').setSelectionRange(3, 3), true`); await key('1'); await key('2'); const middle = await box();
      ok(q([first, middle]) === q([[' x', 2], ['abc12def', 5]]), `D9 ${thread.title}:在中间补字,光标留在原处;开头的空格还在(got ${q([first, middle])})`);
      await type(at.column, had);
    }
    await column(a);

    /* ── C 右栏发话 ── */
    await pick(at.column, '说明.txt'); await holds(at.column, '写了一半,在右栏补完', ['说明.txt']);
    await send(at.column);
    [good, now] = await holds(at.column, '');
    const first = await eventually(async () => (await said(a.id, '在右栏补完'))[0]);
    ok(good && await note() === zh['stewardShell.drawer.sent'] && first?.attachments?.[0]?.name === '说明.txt' && first.meta?.origin === undefined, `C1 空闲:话和附件都到了,框清空了(got ${q([now, await note(), first?.attachments?.map(x => x.name), first?.meta])})`);
    await channel(a.id, 'turn'); await bench(a); [good, now] = await holds(at.bench, '');
    ok(good, `C2 右栏发出去的,工作台里也不再是草稿(got ${q(now)})`);
    await column(a); const quiet = kills();
    await type(at.column, '慢-c'); await send(at.column); await eventually(() => held.has('慢-c'));
    await type(at.column, '中途补一句'); await pick(at.column, '第二份.txt'); await holds(at.column, '中途补一句', ['第二份.txt']);
    await send(at.column); [good, now] = await holds(at.column, '');
    ok(good && await note() === zh['stewardShell.drawer.steered'], `C3 在跑:插话也能带附件(got ${q([now, await note()])})`);
    const receipt = await ev(`JSON.parse(localStorage.getItem('wcw.flight') || '{}')['${a.id}']?.find(row => row.queueId && row.files[0]?.name === '第二份.txt')`);
    held.get('慢-c')(); await channel(a.id, 'turn');
    const steered = (await said(a.id, '中途补一句'))[0];
    ok(receipt?.queueId && receipt.queueId === steered?.queueId && receipt.files[0].id === steered.attachments?.[0]?.id && receipt.text === '', 'C3a 右栏按插话编号保留待确认的附件，不重复保留已收下的文字');
    ok(steered?.steered === true && steered.attachments?.[0]?.name === '第二份.txt' && kills() === quiet, `C3b 它进了那一回合,没有回合被顶掉(got ${q([steered?.steered, steered?.attachments?.map(x => x.name), kills() - quiet])})`);
    const listed = JSON.parse(fs.readFileSync(path.join(fx.home, 'config.json'), 'utf8')).providers;
    await fx.request('PATCH', '/api/sessions/' + a.id, { engineRoute: { engine: 'openai', providerId: 'gone', model: 'fake-model' } });
    await fx.request('POST', '/api/config', { providers: listed.filter(p => p.id !== 'gone') });
    await type(at.column, '这句递不进去'); await pick(at.column, '说明.txt'); await holds(at.column, '这句递不进去', ['说明.txt']);
    await send(at.column);
    await eventually(async () => (await note()).startsWith(zh['error.code.threadNotStarted']), 100);
    [good, now] = await holds(at.column, '这句递不进去', ['说明.txt']);
    ok(good && (await note()).startsWith(zh['error.code.threadNotStarted']) && !(await said(a.id, '这句递不进去')).length, `C4 没有递进去:说清楚,话和附件都还在(got ${q([now, await note()])})`);
    await fx.request('POST', '/api/config', { providers: listed });
    await fx.request('PATCH', '/api/sessions/' + a.id, { engineRoute: { engine: 'openai', providerId: 'fake', model: 'fake-model' } });
    await ev(`document.querySelector('#stewardDrawerAttachTray .attach-x').click(), true`); await type(at.column, '');

    /* ── W 工作台,手上的快照是旧的 ── */
    // 从别处起一个回合;页面随后按「它空着」画。
    const stale = async (text, files = []) => { await type(at.bench, text); if (files.length) { await pick(at.bench, ...files); await holds(at.bench, text, files); } await p.stale(); };
    await bench(a); await sleep(300);

    await elsewhere(a, '慢-w'); await eventually(() => held.has('慢-w')); await channel(a.id, 'steer');
    // 按钮的样子也按快照画:它以为空着时才是「发送」。
    await ev(`(window.state.sessionRelay = null, document.getElementById('promptInput').dispatchEvent(new Event('input', { bubbles: true })), true)`);
    await stale('工作台里补的一句');
    [good, now] = await holds(at.bench, '');
    ok(good && Boolean(await until(`[...document.querySelectorAll('#messages [data-steered="true"], #messages .narrative-steer')].some(n => n.textContent.includes('工作台里补的一句')) ? 1 : null`)), `W1 它其实在跑:这句话画成插话,框清空了(got ${q(now)})`);
    ok(await until(`window.state.streaming ? null : 1`) && !await ev(`[...document.querySelectorAll('#messages .message.user:not([data-steered])')].some(n => n.textContent.includes('工作台里补的一句'))`), 'W1b 为它先画的那个回合撤掉了');
    held.get('慢-w')(); await channel(a.id, 'turn');
    ok((await said(a.id, '工作台里补的一句'))[0]?.steered === true && kills() === quiet, `W1c 线程里它是那一回合的插话,没有回合被顶掉(多了 ${kills() - quiet} 次)`);

    await bench(b); await bench(a); await sleep(300);
    await elsewhere(a, '做一件要批准的事'); await channel(a.id, 'permission');
    await p.closeDialogs();
    await stale('可以,做吧', ['说明.txt']);
    await eventually(async () => (await toasts()).some(text => text.includes(zh['error.code.threadWaitsPermission'])), 100);
    [good, now] = await holds(at.bench, '可以,做吧', ['说明.txt']);
    const pending = (await fx.request('GET', '/api/interventions?sessionId=' + a.id)).json?.pending || [];
    ok(good && (await toasts()).some(text => text.includes(zh['error.code.threadWaitsPermission'])) && pending.length === 1, `W2 它在等批准:话和附件回到框里,申请原样等着(got ${q([now, await toasts(), pending.length])})`);
    await p.deny(a);
    await ev(`document.querySelector('#attachmentTray .attach-x').click(), true`); await type(at.bench, '');

    // 题刚冒出来(或这一页还没收到):手里那句「好,继续」不是它的回答。
    await ev(`(window.__quiet = window.fetch, window.fetch = (u, o) => String(u).includes('/api/interventions') ? new Promise(() => {}) : window.__quiet(u, o), true)`);
    await elsewhere(a, '问我一件事'); await channel(a.id, 'answer'); await stale('好,继续');
    await eventually(async () => (await toasts()).some(text => text.includes(zh['error.code.threadWaitsAnswer'])), 100);
    [good, now] = await holds(at.bench, '好,继续');
    ok(good && (await toasts()).some(text => text.includes(zh['error.code.threadWaitsAnswer'])) && (await read(a.id)).relay?.channel === 'answer', `W3 那道题这一页还没摆出来:话不当回答,回到框里,题还等着(got ${q([now, await toasts()])})`);
    await type(at.bench, ''); await ev('(window.fetch = window.__quiet, true)'); await p.reload(); await bench(a); ok(await p.questionShown(), 'W4 题摆出来了'); await p.closeDialogs();
    const asked = (await read(a.id)).session.messages.filter(m => m.role === 'user').length;
    await stale('走 A'); await channel(a.id, 'turn');
    [good, now] = await holds(at.bench, '');
    const after = (await read(a.id)).session.messages;
    ok(good && after.filter(m => m.role === 'user').length === asked && JSON.stringify(after.at(-1)).includes('走 A'), `W4b 它在等回答:工作台里打的字就是回答(got ${q([now, JSON.stringify(after.at(-1)).slice(0, 200)])})`);
    // 话是在题出来之前动笔的:它不是写给这道题的。拦一次,说清楚;看过之后再按,就算。
    await bench(b); await bench(a); await type(at.bench, '好,'); await elsewhere(a, '问我一件事'); await channel(a.id, 'answer'); await p.questionShown(); await p.closeDialogs();
    await ev(`(document.querySelectorAll('#toastTray .toast').forEach(n => n.remove()), true)`); await stale('好,继续');
    const refused = await eventually(async () => (await toasts()).some(text => text.includes(zh['error.code.threadWaitsAnswer'])), 100); [good, now] = await holds(at.bench, '好,继续');
    ok(Boolean(refused) && good && (await read(a.id)).relay?.channel === 'answer', `W5 题出来之前就动笔的话:不当回答,留在框里(got ${q([now, await toasts()])})`);
    await stale('好,继续'); ok(Boolean(await channel(a.id, 'turn')) && JSON.stringify((await read(a.id)).session.messages.at(-1)).includes('好,继续'), 'W5b 看过之后再按一次:就是回答');

    /* ── F 右栏的卡答不完的题:一枚按钮,去答题窗口 ── */
    await elsewhere(a, '两格的表'); await channel(a.id, 'answer'); await column(a);
    const card = () => ev(`({ text: document.getElementById('stewardDrawerAskText').textContent, buttons: [...document.querySelectorAll('#stewardDrawerAskOptions button')].map(b => b.dataset.replyKind + ':' + b.textContent), box: !document.getElementById('stewardDrawerAskAnswer').hidden })`);
    const shown = await eventually(async () => { const c = await card(); return c.buttons.length ? c : null; });
    ok(q([shown?.buttons, shown?.box]) === q([['window:' + zh['stewardShell.drawer.reply.inWindow']], false]) && shown.text.includes('哪个环境') && shown.text.includes('哪一天'), `F1 两问的卡:两道题都在,一枚「在窗口里回答」,没有一句话的框(got ${q(shown)})`);
    await p.closeDialogs(); await ev(`document.querySelector('#stewardDrawerAskOptions button').click(), true`);
    ok(await until(`document.querySelectorAll('.ask-modal .ask-option-card').length >= 5 ? 1 : null`), 'F2 答题窗口开了,五个选项都在');
    await ev(`(document.querySelectorAll('.ask-modal input[type=radio]')[3].click(), (n => { n.value = '明天'; n.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('.ask-modal textarea.ask-text-input:not(.ask-other-input)')), true)`);
    // 问的那一头说这个值不行(Kimi 的表;那一半在 unit/thread-one-entry):窗口留着,字还在,说清哪一格、要什么。
    await ev(`(window.__ask = window.fetch, window.fetch = (u, o) => String(u).includes('/api/chat/answer') ? (window.fetch = window.__ask, Promise.resolve(new Response(JSON.stringify({ ok: false, error: { code: 'question.value_invalid', params: { field: '哪一天', need: 'date' }, message: 'day must be a date' } }), { status: 409, headers: { 'content-type': 'application/json' } }))) : window.__ask(u, o), true)`);
    const submit = `document.querySelector('.ask-modal .ask-submit')`;
    await ev(`(document.querySelectorAll('#toastTray .toast').forEach(n => n.remove()), ${submit}.click(), true)`);
    const told = await eventually(async () => (await toasts()).find(text => text.includes('哪一天') && text.includes(zh['error.need.date'])), 100);
    ok(Boolean(told) && await ev(`document.querySelector('.ask-modal textarea.ask-text-input:not(.ask-other-input)').value === '明天'`) && (await read(a.id)).relay?.channel === 'answer', `F3 值不行:说清哪一格、要什么,窗口与字都在,题还等着(got ${q([told, await toasts()])})`);
    await ev(`${submit}.click(), true`); await channel(a.id, 'turn');
    const got = q((await read(a.id)).session.messages.at(-1)); ok(got.includes('环境四') && got.includes('明天'), `F4 在窗口里答的两格都到了(got ${got.slice(0, 300)})`);
    /* ── G 右栏的卡旧了:在别处已经了结 ── */
    const askNote = () => ev(`({ note: document.getElementById('stewardDrawerNote').textContent.trim(), card: document.getElementById('stewardDrawerAsk').hidden ? '' : document.getElementById('stewardDrawerAskText').textContent.trim() })`);
    const hold = () => ev(`(window.__sent = window.fetch, window.fetch = (u, o) => String(u).includes('/api/interventions') ? new Promise(() => {}) : window.__sent(u, o), true)`), free = () => ev('(window.fetch = window.__sent, true)');
    const pressOption = async kind => { await until(`document.querySelector('#stewardDrawerAskOptions [data-reply-kind="${kind}"]') ? 1 : null`); await sleep(700); await p.closeDialogs(); await until(`(() => { const one = [...document.querySelectorAll('#stewardDrawerAskOptions [data-reply-kind="${kind}"]')].at(-1); one?.focus(); return one ? 1 : null; })()`); await fx.enter(); };
    for (const lang of ['zh-CN', 'en-US']) {
      const words = await ev(`fetch('/locales/${lang}.json').then(r => r.json())`), raw = /no longer pending|unknown or expired/;
      const right = said => (lang === 'zh-CN' ? /[\u4e00-\u9fff]/.test(said) : said && !/[\u4e00-\u9fff]/.test(said)) && !raw.test(said);
      await ev(`import('/js/i18n.js').then(m => m.setLocale('${lang}')).then(() => true)`);
      await elsewhere(a, '问我一件事'); await channel(a.id, 'answer'); await bench(a); await column(a); await until(`document.querySelector('#stewardDrawerAskOptions [data-reply-kind="question"]') ? 1 : null`);
      await hold(); await p.answer(a); await channel(a.id, 'turn'); await pressOption('question');
      let told = await eventually(async () => { const at = await askNote(); return at.note ? at : null; }, 100);
      ok(told && told.card && right(told.note) && told.note.includes(words['stewardShell.chat.errHandled']), `G1 ${lang} 题在别处答过了:用页面的语言说(got ${q(told)})`);
      await free(); await elsewhere(a, '要批准'); await channel(a.id, 'permission');
      const next = await eventually(async () => { const at = await askNote(); return at.card.includes('asked.txt') ? at : null; });
      ok(next && next.note === '', `G2 ${lang} 下一件事来了,上一道题的那一句不留在它底下(got ${q(next)})`);
      await until(`document.querySelector('#stewardDrawerAskOptions [data-reply-kind="permission"]') ? 1 : null`);
      await hold(); await p.deny(a); await pressOption('permission');
      told = await eventually(async () => { const at = await askNote(); return at.note ? at : null; }, 100);
      ok(told && right(told.note) && told.note.includes(words['permission.request.gone']), `G3 ${lang} 动作在别处已经决定:用页面的语言说(got ${q(told)})`);
      await free(); await eventually(async () => !(await askNote()).card);
    }
    await ev(`import('/js/i18n.js').then(m => m.setLocale('zh-CN')).then(() => true)`);

    /* ── K 用键盘答完,焦点有着落 ── */
    const spot = () => ev(`({ id: document.activeElement.id, text: document.activeElement.id === 'stewardDrawerAsk' ? document.getElementById('stewardDrawerAskText').textContent : '', button: document.activeElement.dataset.replyKind || '', shell: document.getElementById('stewardShell').scrollLeft })`);
    const lands = (id, n = 200) => eventually(async () => { const now = await spot(); return now.id === id ? now : null; }, n);
    const optionReady = text => until(`!document.getElementById('stewardDrawerAsk').hidden && document.getElementById('stewardDrawerAskText').textContent.includes('${text}') && document.querySelector('#stewardDrawerAskOptions [data-reply-kind="question"]') ? 1 : null`);
    // 题刚换上来的 0.6 秒里按了不算(prompt-press.js:双击的第二下不答下一道题),所以每一下 Enter 之前都像人一样先看一眼。
    const look = () => sleep(700);
    await type(at.column, ''); await elsewhere(a, '连着问'); await channel(a.id, 'answer'); await column(a); await optionReady('先走哪条'); await p.closeDialogs(); await look();
    await ev(`(document.querySelector('#stewardDrawerAskOptions [data-reply-kind="question"]').focus(), true)`); await fx.enter(); await optionReady('再走哪条');
    let place = await lands('stewardDrawerAsk'); ok(place?.text.includes('再走哪条') && place.shell === 0, `K1 答完一道,焦点在下一道题的卡上(got ${q(place || await spot())})`);
    await p.closeDialogs(); await ev(`(document.getElementById('stewardDrawerAsk').focus(), true)`); await fx.key('Tab', { keyCode: 9 }); place = await spot(); ok(place.button === 'question', `K1b 按一下 Tab 就是它的第一枚按钮(got ${q(place)})`);
    await look(); await fx.enter(); await channel(a.id, 'turn'); place = await lands('stewardDrawerInput'); ok(place?.shell === 0, `K2 答完最后一道,焦点在这一栏说话的框里(got ${q(place || await spot())})`);
    await elsewhere(a, '要批准'); await channel(a.id, 'permission'); await until(`document.querySelectorAll('#stewardDrawerAskOptions [data-reply-kind="permission"]').length ? 1 : null`); await type(at.column, '旧草稿'); await pressOption('permission'); await channel(a.id, 'turn');
    place = await lands('stewardDrawerTitle'); ok(Boolean(place), `K3 拒绝之后,框里还有一份旧草稿:焦点在标题上(got ${q(place || await spot())})`); await type(at.column, '');
    ok(fx.exceptions.length === 0, `T9 页面没有报错(got ${JSON.stringify(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { if (p) await p.close(); }
  runner.done({ exit: true });
})();
