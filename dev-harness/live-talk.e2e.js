#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0 live talk against a real server (13ce, docs/architecture/live-talk.md). The speech component and the models are stand-ins.
//   A  as shipped every way in is shut, and without the token as well
//   B  what the open microphone brings goes only to a component of this computer that sends nothing out; the words are in no log and in no usage
//   C  to whom: a rule, then the model of the thread, then the steward's; no thread hears of a sentence before that is settled
//   D  a model that hangs, talks or is gone; protection before sending; no model at all
//   E  the recognizer crashes or hangs: it runs again before the next word is said, for that may be "stop"
// "Stop" with mouse and keyboard in use is held by desktop-stop-key.e2e.js, section G.
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { createRunner } = require('./lib/harness');
const { fixtureChildEnv } = require('./lib/fixture-home');
const { getFreePort } = require('./free-port.js');
const { killOwnTree } = require('./lib/kill-own-tree');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const { talkFixture } = require('./lib/fake-talk-page');

const t = createRunner('LIVE TALK');
const { ok } = t, WB = path.resolve(__dirname, '../ruyi-workbench'), sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const textOf = content => (typeof content === 'string' ? content : (content || []).map(part => part.text || '').join(''));
const WAV = Buffer.concat([Buffer.from('RIFF----WAVEfmt '), Buffer.alloc(3000, 7)]), SECRET = '第三季度的底价是四百万';

