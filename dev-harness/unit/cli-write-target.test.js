// Unit:命令行引擎(Claude Code / Kimi Code)自己写文件、来问权限时,服务端看清这一次写到哪儿(03 cliWriteTarget)。
// 「这条线程里不再问我」只记工具名:对「写 notes.md」点过一次,之后同名的请求都会被页面替人答掉。所以
//   [A] Claude Code:自动执行 / 系统 / 应用内部的位置当场拒,不问;工作文件夹外面的照问,并带上 alwaysAsk(事件与待决清单都带);
//       工作文件夹里的照旧,不带;
//   [B] 「允许工作区外读写」、全局的智能自动,都不把「外面」变成「里面」;
//   [C] Kimi Code 的 Write / Edit 同一判据,而且这样的一次点头不会变成 Kimi 自己的「以后都不用问」;
//   [D] 「外面」只看这条线程自己的文件夹:出厂清单(整个用户目录)、清单里别的工作区都不算里面;线程就开在用户目录里时,
//       AppData 与点开头的那些每次都问。自带的写文件工具同一判据;
//   [E] 线程自己项目里的 git 钩子 / IDE 任务 / CI 配置照问、每次都问(智能自动也不替人放行);别处的、别的自动执行文件照旧当场拒。
// 页面那一半(带 alwaysAsk 的、更高一档的都不替人答)在 frontend-failure-paths.test.js ⑰。
// 反向验证:RUYI_TEST_SERVER_JS=<修前 server.js> node --test 本文件。
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, after } = require('node:test');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cli-write-'));
const home = path.join(root, 'home'), dataRootDir = path.join(home, '.ruyi-workbench'), ws = path.join(home, 'ws');
fs.mkdirSync(dataRootDir, { recursive: true });
fs.mkdirSync(ws, { recursive: true });
Object.assign(process.env, { HOME: home, USERPROFILE: home, RUYI_HOME: dataRootDir, WIN_CLAUDE_WORKBENCH_HOME: dataRootDir });
delete process.env.WCW_SESSION_ID;
const saveConfig = extra => fs.writeFileSync(path.join(dataRootDir, 'config.json'), JSON.stringify({ permissionMode: 'default', autoImportClaudeCodeMcp: false, enableMcpDropIn: false, defaultWorkspace: ws, ...extra }));
saveConfig();
const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['cliPermissionService', 'handleKimiAcpPermissionRequest', 'nativeWriteAlwaysAsks', 'readConfig', 'pendingPermissions', 'pendingInterventionItem', 'activeChildren']);
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best-effort */ } setTimeout(() => process.exit(process.exitCode || 0), 800).unref(); });

const REFUSED = {
  '启动文件夹': path.join(home, 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'a.cmd'),
  '项目里的 .claude/settings.json': path.join(ws, '.claude', 'settings.json'),
  '应用自己的配置': path.join(dataRootDir, 'config.json'),
};
const OUTSIDE = {
  '工作文件夹外面': path.join(home, 'other', 'notes.md'),
  '应用文件夹里的技能': path.join(dataRootDir, 'skills', 'x', 'SKILL.md'),
  '看不出写到哪儿:波浪号': '~/notes.md',
  '看不出写到哪儿:没给路径': undefined,
};
const INSIDE = path.join(ws, 'docs', 'notes.md');
const CLAUDE = { Write: 'file_path', Edit: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };

// 等到问出来或者有了结论;问出来的就按 answer 答掉。
async function settled(asked, answer) {
  let done = false;
  const finished = asked.finally(() => { done = true; });
  for (let i = 0; i < 600 && !done && !I.pendingPermissions.size; i++) await new Promise(r => setTimeout(r, 5));
  const seen = answer.look && I.pendingPermissions.size ? answer.look() : undefined;
  for (const [id, entry] of I.pendingPermissions) { I.pendingPermissions.delete(id); clearTimeout(entry.timer); entry.resolve(answer.decision); }
  return { result: await finished, seen };
}
async function claude(toolName, target, cwd = ws, permissionMode = 'default') {
  const sid = 'sess_cli_write', events = [], reg = { session: { id: sid, cwd }, permissionMode, onEvent: e => events.push(e) };
  const input = { ...(target === undefined ? {} : { [CLAUDE[toolName]]: target }), content: 'x' };
  I.activeChildren.set(sid, reg);
  const { result, seen } = await settled(I.cliPermissionService({ sessionId: sid, toolName, input }, { ownerReg: reg }), {
    decision: { behavior: 'deny', message: 'person' },
    look: () => { const e = events.find(x => x.type === 'permission_request'); return I.pendingInterventionItem({ sessionId: sid }, { id: e.requestId, type: 'permission', toolName, tier: e.tier, input }); },
  });
  I.activeChildren.delete(sid);
  return { event: events.find(e => e.type === 'permission_request'), row: seen, result };
}
const reply = result => { const body = result && result.body !== undefined ? result.body : result; return typeof body === 'string' ? JSON.parse(body) : body; };

