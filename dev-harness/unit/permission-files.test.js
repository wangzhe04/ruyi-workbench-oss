'use strict';
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-permission-files-'));
const work = path.join(root, 'work'), data = path.join(root, 'data');
Object.assign(process.env, { HOME: root, USERPROFILE: root, RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data, APPDATA: root, LOCALAPPDATA: root, RUYI_JOURNAL_GLOBAL_MAX_BYTES: '6291456' });
after(() => fs.rmSync(root, { recursive: true, force: true }));
fs.mkdirSync(data);
fs.mkdirSync(path.join(work, 'scans', 'old'), { recursive: true });
const app = require('../lib/server-internals').loadServerInternals(['permissionFileReview', 'permissionCardFacts', 'toolCallCanUndo', 'defaultConfig', 'callQuestion', 'askAboutCall', 'toolCall', 'requestNativePermission', 'pendingPermissions']);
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

test('only a complete list with no recent modifications gets the two-year note', async () => {
  const paths = ['older.pdf', 'newer.pdf'], old = new Date();
  old.setFullYear(old.getFullYear() - 3);
  for (const file of paths) {
    const target = path.join(work, file);
    fs.writeFileSync(target, 'x');
    fs.utimesSync(target, old, old);
  }
  const toolName = 'file_delete', input = { paths }, facts = await review(toolName, input);
  assert.equal(facts.fileImpact.unmodifiedTwoYears, true);
  for (const lang of ['zh-CN', 'en-US']) {
    const w = await words({ ...facts, toolName, input, revertible: facts.canUndo }, lang);
    assert.match(w.notes.join(''), /(?:两年|two years).*2 B/);
    assert.match(w.classic.brief, /(?:两年|two years).*2 B/);
  }
  assert.ok(!(await review(toolName, { paths: [...paths, 'missing'] })).fileImpact.unmodifiedTwoYears);
  fs.utimesSync(path.join(work, paths[0]), new Date(), new Date());
  assert.ok(!(await review(toolName, { paths, unmodifiedTwoYears: true })).fileImpact.unmodifiedTwoYears);
});

test('an empty tree still deletes the folder and has no file list or age claim', async () => {
  fs.mkdirSync(path.join(work, 'empty'));
  const toolName = 'file_delete', input = { path: 'empty', recursive: true }, facts = await review(toolName, input);
  assert.deepEqual(facts.fileImpact, { kind: 'delete', paths: [], partial: false, bytes: 0 });
  for (const lang of ['zh-CN', 'en-US']) {
    const w = await words({ ...facts, toolName, input }, lang);
    assert.ok(w.lost && !w.showChecked && w.title.includes('empty'));
    assert.match(w.notes.join(''), /没有文件|No files/);
    assert.match(w.classic.brief, /文件夹|folder/);
  }
});

test('a shortened single name has a full accessible path', async () => {
  const file = 'scans/' + '合同'.repeat(40) + '-final.pdf', input = { path: file };
  const w = await words({ toolName: 'file_delete', input, fileImpact: { kind: 'delete', paths: [file], bytes: 0, partial: false } });
  assert.ok(w.title.includes('…') && w.showChecked && w.names[0].title === file);
});

test('a batch keeps request order and counts past the first file too large to undo', async () => {
  const paths = Array.from({ length: 23 }, (_, i) => 'scan-' + i + '.pdf');
  for (const p of paths) fs.writeFileSync(path.join(work, p), 'x');
  fs.truncateSync(path.join(work, paths[0]), 7000000);
  const facts = await review('file_delete', { paths });
  assert.deepEqual(facts.fileImpact, { kind: 'delete', paths, bytes: 7000022, partial: false });
  assert.equal(facts.canUndo, false);
});

test('two files can each fit a checkpoint and still exceed the total budget', async () => {
  const paths = ['big-one', 'big-two'];
  for (const file of paths) {
    fs.writeFileSync(path.join(work, file), '');
    fs.truncateSync(path.join(work, file), 4 * 1024 * 1024);
    assert.equal((await review('file_delete', { path: file })).canUndo, true);
  }
  const facts = await review('file_delete', { paths });
  assert.equal(facts.canUndo, false);
  assert.deepEqual(facts.fileImpact, { kind: 'delete', paths, bytes: 8 * 1024 * 1024, partial: false });
});

