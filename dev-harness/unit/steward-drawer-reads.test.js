'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { functionBlock } = require('../lib/source-slice');
const source = require('node:fs').readFileSync(require.resolve('../../ruyi-workbench/app/public/js/steward-drawer.js'), 'utf8');

function drawer(request) {
  const stats = { boards: 0, renders: [] };
  const api = async url => url.startsWith('/api/interventions') ? { ok: true, pending: [] } : request(url);
  return Function('api', 'stats', `
    'use strict';
    let sessionId, drawerReadGeneration = 0, threadReadSeq = 0, missionReadSeq = 0, lastPollAt = 0;
    let session, snapshot, resumable, liveTail, displayTitle, pendingForThread, missionRow, missionRows;
    const transcriptStamps = new WeakMap();
    const streamConnected = false, STEWARD_DRAWER_POLL_MS_MIN = 0, POLL_DUE_SLACK_MS = 0;
    let sessionExecution, sessionExecutionObservation;
    const drawerReadQuality = {}, STEWARD_ASK_PENDING_KINDS = [], composer = { seen() {} }, tail = null;
    const withHeard = x => x, renderAll = () => stats.renders.push(snapshot?.version);
    const threadStateOf = row => row.state;
    const missionRowsFrom = { refresh() { stats.boards++; }, rows: () => [{ sessionId, state: 'running', ...stats.row }] };
    ${['readDrawerSession', 'loadThreadSlice', 'loadMissionSlice', 'refreshOnce', 'isLive', 'pollSlice'].map(name => functionBlock(source, name)).join('\n')}
    return { stats, pollSlice, isLive, read: () => ({ session, liveTail, displayTitle }), open(id) { sessionId = id; drawerReadGeneration++; return refreshOnce(); } };
  `)(api, stats);
}

test('late drawer reads cannot supersede the new mission or render a stale frame', async t => {
  const a = Promise.withResolvers(), b = Promise.withResolvers(), started = Promise.withResolvers();
  let missions = 0;
  const ui = drawer(url => {
    if (url.includes('/sessions/A')) return a.promise;
    if (url.includes('/sessions/B')) return { ok: true, session: { id: 'B', messages: [] } };
    const version = ++missions;
    started.resolve();
    return b.promise.then(() => ({ ok: true, snapshot: { sessionId: 'B', runs: [], version } }));
  });
  const first = ui.open('A'), second = ui.open('B');
  await started.promise;
  a.resolve(null);
  await new Promise(resolve => setImmediate(resolve));
  b.resolve();
  await Promise.all([first, second]);
  t.diagnostic(JSON.stringify({ missions, ...ui.stats }));
  assert.deepEqual({ missions, ...ui.stats }, { missions: 1, boards: 1, renders: [1] });
});

const routes = require('node:fs').readFileSync(require.resolve('../../ruyi-workbench/app/src/13d-core-domain-routes.js'), 'utf8');
function sessionRoute(state, stamps = '') {
  return Function('state', `
    'use strict';
    const safeDecodeURIComponent = decodeURIComponent, safeSessionId = id => id, STEWARD_SESSION_ID = 'steward';
    const PrivacyGateway = { displayCacheKey: () => state.private, displayEnvelope: (_, data) => data };
    const sessionEnvelopeStamp = () => { state.onStamp?.(); return state.disk; };
    const sessionEnvelopeLiveParts = () => ({ live: state.live, liveTail: state.live ? { full: state.text } : null });
    const sessionPermissionModeOverrides = new Map(), sessionDesktopToolsOverrides = new Map(), turnSettlers = new Set();
    const sessionTitleOverrides = new Map(), withLiveChoices = session => Object.assign(session, state.choices);
    state.rename = title => sessionTitleOverrides.set('B', { title, titleSource: 'user' });
    const pretenderEtag = (_, hash) => hash, pretenderHash = JSON.stringify, pretenderNotModified = () => false;
    const readSessionHeadResilient = () => state.session, SESSION_LOAD_OMIT_PROVIDER = {};
    const loadSession = () => { state.loads++; return Object.assign(structuredClone(state.session), sessionTitleOverrides.get('B')); };
    const MemorySemanticHooks = {}, DocumentReadingHooks = {}, sessionProviderHistoryLength = () => 0;
    const sessionDisplayTitle = s => s.title, detectDanglingTurn = () => ({}), acceptedWords = () => ({}), activeChildren = new Map(), sessionProgress = () => undefined, sessionDiskWriteSeqOf = () => 0;
    const send = (_, data) => data, json = data => JSON.parse(JSON.stringify(data)), sessionOmittedProviderHistory = () => state.omitted;
    ${stamps || 'const sessionMessagesStamp = () => "test";'}
    ${functionBlock(routes, 'sessionEnvelopeEtag')}
    ${functionBlock(routes, 'oneTurnAsked')}
    ${functionBlock(routes, 'messagesOfTurn')}
    ${functionBlock(routes, 'handleSessionApiRoutes')}
    return url => handleSessionApiRoutes({ method: 'GET', url }, {}, '/api/sessions/B');
  `)(state);
}

