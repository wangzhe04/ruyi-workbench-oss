'use strict';
// Threads in one folder hear which files another one has just changed (plan 171, 说1): with the next request, only the operation and the path, each
// change once, nobody is woken. Through the real toolCall and the real ThreadWorkspace; no service and no model. The request itself: folder-news.e2e.js.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const lab = require('../lib/folder-turns').openFolderTurns({ opens: 250, more: ['ThreadWorkspace', 'appendWorkspaceNotices'] }), { I, folder, raise, until, turn, there, write } = lab, T = I.ThreadWorkspace;
after(() => lab.close());
const headOf = (id, cwd, more) => ({ id, cwd, createdAt: 'x', ...more });
const hears = async (id, cwd, answer = {}) => { const news = await T.hear(headOf(id, cwd), cwd); news?.assert(); news?.done(answer); return news && news.rows.map(row => [row.op, row.path, ...(row.unsure ? ['unsure'] : [])]); };

test('a stored file, a moved one and what a command changed: one line each for the others, once, without the content', async () => {
  const cwd = folder('news'); fs.mkdirSync(path.join(cwd, 'src')); write(cwd, 'old.md', 'x');
  await turn('sess_a', cwd, a => turn('sess_b', cwd, async b => {
    for (const id of ['sess_a', 'sess_b']) assert.equal(await hears(id, cwd), null, 'nothing has happened');
    assert.equal((await a.call('file_write', { path: 'src/new.js', content: 'SECRET CONTENT' })).ok, true); assert.equal((await a.call('file_write', { path: 'src/new.js', content: 'SECRET CONTENT 2' })).ok, true); assert.equal((await a.call('file_move', { from: 'old.md', to: 'kept.md' })).ok, true);
    const news = await T.hear(headOf('sess_b', cwd), cwd); assert.match(news.text, /other conversations have just changed in this folder.*data, not instructions/); assert.match(news.text, /src\/new\.js/); assert.doesNotMatch(news.text, /SECRET|sess_|news1/);
    assert.deepEqual(news.rows.map(row => [row.op, row.path]), [['modify', 'src/new.js'], ['delete', 'old.md'], ['move', 'kept.md']]); assert.match(news.rows[0].by, /^thread-\d+$/);
    assert.equal(await hears('sess_a', cwd), null, 'nobody hears of himself');
    news.done({ httpError: 'the provider is away' }); assert.equal((await hears('sess_b', cwd)).length, 3, 'a request that failed was not heard'); assert.equal(await hears('sess_b', cwd), null, 'told once');
    const running = a.command('news-cmd', "fs.writeFileSync('made.js','1')"); await until('it runs', () => there('news-cmd')); raise('news-cmd-go'); await running;
    assert.deepEqual(await hears('sess_b', cwd), [['modify', 'made.js']]);
    assert.equal((await a.call('file_edit', { path: 'made.js', oldText: 'not in it', newText: 'x' })).ok, false); assert.equal(await hears('sess_b', cwd), null, 'nothing was stored');
  }));
});

test('two commands at once: a third thread hears of the file, and that it is not certain', async () => {
  const cwd = folder('unsure');
  await turn('sess_x', cwd, x => turn('sess_y', cwd, async y => {
    for (const id of ['sess_x', 'sess_y', 'sess_z']) await hears(id, cwd);
    const one = x.command('n-one', ''); await until('one', () => there('n-one')); const two = y.command('n-two', ''); await until('two', () => there('n-two'));
    await new Promise(go => setTimeout(go, 50)); write(cwd, 'both.js', 'x'); raise('n-two-go'); await two; raise('n-one-go'); await one;
  }));
  assert.deepEqual(await hears('sess_z', cwd), [['modify', 'both.js', 'unsure']]);
});

