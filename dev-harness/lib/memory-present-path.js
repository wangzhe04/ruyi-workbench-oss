'use strict';
// The memory search of the product (06hc on top of 06h9 and 06ha) in one vm context, with a stand-in for the packaged model.
// Tests of 06hc need this: without the request builder and a selected model, 06hc answers "disabled".
//   const present = presentPath();                    present.factory is MemorySemanticRecall
//   const score = present.scorer((text) => 0.9);      the real scorer of 06ha; calls go to present.calls
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const { constBlock, functionBlock } = require('./source-slice');

const source = name => fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');

function presentPath(globals = {}) {
  const token = Object.freeze({});
  const context = vm.createContext({ require, Buffer, Date, WeakRef, crypto, setTimeout, clearTimeout, MemorySemanticHooks: {},
    SemanticRuntimeTransportProof: Object.freeze({ snapshot: () => token, method: () => token, isMethod: value => value === token, lifecycle: () => token,
      verify: result => ({ ...result, vectors: result.vectors.map(vector => vector.slice()), truncated: result.truncated?.slice() }) }),
    ...globals });
  const retrieval = source('06h-retrieval-index.js');
  vm.runInContext([constBlock(source('00-boot.js'), 'SemanticFailurePolicy'), source('06h9-semantic-policy.js'), source('06ha-semantic-retrieval.js'),
    constBlock(retrieval, 'RETRIEVAL_TEXT_CAP'), functionBlock(retrieval, 'retrievalTerms'), source('06hc-memory-semantic.js')].join('\n'), context);
  const calls = [];
  // cosine(text) is how close a header is to the question.
  function scorer(cosine) {
    const model = vm.runInContext('SemanticWindowPolicy.CONTRACT', context);
    context.testRuntime = {
      prepare: async () => ({ available: true, policyReady: true, modelId: model.modelId, modelFingerprint: model.modelFingerprint, retrievalThresholds: { search: 0.7, automatic: null } }),
      encode: async (texts, options) => {
        calls.push({ role: options.role, texts: [...texts] });
        await options.beforeEncode?.();
        return { ok: true, modelFingerprint: model.modelFingerprint, vectors: texts.map(text => {
          const value = options.role === 'query' ? 1 : cosine(text);
          return [value, Math.sqrt(1 - value * value), ...Array(766).fill(0)];
        }) };
      },
    };
    return vm.runInContext('SemanticRetrieval.create(testRuntime)', context);
  }
  return { context, calls, scorer, factory: vm.runInContext('MemorySemanticRecall', context) };
}

module.exports = { presentPath };
