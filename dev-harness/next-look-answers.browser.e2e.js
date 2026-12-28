#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { en, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK ANSWERS BROWSER'), { ok } = t;
const ids = {}, files = ['report.md', 'totals.txt', 'regional-quarterly-sales-and-revenue-comparison-notes.md', 'index.txt', 'catalog.md'];
const table = '| Area | Last | Now | Change |\n|---|---|---|---|\n' + '| East | 412 | 455 | +10.4% |\n'.repeat(6);
let work;
async function prepare(fx) {
  work = fx.work;
  for (const key of ['pair', 'rows', 'live']) {
    const cwd = path.join(work, key);
    fs.mkdirSync(cwd);
    if (key === 'rows') for (const file of files.slice(3)) fs.writeFileSync(path.join(cwd, file), 'Before\n');
    ids[key] = (await fx.request('POST', '/api/sessions', { title: key, cwd })).json.session.id;
    if (key !== 'live') await fx.request('POST', '/api/chat/stream', { sessionId: ids[key], message: 'make-' + key, cwd }, 60000);
  }
}
async function provider(ctx) {
  const last = ctx.messages.findLastIndex(m => m.role === 'user');
  const key = /make-(pair|rows|live)/.exec(JSON.stringify(ctx.messages[last]?.content))?.[1];
  if (!key) { ctx.text('OK'); ctx.stop(); return; }
  const n = ctx.messages.slice(last).filter(m => m.role === 'tool').length;
  if (n < ({ pair: 2, rows: 5, live: 1 })[key]) {
    return ctx.toolCall('file_write', { path: path.join(work, key, files[n]), content: 'After ' + n + '\n' }, 'write_' + n);
  }
  if (key === 'live') await sleep(1800);
  ctx.text('The report is ready. Sales rose by 0.4%.\n\n' + table + '\n\n' + 'Review the figures.\n\n'.repeat(key === 'rows' ? 14 : 1));
  ctx.stop();
}

// Measure the rendered text on its nearest opaque background.
function measure() {
  const box = document.getElementById('messages'), row = box.querySelector('.assistant');
  const rect = selector => row.querySelector(selector).getBoundingClientRect();
  const lead = row.querySelector('.look-lead'), line = rect('.look-progress'), tray = rect('.look-files');
  const rgb = color => color.match(/[\d.]+/g).map(Number);
  const luminance = c => c.slice(0, 3).reduce((total, x, i) => {
    x /= 255;
    return total + [.2126, .7152, .0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  }, 0);
  const weak = [], small = [];
  for (const node of row.querySelectorAll('button, summary, .look-ext, .ts-op, .look-lead, th, td, .look-changes strong')) {
    if (!node.getClientRects().length || !node.checkVisibility() || node.closest('[hidden]')) continue;
    const r = node.getBoundingClientRect();
    if (node.matches('button, summary') && (r.height < 32 || !(node.getAttribute('aria-label') || node.innerText.trim()))) small.push(node.className);
    if (!node.innerText.trim() || node.hasAttribute('data-look-copy')) continue;
    let ground;
    for (let up = node; up; up = up.parentElement) {
      const back = rgb(getComputedStyle(up).backgroundColor);
      if (back.length === 3 || back[3] === 1) { ground = back; break; }
    }
    const a = luminance(rgb(getComputedStyle(node).color)), b = luminance(ground || [255, 255, 255]);
    if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 4.5) weak.push(node.className || node.tagName);
  }
  const titles = [...row.querySelectorAll('.look-made .look-filename, .look-rows .look-filename')].map(n => n.getBoundingClientRect());
  return { weak, small, top: line.top - box.getBoundingClientRect().top, h: line.height, font: parseFloat(getComputedStyle(lead).fontSize),
    label: row.querySelector('.look-progress button').innerText.trim(), first: lead.textContent, x: rect('.look-lead').left,
    w: rect('table').width, files: tray.width, wide: box.scrollWidth > box.clientWidth || tray.right > innerWidth,
    stacked: titles[1].top > titles[0].top, count: titles.length,
    bare: ![...row.querySelectorAll('.avatar,.msg-head,.usage-line,.tool-card')].some(n => n.getClientRects().length) };
}

