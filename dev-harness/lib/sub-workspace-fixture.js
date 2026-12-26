'use strict';
// 子工作区(12b)单测共用的夹具：临时数据目录、临时仓库、一个不经模型的助手。真 git，真 server.js 内部函数。
// 与 server-internals 相同的规矩：先 require 本文件(它把数据目录和家目录指到临时处)，别再另外 require server.js。
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-subws-')));
process.env.RUYI_HOME = path.join(base, 'data');
process.env.WIN_CLAUDE_WORKBENCH_HOME = process.env.RUYI_HOME;
for (const key of ['HOME', 'USERPROFILE']) process.env[key] = path.join(base, 'home');
for (const key of ['APPDATA', 'LOCALAPPDATA']) { process.env[key] = path.join(base, 'home', key); fs.mkdirSync(process.env[key], { recursive: true }); }

const { loadServerInternals } = require('./server-internals');
const srv = loadServerInternals(['handleAgentRunApiRoutes', 'SubWorkspaceHooks', 'SUBWS_LIMITS', 'subwsOpen', 'subwsRemove', 'subwsMetaFile', 'subwsSharedReason', 'subwsRewrite', 'activeAgentRuns', 'joinAgentWorkspace', 'toolCall', 'paths', 'FileTextIo', 'readAgentRunSnapshot', 'saveAgentRun', 'acquireResourceLease', 'releaseResourceLease', 'normalizeAgentResource', 'journalReadIndex', 'journalRollback', 'journalRecordMany', 'SecondFolder']);
const git = (cwd, ...args) => cp.execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const read = (dir, file) => { try { return fs.readFileSync(path.join(dir, file), 'utf8'); } catch (error) { return '<' + error.code + '>'; } };
const write = (dir, file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
const has = (dir, file) => fs.existsSync(path.join(dir, file));

let count = 0;
function repo(files = {}, { config = {}, dirty, name = 'p' } = {}) {
  const dir = path.join(base, name + ++count);
  fs.mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  for (const [key, value] of Object.entries({ 'user.name': 'U', 'user.email': 'u@x', 'core.autocrlf': 'false', ...config })) git(dir, 'config', key, value);
  for (const [file, text] of Object.entries({ 'a.txt': 'one\ntwo\nthree\nfour\nfive\n', ...files })) write(dir, file, text);
  git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'start');
  dirty?.(dir);
  return dir;
}
const config = { permissionMode: 'bypass', agentSubWorkspacesV1: true };
function helper(cwd, { task = 'work', id = 'n1', isolationMode = 'auto', node: more = {}, run: extra = {} } = {}) {
  const session = { id: 'ses_' + path.basename(cwd).replace(/\W/g, '_'), createdAt: 'x', cwd, turnSeq: 1 };
  const node = { id, task, toolTier: 'exec', engine: 'openai', isolationMode, status: 'running', resources: [], ...more };
  const run = { id: 'run_' + path.basename(cwd).replace(/\W/g, '_'), sessionId: session.id, kind: 'orchestrate_agents', background: true, nodes: [node], ...extra };
  const tracker = srv.joinAgentWorkspace(session, cwd, run.id);
  const place = srv.SubWorkspaceHooks.helper({ run, node, parentSession: session, config, cwd, files: tracker.files(id), group: run.id + ':' + id });
  const end = (status, options = {}) => { node.status = status; return place.finish({ again: async () => {}, ...options }); };
  return { place, node, run, session, told: () => srv.SubWorkspaceHooks.describe(node), get iso() { return node.isolation; },
    command: (text, tool = 'powershell_run') => place.route(tool, tool === 'script_run' ? { code: text } : { command: text }, { tier: 'exec' }),
    // 和 08 一样：先问在哪里做、用什么参数，再真的调工具。
    async tool(name, args, tier = 'read') {
      const at = await place.route(name, args, { tier });
      if (at?.refusal) return at.refusal;
      const result = await srv.toolCall(name, at ? at.args : args, { sessionId: session.id, turnSeq: 1, session: at ? at.session : session, config, workingDir: at ? at.dir : cwd, workspaceFiles: place.files });
      return at?.note && result && typeof result === 'object' ? { ...result, workspace: at.note } : result;
    },
    done: again => end('succeeded', again ? { again } : {}), fail: () => end('failed'), stop: () => end('succeeded', { stopped: true }),
    act: async (action, byUser = true, more = {}) => { srv.activeAgentRuns.set(run.id, { run }); try { return await srv.SubWorkspaceHooks.action({ sessionId: session.id, runId: run.id, nodeId: id, action, session, config, byUser, ...more }); } finally { srv.activeAgentRuns.delete(run.id); } } };
}
const cleanup = () => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

module.exports = { base, srv, git, read, write, has, repo, helper, config, cleanup };
