#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { en } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK RESTORE BROWSER');
let work, id, fx;
const gates = new Map();
const file = name => path.join(work, name);
async function prepare(f) {
  work = f.work;
  fs.writeFileSync(file('notes.md'), 'Original\n');
  fs.writeFileSync(file('totals.txt'), 'Before\n');
  id = (await f.request('POST', '/api/sessions', { title: 'Reports', cwd: work })).json.session.id;
  await f.request('POST', '/api/chat/stream', { sessionId: id, message: 'prepare-files', cwd: work }, 60000);
}
async function provider(ctx) {
  const last = ctx.messages.findLastIndex(m => m.role === 'user');
  const request = JSON.stringify(ctx.messages[last]?.content || '');
  const stop = /stop-(process|result|closed)/.exec(request)?.[1];
  const files = stop ? [stop + '.txt'] : request.includes('prepare-files') ? ['report.md', 'notes.md', 'totals.txt', 'remote.md'] : [];
  const step = ctx.messages.slice(last).filter(m => m.role === 'tool').length;
  // Restore changed notes.md since the last write. Match the restored text before editing it.
  if (!step && request.includes('compare-file')) return ctx.toolCall('file_edit', { path: file('notes.md'), oldText: 'Original', newText: 'Changed' }, 'edit_notes');
  if (step < files.length) return ctx.toolCall('file_write', { path: file(files[step]), content: 'Changed\n' }, 'write_' + step);
  if (stop) {
    ctx.text('Waiting after ' + stop);
    await new Promise(resolve => gates.set(stop, resolve));
  } else ctx.text(files.length > 1 ? 'Saved report.md and notes.md.' : 'Done.');
  ctx.stop();
}

