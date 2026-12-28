#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面4 in a real browser: what the program asks and what it wants to be allowed, in the new look (js/ask-seats.js, js/ask-card.js).
//   A a question with three pictures in the open thread: it stands at the end of the talk, nothing opens by itself, the keyboard stays in the box; the pictures, larger; one press
//   B two questions: the second one in the same place, a hurried press does not reach it; words from the large box; several choices
//   C a deletion: the red sentence first, the names in a box that ends in the middle of a line, two answers of the same width; 1, 2 and Enter allow nothing; words are a no
//   D another thread: the card above the box, the words in the box stay; Esc shuts it and answers nothing; the thread is one press away
//   E after a reload, when its time runs out, when it was answered elsewhere, the steward's column, the page of today in between
//   F 1180, 900, 375 pixels, night, English: nothing out of the window, nothing cut
const fs = require('fs'), path = require('path');
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { COMMAND, LARGE, SCANS, en, openAskingThreads, zh } = require('./lib/asking-threads');

const t = createRunner('NEXT LOOK ASKS BROWSER');
const { ok } = t;
const [HOME, SCAN, SALES, DUTY, PAGES] = ['首页大图定稿', '清掉两年前的旧扫描件', '三张销售表合成周报', '元旦值班表', '产品页翻译'];

const BOX = { wide: ['own', 'ownOnly', 'pick', 'above', 'insteadBox', 'insteadFiles'], narrow: ['ownShort', 'ownOnly', 'pick', 'above', 'insteadShort'] };   // js/ask-seats.js boxWords

