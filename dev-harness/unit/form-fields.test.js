'use strict';
// The controls of the ask window (public/js/form-fields.js) for the forms of connectors and of Kimi Code (server 04m): a number, a
// date, a switch, a list that can be searched. Each question is made by the server, drawn by the page, filled as a person does it,
// and judged by the server again. The answer keeps the shape that every answer had.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-fields-')), data = path.join(root, 'data');
Object.assign(process.env, require('../lib/release-checks').releaseEnvironment(path.join(root, 'home'), data));
fs.mkdirSync(data, { recursive: true });
const s = require('../lib/server-internals').loadServerInternals(['QuestionForm', 'normalizeUserQuestions', 'normalizeQuestionAnswer', 'registerUserQuestion', 'clearPendingQuestions', 'flushWorkbenchLogs']);
const { openPage } = require('../lib/page-dom');
const page = openPage();
after(async () => { s.clearPendingQuestions('sess_fields'); try { await s.flushWorkbenchLogs(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still in use */ } });

const W = { id: 'kimi', yes: 'Yes', no: 'No', skip: 'Skip', skipAbout: '', default: 'D:', oneOf: 'Type one of these: ', several: 'several' };
const json = value => JSON.parse(JSON.stringify(value));
const loaded = (async () => { const { setLocale } = await page.load('i18n.js'); await setLocale('en-US'); return page.load('form-fields.js'); })();

// One field of a form: what the server asks, what the page draws of it, and what the server reads out of what is filled in.
async function drawn(schema, { required = true, direct = false } = {}) {
  const { drawQuestion } = await loaded;
  const [row] = s.QuestionForm.read({ properties: { f: { title: 'Field', ...schema } }, required: required ? ['f'] : [] }, 'Please.', W);
  const [question] = json(s.normalizeUserQuestions([row.ui]));
  const one = drawQuestion(question, 0, 'q1');
  document.body.replaceChildren(one.block);
  let changes = 0; one.listen(() => { changes += 1; });
  const sent = () => { const answer = s.normalizeQuestionAnswer({ answers: [one.answer()] }, [question]).answers; const got = s.QuestionForm.value(row, answer); return got.present ? json(got.value) : 'left out'; };
  const need = () => { try { return sent(); } catch (error) { return error.need; } };
  return { row, question, one, block: one.block, sent, need, changes: () => changes, $: selector => one.block.querySelector(selector), all: selector => one.block.querySelectorAll(selector) };
}
const skipBox = f => f.$('.ask-field-skip input');

test('a number is a line of its own, says its limits, and starts at the default', async () => {
  const f = await drawn({ type: 'integer', minimum: 1, maximum: 9, default: 3 });
  const box = f.$('input.ask-field-line');
  assert.deepEqual([box.type, box.getAttribute('inputmode'), box.value, f.$('textarea')], ['text', 'numeric', '3', null]);
  assert.match(f.$('.ask-field-hint').textContent, /at least 1.*at most 9/);
  assert.equal(f.one.sync(), true); assert.equal(f.sent(), 3);
  page.type(box, '１２'); assert.equal(f.need(), 'max', 'the page does not judge: what was typed goes to the server');
  page.type(box, ''); assert.equal(f.one.sync(), false); assert.ok(f.changes() >= 2);
});

test('a date and a date with a time are chosen; a service with a way of writing of its own keeps the text box', async () => {
  const day = await drawn({ type: 'string', format: 'date', default: '2026-03-04' });
  assert.deepEqual([day.$('input.ask-field-line').type, day.sent()], ['date', '2026-03-04']);
  const time = await drawn({ type: 'string', format: 'date-time' });
  assert.equal(time.$('input.ask-field-line').type, 'datetime-local');
  page.type(time.$('input.ask-field-line'), '2026-01-31T18:00');
  assert.equal(time.sent(), new Date(2026, 0, 31, 18, 0).toISOString().replace('.000Z', 'Z'));
  const own = await drawn({ type: 'string', format: 'date-time', pattern: '\\+08:00$' });
  assert.deepEqual([own.$('input.ask-field-line'), !!own.$('textarea')], [null, true]);
});

test('a yes or no that the service has set is a switch; one that nobody has set stays two choices', async () => {
  const f = await drawn({ type: 'boolean', default: false });
  const flip = f.$('input[role="switch"]');
  assert.deepEqual([flip.checked, f.all('input[type="radio"]').length, f.one.sync(), f.sent()], [false, 0, true, false]);
  page.choose(flip, true); assert.deepEqual([f.sent(), f.$('.ask-switch-word').textContent], [true, 'Yes']);
  const open = await drawn({ type: 'boolean' });
  assert.deepEqual([open.$('input[role="switch"]'), open.all('input[type="radio"]').length, open.one.sync()], [null, 2, false], 'nothing is answered for the person');
});

const towns = Array.from({ length: 20 }, (_, i) => 'Town ' + i);
test('a long list is searched and picked, not typed', async () => {
  const f = await drawn({ type: 'string', enum: [...towns, 'Paris, France'] });
  assert.equal(f.all('.ask-pick-row').length, 21);
  assert.ok(!f.$('.ask-question-text').textContent.includes('Town 7'), 'the names are not written out twice');
  assert.equal(f.one.sync(), false);
  const search = f.$('input[type="search"]'), shown = () => f.all('.ask-pick-row').filter(row => !row.hidden).map(row => row.textContent);
  page.type(search, 'ｐａｒｉｓ'); assert.deepEqual(shown(), ['Paris, France']);
  page.choose(f.all('.ask-pick-row input')[20], true); page.type(search, 'zzz');
  assert.deepEqual([shown(), f.sent(), f.one.sync()], [[], 'Paris, France', true], 'what is picked stays picked while something else is searched');
  assert.match(f.$('.ask-field-hint').textContent, /Paris, France/, 'and it says what is picked');
  const many = await drawn({ type: 'array', items: { enum: [...towns, 'Paris, France'] }, maxItems: 2 });
  assert.equal(many.all('.ask-pick-row input[type="checkbox"]').length, 21);
  for (const at of [3, 20]) page.choose(many.all('.ask-pick-row input')[at], true);
  assert.deepEqual(many.sent(), ['Town 3', 'Paris, France']);
  page.choose(many.all('.ask-pick-row input')[0], true); assert.equal(many.need(), 'maxItems');
});

test('more names than one answer can carry are not sent in part: the window says so', async () => {
  const names = Array.from({ length: 200 }, (_, i) => 'Customer account number ' + i);
  const f = await drawn({ type: 'array', items: { enum: names } });
  const boxes = f.all('.ask-pick-row input'), words = () => f.$('.ask-field-hint').textContent;
  for (const box of boxes.slice(0, 140)) page.choose(box, true);
  assert.deepEqual([f.one.sync(), f.sent().length, /Too many/.test(words())], [true, 140, false]);
  for (const box of boxes.slice(140, 160)) page.choose(box, true);
  assert.ok(f.one.answer().otherText.length > 4000);
  assert.equal(f.one.sync(), false, 'it cannot be sent');
  assert.match(words(), /^Too many/);
  for (const box of boxes.slice(140, 160)) page.choose(box, false);
  assert.deepEqual([f.one.sync(), f.sent().length, /Too many/.test(words())], [true, 140, false]);
});

test('the words beside a control fit it: a switch is not "choose one", and a time of day is asked for with the day', async () => {
  const flip = await drawn({ type: 'boolean', default: true });
  assert.equal(flip.$('.ask-mode-hint'), null);
  const time = await drawn({ type: 'string', format: 'date-time' });
  assert.match(time.$('.ask-field-hint').textContent, /date and the time/);
  const day = await drawn({ type: 'string', format: 'date' });
  assert.equal(day.$('.ask-field-hint'), null);
});

test('an optional field can be left out, and filling it in takes the leaving out back', async () => {
  const f = await drawn({ type: 'number' }, { required: false });
  assert.equal(f.one.sync(), false);
  page.choose(skipBox(f), true); assert.deepEqual([f.one.sync(), f.sent()], [true, 'left out']);
  page.type(f.$('input.ask-field-line'), '2.5'); assert.deepEqual([skipBox(f).checked, f.sent()], [false, 2.5]);
  const flip = await drawn({ type: 'boolean', default: true }, { required: false });
  page.choose(skipBox(flip), true); assert.equal(flip.sent(), 'left out');
  page.choose(flip.$('input[role="switch"]'), false); assert.deepEqual([skipBox(flip).checked, flip.sent()], [false, false]);
});

test('a half-written answer comes back when the window is opened again', async () => {
  const schema = { type: 'array', items: { enum: towns } };
  const before = await drawn(schema); page.choose(before.all('.ask-pick-row input')[5], true);
  const kept = before.one.draft(), again = await drawn(schema);
  again.one.restore(kept); assert.deepEqual(again.sent(), ['Town 5']);
  const number = await drawn({ type: 'number', default: 1 }); page.type(number.$('input.ask-field-line'), '8');
  const later = await drawn({ type: 'number', default: 1 }); later.one.restore(number.one.draft()); assert.equal(later.sent(), 8);
});

test('for a connector the choices travel beside the question, with its words; only a form that is checked may bring a control', async () => {
  const [row] = s.QuestionForm.read({ properties: { f: { title: 'Field', enum: towns } }, required: ['f'] }, 'Please.', W);
  const seen = [], ask = (id, origin) => s.registerUserQuestion('sess_fields', id, [row.ui], event => seen.push(event), 60000, () => true, '', origin);
  ask('a', { check: async () => null, direct: { name: 'Towns', address: 'https://towns.example' } });
  ask('b', {});   // the model, not a form
  const [direct, model] = seen.map(event => event.questions[0]);
  assert.deepEqual([direct.input, direct.from.input.kind, direct.from.input.choices.length, model.input], [undefined, 'list', 20, undefined]);
  const { drawQuestion } = await loaded;
  assert.equal(drawQuestion(json(direct), 0, 'q2').block.querySelectorAll('.ask-pick-row').length, 20);
});
