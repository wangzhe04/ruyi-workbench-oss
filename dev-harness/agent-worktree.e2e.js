'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-agent-worktree-'));
process.env.RUYI_HOME = path.join(root, 'data');
const { applyAgentWorktree, cleanupAgentWorktree, SubWorkspaceHooks, joinAgentWorkspace, activeAgentRuns, paths } =
  require('./lib/server-internals').loadServerInternals(['applyAgentWorktree', 'cleanupAgentWorktree', 'SubWorkspaceHooks', 'joinAgentWorkspace', 'activeAgentRuns', 'paths']);
const repo = path.join(root, 'repo');
fs.mkdirSync(repo, { recursive: true });
// What a run of an earlier version left on disk: a detached worktree and one commit in it. Such records must still apply and clean up.
function createAgentWorktree(source, runId, nodeId, attempt) {
  const folder = path.join(paths.agentWorktrees, `${runId}-${nodeId}-a${attempt}`), baseCommit = git(['rev-parse', 'HEAD'], source);
  git(['worktree', 'add', '--detach', folder, baseCommit], source);
  return { mode: 'worktree', status: 'running', path: folder, repoRoot: path.resolve(source), baseCommit, createdAt: new Date().toISOString() };
}
function finalizeAgentWorktree(isolation) {
  git(['add', '-A'], isolation.path);
  git(['-c', 'user.name=Ruyi Agent', '-c', 'user.email=agent@ruyi.local', 'commit', '-m', 'agent'], isolation.path);
  Object.assign(isolation, { status: 'ready', commit: git(['rev-parse', 'HEAD'], isolation.path) });
}
// The same thing today (isolation "worktree"): folder, work in it, then the user's button.
async function explicitNode(work) {
  const session = { id: 'session_explicit', createdAt: 'x', cwd: repo, turnSeq: 1 }, config = { permissionMode: 'bypass' };
  const node = { id: 'writer', task: 'work', toolTier: 'exec', isolationMode: 'worktree', status: 'running' }, run = { id: 'run_explicit', sessionId: session.id, nodes: [node] };
  const place = SubWorkspaceHooks.helper({ run, node, parentSession: session, config, cwd: repo, files: joinAgentWorkspace(session, repo, run.id).files('writer'), group: 'g' });
  await place.start();
  const folder = place.dir;
  work(folder); node.status = 'succeeded'; await place.finish({});
  return { folder, node, act: async action => {
    activeAgentRuns.set(run.id, { run });
    try { return await SubWorkspaceHooks.action({ sessionId: session.id, runId: run.id, nodeId: 'writer', action, session, config, byUser: true }); } finally { activeAgentRuns.delete(run.id); }
  } };
}
function git(args, cwd = repo) { return cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }).trim(); }
let failures = 0;
function ok(condition, label) { if (condition) console.log('PASS ' + label); else { failures += 1; console.error('FAIL ' + label); } }

