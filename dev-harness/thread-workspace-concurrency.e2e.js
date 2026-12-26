'use strict';
require('./lib/self-isolate-home.js'); // 直跑时家目录自隔离(见 lib 头注)
// E2E:管家同目录并行线程(f8ce8123 起服务商回合在同一工作区并行)经真实聊天入口的两条收口。
//   T1 跨线程的旧版整份覆盖:线程 C 读 plan.txt,线程 D 局部改了它,C 再用读到的旧内容 file_write 整份覆盖。
//      修前回 ok:true、D 的修改静默丢失;现在报 workspace_file_changed,文件保留 D 的修改,C 重读后再写才成功。
//   T2 主回合等工具租约不是「空闲」:线程 A 的 script_run 占着整个工作区,线程 B 只是 file_read,排在 A 后面。
//      修前等待期间没有心跳,回合看门狗(WCW_TURN_IDLE_MS 测试旗)把 B 以 idle_timeout 中止、工具回「resource wait aborted」;
//      现在等待期间有 tool_progress 心跳、界面有 agent_resource 等待行,A 放手后 B 照常读到文件。
// 模型回复全部来自进程内假 provider,不消耗外部额度。两段各起一次服务:T2 要缩短的空闲上限会误伤 T1 的会合等待。
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setTimeout: delay } = require('timers/promises');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { requestJson } = require('./lib/lifetime-loopback-json.cjs');
const { releaseEnvironment } = require('./lib/release-checks');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port');

const t = createRunner('THREAD WORKSPACE CONCURRENCY');
const { ok } = t;
const HOLD_MS = 10000;   // A's script keeps the workspace lease this long; B's idle limit is 3 s
const IDLE_MS = 3000;

async function until(label, read, timeout = 30000) {
  const end = Date.now() + timeout;
  do { const value = await read(); if (value) return value; await delay(50); } while (Date.now() < end);
  throw Error(label + ' timed out');
}
const userText = messages => (messages || []).filter(m => m.role === 'user')
  .map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
