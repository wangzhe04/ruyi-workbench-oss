'use strict';
// 会话 v2 正文文件缺席、而头声明它 0 行 = 空正文,不是损坏。修前 loadSession 把它当「正文丢了」,整条会话连头带正文
// 改名 .corrupt,线程从侧栏消失。来由:Claude Code / Kimi Code 线程的 provider 正文永远是 0 字节文件,复制/备份/同步工具
// 常跳过 0 字节文件 —— 从这样的备份恢复回来,这类线程一装载就被隔离。真源码(loadServerInternals)、临时 HOME、真读盘真写盘。
//   [M1] provider 正文缺席 + providerHistoryCount=0:装载拿到原消息,不改名 .corrupt、侧栏仍在、读不顺手造文件;增量取视图
//        (不读 provider 正文)同样可用;状态表记为待重写(快路径关掉),下一次 save(哪怕只改标题)走慢路径把缺席的文件重建,
//        之后的 append 回到快路径,再读一致。
//   [M2] 只有「头声明 0 行」能这样宽免:两份正文都缺席的空线程照样装载、追加后两个文件都回来;providerHistoryCount>0 而
//        provider 正文缺席的会话照旧判坏隔离(头与正文都 .corrupt)。
//   [M3] 重建走的慢路径若崩溃于「正文已重写、头未提交」之间(以头写失败模拟):缺席一侧补的空快照让 .prevbody 成对,
//        收缩型重写回滚到崩溃前的一致态,而不是被判成已提交数据丢失。
//   [M4] 加密正文(Windows DPAPI):缺席的 provider 正文同样按空读;重建时两个正文都从序号 0 起逐行封装,追加接着序号走,再读一致。
//   [M5] 空快照只补给【已提交的头声明 0 行】的缺席正文:头声明 provider 有行而文件在运行中被外部删掉、慢路径又崩溃于头提交
//        之前时,不补空快照(否则恢复出「0 行 vs 头声明 N 行」,整条会话被隔离),照旧按头计数截掉未提交尾巴,已提交的行留下。
// 反向验证:RUYI_TEST_SERVER_JS=<修前 server.js> node --test dev-harness/unit/session-missing-empty-body.test.js → M1–M4 红
// (M5 是本修法自身的回归锁:修前代码从不补空快照,它在修前绿;去掉「读已提交头、只在计数为 0 时补」那道判据它就红)。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-missing-body-'));
process.env.RUYI_HOME = HOME_DIR;
process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME_DIR;
process.on('exit', () => { try { fs.rmSync(HOME_DIR, { recursive: true, force: true }); } catch { /* best-effort */ } });

const { loadServerInternals } = require('../lib/server-internals');
const api = loadServerInternals(['createSession', 'saveSession', 'loadSession', 'listSessions', 'sessionBodyPaths', 'sessionPath',
  'sessionBodyState', 'dropSessionBodyState', 'SESSION_LOAD_OMIT_PROVIDER', 'readConfig', 'writeConfig', 'workDataKeys'], { withEval: true });

const message = (content, role = 'user', turnSeq = 1) => ({ role, content, createdAt: new Date().toISOString(), turnSeq });
const contents = rows => rows.map(row => row.content);
const fileLines = file => fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
const corruptLeft = id => [api.sessionPath(id), api.sessionBodyPaths(id).messages, api.sessionBodyPaths(id).provider]
  .filter(file => fs.existsSync(file + '.corrupt'));
// 「从备份恢复后重启」:盘上少了那个 0 字节文件,进程里也没有这条会话的正文状态。
function restoreWithoutBody(id, kind) {
  fs.unlinkSync(api.sessionBodyPaths(id)[kind]);
  api.dropSessionBodyState(id);
}
async function cliThread(title, texts) {
  const session = await api.createSession({ title, cwd: HOME_DIR });
  texts.forEach((text, i) => session.messages.push(message(text, i % 2 ? 'assistant' : 'user')));
  await api.saveSession(session);
  assert.equal(fs.statSync(api.sessionBodyPaths(session.id).provider).size, 0, '前提:CLI 线程的 provider 正文是 0 字节文件');
  return session;
}

