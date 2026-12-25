'use strict';
// Measures the conversation search in two groups (document 153, "the new measure"). It drives the packed program over its real
// interface, in data folders of its own. The literal checker below has code of its own and must not use 06h1.
//
//   node dev-harness/search-groups/search-groups.cjs develop <package> <folder>              development questions, prints the table
//   node dev-harness/search-groups/search-groups.cjs freeze  <package> <questions> <folder>  fixes program, model and questions
//   node dev-harness/search-groups/search-groups.cjs run     <package> <folder>              the one run on the frozen questions
//   node dev-harness/search-groups/search-groups.cjs repeat  <package> <folder>              after a later change: same questions, same results?
//                                                                                       then time, pairs, memory and receipt again
//   node dev-harness/search-groups/search-groups.cjs time    <package> <folder>              the second group, 1,000 and 300,000 passages
//   node dev-harness/search-groups/search-groups.cjs pairs   <package> <package 3.2.1> <folder>   the first group against 3.2.1
//   node dev-harness/search-groups/search-groups.cjs receipt <package> <folder>              acceptance.json for the release gate
//
// <questions>: a .json or .cjs with { documents: [{ id, text }], queries: [{ id, text, dir: 'zh-zh'|'zh-en'|'en-zh'|'en-en',
//   group: 'answerable'|'near'|'offtopic', relevant: [document id] }] }. dir: language of the question, then of the document.
//   near: the topic occurs in the documents, the answer does not. offtopic: the topic does not occur; a real search question.
// Times count only on a quiet computer; start "time" with two processors: cmd /c start /b /wait /affinity 3 node …
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), http = require('node:http'), cp = require('node:child_process'), assert = require('node:assert/strict');
const { releaseEnvironment } = require('../lib/release-checks.js'), { killOwnTree } = require('../lib/kill-own-tree.js'), { getFreePort } = require('../free-port.js');
const measure = require('../lib/search-groups-measure.cjs');
const ROOT = path.resolve(__dirname, '../..'), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), sha = value => crypto.createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8')), write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 1) + '\n', { flag: 'wx' });

// A file of a later program stands beside the first one. For the same program there is no second try: what came out, stays.
function beside(folder, name, program) {
  const first = path.join(folder, name + '.json'); if (!fs.existsSync(first)) return first;
  const old = read(first); if ((old.program || old).productSha256 === program.productSha256) throw Error('already there for this program: ' + first); return path.join(folder, measure.laterName(name, program.productSha256));
}

// ── the library: every document in a conversation of its own between other text, and further conversations ──
// The other text comes from public documents of this repository, never from the evaluation.
function otherText(limit = 1300) {
  const files = cp.execFileSync('git', ['-C', ROOT, 'ls-files', 'docs'], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter(file => file.endsWith('.md') && !/blind|evidence|semantic|152-|153-/i.test(file)).sort((a, b) => sha(a) < sha(b) ? -1 : 1);
  const pieces = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r/g, '').replace(/https?:\/\/\S+/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n');
    for (let at = 0; at + 400 < text.length && pieces.length < limit; at += 480) pieces.push(text.slice(at, at + 480));
  }
  return pieces;
}
function library(documents, layout) {
  const other = otherText(Math.max(1300, documents.length * 2 + 500)), out = []; let cursor = 0;
  const add = (texts, holds) => { const id = 'sess_sg' + String(out.length).padStart(5, '0'), at = new Date(Date.UTC(2026, 0, 1) + out.length * 3600e3).toISOString(); out.push({ id, at, title: 'Thread ' + out.length, texts, holds }); };
  if (layout === 'packed') for (let i = 0; i < documents.length; i += 40) { const part = documents.slice(i, i + 40); add(part.map(doc => doc.text), new Map(part.map((doc, n) => ['m' + n, doc.id]))); }
  else for (const doc of documents) { const before = other.slice(cursor, cursor + 1), after = other.slice(cursor + 1, cursor + 2); cursor += 2; add([...before, doc.text, ...after], new Map([['m' + before.length, doc.id]])); }
  while (cursor < other.length) { add(other.slice(cursor, cursor + 6), new Map()); cursor += 6; }
  return out;
}
function seed(data, conversations, config = {}) {
  const directory = path.join(data, 'sessions'); fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 6, version: '1.0.0', permissionMode: 'default', autoImportClaudeCodeMcp: false, privacyModeV1: 'enhanced', credentialEncryptionV1: true, ...config }));
  for (const one of conversations) {
    fs.writeFileSync(path.join(directory, one.id + '.messages.ndjson'), one.texts.map((content, n) => JSON.stringify({ id: 'm' + n, role: n % 2 ? 'assistant' : 'user', turnSeq: (n >> 1) + 1, createdAt: one.at, content })).join('\n') + '\n');
    fs.writeFileSync(path.join(directory, one.id + '.json'), JSON.stringify({ id: one.id, storageVersion: 2, title: one.title, summary: '', cwd: 'C:/library', pinned: false, createdAt: one.at, updatedAt: one.at, turnSeq: (one.texts.length >> 1) + 1, messageCount: one.texts.length }));
  }
}

