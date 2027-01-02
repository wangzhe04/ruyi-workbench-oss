'use strict';
const assert = require('node:assert/strict');
const { startBrowserFixture } = require('./lib/browser-fixture.js');

async function main() {
  let fx;
  const ids = {};
  try {
    fx = await startBrowserFixture({ config: { newLook: false },
      prefix: 'ruyi-thread-batch-browser-',
      ...(process.env.RUYI_TEST_WORKBENCH_ROOT ? { workbenchRoot: process.env.RUYI_TEST_WORKBENCH_ROOT } : {}),
      async prepare(fixture) {
        for (const name of ['Rename', 'Delete', 'Keep', 'Source']) {
          const created = await fixture.request('POST', '/api/sessions', { title: name, cwd: fixture.work });
          ids[name] = created.json.session.id;
        }
      },
    });
    await fx.setLens('classic');
    const source = '#railList [data-session-id="' + ids.Source + '"]';
    const sourceTitle = JSON.stringify(source + ' .steward-board-thread-title');
    assert.ok(await fx.waitForEval('Boolean(document.querySelector(' + sourceTitle + '))'));
    await fx.evaluate('document.querySelector(' + sourceTitle + ').click(); true');
    assert.ok(await fx.waitForEval('Boolean(document.querySelector(' + JSON.stringify(source + '.is-sel') + '))'));
    await fx.evaluate("document.querySelector('#appGearBtn').click(); document.querySelector('#threadBatchBtn').click(); true");
    assert.ok(await fx.waitForEval("document.querySelector('.thread-batch-row select') !== null"));
    await fx.evaluate(`(() => {
      for (const row of document.querySelectorAll('.thread-batch-row')) {
        const label = row.querySelector('label')?.textContent.trim();
        if (!['Rename', 'Delete', 'Keep'].includes(label)) continue;
        row.querySelector('input[type=checkbox]').click();
        if (label === 'Rename') row.querySelector('input:not([type=checkbox])').value = 'Confirmed title';
        else {
          const select = row.querySelector('select');
          select.value = 'delete';
          select.dispatchEvent(new Event('change'));
        }
      }
      document.querySelector('.thread-batch-footer button:last-child').click();
      return true;
    })()`);
    assert.ok(await fx.waitForEval("document.querySelectorAll('.thread-batch label code').length === 3"));
    assert.equal((await fx.request('GET', '/api/sessions/' + ids.Rename)).json.session.title, 'Rename');
    assert.ok((await fx.request('GET', '/api/sessions/' + ids.Delete)).json.session);
    await fx.evaluate(`(() => {
      const row = [...document.querySelectorAll('.thread-batch label')].find(line => line.querySelector('code').textContent === ${JSON.stringify(ids.Keep)});
      row.querySelector('input').click();
      document.querySelector('.thread-batch-footer button:last-child').click();
      return true;
    })()`);
    assert.ok(await fx.waitForEval("document.querySelectorAll('.thread-batch p').length === 2"));
    assert.equal((await fx.request('GET', '/api/sessions/' + ids.Rename)).json.session.title, 'Confirmed title');
    assert.equal((await fx.request('GET', '/api/sessions/' + ids.Delete)).status, 404);
    assert.equal((await fx.request('GET', '/api/sessions/' + ids.Keep)).json.session.title, 'Keep');
    assert.deepEqual(fx.exceptions, []);
    console.log('THREAD BATCH BROWSER E2E: PASS (review three rows, uncheck one, confirm rename and deletion once)');
  } finally {
    if (fx) await fx.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
