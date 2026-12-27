'use strict';
// The working folder of a thread lies on a drive that does not answer (a share that is gone), or not yet (a disk that sleeps, a NAS). Whole provider turns with
// a model in this process; the drive is a local folder whose file calls hang. The limits are made short (FOLDER_WAIT_MS), the real ones have a line of their own.
require('../lib/self-isolate-home');
const { test, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-slow-folder-'));
process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
process.env.WCW_TEST_NO_NET_ANCHORS = '1';
const app = loadServerInternals(['createSession', 'runSessionTurn', 'loadSession', 'saveSession', 'flushWorkbenchLogs', 'folderAnswers', 'foldersAsked', 'folderSilent', 'FOLDER_WAIT_MS', 'prepareTurnFolder',
  'captureTurnFolders', 'saveMemory', 'ThreadWorkspace', 'StewardHooks', 'turnSettlers', 'readConfig', 'workspaceBaselinePathKey',
  'registerWorkspaceAttribution', 'workspaceAttributionOwners', 'stewardArbiter', 'stewardArbiterCwdKey', 'askTurnFolder'], { withEval: true });
const limits = { ...app.FOLDER_WAIT_MS };
const short = { first: 200, again: 60 }, wait = ms => Object.assign(app.FOLDER_WAIT_MS, short, ms), patient = { first: 60000, again: 60000 };   // patient: this computer may be busy
wait();
after(async () => { await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
const put = (at, text) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); };
let count = 0;
const folder = () => {
  const cwd = path.join(root, 'away' + ++count);
  put(path.join(cwd, 'CLAUDE.md'), 'FOLDER-NOTES');
  put(path.join(cwd, '.ruyi', 'skills', 'house', 'SKILL.md'), '---\nname: house\ndescription: HOUSE-SKILL\n---\nBODY-OF-HOUSE\n');
  put(path.join(cwd, '.ruyi', 'agents.json'), JSON.stringify({ roles: [{ id: 'mason', label: 'Mason', description: 'MASON-ROLE', prompt: 'x' }] }));
  return cwd;
};
fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({
  configSchema: 13, defaultWorkspace: folder(), locale: 'en-US', toolLoadingMode: 'full', stewardEnabledV1: true, stewardThreadBriefV1: false, permissionMode: 'bypass', stewardWorkspaceParallelV1: false,
  autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false }, searchBackend: { type: 'none' },
  newThreadEngine: 'global', activeProvider: 'fixture', providers: [{ id: 'fixture', type: 'openai-compat', label: 'Fixture', model: 'fixture', baseUrl: 'http://127.0.0.1:1' }],
}));
app.__eval(`
  capabilitiesForSessionTurn = async () => null;
  collectBridgedToolsForTurn = async () => ({ tools: [], route: new Map() });
  providerFetch = async () => { throw Error('unexpected request'); };
  openAiStreamOnce = async ({ onEvent, body }) => {
    module.exports.bodies = (module.exports.bodies || []).concat(JSON.stringify(body));
    if (module.exports.calls?.length) return { text: '', toolCalls: [await module.exports.calls.shift()()], finishReason: 'tool_calls' };
    onEvent({ type: 'assistant_delta', text: 'First answer' });
    return { text: 'First answer', toolCalls: [], finishReason: 'stop' };
  };`);
const lastBody = () => app.__eval('module.exports.bodies.at(-1)');

