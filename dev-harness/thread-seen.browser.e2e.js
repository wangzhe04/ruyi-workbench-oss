#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5「做完了，还没看」is kept with the thread (13cd, public/js/rail-rows.js). Two windows on one program: one in the view of the steward, one in the workbench.
//   A a round that nobody has looked at is news in both windows; a thread from before (no word in its head) is not; opening a page writes nothing about them
//   B a window that is out of sight sees nothing; when it comes into sight, the thread that it shows is seen, and the other window says so by itself
//   C the steward view: a line pressed shows the thread on the right, and the line says at once that it was seen
//   D finished while it stands open: seen in both views; finished behind one's back: news; one write for each round that is seen, none for a redraw
//   E the word is kept: after a reload; the thread keeps its time and its place; the route takes it only from the page, and never beyond the last round
const fs = require('fs');
const path = require('path');
const { CdpClient, request, sleep } = require('./lib/browser-fixture');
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
    const lens = async (view, name) => { await view.evaluate(`document.querySelector('#lensSeg [data-lens="${name}"]').click(), true`); return until(() => view.evaluate(`document.documentElement.getAttribute('data-shell-mode') === '${name}' && !document.documentElement.dataset.vt`)); };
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
    await lens(two, 'classic'); await lens(fx, 'steward'); await fx.reload(); await fx.waitForEval(`Boolean(document.querySelector('#railList li.steward-board-thread'))`, 300);
    await lens(fx, 'steward'); await listed(fx); await listed(two); await sleep(800);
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
    await fx.reload(); await fx.waitForEval(`Boolean(document.querySelector('#railList li.steward-board-thread'))`, 300); await listed(fx); await sleep(600);
    ok(await until(async () => await bold(fx) === '旧事二'), `E1 after a reload the same (${await bold(fx)})`);
    const port = fx.appPort, seen = (body, token = fx.token) => request(port, 'POST', '/api/session/seen', body, token);
    ok((await seen({ sessionId: ids['旧事二'], turnSeq: 2 }, '')).status === 403, 'E2 only the page may say it');
    ok((await seen({ sessionId: 'sess_none', turnSeq: 1 })).status === 404 && (await seen({ sessionId: ids['旧事二'], turnSeq: -1 })).status === 400, 'E3 an unknown thread and a number that is none are refused');
    await seen({ sessionId: ids['旧事二'], turnSeq: 99 });
    ok((await head('旧事二')).seenTurnSeq === 2, 'E4 never beyond the last round');
    await seen({ sessionId: ids['旧事二'], turnSeq: 0 });
    ok((await head('旧事二')).seenTurnSeq === 2, 'E5 and never back');
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (two) two.close(); if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
