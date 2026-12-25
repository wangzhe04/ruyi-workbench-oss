'use strict';
// A stand-in for the packaged model in tests of the conversation search. It keeps the contract of the real one (06hb): 768
// numbers per text, a proof object per result, and the states that the search has to name.
//   const model = installModel(f, { score: (query, text) => 0.9 });   f comes from lib/fulltext-consumer-fixture
//   model.set('ready' | 'loading' | 'unavailable' | 'timeout' | 'throws')      model.asked(): questions encoded so far
// score() is the cosine between a question and a passage. Without it a passage that contains "near" is close to everything.
const vm = require('node:vm');
const { actual } = require('./fulltext-consumer-fixture');

const byWord = (query, text) => /near/i.test(text) ? 0.95 : /half/i.test(text) ? 0.75 : 0.1;

function installModel(f, { score = byWord, onEncode = null } = {}) {
  const token = Object.freeze({}); let mode = 'ready', calls = 0, asked = 0, question = '';
  f.context.SemanticRuntimeTransportProof = Object.freeze({ snapshot: () => token, method: () => token, isMethod: value => value === token, lifecycle: () => token,
    verify: result => ({ ...result, vectors: result.vectors.map(vector => vector.slice()), truncated: result.truncated?.slice() }) });
  vm.runInContext(actual('06h9-semantic-policy.js') + '\n' + actual('06ha-semantic-retrieval.js'), f.context);
  const fingerprint = vm.runInContext('SemanticWindowPolicy.CONTRACT.modelFingerprint', f.context);
  const ready = { available: true, policyReady: true, state: 'ready', modelId: 'embeddinggemma-2-text-q4', modelFingerprint: fingerprint, retrievalThresholds: { search: 0.7, automatic: null } };
  const state = () => mode === 'ready' || mode === 'timeout' || mode === 'throws' ? ready
    : { available: false, reason: 'unavailable', state: mode === 'loading' ? 'loading' : 'failed' };
  // The question is the first axis. A passage lies at its cosine from it, the rest goes to an axis of its own.
  const spread = text => 2 + [...text].reduce((sum, char) => (sum * 31 + char.codePointAt(0)) % 380, 7);
  const encode = async (texts, options) => {
    if (mode === 'throws') throw Error('stand-in failure'); if (mode !== 'ready') return { ok: false, reason: mode === 'timeout' ? 'timeout' : 'unavailable' };
    await options.beforeEncode?.(); calls += texts.length; await onEncode?.(texts, options);
    if (options.role === 'query') { question = texts[0]; asked++; }
    return { ok: true, modelFingerprint: fingerprint, vectors: texts.map(text => {
      const out = Array(768).fill(0), cosine = options.role === 'query' ? 1 : score(question, text); out[0] = cosine; out[spread(text)] = Math.sqrt(1 - cosine * cosine); return out;
    }) };
  };
  f.context.SemanticRuntimeHooks = { descriptor: state, prepare: async () => state(), prewarm: async () => {}, estimateEncodingBudget: () => 1, encode, registerCache: () => {} };
  return { set: value => { mode = value; }, calls: () => calls, asked: () => asked, fingerprint };
}

module.exports = { installModel };
