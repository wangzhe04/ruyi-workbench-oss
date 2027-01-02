'use strict';
// 4.0, the page of a long day (long-day.browser, steward-delivery-history.browser): how much of a long result is drawn while it is folded, and how many earlier messages come with one press.
const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path'), { pathToFileURL } = require('node:url');
const load = name => import(pathToFileURL(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js', name)));
const lines = (n, text = 'a line of about forty characters, no more ') => Array.from({ length: n }, (_, i) => text + i).join('\n');

test('a folded result: a short one whole, of a long one its beginning, cut where a line ends', async () => {
  const { stewardFoldedText: folded } = await load('steward-conversation.js');
  for (const text of ['', null, 'one line', lines(25), 'x'.repeat(5000)]) assert.equal(folded(text), String(text ?? ''));
  const long = lines(400), cut = folded(long);
  assert.ok(cut.length >= 900 && cut.length < 2000 && cut.split('\n').length >= 20, String(cut.length));
  assert.ok(long.startsWith(cut.trimEnd()) && long[cut.trimEnd().length] === '\n', 'a beginning of the text, up to the end of a line');
});

test('a folded result: a block of code is there as a whole or not at all, and never left open', async () => {
  const { stewardFoldedText: folded } = await load('steward-conversation.js');
  const code = '```js\n' + lines(200, 'const value = 1; // ') + '\n```', after = '\n\n' + lines(200);
  const early = folded('First.\n\n' + code + after);
  assert.ok(early.includes(code) && !early.includes('characters, no more 150'), 'near the top: whole');
  const late = folded(lines(18) + '\n\n' + code + after);
  assert.ok(!late.includes('```') && late.includes('no more 17'), 'further down: not at all');
  const inner = '~~~\n```\n' + lines(60) + '\n```\n~~~';
  assert.ok(folded(inner + after).includes(inner), 'a fence of another kind does not end it');
  for (const nested of ['> ```js\n' + lines(60, '> a quoted line of code, long enough to count ') + '\n> ```', '- one\n  ```js\n' + lines(60, '  a line of code in a list, long enough to ') + '\n  ```', (code + '\n').replaceAll('\n', '\r\n')]) {
    const got = folded(nested + after); assert.ok(got.includes(nested.trimEnd()) && got.length < (nested + after).length / 1.3, 'in a quotation, in a list, with the line ends of Windows: ' + nested.slice(0, 12));
  }
  const quoted = '```md\n> ```\n' + lines(60) + '\n```'; assert.ok(folded(quoted + after).includes(quoted), 'a fence in a quotation does not end one outside of it');
  const deep = '```\n    ```\n' + lines(60) + '\n```'; assert.ok(folded(deep + after).includes(deep), 'nor does one that stands four spaces in');
  const indented = folded('    ```\n\n' + lines(400)); assert.ok(indented.length < 2000, 'four spaces in it is no fence, and nothing waits for its end');
  const open = '```\n' + lines(300); assert.equal(folded(open), open, 'one that is never closed');
});

test('a folded result: a link named at the end of the answer keeps its address', async () => {
  const { stewardFoldedText: folded } = await load('steward-conversation.js');
  const text = 'See [the list][one].\n\n' + lines(300) + '\n\n[one]: https://example.invalid/one\n[Two words]: <https://example.invalid/two> "Title"';
  const cut = folded(text); assert.ok(cut.length < 2200 && cut.endsWith('[one]: https://example.invalid/one\n[Two words]: <https://example.invalid/two> "Title"'));
  const example = folded('See [the list][one].\n\n' + lines(300) + '\n\n```md\n[one]: https://example.invalid/sample\n```\n\n[one]: https://example.invalid/one');
  assert.ok(example.endsWith('[one]: https://example.invalid/one') && !example.includes('/sample'), 'the address in an example is no address');
  const inside = folded('See [the list][one].\n\n' + lines(300) + '\n\n```md\n> ```\n[one]: https://example.invalid/sample\n```\n\n[one]:\n  https://example.invalid/one\n\nno address');
  assert.ok(inside.endsWith('[one]:\n  https://example.invalid/one'), 'on the line below its name, and not that of the example: ' + inside.slice(-90));
});

test('one press on "earlier": all that is asked for when it is light, as much as can be drawn at once when it is heavy, never nothing', async () => {
  const { earlierStep } = await load('turn-narrative.js');
  const light = Array.from({ length: 500 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'short ' + i }));
  assert.equal(earlierStep(light, 400, 120), 120); assert.equal(earlierStep(light, 30, 120), 30); assert.equal(earlierStep(light, 0, 120), 0); assert.equal(earlierStep(undefined, 0, 120), 0);
  const heavy = light.map(row => ({ ...row, content: 'x'.repeat(40000) })), step = earlierStep(heavy, 400, 120);
  assert.ok(step >= 12 && step < 60, String(step));
  let start = 500, presses = 0; while (start > 0) { const more = earlierStep(heavy, start, 120); assert.ok(more > 0); start -= more; presses += 1; } assert.ok(start === 0 && presses < 50, String(presses));
});

// His talk while the page stays open (steward-older.js; on the page: steward-older-rows.browser).
const rowOf = (kind, more = {}) => ({ kind, classList: { contains: name => name === 'steward-msg-' + kind }, dataset: { createdAt: 'x', ...more } });
const his = more => rowOf('ruyi', more), mine = more => rowOf('user', more);

test('rows that leave the page: the oldest, a few at a time, and never the last sixty', async () => {
  const { rowsToLeave, TALK_KEPT } = await load('steward-older.js'), all = () => true;
  assert.equal(TALK_KEPT, 60);
  const many = n => Array.from({ length: n }, () => his());
  assert.deepEqual(rowsToLeave(many(72), all), [], 'twelve more are no reason to begin');
  const rows = many(100), now = rowsToLeave(rows, all);
  assert.deepEqual(now, rows.slice(0, 6));
  assert.equal(rowsToLeave(many(61), all, true).length, 1, 'what has begun goes on to the end');
  assert.deepEqual(rowsToLeave(many(60), all, true), []);
  const waits = rows[2]; assert.ok(!rowsToLeave(rows, row => row !== waits).includes(waits), 'one that waits stays, those around it go');
  assert.equal(rowsToLeave(rows, row => row !== waits).length, 6);
  assert.deepEqual(rowsToLeave(rows, () => false), []);
});

test('rows that leave the page: what the person said goes with the answer to it', async () => {
  const { rowsToLeave } = await load('steward-older.js'), tail = Array.from({ length: 60 }, () => his()), all = () => true;
  const said = (n, more) => mine({ createdAt: '', sentAt: 'x', answeredAt: 't' + n, ...more });
  const talk = Array.from({ length: 20 }, (_, n) => [said(n), his({ createdAt: 't' + n })]).flat(), gone = rowsToLeave([...talk, ...tail], all);
  assert.deepEqual(gone, talk.slice(0, 6));
  assert.deepEqual(rowsToLeave([his(), ...talk, ...tail], all).length, 7, 'six would leave an answer without its question');
  const kept = talk[1]; assert.ok(!rowsToLeave([...talk, ...tail], row => row !== kept).includes(talk[0]), 'the answer waits: the question stays with it');
  const stored = row => Boolean(row.dataset.createdAt || row.dataset.answeredAt), lost = said(0, { answeredAt: undefined }), refused = his({ createdAt: undefined });
  const line = [said(100), said(101), lost, his({ createdAt: 't100' }), his({ createdAt: 't101' }), refused, ...talk, ...tail], after = rowsToLeave(line, stored);
  assert.deepEqual(after, [line[0], line[1], line[3], line[4], talk[0], talk[1]], 'three sentences waited in line, the last of them never arrived: it stays, and so does what says so');
  const held = line[4]; assert.ok(!rowsToLeave(line, row => stored(row) && row !== held).includes(line[1]), 'each goes with its own answer');
  assert.deepEqual(rowsToLeave([his(), his(), his(), his(), ...line.slice(0, 2), line[3], line[4], ...talk, ...tail], stored).length, 8, 'both answers go in the same step as what they answer');
  const last = [...Array.from({ length: 20 }, () => his()), mine()]; assert.ok(!rowsToLeave([...last, ...tail], all, true).includes(last.at(-1)), 'its answer is one of the sixty');
});

test('what the person said is known again by its own answer, also when that stands further down', async () => {
  const { answeredBefore } = await load('steward-away.js'), row = (answeredAt, below) => ({ dataset: { answeredAt }, nextElementSibling: below && { dataset: { createdAt: below } } });
  assert.equal(answeredBefore(row('t4', 't2'), 't3'), false, 'the row below answers the sentence before it'); assert.equal(answeredBefore(row('t4', 't2'), 't5'), true, 'the same words again, later');
  assert.equal(answeredBefore(row(undefined, 't2'), 't3'), true); assert.equal(answeredBefore(row(undefined, undefined), 't3'), false); assert.equal(answeredBefore(row(undefined, null), 't3'), false);
});

test('rows that come back: about thirty with one press, from the beginning of a round, until all are there', async () => {
  const { pieceOfTalk } = await load('steward-older.js'), at = n => new Date(Date.UTC(2027, 0, 2, 8, 0, n)).toISOString();
  const event = n => ({ role: 'user', meta: { origin: 'inbox' }, createdAt: at(n) }), says = (n, more = {}) => ({ role: 'assistant', steward: { say: 'x', ...more }, createdAt: at(n) });
  const talk = Array.from({ length: 100 }, (_, i) => [event(i * 2), says(i * 2 + 1)]).flat();
  const first = pieceOfTalk(talk, at(0), at(139)); assert.equal(first.piece.length, 60); assert.equal(first.piece[0].role, 'user'); assert.equal(first.piece.at(-1).createdAt, at(139)); assert.equal(first.till, at(79));
  const second = pieceOfTalk(talk, at(0), first.till), third = pieceOfTalk(talk, at(0), second.till); assert.equal(second.till, at(19)); assert.equal(third.piece.length, 20); assert.equal(third.till, '', 'that was all');
  assert.equal(pieceOfTalk(talk, at(100), at(139)).piece.length, 40, 'nothing from before this visit'); assert.deepEqual(pieceOfTalk([], at(0), at(5)), { piece: [], till: '' });
  const quiet = Array.from({ length: 100 }, (_, i) => [event(i * 2), says(i * 2 + 1, { quiet: i % 2 ? 1 : 0 })]).flat(); assert.equal(pieceOfTalk(quiet, at(0), at(199)).piece.length, 120, 'rounds in which nothing happened do not count');
});

test('a thread whose earlier part was opened: a piece of it goes each time it is drawn at its end', async () => {
  const { openedLess } = await load('turn-narrative.js');
  assert.equal(openedLess(null, 500, 120), null); assert.equal(openedLess(0, 500, 120), 120); assert.equal(openedLess(379, 500, 120), 499); assert.equal(openedLess(380, 500, 120), null); assert.equal(openedLess(0, 0, 120), null);
});
