'use strict';
// Files that grow row by row, after a power cut, on a full disk, while somebody reads them, and when old ones are cleaned away: the log, the
// events of a team run, the inbox of the steward. No row is welded to half a row, none is written twice, none is thrown away unseen, and one
// place that cannot be cleaned does not stop the others. Real functions of the program on an invented data folder.
require('../lib/self-isolate-home');
const runner = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 半行-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, '数据')));
const api = require('../lib/server-internals').loadServerInternals(['paths', 'logEvent', 'flushWorkbenchLogs', 'readWorkbenchAudit', 'readLogTailSnapshot', 'storageSweep', 'appendAgentRunEvent', 'flushAgentRunEvents',
  'readAgentRunEvents', 'agentRunEventsFile', 'agentRunFile', 'AGENT_RUN_TERMINAL', 'STORAGE_ARCHIVE_TERMINAL', 'repairMissionChangeTornTail', 'stewardAppendInboxRows', 'stewardReadInboxRows', 'stewardInboxPath', 'stewardTickOnce', 'syncRunEventSeq'], { withEval: true });
api.__eval('ask => { readConfig = ask; }')(async () => ({ stewardEnabledV1: true }));     // without this the real CLI would be looked for on each run
fs.mkdirSync(api.paths.logs, { recursive: true }); fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 7 }));
const test = (name, body) => runner.test(name, { timeout: 120000 }, body);     // only so that a broken program fails here instead of hanging
const real = { appendFile: fsp.appendFile, stat: fsp.stat }, pause = ms => new Promise(resolve => setTimeout(resolve, ms)), now = () => new Date().toISOString();
runner.afterEach(() => { Object.assign(fsp, real); });
runner.after(async () => { Object.assign(fsp, real); await api.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const LOG = () => path.join(api.paths.logs, 'workbench-' + now().slice(0, 10) + '.ndjson'), written = () => api.flushWorkbenchLogs({ allowFailure: true });
const log = async kind => { api.logEvent({ kind }); await written(); }, kinds = async () => (await api.readWorkbenchAudit(50)).map(row => row.type).sort();
const RUN = { id: 'run_a1', sessionId: 'sess_a' }, event = async (run, type) => { api.appendAgentRunEvent(run, { type }); await api.flushAgentRunEvents(run.id, 60000); };
const events = async run => (await api.readAgentRunEvents(run.sessionId, run.id, 0, 500)).events.map(row => row.type);
const inbox = (...numbers) => api.stewardAppendInboxRows(numbers.map(n => ({ inboxSeq: n, kind: 'done', sessionId: 'sess_a', seq: n, at: now(), payload: {}, count: 1 }))), box = async () => (await api.stewardReadInboxRows()).map(row => row.inboxSeq);

test('after half a last row, the next row of the log and of a team run is a row of its own', async () => {
  await log('one'); fs.appendFileSync(LOG(), '{"kind":"ha'); await log('two'); await log('three'); assert.deepEqual((await kinds()).filter(kind => ['one', 'two', 'three'].includes(kind)), ['one', 'three', 'two']);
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
  let going = true, added = 0; const writer = (async () => { while (going) { api.logEvent({ kind: 'live', n: added++ }); await pause(15); } })();
  try { for (let i = 0; i < 25 || added <= 10; i++) { const { lines } = await api.readLogTailSnapshot(50); assert.ok(lines.length); await api.readWorkbenchAudit(20); } } finally { going = false; await writer; }
  assert.ok(added > 10, 'there was something to disturb the reading: ' + added); await written();
});

test('reading a log goes to the disk block by block and not once for each row; rows longer than a block come out whole', async t => {
  const file = path.join(api.paths.logs, 'workbench-2020-01-01.ndjson'), rows = Array.from({ length: 3000 }, (_, i) => JSON.stringify({ kind: 'viele', n: i, text: i % 500 ? '😀 ' + i : '长'.repeat(50000) })), journal = api.__eval('file => workbenchAuditJournal(file)')(file); fs.writeFileSync(file, rows.join('\n') + '\n\n' + '{"half":');
  const open = fsp.open; let reads = 0; t.after(() => { fsp.open = open; fs.unlinkSync(file); }); fsp.open = async (...args) => { const handle = await open(...args), read = handle.read.bind(handle); handle.read = (...rest) => { reads++; return read(...rest); }; return handle; };
  assert.equal((await journal.readWindow(1e9, 1e9)).text, fs.readFileSync(file, 'utf8')); assert.ok(reads < 200, reads + ' reads'); reads = 0;
  const seen = []; await journal.readWindow(1e9, 1e9, { visit: row => { seen.push(row); } }); assert.deepEqual(seen.slice(0, 3000), rows); assert.ok(reads < 200, reads + ' reads'); assert.ok((await journal.readWindow(1000, 1000)).text.endsWith(rows.at(-1) + '\n\n{"half":'));
});

test('a file that is written anew while it is read is refused, also when the new one is longer', async () => {
  const file = LOG(); await log('davor'); await log('davor'); const old = fs.readFileSync(file, 'utf8');
  for (const [what, text] of Object.entries({ 'longer, other rows': old.replace(/davor/g, 'danach') + old, 'the end is another one': old.slice(0, -30) + 'x'.repeat(200) + '\n', 'the same length': old.replace(/davor/g, 'jetzt') })) {
    fs.writeFileSync(file, old); fs.utimesSync(file, 1e9, 1e9);     // two writes within one tick of the clock would look like one
    let looks = 0; fsp.stat = async (name, options) => { if (String(name) === file && options?.bigint && ++looks === 2) fs.writeFileSync(file, text); return real.stat(name, options); };
    await assert.rejects(api.readLogTailSnapshot(5), { code: 'work_data_journal.source_changed' }, what); fsp.stat = real.stat; assert.ok(looks > 1, what);
  }
  fs.writeFileSync(file, old); assert.ok((await api.readLogTailSnapshot(5)).lines.length);
});

// Linux gives a file its new time a moment before its new size. Whichever look at the file meets that moment, the reading goes on.
test('a row that is just being added, when the time of the file is new already and its size is not, does not stop the reading', async () => {
  const file = LOG(), journal = api.__eval('file => workbenchAuditJournal(file)')(file);
  const read = { once: async () => (await api.readLogTailSnapshot(5)).lines.length, 'and checked again': async () => { const got = await journal.readProof(1e9, 1e9); await got.check(); return got.text.length; } };
  for (const [name, work] of Object.entries(read)) {
    await log('davor'); let looks = 0, at = 0;
    const watched = async (one, options) => {
      const stat = await real.stat(one, options); if (String(one) !== file || !options?.bigint || ++looks !== at) return stat;
      fs.appendFileSync(file, '{"kind":"dazu"}\n'); return Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { mtimeNs: stat.mtimeNs + 1n, ctimeNs: stat.ctimeNs + 1n });
    };
    fsp.stat = watched; assert.ok(await work()); const all = looks; assert.ok(all >= (name === 'once' ? 3 : 6), name + ': ' + all + ' looks');
    for (at = 2; at <= all; at++) { looks = 0; assert.ok(await work(), `${name}, look ${at}`); assert.ok(looks > all, 'it was looked at once more'); }
    fsp.stat = real.stat;
  }
});

test('a failed write takes back only its own beginning: a row that another process added to the same log stays', async () => {
  const file = path.join(root, 'zwei.ndjson'), owner = api.__eval('file => WorkDataJournals.create({ file, context: { kind: "steward-decisions", sessionId: "steward" }, enabled: async () => false })')(file), full = () => { throw Object.assign(Error('full'), { code: 'ENOSPC' }); };
  await owner.append(['{"n":1}'], () => real.appendFile(file, '{"n":1}\n')); await assert.rejects(owner.append(['{"n":2}', '{"n":3}'], async () => { await real.appendFile(file, '{"n":2}\n{"n'); full(); }), { code: 'ENOSPC' }); assert.equal(fs.readFileSync(file, 'utf8'), '{"n":1}\n');
  await assert.rejects(owner.append(['{"n":2}'], async () => { await real.appendFile(file, '{"o":9}\n'); full(); }), { code: 'ENOSPC' }); assert.equal(fs.readFileSync(file, 'utf8'), '{"n":1}\n{"o":9}\n');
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

test('a run that failed or was stopped is packed after its days, the others are not, and packed events stay readable', async () => {
  const stay = ['interrupted', 'partial', 'succeeded']; assert.deepEqual([...api.AGENT_RUN_TERMINAL].filter(status => !api.STORAGE_ARCHIVE_TERMINAL.has(status)).sort(), stay);
  for (const [n, status] of [...api.AGENT_RUN_TERMINAL].entries()) {
    const run = { id: 'run_b' + n, sessionId: 'sess_pack', eventSeq: 0 }; await event(run, 'eins'); await event(run, 'zwei'); const file = ended(run, status); await pack();
    assert.deepEqual([fs.existsSync(file), fs.existsSync(file + '.gz')], stay.includes(status) ? [true, false] : [false, true], status); assert.deepEqual(await events(run), ['eins', 'zwei'], status);
  }
});

test('closing the program or a backup does not wait until all old runs are packed: the cleaner stops after the one at hand, the next start goes on', async t => {
  const dir = 'sess_viele', packed = () => fs.readdirSync(path.join(api.paths.agentRuns, dir)).filter(name => name.endsWith('.gz')).length, hooks = api.__eval('() => WorkDataMaintenanceHooks')(), was = hooks.accepting; t.after(() => { hooks.accepting = was; });
  for (let n = 0; n < 4; n++) { const run = { id: 'run_v' + n, sessionId: dir, eventSeq: 0 }; await event(run, 'eins'); ended(run, 'failed'); }
  hooks.accepting = () => packed() < 1; await pack(); assert.equal(packed(), 1); hooks.accepting = was; await pack(); assert.equal(packed(), 4);
});

test('a packed run that is tried again: its earlier events are still shown, new ones follow, and it is packed again', async () => {
  const run = { id: 'run_c1', sessionId: 'sess_again', eventSeq: 0 }; await event(run, 'eins'); await event(run, 'zwei'); const file = ended(run, 'failed'); await pack(); assert.equal(fs.existsSync(file), false);
  const again = { id: run.id, sessionId: run.sessionId, eventSeq: 0 }; await event(again, 'nochmal'); assert.equal(again.eventSeq, 3); assert.deepEqual(await events(run), ['eins', 'zwei', 'nochmal']);
  ended(run, 'failed'); await pack(); assert.deepEqual([fs.existsSync(file), fs.existsSync(file + '.gz')], [false, true]); assert.deepEqual(await events(run), ['eins', 'zwei', 'nochmal']);
});

test('a pack that another program holds for a while is not taken for a damaged one: the run tells everything in the end, and no number is used twice', async () => {
  const run = { id: 'run_h1', sessionId: 'sess_held', eventSeq: 0 }; await event(run, 'eins'); await event(run, 'zwei'); const file = ended(run, 'failed'); await pack(); const again = { id: run.id, sessionId: run.sessionId, eventSeq: 0 }, read = fsp.readFile, open = fsp.open, busy = name => { if (String(name) === file + '.gz') throw Object.assign(Error('EBUSY'), { code: 'EBUSY' }); };
  fsp.readFile = async (name, ...rest) => { busy(name); return read(name, ...rest); }; fsp.open = async (name, ...rest) => { busy(name); return open(name, ...rest); }; try { await event(again, 'verpasst'); } finally { Object.assign(fsp, { readFile: read, open }); } assert.equal(fs.existsSync(file), false, 'no second file beside a sound pack');
  await event(again, 'danach'); assert.deepEqual((await events(run)).filter(type => type !== 'verpasst'), ['eins', 'zwei', 'danach']); const numbers = (await api.readAgentRunEvents(run.sessionId, run.id, 0, 500)).events.map(row => row.seq); assert.equal(new Set(numbers).size, numbers.length); ended(run, 'failed'); await pack(); assert.ok(fs.existsSync(file + '.gz') && !fs.existsSync(file));
  // Held only while the highest number is looked for, and free again right after it.
  let left = 5; const third = { id: run.id, sessionId: run.sessionId, eventSeq: 0 }, once = name => { if (String(name) === file + '.gz' && left-- > 0) throw Object.assign(Error('EBUSY'), { code: 'EBUSY' }); }; fsp.readFile = async (name, ...rest) => { once(name); return read(name, ...rest); }; fsp.open = async (name, ...rest) => { once(name); return open(name, ...rest); };
  try { await event(third, 'vielleicht'); await event(third, 'zuletzt'); } finally { Object.assign(fsp, { readFile: read, open }); } const all = (await api.readAgentRunEvents(run.sessionId, run.id, 0, 500)).events; assert.equal(new Set(all.map(row => row.seq)).size, all.length, 'every number once: ' + all.map(row => row.seq + row.type)); assert.equal(all.at(-1).type, 'zuletzt');
});

test('a packed run is unpacked before it is started again, so a program that takes the pack a moment later costs no event; while it is held the start is refused', async () => {
  const run = { id: 'run_h2', sessionId: 'sess_held', eventSeq: 0 }; await event(run, 'eins'); await event(run, 'zwei'); const file = ended(run, 'failed'); await pack(); const again = { id: run.id, sessionId: run.sessionId, eventSeq: 0 }, read = fsp.readFile, open = fsp.open, busy = name => { if (String(name) === file + '.gz') throw Object.assign(Error('EBUSY'), { code: 'EBUSY' }); };
  const lock = () => { fsp.readFile = async (name, ...rest) => { busy(name); return read(name, ...rest); }; fsp.open = async (name, ...rest) => { busy(name); return open(name, ...rest); }; }, free = () => Object.assign(fsp, { readFile: read, open });
  try { lock(); await assert.rejects(api.syncRunEventSeq(again, { unpack: true }), { code: 'storage.read_failed' }); assert.equal(fs.existsSync(file), false); free(); await api.syncRunEventSeq(again, { unpack: true }); assert.equal(again.eventSeq, 2); lock(); await event(again, 'nochmal'); await event(again, 'danach'); } finally { free(); }
  assert.deepEqual(await events(run), ['eins', 'zwei', 'nochmal', 'danach']);
});

test('what an older version left after such a run is put together, and it no longer stops the cleaning', async () => {
  const run = { id: 'run_c2', sessionId: 'sess_older', eventSeq: 0 }, row = (seq, type) => JSON.stringify({ seq, ts: now(), runId: run.id, type }) + '\n', file = ended(run, 'failed');
  fs.writeFileSync(file + '.gz', zlib.gzipSync(row(1, 'eins') + row(2, 'zwei'))); fs.writeFileSync(file, row(3, 'drei')); await pack();
  assert.equal(fs.existsSync(file), false); assert.deepEqual(await events(run), ['eins', 'zwei', 'drei']);
  // Two files that contradict each other are left alone.
  fs.writeFileSync(file, row(1, 'anders')); await assert.rejects(pack(), { code: 'work_data_journal.archive_mismatch' }); assert.equal(fs.readFileSync(file, 'utf8').includes('anders'), true); fs.rmSync(file); assert.deepEqual(await events(run), ['eins', 'zwei', 'drei']);
});

test('a packing that broke off after such a run is finished by the next one; a damaged pack is left alone and does not silence the run', async () => {
  const run = { id: 'run_c3', sessionId: 'sess_broken', eventSeq: 0 }, row = (seq, type) => JSON.stringify({ seq, ts: now(), runId: run.id, type }) + '\n', file = ended(run, 'failed'), unlink = fsp.unlink;
  fs.writeFileSync(file + '.gz', zlib.gzipSync(row(1, 'eins'))); fs.writeFileSync(file, row(2, 'zwei')); fsp.unlink = async name => { if (String(name) === file) throw Object.assign(Error('busy'), { code: 'EBUSY' }); return unlink(name); }; await pack(); fsp.unlink = unlink;
  assert.equal(fs.existsSync(file), true); await pack(); assert.equal(fs.existsSync(file), false); assert.deepEqual(await events(run), ['eins', 'zwei']);
  const other = { id: 'run_c4', sessionId: 'sess_broken', eventSeq: 0 }, gone = ended(other, 'failed') + '.gz'; fs.writeFileSync(gone, Buffer.alloc(64)); await event(other, 'geht weiter'); assert.deepEqual(await events(other), ['geht weiter']); assert.equal(fs.statSync(gone).size, 64);
});
