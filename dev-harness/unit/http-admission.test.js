'use strict';
// Every request passes one place before anything is done for it. While a backup, a switch or a move pauses the program,
// new requests are turned away there; what running work still needs to come to its end gets through. The requests go
// through the real router (handleApi), so it does not matter to this file in which module that place is.
require('../lib/self-isolate-home');
const { test, before, after, afterEach } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), { EventEmitter } = require('node:events');
const { home, serve } = require('../lib/data-backup-server'), { startFakeProvider, textFrames, toolCallFrames } = require('../lib/fake-openai-provider'), { loadDataBackup } = require('../lib/data-backup-modules');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi 闸门-')), PUBLIC = path.join(__dirname, '../../ruyi-workbench/app/public');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), path.join(root, 'data')));
// The installed Claude Code and Kimi are not needed here; asking them for their version takes seconds.
const CLI = ['claude', 'claude.cmd', 'claude.exe', 'kimi', 'kimi.cmd', 'kimi.exe'];
process.env.PATH = process.env.PATH.split(path.delimiter).filter(dir => !CLI.some(name => fs.existsSync(path.join(dir, name)))).join(path.delimiter);
const app = require('../lib/server-internals').loadServerInternals(['paths', 'RUNTIME', 'ensureDirs', 'handleApi', 'sendError', 'WorkDataMaintenanceHooks', 'InternalMcpHooks', 'createSession',
  'recordSessionExecutionOwner', 'registerSessionExecutionChild', 'sessionExecutionSnapshot', 'turnSettlers', 'activeChildren', 'activeAgentRuns', 'shellSessions',
  'requestNativePermission', 'registerUserQuestion', 'requestPlanApproval', 'registerIntervention', 'pendingPermissions', 'pendingQuestions', 'pendingPlans']);
const gate = app.WorkDataMaintenanceHooks, TOKEN = 'synthetic-page-token', LIMIT = 65536; let server;

