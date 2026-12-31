'use strict';
// 4.0: who uses which model, as a table with a level for each (public/js/model-table.js). What the server does with these levels: role-efforts.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const { EffortLevels: levels } = require('../lib/server-internals').loadServerInternals(['EffortLevels']);
const page = openPage({ api: () => ({ ok: true }) });

const provider = (id, model, baseUrl, more = {}) => { const one = { id, type: 'openai-compat', label: id, model, models: [{ id: model }], baseUrl, enabled: true, ...more }; one.effortRules = levels.rules(one); return one; };
const services = () => [provider('ds', 'deepseek-v4-flash', 'https://api.deepseek.com', { reasoningEffort: 'high' }), provider('relay', 'own-model', 'https://relay.example')];

async function table(config, save = async () => true) {
  const [{ modelTable }, { createMoves }] = [await page.load('model-table.js'), await page.load('look-moves.js')];
  const list = page.document.createElement('div'); list.id = 'modelAssignList'; page.document.body.replaceChildren(list);
  for (const role of ['main', 'newThread', 'steward', 'strong', 'fast', 'subagent', 'compact']) {
    const row = page.document.createElement('div'), label = page.document.createElement('div'), title = page.document.createElement('label'), why = page.document.createElement('p');
    row.dataset.assign = role; label.className = 'model-assign-label'; why.className = 'field-help'; title.textContent = 'name of ' + role; why.textContent = 'about ' + role; label.append(title, why); row.append(label); list.append(row);
  }
  const before = list.outerHTML, saved = [], visit = createMoves(page.document), state = { config: { providers: services(), activeProvider: 'ds', stewardThreadModels: {}, ...config } };
  const paint = modelTable({ visit, state, save: async patch => { saved.push(patch); return save(patch); } });
  const row = role => { const node = list.querySelector(`[data-assign="${role}"]`), pick = node.querySelector('.prov-effort-select');
    return { node, pick, from: node.querySelector('.model-from').textContent, level: node.querySelector('.model-level').hidden ? '' : pick.value, names: [...pick.children].map(one => one.textContent), none: node.querySelector('.model-level-none').hidden ? '' : node.querySelector('.model-level-none').textContent }; };
  return { list, state, saved, visit, paint, row, before };
}

test('a role with a model of its own has a level, one that follows has none; the source stands in the last column', async () => {
  const { row } = await table({ lastThreadEffort: 'max', stewardProviderId: 'relay', stewardModel: 'own-model', modelEfforts: { steward: 'low', fast: 'high' }, compactProviderId: 'ds' });
  assert.equal(row('main').level, 'max'); assert.equal(row('steward').level, 'low'); assert.deepEqual(row('steward').names.slice(1), ['Low', 'High', 'Max'], 'an unknown service');
  assert.deepEqual(['strong', 'fast', 'subagent'].map(role => [row(role).level, row(role).none]), [['', 'high'], ['', 'high'], ['', 'high']], 'whoever follows: the level of the service that answers, not to be chosen here');
  assert.equal(row('compact').none, '—', 'what sums up long threads has levels of its own, step by step');
  assert.equal(new Set(['main', 'steward', 'compact', 'fast'].map(role => row(role).from)).size, 3); assert.equal(row('steward').from, row('compact').from);
});

test('none chosen: the entry says which level the service gives', async () => {
  const { row } = await table({}); assert.equal(row('main').level, ''); assert.match(row('main').names[0], /models\.level\.service|high/); assert.match((await table({ activeProvider: 'relay' })).row('main').names[0], /reasoningEffort\.default|model/i);
});

