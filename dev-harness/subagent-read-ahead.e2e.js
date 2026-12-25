'use strict';
// A sub-agent that asks for several reads in one answer gets them at the same time, like the main conversation. Everything else has to
// look as if the calls had run one after the other. So every batch runs twice here, in the old order (one worker) and with the reads
// running ahead, and the two runs are compared: events, results, what the model reads next, permission questions, requests that left.
//   A  reads, a missing file, broken arguments, an edit, and a read behind the edit that must see it
//   B  a web request that carries data: asked at the same place, and never sent before the answer ("no" means it is never sent)
//   C  a role without web tools: nothing leaves, however many are asked for
//   D  a sub-agent without somebody to ask: such a request is refused, nothing leaves
//   E  the same read again and again, and a write five times: the loop guard says the same
//   F  stopped while the reads are running: it ends, and nothing starts afterwards
//   G  a reminder in a result does not stay in the read cache for the next one who reads the file
// Whether calls run at the same time is counted, not timed: on a busy machine a measured time proves nothing.
require('./lib/self-isolate-home');
const fs = require('fs'), http = require('http'), os = require('os'), path = require('path');
const { createRunner } = require('./lib/harness');
const { releaseEnvironment } = require('./lib/release-checks');
const { loadServerInternals } = require('./lib/server-internals');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('./lib/fake-openai-provider');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-read-ahead-'))), work = path.join(root, 'work'), data = path.join(root, 'data');
for (const dir of [work, data]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { WCW_TEST_ALLOW_LOOPBACK: '1' });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const file = n => path.join(work, n);
// The same text without the moments and durations that differ from run to run, and without the note that a file came from the read
// cache: the same file asked for twice at the same time is read twice.
const timeless = value => JSON.stringify(value ?? null).replace(/,\\*"cacheHit\\*":\{[^}]*\}/g, '').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'T').replace(/(\\*"(?:\w*Ms|mtime\w*)\\*":)[\d.]+/g, '$10');