(async () => {
  try {
    fx = await startBrowserFixture({ ok: t.ok, prefix: 'ruyi-next-restore-', width: 1440, height: 900,
      config: { newLook: true, permissionMode: 'bypass' }, prepare, provider });
    const wait = async code => { if (!await fx.waitForEval(code, 250)) throw Error(code); };
    const click = async selector => {
      const node = 'document.querySelector(' + JSON.stringify(selector) + ')';
      await wait(node + '?.checkVisibility() && !' + node + '.disabled');
      await fx.evaluate(node + '.click(), true');
    };
    const count = n => wait('document.querySelector("#lookResultBtn").textContent === ' +
      JSON.stringify(n ? en['look.side.results'].replace('{{n}}', n) : en['look.side.result']));
    const confirm = () => click('.confirm-panel [data-confirm=ok]');
    await fx.setLens('classic');
    await fx.evaluate("import('/js/i18n.js').then(m => m.setLocale('en-US')).then(() => true)");
    await click('#railList [data-session-id="' + id + '"] .steward-board-thread-title');
    await count(4);
    await wait("document.querySelector('#lookShutBtn').hidden");
    const remote = await fx.evaluate(`(() => {
      const summary = window.state.currentSession.messages.findLast(m => m.turnSummary).turnSummary;
      return { turnSeq: summary.turnSeq, entrySeq: summary.filesChanged.find(f => f.path.endsWith('remote.md')).entrySeq };
    })()`);
    const external = await fx.request('POST', '/api/checkpoints/rollback', { sessionId: id, ...remote, wholePath: true });
    await wait("!!document.querySelector('#messages .turn-summary-file.reverted[data-path$=\"remote.md\"]')");
    await count(3);
    t.ok(external.json.ok && !fs.existsSync(file('remote.md')) && await fx.evaluate(
      "!document.querySelector('#messages [data-path$=\"remote.md\"] button.ts-undo')"),
      'Undo from another client updates the open thread and the closed Results count');
    await click('#messages .look-made [data-path$="report.md"] button.ts-undo');
    await confirm();
    await count(2);
    t.ok(!fs.existsSync(file('report.md')) && await fx.evaluate("!!document.querySelector('.look-made .reverted[data-path$=\"report.md\"]')"),
      'Undo with the panel closed removes the file from the card and count');

    await click('#lookResultBtn');
    await click('.look-file[title$="notes.md"]');
    await wait("!!document.querySelector('#lookPreview[aria-label=\"notes.md\"] [data-checkpoint-restore=review]')");
    await click('[data-action="look.side.large"]');
    await fx.evaluate("window.dispatchEvent(new Event('focus')), true");
    await click('.look-enlarged [data-checkpoint-restore=review]');
    await fx.evaluate("document.dispatchEvent(new CustomEvent('ruyi:side-refresh')), true");
    await click('.look-enlarged [data-checkpoint-restore=confirm]');
    await wait("!!document.querySelector('#messages .look-changes .reverted')");
    await fx.escape();
    await wait("!document.querySelector('.look-enlarged') && document.querySelectorAll('.look-file').length === 1");
    await count(1);
    t.ok(fs.readFileSync(file('notes.md'), 'utf8') === 'Original\n' && await fx.evaluate(
      "document.querySelector('.look-first-diff').title.endsWith('totals.txt') && !document.querySelector('.look-changes .reverted button.ts-undo, .look-changes .reverted .ts-diff')"),
      'The enlarged comparison survives focus and refresh, then advances to the remaining file');
    await click('#lookShutBtn');
    await count(1);

    // Keep the comparison open across a redraw. Use the inline comparison if popups are blocked.
    await fx.evaluate(`(() => {
      const open = window.open;
      window.open = (...args) => (window.comparison = open.apply(window, args));
      try { document.querySelector('.look-first-diff').click(); } finally { window.open = open; }
      return true;
    })()`);
    const review = '(window.comparison?.document || document).querySelector("[data-checkpoint-restore=review]")';
    await wait('!!' + review);
    if (await fx.evaluate('!!window.comparison')) {
      await fx.evaluate(`(async () => {
        const { setLocale } = await import('/js/i18n.js');
        await setLocale('zh-CN'); await setLocale('en-US');
        return true;
      })()`);
    }
    await fx.evaluate(review + '.click(), true');
    await fx.evaluate('(window.comparison?.document || document).querySelector("[data-checkpoint-restore=confirm]").click(), true');
    await wait("document.querySelectorAll('#messages .look-changes .reverted').length === 2");
    await count(0);
    t.ok(fs.readFileSync(file('totals.txt'), 'utf8') === 'Before\n' && await fx.evaluate(
      "document.querySelector('.look-first-diff').hidden && !document.querySelector('#messages button.ts-undo, #messages .ts-diff, #messages button.ts-undo-all')"),
      'Review with Results closed retires the last comparison and Undo');
    await fx.evaluate('window.comparison?.close(), true');

    for (const view of ['process', 'result', 'closed']) {
      if (view !== 'closed') await click(view === 'process' ? '#lookProcessBtn' : '#lookResultBtn');
      else await wait("document.querySelector('#lookShutBtn').hidden");
      await fx.evaluate("document.querySelector('#promptInput').focus(), true");
      await fx.cdp.send('Input.insertText', { text: 'stop-' + view });
      await fx.enter();
      await wait("document.querySelector('#messages .live-turn')?.textContent.includes('Waiting after " + view + "')");
      await click('#talkStopBtn');
      const row = '.turn-summary-file[data-path$="' + view + '.txt"]';
      await wait('!window.state.streaming && !!document.querySelector(' + JSON.stringify('#messages ' + row) + ')');
      gates.get(view)();
      await count(1);
      if (view === 'process') {
        await wait("document.querySelectorAll('.look-steps li').length === 1 && document.querySelector('.look-steps').textContent.includes('process.txt') && !document.querySelector('.look-steps .is-running')");
        await click('#lookResultBtn');
      }
      if (view === 'closed') await click('#lookResultBtn');
      await wait("document.querySelector('.look-file')?.title.endsWith('" + view + ".txt')");
      t.ok(fs.existsSync(file(view + '.txt')), 'Stop with ' + view + ' retains the completed write in the thread and Results');
      if (view === 'closed') await click('#lookShutBtn');
      await click('#messages ' + row + ' button.ts-undo');
      await confirm();
      await count(0);
      await wait("!document.querySelector('.look-file')");
      if (view !== 'closed') await click('#lookShutBtn');
      t.ok(!fs.existsSync(file(view + '.txt')), 'Undo after Stop clears the count with ' + view);
    }
    await fx.evaluate("document.querySelector('#promptInput').focus(), true");
    await fx.cdp.send('Input.insertText', { text: 'compare-file' });
    await fx.enter();
    await count(1);
    await click('#lookResultBtn');
    await wait("!!document.querySelector('#lookPreview[aria-label=\"notes.md\"] [data-checkpoint-restore=review]')");
    await click('[data-action="look.side.large"]');
    await click('.look-enlarged [data-checkpoint-restore=review]');
    const selected = await fx.evaluate(`(() => {
      const summary = window.state.currentSession.messages.findLast(m => m.turnSummary).turnSummary;
      return { turnSeq: summary.turnSeq, entrySeq: summary.filesChanged.find(f => f.path.endsWith('notes.md')).entrySeq };
    })()`);
    const restored = await fx.request('POST', '/api/checkpoints/rollback', { sessionId: id, ...selected, wholePath: true });
    await fx.evaluate("window.dispatchEvent(new Event('focus')), true");
    await wait("document.querySelector('.look-enlarged .cdiff-review')?.textContent.includes(" + JSON.stringify(en['changes.reviewRestore.reload']) + ")");
    t.ok(restored.json.ok && fs.readFileSync(file('notes.md'), 'utf8') === 'Original\n' && await fx.evaluate(
      "!!document.querySelector('.look-enlarged .cdiff-review-text') && !document.querySelector('.look-enlarged [data-checkpoint-restore]')"),
      'An external restore leaves the enlarged comparison readable without another confirmation');
    await fx.escape();
    await count(0);
    t.ok(!fx.exceptions.length, 'No page errors ' + fx.exceptions.slice(0, 3).join(' '));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally {
    for (const finish of gates.values()) finish();
    if (fx) await fx.close({ keepRoot: t.failures > 0 });
  }
  t.done({ exit: true });
})();
