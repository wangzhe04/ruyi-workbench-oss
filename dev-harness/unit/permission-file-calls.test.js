'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { EventEmitter } = require('node:events'), { Readable } = require('node:stream');
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-file-calls-')));
const work = path.join(root, 'work'), data = path.join(root, 'data');
fs.mkdirSync(work);
fs.mkdirSync(data);
Object.assign(process.env, { HOME: root, USERPROFILE: root, APPDATA: root, LOCALAPPDATA: root, RUYI_HOME: data, WIN_CLAUDE_WORKBENCH_HOME: data });
const app = require('../lib/server-internals').loadServerInternals(['defaultConfig', 'SecondFolder', 'callQuestion', 'toolCall',
  'InternalMcpRelay', 'activeChildren', 'turnSettlers', 'pendingPermissions', 'pendingInterventionItem', 'journalReadIndex', 'flushWorkbenchLogs']);
after(async () => { await app.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); });
const session = { id: 'sess_filecalls00001', cwd: work, turnSeq: 1 };
const ctx = { session, sessionId: session.id, turnSeq: 1, workingDir: work, config: { ...app.defaultConfig(), permissionMode: 'default', defaultWorkspace: work } };
async function review(name, input, scope = ctx) {
  const agreed = {}, question = app.callQuestion({ name, ctx: scope, put: (_, origin) => origin(), gateNow: () => 'ask' });
  const facts = await question.ask(input, {}, agreed);
  return { facts, run: () => app.toolCall(name, input, { ...scope, agreed }) };
}

// Two in-memory RPCs share the same CLI turn. A stricter turn asks during the call itself.
function cli(t, stricter, answer, permissionMode = 'default') {
  const relay = app.InternalMcpRelay, owner = {}, child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
  const reg = { session, child, kind: 'claude', state: 'running', executionOwner: owner, permissionMode,
    permissionModeAtSpawn: stricter ? 'bypass' : permissionMode, onEvent(event) {
      if (event.type !== 'permission_request') return;
      setImmediate(() => {
        const entry = app.pendingPermissions.get(event.requestId);
        clearTimeout(entry.timer);
        const decision = answer(event, entry);
        app.pendingPermissions.delete(event.requestId);
        entry.resolve(decision);
      });
    } };
  app.turnSettlers.set(session.id, owner);
  app.activeChildren.set(session.id, reg);
  const grant = relay.create({ session, executionOwner: owner, config: ctx.config });
  relay.bind(grant, reg, owner);
  t.after(() => { relay.revoke(grant, reg); app.turnSettlers.delete(session.id); app.activeChildren.delete(session.id); });
  return async (name, input) => {
    const msg = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } };
    const req = Readable.from([Buffer.from(JSON.stringify(msg))]);
    req.method = 'POST';
    req.headers = { 'x-ruyi-internal-mcp-cap': grant.definition.env.RUYI_INTERNAL_MCP_CAP };
    const res = Object.assign(new EventEmitter(), { writeHead() {}, write(line) { this.frame = JSON.parse(line); }, end() {} });
    await relay.handle(req, res, '/api/mcp/internal/request');
    assert.ok(res.frame?.result, JSON.stringify(res.frame));
    return JSON.parse(res.frame.result.content[0].text);
  };
}

for (const stricter of [false, true]) test('CLI file review ' + (stricter ? 'during the call' : 'before the call'), async t => {
  const input = { path: stricter ? 'during.txt' : 'before.txt', content: 'replacement' }, file = path.join(work, input.path);
  fs.writeFileSync(file, 'old');
  let shown, pending;
  const rpc = cli(t, stricter, (event, entry) => {
    shown = event;
    pending = entry.fileImpact;
    fs.writeFileSync(file, 'revised');
    return { behavior: 'allow' };
  });
  if (!stricter) {
    const answer = await rpc('permission_prompt', { tool_name: 'mcp__ruyi__file_write', input });
    assert.deepEqual(answer, { behavior: 'allow', updatedInput: input });
  }
  const result = await rpc('file_write', { content: input.content, path: input.path });
  assert.deepEqual(shown?.fileImpact, { kind: 'overwrite', paths: [input.path], bytes: 3, partial: false });
  assert.deepEqual(pending, shown.fileImpact);
  assert.equal(shown.revertible, true);
  assert.equal(result.code, 'workspace_file_changed');
  assert.equal(fs.readFileSync(file, 'utf8'), 'revised');
  if (!stricter) assert.equal((await rpc('file_write', input)).ok, true);
});