test('only existing destinations are at risk of replacement', async () => {
  const input = { overwrite: true, items: [{ from: first, to: second }, { from: first, to: 'new' }] };
  const { fileImpact } = await review('file_copy', input);
  assert.deepEqual(fileImpact, { kind: 'overwrite', paths: [second], bytes: 4, partial: false });
  const w = await words({ fileImpact, toolName: 'file_copy', input, tier: 'edit' });
  assert.ok(w.bare && w.notes.join('').includes('1') && w.names[0].title === second);
  assert.equal((await review('file_write', { path: 'new' })).fileImpact, undefined);
  assert.equal((await review('file_write', { path: first })).fileImpact.bytes, 4);
  assert.deepEqual((await review('acceptance_report', { path: first })).fileImpact.paths, [first]);
  assert.deepEqual((await review('desktop_screenshot', { outputPath: second })).fileImpact.paths, [second]);
  assert.ok(!fs.existsSync(path.join(work, 'new')));
});

for (const name of ['file_copy', 'file_move']) test(name + ' onto the same file does not count a replacement', async () => {
  const input = { from: first, to: './' + first, overwrite: true };
  const facts = await review(name, input);
  const result = await app.toolCall(name, input, { ...ctx, sessionId: ctx.session.id, turnSeq: 5 });
  assert.ok(result.unchanged && result.overwritten === false);
  assert.equal(facts.fileImpact, undefined);
  const upper = first.toUpperCase();
  if (fs.existsSync(path.join(work, upper))) assert.equal((await review(name, { ...input, to: upper })).fileImpact, undefined);
  const items = [input, { from: first, to: second }];
  assert.deepEqual((await review(name, { items, overwrite: true })).fileImpact.paths, [second]);
});

test('incomplete counts never become exact or promise recovery', async () => {
  const input = { paths: [first, 'missing'] }, facts = await review('file_delete', input);
  assert.ok(facts.fileImpact.partial && !facts.canUndo);
  for (const lang of ['zh-CN', 'en-US']) {
    const w = await words({ ...facts, toolName: 'file_delete', tier: 'edit', input }, lang);
    assert.match(w.notes.join(''), /至少 1|at least 1/);
    assert.match(w.notes.join(''), /说不准|which files/i);
    assert.match(w.classic.brief, /说不准|which files/i);
    assert.ok(w.bare && !w.yes.includes('1') && w.lost && !w.classic.complete);
  }
  const unknown = await review('file_delete', { path: 'missing' });
  assert.deepEqual(unknown.fileImpact.paths, []);
  assert.equal(unknown.fileImpact.partial, true);
  assert.deepEqual((await review('file_delete', { paths: ['missing', second] })).fileImpact.paths, [second]);
});

test('a file added or replaced while the question is open stops the entire deletion before the first write', async () => {
  const name = 'file_delete';
  for (const recursive of [true, false]) {
    const folder = recursive ? 'growing' : 'changed', dir = path.join(work, folder);
    fs.mkdirSync(dir);
    const paths = ['one', 'two'].map(file => path.join(folder, file));
    for (const file of paths) fs.writeFileSync(path.join(work, file), 'old');
    const input = recursive ? { path: folder, recursive } : { paths };
    const q = app.callQuestion({ name, ctx, routeOf: () => null, gateNow: () => 'ask', put: async (_, origin) => {
      const { fileImpact } = await origin();
      assert.deepEqual(fileImpact.paths.slice().sort(), paths);
      assert.equal(fileImpact.partial, false);
      fs.writeFileSync(path.join(dir, recursive ? 'three' : 'two'), 'new content');
      return { behavior: 'allow' };
    } });
    const { args, agreed } = await app.askAboutCall(input, q);
    const result = await app.toolCall(name, args, { ...ctx, sessionId: ctx.session.id, turnSeq: 1, agreed });
    assert.equal(result.code, 'workspace_file_changed');
    assert.equal(result.partial, false);
    assert.equal(fs.readFileSync(path.join(dir, 'one'), 'utf8'), 'old');
    assert.equal(fs.readFileSync(path.join(dir, recursive ? 'three' : 'two'), 'utf8'), 'new content');
  }
});