test('six live tails share a transcript until disk, privacy or turn changes', async t => {
  const state = { live: true, loads: 0, disk: 'v1', session: { id: 'B', title: '标题', messages: ['原文'] } };
  const get = sessionRoute(state);
  const ui = drawer(url => url.includes('/missions/') ? null : get(url));
  for (let i = 0; i < 6; i++) {
    state.text = '答' + i;
    if (!i) await ui.open('B'); else await ui.pollSlice();
    assert.deepEqual(ui.read(), { session: state.session, liveTail: { full: state.text }, displayTitle: '标题' });
  }
  t.diagnostic('transcript loads ' + state.loads);
  assert.equal(state.loads, 1);
  state.disk = 'v2';
  state.session.messages[0] = '同条数改写';
  await ui.pollSlice();
  assert.deepEqual(ui.read().session, state.session);
  state.private = true;
  await ui.pollSlice();
  assert.equal(state.loads, 3);
  state.private = false;
  await ui.pollSlice();
  state.live = false;
  state.session.messages.push('完');
  await ui.pollSlice();
  assert.equal(state.loads, 5);
  assert.deepEqual(ui.read(), { session: state.session, liveTail: null, displayTitle: '标题' });
  assert.equal(ui.stats.boards, 2, 'the stored answer replaces a running board row even without a push');
});

test('between two turns of a task that goes on until it is done the thread is still at work', async () => {
  const state = { live: false, disk: 'same', loads: 0, session: { id: 'B', messages: ['question'] } };
  const get = sessionRoute(state), ui = drawer(url => url.includes('/missions/') ? null : get(url));
  await ui.open('B');
  assert.equal(ui.isLive(), false, 'an old running row of a finished turn does not count');
  ui.stats.row = { mission: { autoMode: 'until-done' } };
  await ui.open('B');
  assert.equal(ui.isLive(), true);
});

test('a second window changes title and model while the head still has the old values', async () => {
  const state = { live: true, disk: 'same', loads: 0, session: { id: 'B', title: 'old', messages: [] } };
  const get = sessionRoute(state), ui = drawer(url => url.includes('/missions/') ? null : get(url));
  await ui.open('B');
  state.rename('new');
  await ui.pollSlice();
  assert.equal(ui.read().displayTitle, 'new');
  state.choices = { engineRoute: { model: 'changed' } };
  await ui.pollSlice();
  assert.deepEqual(ui.read().session.engineRoute, state.choices.engineRoute);
  assert.equal(state.loads, 3);
});

test('a stop during the stamp check returns the settled transcript in the same poll', async () => {
  const state = { live: true, disk: 'same', loads: 0, session: { id: 'B', messages: ['question'] } };
  const get = sessionRoute(state), ui = drawer(url => url.includes('/missions/') ? null : get(url));
  await ui.open('B');
  state.onStamp = () => { state.live = false; };
  await ui.pollSlice();
  assert.equal(ui.read().liveTail, null);
  assert.equal(state.loads, 2);
});

test('transcript stamp serializes only rows after the verified byte prefix', async t => {
  const store = require('node:fs').readFileSync(require.resolve('../../ruyi-workbench/app/src/02-session-store.js'), 'utf8');
  const messages = Array.from({ length: 2000 }, (_, i) => ({ i, content: '正文😀'.repeat(20) }));
  const lines = messages.map(m => JSON.stringify(m) + '\n');
  let end = 0;
  const body = { buf: Buffer.from(lines.join('')), count: lines.length, lineEndBytes: lines.map(line => end += Buffer.byteLength(line)) };
  messages.push({ receipt: '回执' });
  const state = { crypto: require('node:crypto'), rows: 0, loads: 0, session: { id: 'B', messages } };
  const get = sessionRoute(state, `
    const crypto = state.crypto, SESSION_MESSAGES_STAMP_VERSION = 'm1';
    const sessionMessageStampLine = row => { state.rows++; return JSON.stringify(row); };
    ${functionBlock(store, 'sessionMessagesStamp')}
  `);
  const read = async () => (await get('/api/sessions/B?view=transcript')).messagesStamp;
  const expected = await read();
  assert.match(expected, /^m1\.2001\.[a-f0-9]{40}$/);
  assert.equal(state.rows, 2001);
  state.rows = 0;
  state.omitted = { body };
  assert.equal(await read(), expected);
  t.diagnostic('serialized rows ' + state.rows);
  assert.equal(state.rows, 1);
  state.omitted.body = { ...body, lineEndBytes: [] };
  assert.equal(await read(), expected);
  assert.equal(state.rows, 2002);
  state.omitted.body = null;
  state.session.messages[0].content = '改写';
  assert.notEqual(await read(), expected);
  assert.equal(state.rows, 4003);
});

test('reopening the same id while its first mission is pending renders only the new snapshot', async () => {
  const started = Promise.withResolvers(), late = Promise.withResolvers();
  let missions = 0;
  const ui = drawer(async url => {
    if (url.includes('/sessions/B')) return { ok: true, session: { id: 'B', messages: [] } };
    const version = ++missions;
    if (version === 1) { started.resolve(); await late.promise; }
    return { ok: true, snapshot: { sessionId: 'B', runs: [], version } };
  });
  const first = ui.open('B');
  await started.promise;
  await ui.open('B');
  late.resolve();
  await first;
  assert.deepEqual(ui.stats.renders, [2]);
});