for (const name of ['file_write', 'file_edit', 'file_copy']) test('CLI ' + name + ' keeps the version check but cannot promise undo through hard links', async t => {
  const dest = name + '-linked.txt', file = path.join(work, dest), alias = file + '.alias';
  fs.writeFileSync(file, 'old');
  fs.linkSync(file, alias);
  const input = name === 'file_write' ? { path: dest, content: 'new' } : name === 'file_edit' ? { path: dest, oldText: 'old', newText: 'new' }
    : { from: dest + '.source', to: dest, overwrite: true };
  if (input.from) fs.writeFileSync(path.join(work, input.from), 'new');
  let shown;
  const rpc = cli(t, false, event => { shown = event; return { behavior: 'allow' }; });
  await rpc('permission_prompt', { tool_name: 'mcp__ruyi__' + name, input });
  assert.equal(shown.revertible, false);
  assert.deepEqual(shown.fileImpact, { kind: 'overwrite', paths: [dest], bytes: 3, partial: true });
  fs.writeFileSync(alias, 'revised');
  assert.equal((await rpc(name, input)).code, 'workspace_file_changed');
  assert.equal(fs.readFileSync(file, 'utf8'), 'revised');
});

test('CLI questions show the native folder contents for direct and wrapped calls', async t => {
  const dir = path.join(work, 'records'), file = path.join(dir, 'a.txt'), input = { path: dir, recursive: true };
  fs.mkdirSync(dir);
  fs.writeFileSync(file, 'old');
  const shown = [], rpc = cli(t, false, event => { shown.push(event); return { behavior: 'allow' }; });
  const wrapped = { name: 'file_delete', arguments: input };
  await rpc('permission_prompt', { tool_name: 'mcp__ruyi__tool_invoke_edit', input: wrapped });
  await rpc('permission_prompt', { tool_name: 'mcp__ruyi__file_delete', input });
  assert.equal(shown.length, 2);
  for (const event of shown) {
    assert.deepEqual(event.displayTarget, { name: 'file_delete', input });
    assert.deepEqual(event.fileImpact, { kind: 'delete', paths: [file], bytes: 3, partial: false });
    assert.equal(event.revertible, false);
  }
  fs.writeFileSync(file, 'revised');
  assert.equal((await rpc('file_delete', input)).code, 'workspace_file_changed');
});

test('pending CLI moves keep both filenames after reload', async t => {
  const input = { from: 'report.txt', to: 'final.txt' };
  fs.writeFileSync(path.join(work, input.from), 'old');
  let pending, live;
  const rpc = cli(t, false, event => {
    live = event;
    pending = app.pendingInterventionItem({ sessionId: session.id }, { ...event, id: event.requestId, type: 'permission' });
    return { behavior: 'deny' };
  });
  await rpc('permission_prompt', { tool_name: 'mcp__ruyi__file_move', input });
  assert.deepEqual(live.displayTarget, { name: 'file_move', input });
  assert.equal(pending.revertible, true);
  assert.deepEqual(pending.displayTarget, live.displayTarget);
});

test('each CLI approval belongs to one matching call, in answer order', async t => {
  const input = { path: 'draft.txt', content: 'final' }, file = path.join(work, input.path);
  const rpc = cli(t, false, () => ({ behavior: 'allow' }));
  const ask = () => rpc('permission_prompt', { tool_name: 'mcp__ruyi__file_write', input });
  fs.writeFileSync(file, 'first');
  await ask();
  fs.writeFileSync(file, 'second');
  await ask();
  assert.equal((await rpc('file_write', { ...input, path: 'another.txt' })).ok, true);
  assert.equal((await rpc('file_write', input)).code, 'workspace_file_changed');
  assert.equal((await rpc('file_write', input)).ok, true);
  assert.equal(fs.readFileSync(file, 'utf8'), 'final');
});

test('a CLI write allowed by mode has no file question or review', async t => {
  const input = { path: 'automatic.txt', content: 'saved' }, file = path.join(work, input.path);
  const rpc = cli(t, false, () => assert.fail('unexpected question'), 'auto');
  const answer = await rpc('permission_prompt', { tool_name: 'mcp__ruyi__file_write', input });
  assert.equal(answer.behavior, 'allow');
  fs.writeFileSync(file, 'first');
  assert.equal((await rpc('file_write', input)).ok, true);
});

