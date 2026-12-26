'use strict';
// 3.1 正式版前的并发收口(f8ce8123「同目录服务商回合并行」与 75d47dd2「等资源时让出运行名额」带出的四处缺陷 + 一处丢唤醒)。
// 真源码、临时 HOME,原语直调(不起服务、不要 provider)。每条都先在修前产物上红过(RUYI_TEST_SERVER_JS 指到修前 server.js 可复验)。
//
//   [X1] 跨会话的旧版整份覆盖被静默接受:回执只在同一会话(主回合 + 它的节点)或显式 ThreadWorkspace 组内互通。
//        线程 A 读 x、线程 B 改 x、A 拿读到的旧内容 file_write x → 修前 ok:true、B 的修改丢了。现在每个原生工具参与者
//        同时记进一份进程级回执(按物理路径:realpath 认目录联接,Windows 不分大小写),A 的整份覆盖被拒为
//        workspace_file_changed;跨会话仍不互发变更通知(只做冲突判定,不披露路径)。
//        复核补漏:A 先用 file_edit 在 B 的改动上合并一处、再拿最初读到的内容整份覆盖,修前 A 自己的回执盖掉了 B 的,
//        覆盖照样 ok:true(同一班组两个节点之间也一样,早于 f8ce8123)。现在合并不算读过 B 的改动,要完整重读才放行。
//        回执按回合/运行计:上一回合读的内容不受保护,跨回合要靠工作区协作组(成员资格跨回合保留),这里钉住协作组确实兜得住。
//   [X2] 主回合等工具租约期间没有心跳、被空闲看门狗中止:经真实聊天入口的验收在 thread-workspace-concurrency.e2e.js。
//   [X3] 无路径兜底锁过宽:没有路径参数的 edit/exec 原生工具一律拿 workspace:<cwd> 写锁,管家的 steward_thread_stop
//        会排在它要停的那个脚本后面。现在只有未分类的原生工具、代理与桥接工具兜底;操作工作台自身状态的工具不占工作区。
//   [X4] 只差运行名额的等待成员挡住空闲资源:它的资源已空、只是班组没有空位,却仍排在队里挡住别的会话的工具调用。
//        现在它不再挡短暂的工具调用;被越过之后改为占下一个空位守住队位(不被饿死),整段节点租约仍按先来后到。
//        排在它后面、没人持有资源的整段租约请求(如 CLI 成员的整目录锁)同样不挡短暂调用,免得一个班组的名额短缺传给所有线程。
//        复核补漏:不带运行名额的整段租约请求(重规划审查、claude 引擎的委派代理声明整个目录)入队时没人替它算这个标记,
//        要等某次无关的释放触发排队重算;现在入队即算。
//   [X5] 调度环 race(next(), sleep) 里 sleep 先到时 next() 的监听被丢下,之后的 wake() 只唤醒那个孤儿、不记 changed,
//        保存期间发生的 park 就丢了。现在 wake() 一律记下变化。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-lease-concurrency-'));
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = path.join(root, 'data');
process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
process.env.APPDATA = path.join(root, 'appdata');
process.env.LOCALAPPDATA = path.join(root, 'localappdata');
process.env.WCW_BRIEF_LEASE_WAIT_MS = '2500';
for (const dir of ['data', 'home', 'appdata', 'localappdata', 'proj/sub']) fs.mkdirSync(path.join(root, dir), { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* a file still open on Windows; tmp cleanup is best effort */ } });

const I = require('../lib/server-internals').loadServerInternals(['workflowNodeResourceSpecs',
  'toolCall', 'readConfig', 'realpathForContainment', 'joinAgentWorkspace', 'parentWorkspaceReceipts',
  'inferToolResources', 'nativeToolTier', 'MCP_TOOLS',
  'acquireResourceLease', 'acquireToolResourceLease', 'releaseResourceLease', 'normalizeAgentResources',
  'createWorkflowResourcePool', 'resourceWaiters', 'resourceLeases', 'ThreadWorkspace',
], { withEval: true });
// Introduced by the fix. Read through the same module instance so the file also runs (and fails) against a
// pre-fix server.js named by RUYI_TEST_SERVER_JS.
const sharedWrites = () => I.__eval('typeof sharedWorkspaceWrites === "undefined" ? undefined : sharedWorkspaceWrites');
const WORKSPACE_FREE = I.__eval('typeof WORKSPACE_FREE_NATIVE_TOOLS === "undefined" ? new Set() : WORKSPACE_FREE_NATIVE_TOOLS');

const proj = path.join(root, 'proj');
const res = (...raw) => I.normalizeAgentResources(raw, proj);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function track(promise) {
  const state = { settled: false, token: '', error: null };
  state.done = promise.then(token => { state.settled = true; state.token = token; return token; }, error => { state.settled = true; state.error = error; return ''; });
  return state;
}

// One main turn of one session, wired the way 09 runOpenAiTurn wires it: its own session group plus the
// session's ThreadWorkspace grant (none unless it joined a group), every call under the turn's tool lease.
async function startTurn(id, cwd, createdAt = '2026-12-15T00:00:00.000Z') {
  const config = await I.readConfig();
  const workspace = I.joinAgentWorkspace({ id, createdAt }, await I.realpathForContainment(cwd));
  const member = await I.ThreadWorkspace.membership({ id, createdAt, cwd }, cwd);
  const files = I.parentWorkspaceReceipts(workspace.files('parent'), I.ThreadWorkspace.fileReceipts(member), id);
  const call = async (name, args, modelCall = false) => {
    const resources = I.inferToolResources(name, args, null, cwd, I.nativeToolTier(name));
    const lease = await I.acquireToolResourceLease('turn:' + id + ':1', resources, null, null, {}, undefined, modelCall);
    try { return await I.toolCall(name, args, { sessionId: id, turnSeq: 1, session: { id, cwd }, config, workingDir: cwd, workspaceFiles: files, mainTurn: true, resourceLease: lease }); }
    finally { I.releaseResourceLease(lease); }
  };
  return { call, workspace, release: () => workspace.release() };
}

test('[X1] another thread\'s edit is not overwritten by a whole-file write prepared from an earlier read', async () => {
  const file = path.join(proj, 'shared.txt');
  fs.writeFileSync(file, 'alpha\nbeta\n');
  const a = await startTurn('sess_x1_a', proj), b = await startTurn('sess_x1_b', proj);
  try {
    assert.equal((await a.call('file_read', { path: 'shared.txt' })).ok, true);
    assert.equal((await b.call('file_edit', { path: 'shared.txt', oldText: 'beta', newText: 'BETA-by-B' })).ok, true);
    const stale = await a.call('file_write', { path: 'shared.txt', content: 'alpha-by-A\nbeta\n' });
    assert.equal(stale.ok, false, 'stale overwrite must not report success (before: ok:true)');
    assert.equal(stale.code, 'workspace_file_changed');
    assert.equal(fs.readFileSync(file, 'utf8'), 'alpha\nBETA-by-B\n', 'B\'s edit survives');
    // Partial edits still merge, and a complete fresh read lets A replace the current version.
    assert.equal((await a.call('file_edit', { path: 'shared.txt', oldText: 'alpha', newText: 'alpha-by-A' })).ok, true);
    assert.equal((await b.call('file_read', { path: 'shared.txt' })).ok, true);
    assert.equal((await b.call('file_write', { path: 'shared.txt', content: 'merged\n' })).ok, true);
    // Delete and move of a file another thread changed also require a fresh read.
    assert.equal((await a.call('file_delete', { path: 'shared.txt' })).code, 'workspace_file_changed');
    assert.equal(fs.readFileSync(file, 'utf8'), 'merged\n');
  } finally { a.release(); b.release(); }
});