test('[M1] provider 正文缺席而头声明 0 行:照常装载,下一次 save 重建文件,之后追加一致', async () => {
  const session = await cliThread('cli-thread', ['问一', '答一']);
  const bp = api.sessionBodyPaths(session.id);
  restoreWithoutBody(session.id, 'provider');

  const loaded = await api.loadSession(session.id);
  assert.ok(loaded, '缺席的 0 行 provider 正文不该让会话装载失败(修前返回 null 并隔离)');
  assert.deepEqual(contents(loaded.messages), ['问一', '答一']);
  assert.deepEqual(loaded.providerHistory, []);
  assert.deepEqual(corruptLeft(session.id), [], '没有任何文件被改名 .corrupt');
  assert.ok(fs.existsSync(api.sessionPath(session.id)), '头仍在原处');
  assert.equal(fs.existsSync(bp.provider), false, '装载只读:不顺手造文件');
  assert.ok((await api.listSessions()).some(row => row.id === session.id), '侧栏里仍有这条线程');
  assert.equal(api.sessionBodyState.get(session.id).bodiesOk, false, '缺席的正文没有文件戳:状态表记为待重写,快路径关掉');

  const lite = await api.loadSession(session.id, 0, 0, api.SESSION_LOAD_OMIT_PROVIDER);
  assert.ok(lite, '增量取视图(不读 provider 正文)也拿得到会话');
  assert.deepEqual(contents(lite.messages), ['问一', '答一']);

  loaded.title = 'renamed after restore';
  await api.saveSession(loaded);
  assert.equal(fs.existsSync(bp.provider) && fs.statSync(bp.provider).size, 0, '只改标题的 save 也把缺席的 provider 正文重建成 0 字节文件');
  const state = api.sessionBodyState.get(session.id);
  assert.ok(state.bodiesOk && state.prov.stamp && state.msg.stamp, '重建后状态表恢复正常(有文件戳,快路径可用)');
  assert.equal(fs.existsSync(bp.messages + '.prevbody') || fs.existsSync(bp.provider + '.prevbody'), false, '头提交后快照已清');

  loaded.messages.push(message('问二', 'user', 2));
  await api.saveSession(loaded);
  assert.deepEqual(fileLines(bp.messages).map(line => JSON.parse(line).content), ['问一', '答一', '问二'], '追加落在原正文之后');
  api.dropSessionBodyState(session.id);
  const again = await api.loadSession(session.id);
  assert.equal(again.title, 'renamed after restore');
  assert.deepEqual(contents(again.messages), ['问一', '答一', '问二']);
  assert.deepEqual(again.providerHistory, []);
});

