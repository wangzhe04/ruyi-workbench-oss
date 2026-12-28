// Unit(3.2.1 M1/M2): what Ruyi says about taking changes back is true.
//   [P] The permission question says "✓ 此操作可一键撤销" (event field `revertible`) from the name of the tool alone. A 6 MB file that is
//       deleted or replaced has no checkpoint (JOURNAL_MAX_BEFORE_BYTES), so the user agreed to something untrue and lost the file.
//       Each row runs the call for real after "allow" and undoes it: a promise must bring everything back.
//   [B] The same for connector tools, and only where Ruyi itself takes the checkpoint (the command line engines run them on their own).
//   [R] Going back over more rounds than have checkpoints names the files that stay as they are (rewindSession filesNotRestored),
//       and the window says it before the click and after.
// Against the old code: RUYI_TEST_SERVER_JS=<old server.js> node --test this file.
'use strict';
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { pathToFileURL } = require('url');
const { test, after } = require('node:test');
const { fixtureChildEnv } = require('../lib/fixture-home');
const { functionBlock } = require('../lib/source-slice');

const { env: fixtureEnv, home } = fixtureChildEnv({ perTest: true });
for (const key of ['USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA']) process.env[key] = fixtureEnv[key];
const dataRoot = path.join(home, '.ruyi-workbench');
fs.mkdirSync(dataRoot, { recursive: true });
process.env.RUYI_HOME = dataRoot;
process.env.WIN_CLAUDE_WORKBENCH_HOME = dataRoot;
const { loadServerInternals } = require('../lib/server-internals');
const I = loadServerInternals(['toolCall', 'toolIsRevertible', 'requestNativePermission', 'journalBridgedWrite', 'journalRollback', 'journalRecord', 'pendingPermissions',
  'JOURNAL_MAX_BEFORE_BYTES', 'JOURNAL_KEEP_TURNS', 'saveSession', 'loadSession', 'rewindSession', 'cliPermissionService', 'activeChildren'], { withEval: true });
after(() => { try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* best-effort */ } });

const repo = path.resolve(__dirname, '../..');
const writeBig = (file, head = '') => { fs.writeFileSync(file, head); fs.truncateSync(file, I.JOURNAL_MAX_BEFORE_BYTES + 1024 * 1024); };
const config = { permissionMode: 'default' };
let seq = 0;
function place() {
  const ws = path.join(home, 'proj' + (++seq)), sid = 'sess_undo_promise_' + seq;
  fs.mkdirSync(path.join(ws, 'big'), { recursive: true });
  writeBig(path.join(ws, 'big.mp4'));
  writeBig(path.join(ws, 'big', 'in.mp4'));
  fs.writeFileSync(path.join(ws, 'small.txt'), 'small');
  return { ws, sid, ctx: { sessionId: sid, turnSeq: 1, workingDir: ws, session: { id: sid, cwd: ws }, config } };
}
function filesOf(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? filesOf(path.join(dir, entry.name), base)
    : [path.relative(base, path.join(dir, entry.name)) + ':' + fs.statSync(path.join(dir, entry.name)).size]).sort();
}
// What the question says for this call (the callers in 08 and 09 hand the same value over).
async function promiseOf(name, args, { sid, ctx }) {
  const said = I.__eval('typeof toolCallCanUndo === "function" ? toolCallCanUndo : null');
  let event = null;
  const answer = I.requestNativePermission(sid, name, args, e => { if (e.type === 'permission_request') event = e; }, 60000, 'edit', undefined, { canUndo: said ? await said(name, args, ctx) : undefined });
  const entry = I.pendingPermissions.get(event.requestId);
  I.pendingPermissions.delete(event.requestId); clearTimeout(entry.timer); entry.resolve({ behavior: 'allow' });
  await answer;
  return event.revertible;
}

