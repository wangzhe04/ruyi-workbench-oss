'use strict';
// Undo in a folder that several threads use (plan 171, slice 4): work of another thread that no list of files shows. A program that is driven with
// keys and clicks, a browser, a program that was sent to an open shell; and what the page says when this turn itself ran no command.
// The rules: folder-undo.test.js. The real toolCall and the real reservations; no service, no model, no desktop: what such a call stores is written here.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ opens: 250 }), { I, folder, raise, until, turn, there, read, write } = lab, owners = I.__eval('workspaceAttributionOwners'), tierOf = I.__eval('bridgedToolTier');
after(() => { assert.equal(I.resourceLeases.size, 0); assert.equal(owners.size, 0, 'nobody stays registered'); lab.close(); });
const project = name => { const cwd = folder(name); for (const file of ['a.js', 'notes.js']) write(cwd, file, 'old'); return cwd; };
const changes = async (who, name, files = ['a.js']) => { const running = who.command(name, files.map(file => `fs.writeFileSync('${file}','new')`).join(';')); await until(name, () => there(name)); raise(name + '-go'); assert.equal((await running).ok, true); };
const card = summary => ({ files: summary.filesChanged.map(row => [path.basename(row.path), row.revertible]).sort(), withheld: summary.withheld, notOurs: summary.notOurs?.files });
// A call of a connector (server, tool) or of our own tool (server ''), with its reservation as the engines take it; `stores` happens while it runs.
async function uses(group, cwd, server, tool, input, stores) {
  const bridge = server ? { serverId: server, toolName: tool } : null, tier = bridge ? tierOf(bridge, {}, input) : I.nativeToolTier(tool);
  const lease = await I.acquireToolResourceLease(group, I.inferToolResources(server ? server + '__' + tool : tool, input, bridge, cwd, tier), null, null, {}, undefined, true);
  stores?.(); I.releaseResourceLease(lease);
}

test('another thread stores with a program that it drives: nobody takes that for his own, and the page says why', async () => {
  const saves = [['ai-computer-control', 'hotkey', { keys: 'ctrl+s' }], ['ai-computer-control', 'macro_run', { name: 'm' }], ['ai-computer-control', 'browser_click', { selector: '#save' }], ['playwright', 'browser_click', {}], ['', 'keyboard_send_keys', { keys: '^s' }]];
  for (const [i, [server, tool, input]] of saves.entries()) for (const runId of i ? [''] : ['', 'run_unseen' + i]) {
    const cwd = project('drives' + i + runId), a = `sess_a${i}${runId}`, b = `sess_b${i}${runId}`, label = tool + (runId && ' of a helper'); let reads, works;
    await turn(b, cwd, async () => {
      const save = () => uses(runId ? runId + ':n1' : `turn:${b}:1`, cwd, server, tool, input, () => write(cwd, 'notes.js', 'work of B'));
      await turn(a, cwd, async first => { await first.call('file_read', { path: 'a.js' }); await save(); reads = card(await first.sum()); });
      assert.deepEqual(reads, { files: [], withheld: undefined, notOurs: undefined }, label); await I.journalRollback(a, 1); assert.equal(read(cwd, 'notes.js'), 'work of B', label);
      await turn(a + 'c', cwd, async first => { write(cwd, 'notes.js', 'old'); await changes(first, `drives-${i}${runId}`); await save(); works = card(await first.sum()); });
    }, { runId });
    assert.deepEqual(works, { files: [['a.js', false]], withheld: 'shared_folder', notOurs: undefined }, label); await I.journalRollback(a + 'c', 1); assert.deepEqual([read(cwd, 'a.js'), read(cwd, 'notes.js')], ['new', 'work of B'], label);
  }
});

test('a look at the screen or at a page costs nobody the undo', async () => {
  const cwd = project('looks'); let summary;
  await turn('sess_looks', cwd, async () => turn('sess_beside', cwd, async a => {
    for (const [tool, input] of [['screenshot', {}], ['browser_get_text', {}], ['list_windows', {}]]) await uses('turn:sess_looks:1', cwd, 'ai-computer-control', tool, input);
    await changes(a, 'looks'); summary = card(await a.sum());
  }));
  assert.deepEqual(summary, { files: [['a.js', true]], withheld: undefined, notOurs: undefined });
});

test('a program that was sent to an open shell counts until the prompt is back, also after the turn', { skip: process.platform !== 'win32' && 'PowerShell' }, async () => {
  const cwd = project('sent'), rows = () => [...owners].map(row => row.unseen); let id, during, later, ends;
  await turn('sess_sends', cwd, async b => {
    id = (await b.call('shell_start', {})).shellId; assert.deepEqual(rows(), ['background'], 'an open shell that nobody uses is no work of its own');
    const sent = await b.call('shell_send', { shellId: id, input: `'begun'; while (-not (Test-Path '${lab.flag('sent-go')}')) { Start-Sleep -Milliseconds 50 }; Set-Content -Path 'notes.js' -Value 'work of B'; Set-Content -Path '${lab.flag('sent-done')}' -Value 1`, timeoutMs: 20000 });
    assert.deepEqual([sent.ok, sent.running, /begun/.test(sent.output)], [true, true, true], JSON.stringify(sent));
  });
  try {
    assert.deepEqual(rows(), ['background'], 'the turn is over, the program runs');
    await turn('sess_during', cwd, async a => { await a.call('file_list', { path: '.' }); raise('sent-go'); await until('it has written', () => there('sent-done')); during = card(await a.sum()); });
    assert.deepEqual(during.files, []); await I.journalRollback('sess_during', 1); assert.equal(read(cwd, 'notes.js').trim(), 'work of B');
    await until('the prompt is back', () => !owners.size);
    await turn('sess_later', cwd, async a => { await changes(a, 'sent-later'); later = card(await a.sum()); }); assert.deepEqual(later, { files: [['a.js', true]], withheld: undefined, notOurs: undefined });
    // A shell that is closed in the middle.
    await turn('sess_sends', cwd, b => b.call('shell_send', { shellId: id, input: 'Start-Sleep 60', timeoutMs: 1000 })); assert.deepEqual(rows(), ['background']); ends = true;
  } finally { await I.toolCall('shell_kill', { shellId: id }, { sessionId: 'sess_sends' }); }
  assert.ok(ends); await until('the shell is gone', () => !owners.size);
});

