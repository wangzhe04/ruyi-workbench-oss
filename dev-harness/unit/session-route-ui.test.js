'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { functionBlock } = require('../lib/source-slice');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-session-route-'));
process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const repo = path.resolve(__dirname, '../..');
const app = path.join(repo, 'ruyi-workbench', 'app');
const publicDir = path.join(app, 'public');
const srv = require(path.join(app, 'server.js'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a session route overrides the global new-session default without mutating it', () => {
  const config = {
    activeProvider: 'new-default', model: 'claude-global', agentCliType: 'claude',
    providers: [
      { id: 'bound', model: 'bound-default' },
      { id: 'new-default', model: 'latest-global' },
    ],
  };
  const session = { engineRoute: { engine: 'openai', providerId: 'bound', model: 'bound-model' }, messages: [] };
  const effective = srv.configForSessionEngineRoute(config, session);
  assert.equal(effective.activeProvider, 'bound');
  assert.equal(effective.providers.find(item => item.id === 'bound').model, 'bound-model');
  assert.equal(config.activeProvider, 'new-default');
  assert.equal(config.providers[0].model, 'bound-default');
});

test('legacy sessions infer their route from the latest assistant source', () => {
  const providerSession = srv.normalizeSession({ messages: [
    { role: 'assistant', engine: 'claude', agentCliType: 'claude', model: 'old-agent' },
    { role: 'assistant', engine: 'openai', providerId: 'p2', model: 'm2' },
  ], providerHistory: [], attachments: [] }).session;
  assert.deepEqual(providerSession.engineRoute, { engine: 'openai', providerId: 'p2', model: 'm2' });

  const agentSession = srv.normalizeSession({ messages: [
    { role: 'assistant', engine: 'claude', agentCliType: 'kimi', model: 'kimi-k2' },
  ], providerHistory: [], attachments: [] }).session;
  assert.deepEqual(agentSession.engineRoute, { engine: 'agent', agentCliType: 'kimi', model: 'kimi-k2' });
});

test('a live turn stale save cannot overwrite a newer session route choice', async () => {
  const id = 'route_race';
  await srv.saveSession({
    id, schemaVersion: 1, turnSeq: 0, title: 'route race', cwd: root,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    messages: [], providerHistory: [], attachments: [],
    engineRoute: { engine: 'agent', agentCliType: 'claude', model: 'old' },
  });
  const staleTurnCopy = await srv.loadSession(id);
  await srv.updateSessionMeta(id, { engineRoute: { engine: 'openai', providerId: 'p-new', model: 'm-new' } });
  staleTurnCopy.messages.push({ role: 'assistant', engine: 'claude', model: 'old', content: 'old turn completes' });
  await srv.saveSession(staleTurnCopy);
  const fresh = await srv.loadSession(id);
  assert.deepEqual(fresh.engineRoute, { engine: 'openai', providerId: 'p-new', model: 'm-new' });
});

test('active-turn user reconciliation only suppresses the optimistic row for this turn', async () => {
  const { activeTurnUserIsPersisted: fn } = await import(require('node:url').pathToFileURL(path.join(publicDir, 'js', 'turn-narrative.js')).href);
  const turn = { message: 'same prompt', initialTurnSeq: 4, startedAt: Date.now() };
  assert.equal(fn([{ role: 'user', content: 'same prompt', turnSeq: 4 }], turn), false, 'an older equal prompt is not this turn');
  assert.equal(fn([{ role: 'user', content: 'same prompt', turnSeq: 5 }], turn), true, 'the persisted current turn replaces optimism');
  assert.equal(fn([{ role: 'user', content: 'different', turnSeq: 5 }], turn), false);
  assert.equal(fn([{ role: 'user', content: 'same prompt', turnSeq: 5 }, { role: 'assistant', turnSeq: 5 }, { role: 'user', content: 'go on', turnSeq: 6 }], turn), true, 'the second round of the same run has words of its own');
  const followed = { following: true, message: '', initialTurnSeq: 4, startedAt: Date.now() };   // started elsewhere: its number decides
  assert.deepEqual([4, 5].map(turnSeq => fn([{ role: 'user', content: 'said elsewhere', turnSeq }], followed)), [false, true]);
});

test('session route UI and pre-turn context controls stay wired', () => {
  const provider = fs.readFileSync(path.join(publicDir, 'js', 'provider-settings.js'), 'utf8');
  const navigation = fs.readFileSync(path.join(publicDir, 'js', 'navigation-controls.js'), 'utf8');
  const primitives = fs.readFileSync(path.join(publicDir, 'js', 'chat-render-primitives.js'), 'utf8');
  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  assert.match(provider, /state\.currentSession\?\.engineRoute/);
  assert.match(navigation, /const saved = await patchSession\(state\.currentSession\.id, \{ engineRoute, engineRouteScope: 'thread' \}\)/);
  assert.match(navigation, /adoptInAllChips\(\{ \.\.\.saved\.session, choicesAt: saved\.choicesAt \}\)/);
  assert.match(html, /id="contextMeter" class="ctx-meter"/);
  assert.match(primitives, /ctx\.noUsage/);
  for (const value of [200000, 262144, 524288, 1000000]) assert.ok(navigation.includes(String(value)), `preset ${value}`);
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(publicDir, 'locales', 'zh-CN.json'), 'utf8')));
  assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(publicDir, 'locales', 'en-US.json'), 'utf8')));
});

