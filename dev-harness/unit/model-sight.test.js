'use strict';
// ModelSight and picture retries, including full turns on all three protocols.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'ruyi-model-sight-')), data = path.join(root, 'data'), work = path.join(root, 'work');
fs.mkdirSync(data); fs.mkdirSync(work);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
const app = require('../lib/server-internals').loadServerInternals(['createSession', 'loadSession', 'saveSession', 'runSessionTurn', 'runSubAgentCore', 'readConfig', 'maskSecrets', 'sanitizeProvider', 'fetchOpenAiModels',
  'maybeOcrImageAttachment', 'activeOpenAiProvider', 'steerAttachments', 'getCapabilities', 'CONFIG_SCHEMA', 'runStewardTurn', 'drainSteerQueue', 'MediaImageHooks'], { withEval: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const png = path.join(work, 'plan.png'); fs.writeFileSync(png, PNG);

// The service. `refuse(body)` gives { status, message }, { status, page }, { stream: rows }, { cut } or nothing; `answer(body)` a text or a call of a tool.
const service = { requests: [], refuse: () => null, answer: () => 'I answer.', models: [] };
const pictures = body => JSON.stringify(body).split(PNG.toString('base64').slice(0, 40)).length - 1;
const TALKS = {
  '/chat/completions': out => [...(out.tool ? [{ choices: [{ index: 0, delta: { role: 'assistant', tool_calls: [{ index: 0, id: out.id, type: 'function', function: { name: out.tool, arguments: JSON.stringify(out.args) } }] } }] }] : [{ choices: [{ index: 0, delta: { role: 'assistant', content: out } }] }]),
    { choices: [{ index: 0, delta: {}, finish_reason: out.tool ? 'tool_calls' : 'stop' }] }, '[DONE]'],
  '/responses': out => [{ type: 'response.output_text.delta', delta: out }, { type: 'response.completed', response: { id: 'r1', status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: out }] }], usage: { input_tokens: 5, output_tokens: 2 } } }],
  '/messages': out => [{ type: 'message_start', message: { id: 'm1', role: 'assistant', content: [], usage: { input_tokens: 5, output_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: out } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' }],
};
const server = http.createServer((req, res) => {
  let raw = ''; req.on('data', piece => { raw += piece; }); req.on('end', () => {
    const json = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const at = req.url.split('?')[0];
    if (req.method === 'GET') return at.endsWith('/models') ? json(200, { object: 'list', data: service.models }) : json(404, {});
    if (at.endsWith('/api/show')) return json(200, (service.shown || {})[JSON.parse(raw).model] || {});
    const talk = Object.keys(TALKS).find(end => at.endsWith(end)); if (!talk) return json(404, {});
    const body = JSON.parse(raw), no = service.refuse(body);
    service.requests.push(body);
    if (no?.cut) return res.socket.destroy();
    if (no?.away) { res.writeHead(no.away, { location: no.to }); return res.end(); }
    if (no?.page) { res.writeHead(no.status, { 'content-type': 'text/html' }); return res.end(no.page); }
    if (no?.status) return json(no.status, no.body || { error: { message: no.message, type: 'invalid_request_error' } });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const row of no?.stream || TALKS[talk](service.answer(body))) res.write((row.type && talk === '/messages' ? 'event: ' + row.type + '\n' : '') + 'data: ' + (typeof row === 'string' ? row : JSON.stringify(row)) + '\n\n');
    res.end();
  });
});
let base = '';
before(async () => { await new Promise(done => server.listen(0, '127.0.0.1', done)); base = 'http://127.0.0.1:' + server.address().port + '/v1'; });
after(async () => { server.closeAllConnections(); await new Promise(done => server.close(done)); await app.__eval('flushWorkbenchLogs()'); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

// Who reads the words in a picture on this computer: Windows, as an invented tool.
const reads = []; let windows;
global.__sight = { client: name => (name === 'ai_computer_control__ocr_image' && windows ? { toolName: 'ocr_image', client: { callTool: async (tool, args) => { reads.push(args.path); return windows(args); } } } : null) };
app.__eval('bridgedToolClient = async (config, name) => __sight.client(name);');
beforeEach(() => { Object.assign(service, { refuse: () => null, answer: () => 'I answer.', models: [], shown: {} }); service.requests.length = 0; reads.length = 0; windows = () => ({ ok: true, text: 'ROOM 42' }); });

const DEEPSEEK = { status: 400, message: 'Failed to deserialize the JSON body into the target type: messages[1]: unknown variant `image_url`, expected `text` at line 1 column 24210' };
const blind = why => body => (pictures(body) ? why : null);
function settings(more = {}, rest = {}) {
  const provider = { id: 'own', label: 'Own', type: 'openai-compat', baseUrl: base, apiKey: 'test-key', model: 'house-model-7', models: ['house-model-7'], ...more };
  const config = { configSchema: app.CONFIG_SCHEMA, privacyModeV1: 'off', defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }], includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false,
    desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], killPortOnStart: false, permissionMode: 'bypass', stewardEnabledV1: true, providers: [provider], activeProvider: 'own', ...rest };
  app.__eval('invalidateConfigReads()'); fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
  return provider;
}
const paste = () => ({ id: 'file_plan', name: 'plan.png', path: png, size: PNG.length, kind: 'image' });
async function say(session, message = 'What is on this plan?', attachments = [paste()]) {
  const events = [], sent = service.requests.length;
  for (const file of attachments) await app.maybeOcrImageAttachment(file, session.id);   // what the upload does
  const turn = await app.runSessionTurn({ sessionId: session.id, message, cwd: work, source: 'http', attachments, onEvent: event => events.push(event) });
  await app.__eval('configMutateChain.then(() => configWriteChain)');   // settings() replaces the fixture file between turns
  const asked = service.requests.slice(sent).filter(body => JSON.stringify(body).includes(message.slice(0, 12)) && (body.stream || body.messages?.length > 1));
  return { turn, events, asked, session: await app.loadSession(session.id) };
}
const lastAnswer = session => session.messages.filter(m => m.role === 'assistant').at(-1).content;
const thread = () => app.createSession({ title: 'plan', cwd: work });

const sight = app.__eval('ModelSight');
const imageRow = () => ({ role: 'user', content: [{ type: 'text', text: 'Look.' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG.toString('base64') } }] });
function trial(model, count = 1, extra = {}) {
  const raw = { id: 'own', type: 'openai-compat', baseUrl: 'https://fixture.invalid/v1', model, ...extra };
  const service = sight.see(raw), history = Array.from({ length: count }, imageRow), url = () => raw.baseUrl + '/chat/completions';
  const send = app.__eval('ModelSightHooks').sending({ service, model, history: () => history, url });
  return { raw, service, history, send, url };
}

test('an off setting survives model selection, old settings, and a stale save from another window', async () => {
  const { normalizeConfig, providersAsGiven } = app.__eval('({ normalizeConfig, providersAsGiven })');
  const { rebaseProvidersDraft } = await import('../../ruyi-workbench/app/public/js/util.js');
  for (const configSchema of [undefined, 14, app.CONFIG_SCHEMA]) {
    const raw = { id: 'own', model: 'gpt-4o', baseUrl: 'https://fixture.invalid/v1', vision: false };
    const { config } = normalizeConfig({ configSchema, providers: [raw], activeProvider: 'own' });
    const provider = app.activeOpenAiProvider(config);
    assert.equal(provider.vision, false);
    assert.equal(sight.see(provider, 'other-model').vision, false);
    const stale = app.maskSecrets({ providers: [{ ...raw, vision: true }] }).providers[0];
    const saved = providersAsGiven([{ ...stale, label: 'Edited' }], config)[0];
    assert.equal(saved.vision, false);
    const draft = { ...stale }; delete draft.vision;
    const latest = app.maskSecrets(config).providers;
    const merged = rebaseProvidersDraft([stale], [draft], latest);
    assert.equal(sight.see(providersAsGiven(merged.providers, config)[0]).vision, false, 'saving a rebased Automatic draft respects Disabled');
    assert.equal(providersAsGiven([{ id: raw.id, model: 'replacement' }], config)[0].vision, false);
    const inferred = sight.see({ ...raw, vision: undefined });
    assert.equal(sight.see(providersAsGiven([inferred], config)[0]).vision, false);
    const fresh = app.maskSecrets(config).providers[0]; delete fresh.vision;
    assert.equal(sight.see(providersAsGiven([fresh], config)[0]).visionBy, 'name');
  }
});

test('turns already in flight cannot dispatch pictures after a second window disables them', async () => {
  const run = app.__eval(`async (service, messages) => {
    const saved = lastGoodConfig, wire = providerWireProtocol(service), headers = wire.requestHeaders(service);
    const url = wire.completionUrl(service), body = wire.encodeMessages({model: service.model, messages, stream: true, hasTools: true});
    try {
      lastGoodConfig = {providers:[{id: service.id, vision: false}]};
      return await providerModelPostOnce({url, headers, body});
    } finally { lastGoodConfig = saved; }
  }`);
  const original = global.fetch, sent = [];
  global.fetch = async (_, init) => { sent.push(init.body); return { ok: true }; };
  try {
    for (const apiStyle of ['chat', 'responses', 'anthropic']) {
      const { service, history } = trial('in-flight', 1, { apiStyle });
      await assert.rejects(run(service, history), { code: 'privacy.policy_changed' });
      if (apiStyle === 'anthropic') await assert.rejects(run(service, [
        { role: 'assistant', tool_calls: [{ id: 'read', type: 'function', function: { name: 'file_read', arguments: '{}' } }] },
        { role: 'tool', tool_call_id: 'read', content: imageRow().content },
      ]), { code: 'privacy.policy_changed' });
      await run(service, [{ role: 'user', content: 'text' }]);
    }
    assert.equal(sent.length, 3);
    assert.equal(pictures(sent), 0);
  } finally { global.fetch = original; }
});

