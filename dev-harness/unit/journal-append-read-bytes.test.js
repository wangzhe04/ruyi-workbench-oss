'use strict';
// 没开加密时,往日志末尾追加一行读多少盘,不能随文件变长(155 号文 BS-02)。
// 旧实现每次追加都从头扫描整个文件(代理运行事件一次扫三遍):5 万行的日志追加一行要读几十 MB。
//
// 判据是【实际读到的字节数】,不是耗时:数的是源码走的 fs/promises 的 open().read()、readFile。
// 省掉的只是重复扫描,「文件已经变成密文就拒绝写明文」必须照旧,所以后半段全是换文件的用例。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto'), fs = require('node:fs'), fsp = require('node:fs/promises');
const os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const { functionBlock } = require('../lib/source-slice');
const { loadWorkDataJournals } = require('../lib/work-data-journals-fixture');

const APPENDS = 100, PER_APPEND_LIMIT = 64 * 1024;

function countingIo() {
  const counter = { bytes: 0, opens: 0 }, frozen = new Map();
  const io = { ...fsp,
    stat: async (file, options) => frozen.get(file) || fsp.stat(file, options),
    readFile: async (...args) => { const value = await fsp.readFile(...args); counter.bytes += Buffer.byteLength(value); return value; },
    open: async (file, mode, ...rest) => {
      const handle = await fsp.open(file, mode, ...rest); counter.opens++;
      return new Proxy(handle, { get(target, property) {
        if (property === 'read') return async (...args) => { const result = await target.read(...args); counter.bytes += result.bytesRead; return result; };
        if (property === 'stat' && frozen.has(file)) return async () => frozen.get(file);
        const value = Reflect.get(target, property); return typeof value === 'function' ? value.bind(target) : value;
      } });
    } };
  return { io, counter, freeze: async file => frozen.set(file, await fsp.stat(file, { bigint: true })) };
}
function fixture(t, kind = 'steward-decisions') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-journal-bytes-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const counted = countingIo(), shared = loadWorkDataJournals({ io: counted.io }), key = crypto.randomBytes(32);
  const state = { enabled: false, acquires: 0 }, file = path.join(dir, 'journal.ndjson'), instanceId = 'c'.repeat(32);
  const context = { sessionId: 'steward', kind };
  const keys = { snapshot: async () => { state.acquires++; return { key: Buffer.from(key), instanceId, release: () => {} }; } };
  const journal = shared.WorkDataJournals.create({ file, context, keys, enabled: async () => state.enabled, writeJson: shared.atomicWriteJson });
  const append = (rows, operation) => journal.append(rows, () => fsp.appendFile(file, rows.join('\n') + '\n'), operation);
  const seal = (text, ordinal = 0) => JSON.stringify({ w: 2, e: shared.WorkDataCrypto.seal(text, key,
    { purpose: 'queue', instanceId, schema: 2, scopeId: 'steward', recordId: kind + ':' + ordinal, seq: ordinal }) });
  return { dir, file, state, journal, append, seal, shared, ...counted };
}
const line = seq => JSON.stringify({ seq, at: '2026-12-23T00:00:00.000Z', tool: 'steward_probe', text: '第 ' + seq + ' 行 ' + 'x'.repeat(280) });
const seed = (file, count) => fsp.writeFile(file, Array.from({ length: count }, (_, index) => line(index + 1)).join('\n') + '\n');

test('100 plain appends read about the same amount from a file of 1,000 and of 50,000 lines', async t => {
  const read = {};
  for (const count of [1000, 50000]) {
    const f = fixture(t); await seed(f.file, count);
    await f.append([line(count + 1)]);                       // 本进程第一次碰这个文件:允许整份扫一遍
    f.counter.bytes = 0;
    for (let index = 0; index < APPENDS; index++) await f.append([line(count + 2 + index)]);
    read[count] = f.counter.bytes;
    assert.equal((await fsp.readFile(f.file, 'utf8')).trimEnd().split('\n').length, count + 1 + APPENDS);
    assert.equal(f.state.acquires, 0, '没开加密时不取密钥');
  }
  t.diagnostic('bytes read by ' + APPENDS + ' appends: ' + JSON.stringify(read));
  assert.ok(read[50000] <= read[1000] * 1.1 + 4096, 'bytes read must not grow with the file: ' + JSON.stringify(read));
  assert.ok(read[50000] / APPENDS <= PER_APPEND_LIMIT, 'one append reads at most ' + PER_APPEND_LIMIT + ' bytes, got ' + read[50000] / APPENDS);
});

