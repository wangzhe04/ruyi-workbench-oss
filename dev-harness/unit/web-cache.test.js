'use strict';
// The kept copies of web pages: the real functions from the source files, with the real storage and a folder of their own.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os');
const path = require('node:path'), crypto = require('node:crypto'), vm = require('node:vm');
const { functionBlock, constBlock, sliceBlock } = require('../lib/source-slice');
const { loadWorkDataChunks } = require('../lib/work-data-chunks-fixture');
const maker = require('../lib/sealed-data-maker');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-web-cache-data-unit-'));
const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src/11-native-tools.js'), 'utf8');
let serial = 0;
function fixture() {
  const codec = loadWorkDataChunks(), dir = path.join(root, String(++serial));
  const events = [];
  const names = ['webCachePath', 'readWebCache', 'writeWebCache', 'evictWebCacheOverCap'];
  const code = names.map(name => functionBlock(source, name)).join('\n') + '\n' + constBlock(source, 'WEB_CACHE_HARD_MAX_ENTRIES') + '\n' + sliceBlock(source, 'const webCacheStore', 'async function');
  const api = vm.runInNewContext(code + '\n({' + names.join(',') + '})', {
    crypto, path, fsp, Buffer, process, WorkDataStore: codec.store,
    paths: { webcache: dir }, atomicWriteJson: codec.atomicWriteJson,
    readConfig: async () => ({ workDataEncryptionV1: false }), logEvent: event => events.push(event),
  });
  return { ...api, codec, events, dir };
}
const entry = url => ({ url, title: 'SYNTHETIC-PRIVATE-TITLE', text: '多语言😀\n'.repeat(80000), ts: '2026-10-23T00:00:00Z' });
after(() => { fs.rmSync(root, { recursive: true, force: true }); });

test('a kept page has exact compact bytes, also when it is large', async () => {
  const f = fixture(), value = entry('https://synthetic.invalid/off');
  await f.writeWebCache(value);
  assert.equal(fs.readFileSync(f.webCachePath(value.url), 'utf8'), JSON.stringify(value));
  assert.equal(JSON.stringify(await f.readWebCache(value.url)), JSON.stringify(value));
});
test('beyond the limit the oldest copies go', async () => {
  const f = fixture(), previous = process.env.WCW_WEBCACHE_HARD_MAX;
  process.env.WCW_WEBCACHE_HARD_MAX = '3';
  try {
    for (let i = 0; i < 4; i++) {
      const url = 'https://synthetic.invalid/prune-' + i;
      await f.writeWebCache({ url, text: 'body ' + i });
      fs.utimesSync(f.webCachePath(url), 1e9 + i, 1e9 + i);
    }
    assert.equal(fs.readdirSync(f.dir).length, 3);
    assert.equal(await f.readWebCache('https://synthetic.invalid/prune-0'), null);
    assert.equal((await f.readWebCache('https://synthetic.invalid/prune-3')).text, 'body 3');
  } finally {
    if (previous === undefined) delete process.env.WCW_WEBCACHE_HARD_MAX;
    else process.env.WCW_WEBCACHE_HARD_MAX = previous;
  }
});

test('failed saves do not run pruning, and ordinary I/O still follows the legacy miss contract', async () => {
  const f = fixture(), previous = process.env.WCW_WEBCACHE_HARD_MAX;
  for (let i = 0; i < 3; i++) await f.writeWebCache({ url: 'https://synthetic.invalid/keep-' + i, text: 'kept' });
  const before = fs.readdirSync(f.dir).sort(), held = f.webCachePath('https://synthetic.invalid/keep-0');
  fs.writeFileSync(held, maker.chunked('{}', { purpose: 'cache', scopeId: 'global', recordId: 'web-cache:x' })); const sealed = fs.readFileSync(held);   // of 3.1: nobody writes over it
  process.env.WCW_WEBCACHE_HARD_MAX = '1';
  try {
    await f.writeWebCache({ url: 'https://synthetic.invalid/keep-0', text: 'replacement' });
    assert.deepEqual(fs.readdirSync(f.dir).sort(), before); assert.ok(fs.readFileSync(held).equals(sealed));
    const originalRead = fsp.readFile;
    try {
      fsp.readFile = async () => { throw Object.assign(new Error('I/O fixture'), { code: 'EIO' }); };
      assert.equal(await f.readWebCache('https://synthetic.invalid/keep-1'), null);
    } finally { fsp.readFile = originalRead; }
  } finally {
    if (previous === undefined) delete process.env.WCW_WEBCACHE_HARD_MAX;
    else process.env.WCW_WEBCACHE_HARD_MAX = previous;
  }
});
