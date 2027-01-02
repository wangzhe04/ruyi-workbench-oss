'use strict';
// Talking with the steward (3.2.1): what a person wrote is never lost, never goes to somebody else and never answers a
// question he has not seen; what the steward says arrives with its buttons. The two page modules run as they are, on the
// small document of lib/page-dom.js; the server is a table of answers.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
require('../lib/self-isolate-home.js');
const { install, make, tick: rest, PUBLIC } = require('../lib/page-dom');
let tick = rest;
const { functionBlock } = require('../lib/source-slice');
const load = name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href);
const [zh, en] = ['zh-CN', 'en-US'].map(name => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', name + '.json'), 'utf8')));
let words = zh;
const t = (key, params = {}) => String(words[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => params[name] ?? '');
const VISIT = '2026-12-24T00:00:00.000Z';

let page;   // the world of one test
beforeEach(() => world());
async function world(server = {}) {
  install();
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:,x'; setTimeout(() => this.onload(), 0); } };
  const shell = make('div', { id: 'stewardShell' }), head = make('div', { id: 'stewardHeader', into: shell });
  make('button', { id: 'stewardAvatar', into: head });
  const feed = make('div', { id: 'stewardFeed', into: shell }), box = make('div', { id: 'stewardComposer', into: shell });
  const input = make('textarea', { id: 'stewardComposerInput', into: box });
  make('p', { id: 'stewardComposerNote', into: box });
  make('button', { id: 'stewardNewConversation', into: shell });
  const calls = [], posts = [], streams = [], opened = [];
  page = { feed, input, calls, posts, streams, opened, history: [], replies: {}, act: null, ...server,
    note: () => document.getElementById('stewardComposerNote').textContent,
    tray: () => document.getElementById('stewardAttachTray').textContent,
    target: () => document.getElementById('stewardTarget').querySelector('.steward-target-label').textContent,
    rows: () => feed.children.map(row => row.textContent),
    buttons: (row = feed.lastElementChild) => row.querySelectorAll('.steward-act').map(button => button.textContent),
    press: (label, within = feed) => within.querySelectorAll('.steward-act').findLast(button => button.textContent === label).click() };
  const answers = {
    '/api/steward/visit': () => page.visit || ({ ok: true, newVisit: false, visit: { startedAt: VISIT }, pending: [], threads: [], digest: { items: [] } }),
    '/api/sessions': () => page.sessions || ({ ok: true, sessions: [{ id: 'sess_T', title: 'Weekly' }, { id: 'sess_B', title: 'Budget' }] }),
    '/api/upload': body => ({ ok: true, file: { id: 'f1', name: body.name, size: 3, path: 'x' } }),
    '/api/steward/act': body => (body.checkAttempt ? { ok: true, window: { serverInstanceId: 's', issuedAt: 1, expiresAt: 2 } }
      : page.act ? page.act(body) : { ok: true, kind: 'tool', result: { ok: true, sessionId: 'sess_T', channel: 'turn', undoRef: { kind: 'turn', rewindTargetTurnSeq: 3, execution: { serverInstanceId: 's', driverRunId: 'd' } } } }),
    '/api/steward/reset': () => page.reset,
    '/api/session/rewind': () => page.rewind || ({ ok: true, filesReverted: [{ path: 'a' }], lastUserText: 'x' }),
  };
  page.api = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null, [route, query] = url.split('?');
    calls.push([route, body]);
    if (route === '/api/sessions/steward') {
      const since = new URLSearchParams(query || '').get('since') || '';
      return { ok: true, session: { messages: page.history.filter(message => message.createdAt > since) } };
    }
    return answers[route] ? answers[route](body) : { ok: true };
  };
  globalThis.fetch = async (_, options) => {
    posts.push(JSON.parse(options.body));
    if (page.refuse) return page.refuse();
    const bytes = new TextEncoder();
    return { ok: true, body: new ReadableStream({ start(stream) {
      const send = frame => stream.enqueue(bytes.encode(JSON.stringify(frame) + '\n'));
      streams.push({ delta: text => send({ type: 'assistant_delta', text }), reply: frame => { send({ type: 'steward_reply', say: 'OK.', why: 'w', acts: [], actions: [], createdAt: new Date().toISOString(), ...frame }); stream.close(); }, cut: () => stream.close() });
    } }) };
  };
  await open();
}
// The page is opened: also a second time in one test, as after F5 (the storage of the tab stays).
async function open() {
  const [{ createStewardConversation }, { createStewardComposer }] = [await load('steward-conversation.js'), await load('steward-composer.js')];
  document.listeners.pointermove = [];                      // the page before F5 is gone and hears nothing any more
  page.feed.replaceChildren(document.getElementById('stewardAvatar'));
  document.getElementById('stewardHeader').appendChild(document.getElementById('stewardAvatar'));
  const steward = () => document.documentElement.getAttribute('data-shell-mode') === 'steward';
  const state = { config: { stewardEnabledV1: true, providers: [{ id: 'p', type: 'openai' }], activeProvider: 'p', onboarding: { completedAt: 'x' } } };
  document.documentElement.setAttribute('data-shell-mode', 'steward');
  const conversation = createStewardConversation({ api: page.api, state, t, isStewardMode: steward, openClassicWindow: id => { page.opened.push(id); return page.openThread?.(id); },
    openStewardPanel: page.openStewardPanel, setStewardProvider: page.setStewardProvider });
  const composer = createStewardComposer({ api: page.api, state, t, isStewardMode: steward, conversation, isProtectedImage: () => false });
  conversation.setPickTargetHandler(() => composer.openPicker());
  conversation.setHandOffDraftHandler(attempt => composer.restoreHandOffDraft(attempt));
  conversation.setGiveBackHandler?.(words => composer.giveBack(words));
  composer.bindStewardComposer();
  conversation.bindStewardConversation();
  Object.assign(page, { conversation, composer, state });
  await tick();
}
// What steward-shell.js syncConversation does when the view changes.
function leave() { document.documentElement.setAttribute('data-shell-mode', 'classic'); page.conversation.resetConversation(); page.composer.resetComposer(); }
async function back() { document.documentElement.setAttribute('data-shell-mode', 'steward'); page.conversation.syncEngineGate(); page.conversation.ensureVisit(); await tick(); }
// Somebody moves the mouse, more than a minute after the page has last told that they are here.
async function move() {
  const real = Date.now, at = page.later = (page.later || real()) + 61000;
  Date.now = () => at;
  try { document.dispatchEvent(new Event('pointermove')); } finally { Date.now = real; }
  await tick();
}
const AWAY = { from: '2026-12-25T18:00:00.000Z', to: '2026-12-26T06:00:00.000Z', unread: [], threads: [], threadsMore: 0, did: [], still: [], tasks: [], upcoming: 0 };
const isBack = (startedAt, more = {}) => ({ ok: true, newVisit: true, visit: { startedAt }, archive: { archived: 0 }, away: AWAY, pending: [], threads: [], ...more });
const reports = () => page.feed.children.flatMap((row, index) => (row.querySelector('.steward-away') ? [index] : []));
function type(text) { page.input.value = text; page.input.setSelectionRange(text.length); page.input.dispatchEvent(new Event('input', { bubbles: true })); }
async function say(text) { type(text); void page.composer.submit(); await tick(); }
async function pick(title) {
  document.getElementById('stewardTarget').click(); await tick();
  document.getElementById('stewardTargetPicker').children.find(option => option.textContent === title).click();
}
const attach = name => page.composer.addFiles([{ name, size: 3 }]);
const stored = (createdAt, steward) => ({ role: 'assistant', content: '', createdAt, steward: { say: 'Shall I?', why: 'w', actions: [], trigger: { kind: 'user' }, ...steward } });
const AUTO = { kind: 'tool', tool: 'steward_thread_retry', args: { sessionId: 'sess_T' }, label: 'Run it again', need: 'self_serve_off', primary: true };
const OPEN = { kind: 'open_thread', sessionId: 'sess_T', label: 'Open Weekly' };

test('words that wait behind a running answer come back into the box when the person has gone to the workbench', async () => {
  await say('first');
  await attach('contract.docx');
  await say('do not forget the contract');
  assert.equal(page.input.value, '');
  leave();
  page.streams[0].reply(); await tick();
  await back();
  assert.deepEqual(page.posts.map(post => post.message), ['first'], 'nothing is sent while he is away');
  assert.equal(page.input.value, 'do not forget the contract');
  assert.match(page.tray(), /contract\.docx/);
  assert.equal(page.note(), t('chat.notSent'));
});

test('"New conversation" gives the waiting words and files back, and says what becomes of the old conversation', async () => {
  page.reset = { ok: true, startedAt: '2026-12-24T05:00:00.000Z' };
  await say('first');
  await attach('contract.docx');
  await say('do not forget the contract'); await say('and the date');
  document.getElementById('stewardNewConversation').click(); await tick();
  assert.equal(page.input.value, 'do not forget the contract\nand the date');
  assert.match(page.tray(), /contract\.docx/);
  assert.equal(page.note(), t('chat.notSent'), 'and says that they were not sent');
  assert.equal(page.rows().length, 1);
  assert.ok(page.rows()[0].startsWith(t('stewardShell.chat.newConversationDone')));
  // The old one can be opened: the sentence names the button for it as the button is called (steward-old-talks.js).
  for (const file of ['zh-CN', 'en-US']) {
    const words = JSON.parse(fs.readFileSync(path.join(PUBLIC, `locales/${file}.json`), 'utf8'));
    assert.ok(words['stewardShell.oldTalks.title'] && words['stewardShell.chat.newConversationDone'].includes(words['stewardShell.oldTalks.title']));
  }
  void page.composer.submit(); await tick();
  assert.deepEqual(page.posts.map(post => post.message), ['first', 'do not forget the contract\nand the date'], 'sent when he sends them');
});

test('when a new conversation cannot be started, the waiting words are in the box and do not stand there as said', async () => {
  page.reset = { ok: false, error: { code: 'steward.reset_failed', message: 'busy' } };
  await say('first'); await say('second');
  document.getElementById('stewardNewConversation').click(); await tick();
  assert.equal(page.input.value, 'second');
  assert.ok(!page.rows().some(row => row.includes('second')));
  assert.match(page.note(), new RegExp(t('stewardShell.chat.newConversationFailed')));
});

test('"New conversation" gives back a sentence that never reached the steward, with its files, before the ones that wait', async () => {
  const gone = () => { throw new TypeError('Failed to fetch'); };
  const refused = async () => ({ ok: false, text: async () => JSON.stringify({ ok: false, error: { code: 'steward.unsupported_engine', message: 'no', params: {} } }) });
  const byReply = { say: '', error: 'steward.unsupported_engine', message: 'no' };
  for (const [refuse, reply, startedAt] of [[gone, null, true], [gone, null, false], [refused, null, true], [null, byReply, true], [null, byReply, false]]) {
    page.reset = startedAt ? { ok: true, startedAt: '2026-12-24T05:00:00.000Z' } : { ok: false, error: { code: 'steward.reset_failed', message: 'busy' } };
    page.refuse = refuse;
    await attach('contract.docx'); await say('never delivered');
    if (reply) { page.streams.at(-1).reply(reply); await tick(); }
    assert.ok(page.rows().some(row => row.includes('never delivered')));
    page.refuse = null;
    await say('is being answered'); await say('waits');
    document.getElementById('stewardNewConversation').click(); await tick();
    assert.equal(page.input.value, 'never delivered\nwaits');
    assert.match(page.tray(), /contract\.docx/);
    assert.ok(!page.rows().some(row => /never delivered|waits/.test(row)), 'and does not stand there as said');
    assert.ok(document.getElementById('stewardAvatar'), 'the picture of the steward is still there');
    const before = page.posts.length;
    void page.composer.submit(); await tick();
    assert.deepEqual(page.posts.slice(before).map(post => [post.message, post.attachments.length]), [['never delivered\nwaits', 1]], 'sent once, when he sends it');
    page.streams.at(-1).reply(); await tick();
    document.getElementById('stewardNewConversation').click(); await tick();
    assert.equal(page.input.value, '', 'what was delivered does not come back');
  }
});

test('a sentence that is refused before the steward takes it stands there with "Retry", and "New conversation" gives it back', async () => {
  const refusals = [{ say: '', error: 'storage.read_failed', message: 'steward.json is in use' }, { say: '', error: 'steward.busy', message: 'still busy' },
    { say: 'The limit of this hour is reached.', circuit: { kind: 'turns_per_hour', detail: 'x' } }];
  for (const refusal of refusals) {
    page.reset = { ok: true, startedAt: new Date().toISOString() };
    await attach('contract.docx'); await say('read this first');
    page.streams.at(-1).reply(refusal); await tick();
    assert.deepEqual(page.buttons(), [t('stewardShell.chat.retry')], JSON.stringify(refusal));
    document.getElementById('stewardNewConversation').click(); await tick();
    assert.equal(page.input.value, 'read this first'); assert.match(page.tray(), /contract\.docx/);
    const before = page.posts.length;
    void page.composer.submit(); await tick(); page.streams.at(-1).reply(refusal); await tick();
    page.press(t('stewardShell.chat.retry')); await tick();
    assert.deepEqual(page.posts.slice(before).map(post => [post.message, post.attachments.length]), [['read this first', 1], ['read this first', 1]]);
    page.streams.at(-1).reply(); await tick();
    document.getElementById('stewardNewConversation').click(); await tick();
    assert.equal(page.input.value, '', 'what was delivered does not come back');
    assert.ok(document.getElementById('stewardAvatar'), 'the picture of the steward is still there');
  }
});

test('after a look at the workbench an undelivered sentence stays on the page with Retry, and one in the record stands once', async () => {
  for (const stored of [false, true]) {
    await world();
    page.refuse = () => { throw new TypeError('Failed to fetch'); };
    await say('is it there'); page.refuse = null;
    if (stored) page.history = [{ role: 'user', content: 'is it there', createdAt: new Date(Date.now() + 5).toISOString() }];
    leave(); await back();
    assert.equal(page.input.value, '');
    assert.equal(page.rows().filter(row => row.includes('is it there')).length, 1);
    assert.equal(page.feed.querySelectorAll('.steward-act').some(btn => btn.textContent === t('stewardShell.chat.retry')), !stored);
  }
});

test('a sentence that was sent again, or that the steward had begun to answer, does not come back', async () => {
  page.reset = { ok: true, startedAt: '2026-12-24T05:00:00.000Z' };
  page.refuse = () => { throw new TypeError('Failed to fetch'); };
  await say('once more'); page.refuse = null;
  page.press(t('stewardShell.chat.retry')); await tick();
  page.streams.at(-1).reply(); await tick();
  await say('half an answer');
  page.streams.at(-1).delta('{"say":"We'); page.streams.at(-1).cut(); await tick();
  assert.deepEqual(page.buttons(), [t('stewardShell.chat.retry')]);
  document.getElementById('stewardNewConversation').click(); await tick();
  assert.equal(page.input.value, '');
  assert.equal(page.note(), '');
});

test('"Retry" does nothing while a new conversation is being started, and still works when that failed', async () => {
  for (const reply of [null, { say: '', error: 'boom', errorClass: 'network_down', message: 'fetch failed' }]) {
    let finish; page.reset = new Promise(resolve => { finish = resolve; });
    await say('half an answer');
    if (reply) page.streams.at(-1).reply(reply); else { page.streams.at(-1).delta('{"say":"We'); page.streams.at(-1).cut(); }
    await tick();
    document.getElementById('stewardNewConversation').click(); await tick();
    const before = page.posts.length;
    page.press(t('stewardShell.chat.retry')); await tick();
    assert.equal(page.posts.length, before);
    finish({ ok: false, error: { code: 'steward.reset_failed', message: 'busy' } }); await tick();
    page.press(t('stewardShell.chat.retry')); await tick();
    assert.equal(page.posts.length, before + 1);
    assert.equal(page.posts.at(-1).message, 'half an answer');
    page.streams.at(-1).reply(); await tick();
  }
});

test('while the box holds a draft for a thread, "New conversation" says that the other words wait for it', async () => {
  for (const ok of [true, false]) {
    page.reset = ok ? { ok, startedAt: '2026-12-24T05:00:00.000Z' } : { ok, error: { code: 'steward.reset_failed', message: 'busy' } };
    await say('first'); await say('second for steward');
    await pick('Weekly'); type('draft for weekly');
    document.getElementById('stewardNewConversation').click(); await tick();
    assert.equal(page.input.value, 'draft for weekly');
    assert.ok(page.note().endsWith(t('stewardShell.chat.handOffDraftBusy')), page.note());
    assert.equal(page.note().startsWith(t('stewardShell.chat.newConversationFailed')), !ok);
    await page.composer.submit(); await tick();
    assert.equal(page.input.value, 'second for steward');
    assert.equal(page.note(), t('chat.notSent'));
    type('');
  }
});

test('a waiting sentence that was written as "start something new" comes back as one, unless it is joined with others', async () => {
  page.reset = { ok: true, startedAt: '2026-12-24T05:00:00.000Z' };
  const wait = async () => { await say('first'); page.composer.markNewInMission('mission_42'); await say('a new one'); };
  await wait();
  document.getElementById('stewardNewConversation').click(); await tick();
  assert.equal(page.target(), t('stewardShell.compose.targetMissionNew'));
  await say(page.input.value);
  assert.deepEqual(page.posts.at(-1), { message: 'a new one', startNew: { missionId: 'mission_42' } });
  page.streams.at(-1).reply(); await tick();
  assert.equal(page.target(), t('stewardShell.compose.targetSteward'));
  await wait(); type('half a sentence');
  document.getElementById('stewardNewConversation').click(); await tick();
  assert.equal(page.target(), t('stewardShell.compose.targetSteward'));
  await say(page.input.value);
  assert.deepEqual(page.posts.at(-1), { message: 'a new one\nhalf a sentence' });
  page.streams.at(-1).reply(); await tick();
  await wait(); await pick('Weekly'); type('for weekly');
  document.getElementById('stewardNewConversation').click(); await tick();
  await page.composer.submit(); await tick();
  assert.deepEqual([page.input.value, page.target()], ['a new one', t('stewardShell.compose.targetMissionNew')], 'also after the draft for a thread');
});

test('they stand before what is in the box already, and never slip into a draft for a thread', async () => {
  await say('first'); await say('second'); await say('third');
  await pick('Weekly');
  type('for the weekly report');
  leave();
  page.streams[0].reply(); await tick();
  await back();
  assert.equal(page.input.value, 'for the weekly report', 'the draft for the thread is not touched');
  assert.match(page.target(), /Weekly/);
  await page.composer.submit(); await tick();
  assert.equal(page.calls.findLast(([route]) => route === '/api/steward/act')[1].act.args.message, 'for the weekly report');
  assert.equal(page.input.value, 'second\nthird', 'then they come, for the steward');
  assert.equal(page.target(), t('stewardShell.compose.targetSteward'));
});

test('a thread chosen with "@" is meant for one message: what is written while it is on its way goes to the steward, and the receiver does not change under the writing', async () => {
  let arrive; page.act = () => new Promise(done => { arrive = () => done({ ok: true, kind: 'tool', result: { ok: true, sessionId: 'sess_T', channel: 'turn' } }); });
  await pick('Weekly'); type('shorten paragraph 2'); void page.composer.submit();
  const receiver = page.target(); assert.equal(receiver, t('stewardShell.compose.targetSteward'), 'at once, not with the receipt');
  await tick(); type('and how is the budget?'); await pick('Budget'); arrive(); await tick();
  assert.match(page.target(), /Budget/, 'the receipt of the first does not take the receiver of the second');
  document.getElementById('stewardTarget').click(); await tick(); document.getElementById('stewardTargetPicker').children[0].click();
  void page.composer.submit(); await tick();
  assert.deepEqual(page.posts.map(body => body.message), ['and how is the budget?']);
  assert.deepEqual(page.calls.filter(([route, body]) => route === '/api/steward/act' && !body.checkAttempt).map(([, body]) => body.act.args.sessionId), ['sess_T']);
});

test('what the steward brings beside him carries the number of the choice it left with, in the new look also a receipt', async context => {
  const { personChose, chosenSoFar } = await load('beside.js'), heard = [], listen = ({ detail }) => heard.push(detail);
  document.addEventListener('steward:focus-thread', listen); context.after(() => document.removeEventListener('steward:focus-thread', listen));
  let arrive; page.act = () => new Promise(done => { arrive = () => done({ ok: true, kind: 'tool', result: { ok: true, sessionId: 'sess_T', channel: 'turn' } }); });
  await pick('Weekly'); await say('in the look of today'); arrive(); await tick(); assert.deepEqual([heard.length, heard[0].auto], [1, false], 'there it opens as before');
  document.documentElement.setAttribute('data-look', 'next'); context.after(() => document.documentElement.removeAttribute('data-look'));
  await pick('Weekly'); const then = chosenSoFar(); await say('shorten it'); personChose(); arrive(); await tick();
  assert.deepEqual([heard[1].sessionId, heard[1].auto, heard[1].since], ['sess_T', true, then]); assert.notEqual(then, chosenSoFar());
  const now = chosenSoFar(); await say('start something'); personChose();
  page.streams.at(-1).reply({ actions: [{ tool: 'steward_thread_new', result: { ok: true, sessionId: 'sess_N' } }] }); await tick();
  assert.deepEqual(heard.slice(2).map(({ sessionId, auto, since }) => [sessionId, auto, since]), [['sess_N', true, now]]);
  // A round that nobody here has asked for: chosen before it began is no newer choice, chosen while it ran is one.
  const round = (ago, id) => { const time = ms => new Date(Date.now() - ms).toISOString(); page.history = [{ role: 'user', content: 'report', createdAt: time(ago) }, stored(time(0), { actions: [{ tool: 'steward_thread_new', result: { ok: true, sessionId: id } }] })]; };
  await tick(30); round(20, 'sess_O'); await page.conversation.appendSince(VISIT); round(60000, 'sess_P'); await page.conversation.appendSince(VISIT);
  const [fresh, late] = heard.slice(3); assert.deepEqual([fresh.sessionId, fresh.since, late.sessionId, late.since < chosenSoFar()], ['sess_O', chosenSoFar(), 'sess_P', true]);
});

test('a look at the workbench keeps the draft whole: words, thread and files, also a file on its way', async () => {
  await pick('Weekly');
  await attach('numbers.xlsx');
  type('shorten paragraph 2');
  const upload = attach('more.xlsx');
  leave(); await upload; await back();
  assert.equal(page.input.value, 'shorten paragraph 2');
  assert.match(page.target(), /Weekly/);
  assert.match(page.tray(), /numbers\.xlsx.*more\.xlsx/);
  await page.composer.submit(); await tick();
  const { act } = page.calls.findLast(([route]) => route === '/api/steward/act')[1];
  assert.equal(act.args.sessionId, 'sess_T');
  assert.equal(act.args.attachments.length, 2);
  assert.equal(page.posts.length, 0, 'not to the steward');
});

test('without words and files a look at the workbench still lets go of the thread', async () => {
  await pick('Weekly');
  leave(); await back();
  assert.equal(page.target(), t('stewardShell.compose.targetSteward'));
});

test('a partially restored file is not announced as undone', async () => {
  await pick('Weekly'); await say('shorten paragraph 2');
  page.rewind = { ok: true, filesReverted: [{ path: 'a' }], filesNotRestored: ['a'] };
  page.press(t('stewardShell.chat.undo')); await tick();
  assert.ok(page.feed.textContent.includes(t('stewardShell.chat.undoIncomplete')));
});

test('undo gives the words and the files back, for another thread', async () => {
  await pick('Weekly'); await attach('numbers.xlsx');
  await say('shorten paragraph 2');
  page.press(t('stewardShell.chat.undo')); await tick();
  assert.equal(page.input.value, 'shorten paragraph 2');
  assert.match(page.tray(), /numbers\.xlsx/);
  assert.equal(page.target(), t('stewardShell.compose.targetSteward'), 'no longer for the thread it was taken from');
  document.getElementById('stewardTargetPicker').children.find(option => option.textContent === 'Budget').click();
  await page.composer.submit(); await tick();
  const { act } = page.calls.findLast(([route]) => route === '/api/steward/act')[1];
  assert.equal(act.args.sessionId, 'sess_B');
  assert.equal(act.args.message, 'shorten paragraph 2');
  assert.equal(act.args.attachments[0].name, 'numbers.xlsx');
});

test('undo while a draft for another thread is in the box: the words wait, and nobody is asked where the draft should go', async () => {
  await pick('Weekly'); await say('first sentence for Weekly');
  await pick('Budget'); type('draft for Budget');
  page.press(t('stewardShell.chat.undo')); await tick();
  assert.equal(page.input.value, 'draft for Budget');
  assert.equal(document.getElementById('stewardTargetPicker').hidden, true, 'no list: it would give the draft to somebody else');
  assert.ok(!page.rows().some(row => row.includes(t('stewardShell.chat.whoInstead'))));
  assert.equal(page.note(), t('stewardShell.chat.handOffDraftBusy'), 'and it says that something waits');
  await page.composer.submit(); await tick();
  const { act } = page.calls.findLast(([route]) => route === '/api/steward/act')[1];
  assert.deepEqual([act.args.sessionId, act.args.message], ['sess_B', 'draft for Budget']);
  assert.equal(page.input.value, 'first sentence for Weekly', 'then the words come');
});

test('undo when another thread was picked and nothing is written yet: the words come at once, for that thread', async () => {
  await pick('Weekly'); await say('shorten paragraph 2');
  await pick('Budget');
  page.press(t('stewardShell.chat.undo')); await tick();
  assert.equal(page.input.value, 'shorten paragraph 2');
  assert.match(page.target(), /Budget/);
  assert.equal(document.getElementById('stewardTargetPicker').hidden, false);
  await page.composer.submit(); await tick();
  assert.equal(page.calls.findLast(([route]) => route === '/api/steward/act')[1].act.args.sessionId, 'sess_B');
});

test('after the ten seconds taking it back asks first, because an answer may be there by now', async context => {
  context.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-12-24T03:00:00Z') });
  await pick('Weekly'); await say('shorten paragraph 2');
  context.mock.timers.tick(10000);
  const rewinds = () => page.calls.filter(([route]) => route === '/api/session/rewind').length;
  const answer = async which => { page.press(t('stewardShell.chat.switchTarget')); await tick(); const panel = document.querySelector('.confirm-panel'); assert.ok(panel, 'it asks'); panel.querySelector(`[data-confirm="${which}"]`).click(); await tick(); };
  await answer('cancel');
  assert.equal(rewinds(), 0, 'no is no');
  await answer('ok');
  assert.equal(rewinds(), 1);
  assert.equal(page.input.value, 'shorten paragraph 2');
});

test('it asks also when the ten seconds were never counted to the end: another hand-over, a look at the workbench', async context => {
  context.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-12-24T03:00:00Z') });
  const rewinds = () => page.calls.filter(([route]) => route === '/api/session/rewind').length;
  await pick('Weekly'); await say('first');
  const first = page.feed.lastElementChild;
  context.mock.timers.tick(4000);
  await pick('Budget'); await say('second');
  const second = page.feed.lastElementChild;
  page.conversation.resetConversation();
  context.mock.timers.tick(20 * 60000);
  for (const row of [first, second]) {
    row.querySelector('.steward-act').click(); await tick();
    const panel = document.querySelector('.confirm-panel');
    assert.ok(panel, 'it asks');
    assert.equal(rewinds(), 0);
    panel.querySelector('[data-confirm="cancel"]').click(); await tick();
  }
  await pick('Weekly'); await say('third');
  context.mock.timers.tick(4000);
  page.feed.lastElementChild.querySelector('.steward-act').click(); await tick();
  assert.equal(rewinds(), 1, 'within the ten seconds nothing is asked');
});

test('typed words say which questions the page showed; refused ones stay and say why', async () => {
  const { questions } = await load('thread-say.js');
  const shown = questions.shown;
  let looked = 0;
  questions.shown = id => (id === 'sess_T' ? ['q_seen'] : []);
  questions.look = () => { looked++; };
  try {
    const sent = [];
    page.act = body => { sent.push(body.act); return { ok: true, kind: 'tool', executed: false, result: { ok: false, error: 'thread.waits_answer', message: 'x', channel: 'answer', questionId: 'q_new' } }; };
    await pick('Weekly'); await say('fine, go on');
    assert.equal(sent[0].typed, true);
    assert.deepEqual(sent[0].asked, ['q_seen']);
    const row = page.feed.lastElementChild;
    assert.ok(row.textContent.includes(t('error.code.threadWaitsAnswer')), row.textContent);
    assert.ok(!row.textContent.includes(t('stewardShell.chat.handedOff', { title: 'Weekly' })));
    assert.equal(looked, 1, 'the question is brought onto the page');
    page.press(t('stewardShell.chat.openThread'), row);
    assert.deepEqual(page.opened, ['sess_T']);
    page.press(t('stewardShell.chat.handOffRetry'), row); await tick();
    assert.deepEqual(sent[1].asked, ['q_seen', 'q_new'], 'now he knows of the question: the same words may answer it');
    page.press(t('stewardShell.chat.handOffRestore'), row);
    assert.equal(page.input.value, 'fine, go on');
    await page.composer.submit(); await tick();
    assert.ok(sent[2].asked.includes('q_new'), 'put back into the box and sent from there it is the same');
  } finally { questions.shown = shown; }
});

test('refused words that are put back into the box after a look at the thread answer it, but no question that came since', async () => {
  const { questions } = await load('thread-say.js'), { shown, look } = questions;
  // The rule of interaction-prompts.js: a question counts when it stood on the page before the words were begun.
  const stood = [];
  questions.shown = (id, begun) => stood.filter(([thread, , since]) => thread === id && begun - since > 800).map(([, question]) => question);
  questions.look = () => {};
  try {
    let open = 'q_1';
    page.act = body => (body.act.asked.includes(open) ? { ok: true, kind: 'tool', result: { ok: true, sessionId: 'sess_T', channel: 'answer', undoRef: { kind: 'none' } } }
      : { ok: true, kind: 'tool', result: { ok: false, error: 'thread.waits_answer', message: 'x', channel: 'answer', questionId: open } });
    const waits = () => page.feed.lastElementChild.textContent.includes(t('error.code.threadWaitsAnswer'));
    const again = async () => { page.press(t('stewardShell.chat.handOffRestore')); await page.composer.submit(); await tick(); };
    await pick('Weekly'); await say('fine, go on');
    assert.ok(waits());
    leave(); await back();                       // "Open this thread" is a look at the workbench
    stood.push(['sess_T', 'q_1', Date.now() - 60000]);
    open = 'q_2'; stood.push(['sess_T', 'q_2', Date.now() - 60000]);
    await again();
    assert.ok(waits(), 'the words are older than this question');
    await again();
    assert.ok(!waits(), 'now he has been told of it, too');
    assert.equal(page.feed.lastElementChild.querySelector('.steward-say').textContent.startsWith(t('stewardShell.chat.handedOff', { title: 'Weekly' })), true);
  } finally { Object.assign(questions, { shown, look }); }
});

test('"+ Thread" and "Start a task" reach the steward with the sentence', async () => {
  page.composer.markNewInMission('mission_42');
  await say('also check the prices');
  assert.deepEqual(page.posts[0], { message: 'also check the prices', startNew: { missionId: 'mission_42' } });
  page.streams[0].reply(); await tick();
  await say('and a plain one');
  assert.deepEqual(page.posts[1], { message: 'and a plain one' }, 'only for the one sentence');
  page.streams[1].reply(); await tick();
  page.composer.markNewInMission('');
  await say('something else');
  assert.deepEqual(page.posts[2], { message: 'something else', startNew: { missionId: '' } });
  assert.equal(page.target(), t('stewardShell.compose.targetSteward'));
  await say('written while it still answers');
  page.streams[2].reply(); await tick();
  assert.deepEqual(page.posts[3], { message: 'written while it still answers' }, 'also not for the sentence that waits behind it');
});

test('what the model could not answer is sent again whole: with its files and with "+ Thread"', async () => {
  page.composer.markNewInMission('mission_42');
  await attach('prices.xlsx');
  await say('also check the prices');
  page.streams[0].reply({ say: '', error: 'boom', errorClass: 'network_down', message: 'fetch failed' }); await tick();
  page.press(t('stewardShell.chat.retry')); await tick();
  assert.equal(page.posts[0].attachments[0].name, 'prices.xlsx');
  assert.deepEqual(page.posts[1], page.posts[0]);
});

test('when the steward speaks first, its suggestion comes with the button and the reason', async () => {
  page.history.push(stored('2026-12-24T01:00:00.000Z', { acts: [OPEN, AUTO, { kind: 'dismiss', label: 'Not now' }], trigger: { kind: 'inbox' } }));
  await page.conversation.appendSince('');
  assert.deepEqual(page.buttons(), ['Open Weekly', 'Run it again']);
  assert.equal(page.feed.lastElementChild.querySelectorAll('.steward-act-need').length, 1);
});

test('a suggestion that was not pressed keeps its button after a look at the workbench and after a reload; a pressed one does not come back', async () => {
  const at = '2026-12-24T01:00:00.000Z';
  const RENAME = { kind: 'tool', tool: 'steward_thread_rename', args: { sessionId: 'sess_T', title: 'New' }, label: 'Rename it' };
  await say('and now?');
  page.streams[0].reply({ createdAt: at, acts: [OPEN, AUTO, RENAME] }); await tick();
  page.history.push(stored(at, { acts: [OPEN, AUTO, RENAME] }));
  leave(); await back();
  assert.deepEqual(page.buttons(), ['Open Weekly', 'Run it again', 'Rename it']);
  page.press('Run it again'); await tick();
  leave(); await back();
  assert.deepEqual(page.buttons(), ['Open Weekly', 'Rename it']);
  await open();
  assert.deepEqual(page.buttons(), ['Open Weekly', 'Rename it'], 'after F5');
  // A press that got no clear answer may have worked: it is not offered a second time.
  page.act = () => { throw new Error('network'); };
  page.press('Rename it'); await tick();
  leave(); await back();
  assert.deepEqual(page.buttons(), ['Open Weekly', 'Rename it'], 'the row itself stays: the failed press keeps its disabled button');
  assert.ok(page.feed.querySelector('.steward-act-problem'), 'and its reason is not wiped by drawing from the record');
});

test('what was pressed in another window is not done a second time here', async () => {
  const at = '2026-12-24T01:00:00.000Z', NEW = { kind: 'tool', tool: 'steward_thread_new', args: { title: 'Prices' }, label: 'Open a thread for it' };
  page.history.push(stored(at, { acts: [OPEN, AUTO, NEW] }));
  const elsewhere = async () => { localStorage.removeItem('wcw.stewardPressedActs'); leave(); await back(); localStorage.setItem('wcw.stewardPressedActs', JSON.stringify({ [at]: [1] })); };   // "Run it again", in the other window
  const sent = () => page.calls.filter(([route, body]) => route === '/api/steward/act' && body.act).map(([, body]) => body.act.label);
  await elsewhere();
  page.press('Run it again'); await tick();
  assert.deepEqual(sent(), []);
  assert.ok(page.feed.lastElementChild.textContent.includes(t('stewardShell.chat.errHandled')));
  await elsewhere();
  page.press('Open a thread for it'); await tick();
  assert.deepEqual(sent(), ['Open a thread for it'], 'the others still work');
  leave(); await back();
  assert.deepEqual(page.buttons(), ['Open Weekly', 'Run it again'], 'the pressed one does not come back on the row that stayed');
});

test('"not now" is an answer: the suggestion it belongs to does not come back', async () => {
  const at = '2026-12-24T01:00:00.000Z', acts = [AUTO, { kind: 'dismiss', label: 'Not now' }];
  await say('and now?');
  page.streams[0].reply({ createdAt: at, acts }); await tick();
  page.history.push(stored(at, { acts }));
  page.press('Not now'); await tick();
  leave(); await back();
  assert.deepEqual(page.buttons(), []);
});

test('without a place to remember what was pressed, only the way to the thread is drawn again', async () => {
  globalThis.localStorage.getItem = () => { throw new Error('blocked'); };
  page.history.push(stored('2026-12-24T01:00:00.000Z', { acts: [OPEN, AUTO] }));
  leave(); await back();
  assert.deepEqual(page.buttons(), ['Open Weekly']);
});

test('the end of an answer, its buttons too, is in sight; a person who reads further up stays there', async () => {
  const { feed } = page, end = () => feed.scrollHeight - feed.clientHeight;
  for (let i = 0; i < 12; i++) page.conversation.appendSteward('line ' + i, '');
  await say('go on');
  assert.equal(feed.scrollTop, end());
  page.streams[0].delta('{"say":"A long'); await tick();
  assert.equal(feed.scrollTop, end(), 'follows while he is at the end');
  page.streams[0].reply({ acts: [OPEN, AUTO] }); await tick();
  assert.equal(feed.scrollTop, end(), 'and shows the buttons');
  await say('and more');
  page.streams[1].delta('{"say":"A long'); await tick();
  feed.scrollTop = 40; await tick(1);
  page.streams[1].delta(' answer'); await tick();
  assert.equal(feed.scrollTop, 40, 'he reads further up');
  page.streams[1].reply({ acts: [AUTO] }); await tick();
  assert.equal(feed.scrollTop, 40);
});

test('a window that gets smaller keeps the end in view for a person who was there, and leaves everybody else alone', async () => {
  const sized = []; globalThis.ResizeObserver = class { constructor(run) { this.run = run; } observe(node) { if (node === page.feed) sized.push(this.run); } disconnect() {} };
  await open();
  const { feed } = page, end = () => feed.scrollHeight - feed.clientHeight, smaller = async height => { feed.clientHeight = height; sized.at(-1)(); await tick(5); };
  for (let i = 0; i < 12; i++) page.conversation.appendSteward('line ' + i, '');
  await tick(1); await smaller(90);
  assert.equal(feed.scrollTop, end(), 'without a new line in the talk');
  // Something long opens below what he reads. Nothing has scrolled, and he is not at the end any more.
  const place = feed.scrollTop; for (let i = 0; i < 9; i++) make('p', { into: feed.lastElementChild });
  await smaller(80);
  assert.equal(feed.scrollTop, place, 'he stays where he reads');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })); feed.clientWidth = 300; await smaller(80);
  assert.equal(feed.scrollTop, place, 'also when the lines break anew');
  feed.scrollTop = 40; await tick(1); await smaller(60);
  assert.equal(feed.scrollTop, 40, 'who reads further up stays there');
});

