'use strict';
// The cost rows of the small requests (drafting a playbook or a memory, naming a thread, repairing JSON, the two checks).
// Six places wrote these rows, each with its own copy of the same lines; they now share one (3.5 删4). What is expected
// below was recorded from the six copies before they were merged: no usage reported, no row; nothing is estimated.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-aux-usage-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
const app = require('../lib/server-internals').loadServerInternals(['createSession', 'saveSession', 'loadSession', 'mutateConfig', 'readConfig', 'flushWorkbenchLogs',
  'draftPlaybookFromSession', 'draftMemoryFromSession', 'threadBriefOnce', 'repairNodeJsonViaProvider', 'recordMemoryProposalUsage', 'stewardCheckCall'], { withEval: true });
after(async () => { await app.flushWorkbenchLogs(); await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

const realCompletion = app.__eval('providerRawCompletion');
// No request leaves the process: every small call gets this reply.
app.__eval('providerRawCompletion = async () => globalThis.__auxReply;');
const reply = (usage, content) => { globalThis.__auxReply = { ok: true, content, model: 'm1', ...(usage === undefined ? {} : { usage }) }; };
const provider = { id: 'p1', type: 'openai-compat', label: 'P', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'k', model: 'm0', models: [{ id: 'm0' }], pricing: { inputPerM: 2, outputPerM: 8, cachedInputPerM: 1, currency: 'CNY' } };

async function rows() {
  await app.__eval('usageLedgerChain');
  const dir = app.__eval('paths.usage');
  if (!fs.existsSync(dir)) return [];
  const found = fs.readdirSync(dir).filter(name => name.endsWith('.jsonl')).flatMap(name => fs.readFileSync(path.join(dir, name), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)));
  fs.rmSync(dir, { recursive: true, force: true });
  return found;
}
async function thread() {
  const session = await app.createSession({ cwd: root }), at = new Date().toISOString();
  session.turnSeq = 3;
  session.messages = [{ role: 'user', content: 'tidy the figures', createdAt: at, turnSeq: 3 }, { role: 'assistant', content: 'done', createdAt: at, turnSeq: 3 }];
  await app.saveSession(session);
  return session;
}
const SITES = {
  'playbook-draft': { content: '{"id":"pb1","title":"t","desc":"d","inputs":[],"promptTemplate":"do it"}', run: session => app.draftPlaybookFromSession(session.id, {}) },
  'memory-draft': { content: '{"name":"n","description":"d","type":"lesson","body":"b"}', run: session => app.draftMemoryFromSession(session.id) },
  'thread-brief': { content: '{"title":"Figures","gist":"tidy"}', run: async session => app.threadBriefOnce({ config: await app.readConfig(), sessionId: session.id, message: 'tidy the figures', stage: 'settled' }, session.id, true, true) },
  'json-repair': { content: '{"a":1}', run: async session => app.repairNodeJsonViaProvider(provider, await app.readConfig(), session, { id: 'node-7' }, null, 'bad', 'parse error') },
  'memory-proposal-check': { content: '{}', run: async session => app.recordMemoryProposalUsage(globalThis.__auxReply, provider, session) },
  'steward-check': { content: '{"ok":true}', run: () => app.stewardCheckCall({ session: { turnSeq: 5 } }, 'steward-check', 'system words', async () => 'facts') },
};
const USAGES = {
  chat: { prompt_tokens: 1000, completion_tokens: 200, prompt_tokens_details: { cached_tokens: 400 } },
  responses: { input_tokens: 500, output_tokens: 50 },
  zero: { prompt_tokens: 0, completion_tokens: 0 },
  none: undefined,
};
const BOOKED = { chat: { inTok: 1000, outTok: 200, cachedInTok: 400, cost: 0.0032 }, responses: { inTok: 500, outTok: 50, cachedInTok: 0, cost: 0.0014 } };
const expected = (note, sessionId, usage) => [{ sessionId: note === 'steward-check' ? 'steward' : sessionId, engine: 'openai', provider: 'p1', model: 'm1', ...BOOKED[usage], currency: 'CNY', costTrusted: true, estimated: false,
  turnSeq: note === 'steward-check' ? 5 : 3, kind: 'aux', ...(note === 'json-repair' ? { agentKey: 'node-7' } : {}), note }];

test('each small request books the same row as before', async () => {
  await app.mutateConfig(config => Object.assign(config, { providers: [provider], activeProvider: 'p1', stewardProviderId: 'p1', stewardThreadBriefV1: true, stewardEnabledV1: false, schedulerEnabledV1: false,
    includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, externalMcpServers: [], desktopMcp: { enabled: false, autodetect: false } }));
  for (const [note, site] of Object.entries(SITES)) for (const [usage, value] of Object.entries(USAGES)) {
    const session = await thread();
    await rows();
    reply(value, site.content);
    await site.run(session);
    const got = (await rows()).filter(row => row.note === note).map(({ ts, ...row }) => ({ ...row, cost: Math.round(row.cost * 1e8) / 1e8 }));
    // A reply the site cannot read is asked for again: every request is its own row, all of them alike.
    assert.ok(BOOKED[usage] ? got.length >= 1 : got.length === 0, `${note} with usage "${usage}": ${got.length} rows`);
    for (const row of got) assert.deepEqual(row, expected(note, session.id, usage)[0], `${note} with usage "${usage}"`);
  }
});

test('a name is asked for again only where that can help, and a refused request costs what it has cost', async () => {
  const realFetch = global.fetch, stub = app.__eval('providerRawCompletion');
  app.__eval('THREAD_BRIEF_RETRY_BACKOFF_MS.fill(0); completion => { providerRawCompletion = completion; }')(realCompletion);
  try {
    const ask = async (status, body, apiStyle = 'chat') => {
      const session = await thread(), config = await app.readConfig();
      await rows();
      let requests = 0;
      global.fetch = async () => { requests += 1; return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }); };
      await app.threadBriefOnce({ config: { ...config, providers: [{ ...provider, apiStyle }] }, sessionId: session.id, message: 'tidy the figures', stage: 'settled' }, session.id, true, true);
      return [requests, (await rows()).map(row => [row.note, row.inTok, row.outTok])];
    };
    for (const [status, message] of [[402, '余额不足'], [401, 'invalid api key'], [404, 'no such model']]) assert.deepEqual(await ask(status, { error: { message } }), [1, []], String(status));
    for (const status of [503, 429]) assert.deepEqual(await ask(status, { error: { message: 'busy' } }), [3, []], String(status));
    assert.deepEqual(await ask(200, { type: 'message', stop_reason: 'refusal', content: [], usage: { input_tokens: 99, output_tokens: 3 } }, 'anthropic'), [1, [['thread-brief', 99, 3]]]);
    const quota = await ask(200, { status: 'failed', error: { code: 'insufficient_quota', message: 'denied' } }, 'responses');
    const filtered = await ask(200, { choices: [{ finish_reason: 'content_filter', message: { content: '' } }], usage: { prompt_tokens: 12, completion_tokens: 1 } });
    assert.deepEqual(quota, [1, []]);
    assert.deepEqual([
      await ask(200, { status: 'failed', error: { code: 'invalid_api_key', message: 'denied' } }, 'responses'),
      await ask(200, { type: 'error', error: { type: 'authentication_error', message: 'denied' } }, 'anthropic'),
    ], [[1, []], [1, []]]);
    assert.deepEqual(filtered, [1, [['thread-brief', 12, 1]]]);
    assert.deepEqual(await ask(200, { choices: [{ message: { content: '' } }], usage: { prompt_tokens: 40, completion_tokens: 9 } }), [3, Array(3).fill(['thread-brief', 40, 9])], 'nothing came back, and each time was paid for');
  } finally { global.fetch = realFetch; app.__eval('completion => { providerRawCompletion = completion; }')(stub); }
});

