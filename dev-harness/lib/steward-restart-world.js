'use strict';
// A steward that lives through several program starts on one data folder, inside one test process (unit/steward-restart-*.test.js).
//
// A "program" is server.js run once more on the same folder, with a state of its own (compiled once, run for every start: reading its 140 000
// lines again each time took most of the test). crash() ends one without any goodbye: no timer of it runs on and it writes nothing any more. The files, the inbox and the turn of the steward are the real
// ones; only the model is played. Nothing waits for the clock: handle() empties the queue instead of the timer of five seconds.
// Set RUYI_HOME through this file only, before any copy of the server is read.
require('./self-isolate-home');
const fs = require('node:fs'), Module = require('node:module'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');
const { startFakeProvider, textFrames, usageFrame } = require('./fake-openai-provider');

const SERVER = path.resolve(process.env.RUYI_TEST_SERVER_JS || path.join(__dirname, '../../ruyi-workbench/app/server.js'));   // the variable: the same tests on an older server.js, as in lib/server-internals
const NAMES = ['startStewardInbox', 'stewardClearWake', 'stewardRuntime', 'stewardRunnerRuntime', 'runStewardTurn', 'createSession', 'updateSessionMeta', 'loadSession', 'saveSession', 'RUYI_EVENTS', 'StewardHooks', 'stewardInboxRetryDelay', 'stewardScheduleInboxDrain', 'stewardOnInboxBatch', 'desktopLifetimeStopInfrastructure', 'WorkDataMaintenanceHooks', 'flushWorkbenchLogs', 'stewardNoteHandled', 'stewardOnlyLooks', 'stewardRefusal', 'NATIVE_TOOL_TIER', 'runSessionTurn', 'SchedulerHooks', 'CompactionPlan', 'defaultConfig', 'stewardArchiveConversation', 'PrivacyGateway', 'PrivacyCore',
  'stewardAgreementStore', 'stewardAgreementUntil', 'stewardSelfServeInbox', 'stewardRecoveryEvents', 'stewardMarkTurnTainted', 'buildStewardSystemPrompt', 'ensureStewardSession', 'stewardThreadDigestRows', 'handleStewardApiRoutes', 'RUNTIME', 'stewardLetsGo', 'stewardNamesThread', 'stewardSentenceOf', 'stewardRunAct', 'stewardDowngradeActions', 'schedulerFireOnce', 'schedulerRuntime', 'mutateConfig',
  'schedulerRunNow', 'schedulerTick', 'startScheduler', 'stopScheduler', 'handleSchedulerApiRoutes', 'stopSession', 'stewardNextBatch',
  'stewardNormalizeSessionTurn', 'evaporateHistory', 'estimateHistoryTokens', 'providerWireProtocol', 'stewardResetConversation', 'stewardTalkOpen', 'stewardFoldQuietRound', 'schedulerDispatchFire', 'schedulerLoad', 'normalizeSchedulerTask', 'nextFireAt', 'stewardMergeInboxEvents',
  'stewardVisit', 'stewardEarlierTalk', 'stewardAwayReport', 'schedulerNotRun', 'stewardSeen', 'pendingQuestions', 'markInterruptedInterventions'];   // undefined on an older server.js that has not got the name
let program = null;
function load() {
  program ||= vm.compileFunction(fs.readFileSync(SERVER, 'utf8').replace(/^#![^\n]*/, '') + `\n;return { ${NAMES.map(name => `${name}: typeof ${name} === 'undefined' ? undefined : ${name}`).join(', ')} };`, ['exports', 'require', 'module', '__filename', '__dirname'],
    { filename: SERVER, importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  const module = new Module(SERVER, null); module.filename = SERVER;
  return program.call(module.exports, module.exports, Module.createRequire(SERVER), module, SERVER, path.dirname(SERVER));
}

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-steward-restart-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME;
// Every start looks for the command line programs of the person by starting them. On a computer that has them this takes over a second each time.
process.env.PATH = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32') : '/usr/bin:/bin';
// A program that crashed here leaves its long timers behind (the watch over a turn, for one). They do nothing, but they would keep the test open.
// The pause of the inbox (five seconds, one when a thread waits for an answer) rings for nobody: on a busy computer a test is still at work when it is over, and the steward would
// tell of threads of earlier tests in the middle of it. fast: a test that is about the pauses themselves.
const { setTimeout: startTimer } = globalThis, ofInbox = ms => ms >= 1000 && /\bstewardScheduleInboxDrain \(/.test(new Error().stack.split('\n')[3] || '');
let ring = null;
globalThis.setTimeout = Object.defineProperties((fn, ms, ...rest) => { if (ofInbox(ms)) { if (world.fast) { world.pauses.push(ms); ms = 1; } else ring = fn = () => {}; } const timer = startTimer(fn, ms, ...rest); if (ms >= 1000) timer.unref(); return timer; }, Object.getOwnPropertyDescriptors(startTimer));
const file = name => path.join(HOME, 'steward', name);
const json = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
const inbox = () => { try { return fs.readFileSync(file('inbox-v1.ndjson'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const world = { HOME, file, json, inbox, fake: null, answer: null, down: false, asked: 0, running: null, fast: false, pauses: [] };   // fast: the pauses of the steward are noted and not waited for   // answer(req): a reply of the test's own, or nothing for the usual one

world.open = async (more = {}) => {
  world.fake = await startFakeProvider({ handler: req => { world.asked += 1; const own = world.answer?.(req); return own ? own : world.down ? { status: 401, json: { error: { message: 'down' } } }
    : [...textFrames(JSON.stringify({ say: '看过了。', why: '收件箱', acts: [], actions: [] })), usageFrame(8, 4)]; } });
  world.config = {
    configSchema: 8, permissionMode: 'default', engineMode: 'interactive', activeProvider: 'fake', locale: 'zh-CN',
    providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: world.fake.url, apiKey: 'fake', model: 'm', models: [{ id: 'm', label: 'm' }] }],
    desktopMcp: { enabled: false, autodetect: false }, autoImportClaudeCodeMcp: false, includeWorkbenchMcp: false, subagentMaxPerTurn: 0, defaultWorkspace: HOME, recentWorkspaces: [],
    stewardEnabledV1: true, stewardProviderId: 'fake', stewardModel: 'm', stewardPollMs: 120000, stewardMaxTurnsPerHour: 200, stewardMaxCostPerDay: 0,
    stewardGlobalMaxCostPerDay: 0, stewardThreadBriefV1: false, stewardConversationRetention: 'forever', stewardAutoActions: { retry: false, resume: false, continueUnfinished: false }, ...more,
  };
  fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify(world.config));
};
world.close = async () => { world.crash(); await world.fake?.close(); fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5 }); };

world.crash = () => {
  if (!world.running) return;
  const { stewardRuntime, stewardRunnerRuntime, stewardClearWake } = world.running;
  clearInterval(stewardRuntime.timer); clearTimeout(stewardRunnerRuntime.debounceTimer); clearInterval(stewardRunnerRuntime.viewHeldTimer); stewardClearWake();
  stewardRuntime.running = false; stewardRunnerRuntime.stopped = true;       // the copy is still in memory: it must not do anything more
  world.running = null;
};
// The ordinary end: what the closing of the window and Ctrl+C both call (13ax, 13), and the time a closing program takes for its last writes.
world.closed = async () => { const app = world.running; app.StewardHooks.stopInbox({ closing: true }); await world.quiet(app); world.crash(); };
world.quiet = async app => { for (let i = 0; i < 400 && app.stewardRunnerRuntime.inflight; i++) await new Promise(resolve => startTimer(resolve, 10)); await new Promise(resolve => startTimer(resolve, 120)); };
world.start = async beforeFirstLook => {
  world.crash();
  world.running = load();
  if (beforeFirstLook) beforeFirstLook(world.running);
  await world.running.startStewardInbox(world.config);
  return world.running;
};
// Another program (a virus scanner, a backup) holds a file of the steward: the next `times` readings of it are refused, as Windows does it.
world.hold = (name, times) => {
  const real = fs.promises.readFile; world.held = 0;
  fs.promises.readFile = async (target, ...rest) => {
    if (world.held < times && String(target) === file(name)) { world.held += 1; throw Object.assign(new Error('EBUSY: held ' + name), { code: 'EBUSY' }); }
    return real.call(fs.promises, target, ...rest);
  };
  return () => { fs.promises.readFile = real; };
};
world.logged = async (app, kind) => {
  await app.flushWorkbenchLogs();
  const dir = path.join(HOME, 'logs');
  return fs.readdirSync(dir).flatMap(name => fs.readFileSync(path.join(dir, name), 'utf8').split('\n')).filter(line => line.includes('"' + kind + '"')).map(line => JSON.parse(line));
};
// A start while it runs is one more look at everything - unless a look is under way just then (400 ms after a hand-over): that one may have begun too early.
world.look = async app => { while (app.stewardRuntime.ticking) await new Promise(resolve => startTimer(resolve, 5)); return app.startStewardInbox(world.config); };
// A computer so busy that the five seconds of the inbox are over before the test goes on: what waits there is the test's to handle, and nobody else's.
world.late = async app => { ring(); await world.quiet(app); };
world.queued = app => app.stewardRunnerRuntime.queue.map(row => ({ kind: row.kind, session: row.sessionId, seq: Number(row.inboxSeq) || 0 }));
world.handle = async (app, only = () => true) => {
  const rt = app.stewardRunnerRuntime; clearTimeout(rt.debounceTimer); rt.debounceTimer = null;
  const batch = rt.queue.filter(only); rt.queue = rt.queue.filter(row => !batch.includes(row));
  return batch.length ? app.runStewardTurn({ trigger: 'inbox', events: batch }) : { ok: true, nothing: true };
};
// `handOver` presses the button of the page (that alone is an event for the steward); without it the thread is looked after without a word.
world.thread = async (app, title, { handOver = '' } = {}) => {
  const { id } = await app.createSession({ title, cwd: HOME });
  if (handOver) await app.updateSessionMeta(id, { stewardWatch: true, stewardWatchNote: handOver });
  else await app.saveSession(Object.assign(await app.loadSession(id), { stewardWatch: true }));
  return id;
};
world.turnEnds = async (app, id, turnSeq, text) => {
  const session = await app.loadSession(id), createdAt = new Date().toISOString();
  session.turnSeq = turnSeq; session.messages.push({ role: 'user', content: '做', turnSeq, createdAt }, { role: 'assistant', content: text, turnSeq, createdAt });
  await app.saveSession(session);
};

module.exports = world;