test('a move to a new destination stops if its source outgrows the promised checkpoint during approval', async () => {
  const name = 'file_move', input = { from: 'small.txt', to: 'moved.txt' }, source = path.join(work, input.from);
  fs.writeFileSync(source, '1234');
  const q = app.callQuestion({ name, ctx, routeOf: () => null, gateNow: () => 'ask', put: async (_, origin) => {
    const facts = await origin();
    assert.ok(facts.canUndo && !facts.fileImpact);
    fs.truncateSync(source, 7000000);
    return { behavior: 'allow' };
  } });
  const { args, agreed } = await app.askAboutCall(input, q);
  const result = await app.toolCall(name, args, { ...ctx, sessionId: ctx.session.id, turnSeq: 6, agreed });
  assert.equal(result.code, 'workspace_file_changed', JSON.stringify(result));
  assert.equal(fs.statSync(source).size, 7000000);
  assert.ok(!fs.existsSync(path.join(work, input.to)));
});

for (const recursive of [false, true]) test('short source names match the guarded batch spelling, recursive=' + recursive, async t => {
  const name = 'file_delete', short = 'LONGFO~1', long = recursive ? 'Long Folder Tree' : 'Long Folder';
  const dir = path.join(work, long), file = path.join(dir, 'memo.txt');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, 'original');
  // Simulate an 8.3 alias even on volumes with short names disabled.
  for (const method of ['lstat', 'realpath', 'opendir']) {
    const original = fs.promises[method];
    t.mock.method(fs.promises, method, (p, ...rest) => original(typeof p === 'string' ? p.replace(short, long) : p, ...rest));
  }
  const raw = path.join(short, 'memo.txt'), input = recursive ? { path: short, recursive } : { paths: [raw] };
  const q = app.callQuestion({ name, ctx, routeOf: () => null, gateNow: () => 'ask', put: async (_, origin) => {
    const { fileImpact } = await origin();
    assert.deepEqual(fileImpact, { kind: 'delete', paths: [raw], bytes: 8, partial: false });
    return { behavior: 'allow' };
  } });
  const execute = async ({ args, agreed }) => app.toolCall(name, args, { ...ctx, sessionId: ctx.session.id, turnSeq: 7, agreed });
  const stale = await app.askAboutCall(input, q);
  fs.appendFileSync(file, ' changed');
  assert.equal((await execute(stale)).code, 'workspace_file_changed');
  assert.equal(fs.readFileSync(file, 'utf8'), 'original changed');
  fs.writeFileSync(file, 'original');
  const result = await execute(await app.askAboutCall(input, q));
  assert.ok(result.ok && result.files === 1 && !fs.existsSync(file), JSON.stringify(result));
});

test('a new destination cannot silently become an overwrite during permission wait', async () => {
  const name = 'file_write', input = { path: 'late.txt', content: 'overwrite' };
  const q = app.callQuestion({ name, ctx, routeOf: () => null, gateNow: () => 'ask', put: async (_, origin) => {
    assert.equal((await origin()).fileImpact, undefined);
    fs.writeFileSync(path.join(work, input.path), 'keep');
    return { behavior: 'allow' };
  } });
  const { args, agreed } = await app.askAboutCall(input, q);
  const result = await app.toolCall(name, args, { ...ctx, sessionId: ctx.session.id, turnSeq: 2, agreed });
  assert.equal(result.code, 'workspace_file_changed');
  assert.equal(fs.readFileSync(path.join(work, input.path), 'utf8'), 'keep');
});

test('repeating the same input with an approval cannot replace a changed destination', async () => {
  for (const name of ['file_copy', 'file_move', 'file_edit']) {
    const to = name + '.txt', dest = path.join(work, to);
    fs.writeFileSync(dest, 'x');
    const input = name === 'file_edit' ? { path: to, oldText: 'x', newText: 'y' } : { from: first, to, overwrite: true };
    const q = app.callQuestion({ name, ctx, routeOf: () => null, gateNow: () => 'ask', put: async (_, origin) => {
      assert.deepEqual((await origin()).fileImpact.paths, [to]);
      fs.appendFileSync(dest, ' saved');
      return { behavior: 'allow', updatedInput: Object.fromEntries(Object.entries(input).reverse()) };
    } });
    const { args, agreed } = await app.askAboutCall(input, q);
    const result = await app.toolCall(name, args, { ...ctx, sessionId: ctx.session.id, turnSeq: 4, agreed });
    assert.equal(result.code, 'workspace_file_changed', name);
    assert.equal(fs.readFileSync(dest, 'utf8'), 'x saved');
    assert.equal(fs.readFileSync(path.join(work, first), 'utf8'), '1234');
  }
});

