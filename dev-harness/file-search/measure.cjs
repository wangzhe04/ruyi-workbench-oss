#!/usr/bin/env node
'use strict';
// What does file_search give back for questions whose answer stands in one of 10,000 documents? No model, nothing is sent.
//   python make-corpus.py <corpus> ...            invented documents and questions (see there)
//   node measure.cjs <corpus> <texts.ndjson>      [--cold [--ahead 1000]] [--server <old server.js>] [--every 5] [--time]
// asked.json has, for each question with an answer, the searches that a model (deepseek-flash) really made with the tool of 3.2,
// and the words it used when it could ask for words. For every search: does the result hold the passage with the answer, does it
// name the file, how long is it. The numbers behind the plan of 3.4; not a test, it needs the big folder.
// texts.ndjson = one line { path, text, headings, why } per document, as `native-file-read.py --search` gives them: reading 6,000
// documents takes minutes and is not what is measured. --every 5: every fifth question. --cold: only as many as fit in the time are read, 12 per second. --ahead 1000: that many were read in the background before the question (13bs), the small ones first.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const args = process.argv.slice(2), at = name => args.indexOf('--' + name), [corpus, textFile] = args, cold = at('cold') >= 0, every = at('every') >= 0 ? Number(args[at('every') + 1]) : 1;
if (at('server') >= 0) process.env.RUYI_TEST_SERVER_JS = path.resolve(args[at('server') + 1]);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-search-measure-')), folder = fs.realpathSync(path.join(corpus, 'files'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['readConfig', 'TOOL_HANDLERS', 'encodeModelToolResult'], { transform: source => {
  const from = 'await FileVisualIo.documentTexts('; if (source.split(from).length !== 2) throw Error('the source changed'); return source.replace(from, 'await globalThis.__documentTexts(');
}, withEval: true });
// What stands around the search takes most of its time in a folder of this size and changes nothing in the result here. --time measures with it.
if (at('time') < 0) app.__eval('isSensitiveDataPath = () => false; isSensitiveHardlinkAlias = async () => false; discoverPrunedDirs = async () => []; rgSkippedLargeFiles = async () => [];');
const HEADING = /^## (?:Page \d+$|Sheet ".*" (?:\(hidden\) )?\(xl\/[^)]*\)$|[\w./-]+\.xml$)/, share = text => { const bytes = new Uint8Array(new SharedArrayBuffer(Buffer.byteLength(text))); Buffer.from(bytes.buffer).write(text); return bytes; };
const texts = new Map(fs.readFileSync(textFile, 'utf8').split('\n').filter(Boolean).map(line => { const row = JSON.parse(line); return [path.join(folder, row.path).toLowerCase(), typeof row.text === 'string' ? { text: row.text, shared: share(row.text), blank: !row.text.split(/\r?\n/).some(l => /\S/.test(l) && !HEADING.test(l)), headings: row.headings } : { code: row.why }]; }));
const sizes = new Map(), size = file => { if (!sizes.has(file)) sizes.set(file, fs.statSync(file).size); return sizes.get(file); }; let kept = new Set();
const ahead = at('ahead') < 0 ? [] : [...fs.readdirSync(folder, { recursive: true })].map(name => path.join(folder, name)).filter(file => /\.(?:pdf|docx|pptx|xlsx)$/i.test(file)).sort((a, b) => size(a) - size(b)).slice(0, Number(args[at('ahead') + 1]));
globalThis.__documentTexts = async (files, _helper, _signal, seconds, wanted = () => 0) => {
  const known = files.filter(file => kept.has(file)), other = files.filter(file => !kept.has(file)).map(file => ({ file, wanted: wanted(file), size: size(file) })).sort((a, b) => b.wanted - a.wanted || a.size - b.size).map(row => row.file);
  const read = cold ? other.slice(0, 12 * (typeof seconds === 'function' ? seconds(known.length) : seconds)) : other;
  for (const file of read) kept.add(file);
  return new Map([...known, ...read].map(file => [file, texts.get(file.toLowerCase()) || { code: 'document_invalid' }]));
};
(async () => {
  const config = { ...(await app.readConfig()), permissionMode: 'default', defaultWorkspace: folder, workspaces: [{ path: folder, read: true, write: false }] }, ctx = { session: { id: 'sess_measure', cwd: folder }, sessionId: 'sess_measure', cwd: folder, config, mainTurn: true };
  const questions = JSON.parse(fs.readFileSync(path.join(corpus, 'questions.json'), 'utf8')), asked = JSON.parse(fs.readFileSync(path.join(__dirname, 'asked.json'), 'utf8')), sum = {}, started = Date.now(), todo = questions.filter(q => asked[q.id]).filter((q, i) => i % every === 0);
  const one = async q => { for (const [set, searches] of [['as asked', asked[q.id].asked], ['with the words of the question', [{ pattern: asked[q.id].words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') }]]]) {
    const all = sum[set] ||= { questions: 0, searches: 0, passage: 0, file: 0, characters: 0, slowest: 0, ms: 0 }; let passage = false, file = false; all.questions += 1; if (cold) kept = new Set(ahead);
    for (const { root: under = '', ...rest } of searches) {
      const from = Date.now(), got = await app.TOOL_HANDLERS.file_search.handler({ ...rest, root: path.join(folder, under) }, ctx), ms = Date.now() - from; all.ms += ms; all.slowest = Math.max(all.slowest, ms);
      if (!got.ok) { if (!['not_a_directory', 'not_found'].includes(got.code)) throw Error(JSON.stringify(got).slice(0, 300)); got.matches = []; }   // the model once gave a file as the folder; and a folder of another collection does not exist
      const want = q.file.replace(/^files\//, ''), name = row => path.join(under, row.relativePath).replaceAll('\\', '/'), hits = got.matches.filter(row => name(row) === want).flatMap(row => row.matches || [row]).map(hit => [hit.text, ...(hit.context || []).map(line => line.text)].join('\n'));
      if (hits.length && q.expect.every(e => hits.some(text => new RegExp(e, 'i').test(text)))) passage = true;
      if (hits.length || Object.keys(got.moreFiles || {}).some(relativePath => name({ relativePath }) === want)) file = true;
      all.searches += 1; all.characters += String(await app.encodeModelToolResult('file_search', got)).length;
    }
    all.passage += passage; all.file += file;
  } };
  // Three questions at once; one at a time with --cold, because there the documents read so far belong to one question.
  await Promise.all(Array.from({ length: cold ? 1 : 3 }, async () => { while (todo.length) await one(todo.shift()); }));
  for (const set in sum) { const s = sum[set]; console.log(`${set}: ${s.searches} searches for ${s.questions} questions | passage with the answer ${s.passage} | file named ${s.file} | ${Math.round(s.characters / s.searches)} characters per search | ${Math.round(s.ms / s.searches)} ms, slowest ${s.slowest}`); }
  console.log(Math.round((Date.now() - started) / 1000) + ' s'); fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
