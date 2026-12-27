'use strict';
// Esc in the steward's view (3.2.1) closes what is on top and nothing else: a menu of the header, or the word in the search box,
// is not the right column. The whole view runs as it is, on the page of index.html (lib/page-dom.js), with a server of fixed answers.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { install, markup, tick, PUBLIC } = require('../lib/page-dom');
const load = name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href);

const refused = ({ status, ...error }) => { throw Object.assign(new Error(JSON.stringify({ ok: false, error })), { status }); };   // what net.js throws
let world;
test('Esc closes the open menu or leaves the search box, the right column stays; a plain Esc still folds it', async () => {
  install();
  const every = globalThis.setInterval;
  globalThis.setInterval = (...args) => every(...args).unref();   // the polls of the view do not keep this process
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8'), body = html.slice(html.indexOf('<body'), html.indexOf('</body>'));
  markup(body.slice(body.indexOf('>') + 1).replace(/<script[\s\S]*?<\/script>/g, ''));
  document.documentElement.setAttribute('data-shell-mode', 'steward');
  globalThis.matchMedia = query => { const least = /min-width:\s*(\d+)/.exec(query); return { matches: least ? innerWidth >= Number(least[1]) : false, addEventListener() {}, removeEventListener() {} }; };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.MutationObserver = class { observe() {} disconnect() {} };
  globalThis.ResizeObserver = globalThis.MutationObserver;
  await load('mission-state.js');
  const heard = new Map(), eventStream = { on: (name, work) => { heard.set(name, [...(heard.get(name) || []), work]); return () => {}; }, isConnected: () => true, sync() {} };
  const row = { sessionId: 'sess_A', missionId: 'sess_A', title: 'Budget', displayTitle: 'Budget', status: 'none', turnSeq: 1, lastTurn: { ok: true }, updatedAt: new Date().toISOString(), aggregateState: 'done', threadCount: 1, acceptance: { done: 0, total: 0 }, pending: {} };
  const rows = [row, { ...row, sessionId: 'sess_B', title: 'Letter', displayTitle: 'Letter' }];
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: true, missions: rows }), { headers: { 'content-type': 'application/json' } });
  const api = async (url, options) => (url === '/api/chat/answer' && world?.answers ? (world.answers.push(JSON.parse(options.body)), { ok: true }) : url.startsWith('/api/permission/') && (await world?.hold, world?.refuse) ? refused(world.refuse) : url.startsWith('/api/interventions') ? { ok: true, pending: world?.asking || [] } : url.startsWith('/api/sessions/') ? { ok: true, session: { id: 'sess_A', title: 'Budget', turnSeq: 1, messages: world?.said || [] }, displayTitle: 'Budget' } : { ok: true, missions: rows, pending: [] });
  const state = { config: { stewardEnabledV1: true, permissionMode: 'default', providers: [{ id: 'p', type: 'openai', model: 'm' }], activeProvider: 'p' }, sessions: [], status: {}, activeTurns: new Map() };
  const { createStewardShellDomain } = await load('steward-shell.js'), { createAppFrame } = await load('app-frame.js');
  // Bound in the order of app.js.
  const applied = [];
  const shell = createStewardShellDomain({ api, state, eventStream, t: key => key, applyShellMode: mode => { applied.push(mode); return mode; } });
  createAppFrame({ applyShellMode: mode => mode }).bindAppFrame();
  shell.bindStewardShell();
  await tick(20);
  const $ = id => document.getElementById(id), column = () => [shell.drawer.isOpen(), localStorage.getItem('wcw.stewardSideCollapsed')];
  world = { shell, heard, $, rows, state, applied };
  if (!shell.drawer.isOpen()) { await shell.drawer.openThread('sess_A'); await tick(20); }
  assert.deepEqual(column(), [true, null]);
  const esc = () => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  for (const [button, menu] of [['stewardShieldBtn', 'stewardShieldMenu'], ['appGearBtn', 'appGearMenu']]) {
    $(button).focus(); $(button).click();
    assert.equal($(menu).hidden, false, menu + ' is open');
    esc();
    assert.equal($(menu).hidden, true, menu + ' is closed');
    assert.deepEqual(column(), [true, null], 'the column stays after ' + menu);
    assert.notEqual(document.activeElement.id, 'stewardComposerInput');
  }
  $('sessionSearch').focus(); esc();
  assert.deepEqual(column(), [true, null], 'the column stays after the search box');
  assert.equal(document.activeElement.id, 'sessionSearch');
  $('stewardDrawerMaxBtn').click(); assert.equal(document.activeElement.id, 'stewardBoardMax'); esc();
  assert.deepEqual(column(), [true, null], 'nor after the limit above the list, where a button of the column leads');
  let reached = 0; const later = () => { reached += 1; }; document.addEventListener('keydown', later);
  $('appGearBtn').click(); esc();
  assert.equal(reached, 0, 'the Esc of the gear menu is used up, whoever else listens');
  document.removeEventListener('keydown', later);
  $('stewardDrawerInput').focus(); esc();
  assert.equal(shell.drawer.isOpen(), false);
});

