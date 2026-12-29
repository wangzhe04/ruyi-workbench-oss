'use strict';
// 13i / 13s / 13j 共用的 readPlainTail 走 legacyRead 进 01s readWindow 后，明文 text 与 droppedHead 必须逐字节不变，
// 且第二次读大文件只读尾窗与首尾校验边，不再整份重读。旧实现照抄在本文件里当参照；被测函数从真产物取。
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 尾窗同文-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const api = require('../lib/server-internals').loadServerInternals([
  'paths', 'flushWorkbenchLogs', 'readFileTail', 'readPlainTail',
  'stewardInboxPath', 'stewardReadInboxText',
  'stewardDecisionsPath', 'stewardReadDecisionsText',
  'schedulerFiresPath', 'schedulerReadFiresText',
  'STEWARD_INBOX_FULL_READ_BYTES', 'STEWARD_INBOX_TAIL_BYTES',
  'STEWARD_DECISIONS_FULL_READ_BYTES', 'STEWARD_DECISIONS_TAIL_BYTES',
  'SCHEDULER_FIRES_FULL_READ_BYTES', 'SCHEDULER_FIRES_TAIL_BYTES',
], { withEval: true });

// 三个 journal 工厂都经 readConfig 问是否加密；这里只测明文，也免得它去找真实 CLI。
api.__eval('ask => { readConfig = ask; }')(async () => ({ workDataEncryptionV1: false }));

const { readFileTail, STEWARD_INBOX_FULL_READ_BYTES, STEWARD_INBOX_TAIL_BYTES,
  STEWARD_DECISIONS_FULL_READ_BYTES, STEWARD_DECISIONS_TAIL_BYTES,
  SCHEDULER_FIRES_FULL_READ_BYTES, SCHEDULER_FIRES_TAIL_BYTES } = api;

// ---- 照抄修前的三种读法（只把路径函数换成 api.xxx，常量和帮手取上面同名绑定）----
async function stewardReadInboxLegacyText() {
  const file = api.stewardInboxPath();
  let size = -1;
  try { size = (await fsp.stat(file)).size; } catch { return { text: '', droppedHead: false }; }
  if (size <= STEWARD_INBOX_FULL_READ_BYTES) {
    try { return { text: await fsp.readFile(file, 'utf8'), droppedHead: false }; } catch { return { text: '', droppedHead: false }; }
  }
  let fh = null;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(STEWARD_INBOX_TAIL_BYTES);
    const { bytesRead } = await fh.read(buf, 0, STEWARD_INBOX_TAIL_BYTES, size - STEWARD_INBOX_TAIL_BYTES);
    return { text: buf.toString('utf8', 0, bytesRead), droppedHead: true };
  } catch { return { text: '', droppedHead: false }; }
  finally { if (fh) await fh.close().catch(() => {}); }
}

async function schedulerReadLegacyFiresText() {
  const file = api.schedulerFiresPath();
  let size = -1;
  try { size = (await fsp.stat(file)).size; } catch { return { text: '', droppedHead: false }; }
  if (size <= SCHEDULER_FIRES_FULL_READ_BYTES) {
    try { return { text: await fsp.readFile(file, 'utf8'), droppedHead: false }; } catch { return { text: '', droppedHead: false }; }
  }
  let fh = null;
  try {
    fh = await fsp.open(file, 'r');
    const buf = Buffer.alloc(SCHEDULER_FIRES_TAIL_BYTES);
    const { bytesRead } = await fh.read(buf, 0, SCHEDULER_FIRES_TAIL_BYTES, size - SCHEDULER_FIRES_TAIL_BYTES);
    return { text: buf.toString('utf8', 0, bytesRead), droppedHead: true };
  } catch { return { text: '', droppedHead: false }; }
  finally { if (fh) await fh.close().catch(() => {}); }
}

async function stewardReadDecisionsLegacyText() {
  const file = api.stewardDecisionsPath();
  let size = -1;
  try { size = (await fsp.stat(file)).size; } catch { return { text: '', droppedHead: false }; }
  if (size <= STEWARD_DECISIONS_FULL_READ_BYTES) {
    try { return { text: await fsp.readFile(file, 'utf8'), droppedHead: false }; } catch { return { text: '', droppedHead: false }; }
  }
  try {
    const { buf, bytesRead } = await readFileTail(file, STEWARD_DECISIONS_TAIL_BYTES);
    return { text: buf.toString('utf8', 0, bytesRead), droppedHead: true };
  } catch { return { text: '', droppedHead: false }; }
}

