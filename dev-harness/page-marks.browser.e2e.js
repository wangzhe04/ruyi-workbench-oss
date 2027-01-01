#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0: the new look stuttered at every step. What keeps it from coming back, in a real browser and counted, not timed:
//   A the marks of js/page-marks.js say what the :has() rules said before: each follows the part it speaks of, before the next picture is drawn
//   B a small change styles a few elements again and not the whole page (the rules themselves: css-whole-page.static)
//   C opening another thread asks for the list on the left once, not twice
//   D the steward at rest: between two blinks nothing moves, so nothing is styled again
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { openNextLookPage } = require('./lib/next-look-page');

const t = createRunner('PAGE MARKS BROWSER');
const { ok } = t;
const said = value => JSON.stringify(value).slice(0, 600);

(async () => {
  let fx = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-page-marks-', config: { newLook: true } });
    fx = page.fx; const { ids, press } = page;
    await fx.setLens('classic'); await press('独自一条'); await fx.waitForEval(`document.querySelector('#messages .md') && window.state.currentSession?.id === '${ids['独自一条']}' || null`, 200); await sleep(1500);

    /* ═════ A ═════ */
    const marks = await fx.evaluate(`(async () => {
      const { MARKS } = await import('/js/page-marks.js'), next = () => new Promise(go => queueMicrotask(() => queueMicrotask(go))), out = { rows: MARKS.length, atFirst: [], wrong: [], seen: [] };
      const check = when => { for (const [wearer, mark, at, holds] of MARKS) { const has = document.querySelector(wearer).classList.contains(mark), is = Boolean(holds(document.querySelector(at))); if (has !== is) out.wrong.push(when + ': ' + wearer + ' ' + mark); if (is && !out.seen.includes(mark)) out.seen.push(mark); } };
      check('at first');
      const flips = [['.app-shell', 'rp-wide'], ['.app-shell', 'right-resizing'], ['.app-shell', 'tools-collapsed'], ['.app-shell', 'tools-open'], ['.app-frame', 'side-open'], ['#startNoticeBar', 'hidden']];
      for (const [selector, name] of flips) { const node = document.querySelector(selector); for (let i = 0; i < 2; i++) { node.classList.toggle(name); await next(); check(selector + ' ' + name + ' ' + (i ? 'back' : 'changed')); } }
      const side = document.querySelector('.steward-side'), was = [side.hidden, side.dataset.collapsed];
      for (const [hidden, strip] of [[false, '0'], [false, '1'], [true, '1'], [false, '0']]) { side.hidden = hidden; side.dataset.collapsed = strip; await next(); check('side ' + hidden + strip); }
      side.hidden = was[0]; if (was[1] === undefined) delete side.dataset.collapsed; else side.dataset.collapsed = was[1]; await next(); check('side as it was');
      return out;
    })()`);
    ok(marks.rows >= 10 && !marks.wrong.length, `A1 every mark says what its part says, at first and after each change, in the same moment (${marks.rows} marks) ${said(marks.wrong)}`);
    await fx.evaluate(`document.getElementById('openSettingsBtn').click(), true`); const here = await fx.waitForEval(`document.querySelector('#openSettingsBtn.is-here') && document.querySelector('#settingsModal.has-look') ? 1 : null`, 200);
    await fx.escape(); const gone = await fx.waitForEval(`document.getElementById('settingsModal').classList.contains('hidden') && !document.querySelector('.is-here, .has-look') ? 1 : null`, 200);
    ok(here && gone && ['has-wide', 'is-resizing', 'has-tools', 'has-tools-open', 'has-side-open', 'has-side', 'has-side-strip', 'has-notice'].every(mark => marks.seen.includes(mark)), `A2 each of them was there once; the settings mark their word while they are open (${here}, ${gone}, ${marks.seen})`);
    const above = await fx.evaluate(`(async () => {
      const { markAbove } = await import('/js/page-marks.js'), make = name => Object.assign(document.createElement('div'), { className: name }), next = () => new Promise(go => setTimeout(go, 0));
      const outer = make('t-outer'), a = make('t-place'), b = make('t-place'), one = make('t-panel'), two = make('t-panel'), out = [], look = () => out.push([outer, a, b].map(node => Number(node.classList.contains('has-t'))).join(''));
      outer.append(a, b); a.append(one); b.append(two); document.body.append(outer); for (const node of [one, two]) markAbove(node, 'has-t', '.t-outer, .t-place', '.t-panel');
      look(); a.replaceChildren(); await next(); look(); b.append(make('t-other')); await next(); look(); two.remove(); await next(); look(); outer.remove(); return out;
    })()`);
    ok(above.join() === '111,101,101,000', `A3 what stands above an editor wears its mark until the last one inside has gone (${above})`);
    // Three marks are set by the scripts that own the state. A thread that runs: the word that stops all of them stands in the head. A page of the steward is open. He is switched off.
    void page.run('首页', 'hang').catch(() => {}); const stops = await fx.waitForEval(`!document.getElementById('railStopAllBtn').hidden && document.querySelector('.app-frame.has-stop') ? 1 : null`, 300);
    await fx.evaluate(`document.getElementById('railStopAllBtn').click(), true`); await page.until('首页', 'stopped'); const quiet = await fx.waitForEval(`document.getElementById('railStopAllBtn').hidden && !document.querySelector('.has-stop') ? 1 : null`, 300);
    await fx.setLens('steward'); await sleep(800); await fx.evaluate(`document.getElementById('lookHis-memory').click(), true`); const his = await fx.waitForEval(`!document.getElementById('lookHis').hidden && document.querySelector('.app-body.has-his') ? 1 : null`, 100);
    await fx.evaluate(`document.getElementById('lookHisShutBtn').click(), true`); const shut = await fx.waitForEval(`document.getElementById('lookHis').hidden && !document.querySelector('.has-his') ? 1 : null`, 100);
    const off = await fx.evaluate(`document.getElementById('stewardStopBtn').classList.contains('is-off') === !document.getElementById('cfgStewardEnabled').checked`); await fx.setLens('classic'); await sleep(800);
    ok(stops && quiet && his && shut && off, `A4 the marks set by their owners come and go with what they speak of (${[stops, quiet, his, shut, off]})`);

    // In a narrow window the top line is hidden while the right side is open. Whoever shuts that side has the keyboard back in the top line, on the word that opened the list.
    await fx.resize(700, 800); const keyboard = [];
    for (const shutIt of [() => fx.evaluate(`document.getElementById('lookShutBtn').click(), true`), () => fx.escape()]) {
      await fx.evaluate(`(() => { const word = document.getElementById('railOpenBtn'); word.focus(); word.click(); const used = document.getElementById('railUsedBtn'); used.focus(); used.click(); return true; })()`);
      const there = await fx.waitForEval(`document.querySelector('.app-shell.tools-open') && getComputedStyle(document.getElementById('railOpenBtn')).visibility === 'hidden' ? 1 : null`, 100); await sleep(400);
      await shutIt(); await sleep(400); keyboard.push(there, await fx.evaluate(`document.querySelector('.app-shell.tools-open') ? 'still open' : document.activeElement?.id || document.activeElement?.tagName`));
    }
    await fx.resize(1280, 800);
    ok(keyboard.join() === '1,railOpenBtn,1,railOpenBtn', `A5 700 px: the right side is shut with its word and with Escape, and the keyboard is back on the word that opens the list (${keyboard})`);

    /* ═════ B ═════ */
    // Does something, lets the page draw, and says how many elements were styled again for it.
    const pieces = []; fx.cdp.on('Tracing.dataCollected', got => pieces.push(...got.value));
    const styled = async what => {
      pieces.length = 0; await fx.cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline'] } });
      const there = await fx.evaluate(`(() => { document.body.offsetWidth; performance.mark('from'); const found = (${what})(); document.body.offsetWidth; performance.mark('to'); return Boolean(found); })()`);
      const over = new Promise(go => fx.cdp.on('Tracing.tracingComplete', go)); await fx.cdp.send('Tracing.end'); await over;
      const at = name => pieces.find(one => one.name === name && /user_timing|blink/.test(one.cat || '')), marksAt = [at('from'), at('to')];
      const all = pieces.filter(one => one.name === 'UpdateLayoutTree' && Number.isFinite(one.args?.elementCount) && (!marksAt[0] || !marksAt[1] || (one.ts >= marksAt[0].ts && one.ts <= marksAt[1].ts)));
      return there ? Math.max(0, ...all.map(one => one.args.elementCount)) : -1;
    };
    const put = (selector, tag, name) => `() => { const host = [...document.querySelectorAll('${selector}')].filter(node => node.getClientRects().length).at(-1); if (!host) return false; host.append(Object.assign(document.createElement('${tag}'), { className: '${name}', textContent: 'a' })); return true; }`;
    const changes = {
      classic: { 'a word in the head': put('.topbar.thread-head', 'span', 'x'), 'a button in the head': put('.topbar.thread-head', 'button', 'x'), 'a paragraph in the answer': put('#messages .md', 'p', ''), 'a button in the answer': put('#messages .md', 'button', 'x'), 'a button at the box': put('.composer-box', 'button', 'x'), 'a line in the list': put('#railList ul', 'li', 'steward-board-thread'), 'something in the page': put('body', 'div', 'modal-backdrop hidden'), 'a word on a line': put('#railList .steward-board-thread-head', 'span', 'rail-mark') },
      steward: { 'a button on his page': put('#stewardShell', 'button', 'x'), 'a message': put('#stewardFeed', 'div', 'steward-msg'), 'a line in the list': put('#railList ul', 'li', 'steward-board-thread'), 'something in the page': put('body', 'div', 'x') },
    };
    for (const [lens, these] of Object.entries(changes)) {
      await fx.setLens(lens); await sleep(1500); const all = await fx.evaluate(`document.querySelectorAll('*').length`), got = {};
      for (const [name, what] of Object.entries(these)) got[name] = await styled(what);
      ok(Object.values(got).every(n => n >= 0 && n <= all / 10) && Object.values(got).some(n => n > 0), `B ${lens}: a small change styles less than a tenth of the ${all} elements again (${said(got)})`);
    }

    /* ═════ C ═════ */
    await fx.reload(); await fx.setLens('classic'); await fx.waitForEval(`document.querySelectorAll('#railList li[data-session-id]').length >= 7 || null`, 300); await sleep(1500);
    const asked = []; fx.cdp.on('Network.requestWillBeSent', got => { const url = new URL(got.request.url); if (['/api/missions', '/api/events/stream'].includes(url.pathname)) asked.push(url.pathname.split('/').at(-1)); }); await fx.cdp.send('Network.enable');
    for (const title of ['翻译', '检查']) {
      asked.length = 0; await press(title); await fx.waitForEval(`window.state.currentSession?.id === '${ids[title]}' || null`, 200);
      for (let i = 0; i < 60 && !asked.includes('missions'); i++) await sleep(100); await sleep(1200);
      ok(asked.filter(name => name === 'missions').length === 1 && asked.indexOf('stream') >= 0 && asked.indexOf('stream') < asked.indexOf('missions'), `C 「${title}」 opened: the list is asked for once, after the server knows where one is (${asked})`);
    }

    // The event stream does not come back after a switch (32 clients, a proxy): no receipt, so the list is asked for when that is known, and only once.
    await fx.cdp.send('Network.setBlockedURLs', { urls: ['*/api/events/stream*'] }); asked.length = 0; await press('翻译'); await fx.waitForEval(`window.state.currentSession?.id === '${ids['翻译']}' || null`, 200);
    for (let i = 0; i < 60 && !asked.includes('missions'); i++) await sleep(100); await sleep(1200); const alone = [...asked];
    await fx.cdp.send('Network.setBlockedURLs', { urls: [] }); asked.length = 0; for (let i = 0; i < 100 && !asked.includes('missions'); i++) await sleep(100);
    ok(alone.filter(name => name === 'missions').length === 1 && asked[0] === 'stream' && asked.includes('missions'), `C2 no stream after the switch: the list is asked for all the same, once, and again when the stream is back (${alone} | ${asked})`);

    /* ═════ D ═════ */
    await fx.setLens('steward'); await sleep(2500);
    const rest = await fx.evaluate(`(() => { const all = document.getAnimations().filter(one => one.playState !== 'finished'), his = all.filter(one => one.effect.target?.closest?.('.steward-avatar')); return { state: document.querySelector('.steward-avatar[data-state]')?.dataset.state, endless: all.filter(one => one.effect.getTiming().iterations === Infinity).map(one => one.animationName || one.constructor.name), his: his.map(one => one.animationName) }; })()`);
    ok(rest.state === 'idle' && !rest.endless.length && rest.his.includes('sa-blink'), `D1 nothing moves without end; the next blink is planned (${said(rest)})`);
    // One blink is played to its end by hand: it is planned again for one round later, with the same rest before it.
    const later = await fx.evaluate(`(async () => { const eye = [...document.querySelectorAll('.steward-avatar .sa-eye')].find(node => node.getAnimations().length), blink = eye.getAnimations()[0], end = blink.effect.getComputedTiming().endTime; blink.currentTime = end - 30; for (let i = 0; i < 100 && blink.currentTime > 0; i++) await new Promise(go => setTimeout(go, 20)); return { state: blink.playState, left: Math.round((end - blink.currentTime) / 100) / 10 }; })()`);
    ok(later.state === 'running' && later.left > 9 && later.left <= 9.6, `D2 after a blink the next one ends 9.6 seconds later (${said(later)})`);
    // The page is held over a whole blink (a tab that is away does the same): start and end are told together, and the next blink comes all the same, one round after this one.
    const held = await fx.evaluate(`(async () => { const { showStewardFigure } = await import('/js/steward-avatar.js'), host = Object.assign(document.createElement('div'), { className: 'steward-avatar', style: 'position:fixed;top:0;left:0;z-index:9999' }), frame = () => new Promise(go => requestAnimationFrame(() => requestAnimationFrame(go)));
      document.body.append(host); showStewardFigure(host, 'idle'); await frame(); const eye = host.querySelector('.sa-eye'), blink = eye.getAnimations()[0], told = []; await blink.ready; for (const name of ['animationstart', 'animationend']) host.addEventListener(name, event => { if (event.target === eye) told.push([name, performance.now()]); });
      blink.currentTime = blink.effect.getComputedTiming().delay - 60; for (const until = performance.now() + 700; performance.now() < until;); await new Promise(go => setTimeout(go, 300)); const now = eye.getAnimations()[0], end = now?.effect.getComputedTiming().endTime;
      const out = { told: told.slice(0, 2).map(one => one[0]), together: told.length > 1 && told[1][1] - told[0][1] < 50, state: now?.playState, left: now && Math.round((end - now.currentTime) / 100) / 10 }; host.remove(); return out; })()`);
    ok(held.together && held.state === 'running' && held.left > 8 && held.left <= 9.6, `D3 a blink that nobody saw does not end the blinking (${said(held)})`);
    ok(!fx.exceptions.length, `E no script has failed ${said(fx.exceptions)}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); } finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
