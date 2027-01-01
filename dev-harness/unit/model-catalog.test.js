'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function catalog() {
  const source = fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/model-catalog.js'), 'utf8');
  return vm.runInNewContext(source.replace(/^export /gm, '') + '\n({ providerModels, modelName, publishProviderModels, bindModelSelect, refreshModelSelects, agentModels, publishAgentModels })');
}
function select(value = '') {
  return { value, isConnected: true, children: [], ownerDocument: { createElement: () => ({}) },
    replaceChildren(...children) { this.children = children; },
  };
}
const ids = node => node.children.map(option => option.value);

test('refresh updates every selector for the same endpoint without changing selections or drafts', () => {
  const c = catalog();
  const saved = { id: 'a', baseUrl: 'https://a/v1', model: 'old', models: [{ id: 'old' }] };
  const draft = { ...saved, model: 'draft-model', temperature: '0.3', models: [{ id: 'asr', caps: ['asr'] }] };
  const main = select(), steward = select(), settings = select();
  c.bindModelSelect(main, { provider: () => saved, value: 'old' });
  c.bindModelSelect(steward, { provider: () => saved, value: '' });
  c.bindModelSelect(settings, { provider: () => draft, value: 'draft-model' });
  c.publishProviderModels(saved, [{ id: 'new' }], [draft]);
  for (const node of [main, steward, settings]) assert.ok(ids(node).includes('new'));
  assert.equal(main.value, 'old'); assert.equal(steward.value, ''); assert.equal(settings.value, 'draft-model');
  assert.equal(draft.temperature, '0.3'); assert.equal(draft.model, 'draft-model');
  assert.ok(c.providerModels(draft).find(m => m.id === 'asr').caps.includes('asr'));
  c.publishProviderModels(draft, [{ id: 'from-test-connection' }], [saved]);
  assert.ok(ids(main).includes('from-test-connection'));
});

test('providers, edited endpoints and credentials do not share discoveries', () => {
  const c = catalog(), provider = { id: 'a', baseUrl: 'https://a', apiKey: 'one', models: [] };
  const peers = [{ ...provider, id: 'b' }, { ...provider, baseUrl: 'https://b' }, { ...provider, apiKey: 'two' }];
  c.publishProviderModels(provider, [{ id: 'private' }], peers);
  for (const peer of peers) assert.equal(c.providerModels(peer).length, 0);
});

test('config reload retains discovery; hidden models stay hidden and saved custom values survive', () => {
  const c = catalog(), original = { id: 'a', baseUrl: 'https://a/', models: [] };
  c.publishProviderModels(original, [{ id: 'fresh' }, { id: 'hidden' }]);
  const reloaded = { id: 'a', baseUrl: 'https://a', hiddenModels: ['hidden'], models: [] };
  assert.deepEqual(Array.from(c.providerModels(reloaded), m => m.id), ['fresh']);
  const node = select(); c.bindModelSelect(node, { provider: () => reloaded, value: 'legacy' });
  assert.ok(ids(node).includes('legacy')); assert.equal(node.value, 'legacy');
});

test('changing provider rebuilds options and keeps follow/default semantics', () => {
  const c = catalog(); let provider = { id: 'a', models: ['a-model'] };
  const node = select(); c.bindModelSelect(node, { provider: () => provider, value: 'a-model' });
  provider = { id: 'b', models: ['b-model'] };
  c.bindModelSelect(node, { provider: () => provider, value: '' });
  assert.deepEqual(ids(node), ['', 'b-model']); assert.equal(node.value, '');
});

test('Claude and Kimi discoveries stay separate and detached controls are released', () => {
  const c = catalog(), node = select();
  c.bindModelSelect(node, { models: () => c.agentModels('claude'), value: '' });
  c.publishAgentModels('kimi', [{ id: 'kimi-model' }]);
  assert.deepEqual(ids(node), ['']);
  c.publishAgentModels('claude', [{ id: 'claude-model' }]);
  assert.deepEqual(ids(node), ['', 'claude-model']);
  node.isConnected = false;
  c.publishAgentModels('claude', [{ id: 'next' }]);
  assert.deepEqual(ids(node), ['', 'claude-model']);
});

test('the names of a service are read once, and again after each change of its lists', () => {
  const c = catalog();
  let walks = 0;
  const counted = rows => new Proxy(rows, { get(list, key) { if (key === Symbol.iterator) walks += 1; return Reflect.get(list, key); } });
  const own = { id: 'a', label: 'A', baseUrl: 'https://a', model: 'x', models: counted([{ id: 'x', label: 'X' }]) };
  const other = { id: 'b', label: 'B', baseUrl: 'https://b', model: 'y', models: counted([{ id: 'y', label: 'Y' }]) };
  const said = () => c.modelName([own, other], { engine: 'openai', providerId: 'a', model: 'x' }).text;
  for (let i = 0; i < 100; i += 1) assert.equal(said(), 'X');
  assert.equal(walks, 2, 'a hundred lines walk each list once');
  other.models.push({ id: 'x2', label: 'X' }); assert.equal(said(), 'X · A', 'one more in the same list');
  other.hiddenModels = ['x2']; assert.equal(said(), 'X');
  other.hiddenModels = []; assert.equal(said(), 'X · A');
  other.models = [{ id: 'y', label: 'Y' }]; assert.equal(said(), 'X', 'another list');
  c.publishProviderModels(other, [{ id: 'x', label: 'X' }]); assert.equal(said(), 'X · A', 'a list that was fetched');
  other.enabled = false; assert.equal(said(), 'X');
  own.models = [{ id: 'x', label: 'New X' }]; assert.equal(said(), 'New X');
});