const READERS = [
  { name: '13i inbox', path: api.stewardInboxPath(), full: STEWARD_INBOX_FULL_READ_BYTES, tail: STEWARD_INBOX_TAIL_BYTES, legacy: stewardReadInboxLegacyText, read: () => api.stewardReadInboxText() },
  { name: '13s fires', path: api.schedulerFiresPath(), full: SCHEDULER_FIRES_FULL_READ_BYTES, tail: SCHEDULER_FIRES_TAIL_BYTES, legacy: schedulerReadLegacyFiresText, read: () => api.schedulerReadFiresText() },
  { name: '13j decisions', path: api.stewardDecisionsPath(), full: STEWARD_DECISIONS_FULL_READ_BYTES, tail: STEWARD_DECISIONS_TAIL_BYTES, legacy: stewardReadDecisionsLegacyText, read: () => api.stewardReadDecisionsText() },
];
const FULL = READERS[0].full, TAIL = READERS[0].tail;
for (const r of READERS) assert.deepEqual([r.full, r.tail], [FULL, TAIL], r.name + ' 阈值一致，夹具按同一口径造');

function fixedLine(fill = '', bytes = 256) {
  const head = Buffer.from('{"seq":1,"text":"'), tail = Buffer.from('"}\n'), word = Buffer.from(String(fill));
  const pad = bytes - head.length - tail.length - word.length;
  assert.ok(pad >= 0);
  const line = Buffer.concat([head, word, Buffer.alloc(pad, 0x78), tail]);
  assert.equal(line.length, bytes);
  return line;
}
function repeatTo(unit, minBytes) {
  const count = Math.ceil(minBytes / unit.length), out = Buffer.concat(Array.from({ length: count }, () => unit));
  assert.ok(out.length >= minBytes);
  return out;
}
const repeat256 = (count, tag = 't') => Buffer.concat(Array.from({ length: count }, (_, i) => fixedLine(tag + i)));

const largeRows = () => {
  const row = Buffer.from(JSON.stringify({ inboxSeq: 1, seq: 1, kind: 'done', phase: 'registered', tool: 'steward_x', pad: '密😀'.repeat(30) }) + '\n');
  return repeatTo(row, FULL + TAIL + 64 * 1024);
};
// 尾窗起点落在一条恰好 TAIL 字节长、内部无换行的 Q 行第 4096 字节处；其后恰好再接 4096 字节普通行。
const tailCutFixture = (makeLine) => {
  const prefix = repeatTo(fixedLine('prefix'), FULL + 64 * 1024), after = repeat256(16, 'after');
  assert.equal(after.length, 4096);
  const q = makeLine(TAIL);
  assert.equal(q.length, TAIL);
  assert.ok(prefix.length + TAIL + after.length > FULL);
  return { bytes: Buffer.concat([prefix, q, after]), start: prefix.length + 4096 };
};

