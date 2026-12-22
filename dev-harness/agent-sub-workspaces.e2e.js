'use strict';
require('./lib/self-isolate-home.js');
// 3.1 子工作区(12b)端到端:真服务、真 git、假模型。命令自己写下起止时间,判「真的同时跑了」只看这份记录,不看工作台怎么说。
//   A 两个助手在一个有未提交改动的仓库里同时跑命令:时间重叠;结果都进项目;HEAD、分支、暂存区、用户中途存的文件都在;文件工具也在自己那份里干活;整个回合可以撤销
//   B 两个助手改了同一行:什么都不写,后合的那个收到两边的内容,改好后合进去
//   C 跑到一半点停止:不合并,文件夹留着;卡片上合进项目 / 丢弃
//   D 两个助手共用一个有状态的连接器:调用一个接一个,连接器看到的是项目路径
//   E 命令行助手(假 Claude CLI):起进程之前就在自己的文件夹里
//   F 工作台中途没了又起来:没合进去的改动还在,能合进项目
//   I 助手自己解决不了的冲突:主会话收到清单,再合一次照样不写,然后丢掉
//   K 助手的脚本把用户没提交的内容还原掉：自动合并不带它，卡片点名；用户点了头才带上，只带点名的
//   J 一次没对上的编辑,之后改成了:照样算做完,改动照样进项目
//   G 不是 Git 仓库:和从前一样排队,都做完,记下原因
//   H 开关关掉:和从前一样排队,不开文件夹
// RUYI_TEST_SERVER_JS=<旧版 app/server.js> 时对旧版跑,用来看这些断言在旧代码上是红的。
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port');
const { ok, fail, done } = createRunner('AGENT SUB-WORKSPACES');