test('no picture retry after output, even on the attempt with only the latest picture', async () => {
  for (const partial of [{ text: 'part' }, { reasoning: 'thought' }, { toolCalls: [{ id: 'started' }] }]) {
    const { history, send } = trial('partial-1', 2), sent = [];
    history[0].meta = { pictureRecipient: 'delivered' };
    const result = await send(async () => {
      sent.push(pictures(history));
      return sent.length === 1 ? { httpError: 'HTTP 400: too many images' } : { httpError: 'stream error', ...partial };
    });
    assert.deepEqual(sent, [2, 1]);
    assert.equal(result.httpError, 'stream error');
    assert.equal(pictures(history), 2);
  }
});

test('a failed text retry proves nothing and keeps the original picture and the useful error', async () => {
  for (const fallback of [{ httpError: 'HTTP 400: bad input' }, { httpError: 'stream error', text: 'part' }, { text: '  ' }]) {
    const { raw, send, history, service } = trial('failed-text-' + String(fallback.text));
    const first = { httpError: 'HTTP 400: this model does not support images' };
    const result = await send(async () => pictures(history) ? first : fallback);
    assert.equal(pictures(history), 1);
    assert.equal(service.vision, true);
    assert.equal(sight.see(raw).visionBy, 'unknown');
    assert.equal(result, fallback.text?.trim() ? fallback : first);
  }
});

test('ending the turn while a text retry is pending restores the picture', async () => {
  const { send, history, raw, service } = trial('stopped');
  await send(async () => pictures(history) ? { httpError: 'HTTP 400: images not supported' } : { httpError: 'HTTP 503: busy' });
  assert.equal(pictures(history), 0);
  send.restore();
  assert.equal(pictures(history), 1);
  assert.equal(service.vision, true);
  assert.equal(sight.see(raw).visionBy, 'unknown');
});

test('one ordinary image refused for a specific reason does not disable the model', async () => {
  for (const [n, message] of ['The image is not accepted: it may contain unsafe content', 'Image content is not supported in tool messages',
    'This image is not supported. Please upload a smaller image.', 'Image not supported. Please resize the file.',
    'Image input is not supported when tools are used', 'Unsupported content type: image/webp', 'Unsupported image input for tools',
    'Image generation is not supported', '不支持传入网络图片地址', '不支持超过3张图片'].entries()) {
    const { send, history, raw } = trial('specific-' + n);
    const result = await send(async () => pictures(history) ? { httpError: 'HTTP 400: ' + message } : { text: 'ok' });
    assert.equal(sight.see(raw).vision, true, message);
    assert.doesNotMatch(result.dropped[0].value, /看不了图/, message);
  }
});

test('new evidence from the service supersedes an old refusal, including replies in flight', () => {
  const { raw, url } = trial('list-updated');
  sight.noteRefused(url(), raw.model, true, ['image/png']);
  assert.equal(sight.see(raw).visionBy, 'refused');
  sight.noteList(raw, raw.model, true);
  assert.equal(sight.see(raw).visionBy, 'service');
  const next = trial('accepted-in-flight');
  sight.noteRefused(next.url(), next.raw.model, true, ['image/png']);
  sight.noteTaken(next.service, next.url(), next.raw.model);
  assert.equal(sight.see(next.raw).visionBy, 'taken');
});

test('cached probes reflect the selected model and any new refusal', async () => {
  const { raw, url } = trial('cached-house'), config = { providers: [raw], activeProvider: raw.id };
  const reset = app.__eval(`(() => {
    const cache = _capCache, pending = _capInflight;
    _capCache = { at: Date.now(), value: { provider: { vision: true } } };
    return () => { _capCache = cache; _capInflight = pending; };
  })()`);
  try {
    assert.equal((await app.getCapabilities(config)).provider.visionBy, 'unknown');
    sight.noteRefused(url(), raw.model, true, ['image/png']);
    assert.equal((await app.getCapabilities(config)).provider.visionBy, 'refused');
    raw.model = 'gpt-4o';
    assert.equal((await app.getCapabilities(config)).provider.visionBy, 'name');
    app.__eval('_capInflight = Promise.resolve(_capCache.value); _capCache = null');
    raw.vision = false;
    assert.equal((await app.getCapabilities(config)).provider.vision, false);
  } finally { reset(); }
});

test('an error inside a successful HTTP reply is distinct from an empty answer', () => {
  const chat = app.__eval('providerWireProtocol("chat")');
  const rejected = { base_resp: { status_code: 2013, status_msg: 'unsupported content type image_url' }, choices: null };
  const stream = chat.createStreamDecoder({ onEvent() {}, markUsage() {} });
  stream.feed(rejected);
  assert.match(stream.finish().httpError || '', /unsupported content type image_url/);
  assert.match(chat.decodeCompletion(rejected).failureText, /unsupported content type image_url/);
  assert.equal(chat.decodeCompletion({ base_resp: { status_code: 0, status_msg: 'ok' } }).failureText, '');
});

test('provider text echoed on a successful fallback is scrubbed', async () => {
  const { send, history } = trial('echoed', 1, { apiKey: 'fixture-secret-value' });
  const result = await send(async () => pictures(history) ? { httpError: 'HTTP 400: {"message":"bad input for fixture-secret-value"}' } : { text: 'ok' });
  assert.doesNotMatch(result.dropped[0].value, /fixture-secret-value/);
});

test('a current model of a known family gets the picture, and nobody had to tick anything', async () => {
  settings({ model: 'gpt-4o', models: ['gpt-4o'] });
  const { asked, turn } = await say(await thread());
  assert.equal(turn.result.ok, true); assert.deepEqual([asked.length, pictures(asked[0])], [1, 1]); assert.deepEqual(reads, [], 'and nobody read the words for it: it is known to see');
});

test('a model that nobody knows gets the picture once, and that it was taken is remembered', async () => {
  settings();
  const { asked, turn } = await say(await thread());
  assert.equal(turn.result.ok, true); assert.deepEqual([asked.length, pictures(asked[0])], [1, 1]);
  assert.deepEqual([app.activeOpenAiProvider(await app.readConfig())].map(p => [p.vision, p.visionBy]), [[true, 'taken']]);
});

test('a service that refuses pictures: the same message goes out again with the words, on all three protocols', async () => {
  const no = { chat: DEEPSEEK, responses: { status: 400, message: 'Image inputs are not supported by this model.' }, anthropic: { status: 400, message: "messages.0.content.1: Input tag 'image' found using 'type' does not match any of the expected tags: 'text', 'tool_use', 'tool_result'" } };
  for (const apiStyle of ['chat', 'responses', 'anthropic']) {
    settings({ apiStyle, model: 'house-refuses-1' }); service.refuse = blind(no[apiStyle]); reads.length = 0;
    const { asked, turn, session } = await say(await thread());
    assert.equal(turn.result.ok, true, apiStyle + ': ' + turn.result.error);
    assert.deepEqual(asked.map(pictures), [1, 0], apiStyle + ': once with, once without'); assert.match(JSON.stringify(asked[1]), /ROOM 42/, apiStyle); assert.match(JSON.stringify(asked[1]), /text recognition of Windows/, 'who read them is said');
    const said = lastAnswer(session); assert.match(said, /I answer\./); assert.equal(said.match(/这个模型看不了图/g)?.length, 1, said); assert.match(said, /Windows/);
    assert.deepEqual([session.messages[0].attachments[0].ocrBy, session.messages[0].attachments[0].ocrText], ['windows', 'ROOM 42'], 'the record of the picture says it as well');
    // The next picture is not sent any more: the words are read at once, as for a model that is known not to see.
    const next = await say(session, 'And on this one?');
    assert.deepEqual(next.asked.map(pictures), [0], apiStyle); assert.doesNotMatch(lastAnswer(next.session), /看不了图/, 'said once');
  }
});

test('a service that answers with another address: the picture request names it, and so does the turn', async () => {
  settings({ model: 'gpt-4o' }); service.refuse = () => ({ away: 302, to: 'https://other.example/v1/chat/completions' });
  const { turn, session } = await say(await thread());
  assert.equal(turn.result.ok, false); assert.match(turn.result.error, /HTTP 302: provider\.redirected/);
  assert.match(turn.result.error, /other\.example/); assert.doesNotMatch(turn.result.error, /fetch failed/);
  assert.equal(turn.result.errorClass, 'provider_misconfigured');
  assert.equal(pictures(session.providerHistory), 1, 'and the picture stays in the conversation');
});