// ── a server of our own on it ──
function request(port, route, token, { method = 'GET', body } = {}) {
  return new Promise(resolve => {
    const began = performance.now(), text = body === undefined ? '' : JSON.stringify(body), finish = value => resolve({ ms: performance.now() - began, ...value });
    const call = http.request({ host: '127.0.0.1', port, path: route, method, timeout: 120000, headers: { ...(token ? { 'x-wcw-token': token } : {}), ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) } }, response => {
      let out = ''; response.setEncoding('utf8'); response.on('data', chunk => { out += chunk; }); response.on('end', () => { let json = null; try { json = JSON.parse(out); } catch { /* reported as an error */ } finish({ status: response.statusCode, json }); });
    });
    call.on('error', error => finish({ status: 0, error: error.message })); call.on('timeout', () => call.destroy(Error('timeout'))); if (text) call.write(text); call.end();
  });
}
async function serve(root, data, extra = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'search-groups-home-')), port = await getFreePort();
  const bundled = path.join(root, 'runtime/node/node.exe'), node = fs.existsSync(bundled) ? bundled : process.execPath;
  const child = cp.spawn(node, [path.join(root, 'app/server.js'), 'serve'], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...releaseEnvironment(home, data), WCW_PORT: String(port), PORT: String(port), ...extra } });
  let log = ''; for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { log = (log + chunk).slice(-4000); });
  let live = null; for (let n = 0; n < 600 && !live; n++) { if (child.exitCode !== null) throw Error('the server ended: ' + log); const found = /UI: http:\/\/127\.0\.0\.1:(\d+)/.exec(log); const health = found && await request(Number(found[1]), '/health'); if (health?.json) live = Number(found[1]); else await sleep(200); }
  assert.ok(live, 'the server did not start: ' + log);
  const token = (await request(live, '/api/bootstrap', '', { method: 'POST', body: {} })).json?.token; assert.ok(token, 'no token');
  const get = (query, rest = '') => request(live, '/api/sessions/search?q=' + encodeURIComponent(query) + rest, token);
  return { call: (route, options) => request(live, route, token, options),
    words: async query => { const parts = []; let from = ''; for (let n = 0; n < 40; n++) { const one = await get(query, '&limit=50' + (from ? '&from=' + encodeURIComponent(from) : '')); if (one.status === 409 && n < 39) { await sleep(300); continue; } if (one.json?.whole) parts.length = 0; parts.push(one); from = one.json?.next || ''; if (!from) break; } return parts; },
    related: query => get(query, '&part=related&limit=10'),
    stop: async () => { const gone = new Promise(resolve => child.once('exit', resolve)); await killOwnTree(child); await Promise.race([gone, sleep(10000)]); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }); } };
}
async function prepared(server, say) {
  for (let last = '', refused = 0;;) {
    const words = (await server.words('zzzz zzzz')).at(-1), related = await server.related('is everything prepared'), count = related.json?.count;
    if (words.json?.coverage?.pendingSessions === 0 && related.json?.state === 'ready' && count.prepared === count.sessions) return count;
    refused = words.status === 200 && related.status === 200 ? 0 : refused + 1; if (refused > 12) throw Error('the search refuses: ' + JSON.stringify([words.status, words.json?.error, related.status, related.json?.error]));
    if (['off', 'unavailable'].includes(related.json?.state)) throw Error('the search by meaning is ' + related.json.state);
    const line = JSON.stringify([related.json?.state, count]); if (line !== last) say(line); last = line; await sleep(count?.prepared ? 20000 : 5000);   // every request makes the background work pause
  }
}