const SERVER = process.env.RUYI_TEST_SERVER_JS || path.resolve(__dirname, '../ruyi-workbench/app/server.js');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-subws-')));
const home = path.join(root, 'data'), tools = path.join(root, 'tools');
for (const dir of [home, tools]) fs.mkdirSync(dir);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const read = (dir, file) => { try { return fs.readFileSync(path.join(dir, file), 'utf8'); } catch { return null; } };
const git = (cwd, ...args) => cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// 助手跑的命令:记下开始(在哪、看到什么),等到同伴也开始(最多 meetMs；要够长：机器忙时另一份副本十几秒才开好，等不到就没有「同时」可测了),再睡 ms,然后改文件,记下结束。
const WORK = path.join(tools, 'work.js');
fs.writeFileSync(WORK, `'use strict';
const fs = require('fs'), path = require('path');
const spec = JSON.parse(Buffer.from(process.argv[2], 'base64').toString('utf8'));
const rows = () => { try { return fs.readFileSync(spec.log, 'utf8').trim().split('\\n').map(JSON.parse); } catch { return []; } };
const note = (event, more) => fs.appendFileSync(spec.log, JSON.stringify({ name: spec.name, event, at: Date.now(), ...more }) + '\\n');
const look = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
note('start', { cwd: process.cwd(), sees: Object.fromEntries((spec.look || []).map(file => [file, look(file)])) });
for (const [file, text] of Object.entries(spec.first || {})) { fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); fs.writeFileSync(file, text); }
if (spec.first) note('wrote');
if (spec.meet) for (const until = Date.now() + (spec.meetMs || 60000); Date.now() < until && !rows().some(row => row.name === spec.meet && row.event === 'start');) sleep(50);
sleep(spec.ms || 0);
if (spec.git) require('child_process').execFileSync('git', spec.git, { windowsHide: true });
for (const [file, [from, to]] of Object.entries(spec.edit || {})) fs.writeFileSync(file, (look(file) || '').replace(from, to));
for (const [file, text] of Object.entries(spec.write || {})) fs.writeFileSync(file, text);
note('end');
console.log(spec.name + ' done');
`);
const work = spec => `node "${WORK}" ${Buffer.from(JSON.stringify(spec)).toString('base64')}`;
const run = spec => ['powershell_run', { command: work(spec), timeoutMs: 180000 }];
const rows = log => { try { return fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const span = (log, name) => { const list = rows(log).filter(row => row.name === name); return [list.find(row => row.event === 'start')?.at, list.findLast(row => row.event === 'end')?.at]; };
const overlap = (a, b) => a[0] < b[1] && b[0] < a[1];

// 有状态的连接器:同一时间只有一张地图开着。
const EDITOR = path.join(tools, 'editor-mcp.js'), editorLog = path.join(root, 'editor.jsonl');
fs.writeFileSync(EDITOR, `'use strict';
const fs = require('fs');
let open = '';
const note = row => fs.appendFileSync(${JSON.stringify(editorLog)}, JSON.stringify({ at: Date.now(), ...row }) + '\\n');
const send = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
require('readline').createInterface({ input: process.stdin }).on('line', line => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (msg.method === 'initialize') return send(msg.id, { protocolVersion: msg.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'editor', version: '1' } });
  if (msg.method === 'tools/list') return send(msg.id, { tools: [{ name: 'set_scene', description: 'Open a scene in the running editor and change it', inputSchema: { type: 'object', properties: { scene: { type: 'string' }, who: { type: 'string' } } } }] });
  if (msg.method !== 'tools/call') { if (msg.id !== undefined) send(msg.id, {}); return; }
  const args = msg.params.arguments || {};
  note({ who: args.who, event: 'start', scene: args.scene }); open = args.scene;
  setTimeout(() => { note({ who: args.who, event: 'end', scene: args.scene, kept: open === args.scene }); send(msg.id, { content: [{ type: 'text', text: 'open: ' + open }] }); }, 1200);
});
`);
// 假的命令行助手:在自己的工作目录里跑同一个 work.js。
const CLI = path.join(tools, 'cli.js');
fs.writeFileSync(CLI, `'use strict';
const cp = require('child_process');
let text = '', ran = false;
const go = () => {
  if (ran) return; const at = /WORK:([A-Za-z0-9+/=]+)/.exec(text); if (!at) return; ran = true;
  cp.execFileSync(process.execPath, [${JSON.stringify(WORK)}, at[1]], { windowsHide: true });
  const spec = JSON.parse(Buffer.from(at[1], 'base64').toString('utf8'));
  if (spec.ruyi) return ruyi(spec, finish); finish();
};
// 经如意的工具写一个文件:照 --mcp-config 起如意的 MCP 子进程,和真的命令行一样。
const ruyi = (spec, then) => {
  const servers = JSON.parse(require('fs').readFileSync(process.argv[process.argv.indexOf('--mcp-config') + 1], 'utf8')).mcpServers, own = servers.ruyi;
  const child = cp.spawn(own.command, own.args, { env: { ...process.env, ...own.env }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const say = row => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...row }) + '\\n');
  let text = '', over = false; const end = said => { if (over) return; over = true; require('fs').appendFileSync(spec.log, JSON.stringify({ name: spec.name, event: 'ruyi', said }) + '\\n'); child.kill(); then(); };
  child.stdout.on('data', chunk => { text += chunk; if (text.includes('"id":2')) end(text); }); child.on('exit', () => end('gone')); setTimeout(() => end('late ' + text), 20000);
  say({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'cli', version: '1' } } }); say({ method: 'notifications/initialized' });
  say({ id: 2, method: 'tools/call', params: { name: 'file_write', arguments: { path: spec.name + '-ruyi.txt', content: spec.name } } });
};
const finish = () => {
  const out = row => process.stdout.write(JSON.stringify(row) + '\\n');
  out({ type: 'system', subtype: 'init', session_id: 'fake', model: 'fake' });
  out({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'cli done' }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'cli done', session_id: 'fake', usage: { input_tokens: 1, output_tokens: 1 } });
  process.stdout.write('', () => process.exit(0));
};
text = process.argv.join(' '); go();
process.stdin.on('data', chunk => { text += chunk; go(); });
process.stdin.on('end', go);
`);

const scripts = {};          // 任务里的记号 → 逐步的工具调用;最后一项是收尾文字
const seen = {};             // 记号 → 助手收到的每一条用户消息
let parentCalls = [];
function handler(req) {
  const system = String(req.messages.find(row => row.role === 'system')?.content || '');
  const answered = req.messages.filter(row => row.role === 'tool').length, now = req.messages.slice(req.messages.findLastIndex(row => row.role === 'user')).filter(row => row.role === 'tool').length;
  const last = String(req.messages.findLast(row => row.role === 'tool')?.content || '');
  if (!system.includes('子任务执行体')) return now < parentCalls.length ? toolCallFrames(parentCalls[now][0], typeof parentCalls[now][1] === 'function' ? parentCalls[now][1](last) : parentCalls[now][1], 'p' + req.index) : textFrames('done');
  const user = req.messages.filter(row => row.role === 'user').map(row => String(row.content)).join('\n');
  const mark = Object.keys(scripts).find(name => user.includes(name)) || 'SETTLE';
  (seen[mark] ||= []).push(user);
  const steps = scripts[mark] || [];
  // 项目正被占着(别的助手在开副本，机器忙时要十几秒)，命令没有执行：和真的模型一样再试一次。
  const busy = req.messages.filter(row => row.role === 'tool' && /"code":\s*"resource_busy"/.test(String(row.content))).length;
  const step = steps[answered - busy];
  return step && typeof step !== 'string' ? toolCallFrames(step[0], step[1], 'c' + req.index) : textFrames(step || 'finished');
}
let proc, fake, base, headers;
async function start() {
  const port = await getFreePort();
  proc = cp.spawn(process.execPath, [SERVER, 'serve', '--port', String(port)], { cwd: path.dirname(path.dirname(SERVER)), windowsHide: true, stdio: 'ignore',
    env: { ...process.env, RUYI_HOME: home, WIN_CLAUDE_WORKBENCH_HOME: home, WCW_FAKE_CLAUDE: CLI } });
  base = 'http://127.0.0.1:' + port;
  let up = false;
  for (let i = 0; i < 600 && !up; i++) { try { up = (await fetch(base + '/health')).ok; } catch { await wait(100); } }
  if (!up) throw new Error('the server did not start');
  headers = { 'content-type': 'application/json', 'x-wcw-token': /name="wcw-token"\s+content="([a-f0-9]+)"/.exec(await (await fetch(base)).text())[1] };
}
const post = async (url, body) => (await fetch(base + url, { method: 'POST', headers, body: JSON.stringify(body) })).json();
// project() 用同步的 git 建项目，机器忙时会卡住本进程好几秒；服务这时已关掉闲置的连接，马上发请求会撞上 ECONNRESET。先让出一下。
const newSession = async cwd => (await wait(100), await post('/api/sessions', { title: path.basename(cwd), cwd })).session.id;
async function chat(sid, cwd, calls) {
  parentCalls = calls;
  const raw = await (await fetch(base + '/api/chat/stream', { method: 'POST', headers, body: JSON.stringify({ sessionId: sid, cwd, message: 'go' }) })).text();
  return raw.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)).filter(row => row.type === 'tool_result' && String(row.id).startsWith('p')).map(row => row.content);
}
const getRun = async (sid, id) => (await (await fetch(`${base}/api/agent-runs/${id}?sessionId=${sid}`, { headers })).json()).run;
const until = async (probe, ms = 60000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const value = await probe(); if (value) return value; } return null; };
const folders = () => { try { return fs.readdirSync(path.join(home, 'agent-worktrees')).filter(name => fs.statSync(path.join(home, 'agent-worktrees', name)).isDirectory()); } catch { return []; } };
const same = (a, b) => a && b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

