'use strict';
// 服务商按「和这条路线上一次请求一样的开头」给缓存价。这里量三种协议各自连着聊、和来回切换之后,这个开头断没断 —— 真服务 + 严格假服务商。
//   P1 一种协议连着聊(每回合都带工具往来);
//   P2 A 聊两回合、换 B 聊两回合、再换回 A:回到 A 的第一发,要接着 A 自己上一次的请求往下写。
// 比的是线上的请求体:工具表、系统提示、一条条消息;缓存标记不算内容。node protocol-cache-prefix.e2e.js [--table] 会把每一发列出来。
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const { createRunner } = require('./lib/harness'), { startStrictProviders, textOf } = require('./lib/strict-wire-rules');
const { killOwnTree } = require('./lib/kill-own-tree'), { getFreePort } = require('./free-port.js');
const t = createRunner('PROTOCOL CACHE PREFIX'), { ok } = t, TABLE = process.argv.includes('--table');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cacheprefix-')), home = path.join(root, 'home'), work = path.join(root, 'work');
fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(work, { recursive: true });
fs.writeFileSync(path.join(work, 'CLAUDE.md'), '# 项目说明\n\n回答用中文。\n');
const FILES = ['a.txt', 'b.txt', 'c.txt', 'd.txt'];
FILES.forEach((name, i) => fs.writeFileSync(path.join(work, name), `MARK-${i} ${'line of text. '.repeat(60)}\n`));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const barriers = new Map();
async function helperScript(entry, name, job, count) {
  Object.assign(entry, { helper: job, route: name });
  const pair = barriers.get(name), write = path => ({ name: 'file_write', args: { path, content: 'ready' } });
  const wait = async key => { for (let i = 0; i < 1000 && !pair[key]; i++) await sleep(10); };
  if (job === 'writer') {
    if (count) { pair.written = true; return { text: 'done' }; }
    await wait('reading');
    return { think: 'writing', calls: [write('news-' + name + '.txt')] };
  }
  if (job === 'reader' && count === 1) { pair.reading = true; await wait('written'); }
  if (job === 'reader' && count >= 3) return { text: 'done' };
  if (job === 'early' && count >= 2) return { text: 'finished' };
  if (job === 'limit' && count >= 2) return { text: 'finished', calls: [write('forbidden-' + name + '.txt')] };
  return { think: 'reading ' + count, calls: [{ name: 'file_read', args: { path: path.join(work, FILES[count]) } }] };
}

// 每条用户消息:先并行读两个文件,再读一个,最后说话。
function script(body, entry) {
  const rows = body.input || body.messages, blocks = m => (Array.isArray(m.content) ? m.content : []);
  const isUser = m => (m.type === undefined || m.type === 'message') && m.role === 'user' && !(blocks(m).length && blocks(m).every(b => b.type === 'tool_result'));
  const isCall = m => m.type === 'function_call' || m.role === 'assistant' && (m.tool_calls?.length || blocks(m).some(b => b.type === 'tool_use'));
  const helper = /CACHE-(chat|resp|claude)-(writer|reader|limit|early)/.exec(textOf(rows.find(isUser)?.content));
  if (helper && entry.stream) return helperScript(entry, helper[1], helper[2], rows.filter(isCall).length);
  const last = rows.findLastIndex(isUser), after = rows.slice(last + 1), said = textOf(rows[last]?.content), tag = /LINE-(\d+) TURN-(\d+)/.exec(said);
  const steps = body.input ? after.filter((m, i) => isCall(m) && !(after[i - 1] && isCall(after[i - 1]))).length : after.filter(isCall).length;
  if (!tag) return { text: 'ok' };
  Object.assign(entry, { line: Number(tag[1]), turn: Number(tag[2]), step: steps });
  if ((body.tools || []).some(one => /^steward_/.test(one.name || one.function?.name || ''))) return steps < 2 ? { think: 'look ' + steps, calls: [{ name: 'steward_self_status', args: { section: steps ? 'identity' : 'capabilities' } }] } : { text: JSON.stringify({ say: `DONE-${entry.turn}`, why: '', acts: [], actions: [] }) };
  const n = entry.turn, read = name => ({ name: 'file_read', args: { path: path.join(work, name) } });
  if (steps === 0) return { think: 'step one ' + n, text: n % 2 ? 'Reading.' : '', calls: [read(FILES[n % 4]), read(FILES[(n + 1) % 4])] };
  if (steps === 1) return { think: 'step two ' + n, calls: [read(FILES[(n + 2) % 4])] };
  return { think: 'done ' + n, text: `DONE-${n}` };
}

