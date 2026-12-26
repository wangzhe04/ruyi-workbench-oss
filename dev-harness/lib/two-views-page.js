'use strict';
// 真浏览器里的两条线程(甲:你开的;乙:管家开的)和两个视角(工作台、管家右栏)。给「对一条线程说话」的几件测试用:
//   const p = await startTwoViews({ ok, prefix, config?, beforeServe?, provider?, serverEnv? });   provider(c) 先看一眼假模型的请求,自己答了就回 true。follow:false = 这一页看不了别处起的回合(lib/no-follow.js),它手上的状态会旧。   … await p.close();
// 假模型认这几句话:「慢-xxx」挂着,p.held.get('慢-xxx')() 放行;「问我…」提一道题;「要批准…」申请写文件;其余回「记下了。」
const fs = require('fs'), path = require('path');
const { startBrowserFixture, sleep } = require('./browser-fixture');
const { noFollow } = require('./no-follow');
const q = JSON.stringify;
const AT = {
  bench: { box: 'promptInput', tray: 'attachmentTray', file: 'fileInput', send: 'sendBtn' },
  column: { box: 'stewardDrawerInput', tray: 'stewardDrawerAttachTray', file: 'stewardDrawerFile', send: 'stewardDrawerSendBtn' },
};

async function startTwoViews({ ok, prefix, config = {}, beforeServe = () => {}, provider = () => false, follow = true, serverEnv = {} }) {
  const a = { title: '你开的' }, b = { title: '管家开的' }, held = new Map(), freed = new Set();
  const fx = await startBrowserFixture({
    ok, prefix, serverEnv, width: 1500, height: 950, config: { permissionMode: 'default', stewardThreadBriefV1: false, uiMode: 'pro', questionTimeoutMs: 120000, permissionTimeoutMs: 120000, ...config },
    beforeServe(f) {
      for (const [i, thread] of [a, b].entries()) { thread.cwd = path.join(f.root, 'folder-' + i); fs.mkdirSync(thread.cwd); }
      fs.writeFileSync(path.join(f.root, '说明.txt'), '附件里的字'); fs.writeFileSync(path.join(f.root, '第二份.txt'), '另一份');
      const file = path.join(f.home, 'config.json'), saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      saved.workspaces = [f.work, a.cwd, b.cwd].map(dir => ({ path: dir, read: true, write: true, execute: true }));
      beforeServe(f, saved);
      fs.writeFileSync(file, JSON.stringify(saved));
    },
    async provider(c) {
      if (await provider(c)) return;
      const asked = [...c.messages].reverse().find(m => m.role === 'user'), last = q(asked?.content || ''), tools = c.messages.slice(c.messages.lastIndexOf(asked)).some(m => m.role === 'tool');
      const word = /慢-\w+/.exec(last)?.[0];
      // 同一个暗号可能有几发在等(管家读收件箱时也会引到这句话):放行就全放,之后再来的不等。
      if (word && !freed.has(word)) await new Promise(go => { const others = held.get(word); held.set(word, () => { freed.add(word); others?.(); go(); }); });
      if (word) { c.text('慢慢做完了。'); return c.stop(); }
      if (/问我/.test(last) && !tools) return c.toolCall('request_user_input', { questions: [{ id: 'plan', header: '走哪条', question: '走 A 还是走 B?', answerMode: 'single', options: [{ id: 'a', label: '走 A' }, { id: 'b', label: '走 B' }], allowOther: true }] }, 'call_q');
      if (/要批准/.test(last) && !tools) return c.toolCall('file_write', { path: 'asked.txt', content: 'x' }, 'call_p');
      c.text('记下了。'); c.stop();
    },
    async prepare(f) {
      a.id = (await f.request('POST', '/api/sessions', { title: a.title, cwd: a.cwd })).json?.session?.id;
      await f.request('POST', '/api/chat/stream', { sessionId: a.id, message: '先打个招呼', cwd: a.cwd }, 60000);
      const made = await f.request('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_new', args: { title: b.title, cwd: b.cwd, brief: { userText: '先打个招呼' } } } }, 60000);
      b.id = made.json?.result?.sessionId;
      ok(Boolean(a.id && b.id), 'T0 两条线程:你开的、管家开的');
    },
  });
  const ev = expr => fx.evaluate(expr), until = (expr, n = 250) => fx.waitForEval(expr, n);
  const eventually = async (look, n = 200) => { for (let i = 0; i < n; i++) { const value = await look(); if (value) return value; await sleep(50); } return null; };
  // 没读到(5xx、一时读不了)不是「空着」:再读,并留一行。
  const read = id => eventually(async () => { const r = await fx.request('GET', `/api/sessions/${id}?view=transcript`); if (r?.json?.session) return r.json; console.log(`INFO 读线程没读到:${r?.status} ${q(r?.json || '').slice(0, 200)}`); return null; });
  const row = thread => `document.querySelector('#railList [data-session-id="${thread.id}"] .steward-board-thread-title')`;
  const p = { fx, a, b, held, at: AT, ev, until, eventually, read, sleep,
    // 线程此刻的通道(turn = 空着,回合也收完了尾)
    channel: (id, want) => eventually(async () => { const s = await read(id); return (s?.relay?.channel || 'turn') === want && (want !== 'turn' || s.resumable?.live !== true) ? s : null; }),
    said: async (id, text) => (await read(id)).session.messages.filter(m => m.role === 'user' && String(m.content).includes(text)),
    kills: () => { const dir = path.join(fx.home, 'logs'); return (fs.existsSync(dir) ? fs.readdirSync(dir).flatMap(file => fs.readFileSync(path.join(dir, file), 'utf8').split('\n')) : []).filter(line => line.includes('"turn_kill"')).length; },
    bench: async thread => { await fx.setLens('classic'); await until(`${row(thread)} ? 1 : null`); if (await ev(`window.state.currentSession?.id !== '${thread.id}'`)) await ev(`${row(thread)}.click(), true`); return until(`window.state.currentSession?.id === '${thread.id}' ? 1 : null`); },
    column: async thread => { await fx.setLens('steward'); await until(`${row(thread)} ? 1 : null`); await ev(`${row(thread)}.click(), true`); return until(`document.getElementById('stewardDrawer').dataset.sessionId === '${thread.id}' && document.getElementById('stewardDrawerTitle').textContent.trim() === '${thread.title}' ? 1 : null`); },
    type: (place, text) => ev(`(() => { const n = document.getElementById('${place.box}'); n.value = ${q(text)}; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`),
    pick: async (place, ...names) => { const { root } = await fx.cdp.send('DOM.getDocument', {}), { nodeId } = await fx.cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#' + place.file }); await fx.cdp.send('DOM.setFileInputFiles', { nodeId, files: names.map(name => path.join(fx.root, name)) }); },
    send: place => ev(`document.getElementById('${place.send}').click(), true`),
    clear: async place => { await ev(`document.querySelectorAll('#${place.tray} .attach-x').forEach(x => x.click()), true`); await p.type(place, ''); },
    // 框里此刻的字与附件;等到它是这样为止,返回 [等到了, 最后看到的]
    async holds(place, text, files = []) {
      let now;
      const good = await eventually(async () => {
        now = await ev(`({ text: document.getElementById('${place.box}').value, files: [...document.querySelectorAll('#${place.tray} .attachment-pill:not(.uploading)')].map(n => n.firstElementChild.textContent.split(' · ')[0]) })`);
        return now.text === text && q(now.files) === q(files);
      }, 100);
      return [Boolean(good), now];
    },
    note: () => ev(`document.getElementById('stewardDrawerNote').textContent.trim()`),
    toasts: () => ev(`[...document.querySelectorAll('#toastTray .toast')].map(n => n.textContent)`),
    // 从别处(另一个页面)对它说一句
    elsewhere: (thread, message) => fx.request('POST', '/api/chat/say', { sessionId: thread.id, message, whenIdle: 'run' }),
    // 答它此刻问的那道题(从别处:带上题的编号,服务端才当成回答)
    answer: async (thread, text = '走 A') => { const asked = ((await fx.request('GET', '/api/interventions?sessionId=' + thread.id)).json?.pending || []).map(item => item.id); await fx.request('POST', '/api/chat/say', { sessionId: thread.id, message: text, whenIdle: 'tell', asked }); await p.channel(thread.id, 'turn'); },
    // 那道题摆在这一页上了(右下角的小窗或弹窗),而且不是刚刚才冒出来的
    questionShown: async () => { const there = await until(`[...document.querySelectorAll('.modal-backdrop:not(.hidden), #promptDock, .prompt-dock')].some(n => n.textContent.includes('走 A 还是走 B')) ? 1 : null`); await sleep(1000); return Boolean(there); },
    // 工作台手上的快照是旧的:以为它空着,就发。
    stale: () => ev(`(window.state.sessionRelay = null, document.getElementById('promptInput').dispatchEvent(new Event('input', { bubbles: true })), document.getElementById('sendBtn').click(), true)`),
    closeDialogs: () => ev(`document.querySelectorAll('.modal-backdrop:not(.hidden) .modal-head button').forEach(b => b.click()), true`),
    deny: async thread => { const pending = (await fx.request('GET', '/api/interventions?sessionId=' + thread.id)).json?.pending || []; await fx.request('POST', '/api/permission/decision', { requestId: pending[0]?.id, behavior: 'deny' }); await p.channel(thread.id, 'turn'); return pending.length; },
    reload: async () => { await ev('(window.__old = 1, location.reload(), true)'); await until(`window.__old ? null : (window.state && window.state.config && document.getElementById('railList') ? 1 : null)`); await sleep(500); },
    close: async () => { for (const go of held.values()) go(); await fx.close(); },
  };
  if (!follow) { await noFollow(fx.cdp); await p.reload(); }
  return p;
}

module.exports = { startTwoViews };