const at = (ws, ...parts) => path.join(ws, ...parts);
const NATIVE = [
  ['delete a large file', 'file_delete', () => ({ path: 'big.mp4' }), false],
  ['delete a large file, full path', 'file_delete', ws => ({ path: at(ws, 'big.mp4') }), false],
  ['delete a list with a large one', 'file_delete', () => ({ paths: ['small.txt', 'big.mp4'] }), false],
  ['delete a folder', 'file_delete', () => ({ path: 'big', recursive: true }), false],
  ['delete a small file', 'file_delete', () => ({ path: 'small.txt' }), true],
  ['write over a large file', 'file_write', () => ({ path: 'big.mp4.txt', content: 'x' }), false, ws => writeBig(at(ws, 'big.mp4.txt'))],
  ['write over a small file', 'file_write', () => ({ path: 'small.txt', content: 'x' }), true],
  ['write a new file', 'file_write', () => ({ path: 'new/a.txt', content: 'x' }), true],
  ['edit a large file', 'file_edit', () => ({ path: 'big.txt', oldText: 'START', newText: 'x' }), false, ws => fs.writeFileSync(at(ws, 'big.txt'), 'START\n' + 'z'.repeat(I.JOURNAL_MAX_BEFORE_BYTES + 1))],
  ['copy over a large file', 'file_copy', () => ({ from: 'small.txt', to: 'big.mp4', overwrite: true }), false],
  ['copy a large file to a new place', 'file_copy', () => ({ from: 'big.mp4', to: 'copy.mp4' }), true],
  ['copy a batch over a large file', 'file_copy', () => ({ items: [{ from: 'small.txt', to: 'n.txt' }, { from: 'small.txt', to: 'big.mp4' }], overwrite: true }), false],
  ['move a large file', 'file_move', () => ({ from: 'big.mp4', to: 'moved.mp4' }), false],
  ['move over a large file', 'file_move', () => ({ from: 'small.txt', to: 'big.mp4', overwrite: true }), false],
  ['move a small file', 'file_move', () => ({ from: 'small.txt', to: 'moved.txt' }), true],
  ['pack over a large archive', 'archive_zip', () => ({ paths: ['small.txt'], dest: 'old.zip' }), false, ws => writeBig(at(ws, 'old.zip'))],
  ['pack into a new archive', 'archive_zip', () => ({ paths: ['small.txt'], dest: 'new.zip' }), true],
  ['unpack over files that are there', 'archive_unzip', () => ({ src: 'p.zip', destDir: 'out', overwrite: true }), false, async (ws, ctx) => {
    await I.toolCall('archive_zip', { paths: ['small.txt'], dest: 'p.zip' }, { ...ctx, turnSeq: 0 });
    fs.mkdirSync(at(ws, 'out')); writeBig(at(ws, 'out', 'small.txt'));
  }],
  ...['true', 1].map(yes => ['unpack over files that are there, overwrite ' + JSON.stringify(yes), 'archive_unzip', () => ({ src: 'p.zip', destDir: 'out', overwrite: yes }), false, async (ws, ctx) => {
    await I.toolCall('archive_zip', { paths: ['small.txt'], dest: 'p.zip' }, { ...ctx, turnSeq: 0 });
    fs.mkdirSync(at(ws, 'out')); writeBig(at(ws, 'out', 'small.txt'));
  }]),
  ['unpack beside files that are there', 'archive_unzip', () => ({ src: 'p.zip', destDir: 'out', overwrite: false }), true, async (ws, ctx) => {
    await I.toolCall('archive_zip', { paths: ['small.txt'], dest: 'p.zip' }, { ...ctx, turnSeq: 0 });
    fs.mkdirSync(at(ws, 'out')); writeBig(at(ws, 'out', 'other.txt'));
  }],
  ['unpack into a new folder', 'archive_unzip', () => ({ src: 'p.zip', destDir: 'out' }), true, (ws, ctx) => I.toolCall('archive_zip', { paths: ['small.txt'], dest: 'p.zip' }, { ...ctx, turnSeq: 0 })],
];
for (const [title, name, argsOf, expected, prepare] of NATIVE) {
  test(`[P] ${title} → ${expected ? 'can be undone' : 'no promise'}`, async () => {
    const here = place(), args = argsOf(here.ws);
    if (prepare) await prepare(here.ws, here.ctx);
    const before = filesOf(here.ws);
    const said = await promiseOf(name, args, here);
    const result = await I.toolCall(name, args, here.ctx);
    if (name === 'file_move' && args.overwrite && !expected) {
      assert.equal(said, false);
      assert.equal(result.ok, false);
      assert.ok(result.checkpointWarn);
      assert.deepEqual(filesOf(here.ws), before, 'an overwrite without both snapshots is refused');
      return;
    }
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    assert.notDeepEqual(filesOf(here.ws), before, 'the call did change something');
    await I.journalRollback(here.sid, 1);
    if (said) assert.deepEqual(filesOf(here.ws), before, 'the question promised an undo');
    assert.equal(said, expected);
  });
}

