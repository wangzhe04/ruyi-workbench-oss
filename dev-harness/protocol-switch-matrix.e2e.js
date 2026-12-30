'use strict';
// 2026-12-22 用户:「混切,尤其是有上下文的情况下,三种协议来回切,直接切出 invalid argument」「从 responses 切 chat,然后又切了 Anthropic Messages,轮流且并发一条信息」。
// 一条线程在三种协议 × 几家严格服务商之间来回切,每回合都带工具往来;假端点按各家公开规则校验整份请求(lib/strict-wire-rules)。
//   M1 依次切:所有顺序,回合都要成功,工具往来还在(后面的模型看得到前面读到的内容);
//   M2 上一条还在跑就切模型又发一条:被顶掉的那条不报内部代码,后面的照常;
//   M4 页面上的走法:还在跑就切模型并插一句话;
//   M3 只说「invalid argument」、不说原因的服务商(Google 常这样):换个写法接着把话说完。
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { createRunner } = require('./lib/harness'), { startStrictProviders, textOf } = require('./lib/strict-wire-rules');
const { killOwnTree } = require('./lib/kill-own-tree'), { getFreePort } = require('./free-port.js');
const t = createRunner('PROTOCOL SWITCH MATRIX'), { ok } = t;
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-switch-')), home = path.join(root, 'home'), work = path.join(root, 'work');
fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(work, { recursive: true });
const FILES = ['a.txt', 'b.txt', 'c.txt', 'd.txt'];
FILES.forEach((name, i) => fs.writeFileSync(path.join(work, name), `MARK-${i}-${'QWER'[i]}\n`));
const ONLY = process.argv[2] || '';   // 单跑一半:order | overlap
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 每条用户消息:先并行读两个文件,再读一个,最后说话。看最后一条用户消息之后已经有几批工具结果。
function script(body, entry) {
  const rows = body.input || body.messages, blocks = m => (Array.isArray(m.content) ? m.content : []);
  const isUser = m => (m.type === undefined || m.type === 'message') && m.role === 'user' && !(blocks(m).length && blocks(m).every(b => b.type === 'tool_result'));
  const isCall = m => m.type === 'function_call' || m.role === 'assistant' && (m.tool_calls?.length || blocks(m).some(b => b.type === 'tool_use'));
  const last = rows.findLastIndex(isUser), after = rows.slice(last + 1);
  const steps = body.input ? after.filter((m, i) => isCall(m) && !(after[i - 1] && isCall(after[i - 1]))).length : after.filter(isCall).length;
  const said = textOf(rows[last]?.content), n = Number(/TURN-(\d+)/.exec(said)?.[1] || 0), slow = /SLOW/.test(said) ? 250 : 0;
  const read = name => ({ name: 'file_read', args: { path: path.join(work, name) } });
  entry.turn = n; entry.step = steps;
  if (!/TURN-/.test(said)) return { text: 'ok' };
  if (steps === 0) return { think: 'step one ' + n, text: n % 2 ? 'Reading.' : '', calls: [read(FILES[n % 4]), read(FILES[(n + 1) % 4])], delayMs: slow };
  if (steps === 1) return { think: 'step two ' + n, calls: [read(FILES[(n + 2) % 4])], delayMs: slow };
  return { think: 'done ' + n, text: `DONE-${n}`, delayMs: slow };
}
let port = 0, token = '';
const call = (method, route, body) => new Promise(resolve => {
  const raw = body == null ? '' : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: route, method, timeout: 60000, headers: { ...(token ? { 'x-wcw-token': token } : {}), ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => {
    let out = ''; res.on('data', d => { out += d; }); res.on('end', () => resolve(out));
  });
  req.on('error', () => resolve('')); req.on('timeout', () => req.destroy()); req.end(raw);
});
(async () => {
  const fake = await startStrictProviders(script);
  // 名字 → [假服务商习惯, 协议, 模型, 其它]
  const P = { oaChat: ['openai', 'chat', 'gpt-x'], google: ['google', 'chat', 'gemini-3.5-flash'], kimi: ['kimi', 'chat', 'kimi-k2-thinking', { reasoningEffort: 'high' }], mistral: ['mistral', 'chat', 'mistral-large'], long: ['long', 'chat', 'gateway-x'], groq: ['groq', 'chat', 'gpt-oss-120b'], vague: ['vague', 'chat', 'gemini-2.5-pro'],
    oaResp: ['openai', 'responses', 'gpt-x'], dsResp: ['long', 'responses', 'reasoner-x'], claude: ['claude', 'anthropic', 'claude-haiku-4-5', { anthropicThinking: 'adaptive' }], kimiMsg: ['kimi', 'anthropic', 'kimi-k2-thinking', { anthropicThinking: 'adaptive' }] };
  const providers = Object.entries(P).map(([id, [flavor, apiStyle, model, more]]) => ({ id, label: id, type: 'openai-compat', apiStyle, baseUrl: `${fake.base}/${flavor}${apiStyle === 'chat' ? '' : '/v1'}`, apiKey: 'k', model, models: [{ id: model }], contextWindow: 200000, ...more }));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'auto', defaultWorkspace: work, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false, providers, activeProvider: 'oaChat' }));
  port = await getFreePort();
  const env = { ...process.env, ...require('./lib/release-checks').releaseEnvironment(path.join(root, 'user'), home), RUYI_HOME: home, WCW_TEST_NO_NET_ANCHORS: '1' };
  const wb = spawn(process.execPath, [process.env.RUYI_TEST_SERVER_JS || path.resolve(__dirname, '../ruyi-workbench/app/server.js'), 'serve', '--port', String(port)], { cwd: root, env, windowsHide: true, stdio: 'ignore' });
  const say = async (sessionId, message) => {
    const events = (await call('POST', '/api/chat/stream', { sessionId, message, cwd: work })).split('\n').map(line => { try { return JSON.parse(line); } catch { return {}; } });
    const result = events.findLast(e => e.type === 'result') || {};
    return { ok: result.ok === true, aborted: result.aborted === true, error: String(result.error || ''), errors: events.filter(e => e.type === 'error').map(e => String(e.error || e.message || '')), text: events.filter(e => e.type === 'assistant_delta').map(e => e.text).join('') };
  };
  const pick = (sessionId, id) => call('PATCH', `/api/sessions/${sessionId}`, { engineRoute: { engine: 'openai', providerId: id, model: P[id][2] } });
  const open = async title => JSON.parse(await call('POST', '/api/sessions', { title, cwd: work })).session.id;
  try {
    for (let i = 0; i < 900 && !((await call('GET', '/health')).includes('"ok":true') && fs.existsSync(path.join(home, 'runtime.json'))); i += 1) await sleep(100);
    token = JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')).token;
    // M1:每对服务商都挨着出现过一次以上
    if (ONLY !== 'overlap') {
    const orders = [['oaResp', 'oaChat', 'claude', 'oaResp', 'google', 'claude'], ['google', 'claude', 'google', 'oaResp', 'google', 'oaChat'], ['dsResp', 'google', 'mistral', 'claude', 'long', 'oaChat'], ['long', 'oaResp', 'long', 'claude', 'dsResp', 'google'],
      ['claude', 'kimi', 'oaResp', 'kimi', 'claude', 'kimiMsg'], ['kimiMsg', 'mistral', 'google', 'kimiMsg', 'long', 'kimi'], ['mistral', 'oaChat', 'kimi', 'google', 'kimi', 'dsResp'], ['oaChat', 'dsResp', 'kimiMsg', 'oaResp', 'mistral', 'long'], ['groq', 'claude', 'groq', 'oaResp', 'google', 'groq']];
    await Promise.all(orders.map(async order => {
      const id = await open(order.join('>'));
      const failed = [];
      for (const [i, name] of order.entries()) { await pick(id, name); const got = await say(id, `TURN-${i} 读文件`); if (!got.ok || !got.text.includes('DONE-' + i)) failed.push(`${i}:${name} ${got.error || got.errors[0] || got.text.slice(-60)}`); }
      ok(!failed.length, `M1 ${order.join(' → ')}${failed.length ? ' :: ' + failed.join(' | ').slice(0, 600) : ''}`);
    }));
    const handed = fake.seen.filter(e => e.flavor === 'claude' && e.turn > 0 && e.step === 0 && e.stream && !e.problem);
    const freshCount = orders.filter(order => order.indexOf('claude') > 0).length;
    const returnCount = orders.reduce((sum, order) => sum + Math.max(0, order.filter(n => n === 'claude').length - 1), 0);
    ok(freshCount > 0 && returnCount > 0 && handed.length === freshCount + returnCount
      && handed.filter(e => e.body.messages.length === 1).length === freshCount && handed.every(e => {
        const current = e.body.messages.at(-1), text = textOf(current.content), history = text.indexOf('<conversation-history>');
        return current.role === 'user' && current.content.every(block => block.type === 'text')
          && text.includes('TURN-' + e.turn) && history > text.indexOf('TURN-' + e.turn) && text.indexOf('DONE-' + (e.turn - 1)) > history
          && !JSON.stringify(e.body.messages.slice(0, -1)).includes('DONE-' + (e.turn - 1));
      }),
    'M1 Claude 接续时当前问题和上轮结果同一发到达，历史不冒充本轮工具调用 (' + handed.length + ')');
    const lastBodies = fake.seen.filter(e => e.turn === 5 && e.step === 2 && !e.problem).map(e => JSON.stringify(e.body));
    ok(lastBodies.length >= orders.length && lastBodies.every(raw => ['MARK-0-Q', 'MARK-1-W', 'MARK-2-E', 'MARK-3-R'].every(mark => raw.includes(mark))), `M1 切了五次之后,前面每一家读到的内容都还在(${lastBodies.length} 份)`);
    }
    // M2:上一条还在跑就切模型又发一条
    if (ONLY !== 'order') {
    const waits = [0, 40, 150, 400, 700];
    const results = await Promise.all(waits.map(async wait => {
      const id = await open('overlap ' + wait), order = ['oaResp', 'oaChat', 'claude', 'google', 'kimi', 'oaResp'];
      const sent = [];
      for (const [i, name] of order.entries()) { await pick(id, name); sent.push(say(id, `TURN-${i} SLOW 读文件`)); await sleep(wait); }
      // 几条各走各的连接,机器忙时后发的可能先到:最后【到】的那条说了算,它不一定是第六条。
      const got = await Promise.all(sent), last = got.findLast(one => !one.aborted) || got.at(-1), after = [];
      for (const name of ['oaChat', 'claude', 'google']) { await pick(id, name); after.push(await say(id, 'TURN-7 读文件')); }
      const kept = JSON.stringify(JSON.parse(await call('GET', '/api/sessions/' + id)).session?.messages?.filter(m => m.role === 'user').map(m => m.content) || []);
      return { wait, got, last, after, lost: order.map((_, i) => i).filter(i => !kept.includes(`TURN-${i} SLOW`)) };
    }));
    for (const { wait, got, last, after, lost } of results) {
      ok(!lost.length, `M2 间隔 ${wait} ms:用户发的六条消息都留在对话里${lost.length ? ' :: 少了 ' + lost.join() : ''}`);
      const strange = got.filter(one => one !== last && !one.ok && !one.aborted);
      ok(!strange.length, `M2 间隔 ${wait} ms:被顶掉的消息按「已停止」收尾${strange.length ? ' :: ' + JSON.stringify(strange[0]).slice(0, 300) : ''}`);
      ok(last.ok && after.every(one => one.ok), `M2 间隔 ${wait} ms:最后一条和之后的三条都正常${last.ok && after.every(one => one.ok) ? '' : ' :: ' + [last, ...after].filter(one => !one.ok).map(one => one.error || one.errors[0] || JSON.stringify(one)).join(' | ').slice(0, 500)}`);
    }
    }
    // M3:只说「Request contains an invalid argument.」、不说原因(Google 常这样):它其实不收别家的工具记录
    if (ONLY !== 'order') {
      const id = await open('vague'), bad = [];
      for (const [i, name] of ['oaChat', 'claude', 'vague', 'vague', 'oaResp'].entries()) { await pick(id, name); const got = await say(id, `TURN-${i} 读文件`); if (!got.ok || !got.text.includes('DONE-' + i)) bad.push(`${i}:${name} ${got.error || got.errors[0] || got.text.slice(-80)}`); }
      ok(!bad.length, `M3 不说原因的拒收:自动换写法,对话接着走${bad.length ? ' :: ' + bad.join(' | ').slice(0, 500) : ''}`);
      const seen = fake.seen.filter(e => e.flavor === 'vague'), last = JSON.stringify(seen.filter(e => !e.problem && e.step === 2).at(-1)?.body || {});
      ok(['MARK-0-Q', 'MARK-1-W', 'MARK-2-E', 'MARK-3-R'].every(mark => last.includes(mark)), 'M3 之前读到的内容还在(改成了文字)');
      const refusedSecond = seen.filter(e => e.turn === 3 && e.problem).length;
      ok(refusedSecond === 0, `M3 第二个回合不再先挨拒(${refusedSecond})`);
    }
    // M4:页面上的走法 —— 还在跑就切模型并插一句(/api/steer):插话进正在跑的回合,切过去的下一回合照常
    if (ONLY !== 'order') {
      const bad = [];
      await Promise.all([['oaResp', 'google'], ['google', 'claude'], ['claude', 'kimi'], ['kimi', 'mistral'], ['mistral', 'oaResp'], ['oaChat', 'kimiMsg']].map(async ([from, to]) => {
        const id = await open(`steer ${from} ${to}`);
        await pick(id, from);
        const running = say(id, 'TURN-1 SLOW 读文件');
        await sleep(350); await pick(id, to);
        const steered = JSON.parse(await call('POST', '/api/steer', { sessionId: id, text: 'TURN-2 换个文件再读一次', mode: 'guide' }) || '{}');
        const first = await running, second = await say(id, 'TURN-3 读文件'), third = (await pick(id, from), await say(id, 'TURN-5 读文件'));
        for (const [name, got, want] of [['插话的那一回合', first, ''], ['切过去', second, 'DONE-3'], ['切回来', third, 'DONE-5']]) if (!got.ok || !got.text.includes(want)) bad.push(`${from}→${to} ${name}: ${got.error || got.errors[0] || got.text.slice(-60)} steer=${JSON.stringify(steered).slice(0, 80)}`);
      }));
      ok(!bad.length, `M4 还在跑就切模型并插话,六种走法都接得上${bad.length ? ' :: ' + bad.join(' | ').slice(0, 700) : ''}`);
    }
    const refused = {}; for (const e of fake.seen) if (e.problem) { const key = `${e.flavor}/${e.protocol}: ${e.problem.replace(/\d+/g, '#').slice(0, 110)}`; refused[key] = (refused[key] || 0) + 1; }
    console.log('refused', JSON.stringify(refused, null, 1), 'of', fake.seen.length);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { killOwnTree(wb); await fake.close(); await sleep(300); try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows 句柄释放慢 */ } }
  t.done({ exit: true });
})();
