'use strict';
// The services in the settings of the new look: a name from the address, one line each, and a word about how a service is doing only from what is known.
// The real page module in the elements of index.html (lib/page-dom.js).
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const page = openPage(), { document } = page, node = id => document.getElementById(id);
const PRESETS = [{ id: 'openai-compatible', label: 'x', baseUrl: '', models: [] }, { id: 'ollama', label: 'x', baseUrl: 'http://127.0.0.1:11434/v1', keyOptional: true, models: [] }];
const provider = (id, more = {}) => ({ id, label: id, type: 'openai-compat', baseUrl: `https://${id}.example/v1`, apiKey: '••••' + id.slice(-4), model: 'm1', models: [{ id: 'm1', label: 'm1' }, { id: 'm2', label: 'm2' }], ...more });
let state, domain, look, t, names, answers;
before(async () => {
  page.fromIndex();
  ({ state } = await page.load('state.js'));
  state.config = { providers: [], workspaces: [] };
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  look = await page.load('look.js'); names = await page.load('service-names.js');
  domain = (await page.load('provider-settings.js')).createProviderSettingsDomain({ buildEmptyState: () => document.createElement('div') });
});
beforeEach(() => {
  answers = {}; page.calls.length = 0;
  page.api = (url, { body, method }) => {
    if (url === '/api/provider/test') return new Promise(resolve => { answers[body.provider.id] = resolve; });
    if (url.startsWith('/api/status')) return { ok: true, config: state.config, health: [], serviceStates: state.status?.serviceStates };
    return url === '/api/config' && method === 'POST' ? { ok: true, config: { ...state.config, ...structuredClone(body) } } : { ok: true };
  };
});
// Only the mark on <html> and the news of it: what else moves on the page is not looked at here.
const wear = next => { document.documentElement.toggleAttribute('data-look', false); if (next) document.documentElement.setAttribute('data-look', 'next'); document.dispatchEvent(new Event(look.LOOK_EVENT)); };
function open(config, { next = true, serviceStates = {} } = {}) {
  document.activeElement = document.body;
  wear(next);
  state.config = { workspaces: [], providers: [], ...config };
  state.status = { config: state.config, health: [], providerPresets: PRESETS, serviceStates };
  Object.assign(state, { providersDraft: undefined, providersDraftSeeded: false, providersDraftDirty: false });
  domain.fillSettings(); page.calls.length = 0;
}
const cards = () => [...node('providersList').children], lines = () => cards().map(card => card.querySelector('.service-line'));
const says = line => ['.service-name', '.service-host', '.prov-modct', '.service-state'].map(part => line.querySelector('summary').querySelector(part).textContent);
const field = (card, name) => card.querySelector(name === 'name' ? '.prov-label' : `[data-prov-field="${name}"]`);
function type(input, value, event = 'input') { input.value = value; input.dispatchEvent(new Event(event, { bubbles: true })); }
function add(preset = 'openai-compatible') { node('providerPresetSelect').value = preset; domain.addProviderFromPreset(); return cards().at(-1); }

test('the host of an address, and a number when the name is taken', () => {
  assert.equal(names.hostOf(' https://user:secret@api.deepseek.com/v1?k=1 '), 'api.deepseek.com');
  assert.equal(names.hostOf('http://10.0.0.5:8000/v1'), '10.0.0.5:8000');
  for (const none of ['', 'api.deep', 'file:///c:/x', undefined]) assert.equal(names.hostOf(none), '');
  assert.equal(names.freeName('a.b', []), 'a.b');
  assert.equal(names.freeName('a.b', ['A.B ', 'a.b 2', 'c']), 'a.b 3');
  const long = 'x'.repeat(75) + '.example', first = names.freeName(long, []), second = names.freeName(long, [first]);
  assert.ok(first.length === 80 && second.length === 80 && second.endsWith(' 2'), 'the server keeps 80 letters, and the number is among them');
});

