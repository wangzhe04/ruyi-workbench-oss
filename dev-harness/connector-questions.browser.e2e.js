#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 连接器自己要用户填点东西(MCP 2026-07-28,04m)。服务端的规矩在 unit/connector-questions;这里看页面:
//   W 窗口写明交给谁、地址是什么,不说成是模型在问;写了字的回答只到那个服务;线程里只留「交给了谁」。
//   P 服务端说回答里有受保护的内容:窗口讲清是什么,照原样发要再点一次;改了字,那句提示就收走。
//   N「不回答」是一个明白的「不」。
//   A 要打开网页:完整地址单独写一行,只在这扇窗口里;左栏那一行、右栏的卡上都没有。
//   C 别的卡不收这种回答:右栏的卡没有答题框,只有「在窗口里回答」,按下去开的是同一扇窗口。
//   F 控件(form-fields.js):数字、日期、可搜索的长列表、开关,在真浏览器里填,服务收到的是对的类型。
// 判定行:`CONNECTOR QUESTIONS E2E: ALL PASS`。
const { createRunner } = require('./lib/harness');
const { startTwoViews } = require('./lib/two-views-page');
const { startFakeMcp, say, words } = require('./lib/fake-mcp-remote');
const runner = createRunner('CONNECTOR QUESTIONS');
const { ok } = runner;