test('[P] a download over a large file, a place outside and a misspelled argument get no promise', async () => {
  const here = place(), outside = path.join(home, 'elsewhere.txt');
  fs.writeFileSync(outside, 'x');
  assert.equal(await promiseOf('http_download', { url: 'https://example.com/a', dest: 'big.mp4' }, here), false);
  assert.equal(await promiseOf('http_download', { url: 'https://example.com/a', dest: 'fresh.bin' }, here), true);
  assert.equal(await promiseOf('file_delete', { path: outside }, here), false);
  assert.equal(await promiseOf('file_write', { file_path: 'big.mp4', content: 'x' }, here), false);
});

test('[P] a caller that hands nothing over gets no promise', async () => {
  let event = null;
  const answer = I.requestNativePermission('sess_undo_silent', 'file_delete', { path: 'x' }, e => { if (e.type === 'permission_request') event = e; }, 60000, 'edit');
  const entry = I.pendingPermissions.get(event.requestId);
  I.pendingPermissions.delete(event.requestId); clearTimeout(entry.timer); entry.resolve({ behavior: 'deny' });
  await answer;
  assert.equal(event.revertible, false);
});

test('[B] connector tools: a promise only with a checkpoint', async () => {
  const here = place(), { ws } = here, tool = name => 'ai_computer_control__' + name;
  const rows = [
    ['write_file', { path: at(ws, 'big.mp4'), content: 'x' }, false],
    ['write_file', { path: at(ws, 'small.txt'), content: 'x' }, true],
    ['write_file', { path: path.join(home, 'outside.txt'), content: 'x' }, false],
    ['copy_file', { source: at(ws, 'small.txt'), destination: at(ws, 'big.mp4') }, false],
    ['copy_file', { source: at(ws, 'big.mp4'), destination: at(ws, 'c.mp4') }, true],
    ['copy_file', { source: at(ws, 'big'), destination: at(ws, 'big2') }, false],
    ['move_file', { source: at(ws, 'big.mp4'), destination: at(ws, 'c.mp4') }, false],
    ['move_file', { source: at(ws, 'big'), destination: at(ws, 'big2') }, false],
    ['move_file', { source: at(ws, 'small.txt'), destination: at(ws, 's2.txt') }, true],
    ['delete_file', { path: at(ws, 'small.txt') }, false],
    // names of arguments that Ruyi does not know (another connector), and a tool that says no place at all
    ['write_file', { file_path: at(ws, 'big.mp4'), content: 'x' }, false],
    ['edit_file', { filePath: at(ws, 'big.mp4') }, false],
    ['copy_file', { from: at(ws, 'small.txt'), to: at(ws, 'big.mp4') }, false],
    ['move_file', { from: at(ws, 'big.mp4'), to: at(ws, 'c.mp4') }, false],
    ['move_file', { src: at(ws, 'big.mp4'), destination: at(ws, 'c.mp4') }, false],
    ['window_screenshot', {}, false],
    ['window_screenshot', { output_path: at(ws, 'shot.png') }, true],
  ];
  for (const [name, args, expected] of rows) assert.equal(await promiseOf(tool(name), args, here), expected, name + ' ' + JSON.stringify(args));
  // ... and really no checkpoint: that is why the question must not promise one
  await I.journalBridgedWrite('files__move_file', { from: at(ws, 'small.txt'), to: at(ws, 'c.txt') }, here.ctx.session, config, here.ctx);
  assert.equal((await I.journalRollback(here.sid, 1)).reverted?.length || 0, 0);
});

