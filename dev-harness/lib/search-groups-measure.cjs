'use strict';
// The measure of the conversation search in two groups (document 153): what is counted, how, and which limits hold. The runner
// (search-groups/search-groups.cjs) and the release gate (semantic-release-gates.cjs) both count with this file, so that the gate never
// has to believe a total. The limits were written down on 25 December 2026, before anything had been measured.
const crypto = require('node:crypto');
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), HEX = /^[a-f0-9]{64}$/;
const DIRECTIONS = Object.freeze({ 'zh-zh': 0.90, 'en-en': 0.90, 'zh-en': 0.85, 'en-zh': 0.85 });
const LIMITS = Object.freeze({ questionsPerDirection: 128, topicAbsent: 48, meanReciprocalRank: 0.75, staysEmpty: 0.5, literalSearches: 200, pairs: 100, pairCharacters: 2000000, slower: 1.05,
  smallPassages: 1000, smallMs: 1100, largePassages: 300000, largeMs: 2500, coldMs: 6000, warmQuestions: 20, coldQuestions: 5, processors: 2, memoryCases: 3000 });

// What is measured: the program without its version number, so that a candidate and the final version may share one run, and the
// rules by which the page puts the two groups together (public/js/session-search-state.js). Any other change needs a new run.
const PAGE_RULES = 'public/js/session-search-state.js';
function productDigest(serverText, pageText) {
  if (typeof pageText !== 'string' || !pageText.includes('export function searchSections')) throw Error('the rules of the page are missing');
  const line = /^const VERSION = '[^'\n]{1,40}';$/m, found = serverText.match(new RegExp(line.source, 'gm'));
  if (!found || found.length !== 1) throw Error('the version line of server.js is not where it was');
  return sha([serverText.replace(line, "const VERSION = '';"), pageText].map(text => sha(text.replace(/\r\n/g, '\n'))).join('\n'));
}
// The same question with another space, width or capital letter is the same question.
const questionDigest = text => sha(String(text).normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, ''));
const kindOf = one => one.relevant?.length ? 'answer' : one.group === 'offtopic' ? 'topic absent' : 'no answer';
const frozenQuestion = one => ({ id: one.id, text: questionDigest(one.text), kind: kindOf(one), ...(kindOf(one) === 'answer' ? { direction: one.dir } : {}) });
function checkQuestions(frozen, documents, used) {
  const ids = new Set(documents.map(doc => doc.id)); if (ids.size !== documents.length) throw Error('two documents have the same id');
  const problem = questionProblem(frozen, used); if (problem) throw Error(problem);
}
function questionProblem(frozen, used) {
  if (!Array.isArray(frozen) || !frozen.every(one => typeof one?.id === 'string' && HEX.test(one.text || '') && ['answer', 'no answer', 'topic absent'].includes(one.kind) && (one.kind !== 'answer' || Object.hasOwn(DIRECTIONS, one.direction)))) return 'the frozen questions are not complete';
  if (new Set(frozen.map(one => one.id)).size !== frozen.length || new Set(frozen.map(one => one.text)).size !== frozen.length) return 'a question stands twice';
  const old = frozen.filter(one => used.has(one.text)).length; if (old) return old + ' questions have been used before';
  for (const direction of Object.keys(DIRECTIONS)) if (frozen.filter(one => one.direction === direction).length < LIMITS.questionsPerDirection) return 'fewer than ' + LIMITS.questionsPerDirection + ' questions ' + direction;
  return frozen.filter(one => one.kind === 'topic absent').length < LIMITS.topicAbsent ? 'fewer than ' + LIMITS.topicAbsent + ' questions whose topic is absent' : '';
}