// 请求体按服务商算前缀的次序拆成一段段;缓存标记只是标记,不是内容。
const bare = value => JSON.stringify(value, (key, v) => (key === 'cache_control' || key === 'prompt_cache_breakpoint' ? undefined : v)) ?? '';
function pieces(entry) {
  const { body } = entry, rows = [['tools', bare(body.tools)]];
  const each = (name, list) => list.forEach((one, i) => (Array.isArray(one?.content) ? one.content.forEach((part, j) => rows.push([`${name}[${i}].${one.role}[${j}] ${part.type}`, one.role + bare(part)]))
    : rows.push([`${name}[${i}] ${one.type || ''} ${one.role || ''}`, bare(one)])));
  if (body.input) { rows.push(['instructions', bare(body.instructions)]); each('input', body.input); } else {
    if (body.system) rows.push(...(Array.isArray(body.system) ? body.system.map((one, i) => [`system[${i}]`, bare(one)]) : [['system', bare(body.system)]]));
    each('messages', body.messages);
  }
  return rows;
}
// 上一次的请求有多少仍是这一次的开头(按字数),第一处不同在哪。
function against(prev, next) {
  const a = pieces(prev), b = pieces(next), size = a.reduce((n, row) => n + row[1].length, 0); let same = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i][1], y = b[i]?.[1] ?? '';
    if (x === y) { same += x.length; continue; }
    let at = 0; while (at < x.length && x[at] === y[at]) at++;
    return { kept: (same + at) / size, lost: size - same - at, where: `${a[i][0]} @${at}: «${x.slice(Math.max(0, at - 40), at + 90)}» ≠ «${y.slice(Math.max(0, at - 40), at + 90)}»` };
  }
  return { kept: 1, lost: 0, where: '' };
}

let port = 0, token = '';
const call = (method, route, body) => new Promise(resolve => {
  const raw = body == null ? '' : JSON.stringify(body);
  const req = http.request({ host: '127.0.0.1', port, path: route, method, timeout: 60000, headers: { ...(token ? { 'x-wcw-token': token } : {}), ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}) } }, res => {
    let out = ''; res.setEncoding('utf8'); res.on('data', d => { out += d; }); res.on('end', () => resolve(out));
  });
  req.on('error', () => resolve('')); req.on('timeout', () => req.destroy()); req.end(raw);
});