test('a service that is added has the name of its host as soon as there is an address, and keeps step with it', () => {
  open({ providers: [provider('one', { label: 'api.deepseek.com' })] });
  const card = add(), name = field(card, 'name'), address = field(card, 'baseUrl'), draft = state.providersDraft[1];
  assert.equal(name.value, ''); assert.equal(document.activeElement, address, 'the person begins with the address');
  assert.equal(says(card.querySelector('.service-line'))[0], t('provider.unnamed'));
  type(address, 'https://api.moonshot.cn/v1');
  assert.deepEqual([name.value, draft.label], ['api.moonshot.cn', 'api.moonshot.cn']);
  type(address, 'https://api.deepseek.com/v1');
  assert.deepEqual([name.value, draft.label], ['api.deepseek.com 2', 'api.deepseek.com 2']);
  assert.deepEqual(says(card.querySelector('.service-line')).slice(0, 2), ['api.deepseek.com 2', 'api.deepseek.com']);
  type(address, '');
  assert.equal(name.value, '', 'no address, no name of an address');
});

test('a name that the person typed is never replaced; an emptied one is the name of the address again', () => {
  open();
  const card = add(), name = field(card, 'name'), address = field(card, 'baseUrl');
  type(name, '公司');
  type(address, 'https://gateway.example/v1'); type(address, 'https://gateway.example/v1', 'change');
  assert.equal(state.providersDraft[0].label, '公司');
  // The list is drawn anew (a language, a card that was removed): the name is still the person's own.
  domain.renderProviders();
  type(field(cards()[0], 'baseUrl'), 'https://other.example/v1');
  assert.equal(state.providersDraft[0].label, '公司');
  const again = field(cards()[0], 'name');
  type(again, ''); assert.equal(again.value, '', 'while the person is at it nothing jumps into the field');
  type(again, '', 'change'); assert.equal(state.providersDraft[0].label, 'other.example');
  domain.renderProviders();
  type(field(cards()[0], 'baseUrl'), 'https://third.example/v1');
  assert.equal(state.providersDraft[0].label, 'third.example', 'and follows it after a new drawing as well');
});

test('a typed name stays also when it is the very one the address has', () => {
  open();
  const card = add(), name = field(card, 'name');
  type(field(card, 'baseUrl'), 'https://gateway.example/v1');
  type(name, 'gateway'); type(name, 'gateway.example');
  domain.renderProviders();
  type(field(cards()[0], 'baseUrl'), 'https://elsewhere.example/v1');
  assert.equal(state.providersDraft[0].label, 'gateway.example');
});

test('what is saved keeps its name when its address is changed, and Ollama is called Ollama', () => {
  open({ providers: [provider('one', { label: 'one.example' })] });
  type(field(cards()[0], 'baseUrl'), 'https://elsewhere.example/v1');
  assert.equal(state.providersDraft[0].label, 'one.example');
  add('ollama'); add('ollama');
  assert.deepEqual(state.providersDraft.slice(1).map(p => p.label), ['Ollama', 'Ollama 2']);
});

test('one line for each service, closed; a click opens the card, and the name comes first in it', () => {
  open({ providers: [provider('one'), provider('two', { label: 'Two' })] }, { serviceStates: { one: { ok: true }, two: { ok: false, errorClass: 'provider_misconfigured', status: 401 } } });
  assert.deepEqual(lines().map(says), [['one', 'one.example', '2 个模型', t('provider.works')], ['Two', 'two.example', '2 个模型', t('provider.trouble')]]);
  assert.deepEqual(lines().map(line => Boolean(line.open)), [false, false]);
  const [, line] = lines();
  assert.equal(line.querySelector('input'), field(cards()[1], 'name'));
  assert.equal(line.querySelector('.service-field').textContent, t('provider.name'));
  assert.equal(line.querySelector('.prov-status').textContent, t('provider.lastTime', { trouble: 'Two 不认这把密钥' }));
  line.open = true; line.dispatchEvent(new Event('toggle'));
  domain.renderProviders();
  assert.deepEqual(lines().map(one => Boolean(one.open)), [false, true], 'it stays open when the list is drawn anew');
  assert.deepEqual(page.calls, [], 'nobody was asked');
});