test('two services of the same name are told apart by their host, also where there is little room', async () => {
  const c = await import('../../ruyi-workbench/app/public/js/model-catalog.js'), { shortName } = await import('../../ruyi-workbench/app/public/js/quiet-choices.js');
  const at = (id, baseUrl, label = '中转站') => ({ id, label, baseUrl, model: 'm', models: [{ id: 'm', label: 'Qwen' }] });
  const names = list => list.map(one => c.serviceName(list, one));
  assert.deepEqual(names([at('one', 'https://name:word@a.example/v1?key=word'), at('two', 'https://b.example:8443/v1'), at('three', 'https://c.example', 'Other')]), ['中转站 (a.example)', '中转站 (b.example:8443)', 'Other'], 'the host, never the rest of the address');
  assert.deepEqual(names([at('one', 'https://a.example/v1'), at('two', 'https://a.example/v2'), at('three', 'https://b.example')]), ['中转站 (one)', '中转站 (two)', '中转站 (b.example)'], 'the same host as well: the id');
  assert.deepEqual(names([at('one', ''), at('two', 'https://b.example')]), ['中转站 (one)', '中转站 (b.example)'], 'no address yet');
  assert.deepEqual(names([at('one', 'https://a.example', ' 中转站 '), at('two', 'https://b.example')]), ['中转站 (a.example)', '中转站 (b.example)'], 'a space is no other name');
  // Wherever a model is named: the line, the tooltip, the lists, the editors, an answer that kept the name of its service.
  const far = [at('openai-compatible', 'https://gateway-one.relay.example/v1'), at('openai-compatible-2', 'https://gateway-two.relay.example/v1')];
  const two = c.modelName(far, { providerId: 'openai-compatible-2', model: 'm' });
  assert.deepEqual([two.text, two.full], ['Qwen · 中转站 (gateway-two.relay.example)', 'Qwen · 中转站 (gateway-two.relay.example) · m']);
  assert.deepEqual([c.answeredBy(far, 'openai-compatible', '中转站'), c.answeredBy(far, 'openai-compatible', 'Old name'), c.answeredBy(far, 'gone', 'Gone'), c.answeredBy(far, 'gone')], ['中转站 (gateway-one.relay.example)', 'Old name', 'Gone', 'gone']);
  for (const most of [14, 18, 30]) {
    const said = far.map(one => c.modelName(far, { providerId: one.id, model: 'm' }).shortService(text => shortName(text, most)));
    if (most === 18) assert.ok(said.every((text, i) => text.startsWith('gateway') && text.endsWith('.example') || text === far[i].id), 'the host comes before the name that both have: ' + said.join(' / '));
    assert.notEqual(said[0], said[1], said.join(' / ')); assert.ok(said.every(text => [...text].length <= most), said.join(' / '));
  }
});

test('the whole name of a model is there for a screen reader as words, not as a label on a plain span or div', async () => {
  const { openPage, PUBLIC } = require('../lib/page-dom'), page = openPage(), { showShort } = await page.load('util.js');
  const line = page.document.createElement('span'), said = () => line.children.map(node => [node.className, node.getAttribute('aria-hidden'), node.textContent]);
  showShort(line, 'Qwen', 'Qwen · Relay · qwen-3'); assert.deepEqual(said(), [['sr-only', null, 'Qwen · Relay · qwen-3'], ['', 'true', 'Qwen']]);
  showShort(line, 'Qwen', 'Qwen'); assert.deepEqual([said(), line.textContent], [[], 'Qwen'], 'once is enough when both are the same');
  const fs = require('node:fs'), path = require('node:path'), read = file => fs.readFileSync(path.join(PUBLIC, 'js', file), 'utf8');
  for (const file of ['agent-workflows.js', 'navigation-controls.js', 'session-experience.js', 'turn-crew.js', 'workbench.js']) {
    const source = read(file); assert.match(source, /showShort\(/, file);
    for (const [, node] of source.matchAll(/(\w+)\.setAttribute\('aria-label', [^;]*\.full\b/g)) {
      assert.ok(new RegExp(`\\b${node}\\.setAttribute\\('role'`).test(source), `${file}: ${node} is no control and has no role`);
    }
  }
});
