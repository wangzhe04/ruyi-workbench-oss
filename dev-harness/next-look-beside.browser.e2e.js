'use strict';
// A thread beside the steward in the new look is the workbench itself (public/js/thread-beside.js), not a second drawing of the thread.
//   A  one page: the same nodes in both views, the same words, no id twice, and going over to the workbench reads nothing
//   B  two talks beside each other: words, files, the running answer and "stop" belong to the one they were meant for
//   C  Escape shuts what lies on top, then the thread, and gives the keyboard back to where it came from
//   D  what the steward hands over by himself: it takes no keyboard, no place somebody writes in, and no column that was shut
//   H  what the service hears about it, and what its right side may cover
//   E  widths: beside his talk; over it, in everything as in the workbench; on a phone
//   G  who reads in the middle of a long talk stays there when it gets narrower or wider
//   F  the look of today still has its drawer, and the way from one look to the other and back
const { createRunner } = require('./lib/harness');
const { BESIDE, LINES, openNextLookPage, zh } = require('./lib/next-look-page');
const sleep = ms => new Promise(done => setTimeout(done, ms));
const t = createRunner('NEXT LOOK BESIDE BROWSER');
const { ok } = t;

(async () => {
  let fx = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-next-beside-', config: { newLook: true } });
    fx = page.fx; const { ids, run, press, until } = page;
    const on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), one = s => document.querySelector(s), seen = node => Boolean(node?.checkVisibility?.({ visibilityProperty: true })); ${body} })()`);
    const beside = title => fx.waitForEval(`${BESIDE} === '${title ? ids[title] : ''}' && !window.state.openingThread || null`, 200);
    const at = () => on('return document.activeElement.id || document.activeElement.className'), type = async text => { await fx.cdp.send('Input.insertText', { text }); await sleep(150); };
    const line = title => `#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title`;
    await fx.waitForEval(`document.documentElement.getAttribute('data-look') === 'next' && (${LINES}).length >= 7 || null`, 300);
    await run('首页', '好'); await run('翻译', '好'); void run('检查', 'ask'); await until('检查', 'wait');
    await fx.resize(1440, 900); await fx.setLens('steward'); await sleep(400);

    /* ═════ A one page ═════ */
    ok(await beside(''), 'A0 nothing stands beside him by itself');
    await press('首页'); await beside('首页'); await sleep(300);
    const words = () => on(`const say = s => { const node = one(s); return seen(node) ? node.innerText.replace(/\\s+/g, ' ').trim() : ''; };
      return { name: say('#threadNameBtn'), state: say('.look-here .look-state'), result: say('#lookResultBtn').replace(/\\d+/, '').trim(), answers: [...document.querySelectorAll('#messages .message .bubble')].map(node => node.innerText.trim()).join('|'),
        chips: [...document.querySelectorAll('.look-say [data-chip]')].filter(seen).map(node => node.dataset.chip + ':' + node.innerText.trim()).join('|'), folders: say('#secondFolderLine'), box: $('promptInput').placeholder,
        drawer: seen($('stewardDrawer')), old: /已停工|已收工|产物|引擎|Chat Completions/.test(one('.app-shell').innerText) }`);
    await on(`window.__kept = [...document.querySelectorAll('#messages .message, #promptInput, #threadNameBtn')]; performance.setResourceTimingBufferSize(100000); performance.clearResourceTimings(); return 1`);
    const his = await words(), twice = await on(`const all = {}; for (const node of document.querySelectorAll('[id]')) all[node.id] = (all[node.id] || 0) + 1; return Object.keys(all).filter(id => all[id] > 1)`);
    await fx.setLens('classic'); await sleep(500); const work = await words();
    const same = await on(`const now = [...document.querySelectorAll('#messages .message, #promptInput, #threadNameBtn')]; return window.__kept.length > 3 && now.length === window.__kept.length && now.every((node, i) => node === window.__kept[i])`);
    const read = await on(`return performance.getEntriesByType('resource').map(one => one.name).filter(name => new RegExp('/api/sessions/${ids['首页']}$').test(name.split('?')[0])).length`);
    ok(his.name.includes('首页') && his.answers.includes('好了，都做完了。') && !his.drawer && !his.old && JSON.stringify(his) === JSON.stringify(work), `A1 the same words in both views: name, state, answers, model, asking level, folders, box (${JSON.stringify([his, work])})`);
    ok(same && read === 0, `A2 they are the same nodes: nothing is drawn or read again on the way to the workbench (${same}, ${read})`);
    ok(twice.length === 0, `A3 no id is there twice (${twice})`);
    await fx.setLens('steward');
    ok(await beside('首页'), 'A4 and back: the thread stands beside him again');

    /* ═════ B two talks ═════ */
    await on(`$('promptInput').focus(); return 1`); await type('给首页的话');
    await on(`const files = new DataTransfer(); files.items.add(new File(['x'], '草图.txt', { type: 'text/plain' })); $('messages').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: files })); return 1`);
    await fx.waitForEval(`document.getElementById('attachmentTray').textContent.includes('草图') || null`, 100);
    await on(`$('stewardComposerInput').focus(); return 1`); await type('给管家的话');
    const both = () => on(`return [$('promptInput').value, $('attachmentTray').textContent.includes('草图'), $('stewardComposerInput').value, Boolean($('stewardAttachTray')?.textContent.includes('草图'))].join()`);
    const first = await both(); await press('翻译'); await beside('翻译'); await sleep(200); const second = await both(); await press('首页'); await beside('首页'); await sleep(200); const third = await both();
    ok(first === '给首页的话,true,给管家的话,false' && second === ',false,给管家的话,false' && third === first, `B1 words and files stay with the thread, his box keeps its own (${[first, second, third].join(' | ')})`);
    const mine = (await fx.request('GET', '/api/sessions/' + ids['首页'])).json.session.turnSeq;
    void run('翻译', 'hang'); await until('翻译', 'run'); await sleep(500);
    const quiet = await on(`return [$('messages').innerText.includes('开工了'), seen($('stopBtn'))].join()`);
    await press('翻译'); await beside('翻译');
    ok(quiet === 'false,false' && await fx.waitForEval(`document.getElementById('messages').innerText.includes('开工了。') || null`, 100), `B2 another thread writes: nothing of it in this one; opened, it goes on writing there (${quiet})`);
    await press('检查'); await beside('检查');
    ok(await fx.waitForEval(`document.querySelectorAll('.look-asked').length === 1 && document.querySelector('#messages .look-asked')?.innerText.includes('用哪一版') || null`, 100), 'B3 what a thread asks stands once, at the end of its talk');
    await sleep(900); await on(`one('#messages .look-asked .look-choice').click(); return 1`);   // a press right after it has come counts for nothing
    ok(await fx.waitForEval(`!document.querySelector('.look-asked') && [...document.querySelectorAll('#messages .message.assistant')].at(-1)?.innerText.includes('好了，都做完了。') || null`, 150), 'B4 and is answered there');
    await press('首页'); await beside('首页'); await on(`$('promptInput').focus(); return 1`); await fx.enter();
    ok(await fx.waitForEval(`[...document.querySelectorAll('#messages .message.user')].at(-1)?.innerText.includes('给首页的话') || null`, 100) && !(await on(`return $('stewardFeed').innerText.includes('给首页的话')`)) && (await on(`return $('stewardComposerInput').value`)) === '给管家的话', 'B5 sent there it goes to the thread, not to him');
    const stored = async id => (await fx.request('GET', '/api/sessions/' + id)).json.session, reached = async id => ((await stored(id))?.messages || []).filter(m => m.role === 'user').map(m => [String(m.content).includes('给首页的话'), (m.attachments || []).map(file => file.name).join()].join());
    for (let i = 0; i < 100 && (await stored(ids['首页'])).turnSeq <= mine; i++) await sleep(100);
    const sent = [(await stored(ids['首页'])).turnSeq > mine, (await reached(ids['首页'])).at(-1), ...(await Promise.all([reached(ids['翻译']), reached(ids['检查']), reached('steward')])).map(all => all.some(row => row.startsWith('true') || row.includes('草图')))].join();
    ok(sent === 'true,true,草图.txt,false,false,false' && !(await on(`return $('attachmentTray').textContent.includes('草图')`)), `B5b the thread has it, words and file, and nobody else has (${sent})`);

    /* ═════ C Escape ═════ */
    await on(`$('lookShutBtn').click(); return 1`); await beside(''); await on(`document.querySelector('${line('首页')}').focus(); return 1`); await fx.enter(); await beside('首页');
    ok(await at() === await on(`return document.querySelector('${line('首页')}').className`), 'C0 who chooses in the list stays in the list');
    await on(`$('threadNameBtn').focus(); $('threadNameBtn').click(); return 1`); await sleep(200);
    const menu = await on(`const node = one('.look-menu:not([hidden])'); return node ? node.innerText : ''`);
    await fx.escape(); const c1 = [await on(`return Boolean(one('.look-menu:not([hidden])'))`), Boolean(await beside('首页'))];
    await on(`$('lookResultBtn').click(); return 1`); await sleep(200); const side = await on(`return seen($('toolPane')) && !seen($('messages'))`);
    await fx.escape(); await sleep(100); const c2 = [await on(`return seen($('toolPane'))`), Boolean(await beside('首页'))];
    await fx.escape(); await beside(''); await sleep(100);
    ok(menu.includes(zh['stewardShell.chat.openInWorkbench']) && c1.join() === 'false,true' && side && c2.join() === 'false,true', `C1 the menu first, then the right side of the thread, and the thread stays (${[c1, side, c2]})`);
    ok(await on(`return document.activeElement === document.querySelector('${line('首页')}') && seen($('stewardFeed'))`), `C2 then the thread; the keyboard is back on the line that opened it (${await at()})`);
    await press('首页'); await beside('首页'); await on(`$('threadNameBtn').click(); return 1`); await sleep(150); await on(`one('.look-menu:not([hidden]) [data-act="workbench"]').click(); return 1`);
    ok(await fx.waitForEval(`document.documentElement.dataset.shellMode === 'classic' && window.state.currentSession?.id === '${ids['首页']}' || null`, 100), 'C3 the menu leads to the workbench, and the same thread is there');
    await fx.setLens('steward'); await beside('首页');

    /* ═════ G the place in a long talk ═════ */
    for (let i = 1; i <= 6; i++) await run('独自一条', `${i} ` + '这一段写得长一些，好让它在窄的一栏里折成更多行。'.repeat(14));
    await press('独自一条'); await beside('独自一条'); await sleep(500);
    const top = () => on(`const talk = $('messages'), edge = talk.getBoundingClientRect().top, row = [...talk.querySelectorAll('[data-message-key]')].find(node => node.getBoundingClientRect().bottom > edge); return [row.innerText.trim().slice(0, 2), Math.round(row.getBoundingClientRect().top - edge), Math.round(talk.scrollTop)]`);
    await on(`const talk = $('messages'), row = [...talk.querySelectorAll('.message.user')].find(node => node.innerText.trim().startsWith('3 ')); talk.scrollTop += row.getBoundingClientRect().top - talk.getBoundingClientRect().top - 10; return 1`); await sleep(400);
    const narrow = await top(); await fx.setLens('classic'); await sleep(600); const broad = await top(); await sleep(300); await fx.setLens('steward'); await sleep(600); const again = await top();
    ok(Math.abs(narrow[1] - broad[1]) <= 2 && narrow[0] === broad[0] && again[0] === narrow[0] && Math.abs(again[1] - narrow[1]) <= 2 && broad[2] !== narrow[2], `G1 who reads in the middle stays at the same words in both views, although the lines break elsewhere (${JSON.stringify([narrow, broad, again])})`);

    /* ═════ D handed over by the steward ═════ */
    const hands = title => on(`document.dispatchEvent(new CustomEvent('steward:focus-thread', { detail: { sessionId: '${ids[title]}', auto: true } })); return 1`);
    await on(`$('stewardComposerInput').focus(); return 1`); await hands('旧事一');
    ok(await beside('旧事一') && await at() === 'stewardComposerInput', `D1 it comes beside him, and who writes to him goes on writing (${await at()})`);
    await on(`$('promptInput').focus(); return 1`); await type('halb'); await hands('旧事二'); await sleep(700);
    ok(await fx.evaluate(BESIDE) === ids['旧事一'] && await on(`return $('promptInput').value`) === 'halb', 'D2 not while somebody writes there');
    await on(`$('lookShutBtn').click(); return 1`); await beside(''); await hands('旧事二'); await sleep(700);
    ok(await fx.evaluate(BESIDE) === '', 'D3 and not after the person has shut it');
    await press('旧事二'); ok(await beside('旧事二'), 'D4 what the person presses always comes');

    await beside('旧事二'); const spot = await on(`const r = $('promptInput').getBoundingClientRect(); return { x: r.left + 40, y: r.top + r.height / 2 }`);
    for (const kind of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type: kind, ...spot, button: 'left', clickCount: 1 });
    await hands('旧事一'); await sleep(700); await type('给旧事二'); ok(await fx.evaluate(BESIDE) === ids['旧事二'] && await on(`return $('promptInput').value`) === '给旧事二', 'D5 nor while the cursor has just been put into its empty box: the words go to the thread they are meant for');
    await on(`$('promptInput').value = ''; $('promptInput').dispatchEvent(new Event('input', { bubbles: true })); window.__real = window.fetch; window.fetch = (at, ...rest) => (String(at?.url || at).includes('${ids['首页']}') ? new Promise(done => setTimeout(done, 1200)).then(() => window.__real(at, ...rest)) : window.__real(at, ...rest)); $('stewardComposerInput').value = ''; return 1`);
    await press('首页'); await on(`$('stewardComposerInput').focus(); return 1`); await type('abc'); await beside('首页'); await sleep(200); await type('def');
    ok(await on(`return $('stewardComposerInput').value`) === 'abcdef', 'D6 who writes to him while a thread is read goes on writing');
    await on(`$('lookShutBtn').click(); return 1`); await beside('');
    await on(`window.fetch = (at, ...rest) => (String(at?.url || at).includes('${ids['翻译']}') ? new Promise(done => setTimeout(done, 9000)).then(() => window.__real(at, ...rest)) : window.__real(at, ...rest)); return 1`);
    await press('翻译'); await sleep(4700); const long = await on(`return [one('.look-coming')?.innerText || '', seen(one('.look-coming')), $('threadNameBtn').innerText.trim()]`), word = await on(`const r = $('lookShutBtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }`);
    for (const kind of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type: kind, ...word, button: 'left', clickCount: 1 }); await sleep(300);
    ok(long.slice(0, 2).join() === zh['hl.file.loading'] + ',true' && long[2].includes('翻译') && await fx.evaluate(BESIDE) === '' && !(await on(`return one('.look-coming')`)), `D7 a thread that takes long says so, and can be shut with the mouse (${long})`);
    await on(`window.fetch = window.__real; return 1`);

    await press('旧事一'); await beside('旧事一');
    await on(`window.fetch = (at, ...rest) => (String(at?.url || at).includes('${ids['首页']}?view') ? new Promise(done => setTimeout(done, 5500)).then(() => window.__real(at, ...rest)) : window.__real(at, ...rest)); return 1`);
    await press('首页'); await sleep(4600); const given = await fx.evaluate(BESIDE); await press('旧事一'); await sleep(2000);
    ok(given === ids['旧事一'] && await fx.evaluate(BESIDE) === ids['旧事一'], 'D8 a thread that took too long does not take the place of the one that was pressed after it'); await on(`window.fetch = window.__real; return 1`);

    /* ═════ H what the service hears, what covers what ═════ */
    await on(`window.__streams = []; window.fetch = (at, ...rest) => { const url = String(at?.url || at); if (url.includes('/api/events/stream')) window.__streams.push(url); return window.__real(at, ...rest); }; return 1`);
    void run('旧事一', 'ask'); await until('旧事一', 'wait'); await press('旧事一'); await beside('旧事一'); await on(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true })); return 1`); await fx.waitForEval(`document.querySelector('#messages .look-asked') ? 1 : null`, 100);
    const told = () => on(`return new URLSearchParams((window.__streams.at(-1) || '?').split('?')[1]).get('viewing') || ''`);
    const sees = await fx.waitForEval(`(window.__streams.at(-1) || '').includes('${ids['旧事一']}') || null`, 120).catch(() => null);
    await on(`$('lookResultBtn').click(); return 1`); await sleep(1500); const covered = await told(); await fx.escape(); await sleep(200);
    ok(Boolean(sees) && !covered.includes(ids['旧事一']), `H1 a question that is in sight is said to be looked at, one that is covered is not (${[Boolean(sees), covered]})`);
    await on(`const tray = document.createElement('div'); tray.className = 'bg-tray'; tray.id = 'xTray'; one('.chat-pane').append(tray); return 1`);
    ok(await on(`const shown = getComputedStyle($('xTray')).display !== 'none'; $('xTray').remove(); return shown`), 'H2 what a thread has running in the background is shown beside him, too');
    await fx.setLens('classic'); await sleep(300); await fx.evaluate(`localStorage.setItem('wcw.next.rightWidth', 'full'), import('/js/look.js').then(look => { document.dispatchEvent(new Event(look.LOOK_EVENT)); return true; })`); await sleep(300);
    const wide = await on(`return one('.app-shell').classList.contains('tools-fullscreen')`), former = await on(`return window.state._preFullTier`); await fx.setLens('steward'); await beside('旧事一'); await on(`if (!one('.app-shell').classList.contains('tools-open')) $('lookResultBtn').click(); return 1`); await sleep(300);
    const pane = await on(`const a = $('toolPane').getBoundingClientRect(), b = one('.app-shell').getBoundingClientRect(); return [seen($('toolPane')), a.left >= b.left - 1, a.right <= b.right + 1, seen($('stewardComposerInput'))].join()`);
    const after = await on(`return window.state._preFullTier`); ok(wide && pane === 'true,true,true,true' && former === '392' && after === former, `H3 the right side at its widest in the workbench stays in the column here, and the width of before is not forgotten (${[wide, pane, former, after]})`);
    await fx.evaluate(`localStorage.setItem('wcw.next.rightWidth', '392'), import('/js/look.js').then(look => { document.dispatchEvent(new Event(look.LOOK_EVENT)); return true; })`); await fx.escape(); await press('旧事二'); await beside('旧事二');

    /* ═════ E widths ═════ */
    const onLine = () => on(`document.querySelector('${line('旧事二')}').focus(); return 1`); await onLine();   // where a hand leaves the keyboard after a press
    const place = () => on(`const box = node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }, out = [...one('.app-shell').querySelectorAll('button, p, h1, h2, textarea, .bubble')].filter(seen).filter(node => { const r = node.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < box(one('.app-shell'))[0] - 1); }).map(node => node.id || node.className);
      return { shell: box(one('.app-shell')), talk: box($('stewardComposer')), his: seen($('stewardFeed')), box: box(one('.look-box') || $('promptInput')), out, wide: document.documentElement.scrollWidth - innerWidth, shut: seen($('lookShutBtn')) }`);
    for (const [width, height, apart] of [[1720, 900, true], [1440, 900, true], [1181, 800, true], [1100, 800, false], [800, 700, false], [375, 740, false]]) {
      await fx.resize(width, height); await sleep(350); const now = await place();
      ok(now.his === apart && (!apart || now.shell[0] >= now.talk[2] && now.shell[2] - now.shell[0] >= 359) && now.shell[2] === width && now.shell[3] === height && !now.out.length && now.wide <= 0 && now.shut, `E ${width}: ${apart ? 'beside his talk, both in sight' : 'it lies over his talk'}, nothing cut off, and a way out (${JSON.stringify(now)})`);
    }
    // Over his talk it is the workbench in everything: the same places, the same words. Only the way out is there in addition, at the right end of the line; 过程 and 成果 move aside for it.
    const marks = () => on(`const box = node => { const r = node.getBoundingClientRect(); return (/^look(Process|Result)Btn$/.test(node.id) ? [r.top, r.width, r.height] : [r.left, r.top, r.right, r.bottom]).map(Math.round).join(); }; return ['#threadNameBtn', '.look-here', '.look-here .look-state', '#lookProcessBtn', '#lookResultBtn', '#messages', '#promptInput', '.look-say [data-chip="model"]', '.look-say > .look-room', '#secondFolderLine', '#railOpenBtn', '#newSessionBtn'].map(s => s + ' ' + (seen(one(s)) ? box(one(s)) + (/Btn$/.test(s) ? ' ' + getComputedStyle(one(s)).fontSize : '') : 'away')).join(' | ') + ' ' + (() => { const r = $('newSessionBtn').getBoundingClientRect(); return !seen($('newSessionBtn')) || $('newSessionBtn').contains(document.elementFromPoint(r.right - 3, r.top + r.height / 2)) ? '' : 'the button of the list is covered'; })()`);
    for (const width of [1100, 900, 800, 375]) {
      await fx.resize(width, 760); await sleep(300); if (!(await fx.evaluate(BESIDE))) { await press('旧事二'); await beside('旧事二'); await sleep(200); } await onLine();
      const here = await marks(); await fx.setLens('classic'); await sleep(400); const there = await marks(); await fx.setLens('steward'); await sleep(300);
      ok(here === there, `E1 ${width}: as in the workbench (${here === there ? 'the same' : here + ' :: ' + there})`);
      ok(await fx.evaluate(BESIDE) === '' && await on(`return seen($('stewardFeed')) && seen($('stewardComposerInput'))`), `E1b ${width}: over to him, and his talk is there, not the thread`);
    }
    await fx.resize(1100, 760); await press('旧事二'); await beside('旧事二'); await fx.setLens('classic'); await on(`$('promptInput').focus(); return 1`); await fx.setLens('steward'); await sleep(300);
    ok(await on(`return $('stewardShell').contains(document.activeElement)`), `E1c from the thread over to him, whom it covered: the keyboard is on his page (${await at()})`); await fx.resize(375, 740); await sleep(200);
    await press('旧事二'); await beside('旧事二');
    await on(`$('lookShutBtn').click(); return 1`); await beside(''); ok(await on(`return seen($('stewardFeed'))`), 'E2 shut on a phone: his talk is there');
    // Its right side covers half of the talk, as in the workbench: what was said stays in sight, and the words above it end where the side begins.
    for (const width of [1150, 1100, 900]) {
      await fx.resize(width, 800); await press('旧事二'); await beside('旧事二'); await on(`$('lookProcessBtn').click(); return 1`); await sleep(500);
      const side = await on(`const box = s => { const r = one(s).getBoundingClientRect(); return [r.left, r.right].map(Math.round); }, pane = box('#toolPane'), talk = box('.chat-pane'), name = box('#threadNameBtn'), under = document.elementFromPoint(pane[0] - 24, 300);
        return { pane, talk, name, sides: box('#lookSides'), talkSeen: Boolean(under?.closest('.chat-pane')), paneSeen: Boolean(document.elementFromPoint(pane[0] + 40, 300)?.closest('#toolPane')) }`);
      ok(side.talkSeen && side.paneSeen && side.pane[1] === width && Math.abs(side.pane[1] - side.pane[0] - Math.max(360, (side.talk[1] - side.talk[0]) / 2)) <= 1 && side.sides[0] >= side.pane[0] && side.name[1] <= side.pane[0], `E2b ${width}: the side of a thread beside him covers half of its talk (${JSON.stringify(side)})`);
      await on(`$('lookShutBtn').click(); return 1`); await sleep(200); await on(`if (!$('lookShutBtn').hidden) $('lookShutBtn').click(); return 1`); await beside('');
    }
    await fx.resize(1100, 800); await hands('旧事一'); await sleep(600); ok(await fx.evaluate(BESIDE) === '', 'E3 where it would lie over his talk nothing comes by itself');
    await fx.resize(1440, 900); await press('旧事一'); await beside('旧事一'); await hands('旧事二'); await sleep(600); ok(await fx.evaluate(BESIDE) === ids['旧事一'], 'E4b he does not put another thread before a thread that asks something');
    await press('首页'); await beside('首页'); await hands('旧事二'); await beside('旧事二'); await on(`$('stewardComposerInput').value = ''; $('stewardComposerInput').focus(); return 1`); await type('ab'); await fx.resize(1100, 800); await sleep(400); await type('cd');
    const kept = [await fx.evaluate(BESIDE), await on(`return seen($('stewardComposerInput')) && $('stewardComposerInput').value`)];
    ok(kept.join() === ',abcd', `E4 the window gets narrower while somebody writes to him: he stays, the thread goes (${kept})`);
    await fx.resize(1440, 900); ok(await beside('旧事二'), 'E5 and with room for both it is there again');
    await fx.resize(1100, 800); await press('旧事二'); await beside('旧事二'); await on(`$('newSessionBtn').click(); return 1`); await sleep(300);
    ok(await on(`return seen($('stewardComposerInput')) && document.activeElement.id`) === 'stewardComposerInput', `E6 something new is begun with him: his box is there and has the keyboard (${await at()})`);

    /* ═════ F the two looks ═════ */
    await fx.resize(1440, 900); await press('首页'); await beside('首页');
    const look = async next => { await fx.evaluate(`import('/js/look.js').then(look => { look.applyLook(${next}); return true; })`); await sleep(600); };
    await look(false); await press('首页');
    ok(await fx.waitForEval(`document.getElementById('stewardDrawer').checkVisibility({ visibilityProperty: true }) && document.getElementById('stewardDrawer').dataset.sessionId === '${ids['首页']}' || null`, 100) && !(await on(`return document.documentElement.hasAttribute('data-beside') || seen($('promptInput'))`)), 'F1 in the look of today the drawer stands there, as before');
    await look(true); await press('首页');
    ok(await beside('首页') && !(await on(`return seen($('stewardDrawer'))`)), 'F2 and back: the workbench');
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