test('who has not scrolled is at the end, also when the box he types in grows and the conversation gets lower', async () => {
  const { feed } = page, end = () => feed.scrollHeight - feed.clientHeight;
  for (let i = 0; i < 12; i++) page.conversation.appendSteward('line ' + i, '');
  await say('go on');
  feed.clientHeight = 120;   // a pasted paragraph
  page.streams[0].delta('{"say":"A long'); await tick();
  assert.equal(feed.scrollTop, end(), 'the text is followed');
  feed.clientHeight = 60;
  page.streams[0].reply({ acts: [OPEN, AUTO] }); await tick();
  assert.equal(feed.scrollTop, end(), 'and the buttons');
  feed.clientHeight = 200;
  await say('and more');
  page.streams[1].delta('{"say":"A long'); await tick();
  const place = feed.scrollTop - 12;
  feed.scrollTop = place; await tick(1);
  page.streams[1].delta(' answer'); await tick();
  assert.equal(feed.scrollTop, place, 'a slow move up is a move up');
  feed.scrollTop = end(); await tick(1);
  page.streams[1].reply({ acts: [AUTO] }); await tick();
  assert.equal(feed.scrollTop, end(), 'back at the end he is followed again');
  await say('and the rest');
  page.streams[2].delta('{"say":"A long'); await tick();
  feed.clientHeight = 0;     // a look at the workbench while it writes; app-frame.js puts the old place back
  page.streams[2].delta(' answer'); await tick();
  for (let i = 0; i < 5; i++) make('p', { into: feed.lastElementChild });   // the new lines
  feed.clientHeight = 200; feed.dispatchEvent(new Event('scroll'));
  assert.ok(feed.scrollTop < end() - 40);
  page.streams[2].delta(' and more'); await tick();
  assert.equal(feed.scrollTop, end(), 'he did not scroll, so the text is followed after it');
});