// The drive: every asynchronous call below cwd waits until wake() or fail(). A synchronous one would hold up the whole program: it is only written down.
let drive = null;
function away(cwd) {
  const key = app.workspaceBaselinePathKey(cwd);
  const below = at => typeof at === 'string' && (app.workspaceBaselinePathKey(at) === key || app.workspaceBaselinePathKey(at).startsWith(key + path.sep));
  const real = [], waiting = new Set(), seen = { open: [], most: 0, sync: [] };
  const replace = (on, name, make) => { const was = on[name]; on[name] = Object.assign(make(was), was); real.push(() => { on[name] = was; }); };
  for (const name of ['realpath', 'stat', 'lstat', 'readdir', 'readFile', 'access', 'open']) replace(fs.promises, name, was => (at, ...args) => {
    if (!below(at) || !drive) return was(at, ...args);
    seen.open.push([name, path.relative(cwd, at)]);
    return new Promise((resolve, reject) => {
      const row = { go: () => was(at, ...args).then(resolve, reject), fail: () => reject(Object.assign(Error('gone'), { code: 'ENOENT' })) };
      waiting.add(row); seen.most = Math.max(seen.most, waiting.size);
    });
  });
  for (const name of ['statSync', 'lstatSync', 'existsSync', 'readFileSync', 'readdirSync', 'realpathSync']) replace(fs, name, was => (at, ...args) => { if (below(at) && drive) seen.sync.push([name, at]); return was(at, ...args); });
  replace(fs.realpathSync, 'native', was => (at, ...args) => { if (below(at) && drive) seen.sync.push(['native', at]); return was(at, ...args); });
  const end = how => { drive = null; for (const row of waiting) row[how](); waiting.clear(); for (const back of real.reverse()) back(); real.length = 0; };
  return drive = { seen, wake: () => end('go'), fail: () => end('fail') };
}
afterEach(() => { drive?.wake(); wait(); });
const answered = async cwd => { while (app.foldersAsked.get(app.workspaceBaselinePathKey(cwd))?.open) await new Promise(resolve => setTimeout(resolve, 5)); };
async function thread({ cwd = folder(), ...more } = {}) {
  const session = await app.createSession({ title: 'Slow folder', cwd });
  if (Object.keys(more).length) await app.saveSession(Object.assign(await app.loadSession(session.id), more));
  return { cwd, id: session.id, async turn(message = 'Hello') {
    const events = [], result = await app.runSessionTurn({ sessionId: session.id, message, onEvent: event => events.push(event) });
    const text = events.filter(e => e.type === 'assistant_delta').map(e => e.text).join('');
    return { events, result, text, lines: text.split('\n').filter(line => /working folder does not answer/.test(line)).length, body: app.__eval('(module.exports.bodies || []).length') ? lastBody() : '' };
  } };
}
const whole = body => ['FOLDER-NOTES', 'HOUSE-SKILL', 'MASON-ROLE'].filter(word => body.includes(word));

async function tools(t, ...steps) {
  const calls = app.__eval('module.exports.calls = []');
  steps.forEach(([name, input, before]) => calls.push(async () => {
    await before?.();
    return { id: 'call_' + ++count, name, rawArgs: JSON.stringify(input) };
  }));
  try {
    const { events } = await t.turn();
    const results = events.filter(e => e.type === 'tool_result').map(e => e.content);
    assert.equal(results.length, steps.length, JSON.stringify(events.filter(e => e.type === 'error')));
    return results;
  } finally { calls.length = 0; }
}
const writePlan = (content, before) => ['file_write', { path: 'plan.txt', content }, before];

test('an expired admission probe cannot replace the lock on a retargeted junction', async () => {
  wait(limits);
  const cwd = path.join(root, 'queued-link'), physical = folder(), config = await app.readConfig();
  fs.symlinkSync(folder(), cwd, 'junction');
  const sessionId = 'sess_queued', owner = { sessionId, signal: new AbortController().signal };
  const holder = await app.StewardHooks.acquireTurnSlot({ sessionId: 'sess_holder', cwd: physical, config });
  app.turnSettlers.set(sessionId, owner);
  let slot, waited = false;
  try {
    assert.equal(await app.askTurnFolder(cwd, config, owner), true);
    fs.unlinkSync(cwd);
    fs.symlinkSync(physical, cwd, 'junction');
    slot = await app.StewardHooks.acquireTurnSlot({ sessionId, cwd, config, executionOwner: owner, onEvent(e) {
      if (e.state !== 'waiting') return;
      waited = true;
      owner.folderWait.until = Date.now() - 1000;
      holder.release();
    } });
    assert.ok(waited && slot.granted);
    const blocker = () => app.__eval('stewardArbiterCwdLock')({ sessionId: 'sess_direct', cwdKey: app.stewardArbiterCwdKey(physical) }, true)?.sessionId;
    assert.equal(blocker(), sessionId);
    const prepared = await app.prepareTurnFolder({ id: sessionId, cwd }, cwd, config, owner);
    assert.equal(blocker(), sessionId);
    assert.equal(prepared.projectDir, cwd);
  } finally { slot?.release(); holder.release(); app.turnSettlers.delete(sessionId); }
});

