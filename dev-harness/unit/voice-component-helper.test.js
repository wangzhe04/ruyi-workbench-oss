'use strict';
// How the voice component deals with a speech helper that is blocked, slow or speaks another code page. The tests with
// PowerShell need Windows; the others use a small Node script in its place.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), childProcess = require('node:child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-voice-helper-'));
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
const file = path.join(__dirname, '..', '..', 'ruyi-workbench', 'components', 'voice', 'lib', 'speech.js'), spawn = childProcess.spawn;
// speech.js as if this computer started the helper differently.
function speechWith(change) {
  childProcess.spawn = (command, args, options) => spawn(...change(command, [...args], options), options);
  delete require.cache[require.resolve(file)];
  try { return require(file).Speech; } finally { childProcess.spawn = spawn; }
}
const helper = (name, body) => { const at = path.join(root, name + '.js'); fs.writeFileSync(at, body); return at; };
const reason = promise => promise.then(() => assert.fail('should fail'), e => e);

for (const mode of ['ConstrainedLanguage', 'missing', 'exit']) test('PowerShell that is ' + mode + ' gives a reason a person can act on', { skip: process.platform !== 'win32' && 'needs Windows', timeout: 120000 }, async () => {
  delete process.env.RUYI_VOICE_HELPER;
  const Speech = speechWith((command, args) => {
    if (mode === 'missing') return ['C:\\nowhere\\powershell.exe', args];
    args[args.length - 1] = mode === 'exit' ? 'exit 7' : "$ExecutionContext.SessionState.LanguageMode='" + mode + "'; " + args[args.length - 1];
    return [command, args];
  });
  const e = await reason(new Speech().voices());
  assert.equal(e.code, 'speech_blocked');
  assert.match(e.message, /PowerShell is restricted or blocked/);
  assert.match(e.message, /administrator/);
  assert.match(e.message, /^[\x20-\x7e]+$/, 'no broken characters: ' + e.message);
});

test('PowerShell keeps its own files out of the program folder', { skip: process.platform !== 'win32' && 'needs Windows', timeout: 120000 }, async () => {
  delete process.env.RUYI_VOICE_HELPER;
  // Like a computer where AppData\\Local does not exist: PowerShell then writes its module cache relative to where it stands.
  const empty = path.join(root, 'no-profile'), work = path.join(root, 'work'), program = path.join(root, 'program'); fs.mkdirSync(empty); fs.mkdirSync(program); fs.writeFileSync(path.join(empty, 'AppData'), '');
  const kept = Object.fromEntries(['USERPROFILE', 'LOCALAPPDATA', 'APPDATA'].map(k => [k, process.env[k]])), at = process.cwd();
  Object.assign(process.env, { USERPROFILE: empty, LOCALAPPDATA: path.join(empty, 'AppData', 'Local'), APPDATA: path.join(empty, 'AppData', 'Roaming') });
  try {
    process.chdir(program);
    const { cwd, env } = await new Promise((resolve, reject) => {
      const Speech = speechWith((command, args, options) => { resolve(options); return [command, args]; }), speech = new Speech({ workDir: work });
      speech.voices().then(() => speech.close(), reject);
    });
    assert.equal(cwd, work);
    assert.ok(path.resolve(env.PSModuleAnalysisCachePath).startsWith(work + path.sep), env.PSModuleAnalysisCachePath);
    const speech = new (speechWith((command, args) => [command, args]))({ workDir: work }); await speech.voices();
    for (let i = 0; i < 300 && !fs.existsSync(env.PSModuleAnalysisCachePath); i++) await new Promise(r => setTimeout(r, 100));
    speech.close();
    assert.ok(fs.existsSync(env.PSModuleAnalysisCachePath), 'the cache is where the component works');
    assert.deepEqual(fs.readdirSync(program), [], 'and nothing lies where the program stands');
  } finally { process.chdir(at); for (const [k, v] of Object.entries(kept)) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

test('a slow start is told as a slow start, and the helper is kept for the next try', { timeout: 60000 }, async () => {
  process.env.RUYI_VOICE_HELPER = helper('slow', `let first = true;
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => { const q = JSON.parse(line);
      setTimeout(() => process.stdout.write(JSON.stringify({ n: q.n, ok: true, voices: [{ id: 'a', name: 'Microsoft Lan', language: 'zh-CN', gender: 'female' }] }) + '\\n'), first ? 1500 : 0); first = false; }).on('close', () => process.exit(0));`);
  const Speech = speechWith((command, args) => [command, args]), speech = new Speech({ startMs: 700 });
  const e = await reason(speech.voices());
  assert.equal(e.code, 'speech_starting');
  assert.match(e.message, /still starting/);
  assert.doesNotMatch(e.message, /one line/);
  const { pid } = speech.child;
  await new Promise(r => setTimeout(r, 1300));
  const at = Date.now(), voices = await speech.voices();
  assert.equal(voices[0].name, 'Microsoft Lan');
  assert.ok(Date.now() - at < 100, 'the answer that came late is used');
  assert.equal(speech.child.pid, pid, 'the same helper');
  speech.close();
});

test('a long line that starts the helper keeps the time a long line needs', { timeout: 60000 }, async () => {
  process.env.RUYI_VOICE_HELPER = helper('long', `require('node:readline').createInterface({ input: process.stdin }).on('line', line => { const q = JSON.parse(line);
    setTimeout(() => process.stdout.write(JSON.stringify({ n: q.n, ok: true }) + '\\n'), 3000); }).on('close', () => process.exit(0));`);
  const Speech = speechWith((command, args) => [command, args]), speech = new Speech({ startMs: 1500, lineMs: 1000 });
  assert.equal((await speech.speak({ text: 'x'.repeat(100), voice: 'a' })).ok, true);   // 100 characters: six seconds more
  speech.close();
});

test('a helper that ends in the middle says so without the bytes of another code page', { timeout: 60000 }, async () => {
  process.env.RUYI_VOICE_HELPER = helper('dies', `require('node:readline').createInterface({ input: process.stdin }).on('line', line => { const q = JSON.parse(line);
    if (q.do === 'voices') return process.stdout.write(JSON.stringify({ n: q.n, ok: true, voices: [{ id: 'a', name: 'Lan', language: 'zh-CN' }] }) + '\\n');
    process.stderr.write(Buffer.from([0xb4, 0xed, 0xce, 0xf3]), () => process.exit(5)); });`);
  const Speech = speechWith((command, args) => [command, args]), speech = new Speech();
  await speech.voices();
  const e = await reason(speech.speak({ text: 'x', voice: 'a' }));
  assert.equal(e.code, 'speech_stopped');
  assert.match(e.message, /exit code 5/);
  assert.match(e.message, /^[\x20-\x7e]+$/);
});
