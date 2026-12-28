'use strict';
// What a command or a connector tool leaves in the folder is part of the turn's result; the app's own data never is.
// Real server code, temporary folders, no service and no model.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');

const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-turn-files-')));
const data = path.join(root, 'work', 'data'), work = path.join(root, 'work');
for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME']) process.env[key] = data;
process.env.HOME = process.env.USERPROFILE = path.join(root, 'home');
process.env.APPDATA = path.join(root, 'appdata'); process.env.LOCALAPPDATA = path.join(root, 'localappdata');
process.env.WCW_BRIEF_LEASE_WAIT_MS = '3000';
delete process.env.WCW_SESSION_ID;
for (const dir of [work, data, process.env.HOME]) fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, permissionMode: 'bypass', defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true, execute: true }], recentWorkspaces: [] }));
const I = require('../lib/server-internals').loadServerInternals(['ensureDirs', 'ensureDataRootReal', 'readConfig', 'toolCall', 'nativeToolTier', 'inferToolResources', 'acquireToolResourceLease', 'releaseResourceLease',
  'joinAgentWorkspace', 'parentWorkspaceReceipts', 'realpathForContainment', 'registerWorkspaceAttribution', 'captureWorkspaceTurnBaseline', 'reconcileWorkspaceTurnBaseline', 'journalReadIndex', 'journalRecord',
  'journalRollback', 'journalBridgedWrite', 'buildTurnSummary', 'normalizeSession', 'saveSession'], { withEval: true });
const optional = name => I.__eval(`typeof ${name} === 'undefined' ? undefined : ${name}`);
const entriesOf = async (id, turn) => optional('turnJournalEntries') ? optional('turnJournalEntries')(id, turn) : (await I.journalReadIndex(id)).filter(row => Number(row.turnSeq) === turn);
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });

let count = 0;
const folder = name => { const dir = path.join(work, name + ++count); fs.mkdirSync(dir, { recursive: true }); return dir; };
// One turn of one conversation, with the leases and the end of a real one.
async function turn(id, cwd, body, turnSeq = 1) {
  await I.ensureDirs(); await I.ensureDataRootReal();
  const config = await I.readConfig(), { session } = I.normalizeSession({ id, title: id, cwd, turnSeq, createdAt: new Date().toISOString(), messages: [] });
  await I.saveSession(session);
  const leave = I.registerWorkspaceAttribution(id, cwd, cwd), group = I.joinAgentWorkspace({ id, createdAt: 'x' }, await I.realpathForContainment(cwd));
  const files = I.parentWorkspaceReceipts(group.files('parent'), null, id), calls = [];
  // noLease: as a CLI agent or the HTTP interface calls it. seq: a helper that an earlier turn started.
  const call = async (name, args, { noLease = false, seq = turnSeq } = {}) => {
    const lease = noLease ? '' : await I.acquireToolResourceLease(`turn:${id}:${seq}`, I.inferToolResources(name, args, null, cwd, I.nativeToolTier(name)), null, null, {}, undefined, true);
    let result; try { result = await I.toolCall(name, args, { sessionId: id, turnSeq: seq, session, config, workingDir: cwd, resourceLease: lease, ...(noLease ? {} : { workspaceFiles: files }), mainTurn: true }); } finally { I.releaseResourceLease(lease); }
    calls.push({ name, input: args, result }); return result;
  };
  const node = (code, options) => call('script_run', { language: 'node', code: "const fs=require('node:fs');" + code }, options);
  const end = async baseline => { await I.reconcileWorkspaceTurnBaseline(baseline || null, id, turnSeq); return I.buildTurnSummary(turnSeq, calls, 'openai', await entriesOf(id, turnSeq), cwd); };
  try { return await body({ call, node, end, session, config, calls }); } finally { leave(); group.release(); }
}
const list = summary => summary.filesChanged.map(row => [path.basename(row.path), row.op, row.revertible]).sort();

