#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home');
// 代理在对话里给用户看图(2026-12-22 用户反馈「agent 传图过来没法正常显示」)。真页面里逐种写法看 <img> 到底画没画出来:
//   A 正文 Markdown:绝对路径、正斜杠、file:///、相对工作文件夹、中文与空格;B 画不出来的:文件不在、工作区之外、远程地址 —— 给一行能看懂的字,不留裂图;
//   C 连接器一次交回两张图,两张都看得见,结果里没有整墙 base64;D 刷新之后照旧;
//   F 同名的图刚重新生成过:新消息看到的是新图;一边输出一边画时不会每来一个字就去取一次;
//   G 带链接的网络图片(README 徽章):链接还指向原来的网页,名字还在链接上;H 来源不支持的图也留一句说明;
//   I 画不出来的那几种,读屏听到的是原因,不只是图的名字;S 管家能把它的线程文件夹里的图拿给用户看。
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const runner = createRunner('CHAT IMAGES BROWSER');
const { ok } = runner;

const crc = buf => { let c, t = crc.t ||= Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); c = 0xffffffff; for (const b of buf) c = t[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4), end = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]); len.writeUInt32BE(data.length); end.writeUInt32BE(crc(body)); return Buffer.concat([len, body, end]); };
function png(w, h, noise) {
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const rows = []; for (let y = 0; y < h; y++) rows.push(Buffer.from([0]), noise ? crypto.randomBytes(w * 3) : Buffer.alloc(w * 3, 90 + y % 90));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
const MCP = `'use strict';let buf='';const send=m=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...m})+'\\n');const fs=require('fs');
process.stdin.on('data',d=>{buf+=d;let i;while((i=buf.indexOf('\\n'))>=0){const line=buf.slice(0,i).trim();buf=buf.slice(i+1);if(!line)continue;const m=JSON.parse(line);
if(m.method==='initialize')send({id:m.id,result:{protocolVersion:'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'shots',version:'1'}}});
else if(m.method==='tools/list')send({id:m.id,result:{tools:[{name:'capture_views',description:'Return two views of the scene',inputSchema:{type:'object',properties:{}},annotations:{readOnlyHint:true}}]}});
else if(m.method==='tools/call')send({id:m.id,result:{content:[{type:'text',text:'two views'},...process.argv.slice(2).map(f=>({type:'image',mimeType:'image/png',data:fs.readFileSync(f).toString('base64')}))]}});
else if(m.id!==undefined)send({id:m.id,result:{}});}});`;

(async () => {
  let work = '', managed = '';
  const names = { abs: 'abs.png', slash: 'slash.png', url: 'url.png', rel: 'out/rel.png', cn: '_素材/.草稿/截图 一.png' };   // `\_` and `\.` are escapes in Markdown; a path must survive them
  const fx = await startBrowserFixture({
    prefix: 'ruyi-chatimg-', ok, config: { newLook: false, permissionMode: 'auto', toolLoadingMode: 'full', stewardEnabledV1: true, stewardPollMs: 120000, stewardThreadBriefV1: false, uiMode: 'pro',
      externalMcpServers: [{ id: 'shots', type: 'stdio', command: process.execPath, args: ['@MCP@'], enabled: true }] },
    beforeServe(f) {
      work = f.work; fs.mkdirSync(path.join(work, 'out'), { recursive: true }); fs.mkdirSync(path.dirname(path.join(work, names.cn)), { recursive: true });
      for (const name of Object.values(names)) fs.writeFileSync(path.join(work, name), png(120, 80));
      fs.writeFileSync(path.join(f.root, 'outside.png'), png(20, 20)); fs.writeFileSync(path.join(work, 'chart.png'), png(120, 80)); fs.writeFileSync(path.join(work, 'big.png'), png(1500, 1300, true));
      managed = path.join(f.root, 'Ruyi', '画图'); fs.mkdirSync(managed, { recursive: true }); fs.writeFileSync(path.join(managed, 'made.png'), png(140, 80));
      const server = path.join(f.root, 'shots.js'), views = ['v1.png', 'v2.png'].map(n => path.join(f.root, n));
      fs.writeFileSync(server, MCP); for (const v of views) fs.writeFileSync(v, png(90, 60, true));
      const file = path.join(f.home, 'config.json'), config = JSON.parse(fs.readFileSync(file, 'utf8'));
      config.externalMcpServers[0].args = [server, ...views]; config.stewardManagedWorkspaces = [{ path: managed }]; fs.writeFileSync(file, JSON.stringify(config));
    },
    async provider(c) {
      const last = String(JSON.stringify(c.messages.at(-1)?.content) || '');
      if (/VIEWS/.test(last) && !c.answered) {
        const tool = (c.body.tools || []).map(t => t.function.name).find(n => /capture_views/.test(n));
        return c.toolCall(tool || 'missing_capture_views', {});
      }
      const p = n => path.join(work, n);
      if (/STEWARDPIC/.test(last)) { c.text(JSON.stringify({ say: `画好了:\n\n![成品](${path.join(managed, 'made.png').replace(/\\/g, '/')})`, why: '线程交回来的', acts: [], actions: [] })); return c.stop(); }
      if (/CHART/.test(last)) { c.text('最新的图:\n\n![图](chart.png)\n\n'); for (let i = 0; i < 30; i++) { c.text('字'); await new Promise(r => setTimeout(r, 25)); } c.text('完'); return c.stop(); }
      if (/ODD/.test(last)) {
        c.text(['徽章 [![构建状态](https://img.example.invalid/badge.png)](https://code.example.invalid/repo) 在这里', '[![放大](slash.png)](abs.png)', '![太大](big.png)', `![外面](${path.join(work, '..', 'outside.png').replace(/\\/g, '/')})`,
          '![沙箱图](sandbox:/mnt/data/plot.png)', '![矢量](data:image/svg+xml;base64,PHN2Zy8+)', '![](blob:abc)', '![双斜杠](//img.example.invalid/a.png)', '完'].join('\n\n')); return c.stop();
      }
      c.text(/PICTURES/.test(last) ? [
        '看图:', `![abs](${p(names.abs)})`, `![slash](${p(names.slash).replace(/\\/g, '/')})`, `![url](file:///${p(names.url).replace(/\\/g, '/')})`,
        `![rel](${names.rel})`, `![cn](<${p(names.cn)}>)`, `![gone](${p('no-such.png')})`, `![outside](${path.join(work, '..', 'outside.png')})`, '![remote](https://example.invalid/a.png)',
      ].join('\n\n') : '两张图都拿到了。');
      c.stop();
    },
  });
  const ev = expr => fx.evaluate(expr);
  const shot = async name => { if (!process.env.CHAT_IMAGES_OUT) return; const r = await fx.cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.env.CHAT_IMAGES_OUT, name), Buffer.from(r.data, 'base64')); };
  const say = async text => {
    await ev(`(() => { const i = document.querySelector('#promptInput') || document.querySelector('#composer textarea') || document.querySelector('textarea'); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); (document.querySelector('#sendBtn') || document.querySelector('[data-action=send]')).click(); })()`);
  };
  // alt -> 画出来的宽度(0 = 裂图或没有 src);没有 <img> 的那几种给出留下的文字。
  // 离可见区远的图滚到跟前才取,所以逐张滚过去、等在路上的都回来再看。
  const drawn = `(async () => { const out = {}; for (const n of document.querySelectorAll('#messages .md .chat-image:not([data-drawn])')) { n.scrollIntoView(); await new Promise(r => setTimeout(r, 60)); } for (let i = 0; i < 40 && document.querySelector('#messages .md .chat-image[data-drawn]:empty'); i++) await new Promise(r => setTimeout(r, 50)); const imgs = [...document.querySelectorAll('#messages .md img')]; await Promise.all(imgs.map(i => i.decode().catch(() => {}))); for (const i of imgs) out[i.alt] = i.naturalWidth; for (const n of document.querySelectorAll('#messages .md .chat-image-note')) out[n.dataset.alt] = n.textContent; return out; })()`;
  try {
    await fx.setLens('classic');
    await say('PICTURES');
    await fx.waitForEval(`document.querySelector('#messages')?.textContent.includes('看图')`, 200);
    await fx.waitForEval(`(async () => { const d = await ${drawn}; return d.abs > 0 && d.remote; })()`, 60).catch(() => null);
    const check = async tag => {
      // 回合收尾会把整个列表重画一遍,正好撞上时这一眼是空的:等到八种写法都有了结果再看,最多 5 秒。
      let got = {}; for (let i = 0; i < 25; i++) { got = await ev(drawn); if (Object.keys(got).length >= 8 && Object.values(got).every(Boolean)) break; await new Promise(r => setTimeout(r, 200)); }
      console.log('  ' + tag + ' ' + JSON.stringify(got));
      for (const alt of ['abs', 'slash', 'url', 'rel', 'cn']) ok(got[alt] === 120, `${tag} ${alt} 的图画出来了(实得 ${JSON.stringify(got[alt])})`);
      for (const alt of ['gone', 'outside', 'remote']) ok(typeof got[alt] === 'string' && got[alt].includes({ gone: 'no-such.png', outside: 'outside.png', remote: '网络图片' }[alt]), `${tag} ${alt} 画不出来时留一行说明,不是裂图(实得 ${JSON.stringify(got[alt])})`);
      return got;
    };
    await check('A');
    await shot('a.png');
    await say('VIEWS');
    await fx.waitForEval(`document.querySelector('#messages')?.textContent.includes('两张图都拿到了')`, 300);
    const views = `(async () => { document.querySelectorAll('#messages details').forEach(d => { d.open = true; }); document.querySelectorAll('#messages .tool-card, #messages .tc').forEach(c => c.classList.add('open')); await new Promise(r => setTimeout(r, 400)); const imgs = [...document.querySelectorAll('#messages .tc-res-img img')]; await Promise.all(imgs.map(i => i.decode().catch(() => {}))); return { widths: imgs.map(i => i.naturalWidth), wall: /[A-Za-z0-9+/]{400}/.test(document.querySelector('#messages').textContent) }; })()`;
    await fx.waitForEval(`(async () => (await ${views}).widths.length > 0)()`, 40).catch(() => null);
    const seen = await ev(views); console.log('  C ' + JSON.stringify(seen));
    ok(JSON.stringify(seen.widths) === '[90,90]', `C1 连接器交回的两张图都画出来(实得 ${JSON.stringify(seen.widths)})`);
    ok(!seen.wall, 'C2 页面上没有整墙 base64 文字');
    await shot('c.png');
    await fx.cdp.send('Page.reload'); await fx.waitForEval(`document.querySelector('#messages')?.textContent.includes('看图')`, 300);
    await fx.waitForEval(`(async () => { const d = await ${drawn}; return d.abs > 0; })()`, 60).catch(() => null);
    await check('D');

    // F 同名的图重新生成过。前一张刚取过,仍要给新消息看新的;一轮里 30 多段字陆续到,取图的次数不跟着涨。
    await ev(`(() => { const old = window.fetch; window.__previews = 0; window.fetch = (input, init) => { if (/\\/api\\/file\\/preview/.test(String(input))) window.__previews++; return old(input, init); }; })()`);
    const rows = `[...document.querySelectorAll('#messages .message.assistant')]`;
    const turn = async text => { const n = await ev(`${rows}.length`); await say(text); await fx.waitForEval(`${rows}.length > ${n} && ${rows}.at(-1).textContent.includes('完')`, 300); };
    const lastWidth = `(async () => { const img = ${rows}.at(-1)?.querySelector('.md .chat-image img'); if (!img) return 0; await img.decode().catch(() => {}); return img.naturalWidth; })()`;
    const settled = async (expr, want) => { let got; for (let i = 0; i < 40; i++) { got = await ev(expr); if (got === want) break; await new Promise(r => setTimeout(r, 100)); } return got; };
    await turn('CHART 1'); const w1 = await settled(lastWidth, 120);
    fs.writeFileSync(path.join(work, 'chart.png'), png(500, 80));
    await ev('window.__previews = 0'); const at = Date.now();
    await turn('CHART 2'); const w2 = await settled(lastWidth, 500), asked = await ev('window.__previews');
    ok(w1 === 120 && w2 === 500, `F1 刚重新生成的同名图,新消息看到的是新图(先 ${w1},后 ${w2},隔 ${Date.now() - at} ms)`);
    ok(asked <= 8, `F2 一轮里陆续到了 30 多段字,只取了 ${asked} 次图`);

    // G / H / I
    await turn('ODD'); await fx.waitForEval(`${rows}.at(-1)?.dataset.sessionId`, 300).catch(() => null);   // 有 sessionId = 收尾重画过、已经定下来的那一行
    await fx.waitForEval(`${rows}.at(-1).querySelectorAll('.chat-image-note').length >= 7`, 60).catch(() => null);
    const odd = await ev(`(async () => { const row = ${rows}.at(-1); for (const n of row.querySelectorAll('.chat-image')) { n.scrollIntoView(); await new Promise(r => setTimeout(r, 60)); } await new Promise(r => setTimeout(r, 400));
      const a = [...row.querySelectorAll('.md a')].map(x => [x.getAttribute('href'), x.textContent]);
      return { links: a, enlarge: [...row.querySelectorAll('.md button')].filter(b => b.dataset.filePath === 'abs.png').map(b => b.querySelectorAll('img').length), notes: [...row.querySelectorAll('.chat-image-note')].map(n => [n.dataset.alt, n.textContent.trim()]), blank: [...row.querySelectorAll('.md img')].filter(i => !i.getAttribute('src')).length, nested: row.querySelectorAll('a a, button button').length }; })()`);
    const link = odd.links.filter(([href]) => href === 'https://code.example.invalid/repo');
    ok(link.length === 1 && link[0][1].includes('构建状态') && !odd.links.some(([href]) => /badge\.png/.test(href)), `G1 徽章的名字还在指向网页的那条链接上(${JSON.stringify(odd.links)})`);
    ok(JSON.stringify(odd.enlarge) === '[1]' && odd.nested === 0, `G2 点小图看大图的写法:图在按钮里,点开的是链接指的那个文件(${JSON.stringify([odd.enlarge, odd.nested])})`);
    const note = alt => (odd.notes.find(row => row[0] === alt) || [])[1] || '';
    ok(['沙箱图', '矢量', ''].every(alt => /显示/.test(note(alt))) && odd.blank === 0, `H1 来源不支持的图也留一句说明,没有名字的也有(${JSON.stringify(odd.notes)})`);
    ok(/网络图片/.test(note('双斜杠')) && odd.links.some(([href]) => href === 'https://img.example.invalid/a.png'), 'H2 // 开头的地址按网络图片说');
    const tree = (await fx.cdp.send('Accessibility.getFullAXTree')).nodes.filter(n => n.role && n.role.value === 'button').map(n => String(n.name && n.name.value || ''));
    ok(tree.some(name => /太大.*big\.png/.test(name)) && tree.some(name => /工作文件夹.*outside\.png/.test(name)), `I 读屏听到的是画不出来的原因(${JSON.stringify(tree.filter(name => /太大|外面|big|outside/.test(name)))})`);
    await shot('odd.png');

    // S 管家的对话
    await fx.setLens('steward');
    await ev(`(() => { const i = document.getElementById('stewardComposerInput'); i.focus(); i.value = 'STEWARDPIC'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
    const shown = await fx.waitForEval(`(async () => { const host = document.querySelector('#stewardFeed .chat-file-link'); if (!host) return null; const img = host.querySelector('img'); if (img) { await img.decode().catch(() => {}); return { width: img.naturalWidth }; } return host.textContent ? { note: host.textContent } : null; })()`, 200).catch(() => null);
    ok(shown && shown.width === 140, `S 管家能给用户看它的线程文件夹里的图(${JSON.stringify(shown)})`);
    ok(!fx.exceptions.length, 'E 页面没有抛错 ' + JSON.stringify(fx.exceptions).slice(0, 300));
  } catch (error) { runner.fail('fatal ' + (error && error.stack || error)); } finally { await fx.close(); }
  runner.done();
})();
