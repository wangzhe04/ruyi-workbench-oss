'use strict';
// A stand-in for the packaged model in tests that compile the whole backend (app/src, joined) into one module.
// It keeps the shapes of the real one (06hb): 768 numbers per text and a proof that the reply came from the model.
//   code = withStandInCodec(source);              before mod._compile
//   const model = standInModel(mod, contract, text => 0.9);   contract = SemanticWindowPolicy.CONTRACT
//   setRuntime(model.runtime);                    model.hooks.query / .document run inside the next encode of that kind
// cosine(text, question) is how close a header is to the question.
const ANCHOR = "const codecProof=typeof SemanticRuntimeTransportProof!=='undefined'?SemanticRuntimeTransportProof:null;";

function withStandInCodec(source) {
  if (source.split(ANCHOR).length !== 2) throw Error('fixture hook anchor changed: ' + ANCHOR);
  return source.replace(ANCHOR, "const codecProof=module.snapshotCodec || (typeof SemanticRuntimeTransportProof!=='undefined'?SemanticRuntimeTransportProof:null);");
}

function standInModel(mod, { modelId, modelFingerprint }, cosine) {
  const epoch = Object.freeze({});
  mod.snapshotCodec = { snapshot: () => epoch, verify: value => value };
  // log: the calls of the caller under test. all: every text the model was given, prepared ones included.
  let question = '';
  const log = [], all = [], hooks = { query: null, document: null };
  const descriptor = () => ({ available: true, policyReady: true, state: 'ready', modelId, modelFingerprint, retrievalThresholds: { search: 0.7, automatic: null } });
  const encode = async (texts, options) => {
    all.push(...texts);
    if (options.role === 'query') question = texts[0];
    // Vectors prepared in the background are stored, not part of the call a test is looking at.
    if (options.priority !== 'background') {
      log.push({ role: options.role, texts: [...texts] });
      const action = hooks[options.role];
      if (action) { hooks[options.role] = null; await action(); }
    }
    return { ok: true, modelFingerprint, vectors: texts.map(text => {
      const value = options.role === 'query' ? 1 : cosine(text, question);
      return [value, Math.sqrt(1 - value * value), ...Array(766).fill(0)];
    }), truncated: texts.map(() => false) };
  };
  return { log, all, hooks, descriptor, encode,
    runtime: { descriptor, prepare: async () => descriptor(), encode, estimateEncodingBudget: () => 1, prewarm: async () => descriptor() } };
}

module.exports = { withStandInCodec, standInModel };