// A failed picture request must not block the next message.
const OTHER_WAYS = {
  'an error of the server without a reason': { model: 'house-way-500', no: { status: 500, message: 'Internal Server Error' }, sent: [1, 1, 0] },
  'not found, only text': { model: 'house-way-404', no: { status: 404, message: "Only 'text' content type is supported." } },
  'forbidden, said clearly': { model: 'house-way-403', no: { status: 403, message: 'This model does not support image input' }, clear: true },
  'an error in the stream without a code': { model: 'house-way-stream', no: { stream: [{ error: { message: 'Upstream request failed', type: 'upstream_error' } }] } },
  'the line is cut as soon as a picture comes': { model: 'house-way-cut', no: { cut: true }, sent: [1, 1, 0] },
  'a gateway behind whose gpt-4o stands a model for text': { model: 'gpt-4o', no: { status: 400, message: 'messages[1].content must be a string' } },
  'a picture that is too large for the way there': { model: 'house-way-413', no: { status: 413, page: '<html><head><title>413 Request Entity Too Large</title></head><body><hr>nginx</body></html>' }, words: '服务返回“HTTP 413: 413 Request Entity Too Large nginx”。]' },
  'too slow': { model: 'house-way-408', no: { status: 408, message: 'Request Timeout' }, sent: [1, 1, 0] },
  'a small model, for which the picture alone is too long': { model: 'house-way-long', no: { status: 400, body: { error: { code: 'context_length_exceeded', message: 'maximum context length is 4096 tokens. However, you requested 5000 tokens' } } } },
  'too large for the service': { model: 'house-way-5mb', no: { status: 400, message: 'The image exceeds the maximum size of 5 MB.' } },
  'a number that nobody expects': { model: 'house-way-501', no: { status: 501, message: 'Not implemented' } },
};
test('whatever the refusal looks like: the message is answered with the words of the picture, and so is the next one without a picture', async () => {
  for (const [way, { model, no, sent = [1, 0], clear, words = '' }] of Object.entries(OTHER_WAYS)) {
    settings({ model }); service.refuse = blind(no);
    const first = await say(await thread()); assert.equal(first.turn.result.ok, true, way + ': ' + first.turn.result.error);
    assert.deepEqual(first.asked.map(pictures), sent, way); assert.match(JSON.stringify(first.asked.at(-1)), /ROOM 42/, way);
    const said = lastAnswer(first.session); assert.match(said, /I answer\./, way); assert.match(said, clear ? /\[这个模型看不了图。图里的文字由Windows读出来/ : /\[服务没有接受带图的消息，这次是去掉图以后回答的。图里的文字由Windows读出来/, way); assert.ok(said.includes(words), said);
    const next = await say(first.session, 'Thanks, now only words please.', []); assert.equal(next.turn.result.ok, true, way + ', then only words: ' + next.turn.result.error);
    assert.deepEqual(next.asked.map(pictures), [0], way); assert.doesNotMatch(lastAnswer(next.session), /看不了图|没有接受/, way + ': said once');
  }
});

test('the same for a picture that a tool has read, in a thread and in a helper', async () => {
  for (const [model, no, sent] of [['house-tool-500', { status: 500, message: 'Internal Server Error' }, [0, 1, 1, 0]], ['gpt-4o', { status: 400, message: 'messages[3].content must be a string' }, [0, 1, 0]]]) {
    const provider = settings({ model }), config = await app.readConfig(), notes = []; service.refuse = blind(no);
    service.answer = body => (body.messages.some(m => m.role === 'tool') ? 'Read.' : { tool: 'file_read', id: 'call_h', args: { path: png } });
    const { turn, asked, session } = await say(await thread(), 'Read the picture in the folder.', []);
    assert.equal(turn.result.ok, true, model + ': ' + turn.result.error); assert.deepEqual(asked.map(pictures), sent); assert.match(JSON.stringify(asked.at(-1)), /image omitted: the service did not take it/); assert.match(lastAnswer(session), /没有接受带图的消息/);
    service.requests.length = 0;
    const help = await app.runSubAgentCore({ parentSession: { id: 'sess_h', cwd: work }, provider, config, model, task: 'Read the plan.', toolTier: 'read', maxIters: 6, onEvent: e => e.note && notes.push(e.note), subagentId: 'sub-1', depth: 1 });
    assert.equal(help.ok, true, help.error); assert.deepEqual(service.requests.map(pictures), sent); assert.equal(notes.filter(note => /没有接受带图的消息/.test(note)).length, 1);
  }
});

test('a helper whose service is busy after the refusal goes on from its last step, and the picture does not go out again', async () => {
  const model = 'house-helper-busy', provider = settings({ model }), config = await app.readConfig(); let busy = 0;
  service.refuse = body => (pictures(body) ? DEEPSEEK : body.messages.some(m => m.role === 'tool') && busy++ < 4 ? { status: 503, message: 'busy' } : null);
  service.answer = body => (body.messages.some(m => m.role === 'tool') ? 'Read.' : { tool: 'file_read', id: 'call_h', args: { path: png } });
  const help = await app.runSubAgentCore({ parentSession: { id: 'sess_h', cwd: work }, provider, config, model, task: 'Read the plan.', toolTier: 'read', maxIters: 6, onEvent: () => {}, subagentId: 'sub-1', depth: 1 });
  assert.equal(help.ok, true, help.error); assert.equal(service.requests.filter(body => pictures(body)).length, 1, JSON.stringify(service.requests.map(pictures)));
});

test('a service that is down for everybody: the picture is not blamed, it stays, and the first error is shown', async () => {
  settings({ model: 'house-down-1' }); let n = 0; service.refuse = body => (JSON.stringify(body).includes('What is on') ? { status: 503, message: 'busy ' + ++n } : null);
  const down = await say(await thread()); assert.equal(down.turn.result.ok, false); assert.match(down.turn.result.error, /HTTP 503/);
  assert.deepEqual(down.asked.map(pictures), [1, 1, 0, 1, 1], 'tried once without it'); assert.equal(pictures(down.session.providerHistory), 1); assert.doesNotMatch(lastAnswer(down.session), /没有接受|看不了图/);
  assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, 'unknown');
  // Busy once: simply asked again, with the picture.
  settings({ model: 'house-down-2' }); n = 0; service.refuse = body => (pictures(body) && !n++ ? { status: 503, message: 'busy' } : null);
  const busy = await say(await thread()); assert.equal(busy.turn.result.ok, true); assert.deepEqual(busy.asked.map(pictures), [1, 1]); assert.doesNotMatch(lastAnswer(busy.session), /没有接受|看不了图/);
  // And a key that is wrong, no money, too many requests have nothing to do with it.
  for (const [i, no] of [{ status: 401, message: 'Invalid API key' }, { status: 402, message: 'Payment Required' }, { status: 403, message: 'insufficient balance' }].entries()) {
    settings({ model: 'house-key-' + i }); service.refuse = body => (JSON.stringify(body).includes('What is on') ? no : null);
    const { turn, asked } = await say(await thread()); assert.equal(turn.result.ok, false); assert.deepEqual(asked.map(pictures), [1], no.message);
  }
});

test('it refuses this message whatever is in it: nothing is learned, the picture stays in the conversation, and the first error is shown', async () => {
  settings({ model: 'house-vague-2' }); let n = 0; service.refuse = body => (JSON.stringify(body).includes('What is on') ? { status: 400, message: 'No. ' + ++n } : null);
  const { turn, session, asked } = await say(await thread());
  assert.equal(turn.result.ok, false); assert.match(turn.result.error, /No\. 1/); assert.deepEqual(asked.map(pictures), [1, 0]); assert.doesNotMatch(lastAnswer(session), /看不了图|没有接受/);
  assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, 'unknown'); assert.equal(pictures(session.providerHistory), 1);
});

