'use strict';
// 3.5 (快1): the page never reads the history kept for the model, so no reading of a thread asks for it. A thread of 2,000
// messages carries megabytes of it. The route itself still gives it to whoever asks without a view (tests, scripts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { pathToFileURL } = require('node:url');
const JS = path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js');

test('every reading of a whole thread by the page names its view', () => {
  const bare = [];
  // A call that is only the address of a thread: no second argument (that is a change), nothing after the id (that is another route).
  const call = /\bapi(?:\.conditional)?\(\s*(`\/api\/sessions\/\$\{[^`/?]*\}`|'\/api\/sessions\/(?:steward)?'(?:\s*\+\s*(?:encodeURIComponent\(\w+\)|\w+))?)\s*\)/g;
  for (const name of fs.readdirSync(JS).filter(file => file.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(JS, name), 'utf8');
    for (const [, address] of text.matchAll(call)) bare.push(`${name}: ${address}`);
  }
  assert.deepEqual(bare, []);
});

test('after a turn the page asks for the rest only, and never for the history of the model', async () => {
  globalThis.window ||= globalThis;
  const page = await import(pathToFileURL(path.join(JS, 'chat-stream-runtime.js')).href);
  const messages = [{ id: 'a' }, { id: 'b' }];
  assert.equal(page.sessionRefetchPath('s', { messages }), '/api/sessions/s?view=transcript');
  page.rememberMessagesStamp(messages, 'm1.2.abc');
  assert.equal(page.sessionRefetchPath('s', { messages }), '/api/sessions/s?fromIndex=2&prefixStamp=m1.2.abc&view=transcript');
  // The whole thread came back (the server could not vouch for the beginning): its mark is kept, so the next question is small again.
  const whole = { ok: true, session: { messages: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, messagesStamp: 'm1.3.def' };
  const got = await page.fetchSessionAfterTurn(async () => whole, 's', { messages });
  assert.deepEqual(page.knownMessagesFor(got.session), { count: 3, stamp: 'm1.3.def' });
});