const GOOD_TAIL_ROW = JSON.stringify({ inboxSeq: 999999, seq: 999999, kind: 'done', phase: 'registered', tool: 'steward_last' });
const CASES = [
  { name: '1 文件不存在', variants: [
    { label: '不存在且不自动建文件', bytes: null, check: (expected, r) => { assert.deepEqual([expected.text, expected.droppedHead], ['', false]); assert.equal(fs.existsSync(r.path), false, r.name + ' 读完后仍不存在'); } },
  ] },
  { name: '2 很小', variants: [
    { label: '空文件', bytes: Buffer.alloc(0), check: expected => assert.deepEqual([expected.text, expected.droppedHead], ['', false]) },
    { label: '远低于整读阈值', bytes: Buffer.from([GOOD_TAIL_ROW, '{"inboxSeq":2,"kind":"done"}'].join('\n') + '\n'), check: (expected, r, bytes) => { assert.equal(expected.droppedHead, false); assert.equal(expected.text, bytes.toString('utf8')); } },
  ] },
  { name: '3 很大', variants: [
    { label: '超过 8MiB，只回最后 1MiB', bytes: largeRows(), check: (expected, r, bytes) => { assert.ok(bytes.length > FULL); assert.equal(expected.droppedHead, true); assert.equal(expected.text, bytes.subarray(bytes.length - TAIL).toString('utf8')); } },
    { label: '恰好整读阈值', bytes: repeatTo(fixedLine('exact'), FULL).subarray(0, FULL), check: (expected, r, bytes) => { assert.equal(bytes.length, FULL); assert.equal(expected.droppedHead, false); } },
  ] },
  { name: '4 窗口从一行中间开始', variants: (() => {
    const cut = tailCutFixture(bytes => {
      const head = Buffer.from('{"q":"'), tail = Buffer.from('"}\n');
      return Buffer.concat([head, Buffer.alloc(bytes - head.length - tail.length, 0x78), tail]);
    });
    return [
      { label: '起点前有本行前缀、起点后有换行', bytes: cut.bytes, check: (expected, r, bytes) => {
        const nlBefore = bytes.lastIndexOf(10, cut.start - 1), nlAfter = bytes.indexOf(10, cut.start);
        assert.ok(nlBefore < cut.start - 1 && nlAfter > cut.start, '窗口起点确实在一行中间');
        assert.equal(expected.droppedHead, true); assert.ok(expected.text.indexOf('\n') > 0);
      } },
      { label: '窗口恰好从整行边界开始仍标 droppedHead=true', bytes: repeatTo(fixedLine('grid'), FULL + TAIL + 1024).subarray(0, FULL + TAIL + 1024), check: expected => { assert.equal(expected.droppedHead, true); assert.ok(expected.text.startsWith('{"seq":1')); } },
    ];
  })() },
  { name: '5 一个多字节字被切成两半', variants: (() => {
    const emoji = Buffer.from('😀'), before = 4095;
    const cut = tailCutFixture(bytes => {
      const rest = bytes - before - emoji.length - 1, line = Buffer.concat([Buffer.alloc(before, 0x78), emoji, Buffer.alloc(rest, 0x79), Buffer.from('\n')]);
      return line;
    });
    assert.equal(cut.bytes.indexOf(emoji), cut.start - 1, '窗口起点是 4 字节 emoji 的第 2 个字节');
    const eofBytes = Buffer.concat([largeRows(), Buffer.from('{"inboxSeq":8,"text":"'), emoji.subarray(0, 2)]);
    return [
      { label: '窗口起点切在 emoji 第 1/2 字节之间', bytes: cut.bytes, check: expected => assert.ok(expected.text.startsWith('\uFFFD'), '切口处的残缺字节解码成 U+FFFD 并留在首行') },
      { label: 'EOF 撕裂在多字节字中间', bytes: eofBytes, check: expected => assert.ok(expected.text.endsWith('\uFFFD'), '文件末尾残缺字节同样保留为 U+FFFD') },
    ];
  })() },
  { name: '6 最后一行没有换行', variants: [
    { label: '小文件末行无 LF（完整 JSON 原样保留）', bytes: Buffer.from(GOOD_TAIL_ROW), check: expected => assert.equal(expected.text, GOOD_TAIL_ROW) },
    { label: '大文件末行无 LF', bytes: Buffer.concat([largeRows(), Buffer.from(GOOD_TAIL_ROW)]), check: (expected, r, bytes) => { assert.equal(expected.droppedHead, true); assert.ok(expected.text.endsWith(GOOD_TAIL_ROW)); assert.equal(expected.text, bytes.subarray(bytes.length - TAIL).toString('utf8')); } },
  ] },
  { name: '7 空行', variants: [
    { label: '小文件含连续空行、纯空白行和 CRLF', bytes: Buffer.from('\n\r\n   \n\t\n' + GOOD_TAIL_ROW + '\n\n\n'), check: expected => assert.ok(expected.text.includes('\n\n') && expected.text.includes('\r\n')) },
    { label: '大文件尾窗内含空行', bytes: Buffer.concat([largeRows(), Buffer.from('\n\n' + GOOD_TAIL_ROW + '\n\n')]), check: expected => assert.ok(expected.droppedHead && expected.text.includes('\n\n')) },
  ] },
  { name: '8 坏行', variants: [
    { label: '小文件坏 JSON / 非对象 / 撕裂尾行', bytes: Buffer.from('not json\n{"broken":\n[1,2,3]\nnull\n' + GOOD_TAIL_ROW + '\n{"inboxSeq":9,"kind":"do') , check: expected => assert.ok(expected.text.includes('not json') && expected.text.endsWith('"kind":"do')) },
    { label: '大文件坏行混在尾窗里', bytes: Buffer.concat([largeRows(), Buffer.from('not json\n{"broken":\n'), Buffer.from(GOOD_TAIL_ROW + '\n')]), check: expected => assert.ok(expected.droppedHead && expected.text.includes('not json')) },
    { label: '非 UTF-8 坏字节也按同一解码器替换', bytes: Buffer.concat([largeRows(), Buffer.from('{"seq":5,"pad":"'), Buffer.from([0xff, 0xfe, 0xc3]), Buffer.from('"}\n')]), check: expected => assert.ok(expected.text.includes('\uFFFD')) },
  ] },
];