test('the end is in sight after a hand-over with its Undo, and after answers that are drawn from the record', async () => {
  const { feed } = page, end = () => feed.scrollHeight - feed.clientHeight;
  for (let i = 0; i < 12; i++) page.conversation.appendSteward('line ' + i, '');
  await pick('Weekly'); await say('shorten paragraph 2');
  assert.ok(page.buttons().includes(t('stewardShell.chat.undo')));
  assert.ok(end() - feed.scrollTop <= 20, 'only the ring inside the button came later');
  page.history.push(stored('2026-12-24T01:00:00.000Z', { acts: [OPEN, AUTO], trigger: { kind: 'inbox' } }));
  await page.conversation.appendSince(''); await tick();
  assert.deepEqual(page.buttons(), ['Open Weekly', 'Run it again']);
  assert.equal(feed.scrollTop, end());
});

// The poll of steward-shell.js alone: the module around it builds the whole view.
async function poll(replies, streaming = false) {
  const source = fs.readFileSync(path.join(PUBLIC, 'js/steward-shell.js'), 'utf8'), drawn = [];
  const run = new Function('api', 'conversation', `const settings = { setStopped() {} }, isStewardMode = () => true, boardNeedsYouCount = () => 0, setPresenceInputs = () => {}, nudgeAvatar = () => {}, showStewardRetry = () => {}, showStewardSpent = () => {}, t = key => key;
    let lastReplyAt = '', lastStateAt = 0; ${functionBlock(source, 'pollStewardState')} return pollStewardState;`)(
    async () => ({ stopped: false, inflight: '', lastReply: replies.shift() }),
    { conversationGeneration: () => 1, resetInProgress: () => false, streaming: () => streaming, appendSince: async () => { drawn.push('drawn'); } });
  while (replies.length) { run(); await tick(1); }
  return drawn.length;
}
test('an answer to a sentence of another window, or from before a reload, is drawn; one of this page is not drawn twice', async () => {
  const old = { at: '2026-12-24T01:00:00Z', trigger: 'user' }, fresh = { at: '2026-12-24T02:00:00Z', trigger: 'user' };
  assert.equal(await poll([old, old]), 0, 'what was there before belongs to the visit');
  assert.equal(await poll([old, fresh]), 1);
  assert.equal(await poll([null, fresh]), 1, 'also the first answer since Ruyi was started');
  assert.equal(await poll([null, { ...fresh, trigger: 'inbox' }]), 1);
  assert.equal(await poll([old, fresh], true), 0, 'this page is drawing it itself');
});

const previewThread = 'sess_0123456789abcdef';
const trialButton = () => page.feed.querySelector('.look-motion-trial button');
test('the offline invitation follows the 4.0 sample, language and look without changing the model gate', async () => {
  page.state.config.providers = [];
  const status = page.state.status = { previewChannel:'4.0', previewMotionThread:previewThread };
  await back();
  assert.equal(trialButton(),null);
  document.documentElement.setAttribute('data-look','next');
  for (const [channel,id] of [['3.5',previewThread],['4.0',undefined],['4.0','steward'],['4.0','sess_123'],['4.0',[previewThread]],['4.0',previewThread+'/']]) {
    status.previewChannel = channel;
    status.previewMotionThread = id;
    await back();
    assert.deepEqual(page.buttons(),[t('stewardShell.chat.connectModel')]);
  }
  status.previewMotionThread = previewThread;
  await back();
  assert.equal(page.input.disabled,true);
  assert.deepEqual(page.buttons(),[t('stewardShell.chat.connectModel'),t('look.shelf.trialOpen')]);
  assert.ok(page.feed.textContent.includes(t('hl.drag.start')));
  words = en;
  try {
    dispatchEvent(new Event('i18n:change'));
    assert.equal(trialButton().textContent,en['look.shelf.trialOpen']);
    assert.ok(page.feed.textContent.includes(en['hl.drag.start']));
    status.previewMotionThread = '';
    trialButton().click();
    assert.deepEqual(page.opened,[]);
    await back();
    assert.equal(trialButton(),null);
  } finally { words = zh; }
});

async function previewGate(connected = false) {
  document.documentElement.setAttribute('data-look','next');
  if (!connected) page.state.config.providers = [];
  page.state.status = { previewChannel:'4.0', previewMotionThread:previewThread };
  await back();
  page.calls.length = 0;
  const pane = make('div',{ id:'toolPane' }), results = make('button',{ id:'lookResultBtn' });
  const shelf = make('section',{ cls:'look-works',into:pane }), expand = make('button',{ cls:'look-shelf-expand',into:shelf });
  const actions = [];
  results.onclick = () => { actions.push('results'); results.setAttribute('aria-expanded','true'); pane.dataset.sideView = 'result'; };
  expand.onclick = () => actions.push('gallery');
  const opening = Promise.withResolvers();
  page.openThread = () => opening.promise;
  return { actions,pane,results,shelf,expand,opening };
}

test('the connected welcome opens the motion gallery while keeping the draft, files and destination', async () => {
  const { actions,shelf,opening } = await previewGate(true);
  const open = trialButton();
  assert.ok(page.feed.querySelector('.steward-examples'));
  assert.equal(page.input.disabled,false);
  assert.equal(open.textContent,t('look.shelf.trialOpen'));
  open.focus();
  await back();
  assert.equal(document.activeElement,trialButton());
  assert.deepEqual([page.opened,page.calls,page.posts],[[],[],[]]);
  await pick('Weekly'); await attach('draft.txt'); type('unsubmitted');
  const draft = () => [page.input.value,page.tray(),page.target()];
  const before = draft();
  page.calls.length = 0;
  open.click(); leave();
  page.state.currentSession = { id:previewThread };
  shelf.dataset.sessionId = previewThread;
  opening.resolve();
  await tick();
  assert.deepEqual(actions,['results','gallery']);
  assert.deepEqual([page.opened,page.calls,page.posts],[[previewThread],[],[]]);
  assert.deepEqual(draft(),before);
});

test('the connected motion invitation follows the sample and model without replacing the welcome', async () => {
  const welcome = page.feed.querySelector('.steward-examples');
  const status = page.state.status = { previewChannel:'4.0', previewMotionThread:previewThread };
  await back();
  assert.equal(trialButton(),null);
  document.documentElement.setAttribute('data-look','next');
  for (const id of ['steward',previewThread,undefined,previewThread]) {
    status.previewMotionThread = id;
    await back();
    assert.equal(page.feed.querySelectorAll('.look-motion-trial').length,id === previewThread ? 1 : 0);
    assert.equal(page.feed.querySelector('.steward-examples'),welcome);
  }
  const { providers } = page.state.config;
  page.state.config.providers = [];
  await back();
  assert.deepEqual(page.buttons(),[t('stewardShell.chat.connectModel'),t('look.shelf.trialOpen')]);
  page.state.config.providers = providers;
  await back();
  assert.ok(page.feed.querySelector('.steward-examples'));
  assert.deepEqual(page.buttons(),[t('look.shelf.trialOpen')]);
  assert.equal(page.feed.querySelectorAll('.look-motion-trial').length,1);
  status.previewChannel = '3.5';
  await back();
  assert.equal(trialButton(),null);
  assert.deepEqual([page.posts,page.opened],[[],[]]);
});

test('a look change with an active conversation only changes the welcome invitation', async () => {
  await previewGate(true);
  page.history.push(stored('2026-12-24T01:00:00.000Z',{ say:'Existing reply.' }));
  await page.conversation.appendSince('');
  const last = page.feed.lastElementChild;
  assert.match(last.textContent,/Existing reply/);
  type('unfinished draft');
  for (const look of ['classic','next']) {
    document.documentElement.setAttribute('data-look',look);
    document.dispatchEvent(new Event('ruyi:look'));
    dispatchEvent(new Event('i18n:change'));
    assert.equal(page.feed.querySelectorAll('.look-motion-trial').length,look === 'next' ? 1 : 0);
    assert.equal(page.feed.lastElementChild,last);
    assert.equal(last.querySelector('.look-motion-trial'),null);
    assert.equal(page.input.value,'unfinished draft');
  }
  assert.deepEqual([page.posts,page.opened],[[],[]]);
});

test('opening the offline gallery waits for the sample view and its own shelf exactly once', async () => {
  const { actions,shelf,expand,opening } = await previewGate();
  const open = trialButton();
  open.click(); open.click();
  assert.equal(open.disabled,true);
  assert.deepEqual(page.opened,[previewThread]);
  page.state.currentSession = { id:previewThread };
  opening.resolve(previewThread);
  await tick();
  assert.deepEqual(actions,[]);
  shelf.dataset.sessionId = 'sess_1111111111111111';
  leave();
  document.dispatchEvent(new Event('ruyi:thread-shown'));
  assert.deepEqual(actions,['results']);
  shelf.dataset.sessionId = previewThread;
  document.dispatchEvent(new Event('ruyi:thread-shown'));
  document.dispatchEvent(new Event('ruyi:thread-shown'));
  assert.deepEqual(actions,['results','gallery']);
  assert.equal(document.activeElement,expand);
  assert.equal(open.disabled,false);
  assert.deepEqual([page.calls,page.posts],[[],[]]);
});

for (const change of ['failure','another thread','key','pointer','same shelf']) test('a delayed motion preview respects '+change, async () => {
  const { actions,pane,results,shelf,opening } = await previewGate();
  const open = trialButton();
  open.click();
  if (change === 'failure') {
    opening.reject(new Error('offline'));
    await tick();
    assert.equal(open.disabled,false);
    assert.ok(page.feed.textContent.includes(t('look.work.unavailable')));
  } else {
    leave();
    page.state.currentSession = { id:change === 'another thread' ? 'sess_1111111111111111' : previewThread };
    results.setAttribute('aria-expanded','true');
    pane.dataset.sideView = 'result';
    shelf.dataset.sessionId = previewThread;
    if (change === 'key' || change === 'pointer') document.dispatchEvent(new Event(change === 'key' ? 'keydown' : 'pointerdown'));
    opening.resolve(previewThread);
    await tick();
  }
  assert.deepEqual(actions,change === 'same shelf' ? ['gallery'] : []);
  assert.deepEqual([page.calls,page.posts],[[],[]]);
});

const gateProvider = (id, options = {}) => ({ id, type: 'openai-compat', baseUrl: 'https://test.invalid', model: 'default-' + id, ...options });
async function engineGate(config, save = () => true) {
  const writes = [];
  await world({
    openStewardPanel: section => page.opened.push(section),
    setStewardProvider: async (stewardProviderId, stewardModel) => {
      const patch = { stewardProviderId, stewardModel };
      writes.push(patch);
      if (!await save()) return false;
      Object.assign(page.state.config, patch);
      return true;
    },
  });
  Object.assign(page.state.config, { activeProvider: 'claude-cli', stewardModel: 'stale-model' }, config);
  await back();
  return writes;
}

test('mixed providers cannot bypass the gate through an ASR override or default, but custom and legacy models work', async () => {
  const { stewardEngineReady } = await load('steward-conversation.js');
  const mixed = gateProvider('mixed', { model:'voice', models:[{id:'voice',caps:['asr']}, {id:'stream',caps:['asr-stream']}, 'old-text'] });
  const cfg = { activeProvider:'mixed', providers:[mixed] };
  assert.equal(stewardEngineReady(cfg), false);
  assert.equal(stewardEngineReady({...cfg, stewardModel:'stream'}), false);
  assert.equal(stewardEngineReady({...cfg, stewardModel:'hand-typed'}), true);
  assert.equal(stewardEngineReady({...cfg, stewardModel:'old-text'}), true);
  const writes = await engineGate({...cfg, stewardModel:'stream', stewardFallbacksV1:[
    { providerId:'mixed',model:'' }, { providerId:'mixed',model:'stream' }, { providerId:'mixed',model:'old-text' },
  ]});
  assert.deepEqual(writes, []);
  assert.equal(page.input.disabled, true);
  page.press('用 mixed · old-text'); await tick();
  assert.deepEqual(writes, [{ stewardProviderId:'mixed', stewardModel:'old-text' }]);
  assert.equal(page.input.disabled, false);
  assert.deepEqual(page.posts, []);
});

test('the steward gate excludes embedding-only services and embedding overrides even on a mixed provider', async () => {
  const { stewardEngineReady } = await load('steward-conversation.js');
  const vector = {id:'vec',caps:['embedding']};
  const providers = [
    gateProvider('only',{model:'vec',models:[vector]}),
    gateProvider('no-text',{model:'vec',models:[vector,{id:'speech',caps:['asr']}]}),
    gateProvider('mixed',{model:'vec',models:[vector,{id:'writer',caps:['audio-input']}]}),
    gateProvider('other'),
  ];
  for (const activeProvider of ['only','no-text','mixed']) assert.equal(stewardEngineReady({activeProvider,providers}),false);
  assert.equal(stewardEngineReady({activeProvider:'only',providers,stewardModel:'custom'}),false);
  assert.equal(stewardEngineReady({activeProvider:'mixed',providers,stewardModel:'custom-embedding-name'}),true);
  const slots = [{providerId:'only',model:'custom'}, {providerId:'mixed',model:'vec'}, {providerId:'mixed',model:'writer'}];
  const writes = await engineGate({providers,activeProvider:'mixed',stewardModel:'vec',stewardFallbacksV1:slots});
  assert.deepEqual(writes,[]);
  assert.deepEqual(page.buttons(),['用 mixed · writer','去设置']);
  page.press('用 mixed · writer'); await tick();
  assert.deepEqual(writes,[{stewardProviderId:'mixed',stewardModel:'writer'}]);
  assert.equal(page.input.disabled,false);
  const fresh = await engineGate({providers});
  assert.deepEqual(page.buttons(),['改用「other」','去设置']);
  assert.deepEqual(fresh,[]);
  assert.deepEqual(page.posts,[]);
});

test('the steward gate waits for a click, then saves the first eligible backup and its actual model on the steward alone', async () => {
  const providers = [gateProvider('unselected'), gateProvider('toolbox-demo'), gateProvider('off', { enabled: false }),
    gateProvider('speech', { models: [{ id: 'talk', caps: ['asr-stream'] }] }), gateProvider('empty', { baseUrl: '' }),
    gateProvider('blank', { model: '' }), gateProvider('a', { label: 'Gateway A' }), gateProvider('b')];
  const slots = ['missing', 'toolbox-demo', 'off', 'speech', 'empty', 'blank', 'a', 'b'].map(providerId => ({ providerId, model: providerId === 'a' ? 'custom' : '' }));
  const writes = await engineGate({ providers, activeProvider: 'unselected', stewardProviderId: 'gone', stewardFallbacksV1: slots });
  const label = '用 Gateway A (a) · custom';
  assert.deepEqual(page.buttons(), [label, '去设置']);
  assert.equal(page.input.disabled, true);
  assert.deepEqual(writes, []);
  assert.match(page.feed.textContent, /全局设置保持不变/);
  page.press(label); await tick();
  assert.deepEqual(writes, [{ stewardProviderId: 'a', stewardModel: 'custom' }]);
  assert.equal(page.state.config.activeProvider, 'unselected');
  assert.deepEqual(page.state.config.stewardFallbacksV1, slots);
  assert.deepEqual(page.posts, []);
  assert.equal(page.input.disabled, false);
});

test('the gate follows backup order and model defaults, rechecks stale offers and keeps save failures retryable', async () => {
  const a = gateProvider('a'), b = gateProvider('b', { model: '', models: [{ id: 'picked' }] });
  let tries = 0;
  const writes = await engineGate({ activeProvider: '', providers: [a, b], stewardFallbacksV1: [{ providerId: 'a' }, { providerId: 'b' }] }, () => {
    tries += 1;
    if (tries === 1) throw new Error('https://hidden.invalid');
    return tries > 2;
  });
  page.state.config.stewardFallbacksV1.reverse();
  page.press('用 a · default-a'); await tick();
  assert.deepEqual(writes, []);
  assert.match(page.feed.textContent, /候选模型已变化/);
  await back();
  assert.deepEqual(page.buttons(), ['用 b · picked', '去设置']);
  for (let i = 0; i < 2; i++) {
    page.press('用 b · picked'); await tick();
    assert.match(page.feed.textContent, /管家模型未保存/);
    assert.doesNotMatch(page.feed.textContent, /hidden.invalid/);
    assert.equal(page.input.disabled, true);
    assert.equal(page.state.config.stewardModel, 'stale-model');
  }
  page.press('用 b · picked'); await tick();
  assert.equal(writes.length, 3);
  assert.deepEqual(writes.at(-1), { stewardProviderId: 'b', stewardModel: 'picked' });
  assert.equal(page.input.disabled, false);
  assert.deepEqual(page.posts, []);
});

test('a CLI primary without backups offers a chat service, clears the old model and skips speech-only and mixed ASR defaults', async () => {
  const providers = [gateProvider('voice', { models: [{ id: 'voice', caps: ['asr'] }] }),
    gateProvider('mixed', { model: 'asr', models: [{ id: 'asr', caps: ['asr'] }, { id: 'chat' }] }), gateProvider('chat')];
  const writes = await engineGate({ providers });
  assert.deepEqual(page.buttons(), ['改用「chat」', '去设置']);
  page.press('改用「chat」'); await tick();
  assert.deepEqual(writes, [{ stewardProviderId: 'chat', stewardModel: '' }]);
  assert.equal(page.state.config.activeProvider, 'claude-cli');
  assert.deepEqual(page.posts, []);
});

test('unavailable explicit backups do not suggest an unrelated service, including when the gate is in English', async () => {
  words = en;
  try {
    const writes = await engineGate({ providers: [gateProvider('other')], stewardFallbacksV1: [{ providerId: 'gone' }] });
    assert.deepEqual(page.buttons(), [en['stewardShell.chat.openSettings']]);
    assert.match(page.feed.textContent, /backups are unavailable/);
    page.press(page.buttons()[0]); await tick();
    assert.deepEqual(page.opened, ['']);
    assert.deepEqual(writes, []);
    assert.deepEqual(page.posts, []);
  } finally { words = zh; }
});

test('dispatch and backup receipts keep the same routes on live delivery and after reload', async () => {
  const at = '2026-12-24T01:00:00.000Z';
  const frame = {
    switches: [
      { from: 'Gateway A', fromProtocol: 'chat', to: 'Gateway B', protocol: 'responses', model: 'gpt-5.4', status: 429 },
      { from: 'Gateway X', to: 'Gateway Y', status: 403, reason: 'refused' }, { from: 'Gateway Y', to: 'Gateway Z', status: 429, reason: 'credit' }, { from: 'Gateway Z', to: 'Gateway B', status: 401 },
      { from: 'Gateway B', fromProtocol: 'responses', to: 'Gateway C', protocol: 'anthropic', model: 'claude-sonnet-4-6', status: 503 },
    ],
    actions: [
      { tool: 'steward_thread_new', args: { model: 'requested' }, label: 'Done!', result: {
        ok: true, dispatch: 'accepted', tier: 'strong', engine: { providerId: 'work-api', model: 'vendor/model:free' } } },
      { tool: 'steward_quick_ask', result: {
        ok: true, dispatch: 'accepted', tier: 'fast', engine: { providerId: 'quick-api', model: 'quick-v2' } } },
      { tool: 'steward_thread_continue', result: { ok: true, dispatch: 'accepted' } },
    ],
  };
  const read = () => ({
    summary: page.feed.querySelector('[data-receipt="backup"] summary').textContent,
    switches: page.feed.querySelectorAll('[data-receipt="backup"] div').map(line => line.textContent),
    actions: page.feed.querySelectorAll('[data-dispatch="accepted"]').map(line => line.textContent),
  });
  await say('Go');
  const count = page.calls.length;
  page.streams[0].reply({ createdAt: at, ...frame }); await tick();
  const live = read();
  assert.match(live.summary, /HTTP 503.*服务暂不可用.*Gateway C · claude-sonnet-4-6 · Anthropic Messages/);
  assert.match(live.switches[0], /Gateway A · Chat Completions · HTTP 429 请求限流 → Gateway B · gpt-5\.4 · Responses API/);
  assert.match(live.switches.slice(1, 4).join('|'), /HTTP 403 拒绝访问.*\|.*HTTP 429 余额不足.*\|.*HTTP 401 拒绝访问/);
  assert.equal(live.actions.length, 3);
  assert.match(live.actions[0], /新开线程.*本次请求已受理.*强档 · work-api · vendor\/model:free/);
  assert.match(live.actions[1], /开线程去查.*本次请求已受理.*快速档 · quick-api · quick-v2/);
  assert.match(live.actions[2], /接着办.*本次请求已受理/);
  assert.doesNotMatch(live.actions.join(' '), /已办|做成了|Done!|requested/);
  const row = page.feed.querySelector('[data-dispatch="accepted"]').parentNode;
  row.querySelector('.steward-why-btn').click();
  const why = row.querySelector('.steward-why-pop').textContent;
  for (const line of live.actions) assert.ok(why.includes(line), why);
  assert.equal(page.calls.length, count, 'reading a route does not fetch a provider or its models');
  page.history.push(stored(at, frame));
  await open();
  assert.deepEqual(read(), live);
  try {
    words = en;
    await open();
    const english = read();
    assert.match(english.actions[0], /Request accepted.*Strong · work-api · vendor\/model:free/);
    assert.match(english.summary, /HTTP 503 Service unavailable.*Gateway C/);
    assert.doesNotMatch(english.actions.join(' '), /Done|\p{Script=Han}/u);
  } finally { words = zh; }
});

