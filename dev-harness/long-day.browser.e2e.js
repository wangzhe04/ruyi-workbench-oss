#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0: the page of a long day stays as quick as that of the morning. A thread with long answers, in the workbench and beside the steward. (The results in his talk: steward-delivery-history.browser.)
//   A a thread beside the steward: one more letter in it, in its box or in his talk lays out a few lines. It used to lay out the whole thread, 15 to 30 ms for each letter and each
//     word of an answer. Measured against what the whole thread costs on the same computer in the same moment, so a busy computer changes nothing
//   C the box below a long thread grows: the page is not styled anew for it
//   B a thread that cannot be read leaves the one before it where the person had it
const fs = require('fs'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('LONG DAY BROWSER');
const { ok } = t;
const TURNS = 60, LINE = 40, LONG = 'sess_longday', GONE = 'sess_goneday', said = value => JSON.stringify(value).slice(0, 500);
// The same message, within a line of where it stood.
const sameLine = (one, other) => one[0] === other[0] && Math.abs(one[1] - other[1]) <= LINE;
const answer = n => [`## Result ${n}`, `First words of ${n}.`, ...Array.from({ length: 14 }, (_, i) => `### Part ${i}\n\nA line with \`code ${i}\` and **weight**, and [a link][one].\n\n| a | b | c |\n|---|---|---|\n${'| 1 | two | three |\n'.repeat(6)}\n- one\n- two\n- three`),
  `Last words of ${n}.`, '[one]: https://example.invalid/one'].join('\n\n');

function seed(home, work) {
  const folder = path.join(home, 'sessions'); fs.mkdirSync(folder, { recursive: true });
  const put = (id, title, turns, minutes, text) => {
    const end = Date.now() - minutes * 60000, at = n => new Date(end - (turns - n) * 60000).toISOString(), route = { engine: 'openai', providerId: 'fake', model: 'fake-model' };
    const rows = Array.from({ length: turns }, (_, i) => i + 1).flatMap(n => text(n, at(n))), history = rows.map(({ role, content }) => ({ role, content: role === 'user' ? content : 'done' }));
    fs.writeFileSync(path.join(folder, id + '.json'), JSON.stringify({ id, title, titleSource: 'user', cwd: work, engineRoute: route, storageVersion: 2, createdAt: at(1), updatedAt: at(turns), turnSeq: turns, seenTurnSeq: turns,
      messageCount: rows.length, providerHistoryCount: history.length, messages: [], providerHistory: [] }));
    for (const [kind, all] of [['messages', rows], ['provider', history]]) fs.writeFileSync(path.join(folder, `${id}.${kind}.ndjson`), all.map(row => JSON.stringify(row) + '\n').join(''));
  };
  const talk = (n, createdAt) => [{ role: 'user', content: `Question ${n}`, turnSeq: n, createdAt }, { role: 'assistant', content: answer(n), turnSeq: n, createdAt, engine: 'openai', providerId: 'fake', model: 'fake-model' }];
  put(LONG, 'Long day', TURNS, 5, talk); put(GONE, 'Gone day', 2, 12, talk);
}
// What one letter more costs in each of these places, and what the thread costs as a whole.
const COST = `(() => {
  const middle = run => { const all = []; for (let i = 0; i < 9; i++) { const from = performance.now(); run(i); all.push(performance.now() - from); } return all.sort((a, b) => a - b)[4]; };
  const talk = document.getElementById('messages'), flush = () => void document.body.offsetHeight, out = { whole: middle(() => { talk.style.display = 'none'; flush(); talk.style.display = ''; flush(); }) };
  for (const where of ['#threadNameBtn', '.composer-box', '#messages > .message:last-child .msg-main', '#stewardFeed', '.steward-composer']) {
    const node = document.createElement('span'); node.textContent = 'x'; document.querySelector(where).append(node); flush();
    out[where] = middle(i => { node.textContent = 'x'.repeat(1 + i % 3); void node.offsetWidth; flush(); }); node.remove(); flush();
  }
  return out;
})()`;

(async () => {
  let fx = null;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-long-day-', width: 1600, height: 1000, config: { theme: 'light', uiMode: undefined, newLook: true }, beforeServe: ({ home, work }) => seed(home, work) });
    const row = id => `document.querySelector('#railList li[data-session-id="${id}"] .steward-board-thread-title')`;
    const open = async id => { if (!await fx.waitForEval(`${row(id)} ? 1 : null`, 300)) throw new Error('no line in the list for ' + id); await fx.evaluate(`${row(id)}.click(), true`); return fx.waitForEval(`window.state.currentSession?.id === '${id}' && !window.state.openingThread ? 1 : null`, 500); };

    /* ═════ A ═════ */
    await fx.setLens('steward');
    if (!await open(LONG) || !await fx.waitForEval(`document.documentElement.hasAttribute('data-beside') && document.querySelectorAll('#messages > .message').length > 8 && document.getElementById('messages').style.opacity !== '0' || null`, 400)) throw new Error('the thread did not come to stand beside him');
    await sleep(1500); const cost = await fx.evaluate(COST), { whole: all, ...small } = cost;
    ok(all > 1 && Object.values(small).every(ms => ms < all / 5), `A1 beside him one letter more costs a small part of the whole thread, wherever it stands (ms) ${said(Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, Math.round(v * 10) / 10])))}`);
    const boxes = await fx.evaluate(`(() => { const box = s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }; return { views: box('#appViews'), thread: box('.app-views > .app-shell'), his: box('#stewardShell'), stage: box('#stewardStage') }; })()`);
    ok(boxes.thread[2] === boxes.views[2] && boxes.thread[3] === boxes.views[3] && boxes.his.join() === boxes.views.join() && boxes.stage[2] <= boxes.thread[0] + 1, `A2 it stands at the right of his talk, down to the bottom, and covers none of it ${said(boxes)}`);

    /* ═════ C ═════ */
    // The box grows by some lines, the line of the folders below it by one: what other parts have to know of it is told to them, not to the whole page (a value that is inherited styles everything below anew).
    const pieces = []; fx.cdp.on('Tracing.dataCollected', got => pieces.push(...got.value));
    const styled = async act => {
      pieces.length = 0; await fx.cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline'] } });
      await (typeof act === 'function' ? act() : fx.evaluate(`(() => { ${act}; return true; })()`)); await sleep(500); const over = new Promise(go => fx.cdp.on('Tracing.tracingComplete', go)); await fx.cdp.send('Tracing.end'); await over;
      const counts = pieces.filter(one => one.name === 'UpdateLayoutTree' && Number.isFinite(one.args?.elementCount)).map(one => one.args.elementCount); return counts.length ? Math.max(...counts) : NaN;   // nothing was measured: no number is small enough
    };
    await fx.setLens('classic'); await sleep(1500); const box = `const box = document.getElementById('promptInput')`, every = await fx.evaluate(`document.querySelectorAll('#appFrame *').length`), tall = await fx.evaluate(`document.querySelector('.composer-box').offsetHeight`);
    const grown = await styled(`${box}; box.focus(); box.value = 'one\\ntwo\\nthree\\nfour\\nfive'; box.dispatchEvent(new Event('input', { bubbles: true }))`), taller = await fx.evaluate(`document.querySelector('.composer-box').offsetHeight`);
    const folders = await styled(`document.getElementById('secondFolderLine').style.minHeight = '70px'`), told = await fx.evaluate(`({ side: getComputedStyle(document.querySelector('.app-shell .tool-pane')).getPropertyValue('--side-clear').trim(), cards: getComputedStyle(document.querySelector('.chat-pane .look-above')).getPropertyValue('--look-folders').trim(), list: getComputedStyle(document.querySelector('.look-rail')).getPropertyValue('--look-rail-clear').trim() })`);
    ok(taller > tall + 40 && grown < every / 10 && folders < every / 10 && parseFloat(told.side) > taller && told.cards === '78px' && told.list === '78px', `C1 the box and the line of the folders grow, and at most ${Math.max(grown, folders)} of ${every} elements are styled again for it ${said({ tall, taller, grown, folders, ...told })}`);
    const list = await fx.evaluate(`(() => { const rail = document.getElementById('railList'), r = rail.getBoundingClientRect(); for (let i = 0; i < 60; i++) rail.querySelector('ul').append(rail.querySelector('li').cloneNode(true)); return { x: r.left + 80, y: r.top + 200, all: rail.querySelectorAll('*').length }; })()`), mouse = (x, y) => fx.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    await mouse(900, 400); await sleep(300); const entered = await styled(() => mouse(list.x, list.y)), over = () => fx.evaluate(`document.getElementById('railList').matches(':hover')`), there = await over(), gone = await styled(() => mouse(900, 400)), left = !await over();
    ok(there && left && list.all > 600 && entered < list.all / 5 && gone < list.all / 5, `C2 the mouse comes to the list on the left and goes: ${entered} and ${gone} of its ${list.all} elements are styled again`);
    await fx.evaluate(`(() => { ${box}; box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('secondFolderLine').style.minHeight = ''; return true; })()`);

    /* ═════ B ═════ */
    const seen = `(() => { const talk = document.getElementById('messages'), top = talk.getBoundingClientRect().top, row = [...talk.querySelectorAll('[data-message-key]')].find(one => one.getBoundingClientRect().bottom > top + 4); return row ? [row.dataset.messageKey, Math.round(row.getBoundingClientRect().top - top)] : ['', 0]; })()`;
    await fx.evaluate(`(() => { const real = window.fetch; window.failed = 0; window.failAfter = 0; window.fetch = (url, ...more) => String(url?.url || url).includes('/api/sessions/${GONE}') ? new Promise(go => setTimeout(() => { window.failed += 1; go(Response.json({ ok: false, error: 'gone' }, { status: 500 })); }, window.failAfter)) : real(url, ...more); return true; })()`);
    for (const [name, wait, escape] of [['it fails at once', 0, false], ['it is slow, and is given up with Escape before it fails', 2500, true]]) {
      await fx.setLens('classic'); await sleep(600); await open(LONG); await sleep(900);
      await fx.evaluate(`(() => { const talk = document.getElementById('messages'); talk.scrollTop = Math.round(talk.scrollHeight / 3); return true; })()`); await sleep(500); const before = await fx.evaluate(seen);
      await fx.setLens('steward'); await sleep(500); if (await fx.evaluate(`document.documentElement.hasAttribute('data-beside')`)) { await fx.evaluate(`document.getElementById('stewardShell').focus(), true`); await fx.escape(); await sleep(300); }
      await fx.evaluate(`(window.failed = 0, window.failAfter = ${wait}, true)`); await fx.waitForEval(`${row(GONE)} ? 1 : null`, 200); await fx.evaluate(`${row(GONE)}.click(), true`);
      const asked = await fx.waitForEval(`document.documentElement.hasAttribute('data-beside') || window.failed ? 1 : null`, 200);
      let gone = true; if (escape) { await sleep(500); await fx.evaluate(`document.getElementById('stewardShell').focus(), true`); await fx.escape(); gone = await fx.waitForEval(`!document.documentElement.hasAttribute('data-beside') && !window.failed ? 1 : null`, 10); }
      const failed = await fx.waitForEval('window.failed || null', 200), shut = await fx.waitForEval(`document.documentElement.hasAttribute('data-beside') ? null : 1`, 200); await sleep(400);
      const left = await fx.evaluate(`({ hidden: [...document.getElementById('messages').children].filter(one => one.style.contentVisibility).length, opacity: document.getElementById('messages').style.opacity, open: window.state.currentSession?.id })`);
      await fx.setLens('classic'); await sleep(900); const after = await fx.evaluate(seen);
      ok(asked && gone && failed && shut && left.open === LONG && !left.hidden && !left.opacity && before[0] && sameLine(after, before), `B the other thread cannot be read, ${name}: the earlier one stands where the person left it ${said({ before, after, failed, shut, ...left })}`);
    }

    ok(fx.exceptions.length === 0, 'no uncaught exception ' + said(fx.exceptions.slice(0, 3)));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
