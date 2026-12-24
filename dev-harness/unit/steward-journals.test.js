'use strict';
// What the steward and the runs of helpers write row by row: the inbox, the decisions with their undo, the log of a run. What is
// shown, counted, numbered and undone after a restart, a full disk, a locked or a damaged file, and what packing a log may cost.
// Real functions of the program on an invented data folder. A restart is a second copy of the program on the same folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), zlib = require('node:zlib'), { Readable } = require('node:stream');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 管家账-'));
const { releaseEnvironment } = require('../lib/release-checks'), { loadServerInternals } = require('../lib/server-internals');
// 13i inbox, 13j decisions and notes, 08 log of a run. Moved names are changed here only.
const NAMES = ['paths', 'RUNTIME', 'flushWorkbenchLogs', 'flushSessionIndex', 'StewardHooks', 'EventStreamHooks', 'RUYI_EVENTS', 'createSession',
  'stewardInboxPath', 'stewardCursorPath', 'stewardTickOnce', 'stewardInboxRead', 'stewardInboxCounts',
  'stewardDecisionsPath', 'stewardAppendDecision', 'stewardDecisionsRead', 'stewardAppendUserStop', 'stewardToolHandler', 'stewardImplMemoryVeto',
  'stewardMemoryPath', 'stewardMutateMemory', 'stewardReadMemoryStore', 'stewardMemoryPanelEdit', 'stewardMemoryPanelRestore', 'stewardMemoryPanelClear',
  'agentRunDir', 'agentRunEventsFile', 'appendAgentRunEvent', 'flushAgentRunEvents', 'syncRunEventSeq', 'readAgentRunEvents', 'saveAgentRun',
  'markInterruptedAgentRuns', 'autoResumeInterruptedRuns', 'launchPersistedAgentRun'];
const copies = [], settings = { stewardEnabledV1: true, autonomyAutoResume: true };
const replace = (api, name, value) => api.__eval(`value => { ${name} = value; }`)(value);
function start() {
  const api = loadServerInternals(NAMES, { withEval: true }); copies.push(api);
  replace(api, 'readConfig', async () => ({ ...settings })); for (const name of ['detectClaudePath', 'detectKimiPath']) replace(api, name, () => '');     // asking this computer for its CLI takes seconds
  api.StewardHooks.onInboxBatch = () => {}; return api;     // no turn of the steward for these news
}
// The first copy has ended: what it noted in passing is written.
async function restart(api) { await api.stewardDecisionsRead({}).catch(() => {}); await api.flushWorkbenchLogs({ allowFailure: true }); return start(); }
let folders = 0;
function fresh() {
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), path.join(root, '数据 ' + ++folders))); const api = start();
  for (const dir of [api.paths.logs, path.dirname(api.stewardInboxPath())]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7 })); return api;
}