(async () => {
  let p = null, server = null;
  try {
    server = await startFakeMcp({ speaks: 'new' });
    // 第一次来就问一格字和一个是非,带着回答再来就做完。
    const fields = { count: { type: 'integer', title: 'Count', default: 3 }, day: { type: 'string', title: 'Day', format: 'date' }, city: { type: 'string', title: 'City', enum: Array.from({ length: 20 }, (_, i) => 'Town ' + i) }, keep: { type: 'boolean', title: 'Keep', default: true } };
    server.rule = msg => msg.method !== 'tools/call' || msg.params.name !== 'echo' ? undefined : msg.params.inputResponses ? { status: 200, body: say(msg.id, { resultType: 'complete', ...words('ROOM_DONE') }) }
      : { status: 200, body: say(msg.id, { resultType: 'input_required', requestState: 's', inputRequests: msg.params.arguments?.message === 'form' ? { a: { method: 'elicitation/create', params: { message: 'Details, please.', requestedSchema: { properties: fields, required: Object.keys(fields) } } } } : msg.params.arguments?.message === 'page' ? { a: { method: 'elicitation/create', params: { mode: 'url', message: 'Please confirm there.', url: 'https://hotel.example/confirm?ticket=T0P-S3CRET' } } } : { a: { method: 'elicitation/create', params: { message: 'Who is coming?', requestedSchema: { properties: { guest: { type: 'string', title: 'Guest' }, late: { type: 'boolean', title: 'Late' } }, required: ['guest', 'late'] } } } } }) };
    p = await startTwoViews({ ok, prefix: 'ruyi-connector-asks-', config: { newLook: false, permissionMode: 'bypass', toolLoadingMode: 'full', stewardPollMs: 5000, externalMcpServers: [{ id: 'svc', label: '订房服务', enabled: true, transport: 'http', url: server.url }] },
      provider(c) {
        const at = c.messages.findLastIndex(m => m.role === 'user'), said = JSON.stringify(c.messages[at]?.content || '');
        if (!said.includes('订房') || c.messages.slice(at + 1).some(m => m.role === 'tool')) return false;
        c.toolCall('svc__echo', { message: said.includes('订房要开网页') ? 'page' : said.includes('订房填表') ? 'form' : 'x' }); return true;
      } });
    const { a, b, at, ev, until, eventually, bench, column, type, send, channel, read, toasts } = p, q = JSON.stringify;
    const zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`), named = (key, vars = {}) => Object.entries(vars).reduce((text, [k, v]) => text.replaceAll('{{' + k + '}}', v), zh[key]);
    const modal = () => ev(`(m => m && { title: m.querySelector('h2, h3, .modal-title, .modal-head')?.innerText || m.innerText.split('\\n')[0], text: m.innerText })([...document.querySelectorAll('.ask-modal')].at(-1))`);
    const fill = (guest, late = 0) => ev(`(() => { const m = [...document.querySelectorAll('.ask-modal')].at(-1), box = m.querySelector('textarea'); box.value = ${q(guest)}; box.dispatchEvent(new Event('input', { bubbles: true })); m.querySelectorAll('input[type=radio]')[${late}].click(); return true; })()`);
    const press = selector => ev(`(b => b ? (b.click(), true) : false)([...document.querySelectorAll('.ask-modal')].at(-1)?.querySelector(${q(selector)}))`);
    const open = () => eventually(modal), gone = () => eventually(async () => !(await modal()));
    const sent = () => server.calls.filter(row => row.method === 'tools/call' && row.params.inputResponses).map(row => row.params.inputResponses.a);

    /* ── W 窗口 ── */
    await bench(a); await type(at.bench, '订房一'); await send(at.bench);
    let m = await open();
    ok(m && m.text.includes(named('ask.direct.introTitle', { name: '订房服务' })) && m.text.includes(server.url) && m.text.includes(zh['ask.direct.noSecrets']), `W1 写明是哪个服务、地址、不要填密码(got ${q(m && m.text.slice(0, 260))})`);
    ok(m && m.text.startsWith(named('ask.direct.title', { name: '订房服务' })) && !m.text.includes(zh['ask.title']) && m.text.split('Who is coming?').length === 2, 'W2 不说成是模型在问,服务的那句话只出现一次');
    await fill('葛丽丝·霍珀'); ok(await press('.ask-submit') && await gone(), 'W3 交出去,窗口关上');
    const done = await channel(a.id, 'turn');
    ok(q(sent()) === q([{ action: 'accept', content: { guest: '葛丽丝·霍珀', late: true } }]), `W4 服务收到的就是填的(got ${q(sent())})`);
    const note = named('ask.direct.given', { name: '订房服务' });
    ok(await until(`document.getElementById('messages').innerText.includes(${q(note)}) ? 1 : null`), 'W5 线程里写着交给了谁');
    ok(!q(done).includes('葛丽丝') && !(await ev(`document.getElementById('messages').innerText.includes('葛丽丝')`)), 'W6 填的字不在线程里');

    /* ── P 受保护的内容 ── */
    await ev(`(() => { const real = window.fetch; window.__answers = []; window.fetch = async (u, o = {}) => { if (!String(u).includes('/api/chat/answer')) return real(u, o); const body = JSON.parse(o.body); window.__answers.push(body);
      return body.confirmed || body.isError ? real(u, o) : Response.json({ ok: false, error: { code: 'question.value_protected', params: { kinds: ['EMAIL', 'PHONE'] }, message: 'x' } }, { status: 409 }); }; return true; })()`);
    await type(at.bench, '订房二'); await send(at.bench); await open(); await fill('grace@navy.example', 1); await press('.ask-submit');
    const box = await until(`document.querySelector('.ask-direct-protected')?.innerText || null`);
    ok(box && box.includes(zh['privacy.category.EMAIL'] + zh['ask.direct.comma'] + zh['privacy.category.PHONE']) && box.includes(zh['ask.direct.sendAnyway']), `P1 讲清是什么,并给出「照原样发送」(got ${q(box)})`);
    ok(!(await toasts()).some(text => text.includes('error') || text.includes('value_protected')), 'P2 不当成出错');
    await fill('grace@navy.example', 1); ok(await until(`document.querySelector('.ask-direct-protected') ? null : 1`), 'P3 改了字,提示收走');
    await press('.ask-submit'); await until(`document.querySelector('.ask-direct-protected button') ? 1 : null`); await press('.ask-direct-protected button');
    ok(await gone(), 'P4 再点一次才发出去'); await channel(a.id, 'turn');
    const answers = await ev('window.__answers.map(x => [x.window, x.confirmed === true])');
    ok(q(answers) === q([[true, false], [true, false], [true, true]]) && sent().at(-1).content.guest === 'grace@navy.example', `P5 只有点过的那次带着「照原样」(got ${q(answers)})`);

    /* ── N 不回答 ── */
    await type(at.bench, '订房三'); await send(at.bench); await open(); ok(await press('.ask-direct-decline') && await gone(), 'N1 按「不回答」,窗口关上'); await channel(a.id, 'turn');
    ok(q(sent().at(-1)) === q({ action: 'decline' }), `N2 服务收到明白的「不」(got ${q(sent().at(-1))})`);

    /* ── A 网页的地址 ── */
    await type(at.bench, '订房要开网页'); await send(at.bench); m = await open();
    ok(m && m.text.includes(zh['ask.direct.page']) && m.text.includes('https://hotel.example/confirm?ticket=T0P-S3CRET') && m.text.includes('Please confirm there.'), `A1 完整地址写在窗口里(got ${q(m && m.text.slice(160, 520))})`);
    const site = await ev(`(s => s && [s.innerText, parseFloat(getComputedStyle(s).fontSize), parseFloat(getComputedStyle(document.querySelector('.ask-direct-address')).fontSize)])(document.querySelector('.ask-direct-site'))`);
    ok(site && site[0] === 'hotel.example' && site[1] > site[2], `A1b 网站单独一行,比整条地址醒目(got ${q(site)})`);
    ok(!(await ev(`[...document.body.children].filter(n => !n.matches('.ask-modal, .modal-backdrop')).some(n => n.innerText?.includes('S3CRET'))`)), 'A2 窗口外面没有这个地址');
    await press('.ask-direct-decline'); await gone(); await channel(a.id, 'turn');

    await column(b); await type(at.column, '订房四'); await send(at.column); await eventually(async () => (await read(b.id))?.relay?.channel === 'answer');
    const button = `[...document.querySelectorAll('#stewardDrawer button')].find(x => x.offsetParent && x.innerText.trim() === ${q(zh['stewardShell.drawer.reply.inWindow'])})`;
    ok(await until(`${button} ? 1 : null`), 'C1 卡上是「在窗口里回答」');
    ok(await ev(`!document.getElementById('stewardDrawerAskInput').offsetParent && document.getElementById('stewardDrawerAsk').innerText.includes(${q(named('ask.direct.named', { name: '订房服务', words: 'Who is coming?' }))})`), 'C2 卡上写着是哪个服务、问什么,没有答题框');
    // A press within 0.6 s after the button came does not count (prompt-press.js), and the window may open by itself: press like a person, again if nothing came.
    m = await eventually(async () => { const there = await modal(); if (there) return there; await ev(`(b => { if (b) b.click(); return true; })(${button})`); await new Promise(r => setTimeout(r, 400)); return modal(); }, 40); ok(m && m.text.includes(server.url), 'C3 开的是同一扇写明交给谁的窗口');
    await fill('右栏的人'); await press('.ask-submit'); await until(`document.querySelector('.ask-direct-protected button') ? 1 : null`); await press('.ask-direct-protected button');
    ok(await gone() && (await eventually(() => sent().length === 5)) && sent().at(-1).content.guest === '右栏的人', `C4 从这里答也到了那个服务(got ${q(sent().at(-1))})`);
    await channel(b.id, 'turn');

    /* ── F 控件 ── */
    await bench(a); await type(at.bench, '订房填表'); await send(at.bench); await open();
    const win = `[...document.querySelectorAll('.ask-modal')].at(-1)`, put = (selector, value) => ev(`(n => { n.value = ${q(value)}; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })(${win}.querySelector(${q(selector)}))`);
    const drawn = await ev(`(m => [m.querySelector('input[inputmode=numeric]')?.value, m.querySelector('input[type=date]')?.type, m.querySelectorAll('.ask-pick-row').length, m.querySelectorAll('textarea').length, m.querySelector('.ask-submit').disabled])(${win})`);
    ok(q(drawn) === q(['3', 'date', 20, 0, true]), `F1 数字(带默认值)、日期、20 项的列表,没有大文字框(got ${q(drawn)})`);
    await put('input[type=date]', '2026-03-04'); await put('input[type=search]', 'town 17');
    const left = await ev(`[...${win}.querySelectorAll('.ask-pick-row')].filter(row => row.offsetParent).map(row => row.textContent)`);
    ok(q(left) === q(['Town 17']), `F2 搜索后屏上只剩对得上的(got ${q(left)})`);
    // P 段换过的 fetch 还在:每一次回答都先说「有受保护的内容」,照 C4 那样再点一次。
    const hand = async () => { await press('.ask-submit'); await until(`document.querySelector('.ask-direct-protected button') ? 1 : null`); return press('.ask-direct-protected button'); };
    await press('.ask-pick-row:not([hidden]) input'); ok(await hand(), 'F3 交出前三格');
    ok(await eventually(() => ev(`${win}?.querySelector('input[role=switch]')?.checked === true`)), 'F4 第二扇窗口是开关,站在服务给的默认值上');
    await press('input[role=switch]'); await hand(); ok(await gone(), 'F5 交出去,窗口关上'); await channel(a.id, 'turn');
    ok(q(sent().at(-1)) === q({ action: 'accept', content: { count: 3, day: '2026-03-04', city: 'Town 17', keep: false } }), `F6 服务收到的类型都对(got ${q(sent().at(-1))})`);

    ok(p.fx.exceptions.length === 0, `T9 页面没有报错(got ${q(p.fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'unexpected: ' + (error && error.stack || error)); }
  finally { await p?.close(); await server?.close(); }
  runner.done({ exit: true });
})();
