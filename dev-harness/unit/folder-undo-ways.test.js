'use strict';
// Undo in a folder that several threads use (plan 171, slice 4), the ways in which another thread's change could still be taken for the own one:
// a folder that is reached through a link, a thread that begins while a file is being stored, a background command that outlives its turn.
// The rules: folder-undo.test.js. The real toolCall, no service and no model.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns(), { I, folder, raise, until, turn, there, read, write } = lab, owners = I.__eval('workspaceAttributionOwners');
after(() => { assert.equal(I.resourceLeases.size, 0); assert.equal(owners.size, 0, 'nobody stays registered'); lab.close(); });
const changes = async (who, name) => { const running = who.command(name, "fs.writeFileSync('a.js','new')"); await until(name, () => there(name)); raise(name + '-go'); assert.equal((await running).ok, true); };
const rows = summary => summary.filesChanged.map(row => [path.basename(row.path), row.revertible]).sort();

test('a thread that comes to the folder through a link does not take what the other one stored there for its own', async () => {
  const cwd = folder('real'), link = path.join(lab.work, 'by-link'); write(cwd, 'a.js', 'old'); write(cwd, 'b.js', 'old'); fs.symlinkSync(cwd, link, 'junction'); let summary;
  await turn('sess_real', cwd, b => turn('sess_by_link', link, async a => {
    await b.call('file_read', { path: 'b.js' }); assert.equal((await b.call('file_write', { path: 'b.js', content: 'of B' })).ok, true); await changes(a, 'through-link'); summary = await a.sum();
  }));
  assert.deepEqual([rows(summary), summary.notOurs], [[['a.js', true]], { files: ['b.js'] }]);
  assert.equal((await I.journalRollback('sess_by_link', 1)).ok, true); assert.deepEqual([read(cwd, 'a.js'), read(cwd, 'b.js')], ['old', 'of B']);
});

test('by a link as well: a connector claims nothing where a command of another thread was at work, and a command beside Claude Code is marked', async () => {
  const cwd = folder('real2'), link = path.join(lab.work, 'by-link2'); fs.symlinkSync(cwd, link, 'junction'); const journal = I.__eval('journalBridgedWrite');
  const exports = async (a, name) => { const look = await journal('office__report_export', { format: 'pptx' }, a.session, a.config, { sessionId: a.session.id, turnSeq: 1 }); write(cwd, name, '1'); await look?.complete({ ok: true }); look?.release(); };
  let alone, beside, claude;
  await turn('sess_r1', cwd, () => turn('sess_l1', link, async a => { await exports(a, 'one.pptx'); alone = rows(await a.sum()); })); assert.deepEqual(alone, [['one.pptx', false]], 'the other one only reads');
  await turn('sess_r2', cwd, async b => turn('sess_l2', link, async a => { await changes(b, 'real-command'); await exports(a, 'two.pptx'); beside = rows(await a.sum()); })); assert.deepEqual(beside, []);
  await turn('sess_r3', cwd, () => turn('sess_l3', link, async a => { await changes(a, 'beside-claude'); claude = await a.sum(); }), { unseen: 'program' }); assert.deepEqual(claude.filesChanged.map(row => [path.basename(row.path), row.unsure]), [['a.js', true]]);
});

test('a turn that begins while another thread is storing or fetching a file', async () => {
  const cwd = folder('between'), file = path.join(cwd, 'c.js'), stores = I.__eval('storesInFolder'), knows = id => [...owners].filter(row => row.sessionId === id && !row.unseen).flatMap(row => [...row.theirs]).map(key => path.basename(key));
  for (const [stored, expected] of [[true, ['c.js']], [false, []]]) { const told = stores('sess_storing', [file]), leave = I.registerWorkspaceAttribution('sess_begins', cwd, cwd); assert.deepEqual(knows('sess_begins'), []); told(stored); assert.deepEqual(knows('sess_begins'), expected); leave(); }
  // A download holds the file by its name for as long as it runs.
  const lease = await I.acquireToolResourceLease('turn:sess_fetches:1', I.inferToolResources('http_download', { url: 'https://example.invalid/x', dest: file }, null, cwd, 'edit'), null, null, {}, undefined, true);
  const leave = I.registerWorkspaceAttribution('sess_begins', cwd, cwd); I.releaseResourceLease(lease); assert.deepEqual(knows('sess_begins'), ['c.js']); leave();
});

test('a background command counts until it ends, also after its turn', { skip: process.platform !== 'win32' && 'PowerShell' }, async () => {
  const cwd = folder('shell'); write(cwd, 'a.js', 'old'); let during, later;
  await turn('sess_starts', cwd, async b => { const started = await b.call('shell_start', { command: `while (-not (Test-Path '${lab.flag('shell-go')}')) { Start-Sleep -Milliseconds 50 }` }); assert.equal(started.ok, true, JSON.stringify(started)); });
  assert.deepEqual([...owners].map(row => row.unseen), ['background'], 'the turn is over, the command runs');
  await turn('sess_during', cwd, async a => { await changes(a, 'sh-during'); during = await a.sum(); });
  assert.deepEqual([rows(during), during.withheld], [[['a.js', false]], 'shared_folder']); assert.equal(during.filesChanged[0].unsure, true);
  raise('shell-go'); await until('the command has ended', () => !owners.size); write(cwd, 'a.js', 'old');
  await turn('sess_later', cwd, async a => { await changes(a, 'sh-later'); later = await a.sum(); }); assert.deepEqual([rows(later), later.withheld], [[['a.js', true]], undefined]);
});