// ── one question, as the page shows it ──
async function askBoth(server, one, holds) {
  try {
    const words = await server.words(one.text), related = await server.related(one.text); assert.ok(words.every(part => part.status === 200 && part.json?.ok), 'words ' + words.at(-1).status); assert.ok(related.status === 200 && related.json?.ok, 'related ' + related.status);
    const literal = words.flatMap(part => part.json.results), some = words.flatMap(part => part.json.some || []), { count = {}, state } = related.json, page = sections({ results: literal, some, related: related.json });
    const place = row => holds.get(row.id)?.get(row.reference?.messageId) ?? null, shown = [...page.words, ...page.related.slice(0, 5)].slice(0, 5);
    return { id: one.id, rank: shown.findIndex(row => one.relevant.includes(place(row))) + 1, words: page.words.length, related: Math.min(5, page.related.length), state, prepared: count.prepared ?? 0, sessions: count.sessions ?? 0, unsearched: count.unsearched ?? 1, passages: count.passages ?? 0,
      ms: { words: Math.round(words.reduce((sum, part) => sum + part.ms, 0)), related: Math.round(related.ms) }, digest: sha(JSON.stringify([page.words.map(row => row.id), page.related.map(row => row.id)])) };
  } catch (error) { return { id: one.id, error: String(error.message).slice(0, 200) }; }
}
let pageRules = null;
// The rules of the measured package itself, as a copy, so that Node takes the file for the module that it is.
async function loadPageRules(root) { const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'search-groups-page-')), copy = path.join(folder, 'rules.mjs'); fs.copyFileSync(path.join(root, 'app', measure.PAGE_RULES), copy); pageRules = await import(require('node:url').pathToFileURL(copy).href); fs.rmSync(folder, { recursive: true, force: true }); }
const sections = state => pageRules.searchSections(state);

async function answers(root, material, layout, say) {
  await loadPageRules(root); const conversations = library(material.documents, layout), data = fs.mkdtempSync(path.join(os.tmpdir(), 'search-groups-')), holds = new Map(conversations.map(one => [one.id, one.holds]));
  seed(data, conversations); const server = await serve(root, data);
  try {
    const count = await prepared(server, say), rows = []; say(layout + ': ' + JSON.stringify(count));
    for (const one of material.queries) rows.push(await askBoth(server, one, holds));
    return { layout, conversations: conversations.length, passages: count.passages, rows };
  } finally { await server.stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 }); }
}