test('[A] Claude Code 的四个写文件工具:不许写的当场拒,外面的每一次都由人答,里面的照旧', async () => {
  for (const tool of Object.keys(CLAUDE)) {
    for (const [name, file] of Object.entries(REFUSED)) {
      const { event, result } = await claude(tool, file);
      assert.equal(event, undefined, `${tool} ${name}:不该问出来`);
      const said = reply(result);
      assert.equal(said.behavior, 'deny', `${tool} ${name}`);
      assert.ok(said.message && said.message !== 'person', `${tool} ${name}:说得出为什么`);
    }
    for (const [name, file] of Object.entries(OUTSIDE)) {
      const { event, row } = await claude(tool, file);
      assert.deepEqual([event?.tier, event?.alwaysAsk, row?.alwaysAsk], ['edit', true, true], `${tool} ${name}`);
    }
    const { event, row } = await claude(tool, INSIDE);
    assert.deepEqual([event?.tier, event?.alwaysAsk, row?.alwaysAsk], ['edit', undefined, undefined], `${tool} 工作文件夹里`);
  }
});

test('[A] 执行类与读类工具不受影响', async () => {
  const sid = 'sess_cli_other', events = [], reg = { session: { id: sid, cwd: ws }, permissionMode: 'default', onEvent: e => events.push(e) };
  await settled(I.cliPermissionService({ sessionId: sid, toolName: 'Bash', input: { command: 'dir' } }, { ownerReg: reg }), { decision: { behavior: 'deny' } });
  assert.deepEqual([events[0]?.tier, events[0]?.alwaysAsk], ['exec', undefined]);
});

test('[A] 线程就在应用文件夹里面干活(写代理的隔离副本):它自己那个文件夹算里面,旁边的不算', async () => {
  const copy = path.join(dataRootDir, 'agent-worktrees', 'w1');
  fs.mkdirSync(copy, { recursive: true });
  assert.equal((await claude('Write', path.join(copy, 'a.md'), copy)).event?.alwaysAsk, undefined);
  assert.equal((await claude('Write', OUTSIDE['应用文件夹里的技能'], copy)).event?.alwaysAsk, true);
  assert.equal((await claude('Write', OUTSIDE['应用文件夹里的技能'], home)).event?.alwaysAsk, true, '工作文件夹是家目录');
});

test('[B] 「允许工作区外读写」与全局智能自动都不把外面变成里面', async () => {
  try {
    for (const extra of [{ allowOutsideWorkspace: true }, { permissionMode: 'auto' }]) {
      saveConfig(extra);
      const { event } = await claude('Write', OUTSIDE['工作文件夹外面']);
      assert.equal(event?.alwaysAsk, true, JSON.stringify(extra));
      assert.equal((await claude('Write', INSIDE)).event?.alwaysAsk, undefined);
    }
  } finally { saveConfig(); }
});

test('[C] Kimi Code 的 Write / Edit:同一判据;外面的那一次点头不告诉 Kimi「以后都不用问」', async () => {
  const options = [{ optionId: 'once', kind: 'allow_once' }, { optionId: 'always', kind: 'allow_always' }, { optionId: 'no', kind: 'reject_once' }];
  const kimi = async (title, target) => {
    const session = { id: 'sess_kimi_write', cwd: ws, turnSeq: 1 }, events = [];
    const context = { session, config: { permissionMode: 'default' }, reg: { session }, state: { toolMap: new Map() }, onEvent: e => events.push(e) };
    const { result } = await settled(I.handleKimiAcpPermissionRequest({ sessionId: 'k', toolCall: { toolCallId: 't1', title, kind: 'edit', rawInput: target === undefined ? { content: 'x' } : { path: target, content: 'x' } }, options }, context), { decision: { behavior: 'allow', scope: 'session' } });
    return [events.find(e => e.type === 'permission_request')?.alwaysAsk, result.outcome.optionId];
  };
  for (const title of ['Write', 'Edit']) {
    for (const [name, file] of Object.entries({ ...REFUSED, '工作文件夹外面': OUTSIDE['工作文件夹外面'], '没给路径': undefined })) assert.deepEqual(await kimi(title, file), [true, 'once'], `${title} ${name}`);
    assert.deepEqual(await kimi(title, INSIDE), [undefined, 'always'], title + ' 工作文件夹里');
    assert.deepEqual(await kimi(title, 'docs/notes.md'), [undefined, 'always'], title + ' 相对路径按线程的文件夹算');
  }
});

const PERSONAL = ['AppData/Roaming/npm/claude.cmd', 'AppData/Roaming/Code/User/settings.json', '.npmrc', '.ssh/id_rsa'].map(rel => path.join(home, ...rel.split('/')));
const FACTORY = () => fs.rmSync(path.join(dataRootDir, 'config.json'), { force: true });