test('a silent folder blocks command classification and commands without a lease', async () => {
  const t = await thread(), gone = away(t.cwd);
  const restore = app.__eval(`(() => {
    const call = toolCall;
    toolCall = async () => ({ ok: true });
    return () => { toolCall = call; };
  })()`);
  try {
    const results = await tools(t, ['powershell_run', { command: 'git status' }],
      ['powershell_run', { command: 'Get-Content example.txt' }],
      ['tool_invoke_exec', { name: 'powershell_run', arguments: { command: 'Get-Content other.txt' } }],
      ['powershell_run', { command: 'Get-Content restored.txt' }, async () => { gone.wake(); await answered(t.cwd); }]);
    assert.deepEqual({ sync: gone.seen.sync, results: results.map(r => r.code || r.ok) },
      { sync: [], results: ['workspace_file_busy', 'workspace_file_busy', 'workspace_file_busy', true] });
  } finally { restore(); gone.wake(); }
});

for (const group of [false, true]) test('a responsive folder explains ' + (group ? 'changed group membership' : 'a lock conflict'), async t => {
  wait(limits);
  const cwd = path.join(root, 'busy-link-' + ++count), physical = folder();
  fs.symlinkSync(folder(), cwd, 'junction');
  const session = await thread({ cwd }), acquire = app.StewardHooks.acquireTurnSlot;
  if (group) assert.ok(app.ThreadWorkspace.join(await app.loadSession(session.id), 'shared'));
  const holder = !group && await acquire({ sessionId: 'sess_other', cwd: physical, config: await app.readConfig() });
  t.mock.method(app.StewardHooks, 'acquireTurnSlot', async input => {
    const slot = await acquire(input);
    fs.unlinkSync(cwd);
    fs.symlinkSync(physical, cwd, 'junction');
    return slot;
  });
  try {
    const calls = app.__eval('module.exports.calls = []');
    calls.push(() => ({ id: 'call_busy', name: 'file_write', rawArgs: JSON.stringify(writePlan('blocked')[1]) }));
    const { text, body, events } = await session.turn();
    assert.equal(app.folderSilent(cwd), false);
    assert.equal(events.find(e => e.type === 'tool_result')?.content.code, 'workspace_file_busy');
    assert.equal(fs.existsSync(path.join(physical, 'plan.txt')), false);
    assert.deepEqual(whole(body), []);
    for (const message of [text, body]) {
      assert.doesNotMatch(message, /working folder (does|did) not answer/);
      assert.match(message, group ? /group membership (has )?changed/i : /working folder is (busy|in use)/i);
    }
  } finally { if (holder) holder.release(); }
});

test('default permission checks do not ask a silent drive about the write target', async () => {
  const t = await thread({ permissionMode: 'default' }), gone = away(t.cwd);
  const timeout = setTimeout(() => { app.turnSettlers.get(t.id)?.cancel('stopped'); gone.wake(); }, 10000);
  try {
    const results = await tools(t, writePlan('blocked'));
    assert.deepEqual(gone.seen.open, [['realpath', '']]);
    assert.equal(results[0].code, 'workspace_file_busy');
  } finally { clearTimeout(timeout); gone.wake(); }
});

