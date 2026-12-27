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
  'invalidateSessionIndex', 'saveSession', 'deleteSession', 'sessionBodyState', 'sealedFileOnly', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'getPretenderProjectionIndex', 'pretenderIndexPath', 'pretenderIndexRuntime', 'stewardTickOnce', 'markPretenderIndexDirty',
  'saveAgentRun', 'listAgentRuns', 'listAgentRunDigests', 'agentRunDigestStats', 'agentRunFile', 'readAgentRunSnapshot', 'stewardThreadLastRunIncomplete',
  'markInterruptedInterventions', 'readInterventions', 'interventionFilePath', 'interventionWriteChains',
  'saveMemory', 'readMemoryItem', 'loadMemoryRegistry', 'listMemoryProjectGroups', 'memoryGlobalDir', 'memoryProjectDir', 'proposeMemoryRelation', 'analyzeMemoryMaintenance', 'deleteMemory',
  'saveUserPlaybook', 'loadAllPlaybooks', 'deleteUserPlaybook', 'saveAgentWorkflow', 'deleteAgentWorkflow', 'getAgentWorkflowLayers', 'createMissionContainer', 'listMissionContainers', 'readMissionContainer', 'missionContainerPath', 'EventStreamHooks',
  'sealedNoteLasts', 'buildMissionCard', 'stewardThreadStateFromCard', 'stewardThreadStateFromHead', 'BUILTIN_AGENT_WORKFLOWS', 'resolveMemoryPreflight', 'buildMemoryConflictMap', 'memoryUsageFile', 'touchMemoryUsage',
  'memoryRelationsFile', 'confirmMemoryRelation', 'deleteMemoryRelation', 'listMemoryRelations', 'createSession', 'mutateSession', 'handleApi', 'RUNTIME']);
const MissionState = require('../../ruyi-workbench/app/public/js/mission-state.js');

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

