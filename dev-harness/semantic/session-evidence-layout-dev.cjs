'use strict';
// Development-only message citation and abstention probe. Run with an extracted Gemma package.
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');
const { fixture } = require('../lib/fulltext-consumer-fixture');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const base = path.resolve(__dirname, '../../docs/optimization-plan/evidence/semantic-retrieval-20261116');
const absent = /(?:待(?:确认|核实|定)|尚未(?:确定|填写|记录)|未(?:确定|填写|记录|注明)|没(?:有)?(?:记录|填|写|定)|不(?:清楚|详)|空(?:着|白)|unknown|unconfirmed|undecided|not (?:yet )?(?:known|recorded|confirmed|specified|documented)|left (?:blank|open)|still (?:pending|unknown)|no (?:record|decision))/iu;

function arrange(pairs, layout) {
  const sessions = new Map(), expected = [];
  function put(sid, content) {
    const rows = sessions.get(sid) || [];
    const id = 'm' + rows.length;
    rows.push({role:'user', id, turnSeq:rows.length + 1, content});
    sessions.set(sid, rows);
    return sid + '/' + id;
  }
  for (const [i, pair] of pairs.entries()) {
    const order = i % 2 ? ['negative','positive'] : ['positive','negative'];
    for (const [j, kind] of order.entries()) {
      if (layout === 'absent' && kind === 'positive') continue;
      const key = put('S' + (layout === 'split' ? 2*i+j : i), pair[kind]);
      if (kind === 'positive') expected[i] = key;
    }
  }
  return {sessions, expected};
}

async function probe(pairs, layout, ports) {
  const f = await fixture({enabled:true, privacy:'enhanced'});
  try {
    Object.assign(f.context, ports);
    const {sessions, expected} = arrange(pairs, layout);
    for (const [sid, rows] of sessions) await f.put(sid, rows, {head:{title:'', summary:'', cwd:''}});
    await f.index.prepare(null);
    const search = q => f.ui(q, null, () => f.hooks.search(q, 10));
    const until = Date.now() + 180000;
    let warm;
    do {
      warm = await search('maintenance inspection notes');
      if (warm.semantic?.coverage === 'complete' ||
          (warm.semantic?.cachedFragments > 0 && warm.semantic.cachedFragments === warm.semantic.candidateFragments)) break;
      await sleep(150);
    } while (Date.now() < until);
    const rows = [];
    for (const [i, {query,category}] of pairs.entries()) {
      const result = await search(query);
      const hits = Array.from(result.results, hit => ({
        key: hit.reference?.sessionId + '/' + hit.reference?.messageId,
        missing: absent.test(hit.snippet || '')
      }));
      const verdict = selected => {
        const top = selected.slice(0,5);
        return {hits:top.length, rank:expected[i] ? top.findIndex(h => h.key === expected[i])+1 : 0};
      };
      const afterVeto = hits.filter(h => !h.missing);
      const row = {i, category, complete:result.semantic?.coverage === 'complete',
        unchanged:verdict(hits), unknownVeto:verdict(afterVeto)};
      if (layout === 'split') {
        // Simulate regrouping the already disclosed top ten, without relevance labels.
        const firstPerPair = selected => {
          const seen = new Set();
          return selected.filter(hit => {
            const match = /^S(\d+)\/m0$/.exec(hit.key);
            if (!match) return false;
            const group = Math.floor(Number(match[1])/2);
            if (seen.has(group)) return false;
            seen.add(group);
            return true;
          });
        };
        row.lateGrouped = verdict(firstPerPair(hits));
        row.vetoThenGroup = verdict(firstPerPair(afterVeto));
      }
      rows.push(row);
    }
    return rows;
  } finally { await f.close(); }
}

async function main() {
  const [pkg, output] = process.argv.slice(2);
  const server = path.resolve(pkg, 'app/server.js');
  const bytes = fs.readFileSync(server);
  const input = fs.readFileSync(path.join(base,'152-admission-dev/relation-development-pairs.json'));
  assert.equal(sha(input), '22c72de33d79c26d8121df5ed64288ae48e7b12e37db4f4a99ed60a092e7d1a2');
  const pairs = JSON.parse(input.toString('utf8').replace(/^\uFEFF/, ''));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-layout-dev-'));
  process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = home;
  delete process.env.RUYI_SEMANTIC_GEMMA2_ROOT;
  delete process.env.RUYI_SEMANTIC_GEMMA2_LOCK_SHA256;
  process.env.RUYI_DISABLE_SEMANTIC = '0';
  const mod = new Module(server, module);
  mod.filename = server; mod.paths = Module._nodeModulePaths(path.dirname(server));
  mod._compile(bytes.toString()+'\nmodule.exports.probe={SemanticRuntimeHooks,SemanticRetrieval,SemanticWindowPolicy,SemanticRuntimeTransportProof,SemanticOriginalWindows};',server);
  const ports = mod.exports.probe, runtime = ports.SemanticRuntimeHooks;
  try {
    const until = Date.now()+90000;
    let ready;
    do {
      ready = await runtime.prepare({deadline:until});
      if (!ready.available) await sleep(150);
    } while (!ready.available && Date.now()<until);
    assert.equal(ready.available,true);
    assert.equal(ready.modelId,'embeddinggemma-2-text-q4');
    const layouts = {}, summary = {};
    for (const layout of ['split','grouped','absent']) {
      layouts[layout] = await probe(pairs,layout,ports);
      console.log(layout, layouts[layout].filter(row=>row.complete).length, 'complete');
    }
    for (const method of ['unchanged','unknownVeto']) {
      const hits = layout => layouts[layout].filter(row=>row[method].rank>0).length;
      summary[method] = {splitCitationHits:hits('split'), groupedCitationHits:hits('grouped'),
        falseAnswers:layouts.absent.filter(row=>row[method].hits>0).length,
        groupedCorrectAndAbsentEmpty:layouts.grouped.filter((row,i)=>row[method].rank>0 && !layouts.absent[i][method].hits).length};
    }
    summary.regroupedAfterProjection = Object.fromEntries(['lateGrouped','vetoThenGroup'].map(method =>
      [method, layouts.split.filter(row => row[method].rank > 0).length]));
    fs.writeFileSync(output,JSON.stringify({serverSha256:sha(bytes),model:ready.modelFingerprint,fixtureSha256:sha(input),summary,layouts},null,2)+'\n',{flag:'wx'});
  } finally {
    await runtime.shutdown();
    fs.rmSync(home,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
