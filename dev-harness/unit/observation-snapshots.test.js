'use strict';
// 压缩前的原文归谁(3.3 片 4 之后):「这条会话自己的快照有哪几份」只记在进程内存里;3.1 只给加密数据写过的
// checkpoints/<会话>/observation-owners-v1.json 不再写也不再读,留在盘上的旧文件不碰。真 server.js(loadServerInternals)、
// 临时数据目录、明文数据;只有 Windows 的保护换成假的(不起 PowerShell,Linux 上同样能跑)。
//   [S1] 自动压缩 / 超限强压之后,同一回合里还没落盘过的原文搜得到、原样读得回,盘上没有登记文件
//   [S2] 重启后:按词搜不到快照(没有登记),但写在压缩后历史里的那条引用照样打开原文
//   [S3] 旧登记文件(转换后的明文 / 整份密文)在那里:不读、不改、不去要钥匙,搜索照常
//   [S4] 只登记核对过的:快照被换过、回合号超过已提交的、历史对象已不是会话手上那份,一律不登记;别的会话、撤回之后都用不了
//   [S5] journalReadHistory 的两个上限(解开后的字节、压缩文件的字节)照旧;不给上限的老读法不受影响
//   [S6] 还是加密的数据里,旧登记文件不挡检查点目录的清理:不解开它,别的陌生文件照旧拦住
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), zlib = require('node:zlib');
require('../lib/self-isolate-home');

const HOME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-observation-snapshots-'));
Object.assign(process.env, { RUYI_HOME: HOME_DIR, WIN_CLAUDE_WORKBENCH_HOME: HOME_DIR, RUYI_DISABLE_SEMANTIC: '1' });
process.on('exit', () => { try { fs.rmSync(HOME_DIR, { recursive: true, force: true }); } catch { /* best-effort */ } });
fs.writeFileSync(path.join(HOME_DIR, 'config.json'), JSON.stringify({ configSchema: 9, permissionMode: 'bypass', runtimeObservationReducerV1: true, runtimeObservationRecallV1: true, autoImportClaudeCodeMcp: false }));

