'use strict';
// 4.0: the level of a service in the settings and the list of levels of one model (public/js/effort-field.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const { EffortLevels: levels } = require('../lib/server-internals').loadServerInternals(['EffortLevels']);
const page = openPage({ api: () => ({ ok: true }) });

async function field(saved, draft = {}) {
  const { effortField } = await page.load('effort-field.js');
  page.document.body.replaceChildren();
  const known = { id: 'p', model: 'm1', ...saved }; known.effortRules = levels.rules(known);
  const provider = { ...structuredClone(known), ...draft }, did = [], made = effortField({ provider, saved: () => known, changed: what => did.push(what) }); page.document.body.append(made.node);
  const find = name => made.node.querySelector(name), names = () => [...find('.prov-effort-select').children].map(one => one.textContent);
  return { ...made, provider, did, find, names, ticks: () => [...made.node.querySelectorAll('.effort-one input')].map(one => (one.checked ? one.dataset.level : '')).filter(Boolean).join(' ') };
}

test('the levels of a known service by their names; every change counts as one to be saved, also the way back', async () => {
  const one = await field({ baseUrl: 'https://api.deepseek.com', effortChoices: { m1: ['low', 'max'], other: ['high'] } });
  assert.deepEqual(one.names().slice(1), ['low', 'max']);
  one.find('.effort-open').click(); assert.equal(one.ticks(), 'low max');
  const high = one.find('.effort-edit [data-level="high"]'); high.checked = true; high.onchange();
  assert.deepEqual(one.provider.effortChoices, { m1: ['low', 'high', 'max'], other: ['high'] }); assert.deepEqual(one.did.splice(0), ['levels']);
  one.find('.effort-auto').click(); assert.deepEqual(one.provider.effortChoices, { other: ['high'] }); assert.deepEqual(one.did, ['levels'], 'the way back is a change, too: a button fires neither input nor change');
  assert.equal(one.find('.effort-auto').disabled, true); assert.deepEqual(one.names().slice(1), ['low', 'high', 'max']);
});

test('the last list taken back leaves no empty map; a model without levels says so', async () => {
  const one = await field({ baseUrl: 'https://relay.example', effortChoices: { m1: [] } });
  assert.equal(one.find('.prov-effort-select').hidden, true); assert.equal(one.find('.effort-none').hidden, false);
  one.find('.effort-open').click(); one.find('.effort-auto').click(); assert.ok(!('effortChoices' in one.provider)); assert.deepEqual(one.names().slice(1), ['Low', 'High', 'Max']);
});

test('another address in the draft: the levels of the old one are not spoken of, and no list is made from them', async () => {
  const one = await field({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.4' }); assert.equal(one.names().length, 6); assert.equal(one.find('.effort-open').hidden, false);
  one.find('.effort-open').click(); one.provider.baseUrl = 'https://relay.example'; one.paint();
  assert.deepEqual(one.names().slice(1), ['Low', 'High', 'Max']); assert.equal(one.find('.effort-open').hidden, true); assert.equal(one.find('.effort-edit').hidden, true);
  one.provider.baseUrl = 'https://api.openai.com/v1'; one.paint(); assert.equal(one.names().length, 6);
  const fresh = await field({ baseUrl: 'https://api.openai.com/v1' }, { apiStyle: 'responses' }); assert.equal(fresh.find('.effort-open').hidden, true, 'another protocol has other levels');
});
