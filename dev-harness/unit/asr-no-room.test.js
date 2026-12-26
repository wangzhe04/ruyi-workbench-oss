'use strict';
// The graphics card is busy with a motion. The speech component of the toolbox (asr-shim, from 0.2.6 on) then waits 0.3 s instead of 10 s
// when the request says what to do without room (X-Ruyi-No-Room, docs/11-ruyi-compute of the toolbox): 'refuse' when the second speech
// component, which is quick on the processor, is there to take over, otherwise 'processor'. Only that component is told, nobody else.
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const { test, after, beforeEach } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-no-room-')), data = path.join(root, 'data');
fs.mkdirSync(data);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_HYPERLINK: '1' });
const app = loadServerInternals(['transcribeAudioViaProvider', 'ToolboxHooks', 'toolboxServices', 'flushWorkbenchLogs', 'invalidateConfigReads']);

// One listener for each: what it was asked, and what it answers.
async function service(answer) {
  const asked = [], server = http.createServer((req, res) => { req.resume(); req.on('end', () => {
    if (req.url === '/redirected') asked.push('REDIRECTED'); else asked.push(req.headers['x-ruyi-no-room'] ?? null);
    const [status, body, headers] = service.now.get(server)(req.headers['x-ruyi-no-room']);
    res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); }); });
  service.now.set(server, answer);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { asked, port: server.address().port, answers: next => service.now.set(server, next), close: () => { server.closeAllConnections(); server.close(); } };
}
service.now = new Map();
const noRoom = [503, { error: { message: 'no room', type: 'no_room' } }], words = text => () => [200, { text }];
const fullCard = how => how === 'refuse' ? noRoom : [200, { text: how === 'processor' ? 'slowly, on the processor' : 'after ten seconds' }];
let shim, quick, components;
const wav = { audio: Buffer.from('synthetic'), contentType: 'audio/wav', filename: 'voice.wav', language: '', prompt: '' };
const provider = (id, port, model) => ({ id, type: 'openai-compat', label: id, baseUrl: 'http://127.0.0.1:' + port + '/v1', apiKey: '', model, models: [{ id: model, caps: ['asr'] }] });
const hear = (given = {}, p) => app.transcribeAudioViaProvider(p || provider('toolbox-asr-shim', shim.port, 'qwen3-asr-auto'), 'qwen3-asr-auto', { ...wav, ...given });
const logged = async () => { await app.flushWorkbenchLogs(); const dir = path.join(data, 'logs'); return fs.existsSync(dir) ? fs.readdirSync(dir).map(name => fs.readFileSync(path.join(dir, name), 'utf8')).join('\n') : ''; };
const booked = () => { const dir = path.join(data, 'usage'); return fs.existsSync(dir) ? fs.readdirSync(dir).flatMap(name => fs.readFileSync(path.join(dir, name), 'utf8').trim().split('\n')).map(line => JSON.parse(line).provider) : []; };

beforeEach(async () => {
  shim?.close(); quick?.close();
  shim = await service(words('on the card')); quick = await service(words('quickly'));
  components = [{ id: 'asr-shim', kind: 'service', enabled: true, state: 'running', port: shim.port, provides: ['asr'] }, { id: 'asr-stream', kind: 'service', enabled: true, state: 'running', port: quick.port, provides: ['asr-stream', 'asr'], rules: { sendsOut: false } }];
  const second = provider('toolbox-asr-stream', quick.port, 'zipformer'); second.models = [{ id: 'zipformer', caps: ['asr-stream'] }, { id: 'sensevoice-small', caps: ['asr'] }];
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ privacyModeV1: 'off', credentialEncryptionV1: true, providers: [provider('toolbox-asr-shim', shim.port, 'qwen3-asr-auto'), second, provider('mine', shim.port, 'whisper')],
    desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], stewardEnabledV1: false, schedulerEnabledV1: false, autoImportMcpServers: false }));
  app.invalidateConfigReads();
  app.ToolboxHooks.ensureForProvider = async () => {}; app.ToolboxHooks.healthForProvider = async () => ({ running: false, body: null });
  app.ToolboxHooks.statusView = () => ({ components });
  for (const row of components) app.toolboxServices.set(row.id, { state: 'running', owned: true, child: { exitCode: null }, port: row.port });
  fs.rmSync(path.join(data, 'usage'), { recursive: true, force: true });
});
after(async () => { shim.close(); quick.close(); await app.flushWorkbenchLogs(); if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });

