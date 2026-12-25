'use strict';
// Does automatic memory still decide as in 3.2.1? The conversation search left the shared module 06ha (scoring and admission), which
// memory (06hc) and long-conversation recall (10) keep using. Old and new module get the same random input, called as those two do.
// 06hc itself has to be the same file as in 3.2.1; once it changes, it has to be compared here as well before the gate opens.
//   node dev-harness/search-groups/search-groups-memory.cjs <package> <folder> [cases]
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), cp = require('node:child_process'), crypto = require('node:crypto');
const measure = require('../lib/search-groups-measure.cjs'), ROOT = path.resolve(__dirname, '../..'), SRC = 'ruyi-workbench/app/src/', BEFORE = 'v3.2.1';
const now = name => fs.readFileSync(path.join(ROOT, SRC, name), 'utf8'), before = name => cp.execFileSync('git', ['-C', ROOT, 'show', BEFORE + ':' + SRC + name], { encoding: 'utf8', maxBuffer: 1e8 });
function load(code) {
  const token = Object.freeze({}); let clock = 1e12;
  const box = vm.createContext({ require, Buffer, Intl, setTimeout, clearTimeout, Date: class extends Date { static now() { return clock; } },
    SemanticRuntimeTransportProof: { snapshot: () => token, method: () => token, isMethod: value => value === token, lifecycle: () => token, verify: result => ({ ...result, vectors: result.vectors.map(vector => vector.slice()), truncated: result.truncated?.slice() }) } });
  vm.runInContext([now('06h-retrieval-index.js'), now('06h9-semantic-policy.js'), code, 'this.retrieval=SemanticRetrieval;this.windows=SemanticOriginalWindows;this.policy=SemanticWindowPolicy;this.terms=retrievalTerms;'].join('\n'), box);
  box.pass = ms => { clock += ms; }; return box;
}
const WORDS = ['预算', '三天', '灯具', 'OP-12', 'OP-123', 'lamp', 'three days', 'budget', '合同', 'costs 50 dollars', '五元', 'is not', '北京', 'Nimbus', '2026'];
function vectorOf(text) { let mixed = 7; for (const char of text) mixed = (mixed * 31 + char.codePointAt(0)) % 100003; const cosine = 0.55 + 0.44 * (mixed % 997 / 997), out = Array(768).fill(0); out[0] = cosine; out[2 + mixed % 700] = Math.sqrt(1 - cosine * cosine); return out; }
async function decide(box, job) {
  const model = box.policy.CONTRACT.modelFingerprint, descriptor = { available: true, policyReady: true, state: 'ready', modelId: 'embeddinggemma-2-text-q4', modelFingerprint: model, retrievalThresholds: { search: 0.7, automatic: 0.6 } }; let calls = 0;
  const scorer = box.retrieval.create({ prepare: async () => descriptor, descriptor: () => descriptor, estimateEncodingBudget: (role, count) => count * job.cost, encode: async (texts, options) => {
    calls++; await options.beforeEncode?.(); box.pass(job.cost * texts.length); if (job.mode === 'timeout' && calls > 2) return { ok: false, reason: 'timeout' }; if (job.mode === 'busy' && calls === 2) return { ok: false, reason: 'overloaded' };
    return { ok: true, modelFingerprint: model, vectors: texts.map(text => options.role === 'query' ? [1, ...Array(767).fill(0)] : vectorOf(text)) }; } }), out = [];
  for (let pass = 0; pass < 2; pass++) {
    const request = box.windows.createRequest({ query: job.query, scopeId: 's', modelFingerprint: model }), identities = job.texts.map((text, n) => ['memory', n, text.length]);
    const scored = await scorer.score(job.query, job.texts, { scopeId: 's', deadline: box.Date.now() + job.budget, identities, maxEncodeDocuments: job.most, policyContext: request, ...(job.wait ? { waitForCompletion: true, purpose: 'search', documentScopeId: 'memory-headers' } : {}), ...(job.resolve ? { resolveTexts: async list => list.map(n => n % 7 === 6 ? null : job.texts[n]) } : {}) });
    let decision = null;
    if (box.retrieval.hasScoreEvidence(scored)) {
      const policy = box.policy.createSemanticCoarsePolicy({ identify: box.retrieval.structuredIds, normalize: text => text.normalize('NFKC').toLowerCase(), terms: box.terms, explicitMemory: job.explicit });
      const tokens = job.texts.map((text, n) => request.captureField({ sourceId: 'm' + n, field: 'description', revision: 'r', epoch: 'e', sourceRevision: 'e' }, text, 'raw-original-v1')), piece = n => request.rawWindow(tokens[n], 0, Math.min(96, job.texts[n].length)), rows = job.texts.map((_, n) => request.row(piece(n), ['m' + n, 0, 'd'], identities[n]));
      try {
        const made = await policy.evaluate({ query: job.query, scopeId: 's', modelFingerprint: model, rows, lexical: job.texts.map((_, index) => ({ key: request.weakKey(tokens[index]), index })).filter((_, n) => job.lexical[n]), scoreEntries: rows.map((_, index) => ({ result: scored, index })), poolComplete: job.pool, context: request.context, windowContext: request, deadline: box.Date.now() + 5000, beforeVerify: async () => {}, resolve: async (n, whole) => whole ? request.wholeSource(tokens[n]) : piece(n) }), seen = policy.decisions(made, request.context);
        decision = [made.policyId, made.complete, made.status, made.counts, seen.semanticAccepted, [...seen.weakAccepted.values()], [...seen.weakWindowIndices.values()], seen.globalSelectedIndices];
      } catch (error) { decision = String(error.message); }
    }
    out.push([scored.status, scored.scores, scored.coverage, scored.minScore, decision, calls]);
  }
  return { text: JSON.stringify(out), decided: out.some(one => Array.isArray(one[4])), evidence: job.texts.map(text => String(box.policy.automaticMemoryEvidence(job.query)({ name: text, description: text }))).join() };
}
async function compare(cases, seed = 1) {
  const old = load(before('06ha-semantic-retrieval.js')), present = load(now('06ha-semantic-retrieval.js')), next = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); }; let different = 0, decisions = 0;
  for (let n = 0; n < cases; n++) {
    const texts = Array.from({ length: 1 + next(9) }, () => Array.from({ length: 1 + next(6) }, () => WORDS[next(WORDS.length)]).join(' ') + ' ' + next(1000));
    const job = { texts, query: Array.from({ length: 1 + next(3) }, () => WORDS[next(WORDS.length)]).join(' ') + (next(2) ? '?' : ''), mode: ['ok', 'ok', 'ok', 'timeout', 'busy'][next(5)], cost: [1, 20, 60, 140][next(4)], budget: [300, 900, 1500][next(3)], most: [128, 128, 3, 0][next(4)], wait: next(4) === 0, resolve: next(3) === 0, explicit: !!next(2), pool: next(5) > 0, lexical: texts.map(() => next(2)) };
    const a = await decide(old, job), b = await decide(present, job); if (a.text !== b.text || a.evidence !== b.evidence) different++; if (a.decided) decisions++;
  }
  return { cases, different, decisions };
}
if (require.main === module) (async () => {
  const [root, folder, cases = '3000'] = process.argv.slice(2), text = fs.readFileSync(path.join(root, 'app/server.js'), 'utf8');
  const plain = one => one.replace(/\r\n/g, '\n').trim();
  // The comparison reads the sources of this checkout: they have to be the ones in the package.
  for (const name of ['06h-retrieval-index.js', '06h9-semantic-policy.js', '06ha-semantic-retrieval.js', '06hc-memory-semantic.js']) if (!plain(text).includes(plain(now(name)))) throw Error('the package was not built from this checkout: ' + name);
  const { beside } = require('./search-groups.cjs'), program = { modelLockSha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'resources/gemma2/portable-lock.json'))).digest('hex'), productSha256: measure.productDigest(text, fs.readFileSync(path.join(root, 'app', measure.PAGE_RULES), 'utf8')), serverSha256: crypto.createHash('sha256').update(text).digest('hex') };
  const file = beside(folder, 'memory', program), value = { schema: 1, kind: 'search-groups-memory', measureSha256: measure.measureDigest(), before: BEFORE, program, memoryModuleUnchanged: plain(before('06hc-memory-semantic.js')) === plain(now('06hc-memory-semantic.js')), ...await compare(Number(cases)) };
  fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 1) + '\n', { flag: 'wx' }); console.log(value);
})().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { compare };