test('stopping during a review cannot publish a late permission or leave it waiting', async () => {
  let stopped = false, sent = false;
  const name = 'file_delete', sessionId = ctx.session.id;
  const q = app.callQuestion({ name, ctx, routeOf: () => null, gateNow: () => 'ask', stopped: () => stopped, put: async (input, origin) => {
    const reviewing = origin();
    stopped = true;
    const answer = app.requestNativePermission(sessionId, name, input, () => { sent = true; }, 5000, 'edit', undefined, await reviewing);
    for (const [id, entry] of app.pendingPermissions) {
      clearTimeout(entry.timer); app.pendingPermissions.delete(id); entry.resolve({ behavior: 'deny' });
    }
    return answer;
  } });
  const { decision } = await app.askAboutCall({ path: first }, q);
  assert.equal(decision.behavior, 'deny');
  assert.equal(sent, false);
});

test('a recursive destination that is a file cannot be counted as an empty folder', async () => {
  fs.mkdirSync(path.join(work, 'empty-source'));
  const facts = await review('file_copy', { from: 'empty-source', to: first, recursive: true, overwrite: true });
  assert.ok(facts.fileImpact?.partial && !facts.canUndo);
});

test('a batch preview never describes the unused top-level move or copy', async () => {
  const input = { from: 'ignore/source', to: 'ignore/dest', items: [{ from: first, to: second }], overwrite: true };
  for (const toolName of ['file_move', 'file_copy']) {
    const w = await words({ toolName, input, ...await review(toolName, input), tier: 'edit' });
    assert.ok(![w.classic.text, w.classic.folder, w.title, ...w.notes].join('').includes('ignore'));
    assert.ok(w.classic.brief.includes(second) && !w.classic.complete);
  }
});

test('a stalled inspection cannot delay a question or change the snapshot afterwards', async context => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  let finish;
  const pending = app.permissionFileReview('file_delete', { path: first }, ctx, check => new Promise(resolve => {
    finish = () => { assert.throws(() => check.record(first, first, fs.statSync(path.join(work, first)), 0)); resolve(true); };
  }));
  context.mock.timers.tick(299);
  const facts = await pending;
  finish();
  assert.deepEqual(facts, { canUndo: false, fileImpact: { kind: 'delete', partial: true, bytes: 0, paths: [] } });
});

// Each file answers 200 ms after the one before, as on a computer with much to do; from `stuck` on none does. The clock is the test's own.
async function slowLook(context, count, stuck = count) {
  let now = 0;
  context.mock.timers.enable({ apis: ['setTimeout'] });
  context.mock.method(performance, 'now', () => now);
  const paths = Array.from({ length: count }, (_, i) => `slow/${i}.pdf`), stat = fs.statSync(path.join(work, first)), turn = () => new Promise(resolve => setImmediate(resolve));
  let next, over = false;
  const pending = app.permissionFileReview('file_delete', { paths }, ctx, async check => {
    for (const [at, file] of paths.entries()) {
      await new Promise(resolve => { next = resolve; });
      check.check(); check.record(path.join(work, file), file, stat, at, path.join(work, file));
    }
    return true;
  }).finally(() => { over = true; });
  for (let i = 0; i < 40 && !over; i++) { now += 200; context.mock.timers.tick(200); await turn(); if (i < stuck) next(); await turn(); await turn(); }
  assert.ok(over, 'the look has an end');
  return { facts: await pending, paths, took: now };
}
test('a slow look that gets on is not cut off: all files are named, and that they can be brought back', async context => {
  const { facts, paths, took } = await slowLook(context, 9);
  assert.equal(took, 1800);
  assert.deepEqual(facts, { canUndo: true, fileImpact: { kind: 'delete', partial: false, bytes: 36, paths } });
});
test('a look without an end keeps the question back for two seconds at most', async context => {
  const { facts, paths, took } = await slowLook(context, 30);
  assert.equal(took, 2000);
  assert.deepEqual(facts, { canUndo: false, fileImpact: { kind: 'delete', partial: true, bytes: 36, paths: paths.slice(0, 9) } });
});
test('a place that stops answering ends the look within half a second, and the files seen until then are named', async context => {
  const { facts, paths, took } = await slowLook(context, 30, 3);
  assert.ok(took <= 600 + 480 + 200, String(took));
  assert.deepEqual(facts.fileImpact, { kind: 'delete', partial: true, bytes: 12, paths: paths.slice(0, 3) });
});
// The product itself asks for eight files at a time: here they answer one after the other, 120 ms apart.
test('eight files that answer one after the other are all named, though the eighth needs longer than a standstill may last', async context => {
  const folder = 'late', paths = Array.from({ length: 8 }, (_, i) => `${folder}/${i}.pdf`), lstat = fs.promises.lstat;
  fs.mkdirSync(path.join(work, folder));
  for (const file of paths) fs.writeFileSync(path.join(work, file), '1234');
  let turn = Promise.resolve();
  context.mock.method(fs.promises, 'lstat', (file, ...more) => {
    if (!/late[\\/]\d\.pdf$/.test(String(file))) return lstat.call(fs.promises, file, ...more);
    const mine = turn = turn.then(() => new Promise(go => setTimeout(go, 120)));
    return mine.then(() => lstat.call(fs.promises, file, ...more));
  });
  const facts = await review('file_delete', { paths });
  assert.deepEqual(facts, { canUndo: true, fileImpact: { kind: 'delete', partial: false, bytes: 32, paths } });
});

