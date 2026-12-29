'use strict';
// A plan is one card (public/js/turn-plan.js): while it waits for the person, once it is decided, and in the thread that is opened
// again. The real page modules are driven (lib/two-drawings.js). That the end of a turn looks like its thread that is opened again:
// unit/turn-parity.test.js.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openTwoDrawings } = require('../lib/two-drawings');
const { tick } = require('../lib/page-dom');

let down = 0, two, t, asked = [], hint = [], answer = () => ({ ok: true }), bound = [];
const note = (where, node, locator, words) => { if (locator.slot === 'segment-markdown') bound.push([where, node.className, locator.segmentIndex, words]); };
before(async () => {
  two = await openTwoDrawings({ renderMarkdown: text => `<b>${text}</b>`, decidePlan: async (...args) => { asked.push(args); return answer(...args); }, setComposerHint: words => { hint.push(words); }, maybeScrollToBottom: () => { down += 1; },
    bindMermaidDocument: (...args) => note('thread', ...args) });
  t = two.t;
});
beforeEach(() => { asked = []; hint = []; bound = []; answer = () => ({ ok: true }); });
after(() => two?.close());

const says = text => ({ type: 'assistant_delta', text }), plan = (markdown = 'PLAN: 做', planId = 'p') => ({ type: 'plan', planId, markdown }), decided = (decision, note, planId = 'p') => ({ type: 'plan_decision', planId, decision, ...(note ? { note } : {}) });
const STOP = { type: 'STOP' }, who = { type: 'meta', engine: 'openai', providerLabel: 'DeepSeek' };
const cardOf = host => host.querySelector('.plan-card'), buttons = card => card.querySelectorAll('button'), pill = card => card.querySelector('.narrative-state-pill').textContent, remark = card => card.querySelector('.narrative-state-note')?.textContent || '';
const looks = card => [card.querySelector('details').open, pill(card), remark(card), buttons(card).length];
const press = (card, key) => { const button = buttons(card).find(node => node.textContent === t(key)); assert.ok(button, key); button.click(); return tick(3); };
const stored = (more, message = {}, options) => cardOf(two.rowOf({ role: 'assistant', turnSeq: 1, segments: [{ id: 'segment-1', type: 'plan', planId: 'p', markdown: 'PLAN: 做', status: 'approved', ...more }], ...message }, options));

for (const [planRejected, planNote] of [['rejected', '先别改'], ['expired', 'plan approval timed out']]) test('copy and readable exports keep the ' + planRejected + ' plan outcome without a second streamed message', () => {
  const { bracedBlock, functionBlock } = require('../lib/source-slice');
  const source = require('node:fs').readFileSync(require.resolve('../../ruyi-workbench/app/src/09-workflow.js'), 'utf8');
  const privacy = require('node:fs').readFileSync(require.resolve('../../ruyi-workbench/app/src/13ab-privacy-api.js'), 'utf8');
  const exportWithNotes = require('node:vm').runInNewContext('(' + functionBlock(privacy, 'exportWithNotes') + ')');
  const doctorLocaleCatalog = locale => locale ? require('../../ruyi-workbench/app/public/locales/' + locale + '.json') : {};
  const finish = bracedBlock(source, 'if (end.planRejected)');
  assert.ok(finish);
  for (const locale of ['zh-CN', 'en-US', '']) {
    const events = [], session = { providerHistory: [] }, said = { text: 'PLAN: 做' };
    require('node:vm').runInNewContext(finish, { end: { planRejected, planNote }, session, said, config: { locale }, doctorLocaleCatalog, onEvent: event => events.push(event) });
    assert.deepEqual(events, []);
    const outcome = locale ? doctorLocaleCatalog(locale)['plan.result.' + planRejected] : planRejected === 'expired' ? '[计划已过期]' : '[计划被拒绝]';
    assert.ok(outcome);
    const expected = 'PLAN: 做\n\n' + outcome + (planRejected === 'expired' ? '' : '\n先别改');
    assert.equal(said.text, expected);
    const message = { role: 'assistant', content: said.text, segments: [{ type: 'plan', planId: 'p', markdown: 'PLAN: 做', status: planRejected === 'expired' ? 'cancelled' : 'rejected', note: planNote }] };
    assert.equal(exportWithNotes(message, message.content, t), expected);
    assert.equal(two.rowOf(message).querySelectorAll('.bubble').length, 0);
    assert.match(session.providerHistory.at(-1).content, planRejected === 'expired' ? /过期/ : /先别改/);
  }
});

