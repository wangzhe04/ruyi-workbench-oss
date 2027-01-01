'use strict';
// The welcome guide as somebody uses it: the way to the settings and back, and the model name that was typed.
// The real page module runs in a small page (lib/page-dom.js).
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const page = openPage(), { document } = page;
let make, t, el, toast, settings;
before(async () => {
  page.add('div', 'toastTray');
  settings = page.add('div', 'settingsModal', 'modal-backdrop hidden');
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  ({ el, toast } = await page.load('util.js'));
  make = (await page.load('onboarding-wizard.js')).createOnboardingWizardDomain;
});
beforeEach(() => { document.querySelectorAll('.onboard-wizard-backdrop').forEach(node => node.__close()); settings.className = 'modal-backdrop hidden'; });

// openModal / closeModal of navigation-controls.js, as far as the guide can notice them.
const openSettings = () => settings.classList.remove('hidden');
const closeSettings = () => { settings.classList.add('hidden'); page.fire(settings, 'ruyi:modalclosed', { bubbles: false }); };
// Esc in app.js: the uppermost window that is not hidden.
const escape = () => { const top = document.querySelectorAll('.modal-backdrop:not(.hidden)').at(-1); if (top.__cancel) top.__cancel(); else closeSettings(); };

async function guide(answer = { ok: true }, startStep = '', { config = {}, commandLine, status } = {}) {
  const calls = [], state = { sessions: [], playbooks: [], config: { locale: 'zh-CN', permissionMode: 'auto', providers: [], ...config },
    status: { providerPresets: [{ id: 'openai-compatible', label: 'Custom', baseUrl: '', defaultModel: '', models: [] }] } };
  const api = async (url, options) => {
    const body = options?.body ? JSON.parse(options.body) : null;
    calls.push({ url, body });
    if (url === '/api/status') return status ? status() : { config: state.config };
    if (url === '/api/config') { Object.assign(state.config, body); return { ok: true, config: state.config }; }
    return url === '/api/provider/test' ? typeof answer === 'function' ? answer(body.provider) : answer : { ok: true };
  };
  const { judgesItself, resolveEngineRoute } = await page.load('steward-chips.js');
  const { tCount } = await page.load('i18n.js');
  const { serviceName } = await page.load('model-catalog.js');
  const domain = make({ state, tCount, serviceName: one => serviceName(state.config.providers, one), autoSelf: () => judgesItself('auto', resolveEngineRoute(null, state.config)), api, el, t, toast, doc: document, openSettings, commandLine,
    providerDraftFromPreset: preset => ({ id: preset.id, label: preset.label, baseUrl: '', apiKey: '', model: preset.defaultModel, models: [] }) });
  domain.openOnboardingWizard({ startStep });
  await page.wait();
  return { state, calls, domain };
}
const wizard = () => document.querySelector('.onboard-wizard-backdrop');
const field = name => document.querySelector('.onboard-wiz-' + name);

async function toSettings() {
  const g = await guide({ ok: true }, 'engine');
  page.button(t('onboarding.wizard.engine.cli.action')).click();
  return g;
}
test('the settings opened from the guide are the window on top, and the guide is there again afterwards', async () => {
  const { state } = await toSettings();
  assert.deepEqual(document.querySelectorAll('.modal-backdrop:not(.hidden)').map(node => node.id), ['settingsModal']);
  escape();
  await page.wait();
  assert.equal(settings.classList.contains('hidden'), true);
  assert.deepEqual([wizard()?.classList.contains('hidden'), state.config.onboarding], [false, undefined]);
  assert.ok(wizard().contains(document.activeElement), 'the keyboard is in the guide again');
  // Later visits to the settings have nothing to do with the guide.
  escape();
  await page.wait();
  assert.deepEqual([wizard(), state.config.onboarding.skipped], [null, true]);
  openSettings();
  closeSettings();
  assert.equal(wizard(), null);
});
test('the guide can be called from the settings while it waits behind them', async () => {
  const { domain } = await toSettings();
  domain.openOnboardingWizard();
  assert.equal(wizard().classList.contains('hidden'), false);
  assert.equal(document.querySelectorAll('.onboard-wizard-backdrop').length, 1);
});

