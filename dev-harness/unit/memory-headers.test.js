'use strict';
const { test, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), os = require('node:os'), vm = require('node:vm'), crypto = require('node:crypto');
const { storageReadSource } = require('../lib/storage-read-source');
const { constBlock, functionBlock } = require('../lib/source-slice'), { loadWorkDataChunks } = require('../lib/work-data-chunks-fixture');
const src = path.resolve(__dirname, '../../ruyi-workbench/app/src'), draft = process.env.RUYI_MEMORY_BODY_SOURCE_DIR || src;
const read = name => fs.readFileSync(fs.existsSync(path.join(draft, name)) ? path.join(draft, name) : path.join(src, name), 'utf8');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-memory-body-unit-'));
after(() => { assert.ok(path.basename(root).startsWith('ruyi-memory-body-unit-')); fs.rmSync(root, { recursive: true, force: true }); });
function fixture() {
  const dir = fs.mkdtempSync(path.join(root, 'memory-')), fx = loadWorkDataChunks();
  const state = { opens: 0, writes: 0, plan: [] };
  const io = { ...fsp, open: async (...args) => { state.opens++; return fsp.open(...args); } };
  const store = fx.store;
  const functions = ['memoryMapLimit', 'memoryStatIsRacy', 'fmVal', 'memoryGlobalDir', 'memoryTextWithLines', 'projectKeyForCwd', 'memoryProjectDir', 'fmBool', 'cleanMemoryDate', 'memoryBodyScope', 'memoryBodyStore', 'memorySemanticHeaderText', 'memoryExplicitRetrievalText', 'readMemoryDir', 'readMemoryItem', 'saveMemory', 'migrateMemory', 'migrateMemoryUnlocked', 'carryMemoryRelations', 'addMemoryRelations', 'dropMemoryRelations', 'renderAgentInstructionMemory', 'writeAgentInstructionEntries', 'inspectAgentInstructionEntries'];
  const context = { require, Buffer, crypto, path, process, setTimeout, fsp: io, WorkDataStore: store, paths: { memory: dir }, SKILL_ID_RE: /^[A-Za-z0-9_-]{1,64}$/, MEMORY_TYPES: new Set(['preference','convention','lesson','reference']), MEMORY_HEAD_CACHE: new Map(), MEMORY_HEAD_CACHE_MAX: 2000, MEMORY_ENTRY_STAT: new WeakMap(), MEMORY_ENTRY_HEADER:new WeakMap(), MEMORY_DIR_IO_CONCURRENCY: 8, memoryLibraryWriteGeneration: 0, MEMORY_SNAPSHOT_RACY_MS: 0, MEMORY_METADATA_READ_CAP: 16 * 1024, CORE_MEMORY_SUMMARY_CAP: 520,
    memoryBodyIsWorkDataError: error => String(error?.code || '').startsWith('work_data'), readConfig: async () => ({ workDataEncryptionV1: false }), nowIso: () => '2026-10-23T00:00:00.000Z', makeId: () => 'mem_synthetic', writeMemoryMeta: async () => {}, mutateMemoryUsageState: async callback => callback({}), planAgentInstructionEntries: () => state.plan, sha256Hex: text => crypto.createHash('sha256').update(text).digest('hex'),
    atomicWriteJson: async (...args) => { state.writes++; if (state.failWrite) throw state.failWrite; return fx.atomicWriteJson(...args); },
  };
  // Which project a folder belongs to is not the subject here: the real module, without a store for its slips.
  Object.assign(context, { clearTimeout, readMemoryRelations: async () => [], logEvent() {}, memoryLibraryChanged() {} });
  const code = [read('06da-memory-folders.js'), 'Object.assign(MemoryFolderHooks.host, { paths, SKILL_ID_RE, safeJsonParse: () => null, runKeyedChain, logEvent, DurableJsonStore: { create() { throw Error("no slips here"); } } });', storageReadSource(read('01-config.js')),constBlock(read('06d-memory-domain.js'),'memoryUnlinkFailedText'),...['memoryMovedFrom','memoryMovedFromLine','memoryAlsoBorn'].map(name => constBlock(read('06d-memory-domain.js'),name)),functionBlock(read('00-boot.js'),'runKeyedChain'),functionBlock(read('02-session-store.js'),'sessionTextPrefix'),constBlock(read('02-session-store.js'),'sealedFilesTold'),functionBlock(read('02-session-store.js'),'sealedFileOnly'),functionBlock(read('02-session-store.js'),'sealedFilesIn'),constBlock(read('06d-memory-domain.js'),'memoryItemWriteChains'),
    functionBlock(read('06d-memory-domain.js'),'saveMemoryUnlocked'), ...functions.filter(name => name !== 'projectKeyForCwd').map(name => functionBlock(read('06d-memory-domain.js'), name))]
    .concat(['stripLeadingBom','foldFrontmatterBlock','parseFrontmatter','firstParaDesc'].map(name => functionBlock(read('12-tool-dispatch.js'), name)));
  code.forEach(part => assert.ok(part.length > 20)); const api = vm.runInNewContext(code.join('\n') + '\n({' + functions.join(',') + '})', context);
  return { ...api, context, state, dir, fx, store, file: id => path.join(dir, 'global', id + '.md'), projectFile: (cwd,id) => path.join(api.memoryProjectDir(cwd),id+'.md') };
}
const input = (id='one', body='MEMORY-PRIVATE😀') => ({ id, scope:'global', name:'Name', description:'Description', type:'reference', body });

