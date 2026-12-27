'use strict';
// 3.5: Ruyi knows by itself whether a model can look at pictures (04ib ModelSight, 13cc). Until now a person had to tick it for each
// service, so a picture that was pasted for a new model never reached it. Whole turns on the real server.js, against a service in
// this process that speaks all three protocols and can refuse pictures in the words of real ones.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const root = fs.mkdtempSync(path.join(path.resolve(os.tmpdir()), 'ruyi-model-sight-')), data = path.join(root, 'data'), work = path.join(root, 'work');
fs.mkdirSync(data); fs.mkdirSync(work);
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
const app = require('../lib/server-internals').loadServerInternals(['createSession', 'loadSession', 'saveSession', 'runSessionTurn', 'runSubAgentCore', 'readConfig', 'maskSecrets', 'sanitizeProvider', 'fetchOpenAiModels',
  'maybeOcrImageAttachment', 'activeOpenAiProvider', 'steerAttachments', 'getCapabilities', 'CONFIG_SCHEMA', 'runStewardTurn', 'drainSteerQueue', 'MediaImageHooks'], { withEval: true });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const png = path.join(work, 'plan.png'); fs.writeFileSync(png, PNG);

// The service. `refuse(body)` gives { status, message } or nothing; `answer(body)` a text or a call of a tool.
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
    if (no) return json(no.status, no.body || { error: { message: no.message, type: 'invalid_request_error' } });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const row of TALKS[talk](service.answer(body))) res.write((row.type && talk === '/messages' ? 'event: ' + row.type + '\n' : '') + 'data: ' + (typeof row === 'string' ? row : JSON.stringify(row)) + '\n\n');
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
  const asked = service.requests.slice(sent).filter(body => JSON.stringify(body).includes(message.slice(0, 12)) && (body.stream || body.messages?.length > 1));
  return { turn, events, asked, session: await app.loadSession(session.id) };
}
const lastAnswer = session => session.messages.filter(m => m.role === 'assistant').at(-1).content;
const thread = () => app.createSession({ title: 'plan', cwd: work });

