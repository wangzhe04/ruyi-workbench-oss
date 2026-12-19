'use strict';
// 152 文末待拍板第 2 项的评估（2026-12-01，研究用）：打开纯语义补入时，能否保留整批回验（verifyBatch）而不放松安全合同？
// 用法：node auto-recall-verify-races.cjs [新报告.json]
//
// 在内存编译副本里把 AUTOMATIC_SEMANTIC_ADDITIONS 设为 true，并让回验方式由 module.verifyMode 决定：
//   per-field：产品打开开关后的现状（逐字段 verifyField）；batch：保留整批 verifyBatch。
// 两种模式跑同一组竞态，钩子与 memory-preflight-snapshot.e2e.js 的 L6 系列相同（beforeWatch / afterFileReads / beforeDisclosure），
// 合成编码器只决定向量，产品的打分绑定、准入、来源回验、披露前复核全部照常。
// 判据：任何一种竞态下，整批模式都不得披露逐字段模式会拒绝的内容；记录两种模式各自的回验次数与 stat 文件数。
require('../lib/self-isolate-home');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), Module = require('node:module');
const { createRunner } = require('../lib/harness');
const t = createRunner('AUTO RECALL VERIFY RACES'), { ok } = t;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-auto-recall-races-'));
process.env.RUYI_HOME = home; process.env.WIN_CLAUDE_WORKBENCH_HOME = home; process.env.RUYI_DISABLE_SEMANTIC = '1';
const config = { configSchema: 9, permissionMode: 'bypass', semanticRetrievalV1: true, runtimeMemoryVectorRecallV1: true, memoryRelevanceMaxV1: 2, autoImportClaudeCodeMcp: false };
const configFile = path.join(home, 'config.json');
fs.writeFileSync(configFile, JSON.stringify(config));
const app = path.resolve(__dirname, '../../ruyi-workbench/app');
const manifest = JSON.parse(fs.readFileSync(path.join(app, 'src/manifest.json'), 'utf8'));
const source = manifest.modules.map(m => fs.readFileSync(path.join(app, 'src', typeof m === 'string' ? m : m.file), 'utf8')).join('\n');
const mod = new Module(path.join(app, 'server.js'), module); mod.filename = path.join(app, 'server.js'); mod.paths = Module._nodeModulePaths(app);
let code = source;
for (const [anchor, replacement] of [
  ["const codecProof=typeof SemanticRuntimeTransportProof!=='undefined'?SemanticRuntimeTransportProof:null;",
   "const codecProof=module.snapshotCodec || (typeof SemanticRuntimeTransportProof!=='undefined'?SemanticRuntimeTransportProof:null);"],
  ['const check = async (phase, watch) => {', 'const check = async (phase, watch) => { module.beforeWatch?.(phase,watch);'],
  ['return files.every((file, index) => afterVerify', 'module.afterFileReads?.(files); return files.every((file, index) => afterVerify'],
  ['try { await revalidateMemorySemantic([', 'try { module.beforeDisclosure?.(entries,semanticStatus); await revalidateMemorySemantic(['],
  ["const HEADER_SCOPE = 'memory-headers', AUTOMATIC_SEMANTIC_ADDITIONS = false;", "const HEADER_SCOPE = 'memory-headers', AUTOMATIC_SEMANTIC_ADDITIONS = true;"],
  ["...(automaticBaseline && !AUTOMATIC_SEMANTIC_ADDITIONS && typeof context.check === 'function' ? {",
   "...(automaticBaseline && module.verifyMode === 'batch' && typeof context.check === 'function' ? {"],
]) {
  if (code.split(anchor).length !== 2) throw Error('fixture anchor changed: ' + anchor.slice(0, 60));
  code = code.replace(anchor, replacement);
}
mod._compile(code + '\nmodule.exports.__test={resolveMemoryPreflight,loadMemoryRegistry,memoryProjectDir,gemmaContract:SemanticWindowPolicy.CONTRACT,prime:entries=>memorySemanticRecall.prime(entries),resetScorer:()=>{memorySemanticRetrieval=null;},keyHooks:WorkDataStore.Hooks,bodyStore:memoryBodyStore,invalidateConfigReads,setRuntime:hooks=>Object.assign(SemanticRuntimeHooks,hooks),clearSemantic:()=>MemorySemanticHooks.clear()};', mod.filename);
const srv = mod.exports, a = srv.__test;
const ids = entries => entries.map(entry => entry.id).sort().join(',');
function pinMtime(file) { const st = fs.statSync(file), whole = new Date(Math.floor(st.mtimeMs / 1000) * 1000); fs.utimesSync(file, whole, whole); }
function rewriteSameSize(file, from, to) {
  const st = fs.statSync(file), text = fs.readFileSync(file, 'utf8');
  if (from.length !== to.length || !text.includes(from)) throw Error('fixture rewrite');
  fs.writeFileSync(file, text.replace(from, to)); fs.utimesSync(file, st.atime, st.mtime);
  const after = fs.statSync(file);
  return after.size === st.size && after.mtimeMs === st.mtimeMs;
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function runMode(mode, report) {
  mod.verifyMode = mode;
  const project = path.join(home, mode + '-project'), dir = a.memoryProjectDir(project);
  fs.mkdirSync(project); fs.mkdirSync(dir, { recursive: true });
  const session = await srv.createSession({ title: 'verify races ' + mode, cwd: project }); session.turnSeq = 1;
  // keyword：关键词命中；semantic：与查询无共同词、只靠向量补入；other：无关、不会返回。
  const names = { keyword: 'amber archive', semantic: 'violet ledger', other: 'indigo shelf' };
  const files = {};
  for (const [id, name] of Object.entries(names)) {
    files[id] = path.join(dir, id + '.md');
    fs.writeFileSync(files[id], ['---', 'name: ' + name, 'description: ' + name, 'type: reference', '---', name].join('\n'));
    pinMtime(files[id]);
  }
  await sleep(2700); // 时间戳粒度窗口过后再当快照基线（同 memory-preflight-snapshot）
  const epoch = Object.freeze({}), issued = new WeakSet();
  mod.snapshotCodec = { snapshot: () => epoch, verify: value => { if (!issued.has(value)) throw Error('unknown reply'); return value; } };
  const { modelId, modelFingerprint } = a.gemmaContract;
  const descriptor = () => ({ available: true, state: 'ready', policyReady: true, modelId, modelFingerprint, retrievalThresholds: { search: .70, automatic: null } });
  a.resetScorer();
  a.setRuntime({ descriptor, estimateEncodingBudget: () => 125, prepare: async () => descriptor(), encode: async (texts, options) => {
    const vectors = texts.map(text => { const v = Array(768).fill(0); v[options.role === 'query' || /violet/i.test(text) ? 0 : 1] = 1; return v; });
    const value = { ok: true, modelFingerprint, vectors, truncated: texts.map(() => false) };
    issued.add(value); return value;
  } });
  delete process.env.RUYI_DISABLE_SEMANTIC;
  const prime = async () => { a.clearSemantic(); const r = await a.prime(await a.loadMemoryRegistry(project)); if (r.status !== 'ready') throw Error('prime ' + JSON.stringify(r)); };
  let checks = 0, statted = 0;
  mod.beforeWatch = () => { checks++; };
  const readsHook = extra => { mod.afterFileReads = list => { statted += list.length; extra?.(list); }; };
  const send = q => a.resolveMemoryPreflight(session, project, q, null, config);
  const out = report[mode] = {};
  try {
    // S0 对照：「crimson」与任何记忆头都没有共同词，只有 semantic 能被纯语义补入。
    await prime(); checks = 0; statted = 0; readsHook();
    const control = await send('crimson');
    out.control = { status: control.status.semantic?.status, entries: ids(control.entries), semanticOnly: control.status.semantic?.semanticOnlyMatches, checks, statted };
    ok(control.status.semantic?.status === 'reranked' && control.entries.some(e => e.id === 'semantic') && control.status.semantic?.semanticOnlyMatches === 1,
      `[${mode}] S0 pure-semantic memory is added (status=${out.control.status}, entries=${out.control.entries}, checks=${checks}, statted=${statted})`);

    // S1 补入项在第一次读到它之后、被披露之前，被同尺寸、mtime 还原地改写。
    await prime(); let edited = false;
    readsHook(list => { if (!edited && list.includes(files.semantic)) edited = rewriteSameSize(files.semantic, 'violet', 'VIOLET'); });
    const s1 = await send('crimson');
    out.s1 = { recovered: s1.status.recovered || null, status: s1.status.semantic?.status, entries: ids(s1.entries) };
    ok(edited && s1.status.recovered === 'stale' && !s1.entries.some(e => e.id === 'semantic'),
      `[${mode}] S1 same-size rewrite of the added memory after its first verification is caught before disclosure (${JSON.stringify(out.s1)})`);
    rewriteSameSize(files.semantic, 'VIOLET', 'violet');

    // S2 补入项在排名完成、披露前复核开始前被改写。
    await prime(); readsHook(); let edited2 = false;
    mod.beforeDisclosure = entries => { if (!edited2 && entries.some(e => e.id === 'semantic')) edited2 = rewriteSameSize(files.semantic, 'violet', 'VIOLEt'); };
    const s2 = await send('crimson'); delete mod.beforeDisclosure;
    out.s2 = { recovered: s2.status.recovered || null, entries: ids(s2.entries) };
    ok(edited2 && s2.status.recovered === 'stale' && !s2.entries.some(e => e.id === 'semantic'),
      `[${mode}] S2 rewrite between ranking and disclosure is caught by the disclosure check (${JSON.stringify(out.s2)})`);
    rewriteSameSize(files.semantic, 'VIOLEt', 'violet');

    // S3 补入项在第一次读到它之后被删除。
    await prime(); let removed = false; const backup = fs.readFileSync(files.semantic); const st = fs.statSync(files.semantic);
    readsHook(list => { if (!removed && list.includes(files.semantic)) { fs.rmSync(files.semantic); removed = true; } });
    const s3 = await send('crimson');
    out.s3 = { recovered: s3.status.recovered || null, entries: ids(s3.entries) };
    ok(removed && !s3.entries.some(e => e.id === 'semantic'), `[${mode}] S3 deleting the added memory after verification prevents its disclosure (${JSON.stringify(out.s3)})`);
    fs.writeFileSync(files.semantic, backup); fs.utimesSync(files.semantic, st.atime, st.mtime);

    // S4 排名之后、披露之前，会话排除了补入项。
    await sleep(2700); await prime(); readsHook();
    mod.beforeDisclosure = entries => { if (entries.some(e => e.id === 'semantic')) session.memoryExclusions = [{ scope: 'project', id: 'semantic' }]; };
    const s4 = await send('crimson'); delete mod.beforeDisclosure; session.memoryExclusions = [];
    out.s4 = { mode: s4.status.mode, entries: ids(s4.entries) };
    ok(s4.status.mode === 'stale' && !s4.entries.length, `[${mode}] S4 excluding the added memory before disclosure invalidates the session result (${JSON.stringify(out.s4)})`);

    // S5 未返回的无关候选在第一次读之后被改写：只检验各模式是否察觉，不是安全要求（它不会被披露）。
    await prime(); let editedOther = false;
    readsHook(list => { if (!editedOther && list.includes(files.other)) editedOther = rewriteSameSize(files.other, 'indigo', 'INDIGO'); });
    const s5 = await send('crimson');
    out.s5 = { observedOtherRead: editedOther, recovered: s5.status.recovered || null, entries: ids(s5.entries) };
    if (editedOther) rewriteSameSize(files.other, 'INDIGO', 'indigo');

    // S6 加密存储：补入项第一次读完后换钥匙，认证读失败必须原样上抛，不能退回明文或旧结果。
    const keyA = Buffer.alloc(32, 0x21), keyB = Buffer.alloc(32, 0x42), originalKeys = a.keyHooks.keys;
    let activeKey = keyA;
    try {
      a.keyHooks.keys = { snapshot: async () => ({ key: Buffer.from(activeKey), instanceId: 'races-' + mode, release: async () => {} }) };
      fs.writeFileSync(configFile, JSON.stringify({ ...config, workDataEncryptionV1: true })); a.invalidateConfigReads();
      const sealed = a.bodyStore(dir, 'semantic');
      await sealed.write(fs.readFileSync(files.semantic, 'utf8'));
      await prime();
      readsHook(list => { if (activeKey === keyA && list.includes(files.semantic)) activeKey = keyB; });
      let keyError = null, result = null;
      try { result = await send('crimson'); } catch (e) { keyError = e.code || String(e); }
      out.s6 = { keyError, disclosed: result ? ids(result.entries) : null };
      ok(activeKey === keyB && /^work_data/.test(String(keyError)), `[${mode}] S6 key rotation after the added memory was read propagates the authenticated read error (${JSON.stringify(out.s6)})`);
    } finally {
      a.keyHooks.keys = originalKeys; keyA.fill(0); keyB.fill(0);
      fs.writeFileSync(configFile, JSON.stringify(config)); a.invalidateConfigReads();
    }
  } finally {
    delete mod.beforeWatch; delete mod.afterFileReads; delete mod.beforeDisclosure; delete mod.snapshotCodec;
    process.env.RUYI_DISABLE_SEMANTIC = '1'; a.resetScorer();
  }
}

(async () => {
  const report = { kind: '152-auto-recall-verify-races', createdAt: new Date().toISOString() };
  try {
    await runMode('per-field', report);
    await runMode('batch', report);
    if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(report, null, 1) + '\n', { flag: 'wx' });
    console.log(JSON.stringify({ perField: report['per-field'].control, batch: report.batch.control, s5: { perField: report['per-field'].s5, batch: report.batch.s5 } }));
  } catch (error) { t.fail(error.stack); }
  t.done();
})();