// A complaint about these pictures. The next picture goes out, and nobody is told that the model cannot see.
const more = n => Array.from({ length: n }, (_, i) => { const file = path.join(work, 'more' + i + '.png'); fs.writeFileSync(file, PNG); return { ...paste(), id: 'file_more' + i, name: 'more' + i + '.png', path: file }; });
test('a complaint about these pictures is not taken for one about the model', async () => {
  const webp = path.join(work, 'x.webp'); fs.writeFileSync(webp, Buffer.concat([Buffer.from('RIFF'), Buffer.from([52, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(48)])); const isWebp = body => JSON.stringify(body).includes('image/webp');
  const cases = [
    ['gpt-4o', 'four pictures, and it takes three', more(4), body => pictures(body) > 3, '不支持超过3张图片'],
    ['house-four-1', 'the same at a model that nobody knows', more(4), body => pictures(body) > 3, '不支持超过3张图片'],
    ['qwen-vl-max', 'a kind that it does not know', [{ ...paste(), name: 'x.webp', path: webp }], isWebp, '不支持 WebP 图片，请转换为 PNG 或 JPEG'],
    ['house-bmp-1', 'the same at a model that nobody knows', [{ ...paste(), name: 'x.webp', path: webp }], isWebp, '不支持 WebP 图片，请转换为 PNG 或 JPEG'],
    ['claude-opus-4-1', 'what the picture shows', [paste()], body => pictures(body), 'The image is not accepted: it may contain unsafe content', { apiStyle: 'anthropic' }],
    ['house-two-1', 'two pictures, and it takes one', more(2), body => pictures(body) > 1, 'At most 1 image(s) may be provided in one request.'],
    ['house-check-1', 'a check of the content', [paste()], body => pictures(body), '输入内容包含敏感信息，请修改后重试'],
    ['house-check-2', 'another one', [paste()], body => pictures(body), 'Input data may contain inappropriate content.'],
    ['house-size', 'a smaller file requested', [paste()], body => pictures(body), 'This image is not supported. Please upload a smaller image.'],
  ];
  for (const [model, what, files, no, message, rest] of cases) {
    settings({ model, ...rest }); service.refuse = body => (no(body) ? { status: 400, message } : null);
    const { turn, asked, session } = await say(await thread(), 'What is on these?', files), said = lastAnswer(session);
    assert.equal(turn.result.ok, true, what + ': ' + turn.result.error); assert.equal(pictures(asked.at(-1)) + Number(isWebp(asked.at(-1))), 0, what); assert.match(JSON.stringify(asked.at(-1)), /ROOM 42/, what);
    assert.doesNotMatch(said, /看不了图/, what); assert.match(said, /服务没有接受带图的消息/, what); assert.ok(said.includes('服务返回“' + message), what + ': ' + said);
    const now = app.activeOpenAiProvider(await app.readConfig()); assert.equal(now.vision, true, what); assert.notEqual(now.visionBy, 'refused', what);
    service.refuse = () => null; const next = await say(await thread()); assert.deepEqual(next.asked.map(pictures), [1], what + ', then an ordinary picture in a new thread'); assert.doesNotMatch(lastAnswer(next.session), /没有接受/, what);
  }
});

test('a complaint about the new picture leaves the picture of an earlier message in the conversation', async () => {
  const webp = path.join(work, 'later.webp'); fs.writeFileSync(webp, Buffer.concat([Buffer.from('RIFF'), Buffer.from([52, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(48)]));
  const isWebp = body => JSON.stringify(body).includes('image/webp');
  settings({ model: 'gpt-4o' });
  const first = await say(await thread()); assert.deepEqual(first.asked.map(pictures), [1]);
  service.refuse = body => (isWebp(body) ? { status: 400, message: '不支持 WebP 图片，请转换为 PNG 或 JPEG' } : null);
  const second = await say(first.session, 'And this one?', [{ ...paste(), id: 'file_later', name: 'later.webp', path: webp }]);
  assert.equal(second.turn.result.ok, true, second.turn.result.error); assert.deepEqual(second.asked.map(pictures), [1, 0, 0]);
  assert.equal(pictures(second.session.providerHistory), 1, 'the first picture is still in the conversation, with its pixels');
  service.refuse = () => null;
  const third = await say(second.session, 'What was on the first one again?', []);
  assert.deepEqual(third.asked.map(pictures), [1], 'and the next question sends it again');
});

test('a picture that was taken before says more than one refusal, also a clear one', async () => {
  settings({ model: 'house-took-1' }); await say(await thread()); service.refuse = blind({ status: 400, message: 'This model does not support image input' });
  const { turn, asked, session } = await say(await thread()); assert.equal(turn.result.ok, true); assert.deepEqual(asked.map(pictures), [1, 0]); assert.match(lastAnswer(session), /\[服务没有接受带图的消息/); assert.doesNotMatch(lastAnswer(session), /看不了图/);
  service.refuse = () => null; assert.deepEqual((await say(await thread())).asked.map(pictures), [1]);
});

test('a model that nobody knows and that gives no reason: after the second picture in a row no more are sent for a while', async () => {
  settings({ model: 'house-vague-1' }); service.refuse = blind({ status: 400, message: 'Bad Request' }); const known = async () => app.maskSecrets(await app.readConfig()).providers[0].visionNow;
  for (const [sent, by] of [[[1, 0], 'unknown'], [[1, 0], 'held'], [[0], 'held']]) {
    const { asked, turn } = await say(await thread()); assert.equal(turn.result.ok, true); assert.deepEqual([pictures(asked[0]), pictures(asked.at(-1))], [sent[0], 0]); assert.equal((await known()).by, by);
  }
  const real = Date.now; try { Date.now = () => real() + 16 * 60 * 1000; assert.deepEqual(await known(), { vision: true, by: 'unknown', model: 'house-vague-1' }, 'a quarter of an hour later it is tried again'); } finally { Date.now = real; }
  // A picture that it takes in between: the one before was the fault of that picture.
  settings({ model: 'house-vague-3' }); let bad = true; service.refuse = body => (pictures(body) && bad ? { status: 400, message: 'Bad Request' } : null);
  await say(await thread()); bad = false; await say(await thread()); bad = true; await say(await thread()); assert.equal((await known()).vision, true);
});

test('Automatic keeps pictures local when the service changes or the destination is unknown', async () => {
  const model = 'house-destination', own = settings({ model });
  let { session } = await say(await thread());
  session.providerHistory.push(imageRow());
  settings({}, { providers: [own, { ...own, id: 'other' }] });
  for (const [providerId, count] of [['other', 0], ['own', 1]]) {
    session.engineRoute = { engine: 'openai', providerId, model };
    await app.saveSession(session);
    const next = await say(session, 'Thank you for checking.', []);
    assert.deepEqual(next.asked.map(pictures), [count]);
    assert.equal(pictures(next.session.providerHistory), 2);
    assert.doesNotMatch(JSON.stringify(next.asked), /pictureRecipient/);
    session = next.session;
  }
});

test('Enabled respects the destination of a picture sent in Automatic', async () => {
  const { history, send, url, raw } = trial('house-recipient');
  send.pending.add(history[0]);
  await send(async () => { assert.equal(pictures(send.view(history, url())), 1); return { text: 'ok' }; });
  const enabled = app.__eval('ModelSightHooks').sending({ service: sight.see({ ...raw, id: 'other', vision: true }), model: raw.model, history: () => history, url });
  assert.equal(pictures(enabled.view(history, url())), 0);
  assert.equal(pictures(enabled.view(history, url(), true)), 0);
  assert.equal(pictures(send.view(history, url())), 1);
});

test('a rejected reasoning effort retries with the picture and leaves Automatic unchanged', async () => {
  const own = settings({ model: 'house-effort', vision: true, reasoningEffort: 'high' });
  service.refuse = body => body.reasoning_effort && { status: 400, message: 'reasoning_effort is only supported by certain models.' };
  const { asked, session } = await say(await thread());
  assert.deepEqual(asked.map(body => [pictures(body), body.reasoning_effort]), [[1, 'high'], [1, undefined]]);
  assert.equal(pictures(session.providerHistory), 1);
  assert.doesNotMatch(lastAnswer(session), /看不了图/);
  assert.equal(sight.see({ ...own, vision: undefined }).visionBy, 'unknown');
});

test('a local probe overriding a vision model name keeps the picture text in the first request', async () => {
  const model = 'gpt-4o', own = settings({ label: 'Ollama', model, baseUrl: base + '/probe/v1' });
  service.models = [{ id: model, input_modalities: ['text'] }];
  assert.equal(sight.see(own).visionBy, 'name');
  const { asked, session } = await say(await thread());
  assert.equal(sight.see(own).visionBy, 'service');
  assert.deepEqual(asked.map(pictures), [0]);
  assert.ok(JSON.stringify(asked[0]).includes('ROOM 42'), 'the request includes OCR text');
  assert.equal(reads.length, 1);
  assert.match(lastAnswer(session), /看不了图.*Windows/);
});

test('the current request uses the local probe and a backup uses its own refusal', async () => {
  const model = 'house-probe:7b';
  settings({ label: 'Ollama', model });
  service.models = [{ id: model }]; service.shown = { [model]: { capabilities: ['completion', 'tools'] } };
  assert.deepEqual((await say(await thread())).asked.map(pictures), [0]);
  const backup = base + '/backup/v1', other = 'house-spare';
  settings({ model: other, extraBaseUrls: [backup] });
  sight.noteRefused(backup + '/chat/completions', other, true, ['image/png']);
  let first = true;
  service.refuse = body => {
    if (first && pictures(body)) { first = false; return { status: 503, message: 'busy' }; }
  };
  try { assert.deepEqual((await say(await thread())).asked.map(pictures), [1, 0]); }
  finally { app.__eval('failoverStickyBase.delete("own")'); }
});

test('two queued pictures stay together on a one-picture service and the answer discloses the text retry', async () => {
  const model = 'gpt-4o', provider = sight.see(settings({ model })), session = await thread();
  const pending = new WeakSet(), steerQueue = more(2).map((file, i) => ({ text: 'Plan ' + i, attachments: [file] }));
  await app.drainSteerQueue({ vision: true, pendingPictures: pending, steerQueue }, session, () => {}, false);
  const history = session.providerHistory, counts = [], url = () => base + '/chat/completions';
  const send = app.__eval('ModelSightHooks').sending({ service: provider, model, session, pending, history: () => history, url });
  const result = await send(async () => {
    counts.push(pictures(send.view(history, url())));
    return counts.at(-1) > 1 ? { httpError: 'HTTP 400: at most one image' } : { text: 'ok' };
  });
  assert.deepEqual(counts, [2, 0]);
  assert.equal(history.filter(row => /ROOM 42/.test(row.content)).length, 2);
  assert.match(result.dropped[0].value, /去掉图/);
});

test('a model that sees and takes one picture at a time: the last one goes to it, also from thread to thread message and from tool to tool', async () => {
  settings({ model: 'gpt-4o' }); service.refuse = body => (pictures(body) > 1 ? { status: 400, message: 'At most 1 image(s) may be provided in one request.' } : null);
  let session = await thread();
  for (const [i, message] of ['What is on this one?', 'And what is on this one?', 'Then this one, please?'].entries()) {
    const said = await say(session, message); session = said.session; assert.equal(said.turn.result.ok, true); assert.deepEqual(said.asked.map(pictures), i ? [2, 1] : [1]); assert.doesNotMatch(lastAnswer(session), /没有接受|看不了图/);
  }
  const files = more(3); service.answer = body => { const done = body.messages.filter(m => m.role === 'tool').length; return done < 3 ? { tool: 'file_read', id: 'call_' + done, args: { path: files[done].path } } : 'All are read.'; };
  const tools = await say(await thread(), 'Read the three pictures in the folder.', []); assert.equal(tools.turn.result.ok, true); assert.deepEqual(tools.asked.map(pictures), [0, 1, 2, 1, 2, 1]); assert.match(lastAnswer(tools.session), /^All are read\.$/);
});

test('a picture from an earlier message that is refused: the conversation is not refused again with every message', async () => {
  settings({ model: 'gpt-4o' }); let session = (await say(await thread())).session; assert.equal(pictures(session.providerHistory), 1);
  service.refuse = blind({ status: 400, message: 'messages[1].content must be a string' });   // the gateway has another model behind the name now
  const first = await say(session, 'Now only words, please.', []); assert.deepEqual(first.asked.map(pictures), [1, 0]); assert.equal(first.turn.result.ok, true);
  assert.deepEqual((await say(first.session, 'And once more only words.', [])).asked.map(pictures), [0]);
  // A model that says clearly that it takes none gets them as text, and they come back with a model that sees.
  settings({ model: 'gpt-4o' }); service.refuse = () => null; session = (await say(await thread())).session;
  session.engineRoute = { engine: 'openai', providerId: 'own', model: 'house-clear-1' }; await app.saveSession(session); service.refuse = body => (body.model === 'house-clear-1' && pictures(body) ? DEEPSEEK : null);
  const clear = await say(session, 'Now only words, please.', []); assert.deepEqual(clear.asked.map(pictures), [1, 0]); assert.equal(pictures(clear.session.providerHistory), 1); assert.match(lastAnswer(clear.session), /看不了图/);
});

test('a service that drops the picture without a word: the words of it go along, as long as nobody knows that the model sees', async () => {
  settings({ model: 'house-drops-1' }); service.answer = body => (/ROOM 42/.test(JSON.stringify(body)) ? 'It says ROOM 42.' : 'I cannot see images.');
  for (const by of ['unknown', 'taken']) {
    assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, by);
    const { asked, session } = await say(await thread()); assert.deepEqual(asked.map(pictures), [1]); assert.match(lastAnswer(session), /It says ROOM 42/, by);
  }
  // Also where the upload has not read them, because another model was chosen then.
  const session = await thread(); await app.runSessionTurn({ sessionId: session.id, message: 'What is on this plan?', cwd: work, source: 'http', attachments: [paste()], onEvent() {} }); assert.match(lastAnswer(await app.loadSession(session.id)), /It says ROOM 42/);
});

test('an empty answer does not prove that a picture was taken', async () => {
  settings({ model: 'house-empty-1' }); service.answer = () => '';
  const { asked } = await say(await thread()); assert.equal(pictures(asked[0]), 1); assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, 'unknown');
});

test('a rejected picture reported inside a successful HTTP reply gets a text answer', async () => {
  const rejected = { base_resp: { status_code: 2013, status_msg: 'unsupported content type image_url' }, choices: null };
  for (const [i, reply] of [{ stream: [rejected, '[DONE]'] }, { status: 200, body: rejected }].entries()) {
    settings({ model: 'house-wrapped-' + i }); service.refuse = blind(reply);
    const { turn, asked } = await say(await thread());
    assert.equal(turn.result.ok, true);
    assert.deepEqual(asked.map(pictures), [1, 0]);
    assert.match(JSON.stringify(asked[1]), /ROOM 42/);
    assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, 'refused');
  }
});

test('a saved no covers pasted pictures, earlier pictures, tools and helpers', async () => {
  const old = { configSchema: 14 };
  settings({ model: 'gpt-4o', vision: true }, old);
  const first = await say(await thread());
  assert.deepEqual(first.asked.map(pictures), [1]);
  settings({ model: 'gpt-4o', vision: false }, old);
  const next = await say(first.session, 'Only words here.', []);
  assert.deepEqual(next.asked.map(pictures), [0]);
  assert.equal(pictures(next.session.providerHistory), 1, 'the old picture stays local');
  const pasteOnly = await say(await thread());
  assert.deepEqual(pasteOnly.asked.map(pictures), [0]);
  assert.match(JSON.stringify(pasteOnly.asked[0]), /ROOM 42/);
  service.requests.length = 0;
  service.answer = body => body.messages.some(m => m.role === 'tool') ? 'Read.' : { tool: 'file_read', id: 'call_h', args: { path: png } };
  const config = await app.readConfig(), provider = app.activeOpenAiProvider(config);
  const tools = await say(await thread(), 'Read plan.png in this folder.', []);
  assert.equal(tools.turn.result.ok, true);
  assert.deepEqual(tools.asked.map(pictures), [0, 0]);
  const help = await app.runSubAgentCore({ parentSession: { id: 'sess_h', cwd: work }, provider, config, model: 'qwen-vl-max', task: 'Read the plan.', toolTier: 'read', maxIters: 6, onEvent() {}, subagentId: 'sub-1', depth: 1 });
  assert.equal(help.ok, true, help.error);
  assert.equal(pictures(service.requests), 0);
  assert.equal((await app.readConfig()).providers[0].vision, false);
});

test('a refusal is remembered for the address that said it, not for the one that answered then', async () => {
  const provider = app.__eval('ModelSight').see({ id: 'own', baseUrl: base }, 'house-two-ways'), row = { role: 'user', content: [{ type: 'text', text: 'Look.' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG.toString('base64') } }] };
  let at = base + '/chat/completions', sent = 0;
  await app.__eval('ModelSightHooks').sending({ service: provider, model: 'house-two-ways', history: () => [row], url: () => at })(async () => { if (sent++) { at = 'http://backup.test/v1/chat/completions'; return { text: 'ok' }; } return { httpError: 'HTTP 400: this model does not support image input' }; });
  const see = baseUrl => app.__eval('ModelSight').see({ id: 'own', baseUrl }, 'house-two-ways').visionBy; assert.deepEqual([see(base), see('http://backup.test/v1')], ['refused', 'unknown']);
});

test('after a refusal the model goes by the rules for the desktop that need no eyes, and the conversation keeps none of them', async () => {
  for (const [name, older, expected] of [['ai_computer_control__ocr_find_text', false, true], ['file_read', false, false], ['ai_computer_control__ocr_find_text', true, true]]) {
    const model = 'house-desk-' + name + (older ? '-older' : ''), seen = app.__eval('ModelSight').see({ id: 'own', baseUrl: base }, model);
    const history = older ? [imageRow()] : [{ role: 'user', content: 'Go.' }, { role: 'user', content: [{ type: 'text', text: '[以下是工具 ai_computer_control__screenshot 返回的图像（来源与页码见工具结果）]' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG.toString('base64') } }] }];
    if (older) history[0].meta = { pictureRecipient: 'delivered' };   // a picture of an earlier message, and none of this one
    let sent = 0;
    const send = app.__eval('ModelSightHooks').sending({ service: seen, model, history: () => history, url: () => base, tools: () => [{ function: { name } }] });
    await send(async () => (sent++ ? { text: 'ok' } : { httpError: 'HTTP 400: Bad Request' }));
    assert.equal(/桌面操控\(文本路径\)/.test(send.view(history, base).at(-1).content), expected, name + (older ? ', with only an earlier picture' : ''));
    assert.doesNotMatch(JSON.stringify(history), /桌面操控/, name + ': the conversation keeps none of the rules of the turn');
  }
});

