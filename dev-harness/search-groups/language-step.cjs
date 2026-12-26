'use strict';
// The step between the languages in 13ao, and what it does on the development questions. Not a measure for a release: search-groups.cjs is that one.
//
//   node dev-harness/search-groups/language-step.cjs step  <package> <folder> <old sets>   computes the step from all pairs and compares it with the one in 13ao
//   node dev-harness/search-groups/language-step.cjs table <package> <folder> <old sets>   the second group and the hints by words for every set, in a library of its own
//
// <package>: an unpacked offline package; its model is used, nothing else of it. <folder>: keeps the numbers of the texts, so that a second run is quick.
// <old sets>: the folder with the six acceptance fixtures of the research on search by meaning. Whoever runs this names it; no code outside of it does.
// step: a question in Chinese minus a question in English about the same document, the mean over all documents that are asked about in both languages. In most
// sets the two are translations of each other. In the memory sets (74 of the 562 pairs) they often ask about different things in the same text; without those
// pairs the step has nearly the same direction (0.998). The mixed sets do not take part: their questions are in no single language.
// table: every set is counted with the step that the other sets give, so no question helps to find its own answer. Floor and limits are the ones in 13ao, which
// were chosen with these sets: how it reads with those held out, too, stands in document 153. The page rules are copied in short here: words first, then one near
// row and one hint in turn. On 26 December this gave the same as the packed program, up to the place of 6 answers among 960 questions (there the step comes from all pairs).
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto'), { createRequire } = require('node:module');
const ROOT = path.resolve(__dirname, '../..'), { library } = require('./search-groups.cjs');
const source = name => fs.readFileSync(path.join(ROOT, 'ruyi-workbench/app/src', name), 'utf8');
const { Windows, codesOf, Words, Passages } = vm.runInNewContext(['06h9-semantic-policy.js', '06ha-semantic-retrieval.js', '06h1-search-words.js', '13ao-session-related.js'].map(source).join('\n')
  + '\n({ Windows: SemanticOriginalWindows, codesOf: SemanticRetrieval.structuredIds, Words: SearchWords, Passages: SessionPassages });', { require, Buffer, Intl });
const languageOf = text => /\p{Script=Han}/u.test(text) ? 'zh' : 'en';

// ── the questions: every set that was used before, and the development questions of 26 December. mixed: both scripts in a question or a text ──
function sets(old) {
  process.env.SEMANTIC_DEV_SET = 'all'; const dev = require('../bench/bilingual/consumed-corpora.cjs'), out = [];
  out.push({ name: 'memory sets', documents: dev.documents, queries: dev.queries.filter(one => one.group !== 'offtopic' || /[?？]\s*$/.test(one.text) && one.text.length >= 8) });
  for (const name of ['acceptance', 'acceptance-v2', 'acceptance-v3', 'acceptance-v4', 'acceptance-v5', 'acceptance-v6']) {
    const set = require(path.join(path.resolve(old), name + '-fixture.cjs')), texts = new Map(set.documents.map(doc => [doc.id, doc.text]));
    out.push({ name, documents: set.documents, queries: [...set.queries.map(one => ({ ...one, dir: languageOf(one.text) + '-' + languageOf(texts.get(one.relevant[0])), group: 'answerable' })), ...set.noAnswer.map((one, n) => ({ id: 'none' + n, text: one.text || one, group: 'offtopic', relevant: [] }))] });
  }
  const given = process.argv.slice();
  for (const [name, ...options] of [['bilingual-check', '', '--transfer', '--validation'], ['preview2-pairs', '', '--evaluation'], ['preview2-unseen', '']]) {
    const file = require.resolve('../bench/bilingual/' + name + '.cjs'), documents = [], queries = [];
    options.forEach((option, n) => { process.argv = [given[0], given[1], option].filter(Boolean); delete require.cache[file]; const part = require(file), id = one => n + '-' + one;
      documents.push(...part.documents.map(doc => ({ ...doc, id: id(doc.id) }))); queries.push(...part.queries.filter(one => one.relevant.length).map(one => ({ ...one, id: id(one.id), group: 'answerable', relevant: one.relevant.map(id) }))); });
    out.push({ name, documents, queries });
  }
  process.argv = given; out.push({ name: 'development-questions', ...require('./development-questions.cjs') });
  const mixed = require('./mixed-questions.cjs'); out.push({ name: 'mixed', ...mixed, mixed: true }, { name: 'mixed, by the reviewer', ...mixed.reviewer, mixed: true }); return out;
}