test('an own program in the background that goes on for turns: whom it met in an earlier turn costs the later ones nothing', { skip: process.platform !== 'win32' && 'PowerShell' }, async () => {
  const cwd = project('lasting'); let id, first, second;
  try {
    await turn('sess_lasting', cwd, async a => {
      id = (await a.call('shell_start', { command: `while (-not (Test-Path '${lab.flag('lasting-go')}')) { Start-Sleep -Milliseconds 50 }` })).shellId;
      await turn('sess_met', cwd, async b => { await b.call('file_read', { path: 'notes.js' }); assert.equal((await b.call('file_write', { path: 'notes.js', content: 'of B' })).ok, true); await changes(b, 'met', ['x.js']); }); await changes(a, 'lasting-1', ['y.js']); first = card(await a.sum());
    });
    await turn('sess_lasting', cwd, async a => { await changes(a, 'lasting-2', ['a.js', 'notes.js']); second = card(await a.sum()); });
  } finally { raise('lasting-go'); await I.toolCall('shell_kill', { shellId: id }, { sessionId: 'sess_lasting' }); }
  assert.equal(first.withheld, 'shared_folder'); assert.deepEqual([second.files.filter(([name]) => name !== 'y.js'), second.withheld, second.notOurs], [[['a.js', true], ['notes.js', true]], undefined, undefined]); await until('it has ended', () => !owners.size);
});

test('this turn used only a connector or a shell in the background: the reason is given all the same; a turn that only read hears nothing', async () => {
  const cwd = project('reasons'), cards = {};
  await turn('sess_other', cwd, async b => {
    const other = async name => { const running = b.command(name, ''); await until(name, () => there(name)); raise(name + '-go'); await running; };
    await turn('sess_connector', cwd, async a => { await uses('turn:sess_connector:1', cwd, 'third', 'mutate', {}, () => write(cwd, 'a.js', 'by the connector')); await other('r-one'); cards.connector = card(await a.sum()); });
    await turn('sess_desktop', cwd, async a => { await uses('turn:sess_desktop:1', cwd, 'ai-computer-control', 'hotkey', { keys: 'ctrl+s' }); await other('r-two'); cards.desktop = card(await a.sum()); });
    await turn('sess_reads', cwd, async a => { await a.call('file_read', { path: 'a.js' }); await other('r-three'); cards.reads = card(await a.sum()); });
    // Nothing unseen beside it: only the file that the other one stored by name is left out, and named.
    await turn('sess_names', cwd, async a => { await uses('turn:sess_names:1', cwd, 'third', 'mutate', {}, () => write(cwd, 'a.js', 'by the connector again')); await b.call('file_read', { path: 'notes.js' }); assert.equal((await b.call('file_write', { path: 'notes.js', content: 'of B' })).ok, true); cards.names = card(await a.sum()); });
  });
  const shared = { files: [], withheld: 'shared_folder', notOurs: undefined };
  assert.deepEqual(cards, { connector: shared, desktop: shared, reads: { ...shared, withheld: undefined }, names: { files: [['a.js', true]], withheld: undefined, notOurs: ['notes.js'] } });
});

test('a command of Claude Code through Ruyi reserves nothing: a file that another thread stored by name meanwhile is still not its own', async () => {
  const cwd = project('through'); let summary;
  await turn('sess_claude', cwd, async a => turn('sess_names2', cwd, async b => {
    const code = `const fs=require('node:fs');fs.writeFileSync(${JSON.stringify(lab.flag('through'))},'1');const t=setInterval(()=>{if(!fs.existsSync(${JSON.stringify(lab.flag('through-go'))}))return;clearInterval(t);fs.writeFileSync('a.js','new')},15);`;
    const running = I.toolCall('script_run', { language: 'node', code, timeoutMs: 60000 }, { sessionId: 'sess_claude', turnSeq: 1, session: a.session, config: a.config, workingDir: cwd });
    await until('it runs', () => there('through')); assert.equal((await b.call('file_write', { path: 'of-b.js', content: 'B' })).ok, true); raise('through-go'); assert.equal((await running).ok, true); summary = await a.sum();
  }), { unseen: 'program' });
  assert.deepEqual(summary.filesChanged.map(row => path.basename(row.path)), ['a.js']); assert.equal(read(cwd, 'of-b.js'), 'B');
});

test('the page draws the reason without a command as well, and no empty line', async () => {
  const { undoLimits } = await import('../../ruyi-workbench/app/public/js/folder-wait.js'), el = (tag, cls, text) => text, t = (key, values) => key + (values ? ':' + values.files : '');
  assert.deepEqual([undoLimits({ commands: 0, withheld: 'shared_folder' }, { el, t }), undoLimits({ commands: 0, notOurs: { files: ['x.js'] } }, { el, t }), undoLimits({ commands: 0 }, { el, t })], [['⚠ changes.sharedFolder'], ['changes.notOurs:x.js'], []]);
  const page = fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/js/session-experience.js'), 'utf8'); assert.match(page, /!works\.length && !limits\.length\) return null/);
});