test('100 agent run events read about the same amount, and one event scans a long log at most once', async t => {
  const source = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/08-agent-runs.js'), 'utf8');
  const boot = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/00-boot.js'), 'utf8');
  const names = ['agentRunEventsFile', 'agentRunEventsJournal', 'agentRunEventsArchiveStore', 'agentRunEventsArchiveText',
    'agentRunEventWindow', 'syncRunEventSeqWithin', 'syncRunEventSeq', 'unpackAgentRunEvents', 'appendAgentRunEvent', 'flushAgentRunEvents', 'parseEventWindow', 'readAgentRunEvents'];
  const read = {};
  for (const count of [1000, 50000]) {
    const f = fixture(t), logs = [], run = { id: 'run_a1', sessionId: 'sess_a', eventSeq: 0 };
    const api = vm.runInNewContext([functionBlock(boot, 'runKeyedChain'),
      'const agentRunEventChains=new Map(),AGENT_RUN_EVENTS_TAIL_BYTES=512*1024,AGENT_RUN_EVENTS_PAGE_MAX=500;',
      ...names.map(name => functionBlock(source, name)), '({appendAgentRunEvent,flushAgentRunEvents,agentRunEventsFile,readAgentRunEvents,syncRunEventSeq})'].join('\n'),
    { ...f.shared, atomicWriteJson: f.shared.atomicWriteJson, require, Buffer, path, fsp: f.io, zlib: require('node:zlib'), setTimeout, clearTimeout,
      agentRunDir: () => f.dir, safeSessionId: value => value, nowIso: () => new Date().toISOString(), logEvent: row => logs.push(row),
      safeJsonParse: (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } },
      readConfig: async () => ({ workDataEncryptionV1: false }), sessionAssociatedSaveIsTombstoned: () => false,
      readFileTail: async (file, max) => { const handle = await f.io.open(file, 'r'); try { const { size } = await handle.stat();
        const buf = Buffer.alloc(Math.min(size, max)), { bytesRead } = await handle.read(buf, 0, buf.length, size - buf.length); return { buf, bytesRead }; } finally { await handle.close(); } } });
    const file = api.agentRunEventsFile(run.sessionId, run.id); await seed(file, count);
    const size = (await fsp.stat(file)).size;
    f.counter.bytes = 0; api.appendAgentRunEvent(run, { type: 'node_start' }); await api.flushAgentRunEvents(run.id, 60000);
    assert.equal(run.eventSeq, count + 1, 'the first event continues after the last sequence on disk');
    assert.ok(f.counter.bytes <= size + 768 * 1024, 'the first event scans the log once, not three times: ' + f.counter.bytes + ' of ' + size);
    f.counter.bytes = 0;
    for (let index = 0; index < APPENDS; index++) api.appendAgentRunEvent(run, { type: 'node_progress', index });
    await api.flushAgentRunEvents(run.id, 60000);
    read[count] = f.counter.bytes; assert.equal(run.eventSeq, count + 1 + APPENDS); assert.deepEqual(logs, []);
    // 轮询读取(活着的 run 每两秒一次)同样不该整份重扫。
    f.counter.bytes = 0; assert.equal((await api.readAgentRunEvents(run.sessionId, run.id, run.eventSeq - 2)).events.length, 2);
    assert.ok(f.counter.bytes <= 768 * 1024, 'polling the newest events reads only the tail: ' + f.counter.bytes);
    // 盘上的序号比手里这个 run 对象新(换了一个旧副本来写)时,仍以盘上为准。
    const stale = { id: run.id, sessionId: run.sessionId, eventSeq: 3 };
    api.appendAgentRunEvent(stale, { type: 'node_done' }); await api.flushAgentRunEvents(run.id, 60000);
    assert.equal(stale.eventSeq, run.eventSeq + 1);
    // 别的写者动过文件:不能沿用记住的序号。
    await fsp.appendFile(file, JSON.stringify({ seq: 900001 }) + '\n');
    api.appendAgentRunEvent(stale, { type: 'node_done' }); await api.flushAgentRunEvents(run.id, 60000); assert.equal(stale.eventSeq, 900002);
  }
  t.diagnostic('bytes read by ' + APPENDS + ' run events: ' + JSON.stringify(read));
  assert.ok(read[50000] <= read[1000] * 1.1 + 4096, 'bytes read must not grow with the file: ' + JSON.stringify(read));
  assert.ok(read[50000] / APPENDS <= PER_APPEND_LIMIT);
});

