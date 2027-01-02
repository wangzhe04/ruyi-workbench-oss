'use strict';
// 「等你处理」按得准、看得全：真鼠标事件下，按钮不会在手底下换成另一条线程的；命令在哪个文件夹跑、换行和控制字符都看得见；
// 看不全的地方没有「允许」。另外两件跟着线程走的事：没发出去的附件、Ctrl+K 里的线程。
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const runner = createRunner('PROMPT SAFETY BROWSER');
const { ok } = runner;

const callOf = (name, args) => '#call ' + Buffer.from(JSON.stringify({ name, args })).toString('base64');
const lastUser = ctx => { const m = [...ctx.messages].reverse().find(x => x.role === 'user'); return !m ? '' : typeof m.content === 'string' ? m.content : JSON.stringify(m.content); };

(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({
      ok, prefix: 'ruyi-prompt-safety-', width: 1280, height: 900,
      config: { newLook: false, permissionMode: 'default', stewardProviderId: 'fake', stewardModel: 'fake-model', locale: 'zh-CN' },
      provider: async ctx => {
        const said = lastUser(ctx), found = /#call ([A-Za-z0-9+/=]+)/.exec(said);
        if (found && !ctx.answered) { const { name, args } = JSON.parse(Buffer.from(found[1], 'base64').toString()); const offered = (ctx.body.tools || []).some(x => x.function?.name === name); ctx.toolCall(offered ? name : 'tool_call', offered ? args : { name, arguments: args }, 'call_' + Math.random().toString(36).slice(2)); return; }
        ctx.text('好的。'); ctx.stop();
      },
      prepare: async f => { f.sales = path.join(f.root, '销售资料'); f.other = path.join(f.root, '客户资料'); for (const d of [f.sales, f.other]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'keep.txt'), 'x'); }
        f.home = (await f.request('POST', '/api/sessions', { cwd: f.sales, title: '眼前这条' })).json.session.id; },
    });
    const ev = fx.evaluate, until = (e, n = 300) => fx.waitForEval(e, n), q = JSON.stringify;
    const mouse = (type, x, y, clickCount = 0) => fx.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount });
    const press = async (x, y, n = 1) => { await mouse('mousePressed', x, y, n); await mouse('mouseReleased', x, y, n); };
    const start = async (title, name, args) => {
      const id = (await fx.request('POST', '/api/sessions', { title, cwd: fx.sales })).json.session.id;
      void fx.request('POST', '/api/chat/stream', { sessionId: id, cwd: fx.sales, message: callOf(name, args), permissionMode: 'default' }, 180000).catch(() => {});
      return id;
    };
    const pending = async () => (await fx.request('GET', '/api/interventions?limit=100')).json.pending;
    const clear = async () => { for (const p of await pending()) await fx.request('POST', '/api/permission/decision', { requestId: p.id, behavior: 'deny' }); await mouse('mouseMoved', 300, 300); await until("!document.querySelector('.prompt-dock') || document.querySelector('.prompt-dock').hidden ? 1 : null", 400); };
    const rows = () => ev("[...document.querySelectorAll('.prompt-dock .pd-row')].map(r=>{const a=r.nextElementSibling,b=a&&a.querySelector('.pd-allow'),c=b&&b.getBoundingClientRect();return {title:r.closest('.pd-group').querySelector('.pd-group-title').textContent,text:r.innerText,allow:!!b&&getComputedStyle(b).visibility!=='hidden',x:c?Math.round(c.left+c.width/2):0,y:c?Math.round(c.top+c.height/2):0}})");
    const shot = async name => { const dir = process.env.RUYI_SHOT_DIR; if (dir) fs.writeFileSync(path.join(dir, 'prompt-' + name + '.png'), await fx.screenshot()); };
    const made = name => fs.existsSync(path.join(fx.sales, name)) || fs.existsSync(path.join(fx.other, name));
    const arrives = async name => { for (let i = 0; i < 40 && !made(name); i++) await sleep(150); return made(name); };
    const rowOf = async title => (await rows()).find(r => r.title === title);
    const waitRow = title => until(`[...document.querySelectorAll('.prompt-dock .pd-group-title')].some(n=>n.textContent===${q(title)}) ? 1 : null`, 500);
    await until(`window.state?.currentSession?.id === ${q(fx.home)} ? 1 : null`, 600);
    await fx.setLens('classic');

    // ---- 1 手已经放在「允许」上，另一条线程又来要 -----------------------------------------------------------
    await start('线程一', 'powershell_run', { command: 'New-Item one-was-allowed.txt' });
    await until("document.querySelector('.prompt-dock-panel:not([hidden]) .pd-allow') ? 1 : null", 500);
    await sleep(700);
    const first = await rowOf('线程一');
    await mouse('mouseMoved', first.x, first.y);
    await start('线程二', 'powershell_run', { command: 'New-Item two-was-allowed.txt' });
    await until("document.querySelector('.pd-count')?.textContent === '2' ? 1 : null", 500);
    await sleep(500);
    const still = await rowOf('线程一');
    ok(still && still.x === first.x && still.y === first.y, '又来一条时，手底下那枚「允许」不动 ' + q([first.y, still && still.y]));
    ok(await ev("/1/.test(document.querySelector('.prompt-dock .pd-new:not([hidden])')?.textContent||'')"), '新来的那条先在标题上说一声');
    await shot('held');
    await press(first.x, first.y);
    ok(await arrives('one-was-allowed.txt') && !made('two-was-allowed.txt'), '按下去批的是手底下那一条');
    await shot('gone');
    await sleep(400); await press(first.x, first.y); await sleep(1500);
    ok(!made('two-was-allowed.txt'), '批过的那一格空着，再按一下什么也不批');
    await mouse('mouseMoved', 300, 300);
    ok(await waitRow('线程二'), '手移开以后，新来的那条补上来');
    await clear();

    // ---- 2 两条都在，双击下面那条 -------------------------------------------------------------------------------
    await start('线程甲', 'powershell_run', { command: 'New-Item jia-was-allowed.txt' }); await sleep(1200);
    await start('线程乙', 'powershell_run', { command: 'New-Item yi-was-allowed.txt' });
    await until("document.querySelectorAll('.prompt-dock .pd-row').length > 1 ? 1 : null", 500); await sleep(1200);
    const lower = (await rows()).at(-1), other = (await rows())[0];
    await mouse('mouseMoved', lower.x, lower.y); await press(lower.x, lower.y, 1); await sleep(280); await press(lower.x, lower.y, 2);
    await arrives(lower.title === '线程乙' ? 'yi-was-allowed.txt' : 'jia-was-allowed.txt'); await sleep(1500);
    ok(made('yi-was-allowed.txt') !== made('jia-was-allowed.txt'), '双击只批一条');
    await mouse('mouseMoved', 300, 300); await sleep(1500);
    const rest = await rowOf(other.title);
    await mouse('mouseMoved', rest.x, rest.y); await sleep(700); await press(rest.x, rest.y);
    ok(await arrives(other.title === '线程乙' ? 'yi-was-allowed.txt' : 'jia-was-allowed.txt'), '停一下再按，另一条照常能批');
    await clear();

    // ---- 3 在哪个文件夹、有没有第二行 --------------------------------------------------------------------------
    await start('别的文件夹', 'powershell_run', { command: 'New-Item note.txt', cwd: fx.other });
    await start('自己的文件夹', 'powershell_run', { command: 'New-Item same.txt', cwd: fx.sales });
    await start('回车命令', 'powershell_run', { command: 'Write-Output hi # note\rNew-Item three.txt' });
    await start('行分隔符', 'powershell_run', { command: 'Write-Output hi # note\u2028New-Item four.txt' });
    fs.mkdirSync(path.join(fx.sales, '2025', 'final'), { recursive: true });
    await start('子文件夹的文件', 'file_write', { path: '2025\\final\\keep.txt', content: '新的内容' });
    await until("document.querySelector('.pd-count')?.textContent === '5' ? 1 : null", 600); await sleep(900);
    const all = Object.fromEntries((await rows()).map(r => [r.title, r]));
    await shot('folders');
    ok(all['别的文件夹']?.text.includes('客户资料') && all['别的文件夹']?.allow, '命令在别的文件夹跑：文件夹写在行里');
    ok(await ev("(()=>{const box=document.querySelector('.prompt-dock-panel').getBoundingClientRect();return box.right<=innerWidth && [...document.querySelectorAll('.pd-folder, .pd-summary')].every(n=>n.getBoundingClientRect().right<=box.right && n.scrollWidth<=n.clientWidth+1)})()"), '长路径折行，一个字都不出框');
    ok(!all['自己的文件夹']?.text.includes('销售资料'), '就在线程自己的文件夹：不多说');
    ok(!all['回车命令']?.allow && !all['行分隔符']?.allow && /⏎/.test(all['回车命令']?.text) && /⏎/.test(all['行分隔符']?.text), '藏着第二行的命令：看得见换行，不给「允许」 ' + q(all['回车命令']?.text));
    ok(all['子文件夹的文件']?.text.includes('2025\\final'), '写文件：说清在哪个文件夹 ' + q(all['子文件夹的文件']));
    await ev("[...document.querySelectorAll('.prompt-dock .pd-group')].find(g=>g.querySelector('.pd-group-title').textContent==='回车命令').querySelector('.pd-more').click()");
    await until("document.querySelector('.permission-modal .perm-preview') ? 1 : null");
    ok(await ev("document.querySelector('.permission-modal .perm-preview').textContent.split('\\n').length === 2"), '详情里两行就是两行');
    await ev("document.querySelector('.permission-modal .prompt-minimize').click()");
    await until("document.querySelector('.prompt-dock:not([hidden]) .prompt-dock-pill') ? 1 : null");
    await ev("document.querySelector('.prompt-dock-panel').hidden && document.querySelector('.prompt-dock-pill').click()"); await sleep(200);
    await ev("[...document.querySelectorAll('.prompt-dock .pd-group')].find(g=>g.querySelector('.pd-group-title').textContent==='别的文件夹').querySelector('.pd-more').click()");
    ok(await until("document.querySelector('.permission-modal .modal-body')?.innerText.includes('客户资料') ? 1 : null"), '详情里也写着文件夹');
    await shot('dialog');
    await ev("document.querySelector('.permission-modal .prompt-minimize').click()");
    await clear();
    await start('文件名含连续空格', 'file_write', { path: 'draft  1.txt', content: 'text' });
    await waitRow('文件名含连续空格');
    const spaced = await rowOf('文件名含连续空格');
    ok(spaced && !spaced.allow, '文件名中的空格被合并时需要查看详情');
    await clear();
    await start('开终端', 'shell_start', { command: 'New-Item from-shell.txt', cwd: fx.other });
    ok(await waitRow('开终端'), '开终端也要先问'); await sleep(300);
    const shellRow = await rowOf('开终端');
    ok(shellRow?.text.includes('New-Item from-shell.txt') && shellRow.text.includes('客户资料') && shellRow.allow, '开终端跑命令：命令和文件夹都在 ' + q(shellRow));
    await clear();

    // ---- 4 对话里的卡：看不全就没有「允许」 ----------------------------------------------------------------------
    const long = 'Write-Output "' + '第一段内容 '.repeat(20) + '"; New-Item -ItemType File -Path .\\last-part.txt';
    const longId = await start('长命令', 'powershell_run', { command: long });
    await until("document.querySelector('.prompt-dock:not([hidden]) .pd-row') ? 1 : null", 500);
    const openThread = async id => { await until(`document.querySelector('#railList .steward-board-thread[data-session-id="${id}"] .steward-board-thread-title') ? 1 : null`, 500); await ev(`document.querySelector('#railList .steward-board-thread[data-session-id="${id}"] .steward-board-thread-title').click()`); await until(`window.state.currentSession?.id === ${q(id)} ? 1 : null`, 400); };
    await openThread(longId);
    if (await until("document.querySelector('.permission-modal') ? 1 : null", 60)) await ev("document.querySelector('.permission-modal .prompt-minimize').click()");
    await until("document.querySelector('.narrative-perm-actions button') ? 1 : null", 300);
    const card = await ev("[...document.querySelectorAll('.narrative-perm-actions button')].map(b=>b.textContent)");
    ok(card.length > 0 && !card.includes('允许') && card.includes('看详情'), '卡上只有「看详情」和「拒绝」 ' + q(card));
    await shot('card');
    await ev("[...document.querySelectorAll('.narrative-perm-actions button')].find(b=>b.textContent==='看详情')?.click()");
    ok(await until("document.querySelector('.permission-modal .perm-preview')?.textContent.includes('last-part.txt') ? 1 : null", 100), '点开就能看到整条命令');
    await ev("document.querySelector('.permission-modal .prompt-minimize')?.click()");
    await openThread(fx.home); await clear();

    // ---- 5 管家的右栏 ------------------------------------------------------------------------------------------------
    await fx.setLens('steward'); await sleep(800);
    const drawer = () => ev("(()=>{const d=document.querySelector('#stewardDrawer');return {id:d.dataset.sessionId||'',ask:document.querySelector('#stewardDrawerAsk').hidden?'':document.querySelector('#stewardDrawerAsk').innerText,buttons:[...document.querySelectorAll('#stewardDrawerAskOptions button')].map(b=>b.textContent)}})()");
    const wants = id => until(`document.querySelector('#stewardDrawer').dataset.sessionId===${q(id)} && !document.querySelector('#stewardDrawerAsk').hidden && document.querySelector('#stewardDrawerAskOptions button') ? 1 : null`, 700);
    const one = await start('自动一', 'powershell_run', { command: long });
    ok(await wants(one), '右栏自己摆出要你决定的那条');
    const shown = await drawer();
    ok(!shown.buttons.includes('允许') && shown.buttons.includes('看详情'), '命令没显示全：右栏给「看详情」，不给「允许」 ' + q(shown.buttons));
    const two = await start('自动二', 'shell_start', { command: 'New-Item auto-two.txt', cwd: fx.other });
    await sleep(6000);
    ok((await drawer()).id === one, '那条还等着你时，右栏不自己换成别的线程');
    await ev("[...document.querySelectorAll('#stewardDrawerAskOptions button')].find(b=>b.textContent==='看详情')?.click()");
    ok(await until("document.querySelector('.permission-modal .perm-preview')?.textContent.includes('last-part.txt') ? 1 : null", 100), '从右栏点开同一个弹窗');
    await sleep(700);   // 弹窗刚出现的 600 毫秒里按了不算（prompt-press.js）
    await ev("[...document.querySelectorAll('.permission-modal button')].find(b=>b.textContent==='拒绝')?.click()");
    ok(await wants(two), '那条有了结果，右栏才去下一条');
    const shell = await drawer();
    await shot('drawer');
    ok(shell.ask.includes('New-Item auto-two.txt') && shell.ask.includes('客户资料') && shell.buttons.includes('允许'), '开终端的命令和文件夹都写在右栏 ' + q(shell.ask));
    await sleep(800);
    const at = await ev("(()=>{const r=[...document.querySelectorAll('#stewardDrawerAskOptions button')].find(b=>b.textContent==='允许').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()");
    await mouse('mouseMoved', ...at); await press(...at);
    ok(await arrives('auto-two.txt'), '右栏里用鼠标按「允许」照常生效');
    await fx.setLens('classic'); await clear();

    // ---- 6 没发出去的附件留在自己的线程 ---------------------------------------------------------------------------------
    const web = (await fx.request('POST', '/api/sessions', { cwd: fx.other, title: '网站' })).json.session.id;
    await until(`document.querySelector('#railList [data-session-id="${web}"]') ? 1 : null`, 400);
    await openThread(fx.home);
    const secret = path.join(fx.root, 'salaries.txt'); fs.writeFileSync(secret, 'secret numbers\n');
    const attach = async file => { const root = await fx.cdp.send('DOM.getDocument', { depth: 0 }); const ids = await ev("[...document.querySelectorAll('input[type=file]')].map(i=>i.id)"); const nodes = await fx.cdp.send('DOM.querySelectorAll', { nodeId: root.root.nodeId, selector: 'input[type=file]' }); await fx.cdp.send('DOM.setFileInputFiles', { files: [file], nodeId: nodes.nodeIds[Math.max(0, ids.findIndex(i => /^(?!steward).*(file|attach)/i.test(i)))] }); };
    await attach(secret);
    await until("window.state.attachments.length === 1 ? 1 : null", 300);
    await ev("(()=>{const i=document.getElementById('promptInput');i.value='对比这些工资';i.dispatchEvent(new Event('input',{bubbles:true}))})()");
    await openThread(web); await sleep(300);
    ok(await ev("window.state.attachments.length === 0 && !document.getElementById('attachmentTray').textContent.includes('salaries')"), '换到别的线程，附件不跟过去');
    await openThread(fx.home); await sleep(300);
    ok(await ev("window.state.attachments.length === 1 && document.getElementById('attachmentTray').textContent.includes('salaries') && document.getElementById('promptInput').value === '对比这些工资'"), '回来时文字和附件都在');
    // 还在传的也算它的
    await ev("(()=>{const real=window.fetch;window.fetch=async(u,o)=>{if(String(u).includes('/api/upload')){await new Promise(r=>{window.letUploadGo=r})}return real(u,o)}})()");
    const late = path.join(fx.root, 'late.txt'); fs.writeFileSync(late, 'late\n'); await attach(late);
    await until("window.letUploadGo ? 1 : null", 200);
    await openThread(web);
    ok(await ev("Number(window.state.uploading) === 0 && !document.getElementById('attachmentTray').textContent.includes('late')"), '还在传的附件也不挡别的线程');
    await ev('window.letUploadGo()'); await sleep(1500);
    ok(await ev("window.state.attachments.length === 0"), '传完了也不落进眼前这条');
    await openThread(fx.home); await sleep(300);
    ok(await ev("window.state.attachments.map(a=>a.name).sort().join()") === 'late.txt,salaries.txt', '落在它自己的线程里 ' + await ev("window.state.attachments.map(a=>a.name).join()"));

    // ---- 7 Ctrl+K 找得到刚开的线程 ---------------------------------------------------------------------------------------
    const fresh = (await fx.request('POST', '/api/sessions', { cwd: fx.sales, title: '管家刚开的线程' })).json.session.id;
    await sleep(500);
    await fx.key('k', { code: 'KeyK', keyCode: 75, modifiers: 2 });
    await until("!document.getElementById('paletteModal').classList.contains('hidden') ? 1 : null");
    await fx.cdp.send('Input.insertText', { text: '管家刚开' });
    ok(await until("[...document.querySelectorAll('#paletteList .palette-item .p-label')].some(n=>n.textContent.includes('管家刚开的线程')) ? 1 : null", 100), '页面打开以后才有的线程也找得到');
    await fx.enter();
    ok(await until(`window.state.currentSession?.id === ${q(fresh)} ? 1 : null`, 200), '回车就打开它');
    ok(fx.exceptions.length === 0, '页面没有报错 ' + q(fx.exceptions.slice(0, 3)));
  } catch (error) { runner.fail(String(error?.stack || error)); }
  finally { if (fx) await fx.close(); }
  runner.done({ exit: true });
})();