test('the answer belongs to the model, not to the service', async () => {
  const models = [{ id: 'house-text-1', label: 'a' }, { id: 'house-eyes-1', label: 'b' }];
  service.refuse = body => (body.model === 'house-text-1' && pictures(body) ? DEEPSEEK : null);
  settings({ model: 'house-text-1', models }); await say(await thread());
  assert.deepEqual((await say(await thread())).asked.map(pictures), [0]);
  settings({ model: 'house-eyes-1', models }); assert.deepEqual((await say(await thread())).asked.map(pictures), [1], 'the other one of the same service');
  settings({ model: 'house-text-1', models, baseUrl: base.replace('/v1', '/other/v1') }); assert.deepEqual((await say(await thread())).asked.map(pictures), [1, 0], 'the same name at another address is another model');
});

test('what a person chose stays, whatever Ruyi would find', async () => {
  settings({ model: 'gpt-4o', vision: false }); const off = await say(await thread());
  assert.deepEqual(off.asked.map(pictures), [0]); assert.deepEqual(reads, [png]); assert.match(JSON.stringify(off.asked[0]), /ROOM 42/);
  settings({ model: 'glm-4.6', vision: true }); assert.deepEqual((await say(await thread())).asked.map(pictures), [1], 'a yes, although the name says text only');
  // An explicit yes survives a clear refusal.
  settings({ model: 'house-chosen-1', vision: true }); service.refuse = blind(DEEPSEEK);
  const refused = await say(await thread()); assert.equal(refused.turn.result.ok, true); assert.deepEqual(refused.asked.map(pictures), [1, 0]);
  const config = await app.readConfig(), own = app.activeOpenAiProvider(config); assert.deepEqual([config.providers[0].vision, own.vision, own.visionBy], [true, true, 'person']);
  assert.deepEqual((await say(await thread())).asked.map(pictures), [1, 0], 'as long as it is a yes');
  settings({ model: 'house-chosen-1' }); assert.deepEqual((await say(await thread())).asked.map(pictures), [0], 'left to Ruyi, it is known');
  // Without a clear word the yes counts more: nothing is taken out, and the person sees the error, as before.
  settings({ model: 'house-chosen-2', vision: true }); service.refuse = blind({ status: 400, message: 'messages[1].content must be a string' }); const vague = await say(await thread());
  assert.deepEqual(vague.asked.map(body => [body.model, pictures(body)]), [['house-chosen-2', 1]]);
  assert.equal(vague.turn.result.ok, false); assert.match(vague.turn.result.error, /must be a string/);
});