test('a replay without review data shows the request, never a count taken from its arguments', async () => {
  const paths = [first, second], input = { paths, count: 99, fileImpact: { kind: 'delete', paths, partial: false } };
  for (const lang of ['en-US', 'zh-CN']) {
    const w = await words({ toolName: 'file_delete', input, tier: 'edit', revertible: true }, lang);
    assert.ok(w.partial && w.bare && w.lost && !w.names.length && !w.classic.complete && w.classic.warning);
    assert.doesNotMatch(w.title + w.yes + w.classic.brief, /2|99/);
    assert.match(w.classic.brief, /说不准|which files/i);
  }
});

test('the classic folder prompt shows the whole checked list separately from the root argument', async () => {
  const input = { path: 'scans', recursive: true }, paths = ['a  b', 'a b', 'c', 'd'].map(p => 'scans/' + p);
  const { appendFileList } = await page.load('permission-files.js');
  for (const lang of ['en-US', 'zh-CN']) {
    const { classic } = await words({ toolName: 'file_delete', input, fileImpact: { kind: 'delete', paths, partial: false } }, lang);
    assert.match(classic.text, /里面|all that is in it/);
    const body = page.document.createElement('div');
    appendFileList(body, classic, (key, { n }) => key + n);
    assert.equal(body.querySelector('summary').textContent, 'look.ask.all4');
    assert.equal(body.querySelector('pre').textContent, paths.join('\n'));
  }
});

test('an unchanged review allows normal execution and does not attach file stamps to the question', async () => {
  const name = 'file_delete', folder = 'confirmed';
  fs.mkdirSync(path.join(work, folder));
  fs.writeFileSync(path.join(work, folder, 'only'), 'a');
  const q = app.callQuestion({ name, ctx, routeOf: () => null, gateNow: () => 'ask', put: async (_, origin) => {
    const facts = await origin();
    assert.ok(!facts.files && !facts.fileImpact.partial && facts.fileImpact.paths.length === 1);
    return { behavior: 'allow' };
  } });
  const { args, agreed } = await app.askAboutCall({ path: folder, recursive: true }, q);
  const result = await app.toolCall(name, args, { ...ctx, sessionId: ctx.session.id, turnSeq: 3, agreed });
  assert.ok(result.ok && result.files === 1 && !fs.existsSync(path.join(work, folder)), JSON.stringify(result));
});

test('outgoing requests list explicit paths only, never infer files from a command or message', async () => {
  const name = 'mail__send_email', input = { attachments: [first, { path: second }], message: '99 files', fileImpact: { paths: ['wrong'] } };
  const facts = app.permissionCardFacts(name, 'exec', input);
  assert.deepEqual(facts.fileImpact.paths, [first, second]);
  const w = await words({ ...facts, toolName: name, tier: 'exec', input }, 'en-US');
  assert.ok(w.bare && !w.classic.complete && w.lost.includes('taken back') && w.notes.join('').includes('2'));
  const command = 'Get-ChildItem | Remove-Item', shell = { command, paths: [first], count: 100 };
  const other = await words({ ...app.permissionCardFacts('powershell_run', 'exec', shell), toolName: 'powershell_run', input: shell });
  assert.ok(other.command === command && other.classic.brief.includes('说不准') && !other.names.length);
});

