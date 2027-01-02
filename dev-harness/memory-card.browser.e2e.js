'use strict';
// The card for something worth remembering, in a real browser. The server looks for it at the end of a turn (10b); the page only
// fetches what waits: after a turn of its own, and when a turn that it did not start has ended in the thread it shows.
require('./lib/self-isolate-home');
const http = require('node:http');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('MEMORY CARD BROWSER'), { ok } = t;
const RULE = name => JSON.stringify({ decision: 'propose', confidence: 0.95, durability: 'durable', name, description: 'When a report is written ' + name, type: 'preference', scope: 'project', body: 'Reports are written as Markdown with a short summary first. ' + name, reason: 'The user said so.' });
const ANSWER = 'Reports are written as Markdown with a short summary first from now on. '.repeat(4);
let judged = 0;
function provider(ctx) {
  const all = ctx.messages.map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
  if (/严格审稿人/.test(all)) { judged++; ctx.text(RULE(/second page/.test(all) ? 'From the second page' : 'From this page')); return ctx.stop(); }
  ctx.text(/second page/.test(String(ctx.messages.findLast(m => m.role === 'user')?.content)) ? ANSWER + ' As the second page asked.' : ANSWER); return ctx.stop();
}
// A turn that this page did not start: the same request as another page would send, read to its end.
const elsewhere = (fx, sessionId, message) => new Promise((resolve, reject) => {
  const raw = JSON.stringify({ sessionId, message, cwd: fx.work });
  const req = http.request({ host: '127.0.0.1', port: fx.appPort, path: '/api/chat/stream', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw), 'x-wcw-token': fx.token } }, res => { res.resume(); res.on('end', resolve); });
  req.on('error', reject); req.end(raw);
});
const CARDS = `[...document.querySelectorAll('#messages .memory-proposal-card .memory-proposal-title')].map(n => n.textContent)`;

(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({ config: { newLook: false }, ok, prefix: 'ruyi-memory-card-', provider });
    await fx.setLens('classic');
    await fx.evaluate(`document.querySelector('#newSessionBtn')?.click(), true`);
    await fx.evaluate(`document.querySelector('#promptInput').focus(), true`);
    await fx.cdp.send('Input.insertText', { text: 'From now on reports are always written as Markdown with a short summary first.' });
    await fx.evaluate(`document.querySelector('#sendBtn').click(), true`);
    ok(await fx.waitForEval(`${CARDS}.join() === 'From this page'`), 'M1 after its own turn the page shows the card');
    ok(await fx.evaluate(`!!document.querySelector('#messages .message.assistant:last-of-type .memory-proposal-card, #messages .message.assistant .msg-main > .memory-proposal-card')`), 'M2 it stands under the answer');
    ok(judged === 1, 'M3 the provider was asked once, by the server (got ' + judged + ')');
    if (process.env.RUYI_SHOT) require('node:fs').writeFileSync(process.env.RUYI_SHOT, await fx.screenshot());
    const id = await fx.evaluate(`window.state.currentSession.id`), other = (await fx.request('POST', '/api/sessions', { title: 'The other thread', cwd: fx.work })).json.session.id;
    ok(await fx.waitForEval(`[...document.querySelectorAll('#railList .steward-board-thread')].some(n => n.textContent.includes('The other thread'))`), 'M4 the other thread is in the rail');
    await fx.evaluate(`[...document.querySelectorAll('#railList .steward-board-thread')].find(n => n.textContent.includes('The other thread')).querySelector('.steward-board-thread-title').click(), true`);
    ok(await fx.waitForEval(`window.state.currentSession?.id === ${JSON.stringify(other)}`), 'M5 it is open');
    await elsewhere(fx, other, 'From now on reports are always written as Markdown, says the second page.');
    ok(await fx.waitForEval(`${CARDS}.join() === 'From the second page'`), 'M6 a turn from elsewhere brings its card to the page that shows the thread');
    ok(judged === 2 && id !== other, 'M7 and was looked at once');
    ok(fx.exceptions.length === 0, 'M8 no error on the page ' + fx.exceptions.join(' | '));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { if (fx) await fx.close(); t.done(); }
})();