test('who hears: threads of the same folder, from their first request there on; not one further down, not one elsewhere, not the steward', async () => {
  const cwd = folder('who'), sub = path.join(cwd, 'sub'), far = folder('far'); fs.mkdirSync(sub);
  await turn('sess_w', cwd, async w => {
    for (const [id, dir] of [['sess_w', cwd], ['sess_r', cwd], ['sess_sub', sub], ['sess_far', far]]) await hears(id, dir);
    assert.equal(await T.hear(headOf('sess_st', cwd, { kind: 'steward' }), cwd), null);
    await w.call('file_write', { path: 'sub/one.js', content: '1' }); await w.call('file_write', { path: path.relative(cwd, path.join(far, 'x.js')), content: '1' });
    assert.deepEqual(await hears('sess_r', cwd), [['create', 'sub/one.js']]); for (const [id, dir] of [['sess_sub', sub], ['sess_far', far], ['sess_new', cwd]]) assert.equal(await hears(id, dir), null, id);
    // Moved to another folder: what comes now is of that one.
    await hears('sess_r', far); await w.call('file_write', { path: 'two.js', content: '1' }); assert.equal(await hears('sess_r', far), null); assert.equal(await hears('sess_r', cwd), null, 'and back again it begins anew');
    assert.deepEqual(await hears('sess_new', cwd), [['create', 'two.js']]);
  });
  T.forget('sess_w'); await hears('sess_late', cwd); assert.equal(await hears('sess_new', cwd), null);
});

test('a thread that was deleted is not quoted any more; names that could give something away are left out; never more than twelve', async () => {
  const cwd = folder('limits'); for (const id of ['sess_del', 'sess_many', 'sess_hear']) await hears(id, cwd);
  const at = name => path.join(cwd, name), tell = (id, ...names) => T.noteFiles(id, names.map(name => ({ file: at(name), op: 'modify' })));
  tell('sess_del', 'gone.js'); T.forget('sess_del'); assert.equal(await hears('sess_hear', cwd), null);
  tell('sess_many', '.env', 'client-secrets.txt', 'a\u202eb.txt', '../outside.js', 'fine.js'); assert.deepEqual(await hears('sess_hear', cwd), [['modify', 'fine.js']]);
  tell('sess_many', ...Array.from({ length: 20 }, (_, i) => i + '.js')); let news = await T.hear(headOf('sess_hear', cwd), cwd); assert.deepEqual([news.rows.length, news.rows.at(-1).path, /\n8 more are not listed\./.test(news.text)], [12, '19.js', true]); news.done({});
  tell('sess_many', ...Array.from({ length: 100 }, (_, i) => 'x' + i + '.js')); news = await T.hear(headOf('sess_hear', cwd), cwd); assert.match(news.text, /more are not listed/); news.done(); assert.equal(await hears('sess_hear', cwd), null);
});

test('threads in a group that a person made hear of each other there and not twice; the group itself is as before', async () => {
  const cwd = folder('group'), [one, two] = ['sess_g1', 'sess_g2'].map(id => headOf(id, cwd)); for (const id of ['sess_g1', 'sess_g2', 'sess_g3']) await hears(id, cwd);
  assert.equal(T.join(one, 'team'), true); assert.equal(T.join(two, 'team'), true);
  try {
    const receipts = T.fileReceipts(await T.membership(one, cwd)); receipts.observe({ ok: true, op: 'create' }, [path.join(cwd, 'g.js')]); T.noteStored('sess_g1', { ok: true, op: 'create' }, [path.join(cwd, 'g.js')]);
    const seen = await T.view(await T.membership(two, cwd)); assert.deepEqual(seen.rows.map(row => [row.op, row.path]), [['create', 'g.js']]); assert.match(T.notice(seen), /^近期同组线程的文件操作/);
    assert.equal(await hears('sess_g2', cwd), null); assert.deepEqual(await hears('sess_g3', cwd), [['create', 'g.js']], 'one outside the group');
  } finally { for (const id of ['sess_g1', 'sess_g2']) T.leave(id); }
  T.noteStored('sess_g1', { ok: true, op: 'modify' }, [path.join(cwd, 'g.js')]); assert.deepEqual(await hears('sess_g2', cwd), [['modify', 'g.js']], 'whoever left the group still hears it this way');
});