test('[B] a command line engine runs its tools itself: no promise', async () => {
  const sid = 'sess_undo_cli', events = [];
  I.activeChildren.set(sid, { onEvent: e => events.push(e), session: { id: sid, cwd: home }, permissionMode: 'default' });
  try {
    const answer = I.cliPermissionService({ sessionId: sid, toolName: 'mcp__files__write_file', input: { path: path.join(home, 'a.txt'), content: 'x' } });
    for (let i = 0; i < 200 && !events.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
    const event = events.find(e => e.type === 'permission_request');
    const entry = I.pendingPermissions.get(event.requestId);
    I.pendingPermissions.delete(event.requestId); clearTimeout(entry.timer); entry.resolve({ behavior: 'deny' });
    await answer;
    assert.equal(event.revertible, false);
  } finally { I.activeChildren.delete(sid); }
});

// rounds: how many rounds changed one file each. row: more fields of the change as the thread remembers it.
async function thread(sid, rounds, { checkpoints = true, row = {} } = {}) {
  const ws = path.join(home, sid), messages = [];
  fs.mkdirSync(ws, { recursive: true });
  for (let turnSeq = 1; turnSeq <= rounds; turnSeq++) {
    const file = path.join(ws, `f${turnSeq}.txt`);
    if (checkpoints) assert.equal((await I.journalRecord(sid, turnSeq, 'file_write', file, 'modify', Buffer.from('mine'))).ok, true);
    fs.writeFileSync(file, 'model');
    messages.push({ role: 'user', content: 'round ' + turnSeq, turnSeq },
      { role: 'assistant', content: 'done', turnSeq, turnSummary: { turnSeq, commands: 0, artifacts: [], filesChanged: [{ path: file, op: 'modify', revertible: true, entrySeq: 0, ...row }] } });
  }
  const now = new Date().toISOString();
  await I.saveSession({ id: sid, title: 'long', cwd: ws, turnSeq: rounds, messages, providerHistory: [], createdAt: now, updatedAt: now });
  return ws;
}

test('[R] going back over more rounds than have checkpoints names the files that stay as they are', async () => {
  const sid = 'sess_rewind_old_files', ws = await thread(sid, I.JOURNAL_KEEP_TURNS + 3);
  const recent = await I.rewindSession(sid, I.JOURNAL_KEEP_TURNS, true);
  assert.equal(recent.ok, true, JSON.stringify(recent).slice(0, 300));
  assert.deepEqual([recent.filesReverted.length + recent.filesFailed.length, recent.filesNotRestored], [4, []], 'the newest rounds: nothing is missing');
  const result = await I.rewindSession(sid, 1, true);
  const old = [1, 2, 3].map(n => path.join(ws, `f${n}.txt`));
  assert.deepEqual(old.map(file => fs.readFileSync(file, 'utf8')), ['model', 'model', 'model'], 'their checkpoints are gone');
  assert.deepEqual([...result.filesNotRestored].sort(), old);
});

test('[R] a file changed in old and in recent rounds is named too: it comes back only part of the way', async () => {
  const sid = 'sess_rewind_same_file', rounds = I.JOURNAL_KEEP_TURNS + 3, ws = path.join(home, sid), file = path.join(ws, 'report.txt'), messages = [];
  fs.mkdirSync(ws, { recursive: true }); fs.writeFileSync(file, 'v0');
  const session = { id: sid, title: 'same', cwd: ws, turnSeq: rounds };
  for (let turnSeq = 1; turnSeq <= rounds; turnSeq++) {
    const result = await I.toolCall('file_write', { path: file, content: 'v' + turnSeq, overwrite: true }, { sessionId: sid, turnSeq, workingDir: ws, session, config });
    assert.equal(result.ok, true, JSON.stringify(result).slice(0, 300));
    messages.push({ role: 'user', content: 'round ' + turnSeq, turnSeq }, { role: 'assistant', content: 'done', turnSeq, turnSummary: { turnSeq, commands: 0, artifacts: [], filesChanged: [{ path: file, op: 'modify', revertible: true, entrySeq: 0 }] } });
  }
  const now = new Date().toISOString();
  await I.saveSession({ ...session, messages, providerHistory: [], createdAt: now, updatedAt: now });
  const result = await I.rewindSession(sid, 1, true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'v3', 'neither the newest nor the first text, so the window must not say "unchanged"');
  assert.deepEqual([result.filesReverted.length, result.filesFailed.length, result.filesNotRestored], [I.JOURNAL_KEEP_TURNS, 0, [file]]);
});

test('[R] nothing is named when files were not asked for or had been undone before', async () => {
  await thread('sess_rewind_words_only', 1, { checkpoints: false });
  assert.deepEqual((await I.rewindSession('sess_rewind_words_only', 1, false)).filesNotRestored, []);
  await thread('sess_rewind_undone', 1, { checkpoints: false, row: { reverted: true } });
  assert.deepEqual((await I.rewindSession('sess_rewind_undone', 1, true)).filesNotRestored, []);
});

test('[R] the window says it before the click and does not show a success after', async () => {
  const app = path.join(repo, 'ruyi-workbench/app/public');
  const { createChatRenderPrimitives } = await import(pathToFileURL(path.join(app, 'js/chat-render-primitives.js')).href);
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.style = {}; this.hidden = false; this.textContent = ''; this.classList = { add() {}, remove() {} }; }
    append(...kids) { this.children.push(...kids); }
    appendChild(kid) { this.children.push(kid); return kid; }
    all() { return [this, ...this.children.flatMap(kid => kid instanceof Node ? kid.all() : [])]; }
    focus() {} setAttribute() {}
  }
  const el = (tag, cls, text) => Object.assign(new Node(tag), { className: cls || '', textContent: text || '' });
  const saved = global.document;
  global.document = { createElement: tag => new Node(tag), createTextNode: text => ({ text }) };
  try {
    const messages = [];
    for (let turnSeq = 1; turnSeq <= 3; turnSeq++) messages.push({ role: 'user', content: 'r' + turnSeq, turnSeq },
      { role: 'assistant', turnSummary: { turnSeq, filesChanged: [{ path: `C:\\w\\f${turnSeq}.txt`, revertible: true }] } });
    const toasts = [], asked = [], modals = [], prompt = new Node('textarea');
    const ui = createChatRenderPrimitives({ el, t: key => key, tCount: (key, count) => key + ':' + count, $: () => prompt, autoGrow() {}, apiErrText: String, icon: () => new Node('i'),
      state: { currentSession: { id: 's', turnSeq: 3, rewindGen: 1, messages } }, isProviderMode: () => false, toast: (text, kind) => toasts.push([text, kind]),
      buildModal: (title, body, foot) => { modals.push({ body, foot }); return { close() {} }; }, refreshSessions: async () => {}, renderCurrentSession() {}, renderResumeBanner() {}, refreshToolPane() {},
      api: async (url, options) => {
        asked.push(url);
        if (url.endsWith('?view=live')) return { execution: null, executionObservation: { serverInstanceId: 'here', lastDriverRunId: null, evictionGeneration: 0 } };
        if (url === '/api/session/rewind') {
          const posted = JSON.parse(options.body);
          assert.equal(posted.expectedExecution, null);
          assert.deepEqual(posted.expectedIdleState, { turnSeq: 3, rewindGen: 1, executionObservation: { serverInstanceId: 'here', lastDriverRunId: null, evictionGeneration: 0 } });
        }
        if (url.startsWith('/api/checkpoints')) return { ok: true, entries: [{ turnSeq: 2 }, { turnSeq: 3 }] };
        if (url === '/api/session/rewind') return { ok: true, removedTurns: 6, filesReverted: [{}, {}], filesFailed: [], filesNotRestored: ['C:\\w\\f1.txt'] };
        return { session: { id: 's', messages: [] } };
      } });
    const bar = ui.msgActions(messages[0]);
    bar.all().find(node => node.textContent === 'chat.rewindHere').onclick();
    await new Promise(resolve => setImmediate(resolve));
    const note = modals[0].body.all().find(node => node.textContent === 'chat.rewindFilesLost:1');
    assert.ok(note && note.hidden === false, 'said before the click; asked: ' + asked.join(' '));
    await modals[0].foot.all().find(node => node.textContent === 'chat.rewind').onclick();
    const [text, kind] = toasts.at(-1);
    assert.match(text, /chat\.rewindToastLost:1/);
    assert.notEqual(kind, 'ok');
  } finally { global.document = saved; }
  for (const locale of ['zh-CN', 'en-US']) {
    const words = JSON.parse(fs.readFileSync(path.join(app, 'locales', locale + '.json'), 'utf8'));
    for (const key of ['chat.rewindFilesLost', 'chat.rewindToastLost']) for (const form of ['one', 'other']) assert.match(words[`${key}.${form}`], /\{\{count\}\}/);
    for (const key of ['chat.rewindFilesLost.other', 'stewardShell.drawer.rewindConfirm']) assert.match(words[key], new RegExp(String(I.JOURNAL_KEEP_TURNS)), 'the number in the text is the real one');
    assert.match(words['stewardShell.drawer.rewindDonePartly'], /\{\{count\}\}/);
    assert.match(words['stewardShell.drawer.rewindLeftFiles'], /\{\{names\}\}/);
  }
});

