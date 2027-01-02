#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 一句话在路上的时候,人已经走开了(155 §3.2 第 4 条)。话、附件、话的下场,都跟着它写给的那条线程,不看屏幕上此刻是谁。
//   F 工作台:没收下 → 回到那条线程的草稿(人在别的线程、在管家视角、又接着写了,都一样);收下了 → 那条的草稿里没有它,也不画到别的线程里。
//   K 右栏:甲那句还在路上,乙这句照发;甲没收下,话在甲的框里;收下时接着写的半句留着。
//   B 按钮替他说的话(重试)不当成对问题的回答。
//   V 受保护图片:工作台开着别的线程,右栏照样能带图;准备图片时换了线程,图和话不去别的线程。
//   J 没人动手时右栏自己跟着事情走(对照);选着文件、写着字时不走,管家刚开了一条新线程也不走;按选项答完之后不再占着。
//   S 话还在等的时候按停止、连不上服务、新线程没建成:话都回来,说的也是实情。
// 判定行:`THREAD SAY IN FLIGHT E2E: ALL PASS`。
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { createRunner } = require('./lib/harness');
const { startTwoViews } = require('./lib/two-views-page');
const runner = createRunner('THREAD SAY IN FLIGHT');
const { ok } = runner;

// 一张真的 PNG(灰底),给受保护图片用。
function png(width, height) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = bytes => { let c = 0xffffffff; for (const x of bytes) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const size = Buffer.alloc(4), sum = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body)); return Buffer.concat([size, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((width * 3 + 1) * height, 200); for (let y = 0; y < height; y++) raw[y * (width * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// 页面这头扣住 /api/chat/say 的回包:__hold 在的时候,服务端已经答了,页面还没收到。
const HOLD = `(() => { const real = window.fetch; window.__says = []; window.__hold = null; window.__before = null; window.__fake = null;
  window.fetch = async (u, o) => { const say = String(u).includes('/api/chat/say'), fake = window.__fake && await window.__fake(String(u), o || {}); if (fake) return fake; if (say && window.__before) await window.__before();
    const r = await real(u, o); if (say) { window.__says.push({ body: JSON.parse(o.body), status: r.status }); if (window.__hold) await window.__hold; } return r; }; return true; })()`;
// 没有装图片组件:准备图片的三个接口由页面这头如实演,其余都是真的。
const IMAGES = b64 => `(async () => { const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(n => n.toString(16).padStart(2, '0')).join(''), enc = s => new TextEncoder().encode(s);
  const bytes = Uint8Array.from(atob('${b64}'), c => c.charCodeAt(0)), payloadHash = await hex(bytes), regionsHash = await hex(enc('null')), made = new Map(), real = window.fetch; let n = 1;
  window.state.config.privacyModeV1 = 'basic'; window.__sent = []; window.__prepared = 0; window.__holdImage = null;
  window.fetch = async (u, o = {}) => { const s = String(u);
    if (s.includes('/api/media/images/prepare')) { window.__prepared++; if (window.__holdImage) await window.__holdImage; const id = String(n++).padStart(32, '0');
      const manifest = { sourceHash: 'a'.repeat(64), transformHash: 'b'.repeat(64), sourceRevision: 'r1', width: 200, height: 120, payloadHash, regionsHash, mime: 'image/png', name: 'protected.png', bytes: bytes.length, expiresAt: Date.now() + 600000 };
      made.set(id, manifest); return Response.json({ id, reference: 'https://ruyi.invalid/protected-image/' + id, manifest }); }
    const m = /images\\/([a-f0-9]{32})\\/preview/.exec(s);
    if (m) return new Response(bytes, { headers: { 'content-type': 'image/png', 'x-ruyi-payload-sha256': payloadHash, 'x-ruyi-manifest-sha256': await hex(enc(JSON.stringify(made.get(m[1])))) } });
    if (s.includes('/api/media/images/')) return Response.json({ ok: true });
    if (s.includes('/api/chat/say')) { const b = JSON.parse(o.body); window.__sent.push({ to: b.sessionId, message: b.message, images: b.attachments.map(x => x.protectedImage && x.protectedImage.sessionId) }); return Response.json({ ok: true, channel: 'turn' }); }
    return real(u, o); }; return true; })()`;

(async () => {
  let p = null, openNow = null, made = '';
  try {
    p = await startTwoViews({ ok, prefix: 'ruyi-say-flight-', follow: false, config: { newLook: false, stewardPollMs: 5000 }, beforeServe: f => { for (const name of ['图.png', '图2.png']) fs.writeFileSync(path.join(f.root, name), png(200, 120)); },
      // 管家照吩咐开一条新线程:等 openNow 放行才开。
      async provider(c) {
        const at = c.messages.findLastIndex(m => m.role === 'user'), said = JSON.stringify(c.messages[at]?.content || ''), tools = c.messages.slice(at + 1).filter(m => m.role === 'tool');
        if (!said.includes('OPEN_ONE')) return false;
        if (!tools.length && !made) { await new Promise(go => { openNow = go; }); c.toolCall('steward_thread_new', { title: '新开的线程', brief: { userText: '问我一件事' } }); return true; }
        if (tools.length) made = JSON.parse(tools[0].content).sessionId || made;
        c.text(JSON.stringify({ say: '已交办。', why: '', actions: [], acts: [] })); c.stop(); return true;
      } });
    const { fx, a, b, held, at, ev, until, eventually, channel, said, bench, column, type, pick, send, clear, holds, note, toasts, elsewhere, stale, sleep } = p, q = JSON.stringify;
    const zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`);
    // 扣住回包,做 act,等服务端答完;返回放行
    const inFlight = async act => { await ev(`(window.__says.length = 0, window.__hold = new Promise(go => { window.__go = () => { window.__hold = null; go(); }; }), true)`); await act(); await until('window.__says.length ? 1 : null'); return () => ev('(window.__go(), true)'); };
    const running = async (thread, word) => { await elsewhere(thread, word); await eventually(() => held.has(word)); await channel(thread.id, 'steer'); return async () => { held.get(word)(); await channel(thread.id, 'turn'); }; };
    const told = text => eventually(async () => (await toasts()).some(t => t.includes(text)), 100);
    let good, now, go;

    /* ── F 工作台 ── */
    await bench(a); await ev(HOLD);
    await elsewhere(a, '做一件要批准的事'); await channel(a.id, 'permission'); await p.closeDialogs();
    await pick(at.bench, '说明.txt'); await type(at.bench, '这句没收下'); await holds(at.bench, '这句没收下', ['说明.txt']);
    go = await inFlight(stale); await bench(b); await type(at.bench, '写给乙的'); await go();
    const named = await told(zh['chat.notSentElsewhere'].split('{{')[0] + a.title);
    [good, now] = await holds(at.bench, '写给乙的');
    ok(good && named, `F1 人在乙,甲那句没收下:乙的框没动,提示里说得出是哪条(got ${q([now, await toasts()])})`);
    await bench(a); [good, now] = await holds(at.bench, '这句没收下', ['说明.txt']);
    ok(good, `F1b 回到甲:话和附件都在(got ${q(now)})`);
    await clear(at.bench);
    await type(at.bench, '第一句没收下'); go = await inFlight(stale); await type(at.bench, '接着写的'); await go();
    [good, now] = await holds(at.bench, '第一句没收下\n接着写的');
    ok(good, `F2 在路上时又接着写:没收下的排在前面,后写的留着(got ${q(now)})`);
    await type(at.bench, '在工作台里说的'); go = await inFlight(stale); await column(a); await go();
    [good, now] = await holds(at.column, '在工作台里说的');
    ok(good, `F3 人在管家视角看着同一条:没收下的话出现在右栏的框里(got ${q(now)})`);
    await bench(a); [good, now] = await holds(at.bench, '在工作台里说的');
    ok(good, `F3b 回到工作台,它还在(got ${q(now)})`);
    await clear(at.bench); await p.deny(a);

    await bench(b); await bench(a);
    let done = await running(a, '慢-f4');
    const long = '长'.repeat(33000); await type(at.bench, long); await stale();
    const words = await told('32000'); [good, now] = await holds(at.bench, long);
    ok(good && words, `F4 中途插的话太长:说得出上限,话还在框里(got ${now.text.length} 个字,${q((await toasts()).map(x => x.slice(0, 80)))})`);
    await type(at.bench, '给甲的插话'); go = await inFlight(stale); await bench(b); await go(); await sleep(300);
    const steered = await eventually(async () => await ev(`localStorage.getItem('wcw.drafts') || ''`).then(d => !d.includes('给甲的插话')), 60);
    ok(steered && !await ev(`document.getElementById('messages').textContent.includes('给甲的插话')`), 'F5 以为它空着、其实进了在跑的回合,人又走开了:不画到乙里,甲的草稿里也没有了');
    await bench(a); await until(`window.state.sessionRelay?.channel === 'steer' ? 1 : null`);
    await type(at.bench, '只说一次'); await pick(at.bench, '第二份.txt'); await holds(at.bench, '只说一次', ['第二份.txt']);
    go = await inFlight(() => send(at.bench)); await bench(b); await go(); await sleep(300); await bench(a);
    [good, now] = await holds(at.bench, '');
    await done(); const once = await said(a.id, '只说一次');
    ok(good && once.length === 1 && once[0].attachments?.[0]?.name === '第二份.txt' && (await said(a.id, '给甲的插话')).length === 1, `F6 插话收下了,人走开又回来:话和附件不再是草稿,线程里只有一份(got ${q([now, once.length])})`);

    // 先问的时候它空着,真要开回合时它在等批准了。
    await bench(b); await bench(a); await type(at.bench, '两步之间变了'); await pick(at.bench, '说明.txt'); await holds(at.bench, '两步之间变了', ['说明.txt']);
    await ev(`(window.__says.length = 0, window.state.sessionRelay = { sessionId: '${a.id}', channel: 'steer', live: true }, window.__before = async () => { if (window.__says.length === 1) { window.__waiting = 1; await new Promise(go => { window.__goOn = go; }); } }, document.getElementById('sendBtn').click(), true)`);
    await until('window.__waiting ? 1 : null'); await elsewhere(a, '做一件要批准的事'); await channel(a.id, 'permission');
    await ev('(window.__before = null, window.__goOn(), true)');
    [good, now] = await holds(at.bench, '两步之间变了', ['说明.txt']);
    ok(good && q(await ev('window.__says.map(s => s.body.whenIdle)')) === q(['tell', 'stream']), `F7 第一问空着、第二问没收下:话和附件都回来(got ${q(now)})`);
    await p.closeDialogs(); await clear(at.bench);

    /* ── K 右栏(甲还在等批准) ── */
    await column(a); await type(at.column, '给甲的一句'); go = await inFlight(() => send(at.column));
    await column(b); await type(at.column, '给乙的一句'); await send(at.column);
    ok(Boolean(await eventually(async () => (await said(b.id, '给乙的一句')).length)), 'K1 甲那句还在路上,乙这句照发');
    await go(); [good, now] = await holds(at.column, '');
    ok(good && await told(a.title) && await eventually(async () => await note() === zh['stewardShell.drawer.sent'], 60), `K2 甲没收下:提示里说的是甲;乙这边只说乙的,框清空了(got ${q([now, await toasts(), await note()])})`);
    await column(a); [good, now] = await holds(at.column, '给甲的一句');
    ok(good, `K3 话在甲的框里(got ${q(now)})`);
    await p.deny(a); await type(at.column, '先说一句'); go = await inFlight(() => send(at.column)); await type(at.column, '先说一句,再补半句'); await go();
    [good, now] = await holds(at.column, ',再补半句');
    ok(good && Boolean(await eventually(async () => (await said(a.id, '先说一句')).length === 1)), `K4 收下时又接着写了:框里只剩接着写的(got ${q(now)})`);
    await channel(a.id, 'turn'); await clear(at.column);

    /* ── B 按钮替他说的话 ── */
    await bench(a); await until(`document.querySelector('#messages .message.user [data-act="retry"]') ? 1 : null`);
    await elsewhere(a, '问我一件事'); await channel(a.id, 'answer'); await p.closeDialogs(); await ev(`(window.__says.length = 0, window.state.sessionRelay = null, document.querySelector('#messages .message.user [data-act="retry"]').click(), true)`);
    ok(await told(zh['error.code.threadWaitsAnswer']) && (await p.read(a.id)).relay?.channel === 'answer', `B1 「重试」不是对那道题的回答:没有发,题还等着(got ${q(await toasts())})`);
    await p.answer(a);

    /* ── S 停止、断线、没建成 ── */
    const places = n => fx.request('POST', '/api/config', { stewardMaxParallelThreads: n }); await places(1);
    await bench(b); await bench(a); done = await running(b, '慢-s'); await elsewhere(a, '排着的一句'); await channel(a.id, 'queued');   // 只许一条在跑:甲在排队,话要等
    await ev(`(document.querySelectorAll('#toastTray .toast').forEach(n => n.remove()), true)`);
    await type(at.bench, '按了停止的一句'); await stale(); await until(`window.state.streaming ? 1 : null`); await ev(`document.getElementById('sendBtn').click(), true`);
    [good, now] = await holds(at.bench, '按了停止的一句');
    ok(good && (await toasts()).includes(zh['chat.notSent']), `S1 话还在等就按了停止:话回到框里(got ${q([now, await toasts()])})`);
    await done(); await channel(a.id, 'turn');
    ok(!(await said(a.id, '按了停止的一句')).length && (await said(a.id, '排着的一句')).length === 1, 'S1b 轮到它之后,撤回的那句也没有进线程'); await clear(at.bench);
    // 服务端已经收下、回合还在等位:这时停,话带着「已停止」留在线程里 —— 换条线程回来、刷新之后都在。
    done = await running(b, '慢-q'); await type(at.bench, '等位时停的'); await send(at.bench);
    const waits = await eventually(async () => (await p.read(a.id)).accepted?.[0]?.text === '等位时停的'); await until(`document.getElementById('promptInput').value === '' ? 1 : null`); await send(at.bench);
    const stoppedRow = await eventually(async () => { const all = (await p.read(a.id)).session.messages, at = all.findIndex(m => m.content === '等位时停的'); return at >= 0 && all[at + 1]?.source === 'aborted' ? all : null; });
    ok(waits && Boolean(stoppedRow) && (await said(a.id, '等位时停的')).length === 1, `S1c 收下了、在等位时停:话在线程里,记着已停止(got ${q([waits, Boolean(stoppedRow)])})`);
    await done(); await p.reload(); await bench(a); [good, now] = await holds(at.bench, '');
    ok(good && await until(`document.getElementById('messages').textContent.includes('等位时停的') ? 1 : null`) && (await said(a.id, '等位时停的')).length === 1, `S1d 刷新之后:还在线程里,只有一份,框里没有(got ${q(now)})`);
    // 服务端收下了、在等位的时候刷新:它不是草稿,也不丢;轮到它之后线程里只有一份,本机那份才放手。
    const flying = () => ev(`JSON.parse(localStorage.getItem('wcw.flight') || '{}')['${a.id}']?.map(row => row.text) || []`);
    done = await running(b, '慢-r'); await type(at.bench, '刷新时在等的'); await send(at.bench); await eventually(async () => (await p.read(a.id)).accepted?.[0]?.text === '刷新时在等的');
    await p.reload(); await bench(a); [good, now] = await holds(at.bench, ''); const onTheWay = await flying(); await done(); await channel(a.id, 'turn');
    ok(good && q(onTheWay) === q(['刷新时在等的']) && (await said(a.id, '刷新时在等的')).length === 1 && Boolean(await eventually(async () => !(await flying()).length)) && (await holds(at.bench, ''))[0], `S1e 等位时刷新:一句不少也不多(got ${q([now, onTheWay, await flying()])})`);

    // 服务突然没了,再开起来。话只在它的内存里:回到框里,附件也在;话已经写进线程:不再回来。
    const checking = () => eventually(async () => (await toasts()).includes(zh['chat.sentChecking']), 300), calm = () => ev(`(document.querySelectorAll('#toastTray .toast').forEach(n => n.remove()), true)`);
    await running(b, '慢-k'); await calm(); await type(at.bench, '服务没了之前说的'); await pick(at.bench, '说明.txt'); await holds(at.bench, '服务没了之前说的', ['说明.txt']); await send(at.bench);
    ok(Boolean(await eventually(async () => (await p.read(a.id)).accepted?.[0]?.text === '服务没了之前说的')), 'S2 对照:服务端收下了,在等位');
    const queued = await p.read(a.id), flight = await ev(`JSON.parse(localStorage.getItem('wcw.flight') || '{}')['${a.id}']?.find(row => row.text === '服务没了之前说的')`);
    ok(flight?.key && flight.files[0]?.id && queued.sendId === flight.key && queued.accepted?.[0]?.fileIds?.[0] === flight.files[0].id, 'S2 等位时能核对发送编号和附件编号');
    let said1; ok(await fx.restart(async () => { said1 = await checking(); }) && Boolean(said1), `S2a 连不上服务:说的是「不知道,连上以后会自己核对」(got ${q(await toasts())})`);
    now = null; good = await eventually(async () => { [good, now] = await holds(at.bench, '服务没了之前说的', ['说明.txt']); return good; }, 6);
    ok(Boolean(good) && !(await said(a.id, '服务没了之前说的')).length && !(await flying()).length && (await toasts()).includes(zh['chat.broughtBack']), `S2b 连上以后:话和附件都回来了,没有重复(got ${q([now, await flying(), await toasts()])})`);
    await clear(at.bench); await calm(); await channel(b.id, 'turn'); await type(at.bench, '慢-w'); await send(at.bench); await eventually(async () => (await said(a.id, '慢-w')).length === 1);
    ok(await fx.restart(checking) && Boolean(await eventually(async () => !(await flying()).length, 400)) && (await holds(at.bench, ''))[0] && (await said(a.id, '慢-w')).length === 1, `S2c 已经写进线程的那句:只在线程里,框里没有(got ${q([await flying(), (await holds(at.bench, ''))[1]])})`);
    await channel(a.id, 'turn'); await places(3); await p.reload(); await bench(a); await ev(HOLD);
    // 发出去、还没有回音的时候刷新:框里早空了,话还在本机。
    await type(at.bench, '刷新前说的'); await ev(`(window.__fake = u => u.includes('/api/chat/say') ? new Promise(() => {}) : null, true)`); await stale(); await holds(at.bench, ''); await type(at.bench, '接着写的');
    await p.reload(); await bench(a); [good, now] = await holds(at.bench, '刷新前说的\n接着写的'); ok(good, `S2b 没等到回音就刷新:话回到框里(got ${q(now)})`);
    await clear(at.bench); await ev(HOLD);
    await ev(`(window.__fake = async (u, o) => u.endsWith('/api/sessions') && o.method === 'POST' ? Response.json({ ok: false, error: { code: 'api.request_failed', params: {}, message: 'x' } }, { status: 500 }) : null, document.getElementById('newSessionBtn').click(), true)`);
    await sleep(500); await ev('(window.__fake = null, true)');
    await elsewhere(a, '做一件要批准的事'); await channel(a.id, 'permission'); await p.closeDialogs();
    await type(at.bench, '没建成之后说的'); go = await inFlight(stale); await type(at.bench, '接着写'); await go(); [good, now] = await holds(at.bench, '没建成之后说的\n接着写');
    await type(at.bench, now.text + ','); await column(a); const there = (await holds(at.column, '没建成之后说的\n接着写,'))[0];
    ok(good && there, `S3 新线程没建成,之后在旧线程里没收下的话:一句不少,右栏里也是同一份(got ${q(now)})`);
    await clear(at.column); await p.deny(a);

    /* ── J 右栏自己换线程 ── */
    const shown = () => ev(`document.getElementById('stewardDrawer').dataset.sessionId || ''`), answer = p.answer;
    // 没人点过哪条:右栏自己挑一条。另一条来问人时,它走不走?
    const fresh = async () => { await p.reload(); await fx.setLens('steward'); await until(`document.getElementById('stewardDrawer').dataset.sessionId ? 1 : null`, 400); const first = await shown(); return first === a.id ? [a, b] : [b, a]; };
    const asks = async thread => { await elsewhere(thread, '问我一件事'); await channel(thread.id, 'answer'); };
    let [mine, other] = await fresh(); await asks(other);
    ok(Boolean(await until(`document.getElementById('stewardDrawer').dataset.sessionId === '${other.id}' ? 1 : null`, 600)), 'J0 对照:没人动手时,右栏自己去了来问人的那条');
    await answer(other);
    const stays = async () => { for (let i = 0; i < 160; i++) { if (await shown() !== mine.id) return false; await sleep(50); } return true; };   // 8 秒 = 一轮半轮询
    [mine, other] = await fresh();
    await ev(`(() => { document.getElementById('stewardDrawerFile').click = () => {}; const n = document.getElementById('stewardDrawerAttachBtn'); n.focus(); n.click(); return true; })()`);   // 系统的选文件窗开着
    await asks(other); const kept = await stays(); await pick(at.column, '说明.txt'); [good, now] = await holds(at.column, '', ['说明.txt']);
    ok(kept && good && await shown() === mine.id, `J1 正在选文件:右栏不走,选中的归这一条(got ${q([kept, now])})`);
    await answer(other); await clear(at.column);
    [mine, other] = await fresh();
    await ev(`document.getElementById('stewardDrawerInput').focus(), true`); await fx.cdp.send('Input.insertText', { text: '前半句' });
    await asks(other); const still = await stays(); await fx.cdp.send('Input.insertText', { text: '后半句' }); [good, now] = await holds(at.column, '前半句后半句');
    ok(still && good && (await p.read(other.id)).relay?.channel === 'answer', `J2 正在写:右栏不走,后半句没有变成别的线程那道题的回答(got ${q([still, now])})`);
    await answer(other); await clear(at.column);
    // 右栏的答题框里写了半个字,却按了选项:题答完了,那半个字不再占着右栏。
    [mine, other] = await fresh(); await asks(mine); await column(mine); await until(`document.querySelector('#stewardDrawerAskOptions button') ? 1 : null`);
    await ev(`document.getElementById('stewardDrawerAskInput').focus(), true`); await fx.cdp.send('Input.insertText', { text: '走' });
    await ev(`(document.querySelector('#stewardDrawerAskOptions button').click(), document.activeElement.blur(), true)`); await channel(mine.id, 'turn'); await until(`document.getElementById('stewardDrawerAsk').hidden ? 1 : null`);
    ok(await ev(`document.getElementById('stewardDrawerAskInput').value === ''`), 'J3 按选项答完:答题框里剩下的半个字清掉了,不会留给下一道题');
    // 人正给甲写着字,管家这一轮开了一条新线程,新线程一上来就问话。
    await fresh(); await ev(`(() => { const i = document.getElementById('stewardComposerInput'); i.value = 'OPEN_ONE 开一条线程'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('stewardComposerSend').click(); return true; })()`);
    await eventually(() => openNow, 600); await column(a); await ev(`document.getElementById('stewardDrawerInput').focus(), true`); await fx.cdp.send('Input.insertText', { text: '甲那份报告' });
    openNow(); await eventually(() => made, 400); await channel(made, 'answer'); mine = a; const steady = await stays();
    await fx.cdp.send('Input.insertText', { text: ',可以,继续' }); [good, now] = await holds(at.column, '甲那份报告,可以,继续');
    ok(Boolean(made) && steady && good && (await p.read(made)).relay?.channel === 'answer', `J4 管家开了新线程:右栏不跟过去,后半句没有变成新线程那道题的回答(got ${q([Boolean(made), steady, now])})`);
    ok(Boolean(await until(`document.querySelector('#stewardFeed')?.textContent.includes('已交办') || document.getElementById('stewardShell').textContent.includes('已交办') ? 1 : null`)), 'J4b 管家的话照样在,线程从卡片上打开'); await clear(at.column);

    /* ── V 受保护图片(接口由页面演,放在最后) ── */
    await bench(a); await ev(IMAGES(png(200, 120).toString('base64')));
    const sent = async text => (await ev('window.__sent')).filter(x => x.message === text);
    const ready = () => eventually(async () => ev(`document.querySelectorAll('#stewardDrawerAttachTray .attachment-pill').length === 1 && !document.querySelector('#stewardDrawerAttachTray .uploading')`), 300);
    await column(b); await pick(at.column, '图2.png'); await ready(); await type(at.column, '看乙的图'); await send(at.column);
    const picture = await eventually(async () => (await sent('看乙的图'))[0], 160);
    ok(picture?.to === b.id && q(picture.images) === q([b.id]), `V1 工作台开着甲,右栏给乙带图(got ${q([picture, await note(), await toasts()])})`);
    await column(a); await pick(at.column, '图.png'); await ready(); await type(at.column, '只给甲看的图和话');
    await ev(`(window.state.attachments.forEach(r => { r.protectedImage.expiresAt = 0; }), window.__prepared = 0, window.__holdImage = new Promise(go => { window.__goImage = () => { window.__holdImage = null; go(); }; }), true)`);
    await send(at.column); await until('window.__prepared ? 1 : null'); await column(b); await ev('(window.__goImage(), true)');
    ok(await told(a.title), `V2 准备图片时换到了乙:提示说的是甲(got ${q(await toasts())})`);
    ok(!(await sent('只给甲看的图和话')).length && (await holds(at.column, ''))[0], 'V3 图和话都没有去乙');
    await column(a); [good, now] = await holds(at.column, '只给甲看的图和话', ['图.png']);
    ok(good, `V4 都还在甲(got ${q(now)})`);
    ok(fx.exceptions.length === 0, `T9 页面没有报错(got ${q(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'fixture failure: ' + (error.stack || error)); }
  finally { if (p) await p.close(); }
  runner.done({ exit: true });
})();
