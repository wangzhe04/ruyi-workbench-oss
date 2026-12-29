require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(服务启动会同步 MCP 到 CLI 全局配置,见 lib 头注)
// E2E(安全审计修复 C):Claude CLI 的权限桥(/api/permission/request)按【这一回合的实效档】判,不按全局档。
//
// 修前 13d 读 config.permissionMode(全局)。全局 auto 时,一条被请求级 / 会话级收紧到 default 的回合:
// runClaudeTurn 按解析档 default 起 CLI(带 --permission-prompt-tool),CLI 为一次 Write 来问权限桥,
// 桥却拿全局 auto 去判 → edit 档直接 allow,用户收紧了的线程被静默放行。
//
// 真服务 + 一个写在临时目录里的最小假 CLI:它从 --mcp-config 读取实际 MCP definition,启动真实 stdio 子进程,
// 经 tools/call permission_prompt 以 Claude 名 `Write` 请求权限(不从 MCP 配置取管理 token 发 HTTP),
// 把桥的答复记到文件里,再按 stream-json 收尾。
//   (A) 全局 auto + 请求级 default:CLI 按 default 起(带权限桥);桥【不】自动放行 —— 发出 permission_request,
//       测试以用户身份拒绝,假 CLI 收到的是 deny。
//   (B) 对照:全局 auto、回合不收紧:CLI 按 auto 起;桥对 edit 档照旧直接 allow,不弹窗(auto 档的既有口径不变)。
//   (C) 大文件:用户点「允许」后,Claude Code 拿回来执行的必须是它自己那份入参,逐字相同。3.2.0 把这份答复当普通工具结果截短,
//       约 6 万字符以上的 Write 写出来中间缺一段、还夹着一行截断说明。经典接口与两个视角共用的决定接口各走一次。
//   (D) 第二个文件夹:CLI 先报出要跑的命令再来问;人在点「允许」之前自己在那边写的,不算这一轮改的,「撤销整轮」不动。
const { killOwnTree } = require('./lib/kill-own-tree');
const { createRunner } = require('./lib/harness');
const cp = require('child_process'), http = require('http'), path = require('path'), fs = require('fs'), os = require('os');
const { getFreePort } = require('./free-port.js');

