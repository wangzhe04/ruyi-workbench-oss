'use strict';
// Plan 170, item 3, with a real program that is ended and started again (the cases stand in unit/steward-restart-*.test.js):
//   the model is down, a person hands a thread over; the program is ended without a goodbye; it starts again and the model answers -
//   the steward hears of the hand-over exactly once, and after one more start not again.
// On the old code the second start is silent: the row stays in inbox-v1.ndjson, [2] is red.
require('./lib/self-isolate-home.js');
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, usageFrame } = require('./lib/fake-openai-provider');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');

const t = createRunner('STEWARD RESTART REPLAY'), { ok } = t;
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-replay-')), DATA = path.join(ROOT, 'data'), WORK = path.join(ROOT, 'work');
for (const dir of [DATA, WORK]) fs.mkdirSync(dir, { recursive: true });
const NOTE = '盯到三份都齐为止';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (done, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (done()) return true; return !!done(); };
const file = name => path.join(DATA, 'steward', name);
const inbox = () => { try { return fs.readFileSync(file('inbox-v1.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const record = () => { try { return JSON.parse(fs.readFileSync(file('handled-v1.json'), 'utf8')); } catch { return {}; } };

let port = 0, token = '', server = null, down = true;
const told = [];                                              // what the steward's model was asked about the hand-over: 'failed' | 'answered'
async function start() {
  port = await getFreePort(); token = '';
  server = cp.spawn(process.execPath, ['app/server.js', 'serve', '--port', String(port)], { cwd: path.join(__dirname, '..', 'ruyi-workbench'), env: { ...process.env, RUYI_HOME: DATA, WIN_CLAUDE_WORKBENCH_HOME: DATA }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', data => { if (process.env.SHOW) process.stdout.write('[server] ' + data); });
  for (let i = 0; i < 400; i++) {
    try { token = /name="(?:ruyi|wcw)-token" content="([^"]+)"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text())?.[1] || ''; if (token) return; } catch { /* not yet */ }
    await sleep(100);
  }
  throw new Error('the server did not start');
}
async function end() { if (server) { const gone = new Promise(resolve => server.once('exit', resolve)); killOwnTree(server); await Promise.race([gone, sleep(5000)]); server = null; } }
async function call(method, route, body) {
  const reply = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json', 'x-wcw-token': token }, body: body ? JSON.stringify(body) : undefined });
  return { status: reply.status, ...await reply.json().catch(() => ({})) };
}

(async () => {
  const fake = await startFakeProvider({ handler: req => {
    const last = String(req.messages.findLast(message => message.role === 'user')?.content || '');
    if (last.includes(NOTE)) told.push(down ? 'failed' : 'answered');
    return down ? { status: 401, json: { error: { message: 'down' } } } : [...textFrames(JSON.stringify({ say: '知道了，我盯着。', why: '交接', acts: [], actions: [] })), usageFrame(8, 4)];
  } });
  try {
    fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({
      configSchema: 7, activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'auto', includeWorkbenchMcp: false, defaultWorkspace: WORK, recentWorkspaces: [], locale: 'zh-CN',
      subagentMaxPerTurn: 0, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: true, stewardPollMs: 5000, stewardThreadBriefV1: false, stewardWorkspaceRoot: path.join(ROOT, 'Ruyi'),
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'm' }] }],
    }));
    await start();
    const made = await call('POST', '/api/sessions', { title: '三份合同', cwd: WORK }), id = made.session?.id || made.id;
    ok(!!id, '[1] a thread is there');
    await call('PATCH', '/api/sessions/' + id, { stewardWatch: true, stewardWatchNote: NOTE });
    ok(await until(() => told.includes('failed'), 30000), '[1] the steward tries to tell its model of the hand-over, and the model is down');
    const row = inbox().find(one => one.kind === 'adopted' && one.sessionId === id);
    ok(!!row && !(record().upTo >= row.inboxSeq), '[1] the hand-over stands in the inbox and counts as not handled');
    await end();

    down = false;
    await start();
    ok(await until(() => told.includes('answered'), 30000), '[2] after the restart the steward hears of it (before: never again)');
    ok(await until(() => record().upTo >= row.inboxSeq, 10000), '[2] and it is written down as handled');
    await sleep(6000);
    ok(told.filter(one => one === 'answered').length === 1, `[2] once (${told.filter(one => one === 'answered').length})`);
    ok(inbox().filter(one => one.kind === 'adopted').length === 1, '[2] the inbox holds it once');
    await end();

    await start();
    await sleep(9000);                                        // the first look and the five seconds in which events are collected
    ok(told.filter(one => one === 'answered').length === 1, '[3] one more start does not bring it back');
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally {
    await end();
    await fake.close();
    try { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held: it lies in the temporary folder */ }
  }
  t.done({ exit: true });
})();