async function tested(models, typed) {
  const g = await guide({ ok: true, models }, 'provider');
  page.type(field('key'), 'abcdefghijklmnop');
  page.type(field('baseurl'), 'https://ark.example.com/api/v3');
  page.type(field('model'), typed);
  field('test').click();
  await page.wait(20);
  return g;
}
const listed = [{ id: 'list-a' }, { id: 'list-b' }];
test('the typed model that passed the test stays selected and is saved, also when the service does not list it', async () => {
  const { state, calls } = await tested(listed, 'ep-my-endpoint');
  assert.equal(calls.find(call => call.url === '/api/provider/test').body.provider.model, 'ep-my-endpoint');
  assert.deepEqual([field('model').tagName, field('model').value], ['SELECT', 'ep-my-endpoint']);
  assert.deepEqual(field('model').options.map(option => option.value), ['ep-my-endpoint', 'list-a', 'list-b']);
  field('save').click();
  await page.wait(20);
  assert.equal(state.config.providers[0].model, 'ep-my-endpoint');
});
test('a listed name and an empty field choose from the list as before', async () => {
  await tested(listed, 'list-b');
  assert.deepEqual([field('model').value, field('model').options.length], ['list-b', 2]);
  wizard().__close();
  await tested(listed, '');
  assert.deepEqual([field('model').value, field('model').options.length], ['list-a', 2]);
});

// ── The last page ──
const READY = () => t('onboarding.wizard.done.title');
const last = () => ({ title: field('done')?.querySelector('h4').textContent, text: field('done')?.textContent || '', top: document.querySelector('.onboard-wiz-counter').textContent,
  cards: document.querySelectorAll('.onboard-wiz-playbook').length, status: document.querySelector('.onboard-wiz-status').textContent });
const press = async name => { field(name).click(); await page.wait(20); };
const toEnd = async () => { for (let i = 0; i < 8 && !field('finish'); i++) await press('next'); };
const toasts = () => document.getElementById('toastTray').textContent;
const neverReady = () => { const now = last(); assert.ok(!(now.title + now.top + now.text).includes(READY()), now.title); return now; };

test('the key page was skipped: the last page says what is missing and leads back there; "ready" is not said, not on leaving either', async () => {
  await guide({ ok: true }, 'provider');
  await press('skipstep'); await toEnd();
  const now = neverReady();
  assert.equal(now.title, t('onboarding.wizard.done.missing.title'));
  assert.equal(now.cards, 0, 'no task that cannot work');
  await press('connect');
  assert.ok(field('key'), 'the page where a model is connected');
  await press('skipstep');
  assert.ok(field('finish'), 'and from there straight back to the last page');
  await press('finish');
  assert.ok(!toasts().includes(t('onboarding.wizard.completed')) && toasts().includes(t('onboarding.wizard.completed.missing')), toasts());
});
test('a command line that is installed is not "ready": whether it is signed in is not known, and that is said', async () => {
  const { state } = await guide({ ok: true }, 'engine', { commandLine: () => ({ label: 'Claude Code', path: 'C:/claude.exe' }) });
  document.querySelectorAll('.onboard-wiz-card')[2].click();
  await toEnd();
  const now = neverReady();
  assert.equal(now.title, t('onboarding.wizard.done.cli.title'));
  assert.ok(now.text.includes(t('onboarding.wizard.done.cli.text', { engine: 'Claude Code' })) && now.text.includes(t('onboarding.wizard.done.cli.steward')), now.text);
  await press('connect');
  assert.ok(field('key'));
  assert.equal(state.config.onboarding, undefined);
});

