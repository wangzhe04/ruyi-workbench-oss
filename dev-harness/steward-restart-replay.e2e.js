'use strict';
// Plan 170, item 3, with a real program that is ended and started again (the cases stand in unit/steward-restart-*, -ordinary-close, -catch-up):
//   the model is down and a person hands threads over; the program ends in the three ways there are - the window is closed (an update ends it the
//   same way), Ctrl+C, a crash; it starts again and the model answers - the steward hears of every hand-over exactly once, and after one
//   more start not again.
// On the old code nothing comes back after any of them. With the record of handled events but without the difference between a close and the
// stop button, only the crash works.
require('./lib/self-isolate-home.js');
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, usageFrame } = require('./lib/fake-openai-provider');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port.js');
const { windowOwner, CTRL_C } = require('./lib/ordinary-end');

const t = createRunner('STEWARD RESTART REPLAY'), { ok } = t;
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-replay-')), DATA = path.join(ROOT, 'data'), WORK = path.join(ROOT, 'work');
for (const dir of [DATA, WORK]) fs.mkdirSync(dir, { recursive: true });
const WAYS = [...(process.platform === 'win32' ? ['window'] : []), 'ctrl-c', 'crash'], NOTES = { window: '盯到三份都齐为止', 'ctrl-c': '报价到齐了告诉我', crash: '月报写完再叫我' };
const sleep = (ms, value) => new Promise(resolve => setTimeout(resolve, ms, value));
const until = async (done, ms) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (done()) return true; return !!done(); };
const file = name => path.join(DATA, 'steward', name);
const inbox = () => { try { return fs.readFileSync(file('inbox-v1.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const record = () => { try { return JSON.parse(fs.readFileSync(file('handled-v1.json'), 'utf8')); } catch { return {}; } };

let port = 0, token = '', server = null, owner = null, down = true;
const told = [];                                              // what the steward's model was asked about: [way, 'failed' | 'answered']
const count = (way, what) => told.filter(row => row[0] === way && row[1] === what).length;
async function start(way) {                                    // way: how it is going to end
  port = await getFreePort(); token = ''; owner = way === 'window' ? windowOwner() : null; if (owner) await owner.ready;
  server = cp.spawn(process.execPath, ['--require', CTRL_C, 'app/server.js', 'serve', '--port', String(port)], { cwd: path.join(__dirname, '..', 'ruyi-workbench'), env: { ...process.env, ...(owner ? owner.env : {}), RUYI_HOME: DATA, WIN_CLAUDE_WORKBENCH_HOME: DATA }, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  server.stderr.on('data', data => { if (process.env.SHOW) process.stdout.write('[server] ' + data); });
  for (let i = 0; i < 400; i++) {
    try { token = /name="(?:ruyi|wcw)-token" content="([^"]+)"/.exec(await (await fetch(`http://127.0.0.1:${port}/`)).text())?.[1] || ''; if (token) return; } catch { /* not yet */ }
    await sleep(100);
  }
  throw new Error('the server did not start');
}
async function end(way = 'crash') {
  if (!server) return true;
  const gone = new Promise(resolve => server.once('exit', code => resolve(code)));
  if (way === 'window') owner.close(); else if (way === 'ctrl-c') server.send('ctrl-c'); else killOwnTree(server);
  let code = await Promise.race([gone, sleep(way === 'crash' ? 5000 : 30000, 'still there')]);
  if (code === 'still there') { killOwnTree(server); await Promise.race([gone, sleep(5000)]); }
  const heard = owner ? owner.heard.join() : ''; owner?.end(); owner = null; server = null;
  return way === 'crash' || (code === 0 && (way !== 'window' || heard.endsWith('finished'))) || `${code} ${heard}`;
}
async function call(method, route, body) {
  const reply = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'content-type': 'application/json', 'x-wcw-token': token }, body: body ? JSON.stringify(body) : undefined });
  return { status: reply.status, ...await reply.json().catch(() => ({})) };
}

(async () => {
  const fake = await startFakeProvider({ handler: req => {
    const last = String(req.messages.findLast(message => message.role === 'user')?.content || '');
    for (const way of WAYS) if (last.includes(NOTES[way])) told.push([way, down ? 'failed' : 'answered']);
    return down ? { status: 401, json: { error: { message: 'down' } } } : [...textFrames(JSON.stringify({ say: '知道了，我盯着。', why: '交接', acts: [], actions: [] })), usageFrame(8, 4)];
  } });
  try {
    fs.writeFileSync(path.join(DATA, 'config.json'), JSON.stringify({
      configSchema: 7, activeProvider: 'fake', engineMode: 'interactive', permissionMode: 'auto', includeWorkbenchMcp: false, defaultWorkspace: WORK, recentWorkspaces: [], locale: 'zh-CN',
      subagentMaxPerTurn: 0, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false }, stewardEnabledV1: true, stewardPollMs: 5000, stewardThreadBriefV1: false, stewardWorkspaceRoot: path.join(ROOT, 'Ruyi'),
      providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'k', model: 'm', models: [{ id: 'm', label: 'm' }] }],
    }));
    for (const way of WAYS) {
      await start(way);
      const made = await call('POST', '/api/sessions', { title: '合同 ' + way, cwd: WORK }), id = made.session?.id || made.id;
      await call('PATCH', '/api/sessions/' + id, { stewardWatch: true, stewardWatchNote: NOTES[way] });
      ok(!!id && await until(() => count(way, 'failed') > 0, 30000), `[${way}] a thread is handed over, the steward tries to tell its model, and the model is down`);
      const row = inbox().find(one => one.kind === 'adopted' && one.sessionId === id), ended = await end(way);
      ok(ended === true, `[${way}] the program ended that way by itself (${ended})`);
      ok(!!row && !(record().upTo >= row.inboxSeq) && !(record().done || []).includes(row.inboxSeq), `[${way}] the hand-over stands in the inbox and does not count as handled`);
    }

    down = false;
    await start('crash');
    ok(await until(() => WAYS.every(way => count(way, 'answered')), 30000), `after the restart the steward hears of all of them (before: never again): ${WAYS.filter(way => count(way, 'answered'))}`);
    const last = inbox().at(-1).inboxSeq;
    ok(await until(() => record().upTo >= last, 10000), 'and they are written down as handled');
    await sleep(1000); await end();                           // whether it is told again shows after the next start

    await start('crash');
    await sleep(9 * 1000);                                     // the first look and the five seconds in which events are collected
    ok(WAYS.every(way => count(way, 'answered') === 1), `each once, also after one more start (${WAYS.map(way => way + ' ' + count(way, 'answered'))})`);
    ok(inbox().filter(one => one.kind === 'adopted').length === WAYS.length, 'the inbox holds each once');
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally {
    await end();
    await fake.close();
    try { fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still held: it lies in the temporary folder */ }
  }
  t.done({ exit: true });
})();
