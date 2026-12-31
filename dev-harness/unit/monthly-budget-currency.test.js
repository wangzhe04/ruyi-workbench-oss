'use strict';
// The usage page says how many tokens and turns were used and nothing about money, also above records of an older version that carry a cost, and
// also when an old settings file still has a monthly budget. The real page runs in a small page (lib/page-dom.js), on what the real server sums up.
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { openPage } = require('../lib/page-dom'), { loadServerInternals } = require('../lib/server-internals');

const MONEY = /cost|currency|price|budget|plan/i;
const server = loadServerInternals(['buildUsageSummary', 'paths'], { withEval: true });
const now = new Date(), month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'), file = path.join(server.paths.data, 'usage', month + '.jsonl');
const row = more => JSON.stringify({ ts: now.toISOString(), engine: 'openai', provider: 'p', model: 'm', sessionId: 'sess_1', inTok: 1000, outTok: 100, cachedInTok: 400, kind: 'turn', ...more });
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, [row({ cost: 180, currency: 'USD', costTrusted: true }), row({ cost: 5, currency: 'EUR', costTrusted: false }), row({ cost: null, currency: null }), row({ kind: 'aux', note: 'x' }), row({})].join('\n') + '\n');
server.__eval("readConfig = async () => ({ usageBudget: { monthly: 200, currency: 'CNY' } })");
const keysOf = value => (value && typeof value === 'object' ? Object.entries(value).flatMap(([key, child]) => [...(Array.isArray(value) ? [] : [key]), ...keysOf(child)]) : []);

test('the summary counts tokens and turns of old and new records alike, and has no field about money', async () => {
  const summary = await server.buildUsageSummary('month');
  assert.deepEqual([summary.totals.inTok, summary.totals.outTok, summary.totals.cachedInTok, summary.totals.turns, summary.totals.auxCalls], [5000, 500, 2000, 5, 1]);
  assert.deepEqual([summary.byModel.length, summary.byModel[0].inTok], [1, 5000], 'the model menu reads this one');
  assert.deepEqual(keysOf(summary).filter(key => MONEY.test(key)), []);
});

for (const locale of ['zh-CN', 'en-US']) test(`${locale}: the page shows the tokens and no amount`, async () => {
  const summary = JSON.parse(JSON.stringify(await server.buildUsageSummary('month')));
  // What a server of an older version would still send is not shown either.
  Object.assign(summary, { budget: { monthly: 200, currency: 'CNY', spentThisMonth: 250, uncounted: { USD: 180 } } });
  for (const entry of [summary.totals, ...summary.byProvider, ...summary.bySession]) Object.assign(entry, { costsByCurrency: { USD: 180 }, planBased: true });
  const page = openPage({ api: url => (url.includes('/api/usage/summary') ? summary : { ok: true }) });
  await (await page.load('i18n.js')).setLocale(locale);
  page.add('div', 'usagePanel');
  await (await page.load('usage-dashboard.js')).createUsageDashboardDomain().openUsageDashboard();
  const text = page.document.getElementById('usagePanel').textContent;
  assert.match(text, /5K|5\.0K|5,000|5000/i, text);
  assert.doesNotMatch(text, /[¥$€£]|\b(?:CNY|USD|EUR)\b|180|250|成本|费用|花费|预算|计划内|\bcost|\bprice|\bspent|subscription/i, text);
});