// ── the first group: right, complete, independent of the model ──
const flat = text => String(text).normalize('NFKC').toLowerCase().replace(/\s+/g, ' '), letter = char => char !== undefined && /[\p{L}\p{N}]/u.test(char) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(char);
function holdsWord(text, word) { for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) if (!letter(word[0]) || !letter(text[at - 1]) && (word.length > 2 || !letter(text[at + word.length]))) return true; return false; }
// Two pieces of a message that a person might remember: Latin words from four letters on, or pairs of Chinese characters.
function piecesOf(text) { return (flat(text).match(/[a-z]{4,}|[一-鿿]{2,3}/g) || []).filter((piece, n, all) => all.indexOf(piece) === n && !/^(?:what|which|when|where|there|this|that|these|those|多少|什么|怎么|为什么|哪些|哪个|哪里|几个|如何|是否)$/.test(piece)); }
function literalSearches(documents, conversations) {
  const out = [], titles = conversations.map(one => one.title);
  documents.forEach((doc, n) => {
    const text = doc.text.replace(/\s+/g, ' '), start = parseInt(sha(doc.id).slice(0, 6), 16) % Math.max(1, text.length - 14), phrase = text.slice(start, start + 14).trim(), pieces = piecesOf(doc.text);
    out.push({ kind: 'phrase', query: phrase });
    if (pieces.length > 3) out.push({ kind: 'two words', query: pieces[pieces.length - 1] + ' ' + pieces[0] });
    if (n % 8 === 0) out.push({ kind: 'name', query: titles[n % titles.length] });
  });
  return out.filter(one => one.query.length >= 4 && /[\p{L}]/u.test(one.query) && !/[a-z][\w]*[-_:]\w*\d/i.test(one.query));
}
// must: those that hold the phrase, or both words. may: also those that hold all words of a phrase somewhere in one message.
// As the page adds it up: one that was written meanwhile and was not known yet counts one more.
function totalOf(parts) { const seen = new Set(); let total = 0; parts.forEach((part, n) => { total += part.json.total; for (const row of part.json.results) { if (n && row.moved && !seen.has(row.id)) total++; seen.add(row.id); } }); return total; }
const cutter = new Intl.Segmenter('zh', { granularity: 'word' }), EMPTY_WORDS = /^(?:多少|多少钱|什么|怎么|怎样|怎么样|怎么办|为什么|为何|哪些|哪个|哪里|几个|几天|几点|多久|几时|何时|如何|是否|能否|可以|一下|我们|你们|他们)$/;
function expectedOf(one, conversations) {
  const phrase = flat(one.query).trim(), both = one.kind === 'two words' ? phrase.split(' ') : null;
  const all = both || [...cutter.segment(phrase)].filter(part => part.isWordLike && ([...part.segment].length > 1 || letter(part.segment)) && !EMPTY_WORDS.test(part.segment)).map(part => part.segment);
  const having = test => conversations.filter(talk => [...talk.texts, talk.title + '\n' + 'C:/library'].some(text => test(flat(text)))).map(talk => talk.id), whole = hay => hay.includes(phrase), words = hay => all.length > 0 && all.every(word => hay.includes(word));
  return { must: having(hay => whole(hay) || both !== null && both.every(word => holdsWord(hay, word))), may: having(hay => whole(hay) || words(hay)) };
}
async function literal(root, material, say) {
  const conversations = library(material.documents, 'between'), searches = literalSearches(material.documents, conversations), runs = [], states = {};
  const once = async (name, config, env, writing) => {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'search-groups-')); seed(data, conversations, config); const server = await serve(root, data, env); let busy = writing, writer = null, writes = 0;
    try {
      for (let n = 0; n < 600; n++) { if ((await server.words('zzzz zzzz')).at(-1).json?.coverage?.pendingSessions === 0) break; await sleep(1000); }
      // A conversation that gets a new name all the time is one that somebody is writing.
      if (writing) writer = (async () => { while (busy) { await server.call('/api/sessions/' + conversations.at(-1).id, { method: 'PATCH', body: { title: 'being written ' + writes++ } }); await sleep(40); } })();
      const rows = [], digests = [];
      // While something is written every search goes the long way round, in groups. Then as many as the measure asks for are enough.
      const every = writing ? Math.max(1, Math.floor(searches.length / (measure.LIMITS.literalSearches * 1.25))) : 1;
      for (const one of searches.filter((_, n) => n % every === 0)) {
        const other = id => !writing || id !== conversations.at(-1).id, { must, may } = expectedOf(one, conversations), expected = must.filter(other), parts = await server.words(one.query), bad = parts.find(part => part.status !== 200 || !part.json?.ok || part.json.reason);
        if (bad) { rows.push({ query: sha(one.query), kind: one.kind, error: String(bad.json?.reason || bad.json?.error?.code || bad.status) }); continue; }
        const shown = [...new Set(parts.flatMap(part => part.json.results).map(row => row.id))].filter(other), total = totalOf(parts), allowed = new Set(may);
        rows.push({ query: sha(one.query), kind: one.kind, expected: expected.length, shown: shown.length, total, wrong: shown.filter(id => !allowed.has(id)).length,
          missing: total <= 50 ? expected.filter(id => !shown.includes(id)).length : Math.max(0, expected.length - total) });
        digests.push(sha(JSON.stringify(parts.flatMap(part => part.json.results).map(row => [row.id, row.snippet, row.reference?.messageId]))));
      }
      say(name + ': ' + rows.length + ' searches' + (writing ? ', ' + writes + ' writes meanwhile' : '')); return { rows, digests };
    } finally { busy = false; await writer; await server.stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 }); }
  };
  const quiet = await once('model on', {}, {}, false); runs.push({ writing: false, rows: quiet.rows }); states.on = quiet.digests;
  runs.push({ writing: true, rows: (await once('while a conversation is written', {}, {}, true)).rows });
  states.off = (await once('switched off', { semanticRetrievalV1: false }, {}, false)).digests; states.disabled = (await once('model not available', {}, { RUYI_DISABLE_SEMANTIC: '1' }, false)).digests;
  return { runs, states };
}

