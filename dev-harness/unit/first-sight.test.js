'use strict';
// 3.5 (快2): after a start the list, a thread and the state of the program do not wait for `claude --version` and
// `kimi --version`. The two looks are held here for as long as the test wants: no clock, no program is started.
require('../lib/self-isolate-home');
const { test, before, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-first-sight-'));
for (const key of ['WIN_CLAUDE_WORKBENCH_HOME', 'RUYI_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const CONFIG = path.join(HOME, 'config.json');
const settings = { configSchema: 12, stewardEnabledV1: false, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false } };
fs.writeFileSync(CONFIG, JSON.stringify(settings));
const { loadServerInternals } = require('../lib/server-internals');
const s = loadServerInternals(['serveApi', 'createSession', 'updateSessionMeta', 'handleApi', 'beginBootCliPathProbes', 'finishBootCliPathProbes', 'invalidateSessionIndex', 'flushWorkbenchLogs', 'RUNTIME', 'sendError'], { withEval: true });
let server, thread, looks;
const read = async route => {
  const answer = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { headers: { 'x-wcw-token': 't' } });
  return { status: answer.status, text: await answer.text() };
};
const get = async route => JSON.parse((await read(route)).text);
before(async () => {
  s.RUNTIME.token = 't';
  s.__eval("_claudePathProbe = { at: Date.now(), value: '' }; _agentCliPathProbe.set('kimi', { at: Date.now(), value: '' }); detectDesktopMcp = () => null;");   // the programs of this computer stay out of it
  thread = (await s.createSession({ title: 'Of yesterday', cwd: HOME, engineRoute: { engine: 'openai', providerId: 'p', model: 'm' } })).id;
  await s.updateSessionMeta(thread, { permissionMode: 'plan' });
  server = http.createServer((req, res) => { Promise.resolve(s.serveApi(req, res, req.url.split('?')[0])).catch(error => s.sendError(res, error)); });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  // From here on both programs are looked for, and neither answers.
  looks = s.__eval(`(() => {
    const looks = [];
    detectClaudePathUncachedAsync = () => new Promise(resolve => looks.push(resolve));
    detectAgentCliPathUncachedAsync = () => new Promise(resolve => looks.push(resolve));
    probeAgentCliLauncherAsync = async () => true;
    return looks;
  })()`);
  s.__eval('_claudePathProbe = null; _agentCliPathProbe.clear();');
  s.beginBootCliPathProbes(); s.finishBootCliPathProbes();
  await new Promise(go => setImmediate(go));
  assert.equal(looks.length, 2);
});
after(async () => { for (const answer of looks || []) answer(''); server.closeAllConnections(); server.close(); await s.flushWorkbenchLogs(); fs.rmSync(HOME, { recursive: true, force: true }); });

test('the list is built from the files and the thread is read while both programs are looked for', async () => {
  await s.invalidateSessionIndex();   // as every start does; writing the new list reads the settings again
  assert.deepEqual((await get('/api/sessions')).sessions.map(row => row.id), [thread]);
  assert.deepEqual((await get('/api/missions?limit=200')).missions.map(row => row.sessionId), [thread], 'the column on the left');
  const opened = await get(`/api/sessions/${thread}?view=transcript`);
  assert.equal(opened.session.title, 'Of yesterday'); assert.equal(Object.hasOwn(opened.session, 'providerHistory'), false);
});

test('the status says that it is still looking: neither found nor missing', async () => {
  const status = await get('/api/status');
  assert.equal(status.ok, true); assert.equal(status.agentCliSearching, true);
  assert.match(status.health.find(row => row.id === 'agent-cli').detail, /\(detecting…\)$/);
  assert.equal(Object.hasOwn(JSON.parse(fs.readFileSync(CONFIG, 'utf8')), 'claudePath'), false, 'what is not known yet is not written down');
});

// Windows does not rename a folder while a file in it is open, and the program may just be writing its list there.
async function rename(from, to) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(from, to); }
    catch (error) { if (i >= 100 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error; await new Promise(go => setTimeout(go, 50)); }
  }
}
test('no thread at all, and settings that cannot be read, are answered as well', async () => {
  const kept = path.join(HOME, 'sessions'), aside = path.join(HOME, 'aside');
  await rename(kept, aside);
  try { await s.invalidateSessionIndex(); assert.deepEqual((await get('/api/sessions')).sessions, []); }
  finally { fs.rmSync(kept, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); await rename(aside, kept); await s.invalidateSessionIndex(); }
  const good = fs.readFileSync(CONFIG, 'utf8');
  fs.writeFileSync(CONFIG, '{ "configSchema": 12, "defaultWorkspace": ');
  try { assert.equal((await get('/api/status')).ok, true); assert.equal((await get('/api/sessions')).sessions.length, 1); }
  finally { fs.writeFileSync(CONFIG, good); }
});

test('a line of the list asks for the head of a thread and gets no message', async () => {
  const { view, session, displayTitle } = await get(`/api/sessions/${thread}?view=head`);
  assert.equal(view, 'head'); assert.equal(displayTitle, 'Of yesterday');
  assert.equal(session.permissionMode, 'plan'); assert.deepEqual(session.engineRoute, { engine: 'openai', providerId: 'p', model: 'm' });
  for (const key of ['messages', 'providerHistory']) assert.equal(Object.hasOwn(session, key), false, key);
  assert.equal((await read('/api/sessions/sess_missing?view=head')).status, 404);
});

test('answers carry no indentation', async () => { assert.equal((await read('/api/sessions')).text.includes('\n'), false); });

test('once the programs have answered, the status has them', async () => {
  looks[0]('C:\\found\\claude.exe'); looks[1]('');
  let status; for (let i = 0; i < 100; i++) { status = await get('/api/status'); if (!status.agentCliSearching) break; await new Promise(go => setTimeout(go, 20)); }
  assert.equal(status.agentCliSearching, undefined); assert.equal(status.detectedClaudePath, 'C:\\found\\claude.exe'); assert.equal('detectedKimiPath' in status, false, 'a program that is not started any more is not looked for');
  assert.equal(status.health.find(row => row.id === 'agent-cli').ok, true);
});
