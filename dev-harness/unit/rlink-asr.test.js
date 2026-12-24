'use strict';
require('../lib/self-isolate-home');
const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createHash } = require('node:crypto');
const { loadServerInternals } = require('../lib/server-internals');
const { startFakeProvider } = require('../lib/fake-openai-provider');
const { releaseEnvironment } = require('../lib/release-checks');
const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-rlink-asr-'));
const data = path.join(root, 'data');
fs.mkdirSync(data);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data));
process.env.RUYI_HYPERLINK = '1';
after(async () => {
  await app.flushWorkbenchLogs();
  if (path.dirname(root) === temp && path.basename(root).startsWith('ruyi-rlink-asr-')) {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
});
const app = loadServerInternals(['asrHyperlinkReceipt', 'transcribeAudioViaProvider', 'ToolboxHooks', 'toolboxServices', 'flushWorkbenchLogs']);
const audio = Buffer.from('synthetic-audio'), text = '今日🌞 OK';
const item = (type, role, content) => ({
  type, role, sha256: createHash('sha256').update(content).digest('hex'), bytes: Buffer.byteLength(content),
});
const wire = {
  schema: 'ruyi.hyperlink.v1', profile: 'asr', resolvedModel: 'qwen3-asr-0.6b',
  sources: [item('audio', 'source', audio)], artifacts: [item('transcript', 'master', text)],
  checks: [{ name: 'word_alignment', status: 'passed' }],
  timeline: { unit: 'ms', precision: 'chunk', durationMs: 31000, segments: [
    { startMs: 0, endMs: 28000, startByte: 0, endByte: 10 },
    { startMs: 28000, endMs: 31000, startByte: 11, endByte: 13 },
  ] },
};

test('a chunk timeline cannot invent a longer clip than a PCM WAV source', () => {
  const wav = Buffer.alloc(32044);
  wav.write('RIFF'); wav.writeUInt32LE(32036,4); wav.write('WAVEfmt ',8);
  wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(16000,24); wav.writeUInt32LE(32000,28); wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(32000,40);
  const report = { ...wire, sources:[item('audio','source',wav)] };
  assert.equal(app.asrHyperlinkReceipt(report,wav,text).origin,'invalid');
  report.timeline = { unit:'ms', precision:'chunk', durationMs:1000, segments:[
    { startMs:0, endMs:1000, startByte:0, endByte:Buffer.byteLength(text) }
  ] };
  assert.equal(app.asrHyperlinkReceipt(report,wav,text).durationSource,'pcm');
});

test('HyperLink ASR only keeps validated provenance, chunk ranges and conservative checks', () => {
  const project = copy => app.asrHyperlinkReceipt(copy, audio, text);
  const receipt = project(wire);
  assert.equal(receipt.origin, 'component');
  assert.deepEqual(receipt.timeline, wire.timeline);
  assert.equal(receipt.checks.find(c => c.name === 'word_alignment').status, 'not_checked');
  assert.equal(project(undefined).origin, 'legacy');
  assert.equal(project(undefined).timeline.durationMs, null);
  const poisoned = { ...wire, path: 'do not relay', resolvedModel: 'do not relay' };
  assert.ok(!JSON.stringify(project(poisoned)).includes('do not relay'));
  for (const change of [
    c => { c.sources[0].sha256 = 'f'.repeat(64); },
    c => { c.artifacts[0].bytes = 9; },
    c => { c.timeline.durationMs++; },
    c => { c.timeline.segments[0].endMs++; },
    c => { c.timeline.segments[0].endByte = c.timeline.segments[1].startByte = 8; },
    c => { c.timeline.segments[1].startByte++; },
    c => { c.timeline.segments.push(null); },
    c => { c.timeline.precision = 'word'; },
  ]) {
    const copy = structuredClone(wire);
    change(copy);
    const invalid = project(copy);
    assert.equal(invalid.origin, 'invalid');
    assert.equal(invalid.checks[0].status, 'failed');
    assert.equal(invalid.timeline.precision, 'unavailable');
  }
});

test('only registered, running, matching local ASR receives HyperLink opt-in, no redirects', async t => {
  const received = [];
  let metadata = wire, redirect = false;
  const fake = await startFakeProvider({ models: false, handler() { throw Error('unexpected model request'); },
    fallback(req, res) {
      req.resume();
      req.on('end', () => {
        received.push(req.headers['x-ruyi-hyperlink']);
        if (redirect && !req.url.includes('redirected')) {
          res.writeHead(307, { location: '/redirected' }); res.end(); return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ text, rlink: metadata }));
      });
    } });
  t.after(() => fake.close());
  const provider = { id: 'toolbox-asr-shim', type: 'openai-compat', label: 'Fixture ASR', baseUrl: fake.url + '/v1',
    apiKey: '', model: 'qwen3-asr-0.6b', models: [{ id: 'qwen3-asr-0.6b', caps: ['asr'] }] };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ privacyModeV1: 'off', credentialEncryptionV1: true,
    providers: [provider], desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [],
    stewardEnabledV1: false, schedulerEnabledV1: false, autoImportMcpServers: false }));
  const local = { id: 'asr-shim', kind: 'service', enabled: true, state: 'running', port: fake.port, provides: ['asr'] };
  app.ToolboxHooks.ensureForProvider = async () => {};
  app.toolboxServices.set('asr-shim', { state: 'running', owned: true, child: { exitCode: null }, port: fake.port });
  app.ToolboxHooks.statusView = () => ({ components: [local] });
  const run = (hyperlink, p = provider) => app.transcribeAudioViaProvider(p, provider.model,
    { audio, contentType: 'audio/wav', filename: 'fixture.wav', hyperlink });
  const legacyClient = await run(false);
  assert.equal(legacyClient.text, text);
  assert.equal(legacyClient.rlink, undefined);
  assert.equal(received.at(-1), undefined);
  assert.equal((await run(true)).rlink.origin, 'component');
  assert.equal(received.at(-1), '1');
  process.env.RUYI_HYPERLINK = '0';
  assert.equal((await run(true)).rlink, undefined);
  assert.equal(received.at(-1), undefined);
  process.env.RUYI_HYPERLINK = '1';
  metadata = undefined;
  assert.equal((await run(true)).rlink.origin, 'legacy');
  assert.equal((await run(true, { ...provider, id: 'other' })).rlink, undefined);
  assert.equal(received.at(-1), undefined);
  local.port++;
  assert.equal((await run(true)).rlink, undefined);
  assert.equal(received.at(-1), undefined);
  local.port--;
  redirect = true;
  const before = received.length;
  assert.ok((await run(true)).failure);
  assert.equal(received.length, before + 1);
});