(async () => {
  git(['init']); git(['config', 'core.autocrlf', 'false']); git(['config', 'user.name', 'Ruyi Test']); git(['config', 'user.email', 'test@ruyi.local']);
  fs.writeFileSync(path.join(repo, 'value.txt'), 'main\n');
  git(['add', '-A']); git(['commit', '-m', 'initial']);

  fs.writeFileSync(path.join(repo, 'preexisting-dirty.txt'), 'dirty\n');
  // Changed on purpose (3.1): isolation used to refuse a project with uncommitted changes and to apply as a commit on the
  // user's branch. Now the folder starts from what is on disk, and applying writes the files and leaves HEAD and index alone.
  fs.writeFileSync(path.join(repo, 'value.txt'), 'main\nmine\n'); git(['add', 'value.txt']);
  const state = () => [git(['rev-parse', 'HEAD']), git(['diff', '--cached']), git(['stash', 'list']), git(['for-each-ref'])].join('|');
  const before = state();
  const now = await explicitNode(folder => {
    ok(fs.readFileSync(path.join(folder, 'value.txt'), 'utf8') === 'main\nmine\n' && fs.existsSync(path.join(folder, 'preexisting-dirty.txt')), 'the folder holds the uncommitted work of the project');
    ok(path.dirname(folder) === path.resolve(paths.agentWorktrees), 'worktree storage does not pollute the source repository');
    fs.writeFileSync(path.join(folder, 'value.txt'), 'agent\nmine\n'); fs.writeFileSync(path.join(folder, 'new.txt'), 'new\n');
  });
  ok(now.node.isolation.status === 'ready' && fs.readFileSync(path.join(repo, 'value.txt'), 'utf8') === 'main\nmine\n' && !fs.existsSync(path.join(repo, 'new.txt')), 'explicit isolation waits for the user');
  fs.writeFileSync(path.join(repo, 'user-later.txt'), 'later\n');
  const appliedNow = await now.act('merge');
  ok(appliedNow.ok && fs.readFileSync(path.join(repo, 'value.txt'), 'utf8') === 'agent\nmine\n' && fs.existsSync(path.join(repo, 'new.txt')) && fs.existsSync(path.join(repo, 'user-later.txt')), 'apply works in a project with uncommitted changes and keeps them');
  ok(state() === before && !fs.existsSync(now.folder), 'apply leaves commits, index, stash and branches alone and removes the folder');
  const thrown = await explicitNode(folder => fs.writeFileSync(path.join(folder, 'value.txt'), 'x\n'));
  ok((await thrown.act('discard')).ok && !fs.existsSync(thrown.folder) && fs.readFileSync(path.join(repo, 'value.txt'), 'utf8') === 'agent\nmine\n', 'discard removes the folder and touches nothing');
  git(['reset', '--hard']); for (const file of ['preexisting-dirty.txt', 'new.txt', 'user-later.txt']) fs.unlinkSync(path.join(repo, file));

  const isolation = await createAgentWorktree(repo, 'run_1234abcd', 'writer', 1);
  ok(isolation.path && fs.existsSync(isolation.path), 'an old record has its folder');
  fs.writeFileSync(path.join(isolation.path, 'value.txt'), 'isolated\n');
  fs.writeFileSync(path.join(isolation.path, 'new.txt'), 'new\n');
  await finalizeAgentWorktree(isolation, 'run_1234abcd', 'writer');
  ok(isolation.status === 'ready' && /^[a-f0-9]{40}$/i.test(isolation.commit || ''), 'isolated changes become a pending commit');
  ok(fs.readFileSync(path.join(repo, 'value.txt'), 'utf8') === 'main\n' && !fs.existsSync(path.join(repo, 'new.txt')), 'main workspace remains untouched before explicit apply');

  const run = { id: 'run_1234abcd', sessionId: 'session_1234abcd', nodes: [{ id: 'writer', isolation }] };
  fs.writeFileSync(path.join(repo, 'user-dirty.txt'), 'user work\n');
  const refused = await applyAgentWorktree(run, 'writer');
  ok(refused.ok === false && /未提交改动/.test(refused.error || '') && fs.existsSync(path.join(repo, 'user-dirty.txt')), 'apply refuses a dirty workspace without touching user changes');
  fs.unlinkSync(path.join(repo, 'user-dirty.txt'));
  const applied = await applyAgentWorktree(run, 'writer');
  ok(applied.ok === true && isolation.status === 'applied', 'explicit apply cherry-picks the isolated commit');
  ok(fs.readFileSync(path.join(repo, 'value.txt'), 'utf8').trim() === 'isolated' && fs.readFileSync(path.join(repo, 'new.txt'), 'utf8').trim() === 'new', 'applied commit contains modified and untracked files');
  ok(!isolation.path, 'worktree is cleaned after successful apply');

  // A node may link the project's dependency folder into its own: removing the isolated folder must remove the link, not the files behind it.
  const dep = path.join(repo, 'node_modules', 'dep.js');
  fs.mkdirSync(path.dirname(dep), { recursive: true }); fs.writeFileSync(dep, 'dep\n');
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n'); git(['add', '-A']); git(['commit', '-m', 'ignore']);
  for (const [label, change, end] of [
    ['an unchanged node', false, iso => cleanupAgentWorktree(iso)],
    ['an applied node', true, async iso => { await finalizeAgentWorktree(iso, 'run_link', 'writer'); await applyAgentWorktree({ id: 'run_link', sessionId: 's', nodes: [{ id: 'writer', isolation: iso }] }, 'writer'); }],
    ['a discarded node', true, iso => cleanupAgentWorktree(iso)],
  ]) {
    const linked = await createAgentWorktree(repo, 'run_link', 'writer', 1);
    const folder = linked.path;
    fs.symlinkSync(path.dirname(dep), path.join(folder, 'node_modules'), 'junction');
    if (change) fs.writeFileSync(path.join(folder, 'value.txt'), label + '\n');
    await end(linked);
    ok(fs.existsSync(dep) && !fs.existsSync(folder) && git(['worktree', 'list']).split('\n').length === 1,
      `removing the folder of ${label} keeps the files behind a link and leaves no worktree entry`);
    if (!fs.existsSync(dep)) { fs.mkdirSync(path.dirname(dep), { recursive: true }); fs.writeFileSync(dep, 'dep\n'); }
  }

  // No git identity on this computer: applying still works.
  git(['config', '--unset', 'user.name']); git(['config', '--unset', 'user.email']); git(['config', 'user.useConfigOnly', 'true']);
  process.env.GIT_CONFIG_GLOBAL = path.join(root, 'no-gitconfig'); process.env.GIT_CONFIG_NOSYSTEM = '1';
  const plain = await createAgentWorktree(repo, 'run_ident', 'writer', 1);
  fs.writeFileSync(path.join(plain.path, 'value.txt'), 'no identity\n');
  await finalizeAgentWorktree(plain, 'run_ident', 'writer');
  const anonymous = await applyAgentWorktree({ id: 'run_ident', sessionId: 's', nodes: [{ id: 'writer', isolation: plain }] }, 'writer');
  ok(anonymous.ok === true, `apply works without a git identity (${anonymous.error || 'ok'})`);

  if (failures) { console.error(`AGENT WORKTREE E2E: ${failures} FAIL`); process.exitCode = 1; }
  else console.log('AGENT WORKTREE E2E: ALL PASS');
})().catch(err => { console.error(err.stack || err); process.exitCode = 1; }).finally(() => {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
});