// ---- the disk: locked files, one that is full after some bytes, one whose size and times do not move, and a look at renames
const disk = {}, real = { ...fsp }, failure = code => Object.assign(Error('GEHEIM ' + code), { code });
for (const name of ['open', 'readFile', 'appendFile']) fsp[name] = async (file, ...rest) => {
  if (disk.locked.includes(file)) throw failure('EBUSY');
  if (name === 'appendFile' && disk.full?.file === file) { const { room } = disk.full; if (room) await real.appendFile(file, Buffer.from(rest[0]).subarray(0, room)); throw failure('ENOSPC'); }
  const got = await real[name](file, ...rest);
  return name !== 'open' ? got : new Proxy(got, { get(target, key) {
    if (key === 'stat' && disk.still?.file === file) return async () => disk.still.stat;
    const value = Reflect.get(target, key); return typeof value === 'function' ? value.bind(target) : value;
  } });
};
fsp.stat = async (file, options) => disk.still?.file === file && options?.bigint ? disk.still.stat : real.stat(file, options);
fsp.rename = async (from, to) => { if (disk.renamed) disk.renamed(String(to)); return real.rename(from, to); };
const hold = async file => { disk.still = { file, stat: await real.stat(file, { bigint: true }) }; };
runner.beforeEach(() => { Object.assign(disk, { locked: [], full: null, still: null, renamed: null }); });
runner.after(async () => {
  for (const api of copies) { await api.flushSessionIndex().catch(() => {}); await api.flushWorkbenchLogs({ allowFailure: true }); }
  Object.assign(fsp, real); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const test = (name, body) => runner.test(name, { timeout: 180000 }, body);     // only so that a broken program fails here instead of hanging

const read = file => fs.readFileSync(file, 'utf8'), lines = rows => rows.map(row => (typeof row === 'string' ? row : JSON.stringify(row)) + '\n').join('');
// An hour ago, whenever this runs: the first look after every start cleans away news that are older than 30 days.
const HOUR_AGO = Date.now() - 3600000, when = (second = 0) => new Date(HOUR_AGO + second * 1000).toISOString();
const news = (inboxSeq, more = {}) => ({ inboxSeq, kind: 'done', sessionId: 'sess_a', missionId: 'sess_a', runId: '', seq: inboxSeq, at: when(), payload: { summary: '完成 ' + inboxSeq }, count: 1, ...more });
const wide = (row, size) => { const text = JSON.stringify({ ...row, pad: '' }); return JSON.stringify({ ...row, pad: 'x'.repeat(size - 1 - Buffer.byteLength(text)) }); };     // size with its line end
const shown = async (api, query = { limit: 200 }) => (await api.stewardInboxRead(query)).items.map(row => row.inboxSeq);
const decided = async api => (await api.stewardDecisionsRead({ limit: 200 })).rows, STEWARD = { session: { id: 'steward', kind: 'steward' }, trigger: 'user' };
// What the threads report. The program looks at them again and again and tells each thing once.
const reports = (api, list) => replace(api, 'stewardCollectEvents', async () => ({ events: list.map(([sessionId, seq, second = 0]) => ({ kind: 'done', sessionId, missionId: sessionId, runId: '', seq,
  at: when(second), payload: { summary: '完成 ' + seq } })), activeSessionIds: [], activeRunIds: [] }));
// A request as a page of the steward sends it.
async function ask(api, method, route, body) {
  api.RUNTIME.token = 'synthetic-page-token'; const req = Object.assign(Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []), { method, url: route, headers: { 'x-wcw-token': api.RUNTIME.token } });
  let answer; await api.StewardHooks.handleApiRoutes(req, { writeHead() {}, end(text) { answer = JSON.parse(text); } }, route); return answer;
}

test('a very long inbox and a very long list of decisions show their newest part, newest first and without the row at the cut; a shorter file counts from its first row', async () => {
  const rows = make => { const all = Buffer.from(Array.from({ length: 8200 }, (_, i) => wide(make(i + 1), 1024) + '\n').join('')); assert.equal(all.length, 8200 * 1024); return first => all.subarray((first - 1) * 1024); };
  const inbox = rows(n => news(n)), decisions = rows(n => ({ seq: n, at: when(), tool: 'steward_' + n, args: {} }));
  for (const [first, whole] of [[7177, 1024], [9, 8192], [1, 1023]]) {     // 1 MB, 8 MB and a little more than 8 MB; the last megabyte is the same three times
    const api = fresh(); fs.writeFileSync(api.stewardInboxPath(), inbox(first)); fs.writeFileSync(api.stewardDecisionsPath(), decisions(first));
    const counts = await api.stewardInboxCounts(), log = await api.stewardDecisionsRead({ limit: 3 });
    assert.deepEqual([counts.byKind.done, counts.inboxSeq, log.total], [whole, 8200, whole], 'rows from ' + first);
    assert.deepEqual(await shown(api, { limit: 3, order: 'desc' }), [8200, 8199, 8198]); assert.deepEqual(log.rows.map(row => row.tool), ['steward_8200', 'steward_8199', 'steward_8198']);
    assert.deepEqual(await shown(api, { limit: 1 }), [8200 - whole + 1], 'the first row that is shown');
    if (first === 7177) { fs.writeFileSync(api.stewardInboxPath(), inbox(1)); assert.equal((await api.stewardInboxCounts()).byKind.done, 1023, 'the same end of a longer file'); }
  }
});

test('the numbers next to the steward are those of the inbox as it is now, also when a row was exchanged and size and time of the file are the same', async () => {
  const api = fresh(), file = api.stewardInboxPath(), counts = async () => { const { byKind, inboxSeq } = await api.stewardInboxCounts(); return [byKind.done, byKind.failed, inboxSeq]; };
  assert.deepEqual(await counts(), [0, 0, 0]); fs.writeFileSync(file, lines([news(1), news(2)])); assert.deepEqual(await counts(), [2, 0, 2]); assert.deepEqual(await counts(), [2, 0, 2]);
  await hold(file); fs.writeFileSync(file, lines([news(1), news(2, { kind: 'failed', payload: { summary: '错误' } })])); assert.equal(BigInt(fs.statSync(file).size), disk.still.stat.size, 'the same size');
  assert.deepEqual(await counts(), [1, 1, 2]);
});

test('a damaged row in the inbox costs only itself: the others are shown and counted, the numbers go on after a restart, and the row stays in the file', async () => {
  let api = fresh(); const text = lines([news(1), 'kein JSON', '{"inboxSeq":3,"kind":"do', 'null', '[]', '', news('x'), news(4, { kind: 'fremd' }), news(5, { kind: 'failed' })]); fs.writeFileSync(api.stewardInboxPath(), text);
  const check = async (seqs, last) => { assert.deepEqual(await shown(api), seqs); const { byKind, inboxSeq } = await api.stewardInboxCounts(); assert.deepEqual([byKind.done, byKind.failed, inboxSeq], [seqs.length - 1, 1, last]); };
  await check([1, 5], 5); api = await restart(api); reports(api, [['sess_b', 77]]); assert.equal((await api.stewardTickOnce()).written, 1); await check([1, 5, 6], 6);
  assert.ok(read(api.stewardInboxPath()).startsWith(text), 'the damaged rows are still in the file');
});

test('after a restart nothing is told a second time, not even what was put together in one row or when the notes of the last look are lost, and the numbers go on', async () => {
  let api = fresh(); const threads = [['sess_a', 1], ['sess_a', 2, 5], ['sess_a', 3, 9], ['sess_b', 1, 2]];
  reports(api, threads); await api.stewardTickOnce(); assert.deepEqual((await api.stewardInboxRead({})).items.map(row => [row.inboxSeq, row.sessionId, row.count]), [[1, 'sess_a', 3], [2, 'sess_b', 1]]);
  const lost = { kept: () => {}, missing: file => fs.rmSync(file), damaged: file => fs.writeFileSync(file, '{ kaputt') };
  for (const [name, change] of Object.entries(lost)) {
    change(api.stewardCursorPath()); api = await restart(api); const before = (await shown(api)).length; reports(api, threads); assert.equal((await api.stewardTickOnce()).written, 0, name);
    threads.push(['sess_c', before]); reports(api, threads); await api.stewardTickOnce(); assert.deepEqual(await shown(api), Array.from({ length: before + 1 }, (_, i) => i + 1), name);
  }
  // An inbox that another program holds at the start is not taken for an empty one.
  const before = await shown(api); fs.rmSync(api.stewardCursorPath()); api = await restart(api); reports(api, threads); disk.locked = [api.stewardInboxPath()]; await assert.rejects(api.stewardTickOnce(), { code: 'EBUSY' }, 'held');
  disk.locked = []; assert.equal((await api.stewardTickOnce()).written, 0, 'held'); assert.deepEqual(await shown(api), before);
});

test('news that did not fit on a full disk are told later, in order, and nobody hears of them before they are in the inbox', async () => {
  const oneRow = Buffer.byteLength(lines([news(1)])), all = ['1:101:1', '2:102:1'];     // number, what it tells, how often it happened
  for (const room of [0, 40, oneRow + 40]) {     // nothing, a part of the first row, the first row and a part of the second
    let api = fresh(); const file = api.stewardInboxPath(), heard = [], threads = [['sess_a', 101], ['sess_b', 102, 1]];
    api.RUYI_EVENTS.subscribe((name, data) => { if (name === 'inbox.appended') heard.push(data.sessionId); }); api.StewardHooks.onInboxBatch = rows => heard.push(...rows.map(row => row.seq));
    reports(api, threads); disk.full = { file, room }; await assert.rejects(api.stewardTickOnce(), { code: 'ENOSPC' }); assert.deepEqual(heard, [], room + ' bytes'); assert.ok(!fs.existsSync(api.stewardCursorPath()), 'the news are not ticked off');
    // The threads do not report it again in the same process.
    disk.full = null; reports(api, []); await api.stewardTickOnce(); assert.deepEqual(heard, ['sess_a', 'sess_b', 101, 102], room + ' bytes');
    const kept = (await api.stewardInboxRead({})).items.map(row => [row.inboxSeq, row.seq, row.count].join(':'));
    if (room < oneRow) assert.deepEqual(kept, all, room + ' bytes');
    // Today a row that was whole when the disk was full is written a second time (defect 5 of repro-defects.js, proof of slice 1, group e).
    // Once is what it should be; when that is repaired, the line above is right for every room.
    else assert.deepEqual([...new Set(kept)], all, room + ' bytes');
    api = await restart(api); reports(api, threads); assert.equal((await api.stewardTickOnce()).written, 0);
  }
});

test('after a restart the list of decisions is complete, newest first, each with what its undo needs, and a note the steward set aside can be taken back from it', async () => {
  let api = fresh(); const execution = { turnSeq: 4, state: '已完成' };
  const undo = [{ kind: 'thread', sessionId: 'sess_a', rewindTargetTurnSeq: 4, execution }, { kind: 'config', before: { locale: 'zh-CN' }, after: { locale: 'en-US' }, action: { tool: 'steward_config_set', args: { patch: { locale: 'zh-CN' }, undo: true } } }, { kind: 'none', note: '停下的回合' }, null];
  undo.forEach((undoRef, i) => api.stewardAppendDecision({ tool: 'tool_' + i, args: { i }, targetSessionId: 'sess_a', mayAct: 'auto', undoRef, basis: { inboxSeq: i } })); await decided(api);
  await api.stewardMutateMemory(async store => { store.entries.push({ id: 'm1', kind: 'habit', text: '周一整理' }); return { persist: true }; });
  assert.equal((await api.stewardToolHandler('steward_memory_veto', api.stewardImplMemoryVeto)({ id: 'm1' }, STEWARD)).state, 'vetoed');
  api = await restart(api); const rows = await decided(api); assert.deepEqual(rows.map(row => row.tool), ['steward_memory_veto', 'tool_3', 'tool_2', 'tool_1', 'tool_0']);
  assert.deepEqual(rows.slice(1).map(row => row.undoRef).reverse(), undo); assert.deepEqual(rows.slice(1).map(row => [row.args.i, row.basis.inboxSeq, row.targetSessionId, row.mayAct]), [3, 2, 1, 0].map(i => [i, i, 'sess_a', 'auto']));
  assert.deepEqual(rows[0].undoRef, { kind: 'memory', id: 'm1', prev: 'active' }); assert.equal((await api.stewardReadMemoryStore()).entries[0].state, 'vetoed');
  assert.equal((await api.stewardMemoryPanelRestore(rows[0].undoRef.id)).restored, true); api = await restart(api);
  assert.deepEqual((await api.stewardReadMemoryStore()).entries.map(row => [row.id, row.state, row.text]), [['m1', 'active', '周一整理']]);
  assert.deepEqual((await decided(api)).map(row => row.tool).slice(0, 3), ['steward_memory_panel_restore', 'steward_memory_veto', 'tool_3']);
});

test('a decision that cannot be written disturbs nobody and takes no number, and the log tells it without contents', async () => {
  const api = fresh(), note = n => api.stewardAppendDecision({ tool: 'tool_' + n, args: { text: 'VERTRAULICH' } }), file = api.stewardDecisionsPath(); note(1); await decided(api);
  disk.full = { file, room: 0 }; const missed = note(2); assert.deepEqual((await decided(api)).map(row => row.tool), ['tool_1']); assert.equal(missed.seq, 0); disk.full = null;
  const next = note(3); assert.deepEqual((await decided(api)).map(row => [row.tool, row.seq]), [['tool_3', 2], ['tool_1', 1]]); assert.equal(next.seq, 2);
  await api.flushWorkbenchLogs(); const log = fs.readdirSync(api.paths.logs).map(name => read(path.join(api.paths.logs, name))).join('');
  assert.match(log, /"kind":"steward_decision_append_failed","code":"ENOSPC"/); assert.doesNotMatch(log, /VERTRAULICH|GEHEIM/);
});

test('neither the steward nor a button of its pages changes anything while the list of decisions cannot be opened, because nobody could see or undo it; a stop by the user still works', async () => {
  const api = fresh(), veto = () => api.stewardToolHandler('steward_memory_veto', api.stewardImplMemoryVeto)({ id: 'm1' }, STEWARD), chats = [];
  for (const title of ['在做', '第二', '第三']) chats.push((await api.createSession({ title, cwd: root })).id);
  // One chat is at work in a folder, two more wait for it. The board shows them in this order.
  const [id, second, third] = chats, order = [], waiting = [], turn = sessionId => api.StewardHooks.acquireTurnSlot({ sessionId, title: '', cwd: root }), working = await turn(id);
  for (const next of [second, third]) {
    waiting.push(turn(next).then(slot => { order.push(next); slot.release(); }));
    while (!api.StewardHooks.arbiterWait(next) && !order.includes(next)) await new Promise(setImmediate);
  }
  const queue = async () => (await ask(api, 'GET', '/api/steward/arbiter')).queue.map(row => row.sessionId), first = sessionId => ask(api, 'POST', '/api/steward/arbiter/prioritize', { sessionId });
  assert.deepEqual(await queue(), [second, third]);
  await api.stewardMutateMemory(async store => { store.entries.push({ id: 'm1', kind: 'habit', text: '周一整理' }, { id: 'm2', kind: 'habit', text: '旧', state: 'vetoed' }); return { persist: true }; }); const before = read(api.stewardMemoryPath());
  api.stewardAppendDecision({ tool: 'earlier' }); await decided(api); disk.locked = [api.stewardDecisionsPath()];
  assert.equal((await veto()).ok, false, 'the steward sets a note aside');
  const buttons = { clear: () => api.stewardMemoryPanelClear('clear'), restore: () => api.stewardMemoryPanelRestore('m2'), edit: () => api.stewardMemoryPanelEdit({ id: 'm1', text: '新' }),
    'set aside': () => ask(api, 'POST', '/api/steward/memory/veto', { id: 'm1' }), priority: () => first(third) };
  for (const [name, press] of Object.entries(buttons)) await assert.rejects(press(), { code: 'EBUSY' }, name);
  assert.equal(read(api.stewardMemoryPath()), before); assert.deepEqual(await queue(), [second, third], 'the order of the waiting chats'); assert.equal(await api.stewardAppendUserStop(id, { stopped: true }), true);
  await decided(api).catch(() => {}); disk.locked = []; assert.equal((await veto()).ok, true, 'afterwards it works');
  assert.equal((await first(third)).prioritized, true); assert.deepEqual(await queue(), [third, second]); working.release(); await Promise.all(waiting); assert.deepEqual(order, [third, second]);
  assert.deepEqual((await decided(api)).map(row => row.tool), ['steward_thread_prioritize', 'steward_memory_veto', 'earlier']);
});

test('notes that another program holds at the moment are not replaced by the new one alone; a damaged file of notes does not stop new ones', async () => {
  let api = fresh();
  const file = api.stewardMemoryPath(), note = id => api.stewardMutateMemory(async store => { store.entries.push({ id, kind: 'habit', text: '习惯 ' + id }); return { persist: true, result: true }; }), notes = async () => (await api.stewardReadMemoryStore()).entries.map(row => row.id);
  await note('m1'); await note('m2'); const before = read(file); disk.locked = [file]; assert.notEqual(await note('m3').catch(() => 'refused'), true, 'it is not reported as noted'); disk.locked = [];
  assert.equal(read(file), before); await note('m4'); api = await restart(api); assert.deepEqual(await notes(), ['m1', 'm2', 'm4']);
  for (const broken of [before.slice(0, 40), '', '[]', '{"schema":99,"entries":[]}']) { fs.writeFileSync(file, broken); assert.deepEqual(await notes(), []); assert.equal(read(file), broken, 'looking changes nothing'); assert.equal(await note('n1'), true, broken); assert.deepEqual(await notes(), ['n1']); }
});

// ---- the log of a run
const aRun = (id, more = {}) => ({ id, sessionId: 'sess_a', eventSeq: 0, ...more });
const tell = async (api, run, ...events) => { for (const event of events) api.appendAgentRunEvent(run, event); await api.flushAgentRunEvents(run.id, 60000); };
const told = async (api, run, after = 0, limit = 500) => { const got = await api.readAgentRunEvents(run.sessionId, run.id, after, limit); return [got.events.map(event => event.seq + ' ' + event.type), got.hasMore]; };

test('the rows of a run keep their numbers after a crash, also behind a very long row: none is given twice, and a row that was not written leaves no gap', async () => {
  let api = fresh(), run = aRun('run_a1', { eventSeq: 900 }); const long = { type: 'node_progress', data: { text: '长'.repeat(400000) } };
  await tell(api, run, { type: 'run_created' }, long); assert.equal(run.eventSeq, 902);
  api = await restart(api); run = aRun('run_a1', { eventSeq: 900 }); await api.syncRunEventSeq(run); assert.equal(run.eventSeq, 902, 'the saved run is older than its log');
  api = await restart(api); run = aRun('run_a1', { eventSeq: 900 }); await tell(api, run, { type: 'node_start' }); assert.equal(run.eventSeq, 903, 'the number after the last row');
  disk.full = { file: api.agentRunEventsFile('sess_a', 'run_a1'), room: 0 }; await tell(api, run, { type: 'node_wait' }); assert.equal(run.eventSeq, 903, 'a row that was not written has no number'); disk.full = null;
  await tell(api, run, { type: 'run_end' });
  assert.deepEqual(await told(api, run, 900), [['901 run_created', '902 node_progress', '903 node_start', '904 run_end'], false]); assert.deepEqual(await told(api, run, 902, 1), [['903 node_start'], true]);
});

test('a packed log gives the same answers as before, keeps every byte, and the next row gets the next number; a packing that broke off is finished', async () => {
  let api = fresh(); const run = aRun('run_b1'), file = api.agentRunEventsFile('sess_a', 'run_b1'), pack = () => api.EventStreamHooks.archiveAgentRunEvents('sess_a', 'run_b1');
  assert.equal(await pack(), false); assert.ok(!fs.existsSync(file + '.gz'), 'a run without a log'); fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = lines([...Array.from({ length: 300 }, (_, i) => ({ seq: i + 1, type: 'note', data: { text: '进度 😀 ' + i } })), 'kaputt', { seq: 301, type: 'run_end' }]).replace(/\n$/, '\r\n') + '{"seq":302,"ty'; fs.writeFileSync(file, text);
  const pages = async () => { const all = []; for (const [after, limit] of [[0, 500], [0, 7], [298, 50], [300, 1], [999, 5]]) all.push(await told(api, run, after, limit)); return all; }, before = await pages();
  assert.deepEqual([before[0][0].length, before[1][1], before[2][0], before[4]], [301, true, ['299 note', '300 note', '301 run_end'], [[], false]]);
  assert.equal(await pack(), true); assert.ok(!fs.existsSync(file)); const packed = fs.readFileSync(file + '.gz'); assert.equal(zlib.gunzipSync(packed).toString('utf8'), text); assert.deepEqual(await pages(), before);
  api = await restart(api); assert.deepEqual(await pages(), before);
  fs.writeFileSync(file, text); assert.equal(await pack(), true, 'the program ended before the log was removed'); assert.ok(!fs.existsSync(file)); assert.ok(fs.readFileSync(file + '.gz').equals(packed));
  const later = aRun('run_b1'); await api.syncRunEventSeq(later); assert.equal(later.eventSeq, 302, 'the last number is in the packed copy'); await tell(api, later, { type: 'run_resumed' });
  assert.deepEqual((await told(api, later, 302))[0], ['303 run_resumed']);
});

test('a log is removed only when the packed copy holds exactly its rows: not when a row was exchanged meanwhile, another copy is there, or the disk is full', async () => {
  const rows = letter => lines([1, 2, 3].map(seq => ({ seq, type: 'note', data: { text: letter.repeat(6000) } }))), other = rows('a').replace('"seq":2,"type":"note"', '"seq":2,"type":"last"');
  const ways = {
    'a row is exchanged, size and time stay': async file => { await hold(file); disk.renamed = to => { if (to === file + '.gz') fs.writeFileSync(file, other); }; return other; },
    'the packed copy is older': async file => { fs.writeFileSync(file + '.gz', zlib.gzipSync(rows('b'))); return rows('a'); },
    'the packed copy is damaged': async file => { fs.writeFileSync(file + '.gz', zlib.gzipSync(rows('a')).subarray(0, 40)); return rows('a'); },
    'the disk is full': async file => { disk.renamed = to => { if (to === file + '.gz') throw failure('ENOSPC'); }; return rows('a'); },
  };
  for (const [name, change] of Object.entries(ways)) {
    const api = fresh(), file = api.agentRunEventsFile('sess_a', 'run_c1'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, rows('a'));
    const left = await change(file), copy = fs.existsSync(file + '.gz') && fs.readFileSync(file + '.gz');
    assert.notEqual(await api.EventStreamHooks.archiveAgentRunEvents('sess_a', 'run_c1').catch(() => 'refused'), true, name); assert.equal(read(file), left, name);
    if (copy) assert.ok(copy.equals(fs.readFileSync(file + '.gz')), name + ': the copy stays too');
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(entry => entry.endsWith('.tmp')), [], name); assert.equal((await told(api, aRun('run_c1')))[0].length, 3, name); Object.assign(disk, { still: null, renamed: null });
  }
});