test('a journal replaced by ciphertext after our own append is refused, even with every stat field unchanged', async t => {
  for (const frozen of [false, true]) {
    const f = fixture(t), sealed = f.seal('{"secret":"external"}') + '\n';
    const row = JSON.stringify({ seq: 1, pad: 'x'.repeat(Buffer.byteLength(sealed) - 19) });
    await f.append([row]);
    assert.equal((await fsp.stat(f.file)).size, Buffer.byteLength(sealed));
    if (frozen) await f.freeze(f.file);
    await fsp.writeFile(f.file, sealed);
    await assert.rejects(f.append([line(2)]), { code: 'work_data_journal.downgrade_refused' });
    await assert.rejects(f.journal.preflight(), { code: 'work_data_journal.downgrade_refused' });
    await assert.rejects(f.journal.replace([line(2)], () => { throw Error('must not rewrite'); }), { code: 'work_data_journal.downgrade_refused' });
    assert.equal(await fsp.readFile(f.file, 'utf8'), sealed); assert.equal(f.state.acquires, 0);
  }
});

test('ciphertext added at the end, or a file swapped for another one, is noticed on the next append', async t => {
  const f = fixture(t); await seed(f.file, 50); await f.append([line(51)]);
  await fsp.appendFile(f.file, f.seal('{"seq":52}', 51) + '\n'); const mixed = await fsp.readFile(f.file);
  await assert.rejects(f.append([line(53)]), { code: 'work_data_journal.downgrade_refused' });
  assert.ok((await fsp.readFile(f.file)).equals(mixed));
  // 同样大小、尾部也一样,只是中间一行换成密文:改名替换会换掉文件编号和时间戳。
  const g = fixture(t); const cipher = g.seal('{"seq":2}', 1);
  await g.append([line(1), JSON.stringify({ seq: 2, pad: 'y'.repeat(Buffer.byteLength(cipher) - 18) })]); for (let seq = 3; seq < 40; seq++) await g.append([line(seq)]);
  const rows = (await fsp.readFile(g.file, 'utf8')).split('\n'); assert.equal(Buffer.byteLength(rows[1]), Buffer.byteLength(cipher)); rows[1] = cipher;
  await fsp.writeFile(g.file + '.new', rows.join('\n')); await fsp.rename(g.file + '.new', g.file);
  await assert.rejects(g.append([line(41)]), { code: 'work_data_journal.downgrade_refused' });
  assert.equal(await fsp.readFile(g.file, 'utf8'), rows.join('\n'));
});

// 复审补的两条:换掉的那一行离首尾都超过 4 KiB,首尾原文一字不差,只有文件编号和时间戳能说出「不是原来那个文件」。
const middle = f => { const sealed = f.seal('{"seq":41}', 40), rows = Array.from({ length: 80 }, (_, index) => index === 40
  ? JSON.stringify({ seq: 41, pad: 'y'.repeat(Buffer.byteLength(sealed) - 19) }) : line(index + 1)), swapped = [...rows]; swapped[40] = sealed;
  assert.equal(Buffer.byteLength(rows[40]), Buffer.byteLength(sealed)); return { rows, swapped }; };
