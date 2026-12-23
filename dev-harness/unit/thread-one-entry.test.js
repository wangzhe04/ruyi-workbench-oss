'use strict';
// 155 号文 §3.2 第 3 条:开线程只有一个入口(02 openThread)。你自己、管家、定时任务开的线程,盘上只许在下面这张表里不同。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { loadServerInternals } = require('../lib/server-internals');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-one-entry-'));
for (const key of ['WIN_CLAUDE_WORKBENCH_HOME', 'RUYI_HOME', 'HOME', 'USERPROFILE']) process.env[key] = HOME;
const WORK = path.join(HOME, 'work'); fs.mkdirSync(WORK);
fs.writeFileSync(path.join(HOME, 'config.json'), JSON.stringify({ configSchema: 7, defaultWorkspace: WORK, workspaces: [{ path: WORK, read: true, write: true, execute: true }], stewardEnabledV1: true, schedulerEnabledV1: false, includeWorkbenchMcp: false }));
const s = loadServerInternals(['openThread', 'createSession', 'loadSession', 'handleApi', 'RUNTIME', 'RUYI_EVENTS', 'StewardHooks', 'readConfig', 'flushWorkbenchLogs', 'THREAD_OPENERS', 'MemorySemanticHooks']);
const src = name => fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/src', name), 'utf8');
const onDisk = id => JSON.parse(fs.readFileSync(path.join(HOME, 'sessions', id + '.json'), 'utf8'));
test.after(async () => { await s.flushWorkbenchLogs(); fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

// 每一格都写明为什么允许不同(155 §3.3 与 02 THREAD_OPENERS)。
const DIFFERENCES = {
  id: '编号', missionId: '建的时候等于自己的编号', createdAt: '时间', updatedAt: '时间', writeSeq: '第几次落盘', savedAt: '时间',
  origin: '谁开的', createdBy: '谁开的(放宽权限只读它)', launchedBy: '收件箱管不管它', kind: '任务还是随口一问', titleSource: '名字是谁起的',
};

test('the three openers differ on disk only in the listed fields, and carry them from the first save on', async () => {
  const seen = [], leave = s.RUYI_EVENTS.subscribe((name, data) => { if (name === 'thread.created') seen.push(onDisk(data.sessionId)); });
  const made = {};
  for (const by of ['user', 'steward', 'schedule']) made[by] = onDisk((await s.openThread({ by, title: '同一件事', cwd: WORK, ...(by === 'user' ? {} : { kind: 'mission', titleSource: 'steward' }) })).id);
  leave();
  for (const by of ['steward', 'schedule']) {
    const keys = new Set([...Object.keys(made.user), ...Object.keys(made[by])]);
    const different = [...keys].filter(key => JSON.stringify(made.user[key]) !== JSON.stringify(made[by][key]));
    assert.deepEqual(different.filter(key => !Object.hasOwn(DIFFERENCES, key)), [], by);
    assert.deepEqual([made[by].origin, made[by].createdBy, made[by].launchedBy, made[by].kind, made[by].titleSource], [by, 'steward', 'steward', 'mission', 'steward']);
  }
  assert.deepEqual([made.user.origin, made.user.createdBy, made.user.launchedBy, made.user.titleSource], ['user', undefined, undefined, 'user']);
  // 「新线程」那条推送到的时候,盘上已经认得出是谁开的(修前身份在第一次落盘之后才补)。
  assert.deepEqual(seen.map(head => head.origin + '/' + (head.launchedBy || '')), ['user/', 'steward/steward', 'schedule/steward']);
});

test('what is filled in needs the real id and lands with one more save; every opener warms the memory of its folder', async () => {
  const warmed = [], before = s.MemorySemanticHooks.opened;
  s.MemorySemanticHooks.opened = session => { warmed.push(session.relatedSessionId || session.origin); };
  try {
    let id = '';
    const thread = await s.openThread({ by: 'steward', title: '有文件夹的', cwd: WORK, titleSource: '', shape: async session => { id = session.id; assert.equal(onDisk(session.id).launchedBy, 'steward'); session.relatedSessionId = 'sess_x'; } });
    assert.equal(thread.id, id); assert.equal(onDisk(id).relatedSessionId, 'sess_x'); assert.equal('titleSource' in onDisk(id), false, '空串 = 还没有名字,等自动起名');
    await s.openThread({ by: 'user', cwd: WORK }); await s.openThread({ by: 'schedule', cwd: WORK, kind: 'mission' });
    assert.deepEqual(warmed, ['sess_x', 'user', 'schedule']);
  } finally { s.MemorySemanticHooks.opened = before; }
  await assert.rejects(s.openThread({ by: 'model' }), /unknown opener/);
});

test('a request cannot say who opened the thread', async () => {
  const http = require('node:http'), server = http.createServer((req, res) => s.handleApi(req, res, req.url));
  s.RUNTIME.token = 't'; await new Promise(done => server.listen(0, '127.0.0.1', done));
  try {
    const reply = await (await fetch(`http://127.0.0.1:${server.address().port}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wcw-token': 't' },
      body: JSON.stringify({ title: '装作管家', cwd: WORK, by: 'steward', origin: 'steward', createdBy: 'steward', launchedBy: 'steward', kind: 'mission', identity: { createdBy: 'steward', permissionMode: 'bypass' }, titleSource: 'steward', permissionMode: 'bypass', formerCwds: ['C:\\'] }) })).json();
    const head = onDisk(reply.session.id);
    assert.deepEqual([head.origin, head.createdBy, head.launchedBy, head.titleSource, head.kind, head.permissionMode, head.formerCwds], ['user', undefined, undefined, 'user', 'quick_ask', undefined, undefined].map((v, i) => i === 5 ? head.permissionMode === 'bypass' ? 'no' : head.permissionMode : v));
    assert.notEqual(head.permissionMode, 'bypass');
  } finally { server.closeAllConnections(); server.close(); }
});

test('nobody else creates a thread', () => {
  const callers = fs.readdirSync(path.resolve(__dirname, '../../ruyi-workbench/app/src')).filter(name => name.endsWith('.js')).flatMap(name => src(name).split('\n')
    .filter(line => /\bcreateSession\(/.test(line.replace(/\/\/.*$/, '')) && !/function createSession\(/.test(line)).map(() => name));
  // 02:入口自己,与等 CLI 探测那一次重进;10:收到一句话而线程不存在时的兜底(来源恒为「你自己」)。
  assert.deepEqual(callers, ['02-session-store.js', '02-session-store.js', '10-context-governance.js']);
  for (const [file, by] of [['13d-core-domain-routes.js', 'user'], ['13k-steward-threads.js', 'steward'], ['13s-scheduler.js', 'schedule']]) assert.match(src(file), new RegExp(`openThread\\(\\{ by: '${by}'`), file);
});