// A fresh NTFS timestamp can be ahead of Date.now(). Set only the test VM's
// read clock, at a known distance from the newest real file timestamp.
function setFileReadTime(f, offsetMs, ...ids) {
  const stamps = ids.map(id => {
    const { mtimeMs, ctimeMs } = fs.statSync(f.file(id));
    return Math.max(mtimeMs, ctimeMs);
  });
  const nowMs = Math.floor(Math.max(...stamps)) + offsetMs;
  f.context.Date = class extends Date { static now() { return nowMs; } };
  return nowMs;
}

test('live registries keep explicit headers across eviction without exposing body-derived descriptions', async () => {
  const f = fixture();
  f.context.MEMORY_HEAD_CACHE_MAX = 1;
  await f.saveMemory(input('first'), f.dir);
  fs.writeFileSync(f.file('second'), '---\nname: Second\n---\nPRIVATE BODY');
  const rows = await f.readMemoryDir(f.memoryGlobalDir(), 'global');
  assert.equal(f.context.MEMORY_HEAD_CACHE.size, 1);
  for (const row of rows.values()) assert.ok(f.memoryExplicitRetrievalText(row).includes(row.id));
  assert.equal(f.memoryExplicitRetrievalText(rows.get('second'), 'description'), '');
  assert.doesNotMatch(f.memoryExplicitRetrievalText(rows.get('second')), /PRIVATE/);
  assert.equal(f.memoryExplicitRetrievalText({...rows.get('first')}), null);
});

test('a note has exact Markdown bytes, and its header is not read again while the file is the same', async () => {
  const f=fixture(); await f.saveMemory(input(), f.dir); const original=fs.readFileSync(f.file('one'),'utf8');
  assert.equal(original,'---\nname: Name\ndescription: Description\ntype: reference\ncreatedAt: 2026-10-23T00:00:00.000Z\nupdatedAt: 2026-10-23T00:00:00.000Z\ncore: false\nimportance: normal\ncoreSummary: Description\n---\n\nMEMORY-PRIVATE😀\n');
  assert.equal((await f.readMemoryItem('one','global',f.dir)).memory.body,'MEMORY-PRIVATE😀\n');
  setFileReadTime(f, 1, 'one');
  assert.equal((await f.readMemoryDir(f.memoryGlobalDir(),'global')).get('one').name,'Name'); const opens=f.state.opens;
  assert.equal((await f.readMemoryDir(f.memoryGlobalDir(),'global')).size,1); assert.equal(f.state.opens,opens);
});
test('2A review F3: a file written within the timestamp-granularity window is neither cached nor trusted as a stat baseline', async () => {
  const f=fixture();await f.saveMemory(input('fresh'),f.dir);const dir=f.memoryGlobalDir();
  const settledTime=setFileReadTime(f, 1, 'fresh');
  f.context.MEMORY_SNAPSHOT_RACY_MS=60*60*1000; // every file counts as "just written"
  let wholeReads=0;const realReadFile=f.context.fsp.readFile;f.context.fsp.readFile=async(...args)=>{wholeReads++;return realReadFile(...args);};
  const first=await f.readMemoryDir(dir,'global'),reads=wholeReads;await f.readMemoryDir(dir,'global');
  assert.equal(wholeReads,reads+1,'racy file is re-read in full (content fingerprint), not served from the head cache');
  assert.match(String(f.context.MEMORY_ENTRY_STAT.get(first.get('fresh'))),/^racy:[a-f0-9]{64}$/,'racy file gets a content-hash baseline, never a stat-identity one');
  assert.equal(f.memoryStatIsRacy({mtimeMs:settledTime-10,ctimeMs:settledTime-10}),true);
  f.context.MEMORY_SNAPSHOT_RACY_MS=0;
  const settled=(await f.readMemoryDir(dir,'global')).get('fresh'),settledOpens=f.state.opens;
  assert.equal((await f.readMemoryDir(dir,'global')).get('fresh'),settled);
  assert.equal(f.state.opens,settledOpens,'outside the window the header is cached again');
  assert.equal(f.memoryStatIsRacy({mtimeMs:settledTime-10,ctimeMs:0}),false,'window 0 trusts past stamps');
  setFileReadTime(f, -1, 'fresh');
  const beforeFuture=wholeReads, future=(await f.readMemoryDir(dir,'global')).get('fresh');
  assert.equal(wholeReads,beforeFuture+1,'a future stamp bypasses even a warmed cache');
  assert.match(f.context.MEMORY_ENTRY_STAT.get(future),/^racy:[a-f0-9]{64}$/);
});
