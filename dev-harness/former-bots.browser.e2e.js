#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// 3.3 去掉了 QQ／飞书机器人。从 3.2 留下的数据目录起一次服务,看页面:
//   N 启动条说一次:几个连接、几条消息、文件在哪、密钥没删;两个视角里都真的画在屏上(机器人是管家的功能,那些人平时就在管家视角);
//     关掉以后刷新、重开都不再说。
//   O 旧的管家对话原样留着:从 QQ 发来的那句,连同是谁、从哪里说的(页面只画这一次到访,更早的本来就不画)。
//   F 两个文件一个字节都没动;设置页里没有机器人那一组。
// 判定行:`FORMER BOTS E2E: ALL PASS`。
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const runner = createRunner('FORMER BOTS');
const { ok } = runner, q = JSON.stringify;

(async () => {
  let fx = null, state = '', keys = '', before = [];
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-former-bots-', width: 1300, height: 900, config: { newLook: false, uiMode: 'pro' },
      beforeServe(f) {
        state = path.join(f.home, 'external-bots', 'state-v1.json'); keys = path.join(f.home, 'external-bot-credentials.json');
        fs.mkdirSync(path.dirname(state), { recursive: true }); fs.mkdirSync(path.join(f.home, 'sessions'), { recursive: true });
        fs.writeFileSync(state, JSON.stringify({ schema: 7, connections: [{ id: 'work', platform: 'qq', enabled: true, label: '工作' }], items: [{ id: 'm1', text: '帮我看看报告' }, { id: 'm2', text: '好的' }] }));
        fs.writeFileSync(keys, JSON.stringify({ schema: 1, records: [{ binding: { connectionId: 'work', platform: 'qq', appId: '1', tenantId: '', botUserId: '' }, revision: 'r', cipher: 'c2VhbGVk', present: ['botSecret'] }] }));
        const at = new Date(Date.now() - 60000).toISOString(), source = { platform: 'qq', senderId: 'sender-77', conversationId: 'room-5', connectionId: 'work' };
        fs.writeFileSync(path.join(f.home, 'sessions', 'steward.json'), JSON.stringify({ id: 'steward', kind: 'steward', title: '管家', cwd: f.work, createdAt: at, updatedAt: at, turnSeq: 1, messages: [
          { role: 'user', content: '帮我看看报告', createdAt: at, turnSeq: 1, meta: { origin: 'external-owner', externalSource: source } },
          { role: 'assistant', content: '看过了。', createdAt: at, turnSeq: 1, meta: { steward: { say: '看过了。', why: '', acts: [{ kind: 'external_bot_setup', connectionId: 'work', label: '继续配置机器人' }], actions: [] } } }] }));
        before = [fs.readFileSync(state), fs.readFileSync(keys)];
      } });
    const ev = expr => fx.evaluate(expr), until = (expr, n = 200) => fx.waitForEval(expr, n), zh = await ev(`fetch('/locales/zh-CN.json').then(r => r.json())`);
    // 真的画出来才算:中间那一点上最前面的就是它自己(以前它在另一个视角收起来的容器里,innerText 照样有字)。
    const bar = `(n => { const r = n?.getBoundingClientRect(); return r && r.height > 0 && n.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) ? n.innerText : ''; })(document.getElementById('startNoticeBar'))`;
    // 条占一行,下面的视角跟着让:两块不重叠、底边不出屏,条收起以后那一行高 0。
    const room = () => ev(`(() => { const r = e => e.getBoundingClientRect(), v = [...document.querySelectorAll('.app-views > .app-shell, #stewardShell')].find(e => e.offsetParent || r(e).height), b = r(document.getElementById('startNoticeBar')), s = r(v), all = r(document.getElementById('appViews')); const near = n => Math.abs(n) < 1, inside = s.bottom < innerHeight + 1 && document.documentElement.scrollWidth < innerWidth + 1; return { bar: b.height, view: [s.top, s.bottom], made: b.height > 0 && inside && s.top > b.bottom - 1, closed: b.height === 0 && inside && near(s.top - all.top) }; })()`);
    const text = await until(`${bar} || null`);
    ok(text && text.includes('1 个连接') && text.includes('2 条消息') && text.includes(state) && text.includes(zh['startNotice.formerBotsKeys']) && text.includes(zh['startNotice.formerBotsNext']), `N1 说清几个连接、几条消息、在哪、密钥没删(got ${q(text)})`);
    // 数据加密过或文件坏了:说不出数目,就不编。
    const plain = await ev(`import('/js/provider-settings.js').then(m => m.formerBotsEntry({ file: '', keys: true }).text)`);
    ok(plain === [zh['startNotice.formerBots'], zh['startNotice.formerBotsKeys']].join(' '), `N1b 不知道数目时只说去掉了、没删(got ${q(plain)})`);
    for (const lens of ['steward', 'classic']) {
      await fx.setLens(lens);
      ok(await until(`${bar} === ${q(text)} ? 1 : null`), `N1c ${lens} 视角里看得到同一句`);
      const now = await room(); ok(now.made, `N1d ${lens} 视角让出一行,没有盖住也没有出屏(got ${q(now)})`);
    }
    // 「发现旧版本」那张卡停在右上角,正好压住关闭钮(复核发现):提示条在时它让开,关掉以后才出来。
    await ev(`(() => { let host = document.getElementById('migrationCardHost'); if (!host) { host = document.createElement('div'); host.id = 'migrationCardHost'; document.body.append(host); } host.innerHTML = '<div class="quiet-card" style="height:120px">card</div>'; })()`);
    const onTop = id => `(e => { const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!hit && e.contains(hit); })(document.getElementById('${id}'))`;
    ok(await ev(onTop('startNoticeDismiss')), 'N1e 关闭钮没有被别的卡片盖住');
    await fx.setLens('steward');
    await until(`document.querySelector('#stewardComposerInput')?.offsetParent ? 1 : null`);
    const said = (await fx.request('GET', '/api/sessions/steward')).json?.session?.messages.find(message => message.role === 'user');
    ok(said && said.content === '帮我看看报告' && said.meta.externalSource.platform === 'qq' && said.meta.externalSource.senderId === 'sender-77', `O1 对话里有原话,写着是谁、从哪里说的(got ${q(said)})`);
    ok(await ev(`!document.getElementById('cfgStewardGroupExternalBots') && !document.querySelector('.external-bots')`), 'F1 设置页里没有机器人那一组');
    // 640×360(1280×720 的屏幕放大到 200%):输入框还在屏里。
    await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 360, deviceScaleFactor: 1, mobile: false });
    ok(await until(`(() => { const r = document.querySelector('#stewardComposerInput').getBoundingClientRect(); return innerHeight === 360 && r.height > 0 && r.bottom <= innerHeight + 1 ? 1 : null; })()`, 60), 'N1f 很矮的窗口里输入框没有被挤出去');
    await fx.cdp.send('Emulation.clearDeviceMetricsOverride');
    await ev(`(document.getElementById('startNoticeDismiss').click(), true)`);
    ok(await until(`${bar} === '' ? 1 : null`), 'N2 点了就收起');
    ok(await ev(onTop('migrationCardHost')), 'N2a 提示条收起以后那张卡出来了');
    { const now = await room(); ok(now.closed, `N2b 收起以后不占地方(got ${q(now)})`); }
    await fx.reload?.() ?? await ev(`(location.reload(), true)`);
    await until(`window.state?.status?.startNotice?.formerBots ? 1 : null`); await new Promise(resolve => setTimeout(resolve, 800));
    ok(await ev(`${bar} === ''`), 'N3 刷新以后不再说');
    ok(before.every((bytes, i) => bytes.equals(fs.readFileSync([state, keys][i]))), 'F2 消息与密钥两个文件一个字节都没动');
    ok(fx.exceptions.length === 0, `T9 页面没有报错(got ${q(fx.exceptions).slice(0, 300)})`);
  } catch (error) { ok(false, 'unexpected: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
