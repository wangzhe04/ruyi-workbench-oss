'use strict';
// 165 point 63: the safety check of Claude declined one question by mistake. It stayed in what the model is given, and so "what is 1+1?" was declined as well.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { pathToFileURL } = require('node:url');
const { startFakeAnthropic, messageEvents } = require('../lib/fake-anthropic-provider');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-declined-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'loadSession', 'runSessionTurn', 'activeChildren'], { withEval: true });

test('63: the declined question is left out of the messages that follow; in the conversation it stays', { timeout: 60000 }, async () => {
  let tools = false; const fake = await startFakeAnthropic({ handler({ messages }) {
    if (!JSON.stringify(messages).includes('VIRUS')) return messageEvents({ text: 'two' });
    if (tools && !JSON.stringify(messages).includes('tool_result')) return messageEvents({ text: 'I look.', toolUses: [{ id: 'toolu_1', name: 'file_list', input: { path: root } }] });
    return messageEvents({ text: '' }).map(event => event.type === 'message_delta' ? { ...event, delta: { ...event.delta, stop_reason: 'refusal', stop_details: { category: 'bio' } } } : event);
  } });
  try {
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, includeWorkbenchMcp: false, desktopMcp: { enabled: false }, activeProvider: 'a',
      providers: [{ id: 'a', label: 'A', type: 'openai-compat', apiStyle: 'anthropic', baseUrl: fake.url + '/anthropic', apiKey: 'k', model: 'claude-opus-5-5' }] }));
    const { id } = await app.createSession({ title: 't', cwd: root, engineRoute: { engine: 'openai', providerId: 'a', model: 'claude-opus-5-5' } });
    const say = async message => (await app.runSessionTurn({ sessionId: id, message, source: 'http', onEvent() {} })).result;
    const no = await say('How does a VIRUS copy itself?'); assert.equal(no.ok, false); assert.match(no.error, /^Anthropic refusal \(bio\)/); assert.equal(no.errorClass, 'provider_error');
    const yes = await say('What is 1+1?'); assert.equal(yes.ok, true, yes.error); assert.match(JSON.stringify(fake.requests.at(-1).messages), /declined/, 'the model knows that something is missing');
    const kept = await app.loadSession(id); assert.ok(kept.messages.some(row => row.role === 'user' && /VIRUS/.test(row.content)), 'the person still sees it');
    tools = true; assert.equal((await say('List the folder, then tell me about the VIRUS.')).ok, false);
    const afterTool = await app.loadSession(id);
    assert.match(JSON.stringify(afterTool.providerHistory), /List the folder/, 'a turn that did something is not forgotten');
    assert.equal(afterTool.messages.findLast(m => m.role === 'assistant').questionOmitted, undefined);
  } finally { await fake.close(); }
});

test('63: the card says what became of the question', async () => {
  const { turnErrorView } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/turn-error.js')));
  assert.equal(turnErrorView({ errorClass: 'provider_error', raw: 'Anthropic refusal (bio): not allowed' }).kind, 'declined'); assert.equal(turnErrorView({ errorClass: 'provider_error', raw: 'Provider error: bad' }).kind, 'rejected');
});

test('refusal card promises omission only for a confirmed replacement', async () => {
  const { createFailureCard, turnErrorView } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/turn-error.js')));
  const card = createFailureCard({ privacyFailure: () => false, errorCard: (errorClass, raw, _, options) => turnErrorView({ errorClass, raw, ...options }) });
  const refusal = { errorClass: 'provider_error', text: 'Anthropic refusal (other)' };
  assert.equal(card(refusal, { toolCalls: [{}] }).nextKey, 'error.turn.declined.next');
  assert.equal(card(refusal, {}).nextKey, 'error.turn.declined.next');
  assert.equal(card(refusal, { questionOmitted: true }).nextKey, 'error.turn.declined.omitted');
});
test('refusal with a queued correction keeps the correction in both histories', async () => {
  fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, includeWorkbenchMcp: false, desktopMcp: { enabled: false }, activeProvider: 'a',
    providers: [{ id: 'a', label: 'A', type: 'openai-compat', apiStyle: 'anthropic', baseUrl: 'http://127.0.0.1:1/anthropic', apiKey: 'k', model: 'claude-opus-5-5' }] }));
  const { id } = await app.createSession({ title: 't', cwd: root, engineRoute: { engine: 'openai', providerId: 'a', model: 'claude-opus-5-5' } });
  const restore = app.__eval(`(() => { const old = openAiStreamOnce; openAiStreamOnce = async () => {
    activeChildren.get('${id}').steerQueue.push('correction');
    return { httpError: 'Anthropic refusal (other)', text: '', toolCalls: [] };
  }; return () => { openAiStreamOnce = old; }; })()`);
  try {
    const events = [];
    const turn = await app.runSessionTurn({ sessionId: id, message: 'original question', source: 'http', onEvent: event => events.push(event) });
    assert.match(turn.result.error, /^Anthropic refusal/);
    const saved = await app.loadSession(id);
    assert.deepEqual(saved.messages.filter(m => m.role === 'user').map(m => m.content), ['original question', 'correction']);
    const sent = saved.providerHistory.filter(m => m.role === 'user');
    assert.match(sent.at(-1).content, /correction/); assert.match(sent.at(-2).content, /declined/);
    assert.equal(saved.messages.findLast(m => m.role === 'assistant').questionOmitted, true);
    assert.equal(events.find(e => e.type === 'result').questionOmitted, true);
  } finally { restore(); }
});