test('[R] "整单回退" in the steward view says how many files are not fully back, and which', async () => {
  const drawer = fs.readFileSync(path.join(repo, 'ruyi-workbench/app/public/js/steward-drawer.js'), 'utf8');
  const after = async answer => {
    const said = [];
    const ctx = vm.createContext({ sessionId: 's', session: {}, sessionExecution: { id: 'e' }, sessionExecutionObservation: 'o', firstUserTurnSeq: () => 1, validExecutionSnapshot: () => true,
      confirmDanger: async () => true, api: async () => answer, note: text => said.push(text), failNote: error => said.push('failed ' + error), t: (key, params) => key + (params ? ':' + (params.count ?? params.names) : ''), toastKeptCopies() {}, refreshOnce: async () => {} });
    await vm.runInContext(functionBlock(drawer, 'rewindAll') + '\nrewindAll()', ctx);
    return said;
  };
  assert.deepEqual(await after({ ok: true, filesReverted: [{}], filesFailed: [], filesNotRestored: [] }), ['stewardShell.drawer.rewindDone']);
  assert.deepEqual(await after({ ok: true, filesReverted: [{}], filesFailed: [{ path: 'C:\\w\\a.txt' }], filesNotRestored: ['c:\\w\\A.txt', 'C:\\w\\b.txt'] }), ['stewardShell.drawer.rewindDonePartly:2stewardShell.drawer.rewindLeftFiles:a.txtcommon.listSeparatorb.txt']);
  const many = Array.from({ length: 7 }, (_, i) => `C:\\w\\${i}.txt`), named = many.slice(0, 5).map(file => file.slice(-5)).join('common.listSeparator');
  assert.deepEqual(await after({ ok: true, filesReverted: [], filesFailed: [], filesNotRestored: many }), [`stewardShell.drawer.rewindDonePartly:7stewardShell.drawer.rewindLeftFiles:${named}…`], 'the first five by name');
  assert.deepEqual(await after({ ok: true, filesReverted: [], filesFailed: [{ path: '', reason: 'unreadable' }] }), ['stewardShell.drawer.rewindDonePartly:1'], 'a turn that could not be read has no name');
});