async function setUp(answer, model = '') {
  const g = await guide(answer, 'provider');
  page.type(field('key'), 'abcdefghijklmnop'); page.type(field('baseurl'), 'https://ark.example.com/api/v3'); page.type(field('model'), model);
  await press('test');
  if (!field('model').value) page.type(field('model'), 'typed');
  await press('save'); await toEnd();
  return g;
}
const listOnly = { ok: true, models: [{ id: 'list-a' }, { id: 'list-b' }] };
test('a list of models is no answer: only the one real question decides, and it goes out when the button is pressed', async () => {
  let reply = listOnly;
  const { calls } = await setUp(() => reply);
  const asked = () => calls.filter(call => call.url === '/api/provider/test').length, before = asked();
  assert.equal(neverReady().title, t('onboarding.wizard.done.unchecked.title'));
  assert.equal(before, 1, 'nothing was asked by itself');
  for (const [next, said] of [[{ ok: false, error: 'HTTP 401 wrong key' }, 'HTTP 401 wrong key'], [listOnly, t('onboarding.wizard.done.noAnswer', { model: 'list-a' })],
    [{ ...listOnly, probe: 'completion', modelSlow: true }, t('onboarding.wizard.done.slow', { model: 'list-a' })], [{ ok: true, probe: 'completion', answered: false }, t('onboarding.wizard.done.noAnswer', { model: 'list-a' })]]) {
    reply = next;
    await press('ask');
    assert.ok(neverReady().status.includes(said), last().status);
  }
  reply = { ...listOnly, probe: 'completion', answered: true };
  await press('ask');
  assert.deepEqual([last().title, last().cards, last().status], [READY(), 3, '']);
  assert.equal(calls.at(-1).body.provider.model, 'list-a');
  await press('finish');
  assert.ok(toasts().includes(t('onboarding.wizard.completed')));
});
test('a test that was answered counts, for exactly what was tested; another model for the steward is asked as well', async () => {
  const answered = provider => ({ ...listOnly, probe: 'completion', answered: provider.model !== 'mute' });
  const { state, calls } = await setUp(answered, 'list-b');
  assert.equal(last().title, READY(), 'no second question');
  const tests = calls.filter(call => call.url === '/api/provider/test').length;
  assert.equal(tests, 1);
  await press('back');
  state.config.stewardModel = 'mute';
  await press('next');
  assert.ok(neverReady().text.includes('mute') && !last().text.includes('list-b'), last().text);
  await press('ask');
  assert.ok(neverReady().status.includes('mute'));
  // Tested with one name, saved with another: not the same.
  wizard().__close();
  await guide(answered, 'provider');
  page.type(field('key'), 'abcdefghijklmnop'); page.type(field('baseurl'), 'https://ark.example.com/api/v3'); page.type(field('model'), 'list-a');
  await press('test');
  field('model').value = 'list-b'; page.fire(field('model'), 'change');
  await press('save'); await toEnd();
  assert.equal(neverReady().title, t('onboarding.wizard.done.unchecked.title'));
});

// ── What the last page does after a question that brought no answer ──
const service = (id, model, more) => ({ id, label: id, baseUrl: `https://${id}.example.com/v1`, apiKey: '••••', model, models: [], ...more });
const atEnd = (answer, config) => guide(answer, 'done', { config });
const answers = provider => ({ ok: true, probe: 'completion', answered: provider.model !== 'mute' });

test('only the model of the steward gave no answer: "go back" opens the page of the steward, and the next step is the last page again', async () => {
  const { state } = await atEnd(answers, { providers: [service('main', 'talks')], activeProvider: 'main', stewardModel: 'mute' });
  await press('ask');
  await press('ask');
  await press('connect');
  assert.ok(field('steward') && !field('key'), 'the page where the model of the steward is chosen');
  document.querySelectorAll('.onboard-wiz-card')[0].click(); await page.wait(20);
  assert.equal(state.config.stewardModel, '');
  await press('next');
  assert.equal(last().title, READY(), 'the one that is left has answered already');
  // The model of the talk itself: the page with the key, as before.
  wizard().__close();
  await atEnd(answers, { providers: [service('main', 'mute')], activeProvider: 'main', stewardModel: 'talks' });
  await press('ask'); await press('connect');
  assert.ok(field('key') && !field('steward'));
});
test('after a question without an answer the page and the words on leaving say so, and no longer that nothing was tried', async () => {
  let reply = { ok: false, error: 'HTTP 401 wrong key' };
  const { state } = await atEnd(() => reply, { providers: [service('main', 'talks')], activeProvider: 'main' });
  assert.equal(neverReady().title, t('onboarding.wizard.done.unchecked.title'));
  const silent = t('onboarding.wizard.done.silent.title');
  for (const next of [reply, listOnly, { ...listOnly, modelSlow: true }]) {
    reply = next;
    await press('ask');
    assert.deepEqual([neverReady().title, last().top.includes(silent), last().text.includes('talks')], [silent, true, true]);
  }
  await press('back'); await press('next');
  assert.equal(last().title, silent, 'it is still so after a look at another page');
  document.getElementById('toastTray').replaceChildren();
  await press('finish');
  assert.ok(toasts().includes(t('onboarding.wizard.completed.silent')) && !toasts().includes(t('onboarding.wizard.completed.unchecked')), toasts());
  assert.ok(state.config.onboarding.completedAt);
  // Another key was saved: what came of the old one says nothing about it.
  await atEnd(() => reply, { providers: [service('openai-compatible', 'talks')], activeProvider: 'openai-compatible' });
  await press('ask'); await press('connect');
  page.type(field('key'), 'another-key-123456'); page.type(field('baseurl'), 'https://openai-compatible.example.com/v1'); page.type(field('model'), 'talks');
  await press('save');
  assert.equal(neverReady().title, t('onboarding.wizard.done.unchecked.title'));
});
test('only the connection test can retry a protocol suggested by the server', async () => {
  const speaks = provider => provider.apiStyle === 'anthropic' ? answers(provider) : { ok: false, error: 'wrong protocol', workingApiStyle: 'anthropic' };
  const connection = await setUp(speaks, 'talks');
  assert.equal(connection.state.config.providers[0].apiStyle, 'anthropic');
  assert.equal(last().title, READY());
  wizard().__close();
  const { calls, state } = await atEnd(speaks, { providers: [service('main', 'talks')], activeProvider: 'main' });
  await press('ask');
  assert.ok(neverReady().status.includes('wrong protocol'));
  assert.equal(calls.filter(call => call.url === '/api/provider/test').length, 1);
  assert.equal(state.config.providers[0].apiStyle, undefined);
});

