'use strict';

require('./lib/self-isolate-home');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('TURN SUMMARY TEXT');
const { ok } = t;
const filename = 'C:/synthetic/Report <span data-sr8-fixture> 2026.md';

(async () => {
  let fixture;
  try {
    fixture = await startBrowserFixture({ config: { newLook: false },
      ok,
      prefix: 'ruyi-turn-summary-text-',
      workbenchRoot: process.env.RUYI_TEST_WORKBENCH_ROOT,
    });
    const report = await fixture.evaluate(`(async () => {
      const { createSessionExperienceDomain } = await import('/js/session-experience.js');
      const domain = createSessionExperienceDomain();
      const file = ${JSON.stringify(filename)};
      const summary = { turnSeq: 7, artifacts: [{ path: file, kind: 'md' }] };
      const card = domain.turnSummaryCard(summary, 'fixture-owner');
      const row = card.querySelector('.turn-summary-file');
      const toggle = card.querySelector('.ts-toggle');
      document.body.append(card);
      try {
        const result = {
          label: row.getAttribute('aria-label'),
          text: row.textContent,
          parsedLabel: Boolean(row.querySelector('[data-sr8-fixture]')),
          rollback: Boolean(card.querySelector('.ts-undo, .ts-undo-all')),
          controlsOwnBody: toggle.getAttribute('aria-controls') === card.querySelector('.turn-summary-body').id,
        };
        toggle.click();
        result.sameOwnerFolded = domain.turnSummaryCard(summary, 'fixture-owner').querySelector('.turn-summary-body').hidden;
        result.otherOwnerFolded = domain.turnSummaryCard(summary, 'other-owner').querySelector('.turn-summary-body').hidden;
        return result;
      } finally {
        card.remove();
      }
    })()`);
    ok(report.label === filename && report.text.includes('<span data-sr8-fixture>') && !report.parsedLabel,
      'artifact metadata keeps angle-bracket text literal and retains the original accessible label');
    ok(!report.rollback, 'an artifact-only row grants no rollback action');
    ok(report.controlsOwnBody && report.sameOwnerFolded && !report.otherOwnerFolded,
      'the collapse control stays bound to the card and owning session');
  } catch (error) {
    t.fail(error.stack || String(error));
  } finally {
    if (fixture) await fixture.close();
    t.done();
  }
})();
