'use strict';
// Ways to break the turn (runOpenAiTurn) that a move of code makes easily and that nobody sees. ../turn-differential.js --prove has to
// find each of them. `edits` change the text of the baseline; each has to match, or the program says so: then the place has moved, and
// the edit has to follow it. While the turn is being cut, a place may have two names here, and `moved` holds the edits for a place that has another shape
// afterwards: the versions before and after are both proved. `themes`: the scripts (turn-scripts.js) where it shows, so that few cases are enough.
const BROKEN = [
  { id: 'space', what: 'one more space in the prompt', themes: ['batch'],
    edits: [["  let catalogReferences = '', parallelRules = '';", "  sys += ' '; let catalogReferences = '', parallelRules = '';"]] },
  { id: 'history-before-hook', what: 'the answer of a tool is in the history before the hook hears of it', themes: ['batch'],
    edits: [[/ {4}(await (?:notifyToolHookEnd|statistics\.toolEnd)\(tc, result, iter, how\);)\r?\n {4}return batch\.answer\(tc, await encodeModelToolResult\(tc\.name, kept, \.\.\.sizes\)\);/, '    const row = batch.answer(tc, await encodeModelToolResult(tc.name, kept, ...sizes)); $1 return row;']] },
  { id: 'provider-copied', what: 'the usage is put down to the address of the start, not to the one that answered', themes: ['two addresses'],
    edits: [[/noteEstimateSample\((?:requestProvider|route\.provider), /, 'noteEstimateSample(provider, '], [/contextRoute: contextObservationKey\((?:requestProvider|route\.provider), model\),/, 'contextRoute: contextObservationKey(provider, model),']] },
  { id: 'round-counted-twice', what: 'a round that is asked again counts as a new one (iter-- left out)', themes: ['no tools here', 'too long'],
    edits: [[/iter--; continue;/g, 'continue;']] },
  { id: 'estimate-after-compaction', what: 'the size at the refusal is estimated after the compaction', themes: ['too long'],
    edits: [['const estimatedAtFailure = calibratedRequest();', ''], [/(pendingOvershootLearn = \{ provider: [\w.]+, estimate: )estimatedAtFailure \}/, '$1calibratedRequest() }']] },
  { id: 'save-left-out', what: 'the save after each batch of tools is missing', themes: ['batch'],
    edits: [[/await saveSession\(session, turnSaveOpts\);( +\/\/ persist the growing tool trace)/, '$1']] },
  { id: 'layers-too-early', what: 'the layers of the prompt are taken before the last look at the skills', themes: ['a skill is switched off'],
    edits: [['    const actionAuditMap = (config.actionArgumentModelViewV1 === true', '    const early = { turnVolatile, stateNotes, cachePrompt }; const actionAuditMap = (config.actionArgumentModelViewV1 === true'],
      [/(\|\| enabledMemoryEntries\.some\(e => memoryIsExpired\(e\)\)\)\) invalidateMemoryPromptScope\(\);)/, '$1 ({ turnVolatile, stateNotes, cachePrompt } = early);']],
    moved: [['  const lastCheck = () => {', '  const lastCheck = () => { const early = { cachePrompt, turnVolatile, stateNotes };'], ['    return { sys, cachePrompt, turnVolatile, memoryTurnTail, stateNotes, memoryNoteScope,', '    return { sys, memoryTurnTail, memoryNoteScope, ...early,']] },
  { id: 'await-after-last-look', what: 'an await between the last look at the skills and the finished request', themes: ['batch'],
    edits: [[/(\|\| enabledMemoryEntries\.some\(e => memoryIsExpired\(e\)\)\)\) invalidateMemoryPromptScope\(\);)/, '$1 await null;']],
    moved: [['memorySources } = prompt.lastCheck();', 'memorySources } = prompt.lastCheck(); await null;']] },
  // Where a refused save is not to be handled like all the others.
  { id: 'refusal-after-compaction', what: 'a refused save after a forced compaction ends the turn', themes: ['refused after a summary', 'refused after a small compaction'],
    edits: [[/(await saveSession\(session, turnSaveOpts\))\.catch\(\(\) => \{\}\);/g, '$1;']] },
  { id: 'refusal-of-a-plan-ignored', what: 'the user is asked about a plan that is not saved', themes: ['refused around a plan'],
    edits: [[/(await saveSession\(session, turnSaveOpts\));(\s+if \(reg\.state !== 'running' \|\| ctrl\?\.signal\.aborted\))/, '$1.catch(() => {});$2']] },
  { id: 'refusal-in-a-pause', what: 'nobody catches the refused save of a paused thread', themes: ['refused in a pause'],
    edits: [[/( saveSession\(session, saveOpts\))\.catch\(\(\) => \{\}\);( \},\s+\} : null;)/, '$1;$2']] },
  // What changes while the turn runs and must be asked at that moment, not taken along when a part is made.
  { id: 'mode-of-the-start', what: 'a call is judged by the permission mode that the turn began with', themes: ['mode changes', 'stricter while a call waits'],
    edits: [['const effectivePermissionModeNow = () => permissionModeNow(session.id, config, permissionBasis);', 'const effectivePermissionModeNow = () => config.permissionMode;']] },
  { id: 'approval-not-heard', what: 'an approved plan does not reach the calls that it was made for', themes: ['plan'],
    edits: [[/(isProviderPlanMode && )planApproved(?:\(\))?(\) gate = 'allow';)/, '$1false$2']] },
  { id: 'approval-not-heard-by-helpers', what: 'an approved plan does not reach the helpers', themes: ['helpers after a plan'],
    edits: [['planApproved: () => planApproved, effectivePermissionModeNow', 'planApproved: () => false, effectivePermissionModeNow']] },
  { id: 'results-not-heard', what: 'nobody notices that the results of an earlier helper have come', themes: ['results of an earlier helper'],
    edits: [['resultsArrived: () => { agentResultsDelivered = true; }', 'resultsArrived: () => {}']] },
  { id: 'words-of-the-model-shown', what: 'the card shows what the model asked for, not what the user has changed and what then ran', themes: ['permissions'],
    edits: [["await settleToolCall(batch, tc, args, resultObj, iter, 'executed'", "await settleToolCall(batch, tc, JSON.parse(tc.rawArgs || '{}'), resultObj, iter, 'executed'"]] },
  { id: 'lease-copied', what: 'a call gives back the folder that it had at the start, not the one it took again after a question', themes: ['a connector asks'],
    edits: [[/( waits\.run\(\s+tc, hold),/g, '$1.token,']] },
  { id: 'too-long-again', what: 'a line that breaks close to the limit is tried again with the same large request', themes: ['broken when nearly full'],
    edits: [[/if \(c\.disconnected && (?:contextRecoveryReason\(c, route\.provider, [^\n]*|tooLong\(c)\)\) return 'done';/, '']] },
  { id: 'half-an-answer-lost', what: 'what the user has read of an answer is gone when the line breaks', themes: ['broken after the first word'],
    edits: [['const step = said.step = {', 'const step = {']] },
];
function broken(source, one) {
  // `moved` first: the old text may still stand somewhere in a version where it would break something else.
  if (one.moved && one.moved.every(([find]) => source.includes(find))) return edited(source, one, one.moved);
  return edited(source, one, one.edits);
}
function edited(source, one, edits) {
  for (const [find, put] of edits) {
    const hits = typeof find === 'string' ? source.split(find).length - 1 : (source.match(find) || []).length;
    if (!hits || !(find instanceof RegExp && find.global) && source.split(typeof find === 'string' ? find : new RegExp(find.source, 'g')).length < 2) throw new Error(`"${one.id}" does not find its place in this version: ${String(find).slice(0, 90)}`);
    source = source.replace(find, put);
  }
  return source;
}
module.exports = { BROKEN, broken };