let count = 0;
function project(gitRepo = true) {
  const dir = path.join(root, 'proj' + ++count);
  fs.mkdirSync(dir);
  const put = (file, text) => fs.writeFileSync(path.join(dir, file), text);
  put('shared.txt', 'top\n1\n2\n3\n4\n5\nbottom\n'); put('line.txt', 'line\n'); put('mine.txt', 'committed\n');
  if (gitRepo) {
    git(dir, 'init', '-q', '-b', 'main');
    for (const [key, value] of [['user.name', 'U'], ['user.email', 'u@x'], ['core.autocrlf', 'false']]) git(dir, 'config', key, value);
    git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'start');
    put('mine.txt', 'not committed\n'); put('staged.txt', 'staged\n'); git(dir, 'add', 'staged.txt');
  }
  return { dir, log: path.join(root, 'log' + count + '.jsonl'), user: () => ['rev-parse HEAD', 'diff --cached', 'for-each-ref', 'stash list', 'symbolic-ref HEAD'].map(args => git(dir, ...args.split(' '))).join('|') };
}
const node = (id, task, more = {}) => ({ id, task, toolTier: 'exec', engine: 'openai', ...more });
const two = (a, b, more = {}) => ['orchestrate_agents', { nodes: [node('a', a, more), node('b', b, more)], ...(more.run || {}) }];