test('the inner native call is counted without changing the permission of the proxy', async () => {
  const name = 'tool_invoke_edit', input = { name: 'file_delete', arguments: { paths: [second, first] }, paths: ['wrong'] };
  const q = app.callQuestion({ name, ctx, put: (_, origin) => origin(), gateNow: () => 'ask' });
  const facts = await q.ask(input, {});
  assert.deepEqual(facts.fileImpact.paths, [second, first]);
  assert.ok(facts.stillAsks() && !facts.canUndo);
});

test('only destinations of the actual batch are included, including recursive replacements', async () => {
  const batch = { overwrite: true, from: second, to: first, items: [{ from: first, to: second }] };
  for (const name of ['file_copy', 'file_move']) {
    const facts = await review(name, batch);
    assert.deepEqual(facts.fileImpact.paths, [second]);
  }
  const target = path.join(work, 'backup', 'old');
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'b.pdf'), 'old');
  const { fileImpact } = await review('file_copy', { from: 'scans', to: 'backup', recursive: true, overwrite: true });
  assert.deepEqual(fileImpact, { kind: 'overwrite', paths: [path.join('backup', 'old', 'b.pdf')], partial: false, bytes: 3 });
  assert.equal(fs.readFileSync(path.join(target, 'b.pdf'), 'utf8'), 'old');
  assert.ok(!fs.existsSync(path.join(work, 'backup', 'a.pdf')));
});

test('ambiguous batches and unknown download or archive destinations make no recovery promise', async () => {
  for (const [tool, input] of [
    ['file_delete', { paths: [] }], ['file_delete', { path: first, paths: [second] }],
    ['file_delete', { paths: [first, null] }], ['file_move', { items: [{ to: first }], overwrite: true }],
    ['file_edit', { path: 'missing' }], ['http_download', { dest: 'new/' }],
    ['archive_unzip', { destDir: 'scans', overwrite: true }]
  ]) {
    const facts = await review(tool, input);
    assert.ok(!facts.canUndo && facts.fileImpact.partial && !facts.fileImpact.paths.length, tool);
  }
  const overlap = await review('file_delete', { paths: [first, './' + first] });
  assert.ok(!overlap.canUndo && overlap.fileImpact.partial && overlap.fileImpact.paths.length === 1);
  assert.equal((await review('archive_unzip', { list: true, overwrite: true })).fileImpact, undefined);
});

test('a truncated list of attachments is only a lower bound, a shell never inherits file arguments', async () => {
  const toolName = 'mail__send_email', tier = 'exec', input = { attachments: Array.from({ length: 110 }, (_, i) => i + '.pdf') };
  const files = app.permissionCardFacts(toolName, tier, input);
  assert.equal(files.fileImpact.paths.length, 100);
  assert.equal(files.fileImpact.partial, true);
  for (const lang of ['en-US', 'zh-CN']) {
    const w = await words({ ...files, toolName, tier, input }, lang);
    assert.match(w.notes.join(''), /at least 100|至少 100/);
    assert.ok(w.classic.warning === w.lost && !w.classic.complete);
  }
  const shell = { command: 'Send-MailMessage', attachments: [first], file: second };
  const facts = app.permissionCardFacts('powershell_run', tier, shell);
  const w = await words({ toolName: 'powershell_run', tier, input: shell, ...facts });
  assert.ok(w.command === shell.command && !w.names.length && w.notes.join('').includes('说不准'));
  assert.ok(!w.classic.brief.includes(first));
});

test('a connector or CLI names its paths without claiming to have inspected local files', async () => {
  const input = { path: 'unverified', file_path: first };
  const cli = app.permissionCardFacts('Write', 'edit', input);
  assert.deepEqual(cli.fileImpact, { kind: 'named', paths: [first], partial: false });
  const resize = app.permissionCardFacts('remote__image_resize', 'edit', { path: first, output_path: second });
  assert.deepEqual(resize.fileImpact.paths, [second]);
  const toolName = 'remote__delete_directory', facts = app.permissionCardFacts(toolName, 'exec', { path: 'scans' });
  assert.deepEqual(facts.fileImpact, { kind: 'named', paths: ['scans'], partial: false });
  const w = await words({ ...facts, toolName, tier: 'exec', input: { path: 'scans' } });
  assert.ok(w.notes.join('').includes('1 个路径') && w.lost && !w.notes.join('').includes('1 个文件'));
});