// ── the times ──
// 300,000 passages would take the model eleven hours. Here the numbers of the stored passages are made up and stored without the
// usual pauses, before anything is timed; the question, the ranking, the reading, the checks and the protection of private data are the real ones.
async function timeOf(root, passages, say) {
  const other = otherText(), text = other.join('\n'), conversations = []; let at = 0; const chars = passages * 80, each = Math.min(160000, Math.ceil(chars / 25));
  for (let done = 0; done < chars; done += each) { const texts = []; for (let used = 0; used < each; used += 2000) { let piece = '';  while (piece.length < 2000) { piece += text.slice(at, at + 2000 - piece.length); at = (at + 2000) % text.length; } texts.push('#' + conversations.length + '.' + texts.length + ' ' + piece); } conversations.push({ id: 'sess_tm' + String(conversations.length).padStart(5, '0'), at: new Date(Date.UTC(2026, 0, 1) + conversations.length * 3600e3).toISOString(), title: 'Thread ' + conversations.length, texts, holds: new Map() }); }
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'search-groups-')); seed(data, conversations);
  const preload = path.join(data, 'made-up-numbers.cjs'); fs.writeFileSync(preload, `const M=require('node:module'),load=M.prototype._compile;M.prototype._compile=function(code,file){if(/app[\\\\/]server\\.js$/.test(file)){const swap=(from,to)=>{if(code.split(from).length!==2)throw Error('made-up-numbers: not where it was: '+from);code=code.replace(from,()=>to);};swap('BACKGROUND_ENCODE_BATCH=8','BACKGROUND_ENCODE_BATCH=128');swap(/BACKGROUND_ENCODE_GAP_MS=\\d+/.exec(code)[0],'BACKGROUND_ENCODE_GAP_MS=0');swap('const SessionFullTextIndex = (','{const real=SemanticRuntimeHooks;let n=1;const vector=()=>Array.from({length:768},()=>{n=(n*1103515245+12345)%2147483648;return n/2147483648-.5;});const wait=setInterval(()=>{if(!real.encode||real.encode.made)return;const encode=real.encode;real.encode=async(texts,options)=>{if(options.role!=="document")return encode(texts,options);await options.beforeEncode?.();return{ok:true,modelFingerprint:real.descriptor().modelFingerprint,vectors:texts.map(vector)};};real.encode.made=true;real.estimateEncodingBudget=(of=>(role,count,t)=>role==="document"?1:of(role,count,t))(real.estimateEncodingBudget);clearInterval(wait);},20);}\\nconst SessionFullTextIndex = (');}return load.call(this,code,file);};`);
  const questions = Array.from({ length: 25 }, (_, n) => ['Who decided about ', 'When was the last change of ', 'How long does it take to check ', '谁负责', '什么时候完成'][n % 5] + other[n * 31 % other.length].replace(/[^\p{L}\p{N} ]/gu, ' ').trim().slice(0, 24) + '?');
  const env = { NODE_OPTIONS: '--require "' + preload.replace(/\\/g, '/') + '"' }; let server = await serve(root, data, env);
  try {
    const count = await prepared(server, say), warm = [], cold = []; await server.related('one more to warm up');
    for (const one of questions.slice(0, 20)) { const value = await server.related(one); warm.push(value.status === 200 && value.json.state === 'ready' ? value.ms : null); }
    // After ten quiet minutes the numbers have left memory: the same as a program that has just been started and is ready.
    for (const one of questions.slice(20)) { await server.stop(); server = await serve(root, data, env); for (let n = 0; n < 300; n++) { if ((await server.related('k8s-prod-17')).json?.state === 'code' && (await server.call('/api/status')).json?.semanticRuntime?.state === 'ready') break; await sleep(1000); } const value = await server.related(one); cold.push(value.status === 200 && value.json.state === 'ready' ? value.ms : null); }
    return { passages: count.passages, conversations: conversations.length, warm, cold };
  } finally { await server.stop(); fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 }); }
}

