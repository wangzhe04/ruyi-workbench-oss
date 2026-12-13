'use strict';
// node bilingual-summary.cjs <session.json> <memory.json> [<session.json> <memory.json> ...]
// Product runs only. Reject partial coverage, mismatched sources and mixed builds.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const args = process.argv.slice(2);
assert.ok(args.length && !(args.length % 2), 'supply paired session and memory reports');
const reports = args.map(file => JSON.parse(fs.readFileSync(file,'utf8')));
const file = reports[0].split === 'unseen' ? './preview2-unseen.cjs'
  : ['calibration','evaluation'].includes(reports[0].split) ? './preview2-pairs.cjs' : './bilingual-check.cjs';
const fixture = crypto.createHash('sha256').update(fs.readFileSync(require.resolve(file))).digest('hex');
const {serverSha256, model} = reports[0];
const splits = {};
for (let i=0; i<reports.length; i+=2) {
  const [s,m] = reports.slice(i,i+2);
  assert.equal(s.mode, 'bilingual');
  assert.equal(m.armSet, 'product');
  assert.ok(s.completed && s.split && s.split === m.split && !splits[s.split]);
  assert.equal(s.fixtureSha256, fixture);
  assert.equal(m.corpusSha256, fixture);
  for (const r of [s,m]) {
    assert.equal(r.serverSha256, serverSha256);
    assert.equal(r.model, model);
  }
  const rows = new Map(m.rows.map(row => [row.id,row]));
  const metrics = splits[s.split] = {};
  assert.equal(rows.size, 72);
  for (const sample of s.samples) {
    const row = rows.get(sample.id);
    assert.ok(row && rows.delete(sample.id));
    assert.equal(sample.group,row.group);
    assert.equal(sample.dir,row.dir);
    assert.equal(sample.coverage,'complete');
    const product = row.arms['P-product'];
    assert.equal(product.status,'reranked');
    const group = metrics[row.group] ||= {n:0,sessionTop1:0,sessionHit:0,sessionNoise:0,memoryHit:0,memoryNoise:0,wrongAdditions:0};
    group.n++;
    const relevant = id => row.relevant.includes(id);
    if (relevant(sample.top[0])) group.sessionTop1++;
    if (sample.top.some(relevant)) group.sessionHit++;
    if (sample.top.some(id=>!relevant(id))) group.sessionNoise++;
    if (product.shown.some(relevant)) group.memoryHit++;
    if (product.shown.some(id=>!relevant(id))) group.memoryNoise++;
    if (product.shown.some(id=>!row.arms['A-baseline'].shown.includes(id) && !relevant(id))) group.wrongAdditions++;
  }
  assert.equal(rows.size, 0);
}
console.log(JSON.stringify({serverSha256, model, fixture, splits}, null, 2));
