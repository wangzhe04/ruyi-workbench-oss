// Unit(3.1 走查复核 #1):智能自动 / 改文件不问下,原生 file_delete 不删【超过检查点上限、删了撤不回】的文件。
//
// 缺陷:07 nativeToolGate 在 auto / acceptEdits 档对 edit 档工具(file_delete 在内)直接放行,凭的是「文件改动可一键撤销」;
// 可文件超过 5MB(JOURNAL_MAX_BEFORE_BYTES)时检查点只记一条 skipped(F10),fsp.unlink 照跑 —— 60MB 的录音被删,
// 不问、也撤不回,与向导「删数据……仍会停下来问你」「文件改动可回滚」两句承诺都不符。
// 修法(12 fileDeleteUnaskedMode / fileDeleteNotUndoableRefusal):这两档下超限文件一律不删(批量整批不动),回 delete_not_undoable
// 与指路;其余档位(每步都问已经问过用户、bypass 是用户放开的)保持 F10 原样。档位取法宁严勿松,下面逐条钉着。
//
// 反向验证:RUYI_TEST_SERVER_JS=<修前 server.js> node --test 本文件 → auto / acceptEdits / 批量几条红(修前照删)。
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { describe, it, after } = require('node:test');
const { fixtureChildEnv } = require('../lib/fixture-home');

// 家目录与两个 AppData 一起换成临时的(fixture-home 同一套映射),数据目录放在临时家里。
const { env: fixtureEnv, home } = fixtureChildEnv({ perTest: true });
for (const key of ['USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA']) process.env[key] = fixtureEnv[key];
const dataRoot = path.join(home, '.ruyi-workbench');
fs.mkdirSync(dataRoot, { recursive: true });
process.env.RUYI_HOME = dataRoot;
process.env.WIN_CLAUDE_WORKBENCH_HOME = dataRoot;
const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['toolCall', 'sessionPermissionModeOverrides', 'JOURNAL_MAX_BEFORE_BYTES', 'fileDeleteUnaskedMode', 'activeChildren'], { withEval: true });
after(() => { try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* best-effort */ } });

const BIG = I.JOURNAL_MAX_BEFORE_BYTES + 1024 * 1024;   // 比检查点上限多 1MB
let seq = 0;
function freshWs() {
  const ws = path.join(home, 'proj' + (++seq));
  fs.mkdirSync(ws, { recursive: true });
  return ws;
}
const bigFile = (ws, name = 'meeting-recording.mp4') => { const f = path.join(ws, name); fs.writeFileSync(f, Buffer.alloc(BIG, 'z')); return f; };
const smallFile = (ws, name = 'notes.md') => { const f = path.join(ws, name); fs.writeFileSync(f, 'keep me'); return f; };
// 与主回合同形的 ctx:config 是回合快照(permissionMode 已按 请求级 > 会话级 > 全局 解析好)。
const ctxOf = (ws, sessionId, config, extra) => ({ sessionId, turnSeq: 1, workingDir: ws, session: { id: sessionId, cwd: ws }, config, ...(extra || {}) });
const del = (args, ws, sessionId, config, extra) => I.toolCall('file_delete', args, ctxOf(ws, sessionId, config, extra));
const journalOf = sid => { try { return JSON.parse(fs.readFileSync(path.join(dataRoot, 'checkpoints', sid, 'index.json'), 'utf8')); } catch { return []; } };

