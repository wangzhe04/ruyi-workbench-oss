'use strict';
// 4.0: the one table of thinking levels (src/04ic-effort-levels.js) and everybody who reads it.
//   1 what each service has, model by model, as its documentation says; Low / High / Max where nobody knows
//   2 the page looks the levels up and settles a wish exactly as the server does, over the whole grid
//   3 what is sent: never a level the model does not have; one saved before for an unknown service goes out as it is
//   4 what the person sets for one model: kept clean in the settings, first in line, sent back and forth
//   5 the page gets the rules with the settings, nothing of it is stored; a refused level is told, and what is said about it
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-effort-levels-'));
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const app = require('../lib/server-internals').loadServerInternals(['EffortLevels', 'applyProviderReasoningEffort', 'normalizeConfig', 'defaultConfig', 'configForPage', 'maskProviders', 'unmaskSecrets',
  'rememberProviderRejections', 'providerWireProtocol', 'providerDroppedNotices', 'AGENT_CLI_ADAPTERS', 'AGENT_CLI_TYPES', 'resolveSummaryCallPolicy', 'runSubAgentCore', 'readConfig']);
const { EffortLevels: levels } = app;
const page = import('../../ruyi-workbench/app/public/js/thread-effort.js');
const at = (baseUrl, more = {}) => ({ id: 'p', baseUrl, ...more }), has = (provider, model) => { const { levels: names, standard } = levels.of(provider, model); return [names.join(' '), standard]; };
const FIVE = 'low medium high xhigh max', SEVEN = 'none minimal ' + FIVE;

const SAYS = [
  ['https://api.anthropic.com', '', [['claude-opus-5-6', FIVE, 'medium'], ['claude-opus-5-20260401', FIVE, 'high'], ['claude-sonnet-5-5', FIVE, 'high'], ['claude-sonnet-5-6', FIVE, 'medium'], ['claude-haiku-5-5', FIVE, 'medium'], ['claude-fable-5-2', FIVE, 'high'],
    ['claude-opus-4-8', FIVE, 'high'], ['claude-opus-4-6', 'low medium high max', 'high'], ['claude-sonnet-4-6', 'low medium high max', 'high'], ['claude-opus-4-5-20251101', 'low medium high', 'high'], ['claude-haiku-4-5', '', ''], ['claude-opus-4-20250514', '', ''], ['claude-3-7-sonnet-latest', '', ''], ['claude-next-9', FIVE, '']]],
  ['https://api.openai.com/v1', 'responses', [['gpt-6.3-astra', FIVE, 'medium'], ['gpt-6-luna', 'none ' + FIVE, 'medium'], ['gpt-6.1-sol', FIVE, 'medium'], ['gpt-6-sol', 'none ' + FIVE, 'medium'], ['gpt-5.6-sol', 'none ' + FIVE, 'medium'], ['gpt-5.5', 'none low medium high xhigh', 'medium'],
    ['gpt-5.4-mini', 'none low medium high xhigh', 'none'], ['gpt-5.1', 'none low medium high', 'none'], ['gpt-5', 'minimal low medium high', ''], ['gpt-4.1', '', ''], ['gpt-4o-mini', '', ''], ['gpt-5-chat-latest', '', ''], ['o4-mini', 'low medium high', '']]],
  ['https://api.openai.com/v1', 'chat', [['gpt-6.3-astra', 'low medium high xhigh', 'medium'], ['gpt-5.3-codex', 'low medium high xhigh', ''], ['gpt-5.5-pro', 'medium high xhigh', 'high'], ['ft:gpt-5.4:acme::1', 'none low medium high xhigh', 'none']]],
  // through a gateway in the way of Anthropic: the common names, and of them only what this Claude has
  ['https://relay.example', 'anthropic', [['claude-opus-5-6', 'low high max', ''], ['claude-opus-4-5', 'low high', ''], ['claude-haiku-4-5', '', ''], ['deepseek-v4', 'low high max', '']]],
  ['https://api.deepseek.com', 'chat', [['deepseek-v4-pro', 'low high max', 'high']]],
  ['https://api.deepseek.com/anthropic', 'anthropic', [['deepseek-v4-pro', 'none low high max', 'high']]],
  ['https://api.moonshot.cn/v1', 'chat', [['kimi-k3', 'low high max', 'max'], ['kimi-k3.1-pro', 'low high max', 'max'], ['kimi-k3.2-flash', FIVE, 'max'], ['kimi-k2.6', '', ''], ['moonshot-v1-8k', '', '']]],
  ['https://open.bigmodel.cn/api/paas/v4', 'chat', [['glm-5.4', 'low high max', 'max'], ['glm-5.2', SEVEN, 'max'], ['glm-5.1', '', ''], ['glm-5', '', ''], ['GLM-4.7', '', ''], ['glm-5v-turbo', '', '']]],
  ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'chat', [['qwen3.6-plus', '', ''], ['deepseek-v4', 'low high max', '']]],
  ['https://relay.example/v1', 'chat', [['claude-opus-5-6', 'low high max', ''], ['gpt-4o', 'low high max', ''], ['', 'low high max', '']]],
  ['http://127.0.0.1:11434/v1', 'chat', [['qwen3:8b', 'low high max', '']]],
  ['https://api.openai.com.evil.example/v1', 'chat', [['gpt-6-sol', 'low high max', '']]],
];
test('each service has the levels its documentation names; a service nobody knows has three', () => {
  for (const [url, apiStyle, models] of SAYS) for (const [model, names, standard] of models) assert.deepEqual(has(at(url, { apiStyle }), model), [names, standard], `${url} ${apiStyle} ${model}`);
  assert.deepEqual(has(at('https://api.anthropic.com', { apiStyle: 'anthropic', anthropicThinking: 'adaptive' }), 'claude-haiku-4-5'), ['low medium high', ''], 'thinking by a budget has levels while it is switched on');
  for (const provider of [null, {}, at('not an address')]) assert.deepEqual(has(provider, 'm'), ['low high max', '']);
});