const toolResults = messages => (messages || []).filter(m => m.role === 'tool').map(m => { try { return JSON.parse(m.content); } catch { return { raw: m.content }; } });

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-thread-ws-concurrency-'));
  const data = path.join(dir, 'data'), project = path.join(dir, 'project');
  fs.mkdirSync(data); fs.mkdirSync(project);
  const plan = path.join(project, 'plan.txt'), marker = path.join(project, 'script-started.txt');
  fs.writeFileSync(plan, 'step one\nstep two\n');
  fs.writeFileSync(path.join(project, 'notes.txt'), 'hello from notes');
  const state = { cRead: false, dEdited: false, cResults: [] };
  const fake = await startFakeProvider({ async handler(r) {
    const text = userText(r.messages), results = toolResults(r.messages);
    if (text.includes('STALE-WRITER')) {
      if (!results.length) return toolCallFrames('file_read', { path: 'plan.txt' }, 'c_read');
      if (results.length === 1) {
        state.cRead = true;
        await until('peer edit', () => state.dEdited, 20000);
        return toolCallFrames('file_write', { path: 'plan.txt', content: 'step one (C)\nstep two\n' }, 'c_stale');
      }
      state.cResults = results;
      if (results.length === 2) return toolCallFrames('file_read', { path: 'plan.txt' }, 'c_reread');
      if (results.length === 3) return toolCallFrames('file_write', { path: 'plan.txt', content: 'step one (C)\n' + results[2].content.split('\n').slice(1).join('\n') }, 'c_fresh');
      return textFrames('writer done');
    }
    if (text.includes('PEER-EDITOR')) {
      if (!results.length) return toolCallFrames('file_edit', { path: 'plan.txt', oldText: 'step two', newText: 'step two (D)' }, 'd_edit');
      state.dEdited = results[0].ok === true;
      return textFrames('editor done');
    }
    if (text.includes('BUSY-HOLDER') && !results.length) {
      return toolCallFrames('script_run', { language:'node', timeoutMs:60000,
        code:"const fs=require('fs'); fs.writeFileSync('script-started.txt','1'); const timer=setInterval(()=>{if(fs.existsSync('reader-done.txt')) {clearInterval(timer);console.log('done');}},25);" }, 'busy_holder');
    }
    if (text.includes('HOLD-WORKSPACE') && !results.length) {
      return toolCallFrames('script_run', { language: 'node', timeoutMs: 60000,
        code: `require('fs').writeFileSync('script-started.txt', '1'); setTimeout(() => console.log('held'), ${HOLD_MS});` }, 'a_hold');
    }
    if (text.includes('BUSY-PROBE') && results.length) {
      state.busyResults = results;
      if (results.length === 2) return toolCallFrames('file_edit', { path: 'notes.txt', oldText: 'hello', newText: 'bye' }, 'busy_edit');
      if (results.length === 3) return toolCallFrames('scratchpad_write', { op:'list' }, 'busy_other');
    }
    // A command does not keep readers out, so the waiting call is a write.
    if (text.includes('EDIT-WHILE-HELD') && !results.length) return toolCallFrames([
      { name: 'tool_invoke_edit', args: { name: ' file_edit ', arguments: '{"path":"notes.txt","oldText":"hello","newText":"hello again"}' }, id: 'b_read' },
    ]);
    if (text.includes('BUSY-PROBE') && !results.length) return toolCallFrames([
      { name: 'file_read', args: { path: 'notes.txt' }, id: 'b_read' },
      { name: 'tool_invoke_read', args: { name: ' file_read ', arguments: '{"path":"plan.txt"}' }, id: 'b_proxy' },
    ]);
    return textFrames('ok');
  } });
  let child = null;
  const env = { ...releaseEnvironment(path.join(dir, 'user'), data), WCW_TEST_NO_NET_ANCHORS: '1', WCW_NO_BROWSER: '1' };
  // RUYI_TEST_SERVER_JS: point at a pre-fix app/server.js (with its app folder) to confirm both checks fail there.
  const serverJs = process.env.RUYI_TEST_SERVER_JS ? path.resolve(process.env.RUYI_TEST_SERVER_JS) : path.resolve(__dirname, '../ruyi-workbench/app/server.js');
  const pkg = path.dirname(path.dirname(serverJs));
  async function start(extraEnv) {
    const port = await getFreePort();
    child = cp.spawn(process.execPath, [serverJs, 'serve', '--port', String(port)],
      { cwd: pkg, env: { ...env, ...extraEnv }, stdio: 'ignore', windowsHide: true });
    const runtime = await until('service startup', () => {
      if (child.exitCode !== null) throw Error('test server exited');
      const file = path.join(data, 'runtime.json');
      const current = fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8'));
      return current && current.pid === child.pid && current;
    });
    const api = async (route, body) => (await requestJson('http://127.0.0.1:' + port, runtime.token, route, body)).value;
    async function turn(sessionId, message) {
      const response = await fetch('http://127.0.0.1:' + port + '/api/chat/stream', { method: 'POST',
        headers: { 'content-type': 'application/json', 'x-wcw-token': runtime.token },
        body: JSON.stringify({ sessionId, cwd: project, message }), signal: AbortSignal.timeout(60000) });
      const events = [];
      for (const line of (await response.text()).split('\n')) {
        const raw = line.replace(/^data: /, '').trim();
        if (raw) try { events.push(JSON.parse(raw)); } catch { /* keep-alive */ }
      }
      return { status: response.status, events };
    }
    const session = async title => (await api('/api/sessions', { title, cwd: project })).session.id;
    return { api, turn, session };
  }
  async function stop() {
    if (!child) return;
    const closed = new Promise(resolve => child.once('close', resolve));
    killOwnTree(child); await closed; child = null;
  }
  try {
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'bypass', toolLoadingMode: 'full', folderNewsV1: false,   // the results are read as JSON here; what threads hear of each other: folder-news.e2e.js
      defaultWorkspace: project, recentWorkspaces: [], semanticRetrievalV1: false, workDataEncryptionV1: false,
      stewardEnabledV1: true, stewardWorkspaceParallelV1: true, stewardMaxParallelThreads: 4, schedulerEnabledV1: false,
      autoImportClaudeCodeMcp: false, importAgentInstructions: false, includeWorkbenchMcp: false, externalMcpServers: [],
      desktopMcp: { enabled: false, autodetect: false }, activeProvider: 'fake', providers: [{ id: 'fake', label: 'Fixture',
        type: 'openai-compat', baseUrl: fake.url, apiKey: 'fixture-key', model: 'test-model', models: [{ id: 'test-model', label: 'test-model' }] }] }));

    /* ═════════ T1 跨线程旧版整份覆盖 ═════════ */
    {
      const wb = await start({});
      const [c, d] = [await wb.session('writer'), await wb.session('editor')];
      const writer = wb.turn(c, 'STALE-WRITER 更新 plan.txt 第一行');
      await until('writer read plan.txt', () => state.cRead);
      const editor = await wb.turn(d, 'PEER-EDITOR 更新 plan.txt 第二行');
      ok(editor.events.some(e => e.type === 'result' && e.ok) && state.dEdited, 'T1 the peer thread edits plan.txt while the writer is mid-turn');
      const done = await writer;
      const stale = state.cResults[1] || {};
      ok(stale.ok === false && stale.code === 'workspace_file_changed',
        'T1 a whole-file write prepared before another thread\'s edit is refused as workspace_file_changed (before: ok:true): ' + JSON.stringify(stale).slice(0, 200));
      const fresh = state.cResults[3] || {};
      ok(fresh.ok === true && fs.readFileSync(plan, 'utf8') === 'step one (C)\nstep two (D)\n',
        'T1 after a fresh read the writer keeps the peer edit: ' + JSON.stringify(fs.readFileSync(plan, 'utf8')));
      ok(done.events.some(e => e.type === 'result' && e.ok), 'T1 the writer turn completes');
      await stop();
    }

    /* ═════════ T2 等工具租约期间不被空闲看门狗中止 ═════════ */
    {
      // What is measured here is a long wait, so a command keeps the folder to its end (3.4: after five seconds others may store files).
      const wb = await start({ WCW_TURN_IDLE_MS: String(IDLE_MS), WCW_TOOL_RESOURCE_POLICY: 'wait', WCW_COMMAND_OPENS_MS: '0' });
      const [a, b] = [await wb.session('holder'), await wb.session('reader')];
      const holder = wb.turn(a, 'HOLD-WORKSPACE 运行脚本');
      await until('holder script started', () => fs.existsSync(marker));
      const started = Date.now();
      const reader = await wb.turn(b, 'EDIT-WHILE-HELD 改 notes.txt');
      const elapsed = Date.now() - started;
      const held = await holder;
      const waits = reader.events.filter(e => e.type === 'agent_resource');
      const beats = reader.events.filter(e => e.type === 'tool_progress' && e.resourceWait === true && e.id === 'b_read');
      const result = reader.events.find(e => e.type === 'result') || {};
      const read = reader.events.find(e => e.type === 'tool_result' && e.id === 'b_read') || {};
      ok(waits.some(e => e.state === 'waiting' && (e.blockers || []).some(x => String(x.group).startsWith('turn:' + a + ':'))),
        'T2 the reader shows a waiting row naming the holder thread');
      const named = waits.find(e => e.state === 'waiting')?.holder || {};
      ok(named.sessionId === a && named.title === 'holder' && named.does === 'command' && named.command === 'node', 'T2 the page gets the title of that thread and what it runs, in words: ' + JSON.stringify(named));
      ok(elapsed > IDLE_MS * 2 && beats.length >= 2 && beats.at(-1).elapsedMs > IDLE_MS,
        `T2 the wait outlasts the idle limit with heartbeats (${elapsed} ms, ${beats.length} beats)`);
      ok(!reader.events.some(e => e.type === 'stderr' && /watchdog/.test(e.text || '')) && result.ok === true && result.errorClass !== 'idle_timeout',
        'T2 the waiting reader is not aborted as idle (before: idle_timeout, "resource wait aborted"): ' + JSON.stringify({ ok: result.ok, errorClass: result.errorClass }));
      const notes = path.join(project, 'notes.txt');
      ok(waits.some(e => e.state === 'acquired') && read.isError !== true && fs.readFileSync(notes, 'utf8') === 'hello again from notes', 'T2 the edit runs once the script releases the workspace');
      const proxyWait = waits.find(e => e.state === 'waiting' && e.resources?.includes('file:' + notes));
      ok(proxyWait && waits.some(e => e.state === 'acquired' && e.waitId === proxyWait.waitId), 'T2 the proxy call takes the file lease for its normalized arguments');
      ok(held.events.some(e => e.type === 'result' && e.ok), 'T2 the holder turn completes');
      await stop();
    }
    // With default model admission a busy file never adds a waiter. Prove ordering
    // against the still-running holder, without asserting a wall clock bound.
    {
      fs.rmSync(marker, { force:true });
      const wb=await start({ WCW_TOOL_RESOURCE_POLICY:'', WCW_BRIEF_LEASE_WAIT_MS:'1500' });
      const [a,b]=[await wb.session('active writer'),await wb.session('independent reader')];
      let finished=false;
      const holder=wb.turn(a,'BUSY-HOLDER 运行脚本').finally(()=>{finished=true;});
      await until('holder started before busy probe',()=>fs.existsSync(marker));
      const reader=await wb.turn(b,'BUSY-PROBE 读两个文件并处理其他任务');
      const results=state.busyResults || [];
      ok(results.length===4 && results.slice(0,2).every(r=>r.ok===true && r.content),
        'T3 both reads are answered while the other conversation runs its script');
      const refused=results[2] || {};
      ok(refused.code==='resource_busy' && refused.executed===false && refused.waitedMs>=1500 &&
        refused.retryable && refused.holder?.who==='another conversation or agent' && !JSON.stringify(refused).includes(project) && !JSON.stringify(refused).includes(a),
        'T3 the edit waits, then sees a scoped busy result that says in words who holds the folder');
      ok(!finished && results[3]?.ok && reader.events.some(e=>e.type==='result' && e.ok),
        'T3 independent work completes while the script still runs');
      fs.writeFileSync(path.join(project,'reader-done.txt'),'done');
      await holder;
      await stop();
    }
    ok(fake.errors.length === 0, 'fake provider saw no handler errors: ' + fake.errors.map(e => e.message).join('; '));
  } finally {
    await stop().catch(() => {});
    await fake.close();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort; a just-closed server may still hold a handle */ }
  }
}

main().catch(error => t.fail('fatal: ' + (error && error.stack || error))).finally(() => t.done({ exit: true }));
