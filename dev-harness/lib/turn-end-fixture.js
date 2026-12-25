'use strict';
// One scripted turn, run by three engines (provider, Claude Code, and the retired bridge of Kimi Code, retired-kimi.js) in this process on the real server.js:
// the engine writes report.md, waits at a gate, then answers, fails or is stopped. While it waits a test can change the
// conversation on disk or let a newer turn take over. The steps of the end are recorded in the order in which they happen.
// Use: const engines = await startEngines([...names of server.js]); const turn = await engines.run('claude', {...}); await engines.close();
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('./server-internals');
const { releaseEnvironment } = require('./release-checks');
const { withKimi } = require('./retired-kimi');
const { startFakeProvider, textFrames, toolCallFrames, usageFrame } = require('./fake-openai-provider');

const ENGINES = ['provider', 'claude', 'kimi'];
const ANSWER = 'Here is the [report](report.md). It lists what was found.';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Both command-line engines: write the file, say that they wait, go on when `go` is there, read from it how to end.
const WAIT = String.raw`
const gate = process.env.TURN_END_GATE;
const waitForGo = async () => { fs.writeFileSync(path.join(gate, 'waiting'), ''); for (;;) { try { const go = JSON.parse(fs.readFileSync(path.join(gate, 'go'), 'utf8')); return go; } catch {} await new Promise(r => setTimeout(r, 15)); } };
`;
const CLAUDE = `'use strict'; const fs = require('fs'), path = require('path');` + WAIT + String.raw`
const emit = row => process.stdout.write(JSON.stringify({ session_id: 'claude-native', ...row }) + '\n');
require('readline').createInterface({ input: process.stdin }).once('line', async line => {
  fs.writeFileSync(path.join(process.env.TURN_END_GATE, 'claude-prompt'), line);
  emit({ type: 'system', subtype: 'init', tools: [], model: 'claude-test' });
  const script = JSON.parse(process.env.TURN_END_SCRIPT || '{}'), file = path.join(process.cwd(), 'report.md');
  const tool = (id, name, args, content) => {
    emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input: args }] } });
    emit({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, is_error: false, content }] } });
  };
  if (script.says) emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: script.says }] } });
  for (const row of script.rows || []) emit(row);
  if (script.file !== false) { fs.writeFileSync(file, '# Report'); tool('write-1', 'Write', { file_path: file, content: '# Report' }, 'written'); }
  for (const [i, call] of (script.calls || []).entries()) tool('call-' + i, call.name, call.args, JSON.stringify(call.result));
  const go = await waitForGo();
  if (go.fail && go.fail.result) { emit({ type: 'result', subtype: 'success', is_error: true, result: go.fail.result, duration_ms: 5, num_turns: 1 }); return process.stdout.write('', () => process.exit(1)); }
  if (go.fail && go.fail.print) await new Promise(done => process.stdout.write(go.fail.print + '\n', done));
  if (go.fail) { if (!go.fail.silent) process.stderr.write((go.fail.stderr || 'The account has no access.') + '\n'); process.exit(3); }
  emit({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: go.answer }] } });
  emit({ type: 'result', subtype: 'success', is_error: false, result: go.answer, duration_ms: 5, num_turns: 1, total_cost_usd: 0.01, usage: { input_tokens: 100, output_tokens: 7 } });
  process.stdout.write('', () => process.exit(0));
});
`;
const KIMI = `import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline';` + WAIT + String.raw`
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('0.37.2-test'); process.exit(0); }
if (args[0] === 'provider') { console.log(JSON.stringify({ providers: {}, models: {} })); process.exit(0); }
if (args[0] !== 'acp') process.exit(2);
const send = row => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...row }) + '\n'), reply = (id, result) => send({ id, result });
const waiting = new Map(), chosen = { mode: 'default', model: 'kimi-code/k3-256k', thinking: 'high' };
const choices = { mode: ['default', 'plan', 'auto', 'yolo'], model: ['kimi-code/k3-256k'], thinking: ['low', 'medium', 'high', 'max'] };
const configOptions = () => Object.keys(choices).map(id => ({ id, currentValue: chosen[id], options: choices[id].map(value => ({ value })) }));
const modes = () => ({ currentModeId: chosen.mode, availableModes: choices.mode.map(id => ({ id })) });
readline.createInterface({ input: process.stdin }).on('line', async line => {
  let msg; try { msg = JSON.parse(line); } catch { return; }
  if (!msg.method) { const next = waiting.get(String(msg.id)); waiting.delete(String(msg.id)); if (next) next(msg); return; }
  if (msg.method === 'initialize') return reply(msg.id, { protocolVersion: 1, agentInfo: { name: 'Kimi Code CLI', version: '0.37.2-test' },
    agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} }, promptCapabilities: { embeddedContext: true } } });
  if (msg.method === 'session/new') return reply(msg.id, { sessionId: 'kimi-native', configOptions: configOptions(), modes: modes() });
  if (msg.method === 'session/resume') return reply(msg.id, { configOptions: configOptions(), modes: modes() });
  if (msg.method === 'session/set_config_option') { chosen[msg.params.configId] = msg.params.value; return reply(msg.id, { configOptions: configOptions() }); }
  if (msg.method !== 'session/prompt') { if (msg.id !== undefined) reply(msg.id, {}); return; }
  fs.appendFileSync(path.join(gate, 'prompts'), JSON.stringify(msg.params.prompt) + '\n');
  const sessionId = String(msg.params.sessionId), update = value => send({ method: 'session/update', params: { sessionId, update: value } });
  const script = JSON.parse(process.env.TURN_END_SCRIPT || '{}'), file = path.join(process.cwd(), 'report.md');
  const go = async () => {
    for (const [i, call] of (script.calls || []).entries()) {
      update({ sessionUpdate: 'tool_call', toolCallId: 'call-' + i, title: call.name, kind: 'other', status: 'in_progress', rawInput: call.args });
      update({ sessionUpdate: 'tool_call_update', toolCallId: 'call-' + i, status: 'completed', rawOutput: JSON.stringify(call.result) });
    }
    const go = await waitForGo();
    if (go.fail) return send({ id: msg.id, error: { code: -32000, message: 'The account has no access.' } });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: go.answer } });
    update({ sessionUpdate: 'usage_update', used: 1200, size: 262144 });
    reply(msg.id, { stopReason: 'end_turn', usage: { inputTokens: 100, outputTokens: 7, totalTokens: 107 } });
  };
  if (script.says) update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: script.says } });
  if (script.file === false) return go();
  update({ sessionUpdate: 'tool_call', toolCallId: 'write-1', title: 'Write', kind: 'edit', status: 'in_progress', rawInput: { path: file, content: '# Report' } });
  waiting.set('write-1', () => { update({ sessionUpdate: 'tool_call_update', toolCallId: 'write-1', status: 'completed', rawOutput: 'written' }); go(); });
  send({ id: 'write-1', method: 'fs/write_text_file', params: { sessionId, path: file, content: '# Report' } });
});
`;