test('会话的头是密文:改它的名字被拒绝,而且先看头、后写正文,一个字节都不动;正文里谈到 workData 的普通会话照存', async () => {
  const session = await api.createSession({ title: 'sealed head', cwd }); session.messages.push({ role: 'user', content: 'one', turnSeq: 1 }); await api.saveSession(session);
  const files = ['.json', '.messages.ndjson', '.provider.ndjson'].map(end => path.join(api.paths.sessions, session.id + end));
  const plain = fs.readFileSync(files[0]); seal(files[0], { purpose: 'session', scopeId: 'sessions', recordId: session.id, schema: 2 }, maker.whole);
  const bytes = () => JSON.stringify(fs.readdirSync(api.paths.sessions).filter(name => name.startsWith(session.id)).sort().map(name => [name, fs.readFileSync(path.join(api.paths.sessions, name), 'latin1')])), before = bytes();
  api.sessionBodyState.delete(session.id);   // 换一次启动:没有任何东西是这个进程写的
  session.title = 'new name'; session.messages.push({ role: 'user', content: 'two', turnSeq: 2 });
  await assert.rejects(api.saveSession(session), error => error.code === 'work_data_store.downgrade_refused'); assert.equal(bytes(), before);
  fs.writeFileSync(files[0], plain); session.todos = [{ content: 'x', workData: 2 }]; session.note = { workData: 3 }; await api.saveSession(session);
  api.sessionBodyState.delete(session.id); session.title = 'saved again'; await api.saveSession(session); assert.equal(JSON.parse(fs.readFileSync(files[0], 'utf8')).title, 'saved again');
  await api.deleteSession(session.id);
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

test('最近一次运行是密文:总览的卡片(前后端)和会话头说同一句;它的文件比读得出的最近一次还旧就不作数', async () => {
  const id = sid(62), head62 = { id, title: 'board', cwd, turnSeq: 1, kind: 'mission', mission: { autoMode: 'off', milestones: [{ id: 'm', status: 'pending' }] }, stewardLastTurn: { seq: 1, ok: true } };
  const look = async () => {
    const card = await api.buildMissionCard(head62, await api.listAgentRuns(id), { interventions: [], persistent: true });
    const fromHead = api.stewardThreadStateFromHead(head62, { kind: 'mission', lastRunIncomplete: await api.stewardThreadLastRunIncomplete(id, head62) });
    return [api.stewardThreadStateFromCard(card).state, MissionState.fromCard(card).state, fromHead.state, card.lastRun.status, card.runCount];
  };
  await api.saveAgentRun(run(id, 'run_d1', 'succeeded', 1)); await api.saveAgentRun(run(id, 'run_d2', 'failed', 2));
  assert.deepEqual(await look(), ['stopped', 'stopped', 'stopped', 'failed', 2], '前提:都是明文');
  const file = api.agentRunFile(id, 'run_d2'), same = seal(file, { purpose: 'task', scopeId: id, recordId: 'agent-run:run_d2' });
  assert.deepEqual(await look(), ['stopped', 'stopped', 'stopped', 'unreadable', 2], '不拿更早那次的成功顶替');
  await api.saveAgentRun(run(id, 'run_d3', 'succeeded', 3)); assert.equal((await look())[3], 'unreadable', '密文的文件更新:它仍可能是最近一次');
  fs.utimesSync(file, new Date(at(2)), new Date(at(2)));
  assert.deepEqual(await look(), ['done', 'done', 'done', 'succeeded', 3], '一次旧的密文运行不会让线程从此停在那里'); same();
});

test('设置坏了或丢了:不知道加密开没开,照旧整个拒绝,密文的缓存一个字节都不动', async () => {
  const file = path.join(HOME_DIR, 'config.json'), good = fs.readFileSync(file); await api.listSessions();
  const index = seal(api.sessionIndexPath(), { purpose: 'session', scopeId: 'sessions', recordId: 'session-index' });
  await api.pretenderIndexRuntime.writeChain; api.pretenderIndexRuntime.value = null; const board = seal(api.pretenderIndexPath(), { purpose: 'search-index', scopeId: 'global', recordId: 'pretender-index' });
  for (const spoil of [() => fs.writeFileSync(file, good.subarray(0, 20)), () => fs.rmSync(file)]) {
    fs.rmSync(file + '.prev', { force: true }); spoil();
    assert.equal(await api.sealedFileOnly({ code: 'work_data_key.absent' }), false); await assert.rejects(api.listSessions(), refused); await assert.rejects(api.getPretenderProjectionIndex(), refused);
    index(); board(); fs.writeFileSync(file, good);
  }
  // A look in the background that began while the settings were gone fails for everybody who joins it: let it end first.
  while (api.pretenderIndexRuntime.building) await api.pretenderIndexRuntime.building.catch(() => {});
  assert.equal((await api.listSessions()).length, 99, '设置回来了:列表照常,只少密文那一条'); assert.ok((await api.getPretenderProjectionIndex()).sessions.length > 0);
});

test('钥匙只是这一次没读到:这一次少它,不记成坏头,下一次再试', { skip: process.platform !== 'win32' && 'the key layer answers "unsupported" first' }, async () => {
  const key = path.join(HOME_DIR, 'work-data-key-v1.json'); fs.mkdirSync(key);   // 读它报 EISDIR:没读到,不是坏了
  try {
    api.sessionIndexKnownBadHeads.clear(); assert.equal((await api.listSessions()).some(row => row.id === sid(51)), false); assert.equal(api.sessionIndexKnownBadHeads.has(sid(51)), false);
    fs.utimesSync(api.agentRunFile(sid(60), 'run_b3'), new Date(), new Date()); await api.listAgentRunDigests(sid(60)); const reads = api.agentRunDigestStats.reads;
    assert.deepEqual((await api.listAgentRunDigests(sid(60))).sealed, ['run_b3']); assert.equal(api.agentRunDigestStats.reads, reads + 1, '摘要也不记,再读一次');
  } finally { fs.rmdirSync(key); }
  await api.listSessions(); assert.ok(api.sessionIndexKnownBadHeads.has(sid(51)), '没有钥匙是说得准的:记下');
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

test('使用次数和关系是密文:回合照常答;改动照旧拒绝,也不说「没有这条关系」', async () => {
  fs.rmSync(path.join(api.memoryProjectDir(cwd), 'meta.json')); await api.saveMemory({ id: 'mine-two', scope: 'project', name: 'mine-two', body: 'body mine-two' }, cwd);
  await api.saveMemory({ id: 'one', scope: 'global', name: 'one', body: 'body one', core: true, coreSummary: 'body one' }, cwd); await api.touchMemoryUsage([{ id: 'one', scope: 'global' }], cwd);
  const own = (await api.proposeMemoryRelation({ type: 'supports', from: 'mine', to: 'mine-two', scope: 'project' }, cwd)).relation; assert.ok(own);
  const same = [seal(api.memoryUsageFile(), { purpose: 'memory', scopeId: 'global', recordId: 'memory-usage' }, maker.whole), seal(api.memoryRelationsFile('global', cwd), { purpose: 'memory', scopeId: 'global', recordId: 'memory-relations' }, maker.whole)];
  const found = await api.resolveMemoryPreflight({ id: sid(90), cwd, memories: [], memoriesExplicit: false, memoryExclusions: [] }, cwd, 'body one');
  assert.deepEqual(found.coreEntries.map(row => row.id), ['one']); assert.equal((await api.buildMemoryConflictMap(cwd)).size, 0); assert.deepEqual((await api.listMemoryRelations(cwd, 'global')).relations, []);
  assert.deepEqual((await api.analyzeMemoryMaintenance(cwd, 'global', { now: '2030-01-01T00:00:00Z' })).expirySuggestions, [], '关系读不出时不说谁孤立');
  await api.touchMemoryUsage([{ id: 'mine', scope: 'project' }], cwd);
  await assert.rejects(api.confirmMemoryRelation('rel_nowhere', cwd), refused); await assert.rejects(api.proposeMemoryRelation({ type: 'supports', from: 'one', to: 'one-b', scope: 'global' }, cwd).then(row => { if (!row.ok) throw Object.assign(Error(row.error), { code: 'work_data_not_there' }); }), refused);
  assert.equal((await api.confirmMemoryRelation(own.id, cwd)).ok, true, '另一份关系照改'); assert.equal((await api.deleteMemoryRelation(own.id, cwd)).ok, true);
  for (const check of same) check(); assert.equal((await told('memory')).length, 1); assert.ok((await told('memory/global')).some(row => row.detail.files.includes('_relations.json')));
});

test('会话选过的记忆是密文:改选别的时它留着;用户自己拿掉才拿掉', async () => {
  const { Readable } = require('node:stream'); api.RUNTIME.token = 't';
  const session = await api.createSession({ title: 'chosen', cwd }), two = { id: 'two', scope: 'global' };
  await api.mutateSession(session.id, fresh => { Object.assign(fresh, { memories: [{ id: 'one', scope: 'global' }, two], memoriesExplicit: true }); });
  const post = async body => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ sessionId: session.id, ...body }))]), { method: 'POST', url: '/api/session/memories', headers: { host: '127.0.0.1:' + api.RUNTIME.port, 'x-wcw-token': 't' }, socket: { remoteAddress: '127.0.0.1' } });
    let answer; await api.handleApi(req, { writeHead() {}, end(text) { answer = JSON.parse(text); } }, '/api/session/memories'); assert.equal(answer.ok, true, JSON.stringify(answer)); return answer;
  };
  const ids = rows => rows.map(row => row.id);
  assert.deepEqual(ids((await post({ memories: [{ id: 'one', scope: 'global' }, two, { id: 'mine', scope: 'project' }, { id: 'nowhere', scope: 'global' }] })).memories), ['one', 'two', 'mine']);
  assert.deepEqual(ids((await api.loadSession(session.id)).memories), ['one', 'two', 'mine']);
  assert.deepEqual(ids((await post({ memories: [{ id: 'one', scope: 'global' }] })).memories), ['one']);
  assert.deepEqual(ids((await post({ useDefault: true, memoryExclusions: [two, { id: 'nowhere', scope: 'global' }] })).memoryExclusions), ['two']);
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
  // 删除只删看得见的那一份:密文那份不删,也不改名让开。说的是「打不开」,不是「没有这一份」;真没有的照旧这么说。
  for (const id of ['book-one', 'book-wide']) await assert.rejects(api.deleteUserPlaybook(id), refused, id); await assert.rejects(api.deleteAgentWorkflow('personal', cwd, 'flow-one'), refused);
  assert.deepEqual(await api.deleteUserPlaybook('nowhere'), { ok: false, error: 'playbook not found' }); assert.equal(await api.deleteAgentWorkflow('personal', cwd, 'nowhere'), false);
  const twin = path.join(api.paths.playbooks, 'mein Buch.json'); fs.writeFileSync(twin, JSON.stringify({ id: 'book-one', title: 'copy', promptTemplate: 'x' })); assert.equal((await api.deleteUserPlaybook('book-one')).ok, true); assert.equal(fs.existsSync(twin), false);
  assert.deepEqual([api.paths.playbooks, api.paths.agentWorkflows].flatMap(dir => fs.readdirSync(dir)).filter(name => name.includes('.removed')), []);
  for (const check of same) check(); assert.deepEqual((await told('playbooks'))[0].detail.files.sort(), ['book-one.json', 'book-wide.json']);
});