test('[M2] 只有头声明 0 行才按空读:空线程两份正文都缺席照样装载;声明有行的缺席照旧隔离', async () => {
  const empty = await api.createSession({ title: 'empty-thread', cwd: HOME_DIR });
  await api.saveSession(empty);
  const bpEmpty = api.sessionBodyPaths(empty.id);
  fs.unlinkSync(bpEmpty.messages);
  restoreWithoutBody(empty.id, 'provider');
  const loadedEmpty = await api.loadSession(empty.id);
  assert.ok(loadedEmpty, 'messageCount=0 且 messages 正文缺席:空线程照样装载');
  assert.deepEqual(loadedEmpty.messages, []);
  assert.deepEqual(corruptLeft(empty.id), []);
  loadedEmpty.messages.push(message('第一句'));
  loadedEmpty.providerHistory.push({ role: 'user', content: '第一句' });
  await api.saveSession(loadedEmpty);
  assert.equal(fileLines(bpEmpty.messages).length, 1, 'messages 正文随追加重建');
  assert.equal(fileLines(bpEmpty.provider).length, 1, 'provider 正文随追加重建');
  api.dropSessionBodyState(empty.id);
  const reread = await api.loadSession(empty.id);
  assert.deepEqual(contents(reread.messages), ['第一句']);
  assert.deepEqual(contents(reread.providerHistory), ['第一句']);

  // 头声明 provider 有 1 行而文件缺席 = 给模型看的历史真丢了;说过的话都在,会话照样打开,历史由下一回合从会话里补齐
  // (见 session-short-tail.test.js)。修前头与正文一起隔离,整条会话从列表里消失。
  const engine = await api.createSession({ title: 'engine-thread', cwd: HOME_DIR });
  engine.messages.push(message('问'));
  engine.providerHistory.push({ role: 'user', content: '问' });
  await api.saveSession(engine);
  restoreWithoutBody(engine.id, 'provider');
  const kept = await api.loadSession(engine.id);
  assert.deepEqual([contents(kept.messages), kept.providerHistory], [['问'], []]);
  assert.deepEqual(corruptLeft(engine.id), [], '没有任何文件被收到一边');

  // 说过的话那一份缺席:没有东西可留,与修前同一处理(无 v1bak → 头与剩下的正文一起隔离)。
  const lost = await api.createSession({ title: 'words-gone', cwd: HOME_DIR });
  lost.messages.push(message('问'));
  await api.saveSession(lost);
  restoreWithoutBody(lost.id, 'messages');
  assert.equal(await api.loadSession(lost.id), null, '声明有行的正文缺席仍判坏');
  assert.ok(fs.existsSync(api.sessionPath(lost.id) + '.corrupt'), '头隔离成 .corrupt(留取证)');
});

test('[M3] 重建走的慢路径崩溃于头提交之前:空快照让 .prevbody 成对,收缩型重写回滚到崩溃前', async () => {
  const session = await cliThread('cli-crash', ['一', '二', '三']);
  const bp = api.sessionBodyPaths(session.id);
  restoreWithoutBody(session.id, 'provider');
  const loaded = await api.loadSession(session.id);
  assert.ok(loaded, '前提:缺席的 0 行 provider 正文能装载');

  loaded.messages.pop();   // 收缩型重写(归档/撤回一类):正文先重写、头后提交
  globalThis.__ruyiRealWriteSessionHead = api.__eval('writeSessionHead');
  api.__eval('writeSessionHead = async () => { throw Object.assign(new Error("simulated crash before head commit"), { code: "ESIMCRASH" }); }');
  try {
    await assert.rejects(api.saveSession(loaded, { shrinkBody: true }), /simulated crash/);
  } finally {
    api.__eval('writeSessionHead = globalThis.__ruyiRealWriteSessionHead');
    delete globalThis.__ruyiRealWriteSessionHead;
  }
  assert.equal(fileLines(bp.messages).length, 2, '前提:正文已按收缩后的样子重写,头仍是旧的 3 行');
  assert.ok(fs.existsSync(bp.messages + '.prevbody'), 'messages 快照在');
  assert.ok(fs.existsSync(bp.provider + '.prevbody'), '缺席的 provider 正文补了一份空快照,与 messages 快照成对');
  assert.equal(fs.statSync(bp.provider + '.prevbody').size, 0);

  api.dropSessionBodyState(session.id);   // 崩溃后重启
  const recovered = await api.loadSession(session.id);
  assert.ok(recovered, '快照成对 → 恢复,而不是判成已提交数据丢失并隔离');
  assert.deepEqual(contents(recovered.messages), ['一', '二', '三'], '回到崩溃前一致态');
  assert.deepEqual(recovered.providerHistory, []);
  assert.deepEqual(corruptLeft(session.id), []);
  assert.equal(fs.existsSync(bp.messages + '.prevbody') || fs.existsSync(bp.provider + '.prevbody'), false, '恢复后快照不留');
});