test('older, incomplete or unsafe route records do not claim completion, infer a protocol or expose secrets', async () => {
  page.history.push(stored('2026-12-24T01:00:00.000Z', {
    switches: [
      { from: 'Old', to: 'Offline backup', model: 'older', status: 0 },
      { from: 'https://user:password@private.invalid', to: '<img src=x>', protocol: 'unknown-secret',
        model: 'sk-test-DO-NOT-SHOW', status: '503 private-token', error: 'private-error' },
    ],
    actions: [
      { tool: 'steward_thread_new', result: { ok: true } },
      { tool: 'steward_quick_ask', result: { ok: true, dispatch: 'accepted', tier: 'private-tier',
        engine: { providerId: 'Bearer private-token', model: 'https://private.example/model', baseUrl: 'private-endpoint' } } },
      { tool: 'steward_thread_new', result: { ok: false, dispatch: 'accepted', error: 'not_found', engine: { model: 'failed-model' } } },
      { tool: 'steward_thread_new', result: { dispatch: 'accepted', engine: { model: 'uncertain-model' } } },
    ],
  }));
  await page.conversation.appendSince('');
  const box = page.feed.querySelector('[data-receipt="backup"]');
  assert.match(box.textContent, /连接失败.*Offline backup · older/);
  assert.equal(box.querySelector('img'),null);
  assert.equal(page.feed.querySelectorAll('[data-dispatch="accepted"]').length,1);
  const actions = page.feed.querySelectorAll('[data-receipt="action"]');
  assert.match(actions[0].textContent, /收到回执/);
  assert.match(actions[1].textContent, /名称已隐藏/);
  assert.equal(actions[2].dataset.receiptState,'failed');
  assert.equal(actions[3].dataset.receiptState,'no_receipt');
  assert.doesNotMatch(page.feed.textContent, /https?:|private|<img|sk-test|503|unknown-secret|failed-model|uncertain-model|做成了|Chat Completions/);
});

test('an organization-level Claude 403 offers only model settings live and on reload', async () => {
  const at = '2026-12-24T01:00:00.000Z', errorClass = 'provider_misconfigured';
  await world({ openStewardPanel: () => {} });
  const message = "This organization can't receive replies from Claude right now. An Admin of this organization can find the next step ...";
  const raw = 'HTTP 403: ' + JSON.stringify({error:{type:'permission_error', message}});
  await say('Go');
  page.streams[0].reply({ createdAt:at, say:'', error:'steward.turn_failed', message:raw, errorClass });
  await tick();
  const check = () => {
    const row = page.feed.lastElementChild;
    assert.match(row.textContent, /组织.*Claude.*HTTP 403.*对话已保留.*管理员.*有权使用的模型/);
    assert.doesNotMatch(row.textContent, /Admin|重试|密钥|Claude Code/);
    assert.deepEqual(page.buttons(row), [t('error.turn.openProviders')]);
    return row.querySelector('.steward-say').textContent;
  };
  const live = check();
  page.history.push({ role:'assistant', content:raw, createdAt:at, segments:[{ type:'error', text:raw, errorClass }] });
  await open();
  assert.equal(check(), live);
});

test('a failed backup points to the actual provider both live and on reload, without displaying the gateway response', async () => {
  const panels = [], at = '2026-12-24T01:00:00.000Z';
  await world({ openStewardPanel: (...args) => panels.push(args) });
  const providerId = 'actual-service', errorClass = 'provider_misconfigured';
  const raw = '[Primary 请求失败] HTTP 401: {"error":{"message":"sk-test-secret https://private.example"}}';
  const switches = [{ from: 'Primary', fromProtocol: 'responses', to: 'Backup', providerId, model:'alt', protocol:'anthropic', status: 429 }];
  await say('try');
  page.streams[0].reply({ createdAt:at, say:'', error:'steward.turn_failed', message:raw, providerId, errorClass, switches });
  await tick();
  const check = async () => {
    const row = page.feed.lastElementChild;
    const say = row.querySelector('.steward-say');
    assert.match(say.textContent,/Backup.*密钥.*HTTP 401/);
    assert.match(row.querySelector('summary').textContent,/HTTP 429.*已尝试备选 Backup · alt · Anthropic Messages/);
    assert.doesNotMatch(row.textContent + say.title, /sk-test|https?:|private|请求失败|回答了/);
    page.press(t('error.turn.fixKey'), row); await tick();
    assert.deepEqual(panels.pop(), ['providers',providerId]);
    return say.textContent;
  };
  const live = await check();
  page.history.push({ role:'assistant', content:raw, createdAt:at, providerId, switches, segments:[{ type:'error', text:raw, errorClass }] });
  await open();
  assert.equal(await check(),live);
  assert.ok(!page.buttons().includes(t('stewardShell.chat.retry')), 'no retry with lost attachments or an unknown user prompt');
});

test('when the steward loses its reply after starting a thread, live and history offer the thread instead of another request', async () => {
  const at = '2026-12-24T01:00:00.000Z';
  const actions = [{tool:'steward_thread_new',result:{ok:true,sessionId:'sess_T',dispatch:'accepted',tier:'strong',
    engine:{providerId:'actual-child',model:'child-model'}}}];
  const failure = {providerId:'answerer',errorClass:'provider_error',message:'HTTP 503: private-error'};
  const check = async () => {
    const row = page.feed.lastElementChild;
    const line = row.querySelector('[data-dispatch="accepted"]');
    assert.match(line.textContent,/本次请求已受理.*actual-child · child-model/);
    assert.match(row.querySelector('.steward-say').textContent,/answerer.*HTTP 503.*避免重复派发/);
    assert.doesNotMatch(row.textContent,/private-error|做成了|再重试/);
    assert.deepEqual(page.buttons(row),[t('stewardShell.chat.openThread')]);
    page.press(t('stewardShell.chat.openThread'), row); await tick();
    assert.equal(page.opened.pop(),'sess_T');
    assert.equal(page.posts.length,1);
    return line.textContent;
  };
  await say('go');
  page.streams[0].reply({createdAt:at,say:'',error:'steward.turn_failed',actions,...failure}); await tick();
  const live = await check();
  page.history.push({role:'assistant',createdAt:at,content:'{"say":""}',providerId:failure.providerId,stewardReceipts:actions,
    segments:[{type:'error',text:failure.message,errorClass:failure.errorClass}]});
  await open();
  assert.equal(await check(),live);
  page.history.push({role:'assistant',createdAt:'2026-12-24T01:01:00.000Z',content:'HTTP 503: private-error',
    providerId:failure.providerId,stewardReceipts:actions});
  await page.conversation.appendSince(at);
  assert.equal(page.feed.querySelectorAll('[data-dispatch="accepted"]').length,2,'a repeated provider error cannot hide an accepted request');
});

test('provider settings follow the switch id, with name lookup only for legacy failures', async () => {
  const panels = [];
  await world({ openStewardPanel: (...args) => panels.push(args) });
  page.state.config.providers.push({ id:'alternate', label:'Gateway' });
  await say('try');
  page.streams[0].reply({ say:'', error:'steward.turn_failed', errorClass:'provider_error', message:'HTTP 404: private-detail',
    switches:[{from:'Primary',to:'Gateway',providerId:'alternate',status:503,model:'a'}] });
  await tick();
  page.press(t('error.turn.openProviders')); await tick();
  assert.deepEqual(panels.pop(),['providers','alternate']);
  assert.doesNotMatch(page.feed.textContent,/private-detail/);
  await say('legacy');
  page.streams[1].reply({ say:'', error:'steward.turn_failed', errorClass:'provider_misconfigured', message:'[Gateway 请求失败] HTTP 401: private-detail' });
  await tick();
  page.press(t('error.turn.fixKey')); await tick();
  assert.deepEqual(panels.pop(),['providers','alternate']);
  assert.ok(!page.feed.lastElementChild.querySelector('[data-receipt="backup"]'));
});

test('a launch from history carries the original index and a persisted receipt retires only that proposal', async () => {
  const at = '2026-12-24T01:00:00.000Z';
  const acts = [{kind:'dismiss',label:'No'}, {kind:'tool',tool:'steward_thread_new',label:'Delegate',args:{title:'Work'}},
    {kind:'tool',tool:'steward_quick_ask',label:'Ask quickly',args:{question:'How many?'}}];
  const result = {ok:true,sessionId:'sess_T',dispatch:'accepted',engine:{providerId:'answer',model:'quick'},tier:'fast'};
  page.history.push(stored(at,{acts}));
  page.act = () => ({ok:true,kind:'tool',result,replayed:true});
  await page.conversation.appendSince('');
  assert.deepEqual(page.buttons(),['Delegate','Ask quickly']);
  page.press('Ask quickly'); await tick();
  const posted = () => page.calls.filter(([route,body]) => route === '/api/steward/act' && body.act).map(([,body])=>body);
  assert.deepEqual(posted(),[{act:acts[2],origin:{createdAt:at,index:2}}]);
  const immediately = page.feed.querySelector('[data-dispatch="accepted"]').textContent;
  assert.match(immediately,/本次请求已受理.*answer · quick/);
  page.history[0].steward.actions = [{tool:'steward_quick_ask',originIndex:2,result}];
  localStorage.removeItem('wcw.stewardPressedActs');
  await open();
  assert.equal(page.feed.querySelector('[data-dispatch="accepted"]').textContent,immediately);
  assert.ok(page.buttons().includes('Delegate'));
  assert.ok(!page.buttons().includes('Ask quickly'));
  page.press(t('stewardShell.chat.openThread')); await tick();
  assert.deepEqual(page.opened,['sess_T']);
  assert.equal(posted().length,1);
});

test('a persisted launch with unknown start state offers a link and never presents the proposal again', async () => {
  const act = { kind:'tool',tool:'steward_thread_new',args:{title:'Work'},label:'Start work' };
  const reply = {acts:[act],actions:[{tool:act.tool,originIndex:0,
    result:{ok:false,created:true,sessionId:'sess_T',reason:'launch_unconfirmed'}}]};
  await say('go');
  page.streams[0].reply(reply); await tick();
  assert.deepEqual(page.buttons(),[t('stewardShell.chat.openThread')]);
  assert.ok(!page.feed.querySelector('[data-dispatch="accepted"]'));
  page.history.push(stored('2026-12-24T01:00:00.000Z',reply));
  await open();
  assert.deepEqual(page.buttons(),[t('stewardShell.chat.openThread')]);
  assert.match(page.feed.textContent,/启动状态待确认/);
});

test('a pressed launch button describes the accepted request using the returned model', async () => {
  page.act = () => ({ ok:true, result:{ ok:true, dispatch:'accepted', tier:'fast', engine:{providerId:'returned',model:'selected'} } });
  await say('Go');
  page.streams[0].reply({ acts:[{kind:'tool',tool:'steward_thread_new',args:{model:'suggested'},label:'Launch it'}] }); await tick();
  page.press('Launch it'); await tick();
  const posted = page.calls.find(([route,body]) => route === '/api/steward/act' && body.act)[1];
  assert.equal(posted.origin.index,0);
  assert.equal(posted.origin.createdAt,page.feed.lastElementChild.dataset.createdAt);
  assert.equal(posted.act.label,'Launch it');
  const receipt = page.feed.querySelector('.steward-receipt').textContent;
  assert.match(receipt,/本次请求已受理.*returned · selected/);
  assert.doesNotMatch(receipt,/做了|已办|suggested/);
});

test('on the English page the receipts and the buttons that the server names are English, on the Chinese page as before', async () => {
  const server = require('../../ruyi-workbench/app/server.js');
  const HELD = { ok: false, error: 'propose_required', reason: 'confirm_required' }, SAFE = /\p{Script=Han}/u;
  const settings = { patch: { schedulerEnabledV1: true, permissionMode: 'plan' } }, secret = { patch: { schedulerEnabledV1: false, openaiApiKey: 'sk-abcdefghijklmnop' } };
  const tools = [['steward_thread_new', { title: 'Letter' }], ['steward_quick_ask', { question: 'When?' }], ['steward_decide', { action: 'allow', sessionId: 'sess_T' }]];
  const label = (tool, args) => server.stewardActLabel(tool, args);
  assert.equal(label('steward_quick_ask', {}), '开线程去查', 'no tool is only called "do it"');
  const actions = tools.map(([tool, args]) => ({ tool, args, label: label(tool, args), result: { ok: true } }));
  const acts = server.stewardDowngradeActions([settings, secret].map(args => ({ tool: 'steward_config_set', args, label: label('steward_config_set', args), result: HELD })), []);
  acts.push(...server.stewardDowngradeActions([{ tool: 'steward_thread_continue', args: { sessionId: 'sess_T', message: 'go on' }, label: label('steward_thread_continue', {}), result: HELD }], []));
  acts.push({ kind: 'tool', tool: 'steward_thread_new', args: {}, label: '按我说的开一条' });   // words of the model, which speaks the language of the person
  assert.doesNotMatch(JSON.stringify(acts), /sk-abcdefghijklmnop.*sk-abcdefghijklmnop/, 'the key stands in the arguments, nowhere in the words');
  const drawn = async () => { page.streams.length = 0; await say('go'); page.streams[0].reply({ actions, acts }); await tick(); const row = page.feed.lastElementChild; return { row, receipts: row.querySelectorAll('[data-receipt="action"]').map(line => line.textContent), buttons: page.buttons(row) }; };
  try {
    words = en;
    const { row, receipts, buttons } = await drawn();
    assert.equal(receipts.length, 3);
    for (const line of receipts) assert.doesNotMatch(line, SAFE);
    assert.match(receipts[0], /Open a thread/); assert.match(receipts[2], /Done: Allow /);
    assert.deepEqual(buttons, ['Turn on scheduled tasks (2 settings in all)', 'Turn off scheduled tasks (2 settings in all)', 'Carry on', '按我说的开一条']);
    page.press(buttons[1], row); await tick();
    const asked = document.body.querySelectorAll('.modal-backdrop li').map(line => line.textContent);
    assert.deepEqual(asked, ['Turn off scheduled tasks (schedulerEnabledV1 = false)', 'openaiApiKey = ••••'], 'it asks first, and shows no key');
    words = zh;
    const chinese = await drawn();
    assert.match(chinese.receipts[0], /新开线程/);
    assert.deepEqual(chinese.buttons.slice(0, 3), ['打开定时任务 等 2 项', '关闭定时任务 等 2 项', '接着办']);
  } finally { words = zh; }
});

test('on the English page a button says what it really does, and the words of the steward stay', async () => {
  const server = require('../../ruyi-workbench/app/server.js'), HELD = { ok: false, error: 'propose_required', reason: 'confirm_required' };
  const held = (tool, args) => server.stewardDowngradeActions([{ tool, args, label: server.stewardActLabel(tool, args), result: HELD }], []);
  const reply = acts => server.stewardParseReply(JSON.stringify({ say: 'x', why: '', actions: [], acts })).acts;
  const drawn = async frame => { page.streams.length = 0; await say('go'); page.streams[0].reply(frame); await tick(); const row = page.feed.lastElementChild; return { buttons: page.buttons(row), receipts: row.querySelectorAll('[data-receipt="action"]').map(line => line.textContent) }; };
  const wake = { sessionId: 'sess_T', message: 'go on' };
  try {
    words = en;
    // An argument the tool does not know must not name the button.
    for (const action of ['pause', 'deny', 'constructor', 'toString']) {
      const [act] = held('steward_schedule_delete', { id: 'sch_1', action });
      assert.ok(act, 'the button is there');
      assert.deepEqual((await drawn({ acts: [act] })).buttons, ['Delete this scheduled task'], action);
    }
    // What the model wrote stays, whatever is in it, and it cannot claim to be the server.
    const own = reply([{ kind: 'tool', tool: 'steward_thread_continue', args: wake, label: 'Open 周报', named: true, answer: 'x' }, { kind: 'dismiss' }]);
    assert.deepEqual([own[0].named, own[0].answer, own[1].named], [undefined, undefined, true]);
    assert.deepEqual((await drawn({ acts: own })).buttons, ['Open 周报', 'Got it']);
    // Two answers to one question can be told apart.
    const answers = ['保留旧报表', '全部删除'].map(answer => ({ kind: 'tool', tool: 'steward_decide', args: { action: 'answer', answer }, named: true, answer, label: '回答：' + answer, confirm: 'decide', confirmFields: [], confirmItems: [answer] }));
    assert.deepEqual((await drawn({ acts: answers })).buttons, ['Answer: 保留旧报表', 'Answer: 全部删除']);
    // Receipts: what was decided, which kind of command was let through and where, and nothing in the past tense that did not happen.
    const row = (tool, args, result, more = {}) => ({ tool, args, label: server.stewardActLabel(tool, args), result, ...more });
    const { receipts } = await drawn({ actions: [row('steward_decide', { action: 'deny' }, { ok: true }), row('steward_run_action', { action: 'stop' }, { ok: true }), row('steward_schedule_delete', {}, { ok: false, error: 'not_found' }),
      row('steward_decide', { action: 'allow' }, { ok: true, exemptDelegation: { categories: ['delete_data', 'outbound_send'], labels: ['删除数据', '对外发送'] } }, { label: '代批「删除数据」「对外发送」 · 线程「Backup」', about: 'Backup' })] });
    assert.match(receipts[0], /Done: Deny /); assert.match(receipts[1], /Done: Stop /); assert.match(receipts[2], /Delete this scheduled task/); assert.doesNotMatch(receipts[2], /Deleted/);
    assert.match(receipts[3], /Approved for you: .+, .+ · thread “Backup”/); assert.doesNotMatch(receipts[3], /\p{Script=Han}/u);
    // 4.0: what he did by himself with a free hand, in the language of the page.
    const { receipts: himself } = await drawn({ actions: [row('steward_decide', { action: 'allow' }, { ok: true, byHimself: 'allow' }, { label: '替你同意了一步 · 线程「Backup」', about: 'Backup' }), row('steward_thread_continue', {}, { ok: true, byHimself: 'answer' }, { label: '替你答了一个问题 · 线程「Backup」' }), row('steward_thread_workspace', {}, { ok: true, byHimself: 'folder' }, { label: '换了文件夹' })] });
    assert.match(himself[0], /Said yes to one step for you · thread “Backup”/); assert.match(himself[1], /Answered a question for you · thread “Backup”/); assert.match(himself[2], /Changed the folder/); assert.doesNotMatch(himself.join(), /\p{Script=Han}/u);
    // A receipt about the permission says what was changed; one from before the thread's name was sent along still names it.
    const { receipts: more } = await drawn({ actions: [row('steward_thread_permission', { sessionId: 'sess_T', capabilities: { watch: false } }, { ok: true }), row('steward_thread_permission', { sessionId: 'sess_T', permissionMode: 'plan' }, { ok: true }),
      { tool: 'steward_decide', args: { action: 'allow' }, label: '代批「删除数据」 · 线程「Backup」', result: { ok: true, exemptDelegation: { categories: ['delete_data'], labels: ['删除数据'] } } }] });
    assert.match(more[0], /Done: Stop watching it /); assert.match(more[1], /Done: Switch it to /); assert.match(more[2], /thread “Backup”/);
    // Long answers: cut with a sign, and never cut to the same words.
    const long = require('../lib/server-internals').loadServerInternals(['stewardNameAnswers']).stewardNameAnswers([['Delete the old reports and keep the new ones', ''], ['Delete the old reports and the new ones', ''], ['Yes', '']].map(([answer, label]) => ({ kind: 'tool', tool: 'steward_decide', args: { action: 'answer' }, answer, label })));
    assert.equal(new Set(long.map(act => act.label)).size, 3); assert.deepEqual(long.map(act => act.label.includes('…')), [true, true, false]); assert.match(long[0].label, /keep/);
    assert.deepEqual((await drawn({ acts: long })).buttons, long.map(act => act.label));
    assert.equal(page.feed.lastElementChild.querySelectorAll('.steward-act')[0].title, 'Delete the old reports and keep the new ones');
    // An empty value is said in the language of the page.
    const [empty] = held('steward_config_set', { patch: { schedulerEnabledV1: true, permissionMode: '' } });
    assert.doesNotMatch((await drawn({ acts: [empty] })).buttons[0], /\p{Script=Han}/u);
    assert.deepEqual(empty.confirmRows.map(one => one.value), ['true', '']);
  } finally { words = zh; }
});

