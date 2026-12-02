'use strict';
// Offline ablations. The selector sees only the query, field text, and archived Gemma scores.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { requirements, supported, windows } = require('./admission-source-evidence.cjs');

const fixtureHash = '63a03095d788dbf4cb0275037145cb6584cb971501f42ccd9999456d55e89dc3';
const matrixHash = '002b825765a69708234ec680d02d1c8619cfab386feb2c864de68843dbae740b';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const root = path.join(__dirname, '../../docs/optimization-plan/evidence/semantic-retrieval-20261116');
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });
function words(text) {
  return Array.from(segmenter.segment(text.normalize('NFKC').toLowerCase()))
    .filter(item => item.isWordLike).map(item => item.segment);
}
function fieldIndex(documents) {
  const df = new Map();
  const fields = documents.map(doc => {
    const tokens = words(doc.text), tf = new Map();
    for (const term of tokens) tf.set(term, (tf.get(term) || 0) + 1);
    for (const term of tf.keys()) df.set(term, (df.get(term) || 0) + 1);
    return { id: doc.id, length: tokens.length, tf, windows: windows(doc) };
  });
  const avg = fields.reduce((sum, f) => sum + f.length, 0) / fields.length;
  return { fields, df, avg };
}
function bm25(field, terms, index) {
  let score = 0;
  for (const term of terms) {
    const tf = field.tf.get(term);
    if (!tf) continue;
    const df = index.df.get(term);
    const idf = Math.log1p((index.fields.length - df + 0.5) / (df + 0.5));
    score += idf * tf * 2.2 / (tf + 1.2 * (0.25 + 0.75 * field.length / index.avg));
  }
  return score;
}
const policies = [
  {name: 'semantic-local'},
  {name: 'semantic-local-reference', reference: true},
  {name: 'fusion-local', fusion: true},
  {name: 'fusion-cross-typed', fusion: true, cross: true},
  {name: 'fusion-cross-reference', fusion: true, cross: true, reference: true},
  {name: 'semantic-cross-reference', cross: true, reference: true},
  {name: 'bounded-lexical-reference', bounded: true, reference: true},
  {name: 'bounded-lexical-margin', bounded: true, reference: true, margin: true},
];
function candidates(index, question, scores) {
  const terms = new Set(words(question)), need = requirements(question);
  let start = 0;
  const rare = [...terms].filter(term => index.df.has(term) && index.df.get(term) / index.fields.length <= .10);
  const rows = index.fields.map(field => {
    let best = 0;
    for (let i = 1; i < field.windows.length; i++) {
      if (scores[start + i] > scores[start + best]) best = i;
    }
    const cosine = scores[start + best];
    start += field.windows.length;
    const window = field.windows[best];
    const strict = window.clauses.some(clause => supported(need, clause, 4));
    const crossTyped = !need.relation.negative && !need.relation.names.length
      && window.clauses.some(clause => need.relation.han !== /\p{Script=Han}/u.test(clause)
        && supported(need, clause, 3));
    return { id: field.id, cosine, adjusted: cosine - .02 * Math.log(field.windows.length),
      lexical: bm25(field, terms, index), anchored: rare.filter(t => field.tf.has(t)).length >= 2, strict, crossTyped };
  });
  assert.equal(start, scores.length);
  const semantic = rows.filter(row => row.cosine >= .70).sort((a,b) => b.adjusted - a.adjusted);
  const lexical = rows.filter(row => row.lexical > 0).sort((a,b) => b.lexical - a.lexical);
  semantic.forEach((row, i) => { row.semanticRank = i + 1; });
  lexical.forEach((row, i) => { row.lexicalRank = i + 1; });
  return rows;
}
function rank(rows, neutral, rule) {
  const kept = [];
  for (const row of rows) {
    if (row.cosine < .70 || (row.semanticRank > 10 && !(rule.fusion && row.lexicalRank <= 10))) continue;
    if (!(row.strict || (rule.cross && row.crossTyped))) continue;
    if (rule.reference && row.cosine - neutral < .07) continue;
    // With two uncommon matching tokens, permit at most 0.02 additional ranking score.
    const lexicalBonus = rule.bounded && row.anchored ? .02 * row.lexical / (row.lexical + 5) : 0;
    const score = rule.fusion ? 1 / (60 + row.semanticRank) + (row.lexicalRank ? 1 / (60 + row.lexicalRank) : 0) : row.adjusted + lexicalBonus;
    kept.push({id: row.id, score, adjusted: row.adjusted});
  }
  kept.sort((a,b) => b.score - a.score || b.adjusted - a.adjusted);
  if (rule.margin && kept.length >= 2 && kept[0].score - kept[1].score < .01) return [];
  return kept.slice(0, 5).map(row => row.id);
}
function tally() { return { positives: 0, hits1: 0, hits5: 0, reciprocalSum: 0, negatives: 0, falsePositives: 0 }; }
function record(counts, q, result) {
  if (q.kind !== 'positive') {
    counts.negatives++;
    counts.falsePositives += Number(result.length > 0);
  } else {
    counts.positives++;
    const rank = result.findIndex(id => q.relevant.includes(id)) + 1;
    counts.hits1 += Number(rank === 1);
    counts.hits5 += Number(rank > 0);
    if (rank) counts.reciprocalSum += 1 / rank;
  }
}
function totals(counts) {
  const { reciprocalSum, ...others } = counts;
  return {...others, mrr5: counts.positives ? Number((reciprocalSum / counts.positives).toFixed(5)) : null};
}
function main(fixture, out) {
  assert.ok(fixture && out, 'Usage: hybrid-field-replay.cjs <consumed-v7-r3-fixture.cjs> <new-report.json>');
  assert.equal(sha(fs.readFileSync(fixture)), fixtureHash);
  const corpus = require(path.resolve(fixture));
  const bytes = fs.readFileSync(path.join(root, '152-admission-dev/scores.json.gz'));
  assert.equal(sha(bytes), matrixHash);
  const matrix = JSON.parse(zlib.gunzipSync(bytes));
  const pool = matrix.pools.find(p => p.name === 'v7-r3'), index = fieldIndex(corpus.documents);
  assert.deepEqual(index.fields.flatMap(f => f.windows.map(w => w.id)), pool.windows);
  assert.equal(corpus.queries.length, pool.queries.length);
  const results = policies.map(() => ({all:tally(), groups:{}, change:{positiveGained:0, positiveLost:0, falsePositiveAdded:0, falsePositiveRemoved:0}}));
  const baselineProduct = JSON.parse(fs.readFileSync(path.join(root, 'sr2-ten-field-20261202/development-check.json'), 'utf8'));
  assert.equal(baselineProduct.fixtureSha256, fixtureHash);
  assert.equal(baselineProduct.samples.length, pool.queries.length);
  let sameRankOrEmpty = 0;
  for (let i = 0; i < pool.queries.length; i++) {
    const q = corpus.queries[i], saved = pool.queries[i];
    assert.deepEqual([q.group, q.kind, q.relevant], [saved.group, saved.kind, saved.relevant]);
    const rows = candidates(index, q.text, saved.scores);
    const neutral = saved.referenceScores.reduce((a,b) => a+b, 0) / saved.referenceScores.length;
    const rankings = policies.map(policy => rank(rows, neutral, policy));
    const reference = rankings[0], isPositive = q.kind === 'positive';
    const answerRank = list => list.findIndex(id => q.relevant.includes(id)) + 1;
    const product = baselineProduct.samples[i];
    assert.equal(product.kind, q.kind);
    assert.equal(product.group, q.group);
    if (isPositive ? product.rank === answerRank(reference) : Boolean(product.hits) === Boolean(reference.length)) sameRankOrEmpty++;
    rankings.forEach((result, j) => {
      const s = results[j], before = isPositive ? answerRank(reference) > 0 : reference.length > 0;
      const after = isPositive ? answerRank(result) > 0 : result.length > 0;
      if (before !== after) {
        if (isPositive) s.change[after ? 'positiveGained' : 'positiveLost']++;
        else s.change[after ? 'falsePositiveAdded' : 'falsePositiveRemoved']++;
      }
      record(s.all, q, result);
      record(s.groups[q.group + '/' + q.kind] ||= tally(), q, result);
    });
  }
  const report = {kind: 'consumed-development-window-score-replay', model: matrix.fingerprint,
    fixtureHash, matrixHash, queries: pool.queries.length, sameRankOrEmptyAsProduct: sameRankOrEmpty, documents: index.fields.length, windows: pool.windows.length,
    policies: Object.fromEntries(policies.map((policy, i) => [policy.name, {all: totals(results[i].all), change: results[i].change,
      groups: Object.fromEntries(Object.entries(results[i].groups).map(([name, group]) => [name, totals(group)]))}]))};
  fs.writeFileSync(out, JSON.stringify(report, null, 2) + '\n', {flag:'wx'});
}
if (require.main === module) main(...process.argv.slice(2));
module.exports = {fieldIndex, candidates, rank, policies};
