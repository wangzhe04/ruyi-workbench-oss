'use strict';
// Everyday trouble must not keep a backup from being made, and a backup must not lock the program. On a real server: the
// model of the steward does not answer, a question of the page is open, a component was switched off, a chat was handed to
// a stopped steward, and neither the index of the projection nor today's log can be written.
require('./lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness'), { home, serve, job, sleep } = require('./lib/data-backup-server'), { getFreePort } = require('./free-port'), { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const t = createRunner('DATA BACKUP WAITING'), { ok } = t;
// Folders with the names of these files; midnight may pass during the test.
const BLOCKED = ['sessions/.pretender/projection-index.json', ...[0, 1].map(days => 'logs/workbench-' + new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) + '.ndjson')];

(async () => {
  const place = home('ruyi 等待 e2e-'), work = path.join(place.dir, 'w'), toolbox = path.join(place.dir, 'tb'), service = path.join(place.dir, 'service.js'); let rt = null;
  const dead = await startFakeProvider({ handler: () => ({ status: 404, json: { error: { message: 'model_not_found' } } }) }), good = await startFakeProvider({ handler: () => textFrames('done') });
  const provider = (id, url) => ({ id, label: id, type: 'openai-compat', baseUrl: url, apiKey: 'k', model: id + '-m', models: [{ id: id + '-m' }] });
  // No real agent program of this computer may answer instead.
  const PATH = process.env.PATH.split(path.delimiter).filter(dir => !['claude', 'claude.cmd', 'claude.exe', 'kimi', 'kimi.cmd', 'kimi.exe'].some(name => fs.existsSync(path.join(dir, name)))).join(path.delimiter);
  const until = async (what, look) => { for (const end = Date.now() + 40000; Date.now() < end; await sleep(100)) { const value = await look(); if (value) return value; } throw Error('waited in vain for ' + what + ' ' + JSON.stringify((await rt.call('GET', '/api/steward/state')).value).slice(0, 900)); };
  try {
    for (const dir of [work, place.usual, path.join(toolbox, 'components')]) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(service, "require('http').createServer((q,s)=>s.end(JSON.stringify({ok:true,component:'fake-c'}))).listen(Number(process.env.FAKE_P),'127.0.0.1')");
    fs.writeFileSync(path.join(toolbox, 'components', 'fake-asr.json'), JSON.stringify({ schema: 1, id: 'fake-asr', kind: 'service', name: 'fake', version: '1', run: { command: process.execPath, args: [service], cwd: place.dir, env: {} },
      service: { port: await getFreePort(), portEnv: 'FAKE_P', health: '/health', component: 'fake-c' }, provides: [{ type: 'asr', basePath: '/v1', model: 'm' }] }));
    fs.writeFileSync(path.join(place.usual, 'config.json'), JSON.stringify({ permissionMode: 'default', defaultWorkspace: work, providers: [provider('old', dead.url), provider('new', good.url)], activeProvider: 'old',
      agentWorkflowMaxNodes: 16, subagentMaxPerTurn: 16, desktopMcp: { enabled: false, autodetect: false }, autoImportMcpServers: false, autoImportClaudeCodeMcp: false, agentAutoWake: false }));
    for (const name of BLOCKED) fs.mkdirSync(path.join(place.usual, name), { recursive: true });
    rt = await serve(place, { env: { PATH, RUYI_TOOLBOX_HOME: toolbox } }); const get = async route => (await rt.call('GET', route)).value;
    const component = async () => (await get('/api/status')).toolbox.components.find(row => row.id === 'fake-asr')?.state; await until('the component', async () => await component() === 'running');
    const backup = watch => job(rt, { kind: 'backup', directory: path.join(place.dir, 'out') }, { watch, wait: 60000 });

    const sessionId = (await rt.call('POST', '/api/sessions', { title: 't', cwd: work })).value.session.id, runId = (await rt.call('POST', '/api/agent-workflow/launch', { token: rt.token, sessionId, nodes: [{ id: 'root', task: 'lies etwas', toolTier: 'read' }] })).value.runId;
    await until('the failed run', async () => (await get('/api/agent-runs/' + runId + '?sessionId=' + sessionId)).run?.status === 'failed');
    await until('the event that the steward cannot handle', async () => (await get('/api/steward/state')).queued > 0);
    const retried = rt.call('POST', '/api/agent-runs/' + runId, { token: rt.token, sessionId, action: 'retry_node', nodeId: 'root', provider: 'new', model: 'new-m' });
    const ask = await until('the question', async () => (await get('/api/interventions?sessionId=' + sessionId)).pending?.find(row => row.toolName === 'retry_node'));
    const blockers = new Set(); let refused = 0, answer = null, asked = 0;
    const made = await backup(async view => {
      for (const row of view.blockers || []) blockers.add(row.kind); if ((await rt.call('GET', '/api/sessions')).status !== 200 && !answer) refused++;
      if (!answer && blockers.has('requests') && ++asked > 3) answer = await rt.call('POST', '/api/permission/decision', { requestId: ask.interventionId || ask.id, behavior: 'allow' });
    });
    ok(blockers.has('requests') && blockers.has('questions') && refused === 0, 'A1 the backup waits for the open question, says so, and the program stays usable: ' + [...blockers] + ' ' + refused);
    ok(answer?.status === 200 && (await retried).value.ok === true, 'A2 the question can be answered: ' + answer?.status);
    ok(made.state === 'done' && made.result.files > 0, 'A3 then the backup is made, although the model of the steward does not answer: ' + JSON.stringify(made.error || made.seconds));
    ok((await get('/api/steward/state')).queued > 0 || (await get('/api/steward/state')).inflight === 'inbox', 'A4 the steward still has its events and tries again');

    ok((await rt.call('POST', '/api/steward/stop', {})).status === 200 && (await rt.call('PATCH', '/api/sessions/' + sessionId, { stewardWatch: true })).status === 200, 'B1 the steward is stopped, then a chat is handed to it');
    ok((await rt.call('POST', '/api/config', { toolbox: { autoDiscover: true, disabled: ['fake-asr'] } })).status === 200, 'B2 the component is switched off'); await until('the end of the component', async () => await component() !== 'running');
    const second = await backup(); ok(second.state === 'done', 'B3 the next backup is made: ' + JSON.stringify(second.error || second.seconds));
    const block = root => { for (const name of BLOCKED) { fs.rmSync(path.join(root, name), { recursive: true, force: true }); fs.mkdirSync(path.join(root, name), { recursive: true }); } };
    const target = path.join(place.user, '恢复 的数据'), restored = await job(rt, { kind: 'restore', file: second.result.file, target }); ok(restored.state === 'done', 'C1 restored: ' + JSON.stringify(restored.error || ''));
    ok((await job(rt, { kind: 'switch', target })).state === 'done', 'C2 the next start uses the restored data'); await rt.call('POST', '/api/data-backup/exit', {}); await rt.closed; block(target);
    rt = await serve(place, { env: { PATH, RUYI_TOOLBOX_HOME: toolbox } }); const moved = await job(rt, { kind: 'home' });
    ok(moved.state === 'done' && fs.existsSync(path.join(place.usual, 'sessions', sessionId + '.json')), 'C3 the data is moved back to the usual place: ' + JSON.stringify(moved.error || moved.seconds));
    for (const name of BLOCKED.slice(0, 2)) ok(fs.statSync(path.join(target, name)).isDirectory(), 'C4 it could not be written all the time: ' + path.basename(name));
  } catch (error) { t.fail('fatal: ' + (error?.stack || error) + (rt ? rt.output().slice(-800) : '')); }
  if (rt && rt.child.exitCode === null) await rt.stop().catch(() => {}); await dead.close(); await good.close();
  fs.rmSync(place.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); t.done({ exit: true });
})();