test('on the English page a refusal of a button is said in English, also when the server says it in Chinese', async () => {
  const { loadServerInternals } = require('../lib/server-internals');
  const note = loadServerInternals(['stewardFailedActionNote']).stewardFailedActionNote, failed = (error, message, tool = 'steward_schedule_create') => [{ tool, label: '排上', args: {}, result: { ok: false, error, message } }];
  assert.match(note(failed('steward.busy', '这条定时任务正在跑,等它跑完再说'), true), /“schedule it”: it is busy at the moment/);
  assert.match(note(failed('invalid_request', 'title is required'), true), /“schedule it”: title is required/);
  assert.doesNotMatch(note(failed('something.new', '还没有登记的原因'), true), /\p{Script=Han}/u, 'an unknown one is not made up');
  assert.match(note(failed('steward.busy', '这条定时任务正在跑'), false), /「排上」：这条定时任务正在跑/);
  const press = async message => {
    page.act = () => ({ ok: true, kind: 'tool', result: { ok: false, error: 'invalid_request', message } });
    page.streams.length = 0; await say('go'); page.streams[0].reply({ acts: [{ kind: 'tool', tool: 'steward_schedule_create', args: { title: 'x' }, label: 'Do it' }] }); await tick();
    page.press('Do it'); await tick();
    return page.feed.lastElementChild.querySelector('.steward-act-problem').textContent;
  };
  try {
    words = en;
    assert.equal(await press('这个 playbook 还缺 2 个参数没填'), en['stewardShell.chat.errInvalidAct']);
    assert.match(await press('title is required'), /title is required/);
    words = zh;
    assert.match(await press('这个 playbook 还缺 2 个参数没填'), /还缺 2 个参数/);
  } finally { words = zh; page.act = null; }
});

test('the greeting offers to open what waits for the person, then what stopped while they were away; the report names it', async () => {
  const from = '2026-12-25T08:00:00.000Z', empty = { from, to: '2026-12-26T06:00:00.000Z', unread: [], threads: [], threadsMore: 0, did: [], still: [], tasks: [], upcoming: 0 };
  const greeted = async (state, updatedAt, away = {}, more = []) => {
    page.visit = { ok: true, newVisit: true, away: { ...empty, ...away }, visit: { startedAt: VISIT }, pending: [], threads: [...more, { sessionId: 'sess_B', title: 'Budget', state, updatedAt }] };
    await open(); return page.feed.textContent;
  };
  try {
    const line = { threads: [{ sessionId: 'sess_B', title: 'Budget', state: 'stopped', rounds: 3, failed: 1, said: 'x' }] };
    const text = await greeted('stopped', '2026-12-25T09:00:00.000Z', line, [{ sessionId: 'sess_T', title: 'Weekly', state: 'done', updatedAt: '2026-12-25T10:00:00.000Z' }]);
    assert.match(text, /Budget 做了 3 轮、1 轮没做成、现在停下了/); assert.doesNotMatch(text, /没有新事/);
    assert.ok(page.buttons().includes('打开「Budget」'), 'also when another one was done after it: ' + page.buttons());
    await greeted('stopped', '2026-12-25T07:00:00.000Z', {}, [{ sessionId: 'sess_T', title: 'Weekly', state: 'done', updatedAt: '2026-12-25T10:00:00.000Z' }]);
    assert.ok(page.buttons().includes('打开「Weekly」'), 'one that stopped before the last visit does not push itself forward');
    await greeted('stopped', '2026-12-25T09:00:00.000Z', line, [{ sessionId: 'sess_T', title: 'Weekly', state: 'needs_you', updatedAt: '2026-12-25T10:00:00.000Z' }]);
    assert.ok(page.buttons().includes('打开「Weekly」'), 'one that waits for him comes first');
    assert.match(await greeted('done', '2026-12-25T07:00:00.000Z'), /没有新事/);
  } finally { page.visit = null; }
});

// The person was here in the evening and comes back in the morning. The clock of the page and of the record goes with them.
const EVENING = Date.parse(AWAY.from), MORNING = Date.parse(AWAY.to), stamp = () => new Date().toISOString();
function evening(context) {
  context.mock.timers.enable({ apis: ['Date'], now: EVENING - 600000 });
  return ms => context.mock.timers.setTime(ms);
}
// The page is moved over, whatever it has told a moment ago.
async function moves(clock) { clock(Date.now() + 61000); document.dispatchEvent(new Event('pointermove')); await tick(); }
const standing = words => page.rows().filter(row => row.includes(words)).length;

test('the person is back and the talk before is in the archive: a sentence of the evening that did not get through goes into the box, not away', async context => {
  const clock = evening(context); await open();
  page.refuse = () => { throw new Error('the server is gone'); };
  await say('call the supplier at nine');
  assert.ok(page.buttons().includes(t('stewardShell.chat.retry')));
  page.refuse = null; page.visit = isBack(AWAY.to, { archive: { archived: 4 }, earlier: true });
  clock(MORNING); await moves(clock);
  assert.equal(page.input.value, 'call the supplier at nine');
  assert.equal(page.note(), t('chat.notSent'));
  assert.deepEqual([reports(), page.rows().length], [[1], 2], 'the page is that of the new visit: the way to earlier talk, and the report');
  assert.deepEqual(page.calls.findLast(([route]) => route === '/api/steward/visit')[1], { seen: true, startedAt: VISIT });
});

// What the person did on this page since they came back is never taken off it. Every doing in every order of events, with every keeping time of the talk.
const RENAME = { kind: 'tool', tool: 'steward_thread_rename', args: { sessionId: 'sess_T', title: 'New' }, label: 'Rename it' };
const later = () => { let give; const wait = new Promise(resolve => { give = resolve; }); return { wait, give }; };
test('returning while the first visit loads shows the new requests even after the old response arrives', async () => {
  const first = later();
  await world({ visit: first.wait });
  assert.equal(page.feed.getAttribute('aria-busy'), 'true');
  leave();
  page.visit = isBack(VISIT, { pending: [{ sessionId: 'sess_T', title: 'Weekly', summary: 'Choose a chart' }] });
  await back();
  assert.match(page.feed.textContent, /Choose a chart/);
  assert.equal(page.feed.getAttribute('aria-busy'), 'false');
  first.give(isBack(VISIT)); await tick();
  assert.match(page.feed.textContent, /Choose a chart/);
  assert.deepEqual(reports(), [0]);
});

const heard = async (words, answer) => {                    // a sentence to the steward with its answer, on the page and in the record, which has it a moment later
  await say(words); page.clock(Date.now() + 1000); page.history.push({ role: 'user', content: words, createdAt: stamp() });
  return async (acts = []) => { page.clock(Date.now() + 1000); const createdAt = stamp(); page.history.push(stored(createdAt, { say: answer, acts })); page.streams.at(-1).reply({ say: answer, createdAt, acts }); await tick(); };
};
const DOINGS = {                                            // does it; what must stand on the page; and how what was under way ends
  'words to the steward': async () => { await (await heard('stop the monthly report', 'Stopped.'))(); return { stands: ['stop the monthly report', 'Stopped.'] }; },
  'words to the steward, the answer takes long': async () => { const answer = await heard('stop the monthly report', 'Stopped.'); return { stands: ['stop the monthly report'], ends: answer, then: ['Stopped.'] }; },
  'words to the steward that do not get through': async () => { page.refuse = () => { throw new Error('gone'); }; await say('stop the monthly report'); page.refuse = null; return { stands: ['stop the monthly report', t('stewardShell.chat.streamFailed')], button: t('stewardShell.chat.retry') }; },
  'words to a thread': async () => { await pick('Weekly'); await say('shorten paragraph 2'); return { stands: ['shorten paragraph 2', t('stewardShell.chat.handedOff', { title: 'Weekly' })], button: t('stewardShell.chat.undo') }; },
  'words to a thread, on their way': async () => { const way = later(); page.act = () => way.wait; await pick('Weekly'); await say('shorten paragraph 2'); return { stands: ['shorten paragraph 2'], ends: () => way.give({ ok: true, kind: 'tool', result: { ok: true, sessionId: 'sess_T' } }), then: [t('stewardShell.chat.handedOff', { title: 'Weekly' })] }; },
  'words to a thread that are refused': async () => { page.act = () => ({ ok: true, kind: 'tool', result: { ok: false, error: 'not_found' } }); await pick('Weekly'); await say('shorten paragraph 2'); return { stands: ['shorten paragraph 2', t('stewardShell.chat.errNotFound')] }; },
  'words to a thread, no answer': async () => { page.act = () => { throw new Error('network'); }; await pick('Weekly'); await say('shorten paragraph 2'); return { stands: ['shorten paragraph 2', t('stewardShell.chat.handOffUnknown', { title: 'Weekly' })], button: t('stewardShell.chat.handOffCheck') }; },
  'a press that works': async () => { page.press('Rename it'); await tick(); return { stands: [t('stewardShell.chat.actDone', { label: 'Rename it' })] }; },
  'a press that fails': async () => { page.act = () => ({ ok: true, kind: 'tool', result: { ok: false, error: 'not_found' } }); page.press('Rename it'); await tick(); return { stands: [t('stewardShell.chat.errNotFound')] }; },
  'a press on its way': async () => { const way = later(); page.act = () => way.wait; page.press('Rename it'); await tick(); return { stands: ['Shall I?'], ends: () => way.give({ ok: true, kind: 'tool', result: { ok: true } }), then: [t('stewardShell.chat.actDone', { label: 'Rename it' })] }; },
};
const back2 = kept => isBack(AWAY.to, { newVisit: false, ...kept });
const offered = async words => { await (await heard(words, 'Shall I?'))([RENAME]); };
// The page is opened in the morning, a while into the visit: something was said before the page was loaded again.
const loaded = (clock, visit) => { clock(MORNING + 60000); return world({ clock, visit, history: [{ role: 'user', content: 'said before F5', createdAt: new Date(MORNING + 1000).toISOString() }] }); };
const ORDERS = {                                            // brings the page to where the person does something; returns what happens after it
  'the first visit is slow': async (clock, kept) => { const visit = later(); await loaded(clock, visit.wait); await offered('and the name?'); return async () => { visit.give(back2(kept)); await tick(); }; },
  'the first visit fails': async (clock, kept) => { await loaded(clock, Promise.reject(new Error('the server is still starting'))); await offered('and the name?'); return async () => { page.visit = back2(kept); await moves(clock); }; },
  'the first visit is never answered': async clock => { await loaded(clock, new Promise(() => {})); await offered('and the name?'); return () => moves(clock); },
  'the page was open all night, the doing is the first thing': async (clock, kept) => { await offered('yesterday'); page.visit = back2(kept); clock(MORNING - 900); return () => moves(clock); },
  'the page was open all night, the doing comes while it asks': async (clock, kept) => { await offered('yesterday'); const visit = later(); page.visit = visit.wait; clock(MORNING - 61500); await moves(clock); return async () => { visit.give(back2(kept)); await tick(); }; },
};
const KEPT = { 'for good': {}, 'for one visit': { archive: { archived: 4 } }, '24 hours': { archive: { archived: 4 }, earlier: true } };
// A page that has only just been opened holds nothing of the evening: there the keeping time makes no difference.
const swift = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); await rest(1); };
for (const [order, before] of Object.entries(ORDERS)) test('what the person did since they came back stays on the page: ' + order, async context => {
  const clock = evening(context), night = order.includes('all night');
  tick = swift; context.after(() => { tick = rest; });
  for (const [kept, visit] of Object.entries(KEPT).slice(night ? 0 : 1, night ? 3 : 2)) for (const [doing, does] of Object.entries(DOINGS)) {
    const name = kept + ', ' + doing;
    clock(EVENING - 600000); await world({ clock });
    const after = await before(clock, visit), acted = page.calls.length;
    const { stands, ends, then = [], button } = await does();
    clock(Date.now() + 2000); await after(); await moves(clock); await moves(clock);
    if (ends) { for (const words of stands) assert.equal(standing(words), 1, name + ', under way: ' + words + ' | ' + page.rows().join(' | ')); await ends(); await tick(); await moves(clock); }
    for (const words of [...stands, ...then]) assert.equal(standing(words), 1, name + ': ' + words + ' | ' + page.rows().join(' | '));
    if (button) assert.ok(page.feed.querySelectorAll('.steward-act').some(one => one.textContent === button && !one.disabled), name + ': the button is there: ' + button);
    const place = words => page.rows().findIndex(row => row.includes(words));
    if (order.includes('never')) assert.deepEqual(reports(), [], name);
    else {
      assert.equal(reports().length, 1, name + ': the report stands once | ' + page.rows().join(' | '));
      if (!night) assert.ok(reports()[0] < place('said before F5') && place('said before F5') < place(stands[0]) && standing('said before F5') === 1, name + ': in order | ' + page.rows().join(' | '));
      else if (kept !== 'for good') { assert.ok(reports()[0] < place(stands[0]), name + ': the report stands above it | ' + page.rows().join(' | ')); assert.equal(standing('yesterday'), 0, name + ': the talk of the evening is in the archive'); }
      else assert.equal(standing('yesterday'), 1, name + ': the talk of the evening stays');
    }
    assert.equal(page.input.value, '', name + ': nothing is put into the box that stands on the page');
    assert.equal(page.calls.slice(acted).filter(([route, body]) => route === '/api/steward/act' && body.act).length, /thread|press/.test(doing) ? 1 : 0, name + ': done once');
    assert.ok(page.feed.children.findLast(row => row.className !== undefined && row.classList.contains('steward-msg-ruyi')).contains(document.getElementById('stewardAvatar')), name + ': the steward stands beside the last thing it said');
  }
});

// The slices "while you were away" and "calm rounds" meet here: the record is drawn in front of what stands on the page, and so is its grey line.
test('calm rounds before what the person has just said are one grey line, also when the first visit is slow and the record is drawn in front of it', async context => {
  const clock = evening(context), visit = later(), calm = second => stored(new Date(MORNING + second * 1000).toISOString(), { say: '', why: '', acts: [], quiet: 1, trigger: { kind: 'inbox' } });
  const interrupted = { role: 'assistant', content: '{"say":"","why":"","acts":[],"actions":[]}', createdAt: new Date(MORNING + 25000).toISOString() };   // he spoke just when it was written: it has no stamp
  await loaded(clock, visit.wait); page.history.push(calm(10), calm(20), interrupted, calm(30));
  await (await heard('stop the monthly report', 'Stopped.'))();
  visit.give(back2()); await tick();
  const grey = () => page.feed.children.filter(row => row.dataset?.quiet).map(row => row.dataset.quiet), place = words => page.rows().findIndex(row => row.includes(words));
  assert.deepEqual(grey(), ['3'], page.rows().join(' | ')); assert.equal(standing(t('stewardShell.chat.unreadable')), 0);
  assert.ok(place('said before F5') < place('定时巡检 3 次') && place('定时巡检 3 次') < place('stop the monthly report'), page.rows().join(' | '));
  clock(Date.now() + 61000); page.history.push(calm(200)); await page.conversation.appendSince(); await tick();
  assert.deepEqual(grey(), ['3', '1'], 'the next one comes after his words: a line of its own');
});

// The grey line stands for several answers of the record and carries only the time of the last one, so it is made anew with the record and never kept beside it.
test('calm rounds stay one line with the right number, however often the person looks at the workbench and comes back', async context => {
  const clock = evening(context), grey = () => page.feed.children.filter(row => row.dataset?.quiet).map(row => row.dataset.quiet), looks = async times => { for (let i = 0; i < times; i++) { clock(Date.now() + 60000); leave(); await back(); await tick(); } };
  const calm = async () => { clock(Date.now() + 1800000); page.history.push(stored(stamp(), { say: '', why: '', acts: [], quiet: 1, trigger: { kind: 'inbox' } })); await page.conversation.appendSince(); await tick(); };
  clock(MORNING); await world({ clock, visit: isBack(AWAY.to) }); for (let i = 0; i < 3; i++) await calm();
  page.visit = back2(); assert.deepEqual(grey(), ['3']); await looks(2); assert.deepEqual(grey(), ['3'], page.rows().join(' | '));
  await (await heard('stop the monthly report', 'Stopped.'))(); await calm(); await looks(2); const rows = page.rows().join(' | ');
  assert.deepEqual(grey(), ['3', '1'], rows); assert.ok(rows.indexOf('定时巡检 3 次') < rows.indexOf('stop the monthly report') && rows.indexOf('Stopped.') < rows.indexOf('定时巡检 1 次'), rows);
  // The talk has just gone into the archive: there is no record to draw the line from, so it stays.
  clock(Date.now() + 1000); const startedAt = stamp(); await calm(); page.visit = isBack(startedAt, { archive: { archived: 9 } }); await moves(clock); assert.deepEqual([grey(), standing('Stopped.')], [['2'], 0], page.rows().join(' | '));
});
test('the same failure several times in a row is told once, also after a look at the workbench', async context => {
  const clock = evening(context), failure = ms => ({ role: 'assistant', content: '[Fake 请求失败] HTTP 401: bad key', createdAt: new Date(ms).toISOString(), segments: [{ id: 's1', type: 'error', text: 'HTTP 401: bad key', errorClass: 'provider_misconfigured' }] });
  const notice = ms => ({ role: 'user', content: '[收件箱] 一批', meta: { origin: 'inbox', inboxSeqs: [1] }, createdAt: new Date(ms).toISOString() }), told = () => page.rows().length;
  clock(MORNING + 7200000); await world({ clock, visit: back2(), history: [1, 2, 3].flatMap(i => [notice(MORNING + i * 1800000), failure(MORNING + i * 1800000 + 1000)]) });
  const once = told(); for (let i = 0; i < 3; i++) { clock(Date.now() + 60000); leave(); await back(); await tick(); } assert.equal(told(), once, page.rows().join(' | '));
  page.history.push({ role: 'user', content: 'and now?', createdAt: stamp() }, failure(Date.now() + 1000)); clock(Date.now() + 60000); leave(); await back(); await tick(); assert.equal(told(), once + 2, 'after his own words it is an answer to him');
});

test('the report names the reason why a task did not run, in both languages', async context => {
  context.after(() => { words = zh; });
  const { awayReport } = await load('steward-away.js'), text = counts => awayReport({ away: { ...AWAY, tasks: [{ taskId: 'a', title: 'X', counts }] }, pending: [] }, { t, open() {} }).textContent;
  assert.match(text({ held: 1, noAnswer: 2, full: 3, stewardOff: 4, busy: 5 }), /先别动那条线程，没跑 1 次、.*上限，没跑 3 次、没轮到 5 次、管家关着或停着，没跑 4 次、模型没答上来，没跑 2 次/);
  words = en; assert.match(text({ held: 1, noAnswer: 2 }), /leave that thread alone: 1.*did not answer: 2/);
});
test('the report of a held thread that was cut off: not finished, and why nobody went on with it, in both languages', async context => {
  context.after(() => { words = zh; });
  const { awayReport } = await load('steward-away.js'), text = more => awayReport({ away: { ...AWAY, threads: [{ sessionId: 'sess_T', title: '报价', rounds: 1, failed: 0, said: '', ...more }] }, pending: [] }, { t, open() {} }).textContent;
  assert.match(text({ state: 'stopped', heldCut: true }), /做了 1 轮、现在停下了、没做完（你说过先别动它）/); assert.doesNotMatch(text({ state: 'stopped' }), /先别动/);
  words = en; assert.match(text({ state: 'stopped', heldCut: true }), /not finished \(you said to leave it alone\)/);
});