test('documents that a command made or changed are in the list, helper scripts and removed files are not', async () => {
  const cwd = folder('office');
  fs.mkdirSync(path.join(cwd, '资料')); fs.mkdirSync(path.join(cwd, 'node_modules')); fs.mkdirSync(path.join(cwd, 'dist'));
  fs.writeFileSync(path.join(cwd, '资料', 'old.xlsx'), 'before'); fs.writeFileSync(path.join(cwd, 'same.docx'), 'same');
  const summary = await turn('sess_office', cwd, async ({ call, node, end, session }) => {
    assert.equal((await call('file_write', { path: path.join(cwd, '.tmp_build.py'), content: 'print(1)' })).ok, true);
    assert.equal((await call('file_write', { path: path.join(cwd, 'gone.py'), content: 'print(2)' })).ok, true);
    assert.equal((await node("fs.writeFileSync('资料/new.xlsx','1');fs.writeFileSync('资料/old.xlsx','after!');fs.writeFileSync('node_modules/x.pdf','1');fs.writeFileSync('dist/app.js','1');fs.writeFileSync('dist/report.pdf','1');fs.writeFileSync('_tmp.csv','1');fs.writeFileSync('~$new.xlsx','1');fs.unlinkSync('gone.py')")).ok, true);
    await node("fs.writeFileSync('资料/new.xlsx','12');fs.writeFileSync('notes.md','x')");
    assert.equal((await call('file_edit', { path: path.join(cwd, 'notes.md'), oldText: 'x', newText: 'y' })).ok, true);
    await node("fs.writeFileSync('later.csv','1');fs.unlinkSync('later.csv')");
    const turnSummary = await end();
    session.messages.push({ role: 'assistant', content: 'done', turnSeq: 1, turnSummary });
    await I.saveSession(session);
    return turnSummary;
  });
  assert.deepEqual(list(summary), [['new.xlsx', 'create', false], ['notes.md', 'create', false], ['old.xlsx', 'modify', false], ['report.pdf', 'create', false]]);
  assert.deepEqual(summary.filesChanged.filter(row => row.editOnly).map(row => path.basename(row.path)), ['notes.md']);
  assert.deepEqual(summary.artifacts.map(row => path.basename(row.path)).sort(), ['new.xlsx', 'notes.md', 'old.xlsx', 'report.pdf']);
  const undone = await I.journalRollback('sess_office', 1);
  assert.equal(fs.readFileSync(path.join(cwd, '资料', 'old.xlsx'), 'utf8'), 'after!');
  assert.equal(fs.readFileSync(path.join(cwd, 'notes.md'), 'utf8'), 'x', 'the edit by a file tool is undone, the file stays');
  assert.deepEqual(undone.failed.filter(row => !row.partial).map(row => path.basename(row.path)).sort(), ['gone.py', 'new.xlsx', 'old.xlsx', 'report.pdf']);
  assert.deepEqual(undone.failed.filter(row => row.partial).map(row => path.basename(row.path)), ['notes.md']);
});

const undo = async (id, rows) => { const result = await I.journalRollback(id, 1); assert.equal(result.ok, false); assert.equal(result.reverted.length, 0); assert.equal(result.failed.length, rows); };
test('an undo never deletes a file that a command only moved, renamed or fetched into the folder', async () => {
  const cwd = folder('moved'), outside = folder('outside');
  fs.mkdirSync(path.join(cwd, 'docs')); fs.writeFileSync(path.join(cwd, 'docs', 'thesis.docx'), 'only copy'); fs.writeFileSync(path.join(cwd, 'cv.docx'), 'cv'); fs.writeFileSync(path.join(outside, 'photo.jpg'), 'only');
  const summary = await turn('sess_moved', cwd, async ({ node, end }) => { await node(`fs.renameSync('docs','archive');fs.renameSync('cv.docx','cv-2026.docx');fs.renameSync(${JSON.stringify(path.join(outside, 'photo.jpg'))},'photo.jpg')`); return end(); });
  assert.deepEqual(list(summary), [['cv-2026.docx', 'create', false], ['photo.jpg', 'create', false], ['thesis.docx', 'create', false]]);
  // As a build between two releases wrote it: with an image of the new file.
  await I.__eval('journalRecordMany')('sess_moved', 1, [{ tool: 'turn_files', filePath: path.join(cwd, 'photo.jpg'), op: 'create', beforeContent: null, confirmed: true, afterImage: { state: 'file', sha256: require('crypto').createHash('sha256').update('only').digest('hex') } }]);
  await undo('sess_moved', 4);
  for (const file of ['archive/thesis.docx', 'cv-2026.docx', 'photo.jpg']) assert.ok(fs.existsSync(path.join(cwd, file)), file);
});