test('while the thread writes, the buttons of the column stay the same ones', async () => {
  const { shell, heard, $ } = world;
  await shell.drawer.openThread('sess_A'); await tick(20);
  const buttons = () => ['stewardDrawerTabs', 'stewardDrawerQuickRepliesRow'].flatMap(id => $(id).querySelectorAll('button')), live = textTail => heard.get('thread.live').forEach(work => work({ sessionId: 'sess_A', textTail, tool: '', iterations: 1 }));
  live('one'); await tick();
  const before = buttons();
  assert.ok(before.length >= 4, 'two threads, "+ Thread" and a quick reply: ' + before.map(button => button.textContent));
  before.at(-1).focus();
  live('one two'); await tick();
  assert.deepEqual(buttons().map((button, i) => button === before[i]), before.map(() => true));
  assert.equal(document.activeElement, before.at(-1));
  await shell.drawer.openThread('sess_B'); await tick(20);
  assert.equal($('stewardDrawerTabs').querySelector('[aria-selected="true"]').dataset.sessionId, 'sess_B', 'another thread is drawn');
});

test('the buttons under "it asks you" stay the same ones while the question does', async () => {
  const { shell, heard, $, rows } = world;
  Object.assign(rows[1], { aggregateState: 'needs_you', pending: { permissions: 1 }, asksYou: { kind: 'permission', toolName: 'powershell_run', tier: 'exec', text: 'run a command' } });
  const ask = (id, command) => ({ id, type: 'permission', status: 'pending', sessionId: 'sess_B', toolName: 'powershell_run', tier: 'exec', input: { command }, requestedAt: new Date().toISOString() });
  const buttons = () => $('stewardDrawerAskOptions').querySelectorAll('button'), look = async () => { heard.get('thread.live').forEach(work => work({ sessionId: 'sess_B', textTail: 'x' + Math.random(), tool: '', iterations: 1 })); await shell.drawer.refreshOnce(); await tick(20); };
  world.asking = [ask('perm_1', 'Get-Date')]; await look();
  const before = buttons();
  assert.ok(before.length >= 2, 'allow and deny');
  before.at(-1).focus(); await look();
  assert.deepEqual(buttons().map((button, i) => button === before[i]), before.map(() => true));
  assert.equal(document.activeElement, before.at(-1));
  world.asking = [ask('perm_2', 'Get-Date')]; await look();
  assert.ok(!buttons().includes(before[0]), 'another question has buttons of its own');
  // The line after an answer belongs to that question: it goes when the next one comes, not before.
  const note = () => $('stewardDrawerNote').textContent;
  await new Promise(done => setTimeout(done, 650));   // a button that has just come does not count a press yet
  buttons()[0].onpointerdown(); buttons()[0].click(); await tick(20); assert.match(note(), /drawer\.answered$/);
  await look(); assert.match(note(), /drawer\.answered$/, 'the question may still be there for a moment');
  world.asking = []; await look(); assert.match(note(), /drawer\.answered$/);
  world.asking = [ask('perm_3', 'Get-Item x')]; await look(); assert.equal(note(), '');
  // The same for a line that says why an answer did not go through. Settled elsewhere: it explains why the card is gone, until
  // another question comes. Not delivered: it goes with the question, whoever settled that.
  const pressFirst = async refusal => { await new Promise(done => setTimeout(done, 650)); world.refuse = refusal; buttons()[0].onpointerdown?.(); buttons()[0].click(); await tick(20); world.refuse = null; };
  await pressFirst({ status: 404, code: 'permission.not_pending', message: 'unknown or expired request' }); assert.match(note(), /drawer\.failed$/);
  world.asking = []; await look(); assert.match(note(), /drawer\.failed$/, 'why it is gone');
  world.asking = [ask('perm_4', 'Get-Item y')]; await look(); assert.equal(note(), '', 'not under another question');
  await pressFirst({ status: 503, code: 'intervention.persist_failed', message: 'could not record it' }); assert.match(note(), /drawer\.failed$/);
  await look(); assert.match(note(), /drawer\.failed$/, 'the question is still there');
  world.asking = []; await look(); assert.equal(note(), '');
  world.asking = [ask('perm_5', 'Get-Item z')]; await look();
  // The answer is still on its way when the person looks at another thread: the line does not land there.
  await new Promise(done => setTimeout(done, 650));
  let arrive; world.hold = new Promise(done => { arrive = done; });
  buttons()[0].onpointerdown(); buttons()[0].click(); await tick(5);
  world.asking = []; await shell.drawer.openThread('sess_A'); await tick(20); arrive(); world.hold = null; await tick(20);
  assert.equal(note(), ''); await shell.drawer.openThread('sess_B'); await tick(20);
  // Nor does the line about one that was refused: it is said by itself, with the name of its thread.
  world.asking = [ask('perm_6', 'Get-Item q')]; await look(); await new Promise(done => setTimeout(done, 650));
  world.hold = new Promise(done => { arrive = done; }); world.refuse = { status: 404, code: 'permission.not_pending', message: 'unknown or expired request' };
  buttons()[0].onpointerdown(); buttons()[0].click(); await tick(5); world.asking = []; await shell.drawer.openThread('sess_A'); await tick(20);
  arrive(); await tick(20); world.hold = world.refuse = null;
  assert.equal(note(), ''); assert.match($('toastTray').textContent, /answerNotDelivered/); $('toastTray').replaceChildren(); await shell.drawer.openThread('sess_B'); await tick(20);
  // The card that has the focus goes away: to the next card, then to the message box. That is nobody writing: the column may still
  // go to another thread by itself. A box with an old draft does not take the focus, the title does. A focus elsewhere stays there.
  const card = async list => { world.asking = list; Object.assign(rows[1], list.length ? { asksYou: { kind: 'permission', toolName: 'powershell_run', tier: 'exec', text: 'run a command' } } : { asksYou: null, pending: {}, aggregateState: 'done' }); await look(); };
  await card([ask('perm_7', 'Get-Item a')]); buttons().at(-1).focus(); await card([ask('perm_8', 'Get-Item b')]); assert.equal(document.activeElement.id, 'stewardDrawerAsk');
  await card([]); assert.equal(document.activeElement.id, 'stewardDrawerInput'); assert.equal(shell.drawer.staysPut(), false);
  await card([ask('perm_9', 'Get-Item c')]); assert.equal(document.activeElement.id, 'stewardDrawerInput');
  buttons().at(-1).focus(); $('stewardDrawerInput').value = 'an old draft'; await card([]); assert.equal(document.activeElement.id, 'stewardDrawerTitle'); $('stewardDrawerInput').value = '';
  // Somebody writes an answer and the question goes: the cursor does not land in the message box, the rest of the answer would be sent as a message.
  const question = id => ({ id, type: 'question', status: 'pending', sessionId: 'sess_B', requestedAt: new Date().toISOString(), questions: [{ id: 'q', question: 'A or B?', answerMode: 'text', allowOther: true, options: [] }] });
  await card([question('q_1')]); const answer = $('stewardDrawerAskInput'); answer.focus(); answer.value = 'Take A, but'; await card([]);
  assert.equal(document.activeElement.id, 'stewardDrawerTitle'); answer.value = '';
  // The cursor that only rests in the message box does not keep the next thread from getting the focus; one key there, and somebody is writing.
  await card([ask('perm_10', 'Get-Item d')]); buttons().at(-1).focus(); await card([]); assert.equal(document.activeElement.id, 'stewardDrawerInput');
  await shell.drawer.openThread('sess_A'); await tick(20); assert.equal(document.activeElement.id, 'stewardDrawerTitle');
  await shell.drawer.openThread('sess_B'); await tick(20); await card([ask('perm_11', 'Get-Item e')]); buttons().at(-1).focus(); await card([]);
  $('stewardDrawerInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true })); await shell.drawer.openThread('sess_A'); await tick(20); assert.equal(document.activeElement.id, 'stewardDrawerInput');
  await shell.drawer.openThread('sess_B'); await tick(20);
  // Refused after the next question is already there: said by itself, with the name of the thread, not under that question.
  await card([ask('perm_12', 'Get-Item f')]); await new Promise(done => setTimeout(done, 650)); $('toastTray').replaceChildren();
  world.hold = new Promise(done => { arrive = done; }); world.refuse = { status: 404, code: 'permission.not_pending', message: 'unknown or expired request' };
  buttons()[0].onpointerdown(); buttons()[0].click(); await tick(5); await card([ask('perm_13', 'Get-Item g')]); arrive(); await tick(20); world.hold = world.refuse = null;
  assert.equal(note(), ''); assert.match($('toastTray').textContent, /answerNotDelivered/); $('toastTray').replaceChildren();
  world.asking = []; Object.assign(rows[1], { aggregateState: 'done', pending: {}, asksYou: null }); await look();
  assert.equal(buttons().length, 0);
});

test('words begun for one question are never sent to the next one', async t => {
  const { shell, $, rows } = world, sent = () => world.answers || [];
  const question = (id, text, more) => ({ id, type: 'question', status: 'pending', sessionId: 'sess_B', requestedAt: new Date().toISOString(), questions: [{ id: 'q', question: text, answerMode: 'text', allowOther: true, options: [], ...more }] });
  const card = async list => { world.asking = list; Object.assign(rows[1], list.length ? { aggregateState: 'needs_you', asksYou: { kind: 'question', text: list[0].questions[0].question } } : { asksYou: null, pending: {}, aggregateState: 'done' }); await shell.drawer.refreshOnce(); await tick(20); };
  const box = $('stewardDrawerAskInput'), old = $('stewardDrawerAskOld'), send = async () => { $('stewardDrawerAskSendBtn').click(); await tick(20); };
  const write = text => { box.value = text; box.dispatchEvent(new Event('input', { bubbles: true })); };
  world.answers = []; await shell.drawer.openThread('sess_B'); await tick(20);
  await card([question('q_A', 'Which colour?')]); write('blue, but');
  assert.equal(old.hidden, true);
  // Answered in another window; the thread asks the next thing at once.
  await card([question('q_B', 'Delete the folder?')]);
  assert.equal(box.value, 'blue, but', 'the words stay'); assert.equal(old.hidden, false); assert.match(old.textContent, /askWordsOther|Which colour/);
  await send(); assert.deepEqual(sent(), []); assert.equal(box.value, 'blue, but'); assert.match($('stewardDrawerNote').textContent, /askWordsHeld/);
  // The same with a pause between the two questions, and after a look at another thread.
  await card([]); await card([question('q_C', 'And the log?')]); await send(); assert.deepEqual(sent(), []);
  await shell.drawer.openThread('sess_A'); await tick(20); assert.equal(box.value, ''); await shell.drawer.openThread('sess_B'); await tick(20);
  assert.equal(box.value, 'blue, but'); assert.equal(old.hidden, false); await send(); assert.deepEqual(sent(), []);
  // Whoever has read the new question may use the words for it.
  old.querySelector('button').click(); assert.equal(old.hidden, true); await send();
  assert.deepEqual(sent().map(body => [body.questionId, body.content]), [['q_C', 'blue, but']]); assert.equal(box.value, '');
  // Words written for this question, and words after an emptied box, go straight through.
  await card([question('q_D', 'Which size?')]); write('x'); write(''); await card([question('q_E', 'Which day?')]); write('Monday'); assert.equal(old.hidden, true); await send();
  assert.equal(sent().at(-1).questionId, 'q_E');
  // An option that was pressed for the question before does not answer the one that took its place under the hand.
  const pick = { answerMode: 'single', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] }, count = sent().length;
  // The clock of the page stands still here: on a busy machine more than the guard's 600 ms pass between drawing and pressing.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await card([question('q_F', 'Keep it?', pick)]); await card([question('q_G', 'Remove it?', pick)]);
  const button = $('stewardDrawerAskOptions').querySelectorAll('button')[0]; button.onpointerdown?.(); button.click(); await tick(20); assert.equal(sent().length, count);
  t.mock.timers.tick(650); button.onpointerdown?.(); button.click(); await tick(20); assert.equal(sent().at(-1).questionId, 'q_G'); t.mock.timers.reset();
  await card([]); world.asking = [];
});

