'use strict';
// 朗读回答(js/read-aloud.js)在真页面里:念什么、停得多快、换线程和切视角就停、没有本地声音时怎么说。
// 声音是假的(记下每一句和每一次取消),所以不出声,也不看这台电脑装了哪些声音。文字规则在 unit/read-aloud.test.js。
const { startTwoViews } = require('./lib/two-views-page');
let pass = 0, fail = 0;
const ok = (condition, name) => { if (condition) pass++; else fail++; console.log((condition ? 'PASS ' : 'FAIL ') + name); };
const q = JSON.stringify;
const ANSWER = ['## 结论', '合计 1,234.50 元，见 https://example.com/x 。', '```js', 'const SECRET_CODE = 1;', '```', '| 门店 | 金额 |', '|---|---|', '| 青浦 | 100 |', '', ...Array.from({ length: 6 }, (_, i) => `第${i + 1}段，慢慢念的一段话，长到要分几次交出去才念得完的那种，所以这里多写几个字。`)].join('\n').replace(/段话，/g, '段话，').replace(/\n第/g, '\n\n第');

// 假的声音服务:交进来的一句要 stop 或 finish 才结束。
const FAKE = `(() => {
  const voice = (voiceURI, lang, localService, isDefault) => ({ voiceURI, name: voiceURI, lang, localService, default: isDefault });
  const fake = window.__voice = { said: [], cancels: [], now: null, list: [voice('Xiaoxiao Online (Natural)', 'zh-CN', false, true), voice('Huihui', 'zh-CN', true, false), voice('Zira', 'en-US', true, false)],
    finish() { const u = this.now; this.now = null; u?.onend?.(); },
    speak(u) { this.said.push({ text: u.text, voice: u.voice.voiceURI, rate: u.rate }); this.now = u; setTimeout(() => u.onstart?.(), 5); },
    cancel() { this.cancels.push(performance.now()); const u = this.now; this.now = null; if (u) setTimeout(() => u.onerror?.({ error: 'interrupted' }), 5); },
    getVoices() { return this.list; }, addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: fake });
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  return true;
})()`;