test('用户改过的内置剧本或工作流是密文:不拿内置的那份顶替', async () => {
  const builtin = (await api.loadAllPlaybooks()).find(row => row.builtin).id, flow = api.BUILTIN_AGENT_WORKFLOWS[0].id, has = (rows, id) => rows.some(row => row.id === id);
  await api.saveUserPlaybook({ id: builtin, title: 'MY OWN STEPS', promptTemplate: 'my steps', description: 'x' }); await api.saveAgentWorkflow('personal', cwd, { id: flow, title: 'MY OWN FLOW', nodes: [{ id: 'n1', task: 'x', role: 'general' }] });
  assert.equal((await api.loadAllPlaybooks()).find(row => row.id === builtin).title, 'MY OWN STEPS');
  const files = [path.join(api.paths.playbooks, builtin + '.json'), path.join(api.paths.agentWorkflows, flow + '.json')];
  const same = files.map((file, n) => seal(file, { purpose: 'workflow', scopeId: n ? 'global' : 'user', recordId: (n ? 'workflow:' : 'playbook:') + maker.sha(path.basename(file)) }));
  assert.equal(has(await api.loadAllPlaybooks(), builtin), false); assert.equal(has((await api.getAgentWorkflowLayers(cwd)).workflows, flow), false); for (const check of same) check();
  await assert.rejects(api.deleteUserPlaybook(builtin), refused, '不说「内置的不可删除」:那里有用户自己的一份'); await assert.rejects(api.deleteAgentWorkflow('personal', cwd, flow), refused); for (const check of same) check();
  for (const file of files) fs.rmSync(file); assert.ok(has(await api.loadAllPlaybooks(), builtin) && has((await api.getAgentWorkflowLayers(cwd)).workflows, flow), '那份不在了,内置的才回来');
});

