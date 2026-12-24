'use strict';
// Unit(走查 W1·F5):隔离节点的内部快照提交不受用户仓库的钩子与签名配置牵连。3.1 起快照与合并在 12b(子工作区),判据不变。
// 修前是裸 `git commit`:用户仓库里有 pre-commit(lint / 测试)、commit-msg、prepare-commit-msg 钩子,
// 或 commit.gpgsign=true 而本机没有可用的 gpg 时,快照提交失败 → finalize 抛错 → 整个隔离节点失败。
//   [W1] 四种钩子都「会失败 / 会留痕」+ gpgsign 指向不存在的 gpg:照样能开、能收、能合回项目,
//        钩子一个都没跑(留痕文件不存在),快照提交的作者是 Ruyi Agent。别人放进 agent-worktrees/.no-hooks 的也不跑。
//   [W2] 没有改动的文件夹:status clean、被清掉。
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-worktree-commit-unit-'));
process.env.RUYI_HOME = path.join(root, 'data');
process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.RUYI_HOME;
process.env.HOME = root;
process.env.USERPROFILE = root;
const { SubWorkspaceHooks, joinAgentWorkspace, activeAgentRuns } = require('../lib/server-internals').loadServerInternals(['SubWorkspaceHooks', 'joinAgentWorkspace', 'activeAgentRuns']);
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* ignore */ } });

const repo = path.join(root, 'repo');
fs.mkdirSync(repo, { recursive: true });
const git = (args, cwd = repo) => cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true }).trim();
git(['init', '-b', 'main']); git(['config', 'user.name', 'Ruyi Test']); git(['config', 'user.email', 'test@ruyi.local']);
fs.writeFileSync(path.join(repo, 'value.txt'), 'main\n');
git(['add', '-A']); git(['commit', '-m', 'initial']);
// 钩子:全部「留痕 + 失败」(commit-msg / pre-commit / prepare-commit-msg 失败会中止提交;post-commit 只留痕)。
const TRACE = path.join(root, 'hook-trace.log');
const traceHook = name => `#!/bin/sh\necho ${name} >> "${TRACE.replace(/\\/g, '/')}"\nexit 1\n`;
for (const name of ['pre-commit', 'commit-msg', 'prepare-commit-msg', 'post-commit']) {
  const file = path.join(repo, '.git', 'hooks', name);
  fs.writeFileSync(file, traceHook(name));
  fs.chmodSync(file, 0o755);
}
// 要求签名,但 gpg 程序不存在:签名那一步必失败。
git(['config', 'commit.gpgsign', 'true']);
git(['config', 'gpg.program', path.join(root, 'no-such-gpg-binary')]);

function helper() {
  const session = { id: 'ses_w1', createdAt: 'x', cwd: repo, turnSeq: 1 }, config = { permissionMode: 'bypass' };
  const node = { id: 'writer', task: 'work', toolTier: 'exec', isolationMode: 'worktree', status: 'succeeded' }, run = { id: 'run_w1', sessionId: session.id, nodes: [node] };
  return { session, config, node, run, place: SubWorkspaceHooks.helper({ run, node, parentSession: session, config, cwd: repo, files: joinAgentWorkspace(session, repo, run.id).files(node.id), group: 'g' }) };
}

test('[W1] 钩子会失败 + gpgsign 要签名而 gpg 不存在:开文件夹、收尾、合回都成功,钩子一个没跑', async () => {
  // 前提自检:这套仓库配置下裸 git commit 确实会失败(否则这条测试什么也没证明)
  fs.writeFileSync(path.join(repo, 'probe.txt'), 'probe\n');
  git(['add', '-A']);
  assert.throws(() => git(['commit', '-m', 'probe']), '前提:裸 commit 在这套配置下失败');
  git(['reset', '--hard', 'HEAD']);
  try { fs.unlinkSync(TRACE); } catch { /* ignore */ }

  // agent-worktrees 是文件工具写得进去的地方:从前当作「空的钩子目录」的那个文件夹,现在里面有什么都不算数。
  const once = path.join(process.env.RUYI_HOME, 'agent-worktrees', '.no-hooks');
  fs.mkdirSync(once, { recursive: true });
  for (const name of ['post-checkout', 'post-index-change', 'reference-transaction', 'pre-commit']) { fs.writeFileSync(path.join(once, name), traceHook(name)); fs.chmodSync(path.join(once, name), 0o755); }

  const { place, node, run, session, config } = helper();
  await place.start();
  const folder = place.dir;
  assert.equal(git(['log', '-1', '--format=%an <%ae>', 'refs/worktree/ruyi-' + path.basename(folder)], folder), 'Ruyi Agent <agent@ruyi.local>');
  assert.equal(git(['rev-parse', 'HEAD'], folder), git(['rev-parse', 'HEAD']), 'git shows the helper the commit of the user');
  fs.writeFileSync(path.join(folder, 'value.txt'), 'isolated\n');
  fs.writeFileSync(path.join(folder, 'new.txt'), 'new\n');
  await place.finish({});
  assert.equal(node.isolation.status, 'ready', JSON.stringify(node.isolation));
  assert.equal(fs.readFileSync(path.join(repo, 'value.txt'), 'utf8').trim(), 'main', '主工作区没被动');
  activeAgentRuns.set(run.id, { run });
  const out = await SubWorkspaceHooks.action({ sessionId: session.id, runId: run.id, nodeId: node.id, action: 'merge', session, config, byUser: true }).finally(() => activeAgentRuns.delete(run.id));
  assert.equal(out.status, 'merged', JSON.stringify(out));
  assert.equal(fs.readFileSync(path.join(repo, 'value.txt'), 'utf8'), 'isolated\n');
  assert.equal(fs.readFileSync(path.join(repo, 'new.txt'), 'utf8'), 'new\n');
  assert.equal(fs.existsSync(TRACE), false, '用户的任何钩子都不该为内部快照提交运行' + (fs.existsSync(TRACE) ? ':' + fs.readFileSync(TRACE, 'utf8') : ''));
});

test('[W2] 没有改动的文件夹:clean,被清掉', async () => {
  const { place, node } = helper();
  await place.start();
  const folder = place.dir;
  await place.finish({});
  assert.equal(node.isolation.status, 'clean');
  assert.equal(fs.existsSync(folder), false);
});