test('the page looks up and settles like the server, for every service, model and wish', async () => {
  const { effortRow, settleEffort, EFFORT_ORDER } = await page; let cells = 0;
  assert.deepEqual([...EFFORT_ORDER], [...levels.ORDER]);
  const choices = [undefined, {}, { m: [] }, { m: ['low'] }, { m: ['none', 'medium', 'max'] }, { 'gpt-5.5': ['high'] }];
  for (const [url, apiStyle, models] of SAYS) for (const effortChoices of choices) {
    const provider = at(url, { apiStyle, effortChoices }), sent = JSON.parse(JSON.stringify(levels.rules(provider)));
    for (const model of [...models.map(one => one[0]), 'm', 'vendor/GPT-5.5', 'gpt-5.5']) {
      const here = effortRow(sent, model, effortChoices), there = levels.of(provider, model);
      assert.deepEqual([here.levels, here.standard, Boolean(here.own)], [[...there.levels], there.standard, Boolean(there.own)], `${url} ${model}`);
      for (const wish of ['', ...levels.ORDER, 'other', undefined]) { assert.equal(settleEffort(here, wish), levels.settle(there, wish), `${url} ${model} ${wish}`); cells += 1; }
    }
  }
  assert.ok(cells > 1500, String(cells));
});

test('a wish the model does not have goes to the nearest level, never to no thinking', () => {
  const deep = levels.of(at('https://api.deepseek.com', { apiStyle: 'responses' }), 'm'), old = levels.of(at('https://api.openai.com/v1', { apiStyle: 'responses' }), 'gpt-5.1');
  assert.deepEqual(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', ''].map(wish => levels.settle(deep, wish)), ['none', 'low', 'low', 'high', 'high', 'high', 'max', '']);
  assert.deepEqual(['minimal', 'xhigh', 'max'].map(wish => levels.settle(old, wish)), ['low', 'high', 'high']);
  assert.equal(levels.settle(levels.of(at('https://api.moonshot.cn/v1'), 'kimi-k2.6'), 'high'), '', 'a model without levels gets none');
  assert.equal(levels.settle(levels.of(at('https://relay.example/v1'), 'm'), 'medium'), 'medium', 'nobody knows that it is wrong');
});

test('what goes out is what the menus show, on all three protocols', () => {
  const send = (provider, model, style) => app.applyProviderReasoningEffort({ model }, provider, style);
  assert.equal(send(at('https://api.deepseek.com', { reasoningEffort: 'xhigh' }), 'deepseek-v4-pro', 'chat').reasoning_effort, 'high');
  assert.deepEqual(send(at('https://api.openai.com/v1', { reasoningEffort: 'minimal' }), 'gpt-6-sol', 'responses').reasoning, { effort: 'low' });
  assert.equal(send(at('https://api.openai.com/v1', { reasoningEffort: 'max' }), 'gpt-6.3-astra', 'chat').reasoning_effort, 'xhigh');
  assert.deepEqual(send(at('https://api.anthropic.com', { reasoningEffort: 'xhigh' }), 'claude-opus-4-6', 'anthropic').output_config, { effort: 'high' });
  assert.deepEqual(send(at('https://api.openai.com/v1', { reasoningEffort: 'high' }), 'gpt-4.1', 'chat'), { model: 'gpt-4.1' });
  assert.equal(send(at('https://relay.example/v1', { reasoningEffort: 'medium' }), 'm', 'chat').reasoning_effort, 'medium');
  assert.equal(send(at('https://relay.example/v1', { reasoningEffort: 'medium', effortChoices: { m: ['low', 'max'] } }), 'm', 'chat').reasoning_effort, 'low', 'the list of the person is closed');
  assert.deepEqual(send(at('https://relay.example/v1', { reasoningEffort: 'high', effortChoices: { m: [] } }), 'm', 'chat'), { model: 'm' });
});

test('through a gateway the page says what is sent: in the way of Anthropic, and for a model of OpenAI nobody is sure about', async () => {
  const { effortForThread } = await page;
  for (const [url, apiStyle, model, wish, out, says] of [['https://relay.example', 'anthropic', 'claude-haiku-4-5', 'high', undefined, ''], ['https://relay.example', 'anthropic', 'claude-opus-5-5', 'none', 'low', 'low'], ['https://relay.example', 'anthropic', 'claude-opus-4-5', 'max', 'high', 'high'],
    ['https://relay.example', 'anthropic', 'claude-opus-5-6', 'xhigh', 'xhigh', 'xhigh'], ['https://relay.example', 'anthropic', 'deepseek-v4', 'minimal', 'low', 'low'], ['https://api.openai.com/v1', 'chat', 'gpt-5.2-codex', 'xhigh', 'xhigh', 'xhigh']]) {
    const provider = at(url, { apiStyle, model, reasoningEffort: wish }), body = app.applyProviderReasoningEffort({ model, max_tokens: 32000 }, provider, apiStyle), seen = app.configForPage({ providers: [provider] });
    assert.equal(body.output_config?.effort ?? body.reasoning_effort, out, `${model} ${wish}`); assert.equal(effortForThread({}, { engine: 'openai', providerId: 'p' }, seen).current, says, `${model} ${wish}`);
  }
});

test('what the service refuses: the level when it speaks of it, in every way; never the level when it means something else', () => {
  const tries = (style, body, ...answers) => { const wire = app.providerWireProtocol({ apiStyle: style }), ctx = { dropped: [], url: 'https://says.example/v1', turn: 't', talk: 'c' }; let now = body; for (const said of answers) { now = wire.retryOn400(now, said, ctx); if (!now) break; } return { now, ctx }; };
  const anthropic = { model: 'claude-opus-4-5', messages: [], output_config: { effort: 'max' } }, chat = { model: 'm', messages: [], stream_options: {}, tools: [{ type: 'function', function: { name: 'a', parameters: {} } }], tool_choice: 'auto', reasoning_effort: 'high' };
  for (const said of ['This model does not support the effort parameter.', "This model does not support effort level 'max'. Supported levels: high, low, medium.", 'output_config.effort: invalid value']) {
    const { now, ctx } = tries('anthropic', anthropic, said); assert.equal(now?.output_config, undefined, said); assert.deepEqual(app.providerDroppedNotices(ctx.dropped, 'zh'), ['[思考档位 max 不可用，已用模型默认]'], said);
  }
  for (const said of ['thinking level high is not valid for this model', 'Unsupported value: reasoning_effort', "Invalid value: 'high'. Supported values are: 'low'."]) assert.equal(tries('chat', chat, said).now?.reasoning_effort, undefined, said);
  const other = "tool_choice 'auto' is not supported for this reasoning model", meant = tries('chat', chat, other); assert.equal(meant.now.reasoning_effort, 'high', 'a kind of model is no level'); assert.equal(meant.now.tool_choice, undefined);
  // It named the level, but the same words came again without it: the level was innocent. Nothing is noted, nobody is told.
  const twice = 'reasoning and tool_choice do not go together', { ctx } = tries('chat', chat, twice, twice);
  assert.deepEqual(app.providerDroppedNotices(ctx.dropped, 'zh'), []); assert.equal(Boolean(app.rememberProviderRejections('https://says.example/v1', 'm', ctx.dropped)), false);
});

test('the small calls aside (the name of a thread) send a level the model has as well, and never one above low', () => {
  const sent = (reasoningEffort, model, baseUrl = 'https://api.openai.com/v1', more) => { const { reasoning } = app.resolveSummaryCallPolicy(at(baseUrl, { reasoningEffort, ...more }), model, 'responses', 'aux'); return reasoning.mode === 'effort' ? reasoning.value : reasoning.mode; };
  assert.deepEqual([sent('minimal', 'gpt-6-sol'), sent('low', 'gpt-6-sol'), sent('low', 'gpt-4.1'), sent('high', 'gpt-6-sol')], ['low', 'low', 'omit', 'omit']);
  assert.deepEqual([sent('minimal', 'm', 'https://relay.example/v1'), sent('low', 'm', 'https://relay.example/v1', { effortChoices: { m: ['high', 'max'] } })], ['minimal', 'omit']);
});

test('a helper says in the language of the page that its level was refused', async () => {
  const http = require('node:http'), chunk = body => 'data: ' + JSON.stringify(body) + '\n\n';
  const server = http.createServer((req, res) => { let raw = ''; req.on('data', part => { raw += part; }); req.on('end', () => {
    if (JSON.parse(raw || '{}').reasoning_effort) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: 'Unsupported value: reasoning_effort' } })); }
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.end(chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Done.' } }] }) + chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n'); }); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  try {
    const config = await app.readConfig(), provider = at(`http://127.0.0.1:${server.address().port}/v1`, { name: 'fake', apiStyle: 'chat', apiKey: 'test-only', reasoningEffort: 'max' });
    for (const [locale, words] of [['en-US', "[Thinking level max is not available here. The model's default was used.]"], ['zh-CN', '[思考档位 max 不可用，已用模型默认]']]) {
      const notes = [], model = 'm-' + locale;
      const done = await app.runSubAgentCore({ parentSession: { id: 'sess_h', cwd: root }, provider, config: { ...config, desktopMcp: { enabled: false, autodetect: false }, locale }, model, task: 'Say done.', toolTier: 'read', maxIters: 3, onEvent: event => event.note && notes.push(event.note), subagentId: 'sub-1', depth: 1 });
      assert.equal(done.ok, true, JSON.stringify(done).slice(0, 300)); assert.deepEqual(notes.filter(note => /Thinking|思考档位/.test(note)), [words]);
    }
  } finally { server.closeAllConnections?.(); await new Promise(done => server.close(done)); }
});

