'use strict';
require('./lib/self-isolate-home');
// Jobs of a component that go on after their turn, with real turns, a fake model and a fake engine that is a real process.
//  A  the turn ends first: the thread is not finished; when the job ends the record is checked and the thread is woken once,
//     and the turn that was woken carries the work into its summary and its delivery
//  B  with the setting off nobody is woken, the result waits for the next message
//  C  after Stop nobody is woken either
//  D  a job that failed wakes the thread too, and the summary says how it ended
//  G  a turn that was taken back: the thread is free at once and nobody is woken for its job
//  E  works of a helper in a step workflow belong to the turn of the thread
//  F  a helper that runs as Claude Code records its job in the folder of the thread
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { releaseEnvironment } = require('./lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { getFreePort } = require('./free-port.js');
const motion = require('./lib/fake-motion-engine');
const suite = createRunner('HYPERLINK LATE JOBS'), { ok } = suite;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const temp = fs.realpathSync.native(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-hl-late-'));
const dirs = Object.fromEntries(['home', 'data', 'engine', 'components', 'project', 'steps', 'cli'].map(name => [name, path.join(root, name)]));
for (const dir of Object.values(dirs)) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(dirs.home, dirs.data), { RUYI_TOOLBOX_HOME: root, RUYI_TOOLBOX_COMPONENTS_DIR: dirs.components, RUYI_BUNDLED_COMPONENTS: '0', RUYI_HYPERLINK: '1',
  RUYI_HYPERLINK_JOB_CHECK_MS: '200', WCW_FAKE_CLAUDE: motion.file });
for (const key of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) delete process.env[key];
fs.writeFileSync(path.join(dirs.components, 'kimodo.json'), JSON.stringify({ schema: 1, id: 'kimodo', kind: 'mcp', name: 'Ruyi Motion Engine', version: '2.1.0',
  run: { command: process.execPath, args: [motion.file, '--engine'], cwd: dirs.engine } }));

(async () => {
  const seen = [];
  // One submission for each word JOB_<label>_; the text says when the job may end.
  const fake = await startFakeProvider({ handler(req) {
    if (!req.tools.length) return textFrames('Title');
    const last = req.messages.at(-1), words = JSON.stringify(req.messages.filter(m => m.role === 'user').at(-1)?.content || '');
    seen.push({ words, tail: JSON.stringify(req.messages.slice(-4)) });
    if (last.role === 'tool') return textFrames('Handed over. I will tell you when it is ready.');
    if (words.includes('组件作业已结束')) return textFrames('The motion is ready.');
    const job = /(?:JOB|NODE)_([a-z]+)_/.exec(words)?.[1], helper = /CLI_([a-z]+)_/.exec(words)?.[1];
    if (helper) return toolCallFrames('orchestrate_agents', { nodes: [{ id: 'one', task: 'NODE_' + helper + '_ make it', engine: 'claude', toolTier: 'exec' }] }, 'call_' + helper);
    if (!job) return textFrames('Nothing to do.');
    const late = words.includes('LATE'), args = motion.submission(job, { ...(late ? { release: job } : {}), ...(words.includes('FAILS') ? { fails: true } : {}) }, late ? { rlinkWait: words.includes('HOLD') ? 60 : 0 } : {});
    return toolCallFrames('tool_invoke_exec', { name: 'toolbox_kimodo__motion_compose', arguments: args }, 'call_' + job);
  } });
  fs.writeFileSync(path.join(dirs.data, 'config.json'), JSON.stringify({ privacyModeV1: 'off', toolbox: { autoDiscover: true }, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false,
    externalMcpServers: [], enableMcpDropIn: false, bridgeExternalToolsToProvider: true, stewardEnabledV1: true, stewardPollMs: 120000, schedulerEnabledV1: false, permissionMode: 'bypass', toolLoadingMode: 'auto',
    subagentMaxPerTurn: 8, agentWorkflowMaxNodes: 8, defaultWorkspace: dirs.project, workspaces: ['project', 'steps', 'cli'].map(name => ({ path: dirs[name], read: true, write: true })),
    providers: [{ id: 'fixture', label: 'Fixture', type: 'openai-compat', baseUrl: fake.url, apiKey: 'synthetic', model: 'fake-model' }], activeProvider: 'fixture' }));
  const { loadServerInternals } = require('./lib/server-internals');
  const app = loadServerInternals(['startServer', 'RUNTIME', 'mutateConfig', 'createSession', 'loadSession', 'runSessionTurn', 'toolCall', 'turnSettlers', 'activeChildren', 'stewardLaunchingTurns', 'stopSession',
    'killAllMcpClients', 'flushWorkbenchLogs', 'RuyiHyperLink', 'stewardThreadBackgroundBusy', 'rewindSession']);
  const until = async (test, ms = 90000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) { const value = await test(); if (value) return value; } return null; };
  const quiet = id => !app.stewardLaunchingTurns.has(id) && !app.turnSettlers.has(id) && !app.activeChildren.has(id);
  const idle = id => until(async () => { if (!quiet(id)) return false; await sleep(120); return quiet(id); }, 120000);
  const start = async (title, cwd = dirs.project) => (await app.createSession({ title, cwd })).id;
  const turn = async (sessionId, message) => { await app.runSessionTurn({ sessionId, message, source: 'http', onEvent: () => {} }); await idle(sessionId); };
  const messages = async id => (await app.loadSession(id)).messages, wakes = async id => (await messages(id)).filter(m => m.meta?.origin === 'agent_wake').length;
  const summaries = async id => (await messages(id)).filter(m => m.turnSummary).map(m => m.turnSummary);
  const records = () => { const base = path.join(dirs.data, 'hyperlink'), out = []; if (fs.existsSync(base)) for (const dir of fs.readdirSync(base)) for (const file of fs.readdirSync(path.join(base, dir)))
    if (/^[a-f0-9]{32}\.json$/.test(file)) try { out.push({ dir, ...JSON.parse(fs.readFileSync(path.join(base, dir, file), 'utf8')) }); } catch { /* being written */ } return out; };
  const record = label => records().find(row => row.jobId === motion.jobOf(label)), folder = dir => motion.sha(fs.realpathSync(dir));
  const release = label => fs.writeFileSync(path.join(dirs.engine, 'release-' + label), '');
  const calls = (label, tool) => fs.readFileSync(path.join(dirs.engine, 'engine-calls.log'), 'utf8').trim().split('\n').map(JSON.parse).filter(row => row.id === motion.jobOf(label) && row.tool === tool).length;
  try {
    const port = await getFreePort();
    await app.startServer({ port, host: '127.0.0.1' });
    const get = async route => (await fetch('http://127.0.0.1:' + port + route, { headers: { 'x-wcw-token': app.RUNTIME.token } })).json();

    const a = await start('A');
    await turn(a, 'JOB_first_ LATE');
    ok(record('first')?.state === 'running' && app.RuyiHyperLink.openJobs(a).length === 1 && app.stewardThreadBackgroundBusy(a) === true, 'A the turn is over, its job goes on and the thread is not finished');
    const [before] = await summaries(a);
    ok(before.works?.length === 1 && before.works[0].state === 'running' && before.works[0].component === 'motion' && !before.works[0].main, 'A the summary names the work that is still being made', JSON.stringify(before.works));
    await sleep(700);
    ok(calls('first', 'kimodo_status') === 0 && await wakes(a) === 0, 'A nobody asks the component while its own file says that it works');
    release('first');
    ok(await until(async () => await wakes(a) === 1 && quiet(a)), 'A the end of the job wakes the thread');
    await idle(a);
    ok(record('first').state === 'done' && record('first').verifiedAt > 0 && calls('first', 'kimodo_status') === 1 && calls('first', 'motion_compose') === 1, 'A the component was asked once, nothing was submitted again');
    const woken = seen.find(row => row.tail.includes('自动唤醒'));
    ok(!!woken && /组件作业已结束 succeeded/.test(woken.tail) && woken.tail.includes(record('first').run), 'A the model gets the result and where to look it up', woken?.tail?.slice(0, 400));
    const after = (await summaries(a)).at(-1), work = after.works?.[0];
    ok(after.turnSeq === 2 && work?.state === 'done' && work.main?.ref === 'rlink:' + work.run + ':0' && work.title === 'motion_compose', 'A the woken turn delivers the work', JSON.stringify(after.works));
    ok(!JSON.stringify(after.works).includes('jobs/'), 'A without a path');
    ok(app.RuyiHyperLink.openJobs(a).length === 0 && app.stewardThreadBackgroundBusy(a) === false, 'A now the thread is finished');
    const late = await get('/api/steward/delivery?sessionId=' + a + '&turnSeq=1'), now = await get('/api/steward/delivery?sessionId=' + a + '&turnSeq=2');
    ok(late.ok && late.works?.[0]?.state === 'done' && now.works?.[0]?.main?.ref === work.main.ref, 'A the delivery of either turn shows the work as it is now', JSON.stringify([late.works, now.works, late.error]));
    await sleep(900);
    ok(await wakes(a) === 1, 'A once');

    await app.mutateConfig(config => { config.agentAutoWake = false; });
    const b = await start('B');
    await turn(b, 'JOB_second_ LATE');
    release('second');
    ok(await until(() => record('second').state === 'done') && await until(() => !app.RuyiHyperLink.openJobs(b).length), 'B the record learns the end without a turn');
    await sleep(2200);
    ok(await wakes(b) === 0 && !app.stewardThreadBackgroundBusy(b), 'B with the setting off the thread sleeps on and counts as finished');
    const count = seen.length;
    await turn(b, 'anything new?');
    ok(seen.slice(count).some(row => row.tail.includes('组件作业已结束 succeeded')), 'B the next message brings the result along');
    ok((await summaries(b)).at(-1).works?.[0]?.state === 'done', 'B and that turn delivers the work');
    await app.mutateConfig(config => { config.agentAutoWake = true; });

    const c = await start('C'), running = app.runSessionTurn({ sessionId: c, message: 'JOB_third_ LATE HOLD', source: 'http', onEvent: () => {} }).catch(() => null);
    ok(await until(() => record('third')?.state === 'running'), 'C the turn waits for its job');
    await sleep(300);
    app.stopSession(c, 'user_stop');
    await running; await idle(c);
    release('third');
    ok(await until(() => record('third').state === 'done'), 'C the job itself is not stopped');
    await sleep(2200);
    ok(await wakes(c) === 0, 'C Stop is Stop: nobody wakes the thread');

    const d = await start('D');
    await turn(d, 'JOB_fourth_ LATE FAILS');
    release('fourth');
    ok(await until(async () => await wakes(d) === 1 && quiet(d)), 'D a failed job is news as well');
    ok(/组件作业已结束 failed/.test(seen.filter(row => row.tail.includes('自动唤醒')).at(-1)?.tail) && (await summaries(d)).at(-1).works?.[0]?.state === 'failed', 'D and its turn says so, because the turn before said that it was being made');

    const g = await start('G');
    await turn(g, 'hello');
    await turn(g, 'JOB_seventh_ LATE');
    const back = await app.rewindSession(g, 2, { rollbackFiles: false });
    ok(back.ok && !app.RuyiHyperLink.openJobs(g).length && !app.stewardThreadBackgroundBusy(g), 'G a turn that was taken back leaves no job behind', JSON.stringify(back).slice(0, 200));
    await turn(g, 'something else');
    release('seventh');
    await sleep(2400);
    ok(await wakes(g) === 0 && !(await summaries(g)).at(-1).works, 'G and its end is no news for this conversation');

    const steward = (name, args) => app.toolCall(name, args, { session: { id: 'steward', kind: 'steward', providerHistory: [] }, sessionId: 'steward', trigger: 'user', userPressed: true });
    const opened = await steward('steward_thread_new', { title: 'steps', cwd: dirs.steps, brief: { userText: 'two steps' }, steps: [{ task: 'NODE_step_ make the motion', toolTier: 'exec' }, { task: 'write a word', toolTier: 'read' }] });
    ok(opened.ok, 'E the steward opens a thread with steps', JSON.stringify(opened).slice(0, 300));
    await idle(opened.sessionId);
    ok(await until(async () => (await summaries(opened.sessionId)).length > 0), 'E its turn ends');
    ok((await summaries(opened.sessionId))[0].works?.[0]?.run === record('step')?.run && record('step').state === 'done', 'E the work of the helper stands in the summary of the thread', JSON.stringify((await summaries(opened.sessionId))[0].works));

    const f = await start('F', dirs.cli);
    await turn(f, 'CLI_shell_ LATE');
    ok(record('shell')?.state === 'done' && record('shell').dir === folder(dirs.cli), 'F a helper of Claude Code records its job in the folder of the thread', JSON.stringify(record('shell') || {}).slice(0, 200));
    ok((await summaries(f)).at(-1).works?.[0]?.run === record('shell')?.run, 'F and the summary names it');
    ok(fake.errors.length === 0, 'the fake model had no trouble', String(fake.errors[0] || ''));
  } catch (error) { suite.fail(error.stack || error.message); }
  finally {
    app.killAllMcpClients(); await fake.close().catch(() => {}); await app.flushWorkbenchLogs().catch(() => {});
    await sleep(300);
    // Windows can hold the folder of the engine for a while after its exit. A folder left in Temp is no failure.
    if (path.dirname(root) === temp) await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {});
    suite.done();
    setTimeout(() => process.exit(process.exitCode || 0), 500);
  }
})();