test('[X1] nested folders, path aliases and crew members of other sessions observe each other', async () => {
  const sub = path.join(proj, 'sub');
  fs.writeFileSync(path.join(sub, 'nested.txt'), 'v0');
  // A thread rooted in proj/sub and one rooted in proj share the tree without sharing a cwd.
  const outer = await startTurn('sess_x1_outer', proj), inner = await startTurn('sess_x1_inner', sub);
  // A crew member of a third session, in an alias of proj (upper case on Windows, where paths are case-insensitive).
  const alias = process.platform === 'win32' ? proj.toUpperCase() : proj;
  const crewRun = I.joinAgentWorkspace({ id: 'sess_x1_crew', createdAt: 't' }, await I.realpathForContainment(alias), 'run_x1');
  const config = await I.readConfig();
  const crewCall = (name, args) => I.toolCall(name, args, { sessionId: 'sess_x1_crew', session: { id: 'sess_x1_crew', cwd: alias }, config, workingDir: alias, workspaceFiles: crewRun.files('writer') });
  try {
    assert.equal((await outer.call('file_read', { path: 'sub/nested.txt' })).ok, true);
    assert.equal((await inner.call('file_write', { path: 'nested.txt', content: 'v1-inner' })).ok, true, 'inner never read it but joined before any peer write');
    assert.equal((await outer.call('file_write', { path: 'sub/nested.txt', content: 'v1-outer' })).code, 'workspace_file_changed');
    assert.equal((await crewCall('file_write', { path: 'sub/nested.txt', content: 'v1-crew' })).code, 'workspace_file_changed', 'a crew member of another session is covered too');
    assert.equal(fs.readFileSync(path.join(sub, 'nested.txt'), 'utf8'), 'v1-inner');
    // Change notices stay inside a session: the crew member is not told what another session wrote.
    assert.equal(crewRun.files('reader').pending(), false);
  } finally { outer.release(); inner.release(); crewRun.release(); }
});

