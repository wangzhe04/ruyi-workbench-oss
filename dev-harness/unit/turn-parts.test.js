'use strict';
// Two parts of a provider turn by themselves (the sender of 12d, the gate of 12e): what a whole turn reaches only on rare ways. The service is played here,
// nothing goes over the network. Whole turns: turn-rare-steps, turn-end, the end-to-end tests and turn-differential.js.
require('../lib/self-isolate-home');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');

const app = loadServerInternals(['createTurnSender', 'createToolGate', 'failoverStickyBase', 'ThreadWorkspace', 'sessionPermissionModeOverrides', 'flushWorkbenchLogs'], { withEval: true });
const logged = [], played = { service: null };
global.__turnParts = { ask: options => played.service(options), log: record => logged.push(record) };
app.__eval('openAiStreamOnce = async options => __turnParts.ask(options); abortableDelay = async () => {}; logEvent = record => __turnParts.log(record);');
after(async () => { await app.flushWorkbenchLogs(); delete global.__turnParts; });

// The sender with two addresses. `service(options)` answers; `asked` is the row of the addresses that were asked.
function sender(id, { recordings = null, changes = null, updates = null, body = () => ({}) } = {}) {
  const asked = [], events = [], bodies = [], session = { id: 'sess_' + id, providerHistory: [] }, provider = { id: 'service-' + id };
  const said = { step: null, selfCheck: false, held: null }, route = {}, addresses = ['a', 'b'].map(name => ({ base: `http://${name}`, chatUrl: `http://${name}/chat`, provider: { ...provider, at: name } }));
  app.ThreadWorkspace.view = async () => changes; app.ThreadWorkspace.notice = found => found ? 'others have changed one.txt' : '';
  const { askModel } = app.createTurnSender({ session, provider, wire: {}, headers: {}, failoverCandidates: addresses, ctrl: new AbortController(), reg: { state: 'running', steerQueue: [] }, workspaceMember: {}, workspaceScope: 's', folderNews: { now: async () => null, sent: call => call },
    preparedToolMedia: { endpoint: () => recordings, recordings: { endpoint: () => recordings }, send: ask => ask(undefined), clear() {} }, prompt: { refreshMemory: async () => {} }, route, said, usage: { mark() {} }, statistics: { failover() {}, again() {} },
    files: () => ({ read: async () => updates }), onEvent: event => events.push(event), touch() {}, separateNextIterationText() {} });
  const go = (service, tooLong = () => '') => { played.service = options => { asked.push(options.chatUrl); return service(options); }; return askModel(async (notice, address) => { bodies.push({ notice, address }); return body(); }, recordings, tooLong); };
  return { go, asked, events, bodies, said, route, provider };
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
  await at.go(async options => { assert.equal(checked, 0); options.assertRequest(); return { text: 'x' }; });
  assert.equal(checked, 2, 'both are looked at again');
  assert.match(at.bodies[0].notice, /others have changed one\.txt[^]*two\.txt[^]*部分记录不可用/);
  const quiet = sender('quiet'); let guard; await quiet.go(async options => { guard = options.assertRequest; return { text: 'x' }; });
  assert.deepEqual([quiet.bodies[0].notice, guard], ['', undefined]);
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