async function startEngines(names = [], options = {}) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-end-')));
  const [data, work, gate, bin] = ['data', 'work', 'gate', 'bin'].map(name => path.join(root, name));
  for (const dir of [data, work, gate, bin]) fs.mkdirSync(dir);
  const claude = path.join(bin, 'claude.cjs'), kimi = path.join(bin, 'node_modules', '.bin', 'kimi.cmd'), kimiMain = path.join(bin, 'node_modules', '@moonshot-ai', 'kimi-code', 'dist', 'main.mjs');
  for (const file of [kimi, kimiMain]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(claude, CLAUDE); fs.writeFileSync(kimiMain, KIMI);
  fs.writeFileSync(kimi, `@"${process.execPath}" "%~dp0\\..\\@moonshot-ai\\kimi-code\\dist\\main.mjs" %*\r\n`);
  Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { TURN_END_GATE: gate, ...(options.env ? options.env(root) : {}) });
  const state = { script: {}, waiting: null, go: null, requests: [], judge: options.judge || null };
  const fake = await startFakeProvider({ async handler(req) {
    // Small requests of the workbench itself (a name for the thread, the check of a memory) have no tools.
    if (!req.tools.length) return state.judge ? state.judge(req) : textFrames('no');
    state.requests.push(req);
    if (state.script.file !== false && state.requests.length === 1)
      return [...(state.script.says ? textFrames(state.script.says, { finish: null }) : []), ...toolCallFrames('file_write', { path: path.join(work, 'report.md'), content: '# Report' }, 'write-1'), usageFrame(60, 5)];
    // The one check of its own files that this engine makes before it ends. Its answer is not shown.
    if (state.answered) return [...textFrames('自检通过。'), usageFrame(20, 2)];
    state.waiting();
    const go = await state.go;
    state.answered = true;
    if (go.fail) return { status: 400, json: { error: { message: 'The account has no access.' } } };
    return [...textFrames(go.answer), usageFrame(100, 7)];
  } });
  const config = { privacyModeV1: 'off', defaultWorkspace: work, includeWorkbenchMcp: false, autoImportClaudeCodeMcp: false, autoImportMcpServers: false, desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [],
    killPortOnStart: false, permissionMode: 'bypass', engineMode: 'legacy', stewardEnabledV1: true, stewardGlobalMaxTurnsPerHour: 2000, agentAutoWake: false, autoResumeClaudeSessions: false, kimiPath: kimi, claudePath: claude,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url + '/v1', apiKey: 'test', model: 'fake-model', models: ['fake-model'], enabled: true, pricing: { inputPerM: 1, outputPerM: 1, currency: 'USD' } }], ...(options.config || {}) };
  const app = loadServerInternals([...new Set(['createSession', 'loadSession', 'saveSession', 'mutateSession', 'runSessionTurn', 'updateSessionMeta', 'normalizeMission', 'activeChildren', 'turnSettlers', 'turnOutcomePending',
    'requestSessionExecutionStop', 'sessionExecutionSnapshot', 'AgentLoopHooks', 'RUYI_EVENTS', 'flushWorkbenchLogs', ...names])], { withEval: true, transform: withKimi });
  // The settings of a test go into the file of the program behind its back. A write of the program that is still on its way would put the
  // old ones back, so `run` and `thread` wait for it, and a read that has already begun counts as overtaken, as after a write of its own.
  const settled = () => app.__eval(`(async () => { for (let a, b; a !== configMutateChain || b !== configWriteChain;) { a = configMutateChain; b = configWriteChain; await a.catch(() => {}); await b.catch(() => {}); } })()`);
  function use(engine) {
    app.__eval('invalidateConfigReads()');
    if (engine === 'claude') process.env.WCW_FAKE_CLAUDE = claude; else delete process.env.WCW_FAKE_CLAUDE;
    fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ ...config, ...state.config, activeProvider: engine === 'provider' ? 'fake' : '', agentCliType: engine === 'kimi' ? 'kimi' : 'claude' }));
  }
  use('provider');

  // The steps of the end. Each is a function of server.js, so this holds wherever they are called from.
  const steps = [], times = new Map();
  const note = (step, detail) => { times.set(step, Date.now()); steps.push(detail === undefined ? [step] : [step, detail]); };
  global.__turnEndNote = note;
  for (const [name, detail] of [['reconcileWorkspaceTurnBaseline'], ['buildTurnSummary', 'a[2]'], ['finalizeMissionAfterTurn', 'a[1]'], ['appendUsageLedger', 'a[0].kind ? undefined : a[0]'], ['bumpMissionChangeSeq', 'a[1]']])
    app.__eval(`{ const real = ${name}; ${name} = function (...a) { ${name === 'appendUsageLedger' ? `if (!a[0].kind) ` : ''}__turnEndNote('${name}', ${detail || 'undefined'}); return real.apply(this, a); }; }`);
  app.__eval(`{ const real = saveTurnFinalSession; saveTurnFinalSession = async function (...a) { const saved = await real.apply(this, a); __turnEndNote('saveTurnFinalSession', { writer: a[1], saved }); return saved; }; }`);
  app.__eval(`{ const real = DeliveryHooks.capture; DeliveryHooks.capture = function (...a) { __turnEndNote('capture', a[2].finalText); return real.apply(this, a); }; }`);
  app.__eval(`{ const real = updateSessionMeta; updateSessionMeta = function (...a) { if (a[1].stewardLastTurn) __turnEndNote('outcome', a[1]); return real.apply(this, a); }; }`);
  app.__eval(`{ const real = logEvent; logEvent = function (record) { if (record.kind === 'turn_end') __turnEndNote('log', record); return real(record); }; }`);
  app.AgentLoopHooks.registerAgentLoopHook({ id: 'turn-end-trace', timeoutMs: 2000, onError: ctx => note('onError', ctx), onTurnEnd: ctx => note('onTurnEnd', ctx) });
  app.RUYI_EVENTS.subscribe((name, payload) => { if (name === 'thread.done') note('thread.done', payload); });

  // A thread that belongs to this engine.
  async function thread(engine, patch) {
    await settled(); use(engine);
    const session = await app.createSession({ cwd: work });
    if (patch) await app.mutateSession(session.id, patch);
    return session;
  }
  // `script` is what the engine does before the gate: { says, file: false, calls }; rows: lines that Claude Code prints as they are. `atGate(session on disk, live session)` runs
  // while it waits. `end` is 'ok', 'fail', 'stop' or 'idle' (nothing more comes until the turn is given up). `reason`: how Claude Code
  // fails: { result } in its result frame, { print } on its output, other { stderr }, or { silent } without a word.
  async function run(engine, { session, message = 'Write the report.', script = {}, atGate, end = 'ok', reason = true, answer = ANSWER, input = {}, real = false } = {}) {
    await settled(); use(engine);
    if (real) delete process.env.WCW_FAKE_CLAUDE;   // look for the program that the settings name
    for (const name of ['waiting', 'go', 'prompts']) fs.rmSync(path.join(gate, name), { force: true });
    process.env.TURN_END_SCRIPT = JSON.stringify(script);
    state.script = script; state.requests.length = 0; state.answered = false;
    let open; const waits = new Promise(resolve => { state.waiting = resolve; }); state.go = new Promise(resolve => { open = resolve; });
    session ||= await thread(engine);
    fs.rmSync(path.join(work, 'report.md'), { force: true });
    steps.length = 0;
    const events = [], running = app.runSessionTurn({ sessionId: session.id, message, cwd: work, ...input, onEvent: event => { events.push(event); if (['mission', 'turn_summary', 'process', 'result', 'error'].includes(event.type)) note('event ' + event.type, event); } });
    let over = false; void running.finally(() => { over = true; }).catch(() => {});
    for (let i = 0; engine !== 'provider' && !over && i < 2000 && !fs.existsSync(path.join(gate, 'waiting')); i++) await sleep(15);
    if (engine === 'provider') await Promise.race([waits, running]);
    let broken;
    if (atGate && !over) await Promise.resolve().then(() => atGate(session.id, app.activeChildren.get(session.id)?.session)).catch(error => { broken = error; });
    if (end === 'stop') app.requestSessionExecutionStop(session.id, app.sessionExecutionSnapshot(session.id), 'stopped');
    const go = { fail: end === 'fail' && reason, answer };
    // A stopped engine gets no answer to give: its process is ended, its request is broken off.
    if (!['stop', 'idle'].includes(end)) { open(go); fs.writeFileSync(path.join(gate, 'go.tmp'), JSON.stringify(go)); fs.renameSync(path.join(gate, 'go.tmp'), path.join(gate, 'go')); }
    const result = await running;
    open(go);
    if (broken) throw broken;
    for (let i = 0; app.turnOutcomePending.has(session.id) && i < 400; i++) await sleep(10);
    return { id: session.id, result, events, steps: steps.slice(), times: new Map(times), session: await app.loadSession(session.id) };
  }
  async function close() {
    await sleep(60); await fake.close(); await app.flushWorkbenchLogs();
    delete global.__turnEndNote;
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
  // What Kimi Code was given in the last turn, one text for each prompt.
  const kimiPrompts = () => { try { return fs.readFileSync(path.join(gate, 'prompts'), 'utf8').trim().split('\n'); } catch { return []; } };
  return { app, run, thread, close, root, data, work, state, fake, use, config, steps, kimiPrompts };
}

module.exports = { ENGINES, ANSWER, startEngines };