// The limits and the counting here, the runner with its checker of the literal hits, and the comparison of the memory. Whoever
// changes one of them after the freeze needs new questions.
const measureDigest = () => sha([__filename, require.resolve('../search-groups/search-groups.cjs'), require.resolve('../search-groups/search-groups-memory.cjs')].map(file => sha(require('node:fs').readFileSync(file, 'utf8').replace(/\r\n/g, '\n'))).join('\n'));
const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const sorted = values => values.slice().sort((a, b) => a - b), p95 = values => sorted(values)[Math.ceil(values.length * 0.95) - 1], median = values => sorted(values)[Math.ceil(values.length / 2) - 1];
// Every frozen question exactly once. A missing one and one with an error count as not found.
function countAnswers(frozen, run) {
  const rows = new Map(), directions = {}, empty = { n: 0, hits: 0 }, near = { n: 0, shown: 0 }; let sum = 0, answers = 0, errors = 0;
  for (const row of run.rows) { if (rows.has(row.id) || !frozen.some(one => one.id === row.id)) throw Error('a result without its question, or twice: ' + row.id); rows.set(row.id, row); }
  for (const one of frozen) {
    const row = rows.get(one.id), fine = !!row && !row.error && Number.isSafeInteger(row.rank) && row.rank >= 0 && Number.isSafeInteger(row.related); if (!fine) errors++;
    if (one.kind === 'answer') { const cell = directions[one.direction] ||= { n: 0, hits: 0 }; cell.n++; answers++; if (fine && row.rank >= 1 && row.rank <= 5) { cell.hits++; sum += 1 / row.rank; } }
    // Empty counts only if everything worked: the search by meaning ran, over a library that was prepared to the end.
    else if (one.kind === 'topic absent') { empty.n++; if (fine && row.related === 0 && row.state === 'ready' && row.sessions > 0 && row.prepared === row.sessions && row.unsearched === 0) empty.hits++; }
    else { near.n++; if (!fine || row.related > 0) near.shown++; }
  }
  return { directions, meanReciprocalRank: answers ? sum / answers : 0, staysEmpty: empty, topicWithoutAnswer: near, errors };
}
const answersHold = value => Object.entries(DIRECTIONS).every(([name, limit]) => value.directions[name]?.n > 0 && value.directions[name].hits / value.directions[name].n >= limit)
  && value.meanReciprocalRank >= LIMITS.meanReciprocalRank && value.staysEmpty.n > 0 && value.staysEmpty.hits / value.staysEmpty.n >= LIMITS.staysEmpty;
function countWords(words) {
  const quiet = words.runs.find(run => run.writing === false), busy = words.runs.find(run => run.writing === true), of = run => ({ searches: run?.rows.length || 0, errors: run ? run.rows.filter(row => row.error).length : 0, wrong: run ? run.rows.reduce((sum, row) => sum + (row.wrong || 0), 0) : 0, missing: run ? run.rows.reduce((sum, row) => sum + (row.missing || 0), 0) : 0, expected: run ? run.rows.reduce((sum, row) => sum + (row.expected || 0), 0) : 0 });
  const { on = [], off = [], disabled = [] } = words.states || {}, same = on.length > 0 && [off, disabled].every(list => list.length === on.length && list.every((digest, n) => HEX.test(digest) && digest === on[n]));
  return { quiet: of(quiet), busy: of(busy), same, states: on.length };
}
const wordsHold = value => [value.quiet, value.busy].every(run => run.searches >= LIMITS.literalSearches && run.expected > 0 && run.errors === 0 && run.wrong === 0 && run.missing === 0) && value.same && value.states === value.quiet.searches;
function countTimes(time) {
  const of = (part, least) => ({ passages: part?.passages || 0, warm: part?.warm?.length >= LIMITS.warmQuestions && part.warm.every(finite) ? p95(part.warm) : null, cold: part?.cold?.length >= LIMITS.coldQuestions && part.cold.every(finite) ? Math.max(...part.cold) : null, enough: (part?.passages || 0) >= least });
  return { small: of(time.small, LIMITS.smallPassages), large: of(time.large, LIMITS.largePassages * 0.95), processors: time.machine?.processors, computer: time.machine?.computer || '' };
}
const timesHold = value => value.small.enough && value.large.enough && value.processors === LIMITS.processors && value.computer.length > 0
  && value.small.warm !== null && value.small.warm <= LIMITS.smallMs && value.large.warm !== null && value.large.warm <= LIMITS.largeMs && value.large.cold !== null && value.large.cold <= LIMITS.coldMs;
function countPairs(pairs) {
  const of = list => Array.isArray(list) && list.length >= LIMITS.pairs && list.every(pair => finite(pair.now) && finite(pair.before) && pair.before > 0) ? median(list.map(pair => pair.now / pair.before)) : null;
  return { first: of(pairs.first), complete: of(pairs.complete) };
}
// Against 3.2.1 as it was published, on a library of at least two million characters.
const BEFORE = '40f0063f07cd4a2e98e7f5ff3182def84421be7c896f6a685fbbd37d6b357b93';
const pairsHold = (value, pairs) => pairs.before === BEFORE && pairs.characters >= LIMITS.pairCharacters && [value.first, value.complete].every(ratio => ratio !== null && ratio <= LIMITS.slower);
const memoryHolds = value => value?.kind === 'search-groups-memory' && value.memoryModuleUnchanged === true && value.cases >= LIMITS.memoryCases && value.different === 0 && value.decisions >= value.cases / 2;

