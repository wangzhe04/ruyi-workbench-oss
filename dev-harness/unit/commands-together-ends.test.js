'use strict';
// Commands of several threads in one folder at the same time (plan 171, slice 3b), the other half: helpers of one thread, one that is stopped or
// fails, files that a third thread stores, and the page. The rules: commands-together.test.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ waits: 3000, opens: 250, more: ['acquireResourceLease'] }), { I, folder, raise, until, turn, there, read, write, notes } = lab;
after(() => { assert.equal(I.resourceLeases.size, 0); assert.equal(I.__eval('typeof waitingAlone === "undefined" ? { size: 0 } : waitingAlone').size, 0); assert.equal(I.__eval('workspaceAttributionOwners').size, 0); lab.close(); });
const sleep = ms => new Promise(go => setTimeout(go, ms));
const begins = async (who, name, then = '', options) => { const running = who.command(name, then, options); running.catch(() => {}); await until(name + ' runs', () => there(name)); return { ended: running, finish: () => { raise(name + '-go'); return running; } }; };
const open = group => until(group + ' is open', () => [...I.resourceLeases.values()].some(lease => lease.group.startsWith(group) && lease.resources.some(spec => spec.open)));
const rows = summary => summary.filesChanged.map(row => [path.basename(row.path), row.revertible, row.unsure === true]).sort();
const beside = result => result.folderNote && [result.folderNote.beside, result.folderNote.files.slice().sort()];

test('two helpers of one thread: their work is the work of that thread, nothing is marked and the turn can be undone', async () => {
  const cwd = folder('helpers'); write(cwd, 'a.js', 'old'); let summary;
  await turn('sess_boss', cwd, async main => {
    await turn('sess_boss', cwd, one => turn('sess_boss', cwd, async two => {
      const first = await begins(one, 'h-one', "fs.writeFileSync('a.js','new')"); await open('run_h1'); const second = await begins(two, 'h-two', "fs.writeFileSync('b.js','new')");
      assert.equal((await first.finish()).folderNote, undefined); assert.equal((await second.finish()).folderNote, undefined);
    }, { runId: 'run_h2' }), { runId: 'run_h1' });
    summary = await main.sum();
  });
  assert.deepEqual([rows(summary), summary.withheld], [[['a.js', true, false], ['b.js', true, false]], undefined]);
  assert.equal((await I.journalRollback('sess_boss', 1)).ok, true); assert.deepEqual([fs.readdirSync(cwd), read(cwd, 'a.js')], [['a.js'], 'old']);
});

test('one is stopped in the middle, one fails: the other goes on, what changes afterwards is its own', async () => {
  const cwd = folder('stopped'), stop = new AbortController(); let summary;
  await turn('sess_stays', cwd, a => turn('sess_stopped', cwd, async b => {
    const one = await begins(a, 'stays'); await open('turn:sess_stays'); const two = await begins(b, 'stopped', '', { signal: stop.signal });
    stop.abort(); await two.ended.catch(() => {}); assert.equal(I.resourceLeases.size, 1, 'nothing of it is left'); await sleep(60); write(cwd, 'after.js', 'x');
    const bad = await b.call('script_run', { language: 'node', code: 'process.exit(3)' }); assert.deepEqual([bad.ok, beside(bad)], [false, [true, []]]); assert.match(bad.folderNote.say, /Check what this command has already done before you run it again\./); assert.doesNotMatch(bad.folderNote.say, /once more/, 'it can have sent something already');
    await sleep(60); write(cwd, 'last.js', 'x'); assert.equal((await one.finish()).ok, true); summary = await a.sum();
  }));
  assert.deepEqual(rows(summary).at(-1), ['last.js', false, false]);
});

test('a file stored by a third thread and then changed while two commands run: it is told once, and own files that the other command changed are told too', async () => {
  const cwd = folder('third');
  await turn('sess_p', cwd, a => turn('sess_q', cwd, b => turn('sess_r', cwd, async c => {
    const one = await begins(a, 'p'); await open('turn:sess_p'); const two = await begins(b, 'q'); await open('turn:sess_q');
    assert.equal((await c.call('file_write', { path: 'c.md', content: 'of C' })).ok, true); assert.equal((await a.call('file_write', { path: 'own.md', content: 'of A' })).ok, true); await sleep(60);
    write(cwd, 'c.md', 'of a command'); write(cwd, 'own.md', 'of the other command');
    await one.finish(); assert.equal((await a.call('file_write', { path: 'own.md', content: 'of A, again' })).code, 'workspace_file_changed', 'it may be the work of the other command: read first');
    const said = await two.finish(); assert.deepEqual([said.folderNote.byThis, said.folderNote.files.slice().sort()], [true, ['c.md', 'own.md']]);
  })));
  assert.deepEqual((await notes('sess_r')).map(note => note.files), [['c.md']]); assert.deepEqual((await notes('sess_p')).map(note => note.files), [['own.md']]);
});

test('the page: which files, in both languages, and the card of the tool stays as it is', async () => {
  require('../lib/page-dom.js').install(); const doc = globalThis.document, { showFolderNote } = await import('../../ruyi-workbench/app/public/js/folder-wait.js');
  const el = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
  for (const [lang, expected] of [['zh-CN', /^⚠ 这条命令和另一条线程或代理同时在这个文件夹里干活。a\.js 可能是另一边改的，不能一键撤销/], ['en-US', /Another thread or agent was at work in this folder.*: a\.js$/]]) {
    const words = require(`../../ruyi-workbench/app/public/locales/${lang}.json`), t = (key, values = {}) => { assert.ok(words[key], key); return words[key].replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]); };
    const drawn = async folderNote => { const card = el('details', 'tool-card'), box = el('div'), pre = el('pre'); showFolderNote(pre, { ok: true, folderNote }, { el, t }); box.append(pre); card.append(box); await Promise.resolve(); await Promise.resolve(); return [card.open === true, [...card.querySelectorAll('.narrative-state-note')].map(node => node.textContent)]; };
    const [opened, lines] = await drawn({ files: ['a.js'], beside: true, say: 'x' }); assert.equal(opened, false); assert.equal(lines.length, 1); assert.match(lines[0], expected);
    assert.deepEqual(await drawn({ files: [], beside: true, say: 'x' }), [false, []], 'only for the model');
  }
});
