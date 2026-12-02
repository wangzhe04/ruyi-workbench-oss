'use strict';
// A single predeclared document-evidence contrast on consumed pairs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {withRuntime, chunks, encode, dot, summarize} = require('./paired-reference-replay.cjs');
const {fieldIndex, candidates, rank, policies} = require('./hybrid-field-replay.cjs');
const root = path.join(__dirname, '../../docs/optimization-plan/evidence/semantic-retrieval-20261116');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');

async function pool(runtime, texts, questionTexts, queries, confirmed, unconfirmed) {
  const documents = texts.map((text,i) => ({id:'field-'+i, text}));
  const index = fieldIndex(documents);
  const vectors = await encode(runtime, 'document', chunks(documents));
  const mean = (vector, anchors) => anchors.reduce((sum, a) => sum + dot(a, vector), 0) / anchors.length;
  const margins = vectors.map(v => mean(v, confirmed) - mean(v, unconfirmed));
  const base = policies.find(p => p.name === 'semantic-local');
  return queries.map((q, i) => {
    const scores = vectors.map(v => dot(q, v));
    const rows = candidates(index, questionTexts[i], scores);
    let start = 0;
    const annotated = rows.map((row, j) => {
      const end = start + index.fields[j].windows.length;
      let best = start;
      for (let k = start+1; k < end; k++) if (scores[k] > scores[best]) best = k;
      start = end;
      assert.equal(row.cosine, scores[best]);
      return {...row, margin: margins[best], adjusted: row.adjusted + margins[best]};
    });
    return {base:rank(rows,0,base), soft:rank(annotated,0,base),
      hard:rank(annotated.filter(row => row.margin > 0),0,base),
      targetMargin:annotated[i].margin};
  });
}
async function main(pkg, output) {
  assert.ok(pkg && output, 'Usage: confirmation-anchor-replay.cjs <extracted-package> <new-report.json>');
  const fixtureBytes = fs.readFileSync(path.join(root, '152-admission-dev/relation-development-pairs.json'));
  const protocolBytes = fs.readFileSync(path.join(root, 'sr2-hybrid-fields-dev-20261202/confirmation-protocol.json'));
  assert.equal(sha(fixtureBytes), '22c72de33d79c26d8121df5ed64288ae48e7b12e37db4f4a99ed60a092e7d1a2');
  assert.equal(sha(protocolBytes), 'ad50d4adeff95c1fb77612ff211c9c72b9f47d2561244036760b48224b81e028');
  const pairs = JSON.parse(fixtureBytes.toString().replace(/^\uFEFF/, '')), protocol = JSON.parse(protocolBytes);
  await withRuntime(pkg, async (runtime, ready, serverSha256) => {
    const questions = pairs.map(p => p.query);
    const queries = await encode(runtime, 'query', questions);
    const confirmed = await encode(runtime, 'query', protocol.confirmed);
    const unconfirmed = await encode(runtime, 'query', protocol.unconfirmed);
    const positive = await pool(runtime, pairs.map(p=>p.positive), questions, queries, confirmed, unconfirmed);
    const negative = await pool(runtime, pairs.map(p=>p.negative), questions, queries, confirmed, unconfirmed);
    const methods = {};
    for (const name of ['base','soft','hard']) {
      const rows = pairs.map((p,i) => ({index:i, direction:p.category.split('/')[0],
        positiveRank:positive[i][name].indexOf('field-'+i)+1, negativeHitCount:negative[i][name].length}));
      methods[name] = {all:summarize(rows), rows};
    }
    const report = {scope:'32 consumed, paired, separate positive and near-topic negative field pools',
      protocolSha256:sha(protocolBytes),fixtureSha256:sha(fixtureBytes),serverSha256,model:ready.modelFingerprint,
      targetWindowClassification:{positives:positive.length, positiveRejected:positive.filter(r=>r.targetMargin<=0).length,
        negatives:negative.length, negativeAccepted:negative.filter(r=>r.targetMargin>0).length},
      methods};
    fs.writeFileSync(output, JSON.stringify(report,null,2)+'\n', {flag:'wx'});
    for (const [name,result] of Object.entries(methods)) console.log(name, result.all);
  });
}
main(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1;});
