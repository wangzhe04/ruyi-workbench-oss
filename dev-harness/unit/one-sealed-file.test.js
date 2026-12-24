'use strict';
// 3.3 片 4:明文数据里的一个密文文件只挡住它自己。真 server.js(loadServerInternals)、临时数据目录、没有钥匙;密文用
// lib/sealed-data-maker 造(不用产品自己的加密模块,片 8 删掉它们之后这件照样能跑)。
// 修前:一个密文会话头让会话列表、总览、管家轮询、全库搜索一起报错;一个密文运行快照让总览和管家停摆;剧本、记忆、
// 工作流、事项各是「一个打不开,全都没有」。每一组都查三件事:其余的都在;单独打开那一个照旧拒绝;它的字节没有变。
// 修前的读数(同一批造法,逐种各放一个密文文件):会话头 → 列表、总览、管家、搜索四处报错;运行快照 → 那条会话的运行清单、
// 总览、管家报错;剧本 → 剧本和技能清单报错;记忆、工作流、事项 → 各自的清单报错。
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
require('../lib/self-isolate-home');

const HOME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-one-sealed-'));
Object.assign(process.env, { RUYI_HOME: HOME_DIR, WIN_CLAUDE_WORKBENCH_HOME: HOME_DIR, RUYI_DISABLE_SEMANTIC: '1' });
process.on('exit', () => { try { fs.rmSync(HOME_DIR, { recursive: true, force: true }); } catch { /* best-effort */ } });
fs.writeFileSync(path.join(HOME_DIR, 'config.json'), JSON.stringify({ configSchema: 9, permissionMode: 'bypass', autoImportClaudeCodeMcp: false }));

const maker = require('../lib/sealed-data-maker');
const { loadServerInternals } = require('../lib/server-internals');
const api = loadServerInternals(['paths', 'readConfig', 'listSessions', 'loadSession', 'sessionPath', 'sessionIndexPath', 'sessionIndexKnownBadHeads', 'setSessionIndexRebuildScanHookForTest',
  'invalidateSessionIndex', 'sealedFileOnly', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'getPretenderProjectionIndex', 'pretenderIndexPath', 'pretenderIndexRuntime', 'stewardTickOnce', 'markPretenderIndexDirty',
  'saveAgentRun', 'listAgentRuns', 'listAgentRunDigests', 'agentRunDigestStats', 'agentRunFile', 'readAgentRunSnapshot', 'stewardThreadLastRunIncomplete',
  'markInterruptedInterventions', 'readInterventions', 'interventionFilePath', 'interventionWriteChains',
  'saveMemory', 'readMemoryItem', 'loadMemoryRegistry', 'listMemoryProjectGroups', 'memoryGlobalDir', 'memoryProjectDir', 'proposeMemoryRelation', 'analyzeMemoryMaintenance', 'deleteMemory',
  'saveUserPlaybook', 'loadAllPlaybooks', 'saveAgentWorkflow', 'getAgentWorkflowLayers', 'createMissionContainer', 'listMissionContainers', 'readMissionContainer', 'missionContainerPath', 'EventStreamHooks']);

const refused = error => /^work_data_/.test(String(error && error.code));
const cwd = path.join(HOME_DIR, 'work');
const at = n => new Date(Date.UTC(2026, 10, 1, 0, n)).toISOString();
const sid = n => 'sess_' + String(n).padStart(16, '0');
// 把盘上的一份明文换成密文;返回一个检查:它一个字节都没变。
function seal(file, identity, form = maker.chunked) {
  fs.writeFileSync(file, form(fs.readFileSync(file, 'utf8'), identity));
  const bytes = fs.readFileSync(file);
  return () => assert.ok(fs.readFileSync(file).equals(bytes), '密文文件一个字节都没有变: ' + path.basename(file));
}
const head = (n, more = {}) => JSON.stringify({ id: sid(n), title: 'chat ' + n, cwd, createdAt: at(n), updatedAt: at(n), storageVersion: 2, messageCount: 0, providerHistoryCount: 0, ...more });
const run = (session, id, status, n) => ({ id, sessionId: session, status, title: id, nodes: [], createdAt: at(n), updatedAt: at(n) });
async function told(place) {
  await api.flushWorkbenchLogs();
  return (await api.readWorkbenchAudit(200)).filter(row => row.type === 'sealed_files_skipped' && row.detail.place === place);
}

before(async () => { fs.mkdirSync(cwd); await api.readConfig(); fs.mkdirSync(api.paths.sessions, { recursive: true }); });

