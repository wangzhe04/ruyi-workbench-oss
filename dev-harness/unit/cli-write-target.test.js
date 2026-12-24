// Unit:命令行引擎(Claude Code / Kimi Code)自己写文件、来问权限时,服务端看清这一次写到哪儿(03 cliWriteTarget)。
// 「这条线程里不再问我」只记工具名:对「写 notes.md」点过一次,之后同名的请求都会被页面替人答掉。所以
//   [A] Claude Code:自动执行 / 系统 / 应用内部的位置当场拒,不问;工作文件夹外面的照问,并带上 alwaysAsk(事件与待决清单都带);
//       工作文件夹里的照旧,不带;
//   [B] 「允许工作区外读写」、全局的智能自动,都不把「外面」变成「里面」;
//   [C] Kimi Code 的 Write / Edit 同一判据,而且这样的一次点头不会变成 Kimi 自己的「以后都不用问」。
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
const I = loadServerInternals(['cliPermissionService', 'handleKimiAcpPermissionRequest', 'pendingPermissions', 'pendingInterventionItem', 'activeChildren']);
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
async function claude(toolName, target, cwd = ws) {
  const sid = 'sess_cli_write', events = [], reg = { session: { id: sid, cwd }, permissionMode: 'default', onEvent: e => events.push(e) };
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