test('a current model of a known family gets the picture, and nobody had to tick anything', async () => {
  settings({ model: 'gpt-4o', models: ['gpt-4o'] });
  const { asked, turn } = await say(await thread());
  assert.equal(turn.result.ok, true); assert.deepEqual([asked.length, pictures(asked[0])], [1, 1]); assert.deepEqual(reads, [], 'and nobody read the words for it');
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
    settings({ apiStyle }); service.refuse = blind(no[apiStyle]); reads.length = 0;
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

test('a service that says nothing about the reason: only an answer without the picture proves that the picture was it', async () => {
  settings({ model: 'house-vague-1' }); service.refuse = blind({ status: 400, message: 'Bad Request' });
  const first = await say(await thread());
  assert.equal(first.turn.result.ok, true); assert.equal(pictures(first.asked.at(-1)), 0); assert.match(lastAnswer(first.session), /看不了图/);
  assert.deepEqual((await say(first.session, 'And on this one?')).asked.map(pictures), [0], 'remembered');
  // It refuses this message whatever is in it: nothing is learned from that, and the picture stays in the conversation.
  settings({ model: 'house-vague-2' }); service.refuse = body => (JSON.stringify(body).includes('What is on') ? { status: 400, message: 'Bad Request' } : null);
  const second = await say(await thread());
  assert.equal(second.turn.result.ok, false); assert.doesNotMatch(lastAnswer(second.session), /看不了图/);
  assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, 'unknown'); assert.equal(pictures(second.session.providerHistory), 1);
});

test('a complaint about this one picture says nothing about the model: it is shown as before', async () => {
  settings({ model: 'house-large-1' }); service.refuse = blind({ status: 400, message: 'The image exceeds the maximum size of 5 MB.' });
  const { turn, asked } = await say(await thread());
  assert.equal(turn.result.ok, false); assert.match(turn.result.error, /5 MB/); assert.ok(asked.every(body => pictures(body) === 1)); assert.deepEqual(reads, []);
  assert.equal(app.activeOpenAiProvider(await app.readConfig()).visionBy, 'unknown');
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
  settings({ model: 'gpt-4o', visionOff: true }); const off = await say(await thread());
  assert.deepEqual(off.asked.map(pictures), [0]); assert.deepEqual(reads, [png]); assert.match(JSON.stringify(off.asked[0]), /ROOM 42/);
  settings({ model: 'glm-4.6', vision: true }); assert.deepEqual((await say(await thread())).asked.map(pictures), [1], 'a yes, although the name says text only');
  // A yes for a service with one model that cannot see: until now the turn failed. The message arrives, and the yes stays a yes.
  settings({ model: 'house-chosen-1', vision: true }); service.refuse = blind(DEEPSEEK);
  const refused = await say(await thread()); assert.equal(refused.turn.result.ok, true); assert.deepEqual(refused.asked.map(pictures), [1, 0]);
  const config = await app.readConfig(), own = app.activeOpenAiProvider(config); assert.deepEqual([config.providers[0].vision, own.vision, own.visionBy], [true, true, 'person']);
  assert.deepEqual((await say(await thread())).asked.map(pictures), [1, 0], 'as long as it is a yes');
  settings({ model: 'house-chosen-1' }); assert.deepEqual((await say(await thread())).asked.map(pictures), [0], 'left to Ruyi, it is known');
});

test('three states in the settings; a service of 3.4 without a tick becomes automatic, and an answer that was found is never stored as a choice', async () => {
  const clean = more => { const { vision, visionOff, visionBy, visionNow } = app.sanitizeProvider({ id: 'p', type: 'openai-compat', baseUrl: base, model: 'gpt-4o', ...more }); return [vision, visionOff, visionBy, visionNow]; };
  assert.deepEqual(clean({}), [false, undefined, undefined, undefined]); assert.deepEqual(clean({ vision: false }), [false, undefined, undefined, undefined]);
  assert.deepEqual(clean({ vision: true }), [true, undefined, undefined, undefined]); assert.deepEqual(clean({ vision: false, visionOff: true }), [false, true, undefined, undefined]);
  assert.deepEqual(clean({ vision: true, visionOff: true }), [true, undefined, undefined, undefined], 'a yes of an older Ruyi that does not know the no');
  for (const vision of [false, true]) {
    settings({ model: 'gpt-4o', vision }); const config = await app.readConfig(), seen = app.activeOpenAiProvider(config);
    assert.equal(seen.vision, true); assert.equal(app.sanitizeProvider(seen).vision, vision, 'the copy that is worked with, stored');
    const [shown] = app.maskSecrets(config).providers; assert.deepEqual(shown.visionNow, { vision: true, by: vision ? 'person' : 'name', model: 'gpt-4o' }); assert.equal(app.sanitizeProvider(shown).vision, vision);
    assert.equal(config.providers[0].vision, vision, 'the settings themselves are not touched');
  }
});

test('the list of models of the service decides before the name does, also after a restart', async () => {
  service.models = [{ id: 'gpt-4o', architecture: { input_modalities: ['text'] } }, { id: 'glm-4.6', supports_image_in: true }, { id: 'house-listed-1', capabilities: { vision: false } }, { id: 'house-silent-1' }];
  const own = settings({ models: service.models.map(m => m.id) }); await app.fetchOpenAiModels(own);
  const seen = () => service.models.map(({ id }) => { const { vision, visionBy } = app.__eval('ModelSight').see(own, id); return [vision, visionBy]; }), expected = [[false, 'service'], [true, 'service'], [false, 'service'], [true, 'unknown']];
  assert.deepEqual(seen(), expected);
  await app.__eval('modelSightStore.write(modelSightStore.readSync())'); const file = path.join(data, 'model-sight.json'), kept = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(kept, /gpt|glm|house|127\.0\.0\.1|key/, 'neither the address nor the model stands in it');
  app.__eval('modelSightStore.invalidate()'); assert.deepEqual(seen(), expected, 'read from the file again');
  settings({ model: 'house-listed-1' }); assert.deepEqual((await say(await thread())).asked.map(pictures), [0]);
  // Ollama tells it for each model.
  const local = { ...own, id: 'ollama', label: 'Ollama' }; service.models = [{ id: 'eyes:7b' }, { id: 'words:7b' }]; service.shown = { 'eyes:7b': { capabilities: ['completion', 'vision'] }, 'words:7b': { capabilities: ['completion', 'tools'] } };
  await app.fetchOpenAiModels(local); assert.deepEqual(['eyes:7b', 'words:7b'].map(id => app.__eval('ModelSight').see(local, id).vision), [true, false]);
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
  settings({ model: 'house-stop-1' }); service.refuse = blind(DEEPSEEK); const session = await thread();
  windows = () => { app.__eval('requestSessionExecutionStop')(session.id, app.__eval('sessionExecutionSnapshot')(session.id), 'stopped'); return new Promise(() => {}); };
  const { turn, asked } = await say(session);
  assert.equal(turn.result.stopped ?? turn.result.aborted, true, JSON.stringify(turn.result)); assert.deepEqual(asked.map(pictures), [1]);
});

test('nobody can read the words: the line says that the model does not know what is on the picture', async () => {
  settings({ model: 'house-none-1' }, { locale: 'en-US' }); service.refuse = blind(DEEPSEEK); windows = null;
  const { asked, session } = await say(await thread());
  assert.match(lastAnswer(session), /\[This model cannot look at pictures, and no words were read in the picture\. It does not know what the picture shows\.\]/); assert.match(JSON.stringify(asked.at(-1)), /you have not seen it/);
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
  assert.deepEqual([held, sent, provider.vision, history.at(-1).role], [0, 2, false, 'user']); assert.match(history.at(-1).content, /were not sent/); assert.match(answer.dropped[0].value, /图没有给它/);
});

test('the picture was uploaded before anybody knew that the model takes none: the words are read when it is sent, and the answer says so', async () => {
  settings({ model: 'house-late-1', visionOff: true }); const session = await thread();
  const turn = await app.runSessionTurn({ sessionId: session.id, message: 'What is on this plan?', cwd: work, source: 'http', attachments: [paste()], onEvent() {} });
  const asked = service.requests.filter(body => /What is on this/.test(JSON.stringify(body)) && body.tools?.length); assert.equal(turn.result.ok, true);
  assert.deepEqual(asked.map(pictures), [0]); assert.match(JSON.stringify(asked[0]), /ROOM 42/); assert.equal(lastAnswer(await app.loadSession(session.id)).match(/看不了图/g).length, 1);
  // The same for a picture that comes while the turn runs.
  const row = { id: 'sess_steer', turnSeq: 1, messages: [], providerHistory: [] }; await app.drainSteerQueue({ vision: false, steerQueue: [{ text: 'And this one', attachments: [paste()] }] }, row, () => {}, true).catch(() => {});
  assert.match(row.providerHistory[0].content, /And this one[\s\S]*ROOM 42/);
});

test('a conversation that is too long is not taken for a refusal of the picture', async () => {
  const provider = app.__eval('ModelSight').see({ id: 'own', baseUrl: base }, 'house-long-1'), history = [{ role: 'user', content: [{ type: 'text', text: 'Look.' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,' + PNG.toString('base64') } }] }]; let sent = 0;
  const answer = await app.__eval('ModelSightHooks').sending({ service: provider, model: 'house-long-1', history: () => history, url: () => base + '/chat/completions' })(async () => { sent++; return { httpError: 'HTTP 400: {"error":{"code":"context_length_exceeded","message":"shorten your request"}}' }; });
  assert.deepEqual([sent, provider.vision, pictures(history)], [1, true, 1]); assert.match(answer.httpError, /context_length/);
});

test('a list of hundreds of models is written once, and a file that is held by another program stops nobody', async () => {
  const fsp = require('node:fs/promises'), rename = fsp.rename, file = path.join(data, 'model-sight.json'); let writes = 0;
  fsp.rename = function (from, to) { if (path.basename(String(to)) === 'model-sight.json') writes++; return rename.call(this, from, to); };
  try {
    service.models = Array.from({ length: 400 }, (_, i) => ({ id: 'house-many-' + i, supports_image_in: i % 2 === 0 })); const own = settings({ model: 'house-many-1' });
    await app.fetchOpenAiModels(own); for (let i = 0; i < 100 && !writes; i++) await new Promise(done => setTimeout(done, 20)); await new Promise(done => setTimeout(done, 100));
    assert.equal(writes, 1); assert.ok(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).models).length >= 400);
  } finally { fsp.rename = rename; }
  app.__eval('modelSightStore.invalidate()'); const read = fs.readFileSync;
  fs.readFileSync = (name, ...rest) => { if (path.basename(String(name)) === 'model-sight.json') throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); return read(name, ...rest); };
  try { assert.equal(app.activeOpenAiProvider(await app.readConfig()).vision, true); } finally { fs.readFileSync = read; }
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
      assert.match(JSON.stringify(asked.at(-1)), /stills were not sent/); assert.match(lastAnswer(session), /看不了图/); assert.equal(app.activeOpenAiProvider(await app.readConfig()).vision, false);
    }
    settings({ model: 'house-video-3' }); service.refuse = () => null; assert.equal(pictures((await say(await thread(), 'What happens in this clip?', [{ id: 'file_clip', name: 'clip.mp4', path: clip, size: 16, kind: 'video' }])).asked[0]), 1, 'a model that takes them gets them');
  } finally { Object.assign(app.MediaImageHooks, { readRecording, sampleVideo }); }
});
