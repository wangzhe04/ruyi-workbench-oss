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
  for (const long of ['文'.repeat(30) + '。', 'a'.repeat(60) + '.', 'Incomplete', '是。未完', 'OK.\nOne more.', '']) assert.equal(openingWords(long), '');
});

test('The transcript keeps the journal actions and restores the original nodes when the look is turned off', async () => {
  const page = installPage();
  const { add, load } = page;
  const { furnishAnswers, presentMessage, openAnswer, placeActivity } = await load('look-answers.js');
  const { createMoves } = await load('look-moves.js');
  const { createSessionExperienceDomain } = await load('session-experience.js');
  const { setLocale, t } = await load('i18n.js');
  await setLocale('en-US');
  const domain = createSessionExperienceDomain({ openChangeDiff() {} });
  const box = add('div', 'messages', 'messages');
  const above = add('div', '', 'look-above');
  const row = add('article', '', 'message assistant', box);
  const main = add('div', '', 'msg-main', row);
  const tool = add('details', '', 'tool-card', main);
  add('details', '', 'tc-detail', tool).open = true;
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
  const plain = add('button', '', '', add('details', '', 'privacy-copy-options', bar));
  plain.textContent = t('privacy.copy.plain');
  let copied = 0;
  plain.onclick = () => copied++;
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
    page.fire(main.querySelector('.look-progress button'), 'keydown', { key: 'Escape' });
    assert.equal(tool.dataset.lookStep, 'closed');
    assert.equal(document.activeElement, main.querySelector('.look-progress button'));
    assert.equal(main.querySelectorAll('.look-more').length, 1);
    const more = main.querySelector('.look-more');
    more.click();
    const option = document.querySelector('.look-answer-menu button');
    assert.equal(option.textContent, plain.textContent);
    option.click();
    assert.equal(copied, 1);
    assert.equal(document.activeElement, more);
    assert.equal(card.querySelector('.turn-summary-body').hidden, false);
    assert.equal(card.lastElementChild, card.querySelector('.turn-summary-head'));
    assert.equal(card.querySelector('.look-command').textContent, t('look.answer.commands.one'));
    assert.equal(card.querySelectorAll('.look-made .turn-summary-file').length, 2);
    assert.equal(card.querySelectorAll('.look-changes .turn-summary-file').length, 2);
    assert.equal(card.querySelector('.look-made button.ts-undo'), undo);
    assert.equal(original[2].querySelector('.ts-file-action'), null);
    assert.equal(original[3].querySelector('button.ts-undo'), null);
    assert.equal(original[2].querySelector('.look-ext').textContent, 'xlsx');
    assert.ok(original[1].querySelector('.look-file-details .ts-diff'));
    assert.ok(original[0].querySelector('.ts-file-actions .ts-diff'));
    const list = card.querySelector('.look-changes'), name = original[0].querySelector('.look-filename');
    list.open = true;
    name.click();
    page.fire(name, 'keydown', { key: 'Escape' });
    assert.equal(name.getAttribute('aria-expanded'), 'false');
    assert.equal(list.open, true);
    page.fire(name, 'keydown', { key: 'Escape' });
    assert.equal(list.open, false);
    assert.equal(document.activeElement, list.firstElementChild);
    original[1].querySelector('.ts-diff').remove();
    original[1].querySelectorAll('.ts-file-action').forEach(button => button.remove());
    Object.defineProperty(box, 'scrollHeight', { value: 1400 });
    box.clientHeight = 600;
    box.scrollTop = 800;
    page.rect = node => ({ top: node === row ? -780 : node === bubble ? -591 : 0, height: 32 });
    let released = 0;
    assert.equal(openAnswer(box, () => released++), true);
    assert.equal(box.scrollTop, 171);
    assert.equal(released, 1);
    box.clientHeight = 1360;
    page.rect = () => ({ top: 0, height: 32 });
    assert.equal(openAnswer(box, () => released++), true);
    assert.equal(box.scrollTop, 0);
    box.clientHeight = 600;
    page.rect = node => ({ top: node === bubble ? 880 : 0, height: 32 });
    assert.equal(openAnswer(box, () => released++), false);
    for (const [state, label] of [['turn-stopped', 'Stopped after 1 step'], ['error-card', '1 step'], ['state-pending', '1 step'], ['tc-status err', '1 step · 1 did not work']]) {
      const other = add('article', '', 'message assistant', box);
      const host = add('div', '', 'msg-main', other);
      const step = add('details', '', 'tool-card', host);
      add('span', '', state, state.startsWith('tc-') ? step : host);
      presentMessage(other);
      assert.equal(host.querySelector('.look-progress button').textContent, label);
      assert.equal(host.querySelector('[data-mark="done"]'), null);
    }
    const live = add('article', '', 'message assistant live-turn', box);
    const host = add('div', '', 'msg-main', live);
    const activity = add('div', 'turnActivityBar', 'turn-activity', above);
    const dot = add('span', '', 'ta-dot', activity);
    const clock = add('span', '', 'ta-parts', activity);
    const view = { action: 'Writing', text: 'Writing 47s' };
    placeActivity(activity, host, { turnActive: true, turnElapsedMs: 47000, phase: 'calling_tool', stepIndex: 3 }, view);
    assert.equal(host.firstElementChild, activity);
    assert.equal(view.head, 'Step 3 Writing');
    assert.equal(dot.dataset.mark, 'run');
    assert.equal(clock.dataset.elapsed, '47s');
    assert.equal(openAnswer(box, () => released++), false);
    placeActivity(activity, host, { turnActive: false });
    assert.equal(activity.parentNode, above);
    assert.equal(clock.dataset.elapsed, undefined);
    const restricted = domain.turnSummaryCard({ turnSeq: 8, filesChanged: [
      { path: 'C:/a/partial.md', op: 'modify', revertible: true, entrySeq: 2 }
    ] }, 'test');
    const limited = restricted.querySelector('.ts-undo-all');
    limited.textContent = 'Only recorded edits';
    const limitedRow = add('article', '', 'message assistant', box);
    add('div', '', 'msg-main', limitedRow).append(restricted);
    presentMessage(limitedRow);
    assert.equal(limited.textContent, 'Only recorded edits');
  } finally { moves.back(); }
  assert.equal(p.textContent, words);
  assert.equal(main.querySelector('.look-more'), null);
  assert.equal(bar.parentNode, main);
  assert.equal(card.firstElementChild, card.querySelector('.turn-summary-head'));
  assert.equal(original[1].querySelector('.ts-file-action, .ts-diff'), null);
  assert.equal(card.querySelector('.turn-summary-body').hidden, true);
  assert.equal(card.querySelector('button.ts-undo-all').textContent, 'Revert entire turn');
  assert.ok(original.every((file, i) => file === card.querySelectorAll('.turn-summary-file')[i]));
});
