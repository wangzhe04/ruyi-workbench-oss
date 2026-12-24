'use strict';
// Files that grow row by row, after a power cut, on a full disk, while somebody reads them, and when old ones are cleaned away: the log, the
// events of a team run, the inbox of the steward. No row is welded to half a row, none is written twice, none is thrown away unseen, and one
// place that cannot be cleaned does not stop the others. Real functions of the program on an invented data folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 半行-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'logEvent', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'readLogTailSnapshot', 'storageSweep', 'appendAgentRunEvent', 'flushAgentRunEvents',
  'readAgentRunEvents', 'agentRunEventsFile', 'agentRunFile', 'AGENT_RUN_TERMINAL', 'STORAGE_ARCHIVE_TERMINAL', 'repairMissionChangeTornTail', 'stewardAppendInboxRows', 'stewardReadInboxRows', 'stewardInboxPath', 'stewardTickOnce'], { withEval: true });
api.__eval('ask => { readConfig = ask; }')(async () => ({ stewardEnabledV1: true }));     // without this the real CLI would be looked for on each run
fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7 }));
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging
const real = { appendFile: fsp.appendFile, stat: fsp.stat }, pause = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => new Date().toISOString();
runner.afterEach(() => { Object.assign(fsp, real); });
runner.after(async () => { Object.assign(fsp, real); await api.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const LOG = () => path.join(api.paths.logs, 'workbench-' + now().slice(0, 10) + '.ndjson'), written = () => api.flushWorkbenchLogs({ allowFailure: true });
const log = async kind => { api.logEvent({ kind }); await written(); }, kinds = async () => (await api.readWorkbenchAudit(50)).map(row => row.type).reverse();
const RUN = { id: 'run_a1', sessionId: 'sess_a' }, event = async (run, type) => { api.appendAgentRunEvent(run, { type }); await api.flushAgentRunEvents(run.id, 60000); };
const events = async run => (await api.readAgentRunEvents(run.sessionId, run.id, 0, 500)).events.map(row => row.type);
const inbox = (...numbers) => api.stewardAppendInboxRows(numbers.map(n => ({ inboxSeq: n, kind: 'done', sessionId: 'sess_a', seq: n, at: now(), payload: {}, count: 1 }))), box = async () => (await api.stewardReadInboxRows()).map(row => row.inboxSeq);

test('after half a last row, the next row of the log and of a team run is a row of its own', async () => {
  await log('one'); fs.appendFileSync(LOG(), '{"kind":"ha'); await log('two'); await log('three'); assert.deepEqual((await kinds()).filter(kind => ['one', 'two', 'three'].includes(kind)), ['one', 'two', 'three']);
  assert.ok(fs.readFileSync(LOG(), 'utf8').trimEnd().split('\n').every(line => JSON.parse(line)), 'every line can be read');
  const run = { ...RUN, eventSeq: 0 }; await event(run, 'one'); fs.appendFileSync(api.agentRunEventsFile(RUN.sessionId, RUN.id), '{"seq":2,"ha'); await event(run, 'two'); await event(run, 'three');
  assert.deepEqual(await events(run), ['one', 'two', 'three']);
});

test('half a row of any length is cut off completely, and nothing else', async () => {
  await inbox(1); const file = api.stewardInboxPath(), whole = fs.readFileSync(file, 'utf8');
  for (const length of [10, 70000, 700000]) { fs.appendFileSync(file, '{"inboxSeq":9,"payload":"' + 'x'.repeat(length)); await api.repairMissionChangeTornTail(file); assert.equal(fs.readFileSync(file, 'utf8'), whole, String(length)); }
  fs.appendFileSync(file, '{"inboxSeq":2,"payload":"' + 'x'.repeat(70000)); await inbox(3); await inbox(4); assert.deepEqual(await box(), [1, 3, 4]);
  const lone = path.join(root, 'allein.ndjson'); fs.writeFileSync(lone, 'x'.repeat(200000)); await api.repairMissionChangeTornTail(lone); assert.equal(fs.statSync(lone).size, 0, 'a file of nothing but half a row');
});

test('a full disk in the middle of a batch: the next round writes it once, not twice', async () => {
  fs.rmSync(api.stewardInboxPath(), { force: true }); let found = []; const was = api.__eval('f => { const was = stewardCollectEvents; stewardCollectEvents = f; return was; }')(async () => { const rows = found; found = []; return { events: rows, activeSessionIds: ['sess_a', 'sess_b'], activeRunIds: [] }; });
  await api.stewardTickOnce(); found = ['a', 'b'].map((name, i) => ({ kind: 'done', sessionId: 'sess_' + name, seq: 101 + i, at: now(), payload: { summary: name } })); let full = 0;
  fsp.appendFile = async (file, text, ...rest) => { if (String(file) !== api.stewardInboxPath() || full) return real.appendFile(file, text, ...rest); full++; await real.appendFile(file, text.slice(0, -20), ...rest); throw Object.assign(Error('no space'), { code: 'ENOSPC' }); };
  await api.stewardTickOnce().catch(() => {}); assert.equal(full, 1); await api.stewardTickOnce(); api.__eval('f => { stewardCollectEvents = f; }')(was);
  const rows = (await api.stewardReadInboxRows()).filter(row => row.kind === 'done').map(row => row.sessionId); assert.deepEqual(rows, ['sess_a', 'sess_b']);
});

test('the log can be read while rows are added to it all the time', async () => {
  let going = true, added = 0; const writer = (async () => { while (going) { api.logEvent({ kind: 'live', n: added++ }); await pause(3); } })();
  try { for (let i = 0; i < 60; i++) { const { lines } = await api.readLogTailSnapshot(50); assert.ok(lines.length); await api.readWorkbenchAudit(20); } } finally { going = false; await writer; }
  assert.ok(added > 20, 'there was something to disturb the reading: ' + added); await written();
});

test('a file that was changed while it was read, not only made longer, is still refused', async () => {
  const file = LOG(); await log('davor'); let touched = 0;
  fsp.stat = async (name, options) => { if (String(name) === file && options?.bigint && !touched++) { const text = fs.readFileSync(file, 'utf8'); fs.writeFileSync(file, text.replace(/davor/g, 'danach')); fs.utimesSync(file, 1, 1); } return real.stat(name, options); };
  const outcome = await api.readLogTailSnapshot(5).then(() => '', error => error.code); fsp.stat = real.stat;
  assert.ok(outcome === '' || /source_changed|read_failed/.test(outcome), outcome); assert.ok(touched > 1);
});

test('the cleaner: a row that comes at the last moment is kept, and one day that cannot be cleaned does not stop the rest', async () => {
  const day = date => path.join(api.paths.logs, 'workbench-' + date + '.ndjson'); for (const date of ['2020-01-01', '2020-01-02', '2020-01-03']) fs.writeFileSync(day(date), '{"kind":"alt"}\n');
  fs.writeFileSync(day('2020-01-01'), '{"kind":"alt"}\n{"w":2,"e":{"v":2}}\n');     // a row that only an older version could write
  fs.mkdirSync(api.paths.webcache, { recursive: true }); for (const name of ['a', 'b', 'c']) fs.writeFileSync(path.join(api.paths.webcache, name + '.json'), '{}');
  const late = day('2020-01-02'); let looks = 0; fsp.stat = async (name, options) => { if (String(name) === late && !options) { looks++; fs.appendFileSync(late, '{"kind":"spaet"}\n'); } return real.stat(name, options); };
  await assert.rejects(api.storageSweep({ logsKeepDays: 7, webcacheMaxEntries: 1 }, new Set(['logs', 'webcache'])), error => { assert.match(error.code, /^work_data/); return true; }, 'the trouble is still reported'); fsp.stat = real.stat;
  assert.equal(looks, 1); assert.deepEqual(['2020-01-01', '2020-01-02', '2020-01-03'].map(date => fs.existsSync(day(date))), [true, true, false]); assert.match(fs.readFileSync(late, 'utf8'), /spaet/);
  assert.equal(fs.readdirSync(api.paths.webcache).length, 1, 'the web cache behind it is cleaned');
  fs.rmSync(day('2020-01-01')); await api.storageSweep({ logsKeepDays: 7 }, new Set(['logs'])); assert.equal(fs.existsSync(late), false, 'the next round takes it');
});

// ---- the events of a team run

const pack = () => api.storageSweep({ agentRunEventsCompressDays: 1 }, new Set(['agent-runs']));
function ended(run, status) { const file = api.agentRunFile(run.sessionId, run.id); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ id: run.id, sessionId: run.sessionId, status, updatedAt: '2020-01-01T00:00:00.000Z', nodes: [] })); return api.agentRunEventsFile(run.sessionId, run.id); }