test('100 条会话里第 50 条是密文:列出 99 条,只说一次,也不必每次整盘重扫;换成好文件就回来', async () => {
  for (let n = 1; n <= 100; n++) fs.writeFileSync(api.sessionPath(sid(n)), head(n));
  const same = seal(api.sessionPath(sid(50)), { purpose: 'session', scopeId: 'sessions', recordId: sid(50), schema: 2 }, maker.whole);
  let scanned = 0; api.setSessionIndexRebuildScanHookForTest(() => { scanned++; });
  const first = await api.listSessions();
  assert.equal(first.length, 99); assert.equal(first.some(row => row.id === sid(50)), false); assert.equal(scanned, 99);
  assert.ok(api.sessionIndexKnownBadHeads.has(sid(50)), '记进已知坏头');
  assert.equal((await api.listSessions()).length, 99); assert.equal(scanned, 99, '第二次走索引,不再整盘重扫');
  await assert.rejects(api.loadSession(sid(50)), refused, '单独打开那一条照旧拒绝');
  assert.equal(fs.existsSync(api.sessionPath(sid(50)) + '.corrupt'), false, '也不当成坏文件收走'); same();
  await api.invalidateSessionIndex(); assert.equal((await api.listSessions()).length, 99);
  const rows = await told('sessions');
  assert.equal(rows.length, 1, '同一个文件只说一次'); assert.equal(rows[0].detail.count, 1); assert.deepEqual(rows[0].detail.files, [sid(50)]);
  assert.match(rows[0].summary, /sessions · 1/);
  fs.writeFileSync(api.sessionPath(sid(50)), head(50)); assert.equal((await api.listSessions()).length, 100, '换成好文件,下一次列表就有它');
  api.setSessionIndexRebuildScanHookForTest(null);
});

test('列表的索引自己是密文:它只是缓存,删掉重建,列表照常', async () => {
  await api.listSessions(); seal(api.sessionIndexPath(), { purpose: 'session', scopeId: 'sessions', recordId: 'session-index' });
  assert.equal((await api.listSessions()).length, 100);
  assert.ok(Array.isArray(JSON.parse(fs.readFileSync(api.sessionIndexPath(), 'utf8'))), '新索引是明文');
});

test('一条会话的头、决定记录或一次运行是密文:总览和管家照常,只少它', async () => {
  const same = [seal(api.sessionPath(sid(51)), { purpose: 'session', scopeId: 'sessions', recordId: sid(51), schema: 2 }, maker.whole)];
  fs.writeFileSync(api.interventionFilePath(sid(52)), maker.row(JSON.stringify({ id: 'iv1', sessionId: sid(52), type: 'pool', status: 'pending', requestedAt: at(1) }), maker.session(sid(52), 'interventions', 0)));
  const journal = fs.readFileSync(api.interventionFilePath(sid(52)));
  await api.saveAgentRun(run(sid(53), 'run_a1', 'succeeded', 1)); await api.saveAgentRun(run(sid(53), 'run_a2', 'failed', 2));
  same.push(seal(api.agentRunFile(sid(53), 'run_a2'), { purpose: 'task', scopeId: sid(53), recordId: 'agent-run:run_a2' }));
  const index = await api.getPretenderProjectionIndex(), ids = new Set(index.sessions.map(row => row.sessionId));
  assert.equal(ids.size, 99); assert.equal(ids.has(sid(51)), false); assert.ok(ids.has(sid(52)) && ids.has(sid(53)));
  assert.deepEqual(index.degraded.sessions, [sid(52)], '决定记录读不全的那一条标出来,不当成「没有待决」');
  assert.equal((await api.stewardTickOnce()).aborted, false);
  for (const check of same) check(); assert.ok(fs.readFileSync(api.interventionFilePath(sid(52))).equals(journal), '读不全的记录不会被压实重写');
  // 总览自己的缓存是密文:同样删掉重建。
  await api.pretenderIndexRuntime.writeChain; fs.writeFileSync(api.pretenderIndexPath(), maker.chunked('{}', { purpose: 'search-index', scopeId: 'global', recordId: 'pretender-index' }));
  api.pretenderIndexRuntime.value = null; assert.equal((await api.getPretenderProjectionIndex()).sessions.length, 99);
  await api.pretenderIndexRuntime.writeChain; assert.equal(JSON.parse(fs.readFileSync(api.pretenderIndexPath(), 'utf8')).sessions.length, 99);
});

