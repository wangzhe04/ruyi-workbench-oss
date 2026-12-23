'use strict';
// A folder that the steward makes for a thread belongs to that thread. HyperLink keeps its records per folder and the
// works of a component are never written into the folder, so an empty folder is not proof that nobody uses it: two
// threads with one title used to share the first folder, and with it their works and choices.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'ruyi-thread-folder-'));
const [data, ruyi] = ['data', 'Ruyi'].map(name => path.join(root, name));
for (const dir of [data, ruyi]) fs.mkdirSync(dir);
Object.assign(process.env, releaseEnvironment(path.join(root, 'home'), data), { RUYI_HYPERLINK: '1', RUYI_TOOLBOX_HOME: root });
const config = { privacyModeV1: 'off', stewardEnabledV1: true, stewardWorkspaceRoot: ruyi, defaultWorkspace: root, toolbox: { autoDiscover: true, disabled: [] },
  desktopMcp: { enabled: false, autodetect: false }, externalMcpServers: [], autoImportMcpServers: false, autoImportClaudeCodeMcp: false };
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify(config));
const app = loadServerInternals(['stewardDeriveThreadCwd', 'createSession', 'saveSession', 'deleteSession', 'RuyiHyperLink', 'SchedulerHooks', 'schedulerRuntime', 'hyperlinkWorksStayedIn', 'flushWorkbenchLogs']);
after(async () => { await app.flushWorkbenchLogs(); if (path.dirname(root) === temp) fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });

const at = name => path.join(ruyi, name);
const open = title => app.createSession({ title, cwd: root, origin: 'steward' });
const derive = (session, title) => app.stewardDeriveThreadCwd(title, session.id, config);
async function thread(title) {
  const session = await open(title);
  session.cwd = await derive(session, title);
  await app.saveSession(session);
  return session;
}

test('a second thread with the same title gets its own folder, also when both start at once', async () => {
  const first = await thread('walk'), second = await thread('walk');
  assert.deepEqual([first.cwd, second.cwd], [at('walk'), at('walk-2')]);
  const [a, b] = [await open('run'), await open('run')];
  assert.deepEqual((await Promise.all([derive(a, 'run'), derive(b, 'run')])).sort(), [at('run'), at('run-2')], 'the first folder is not on a session head yet');
});

test('an empty folder that nobody uses is taken again', async () => {
  const gone = await thread('jump');
  await app.deleteSession(gone.id);
  assert.equal((await thread('jump')).cwd, at('jump'), 'the thread that had it was deleted');
  fs.mkdirSync(at('mine'));
  assert.equal((await thread('mine')).cwd, at('mine'), 'an empty folder of the user');
  fs.mkdirSync(at('full')); fs.writeFileSync(path.join(at('full'), 'x.txt'), 'x');
  assert.equal((await thread('full')).cwd, at('full-2'));
});

test('a folder with HyperLink records is never given to another thread', async () => {
  const session = await thread('voice');
  const link = { schema: 'ruyi.hyperlink.v1', profile: 'asset', sources: [{ sha256: 'a'.repeat(64) }], checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: [{ type: 'audio.source', role: 'source', sha256: 'a'.repeat(64), bytes: 10, durationMs: 1000 }] };
  const saved = await app.RuyiHyperLink.capture(link, { session, workingDir: session.cwd, config }, config);
  assert.equal(saved.state, 'done');
  await app.deleteSession(session.id);
  assert.equal(fs.readdirSync(session.cwd).length, 0, 'the folder itself is empty');
  assert.equal((await thread('voice')).cwd, at('voice-2'));
  fs.rmdirSync(at('voice'));
  assert.equal((await thread('voice')).cwd, at('voice-3'), 'the folder was removed, its records were not');
  assert.equal(fs.existsSync(at('voice')), false, 'nothing is left behind by looking');
});

test('the folder that a scheduled task keeps is not given away, even when its threads are gone', async () => {
  const kept = await thread('daily');
  await app.deleteSession(kept.id);
  const tasks = app.schedulerRuntime.tasks;
  app.schedulerRuntime.tasks = [{ id: 't', workdir: at('daily') }];
  try {
    assert.equal((await thread('daily')).cwd, at('daily-2'));
    // The task itself gets it back, also when its row in the table of folders is gone and it has to ask again.
    const next = await open('daily');
    assert.equal(await app.stewardDeriveThreadCwd('daily', next.id, config, at('daily')), at('daily'));
  } finally { app.schedulerRuntime.tasks = tasks; }
});

test('the notice about works in the old folder is only given when there are some', async () => {
  assert.equal(await app.hyperlinkWorksStayedIn(at('walk'), at('walk-2')), '', 'nothing was made there');
  assert.equal(await app.hyperlinkWorksStayedIn(path.join(root, 'no-such-folder'), at('walk')), '', 'an unknown answer is no answer');
  const session = await thread('sound');
  await app.RuyiHyperLink.capture({ schema: 'ruyi.hyperlink.v1', profile: 'asset', sources: [{ sha256: 'b'.repeat(64) }], checks: [{ name: 'artifact_integrity', status: 'passed' }],
    artifacts: [{ type: 'audio.source', role: 'source', sha256: 'b'.repeat(64), bytes: 10, durationMs: 1000 }] }, { session, workingDir: session.cwd, config }, config);
  assert.equal(await app.hyperlinkWorksStayedIn(session.cwd, at('walk')), session.cwd);
  assert.equal(await app.hyperlinkWorksStayedIn(session.cwd, session.cwd.toUpperCase()), '', 'the same folder in another spelling');
});

test('a folder is not made again under a thread that still points at it', async () => {
  const session = await thread('moved');
  fs.rmdirSync(session.cwd);
  assert.equal((await thread('moved')).cwd, at('moved-2'));
});