const programOf = root => ({ serverSha256: sha(fs.readFileSync(path.join(root, 'app/server.js'))), productSha256: measure.productDigest(...['server.js', measure.PAGE_RULES].map(name => fs.readFileSync(path.join(root, 'app', name), 'utf8'))), modelLockSha256: sha(fs.readFileSync(path.join(root, 'resources/gemma2/portable-lock.json'))) });
const machine = () => ({ computer: os.cpus()[0].model.trim(), processors: os.availableParallelism(), memoryGB: Math.round(os.totalmem() / 2 ** 30) });
async function main() {
  const [mode, ...args] = process.argv.slice(2), say = text => console.log(new Date().toTimeString().slice(0, 8), text);
  if (mode === 'develop') {
    process.env.SEMANTIC_DEV_SET ||= 'all'; const dev = require('../bench/bilingual/consumed-corpora.cjs'), [root, folder] = args; fs.mkdirSync(folder, { recursive: true });
    // Of the questions without a topic only real searches count: they end like a question and have at least eight characters.
    const material = { documents: dev.documents, queries: dev.queries.filter(one => one.group !== 'offtopic' || /[?？]\s*$/.test(one.text) && one.text.length >= 8) };
    const frozen = material.queries.map(measure.frozenQuestion), run = await answers(path.resolve(root), material, 'between', say), packed = await answers(path.resolve(root), material, 'packed', say), words = await literal(path.resolve(root), material, say);
    const value = { program: programOf(path.resolve(root)), frozen, run, packed, words }; fs.writeFileSync(path.join(folder, 'develop.json'), JSON.stringify(value, null, 1) + '\n'); console.log(measure.table(value)); return;
  }
  if (mode === 'freeze') {
    const [root, questions, folder] = args; fs.mkdirSync(folder, { recursive: true }); const material = /\.c?js$/.test(questions) ? require(path.resolve(questions)) : read(questions), { documents, queries } = material;
    const used = new Set(read(path.join(__dirname, 'used-questions.json')).questions), frozen = queries.map(measure.frozenQuestion); measure.checkQuestions(frozen, documents, used);
    write(path.join(folder, 'material.json'), { documents, queries });
    write(path.join(folder, 'freeze.json'), { schema: 1, kind: 'search-groups-freeze', frozenAt: new Date().toISOString(), materialSha256: sha(fs.readFileSync(path.join(folder, 'material.json'))), program: programOf(path.resolve(root)), measureSha256: measure.measureDigest(), questions: frozen }); say('frozen: ' + queries.length + ' questions'); return;
  }
  if (mode === 'run' || mode === 'repeat') {
    const [root, folder] = args, bytes = fs.readFileSync(path.join(folder, 'freeze.json')), freeze = JSON.parse(bytes), program = programOf(path.resolve(root)); assert.equal(sha(fs.readFileSync(path.join(folder, 'material.json'))), freeze.materialSha256, 'the questions have changed since the freeze'); assert.equal(freeze.measureSha256, measure.measureDigest(), 'the measure has changed since the freeze'); if (mode === 'repeat') assert.ok(!fs.existsSync(path.join(folder, measure.laterName('repeat', program.productSha256))), 'already repeated for this program');
    if (mode === 'run') { assert.ok(!fs.existsSync(path.join(folder, 'started.json')), 'these questions have been used: after a change use "repeat", for a new decision new questions'); assert.equal(program.productSha256, freeze.program.productSha256, 'not the frozen program'); write(path.join(folder, 'started.json'), { startedAt: new Date().toISOString() }); }
    const material = read(path.join(folder, 'material.json')), run = await answers(path.resolve(root), material, 'between', say);
    if (mode === 'repeat') { const name = measure.laterName('repeat', program.productSha256); write(path.join(folder, name), { schema: 1, kind: 'search-groups-repeat', measureSha256: measure.measureDigest(), freezeSha256: sha(bytes), program, ...run, words: await literal(path.resolve(root), material, say) }); say(name); return; }
    write(path.join(folder, 'run.json'), { schema: 1, kind: 'search-groups-run', measureSha256: measure.measureDigest(), freezeSha256: sha(bytes), program, ...run });
    write(path.join(folder, 'packed.json'), { schema: 1, kind: 'search-groups-packed', measureSha256: measure.measureDigest(), freezeSha256: sha(bytes), program, ...await answers(path.resolve(root), material, 'packed', say) });
    write(path.join(folder, 'words.json'), { schema: 1, kind: 'search-groups-words', measureSha256: measure.measureDigest(), freezeSha256: sha(bytes), program, ...await literal(path.resolve(root), material, say) }); return;
  }
  if (mode === 'time') { const [root, folder, ...sizes] = args; beside(folder, 'time', programOf(path.resolve(root))); const out = { schema: 1, kind: 'search-groups-time', measureSha256: measure.measureDigest(), program: programOf(path.resolve(root)), machine: machine() }; fs.mkdirSync(folder, { recursive: true }); for (const [name, size] of [['small', Number(sizes[0]) || 1000], ['large', Number(sizes[1]) || 300000]]) { out[name] = await timeOf(path.resolve(root), size, say); say(name + ' ' + JSON.stringify(out[name])); } write(beside(folder, 'time', out.program), out); return; }
  if (mode === 'pairs') {
    const [root, before, folder, count = '100', size = '2000000'] = args, other = otherText().join('\n'), conversations = []; fs.mkdirSync(folder, { recursive: true }); beside(folder, 'pairs', programOf(path.resolve(root)));
    for (let n = 0; n < Number(size) / 20000; n++) conversations.push({ id: 'sess_pr' + String(n).padStart(5, '0'), at: new Date(Date.UTC(2026, 0, 1) + n * 3600e3).toISOString(), title: 'Thread ' + n, texts: Array.from({ length: 10 }, (_, k) => { const at = (n * 20000 + k * 2000) % (other.length - 2000); return '#' + n + ' ' + other.slice(at, at + 2000); }), holds: new Map() });
    const words = [...new Set(conversations.slice(0, 40).flatMap(one => piecesOf(one.texts[3]).slice(0, 3)))].slice(0, 25), places = [root, before].map(() => fs.mkdtempSync(path.join(os.tmpdir(), 'search-groups-'))), servers = [];
    try {
      for (const [n, one] of [root, before].entries()) { seed(places[n], conversations, { semanticRetrievalV1: false }); servers.push(await serve(path.resolve(one), places[n])); }
      for (const server of servers) for (let n = 0; n < 600; n++) { const value = await server.call('/api/sessions/search?limit=30&q=zzzz%20zzzz'); if (value.json?.coverage?.pendingSessions === 0) break; await sleep(1000); }
      const out = { first: [], complete: [] };
      for (const [name, rest] of [['first', '&limit=30&preview=1'], ['complete', '&limit=30']]) for (let n = 0; n < Number(count); n++) { const pair = [], rows = [], order = n % 2 ? [0, 1] : [1, 0]; for (const which of order) { const value = await servers[which].call('/api/sessions/search?q=' + encodeURIComponent(words[n % words.length]) + rest); pair[which] = value.status === 200 && value.json.ok && !value.json.reason ? value.ms : null; rows[which] = (value.json?.results || []).map(row => row.id); } out[name].push({ now: pair[0], before: pair[1], rowsNow: rows[0].length, rowsBefore: rows[1].length, inBoth: rows[0].filter(id => rows[1].includes(id)).length }); }
      const program = programOf(path.resolve(root)); write(beside(folder, 'pairs', program), { schema: 1, kind: 'search-groups-pairs', measureSha256: measure.measureDigest(), program, before: sha(fs.readFileSync(path.join(before, 'app/server.js'))), machine: machine(), characters: Number(size), ...out });
    } finally { for (const server of servers) await server.stop(); for (const place of places) fs.rmSync(place, { recursive: true, force: true, maxRetries: 5 }); }
    return;
  }
  if (mode === 'receipt') { const folder = path.resolve(args[1]), program = programOf(path.resolve(args[0])), relative = path.relative(ROOT, folder).split(path.sep).join('/'), receipt = measure.receipt(name => { const file = path.join(folder, name); return fs.existsSync(file) ? { path: relative + '/' + name, sha256: sha(fs.readFileSync(file)), value: read(file) } : null; }, program); write(beside(folder, 'acceptance', program), receipt);
    const files = Object.fromEntries(receipt.rawEvidence.map(item => [path.basename(item.path, '.json').split('-')[0], read(path.join(folder, path.basename(item.path)))])); if (files.repeat) files.words = files.repeat.words; console.log(measure.table(files)); console.log('passed:', receipt.passed, ...receipt.problems); if (!receipt.passed) process.exitCode = 1; return; }
  throw Error('see the head of this file');
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { beside, library, literalSearches, expectedOf };
