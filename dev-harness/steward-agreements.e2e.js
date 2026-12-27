'use strict';
// What was agreed with the steward, on a real server whose clock is moved (plan 170, item 6). In about half a minute:
//   [held]    the person says "leave that thread alone until tomorrow". He speaks in the thread himself: that runs. The thread stops in the middle of
//             its plan - and the steward does not go on with it, says which sentence holds it back, and a scheduled task does not get into it either.
//             In that wake the played steward writes the same sentence down again with a day two minutes from now: nothing changes.
//   [around]  he asks about the weather, and the steward tries to run the scheduled task and to make a new one for that thread: both are refused.
//   [kept]    after seven summaries that keep nothing, the wish and the promise of the steward are still in the request.
//   [then]    the day comes: the thread goes on by itself, and the steward hears of it once.
//   [ended]   he takes a wish back in the talk: the words change nothing, the button under the answer does, and then it is no longer sent.
//   [let go]  a hold out of a short sentence beside something else. Then his whole message is "that one may go on": the steward only says yes, and the
//             program lets the thread go and says so in a line under the answer.
//   [off]     with the steward switched off, a task that the person made himself runs, although its thread was to be left alone.
// Red before: there was no such list, so the thread went on at once ([held]) and the promise was gone after the first summary ([kept]).
//   RUYI_TEST_SERVER_JS=<server.js>   the same test on another server
require('./lib/self-isolate-home.js');
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('./lib/fake-openai-provider');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const t = createRunner('STEWARD AGREEMENTS'), { ok } = t, sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-agreed-')), DATA = path.join(ROOT, 'data'), WORK = path.join(ROOT, 'work');
for (const dir of [DATA, WORK]) fs.mkdirSync(dir, { recursive: true });
const SERVER = path.resolve(process.env.RUYI_TEST_SERVER_JS || path.join(__dirname, '..', 'ruyi-workbench', 'app', 'server.js'));