test('[X1] a thread working through a directory junction shares receipts with one using the real path', async () => {
  const link = path.join(root, 'proj-link');
  fs.symlinkSync(proj, link, process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(path.join(proj, 'linked.txt'), 'v0');
  const direct = await startTurn('sess_x1_direct', proj), viaLink = await startTurn('sess_x1_link', link);
  try {
    assert.equal((await direct.call('file_read', { path: 'linked.txt' })).ok, true);
    assert.equal((await viaLink.call('file_edit', { path: 'linked.txt', oldText: 'v0', newText: 'v1-link' })).ok, true);
    assert.equal((await direct.call('file_write', { path: 'linked.txt', content: 'v1-direct' })).code, 'workspace_file_changed');
    assert.equal(fs.readFileSync(path.join(proj, 'linked.txt'), 'utf8'), 'v1-link');
  } finally {
    direct.release(); viaLink.release();
    try { fs.unlinkSync(link); } catch { /* removed with the temp root in after() */ }
  }
});

test('[X1] writes made before a turn began are not conflicts, and receipts are pruned when turns end', async () => {
  fs.writeFileSync(path.join(proj, 'before.txt'), 'v0');
  const early = await startTurn('sess_x1_early', proj);
  assert.equal((await early.call('file_write', { path: 'before.txt', content: 'v1' })).ok, true);
  const late = await startTurn('sess_x1_late', proj);
  try {
    assert.equal((await late.call('file_write', { path: 'before.txt', content: 'v2' })).ok, true, 'a write older than this turn is not a concurrent change');
    early.release();
    assert.ok(sharedWrites()?.forNode, 'receipts stay while a turn is alive');
  } finally { early.release(); late.release(); }
  assert.equal(sharedWrites()?.forNode, null, 'no receipts are retained once every turn has ended');
  assert.equal(sharedWrites().joined.size, 0);
});

test('[X1] merging an edit over another thread\'s change does not license a whole-file write from the earlier read', async () => {
  const file = path.join(proj, 'merge.txt');
  fs.writeFileSync(file, 'one\ntwo\nthree\n');
  const c = await startTurn('sess_x1_merge_c', proj), d = await startTurn('sess_x1_merge_d', proj);
  try {
    assert.equal((await c.call('file_read', { path: 'merge.txt' })).ok, true);
    assert.equal((await d.call('file_edit', { path: 'merge.txt', oldText: 'three', newText: 'THREE-by-D' })).ok, true);
    assert.equal((await c.call('file_edit', { path: 'merge.txt', oldText: 'one', newText: 'ONE-by-C' })).ok, true, 'the patch still merges');
    const stale = await c.call('file_write', { path: 'merge.txt', content: 'ONE-by-C\ntwo-by-C\nthree\n' });
    assert.equal(stale.ok, false, 'its own merge did not show it D\'s change (before: ok:true, D\'s edit lost)');
    assert.equal(stale.code, 'workspace_file_changed');
    assert.equal(fs.readFileSync(file, 'utf8'), 'ONE-by-C\ntwo\nTHREE-by-D\n');
    // A second merge keeps the mark; a complete read clears it.
    assert.equal((await c.call('file_edit', { path: 'merge.txt', oldText: 'two', newText: 'two-by-C' })).ok, true);
    assert.equal((await c.call('file_write', { path: 'merge.txt', content: 'stale\n' })).code, 'workspace_file_changed');
    assert.equal((await c.call('file_read', { path: 'merge.txt' })).ok, true);
    assert.equal((await c.call('file_write', { path: 'merge.txt', content: 'ONE-by-C\ntwo-by-C\nTHREE-by-D\nfour\n' })).ok, true);
    // D never read C's version, so it still has to read before replacing it.
    assert.equal((await d.call('file_write', { path: 'merge.txt', content: 'stale-by-D\n' })).code, 'workspace_file_changed');
    assert.equal(fs.readFileSync(file, 'utf8'), 'ONE-by-C\ntwo-by-C\nTHREE-by-D\nfour\n');
  } finally { c.release(); d.release(); }
});

test('[X1] the same holds between two members of one crew', async () => {
  // Within one session this predates the parallel-turn change; the session group and the process-wide
  // receipts share one tracker implementation, so both now keep the mark.
  const file = path.join(proj, 'crew-merge.txt');
  fs.writeFileSync(file, 'one\ntwo\nthree\n');
  const config = await I.readConfig();
  const run = I.joinAgentWorkspace({ id: 'sess_x1_crew_merge', createdAt: 't' }, await I.realpathForContainment(proj), 'run_merge');
  const n1 = run.files('n1'), n2 = run.files('n2');
  const call = (files, name, args) => I.toolCall(name, args, { sessionId: 'sess_x1_crew_merge', session: { id: 'sess_x1_crew_merge', cwd: proj }, config, workingDir: proj, workspaceFiles: files });
  try {
    assert.equal((await call(n1, 'file_read', { path: 'crew-merge.txt' })).ok, true);
    assert.equal((await call(n2, 'file_edit', { path: 'crew-merge.txt', oldText: 'three', newText: 'THREE-by-n2' })).ok, true);
    assert.equal((await call(n1, 'file_edit', { path: 'crew-merge.txt', oldText: 'one', newText: 'ONE-by-n1' })).ok, true);
    assert.equal((await call(n1, 'file_write', { path: 'crew-merge.txt', content: 'ONE-by-n1\ntwo-by-n1\nthree\n' })).code, 'workspace_file_changed');
    assert.equal(fs.readFileSync(file, 'utf8'), 'ONE-by-n1\ntwo\nTHREE-by-n2\n');
  } finally { run.release(); }
});

test('[X1] a read from an earlier turn is covered once both threads share a workspace collaboration group', async () => {
  // Process-wide receipts answer for writes made since the current turn or run began, so a read from an
  // earlier turn is not protected by them (docs/AGENT-CREW-PARALLEL.md). Group membership outlives the turn.
  const file = path.join(proj, 'turns.txt');
  fs.writeFileSync(file, 'one\ntwo\n');
  const createdAt = '2026-12-15T00:00:00.000Z';
  const heads = ['sess_x1_turn_a', 'sess_x1_turn_b'].map(id => ({ id, createdAt, cwd: proj }));
  for (const head of heads) assert.equal(I.ThreadWorkspace.join(head, 'turns'), true);
  try {
    let a = await startTurn('sess_x1_turn_a', proj, createdAt);
    const b = await startTurn('sess_x1_turn_b', proj, createdAt);
    try {
      assert.equal((await a.call('file_read', { path: 'turns.txt' })).ok, true);
      a.release();                                // thread A's turn ends with a question to the user
      assert.equal((await b.call('file_edit', { path: 'turns.txt', oldText: 'two', newText: 'TWO-by-B' })).ok, true);
      a = await startTurn('sess_x1_turn_a', proj, createdAt);   // the user answers; A's next turn
      assert.equal((await a.call('file_write', { path: 'turns.txt', content: 'ONE-by-A\ntwo\n' })).code, 'workspace_file_changed');
      assert.equal(fs.readFileSync(file, 'utf8'), 'one\nTWO-by-B\n');
    } finally { a.release(); b.release(); }
  } finally { for (const head of heads) I.ThreadWorkspace.leave(head.id); }
});

// Every native tool that can change something. A tool missing here is a new tool: give it a precise lease
// rule in 06g inferToolResources or, if it only touches the workbench's own state, add it to
// WORKSPACE_FREE_NATIVE_TOOLS — do not let it fall into the whole-workspace fallback by accident.
const SCRIPT_TOOLS = ['powershell_run', 'script_run', 'shell_start', 'shell_send', 'git_commit'];
const PATH_ARGS = {
  file_write: { path: 'a.txt' }, file_edit: { path: 'a.txt' }, file_delete: { path: 'a.txt' },
  file_move: { from: 'a.txt', to: 'b.txt' }, file_copy: { from: 'a.txt', to: 'b.txt' },
  archive_zip: { paths: ['src'], dest: 'out.zip' }, archive_unzip: { src: 'in.zip', destDir: 'out' },
  http_download: { url: 'https://example.invalid/x', dest: 'x.bin' }, media_generate: { kind: 'image', dest: 'x.png' },
  acceptance_report: { path: 'report.json', title: 't', checks: [] }, motion_build: { path: 'clip.mp4', dest: 'motions' },
  office_open: { path: 'a.xlsx' },
};
const DEVICE_TOOLS = { browser_open: 'browser', keyboard_send_keys: 'desktop', desktop_screenshot: 'desktop' };
const PROXIES = ['tool_invoke_edit', 'tool_invoke_exec'];

test('[X3] every native edit/exec tool is classified; workbench-state tools take no workspace lease', () => {
  const cwd = path.join(root, 'home');
  const wholeWrite = specs => specs.some(s => s.type === 'workspace' && s.mode === 'write' && s.target === cwd);
  const unclassified = [];
  for (const tool of I.MCP_TOOLS) {
    const name = tool.name, tier = I.nativeToolTier(name);
    if (tier === 'read') continue;
    if (WORKSPACE_FREE.has(name)) {
      // HyperLink: audio_transcribe takes a shared READ lease on just the source file it decodes.
      const got = I.inferToolResources(name, { sessionId: 'sess_any', path: 'a.txt' }, null, cwd, tier);
      const allowed = name === 'audio_transcribe' ? got.filter(s => !(s.type === 'file' && s.mode === 'read')) : got;
      assert.deepEqual(allowed, [], name + ' must not lock the workspace');
    } else if (SCRIPT_TOOLS.includes(name)) {
      assert.ok(wholeWrite(I.inferToolResources(name, {}, null, cwd, tier)), name + ' reserves the workspace it runs in');
    } else if (Object.hasOwn(PATH_ARGS, name)) {
      const specs = I.inferToolResources(name, PATH_ARGS[name], null, cwd, tier);
      assert.ok(specs.length && !wholeWrite(specs), name + ' locks only the paths it names: ' + JSON.stringify(specs.map(s => s.label)));
    } else if (Object.hasOwn(DEVICE_TOOLS, name)) {
      assert.deepEqual(I.inferToolResources(name, { url: 'https://example.invalid', keys: 'a' }, null, cwd, tier).map(s => s.type), [DEVICE_TOOLS[name]]);
    } else if (PROXIES.includes(name)) {
      assert.ok(wholeWrite(I.inferToolResources(name, { name: 'unknown_target', arguments: {} }, null, cwd, tier)), name + ' with an unknown target fails closed');
    } else unclassified.push(name + '(' + tier + ')');
  }
  assert.deepEqual(unclassified, [], 'classify new native edit/exec tools');
  for (const name of ['steward_thread_stop', 'steward_run_action', 'steward_decide', 'steward_thread_continue', 'steward_quick_ask', 'steward_memory_write', 'steward_memory_search', 'mcp_configure']) {
    assert.ok(WORKSPACE_FREE.has(name), name);
  }
  // Proxies take their target's lease; unknown native targets and bridged tools still fail closed.
  assert.deepEqual(I.inferToolResources('tool_invoke_exec', { name: 'steward_thread_stop', arguments: { sessionId: 's' } }, null, cwd, 'exec'), []);
  const proxiedScript = I.inferToolResources('tool_invoke_exec', { name: 'powershell_run', arguments: { cwd: path.join(root, 'proj') } }, null, cwd, 'exec');
  assert.ok(wholeWrite(proxiedScript) && proxiedScript.some(s => s.type === 'workspace' && s.target === path.join(root, 'proj')));
  assert.ok(wholeWrite(I.inferToolResources('mcp__ext__mutate', {}, { serverId: 'ext', toolName: 'mutate' }, cwd, 'exec')), 'bridged tools without a path fail closed');
  assert.ok(wholeWrite(I.inferToolResources('not_a_registered_tool', {}, null, cwd, 'exec')), 'unregistered native names fail closed');
});

test('[X3] main and delegated calls lease the normalized proxy target, including optional and string arguments', () => {
  const providerLease = I.__eval('providerToolLease');
  const config = { asrProviderId: 'toolbox-asr-shim' };
  const route = {
    acc__mouse_click: { serverId: 'acc', toolName: 'mouse_click' },
    acc__browser_get_text: { serverId: 'acc', toolName: 'browser_get_text' },
    toolbox_kimodo__motion_compose: { serverId: 'toolbox-kimodo', toolName: 'motion_compose' },
  };
  const lease = args => providerLease('tool_invoke_exec', args, route, proj, 'exec', config);
  const desktop = lease({ name: ' acc__mouse_click ', arguments: '{"x":1,"y":2}' });
  assert.deepEqual(desktop.resources, res('desktop'));
  assert.equal(desktop.bridge, route.acc__mouse_click);
  assert.deepEqual(lease({ name: 'acc__browser_get_text', arguments: '{"profile":"other"}' }).resources, res('browser:other'));
  const motion = lease({ arguments: { name: ' toolbox_kimodo__motion_compose ', arguments: '{}' } });
  assert.equal(motion.bridge, route.toolbox_kimodo__motion_compose);
  assert.deepEqual(motion.resources, I.inferToolResources(motion.name, {}, motion.bridge, proj, 'exec', config));
  assert.equal(lease({ name: ' script_run ', arguments: '{}' }).name, 'script_run');
  assert.deepEqual(lease({ name: 'desktop_screenshot' }).resources, res('read:desktop'));
  const asr = { name: ' audio_transcribe ', arguments: '{"path":"source.wav"}' };
  const direct = I.inferToolResources('audio_transcribe', { path: 'source.wav' }, null, proj, 'exec', config);
  assert.deepEqual(lease(asr).resources, direct);
  assert.deepEqual(I.inferToolResources('tool_invoke_exec', asr, null, proj, 'exec', config), direct);
  assert.deepEqual(lease({ name: 'tool_invoke_exec', arguments: {} }).resources, wholeFolder);
});

test('[X3] the parallel read pool admits proxied file reads but leaves bridged reads to serial dispatch', () => {
  const safe = I.__eval('isParallelNativeRead');
  const route = {
    acc__screenshot: { serverId: 'acc', toolName: 'screenshot' },
    acc__browser_get_text: { serverId: 'acc', toolName: 'browser_get_text' },
  };
  const canRun = args => safe({ name: 'tool_invoke_read', rawArgs: JSON.stringify(args) }, route);
  assert.equal(canRun({ name: 'acc__screenshot', arguments: {} }), false);
  assert.equal(canRun({ name: ' acc__browser_get_text ', arguments: '{}' }), false);
  assert.equal(canRun({ name: 'tool_invoke_read', arguments: { name: 'acc__screenshot' } }), false);
  assert.equal(canRun({ name: 'file_write', arguments: {} }), false);
  const read = { name: ' file_read ', arguments: '{"path":"plan.md"}' };
  assert.equal(canRun(read), true);
  assert.deepEqual(I.inferToolResources('tool_invoke_read', read, null, proj, 'read'), res('read:file:plan.md'));
});

test('[X3] steward_thread_stop is not queued behind a script in a home-directory thread', async () => {
  const home = path.join(root, 'home'), dataRoot = path.join(home, '.ruyi-workbench');
  const script = await I.acquireResourceLease('turn:homeThread:3', I.inferToolResources('powershell_run', { script: 'Start-Sleep 600' }, null, home, 'exec'));
  try {
    for (const name of ['steward_thread_stop', 'steward_run_action', 'steward_thread_continue']) {
      const stop = track(I.acquireToolResourceLease('turn:steward:9', I.inferToolResources(name, { sessionId: 'homeThread' }, null, dataRoot, I.nativeToolTier(name)), null, null));
      await sleep(20);
      assert.equal(stop.settled, true, name + ' waited behind the thread script (before: blocked until the script ended)');
      I.releaseResourceLease(stop.token);
    }
  } finally { I.releaseResourceLease(script); }
});

test('[X4] a crew member that only lacks a slot does not hold an idle file against other threads', async () => {
  const pool = I.createWorkflowResourcePool(1);
  const holder = await I.acquireResourceLease('turn:other:1', res('file:shared.json'));
  const a = pool.admit();
  const crew = track(I.acquireResourceLease('crew:a', res('file:shared.json'), null, null, undefined, a));
  await sleep(5);
  const b = pool.admit();                     // the freed slot goes to another member of the crew
  assert.ok(b);
  I.releaseResourceLease(holder);             // shared.json is now idle; crew:a still has no slot
  await sleep(5);
  assert.equal(crew.settled, false);
  const user = track(I.acquireToolResourceLease('turn:user:7', res('file:shared.json'), null, null));
  await sleep(20);
  assert.equal(user.settled, true, 'a tool call on an idle file does not wait for an unrelated crew member (before: until b finished)');
  // No starvation: once a slot frees while the passer holds the file, the crew member takes it and keeps its place.
  b.finish();
  await sleep(5);
  assert.equal(pool.available(), 0, 'the passed-over member holds the next free slot');
  assert.equal(pool.admit(), null, 'no new member is dispatched past it');
  const later = track(I.acquireToolResourceLease('turn:user:8', res('file:shared.json'), null, null));
  I.releaseResourceLease(user.token);
  await crew.done;
  assert.ok(crew.token, 'granted as soon as the brief call released');
  await sleep(5);
  assert.equal(later.settled, false, 'requests that arrived after it was back in line wait behind it');
  I.releaseResourceLease(crew.token);
  await later.done;
  I.releaseResourceLease(later.token);
  a.finish();
  assert.equal(pool.available(), 1);
  assert.equal(I.resourceWaiters.length, 0);
  assert.equal(I.resourceLeases.size, 0);
});

test('[X4] lifetime leases keep strict order behind a member that only lacks a slot', async () => {
  const pool = I.createWorkflowResourcePool(1);
  const holder = await I.acquireResourceLease('turn:other:2', res('file:plan.md'));
  const a = pool.admit();
  const crew = track(I.acquireResourceLease('crew:lifetime-a', res('file:plan.md'), null, null, 0, a));
  await sleep(5);
  const b = pool.admit();
  I.releaseResourceLease(holder);
  // Another crew's node-level declaration is held for that node's whole run: it must not slip in front.
  const node = track(I.acquireResourceLease('crew2:node', res('file:plan.md'), null, null, 0, undefined, { lifetime: true }));
  await sleep(20);
  assert.equal(node.settled, false, 'a lifetime lease does not pass the waiting member');
  b.finish();
  await crew.done;
  assert.ok(crew.token);
  I.releaseResourceLease(crew.token);
  await node.done;
  assert.ok(node.token);
  I.releaseResourceLease(node.token);
  a.finish();
  assert.equal(I.resourceWaiters.length, 0);
});

test('[X4] a lifetime request queued only behind a slot-only member does not hold an idle file against other threads', async () => {
  // Crew 1 is full; its member waits for a brief hold on report.md. Crew 2's CLI member then asks for the
  // file for its whole run and queues behind it. Once the brief hold ends nobody holds report.md, yet
  // before this fix a thread's file_read waited behind crew 2's request until crew 1 freed a slot.
  const crew1 = I.createWorkflowResourcePool(1), crew2 = I.createWorkflowResourcePool(1);
  const holder = await I.acquireResourceLease('turn:other:4', res('file:report.md'));
  const a1 = crew1.admit();
  const member = track(I.acquireResourceLease('crew1:member', res('file:report.md'), null, null, 0, a1));
  await sleep(5);
  const b1 = crew1.admit();
  const w = crew2.admit();
  const cli = track(I.acquireResourceLease('crew2:cli', res('file:report.md'), null, null, 0, w, { lifetime: true }));
  await sleep(5);
  I.releaseResourceLease(holder);
  await sleep(5);
  assert.equal(member.settled || cli.settled, false);
  const user = track(I.acquireToolResourceLease('turn:user:9', res('read:file:report.md'), null, null));
  await sleep(20);
  assert.equal(user.settled, true, 'a read of an idle file does not wait for crew 1\'s slot (before: until b1 finished)');
  // Lifetime requests still keep their order behind both.
  const later = track(I.acquireResourceLease('crew3:node', res('file:report.md'), null, null, 0, undefined, { lifetime: true }));
  await sleep(5);
  b1.finish();                               // crew 1's member takes the slot while the read holds the file
  await sleep(5);
  assert.equal(crew1.available(), 0);
  I.releaseResourceLease(user.token);
  await member.done;
  assert.ok(member.token);
  await sleep(5);
  assert.equal(cli.settled || later.settled, false, 'crew 2 and crew 3 wait for the member ahead of them');
  I.releaseResourceLease(member.token);
  a1.finish();
  await cli.done;
  assert.ok(cli.token);
  await sleep(5);
  assert.equal(later.settled, false);
  I.releaseResourceLease(cli.token);
  w.finish();
  await later.done;
  I.releaseResourceLease(later.token);
  assert.equal(I.resourceWaiters.length, 0);
  assert.equal(I.resourceLeases.size, 0);
});

test('[X4] a lifetime request without a slot that queues only behind a slot-only member is marked at once', async () => {
  // A replan review or a delegated agent with the claude engine declares its whole directory for its whole
  // run and has no workflow slot. Nothing drained the queue when it arrived, so before this fix a thread's
  // read of an idle file under that directory waited until some unrelated release happened to re-run it.
  const pool = I.createWorkflowResourcePool(1);
  const ctrl = new AbortController(), userCtrl = new AbortController();
  const holder = await I.acquireResourceLease('turn:other:5', res('file:queued.txt'));
  const a = pool.admit();
  const member = track(I.acquireResourceLease('crew:noslot-a', res('file:queued.txt'), ctrl.signal, null, 0, a));
  await sleep(5);
  const b = pool.admit();
  I.releaseResourceLease(holder);             // queued.txt is idle; crew:noslot-a only lacks a slot
  await sleep(5);
  const review = track(I.acquireResourceLease('review:noslot', res('workspace:' + proj), ctrl.signal, null, 0, undefined, { lifetime: true }));
  await sleep(5);
  const user = track(I.acquireToolResourceLease('turn:user:10', res('read:file:idle.txt'), userCtrl.signal, null));
  try {
    await sleep(20);
    assert.equal(user.settled, true, 'a read of an idle file does not wait for an unrelated release (before: it did)');
    assert.equal(review.settled, false, 'the review keeps its place behind the member');
    I.releaseResourceLease(user.token);
    b.finish();
    await member.done;
    assert.ok(member.token);
    await sleep(5);
    assert.equal(review.settled, false);
    I.releaseResourceLease(member.token);
    a.finish();
    await review.done;
    assert.ok(review.token);
    I.releaseResourceLease(review.token);
    assert.equal(I.resourceWaiters.length, 0);
    assert.equal(I.resourceLeases.size, 0);
  } finally {
    // On failure, leave nothing queued over the project for the tests that follow.
    userCtrl.abort(); ctrl.abort();
    await Promise.all([user.done, member.done, review.done]);
    for (const state of [user, member, review]) I.releaseResourceLease(state.token);
    b.finish(); a.finish();
  }
});

test('[X4] a passed-over member blocked by a lifetime holder stays parked (no slot held while it waits)', async () => {
  const pool = I.createWorkflowResourcePool(1);
  const other = await I.acquireResourceLease('crew3:node', res('file:anchor.txt'), null, null, 0, undefined, { lifetime: true });
  const holder = await I.acquireResourceLease('turn:other:3', res('file:lock.txt'));
  const a = pool.admit();
  const crew = track(I.acquireResourceLease('crew:parked-a', res('file:lock.txt'), null, null, 0, a));
  await sleep(5);
  const b = pool.admit();
  I.releaseResourceLease(holder);           // crew:parked-a is now ready but slot-only
  await sleep(5);
  // A group that already holds a lease is never queued; here it takes lock.txt for the rest of its run.
  const nested = await I.acquireResourceLease('crew3:node', res('file:lock.txt'), null, null, 0, undefined, { lifetime: true });
  b.finish();
  await sleep(5);
  assert.equal(pool.available(), 1, 'it does not sit on the only slot while a lifetime holder keeps the file');
  assert.equal(crew.settled, false);
  I.releaseResourceLease(nested); I.releaseResourceLease(other);
  await crew.done;
  assert.ok(crew.token);
  I.releaseResourceLease(crew.token);
  a.finish();
  assert.equal(I.resourceWaiters.length, 0);
});

test('[X5] a park during the scheduler\'s save is not lost when a poll tick won the previous race', async () => {
  const pool = I.createWorkflowResourcePool(2);
  const a = pool.admit();
  await Promise.race([pool.next(), sleep(20)]);     // the poll tick wins; next()'s listener is left behind
  a.park();                                          // a member parks while the loop awaits saveAgentRun
  const woke = await Promise.race([pool.next().then(() => true), sleep(300).then(() => false)]);
  assert.equal(woke, true, 'the next wait observes the park (before: slept through it)');
  // A consumed wake-up costs at most one extra pass; the loop then waits again.
  const settledNow = await Promise.race([pool.next().then(() => true), sleep(50).then(() => false)]);
  assert.equal(settledNow, false);
  a.finish();
});

// The whole folder, reserved because nobody can tell what the call touches.
const wholeFolder = res('workspace:' + proj).map(spec => ({ ...spec, guess: true }));
const infer = (name, input, tier, bridge) => I.inferToolResources(name, input, bridge || null, proj, tier);
const brief = (group, resources, signal, onEvent) => I.acquireToolResourceLease(group, resources, signal, onEvent, {}, undefined, true);
const later = (ms, run) => setTimeout(run, ms);

test('a read goes ahead while another conversation runs a command; writers, other commands and whole-task reservations still exclude each other', async () => {
  const reads = [['file_read', { path: 'a.txt' }], ['file_list', { root: proj }], ['file_search', { root: proj }], ['glob', { root: proj }], ['git_status', { cwd: proj }], ['git_diff', { cwd: proj }], ['git_log', { cwd: proj }], ['docs_search', { root: proj }]];
  const now = (group, specs) => I.acquireResourceLease(group, specs, null, null, null, null, { yieldOnBusy: true });
  for (const call of [infer('powershell_run', {}, 'exec'), infer('third__mutate', {}, 'exec', { serverId: 'third', toolName: 'mutate' })]) {
    const command = await now('turn:runs:1', call);
    try {
      for (const [name, input] of reads) I.releaseResourceLease(await now('turn:reads:1', infer(name, input, 'read')));
      for (const [name, input] of [['file_edit', { path: 'a.txt' }], ['file_write', { path: 'sub/b.txt' }], ['powershell_run', {}]]) {
        await assert.rejects(now('turn:writes:1', infer(name, input, name === 'powershell_run' ? 'exec' : 'edit')), error => {
          assert.match(error.resourceBusy.error, /another conversation or agent is running a command in this folder\. This tool did not run and nothing was changed/);
          assert.match(error.resourceBusy.hint, /same arguments[^]*tell the user/); assert.ok(!JSON.stringify(error.resourceBusy).includes('proj')); return error.brief === true;
        });
      }
    } finally { I.releaseResourceLease(command); }
  }
  const writing = await now('turn:writes:1', infer('file_write', { path: 'a.txt' }, 'edit'));
  await assert.rejects(now('turn:reads:1', infer('file_read', { path: 'a.txt' }, 'read')), { code: 'resource_busy' });
  await assert.rejects(now('turn:writes:2', infer('file_edit', { path: 'a.txt' }, 'edit')), { code: 'resource_busy' }, 'two writers of one file');
  I.releaseResourceLease(writing);
  const reserved = await I.acquireResourceLease('crew:member', res('workspace:' + proj), null, null, 0, undefined, { lifetime: true });
  const asked = Date.now();
  await assert.rejects(brief('turn:reads:1', infer('file_read', { path: 'a.txt' }, 'read')), error => /reserved this file or folder for its whole task/.test(error.resourceBusy.error));
  assert.ok(Date.now() - asked < 1000, 'waiting for a whole task is of no use');
  I.releaseResourceLease(reserved);
});

test('a connector call that is clearly a lookup and names no path does not wait for the folder; every other one does', () => {
  const crm = (toolName, input) => infer('crm__' + toolName, input, 'exec', { serverId: 'crm', toolName });
  for (const [name, input] of [['customer_search', { text: '' }], ['customer_search', { text: '华东 2026/12/18' }], ['getOrders', {}], ['list_contacts', { page: 2 }], ['status', {}], ['查询客户', { id: 3 }], ['库存查询', {}]]) assert.deepEqual(crm(name, input), [], name);
  for (const [name, input] of [['mutate', {}], ['run_tests', { suite: 'unit' }], ['git_commit', { message: 'x' }], ['report_export', { format: 'pdf' }], ['customer_search', { text: 'C:\\data\\a.txt' }],
    ['customer_import', { rows: ['list.csv'] }], ['order_update', { id: 'A-17', state: 'paid' }], ['add_slide', { title: 'x', layout: '2' }], ['add_table_row', { id: 3, values: ['a', 'b'] }], ['notebook_update_cell', { cell: 1, source: 'print(1)' }],
    ['append_note', { title: 'Plan', content: 'hello' }], ['blender_scene_update', { object: 'Cube' }], ['set_status', { id: 1 }], ['mark_read', { id: 1 }], ['get_or_create', { id: 1 }], ['get_item', { outputDir: 'x' }], ['更新客户', { id: 1 }], ['查询并修改订单', { id: 1 }]]) assert.deepEqual(crm(name, input), wholeFolder, name + JSON.stringify(input));
});

test('writes and commands wait inside the app, the stop button ends the wait, and two that want each other do not hang', async () => {
  const command = infer('powershell_run', {}, 'exec'), edit = infer('file_edit', { path: 'a.txt' }, 'edit'), events = [];
  let held = await brief('turn:runs:2', command);
  later(1700, () => I.releaseResourceLease(held));
  const started = Date.now(), token = await brief('turn:writes:3', edit, null, event => events.push(event.state));
  assert.ok(token && Date.now() - started >= 1600); assert.deepEqual(events, ['waiting', 'acquired']); assert.equal(I.resourceWaiters.length, 0);
  I.releaseResourceLease(token);
  held = await brief('turn:runs:2', command);
  const stop = new AbortController(); later(100, () => stop.abort());
  const asked = Date.now(); await assert.rejects(brief('turn:writes:3', edit, stop.signal), { name: 'AbortError' }); assert.ok(Date.now() - asked < 1000);
  I.releaseResourceLease(held);
  const [a, b] = [await brief('turn:a:1', res('file:a.txt')), await brief('turn:b:1', res('file:b.txt'))];
  const both = await Promise.allSettled([brief('turn:a:1', res('file:b.txt')), brief('turn:b:1', res('file:a.txt'))]);
  for (const row of both) { assert.equal(row.reason?.code, 'resource_busy'); assert.ok(row.reason.resourceBusy.waitedMs >= 2500); assert.match(row.reason.resourceBusy.error, /Ruyi waited 3 s/); }
  I.releaseResourceLease(a); I.releaseResourceLease(b); assert.equal(I.resourceLeases.size, 0);
});

// 走查 crew-1:两个并行帮手各自声明了自己的目录(workspace:code1 / workspace:code2),一个命令「可能碰整个会话目录」只是猜测,
// 修前却与对方整段任务的声明相撞,两边的命令都被拒到对方收工为止。
test('a command does not wait for what a sibling merely reserved, unless it starts inside it; the short leases around writes and CLI folders still hold', async () => {
  const now = (group, specs) => I.acquireResourceLease(group, specs, null, null, null, null, { yieldOnBusy: true });
  const task = (group, ...raw) => I.acquireResourceLease(group, res(...raw), null, null, 0, undefined, { lifetime: true });
  const run = input => infer('powershell_run', input || {}, 'exec'), held = [];
  const hold = async promise => { const token = await promise; held.push(token); return token; };
  const busy = (promise, text) => assert.rejects(promise, error => error.code === 'resource_busy' && (!text || text.test(error.resourceBusy.error)));
  try {
    await hold(task('crew:one', 'workspace:code1', 'file:out/report.md')); await hold(task('crew:two', 'workspace:code2'));
    for (const [group, input] of [['crew:one', {}], ['crew:two', {}], ['crew:two', { cwd: path.join(proj, 'code2') }], ['turn:other:1', {}]]) I.releaseResourceLease(await now(group, run(input)));
    // 只有事后会清点改动的命令才放行;连接器与 git 提交改了什么没人记,别人占着就照旧拒。
    for (const spec of [infer('third__mutate', {}, 'exec', { serverId: 'third', toolName: 'mutate' }), infer('git_commit', { message: 'x' }, 'exec')]) await busy(now('crew:two', spec), /reserved/);
    // 命令就从别人占着的目录里起步、或(下一段)别人占的正是整个工作目录:仍然拒。
    await busy(now('crew:two', run({ cwd: path.join(proj, 'code1', 'sub') })), /reserved/);
    await assert.rejects(now('crew:two', run({ cwd: path.join(proj, 'code1') })), error => /when that task ends/.test(error.resourceBusy.hint) && !/three tries/.test(error.resourceBusy.hint));
  } finally { for (const token of held.splice(0)) I.releaseResourceLease(token); }
  try {
    await hold(task('crew:all', 'workspace:.'));
    await busy(now('crew:two', run()), /reserved/); await busy(now('crew:two', run({ cwd: path.join(proj, 'sub') })), /reserved/);
  } finally { for (const token of held.splice(0)) I.releaseResourceLease(token); }
  try {
    // 指名道姓写别人占着的文件:照旧拒。写文件那一刻的短租约与命令照旧互斥(两边都不许插队)。
    await hold(task('crew:one', 'file:a.txt'));
    await busy(now('crew:two', infer('file_edit', { path: 'a.txt' }, 'edit')), /reserved/);
    const writing = await now('crew:one', infer('file_write', { path: 'a.txt' }, 'edit'));
    await busy(now('crew:two', run()), /is working on this file/); I.releaseResourceLease(writing);
    const command = await now('crew:two', run());
    await busy(now('crew:one', infer('file_write', { path: 'a.txt' }, 'edit')), /running a command/);
    await busy(now('crew:one', run()), /running a command/); I.releaseResourceLease(command);
  } finally { for (const token of held.splice(0)) I.releaseResourceLease(token); }
  try {
    // Claude CLI 节点自己写盘,既不逐次取锁也不留回执:它占着的目录里谁的命令都不许跑,从上级目录起步的也不行。
    const cli = I.__eval('workflowNodeResourceSpecs');
    for (const node of [{ engine: 'claude' }, { engine: 'claude', resources: ['workspace:sub'] }]) {
      await hold(I.acquireResourceLease('crew:cli', cli(node, path.join(proj, 'sub'), 'write'), null, null, 0, undefined, { lifetime: true }));
      await busy(now('crew:two', run()), /reserved/); I.releaseResourceLease(held.pop());
    }
  } finally { for (const token of held.splice(0)) I.releaseResourceLease(token); assert.equal(I.resourceLeases.size, 0); }
});

test('a whole-file write from an old read is refused after a sibling\'s command changed the reserved file', { skip: process.platform !== 'win32' && 'powershell_run' }, async () => {
  const file = path.join(proj, 'reserved.txt');
  fs.writeFileSync(file, 'one\n');
  const owner = await startTurn('sess_reserve_a', proj), other = await startTurn('sess_reserve_b', proj);
  const lease = await I.acquireResourceLease('turn:sess_reserve_a:1', res('file:reserved.txt'), null, null, 0, undefined, { lifetime: true });
  try {
    assert.equal((await owner.call('file_read', { path: 'reserved.txt' })).ok, true);
    const ran = await other.call('powershell_run', { command: "Add-Content -LiteralPath reserved.txt -Value 'two'" }, true);
    assert.equal(ran.ok, true, JSON.stringify(ran).slice(0, 400));
    const stale = await owner.call('file_write', { path: 'reserved.txt', content: 'mine\n' });
    assert.equal(stale.code, 'workspace_file_changed'); assert.match(fs.readFileSync(file, 'utf8'), /two/);
    assert.equal((await owner.call('file_read', { path: 'reserved.txt' })).ok, true);
    assert.equal((await owner.call('file_write', { path: 'reserved.txt', content: 'mine\n' })).ok, true);
  } finally { I.releaseResourceLease(lease); owner.release(); other.release(); }
});

test('model leases yield before enqueue, expose only the conflicting owner, and respect pre-cancel without a slot',async()=>{
  const owner=await I.acquireResourceLease('run_ABC:reader',res('file:busy.txt','file:private.txt'));
  const ctrl=new AbortController(); ctrl.abort();
  const depth=I.resourceWaiters.length;
  try {
    await assert.rejects(I.acquireResourceLease('cancelled',res('file:other.txt'),ctrl.signal),{name:'AbortError'});
    await assert.rejects(I.acquireResourceLease('peer',res('read:file:busy.txt'),null,null,null,null,{yieldOnBusy:true}),error=>{
      const result=I.__eval('toolFailureResult')(error);
      assert.equal(result.code,'resource_busy');
      assert.equal(result.executed,false);
      assert.equal(result.holder.who,'another conversation or agent','in words, not the number of a run or a turn');
      assert.deepEqual(result.resourceTypes,['file']);
      assert.ok(result.retryAfterMs>0 && result.holder.heldMs>=0 && result.retryable);
      assert.ok(!JSON.stringify(result).includes('private.txt') && !JSON.stringify(result).includes(owner) && !JSON.stringify(result).includes('run_ABC'));
      return true;
    });
    assert.equal(I.resourceWaiters.length,depth);
    const other=await I.acquireResourceLease('peer',res('file:other.txt'),null,null,null,null,{yieldOnBusy:true});
    I.releaseResourceLease(other);
    const bridge={toolName:'memory_save',serverId:'ai-computer-control'};
    assert.deepEqual(I.inferToolResources('acc__memory_save',{},bridge,proj,'edit'),[]);
    assert.deepEqual(I.inferToolResources('third__memory_save',{},{...bridge,serverId:'third'},proj,'edit'),wholeFolder);
  } finally { I.releaseResourceLease(owner); }
});

test('scoped Node analysis locks only the input and enforces the same list in the child',async()=>{
  fs.writeFileSync(path.join(proj,'scoped.txt'),'input data');
  fs.writeFileSync(path.join(proj,'other.txt'),'original');
  const a=await startTurn('sess_scope',proj);
  const input={language:'node',readFiles:['scoped.txt'],code:[
    "const fs=require('node:fs'); console.log(fs.readFileSync('scoped.txt','utf8'));",
    "for(const fn of [()=>fs.readFileSync('other.txt'),()=>fs.writeFileSync('other.txt','bad'),()=>require('node:child_process').execSync('echo oops')])",
    "  try{fn();console.log('unexpected')}catch(e){console.log(e.code)}",
  ].join('\n')};
  const infer=args=>I.inferToolResources('script_run',args,null,proj,'exec');
  try {
    assert.deepEqual(infer(input),res('read:file:scoped.txt'));
    assert.deepEqual(infer({...input,readFiles:[]}),[]);
    assert.deepEqual(infer({language:'node',code:input.code}),wholeFolder.map(spec=>({...spec,guess:'watched',beside:true})));   // beside: no Git, installing or building (02h)
    assert.deepEqual(I.inferToolResources('tool_invoke_exec',{name:'script_run',arguments:JSON.stringify(input)},null,proj,'exec'),infer(input));
    if (!process.allowedNodeEnvironmentFlags.has('--permission')) {
      assert.equal((await a.call('script_run',input)).code,'invalid_read_scope');
      return;
    }
    const active=await I.acquireResourceLease('analysis',infer(input));
    try {
      await assert.rejects(I.acquireResourceLease('same',res('file:scoped.txt'),null,null,null,null,{yieldOnBusy:true}),{code:'resource_busy'});
    } finally { I.releaseResourceLease(active); }
    const owner=await I.acquireResourceLease('writer',res('file:other.txt'));
    try {
      const result=await a.call('script_run',input);
      assert.equal(result.ok,true,JSON.stringify(result).slice(0,600));
      assert.match(result.stdout,/input data/);
      assert.equal(result.stdout.match(/ERR_ACCESS_DENIED/g)?.length,3,result.stdout);
    } finally { I.releaseResourceLease(owner); }
    for (const change of [{readFiles:['sub']},{readFiles:['../other.txt']},{readFiles:['*']},{cwd:proj},{language:'python'}]) {
      const denied=await a.call('script_run',{...input,...change});
      assert.equal(denied.code,'invalid_read_scope',JSON.stringify(change));
    }
    assert.equal(fs.readFileSync(path.join(proj,'other.txt'),'utf8'),'original');
    fs.linkSync(path.join(proj,'scoped.txt'),path.join(proj,'link.txt'));
    assert.equal((await a.call('script_run',input)).code,'invalid_read_scope');
    assert.equal((await a.call('script_run',{language:'node',code:'console.log(42)'})).ok,true);
  } finally { a.release(); }
});

test('a queued conflicting writer is visible to an otherwise compatible reader without disturbing FIFO',async()=>{
  const read=res('read:file:queued.txt');
  const owner=await I.acquireResourceLease('first',read);
  const queued=track(I.acquireResourceLease('second',res('file:queued.txt')));
  try {
    await assert.rejects(I.acquireResourceLease('third',read,null,null,null,null,{yieldOnBusy:true}),e=>{
      assert.equal(e.resourceBusy.holder,null);
      assert.equal(e.resourceBusy.queuedBy,'another conversation or agent');
      assert.equal(e.resourceBusy.queueAhead,1);
      return true;
    });
  } finally { I.releaseResourceLease(owner); I.releaseResourceLease(await queued.done); }
});

test('a task that waits for brief looks alone goes before the next look; one that another task keeps waiting does not stop them', async () => {
  const file = res('file:sub/doc.txt'), look = I.inferToolResources('file_list', { path: proj }, null, proj, 'read');
  assert.equal(look[0].glance, true);
  const ask = (group, resources, lifetime) => track(I.acquireResourceLease(group, resources, null, null, 60000, null, { lifetime }));
  const first = ask('look:1', look); await sleep(0); assert.ok(first.token);
  const task = ask('task:1', file, true), second = ask('look:2', look); await sleep(0);
  assert.deepEqual([task.settled, second.settled], [false, false], 'the task is next in line');
  I.releaseResourceLease(first.token); await sleep(0); assert.deepEqual([!!task.token, !!second.token], [true, true], 'a look does not mind a task at work');
  const other = ask('task:2', file, true), third = ask('look:3', look); await sleep(0);
  assert.deepEqual([other.settled, !!third.token], [false, true], 'a parked task does not hold up the looks');
  // Nor does one that is queued behind the parked one: it waits for a task all the same.
  const both = ask('task:3', [...file, ...res('file:sub/more.txt')], true), last = ask('task:4', res('file:sub/more.txt'), true), fourth = ask('look:4', look); await sleep(0);
  assert.deepEqual([both.settled, last.settled, !!fourth.token], [false, false, true]);
  I.releaseResourceLease(fourth.token); await sleep(0);
  for (const row of [task, second, third]) I.releaseResourceLease(row.token);
  await other.done; I.releaseResourceLease(other.token);
  await both.done; I.releaseResourceLease(both.token); await last.done; I.releaseResourceLease(last.token); assert.equal(I.resourceLeases.size, 0);
});

// 2026-12-22 并行压力走查(agent-parallel-tools.e2e):两个节点各占一个小文件夹,别的节点在整个项目里搜索、看 git 状态、提交自己的文件全被拒。
test('a reserved subfolder does not keep others from looking around or committing their own files', async () => {
  const now = (group, specs) => I.acquireResourceLease(group, specs, null, null, null, null, { yieldOnBusy: true });
  const kept = await I.acquireResourceLease('crew:one', I.workflowNodeResourceSpecs({ resources: ['workspace:sub'] }, proj, ''), null, null, null, null, { lifetime: true });
  try {
    for (const name of ['file_list', 'file_search', 'glob', 'project_snapshot', 'git_status', 'git_diff', 'git_log', 'dependency_inventory', 'code_review_scan', 'codebase_symbol_search']) I.releaseResourceLease(await now('crew:two', infer(name, {}, 'read')));
    const commit = await now('crew:two', infer('git_commit', { message: 'x', paths: ['other/a.md'] }, 'exec'));
    // 两个提交仍然一前一后(同一个索引);提交占着的文件夹里的、或整夹提交,照旧要等。
    await assert.rejects(now('crew:three', infer('git_commit', { message: 'y', paths: ['more/b.md'] }, 'exec')), error => error.code === 'resource_busy' && error.brief === true);
    I.releaseResourceLease(commit);
    for (const paths of [['sub/a.md'], undefined]) await assert.rejects(now('crew:two', infer('git_commit', { message: 'x', paths }, 'exec')), error => error.code === 'resource_busy');
    await assert.rejects(now('crew:two', infer('file_write', { path: 'sub/a.md' }, 'edit')), error => error.code === 'resource_busy');
  } finally { I.releaseResourceLease(kept); }
  assert.equal(I.resourceLeases.size, 0);
});

test('asking again for what another task keeps waits for it instead of being turned away at once', async () => {
  const spec = infer('file_write', { path: 'sub/a.md' }, 'edit');
  const kept = await I.acquireResourceLease('crew:one', I.workflowNodeResourceSpecs({ resources: ['workspace:sub'] }, proj, ''), null, null, null, null, { lifetime: true });
  const started = Date.now();
  await assert.rejects(brief('crew:two', spec), error => error.code === 'resource_busy'); assert.ok(Date.now() - started < 1000, 'the first time the model hears it at once and can do something else');
  later(400, () => I.releaseResourceLease(kept));
  I.releaseResourceLease(await brief('crew:two', spec)); assert.ok(Date.now() - started >= 350); assert.equal(I.resourceLeases.size, 0);
});
