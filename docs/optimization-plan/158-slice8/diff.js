'use strict';
// Old storage layer (merged state: int/3.3 + storage repair) against the draft in new/: same inputs, same results, same bytes.
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), vm = require('node:vm'), zlib = require('node:zlib'), crypto = require('node:crypto'), assert = require('node:assert');
const OLD = path.join(__dirname, 'old-src'), NEW = path.join(__dirname, 'new'), WORK = path.join(__dirname, 'work-' + (process.argv[4] || 'all') + process.pid);
const config = fs.readFileSync(path.join(OLD, '01-config.js'), 'utf8');
const block = name => { const at = config.indexOf('async function ' + name + '('); let depth = 0, i = config.indexOf(') {', at) + 2; for (let k = i; ; k++) { if (config[k] === '{') depth++; if (config[k] === '}' && !--depth) return config.slice(at, k + 1); } };
let held = null;                                             // path that another program holds
const io = new Proxy(fsp, { get(target, key) {
  const real = target[key]; if (typeof real !== 'function') return real;
  return (first, ...rest) => { if (held && first === held && ['open', 'readFile', 'copyFile'].includes(key)) return Promise.reject(Object.assign(new Error('EBUSY: held'), { code: 'EBUSY' })); return real.call(target, first, ...rest); };
} });
function load(dir, names) {
  const code = names.map(name => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n') + '\n' + block('atomicWriteJson') + '\n({ WorkDataStore, WorkDataRecords, WorkDataJournals, atomicWriteJson })';
  return vm.runInNewContext(code, { require: name => name === 'node:fs/promises' ? io : require(name), Buffer, console, process, setTimeout, clearTimeout, crypto, fsp: io });
}
const absent = async () => { throw Object.assign(new Error('work_data_key.absent'), { code: 'work_data_key.absent' }); };
const oldM = load(OLD, ['01n-work-data-crypto.js', '01r-work-data-chunks.js', '01p-work-data-store.js', '01q-work-data-records.js', '01s-work-data-journals.js']);
oldM.WorkDataStore.Hooks.keys = { snapshot: absent };
const newM = load(NEW, ['01p-work-data-store.js', '01q-work-data-records.js', '01s-work-data-journals.js']);
let seed = Number(process.argv[2] || 1); const rnd = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n); }, pick = list => list[rnd(list.length)];
const MAP = { 'work_data_key.absent': 'refused', 'work_data_store.downgrade_refused': 'refused', 'work_data_journal.downgrade_refused': 'refused', 'work_data_store.chunked_unsupported': 'refused' };
const result = async work => { try { const value = await work(); return { value: Buffer.isBuffer(value) ? value.toString('hex') : value === undefined ? null : JSON.parse(JSON.stringify(value)) }; } catch (error) { return { code: MAP[error.code] || error.code || error.message }; } };
const tree = dir => Object.fromEntries(fs.readdirSync(dir).sort().map(name => [name, fs.readFileSync(path.join(dir, name)).toString('hex')]));
const seen = new Map(), differences = [];
const count = key => seen.set(key, (seen.get(key) || 0) + 1);
async function both(label, prepare, run) {
  const out = [];
  for (const [name, mod] of [['old', oldM], ['new', newM]]) {
    const dir = path.join(WORK, name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    prepare(dir); const answers = await run(mod, dir); held = null; out.push(JSON.stringify([answers, tree(dir)]));
  }
  count(label); if (out[0] !== out[1]) differences.push({ label, old: out[0].slice(0, 700), new: out[1].slice(0, 700), oldFull: out[0], newFull: out[1] });
}
const sealed2 = pretty => JSON.stringify({ workData: 2, version: 2, keyId: 'work-data-v2.k1', purpose: 'session', instanceId: 'a'.repeat(32), schema: 1, scopeId: 's', recordId: 'r', seq: 1, envelope: { x: 'y'.repeat(200) } }, null, pretty);
const sealed3 = JSON.stringify({ workData: 3, format: 'chunks-v1', keyId: 'work-data-v2.k1', manifest: {} }) + '\n' + JSON.stringify({ i: 0, e: { a: 'b'.repeat(300) } }) + '\n';
const CONTENT = {
  missing: null, empty: '', space: '  \n', object: '{"schema":1,"items":[1,2]}', bom: '\uFEFF{"schema":1,"items":[3]}', wrongSchema: '{"schema":9}', array: '[1,2]', number: '42', half: '{"schema":1,"items":[1,', words: 'just words',
  nested: '{"schema":1,"items":[{"workData":2}]}', example: '{"schema":1,"note":"write \\"workData\\": 2 here"}', markdown: '---\nname: x\n---\nThe file has "workData": 2 in it', sealed2: sealed2(), sealed2pretty: sealed2(2), sealed3, sealed2cut: sealed2().slice(0, 150),
  escaped: sealed2().replace('"workData"', '"w\\u006frkDat\\u0061"'), late: '{"a":1,"workData":2,"b":3}', arrayKey: '[{"workData":2}]',
};
async function stores() {
  for (const [name, text] of Object.entries(CONTENT)) for (const hold of [false, true]) for (const kind of ['text', 'chunked', 'markdown', 'create', 'createTrue', 'json', 'jsonFn', 'jsonStrict']) for (const act of ['read', 'write', 'readWriteRead']) {
    if (hold && text === null) continue;
    await both(['store', kind, act, name, hold ? 'held' : ''].join(' '), dir => { if (text !== null) fs.writeFileSync(path.join(dir, 'f.json'), text); }, async (mod, dir) => {
      const file = path.join(dir, 'f.json'), notes = [];
      const host = { file: () => file, purpose: 'session', schema: 1, scopeId: 's', recordId: 'r', keys: { snapshot: absent }, enabled: () => false, writeJson: mod.atomicWriteJson, onCorrupt: () => notes.push('corrupt'), validateSealedText: () => true };
      const S = mod.WorkDataStore, items = { defaultValue: () => ({ schema: 1, items: [] }), sanitize: value => ({ ...value, items: Array.isArray(value.items) ? value.items : [] }), validate: value => Array.isArray(value.items), capacity: [{ path: 'items', max: 3 }], schemaVersion: 1 };
      const copy = async from => { await io.copyFile(from, from + '.kept'); };
      const store = kind === 'text' ? S.createText(host) : kind === 'chunked' ? S.createText({ ...host, chunked: true, maxPlaintextBytes: 1 << 20 }) : kind === 'markdown' ? S.createText({ ...host, chunked: true, maxPlaintextBytes: 1 << 20, legacyText: 'markdown' })
        : kind === 'create' ? S.create({ ...host, prepare: value => { if (Array.isArray(value)) throw new Error('shape'); return value; }, defaultValue: () => ({ d: 1 }) }) : kind === 'createTrue' ? S.create({ ...host, quarantine: true })
          : S.createJson({ ...host, ...items, quarantine: kind === 'jsonFn' ? copy : true, strictRead: kind === 'jsonStrict' });
      const value = kind.startsWith('c') && kind !== 'chunked' || kind.startsWith('json') ? { items: [1, 2, 3, 4, 5] } : '{"new":true}';
      if (hold) held = file; const answers = [];
      if (act !== 'write') answers.push(await result(() => store.read())); if (act !== 'read') answers.push(await result(() => store.write(value))); if (act === 'readWriteRead') answers.push(await result(() => store.read()));
      held = null; return [answers, notes];
    });
  }
}
async function binaries() {
  const good = zlib.gzipSync('hello'), files = { missing: null, good, cut: good.subarray(0, 12), empty: Buffer.alloc(0), words: Buffer.from('no gzip'), sealed3: Buffer.from(sealed3), json: Buffer.from('{"a":1}'), big: zlib.gzipSync(crypto.createHash('sha512').update('x').digest('hex').repeat(3)) };
  for (const [name, bytes] of Object.entries(files)) for (const hold of [false, true]) for (const limit of [undefined, 30]) for (const act of ['read', 'write', 'writeBad']) {
    if (hold && !bytes) continue;
    await both(['binary', act, name, hold ? 'held' : '', limit || ''].join(' '), dir => { if (bytes) fs.writeFileSync(path.join(dir, 'f.gz'), bytes); }, async (mod, dir) => {
      const file = path.join(dir, 'f.gz'); if (hold) held = file;
      const store = mod.WorkDataStore.createBinary({ file: () => file, purpose: 'session', schema: 1, scopeId: 's', recordId: 'r', chunked: true, maxBinaryBytes: 1 << 20, maxPlaintextBytes: 1 << 20, ...(limit ? { legacyReadLimit: limit } : {}), keys: { snapshot: absent }, enabled: () => false, writeJson: mod.atomicWriteJson, validateLegacyBinary: value => { zlib.gunzipSync(value); return true; } });
      return [await result(() => act === 'read' ? store.read() : store.write(act === 'write' ? zlib.gzipSync('new') : Buffer.from('bad')))];
    });
  }
}
async function journals(rounds) {
  const sealedRow = JSON.stringify({ w: 2, e: { version: 2, seq: 0 } });
  for (let round = 0; round < rounds; round++) {
    const steps = Array.from({ length: 3 + rnd(12) }, () => ({ act: pick(['append', 'append', 'append', 'appendFail', 'appendPart', 'half', 'outside', 'replace', 'window', 'tail', 'legacy', 'visit', 'proof', 'preflight', 'complete', 'tip', 'sealed', 'halfSealed', 'inPlace', 'blank', 'forget', 'remove']), n: rnd(1000), size: pick([5, 60, 3000, 9000, 70000]) }));
    if (rnd(3)) for (const step of steps) if (['sealed', 'halfSealed'].includes(step.act)) step.act = 'append';
    await both('journal', () => {}, async (mod, dir) => {
      const file = path.join(dir, 'j.ndjson'), answers = [], row = step => JSON.stringify({ seq: step.n, text: 'é'.repeat(step.size) });
      const journal = mod.WorkDataJournals.create({ file: () => file, context: { kind: 'steward-inbox', sessionId: 'steward' }, enabled: () => false, writeJson: mod.atomicWriteJson, validateSealedLine: () => true });
      journal.forget();
      const plain = value => { if (!value) return value; const { authStamp, sealed, sealedTail, stamp, digest, recoveryTicket, edges, ...rest } = value; return { ...rest, tornReserved: rest.tornReserved === true, missing: stamp === 'missing' }; };
      for (const step of steps) {
        const rows = [row(step), row({ ...step, n: step.n + 1 })], text = rows.join('\n') + '\n', S = step.act;
        if (S === 'half') fs.appendFileSync(file, '{"seq":1,"half'); else if (S === 'outside') fs.appendFileSync(file, text); else if (S === 'sealed') fs.appendFileSync(file, sealedRow + '\n'); else if (S === 'halfSealed') fs.appendFileSync(file, sealedRow.slice(0, 20)); else if (S === 'blank') fs.appendFileSync(file, '\n\nnot json\n');
        else if (S === 'remove') fs.rmSync(file, { force: true }); else if (S === 'forget') journal.forget();
        else if (S === 'inPlace') { if (fs.existsSync(file) && fs.statSync(file).size > 20) { const fd = fs.openSync(file, 'r+'); fs.writeSync(fd, 'X', 3); fs.closeSync(fd); } }
        else answers.push([S, await result(async () => {
          if (S === 'append') { await journal.append(rows, () => fsp.appendFile(file, text), null, step.n); return null; }
          if (S === 'appendFail') { await journal.append(rows, async () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); }); return null; }
          if (S === 'appendPart') { await journal.append(rows, async () => { await fsp.appendFile(file, text.slice(0, rows[0].length + 3)); throw Object.assign(new Error('full'), { code: 'ENOSPC' }); }); return null; }
          if (S === 'replace') { await journal.replace(rows, () => fsp.writeFile(file, text)); return null; }
          if (S === 'window') return plain(await journal.readWindow(Infinity, 1)); if (S === 'tail') return plain(await journal.readWindow(500, 200 + step.n));
          if (S === 'legacy') return plain(await journal.readWindow(1, 1, null, false, async () => ({ text: await fsp.readFile(file, 'utf8').catch(() => ''), droppedHead: false })));
          if (S === 'visit') { const got = []; const state = await journal.readWindow(0, 0, (line, ordinal, committed) => { got.push([line.length, line.slice(0, 30), ordinal, committed]); }); return [got, plain(state)]; }
          if (S === 'proof') { const proof = await journal.readProof(1000, 300); await proof.check(); await proof.check({ exact: true }); const { check, ...rest } = proof; return plain(rest); }
          if (S === 'preflight') return plain(await journal.preflight()); if (S === 'complete') return plain(await journal.preflight(null, { complete: true }));
          return journal.plainTip();
        })]);
      }
      for (const answer of answers) count('  journal ' + answer[0] + (answer[1].code ? ' -> ' + answer[1].code : ' ok'));
      return answers;
    });
  }
}
(async () => {
  const only = process.argv[4] || 'all', t0 = Date.now();
  if (only !== 'journals') { await stores(); process.stderr.write('stores ' + (Date.now() - t0) + ' ms\n'); await binaries(); process.stderr.write('binaries ' + (Date.now() - t0) + ' ms\n'); }
  if (only !== 'stores') await journals(Number(process.argv[3] || 400));
  fs.rmSync(WORK, { recursive: true, force: true });
  const total = [...seen].filter(([key]) => !key.startsWith('  ')).reduce((sum, [, n]) => sum + n, 0);
  console.log('cases', total, 'different', differences.length);
  const groups = new Map(); for (const row of differences) { const answer = text => (text.match(/"code":"[^"]*"/g) || ['ok']).join(','); const key = row.label.split(' ').slice(0, 3).join(' ') + ' | old ' + answer(row.old).slice(0, 90) + ' | new ' + answer(row.new).slice(0, 90); (groups.get(key) || groups.set(key, []).get(key)).push(row.label); }
  for (const [key, labels] of groups) console.log(labels.length, key, '::', [...new Set(labels.map(label => label.split(' ').slice(3).join(' ').trim()))].join(', '));
  if (process.argv.includes('--first') && differences.length) { const [a, b] = [differences[0].oldFull, differences[0].newFull].map(text => JSON.parse(text)); a[0].forEach((answer, i) => { const x = JSON.stringify(answer), y = JSON.stringify(b[0][i]); if (x !== y) console.log('#' + i, '\n old', x.slice(0, 400), '\n new', y.slice(0, 400)); }); if (JSON.stringify(a[1]) !== JSON.stringify(b[1])) console.log('files differ'); }
  console.log([...seen].filter(([key]) => key.startsWith('  ')).map(([key, n]) => key.trim() + ' ' + n).join('; '));
})();
