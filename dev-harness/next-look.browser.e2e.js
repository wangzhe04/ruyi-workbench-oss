#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 3.5 面1 and 面2 in a real browser: the new look is chosen in Settings and taken back there; the list on the left.
//   A the old page is the default, and after a visit to the new look it is the same again: every node, every pixel
//   B the choice: one switch, one sentence how to go back, kept over a reload, there before the first paint
//   C one line for each thread, a mark never without its word; what goes on stands on top and goes back to its task; what is news and until when
//   D More, Settings and search with the keyboard; what stood in the top line is still there
//   E stop all: what runs stops, what waits is left alone; Esc never stops anything (the steward's own round: next-look-steward.browser)
//   F the talk stands in the middle of the window and does not move when the right side opens
//   G 1280, 900 and 375 pixels, light and dark, both languages, less motion
const fs = require('fs');
const path = require('path');
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { LINES, en, openNextLookPage, zh } = require('./lib/next-look-page');
const { decodePng } = require('./lib/png-grid');

const t = createRunner('NEXT LOOK BROWSER');
const { ok } = t;
// Turns every movement off and hides what changes by itself (how long ago, how many things the check-up has found), so that two pictures can be compared.
const FREEZE = `(() => { if (!document.getElementById('freeze')) { const style = document.createElement('style'); style.id = 'freeze'; style.textContent = '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; } .steward-board-meta, .steward-drawer-pill, .toast-tray, .health-entry-dot, .rail-pocket-n { visibility: hidden !important; }'; document.head.append(style); } document.activeElement?.blur?.(); return true; })()`;
// What stands in the frame, without what the program itself writes anew all the time.
const FRAME = `(() => { const copy = document.getElementById('appFrame').cloneNode(true); for (const node of copy.querySelectorAll('#railList, #messages, #stewardFeed, #stewardDrawer, #stewardUpNext, #appStatusChip, .steward-board-meta')) node.replaceChildren(); for (const node of copy.querySelectorAll('.health-entry-dot')) node.remove(); for (const node of copy.querySelectorAll('#themeToggle, #uiModeToggle, #compactBtn')) for (const name of ['title', 'aria-label']) node.removeAttribute(name); for (const node of copy.querySelectorAll('.rail-pocket-item, .rail-pocket-n')) { if (node.matches('.rail-pocket-n')) node.replaceChildren(); for (const name of ['title', 'aria-label', 'data-tone']) node.removeAttribute(name); } for (const node of [copy, ...copy.querySelectorAll('*')]) for (const one of [...node.attributes].sort((a, b) => (a.name < b.name ? -1 : 1))) { node.removeAttribute(one.name); if (one.value || !['class', 'style'].includes(one.name)) node.setAttribute(one.name, one.value); } return copy.outerHTML; })()`;

