#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5「做完了，还没看」is kept with the thread (13cd, public/js/rail-rows.js). Two windows on one program: one in the view of the steward, one in the workbench.
//   A a round that nobody has looked at is news in both windows; a thread from before (no word in its head) is not; opening a page writes nothing about them
//   B a window that is out of sight sees nothing; when it comes into sight, the thread that it shows is seen, and the other window says so by itself
//   C the steward view: a line pressed shows the thread on the right, and the line says at once that it was seen
//   D finished while it stands open: seen in both views; finished behind one's back: news; one write for each round that is seen, none for a redraw
//   E the word is kept: after a reload; the thread keeps its time and its place; the route takes it only from the page, and never beyond the last round
//   F the workbench with the crew instead of the talk: nothing is seen there; back on the talk it is
//   G finished while the settings lie over the talk: seen when they are closed
//   L pressed in the workbench, but the talk cannot be read, or is not there yet: still news; it is there: seen
//   M the same on the right of the steward view
//   O the open talk has missed a round (the line was down while it ran): news, until the page has read it, which it does by itself
//   P opened while the round runs: seen when it is finished, in both views; Q on the right behind "changes": news, until one goes back to the talk
// What stands on the right without the person having opened it, and a round that is taken back: thread-seen-right.browser.e2e.js.
const fs = require('fs');
const path = require('path');
const { CdpClient, request, sleep } = require('./lib/browser-fixture');
const { switchLens } = require('./lib/switch-lens');
const { createRunner } = require('./lib/harness');
const { LINES, openNextLookPage } = require('./lib/next-look-page');

const t = createRunner('THREAD SEEN BROWSER');
const { ok } = t;