// The files of a finished run. repeat: the same questions on a later program. It counts only if every single result is the same.
function problems(files, { productSha256, used }) {
  const { freeze, run, packed, words, time, pairs, memory, repeat } = files, out = [], bad = text => { out.push(text); };
  if (freeze?.value?.kind !== 'search-groups-freeze' || run?.value?.kind !== 'search-groups-run' || packed?.value?.kind !== 'search-groups-packed' || words?.value?.kind !== 'search-groups-words') return ['the run is not complete'];
  const problem = questionProblem(freeze.value.questions, used); if (problem) bad(problem);
  for (const one of [run, packed, words]) if (one.value.freezeSha256 !== freeze.sha256 || one.value.program?.productSha256 !== freeze.value.program?.productSha256) bad(one.value.kind + ' does not belong to the freeze');
  const measured = freeze.value.program?.productSha256;
  if (measured !== productSha256) {
    if (repeat?.value?.kind !== 'search-groups-repeat' || repeat.value.freezeSha256 !== freeze.sha256 || repeat.value.program?.productSha256 !== productSha256) bad('the measured program is another one');
    else {
      // Every question once, each with the same result, and the first group measured anew: its limits hold for what is shipped.
      const before = new Map(run.value.rows.map(row => [row.id, row])), ids = new Set(repeat.value.rows.map(row => row.id));
      if (ids.size !== repeat.value.rows.length || ids.size !== before.size || repeat.value.rows.some(row => row.error || !before.has(row.id) || row.rank !== before.get(row.id).rank || row.related !== before.get(row.id).related || row.digest !== before.get(row.id).digest)) bad('the later program gives other results for the same questions');
      // The same rows are not enough: an empty answer has to be empty for the same reason.
      else if (JSON.stringify(countAnswers(freeze.value.questions, repeat.value)) !== JSON.stringify(countAnswers(freeze.value.questions, run.value))) bad('the later program gives other results for the same questions');
      if (!repeat.value.words || !wordsHold(countWords(repeat.value.words))) bad('the first group of the later program was not measured, or is not right, complete and independent');
    }
  }
  // The limits and the model of the freeze: neither may change afterwards.
  const own = measureDigest(); if ([freeze, run, packed, words, time, pairs, memory, repeat].some(one => one && one.value.measureSha256 !== own)) bad('the measure has been changed since the freeze, or a file was made by another one');
  const model = freeze.value.program?.modelLockSha256; if (!HEX.test(model || '') || [run, packed, words, time, pairs, memory, repeat].some(one => one && one.value.program?.modelLockSha256 !== model)) bad('not measured with the frozen model');
  for (const [name, one] of [['time', time], ['pairs', pairs], ['memory', memory]]) if (one?.value?.program?.productSha256 !== productSha256) bad(name + ' was not measured on this program');
  if (out.length) return out;
  try {
    if (!answersHold(countAnswers(freeze.value.questions, run.value))) bad('the second group misses a limit');
    if (!wordsHold(countWords(words.value))) bad('the first group is not right, complete and independent');
    if (!timesHold(countTimes(time.value))) bad('the second group is too slow, or was not timed as agreed');
    if (!pairsHold(countPairs(pairs.value), pairs.value)) bad('the first group is slower than in 3.2.1');
    if (!memoryHolds(memory.value)) bad('automatic memory was not compared, or decides differently');
    countAnswers(freeze.value.questions, packed.value);
  } catch (error) { bad(error.message); }
  return out;
}
// Measured again on a later program, a file has the first letters of its digest in the name and stands beside the old one.
const laterName = (name, productSha256) => name + '-' + productSha256.slice(0, 12) + '.json';
// load(name) gives { path, sha256, value } or null. program: the one that is to be shipped. A second measurement of the same
// program is refused: it could only be there to replace the first.
function receipt(load, { productSha256, modelLockSha256 }) {
  const files = {}; for (const name of ['freeze', 'run', 'packed', 'words']) files[name] = load(name + '.json');
  for (const name of ['time', 'pairs', 'memory']) { const own = [load(laterName(name, productSha256)), load(name + '.json')].filter(file => file?.value.program?.productSha256 === productSha256); if (own.length > 1) throw Error(name + ' was measured twice on this program'); files[name] = own[0] || null; }
  if (files.freeze && files.freeze.value.program?.productSha256 !== productSha256) files.repeat = load(laterName('repeat', productSha256));
  const missing = Object.keys(files).filter(name => !files[name]); if (missing.length) throw Error('still missing for this program: ' + missing.join(', '));
  const used = new Set(require('../search-groups/used-questions.json').questions), found = problems(files, { productSha256, used }); if (files.freeze.value.program.modelLockSha256 !== modelLockSha256) found.push('the package to be shipped has another model');
  const own = Object.values(files).map(({ path, sha256 }) => ({ path, sha256 }));
  return { schema: 1, kind: 'semantic-sr2-groups-acceptance', passed: found.length === 0, problems: found, productSha256, modelLockSha256,
    counted: { answers: countAnswers(files.freeze.value.questions, files.run.value), oldLayout: countAnswers(files.freeze.value.questions, files.packed.value), words: countWords(files.repeat ? files.repeat.value.words : files.words.value), times: countTimes(files.time.value), pairs: countPairs(files.pairs.value) }, rawEvidence: own };
}
// For the gate. read(item) gives { path, sha256, value } of a raw file whose checksum fits, or null.
function accepted(value, { read, productSha256, used }) {
  if (value?.schema !== 1 || value.kind !== 'semantic-sr2-groups-acceptance' || value.passed !== true || !Array.isArray(value.rawEvidence)) return ['the receipt of the new measure is missing or not passed'];
  const files = {};
  for (const item of value.rawEvidence) { const file = read(item), name = String(item?.path).split('/').pop().replace(/\.json$/, ''); if (!file) return ['raw evidence is missing or changed: ' + item?.path]; files[/^(?:repeat|time|pairs|memory)-/.test(name) ? name.split('-')[0] : name] = file; }
  const found = problems(files, { productSha256, used }); if (found.length) return found;
  return JSON.stringify(value.counted.answers) === JSON.stringify(countAnswers(files.freeze.value.questions, files.run.value)) ? [] : ['the totals in the receipt do not fit the single results'];
}

