#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 主会话派出后台子代理、自己先停下之后,出了岔子还有没有人管(2026-12-22 用户问:「在等子 agent 返回就先停了,这时候管家会接入吗;
// 子 agent 如果出现问题,会被唤醒吗」)。正常完成、叫停、重启、撤回等在 agent-wake.e2e;这里只测出岔子的:
//  P1 子代理失败 → 主会话照样被叫醒,并且知道是哪一个、为什么失败;
//  P2 被叫醒的那一回合正好撞上服务商故障 → 过一会儿自己再试,不从此没有下文;一直不好就停手,不无限重试;
//  P3 主会话那一回合是被【空闲超时】掐掉的(不是用户按了停止)→ 子代理跑完照样叫醒它;
//  P4 用户在重试之前自己说了话或按了停止 → 不再替他重试。
const { killOwnTree } = require('./lib/kill-own-tree');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { getFreePort } = require('./free-port.js');
const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const t = createRunner('AGENT WAKE TROUBLE'); const { ok } = t;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ID = { id: 'chatcmpl-trouble' }, MARK = '自动唤醒';
const textOf = m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
const tail = messages => { let i = messages.length - 1; while (i >= 0 && messages[i].role !== 'assistant') i--; return messages.slice(i + 1).filter(m => m.role === 'user').map(textOf).join('\n'); };
const human = messages => messages.filter(m => m.role === 'user').map(textOf).join('\n');
const down = { P2: 0, P2X: 0, P4: 0 }, asked = { P2: 0, P2X: 0, P4: 0 };
const launch = (task, id) => toolCallFrames('orchestrate_agents', { task, agentKey: id, toolTier: 'read', background: true }, 'call_' + id, ID);

function handle(req) {
  const messages = req.messages || [], sys = String((messages.find(m => m.role === 'system') || {}).content || '');
  if (sys.includes('你是子任务执行体')) {
    const task = human(messages);
    if (task.includes('HELPER_BAD')) return { status: 400, json: { error: { message: 'the model refused this helper request: bad_input_xyz' } } };
    return { frames: textFrames('子代理结论:完成', ID), delayMs: task.includes('HELPER_SLOW') ? 3500 : 300 };
  }
  const all = human(messages), last = tail(messages);
  if (/自动唤醒|自动继续/.test(last)) {
    const key = ['P2X', 'P4', 'P2'].find(k => all.includes('CMD_' + k + ' '));
    if (key) { asked[key]++; if (down[key] > 0) { down[key]--; return { status: 503, json: { error: { message: 'overloaded' } } }; } }
    return textFrames('WAKE_REPLY 已根据代理结果继续。', ID);
  }
  if (messages.at(-1)?.role === 'tool') {
    if (all.includes('CMD_P3 ')) { req.open(); return undefined; }        // 主回合从此不出声:等空闲超时来掐
    return textFrames('主线先到这里,等代理。', ID);
  }
  if (last.includes('CMD_P1 ')) return launch('HELPER_BAD 会失败', 'bad');
  for (const k of ['P2X', 'P4', 'P2']) if (last.includes('CMD_' + k + ' ')) return launch('HELPER_FAST 一个', k.toLowerCase());
  if (last.includes('CMD_P3 ')) return launch('HELPER_SLOW 慢一点', 'slow');
  return textFrames('普通回合完成。', ID);
}
let port = 0;
const call = (method, route, body, headers = {}) => new Promise((resolve, reject) => {
  const raw = body == null ? '' : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: route, method, timeout: 40000, headers: { ...headers, ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => {
    let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(b.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {}; } })); } });
  });
  req.on('error', reject); req.on('timeout', () => { req.destroy(); reject(new Error('timeout ' + route)); }); if (raw) req.write(raw); req.end();
});
const until = async (fn, ms) => { const end = Date.now() + ms; for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() > end) return null; await sleep(150); } };

