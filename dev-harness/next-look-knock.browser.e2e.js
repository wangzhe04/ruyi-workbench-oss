#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面5 in a real browser: one line above the box that knocks for other threads, in the new look (js/look-knock.js, js/ask-seats.js).
//   A the place is always there; somebody knocks and nothing moves; no list in the corner, no small card
//   B several: only those that wait for the person are counted; behind the number stand all of them
//   C answering from it: the card, what came of it is said in the same place, then the next one knocks; the words in the box stay
//   D put away: it stays in the list on the left; what is done is said, and looking at it is one press
//   E the steward's page: the line above his box, not for the thread beside him
//   F 900 and 375 pixels, night, English
const fs = require('fs'), path = require('path');
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { openAskingThreads, zh, en } = require('./lib/asking-threads');

const t = createRunner('NEXT LOOK KNOCK BROWSER');
const { ok } = t;
const [HOME, SCAN, SALES, DUTY, PAGES] = ['首页大图定稿', '清掉两年前的旧扫描件', '三张销售表合成周报', '元旦值班表', '产品页翻译'];

(async () => {
  let w = null;
  try {
    w = await openAskingThreads({ ok, prefix: 'ruyi-next-look-knock-' });
    const { fx, ids, piece, until, asked, pending, type, heard } = w;
    const shot = async name => { if (process.env.RUYI_SHOT_DIR) fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'knock-' + name + '.png'), await fx.screenshot()); };
    const line = () => piece(`const line = document.querySelector('.look-knock'); if (!line?.checkVisibility()) return null; const r = line.getBoundingClientRect(); return { text: [...line.children].filter(node => node.checkVisibility() && node.tagName !== 'I').map(node => node.textContent), mark: line.querySelector('.rail-mark')?.dataset.mark || '', top: Math.round(r.top), high: Math.round(r.height) }`);
    const knocks = (part, tries) => until(`document.querySelector('.look-knock')?.checkVisibility() && document.querySelector('.look-knock').textContent.includes(${JSON.stringify(part)})`, tries), click = selector => piece(`document.querySelector(${JSON.stringify(selector)}).click(); return true`);
    const places = () => piece(`return ['sessionTitle', 'promptInput', 'sendBtn'].map(id => $(id).getBoundingClientRect()).concat([...document.querySelectorAll('.message')].at(-1).getBoundingClientRect(), document.querySelector('.chat-pane .look-above').getBoundingClientRect()).map(r => [r.left, r.top, r.width, r.height].map(Math.round).join(' ')).join(' | ')`);
    const corner = () => piece(`return [...document.querySelectorAll('.prompt-dock:not([hidden]), .quiet-card, .modal-backdrop:not(.hidden)')].filter(node => node.checkVisibility()).length`);
    await fx.setLens('classic'); await w.press(SALES); await w.shown(SALES);
    await fx.resize(375, 780);
    await fx.evaluate(`import('/js/quiet-card.js').then(({ createQuietCard }) => {
      const cards = createQuietCard({ notifySettingsOf: () => ({ enabled: false }), api: async () => ({ ok: false }) });
      const due = { quiet: true, kind: 'reminder', notice: 'due' };
      cards.onFrame({ ...due, taskId: 'alone', ask: 'Standalone' });
      cards.onFrame({ ...due, taskId: 'linked', ask: 'Linked', sessionId: '${ids[HOME]}' });
      return true;
    })`);
    await knocks('Standalone'); await sleep(750); await click('.look-knock-more');
    const separate = await piece(`const rows = [...document.querySelectorAll('.look-queue-row')];
      return rows.length === 2 && rows.every(row => {
        const buttons = [...row.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        return buttons.length === 2 && buttons[0].width > 0 && buttons[0].right <= buttons[1].left && buttons[1].right <= innerWidth;
      })`);
    ok(separate, 'N1 Later and Close or Open occupy separate positions in the narrow list');
    await fx.escape(); await sleep(750); await click('.look-knock [data-focus^="later:"]');
    const reachable = await piece(`const button = document.querySelector('.look-knock-shut'), r = button.getBoundingClientRect();
      return button.checkVisibility() && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === button`);
    await click('.look-knock-shut');
    ok(reachable && await knocks('Linked'), 'N2 Close dismisses a standalone reminder after scheduling fails');
    await sleep(750); await click('.look-knock .act'); await fx.resize(1440, 900); await sleep(400);
    await piece(`$('promptInput').focus(); return 1`); await type('顺便把南京那两家老客户'); await sleep(200);

    /* ═════ A ═════ */
    const before = await places(), empty = await line(); w.run(DUTY, '两问'); await asked(DUTY); await knocks(DUTY); await sleep(300); await shot('one');
    const one = await line(); ok(empty === null && one.text.join('|') === `等你 1|${DUTY}|1 月 2 日谁值班？|${zh['look.knock.answer']}|${zh['look.side.shut']}` && one.mark === 'wait' && one.high === 36, `A1 how many wait, whose it is, what it asks, answer, put away (${JSON.stringify(one)})`);
    const after = await places(); ok(after === before && await corner() === 0 && await piece(`return document.activeElement.id + $('promptInput').value`) === 'promptInput顺便把南京那两家老客户', `A2 nothing has moved, nothing stands in the corner, and one writes on (${after === before ? after : before + ' → ' + after})`);

    /* ═════ B ═════ */
    w.run(SCAN, '删大'); await asked(SCAN); w.run(HOME, '图'); await asked(HOME); await knocks('还有 2 件'); w.run(PAGES, '好');
    await until(`document.querySelector('#railList li[data-session-id="${ids[PAGES]}"] .rail-word')?.dataset.word === 'done'`); await sleep(800); const more = await piece(`return document.querySelector('.look-knock-more').textContent`); ok(more === '等你 3', `B1 one more is done: it is not counted (${more})`);
    await click('.look-knock-more'); await sleep(200); await shot('list'); const rows = await piece(`return [...document.querySelectorAll('.look-queue > *')].map(row => row.tagName === 'HR' ? '—' : [row.querySelector('.rail-mark').dataset.mark, row.querySelector('.look-queue-name').textContent, row.querySelector('.look-queue-when').textContent.replace(/\\d+/, 'n'), row.querySelector('button').textContent].join())`);
    ok(rows.join(' | ') === [`wait,${DUTY},等了 n 秒,回答`, `wait,${SCAN},等了 n 秒,回答`, `wait,${HOME},等了 n 秒,回答`, '—', `done,${PAGES},做完了,去看`].join(' | '), `B2 all of them, in the order in which they came, and how long each has waited (${rows.join(' | ')})`);
    const over = await piece(`const r = document.querySelector('.look-queue').getBoundingClientRect(), k = document.querySelector('.look-knock').getBoundingClientRect(), says = [...document.querySelectorAll('.look-queue-says')].map(node => node.textContent); return { clear: Math.round(k.top - r.bottom), says: says[1] }`); ok(over.clear >= 0 && over.says === '要删掉「大录像.bin」，可能无法恢复', `B3 it lies above the line, and says of a deletion that it cannot be brought back (${JSON.stringify(over)})`);
    await fx.escape(); ok(await until(`$('promptInput') && !document.querySelector('.look-queue:not([hidden])')`) && (await pending()).length === 3, 'B4 Esc shuts it and answers nothing');

    /* ═════ C ═════ */
    await sleep(700); await click('.look-knock [data-focus^="do:"]'); await until(`card`); await sleep(750); await shot('card'); const top = await piece(`return [...card.querySelector('.look-card-from').children].map(node => node.textContent).join('|')`), low = await piece(`return document.querySelector('.look-knock').classList.contains('is-empty') && Math.round(document.querySelector('.chat-pane .composer-box').getBoundingClientRect().top - card.getBoundingClientRect().bottom) === 20`);
    ok(top === `${DUTY}|还有 2 件|${zh['look.side.shut']}` && low && await places() === before, `C1 the card: whose, how many more, 20 pixels above the box; the line is empty meanwhile and nothing has moved (${top})`);
    await click('.look-card [data-focus="choice0"]'); await until(`card?.querySelector('.look-asked-title span').textContent.includes('3 日')`); ok(await piece(`return document.activeElement === card`), 'C2 the second question in the same card, and the keyboard on the card, not on an answer');
    await fx.key('2', { keyCode: 50, text: '2' }); await sleep(100); await fx.key('2', { keyCode: 50, text: '2' }); await sleep(700);
    await piece("card.dispatchEvent(new KeyboardEvent('keydown', { key: '1', repeat: true, bubbles: true })); return true");
    await sleep(300);
    ok(await piece("return Boolean(card?.querySelector('.look-choice:not(:disabled)'))"), 'C2a holding a number cannot answer the next question');
    await fx.key('2', { keyCode: 50, text: '2' });
    await until(`!card && document.activeElement === $('promptInput')`); await fx.enter();
    ok(await piece(`return $('promptInput').value === '顺便把南京那两家老客户'`), 'C2b the next Enter leaves the original draft unsent');
    ok(await knocks(`${DUTY}：答了「李明」`, 100) && /1 月 2 日谁值班？: 陈晓/.test(await heard('李明')), 'C3 what came of it is said in the same place'); await shot('said');
    ok(await knocks(SCAN, 150) && (await line()).text.includes('等你 2') && await piece(`return document.activeElement.id + $('promptInput').value`) === 'promptInput顺便把南京那两家老客户', 'C4 then the next one knocks; the words in the box are still there, and so is the keyboard');

    /* ═════ D ═════ */
    await fx.resize(375, 780); await sleep(700);
    ok(await piece(`const shut = document.querySelector('.look-knock-shut'), r = shut.getBoundingClientRect(); shut.focus();
      return document.querySelector('.look-knock .act').checkVisibility() && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === shut`), 'D0 at 375 Close is reachable beside Answer');
    await fx.enter(); await sleep(90); await fx.enter();
    ok(await knocks(HOME) && (await line()).text.includes('等你 1') && (await pending()).length === 2 && await piece(`return document.querySelector('#railList li[data-session-id="${ids[SCAN]}"] .rail-word').dataset.word`) === 'wait', 'D1 put away: the next one knocks, nothing was answered, and in the list on the left it still waits; what is done is not counted');
    ok(await piece(`return document.activeElement === $('promptInput') && $('promptInput').value === '顺便把南京那两家老客户'`), 'D1a Enter twice on Close keeps the draft');
    await fx.resize(1440, 900);
    await sleep(700); await click('.look-knock-shut'); await knocks(PAGES); const done = await line(); ok(done.mark === 'done' && done.text[1].startsWith('做完了') && done.text.includes(zh['look.knock.go']), `D2 what is done, and the way there (${done.text.join('|')})`); await shot('done');
    await sleep(700); await click('.look-knock [data-focus^="do:"]'); ok(await w.shown(PAGES) && await knocks(DUTY) && !(await line()).text.some(text => /件/.test(text)), 'D3 one press leads there, and then it does not knock any more'); await sleep(700); await click('.look-knock-shut'); await until(`!document.querySelector('.look-knock')?.checkVisibility()`);
    w.run(DUTY, '两问'); await asked(DUTY); await knocks(DUTY); await w.press(DUTY); await w.shown(DUTY); ok(await until(`piece && !document.querySelector('.look-knock')?.checkVisibility()`), 'D4 in the thread itself it stands in the talk and does not knock');

    /* ═════ E ═════ */
    await w.press(SALES); await w.shown(SALES); await knocks(DUTY); await fx.setLens('steward');
    // In the return report a visible question already has its answers. In a fresh conversation it knocks again.
    await until(`$('stewardFeed').children.length`);
    await click('.look-steward-name .look-name'); await click('#stewardNewConversation');
    await until(`$('stewardFeed').textContent.includes(${JSON.stringify(zh['stewardShell.chat.newConversationDone'])})`);
    await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids[HOME]}"] .steward-board-thread-title').click(), true`); await until(`document.documentElement.hasAttribute('data-beside') && document.querySelector('#messages .look-asked')?.checkVisibility()`); await knocks(DUTY); await until(`document.querySelector('.look-knock').getAnimations().every(one => one.playState === 'finished')`); await shot('steward');
    const his = await piece(`const line = document.querySelector('.look-knock').getBoundingClientRect(), box = $('stewardComposer').getBoundingClientRect(); return { gap: Math.round(box.top - line.bottom), left: Math.round(line.left - box.left), more: document.querySelector('.look-knock-more')?.textContent || '' }`);
    ok(his.gap === 12 && his.left === 0 && his.more === '' && await corner() === 0, `E1 the same line above his box; the thread beside him and what is done do not knock (${JSON.stringify(his)})`);
    await sleep(700); await click('.look-knock [data-focus^="do:"]'); ok(await until(`card && Math.round($('stewardComposer').getBoundingClientRect().top - card.getBoundingClientRect().bottom) === 20`), 'E2 and the same card');
    await fx.resize(375, 780);
    ok(await piece(`return [$('stewardComposer'), card].every(node => {
      const r = node.getBoundingClientRect(); return r.width > 0 && r.left > 0 && Math.abs(r.left - (innerWidth - r.right)) < 1;
    })`), 'E2a the steward box and card have equal side margins at 375');
    await fx.resize(1440, 900);
    await fx.escape(); ok(await until(`!card && document.activeElement.id === 'stewardComposerInput'`), 'E3 Esc: the keyboard is in his box');

    /* ═════ F ═════ */
    await fx.setLens('classic'); w.run(PAGES, '多选'); await asked(PAGES); await knocks('还有 1 件');
    for (const [locale, theme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => { document.documentElement.setAttribute('data-theme', '${theme}'); return true; })`);
      for (const width of [900, 375]) {
        await fx.resize(width, width > 400 ? 800 : 780); await sleep(900); await shot(`${width}-${locale}`);
        const wrong = await piece(`const line = document.querySelector('.look-knock'), box = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(), above = document.querySelector('.chat-pane .look-above').getBoundingClientRect(), all = [...line.children].filter(node => node.checkVisibility()).map(node => [node.className, node.getBoundingClientRect()]), out = [];
          for (const [name, r] of all) if (r.left < 0 || r.right > innerWidth || r.bottom > box.top) out.push(name); for (const [i, [a, x]] of all.entries()) for (const [b, y] of all.slice(i + 1)) if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) out.push(a + ' on ' + b); if (Math.round(above.height) !== (${width} > 400 ? 48 : Math.round(above.height))) out.push('high ' + above.height); return out;`);
        await click('.look-knock-more'); await sleep(200); await shot(`${width}-${locale}-list`); const list = await piece(`const r = document.querySelector('.look-queue').getBoundingClientRect(); return [...document.querySelectorAll('.look-queue *')].filter(node => { const q = node.getBoundingClientRect(); return node.checkVisibility() && (q.right > innerWidth || q.left < 0); }).length + (r.top < 0 ? 1 : 0)`); await fx.escape();
        ok(!wrong.length && list === 0, `F ${width} ${locale} ${theme}: nothing lies on anything, nothing is out of the window (${wrong.join(' | ') || 'none'})`);
      }
    }
    await fx.resize(1440, 900); await w.goTo(DUTY);
    const remote = await piece(`$('promptInput').focus(); return piece.dataset.id`);
    await type('answer in progress'); await w.press(SALES); await w.shown(SALES);
    await knocks(DUTY);
    await piece(`const box = $('promptInput'); box.focus(); box.select(); return true`);
    await type('unsent draft');
    const focused = await piece(`const button = document.querySelector('.look-knock .act'); button.focus(); return button.dataset.focus`);
    await fx.request('POST', '/api/chat/answer', { sessionId: ids[DUTY], questionId: remote, answers: ['d2', 'd3'].map(questionId => ({ questionId, selectedOptionIds: ['cx'] })) });
    const returned = await until(`document.activeElement === $('promptInput')`);
    await sleep(90); await fx.enter(); await sleep(300);
    ok(focused === 'do:' + remote && returned && await piece(`return $('promptInput').value === 'unsent draft'`), 'G1 Enter after a focused notification settles keeps the unrelated draft');
    await w.press(DUTY); await w.shown(DUTY); await sleep(750);
    await piece(`$('promptInput').focus(); return true`); await fx.enter();
    ok(await until(`document.querySelector('.toast-tray, #toastTray')?.innerText.includes(${JSON.stringify(en['error.api.questionNotPending'])}) && $('promptInput').value === 'answer in progress'`, 80), 'G2 returning to the answered thread keeps the late answer out of the conversation');
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (w) await w.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