describe('3.1 复核 #1:智能自动 / 改文件不问下不删撤不回的文件', () => {
  for (const mode of ['auto', 'acceptEdits']) {
    it(`${mode}:单个超限文件 → delete_not_undoable,文件原样保留,不记检查点;不超限的照常删且可撤销`, async () => {
      const ws = freshWs();
      const f = bigFile(ws);
      const sid = 'sess_nu_single_' + mode;
      const r = await del({ path: 'meeting-recording.mp4' }, ws, sid, { permissionMode: mode });
      assert.equal(r.ok, false, JSON.stringify(r));
      assert.equal(r.code, 'delete_not_undoable');
      assert.equal(r.permissionMode, mode);
      assert.equal(r.path, f);
      assert.equal(r.sizeBytes, BIG);
      assert.match(r.error, /撤销/);
      assert.match(r.hint, /Remove-Item -LiteralPath/, '指路:改用会先停下来问的删除命令');
      assert.ok(fs.existsSync(f), '文件必须还在');
      assert.equal(fs.statSync(f).size, BIG);
      assert.deepEqual(journalOf(sid), [], '拒绝时不留检查点条目');
      const s = smallFile(ws);
      const ok = await del({ path: s }, ws, sid, { permissionMode: mode });
      assert.equal(ok.ok, true, JSON.stringify(ok));
      assert.equal(ok.checkpointWarn, undefined);
      assert.equal(fs.existsSync(s), false);
      assert.equal(journalOf(sid).filter(e => e.op === 'delete' && !e.skipped).length, 1, '不超限的照旧存检查点(可一键撤销)');
    });
  }
  for (const mode of ['default', 'bypass']) {
    it(`${mode}:F10 原样 —— 超限文件照删,如实披露没有检查点`, async () => {
      const ws = freshWs();
      const f = bigFile(ws);
      const r = await del({ path: f }, ws, 'sess_nu_f10_' + mode, { permissionMode: mode });
      assert.equal(r.ok, true, JSON.stringify(r));
      assert.ok(r.checkpointWarn);
      assert.equal(fs.existsSync(f), false);
    });
  }
  it('批量(文件夹 recursive / paths[]):有一个超限就整批不动,小文件也不删(不留半截)', async () => {
    const ws = freshWs();
    const dir = path.join(ws, 'dist');
    fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
    const s1 = smallFile(dir, 'a.txt');
    const s2 = smallFile(path.join(dir, 'sub'), 'b.txt');
    const b = bigFile(path.join(dir, 'sub'), 'bundle.bin');
    const sid = 'sess_nu_batch';
    const r = await del({ path: 'dist', recursive: true }, ws, sid, { permissionMode: 'auto' });
    assert.equal(r.ok, false, JSON.stringify(r));
    assert.equal(r.code, 'delete_not_undoable');
    assert.equal(r.partial, false);
    assert.deepEqual(r.files, [{ path: b, sizeBytes: BIG }]);
    assert.match(r.error, /整批/);
    for (const f of [s1, s2, b]) assert.ok(fs.existsSync(f), f + ' 必须还在');
    assert.deepEqual(journalOf(sid), []);
    const p = await del({ paths: [s1, b] }, ws, sid, { permissionMode: 'acceptEdits' });
    assert.equal(p.code, 'delete_not_undoable', JSON.stringify(p));
    assert.ok(fs.existsSync(s1) && fs.existsSync(b));
    // 每步都问:问过用户了,整批照删(超限那个如实标 checkpointWarn)。
    const d = await del({ path: dir, recursive: true }, ws, 'sess_nu_batch_default', { permissionMode: 'default' });
    assert.equal(d.ok, true, JSON.stringify(d));
    assert.match(d.checkpointWarn, /不可一键撤销/);
    assert.deepEqual(d.notUndoable, [path.join('dist', 'sub', 'bundle.bin')], '说得出是哪一个');
    assert.equal(fs.existsSync(dir), false);
  });
  it('档位取法(宁严勿松):子代理注入的 effectivePermissionMode 优先;会话级中途改档也算一票;请求级不被接管;ctx 没档按盘上配置', async () => {
    const ws = freshWs();
    // 子代理(08):effectivePermissionMode 就是它闸门用的档 —— 'default' 表示问过用户,哪怕父回合快照是 auto。
    let f = bigFile(ws, 'a.bin');
    let r = await del({ path: f }, ws, 'sess_nu_eff1', { permissionMode: 'auto' }, { effectivePermissionMode: 'default' });
    assert.equal(r.ok, true, JSON.stringify(r));
    f = bigFile(ws, 'b.bin');
    r = await del({ path: f }, ws, 'sess_nu_eff2', { permissionMode: 'default' }, { effectivePermissionMode: 'auto' });
    assert.equal(r.code, 'delete_not_undoable', JSON.stringify(r));
    assert.ok(fs.existsSync(f));
    // 主回合:回合开始时是每步都问,中途在线程 chip 上切到智能自动(12e gateWithLiveMode 已按 auto 放行)→ 拒。
    I.sessionPermissionModeOverrides.set('sess_nu_live', 'auto');
    try {
      r = await del({ path: f }, ws, 'sess_nu_live', { permissionMode: 'default' });
      assert.equal(r.code, 'delete_not_undoable', JSON.stringify(r));
      assert.ok(fs.existsSync(f));
      // 请求级档位(定时任务 / 交办卡)不被会话级改动接管(12e effectivePermissionModeNow 同口径)→ 按快照的每步都问,照删。
      r = await del({ path: f }, ws, 'sess_nu_live', { permissionMode: 'default', permissionModeFromRequest: true });
      assert.equal(r.ok, true, JSON.stringify(r));
    } finally { I.sessionPermissionModeOverrides.delete('sess_nu_live'); }
    // ctx 里的 config 没带档(一次性 MCP 子进程那类)→ 按盘上配置解析;新装默认就是智能自动 → 拒。
    f = bigFile(ws, 'c.bin');
    r = await del({ path: f }, ws, 'sess_nu_disk', {});
    assert.equal(r.code, 'delete_not_undoable', JSON.stringify(r));
    assert.equal(r.permissionMode, 'auto');
    assert.ok(fs.existsSync(f));
  });
  // 复核第二轮:Claude / Kimi CLI 经内部 MCP 中继(13af)调 file_delete 时,ctx.config 是 readConfig() 读出来的【全局】配置、不是回合快照。
  // 修前拿它的 permissionMode 当第一票:线程设成智能自动、全局是每步都问 → 不拒(只靠 CLI 自己);全局智能自动、线程每步都问 → CLI 问过用户、
  // 用户批了,这里又按「智能自动」拒。中继的 ctx 由 13af 登记(InternalMcpHooks.isContext);这里把它换成认一个测试标记,只测档位取法本身。
  it('CLI 中继:按这条线程活回合实际跑的那一档(CLI 登记表的 permissionMode;Kimi 没有就按会话头 + 全局),不按中继读到的全局配置', async () => {
    I.__eval('globalThis.__ruyiRelayIsContext = InternalMcpHooks.isContext; InternalMcpHooks.isContext = ctx => !!(ctx && ctx.__relayTest === true) || globalThis.__ruyiRelayIsContext(ctx)');
    const relayCtx = (sessionId, globalMode, head) => ({ __relayTest: true, config: { permissionMode: globalMode }, session: { id: sessionId, ...(head ? { permissionMode: head } : {}) }, sessionId });
    try {
      // (a) 全局每步都问、线程(Claude CLI 起回合时解析出的档)智能自动 → 拒。
      I.activeChildren.set('sess_relay_a', { kind: 'claude', permissionMode: 'auto' });
      assert.equal(await I.fileDeleteUnaskedMode(relayCtx('sess_relay_a', 'default', 'auto')), 'auto');
      // (b) 全局智能自动、线程每步都问 → CLI 已经问过用户,不拒。
      I.activeChildren.set('sess_relay_b', { kind: 'claude', permissionMode: 'default' });
      assert.equal(await I.fileDeleteUnaskedMode(relayCtx('sess_relay_b', 'auto', 'default')), '');
      // Kimi 的登记表上没有档位 → 按会话头 + 全局解析(会话头优先)。
      I.activeChildren.set('sess_relay_k1', { kind: 'kimi-acp' });
      assert.equal(await I.fileDeleteUnaskedMode(relayCtx('sess_relay_k1', 'default', 'auto')), 'auto');
      I.activeChildren.set('sess_relay_k2', { kind: 'kimi-acp' });
      assert.equal(await I.fileDeleteUnaskedMode(relayCtx('sess_relay_k2', 'auto', 'default')), '');
      // 中继但这条线程此刻没有活回合 → 同样按会话头 + 全局。
      assert.equal(await I.fileDeleteUnaskedMode(relayCtx('sess_relay_none', 'default', 'auto')), 'auto');
      assert.equal(await I.fileDeleteUnaskedMode(relayCtx('sess_relay_none2', 'auto', 'default')), '');
      // 回合中途在线程 chip 上改成智能自动(会话级覆盖)照样算一票。
      I.sessionPermissionModeOverrides.set('sess_relay_b', 'auto');
      assert.equal(await I.fileDeleteUnaskedMode(relayCtx('sess_relay_b', 'auto', 'default')), 'auto');
      // 不是中继的 ctx(主回合快照 / MCP 消费端按全局配置的闸门)照旧算 config 那一票;活回合那一票只会更严。
      assert.equal(await I.fileDeleteUnaskedMode({ config: { permissionMode: 'auto' }, session: { id: 'sess_relay_b2' }, sessionId: 'sess_relay_b2' }), 'auto');
      I.activeChildren.set('sess_main_live', { kind: 'openai', effectivePermissionMode: () => 'auto' });
      assert.equal(await I.fileDeleteUnaskedMode({ config: { permissionMode: 'default' }, session: { id: 'sess_main_live' }, sessionId: 'sess_main_live' }), 'auto');
    } finally {
      for (const id of ['sess_relay_a', 'sess_relay_b', 'sess_relay_k1', 'sess_relay_k2', 'sess_main_live']) I.activeChildren.delete(id);
      I.sessionPermissionModeOverrides.delete('sess_relay_b');
      I.__eval('InternalMcpHooks.isContext = globalThis.__ruyiRelayIsContext; delete globalThis.__ruyiRelayIsContext');
    }
  });
});