for (const created of [false, true]) test('a fast missing folder after a long queue wait, created while waiting: ' + created, async () => {
  wait(limits);
  const cwd = path.join(root, 'missing-' + ++count), t = await thread({ cwd });
  const acquire = app.StewardHooks.acquireTurnSlot;
  app.StewardHooks.acquireTurnSlot = async input => {
    assert.equal(fs.existsSync(cwd), false);
    input.executionOwner.folderWait.until = Date.now() - 1000;
    if (created) put(path.join(cwd, 'CLAUDE.md'), 'FOLDER-NOTES');
    return acquire(input);
  };
  try {
    const [result] = await tools(t, writePlan('new'));
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(fs.readFileSync(path.join(cwd, 'plan.txt'), 'utf8'), 'new');
    assert.equal(lastBody().includes('did not answer when this turn began'), false);
    if (created) assert.ok(lastBody().includes('FOLDER-NOTES'));
  } finally { app.StewardHooks.acquireTurnSlot = acquire; }
});

for (const recovery of ['never', 'before admission', 'after grant']) test('CLI admission through a silent junction, recovery: ' + recovery, async t => {
  wait(limits);
  const physical = folder(), cwd = path.join(root, 'cli-link-' + ++count);
  fs.symlinkSync(physical, cwd, 'junction');
  const session = await thread({ cwd, engineRoute: { engine: 'agent', agentCliType: 'claude' } });
  const original = fs.promises.realpath;
  const probe = t.mock.method(fs.promises, 'realpath', async (at, ...args) => {
    if (at === cwd) throw Object.assign(Error('gone'), { code: 'UNKNOWN' });
    return original(at, ...args);
  });
  assert.equal(await app.folderAnswers(cwd), false);
  const recovered = recovery === 'before admission';
  if (recovered) probe.mock.restore();
  const holder = await app.StewardHooks.acquireTurnSlot({ sessionId: 'sess_direct', cwd: physical, config: await app.readConfig() });
  const acquire = app.StewardHooks.acquireTurnSlot;
  if (recovery === 'after grant') t.mock.method(app.StewardHooks, 'acquireTurnSlot', async input => {
    const slot = await acquire(input);
    probe.mock.restore();
    return slot;
  });
  const restore = app.__eval(`(() => {
    const run = runClaudeTurn, git = captureGitWorkspaceBaseline;
    captureGitWorkspaceBaseline = async () => null;
    runClaudeTurn = async ({session, config, onEvent}) => {
      const baseline = await captureTurnFolders(session, session.cwd, config);
      onEvent({ type: 'fixture_cli', kind: baseline.kind });
    };
    return () => { runClaudeTurn = run; captureGitWorkspaceBaseline = git; };
  })()`);
  const events = [];
  try {
    const result = await app.runSessionTurn({ sessionId: session.id, message: 'Hello', onEvent(e) {
      events.push(e);
      if (e.state === 'waiting') holder.release();
    } });
    assert.deepEqual(events.filter(e => e.type === 'fixture_cli').map(e => e.kind), recovered ? ['tree'] : [], result.error);
    if (recovered) {
      assert.ok(events.some(e => e.state === 'waiting'));
      assert.equal(app.folderSilent(cwd), false);
    } else {
      assert.equal(result.ok, false);
      assert.match(result.error, /working folder is busy or could not be verified/);
      assert.equal(app.folderSilent(cwd), recovery === 'never');
    }
  } finally { restore(); holder.release(); }
});

test('a missing CLI folder is claimed under its physical parent before creation', async () => {
  const physical = folder(), link = path.join(root, 'parent-link'), sessionId = 'sess_missing';
  fs.symlinkSync(physical, link, 'junction');
  let claimed;
  const owner = { sessionId, signal: new AbortController().signal, claimFolder(dir) { claimed = dir; return true; } };
  app.turnSettlers.set(sessionId, owner);
  try {
    wait(limits);
    await app.__eval('claimCliFolder')(path.join(link, 'new'), {}, owner);
    assert.equal(claimed, path.join(fs.realpathSync.native(physical), 'new'));
    assert.equal(fs.existsSync(claimed), false);
  } finally { app.turnSettlers.delete(sessionId); }
});

