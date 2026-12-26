'use strict';
// Does automatic memory still decide as in 3.2.1, although its own file 06hc has changed since (3.4)? search-groups-memory.cjs compares
// the shared scorer 06ha and asks that 06hc is the same file. Here the whole module 06hc runs, each version with the 06h, 06h9 and 06ha of
// its own day, on the same random libraries: what is sent along with a message (rank: the choice, its order, the one addition, the reason)
// has to be the same every time. The other way into the module, the search for memories that a model or a person asks for (search), has been
// changed on purpose (80d0a59c2: a keyword hit goes only when the model judged it and said no); its differences are counted beside it.
//   node dev-harness/search-groups/memory-module.cjs [new file for the receipt] [cases]
// No model and no server take part; the numbers of a text are made up from the text, and the clock is a played one.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), cp = require('node:child_process'), crypto = require('node:crypto');
const { functionBlock, constBlock } = require('../lib/source-slice');
const ROOT = path.resolve(__dirname, '../..'), SRC = 'ruyi-workbench/app/src/', BEFORE = 'v3.2.1', MODULE = '06hc-memory-semantic.js', PARTS = ['06h9-semantic-policy.js', '06ha-semantic-retrieval.js', MODULE];
const sha = value => crypto.createHash('sha256').update(value).digest('hex'), plain = text => text.replace(/\r\n/g, '\n');
const now = name => fs.readFileSync(path.join(ROOT, SRC, name), 'utf8'), before = name => cp.execFileSync('git', ['-C', ROOT, 'show', BEFORE + ':' + SRC + name], { encoding: 'utf8', maxBuffer: 1e8 });

function load(read) {
  const token = Object.freeze({}), retrieval = read('06h-retrieval-index.js'); let clock = 1e12;
  const box = vm.createContext({ require, Buffer, Intl, WeakRef, crypto, MemorySemanticHooks: {}, Date: class extends Date { static now() { return clock; } },
    // A short wait moves the played clock on; a long one (a cache that is emptied when nobody asks) never comes to its end here.
    setTimeout: (work, ms) => { if (ms <= 1000) { clock += ms; setImmediate(work); } return { unref() {} }; }, clearTimeout: () => {},
    memoryAutoSemanticAdditionsEnabled: config => config.additions === true, MEMORY_SEND_SEMANTIC_BUDGET_MS: 400, MEMORY_SEND_SEMANTIC_BUDGET_MAX_MS: 1200, MEMORY_SEND_SEMANTIC_OVERHEAD_MS: 150,
    SemanticRuntimeTransportProof: Object.freeze({ snapshot: () => token, method: () => token, isMethod: value => value === token, lifecycle: () => token, verify: result => ({ ...result, vectors: result.vectors.map(vector => vector.slice()), truncated: result.truncated?.slice() }) }) });
  vm.runInContext([constBlock(read('00-boot.js'), 'SemanticFailurePolicy'), read(PARTS[0]), read(PARTS[1]), constBlock(retrieval, 'RETRIEVAL_TEXT_CAP'), functionBlock(retrieval, 'retrievalTerms'), read(MODULE),
    'this.recall=MemorySemanticRecall;this.retrieval=SemanticRetrieval;this.model=SemanticWindowPolicy.CONTRACT;this.anchors=MEMORY_SEMANTIC_REFERENCE_ANCHORS;'].join('\n'), box);
  box.pass = ms => { clock += ms; }; return box;
}
// Questions with a header that answers them and one that does not: only then an addition can pass the check of its words.
const FACTS = [['How long does servicing take?', '每隔两个月保养一次，每次半小时。', '每隔两个月做一次保养。'], ['工作台有几个托盘？', 'The workbench has two metal trays.', 'A tray holds twelve parts.'], ['How much is lunch?', '午餐每份十五元。', '早餐每份十五元。'],
  ['When does the staging server restart?', '预发环境每周四重启。', '生产服务器每周四重启。'], ['How many days is the rental?', '租期为七天。', '租期为七小时。'], ['咖啡馆周几营业？', 'Open on Saturdays and Sundays.', 'Open at 8 am.'],
  ['Where is the training?', '培训安排在三楼会议室。', '培训安排在周二下午。'], ['How do we launch a brand-new feature?', 'Use a gradual rollout.', 'The feature list is long.'], ['预算 OP-12 是多少', 'OP-12 的预算是三万元', 'OP-13 的预算没有定'], ['Nimbus budget 2026', 'Nimbus costs 50 dollars in 2026', 'Cumulus is not planned']];