(async () => {
  let fx = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-next-look-', config: { newLook: false } });
    fx = page.fx; const { ids, run, lines, line, until, press } = page;
    const look = () => fx.evaluate(`document.documentElement.getAttribute('data-look')`);
    // The cards of the empty thread say "checking" until the page knows what this computer can do, and whenever it asks again.
    const shot = async () => { await fx.waitForEval(`document.querySelector('.pb-card') && !document.querySelector('.pb-card-reason') || null`, 300); await fx.evaluate(FREEZE); let before = null; for (let i = 0; i < 20; i++) { const png = await fx.screenshot(); if (before && png.equals(before)) return png; before = png; await sleep(250); } return before; };
    const choose = async on => {
      await fx.evaluate(`document.getElementById('openSettingsBtn').click(), true`);
      const found = await fx.waitForEval(`(() => { const box = document.getElementById('setcat_newLook') || document.querySelector('[data-setcat-key="newLook"] input, #setcatAppearance input[type="checkbox"]'); return box && box.checked === ${!on} ? 1 : null; })()`, 200);
      const said = await fx.evaluate(`(() => { const box = document.querySelector('#setcatAppearance input[type="checkbox"]'); const text = document.getElementById('setcatAppearance').innerText; box.click(); return text; })()`);
      const done = await fx.waitForEval(`(document.documentElement.getAttribute('data-look') === 'next') === ${on} && window.state.config.newLook === ${on} ? 1 : null`, 200);
      ok(await fx.evaluate(`document.querySelectorAll('#settingsModal .look-settings').length === ${Number(on)}`), 'B the open settings change with the page');
      if (on) await fx.escape(); // back from the current panel to the overview
      await fx.escape();
      await fx.waitForEval(`document.getElementById('settingsModal').classList.contains('hidden') || null`, 100);
      return { found: Boolean(found), said, done: Boolean(done) };
    };

    /* ═════ A and B ═════ */
    await fx.setLens('classic'); await sleep(1200);
    ok(await look() === null && !await fx.evaluate(`document.querySelector('.look-foot, .look-views, .rail-mark, #railSeekBtn')`), 'A1 nobody has chosen anything: the page of today, without mark and without a piece of the new one');
    await fx.evaluate(`dispatchEvent(new CustomEvent('i18n:change', { detail: { locale: 'zh-CN', changed: false } })), true`); await sleep(300);   // as after every change of the look: who writes texts writes them again
    await fx.waitForEval(`!document.getElementById('messages').innerText.includes(${JSON.stringify(zh['skills.status.checking'])}) || null`, 500);   // on a busy computer it still looks what it can do, and the text goes between the two pictures
    await shot(); const oldFrame = await fx.evaluate(FRAME), oldPicture = await shot();
    const on = await choose(true);
    ok(on.found && on.said.includes(zh['settings.catalog.newLook']) && on.said.includes(zh['settings.catalog.newLook.hint']) && on.done, 'B1 「试用新界面」 stands in Settings with the sentence how to go back, and it works at once');
    ok(await fx.evaluate(`document.querySelector('#setcatAppearance [data-key="theme"] select') && !document.querySelector('#setcatAppearance [data-key="theme"] .setcat-hint') && !document.getElementById('setcatAppearance').innerText.includes('顶栏')`), 'B2 the theme picker stands alone without a hint about the old top bar');
    const off = await choose(false); await fx.evaluate(FREEZE); await sleep(400);
    const newFrame = await fx.evaluate(FRAME); let at = 0; while (at < oldFrame.length && newFrame[at] === oldFrame[at]) at += 1;
    ok(off.done && newFrame === oldFrame, `A2 taken back: every node of the frame stands where it stood, with the same attributes${newFrame === oldFrame ? '' : ' → ' + JSON.stringify([oldFrame.slice(at - 160, at + 60), newFrame.slice(at - 160, at + 60)])}`);
    // A round corner that the browser draws a second time may come out a few of 255 lighter or darker; nothing else may.
    const again = await shot(), [a, b] = [decodePng(oldPicture), decodePng(again)], other = a.pixels.length === b.pixels.length ? a.pixels.reduce((sum, value, i) => sum + (Math.abs(value - b.pixels[i]) > 16 ? 1 : 0), 0) : -1;
    if (other) for (const [name, png] of [['old-before.png', oldPicture], ['old-after.png', again]]) { fs.writeFileSync(path.join(fx.root, name), png); console.log('NOTE ' + path.join(fx.root, name)); }
    ok(other === 0, `A3 and the picture is the same, pixel for pixel (${other} values differ)`);
    // Work in the old look: an answer read there, and one that nobody looks at. In the new look only the second one is news.
    await fx.evaluate(`document.querySelectorAll('#railList .rail-gh-toggle[aria-expanded="false"]').forEach(button => button.click()), true`);
    for (const title of ['旧事一', '独自一条']) { await press(title); await fx.waitForEval(`window.state.currentSession?.id === '${ids[title]}' || null`, 200); await sleep(600); }
    await fx.request('POST', '/api/chat/stream', { sessionId: ids['独自一条'], message: '再说一句', cwd: fx.work }, 60000);
    await fx.request('POST', '/api/chat/stream', { sessionId: ids['旧事二'], message: '再说一句', cwd: fx.work }, 60000); await sleep(1500);
    await choose(true);
    await fx.waitForEval(`(${LINES}).length >= 7 || null`, 300);
    const bold = async () => (await lines()).filter(one => one.bold).map(one => one.name).join();
    ok(await until('旧事二', 'done') && await bold() === '旧事二', `B4 read in the old look is no news in the new one; what nobody has looked at is (${await bold()})`);
    await press('旧事二'); await fx.waitForEval(`!(${LINES}).some(one => one.bold) || null`, 100);
    ok(!await bold(), 'B5 opened, it says nothing any more');
    await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__first = null; new MutationObserver((list, own) => { if (document.body) { window.__first = document.documentElement.getAttribute('data-look'); own.disconnect(); } }).observe(document, { childList: true, subtree: true });` });
    await fx.reload();
    ok(await fx.evaluate('window.__first') === 'next' && await look() === 'next', 'B3 the choice is kept, and the mark is there before the page has a body');
    await fx.waitForEval(`(${LINES}).length >= 7 || null`, 300);

    /* ═════ C one line, one mark, one word, one place ═════ */
    const first = await lines();
    ok(first.length === 7 && await fx.evaluate(`[...document.querySelectorAll('.rail-job-fold')].map(node => node.querySelector('.rail-job-words').textContent + node.querySelector('.rail-job-number').textContent).join()`) === '官网改版4', `C1 seven threads are seven lines, the four of one task below its name (${first.length})`);
    const calm = first.every(one => one.marks === 0);
    ok(calm, 'C2 nothing of the old line is left: no coloured bar, no dot of the task, no badge');
    const places = list => JSON.stringify([...list].sort((a, b) => a.y - b.y).map(one => one.id)), before = places(first);
    // What stands under 「现在」, and the others in their order.
    const standing = async () => { const top = await fx.evaluate(`[...document.querySelectorAll('#railList [data-group="now"] li[data-session-id]')].map(li => li.dataset.sessionId)`), all = (await lines()).sort((a, b) => a.y - b.y), name = one => one.name; return { now: all.filter(one => top.includes(one.id)).map(name).join(), rest: all.filter(one => !top.includes(one.id)).map(name).join() }; };
    const calmRest = (await standing()).rest;
    void run('首页', 'ask'); void run('检查', 'hang'); void run('翻译', 'late');
    ok(await until('首页', 'wait') && await until('检查', 'run'), 'C3 等你 and 运行 come by themselves');
    await fx.evaluate(`document.dispatchEvent(new Event('visibilitychange')), true`);
    ok(await until('翻译', 'done'), 'C4 做完了, as long as nobody has looked');
    const five = await standing(); ok(five.now === '首页,检查,翻译' && five.rest === calmRest.split(',').filter(name => !five.now.includes(name)).join(), `C5 what asks, what runs and what nobody has seen stand on top, in this order; the others stand as they stood (${JSON.stringify([calmRest, five])})`);
    const now = await lines(), words = { wait: zh['rail.word.wait'], run: zh['rail.word.run'], queue: zh['rail.word.queue'], done: zh['rail.word.done'], fail: zh['rail.word.fail'] };
    ok(now.every(one => !one.mark || ((one.mark === 'done' ? /^\d{1,2}:\d\d$/.test(one.word) : one.word.startsWith(words[one.mark])) && one.said.startsWith(zh['rail.rowName'].replace('{{title}}', one.name).replace('{{word}}', words[one.mark])))), `C6 a mark never stands without its word, and a screen reader hears both (${JSON.stringify(now.map(one => [one.name, one.mark, one.word]))})`);
    ok(now.filter(one => one.bold).map(one => one.name).sort().join() === ['翻译', '首页'].sort().join(), 'C7 bold is only what has something for the person');
    const second = title => fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids[title]}"] .rail-more')?.textContent || ''`), counts = () => fx.evaluate(`[...document.querySelectorAll('#railCounts .look-count')].map(one => one.innerText.replace(/\\s+/g, '')).join()`);
    ok(await second('首页') === '用哪一版？' && !await second('检查') && await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids['检查']}"] .steward-board-thread-title').title`).then(tip => tip.includes(zh['rail.thinking'])) && !await second('翻译') && await counts() === '运行1,等你1,排队0,失败0', `C6b below what waits stands what it asks; what runs says at the pointer what it does; the numbers on top count both (${await counts()})`);
    await fx.evaluate(`document.querySelector('.look-count[data-kind="wait"]').click(), true`); const only = (await lines()).map(one => one.name).join(); await fx.evaluate(`document.querySelector('.look-count[data-kind="wait"]').click(), true`);
    const back = await standing(); ok(only === '首页' && JSON.stringify(back) === JSON.stringify(five), `C6c a number that is pressed shows its threads alone, pressed again all of them (${only})`);
    const press1 = kind => fx.evaluate(`document.querySelector('.look-count[data-kind="${kind}"]').click(), true`), pressedNow = () => fx.evaluate(`[...document.querySelectorAll('.look-count[aria-pressed="true"]')].map(one => one.dataset.kind + getComputedStyle(one).backgroundColor).join()`);
    await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids['检查']}"] .steward-board-thread-title').focus(), true`); await press1('wait'); await sleep(300);
    ok(await fx.evaluate(`document.activeElement.closest('li')?.dataset.sessionId === '${ids['首页']}'`) && /^wait(?!rgba\(0, 0, 0, 0\))/.test(await pressedNow()), `C6d the number shows that it is pressed, and the keyboard stays in the list when its line goes (${await pressedNow()})`);
    await fx.evaluate(`document.getElementById('railSeekBtn').click(), true`); await fx.cdp.send('Input.insertText', { text: '检查' });
    ok(await fx.waitForEval(`[...document.querySelectorAll('#railList li')].some(li => li.dataset.sessionId === '${ids['检查']}') || null`, 60) && !await pressedNow(), 'C6e whoever looks for something looks in all of them');
    await fx.evaluate(`document.getElementById('railSeekCloseBtn').click(), true`); await sleep(300);
    // Begun in front of one's eyes, finished behind one's back: the number of the round was there from the beginning.
    void run('翻译', 'late'); await until('翻译', 'run'); await press('翻译'); await fx.waitForEval(`window.state.currentSession?.id === '${ids['翻译']}' || null`, 200); await press('坏掉的');
    ok(await until('翻译', 'done') && (await line('翻译')).bold, 'C7b a thread that one looked at while it ran is news when it has finished');
    await fx.request('POST', '/api/mission', { sessionId: ids['翻译'], action: 'start', goal: '翻译十页', milestones: [{ desc: '第一页' }, { desc: '第二页' }], autoMode: 'off' });
    await run('翻译', '好'); const review = await until('翻译', 'review') && await line('翻译'); await press('翻译');
    const looked = await fx.waitForEval(`(${LINES}).some(one => one.id === '${ids['翻译']}' && !one.bold) || null`, 100) && await line('翻译'); await sleep(600);
    const head = await fx.evaluate(`document.querySelector('.thread-head').innerText`);
    ok(review && review.bold && looked && looked.kind === 'review' && looked.word === zh['mission.state.review'] && head.includes(looked.word), `C7c finished, but not all of it is accepted: the line says so with the word of the page, also after one has looked, and beside the name above the talk stands the same (${JSON.stringify([review?.word, looked?.word])})`);
    await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids['首页']}"] .steward-board-thread-title').click(), true`);
    await fx.evaluate(`document.getElementById('railBoardBtn').click(), true`);
    const waits = await fx.waitForEval(`(() => { const li = document.querySelector('#railList li[data-session-id="${ids['首页']}"]'); return li?.querySelector('.is-asks-you') && { badge: li.querySelector('.is-asks-you').textContent, more: li.querySelector('.steward-board-wait').textContent }; })()`, 200);
    ok(waits && waits.badge && !waits.more, 'C7b the board: the badge says that it asks, no second line says it again ' + JSON.stringify(waits));
    await fx.evaluate(`document.getElementById('railBoardBtn').click(), true`); await fx.waitForEval(`!document.querySelector('.app-frame.rail-board') || null`, 100);
    const stands = await fx.waitForEval(`document.querySelector('.look-asking .look-choice') || null`, 200); await sleep(750); await fx.evaluate(`document.querySelector('.look-asking .look-choice').click(), true`);   // js/ask-seats.js; next-look-asks.browser.e2e.js holds the rest
    ok(Boolean(stands) && await fx.waitForEval(`document.querySelector('.look-asking .look-choice') ? null : true`, 200), 'C8 the question can be answered from the page');
    ok(await fx.waitForEval(`(${LINES}).some(one => one.id === '${ids['首页']}' && one.kind !== 'wait') || null`, 300) && await fx.waitForEval(`document.querySelector('#railList [data-group="d:0"] li.is-kid[data-session-id="${ids['首页']}"]') ? true : null`, 200), 'C9 answered and seen: the line stands in its task again');
    const stood = places(await lines());

    /* ═════ D keyboard ═════ */
    await fx.evaluate(`document.getElementById('appGearBtn').focus(), true`); await fx.enter();
    ok(await fx.waitForEval(`document.activeElement?.dataset?.pocket === 'schedule' || null`, 50), 'D1 More opens with Enter and the first line has the keyboard');
    const menu = await fx.evaluate(`[...document.querySelectorAll('#appGearMenu [role^="menuitem"]')].filter(node => node.getClientRects().length).map(node => node.id || node.dataset.pocket)`);
    ok(await fx.evaluate(`[document.getElementById('railBoardBtn').getAttribute('aria-label'), document.getElementById('railBoardBtn').title].join()`) === [zh['look.board'], zh['look.board']].join(), 'D2b the word at the foot for the wide list is 看板, not the name of a setting of it');
    ok(['schedule', 'decisions', 'memory', 'doctor', 'helpMenuBtn', 'helpBtn', 'threadBatchBtn', 'bulkCleanupBtn'].every(id => menu.includes(id)), `D2 it holds what stood at the foot of the list and behind the gear (${menu.join()})`);
    await fx.key('ArrowDown', { keyCode: 40 }); await fx.key('End', { keyCode: 35 }); const last = await fx.evaluate('document.activeElement.id'); await fx.escape();
    ok(last === 'bulkCleanupBtn' && await fx.evaluate(`document.activeElement.id === 'appGearBtn' && document.getElementById('appGearMenu').hidden`), 'D3 the arrows walk through it, Esc closes it and gives the keyboard back');
    await fx.evaluate(`document.getElementById('railSeekBtn').focus(), true`); await fx.enter(); await fx.cdp.send('Input.insertText', { text: '独自' });
    ok(await fx.waitForEval(`document.activeElement.id === 'sessionSearch' && (${LINES}).length === 1 || null`, 200), 'D4 search: the word becomes the field, and only what was looked for is left');
    await fx.escape();
    ok(await fx.waitForEval(`document.activeElement.id === 'railSeekBtn' && document.getElementById('sessionSearch').value === '' && (${LINES}).length === 7 || null`, 200) && places(await lines()) === stood, 'D5 Esc puts the field away, the word is wiped, the list is as before');
    ok(await fx.evaluate(`document.querySelector('.look-words #stewardShieldBtn') && document.querySelector('.look-foot #stewardStopBtn') && !document.getElementById('appTopbar').getClientRects().length ? true : false`), 'D6 the top line is gone; what new tasks may do stands under the box of the steward');
    await fx.evaluate(`document.getElementById('railBoardBtn').click(), true`);
    ok(await fx.waitForEval(`document.querySelectorAll('#railList .rail-group[data-group="running"], #railList .rail-group[data-group="doneToday"]').length && document.getElementById('sidebar').offsetWidth === 440 && !document.querySelector('#railList .rail-mark') ? 1 : null`, 100), 'D7 the board is still there: the wide list, by state');
    ok(await fx.evaluate(`(() => { const covered = [...document.querySelectorAll('#railList .rail-chev, #railList .steward-board-pill.is-asks-you, #railList .steward-board-chips button')].filter(node => node.getClientRects().length).filter(node => { node.scrollIntoView({ block: 'center' }); const box = node.getBoundingClientRect(), top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return top !== node && !node.contains(top); }); document.getElementById('railList').scrollTop = 0; return document.querySelectorAll('#railList .rail-chev').length > 0 && !covered.length; })()`), 'D7b and every button on its lines can be pressed');
    await fx.evaluate(`document.getElementById('railBoardBtn').click(), true`);
    ok(places(await lines()) === stood, 'D8 and back again: the same list');

    /* ═════ E stop all, and Esc ═════ */
    await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids['坏掉的']}"] .steward-board-thread-title').click(), true`);
    await fx.waitForEval(`window.state.currentSession?.id === '${ids['坏掉的']}' || null`, 200);
    await fx.evaluate(`document.getElementById('promptInput').focus(), true`); await fx.cdp.send('Input.insertText', { text: 'hang' }); await fx.evaluate(`document.getElementById('sendBtn').click(), true`); await until('坏掉的', 'run');
    await fx.waitForEval('window.state.streaming === true || null', 100);
    for (let i = 0; i < 4; i++) { await fx.escape(); await sleep(i % 2 ? 150 : 650); }
    ok(await fx.evaluate('window.state.streaming === true') && (await line('检查')).kind === 'run' && (await line('坏掉的')).kind === 'run' && await fx.evaluate(`[...document.querySelectorAll('.toast')].some(node => node.textContent.includes(${JSON.stringify(zh['look.escNever'].slice(0, 8))}))`), 'E1 Esc four times in the thread that runs: nothing stops, and one sentence says where one does');
    const foot = await fx.evaluate(`(() => { const stop = document.getElementById('railStopAllBtn'); return stop.getClientRects().length ? stop.innerText + ' ' + stop.title : ''; })()`);
    ok(foot === zh['rail.stopAll'] + ' ' + zh['rail.liveCount'].replace('{{n}}', '2') && (await counts()).startsWith('运行2'), `E2 how many run stands on top, the word that stops them at the foot (${JSON.stringify([foot, (await lines()).map(one => one.name + ' ' + one.kind)])})`);
    await fx.evaluate(`document.getElementById('railStopAllBtn').click(), true`);
    ok(await until('检查', 'stopped') && await until('坏掉的', 'stopped'), 'E3 全部停下 stops both; the lines say so and are no failures');
    const told = await fx.waitForEval(`document.getElementById('railLive').hidden && document.getElementById('stewardBoardNote').textContent || null`, 100);
    const last4 = await standing(); ok(!last4.now && last4.rest === '首页,翻译,检查,坏掉的,旧事二,独自一条,旧事一' && told.startsWith(zh['rail.stoppedAll'].replace('{{n}}', '2')), `E4 one sentence says how many; the foot is quiet again; the task that was used last stands on top of the day, its threads as they were made (${told} ${JSON.stringify(last4)})`);

    /* ═════ F the axis ═════ */
    await fx.resize(1440, 900);
    const axis = () => fx.evaluate(`(() => { const box = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(); return [Math.round(box.left), Math.round(box.right)]; })()`);
    const shut = `document.querySelector('.app-shell').classList.contains('tools-collapsed')`, toggle = `document.getElementById('toggleToolsBtn').click(), true`;
    const one = await axis(), was = await fx.evaluate(shut); await fx.evaluate(toggle); await sleep(400); const two = await axis();
    ok(was !== await fx.evaluate(shut) && JSON.stringify(one) === JSON.stringify(two) && Math.abs((one[0] + one[1]) / 2 - 720) <= 1, `F1 the column stands in the middle of the window, right side open or shut (${one} ${two})`);

    await fx.resize(1190, 800); await sleep(300); const three = await axis(); await fx.evaluate(toggle); await sleep(400); const four = await axis();
    ok(JSON.stringify(three) === JSON.stringify(four), `F2 also in the narrowest window that has room for three columns (${three} ${four})`);

    /* ═════ G widths, night, languages, less motion ═════ */
    const crowded = `(() => { const wide = document.documentElement.scrollWidth > document.documentElement.clientWidth, cut = [...document.querySelectorAll('.look-rail button, .look-rail h3')].filter(node => node.getClientRects().length && !node.closest('#railList') && node.scrollWidth > node.clientWidth + 1).map(node => node.id || node.className); return { wide, cut }; })()`;
    // Every text that can be seen, against the ground it really has.
    const pale = `(() => { const rgb = value => { const n = (value.match(/[\\d.]+/g) || []).map(Number); return { c: n.slice(0, 3), a: n.length > 3 ? n[3] : 1 }; }; const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
      const out = []; for (const node of document.querySelectorAll('.look-rail *, .steward-stage *, .chat-pane *')) { if (![...node.childNodes].some(child => child.nodeType === 3 && child.data.trim()) || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || node.closest('[disabled], .hidden, svg')) continue;
        const style = getComputedStyle(node); if (!style.color.startsWith('rgb') || node.getBoundingClientRect().width < 2) continue; let ground = null; for (let at = node; at && !ground; at = at.parentElement) { const back = rgb(getComputedStyle(at).backgroundColor); if (back.a === 1) ground = back.c; } if (!ground) continue;
        const [a, b] = [lum(rgb(style.color).c), lum(ground)], is = (Math.max(a, b) + .05) / (Math.min(a, b) + .05); if (is < 4.45) out.push(node.textContent.trim().slice(0, 16) + ' ' + is.toFixed(2) + ' ' + (node.id || node.className)); } return out; })()`;
    for (const [width, height] of [[1280, 800], [900, 760], [375, 740]]) {
      await fx.resize(width, height);
      for (const lens of ['classic', 'steward']) {
        if (width > 375) await fx.setLens(lens); else { await fx.evaluate(`document.querySelector('#lensSeg [data-lens="${lens}"]').click(), true`); await fx.waitForEval(`document.documentElement.getAttribute('data-shell-mode') === '${lens}' && !document.documentElement.dataset.vt || null`, 100); }
        await sleep(300); const seen = await fx.evaluate(crowded);
        ok(!seen.wide && !seen.cut.length, `G1 ${width} ${lens}: nothing runs out of the window, no word is cut${seen.wide ? ' (wider than the window)' : ''}${seen.cut.length ? ' ' + seen.cut.join() : ''}`);
      }
    }
    ok(await fx.evaluate(`getComputedStyle(document.querySelector('.look-rail')).visibility`) === 'hidden' && !(await fx.evaluate(`document.getElementById('railOpenBtn').getClientRects().length`) === 0), 'G2 as narrow as a phone the list is away, and one word opens it');
    await fx.evaluate(`document.getElementById('railOpenBtn').focus(), true`); await fx.enter(); await sleep(400);
    ok(await fx.evaluate(`document.querySelector('.look-rail').contains(document.activeElement) && document.getElementById('appViews').inert && document.getElementById('railOpenBtn').getAttribute('aria-expanded') === 'true'`), 'G3 with the keyboard: one is in the list, and the talk behind it cannot be reached');
    await fx.evaluate(`document.getElementById('appGearBtn').focus(), true`); await fx.enter(); await fx.escape(); await sleep(200);
    ok(await fx.evaluate(`document.getElementById('appGearMenu').hidden && document.getElementById('appFrame').classList.contains('rail-open') && document.activeElement.id === 'appGearBtn'`), 'G3b a menu on the sheet: Esc closes the menu, the sheet stays');
    await fx.escape(); await sleep(400);
    ok(await fx.evaluate(`document.activeElement.id === 'railOpenBtn' && !document.getElementById('appViews').inert && getComputedStyle(document.querySelector('.look-rail')).visibility === 'hidden'`), 'G4 Esc closes it and gives the keyboard back');
    await fx.resize(1280, 800);
    for (const theme of ['light', 'dark']) {
      await fx.evaluate(`document.documentElement.setAttribute('data-theme', '${theme}'), true`);
      for (const lens of ['steward', 'classic']) { await fx.setLens(lens); await sleep(300); const weak = await fx.evaluate(pale); ok(!weak.length, `G5 ${theme} ${lens}: every text can be read against the ground it stands on${weak.length ? ' → ' + weak.slice(0, 6).join(' | ') : ''}`); }
    }
    await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('en-US')).then(() => true)`); await sleep(500);
    const english = await fx.evaluate(`[...document.querySelectorAll('.look-counts, .look-views, .look-make, .look-make button, .look-foot, .rail-more, .rail-word, .look-words, #railOpenBtn')].map(node => node.textContent + ' ' + (node.title || '') + ' ' + (node.getAttribute('aria-label') || '')).join(' ')`);
    ok(!/[\u4e00-\u9fff]/.test(english) && english.includes(en['rail.newOne']) && english.includes(en['rail.seek']) && english.includes(en['navigation.settings']), `G6 English: no Chinese word is left in the list and at its foot (${english.match(/[\u4e00-\u9fff]+/g) || ''})`);
    for (const width of [900, 1440]) {
      await fx.resize(width, 900); await sleep(250);
      const over = await fx.evaluate(`(() => { const edge = document.querySelector('.look-rail').getBoundingClientRect().right; return [...document.querySelectorAll('.look-count strong, .look-count span, .look-nav button')].filter(node => node.checkVisibility() && (node.getBoundingClientRect().right > edge + 1 || node.offsetWidth && node.scrollWidth > node.clientWidth + 1 && node.clientWidth)).map(node => node.textContent || node.id).join('|'); })()`);
      ok(!over, `G6b English at ${width}: the four numbers and the line below them stay inside the list (${over})`);
    }
    await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('zh-CN')).then(() => true)`);
    void run('检查', 'hang'); await until('检查', 'run');
    const turns = () => fx.evaluate(`document.getAnimations().filter(one => /^look-/.test(one.animationName || '')).length`), moving = await turns();
    await fx.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await sleep(200);
    ok(moving === 1 && await fx.evaluate('document.getAnimations().length') === 0, `G7 one ring turns for the one that runs; with less motion nothing moves (${moving})`);
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