test('an undo never deletes what another conversation or the user wrote before the turn ended', async () => {
  const cwd = folder('late-edit'), file = path.join(cwd, 'r.md'); let second;
  const first = await turn('sess_made', cwd, async a => {
    await a.node("fs.writeFileSync('r.md','made by a command')");
    second = await turn('sess_edited', cwd, async b => { await b.call('file_read', { path: file }); assert.equal((await b.call('file_edit', { path: file, oldText: 'command', newText: 'command, then a long edit' })).ok, true); return b.end(); });
    return a.end();
  });
  assert.deepEqual([list(first), list(second)], [[['r.md', 'create', false]], [['r.md', 'modify', true]]]);
  await undo('sess_made', 1); assert.equal(fs.readFileSync(file, 'utf8'), 'made by a command, then a long edit');
  const cli = folder('cli'), notes = path.join(cli, 'user-notes.docx');
  const summary = await turn('sess_cli', cli, async ({ end }) => { await optional('watchTurnFiles')?.('sess_cli', 1, cli, { background: true }); fs.writeFileSync(notes, 'saved in Word'); return end(); });
  assert.deepEqual(list(summary), [['user-notes.docx', 'create', false]]); await undo('sess_cli', 1); assert.ok(fs.existsSync(notes));
});

test('a command that holds no lease of its own claims nothing while another conversation holds the folder', async () => {
  const cwd = folder('relay'); let first, second; const wait = ms => `Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,${ms});`;
  await turn('sess_holds', cwd, a => turn('sess_relay', cwd, async b => {
    const command = a.node(wait(700) + "fs.writeFileSync('fromA.xlsx','A');" + wait(900));
    await new Promise(resolve => setTimeout(resolve, 200)); await Promise.all([command, b.node(wait(1000), { noLease: true })]);
    first = await a.end(); second = await b.end();
  }));
  assert.deepEqual([list(first), list(second)], [[['fromA.xlsx', 'create', false]], []]);
});

test('a helper of an earlier turn does not take away what the current turn made', async () => {
  const cwd = folder('helper');
  const summary = await turn('sess_helper', cwd, async ({ node, end }) => { await node("fs.writeFileSync('new.docx','1')"); await node("fs.writeFileSync('helper.docx','1')", { seq: 1 }); return end(); }, 2);
  assert.deepEqual(list(summary).map(row => row[0]), ['new.docx']); assert.equal(I.__eval('turnFileLedgers').size, 0);
});

test('a file read while a command or connector runs and changed by it unseen must be read again before it is replaced', async () => {
  const cwd = folder('unseen'), fake = { serverId: 'office', toolName: 'apply_edit' }; fs.mkdirSync(path.join(cwd, 'dist'));
  await turn('sess_runs', cwd, a => turn('sess_reads', cwd, async b => {
    for (const [name, bridged] of [['plan.md', true], ['plan.log', false], ['dist/plan.md', false]]) {
      const file = path.join(cwd, name), other = path.join(cwd, 'other.log'); fs.writeFileSync(file, 'one'); fs.writeFileSync(other, 'one');
      const lease = await I.acquireToolResourceLease('turn:sess_runs:1', I.inferToolResources(bridged ? 'office__apply_edit' : 'script_run', {}, bridged ? fake : null, cwd, 'exec'), null, null, {}, undefined, true);
      const checkpoint = bridged ? await I.journalBridgedWrite('office__apply_edit', { text: 'x' }, a.session, a.config, { sessionId: 'sess_runs', turnSeq: 1 }) : null;
      for (const target of [file, other]) assert.equal((await b.call('file_read', { path: target })).ok, true);
      fs.writeFileSync(file, 'one + work of the command'); await checkpoint?.complete({ ok: true }); checkpoint?.release(); I.releaseResourceLease(lease);
      assert.equal((await b.call('file_write', { path: other, content: 'two' })).ok, true, 'an untouched file is free');
      assert.equal((await b.call('file_write', { path: file, content: 'one B' })).code, 'workspace_file_changed', name);
      assert.equal(fs.readFileSync(file, 'utf8'), 'one + work of the command');
      await b.call('file_read', { path: file }); assert.equal((await b.call('file_write', { path: file, content: 'both' })).ok, true, name);
    }
  }));
  assert.equal(I.__eval('resourceLeases').size, 0);
});