test('without a second recogniser the component is told to use the processor at once', async () => {
  shim.answers(fullCard);
  for (const change of [() => { components.pop(); }, () => { components.push({ ...components[0], id: 'asr-stream', state: 'stopped', rules: { sendsOut: false } }); }, () => { components[1] = { ...components[1], state: 'running', enabled: false }; },
    () => { components[1] = { ...components[1], enabled: true, provides: ['asr-stream'] }; },
    () => { components[1] = { ...components[1], provides: ['asr-stream', 'asr'], port: quick.port, rules: { sendsOut: true } }; }, () => { delete components[1].rules; }]) {
    change();
    assert.equal((await hear()).text, 'slowly, on the processor');
    assert.equal(shim.asked.at(-1), 'processor');
  }
  assert.deepEqual(quick.asked, []);
});

test('with it: the first one refuses, the second one hears the sentence, and nothing looks like a failure', async () => {
  const roomy = await hear();
  assert.deepEqual([roomy.text, roomy.providerId, shim.asked, quick.asked], ['on the card', 'toolbox-asr-shim', ['refuse'], []]);
  shim.answers(fullCard);
  const heard = await hear();
  assert.equal(heard.failure, undefined);
  assert.deepEqual([heard.ok, heard.text, heard.providerId, heard.model], [true, 'quickly', 'toolbox-asr-stream', 'sensevoice-small']);
  assert.deepEqual([shim.asked, quick.asked], [['refuse', 'refuse'], [null]], 'one question each, and the second one gets no such header');
  const log = await logged();
  assert.ok(!log.includes('asr_transcribe_failed'), 'no failure in the records');
  assert.ok(log.includes('asr_no_room'));
  assert.deepEqual(booked(), ['toolbox-asr-shim', 'toolbox-asr-stream'], 'each sentence is counted once, where it was heard');
});

test('when the second one fails, the first one hears it on the processor', async () => {
  shim.answers(fullCard); quick.answers(() => [500, { error: { message: 'broken', type: 'decode_failed' } }]);
  const heard = await hear();
  assert.deepEqual([heard.text, heard.providerId, shim.asked], ['slowly, on the processor', 'toolbox-asr-shim', ['refuse', 'processor']]);
  shim.answers(how => how === 'refuse' ? noRoom : [500, { error: { message: 'broken, too' } }]);
  const failed = await hear();
  assert.equal(failed.failure.code, 'asr.upstream'); assert.match(failed.failure.message, /broken, too/);
  assert.equal(shim.asked.length, 4, 'and it ends there');
});

test('another 503 is an ordinary failure', async () => {
  shim.answers(() => [503, { error: { message: 'busy', type: 'too_many' } }]);
  assert.equal((await hear()).failure.params.status, 503);
  assert.deepEqual([shim.asked, quick.asked], [['refuse'], []]);
});

test('a recording that the second one cannot read, or whose timeline is kept, stays with the first one', async () => {
  shim.answers(fullCard);
  assert.equal((await hear({ contentType: 'audio/mpeg', filename: 'a.mp3' })).text, 'slowly, on the processor');
  assert.ok((await hear({ hyperlink: true })).rlink);
  assert.deepEqual([shim.asked, quick.asked], [['processor', 'processor'], []]);
});

test('nobody else is told: a service of the user, another component, another program at another address', async () => {
  await hear({}, provider('mine', shim.port, 'whisper'));
  assert.deepEqual(shim.asked, [null]);
  await hear({}, provider('toolbox-asr-stream', quick.port, 'sensevoice-small'));
  assert.deepEqual(quick.asked, [null]);
  components[0].port++;   // what is registered runs elsewhere: this address is not the component
  await hear();
  assert.deepEqual(shim.asked, [null, null]);
});

test('the header and the recording do not follow a redirect', async () => {
  shim.answers(() => [307, {}, { location: 'http://127.0.0.1:' + quick.port + '/redirected' }]);
  assert.ok((await hear()).failure);
  assert.deepEqual(quick.asked, []);
});

test('getting ready does not wait for the card either, and is not counted', async () => {
  shim.answers(fullCard);
  assert.equal((await hear({ warmup: true })).ok, true);
  assert.deepEqual([shim.asked, quick.asked, booked()], [['refuse'], [null], []]);
});