test('existing helper writes through a recovered junction respect the physical lock', async () => {
  const physical = folder(), cwd = path.join(root, 'helper-link');
  fs.symlinkSync(physical, cwd, 'junction');
  const t = await thread({ cwd }), holder = await app.StewardHooks.acquireTurnSlot({ sessionId: 'sess_direct', cwd: physical, config: await app.readConfig() });
  const gone = away(cwd), actions = ['merge', 'retry_node', 'resume'];
  const restore = app.__eval(`(() => {
    const { action } = SubWorkspaceHooks, retry = retryFailedAgentNode, resume = resumeAgentRunByModel;
    SubWorkspaceHooks.action = retryFailedAgentNode = resumeAgentRunByModel = async () => ({ ok: true });
    return () => { SubWorkspaceHooks.action = action; retryFailedAgentNode = retry; resumeAgentRunByModel = resume; };
  })()`);
  try {
    const results = await tools(t, ...actions.map((action, i) => ['orchestrate_agents',
      { action, runId: 'run_fixture', nodeId: 'node', expectedAttempt: 1 }, i ? null : async () => { gone.wake(); await answered(cwd); }]));
    assert.deepEqual(results.map(row => row.error), actions.map(() => 'workspace_file_busy'));
  } finally { restore(); holder.release(); }
});

test('a write cannot bypass verification while the group folder is still silent', async () => {
  const t = await thread();
  assert.equal(app.ThreadWorkspace.join(await app.loadSession(t.id), 'shared'), true);
  const gone = away(t.cwd), timeout = setTimeout(gone.wake, 5000);
  try {
    const [result] = await tools(t, writePlan('stale'));
    assert.equal(result.code, 'workspace_file_busy');
    assert.deepEqual(gone.seen.sync, []);
    assert.equal(fs.existsSync(path.join(t.cwd, 'plan.txt')), false);
  } finally { clearTimeout(timeout); gone.wake(); }
});

test('recovery keeps a completed group write protected until a full read', async () => {
  const t = await thread(), peer = await thread({ cwd: t.cwd });
  for (const row of [t, peer]) assert.equal(app.ThreadWorkspace.join(await app.loadSession(row.id), 'shared'), true);
  assert.equal((await tools(peer, writePlan('peer')))[0].ok, true);
  const gone = away(t.cwd);
  const [stale, read, fresh] = await tools(t, writePlan('stale', async () => { gone.wake(); await answered(t.cwd); }),
    ['file_read', { path: 'plan.txt' }], writePlan('merged'));
  assert.equal(stale.code, 'workspace_file_changed', JSON.stringify(stale));
  assert.equal(read.content, 'peer');
  assert.equal(fresh.ok, true);
  assert.equal(fs.readFileSync(path.join(t.cwd, 'plan.txt'), 'utf8'), 'merged');
});

for (const early of [false, true]) test('replaced group root blocks a write on recovery ' + (early ? 'before preparation' : 'before dispatch'), async () => {
  const t = await thread(), head = await app.loadSession(t.id);
  assert.equal(app.ThreadWorkspace.join(head, 'shared'), true);
  const gone = away(t.cwd);
  const redirect = async () => {
    gone.wake(); await answered(t.cwd);
    fs.renameSync(t.cwd, t.cwd + '-original'); fs.mkdirSync(t.cwd);
  };
  const acquire = app.StewardHooks.acquireTurnSlot;
  if (early) app.StewardHooks.acquireTurnSlot = async input => { const slot = await acquire(input); await redirect(); return slot; };
  try {
    const [result] = await tools(t, writePlan('stale', early ? null : redirect));
    assert.equal(result.ok, false);
    assert.equal(fs.existsSync(path.join(t.cwd, 'plan.txt')), false);
  } finally { app.StewardHooks.acquireTurnSlot = acquire; }
});