test('automatic stays automatic when the inferred answer or the settings card is saved', async () => {
  for (const vision of [undefined, false, true]) {
    settings({ model: 'gpt-4o', vision });
    const config = await app.readConfig(), seen = app.activeOpenAiProvider(config);
    const [shown] = app.maskSecrets(config).providers;
    assert.equal(seen.vision, vision !== false);
    assert.deepEqual(shown.visionNow, { vision: vision !== false, by: vision === undefined ? 'name' : 'person', model: 'gpt-4o' });
    for (const copy of [seen, shown]) {
      const saved = app.sanitizeProvider(copy);
      assert.equal(saved.vision, vision);
      assert.equal(saved.visionBy, undefined);
      assert.equal(saved.visionNow, undefined);
    }
    assert.equal(config.providers[0].vision, vision);
  }
});

test('the list of models of the service decides before the name does, also after a restart', async () => {
  service.models = [{ id: 'gpt-4o', architecture: { input_modalities: ['text'] } }, { id: 'glm-4.6', supports_image_in: true }, { id: 'house-listed-1', capabilities: { vision: false } }, { id: 'house-silent-1' }];
  const own = settings({ models: service.models.map(m => m.id) }); await app.fetchOpenAiModels(own, 30000);   // a loaded computer answers a list slowly: the test is about the list, not the clock
  const seen = () => service.models.map(({ id }) => { const { vision, visionBy } = app.__eval('ModelSight').see(own, id); return [vision, visionBy]; }), expected = [[false, 'service'], [true, 'service'], [false, 'service'], [true, 'unknown']];
  assert.deepEqual(seen(), expected);
  await app.__eval('modelSightStore.write(modelSightStore.readSync())'); const file = path.join(data, 'model-sight.json'), kept = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(kept, /gpt|glm|house|127\.0\.0\.1|key/, 'neither the address nor the model stands in it');
  app.__eval('modelSightStore.invalidate()'); assert.deepEqual(seen(), expected, 'read from the file again');
  settings({ model: 'house-listed-1' }); assert.deepEqual((await say(await thread())).asked.map(pictures), [0]);
  // Ollama tells it for each model.
  const local = { ...own, id: 'ollama', label: 'Ollama' }; service.models = [{ id: 'eyes:7b' }, { id: 'words:7b' }]; service.shown = { 'eyes:7b': { capabilities: ['completion', 'vision'] }, 'words:7b': { capabilities: ['completion', 'tools'] } };
  await app.fetchOpenAiModels(local, 30000); assert.deepEqual(['eyes:7b', 'words:7b'].map(id => app.__eval('ModelSight').see(local, id).vision), [true, false]);
});

test('pictures from tools: the model reads a picture file, the service refuses, and the turn goes on without any more of them', async () => {
  settings({ model: 'house-tools-1' }); service.refuse = blind(DEEPSEEK);
  const files = ['one.png', 'two.png'].map(name => { const file = path.join(work, name); fs.writeFileSync(file, PNG); return file; });
  service.answer = body => { const done = body.messages.filter(m => m.role === 'tool').length; return done < 2 ? { tool: 'file_read', id: 'call_' + done, args: { path: files[done] } } : 'Both are read.'; };
  const { turn, asked, session } = await say(await thread(), 'Read the two pictures in the folder.', []);
  assert.equal(turn.result.ok, true, turn.result.error); assert.deepEqual(asked.map(pictures), [0, 1, 0, 0]);
  assert.match(JSON.stringify(asked[2]), /image omitted: the model has no vision/); assert.match(JSON.stringify(asked[3].messages.at(-1)), /model has no vision/);
  assert.equal(lastAnswer(session).match(/看不了图/g).length, 1, 'one line for the turn'); assert.match(lastAnswer(session), /Both are read\./);
});

test('a helper: its own model decides, the picture is refused once, and it finishes', async () => {
  const provider = settings({ model: 'gpt-4o' }), config = await app.readConfig(); service.refuse = blind(DEEPSEEK);
  service.answer = body => (body.messages.some(m => m.role === 'tool') ? 'Read.' : { tool: 'file_read', id: 'call_h', args: { path: png } });
  const notes = [], help = () => app.runSubAgentCore({ parentSession: { id: 'sess_h', cwd: work }, provider, config, model: 'house-helper-1', task: 'Read the plan.', toolTier: 'read', maxIters: 6, onEvent: e => e.note && notes.push(e.note), subagentId: 'sub-1', depth: 1 });
  const first = await help(); assert.equal(first.ok, true, first.error); assert.deepEqual(service.requests.map(pictures), [0, 1, 0]); assert.equal(notes.filter(note => /看不了图/.test(note)).length, 1);
  service.requests.length = 0; assert.equal((await help()).ok, true); assert.deepEqual(service.requests.map(pictures), [0, 0]);
});

test('the service is busy when the message goes out the second time: it is asked again, and the line still comes', async () => {
  settings({ model: 'house-busy-1' }); let without = 0;
  service.refuse = body => (pictures(body) ? DEEPSEEK : JSON.stringify(body).includes('What is on') && !without++ ? { status: 503, message: 'busy' } : null);
  const { turn, asked, session } = await say(await thread());
  assert.equal(turn.result.ok, true); assert.deepEqual(asked.map(pictures), [1, 0, 0]); assert.match(lastAnswer(session), /看不了图/); assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, 'refused');
});

test('Stop while the words are being read ends the turn', async () => {
  settings({ model: 'gpt-4.1' }); service.refuse = blind(DEEPSEEK); const session = await thread();
  windows = () => { app.__eval('requestSessionExecutionStop')(session.id, app.__eval('sessionExecutionSnapshot')(session.id), 'stopped'); return new Promise(() => {}); };
  const { turn, asked } = await say(session);
  assert.equal(turn.result.stopped ?? turn.result.aborted, true, JSON.stringify(turn.result)); assert.deepEqual(asked.map(pictures), [1]);
  assert.equal(pictures((await app.loadSession(session.id)).providerHistory), 1, 'the picture is still in the conversation, and the next message tries it again');
});

