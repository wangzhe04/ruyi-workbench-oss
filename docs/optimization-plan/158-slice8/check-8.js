'use strict';
// Check for slice 8 (thin storage layer). Reads only; files are made in one temporary folder and removed again.
//   node check-8.js <repository> [--final] [--work <folder>] [--all]
// Without --final: what must be true right after slice 8. --final adds what must be true after the host lines and the two shells
// are gone (commit 3 of slice 8, or slice 9). --all prints every place, not only the first six.
// Exit code 0 = everything as wanted, and nothing waits for slice 7 any more. 1 = something is left. The list of undeclared names needs
// the packages acorn and eslint-scope installed beside this file; without it that line is a FAIL, never a silent yes. Files with "blind" in the name are never opened.
const fs = require('node:fs'), fsp = require('node:fs/promises'), os = require('node:os'), path = require('node:path'), vm = require('node:vm'), zlib = require('node:zlib'), crypto = require('node:crypto');
const args = process.argv.slice(2), final = args.includes('--final'), all = args.includes('--all'), workAt = args.indexOf('--work');
const repo = path.resolve(args.find((value, i) => !value.startsWith('--') && i !== workAt + 1 || i === 0) || '.'), app = path.join(repo, 'ruyi-workbench/app'), src = path.join(app, 'src'), harness = path.join(repo, 'dev-harness');
const read = file => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
let good = 0, bad = 0, waiting = 0;
const say = (ok, name, places = []) => { ok ? good++ : bad++; console.log((ok ? 'ok   ' : 'FAIL ') + name + (places.length ? ' (' + places.length + ')' : '')); for (const place of all ? places : places.slice(0, 6)) console.log('       ' + place); if (!all && places.length > 6) console.log('       ... ' + (places.length - 6) + ' more'); };
const sources = fs.readdirSync(src).filter(name => name.endsWith('.js')).sort().map(name => ({ name, text: read(path.join(src, name)) }));
// Slice 7 takes these files. While they are still there, hits in them and in the blocks that go with them are only counted.
const FAMILY = /^(01[tw]-|01x-|01a[a-l]-|13ah-|13a[i-n]-|13a[q-v]-|13ax-work)/, WITH_7 = /^(13u-|13-http-router|14-main|13bb-|13ap-|13y-)/, before7 = sources.some(row => row.name.startsWith('13au-'));
const code = text => text.replace(/^\s*\/\/.*$/gm, '');
function hits(pattern, { comments = false, skip = null } = {}) {
  const found = [];
  for (const { name, text } of sources) { if (skip && skip.test(name)) continue;
    (comments ? text : code(text).length ? text : '').split('\n').forEach((line, i) => { if (!comments && /^\s*\/\//.test(line)) return; if (!pattern.test(line)) return;
      if (before7 && (FAMILY.test(name) || WITH_7.test(name))) { waiting++; return; } found.push(name + ':' + (i + 1) + '  ' + line.trim().slice(0, 130)); }); }
  return found;
}
console.log('== ' + repo + (before7 ? '  (slice 7 is not in: hits in its files and in 13, 13ap, 13bb, 13u, 13y, 14 are only counted)' : ''));

// 1. Files
const GONE_FILES = ['ruyi-workbench/app/src/01n-work-data-crypto.js', 'ruyi-workbench/app/src/01o-work-data-keys.js', 'ruyi-workbench/app/src/01r-work-data-chunks.js', 'dev-harness/work-data-chunks-benchmark.js',
  ...['work-data-chunks', 'work-data-key-rewrap', 'work-data-key-scopes', 'work-data-key-staging', 'work-data-keys-lifecycle', 'work-data-records'].map(name => 'dev-harness/unit/' + name + '.test.js')];
say(!GONE_FILES.some(file => fs.existsSync(path.join(repo, file))), 'files that go with slice 8 are gone', GONE_FILES.filter(file => fs.existsSync(path.join(repo, file))));
for (const file of ['manifest.json', 'module-contracts.json']) { const text = read(path.join(src, file)) || '', left = ['01n-work-data-crypto', '01o-work-data-keys', '01r-work-data-chunks'].filter(name => text.includes(name)); say(!left.length, 'src/' + file + ' does not name them', left); }
{ const hollow = JSON.parse(read(path.join(src, 'manifest.json'))).modules.map((row, i) => typeof row.file === 'string' && fs.existsSync(path.join(src, row.file)) ? '' : 'entry ' + (i + 1) + ': ' + JSON.stringify(row).slice(0, 110)).filter(Boolean); say(!hollow.length, 'src/manifest.json: every entry names a file that is there', hollow); }
for (const file of ['docs/architecture/module-dependency-graph.json', 'docs/architecture/durable-state-inventory.json', 'docs/architecture/privacy-egress-inventory.json', 'dev-harness/privacy-m1/egress/manifest.json']) { const text = read(path.join(repo, file)); if (text === null) continue; const left = ['01n-work-data-crypto', '01o-work-data-keys', '01r-work-data-chunks'].filter(name => text.includes(name)); say(!left.length, file + ' does not name them', left); }
say(!/01n-|01o-|01r-/.test((read(path.join(app, 'server.js')) || '').match(/01[nor]-work-data[a-z-]*/g)?.join(' ') || ''), 'server.js is built without them');

// 2. Names
const GONE_NAMES = ['WorkDataCrypto', 'WorkDataChunks', 'WorkDataKeys', 'WorkDataKeyRewrap', 'workDataKeys', 'WorkDataStore\\.Hooks', 'capturedFiles', 'readCapturedBytes', 'readWithPhysical', 'WorkDataRecords\\.(?:encodeLine|decodeLine|decodeBody|encodeRecordFactory|decodeRecordLine|JOURNAL_KINDS|KINDS|FORMAT)',
  'WorkDataJournals\\.(?:candidate|MAX_RECORD_BYTES)', 'recoveryPending', 'acknowledgeRecovery', 'recoveryTicket', 'checkAuthority', 'metadataProof', 'sealedTail', 'auditLogEnabled', 'recoverWorkbenchAudit', 'policyFailures', 'onRollbackFailure', 'repairSealedSessionJournalTail'];
for (const name of GONE_NAMES) { const left = hits(new RegExp('(?<![\\w$])' + name + '(?![\\w$])')); say(!left.length, 'name gone: ' + name.replace(/\\/g, ''), left); }
{ const left = hits(/work-data-key-v1\.json/).filter(place => place.startsWith('02-')); say(!left.length, 'the program does not open work-data-key-v1.json any more (02)', left); }
{ const left = hits(/(?<![\w$])(?:WorkDataCrypto|WorkDataChunks|WorkDataKeys|v2 容器)(?![\w$])/, { comments: true }).filter(place => /:\d+ {2}(?:\/\/|\*)|\/\/.*(?:WorkDataCrypto|WorkDataChunks|WorkDataKeys)/.test(place)); say(!left.length, 'comments do not send a reader to the deleted modules', left); }

// 3. Nothing is deleted that is still used: the export list is taken from the modules themselves
let held = null, reads = 0;
const io = new Proxy(fsp, { get(target, key) { const real = target[key]; return typeof real !== 'function' ? real : (first, ...rest) => held && first === held && ['open', 'readFile', 'copyFile'].includes(key) ? Promise.reject(Object.assign(new Error('EBUSY: held'), { code: 'EBUSY' })) : key === 'open' ? real.call(target, first, ...rest).then(counted) : real.call(target, first, ...rest); } });
function counted(handle) { const read = handle.read; handle.read = function (...all) { reads++; return read.apply(this, all); }; return handle; }
const config = read(path.join(src, '01-config.js')), at = config.indexOf('async function atomicWriteJson('), writer = config.slice(at, config.indexOf('\n}', at) + 2);
const parts = ['01n-work-data-crypto.js', '01r-work-data-chunks.js', '01p-work-data-store.js', '01q-work-data-records.js', '01s-work-data-journals.js'].map(name => read(path.join(src, name))).filter(Boolean);
let M = null, loadError = '';
try { M = vm.runInNewContext(parts.join('\n') + '\n' + writer + '\n({ WorkDataStore, WorkDataRecords, WorkDataJournals, atomicWriteJson })', { require: name => name === 'node:fs/promises' ? io : require(name), Buffer, console, process, setTimeout, clearTimeout, crypto, fsp: io }); } catch (error) { loadError = error.message; }
say(!!M, '01p, 01q, 01s load without 01n, 01o, 01r' + (loadError ? ': ' + loadError : ''));
const walk = dir => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => /blind|node_modules/.test(entry.name) ? [] : entry.isDirectory() ? walk(path.join(dir, entry.name)) : /\.c?js$/.test(entry.name) ? [path.join(dir, entry.name)] : []) : [];
if (M) {
  const missing = [], inTests = [];
  for (const owner of ['WorkDataStore', 'WorkDataRecords', 'WorkDataJournals']) {
    const pattern = new RegExp('(?<![\\w$])' + owner + '\\.([A-Za-z_$][\\w$]*)', 'g');
    for (const { name, text } of sources) text.split('\n').forEach((line, i) => { if (/^\s*\/\//.test(line)) return; for (const hit of line.matchAll(pattern)) if (!(hit[1] in M[owner])) before7 && (FAMILY.test(name) || WITH_7.test(name)) ? waiting++ : missing.push(name + ':' + (i + 1) + '  ' + hit[0]); });
    for (const file of walk(harness)) for (const hit of code(read(file) || '').matchAll(pattern)) if (!(hit[1] in M[owner])) inTests.push(path.relative(repo, file) + '  ' + hit[0]);
  }
  say(!missing.length, 'every member of the three modules that the program uses exists', missing);
  say(!inTests.length, 'every member that a test uses exists', [...new Set(inTests)]);
  const journal = M.WorkDataJournals.create({ file: 'x', context: { kind: 'steward-inbox', sessionId: 's' }, enabled: () => false }), calls = [];
  for (const { name, text } of sources) if (!FAMILY.test(name) && /WorkDataJournals\.create/.test(text) && !name.startsWith('01s')) for (const hit of code(text).matchAll(/(?<![\w$.])(?:journal|\w*Journal\([^()\n]*\))\.(\w+)\(/g)) if (!(hit[1] in journal)) calls.push(name + '  ' + hit[0]);
  say(!calls.length, 'every function of a journal that a caller uses exists', calls);
  const kinds = sources.flatMap(({ name, text }) => FAMILY.test(name) ? [] : [...text.matchAll(/WorkDataJournals\.create\(\{[\s\S]{0,200}?kind: '([^']+)'/g)].map(hit => [name, hit[1]])), refused = [];
  for (const [name, kind] of kinds) try { M.WorkDataJournals.create({ file: 'x', context: { kind } }); } catch { refused.push(name + '  ' + kind); }
  say(kinds.length === 5 && !refused.length, 'the five journals are accepted: ' + kinds.map(row => row[1]).join(', '), refused);
}
{ const old = harness && walk(harness).filter(file => /01[nor]-work-data/.test(read(file) || '')).map(file => path.relative(repo, file)); say(!old.length, 'no test or fixture reads 01n, 01o, 01r as text', old); }

// Tests reach the program by other roads as well: a name in a list for loadServerInternals or loadServer, a string for __eval, a name for
// functionBlock, a sentence of the old source. So every mention counts, comments left out. 01v's WorkDataManifest and the like are not meant.
{ const gone = /(?<![\w$])(WorkDataCrypto|WorkDataChunks|WorkDataKeys|WorkDataKeyRewrap|workDataKeys|auditLogEnabled|recoverWorkbenchAudit|repairSealedSessionJournalTail|encodeLine|decodeLine|decodeBody|encodeRecordFactory|decodeRecordLine|JOURNAL_KINDS|recoveryPending|acknowledgeRecovery|recoveryTicket|readWithPhysical|readCapturedBytes)(?![\w$])|\.Hooks\.(?:keys|capturedFiles)(?![\w$])/g, left = [];
  for (const file of walk(harness)) { const names = new Set(), text = code(read(file) || ''); for (const hit of text.matchAll(gone)) names.add(hit[0]);
    if (/loadWorkData(?:Chunks|Journals)\(/.test(text) && !/work-data-(?:chunks|journals)-fixture\.js$/.test(file)) for (const hit of text.matchAll(/(?<![\w$])\w+\.(chunks)(?![\w$])|WorkDataCrypto: *\w+\.crypto|\{([^{}\n]*)\} *= *loadWorkData/g)) if (hit[2] === undefined || /(?<![\w$])(?:chunks|crypto|privacy)(?![\w$])/.test(hit[2])) names.add('result ' + (hit[1] || 'crypto'));
    if (names.size) left.push(path.relative(repo, file) + '  ' + [...names].join(', ')); }
  say(!left.length, 'no test or fixture names what is gone, by whatever road', left); }
// A name that the program uses and nobody declares: a function that went although somebody still calls it.
try {
  const at = name => require(name), acorn = at('acorn'), scope = at('eslint-scope'), starts = []; let whole = '', lines = 0;
  for (const { file } of JSON.parse(read(path.join(src, 'manifest.json'))).modules) { const text = (read(path.join(src, file)) ?? '').replace(/^\uFEFF/, ' ').replace(/^#!/, '//').replace(/\n?$/, '\n'); starts.push([lines, file]); whole += text; lines += text.split('\n').length - 1; }
  const known = new Set([...Object.getOwnPropertyNames(globalThis), 'require', 'module', 'exports', '__dirname', '__filename', 'arguments', 'IMAGE_ATTACH_MAX', 'nodeCtrl']), left = [];   // the last two: like that in 3.2 already
  for (const { identifier } of scope.analyze(acorn.parse(whole, { ecmaVersion: 'latest', allowReturnOutsideFunction: true, locations: true, ranges: true }), { ecmaVersion: 2022, nodejsScope: true }).globalScope.through) {
    if (known.has(identifier.name)) continue; const line = identifier.loc.start.line - 1, [from, name] = starts.findLast(row => row[0] <= line);
    if (before7 && (FAMILY.test(name) || WITH_7.test(name))) waiting++; else left.push(name + ':' + (line - from + 1) + '  ' + identifier.name); }
  say(!left.length, 'every name that the program uses is declared somewhere', left);
} catch (error) { say(false, 'names without a declaration could not be looked for: ' + error.message); }

// 4. The callers of the list are still there (a function that vanished means that a merge lost it)
const CALLERS = { '02-session-store.js': ['sessionHeadStore', 'sessionBodyWriteText', 'decodeSessionJournalText', 'sessionJournalAppendState', 'appendProtectedSessionJournal', 'encodeSessionJournalReplacement', 'noteSessionJournalAppend', 'sessionScratchpadStore', 'sessionArtifactStore', 'journalJsonStore', 'journalGzipStore', 'missionContainerStore', 'readSessionBodyFile', 'readCommittedSessionMessageTail', 'createSessionFullTextSource'],
  '04-permission-runtime.js': ['rememberAuditLogFailure', 'workbenchAuditJournal', 'writeWorkbenchLogChunks', 'flushWorkbenchLogs', 'readWorkbenchLogFile'], '05-claude-engine.js': ['voiceLexiconStore'], '06-provider-engine.js': ['engineTranscriptLedgerStore', 'userPlaybookStore', 'sweepLogsStore'],
  '06d-memory-domain.js': ['memoryUsageStore', 'memoryProjectMetaStore', 'memoryBodyStore', 'agentInstructionImportStore', 'memoryProposalStateStore', 'memoryRelationsStore'], '07-autonomy.js': ['agentRunSnapshotStore'], '08-agent-runs.js': ['agentRunEventsJournal', 'agentRunEventsArchiveStore', 'agentRunEventsArchiveText', 'syncRunEventSeqWithin', 'unpackAgentRunEvents', 'personalAgentWorkflowStore'],
  '11-native-tools.js': ['withBackgroundJobOperation', 'webCacheStore'], '12-tool-dispatch.js': ['skillImportRecordStore'], '13-http-router.js': ['proxyModelsCacheStore'], '13e-pretender-index.js': ['pretenderIndexStore'], '13i-steward-inbox.js': ['stewardInboxJournal', 'stewardCursorStore', 'stewardLoadState', 'stewardMaintainInbox', 'stewardAppendInboxRows'],
  '13j-steward-tool-base.js': ['stewardDecisionJournal', 'stewardMemoryStore'], '13q-steward-runner-turn.js': ['stewardVisitStore'], '13s-scheduler.js': ['schedulerTaskStore', 'schedulerFireJournal', 'schedulerFirePreflight', 'schedulerReadRecoveryEntries'], '13u-migration-center.js': ['migrationLogStore'] };
{ const lost = []; for (const [name, list] of Object.entries(CALLERS)) { const text = sources.find(row => row.name === name)?.text || ''; for (const symbol of list) if (!new RegExp('(?:function\\*? ?|const |let )' + symbol + '(?![\\w$])').test(text)) lost.push(name + '  ' + symbol); } say(!lost.length, 'all ' + Object.values(CALLERS).flat().length + ' callers are still there', lost); }
{ const text = sources.find(row => row.name.startsWith('02-')).text, encoded = (text.match(/isEncodedLine\(line\)/g) || []).length, refusals = (text.match(/isEncodedLine\(line\)\)\s*(?:WorkDataStore\.refuseSealed\(\)|return \{ locked: true)/g) || []).length; say(encoded >= 2 && refusals === encoded, '02: each of the places that recognise a sealed row of a chat refuses it at once (' + refusals + ' of ' + encoded + ')'); }
{ const text = sources.find(row => row.name.startsWith('02-')).text; say(/physicalMaximum=358985120/.test(text), '02: the longest row of a chat that the search reads is still limited'); }

// 5. Texts for the codes that a user can meet
(async () => {
  try {
    const { apiErrorCopyKey } = await import(require('node:url').pathToFileURL(path.join(app, 'public/js/api-error-i18n.js')).href), without = [];
    for (const wanted of ['work_data_store.downgrade_refused', 'work_data_store.storage_unavailable', 'work_data_journal.downgrade_refused', 'work_data_journal.source_changed']) for (const locale of ['zh-CN', 'en-US']) { const key = apiErrorCopyKey(wanted), text = key && JSON.parse(read(path.join(app, 'public/locales', locale + '.json')))[key]; if (!text) without.push(locale + '  ' + wanted); else if (/downgrade_refused/.test(wanted) && !/Convert-Encrypted-Data/.test(text)) without.push(locale + '  ' + wanted + ' does not name Convert-Encrypted-Data.cmd: ' + text.slice(0, 70)); }
    say(!without.length, 'the refusals have a text in both languages, and it names the converter (slice 5)', without);
  } catch (error) { say(false, 'texts of the refusals: ' + error.message); }
  if (M) await rules();
  if (final) finalChecks();
  console.log(good + ' ok, ' + bad + ' FAIL' + (waiting ? ', ' + waiting + ' places wait for slice 7: NOT FINISHED' : ''));
  process.exitCode = bad || waiting ? 1 : 0;
})();

// 6. The rules themselves, on real files
async function rules() {
  const dir = fs.mkdtempSync(path.join(workAt >= 0 ? args[workAt + 1] : os.tmpdir(), 'check-8-')), file = path.join(dir, 'f.json'), log = path.join(dir, 'j.ndjson');
  const S = M.WorkDataStore, host = { file: () => file, purpose: 'session', schema: 1, scopeId: 's', recordId: 'r', enabled: () => false, writeJson: M.atomicWriteJson };
  const sealed = JSON.stringify({ workData: 2, version: 2, envelope: {} }), put = text => fs.writeFileSync(file, text), now = () => fs.readFileSync(file, 'utf8'), clean = () => { held = null; for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), { recursive: true, force: true }); };
  const codeOf = async work => { try { await work(); return 'ok'; } catch (error) { return error.code || error.message; } finally { held = null; } };
  const list = { schemaVersion: 1, defaultValue: () => ({ schema: 1, items: [] }), sanitize: value => ({ ...value, items: Array.isArray(value.items) ? value.items : [] }) };
  const journal = M.WorkDataJournals.create({ file: () => log, context: { kind: 'audit-log', sessionId: '2026-01-01' }, enabled: () => false }), row = n => JSON.stringify({ n }), add = (...rows) => () => fsp.appendFile(log, rows.join('\n') + '\n');
  const full = Object.assign(new Error('full'), { code: 'ENOSPC' });
  const rule = async (name, work) => { clean(); let ok = false, note = ''; try { ok = await work(value => { note = String(value).slice(0, 90); return value; }); } catch (error) { note = error.code || error.message; } held = null; say(ok === true, 'rule ' + name + (ok === true ? '' : '  -> ' + note)); };
  await rule('S1 a held old file is not replaced (JSON)', async note => { put('{"schema":1,"items":[1]}'); const got = await codeOf(() => { held = file; return S.createJson({ ...host, ...list }).write({ items: [2] }); }); return note(got) === 'work_data_store.storage_unavailable' && now() === '{"schema":1,"items":[1]}'; });
  await rule('S2 a held old file is not replaced (text; the code of the system stays)', async note => { put('old'); const got = await codeOf(() => { held = file; return S.createText({ ...host, chunked: true, passReadError: true, maxPlaintextBytes: 1 << 20 }).write('new'); }); return note(got) === 'EBUSY' && now() === 'old'; });
  await rule('S3 a read that fails is an error, not an empty list', async note => { put('{"schema":1,"items":[1]}'); return note(await codeOf(() => { held = file; return S.createJson({ ...host, ...list }).read(); })) === 'EBUSY'; });
  await rule('S4 a missing file: createText says ENOENT, createJson gives the default', async note => note(await codeOf(() => S.createText(host).read())) === 'ENOENT' && (await S.createJson({ ...host, ...list }).read()).items.length === 0);
  await rule('S5 a damaged file gets its copy before the next write replaces it', async () => { put('{"schema":1,"items":[1,'); await S.createJson({ ...host, ...list, quarantine: true }).write({ items: [2] }); return fs.readFileSync(file + '.corrupt', 'utf8') === '{"schema":1,"items":[1,' && JSON.parse(now()).items[0] === 2; });
  await rule('S6 when the copy cannot be made, nothing is written', async note => { put('{bad'); const got = await codeOf(() => S.createJson({ ...host, ...list, quarantine: async () => { throw Object.assign(new Error('x'), { code: 'storage.read_failed' }); } }).write({ items: [2] })); return note(got) === 'storage.read_failed' && now() === '{bad'; });
  await rule('S7 a byte order mark is no damage', async () => { put('\uFEFF{"schema":1,"items":[7]}'); return (await S.createJson({ ...host, ...list, quarantine: true }).read()).items[0] === 7 && !fs.existsSync(file + '.corrupt'); });
  await rule('S8 a sealed file is not written over', async note => { put(sealed); return note(await codeOf(() => S.createText(host).write('new'))) === 'work_data_store.downgrade_refused' && now() === sealed; });
  await rule('S9 a sealed file is not shown; the refusal has its own code', async note => { put(sealed); return note(await codeOf(() => S.createText(host).read())) === 'work_data_store.downgrade_refused' && note(await codeOf(() => S.createJson({ ...host, ...list }).read())) === 'work_data_store.downgrade_refused'; });
  await rule('S10 a key written with \\u signs, and one that is not the first, are recognised', async () => { put('{"a":1,"w\\u006frkDat\\u0061":2}'); return await codeOf(() => S.createText(host).write('new')) === 'work_data_store.downgrade_refused'; });
  await rule('S11 a text about the key is an ordinary text', async () => { const note = 'The file has "workData": 2 in it'; put(note); const store = S.createText({ ...host, legacyText: 'markdown' }); await store.write(note + '!'); return await store.read() === note + '!'; });
  await rule('S12 text is written byte for byte, JSON with two spaces', async () => { await S.createText(host).write('{"a":1}\n'); const text = now(); await S.createJson({ ...host, ...list }).write({ items: [1] }); return text === '{"a":1}\n' && now() === JSON.stringify({ items: [1], schema: 1 }, null, 2); });
  await rule('S13 gzip: raw bytes; a damaged one gives the error of zlib, a sealed one the refusal', async note => { const store = S.createBinary({ ...host, chunked: true, passReadError: true, maxPlaintextBytes: 1 << 20, maxBinaryBytes: 1 << 20, validateLegacyBinary: bytes => { zlib.gunzipSync(bytes); return true; } }), pack = zlib.gzipSync('x'); await store.write(pack); const same = fs.readFileSync(file).equals(pack) && (await store.read()).equals(pack); fs.writeFileSync(file, pack.subarray(0, 12)); const cut = await codeOf(() => store.read()); put(JSON.stringify({ workData: 3, format: 'chunks-v1' }) + '\n'); return same && /^Z_/.test(note(cut)) && note(await codeOf(() => store.read())) === 'work_data_store.downgrade_refused'; });
  await rule('J1 half a last row is cut off before the next one', async () => { fs.writeFileSync(log, row(1) + '\n{"n":2,"ha'); await journal.append([row(3)], add(row(3))); return fs.readFileSync(log, 'utf8') === row(1) + '\n' + row(3) + '\n'; });
  await rule('J2 a batch that was partly written is taken back', async note => { fs.writeFileSync(log, row(1) + '\n'); const got = await codeOf(() => journal.append([row(2), row(3)], async () => { await fsp.appendFile(log, row(2) + '\n{"n"'); throw full; })); return note(got) === 'ENOSPC' && fs.readFileSync(log, 'utf8') === row(1) + '\n'; });
  await rule('J3 a row of another process is not taken back', async () => { fs.writeFileSync(log, row(1) + '\n'); await codeOf(() => journal.append([row(2)], async () => { await fsp.appendFile(log, row(9) + '\n'); throw full; })); return fs.readFileSync(log, 'utf8') === row(1) + '\n' + row(9) + '\n'; });
  await rule('J4 a file that only became longer is read; one that was written anew is refused', async note => { fs.writeFileSync(log, row(1) + '\n'); const proof = await journal.readProof(1000, 1000); fs.appendFileSync(log, row(2) + '\n'); const longer = await codeOf(() => proof.check()); fs.writeFileSync(log, row(8) + '\n' + row(8) + '\n' + row(8) + '\n'); return longer === 'ok' && note(await codeOf(() => proof.check())) === 'work_data_journal.source_changed'; });
  await rule('J5 whoever deletes compares exactly', async note => { fs.writeFileSync(log, row(1) + '\n'); const proof = await journal.readProof(1000, 1000); fs.appendFileSync(log, row(2) + '\n'); return note(await codeOf(() => proof.check({ exact: true }))) === 'work_data_journal.source_changed'; });
  await rule('J6 a file with a sealed row is not appended to, rewritten or shown', async note => { const text = row(1) + '\n{"w":2,"e":{}}\n' + row(2) + '\n'; fs.writeFileSync(log, text); const got = [await codeOf(() => journal.append([row(3)], add(row(3)))), await codeOf(() => journal.replace([row(3)], () => fsp.writeFile(log, row(3)))), await codeOf(() => journal.readWindow(1000, 1000))]; return note(got.join()) === Array(3).fill('work_data_journal.downgrade_refused').join() && fs.readFileSync(log, 'utf8') === text; });
  await rule('J7 the tip is known after our own append and forgotten after any other change', async () => { await journal.append([row(5)], add(row(5)), null, 5); const tip = await journal.plainTip(); fs.appendFileSync(log, row(6) + '\n'); return tip === 5 && await journal.plainTip() === undefined; });
  await rule('J8 a window says stamp, digest, tornBytes, tornReserved, droppedHead, count', async () => { fs.writeFileSync(log, row(1) + '\n' + row(2) + '\n{"n"'); const window = await journal.readWindow(3, 10), seen = await journal.readWindow(0, 0, () => {}); return window.count === 2 && window.tornBytes === 4 && window.tornReserved === false && window.droppedHead === true && window.text.length === 10 && /^[a-f0-9]{64}$/.test(seen.digest) && window.stamp.split('|').length === 5; });
  await rule('J9 a whole reading does not fetch every row from the disk once more', async note => { fs.writeFileSync(log, Array.from({ length: 200 }, (_, n) => row(n)).join('\n') + '\n'); reads = 0; await journal.readWindow(0, 0, () => {}); return note(reads + ' accesses for 200 rows') && reads < 40; });
  clean(); fs.rmdirSync(dir);
}

// 7. After the last commit
function finalChecks() {
  for (const name of ['acquireSnapshot', 'requireKeys']) { const left = hits(new RegExp('(?<![\\w$])' + name + '(?![\\w$])')); say(!left.length, 'final: shell gone: ' + name, left); }
  const left = [];
  for (const { name, text } of sources) { if (FAMILY.test(name) || /^01[pqs]-/.test(name)) continue;
    for (const start of text.matchAll(/WorkData(Store|Journals)\.create\w*\(\{|stewardCursorHost = \{/g)) { let depth = 0, i = start.index + start[0].length - 1; let own = '{'; for (; i < text.length; i++) { const sign = text[i]; if ('}])'.includes(sign) && !--depth) break; if (depth === 1) own += sign; if ('{[('.includes(sign)) depth++; }   // own: only the lines of the host itself, not what stands inside them
      const names = [...own.matchAll(/(?<=[{,]\s*(?:\/\/[^\n]*\n\s*)*)(purpose|scopeId|recordId|keys|enabled|validateSealedText|validateSealedLine|maxPlaintextBytes|maxFileBytes|chunked)\s*(?=[:(])/g)].map(hit => hit[1]); if (names.length) left.push(name + ':' + text.slice(0, start.index).split('\n').length + '  ' + names.join(' ')); } }
  say(!left.length, 'final: no host carries a line of the encryption', left);
}
// Changed by the second reader, 24 December: exit code 1 while places wait for slice 7; every test that names what is gone, by whatever road;
// (third reader, same day: hollow entries of manifest.json; comments of tests do not count; --final looks at the host itself only.)
// names that nobody declares; the register of outgoing data; rule J9; maxFileBytes in the last check. Reasons: 8.md, part 11.