test('"It last said" keeps the numbers of a list with their words, and shows where it was cut', async () => {
  const { shell, $ } = world, quote = async content => {
    world.said = [{ role: 'assistant', content, turnSeq: 1 }];
    await shell.drawer.openThread('sess_B'); await tick(20); await shell.drawer.openThread('sess_A'); await tick(20);
    return $('stewardDrawerLastSayText').textContent;
  };
  assert.equal(await quote('Here is the answer.\n\n1. first\n2. second'), 'Here is the answer.\n\n1. first\n2. second');
  assert.equal(await quote('Three steps.\r\n1. first\r\n2. second\r\n3. third'), 'Three steps.\n1. first\n2. second …');
  assert.equal(await quote('One. Two. Three.'), 'One. Two. Three.');
  assert.match(await quote('One. Two.\n\n```\ncode\n```\n1. first\n2. second'), /\n```\n\n…$/, 'the end of a code block stays alone on its line');
  world.said = [];
});

test('a refused key is told in the column as in the workbench, with "Change key", and the thread is not called wrapped up', async () => {
  const { shell, $, rows, state } = world, opened = [];
  const { createSessionExperienceDomain } = await load('session-experience.js'), { createChatStaticRenderer } = await load('chat-static-renderer.js'), { privacyFailure } = await load('privacy-failure.js');
  const { errorCard } = createSessionExperienceDomain({ privacyFailure, openModal: id => opened.push(id), switchSettingsTab: tab => opened.push(tab) });
  const { turnFailureCard } = createChatStaticRenderer({ privacyFailure, errorCard });
  const page = () => new Proxy({}, { get: () => () => {} });
  shell.drawer.setResultViews({ artifactsView: page, changesView: page, failureCard: (segment, msg) => turnFailureCard(segment, msg, ['fixKey', 'providers']) }, null);
  const failed = text => ({ role: 'assistant', turnSeq: 2, content: text, providerId: 'p', segments: [{ type: 'error', text, errorClass: 'provider_misconfigured' }] }), said = { role: 'assistant', content: 'The earlier answer.', turnSeq: 1 };
  const show = async (messages, lastTurn) => { world.said = messages; Object.assign(rows[0], { turnSeq: 2, lastTurn: { seq: 2, ...lastTurn } }); await shell.drawer.openThread('sess_B'); await tick(20); await shell.drawer.openThread('sess_A'); await tick(30); return $('stewardDrawerFailure'); };
  const box = await show([said, { role: 'user', content: 'go' }, failed('[Fake 请求失败] HTTP 401: {"error":{"message":"无效的令牌"}}')], { ok: false });
  assert.equal(box.hidden, false); assert.match(box.textContent, /无效的令牌/);
  const buttons = box.querySelectorAll('.error-card-actions button');
  assert.equal(buttons.length, 1, 'only "Change key": trying again is among the things one can say below');
  buttons[0].click(); assert.deepEqual(opened, ['settingsModal', 'providers']);
  // A thread of Claude Code that protection does not let begin: the reason stands in both places. The button for another engine opens the
  // menu of the thread in the workbench, so only the workbench has it.
  const refusal = { type: 'error', text: 'privacy.engine_not_supported', errorClass: '', code: 'privacy.engine_not_supported' }, card = offer => turnFailureCard(refusal, { role: 'assistant' }, offer);
  assert.deepEqual([card(null), card(['fixKey', 'providers'])].map(one => [one.textContent.includes('privacy.failure.engine'), one.querySelectorAll('.error-card-btn').length]), [[true, 1], [true, 0]]);
  assert.ok(turnFailureCard({ ...refusal, text: 'privacy.image_expired', code: 'privacy.image_expired' }, { role: 'assistant' }), 'a picture whose time is over has a sentence, too');
  assert.match($('stewardDrawerActivityDoing').textContent, /stoppedSince/);
  assert.equal(box.parentNode.id, 'stewardDrawerLastSay', 'a part of the overview: the other pages of the column hide it');
  await shell.drawer.openThread('sess_A'); await tick(20);
  assert.equal(box.querySelector('.error-card-actions button'), buttons[0], 'the same button while nothing has changed');
  assert.equal((await show([said, { role: 'user', content: 'go' }, failed('x'), { role: 'user', content: 'again' }, { ...said, turnSeq: 3 }], { ok: true })).hidden, true, 'gone after a turn that worked');
  assert.match($('stewardDrawerActivityDoing').textContent, /settledSince/);
  world.said = [];
});

test('a turn that was never sent has its card after a reload too, with a next step', async () => {
  const { createSessionExperienceDomain } = await load('session-experience.js'), { createChatStaticRenderer } = await load('chat-static-renderer.js'), { privacyFailure } = await load('privacy-failure.js');
  const { errorCard } = createSessionExperienceDomain({}), { turnFailureCard } = createChatStaticRenderer({ privacyFailure, errorCard });
  const card = turnFailureCard({ type: 'error', text: '[Fake 请求失败] role library locked', errorClass: 'launch_error' }, { providerId: 'p' });
  assert.equal(card?.dataset.kind, 'launch'); assert.match(card.textContent, /role library locked/); assert.doesNotMatch(card.textContent, /请求失败/);
  assert.equal(card.querySelectorAll('.error-card-actions button').length, 1);
});

test('Settings keeps this window’s view until the steward is enabled again', () => {
  const { shell, state, applied } = world;
  document.documentElement.setAttribute('data-shell-mode', 'classic');
  localStorage.setItem('wcw.shellMode', 'classic');
  shell.syncStewardShellAvailability();
  applied.length = 0;
  localStorage.setItem('wcw.shellMode', 'steward'); // another window
  assert.equal(shell.syncStewardShellAvailability(), 'classic');
  assert.deepEqual(applied, []);
  state.config.stewardEnabledV1 = false;
  localStorage.setItem('wcw.shellMode', 'classic');
  shell.syncStewardShellAvailability();
  state.config.stewardEnabledV1 = true;
  localStorage.setItem('wcw.shellMode', 'steward');
  shell.syncStewardShellAvailability();
  shell.syncStewardShellAvailability(); // while the transition is queued
  assert.deepEqual(applied, ['steward']);
});