test('Ctrl/Cmd+N and the command palette use the visible shell’s new-thread action', async () => {
  const source = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8');
  const newThread = source.slice(source.indexOf('let composerEditSequence'), source.indexOf('function bindEvents()'));
  const keyboard = source.slice(source.indexOf("window.addEventListener('keydown', e =>"), source.indexOf('function downloadRawEvents')).trimEnd();
  const navigation = source.slice(source.indexOf('= createNavigationControlsDomain({'), source.indexOf('runTool:', source.indexOf('= createNavigationControlsDomain({')));
  assert.match(navigation, /newSession:\s*startFromRail,/);
  let handle, created = 0, fresh = 0, cleared = 0, mode = 'steward';
  let writingForNew = false, openWindow = null;
  const input = { value: 'working draft' };
  const state = { currentSession: { id: 'sess_open' } };
  const ctx = {
    state,
    $: id => id === 'promptInput' ? input : null,
    window: { addEventListener: (_, listener) => { handle = listener; } },
    document: { documentElement: { getAttribute: () => mode }, dispatchEvent: () => { fresh++; }, querySelector: () => openWindow },
    CustomEvent: Event, STEWARD_NEW_THREAD_EVENT: 'steward:new-thread', isNextLook: () => false,
    newSession: async options => { created++; options?.onSelected?.(); },
    captureAttachmentCleanup: () => () => { cleared++; }, autoGrow() {},
    drafts: { forNew: () => writingForNew },
  };
  vm.runInNewContext(newThread + keyboard.slice(0, keyboard.lastIndexOf('});') + 3), ctx);
  handle({ key: 'n', ctrlKey: true, preventDefault() {} });
  assert.deepEqual([fresh, created, cleared, input.value], [1, 0, 0, 'working draft']);
  mode = 'classic';
  handle({ key: 'N', metaKey: true, preventDefault() {} });
  assert.deepEqual([fresh, created, cleared, input.value], [1, 1, 1, '']);
  state.currentSession = null;
  input.value = 'words before the first thread';
  handle({ key: 'n', ctrlKey: true, preventDefault() {} });
  assert.deepEqual([fresh, created, cleared, input.value], [1, 2, 1, 'words before the first thread'], 'without an open thread the draft belongs to the new one');
  // Pressed again before the first new thread is there: what stands in the box is meant for it already.
  writingForNew = true; state.currentSession = { id: 'sess_open' }; input.value = 'words for the new thread';
  handle({ key: 'n', ctrlKey: true, preventDefault() {} });
  assert.equal(input.value, 'words for the new thread');
  const before = [fresh, created]; openWindow = {};
  handle({ key: 'n', ctrlKey: true, preventDefault() {} });
  assert.deepEqual([fresh, created], before, 'nothing changes behind an open window');
});

test('thread state updates the streaming title without replacing conversation messages', () => {
  const source = fs.readFileSync(path.join(publicDir, 'js', 'session-experience.js'), 'utf8');
  const start = source.indexOf('function bindLiveEventStream()');
  const code = source.slice(start, source.indexOf('// 切回工作台', start));
  let titleWrites = 0, titleText = '';
  const node = { get textContent() { return titleText; }, set textContent(value) { titleText = value; titleWrites++; } };
  const listeners = new Map(), messages = [{ role: 'assistant', content: 'live text' }];
  const state = { streaming: true, displayTitles: new Map(), currentSession: { id: 'sess_live', title: 'Untitled', messages } };
  const facts = fs.readFileSync(path.join(publicDir, 'js', 'thread-facts.js'), 'utf8').replace(/^import .*$/gm, '').replace(/^export /gm, '');
  const ctx = { Map, t: key => key, newTaskOpen: () => false, goneElsewhere() {}, state, $: () => node, eventStream: { on: (name, fn) => listeners.set(name, fn), isConnected: () => true }, EVENT_STREAM_INSTANCE_EVENT: 'server.instance', sessionExecutionReadSeq: 0, sessionExecutionNeedsRefresh: false, EVENT_STREAM_LIVE_EVENT: 'thread.live', EVENT_STREAM_ROW_EVENTS: ['thread.state'], syncLivePolling() {}, pushLiveTurn() {}, onSight() {}, liveStreamConnected: false };
  vm.runInNewContext(facts + '\n' + functionBlock(source, 'paintSessionTitle') + '\n' + code + '\nbindLiveEventStream();', ctx);
  listeners.get('thread.state')({ sessionId: 'sess_live', title: 'Generated title' });
  assert.equal(node.textContent, 'Generated title');
  assert.equal(state.currentSession.title, 'Untitled', 'the stored title is not overwritten by the display title');
  assert.equal(state.currentSession.messages, messages);
  listeners.get('thread.state')({ sessionId: 'sess_live', title: 'Generated title' });
  assert.equal(titleWrites, 1, 'unchanged title must not trigger the thread-head MutationObserver');
  listeners.get('thread.state')({ sessionId: 'sess_other', title: 'Other title' });
  assert.equal(node.textContent, 'Generated title');
  listeners.get('thread.state')({ sessionId: 'sess_live', title: 'New session', restored: true });
  assert.equal(node.textContent, 'session.untitled');
  assert.equal(state.currentSession.messages, messages);
});