test('conversations in one folder: each has what its own command made, and an old read cannot replace what a command changed', async () => {
  const cwd = folder('shared'); fs.writeFileSync(path.join(cwd, 'plan.md'), 'one');
  let first, second, editFirst;
  await turn('sess_one', cwd, a => turn('sess_two', cwd, async b => {
    assert.equal((await b.call('file_read', { path: path.join(cwd, 'plan.md') })).ok, true);
    await Promise.all([a.node("fs.writeFileSync('a.xlsx','1');fs.writeFileSync('plan.md','two')"), b.node("fs.writeFileSync('b.xlsx','1')"), b.call('file_write', { path: path.join(cwd, 'b.md'), content: '1' })]);
    assert.equal((await b.call('file_write', { path: path.join(cwd, 'plan.md'), content: 'one!' })).code, 'workspace_file_changed');
    first = await a.end(); second = await b.end();
    editFirst = b.calls.find(c => c.name === 'script_run' || c.name === 'file_write').name === 'file_write';
  }));
  assert.deepEqual([list(first), list(second)], [[['a.xlsx', 'create', false], ['plan.md', 'modify', false]], [['b.md', 'create', editFirst], ['b.xlsx', 'create', false]]]);
  assert.equal(!!second.filesChanged.find(row => row.path === path.join(cwd, 'b.md')).editOnly, !editFirst);
});

test('a background command and a connector count when nobody else has written in the folder; otherwise nothing is claimed', async () => {
  const run = (id, cwd, meanwhile) => turn(id, cwd, async ({ end, session, config }) => {
    await meanwhile?.();
    const later = await optional('watchTurnFiles')?.(id, 1, cwd, { holdsFolder: true, background: true });
    await later?.(); fs.writeFileSync(path.join(cwd, 'late.pdf'), '1');
    const checkpoint = await I.journalBridgedWrite('office__report_export', { format: 'pptx' }, session, config, { sessionId: id, turnSeq: 1 });
    fs.writeFileSync(path.join(cwd, 'deck.pptx'), '1'); await checkpoint?.complete({ ok: true }); checkpoint?.release();
    return end();
  });
  const cwd = folder('late'), found = [['deck.pptx', 'create', false], ['late.pdf', 'create', false]];
  assert.deepEqual(list(await run('sess_late', cwd)), found);
  const beside = folder('reads'); assert.deepEqual(list(await turn('sess_reads_only', beside, async other => { await other.call('file_list', {}); return run('sess_beside', beside); })), found, 'one that only reads is not in the way');
  const both = folder('busy');
  assert.deepEqual(list(await turn('sess_other', both, other => run('sess_busy', both, () => other.node("fs.writeFileSync('of-the-other.pdf','1')")))), []);
});

test('text files keep their former content when the turn began with a baseline', async () => {
  const cwd = folder('code'); fs.writeFileSync(path.join(cwd, 'a.js'), 'old');
  const summary = await turn('sess_code', cwd, async ({ node, end }) => { const baseline = await I.captureWorkspaceTurnBaseline(cwd); await node("fs.writeFileSync('a.js','new')"); return end(baseline); });
  assert.deepEqual(list(summary), [['a.js', 'modify', true]]);
  assert.equal((await I.journalRollback('sess_code', 1)).ok, true); assert.equal(fs.readFileSync(path.join(cwd, 'a.js'), 'utf8'), 'old');
});