test('一条会话里有一次运行是密文:列出其余的,摘要不必每次再去开它;最近一次说不准时不算交付完成', async () => {
  const id = sid(60); for (const [name, n] of [['run_b1', 1], ['run_b2', 2], ['run_b3', 3]]) await api.saveAgentRun(run(id, name, 'succeeded', n));
  assert.equal(await api.stewardThreadLastRunIncomplete(id, { mission: {} }), false, '前提:都读得出时算完成');
  const same = seal(api.agentRunFile(id, 'run_b3'), { purpose: 'task', scopeId: id, recordId: 'agent-run:run_b3' });
  const runs = await api.listAgentRuns(id); assert.deepEqual(runs.map(row => row.id), ['run_b2', 'run_b1']); assert.deepEqual(runs.sealed, ['run_b3']);
  assert.equal(JSON.stringify(runs).includes('run_b3'), false, '下发给页面的清单里没有多出东西');
  assert.deepEqual((await api.listAgentRunDigests(id)).map(row => row.id), ['run_b2', 'run_b1']); const reads = api.agentRunDigestStats.reads;
  const again = await api.listAgentRunDigests(id); assert.deepEqual(again.sealed, ['run_b3']); assert.equal(api.agentRunDigestStats.reads, reads, '没变的文件不再读');
  await assert.rejects(api.readAgentRunSnapshot(id, 'run_b3'), refused); await assert.rejects(api.saveAgentRun(run(id, 'run_b3', 'failed', 4)), refused); same();
  assert.equal(await api.stewardThreadLastRunIncomplete(id, { mission: {} }), true);
  assert.equal((await told('agent-runs/' + id)).length, 1);
});

test('启动时:密文运行名下的待批提案留着,别的待决照旧结案', async () => {
  const id = sid(61); await api.saveAgentRun(run(id, 'run_c1', 'paused', 1)); await api.saveAgentRun(run(id, 'run_c2', 'paused', 2)); await api.saveAgentRun(run(id, 'run_c3', 'failed', 3));
  seal(api.agentRunFile(id, 'run_c2'), { purpose: 'task', scopeId: id, recordId: 'agent-run:run_c2' });
  const row = (name, type, runId) => JSON.stringify({ id: name, sessionId: id, type, runId, status: 'pending', requestedAt: at(1), interventionVersion: 1 }) + '\n';
  fs.writeFileSync(api.interventionFilePath(id), row('p1', 'pool', 'run_c1') + row('p2', 'pool', 'run_c2') + row('p3', 'pool', 'run_c3') + row('q1', 'permission', ''));
  await api.markInterruptedInterventions(); await api.interventionWriteChains.get(id);
  assert.deepEqual(Object.fromEntries((await api.readInterventions(id)).map(iv => [iv.id, iv.status])), { p1: 'pending', p2: 'pending', p3: 'cancelled_restart', q1: 'cancelled_restart' });
});

test('一条记忆是密文:其余照列,关系不说它「已删」,项目说明是密文也只少个名字', async () => {
  for (const id of ['one', 'two', 'three']) await api.saveMemory({ id, scope: 'global', name: id, body: 'body ' + id }, cwd);
  await api.saveMemory({ id: 'mine', scope: 'project', name: 'mine', body: 'body mine' }, cwd);
  assert.equal((await api.proposeMemoryRelation({ type: 'supports', from: 'one', to: 'two', scope: 'global' }, cwd)).ok, true);
  assert.equal((await api.proposeMemoryRelation({ type: 'supports', from: 'one', to: 'three', scope: 'global' }, cwd)).ok, true);
  const same = [seal(path.join(api.memoryGlobalDir(), 'two.md'), { purpose: 'memory', scopeId: 'global', recordId: 'memory:two' }), seal(path.join(api.memoryProjectDir(cwd), 'meta.json'), { purpose: 'memory', scopeId: 'project:' + path.basename(api.memoryProjectDir(cwd)), recordId: 'memory-meta' }, maker.whole)];
  assert.deepEqual((await api.loadMemoryRegistry(cwd)).map(row => row.id).sort(), ['mine', 'one', 'three']);
  await api.deleteMemory('three', 'global', cwd);
  const orphans = (await api.analyzeMemoryMaintenance(cwd, 'global')).orphanedRelations; assert.deepEqual(orphans.map(row => row.missing), [['three']], '密文那条还在,只有真删掉的算缺');
  assert.equal((await api.listMemoryProjectGroups('none'))[0].count, 1);
  await assert.rejects(api.readMemoryItem('two', 'global', cwd), refused); await assert.rejects(api.saveMemory({ id: 'two', scope: 'global', name: 'two', body: 'over it' }, cwd), refused);
  for (const check of same) check(); assert.equal((await told('memory/global')).length, 1);
});

