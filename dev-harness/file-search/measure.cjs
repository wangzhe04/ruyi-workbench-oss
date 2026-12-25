#!/usr/bin/env node
'use strict';
// What does file_search give back for questions whose answer stands in one of 10,000 documents? No model, nothing is sent.
//   python make-corpus.py <corpus> ...            invented documents and questions (see there)
//   node measure.cjs <corpus> <texts.ndjson>      [--cold [--ahead 1000]] [--server <old server.js>] [--every 5] [--time]
// asked.json has, for each question with an answer, the searches that a model (deepseek-flash) really made with the tool of 3.2,
// and the words it used when it could ask for words. For every search: does the result hold the passage with the answer, does it
// name the file, how long is it. The numbers behind the plan of 3.4; not a test, it needs the big folder.
// texts.ndjson = one line { path, text, headings, why } per document, as `native-file-read.py --search` gives them (load.cjs).
// --every 5: every fifth question. --cold: only as many as fit in the time are read, 12 per second. --ahead 1000: that many were read in the background before the question (13bs), the small ones first.
const fs = require('node:fs'), path = require('node:path'), { load, holds, plainPattern } = require('./load.cjs');
const args = process.argv.slice(2), at = name => args.indexOf('--' + name), [corpus, textFile] = args, cold = at('cold') >= 0, every = at('every') >= 0 ? Number(args[at('every') + 1]) : 1;
if (at('server') >= 0) process.env.RUYI_TEST_SERVER_JS = path.resolve(args[at('server') + 1]);
const sizes = new Map(), size = file => { if (!sizes.has(file)) sizes.set(file, fs.statSync(file).size); return sizes.get(file); }; let kept = new Set();
const { app, folder, context, end } = load(corpus, textFile, { real: at('time') >= 0, choose: (files, seconds, wanted = () => 0) => {
  const known = files.filter(file => kept.has(file)), other = files.filter(file => !kept.has(file)).map(file => ({ file, wanted: wanted(file), size: size(file) })).sort((a, b) => b.wanted - a.wanted || a.size - b.size).map(row => row.file);
  const read = cold ? other.slice(0, 12 * (typeof seconds === 'function' ? seconds(known.length) : seconds)) : other;
  for (const file of read) kept.add(file);
  return [...known, ...read];
} });
const ahead = at('ahead') < 0 ? [] : [...fs.readdirSync(folder, { recursive: true })].map(name => path.join(folder, name)).filter(file => /\.(?:pdf|docx|pptx|xlsx)$/i.test(file)).sort((a, b) => size(a) - size(b)).slice(0, Number(args[at('ahead') + 1]));
(async () => {
  const ctx = await context(), questions = JSON.parse(fs.readFileSync(path.join(corpus, 'questions.json'), 'utf8')), asked = JSON.parse(fs.readFileSync(path.join(__dirname, 'asked.json'), 'utf8')), sum = {}, started = Date.now(), todo = questions.filter(q => asked[q.id]).filter((q, i) => i % every === 0);
  const one = async q => { for (const [set, searches] of [['as asked', asked[q.id].asked], ['with the words of the question', [{ pattern: plainPattern(asked[q.id].words) }]]]) {
    const all = sum[set] ||= { questions: 0, searches: 0, passage: 0, file: 0, characters: 0, slowest: 0, ms: 0 }; let passage = false, file = false; all.questions += 1; if (cold) kept = new Set(ahead);
    for (const { root: under = '', ...rest } of searches) {
      const from = Date.now(), got = await app.TOOL_HANDLERS.file_search.handler({ ...rest, root: path.join(folder, under) }, ctx), ms = Date.now() - from; all.ms += ms; all.slowest = Math.max(all.slowest, ms);
      if (!got.ok) { if (!['not_a_directory', 'not_found'].includes(got.code)) throw Error(JSON.stringify(got).slice(0, 300)); got.matches = []; }   // the model once gave a file as the folder; and a folder of another collection does not exist
      const found = holds(q, got, under); passage ||= found.passage; file ||= found.file;
      all.searches += 1; all.characters += String(await app.encodeModelToolResult('file_search', got)).length;
    }
    all.passage += passage; all.file += file;
  } };
  // Three questions at once; one at a time with --cold, because there the documents read so far belong to one question.
  await Promise.all(Array.from({ length: cold ? 1 : 3 }, async () => { while (todo.length) await one(todo.shift()); }));
  for (const set in sum) { const s = sum[set]; console.log(`${set}: ${s.searches} searches for ${s.questions} questions | passage with the answer ${s.passage} | file named ${s.file} | ${Math.round(s.characters / s.searches)} characters per search | ${Math.round(s.ms / s.searches)} ms, slowest ${s.slowest}`); }
  console.log(Math.round((Date.now() - started) / 1000) + ' s'); end(); process.exit(0);
})().catch(error => { console.error(error); process.exit(1); });