test('一份后台任务账本是密文:别的线程照样叫醒', async () => {
  const dir = path.join(api.paths.sessions, 'background-jobs'); fs.mkdirSync(dir, { recursive: true });
  const ledger = JSON.stringify([{ id: 'job1', kind: 'agent', wakeParent: true, status: 'succeeded', completedAt: new Date().toISOString() }]);
  for (const n of [70, 71]) fs.writeFileSync(path.join(dir, sid(n) + '.json'), ledger);
  seal(path.join(dir, sid(70) + '.json'), { purpose: 'task', scopeId: sid(70), recordId: 'background-job-ledger' });
  assert.deepEqual(await api.EventStreamHooks.recentBackgroundAgentJobSessions(Date.now() - 60000), [sid(71)]);
});

test('只有「这个文件是密文」才跳过:暂停收活、开关读不出、文件正在变、平常的读写错误都不算', async () => {
  for (const code of ['work_data_key.absent', 'work_data_store.downgrade_refused', 'work_data_store.corrupt', 'work_data_chunk.authenticate_failed', 'work_data.binding_mismatch', 'work_data.key_mismatch', 'work_data.decrypt_failed']) assert.equal(await api.sealedFileOnly({ code }), true, code);
  for (const code of ['work_data.maintenance_busy', 'work_data.maintenance_active', 'work_data.body_locked', 'work_data_store.switch_unavailable', 'work_data_store.not_initialised', 'work_data_journal.source_changed', 'work_data_journal.write_pending', 'EBUSY', 'ENOENT', '']) assert.equal(await api.sealedFileOnly({ code }), false, code);
  assert.equal(await api.sealedFileOnly(null), false);
  // 记多久:说这一刻的不记;分不清是一时还是永远的记十分钟;说文件的到文件变了为止。
  const lasts = (code, more) => api.sealedNoteLasts({ code, ...more });
  assert.deepEqual([lasts('work_data_key.unavailable'), lasts('work_data_key.unlock_unavailable'), lasts('work_data_key.changed'), lasts('work_data_key.decrypt_failed')], [0, 0, 0, 600000]);
  assert.deepEqual([lasts('work_data_key.unavailable', { settled: true }), lasts('work_data_key.absent'), lasts('work_data_store.corrupt')], [Infinity, Infinity, Infinity]);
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