test('no model chosen, no level; thinking switched off at the service is said; the last thread took none at all', async () => {
  const none = await table({ activeProvider: '', agentCliType: 'kimi', agentEffortRules: {} }); assert.equal(none.row('main').none, '—');
  const off = await table({ providers: [provider('an', 'claude-opus-5-6', 'https://api.anthropic.com', { apiStyle: 'anthropic', anthropicThinking: 'off' })], activeProvider: 'an' }); assert.match(off.row('main').none, /off|think/i); assert.equal(off.row('main').level, ''); assert.equal(off.row('steward').none, off.row('main').none);
  assert.doesNotMatch((await table({ lastThreadEffort: '' })).row('main').names[0], /models\.level\.service|high/); assert.match((await table({ lastThreadEffort: null })).row('main').names[0], /models\.level\.service|high/);
});

test('while a choice is on its way older answers change nothing; leaving the settings meanwhile is no trouble; Escape shuts the list of levels first', async () => {
  const waits = [], one = await table({}, () => new Promise(done => waits.push(done))), pick = () => one.row('main').pick, choose = level => { pick().value = level; return pick().onchange(); }, next = () => new Promise(done => setImmediate(done));
  choose('low'); choose('max'); one.state.config.lastThreadEffort = 'low'; page.document.dispatchEvent(new CustomEvent('ruyi:config-changed')); assert.equal(one.row('main').level, 'max'); waits.shift()(true); await next(); assert.equal(one.row('main').level, 'max');
  one.state.config.lastThreadEffort = 'max'; waits.shift()(true); await next(); assert.equal(one.row('main').level, 'max');
  const open = one.row('main').node.querySelector('.effort-open'), edit = one.row('main').node.querySelector('.effort-edit'); open.click(); assert.equal(edit.hidden, false);
  page.fire(edit.querySelector('input'), 'keydown', { key: 'Escape' }); assert.equal(edit.hidden, true); assert.equal(page.document.activeElement, open);
  choose('high'); one.visit.back(); waits.shift()(false); await next(); assert.equal(one.list.outerHTML, one.before);
});

test('one level is one patch; the list of a model goes to its service; what is not stored is not shown', async () => {
  const one = await table({ stewardProviderId: 'ds', stewardModel: 'deepseek-v4-flash' }), steward = one.row('steward');
  steward.pick.value = 'max'; steward.pick.onchange(); assert.deepEqual(one.saved.splice(0), [{ modelEfforts: { steward: 'max' } }]);
  steward.node.querySelector('.effort-open').click(); const low = steward.node.querySelector('.effort-edit [data-level="low"]'); low.checked = !low.checked; low.onchange();
  assert.equal(one.saved.length, 1); assert.equal(one.saved[0].providerChange.id, 'ds'); assert.ok(Array.isArray(one.saved[0].providerChange.fields.effortChoices['deepseek-v4-flash']));
  const refused = await table({}, async () => false); refused.row('main').pick.value = 'max'; refused.row('main').pick.onchange(); await new Promise(done => setImmediate(done));
  assert.equal(refused.row('main').level, '');
});

test('a changed setting is drawn, and leaving the settings puts the rows back as they were', async () => {
  const one = await table({}); one.state.config.stewardProviderId = 'relay'; one.state.config.modelEfforts = { steward: 'high' };
  page.document.dispatchEvent(new CustomEvent('ruyi:config-changed')); assert.equal(one.row('steward').level, 'high');
  const why = one.row('steward').node.querySelector('.model-why'); why.click(); assert.equal(why.getAttribute('aria-expanded'), 'true'); assert.equal(one.row('steward').node.dataset.told, 'yes');
  one.visit.back(); assert.equal(one.list.outerHTML, one.before);
});

test('his tasks go to the service that the list beside it names, and he himself has no use for Claude Code', async () => {
  const claude = { activeProvider: 'claude-cli', agentCliType: 'claude', claudeThinkingEffort: 'max', agentCliUsed: ['claude'] };
  const { row } = await table(claude); assert.equal(row('steward').none, '—'); assert.deepEqual([row('strong').none, row('fast').none], ['high', 'high'], 'the first service there is');
  const relay = await table({ ...claude, stewardProviderId: 'relay', stewardModel: 'own-model' }); assert.equal(relay.row('strong').none, '—', 'his own, of which nobody knows the level');
});