const { constBlock } = require('../lib/source-slice'), { loadServerInternals } = require('../lib/server-internals');
const wrapping = crypto.createHash('sha256').update('SYNTHETIC_TEST_PROTECTOR_ONLY').digest();
globalThis.__snapshotTestProtector = { supported: () => true, helperMayStillRun: () => false, async run(op, bytes, domain) {
  if (op === 'protect') { const nonce = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', wrapping, nonce); cipher.setAAD(domain); return Buffer.concat([nonce, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]); }
  const open = crypto.createDecipheriv('aes-256-gcm', wrapping, bytes.subarray(0, 12)); open.setAAD(domain); open.setAuthTag(bytes.subarray(-16)); return Buffer.concat([open.update(bytes.subarray(12, -16)), open.final()]);
} };
// 每次调用是一个新的运行时(模块状态互不相通),盘上是同一份数据 = 重启。
const start = () => loadServerInternals(['createSession', 'saveSession', 'loadSession', 'toolCall', 'readConfig', 'maybeAutoCompact', 'runForcedOverflowCompaction', 'writeHistorySnapshot', 'rememberObservationSnapshot', 'observationSnapshotOwners',
  'journalReadHistory', 'journalDir', 'journalRetentionAuthenticate', 'WorkDataStore', 'flushWorkbenchLogs', 'readWorkbenchAudit'], { withEval: true, transform: source => {
  const original = constBlock(source, 'LocalSecretCrypto'); assert.ok(original.startsWith('const LocalSecretCrypto =')); return source.replace(original, () => 'const LocalSecretCrypto = globalThis.__snapshotTestProtector;');
} });
const app = start();
app.__eval('providerSummaryCall = async () => ({ ok: false, error: "synthetic offline" })');
const provider = { id: 'synthetic', contextWindow: 8000, model: 'fixture' };
const REGISTER = 'observation-owners-v1.json';
const files = id => fs.readdirSync(app.journalDir(id)).sort();
const recall = (runtime, session, args) => runtime.toolCall('observation_recall', args, { session, sessionId: session.id, mainTurn: true });
const fromSnapshots = found => found.candidates.filter(row => row.rawRef);
const long = needle => 'x '.repeat(2500) + needle + ' y '.repeat(40000);
// 一条已提交到第 7 回合的会话,手上又多了还没落盘的一段:正是压缩发生的那一刻。
async function live(needle) {
  const session = await app.createSession({ title: 'synthetic ' + needle, cwd: HOME_DIR }); session.turnSeq = 7; session.providerHistory = [{ role: 'user', content: 'original task' }]; await app.saveSession(session);
  session.providerHistory.push({ role: 'assistant', content: '', tool_calls: [{ id: 'tool1', type: 'function', function: { name: 'file_read', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'tool1', content: long(needle) },
    { role: 'assistant', content: 'done' }, { role: 'user', content: 'next' }, { role: 'assistant', content: 'answer' }, { role: 'user', content: 'later' }, { role: 'assistant', content: 'answer' });
  return session;
}
async function compacted(needle) {
  const session = await live(needle), config = { ...await app.readConfig(), autoCompactThreshold: 0.1 };
  assert.equal(await app.maybeAutoCompact(session, provider, '', config, () => {}, 'fixture', [], new AbortController().signal, {}), true, '自动压缩真的发生了');
  return session;
}
const refOf = session => /history:v2:[A-Za-z0-9_.-]+/.exec(JSON.stringify(session.providerHistory))?.[0];

test('[S1] 自动压缩和超限强压之后,没落盘过的原文搜得到、读得回,盘上没有登记文件', async () => {
  const session = await compacted('exact 7324.25 CNY'), found = await recall(app, session, { query: '7324.25' });
  assert.equal(found.ok, true); assert.equal(found.coverage.persistence, 'process-local');
  const hit = fromSnapshots(found).find(row => row.snippet.includes('7324.25')); assert.ok(hit);
  assert.match((await recall(app, session, { rawRef: hit.rawRef, offset: hit.offset, maxChars: 1000 })).content, /7324\.25 CNY/);
  assert.ok(files(session.id).some(name => /^history-7-[a-f0-9]{16}\.json\.gz$/.test(name))); assert.equal(files(session.id).includes(REGISTER), false);

  const forced = await live('forced 8931.75 CNY'), history = forced.providerHistory, config = await app.readConfig();
  const result = await app.runForcedOverflowCompaction({ history, privacyHistoryOwner: forced, scope: 'main', provider, model: 'fixture', config, onEvent: () => {}, beforeTokens: 100000, snapshot: () => app.writeHistorySnapshot(forced.id, forced.turnSeq, history, true) });
  assert.ok(result.level >= 1); assert.ok(fromSnapshots(await recall(app, forced, { query: '8931.75' })).some(row => row.snippet.includes('8931.75'))); assert.equal(files(forced.id).includes(REGISTER), false);
});

test('[S2] 重启后按词搜不到快照,写在历史里的引用照样打开原文', async () => {
  const session = await compacted('after restart 5512.40 CNY'), ref = refOf(session); assert.ok(ref, '压缩后的历史里有一条封好的引用');
  const next = start(), again = await next.loadSession(session.id), found = await recall(next, again, { query: '5512.40' });
  assert.equal(found.ok, true); assert.deepEqual(fromSnapshots(found), []); assert.equal(found.coverage.reason, 'no-owned-snapshots'); assert.equal(found.coverage.persistence, 'process-local');
  assert.equal(refOf(again), ref); const page = await recall(next, again, { rawRef: ref, offset: 4800, maxChars: 1000 }); assert.equal(page.ok, true); assert.match(page.content, /5512\.40 CNY/);
});

test('[S3] 旧登记文件在那里:不读、不改、不去要钥匙', async () => {
  const maker = require('../lib/sealed-data-maker'), keys = app.WorkDataStore.Hooks.keys; let asked = 0;
  app.WorkDataStore.Hooks.keys = { snapshot: async () => { asked++; throw Object.assign(Error('absent'), { code: 'work_data_key.absent' }); } };
  try {
    const plain = JSON.stringify({ schema: 1, sessionId: 'x', anchor: 'a'.repeat(64), rewindGen: 0, items: [], mac: 'b'.repeat(64) });
    for (const [needle, make] of [['converted 6120.10 CNY', () => plain], ['sealed 6120.20 CNY', id => maker.chunked(plain, { purpose: 'session', scopeId: id, recordId: 'journal-observation-owners-v1' }, 64)], ['broken 6120.30 CNY', () => '{"workData":3,']]) {
      const session = await live(needle), file = path.join(app.journalDir(session.id), REGISTER), bytes = Buffer.from(make(session.id)); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes);
      assert.equal(await app.maybeAutoCompact(session, provider, '', { ...await app.readConfig(), autoCompactThreshold: 0.1 }, () => {}, 'fixture', [], null, {}), true);
      const word = needle.split(' ')[1]; assert.ok(fromSnapshots(await recall(app, session, { query: word })).some(row => row.snippet.includes(word)), needle); assert.ok(fs.readFileSync(file).equals(bytes));
    }
    assert.equal(asked, 0);
  } finally { app.WorkDataStore.Hooks.keys = keys; }
});

test('[S4] 只登记核对过的快照;别的会话、撤回之后都用不了', async () => {
  const session = await live('guarded 7788.10 CNY'), history = session.providerHistory, prefix = await app.writeHistorySnapshot(session.id, 7, history, true), [, turn, hash] = prefix.split(':');
  const file = path.join(app.journalDir(session.id), `history-${turn}-${hash}.json.gz`), good = fs.readFileSync(file), owned = () => app.observationSnapshotOwners.has(session);
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify([{ role: 'tool', content: 'forged 7788.10' }]))); await app.rememberObservationSnapshot(session, history, prefix); assert.equal(owned(), false, '内容和名字对不上');
  await app.flushWorkbenchLogs(); assert.ok((await app.readWorkbenchAudit(100)).some(row => row.type === 'observation_owner_registration_failed' && row.detail.sessionId === session.id), '不登记要留下记录');
  fs.writeFileSync(file, good); await app.rememberObservationSnapshot(session, history, 'history:8:' + hash); assert.equal(owned(), false, '第 8 回合还没有提交');
  await app.rememberObservationSnapshot(session, history.slice(), prefix); assert.equal(owned(), false, '不是会话手上那份历史');
  await app.rememberObservationSnapshot(session, history, prefix); assert.equal(owned(), true); assert.equal(fromSnapshots(await recall(app, session, { query: '7788.10' })).length > 0, true);
  const stranger = await app.createSession({ title: 'other', cwd: HOME_DIR }); assert.equal((await recall(app, stranger, { query: '7788.10' })).coverage.reason, 'no-owned-snapshots');
  fs.writeFileSync(file, zlib.gzipSync(JSON.stringify([{ role: 'tool', content: 'forged 7788.10' }]))); await assert.rejects(recall(app, session, { query: '7788.10' }), '登记之后被换掉的快照不能冒充原文'); fs.writeFileSync(file, good);
  session.rewindGen = (Number(session.rewindGen) || 0) + 1; await app.saveSession(session); assert.equal((await recall(app, session, { query: '7788.10' })).coverage.reason, 'no-owned-snapshots', '撤回之后,撤回前的原文不再算这条会话的');
});

test('[S5] 读快照的两个上限照旧', async () => {
  const session = await app.createSession({ title: 'limits', cwd: HOME_DIR }), dir = app.journalDir(session.id); fs.mkdirSync(dir, { recursive: true });
  const put = (turn, rows) => { const raw = JSON.stringify(rows), name = `history-${turn}-${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16)}.json.gz`; fs.writeFileSync(path.join(dir, name), zlib.gzipSync(raw)); return name; };
  const big = put(9, [{ role: 'tool', content: 'x'.repeat(5000) }]), noisy = put(10, [{ role: 'tool', content: crypto.randomBytes(4000).toString('hex') }]);
  assert.equal((await app.journalReadHistory(session.id, big))[0].content.length, 5000);
  await assert.rejects(app.journalReadHistory(session.id, big, null, { maxDecodedBytes: 512, maxCompressedBytes: 4096 }));
  await assert.rejects(app.journalReadHistory(session.id, noisy, null, { maxDecodedBytes: 16000, maxCompressedBytes: 512 }), { code: 'work_data_store.binary_file_limit' });
  await assert.rejects(app.journalReadHistory(session.id, big, null, { maxDecodedBytes: 0 }), { code: 'work_data.journal_history_limit' });
});

test('[S6] 清理加密的检查点目录:旧登记文件不必解开,陌生的文件照旧拦住', async () => {
  const session = await app.createSession({ title: 'retention', cwd: HOME_DIR }), dir = app.journalDir(session.id), operation = { enabled: true, credential: async () => { throw Error('nobody asks for the key'); } }; fs.mkdirSync(dir, { recursive: true });
  for (const name of [REGISTER, 'stranger-v1.json']) fs.writeFileSync(path.join(dir, name), '{"workData":3,');
  const row = await app.journalRetentionAuthenticate(session.id, REGISTER, operation); assert.equal(row.file, path.join(dir, REGISTER)); assert.ok(row.identity && row.stamp); assert.equal(row.size, 14);
  await assert.rejects(app.journalRetentionAuthenticate(session.id, 'stranger-v1.json', operation));
});