test('the talk cannot be read this moment: the page asks again at the next movement, and what stands on it stays', async context => {
  const clock = evening(context), api = page.api; let held = true;
  page.api = (url, options) => (held && url.startsWith('/api/sessions/steward') ? Promise.reject(Object.assign(new Error('held'), { status: 503 })) : api(url, options));
  const visit = later(); clock(MORNING); Object.assign(page, { clock, visit: visit.wait }); await open(); clock(MORNING + 1000);
  await (await heard('stop the monthly report', 'Stopped.'))();
  visit.give(back2()); await tick();
  assert.deepEqual([standing('stop the monthly report'), reports()], [1, []]);
  held = false; page.visit = back2(); await moves(clock);
  assert.deepEqual([standing('stop the monthly report'), standing('Stopped.'), reports()], [1, 1, [0]]);
});

test('without a model: a sentence that was not taken waits in the box, and the card goes when a model is there', async () => {
  page.refuse = async () => ({ ok: false, text: async () => JSON.stringify({ ok: false, error: { code: 'steward.unsupported_engine', message: 'no', params: {} } }) });
  await say('never delivered'); page.refuse = null;
  page.state.config.providers = []; page.conversation.syncEngineGate(); page.conversation.ensureVisit(); await tick();
  assert.equal(page.input.value, 'never delivered'); assert.equal(standing(t('stewardShell.chat.needModel')), 1);
  page.state.config.providers = [{ id: 'p', type: 'openai' }]; page.visit = isBack('2026-12-26T06:00:00.000Z', { newVisit: false }); page.conversation.syncEngineGate(); page.conversation.ensureVisit(); await tick();
  assert.deepEqual([standing(t('stewardShell.chat.needModel')), reports()], [0, [0]]);
});

test('a look at the workbench keeps hand-overs, press receipts and refusals made in this visit, each once', async () => {
  await say('and the name?');
  page.feed.querySelectorAll('.steward-msg-user').at(-1).dataset.sentAt = '2026-12-26T07:00:00.400Z';
  page.streams[0].reply({ createdAt: '2026-12-26T07:00:01.000Z', say: 'Shall I rename?', acts: [RENAME] }); await tick();
  page.history.push({ role: 'user', content: 'and the name?', createdAt: '2026-12-26T07:00:00.500Z' }, stored('2026-12-26T07:00:01.000Z', { say: 'Shall I rename?' }));
  page.press('Rename it'); await tick();
  await say('another one');
  page.feed.querySelectorAll('.steward-msg-user').at(-1).dataset.sentAt = '2026-12-26T07:00:01.400Z';
  page.streams[1].reply({ createdAt: '2026-12-26T07:00:02.000Z', say: 'Shall I again?', acts: [{ ...RENAME, label: 'Refuse me' }] }); await tick();
  page.history.push({ role: 'user', content: 'another one', createdAt: '2026-12-26T07:00:01.500Z' }, stored('2026-12-26T07:00:02.000Z', { say: 'Shall I again?' }));
  page.act = () => ({ ok: true, kind: 'tool', result: { ok: false, error: 'not_found' } });
  page.press('Refuse me'); await tick();
  page.act = null;
  await pick('Weekly'); await say('check the third supplier');
  const done = t('stewardShell.chat.actDone', { label: 'Rename it' }), bad = t('stewardShell.chat.errNotFound');
  const check = () => {
    assert.equal(standing('check the third supplier'), 1);
    assert.equal(standing(t('stewardShell.chat.handedOff', { title: 'Weekly' })), 1);
    assert.equal(standing(done), 1);
    assert.equal(standing(bad), 1);
    assert.equal(standing('and the name?'), 1);
    assert.equal(standing('Shall I rename?'), 1);
    assert.equal(standing('another one'), 1);
    assert.equal(standing('Shall I again?'), 1);
  };
  leave(); await back();
  check();
  assert.ok(page.feed.querySelectorAll('.steward-act').some(btn => btn.textContent === t('stewardShell.chat.undo')), 'Undo with it');
  page.state.config.providers = []; page.conversation.syncEngineGate(); page.conversation.ensureVisit(); await tick();
  check();   // the engine gate card replaces the top, not what was done in this visit
  page.state.config.providers = [{ id: 'p', type: 'openai' }];
});

test('an answered "continue" row is not taken for the same words said again in another window', async () => {
  await say('继续');
  page.feed.querySelector('.steward-msg-user').dataset.sentAt = '2026-12-26T07:00:00.000Z';
  page.streams[0].reply({ say: 'part one', createdAt: '2026-12-26T07:00:01.000Z' }); await tick();
  const stamp = at => new Date(Date.parse('2026-12-26T07:00:01.000Z') + at).toISOString();
  page.history.push({ role: 'user', content: '继续', createdAt: stamp(10000) }, stored(stamp(11000), { say: 'part two' }));
  await page.conversation.appendSince('');
  const lines = page.rows().filter(row => row.includes('继续') || row.includes('part ')).map(row => (row.includes('继续') ? '继续' : row.includes('part one') ? 'part one' : 'part two'));
  assert.deepEqual(lines, ['继续', 'part one', '继续', 'part two'], page.rows().join(' || '));
});

test('an unsure hand-over kept because Check was pressed keeps the row with its words', async context => {
  const clock = evening(context); await world({ clock });
  clock(EVENING + 60000);
  page.act = () => { throw new Error('network'); };
  await pick('Weekly'); await say('evening sentence');
  page.act = null;
  page.visit = back2({ archive: { archived: 4 }, earlier: true });
  clock(MORNING); page.press(t('stewardShell.chat.handOffCheck')); await tick();
  await moves(clock);
  assert.equal(standing('evening sentence'), 1, page.rows().join(' | '));
  assert.equal(standing(t('stewardShell.chat.handOffUnknown', { title: 'Weekly' })), 1, page.rows().join(' | '));
});

test('an "earlier talk" box opened with the first press of the morning is still open after the visit report', async context => {
  const clock = evening(context), visit = { ok: true, newVisit: false, visit: { startedAt: VISIT }, pending: [], threads: [], earlier: true };
  await world({ clock, visit });
  const api = page.api;
  page.api = (url, options) => url.startsWith('/api/steward/talks')
    ? Promise.resolve({ ok: true, messages: [{ role: 'user', text: 'old words', at: '2026-12-24T08:00:00.000Z' }], more: false })
    : api(url, options);
  await open();   // world() already opened with the unwrapped api; bind a conversation to the wrapper
  clock(MORNING);
  page.feed.querySelector('.steward-earlier .steward-act').click(); await tick();
  assert.ok(page.feed.querySelector('.steward-earlier-rows').textContent.includes('old words'));
  page.visit = back2({ archive: { archived: 4 }, earlier: true });
  await moves(clock); await tick();
  assert.equal(page.feed.querySelectorAll('.steward-earlier').length, 1);
  assert.ok(page.feed.querySelector('.steward-earlier-rows').textContent.includes('old words'), 'the new box opened its first piece at once');
});

for (const archived of [0, 4]) test('focus confirms the preview without replacing its draft, details or receipt, archived=' + archived, async context => {
  const { createReturnSeat } = await load('look-return.js'), { createAskCard } = await load('ask-card.js');
  context.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(zh)));
  await (await load('i18n.js')).initI18n('zh-CN');
  document.documentElement.setAttribute('data-look', 'next');
  let here = false;
  document.hasFocus = () => here;
  const items = ['a', 'b'].map(id => ({ id, sessionId: id, type: 'question', payload: { questions: [{ question: 'Which day?' }] } }));
  const cards = createAskCard({ drafts: new Map(), nobodyElse: () => true });
  const seat = createReturnSeat({ cards, rows: () => [], redraw: () => seat.paint(items), waitTime: () => '', settled: () => false });
  make('button').dataset.pocket = 'schedule';
  make('button').dataset.pocket = 'decisions';
  page.visit = isBack(AWAY.to, { away: { ...AWAY, upcoming: 1 } }); await open();
  assert.deepEqual(page.calls.at(-1)[1], { here: false });
  const links = page.feed.querySelector('.look-return-links');
  assert.equal(links.textContent, t('stewardShell.away.upcoming', { count: 1 }));
  const real = later(), startedAt = '2026-12-26T06:02:00.000Z';
  here = true; page.visit = real.wait; await move();
  assert.deepEqual(page.calls.at(-1)[1], { seen: true, startedAt: AWAY.to });
  const details = page.feed.querySelector('.look-return-more');
  details.open = true;
  const [, second] = page.feed.querySelectorAll('.look-return-wait');
  seat.answered(items.shift(), { said: 'Monday' });
  second.querySelector('.look-word').click();
  const field = second.querySelector('textarea');
  field.focus(); field.value = 'Tuesday'; field.oninput();
  const tasks = [{ title: 'Inventory', counts: { missed: 1 } }];
  real.give(isBack(startedAt, { archive: { archived }, away: { ...AWAY, to: startedAt, tasks, nods: 1 } })); await tick();
  assert.ok(details.isConnected && details.open);
  assert.ok(field.isConnected && document.activeElement === field && field.value === 'Tuesday');
  assert.match(page.feed.textContent, /Monday/);
  assert.deepEqual(reports(), [0]);
  assert.match(details.textContent, /Inventory：错过 1 次/);
  assert.ok(!details.textContent.includes(t('stewardShell.chat.digestNone')));
  assert.equal(links.textContent, t('look.return.nod', { n: 1 }));
  page.visit = { ok: true, visit: { startedAt } };
  await move(); assert.equal(page.calls.at(-1)[1].startedAt, startedAt);
  assert.match(details.textContent, /Inventory：错过 1 次/);
  assert.ok(!page.feed.textContent.includes(t('stewardShell.away.upcoming', { count: 1 })));
});

test('the open report targets the confirmed priority thread', async context => {
  const { createReturnSeat } = await load('look-return.js');
  context.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(zh)));
  await (await load('i18n.js')).initI18n('zh-CN');
  document.documentElement.setAttribute('data-look', 'next');
  const seat = createReturnSeat({ rows: () => [], redraw: () => seat.paint([]), waitTime: () => '', settled: () => false });
  const weekly = { sessionId: 'sess_T', title: 'Weekly', state: 'running' };
  const budget = { sessionId: 'sess_B', title: 'Budget', state: 'needs_you' };
  page.visit = isBack(AWAY.to, { threads: [weekly] }); await open();
  const details = page.feed.querySelector('.look-return-more'), primary = () => details.querySelector('.steward-act.is-primary');
  details.open = true;
  assert.match(primary().textContent, /Weekly/);
  primary().focus();
  page.visit = isBack('2026-12-26T06:02:00.000Z', { threads: [weekly, budget] });
  await move();
  assert.ok(details.isConnected && details.open && document.activeElement === primary());
  const label = primary().textContent;
  primary().click(); await tick();
  const sent = page.calls.find(([url]) => url === '/api/steward/act')[1].act;
  assert.equal(sent.sessionTitle, 'Budget');
  assert.deepEqual([label, sent.sessionId, ...page.opened], [t('stewardShell.chat.openFocus', { title: 'Budget' }), 'sess_B', 'sess_B']);
  page.press(t('stewardShell.chat.gotIt'), details); await tick();
  const receipt = details.querySelector('.steward-receipt');
  primary().focus();
  page.visit = isBack('2026-12-26T06:04:00.000Z');
  await move();
  assert.ok(receipt.isConnected && !primary() && document.activeElement === details.querySelector('summary'));
  page.visit = isBack('2026-12-26T06:06:00.000Z', { threads: [weekly] });
  await move();
  assert.ok(details.contains(receipt));
  assert.deepEqual(page.buttons(details), [t('stewardShell.chat.openFocus', { title: 'Weekly' })]);
});

test('an open report keeps focus on its thread and shows unread data on confirmation', async context => {
  const { createReturnSeat } = await load('look-return.js');
  context.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(zh)));
  await (await load('i18n.js')).initI18n('zh-CN');
  document.documentElement.setAttribute('data-look', 'next');
  const seat = createReturnSeat({ rows: () => [], redraw: () => seat.paint([]), waitTime: () => '', settled: () => false });
  const threads = Array.from({ length: 7 }, (_, index) => ({ sessionId: 's' + index, title: 'Inventory ' + index, state: 'dispatching' }));
  const away = { ...AWAY, threads };
  page.visit = isBack(AWAY.to, { away }); await open();
  const details = page.feed.querySelector('.look-return-more'), title = page.feed.querySelector('.look-return-title');
  details.open = true;
  details.querySelector('.steward-away-part .steward-act').click();
  assert.equal(document.activeElement.textContent, 'Inventory 6');
  assert.ok(title.textContent.includes(t('look.return.clear')));
  const to = '2026-12-26T06:02:00.000Z';
  page.visit = isBack(to, { away: { ...away, to, unread: ['threads'], threads: [...threads.slice(0, 6), { ...threads[6], title: 'Stock' }] } });
  await move();
  assert.ok(details.open && details.isConnected);
  assert.equal(document.activeElement.textContent, 'Stock');
  assert.equal(page.feed.querySelector('.look-return-note').textContent, t('stewardShell.away.unread'));
  assert.ok(!title.textContent.includes(t('look.return.clear')));
});

test('an untouched preview still refreshes when focus confirms the visit', async () => {
  document.documentElement.setAttribute('data-look', 'next');
  const { createReturnSeat } = await load('look-return.js');
  const seat = createReturnSeat({ rows: () => [], redraw: () => seat.paint([]), waitTime: () => '', settled: () => false });
  page.visit = isBack(AWAY.to); await open();
  const startedAt = '2026-12-26T06:02:00.000Z';
  page.visit = isBack(startedAt, { away: { ...AWAY, to: startedAt, upcoming: 3 } }); await move();
  assert.deepEqual(reports(), [0]);
  assert.match(page.feed.querySelector('.steward-away').textContent, /3 件/);
});

test('the connected motion invitation moves to the newest greeting outside its collapsed report', async context => {
  const { createReturnSeat } = await load('look-return.js');
  context.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(zh)));
  await (await load('i18n.js')).initI18n('zh-CN');
  const seat = createReturnSeat({ rows: () => [], redraw: () => seat.paint([]), waitTime: () => '', settled: () => false });
  await previewGate(true);
  const first = trialButton();
  page.visit = isBack(AWAY.to);
  await move();
  assert.ok(page.feed.querySelector('.steward-examples'));
  assert.equal(first.isConnected,false);
  const details = page.feed.querySelector('.look-return-more');
  assert.ok(details && !details.open);
  assert.equal(trialButton().parentNode.nextElementSibling,details);
  words = en;
  try {
    dispatchEvent(new Event('i18n:change'));
    assert.equal(trialButton().textContent,en['look.shelf.trialOpen']);
    assert.equal(trialButton().closest('details'),null);
    assert.equal(page.feed.querySelectorAll('.look-motion-trial').length,1);
  } finally { words = zh; }
  assert.deepEqual([page.posts,page.opened],[[],[]]);
});

test('a late focus response cannot replace a newer visit', async () => {
  document.documentElement.setAttribute('data-look', 'next');
  const slow = later();
  page.visit = slow.wait; await move(); leave();
  page.visit = isBack(AWAY.to, { pending: [{ sessionId: 'a', summary: 'New request' }] }); await back();
  assert.match(page.feed.textContent, /New request/);
  slow.give(isBack('2026-12-25T06:00:00.000Z')); await tick();
  assert.match(page.feed.textContent, /New request/);
});

test('the report of one absence stands once: the page had no focus, the person speaks, then moves the mouse', async () => {
  page.visit = isBack('2026-12-26T06:00:00.000Z'); await open();
  assert.deepEqual(reports(), [0]);
  await say('stop the monthly report'); page.streams[0].reply({ say: 'Stopped.' }); await tick();
  page.feed.scrollTop = 0; const place = page.feed.scrollTop;
  page.visit = isBack('2026-12-26T06:00:30.000Z', { newVisit: false, away: { ...AWAY, to: '2026-12-26T06:00:30.000Z', upcoming: 3 } });
  await move();
  assert.deepEqual(reports(), [0], page.rows().join(' | '));
  assert.match(page.rows()[0], /3 件/, 'it is the new one');
  assert.equal(page.feed.scrollTop, place, 'and the page does not jump');
  page.visit = { ok: true, newVisit: false }; await move();
  assert.deepEqual(reports(), [0]);
  // The next night it comes as a report of its own, after the talk.
  page.visit = isBack('2026-12-27T06:00:00.000Z', { away: { ...AWAY, from: '2026-12-26T18:00:00.000Z', to: '2026-12-27T06:00:00.000Z' } }); await move();
  assert.deepEqual(reports(), [0, 3]);
});

test('a second window gets the report, too; without an absence nobody is welcomed again; a first visit that failed is made up for', async () => {
  page.visit = isBack('2026-12-26T06:00:00.000Z', { newVisit: false }); await move();
  assert.deepEqual(reports(), [1], 'another window has asked first');
  page.visit = isBack('2026-12-26T07:00:00.000Z', { away: null }); await move();
  assert.deepEqual([reports(), page.rows().length], [[1], 2]);
  page.visit = Promise.reject(new Error('the server is still starting')); await open();
  assert.deepEqual(page.rows(), []);
  page.visit = isBack('2026-12-26T08:00:00.000Z', { newVisit: false }); page.history.push({ role: 'user', content: 'said before', createdAt: '2026-12-26T08:00:01.000Z' }); await move();
  assert.deepEqual(reports(), [0]); assert.ok(page.rows()[1].includes('said before'));
});

test('what cannot be read is said to be unread: the tokens at the head and in the report, and no "nothing new" beside it', async () => {
  const { awayReport, showStewardSpent } = await load('steward-away.js'), head = make('p', { id: 'stewardSpent' });
  const text = (away, more = {}) => awayReport({ away: { ...AWAY, ...away }, pending: [], ...more }, { t, open() {} }).textContent;
  assert.equal(showStewardSpent(null, t), t('stewardShell.away.spentUnknown')); assert.equal(head.hidden, false);
  assert.equal(showStewardSpent(0, t), ''); assert.equal(head.hidden, true);
  assert.match(showStewardSpent(12345, t), /12(?:\.\d)?K token/i); assert.equal(head.hidden, false);
  assert.match(text({}, { spent: { today: 12345, away: 2000 } }), /今天用了 12(?:\.\d)?K token，你不在时用了 2(?:\.0)?K/i);
  const unread = text({ unread: ['spent'] }, { spent: null });
  assert.ok(unread.includes(t('stewardShell.away.spentUnknown')) && unread.includes(t('stewardShell.chat.digestNone')), unread); assert.doesNotMatch(unread, /用了 0/);
  assert.ok(!unread.includes(t('stewardShell.away.unread')), 'said once');
  const held = text({ unread: ['threads'] });
  assert.ok(held.includes(t('stewardShell.away.unread')) && !held.includes(t('stewardShell.chat.digestNone')), held);
  const older = text({ didUnsigned: AWAY.from });
  assert.ok(older.includes('旧版本') && !older.includes(t('stewardShell.chat.digestNone')), older);
  assert.match(text({ tasks: [{ taskId: 'a', title: '巡检', counts: { missed: 501, failed: 2 }, atLeast: true }, { taskId: 'b', title: '月报', counts: { missed: 18 } }] }), /巡检：错过 501\+ 次、没做成 2 次.*月报：错过 18 次/s);
});

test('the time in the head of a thread moves on', async () => {
  const real = Date.now, at = real(), api = page.api;
  page.api = (url, options) => (url.startsWith('/api/sessions/sess_T') ? Promise.resolve({ ok: true, session: { id: 'sess_T', title: 'Weekly', turnSeq: 1, updatedAt: new Date(at).toISOString(), messages: [] } }) : api(url, options));
  await open();
  try {
    document.documentElement.lang = 'zh-CN';
    page.history.push(stored(new Date(at).toISOString(), { trigger: { kind: 'inbox', sessionId: 'sess_T', title: 'Weekly', turnSeq: 1 } }));
    leave(); await back(); await tick(20);
    const meta = page.feed.querySelector('.steward-thread-meta');
    assert.ok(meta, page.feed.textContent); assert.equal(meta.textContent, '刚刚');
    Date.now = () => at + 5 * 60000; page.conversation.renewAges(); assert.match(meta.textContent, /5\s*分钟前/);
    Date.now = () => at + 3 * 3600000; page.conversation.renewAges(); assert.match(meta.textContent, /3\s*小时前/);
    const { stewardRegisterThreadMission: listed } = await load('steward-conversation.js');
    listed('sess_T', { state: 'running', updatedAt: new Date(at + 3 * 3600000).toISOString() }); assert.equal(meta.hidden, true, 'at work: no time, as in the list');
    listed('sess_T', { state: 'done', updatedAt: new Date(at + 3 * 3600000).toISOString() }); assert.equal(meta.textContent, '刚刚', 'the time of the list');
  } finally { Date.now = real; document.documentElement.lang = ''; }
});