(async () => {
  let p;
  try {
    p = await startTwoViews({ config: { newLook: false }, ok, prefix: 'ruyi-read-aloud-', provider: c => {
      const asked = [...c.messages].reverse().find(m => m.role === 'user'), last = q(asked?.content || ''), tools = c.messages.slice(c.messages.lastIndexOf(asked)).some(m => m.role === 'tool');
      if (!/念给我听/.test(last)) return false;
      if (!tools) { c.text('我先看一眼文件夹。'); c.toolCall('file_list', { path: '.' }, 'call_list'); return true; }
      c.text(ANSWER); c.stop(); return true;
    } });
    const { ev, until, a, b, at } = p;
    const real = await ev(`(() => { const all = speechSynthesis.getVoices(); return { local: all.filter(v => v.localService).map(v => v.name), online: all.filter(v => !v.localService).length }; })()`);
    console.log(`INFO 这个浏览器报的本地声音:${real.local.join('、') || '没有'};在线声音 ${real.online} 个`);
    await p.bench(a);
    await ev(FAKE);
    await p.type(at.bench, '念给我听'); await p.send(at.bench); await p.channel(a.id, 'turn');
    const BUTTON = `[...document.querySelectorAll('#messages .message.assistant')].at(-1)?.querySelector('.read-aloud')`;
    const label = () => ev(`${BUTTON}?.textContent || ''`), press = () => ev(`${BUTTON}.click(), true`);
    const said = () => ev('window.__voice.said'), cancels = () => ev('window.__voice.cancels.length');
    const clean = () => ev('(window.__voice.said = [], window.__voice.cancels = [], true)');
    ok(Boolean(await until(`!window.state.streaming && ${BUTTON} && ${BUTTON}.closest('.message').textContent.includes('第6段') ? 1 : null`)), 'A1 回合收尾后,回答下面有「朗读」');
    ok(await label() === '朗读' && await ev(`!document.querySelector('#messages .message.user .read-aloud')`), 'A2 只在回答下面,你自己的话下面没有');

    // 实时对话要知道声音是什么时候真的响起来的(离开口能差一秒多),回声是从那时起学的。记下它之后换回去
    await ev(`import('/js/read-aloud.js').then(m => { const was = m.readingNews.changed; window.__news = []; m.readingNews.changed = on => { window.__news.push([on, Boolean(window.__sounds)]); was(on); }; const speak = window.__voice.speak; window.__voice.speak = function (u) { this.speak = speak; this.said.push({ text: u.text, voice: u.voice.voiceURI, rate: u.rate }); this.now = u; setTimeout(() => { window.__sounds = true; u.onstart?.(); }, 80); }; return true; })`);
    await press();
    ok(Boolean(await until(`window.__voice.said.length === 1 ? 1 : null`)) && await label() === '停止朗读', 'B1 点一下就念,按钮变成「停止朗读」');
    ok(Boolean(await until(`window.__news.some(row => row[0] === true && row[1]) ? 1 : null`, 20)), 'B9 声音真的响起来时再说一次「在念」:' + q(await ev('window.__news')));
    ok(Boolean(await until(`getComputedStyle(${BUTTON}.parentElement).opacity === '1' ? 1 : null`, 20)), 'B2 念着的时候不用移鼠标也看得见「停止」');
    // 长回答滚下去以后「停止」跟着走:把消息区压矮,滚到底
    const inReach = `(() => { const box = document.getElementById('messages').getBoundingClientRect(), b = ${BUTTON}.getBoundingClientRect(); return b.top >= box.top && b.bottom <= box.bottom ? 1 : null; })()`;
    await ev(`(() => { const box = document.getElementById('messages'); box.style.flex = 'none'; box.style.height = '180px'; box.scrollTop = box.scrollHeight; return true; })()`);
    ok(await ev(`${BUTTON}.closest('.msg-main').getBoundingClientRect().top < document.getElementById('messages').getBoundingClientRect().top - 60`) && Boolean(await until(inReach, 20)), 'B8 回答的开头滚出去了,「停止」仍然够得着');
    await ev(`(() => { const box = document.getElementById('messages'); box.style.flex = ''; box.style.height = ''; return true; })()`);
    for (let i = 0; i < 40 && await label() === '停止朗读'; i++) await ev('window.__voice.finish(), true');
    const all = await said(), heard = all.map(row => row.text).join('\n');
    ok(await label() === '朗读' && /我先看一眼文件夹/.test(heard) && /第6段/.test(heard), 'B3 从头念到尾,念完按钮变回来');
    ok(/合计 1234\.50 元，见 链接/.test(heard) && /青浦，金额 100/.test(heard), 'B4 数字、网址、小表格念得顺:' + q(heard.slice(0, 120)));
    ok(/这里有一段代码/.test(heard) && !/SECRET_CODE/.test(heard), 'B5 代码不念,只说有一段代码');
    ok(!/file_list|复制|存为|tokens|模型/.test(heard), 'B6 工具卡、按钮、用量都不念');
    ok(all.every(row => row.voice === 'Huihui'), 'B7 只用这台电脑自己的声音,排在最前的在线声音不用');

    await clean(); await press(); await until(`window.__voice.now ? 1 : null`);
    const took = await ev(`(() => { const from = performance.now(); ${BUTTON}.click(); return window.__voice.cancels.at(-1) - from; })()`);
    await p.sleep(300);
    ok(took >= 0 && took < 50 && await label() === '朗读' && (await said()).length === 1, `C1 再点一下立刻停,后面的不再念(${Math.round(took)} ms)`);
    ok((await p.toasts()).every(text => !/朗读中断了/.test(text)), 'C2 自己停的不报错');

    await clean(); await press(); await until(`window.__voice.now ? 1 : null`);
    await ev(`(window.__shown = 0, document.addEventListener('ruyi:thread-shown', () => { window.__shown = performance.now(); }, { once: true }), true)`);
    await p.bench(b);
    ok(Boolean(await until('window.__voice.cancels.length ? 1 : null')), 'D1 换到别的线程就停');
    const late = await ev('window.__voice.cancels[0] - window.__shown');
    ok(late < 300, `D2 别的线程摆上来以后 0.3 秒内停(${Math.round(late)} ms)`);
    await p.bench(a); await until(`${BUTTON} ? 1 : null`);
    ok(await label() === '朗读', 'D3 换回来不会自己接着念');

    await clean(); await press(); await until(`window.__voice.now ? 1 : null`);
    await p.fx.setLens('steward');
    ok(Boolean(await until('window.__voice.cancels.length ? 1 : null')), 'E1 切到管家视角就停');
    await p.fx.setLens('classic'); await until(`${BUTTON} ? 1 : null`);

    await clean(); await press(); await until(`window.__voice.now ? 1 : null`);
    const KEY = await ev(`${BUTTON}.dataset.key`);
    const SAME = `[...document.querySelectorAll('#messages .read-aloud')].find(button => button.dataset.key === ${q(KEY)})`;
    await p.type(at.bench, '再说一句'); await p.send(at.bench); await p.channel(a.id, 'turn'); await until(`!window.state.streaming && document.querySelectorAll('#messages .read-aloud').length >= 3 ? 1 : null`);   // 新的那条也有了按钮 = 页面收完了尾
    ok(await cancels() === 0 && await ev(`${SAME}?.textContent`) === '停止朗读', 'F1 接着说话不打断,那一条仍然是「停止朗读」');
    // 切语言会把每一行真的重画一遍(app.js 的 i18n:change → renderCurrentSession)
    await ev(`(window.__was = ${SAME}, import('/js/i18n.js').then(m => m.setLocale('en-US')))`);
    ok(Boolean(await until(`${SAME} && ${SAME} !== window.__was && ${SAME}.textContent === 'Stop reading' ? 1 : null`)) && await cancels() === 0, 'F2 切语言重画了那一行:不打断,新按钮仍然是「停止」');
    await ev(`import('/js/i18n.js').then(m => m.setLocale('zh-CN'))`); await until(`${SAME}?.textContent === '停止朗读' ? 1 : null`);
    await ev(`(() => { const mic = document.createElement('button'); mic.className = 'composer-voice'; document.body.append(mic); mic.click(); mic.remove(); return true; })()`);
    ok(await cancels() === 1, 'F3 点麦克风就停,不会把朗读录进去');
    await p.reload(); await ev(FAKE); await p.bench(a); await until(`${BUTTON} ? 1 : null`);

    await ev(`(window.__voice.list = window.__voice.list.filter(v => !v.localService), true)`); await press();
    ok(Boolean(await until(`[...document.querySelectorAll('#toastTray .toast')].some(n => n.textContent.includes('没有本地声音')) ? 1 : null`)) && !(await said()).length && await label() === '朗读', 'G1 只有在线声音:说清楚,一个字也不交出去');
    // 在线的声音先到、本地的晚一点:等到本地的,不说「没有」
    await ev(FAKE); await ev(`(() => { const v = window.__voice, all = v.list; let told; v.list = all.filter(one => !one.localService); v.addEventListener = (_type, go) => { told = go; }; setTimeout(() => { v.list = all; told?.(); }, 400); return true; })()`); await press();
    ok(Boolean(await until(`window.__voice.said.length ? 1 : null`)) && (await said())[0].voice === 'Huihui', 'G3 本地声音晚到半秒:等它,照念'); await press();
    await ev(FAKE); await ev(`(window.__voice.list = window.__voice.list.filter(v => v.lang === 'en-US'), true)`); await press();
    ok(Boolean(await until(`[...document.querySelectorAll('#toastTray .toast')].some(n => n.textContent.includes('没有念中文的部分')) ? 1 : null`)) && !(await said()).length, 'G2 只有英文声音:说明缺的是中文');

    await ev(FAKE); await ev(`document.getElementById('openSettingsBtn').click(), true`);
    ok(Boolean(await until(`document.getElementById('readAloudRate') ? 1 : null`)), 'H1 设置 → 基础里有「朗读」');
    const names = await ev(`[...document.querySelectorAll('#readAloudVoice option')].map(o => o.textContent)`);
    ok(q(names) === q(['自动', 'Huihui', 'Zira']), 'H2 只列本地声音:' + q(names));
    await ev(`(() => { const rate = document.getElementById('readAloudRate'); rate.value = '1.5'; rate.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    await p.closeDialogs(); await press(); await until(`window.__voice.said.length ? 1 : null`);
    ok((await said())[0]?.rate === 1.5, 'H3 语速改了就用新的');
    await ev(`(window.__voice.finish(), window.__voice.speak = () => { throw new Error('gone'); }, true)`); await until(`${BUTTON}.textContent === '朗读' ? 1 : null`); await press();
    ok(Boolean(await until(`[...document.querySelectorAll('#toastTray .toast')].some(n => n.textContent.includes('朗读中断了')) ? 1 : null`)) && await label() === '朗读', 'H4 声音服务坏了:说朗读中断了,按钮变回来');
    ok(p.fx.exceptions.length === 0, 'Z1 页面没有报错 ' + q(p.fx.exceptions.slice(0, 2)));
  } catch (error) { fail++; console.log('FAIL 中断:' + (error.stack || error)); }
  finally { if (p) await p.close(); }
  console.log(`${pass} passed, ${fail} failed`);
  console.log(fail ? 'READ ALOUD BROWSER E2E: FAIL' : 'READ ALOUD BROWSER E2E: ALL PASS');
  process.exitCode = fail ? 1 : 0;
})();