test('Stop during OCR of a queued message keeps the attachment and ignores late text', { timeout: 60000 }, async () => {   // only so that a broken program fails here instead of hanging
  settings({ vision: false });
  const session = await thread(), ctrl = new AbortController(), file = paste();
  const reg = { vision: false, signal: ctrl.signal, steerQueue: [{ text: 'Look here', attachments: [file] }, 'Next'] };
  let finish;
  windows = () => new Promise(done => { finish = done; ctrl.abort(); });
  await app.__eval('drainSteerQueue')(reg, session, () => {});
  finish({ ok: true, text: 'too late' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(session.messages.slice(-2).map(m => m.content), ['Look here', 'Next']);
  assert.equal(session.messages.at(-2).attachments?.[0]?.id, file.id);
  assert.equal(file.ocrText, undefined);
  assert.equal(pictures(session.providerHistory), 0);
});

test('nobody can read the words: the line says that the model does not know what is on the picture', async () => {
  settings({ model: 'house-none-1' }, { locale: 'en-US' }); service.refuse = blind(DEEPSEEK); windows = null;
  const { asked, session } = await say(await thread());
  assert.match(lastAnswer(session), /\[This model cannot look at pictures\. No text could be read from the picture\.\]/); assert.match(JSON.stringify(asked.at(-1)), /you have not seen it/);
});

test('families by name: the ones that look, the ones that do not, and names that only resemble one', () => {
  const sight = app.__eval('ModelSight'), sees = name => sight.family(name)?.sees;
  const look = `gpt-4o gpt-4o-mini-2024-07-18 chatgpt-4o-latest gpt-4.1-nano gpt-4-turbo gpt-4-turbo-2024-04-09 gpt-4-1106-vision-preview gpt-5 gpt-5.2-pro gpt-5.1-codex-max gpt-6.3-astra o1 o1-pro o3 o3-pro-2025-06-10 o4-mini openai/gpt-5-mini
    claude-3-haiku-20240307 claude-3.5-sonnet claude-3-7-sonnet-latest claude-sonnet-4-5-20250929 claude-opus-5 claude-haiku-4.5 claude-4.5-sonnet anthropic/claude-opus-4.1 us.anthropic.claude-sonnet-4-5-20250929-v1:0 anthropic.claude-3-haiku-20240307-v1:0 claude-sonnet-4@20250514
    gemini-1.5-pro gemini-2.5-flash-lite gemini-3-pro-preview gemini-3.1-pro models/gemini-2.5-pro gemini-flash-latest gemma-3-27b-it gemma3:12b gemma3 gemma4:31b
    qwen-vl-max qwen2.5vl:7b qwen2-vl-7b-instruct Qwen/Qwen2.5-VL-72B-Instruct Pro/Qwen/Qwen2.5-VL-7B-Instruct qwen3-vl-235b-a22b-instruct qwen3-vl:8b qwen3-omni-flash qwen3.5-plus qwen3.5-397b-a17b qvq-max accounts/fireworks/models/qwen2p5-vl-32b-instruct
    deepseek-vl2 deepseek-ocr glm-4v-plus glm-4.5v glm-4.6v-flash glm-4.1v-thinking-flash kimi-k2.5 kimi-latest moonshot-v1-32k-vision-preview doubao-seed-1-6-251015 doubao-seed-1.8 doubao-1-5-vision-pro-32k-250115
    llama-4-maverick llama4:scout llama-3.2-11b-vision-instruct llama3.2-vision:11b pixtral-large-latest mistral-small-2506 mistral-small3.1:24b mistral-medium-latest grok-4 grok-4.1-fast grok-2-vision-1212 amazon.nova-lite-v1:0 llava:13b llava-llama3 bakllava minicpm-v:8b minicpm-o-2.6 internvl3-78b step-1o-vision-32k hunyuan-turbos-vision phi-3.5-vision-instruct phi-4-multimodal-instruct mimo-v2-omni granite3.2-vision`;
  const not = `gpt-3.5-turbo gpt-35-turbo gpt-4 gpt-4-0613 gpt-4-32k gpt-4-0125-preview gpt-4-turbo-preview gpt-oss-120b openai/gpt-oss:20b o1-mini o1-preview o3-mini-2025-01-31 gpt-4o-audio-preview gpt-4o-mini-tts gpt-4o-transcribe text-embedding-3-large whisper-large-v3 omni-moderation-latest
    claude-2.1 claude-instant-1.2 gemini-2.5-flash-preview-tts gemma-3-1b-it gemma3:270m qwen3:8b qwen3-max qwen3-coder-plus qwen3-235b-a22b qwen3-next-80b-a3b-instruct qwen2.5-72b-instruct qwen2.5-coder:7b qwq-32b qwen3-asr-flash deepseek-v3 deepseek-v3.2-exp deepseek-ai/DeepSeek-R1 deepseek-coder
    glm-4.6 glm-4.5-air glm-4-flash glm-4-0520 glm-5 kimi-k2-0905-preview kimi-k2-thinking moonshot-v1-128k doubao-1-5-pro-32k-250115 doubao-pro-32k MiniMax-M2 minimax-m2.1 meta-llama/Llama-3.3-70B-Instruct llama3.1:8b llama3 llama-v3p1-8b-instruct llama3.2 llama-3.2-3b-instruct mixtral-8x7b-instruct mistral mistral:7b open-mistral-7b codestral-latest grok-3-mini grok-code-fast-1 amazon.nova-micro-v1:0`;
  for (const name of look.split(/\s+/)) assert.equal(sees(name), true, name);
  for (const name of not.split(/\s+/)) assert.equal(sees(name), false, name);
  // Not guessed at: these are asked once.
  for (const name of `my-gpt-4o gpt-4ok gpt-40 gpt-5.3-codex-spark gpt-4o-search-preview o10 o3x claude claude-code-router claudette-3 gemini gemini-pro-1.0 geminiana-2.5 gemma-30b qwen-plus qwen-turbo qwen3.7-max deepseek-chat deepseek-reasoner deepseek-v4 glm-5.2 glm-50 kimi-k20 kimi-k3 ep-20250601-abcde
    revision-1 supervision envision-2 televisions glm-4-no-vision non-vision-7b vl2d llama-guard-3-8b llama-30b mistral-nemo grok-40 nova house-model-7 default auto`.split(/\s+/).concat('', null)) assert.equal(sees(name), undefined, String(name));
  assert.ok(sight.FAMILIES.every(row => row.why && /^\d{4}-\d\d-\d\d$/.test(row.on) && Object.isFrozen(row)), 'every line says why and since when');
});

test('what services say when they take no pictures, and what they say about one picture', () => {
  const { refuses } = app.__eval('ModelSight');
  for (const said of [DEEPSEEK.message, 'Invalid content type. image_url is only supported by certain models.', 'Image inputs are not supported by this model.', 'image input is not supported - hint: if this is unexpected, you may need to provide the mmproj', 'Model does not support images. Please use a model that does.',
    'The model is not a VLM (Vision Language Model). Please use text-only prompts.', 'At most 0 image(s) may be provided in one request.', 'No endpoints found that support image input', 'Image input is not enabled for this model', 'image input unsupported', 'Unsupported content type: image_url', "'claude-2.1' does not support image input.", 'This model does not currently support vision', 'some-model is not a multimodal model',
    "invalid value: `image_url`, supported values are: `text`", "messages.0.content.1: Input tag 'image' found using 'type' does not match any of the expected tags: 'text'", 'Multimodal input is not supported', '该模型不支持图片输入', '当前模型暂不支持图像理解', '模型未开通视觉能力', '多模态输入不支持', '不支持多模态']) assert.equal(refuses(said), true, said);
  for (const said of ['Could not process image', 'The image exceeds the maximum size of 5 MB.', 'Unsupported image format. We support png and jpeg.', 'This model does not support image formats other than png.', 'does not support images larger than 8000 pixels', 'Image type image/tiff is not supported', 'Image URLs are not supported, use base64', 'does not support animated images', "You uploaded an unsupported image. Please make sure your image has of one the following formats: ['png', 'jpeg']", '不支持该图片格式', '不支持图片的大小', '该图片不支持',
    'This model does not support tools', 'messages[2].content must be a string', 'Bad Request', 'Invalid API key', 'The provision is not supported', 'maximum context length is 8192 tokens', '']) assert.equal(refuses(said), false, said);
});

test('what a list of models says about one of them', () => {
  const { listed } = app.__eval('ModelSight');
  for (const [entry, says] of [[{ architecture: { input_modalities: ['text', 'image'] } }, true], [{ architecture: { modality: 'text+image->text' } }, true], [{ architecture: { modality: 'text->text+image' } }, false], [{ input_modalities: ['text'] }, false], [{ modalities: { input: ['text', 'image'], output: ['text'] } }, true],
    [{ supports_image_in: false }, false], [{ capabilities: { vision: true } }, true], [{ capabilities: { image_input: { supported: true } } }, true], [{ capabilities: { image_input: { supported: false } } }, false], [{ capabilities: { supports: { vision: true } } }, true], [{ capabilities: ['completion', 'vision'] }, true], [{ capabilities: ['completion', 'tools'] }, false],
    [{ type: 'vlm' }, true], [{ id: 'x', object: 'model', owned_by: 'y' }, undefined], [{ capabilities: ['chat'] }, undefined], [{ capabilities: {} }, undefined], [{ input_modalities: [] }, undefined], [{ modalities: ['text', 'audio'] }, undefined], [null, undefined], ['x', undefined]]) assert.equal(listed(entry), says, JSON.stringify(entry));
});

test('a picture for the steward: his model decides as well, and the words come in the same turn', async () => {
  settings({ model: 'house-steward-1' }, { agentAutoWake: false }); service.refuse = blind(DEEPSEEK); windows = () => ({ ok: true, text: 'ROOM 42 ' + 'x'.repeat(9000) });
  const run = () => app.runStewardTurn({ trigger: 'user', message: 'What is on this plan?', attachments: [paste()] });
  const first = await run(); assert.equal(first.ok, true, first.message);
  const asked = service.requests.filter(body => /What is on this plan/.test(JSON.stringify(body)) && body.tools?.length); assert.deepEqual(asked.slice(0, 2).map(pictures), [1, 0]); assert.match(JSON.stringify(asked[1]), /ROOM 42/); assert.match(JSON.stringify(asked[1]), /first 4000 of 9008 characters/);
  const session = await app.loadSession('steward'); assert.match(session.messages.filter(m => m.role === 'assistant').map(m => m.content).join('\n'), /这个模型看不了图/);
});

test('with protection on nothing changes: what is refused with the tick is refused without it, and nobody reads the words', async () => {
  const picture = { id: 'file_' + 'a'.repeat(16), name: 'plan.png', kind: 'image', sealed: true, protectedImage: { reference: 'https://ruyi.invalid/protected-image/' + 'e'.repeat(32) } }, seen = [];
  for (const vision of [true, undefined]) {
    settings({ model: 'house-private-1', apiKey: '', ...(vision ? { vision } : {}) }, { privacyModeV1: 'enhanced', privacyTechnicalV1: false, privacyRulesV1: [], credentialEncryptionV1: true });
    const session = await thread(), events = [];
    await app.runSessionTurn({ sessionId: session.id, message: 'Look at this.', cwd: work, source: 'http', attachments: [picture], onEvent: e => events.push(e) }).catch(() => {});
    seen.push([events.filter(e => e.type === 'error').map(e => e.error).join(), service.requests.length, reads.length]);
  }
  assert.deepEqual(seen, [['privacy.image_expired', 0, 0], ['privacy.image_expired', 0, 0]]);
});

test('pictures that protection has prepared for one request: refused, they are given back, and the model is told that it got none', async () => {
  const history = [{ role: 'user', content: 'Read it.' }, { role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' }], provider = app.__eval('ModelSight').see({ id: 'own', baseUrl: base }, 'house-prepared-1'); let held = 1, sent = 0;
  const send = app.__eval('ModelSightHooks').sending({ service: provider, model: 'house-prepared-1', history: () => history, media: { endpoint: () => (held ? 'x' : undefined), clear: async () => { held = 0; } }, url: () => base + '/chat/completions' });
  const answer = await send(async () => (sent++ ? { text: 'ok' } : { httpError: 'HTTP 400: this model does not support image input' }));
  assert.deepEqual([held, sent, provider.vision, history.at(-1).role], [0, 2, false, 'user']); assert.match(history.at(-1).content, /were not sent/);
  assert.match(answer.dropped[0].value, /去掉图/); assert.doesNotMatch(answer.dropped[0].value, /看不了图/, 'no evidence about the protected image type');
});

test('the picture was uploaded before anybody knew that the model gets none: the words are read when it is sent, and the answer says so, and why', async () => {
  for (const [more, why] of [[{ model: 'glm-4.5-air' }, /\[这个模型看不了图。/], [{ model: 'gpt-4o', vision: false }, /\[设置里关掉了给这家服务发图。/]]) {
    settings(more); const session = await thread(); service.requests.length = 0;
    const turn = await app.runSessionTurn({ sessionId: session.id, message: 'What is on this plan?', cwd: work, source: 'http', attachments: [paste()], onEvent() {} });
    const asked = service.requests.filter(body => /What is on this/.test(JSON.stringify(body)) && body.tools?.length), said = lastAnswer(await app.loadSession(session.id)); assert.equal(turn.result.ok, true);
    assert.deepEqual(asked.map(pictures), [0]); assert.match(JSON.stringify(asked[0]), /ROOM 42/); assert.match(said, why); assert.equal(said.match(/Windows读出来/g).length, 1);
  }
  // The same for a picture that comes while the turn runs.
  const row = { id: 'sess_steer', turnSeq: 1, messages: [], providerHistory: [] }; await app.drainSteerQueue({ vision: false, steerQueue: [{ text: 'And this one', attachments: [paste()] }] }, row, () => {}, true).catch(() => {});
  assert.match(row.providerHistory[0].content, /And this one[\s\S]*ROOM 42/);
});

test('a failed summary after a 413 permits one text retry and the next message', async () => {
  settings({ model: 'house-overflow' });
  const start = await say(await thread(), 'Start with words only.', []);
  let summaries = 0;
  service.refuse = body => {
    if (!body.stream) { summaries++; return { status: 503, message: 'busy' }; }
    if (pictures(body)) return { status: 413, message: 'too large' };
  };
  const next = await say(start.session);
  assert.ok(summaries > 0);
  assert.deepEqual(next.asked.filter(body => body.stream).map(pictures), [1, 0]);
  assert.equal(next.turn.result.ok, true);
  assert.match(lastAnswer(next.session), /去掉图/);
  assert.deepEqual((await say(next.session, 'Continue with text.', [])).asked.map(pictures), [0]);
});

test('a failed overflow fallback restores the picture and does not retry a busy service', async () => {
  const { history, send, service } = trial('house-overflow-busy', 1, { vision: true });
  history.unshift({ role: 'assistant', content: 'Ready.' });
  const counts = [], ask = () => send(async () => {
    counts.push(pictures(history));
    return { httpError: pictures(history) ? 'HTTP 413: too large' : 'HTTP 503: busy' };
  });
  assert.ok(send.retryOverflow(await ask()));
  assert.match((await ask()).httpError, /HTTP 413/);
  assert.deepEqual([counts, pictures(history), service.vision], [[1, 0], 1, true]);
});

test('a conversation that is too long: it is made shorter first, and only then the picture is left out; nothing is learned from that', async () => {
  const provider = app.__eval('ModelSight').see({ id: 'own', baseUrl: base }, 'house-long-1'), history = [{ role: 'user', content: 'Before.' }, { role: 'user', content: [{ type: 'text', text: 'Look.' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG.toString('base64') } }] }]; let sent = 0;
  const send = app.__eval('ModelSightHooks').sending({ service: provider, model: 'house-long-1', history: () => history, url: () => base + '/chat/completions' }), ask = () => send(async () => { sent++; return pictures(history) ? { httpError: 'HTTP 400: {"error":{"code":"context_length_exceeded","message":"shorten your request"}}' } : { text: 'ok' }; });
  assert.match((await ask()).httpError, /context_length/); assert.deepEqual([sent, provider.vision, pictures(history)], [1, true, 1], 'left to the turn');
  assert.equal((await ask()).text, 'ok'); assert.deepEqual([sent, provider.vision, pictures(history)], [3, false, 0]);
  assert.equal(app.__eval('ModelSight').see({ id: 'own', baseUrl: base }, 'house-long-1').visionBy, 'unknown');
});

test('a list of hundreds of models is written once, and a file that is held by another program stops nobody', async () => {
  const fsp = require('node:fs/promises'), rename = fsp.rename, file = path.join(data, 'model-sight.json'); let writes = 0;
  // A busy Windows file makes atomicWriteJson try the rename again: only the rename that took its place is the write.
  fsp.rename = async function (from, to) { const done = await rename.call(this, from, to); if (path.basename(String(to)) === 'model-sight.json') writes++; return done; };
  try {
    service.models = Array.from({ length: 400 }, (_, i) => ({ id: 'house-many-' + i, supports_image_in: i % 2 === 0 })); const own = settings({ model: 'house-many-1' });
    // The list is fetched patiently and the write is waited for as long: a list that gave up at 4 s left nothing to write.
    await app.fetchOpenAiModels(own, 30000); for (let i = 0; i < 1600 && !writes; i++) await new Promise(done => setTimeout(done, 20)); await new Promise(done => setTimeout(done, 100));
    assert.equal(writes, 1); assert.ok(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).models).length >= 400);
  } finally { fsp.rename = rename; }
  app.__eval('modelSightStore.invalidate()'); const read = fs.readFileSync;
  fs.readFileSync = (name, ...rest) => { if (path.basename(String(name)) === 'model-sight.json') throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return read(name, ...rest); };
  try {
    const active = app.activeOpenAiProvider(await app.readConfig());
    assert.equal(active.vision, true);
    sight.noteList(active, 'busy-test', true);
    await new Promise(resolve => setImmediate(resolve));
  } finally { fs.readFileSync = read; }
  assert.equal(app.activeOpenAiProvider(await app.readConfig()).vision, false, 'and it is read as soon as the file is free');
});

test('stills of a video are pictures too: a service that takes none gets the message without them', async () => {
  const { readRecording, sampleVideo } = app.MediaImageHooks, clip = path.join(work, 'clip.mp4'); fs.writeFileSync(clip, 'not a real video');
  Object.assign(app.MediaImageHooks, { readRecording: async (file, sid, config, signal, limit, consume) => consume(Buffer.from('not a real video')), sampleVideo: async () => ({ ok: true, content: 'Four stills.', images: [{ mimeType: 'image/png', data: PNG.toString('base64') }] }) });
  try {
    for (const [model, no] of [['house-video-1', DEEPSEEK], ['house-video-2', { status: 400, message: 'Bad Request' }]]) {
      settings({ model }); service.refuse = blind(no);
      const { turn, asked, session } = await say(await thread(), 'What happens in this clip?', [{ id: 'file_clip', name: 'clip.mp4', path: clip, size: 16, kind: 'video' }]);
      assert.equal(turn.result.ok, true, model + ': ' + turn.result.error); assert.ok(pictures(asked[0]) === 1 && pictures(asked.at(-1)) === 0, JSON.stringify(asked.map(pictures)));
      assert.match(JSON.stringify(asked.at(-1)), /stills were not sent/); assert.match(lastAnswer(session), no === DEEPSEEK ? /看不了图/ : /服务没有接受带图的消息，这次是去掉图以后回答的。服务返回“Bad Request”。\]/); assert.equal(app.activeOpenAiProvider(await app.readConfig()).vision, no !== DEEPSEEK);
    }
    settings({ model: 'house-video-3' }); service.refuse = () => null; assert.equal(pictures((await say(await thread(), 'What happens in this clip?', [{ id: 'file_clip', name: 'clip.mp4', path: clip, size: 16, kind: 'video' }])).asked[0]), 1, 'a model that takes them gets them');
  } finally { Object.assign(app.MediaImageHooks, { readRecording, sampleVideo }); }
});