test('the timeout decision marks expiration in the stream and the saved plan', async () => {
  const { functionBlock } = require('../lib/source-slice');
  const source = require('node:fs').readFileSync(require.resolve('../../ruyi-workbench/app/src/07-autonomy.js'), 'utf8');
  const request = require('node:vm').runInNewContext('(' + functionBlock(source, 'requestPlanApproval') + ')', {
    makeId: () => 'p', pendingPlans: new Map(), registerIntervention() {}, settleIntervention() {}, PermissionWaitHooks: { wait: (_, answer) => answer },
    schedulerAskWaitOverrideMs: () => 1, setTimeout, runAutomaticInterventionDecision: (_, fallback) => fallback(),
  });
  const script = [], decision = await request('s', 'PLAN: 做', event => script.push(event));
  assert.equal(decision.expired, true);
  assert.equal(script.at(-1).expired, true);
  const { row, message } = await two.turn(script);
  assert.equal(message.segments[0].status, 'cancelled');
  for (const host of [row, two.rowOf(message)]) assert.equal(remark(cardOf(host)), t('plan.result.expired'));
});

test('a long remark cannot be approved with the last instruction silently cut off', async () => {
  const run = await two.begin(plan()), card = cardOf(run.row);
  await press(card, 'plan.card.amend');
  const field = card.querySelector('textarea');
  const pasted = 'x'.repeat(2000) + ' do not send';
  field.value = field.maxLength >= 0 ? pasted.slice(0, field.maxLength) : pasted;
  field.oninput();
  await press(card, 'plan.card.approveWithNote');
  await press(card, 'plan.card.approve');
  assert.equal(asked.length, 0);
  assert.equal(field.value, pasted);
  const limit = card.querySelector('.field-help'); assert.match(limit.textContent, /2000/);
  assert.equal(limit.hidden, false);
  field.value = 'short'; field.oninput(); assert.equal(limit.hidden, true, 'not said for every short remark');
  field.value = 'x'.repeat(2000); field.oninput(); assert.equal(limit.hidden, false);
  await press(card, 'plan.card.approveWithNote');
  assert.equal(asked[0][2], field.value);
  assert.equal(remark(card), t('chat.planNoteContinued', { text: field.value }));
  await run.end();
});

test('a selected streamed plan stays until release and only the new controls are announced', async ctx => {
  const run = await two.begin(says('PLAN: 做')), bubble = run.row.querySelector('.bubble'), text = bubble.lastChild;
  const real = document.getSelection;
  const release = () => { document.getSelection = real; document.dispatchEvent(new two.page.Event('selectionchange')); };
  ctx.after(release);
  document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => ({ intersectsNode: node => node.contains(text) }) });
  document.dispatchEvent(new two.page.Event('selectionchange'));
  run.now(says('，保留原件'), plan('PLAN: 做，保留原件'));
  const card = cardOf(run.row), body = card.querySelector('.plan-card-body');
  assert.ok(run.row.contains(text));
  assert.equal(body.hidden, true);
  assert.equal(bubble.textContent, 'PLAN: 做，保留原件');
  assert.equal(buttons(card)[0].closest('[aria-live="off"]'), null);
  release(); await tick(4);
  assert.ok(!run.row.contains(text) && !body.hidden);
  assert.equal(body.getAttribute('aria-live'), 'off');
  await run.end();
});

test('while it waits: open, with three buttons, and it says who proposed it. The words stand in a <details> that every way of reading opens', async () => {
  const run = await two.begin(who, says('PLAN: 做'), plan()), card = cardOf(run.row), text = card.querySelector('details');
  assert.deepEqual([looks(card), hint.at(-1), run.row.querySelectorAll('.bubble').length], [[true, t('narrative.status.pending'), '', 3], t('plan.awaitingApproval'), 0]);
  assert.equal(text.children[0].tagName, 'SUMMARY'); assert.ok(text.children[0].textContent.includes(t('plan.card.heading', { engine: 'DeepSeek' })), text.children[0].textContent);
  assert.equal(text.children[1].textContent, 'PLAN: 做'); assert.ok(buttons(card).every(node => !text.contains(node)), 'the buttons are not folded away with the words');
  await run.hear(plan()); assert.equal(run.row.querySelectorAll('.plan-card').length, 1, 'the same news once more');
  await run.end();
});

