'use strict';
// A command that has run for a while lets others store files by name (plan 171, slice 3): through the real toolCall, with the list of
// changed files and the undo of each thread. The rules themselves: folder-together.test.js.
// RED until 12-tool-dispatch.js and 02-session-store.js ask for it (letFilesPast, theirs, tellLostStores); that part waited for two other lines.
// The real server.js, an invented home, scripts of node as commands, no service and no model.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-store-past-'))), data = path.join(root, 'data'), work = path.join(root, 'work'), flags = path.join(root, 'flags');
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = data;
process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
process.env.APPDATA = path.join(root, 'appdata'); process.env.LOCALAPPDATA = path.join(root, 'localappdata');
process.env.WCW_BRIEF_LEASE_WAIT_MS = '2500'; process.env.WCW_COMMAND_OPENS_MS = '400';
delete process.env.WCW_SESSION_ID;
for (const dir of [data, work, flags, process.env.HOME]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'bypass', defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }], recentWorkspaces: [] }));
const I = require('../lib/server-internals').loadServerInternals(['ensureDirs', 'ensureDataRootReal', 'readConfig', 'toolCall', 'nativeToolTier', 'inferToolResources', 'acquireToolResourceLease', 'releaseResourceLease', 'resourceLeases', 'joinAgentWorkspace', 'parentWorkspaceReceipts',
  'realpathForContainment', 'registerWorkspaceAttribution', 'captureWorkspaceTurnBaseline', 'reconcileWorkspaceTurnBaseline', 'turnJournalEntries', 'journalRollback', 'buildTurnSummary', 'normalizeSession', 'saveSession']);
after(() => { assert.equal(I.resourceLeases.size, 0); try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });

let count = 0;
const folder = name => { const dir = path.join(work, name + ++count); fs.mkdirSync(dir, { recursive: true }); return dir; };
const flag = name => path.join(flags, name), raise = name => fs.writeFileSync(flag(name), '1');
const until = async (what, look) => { for (const end = Date.now() + 8000; Date.now() < end; await new Promise(go => setTimeout(go, 15))) if (look()) return; throw new Error('never: ' + what); };
async function turn(id, cwd, body, { settings = {}, runId = '' } = {}) {
  await I.ensureDirs(); await I.ensureDataRootReal();
  const config = { ...await I.readConfig(), ...settings }, session = I.normalizeSession({ id, title: id, cwd, turnSeq: 1, messages: [] });
  await I.saveSession(session).catch(() => {});
  const leave = I.registerWorkspaceAttribution(id, cwd, cwd), joined = I.joinAgentWorkspace({ id, createdAt: 'x' }, await I.realpathForContainment(cwd), runId || undefined);
  const files = runId ? joined.files('n1') : I.parentWorkspaceReceipts(joined.files('parent'), null, id), group = runId ? runId + ':n1' : `turn:${id}:1`, calls = [], baseline = await I.captureWorkspaceTurnBaseline(cwd);
  const call = async (name, asked) => {
    const args = asked.path ? { ...asked, path: path.join(cwd, asked.path) } : asked;
    const lease = await I.acquireToolResourceLease(group, I.inferToolResources(name, args, null, cwd, I.nativeToolTier(name)), null, null, {}, undefined, true);
    let result; try { result = await I.toolCall(name, args, { sessionId: id, turnSeq: 1, session, config, workingDir: cwd, resourceLease: lease, workspaceFiles: files, mainTurn: !runId }); } finally { I.releaseResourceLease(lease); }
    calls.push({ name, input: args, result }); return result;
  };
  // Runs until raise(name + '-go'), then does `then`.
  const started = [], command = (name, then) => { started.push(name); const code = `const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(flag(name))},'1');const t=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(flag(name + '-go'))}))return;clearInterval(t);${then}},15);`; return call('script_run', { language: 'node', code, timeoutMs: 60000 }); };
  const end = async () => { await I.reconcileWorkspaceTurnBaseline(baseline, id, 1); return I.buildTurnSummary(1, calls, 'openai', await I.turnJournalEntries(id, 1), cwd).filesChanged.map(row => [path.basename(row.path), row.op, row.revertible]).sort(); };
  try { return await body({ call, command, end }); } finally { for (const name of started) raise(name + '-go'); leave(); joined.release(); }   // a check that failed leaves no command running
}