test('when a different provider takes over the button must change before the question goes out', async () => {
  const { calls, state } = await atEnd(answers, { providers: [service('first', 'same'), service('other', 'same')], activeProvider: 'first' });
  assert.match(field('ask').textContent, /first/);
  state.config.activeProvider = 'other';
  await press('ask');
  assert.equal(calls.filter(call => call.url === '/api/provider/test').length, 0);
  assert.match(field('ask').textContent, /other/);
  await press('ask');
  assert.equal(calls.find(call => call.url === '/api/provider/test').body.single, true);
});
test('the service the steward used was deleted: something is missing, and the guide leads to where it is chosen', async () => {
  const config = { providers: [service('main', 'talks')], activeProvider: 'main', stewardProviderId: 'gone', stewardModel: 'old' };
  const { state } = await atEnd(answers, { ...config });
  assert.equal(neverReady().title, t('onboarding.wizard.done.steward.title'));
  assert.ok(!field('ask'), 'asking the other one would not help');
  await press('connect');
  assert.ok(field('steward'));
  const cards = document.querySelectorAll('.onboard-wiz-card');
  assert.deepEqual(cards.map(card => card.getAttribute('aria-checked')), ['false', 'false'], 'what is gone is not shown as the choice');
  cards[0].click(); await page.wait(20);
  assert.deepEqual([state.config.stewardProviderId, state.config.stewardModel], ['', '']);
  await press('next'); await press('ask');
  assert.equal(last().title, READY());
  // The other way out: a model name for it.
  wizard().__close();
  const named = await atEnd(answers, { ...config });
  await press('connect');
  document.querySelectorAll('.onboard-wiz-card')[1].click(); await page.wait(20);
  const input = document.getElementById('onboardStewardModel');
  input.value = 'old'; await input.onchange(); await page.wait(20);
  assert.deepEqual([named.state.config.stewardProviderId, named.state.config.stewardModel], ['', 'old']);
  await press('next');
  assert.equal(neverReady().title, t('onboarding.wizard.done.unchecked.title'));
  // A steward that is switched off needs none.
  wizard().__close();
  await atEnd(answers, { ...config, stewardEnabledV1: false });
  await press('ask');
  assert.equal(last().title, READY());
});

async function submitted(answer, options) {
  const g = await guide(answer, 'provider', options);
  page.type(field('key'), 'abcdefghijklmnop');
  page.type(field('baseurl'), 'http://127.0.0.1:1111');
  page.type(field('model'), 'typed');
  return g;
}
for (const change of ['edit', 'back', 'close']) test('M3 no protocol retry after ' + change, async () => {
  const { calls } = await submitted(() => ({ workingApiStyle: 'responses' }));
  field('test').click();
  if (change === 'edit') page.type(field('baseurl'), 'http://127.0.0.1:2222');
  else if (change === 'back') field('back').click();
  else wizard().__close();
  await page.wait(20);
  assert.deepEqual(calls.filter(c => c.url === '/api/provider/test').map(c => c.body.provider.baseUrl), ['http://127.0.0.1:1111']);
});
test('M3 stale model list is ignored', async () => {
  await submitted({ ok: true, models: listed });
  field('test').click();
  page.type(field('baseurl'), 'http://127.0.0.1:2222');
  await page.wait(20);
  assert.equal(field('model').tagName, 'INPUT');
  assert.equal(field('test').disabled, false);
});
test('M3 save keeps the submitted address during status refresh', async () => {
  const { state } = await submitted({});
  field('save').click();
  page.type(field('baseurl'), 'http://127.0.0.1:2222');
  await page.wait(20);
  assert.equal(state.config.providers[0].baseUrl, 'http://127.0.0.1:1111');
});