(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-wake-trouble-'));
  const fake = await startFakeProvider({ handler: handle }); port = await getFreePort();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: home, stewardEnabledV1: false, desktopMcp: { enabled: false, autodetect: false },   // a helper waits for the desktop tools of this computer: 15 s on a fresh data folder, as long as P1 waits to be woken
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }], activeProvider: 'fake' }));
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, RUYI_HOME: home, WCW_TURN_IDLE_MS: '2500', WCW_TEST_AGENT_WAKE_RETRY_MS: '1200' } });
  try {
    ok(await until(() => call('GET', '/health'), 20000), 'workbench starts');
    const auth = { 'x-wcw-token': JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')).token };
    const thread = async title => (await call('POST', '/api/sessions', { title, cwd: home }, auth)).session.id;
    const messages = async id => (await call('GET', '/api/sessions/' + id, null, auth)).session.messages || [];
    const wakes = rows => rows.filter(m => m.role === 'user' && m.meta && m.meta.origin === 'agent_wake');
    const say = (id, message) => call('POST', '/api/chat/stream', { sessionId: id, message, cwd: home }, auth);
    const replied = id => async () => (await messages(id)).some(m => m.role === 'assistant' && String(m.content).includes('WAKE_REPLY'));
    const [p1, p2, p2x, p3, p4] = await Promise.all(['p1', 'p2', 'p2x', 'p3', 'p4'].map(thread));

    // P1 与 P3 互不相干,一起跑
    await Promise.all([(async () => {
      await say(p1, 'CMD_P1 派一个会失败的');
      ok(await until(replied(p1), 15000), 'P1 子代理失败,主会话照样被叫醒');
      const req = fake.requests.map(r => r.messages || []).find(m => tail(m).includes(MARK) && human(m).includes('CMD_P1 '));
      ok(!!req && /failed/.test(tail(req)) && /bad_input_xyz/.test(tail(req)), 'P1 叫醒时说清是失败、为什么(实得 ' + (req ? tail(req).slice(0, 300).replace(/\n/g, '⏎') : '没有这一发') + ')');
    })(), (async () => {
      const events = await say(p3, 'CMD_P3 派一个慢的');
      const result = [].concat(events).find(e => e.type === 'result');
      ok(result && result.ok === false && /idle/.test(String(result.errorClass || result.error)), 'P3 前提:主回合是被空闲超时掐掉的(实得 ' + JSON.stringify(result && [result.ok, result.aborted, result.errorClass]) + ')');
      ok(await until(replied(p3), 15000), 'P3 子代理跑完照样叫醒主会话(空闲超时不是用户叫停)');
    })()]);

    // P2:叫醒的回合撞上 503。一次调用自己会重试几发,所以让它坏得够久。
    down.P2 = 8; down.P2X = 1000; down.P4 = 1000;
    await Promise.all([say(p2, 'CMD_P2 派一个'), say(p2x, 'CMD_P2X 派一个'), say(p4, 'CMD_P4 派一个')]);
    ok(await until(async () => asked.P4 > 0 && (await messages(p4)).some(m => m.role === 'assistant' && /请求失败|503|overloaded/.test(String(m.content))), 40000), 'P4 前提:叫醒的那一回合失败了');
    down.P4 = 0;
    // 重试的叫醒可能正好抢先起了回合:那时用户这句按设计回 409(页面改走插话),等它跑完再说。
    ok(await until(async () => { const said = await say(p4, '我自己来,先不用管代理'); return [].concat(said).some(e => e && e.type === 'result'); }, 40000), 'P4 用户的话进去了');
    const p4wakes = wakes(await messages(p4)).length;
    ok(await until(replied(p2), 90000), 'P2 服务商恢复之后,主会话自己接着做完(问了 ' + asked.P2 + ' 发)');
    const settled = await until(async () => { const n = asked.P2X; await sleep(9 * 1000); return n > 0 && asked.P2X === n; }, 90000), rows = wakes(await messages(p2x));
    ok(settled && rows.length >= 2 && rows.length <= 4, 'P2 一直不好就停手(叫醒 ' + rows.length + ' 次,问了 ' + asked.P2X + ' 发)');
    ok(wakes(await messages(p4)).length === p4wakes, 'P4 用户已经自己开口,就不再替他重试');
  } catch (error) { t.fail('fatal ' + (error && error.stack || error)); }
  finally { try { killOwnTree(wb); } catch { /* gone */ } await fake.close(); await sleep(300); try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* handles */ } }
  t.done({ exit: true });
})();