test('a silent junction still waits behind the same requested folder', async () => {
  const cwd = path.join(root, 'link');
  fs.symlinkSync(folder(), cwd, 'junction');
  const config = await app.readConfig(), acquire = sessionId => app.StewardHooks.acquireTurnSlot({ sessionId, cwd, config });
  const first = await acquire('sess_one');
  const gone = away(cwd);
  try {
    assert.equal(await app.folderAnswers(cwd), false);
    let waiting;
    const blocked = new Promise(resolve => { waiting = resolve; });
    const second = app.StewardHooks.acquireTurnSlot({ sessionId: 'sess_two', cwd, config, onEvent: e => {
      if (e.state === 'waiting') waiting(true);
    } });
    const waited = await Promise.race([blocked, second.then(() => false)]);
    first.release(); (await second).release();
    assert.equal(waited, true);
    assert.deepEqual(gone.seen.sync, []);
  } finally { gone.wake(); first.release(); }
});

test('a recovered junction holds the physical key through the end of the turn', async () => {
  const physical = folder(), link = path.join(root, 'recover-link');
  fs.symlinkSync(physical, link, 'junction');
  const t = await thread({ cwd: link }), gone = away(link);
  let held;
  const [result] = await tools(t, writePlan('saved', async () => { gone.wake(); await answered(link); }),
    ['file_read', { path: 'plan.txt' }, () => { held = [...app.stewardArbiter.running.values()].find(row => row.sessionId === t.id)?.cwdKey; }]);
  assert.equal(result.ok, true);
  assert.equal(held, app.stewardArbiterCwdKey(physical));
});

test('a recovered junction checks the physical lock before the first write', async () => {
  const physical = folder(), link = path.join(root, 'other-link');
  fs.symlinkSync(physical, link, 'junction');
  const t = await thread({ cwd: link }), first = await app.StewardHooks.acquireTurnSlot({ sessionId: 'sess_physical', cwd: physical, config: await app.readConfig() });
  const gone = away(link);
  try {
    const [result] = await tools(t, writePlan('collision', async () => { gone.wake(); await answered(link); }));
    assert.equal(result.code, 'workspace_file_busy', JSON.stringify(result));
    assert.equal(fs.existsSync(path.join(physical, 'plan.txt')), false);
  } finally { first.release(); }
});

test('a background command above a silent folder shares its files without a Git probe', async () => {
  const parent = folder(), child = path.join(parent, 'sub');
  fs.mkdirSync(child);
  const end = app.registerWorkspaceAttribution('sess_parent', parent, parent, 'background'), gone = away(child);
  let leave;
  try {
    assert.equal(await app.folderAnswers(child), false);
    leave = app.registerWorkspaceAttribution('sess_child', child, parent);
    assert.equal([...app.workspaceAttributionOwners].find(x => x.sessionId === 'sess_child').shared, true);
    assert.deepEqual(gone.seen.sync, []);
  } finally { leave?.(); end(); }
});

test('Windows folder probes share a pending request regardless of case', { skip: process.platform !== 'win32' }, async () => {
  const cwd = folder(), gone = away(cwd), probes = [app.folderAnswers(cwd), app.folderAnswers(cwd.toUpperCase())];
  gone.wake();
  assert.deepEqual(await Promise.all(probes), [true, true]);
  assert.equal(gone.seen.open.length, 1);
});

test('admission and preparation share the first and repeat wait limits after UNKNOWN', async t => {
  const cwd = folder(), session = { id: 'sess_budget', cwd }, owner = { signal: new AbortController().signal };
  app.turnSettlers.set(session.id, owner);
  wait(limits);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  t.mock.method(fs.promises, 'realpath', () => new Promise((resolve, reject) => {
    setTimeout(() => reject(Object.assign(Error('gone'), { code: 'UNKNOWN' })), delay);
  }));
  let delay;
  const elapsed = [];
  try {
    for (const limit of [limits.first, limits.again]) {
      const start = Date.now();
      delay = limit - 200;
      const admission = app.askTurnFolder(cwd, {}, owner);
      t.mock.timers.tick(delay); await admission;
      delay = 1700;
      const ready = app.prepareTurnFolder(session, cwd, {}, owner).then(() => Date.now() - start);
      t.mock.timers.tick(200); await new Promise(resolve => setImmediate(resolve));
      t.mock.timers.tick(1500); elapsed.push(await ready);
    }
    assert.ok(elapsed[0] <= limits.first && elapsed[1] <= limits.again, JSON.stringify(elapsed));
  } finally { app.turnSettlers.delete(session.id); }
});

