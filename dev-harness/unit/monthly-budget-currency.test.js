'use strict';
// The monthly budget counts costs in its own currency only and converts nothing (ADMIN-GUIDE 2.4, usage-ledger.e2e.js).
// So the words must not promise more: neither the line "0 %" above a month that cost 180 dollars, nor the warning when the
// budget is exceeded, nor the hint beside the amount in the settings. The real usage page runs in a small page (lib/page-dom.js).
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const totals = { inTok: 10, outTok: 5, turns: 3, costsByCurrency: { USD: 180 } };
let spentThisMonth, uncounted = { USD: 180 };
const page = openPage({ api: url => url.includes('/api/usage/summary')
  ? { ok: true, range: 'month', totals, byEngine: [], byProvider: [], byModel: [], bySession: [], byDay: [], budget: { monthly: 200, currency: 'CNY', spentThisMonth, uncounted } } : { ok: true } });
for (const [locale, only] of [['zh-CN', /只计/], ['en-US', /\bonly\b/i]]) test(`${locale}: budget line and hint say that other currencies are not counted`, async () => {
  const { setLocale, t } = await page.load('i18n.js');
  await setLocale(locale);
  for (const [spent, numbers] of [[0, /0\.00.*200\.00.* 0%/], [250, /250\.00.*200\.00.*50\.00/]]) {
    spentThisMonth = spent;
    page.document.getElementById('usagePanel')?.remove();
    page.add('div', 'usagePanel');
    await (await page.load('usage-dashboard.js')).createUsageDashboardDomain().openUsageDashboard();
    const line = page.document.querySelector('.usage-budget-text').textContent;
    assert.match(page.document.getElementById('usagePanel').textContent, /180/, 'the month was not free of charge');
    assert.match(line, numbers);
    assert.match(line, only);
    const banner = () => page.document.querySelector('.usage-budget-banner').textContent;
    assert.match(banner(), /\$180\.00/, 'and how much was spent in the others');
  }
  assert.match(t('settings.monthlyBudget.hint'), only);
});
test('nothing in another currency: nothing is said about it', async () => {
  uncounted = {};
  page.document.getElementById('usagePanel').remove(); page.add('div', 'usagePanel');
  await (await page.load('usage-dashboard.js')).createUsageDashboardDomain().openUsageDashboard();
  assert.equal(page.document.querySelectorAll('.usage-budget-text').length, 1);
});
test('the server counts each currency by itself: the budget gets its own, the others are listed beside it', async () => {
  const fs = require('node:fs'), path = require('node:path'), { loadServerInternals } = require('../lib/server-internals');
  const server = loadServerInternals(['buildUsageSummary', 'paths'], { withEval: true });
  const now = new Date(), month = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'), file = path.join(server.paths.data, 'usage', month + '.jsonl');
  const row = (cost, currency, more = {}) => JSON.stringify({ ts: now.toISOString(), engine: 'openai', provider: 'p', model: 'm', inTok: 1, outTok: 1, cost, currency, costTrusted: true, ...more });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, [row(0.1, 'CNY'), row(0.2, 'CNY'), row(180, 'USD'), row(5, 'EUR', { costTrusted: false }), row(null, 'USD'), row(3, null)].join('\n') + '\n');
  server.__eval("readConfig = async () => ({ usageBudget: { monthly: 200, currency: 'CNY' } })");
  assert.deepEqual((await server.buildUsageSummary('month')).budget, { monthly: 200, currency: 'CNY', spentThisMonth: 0.3, uncounted: { USD: 180 } });
});
