#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5「做完了，还没看」on the right of the steward view (public/js/rail-rows.js createFront): what stands there without the person having opened it counts from the
// first time that they touch it. The other half, with two windows, is thread-seen.browser.e2e.js.
//   H a thread that the steward himself puts on the right is not seen until the person touches it; Ctrl, Alt or Tab alone touch nothing
//   I scrolling through it with the wheel is a touch, and so is opening the shut right side in which it stands
//   J nothing pressed on the left: the thread that the page itself shows on the right counts as soon as the person writes to it there
//   K a round that is taken back takes no other one with it: an earlier round that nobody has looked at stays news
//   N in the workbench: what the person writes there is answered in front of them; a round that finished while they were in the steward view is seen when they come back
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { LINES, openNextLookPage } = require('./lib/next-look-page');

const t = createRunner('THREAD SEEN RIGHT BROWSER');
const { ok } = t;

(async () => {
  let fx = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-thread-seen-right-', config: { newLook: true } });
    fx = page.fx; const { ids, run } = page;
    const bold = async () => (await fx.evaluate(LINES)).filter(one => one.bold).map(one => one.name).sort().join();
    const until = async (what, tries = 150) => { for (let i = 0; i < tries; i++) { if (await what()) return true; await sleep(100); } return false; };
    const head = async title => (await fx.request('GET', '/api/sessions/' + ids[title])).json.session, seenAt = async title => (await head(title)).seenTurnSeq;
    const click = selector => fx.evaluate(`document.querySelector(${JSON.stringify(selector)}).click(), true`);
    const listed = async () => { await fx.waitForEval(`Boolean(document.querySelector('#railList li.steward-board-thread'))`, 300); await fx.evaluate(`document.querySelectorAll('#railList .rail-gh-toggle[aria-expanded="false"]').forEach(button => button.click()), true`); };
    // One more round of a thread. news: the line says so and goes on saying so. seen: the round is noted, and the line says it no more.
    const round = async title => { const at = ((await head(title)).turnSeq || 0) + 1; await run(title, '说一句'); await until(async () => (await head(title)).turnSeq === at); return at; };
    const news = async (title, at) => { const said = await until(async () => (await bold()).includes(title)); await sleep(900); return said && await seenAt(title) < at && (await bold()).includes(title); };
    const seen = (title, at) => until(async () => await seenAt(title) === at && !(await bold()).includes(title));
    await fx.setLens('steward'); await listed();

    /* ═════ H put there by the steward ═════ */
    const drawer = `document.getElementById('stewardDrawer')`, onRight = title => fx.evaluate(`${drawer}.dataset.sessionId === '${ids[title]}' && ${drawer}.checkVisibility({ visibilityProperty: true })`);
    const stewardPuts = title => fx.evaluate(`document.activeElement?.blur?.(), document.dispatchEvent(new CustomEvent('steward:focus-thread', { detail: { sessionId: '${ids[title]}', auto: true } })), true`);
    const middle = selector => fx.evaluate(`(() => { const box = document.querySelector('${selector}').getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`);
    const mouse = (type, at, more = {}) => fx.cdp.send('Input.dispatchMouseEvent', { type, ...at, ...more }), real = async selector => { const spot = await middle(selector); await mouse('mousePressed', spot, { button: 'left', clickCount: 1 }); await mouse('mouseReleased', spot, { button: 'left', clickCount: 1 }); };
    await stewardPuts('检查'); await until(() => onRight('检查'));
    let at = await round('检查');
    ok(await news('检查', at), `H1 on the right because the steward put it there: still news (${await bold()})`);
    ok(await fx.evaluate(`${drawer}.contains(document.activeElement)`), 'H1b and the focus stands in it, although nobody put it there');
    for (const [key, keyCode, modifiers] of [['Control', 17, 2], ['Alt', 18, 1], ['c', 67, 2], ['Shift', 16, 8], ['Tab', 9, 0]]) await fx.key(key, { keyCode, modifiers });
    ok(await news('检查', at), `H1c Ctrl, Alt, Ctrl+C, Shift, Tab: whoever goes away with them has not looked at it (${await bold()})`);
    await fx.evaluate(`['pointerdown', 'pointerup'].forEach(kind => document.getElementById('stewardDrawer').dispatchEvent(new PointerEvent(kind, { bubbles: true }))), true`);
    ok(await seen('检查', at), `H2 the person touches it: seen (${await bold()})`);

    /* ═════ I the wheel, and the shut right side ═════ */
    await stewardPuts('翻译'); await until(() => onRight('翻译')); at = await round('翻译');
    ok(await news('翻译', at), `I0 another one that he puts there: news (${await bold()})`);
    await mouse('mouseWheel', await middle('#stewardDrawer'), { deltaX: 0, deltaY: 120 });
    ok(await seen('翻译', at), `I1 scrolled through with the wheel: seen (${await bold()})`);
    await click('#stewardSideToggleBtn'); await until(() => fx.evaluate(`!document.getElementById('stewardSideStrip').hidden`));
    await stewardPuts('首页'); at = await round('首页');
    ok(await news('首页', at) && await fx.evaluate(`document.getElementById('stewardSideStrip').dataset.fresh === '1'`), `I2 the right side is shut, and its strip says that something new stands there: news (${await bold()})`);
    await real('#stewardSideStrip');
    ok(await until(() => onRight('首页')) && await seen('首页', at), `I3 the person opens it there: seen (${await bold()})`);
    // Narrower the right side lies over the talk. The button in the top line opens it, the one in its own bar shuts it.
    await fx.resize(1100, 800); await until(() => fx.evaluate(`document.getElementById('appSideToggleBtn').checkVisibility() && !${drawer}.checkVisibility({ visibilityProperty: true })`));
    await stewardPuts('检查'); at = await round('检查');
    ok(await news('检查', at) && !(await onRight('检查')), `I4 in a narrower window it is out of sight: news (${await bold()})`);
    await real('#appSideToggleBtn');
    ok(await until(() => onRight('检查')) && await seen('检查', at), `I5 the person opens the right side: seen (${await bold()})`);
    await stewardPuts('翻译'); await until(() => onRight('翻译')); at = await round('翻译');
    await real('#stewardSideToggleBtn');
    ok(await until(async () => !(await onRight('翻译'))) && await news('翻译', at), `I6 to shut it is no look at what the steward has put there meanwhile (${await bold()})`);
    await fx.resize(1280, 800);

    /* ═════ J the page's own choice ═════ */
    await fx.reload(); await listed();
    const there = await fx.waitForEval(`${drawer}.checkVisibility({ visibilityProperty: true }) && document.getElementById('stewardDrawerInput').checkVisibility() && ${drawer}.dataset.sessionId || null`, 200), own = Object.keys(ids).find(title => ids[title] === there);
    at = await round(own);
    ok(await onRight(own) && await news(own, at), `J1 after a reload the page shows ${own} on the right, and nobody has pressed anything: not seen`);
    await real('#stewardDrawerInput'); await fx.cdp.send('Input.insertText', { text: 'late' }); await fx.enter();
    ok(await until(async () => (await head(own)).turnSeq === at + 1), 'J2 the person writes to it there');
    ok(await seen(own, at + 1) && await onRight(own), `J3 and it has answered: seen (${await seenAt(own)}/${(await head(own)).turnSeq}, ${await bold()})`);

    /* ═════ K taken back ═════ */
    const back = turnSeq => fx.request('POST', '/api/session/rewind', { sessionId: ids['坏掉的'], targetTurnSeq: turnSeq, rollbackFiles: false });
    const first = await round('坏掉的'), second = await round('坏掉的');
    ok(await news('坏掉的', first), `K1 two rounds behind one's back (${await seenAt('坏掉的')}/${(await head('坏掉的')).turnSeq})`);
    ok((await back(second)).json?.ok === true, 'K2 the second one is taken back'); await sleep(1200);
    ok(await news('坏掉的', first), `K3 the first one is still there and nobody has looked at it: news (${await bold()})`);
    ok((await back(first)).json?.ok === true && await until(async () => !(await bold()).includes('坏掉的')), `K4 the first one is taken back, too: no news any more (${await bold()})`);
    /* ═════ N the workbench ═════ */
    await fx.setLens('classic'); await listed(); await page.press('首页'); await until(() => fx.evaluate(`window.state.currentSession?.id === '${ids['首页']}'`));
    at = (await head('首页')).turnSeq + 1;
    await fx.evaluate(`document.getElementById('promptInput').focus(), true`); await fx.cdp.send('Input.insertText', { text: '说一句' }); await fx.evaluate(`document.getElementById('sendBtn').click(), true`);
    ok(await until(async () => (await head('首页')).turnSeq === at) && await seen('首页', at), `N1 written and answered in the workbench: seen (${await seenAt('首页')}/${at}, ${await bold()})`);
    await fx.setLens('steward'); await listed(); await stewardPuts('翻译'); await until(() => onRight('翻译')); at = await round('首页');
    ok(await news('首页', at), `N2 finished while the person is in the steward view: news (${await bold()})`);
    await fx.setLens('classic');
    ok(await seen('首页', at) && await fx.evaluate(`window.state.currentSession.turnSeq === ${at}`), `N3 back in the workbench, where it stands: seen (${await seenAt('首页')}/${at}, ${await bold()})`);
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