test('each thread has what it did itself, and undo in one takes nothing back from the other', async () => {
  const cwd = folder('whose'); fs.writeFileSync(path.join(cwd, 'kept.md'), 'before'); let first, second;
  await turn('sess_a', cwd, a => turn('sess_b', cwd, async b => {
    const running = a.command('one', "fs.writeFileSync('own.csv','A');fs.writeFileSync('code.js','A')"); await until('the command runs', () => fs.existsSync(flag('one')));
    for (const [name, args] of [['file_write', { path: 'theirs.csv', content: 'B' }], ['file_edit', { path: 'kept.md', oldText: 'before', newText: 'by B' }]]) assert.equal((await b.call(name, args)).ok, true, name);
    assert.equal(fs.existsSync(path.join(cwd, 'own.csv')), false, 'the command still runs'); raise('one-go');
    const result = await running; assert.equal(result.ok, true); assert.equal(result.folderNote, undefined);
    first = await a.end(); second = await b.end();
  }));
  assert.deepEqual(first, [['code.js', 'create', false], ['own.csv', 'create', false]]); assert.deepEqual(second, [['kept.md', 'modify', true], ['theirs.csv', 'create', true]]);
  assert.equal((await I.journalRollback('sess_a', 1)).reverted.length, 0);
  assert.deepEqual(['theirs.csv', 'kept.md', 'own.csv'].map(name => fs.readFileSync(path.join(cwd, name), 'utf8')), ['B', 'by B', 'A']);
  assert.equal((await I.journalRollback('sess_b', 1)).ok, true); assert.deepEqual(fs.readdirSync(cwd).sort(), ['code.js', 'kept.md', 'own.csv']); assert.equal(fs.readFileSync(path.join(cwd, 'kept.md'), 'utf8'), 'before');
});

test('a stored file that the command changes afterwards: both are told, an old text cannot replace it, undo leaves it alone', async () => {
  const cwd = folder('format'), shared = path.join(cwd, 'shared.md'); fs.writeFileSync(shared, 'start'); fs.writeFileSync(path.join(cwd, 'other.md'), 'x');
  await turn('sess_f', cwd, a => turn('sess_w', cwd, async b => {
    await b.call('file_read', { path: 'shared.md' });
    const running = a.command('two', "fs.writeFileSync('shared.md','start, put in order')"); await until('the command runs', () => fs.existsSync(flag('two')));
    assert.equal((await b.call('file_write', { path: 'shared.md', content: 'start and more of B' })).ok, true); raise('two-go');
    const result = await running; assert.deepEqual([result.folderNote?.files, result.folderNote?.byThis], [['shared.md'], true]);
    const next = await b.call('file_read', { path: 'other.md' }); assert.equal(next.ok, true); assert.deepEqual([next.folderNote?.files, next.folderNote?.byThis], [['shared.md'], false]);
    assert.equal((await b.call('file_read', { path: 'other.md' })).folderNote, undefined, 'said once');
    assert.equal((await b.call('file_write', { path: 'shared.md', content: 'start and more of B, again' })).code, 'workspace_file_changed'); assert.equal(fs.readFileSync(shared, 'utf8'), 'start, put in order');
    assert.deepEqual(await a.end(), [['shared.md', 'modify', false]]); await b.end();
  }));
  assert.equal((await I.journalRollback('sess_w', 1)).ok, false, 'what is there now is not what this thread stored'); assert.equal(fs.readFileSync(shared, 'utf8'), 'start, put in order');
});

test('with the setting off a stored file waits for the end of the command, as before', async () => {
  const cwd = folder('off');
  await turn('sess_off', cwd, a => turn('sess_waits', cwd, async b => {
    const running = a.command('three', ''); await until('the command runs', () => fs.existsSync(flag('three')));
    await assert.rejects(b.call('file_write', { path: 'late.txt', content: 'B' }), { code: 'resource_busy' }); raise('three-go'); await running;
    assert.equal((await b.call('file_write', { path: 'late.txt', content: 'B' })).ok, true);
  }), { settings: { filesPastCommandsV1: false } });
});

test('a command that only looks claims nothing that another command of the same thread changes meanwhile', { skip: process.platform !== 'win32' && 'powershell_run' }, async () => {
  const cwd = folder('look');
  await turn('sess_look', cwd, a => turn('sess_look', cwd, async helper => {
    const running = helper.command('four', ''); await until('the command runs', () => fs.existsSync(flag('four')));
    const looking = a.call('powershell_run', { command: 'Get-ChildItem -Recurse -Name; Get-Location; Get-ChildItem; Get-ChildItem' });
    await new Promise(go => setTimeout(go, 150)); fs.writeFileSync(path.join(cwd, 'made.csv'), 'by the other command');   // PowerShell is still starting
    assert.equal((await looking).ok, true);
    // Taken for the work of the look, it would be a change by somebody else for the helper whose command made it, and its next text would be refused.
    assert.equal((await helper.call('file_write', { path: 'made.csv', content: 'by the helper' })).code, undefined); raise('four-go'); await running;
  }, { runId: 'run_look' }));
});