const exchange = async (file, text) => { await fsp.writeFile(file + '.new', text); await fsp.rename(file + '.new', file); };
test('a row far from both ends that became ciphertext by a same-size exchange is noticed', async t => {
  const f = fixture(t), { rows, swapped } = middle(f); await fsp.writeFile(f.file, rows.join('\n') + '\n'); await f.append([line(81)]);
  const mixed = swapped.join('\n') + '\n' + line(81) + '\n'; await exchange(f.file, mixed);
  await assert.rejects(f.append([line(82)]), { code: 'work_data_journal.downgrade_refused' }); assert.equal(await fsp.readFile(f.file, 'utf8'), mixed);
});
test('a file exchanged between the admission and our own append is not remembered as checked', async t => {
  const f = fixture(t), { rows, swapped } = middle(f); await fsp.writeFile(f.file, rows.join('\n') + '\n');
  await f.journal.append([line(81)], async () => { await exchange(f.file, swapped.join('\n') + '\n'); await fsp.appendFile(f.file, line(81) + '\n'); });
  const mixed = await fsp.readFile(f.file, 'utf8');
  await assert.rejects(f.append([line(82)]), { code: 'work_data_journal.downgrade_refused' }); assert.equal(await fsp.readFile(f.file, 'utf8'), mixed);
});
test('a stat that fails after the row was committed does not report the append as failed', async t => {
  const f = fixture(t); await seed(f.file, 5); await f.append([line(6)]); let broken = false; const stat = f.io.stat;
  f.io.stat = async (...args) => { if (broken) throw Object.assign(Error('stat failed'), { code: 'EIO' }); return stat(...args); };
  await f.journal.append([line(7)], async () => { await fsp.appendFile(f.file, line(7) + '\n'); broken = true; }); broken = false;
  await f.append([line(8)]); assert.equal((await fsp.readFile(f.file, 'utf8')).trimEnd().split('\n').length, 8);
});

test('a half-written last line is seen again after our own append, and rewriting always checks the whole file', async t => {
  const f = fixture(t); await seed(f.file, 5); await f.append([line(6)]);
  await fsp.appendFile(f.file, '{"seq":7,"to');
  assert.ok((await f.journal.preflight()).tornBytes > 0);
  await fsp.appendFile(f.file, 'rn":1}\n'); assert.equal((await f.journal.preflight()).tornBytes, 0);
  // 写坏了一半的密文尾巴也不能当成可以丢掉的明文尾巴。
  await f.append([line(8)]); await fsp.appendFile(f.file, f.seal('{"seq":9}', 8).slice(0, 60));
  await assert.rejects(f.append([line(9)]), { code: 'work_data_journal.downgrade_refused' });
  const g = fixture(t); await seed(g.file, 2000); await g.append([line(2001)]); const size = (await fsp.stat(g.file)).size;
  g.counter.bytes = 0; await g.journal.replace([line(2001)], () => fsp.writeFile(g.file, line(2001) + '\n'));
  assert.ok(g.counter.bytes >= size, 'a rewrite destroys old rows, so it still reads every byte first');
});

test('a failed or partial plain append is never remembered, and turning encryption on uses no plain shortcut', async t => {
  const f = fixture(t); await seed(f.file, 20); await f.append([line(21)]);
  await assert.rejects(f.journal.append([line(22)], async () => { await fsp.appendFile(f.file, line(22).slice(0, 30)); throw Object.assign(Error('disk full'), { code: 'ENOSPC' }); }), { code: 'ENOSPC' });
  assert.equal((await f.journal.preflight()).tornBytes, 0, 'what the failed write left is taken away at once');
  // 追加函数写了别的东西:大小对不上,下一次重新整份检查。
  const g = fixture(t); await seed(g.file, 20); await g.append([line(21)]);
  await g.journal.append([line(22)], () => fsp.appendFile(g.file, line(22) + '\n' + g.seal('{"seq":23}', 22) + '\n'));
  await assert.rejects(g.append([line(24)]), { code: 'work_data_journal.downgrade_refused' });
  // 明文行自己带着保留字段 w:照旧拒绝后面的写入,不因为是自己写的就放行。
  const h = fixture(t); await h.append(['{"w":2,"e":{}}']); await assert.rejects(h.append([line(2)]), { code: 'work_data_journal.downgrade_refused' });
  const k = fixture(t); await seed(k.file, 300); await k.append([line(301)]); k.state.enabled = true; const size = (await fsp.stat(k.file)).size;
  k.counter.bytes = 0; await k.journal.preflight(); assert.ok(k.counter.bytes >= size, 'encryption on: every admission still reads the whole file');
  await k.journal.append([line(302)], () => { throw Error('plain writer must not run'); });
  k.state.enabled = false; await assert.rejects(k.append([line(303)]), { code: 'work_data_journal.downgrade_refused' });
});
