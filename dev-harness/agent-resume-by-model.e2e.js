#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 后台子代理被工作台重启打断之后(2026-12-22 用户:管家和主线程「不能自主重开」):
//  R1 用户说一句「继续」,主线程知道是重启打断的,自己续跑(orchestrate_agents{action:'resume'}),做完的节点不重做,跑完照样叫醒它,全程不用用户点;
//  R2 交给管家盯的线程:没人说话,管家把线程叫起来,由主线程看过现场再续;没交给它的线程它不碰;
//  R3 「每步都问」的线程:模型不能自己续能写能跑的运行,如实说要用户来点。
const { killOwnTree } = require('./lib/kill-own-tree');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), cp = require('child_process');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { getFreePort } = require('./free-port.js');
const WB = path.resolve(__dirname, '..', 'ruyi-workbench'), t = createRunner('AGENT RESUME BY MODEL'), { ok } = t;
const sleep = ms => new Promise(r => setTimeout(r, ms)), ID = { id: 'chatcmpl-res' };
const textOf = m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
const human = messages => messages.filter(m => m.role === 'user').map(textOf).join('\n');
let restarted = false; const ran = {}, answers = {};
function handle(req) {
  const messages = req.messages || [], sys = String((messages.find(m => m.role === 'system') || {}).content || ''), all = human(messages);
  if (sys.includes('你是子任务执行体')) {
    const name = (/NODE-(\w+)/.exec(all) || [])[1]; ran[name] = (ran[name] || 0) + 1;
    if (/_second$/.test(name) && !restarted) { req.open(); return undefined; }   // 挂着,等重启把它打断
    return textFrames('做完了 ' + name, ID);
  }
  // 管家的总览里也会有线程的名字和那句完成通知(电脑忙、线程还没收尾时):认它的工具,不认文字,免得它替那条线程答话。
  const steward = (req.tools || []).some(tool => /^steward_/.test(tool.function?.name || tool.name || ''));
  const key = steward ? '' : (/THREAD-(\w+)/.exec(all) || [])[1];
  if (!key) return textFrames(JSON.stringify({ say: '知道了。', why: '看过', acts: [], actions: [] }), ID);   // 管家
  const last = messages.at(-1);
  if (last.role === 'tool') {
    if (last.tool_call_id.startsWith('res_')) { const said = textOf(last); answers[key] = { ok: /"ok":\s*true/.test(said), reason: (/"reason":\s*"(\w+)"/.exec(said) || [])[1], said: said.slice(0, 200) }; }
    return textFrames('先这样。', ID);
  }
  const notice = /\[代理完成通知 interrupted\][^]*?(run_[0-9a-f]+)/.exec(all);
  if (/后台代理已完成 · 自动唤醒/.test(messages.slice(-3).map(textOf).join('\n'))) return textFrames('ALL-DONE ' + key, ID);
  if (notice && !answers[key]) return toolCallFrames('orchestrate_agents', { action: 'resume', runId: notice[1] }, 'res_' + key, ID);
  if (/START/.test(textOf(last))) return toolCallFrames('orchestrate_agents', { background: true, nodes: [{ id: 'first', task: 'NODE-' + key + '_first', toolTier: 'read' }, { id: 'second', task: 'NODE-' + key + '_second', toolTier: 'exec', dependsOn: ['first'] }] }, 'go_' + key, ID);
  return textFrames('好。', ID);
}
let port = 0;
const call = (method, route, body, headers = {}) => new Promise(resolve => {
  const raw = body == null ? '' : JSON.stringify(body), req = http.request({ host: '127.0.0.1', port, path: route, method, timeout: 40000, headers: { ...headers, ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => { let b = ''; res.on('data', c => { b += c; }); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(b); } }); });
  req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); }); if (raw) req.write(raw); req.end();
});
const until = async (fn, ms) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(150); } };
(async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-resume-')), fake = await startFakeProvider({ handler: handle }); port = await getFreePort();
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'auto', toolLoadingMode: 'full', defaultWorkspace: home, stewardEnabledV1: true, stewardProviderId: 'fake', stewardModel: 'fake-model', stewardPollMs: 5000,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', models: [{ id: 'fake-model', label: 'Fake' }] }], activeProvider: 'fake' }));
  const start = () => cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, stdio: 'ignore', env: { ...process.env, RUYI_HOME: home } });
  let wb = start(), auth;
  const up = async () => { await until(async () => (await call('GET', '/health'))?.ok, 20000); auth = { 'x-wcw-token': JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')).token }; };
  try {
    await up();
    const say = (id, message) => call('POST', '/api/chat/stream', { sessionId: id, message, cwd: home }, auth), read = async id => (await call('GET', '/api/sessions/' + id, null, auth)).session.messages || [];
    const run = async id => (await call('GET', '/api/agent-runs?sessionId=' + id, null, auth)).runs?.[0], ids = {};
    for (const key of ['asked', 'watched', 'own', 'strict']) ids[key] = (await call('POST', '/api/sessions', { title: key, cwd: home }, auth)).session.id;
    await call('PATCH', '/api/sessions/' + ids.watched, { stewardWatch: true }, auth);
    await Promise.all(Object.entries(ids).map(([key, id]) => say(id, `THREAD-${key} START`)));
    ok(await until(async () => Object.keys(ids).every(key => ran[key + '_second']), 20000), 'R0 前提:四条线程的第二个节点都在跑');
    await call('PATCH', '/api/sessions/' + ids.strict, { permissionMode: 'default' }, auth);
    const exited = new Promise(resolve => wb.once('close', resolve)); killOwnTree(wb); await exited; restarted = true; wb = start(); await up();
    ok(await until(async () => (await run(ids.asked))?.status === 'interrupted', 20000), 'R0 前提:重启后记成被打断');
    await say(ids.asked, '继续'); const done = id => until(async () => (await run(id))?.status === 'succeeded', 25000);
    ok(answers.asked?.ok === true && await done(ids.asked), 'R1 主线程自己续跑到底 ' + JSON.stringify(answers.asked));
    ok(ran.asked_first === 1 && ran.asked_second === 2, `R1 做完的节点没有重做(${ran.asked_first}/${ran.asked_second})`);
    ok(await until(async () => (await read(ids.asked)).some(m => m.role === 'assistant' && /ALL-DONE/.test(m.content)), 15000), 'R1 跑完照样叫醒主线程');
    ok(!((await call('GET', '/api/interventions?sessionId=' + ids.asked, null, auth)).pending || []).length, 'R1 全程没有等用户点');
    ok(await until(async () => (await read(ids.watched)).some(m => m.role === 'user' && /工作台重启过/.test(m.content)), 45000) && await done(ids.watched), 'R2 管家把它盯的线程叫起来,主线程看过再续完');
    ok(!(await read(ids.own)).some(m => m.role === 'user' && !/START/.test(m.content)), 'R2 没交给管家的线程,管家不往里说话');
    await say(ids.strict, '继续');
    ok(answers.strict?.ok === false && answers.strict.reason === 'needs_user', 'R3 每步都问的线程,如实说要用户来点 ' + JSON.stringify(answers.strict));
  } catch (error) { t.fail('fatal ' + (error && error.stack || error)); }
  finally { try { killOwnTree(wb); } catch { /* gone */ } await fake.close(); await sleep(300); try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* handles */ } }
  t.done({ exit: true });
})();
