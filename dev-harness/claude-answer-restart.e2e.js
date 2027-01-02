'use strict';
// The person has answered a question of Claude Code, the answer is on its way, and Ruyi itself is gone at that moment. Whether the model had it nobody can know. After the start the thread has the
// answer, and says so; it is not given a second time by itself; and when the person says it again it goes once, with a word that it may be a repeat, and the question counts as answered.
require('./lib/self-isolate-home.js');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path'), cp = require('child_process');
const { createRunner } = require('./lib/harness'), { releaseEnvironment } = require('./lib/release-checks'), { killOwnTree } = require('./lib/kill-own-tree'), { getFreePort } = require('./free-port.js');
const t = createRunner('CLAUDE ANSWER RESTART'), { ok } = t, sleep = ms => new Promise(done => setTimeout(done, ms));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-answer-restart-')), DATA = path.join(ROOT, 'data'), HEARD = path.join(ROOT, 'heard'), FAKE = path.join(ROOT, 'claude.cjs');
const ANSWER = 'Which colour?: Blue', times = (text, part) => text.split(part).length - 1;

// Plays Claude Code: the first one asks, takes the answer and goes silent while its model is at it. Every later one answers.
const CLAUDE = String.raw`'use strict'; const fs = require('fs'), heard = process.env.ANSWER_HEARD, no = fs.existsSync(heard) ? 1 : 0;
const emit = row => process.stdout.write(JSON.stringify({ session_id: 'claude-native', ...row }) + '\n'), says = (id, part) => emit({ type: 'assistant', message: { id, model: 'claude-test', role: 'assistant', content: [part] } });
let lines = 0;
require('readline').createInterface({ input: process.stdin }).on('close', () => { if (no) process.exit(0); }).on('line', line => {
  const row = JSON.parse(line);
  if (row.type === 'control_request') return emit({ type: 'control_response', response: { subtype: 'success', request_id: row.request_id, response: {} } });
  if (row.type !== 'user') return; lines++;
  fs.appendFileSync(heard, JSON.stringify(row.message.content.map(part => part.text || '').join('|')) + '\n');
  if (!no && lines === 2) return emit({ type: 'system', subtype: 'status', status: 'requesting' });
  emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' }); emit({ type: 'system', subtype: 'status', status: 'requesting' });
  if (!no) return says('q1', { type: 'tool_use', id: 'call1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which colour?', options: [{ label: 'Blue' }, { label: 'Green' }] }] } });
  says('w1', { type: 'text', text: 'Done.' }); emit({ type: 'result', subtype: 'success', is_error: false, result: 'Done.', duration_ms: 5, num_turns: 1, usage: { input_tokens: 10, output_tokens: 7 } });
});
`;
let port, server, token;
function call(method, route, body, onRow) {
  return new Promise((resolve, reject) => {
    const raw = body ? JSON.stringify(body) : '', rows = []; let text = '', rest = '';
    const req = http.request({ host: '127.0.0.1', port, path: route, method, headers: { ...(raw ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } : {}), ...(token ? { 'x-wcw-token': token } : {}) } }, res => {
      res.setEncoding('utf8'); res.on('error', () => resolve({ status: 0, rows }));
      res.on('data', chunk => { text += chunk; if (!onRow) return; rest += chunk; for (let at; (at = rest.indexOf('\n')) >= 0; rest = rest.slice(at + 1)) { try { const row = JSON.parse(rest.slice(0, at)); rows.push(row); onRow(row); } catch { /* not a row */ } } });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* a stream */ } resolve({ status: res.statusCode, json, rows }); });
    });
    req.on('error', onRow ? () => resolve({ status: 0, rows }) : reject); if (raw) req.write(raw); req.end();
  });
}
async function start() {
  const runtime = path.join(DATA, 'runtime.json'); fs.rmSync(runtime, { force: true }); token = '';
  server = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: path.resolve(__dirname, '..', 'ruyi-workbench'), windowsHide: true, stdio: 'ignore',
    env: { ...releaseEnvironment(path.join(ROOT, 'home'), DATA), WCW_FAKE_CLAUDE: FAKE, ANSWER_HEARD: HEARD } });
  for (let i = 0; i < 300 && !token; i++) { await sleep(100); if ((await call('GET', '/health').catch(() => null))?.status === 200) try { token = JSON.parse(fs.readFileSync(runtime, 'utf8')).token || ''; } catch { /* not yet */ } }
  return !!token;
}
const gone = async () => { const child = server, left = new Promise(done => child.exitCode === null && child.signalCode === null ? child.once('exit', done) : done()); killOwnTree(child); await left; };
const heard = () => fs.readFileSync(HEARD, 'utf8').trim().split('\n').map(JSON.parse);
(async () => {
  try {
    fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(FAKE, CLAUDE); port = await getFreePort();
    fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ configSchema: 7, activeProvider: '', engineMode: 'interactive', permissionMode: 'bypass', includeWorkbenchMcp: false, providers: [] }));
    ok(await start(), 'the server is up');
    let id = '', taken = null;
    void call('POST', '/api/chat/stream', { message: 'Paint the wall.' }, row => {
      if (row.type === 'session') id ||= row.session.id;
      if (row.type === 'ask_user') taken ||= call('POST', '/api/chat/answer', { sessionId: id, questionId: row.questionId || row.id, content: ANSWER, answers: [{ question: 'Which colour?', answer: ['Blue'] }] });
    });
    for (let i = 0; i < 300 && !(taken && fs.existsSync(HEARD) && heard().length === 2); i++) await sleep(100);
    const receipt = await taken; ok(receipt?.status === 200 && receipt.json.pendingDelivery === true && receipt.json.delivered === false, 'the answer is taken and is on its way');
    ok(times(heard()[1] || '', 'Blue') === 1, 'Claude Code was given it once'); await gone();

    ok(await start(), 'the server is up again');
    const thread = async () => (await call('GET', '/api/sessions/' + id)).json.session, said = session => session.messages.filter(row => row.content === ANSWER).map(row => row.unheard);
    const decision = () => fs.readFileSync(path.join(DATA, 'sessions', id + '.interventions.ndjson'), 'utf8').trim().split('\n').map(JSON.parse).filter(row => row.type === 'question').at(-1).status;
    ok(JSON.stringify(said(await thread())) === '["maybe"]', 'the thread has the answer, and that nobody knows whether it was read');
    for (let i = 0; i < 50 && decision() === 'applying'; i++) await sleep(100); ok(decision() === 'indeterminate', 'the question does not say that it was answered: ' + decision());
    const send = message => call('POST', '/api/chat/stream', { sessionId: id, message }, () => {});
    await send('Go on.'); ok(heard().length === 3 && heard()[2].includes('Go on.') && times(heard()[2], ANSWER) === 0, 'the next message does not give it a second time by itself');
    ok(JSON.stringify(said(await thread())) === '["maybe"]' && decision() === 'indeterminate', 'and it goes on saying that it is not certain');
    await send(ANSWER); ok(heard().length === 4 && times(heard()[3], ANSWER) === 1 && heard()[3].includes('可能已经给过'), 'said again by the person it goes once, as a possible repeat');
    for (let i = 0; i < 50 && decision() !== 'answered'; i++) await sleep(100);
    ok(decision() === 'answered' && !said(await thread()).some(Boolean), 'and now the question is answered');
  } catch (error) { t.fail(error.stack || String(error)); } finally { await gone().catch(() => {}); if (!t.failures) fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); t.done({ exit: true }); }
})();