const ANSWERS = FACTS.map(([, right]) => right);
const WORDS = ['预算', '三天', '灯具', 'OP-12', 'lamp', 'three days', 'budget', '合同', '五元', 'is not', '北京', 'Nimbus', '2026'], TYPES = ['reference', 'lesson', 'preference', 'project'];
function numbers(text, low) { let mixed = 7; for (const char of text) mixed = (mixed * 31 + char.codePointAt(0)) % 100003; const part = mixed % 997 / 997, cosine = low ? 0.5 + 0.05 * part : ANSWERS.some(one => text.includes(one)) ? 0.74 + 0.22 * part : 0.5 + 0.3 * part, out = Array(768).fill(0); out[0] = cosine; out[2 + mixed % 700] = Math.sqrt(1 - cosine * cosine); return out; }

async function decide(box, job) {
  const descriptor = { available: true, policyReady: true, state: 'ready', modelId: box.model.modelId, modelFingerprint: box.model.modelFingerprint, retrievalThresholds: { search: 0.7, automatic: null } }, anchors = new Set(box.anchors); let calls = 0;
  const scorer = box.retrieval.create({ prepare: async () => descriptor, descriptor: () => descriptor, estimateEncodingBudget: (role, count) => count * job.cost, encode: async (texts, options) => {
    calls++; await options.beforeEncode?.(); box.pass(job.cost * texts.length); if (job.mode === 'timeout' && options.role === 'query') return { ok: false, reason: 'timeout' }; if (job.mode === 'busy' && options.role === 'query') return { ok: false, reason: 'overloaded' };
    return { ok: true, modelFingerprint: box.model.modelFingerprint, vectors: texts.map(text => options.role === 'query' ? [1, ...Array(767).fill(0)] : numbers(text, anchors.has(text))) }; } });
  const entries = job.entries, shared = new Map(entries.map((entry, n) => [entry.id, job.shared[n]])), rows = list => list.map(entry => ({ entry, shared: shared.get(entry.id), score: shared.get(entry.id) }));
  const host = { fallback: () => ({ entries: job.listed.map(n => entries[n]), fillKeys: new Set(job.listed.filter(n => !job.shared[n]).map(n => entries[n].id)) }), enabled: () => job.enabled, budgetSafe: (list, _config, needed) => (needed ?? list.length) <= job.room, lexical: list => rows(list),
    key: entry => entry.id, text: entry => entry.name + '\n' + entry.description, searchText: (entry, field) => field === 'description' ? entry.description : entry.name + '\n' + entry.description, descriptor: () => descriptor, estimateQueryMs: () => job.cost, score: scorer.score, prime: scorer.prime };
  const recall = box.recall.create(host), context = () => ({ scopeId: 's', cwd: 'C:/library', check: async () => {}, sendStartedAt: box.Date.now(), outdatedBy: (entry, others) => others.some(other => other.id === 'm' + job.newer[Number(entry.id.slice(1))]), ruleFillsStayLast: () => job.fillsLast }), config = { additions: job.additions, semanticRetrievalV1: job.on };
  if (job.primed) { await recall.prime(entries, { deadline: box.Date.now() + 1e9 }); await recall.primeReference({ deadline: box.Date.now() + 1e9 }); }
  const tell = async work => { try { const value = await work(); return JSON.parse(JSON.stringify({ entries: value.entries.map(entry => entry.id), fills: value.fillKeys && [...value.fillKeys], matched: value.matched?.map(entry => entry.id), matches: value.matches && [...value.matches], ranking: value.rankingKeys, semantic: value.semantic })); } catch (error) { return { threw: String(error.message) }; } };
  const sent = []; for (let pass = 0; pass < 2; pass++) sent.push(await tell(() => recall.rank(entries, job.query, job.limit, config, context())));
  return { sent, calls, asked: await tell(() => recall.search(entries, job.query, job.limit, config, context())) };
}
// change: for the test of this tool, which has to see a changed rule.
async function compare(cases, seed = 1, change = (name, text) => text) {
  const old = load(before), present = load(name => change(name, now(name))), next = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); }, out = { cases, different: 0, decisions: 0, additions: 0, explicit: { different: 0, whereTheModelJudged: 0 } }, first = [];
  for (let n = 0; n < cases; n++) {
    const fact = FACTS[next(FACTS.length)], size = 1 + next(14), entries = Array.from({ length: size }, (_, k) => { const kind = next(6), words = Array.from({ length: 1 + next(5) }, () => WORDS[next(WORDS.length)]).join(' ');
      return { id: 'm' + k, name: kind < 2 ? 'Notes ' + next(50) : words, description: kind === 0 ? fact[1] + ' ' + next(1000) : kind === 1 ? fact[2] + ' ' + next(1000) : words + ' ' + next(1000), type: TYPES[next(TYPES.length)], memoryVersion: String(next(3)) }; });
    const shared = entries.map(() => next(3) === 0 ? 1 + next(3) : 0), limit = 1 + next(8), hits = entries.map((_, k) => k).filter(k => shared[k]), fills = entries.map((_, k) => k).filter(k => !shared[k] && next(4) === 0);
    const job = { entries, shared, limit, listed: [...hits, ...fills].slice(0, limit), query: next(5) ? fact[0] : fact[0] + ' ' + WORDS[next(WORDS.length)], mode: ['timeout', 'busy'][next(12)] || 'ok', cost: [1, 1, 5, 20, 60, 140][next(6)], primed: next(10) > 0, additions: next(4) > 0, on: next(20) > 0, enabled: next(20) > 0, room: next(6) ? 99 : 1 + next(6), fillsLast: !!next(2), newer: entries.map((_, k) => next(8) ? -1 : k + 1) };
    const a = await decide(old, job), b = await decide(present, job);
    if (JSON.stringify([a.sent, a.calls]) !== JSON.stringify([b.sent, b.calls])) { out.different++; if (first.length < 3) first.push({ n, was: a.sent, is: b.sent }); }
    if (a.sent.some(one => one.semantic?.status === 'reranked')) out.decisions++; if (a.sent.some(one => one.semantic?.semanticAddition?.status === 'added')) out.additions++;
    if (JSON.stringify(a.asked) !== JSON.stringify(b.asked)) { out.explicit.different++; if (a.asked.semantic?.coverage?.admissionEvaluated && a.asked.semantic.status === 'ready') out.explicit.whereTheModelJudged++; }
  }
  return { ...out, ...(first.length ? { first } : {}) };
}
// Bound to the whole program as the measure is: the server file without its version number, and the rules of the page.
const product = () => { const measure = require('../lib/search-groups-measure.cjs'), own = name => fs.readFileSync(path.join(ROOT, 'ruyi-workbench/app', name), 'utf8'); return measure.productDigest(own('server.js'), own(measure.PAGE_RULES)); };
const digests = read => Object.fromEntries(PARTS.map(name => [name, sha(plain(read(name)))]));
async function receipt(cases = 3000) { return { schema: 1, kind: 'search-groups-memory-module', before: { version: BEFORE, files: digests(before) }, now: { productSha256: product(), files: digests(now) }, toolSha256: sha(plain(fs.readFileSync(__filename, 'utf8'))), ...await compare(cases) }; }
if (require.main === module) receipt(Number(process.argv[3]) || 3000).then(value => { if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(value, null, 1) + '\n', { flag: 'wx' }); console.log(JSON.stringify(value, null, 1)); process.exitCode = value.different ? 1 : 0; }).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { compare, receipt };