// ── the numbers of the model, with the prefixes of the packaged worker ──
async function numbers(root, folder, items) {
  const file = path.join(folder, 'numbers.f32'), names = path.join(folder, 'numbers.txt'), known = new Map(), keyOf = (role, text) => crypto.createHash('sha256').update(role + '\0' + text).digest('hex');
  fs.mkdirSync(folder, { recursive: true });
  if (fs.existsSync(names)) { const bytes = fs.readFileSync(file); fs.readFileSync(names, 'utf8').split('\n').filter(Boolean).forEach((key, n) => { const row = new Float32Array(768); Buffer.from(row.buffer).set(bytes.subarray(n * 3072, n * 3072 + 3072)); known.set(key, row); }); }
  const todo = [...new Map(items.map(([role, text]) => [keyOf(role, text), [role, text]])).entries()].filter(([key]) => !known.has(key));
  if (todo.length) {
    const base = path.join(root, 'resources/gemma2'), { SPEC } = require(path.join(base, 'embeddinggemma2-live-contract.cjs')), load = createRequire(path.join(base, 'runtime/package.json')), { Tokenizer } = load('@huggingface/tokenizers'), ort = load('onnxruntime-node');
    const json = name => JSON.parse(fs.readFileSync(path.join(base, 'model', name), 'utf8')), tokenizer = new Tokenizer(json('tokenizer.json'), json('tokenizer_config.json')), none = () => new ort.Tensor('float32', new Float32Array(0), [0, 512]);
    const session = await ort.InferenceSession.create(path.join(base, 'model/onnx/model_q4.onnx'), { executionProviders: ['cpu'], intraOpNumThreads: 4, interOpNumThreads: 1, logSeverityLevel: 4 });
    for (const [n, [key, [role, text]]] of todo.entries()) {
      const { ids, attention_mask: mask } = tokenizer.encode(SPEC.prefix[role] + text, { add_special_tokens: true }), tensor = list => new ort.Tensor('int64', BigInt64Array.from(list, BigInt), [1, list.length]);
      const row = Float32Array.from((await session.run({ input_ids: tensor(ids), attention_mask: tensor(mask), image_features: none(), video_features: none(), audio_features: none() })).sentence_embedding.data);
      fs.appendFileSync(file, Buffer.from(row.buffer)); fs.appendFileSync(names, key + '\n'); known.set(key, row); if (n % 1000 === 999) console.log((n + 1) + ' of ' + todo.length + ' texts');
    }
    await session.release();
  }
  return (role, text) => known.get(keyOf(role, text));
}
const DIMS = Passages.DIMS, unit = values => { const length = Math.hypot(...values); return Array.from(values, value => value / length); };
const pairsOf = set => { if (set.mixed) return []; const by = new Map(); for (const one of set.queries) if (one.group === 'answerable') by.set(one.relevant[0], { ...by.get(one.relevant[0]), [languageOf(one.text)]: one.text }); return [...by.values()].filter(pair => pair.zh && pair.en); };
function stepOf(pairs, of) { const sum = Array(DIMS).fill(0); for (const pair of pairs) { const [zh, en] = [pair.zh, pair.en].map(text => unit(of('query', text).slice(0, DIMS))); for (let n = 0; n < DIMS; n++) sum[n] += (zh[n] - en[n]) / pairs.length; } return sum; }

// ── one set in a library of its own ──
function piecesOf(talk) {
  const at = (ranges, place) => { const run = ranges.find(one => place >= one[0] && place < one[0] + one[1]); return run.length === 3 ? [run[2] + place - run[0], run[2] + place - run[0] + 1] : [run[2], run[3]]; };
  const cut = text => { const out = []; for (const window of Windows.canonicalSlices(text)) for (let from = 0; ;) { const to = Math.min(window.text.length, from + 96); out.push({ text: text.slice(at(window.ranges, from)[0], at(window.ranges, to - 1)[1]), mark: Passages.markOf(window.text.slice(from, to)) }); if (to === window.text.length) break; from = to - 16; } return out; };
  return [{ text: talk.title, mark: Passages.markOf(talk.title, true), place: Passages.NO_PLACE }, ...talk.texts.flatMap((text, place) => cut(text).map(piece => ({ ...piece, place })))];
}
function count(set, of, step) {
  const talks = library(set.documents, 'between'), entries = talks.map(talk => { const rows = piecesOf(talk).map(piece => ({ key: '0'.repeat(64), sha: '0'.repeat(64), mark: piece.mark, place: piece.place, codes: Passages.compress(of('document', piece.text)) }));
    return Passages.unpack(Passages.pack(rows, { sessionId: talk.id, space: 'x', basis: '0'.repeat(64), complete: true }), talk.id, 'x', step); });
  const folded = talks.map(talk => talk.texts.map(Words.fold)), out = { passages: entries.reduce((sum, entry) => sum + entry.count, 0), sum: 0, answers: 0, empty: 0, absent: 0 };
  for (const one of set.queries) {
    if (one.group === 'near') continue;
    const mark = Passages.markOf(one.text), question = Passages.question(of('query', one.text), mark, step), asked = Words.plan(one.text, codesOf), whole = !asked.codes.length && Words.wholeQuestion(one.text), rows = { words: [], hints: [], near: [] };
    talks.forEach((talk, n) => {
      const tiers = folded[n].map((text, place) => ({ place, tier: Words.tier(asked, text), words: Words.foundIn(asked, text).size })).filter(hit => hit.tier >= 0).sort((a, b) => a.tier - b.tier || b.words - a.words || b.place - a.place), hit = tiers[0] && { talk, n, ...tiers[0] };
      if (hit?.tier < 2) { rows.words.push(hit); return; } const near = asked.codes.length ? null : Passages.nearest(entries[n], question, mark);
      if (hit && !(whole && near.value < Passages.HINT)) rows.hints.push({ ...hit, named: false, bare: hit.words <= asked.codes.length }); if (near && near.value >= Passages.FLOOR) rows.near.push({ talk, n, value: near.value, place: near.best[0]?.value >= Passages.FLOOR ? entries[n].places[near.best[0].n] : null });
    });
    rows.words.sort((a, b) => a.tier - b.tier || b.n - a.n); rows.hints.sort((a, b) => b.words - a.words || b.n - a.n); if (asked.codes.length) rows.hints = Passages.withCode(rows.hints); rows.near.sort((a, b) => b.value - a.value);
    const below = Passages.mix(rows.near.slice(0, 10), rows.words.length < 10 ? rows.hints.slice(0, 10) : [], 5, row => row.n), shown = [...rows.words, ...below].slice(0, 5);
    if (one.group === 'offtopic') { out.absent++; if (!below.length && !asked.codes.length) out.empty++; continue; }
    const rank = shown.findIndex(row => one.relevant.includes(row.talk.holds.get('m' + row.place))) + 1, cell = out[one.dir] ||= { n: 0, hits: 0 }; cell.n++; out.answers++; if (rank) { cell.hits++; out.sum += 1 / rank; }
  }
  return out;
}