test('words that come back from a handover stand in a box as tall as they are, not in one line', () => {
  page.input.value = ''; page.input.style.height = '';
  assert.equal(page.composer.restoreHandOffDraft({ sessionId: 'sess_T', title: 'Weekly', text: 'one\ntwo\nthree', attachments: [] }).ok, true);
  assert.deepEqual([page.input.value, page.input.style.height !== ''], ['one\ntwo\nthree', true]);
});

// What was agreed with the steward (plan 170, item 6), as it is drawn under an answer, in both languages.
const agreedRow = async frame => { page.streams.length = 0; await say('go'); page.streams[0].reply(frame); await tick(); return page.feed.lastElementChild; }, agreedAct = (args, more = {}) => ({ kind: 'tool', tool: 'steward_agreement', args, named: true, label: '改清单', sessionId: 'sess_T', about: 'Weekly', ...more });
const inBoth = async check => { try { for (const dict of [en, zh]) { words = dict; await check(); } } finally { words = zh; } };
test('agreed: over two buttons for one thread stands the sentence of the hold, not the one of the smaller step', () => inBoth(async () => {
  const needs = async acts => (await agreedRow({ acts })).querySelectorAll('.steward-act-need').map(line => line.textContent), step = { kind: 'tool', tool: 'steward_thread_continue', args: { sessionId: 'sess_T', message: 'x' }, sessionId: 'sess_T', about: 'Weekly', label: '接着办', named: true, need: 'agreed_step' };
  assert.deepEqual([await needs([step, agreedAct({ action: 'end', id: 'agr_1' }, { need: 'agreed_hold' })]), await needs([step])], [[t('stewardShell.acts.need.agreed_hold')], [t('stewardShell.acts.need.agreed_step')]]);
}));
test('agreed: a hold that ended because the thread is gone does not say that it may go on', () => inBoth(async () => {
  const said = async title => (await agreedRow({ actions: [{ tool: 'steward_agreement', args: {}, label: '改清单', result: { ok: true, id: 'agr_1', kind: 'hold', text: 'x', title, ended: true } }] })).querySelectorAll('[data-receipt="action"]').map(line => line.textContent);
  assert.deepEqual([await said('Weekly'), await said('')], [[t('stewardShell.agreed.did.freed', { title: 'Weekly' })], [t('stewardShell.agreed.did.gone')]]);
}));
test('agreed: while the list cannot be read, the page says so and not that he has spoken of the thread', () => inBoth(async () => {
  const row = await agreedRow({ acts: [{ kind: 'tool', tool: 'steward_thread_continue', args: { sessionId: 'sess_T', message: 'x' }, sessionId: 'sess_T', about: 'Weekly', label: '接着办', named: true, need: 'agreed_unread' }], actions: [{ tool: 'steward_agreement', args: {}, label: '改清单', result: { ok: false, error: 'agreements_unavailable', message: '说好的事那张清单这一刻读写不了，没有放开线程' } }] });
  assert.deepEqual(row.querySelectorAll('.steward-act-need').map(line => line.textContent), [words['stewardShell.acts.need.agreed_unread']]);
  const [line] = row.querySelectorAll('[data-receipt="action"]').map(one => one.textContent); assert.ok(line.endsWith(words['stewardShell.chat.errAgreedUnavailable']), line); if (words === en) assert.doesNotMatch(line, /[\u4e00-\u9fff]/);
}));
test('agreed: a button that writes something down says what', async () => {
  const labels = async () => page.buttons(await agreedRow({ acts: [agreedAct({ action: 'add', kind: 'hold', sessionId: 'sess_T', quote: '先别动' }), agreedAct({ action: 'add', kind: 'wish', quote: 'always write amounts with tax, please' }, { sessionId: '', about: '' })] }));
  try { words = en; assert.deepEqual(await labels(), ['Note: leave this thread alone', 'Note: always write amounts wi…']); } finally { words = zh; }
});

test('an action that is offered as a button is said once: a question with the button, not also "not done, confirm it in the settings"', async () => {
  const HELD = { ok: false, error: 'propose_required' }, args = { sessionId: 'sess_T' };
  const actions = [{ tool: 'steward_thread_continue', args, label: '重试', result: HELD }];
  const act = { kind: 'tool', tool: 'steward_thread_continue', args, sessionId: 'sess_T', about: 'Weekly', label: '重试', need: 'confirm_required' };
  await say('again'); page.streams[0].reply({ actions, acts: [act] }); await tick();
  let row = page.feed.lastElementChild;
  assert.equal(row.querySelectorAll('[data-receipt="action"]').length, 0);
  assert.equal(row.querySelectorAll('.steward-act-need').length + row.querySelectorAll('.steward-act-about').length, 0);
  assert.equal(row.querySelector('.steward-act-ask').textContent, '重试「Weekly」？');
  page.streams.length = 0; await say('again'); page.streams[0].reply({ actions, acts: [] }); await tick();
  row = page.feed.lastElementChild;
  assert.equal(row.querySelectorAll('[data-receipt="action"]').length, 1, 'no button: the line says where it can be done');
});

test('coming to the page shows the greeting first; a look at the workbench keeps the place; who sends or is at the end follows', async () => {
  const startedAt = '2026-12-26T06:00:00.000Z';
  page.visit = { ...isBack(startedAt), newVisit: false };
  for (let i = 0; i < 30; i++) page.history.push(stored(`2026-12-26T06:${String(10 + i)}:00.000Z`, { say: 'line ' + i }));
  await open();
  const { feed } = page, end = () => feed.scrollHeight - feed.clientHeight;
  assert.ok(end() > 100, 'the page is longer than the window');
  assert.equal(feed.scrollTop, 0, 'the greeting and what waits are in sight');
  await tick(1);
  page.history.push(stored('2026-12-26T07:00:00.000Z', { say: 'by itself' }));
  await page.conversation.appendSince('2026-12-26T06:59:00.000Z'); await tick(1);
  assert.equal(feed.scrollTop, 0, 'a line that comes by itself does not pull the person away');
  feed.scrollTop = 60; await tick(1);
  leave(); page.visit = { ...isBack(startedAt), newVisit: false }; await back();
  assert.equal(feed.scrollTop, 60, 'back in the same visit, at the same place');
  await say('go on');
  assert.equal(feed.scrollTop, end(), 'what the person sends is followed');
  await tick(1);
  leave(); await back();
  assert.equal(feed.scrollTop, end(), 'who was at the end is at the end again');
});

// ── No refusal disappears ─────────────────────────────────────────────────────────────────────────────────────────────────
const held = (tool, args, reason = 'confirm_required') => ({ tool, args, label: args.name || tool, result: { ok: false, error: 'propose_required', reason } });
const offer = (tool, args, more = {}) => ({ kind: 'tool', tool, args, label: args.name || tool, need: 'confirm_required', ...more });
const notDone = (row = page.feed.lastElementChild) => row.querySelectorAll('[data-receipt="action"]').map(line => line.textContent);
async function answered(frame) { page.streams.length = 0; await say('go on'); page.streams[0].reply(frame); await tick(); return page.feed.lastElementChild; }

test('a refusal is left out only for its own button: another request of the same thread, and one that he must never answer himself, still say so', async () => {
  const one = { sessionId: 'sess_T', interventionId: 'iv_a', decision: 'allow' }, other = { ...one, interventionId: 'iv_b' };
  let row = await answered({ actions: [held('steward_decide', one, 'permanently_exempt'), held('steward_decide', other)], acts: [offer('steward_decide', other), OPEN] });
  assert.equal(notDone(row).length, 1, 'the first one is only to be had in the thread');
  row = await answered({ actions: [held('steward_decide', one, 'permanently_exempt')], acts: [offer('steward_decide', one)] });
  assert.equal(notDone(row).length, 1, 'what he may never do is said in any case');
  row = await answered({ actions: [held('schedule_delete', { taskId: 'a', name: 'A' }), held('schedule_delete', { taskId: 'b', name: 'B' })], acts: [offer('schedule_delete', { taskId: 'a', name: 'A' })] });
  assert.equal(notDone(row).length, 1); assert.match(notDone(row)[0], /B/);
  // The same words of the person on one side only, and another order of the keys: it is the same request.
  row = await answered({ actions: [held('schedule_delete', { taskId: 'a', name: 'A', userQuote: 'away with it' })], acts: [offer('schedule_delete', { name: 'A', taskId: 'a' })] });
  assert.deepEqual(notDone(row), []);
  // A button of the server that does another thing than what was refused (end the agreement): it belongs to it.
  const over = { action: 'end', id: 'agr_1' }, stays = held('steward_agreement', { action: 'add', kind: 'wish', quote: 'x' }, 'agreed_wish'); stays.result.press = over;
  row = await answered({ actions: [stays], acts: [offer('steward_agreement', over, { named: true })] });
  assert.deepEqual(notDone(row), []);
});

test('eight things held back and room for six buttons: the other two have their line', async () => {
  const all = Array.from({ length: 8 }, (_, i) => ({ name: 'T' + i, title: 'T' + i, message: 'x' }));
  const row = await answered({ actions: all.map(args => held('steward_thread_new', args)), acts: all.map(args => offer('steward_thread_new', args)) });
  assert.equal(page.buttons(row).length, 6);
  assert.equal(notDone(row).length, 2); assert.match(notDone(row).join(), /T6.*T7/);
});

test('coming back: a button that is drawn stands for its line, one that was pressed says so, and where nothing can be remembered the lines stand', async () => {
  const at = new Date().toISOString(), a = { taskId: 'a', name: 'A' }, b = { taskId: 'b', name: 'B' };
  page.history.push(stored(at, { actions: [held('schedule_delete', a), held('schedule_delete', b)], acts: [offer('schedule_delete', a), offer('schedule_delete', b)] }));
  await open();
  assert.deepEqual([notDone(), page.buttons()], [[], ['A', 'B']]);
  localStorage.setItem('wcw.stewardPressedActs', JSON.stringify({ [at]: [0] })); await open();
  assert.deepEqual([notDone(), page.buttons()], [[t('stewardShell.chat.actionAnswered', { tool: 'A' })], ['B']]);
  const { getItem } = localStorage;
  localStorage.getItem = () => { throw new Error('blocked'); };
  try { await open(); } finally { localStorage.getItem = getItem; }
  assert.equal(page.buttons().length, 0);
  assert.equal(notDone().length, 2, 'no buttons: both lines');
});

test('pressed without a success, or only looked at: the page that comes back does not say that it was answered', async () => {
  const at = new Date().toISOString(), a = { taskId: 'a', name: 'A' }, unsure = [t('stewardShell.chat.actionUnsure', { tool: 'A' })];
  page.history.push(stored(at, { actions: [held('schedule_delete', a)], acts: [offer('schedule_delete', a, { confirmItems: ['A'] })] }));
  const agree = async () => { document.querySelectorAll('[data-confirm="ok"]').at(-1).click(); await tick(); };
  for (const act of [() => ({ ok: true, kind: 'tool', result: { ok: false, error: 'not_found' } }), () => { throw new Error('the line is down'); }, () => new Promise(() => {})]) {
    localStorage.removeItem('wcw.stewardPressedActs'); await open();
    page.act = act; page.press('A'); await tick();
    // The question whether he really wants it is open, nothing has been sent: closing the page here is no answer.
    const asked = page.calls.filter(([route]) => route === '/api/steward/act').length;
    assert.equal(localStorage.getItem('wcw.stewardPressedActs'), null);
    await agree(); assert.equal(page.calls.filter(([route]) => route === '/api/steward/act').length, asked + 1);
    await open();
    assert.deepEqual([notDone(), page.buttons()], [unsure, []]);
    assert.equal(page.feed.lastElementChild.querySelector('[data-receipt="action"]').dataset.receiptState, 'no_receipt');
  }
  localStorage.removeItem('wcw.stewardPressedActs'); await open(); page.act = null;
  page.press('A'); await tick(); await agree(); await open();
  assert.deepEqual([notDone(), page.buttons()], [[t('stewardShell.chat.actionAnswered', { tool: 'A' })], []]);
});

test('the question "really?" stands open here while another window does it: it is not done twice', async () => {
  const at = new Date().toISOString(), a = { taskId: 'a', name: 'A' };
  page.history.push(stored(at, { actions: [held('schedule_delete', a)], acts: [offer('schedule_delete', a, { confirmItems: ['A'] })] }));
  await open(); page.press('A'); await tick();
  localStorage.setItem('wcw.stewardPressedActs', JSON.stringify({ [at]: [0] }));
  document.querySelector('[data-confirm="ok"]').click(); await tick();
  assert.equal(page.calls.some(([route]) => route === '/api/steward/act'), false);
  assert.ok(page.feed.lastElementChild.textContent.includes(t('stewardShell.chat.errHandled')));
  assert.deepEqual(JSON.parse(localStorage.getItem('wcw.stewardPressedActs')), { [at]: [0] }, 'what the other window noted stays');
});

// ── The place in the talk ─────────────────────────────────────────────────────────────────────────────────────────────────
async function longVisit() {
  page.visit = { ...isBack('2026-12-26T06:00:00.000Z'), newVisit: false };
  for (let i = 0; i < 30; i++) page.history.push(stored(`2026-12-26T06:${10 + i}:00.000Z`, { say: 'line ' + i }));
  await open(); await tick(1);
  return () => page.feed.scrollHeight - page.feed.clientHeight;
}
test('leaving while he answers: the place belongs to that one return, later ones have their own', async () => {
  const end = await longVisit(), { feed } = page;
  type('and the rest?'); void page.composer.submit(); await tick();
  feed.scrollTop = 120; await tick(1);
  leave(); await back();
  assert.equal(feed.scrollTop, 120);
  feed.scrollTop = end(); await tick(1);
  page.streams[0].reply(); await tick();
  leave(); await back();
  assert.equal(feed.scrollTop, end(), 'read to the end meanwhile');
  // A visit that cannot be fetched uses the place up as well.
  feed.scrollTop = 120; await tick(1); leave();
  const { visit } = page; page.visit = Promise.reject(new Error('no answer')); await back(); page.visit = visit;
  assert.equal(feed.scrollTop, 120);
  feed.scrollTop = end(); await tick(1); leave(); await back();
  assert.equal(feed.scrollTop, end());
});

test('a new conversation has its place, too, from the first look away', async () => {
  page.reset = { ok: true, startedAt: '2026-12-27T06:00:00.000Z', visit: { startedAt: '2026-12-27T06:00:00.000Z' } };
  document.getElementById('stewardNewConversation').click(); await tick();
  assert.ok(page.calls.some(([route]) => route === '/api/steward/reset'));
  page.visit = { ...isBack('2026-12-27T06:00:00.000Z'), newVisit: false };
  for (let i = 0; i < 30; i++) page.history.push(stored(`2026-12-27T06:${10 + i}:00.000Z`, { say: 'line ' + i }));
  await page.conversation.appendSince('2026-12-27T06:00:00.000Z'); await tick(1);
  page.feed.scrollTop = 80; await tick(1); page.feed.scrollTop = 60; await tick(1);
  leave(); await back();
  assert.equal(page.feed.scrollTop, 60);
});

test('new words below the place they came back to are announced at the edge, and the button leads to the first of them', async context => {
  const end = await longVisit(), { feed } = page;
  // One below the other, as tall as what is in them.
  const rowsOf = () => feed.children, tall = row => (row.below().length + 1) * 20;
  const every = Object.getPrototypeOf(feed), before = every.getBoundingClientRect;
  context.after(() => { every.getBoundingClientRect = before; });
  every.getBoundingClientRect = function () {
    if (this === feed) return { top: 0, bottom: 200, height: 200, width: 600 };
    const at = rowsOf().indexOf(this); if (at < 0) return { top: 0, bottom: 20, height: 20, width: 600 };
    const top = rowsOf().slice(0, at).reduce((sum, row) => sum + tall(row), 0) - feed.scrollTop;
    return { top, bottom: top + tall(this), height: tall(this), width: 600 };
  };
  const sign = () => document.querySelector('.steward-new-below');
  const news = (at, text) => page.history.push(stored(`2026-12-26T07:${at}:00.000Z`, { say: text, trigger: { kind: 'inbox', sessionId: 'sess_T', title: 'Weekly', turnSeq: 1 } }));
  feed.scrollTop = 60; await tick(1);
  leave(); await back();
  assert.equal(sign(), null, 'nothing has come');
  leave(); news('10', 'the first new one'); news('11', 'the second'); await back(); await tick(2);
  assert.equal(feed.scrollTop, 60, 'the place stays');
  assert.equal(sign()?.textContent, t('stewardShell.chat.newBelow'));
  const first = rowsOf().find(row => row.textContent.includes('the first new one'));
  assert.ok(first.getBoundingClientRect().top > 200);
  sign().click(); await tick(2);
  assert.ok(first.getBoundingClientRect().top < 200 && feed.scrollTop > 60, 'it is in sight');
  assert.equal(sign(), null);
  // A round in which he had nothing to say leaves a grey line: no new words.
  feed.scrollTop = 60; await tick(1); page.history.push(stored('2026-12-26T07:11:30.000Z', { say: '', quiet: 1, trigger: { kind: 'inbox' } }));
  await page.conversation.appendSince('2026-12-26T07:11:00.000Z'); await tick(2);
  assert.deepEqual([feed.lastElementChild.dataset.quiet, sign()], ['1', null]);
  // By itself, while somebody reads further up; whoever scrolls there alone needs no button any more. At the end nothing is announced.
  news('12', 'by itself');
  await page.conversation.appendSince('2026-12-26T07:11:30.000Z'); await tick(2);
  assert.ok(sign());
  feed.scrollTop = end(); await tick(2);
  assert.equal(sign(), null);
  news('13', 'and one more'); await page.conversation.appendSince('2026-12-26T07:12:00.000Z'); await tick(2);
  assert.ok(sign() === null && feed.scrollTop >= end());
  // Led to the last lines by the button, they are at the end: what comes next is followed.
  feed.scrollTop = 0; await tick(1); news('14', 'near the end'); await page.conversation.appendSince('2026-12-26T07:13:00.000Z'); await tick(2);
  sign().click(); await tick(2); assert.equal(feed.scrollTop, end());
  news('15', 'right after'); await page.conversation.appendSince('2026-12-26T07:14:00.000Z'); await tick(2);
  assert.ok(sign() === null && feed.scrollTop >= end(), 'followed');
  // A new conversation has nothing below.
  feed.scrollTop = 0; await tick(1); news('16', 'the last one'); words = en;
  try { await page.conversation.appendSince('2026-12-26T07:15:00.000Z'); await tick(2); assert.equal(sign()?.textContent, en['stewardShell.chat.newBelow'], 'in the language of now'); } finally { words = zh; }
  page.reset = { ok: true, startedAt: '2026-12-26T08:00:00.000Z' }; document.getElementById('stewardNewConversation').click(); await tick();
  assert.equal(sign(), null);
});

test('the greeting stays in front of whoever has just come, also when the box below grows and the page is hardly longer than the window', async () => {
  const sized = []; globalThis.ResizeObserver = class { constructor(run) { this.run = run; } observe(node) { if (node === page.feed) sized.push(this.run); } disconnect() {} };
  page.visit = { ...isBack('2026-12-26T06:00:00.000Z'), newVisit: false };
  await open();
  const { feed } = page, lower = async height => { feed.clientHeight = height; sized.at(-1)(); await tick(5); }, end = () => feed.scrollHeight - feed.clientHeight;
  feed.scrollTop = 0; await lower(feed.scrollHeight - 10);
  page.visit = { ...isBack('2026-12-27T06:00:00.000Z'), newVisit: false }; leave(); await back(); await tick(5);
  assert.ok(end() > 0 && end() < 40 && feed.scrollTop === 0, `${end()} ${feed.scrollTop}`);
  await lower(feed.clientHeight - 30);
  assert.equal(feed.scrollTop, 0, 'nothing has moved but the edge below');
  feed.scrollTop = end(); await tick(1);
  await lower(feed.clientHeight - 30);
  assert.equal(feed.scrollTop, end(), 'who has gone to the end stays there');
});

