'use strict';
// Two parts of a provider turn by themselves (the sender of 12d, the gate of 12e): what a whole turn reaches only on rare ways. The service is played here,
// nothing goes over the network. Whole turns: turn-rare-steps, turn-end, the end-to-end tests and turn-differential.js.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');

const app = loadServerInternals(['createTurnSender', 'createToolGate', 'failoverStickyBase', 'ThreadWorkspace', 'showFolderNews', 'createAgentWorkspaceChanges',
  'sessionPermissionModeOverrides', 'flushWorkbenchLogs', 'createTurnRequest', 'estimateHistoryTokens'], { withEval: true });
const logged = [], played = { service: null };
const group = { ...app.ThreadWorkspace };
global.__turnParts = { ask: options => played.service(options), log: record => logged.push(record) };
app.__eval('openAiStreamOnce = async options => __turnParts.ask(options); abortableDelay = async () => {}; logEvent = record => __turnParts.log(record);');
after(async () => { await app.flushWorkbenchLogs(); delete global.__turnParts; });

// The sender with two addresses. `service(options)` answers; `asked` is the row of the addresses that were asked.
function sender(id, { recordings = null, changes = null, updates = null, body = () => ({}), member } = {}) {
  const asked = [], events = [], bodies = [], session = { id: 'sess_' + id, providerHistory: [{ role: 'user', content: 'task' }] }, provider = { id: 'service-' + id };
  const said = { step: null, selfCheck: false, held: null }, route = {}, addresses = ['a', 'b'].map(name => ({ base: `http://${name}`, chatUrl: `http://${name}/chat`, provider: { ...provider, at: name } }));
  app.ThreadWorkspace.view = async () => changes && { ...changes, done() { changes = null; } }; app.ThreadWorkspace.notice = found => found ? 'others have changed one.txt' : '';
  if (member) Object.assign(app.ThreadWorkspace, group);
  const { askModel } = app.createTurnSender({ session, provider, wire: {}, headers: {}, failoverCandidates: addresses, ctrl: new AbortController(), reg: { state: 'running', steerQueue: [] }, workspaceMember: member || {}, workspaceScope: 's', folderNews: { now: async () => null, sent: call => call },
    preparedToolMedia: { endpoint: () => recordings, recordings: { endpoint: () => recordings }, send: ask => ask(undefined), clear() {} }, prompt: { refreshMemory: async () => {} }, route, said, usage: { mark() {} }, statistics: { failover() {}, again() {} },
    files: () => ({ read: async () => { const out = updates; updates = null; return out; } }), onEvent: event => events.push(event), touch() {}, separateNextIterationText() {} });
  const go = (service, tooLong = () => '') => {
    played.service = options => { asked.push(options.chatUrl); return service(options); };
    return askModel(async (read, address) => {
      const history = session.providerHistory;
      const messages = app.showFolderNews(history, history, typeof read === 'function' ? read : null).map(row => row.content);
      bodies.push({ messages, address }); return body();
    }, recordings, tooLong);
  };
  return { go, asked, events, bodies, said, route, provider, session };
}
const busy = { httpError: 'HTTP 503: busy', failoverStatus: 503 };

test('recordings lie at one address: only that one is asked, and only once', async () => {
  const at = sender('one', { recordings: 'http://b/chat' });
  app.failoverStickyBase.set(at.provider.id, 'http://a');   // the other one has answered last
  const { result } = await at.go(async () => ({ ...busy }));
  assert.deepEqual(at.asked, ['http://b/chat']); assert.equal(result.httpError, busy.httpError);
  assert.deepEqual(at.events, [], 'no other address and no second try is announced');
});

test('recordings at an address that is not there any more: nothing is sent', async () => {
  const at = sender('gone', { recordings: 'http://c/chat' });
  await assert.rejects(at.go(async () => ({ text: 'x' })), { code: 'privacy.media_route_unavailable' });
  assert.deepEqual([at.asked, at.bodies], [[], []]);
});

test('without recordings both are asked, the one that has answered first, and later all of them again', async () => {
  const at = sender('two'), answers = [busy, busy, { text: 'here' }];
  app.failoverStickyBase.set(at.provider.id, 'http://b');
  const { result } = await at.go(async () => ({ ...answers.shift() }));
  assert.deepEqual(at.asked, ['http://b/chat', 'http://a/chat', 'http://b/chat']); assert.equal(result.text, 'here');
  assert.deepEqual([at.route.lastUrl, at.route.triedUrl, at.route.provider.at], ['http://b/chat', 'http://b/chat', 'b']);
  assert.deepEqual(at.events.map(event => event.type), ['failover', 'stderr']);
});

test('a line that broke because the request is too long is not tried again as it is; any other one is', async () => {
  const cut = () => ({ transportError: 'socket closed', transportReason: 'reset', disconnected: true });
  const long = sender('long'), short = sender('short');
  assert.ok((await long.go(async () => cut(), call => call.disconnected && 'disconnect')).result.httpError);
  assert.equal(long.asked.length, 2, 'both addresses, once');
  await short.go(async () => cut()); assert.equal(short.asked.length, 8, 'both addresses, and three more times');
});

