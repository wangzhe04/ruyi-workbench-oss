'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { installPage } = require('../lib/page-dom');

test('Short, complete opening sentences in both languages', async () => {
  const { openingWords } = await import('../../ruyi-workbench/app/public/js/look-answers.js');
  assert.equal(openingWords('三张表都合好了。下边是明细。'), '三张表都合好了。');
  assert.equal(openingWords('好的。已经写好了。再看一遍。'), '好的。已经写好了。');
  assert.equal(openingWords('Done. I saved 3.2 MB. Details follow.'), 'Done. I saved 3.2 MB.');
  assert.equal(openingWords('Sales rose by 0.4%. More.'), 'Sales rose by 0.4%.');
  assert.equal(openingWords('文'.repeat(29) + '。'), '文'.repeat(29) + '。');
  assert.equal(openingWords('a'.repeat(59) + '.'), 'a'.repeat(59) + '.');
  for (const long of ['文'.repeat(30) + '。', 'a'.repeat(60) + '.', 'Incomplete', '是。未完', '']) assert.equal(openingWords(long), '');
});

test('The transcript keeps the journal actions and restores the original nodes when the look is turned off', async () => {
  const page = installPage();
  const { add, load } = page;
  const { furnishAnswers, presentMessage, openAnswer } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { setLocale } = await load('i18n.js');
  await setLocale('en-US');
  const domain = createSessionExperienceDomain({ openChangeDiff() {} });
  const box = add('div', 'messages', 'messages');
  const row = add('article', '', 'message assistant', box);
  const main = add('div', '', 'msg-main', row);
  const tool = add('details', '', 'tool-card', main);
  const bubble = add('div', '', 'bubble md', main);
  const p = add('p', '', '', bubble);
  const words = 'The data is ready. More details.';
  p.append(words);
  const link = add('a', '', '', p);
  const card = domain.turnSummaryCard({ turnSeq: 7, commands: 1,
    filesChanged: [
      { path: 'C:/a/old.txt', op: 'modify', revertible: true, entrySeq: 1 },
      { path: 'C:/a/one.txt', op: 'create', revertible: true, entrySeq: 2 },
      { path: 'C:/a/two.xlsx', op: 'create', reverted: true },
      { path: 'C:/a/gone.txt', op: 'delete', revertible: false },
    ] }, 'test');
  main.append(card);
  const bar = add('div', '', 'msg-actions', main);
  add('button', '', '', bar).textContent = 'Copy';
  add('details', '', 'privacy-copy-options', bar);
  const original = card.querySelectorAll('.turn-summary-file');
  const undo = original[1].querySelector('button.ts-undo');
  const moves = createMoves();
  furnishAnswers(moves);
  try {
    presentMessage(row);
    assert.equal(p.textContent, words);
    assert.equal(p.querySelector('.look-lead').textContent, 'The data is ready.');
    assert.equal(p.querySelector('a'), link);
    assert.equal(tool.dataset.lookStep, 'closed');
    main.querySelector('.look-progress button').click();
    assert.equal(tool.dataset.lookStep, 'open');
    assert.equal(main.querySelectorAll('.look-more').length, 1);
    assert.equal(card.querySelector('.turn-summary-body').hidden, false);
    assert.equal(card.querySelectorAll('.look-made .turn-summary-file').length, 2);
    assert.equal(card.querySelectorAll('.look-changes .turn-summary-file').length, 2);
    assert.equal(card.querySelector('.look-made button.ts-undo'), undo);
    assert.equal(original[2].querySelector('.ts-file-action'), null);
    assert.equal(original[3].querySelector('button.ts-undo'), null);
    assert.equal(original[2].querySelector('.look-ext').textContent, 'xlsx');
    assert.ok(original[1].querySelector('.look-file-details .ts-diff'));
    original[1].querySelector('.ts-diff').remove();
    original[1].querySelectorAll('.ts-file-action').forEach(button => button.remove());
    box.scrollTop = 800;
    box.scrollHeight = 1400;
    box.clientHeight = 600;
    page.rect = node => ({ top: node === row ? -625 : 0 });
    let released = 0;
    assert.equal(openAnswer(box, () => released++), true);
    assert.equal(box.scrollTop, 171);
    assert.equal(released, 1);
  } finally { moves.back(); }
  assert.equal(p.textContent, words);
  assert.equal(main.querySelector('.look-more'), null);
  assert.equal(bar.parentNode, main);
  assert.equal(original[1].querySelector('.ts-file-action, .ts-diff'), null);
  assert.equal(card.querySelector('.turn-summary-body').hidden, true);
  assert.equal(card.querySelector('button.ts-undo-all').textContent, 'Revert entire turn');
  assert.ok(original.every((file, i) => file === card.querySelectorAll('.turn-summary-file')[i]));
});