const WB = path.resolve(__dirname, '..', 'ruyi-workbench');
const ROOT_TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wcw-claude-perm-bridge-'));
const HOME = path.join(ROOT_TMP, 'home');
const WORK = path.join(ROOT_TMP, 'work');
const FAKE_CLI = path.join(ROOT_TMP, 'fake-cli.js');
const CAPTURE = path.join(ROOT_TMP, 'bridge-replies.ndjson');
const INPUT = path.join(ROOT_TMP, 'big-input.json');
const COMMAND = path.join(ROOT_TMP, 'command.json');   // { command, writes: [file, text] }:问的是一条 Bash,放行后真的写
const PICK = path.join(ROOT_TMP, 'pick.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));

fs.mkdirSync(HOME, { recursive: true });
fs.mkdirSync(WORK, { recursive: true });
fs.writeFileSync(FAKE_CLI, `'use strict';
const fs = require('fs'), cp = require('child_process');
const { killOwnTree } = require(${JSON.stringify(path.join(__dirname, 'lib/kill-own-tree.js'))});
const argv = process.argv.slice(2);
const at = f => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : ''; };
const SID = 'fake-bridge-' + Math.random().toString(16).slice(2, 8);
const emit = o => process.stdout.write(JSON.stringify(o) + '\\n');
process.stdin.on('data', () => {}); process.stdin.on('error', () => {});
(async () => {
  const mcp = JSON.parse(fs.readFileSync(at('--mcp-config'), 'utf8'));
  const definition = mcp.mcpServers && mcp.mcpServers.ruyi;
  if (!definition || !definition.command || !Array.isArray(definition.args)) throw Error('Missing actual Ruyi MCP definition');
  emit({ type: 'system', subtype: 'init', session_id: SID, tools: [], model: 'fake-model' });
  const child = cp.spawn(definition.command, definition.args, { env: { ...process.env, ...definition.env },
    ...(definition.cwd ? { cwd: definition.cwd } : {}), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map(); let buffer = '', nextId = 0;
  const fail = error => { for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(error); } pending.clear(); };
  const closed = new Promise(resolve => child.once('close', resolve));
  child.once('error', fail); child.once('close', (code, signal) => fail(Error('MCP closed before reply: exit ' + code + ' ' + signal + ' ' + errors))); child.stdin.on('error', fail);
  let errors = ''; child.stderr.on('data', data => { errors = (errors + data).slice(-600); });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk; let end;
    while ((end = buffer.indexOf('\\n')) >= 0) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1); if (!line.trim()) continue;
      let value; try { value = JSON.parse(line); } catch { fail(Error('Invalid MCP JSON')); continue; }
      const entry = pending.get(value.id); if (!entry) continue;
      pending.delete(value.id); clearTimeout(entry.timer); entry.resolve(value);
    }
  });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId, timer = setTimeout(() => { pending.delete(id); reject(Error('MCP reply deadline')); }, 75000);
    pending.set(id, { resolve, reject, timer }); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\\n');
  });
  let reply, maxChars;
  const bash = fs.existsSync(${JSON.stringify(COMMAND)}) ? JSON.parse(fs.readFileSync(${JSON.stringify(COMMAND)}, 'utf8')) : null, TOOL = 'toolu_' + SID;
  if (bash) emit({ type: 'assistant', session_id: SID, message: { role: 'assistant', content: [{ type: 'tool_use', id: TOOL, name: 'Bash', input: { command: bash.command } }] } });
  try {
    const init = await rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'permission-bridge-fixture', version: '1' } });
    if (init.error) throw Error('MCP initialize failed');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\\n');
    const listed = await rpc('tools/list', {});
    maxChars = ((listed.result.tools.find(tool => tool.name === 'permission_prompt') || {})._meta || {})['anthropic/maxResultSizeChars'];
    const input = bash ? { command: bash.command } : fs.existsSync(${JSON.stringify(INPUT)}) ? JSON.parse(fs.readFileSync(${JSON.stringify(INPUT)}, 'utf8')) : { file_path: ${JSON.stringify(path.join(WORK, 'x.txt'))}, content: 'x' };
    const result = await rpc('tools/call', { name: 'permission_prompt', arguments: { tool_name: bash ? 'Bash' : input.from ? 'mcp__ruyi__file_move' : input.path ? 'file_write' : 'Write', input } });
    if (result.error) throw Error('MCP permission prompt failed');
    reply = JSON.parse(result.result.content.find(item => item.type === 'text').text);
    if (bash) {
      if (reply.behavior === 'allow') fs.writeFileSync(...bash.writes);
      emit({ type: 'user', session_id: SID, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: TOOL, is_error: reply.behavior !== 'allow', content: 'done' }] } });
    }
  } catch (error) { reply = { error: String(error && error.message) }; }
  finally {
    child.stdin.end(); let deadline;
    try { await Promise.race([closed, new Promise(resolve => { deadline = setTimeout(resolve, 2000); })]); }
    finally { clearTimeout(deadline); await killOwnTree(child); }
  }
  fs.appendFileSync(${JSON.stringify(CAPTURE)}, JSON.stringify({ permissionMode: at('--permission-mode'), promptTool: at('--permission-prompt-tool'), reply, maxChars }) + '\\n');
  emit({ type: 'assistant', session_id: SID, message: { role: 'assistant', content: [{ type: 'text', text: 'done' }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, result: 'done', session_id: SID, duration_ms: 10, num_turns: 1, usage: { input_tokens: 1, output_tokens: 1 } });
  process.exit(0);
})();
`);
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({
  configSchema: 7, version: '1.0.0', permissionMode: 'auto', engineMode: 'print',
  permissionBridge: true, includeWorkbenchMcp: true, autoImportClaudeCodeMcp: false, enableMcpDropIn: false,
  desktopMcp: { enabled: false, command: '', args: [], cwd: '', autodetect: false },
  defaultWorkspace: WORK, recentWorkspaces: [], permissionTimeoutMs: 60000,
}, null, 2));