test('what others have changed in the folder is told with the request, and holds until right before it goes out', async () => {
  let checked = 0; const row = more => ({ assert() { checked++; }, ...more });
  const at = sender('told', { changes: row({}), updates: row({ rows: [{ path: 'two.txt' }], missed: true }) });
  await at.go(async options => { assert.equal(checked, 2); options.assertRequest(); return { text: 'x' }; });
  assert.equal(checked, 4, 'both are looked at again');
  assert.match(at.bodies[0].messages[0], /others have changed one\.txt[^]*two\.txt[^]*部分记录不可用/);
  const quiet = sender('quiet'); let guard; await quiet.go(async options => { guard = options.assertRequest; return { text: 'x' }; });
  assert.deepEqual([quiet.bodies[0].messages, guard()], [['task'], undefined], 'nothing that could have moved');
});

test('the tool result keeps both notices across failover and later requests, until a grant expires or the row is summarised', async () => {
  let allowed = true;
  const at = sender('prefix', { changes: { assert() { if (!allowed) throw Error('left'); } }, updates: { rows: [{ path: 'two.txt' }], assert() {} } });
  const tool = content => ({ role: 'tool', content }), send = options => { options.assertRequest?.(); return { text: 'ok' }; };
  at.session.providerHistory.push(tool('a'));
  await at.go(options => at.asked.length === 1 ? { ...busy } : send(options));
  const original = at.bodies[0].messages;
  assert.equal(original[0], 'task'); assert.match(original[1], /^a\n\nothers .*one\.txt[^]*two\.txt/);
  assert.deepEqual(at.bodies[1].messages, original);
  at.session.providerHistory = JSON.parse(JSON.stringify(at.session.providerHistory));
  assert.doesNotMatch(JSON.stringify(at.session.providerHistory), /one\.txt|two\.txt/);
  at.session.providerHistory.push(tool('b')); await at.go(send);
  assert.deepEqual(at.bodies.at(-1).messages, [...original, 'b']);
  await at.go(options => { allowed = false; return send(options); });
  const redacted = at.bodies.at(-1).messages.join('');
  assert.doesNotMatch(redacted, /one\.txt/); assert.match(redacted, /two\.txt/);
  at.session.providerHistory = [{ role: 'user', content: 'summary' }]; await at.go(send);
  assert.deepEqual(at.bodies.at(-1).messages, ['summary']);
});

test('an unanswered notice survives replacement of its row, and a newly private one disappears before dispatch', async () => {
  let allowed = true;
  const at = sender('replacement', { updates: { rows: [{ path: 'changed.txt' }], assert() { if (!allowed) throw Error('private'); } } });
  await at.go(() => ({ httpError: 'too long' }));
  at.session.providerHistory = [{ role: 'user', content: 'summary' }];
  await at.go(options => { options.assertRequest(); return { text: 'done' }; });
  assert.equal(at.bodies.at(-1).messages.join('').split('changed.txt').length, 2);
  allowed = false; await at.go(() => ({ text: 'done' }));
  assert.deepEqual(at.bodies.at(-1).messages, ['summary']);
});

test('restoring a checkpoint keeps the update on the same result, even with a recovery message after it', async () => {
  const at = sender('checkpoint', { updates: { rows: [{ path: 'checked.txt' }], assert() {} } });
  at.session.providerHistory.push({ role: 'tool', tool_call_id: 'call_1', content: 'result' });
  const saved = structuredClone(at.session.providerHistory);
  await at.go(() => ({ transportError: 'reset' }));
  at.session.providerHistory = [...saved, { role: 'user', content: 'continue' }];
  await at.go(options => { options.assertRequest(); return { text: 'ok' }; });
  const first = at.bodies[0].messages;
  assert.match(first[1], /checked\.txt/);
  assert.deepEqual(at.bodies.at(-1).messages, [...first, 'continue']);
  const later = sender('checkpoint'), other = sender('unrelated');
  for (const turn of [later, other]) {
    turn.session.providerHistory = structuredClone(at.session.providerHistory);
    await turn.go(options => { options.assertRequest?.(); return { text: 'ok' }; });
  }
  assert.deepEqual(later.bodies[0].messages, at.bodies.at(-1).messages);
  assert.deepEqual(other.bodies[0].messages, ['task', 'result', 'continue']);
});

