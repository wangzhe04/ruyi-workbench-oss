#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0: who has chosen a look keeps it, in a real browser (the others: new-look-first-day.browser.e2e.js, where the ways to look are told as well).
//   K a folder of 3.5 whose owner had switched the new look on and off again: the old one, without a word, also after a new start
//   P a folder of the preview: as it was
require('./lib/browser-fixture');   // a browser is opened (run-all gives it a profile of its own)
const { createRunner } = require('./lib/harness'), { createFirstDay, of35, q } = require('./lib/first-day');
const t = createRunner('NEW LOOK KEPT BROWSER'), { ok } = t;

(async () => {
  const { start, open, on, up, config, paints, line, reload } = createFirstDay(ok); let fx;
  try {
    /* ═════ K, P ═════ */
    fx = await start('kept', of35(false)); await up(fx); await paints(fx, 'old', 'K1'); ok(await line(fx) === '' && (await config(fx)).newLook === false && !(await config(fx)).newLookSince, 'K2 who switched it off keeps the old look, and nobody asks again'); await fx.shot('zh');
    await fx.restart(); await reload(fx); ok(await on(fx, `return document.documentElement.dataset.look !== 'next'`), 'K3 also after a new start'); await fx.close(); open.pop();
    fx = await start('preview', { newLook: true, theme: 'light' }); await up(fx); await paints(fx, 'next', 'P1'); ok(await line(fx) === '' && (await config(fx)).newLook === true, 'P2 the preview goes on as it was, without the line');
    ok(!fx.exceptions.length, 'Z no error on the page ' + q(fx.exceptions.slice(0, 2)));
  } catch (error) { t.fail('fatal: ' + (error?.stack || error)); }
  finally { for (const fx of open) await fx.close().catch(() => {}); }
  t.done({ exit: true });
})();