function health(port) { return new Promise(res => { const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 800 }, resp => { let b = ''; resp.on('data', c => (b += c)); resp.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); }); }
function postJson(port, p, payload, headers = {}) {
  return new Promise(resolve => {
    const data = JSON.stringify(payload);
    const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', timeout: 20000, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers } }, res => {
      let b = ''; res.on('data', c => (b += c)); res.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve(null); } });
    });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
    req.write(data); req.end();
  });
}
// 读 /api/chat/stream 的 NDJSON;每来一条事件交给 onEvent(可以在流还开着时去答权限)。
function chatStream(port, payload, onEvent) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload);
    const events = [];
    const req = http.request({ host: '127.0.0.1', port, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, res => {
      let buf = '';
      const take = line => { if (!line.trim()) return; let e; try { e = JSON.parse(line); } catch { return; } events.push(e); try { onEvent(e); } catch { /* ignore */ } };
      res.on('data', c => { buf += c; let nl; while ((nl = buf.indexOf('\n')) >= 0) { take(buf.slice(0, nl)); buf = buf.slice(nl + 1); } });
      res.on('end', () => { take(buf); resolve(events); });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}
const readReplies = () => { try { return fs.readFileSync(CAPTURE, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };

(async () => {
  const t = createRunner('CLAUDE PERMISSION BRIDGE MODE');
  const { ok } = t;
  const PORT = await getFreePort();
  const wb = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(PORT)], {
    cwd: WB, windowsHide: true,
    env: { ...process.env, WIN_CLAUDE_WORKBENCH_HOME: HOME, RUYI_HOME: HOME, USERPROFILE: HOME, HOME, WCW_FAKE_CLAUDE: FAKE_CLI,
      RUYI_TEST_PICK_FILE: PICK, NODE_OPTIONS: '--require=' + JSON.stringify(path.join(__dirname, 'lib', 'pick-folder-preload.js').replace(/\\/g, '/')) },
  });
  wb.stderr.on('data', d => String(d).split(/\r?\n/).forEach(l => l.trim() && console.log('[wb!] ' + l.trim())));
  try {
    let h = null; for (let i = 0; i < 100 && !h; i++) { await sleep(150); h = await health(PORT); }
    ok(!!h, 'workbench up on :' + PORT);
    const created = await postJson(PORT, '/api/sessions', { title: 'bridge', cwd: WORK });
    const sid = created && created.session && created.session.id;
    ok(!!sid, 'session created');

    // (A) 全局 auto,这一单请求级收紧到 default。
    const askedA = [];
    const evA = await chatStream(PORT, { sessionId: sid, message: '写个文件', cwd: WORK, permissionMode: 'default' }, e => {
      if (e && e.type === 'permission_request') {
        askedA.push(e);
        void postJson(PORT, '/api/permission/decision', { requestId: e.requestId, behavior: 'deny', message: 'user said no' });
      }
    });
    const repA = readReplies()[0] || {};
    ok(repA.permissionMode === 'default' && repA.promptTool, `A1 CLI 按回合解析档 default 起、带权限桥(got ${repA.permissionMode} / ${repA.promptTool})`);
    ok(askedA.length === 1 && askedA[0].toolName === 'Write' && askedA[0].tier === 'edit',
      `A2 桥按 default 判 edit 档 → 发出 permission_request 让人决定,而不是按全局 auto 放行(got ${askedA.length} 条)`);
    ok(repA.reply && repA.reply.behavior === 'deny', `A3 假 CLI 收到的是用户的拒绝(got ${JSON.stringify(repA.reply)})`);
    ok(evA.length > 0, 'A4 回合流正常返回');
    ok(askedA[0]?.canPersist === false, 'A5 CLI 权限桥的请求不提供跨线程永久放行');

    // (B) 对照:回合不收紧 → 跟随全局 auto。
    const askedB = [];
    await chatStream(PORT, { sessionId: sid, message: '再写一个', cwd: WORK }, e => {
      if (e && e.type === 'permission_request') {
        askedB.push(e);
        void postJson(PORT, '/api/permission/decision', { requestId: e.requestId, behavior: 'deny' });
      }
    });
    const repB = readReplies()[1] || {};
    ok(repB.permissionMode === 'auto', `B1 不收紧时 CLI 按全局 auto 起(got ${repB.permissionMode})`);
    ok(askedB.length === 0 && repB.reply && repB.reply.behavior === 'allow',
      `B2 auto 档 edit 请求照旧直接放行、不弹窗(got ${askedB.length} 条 / ${JSON.stringify(repB.reply)})`);

    // (C) 大文件,每次都由用户点「允许」。
    const big = { file_path: path.join(WORK, 'big.md'), content: '第一行,如意。\r\n\t"引号" \\ 反斜杠 \u{1F600}\n'.repeat(5000) + 'const a = { b: 1 }; // x\n'.repeat(8000) };
    fs.writeFileSync(INPUT, JSON.stringify(big));
    const allow = {
      classic: e => postJson(PORT, '/api/permission/decision', { requestId: e.requestId, behavior: 'allow' }),
      shared: async e => {
        const { token } = JSON.parse(fs.readFileSync(path.join(HOME, 'runtime.json'), 'utf8'));
        for (let i = 0; i < 40; i++) {
          const done = await postJson(PORT, `/api/missions/${sid}/interventions/${e.requestId}/decision`, { expectedVersion: 0, idempotencyKey: 'big-' + e.requestId, action: 'allow' }, { 'x-wcw-token': token });
          if (done && done.ok) return;
          await sleep(100);
        }
      },
    };
    let turn = 1;
    for (const [way, decide] of Object.entries(allow)) {
      const shown = [];
      await chatStream(PORT, { sessionId: sid, message: '写个大文件', cwd: WORK, permissionMode: 'default' }, e => {
        if (e && e.type === 'permission_request') { shown.push(e); void decide(e); }
      });
      const got = readReplies()[++turn] || {}, back = got.reply && got.reply.updatedInput || {};
      ok(shown.length === 1 && got.reply && got.reply.behavior === 'allow', `C1 ${way}:问了一次,答复是允许(got ${shown.length} 条 / ${got.reply && (got.reply.behavior || got.reply.error)})`);
      ok(JSON.stringify(back) === JSON.stringify(big), `C2 ${way}:拿回来的入参逐字相同(${String(back.content || '').length} / ${big.content.length} 字符)`);
      ok(got.maxChars === 500000, `C3 ${way}:工具清单告诉 Claude Code 这份答复可以很长(got ${got.maxChars})`);
    }

    fs.writeFileSync(INPUT, JSON.stringify({ path: path.join(ROOT_TMP, 'outside.md'), content: 'x' }));
    const outside = await chatStream(PORT, { sessionId: sid, message: '写到外面', cwd: WORK, permissionMode: 'default' }, e => {
      if (e?.type === 'permission_request') void postJson(PORT, '/api/permission/decision', { requestId: e.requestId, behavior: 'deny' });
    });
    const request = outside.find(e => e.type === 'permission_request' && e.toolName === 'file_write');
    ok(request?.canPersist === false && request.alwaysAsk === true, 'C4 桥用原生工具名写到线程文件夹外，每次都问，也不提供永久放行');

    const { token } = JSON.parse(fs.readFileSync(path.join(HOME, 'runtime.json'), 'utf8')), auth = { 'x-wcw-token': token };
    const move = { from: 'report.txt', to: 'final.txt' };
    fs.writeFileSync(path.join(WORK, move.from), 'old');
    fs.writeFileSync(INPUT, JSON.stringify(move));
    let pendingMove;
    await chatStream(PORT, { sessionId: sid, message: 'Rename report.txt', cwd: WORK, permissionMode: 'default' }, async e => {
      if (e?.type !== 'permission_request') return;
      for (let i = 0; i < 40 && !pendingMove; i++) {
        const index = await fetch(`http://127.0.0.1:${PORT}/api/interventions?sessionId=${sid}`, { headers: auth }).then(r => r.json()).catch(() => null);
        pendingMove = index?.pending?.find(item => item.id === e.requestId && item.deliverable);
        if (!pendingMove) await sleep(100);
      }
      await postJson(PORT, '/api/permission/decision', { requestId: e.requestId, behavior: 'deny' });
    });
    const target = pendingMove?.displayTarget;
    ok(target?.name === 'file_move' && target.input?.from === move.from && target.input?.to === move.to, 'C5 A pending CLI move keeps both filenames on reload');

    // (D) 第二个文件夹里:命令报出来以后、点「允许」之前,人自己写完了一页。
    const own = path.join(ROOT_TMP, 'own'), more = path.join(ROOT_TMP, 'more'), at = name => path.join(more, name), text = name => fs.existsSync(at(name)) ? fs.readFileSync(at(name), 'utf8') : null;
    for (const dir of [own, more]) { fs.mkdirSync(dir); for (const name of ['a.js', 'b.js']) fs.writeFileSync(path.join(dir, name), 'old'); }
    fs.writeFileSync(PICK, JSON.stringify({ pick: more })); fs.writeFileSync(COMMAND, JSON.stringify({ command: `edit "${at('a.js')}"`, writes: [at('a.js'), 'by the command'] }));
    const two = (await postJson(PORT, '/api/sessions', { title: 'two', cwd: own })).session.id, added = await postJson(PORT, '/api/session/second-folder', { sessionId: two, action: 'add' }, auth);
    ok(added && added.folder && added.folder.edit === true, 'D0 第二个文件夹加上了,可以改');
    let question = 0;
    await chatStream(PORT, { sessionId: two, message: '修改代码', cwd: own, permissionMode: 'default' }, e => {
      if (!e || e.type !== 'permission_request') return;
      question += 1; setTimeout(() => { fs.writeFileSync(at('b.js'), 'of the person'); fs.writeFileSync(at('mine.md'), 'a page of the person'); }, 700);
      setTimeout(() => postJson(PORT, '/api/permission/decision', { requestId: e.requestId, behavior: 'allow' }), 1400);
    });
    const kept = (await (await fetch(`http://127.0.0.1:${PORT}/api/sessions/${two}`, { headers: auth })).json()).session;
    const summary = kept.messages.map(row => row.turnSummary).filter(Boolean).at(-1) || {}, unclear = (summary.unclear && summary.unclear.files || []).map(file => path.basename(file)).sort();
    ok(question === 1 && text('a.js') === 'by the command', `D1 问了一次,放行后命令改了那边的文件(got ${question} / ${text('a.js')})`);
    ok(JSON.stringify(unclear) === JSON.stringify(['b.js', 'mine.md']), `D2 点「允许」之前人写的,标明看不出是这一轮改的(got ${JSON.stringify(unclear)} / ${JSON.stringify((summary.filesChanged || []).map(row => path.basename(row.path)))})`);
    await postJson(PORT, '/api/checkpoints/rollback', { sessionId: two, turnSeq: 1 }, auth);
    ok(text('a.js') === 'old' && text('b.js') === 'of the person' && text('mine.md') === 'a page of the person', `D3 撤销整轮:命令改的回来了,人写的还在(got ${JSON.stringify(['a.js', 'b.js', 'mine.md'].map(text))})`);
  } catch (e) {
    t.fail('fatal: ' + (e && e.stack || e));
  } finally {
    try { killOwnTree(wb); } catch { /* gone */ }
    await sleep(200);
    try { fs.rmSync(ROOT_TMP, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  t.done({ exit: true });
})();
