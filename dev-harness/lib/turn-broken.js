'use strict';
// Eight ways to break the turn (runOpenAiTurn) that a move of code makes easily and that nobody sees. ../turn-differential.js --prove has to
// find each of them. `edits` change the text of the baseline; each has to match, or the program says so: then the place has moved, and
// the edit has to follow it. `themes`: the scripts (turn-scripts.js) where it shows, so that few cases are enough.
const BROKEN = [
  { id: 'space', what: 'one more space in the prompt', themes: ['batch'],
    edits: [["  let catalogReferences = '', parallelRules = '';", "  sys += ' '; let catalogReferences = '', parallelRules = '';"]] },
  { id: 'history-before-hook', what: 'the answer of a tool is in the history before the hook hears of it', themes: ['batch'],
    edits: [[/ {4}await notifyToolHookEnd\(tc, result, iter, how\);\r?\n {4}return batch\.answer\(tc, await encodeModelToolResult\(tc\.name, kept, \.\.\.sizes\)\);/, '    const row = batch.answer(tc, await encodeModelToolResult(tc.name, kept, ...sizes)); await notifyToolHookEnd(tc, result, iter, how); return row;']] },
  { id: 'provider-copied', what: 'the usage is put down to the address of the start, not to the one that answered', themes: ['two addresses'],
    edits: [['noteEstimateSample(requestProvider, model, lastEstBeforeCall, inTok);', 'noteEstimateSample(provider, model, lastEstBeforeCall, inTok);'], [/contextRoute: contextObservationKey\(requestProvider, model\),/, 'contextRoute: contextObservationKey(provider, model),']] },
  { id: 'round-counted-twice', what: 'a round that is asked again counts as a new one (iter-- left out)', themes: ['no tools here', 'too long'],
    edits: [[/iter--; continue;/g, 'continue;']] },
  { id: 'estimate-after-compaction', what: 'the size at the refusal is estimated after the compaction', themes: ['too long'],
    edits: [['const estimatedAtFailure = calibratedRequest();', ''], [/pendingOvershootLearn = \{ provider: requestProvider, estimate: estimatedAtFailure \}/, 'pendingOvershootLearn = { provider: requestProvider, estimate: calibratedRequest() }']] },
  { id: 'save-left-out', what: 'the save after each batch of tools is missing', themes: ['batch'],
    edits: [[/await saveSession\(session, turnSaveOpts\);( +\/\/ persist the growing tool trace)/, '$1']] },
  { id: 'layers-too-early', what: 'the layers of the prompt are taken before the last look at the skills', themes: ['a skill is switched off'],
    edits: [["    const volatileTail = layoutOverride ? layoutOverride === 'tail' : useVolatileTail;", "    const early = { turnVolatile, stateNotes, cachePrompt }; const volatileTail = layoutOverride ? layoutOverride === 'tail' : useVolatileTail;"],
      [/(\|\| enabledMemoryEntries\.some\(e => memoryIsExpired\(e\)\)\)\) invalidateMemoryPromptScope\(\);)/, '$1 ({ turnVolatile, stateNotes, cachePrompt } = early);']] },
  { id: 'await-after-last-look', what: 'an await between the last look at the skills and the finished request', themes: ['batch'],
    edits: [[/(\|\| enabledMemoryEntries\.some\(e => memoryIsExpired\(e\)\)\)\) invalidateMemoryPromptScope\(\);)/, '$1 await null;']] },
];
function broken(source, one) {
  for (const [find, put] of one.edits) {
    const hits = typeof find === 'string' ? source.split(find).length - 1 : (source.match(find) || []).length;
    if (!hits || !(find instanceof RegExp && find.global) && source.split(typeof find === 'string' ? find : new RegExp(find.source, 'g')).length < 2) throw new Error(`"${one.id}" does not find its place in this version: ${String(find).slice(0, 90)}`);
    source = source.replace(find, put);
  }
  return source;
}
module.exports = { BROKEN, broken };
