'use strict';
// Development-only paired replay with one locked encoder and one set of scores for both selectors.
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const {anchors} = require('./admission-dev-corpus.cjs');
const {fieldIndex, candidates, rank, policies} = require('./hybrid-field-replay.cjs');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fingerprint = 'sha256:1e27f73137a2b2a0b92582d1755352952bcd296da4648d6c99017ca110d56e73';

async function encode(runtime, role, texts) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += 4) {
    const input = texts.slice(i, i + 4);
    const reply = await runtime.encode(input, {role, budgetMs:8000});
    assert.equal(reply.ok, true, 'encode ' + role + ' ' + reply.reason);
    assert.equal(reply.vectors.length, input.length);
    assert.equal(reply.modelFingerprint, fingerprint);
    assert.ok(Array.isArray(reply.truncated) && reply.truncated.length === input.length && !reply.truncated.some(Boolean));
    for (const v of reply.vectors) {
      const norm = Math.hypot(...v);
      assert.ok(v.length === 768 && Number.isFinite(norm) && norm > 0);
      vectors.push(Array.from(v, n => n / norm));
    }
  }
  return vectors;
}
function chunks(documents) {
  return documents.flatMap(doc => {
    const out = [];
    for (let offset = 0; offset < doc.text.length; offset += 80) {
      out.push(doc.text.slice(offset, offset + 96));
      if (offset + 96 >= doc.text.length) break;
    }
    return out;
  });
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
function summarize(rows) {
  const n = rows.length;
  return {n, positiveHits5:rows.filter(r => r.positiveRank).length,
    falsePositives:rows.filter(r => r.negativeHitCount > 0).length,
    pairedCorrect:rows.filter(r => r.positiveRank && r.negativeHitCount === 0).length,
    mrr5:Number((rows.reduce((s,r) => s + (r.positiveRank ? 1/r.positiveRank : 0),0)/n).toFixed(5))};
}
async function withRuntime(pkg, run) {
  const server = path.resolve(pkg,'app/server.js'), source = fs.readFileSync(server);
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'paired-reference-dev-'));
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  delete process.env.RUYI_SEMANTIC_GEMMA2_ROOT;
  delete process.env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256;
  process.env.RUYI_DISABLE_SEMANTIC = '0';
  const mod = new Module(server,module);
  mod.filename = server; mod.paths = Module._nodeModulePaths(path.dirname(server));
  mod._compile(source.toString()+'\nmodule.exports.pairedRuntime=SemanticRuntimeHooks;', server);
  const runtime = mod.exports.pairedRuntime;
  try {
    const until = Date.now()+90000;
    let ready;
    do {
      ready = await runtime.prepare({deadline:until});
      if (!ready.available) await sleep(150);
    } while (!ready.available && Date.now()<until);
    assert.equal(ready.modelFingerprint, fingerprint);
    return await run(runtime, ready, sha(source));
  } finally {
    await runtime.shutdown();
    fs.rmSync(home,{recursive:true,force:true});
  }
}

async function main(pkg, output) {
  assert.ok(pkg && output, 'Usage: paired-reference-replay.cjs <extracted-package> <new-report.json>');
  const file = path.join(__dirname, '../../docs/optimization-plan/evidence/semantic-retrieval-20261116/152-admission-dev/relation-development-pairs.json');
  const bytes = fs.readFileSync(file);
  assert.equal(sha(bytes), '22c72de33d79c26d8121df5ed64288ae48e7b12e37db4f4a99ed60a092e7d1a2');
  const pairs = JSON.parse(bytes.toString().replace(/^\uFEFF/, ''));
  assert.equal(pairs.length, 32);
  assert.equal(anchors.length, 32);
  await withRuntime(pkg, async (runtime, ready, serverSha256) => {
    const queries = await encode(runtime,'query', pairs.map(p => p.query));
    const refs = await encode(runtime,'document', anchors);
    const neutral = queries.map(q => refs.reduce((sum,r) => sum + dot(q,r),0) / refs.length);
    const pools = {};
    for (const kind of ['positive','negative']) {
      const documents = pairs.map((p,i) => ({id:'field-'+i,text:p[kind]}));
      const index = fieldIndex(documents);
      const vectors = await encode(runtime,'document', chunks(documents));
      pools[kind] = {windowCount:vectors.length, rows:pairs.map((p,i) =>
        candidates(index, p.query, vectors.map(v => dot(queries[i],v))))};
    }
    const results = {};
    for (const name of ['semantic-local','semantic-local-reference']) {
      const rule = policies.find(p=>p.name===name);
      assert.ok(rule);
      const rows = pairs.map((p,i) => {
        const positive = rank(pools.positive.rows[i],neutral[i],rule);
        const negative = rank(pools.negative.rows[i],neutral[i],rule);
        return {index:i, direction:p.category.split('/')[0],
          positiveRank:positive.indexOf('field-'+i)+1, negativeHitCount:negative.length};
      });
      const directions = [...new Set(rows.map(r => r.direction))];
      results[name] = {all:summarize(rows),byDirection:Object.fromEntries(directions.map(key=>
        [key,summarize(rows.filter(r=>r.direction===key))])),rows};
    }
    const report = {scope:'Field-level development replay, separate pools of 32 positive and 32 near-topic negative sources for the same 32 prompts. No product UI or latency measurement.',
      modelFingerprint:ready.modelFingerprint, serverSha256, fixtureSha256:sha(bytes),
      selectorSha256:sha(fs.readFileSync(require.resolve('./hybrid-field-replay.cjs'))),
      anchorCount:refs.length, anchorsSha256:sha(JSON.stringify(anchors)),utf16Window:96,stride:80,
      positiveWindows:pools.positive.windowCount,negativeWindows:pools.negative.windowCount,results};
    fs.writeFileSync(output, JSON.stringify(report,null,2)+'\n', {flag:'wx'});
    for (const [name,result] of Object.entries(results)) console.log(name,JSON.stringify(result.all));
  });
}
if (require.main === module) main(...process.argv.slice(2)).catch(e => {console.error(e); process.exitCode=1;});
module.exports = {withRuntime, chunks, encode, dot, summarize};
