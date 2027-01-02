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
