'use strict';
// Reuses the frozen 3 x 3 provider scenario. Stores counts only for the three public synthetic questions.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { AsyncLocalStorage } = require('node:async_hooks');
const { spawnSync } = require('node:child_process');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function replaceOne(source, before, after) {
  assert.equal(source.split(before).length, 2, 'unique source binding: ' + before);
  return source.replace(before, () => after);
}
function launchService(server, fixtures, out, expected) {
  const fixed = JSON.parse(fs.readFileSync(fixtures)).queries;
  const proofByRow = new WeakMap(), previousByScope = new Map();
  const storage = new AsyncLocalStorage();
  globalThis.sr4ReplayCounter = {
    mark(rows, proof) {
      for (const row of rows) proofByRow.set(row, proof);
    },
    score(scope, cached, q) {
      const trace = storage.getStore();
      if (trace && trace.scope === scope) {
        trace.scores.push({ documents: cached.length, cachedAtStart: cached.filter(Boolean).length, queryCached: Boolean(q) });
      }
    },
    send(o, count) {
      const trace = storage.getStore();
      if (!trace || trace.scope !== o.scopeId) return;
      if (o.role === 'document') trace.documentsSent += count;
      if (o.role === 'query') trace.queriesSent += count;
    },
    wrap(original) {
      return async function(query, fragments, options) {
        if (!options.scopeId.startsWith('observation-message:') || !fragments.length)
          return original(query, fragments, options);
        const question = fixed.indexOf(query);
        const stable = new Set(), actual = new Set();
        for (let i = 0; i < fragments.length; i++) {
          const f = fragments[i];
          stable.add(JSON.stringify([f.row.ordinal, f.row.identity, f.row.raw, f.row.projected, f.start, f.end]));
          actual.add(JSON.stringify(options.identities[i]));
        }
        const proof = proofByRow.get(fragments[0].row);
        assert.ok(proof && typeof proof.epoch === 'string' && typeof proof.revision === 'string');
        const previous = previousByScope.get(options.scopeId);
        const overlap = (keys, old) => [...keys].filter(key => old.has(key)).length;
        const trace = {
          scope: options.scopeId, question: question + 1, fragments: fragments.length,
          comparedWithEarlierFullPool: Boolean(previous), epochChanged: previous ? proof.epoch !== previous.epoch : null,
          revisionChanged: previous ? proof.revision !== previous.revision : null,
          stableWindowOverlap: previous ? overlap(stable, previous.stable) : null,
          identityOverlap: previous ? overlap(actual, previous.actual) : null,
          scores: [], documentsSent: 0, queriesSent: 0
        };
        if (fragments.length > 1) previousByScope.set(options.scopeId, {stable, actual, epoch: proof.epoch, revision: proof.revision});
        if (question < 0) return original(query, fragments, options);
        const started = performance.now();
        return storage.run(trace, async () => {
          try {
            const value = await original(query, fragments, options);
            trace.status = value?.scored?.status;
            return value;
          } finally {
            trace.wallMs = Math.round(performance.now() - started);
            const {scope, ...publicCounts} = trace;
            fs.appendFileSync(path.join(out, 'counts.ndjson'), JSON.stringify(publicCounts) + '\n');
          }
        });
      };
    }
  };
  const defaultLoader = Module._extensions['.js'];
  Module._extensions['.js'] = (mod, file) => {
    if (path.resolve(file) !== server) return defaultLoader(mod, file);
    const bytes = fs.readFileSync(file);
    assert.equal(sha(bytes), expected);
    let source = bytes.toString('utf8');
    const mark = 'const work=async()=>{const fragments=[],focused=[];let totalFragments=0;';
    source = replaceOne(source, mark, 'globalThis.sr4ReplayCounter.mark(rows,proof);' + mark);
    const score = 'const needsDocuments=cachedDocuments.some(row=>!row);';
    source = replaceOne(source, score, 'globalThis.sr4ReplayCounter.score(scopeId,cachedDocuments,q);' + score);
    const write = 'wrote=true;metrics.requests++;';
    source = replaceOne(source, write, 'globalThis.sr4ReplayCounter.send(options,texts.length);' + write);
    const entry = 'if (require.main === module) {';
    source = replaceOne(source, entry, 'observationWindowAdmission=globalThis.sr4ReplayCounter.wrap(observationWindowAdmission);\n' + entry);
    mod._compile(source, file);
  };
  process.argv = [process.execPath, server, ...process.argv.slice(7)];
  Module._load(server, null, true);
}
function main(repoArg, pkgArg, outArg, expected) {
  assert.match(expected, /^[a-f0-9]{64}$/);
  const repo = fs.realpathSync(repoArg), pkg = fs.realpathSync(pkgArg), out = path.resolve(outArg);
  const dir = path.join(repo, 'docs/optimization-plan/evidence/semantic-retrieval-20261116/sr4-accepted-search-20261202');
  const scenario = path.join(dir, 'budget-diagnostic/package-probe.cjs');
  const fixtures = path.join(dir, 'meaning-fixtures.json');
  assert.equal(sha(fs.readFileSync(fixtures)), '591b11b595a7c614ef775e0119018a3497eb9c0f6c521d90e8d9bc1c0f1ee32a');
  const bytes = fs.readFileSync(scenario);
  assert.equal(sha(bytes), 'e7589c4076136d0cc2a4bb0bf52e6c365e5cf7af244abc2fee9b5e327bf691d2');
  const server = path.join(pkg, 'app/server.js');
  assert.equal(sha(fs.readFileSync(server)), expected);
  assert.equal(sha(fs.readFileSync(path.join(pkg, 'resources/gemma2/portable-lock.json'))), '55e9ce2831808533f0c558001763334e4dfb7f72e56b42ac57bac73e5ce18002');
  const node = path.join(pkg, 'runtime/node/node.exe');
  if (process.execPath.toLowerCase() !== node.toLowerCase()) {
    const child = spawnSync(node, process.argv.slice(1), { windowsHide: true, stdio: 'inherit' });
    if (child.error) throw child.error;
    process.exit(child.status ?? 1);
  }
  fs.mkdirSync(out);
  const args = [__filename, '--service', server, fixtures, out, expected, 'serve', '--port'];
  const command = "cp.spawn(path.join(WB,'Ruyi.exe'), ['serve', '--port', String(WP)]";
  const source = replaceOne(bytes.toString('utf8'), command, 'cp.spawn(' + JSON.stringify(node) + ', [...' + JSON.stringify(args) + ',String(WP)]');
  fs.writeFileSync(path.join(out, 'bindings.json'), JSON.stringify({nodeSha256: sha(fs.readFileSync(node)), serverSha256: expected, fixedFixtureSha256: sha(fs.readFileSync(fixtures)), scenarioSha256: sha(bytes), counterSha256: sha(fs.readFileSync(__filename)), instrumented: true}, null, 2) + '\n');
  process.argv = [process.execPath, scenario, repo, pkg, path.join(out,'observations.json'), fixtures];
  const mod = new Module(scenario, module);
  mod.filename = scenario;
  mod.paths = Module._nodeModulePaths(path.dirname(scenario));
  mod._compile(source, scenario);
}
if (process.argv[2] === '--service') launchService(path.resolve(process.argv[3]), process.argv[4], process.argv[5], process.argv[6]);
else main(...process.argv.slice(2));