const percent = cell => cell && cell.n ? (100 * cell.hits / cell.n).toFixed(1) + ' % (' + cell.hits + '/' + cell.n + ')' : '-';
function table(files) {
  const lines = [], frozen = files.frozen || files.freeze.questions, answers = countAnswers(frozen, files.run), old = files.packed && countAnswers(frozen, files.packed), add = (name, value, limit) => lines.push('| ' + [name, value, limit].join(' | ') + ' |');
  lines.push('| What | Result | Limit |', '|---|---|---|');
  for (const [name, limit] of Object.entries(DIRECTIONS)) add('R1 ' + name.replace('-', '→') + ', first five', percent(answers.directions[name]), limit * 100 + ' %');
  add('R2 mean reciprocal rank', answers.meanReciprocalRank.toFixed(3), LIMITS.meanReciprocalRank); add('R3 topic absent: stays empty', percent(answers.staysEmpty), LIMITS.staysEmpty * 100 + ' %'); add('errors', answers.errors, '-');
  add('reported: topic there, no answer: shows something', answers.topicWithoutAnswer.shown + '/' + answers.topicWithoutAnswer.n, 'none');
  if (old) { for (const name of Object.keys(DIRECTIONS)) add('old layout ' + name.replace('-', '→'), percent(old.directions[name]), 'none'); add('old layout: questions without an answer that show something', (old.topicWithoutAnswer.shown + old.staysEmpty.n - old.staysEmpty.hits) + '/' + (old.topicWithoutAnswer.n + old.staysEmpty.n), 'old limit 10 %'); }
  if (files.words) { const words = countWords(files.words); for (const [name, run] of [['quiet', words.quiet], ['while one is written', words.busy]]) add('W1/W2 ' + name + ', ' + run.searches + ' searches', run.wrong + ' wrong, ' + run.missing + ' missing of ' + run.expected + ', ' + run.errors + ' errors', '0'); add('W3 same with the model on, off, not available', words.same ? 'identical' : 'different', 'identical'); }
  if (files.time) { const time = countTimes(files.time); add('T ' + time.small.passages + ' passages, p95', time.small.warm === null ? '-' : Math.round(time.small.warm) + ' ms', LIMITS.smallMs + ' ms'); add('T ' + time.large.passages + ' passages, p95', time.large.warm === null ? '-' : Math.round(time.large.warm) + ' ms', LIMITS.largeMs + ' ms'); add('T first search after a pause', time.large.cold === null ? '-' : Math.round(time.large.cold) + ' ms', LIMITS.coldMs + ' ms'); }
  if (files.pairs) { const pairs = countPairs(files.pairs); add('W4 first rows against 3.2.1', pairs.first === null ? '-' : pairs.first.toFixed(3), LIMITS.slower); add('W4 complete answer against 3.2.1', pairs.complete === null ? '-' : pairs.complete.toFixed(3), LIMITS.slower); const rows = name => files.pairs.complete.reduce((sum, pair) => sum + (pair[name] || 0), 0); add('reported: rows now / in 3.2.1 / in both', [rows('rowsNow'), rows('rowsBefore'), rows('inBoth')].join(' / '), 'none'); }
  add('passages in the library', files.run.passages, '-'); return lines.join('\n');
}
module.exports = { DIRECTIONS, LIMITS, PAGE_RULES, productDigest, measureDigest, questionDigest, frozenQuestion, checkQuestions, questionProblem, countAnswers, answersHold, countWords, wordsHold, countTimes, timesHold, countPairs, pairsHold, problems, laterName, receipt, accepted, table };