test('尾窗三处合一：旧三函数已删除，八种明文结果逐字节相同', { timeout: 180000 }, async t => {
  try {
    for (const name of ['stewardReadInboxLegacyText', 'schedulerReadLegacyFiresText', 'stewardReadDecisionsLegacyText']) {
      assert.equal(api.__eval(`typeof ${name}`), 'undefined', name + ' 应已删除（若仍读到旧代码，先跑 node ruyi-workbench/app/build.js）');
    }
    for (const group of CASES) {
      await t.test(group.name, async () => {
        for (const variant of group.variants) {
          await Promise.all(READERS.map(async r => {
            if (variant.bytes === null) { await fsp.rm(r.path, { force: true }); return; }
            await fsp.mkdir(path.dirname(r.path), { recursive: true });
            await fsp.writeFile(r.path, variant.bytes);
          }));
          for (const r of READERS) {
            const expected = await r.legacy(), shared = await api.readPlainTail(r.path, r.full, r.tail), actual = await r.read(), label = r.name + ' / ' + variant.label;
            assert.deepEqual(shared, expected, label + ': readPlainTail 结果');
            assert.equal(actual.droppedHead, expected.droppedHead, label + ': droppedHead');
            assert.ok(Buffer.from(actual.text, 'utf8').equals(Buffer.from(expected.text, 'utf8')), label + ': text 的 UTF-8 字节不一致');
            assert.ok(actual.text === expected.text, label + ': text 字符串不一致');
            variant.check?.(expected, r, variant.bytes);
          }
        }
      });
    }
  } finally {
    await api.flushWorkbenchLogs({ allowFailure: true }).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});

test('20MiB 明文经 readWindow 第二次读：plainFiles 命中后只读尾窗加首尾各 4KiB', async () => {
  const r = READERS[0], bytes = repeatTo(fixedLine('20MiB', 1024), 20 * 1024 * 1024);
  assert.equal(bytes.length, 20 * 1024 * 1024);
  await fsp.mkdir(path.dirname(r.path), { recursive: true });
  await fsp.writeFile(r.path, bytes);
  try {
    const first = await r.read(); // 首次全扫分类并写入 plainFiles；预热在计数之前完成。
    assert.equal(first.droppedHead, true);
    const open = fsp.open; let readBytes = 0;
    fsp.open = async (file, ...rest) => {
      const handle = await open(file, ...rest);
      if (path.resolve(String(file)) !== path.resolve(r.path)) return handle;
      return new Proxy(handle, { get(target, prop) {
        if (prop === 'read') return async (...args) => { const got = await target.read(...args); readBytes += got.bytesRead; return got; };
        const value = Reflect.get(target, prop); return typeof value === 'function' ? value.bind(target) : value;
      } });
    };
    let second;
    try { second = await r.read(); } finally { fsp.open = open; }
    assert.equal(second.text, bytes.subarray(bytes.length - TAIL).toString('utf8'));
    assert.equal(second.droppedHead, true);
    assert.equal(readBytes, TAIL + 2 * 4096, '第二次只读尾窗 1MiB + plainFiles 首尾各 4KiB，不重扫 20MiB');
  } finally {
    await api.flushWorkbenchLogs({ allowFailure: true }).catch(() => {});
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