// ── The list behind "@" ───────────────────────────────────────────────────────────────────────────────────────────────────
// What stands marked is what Enter takes. Without a marked row Enter sends the words as they were written, to the one they were for.
const list = () => document.getElementById('stewardTargetPicker'), options = () => list().querySelectorAll('.steward-target-option');
const markedRow = () => list().querySelector('[aria-selected="true"]')?.querySelector('.steward-target-name').textContent ?? null;
function press(key, more = {}, node = page.input) { const event = new Event('keydown', { bubbles: true, key, ...more }); node.dispatchEvent(event); return event; }
const threads = (...titles) => ({ ok: true, sessions: titles.map((title, i) => ({ id: 'sess_' + i, title, cwd: 'C:/work/Plans', updatedAt: new Date(Date.parse('2026-12-20T00:00:00Z') - i * 1000).toISOString() })) });
const sent = () => page.posts.map(post => post.message);

const nextLook = () => document.documentElement.setAttribute('data-look', 'next');   // the page of each test is a new one
test('"@" in the look of today: the list opens at the sign, and Enter sends what stands in the box, to the steward', async () => {
  page.sessions = threads('第 3 季度', 'Weekly');
  page.input.focus(); type('看看 @'); await tick(); assert.deepEqual([list().hidden, options().length], [false, 3]);
  type('看看 @季'); await tick(); assert.equal(options().length, 3, 'no search while writing');
  assert.equal(press('ArrowDown').defaultPrevented, false); press('Enter'); await tick();
  assert.deepEqual([sent(), page.input.value, page.target(), list().hidden], [['看看 @季'], '', t('stewardShell.compose.targetSteward'), true]);
  type('叫 @'); await tick(); options().find(option => option.textContent.includes('Weekly')).click(); assert.match(page.target(), /Weekly/); assert.equal(page.input.value, '叫 @', 'chosen with the mouse, the words stay as they are');
});

test('"@" that is no mention: nothing is cut from the words and they go to the steward', async () => {
  nextLook();
  page.sessions = threads('第 3 季度', 'x.com and qq.com', '3 个');
  page.input.focus(); type('@'); await tick(); assert.equal(options().length, 4, 'the threads are known'); press('Escape'); type(''); await tick();
  const said = ['会议改到 9 点 @ 3', '单价 5 @ 3 个', '"me"@x.com', '发给张三@qq.com', '写信到 me@x.com', '@第 3 季度', '叫 @3 个 人来'];
  for (const words of said) {
    page.input.focus(); type(words); await tick();
    if (/@[ x]/.test(words)) assert.equal(list().hidden, true, words + ': no list at all');
    press('Enter'); await tick(); page.streams.at(-1).reply(); await tick();
    assert.equal(sent().at(-1), words); assert.equal(page.target(), t('stewardShell.compose.targetSteward'), words);
  }
  assert.equal(page.input.value, '');
});

test('"@" and words right behind it mark the first thread that fits; after a space a row is taken only when the arrows have chosen it', async () => {
  nextLook();
  page.sessions = threads('第 3 季度', '财务 材料');
  page.input.focus(); type('看看 @季'); await tick();
  assert.equal(markedRow(), '第 3 季度');
  type('看看 @材料 财'); await tick();
  assert.deepEqual([options().length, markedRow()], [1, null]);
  press('ArrowDown'); assert.equal(markedRow(), '财务 材料');
  type('看看 @材料 财务'); await tick(); assert.equal(markedRow(), '财务 材料', 'what was chosen stays while it fits');
  press('Enter'); await tick();
  assert.deepEqual([page.input.value, page.target(), sent()], ['看看 ', t('stewardShell.compose.targetThread', { title: '财务 材料' }), []]);
});

test('Enter that ends a composition belongs to the input method, with either sign of it', async () => {
  nextLook();
  page.sessions = threads('第 3 季度');
  for (const sign of [{ isComposing: true }, { keyCode: 229 }]) {
    page.input.focus(); type('看 @季'); await tick();
    assert.equal(press('Enter', sign).defaultPrevented, false); await tick();
    type('看 fan'); await tick(); press('Enter', sign); await tick();
    assert.deepEqual([page.input.value, sent(), page.target()], ['看 fan', [], t('stewardShell.compose.targetSteward')]);
  }
});

test('the list is read anew while it is open: the marked thread stays marked, or none is', async () => {
  nextLook();
  let give; page.sessions = threads('Early', 'Late', 'Other');
  page.input.focus(); type('@'); await tick(); press('Escape'); type(''); await tick();
  const first = markedRow;
  for (const [fresh, stays] of [[threads('Brand new', 'Early', 'Other'), 'Early'], [threads('Brand new', 'Other'), null]]) {
    page.sessions = threads('Early', 'Late', 'Other'); type('@'); await tick(); type(''); await tick();
    page.sessions = new Promise(resolve => { give = resolve; });
    type('@'); await tick(); assert.equal(first(), 'Early');
    give({ ok: true, sessions: fresh.sessions.map(row => ({ ...row, id: { Early: 'sess_0', Other: 'sess_2' }[row.title] || 'sess_new' })) }); await tick();
    assert.deepEqual([options().length, markedRow()], [fresh.sessions.length + 1, stays]);
    type(''); await tick();
  }
});

test('opened with the button: the present receiver is marked, words close the list, Tab passes by', async () => {
  nextLook();
  page.sessions = threads('Weekly', 'Budget');
  const steward = t('stewardShell.compose.targetSteward'), chip = document.getElementById('stewardTarget');
  page.composer.openPicker(); await tick();
  assert.deepEqual([list().hidden, markedRow(), document.activeElement === page.input], [false, steward, true]);
  type('please go on'); await tick();
  assert.equal(list().hidden, true);
  press('Enter'); await tick(); assert.deepEqual([sent(), page.target()], [['please go on'], steward]);
  chip.focus(); chip.click(); await tick();
  assert.equal(press('Tab', {}, chip).defaultPrevented, false);
  assert.deepEqual([list().hidden, page.target()], [true, steward]);
  chip.click(); await tick(); press('ArrowDown', {}, chip);
  assert.equal(press('Tab', {}, chip).defaultPrevented, true); assert.match(page.target(), /Weekly/, 'chosen with the arrows');
  chip.click(); await tick(); assert.equal(markedRow(), 'Weekly');
});

test('the list closes under somebody who is typing without moving the keyboard: an input method would lose its letters', async () => {
  nextLook();
  page.sessions = threads('Weekly');
  const chip = document.getElementById('stewardTarget'), moved = [], { focus } = chip;
  chip.focus = function (...how) { moved.push('chip'); return focus.apply(this, how); };
  page.composer.openPicker(); await tick(); type('n'); await tick();
  assert.deepEqual([list().hidden, moved, document.activeElement === page.input], [true, [], true]);
  type('@Wee'); await tick(); assert.equal(list().hidden, false); type('@Wee ni'); await tick();
  assert.deepEqual([list().hidden, moved], [true, []]);
  // Opened from the button and shut there, the keyboard goes back to the button.
  type(''); chip.focus(); chip.click(); await tick(); chip.click(); await tick();
  assert.deepEqual([list().hidden, document.activeElement === chip], [true, true]);
});

test('Escape holds for this "@" until it is deleted; where no thread fits a sentence, no list stands over it', async () => {
  nextLook();
  page.sessions = threads('第 3 季度', 'Weekly');
  page.input.focus(); type('把 @季'); await tick(); assert.equal(list().hidden, false);
  press('Escape'); await tick(); assert.equal(document.activeElement, page.input);
  type('把 @季度'); await tick(); assert.equal(list().hidden, true);
  type('把 @季度 @Wee'); await tick(); assert.equal(list().hidden, false, 'another "@" is another question');
  press('Escape'); type('把 '); await tick(); type('把 @'); await tick(); assert.equal(list().hidden, false);
  press('Escape'); type('把 @x'); void page.composer.submit(); await tick();
  type('@'); await tick(); assert.equal(list().hidden, false, 'a new message begins anew');
  type('装一下 @scope/pkg'); await tick(); assert.deepEqual([list().hidden, markedRow()], [false, null]);
  assert.equal(document.getElementById('stewardTargetStatus').textContent, t('stewardShell.compose.noMatch'));
  type('装一下 @scope/pkg 再跑'); await tick();
  assert.deepEqual([list().hidden, document.getElementById('stewardTargetStatus').textContent], [true, '']);
});

test('words that came back into the box while the list was open are not cut in the wrong place', async () => {
  nextLook();
  page.sessions = threads('Weekly', 'Budget');
  page.input.focus(); type('ask @Bud'); await tick();
  page.composer.giveBack({ text: 'first sentence', attachments: [], note: '' });
  page.input.setSelectionRange(page.input.value.length);
  press('Enter'); await tick();
  assert.deepEqual([page.input.value, page.target()], ['first sentence\nask ', t('stewardShell.compose.targetThread', { title: 'Budget' })]);
});

test('a screen reader hears that the list has opened, which row is marked and how many there are', async () => {
  nextLook();
  page.sessions = threads('Weekly', 'Budget');
  const said = () => ['role', 'aria-expanded', 'aria-autocomplete', 'aria-controls', 'aria-haspopup'].map(name => page.input.getAttribute(name));
  page.input.focus(); type('@'); await tick();
  assert.deepEqual(said(), ['combobox', 'true', 'list', 'stewardTargetPicker', 'listbox']);
  const on = document.getElementById(page.input.getAttribute('aria-activedescendant'));
  assert.deepEqual([on.getAttribute('aria-selected'), on.getAttribute('aria-posinset'), on.getAttribute('aria-setsize')], ['true', '2', '3']);
  press('Escape'); await tick();
  assert.deepEqual([...said(), page.input.getAttribute('aria-activedescendant')], [null, null, null, null, null, null]);
});

test('whole names: the row says name and folder in full, and the receiver keeps what tells two of one name apart', async () => {
  nextLook();
  page.sessions = threads('Weekly', 'Weekly', 'Budget');
  page.input.focus(); type('@Week'); await tick();
  const names = options().map(row => row.querySelector('.steward-target-name').textContent);
  assert.equal(new Set(names).size, 2); assert.ok(names.every(name => name.startsWith('Weekly · ')));
  assert.deepEqual(options().map(row => row.title), names.map(name => name + ' · Plans'));
  press('Enter'); await tick();
  const chip = document.getElementById('stewardTarget');
  assert.equal(page.target(), t('stewardShell.compose.targetThread', { title: names[0] })); assert.equal(chip.title, names[0] + ' · Plans');
  assert.equal(page.composer.routeState().picked.title, 'Weekly', 'his name is still the name');
});

test('two folders of one name are told apart, as in the list on the left; in the look of today the first eight come as they were sent', async () => {
  const session = (id, title, cwd, state = '') => ({ id, title, cwd, updatedAt: '2026-12-2' + id.length + 'T00:00:00Z', state });
  page.sessions = { ok: true, sessions: [session('a', 'One', 'D:\\客户甲\\报价'), session('bb', 'Two', 'D:\\客户乙\\报价'), ...Array.from({ length: 8 }, (_, i) => session('c' + 'c'.repeat(i % 3) + i, 'T' + i, 'D:\\x'))] };
  page.input.focus(); type('@'); await tick(); assert.equal(options().length, 9); assert.deepEqual(options().slice(1, 4).map(row => row.textContent.slice(0, 2)), ['On', 'Tw', 'T0']);
  press('Escape'); type(''); nextLook(); type('@'); await tick(); assert.equal(options().length, 11);
  assert.deepEqual(['One', 'Two'].map(name => options().find(row => row.textContent.startsWith(name)).querySelector('.steward-target-folder').textContent), ['客户甲\\报价', '客户乙\\报价']);
});

test('three thousand threads: a hundred rows are drawn, the rest when somebody scrolls or goes there, and a move touches two rows', async () => {
  nextLook();
  page.sessions = threads(...Array.from({ length: 3000 }, (_, i) => 'thread ' + i));
  page.input.focus(); type('@'); await tick();
  assert.equal(options().length, 100); assert.equal(options()[1].getAttribute('aria-setsize'), '3001');
  const before = options(); press('ArrowDown');
  assert.deepEqual([options()[1] === before[1], markedRow()], [true, 'thread 1']);
  list().scrollTop = list().scrollHeight; await tick(1);
  assert.equal(options().length, 200);
  for (let i = 0; i < 2; i++) press('ArrowUp'); press('ArrowUp');
  assert.deepEqual([options().length, markedRow()], [3001, 'thread 2999'], 'up from the first row leads to the last');
  type('@thread 2999'); await tick(); assert.equal(options().length, 1);
});

test('a failure of the steward names the service as the person calls it, and reads right without a name', async () => {
  const shown = async failure => { await answered({ say: '', error: 'steward.turn_failed', errorClass: 'provider_no_credit', message: 'HTTP 402: no money', ...failure }); return page.feed.lastElementChild.querySelector('.steward-say').textContent; };
  page.state.config.providers.push({ id: 'relay-1', label: '公司中转站' }, { id: 'or-1', label: 'OpenRouter' });
  assert.match(await shown({ providerId: 'relay-1' }), /^公司中转站的余额用完了/);
  assert.match(await shown({ providerId: 'or-1' }), /^OpenRouter 的余额用完了/);
  assert.match(await shown({ providerId: 'gone-1' }), /^gone-1 的余额用完了/, 'removed since: its id is all there is');
  assert.match(await shown({}), /^服务商的余额用完了/);
  try { words = en; assert.match(await shown({}), /^The provider has no credit left/); assert.match(await shown({ providerId: 'relay-1' }), /^公司中转站 has no credit left/); } finally { words = zh; }
});

// Where one is in the talk (steward-away.js feedPlace): the greeting stays in front of whoever has come to it, whoever is at the end stays at the end. The feed is
// a row of numbers here; what the browser does by itself (a hidden feed has no size, and resized() is told when it has one again) the test does.
const HIGH = 400;
async function feedOf(tall) {
  const { feedPlace } = await load('steward-away.js');
  const greeting = { classList: { contains: () => false }, dataset: {}, isConnected: true };
  let top = 0;
  const feed = { clientHeight: HIGH, scrollHeight: Math.max(tall, HIGH), children: [greeting], querySelector: () => greeting, get scrollTop() { return top; }, set scrollTop(to) { top = Math.max(0, Math.min(to, this.scrollHeight - this.clientHeight)); } };
  const place = feedPlace({ feedEl: () => feed, t });
  return { feed, place, greeting, grow: to => { feed.scrollHeight = Math.max(to, HIGH); } };
}

test('back from the workbench to a report that has grown meanwhile: the greeting is still in front', async () => {
  const { feed, place, greeting, grow } = await feedOf(300);
  place.drawn(greeting, null);
  place.follow();                      // the report is drawn once more, all of it in sight
  place.leave('');
  grow(760);                           // three requests have come into it
  place.back();
  place.resized();                     // the feed has its size again
  assert.equal(feed.scrollTop, 0);
  place.follow();                      // a row comes below before the server has answered
  assert.equal(feed.scrollTop, 0);
  place.drawn(greeting, place.now());  // and the visit is drawn again
  place.resized();
  assert.equal(feed.scrollTop, 0);
});

test('the pictures of the report come late, then the window gets narrower: the greeting is still in front', async () => {
  const { feed, place, greeting, grow } = await feedOf(300);
  place.drawn(greeting, null);
  place.follow();
  grow(760);
  place.resized();
  assert.equal(feed.scrollTop, 0);
  grow(860);                           // a word of his own comes below: the sign at the lower edge tells of it
  place.follow();
  assert.equal(feed.scrollTop, 0);
});

test('something comes unasked under a greeting that was all in sight: the report stays when both do not fit', async context => {
  const { feed, place, greeting, grow } = await feedOf(300), root = document.documentElement, look = root.getAttribute('data-look');
  root.setAttribute('data-look', 'next'); context.after(() => { if (look === null) root.removeAttribute('data-look'); else root.setAttribute('data-look', look); });
  place.drawn(greeting, null);
  grow(390); place.follow();
  assert.equal(feed.scrollTop, 0, 'it fits');
  grow(410); place.follow();
  assert.equal(feed.scrollTop, 0, 'a few pixels too high: still the greeting');
  grow(900); place.follow();
  assert.equal(feed.scrollTop, 0, 'what waits stays in sight');
  place.toEnd();                       // they say something
  grow(1000); place.follow();
  assert.equal(feed.scrollTop, 600, 'and go along with the answer');
});

test('whoever is gone before the first visit is drawn finds the greeting in front', async () => {
  const { feed, place, greeting, grow } = await feedOf(0);
  place.leave('');
  place.follow();
  place.drawn(greeting, null);
  grow(760);
  place.back();
  place.resized();
  place.drawn(greeting, place.now());
  place.resized();
  assert.equal(feed.scrollTop, 0);
});

test('a talk that was all in sight when one left: back in the middle of the answer, one goes along with it', async () => {
  const { feed, place, greeting, grow } = await feedOf(300);
  place.drawn(greeting, null);
  place.toEnd();                       // the person has said something, and it all still fits
  place.leave('');
  grow(700);                           // the answer grows while they are in the workbench
  place.back();
  place.resized();
  assert.equal(feed.scrollTop, 300);
  grow(900);
  place.follow();
  assert.equal(feed.scrollTop, 500);
});

test('a talk that was all in sight is drawn again with more in it: one goes along with it', async () => {
  const { feed, place, greeting, grow } = await feedOf(300);
  place.drawn(greeting, null);
  place.toEnd();
  const held = place.now();
  grow(700);
  place.drawn(greeting, held);
  assert.equal(feed.scrollTop, 300);
});

test('a visit without a greeting can be drawn again', async context => {
  const before = globalThis.ResizeObserver, seen = [];
  globalThis.ResizeObserver = class { disconnect() {} observe(node) { if (!node) throw new TypeError('not an element'); seen.push(node); } };
  context.after(() => { globalThis.ResizeObserver = before; });
  const { place, greeting } = await feedOf(300);
  place.drawn(undefined, { atEnd: false, greeted: false, place: 0 });
  place.drawn(greeting, null);
  assert.deepEqual(seen, [greeting]);
});

test('whoever has begun to talk, or has left at the end, stays at the end', async () => {
  const { feed, place, greeting, grow } = await feedOf(300);
  place.drawn(greeting, null);
  place.toEnd();                       // the person has said something
  grow(760);
  place.resized();
  assert.equal(feed.scrollTop, 360);
  place.leave('');
  grow(900);
  place.back();
  place.resized();
  assert.equal(feed.scrollTop, 500);
  grow(1000);
  place.follow();
  assert.equal(feed.scrollTop, 600);
});

test('whoever has read further up finds the same place again', async () => {
  const { feed, place, greeting, grow } = await feedOf(900);
  place.drawn(greeting, null);
  feed.scrollTop = 90;
  place.scrolled();
  place.leave('');
  grow(1200);
  place.back();
  place.follow();
  assert.equal(feed.scrollTop, 90);
});

test('a free memory in the conversation has a button with its own receipt, and an old record without a version has none', async () => {
  const old = { kind: 'thread_memory', before: [], sessionId: 'sess_T' };
  const action = undoRef => ({ tool: 'steward_thread_memory_set', result: { ok: true, sessionId: 'sess_T', undoRef } });
  await say('report');
  page.streams.at(-1).reply({ actions: [action(old), action({ ...old, thread: 'Weekly', given: [{ says: 'Units', key: 'project:units', mark: 'version' }] })] });
  await tick();
  const boxes = page.feed.querySelectorAll('[data-receipt="thread-memory"]');
  assert.equal(boxes.length, 1); assert.match(boxes[0].textContent, /Weekly/); assert.match(boxes[0].textContent, /Units/);
  page.press(t('memoryReceipt.takeBack'), boxes[0]); await tick();
  assert.deepEqual(page.calls.filter(([route]) => route === '/api/session/memory-pins'), [['/api/session/memory-pins', { sessionId: 'sess_T', action: 'take-back', key: 'project:units', mark: 'version' }]]);
  assert.equal(boxes[0].querySelector('[role="status"]').textContent, t('memoryReceipt.unknown'));
});