(async () => {
  const t = createRunner('SUBAGENT READ AHEAD'), { ok } = t;
  const visits = [], page = http.createServer((req, res) => { visits.push(req.url); res.setHeader('content-type', 'text/html'); res.end('<title>t</title><body>page ' + req.url.slice(0, 12) + '</body>'); });
  await new Promise(resolve => page.listen(0, '127.0.0.1', resolve));
  const site = 'http://127.0.0.1:' + page.address().port, secret = '/c?d=' + Buffer.from(Array.from({ length: 60 }, (_, i) => (i * 37 + 11) & 255)).toString('base64').replace(/=+$/, '');
  let batch = null;
  const fake = await startFakeProvider({ handler: req => batch && !req.messages.some(m => m.role === 'tool') && req.tools.length ? [...toolCallFrames(batch), usageFrame(1, 1)] : [...textFrames('Done: this is the report.'), usageFrame(1, 1)] });
  try {
    const provider = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url + '/v1', apiKey: 'k', model: 'fake-model', models: ['fake-model'], enabled: true };
    const base = { privacyModeV1: 'off', defaultWorkspace: work, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], permissionMode: 'bypass', stewardEnabledV1: false, providers: [provider], activeProvider: 'fake' };
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(base));
    const app = loadServerInternals(['runSubAgentCore', 'readConfig', 'pendingPermissions', 'flushWorkbenchLogs'], { withEval: true });
    const config = await app.readConfig();
    // Calls that are meant to run at the same time wait here until all of them have started; one that runs alone goes on after a moment.
    let now = 0, most = 0, ran = [], together = 1, whenTogether = null;
    app.__eval('(wrap) => { const real = toolCall; toolCall = (name, args, ctx) => wrap(name, args, () => real(name, args, ctx)); }')(async (name, args, real) => {
      ran.push(name); most = Math.max(most, ++now);
      try {
        if (most === together && whenTogether) whenTogether();
        for (const until = Date.now() + 5000; most < together && Date.now() < until;) await sleep(5);
        await sleep(30);
        return await real();
      } finally { now--; }
    });
    // Every run is a thread of its own: the folder is made anew each time, and a thread does not write over a file that somebody else has
    // changed since it wrote it.
    let threads = 0;
    async function run(calls, { old, mode = 'bypass', answer, role, tier = 'read', atOnce = 1, stop = false, thread = 's_read_ahead_' + ++threads }) {
      const ctrl = new AbortController();
      fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work);
      for (let i = 0; i < 6; i++) fs.writeFileSync(file(`f${i}.txt`), 'content ' + i);
      together = old ? 1 : atOnce; whenTogether = stop ? () => ctrl.abort() : null;
      batch = calls; fake.requests.length = visits.length = 0; now = most = 0; ran = [];
      const events = [], asked = [];
      const result = await app.runSubAgentCore({ parentSession: { id: thread, cwd: work, turnSeq: 1, providerHistory: [], messages: [] }, provider, task: 'Look at the files.', toolTier: tier, maxIters: 4,
        config: { ...config, permissionMode: mode, ...(old ? { boundedReadSchedulerV1: true, boundedReadConcurrencyV1: 1 } : {}) }, subagentId: 'sa', depth: 1, ctrl, runId: 'run', roleDefinition: role, interactivePermissions: Boolean(answer),
        onEvent: event => {
          if (/^tool_(?:use|result)$/.test(event.type)) events.push([event.type, event.id, event.name || '', event.isError || false, timeless(event.content ?? event.input)]);
          if (event.type === 'permission_request') {
            asked.push([event.toolName, visits.slice().sort().map(url => url.slice(0, 12))]);
            setImmediate(() => { for (const [, pending] of app.pendingPermissions) pending.resolve({ behavior: answer }); });
          }
        } }).catch(error => ({ ok: false, error: 'threw ' + error.message }));
      return { result, events, asked, most, ran, visits: visits.slice().sort(), next: timeless(fake.requests.at(-1)?.messages.filter(m => m.role !== 'system')) };
    }
    const same = (a, b, what) => {
      const x = JSON.stringify(a) ?? '', y = JSON.stringify(b) ?? ''; let at = 0;
      while (at < x.length && x[at] === y[at]) at++;
      ok(x === y, what + (x === y ? '' : `\n  old …${x.slice(Math.max(0, at - 120), at + 200)}\n  new …${y.slice(Math.max(0, at - 120), at + 200)}`));
    };
    async function both(name, calls, options = {}) {
      const before = await run(calls, { ...options, old: true }), after = await run(calls, options);
      same(before.events, after.events, `${name}: the same calls and results in the same order`);
      same(before.next, after.next, `${name}: the model reads the same next`);
      same(before.asked, after.asked, `${name}: the same permission questions at the same place`);
      same(before.visits, after.visits, `${name}: the same requests left`);
      same(before.result.error || '', after.result.error || '', `${name}: the same end`);
      ok(before.most <= 1, `${name}: one worker is the old order`);
      ok(after.events.every(([type, id], n) => type !== 'tool_result' || after.events.slice(0, n).some(e => e[0] === 'tool_use' && e[1] === id)), `${name}: the page saw every call before its result`);
      return { before, after };
    }
    const read = (n, id) => ({ name: 'file_read', args: { path: file(n) }, id }), web = (url, id) => ({ name: 'web_fetch', args: { url: site + url }, id });

    const A = await both('A', [read('f0.txt', 'a'), read('none.txt', 'b'), { name: 'file_read', args: '{"path":"C:/wo', id: 'c' }, read('f1.txt', 'd'), { name: 'file_list', args: { path: work }, id: 'e' },
      { name: 'file_write', args: { path: file('f2.txt'), content: 'new words' }, id: 'f' }, read('f2.txt', 'g'), read('f3.txt', 'h')], { tier: 'exec', atOnce: 4 });
    ok(A.after.most === 4, `A: the four reads in front of the edit run at the same time (${A.after.most})`);
    ok(/new words/.test(A.after.events.find(e => e[0] === 'tool_result' && e[1] === 'g')[4]), 'A: the read behind the edit sees the edit');
    // The same thread again, in the folder made anew: the file it wrote is not the one it left there.
    for (const old of [true, false]) {
      const calls = [read('f0.txt', 'a'), read('f1.txt', 'b'), { name: 'file_write', args: { path: file('f2.txt'), content: 'over it' }, id: 'c' }], thread = 's_twice_' + old;
      await run(calls, { old, tier: 'exec', atOnce: 2, thread }); const twice = await run(calls, { old, tier: 'exec', atOnce: 2, thread });
      ok(/workspace_file_changed/.test(twice.events.find(e => e[0] === 'tool_result' && e[1] === 'c')[4]) && fs.readFileSync(file('f2.txt'), 'utf8') === 'content 2', `A: a file that was changed in between is not written over, ${old ? 'in the old order' : 'with reads running ahead'}`);
    }

    const calls = [web('/plain1', 'a'), web('/plain2', 'b'), web(secret, 'c'), web('/plain3', 'd'), read('f0.txt', 'e')];
    const B = await both('B yes', calls, { mode: 'default', answer: 'allow', atOnce: 2 });
    ok(B.after.most === 2, `B: the two plain requests in front of the question run at the same time (${B.after.most})`);
    ok(JSON.stringify(B.after.asked) === JSON.stringify([['web_fetch', ['/plain1', '/plain2']]]), `B: one question, and only those two had left (${JSON.stringify(B.after.asked)})`);
    ok(B.after.visits.length === 4, 'B: after "yes" all four pages were read');
    const no = await both('B no', calls, { mode: 'default', answer: 'deny', atOnce: 2 });
    ok(!no.after.visits.some(url => url.startsWith('/c?')), 'B: after "no" the request with the data never leaves');

    const role = { id: 'reader', label: 'Reader', source: 'builtin', openaiTools: ['file_read'] };
    const C = await both('C', [web('/one', 'a'), web('/two', 'b'), read('f0.txt', 'c'), read('f1.txt', 'd')], { role });
    ok(C.after.visits.length === 0 && !C.after.ran.includes('web_fetch'), 'C: a role without web tools: nothing leaves');

    const D = await both('D', [web(secret, 'a'), web(secret, 'b'), read('f0.txt', 'c')], { mode: 'default' });
    ok(D.after.visits.length === 0 && D.after.asked.length === 0, 'D: nobody to ask: refused, nothing leaves');

    const again = Array.from({ length: 6 }, (_, i) => read('f0.txt', 'r' + i));
    const E = await both('E reads', again, { atOnce: 6 });
    ok(E.after.most === 6 && /loopWarning/.test(JSON.stringify(E.after.events)), `E: the same file six times: at the same time, and the reminder is there (${E.after.most})`);
    const write = i => ({ name: 'file_write', args: { path: file('same.txt'), content: 'same' }, id: 'w' + i });
    const E2 = await both('E writes', [read('f0.txt', 'a'), read('f1.txt', 'b'), ...[1, 2, 3, 4, 5].map(write), read('f2.txt', 'c')], { tier: 'exec' });
    ok(E2.after.most === 1 && E2.after.ran.filter(name => name === 'file_write').length === 4, 'E: a batch that runs into the loop guard keeps the old order');

    const nothing = Array.from({ length: 6 }, (_, i) => ({ name: 'file_write', args: 'null', id: 'n' + i }));
    await both('E null', nothing, { tier: 'exec' });

    const F = await run([read('f0.txt', 'a'), read('f1.txt', 'b'), read('f2.txt', 'c'), { name: 'file_write', args: { path: file('late.txt'), content: 'x' }, id: 'd' }], { tier: 'exec', atOnce: 3, stop: true });
    await sleep(200);
    ok(F.most === 3 && F.ran.length === 3, `F: stopped while three reads were running (${F.ran})`);
    ok(F.result.ok === false && !fs.existsSync(file('late.txt')) && now === 0, `F: it ends, and nothing starts afterwards (${F.result.error})`);

    const readOnce = () => app.__eval('toolCall')('file_read', { path: file('f5.txt') }, { sessionId: 's_read_ahead', turnSeq: 1, session: { id: 's_read_ahead', cwd: work }, config, workingDir: work });
    const first = await readOnce(); first.loopWarning = 'only for this call';
    const second = await readOnce();
    ok(second.cacheHit && !second.loopWarning, 'G: the next one who reads the file from the cache does not get the reminder');
    await app.flushWorkbenchLogs();
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  await fake.close(); page.close();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  t.done({ exit: true });
})();