test('leaving between collection and dispatch revokes only that writer’s changes', async () => {
  const cwd = process.cwd(), heads = ['gone', 'kept', 'reader'].map(name => ({ id: 'sess_' + name, cwd, createdAt: 1 }));
  try {
    for (const head of heads) assert.ok(group.join(head, 'test'));
    const [gone, kept, member] = heads.map(head => group.membership(head, cwd));
    for (const writer of [gone, kept]) group.fileReceipts(writer).observe({ ok: true, op: 'create' }, [require('node:path').join(cwd, writer.id + '.txt')]);
    const view = await group.view(member, true);
    assert.match(group.notice(view), /gone\.txt.*kept\.txt/);
    view.assert();
    const at = sender('reader', { member });
    await at.go(options => {
      group.leave(gone.id);
      options.assertRequest?.();
      return { text: 'ok' };
    });
    assert.equal(at.bodies.length, 2);
    assert.match(at.bodies[0].messages[0], /gone\.txt/);
    assert.doesNotMatch(at.bodies[1].messages[0], /gone\.txt/);
    assert.match(at.bodies[1].messages[0], /kept\.txt/);
    assert.throws(view.assert, { code: 'workspace_group.membership_changed' });
    assert.equal(await group.view(member, true), null);
    await at.go(options => { options.assertRequest(); return { text: 'ok' }; });
    assert.deepEqual(at.bodies[2].messages, at.bodies[1].messages);
  } finally { for (const head of heads) group.leave(head.id); }
});

test('only available workspace notices count toward compaction, alongside ordinary folder news', async () => {
  const at = sender('budget', { updates: { rows: [{ path: 'x'.repeat(2800) }] } });
  const row = at.session.providerHistory[0];
  row.meta = { folderNews: ['ordinary '.repeat(50)] };
  const estimate = app.estimateHistoryTokens, ordinary = estimate([row]);
  const request = app.createTurnRequest({ session: at.session, provider: {}, config: {}, wire: { preferVolatileTail: () => false } });
  await at.go(() => ({ text: 'ok' }));
  at.session.providerHistory = structuredClone(at.session.providerHistory);
  assert.ok(estimate(request.budgetRows()) > ordinary + 1000);
  for (let i = 0; i < 100; i++) sender('evict' + i);
  assert.equal(estimate(request.budgetRows()), ordinary);
  assert.equal(at.session.providerHistory[0].meta.folderNews.length, 2, 'budgeting leaves stored history alone');
  const restored = sender('budget');
  restored.session.providerHistory = at.session.providerHistory;
  await restored.go(() => ({ text: 'ok' }));
  assert.equal(restored.bodies[0].messages[0], 'task\n\n' + row.meta.folderNews[0]);
});

test('workspace receipts expire with either participant, and a returning parent hears only new changes', async () => {
  const node = app.createAgentWorkspaceChanges(process.cwd()), writer = node('writer'), reader = node('reader');
  writer.observe({ ok: true, op: 'create' }, ['new.txt'], 'sess_a');
  const first = await reader.read('sess_b'), parent = await node('parent').read('sess_a');
  first.assert(); parent.assert();
  assert.equal(await node('parent').read('sess_a'), null);
  reader.revoke(); assert.throws(first.assert); parent.assert();
  writer.revoke(); assert.throws(parent.assert);
});

test('what the user has read stays when the line breaks in the middle of an answer', async () => {
  const at = sender('half');
  await assert.rejects(at.go(async ({ onEvent }) => { onEvent({ type: 'thinking_delta', text: 'Hm.' }); onEvent({ type: 'assistant_delta', text: 'The answer ' }); onEvent({ type: 'assistant_delta', text: 'begins' }); throw new TypeError('terminated'); }), /terminated/);
  assert.deepEqual(at.said.step, { text: 'The answer begins', thinking: 'Hm.', shown: false });
  assert.deepEqual(at.events.map(event => event.text), ['Hm.', 'The answer ', 'begins']);
  assert.equal(at.asked.length, 1, 'and nothing is asked again after the first word');
});

test('the gate goes by the mode of this moment, and says once that it differs from the one at the start', () => {
  const session = { id: 'sess_gate', permissionMode: 'bypass' }, reg = {}, config = { permissionMode: 'bypass' }, gate = app.createToolGate({ session, config, reg, bridgedRoute: {} }), rows = () => logged.filter(row => row.kind === 'permission_mode_live');
  const now = () => ['read', 'edit', 'exec'].map((tier, i) => gate.allows(tier, ['file_read', 'file_write', 'powershell_run'][i], {}));
  assert.deepEqual(now(), ['allow', 'allow', 'allow']); assert.equal(gate.configNow(), config);
  app.sessionPermissionModeOverrides.set(session.id, 'default');
  assert.deepEqual(now(), ['allow', 'ask', 'ask']); assert.equal(gate.modeNow(), 'default'); assert.equal(gate.configNow().permissionMode, 'default');
  app.sessionPermissionModeOverrides.set(session.id, 'plan');
  assert.deepEqual(now(), ['allow', 'block', 'block']);
  assert.equal(reg.effectivePermissionMode(), 'plan', 'the steward asks the same one');
  assert.deepEqual(rows().map(row => [row.sessionId, row.from, row.to]), [[session.id, 'bypass', 'default']]);
  app.sessionPermissionModeOverrides.delete(session.id);
  assert.deepEqual(now(), ['allow', 'allow', 'allow']); assert.equal(config.permissionMode, 'bypass', 'the settings of the turn stay as they are');
});