test('a drive that is gone: one short wait, one line, the model knows what it was not told, and what is the person\'s own is still there', async () => {
  const t = await thread({ skills: [{ id: 'house', source: 'project' }] });
  assert.equal((await app.saveMemory({ scope: 'global', id: 'tea', name: 'tea', description: 'Hello: the person drinks TEA-NOT-COFFEE', body: 'TEA-NOT-COFFEE' }, t.cwd)).ok, true);
  const gone = away(t.cwd), first = await t.turn();
  assert.match(first.text, /First answer/, JSON.stringify(first.events.filter(e => e.type === 'error')));
  assert.equal(first.lines, 1, first.text);
  assert.deepEqual(whole(first.body), []);
  assert.match(first.body, /did not answer when this turn began[^\]]+file_read before you change/);
  assert.match(first.body, /TEA-NOT-COFFEE/, 'the notes of the person lie elsewhere');
  assert.ok(!first.events.some(e => e.type === 'stderr' && /house/.test(e.text)), 'a skill nobody looked for is not reported as missing');
  assert.deepEqual(gone.seen.sync, []);
  assert.ok(gone.seen.most <= 2, 'Node has four hands for all files of the program: ' + JSON.stringify(gone.seen.open));
  // The question is still open: the next turn neither waits nor asks.
  wait(patient);
  const asked = gone.seen.open.length, began = Date.now(), second = await t.turn();
  assert.equal(second.lines, 1); assert.equal(gone.seen.open.length, asked); assert.ok(Date.now() - began < 50000);
  // It fails at last, as a share does after 21 seconds. That is no answer: the folder counts as silent, and is asked again with the short limit.
  wait(); gone.fail(); await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.folderSilent(t.cwd), true);
  assert.equal(app.__eval('MemoryFolderHooks.host.folderHangs')(t.cwd), false, 'who looks for the notes of this folder may ask again');
  assert.equal((await app.loadSession(t.id)).cwd, t.cwd);
  // The drive is back.
  wait(patient);
  const third = await t.turn();
  assert.equal(third.lines, 0); assert.deepEqual(whole(third.body), ['FOLDER-NOTES', 'HOUSE-SKILL', 'MASON-ROLE']);
  assert.equal(app.foldersAsked.has(app.workspaceBaselinePathKey(t.cwd)), false);
});

test('a disk that sleeps is waited for: its rules are there, and nothing is said', async () => {
  assert.ok(limits.first > 10000 && limits.again === 2000, 'a disk needs 5 to 10 seconds');
  const t = await thread(), asleep = away(t.cwd);
  wait(patient); setTimeout(asleep.wake, 300);
  const turn = await t.turn();
  assert.equal(turn.lines, 0); assert.deepEqual(whole(turn.body), ['FOLDER-NOTES', 'MASON-ROLE']); assert.doesNotMatch(turn.body, /did not answer when this turn began/);
});

test('the turn looks again when it begins: a folder that came back while it waited for its place is read', async () => {
  const t = await thread(), gone = away(t.cwd), acquire = app.StewardHooks.acquireTurnSlot;
  app.StewardHooks.acquireTurnSlot = async input => { assert.equal(app.folderSilent(t.cwd), true); wait(patient); gone.wake(); await answered(t.cwd); return acquire(input); };
  try { const turn = await t.turn(); assert.equal(turn.lines, 0); assert.deepEqual(whole(turn.body), ['FOLDER-NOTES', 'MASON-ROLE']); }
  finally { app.StewardHooks.acquireTurnSlot = acquire; }
});

