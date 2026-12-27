'use strict';
require('./lib/self-isolate-home.js');
// 几个代理共用一个开着的程序(06ga):真回合、真编排、真 MCP 进程,假模型与假编辑器。
//   [S1] 两个代理各自 打开场景 → 运行 → 截图:两段不交错,各自看到自己的场景;等的那个期间一次模型请求都没有;换人的那句话只说一次。
//   [S2] 等的时间比各级空闲上限都长也不会被判卡住;占用的代理被停止,下一个马上轮到;主对话等的时候用户插话,不必等它轮到;
//        等的期间权限收紧了,轮到时不照旧执行。
//   [S3] 查资料的连接器照旧并行。
//   [S4] 两个代理的命令抢一个端口:第一次失败时说清楚,之后轮着跑,不再撞。
// 反向验证:RUYI_TEST_SERVER_JS 指到修前产物,S1 / S2 的先后与 S4 变红,S3 仍绿。
const cp = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { getFreePort } = require('./free-port.js');
const { loadServerInternals } = require('./lib/server-internals');
const { releaseEnvironment } = require('./lib/release-checks');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');

const t = createRunner('SHARED RESOURCES');
const { ok } = t;
async function until(label, ready, ms = 40000) {
  const end = Date.now() + ms;
  while (!ready()) { if (Date.now() >= end) throw new Error('timed out waiting for ' + label); await delay(20); }
}
const text = message => typeof message.content === 'string' ? message.content : JSON.stringify(message.content || '');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-shared-e2e-'));
  const cwd = path.join(root, 'work'), data = path.join(root, 'data'), log = path.join(root, 'editor.log');
  fs.mkdirSync(cwd); fs.mkdirSync(data); fs.writeFileSync(log, '');
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { WCW_TEST_NO_NET_ANCHORS: '1',
    WCW_AGENT_WORKFLOW_IDLE_MS: '4000', WCW_AGENT_NODE_IDLE_MS: '4000', WCW_TURN_IDLE_MS: '4000', WCW_TOOL_HEARTBEAT_MS: '500',
    WCW_SHARED_IDLE_MS: '1200000', WCW_SHARED_WAIT_MS: '1200000' });   // 闲置归还与等的上限都放到够不着:下面轮到谁,只可能是因为前一个结束了
  const git = args => cp.execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@t.local', ...args], { windowsHide: true, stdio: 'pipe' });
  const port = await getFreePort();
  fs.writeFileSync(path.join(cwd, 'serve.js'), `const [port, hold] = process.argv.slice(2), end = () => { console.log('served'); process.exit(0); };
const server = require('net').createServer();
server.on('error', error => { console.error('Error: listen ' + error.code + ': address already in use 127.0.0.1:' + port); process.exit(1); });
server.listen(port, '127.0.0.1', () => { setTimeout(end, Number(hold) || 60000); if (!Number(hold)) setInterval(() => require('fs').existsSync(hold) && end(), 50); });\n`);
  // S4: the first command keeps the port until the other agent waits for it (or has given up), however slow this computer is.
  let holding = '';
  const letGo = () => { if (holding) fs.writeFileSync(holding, ''); };
  const portTaken = () => new Promise(done => { const probe = net.connect(port, '127.0.0.1', () => { probe.destroy(); done(true); }).on('error', () => done(false)); });
  git(['init', '-q']); git(['add', '-A']); git(['commit', '-qm', 'start']);

  const requests = [], prompts = [], results = {};
  let endHolder = false;
  const fake = await startFakeProvider({ async handler(req) {
    const all = req.messages.filter(m => m.role === 'user').map(text).join('\n'), tools = req.messages.filter(m => m.role === 'tool').map(text);
    // 代理:任务文字里写着它是谁
    const job = text(req.messages.find(m => m.role === 'system') || {}).includes('子任务执行体') && /JOB (\w+) (\w+)/.exec(all);
    if (job) {
      const [, kind, me] = job, done = tools.length, edit = (name, more) => toolCallFrames('unreal-fake__' + name, { by: me, ...more }, `${me}_${done}`);
      requests.push({ me, at: Date.now() }); results[me] = tools;
      if (kind === 'scene') {
        await delay(250);
        return done === 0 ? edit('open_scene', { scene: me }) : done === 1 ? edit('run_scene') : done === 2 ? edit('take_shot') : textFrames('saw ' + tools[2]);
      }
      if (kind === 'hold') {
        if (!done) return edit('open_scene', { scene: me });
        req.open();   // 占着编辑器慢慢想:一直在吐字,不算卡住
        while (!endHolder && !req.res.destroyed && !req.res.writableEnded) { req.sse({ id: 'h', choices: [{ index: 0, delta: { content: '.' }, finish_reason: null }] }); await delay(300); }
        if (!req.res.writableEnded && !req.res.destroyed) { req.sse({ id: 'h', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }); req.end(); }
        return undefined;
      }
      if (kind === 'ticket') return done ? textFrames('ok') : toolCallFrames('tickets__get_ticket', { by: me }, 't_' + me);
      if (kind === 'port') {
        const last = tools.at(-1) || '', first = me.startsWith('early'), serve = hold => toolCallFrames('powershell_run', { command: `node serve.js ${port} ${hold}` }, `${me}_${done}`);
        if (!done && first) { holding = path.join(root, me); return serve(`"${holding}"`); }
        if (!done) {
          req.open();
          for (const end = Date.now() + 40000; !await portTaken() && Date.now() < end;) { req.sse(textFrames('.', { finish: null })[0]); await delay(100); }
          for (const frame of serve(200)) req.sse(frame);
          req.end();
          return undefined;
        }
        if (/EADDRINUSE/.test(last) && /sharedNote/.test(last) && done < 4) return serve(200);
        if (!first) letGo();
        return textFrames(/served/.test(last) ? 'served' : 'gave up');
      }
    }
    // 主对话
    prompts.push(JSON.stringify(req.messages));
    if (tools.length) return textFrames('done');
    const crew = /CREW (\{.*\})/.exec(all);
    if (crew) return toolCallFrames('orchestrate_agents', JSON.parse(crew[1]), 'crew');
    const main = /MAIN (\w+)/.exec(all)?.[1];
    if (main) return toolCallFrames('unreal-fake__open_scene', { by: main, scene: main }, main + '_0');
    return textFrames('ok');
  } });
  const editor = (id, tools) => ({ id, command: process.execPath, args: [path.join(__dirname, 'lib', 'fake-editor-mcp.js')], env: { FAKE_EDITOR_LOG: log, FAKE_EDITOR_TOOLS: tools }, enabled: true });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({
    configSchema: 14, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: cwd, subagentMaxPerTurn: 32, subagentMaxConcurrent: 4, subagentBudgetMigrated: true,
    autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, desktopMcp: { enabled: false, autodetect: false },
    semanticRetrievalV1: false, workDataEncryptionV1: false, schedulerEnabledV1: false, activeProvider: 'fake',
    externalMcpServers: [editor('unreal-fake', 'open_scene,run_scene,take_shot'), editor('tickets', 'get_ticket')],
    providers: [{ id: 'fake', label: 'Fixture', type: 'openai-compat', baseUrl: fake.url, apiKey: 'fixture-key', model: 'test-model' }],
  }));
  const srv = loadServerInternals(['createSession', 'runSessionTurn', 'stopSession', 'steerSessionCore', 'resourceLeases', 'resourceWaiters', 'killAllMcpClients', 'activeAgentRuns', 'EventStreamHooks', 'sessionPermissionModeOverrides']);
  const events = [];
  async function start(message) {
    const { id } = await srv.createSession({ title: message.slice(0, 30), cwd });
    const turn = { id, events: [], finished: false };
    turn.done = srv.runSessionTurn({ sessionId: id, message, cwd, source: 'http', onEvent: evt => { const row = { ...evt, at: Date.now() }; turn.events.push(row); events.push(row); if (evt.type === 'agent_resource' && evt.state === 'waiting' && evt.resources?.includes('shared:port-' + port)) letGo(); } }).finally(() => { turn.finished = true; });
    return turn;
  }
  const crew = (nodes, more = {}) => start('CREW ' + JSON.stringify({ nodes: nodes.map(([id, task, extra]) => ({ id, task, toolTier: 'exec', ...extra })), ...more }));
  const calls = () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const started = by => calls().find(row => row.state === 'start' && row.by === by);
  const waiting = (from, key) => events.slice(from).filter(evt => evt.type === 'agent_resource' && evt.resources?.includes('shared:unreal') && (!key || evt.agentKey === key));
  const notes = me => (results[me] || []).filter(row => row.includes('Another agent used')).length;
  try {
    /* ── S1 ── */
    const pair = await crew([['farm', 'JOB scene farm'], ['city', 'JOB scene city']]);
    await pair.done;
    const order = calls().filter(row => row.state === 'start').map(row => row.by), [first, second] = [order[0], order[0] === 'farm' ? 'city' : 'farm'];
    ok(order.join() === [first, first, first, second, second, second].join(), 'S1 each agent opens, runs and looks without the other in between: ' + order.join(' '));
    ok(['farm', 'city'].every(me => (results[me]?.[2] || '').includes(`"scene":"${me}"`)), 'S1 each agent sees its own scene');
    const [wait, got] = waiting(0, second);
    ok(wait?.state === 'waiting' && got?.state === 'acquired' && String(wait.blockers?.[0]?.group || '').endsWith(':' + first), 'S1 the page hears who waits for whom');
    ok(!!got && !requests.some(row => row.me === second && row.at > wait.at && row.at < got.at) && got.at - wait.at > 300, 'S1 no model request while it waits');
    ok(notes(first) === 0 && notes(second) === 1, 'S1 the hand-over is mentioned once, to the new user only');
    ok(prompts.length > 0 && prompts.every(prompt => /只开着一份的程序：unreal。/.test(prompt)), 'S1 the coordinator is told to test in turn');

    /* ── S2 ── */
    let from = events.length;
    const holder = await crew([['keeper', 'JOB hold keeper']], { background: true });
    await until('the holder has the editor', () => started('keeper'));
    const nextCrew = await crew([['later', 'JOB scene later']]);
    if (process.env.RUYI_TEST_SERVER_JS) await delay(1500);
    else await until('the second crew waits', () => waiting(from, 'later').length === 1);
    const talk = await start('MAIN main'), aside = await start('MAIN aside'), strict = await start('MAIN strict'), others = [talk, aside, strict];
    if (!process.env.RUYI_TEST_SERVER_JS) await until('the others wait', () => others.every(turn => turn.events.some(evt => evt.type === 'agent_resource' && evt.state === 'waiting')));
    srv.sessionPermissionModeOverrides.set(strict.id, 'plan');   // 用户在它等的时候改成只读
    await delay(9 * 1000);   // 两倍多于各级空闲上限
    ok(!nextCrew.finished && others.every(turn => !turn.finished) && !started('later') && !started('main'), 'S2 waiting longer than every idle limit is not taken for being stuck');
    const steered = await srv.steerSessionCore({ sessionId: aside.id, text: 'leave the editor, answer me', mode: 'interrupt' });
    await until('the interjection is answered', () => aside.finished, 10000).catch(() => {});
    ok(steered.body?.ok === true && aside.finished && !nextCrew.finished && !talk.finished && aside.events.some(evt => evt.type === 'tool_result' && evt.content?.steerInterrupted) && !started('aside'), 'S2 an interjection does not wait for the turn');
    const runId = [...srv.activeAgentRuns.values()].find(row => row.run.nodes.some(node => node.id === 'keeper'))?.run.id, stopped = Date.now();
    await srv.EventStreamHooks.agentRunAction({ sessionId: holder.id, runId, action: 'stop' });
    await until('the next one after the stop', () => started('later'));
    const gap = started('later').at - stopped;
    ok(gap >= 0, `S2 the holder is stopped, the next one gets it at once (${gap} ms)`);
    await Promise.all([nextCrew, holder, ...others].map(turn => turn.done));
    ok(!started('strict') && strict.events.some(evt => evt.type === 'tool_result' && /等待期间权限模式变成了 'plan'/.test(evt.content?.error || '')), 'S2 the mode got stricter while a conversation waited: its call is not made');
    ok((results.later?.[2] || '').includes('"scene":"later"') && started('main')?.at > calls().filter(row => row.by === 'later').at(-1).at, 'S2 the conversation that came later is served after the crew');
    ok(nextCrew.events.concat(talk.events).every(evt => evt.type !== 'result' || !evt.aborted), 'S2 nobody was aborted');

    /* ── S3 ── */
    await (await crew([['t1', 'JOB ticket t1'], ['t2', 'JOB ticket t2']])).done;
    const tickets = calls().filter(row => row.name === 'get_ticket');
    ok(tickets.map(row => row.state).join() === 'start,start,end,end', 'S3 a connector without a program behind it runs side by side as before');

    /* ── S4 ── */
    const own = { isolation: 'worktree' };
    await (await crew([['early', 'JOB port early', own], ['late', 'JOB port late', own]])).done;
    const clash = (results.late || []).filter(row => row.includes('EADDRINUSE')).length;
    ok(clash === 1 && /port was already in use/.test(results.late[0]) && /served/.test(results.late.at(-1)), 'S4 the first clash is explained, the repeat waits for the other one and works');
    ok(!/sharedNote/.test(JSON.stringify(results.early)), 'S4 the one that did not fail hears nothing');
    await (await crew([['early2', 'JOB port early2', own], ['late2', 'JOB port late2', own]])).done;
    ok(['early2', 'late2'].every(me => results[me]?.length === 1 && /served/.test(results[me][0])), 'S4 from then on the two take turns');
    ok(!srv.resourceLeases.size && !srv.resourceWaiters.length && !fake.errors.length, 'nothing is held once everybody is done');
  } finally {
    endHolder = true;
    srv.killAllMcpClients();
    await fake.close();
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* Windows handles may close later */ }
  }
}
main().catch(error => t.fail(error.stack || String(error))).finally(() => t.done({ exit: true }));