test('a command that deletes a folder does not cost the turn its undo', async () => {
  const cwd = folder('gone'); fs.mkdirSync(path.join(cwd, 'lib', 'deep'), { recursive: true });
  for (const [name, text] of [['a.js', 'old'], ['lib/x.js', 'x'], ['lib/deep/y.js', 'y']]) fs.writeFileSync(path.join(cwd, name), text);
  const summary = await turn('sess_gone', cwd, async ({ node, end }) => { const baseline = await I.captureWorkspaceTurnBaseline(cwd); await node("fs.writeFileSync('a.js','new');fs.rmSync('lib',{recursive:true})"); return end(baseline); });
  assert.deepEqual(list(summary), [['a.js', 'modify', true], ['x.js', 'delete', true], ['y.js', 'delete', true]]);
  assert.deepEqual((await I.journalRollback('sess_gone', 1)).failed, []);
  assert.deepEqual(['a.js', 'lib/x.js', 'lib/deep/y.js'].map(name => fs.readFileSync(path.join(cwd, name), 'utf8')), ['old', 'x', 'y']);
});

test('a very large folder is skipped quickly and silently', async () => {
  const cwd = folder('large');
  for (let n = 0; n < 45; n++) { fs.mkdirSync(path.join(cwd, 'd' + n)); for (let m = 0; m < 100; m++) fs.writeFileSync(path.join(cwd, 'd' + n, m + '.txt'), ''); }
  const watch = optional('watchTurnFiles'), started = Date.now();
  assert.equal(await watch('sess_large', 1, cwd, { holdsFolder: true }), null); const first = Date.now() - started;
  assert.ok(first < 1500, 'took ' + first + ' ms');
  const again = Date.now(); assert.equal(await watch('sess_large', 1, cwd, { holdsFolder: true }), null); assert.ok(Date.now() - again < 20, 'it is not tried again');
  fs.rmSync(cwd, { recursive: true, force: true });   // the next tests scan the folder above
});

test('data of the app never counts as the work of a turn and is never written by an undo, also not from old records', async () => {
  const other = path.join(data, 'sessions', 'sess_somebody.json'), note = path.join(data, 'context-calibration.json');
  const summary = await turn('sess_steward', work, async ({ node, end }) => {
    fs.writeFileSync(other, '{"v":1}'); fs.writeFileSync(note, '{"v":1}');
    const baseline = await I.captureWorkspaceTurnBaseline(work);
    fs.writeFileSync(other, '{"v":2}'); fs.writeFileSync(note, '{"v":2}'); fs.mkdirSync(path.join(data, 'steward'), { recursive: true }); fs.writeFileSync(path.join(data, 'steward', 'x.json'), '{}');
    await node("fs.writeFileSync('data/webcache-x.json','{}');fs.writeFileSync('mine.md','1')");
    return end(baseline);
  });
  assert.deepEqual(list(summary), [['mine.md', 'create', true]]); assert.deepEqual(summary.artifacts.map(row => path.basename(row.path)), ['mine.md']);
  // As written by an earlier version.
  const image = text => ({ state: 'file', sha256: require('crypto').createHash('sha256').update(text).digest('hex') });
  for (const file of [other, note, path.join(data, 'webcache', 'x.json')]) {
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{"v":2}');
    await I.__eval('journalRecordMany')('sess_steward', 7, [{ tool: 'turn_baseline', filePath: file, op: 'modify', beforeContent: Buffer.from('{"v":1}'), confirmed: true, afterImage: image('{"v":2}') }]);
  }
  const rows = (await I.journalReadIndex('sess_steward')).filter(row => row.turnSeq === 7); assert.equal(rows.length, 3);
  assert.deepEqual(I.buildTurnSummary(7, [], 'openai', rows, work).filesChanged, []);
  const undone = await I.journalRollback('sess_steward', 7);
  assert.equal(undone.ok, false); assert.equal(undone.failed.length, 3); assert.ok(undone.failed.every(row => /^path-denied/.test(row.reason)));
  assert.equal(fs.readFileSync(other, 'utf8'), '{"v":2}'); assert.equal(fs.readFileSync(path.join(data, 'webcache', 'x.json'), 'utf8'), '{"v":2}');
});