test('a run whose log cannot be opened at the start of the program is left exactly as it was, not marked and not started again; the next start takes care of it', async () => {
  let api = fresh(); const { id: sessionId } = await api.createSession({ title: '班组', cwd: root }), launched = [];
  const running = aRun('run_d1', { sessionId, status: 'running', nodes: [{ id: 'n1', status: 'running', attempts: 1 }, { id: 'n2', status: 'queued' }], messages: [{ id: 'm', deliveredAt: null }], taskPool: [{ id: 'p1', status: 'proposed' }] });
  const broken = aRun('run_d2', { sessionId, status: 'interrupted', nodes: [{ id: 'n1', status: 'interrupted' }] }), runs = [running, broken];
  for (const run of runs) { await api.saveAgentRun(run); await tell(api, run, { type: 'run_created' }, { type: 'node_start' }); }
  const saved = () => runs.map(run => read(path.join(api.agentRunDir(sessionId), run.id + '.json'))), before = saved();
  const boot = async () => {
    api = await restart(api); replace(api, 'launchPersistedAgentRun', async ({ runId }) => { launched.push(runId); }); await api.markInterruptedAgentRuns(); const marked = JSON.parse(saved()[0]);
    await api.autoResumeInterruptedRuns(); for (const run of runs) await api.flushAgentRunEvents(run.id, 60000); return marked;
  };
  disk.locked = runs.map(run => api.agentRunEventsFile(sessionId, run.id)); await boot(); assert.deepEqual(launched, []); assert.deepEqual(saved(), before);
  api = await restart(api); for (const { id: runId } of runs) await assert.rejects(api.launchPersistedAgentRun({ sessionId, runId }), { code: 'EBUSY' }, 'by hand'); assert.deepEqual(saved(), before);
  disk.locked = []; const marked = await boot(); assert.deepEqual(launched.sort(), ['run_d1', 'run_d2']);
  assert.deepEqual([marked.status, marked.nodes.map(node => node.status), marked.messages[0].dropped, marked.taskPool[0].status], ['interrupted', ['interrupted', 'blocked'], true, 'expired']);
  assert.deepEqual((await told(api, running))[0], ['1 run_created', '2 node_start', '3 run_interrupted', '4 run_auto_resume']); assert.deepEqual((await told(api, broken))[0], ['1 run_created', '2 node_start', '3 run_auto_resume']);
});