test('[M5] 头声明有行的正文在运行中被删、慢路径崩溃于头提交前:不补空快照,已提交的行按头计数留下', async () => {
  const session = await api.createSession({ title: 'engine-vanished', cwd: HOME_DIR });
  session.messages.push(message('m1'), message('m2', 'assistant'));
  session.providerHistory.push({ role: 'user', content: 'p1' }, { role: 'assistant', content: 'p2' });
  await api.saveSession(session);
  const bp = api.sessionBodyPaths(session.id);
  assert.equal(fileLines(bp.provider).length, 2, '前提:provider 正文有 2 行已提交');
  fs.unlinkSync(bp.provider);               // 外部工具在运行中删掉了【有内容】的 provider 正文
  api.dropSessionBodyState(session.id);     // 状态表被淘汰 → 下一次 save 走慢路径

  session.messages.push(message('m3', 'user', 2));
  session.providerHistory.push({ role: 'user', content: 'p3' });
  globalThis.__ruyiRealWriteSessionHead = api.__eval('writeSessionHead');
  api.__eval('writeSessionHead = async () => { throw Object.assign(new Error("simulated crash before head commit"), { code: "ESIMCRASH" }); }');
  try {
    await assert.rejects(api.saveSession(session), /simulated crash/);
  } finally {
    api.__eval('writeSessionHead = globalThis.__ruyiRealWriteSessionHead');
    delete globalThis.__ruyiRealWriteSessionHead;
  }
  assert.ok(fs.existsSync(bp.messages + '.prevbody'), '前提:在场的 messages 正文照常拍了快照');
  assert.equal(fs.existsSync(bp.provider + '.prevbody'), false,
    '头声明 provider 有 2 行:缺席的不是空正文,不补空快照(补了会把恢复变成「0 行 vs 头声明 2 行」)');

  api.dropSessionBodyState(session.id);     // 崩溃后重启
  const recovered = await api.loadSession(session.id);
  assert.ok(recovered, '不该被判成已提交数据丢失而隔离');
  assert.deepEqual(contents(recovered.messages), ['m1', 'm2'], '按头计数截掉未提交尾巴');
  assert.deepEqual(contents(recovered.providerHistory), ['p1', 'p2'], '慢路径整份重写回去的已提交行原样留下');
  assert.deepEqual(corruptLeft(session.id), []);
  assert.equal(fs.existsSync(bp.messages + '.prevbody') || fs.existsSync(bp.provider + '.prevbody'), false, '读后快照不留');
});

if (process.platform !== 'win32') {
  test('[M4] 加密正文需要 DPAPI', { skip: 'Windows DPAPI only' }, () => {});
} else {
  test('[M4] 加密正文:缺席的 0 行 provider 正文按空读,重建与追加的序号都对', async () => {
    const config = await api.readConfig();
    config.workDataEncryptionV1 = true;
    await api.writeConfig(config);
    await api.workDataKeys.ensure();
    const session = await cliThread('cli-sealed', ['密一', '密二']);
    const bp = api.sessionBodyPaths(session.id);
    assert.ok(fileLines(bp.messages).every(line => JSON.parse(line).w === 2), '前提:messages 正文是封装记录');
    restoreWithoutBody(session.id, 'provider');

    const loaded = await api.loadSession(session.id);
    assert.ok(loaded, '加密档同样按空读,不隔离');
    assert.deepEqual(contents(loaded.messages), ['密一', '密二']);
    assert.deepEqual(corruptLeft(session.id), []);

    loaded.messages.push(message('密三', 'user', 2));
    loaded.providerHistory.push({ role: 'user', content: '密三' });
    await api.saveSession(loaded);   // 慢路径:两个正文都从序号 0 起重封
    loaded.messages.push(message('密四', 'assistant', 2));
    loaded.providerHistory.push({ role: 'assistant', content: '密四' });
    await api.saveSession(loaded);   // 快路径:序号接着走
    for (const file of [bp.messages, bp.provider]) {
      const text = fs.readFileSync(file, 'utf8');
      assert.ok(fileLines(file).every(line => JSON.parse(line).w === 2), path.win32.basename(file) + ' 每行都是封装记录');
      assert.equal(text.includes('密'), false, path.win32.basename(file) + ' 不留明文');
    }
    api.dropSessionBodyState(session.id);
    const again = await api.loadSession(session.id);
    assert.deepEqual(contents(again.messages), ['密一', '密二', '密三', '密四']);
    assert.deepEqual(contents(again.providerHistory), ['密三', '密四']);
  });
}