for (const action of ['back', 'close', 'replace']) test('a late protocol reply on the last page after ' + action, async () => {
  const main = service('main', 'talks');
  const { calls } = await guide({ workingApiStyle: 'responses' }, 'done', {
    config: { providers: [main], activeProvider: 'main' },
    status: () => ({ config: { providers: [{ ...main, baseUrl: 'http://127.0.0.1:2222' }] } }),
  });
  field('ask').click();
  if (action === 'back') field('back').click();
  if (action === 'close') wizard().__close();
  await page.wait(20);
  assert.equal(calls.filter(c => c.url === '/api/provider/test').length, 1);
  assert.equal(calls.some(c => c.body?.providers), false);
});

test('a failed refresh does not overwrite providers saved elsewhere', async () => {
  const { calls } = await submitted({}, { status() { throw Error('offline'); } });
  await press('save');
  assert.equal(calls.some(c => c.body?.providers), false);
  assert.equal(field('save').disabled, false);
});

test('a saved key is offered for the matching address only', async () => {
  const { calls } = await guide(answers, 'provider', { config: { providers: [service('openai-compatible', 'talks', { baseUrl: 'https://host.example/Team' })] } });
  const hint = () => document.querySelectorAll('.onboard-wiz-note').find(node => node.textContent === t('onboarding.wizard.provider.savedKey'));
  page.type(field('baseurl'), 'https://host.example/team');
  assert.equal(hint().hidden, true);
  page.type(field('baseurl'), 'https://HOST.example/Team/');
  assert.equal(hint().hidden, false);
  await press('test');
  assert.equal(calls.find(call => call.url === '/api/provider/test').body.provider.apiKey, '••••');
});

test('W5 one click asks only the named model', async () => {
  const { calls } = await atEnd(answers, { providers: [service('main', 'first')], activeProvider: 'main', stewardModel: 'second' });
  const label = field('ask').textContent;
  await press('ask');
  const asked = () => calls.filter(call => call.url === '/api/provider/test').map(call => call.body.provider.model);
  assert.deepEqual(asked(), ['first']);
  assert.match(label, /first/);
  assert.match(field('ask').textContent, /second/);
  await press('ask');
  assert.deepEqual(asked(), ['first', 'second']);
});
test('W10 a slow question stays tried after saving', async () => {
  await setUp({ ...listOnly, probe: 'completion', modelSlow: true }, 'list-b');
  assert.equal(last().title, t('onboarding.wizard.done.silent.title'));
});
test('W3 safety cards and confirmation follow the active engine', async () => {
  await guide(undefined, 'safety', { config: { activeProvider: 'claude-cli', permissionMode: 'default' } });
  assert.ok(wizard().textContent.includes(t('look.rights.auto.self.what')), 'missing Claude Code decision');
  document.querySelectorAll('.onboard-wiz-card')[0].click(); await page.wait();
  assert.ok(field('safety-confirm').textContent.includes(t('look.rights.auto.self.what')));
});

test('W5 offer the untested model before a retry', async () => {
  await atEnd(answers, { providers: [service('main', 'mute')], activeProvider: 'main', stewardModel: 'next' });
  await press('ask');
  assert.match(field('ask').textContent, /next/);
  await press('ask');
  assert.match(field('ask').textContent, /mute/);
});

test('two services of the same name: the button says which one will be asked', async () => {
  const at = id => ({ id, label: 'Relay', type: 'openai-compat', baseUrl: `https://${id}.example/v1`, apiKey: 'k', model: 'm', models: [{ id: 'm' }] });
  await atEnd({ ok: true }, { providers: [at('one'), at('two')], activeProvider: 'two' });
  assert.equal(field('ask').textContent, t('onboarding.wizard.done.ask', { model: 'm', provider: 'Relay (two.example)' }));
});