(async () => {
  let fx = null, two = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-thread-seen-', config: { newLook: true } });
    fx = page.fx; const { ids, run } = page;
    const lines = view => view.evaluate(LINES), bold = async view => (await lines(view)).filter(one => one.bold).map(one => one.name).sort().join();
    const until = async (what, tries = 150) => { for (let i = 0; i < tries; i++) { if (await what()) return true; await sleep(100); } return false; };
    const press = (view, title) => view.evaluate(`document.querySelector('#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title').click(), true`);
    const head = async title => (await fx.request('GET', '/api/sessions/' + ids[title])).json.session;
    const open = `document.querySelectorAll('#railList .rail-gh-toggle[aria-expanded="false"]').forEach(button => button.click()), true`;
    const listed = async view => { await view.evaluate(open); return until(async () => (await lines(view)).length >= 7); };
    const lens = (view, name) => switchLens({ evaluate: text => view.evaluate(text), waitForEval: text => until(() => view.evaluate(text), 300) }, name);   // throws when the page does not go there
    const writes = view => view.evaluate(`performance.getEntriesByType('resource').filter(one => one.name.includes('/api/session/seen')).length`);
    const sight = (view, hidden) => view.evaluate(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${hidden} }), document.dispatchEvent(new Event('visibilitychange')), true`);

    // A thread from before: its head has no word about what was seen.
    const file = path.join(fx.home, 'sessions', ids['旧事二'] + '.json'), stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    ok(stored.seenTurnSeq === 0 && stored.turnSeq === 1, `A0 the first round of a thread notes in its own save that it has not been seen (${stored.seenTurnSeq}/${stored.turnSeq})`);
    delete stored.seenTurnSeq;
    ok(await fx.restart(async () => fs.writeFileSync(file, JSON.stringify(stored, null, 2))), 'A0b the program is started again on that head'); await fx.reload(); await fx.waitForEval(`Boolean(window.state?.config && document.querySelector('#railList li.steward-board-thread'))`, 300);
    // The thread that the workbench opens by itself is the one used last: one that the test does not ask about.
    await run('坏掉的', '说一句'); await sleep(200);

    // The second window, in the workbench; the first one goes to the view of the steward.
    const { targetId } = await fx.cdp.send('Target.createTarget', { url: `http://127.0.0.1:${fx.appPort}/`, newWindow: true });
    const target = (await request(fx.debugPort, 'GET', '/json/list')).json.find(one => one.id === targetId);
    two = new CdpClient(target.webSocketDebuggerUrl); await two.connect(); await two.send('Page.enable'); await two.send('Runtime.enable');
    await two.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    ok(await until(() => two.evaluate(`Boolean(window.state?.config && document.querySelector('#railList li.steward-board-thread'))`), 300), 'A1 a second window on the same program');
    // Both windows share the stored view, and the end of a start applies it once more: the workbench is chosen last, else the second window may go to the steward by itself.
    await lens(fx, 'steward'); await fx.reload(); await fx.waitForEval(`Boolean(document.querySelector('#railList li.steward-board-thread'))`, 300);
    await lens(fx, 'steward'); await lens(two, 'classic'); await listed(fx); await listed(two); await sleep(800);
    const news = ['旧事一', '独自一条'].sort().join();
    ok(await until(async () => await bold(fx) === news && await bold(two) === news), `A2 finished and never looked at: news in both windows; the thread from before is not (${await bold(fx)} | ${await bold(two)})`);
    for (const view of [fx, two]) await view.evaluate(`performance.setResourceTimingBufferSize(100000), performance.clearResourceTimings(), true`);   // the standard buffer is full by now
    const quiet = [await writes(fx), await writes(two)];
    ok((await head('旧事一')).seenTurnSeq === 0 && (await head('旧事二')).seenTurnSeq === undefined, 'A3 opening the pages has written nothing about them');

    /* ═════ B out of sight ═════ */
    await sight(two, true); await press(two, '旧事一');
    await until(() => two.evaluate(`window.state.currentSession?.id === '${ids['旧事一']}'`)); await sleep(900);
    ok((await head('旧事一')).seenTurnSeq === 0 && await bold(fx) === news, 'B1 opened in a window that is out of sight: not seen');
    const before = (await head('旧事一')).updatedAt;
    await sight(two, false);
    ok(await until(async () => (await head('旧事一')).seenTurnSeq === 1), 'B2 the window comes into sight with the thread in front: seen');
    ok(await until(async () => await bold(fx) === '独自一条' && await bold(two) === '独自一条'), `B3 and the other window says so by itself (${await bold(fx)} | ${await bold(two)})`);
    ok((await head('旧事一')).updatedAt === before, 'B4 the thread keeps its time: looking is no new work');

    /* ═════ C the view of the steward ═════ */
    await press(fx, '独自一条');
    ok(await until(async () => (await head('独自一条')).seenTurnSeq === 1 && await bold(fx) === '' && await bold(two) === ''), `C1 a line pressed there: the thread stands on the right, and the line says so at once, in both windows (${await bold(fx)} | ${await bold(two)})`);
    ok(await fx.evaluate(`document.getElementById('stewardDrawer').checkVisibility({ visibilityProperty: true })`), 'C2 it was seen on the right side, which is in sight');

    /* ═════ D open, and behind one's back ═════ */
    await run('独自一条', 'late');
    ok(await until(async () => (await head('独自一条')).seenTurnSeq === 2 && await bold(fx) === '' && await bold(two) === ''), `D1 finished while it stands open on the right: seen, and no window calls it news (${await bold(fx)})`);
    await run('旧事一', 'late');
    ok(await until(async () => (await head('旧事一')).seenTurnSeq === 2 && await bold(fx) === ''), 'D2 finished while it stands open in the workbench window: seen');
    await run('旧事二', '再说一句');
    ok(await until(async () => await bold(fx) === '旧事二' && await bold(two) === '旧事二'), `D3 a thread from before that runs a round behind one's back is news in both windows (${await bold(fx)} | ${await bold(two)})`);
    ok((await head('旧事二')).seenTurnSeq === 1, 'D4 and from then on it has its word: the round before counts as seen');
    await sleep(1200);
    const sent = [await writes(fx), await writes(two)];
    for (let i = 0; i < 5; i++) { await sight(fx, false); await sight(two, false); await sleep(150); }
    const after = [await writes(fx), await writes(two)];
    ok(after.join() === sent.join() && after[0] + after[1] - quiet[0] - quiet[1] >= 4 && after[0] + after[1] - quiet[0] - quiet[1] <= 8, `D5 redrawing writes nothing; four rounds were seen with ${after[0] + after[1] - quiet[0] - quiet[1]} requests (${quiet} → ${sent} → ${after})`);

    /* ═════ E kept ═════ */
    await fx.evaluate(`localStorage.setItem('wcw.shellMode', 'steward'), true`); await fx.reload(); await fx.waitForEval(`Boolean(document.querySelector('#railList li.steward-board-thread'))`, 300); await listed(fx); await sleep(600);
    ok(await until(async () => await bold(fx) === '旧事二'), `E1 after a reload the same (${await bold(fx)})`);
    const port = fx.appPort, seen = (body, token = fx.token) => request(port, 'POST', '/api/session/seen', body, token);
    ok((await seen({ sessionId: ids['旧事二'], turnSeq: 2 }, '')).status === 403, 'E2 only the page may say it');
    ok((await seen({ sessionId: 'sess_none', turnSeq: 1 })).status === 404 && (await seen({ sessionId: ids['旧事二'], turnSeq: -1 })).status === 400, 'E3 an unknown thread and a number that is none are refused');
    await seen({ sessionId: ids['旧事二'], turnSeq: 99 });
    ok((await head('旧事二')).seenTurnSeq === 2, 'E4 never beyond the last round');
    await seen({ sessionId: ids['旧事二'], turnSeq: 0 });
    ok((await head('旧事二')).seenTurnSeq === 2, 'E5 and never back');
    /* ═════ F the crew instead of the talk ═════ */
    const click = (view, selector) => view.evaluate(`document.querySelector(${JSON.stringify(selector)}).click(), true`);
    const round = async title => { const was = (await head(title)).turnSeq || 0; await run(title, 'late'); await until(async () => (await head(title)).turnSeq === was + 1); await sleep(1200); return was + 1; };
    const seenAt = async title => (await head(title)).seenTurnSeq;
    await listed(two);
    await press(two, '旧事一'); await until(() => two.evaluate(`window.state.currentSession?.id === '${ids['旧事一']}'`));
    ok(await until(async () => await seenAt('旧事一') === (await head('旧事一')).turnSeq), 'F0 the thread stands in the workbench window and is seen');
    await click(two, '#mainViewTabCanvas');
    let at = await round('旧事一');
    ok(await seenAt('旧事一') === at - 1 && (await bold(two)).includes('旧事一'), `F1 finished while the crew stands there instead of the talk: news (${await bold(two)})`);
    await press(two, '旧事一'); await sleep(900);
    ok(await seenAt('旧事一') === at - 1, 'F2 pressing its line does not bring the talk there: still news');
    await click(two, '.wb-mv-tab[data-main-view="chat"]');
    ok(await until(async () => await seenAt('旧事一') === at), 'F3 back on the talk: seen');

    /* ═════ G under the settings: in the window of the steward view, with the thread on the right ═════ */
    await press(fx, '独自一条'); await until(async () => await seenAt('独自一条') === (await head('独自一条')).turnSeq);
    await click(fx, '#openSettingsBtn'); await until(() => fx.evaluate(`Boolean(document.querySelector('#settingsModal:not(.hidden)'))`));
    at = await round('独自一条');
    ok(await seenAt('独自一条') === at - 1, 'G1 finished while the settings lie over the talk: not seen');
    await click(fx, '#settingsModal [data-close-modal]');
    ok(await until(async () => await seenAt('独自一条') === at && !(await bold(fx)).includes('独自一条')), `G2 they are closed: seen, and the line says no more that it is done (${await bold(fx)})`);
    /* ═════ L, M pressed, and the talk does not come ═════ */
    // What the page asks the service about this thread fails, or waits until it is let go.
    const reads = (view, title, how) => view.evaluate(`(() => { const real = window.realFetch ||= window.fetch; window.letGo?.(); const gate = '${how}' === 'wait' ? new Promise(done => { window.letGo = done; }) : null;
      window.fetch = (at, ...rest) => !String(at?.url || at).includes('${ids[title]}') || '${how}' === 'come' ? real(at, ...rest) : gate ? gate.then(() => real(at, ...rest)) : Promise.reject(new TypeError('Failed to fetch')); return true; })()`);
    const stays = async at => await seenAt('旧事二') === at - 1 && (await bold(fx)).includes('旧事二') && (await bold(two)).includes('旧事二');
    for (const [letter, view, where] of [['L', two, 'in the workbench'], ['M', fx, 'on the right of the steward view']]) {
      at = await round('旧事二');
      ok(await until(() => stays(at)), `${letter}0 finished behind one's back: news (${await bold(view)})`);
      await reads(view, '旧事二', 'fail'); await press(view, '旧事二'); await sleep(1500);
      ok(await stays(at), `${letter}1 pressed ${where}, and the talk could not be read: still news (${await seenAt('旧事二')}/${at}, ${await bold(view)})`);
      await reads(view, '旧事二', 'wait'); await press(view, '旧事二'); await sleep(1500);
      ok(await stays(at), `${letter}2 pressed again, and the talk is on its way: still news (${await seenAt('旧事二')}/${at}, ${await bold(view)})`);
      await view.evaluate('window.letGo(), true');
      ok(await until(async () => await seenAt('旧事二') === at && !(await bold(view)).includes('旧事二')), `${letter}3 it is there: seen (${await seenAt('旧事二')}/${at}, ${await bold(view)})`);
      await reads(view, '旧事二', 'come'); await press(view, '独自一条'); await until(() => view.evaluate(`window.state.currentSession?.id === '${ids['独自一条']}' || document.getElementById('stewardDrawer').dataset.sessionId === '${ids['独自一条']}'`));
    }
    /* ═════ O a round that the open talk has missed ═════ */
    await press(two, '旧事一'); await until(() => two.evaluate(`window.state.currentSession?.id === '${ids['旧事一']}'`)); await sleep(500);
    await reads(two, '旧事一', 'fail'); at = await round('旧事一');
    ok(await seenAt('旧事一') === at - 1 && (await bold(two)).includes('旧事一') && await two.evaluate(`window.state.currentSession.turnSeq < ${at}`), `O1 the open talk could not read the new round: news (${await seenAt('旧事一')}/${at}, ${await bold(two)})`);
    await reads(two, '旧事一', 'come');
    ok(await until(async () => await seenAt('旧事一') === at && !(await bold(two)).includes('旧事一')) && await two.evaluate(`window.state.currentSession.turnSeq === ${at} && document.querySelectorAll('#messages .message.assistant').length >= ${at}`), `O2 it reads it by itself, shows it, and then it is seen (${await seenAt('旧事一')}/${at}, ${await bold(two)})`);

    /* ═════ P, Q opened while it runs, and behind another page of the right side ═════ */
    for (const [letter, view, rest] of [['P', two, '旧事一'], ['Q', fx, '独自一条']]) {
      at = (await head('旧事二')).turnSeq + 1; const running = run('旧事二', 'late'); await until(async () => (await lines(view)).some(one => one.name === '旧事二' && one.kind === 'run'));
      await press(view, '旧事二'); await running;
      ok(await until(async () => await seenAt('旧事二') === at && !(await bold(view)).includes('旧事二')), `${letter}1 opened while it runs, and it finishes there: seen (${await seenAt('旧事二')}/${at}, ${await bold(view)})`);
      if (view === fx) {
        await click(fx, '#stewardDrawerPages [data-page="changes"]'); at = await round('旧事二');
        ok(await stays(at), `Q2 finished while "changes" covers the talk: news (${await seenAt('旧事二')}/${at}, ${await bold(fx)})`);
        await click(fx, '#stewardDrawerPages [data-page="overview"]');
        ok(await until(async () => await seenAt('旧事二') === at && !(await bold(fx)).includes('旧事二')), `Q3 back on the talk: seen (${await seenAt('旧事二')}/${at}, ${await bold(fx)})`);
      }
      await press(view, rest); await sleep(800);
    }
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (two) two.close(); if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
