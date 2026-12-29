'use strict';
// Several threads and helpers in one folder: a real `serve` process with an invented home, and a scripted model. Used by
// folder-together.e2e.js, folder-store-past-command.e2e.js, commands-together.e2e.js, folder-news.e2e.js and other-computer.e2e.js; grown from the measuring programs of plan 171.
//
//   const lab = await openLab({ env });                      // env: more switches of the server; prefix, account: names of its folders;
//                                                            // program(root): { command, server }, a copy of the program elsewhere
//   const cwd = lab.project('name', { git: true, files });   // files: { 'a.txt': 'a\n' }
//   lab.plan.one = [{ call: ['file_read', { path: 'a.txt' }] }, { call: [...], after: () => lab.there('flag') }];
//   const turn = lab.turn(cwd, 'one', 'title');              // says "MARK one"; turn.events grows while it runs; await turn.done
//   lab.steps.one[0]                                         // { tool, askedAt, answeredAt, result }
//   lab.crew(cwd, ['one', 'two'])                            // the same marks as helpers of one thread
// A step waits until `after` is true before the model asks for it. Order is proved by flags and by what is still running,
// not by the clock: other suites run on the same computer.
const cp = require('node:child_process'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { startFakeProvider, textFrames, toolCallFrames } = require('./fake-openai-provider');
const { releaseEnvironment } = require('./release-checks');
const { killOwnTree } = require('./kill-own-tree');
const { getFreePort } = require('../free-port');

const wait = ms => new Promise(done => setTimeout(done, ms));
async function until(what, look, timeout = 60000) {
  for (const end = Date.now() + timeout; Date.now() < end; await wait(40)) { const got = await look(); if (got) return got; }
  throw new Error('never: ' + what);
}
const json = text => { try { return JSON.parse(text); } catch { return { raw: String(text).slice(0, 2000) }; } };
// What a tool answered, without the line about files of other threads that can stand behind it (folder-news.e2e.js).
const answerOf = text => json(String(text).split('\n\nFiles that other conversations have just changed')[0]);

// A program for a command that runs until it is told to go on. node hold.js <started> <go> [then: what it does at the end]
const HOLD = `const fs = require('fs'), [started, go, then] = process.argv.slice(2);
const kept = then && fs.existsSync('shared.txt') ? fs.readFileSync('shared.txt', 'utf8') : '';
fs.writeFileSync(started, '1');
const timer = setInterval(() => { if (!fs.existsSync(go)) return; clearInterval(timer);
  if (then === 'write') fs.writeFileSync('made.csv', 'a,b');
  if (then === 'format') fs.writeFileSync('shared.txt', kept + 'by the command\\n');
  console.log('held'); }, 40);
`;

async function openLab({ env = {}, config = {}, prefix = 'ruyi-one-folder-', account = 'home', program } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix)), data = path.join(root, 'data'), flags = path.join(root, 'flags');
  for (const dir of [data, flags]) fs.mkdirSync(dir, { recursive: true });
  const base = releaseEnvironment(path.join(root, account), data), plan = {}, steps = {}, asked = {}, errors = [];
  const flag = name => path.join(flags, name).replace(/\\/g, '/'), there = name => fs.existsSync(flag(name)), raise = name => fs.writeFileSync(flag(name), '1');
  const textOf = message => typeof message?.content === 'string' ? message.content : JSON.stringify(message?.content || '');
  // contextWindow in the settings below: without it the history of a thread was shortened in the middle of a test in some runs.
  const fake = await startFakeProvider({ async handler(request) {
    const said = request.messages.filter(message => message.role === 'user').map(textOf).join('\n'), answers = request.messages.filter(message => message.role === 'tool').map(textOf);
    if (!request.tools.length) return textFrames('ok');   // a title or a summary is asked for, not a step
    const isHelper = textOf(request.messages.find(message => message.role === 'system')).includes('子任务执行体'), crew = !isHelper && /CREW (\{.*\})/.exec(said);
    if (crew) return answers.length ? textFrames('crew done') : toolCallFrames('orchestrate_agents', JSON.parse(crew[1]), 'crew_call');
    const mark = [...said.matchAll(/MARK ([\w-]+)/g)].at(-1)?.[1], script = plan[mark];
    if (!script) return textFrames('ok');
    asked[mark] = request.messages.filter(message => message.role === 'user').map(textOf);   // what the model has been told, in the last request
    const row = steps[mark] ||= [];
    if (answers.length && row[answers.length - 1] && !row[answers.length - 1].answeredAt) Object.assign(row[answers.length - 1], { answeredAt: Date.now(), result: answerOf(answers.at(-1)) });
    const step = script[answers.length];
    if (!step) return textFrames('finished');
    if (step.after) await until('the step ' + mark + ' ' + answers.length, step.after).catch(error => { errors.push(error.message); });
    row[answers.length] = { tool: step.call[0], askedAt: Date.now() };
    return toolCallFrames(step.call[0], step.call[1], mark + '_' + answers.length);
  } });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'bypass', toolLoadingMode: 'full', defaultWorkspace: root, subagentMaxPerTurn: 32, subagentMaxConcurrent: 6, subagentBudgetMigrated: true,
    autoImportClaudeCodeMcp: false, importAgentInstructions: false, includeWorkbenchMcp: false, externalMcpServers: [], desktopMcp: { enabled: false, autodetect: false }, semanticRetrievalV1: false, schedulerEnabledV1: false, workDataEncryptionV1: false,
    stewardEnabledV1: true, stewardWorkspaceParallelV1: true, stewardMaxParallelThreads: 20, stewardGlobalMaxTurnsPerHour: 2000, stewardGlobalMaxCostPerDay: 0,
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'fixture-key', model: 'fake-model', contextWindow: 200000 }], activeProvider: 'fake', ...config }));
  // RUYI_TEST_SERVER_JS: a server.js from before the change, to see the checks fail there.
  const { command, server } = program?.(root) || { command: process.execPath, server: path.resolve(process.env.RUYI_TEST_SERVER_JS || path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'server.js')) }, port = await getFreePort(), err = fs.openSync(path.join(root, 'server.err'), 'w');
  const child = cp.spawn(command, [server, 'serve', '--port', String(port)], { cwd: root, env: { ...base, WCW_TEST_NO_NET_ANCHORS: '1', WCW_NO_BROWSER: '1', ...env }, stdio: ['ignore', 'ignore', err], windowsHide: true });
  const address = 'http://127.0.0.1:' + port;
  let token = '';
  async function api(route, body, method = body ? 'POST' : 'GET') {
    const response = await fetch(address + route, { method, headers: { 'content-type': 'application/json', 'x-wcw-token': token }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(60000) });
    return { status: response.status, ...json(await response.text()) };
  }
  async function close() {
    if (child.exitCode === null) { const closed = new Promise(done => child.once('close', done)); killOwnTree(child); await closed; }
    await fake.close(); fs.closeSync(err);
    try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* a process that just ended may still hold a file */ }
  }
  try {
    const file = path.join(data, 'runtime.json');
    token = (await until('the service starts', () => { if (child.exitCode !== null) throw new Error('the server ended: ' + fs.readFileSync(path.join(root, 'server.err'), 'utf8').slice(-1000)); const now = fs.existsSync(file) && json(fs.readFileSync(file, 'utf8')); return now && now.pid === child.pid && now; })).token;
  } catch (error) { await close(); throw error; }

  const git = (dir, ...args) => cp.execFileSync('git', ['-C', dir, ...args], { windowsHide: true, stdio: 'pipe', encoding: 'utf8' });
  function project(name, { git: isGit = false, files = {} } = {}) {
    const dir = path.join(root, 'projects', name); fs.mkdirSync(dir, { recursive: true });
    for (const [file, text] of Object.entries({ 'hold.js': HOLD, 'a.txt': 'a\n', 'shared.txt': 'line 1\n', ...files })) fs.writeFileSync(path.join(dir, file), text);
    if (isGit) { git(dir, 'init', '-q', '-b', 'main'); for (const row of [['user.name', 'U'], ['user.email', 'u@x'], ['core.autocrlf', 'false']]) git(dir, 'config', ...row); git(dir, 'add', '-A'); git(dir, 'commit', '-qm', 'start'); }
    return dir;
  }
  // The command that holds the folder until raise(name + '-go'). tool: powershell_run, or script_run for node.
  const hold = (name, then = '') => ({ call: ['powershell_run', { command: `node hold.js '${flag(name)}' '${flag(name + '-go')}' ${then}`.trim(), timeoutMs: 300000 }] });
  function turn(cwd, mark, title = mark, message = 'MARK ' + mark) {
    const events = [], row = { events, id: '', done: null, asked: () => asked[mark] || [] };
    row.done = (async () => {
      row.id = (await api('/api/sessions', { title, cwd })).session.id;
      const response = await fetch(address + '/api/chat/stream', { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': token }, body: JSON.stringify({ sessionId: row.id, cwd, message }), signal: AbortSignal.timeout(240000) });
      let buffer = ''; const decoder = new TextDecoder();
      for await (const part of response.body) {
        buffer += decoder.decode(part, { stream: true });
        for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) { const line = buffer.slice(0, at).replace(/^data: /, '').trim(); if (line) try { events.push({ at: Date.now(), ...JSON.parse(line) }); } catch { /* keep-alive */ } }
      }
      return row;
    })();
    row.done.catch(() => {});
    return row;
  }
  const crew = (cwd, marks, title = 'crew') => turn(cwd, '', title, 'CREW ' + JSON.stringify({ nodes: marks.map(mark => ({ id: mark, task: 'MARK ' + mark, toolTier: 'exec' })) }));
  const answered = mark => until('the answer to ' + mark, () => steps[mark]?.length && steps[mark].length === plan[mark].length && steps[mark].every(step => step.answeredAt) && steps[mark]);
  return { root, home: path.join(root, account), child, data, address, token: () => token, plan, steps, errors, fake, flag, there, raise, hold, project, git, api, turn, crew, answered, until, wait, close, read: (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8') };
}
module.exports = { openLab };
