'use strict';
// 165 point 72: a small local model, and a first message with 29,000 characters and the question at its end. The message was replaced by a summary, the
// request ended with an answer of the assistant, and the model never saw what was asked.
require('../lib/self-isolate-home');
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames } = require('../lib/fake-openai-provider');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-long-first-'));
Object.assign(process.env, { RUYI_HOME: root, WIN_CLAUDE_WORKBENCH_HOME: root, WCW_TEST_NO_NET_ANCHORS: '1' });
const { loadServerInternals } = require('../lib/server-internals');
const app = loadServerInternals(['createSession', 'runSessionTurn', 'CompactionPlan']);
const SUMMARY = '【目标】g\n【已确认的决定】d\n【未完成事项】o\n【当前执行状态】已完成：无；正在进行：无；阻塞：无；下一步：无\n【关键文件与上下文】f', QUESTION = 'WHICH OF THESE SHOPS SOLD MOST?', long = 'START OF THE LIST\n' + '第一家店今天卖了三十个苹果。'.repeat(2100) + '\n' + QUESTION;

test('72: after the summary the request still ends with what was asked', { timeout: 60000 }, async () => {
  const fake = await startFakeProvider({ handler: ({ messages }) => textFrames(JSON.stringify(messages).includes('【目标】') && !JSON.stringify(messages.at(-1)).includes(QUESTION) || /摘要/.test(String(messages[0]?.content)) && messages.length < 3 ? SUMMARY : 'answer') });
  try {
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ configSchema: 9, defaultWorkspace: root, includeWorkbenchMcp: false, desktopMcp: { enabled: false }, activeProvider: 'f',
      // The list alone costs about 19,600 tokens. Force compaction regardless of the system prompt and tools.
      providers: [{ id: 'f', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', contextWindow: 18000, models: [{ id: 'm', contextWindow: 18000 }] }] }));
    const { id } = await app.createSession({ title: 't', cwd: root, engineRoute: { engine: 'openai', providerId: 'f', model: 'm' } });
    const { result } = await app.runSessionTurn({ sessionId: id, message: long, source: 'http', onEvent() {} }); assert.equal(result.ok, true, result.error);
    const asked = fake.requests.filter(row => row.messages[0].role === 'system' && row.tools?.length).at(-1).messages, last = asked.at(-1);
    assert.ok(asked.length > 2 && JSON.stringify(asked).includes('【目标】'), 'it was compacted'); assert.equal(last.role, 'user'); assert.ok(last.content.includes(QUESTION), String(last.content).slice(-200)); assert.ok(last.content.includes('START OF THE LIST')); assert.ok(last.content.length < 12000);
  } finally { await fake.close(); }
});

test('72: a question that fits stays whole, and nothing is added where no question waits', () => {
  const plan = (history, more) => app.CompactionPlan.create({ history, provider: { id: 'f' }, model: 'm', config: {}, budgetOverride: 8000, ...more }).kept.map(row => row.content);
  assert.deepEqual(plan([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: 'c' }], { pendingInput: true }), ['c']);
  assert.deepEqual(plan([{ role: 'user', content: long }]), []); assert.equal(plan([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }, { role: 'user', content: long }], { pendingInput: true }).at(-1).endsWith(QUESTION), true);
});
