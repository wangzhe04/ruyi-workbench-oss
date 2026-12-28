'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { functionBlock } = require('../lib/source-slice');
const source = require('node:fs').readFileSync(require.resolve('../../ruyi-workbench/app/src/02-session-store.js'), 'utf8');

function coldIndex(size, onRead = () => {}, onPublish = () => {}) {
  const counts = { reads: 0, writes: 0 };
  const ids = Array.from({ length: size }, (_, i) => 'sess_' + i.toString(16).padStart(16, '0'));
  const names = ids.flatMap(id => ['.json', '.messages.ndjson', '.provider.ndjson'].map(ext => id + ext));
  const api = Function('names', 'counts', 'onRead', 'onPublish', `
    'use strict';
    let sessionIndexRebuild, sessionIndexInvalidationSeq = 0, sessionIndexRetireSeq = 0, sessionIndexWriteSeq = 0;
    let sessionIndexRebuildsActive = 0, sessionIndexLastKnown, sessionIndexRebuildScanHook;
    const sessionIndexKnownBadHeads = new Map(), sessionIndexLatestWrite = new Map();
    const paths = {}, ensureDirs = async () => {}, fsp = { readdir: async () => names };
    const safeSessionId = id => id, readSessionIndex = async () => null;
    const sealedFilesIn = () => ({ tell() {}, skip: () => false }), sessionHeadIsOf = (item, id) => item.id === id;
    const sessionHeadIsWorkDataError = error => error.message === 'fixture read failed';
    const readSessionHeadText = async id => { onRead(++counts.reads); return JSON.stringify({ id }); };
    const parseSessionHeadForIndex = JSON.parse, sessionMeta = row => ({ ...row });
    const sortSessionMetas = rows => rows, sessionMetaIsSteward = () => false;
    const SESSION_TOMBSTONE = Symbol();
    const withSessionIndexLock = async fn => fn(), writeSessionIndex = async rows => { counts.writes++; await onPublish(rows); };
    ${functionBlock(source, 'listSessions')}
    ${functionBlock(source, 'rebuildSessionIndex')}
    return { listSessions, invalidate() { sessionIndexInvalidationSeq++; },
      save(id, title) { sessionIndexLatestWrite.set(id, { seq: ++sessionIndexWriteSeq, val: title ? { id, title } : SESSION_TOMBSTONE }); } };
  `)(names, counts, onRead, onPublish);
  return { ...api, counts, names };
}

test('two cold list readers share one scan and one publication', async t => {
  const { listSessions, counts } = coldIndex(1500);
  const [a, b] = await Promise.all([listSessions(), listSessions()]);
  t.diagnostic(JSON.stringify(counts));
  assert.deepEqual(counts, { reads: 1500, writes: 1 });
  assert.equal(a.length, 1500);
  assert.deepEqual(a, b);
  assert.notEqual(a[0], b[0]);
});

test('invalidation during scan separates readers and prevents stale publication', async () => {
  let second;
  const index = coldIndex(20, n => {
    if (n === 1) { index.invalidate(); second = index.listSessions(); }
  });
  await index.listSessions();
  await second;
  assert.deepEqual(index.counts, { reads: 40, writes: 1 });
});

test('both readers see a rename and a deletion committed while the index is being written', async () => {
  const index = coldIndex(2, undefined, ([first, second]) => {
    index.save(first.id, 'new');
    index.save(second.id, null);
  });
  const rows = await Promise.all([index.listSessions(), index.listSessions()]);
  for (const result of rows) assert.deepEqual(result.map(row => row.title), ['new']);
  assert.equal(index.counts.writes, 1);
});

test('rebuild does no repeated linear companion filename searches', async t => {
  const { names, listSessions } = coldIndex(1500);
  let comparisons = 0;
  names.includes = value => {
    const pos = names.indexOf(value);
    comparisons += pos < 0 ? names.length : pos + 1;
    return pos >= 0;
  };
  assert.equal((await listSessions()).length, 1500);
  t.diagnostic('linear filename comparisons ' + comparisons);
  assert.equal(comparisons, 0);
});

test('a shared rebuild does not cache a failure', async () => {
  const index = coldIndex(4, n => { if (n === 1) throw Error('fixture read failed'); });
  const readers = await Promise.allSettled([index.listSessions(), index.listSessions()]);
  assert.deepEqual(readers.map(reader => reader.reason?.message), ['fixture read failed', 'fixture read failed']);
  assert.equal((await index.listSessions()).length, 4);
  assert.deepEqual(index.counts, { reads: 5, writes: 1 });
});