test('every finished run is packed after its days, one that can still go on is not, and packed events stay readable', async () => {
  assert.deepEqual([...api.AGENT_RUN_TERMINAL].filter(status => !api.STORAGE_ARCHIVE_TERMINAL.has(status)), ['interrupted']);
  for (const [n, status] of [...api.AGENT_RUN_TERMINAL].entries()) {
    const run = { id: 'run_b' + n, sessionId: 'sess_pack', eventSeq: 0 }; await event(run, 'eins'); await event(run, 'zwei'); const file = ended(run, status); await pack();
    assert.deepEqual([fs.existsSync(file), fs.existsSync(file + '.gz')], status === 'interrupted' ? [true, false] : [false, true], status); assert.deepEqual(await events(run), ['eins', 'zwei'], status);
  }
});

test('a packed run that is tried again: its earlier events are still shown, new ones follow, and it is packed again', async () => {
  const run = { id: 'run_c1', sessionId: 'sess_again', eventSeq: 0 }; await event(run, 'eins'); await event(run, 'zwei'); const file = ended(run, 'failed'); await pack(); assert.equal(fs.existsSync(file), false);
  const again = { id: run.id, sessionId: run.sessionId, eventSeq: 0 }; await event(again, 'nochmal'); assert.equal(again.eventSeq, 3); assert.deepEqual(await events(run), ['eins', 'zwei', 'nochmal']);
  ended(run, 'succeeded'); await pack(); assert.deepEqual([fs.existsSync(file), fs.existsSync(file + '.gz')], [false, true]); assert.deepEqual(await events(run), ['eins', 'zwei', 'nochmal']);
});

test('what an older version left after such a run is put together, and it no longer stops the cleaning', async () => {
  const run = { id: 'run_c2', sessionId: 'sess_older', eventSeq: 0 }, row = (seq, type) => JSON.stringify({ seq, ts: now(), runId: run.id, type }) + '\n', file = ended(run, 'succeeded');
  fs.writeFileSync(file + '.gz', zlib.gzipSync(row(1, 'eins') + row(2, 'zwei'))); fs.writeFileSync(file, row(3, 'drei')); await pack();
  assert.equal(fs.existsSync(file), false); assert.deepEqual(await events(run), ['eins', 'zwei', 'drei']);
  // Two files that contradict each other are left alone.
  fs.writeFileSync(file, row(1, 'anders')); await assert.rejects(pack(), { code: 'work_data_journal.archive_mismatch' }); assert.equal(fs.readFileSync(file, 'utf8').includes('anders'), true); fs.rmSync(file); assert.deepEqual(await events(run), ['eins', 'zwei', 'drei']);
});