test('nothing is said of a service nobody has asked, and none of what was known holds for another address or key', () => {
  open({ providers: [provider('one'), provider('two')] }, { serviceStates: { two: { ok: false, errorClass: 'network_down' } } });
  assert.deepEqual(lines().map(line => says(line)[3]), ['', t('provider.trouble')]);
  assert.equal(lines()[0].querySelector('.prov-status').textContent, '');
  type(field(cards()[1], 'baseUrl'), 'https://better.example/v1');
  assert.equal(says(lines()[1])[3], ''); assert.equal(lines()[1].querySelector('.prov-status').textContent, '');
  type(field(cards()[1], 'baseUrl'), 'https://two.example/v1');
  assert.equal(says(lines()[1])[3], t('provider.trouble'), 'it is the one that is known again');
});

test('the test of a service tells its line at once; what the test itself says stays below the name', async () => {
  open({ providers: [provider('one')] });
  const button = () => cards()[0].querySelector('.prov-head').querySelectorAll('button')[0];
  button().onclick(); await page.tick?.(); await new Promise(resolve => setTimeout(resolve, 0));
  answers.one({ ok: false, code: 'provider.test_unauthorized', errorClass: 'provider_misconfigured', error: 'HTTP 401', detail: 'HTTP 401' });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(says(lines()[0])[3], t('provider.trouble'));
  assert.match(lines()[0].querySelector('.prov-status').textContent, /^✗ /);
  button().onclick(); await new Promise(resolve => setTimeout(resolve, 0));
  answers.one({ ok: true, models: [{ id: 'm1' }] });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(says(lines()[0])[3], t('provider.works'));
  assert.equal(lines()[0].querySelector('.prov-status').classList.contains('good'), true);
});

test('what came last is said: a turn after the test, and nothing of a test with another way to sign in', async () => {
  open({ providers: [provider('one')] });
  const press = async answer => { cards()[0].querySelector('.prov-head').querySelectorAll('button')[0].onclick(); await new Promise(resolve => setTimeout(resolve, 0)); answers.one(answer); await new Promise(resolve => setTimeout(resolve, 0)); };
  const status = (ok, at) => { state.status.serviceStates = { one: { ok, at: new Date(at).toISOString(), ...(ok ? {} : { errorClass: 'network_down' }) } }; document.dispatchEvent(new Event('ruyi:config-changed')); };
  await press({ ok: true, models: [{ id: 'm1' }] });
  status(false, Date.now() - 60000); assert.equal(says(lines()[0])[3], t('provider.works'), 'the test was later');
  status(false, Date.now() + 1000); assert.equal(says(lines()[0])[3], t('provider.trouble'), 'a turn has failed since');
  status(true, Date.now() - 60000); state.status.serviceStates = {};
  state.providersDraft[0].connection = { keyHeader: 'x-api-key' }; domain.renderProviders();
  assert.equal(says(lines()[0])[3], '', 'the key goes another way now, and nobody has tried that');
});

test('what has to be put right is opened before it gets the focus', async () => {
  open({ providers: [provider('one'), provider('two')] });
  type(field(cards()[1], 'baseUrl'), ''); node('saveConfigBtn').disabled = false;
  assert.equal(await domain.saveSettings(), false);
  assert.equal(lines()[1].open, true); assert.equal(document.activeElement, field(cards()[1], 'baseUrl'));
});

test('the old look has its cards as they were, and gets them back', () => {
  open({ providers: [provider('one')] }, { next: false });
  const shape = () => { const [card] = cards(); return [card.children.map(child => child.className), card.querySelector('.prov-head').children.map(child => child.className)]; }, before = shape();
  assert.equal(cards()[0].querySelector('.service-line'), null);
  wear(true); assert.ok(lines()[0]);
  wear(false); assert.deepEqual(shape(), before);
  open({ providers: [provider('three')] }, { serviceStates: { three: { ok: false, errorClass: 'network_down' } } });
  const said = () => cards()[0].querySelector('.prov-status'); assert.ok(said().textContent);
  wear(false); assert.deepEqual([said().textContent, said().classList.contains('bad')], ['', false], 'nor does a sentence of the new look stay there');
  add(); assert.equal(state.providersDraft.at(-1).label, t('provider.preset.openaiCompatible.label'), 'and the name of the template');
  wear(true);
});