(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-next-answers-', config: { newLook: true, permissionMode: 'bypass' }, prepare, provider });
    await fx.setLens('classic');
    const ev = code => fx.evaluate(code);
    const wait = async code => { if (!await fx.waitForEval(code, 250)) throw Error(code); };
    const enter = async selector => {
      await ev('document.querySelector(' + JSON.stringify(selector) + ').focus(), true');
      await fx.enter(); await sleep(100);
    };
    const visit = async key => {
      const selector = '#railList [data-session-id="' + ids[key] + '"] .steward-board-thread-title';
      await ev('document.querySelector(' + JSON.stringify(selector) + ').click(), true');
      await wait('window.state.currentSession?.id === ' + JSON.stringify(ids[key]) + ' && !window.state.openingThread');
      if (key !== 'live') await wait('!!document.querySelector("#messages .look-files")');
      await sleep(220);
    };
    const positions = () => ev("[...document.querySelectorAll('#messages .look-lead, #messages table, #messages .look-files, #messages .look-progress')].map(n => {const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join()}).join('|')");
    for (const [locale, words] of [['zh-CN', zh], ['en-US', en]]) {
      await ev("import('/js/i18n.js').then(m => m.setLocale('" + locale + "')).then(() => true)");
      for (const width of [1440, 1180, 900, 375]) {
        await fx.resize(width, width === 375 ? 812 : 900);
        for (const key of ['pair', 'rows']) {
          await visit(key);
          for (const theme of ['light', 'dark']) {
            await ev("document.documentElement.dataset.theme = '" + theme + "'");
            const m = await ev('(' + measure + ')()'), narrow = width === 375, rows = key === 'rows';
            const info = [locale, theme, width, key, JSON.stringify(m)].join(' ');
            ok(m.bare && m.first === 'The report is ready.' && m.label === words['look.answer.done.other'].replace('{{count}}', rows ? 5 : 2)
              && m.font === (narrow ? 19 : 20) && m.h === (narrow ? 40 : 32) && (!rows || Math.abs(m.top - 4) <= 1), 'A opening ' + info);
            ok(!m.wide && m.count === (rows ? 3 : 2) && m.stacked === (narrow || rows) && m.files === m.w + (narrow ? 16 : 0)
              && (width === 900 || Math.abs(m.x + m.w / 2 - width / 2) <= 1) && !m.weak.length && !m.small.length, 'B layout, contrast and names ' + info);
          }
        }
        const before = await positions();
        await ev("document.getElementById('lookResultBtn').click(), true"); await sleep(350);
        const during = await positions();
        const side = await ev("document.getElementById('toolPane').getBoundingClientRect().left");
        await ev("document.getElementById('lookShutBtn').click(), true"); await sleep(350);
        ok(before === during && before === await positions() && (width < 1120 || side >= width / 2 + 304), 'C the answer stays still at ' + width + ' ' + locale);
        await ev("document.getElementById('messages').scrollTop = 10000"); await sleep(100);
        ok(await ev("Math.abs(document.querySelector('#messages .look-progress').getBoundingClientRect().top - document.getElementById('messages').getBoundingClientRect().top) <= 1"), 'D steps stay above the files');
      }
    }

    await enter('#messages .look-changes summary');
    await enter('#messages .look-changes .look-filename');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.look-changes .look-filename[aria-expanded=false]') && document.querySelector('.look-changes').open"), 'E Escape leaves the list open');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.look-changes > summary') && !document.querySelector('.look-changes').open"), 'E second Escape returns to the list heading');
    await enter('#messages .assistant .look-more');
    ok(await ev("!!document.activeElement.closest('.look-answer-menu') && document.querySelector('.look-answer-menu').innerText.includes(" + JSON.stringify(en['privacy.copy.plain']) + ")"), 'F the copy options are reachable');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.assistant .look-more')"), 'F Escape gives the focus back');
    await enter('#messages .look-progress button');
    ok(await ev("document.querySelector('#messages .turn-record').getClientRects().length > 0"), 'G step index is reachable');
    await fx.escape();
    await fx.resize(1440, 900);
    await visit('pair');
    await enter('.look-made button.ts-undo');
    await wait("!!document.querySelector('.confirm-panel [data-confirm=ok]')");
    await enter('.confirm-panel [data-confirm=ok]');
    await wait("!!document.querySelector('.look-made .reverted')");
    ok(await ev("!document.querySelector('.look-made .reverted .ts-file-action, .look-made .reverted button.ts-undo, .look-made .reverted .ts-diff')"), 'H a reverted creation has no stale actions');

    await visit('live');
    await ev("document.getElementById('promptInput').focus(), true");
    await fx.cdp.send('Input.insertText', { text: 'make-live' }); await fx.enter();
    await wait("!!document.querySelector('#messages .turn-activity:not(.hidden) .ta-parts[data-elapsed]')");
    await wait("!window.state.streaming && !!document.querySelector('#messages .look-lead')");
    ok(await ev("document.querySelectorAll('#messages .look-progress').length === 1 && !document.querySelector('#messages .turn-activity') && !!document.querySelector('.look-made .look-ext')"), 'I the clock gives way to the finished steps');
    ok(fx.exceptions.length === 0, 'J no page errors ' + fx.exceptions.slice(0, 3).join(' '));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