(async () => {
  const fake = await startStrictProviders(script);
  // 名字 → [假服务商习惯, 协议, 模型, 其它]
  const P = {
    chat: ['openai', 'chat', 'gpt-x'], chatThink: ['long', 'chat', 'reasoner-x'],
    resp: ['openai', 'responses', 'gpt-x'], respThink: ['long', 'responses', 'reasoner-x'],
    claude: ['claude', 'anthropic', 'claude-haiku-4-5', { anthropicThinking: 'adaptive' }],
  };
  const providers = Object.entries(P).map(([id, [flavor, apiStyle, model, more]]) => ({ id, label: id, type: 'openai-compat', apiStyle, baseUrl: `${fake.base}/${flavor}${apiStyle === 'chat' ? '' : '/v1'}`, apiKey: 'k', model, models: [{ id: model }], contextWindow: 200000, ...more }));
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'auto', defaultWorkspace: work, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, stewardEnabledV1: false, providers, activeProvider: 'chat' }));
  port = await getFreePort();
  const env = { ...process.env, ...require('./lib/release-checks').releaseEnvironment(path.join(root, 'user'), home), RUYI_HOME: home, WCW_TEST_NO_NET_ANCHORS: '1' };
  const wb = spawn(process.execPath, [process.env.RUYI_TEST_SERVER_JS || path.resolve(__dirname, '../ruyi-workbench/app/server.js'), 'serve', '--port', String(port)], { cwd: root, env, windowsHide: true, stdio: 'ignore' });
  try {
    for (let i = 0; i < 900 && !((await call('GET', '/health')).includes('"ok":true') && fs.existsSync(path.join(home, 'runtime.json'))); i += 1) await sleep(100);
    token = JSON.parse(fs.readFileSync(path.join(home, 'runtime.json'), 'utf8')).token;
    // 刚启动时联网和 git 还没探完,新对话的头一回合会少几个工具(有意的,见 06 capabilitiesForTurn)。这里量的是协议,先等探完。
    for (let i = 0; i < 100 && /"provisional":true/.test(await call('GET', '/api/capabilities')); i += 1) await sleep(100);
    const names = Object.keys(P), lines = names.map(name => Array(4).fill(name));
    for (const a of names) for (const b of names) if (a !== b) lines.push([a, a, b, b, a, a]);
    let next = 0;
    const play = async () => {
      while (next < lines.length) {
        const n = next++, order = lines[n], id = JSON.parse(await call('POST', '/api/sessions', { title: order.join('>'), cwd: work })).session.id;
        const failed = [];
        for (const [turn, name] of order.entries()) {
          await call('PATCH', `/api/sessions/${id}`, { engineRoute: { engine: 'openai', providerId: name, model: P[name][2] } });
          const out = await call('POST', '/api/chat/stream', { sessionId: id, message: `LINE-${n} TURN-${turn} 读文件`, cwd: work });
          if (!out.includes('DONE-' + turn)) failed.push(`${turn}:${name} ${out.slice(-200)}`);
        }
        // 每一发和同一条路线(服务商习惯 + 协议)上一发比
        const sent = fake.seen.filter(e => e.line === n && !e.problem), before = new Map(), cuts = [];
        for (const e of sent) {
          const key = e.flavor + e.protocol, prev = before.get(key); before.set(key, e);
          if (!prev) continue;
          const got = against(prev, e), back = prev.turn + 1 < e.turn;
          if (TABLE) console.log(`  ${order[e.turn].padEnd(9)} 回合${e.turn} 第${e.step}发 ${back ? '换回来' : e.turn === prev.turn ? '循环里' : '下一条'} 开头保住 ${(got.kept * 100).toFixed(1)}%${got.where ? ' 断在 ' + got.where : ''}`);
          if (got.where) cuts.push(`回合${e.turn}第${e.step}发 保住 ${(got.kept * 100).toFixed(1)}% ${got.where}`);
        }
        ok(!failed.length && sent.length === order.length * 3, `${order.join(' → ')} 都说完了${failed.length ? ' :: ' + failed.join(' | ').slice(0, 400) : ''}`);
        ok(!cuts.length, `${n < names.length ? 'P1' : 'P2'} ${order.join(' → ')} 每一发都接着这条路线的上一发写${cuts.length ? `(断了 ${cuts.length} 次) :: ` + cuts.slice(0, 2).join(' | ').slice(0, 700) : ''}`);
      }
    };
    await Promise.all(Array.from({ length: 4 }, play));
    for (const name of ['chat', 'resp', 'claude']) {
      barriers.set(name, {});
      const sessionId = JSON.parse(await call('POST', '/api/sessions', { title: 'prefix-' + name, cwd: work })).session.id;
      await call('PATCH', '/api/sessions/' + sessionId, { permissionMode: 'bypass', confirm: true });
      const node = (id, maxIters) => ({ id, task: 'CACHE-' + name + '-' + id, toolTier: 'edit', maxIters, isolation: 'none',
        resources: ['file:' + ({ writer: 'news', reader: 'reader', limit: 'forbidden', early: 'early' })[id] + '-' + name + '.txt'] });
      const launch = nodes => call('POST', '/api/agent-workflow/launch', { sessionId, providerId: name, token, nodes });
      const requests = job => fake.seen.filter(e => e.route === name && e.helper === job);
      const intact = (job, length) => {
        const sent = requests(job), cuts = sent.slice(1).map((e, i) => against(sent[i], e).where).filter(Boolean);
        ok(sent.length === length && sent.every(e => e.protocol === ({ chat: 'chat', resp: 'responses', claude: 'messages' })[name]) && !cuts.length,
          `${name} ${job} 每一发都接着上一发写（${sent.length} 发） ${cuts[0] || ''}`);
      };
      const pair = await launch([node('writer', 5), node('reader', 5), { ...node('early', 2), dependsOn: ['writer'] }]);
      intact('reader', 4);
      const news = requests('reader').map(e => bare(e.body).split('同组节点的文件变更').length - 1);
      ok(news.join() === '0,0,1,1' && bare(requests('reader')[2].body).includes('news-' + name + '.txt'),
        `${name} 中途收到一次通知，后面仍在原处 ${news} ${news.length ? '' : pair.slice(0, 240)}`);
      intact('early', 3);
      const early = requests('early').map(e => e.body);
      ok(early.length === 3 && early.every(b => bare((b.input || b.messages).find(m => m.role === 'user')).includes('news-' + name + '.txt')) &&
        bare(early.at(-1)).includes('不要再调用任何工具'), name + ' 首次请求已收到文件通知，达到预算上限收尾时仍在原处');
      const result = JSON.parse(await launch([node('limit', 2)]) || '{}').results?.[0];
      intact('limit', 3);
      const last = requests('limit').at(-1)?.body, choice = last?.tool_choice;
      ok(last?.tools?.length && (name === 'claude' ? choice?.type : choice) === 'none' &&
        bare((last.input || last.messages).at(-1)).includes('不要再调用任何工具') && result?.status === 'succeeded' && result.result.includes('finished') &&
        !fs.existsSync(path.join(work, 'forbidden-' + name + '.txt')), name + ' 收尾保留工具表，在末尾要求直接作答，越界的调用没有执行');
    }
    // P3 管家:它每回合都带着「现在有哪些线程」这类现状。现状会变,变的只该是它自己,前面说过的话不能重读。
    for (const [k, name] of ['chat', 'respThink', 'claude'].entries()) {
      const line = 900 + k;
      await call('POST', '/api/config', { stewardEnabledV1: true, stewardProviderId: name, stewardModel: P[name][2] });
      await call('POST', '/api/steward/reset', {});
      const failed = [];
      for (let turn = 0; turn < 4; turn += 1) { const out = await call('POST', '/api/steward/message', { message: `LINE-${line} TURN-${turn} 看看现在怎么样` }); if (!out.includes('DONE-' + turn)) failed.push(`${turn} ${out.slice(-300)}`); }
      const sent = fake.seen.filter(e => e.line === line && !e.problem), rows = sent.slice(1).map((e, i) => ({ e, ...against(sent[i], e) }));
      if (TABLE) for (const r of rows) console.log(`  管家 ${name.padEnd(9)} 回合${r.e.turn} 第${r.e.step}发 开头保住 ${(r.kept * 100).toFixed(1)}% 丢 ${r.lost} 字${r.where ? ' 断在 ' + r.where : ''}`);
      ok(!failed.length && sent.length === 12, `P3 管家用 ${name} 说完四回合(${sent.length} 发)${failed.length ? ' :: ' + failed.join(' | ').slice(0, 500) : ''}`);
    }
  } catch (error) { ok(false, 'crashed: ' + (error && error.stack || error)); } finally {
    killOwnTree(wb); await fake.close(); await sleep(200);
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* 临时目录,留给系统清 */ }
  }
  t.done({ exit: true });
})();