(async () => {
  let w = null;
  try {
    w = await openAskingThreads({ ok, prefix: 'ruyi-next-look-asks-' });
    const { fx, ids, dirs, piece, until, goTo, type, heard, asked, pending } = w, key = (name, code, text = '') => fx.key(name, { keyCode: code, text });
    const shot = async name => { if (process.env.RUYI_SHOT_DIR) fs.writeFileSync(path.join(process.env.RUYI_SHOT_DIR, 'asks-' + name + '.png'), await fx.screenshot()); };
    const click = selector => piece(`document.querySelector(${JSON.stringify(selector)}).click(); return true`), gone = () => until(`!piece`);
    const scans = () => fs.readdirSync(path.join(dirs[SCAN], '扫描件')).length;
    await fx.setLens('classic'); await w.press(HOME); await w.shown(HOME); await piece(`$('promptInput').focus(); return 1`);

    /* ═════ A three pictures ═════ */
    w.run(HOME, '图'); await until(`piece?.querySelectorAll('.look-pic > img').length === 3`); await sleep(750); await shot('question');
    const first = await piece(`const pics = [...piece.querySelectorAll('.look-pic')].map(one => one.getBoundingClientRect()), box = $('messages'), title = piece.querySelector('.look-asked-title').getBoundingClientRect(), bubble = [...document.querySelectorAll('.message.assistant .bubble')].at(-1).getBoundingClientRect();
      return { last: box.lastElementChild.contains(piece), window: document.querySelectorAll('.modal-backdrop:not(.hidden), .prompt-dock:not([hidden])').length, focus: document.activeElement.id, wide: pics.map(r => Math.round(r.width)), level: new Set(pics.map(r => Math.round(r.top))).size, seen: piece.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom,
        left: Math.round(title.left - bubble.left), twice: [...document.querySelectorAll('.narrative-question')].filter(node => node.checkVisibility()).length, says: $('promptInput').placeholder, title: piece.querySelector('.look-asked-title').textContent, hint: piece.querySelector('.look-asked-hint').textContent }`);
    ok(first.last && first.window === 0 && first.focus === 'promptInput' && first.seen && first.left === 0 && first.twice === 0, `A1 it stands at the end of the talk, once; no window opens, the keyboard stays in the box (${JSON.stringify(first)})`);
    ok(first.wide.length === 3 && first.wide.every(px => px >= 190) && first.level === 1 && first.title === '首页用哪一版大图？' && first.hint === zh['look.ask.onePicture'], 'A2 three pictures side by side, 190 pixels and wider, under the question');
    ok(first.says === zh['look.ask.own'], 'A3 the box says that it answers, too');
    await click('.look-asked [data-focus="larger"]'); await sleep(200); await shot('larger');
    const large = await piece(`const pics = [...document.querySelectorAll('.look-larger .look-pic')].map(one => one.getBoundingClientRect());
      return { all: pics.map(r => Math.round(r.width)), take: document.querySelectorAll('.look-larger .look-even').length,
        row: innerWidth === 1440 && pics.every((r, i) => r.top === pics[0].top && r.left >= (i ? pics[i - 1].right : 0) && r.right <= innerWidth) }`);
    ok(large.all.length === 3 && large.all.every(px => px > first.wide[0] * 1.8) && large.take === 3, `A4 larger, each with its own word to take it (${JSON.stringify(large)})`);
    ok(large.all.length === 3 && large.row, 'A4a at 1440 the three enlarged pictures fit side by side');
    await fx.resize(375, 780); await shot('larger-375');
    ok(await piece(`const body = document.querySelector('.look-larger .modal-body'), pics = [...body.querySelectorAll('figure')].map(node => node.getBoundingClientRect());
      return pics.length === 3 && body.scrollWidth <= body.clientWidth && pics.every((r, i) => r.width > 0 && r.left >= 0 && r.right <= innerWidth && (!i || r.top >= pics[i - 1].bottom))`),
      'A4b at 375 the three enlarged pictures and captions stack without horizontal scrolling');
    await fx.resize(1440, 900);
    await fx.escape(); ok(await until(`!document.querySelector('.look-larger')`) && (await pending()).length === 1, 'A5 Esc shuts the pictures and answers nothing');
    await piece(`$('promptInput').focus(); return 1`); await key('ArrowUp', 38); const up = await piece(`return document.activeElement.dataset.focus`); await key('ArrowRight', 39); const right = await piece(`return document.activeElement.dataset.focus`);
    await sleep(700); ok(up === 'choice0' && right === 'choice1' && await piece(`return getComputedStyle(piece.querySelectorAll('.look-choice-text > b')[1], '::after').content !== '""'`), `A6 from the empty box upwards to the choices, sideways among them, and there they have figures (${up}, ${right})`);
    await key('2', 50, '2'); ok(await gone() && /"客户合影"/.test(await heard('客户合影')) && await piece(`return document.activeElement.id`) === 'promptInput', 'A7 the figure answers; the piece is gone and the keyboard is back in the box');

    /* ═════ B one after the other ═════ */
    await goTo(DUTY, '两问'); const place = () => piece(`const title = piece.querySelector('.look-asked-title').getBoundingClientRect(), one = piece.querySelector('.look-choice').getBoundingClientRect(); return [title.top, one.top, one.height].map(Math.round).join()`), at = await place();
    await click('.look-asked [data-focus="choice0"]'); await until(`piece.querySelector('.look-asked-title span').textContent.includes('3 日')`); await click('.look-asked [data-focus="choice0"]'); await sleep(400);
    ok(await place() === at && await piece(`return piece.querySelector('small').textContent`) === '第 2 问，共 2 问' && (await pending()).length === 1, `B1 the second question stands where the first one was, and a hurried press does not reach it (${at})`);
    await sleep(400); await piece(`$('promptInput').focus(); return 1`); await type('让王芳来'); await sleep(900); await fx.enter();
    const both = await heard('让王芳来'); ok(await gone() && /"answer":\["陈晓"\]/.test(both) && /"otherText":"让王芳来"/.test(both), 'B2 words in the large box are the answer to the question one is at; the one before keeps its own');
    await goTo(PAGES, '多选'); const none = await piece(`return piece.querySelector('[data-focus="done"]').disabled`); await click('.look-asked [data-focus="choice0"]'); await click('.look-asked [data-focus="choice2"]'); await click('.look-asked [data-focus="done"]');
    ok(none && await gone() && /"answer":\["上海","宁波"\]/.test(await heard('上海')), 'B3 several choices are sent by a word of their own');

    await goTo(HOME, '选图');
    await click('.look-asked [data-focus="choice0"]'); await click('.look-asked [data-focus="larger"]'); await sleep(700);
    await click('.look-larger [data-focus="take1"]'); await sleep(700);
    ok(await piece('return piece?.querySelectorAll(".look-choice[aria-pressed=true]").length === 2') && (await pending()).length === 1, 'B4 choosing a larger picture keeps both selections pending');
    await click('.look-asked [data-focus="done"]');
    ok(await gone() && /"answer":\["航拍版","纯色版"\]/.test(await heard('航拍版')), 'B5 confirming sends the two choices together');

    /* ═════ C a request ═════ */
    await goTo(SCAN, '删大'); await shot('permit');
    const parts = await piece(`return [...piece.children].map(one => [one.classList[0], one.textContent])`), pair = await piece(`return [...piece.querySelectorAll('.look-pair button')].map(one => { const r = one.getBoundingClientRect(); return [one.textContent, Math.round(r.width), Math.round(r.height), getComputedStyle(one).backgroundColor, getComputedStyle(one).fontWeight].join() })`);
    ok(parts[0][1] === `要删掉「${LARGE}」` && parts[1][0] === 'look-asked-lost' && parts[1][1] === '不进回收站，如意可能无法恢复。', `C1 what will happen, then a red warning about recovery (${JSON.stringify(parts.slice(0, 2))})`);
    ok(pair.length === 2 && pair[0].startsWith('不删,') && pair[1].startsWith('删掉,') && pair[0].slice(2) === pair[1].slice(2) && await piece(`return piece.querySelector('.look-asked-hold').textContent`) === '获准后才会删除。', `C2 two answers of the same size and colour, no before yes (${pair.join(' | ')})`);
    await piece(`$('promptInput').focus(); return 1`); await key('ArrowUp', 38); await key('1', 49, '1'); await key('2', 50, '2'); await key('ArrowRight', 39); const on = await piece(`return document.activeElement.dataset.answer`); await key('1', 49, '1'); await key('2', 50, '2'); await fx.enter(); await sleep(500);
    ok(on === 'yes' && fs.existsSync(path.join(dirs[SCAN], LARGE)) && (await pending()).length === 1 && await piece(`return piece.querySelector('.look-asked-hold').textContent`) === zh['look.ask.notEnter'], 'C3 1, 2 and Enter allow nothing, also on the button itself; it says how one does it');
    await piece(`$('promptInput').focus(); return 1`); await type('先挪到一个文件夹里'); await fx.enter(); await sleep(900);
    ok(await piece(`return $('promptInput').value`) === '先挪到一个文件夹里' && (await pending()).length === 1 && await piece(`return document.querySelector('.toast-tray, #toastTray').innerText`).then(text => text.includes('「不删」') && text.includes('「删掉」')), 'C4 words instead of a press: it says first that they will be a no, and they stay in the box');
    await piece(`$('promptInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true })); return true`);
    await sleep(250);
    ok((await pending()).length === 1 && await piece(`return $('promptInput').value === '先挪到一个文件夹里'`), 'C4a held Enter cannot confirm the warning after 900 ms');
    await fx.enter(); ok(await gone() && (await heard('先挪到一个文件夹里')).includes('"ok":false') && fs.existsSync(path.join(dirs[SCAN], LARGE)), 'C5 the same words again: a no with this reason. The file is still there');
    await goTo(SCAN, '删大'); await piece(`piece.querySelector('[data-answer="yes"]').focus(); return 1`); await key(' ', 32, ' ');
    let left = true; for (let i = 0; i < 60 && left; i++) { await sleep(100); left = fs.existsSync(path.join(dirs[SCAN], LARGE)); } ok(!left && await gone(), 'C6 the space bar on the button says yes');
    await goTo(SCAN, '删'); const names = await piece(`return { title: piece.querySelector('.look-asked-title').textContent, seen: piece.querySelectorAll('.look-names > span').length, cut: piece.querySelectorAll('.look-names > span')[1].textContent, red: Boolean(piece.querySelector('.look-asked-lost')), note: piece.querySelector('.look-asked-note').textContent }`);
    ok(await piece(`return /其他文件.*无法撤销/.test(piece.querySelector('[data-focus="thread"]').parentElement.textContent)`), 'C6a the thread grant warns about other files and irreversible changes');
    ok(names.title === `要删掉「扫描件」里的 ${SCANS.length} 个文件` && names.seen === 6 && /…/.test(names.cut) && names.cut.endsWith('盖章版）.pdf') && !names.red && names.note === zh['look.ask.kept'], `C7 the names, six at first; a long one keeps its end; what the program keeps is not red (${JSON.stringify(names)})`);
    ok(await piece(`const fold = piece.querySelector('details.look-asked-lasting'); return fold && !fold.open && fold.firstChild.textContent === ${JSON.stringify(zh['look.ask.lasting'])} && !fold.querySelector('input:checked')`), 'C7b automatic permissions start folded and unchecked');
    await click('.look-asked [data-focus="lasting"]'); await sleep(700);
    const scopes = await piece('const tick = name => piece.querySelector("[data-focus=" + name + "]"); tick("always").click(); const both = tick("thread").checked && tick("always").checked; return both && piece.querySelector(".look-asked-lasting").open');
    await click('.look-asked [data-focus="lasting"]'); await sleep(700);
    const reopened = await piece(`const fold = piece.querySelector('.look-asked-lasting'), empty = () => !piece.querySelector('.look-asked-lasting input:checked');
      return new Promise(resolve => {
        fold.addEventListener('toggle', () => {
          piece.querySelector('[data-focus=thread]').parentElement.click();
          const cleared = empty();
          piece.querySelector('[data-focus=always]').click();
          resolve({ cleared, guarded: empty() });
        }, { once: true });
        fold.querySelector('summary').click();
      })`);
    ok(scopes && reopened.cleared && scans() === SCANS.length, 'C7a clearing the thread grant clears the saved rule choice as well');
    ok(reopened.guarded, 'C7c a hurried click cannot add the grants back');
    await click('.look-asked [data-focus="lasting"]');
    await click('.look-asked [data-focus="all"]'); await sleep(700); await shot('names');
    const all = await piece(`const box = piece.querySelector('.look-names').getBoundingClientRect(), rows = [...piece.querySelectorAll('.look-names > span')].map(one => one.getBoundingClientRect()), last = rows.find(r => r.top < box.bottom - 1 && r.bottom > box.bottom + 1), does = piece.querySelector('.look-asked-does').getBoundingClientRect(), talk = $('messages').getBoundingClientRect(); return { all: rows.length, half: last ? Math.round((box.bottom - last.top) / last.height * 100) : 0, high: Math.round(box.height), seen: does.bottom <= talk.bottom }`);
    ok(all.all === SCANS.length && all.half > 20 && all.half < 80 && all.high <= 194 && all.seen, `C8 all of them in a box whose last line is cut, and the two answers stay in sight (${JSON.stringify(all)})`);
    await click('.look-asked [data-answer="no"]'); ok(await gone() && scans() === SCANS.length, 'C9 no: every file is still there');
    await goTo(DUTY, '下载');
    const download = await piece(`return [piece.querySelector('.look-asked-lost')?.textContent, piece.textContent]`);
    ok(download[0] === zh['look.ask.lost.sent'] && !download[1].includes(zh['look.ask.kept']), 'C10 a local checkpoint cannot recall the query');
    await click('.look-asked [data-answer="no"]'); await gone();
    await goTo(SCAN, '覆盖');
    ok(await piece(`return piece.querySelector('.look-asked-note')?.innerText.includes(${JSON.stringify(zh['look.ask.overwrite'])})`), 'C11 replacement is visible before expanding details');
    await click('.look-asked [data-answer="no"]'); await gone();
    await goTo(PAGES, '脚本'); await click('.look-asked [data-focus="raw"]');
    ok(await piece(`return !piece.querySelector('.look-pre').textContent.includes('print(42)') && piece.querySelector('.is-raw').textContent.includes('print(42)')`), 'C12 expanded details reveal the end of a long script');
    await sleep(700); await click('.look-asked [data-answer="no"]'); await gone();

    /* ═════ D another thread ═════ */
    await w.press(SALES); await w.shown(SALES); await piece(`$('promptInput').focus(); return 1`); await type('顺便把南京那两家老客户'); w.run(SCAN, '命令'); const command = await asked(SCAN); await sleep(800);
    ok(await piece(`return !piece && !card && !document.querySelector('.modal-backdrop:not(.hidden)') && document.activeElement.id === 'promptInput'`), 'D1 another thread asks: nothing lies over the talk, the keyboard stays');
    const openCard = id => fx.evaluate(`document.dispatchEvent(new CustomEvent('ruyi:open-prompt', { detail: { id: '${id}' } })), true`);
    await openCard(command.id); await until(`card`); await sleep(750); await shot('card');
    const lies = await piece(`const r = card.getBoundingClientRect(), box = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(); return { above: Math.round(box.top - r.bottom), out: Math.round(box.left - r.left), from: card.querySelector('.look-card-go').textContent, focus: document.activeElement === card, words: $('promptInput').value, pre: card.querySelector('.look-pre').textContent }`);
    ok(lies.above === 20 && lies.out === 24 && lies.from === SCAN && lies.focus && lies.words === '顺便把南京那两家老客户' && lies.pre === COMMAND, `D2 the card, 20 pixels above the box: whose it is, the command to the letter, and the words in the box are kept (${JSON.stringify(lies)})`);
    await key('1', 49, '1'); await key('2', 50, '2'); await fx.enter(); await sleep(400); await fx.escape();
    ok(await until(`!card && document.activeElement.id === 'promptInput'`) && (await pending()).some(iv => iv.id === command.id) && scans() === SCANS.length, 'D3 1, 2 and Enter do nothing there; Esc shuts it, answers nothing, and the keyboard is in the box again');
    await openCard(command.id); await until(`card`); await click('.look-card-go'); ok(await w.shown(SCAN) && await until(`!card && piece?.dataset.id === '${command.id}'`), 'D4 its name leads to the thread, and there it stands in the talk');
    await w.press(SALES); await w.shown(SALES); await openCard(command.id); await until(`card`); await sleep(750); await click('.look-card [data-answer="no"]');
    ok(await until(`!card`) && (await until(`document.querySelector('.look-knock')?.textContent.includes(${JSON.stringify(SCAN + '：')}) ? 1 : 0`)) && await piece(`return $('promptInput').value`) === '顺便把南京那两家老客户', 'D5 answered there: it says so, and one is still where one was, with the same words');
    await piece(`$('promptInput').value = ''; $('promptInput').dispatchEvent(new Event('input', { bubbles: true })); return 1`);

    /* ═════ E in between ═════ */
    await goTo(HOME, '图'); const before = await piece(`return piece.dataset.id`); await fx.reload(); await fx.setLens('classic'); await w.press(HOME); await w.shown(HOME);
    ok(await until(`piece?.dataset.id === '${before}' && piece.querySelectorAll('.look-pic > img').length === 3`), 'E1 after a reload it stands there again');
    const focused = await piece(`piece.querySelector('[data-focus="choice1"]').focus(); return piece.contains(document.activeElement)`);
    await fx.request('POST', '/api/chat/answer', { sessionId: ids[HOME], questionId: before, answers: [{ questionId: 'q', selectedOptionIds: ['air'] }] }); ok(await until(`!piece`), 'E2 answered in another window: it goes');
    ok(focused && await piece(`return document.activeElement.id`) === 'promptInput', 'E2a focus returns to the box when the answer event removes the focused question');
    await goTo(DUTY, '两问'); await click('.look-asked [data-focus="choice1"]'); await until(`piece.querySelector('.look-asked-title span').textContent.includes('3 日')`);
    await fx.request('POST', '/api/config', { newLook: false }); await fx.evaluate(`import('/js/util.js').then(m => { window.state.config.newLook = false; m.announceConfigChanged('test'); return true; })`);
    ok(await until(`!piece && document.querySelector('.modal-backdrop.ask-modal')`), 'E3 the page of today, chosen while something waits: the window of today opens');
    await fx.evaluate(`import('/js/util.js').then(m => { window.state.config.newLook = true; m.announceConfigChanged('test'); return true; })`);
    ok(await until(`!document.querySelector('.modal-backdrop.ask-modal') && piece?.querySelector('.look-asked-title span').textContent.includes('3 日')`), 'E4 and back: no window, and the first answer is still known');
    await fx.setLens('steward'); await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids[DUTY]}"] .steward-board-thread-title').click(), true`);
    ok(await until(`(() => { const side = document.querySelector('.steward-drawer .look-asked'); return side && side.checkVisibility() && !$('stewardDrawerAsk').checkVisibility() && side.querySelector('.look-asked-title span').textContent.includes('3 日'); })()`), 'E5 the steward: the same piece in the column, at the same question'); await sleep(750); await shot('column');
    await click('.steward-drawer .look-asked [data-focus="choice1"]'); ok(/"1 月 2 日谁值班？: 李明\\n1 月 3 日谁值班？: 李明"/.test(await heard('李明\\n')), 'E6 answered there, both of them');

    /* ═════ F widths, night, English ═════ */
    await fx.setLens('classic'); await goTo(HOME, '图'); w.run(SCAN, '删'); const other = await asked(SCAN);
    const wrong = () => piece(`const all = [...(card || piece).querySelectorAll('button, p, h3, textarea, .look-names, .look-pre')].filter(node => node.checkVisibility()); return all.filter(node => { const r = node.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1 || !node.matches('.look-names, .look-pre, textarea') && node.scrollWidth > node.clientWidth + 1; }).map(node => node.className || node.tagName).concat(all.filter(node => node.matches('button') && node.getBoundingClientRect().height < 32).map(node => 'low ' + node.className))`);
    for (const [locale, theme] of [['zh-CN', 'light'], ['en-US', 'dark']]) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => { document.documentElement.setAttribute('data-theme', '${theme}'); return true; })`);
      for (const width of [1180, 900, 375]) {
        await fx.resize(width, width > 400 ? 800 : 780); await sleep(300); await shot(`${width}-${locale}`); const talk = await wrong(); const cutBox = await piece(`const box = $('promptInput'), style = getComputedStyle(box), pen = document.createElement('canvas').getContext('2d'); pen.font = [style.fontWeight, style.fontSize, style.fontFamily].join(' '); const room = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight); return [box.placeholder, ...${JSON.stringify(BOX[width > 760 ? 'wide' : 'narrow'].map(key => (locale === 'en-US' ? en : zh)['look.ask.' + key]))}].filter(text => pen.measureText(text).width > room).concat(room > 60 ? [] : ['no room'])`); ok(!cutBox.length, `F ${width} ${locale}: no sentence that may stand in the box is cut (${cutBox.join(' | ') || 'none'})`); await openCard(other.id); await until(`card`); await sleep(300); await shot(`${width}-${locale}-card`); const over = await wrong(), low = await piece(`const r = card.getBoundingClientRect(); return r.top >= 0 && r.bottom <= document.querySelector('.composer-box').getBoundingClientRect().top - 19`);
        if (width === 375) {
          const gaps = await piece(`return [document.querySelector('.chat-pane .composer-box'), card].flatMap(node => {
            const r = node.getBoundingClientRect(); return [Math.round(r.left), Math.round(innerWidth - r.right)];
          })`);
          ok(gaps.join() === '16,16,8,8', `F 375 ${locale} equal margins for the box and the card (${gaps})`);
          await click('.look-card [data-focus="lasting"]');
          const aligned = await piece(`const lines = [...card.querySelectorAll('.look-tick-line')]; return lines.length === 2 && lines.every(line => {
            const box = line.firstChild.getBoundingClientRect(), text = line.lastChild.getBoundingClientRect();
            return box.height > 0 && Math.abs(box.top + box.height / 2 - text.top - parseFloat(getComputedStyle(line).lineHeight) / 2) < 1;
          })`);
          ok(aligned, `F 375 ${locale} each checkbox sits beside the first line`);
          if (locale === 'zh-CN') {
            await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('en-US'))`);
            const labels = await piece(`return ['.look-card-from > :last-child', '[data-focus="raw"]', '[data-answer="no"]', 'details[open] summary'].map(selector => card?.querySelector(selector)?.textContent)`);
            ok(labels.join() === [en['look.side.shut'], en['look.ask.raw'], en['look.ask.no.delete'], en['look.ask.lasting']].join(), 'F changing language updates the open card and keeps the options expanded');
          }
          await click('.look-card [data-focus="lasting"]');
        }
        await fx.escape();
        ok(!talk.length && !over.length && low, `F ${width} ${locale} ${theme}: nothing out of the window, nothing cut, nothing too low to press (${[...talk, ...over].join(' | ') || 'none'})`);
      }
      if (locale === 'en-US') ok(await piece(`return piece.querySelector('.look-asked-hint').textContent`) === en['look.ask.onePicture'], 'F English, without a word of Chinese of ours');
    }
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (w) await w.close({ keepRoot: t.failures > 0 }); }

  // E7: its time runs out. A small limit, a world of its own.
  let v = null;
  try {
    v = await openAskingThreads({ ok, prefix: 'ruyi-next-look-late-', config: { permissionTimeoutMs: 9 * 1000, questionTimeoutMs: 9 * 1000 }, threads: [SCAN, SALES] });
    await v.fx.setLens('classic'); await v.press(SALES); await v.shown(SALES); await v.fx.resize(375, 780);
    v.run(SCAN, '删大'); await v.until(`document.querySelector('.look-knock-left')?.textContent`, 60);
    ok(await v.piece(`const line = document.querySelector('.look-knock'), timer = line.querySelector('.look-knock-left')?.getBoundingClientRect();
      return timer && ['.act', '.look-knock-shut'].every(selector => {
        const button = line.querySelector(selector), r = button.getBoundingClientRect();
        return r.height >= 32 && r.left >= timer.right && r.right <= innerWidth && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === button;
      })`), 'E7a at 375 the countdown leaves both Answer and Close reachable');
    await v.fx.resize(1440, 900); await v.goTo(SCAN); const says = await v.until(`/秒/.test(piece?.querySelector('.look-asked-hold').textContent) && piece.querySelector('.look-asked-hold').textContent`, 100); ok(/^还剩 \d 秒。超时拒绝，暂停可延长。$/.test(says), `E7 it says how long it still waits, and what comes then (${says})`);
    ok(await v.until(`!piece`, 400) && fs.existsSync(path.join(v.dirs[SCAN], LARGE)), 'E8 nobody answered: that was a no, and the file is there');
    ok(v.fx.exceptions.length === 0, 'E9 no error on the page');
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (v) await v.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
