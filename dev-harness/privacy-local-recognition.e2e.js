'use strict';
// Protection before sending on (155 号文 §4.3): a recording may go to a recognizer that stays on this computer and nowhere
// else. The gate decides by where the bytes go. Real registrations, real component processes started by the workbench, the
// real routes and one real protected turn. Everything that would leave ends at receivers on this computer that count.
//   A  what stays works: clip, live, correction, warm-up, the tool in a protected turn (its text is protected afterwards)
//   B  one check for every way out: the receiver gets nothing
//   D  without protection nothing about a running component has changed
//   C  the other channels for sound, pictures and video are as closed as before
require('./lib/self-isolate-home');
const assert = require('node:assert/strict'), http = require('node:http'), crypto = require('node:crypto');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), cp = require('node:child_process');
const { createRunner } = require('./lib/harness'), { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { getFreePort } = require('./free-port'), { killOwnTree } = require('./lib/kill-own-tree');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-local-recognition-')));
const data = path.join(root, 'data'), work = path.join(root, 'work'); fs.mkdirSync(data); fs.mkdirSync(work);
Object.assign(process.env, require('./lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
const registry = path.join(process.env.RUYI_TOOLBOX_HOME, 'components'), FAKE = path.join(__dirname, 'lib', 'fake-local-recognizer.js');
fs.mkdirSync(registry, { recursive: true });
const app = require('./lib/server-internals').loadServerInternals(['PrivacyCore', 'PrivacyGateway', 'ToolboxHooks', 'toolboxServices', 'invalidateToolboxCache', 'handleAudioApiRoutes', 'maybeTranscribeAudioAttachment',
  'transcribeAudioViaProvider', 'audioStreamSessions', 'resolveAsrProvider', 'voiceLexiconUpdate', 'VoiceLexicon', 'createRecordingTurn', 'providerUploadVideo', 'toolCall', 'runSessionTurn', 'createSession', 'readConfig', 'mutateConfig'], { withEval: true });
const vault = require('./lib/privacy-test-fixture').fixture().vault;
app.PrivacyCore.configHooks.sealLocal = vault.sealLocal; app.PrivacyCore.configHooks.openLocal = vault.openLocal;
app.__eval("detectClaudePath = () => ''; detectKimiPath = () => ''; maybeWriteThreadBrief = async () => {};");
const t = createRunner('PRIVACY LOCAL RECOGNITION');
const check = async (label, body) => { try { await body(); t.ok(true, label); } catch (error) { t.ok(false, label + ': ' + (error.stack || error) + '\nFIXTURE-DIAG ' + JSON.stringify([...app.toolboxServices].map(([id, x]) => [id, x.state, x.port, x.owned, x.error, String(x.stderrTail || '').slice(-300)]))); } };
const SPOKEN = Buffer.concat([Buffer.from('RIFF'), Buffer.from('SYNTHETIC-SPOKEN-BYTES'), crypto.randomBytes(4000)]);
const HEARD = 'Call me at 13800138000 tomorrow';   // made up; the phone number is what protection has to replace
const refusedCode = 'privacy.media_not_supported';
const children = [], NAME = 'fake-local-recognizer-' + path.basename(root).slice(-6);

(async () => {
  const outside = [];   // every request to a place that is not a stated local component
  const away = http.createServer((req, res) => {
    const parts = []; req.on('data', p => parts.push(p));
    req.on('end', () => { outside.push({ method: req.method, url: req.url, body: Buffer.concat(parts) }); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ text: 'from outside', id: 'b'.repeat(32), choices: [{ message: { content: 'from outside' } }] })); });
  });
  await new Promise(resolve => away.listen(0, '127.0.0.1', resolve));
  const AWAY = 'http://127.0.0.1:' + away.address().port;
  const routes = http.createServer((req, res) => { app.handleAudioApiRoutes(req, res, new URL(req.url, 'http://x').pathname).catch(error => { if (!res.headersSent) { res.writeHead(error.statusCode || 500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: false, code: error.code, error: error.message })); } }); });
  await new Promise(resolve => routes.listen(0, '127.0.0.1', resolve));
  const call = async (method, url, body, type) => { const res = await fetch('http://127.0.0.1:' + routes.address().port + url, { method, body, headers: type ? { 'content-type': type } : {} }); return { status: res.status, body: await res.json().catch(() => null) }; };
  const codeOf = answer => answer.body?.code || answer.body?.error?.code || answer.body?.errorInfo?.code;
  const ledger = id => path.join(root, id + '.ndjson');
  const arrived = id => fs.existsSync(ledger(id)) ? fs.readFileSync(ledger(id), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
  const said = { storesText: false, sendsOut: false, licences: [{ part: 'code', name: 'fixture', licence: 'Apache-2.0' }] };
  async function register(id, rules, { env = {}, version = '1.0.0', port } = {}) {
    const record = { schema: 1, id, kind: 'service', name: id, version, ...rules, run: { command: process.execPath, args: [FAKE], cwd: root, env: { FAKE_REC_NAME: NAME, FAKE_REC_LEDGER: ledger(id), FAKE_REC_TEXT: HEARD, ...env } },
      service: { port: port || await getFreePort('127.0.0.1'), portEnv: 'FAKE_REC_PORT', health: '/health', component: NAME },
      provides: [{ type: 'asr', basePath: '/v1', model: id + '-clip' }, { type: 'asr-stream', basePath: '/v1', model: id + '-live' }] };
    fs.writeFileSync(path.join(registry, id + '.json'), JSON.stringify(record)); app.invalidateToolboxCache(); return record;
  }
  const forget = id => { fs.rmSync(path.join(registry, id + '.json'), { force: true }); app.invalidateToolboxCache(); };
  const mode = async value => { await app.mutateConfig(config => { config.privacyModeV1 = value; }); };
  const choose = async id => { await app.mutateConfig(config => { Object.assign(config, id.startsWith('toolbox-') ? { asrProviderId: id, asrModel: id.slice(8) + '-clip', asrStreamProviderId: id, asrStreamModel: id.slice(8) + '-live' } : { asrProviderId: id, asrModel: 'clip', asrStreamProviderId: id, asrStreamModel: 'live' }); }); };
  const clip = () => call('POST', '/api/audio/transcribe?filename=a.wav', SPOKEN, 'audio/wav');
  const open = () => call('POST', '/api/audio/stream/sessions', '{}', 'application/json');
  const correct = () => call('POST', '/api/audio/correct', JSON.stringify({ text: HEARD, audio: SPOKEN.toString('base64'), contentType: 'audio/wav' }), 'application/json');
  // Nothing new outside, nothing new at the component either: a refusal happens before the bytes move.
  async function closed(work, id, code = refusedCode) {
    const before = outside.length, there = id ? arrived(id).length : 0, answer = await work();
    assert.equal(codeOf(answer), code, JSON.stringify(answer)); assert.notEqual(answer.status, 200);
    assert.equal(outside.length, before, 'nothing left'); if (id) assert.equal(arrived(id).length, there, 'nothing was handed over');
  }
  // Without the step that looks after the component first: what the gate alone says about the program that is there now.
  const asItIs = async work => { const ensure = app.ToolboxHooks.ensureForProvider; app.ToolboxHooks.ensureForProvider = async () => {}; try { return await work(); } finally { app.ToolboxHooks.ensureForProvider = ensure; } };
  let fake;
  try {
    fake = await startFakeProvider({ handler(ctx) {
      if (!ctx.tools.length) return textFrames(HEARD + '.');   // the correction of a sentence
      if (!ctx.messages.some(m => m.role === 'tool')) return toolCallFrames('audio_transcribe', { path: path.join(work, 'note.wav') }, 'call_1');
      return textFrames('done');
    } });
    fs.writeFileSync(path.join(work, 'note.wav'), SPOKEN);
    await app.mutateConfig(config => { Object.assign(config, { activeProvider: 'main', providers: [
      { id: 'main', type: 'openai-compat', apiStyle: 'chat', model: 'synthetic', baseUrl: fake.url + '/v1', apiKey: 'SYNTHETIC-ONLY', contextWindow: 1000000 },
      { id: 'cloud', type: 'openai-compat', model: 'clip', baseUrl: AWAY + '/v1', apiKey: 'SYNTHETIC-ONLY', models: [{ id: 'clip', caps: ['asr'] }, { id: 'live', caps: ['asr-stream'] }] }],
      privacyModeV1: 'off', credentialEncryptionV1: true, defaultWorkspace: work, permissionMode: 'bypass', toolLoadingMode: 'full', includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false,
      importAgentInstructions: false, stewardEnabledV1: false, schedulerEnabledV1: false, memoryAutoProposeEnabled: false, missionAutoContinue: false, desktopMcp: { enabled: false, autodetect: false } }); return {}; });
    await register('stays', said); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');

    for (const level of ['basic', 'enhanced', 'strict']) await check('A1 ' + level + ': a clip goes to the stated local recognizer, whole, and nothing else happens', async () => {
      await mode(level); const before = outside.length, answer = await clip();
      assert.equal(answer.status, 200, JSON.stringify(answer)); assert.equal(answer.body.text, HEARD);
      const last = arrived('stays').at(-1); assert.equal(last.url, '/v1/audio/transcriptions'); assert.equal(last.marker, true); assert.equal(last.asked, true, 'the one that said who it is got it, on the same connection'); assert.match(last.type, /^multipart\/form-data; boundary=/); assert.ok(last.bytes > SPOKEN.length);
      assert.equal(outside.length, before); assert.equal(fake.requests.length, 0);
    });
    await check('A2 live recognition: open, sound, finish', async () => {
      await mode('enhanced'); const opened = await open(); assert.equal(opened.status, 200, JSON.stringify(opened));
      const base = '/api/audio/stream/sessions/' + opened.body.id, sound = await call('POST', base + '/audio', SPOKEN.subarray(0, 4000), 'audio/l16');
      assert.equal(sound.body.partial, 'live 4000'); assert.equal(arrived('stays').at(-1).sha256, crypto.createHash('sha256').update(SPOKEN.subarray(0, 4000)).digest('hex'));
      assert.equal((await call('POST', base + '/finish', '', 'application/octet-stream')).body.finals[0].text, HEARD);
    });
    await check('A3 the correction listens again on this computer and asks no model', async () => {
      const answer = await correct(); assert.equal(answer.status, 200, JSON.stringify(answer)); assert.deepEqual(answer.body.used, { audio: true, llm: false }); assert.equal(answer.body.text, HEARD);
      assert.equal(fake.requests.length, 0, 'a sentence nobody has sent yet stays here'); assert.equal((await call('POST', '/api/audio/warmup', '{}', 'application/json')).body.ready, true);
    });
    await check('A4 an attached recording is written down here', async () => {
      const file = { kind: 'audio', name: 'note.wav', path: path.join(work, 'note.wav'), size: SPOKEN.length }; await app.maybeTranscribeAudioAttachment(file);
      assert.equal(file.transcript, HEARD); assert.equal(file.transcribeError, undefined);
    });
    await check('A5 the tool in a protected turn: the recording stays, and the model sees the text only with a code instead of the number', async () => {
      const session = await app.createSession({ cwd: work, title: 'protected' }), events = [];
      await app.runSessionTurn({ sessionId: session.id, message: 'Write down note.wav', source: 'user', onEvent: e => events.push(e) });
      assert.equal(events.findLast(e => e.type === 'result')?.ok, true, JSON.stringify(events.slice(-2)).slice(0, 600));
      const last = fake.requests.at(-1); assert.ok(last.messages.some(m => m.role === 'tool' && /RUYI_PVT:PHONE:/.test(JSON.stringify(m.content))), JSON.stringify(last.messages).slice(0, 900));
      for (const request of fake.requests) { assert.equal(request.raw.includes('13800138000'), false, 'the spoken number never leaves'); assert.equal(request.raw.includes(SPOKEN.toString('base64').slice(8, 60)), false); }
      assert.equal(outside.length, 0);
    });

    // B: every way out.
    await choose('cloud');
    await check('B1 a recognizer that is no component: clip, live, correction and attachment all stay here', async () => {
      await closed(clip); await closed(open); const before = outside.length;
      assert.equal(codeOf(await correct()), 'asr.fix_not_configured'); assert.equal(outside.length, before);
      const file = { kind: 'audio', name: 'note.wav', path: path.join(work, 'note.wav'), size: SPOKEN.length }; await app.maybeTranscribeAudioAttachment(file);
      assert.equal(file.transcript, undefined); assert.ok(file.transcribeError); assert.equal(outside.length, before);
      // It sits on 127.0.0.1 like a local program that passes on what it gets. The address does not help it.
      assert.match(AWAY, /^http:\/\/127\.0\.0\.1:/);
    });
    for (const [label, id, rules] of [['says nothing', 'silent', {}], ['says that it may send', 'sends', { ...said, sendsOut: true }], ['says it in a way that is no answer', 'unclear', { ...said, sendsOut: 'no' }],
      ['has a tool that goes online', 'online', { ...said, hyperlink: { schema: 1, tools: { say: { role: 'submit', network: true } } } }]]) await check('B2 a component on this computer that ' + label + ' gets nothing', async () => {
      await mode('off'); await register(id, rules); await app.ToolboxHooks.reconcile(); await choose('toolbox-' + id);
      const plain = await clip(); assert.equal(plain.status, 200, 'it works without protection ' + JSON.stringify(plain)); await mode('enhanced');
      await closed(clip, id); await closed(open, id); assert.equal((await call('POST', '/api/audio/warmup', '{}', 'application/json')).body.skipped, 'protected');
      forget(id); await mode('off'); await app.ToolboxHooks.reconcile(); await mode('enhanced');
    });
    await choose('toolbox-stays');
    await check('B3 the name of a stated component with another address: decided by the address', async () => {
      const provider = app.resolveAsrProvider(await app.readConfig()).provider, before = outside.length, there = arrived('stays').length;
      await app.mutateConfig(config => { const row = config.providers.find(p => p.id === 'toolbox-stays'); row.audioBaseUrl = AWAY + '/v1'; });
      await assert.rejects(app.transcribeAudioViaProvider({ ...provider, audioBaseUrl: AWAY + '/v1' }, 'stays-clip', { audio: SPOKEN, contentType: 'audio/wav', filename: 'a.wav', language: '', prompt: '' }), e => e.code === 'privacy.recognizer_not_ready');
      assert.equal(outside.length, before); assert.equal(arrived('stays').length, there);
      // The other address is not used even once: the registration puts it right before anything is sent.
      await app.mutateConfig(config => { const row = config.providers.find(p => p.id === 'toolbox-stays'); delete row.audioBaseUrl; row.baseUrl = AWAY + '/v1'; });
      assert.equal((await clip()).status, 200); assert.equal(outside.length, before); assert.equal(arrived('stays').length, there + 1);
      await app.ToolboxHooks.reconcile(); assert.equal((await clip()).status, 200, 'the registry puts the right address back');
    });
    await check('B4 a recording under way stops as soon as the component no longer says so', async () => {
      const opened = await open(); assert.equal(opened.status, 200); const base = '/api/audio/stream/sessions/' + opened.body.id, record = JSON.parse(fs.readFileSync(path.join(registry, 'stays.json'), 'utf8'));
      fs.writeFileSync(path.join(registry, 'stays.json'), JSON.stringify({ ...record, sendsOut: true })); app.invalidateToolboxCache();
      await closed(() => call('POST', base + '/audio', SPOKEN.subarray(0, 400), 'audio/l16'), 'stays'); await closed(() => call('POST', base + '/finish', '', 'application/octet-stream'), 'stays');
      // An update on the disk while the old program still runs: the old one never said this.
      const update = { ...record, version: '2.0.0', run: { ...record.run, env: { ...record.run.env, FAKE_REC_VERSION: '2.0.0' } } }, entry = app.toolboxServices.get('stays'), old = entry.pid;
      fs.writeFileSync(path.join(registry, 'stays.json'), JSON.stringify(update)); app.invalidateToolboxCache();
      await closed(() => call('POST', base + '/audio', SPOKEN.subarray(0, 400), 'audio/l16'), 'stays', 'privacy.recognizer_not_ready');
      assert.equal((await call('DELETE', base)).status, 200, 'closing carries nothing and always works');
      assert.equal((await clip()).status, 200, 'the next recording starts the new version'); assert.notEqual(entry.pid, old);
      fs.writeFileSync(path.join(registry, 'stays.json'), JSON.stringify(record)); app.invalidateToolboxCache(); assert.equal((await clip()).status, 200);
    });
    await check('B5 a component that answers with a redirect: the recording does not follow it', async () => {
      await mode('off'); await register('bounces', said, { env: { FAKE_REC_REDIRECT: AWAY } }); await app.ToolboxHooks.reconcile(); await choose('toolbox-bounces'); await mode('enhanced');
      const before = outside.length; assert.equal(codeOf(await clip()), 'asr.upstream'); assert.equal(codeOf(await open()), 'asr.stream_upstream');
      assert.equal(arrived('bounces').length, 2); assert.equal(outside.length, before, 'the other address got nothing');
      forget('bounces'); await app.ToolboxHooks.reconcile();
    });
    await check('B6 a program that was already running never counts, whatever its version: the own one is started beside it', async () => {
      for (const running of ['1.0.0', '0.9.0']) {
        const port = await getFreePort('127.0.0.1'), id = 'adopted-' + running[0];
        const child = cp.spawn(process.execPath, [FAKE], { env: { ...process.env, FAKE_REC_NAME: NAME, FAKE_REC_PORT: String(port), FAKE_REC_VERSION: running, FAKE_REC_LEDGER: ledger(id + '-by-hand'), FAKE_REC_TEXT: HEARD }, stdio: 'ignore', windowsHide: true }); children.push(child);
        for (let i = 0; i < 100; i++) { if (await fetch('http://127.0.0.1:' + port + '/health').then(r => r.ok, () => false)) break; await new Promise(r => setTimeout(r, 100)); }
        await mode('off'); await register(id, said, { port }); await app.ToolboxHooks.reconcile(); await choose('toolbox-' + id);
        const entry = app.toolboxServices.get(id); assert.deepEqual([entry.state, entry.owned], ['running', false], 'without protection it is taken over: the same account started it');
        await mode('enhanced'); await asItIs(() => closed(clip, id + '-by-hand', 'privacy.recognizer_not_ready'));
        assert.equal((await clip()).status, 200); assert.equal(entry.owned, true); assert.deepEqual([arrived(id).length, arrived(id + '-by-hand').length], [1, 0]); forget(id); await app.ToolboxHooks.reconcile();
      }
    });
    await check('B6b somebody else answers at the address of the component: nothing is sent, whoever started the component', async () => {
      const other = version => new Promise(resolve => { const got = []; const server = http.createServer((req, res) => { const parts = []; req.on('data', p => parts.push(p)); req.on('end', () => { got.push([req.url, Buffer.concat(parts).length]); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(req.url === '/health' ? version ? { ok: true, component: NAME, version } : { ok: true, component: 'other' } : { text: 'other', id: 'c'.repeat(32), partial: 'other', finals: [] })); }); }); server.got = got; resolve(server); });
      await mode('enhanced'); await choose('toolbox-stays'); assert.equal((await clip()).status, 200); const entry = app.toolboxServices.get('stays'), real = entry.port;
      for (const version of ['', '0.1.0']) {
        const server = await other(version); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        // The recognizer has died and another program sits on its port; the process we started is still there, as with a launcher.
        const opened = await open(); assert.equal(opened.status, 200); entry.port = server.address().port;
        await app.mutateConfig(config => { config.providers.find(p => p.id === 'toolbox-stays').baseUrl = 'http://127.0.0.1:' + entry.port + '/v1'; }); app.audioStreamSessions.get(opened.body.id).upstream = 'http://127.0.0.1:' + entry.port + '/v1';
        const ensure = app.ToolboxHooks.ensureForProvider; app.ToolboxHooks.ensureForProvider = async () => {};
        try { await closed(clip, 'stays', 'privacy.recognizer_not_ready'); await closed(() => call('POST', '/api/audio/stream/sessions/' + opened.body.id + '/audio', SPOKEN.subarray(0, 400), 'audio/l16'), 'stays', 'privacy.recognizer_not_ready'); }
        finally { app.ToolboxHooks.ensureForProvider = ensure; entry.port = real; }
        assert.ok(server.got.length && server.got.every(row => row[0] === '/health' && row[1] === 0), JSON.stringify(server.got)); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await app.ToolboxHooks.reconcile();
      }
      // Two registrations for one port: the one that is running says that it may send.
      await mode('off'); const port = await getFreePort('127.0.0.1'); await register('one', { ...said, sendsOut: true }, { port }); await app.ToolboxHooks.reconcile(); await register('two', said, { port }); await app.ToolboxHooks.reconcile(); await choose('toolbox-two');
      const two = app.toolboxServices.get('two'); assert.equal(two.owned, false, 'the control: the second one is taken for the first'); await mode('enhanced'); await asItIs(() => closed(clip, 'one', 'privacy.recognizer_not_ready'));
      // The first one is switched off but somebody started its program: the workbench only knows that both describe it.
      const one = app.toolboxServices.get('one'); app.toolboxServices.delete('one'); try { await asItIs(() => closed(clip, 'one', 'privacy.recognizer_not_ready')); } finally { app.toolboxServices.set('one', one); }
      // The first one had to take another port, and that is the port the second one names.
      forget('two'); await mode('off'); const busy = http.createServer((req, res) => { res.writeHead(404); res.end(); }); await new Promise(resolve => busy.listen(0, '127.0.0.1', resolve));
      await register('three', { ...said, sendsOut: true }, { port: busy.address().port }); await app.ToolboxHooks.reconcile(); const three = app.toolboxServices.get('three'); assert.notEqual(three.port, busy.address().port);
      await register('four', said, { port: three.port }); await app.ToolboxHooks.reconcile(); await choose('toolbox-four'); assert.equal(app.toolboxServices.get('four').state + app.toolboxServices.get('four').owned, 'runningfalse');
      await mode('enhanced'); await asItIs(() => closed(clip, 'three', 'privacy.recognizer_not_ready')); busy.close(); forget('three'); forget('four');
      forget('one'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    await check('B6c only the statement in the registration has changed: the program that is running never said it', async () => {
      await mode('off'); const record = await register('turns', { ...said, sendsOut: true }); await app.ToolboxHooks.reconcile(); await choose('toolbox-turns'); const entry = app.toolboxServices.get('turns'), old = entry.pid;
      await mode('enhanced'); fs.writeFileSync(path.join(registry, 'turns.json'), JSON.stringify({ ...record, sendsOut: false })); app.invalidateToolboxCache();
      const ensure = app.ToolboxHooks.ensureForProvider; app.ToolboxHooks.ensureForProvider = async () => {}; try { await closed(clip, 'turns', 'privacy.recognizer_not_ready'); } finally { app.ToolboxHooks.ensureForProvider = ensure; }
      assert.equal((await clip()).status, 200); assert.notEqual(entry.pid, old, 'it was started again under its new statement'); forget('turns'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    await check('B6d it hangs up after it has said who it is: whoever answers next has not been asked, and gets nothing', async () => {
      await mode('off'); await register('hangs', said, { env: { FAKE_REC_HANGUP: '1' } }); await app.ToolboxHooks.reconcile(); await choose('toolbox-hangs'); assert.equal((await clip()).status, 200, 'the control: without protection it works');
      await mode('enhanced'); await closed(clip, 'hangs', 'privacy.recognizer_not_ready'); forget('hangs'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    await check('B6e a program that somebody else started keeps what was stated when it was taken over', async () => {
      const port = await getFreePort('127.0.0.1'), child = cp.spawn(process.execPath, [FAKE], { env: { ...process.env, FAKE_REC_NAME: NAME, FAKE_REC_PORT: String(port), FAKE_REC_LEDGER: ledger('foreign'), FAKE_REC_TEXT: HEARD }, stdio: 'ignore', windowsHide: true }); children.push(child);
      for (let i = 0; i < 100; i++) { if (await fetch('http://127.0.0.1:' + port + '/health').then(r => r.ok, () => false)) break; await new Promise(r => setTimeout(r, 100)); }
      await mode('off'); const record = await register('foreign', { ...said, sendsOut: true }, { port }); await app.ToolboxHooks.reconcile(); assert.equal(app.toolboxServices.get('foreign').owned, false); await choose('toolbox-foreign');
      fs.writeFileSync(path.join(registry, 'foreign.json'), JSON.stringify({ ...record, sendsOut: false })); app.invalidateToolboxCache(); await app.ToolboxHooks.reconcile();
      await mode('enhanced'); await asItIs(() => closed(clip, 'foreign', 'privacy.recognizer_not_ready')); forget('foreign'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    const changed = (record, version) => { fs.writeFileSync(path.join(registry, record.id + '.json'), JSON.stringify({ ...record, version, run: { ...record.run, env: { ...record.run.env, FAKE_REC_VERSION: version } } })); app.invalidateToolboxCache(); };
    await check('B6f an update while a clip is being recognized: that clip is finished, then the new version takes over, for everybody at once', async () => {
      await mode('enhanced'); const record = await register('slow', said, { env: { FAKE_REC_SLOW: '1500' } }); await app.ToolboxHooks.reconcile(); await choose('toolbox-slow'); const entry = app.toolboxServices.get('slow'), old = entry.pid;
      const first = clip(); for (let i = 0; i < 100 && !arrived('slow').length; i++) await new Promise(r => setTimeout(r, 20)); changed(record, '2.0.0');
      await closed(clip, 'slow', 'privacy.recognizer_not_ready'); assert.equal((await first).status, 200, 'the running clip was not cut off'); assert.equal(entry.pid, old);
      const three = await Promise.all([clip(), clip(), clip()]); assert.deepEqual(three.map(x => x.status), [200, 200, 200], JSON.stringify(three)); assert.notEqual(entry.pid, old);
      forget('slow'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    await check('D1 without protection an update waits: the running program goes on, clip and live, also when settings are saved', async () => {
      await mode('off'); const record = await register('calm', said, { env: { FAKE_REC_SLOW: '1200' } }); await app.ToolboxHooks.reconcile(); await choose('toolbox-calm'); const entry = app.toolboxServices.get('calm'), old = entry.pid;
      const live = '/api/audio/stream/sessions/' + (await open()).body.id, first = clip(); await new Promise(r => setTimeout(r, 200)); changed(record, '2.0.0'); await app.ToolboxHooks.reconcile();
      assert.deepEqual([(await clip()).status, (await first).status, (await call('POST', live + '/audio', SPOKEN.subarray(0, 400), 'audio/l16')).status], [200, 200, 200]); assert.equal(entry.pid, old);
      await call('DELETE', live); forget('calm'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    for (const odd of ['long', 'nameless']) await check('D2 an unusual answer to /health (' + odd + ') is no reason to restart a component', async () => {
      await mode('off'); await register('odd', said, { env: { FAKE_REC_ODD: odd } }); await app.ToolboxHooks.reconcile(); await choose('toolbox-odd'); const old = app.toolboxServices.get('odd').pid;
      for (let i = 0; i < 3; i++) assert.equal((await clip()).status, 200); await app.ToolboxHooks.reconcile(); assert.equal(app.toolboxServices.get('odd').pid, old);
      forget('odd'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    await check('B6g a component that is known by its files: what somebody else started was never compared with them', async () => {
      const port = await getFreePort('127.0.0.1'), child = cp.spawn(process.execPath, [FAKE], { env: { ...process.env, FAKE_REC_NAME: NAME, FAKE_REC_PORT: String(port), FAKE_REC_LEDGER: ledger('by-hand'), FAKE_REC_TEXT: HEARD }, stdio: 'ignore', windowsHide: true }); children.push(child);
      for (let i = 0; i < 100; i++) { if (await fetch('http://127.0.0.1:' + port + '/health').then(r => r.ok, () => false)) break; await new Promise(r => setTimeout(r, 100)); }
      app.__eval("{ const scan = scanToolboxComponents; scanToolboxComponents = () => scan().map(c => c.id === 'published' ? { ...c, rules: Object.freeze({ ...c.rules, sendsOut: false, known: true }) } : c); }");
      await mode('off'); await register('published', { storesText: false }, { port }); await app.ToolboxHooks.reconcile(); await choose('toolbox-published'); const entry = app.toolboxServices.get('published');
      assert.deepEqual([entry.state, entry.owned], ['running', false], 'without protection it is taken over, as ever'); assert.equal((await clip()).status, 200); assert.equal(arrived('by-hand').length, 1);
      const cache = path.join(root, 'app', 'tool', '__pycache__'); fs.mkdirSync(cache, { recursive: true }); fs.writeFileSync(path.join(cache, 'server.cpython-312.pyc'), 'other code'); fs.writeFileSync(path.join(root, 'app', 'tool', 'server.py'), 'serve');
      await mode('strict'); assert.equal((await clip()).status, 200, 'with protection the program from the checked files is started beside it');
      assert.deepEqual(fs.readdirSync(path.join(root, 'app', 'tool')), ['server.py'], 'compiled code that nobody compared is gone before the start'); fs.rmSync(path.join(root, 'app'), { recursive: true }); assert.deepEqual([entry.owned, entry.port !== port], [true, true]);
      assert.equal(arrived('by-hand').length, 1, 'the other one got nothing more'); assert.equal(arrived('published').length, 1);
      forget('published'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });
    await check('B7 a proxy in the environment: fetch would hand it the recording, the protected way does not', async () => {
      // Its own process: Node reads the proxy settings when it starts.
      const seen = []; const proxy = http.createServer((req, res) => { const parts = []; req.on('data', p => parts.push(p)); req.on('end', () => { seen.push(Buffer.concat(parts).includes('SYNTHETIC-SPOKEN-BYTES')); res.writeHead(200); res.end('{"text":"proxy"}'); }); });
      proxy.on('connect', (req, socket, head) => { socket.write('HTTP/1.1 200 OK\r\n\r\n'); let all = Buffer.from(head); socket.on('error', () => {}); socket.on('data', part => { all = Buffer.concat([all, part]); if (all.includes('SYNTHETIC-SPOKEN-BYTES')) { seen.push(true); socket.end('HTTP/1.1 200 OK\r\ncontent-length: 16\r\nconnection: close\r\n\r\n{"text":"proxy"}'); } }); });
      await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
      const script = path.join(root, 'proxy-child.js'), port = app.toolboxServices.get('stays').port;
      fs.writeFileSync(script, `const app = require(${JSON.stringify(path.join(__dirname, 'lib', 'server-internals'))}).loadServerInternals(['toolboxServices', 'toolboxLocalRecipient', 'toolboxProgram', 'scanToolboxComponents']);
        const url = new URL('http://127.0.0.1:${port}/v1/audio/transcriptions'), body = Buffer.from('SYNTHETIC-SPOKEN-BYTES'), once = work => Promise.resolve().then(work).then(r => r.text(), e => 'failed ' + e.message);
        const component = app.scanToolboxComponents().find(c => c.id === 'stays'); app.toolboxServices.set('stays', { component, state: 'running', port: ${port}, owned: true, child: { exitCode: null, signalCode: null }, program: app.toolboxProgram(component) });
        (async () => { const local = app.toolboxLocalRecipient(String(url)); console.log(JSON.stringify({ known: await local.confirm(), fetch: await once(() => fetch(url, { method: 'POST', body })), direct: await once(() => local.send({ body })) })); process.exit(0); })();`);
      const run = await new Promise(resolve => { const child = cp.spawn(process.execPath, [script], { env: { ...process.env, NODE_USE_ENV_PROXY: '1', HTTP_PROXY: 'http://127.0.0.1:' + proxy.address().port, http_proxy: 'http://127.0.0.1:' + proxy.address().port, NO_PROXY: '', no_proxy: '' }, windowsHide: true }); let out = ''; child.stdout.on('data', d => { out += d; }); child.on('close', () => resolve(out)); });
      proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve)); const result = JSON.parse(run.trim().split('\n').at(-1));
      assert.match(result.fetch, /proxy/, 'the control: ' + run); assert.deepEqual(seen, [true]); assert.equal(result.known, true); assert.match(result.direct, /Call me at/);
    });
    await check('B8 protection switched on while the component is being started stops the recording', async () => {
      await mode('off'); await register('silent', {}); await app.ToolboxHooks.reconcile(); await choose('toolbox-silent'); const before = arrived('silent').length, ensure = app.ToolboxHooks.ensureForProvider;
      app.ToolboxHooks.ensureForProvider = async id => { await ensure(id); await mode('strict'); };
      try { assert.equal(codeOf(await clip()), refusedCode); } finally { app.ToolboxHooks.ensureForProvider = ensure; }
      assert.equal(arrived('silent').length, before); forget('silent'); await mode('off'); await app.ToolboxHooks.reconcile();
    });
    await check('B9 the stated component is not running: it says so instead of blaming protection', async () => {
      await mode('enhanced'); await choose('toolbox-stays'); const entry = app.toolboxServices.get('stays'), ensure = app.ToolboxHooks.ensureForProvider; app.ToolboxHooks.ensureForProvider = async () => {};
      const state = entry.state; entry.state = 'failed'; try { await closed(clip, 'stays', 'privacy.recognizer_not_ready'); } finally { entry.state = state; app.ToolboxHooks.ensureForProvider = ensure; }
    });

    // What was spoken is also text. Nobody has sent it yet, or only a corrected form of it, and the difference tells what is hidden.
    const observe = () => call('POST', '/api/audio/lexicon/observe', JSON.stringify({ sentences: [{ first: '明天请张伟来面试', text: '明天请张伟来面试' }], final: '明天请张玮来面试' }), 'application/json');
    await check('B10 learning from a correction asks no model: the misheard form next to a code would tell the name', async () => {
      await app.mutateConfig(config => { config.privacyRulesV1 = [{ id: 'name', kind: 'literal', value: '张玮', category: 'INTERNAL' }]; });
      // A word that has been learned is not asked about again, so every round starts with an empty memory and ends with its control.
      const empty = () => app.voiceLexiconUpdate(() => app.VoiceLexicon.defaultState());
      for (const level of ['basic', 'enhanced', 'strict']) {
        await empty(); await mode(level); let before = fake.requests.length; const answer = await observe(); assert.equal(answer.body.ok, true, JSON.stringify(answer)); assert.equal(fake.requests.length, before, level);
        await empty(); await mode('off'); before = fake.requests.length; await observe(); assert.equal(fake.requests.length, before + 1, 'the control: without protection it asks');
      }
    });
    await check('B11 protection switched on while the correction listens again: the model is not asked any more', async () => {
      await mode('off'); await choose('toolbox-stays'); const before = fake.requests.length, ensure = app.ToolboxHooks.ensureForProvider;
      app.ToolboxHooks.ensureForProvider = async id => { await ensure(id); await mode('strict'); };
      try { const answer = await correct(); assert.equal(answer.body.used?.llm ?? false, false, JSON.stringify(answer)); } finally { app.ToolboxHooks.ensureForProvider = ensure; }
      assert.equal(fake.requests.length, before);
    });
    await check('B12 a refusal in the last moment is told as what it is, not as "unreachable"', async () => {
      await mode('enhanced'); await choose('toolbox-stays'); const real = app.toolboxServices.get('stays'), arrayBuffer = Response.prototype.arrayBuffer, there = arrived('stays').length;
      Response.prototype.arrayBuffer = async function () { const bytes = await arrayBuffer.call(this); real.program = 'changed'; return bytes; };
      const ensure = app.ToolboxHooks.ensureForProvider; app.ToolboxHooks.ensureForProvider = async () => {}; const program = real.program;
      try { assert.equal(codeOf(await clip()), 'privacy.recognizer_not_ready'); } finally { Response.prototype.arrayBuffer = arrayBuffer; real.program = program; app.ToolboxHooks.ensureForProvider = ensure; }
      assert.equal(arrived('stays').length, there);
    });

    await check('B13 only the live recognizer waits for an update: opening says so, and whole recordings go to the other one', async () => {
      await mode('off'); await register('late', { ...said, needs: { workbench: '99.0.0' } }); await app.mutateConfig(config => { config.providers.push({ id: 'toolbox-late', type: 'openai-compat', baseUrl: AWAY + '/v1', model: 'late-live', models: [{ id: 'late-live', caps: ['asr-stream'] }] }); });
      await app.ToolboxHooks.reconcile(); await choose('toolbox-stays'); await app.mutateConfig(config => { config.asrStreamProviderId = 'toolbox-late'; config.asrStreamModel = 'late-live'; });
      for (const level of ['off', 'strict']) { await mode(level); const before = outside.length; assert.equal(codeOf(await open()), 'asr.component_waiting', level); assert.equal((await clip()).status, 200, level); assert.equal(outside.length, before); }
      forget('late'); await app.ToolboxHooks.reconcile(); await choose('toolbox-stays');
    });

    // C: the other channels, with a stated local component present. It opens nothing for them.
    await check('C1 a recording or a video for the main model itself is refused', async () => {
      const config = await app.readConfig(), provider = config.providers.find(p => p.id === 'main');
      const turn = app.createRecordingTurn({ adapter: { audio: ['wav'], video: false }, provider, model: 'synthetic', sessionId: 's', config, warn() {} }), before = fake.requests.length;
      await assert.rejects(async () => turn.attachments([{ kind: 'audio', name: 'note.wav', path: path.join(work, 'note.wav'), size: SPOKEN.length }]), e => e.code === refusedCode);
      await assert.rejects(app.providerUploadVideo({ chatUrl: AWAY + '/v1/responses', headers: {} }, new Blob([SPOKEN]), 'mp4'), e => e.code === refusedCode);
      assert.equal(fake.requests.length, before);
    });
    for (const [name, args] of [['media_generate', { kind: 'speech', prompt: 'x', dest: 'x.mp3' }], ['motion_build', { path: 'note.wav', dest: 'm' }], ['motion_search', { path: 'motions', query: 'walk' }]]) await check('C2 ' + name + ' is refused', async () => {
      const before = outside.length, result = await app.toolCall(name, args, { config: await app.readConfig(), session: { id: 'c2', cwd: work }, sessionId: 'c2' }).catch(error => ({ code: error.code, error: error.message }));
      assert.match(JSON.stringify(result), /privacy\./); assert.equal(outside.length, before);
    });
    await check('C3 without protection everything is as before: also a recognizer on the net', async () => {
      await mode('off'); await choose('cloud'); const before = outside.length; assert.equal((await clip()).body.text, 'from outside'); assert.equal(outside.length, before + 1); assert.ok(outside.at(-1).body.includes('SYNTHETIC-SPOKEN-BYTES'));
      const answer = await correct(); assert.equal(answer.body.used.llm, true, 'the model corrects again');
    });
  } catch (error) { t.fail('fatal: ' + (error.stack || error)); }
  finally {
    for (const name of fs.readdirSync(registry)) fs.rmSync(path.join(registry, name));
    app.invalidateToolboxCache(); await app.ToolboxHooks.stopAll().catch(() => {}); for (const child of children) killOwnTree(child);
    if (fake) await fake.close(); away.closeAllConnections(); routes.closeAllConnections(); await Promise.all([new Promise(r => away.close(r)), new Promise(r => routes.close(r))]);
    await new Promise(r => setTimeout(r, 500)); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    t.done();
  }
})();
