'use strict';
// The real file_search over the big folder of make-corpus.py, with the text of the documents from a file (measure.cjs, ask-model.cjs):
// reading 6,000 documents takes minutes and is not what is measured. The search itself gets ten times the time it has in the product
// (as on 24 December): on a busy computer rg would otherwise be cut off after 10 seconds, and the slow way behind it sees only a part
// of the folder. That would measure the load. Everything else is the product as it stands in server.js; `real` leaves the times alone.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const HEADING = /^## (?:Page \d+$|Sheet ".*" (?:\(hidden\) )?\([^()]*\.xml\)$|[\w./-]+\.xml$)/i, share = text => { const bytes = new Uint8Array(new SharedArrayBuffer(Buffer.byteLength(text))); Buffer.from(bytes.buffer).write(text); return bytes; };
// choose(documents, seconds, wanted) says which of them have been read by now; without it all.
function load(corpus, textFile, { real = false, choose = null, names = [] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-search-measure-')), folder = fs.realpathSync(path.join(corpus, 'files'));
  for (const name of ['NODE_OPTIONS', 'PYTHONPATH', 'PYTHONHOME', 'RUYI_BUNDLED_PYTHON']) delete process.env[name];
  Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
  const app = require('../lib/server-internals').loadServerInternals(['readConfig', 'TOOL_HANDLERS', 'encodeModelToolResult', ...names], { transform: source => {
    const swap = (from, to, times = 1) => { if (source.split(from).length !== times + 1) throw Error('the source changed: ' + from); source = source.replaceAll(from, () => to); };
    swap('await FileVisualIo.documentTexts(', 'await globalThis.__documentTexts(');
    if (!real && !process.env.RUYI_TEST_SERVER_JS) { swap('const REGEX_SCAN_MAX_MS = 10000;', 'const REGEX_SCAN_MAX_MS = 100000;'); swap('Number(opts.rgTimeoutMs || 10000)', 'Number(opts.rgTimeoutMs || 100000)', 3); }
    return source;
  }, withEval: true });
  // What stands around the search takes most of its time in a folder of this size and changes nothing in the result here. `real` measures with it.
  if (!real) app.__eval('isSensitiveDataPath = () => false; isSensitiveHardlinkAlias = async () => false; discoverPrunedDirs = async () => []; rgSkippedLargeFiles = async () => [];');
  const texts = new Map(fs.readFileSync(textFile, 'utf8').split('\n').filter(Boolean).map(line => { const row = JSON.parse(line); return [path.join(folder, row.path).toLowerCase(), typeof row.text === 'string' ? { text: row.text, shared: share(row.text), blank: !row.text.split(/\r?\n/).some(l => /\S/.test(l) && !HEADING.test(l)), headings: row.headings } : { code: row.why }]; }));
  globalThis.__documentTexts = async (files, _helper, _signal, seconds, wanted) => new Map((choose ? choose(files, seconds, wanted) : files).map(file => [file, texts.get(file.toLowerCase()) || { code: 'document_invalid' }]));
  return { app, folder, documents: [...texts].filter(([file, text]) => /\.(?:docx|pptx|xlsx|pdf)$/.test(file) && typeof text.text === 'string' && !text.blank).length, end: () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }), context: async () => { const config = { ...(await app.readConfig()), permissionMode: 'default', defaultWorkspace: folder, workspaces: [{ path: folder, read: true, write: false }] }; return { session: { id: 'sess_measure', cwd: folder }, sessionId: 'sess_measure', cwd: folder, config, mainTurn: true }; } };
}
// Does the result of one search hold the passage with the answer, does it name the file? under: the folder that was searched.
// A heading is no answer ("8. Disputes" is not eight days). Where two files are needed (`all`), one file cannot hold it: null.
function holds(question, got, under = '') {
  const want = question.file.replace(/^files\//, '').toLowerCase(), name = row => path.join(under, row.relativePath).replaceAll('\\', '/').toLowerCase(), hits = (got.matches || []).filter(row => name(row) === want).flatMap(row => row.matches || [row]).map(hit => [hit.text, ...(hit.context || []).map(line => line.text)].join('\n').split('\n').filter(line => !/^\s*#/.test(line)).join('\n'));
  return { passage: question.all ? null : hits.length > 0 && question.expect.length > 0 && question.expect.every(e => hits.some(text => new RegExp(e, 'i').test(text))), file: hits.length > 0 || Object.keys(got.moreFiles || {}).some(relativePath => name({ relativePath }) === want) };
}
const plainPattern = words => words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
// The search as it has to be before anything is paid: rg found the files, and every document of the folder took part.
async function ready({ app, folder, context, documents }) {
  const got = await app.TOOL_HANDLERS.file_search.handler({ root: folder, pattern: 'contract|合同' }, await context()), searched = got.documentsSearched || 0;
  return { ok: got.ok === true && got.engine !== 'js' && searched >= documents * 0.99, engine: got.engine || 'rg', searched, documents };
}
module.exports = { ready, load, holds, plainPattern };
