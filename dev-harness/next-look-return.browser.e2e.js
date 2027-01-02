#!/usr/bin/env node
'use strict';

const { createRunner } = require('./lib/harness');
const { sleep } = require('./lib/browser-fixture');
const { contrast } = require('./lib/css-colour');
const { openAskingThreads, zh, en } = require('./lib/asking-threads');

const t = createRunner('NEXT LOOK RETURN BROWSER'), { ok } = t;
const HOME = '首页大图定稿', DUTY = '元旦值班表', SCAN = '清掉两年前的旧扫描件';
(async () => {
  let w;
  try {
    w = await openAskingThreads({ ok, prefix: 'ruyi-next-return-', waiting: [[HOME, '图'], [DUTY, '两短问'], [SCAN, '删']] });
    const { fx, ids, asked, until, piece } = w;
    const line = title => '.look-return-wait[data-thread="' + ids[title] + '"]';
    const press = async selector => {
      await piece(`const b = document.querySelector('${selector}'); b.focus(); return document.activeElement === b`);
      await fx.enter();
    };
    const positions = () => piece(`return [...document.querySelectorAll('.look-return-title,.look-return-wait,.look-return-one,#stewardComposer')].map(node => {
      const r = node.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join(); }).join('|')`);
    await fx.setLens('classic');
    for (const title of [HOME, DUTY, SCAN]) ok(Boolean(await asked(title)), 'Waiting for ' + title);
    await fx.resize(1440, 520);   // the report is taller than the page
    await fx.setLens('steward');
    const pics = line(HOME) + ' .look-pic img', short = line(DUTY) + ' .look-choice', files = line(SCAN) + ' > .look-word';
    // The old report stays on screen while the visit loads, including its already complete pictures.
    const ready = `$('stewardFeed').getAttribute('aria-busy') === 'false'`;
    const waitForPictures = async () => {
      if (!await until(`${ready} && document.querySelector('${pics}')?.complete`)) throw new Error('Report pictures did not load');
    };
    ok(await until(`${ready} && document.querySelectorAll('${pics}').length === 3 && document.querySelectorAll('${short}').length === 2`), 'Three pictures and two short answers in the report');
    ok(await piece(`return !document.querySelector('.look-return-one[data-thread="${ids['产品页翻译']}"]')`), 'The untouched thread stays out of the report');
    await sleep(750);
    const where = () => piece(`const feed = $('stewardFeed'), head = document.querySelector('.look-return-title').getBoundingClientRect(), box = feed.getBoundingClientRect();
      return { top: Math.round(feed.scrollTop), tall: feed.scrollHeight - feed.clientHeight, shown: head.top >= box.top - 1 && head.bottom <= box.bottom };`);
    const came = await where();
    ok(came.tall > 100 && came.shown, 'Coming to the page shows the greeting first ' + JSON.stringify(came));
    await piece(`$('stewardFeed').scrollTop = 90; return true`); await sleep(300);
    await fx.setLens('classic'); await fx.setLens('steward'); await waitForPictures(); await sleep(750);
    const again = await where();
    ok(Math.abs(again.top - 90) <= 2, 'Coming back in the same visit keeps the place ' + JSON.stringify(again));
    await fx.resize(1440, 900); await piece(`$('stewardFeed').scrollTop = 0; return true`); await sleep(750);
    ok(await piece(`return !$('stewardAbove').querySelector('.look-knock')?.checkVisibility() && document.querySelector('.look-return-title').textContent.includes('三件等你')`), 'Visible requests do not knock again');
    await press('.look-steward-name .look-name');
    ok(await until(`!$('lookStewardMenu').hidden && document.activeElement === $('stewardDecisionsBtn')`), 'Enter opens the steward menu on Decisions');
    await fx.escape();
    ok(await until(`$('lookStewardMenu').hidden && document.activeElement.matches('.look-steward-name .look-name')`), 'Escape returns to the name');
    ok(await piece(`$('stewardComposerInput').focus();
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true, cancelable: true }));
      return document.activeElement.matches('${line(HOME)} .look-return-name')`), 'Ctrl+J focuses the first name without answering');
    await press(line(DUTY) + ' .look-return-expand');
    ok(await until(`document.querySelector('${line(DUTY)}.expanded .look-asked-links')?.checkVisibility()`), 'The full question remains available from a short answer row');
    await fx.escape();
    ok(await until(`document.activeElement.matches('${line(DUTY)} .look-return-expand')`), 'Escape restores the short question');
    await press(files);
    ok(await until(`document.querySelectorAll('${line(SCAN)} .look-names > span').length === 6`), 'Six names before expanding the list');
    await press(line(SCAN) + ' [data-focus="all"]');
    ok(await until(`document.querySelectorAll('${line(SCAN)} .look-names > span').length === 23`), 'The shared permission card shows all 23 files');
    await fx.escape();   // one layer at a time: the long list first, then the request
    ok(await until(`document.querySelectorAll('${line(SCAN)} .look-names > span').length === 6 && document.activeElement.matches('${line(SCAN)} [data-focus="all"]')`), 'Escape folds the long list and stays on its button');
    await fx.escape();
    ok(await until(`document.activeElement.matches('${files}') && !document.querySelector('${line(SCAN)} .look-asked')`), 'Escape again shuts the request and returns to the button of the row');

    const stands = async at => {
      const places = await piece(`const feed = $('stewardFeed').getBoundingClientRect(), last = document.createElement('div');
        last.className = 'steward-msg steward-msg-ruyi'; last.innerHTML = '<span class="steward-avslot"></span><div class="steward-say">An answer of his that is no report</div>'; $('stewardFeed').append(last);
        const all = [...document.querySelectorAll('#stewardFeed .steward-avslot')].map(slot => {
          const row = slot.closest('.steward-msg'), word = (row.querySelector('.look-return-title span') || row.querySelector('.steward-say')).getBoundingClientRect(), face = (slot.firstElementChild || slot).getBoundingClientRect();
          return { report: !!row.querySelector('.look-return'), left: Math.round(face.left - feed.left), between: Math.round(word.left - face.right), size: Math.round(face.width) };
        });
        last.remove(); return all;`);
      ok(places.some(p => p.report) && places.some(p => !p.report) && places.every(p => p.left >= 0 && p.between >= 4 && p.size >= 28), at + ' the figure stands beside the first words, whole and clear of them ' + JSON.stringify(places));
    };
    for (const width of [1600, 1366, 1300, 1279, 1180, 900, 760, 375, 1280]) {
      await fx.resize(width, 900); await sleep(300);
      await stands(width);
    }
    await press(line(SCAN) + ' .look-return-name');   // a thread beside leaves him the smallest margin
    ok(await until(`document.documentElement.hasAttribute('data-beside') && window.state.currentSession?.id === '${ids[SCAN]}'`), 'The thread stands beside at 1280');
    await sleep(400); await stands('1280 beside a thread'); await fx.escape();
    ok(await until(`!document.documentElement.hasAttribute('data-beside')`), 'Escape puts it away');

    for (const [locale, words] of [['zh-CN', zh], ['en-US', en]]) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => true)`);
      await waitForPictures();
      for (const width of [1440, 1180, 900, 375]) {
        await fx.resize(width, width === 375 ? 812 : 900); await sleep(350);
        for (const theme of ['light', 'dark']) {
          await piece(`document.documentElement.dataset.theme = '${theme}'; $('stewardFeed').scrollTop = 0; return true`);
          await sleep(250);
          const at = width + ' ' + locale + ' ' + theme;
          const sample = await piece(`const root = document.querySelector('.look-return'), title = document.querySelector('.look-return-title');
            const box = $('stewardComposer').getBoundingClientRect(), rects = sel => [...root.querySelectorAll(sel)].map(n => n.getBoundingClientRect());
            const photos = rects('.look-pic'), buttons = rects('.compact .look-choice'), row = rects('.compact')[0];
            const pairs = [title, ...root.querySelectorAll('.look-return-name, .look-return-line, .look-return-time, .look-word, .look-choice-text b')].filter(n => n.checkVisibility()).map(n => {
              let p = n; while (p && getComputedStyle(p).backgroundColor === 'rgba(0, 0, 0, 0)') p = p.parentElement;
              return [getComputedStyle(n).color, getComputedStyle(p || document.body).backgroundColor];
            });
            return { pairs, heading: title.textContent, x: box.left, w: box.width, h: box.height, wide: photos.map(r => Math.round(r.width)),
              levels: new Set(photos.map(r => r.top)).size, fit: root.scrollWidth <= root.clientWidth + 1 && $('stewardFeed').scrollWidth <= $('stewardFeed').clientWidth + 1,
              end: ${width} === 375 ? Math.abs(buttons[0].left - row.left) : Math.abs(buttons.at(-1).right - row.right), taps: buttons.every(r => r.width >= 44 && r.height >= 36),
              named: [...root.querySelectorAll('button')].filter(b => b.checkVisibility()).every(b => b.getAttribute('aria-label') || b.innerText.trim()) };`);
          const min = Math.min(...sample.pairs.map(([fg, bg]) => contrast(fg, bg, {}, bg)));
          ok(min >= 4.5 && sample.heading.startsWith(words['stewardShell.chat.greeting']) && sample.named, at + ' language, button names and minimum contrast ' + min.toFixed(2));
          ok(sample.fit && sample.end < 1 && sample.taps && sample.h >= 52 && (width !== 1440 || sample.x === 416 && sample.w === 608) &&
            (width === 375 ? sample.levels === 3 && sample.wide.every(n => n === 124) : sample.levels === 1 && sample.wide.every(n => n >= 190)),
          at + ' pictures, column, answer positions and targets ' + JSON.stringify({ ...sample, pairs: undefined }));
        }
        const from = line(SCAN) + ' .look-return-name';
        if (width === 375) {
          await press('#railOpenBtn');
          ok(await until(`$('railOpenBtn').textContent === ${JSON.stringify(words['rail.open'])} && $('railOpenBtn').getAttribute('aria-expanded') === 'true' &&
            $('sidebar').querySelector('[data-lens="classic"]').textContent.trim() === ${JSON.stringify(words['shell.lens.classic'])} && $('appViews').inert`), 'Tasks opens the list with the workbench switch');
          await fx.escape();
          ok(await until(`!$('appViews').inert && document.activeElement === $('railOpenBtn')`), 'Escape returns to Tasks');
          await press(from);
          ok(await w.shown(SCAN) && await until(`document.documentElement.dataset.shellMode === 'classic' && piece?.querySelectorAll('.look-names > span').length === 6`), 'The phone opens the requested thread and full preview in the workbench');
          await fx.setLens('steward');
          await waitForPictures();
        }
        const opener = width === 375 ? '#railOpenBtn' : from;
        await piece(`const b = document.querySelector('${opener}'); b.focus(); return true`); await sleep(100);
        const before = await positions();
        await fx.enter();
        if (width === 375) await press(`#railList li[data-session-id="${ids[SCAN]}"] .steward-board-thread-title`);
        const there = `document.documentElement.hasAttribute('data-beside') && window.state.currentSession?.id === '${ids[SCAN]}'`;
        ok(await until(`${there} && document.querySelectorAll('#messages .look-names > span').length >= 4 && document.querySelectorAll('.look-asked[data-id]').length`), width + ' the thread of one selected request beside the conversation');
        await sleep(400);
        const during = await positions();
        await fx.escape(); await sleep(400);
        const back = await piece(`return [document.activeElement.matches('${opener}'), !document.documentElement.hasAttribute('data-beside'), document.activeElement.id || document.activeElement.className]`), after = await positions();
        // As narrow as a phone the thread covers the conversation: it may lie elsewhere meanwhile, and is back at its place.
        ok(back[0] && back[1] && (width === 375 || before === during) && before === after, width + ' Escape restores the opener and the conversation stays put ' + JSON.stringify([back, before === during || [before, during], before === after || after]));
      }
    }
    await fx.resize(1440, 900); await sleep(750);
    const before = await positions();
    await press(short);
    ok(await until(`document.querySelector('${line(DUTY)} .look-return-line').textContent.includes('3 日') && document.activeElement.matches('.look-asked[data-at="row"]')`), 'Second question stays in the row, focus moves to the group');
    await sleep(750); await press(short);
    ok(await until(`document.querySelector('${line(DUTY)}').classList.contains('past') && document.activeElement.matches('${line(SCAN)} .look-return-name')`), 'After answering, focus goes to the next name');
    ok(before === await positions() && (await w.pending()).length === 2, 'Nothing shifts, only the answered request leaves the queue');
    await sleep(750);
    const chosen = line(HOME) + ' [data-focus="choice1"]', place = await positions();
    await press(chosen);
    ok(await until(`document.querySelector('${chosen}')?.matches('.taken:disabled') && document.querySelector('${line(HOME)}.past .look-return-line')?.textContent.includes('客户合影')`),
      'The selected picture stays marked after delivery');
    ok(await piece(`return document.activeElement.matches('${line(SCAN)} .look-return-name') && !document.querySelector('${line(HOME)} .look-choice:not(:disabled)')`) &&
      place === await positions() && (await w.pending()).length === 1, 'The next name receives focus and the pictures cannot answer again');
    ok(await until(`document.querySelectorAll('.look-return-wait.past .rail-mark[data-mark="done"]').length === 2 &&
      document.querySelector('.look-return-title').textContent.includes('1 needs you, ' +
        (2 + document.querySelectorAll('.look-return-one[data-mark="done"]').length) + ' done')`),
      'Both answered threads count as finished while one decision remains');
    const requestId = await piece(`return document.querySelector('${line(SCAN)}').dataset.id`);
    await fx.request('POST', '/api/permission/decision', { requestId, behavior: 'deny' });
    ok(await until(`document.querySelector('${line(SCAN)}.past .look-return-line')?.textContent === ${JSON.stringify(en['promptQueue.row.settled'])}`)
      && !(await w.pending()).length, 'A decision from elsewhere closes the request without claiming a local reply');

    // The same absence, first as a preview and then confirmed after a scheduled task was missed.
    await fx.setLens('classic');
    await piece(`const real = window.fetch, sessions = ${JSON.stringify([ids[HOME], ids[DUTY], ids[SCAN], ids['产品页翻译']])};
      const pending = ['model', 'pool', 'replan', 'closed'].map((id, i) => ({ id, sessionId: sessions[i], deliverable: false,
        type: ['question', 'pool', 'replan', 'permission'][i], ...(i === 0 ? { choose: 'model' } : {}) }));
      document.hasFocus = () => false;
      window.fetch = async (url, options) => {
        if (String(url).includes('/api/interventions?limit=100')) return Response.json({ ok: true, pending });
        if (!String(url).includes('/api/steward/visit')) return real(url, options);
        const { seen, startedAt } = JSON.parse(options.body), again = startedAt === '2026-12-26T06:02:00Z';
        const to = again ? '2026-12-26T06:04:00Z' : seen ? '2026-12-26T06:02:00Z' : '2026-12-26T06:00:00Z';
        if (seen && !again) pending.push({ ...pending[1], id: 'late-pool' });
        const threads = Array.from({ length: 6 }, (_, i) => ({ sessionId: 's' + i, title: 'Stock ' + i, state: 'dispatching' }));
        threads[0].state = seen ? 'done' : 'running';
        const priority = seen ? { sessionId: sessions[0], title: 'Budget', state: 'needs_you' } : threads[0];
        if (again) threads.unshift({ sessionId: 'n', title: 'Inventory', state: 'dispatching' });
        return Response.json({ ok: true, newVisit: true, visit: { startedAt: to }, archive: { archived: seen ? 1 : 0 },
          pending: pending.map(iv => ({ ...iv, interventionId: iv.id })), threads: [priority],
          away: { from: '2026-12-25T18:00:00Z', to, unread: [], threads, did: [], still: [], upcoming: seen ? 0 : 1,
            tasks: seen ? [{ title: 'Inventory', counts: { missed: 1 } }] : [] } });
      };
      window.restoreVisit = () => { window.fetch = real; delete document.hasFocus; delete window.restoreVisit; }; return true`);
    await fx.setLens('steward');
    ok(await until(`${ready} && document.querySelector('.look-return-links')?.textContent.includes('Scheduled tasks')`), 'The preview links to the upcoming task');
    await piece(`document.dispatchEvent(new Event('visibilitychange')); return true`);
    ok(await until(`document.querySelector('.look-return-wait.past[data-id="closed"]') &&
      document.querySelectorAll('.look-return-wait:not(.past)').length === 3`), 'Only the unavailable permission closes on reconciliation');
    ok(await piece(`return !document.querySelector('[data-return-target="request:closed"]') &&
      document.querySelector('.look-return-more .steward-act.is-primary')?.textContent.includes('Stock 0')`),
      'The preview clears the closed request from details and offers the running thread');
    const confirm = (target, elapsed) => piece(`const details = document.querySelector('.look-return-more'), now = Date.now;
      document.hasFocus = () => true;
      details.open = true; details.querySelector('${target}').focus();
      Date.now = () => now() + ${elapsed};
      try { document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); } finally { Date.now = now; }
      return true`);
    await confirm('summary', 120000);
    ok(await until(`document.activeElement.matches('.look-return-more[open] > summary') &&
      document.querySelector('.steward-away').textContent.includes('Inventory: missed: 1') &&
      !document.querySelector('.look-return-links').textContent.includes('Scheduled tasks')`), 'Archival keeps focus in the open report and replaces the upcoming task with its missed run');
    ok(await piece(`return document.querySelector('.look-return-more .steward-act.is-primary')?.textContent.includes('Budget')`),
      'The open report offers the confirmed waiting thread');
    ok(await piece(`return document.querySelector('.look-return-title').textContent.includes('4 need you') &&
      !!document.querySelector('.look-return-wait:not(.past)[data-id="late-pool"] .look-word') &&
      !!document.querySelector('[data-return-target="request:late-pool"]') &&
      !document.querySelector('[data-return-target="request:closed"]')`), 'The count, waiting rows and details include the new proposal and exclude the unavailable request');
    await confirm('[data-return-target="thread:s5"]', 240000);
    ok(await until(`document.querySelector('[data-return-target="thread:n"]') &&
      document.activeElement.matches('[data-return-target="thread:s5"]')`), 'The focused thread stays in reach beyond the sixth row');
    await piece(`window.restoreVisit(); return true`);
    await fx.evaluate(`import('/js/look.js').then(m => m.applyLook(false))`);
    ok(await until(`!document.querySelector('.look-return, .look-steward-name') && $('stewardHeader').contains($('stewardNewConversation')) && !!$('stewardFeed').querySelector('.steward-msg > .steward-away')`), 'Original controls and report return with the switch off');
    ok(await piece(`return $('stewardFeed').querySelector('.steward-away').textContent.includes('Inventory: missed: 1')`), 'The confirmed task survives a change of appearance');
    ok(!fx.exceptions.length, 'No page error ' + JSON.stringify(fx.exceptions));
  } catch (error) { t.fail('fatal ' + (error.stack || error)); }
  finally { if (w) await w.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