test('the levels set for a model are kept clean, and an empty map leaves no trace', () => {
  const saved = effortChoices => app.normalizeConfig({ ...app.defaultConfig(), providers: [{ id: 'p', baseUrl: 'https://relay.example/v1', effortChoices }] }).config.providers[0];
  assert.deepEqual(saved({ ' m ': ['max', 'low', 'turbo', 'low'], none: [], bad: 'high' }).effortChoices, { m: ['low', 'max'], none: [] });
  for (const nothing of [undefined, null, {}, [], 'x', JSON.parse('{"__proto__":["low"]}')]) assert.ok(!Object.hasOwn(saved(nothing), 'effortChoices'), JSON.stringify(nothing));
});

test('the page gets the rules with the settings; they are not stored and the steward does not get them', () => {
  const config = app.normalizeConfig({ ...app.defaultConfig(), providers: [{ id: 'p', baseUrl: 'https://api.deepseek.com', apiKey: 'test-only', model: 'm' }] }).config, seen = app.configForPage(config);
  assert.ok(!JSON.stringify(seen).includes('test-only'));
  assert.deepEqual(seen.providers[0].effortRules.map(rule => rule.levels.join(' ')), ['low high max', 'low high max']);
  assert.deepEqual(Object.keys(seen.agentEffortRules), Object.keys(app.AGENT_CLI_TYPES));
  assert.equal(app.maskProviders(config).providers[0].effortRules, undefined);
  const back = app.normalizeConfig(app.unmaskSecrets(seen, config)).config;
  assert.ok(!('agentEffortRules' in back) && !('effortRules' in back.providers[0]) && !('effortRefused' in back.providers[0]));
});

