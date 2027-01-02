#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 别处起的回合,工作台里也逐字看(public/js/thread-follow.js;服务端那一半 unit/thread-follow.test.js)。真浏览器。
//   L1 从别处起的回合:它说到哪儿,页面上就到哪儿,回合还没完;这一页里它就是一个在跑的回合(停止、插话)。
//   L2 同一个回合,一次在这一页起、一次在别处起:中途画的一样,完了以后画的一样,刷新以后还一样。
//   L3 中途刷新、换到别的线程再回来、去管家视角再回来:接着逐字,只有一张卡。
//   L4 停止:停的就是它。L5 中途提问:答得了,接着看。
//   L6 等位的那句话:刷新以后也看得见,只有一行。L7 逐字看不成时,照旧按快照画。
//   L10 长线程,正往上看:别处起了回合也不被拉到底;窗口收起再回来也不动;照样能加载更早的。
//   L11 插进去、它还没读到的话:窗口收起再回来、刷新,都还在(线程里一处,队列里一处),撤得回来。
//   L12 回合已经答完,后台代理还在干活:回答留着,没有「它还没说出正文」。
//   L8 管家右栏:「它正在说」与「过程」最后一行逐字跟着,写着的话和光标不动,往上看的人不被拉走。
// 判定行:`THREAD FOLLOW BROWSER E2E: ALL PASS`。
const { createRunner } = require('./lib/harness');
const { startTwoViews } = require('./lib/two-views-page');
const runner = createRunner('THREAD FOLLOW BROWSER');
const { ok } = runner;