function fileLink(t, kind, relative = false) {
  const dir = path.join(work, 'move-' + kind);
  fs.mkdirSync(dir);
  const target = path.join(dir, 'source.txt'), from = path.join(dir, 'link.txt'), to = path.join(dir, 'moved.txt');
  fs.writeFileSync(target, 'source');
  let real = true;
  const pointsTo = relative ? path.basename(target) : target;
  try { fs.symlinkSync(pointsTo, from, 'file'); }
  catch (error) {
    if (error.code !== 'EPERM') throw error;
    real = false;
    t.diagnostic('File links unavailable. Using distinct link metadata for the review and comparison.');
    fs.copyFileSync(target, from);
    const { lstat, realpath, readlink, stat } = fs.promises, id = fs.statSync(from, { bigint: true }).ino;
    t.mock.method(fs.promises, 'realpath', file => realpath(file === from && fs.existsSync(from) ? target : file));
    t.mock.method(fs.promises, 'stat', (file, options) => stat(file === from && fs.existsSync(from) ? target : file, options));
    t.mock.method(fs.promises, 'readlink', async file => file === from ? pointsTo : readlink(file));
    t.mock.method(fs.promises, 'lstat', async (file, options) => {
      const st = await lstat(file, options);
      if (options?.bigint ? st.ino === id : st.ino === Number(id)) {
        Object.assign(st, { size: options?.bigint ? 80n : 80, isSymbolicLink: () => true, isFile: () => false });
      }
      return st;
    });
  }
  return { from, target, to, real };
}

test('a reviewed link cannot replace its own target', async t => {
  const { from, target, real } = fileLink(t, 'self');
  const { run } = await review('file_move', { from, to: target, overwrite: true });
  const result = await run();
  assert.equal(result.code, 'symlink_refused', JSON.stringify(result));
  assert.equal(result.ok, false);
  assert.ok(!result.partial);
  assert.equal(fs.readFileSync(target, 'utf8'), 'source');
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
  if (real) assert.equal(fs.lstatSync(from).isSymbolicLink(), true);
});

test('an automatic move cannot replace a link target either', async t => {
  const { from, target } = fileLink(t, 'automatic');
  const result = await app.toolCall('file_move', { from, to: target, overwrite: true }, ctx);
  assert.equal(result.code, 'symlink_refused', JSON.stringify(result));
  assert.equal(fs.readFileSync(target, 'utf8'), 'source');
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
});

const onLink = (name, from, to) => name === 'file_move' || name === 'file_copy' ? { from: to, to: from, overwrite: true }
  : name === 'file_edit' ? { path: from, oldText: 'source', newText: 'new' } : { path: from, content: 'new' };

for (const name of ['file_copy', 'file_write', 'file_edit']) test(name + ' writes through a link, as it always did', async t => {
  const { from, to, target, real } = fileLink(t, name);
  fs.writeFileSync(to, 'new');
  const { run } = await review(name, onLink(name, from, to));
  const result = await run();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(fs.readFileSync(real ? target : from, 'utf8'), 'new');   // the stand-in is a file of its own: the system follows only a real link
  if (real) assert.equal(fs.lstatSync(from).isSymbolicLink(), true);
});

test('a file that became a link after the yes is not written', async t => {
  const file = path.join(work, 'later-link.txt'), other = path.join(work, 'later-target.txt');
  fs.writeFileSync(file, 'shown'); fs.writeFileSync(other, 'not shown');
  const { run } = await review('file_write', { path: file, content: 'new' });
  const { lstat, realpath, stat } = fs.promises;
  t.mock.method(fs.promises, 'realpath', name => realpath(name === file ? other : name));
  t.mock.method(fs.promises, 'stat', (name, options) => stat(name === file ? other : name, options));
  t.mock.method(fs.promises, 'lstat', async (name, options) => {
    const st = await lstat(name, options);
    return name === file ? Object.assign(st, { size: options?.bigint ? 80n : 80, isSymbolicLink: () => true, isFile: () => false }) : st;
  });
  assert.equal((await run()).code, 'workspace_file_changed');
  assert.equal(fs.readFileSync(other, 'utf8'), 'not shown');
});

for (const name of ['file_move', 'file_delete']) test(name + ' refuses a link destination', async t => {
  const { from, to, target } = fileLink(t, name);
  fs.writeFileSync(to, 'new');
  const { run } = await review(name, onLink(name, from, to));
  assert.equal((await run()).code, 'symlink_refused');
  assert.equal(fs.readFileSync(to, 'utf8'), 'new');
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
  assert.equal(fs.readFileSync(target, 'utf8'), 'source');
});

test('a copy of a link has the content of its target', async t => {
  const { from, to } = fileLink(t, 'copy-source');
  const { run } = await review('file_copy', { from, to });
  assert.equal((await run()).ok, true);
  assert.equal(fs.readFileSync(to, 'utf8'), 'source');
});

