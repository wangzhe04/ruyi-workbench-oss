'use strict';
// The monthly budget counts costs in its own currency only and converts nothing (ADMIN-GUIDE 2.4, usage-ledger.e2e.js).
// So the words must not promise more: neither the line "0 %" above a month that cost 180 dollars, nor the warning when the
// budget is exceeded, nor the hint beside the amount in the settings. The real usage page runs in a small page (lib/page-dom-modules.js).
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom-modules');

const totals = { inTok: 10, outTok: 5, turns: 3, costsByCurrency: { USD: 180 } };
let spentThisMonth;
const page = openPage({ api: url => url.includes('/api/usage/summary')
  ? { ok: true, range: 'month', totals, byEngine: [], byProvider: [], byModel: [], bySession: [], byDay: [], budget: { monthly: 200, currency: 'CNY', spentThisMonth } } : { ok: true } });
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
  }
  assert.match(t('settings.monthlyBudget.hint'), only);
});
