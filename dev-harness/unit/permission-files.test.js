'use strict';
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-permission-files-'));
const work = path.join(root, 'work'), data = path.join(root, 'data');
Object.assign(process.env, { HOME: root, USERPROFILE: root, RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data, APPDATA: root, LOCALAPPDATA: root });
after(() => fs.rmSync(root, { recursive: true, force: true }));
fs.mkdirSync(data);
fs.mkdirSync(path.join(work, 'scans', 'old'), { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['permissionFileReview', 'permissionCardFacts', 'toolCallCanUndo', 'defaultConfig', 'callQuestion']);
const { openPage, PUBLIC } = require('../lib/page-dom'), page = openPage({});
const ctx = { workingDir: work, session: { id: 'sess_filecount0001', cwd: work }, config: { ...app.defaultConfig(), defaultWorkspace: work, workspaces: [{ path: work, read: true, write: true }] } };
const review = (name, input) => app.permissionFileReview(name, input, ctx, check => app.toolCallCanUndo(name, input, ctx, check));
const words = async (payload, lang = 'zh-CN') => {
  const table = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', lang + '.json'), 'utf8'));
  const t = (key, params) => table[key].replace(/\{\{(\w+)\}\}/g, (_, k) => String(params[k]));
  const { requestWords } = await page.load('ask-words.js'), { describePermission } = await page.load('permission-summary.js');
  return { ...requestWords(payload, { t }), classic: describePermission(payload, { t }) };
};
const first = 'scans/a.pdf', second = 'scans/old/b.pdf';
for (const file of [first, second]) fs.writeFileSync(path.join(work, file), '1234');

test('the permission counts the guarded files, ignores claims in the arguments and makes no edits', async () => {
  const name = 'file_delete', input = { paths: [first, second], fileImpact: { paths: ['lie'] }, count: 80 };
  const question = app.callQuestion({ name, ctx, put: (_, origin) => origin(), gateNow: () => 'ask' });
  const facts = await question.ask(input, {});
  assert.deepEqual(facts.fileImpact, { kind: 'delete', paths: input.paths, bytes: 8, partial: false });
  assert.ok(facts.canUndo && facts.stillAsks());
  const w = await words({ toolName: name, input, tier: 'edit', revertible: facts.canUndo, ...facts });
  assert.equal(w.title, '要删掉 2 个文件');
  assert.ok(w.classic.brief.includes('2') && w.classic.brief.includes('a.pdf') && !w.classic.complete);
  assert.equal(w.names.length, 2);
  assert.equal(fs.statSync(path.join(work, first)).size, 4);
});

test('recursive delete counts the files under the named root without promising folder recovery', async () => {
  const input = { path: 'scans', recursive: true }, facts = await review('file_delete', input);
  assert.equal(facts.canUndo, false);
  assert.equal(facts.fileImpact.partial, false);
  assert.deepEqual(facts.fileImpact.paths.map(p => p.replaceAll('\\', '/')).sort(), [first, second]);
  const w = await words({ ...facts, toolName: 'file_delete', input, tier: 'edit' }, 'en-US');
  assert.ok(w.title.includes('scans') && w.lost && w.notes.join('').includes('8 B') && w.notes.join('').includes('2'));
});

test('a batch keeps request order and counts past the first file too large to undo', async () => {
  const paths = Array.from({ length: 23 }, (_, i) => 'scan-' + i + '.pdf');
  for (const p of paths) fs.writeFileSync(path.join(work, p), 'x');
  fs.truncateSync(path.join(work, paths[0]), 7000000);
  const facts = await review('file_delete', { paths });
  assert.deepEqual(facts.fileImpact, { kind: 'delete', paths, bytes: 7000022, partial: false });
  assert.equal(facts.canUndo, false);
});

test('only existing destinations are at risk of replacement', async () => {
  const input = { overwrite: true, items: [{ from: first, to: second }, { from: first, to: 'new' }] };
  const { fileImpact } = await review('file_copy', input);
  assert.deepEqual(fileImpact, { kind: 'overwrite', paths: [second], bytes: 4, partial: false });
  const w = await words({ fileImpact, toolName: 'file_copy', input, tier: 'edit' });
  assert.ok(w.bare && w.notes.join('').includes('1') && w.names[0].title === second);
  assert.equal((await review('file_write', { path: 'new' })).fileImpact, undefined);
  assert.equal((await review('file_write', { path: first })).fileImpact.bytes, 4);
  assert.ok(!fs.existsSync(path.join(work, 'new')));
});

test('incomplete counts never become exact or promise recovery', async () => {
  const input = { paths: [first, 'missing'] }, facts = await review('file_delete', input);
  assert.ok(facts.fileImpact.partial && !facts.canUndo);
  for (const lang of ['zh-CN', 'en-US']) {
    const w = await words({ ...facts, toolName: 'file_delete', tier: 'edit', input }, lang);
    assert.match(w.notes.join(''), /至少 1|at least 1/);
    assert.ok(w.bare && !w.yes.includes('1') && w.lost && !w.classic.complete);
  }
  const unknown = await review('file_delete', { path: 'missing' });
  assert.deepEqual(unknown.fileImpact.paths, []);
  assert.equal(unknown.fileImpact.partial, true);
});

test('a stalled inspection cannot delay a question or change the snapshot afterwards', async () => {
  let finish;
  const start = performance.now();
  const facts = await app.permissionFileReview('file_delete', { path: first }, ctx, check => new Promise(resolve => {
    finish = () => { assert.throws(() => check.record(first, first, fs.statSync(path.join(work, first)), 0)); resolve(true); };
  }));
  assert.ok(performance.now() - start < 300);
  finish();
  assert.deepEqual(facts, { canUndo: false, fileImpact: { kind: 'delete', partial: true, bytes: 0, paths: [] } });
});

test('outgoing requests list explicit paths only, never infer files from a command or message', async () => {
  const name = 'mail__send_email', input = { attachments: [first, { path: second }], message: '99 files', fileImpact: { paths: ['wrong'] } };
  const facts = app.permissionCardFacts(name, 'exec', input);
  assert.deepEqual(facts.fileImpact.paths, [first, second]);
  const w = await words({ ...facts, toolName: name, tier: 'exec', input }, 'en-US');
  assert.ok(w.bare && !w.classic.complete && w.lost.includes('recalled') && w.notes.join('').includes('2'));
  const command = 'Get-ChildItem | Remove-Item', shell = { command, paths: [first], count: 100 };
  const other = await words({ ...app.permissionCardFacts('powershell_run', 'exec', shell), toolName: 'powershell_run', input: shell });
  assert.ok(other.command === command && other.classic.brief.includes('说不准') && !other.names.length);
});
