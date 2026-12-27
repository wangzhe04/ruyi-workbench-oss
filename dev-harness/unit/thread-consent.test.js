'use strict';
// 「这条线程里，这个操作不再问我」到哪里为止（3.3 走查 switches 第 4 条）。
// 页面那一半：public/js/thread-consent.js；服务端那一半：02d threadConsentMark / endThreadConsent。
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { pathToFileURL } = require('node:url');
const JS = path.resolve(__dirname, '../../ruyi-workbench/app/public/js');
const load = () => import(pathToFileURL(path.join(JS, 'thread-consent.js')).href);
const ask = (consentMark, more) => ({ toolName: 'file_write', tier: 'edit', consentMark, ...more });

test('it holds for the same action, and ends when the server says so or a request carries a newer mark', async () => {
  const { createThreadConsent } = await load(), changed = [];
  const consent = createThreadConsent({ onChange: id => changed.push(id) });
  consent.add('a', ask('r:1'));
  assert.equal(consent.covers('a', ask('r:1')), true); assert.equal(consent.covers('b', ask('r:1')), false);
  assert.equal(consent.covers('a', ask('r:1', { tier: 'exec' })), false);
  assert.deepEqual(consent.tools('a'), ['file_write']);
  // 另一扇窗口里改严了：这扇窗口没收到推送，后来的请求自己带着新的记号。
  assert.equal(consent.covers('a', ask('r:2')), false); assert.deepEqual(consent.tools('a'), []);
  // 列表里还挂着改严之前的那一条，也不能让它又算数。
  assert.equal(consent.covers('a', ask('r:1')), false);
  consent.add('a', ask('r:2')); assert.equal(consent.covers('a', ask('r:2')), true);
  consent.end('a', 'r:3'); assert.equal(consent.covers('a', ask('r:3')), false);
  // 改严之后，才在一条更早的请求上打勾：那是改严以后的意思，算数。
  consent.add('a', ask('r:2')); assert.equal(consent.covers('a', ask('r:3')), true);
  assert.ok(changed.length >= 4 && changed.every(id => id === 'a'));
});

test('a late approval cannot restore consent after Stop, a stricter mode or a withdrawal', async () => {
  const { createThreadConsent } = await load(), consent = createThreadConsent();
  const pending = consent.pending('a', ask('r:1'));
  consent.end('b', 'r:2'); assert.equal(pending(), true);
  consent.end('a', 'r:3'); assert.equal(pending(), false);
  const fresh = consent.pending('a', ask('r:1'));
  assert.equal(fresh(), true);
  consent.covers('a', ask('r:4')); assert.equal(fresh(), false);
  const local = consent.pending('a', ask('r:4'));
  consent.end('a'); assert.equal(local(), false);
  const global = consent.pending('a', ask('r:4'));
  consent.end('', 'r:5'); assert.equal(global(), false);
});

test('taking it back by hand, for one thread and for all of them; a restarted server ends it', async () => {
  const { createThreadConsent } = await load(), consent = createThreadConsent();
  consent.add('a', ask('r:1')); consent.add('b', ask('r:1'));
  consent.end('a'); assert.equal(consent.covers('a', ask('r:1')), false); assert.equal(consent.covers('b', ask('r:1')), true);
  consent.end('', 'r:5'); assert.equal(consent.covers('b', ask('r:5')), false);
  consent.add('b', ask('r:5')); assert.equal(consent.covers('b', ask('other:0')), false);
});

test('what never counted still does not count', async () => {
  const { createThreadConsent } = await load(), consent = createThreadConsent();
  for (const more of [{ tier: 'exec' }, { carriesData: true }, { alwaysAsk: true }]) { consent.add('a', ask('r:1', more)); assert.deepEqual(consent.tools('a'), []); }
});

test('the server moves the mark when the mode gets stricter, for the thread or for all, and on Stop; not when it gets looser', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-consent-'));
  for (const key of ['RUYI_HOME', 'WIN_CLAUDE_WORKBENCH_HOME', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']) process.env[key] = home;
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ configSchema: 12, permissionMode: 'auto', autoImportMcpServers: false, autoImportClaudeCodeMcp: false, desktopMcp: { enabled: false, autodetect: false } }));
  const s = require('../lib/server-internals').loadServerInternals(['createSession', 'saveSession', 'updateSessionMeta', 'mutateConfig', 'readConfig', 'threadConsentMark', 'requestSessionExecutionStop', 'recordSessionExecutionOwner', 'sessionExecutionSnapshot', 'turnSettlers', 'RUYI_EVENTS']);
  try {
    const first = Number(s.threadConsentMark('x').split(':')[1]);
    await s.mutateConfig(cfg => { cfg.permissionMode = 'default'; }); assert.ok(Number(s.threadConsentMark('x').split(':')[1]) > first, 'the very first change after the start counts');
    await s.mutateConfig(cfg => { cfg.permissionMode = 'auto'; }); const all = Number(s.threadConsentMark('x').split(':')[1]);
    const a = await s.createSession({ title: 'a' }), b = await s.createSession({ title: 'b' }), frames = []; for (const x of [a, b]) await s.saveSession(x);
    s.RUYI_EVENTS.subscribe((name, payload) => { if (name === 'thread.consent_ended') frames.push(payload); });
    const seq = x => Number(s.threadConsentMark(x.id).split(':')[1]), mode = m => s.updateSessionMeta(a.id, { permissionMode: m });
    let before = seq(a);
    await mode('bypass'); assert.equal(seq(a), before, 'looser');
    await mode('default'); assert.ok(seq(a) > before, 'stricter'); assert.equal(seq(b), all, 'the other thread keeps its own');
    before = seq(a); await mode(null); await mode('auto'); assert.equal(seq(a), before, 'back to the default, which is looser');
    await s.mutateConfig(cfg => { cfg.permissionMode = 'bypass'; }); assert.equal(seq(b), all);
    await s.mutateConfig(cfg => { cfg.permissionMode = 'default'; }); assert.ok(seq(a) > before && seq(b) > all, 'a stricter default ends it everywhere');
    before = seq(b);
    const owner = { driverRunId: 'drun_1', sessionId: b.id, cancel() {}, signal: new AbortController().signal };
    s.turnSettlers.set(b.id, owner); s.recordSessionExecutionOwner(b.id, owner);
    assert.equal(s.requestSessionExecutionStop(b.id, s.sessionExecutionSnapshot(b.id), 'stopped').ok, true); s.turnSettlers.delete(b.id);
    assert.ok(seq(b) > before, 'Stop'); assert.equal(frames.at(-1).sessionId, b.id); assert.equal(frames.at(-1).mark, s.threadConsentMark(b.id));
  } finally { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});