async function main() {
  const [mode, root, folder, old] = process.argv.slice(2); if (!['step', 'table'].includes(mode) || !old) throw Error('see the head of this file');
  const all = sets(old), texts = all.flatMap(set => [...set.queries.map(one => ['query', one.text]), ...mode === 'table' ? library(set.documents, 'between').flatMap(talk => piecesOf(talk).map(piece => ['document', piece.text])) : []]), of = await numbers(path.resolve(root), path.resolve(folder), texts);
  if (mode === 'step') {
    const pairs = all.flatMap(pairsOf), step = stepOf(pairs, of), scale = Number((Math.max(...step.map(Math.abs)) / 127).toPrecision(4)), codes = Int8Array.from(step, value => Math.max(-127, Math.min(127, Math.round(value / scale)))), text = Buffer.from(codes.buffer).toString('base64');
    console.log(pairs.length + ' pairs, length ' + Math.hypot(...step).toFixed(3) + '\nSTEP ' + scale + '\nTO_CHINESE ' + text);
    // Another processor rounds a number here and there the other way.
    const kept = /STEP = ([\d.]+), TO_CHINESE = Int8Array\.from\(Buffer\.from\('([^']+)'/.exec(source('13ao-session-related.js').replace(/'\s*\+\s*'/g, '')), before = kept && Int8Array.from(Buffer.from(kept[2], 'base64'));
    const same = kept && before.length === DIMS && Number(kept[1]) === scale && codes.every((code, n) => Math.abs(code - before[n]) <= 1); console.log(same ? 'the same as in 13ao' : '13ao holds another one'); if (!same) process.exitCode = 1; return;
  }
  const names = ['zh-zh', 'zh-en', 'en-zh', 'en-en'], nothing = () => ({ sum: 0, answers: 0, empty: 0, absent: 0 }), one = nothing(), both = nothing(), percent = (a, b) => b ? (100 * a / b).toFixed(1) + ' (' + a + '/' + b + ')' : '-';
  const line = (name, part) => console.log('| ' + [name, part.passages || '', ...names.map(dir => percent(part[dir]?.hits || 0, part[dir]?.n)), (part.sum / part.answers).toFixed(3), percent(part.empty, part.absent)].join(' | ') + ' |');
  console.log('| Set | Passages | ' + names.map(dir => dir.replace('-', '→')).join(' | ') + ' | Mean reciprocal rank | Topic absent, stays empty |\n|---|---|---|---|---|---|---|---|');
  for (const set of all) {
    const part = count(set, of, stepOf(all.filter(one => one !== set).flatMap(pairsOf), of)), total = set.mixed ? both : one; line(set.name, part);
    for (const key of ['sum', 'answers', 'empty', 'absent']) total[key] += part[key]; for (const dir of names) { const cell = total[dir] ||= { n: 0, hits: 0 }; cell.n += part[dir]?.n || 0; cell.hits += part[dir]?.hits || 0; }
  }
  line('all in one language', one); line('all mixed', both);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { sets, pairsOf, numbers, piecesOf, stepOf, library };