test('the list and details close one at a time, returning focus without a decision', async () => {
  const { initI18n } = await page.load('i18n.js');
  await initI18n('zh-CN');
  const { createAskSeats } = await page.load('ask-seats.js');
  page.fromIndex();
  const doc = page.document, paths = Array.from({ length: 8 }, (_, i) => 'scans/' + i + '.pdf');
  doc.documentElement.setAttribute('data-shell-mode', 'classic');
  doc.documentElement.setAttribute('data-look', 'next');
  const payload = { toolName: 'file_delete', tier: 'edit', input: { paths }, fileImpact: { kind: 'delete', paths, partial: false, bytes: 8 } };
  const item = { id: 'count', sessionId: 's', type: 'permission', payload };
  const state = { currentSession: { id: 's' }, sessions: [], config: {} };
  const seats = createAskSeats({
    state, queue: () => ({ redraw: () => seats.paint([item]) }),
    describe: () => ({}), toolName: name => name, title: () => '', column: () => '', folder: () => '', canAlways: () => false,
    decide: () => assert.fail('unexpected decision'), attending: () => false, drafts: new Map()
  });
  seats.paint([item]);
  const find = key => doc.querySelector('.look-asked [data-focus="' + key + '"]');
  const escape = () => doc.activeElement.dispatchEvent(new page.Event('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(doc.querySelectorAll('.look-names [role="listitem"]').length, 6);
  find('all').focus(); find('all').click();
  assert.equal(find('names').children.length, 8);
  assert.equal(find('names').firstChild.getAttribute('aria-label'), paths[0]);
  assert.equal(find('all').getAttribute('aria-expanded'), 'true');
  find('raw').focus(); find('raw').click(); escape();
  assert.ok(!doc.querySelector('.is-raw') && find('names') && doc.activeElement === find('raw'));
  find('names').focus(); escape();
  assert.ok(!find('names') && doc.activeElement === find('all'));
  const files = Array.from({ length: 100 }, (_, i) => 'other/' + i + '.pdf');
  const other = { ...item, id: 'batch', sessionId: 'other', payload: { ...payload, input: { paths: files }, fileImpact: { ...payload.fileImpact, paths: files } } };
  const switchTo = id => { state.currentSession = { id }; seats.paint([item, other]); };
  switchTo('other');
  find('all').click();
  assert.equal(find('names').children.length, 100);
  find('names').scrollTop = 300;
  find('names').dispatchEvent(new page.Event('scroll'));
  switchTo('s');
  assert.ok(!find('names') && find('all').getAttribute('aria-expanded') === 'false');
  switchTo('other');
  assert.equal(find('names').scrollTop, 300);
  assert.equal(find('names').lastChild.title, files.at(-1));
  find('names').focus();
  const messages = doc.getElementById('messages');
  messages.append(doc.createElement('p'));
  seats.paint([item, other]);
  assert.ok(messages.lastElementChild.contains(find('names')) && doc.activeElement === find('names'));
  assert.equal(find('names').scrollTop, 300);
  seats.paint([]);
});

test('a hundred long names fit narrow rows, retain their extensions and grow back on resize', async () => {
  const { createAskCard } = await page.load('ask-card.js');
  const cards = createAskCard({}), box = page.document.createElement('div');
  const rows = Array.from({ length: 100 }, (_, i) => {
    const row = page.document.createElement('span');
    row.className = 'look-cut';
    row.textContent = row.dataset.name = 'A' + '很长的文件名'.repeat(30) + i + '.pdf';
    row.clientWidth = 100;
    Object.defineProperty(row, 'scrollWidth', { get: () => [...row.textContent].length * 10 });
    box.append(row);
    return row;
  });
  cards.cut(box);
  for (const row of rows) {
    assert.ok(row.scrollWidth <= 100 && row.textContent.startsWith('A…') && row.textContent.endsWith('.pdf'));
    row.clientWidth = 2000;
  }
  cards.cut(box);
  assert.ok(rows.every(row => row.textContent === row.dataset.name));
});