test('a link move cannot create a missing destination folder', async t => {
  const { from, to } = fileLink(t, 'missing');
  const { run } = await review('file_move', { from, to: path.join(to, 'new.txt') });
  assert.equal((await run()).code, 'symlink_refused');
  assert.equal(fs.existsSync(to), false);
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
});

for (const kind of ['absolute', 'relative', 'volume']) test('moving a link to another folder, ' + kind, async t => {
  const { from, target, real } = fileLink(t, kind, kind === 'relative');
  const dir = path.join(path.dirname(from), 'other'), to = path.join(dir, 'source.txt');
  fs.mkdirSync(dir);
  const { run } = await review('file_move', { from, to });
  const { stat } = fs.promises;
  if (kind === 'volume') t.mock.method(fs.promises, 'stat', async (file, options) => {
    const st = await stat(file, options);
    if (file === dir && !options?.bigint) st.dev++;
    return st;
  });
  const rename = t.mock.method(fs.promises, 'rename');
  const result = await run();
  if (kind === 'absolute') {
    assert.ok(result.ok, JSON.stringify(result));
    if (real) assert.equal(fs.readlinkSync(to), target);
    assert.equal(fs.readFileSync(to, 'utf8'), 'source');
  } else {
    assert.equal(result.code, 'symlink_refused');
    assert.ok(!rename.mock.calls.some(c => c.arguments[0] === from));
    assert.equal(fs.existsSync(to), false);
    assert.equal(fs.readFileSync(from, 'utf8'), 'source');
  }
});

test('a link rename stops if a file arrives during checkpointing', async t => {
  const { from, to } = fileLink(t, 'arrival');
  const { run } = await review('file_move', { from, to });
  const { readFile } = fs.promises;
  t.mock.method(fs.promises, 'readFile', async (file, ...args) => {
    if (file === from) fs.writeFileSync(to, 'arrival');
    return readFile(file, ...args);
  });
  assert.equal((await run()).code, 'workspace_file_changed');
  assert.equal(fs.readFileSync(to, 'utf8'), 'arrival');
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
});

test('a link move cannot replace a save at the destination operation', async t => {
  const { from, to } = fileLink(t, 'last-save');
  const { run } = await review('file_move', { from, to, overwrite: false });
  for (const method of ['rename', 'link']) {
    const original = fs.promises[method];
    t.mock.method(fs.promises, method, async (source, dest) => {
      if (source === from && dest === to) fs.writeFileSync(to, 'freshly saved', { flag: 'wx' });
      return original(source, dest);
    });
  }
  const result = await run();
  assert.equal(fs.readFileSync(to, 'utf8'), 'freshly saved');
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
  assert.ok(!(await app.journalReadIndex(session.id)).some(row => row.path === from || row.path === to));
});

test('a link move keeps the original name if the new name has already changed', async t => {
  const { from, to, real } = fileLink(t, 'save-after-link');
  const { run } = await review('file_move', { from, to });
  const { link } = fs.promises;
  t.mock.method(fs.promises, 'link', async (source, dest) => {
    await link(source, dest);
    if (source === from && dest === to) {
      fs.renameSync(to, to + '.previous');
      fs.writeFileSync(to, 'freshly saved', { flag: 'wx' });
    }
  });
  const result = await run();
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(to, 'utf8'), 'freshly saved');
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
  if (real) assert.ok(fs.lstatSync(from).isSymbolicLink());
});

test('a reviewed link cannot overwrite a regular file or leave move checkpoints', async t => {
  const { from, to, real } = fileLink(t, 'existing');
  fs.writeFileSync(to, 'old');
  const { run } = await review('file_move', { from, to, overwrite: true });
  const result = await run();
  assert.equal(result.code, 'symlink_refused', JSON.stringify(result));
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(to, 'utf8'), 'old');
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
  if (real) assert.ok(fs.lstatSync(from).isSymbolicLink());
  assert.ok(!(await app.journalReadIndex(session.id)).some(row => row.path === from || row.path === to));
});

for (const code of ['EXDEV', 'ENOTSUP']) for (const overwrite of [false, true]) test('a link move has no fallback on ' + code + ', overwrite=' + overwrite, async t => {
  const { from, to, real } = fileLink(t, code + overwrite);
  const { run } = await review('file_move', { from, to, overwrite });
  const { link } = fs.promises;
  let attempted = false;
  t.mock.method(fs.promises, 'link', async (source, dest) => {
    if (source !== from || dest !== to) return link(source, dest);
    attempted = true;
    throw Object.assign(Error(code), { code });
  });
  const result = await run();
  assert.ok(attempted);
  assert.equal(result.code, 'symlink_refused');
  assert.equal(result.ok, false);
  assert.ok(!result.partial, JSON.stringify(result));
  assert.equal(fs.readFileSync(from, 'utf8'), 'source');
  if (real) assert.equal(fs.lstatSync(from).isSymbolicLink(), true);
  assert.equal(fs.existsSync(to), false);
});