test('yes, with a remark: asked once, the card becomes one line that opens again, the remark stands there once, and the keyboard stays at the card', async () => {
  const run = await two.begin(who, plan()), card = cardOf(run.row); let go; answer = () => new Promise(done => { go = () => done({ ok: true }); });
  const followed = down; await press(card, 'plan.card.amend'); assert.equal(down, followed + 1, 'whoever follows the end sees the button below the box, too'); const field = card.querySelector('textarea'); assert.equal(document.activeElement, field); assert.ok(field.getAttribute('aria-label'));
  field.value = ' 先测 '; await press(card, 'plan.card.approveWithNote'); await press(card, 'plan.card.approveWithNote'); assert.deepEqual(asked, [['p', 'approve', '先测']], 'a second click asks nothing');
  assert.equal(buttons(card).length, 4, 'not before the server has it'); buttons(card).find(node => node.textContent === t('plan.card.approveWithNote')).focus(); go(); await tick(3);
  const now = [false, t('narrative.status.approved'), t('chat.planNoteContinued', { text: '先测' }), 0]; assert.deepEqual([looks(card), hint.at(-1), document.activeElement === card.querySelector('summary')], [now, '', true]);
  await run.hear(decided('approve', '先测'), { type: 'plan_note', text: '先测' }, says('做完')); assert.deepEqual(looks(card), now);
  assert.equal(run.row.textContent.split('先测').length, 2, 'once');
  card.querySelector('details').open = true; await run.hear(says('了')); assert.equal(card.querySelector('details').open, true, 'nobody closes it');
  await run.end();
});

test('an answer that the server did not take leaves the buttons', async () => {
  const run = await two.begin(plan()), card = cardOf(run.row);
  for (const said of [null, { ok: false, error: 'gone' }]) { answer = () => said; await press(card, 'plan.card.reject'); assert.equal(buttons(card).length, 3); }
  answer = () => ({ ok: true }); await press(card, 'plan.card.reject'); assert.deepEqual([asked.length, looks(card)], [3, [false, t('narrative.status.rejected'), '', 0]]);
  await run.end();
});

test('decided elsewhere, while he has marked words in it: the words stay in sight', async t2 => {
  const run = await two.begin(plan()), card = cardOf(run.row), body = card.querySelector('.plan-card-body'), real = document.getSelection; t2.after(() => { document.getSelection = real; });
  document.getSelection = () => ({ rangeCount: 1, isCollapsed: false, getRangeAt: () => ({ collapsed: false, intersectsNode: node => node.contains(body) || body.contains(node) }) }); document.dispatchEvent(new two.page.Event('selectionchange'));
  await run.hear(decided('approve')); assert.deepEqual(looks(card), [true, t('narrative.status.approved'), '', 0]);
  document.getSelection = real; document.dispatchEvent(new two.page.Event('selectionchange')); await run.end();
});

test('a turn that dies takes the plan with it: void, no buttons, and nobody is said to have turned it down', async () => {
  const gone = [false, t('narrative.status.cancelled'), t('plan.result.expired'), 0];
  // Stop: the page breaks off its stream at once, before the server says that the question is void.
  const { row, stored: lines, live } = await two.turn([plan(), STOP, decided('reject', 'turn stopped')], { end: 'stop' });
  assert.deepEqual(looks(cardOf(row)), gone); assert.deepEqual(live.filter(line => /^plan/.test(line)), lines.filter(line => /^plan/.test(line)));
  for (const words of ['turn stopped', 'turn steward-stop', 'plan approval timed out', 'session ended']) {
    const run = await two.begin(plan()); await run.hear(decided('reject', words)); assert.deepEqual(looks(cardOf(run.row)), gone, words); await run.end();
    assert.deepEqual(looks(stored({ status: 'rejected', note: words })), gone, words);
  }
  assert.deepEqual(looks(stored({ status: 'cancelled', note: '应用重启或回合中断,该请求已失效;如需请重新发起。' })), gone); assert.deepEqual(looks(stored({ status: 'pending' })), gone, 'nobody can answer it any more');
  assert.deepEqual(looks(stored({ status: 'rejected', note: '太大了' })), [false, t('narrative.status.rejected'), '太大了', 0]);
});

test('only the plans of the turn that died are void', async () => {
  const { createLivePlans, createPlanCard } = await two.page.load('turn-plan.js'), { el } = await two.page.load('util.js'), none = () => {};
  const plans = createLivePlans({ planCard: createPlanCard({ el, t, renderMarkdown: String, highlightIn: none }), t, toast: none, apiErrText: String, decidePlan: none, setComposerHint: none, sealLiveTextSegment: none, maybeScrollToBottom: none });
  const rows = ['a', 'b'].map(planId => { const row = two.page.add('div'); plans.handlePlanEvent({ planId, markdown: planId }, row, {}); return row; });
  plans.expirePendingPlanCards(rows[0]); assert.deepEqual(rows.map(row => looks(cardOf(row))), [[false, t('narrative.status.cancelled'), t('plan.result.expired'), 0], [true, t('narrative.status.pending'), '', 3]]); for (const row of rows) row.remove();
});