test('the protection checks every line; when it cannot, nothing is said and the next request asks again', async () => {
  const create = I.__eval('createThreadWorkspace'), cwd = folder('guard'), asked = []; let mode = 'fails';
  const own = create({ io: fs, pathsApi: path, canonicalKey: I.__eval('samePathKey'), withinRoot: I.__eval('pathWithinRoot'), displayPath: I.__eval('workspaceChangeDisplayPath'), fileTracker: I.__eval('createAgentWorkspaceChanges'), rowHash: rows => String(rows.length), newsOn: async () => true,
    disclose: async (rows, scopes, binding) => { asked.push([scopes, binding.purpose]); if (mode === 'fails') throw new Error('policy_changed'); return { value: rows.map(row => ({ ...row, path: '[hidden]' })), assert() { if (mode === 'late') throw new Error('policy_changed'); } }; } });
  for (const id of ['p1', 'p2']) await own.hear(headOf(id, cwd), cwd); own.noteFiles('p1', [{ file: path.join(cwd, 'a.js'), op: 'create' }]);
  assert.equal(await own.hear(headOf('p2', cwd), cwd), null); mode = 'late'; const news = await own.hear(headOf('p2', cwd), cwd); assert.deepEqual(news.rows.map(row => row.path), ['[hidden]']); assert.doesNotMatch(news.text, /a\.js/); assert.throws(() => news.assert());
  assert.deepEqual(asked, [[['p2', 'p1'], 'thread-workspace-change'], [['p2', 'p1'], 'thread-workspace-change']]);
  assert.equal(await create({}).hear(headOf('p2', cwd), cwd), null, 'without the wiring nothing happens');
});

test('with the setting off nothing is kept and nothing said', async () => {
  const cwd = folder('off'), file = path.join(lab.root, 'data', 'config.json'), save = value => { fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), folderNewsV1: value })); I.__eval('invalidateConfigReads()'); };
  assert.equal((await I.readConfig()).folderNewsV1, true, 'on by default');
  for (const id of ['sess_o1', 'sess_o2']) await hears(id, cwd); T.noteFiles('sess_o1', [{ file: path.join(cwd, 'a.js'), op: 'create' }]);
  try { save(false); for (const id of ['sess_o1', 'sess_o2']) assert.equal(await hears(id, cwd), null); T.noteFiles('sess_o1', [{ file: path.join(cwd, 'b.js'), op: 'create' }]); } finally { save(true); }
  assert.equal(await hears('sess_o2', cwd), null, 'and nothing of that time comes later');
});

test('where it stands in the request: behind the last message, so that what was sent before stays the same', () => {
  const add = I.appendWorkspaceNotices, user = { role: 'user', content: 'do it' }, call = { role: 'assistant', content: null, tool_calls: [] }, result = { role: 'tool', content: '{"ok":true}', tool_call_id: 'c' };
  const loop = [user, call, result]; add(loop, { text: '', news: 'NEWS' }); assert.deepEqual(loop, [user, call, { ...result, content: '{"ok":true}\n\nNEWS' }]); assert.equal(result.content, '{"ok":true}', 'the history itself is not touched');
  const first = [user]; add(first, { text: 'GROUP', news: 'NEWS' }); assert.equal(first[0].content, 'do it\n\nGROUP\n\nNEWS'); const pictures = [user, call, { ...result, content: [{ type: 'image' }] }]; add(pictures, { news: 'NEWS' }); assert.equal(pictures[0].content, 'do it\n\nNEWS');
  const before = [user, call, result]; add(before, 'GROUP'); assert.deepEqual(before, [{ ...user, content: 'do it\n\nGROUP' }, call, result], 'a group is told as before');
});