for (const name of ['file_delete', 'file_edit']) test(name + ' preserves a save between review verification and stat', async t => {
  const file = path.join(work, name + '-save.txt');
  fs.writeFileSync(file, 'old');
  const { run } = await review(name, name === 'file_edit' ? { path: file, oldText: 'old', newText: 'changed' } : { path: file });
  const { lstat } = fs.promises;
  let saved = false;
  t.mock.method(fs.promises, 'lstat', async (p, options) => {
    const st = await lstat(p, options);
    if (!saved && p === file && !options?.bigint) {
      saved = true;
      fs.appendFileSync(file, ' revised');
    }
    return st;
  });
  const result = await run();
  assert.ok(saved);
  assert.equal(result.code, 'workspace_file_changed', JSON.stringify(result));
  assert.equal(fs.readFileSync(file, 'utf8'), 'old revised');
});

for (const overwrite of [false, true]) test('a reviewed file link keeps its identity on move, overwrite=' + overwrite, async t => {
  const { from, to, real } = fileLink(t, overwrite);
  const before = fs.lstatSync(from, { bigint: true });
  const { run } = await review('file_move', { from, to, overwrite });
  const rename = t.mock.method(fs.promises, 'rename'), link = t.mock.method(fs.promises, 'link');
  const result = await run();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(link.mock.calls.filter(c => c.arguments[0] === from).map(c => c.arguments), [[from, to]]);
  assert.ok(!rename.mock.calls.some(c => c.arguments[1] === to));
  assert.equal(fs.lstatSync(to, { bigint: true }).ino, before.ino);
  if (real) assert.equal(fs.lstatSync(to).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(to, 'utf8'), 'source');
  assert.equal(fs.existsSync(from), false);
});

for (const name of ['archive_zip', 'file_write', 'file_copy', 'file_move']) test(name + ' needs the same empty destination after review', async () => {
  const source = path.join(work, 'in.txt'), dest = path.join(work, name + '.txt'), other = path.join(work, 'other.txt');
  fs.writeFileSync(source, 'input');
  const input = name === 'archive_zip' ? { paths: [source], dest } : name === 'file_write' ? { path: dest, content: 'text' } : { from: source, to: dest, overwrite: true };
  const { run } = await review(name, input);
  fs.symlinkSync(other, dest, process.platform === 'win32' ? 'junction' : 'file');
  assert.equal((await run()).code, 'workspace_file_changed');
  assert.equal(fs.existsSync(other), false);
});

for (const second of [true, false]) test('file review in ' + (second ? 'the second folder' : 'an allowed outside folder'), async t => {
  const dir = path.join(root, second ? 'second' : 'outside'), folder = path.join(dir, 'reports'), file = path.join(folder, 'report.json');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, 'old');
  if (second) await app.SecondFolder.add(session.id, dir);
  const scope = { ...ctx, config: { ...ctx.config, allowOutsideWorkspace: !second } };
  // Keep the review clock still during folder reads. permission-files.test.js covers the deadline.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => 0);
  const { facts, run } = await review('file_delete', { path: folder, recursive: true }, scope);
  assert.deepEqual(facts.fileImpact, { kind: 'delete', paths: [file], bytes: 3, partial: false });
  const report = await review('acceptance_report', { path: file, title: 'Report', checks: [{ label: 'A', status: 'pass' }] }, scope);
  const shot = await review('desktop_screenshot', { outputPath: file }, scope);
  const source = path.join(work, path.basename(dir));
  fs.mkdirSync(source);
  fs.writeFileSync(path.join(source, 'report.json'), 'new');
  const tree = { from: source, to: folder, recursive: true, overwrite: true };
  const move = await review('file_move', tree, scope), copy = await review('file_copy', tree, scope);
  t.mock.reset();
  t.mock.timers.reset();
  for (const check of [report, shot, move, copy]) assert.deepEqual(check.facts.fileImpact, { kind: 'overwrite', paths: [file], bytes: 3, partial: false });
  fs.writeFileSync(file, 'revised');
  for (const execute of [run, report.run, move.run, copy.run]) assert.equal((await execute()).code, 'workspace_file_changed');
  assert.equal(fs.readFileSync(file, 'utf8'), 'revised');
});