test('a refused level is told to the page for that model, and is said by its name', async () => {
  const { effortForThread } = await page;
  const provider = at('https://refusing.example/v1', { apiStyle: 'chat', model: 'm', models: [] }), url = app.providerWireProtocol(provider).completionUrl(provider), dropped = [{ field: 'reasoning_effort', value: 'max' }];
  assert.equal(app.rememberProviderRejections(url, 'other', [{ field: 'tool_choice', value: 'auto' }]), false, 'nothing about thinking');
  assert.equal(app.rememberProviderRejections(url, 'm', dropped), true);
  const seen = app.configForPage({ providers: [provider] });
  assert.deepEqual(seen.providers[0].effortRefused, { m: ['max'] });
  const route = { engine: 'openai', providerId: 'p' }, choice = effort => { const { current, shown, refused } = effortForThread({ threadEffort: effort }, route, seen); return [current, shown, refused]; };
  assert.deepEqual([choice('max'), choice('high')], [['max', '', 'max'], ['high', 'high', '']]);
  // Found by trying, for a quarter of an hour: the menus do not say it as if the service had said it. Refused at a backup address: they do.
  app.rememberProviderRejections(url, 'guessed', [{ field: 'reasoning_effort', value: 'max', guess: true }]);
  const backup = { ...provider, id: 'q', baseUrl: 'https://first.example/v1', extraBaseUrls: ['https://refusing.example/v1'] };
  assert.deepEqual(app.configForPage({ providers: [provider, backup] }).providers.map(one => one.effortRefused), [{ m: ['max'] }, { m: ['max'] }]);
  assert.deepEqual([...app.providerDroppedNotices(dropped, 'zh'), ...app.providerDroppedNotices(dropped, 'en')], ['[思考档位 max 不可用，已用模型默认]', "[Thinking level max is not available here. The model's default was used.]"]);
});

test('Claude Code gets only a level its model has', async () => {
  const args = async (model, claudeThinkingEffort) => { const all = await app.AGENT_CLI_ADAPTERS.claude.buildArgs({ config: { ...app.defaultConfig(), includeWorkbenchMcp: false, model, claudeThinkingEffort }, session: { id: 's' }, basePrompt: 'x', attachments: [], interactive: false }), at = all.indexOf('--effort'); return at < 0 ? '' : all[at + 1]; };
  assert.deepEqual([await args('opus', 'xhigh'), await args('claude-opus-4-6', 'xhigh'), await args('claude-haiku-4-5', 'high'), await args('', '')], ['xhigh', 'high', '', '']);
  const { effortForThread } = await page, rules = { agentEffortRules: { claude: levels.CLI } };
  assert.equal(effortForThread({}, { engine: 'agent', agentCliType: 'claude', model: 'claude-opus-5-6' }, rules).shown, '', 'without a level the program goes by its own settings: nobody here knows which');
});
