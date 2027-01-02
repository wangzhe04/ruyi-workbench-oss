'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { functionBlock, sliceBlock, bracedBlock } = require('../lib/source-slice');
const source = name => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', name + '.js'), 'utf8');
const cli = source('05-claude-engine');
const runtime = source('04-permission-runtime');
const history = sliceBlock(cli, 'const crossEngineGap =', 'const historyRecoveryInjected');
const prompt = sliceBlock(cli, 'const currentUserEnvelope =', '// cmd8191 防线②');
const retry = bracedBlock(cli, 'return runClaudeTurn(');
assert.ok(history && prompt && retry);

async function assemble(session, { message = 'continue', resume = true, missing = false } = {}) {
  const EventStreamHooks = {};
  const scope = {
    session, message, basePrompt: message, config: { autoResumeClaudeSessions: resume },
    slashCommand: message.startsWith('/'), memory: { turn: () => '', index: text => text, moved: () => false }, indexInjection: '', missing,
    agentCliRetired: () => false, CLAUDE_RECOVERY_HISTORY_CHARS: 24000, CLAUDE_RECOVERY_MESSAGE_CHARS: 4000,
    ObservationRecoveryHooks: { sealRuntimeText: async (_, text) => text },
    EventStreamHooks, sessionDeleteTombstones: new Set(), backgroundJobText: job => job.text,
    withBackgroundJobOperation: (_, work) => work({ read: () => session.jobs || [] }),
    attachments: [], cwd: '', downstreamEvent() {}, driverAuto: false, agentTeam: false, executionOwner: {},
    activeTraceId: '', workspaceTurnBaseline: null, messageMeta: {}, putIn: [],
  };
  const drain = bracedBlock(source('11-native-tools'), 'EventStreamHooks.drainAgentEnvelopesText =');
  const helpers = ['lastAssistantEngine', 'claudeProviderTailSince', 'buildClaudeRecoveryHistory'].map(name => functionBlock(runtime, name));
  return Function(...Object.keys(scope), [
    functionBlock(source('02-session-store'), 'conversationSpeaker'), ...helpers, drain + ';', 'const recoveryCopy = buildClaudeRecoveryHistory;', functionBlock(cli, 'recoveryAfterSummary'),
    'return (async function runClaudeTurn({ _recoveryHistoryOverride = null, _agentDeliveries = null, _resumeRecoveryAttempt = false }) {',
    history, prompt,
    'if (!missing || _resumeRecoveryAttempt) return promptNow();',
    "session.messages.push({ role: 'user', content: message }); session.claudeSessionId = null;",
    retry + ');', '})({});',
  ].join('\n'))(...Object.values(scope));
}

test('missing transcript retry carries the prepared helper report exactly once', async () => {
  const session = { id: 'thread', claudeSessionId: 'missing', messages: [], jobs: [{ id: 'J', kind: 'agent', text: 'REPORT' }] };
  const result = await assemble(session, { missing: true });
  assert.equal(result.match(/REPORT/g)?.length || 0, 1);
  assert.deepEqual(session.backgroundJobSeen, ['J']);
  assert.doesNotMatch(await assemble(session), /REPORT/);
});

const mixed = id => ({ id: 'thread', claudeSessionId: id, messages: [
  { role: 'user', content: 'ONLY USE GREEN' }, { role: 'assistant', source: 'claude-cli', content: 'Agreed' },
  { role: 'user', content: 'choose shape' }, { role: 'assistant', engine: 'openai', content: 'circle' },
] });

test('fresh Claude after a provider turn gets earlier instructions, native resume gets only the gap', async () => {
  assert.doesNotMatch(await assemble(mixed('valid')), /ONLY USE GREEN/);
  assert.match(await assemble(mixed('valid')), /circle/);
  assert.match(await assemble(mixed(null)), /ONLY USE GREEN/);
  assert.match(await assemble(mixed('disabled'), { resume: false }), /ONLY USE GREEN/);
});

test('rejected native resume restores all bounded pre-turn history without repeating the current message', async () => {
  const text = await assemble(mixed('missing'), { missing: true });
  assert.match(text, /ONLY USE GREEN/);
  assert.match(text, /circle/);
  assert.equal(text.match(/continue/g).length, 1);
});

test('slash commands keep the first token and leave the external summary for ordinary conversation', async () => {
  const session = { id: 's', messages: [], agentRecoverySummary: 'HISTORY' };
  assert.equal(await assemble(session, { message: '/help' }), '/help');
  assert.equal(await assemble(session, { message: '/compact' }), '/compact');
  assert.match(await assemble(session), /HISTORY/);
});

test('native compact with a pending external summary stops before turn admission', async () => {
  const admission = functionBlock(source('13bw-model-choice'), 'admit');
  const scope = { normalizeSessionEngineRoute: () => null, sessionModelRefusal: () => null,
    configForSessionEngineRoute: config => config, initialModelState: () => 'ready', modelChoiceOf: config => config.provider || 'claude-cli', settle() {} };
  const admit = Function(...Object.keys(scope), admission + '; return admit')(...Object.values(scope));
  const check = (message, summary, provider = null, native = null) => admit({ session: { agentRecoverySummary: summary, claudeSessionId: native }, body: { message }, config: { provider } });
  await assert.rejects(check('/compact', 'HISTORY'), { apiCode: 'claude.compact_after_summary', statusCode: 409 });
  await check('/compact', '');
  await check('/compact', 'HISTORY', {});
  await check('/help', 'HISTORY');
  // A message went to Claude Code since the summary and its CLI bound a native session, though the turn was stopped or failed:
  // that session begins with the summary, so the native /compact has something to compact.
  await check('/compact', 'HISTORY', null, 'native-session');
});

test('Stop during automatic compaction reaches the summary request without arming failure backoff', async () => {
  const ctrl = new AbortController(), session = { id: 's', messages: [{}] };
  let sent, failures = 0;
  const context = source('10-context-governance');
  const scope = {
    lastSessionContextTokens: () => 1000, agentConversationContextMeta: async () => ({ contextWindow: 1000 }),
    agentAutoCompactTrigger: () => ({ trigger: 900 }), agentAutoCompactBackingOff: () => false,
    noteAgentAutoCompactFailure: () => failures++, readConfig: async () => ({}), loadSession: async () => session,
    sessionModelRefusal: () => null, resolveCompactionProvider: () => ({ provider: {} }),
    compactHistoryFromSession: s => s.messages, PrivacyGateway: { withPolicy: (_, work) => work(), active: () => false },
    providerSummaryCall: async (_, rows, opts) => { sent = opts.signal; ctrl.abort(); return { ok: false, aborted: true }; },
  };
  const compact = Function(...Object.keys(scope), [
    functionBlock(context, 'runAgentExternalCompact'), functionBlock(source('05b-cli-turn-prep'), 'maybeAutoCompactAgentSession'),
    'return maybeAutoCompactAgentSession;',
  ].join('\n'))(...Object.values(scope));
  await compact(session, { compactProviderId: 'summary' }, {}, () => {}, ctrl.signal);
  assert.equal(sent, ctrl.signal);
  assert.equal(sent.aborted, true);
  assert.equal(failures, 0);
});