test('the stored answer takes the place of the row: a plan that he has opened stays open, one that he has not touched is as it comes', async () => {
  const { carryOver } = await two.page.load('turn-row.js'), script = [plan('A', 'a'), decided('approve', '', 'a'), says('一'), plan('B', 'b'), decided('approve', '', 'b')];
  const { row, message } = await two.turn(script), texts = host => host.querySelectorAll('.plan-card details'), fresh = () => two.rowOf(message), old = texts(row);
  let next = fresh(); carryOver([row])([next]); assert.deepEqual(texts(next).map(node => node.open), [false, false]);
  old[1].open = true; old[1].querySelector('summary').click(); old[1].querySelector('summary').focus(); next = fresh(); row.after(next); carryOver([row])([next])(); assert.deepEqual([texts(next).map(node => node.open), document.activeElement === texts(next)[1].querySelector('summary')], [[false, true], true]); next.remove();
  // A turn that is seen as snapshots. What he has shut stays shut, what opened by itself folds by itself, and a card that says the same is not touched.
  const host = two.page.add('div'), seen = id => two.renderRunningTurn(host, { role: 'assistant', segments: ['a', 'b'].map(one => ({ id: one, type: 'plan', planId: one, markdown: one, status: one === id ? 'approved' : 'pending' })) });
  seen(''); const [, second] = texts(host); second.open = false; second.querySelector('summary').click(); seen('a'); assert.deepEqual([texts(host).map(node => node.open), texts(host)[1] === second], [[false, false], true]); seen('b'); assert.deepEqual(texts(host).map(node => node.open), [true, false]); host.remove();
});

test('in the thread: who proposed it stands on the message, whatever the person uses now; a very long plan is not read as Markdown; its charts know where they are stored', async () => {
  const heading = card => card.querySelector('summary').textContent, long = 'x'.repeat(48001);
  assert.ok(heading(stored({}, { engine: 'openai', providerId: 'q', providerLabel: 'Qwen' })).startsWith(t('plan.card.heading', { engine: 'Qwen' })));
  assert.ok(heading(stored({})).startsWith(t('chat.planSegment')), 'nobody knows who it was');
  const body = card => card.querySelector('.plan-card-body'); assert.deepEqual([body(stored({ markdown: long })).className, body(stored({})).className], ['plan-card-body plain', 'plan-card-body md']);
  bound = []; stored({}, { segments: [{ id: '1', type: 'text', text: '看' }, { id: '2', type: 'plan', planId: 'p', markdown: 'M', status: 'approved' }] }, { sessionId: 'x', messageIndex: 1 });
  assert.deepEqual(bound, [['thread', 'plan-card-body md', 1, 'M']]);
  bound = []; const { row } = await two.turn([says('看'), plan('M'), decided('approve'), says('好')]); assert.equal(body(cardOf(row)).textContent, 'M');
  assert.deepEqual(bound, Array(2).fill(['thread', 'plan-card-body md', 1, 'M']), 'in the row that this page has drawn itself, and in the thread that is opened again');
  const run = await two.begin(plan(long)); assert.ok(body(cardOf(run.row)).classList.contains('plain')); await run.end();
});

test('a remark of which only the beginning is kept with the plan is shown whole, once; without a plan before it it is a line', () => {
  const said = 'n'.repeat(2500), row = two.rowOf({ role: 'assistant', segments: [{ id: '1', type: 'plan', planId: 'p', markdown: 'M', status: 'approved', note: said.slice(0, 2000) }, { id: '2', type: 'note', text: said }, { id: '3', type: 'text', text: '好' }] });
  assert.equal(remark(cardOf(row)), t('chat.planNoteContinued', { text: said })); assert.equal(row.querySelectorAll('.msg-note').length, 0);
  assert.equal(two.rowOf({ role: 'assistant', segments: [{ id: '2', type: 'note', text: '先测' }] }).querySelector('.msg-note').textContent, t('chat.planNoteContinued', { text: '先测' }));
});

test('a plan that waits in a turn seen as snapshots, and in the reading copy, has no buttons', () => {
  assert.deepEqual(looks(cardOf(two.drawRunning({ segments: [{ id: '1', type: 'plan', planId: 'p', markdown: 'M', status: 'pending' }] }))), [true, t('narrative.status.pending'), '', 0]);
  assert.deepEqual(looks(stored({}, {}, { readonly: true, reading: true })), [false, t('narrative.status.approved'), '', 0]);
});
