'use strict';
// The record of what was done (GET /api/audit?view=record), on a real server through its real routes: what a person starts, allows,
// puts in, takes out and takes back stands there with who did it; what they wrote, ran and named does not. And a turn in which the
// server is ended is found cut off after the next start.
require('./lib/self-isolate-home.js');
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('./lib/fake-openai-provider');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');

const t = createRunner('ACTIVITY RECORD'), { ok } = t;
const WB = path.resolve(__dirname, '..', 'ruyi-workbench'), ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-acts-')), DATA = path.join(ROOT, 'data'), WORK = path.join(ROOT, 'Zebra-folder');
const KEEP_OUT = ['Zebra', 'secret-7788', 'notes.md', 'Quokka'];   // folder, answer and key, file, title of a task
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
let port, token, server;

async function start() {
  port = await getFreePort();
  server = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: WB, env: { ...process.env, RUYI_HOME: DATA, WIN_CLAUDE_WORKBENCH_HOME: DATA }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', data => { if (process.env.SHOW) process.stdout.write('[wb!] ' + data); });
  for (let i = 0; i < 400; i++) {
    try { const html = await (await fetch(`http://127.0.0.1:${port}/`)).text(); token = /name="(?:ruyi|wcw)-token" content="([^"]+)"/.exec(html)?.[1]; if (token) return; } catch { /* not yet */ }
    await sleep(150);
  }
  throw new Error('the server did not start');
}
async function call(method, route, body, withToken = true) {
  const answer = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json', ...(withToken ? { 'x-wcw-token': token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: answer.status, ...await answer.json().catch(() => ({})) };
}
// One turn through the stream of the page; onAsk is given each permission request, and which run it belongs to.
async function chat(body, onAsk) {
  const answer = await fetch(`http://127.0.0.1:${port}/api/chat/stream`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': token }, body: JSON.stringify(body) });
  let rest = '', run;
  for await (const part of answer.body.pipeThrough(new TextDecoderStream())) {
    rest += part;
    for (let at; (at = rest.indexOf('\n')) >= 0; rest = rest.slice(at + 1)) {
      let event; try { event = JSON.parse(rest.slice(0, at)); } catch { continue; }
      if (event.type === 'session') run = event.execution;
      if (event.type === 'permission_request') await onAsk?.(event, run);
    }
  }
}
// The record since the last look, oldest first, one short word for each fact.
let seen = 0;
const rows = async () => (await call('GET', '/api/audit?view=record')).entries.reverse();
const word = ({ ts, sessionId, began, what, by, via, ...facts }) => [by, via && 'via', what, ...Object.entries(facts).map(([key, value]) => (typeof value === 'string' ? value : `${key}:${value}`))].filter(Boolean).join(' ');
async function fresh() { const all = await rows(), out = all.slice(seen).map(word); seen = all.length; return out; }
function same(got, want, label) { ok(JSON.stringify(got) === JSON.stringify(want), label + (JSON.stringify(got) === JSON.stringify(want) ? '' : ` — ${JSON.stringify(got)}`)); }

(async () => {
  let fake, turn = 0;
  try {
    fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(WORK);
    fake = await startFakeProvider({ handler(req) {
      if (!req.tools.length) return textFrames('no');
      const last = req.messages.at(-1);
      if (last.role === 'user' && /write/.test(JSON.stringify(last.content))) return [...toolCallFrames('file_write', { path: path.join(WORK, /elsewhere/.test(JSON.stringify(last.content)) ? 'more-notes.md' : 'notes.md'), content: 'secret-7788 ' + ++turn }, 'w' + turn), usageFrame(5, 5)];
      return [...textFrames('secret-7788 is done'), usageFrame(5, 5)];
    } });
    fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({ permissionMode: 'default', defaultWorkspace: WORK, workspaces: [{ path: WORK, read: true, write: true, execute: true }], autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false,
      desktopMcp: { enabled: false, autodetect: false }, stewardThreadBriefV1: false, activeProvider: 'fake', agentAutoWake: false,
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'secret-7788', model: 'm', models: ['m'] }] }));
    await start();
    ok((await call('GET', '/api/audit?view=record', undefined, false)).status === 403, 'A1 without the token nobody reads it');
    const thread = async title => (await call('POST', '/api/sessions', { title, cwd: WORK })).session.id;
    const sid = await thread('Invoices');
    await fresh();

    // ── What is allowed, and by whom ──
    const decide = more => event => call('POST', '/api/permission/decision', { requestId: event.requestId, behavior: 'allow', ...more });
    await chat({ sessionId: sid, message: 'write Zebra', cwd: WORK }, decide());
    same(await fresh(), ['you settled permission file allowed', 'you turn done files:1 file:1'], 'B1 a turn, and the request in it that you allowed');
    await chat({ sessionId: sid, message: 'write again', cwd: WORK }, decide({ standing: true }));
    same(await fresh(), ['earlier settled permission file allowed', 'you turn done files:1 file:1'], 'B2 answered by "do not ask again in this thread": your earlier choice');
    await chat({ sessionId: sid, message: 'write once more', cwd: WORK }, () => call('PATCH', '/api/sessions/' + sid, { permissionMode: 'acceptEdits' }));
    same((await fresh()).sort(), ['earlier settled permission file allowed', 'you thread_mode acceptEdits', 'you turn done files:1 file:1'], 'B3 let through because you widened the permission: your earlier choice, and the change itself');
    await call('PATCH', '/api/sessions/' + sid, { permissionMode: null });
    await chat({ sessionId: sid, message: 'write no', cwd: WORK }, decide({ behavior: 'deny' }));
    same(await fresh(), ['you thread_mode global', 'you settled permission file refused', 'you turn done file:1'], 'B4 refused: the call counts, no file is said to have changed');

    const halted = await thread('Halted'); await fresh();
    await chat({ sessionId: halted, message: 'write and stop', cwd: WORK }, async (event, expectedExecution) => { ok((await call('POST', '/api/stop', { sessionId: halted, expectedExecution })).stopped, 'B5a stopped'); });
    same(await fresh(), ['nobody settled permission file withdrawn', 'you turn stopped file:1 you'], 'B5 stopped while a request waited: you stopped the turn, and nobody answered the request');
    await call('DELETE', '/api/sessions/' + halted); await fresh();
    const kept = await thread('Kept'); await fresh();
    await chat({ sessionId: kept, message: 'write elsewhere', cwd: WORK }, decide({ scope: 'session' })); await call('DELETE', '/api/sessions/' + kept); await call('DELETE', '/api/sessions/' + kept);
    same(await fresh(), ['you settled permission file allowed kept:true', 'you turn done files:1 file:1', 'you threads_deleted count:1'], 'B6 "do not ask again in this thread" is said, and a thread that is gone is not deleted twice');

    // ── Taken back ──
    const back = await call('POST', '/api/checkpoints/rollback', { sessionId: sid, turnSeq: 3 });
    const rewound = await call('POST', '/api/session/rewind', { sessionId: sid, targetTurnSeq: 3, rollbackFiles: false });
    ok(back.ok && rewound.ok, 'C0 both routes did it');
    same(await fresh(), ['you files_back files:1', 'you rewound turns:2'], 'C1 files put back, two turns of the conversation taken back');
    const [one] = [await thread('x'), await thread('y'), await thread('z')];
    await call('DELETE', '/api/sessions/' + one); await call('POST', '/api/sessions/bulk-delete', { preserveSessionId: sid });
    same(await fresh(), ['you threads_deleted count:1', 'you threads_deleted count:2'], 'C2 deleted threads: many at once are one line with their number');

    // ── Rights, and what is put in ──
    const task = (await call('POST', '/api/scheduler/tasks', { title: 'Quokka', schedule: { kind: 'once', date: '2031-01-01', at: '09:00' }, payload: { kind: 'reminder', text: 'Zebra' } })).task;
    for (const change of [{ enabled: false }, { title: 'Quokka 2' }, { enabled: true }]) await call('PATCH', '/api/scheduler/tasks/' + task.id, change);
    await call('DELETE', '/api/scheduler/tasks/' + task.id);
    same(await fresh(), ['added', 'off', 'changed', 'on', 'removed'].map(did => 'you schedule ' + did), 'D1 a scheduled task from beginning to end');
    const grant = await call('POST', '/api/autonomy/grant', { sessionId: sid, tool: 'powershell_run', cmdAllow: ['Zebra'], maxUses: 2 });
    await call('POST', '/api/autonomy/revoke', { sessionId: sid, all: true });
    const given = await fresh();
    ok(grant.ok && /^you pass given 20\d\d-\S+ command turnOnly:(true|false) count:2$/.test(given[0]) && given[1] === 'you pass taken count:1', 'D2 a grant and that it was taken back — ' + JSON.stringify(given));
    const folder = path.join(ROOT, 'conn'); fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'ruyi-mcp.json'), JSON.stringify({ id: 'notes', label: 'Zebra', command: process.execPath, args: ['Zebra.js', '--key=secret-7788'], env: { KEY: 'secret-7788' } }));
    await call('POST', '/api/mcp/import-folder', { path: folder }); await call('POST', '/api/mcp/connectors/toggle', { id: 'notes', enabled: false }); await call('DELETE', '/api/mcp/connectors', { id: 'notes' });
    same(await fresh(), ['added', 'off', 'removed'].map(did => `you connector ${did} notes`), 'D3 a connector put in, switched off, taken out, by name only');
    const program = await call('POST', '/api/mcp/consumers', { op: 'create', label: 'Zebra', workspace: WORK, tools: ['file_read'], resources: [] });
    await call('POST', '/api/mcp/consumers', { op: 'revoke', id: program.consumer?.id });
    same(await fresh(), ['you program added', 'you program removed'], 'D4 another program was let in and shut out');
    await call('POST', '/api/config', { allowOutsideWorkspace: true, permissionMode: 'auto', confirm: true });
    await call('POST', '/api/storage/policy', { logsKeepDays: 45 });
    same(await fresh(), ['you switch outside on:true', 'you default_mode auto', 'you keep days:45'], 'D5 settings of the page');
    await call('POST', '/api/config', { permissionMode: 'default' }); await fresh();

    // ── A crew ──
    const launch = await call('POST', '/api/agent-workflow/launch', { token, sessionId: sid, async: true, nodes: [{ id: 'a', task: 'look' }, { id: 'b', task: 'look too', dependsOn: ['a'] }] });
    let crew = []; for (let i = 0; i < 100 && !crew.some(row => / crew /.test(row)); i++) { await sleep(100); crew = (await rows()).slice(seen).map(word); }
    ok(launch.ok, 'E0 the crew was started'); same(crew, ['you crew steps:2 succeeded'], 'E1 a crew is one line, once it has ended'); await fresh();

    // ── What does not stand there, and where the rest is ──
    const record = JSON.stringify((await call('GET', '/api/audit?view=record')).entries), technical = await call('GET', '/api/audit?limit=500&source=workbench');
    ok(KEEP_OUT.every(mark => !record.includes(mark)), 'F1 no words, files, folders, keys or titles — ' + KEEP_OUT.filter(mark => record.includes(mark)));
    ok(technical.entries.some(row => row.type === 'turn_end') && technical.entries.every(row => row.type !== 'act'), 'F2 the technical entries are what they were');

    // ── The server is ended while a request waits ──
    const night = await thread('Receipts');
    await new Promise(resolve => { void chat({ sessionId: night, message: 'write and wait', cwd: WORK }, resolve).catch(() => {}); });
    same(await fresh(), ['you turn_began running:true'], 'G1 while it runs, the list says so');
    await sleep(300); killOwnTree(server); await sleep(500); await start();
    const after = await call('GET', '/api/audit?view=record'), cut = after.entries.filter(row => row.what === 'turn_began');
    same(cut.map(word), ['you turn_began running:false'], 'G2 after the next start it is a turn that was cut off');
    ok(after.entries.some(row => word(row) === 'nobody settled permission file closed'), 'G3 and the request in it was closed by nobody');
    ok(after.threads[sid] === 'Invoices' && after.threads[night] === 'Receipts' && after.keepDays === 45, 'G4 the name of the thread is looked up, and the days are those of the setting');
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally {
    if (server) killOwnTree(server);
    await fake?.close();
    await sleep(300); fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  t.done({ exit: true });
})();
