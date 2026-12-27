#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面2 in a real browser, beside next-look.browser: the steward in the new look, and windows without room for a right side.
//   E "stop all" when he is in a round of his own, alone or while threads run; he does not begin again by himself; how he is woken
//   R the thread that is shown on his right: news until somebody looks at it
//   G the page of a thread lies over the talk: it has a ground, it can be shut, and beside it "stop all" and the way to the list can be pressed
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { LINES, his, openNextLookPage, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK STEWARD BROWSER');
const { ok } = t;

(async () => {
  let fx = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-next-steward-', config: { newLook: true } });
    fx = page.fx; const { ids, run, line, until, press, steward, state, wait, hit } = page;
    await fx.waitForEval(`document.documentElement.getAttribute('data-look') === 'next' && (${LINES}).length >= 7 || null`, 300);

    /* the steward's own round */
    const foots = () => fx.evaluate(`(() => { const seen = id => { const node = document.getElementById(id); return node && node.checkVisibility({ visibilityProperty: true }) ? node.innerText.trim() : ''; }; return { live: seen('railLiveCount'), stop: seen('railStopAllBtn'), note: seen('stewardBoardNote'), wake: seen('stewardStopBtn') }; })()`);
    const rest = () => wait(async () => { const now = await state(); return !now.inflight && !now.queued; }, 300);   // he has heard what happened before
    const speak = async text => { await fx.evaluate(`document.getElementById('stewardComposerInput').focus(), true`); await fx.cdp.send('Input.insertText', { text }); await fx.enter(); };
    await rest(); await fx.setLens('steward'); await speak('mull');
    const alone = await fx.waitForEval(`document.getElementById('railLiveCount').textContent === ${JSON.stringify(zh['rail.liveSteward'])} && document.getElementById('railStopAllBtn').getClientRects().length || null`, 100);
    await wait(() => his.mulls > 0, 300);   // in the middle of it; the first round after a start prepares itself for some seconds (a stop in that time: unit/steward-stop-early)
    await fx.setLens('classic'); await sleep(300); const there = await foots();
    ok(alone && await steward() && there.live === zh['rail.liveSteward'] && there.stop === zh['rail.stopAll'], `E1 only the steward is at work: the word that stops everything is there, in both views (${JSON.stringify(there)})`);
    await fx.evaluate(`document.getElementById('railStopAllBtn')?.click(), true`);
    const quiet = await wait(async () => !(await steward()), 50); await sleep(300); const after = await foots();
    ok(quiet && after.note === zh['rail.stoppedSteward'] && after.wake === zh['settings.steward.wake'] && !after.stop, `E2 pressed: his round is over, one sentence says so, and the word that wakes him stands there (${JSON.stringify(after)})`);
    await fx.reload(); await fx.waitForEval(`(${LINES}).length >= 7 || null`, 300);
    ok(await fx.waitForEval(`document.getElementById('stewardStopBtn').checkVisibility() || null`, 50), 'E3 also after the page was loaded again');
    await fx.setLens('steward'); await speak('在吗');
    ok(await wait(async () => { const now = await state(); return now.stopped === false && now.lastReply?.trigger === 'user' && !now.inflight; }) && !(await foots()).wake, 'E4 who speaks to him wakes him');
    const enable = async on => { await fx.evaluate(`document.getElementById('cfgStewardEnabled').click(), true`); await wait(async () => (await state()).enabled === on && !(await state()).stopped === on, 100); await sleep(400); };
    await enable(false); const off2 = await foots(); await enable(true);
    ok(!off2.wake && !(await foots()).wake, `E5 switched off in Settings he cannot be woken here, so the word is not there (${JSON.stringify(off2)})`);
    // A round that he began himself is tried again when it is only cut off; and he may be at work while threads are.
    await rest(); await fx.setLens('classic'); his.hangs = true; const before2 = his.mulls;
    await run('检查', '好'); void run('坏掉的', 'hang');
    const both = await wait(async () => his.mulls > before2 && await steward(), 300) && await until('坏掉的', 'run'); await sleep(200);
    await fx.evaluate(`document.getElementById('railStopAllBtn').click(), true`); await until('坏掉的', 'stopped'); await wait(async () => !(await steward()), 50); await sleep(300);
    const told2 = (await foots()).note, tries = his.mulls; await sleep(7000);
    ok(both && told2 === zh['rail.andSteward'].replace('{{text}}', zh['rail.stoppedAll'].replace('{{n}}', '1')) && his.mulls === tries && !(await steward()), `E6 threads and the steward in a round of his own: both stop, both are named, and he does not begin again by himself (${told2}; ${his.mulls - tries} more rounds)`);
    his.hangs = false; await fx.request('POST', '/api/steward/start', {});

    /* the steward's view: a thread that is shown on the right */
    await rest(); await fx.setLens('steward'); await sleep(500);
    const onTheRight = `document.getElementById('stewardDrawer').checkVisibility({ visibilityProperty: true }) && document.getElementById('stewardDrawer').dataset.sessionId`;
    await run('检查', '好');
    const shown = await fx.waitForEval(`${onTheRight} === '${ids['检查']}' && (${LINES}).some(one => one.id === '${ids['检查']}' && one.bold) || null`, 200);
    await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids['检查']}"] .steward-board-thread-title').click(), true`);
    const soon = await fx.waitForEval(`!document.querySelector('#railList li[data-session-id="${ids['检查']}"]').classList.contains('is-need') || null`, 60);   // its talk is there, so it has been seen
    ok(shown && soon, 'R1 the page itself showed the finished thread on the right: it is news until its line is pressed, and then no longer');
    await run('检查', '好'); await sleep(1500);
    ok(!(await line('检查')).bold && !(await line('检查')).kind.includes('done'), `R2 finished while the person has it open on the right: no news (${JSON.stringify(await line('检查'))})`);

    /* ═════ narrow windows ═════ */
    // No room beside the talk: the page of a thread lies over it.
    void run('检查', 'hang'); await until('检查', 'run');
    const ground = `(() => { const node = document.getElementById('stewardDrawer'), colour = getComputedStyle(node).backgroundColor, part = (colour.match(/[\\d.]+/g) || []).map(Number); return !node.hidden && !node.hasAttribute('aria-modal') && part.length && (part.length < 4 || part[3] === 1); })()`;
    for (const [width, height] of [[900, 760], [375, 740]]) {
      await fx.resize(width, height); await sleep(300);
      if (width === 375) { await fx.evaluate(`document.getElementById('railOpenBtn').click(), true`); await sleep(300); }
      await press('翻译'); await sleep(700); const [solid, shut, stop, list] = [await fx.evaluate(ground), await hit('#stewardDrawerCloseBtn'), await hit('#railStopAllBtn'), await hit(width === 375 ? '#railOpenBtn' : `#railList li[data-session-id="${ids['首页']}"] .steward-board-thread-title`)];
      ok(solid && shut === 'yes', `G1 ${width}: the page of a thread has a ground of its own, and a hand can shut it (${solid}, ${shut})`);
      ok(stop === 'yes' && list === 'yes', `G2 ${width}: beside it the word that stops everything and the way to the list can be pressed (${stop}, ${list})`);
      await fx.evaluate(`document.getElementById('stewardDrawerCloseBtn').click(), true`); await sleep(300);
    }
    const word = await fx.evaluate(`(() => { const box = document.getElementById('railStopAllBtn').getBoundingClientRect(); return box.top < 48 && box.right <= innerWidth; })()`);
    await fx.evaluate(`document.getElementById('railStopAllBtn').click(), true`); await until('检查', 'stopped');
    ok(word && await fx.waitForEval(`[...document.querySelectorAll('.toast')].some(node => node.textContent.includes(${JSON.stringify(zh['rail.stoppedAll'].replace('{{n}}', '1'))})) && !document.getElementById('railStopAllBtn').getClientRects().length || null`, 100), 'G3 as narrow as a phone it stands in the top line, and what came of it is said on the page, for the list is away');
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