// The server as the program makes it. Each answer says whether the body of its request had been looked at by then.
before(async () => {
  await app.ensureDirs();
  server = http.createServer(async (req, res) => {
    const writeHead = res.writeHead; res.writeHead = (...args) => { res.setHeader('x-body-read', String(req.readableDidRead)); return writeHead.apply(res, args); };
    try { await app.handleApi(req, res, new URL(req.url, 'http://x').pathname); } catch (error) { app.sendError(res, error); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); Object.assign(app.RUNTIME, { token: TOKEN, host: '127.0.0.1', port: server.address().port });
  const from = Date.now(); await paused(({ quiet }) => quiet()); emptyPause = Date.now() - from;
});
// Also after a failure nothing is left that would hold up the next pause or keep this process alive.
afterEach(() => {
  server.closeAllConnections(); for (const row of app.activeChildren.values()) row.child.emit('close', 0);
  for (const map of [app.pendingPermissions, app.pendingQuestions, app.pendingPlans]) { for (const row of map.values()) clearTimeout(row.timer); map.clear(); }
  for (const map of [app.turnSettlers, app.activeChildren, app.activeAgentRuns, app.shellSessions]) map.clear();
});
// The pause itself knows when the last write is on the disk; only then can the folder go.
after(async () => { await paused(({ quiet }) => quiet()); await new Promise(resolve => server.close(resolve)); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });

// A request whose body is sent by the test, piece by piece. `answer` settles when the response has ended. Pages keep
// their connection open, so this does it too.
function open(method, route, { length, headers = {}, token = TOKEN, port = app.RUNTIME.port, onText } = {}) {
  const wanted = Promise.withResolvers(), late = setTimeout(() => wanted.reject(Error(`no answer to ${method} ${route} for a minute`)), 60000); wanted.promise.catch(() => {}).finally(() => clearTimeout(late));
  const req = http.request({ host: '127.0.0.1', port, method, path: route, agent: false, headers: { connection: 'keep-alive', 'x-wcw-token': token, ...(length === undefined ? {} : { 'content-length': length }), ...headers } }, res => {
    const parts = [], raw = () => Buffer.concat(parts).toString('utf8'); res.on('data', part => { parts.push(part); onText?.(raw()); }); res.on('error', wanted.reject);
    res.on('end', () => { let value = null; try { value = JSON.parse(raw()); } catch { /* not JSON */ } wanted.resolve({ status: res.statusCode, value, raw: raw(), code: value?.error?.code || '', bodyRead: res.headers['x-body-read'] }); });
  });
  req.on('error', wanted.reject); return { req, answer: wanted.promise };
}
function call(method, route, body, options = {}) {
  const bytes = Buffer.isBuffer(body) ? body : body === undefined ? null : Buffer.from(JSON.stringify(body)), sent = open(method, route, { ...options, ...(bytes ? { length: bytes.length } : {}) });
  sent.req.end(bytes); return sent.answer;
}
async function until(what, ready) {
  for (const end = Date.now() + 40000; Date.now() < end;) { const value = await ready(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail('never happened: ' + what);
}
// `quiet` is what a backup waits for before it copies the rest. `stillWaits` shows that it is not so far yet: a pause with
// nothing to wait for is quiet after about 0.1 s, and here it gets half a second, or five times what one took at the start.
let emptyPause = 0;
async function paused(work) {
  const lease = gate.begin(); let phase = ''; const look = () => { void lease.idle().then(now => { phase = now.phase; }, () => {}); };
  const quiet = () => { look(); return until('the program is quiet, so that the backup can go on', () => phase === 'idle'); };
  const stillWaits = async what => { look(); await new Promise(resolve => setTimeout(resolve, Math.max(500, 5 * emptyPause))); assert.equal(phase, '', 'the backup copies although ' + what); };
  try { return await work({ quiet, stillWaits }); } finally { lease.resume(); }
}
const count = () => gate.status().owners.admittedTotal, chat = title => app.createSession({ title, cwd: root });
const onDisk = () => fs.readdirSync(app.paths.data, { recursive: true }).map(name => { const stat = fs.statSync(path.join(app.paths.data, name)); return stat.isFile() ? [name, stat.size, stat.mtimeMs].join('|') : name; });

// Running work, as the pause knows it: a chat whose turn is running, its question for a permission, a team.
let turns = 0;
async function runningTurn(title) {
  const session = await chat(title), owner = { driverRunId: 'run-' + ++turns, phase: 'running', stopped: '', cancel(reason) { this.stopped = reason; } }; app.recordSessionExecutionOwner(session.id, owner);
  return { id: session.id, session, owner, end: () => app.turnSettlers.delete(session.id) };
}
// A turn that Claude Code writes: the program knows the process and gave it a signature for its tools.
async function runningCli(title) {
  const turn = await runningTurn(title), { session, owner } = turn, child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, pid: 0 }), reg = { child, kind: 'claude', state: 'running', exited: false, session };
  const grant = app.InternalMcpHooks.create({ session, executionOwner: owner, config: {}, packs: [] }); app.registerSessionExecutionChild(turn.id, reg, owner); app.InternalMcpHooks.bind(grant, reg, owner);
  const signature = app.InternalMcpHooks.launchEnv(grant).RUYI_INTERNAL_MCP_CAP, signed = (cap = signature) => ({ headers: { 'x-ruyi-internal-mcp-cap': cap } });
  return { signed, tool: (name, args, cap) => call('POST', '/api/mcp/internal/request', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, signed(cap)),
    close: () => { child.emit('close', 0); app.activeChildren.delete(turn.id); turn.end(); } };
}
function askToWrite({ id, owner }) { const events = [], answer = app.requestNativePermission(id, 'file_write', { path: 'a.txt' }, row => events.push(row), 0, 'edit', undefined, { owner }); return { id: events[0].requestId, answer, decided: () => events.length > 1 }; }
function team(id, sessionId, taskPool = []) {
  const live = { run: { id, sessionId, status: 'running', nodes: [], taskPool, eventSeq: 0 }, ctrl: new AbortController(), nodeControls: new Map(), resumeWaiters: [], paused: false, stopRequested: false, closing: false };
  app.activeAgentRuns.set(id, live); return live;
}

test('during a pause nothing new gets in: chats, settings, uploads and lists are refused before their body is read, and all of it works again afterwards', async () => {
  const { id } = await chat('Vorher'); assert.equal((await call('GET', '/api/sessions')).status, 200);
  await paused(async ({ quiet }) => {
    await quiet(); const admitted = count(), files = onDisk();
    // Reading is refused as well: a list repairs its index on the way.
    for (const [method, route, body] of [['POST', '/api/sessions', { title: 'Zu früh' }], ['POST', '/api/config', { agentAutoWake: false }], ['POST', '/api/chat/stream', { sessionId: id, message: 'los' }], ['POST', '/api/upload', Buffer.alloc(200000, 97)],
      ['POST', '/api/steer', { sessionId: id, text: 'und' }], ['PATCH', '/api/sessions/' + id, { title: 'Anders' }], ['DELETE', '/api/sessions/' + id], ['GET', '/api/sessions'], ['GET', '/api/sessions/' + id], ['GET', '/api/status']]) {
      const answer = await call(method, route, body), name = method + ' ' + route;
      assert.equal(answer.status, 409, name + ' got in: ' + answer.raw.slice(0, 200)); assert.equal(answer.bodyRead, 'false', name + ': its body was read although it was refused');
    }
    assert.equal(count(), admitted, 'a refused request counts as work'); assert.deepEqual(onDisk().filter(row => !files.includes(row)), [], 'the data changed while it was being copied');
  });
  const later = await call('POST', '/api/sessions', { title: 'Nachher' }); assert.equal(later.status, 200, later.raw); assert.ok(fs.existsSync(path.join(app.paths.sessions, later.value.session.id + '.json')));
});

test('the page can say why a request was refused, in both languages, and locks the message box', async () => {
  const load = file => import('data:text/javascript;base64,' + fs.readFileSync(path.join(PUBLIC, 'js', file)).toString('base64')), { apiErrorCopyKey } = await load('api-error-i18n.js'), { isMaintenanceFailureCode } = await load('work-data-maintenance-gate.js');
  const [{ code }, late] = await paused(async () => [await call('POST', '/api/chat/stream', { message: 'los' }), await call('POST', '/api/permission/decision', { requestId: 'perm_unknown', behavior: 'allow' })]);
  for (const lang of ['zh-CN', 'en-US']) for (const refused of [code, late.code]) assert.ok(JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', lang + '.json'), 'utf8'))[apiErrorCopyKey(refused)]?.length > 12, `no ${lang} text for "${refused}"`);
  assert.ok(isMaintenanceFailureCode(code), `the message box does not know "${code}" and stays open`);
});

test('during a pause the page can ask whether new work is taken in, and that neither counts as work nor holds the pause up', async () => {
  const ask = async (options = {}) => call('GET', '/api/data-backup/status?brief=1', undefined, options), open = { phase: 'open', accepting: true }; assert.deepEqual((await ask()).value, { ok: true, maintenance: open, job: null, restart: null });
  await paused(async ({ quiet }) => {
    const admitted = count(); assert.deepEqual((await ask()).value.maintenance, { phase: 'waiting', accepting: false }); await quiet(); assert.deepEqual((await ask()).value, { ok: true, maintenance: { phase: 'idle', accepting: false }, job: null, restart: null });
    const whole = await call('GET', '/api/data-backup/status'); assert.equal(whole.status, 200, whole.raw); assert.deepEqual(whole.value.maintenance, { phase: 'idle', accepting: false }); assert.ok(whole.value.place.start, 'the settings page needs the rest as well');
    assert.equal((await ask({ token: 'guessed' })).status, 403); assert.equal(count(), admitted, 'asking counts as work');
  });
  assert.deepEqual((await ask()).value.maintenance, open);
});

test('a page without the token is turned away as always, also during a pause, and is never counted as work', async () => {
  const question = askToWrite(await runningTurn('Fremd')), stranger = { token: 'guessed', headers: { origin: 'http://127.0.0.1:' + app.RUNTIME.port } };
  const knock = async () => {
    const admitted = count();
    for (const [route, body] of [['/api/config', { agentAutoWake: false }], ['/api/permission/decision', { requestId: question.id, behavior: 'allow' }]]) { const answer = await call('POST', route, body, stranger); assert.equal(answer.status, 403, route + ': ' + answer.raw); assert.equal(answer.bodyRead, 'false', route); }
    assert.equal(count(), admitted, 'a stranger can hold up a backup'); assert.equal(question.decided(), false, 'a stranger answered the question');
  };
  await knock(); await paused(knock);
});

test('the pause waits for everything that was let in, until it is answered: a new chat that is just being saved is part of the backup', async () => {
  const body = Buffer.from(JSON.stringify({ title: 'Mitten im Speichern', cwd: root })), sent = open('POST', '/api/sessions', { length: body.length }); sent.req.write(body.subarray(0, 9));
  await until('the request counts as work', () => gate.status().owners.open.some(row => row.kind === 'http'));
  await paused(async ({ quiet, stillWaits }) => {
    assert.equal((await call('GET', '/api/sessions')).status, 409, 'the pause is not on'); await stillWaits('a new chat is still being saved');
    sent.req.end(body.subarray(9)); const answer = await sent.answer; assert.equal(answer.status, 200, answer.raw);
    await quiet(); assert.ok(fs.existsSync(path.join(app.paths.sessions, answer.value.session.id + '.json')), 'the chat is missing in the backup'); assert.deepEqual(gate.status().owners.open, []);
  });
});

test('the pause also waits for a tool that outlives its turn: Claude Code is gone already, but its last tool still writes a file', async t => {
  const cli = await runningCli('Abgebrochen'), file = path.join(root, 'spät.txt'), io = require('node:fs/promises'), realpath = io.realpath, goOn = Promise.withResolvers(); let held = false;
  // The tool stands still where it looks at its path. From the first write on, the list of writes would hold up the pause as well.
  t.mock.method(io, 'realpath', async (asked, ...rest) => { if (asked === file) { held = true; await goOn.promise; } return realpath(asked, ...rest); });
  try {
    void cli.tool('file_write', { path: file, content: 'noch da' }); await until('the tool has begun', () => held); cli.close();
    await paused(async ({ quiet, stillWaits }) => {
      await stillWaits('a tool of a turn that has ended is still at work'); assert.equal(fs.existsSync(file), false);
      goOn.resolve(); await quiet(); assert.equal(fs.readFileSync(file, 'utf8'), 'noch da', 'the tool wrote nothing, so this case shows nothing');
    });
  } finally { goOn.resolve(); }
});

test('a page that is closed in the middle of sending does not hold up the pause for ever', async () => {
  const sent = open('POST', '/api/sessions', { length: 500 }); sent.req.write('{"title":'); await until('the request counts as work', () => gate.status().admitted === 1);
  await paused(async ({ quiet }) => { sent.req.destroy(); await quiet(); });
});

test('open questions can still be answered during a pause; otherwise the work it waits for would never end', async () => {
  const turn = await runningTurn('Fragt'), { id, owner } = turn, write = askToWrite(turn), inbox = askToWrite(turn), options = [{ label: 'Rot' }, { label: 'Blau' }]; let planId, answered;
  const plan = app.requestPlanApproval(id, 'PLAN: eins', row => { planId ||= row.planId; }, 0, { owner }), questionId = app.registerUserQuestion(id, 'call_1', [{ question: 'Welche Farbe?', options }], () => {}, 600000, value => { answered = value; return true; }, '', { owner });
  await paused(async ({ quiet }) => {
    const pass = async (route, body) => { const answer = await call('POST', route, body); assert.equal(answer.status, 200, route + ' did not get through: ' + answer.raw); return answer.value; };
    await pass('/api/permission/decision', { requestId: write.id, behavior: 'allow' }); assert.equal((await write.answer).behavior, 'allow');
    await pass(`/api/missions/${id}/interventions/${inbox.id}/decision`, { action: 'deny', expectedVersion: 0, idempotencyKey: 'k1' }); assert.equal((await inbox.answer).behavior, 'deny', 'the answer from the inbox');
    assert.ok((await pass('/api/question/heartbeat', { sessionId: id, questionId })).deadlineAt > Date.now(), 'a long answer that is being typed keeps its question');
    await pass('/api/chat/answer', { sessionId: id, questionId, answers: [{ question: 'Welche Farbe?', answer: 'Blau' }] }); assert.match(answered.content, /Blau/);
    await pass('/api/plan/decision', { sessionId: id, planId, decision: 'approve' }); assert.equal((await plan).decision, 'approve');
    turn.end(); await quiet();
  });
});

test('the stop buttons of running work and the proposals of a running team work during a pause', async () => {
  const { id, owner } = await runningTurn('Läuft'), proposal = name => ({ id: name, status: 'proposed', task: 'mehr', proposedBy: 'a' }), one = team('run_eins', id, ['pool-1', 'pool-2', 'pool-3', 'pool-4'].map(proposal)), two = team('run_zwei', id);
  for (const { id: name } of one.run.taskPool) app.registerIntervention(id, 'pool', name, { runId: 'run_eins', task: 'mehr' });
  app.shellSessions.set('shell_eins', { sessionId: id, running: true, mode: 'background', child: null, buf: '', baseOffset: 0, startedAt: Date.now(), lastUsedAt: Date.now() });
  await paused(async () => {
    const pass = async (route, body) => { const answer = await call('POST', route, body); assert.equal(answer.status, 200, route + ' ' + JSON.stringify(body) + ' did not get through: ' + answer.raw); };
    await pass('/api/agent-runs/run_eins', { sessionId: id, action: 'pool_reject', poolId: 'pool-1' }); await pass(`/api/missions/${id}/interventions/pool-2/decision`, { action: 'reject', expectedVersion: 0, idempotencyKey: 'k2' });
    await pass('/api/agent-runs/run_eins', { sessionId: id, action: 'pool_approve', poolId: 'pool-3' }); await pass(`/api/missions/${id}/interventions/pool-4/decision`, { action: 'approve', expectedVersion: 0, idempotencyKey: 'k3' });
    assert.deepEqual(one.run.taskPool.map(row => row.status), ['rejected', 'rejected', 'materialized', 'materialized']); assert.equal(one.run.nodes.length, 2, 'the team got the work that was agreed to');
    await pass('/api/agent-runs/run_eins', { sessionId: id, action: 'stop' }); assert.equal(one.ctrl.signal.aborted, true, 'the team goes on');
    await pass(`/api/sessions/${id}/background/stop`, { id: 'run:run_zwei' }); assert.equal(two.stopRequested, true, 'the team in the background goes on');
    await pass(`/api/sessions/${id}/background/stop`, { id: 'shell:shell_eins' }); assert.equal(app.shellSessions.has('shell_eins'), false, 'the command goes on');
    await pass('/api/stop', { sessionId: id, expectedExecution: app.sessionExecutionSnapshot(id) }); assert.equal(owner.stopped, 'stopped', 'the answer is still being written');
  });
});

test('an answer or stop that belongs to nothing that is still running is refused, and nothing is decided by it', async () => {
  const turn = await runningTurn('Meins'), other = await runningTurn('Anderes'), { id } = turn, question = askToWrite(turn), past = { ...app.sessionExecutionSnapshot(id), driverRunId: 'run-0' };
  const run = '/api/agent-runs/run_eins', live = team('run_eins', id, [{ id: 'pool-9', status: 'proposed' }, { id: 'pool-8', status: 'rejected' }]); app.shellSessions.set('shell_alt', { sessionId: id, running: false, buf: '' });
  const refused = async (what, route, body) => { const admitted = count(), answer = await call('POST', route, body); assert.equal(answer.status, 409, what + ' got in: ' + answer.raw.slice(0, 200)); assert.equal(count(), admitted, what + ' counts as work'); };
  await paused(async () => {
    await refused('an answer to a question that is gone', '/api/permission/decision', { requestId: 'perm_unknown', behavior: 'allow' }); await refused('an answer without a question', '/api/chat/answer', {});
    await refused('an answer in the name of another chat', '/api/permission/decision', { sessionId: other.id, requestId: question.id, behavior: 'allow' });
    await refused('an answer from the inbox of another chat', `/api/missions/${other.id}/interventions/${question.id}/decision`, { action: 'allow', expectedVersion: 0, idempotencyKey: 'k' });
    await refused('the stop of a turn that is over', '/api/stop', { sessionId: id, expectedExecution: past }); await refused('the stop of the team of another chat', run, { sessionId: other.id, action: 'stop' });
    for (const action of ['resume', 'retry_node', 'steer_node']) await refused('new work for a team: ' + action, run, { sessionId: id, action, nodeId: 'a', poolId: 'pool-9' });
    await refused('a proposal in the name of another chat', run, { sessionId: other.id, action: 'pool_reject', poolId: 'pool-9' }); await refused('a proposal that nobody made', run, { sessionId: id, action: 'pool_reject', poolId: 'pool-7' });
    await refused('a proposal that is decided already', run, { sessionId: id, action: 'pool_approve', poolId: 'pool-8' }); live.closing = true; await refused('a proposal of a team that is ending', run, { sessionId: id, action: 'pool_approve', poolId: 'pool-9' });
    await refused('the stop of a command that has ended', `/api/sessions/${id}/background/stop`, { id: 'shell:shell_alt' });
    turn.end(); await refused('an answer to a turn that has ended', '/api/permission/decision', { requestId: question.id, behavior: 'allow' });
  });
  assert.equal(question.decided(), false); assert.equal(live.ctrl.signal.aborted, false); assert.equal(turn.owner.stopped + other.owner.stopped, '');
});

test('a damaged or far too large answer is refused as such, the question stays open and the next answer counts', async () => {
  const question = askToWrite(await runningTurn('Kaputt')), good = JSON.stringify({ requestId: question.id, behavior: 'allow' });
  await paused(async () => {
    const send = bytes => call('POST', '/api/permission/decision', Buffer.from(bytes));
    for (const [what, bytes, status = 400] of [['half an answer', good.slice(0, -1)], ['a list', `[${good}]`], ['null', 'null'], ['not UTF-8', Buffer.concat([Buffer.from(good.slice(0, -1) + ',"note":"'), Buffer.from([0xff]), Buffer.from('"}')])], ['one byte too much', good.padEnd(LIMIT + 1), 413]]) {
      const answer = await send(bytes); assert.deepEqual([answer.status, answer.code], [status, status === 413 ? 'api.body_too_large' : 'api.body_invalid'], what + ' is taken: ' + answer.raw); assert.equal(question.decided(), false, what + ' decided the question');
    }
    const right = await send(good.padEnd(LIMIT)); assert.equal(right.status, 200, right.raw); assert.equal((await question.answer).behavior, 'allow');
  });
});

test('a running Claude Code or Kimi turn still reaches the tools of the program during a pause, but only with its own signature', async () => {
  const cli = await runningCli('Claude Code'), note = path.join(root, 'notiz.txt'); fs.writeFileSync(note, 'steht drin');
  await paused(async ({ quiet }) => {
    const answer = await cli.tool('file_read', { path: note }); assert.equal(answer.status, 200, 'the turn cannot reach its tools: ' + answer.raw); assert.match(answer.raw, /steht drin/, 'the tool did not run');
    const stranger = await cli.tool('file_read', { path: note }, 'f'.repeat(64)); assert.equal(stranger.status, 403, 'a wrong signature is taken: ' + stranger.raw);
    const other = await call('POST', '/api/config', { agentAutoWake: false }, cli.signed()); assert.equal(other.status, 409, 'the signature opens other doors: ' + other.raw.slice(0, 200));
    cli.close(); await quiet();
  });
});

test('the event stream neither holds up a pause nor ends with it, and a page that is opened during the pause gets its token', async () => {
  const listen = () => new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port: app.RUNTIME.port, path: '/api/events/stream', agent: false, headers: { 'x-wcw-token': TOKEN } }, res => { res.on('error', () => {}); res.once('data', () => resolve(res)); }).on('error', reject); });
  const first = await listen();
  await paused(async ({ quiet }) => {
    await quiet(); assert.equal(first.readableEnded, false); assert.equal((await listen()).statusCode, 200, 'the stream cannot come back during the pause');
    const page = await call('POST', '/api/bootstrap', {}); assert.equal(page.status, 200, 'a new page gets no token: ' + page.raw); assert.equal(page.value.token, TOKEN);
  });
});

