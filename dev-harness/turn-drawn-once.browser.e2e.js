#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 一个回合在屏上只有一份。真浏览器,不靠运气:几路消息谁先到,由测试按住再放。
// 回答写进线程、与这一回合的流断开,中间隔着一小会儿;停止的回执、「拍过板了」那一条、重读线程、逐字跟着看(thread-follow.js),
// 也各走各的连接。3.3 的全量回归里,停止一个等批准的计划以后屏上两张计划卡,就是其中一种先后。
//   D1 停止自己起的回合,服务端收尾慢(lib/hold-turn-end.cjs):计划卡从头到尾一张,不画第二份、不丢,也不又变回「在跑」。
//   D2 「计划已作废」那一条比停止的回执先到:卡上写的一样是「已失效」,不写成用户放弃了它。回执到的时候流已经读完了、或者还没有,
//      最后都是存下来的那份。
//   D3 停止时在等权限、等回答,页面停下以后第一次去问,它已经完了:卡上没有按钮,右下角不再摆着,最后是存下来的那份。
//   D4 别处起、别处停的回合(计划、提问、权限),页面还没读到线程它就完了:读到时回答已经存好,屏上仍只有一份。
//   D5 同上,而且页面已经从别的读知道它完了:不再重画一遍正在跑的样子。
//   D6 正跟着看时,一发在途的读先说「完了」:流完了以后照样换上存好的那份,手上的线程里也有它。
//   D7 自己起的回合,流还没断就换到别的线程再回来:一份;前面的回答都在。
//   D8 管家右栏「过程」:回答已经写进线程,下面不再摆一遍「它正在说」。
//   D9 停下时后台代理还在干活:不等它们,存下来的那份当场换上。
//   D10 网断了,离线时又说了一句(没发出去):网回来以后,断开的那一回合是说完的那一份。
//   D11 服务中途没了又回来:线程里没有它的回答,屏上说了一半的那张就是仅有的一份,留着,重画也留着。
//   D13 自己的回合刚说完,对比页面重开以后(单元测试 turn-parity 比的是编出来的事件,这里是真的一轮):工具用了几秒、代理是谁、
//       做得怎样、说了什么,都还在。按停止的那一轮也一样:换上去的那份里有改动卡和「撤销」。
// 判定行:`TURN DRAWN ONCE BROWSER E2E: ALL PASS`。
const fs = require('fs'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startTwoViews } = require('./lib/two-views-page');
const runner = createRunner('TURN DRAWN ONCE BROWSER');
const { ok } = runner;

// 按住:read = 整份读线程的请求,live = 只问在跑部分的请求,stop = 停止的回执,stream = 回合的流里往后的字节。
// __offline(true):网断了 —— 开着的几条流当场断掉,新的请求一律发不出去。
// 「逐字看」开得慢就放弃的那条时限在这里放长:按着的是测试,不是网络。
const HOLDS = `(() => {
  const real = window.fetch, later = window.setTimeout, gates = {}, lines = new Set(); let offline = false; window.__asked = 0; window.__events = 0;
  const gone = () => new TypeError('Failed to fetch');
  window.__offline = on => { offline = on; if (on) { for (const end of lines) end(gone()); lines.clear(); } return true; };
  window.setTimeout = (run, ms, ...rest) => later.call(window, run, ms === 2500 ? 120000 : ms, ...rest);
  window.__hold = name => { gates[name] = []; return true; };
  window.__waiting = name => (gates[name] || []).length;
  window.__go = name => { const all = gates[name] || []; delete gates[name]; all.forEach(go => go()); return true; };
  const gate = name => gates[name] ? new Promise(go => { gates[name].push(go); }) : null;
  window.fetch = async (input, init) => {
    const url = String(input && input.url || input);
    if (url.includes('view=transcript')) await gate('read');
    if (url.includes('view=live')) await gate('live');
    if (offline) { if (url.includes('/api/chat/say')) window.__refused = true; throw gone(); }
    const response = await real.call(window, input, init);
    if (url.includes('view=live')) window.__asked += 1;
    if (url.includes('/api/stop')) await gate('stop');
    if (!/ndjson|event-stream/.test(response.headers.get('content-type') || '')) return response;
    if (url.includes('/api/events/stream')) window.__events += 1;
    const reader = response.body.getReader(), broken = new Promise((_, no) => lines.add(no)), turn = /\\/api\\/chat\\/(follow|say)/.test(url);
    broken.catch(() => { reader.cancel().catch(() => {}); });
    return new Response(new ReadableStream({
      async pull(out) { const { done, value } = await Promise.race([reader.read(), broken]); if (turn) await gate('stream'); if (done) out.close(); else out.enqueue(value); },
      cancel: why => reader.cancel(why),
    }), { status: response.status, headers: response.headers });
  };
})()`;

