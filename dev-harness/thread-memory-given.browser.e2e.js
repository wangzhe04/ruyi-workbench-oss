#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// What a thread is given to remember, on the page (4.0): the chip under the box and the list at the top of 过程 → 记忆, in both looks. Real browser, real server.
//   W1 the chip says how many go along for sure; pressing it opens the list.   W2 add one, with the keyboard alone.   W3 the steward gives one: it is there without a reload, with his reason.
//   W4 take it away: struck through, the chip counts down, the keyboard stands on "give it back"; and back again.   W5 what is on the screen is what the server gives the next turn.
//   W6 another thread has its own.   W7 from 375 to 1920 wide nothing sticks out, in both looks, light and dark.   W8 names for the screen reader, no browser errors.
// RUYI_PICTURES=<folder>: writes the pictures for the eye.
const fs = require('fs'), path = require('path');
const { createRunner } = require('./lib/harness'), { openNextLookPage } = require('./lib/next-look-page');
const t = createRunner('THREAD MEMORY GIVEN BROWSER'), { ok } = t, PICTURES = process.env.RUYI_PICTURES || '';

(async () => {
  let fx;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-thread-given-', config: { newLook: true, stewardEnabledV1: true } }); fx = page.fx;
    const read = expression => fx.evaluate(expression), wait = condition => fx.waitForEval(condition, 150), ids = page.ids, sid = ids['独自一条'];
    const note = (id, name, description, more = {}) => fx.request('POST', '/api/memory', { memory: { id, scope: 'project', type: 'lesson', name, description, body: 'x', ...more }, cwd: fx.work });
    for (const row of [['units', '数字一律用千为单位', '季报和表格里的数字都写成千，保留一位小数'], ['short', '首页文字要短', '一屏一个重点'], ['blue', '页面用蓝色', '主色 #1a4fb4']]) { const made = await note(...row); ok(made.json?.ok, 'note ' + row[0] + (made.json?.ok ? '' : JSON.stringify(made.json))); }
    await note('chinese', '一直用中文回答', '不管问的是什么语言', { type: 'preference', core: true });
    const rows = () => read(`[...document.querySelectorAll('#threadMemory .thread-memory-list > li')].map(li => [li.dataset.key, li.className, li.querySelector('small').textContent])`), chip = () => read(`(() => { const node = document.getElementById('threadMemoryChip'); return node.checkVisibility() ? node.textContent.trim() : ''; })()`);
    const say = async (tool, args) => (await fx.request('POST', '/api/steward/act', { act: { kind: 'tool', tool, args } })).json, view = async () => (await fx.request('GET', '/api/session/memory-view?sessionId=' + sid)).json;
    await fx.setLens('classic'); await page.press('独自一条'); await wait(`window.state.currentSession?.id === '${sid}'`);
    ok(await wait(`document.getElementById('threadMemoryChip').textContent.trim() === '记忆 1'`), 'W1 the chip counts what is in every thread: ' + await chip());
    ok(await read(`(() => { const chip = document.getElementById('threadMemoryChip'), rights = document.querySelector('[data-chip="permission"]'), room = document.getElementById('lookPlaceBtn'); return chip.closest('.look-say') && rights.getBoundingClientRect().right <= chip.getBoundingClientRect().left && chip.getBoundingClientRect().right <= room.getBoundingClientRect().left; })()`), 'W1b it stands between the rights and the folder');
    await read(`document.getElementById('threadMemoryChip').click(), true`); ok(await wait(`document.querySelector('#tab-memory').checkVisibility() && document.querySelector('#threadMemory h4')?.textContent === '这条线程用的记忆'`), 'W1c pressing it opens the list');
    ok(JSON.stringify(await rows()) === JSON.stringify([['project:chinese', '', '每条线程都有']]), 'W1d with the one that every thread has: ' + JSON.stringify(await rows()));
    // W2 by keyboard
    await read(`document.querySelector('.thread-memory-plus').focus(), true`); await fx.enter(); ok(await wait(`document.activeElement?.type === 'search' && document.querySelectorAll('.thread-memory-choices button').length === 3`), 'W2 "add one" puts the keyboard into the search, three can be given');
    await fx.cdp.send('Input.insertText', { text: '季报' }); ok(await wait(`document.querySelectorAll('.thread-memory-choices button').length === 1`), 'W2b typing narrows them'); await fx.tab(); await fx.enter();
    ok(await wait(`document.querySelector('[data-key="project:units"] small')?.textContent === '你加的' && document.activeElement?.type === 'search'`), 'W2c given by the keyboard, and the keyboard goes on in the search'); ok(await chip() === '记忆 2', 'W2d the chip counts it: ' + await chip());
    ok(await read(`document.querySelector('#threadMemory [role=status]').textContent`) === '给了这条线程：数字一律用千为单位', 'W2e said to the screen reader'); await fx.escape(); ok(await wait(`!document.querySelector('.thread-memory-add') && document.activeElement?.className.includes('thread-memory-plus')`), 'W2f Escape puts the search away'); ok(await read(`document.querySelector('#tab-memory').checkVisibility()`), 'W2g and leaves the page open');
    // W3 the steward
    const gave = await say('steward_thread_memory_set', { sessionId: sid, give: [{ id: 'short', why: '因为这条线程做首页' }] }); ok(gave?.ok, 'W3 the steward gives one: ' + JSON.stringify(gave).slice(0, 300));
    ok(await wait(`document.querySelector('[data-key="project:short"] small')?.textContent === '管家分的 · 因为这条线程做首页'`) && await chip() === '记忆 3', 'W3b it is there without a reload, with his reason');
    // W4
    await read(`document.querySelector('[data-key="project:short"] button').focus(), true`); await fx.enter();
    ok(await wait(`document.querySelector('[data-key="project:short"].is-off del') && document.activeElement?.textContent === '还是给它'`) && await chip() === '记忆 2', 'W4 taken away: struck through, one less, the keyboard on "give it back"');
    ok((await rows()).find(row => row[0] === 'project:short')[2] === '你说过不给这条线程，管家不会再加', 'W4b and it says that he will not add it again'); const again = await say('steward_thread_memory_set', { sessionId: sid, give: [{ id: 'short' }] });
    ok(JSON.stringify(again).includes('excluded_by_person') && (await view()).count === 2, 'W4c he really cannot: ' + JSON.stringify(again).slice(0, 200));
    const shots = async look => { if (PICTURES) for (const dark of [false, true]) for (const width of [1440, 420]) { await read(`(document.documentElement.dataset.theme = '${dark ? 'dark' : 'light'}', true)`); await fx.resize(width, 900); await read(`(document.getElementById('threadMemoryChip').click(), true)`); await fx.resize(width, 901); fs.writeFileSync(path.join(PICTURES, `${look}-${dark ? 'dark' : 'light'}-${width}.png`), await fx.screenshot()); if (width === 420) { await read(`(document.getElementById('toolPaneClose')?.click(), document.querySelector('.app-shell').classList.remove('tools-open'), true)`); await fx.resize(width, 900); fs.writeFileSync(path.join(PICTURES, `${look}-${dark ? 'dark' : 'light'}-${width}-box.png`), await fx.screenshot()); } } await read(`(document.documentElement.dataset.theme = 'light', true)`); await fx.resize(1280, 800); };
    const widths = async look => { const wrong = []; for (const width of [375, 420, 768, 1024, 1280, 1920]) { await fx.resize(width, 850); await read(`(document.getElementById('threadMemoryChip').click(), true)`); await fx.resize(width, 851);
      const bad = await read(`(() => { const out = [], host = document.getElementById('threadMemory'), edge = host.getBoundingClientRect(); if (!host.checkVisibility()) out.push('not shown'); for (const node of host.querySelectorAll('h4, button, p, small, del, span:not(.sr-only)')) { const box = node.getBoundingClientRect(); if (box.width && !node.matches('.sr-only') && (box.right > innerWidth + 1 || box.right > edge.right + 12 || box.left < edge.left - 12)) out.push(node.className + ' ' + Math.round(box.right)); if (node.matches('button') && box.height < 32) out.push('low ' + node.className); } const heads = [...document.querySelectorAll('#tab-memory .memory-head-actions button')].filter(node => node.checkVisibility()); for (const head of heads) for (const mine of host.querySelectorAll('button')) { const a = head.getBoundingClientRect(), b = mine.getBoundingClientRect(); if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) out.push('covers ' + mine.className); } return out; })()`); if (bad.length) wrong.push(width + ': ' + bad.join(', ')); }
      await read(`(document.querySelector('.app-shell').classList.remove('tools-open'), true)`);
      for (const width of [375, 420, 768, 1280]) { await fx.resize(width, 850); const bad = await read(`(() => { const chip = document.getElementById('threadMemoryChip'); if (!chip.checkVisibility()) return ''; const box = chip.getBoundingClientRect(), row = [...chip.parentNode.children].filter(node => node !== chip && node.checkVisibility({ opacityProperty: true })).flatMap(node => node.id === 'threadChips' ? [...node.querySelectorAll('.steward-chip')].filter(one => one.checkVisibility()) : [node]); return box.right > innerWidth ? 'out' : row.filter(node => { const other = node.getBoundingClientRect(); return other.width && other.left < box.right - 1 && box.left < other.right - 1 && other.top < box.bottom - 1 && box.top < other.bottom - 1; }).map(node => node.id || node.className).join(); })()`); if (bad) wrong.push('chip at ' + width + ' over ' + bad); }
      ok(!wrong.length, 'W7 ' + look + ', 375 to 1920: ' + wrong.join(' | ')); await fx.resize(1280, 800); };
    await shots('next'); await widths('next look');
    await read(`(document.getElementById('threadMemoryChip').click(), true)`); await read(`document.querySelector('[data-key="project:short"] button').click(), true`); ok(await wait(`document.querySelector('[data-key="project:short"] small')?.textContent === '你加的'`) && await chip() === '记忆 3', 'W4d given back: it is the choice of the person now');
    const server = await view(); ok(server.count === 3 && server.rows.map(row => row.scope + ':' + row.id).join() === (await rows()).map(row => row[0]).join(), 'W5 the page shows what the server gives');
    ok(await read(`[...document.querySelectorAll('#threadMemory button')].every(node => (node.getAttribute('aria-label') || node.textContent).trim())`) && await read(`document.getElementById(document.getElementById('threadMemory').getAttribute('aria-labelledby'))?.textContent`) === '这条线程用的记忆', 'W8 every button and the list have a name');
    await page.press('旧事一'); await wait(`window.state.currentSession?.id === '${ids['旧事一']}'`); ok(await wait(`document.getElementById('threadMemoryChip').textContent.trim() === '记忆 1'`), 'W6 another thread has its own: ' + await chip());
    // the classic look
    await fx.request('POST', '/api/config', { newLook: false }); await fx.reload(); await wait(`!!document.querySelector('#railList li[data-session-id="${sid}"] .steward-board-thread-title')`); await page.press('独自一条'); await wait(`window.state.currentSession?.id === '${sid}'`);
    ok(!await read(`document.documentElement.dataset.look === 'next'`) && await wait(`document.getElementById('threadMemoryChip').textContent.trim() === '记忆 3'`), 'C1 the classic look has the chip, too: ' + await chip()); await read(`(document.getElementById('threadMemoryChip').click(), true)`);
    ok(await wait(`document.querySelector('#threadMemory').checkVisibility()`) && (await rows()).length === 3, 'C2 and the list: ' + (await rows()).length); await shots('classic'); await widths('classic look');
    ok(!fx.exceptions.length, 'W8b no browser errors ' + fx.exceptions.slice(0, 3).join(' | '));
  } catch (error) { t.fail('fatal ' + (error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