test('剧本、个人工作流、事项:各有一份密文,其余照列', async () => {
  for (const id of ['book-one', 'book-two', 'book-wide']) await api.saveUserPlaybook({ id, title: id, promptTemplate: 'do ' + id, description: 'x' });
  for (const id of ['flow-one', 'flow-two']) await api.saveAgentWorkflow('personal', cwd, { id, title: id, nodes: [{ id: 'n1', task: 'x', role: 'general' }] });
  const missions = []; for (const title of ['m1', 'm2']) missions.push((await api.createMissionContainer({ title, cwd })).mission.missionId);
  const book = path.join(api.paths.playbooks, 'book-one.json'), wide = path.join(api.paths.playbooks, 'book-wide.json');
  const same = [seal(book, { purpose: 'workflow', scopeId: 'user', recordId: 'playbook:' + maker.sha('book-one.json') }),
    seal(path.join(api.paths.agentWorkflows, 'flow-one.json'), { purpose: 'workflow', scopeId: 'global', recordId: 'workflow:' + maker.sha('flow-one.json') }),
    seal(api.missionContainerPath(missions[0]), { purpose: 'task', scopeId: missions[0], recordId: 'mission-container' })];
  // 记事本另存成 UTF-16 的密文:认得出、读不了,同样只少它。
  fs.writeFileSync(wide, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('{"workData":2}', 'utf16le')]));
  const books = await api.loadAllPlaybooks(); assert.deepEqual(books.filter(row => !row.builtin).map(row => row.id), ['book-two']); assert.ok(books.some(row => row.builtin), '内置的也在');
  assert.deepEqual((await api.getAgentWorkflowLayers(cwd)).saved.personal, ['flow-two']);
  assert.deepEqual((await api.listMissionContainers()).map(row => row.missionId), [missions[1]]); await assert.rejects(api.readMissionContainer(missions[0]), refused);
  await assert.rejects(api.saveUserPlaybook({ id: 'book-one', title: 'over it', promptTemplate: 'x' }), refused);
  for (const check of same) check(); assert.deepEqual((await told('playbooks'))[0].detail.files.sort(), ['book-one.json', 'book-wide.json']);
});

test('一份后台任务账本是密文:别的线程照样叫醒', async () => {
  const dir = path.join(api.paths.sessions, 'background-jobs'); fs.mkdirSync(dir, { recursive: true });
  const ledger = JSON.stringify([{ id: 'job1', kind: 'agent', wakeParent: true, status: 'succeeded', completedAt: new Date().toISOString() }]);
  for (const n of [70, 71]) fs.writeFileSync(path.join(dir, sid(n) + '.json'), ledger);
  seal(path.join(dir, sid(70) + '.json'), { purpose: 'task', scopeId: sid(70), recordId: 'background-job-ledger' });
  assert.deepEqual(await api.EventStreamHooks.recentBackgroundAgentJobSessions(Date.now() - 60000), [sid(71)]);
});

test('只有「这个文件是密文」才跳过:暂停收活、开关读不出、平常的读写错误都不算', async () => {
  for (const code of ['work_data_key.absent', 'work_data_store.downgrade_refused', 'work_data_store.corrupt', 'work_data_chunk.authenticate_failed']) assert.equal(await api.sealedFileOnly({ code }), true, code);
  for (const code of ['work_data.maintenance_busy', 'work_data_store.switch_unavailable', 'work_data_store.not_initialised', 'EBUSY', 'ENOENT', '']) assert.equal(await api.sealedFileOnly({ code }), false, code);
  assert.equal(await api.sealedFileOnly(null), false);
});

test('搜索:头是密文的会话不搜,别的照搜;换回好文件又搜得到', async t => {
  const { fixture } = require('../lib/fulltext-consumer-fixture'), f = await fixture(); t.after(() => f.close());
  await f.put('Plain', [{ role: 'user', id: 'm', turnSeq: 1, content: 'shared needle in plain' }]); await f.put('Sealed', [{ role: 'user', id: 'n', turnSeq: 1, content: 'shared needle in sealed' }]);
  const file = path.join(f.sessions, 'Sealed.json'), good = fs.readFileSync(file, 'utf8'), ids = async () => Array.from((await f.ui('shared needle')).results, row => row.id).sort();
  f.keys.unlock = async () => { throw Object.assign(Error('absent'), { code: 'work_data_key.absent' }); };
  fs.writeFileSync(file, maker.whole(good, { purpose: 'session', scopeId: 'sessions', recordId: 'Sealed', schema: 2 })); assert.deepEqual(await ids(), ['Plain']);
  fs.writeFileSync(file, good); assert.deepEqual(await ids(), ['Plain', 'Sealed']);
  // 头是明文、正文里夹着一行密文:只少那一行。
  await f.put('Mixed', [{ role: 'user', id: 'x', turnSeq: 1, content: 'shared needle first' }, { role: 'user', id: 'y', turnSeq: 2, content: 'shared needle last' }]);
  const body = path.join(f.sessions, 'Mixed.messages.ndjson'), lines = fs.readFileSync(body, 'utf8').split('\n');
  fs.writeFileSync(body, maker.row(lines[0], maker.session('Mixed', 'messages', 0)) + lines[1] + '\n');
  const mixed = Array.from((await f.ui('shared needle')).results).find(row => row.id === 'Mixed'); assert.match(JSON.stringify(mixed), /needle last/); assert.doesNotMatch(JSON.stringify(mixed), /needle first|"w":2/);
});
