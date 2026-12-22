'use strict';
require('./lib/self-isolate-home.js'); // 家目录自隔离(见 lib 头注)
/*
 * 一条会话里,每一次请求都必须以上一次请求为前缀(工具表、系统提示、已经发过的消息逐字不变)—— 真服务 + 假 provider。
 * 服务商按这个前缀给缓存价;中间改一个字,从那里往后整段历史按原价重读(真机:长会话一次多付 3–11 万 token)。
 * 逐个经过修前会断开的地方:
 *   S1 写了草稿本之后的每一条新消息;草稿本改了,新的一份在新消息上;
 *   S2 同一个工具第三次经 tool_call 使用;
 *   S3 切界面语言(回答语言的后备那一条照常更新);
 *   S4 会话中途启用第一个技能(模型仍读得到它);
 *   S5 重启服务后的第一条消息(内置桌面组件此时还没起来)。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-prefix-stability-'));
const t = createRunner('PREFIX STABILITY');
const { ok } = t;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let port = 0, headers = {};

function request(method, route, body) {
  return new Promise((resolve, reject) => {
    const raw = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, path: route, method, timeout: 60000,
      headers: { ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}), ...headers } }, res => {
      let text = ''; res.on('data', c => { text += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { json = null; } resolve({ status: res.statusCode, text, json }); });
    });
    req.on('error', reject); req.on('timeout', () => req.destroy(new Error('timeout ' + route)));
    if (raw) req.write(raw);
    req.end();
  });
}
async function start() {
  port = await getFreePort(); headers = {};
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, windowsHide: true, env: { ...process.env, RUYI_HOME: HOME } });
  for (let i = 0; i < 200; i++) { if (await request('GET', '/health').then(r => r.json).catch(() => null)) break; await sleep(150); }
  headers = { 'x-wcw-token': ((await request('GET', '/')).text.match(/name="wcw-token"\s+content="([a-f0-9]+)"/) || [])[1] };
  return wb;
}

// 上一次请求的每一段都原样在前;返回第一处不同(空串 = 没断)。
function broken(prev, next) {
  const rows = r => [['tools', r.body.tools], ...r.body.messages.map((m, i) => ['messages[' + i + '] ' + m.role, m])];
  const a = rows(prev), b = rows(next);
  for (let i = 0; i < a.length; i++) {
    const x = JSON.stringify(a[i][1]), y = JSON.stringify(b[i] && b[i][1]) || '';
    if (x === y) continue;
    let at = 0; while (x[at] === y[at]) at++;
    return `${a[i][0]} @${at}: …${x.slice(Math.max(0, at - 30), at + 60)} ≠ …${y.slice(Math.max(0, at - 30), at + 60)}`;
  }
  return '';
}

(async () => {
  const skillDir = path.join(HOME, 'skills', 'demo-skill');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: demo-skill\ndescription: 演示技能\n---\n正文 SKILL-BODY-77\n');
  const script = [];
  const fake = await startFakeProvider({ rawToolCalls: true, handler: () => script.shift() || textFrames('好') });
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
    configSchema: 9, permissionMode: 'bypass', defaultWorkspace: HOME, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, stewardThreadBriefV1: false, locale: 'zh-CN',
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model', contextWindow: 1000000 }], activeProvider: 'fake',
  }));
  let wb = await start();
  try {
    const sid = (await request('POST', '/api/sessions', { title: 'prefix', cwd: HOME })).json.session.id;
    const main = () => fake.requests.filter(r => r.stream !== false);
    const turn = async (message, replies = []) => {
      const from = main().length;
      script.push(...replies);
      const res = await request('POST', '/api/chat/stream', { sessionId: sid, message, cwd: HOME });
      const events = res.text.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return {}; } });
      const rows = main();
      let where = '';
      for (let i = Math.max(1, from); i < rows.length && !where; i++) where = broken(rows[i - 1], rows[i]);
      return { where, sent: rows.slice(from), last: JSON.stringify(rows.at(-1).body.messages.findLast(m => m.role === 'user')), events, ok: (events.find(e => e.type === 'result') || {}).ok !== false };
    };
    const note = (id, text) => toolCallFrames('scratchpad_write', { key: 'plan', text }, id);
    const call = id => toolCallFrames('tool_call', { name: 'git_status', arguments: { cwd: HOME } }, id);
    // 会话先聊长(超过「短会话随便加工具」的线);写代码的说明只在这一条上出现。
    await request('POST', '/api/chat/stream', { sessionId: (await request('POST', '/api/sessions', { title: 'warm', cwd: HOME })).json.session.id, message: '热身', cwd: HOME });
    for (let i = 0; i < 100 && !((await request('GET', '/api/capabilities')).json?.capabilities?.desktopMcp?.present); i++) await sleep(200);
    fake.requests.length = 0;
    let r = await turn('帮我修一下这个项目里 parser.js 的 bug,背景:' + '这是一段很长的背景材料。'.repeat(1500), [note('c1', '先读 parser.js')]);
    ok(r.ok && !r.where, 'S0 第一个回合之内' + (r.where && ' :: ' + r.where));
    r = await turn('谢谢');
    ok(r.last.includes('先读 parser.js') && !r.where, 'S1 草稿本在新消息上,上一回合不变' + (r.where && ' :: ' + r.where));
    r = await turn('嗯', [note('c2', '改完了,差测试')]);
    ok(!r.last.includes('先读 parser.js') && !r.where, 'S1 没变的草稿本不重发,留在原处' + (r.where && ' :: ' + r.where));
    r = await turn('然后呢');
    ok(r.last.includes('改完了,差测试') && !r.where, 'S1 改过的草稿本在新消息上,旧的不动' + (r.where && ' :: ' + r.where));
    r = await turn('看三次 git 状态', [call('g1'), call('g2'), call('g3')]);
    ok(r.sent.length === 4 && !r.where, 'S2 同一个工具用三次,工具表不动' + (r.where && ' :: ' + r.where));
    await request('POST', '/api/config', { locale: 'en-US' });
    r = await turn('继续说');
    ok(!r.where, 'S3 切界面语言' + (r.where && ' :: ' + r.where));
    ok(/use English as the fallback/.test(r.last), 'S3 回答语言的后备换成了新的界面语言');
    const enabled = await request('POST', '/api/session/skills', { sessionId: sid, skills: ['demo-skill'] });
    r = await turn('用技能', [toolCallFrames('skill_read', { id: 'demo-skill' }, 'k1')]);
    ok(!r.where, `S4 中途启用第一个技能(${enabled.status})` + (r.where && ' :: ' + r.where));
    ok(r.last.includes('demo-skill') && JSON.stringify(r.sent.at(-1).body.messages.at(-1)).includes('SKILL-BODY-77'), 'S4 模型看得到它,也读得到正文');
    await killOwnTree(wb); await sleep(300);
    wb = await start();
    await request('GET', '/api/capabilities');   // 联网探测有了结论再发:它没结论时第一条不带联网工具,是另一回事(06 capabilitiesForTurn),慢机器上会混进来
    r = await turn('在吗');
    ok(r.ok && !r.where, 'S5 重启后的第一条消息' + (r.where && ' :: ' + r.where));
  } finally {
    await killOwnTree(wb);
    await fake.close();
    await sleep(200);
    fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
})().catch(e => t.fail('fatal: ' + (e && e.stack || e))).finally(() => t.done({ exit: true }));