function watchHeadFixture(api, refreshRows) {
  const source = fs.readFileSync(path.join(publicDir, 'js', 'thread-head.js'), 'utf8');
  const nodes = { threadStewardBand: { dataset: {}, querySelector: () => null }, threadStewardText: {}, threadStewardWatch: { dataset: {}, checked: true } };
  const state = { currentSession: { id: 'sess_a' } }, rows = { sess_a: { watched: true }, sess_b: { watched: false } };
  const notices = [], store = new Map();
  nodes.promptInput = { value: '', dispatchEvent() {} };
  const ctx = {
    elementById: (page, id) => page.getElementById(id) || null, createQuickSwitchChips: () => ({ setSession() {} }), createModelLine: () => ({ paint() {}, sent() {} }), createQuietChoices: () => null, isNextLook: () => false, newTaskOpen: () => false, taskChoices: () => null, chooseForTask: () => null, usedRoom: () => null, stewardThreadStateOf: () => '', paintTalk() {}, chatProviders: () => [], doc: () => ({ getElementById: id => nodes[id] }), byId: id => nodes[id] || null,
    localStorage: { removeItem: key => store.delete(key) }, Event, rerenderAllQuickSwitchChips() {}, stewardBandKey: () => '', toast: key => notices.push(key), apiErrText: value => value };
  const factory = vm.runInNewContext(source.slice(source.indexOf('export function createThreadHead')).replace('export ', '') + '\ncreateThreadHead', ctx);
  const head = factory({ api, refreshRows, state, missionRowOf: id => rows[id] });
  head.render();
  return { head, state, rows, toggle: nodes.threadStewardWatch, input: nodes.promptInput, store, notices };
}

test('turning on watch with an overlong draft retains all text and sends no truncated handoff', async () => {
  const writes = [];
  const f = watchHeadFixture(async (_, options) => { writes.push(JSON.parse(options.body)); return { ok: true }; });
  f.rows.sess_a.watched = false;
  f.input.value = '稿'.repeat(201);
  f.store.set('wcw.draft', f.input.value);
  f.toggle.checked = true; f.toggle.onchange();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(writes.length, 0);
  assert.equal(f.toggle.checked, false);
  assert.deepEqual(f.notices, ['threadHead.steward.noteTooLong']);
  assert.equal(f.input.value, '稿'.repeat(201));
  assert.equal(f.store.get('wcw.draft'), f.input.value);
});

for (const change of ['same', 'edit', 'switch']) {
  test('watch receipt clears only the submitted draft on the same thread: ' + change, async () => {
    let sent;
    const request = Promise.withResolvers();
    const f = watchHeadFixture((_, options) => { sent = JSON.parse(options.body); return request.promise; });
    f.rows.sess_a.watched = false;
    const original = '稿'.repeat(200);
    f.input.value = original;
    f.toggle.checked = true; f.toggle.onchange();
    assert.deepEqual(sent, { stewardWatch: true, stewardWatchNote: original });
    if (change === 'edit') f.input.value += '改';
    if (change === 'switch') f.state.currentSession = { id: 'sess_b' };
    const before = f.input.value;
    f.store.set('wcw.draft', before);
    request.resolve({ ok: true, session: { id: 'sess_a', stewardWatch: true } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.input.value, change === 'same' ? '' : before);
    assert.equal(f.store.get('wcw.draft'), change === 'same' ? undefined : before);
  });
}

test('watch PATCH failure restores the authoritative checkbox after pending renders', async () => {
  let release;
  const request = new Promise(resolve => { release = resolve; });
  const f = watchHeadFixture(() => request, async () => {});
  f.toggle.checked = false; f.toggle.onchange(); f.head.render();
  assert.equal(f.toggle.checked, false);
  release({ ok: false, error: 'fixture failure' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.toggle.checked, true);
});

test('watch row refresh does not apply an earlier thread interaction after switching threads', async () => {
  let release, reached;
  const waiting = new Promise(resolve => { reached = resolve; });
  const refresh = new Promise(resolve => { release = resolve; });
  const f = watchHeadFixture(async () => ({ ok: true, session: { id: 'sess_a' } }), () => { reached(); return refresh; });
  f.toggle.checked = false; f.toggle.onchange(); await waiting;
  f.rows.sess_b.watched = true;
  f.state.currentSession = { id: 'sess_b' }; f.head.render();
  assert.equal(f.toggle.checked, true);
  // A's refresh cannot set B's switch or replace its current session.
  f.rows.sess_a.watched = false; release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.state.currentSession.id, 'sess_b');
  assert.equal(f.toggle.checked, true);
  f.rows.sess_b.watched = false; f.head.render();
  assert.equal(f.toggle.checked, false);
});