test('subagent estimates interrupted thinking without including it in the answer', async () => {
  const { messageEvents } = require('../lib/fake-anthropic-provider');
  const realFetch = global.fetch, run = app.__eval('runSubAgentCore');
  const restore = app.__eval(`(() => {
    const caps = getCapabilities, tools = collectBridgedTools;
    getCapabilities = async () => null;
    collectBridgedTools = async () => ({ tools: [], route: {} });
    return () => { getCapabilities = caps; collectBridgedTools = tools; };
  })()`);
  try {
    const parentSession = await thread(), config = await app.readConfig();
    await rows();
    const whole = messageEvents({ thinking: '字'.repeat(1500), usage: { input_tokens: 80, cache_read_input_tokens: 20, output_tokens: 1024 } });
    for (const complete of [false, true]) {
      const events = complete ? whole : whole.slice(0, -2);
      global.fetch = async () => new Response(events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''), { headers: { 'content-type': 'text/event-stream' } });
      const result = await run({ parentSession, provider: { ...provider, apiStyle: 'anthropic' }, config, task: 'summarize', toolTier: 'read',
        maxIters: 1, onEvent() {}, subagentId: 'sa_usage', depth: 1, ctrl: new AbortController() });
      assert.doesNotMatch(result.result || '', /字/);
      assert.deepEqual((await rows()).filter(r => r.kind === 'subagent').map(r => [r.inTok, r.cachedInTok, r.outTok, r.estimated]),
        [[100, 20, complete ? 1024 : 1000, !complete]]);
    }
  } finally { global.fetch = realFetch; restore(); }
});
