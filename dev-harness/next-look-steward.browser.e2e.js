#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面2 in a real browser, beside next-look.browser: the steward in the new look, and windows without room for a right side.
//   E "stop all" when he is in a round of his own, alone or while threads run; he does not begin again by himself; how he is woken
//   R the thread that is shown on his right: news until somebody looks at it
//   G the page of a thread lies over the talk: it has a ground, it can be shut, and beside it "stop all" and the way to the list can be pressed
//   M "@" in his box: every thread, the words behind it, what Enter takes and what it sends. N new words below the place somebody comes back to
const path = require('path');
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
    /* the steward's page at full width: the thread beside him, and "@" in his box */
    await fx.resize(1440, 900); await fx.setLens('steward'); await sleep(500);
    await press('检查'); await sleep(900);
    const side = await fx.evaluate(`(() => { const d = document.getElementById('stewardDrawer'), seen = node => node && node.checkVisibility({ visibilityProperty: true });
      const tab = document.getElementById('stewardPageTabArtifacts'), chips = document.getElementById('stewardDrawerChips');
      return { head: document.getElementById('stewardDrawerHead')?.innerText || d.innerText.slice(0, 200), tab: tab.textContent, chips: chips.innerText,
        row: document.querySelector('#railList li[data-session-id="${ids['检查']}"] .rail-word')?.dataset.word || '', spoken: document.querySelector('#railList li[data-session-id="${ids['检查']}"] .steward-board-thread-title')?.getAttribute('aria-label') || '', engine: seen(chips.querySelector('[data-chip="engine"]')) }; })()`);
    ok(side.tab === zh['look.side.result'] && side.row === 'stopped' && side.spoken.includes(zh['rail.word.stopped']) && side.head.includes(zh['rail.word.stopped']) && !side.head.includes('已停工'), `S1 the thread beside him says the same words as the list and the workbench (${JSON.stringify(side)})`);
    ok(!side.engine && !/Chat Completions|引擎/.test(side.chips) && side.chips.includes('Fake'), `S2 model and service in one line, as under the box of the workbench (${JSON.stringify(side.chips)})`);
    await fx.evaluate(`document.getElementById('stewardDrawerCloseBtn').click(), true`); await sleep(300);
    for (let i = 1; i <= 12; i++) await fx.request('POST', '/api/sessions', { title: '材料 ' + String(i).padStart(2, '0'), cwd: path.join(fx.work, i === 12 ? '财务' : '翻译') });
    await fx.request('POST', '/api/sessions', { cwd: fx.work });
    const box = () => fx.evaluate(`(() => { const picker = document.getElementById('stewardTargetPicker'), input = document.getElementById('stewardComposerInput'), rows = [...picker.querySelectorAll('.steward-target-option')];
      const on = picker.querySelector('[aria-selected="true"]');
      return { open: !picker.hidden && picker.checkVisibility(), n: rows.length, low: Math.min(...rows.map(row => row.getBoundingClientRect().height)), cut: rows.filter(row => [...row.children].some(part => part.scrollHeight > row.clientHeight)).length,
        scrolls: picker.scrollHeight > picker.clientHeight, names: rows.map(row => row.querySelector('.steward-target-name')?.textContent), folders: rows.map(row => row.querySelector('.steward-target-folder')?.textContent || ''),
        on: on?.textContent || '', heard: Boolean(on?.id) && input.getAttribute('aria-activedescendant') === on.id, value: input.value }; })()`);
    const type = async text => { await fx.cdp.send('Input.insertText', { text }); await sleep(250); };
    await fx.evaluate(`document.getElementById('stewardComposerInput').focus(), true`); await type('看看 @');
    await fx.waitForEval(`document.querySelectorAll('#stewardTargetPicker .steward-target-option').length > 15 || null`, 100);
    const all = await box();
    ok(all.open && all.n >= 20 && all.low >= 36 && all.cut === 0 && all.scrolls && all.heard, `M1 every thread has a row of 36 px and the list scrolls (${JSON.stringify({ ...all, names: undefined, folders: undefined })})`);
    ok(all.names.includes(zh['session.untitled']) && !all.names.includes('New session') && all.folders.includes('财务'), `M2 names as in the other lists, folder beside them (${JSON.stringify(all.names)})`);
    await fx.key('ArrowDown', { keyCode: 40 }); await fx.key('ArrowDown', { keyCode: 40 }); await fx.key('ArrowUp', { keyCode: 38 });
    const moved = await box();
    ok(moved.on !== all.on && moved.heard, 'M3 the arrows move the chosen row and it is announced');
    await type('财务 材料'); const few = await box();
    ok(few.n === 1 && few.names[0] === '材料 12' && !few.on, `M4 words in any order, over title and folder; after a space no row is marked by itself (${JSON.stringify([few.names, few.on])})`);
    await fx.key('ArrowDown', { keyCode: 40 }); await fx.enter(); await sleep(300); const taken = await box();
    ok(!taken.open && taken.value.trim() === '看看' && (await fx.evaluate(`document.getElementById('stewardTarget').textContent`)).includes('材料 12'), `M5 Enter takes the row and nothing is sent (${JSON.stringify(taken.value)})`);
    const clear = () => fx.evaluate(`(() => { const input = document.getElementById('stewardComposerInput'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); })(), true`);
    await fx.evaluate(`document.querySelector('#stewardTarget .steward-target-clear').click(), true`); await clear();
    await type('把 @材'); ok((await box()).on.includes('材料'), 'M6 words right behind "@" mark the first thread that fits');
    await fx.escape(); await type('料'); await sleep(200);
    ok(!(await box()).open && await fx.evaluate(`document.activeElement.id === 'stewardComposerInput'`), 'M7 Escape shuts the list, also for the letters that follow, and the box keeps the keyboard');
    await clear();
    // A real composition: the list, opened with the button, shuts at the first letter, and the letters go on in the box.
    await fx.evaluate(`(() => { const input = document.getElementById('stewardComposerInput'); window.broken = []; for (const name of ['blur', 'compositionend']) input.addEventListener(name, () => window.broken.push(name)); document.getElementById('stewardTarget').click(); input.focus(); return true; })()`); await sleep(400);
    const stood = (await box()).open; for (const text of ['n', 'ni']) { await fx.cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length }); await sleep(150); }
    const composing = { ...await box(), broken: await fx.evaluate('window.broken.join()') }; await type('你');
    ok(stood && !composing.open && composing.value === 'ni' && !composing.broken && (await box()).value === '你', `M9 the list shuts while letters are being composed, and the composition goes on (${JSON.stringify([stood, composing.open, composing.value, composing.broken, (await box()).value])})`);
    await clear();
    // Threads with a 3 in their names are there (材料 03); these two are no mention.
    for (const words of ['会议改到 9 点 @ 3', '发给张三@qq.com']) {
      await type(words); const typed = await box(); await fx.enter();
      const own = await fx.waitForEval(`[...document.querySelectorAll('#stewardFeed .steward-msg-user')].at(-1)?.textContent.includes(${JSON.stringify(words)}) || null`, 100);
      ok(own && !typed.open && await fx.evaluate(`document.getElementById('stewardTarget').classList.contains('is-quiet')`), `M8 "${words}" goes to the steward as it was written`);
    }
    await rest();

    /* new words below the place somebody comes back to */
    await fx.resize(1440, 420); await sleep(400);
    const feedAt = top => fx.evaluate(`(() => { const feed = document.getElementById('stewardFeed'); if (${top} >= 0) feed.scrollTop = ${top}; return { top: Math.round(feed.scrollTop), under: Math.round(feed.scrollHeight - feed.clientHeight - feed.scrollTop) }; })()`);
    await feedAt(40); await sleep(300); const left = await feedAt(-1);
    await fx.setLens('classic'); await sleep(300);
    await fx.request('POST', '/api/steward/message', { message: '从别的窗口说一句' }, 60000); await rest();
    await fx.setLens('steward');
    const sign = await fx.waitForEval(`(() => { const node = document.querySelector('.steward-new-below'); if (!node) return null; const box = node.getBoundingClientRect(), feed = document.getElementById('stewardFeed').getBoundingClientRect(), input = document.getElementById('stewardComposer').getBoundingClientRect();
      const on = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return { words: node.textContent, on: on === node, inside: box.left >= feed.left && box.right <= feed.right && box.bottom <= feed.bottom && feed.bottom <= input.top }; })()`, 300);
    const back = await feedAt(-1);
    ok(left.top === 40 && left.under > 60 && Math.abs(back.top - 40) <= 2 && sign?.words === zh['stewardShell.chat.newBelow'] && sign.on && sign.inside, `N1 the place stays, and a word at the lower edge of the talk says that something new stands below (${JSON.stringify([left, back, sign])})`);
    await fx.evaluate(`document.querySelector('.steward-new-below').click(), true`); await sleep(400);
    ok(await fx.evaluate(`(() => { const row = [...document.querySelectorAll('#stewardFeed .steward-msg-ruyi')].at(-1).getBoundingClientRect(), feed = document.getElementById('stewardFeed').getBoundingClientRect(); return !document.querySelector('.steward-new-below') && row.top < feed.bottom && row.bottom > feed.top; })()`), 'N2 pressed: the new words are in sight and the button is gone');
    await fx.resize(1440, 900);
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