test('who stops the turn does not wait for the folder', async () => {
  const t = await thread(); away(t.cwd);
  wait(patient);
  const began = Date.now(), running = t.turn();
  while (!drive.seen.open.length) await new Promise(resolve => setTimeout(resolve, 5));
  app.turnSettlers.get(t.id).cancel('stopped');
  const turn = await running;
  assert.ok(Date.now() - began < 50000); assert.equal(turn.result.stopped, true); assert.ok(turn.events.some(e => e.type === 'process' && e.state === 'stopped')); assert.equal(turn.text, '');
  assert.equal(app.folderSilent(t.cwd), false, 'nobody has waited long enough to say so');
});

test('the same for a later round of a long task', async () => {
  const t = await thread(), session = await app.loadSession(t.id), stop = new AbortController(), owner = { signal: stop.signal, cancelRequested: false };
  away(t.cwd); wait(patient); app.turnSettlers.set(t.id, owner);
  try {
    const round = app.prepareTurnFolder(session, t.cwd, await app.readConfig(), owner);
    owner.cancelRequested = true; stop.abort();
    await assert.rejects(round, { code: 'STEWARD_TURN_CANCELLED' });
  } finally { app.turnSettlers.delete(t.id); }
});

test('a folder that is not there is not a silent one, but one on a share that has just failed is', async () => {
  const missing = path.join(root, 'never-made'); wait(patient);
  assert.equal(await app.folderAnswers(missing), true); assert.equal(app.foldersAsked.has(app.workspaceBaselinePathKey(missing)), false);
  // What Windows says about an address that nobody has (measured): UNKNOWN, the first time after 50 seconds, then after 3.
  const cwd = folder(), realpath = fs.promises.realpath;
  fs.promises.realpath = async () => { throw Object.assign(Error('gone'), { code: 'UNKNOWN' }); };
  try { assert.equal(await app.folderAnswers(cwd), false); assert.equal(app.folderSilent(cwd), true); } finally { fs.promises.realpath = realpath; }
  assert.equal(await app.folderAnswers(cwd), true); assert.equal(app.folderSilent(cwd), false);
});

test('two threads that begin at once ask the folder once', async () => {
  wait(patient);
  const cwd = folder(), asleep = away(cwd), both = [app.folderAnswers(cwd), app.folderAnswers(cwd)];
  assert.equal(asleep.seen.open.length, 1); asleep.wake();
  assert.deepEqual(await Promise.all(both), [true, true]); assert.equal(app.foldersAsked.has(app.workspaceBaselinePathKey(cwd)), false);
});

test('the steward reads nothing in the folder, so he says nothing; an undo knows that nothing was recorded; news of other threads wait', async () => {
  const t = await thread(), config = await app.readConfig(), session = await app.loadSession(t.id), other = { id: 'sess_other', cwd: t.cwd, createdAt: 'x' };
  for (const head of [session, other]) assert.equal(await app.ThreadWorkspace.hear(head, t.cwd), null);
  app.ThreadWorkspace.noteFiles('sess_other', [{ file: path.join(fs.realpathSync.native(t.cwd), 'news.js'), op: 'modify' }]);
  const gone = away(t.cwd);
  assert.equal((await app.prepareTurnFolder(session, t.cwd, config)).silent, true);
  assert.deepEqual(await app.prepareTurnFolder({ ...session, kind: 'steward' }, t.cwd, config).then(row => [row.projectDir, row.silent]), ['', false]);
  const asked = gone.seen.open.length;
  assert.equal((await app.captureTurnFolders(session, t.cwd, config)).kind, 'budget');
  assert.equal(gone.seen.open.length, asked, 'and it is not asked for that');
  assert.equal((await t.turn()).lines, 1);
  wait(patient); gone.wake(); await answered(t.cwd);
  assert.match((await t.turn()).body, /news\.js/);
});