// One server for both cases. The model says "Warte" only when the test lets it, and writes a file for any other message.
test('real server: a backup and a message that is just being sent', { timeout: 180000 }, async t => {
  const place = home('ruyi 备份中-'), work = path.join(place.dir, 'arbeit'); for (const dir of [work, place.usual]) fs.mkdirSync(dir);
  const goOn = Promise.withResolvers(); let rt;
  const fake = await startFakeProvider({ handler: async req => {
    if (!req.tools.length) return textFrames('{}');     // what the program itself asks after a turn
    const said = JSON.stringify(req.messages.findLast(row => row.role === 'user')), name = /Datei (\w+)/.exec(said)?.[1];
    if (!name) { await goOn.promise; return textFrames('Endlich'); }
    return req.messages.at(-1).role === 'tool' ? textFrames('Fertig: ' + name) : toolCallFrames('file_write', { path: path.join(work, name + '.txt'), content: 'x' }, 'call_' + name);
  } });
  fs.writeFileSync(path.join(place.usual, 'config.json'), JSON.stringify({ activeProvider: 'fake', permissionMode: 'default', defaultWorkspace: work, toolLoadingMode: 'full', agentAutoWake: false, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false,
    providers: [{ id: 'fake', label: 'F', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm' }], contextWindow: 200000 }] }));
  const job = async () => (await rt.call('GET', '/api/data-backup/status')).value.job, list = async () => (await rt.call('GET', '/api/sessions')).status;
  // A message without the end of its text. `finish` sends the end; `ask` is the id of the question of its turn.
  async function message(text) {
    const body = Buffer.from(JSON.stringify({ message: text, cwd: work })); let seen = ''; const { req, answer } = open('POST', '/api/chat/stream', { port: rt.port, token: rt.token, length: body.length, onText: now => { seen = now; } });
    await new Promise(resolve => req.write(body.subarray(0, 9), resolve)); await job();
    return { finish: () => req.end(body.subarray(9)), answer, ask: () => until('the turn asks before it writes', () => /"requestId":"([^"]+)"/.exec(seen)?.[1]) };
  }
  const allow = requestId => rt.call('POST', '/api/permission/decision', { requestId, behavior: 'allow' });
  async function backup(out) { const begun = await rt.call('POST', '/api/data-backup/jobs', { kind: 'backup', directory: path.join(place.dir, out) }); assert.equal(begun.status, 202, begun.raw); }
  const reaches = (what, ready) => until(what, async () => { const now = await job(); assert.equal(now.state, 'running', 'the backup did not wait: ' + JSON.stringify(now.error)); return ready(now); });
  async function chatsInBackup() {
    const done = await until('the backup ends', async () => { const now = await job(); return now.state !== 'running' && now; }); assert.equal(done.state, 'done', JSON.stringify(done.error)); let chats = '';
    await loadDataBackup(['DataBackupFormat']).DataBackupFormat.walk(done.result.file, { visit: async row => { const bytes = await row.bytes(); if (row.name.startsWith('data/sessions/')) chats += bytes; } }); return chats;
  }
  try {
    rt = await serve(place, { wait: 120000 });

    await t.test('a message that is half sent when the backup starts is waited for with the program open: its question can be answered, and the backup has the answer', async () => {
      const sent = await message('Schreib die Datei eins'); await backup('out 1'); await reaches('the backup waits for the message', now => { assert.notEqual(now.phase, 'settling', 'the backup closes the program while a message is half sent'); return now.phase === 'waiting' && now.blockers.some(row => row.kind === 'requests'); });
      assert.equal(await list(), 200, 'the program is closed although only a message is open'); assert.equal((await rt.call('POST', '/api/sessions', { title: 'Währenddessen', cwd: work })).status, 200, 'no new chat while the backup waits');
      sent.finish(); const requestId = await sent.ask(); await reaches('the page says that a question is open', now => now.blockers.some(row => row.kind === 'questions')); assert.equal(await list(), 200, 'the program is closed although a question is open');
      const answer = await allow(requestId); assert.equal(answer.status, 200, 'the question cannot be answered: ' + answer.raw); assert.match((await sent.answer).raw, /Fertig: eins/);
      const chats = await chatsInBackup(); assert.match(chats, /Fertig: eins/, 'the answer is missing in the backup'); assert.match(chats, /Währenddessen/, 'the chat that was made meanwhile is missing in the backup');
    });

    await t.test('a message that comes while the backup waits for other work gets its whole turn after the program is closed: new requests are refused, its question can be answered, and the backup has the answer', async () => {
      const first = await message('Warte'); first.finish(); await until('the first turn runs', () => fake.requests.some(row => JSON.stringify(row.messages).includes('Warte')));
      await backup('out 2'); await reaches('the backup waits for the first turn', now => now.phase === 'waiting' && now.blockers.some(row => row.kind === 'turns')); const sent = await message('Schreib die Datei zwei');
      goOn.resolve(); assert.match((await first.answer).raw, /Endlich/); await reaches('the backup closes the program', now => now.phase === 'settling');
      const late = open('POST', '/api/sessions', { port: rt.port, token: rt.token, length: 100000 }); late.req.write('{'); assert.equal((await late.answer).status, 409, 'a new chat got in'); late.req.destroy();
      assert.equal(await list(), 409, 'a list got in'); assert.equal((await rt.call('POST', '/api/bootstrap', {})).status, 200, 'a page that is opened now gets no token'); assert.equal((await job()).phase, 'settling', 'the backup did not wait for the message');
      sent.finish(); const requestId = await sent.ask(); assert.equal(await list(), 409, 'the program is open again, so this case shows nothing'); const answer = await allow(requestId); assert.equal(answer.status, 200, 'the question cannot be answered: ' + answer.raw); assert.match((await sent.answer).raw, /Fertig: zwei/); assert.equal(fs.readFileSync(path.join(work, 'zwei.txt'), 'utf8'), 'x');
      const chats = await chatsInBackup(); assert.match(chats, /Fertig: zwei/, 'the answer is missing in the backup'); assert.equal(await list(), 200, 'the program stays closed after the backup');
    });
  } finally { goOn.resolve(); await rt?.stop(); await fake.close(); }
});