(async () => {
  let p = null, helping = false;
  // 同一句话可能有几发在等(管家读收件箱时也会引到它):放行就全放。
  const gates = new Map(), gate = name => { if (!gates.has(name)) { let go; const open = new Promise(done => { go = done; }); gates.set(name, { open, go }); } return gates.get(name); };
  const slowEnd = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-once-hold-')), 'hold');   // 有这个文件,回合就收不完尾
  try {
    p = await startTwoViews({ config: { newLook: false }, ok, prefix: 'ruyi-turn-once-',
      serverEnv: { RUYI_TEST_HOLD_TURN_END: slowEnd, NODE_OPTIONS: `--require ${JSON.stringify(path.join(__dirname, 'lib', 'hold-turn-end.cjs').replace(/\\/g, '/'))}` },
      async provider(c) {
        // 后台代理做完的通知是工作台放进来的一条 user 消息,随下一发带给模型:它不是人说的那句,不算。
        const spoken = m => m.role === 'user' && !JSON.stringify(m.content).startsWith('"[代理完成通知');
        const asked = JSON.stringify(c.messages.findLast(spoken)?.content || '');
        if (/列个计划/.test(asked)) { c.text('PLAN: 1. 读文件 2. 改文件'); c.stop(); return true; }
        if (/代理的活/.test(asked) && !/派个代理/.test(asked)) { helping = true; await gate('代理').open; c.text('代理做完了。'); c.stop(); return true; }
        if (/一起做完/.test(asked)) {
          const step = c.messages.slice(c.messages.findLastIndex(spoken)).filter(m => m.role === 'tool').length;
          if (step === 0) { c.text('先写下来。'); c.toolCall('file_write', { path: /停下/.test(asked) ? 'half.txt' : 'made.txt', content: 'x' }, 'call_w' + c.messages.length); return true; }
          if (/然后停下/.test(asked)) { c.text('写好了,'); await gate('停下').open; c.stop(); return true; }
          if (step === 1) { c.toolCall('orchestrate_agents', { task: '查一查', agentKey: 'finder', toolTier: 'read', background: true }, 'call_h' + c.messages.length); return true; }
          await gate('代理做完').open; c.text('都做完了。'); c.stop(); return true;
        }
        if (/查一查/.test(asked)) {
          if (c.messages.at(-1).role !== 'tool') { c.toolCall('file_list', { path: '.' }, 'call_list'); return true; }
          c.text('查到三条。'); c.stop(); return true;
        }
        if (/派个代理/.test(asked) && c.messages.at(-1).role !== 'tool') { c.toolCall('orchestrate_agents', { task: '代理的活', agentKey: 'helper', toolTier: 'read', background: true }); return true; }
        const word = /慢慢说 [四五十一]+|派个代理/.exec(asked)?.[0]; if (!word) return false;
        if (word === '慢慢说 四') { c.text('开头,'); await gate('开头').open; }
        c.text('前半句,'); await gate(word).open; c.text('后半句。'); c.stop(); return true;
      } });
    const { fx, a, b, at, ev, until, eventually, read, channel, bench, type, send, elsewhere, sleep } = p, q = JSON.stringify;
    await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: HOLDS }); await p.reload();
    const zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`);
    const hold = name => ev(`window.__hold(${q(name)})`), go = name => ev(`window.__go(${q(name)})`), held = name => until(`window.__waiting(${q(name)}) || null`, 1500);   // 机器忙时推送会晚到好几秒
    const mode = (thread, permissionMode) => eventually(async () => (await fx.request('PATCH', '/api/sessions/' + thread.id, { permissionMode, confirm: true }))?.json?.ok);   // 机器忙时偶尔有一发没有回音:这几样都可以再来一遍
    const says = async (words, seen) => { await type(at.bench, words); await send(at.bench); return until(`document.querySelector('#messages .message:last-child')?.textContent.includes(${q(seen)}) ? 1 : null`); };
    const repaint = async () => { await ev(`(window.dispatchEvent(new CustomEvent('i18n:change', { detail: { changed: true } })), true)`); await sleep(200); };   // 整份重画:换语言、改名都走到这里
    const asks = thread => eventually(async () => ((await fx.request('GET', '/api/interventions?sessionId=' + thread.id))?.json?.pending || []).length);
    const stopElsewhere = thread => eventually(async () => { const { execution } = await read(thread.id); return (await fx.request('POST', '/api/stop', { sessionId: thread.id, expectedExecution: execution }))?.json?.ok; });
    const idle = () => until(`window.state.streaming ? null : 1`);
    // 最后一句用户的话下面画了什么。cards:计划卡 / 提问卡 / 权限卡;answers:回答的份数;stored:画的是存下来的那份。
    const shown = () => ev(`(() => {
      const rows = [...document.querySelectorAll('#messages .message')], last = rows.findLastIndex(n => n.classList.contains('user')), after = rows.slice(last + 1);
      const cards = after.flatMap(n => [...n.querySelectorAll('.plan-card, .narrative-question, .narrative-permission')]);
      return { cards: cards.length, answers: after.filter(n => n.classList.contains('assistant')).length, stored: Boolean(after.at(-1)?.dataset.messageKey),
        expired: cards.map(n => n.classList.contains('plan-expired')), words: cards.map(n => (n.querySelector('.narrative-state-note') || n.querySelector('.narrative-state-pill') || n).textContent),
        buttons: cards.flatMap(n => [...n.querySelectorAll('button')]).filter(n => !n.disabled).length, has: window.state.currentSession.messages.at(-1)?.role === 'assistant' };
    })()`);
    const once = now => now.cards === 1 && now.answers === 1 && now.buttons === 0;
    const storedLast = `document.querySelector('#messages .message:last-child')?.dataset.messageKey && window.state.currentSession.messages.at(-1)?.role === 'assistant' ? 1 : null`;
    // 从此刻起一直盯着:多出来一份、又变回「在跑」,哪怕只有一瞬也算。
    const watch = () => ev(`(() => { const host = document.getElementById('messages'); window.__watch?.disconnect(); window.__most = 0; window.__ran = false;
      const look = () => { window.__most = Math.max(window.__most, host.querySelectorAll('.message.assistant').length); window.__ran ||= window.state.streaming === true; };
      look(); window.__watch = new MutationObserver(look); window.__watch.observe(document.body, { childList: true, subtree: true, attributes: true }); return true; })()`);
    const seen = () => ev(`({ most: window.__most, ran: window.__ran })`), answersOf = async thread => (await read(thread.id)).session.messages.filter(m => m.role === 'assistant').length;
    const planWaits = `document.querySelectorAll('#messages .message:last-child .plan-card-foot button').length === 3 && /等你拍板/.test(document.getElementById('turnActivityBar')?.textContent || '') ? 1 : null`;

    /* ── D1 停止自己起的,服务端收尾慢 ── */
    await mode(a, 'plan'); await bench(a); await type(at.bench, '列个计划'); await send(at.bench); ok(Boolean(await until(planWaits)), 'D1a 计划在等批准');
    await ev(`(document.querySelector('#messages .message:last-child .plan-card-foot .ghost').click(), true)`);
    const oversized = 'x'.repeat(2000) + ' do not send';
    await fx.cdp.send('Input.insertText', { text: oversized });
    ok(await ev(`document.querySelector('#messages .message:last-child .plan-card-note textarea')?.value`) === oversized, 'D1a oversized feedback keeps its last instruction');
    fs.writeFileSync(slowEnd, ''); await hold('read'); await ev('(window.__asked = 0, true)'); await send(at.bench); await idle(); await watch();
    const askedAgain = await until('window.__asked || null'); await sleep(300);   // 停下以后去问过了:服务端还在收尾
    const saved = (await read(a.id)).session.messages.at(-1).role;   // 看盘上的:机器忙时,页面手上的线程可能还没有这一句,最后一条是上一回合的回答
    let now = await shown(); ok(askedAgain && once(now) && now.expired[0] && saved === 'user', `D1b 还没收完尾:一张,写着失效(got ${q([askedAgain, now, saved])})`);
    ok(await ev(`document.getElementById('sendBtn').textContent`).then(text => text.includes(zh['chat.send'].replace(/[^\u4e00-\u9fff]/g, ''))), 'D1c 按钮停在「发送」,没有又变回「停止」');
    await repaint(); now = await shown(); ok(once(now) && now.expired[0], `D1d 这时候整份重画(换语言、改名)也还在(got ${q(now)})`);
    fs.rmSync(slowEnd); await channel(a.id, 'turn'); await go('read'); await until(storedLast); await sleep(300); now = await shown();
    ok(once(now) && now.stored && now.has && q(await seen()) === q({ most: await answersOf(a), ran: false }), `D1e 收完了:存下来的那一张,中间没有多过,也没有又「在跑」(got ${q([now, await seen(), await answersOf(a)])})`);

    /* ── D2 按停止,「作废」先到 ── */
    for (const [name, slow] of [['流先读完', false], ['回执先到', true]]) {
    await type(at.bench, '列个计划'); await send(at.bench); await until(planWaits); if (slow) fs.writeFileSync(slowEnd, '');
    await hold('stop'); await hold('read'); await send(at.bench); await held('stop');   // read:机器慢时存好的那份会先换上来,就看不到这一刻了
    await until(`document.querySelector('#messages .message:last-child .plan-card.decided') ? 1 : null`); now = await shown();
    // On a slow computer the turn is stored by the time this looks, and its last card stands there already. With slowEnd that cannot be.
    ok(once(now) && (now.expired[0] && now.words[0].startsWith(zh['plan.result.expired']) || !slow && now.stored && now.has), `D2a ${name}:停止的回执还没到,卡上已经写着失效,按不动(got ${q(now)})`);
    ok(await ev(`document.getElementById('composerHint').textContent`) === '', 'D2b 「等你批准计划」的提示收掉了');
    await go('read'); if (!slow) await idle(); await go('stop'); await idle(); fs.rmSync(slowEnd, { force: true }); await channel(a.id, 'turn'); await until(storedLast); now = await shown();
    ok(once(now) && now.stored && now.has, `D2c ${name}:停完以后一张,是存下来的那份(got ${q(now)})`);
    }

    /* ── D3 停下以后第一次去问,它已经完了 ── */
    await mode(a, 'default');
    for (const [name, words] of [['提问', '问我 一下'], ['权限', '要批准 这个']]) {
      await type(at.bench, words); await send(at.bench); await asks(a); await until(`document.querySelector('#messages .message:last-child .narrative-state-pill.state-pending') ? 1 : null`); await p.closeDialogs();
      ok(Boolean(await until(`document.getElementById('promptDock')?.hidden === false ? 1 : null`)), `T3 ${name}:收进了右下角`);
      await hold('live'); await ev(`document.getElementById('sendBtn').click(), true`); await idle(); await channel(a.id, 'turn'); now = await shown();
      ok(once(now) && await ev(`document.getElementById('promptDock')?.hidden !== false`), `D3a ${name}:停下就作废,没有按钮,右下角也不再摆着(got ${q(now)})`);
      await go('live'); await until(storedLast); now = await shown(); ok(once(now) && now.stored && now.has, `D3b ${name}:换上了存下来的那份(got ${q(now)})`);
    }
    // 停下以后马上说下一句,那一声还没问到:下一回合说完了,整份重画也各是各的。
    await type(at.bench, '问我 三'); await send(at.bench); await asks(a); await until(`document.querySelector('#messages .message:last-child .narrative-state-pill.state-pending') ? 1 : null`); await p.closeDialogs();
    await hold('live'); await ev(`document.getElementById('sendBtn').click(), true`); await idle(); await channel(a.id, 'turn'); await type(at.bench, '随便说一句'); await send(at.bench);
    await until(`document.querySelector('#messages .message:last-child')?.textContent.includes('记下了。') ? 1 : null`); await idle(); await channel(a.id, 'turn');
    const drawn = await ev(`[...document.querySelectorAll('#messages .message.assistant')].every(n => n.dataset.messageKey)`); await repaint(); now = await shown();
    ok(drawn && now.answers === 1 && now.stored && now.cards === 0 && await ev(`document.querySelectorAll('#messages .message.assistant').length`) === await answersOf(a), `D3c 接着说的那一句有它自己的回答,前面的也都在(got ${q([drawn, now, await answersOf(a)])})`); await go('live');

    /* ── D4 / D5 读到线程时,回答已经在里面 ── */
    for (const [name, words, permission] of [['计划', '列个计划', 'plan'], ['提问', '问我 一下', 'default'], ['权限', '要批准 这个', 'default']]) {
      await mode(b, permission);
      for (const [step, told] of name === '计划' ? [['D4', false], ['D5', true]] : [['D4', false]]) {
        await bench(b); await idle(); await hold('read'); await elsewhere(b, words); const caught = await held('read');   // 逐字看已经接上,正要读线程
        if (!told) await hold('live');
        await asks(b); await stopElsewhere(b); await channel(b.id, 'turn');
        const known = `window.state.currentSession.turnSeq === ${(await read(b.id)).session.turnSeq} || null`, drawnStored = `(${known}) && (${storedLast})`;   // 页面读到了这一回合 / 画的就是它的那份
        if (told) await until(drawnStored, 1500);
        const answers = await answersOf(b);
        await watch(); await go('read'); await until(known, 1500); await sleep(500); await idle(); now = await shown();
        ok(caught && once(now) && (await seen()).most === answers, `${step} ${name}${told ? '(页面已经知道它完了)' : ''}:一份(got ${q([now, await seen(), answers])})`);
        if (!told) await go('live');
        await until(drawnStored, 1500); await sleep(300); now = await shown();
        ok(once(now) && now.stored && now.has && (await seen()).most === answers, `${step}b ${name}:最后留下的是存下来的那份(got ${q([now, await seen()])})`);
        await p.closeDialogs();
      }
    }

    /* ── D6 在途的一发读先说「完了」 ── */
    await mode(b, 'default'); await bench(b); await idle(); await hold('read'); await elsewhere(b, '慢慢说 四'); await held('read'); await hold('live');
    await sleep(700); gate('开头').go();   // 它又说了几个字:页面去问一声(两次推送之间至少隔 500 毫秒,挨得太近的那一次不发)
    ok(Boolean(await held('live')), 'D6a 前提:有一发读在路上');
    await go('read'); await until(`document.getElementById('messages').textContent.includes('前半句') && window.state.streaming ? 1 : null`);
    await hold('stream'); gate('慢慢说 四').go(); await channel(b.id, 'turn'); await go('live'); await sleep(500);
    ok(await ev('window.state.streaming === true'), 'D6b 流还没完:它还算在跑');
    await go('stream'); await idle(); await until(`document.getElementById('messages').textContent.includes('后半句') && ${storedLast} || null`, 1500); now = await shown();
    ok(now.answers === 1 && now.stored && now.has && await ev(`document.getElementById('messages').textContent.split('后半句').length`) === 2, `D6c 流完了:换上存好的那份,手上的线程里也有它(got ${q(now)})`);

    /* ── D7 自己起的,换走再回来 ── */
    await mode(a, 'default'); await bench(a); await idle(); await type(at.bench, '慢慢说 五'); await send(at.bench); await until(`document.getElementById('messages').textContent.includes('前半句') ? 1 : null`);
    const before = await answersOf(a);
    await hold('stream'); gate('慢慢说 五').go(); await channel(a.id, 'turn'); await bench(b); await bench(a); await until(`document.getElementById('messages').textContent.includes('前半句') ? 1 : null`); now = await shown();
    const rows = () => ev(`document.querySelectorAll('#messages .message.assistant').length`);
    ok(now.answers === 1 && await rows() === before + 1, `D7a 流还没断就换回来:一份,前面的回答都在(got ${q([now, await rows(), before])})`);
    await go('stream'); await idle(); await until(`document.getElementById('messages').textContent.includes('后半句') ? 1 : null`); now = await shown();
    ok(now.answers === 1 && now.has && await rows() === before + 1 && await ev(`document.getElementById('messages').textContent.split('后半句').length`) === 2, `D7b 完了以后还是一份,整段都在(got ${q([now, await rows()])})`);

    /* ── D8 管家右栏 ── */
    await mode(b, 'plan'); await p.column(b); await ev(`document.getElementById('stewardPageTabProcess').click(), true`); await elsewhere(b, '列个计划');
    ok(Boolean(await until(`document.querySelector('.thread-live')?.textContent.includes('PLAN: 1.') ? 1 : null`)), 'D8a 右栏跟着它说的话');
    const plans = `document.querySelectorAll('#stewardProcessList .plan-card').length`, was = await ev(plans);
    await asks(b); await hold('stream'); await stopElsewhere(b); await channel(b.id, 'turn'); await until(`${plans} > ${was} ? 1 : null`); await sleep(600);
    const column = await ev(`({ live: document.querySelector('.thread-live')?.textContent || '', head: document.getElementById('stewardDrawerLastSayHead').textContent, cards: ${plans} })`);
    ok(column.cards === was + 1 && column.live === '' && column.head === zh['stewardShell.drawer.lastSay'], `D8b 计划卡已经在上面,下面不再摆一遍「它正在说」(got ${q(column)})`);
    await go('stream'); await sleep(500); ok(await ev(plans) === was + 1 && await ev(`document.querySelector('.thread-live') === null`), 'D8c 流断了以后也一样');

    /* ── D13 刚说完,对比重开以后 ── */
    const picture = said => ev(`(() => { const row = [...document.querySelectorAll('#messages .message.assistant')].findLast(n => n.textContent.includes(${q(said)})), words = n => n ? n.textContent.replace(/\\s+/g, ' ').trim() : '';
      return { tools: [...row.querySelectorAll('.turn-narrative .tool-card')].filter(n => !n.closest('.subagent-card')).map(n => [words(n.querySelector('.tc-name')), words(n.querySelector('.tc-status')), words(n.querySelector('.tc-dur'))]),
        nested: row.querySelectorAll('.subagent-card .tool-card').length,
        helpers: [...row.querySelectorAll('.subagent-card[data-agent-key]')].map(n => [n.dataset.agentKey, words(n.querySelector('.sa-title'))]), files: row.querySelectorAll('.turn-summary-file').length, undo: Boolean(row.querySelector('.ts-undo, .ts-undo-all')) }; })()`);
    await mode(a, 'auto'); await bench(a); await idle();
    // 代理在这一回合里做完,重开以后才有自己的卡;还在后台做着的,由它那一队的卡说(turn-parity)。
    const helperDone = until(`document.querySelector('#messages .message:last-child .subagent-card.sa-ok') ? 1 : null`).then(done => { gate('代理做完').go(); return done; });
    ok(Boolean(await says('一起做完', '都做完了。')) && Boolean(await helperDone), 'D13 前提:代理做完了,它也说完了'); await idle(); await sleep(300); const atEnd = await picture('都做完了。');
    ok(atEnd.nested === 1 && await ev(`(() => {
      const card = [...document.querySelectorAll('#messages .message.assistant')].findLast(n => n.textContent.includes('都做完了。'))?.querySelector('.subagent-card[data-agent-key]');
      if (!card || card.open) return false;
      card.querySelector('summary').click();
      const step = card.querySelector('.tool-card');
      return card.open && !!step?.querySelector('.tc-status.ok') && !!step.querySelectorAll('.tc-detail pre')[1]?.textContent;
    })()`), 'D13f 回合结束后才展开代理卡,仍能看到工具结果');
    await p.reload(); await bench(a); await until(`document.getElementById('messages').textContent.includes('都做完了。') ? 1 : null`); const again = await picture('都做完了。');
    const seconds = cards => cards.tools.map(([name, status]) => [name, status]);
    ok(atEnd.tools.length === 2 && q(seconds(again)) === q(seconds(atEnd)) && again.tools.every(row => /\d+\.\ds$/.test(row[2])), `D13a 工具、它们的结果和用时都在(got ${q([atEnd.tools, again.tools])})`);
    ok(atEnd.helpers.length === 1 && q(again.helpers) === q(atEnd.helpers), `D13b 代理还在,说得出它是谁(got ${q([atEnd.helpers, again.helpers])})`);
    ok(again.nested === 0, 'D13g 重开线程只保留代理结论,不保存内部工具步骤');
    ok(atEnd.files === 1 && again.files === 1 && again.undo, `D13c 改动卡和「撤销」都在(got ${q([atEnd, again])})`);
    ok(Boolean(await says('一起做完,然后停下', '写好了,')), 'D13d 前提:写了文件,说到一半'); await send(at.bench); await idle(); gate('停下').go(); await until(storedLast); now = await picture('写好了,');
    ok(now.files === 1 && now.undo, `D13e 停下以后,改动卡和「撤销」都在(got ${q(now)})`);

    /* ── D9 停下时后台代理还在干活 ── */
    await mode(a, 'auto'); await bench(a); await idle(); ok(Boolean(await says('派个代理', '前半句')) && Boolean(await eventually(() => helping)), 'D9a 前提:它派了代理,自己说到一半');
    await ev(`document.getElementById('sendBtn').click(), true`); await idle(); ok(Boolean(await eventually(async () => { const s = await read(a.id); return s.execution === null && s.resumable?.live === true; })), 'D9b 回合停下了,代理还在干活');
    ok(Boolean(await until(storedLast)) && (now = await shown()).answers === 1, `D9c 不等代理,换上了存下来的那份(got ${q(await shown())})`); await repaint(); now = await shown(); ok(now.answers === 1 && now.stored, `D9d 重画也在(got ${q(now)})`); gate('代理').go();

    /* ── D10 网断了 ── */
    const offline = on => ev(`window.__offline(${on})`);
    await mode(b, 'default'); await bench(b); await idle(); ok(Boolean(await says('慢慢说 十', '前半句')), 'D10a 前提:它说到一半');
    await offline(true); await idle(); ok(await until(`document.querySelector('#messages .message:last-child .msg-error') ? 1 : null`), 'D10b 流断了,屏上说了');
    const last = () => ev(`document.querySelector('#messages .message:last-child')?.textContent || ''`), said = text => ev(`[...document.querySelectorAll('#messages .message.user')].filter(n => n.textContent.includes(${q(text)})).length`);
    await type(at.bench, '离线时的一句'); await send(at.bench); ok(Boolean(await until('window.__refused || null')), 'D10c 前提:又说的一句没发出去'); await idle(); await repaint();
    ok((await last()).includes('前半句,') && await said('慢慢说 十') === 1, `D10d 断着的时候重画:问的那句和说了一半的回答都在(got ${q([await last(), await said('慢慢说 十')])})`);
    gate('慢慢说 十').go(); await channel(b.id, 'turn'); await offline(false); await until(`document.querySelector('#messages .message:last-child')?.textContent.includes('前半句,后半句。') ? 1 : null`, 500); await idle(); await repaint(); now = await shown();
    ok(now.answers === 1 && now.stored && (await last()).includes('前半句,后半句。') && await said('慢慢说 十') === 1, `D10e 网回来以后:说完的那一份(got ${q([now, await last()])})`); await type(at.bench, '');

    /* ── D11 服务没了又回来 ── */
    // 一条管家不管的线程:乙那条断在半路,管家回来会自己接着做,测试的话就插进了它那一回合。
    const c = { title: '第三条', cwd: a.cwd }; c.id = (await fx.request('POST', '/api/sessions', { title: c.title, cwd: c.cwd })).json?.session?.id; await bench(c); await idle();
    ok(Boolean(await says('慢慢说 十一', '前半句')), 'D11a 前提:它说到一半');
    await ev('(window.__events = 0, true)'); ok(await fx.restart() && Boolean(await until(`window.state.currentSession.messages.at(-1)?.role === 'user' ? 1 : null`, 1500)), 'D11b 服务没了又回来,页面重读过线程:里面没有回答'); await sleep(500); now = await shown();
    const half = `document.querySelector('#messages .message:last-child')?.textContent.includes('前半句') === true`;
    ok(now.answers === 1 && await ev(half), `D11c 说了一半的那张还在(got ${q(now)})`); await repaint(); now = await shown(); ok(now.answers === 1 && await ev(half), `D11d 重画也在(got ${q(now)})`);
    await until('window.__events || null', 1500); await sleep(300);   // 推送又接上了,别处起的回合才看得见
    await elsewhere(c, '慢慢说 五五'); ok(Boolean(await until(`${half} && window.state.streaming ? 1 : null`, 750)), 'D11e 前提:别处起的,跟着看到一半');
    const asked = (await read(c.id)).session.turnSeq; ok(await fx.restart() && Boolean(await until(`window.state.currentSession.turnSeq === ${asked} && !window.state.streaming ? 1 : null`, 1500)), 'D11f 服务又没了,又回来'); await sleep(1000); await repaint(); now = await shown();
    ok(now.answers === 1 && await ev(half), `D11g 跟着看的那张也一样留着(got ${q(now)})`);
    ok(fx.exceptions.length === 0, `D12 页面没有报错(got ${q(fx.exceptions).slice(0, 400)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { for (const g of gates.values()) g.go(); if (p) await p.close(); fs.rmSync(path.dirname(slowEnd), { recursive: true, force: true }); }
  runner.done({ exit: true });
})();
