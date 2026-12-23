'use strict';
// 3.1 发布前复核(a0541aa9 媒体生成复核 #3):新的付费生成提交(media_generate 不带 taskId)管家不代批。
// 修前:智能自动档的原生闸门对它问人(07 nativeToolGate),可 stewardMayAct('auto','permission') 让管家替用户放行待决,
// 而 13l steward_decide 的各道闸(永久豁免正则 / 外发 / 载荷 / 内网)一道都咬不住它 —— 管家能替用户批掉一次计费。
// 现在判据只住 06i stewardPaidSubmissionReason,07 与 13l 同读:
//   [S] 放行类在任何档位(auto / bypass)一律 propose_required(blockedBy:'paid_generation',人话里说清会计费);MCP 前缀形态同样拦;
//       拒绝类照常可以;带 taskId 的续取不受这道闸影响;
//   [G] 原生闸门:智能自动档问人(含 MCP 前缀名),续取放行,全自动档照旧;子代理拒绝文案说得出「付费生成」。
// 真源码、临时 HOME、零外网。反向验证:RUYI_TEST_SERVER_JS=<修前 server.js> node --test 本文件 → [S] 与 [G] 的前缀名一项红。
require('../lib/self-isolate-home.js');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-paid-'));
const data = path.join(root, 'data'), ws = path.join(root, 'ws');
for (const dir of [data, ws, path.join(data, 'sessions')]) fs.mkdirSync(dir, { recursive: true });
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = data;
after(() => fs.rmSync(root, { recursive: true, force: true }));

const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['toolCall', 'nativeToolGate', 'stewardAutoAskReason', 'MCP_TOOLS']);

fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
  configSchema: 14, defaultWorkspace: ws, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, killPortOnStart: false,
  permissionMode: 'default', providers: [], activeProvider: '', stewardEnabledV1: true, stewardPollMs: 120000,
  stewardMaxTurnsPerHour: 500, stewardGlobalMaxTurnsPerHour: 500, stewardExemptDelegationV1: true,
}, null, 2));
function craftThread(id, permissionMode) {
  const now = new Date().toISOString(), dir = path.join(data, 'sessions');
  fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({
    id, schemaVersion: 3, storageVersion: 2, turnSeq: 2, title: '线程 ' + id, summary: '在等你', pinned: false, cwd: ws, createdAt: now, updatedAt: now,
    claudeSessionId: null, attachments: [], messageCount: 0, providerHistoryCount: 0, mission: null, missionId: id, kind: 'mission', permissionMode,
  }, null, 2));
  fs.writeFileSync(path.join(dir, id + '.messages.ndjson'), '');
  fs.writeFileSync(path.join(dir, id + '.provider.ndjson'), '');
}
function putPermission(sessionId, id, toolName, input) {
  fs.appendFileSync(path.join(data, 'sessions', sessionId + '.interventions.ndjson'), JSON.stringify({
    id, type: 'permission', sessionId, status: 'pending', requestedAt: new Date().toISOString(), interventionVersion: 1, toolName, tier: 'exec', input,
  }) + '\n');
}
const stewardCtx = turnSeq => ({ session: { id: 'steward', kind: 'steward', providerHistory: [], turnSeq } });
const brief = r => JSON.stringify(r && { ok: r.ok, error: r.error, reason: r.reason, blockedBy: r.blockedBy });
const paid = { kind: 'image', dest: 'refs/cube.png', prompt: 'teal cube' };

test('[S] steward_decide:新的付费生成在 auto / bypass 线程都交回用户;拒绝与续取不受这道闸影响', async () => {
  let seq = 10;
  for (const mode of ['auto', 'bypass']) {
    const sid = 'paid_' + mode;
    craftThread(sid, mode);
    putPermission(sid, 'iv_new', 'media_generate', paid);
    putPermission(sid, 'iv_mcp', 'mcp__ruyi-workbench__media_generate', { ...paid, kind: 'speech', dest: 'line.mp3' });
    putPermission(sid, 'iv_resume', 'media_generate', { kind: 'video', dest: 'refs/walk.mp4', taskId: 'job-1' });
    const decide = (interventionId, action = 'allow') => I.toolCall('steward_decide', { missionId: sid, interventionId, action, riskNote: 'user asked for it' }, stewardCtx(seq++));
    for (const id of ['iv_new', 'iv_mcp']) {
      const r = await decide(id);
      assert.ok(r && r.ok === false && r.error === 'propose_required' && r.blockedBy === 'paid_generation' && r.reason === 'paid_generation' && r.delegable === false,
        `${mode} ${id}:${brief(r)}`);
      assert.match(String(r.message || ''), /付费生成.*必须由用户在线程里亲自决定/, `${mode} ${id} 人话说清缘由`);
    }
    const resume = await decide('iv_resume');
    assert.ok(!(resume && resume.blockedBy === 'paid_generation'), `${mode} 续取不受付费闸影响:${brief(resume)}`);
    const deny = await decide('iv_new', 'deny');
    assert.ok(!(deny && deny.blockedBy === 'paid_generation'), `${mode} 拒绝类照常可以:${brief(deny)}`);
  }
});

test('[G] 原生闸门与子代理文案同读一个判据', () => {
  for (const name of ['media_generate', 'mcp__ruyi-workbench__media_generate']) {
    for (const mode of ['auto', 'acceptEdits', 'default']) assert.equal(I.nativeToolGate(mode, 'exec', name, paid), 'ask', `${mode} ${name}`);
    assert.equal(I.nativeToolGate('bypass', 'exec', name, paid), 'allow', `全自动档照旧 ${name}`);
  }
  assert.equal(I.nativeToolGate('auto', 'exec', 'media_generate', { kind: 'video', dest: 'refs/walk.mp4', taskId: 'job-1' }), 'allow', '续取不计费,智能自动照旧放行');
  assert.equal(I.nativeToolGate('auto', 'exec', 'media_generate', { ...paid, taskId: '' }), 'ask', '空 taskId 不算续取');
  assert.match(I.stewardAutoAskReason('media_generate', paid), /付费生成/);
  assert.doesNotMatch(I.stewardAutoAskReason('media_generate', { kind: 'video', dest: 'a.mp4', taskId: 'job-1' }), /付费生成/);
  // The steward learns the rule up front instead of discovering it through a refused call.
  const decide = I.MCP_TOOLS.find(t => t.name === 'steward_decide');
  assert.match(decide.description, /media_generate 不带 taskId[^。]*paid_generation/);
});
