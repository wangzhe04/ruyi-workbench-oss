'use strict';
// 3.5 (快1): the first word goes out at once, what follows is collected; one writer for a thread and for the steward.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const s = loadServerInternals(['createTurnEventWriter'], { withEval: true });

function open() {
  const sent = [], logged = s.__eval('(() => { const rows = []; logEvent = row => rows.push(row); return rows; })()');
  const res = { writableEnded: false, destroyed: false, write: line => sent.push(JSON.parse(line)) };
  return { sent, logged, res, ...s.createTurnEventWriter(res, () => 'sess_1') };
}
const said = rows => rows.map(row => [row.type, row.text].filter(Boolean).join(':'));

test('the first piece of a stretch is written at once, the rest as one', () => {
  const page = open();
  page.writeEvent({ type: 'assistant_delta', text: 'H' });
  assert.deepEqual(said(page.sent), ['assistant_delta:H']);
  page.writeEvent({ type: 'assistant_delta', text: 'el' }); page.writeEvent({ type: 'assistant_delta', text: 'lo' });
  assert.equal(page.sent.length, 1);
  page.flushDeltas();
  assert.deepEqual(said(page.sent), ['assistant_delta:H', 'assistant_delta:ello']);
});

test('thought, word and tool stay in their order, and each new stretch begins at once', () => {
  const page = open();
  for (const [type, text] of [['thinking_delta', 'a'], ['thinking_delta', 'b'], ['assistant_delta', 'c'], ['assistant_delta', 'd'], ['tool_use'], ['assistant_delta', 'e']]) page.writeEvent({ type, text });
  assert.deepEqual(said(page.sent), ['thinking_delta:a', 'thinking_delta:b', 'assistant_delta:c', 'assistant_delta:d', 'tool_use', 'assistant_delta:e']);
});

test('the time to the first word is noted once, and only for a word', () => {
  const page = open();
  page.writeEvent({ type: 'thinking_delta', text: 'a' });
  assert.equal(page.logged.length, 0);
  page.writeEvent({ type: 'assistant_delta', text: 'b' }); page.writeEvent({ type: 'tool_use' }); page.writeEvent({ type: 'assistant_delta', text: 'c' });
  assert.deepEqual(page.logged.map(row => [row.kind, row.sessionId, Number.isFinite(row.ms)]), [['turn_first_word', 'sess_1', true]]);
});

test('nothing is written after the end of the stream', () => {
  const page = open();
  page.writeEvent({ type: 'assistant_delta', text: 'a' }); page.writeEvent({ type: 'assistant_delta', text: 'b' });
  page.res.writableEnded = true;
  page.flushDeltas(); page.writeEvent({ type: 'done' });
  assert.equal(page.sent.length, 1);
});
