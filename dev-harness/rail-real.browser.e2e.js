#!/usr/bin/env node
'use strict';
// The list on the left and what really goes on in the service (4.0): here no state is put into the page, rounds run in the service, started by another window.
//   1 delete several: one of them begins to run while the page still asks "are you sure": it stays, and is named
//   2 delete in the menu of a line that looks at rest and has just begun to run: it stays; once the page shows it running, delete means it
//   2b several are deleted: one with words that were not sent and one with an answer that nobody has looked at stay, and a window names them all
//   3 a wide window: what was put away stands in the list, and the conversation beside it can be used all the while
//   4 another window puts one back and another one away: the same number, and the page shows the right one
//   5 a running thread is moved and taken back at once: nothing of it comes back when its round ends
//   6 everything is put away: one still gets there, and back
//   7 the old look in the middle of a search, and back: it has its own list, with what was put away in it
// (The moments in the service itself: rail-races.e2e.js.)
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { startFakeProvider, textFrames } = require('./lib/fake-openai-provider');
const { idOf, seed, taskId } = require('./lib/rail-world');

const t = createRunner('RAIL REAL BROWSER'), { ok } = t;
(async () => {
  let fx = null, fake = null; const free = new Set();
  try {
    // A message "HOLD x" is answered when x is let go.
    fake = await startFakeProvider({ async handler(request) { const held = /HOLD (\w+)/.exec(JSON.stringify(request.messages.at(-1)?.content || ''))?.[1]; if (held && request.messages.length) while (!free.has(held)) await sleep(40); return textFrames('finished'); } });
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-rail-real-', width: 1440, height: 900, beforeServe: one => seed(one, { old: 0 }), config: { theme: 'light', newLook: true, threadIndexRecent: 60, providers: [{ id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: fake.url, apiKey: 'browser-fixture-auth-only', model: 'fake-model', models: [{ id: 'fake-model', label: 'fake-model' }] }] } });
    await fx.setLens('classic');
    const tools = `const $$ = s => [...document.querySelectorAll(s)], $ = id => document.getElementById(id), rail = $('railList'), txt = n => (n?.textContent || '').replace(/\\s+/g, ' ').trim(), lines = () => [...rail.querySelectorAll('li.steward-board-thread[data-session-id]')], line = id => rail.querySelector('li[data-session-id="' + id + '"]'), toasts = () => $$('.toast').map(txt).join(' | '),
      choose = id => line(id).querySelector('.steward-board-thread-title').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })), bar = what => document.querySelector('.rail-picks [data-pick="' + what + '"]');`;
    const ev = body => fx.evaluate(`(() => { ${tools} ${body} })()`), until = (expr, tries = 300) => fx.waitForEval(`(() => { ${tools} return (${expr}) || null; })()`, tries);
    const ask = (...all) => fx.request(...all), there = async id => (await ask('GET', '/api/sessions/' + id)).json?.session || null, put = (ids, archived = true) => ask('POST', '/api/session/archive', { sessionIds: ids, archived });
    // A round that another window begins, and goes on until free.add(mark).
    const round = async (id, mark) => { const done = ask('POST', '/api/chat/stream', { sessionId: id, message: 'HOLD ' + mark }, 120000); for (let n = 0; n < 200; n += 1) { const row = (await ask('GET', '/api/missions?sessionIds=' + id)).json?.missions?.[0]; if (row?.activeTurn === true) return { done }; await sleep(50); } throw new Error('the round did not begin: ' + id); };
    await until(`lines().length > 15`);
    const [A, B, C, D, X, Y, A2] = [10, 9, 16, 14, 22, 23, 24].map(idOf);

    /* ── 1 ── */
    await ev(`choose('${A}'); choose('${B}'); bar('delete').click(); return 1`); await until(`document.querySelector('.confirm-panel [data-confirm="ok"]')`);
    ok(await ev(`const all = $$('.confirm-panel .confirm-list li').map(txt).sort(); return all.length === 2 && all.includes('发版说明') && all.includes('提成计算表')`), '1 the question names them ' + await ev(`return txt(document.querySelector('.confirm-panel'))`));
    await round(B, 'one'); await ev(`document.querySelector('.confirm-panel [data-confirm="ok"]').click(); return 1`);
    ok(Boolean(await until(`!line('${A}') && line('${B}') && toasts().includes('已删除 1 条') && /没有动：提成计算表/.test(toasts())`)), '1 the one at rest is gone, the one that runs is there and is named ' + await ev(`return toasts()`));
    ok(!await there(A) && Boolean(await there(B)), '1 for the service, too'); free.add('one');
    for (let n = 0; n < 200 && !(await there(B)).messages.some(one => one.content === 'finished'); n += 1) await sleep(50); ok((await there(B)).messages.some(one => one.content === 'finished'), '1 its round came to its end');

    /* ── 2 ── the page does not hear of the round: its requests for the list hang */
    await ev(`window.confirm = () => true; const real = window.fetch; window.__real = real; window.fetch = (input, init) => (/\\/api\\/missions(\\?|$)/.test(String(input?.url || input)) && window.__hang ? new Promise(() => {}) : real(input, init)); window.__hang = true; return 1`);
    const press = id => ev(`line('${id}').querySelector('.steward-board-more').click(); line('${id}').querySelector('[data-session-action="delete"]').click(); return 1`); await round(C, 'two');
    await press(C); ok(Boolean(await until(`toasts().includes('还要删就再删一次')`)) && Boolean(await there(C)), '2 it has begun meanwhile: it is not deleted, and the page says why ' + await ev(`return toasts()`));
    await ev(`window.__hang = false; window.fetch = window.__real; document.body.click(); return 1`); await fx.reload(); await ev(`window.confirm = () => true; return 1`); ok(Boolean(await until(`txt(line('${C}')?.querySelector('.rail-word')).startsWith('运行')`)), '2 now the page shows that it runs ' + await ev(`return txt(line('${C}'))`));
    await press(C); ok(Boolean(await until(`!line('${C}')`)) && !await there(C), '2 and delete means it'); free.add('two');

    /* ── 2b ── */
    const [U, V, W] = [17, 20, 21].map(idOf), head = JSON.parse(fs.readFileSync(path.join(fx.home, 'sessions', V + '.json'), 'utf8')); ok((await ask('POST', '/api/chat/stream', { sessionId: V, message: 'hello' }, 60000)).status === 200 && head.turnSeq === 2, '2b another window has asked something there, and nobody has read the answer');
    await ev(`line('${U}').querySelector('.steward-board-thread-title').click(); return 1`); await until(`$('sessionTitle').textContent.includes(${JSON.stringify('库存盘点核对')})`); await ev(`const box = $('promptInput'); box.value = 'not sent yet'; box.dispatchEvent(new Event('input', { bubbles: true })); return 1`); await sleep(700);
    await until(`line('${V}') && txt(line('${V}').querySelector('.rail-word')).startsWith('做完了')`); await ev(`choose('${U}'); choose('${V}'); choose('${W}'); bar('delete').click(); return 1`); ok(Boolean(await until(`txt(document.querySelector('.confirm-panel .confirm-body')).includes('2 条')`)), '2b what was not sent is not even asked about ' + await ev(`return txt(document.querySelector('.confirm-panel'))`));
    await ev(`document.querySelector('.confirm-panel [data-confirm="ok"]').click(); return 1`); ok(Boolean(await until(`!line('${W}') && line('${U}') && line('${V}') && /已删除 1 条；1 条还有没发出的话，没有删：库存盘点核对；1 条的结果你还没看，没有删：/.test(toasts())`)), '2b each that stayed is named, with the reason ' + await ev(`return toasts()`));
    ok(!await there(W) && Boolean(await there(U)) && Boolean(await there(V)), '2b for the service, too'); await ev(`if (document.querySelector('.rail-picks')) bar('end').click(); const box = $('promptInput'); box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return 1`);

    /* ── 3 ── */
    await put([X]); await until(`!$('railArchivedBtn').hidden && !line('${X}')`); await ev(`$('railArchivedBtn').click(); return 1`);
    ok(Boolean(await until(`line('${X}') && lines().length === 1`)), '3 what was put away stands in the list'); ok(await ev(`return !$('appViews').inert && !document.querySelector('.app-frame.rail-open')`), '3 the conversation beside it is not shut off');
    await ev(`$('promptInput').focus(); return 1`); ok(await ev(`return document.activeElement === $('promptInput')`), '3 one can write there');

    /* ── 4 ── */
    await put([Y]); await put([X], false); ok(Boolean(await until(`line('${Y}') && !line('${X}') && txt($('railArchivedBtn')) === '已归档 1'`)), '4 another one is there now, and their number is the same ' + await ev(`return [lines().map(li => li.dataset.sessionId), txt($('railArchivedBtn'))].join()`));
    ok(Boolean(await ev(`const back = document.querySelector('[data-group="away"] .rail-day button'); back?.click(); return Boolean(back)`)) && Boolean(await until(`line('${X}') && !line('${Y}')`)), '4 and the way back');

    /* ── 5 ── */
    await round(D, 'five'); await until(`txt(line('${D}')?.querySelector('.rail-word')).startsWith('运行')`); await ev(`choose('${D}'); choose('${A2}'); bar('archive').click(); return 1`); ok(Boolean(await until(`line('${D}') && !line('${A2}') && toasts().includes('已归档 1 条；1 条在运行或等你，没有动：差旅标准问答')`)), '5 put away while it runs: it stays, and the service says why ' + await ev(`return toasts()`));
    await ev(`if (document.querySelector('.rail-picks')) bar('end').click(); choose('${D}'); bar('move').click(); return 1`); await until(`document.querySelector('.rail-tasks-menu')`);
    await ev(`$$('.rail-tasks-menu .look-item').find(one => txt(one) === '三季度销售').click(); return 1`); await until(`$$('.toast').find(one => txt(one).includes('移到「三季度销售」'))`); ok((await there(D)).missionId === taskId('三季度销售'), '5 moved while it runs');
    await ev(`$$('.toast').find(one => txt(one).includes('移到「三季度销售」')).querySelector('button').click(); return 1`); ok(Boolean(await until(`toasts().includes('已移回 1 条')`)), '5 taken back, and that is said'); free.add('five');
    for (let n = 0; n < 200 && !(await there(D)).messages.some(one => one.content === 'finished'); n += 1) await sleep(50); await sleep(700); ok((await there(D)).missionId === D, '5 and it stays so after its round ' + (await there(D)).missionId);

    /* ── 6 ── */
    ok(await fx.evaluate(`import('/js/steward-chips.js').then(chips => chips.rerenderAllQuickSwitchChips())`) < 6, 'a line has no switches of its own here: none are shown');
    const all = (await ask('GET', '/api/missions?limit=200')).json.missions.map(row => row.sessionId); await until(`lines().length > 10`); await put(all);
    ok(Boolean(await until(`lines().length === 0 && txt($('railArchivedBtn')) === '已归档 ${all.length}'`)), '6 the list is empty ' + await ev(`return [lines().length, txt($('railArchivedBtn'))].join()`)); await ev(`$('railArchivedBtn').click(); return 1`);
    ok(Boolean(await until(`lines().length === ${all.length} && document.querySelector('[data-group="away"] .rail-day button')`)), '6 and one still gets to them ' + await ev(`return lines().length`));
    await ev(`choose('${X}'); bar('back').click(); return 1`); ok(Boolean(await until(`!line('${X}')`)), '6 one is put back'); await ev(`document.querySelector('[data-group="away"] .rail-day button').click(); return 1`); ok(Boolean(await until(`line('${X}') && lines().length === 1`)), '6 and stands in the list again');

    /* ── 7 ── */
    const look = next => fx.evaluate(`import('/js/look.js').then(look => look.applyLook(${next})).then(() => true)`), type = text => ev(`const box = $('sessionSearch'); box.value = ${JSON.stringify(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    await type('报价'); await until(`lines().length > 1 && rail.querySelector('[data-group="searchWords"]')`); await look(false);
    ok(Boolean(await until(`!document.querySelector('.look-rail') && rail.querySelector('[data-group="searchWords"]') && lines().length > 1 && !rail.querySelector('.rail-tick, .rail-mark')`)), '7 the old look goes on with the search in its own way'); await type('');
    ok(Boolean(await until(`rail.querySelector('.rail-gh-toggle') && !document.querySelector('.rail-picks')`)) && (await ask('GET', '/api/missions?limit=200')).json.missions.length === all.length, '7 and has its own list');
    await look(true); ok(Boolean(await until(`document.querySelector('.look-rail') && lines().length === 1 && line('${X}')?.querySelector('.rail-tick')`)), '7 back: as before ' + await ev(`return lines().length`));
    ok(!fx.exceptions.length, 'the page raised no error ' + JSON.stringify(fx.exceptions.slice(0, 2))); ok(!fake.errors.length, 'nor did the model');
  } catch (error) { t.fail('fatal ' + (error.stack || error)); }
  finally { for (const mark of ['one', 'two', 'five']) free.add(mark); if (fx) await fx.close(); if (fake) await fake.close(); }
  t.done({ exit: true });
})();
