'use strict';
// 人对线程说话只有一个入口(155 §3.2 第 4 条;src/13br):POST /api/chat/say。话往哪儿走由服务端看线程【此刻】的状态定,页面不选。
// 同一组判据对「你开的」和「管家开的」线程各跑一遍,结果必须一样:
//   S1 空闲:stream 回这一回合的流;run 自己跑、回「开跑了」;tell 只回「它空着」,什么都不启动。
//   S2 在跑:三种写法都是插话,附件跟着进去;正在跑的回合不被顶掉。
//   S3 在等回答:这句话就是答案,前提是页面摆出过那道题(asked 里有它的编号);没看见题就说的话、按钮替他说的话、带着附件的,都不收,那道题还等着。
//   S4 在等批准:不收 —— 一句话不是一次点头。
//   S5 同一刻两句:一句开回合、一句进那一回合,谁也没丢。
//   S6 话是用户自己的:不带管家的出身标,也不把你开的线程记成管家的。
//   S7 递不进去的明说,线程里没有那句话;不合法的请求各有各的码。
//   S10 线程的文件正被别的程序占着:这一刻不收,也不另开一条线程;放开之后照旧(真的独占打开,只在 Windows 上测)。
// 判定行:`THREAD SAY E2E: ALL PASS`。
require('./lib/self-isolate-home.js');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { releaseEnvironment } = require('./lib/release-checks');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port');
const runner = createRunner('THREAD SAY'), { ok } = runner;
const q = value => JSON.stringify(value).slice(0, 300);
// 备份、同步软件那样把一个文件独占打开(连读都不让)。收尾时只管自己起的这一个。
const holders = new Set();
function holdFile(file) {
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f=[IO.File]::Open($env:RUYI_HOLD,'Open','Read','None');[Console]::Out.WriteLine('held');[Console]::In.ReadLine()|Out-Null;$f.Close()"], { env: { ...process.env, RUYI_HOLD: file }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const gone = new Promise(done => ps.once('close', () => { holders.delete(ps); done(); })), letGo = () => { ps.stdin.end('\n'); return gone; };
  holders.add(ps);
  return Promise.race([new Promise(done => ps.stdout.once('data', () => done(letGo))), gone.then(() => null)]);
}
async function until(read, tries = 200) { for (let i = 0; i < tries; i++) { const value = await read(); if (value) return value; await delay(50); } return null; }

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-say-')), home = path.join(dir, 'data'), logs = path.join(home, 'logs');
  fs.mkdirSync(home);
  const held = new Map();   // 暗号 → 放行
  const hold = word => new Promise(go => held.set(word, go));
  const fake = await startFakeProvider({ async handler(r) {
    const said = r.messages.filter(m => m.role === 'user').map(m => (typeof m.content === 'string' ? m.content : JSON.stringify(m.content))), last = said.at(-1) || '', tools = r.messages.slice(r.messages.map(m => m.role).lastIndexOf('user')).filter(m => m.role === 'tool').length;
    const word = /慢-[\w甲乙]+/.exec(last)?.[0];
    if (word && !tools) { await hold(word); return textFrames('慢慢做完了。'); }
    if (/问我/.test(last) && !tools) return toolCallFrames('request_user_input', { questions: [{ id: 'plan', header: '走哪条', question: '走 A 还是走 B?', answerMode: 'single', options: [{ id: 'a', label: '走 A' }, { id: 'b', label: '走 B' }], allowOther: true }] }, 'call_q');
    if (/要批准/.test(last) && !tools) return toolCallFrames('file_write', { path: 'asked.txt', content: 'x' }, 'call_p');
    return textFrames('记下了。');
  } });
  let child;
  try {
    const cwds = { user: path.join(dir, 'user'), steward: path.join(dir, 'steward') };
    for (const cwd of Object.values(cwds)) fs.mkdirSync(cwd);
    fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'default', questionTimeoutMs: 120000, permissionTimeoutMs: 120000, stewardEnabledV1: true, stewardThreadBriefV1: false,
      includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, agentAutoWake: false, defaultWorkspace: cwds.user, workspaces: Object.values(cwds).map(p => ({ path: p, read: true, write: true, execute: true })),
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'test-only', model: 'fake-model', models: [{ id: 'fake-model' }] },
        { id: 'gone', label: 'Gone', type: 'openai-compat', baseUrl: fake.url, apiKey: '', model: 'gone-model', models: [{ id: 'gone-model' }] }], activeProvider: 'fake' }));
    const pkg = path.resolve(__dirname, '../ruyi-workbench'), port = await getFreePort(), base = 'http://127.0.0.1:' + port;
    child = spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: pkg, stdio: 'ignore', windowsHide: true,
      env: { ...releaseEnvironment(path.join(dir, 'home'), home), WCW_TEST_NO_NET_ANCHORS: '1', WCW_NO_BROWSER: '1' } });
    const token = await until(() => { try { const rt = JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')); return rt.pid === child.pid && rt.token; } catch { return null; } }, 600);
    ok(Boolean(token), 'S0 服务起来了');
    const call = async (method, route, body, headers = {}) => { const res = await fetch(base + route, { method, headers: { 'content-type': 'application/json', 'x-wcw-token': token, ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }), text = await res.text();
      const stream = /ndjson/.test(res.headers.get('content-type') || ''); let json = null; try { json = stream ? null : JSON.parse(text); } catch { /* 不是 JSON */ }
      return { status: res.status, stream, json, code: json?.error?.code || '', events: stream ? text.split('\n').filter(Boolean).map(line => JSON.parse(line)) : [] }; };
    const say = (sessionId, message, whenIdle, more = {}) => call('POST', '/api/chat/say', { sessionId, message, whenIdle, ...more });
    const read = async id => (await call('GET', `/api/sessions/${id}?view=transcript`)).json;
    const idle = id => until(async () => { const s = await read(id); return s?.resumable?.live !== true && !(s?.relay?.live) && (s?.relay?.channel || 'turn') === 'turn' ? s.session : null; });
    const waits = (id, channel) => until(async () => { const s = await read(id); return s?.relay?.channel === channel ? s : null; });
    const texts = session => session.messages.filter(m => m.role === 'user').map(m => String(m.content));
    const kills = () => (fs.existsSync(logs) ? fs.readdirSync(logs).flatMap(file => fs.readFileSync(path.join(logs, file), 'utf8').split('\n')) : []).filter(line => line.includes('"turn_kill"')).length;
    const upload = async name => (await call('POST', '/api/upload', { name, data: 'data:text/plain;base64,' + Buffer.from('附件里的字').toString('base64') })).json.file;

    const threads = {};
    threads.user = (await call('POST', '/api/sessions', { title: '你开的', cwd: cwds.user })).json.session.id;
    const made = await call('POST', '/api/steward/act', { act: { kind: 'tool', tool: 'steward_thread_new', args: { title: '管家开的', cwd: cwds.steward, brief: { userText: '先打个招呼' } } } });
    threads.steward = made.json?.result?.sessionId;
    ok(Boolean(threads.user && threads.steward && await idle(threads.steward)), `S0b 两条线程:你开的、管家开的(got ${q(made.json)})`);
    const seen = {};
    for (const [who, id] of Object.entries(threads)) {
      const log = [], note = (name, value) => { log.push([name, value]); return value; };
      const shape = r => [r.status, r.stream ? 'stream' : r.json?.channel || r.code, ...(r.json?.started === false ? ['not started'] : [])];
      // S1 空闲
      let before = (await idle(id)).turnSeq;
      ok(q(note('tell', shape(await say(id, '在吗', 'tell')))) === q([200, 'turn', 'not started']) && (await read(id)).session.turnSeq === before, `S1 ${who} tell:只说它空着,没有开跑`);
      const workRef = { ref: 'rlink:' + (who === 'user' ? 'a' : 'b').repeat(32) + ':1', number: 3, version: 2, name: '挥手' };
      const streamed = await say(id, '第一句', 'stream', { workRef });
      ok(q(note('stream', shape(streamed))) === q([200, 'stream']) && streamed.events.some(e => e.type === 'result') && texts(await idle(id)).includes('第一句'), `S1 ${who} stream:这一发就是那一回合的流(got ${q(streamed.events.map(e => e.type))})`);
      const other = { ...workRef, ref:workRef.ref.slice(0,-1) + '3', version:3 };
      const ran = await say(id, '第二句', 'run', { workRef:other, spoken:true }), after = await until(async () => { const s = await idle(id); return texts(s).includes('第二句') && s.messages.at(-1).role === 'assistant' ? s : null; });
      const turns = fake.requests.filter(r => JSON.stringify(r.messages).includes(workRef.ref));
      const rows = r => r?.messages.filter(m => JSON.stringify(m.content || '').includes(workRef.ref)) || [];
      const original = rows(turns[0])[0], repeated = rows(turns.at(-1));
      ok(turns.at(-1)?.messages.some(m => m.role === 'user' && JSON.stringify(m.content).includes(other.ref) && JSON.stringify(m.content).includes('第二句')) &&
        after?.messages.some(m => m.content === '第二句' && m.meta?.workRef?.ref === other.ref), 'A background turn keeps its own work reference for retry');
      ok(q(after?.messages.filter(m => m.role === 'user').slice(-2).map(m => m.meta?.spoken)) === q([undefined, true]), 'what was said and not typed is marked where it stands, and only that');
      ok(turns.length >= 2 && original?.role === 'user' && JSON.stringify(original.content).includes('第一句') && JSON.stringify(original.content).includes('挥手') &&
        repeated.length === 1 && JSON.stringify(original) === JSON.stringify(repeated[0]), 'The work belongs to one user message, unchanged when the next message follows');
      ok(q(note('run', shape(ran))) === q([200, 'turn']) && ran.json.started !== false && Boolean(after), `S1 ${who} run:回「开跑了」,回合自己跑完(got ${q(ran.json)})`);
      // 更新之后还开着的 3.1 网页:右栏往老地址发,从不说空着时怎么办。
      const old = await call('POST', '/api/steward/relay', { sessionId: id, message: '旧网页说的话' });
      ok(old.status === 200 && old.json?.channel === 'turn' && texts(await idle(id)).includes('旧网页说的话'), `S1 ${who} 3.1 的老地址:一样开跑(got ${old.status} ${q(old.json)})`);

      // S2 在跑
      const quiet = kills(), slow = '慢-' + who;
      const running = say(id, slow, 'stream', { sendId: 'stream1' });
      await waits(id, 'steer'); await until(() => held.has(slow));   // 模型那边也开始了:从现在起插话排着,不会被第一发带走
      ok((await read(id)).sendId === 'stream1', `S2 ${who} 回合在跑时可核对发送编号`);
      const file = await upload('说明.txt');
      const repeatText = 'repeat', first = await say(id, repeatText, 'tell'), second = await say(id, repeatText, 'tell');
      const withdraw = steerId => call('DELETE', '/api/steer', { sessionId: id, text: repeatText, steerId });
      const a = first.json?.steerId, b = second.json?.steerId;
      ok(a && b && a !== b, 'S2 equal sends have separate receipts');
      ok((await withdraw()).status === 409, 'S2 an ambiguous withdrawal leaves both messages waiting');
      ok((await withdraw(b)).json?.remaining === 1 && (await withdraw(b)).json?.ok === false && (await withdraw(a)).json?.remaining === 0,
        'S2 withdrawing the second message twice leaves the first available');
      const queuedIds = [];
      let queueId;
      for (const [i, door] of ['stream', 'run', 'tell'].entries()) {
        const steered = await say(id, `插一句${i}`, door, i === 1 ? { attachments: [file], workRef: { ...workRef, ref: workRef.ref.slice(0,-1) + '2' } } : {});
        queuedIds.push(steered.json?.steerId);
        if (i === 1) queueId = steered.json?.queueId;
        ok(q(note('busy ' + door, shape(steered))) === q([200, 'steer']) && steered.json.queued === i + 1, `S2 ${who} 在跑时写 ${door}:插进这一回合(got ${q(steered.json)})`);
      }
      const duplicate = await say(id, '插一句1', 'tell', { attachments: [file], workRef:null });
      const follow = await fetch(base + '/api/chat/follow?sessionId=' + id, { headers: { 'x-wcw-token': token } });
      let more = 4, full;
      do full = await say(id, '再插' + more, 'run'); while (full.status === 200 && ++more < 60);
      const refusedText = '再插' + more;
      ok(q(note('busy full', shape(full))) === q([409, 'steer.queue_full']), `S2 ${who} 插不进去时是引擎给的那个码(got ${q(shape(full))})`);
      // 带不过去的,各说各的原因:太长、附件太多。
      const long = await say(id, '长'.repeat(33000), 'run'), many = await say(id, '看这些', 'run', { attachments: Array.from({ length: 13 }, () => file) });
      ok(q(note('busy long', shape(long))) === q([400, 'thread.words_too_long']) && long.json.error.params.maxChars === 32000 && q(note('busy many', shape(many))) === q([400, 'thread.files_unusable']), `S2 ${who} 太长、附件太多:各有各的话(got ${q([long.json, many.json])})`);
      held.get(slow)(); const drained = await running;
      const waiting = JSON.parse((await follow.text()).split('\n')[0]).waiting.filter(row => row.text === '插一句1');
      ok(duplicate.json?.queueId && duplicate.json.queueId !== queueId && q(waiting.map(row => row.queueId)) === q([queueId, duplicate.json.queueId]), 'S2 重回线程时，两句相同的带附件插话各自保留排队编号');
      ok(waiting[0]?.work?.ref === workRef.ref.slice(0,-1) + '2' && waiting[1]?.work === null, 'Equal queued words keep the version and explicit removal in the follow snapshot');
      const echoed = drained.events.filter(event => event.type === 'steered');
      ok(queuedIds.every((steerId, i) => steerId && echoed[i]?.steerId === steerId), 'S2 delivery echoes carry the queue receipt IDs in order');
      const worked = await idle(id), steeredRows = worked.messages.filter(m => m.steered);
      ok(steeredRows.some(m => m.queueId === duplicate.json.queueId && m.meta?.workRef === null), 'A withdrawn reference stays absent in the transcript');
      const steeredRef = workRef.ref.slice(0,-1) + '2';
      ok(steeredRows.some(m => m.content === '插一句1' && m.meta?.workRef?.ref === steeredRef), 'A saved steer keeps its version for replay');
      ok(fake.requests.some(r => r.messages.some(m => m.role === 'user' && JSON.stringify(m.content).includes(steeredRef) && JSON.stringify(m.content).includes('插一句1'))),
        'A queued message can refer to a version alongside its attachment');
      ok(queueId && drained.events.some(e => e.type === 'steered' && e.text === '插一句1' && e.queueId === queueId) &&
        steeredRows.some(m => m.content === '插一句1' && m.queueId === queueId), `S2 ${who} 带附件的排队回执、注入事件和线程记录可按编号核对`);
      ok(worked.messages.some(m => m.role === 'user' && m.content === slow && m.sendId === 'stream1'), `S2 ${who} 回合结束后仍能核对发送编号`);
      ok(kills() === quiet && steeredRows.length === more && steeredRows.some(m => (m.attachments || []).some(a => a.name === '说明.txt')) && !texts(worked).includes(refusedText), `S2 ${who} 回合没被顶掉,收下的每一句都在、附件跟着,没收的那句不在(got ${q(steeredRows.map(m => [m.content, (m.attachments || []).length]))})`);
      note('steered', steeredRows.map(m => [m.content, (m.attachments || []).map(a => a.name)]));

      // S3 在等回答
      for (const door of ['stream', 'run', 'tell']) {
        const asking = say(id, '问我一件事', 'stream');
        await waits(id, 'answer');
        const asked = ((await call('GET', '/api/interventions?sessionId=' + id)).json?.pending || []).map(p => p.id);
        const files = await say(id, '看附件', door, { attachments: [file], asked });
        ok(q(note('answer+files ' + door, shape(files))) === q([409, 'thread.answer_text_only']) && (await read(id)).relay.channel === 'answer', `S3 ${who} ${door}:带附件的不当答案,那道题还等着(got ${q(shape(files))})`);
        const button = await say(id, '请接着做', door, { asked: ['ask_someone_else'] }), unseen = await say(id, '好,继续', door);
        ok(q(note('answer unseen ' + door, [shape(button), shape(unseen)])) === q([[409, 'thread.waits_answer'], [409, 'thread.waits_answer']]) && (await read(id)).relay.channel === 'answer', `S3 ${who} ${door}:没看见那道题的话、按钮的话不当答案,题还等着(got ${q([shape(button), shape(unseen)])})`);
        const answered = await say(id, '走 A', door, { asked }), done = await asking;
        const told = JSON.stringify(done.events.filter(e => e.type === 'tool_result'));
        ok(q(note('answer ' + door, shape(answered))) === q([200, 'answer']) && told.includes('走 A'), `S3 ${who} ${door}:这句话就是答案(got ${q(answered.json)})`);
        const s = await idle(id);
        ok(!texts(s).includes('走 A') && !texts(s).includes('看附件') && !texts(s).includes('请接着做') && !texts(s).includes('好,继续') && kills() === quiet, `S3 ${who} ${door}:没有另起一句话,也没有停掉谁`);
      }

      // S4 在等批准
      const asks = say(id, '做一件要批准的事', 'stream');
      await waits(id, 'permission');
      for (const door of ['stream', 'run', 'tell']) { const refused = await say(id, '可以,做吧', door); ok(q(note('permission ' + door, shape(refused))) === q([409, 'thread.waits_permission']), `S4 ${who} ${door}:一句「可以」不是批准(got ${q(shape(refused))})`); }
      const pending = (await call('GET', '/api/interventions?sessionId=' + id)).json?.pending || [];
      ok(pending.length === 1 && pending[0].type === 'permission' && !fs.existsSync(path.join(cwds[who], 'asked.txt')), `S4 ${who} 那个申请还原样等着,什么都没做`);
      await call('POST', '/api/permission/decision', { requestId: pending[0].id, behavior: 'deny' }); await asks;
      ok(!texts(await idle(id)).some(text => text.includes('可以,做吧')), `S4 ${who} 那句话没有进线程`);

      // S5 同一刻两句,页面写的又不一样
      const both = await Promise.all([say(id, '慢-甲' + who, 'run'), say(id, '慢-乙' + who, 'run')]);
      ok(both.filter(r => r.json?.channel === 'turn').length === 1 && both.filter(r => r.json?.channel === 'steer').length === 1, `S5 ${who} 一句开了回合,一句进了那一回合(got ${q(both.map(shape))})`);
      const letGo = setInterval(() => { for (const go of held.values()) go(); }, 50);
      const pair = await until(async () => { const s = await idle(id); return s && ['慢-甲', '慢-乙'].every(w => texts(s).includes(w + who)) ? s : null; });
      clearInterval(letGo);
      ok(Boolean(pair) && kills() === quiet, `S5 ${who} 两句都在线程里,没有回合被顶掉`);
      note('pair', both.map(shape).map(String).sort());

      // S6 话是谁说的
      const head = await read(id), mine = head.session.messages.filter(m => m.role === 'user' && /第二句|慢-/.test(m.content));
      ok(mine.length >= 3 && mine.every(m => m.meta?.origin === undefined), `S6 ${who} 右栏里打的字也是你说的,不带管家的标(got ${q(mine.map(m => m.meta))})`);
      ok((who === 'user') === (head.session.launchedBy === undefined && head.session.createdBy === undefined), `S6 ${who} 是谁开的,还是谁开的(got ${q([head.session.launchedBy, head.session.createdBy])})`);

      // S7 递不进去
      const was = (await idle(id)).engineRoute;
      await call('PATCH', '/api/sessions/' + id, { engineRoute: { engine: 'openai', providerId: 'gone', model: 'gone-model' } });
      const listed = JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8')).providers;
      await call('POST', '/api/config', { providers: listed.filter(p => p.id !== 'gone') });
      const lost = await say(id, '这句递不进去', 'run');
      note('not started', shape(lost));
      ok(lost.status === 409 && lost.code === 'thread.not_started' && !texts(await idle(id)).includes('这句递不进去'), `S7 ${who} 端点用不了:明说没递进去,线程里也没有它(got ${q(lost.json)})`);
      await call('PATCH', '/api/sessions/' + id, { engineRoute: was || { engine: 'openai', providerId: 'fake', model: 'fake-model' } });
      await call('POST', '/api/config', { providers: listed });
      seen[who] = log;
    }
    ok(q(seen.user) === q(seen.steward) && JSON.stringify(seen.user) === JSON.stringify(seen.steward), `S8 两条线程的每一步结果逐项相同(got ${JSON.stringify(seen.user.map((row, i) => (JSON.stringify(row) === JSON.stringify(seen.steward[i]) ? null : [row, seen.steward[i]])).filter(Boolean))})`);

    // S10 文件被占着
    if (process.platform === 'win32') {
      const id = threads.user, sessions = path.join(home, 'sessions'), all = () => fs.readdirSync(sessions).filter(name => /^sess_[^.]+\.json$/.test(name)).sort().join(' ');
      for (const [what, end, doors] of [['正文', '.messages.ndjson', ['stream', 'run']], ['头', '.json', ['stream', 'run', 'tell']]]) {
        await idle(id);
        const before = all(), letGo = await holdFile(path.join(sessions, id + end)), got = [];
        for (const door of doors) got.push([door, await say(id, '占着时说的' + end + door, door)]);
        if (letGo) await letGo();
        ok(Boolean(letGo) && got.every(([, r]) => r.status === 503 && r.code === 'storage.read_failed' && r.json.error.params.file === id + '.json'), `S10 ${what}被占着:明说现在读不了(got ${q(got.map(([door, r]) => [door, r.status, r.stream ? 'stream' : r.code]))})`);
        const after = all(), asked = fake.requests.some(r => JSON.stringify(r.messages).includes('占着时说的')), stored = texts(await idle(id)).some(text => text.startsWith('占着时说的'));
        ok(after === before && !asked && !stored, `S10 ${what}被占着:没有另开线程,没有问过模型,原来的线程里也没有这句话(got ${q([after === before, asked, stored])})`);
        const again = await say(id, '放开之后' + end, 'stream');
        ok(again.stream && texts(await idle(id)).includes('放开之后' + end), `S10 ${what}放开之后,照旧接着说`);
      }
    } else console.log('SKIP S10 独占打开只在 Windows 上有');

    // 不合法的请求
    const id = threads.user;
    for (const [name, body, want] of [['坏编号', { sessionId: '../config', message: 'x', whenIdle: 'run' }, [400, 'session.id_invalid']], ['没有话', { sessionId: id, message: '  ', whenIdle: 'run' }, [400, 'request.field_required']],
      ['没说怎么开', { sessionId: id, message: 'x' }, [400, 'request.field_required']], ['没有这条线程', { sessionId: 'sess_0000000000000000', message: 'x', whenIdle: 'run' }, [404, 'session.not_found']], ['管家自己', { sessionId: 'steward', message: 'x', whenIdle: 'stream' }, [403, 'steward.forbidden']]]) {
      const r = await call('POST', '/api/chat/say', body);
      ok(r.status === want[0] && r.code === want[1], `S9 ${name}:${want.join(' ')}(got ${r.status} ${r.code})`);
    }
    ok((await call('POST', '/api/chat/say', { sessionId: id, message: 'x', whenIdle: 'tell' }, { 'x-wcw-token': 'wrong', origin: base })).status === 403, 'S9 浏览器没带对的令牌:403');
    await call('POST', '/api/config', { stewardEnabledV1: false });
    ok((await say(id, '管家关了也能说', 'run')).json?.channel === 'turn' && texts(await idle(id)).includes('管家关了也能说'), 'S9 关了管家,对线程说话照旧');
  } catch (error) { runner.fail('fatal: ' + (error && error.stack || error)); }
  finally {
    for (const go of held.values()) go();
    for (const ps of holders) ps.kill();
    if (child && child.exitCode === null) { const gone = new Promise(resolve => child.once('close', resolve)); killOwnTree(child); await gone; }
    await fake.close();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 句柄 */ }
  }
  runner.done({ exit: true });
})();