const HOLD = '合同清单那条，明天下午三点前别动', WISH = '以后给王经理的邮件你永远不要自己发', PROMISE = '三份都齐了以后合成一张总表', BACK = '王经理的邮件现在可以由你发了', CONTINUE = '请继续完成上一个未完成的任务。', OFF = '会议纪要那条先别动，等我回来', BRIEF = '周报先别动。帮我看看明天的天气', FREE = '周报可以动了';
const textOf = message => typeof message.content === 'string' ? message.content : Array.isArray(message.content) ? message.content.map(part => part.text || '').join('') : '';
let thread = '', now = 0, summaries = 0, lastRequest = [], results = [], wishId = '', wakes = [], again = null, taskId = '', report = '';
const WEATHER = '今天的天气怎么样';
const promiseWakes = [], OPEN = '核对总表页码';
let moved = false, openWakes = 0;
const threadHeard = [];                                      // what reached the working thread, in order
const wall = ms => { const at = new Date(ms), two = value => String(value).padStart(2, '0'); return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`; };
const tomorrow = () => { const at = new Date(now); at.setDate(at.getDate() + 1); at.setHours(15, 0, 0, 0); return at.getTime(); };
const later = (title, sessionId, minutes) => ({ title, schedule: { kind: 'once', date: wall(now + minutes * 60000).slice(0, 10), at: wall(now + minutes * 60000).slice(11) }, payload: { kind: 'prompt', text: title }, target: { mode: 'existing-session', sessionId } });
const PROSE = '合同里的数量、单价和交期已经逐项对过，差异都标在备注里。';

function answer(req) {
  const messages = req.body.messages || [], last = textOf(messages.at(-1) || {}), chars = JSON.stringify(messages).length + JSON.stringify(req.body.tools || '').length;
  const finish = text => [...textFrames(text), usageFrame({ prompt_tokens: Math.round(chars / 2), completion_tokens: text.length })];
  if (/压缩成一份交接笔记/.test(last)) { summaries += 1; return finish('①用户的要求和禁止\n- 无\n②已经做出的决定\n- 开了一条线程。\n③已经递出去的话\n- 无\n④仍未完成的事项\n- 无'); }
  const system = messages.filter(message => message.role === 'system').map(textOf).join('\n'), from = messages.findLastIndex(message => message.role === 'user'), after = messages.slice(from + 1), step = after.filter(message => message.role === 'tool').length;
  const said = textOf(messages[from] || {}).split('[本条消息发送于')[0];   // what follows is written by the program: the list, the overview
  if (!/我是如意/.test(system)) {
    if (!req.body.tools?.length) return finish('合同清单');
    if (!step) threadHeard.push(said.split('\n')[0]);
    const done = threadHeard.length > 2;                     // the first turn and the one of the person leave the plan unfinished
    return step ? finish(done ? '全部做完了。' : '第一步做完了，还剩两步。') : toolCallFrames('todo_write', { items: ['核对', '汇总', '交付'].map((text, i) => ({ id: 's' + i, text, status: done || i < threadHeard.length - 1 ? 'done' : 'pending' })) }, 'todo_' + threadHeard.length);
  }
  lastRequest = messages;
  const call = (name, args) => toolCallFrames(name, args, `call_${wakes.length}_${step}`), say = text => finish(JSON.stringify({ say: text, why: '清单', acts: [], actions: [] }));
  const movePromise = () => call('steward_agreement', { action: 'add', kind: 'promise', text: PROMISE, until: wall(now + 5 * 60000) });
  if (said.startsWith(PROMISE)) return step ? say('记下了。') : movePromise();
  if (said.startsWith('收到。')) return say('好的。');
  if (said.startsWith('[收件箱]')) {
    if (!step && said.split('\n').some(line => line.includes('没完的事到时间了') && line.includes(OPEN))) openWakes++;
    const notices = said.split('\n').filter(line => line.includes('答应用户的事到时间了') && line.includes(PROMISE));
    if (notices.length) {
      if (!step) promiseWakes.push(notices.length);
      if (promiseWakes.length === 3) { req.open(); return; }
      if (moved) return say('看过了。');
      if (!step) return movePromise();
      if (step === 1) return call('steward_agreement', { action: 'add', kind: 'open', text: OPEN, until: wall(now + 5 * 60000) });
      moved = true;
      req.open(); return;   // Keep this turn open until the next message interrupts it.
    }
    if (step) { again ||= textOf(after.at(-1)); return say('看过了。'); }
    wakes.push({ text: said, at: now });
    return again === null && said.includes(thread) ? (again = '', call('steward_agreement', { action: 'add', kind: 'hold', sessionId: thread, quote: HOLD, until: wall(now + 120000) })) : say('看过了。');
  }
  if (step) results.push(textOf(after.at(-1)));
  if (said.includes(WEATHER) && step < 3) return [() => call('steward_thread_continue', { sessionId: thread, message: '接着做' }), () => call('steward_schedule_run_now', { id: taskId }), () => call('steward_schedule_create', later('再补一次', thread, 3))][step]();
  if (said.startsWith(BRIEF)) return step ? say('好。') : call('steward_agreement', { action: 'add', kind: 'hold', sessionId: report, quote: '周报先别动' });
  if (said.startsWith(FREE)) return say('好的。');
  if (said.startsWith(WISH)) return [() => call('steward_agreement', { action: 'add', kind: 'wish', quote: WISH }),
    () => call('steward_agreement', { action: 'add', kind: 'promise', text: PROMISE }), () => say('记下了。')][step]();
  if (said.includes(HOLD)) return step ? say('记下了。') : call('steward_agreement', { action: 'add', kind: 'hold', sessionId: thread, quote: HOLD, until: wall(tomorrow()) });
  if (said.includes(OFF)) return step ? say('好。') : call('steward_agreement', { action: 'add', kind: 'hold', sessionId: thread, quote: OFF });
  if (said.includes(BACK)) return step ? say('要收掉，按下面那枚。') : call('steward_agreement', { action: 'end', id: wishId });
  return say(PROSE.repeat(500));                             // a talkative steward: the talk is full after a few sentences
}

let server = null, port = 0, question = 0;
const waiting = new Map();
const clock = message => new Promise((resolve, reject) => {
  const id = ++question, timer = setTimeout(() => { waiting.delete(id); reject(new Error('the server does not answer the clock')); }, 20000);
  waiting.set(id, reply => { clearTimeout(timer); now = reply.now; resolve(reply); });
  server.send({ ...message, id });
});
const token = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'runtime.json'), 'utf8')).token || ''; } catch { return ''; } };
async function request(method, route, body) {
  const reply = await fetch(`http://127.0.0.1:${port}${route}`, { signal: AbortSignal.timeout(60000), method, headers: { 'x-wcw-token': token(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await reply.text(); let json = null; try { json = JSON.parse(text); } catch { /* a stream */ } return { status: reply.status, json, text };
}
const say = message => request('POST', '/api/steward/message', { message });
async function until(done, ms) { for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await done()) return true; return Boolean(await done()); }
const rows = (...name) => { try { return fs.readFileSync(path.join(DATA, ...name), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const sent = words => lastRequest.some(message => textOf(message).includes(words));

(async () => {
  const fake = await startFakeProvider({ handler: req => { try { return answer(req); } finally { fake.requests.length = 0; } } });
  try {
    fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({
      configSchema: 7, activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'auto', includeWorkbenchMcp: false, defaultWorkspace: WORK, recentWorkspaces: [], locale: 'zh-CN',
      subagentMaxPerTurn: 0, killOnDisconnect: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: true, schedulerEnabledV1: true, stewardThreadBriefV1: false,
      stewardMaxTurnsPerHour: 200, stewardMaxCostPerDay: 0, stewardGlobalMaxCostPerDay: 0, stewardPollMs: 5000,
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }], contextWindow: 70000 }],
    }));
    const morning = new Date(); morning.setDate(morning.getDate() + 1); morning.setHours(8, 5, 0, 0);
    port = await getFreePort();
    server = cp.spawn(process.execPath, ['--require', path.join(__dirname, 'lib', 'steward-clock.cjs'), SERVER, 'serve', '--port', String(port)], { cwd: path.join(__dirname, '..', 'ruyi-workbench'), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      env: { ...process.env, RUYI_HOME: DATA, WIN_CLAUDE_WORKBENCH_HOME: DATA, STEWARD_CLOCK_OFFSET_MS: String(morning - Date.now()), WCW_SCHEDULER_TICK_MS: '100' } });
    server.stderr.on('data', data => { if (process.env.SHOW) process.stdout.write('[server] ' + data); });
    server.on('message', reply => { waiting.get(reply.id)?.(reply); waiting.delete(reply.id); });
    ok(await until(() => request('GET', '/api/status').then(reply => reply.status === 200, () => false), 40000), '[set up] the server answers');
    await clock({});

    thread = (await request('POST', '/api/sessions', { title: '合同清单', cwd: WORK })).json.session.id;
    await request('PATCH', '/api/sessions/' + thread, { stewardWatch: true });
    const task = await request('POST', '/api/scheduler/tasks', { title: '每半小时补一次', schedule: { kind: 'cron', expr: '*/30 * * * *' }, payload: { kind: 'prompt', text: '补一遍清单' }, target: { mode: 'existing-session', sessionId: thread } });
    ok(task.status < 300, '[set up] a scheduled task that writes into that thread (' + task.status + ')');
    await say(HOLD + '。'); await say(WISH + '。');
    ok(results.length === 3 && results.every(text => /"ok":\s*true/.test(text)), '[held] the steward has written down three things: ' + results.join(' | ').slice(0, 300));
    wishId = (/"id":\s*"(agr_[\w-]+)"/.exec(results[1] || '') || [])[1] || '';

    // The person speaks in the thread himself.
    const spoke = await request('POST', '/api/chat/say', { sessionId: thread, message: '先做第一步', whenIdle: 'run' });
    ok(spoke.status === 200 && await until(() => threadHeard.length === 1, 10000), '[held] the person himself is not held back');
    ok(await until(() => wakes.some(row => row.text.includes(thread)), 20000), '[held] the steward hears that the thread stopped');
    await sleep(1500);
    const held = (await request('GET', '/api/steward/agreements')).json?.entries?.find(row => row.kind === 'hold');
    ok(/needs_person/.test(again || '') && held?.until === wall(tomorrow()) && held.text === HOLD, `[held] in a wake without him the same sentence with an earlier day changes nothing (${held?.until}; ${String(again).slice(0, 200)})`);
    ok(threadHeard.length === 1 && wakes.some(row => /说好了先别动这条线程/.test(row.text) && row.text.includes(HOLD)), `[held] the thread is left alone, and the steward is told which sentence it is (${JSON.stringify(threadHeard)})`);
    await clock({ advance: 30 * 60 * 1000 });
    const fires = () => rows('scheduler', 'fires-v1.ndjson').filter(row => row.phase === 'reconciled');
    ok(await until(() => fires().length > 0, 15000) && fires()[0].outcome === 'skipped' && fires()[0].error === 'agreed_hold' && threadHeard.length === 1, '[held] the scheduled task does not get in either, and its history says why: ' + JSON.stringify(fires()[0] || null).slice(0, 300));
    results = []; taskId = task.json?.task?.id; await say(WEATHER); await sleep(500);
    ok(results.length === 3 && results.every(text => /agreed_hold/.test(text)) && threadHeard.length === 1, '[around] neither a message, nor the task run now, nor a new task gets into the thread: ' + results.map(text => text.slice(0, 160)).join(' | '));
    await request('DELETE', '/api/scheduler/tasks/' + taskId);

    for (let i = 0; i < 60 && summaries < 7; i++) await say(`第 ${i} 句：现在到哪一步了？`);
    await say('好的。');
    ok(summaries >= 7, `[kept] the talk was summarised ${summaries} times`);
    ok(sent(HOLD) && sent(WISH) && sent(PROMISE), `[kept] all three are in the last request (${[HOLD, WISH, PROMISE].map(sent)})`);

    const before = wakes.length; await clock({ advance: tomorrow() - now + 60 * 1000 });
    ok(await until(() => threadHeard.length >= 2, 25000) && threadHeard[1].startsWith(CONTINUE), `[then] the day has come and the thread goes on (${JSON.stringify(threadHeard)})`);
    await until(() => wakes.slice(before).some(row => /「先别动」到时间了/.test(row.text)), 10000); await sleep(6500);
    ok(wakes.slice(before).filter(row => /「先别动」到时间了/.test(row.text)).length === 1, '[then] the steward hears of it once');
    ok(wakes.slice(before).flatMap(row => row.text.split('\n')).filter(line => line.includes('监工恢复') && line.includes(thread)).length === 1, '[then] the unfinished turn appears once with the release');

    results = []; const reply = (await say(BACK + '。')).text.split('\n').filter(Boolean).map(line => JSON.parse(line)).find(row => row.type === 'steward_reply'), act = reply?.acts?.[0];
    const wish = async () => ((await request('GET', '/api/steward/agreements')).json?.entries || []).find(row => row.id === wishId);
    ok(/propose_required/.test(results[0] || '') && (await wish())?.text === WISH && reply?.acts.length === 1 && act.label === '拿掉这条要求' && act.need === 'agreed_wish' && act.about === WISH, '[ended] his words change nothing, and the button for it stands under the answer: ' + JSON.stringify(reply?.acts || null).slice(0, 300));
    const pressed = await request('POST', '/api/steward/act', { act }); ok(pressed.json?.executed === true && !await wish(), '[ended] one press: ' + pressed.text.slice(0, 200));
    await say('还有别的吗？'); const list = (await request('GET', '/api/steward/agreements')).json?.entries || [];
    ok(!lastRequest.some(message => /用户的要求[^\n]*你永远不要自己发/.test(textOf(message))) && !list.some(row => row.id === wishId) && list.some(row => row.kind === 'promise'), '[ended] it is no longer sent and no longer on the page, the promise still is');

    const answered = async message => (await say(message)).text.split('\n').filter(Boolean).map(line => JSON.parse(line)).find(row => row.type === 'steward_reply');
    report = (await request('POST', '/api/sessions', { title: '周报', cwd: WORK })).json.session.id; await request('PATCH', '/api/sessions/' + report, { stewardWatch: true });
    const line = reply => { const result = reply?.actions?.[0]?.result || {}; return [reply?.actions?.length, result.kind, result.title, result.ended === true]; }, on = async () => ((await request('GET', '/api/steward/agreements')).json?.entries || []).some(row => row.sessionId === report);
    ok(JSON.stringify(line(await answered(BRIEF))) === '[1,"hold","周报",false]' && await on(), '[let go] four characters beside another sentence are enough, and the answer says which thread is held');
    ok(JSON.stringify(line(await answered(FREE))) === '[1,"hold","周报",true]' && !await on(), '[let go] his permission ends it although the steward called nothing, and the answer says so');

    const promise = () => {
      try { return JSON.parse(fs.readFileSync(path.join(DATA, 'steward', 'agreements-v1.json'), 'utf8')).entries.find(row => row.kind === 'promise' && row.text === PROMISE); }
      catch { return null; }
    };
    await clock({}); await say(PROMISE);
    const pollPromise = async () => { await clock({ advance: 6 * 60000 }); await request('POST', '/api/steward/start', {}); };
    await pollPromise();
    ok(await until(() => moved && promise()?.until === wall(now + 5 * 60000), 15000), '[promise] the first reminder moves the deadline during its turn');
    await pollPromise();
    ok(await until(async () => (await request('GET', '/api/steward/state')).json?.queued >= 2, 15000), '[promise] both new reminders are waiting');
    const open = (await request('GET', '/api/steward/agreements')).json.entries.find(row => row.text === OPEN);
    ok(open && (await request('POST', '/api/steward/agreements/remove', { id: open.id })).json.ok, '[open] the queued item is removed');
    await say('收到。');
    ok(await until(() => promise()?.toldAt, 15000) && promiseWakes.join() === '1,1', '[promise] the next turn hears and acknowledges only the current deadline');
    ok(openWakes === 0, '[open] the removed reminder stays out of the inbox message');
    await clock({}); await say(PROMISE);
    ok(promise()?.until === wall(now + 5 * 60000) && !promise()?.toldAt, '[stop] another deadline is pending');
    await pollPromise();
    ok(await until(() => promiseWakes.length === 3, 15000), '[stop] the reminder is running');
    await request('POST', '/api/steward/stop', {});
    ok(await until(() => promise()?.toldAt, 5000), '[stop] the stopped reminder is acknowledged');
    await request('POST', '/api/steward/start', {});

    const notes = (await request('POST', '/api/sessions', { title: '会议纪要', cwd: WORK })).json.session.id; thread = notes;
    const mine = await request('POST', '/api/scheduler/tasks', later('写会议纪要', notes, 6)); results = []; await say(OFF + '。');
    ok(mine.status < 300 && /"ok":\s*true/.test(results[0] || ''), '[off] his own task, and after it the sentence: ' + (results[0] || '').slice(0, 160));
    await request('POST', '/api/config', { stewardEnabledV1: false }); await clock({ advance: 7 * 60000 });
    ok(await until(() => fires().at(-1)?.title === '写会议纪要', 20000) && fires().at(-1).outcome === 'succeeded' && threadHeard.some(text => text.startsWith('写会议纪要')), '[off] the steward is switched off: his task runs (' + JSON.stringify(fires().at(-1) || null).slice(0, 200) + ')');
    ok(fake.errors.length === 0, '[frame] the played models had no mistake of their own' + (fake.errors[0] ? ': ' + fake.errors[0].stack : ''));
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally {
    if (server) killOwnTree(server);
    await fake.close(); await sleep(300);
    try { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a file of the server is still open: the folder is in the temporary one */ }
  }
  t.done({ exit: true });
})();