(async () => {
  let p = null;
  const gates = new Map(), gate = name => { if (!gates.has(name)) { let go; const open = new Promise(done => { go = done; }); gates.set(name, { open, go, reached: false }); } return gates.get(name); };
  const stopAt = async name => { const g = gate(name); g.reached = true; await g.open; };
  try {
    p = await startTwoViews({ ok, prefix: 'ruyi-thread-follow-', config: { newLook: false, permissionMode: 'auto' },
      // 「逐字-n」:说一句,读一个文件,再说三段;每一段停一下,由测试放行。
      async provider(c) {
        if (JSON.stringify(c.messages).includes('代理的活-12') && !JSON.stringify(c.messages).includes('派个代理')) { await stopAt('代理-12'); c.text('代理做完了。'); c.stop(); return true; }
        const asked = [...c.messages].reverse().find(m => m.role === 'user'), word = /逐字-\w+/.exec(JSON.stringify(asked?.content || ''))?.[0];
        if (/派个代理/.test(JSON.stringify(asked?.content || ''))) { if (c.messages.at(-1).role !== 'tool') c.toolCall('orchestrate_agents', { task: '代理的活-12', agentKey: 'twelve', toolTier: 'read', background: true }); else { c.text('主线说完了,代理在后台。'); c.stop(); } return true; }
        if (!word) return false;
        const done = c.messages.slice(c.messages.lastIndexOf(asked)).filter(m => m.role === 'tool').length;
        if (!done) { c.text('我先看一下文件。'); if (word.includes('ask')) c.toolCall('request_user_input', { questions: [{ id: 'plan', header: '走哪条', question: '走 A 还是走 B?', answerMode: 'single', options: [{ id: 'a', label: '走 A' }, { id: 'b', label: '走 B' }] }] }, 'call_q'); else c.toolCall('file_list', { path: '.' }, 'call_l'); return true; }
        const n = word.slice(3); c.text(`甲段${n}。`); await stopAt(word + ':1'); c.text(`乙段${n}。`); await stopAt(word + ':2'); c.text(`丙段${n}。`); c.stop(); return true;
      } });
    const { fx, a, b, at, ev, until, eventually, read, channel, said, bench, type, send, holds, elsewhere, sleep, held } = p, q = JSON.stringify;
    const zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`);
    // 最后一张回答卡此刻画了什么:字、工具卡、过程行。时刻与用时不比。
    const card = () => ev(`(() => { const rows = [...document.querySelectorAll('#messages .message.assistant')], row = rows.at(-1); if (!row) return null; return {
      cards: rows.length, users: document.querySelectorAll('#messages .message.user').length, snapshot: row.dataset.live === '1', text: row.textContent.replace(/\\d{1,2}:\\d{2}(:\\d{2})?/g, '#').replace(/\\d+(\\.\\d+)?\\s*(s|ms|秒)/g, '#').replace(/\\s+/g, ' ').replace(/, "direct": \\[[^\\]]*\\]/g, '').replace(/folder-\\d/g, 'folder').replace(/约↑\\S+ ↓\\S+/g, '#').trim(),
      shape: [...row.querySelectorAll('.bubble, .tool-card, .narrative-tool, .md, .live-plain, details')].map(n => n.tagName + '.' + [...n.classList].filter(c => !/^(is-|enter|flash)/.test(c)).sort().join('.')) }; })()`);
    const sees = (text, n = 100) => eventually(async () => { const now = await card(); return now?.text.includes(text) ? now : null; }, n);
    const streaming = () => ev('window.state.streaming === true');
    const finish = async word => { gate(word + ':1').go(); gate(word + ':2').go(); };

    /* ── L1 ── */
    await bench(b); await elsewhere(b, '看看这个 逐字-1');
    let now = await sees('甲段1。');
    ok(now && gate('逐字-1:1').reached && !now.text.includes('乙段') && !now.snapshot && await streaming(), `L1a 别处起的回合,说到哪儿就画到哪儿(got ${q(now)})`);
    ok(Boolean(await until(`[...document.querySelectorAll('#messages .message.user')].some(n => n.textContent.includes('逐字-1')) ? 1 : null`, 60)), 'L1b 那句话本身也在');
    gate('逐字-1:1').go(); now = await sees('乙段1。', 60); ok(Boolean(now) && !now.text.includes('丙段') && (await read(b.id)).resumable?.live === true, 'L1c 接着说的,回合还没完就到了');
    ok(await ev(`document.getElementById('sendBtn').textContent`).then(text => text.includes(zh['common.stop'])), 'L1d 按钮是「停止」');
    await type(at.bench, '顺便说一句'); ok((await ev(`document.getElementById('sendBtn').textContent`)).includes(zh['chat.steer']), 'L1e 打了字就是「插话」'); 
    await type(at.bench, '插一句给它'); await send(at.bench); ok(Boolean(await eventually(async () => (await said(b.id, '插一句给它')).length === 1 || (await holds(at.bench, ''))[0], 60)), 'L1g 插话递进了这个回合'); await type(at.bench, '');
    gate('逐字-1:2').go(); await channel(b.id, 'turn'); await until(`window.state.streaming ? null : 1`);
    now = await sees('丙段1。'); ok(now && !now.snapshot && now.text.includes('甲段1。乙段1。') && now.text.includes('丙段1。'), `L1f 完了:整段都在(got ${q(now)})`);
    ok((await said(b.id, '插一句给它')).length === 1 && await ev(`document.getElementById('messages').textContent.split('插一句给它').length`) === 2, 'L1h 那句插话在线程里,屏上只有一处');

    /* ── L2 同一个回合,两种起法 ── */
    const both = {};
    for (const [who, thread, start] of [['own', a, async word => { await type(at.bench, '看看这个 ' + word); await send(at.bench); }], ['followed', b, word => elsewhere(b, '看看这个 ' + word)]]) {
      const word = '逐字-' + who; await bench(thread); await start(word); await sees('甲段' + who + '。'); await sleep(600);
      const middle = await card(); await finish(word); await channel(thread.id, 'turn'); await until(`window.state.streaming ? null : 1`); await sees('丙段' + who + '。'); await sleep(500);
      const after = await card(); await p.reload(); await bench(thread); await sees('丙段' + who + '。'); both[who] = { middle, after, reloaded: await card() };
    }
    const alike = (x, y) => x && y && x.text.replaceAll('own', '*').replaceAll('followed', '*') === y.text.replaceAll('own', '*').replaceAll('followed', '*') && q(x.shape) === q(y.shape);
    ok(alike(both.own.middle, both.followed.middle), `L2a 中途画的一样(got ${q([both.own.middle, both.followed.middle])})`);
    ok(alike(both.own.reloaded, both.followed.reloaded), `L2b 刷新以后一样(got ${q([both.own.reloaded, both.followed.reloaded])})`);
    ok(alike(both.followed.after, both.followed.reloaded), `L2c 看着它跑完,和刷新以后看到的是同一张(got ${q([both.followed.after, both.followed.reloaded])})`);

    /* ── L3 中途走开再回来 ── */
    await bench(b); await elsewhere(b, '看看这个 逐字-3'); await sees('甲段3。');
    await p.reload(); await bench(b); now = await sees('甲段3。');
    ok(now && !now.snapshot && await streaming() && now.text.split('我先看一下文件').length === 2, `L3a 中途刷新:从头到此刻都在,一张卡(got ${q(now)})`);
    await bench(a); ok(!await streaming(), 'L3b 换到别的线程:这一页不在跑'); gate('逐字-3:1').go(); await sleep(300); await bench(b); now = await sees('乙段3。');
    ok(now && !now.snapshot && now.text.split('甲段3。').length === 2, `L3c 换回来接着看,没有画两遍(got ${q(now)})`);
    await fx.setLens('steward'); ok(Boolean(await until(`window.state.streaming ? null : 1`)), 'L3d 去管家视角:工作台不再占着一条连接'); await fx.setLens('classic'); now = await sees('乙段3。');
    ok(now && Boolean(await eventually(streaming, 60)), `L3e 回到工作台接着看(got ${q(now)})`);
    gate('逐字-3:2').go(); await channel(b.id, 'turn'); await until(`window.state.streaming ? null : 1`); now = await sees('丙段3。'); ok(now && now.text.split('甲段3。').length === 2, `L3f 完了只有一份(got ${q(now)})`);

    /* ── L4 停止 ── */
    await elsewhere(b, '看看这个 逐字-4'); await sees('甲段4。'); await eventually(streaming, 60); await send(at.bench);
    ok(Boolean(await channel(b.id, 'turn')) && (await read(b.id)).session.messages.at(-1).source === 'aborted', `L4 按停止,停的就是它(got ${q((await read(b.id)).session.messages.at(-1)).slice(0, 200)})`);
    ok(Boolean(await until(`window.state.streaming ? null : 1`)) && Boolean(await sees('停在了这里')), `L4b 停下以后写着已停止(got ${q(await card())})`); await finish('逐字-4');

    /* ── L5 中途提问 ── */
    await elsewhere(b, '看看这个 逐字-ask5'); await channel(b.id, 'answer'); ok(await p.questionShown(), 'L5a 它问的那道题摆出来了'); await p.closeDialogs(); await p.answer(b, '走 A'); now = await sees('甲段ask5。');
    ok(now && await streaming(), `L5b 答了以后接着逐字看(got ${q(now)})`); await finish('逐字-ask5'); await channel(b.id, 'turn'); await until(`window.state.streaming ? null : 1`);

    /* ── L6 等位的那句 ── */
    await fx.request('POST', '/api/config', { stewardMaxParallelThreads: 1 }); await elsewhere(b, '慢-6'); await eventually(() => held.has('慢-6')); await bench(a); await type(at.bench, '等位的那句'); await send(at.bench);
    await eventually(async () => (await read(a.id)).accepted?.length); await p.reload(); await bench(a); const mine = () => ev(`[...document.querySelectorAll('#messages .message.user')].filter(n => n.textContent.includes('等位的那句')).length`);
    ok(Boolean(await eventually(async () => await mine() === 1, 100)) && (await holds(at.bench, ''))[0], `L6a 刷新以后,等位的那句就在线程里,一行(got ${q([await mine(), await card(), await streaming(), (await read(a.id)).accepted])})`);
    held.get('慢-6')(); await channel(a.id, 'turn'); await until(`window.state.streaming ? null : 1`); await sleep(500); ok(await mine() === 1 && (await said(a.id, '等位的那句')).length === 1, `L6b 轮到它以后还是一行(got ${await mine()})`);
    await fx.request('POST', '/api/config', { stewardMaxParallelThreads: 3 });

    /* ── L8 管家右栏:它正在说 ── */
    await p.column(b); await elsewhere(b, '看看这个 逐字-8'); const quote = () => ev(`({ head: document.getElementById('stewardDrawerLastSayHead').textContent, text: document.getElementById('stewardDrawerLastSayText').textContent, row: document.querySelector('.thread-live .live-plain')?.textContent || '' })`);
    const hears = text => eventually(async () => { const at = await quote(); return at.text.includes(text) ? at : null; }, 100);
    ok(Boolean(await hears('甲段8。')) && (await quote()).head === zh['stewardShell.drawer.liveSay'], `L8a 右栏:说到哪儿就是哪儿(got ${q(await quote())})`);
    await ev(`document.getElementById('stewardPageTabProcess').click(), true`); await p.type(at.column, '写到一半的话'); await ev(`(n => { n.focus(); n.setSelectionRange(3, 3); return true; })(document.getElementById('stewardDrawerInput'))`);
    gate('逐字-8:1').go(); const next = await hears('乙段8。');
    ok(next && next.row.includes('甲段8。乙段8。') && (await read(b.id)).resumable?.live === true, `L8b 「过程」那一页的最后一行也跟着说(got ${q(next || await quote())})`);
    ok(await ev(`document.activeElement?.id === 'stewardDrawerInput' && document.activeElement.selectionStart === 3 && document.activeElement.value === '写到一半的话'`), 'L8c 正在写的话和光标没有动');
    await ev(`(n => { n.scrollTop = 0; return true; })(document.getElementById('stewardDrawerPages').parentElement)`); gate('逐字-8:2').go(); await hears('丙段8。'); await channel(b.id, 'turn');
    ok(Boolean(await until(`document.querySelector('.thread-live') ? null : 1`, 200)) && Boolean(await until(`document.getElementById('stewardProcessList').textContent.includes('丙段8。') ? 1 : null`, 200)) && await ev(`document.getElementById('stewardDrawerPages').parentElement.scrollTop`) < 60, `L8d 完了:写好的那条接在原处,往上看着的人没有被拉走(got ${await ev(`document.getElementById('stewardDrawerPages').parentElement.scrollTop`)})`);
    await p.type(at.column, '');

    /* ── L10 长线程,正往上看 ── */
    const long = { title: '很长的一条', cwd: a.cwd }; long.id = (await fx.request('POST', '/api/sessions', { title: long.title, cwd: a.cwd, engineRoute: (await read(a.id)).session.engineRoute, messages: Array.from({ length: 320 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `第 ${i} 条。` + '一段普通的话,占一点地方。'.repeat(6) })) })).json?.session?.id;
    ok(Boolean(long.id), 'T1 一条 320 句的线程'); await bench(long); await sees('第 319 条'); await sleep(400);
    const place = () => ev(`(n => ({ top: Math.round(n.scrollTop), end: Math.round(n.scrollHeight - n.clientHeight - n.scrollTop), first: ([...n.querySelectorAll('[data-message-key]')].find(r => r.getBoundingClientRect().bottom >= n.getBoundingClientRect().top) || n).textContent.match(/第 \\d+ 条/)?.[0], rows: n.querySelectorAll('[data-message-key]').length }))(document.getElementById('messages'))`);
    // 往上翻到第 230 条。行高是陆续量出来的,所以翻到它真的停在那里为止。
    await eventually(async () => { await ev(`(n => { n.dispatchEvent(new WheelEvent('wheel', { deltaY: -400, bubbles: true })); const row = [...n.querySelectorAll('[data-message-key]')].find(r => r.textContent.includes('第 230 条')); n.scrollTop += row.getBoundingClientRect().top - n.getBoundingClientRect().top; return true; })(document.getElementById('messages'))`); await sleep(250); return (await place()).first === '第 230 条'; }, 20);
    const before = await place();
    await elsewhere(long, '看看这个 逐字-10'); await eventually(streaming); await sees('甲段10。'); await sleep(500); let there = await place();
    ok(before.end > 1000 && there.first === before.first && there.end > 1000, `L10a 别处起了回合,正看着的地方没有动(got ${q([before, there])})`);
    const hide = on => ev(`(Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${on} }), document.dispatchEvent(new Event('visibilitychange')), true)`);
    await hide(true); await until(`window.state.streaming ? null : 1`); await hide(false); await eventually(streaming); await sleep(500); there = await place();
    ok(there.first === before.first && await streaming(), `L10b 窗口收起再回来,还在那里(got ${q(there)})`);
    await ev(`document.querySelector('#messages .load-earlier').click(), true`); await sleep(500); const more = await place();
    ok(more.rows > there.rows && more.top === 0 && (await card()).text.includes('甲段10。') && await streaming(), `L10c 它在跑的时候也能加载更早的,正在说的留着(got ${q([there.rows, more, await streaming(), await card()])})`);
    gate('逐字-10:1').go(); await sees('乙段10。'); await sleep(300); ok((await place()).top < 50, `L10d 它接着说,这里不动(got ${q(await place())})`);
    await ev(`document.querySelector('#messages .load-all').click(), true`); await sleep(500); ok(await ev(`document.getElementById('messages').textContent.includes('第 0 条')`) && (await card()).text.includes('乙段10。'), 'L10e 展开全部也行'); await finish('逐字-10'); await channel(long.id, 'turn');
    // 在最下面的人照常跟着它;自己起的回合在跑时也能加载更早的。
    await p.reload(); await bench(long); await sees('丙段10。'); await sleep(400); await elsewhere(long, '看看这个 逐字-10b'); await sees('甲段10b。'); await sleep(400); ok((await place()).end < 130, `L10f 在最下面:跟着最新的(got ${q(await place())})`); await finish('逐字-10b'); await channel(long.id, 'turn'); await until(`window.state.streaming ? null : 1`);
    await type(at.bench, '看看这个 逐字-10c'); await send(at.bench); await sees('甲段10c。'); await ev(`document.querySelector('#messages .load-earlier').click(), true`); await sleep(500); gate('逐字-10c:1').go(); now = await sees('乙段10c。');
    ok(now && now.text.includes('甲段10c。') && (await place()).top < 50 && (await place()).rows > 200, `L10g 自己起的也一样(got ${q([now, await place()])})`); await finish('逐字-10c'); await channel(long.id, 'turn'); await until(`window.state.streaming ? null : 1`);

    /* ── L11 还没读到的插话 ── */
    await bench(b); await elsewhere(b, '看看这个 逐字-11'); await sees('甲段11。'); await eventually(streaming); await type(at.bench, '别忘了表格'); await send(at.bench);
    const waits = () => ev(`({ thread: document.getElementById('messages').textContent.split('别忘了表格').length - 1, queue: document.getElementById('composerHint').textContent.split('别忘了表格').length - 1 })`);
    const both1 = n => eventually(async () => { const at = await waits(); return at.thread === n && at.queue === n ? at : null; }, 80);
    ok(Boolean(await both1(1)), `L11a 插进去了:线程里一处,队列里一处(got ${q(await waits())})`);
    // 这次重连时模拟图片过期。排队时有图,刚开始读线程就收到只剩文字的插话。
    await ev(`(() => {
      const real = window.fetch, texts = ['图片已经过期', '两张过期图片', '两张过期图片'];
      window.fetch = async (url, options) => {
        const response = await real.call(window, url, options);
        if (!String(url).includes('/api/chat/follow') || !response.ok) return response;
        window.fetch = real;
        let pending = '';
        const stream = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new TransformStream({
          transform(chunk, out) {
            const lines = (pending + chunk).split('\\n'); pending = lines.pop();
            for (const line of lines) {
              const event = JSON.parse(line);
              if (event.type === 'follow') texts.forEach((text, i) => event.waiting.push({ text, files: [{ id: 'expired' + i, name: 'image.png' }] }));
              out.enqueue(JSON.stringify(event) + '\\n');
              if (event.type === 'follow_live') for (const text of texts) out.enqueue(JSON.stringify({ type: 'steered', text }) + '\\n');
            }
          }
        }));
        return new Response(stream.pipeThrough(new TextEncoderStream()), { headers: response.headers });
      };
      return true;
    })()`);
    await hide(true); await until(`window.state.streaming ? null : 1`); await hide(false); await eventually(streaming); ok(Boolean(await both1(1)), `L11b 窗口收起再回来,还是各一处(got ${q(await waits())})`);
    ok(await ev(`document.getElementById('messages').textContent.split('图片已经过期').length === 2 && !document.getElementById('composerHint').textContent.includes('图片已经过期')`), 'L11g 图片过期后只显示已送达的文字,不再排队');
    ok(await ev(`document.getElementById('messages').textContent.split('两张过期图片').length === 3 && !document.getElementById('composerHint').textContent.includes('两张过期图片')`), 'L11h 两句相同的插话都送达后一起移出队列');
    // 同样的话说两遍就是两句。
    const twice = async () => ({ thread: await ev(`[...document.querySelectorAll('#messages .narrative-steer')].filter(n => n.textContent.includes('再快一点')).length`), queue: await ev(`[...document.querySelectorAll('.steer-queue-item')].filter(n => n.textContent.includes('再快一点')).length`) });
    for (const n of [1, 2]) { await type(at.bench, '再快一点'); await send(at.bench); await eventually(async () => (await twice()).queue === n); await sleep(1700); }
    await hide(true); await until(`window.state.streaming ? null : 1`); await hide(false); await eventually(streaming); ok(Boolean(await eventually(async () => q(await twice()) === q({ thread: 2, queue: 2 }), 80)), `L11f 同样的两句,收起再回来还是两句(got ${q(await twice())})`);
    await p.reload(); await bench(b); await eventually(streaming); ok(Boolean(await both1(1)), `L11c 刷新以后也是(got ${q(await waits())})`);
    await type(at.bench, '这句又不要了'); await send(at.bench); await until(`document.querySelectorAll('.steer-queue-item').length === 4 ? 1 : null`); await p.reload(); await bench(b); await until(`document.querySelectorAll('.steer-queue-item').length === 4 ? 1 : null`);
    await ev(`[...document.querySelectorAll('.steer-queue-item')].find(n => n.textContent.includes('又不要了')).querySelector('.steer-queue-cancel').click(), true`); ok(Boolean(await until(`document.querySelectorAll('.steer-queue-item').length === 3 ? 1 : null`)), 'L11d 刷新以后还撤得回');
    await finish('逐字-11'); await channel(b.id, 'turn'); await until(`window.state.streaming ? null : 1`); await sleep(400);
    ok((await said(b.id, '别忘了表格')).length === 1 && (await said(b.id, '又不要了')).length === 0 && (await waits()).thread === 1 && (await waits()).queue === 0, `L11e 完了:读到的一句,撤回的没有(got ${q(await waits())})`);

    /* ── L12 答完了,代理还在干活 ── */
    const empty = zh['chat.liveTurn.empty']; await bench(b); await elsewhere(b, '派个代理'); ok(Boolean(await eventually(() => gate('代理-12').reached)), 'T2 代理在干活');
    now = await sees('主线说完了'); await eventually(async () => (await read(b.id)).execution === null, 100); await until(`window.state.streaming ? null : 1`); await sleep(800);
    const calm = async () => { const page = await ev(`document.getElementById('messages').textContent`); return { answer: page.split('主线说完了').length - 1, empty: page.includes(empty), agents: (await read(b.id)).resumable?.live === true }; };
    ok(q(await calm()) === q({ answer: 1, empty: false, agents: true }), `L12a 回答留在那里,下面没有「还没说出正文」(got ${q(await calm())})`);
    await bench(a); await bench(b); await sees('主线说完了'); await sleep(500); ok(q(await calm()) === q({ answer: 1, empty: false, agents: true }), `L12b 走开再回来也一样(got ${q(await calm())})`);
    // 代理做完,它自己又起一个回合来说结果(agent_wake):这个回合也看得到。
    gate('代理-12').go(); await eventually(async () => { const s = (await read(b.id)); return s.resumable?.live !== true && s.session.messages.findLast(m => m.role === 'user')?.meta?.origin === 'agent_wake' ? s : null; }, 400);
    now = await sees('记下了。'); await sleep(500); ok(Boolean(now) && (await calm()).answer === 1 && !(await calm()).empty && !await streaming(), `L12c 代理做完以后还是一份,后面是它报的结果(got ${q([now, await calm()])})`);

    /* ── L7 逐字看不成 ── */
    await ev(`(window.__fetch = window.fetch, window.fetch = (u, o) => String(u).includes('/api/chat/follow') ? Promise.resolve(new Response('{}', { status: 503 })) : window.__fetch(u, o), true)`);
    await bench(b); await elsewhere(b, '看看这个 逐字-7'); now = await eventually(async () => { const c = await card(); return c?.snapshot && c.text.includes('我先看一下文件') ? c : null; }, 200);
    ok(Boolean(now) && !await streaming(), `L7 照旧按快照画(got ${q(now || await card())})`); await finish('逐字-7'); await channel(b.id, 'turn'); ok(Boolean(await sees('丙段7。', 200)), 'L7b 完了也在');
    ok(fx.exceptions.length === 0, `L9 页面没有报错(got ${q(fx.exceptions).slice(0, 400)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { for (const g of gates.values()) g.go(); if (p) await p.close(); }
  runner.done({ exit: true });
})();