test('[D] 清单里列着整个用户目录或别的工作区:线程文件夹外面的照样每次都问,里面的照旧', async () => {
  const other = path.join(home, 'other', 'src', 'index.js');
  try {
    for (const setUp of [FACTORY, () => saveConfig({ workspaces: [{ path: ws }, { path: path.join(home, 'other') }] })]) {
      setUp();
      const config = await I.readConfig(), session = { id: 'sess_native', cwd: ws };
      const native = (tool, args) => I.nativeWriteAlwaysAsks(tool, args, { session, config, workingDir: ws });
      for (const file of [...PERSONAL, other]) {
        const { event, row } = await claude('Write', file);
        assert.deepEqual([event?.tier, event?.alwaysAsk, row?.alwaysAsk], ['edit', true, true], file);
        for (const [tool, args] of [['file_write', { path: file }], ['file_edit', { path: file }], ['file_delete', { paths: [INSIDE, file] }], ['file_move', { from: INSIDE, to: file }], ['file_move', { from: file, to: INSIDE }],
          ['file_copy', { items: [{ from: INSIDE, to: file }] }], ['http_download', { url: 'https://example.com/a', dest: file }], ['archive_zip', { paths: [INSIDE], dest: file }], ['archive_unzip', { src: INSIDE, destDir: path.dirname(file) }]]) {
          assert.equal(await native(tool, args), true, tool + ' ' + file);
        }
      }
      assert.equal((await claude('Write', INSIDE)).event?.alwaysAsk, undefined);
      for (const [tool, args] of [['file_write', { path: INSIDE }], ['file_write', { path: 'docs/notes.md' }], ['file_move', { from: INSIDE, to: 'b.md' }], ['file_copy', { from: other, to: INSIDE }], ['http_download', { url: 'https://example.com/a', dest: 'a.bin' }],
        ['archive_unzip', { src: other, list: true }], ['hyperlink_select', { path: other }]]) assert.equal(await native(tool, args), false, tool + ' ' + JSON.stringify(args));
    }
  } finally { saveConfig(); }
});

test('[D] 线程就开在用户目录里:普通文件算里面,AppData 与点开头的每次都问', async () => {
  try {
    FACTORY();
    const config = await I.readConfig(), ctx = { session: { id: 'sess_native', cwd: home }, config, workingDir: home };
    for (const file of PERSONAL) {
      assert.equal((await claude('Write', file, home)).event?.alwaysAsk, true, file);
      assert.equal(await I.nativeWriteAlwaysAsks('file_write', { path: file }, ctx), true, file);
    }
    assert.equal((await claude('Write', path.join(home, 'notes.md'), home)).event?.alwaysAsk, undefined);
    assert.equal(await I.nativeWriteAlwaysAsks('file_write', { path: 'notes.md' }, ctx), false);
  } finally { saveConfig(); }
});

test('[D] Git Bash 的写法 /c/… 按 C:\\… 看', { skip: process.platform !== 'win32' }, async () => {
  const posix = p => '/' + p[0].toLowerCase() + p.slice(2).replaceAll('\\', '/');
  assert.equal((await claude('Write', posix(INSIDE))).event?.alwaysAsk, undefined);
  assert.equal((await claude('Write', posix(OUTSIDE['工作文件夹外面']))).event?.alwaysAsk, true);
  assert.equal((await claude('Write', posix(path.join(home, '.gitconfig')))).event, undefined, '家目录里的登录配置当场拒');
});

test('[E] 自己项目里的 CI / 钩子 / IDE 任务:照问、每次都问;别处的与别的自动执行文件照旧拒', async () => {
  const RUN = ['.github/workflows/ci.yml', '.husky/pre-commit', '.githooks/pre-push', '.git/hooks/pre-commit', '.vscode/launch.json', '.vscode/tasks.json', '.gitlab-ci.yml', 'Jenkinsfile'];
  for (const rel of RUN) {
    const file = path.join(ws, ...rel.split('/'));
    for (const mode of ['default', 'acceptEdits', 'auto']) {
      const { event, row } = await claude('Edit', file, ws, mode);
      assert.deepEqual([event?.tier, event?.alwaysAsk, row?.alwaysAsk], ['edit', true, true], mode + ' ' + rel);
    }
    const away = await claude('Edit', path.join(home, 'other', ...rel.split('/')));
    assert.deepEqual([away.event, reply(away.result).behavior], [undefined, 'deny'], '别的文件夹里的 ' + rel);
  }
  for (const [file, cwd] of [[path.join(ws, '.git', 'config'), ws], [path.join(ws, '.mcp.json'), ws], [path.join(ws, '.github', 'workflows', '.mcp.json'), ws], [path.join(home, '.vscode', 'tasks.json'), home], [REFUSED['启动文件夹'], home], [path.join(home, '.gitconfig'), home]]) {
    const { event, result } = await claude('Write', file, cwd);
    assert.deepEqual([event, reply(result).behavior], [undefined, 'deny'], file);
  }
});