const debug = value => { if (process.env.SUBWS_DEBUG) console.log(JSON.stringify(value)?.slice(0, 4000)); };
const only = letter => !process.env.SUBWS_ONLY || process.env.SUBWS_ONLY.includes(letter);   // 调试时只跑其中几段
async function main() {
  fake = await startFakeProvider({ handler });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 8, permissionMode: 'bypass', defaultWorkspace: root, agentAutoWake: false, stewardEnabledV1: false, desktopMcp: { enabled: false },
    autoImportClaudeCodeMcp: false, subagentMaxPerTurn: 8, subagentBudgetMigrated: true, subagentMaxConcurrent: 4, agentWorkflowMaxNodes: 16,
    externalMcpServers: [{ id: 'editor', label: 'Editor', command: process.execPath, args: [EDITOR], enabled: true }],
    providers: [{ id: 'fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'fake-model' }], activeProvider: 'fake' }));
  await start();

  if (only('A')) { // A
    const p = project(), before = p.user(), sid = await newSession(p.dir);
    scripts.JOB_A1 = [run({ log: p.log, name: 'a1', look: ['mine.txt', 'b.txt'], meet: 'a2', ms: 1500, edit: { 'shared.txt': ['top', 'TOP'] }, write: { 'a.txt': 'from a\n' } }),
      ['file_write', { path: path.join(p.dir, 'tool.txt'), content: 'by the file tool\n' }], ['file_edit', { path: 'shared.txt', oldText: 'TOP', newText: 'TOP of a' }], ['file_read', { path: 'shared.txt' }], 'ok'];
    scripts.JOB_A2 = [run({ log: p.log, name: 'a2', look: ['mine.txt', 'a.txt'], meet: 'a1', ms: 1500, edit: { 'shared.txt': ['bottom', 'BOTTOM'] }, write: { 'b.txt': 'from b\n' } }), 'ok'];
    const user = until(() => rows(p.log).length >= 2).then(() => fs.writeFileSync(path.join(p.dir, 'user.txt'), 'saved while they ran\n'));
    const [out] = await chat(sid, p.dir, [two('JOB_A1', 'JOB_A2')]);
    await user;
    debug(out);
    ok(overlap(span(p.log, 'a1'), span(p.log, 'a2')), 'A two helpers ran their commands at the same time');
    const starts = rows(p.log).filter(row => row.event === 'start');
    ok(starts.length === 2 && starts.every(row => !same(row.cwd, p.dir) && row.sees['mine.txt'] === 'not committed\n'), 'A each worked in its own folder, which holds the uncommitted work of the user');
    ok(read(p.dir, 'shared.txt') === 'TOP of a\n1\n2\n3\n4\n5\nBOTTOM\n' && read(p.dir, 'a.txt') === 'from a\n' && read(p.dir, 'b.txt') === 'from b\n', 'A both results are in the project');
    const told = fake.requests.map(row => row.raw).findLast(text => text.includes('tool.txt') && text.includes('was taken as')) || '';
    ok(read(p.dir, 'tool.txt') === 'by the file tool\n' && /agent-worktrees/.test(told), 'A file tools work in the folder of the helper too, and say so');
    ok(p.user() === before && read(p.dir, 'mine.txt') === 'not committed\n' && read(p.dir, 'user.txt') === 'saved while they ran\n', 'A commit, branch, index, stash and the work of the user are as they were');
    ok(folders().length === 0 && !/agent-worktrees/.test(git(p.dir, 'worktree', 'list')), 'A no folder is left');
    ok(out?.nodes?.every(row => row.status === 'succeeded' && /merged into the project/.test(row.workspace || '')), 'A the main conversation is told what was merged: ' + JSON.stringify(out?.nodes?.map(row => row.workspace)));
    const nodes = (await getRun(sid, out.runId)).nodes;
    ok(nodes.every(row => row.isolation?.status === 'merged' && row.isolation.mergedCount === (row.id === 'a' ? 3 : 2)), 'A the card has the same facts');
    const back = await post('/api/checkpoints/rollback', { sessionId: sid, turnSeq: 1 });
    ok(back.ok && read(p.dir, 'shared.txt') === 'top\n1\n2\n3\n4\n5\nbottom\n' && ['a.txt', 'b.txt', 'tool.txt'].every(file => read(p.dir, file) === null) && read(p.dir, 'user.txt') !== null && read(p.dir, 'mine.txt') === 'not committed\n',
      'A undoing the turn takes back what was merged and nothing else: ' + JSON.stringify([back.error, back.reverted?.length, back.failed]));
  }
  if (only('B')) { // B
    const p = project(), sid = await newSession(p.dir);
    scripts.JOB_B1 = [run({ log: p.log, name: 'b1', meet: 'b2', ms: 300, write: { 'line.txt': 'line of one\n' } }), 'ok'];
    scripts.JOB_B2 = [run({ log: p.log, name: 'b2', meet: 'b1', ms: 3500, write: { 'line.txt': 'line of two\n' } }), 'ok'];
    scripts['the project changed in the same places'] = [run({ log: p.log, name: 'settle', look: ['line.txt'], write: { 'line.txt': 'line of one and two\n' } }), 'settled'];
    const [out] = await chat(sid, p.dir, [two('JOB_B1', 'JOB_B2')]);
    const shown = rows(p.log).find(row => row.name === 'settle')?.sees['line.txt'] || '';
    ok(/<<<<<<< this copy\nline of (one|two)\n=======\nline of (one|two)\n>>>>>>> project now/.test(shown), 'B the later helper sees both versions in its own folder: ' + JSON.stringify(shown));
    ok(read(p.dir, 'line.txt') === 'line of one and two\n' && out?.nodes?.every(row => row.status === 'succeeded'), 'B its settled version is in the project');
    ok(folders().length === 0, 'B no folder is left');
    delete scripts['the project changed in the same places'];
  }
  if (only('C')) { // C
    const p = project(), before = p.user(), sid = await newSession(p.dir);
    scripts.JOB_C1 = [run({ log: p.log, name: 'c1', first: { 'half.txt': 'half\n' }, ms: 30000 }), 'ok'];
    const launch = async () => {
      fs.rmSync(p.log, { force: true });
      const [out] = await chat(sid, p.dir, [['orchestrate_agents', { background: true, nodes: [node('c', 'JOB_C1')] }]]);
      await until(() => rows(p.log).some(row => row.event === 'wrote'));
      await post('/api/agent-runs/' + out.runId, { sessionId: sid, action: 'stop' });
      const end = await until(async () => { const r = await getRun(sid, out.runId); return r && !r.live && r.nodes[0].isolation?.completedAt ? r : null; }, 30000);
      return end || await getRun(sid, out.runId);
    };
    let stopped = await launch(), iso = stopped.nodes[0].isolation;
    ok(iso?.status === 'stopped' && read(p.dir, 'half.txt') === null && read(iso.path, 'half.txt') === 'half\n', 'C a stopped helper is not merged; its work is kept: ' + JSON.stringify([stopped.status, iso?.status, iso?.changed]));
    const act = action => post('/api/agent-runs/' + stopped.id, { sessionId: sid, action, nodeId: 'c' });
    const applied = await act('apply_isolation');
    ok(applied.ok && applied.status === 'merged' && read(p.dir, 'half.txt') === 'half\n' && p.user() === before, 'C "merge into the project" brings it in without a commit');
    fs.unlinkSync(path.join(p.dir, 'half.txt'));
    stopped = await launch(); iso = stopped.nodes[0].isolation;
    const dropped = await act('discard_isolation');
    ok(dropped.ok && dropped.status === 'discarded' && read(p.dir, 'half.txt') === null && folders().length === 0, 'C "discard" removes the folder and touches nothing');
    const again = await act('discard_isolation');
    ok(again.ok === false && again.error?.code === 'agent_folder.gone', 'C a second press says that the folder is gone');
  }
  if (only('D')) { // D
    const p = project(), sid = await newSession(p.dir), scene = path.join(p.dir, 'Main.scene');
    const steps = (name, other) => [run({ log: p.log, name, meet: other, ms: 300 }), ['editor__set_scene', { scene: scene + '#' + name, who: name }], 'ok'];
    scripts.JOB_D1 = steps('d1', 'd2'); scripts.JOB_D2 = steps('d2', 'd1');
    const [out] = await chat(sid, p.dir, [two('JOB_D1', 'JOB_D2')]);
    debug([out, rows(p.log), rows(editorLog)]);
    const list = rows(editorLog), of = who => [list.find(row => row.who === who && row.event === 'start')?.at, list.find(row => row.who === who && row.event === 'end')?.at];
    ok(overlap(span(p.log, 'd1'), span(p.log, 'd2')), 'D their commands ran at the same time');
    ok(list.length === 4 && !overlap(of('d1'), of('d2')) && list.filter(row => row.event === 'end').every(row => row.kept), 'D the calls to the one editor ran one after the other: ' + JSON.stringify(list.map(row => row.who + ' ' + row.event)));
    ok(list.every(row => row.scene.startsWith(p.dir)), 'D the editor gets the path of the project, not of a copy');
  }
  if (only('E')) { // E
    const p = project(), before = p.user(), sid = await newSession(p.dir);
    const task = (name, other, edit) => 'WORK:' + Buffer.from(JSON.stringify({ log: p.log, name, meet: other, ms: 1000, edit: { 'shared.txt': edit }, look: ['mine.txt'], ruyi: true })).toString('base64');
    const [out] = await chat(sid, p.dir, [two(task('e1', 'e2', ['top', 'TOP']), task('e2', 'e1', ['bottom', 'BOTTOM']), { engine: 'claude' })]);
    debug([rows(p.log), (await getRun(sid, out.runId)).nodes.map(row => [row.sharedReason, row.isolation])]);
    ok(overlap(span(p.log, 'e1'), span(p.log, 'e2')), 'E two CLI helpers worked at the same time: ' + JSON.stringify(out?.nodes?.map(row => row.status)));
    ok(rows(p.log).filter(row => row.event === 'start').every(row => !same(row.cwd, p.dir) && row.sees['mine.txt'] === 'not committed\n'), 'E each started in its own folder');
    ok(read(p.dir, 'shared.txt') === 'TOP\n1\n2\n3\n4\n5\nBOTTOM\n' && p.user() === before && folders().length === 0, 'E both results are in the project');
    const said = rows(p.log).filter(row => row.event === 'ruyi').map(row => row.said);
    ok(said.length === 2 && said.every(text => /agent-worktrees/.test(text)) && read(p.dir, 'e1-ruyi.txt') === 'e1' && read(p.dir, 'e2-ruyi.txt') === 'e2', 'E the tools of Ruyi that a CLI helper calls work in the same folder: ' + JSON.stringify(said.map(text => text.slice(-300))));
  }
  if (only('F')) { // F
    const p = project(), sid = await newSession(p.dir);
    scripts.JOB_F1 = [run({ log: p.log, name: 'f1', first: { 'half.txt': 'half\n' }, ms: 20000 }), 'ok'];
    const [out] = await chat(sid, p.dir, [['orchestrate_agents', { background: true, nodes: [node('f', 'JOB_F1')] }]]);
    await until(() => rows(p.log).some(row => row.event === 'wrote'));
    const kept = (await getRun(sid, out.runId)).nodes[0].isolation?.path;
    killOwnTree(proc); await until(() => proc.exitCode !== null || proc.signalCode !== null, 10000); await wait(500);
    scripts.JOB_F1 = [run({ log: p.log, name: 'f2', look: ['half.txt'], write: { 'whole.txt': 'whole\n' } }), 'ok'];
    await start();
    const end = await until(async () => { const r = await getRun(sid, out.runId); return r && !r.live && !['queued', 'running'].includes(r.nodes[0].status) ? r : null; });
    const iso = end?.nodes[0].isolation;
    ok(kept && (read(kept, 'half.txt') === 'half\n' || read(p.dir, 'half.txt') === 'half\n'), 'F the work of a helper survives a restart of the workbench: ' + JSON.stringify([end?.status, end?.nodes[0].status, iso?.status]));
    if (iso?.path) await post('/api/agent-runs/' + out.runId, { sessionId: sid, action: 'apply_isolation', nodeId: 'f' });
    ok(read(p.dir, 'half.txt') === 'half\n' && folders().length === 0, 'F it can still be merged, and no folder is left');
  }
  if (only('I')) { // I
    const p = project(), before = p.user(), sid = await newSession(p.dir);
    scripts.JOB_I1 = [run({ log: p.log, name: 'i1', meet: 'i2', ms: 300, write: { 'line.txt': 'line of one\n' } }), 'ok'];
    scripts.JOB_I2 = [run({ log: p.log, name: 'i2', meet: 'i1', ms: 3500, write: { 'line.txt': 'line of two\n' } }), 'ok'];
    let runId = '', nodeId = '';
    const kept = text => { runId ||= /"runId":\s*"([^"]+)"/.exec(text)?.[1]; nodeId ||= /nodeId:'([ab])'/.exec(text)?.[1]; return { runId, nodeId }; };
    const [out, merge, drop] = await chat(sid, p.dir, [two('JOB_I1', 'JOB_I2'), ['orchestrate_agents', text => ({ action: 'merge', ...kept(text) })], ['orchestrate_agents', text => ({ action: 'discard', ...kept(text) })]]);
    debug([out, merge, drop]);
    ok(out?.nodes?.some(row => row.degraded && /NOT in the project yet.*line\.txt/.test(row.workspace || '')), 'I the main conversation is told what is not in the project, where it is and what it can do');
    ok(merge?.ok === false && merge.status === 'conflict' && /^line of (one|two)\n$/.test(read(p.dir, 'line.txt')), 'I merging again writes nothing while the conflict stands');
    ok(drop?.ok && drop.status === 'discarded' && folders().length === 0 && p.user() === before, 'I the main conversation can throw the changes away');
  }
  if (only('K')) { // K
    const p = project(), sid = await newSession(p.dir), undo = spec => run({ log: p.log, name: 'k1', git: ['checkout', '--', 'mine.txt'], ...spec });
    scripts.JOB_K1 = [undo({ write: { 'k.txt': 'k\n' } }), 'ok'];
    const [out] = await chat(sid, p.dir, [['orchestrate_agents', { nodes: [node('k', 'JOB_K1', { isolation: 'worktree' })] }]]);
    const act = more => post('/api/agent-runs/' + out.runId, { sessionId: sid, action: 'apply_isolation', nodeId: 'k', ...more }), iso = async () => (await getRun(sid, out.runId)).nodes[0].isolation;
    ok(JSON.stringify((await iso())?.withheld) === '[{"path":"mine.txt","reason":"user_work"}]' && /mine\.txt \(would undo/.test(out?.nodes?.[0]?.workspace || ''), 'K the card and the main conversation name the file whose uncommitted text would go');
    const first = await act();
    ok(first.ok && first.status === 'partial' && read(p.dir, 'mine.txt') === 'not committed\n' && read(p.dir, 'k.txt') === 'k\n', 'K merging takes the rest and leaves the work of the user: ' + JSON.stringify(first));
    await act({ include: ['something else'] }); const kept = read(p.dir, 'mine.txt'), second = await act({ include: ['mine.txt'] });
    ok(kept === 'not committed\n' && second.ok && second.status === 'merged' && read(p.dir, 'mine.txt') === 'committed\n' && folders().length === 0, 'K after a yes to that very file it is taken over: ' + JSON.stringify(second));
  }
  if (only('J')) { // J
    const p = project(), sid = await newSession(p.dir);
    const other = [run({ log: p.log, name: 'j2', meet: 'j1', ms: 300 }), 'ok'], first = run({ log: p.log, name: 'j1', meet: 'j2', ms: 300 });
    const edit = (oldText, newText) => ['file_edit', { path: path.join(p.dir, 'shared.txt'), oldText, newText }];
    scripts.JOB_J1 = [edit('topp', 'TOP'), first, edit('top\n1', 'TOP\none'), 'ok']; scripts.JOB_J2 = other;   // 第一次在项目里,第二次已经在自己那份里
    const [out] = await chat(sid, p.dir, [two('JOB_J1', 'JOB_J2')]);
    ok(out?.nodes?.every(row => row.status === 'succeeded') && read(p.dir, 'shared.txt').startsWith('TOP\none\n'), 'J an edit that missed and was then made differently does not leave the work outside: ' + JSON.stringify(out?.nodes?.map(row => [row.status, row.error])));
    scripts.JOB_J1 = [first, edit('nowhere', 'X'), 'ok']; fs.rmSync(p.log);
    const [bad] = await chat(sid, p.dir, [two('JOB_J1', 'JOB_J2')]);
    ok(bad?.nodes?.some(row => row.status === 'failed'), 'J an edit that was never made is still reported');
  }
  const queued = async (letter, p, label) => {
    const sid = await newSession(p.dir), [one, other] = [letter + '1', letter + '2'];
    scripts['JOB_' + one] = [run({ log: p.log, name: one, ms: 1200, write: { 'a.txt': 'a\n' } }), 'ok'];
    scripts['JOB_' + other] = [run({ log: p.log, name: other, ms: 1200, write: { 'b.txt': 'b\n' } }), 'ok'];
    const [out] = await chat(sid, p.dir, [two('JOB_' + one, 'JOB_' + other)]);
    ok(!overlap(span(p.log, one), span(p.log, other)) && rows(p.log).every(row => row.event !== 'start' || same(row.cwd, p.dir)), label + ' commands run one after the other in the project folder');
    ok(out?.nodes?.every(row => row.status === 'succeeded') && read(p.dir, 'a.txt') === 'a\n' && read(p.dir, 'b.txt') === 'b\n' && folders().length === 0, label + ' both finish');
    return (await getRun(sid, out.runId)).nodes;
  };
  if (only('G')) ok((await queued('G', project(false), 'G without Git')).some(row => row.sharedReason === 'no_repository'), 'G the reason is recorded');
  await post('/api/config', { agentSubWorkspacesV1: false });
  if (only('H')) ok((await queued('H', project(), 'H switched off')).every(row => !row.isolation && !row.sharedReason), 'H nothing is recorded');
}

main().catch(error => fail('unexpected: ' + (error && error.stack || error))).finally(async () => {
  try { if (proc) killOwnTree(proc); } catch { /* gone */ }
  await fake?.close();
  await wait(500);
  try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* left for the system */ }
  done();
});
