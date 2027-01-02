#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 155 §3.1(附录 F20 / F10 / F19 / F17 与「换文件夹」):管家视角里的命令作用在【屏幕上】那条线程。真浏览器。
//   现场:工作台里「看不见的那条」正在跑;切到管家视角,右栏开着「眼前这条」(已收工,回答以一张图开头,写过一个文件)。
//   V1 右栏那条的回答:图画出来了(修前是空白小方块 / 一条链接);读会话用 view=transcript(不再带发给模型的历史)。
//   V2 命令面板「停止 / 压缩 / 导出」都落到右栏那条;看不见的那条照跑。换引擎那一组改的是中栏那条，这个视角里不列。
//   V3 右栏没有线程时:同样三条命令与 Esc 只说一句,什么都不做 —— 一个停止请求都不发,看不见的那条照跑。
//   V4 「看改动」在右栏里打开那条线程的「改动」页,列着它写的那个文件;不离开管家视角。
//   V5 工作台视角照旧:命令面板的「停止」停的是中栏那条。
//   V6 换工作文件夹:旧文件夹里有 HyperLink 作品时页面说它们留在那边;没有就不说。
// 判定行:`STEWARD VISIBLE THREAD BROWSER E2E: ALL PASS`。
const crypto = require('crypto'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const runner = createRunner('STEWARD VISIBLE THREAD BROWSER');
const { ok } = runner;

function png(w, h) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4), end = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); end.writeUInt32BE(crc(body)); return Buffer.concat([len, body, end]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const rows = Buffer.concat(Array.from({ length: h }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 120)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  const ids = {};
  let fx = null, folder = '', other = '';
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-visible-', width: 1440, height: 900, config: { newLook: false, permissionMode: 'auto', stewardThreadBriefV1: false, uiMode: 'pro' },
      beforeServe(f) {
        folder = path.join(f.root, 'shown'); other = path.join(f.root, 'moved-to');
        for (const dir of [folder, other]) fs.mkdirSync(dir);
        fs.writeFileSync(path.join(folder, 'walk.png'), png(120, 80)); fs.writeFileSync(path.join(folder, 'stand.png'), png(90, 60));
        const file = path.join(f.home, 'config.json'), config = JSON.parse(fs.readFileSync(file, 'utf8'));
        config.workspaces = [f.work, folder, other].map(dir => ({ path: dir, read: true, write: true, execute: true }));
        fs.writeFileSync(file, JSON.stringify(config));
      },
      async provider(c) {
        const last = JSON.stringify([...c.messages].reverse().find(m => m.role === 'user')?.content || '');
        if (/LONG/.test(last)) { for (let i = 0; i < 1200; i++) { c.text('字'); await sleep(100); } return c.stop(); }
        if (/PICTURE/.test(last) && !c.answered) return c.toolCall('file_write', { path: 'notes.md', content: '# 走路\n' });
        if (/STAND/.test(last)) { c.text('![站着](stand.png)\n\n站着的动作也好了。'); return c.stop(); }
        c.text(/PICTURE/.test(last) ? '![走路](walk.png)\n\n走路动作做好了，脚不打滑。' : '好。');
        c.stop();
      },
      async prepare(f) {
        for (const [key, title, cwd] of [['hidden', '看不见的那条', f.work], ['other', '另一条', folder], ['shown', '眼前这条', folder]]) {
          ids[key] = (await f.request('POST', '/api/sessions', { title, cwd })).json?.session?.id;
        }
        await f.request('POST', '/api/chat/stream', { sessionId: ids.other, message: 'STAND 站着', cwd: folder }, 60000);
        await f.request('POST', '/api/chat/stream', { sessionId: ids.shown, message: 'PICTURE 做一个走路动作', cwd: folder }, 60000);
        ok(Boolean(ids.hidden && ids.shown) && fs.existsSync(path.join(folder, 'notes.md')), 'V0 两条线程；右栏那条跑过一回合、写了一个文件');
      },
    });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n);
    const running = async () => (await fx.request('GET', `/api/sessions/${ids.hidden}?view=live`)).json?.resumable?.live === true;
    // 每一发请求都记下来:命令落到谁头上,只看它发出去的 sessionId。
    await ev(`(() => { window.__calls = []; const real = window.fetch; window.fetch = (url, opts = {}) => { let body = null; try { body = JSON.parse(opts.body); } catch { /* none */ } window.__calls.push({ url: String(url), method: opts.method || 'GET', body }); if (window.__offline && /preview/.test(String(url))) return Promise.reject(new TypeError('Failed to fetch')); return real(url, opts); }; return true; })()`);
    const calls = async part => (await ev('window.__calls')).filter(call => call.url.includes(part));
    const clear = () => ev('(window.__calls = [], [...document.querySelectorAll("#toastTray .toast")].forEach(n => n.remove()), true)');
    const toasted = text => until(`[...document.querySelectorAll('#toastTray .toast')].some(n => n.textContent.includes(${JSON.stringify(text)})) ? 1 : null`, 150);
    const zh = await ev(`(async () => (await fetch('/locales/zh-CN.json')).json())()`);
    const openPalette = () => ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true })), true`);
    const engineRows = () => ev(`[...document.querySelectorAll('#paletteList .p-label')].filter(n => n.textContent.startsWith(${JSON.stringify(zh['palette.useHere'].split('{{')[0])})).length`);
    const palette = async label => {
      await openPalette();
      const row = `[...document.querySelectorAll('#paletteList .palette-item')].find(n => n.querySelector('.p-label')?.textContent === ${JSON.stringify(label)})`;
      ok(Boolean(await until(`${row} ? 1 : null`)), `  命令面板里有「${label}」`);
      await ev(`${row}.click(), true`);
    };

    // 工作台里让「看不见的那条」跑起来(由页面自己发起,页面手里握着它的流)。
    await fx.setLens('classic');
    await until(`document.querySelector('#railList [data-session-id="${ids.hidden}"] .steward-board-thread-title') ? 1 : null`);
    await ev(`document.querySelector('#railList [data-session-id="${ids.hidden}"] .steward-board-thread-title').click(), true`);
    await until(`window.state.currentSession?.id === '${ids.hidden}' ? 1 : null`);
    await ev(`(() => { const i = document.getElementById('promptInput'); i.focus(); i.value = 'LONG 一直写'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('sendBtn').click(); return true; })()`);
    // 页面先画「在跑」，服务端那边随后才登记上
    let live = false; if (await until(`window.state.streaming ? 1 : null`)) for (let i = 0; i < 100 && !(live = await running()); i++) await sleep(50);
    ok(live, 'V0b 工作台那条在跑');

    /* ── V1 图与读法 ── */
    await clear();
    ok(Boolean(await fx.setLens('steward')), 'V1.0 切到管家视角');
    const focusShown = () => ev(`document.dispatchEvent(new CustomEvent('steward:focus-thread', { detail: { sessionId: '${ids.shown}' } })), true`);
    // 另一条线程头一次打开时正好断网:留一句话;网络回来再点开它,图补上(不会一直停在那句话上)。
    const focusOther = () => ev(`document.dispatchEvent(new CustomEvent('steward:focus-thread', { detail: { sessionId: '${ids.other}' } })), true`);
    await ev('(window.__offline = true)');
    await focusOther();
    ok(Boolean(await until(`document.getElementById('stewardDrawerTitle').textContent.trim() === '另一条' && document.querySelector('#stewardDrawerLastSayText .chat-image-note') ? 1 : null`)), 'V1.0a 图取不到时留一句话,不是空白小方块');
    await ev('(window.__offline = false, true)');
    await focusOther();
    ok(Boolean(await until(`document.querySelector('#stewardDrawerLastSayText img')?.naturalWidth === 90 ? 1 : null`)), 'V1.0b 网络回来再点开这条线程,图补上了');
    await focusShown();
    const picture = await until(`(() => { const i = document.querySelector('#stewardDrawerLastSayText img'); return i && i.naturalWidth === 120 ? { w: i.naturalWidth, alt: i.alt, text: document.getElementById('stewardDrawerLastSayText').textContent.trim() } : null; })()`);
    const drawn = await ev(`document.getElementById('stewardDrawerLastSayText').innerHTML.slice(0, 200)`);
    ok(picture && picture.w === 120 && picture.alt === '走路', `V1.1 回答开头的图画在右栏里(got ${JSON.stringify(picture || drawn)})`);
    ok(picture && /走路动作做好了/.test(picture.text), 'V1.2 图后面那句话也在');
    if (process.env.VISIBLE_THREAD_OUT) fs.writeFileSync(path.join(process.env.VISIBLE_THREAD_OUT, 'drawer.png'), await fx.screenshot());
    const reads = (await calls(`/api/sessions/${ids.shown}`)).filter(call => call.method === 'GET');
    ok(reads.length > 0 && reads.every(call => call.url.includes('view=transcript')), `V1.3 右栏读会话用 view=transcript(got ${JSON.stringify(reads.map(call => call.url))})`);
    ok(await ev(`document.getElementById('stewardDrawerTitle').textContent.trim() === '眼前这条'`), 'V1.4 标题照旧');

    /* ── V2 有线程在屏幕上 ── */
    await clear(); await palette(zh['palette.stopCurrentTurn']);
    await until(`window.__calls.some(c => c.url.includes('/api/stop')) ? 1 : null`);
    let stops = await calls('/api/stop');
    ok(stops.length === 1 && stops[0].body.sessionId === ids.shown && await running(), `V2.1 「停止」问的是右栏那条,看不见的那条照跑(got ${JSON.stringify(stops.map(c => c.body))})`);
    await clear(); await palette(zh['palette.compactContext']);
    await until(`window.__calls.some(c => c.url.includes('/compact')) ? 1 : null`);
    const compacts = await calls('/compact');
    ok(compacts.length === 1 && compacts[0].body.sessionId === ids.shown && compacts[0].url.includes('/api/provider/compact'), `V2.2 「压缩」压的是右栏那条(got ${JSON.stringify(compacts.map(c => [c.url, c.body]))})`);
    ok(Boolean(await until(`document.querySelector('#toastTray .toast') ? 1 : null`)), 'V2.2b 压缩的结果说给用户听');
    await clear(); await palette(zh['palette.exportMarkdown']);
    ok(Boolean(await toasted(zh['privacy.export.saved'])), 'V2.3 「导出」成功 —— 看不见的那条正在变,不妨碍它');
    const exported = (await calls('/api/privacy/export')).filter(call => call.body?.kind === 'session');
    await openPalette(); await until(`document.querySelector('#paletteList .p-label') ? 1 : null`);
    ok(await engineRows() === 0, 'V2.5 管家视角的命令面板不列「这条线程改用 …」');
    await fx.escape();
    ok(exported.length === 1 && exported[0].body.sessionId === ids.shown, `V2.4 导出的是右栏那条(got ${JSON.stringify(exported.map(c => c.body.sessionId))})`);

    /* ── V3 屏幕上没有线程 ── */
    await fx.escape();
    ok(Boolean(await until(`document.getElementById('stewardDrawer').hidden ? 1 : null`)), 'V3.0 Esc 先收起右栏那条');
    // 收起之后焦点落在管家的输入框里,那里的 Esc 只是「退出这个框」;焦点不在任何输入框时,修前这一下停的是看不见的那条。
    for (const [name, act] of [['Esc', async () => { await ev('(document.activeElement?.blur(), true)'); await fx.escape(); }], ['停止', () => palette(zh['palette.stopCurrentTurn'])], ['压缩', () => palette(zh['palette.compactContext'])], ['导出', () => palette(zh['palette.exportMarkdown'])]]) {
      await clear(); await act();
      const told = await toasted(zh['toast.noVisibleThread'] || '屏幕上没有打开的线程');
      const sent = (await ev('window.__calls')).filter(call => /\/api\/stop|\/compact|\/api\/privacy\/export/.test(call.url));
      ok(Boolean(told) && sent.length === 0 && await running(), `V3 ${name}:屏幕上没有线程就说一句、什么都不做(说了=${Boolean(told)},发了 ${JSON.stringify(sent.map(c => [c.url, c.body?.sessionId]))})`);
    }

    /* ── V4 看改动 ── */
    await ev(`document.querySelector('#railList [data-session-id="${ids.shown}"] .steward-board-thread-title').click(), true`);
    await until(`document.getElementById('stewardDrawerTitle').textContent.trim() === '眼前这条' && !document.getElementById('stewardDrawer').hidden ? 1 : null`);
    await ev(`document.getElementById('stewardDrawerChangesBtn').click(), true`);
    // 3.2:「看改动」就在右栏里打开同一份「改动」面板,不再切到工作台(修前切视角,回来还得自己找原来那条)。
    const changes = await until(`(() => { const list = document.getElementById('stewardChangesList');
      return document.documentElement.getAttribute('data-shell-mode') === 'steward' && list.getBoundingClientRect().width > 0 && list.textContent.includes('notes.md') ? [...list.querySelectorAll('.change-name')].map(n => n.textContent) : null; })()`);
    ok(Boolean(changes), `V4 「看改动」停在那条线程的「改动」页,列着它写的文件,人还在管家视角(got ${JSON.stringify(changes)})`);
    ok(await ev(`document.querySelector('#stewardDrawerPages [aria-selected="true"]').dataset.page === 'changes' && getComputedStyle(document.getElementById('stewardDrawerLastSay')).display === 'none'`), 'V4b 页签跟着走,概览那几块让位');
    await focusOther();
    ok(Boolean(await until(`document.getElementById('stewardDrawerTitle').textContent.trim() === '另一条' && document.querySelector('#stewardDrawerPages [aria-selected="true"]').dataset.page === 'overview' ? 1 : null`)), 'V4c 换一条线程先看它的概览');
    // 「在工作台打开」:中栏换成这条;从那边回来,右栏还开着它(切视角不等于收起右栏,不许记成偏好)。
    await focusShown(); await until(`document.getElementById('stewardDrawerTitle').textContent.trim() === '眼前这条' ? 1 : null`);
    await ev(`document.getElementById('stewardDrawerClassicBtn').click(), true`);
    ok(Boolean(await until(`document.documentElement.getAttribute('data-shell-mode') === 'classic' && window.state.currentSession?.id === '${ids.shown}' ? 1 : null`)), 'V4d 「在工作台打开」:中栏就是这条线程');
    await fx.setLens('steward');
    ok(Boolean(await until(`!document.getElementById('stewardDrawer').hidden && document.getElementById('stewardDrawerTitle').textContent.trim() === '眼前这条' ? 1 : null`)),
      `V4e 从工作台回来,右栏还开着这条线程(got ${JSON.stringify(await ev(`localStorage.getItem('wcw.stewardSideCollapsed')`))})`);
    await fx.setLens('classic');

    /* ── V6 换文件夹 ── */
    const account = path.join(fx.home, 'hyperlink', crypto.createHash('sha256').update(fs.realpathSync.native(folder)).digest('hex'));
    fs.mkdirSync(account, { recursive: true }); fs.writeFileSync(path.join(account, 'a'.repeat(32) + '.json'), '{}');
    const move = async dir => {
      await clear();
      await ev(`document.getElementById('workspacePicker').click(), true`);
      await until(`document.querySelector('.wp-pop-input') ? 1 : null`);
      await ev(`(() => { const i = document.querySelector('.wp-pop-input'); i.focus(); i.value = ${JSON.stringify(dir)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await fx.enter();
      return until(`window.state.currentSession?.cwd === ${JSON.stringify(dir)} && document.querySelector('#toastTray .toast') ? 1 : null`);
    };
    ok(Boolean(await move(other)), 'V6.0 换到另一个文件夹');
    ok(Boolean(await toasted(folder)) && Boolean(await toasted('HyperLink')), `V6.1 页面说之前的作品留在旧文件夹(got ${JSON.stringify(await ev(`[...document.querySelectorAll('#toastTray .toast')].map(n => n.textContent)`))})`);
    ok(Boolean(await move(folder)), 'V6.2 换回来');
    await sleep(500);
    ok(!(await ev(`[...document.querySelectorAll('#toastTray .toast')].some(n => n.textContent.includes('HyperLink'))`)), 'V6.3 对照:那个文件夹里没有作品,就不说');

    /* ── V5 工作台视角照旧 ── */
    await ev(`document.querySelector('#railList [data-session-id="${ids.hidden}"] .steward-board-thread-title').click(), true`);
    await until(`window.state.currentSession?.id === '${ids.hidden}' && window.state.streaming ? 1 : null`);
    await openPalette(); await until(`document.querySelector('#paletteList .p-label') ? 1 : null`);
    ok(await engineRows() > 0, 'V5.0 工作台视角的命令面板照旧列「这条线程改用 …」');
    await fx.escape();
    await clear(); await palette(zh['palette.stopCurrentTurn']);
    let stopped = false;
    for (let i = 0; i < 60 && !stopped; i++) { stopped = !(await running()); if (!stopped) await sleep(150); }
    stops = await calls('/api/stop');
    ok(stopped && stops.length === 1 && stops[0].body.sessionId === ids.hidden, 'V5 工作台视角:「停止」停的是中栏那条');
    ok(fx.exceptions.length === 0, `V9 页面没有未捕获异常(got ${JSON.stringify(fx.exceptions)})`);
  } catch (error) {
    runner.fail('fatal: ' + (error && error.stack || error));
  } finally {
    if (fx) await fx.close();
  }
  runner.done({ exit: true });
})();