test('an attached file, a skill and a playbook that a file tool changed are in the list and can be undone', async () => {
  const kept = ['uploads/u1/sales.csv', 'skills/weekly/SKILL.md', 'playbooks/mine.json'].map(name => path.join(data, name)), made = path.join(data, 'uploads', 'u1', 'sales-summary.csv');
  for (const file of kept) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'ORIGINAL'); }
  const summary = await turn('sess_attached', folder('attached'), async ({ call, end }) => {
    for (const file of kept) assert.equal((await call('file_edit', { path: file, oldText: 'ORIGINAL', newText: 'CHANGED' })).ok, true, file);
    assert.equal((await call('file_write', { path: made, content: 'total,11' })).ok, true);
    return end();
  });
  assert.deepEqual(list(summary), [['SKILL.md', 'modify', true], ['mine.json', 'modify', true], ['sales-summary.csv', 'create', true], ['sales.csv', 'modify', true]]);
  assert.deepEqual(summary.artifacts.map(row => path.basename(row.path)).sort(), ['SKILL.md', 'sales-summary.csv', 'sales.csv']);
  const undone = await I.journalRollback('sess_attached', 1);
  assert.deepEqual([undone.ok, undone.failed], [true, []]);
  for (const file of kept) assert.equal(fs.readFileSync(file, 'utf8'), 'ORIGINAL', file);
  assert.equal(fs.existsSync(made), false);
  // A folder scan of an earlier version may name an attachment of another conversation: neither listed nor written.
  await I.__eval('journalRecordMany')('sess_attached', 7, [{ tool: 'turn_baseline', filePath: kept[0], op: 'modify', beforeContent: Buffer.from('OTHER'), confirmed: true, afterImage: { state: 'file', sha256: require('crypto').createHash('sha256').update('ORIGINAL').digest('hex') } }]);
  assert.deepEqual(I.buildTurnSummary(7, [], 'openai', (await I.journalReadIndex('sess_attached')).filter(row => row.turnSeq === 7), work).filesChanged, []);
  assert.match((await I.journalRollback('sess_attached', 7)).failed[0].reason, /^path-denied/); assert.equal(fs.readFileSync(kept[0], 'utf8'), 'ORIGINAL');
});

test('an undo does not follow a network name to a local file', { skip: process.platform !== 'win32' }, async () => {
  const cwd = folder('share'), image = { state: 'file', sha256: require('crypto').createHash('sha256').update('2').digest('hex') };
  const local = path.join(data, 'webcache', 'z.json'), share = '\\\\localhost\\' + local[0] + '$' + local.slice(2); fs.mkdirSync(path.dirname(local), { recursive: true }); fs.writeFileSync(local, '2');
  await turn('sess_share', cwd, () => I.__eval('journalRecordMany')('sess_share', 1, [{ tool: 'turn_baseline', filePath: share, op: 'modify', beforeContent: Buffer.from('1'), confirmed: true, afterImage: image }]));
  const undone = await I.journalRollback('sess_share', 1);
  assert.equal(undone.ok, false); assert.match(undone.failed[0].reason, /^path-denied: network path/); assert.equal(fs.readFileSync(local, 'utf8'), '2');
});

test('new, removed and edited again: one label for the whole turn', () => {
  const cwd = folder('labels'), file = name => path.join(cwd, name); for (const name of ['a.md', 'c.md', 'd.md']) fs.writeFileSync(file(name), '1');
  const row = (name, op, entrySeq, more) => ({ path: file(name), op, entrySeq, ...more });
  const summary = I.buildTurnSummary(1, [], 'openai', [row('a.md', 'create', 0), row('a.md', 'modify', 1), row('b.md', 'create', 2), row('b.md', 'delete', 3), row('c.md', 'delete', 4), row('c.md', 'create', 5), row('d.md', 'modify', 6, { newInTurn: true })], cwd);
  assert.deepEqual(summary.filesChanged.map(f => [path.basename(f.path), f.op, f.lastOp, f.entrySeq]), [['a.md', 'create', 'modify', 1], ['c.md', 'modify', 'create', 5], ['d.md', 'create', 'modify', 6]]);
});