(async () => {
  const isolated = fixtureChildEnv({ perTest: true }), HOME = isolated.home, WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK, { recursive: true });
  const quiet = await talkFixture(), loud = await talkFixture({ id: 'sends-out', sendsOut: true });
  for (const file of fs.readdirSync(path.join(loud.serverEnv.RUYI_TOOLBOX_HOME, 'components'))) fs.copyFileSync(path.join(loud.serverEnv.RUYI_TOOLBOX_HOME, 'components', file), path.join(quiet.serverEnv.RUYI_TOOLBOX_HOME, 'components', file));
  const says = { thread: 'M', steward: 'S' }, looked = [];
  const fake = await startFakeProvider({ handler(req) {
    const system = textOf(req.messages[0]?.content), who = /^你是如意里的一个对话/.test(system) ? 'thread' : /^你是如意的管家，看得见全部的对话/.test(system) ? 'steward' : '';
    if (!who) return textFrames(req.stream ? '好了。' : '{"title":"t","gist":"g"}');
    looked.push({ who, system, words: textOf(req.messages.at(-1).content), model: req.body.model });
    if (says[who] === 'hang') return undefined;
    return says[who] === 'gone' ? { status: 500, json: { error: { message: 'gone' } } } : textFrames(says[who]);
  } });
  const row = id => ({ id, label: id, type: 'openai-compat', baseUrl: fake.url, apiKey: 'synthetic', model: id + '-model', models: [{ id: id + '-model', label: id, contextWindow: 200000 }] });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 14, version: '1.0.0', permissionMode: 'bypass', defaultWorkspace: WORK, activeProvider: 'fake', locale: 'zh-CN', autoImportClaudeCodeMcp: false, enableMcpDropIn: false, includeWorkbenchMcp: false,
    stewardEnabledV1: true, stewardThreadBriefV1: false, stewardProviderId: 'chief', stewardModel: 'chief-model', desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false }, providers: [row('fake'), row('chief')] }));
  const port = await getFreePort(), server = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, stdio: 'ignore', env: { ...process.env, ...isolated.env, ...quiet.serverEnv, RUYI_HOME: HOME, WIN_CLAUDE_WORKBENCH_HOME: HOME } });
  let token = '';
  const request = async (method, route, body, { own = token, type = 'application/json' } = {}) => {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': type, ...(own ? { 'x-wcw-token': own } : {}) }, ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? body : JSON.stringify(body) }), signal: AbortSignal.timeout(60000) }), json = await response.json().catch(() => null);
    return { status: response.status, json, code: json?.code || json?.error?.code || json?.errorInfo?.code || '' };
  };
  const until = async (test, ms = 30000) => { const end = Date.now() + ms; for (;;) { const got = await test(); if (got || Date.now() > end) return got; await sleep(50); } };
  const hear = (own = token) => request('POST', '/api/talk/hear', WAV, { own, type: 'audio/wav' }), aim = (message, extra = {}) => request('POST', '/api/talk/aim', { message, ...extra }).then(got => ({ ...got.json, status: got.status }));
  try {
    ok(await until(async () => { try { const run = JSON.parse(fs.readFileSync(path.join(HOME, 'runtime.json'), 'utf8')); token = run.token; return (await request('GET', '/health')).status === 200; } catch { return false; } }), 'A0 the server is up');
    const ear = async () => (await request('GET', '/api/talk/ear')).json;

    /* ── A ── */
    ok(await until(async () => (await ear())?.local === true), 'A1 there is an ear on this computer'); const first = await ear();
    ok(first.on === false && first.component === 'toolbox-asr-stream' && first.name === '如意' && first.sounds.latin === 'ruyi', `A2 off as shipped (${first.component})`);
    const shut = [await hear(), await request('POST', '/api/talk/aim', { message: '你好' })];
    ok(shut.every(one => one.status === 409 && one.code === 'talk.off') && quiet.clips() === 0 && looked.length === 0, `A3 no sound and no word goes anywhere (${shut.map(one => one.status + ' ' + one.code)})`);
    await request('POST', '/api/config', { liveTalk: true });
    const strangers = [await hear('wrong'), await request('POST', '/api/talk/aim', { message: '你好' }, { own: '' }), await request('GET', '/api/talk/ear', undefined, { own: '' }), await request('POST', '/api/talk/quiet', {}, { own: '' })];
    ok(strangers.every(one => one.status === 401 || one.status === 403), `A4 the token is asked for (${strangers.map(one => one.status)})`);

    /* ── B ── */
    quiet.hears(SECRET); const heard = await hear();
    ok(heard.json?.text === SECRET && quiet.clips() === 1 && loud.clips() === 0, `B1 heard by the component that keeps it here (${JSON.stringify(heard.json)})`);
    ok((await request('POST', '/api/talk/hear', Buffer.alloc(2 * 1024 * 1024 + 10), { type: 'audio/wav' })).code === 'talk.too_long' && quiet.clips() === 1, 'B2 more than a minute at once is refused');
    await request('POST', '/api/config', { asrProviderId: 'toolbox-sends-out', asrModel: 'clip' });
    ok((await hear()).json?.text === SECRET && loud.clips() === 0, 'B3 also when another one was chosen for writing into the box');

    /* ── C ── */
    const make = async title => (await request('POST', '/api/sessions', { title, cwd: WORK })).json.session.id, turn = (sessionId, message) => request('POST', '/api/chat/stream', { sessionId, message, cwd: WORK });
    const sheet = await make('三张销售表合成周报'), page = await make('产品页翻译'); await turn(sheet, '把三张表合起来'); await turn(page, '翻译产品页');
    const known = await until(async () => { says.steward = '1'; const got = await aim('随便一句', { sessionId: sheet }); return got.to; }); ok(known === 'here', `C0 (${known})`); looked.length = 0;
    const size = async id => (await request('GET', '/api/sessions/' + id)).json.session.messages.length, before = [await size(sheet), await size(page)];
    let got = await aim('产品页翻译，标题短一点', { sessionId: sheet }); ok(got.to === 'thread' && got.id === page && got.by === 'name' && looked.length === 0, 'C1 the whole name of a thread needs no model');
    says.thread = 'M'; got = await aim('把南京那段写细一点', { sessionId: sheet }); ok(got.to === 'here' && looked.length === 1 && looked[0].model === 'fake-model' && looked[0].system.includes('三张销售表合成周报') && looked[0].words === '「把南京那段写细一点」', 'C2 the thread in view takes it: one small question to its own model');
    looked.length = 0; says.thread = 'B'; says.steward = 'X'; got = await aim('晚上吃什么', { sessionId: sheet });
    ok(got.to === 'nobody' && looked.map(one => one.who + one.model).join() === 'threadfake-model,stewardchief-model' && looked[1].words === '「晚上吃什么」', 'C3 not for it: the same words go to the steward, and nobody is an answer');
    const list = looked[1].system.split('\n').filter(line => /^\d+\. /.test(line)), number = list.findIndex(line => line.includes('产品页翻译')) + 1;
    ok(number > 0 && list.some(line => line.includes('三张销售表合成周报') && line.includes('眼前开着')), 'C4 he sees the threads, and which one is in view');
    says.steward = String(number); got = await aim('日文那版标题太长了', { sessionId: sheet }); ok(got.to === 'thread' && got.id === page && got.by === 'steward', 'C5 he names another thread');
    says.steward = '?1,2'; got = await aim('标题再短点', { sessionId: sheet }); ok(got.to === 'ask' && got.ids.length === 2 && got.ids.includes(page), 'C6 or two of them');
    says.steward = 'N'; ok((await aim('订一张去上海的票', { sessionId: sheet })).to === 'new', 'C7 or a new one'); says.steward = 'X'; ok((await aim('今天怎么样', { sessionId: sheet, sure: true })).to === 'steward', 'C8 what was said to Ruyi by name is never for nobody');
    looked.length = 0; got = await aim('都停一下吧', { sure: true }); ok(got.to === 'steward' && looked.length === 0, 'C9 on his page, by name: his, without a question'); says.steward = 'S'; ok((await aim('都怎么样了')).to === 'steward' && looked.map(one => one.who).join() === 'steward', 'C10 on his page only he looks');
    ok([await size(sheet), await size(page)].join() === before.join(), 'C11 no thread has a word of all that');
    ok((await request('POST', '/api/talk/aim', { message: 'x', sessionId: '../x' })).status === 400 && (await request('POST', '/api/talk/aim', { message: ' ' })).status === 400, 'C12 odd questions are refused');

    /* ── D ── */
    says.thread = '好的，我这就改。'; ok((await aim('把标题改短', { sessionId: sheet })).to === 'unclear', 'D1 a model that talks instead: the words stay with the person'); ok((await aim('把标题改短', { sessionId: sheet, sure: true })).to === 'here', 'D2 said to Ruyi by name: the thread in view');
    says.thread = 'gone'; ok((await aim('把标题改短', { sessionId: sheet })).to === 'unclear', 'D3 a model that is gone');
    says.thread = 'hang'; const began = Date.now(); got = await aim('把标题改短', { sessionId: sheet }); ok(got.to === 'unclear' && Date.now() - began >= 7500, `D4 a model that hangs is waited for eight seconds (${Date.now() - began} ms)`);
    says.thread = 'M'; looked.length = 0; await request('POST', '/api/privacy/encryption', { enabled: true }); const guarded = await request('POST', '/api/privacy/settings', { mode: 'enhanced', technical: false, rules: [] }); got = await aim(SECRET, { sessionId: sheet }); const named = await aim(SECRET, { sessionId: sheet, sure: true });
    ok(guarded.status === 200 && got.to === 'nobody' && got.by === 'protected' && named.to === 'here' && looked.length === 0, `D5 with protection before sending no sentence is sent anywhere to be looked at (${JSON.stringify([guarded.status, got, named, looked.length])})`);
    ok((await hear()).json?.text === SECRET && loud.clips() === 0, 'D6 and the component of this computer still hears');
    await request('POST', '/api/privacy/settings', { mode: 'off', technical: false, rules: [] });
    ok((await request('POST', '/api/talk/quiet', {})).json?.letGo === false, 'D7 "stop" while nobody moves the mouse lets go of nothing');
    const files = fs.readdirSync(HOME, { recursive: true }).map(file => path.join(HOME, String(file))).filter(file => { try { return fs.statSync(file).isFile(); } catch { return false; } });
    const kept = files.filter(file => fs.readFileSync(file).includes(SECRET)); ok(kept.length === 0, `D8 what was heard is in no file of the workbench (${kept.map(file => path.relative(HOME, file))})`);
    const logs = files.filter(file => /\.(ndjson|jsonl|log)$/.test(file)).map(file => fs.readFileSync(file, 'utf8')).join('\n'); ok(/"kind":"talk_aim"/.test(logs) && !logs.includes('晚上吃什么'), 'D9 the log says that somebody was asked, not what was said');

    /* ── E ── */
    await quiet.dies(); const down = !await quiet.lives(), up = await until(() => quiet.lives(), 20000), clips = quiet.clips(); await sleep(300);
    ok(down && up && (await hear()).json?.text === SECRET && quiet.clips() === clips + 1, 'E1 it has died and runs again without having been asked');
    await sleep(31000); await quiet.hangs(); const from = Date.now(), lost = await hear(), waited = Date.now() - from, back = await until(() => quiet.lives(), 30000);
    // 墙钟上界豁免：服务端自己的时限 6 秒，实得 6.0～7.6 秒，界 60 秒；失败形态是等满两分钟。
    ok(lost.code === 'asr.upstream_unreachable' && waited < 60000 && back && (await hear()).json?.text === SECRET, `E2 it hangs: no answer after ${waited} ms, not after two minutes, and then it is replaced (${lost.code})`);
  } catch (error) { t.fail('the test itself: ' + (error?.stack || error)); } finally {
    killOwnTree(server); await fake.close(); await sleep(300); quiet.close(); loud.close();
  }
  t.done({ exit: true });
})();
