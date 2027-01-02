#!/usr/bin/env node
'use strict';
const fs = require('node:fs'), path = require('node:path');
require('./lib/self-isolate-home.js');
// 3.5 面6 in a real browser: the line above the talk, the box below it and its two sentences, in the new look.
//   A one line of 48 px, also for a long name; the menu of the name does what the three rows of today did; 过程 and 成果 open and shut the right side
//   B the box: every part keeps its place and its width while one writes, while it runs, while the microphone speaks; stop has a button of its own
//   C the two sentences, their menus and what they save
//   D 1100, 900 and 375 pixels, dark, English: nothing out of the window, no menu out of sight
const { sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { en, openNextLookPage, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK TALK BROWSER');
const { ok } = t;
const LONG = '把华东华南华北三个大区一到九月的销售明细合并去重，写成给总经理看的两页周报，再把南京和合肥掉得最多的原因单独列出来';

(async () => {
  let fx = null;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-next-look-talk-', config: { newLook: true } });
    fx = page.fx; const { ids, press, hit } = page, on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id); ${body} })()`);
    const shown = title => fx.waitForEval(`window.state.currentSession?.id === '${ids[title]}' || null`, 200);
    const box = names => on(`return ${JSON.stringify(names)}.map(id => { const r = $(id).getBoundingClientRect(); return [id, r.left, r.top, r.width, r.height].map(x => typeof x === 'number' ? Math.round(x) : x).join(' '); })`);
    const menuOf = kind => fx.evaluate(`document.querySelector('.look-say [data-chip="${kind}"]').click(), true`);
    await fx.request('PATCH', '/api/sessions/' + ids['首页'], { title: LONG });
    await fx.setLens('classic'); await fx.resize(1440, 900); await sleep(300);
    const first = await on(`return document.querySelector('.app-shell').classList.contains('tools-collapsed') ? 'shut' : 'open'`);
    await fx.reload(); await sleep(1200);
    await press('首页'); await shown('首页'); await sleep(400);

    /* ═════ A the line and its menu ═════ */
    const line = await on(`const head = $('threadHead').getBoundingClientRect(), talk = $('messages').getBoundingClientRect(), name = $('threadNameBtn').getBoundingClientRect(), box = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(), side = $('lookProcessBtn').getBoundingClientRect(); return { high: head.height, below: talk.top - head.top, left: name.left + 8 - box.left, right: name.right - box.right, clear: side.left - name.right, cut: $('sessionTitle').scrollWidth > $('sessionTitle').clientWidth }`);
    ok(line.high === 48 && line.below === 48 && line.left === 0 && line.right <= 8 && line.clear >= 24 && line.cut, `A1 48 pixels above the talk, a long name is cut inside the column and touches nothing (${JSON.stringify(line)})`);
    ok(await on(`return [...$('threadHead').querySelectorAll('button, input, select, [role="button"]')].filter(node => node.checkVisibility()).map(node => node.id).join()`) === 'threadNameBtn,lookFolderBtn', 'A2 two things to press in it: the name and the folder');
    // What the thread is at, its folder and its branch stand beside the name; the branch is read from the files of git.
    const git = path.join(fx.work, '翻译', '.git'); fs.mkdirSync(git); fs.writeFileSync(path.join(git, 'HEAD'), 'ref: refs/heads/feature/preise\n'); await page.run('翻译', '好'); await press('翻译'); await shown('翻译');
    const beside = () => on(`return [...document.querySelectorAll('.look-here > *')].filter(node => node.checkVisibility()).map(node => node.innerText.trim()).join('|')`);
    ok(await fx.waitForEval(`document.getElementById('lookBranch').checkVisibility() || null`, 100) && /^(做完了 · \d+ 秒\|)?翻译\|feature\/preise$/.test(await beside()), `A2b beside the name: how it went, the folder, the branch (${await beside()})`);
    // Whether the name fits is a question to the layout: asked while a thread is drawn, it makes the browser lay out a half-finished page. Only the open menu needs the answer.
    await on(`const node = $('sessionTitle'), own = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollWidth'); window.askedWidth = 0; Object.defineProperty(node, 'scrollWidth', { configurable: true, get() { window.askedWidth += 1; return own.get.call(node); } }); return 1`);
    await press('首页'); await shown('首页'); ok(await fx.waitForEval(`document.getElementById('lookBranch').hidden || null`, 100), 'A2c a folder without git has no branch');
    await sleep(400); const whileDrawn = await on(`return window.askedWidth`); await on(`$('threadNameBtn').click(); return 1`); await sleep(120);
    const inMenu = await on(`const full = $('threadMenu').querySelector('.look-full'), asked = window.askedWidth; delete $('sessionTitle').scrollWidth; return [asked, !full.hidden && full.textContent === ${JSON.stringify(LONG)}]`); await fx.escape();
    ok(whileDrawn === 0 && inMenu[0] > 0 && inMenu[1], `A2d opening a thread does not ask how wide its name is; the menu does, and says the whole name (${[whileDrawn, ...inMenu]})`);
    await fx.evaluate(`document.getElementById('threadNameBtn').focus(), true`); await fx.enter(); await sleep(150);
    const lines = await on(`return [...$('threadMenu').querySelectorAll('button, input')].filter(node => node.checkVisibility()).map(node => node.id || node.dataset.act)`);
    ok(lines.join() === 'rename,pin,threadStewardWatch,threadBackToStewardBtn,another,folder,changeFolder,crew,save,remove' && await on(`return document.activeElement.dataset.act === 'rename' && $('threadMenu').querySelector('.look-full').textContent === ${JSON.stringify(LONG)}`), `A3 Enter opens its menu with the whole name on top (${lines})`);
    await fx.key('ArrowUp', { keyCode: 38 }); const last = await on(`return document.activeElement.dataset.act`); await fx.escape();
    ok(last === 'remove' && await on(`return $('threadMenu').hidden && document.activeElement.id === 'threadNameBtn'`), 'A4 the arrows go round, Esc shuts it and gives the keyboard back');
    const act = async what => { await on(`$('threadNameBtn').click(); return 1`); await sleep(100); await fx.evaluate(`document.querySelector('#threadMenu [data-act="${what}"]').click(), true`); await sleep(300); };
    const question = await on(`const saved = window.confirm; let asked = ''; window.confirm = text => { asked = text; return false; };
      try { $('threadNameBtn').click(); $('threadMenu').querySelector('[data-act="remove"]').click(); return asked; } finally { window.confirm = saved; }`);
    ok(question === zh['session.delete.ask'].replace('{{title}}', LONG) && (await fx.request('GET', '/api/sessions/' + ids['首页'])).status === 200, 'A4b deletion names the whole thread and respects Cancel');
    await act('rename'); ok(await on(`const field = document.activeElement, r = field.getBoundingClientRect(), n = $('threadNameBtn').getBoundingClientRect(); return field.tagName === 'INPUT' && r.top > n.bottom && r.top < n.bottom + 60 && r.left >= n.left`), 'A5 the field for a new name stands below the old one'); await fx.escape();
    await act('pin'); ok(await fx.waitForEval(`window.state.currentSession.pinned === true || null`, 100), 'A6 pinned');
    await on(`$('threadNameBtn').click(); return 1`); await sleep(100); ok(await on(`return $('threadMenu').querySelector('[data-act="pin"]').textContent`) === zh['look.thread.unpin'], 'A6b and the menu says how to undo it');
    await on(`$('threadStewardWatch').click(); return 1`); ok(await fx.waitForEval(`document.getElementById('threadStewardWatch').checked === false || null`, 100) && await page.wait(async () => (await fx.request('GET', '/api/sessions/' + ids['首页']))?.json?.session?.stewardWatch === false), 'A7 the steward is told to leave it alone, in the same menu'); await fx.escape();
    await act('changeFolder'); ok(await on(`return Boolean(document.querySelector('.popover .wp-pop-input'))`), 'A8 another folder: the window of today'); await fx.escape();
    await act('crew'); ok(await on(`return document.querySelector('.chat-pane').dataset.mainView === 'canvas' && $('mainViewTabChat').checkVisibility()`), 'A9 the crew, and the way back to the talk'); await on(`$('mainViewTabChat').click(); return 1`);
    ok(first.startsWith('shut'), 'A0 the first time somebody sees the new look, the right side is shut');
    const side = () => on(`return [$('toolPane').checkVisibility({ visibilityProperty: true }) ? document.querySelector('.tool-tabs .active').dataset.tab : 'shut', $('lookProcessBtn').getAttribute('aria-expanded'), $('lookResultBtn').getAttribute('aria-expanded'), document.activeElement.id].join()`);
    const go = async id => { await fx.evaluate(`document.getElementById('${id}').focus(), document.getElementById('${id}').click(), true`); await sleep(150); return side(); };
    ok((await side()).startsWith('shut,false,false'), 'A10 the right side is shut until somebody opens it');
    const before = await box(['threadNameBtn', 'promptInput']), result = await go('lookResultBtn'), during = await box(['threadNameBtn', 'promptInput']), process = await go('lookProcessBtn'), shut = await go('lookShutBtn');
    ok(result === 'artifacts,false,true,lookResultBtn' && /^(?!artifacts|changes|shut)\w[\w-]*,true,false,lookProcessBtn$/.test(process) && shut === 'shut,false,false,lookProcessBtn' && before.join() === during.join(), `A11 成果 and 过程 open their half, 收起 shuts it and gives the keyboard back, the talk stays where it is (${[result, process, shut].join(' · ')})`);

    /* ═════ B the box ═════ */
    await press('检查'); await shown('检查'); await sleep(300);
    const parts = ['composerMoreBtn', 'composerVoiceBtn', 'sendBtn'], still = await box(parts);
    ok(still.every(one => one.endsWith(' 36 36')) && await on(`const a = $('sendBtn').getBoundingClientRect(), b = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(), m = $('composerVoiceBtn').getBoundingClientRect(); return b.right - a.right === 10 && a.left - m.right === 4 && b.height === 56`), `B1 microphone and send are 36 by 36, side by side, 10 from the edge (${still.join(' · ')})`);
    ok(await on(`const above = document.querySelector('.look-above').getBoundingClientRect(), below = document.querySelector('.look-say').getBoundingClientRect(), b = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(), last = [...document.querySelectorAll('.look-say button')].filter(node => node.checkVisibility()).at(-1).getBoundingClientRect(); return above.height === 48 && above.bottom === b.top && below.height === 40 && below.top === b.bottom && b.right - last.right >= 176`), 'B2 48 pixels above it are there also when nothing is said, 40 below it, and the right end of that line is free');
    await on(`$('promptInput').focus(); return 1`); await fx.cdp.send('Input.insertText', { text: 'hang' }); const typed = await box(parts); await fx.enter();
    ok(await fx.waitForEval(`document.getElementById('talkStopBtn').checkVisibility() && window.state.streaming || null`, 200), 'B3 while it runs, stop has a button of its own');
    const running = await box(parts); await fx.cdp.send('Input.insertText', { text: '还有一句\n第二行\n第三行' }); await sleep(100); const grown = await box(parts);
    ok([typed, running, grown].every(one => one.join() === still.join()) && await on(`return $('sendBtn').title !== '' && $('steerDeliveryMode').closest('.look-say') !== null && $('sendBtn').getAttribute('class').includes('primary')`), 'B4 nothing has moved: written, sent, running, three lines written');
    // Stopped before the model has been asked, the thread has nothing to measure and rightly says nothing of the room that is left (C4c).
    if (!await fx.waitForEval(`document.getElementById('messages').innerText.includes('开工了。') || null`, 300)) throw new Error('The first words of the answer do not come');
    await on(`$('talkStopBtn').click(); return 1`);
    ok(await fx.waitForEval(`!window.state.streaming && !document.getElementById('talkStopBtn').checkVisibility() || null`, 300) && await on(`return $('promptInput').value.includes('第三行') && document.activeElement.id === 'promptInput'`) && (await box(parts)).join() === still.join(), 'B5 it stops; what was being written is still there, and so is the keyboard');
    const speaks = await on(`const mic = $('composerVoiceBtn'), text = mic.querySelector('.composer-voice-text'), was = mic.dataset.state, out = []; for (const state of ['starting', 'warming', 'recording', 'transcribing', 'error']) { mic.dataset.state = state; text.textContent = ${JSON.stringify(zh['look.voice.listening'])}; const a = text.getBoundingClientRect(), b = document.querySelector('.chat-pane .composer-box').getBoundingClientRect(); out.push([mic.offsetWidth, Math.round(a.left - b.left), Math.round(a.top + a.height / 2 - b.top)].join()); } mic.dataset.state = was; text.textContent = ''; return out`);
    ok(new Set(speaks).size === 1 && speaks[0].startsWith('36,45,') && Math.abs(Number(speaks[0].split(',')[2])) <= 1, `B6 what the microphone does stands on the upper edge of the box, and the button stays as wide as it is (${speaks[0]})`);
    await on(`$('composerMoreBtn').click(); return 1`); await sleep(150); const adds = await on(`return document.querySelector('.popover').innerText`); ok([zh['composer.attachFile'], zh['look.box.tasks'], zh['look.box.helpers']].every(one => adds.includes(one)), 'B7 behind the plus: files, tasks and skills, helpers');
    await fx.evaluate(`document.querySelector('.look-helpers').click(), true`); await sleep(150); ok(await on(`return $('agentTeamBtn').getAttribute('aria-pressed') === 'true' && $('agentTeamBtn').checkVisibility()`), 'B8 helpers asked for: it is said below the box, and one press takes it back');
    await on(`$('agentTeamBtn').click(); $('promptInput').value = ''; $('promptInput').dispatchEvent(new Event('input', { bubbles: true })); return 1`);
    ok(!await on(`return $('agentTeamBtn').checkVisibility()`), 'B8b taken back');

    /* ═════ C the two sentences ═════ */
    const says = () => on(`return [...document.querySelectorAll('.look-say .steward-chip:not(#threadMemoryChip)')].filter(node => node.checkVisibility()).map(node => node.innerText.trim()).join(' | ')`), open = kind => fx.waitForEval(`document.querySelector('.look-say [data-kind="${kind}"]:not([hidden])') ? 1 : null`, 60);
    ok(await says() === `Fake | ${zh['look.rights.default']}`, `C1 which model (nobody knows how long it thinks unless told); what it asks about (${await says()})`);
    await menuOf('model'); await open('model'); await fx.evaluate(`document.querySelector('.look-seg [data-level="high"]').click(), true`);
    ok(await fx.waitForEval(`document.querySelector('.look-seg [data-level="high"]')?.getAttribute('aria-pressed') === 'true' && window.state.currentSession.threadEffort === 'high' && !window.state.config.providers.some(one => one.reasoningEffort === 'high') || null`, 100) && (await says()).startsWith('Fake · High'), 'C2 effort is saved for this thread, the menu stays open and the sentence follows');
    await fx.evaluate(`document.querySelector('.look-say [data-chip-action="all"]').click(), true`); await sleep(100);
    ok(await on(`const menu = document.querySelector('.look-say [data-kind="model"]'); return Boolean(menu.querySelector('[data-engine-key]') && menu.querySelector('.mc-effort-select') && menu.querySelector('[data-chip-action="manageProviders"]') && menu.querySelector('[data-chip-action="setDefault"]') && menu.querySelector('.mc-del') && menu.querySelector('[data-model-follow]'))`), 'C3 behind one line stands everything the menus of today have: engines, the levels, default, delete, services');
    await fx.escape(); ok(await on(`return document.activeElement.dataset.chip === 'model'`), 'C3b Esc shuts it and gives the keyboard back');
    await menuOf('model'); await open('model'); await fx.evaluate(`document.querySelector('.look-say .look-quiet').click(), true`); await sleep(200);
    ok(await on(`const window = document.querySelector('.popover .ctx-pop'), r = window?.getBoundingClientRect(); return Boolean(r) && r.height > 100 && r.left >= 400 && r.bottom <= innerHeight`), 'C4 how much room is left: the window of today, above the box'); await fx.escape(); ok(await on(`return document.activeElement.dataset.chip === 'model'`), 'C4b and back');
    const room = await on(`const left = $('lookRoomBtn'); left.click(); return left.checkVisibility() ? left.innerText : ''`); await sleep(200); const opens = await on(`return Boolean(document.querySelector('.popover .ctx-pop'))`); await fx.escape();
    ok(/^上下文剩 \d+%$/.test(room) && opens && await on(`return document.activeElement.id === 'lookRoomBtn'`), `C4c the same from what is left of the context, at the right end of that line (${room})`);
    const saved = async () => (await fx.request('GET', '/api/sessions/' + ids['检查']))?.json?.session?.permissionMode || '';
    await menuOf('permission'); await open('permission'); await fx.evaluate(`document.querySelector('.look-say [data-permission-mode="bypass"]').click(), true`); await sleep(100);
    ok(await on(`return document.querySelector('.look-say [data-kind="permission"]').innerText.includes(${JSON.stringify(zh['look.rights.bypass.ask.plain'])}) && document.activeElement.dataset.confirm === 'cancel'`) && await saved() === '', 'C5 the level that asks nothing is asked about first, and the careful answer has the keyboard');
    await fx.evaluate(`document.querySelector('.look-say [data-confirm="cancel"]').click(), true`); await sleep(100); ok(await saved() === '' && (await says()).endsWith(zh['look.rights.default']), 'C5b never mind: nothing has changed');
    await menuOf('permission'); await open('permission'); await fx.evaluate(`document.querySelector('.look-say [data-permission-mode="auto"]').click(), true`); await sleep(100); await fx.evaluate(`document.querySelector('.look-say [data-confirm="ok"]').click(), true`);
    ok(await page.wait(async () => await saved() === 'auto') && await fx.waitForEval(`document.querySelector('.look-say [data-chip="permission"]').innerText.trim() === ${JSON.stringify(zh['look.rights.auto.you'])} || null`, 60), 'C6 危险的才问你: for this thread');
    await menuOf('permission'); await open('permission'); await fx.evaluate(`[...document.querySelectorAll('.look-say .look-act')].at(-1).click(), true`); await sleep(100);
    ok(await on(`return window.state.config.permissionMode === 'default' && document.querySelector('.look-say .look-ask').textContent === ${JSON.stringify(zh['look.rights.askAll'].replace('{{level}}', zh['look.rights.auto']))} && document.querySelector('.look-say .is-question').innerText.includes(${JSON.stringify(zh['look.rights.everywhere.also'])})`), 'C7a before new threads begin with this level, too, it is asked about, and whom it reaches is said');
    await fx.evaluate(`document.querySelector('.look-say [data-confirm="ok"]').click(), true`);
    ok(await fx.waitForEval(`window.state.config.permissionMode === 'auto' || null`, 100) && (await fx.request('GET', '/api/status'))?.json?.config?.permissionMode === 'auto', 'C7 新任务也这样: for new threads too');
    await fx.request('POST', '/api/config', { permissionMode: 'default' });

    /* ═════ D widths, night, English ═════ */
    const out = () => on(`return [...document.querySelectorAll('#threadNameBtn, .look-sides button, .composer-box, .look-say button, .look-say .steward-chip-menu, #threadMenu, .app-topbar button')].filter(node => node.checkVisibility()).filter(node => { const r = node.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1 || r.top < 0 || r.bottom > innerHeight + 1; }).map(node => node.id || node.className)`);
    const checkEffort = async (locale, theme, width, running = false) => {
      const chosen = await on(`return window.state.currentSession.threadEffort ? 1 : 0`);   // no level chosen, a service nobody knows: none is marked
      const measure = await on(`const group = document.querySelector('.look-say .look-levels');
        const menu = group.closest('.steward-chip-menu'), box = menu.getBoundingClientRect(), chip = document.querySelector('.look-say [data-chip="model"]').getBoundingClientRect();
        const choices = [...group.children], modelScope = menu.querySelector('[data-scope="model"]');
        const nodes = [...choices, modelScope];
        return { width: box.width, trigger: chip.height, gap: chip.top - box.bottom, left: chip.left - box.left, title: group.getAttribute('aria-label'),
          modelScope: modelScope.innerText, pressed: choices.filter(el => el.getAttribute('aria-pressed') === 'true').length,
          sizes: choices.map(el => [el.offsetWidth, el.offsetHeight]), names: choices.map(el => el.innerText),
          clear: nodes.every(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().bottom <= box.bottom),
          ink: nodes.map(el => [getComputedStyle(el).color, el.getAttribute('aria-pressed') === 'true' ? getComputedStyle(el).backgroundColor : getComputedStyle(menu).backgroundColor]) }`);
      const words = locale === 'zh-CN' ? zh : en;
      const ratio = Math.min(...measure.ink.map(([ink, ground]) => contrast(ink, ground, {}, theme === 'light' ? '#fff' : '#000')));
      ok(measure.width === Math.min(368, width - 16) && measure.trigger === 32 && Math.abs(measure.left) <= 1 && measure.gap >= 0 && measure.gap <= 8 &&
        measure.clear && measure.sizes.every(([w, h]) => w >= 88 && h === 32) && measure.pressed === chosen && ratio >= 4.5 &&
        measure.modelScope === words[running ? 'look.model.scopeNext' : 'look.model.scope'] &&
        measure.title === words['look.think.label'] + (chosen ? '' : ' · ' + words['provider.reasoningEffort.default']) && measure.names.join() === 'Low,High,Max',
      `D1a ${width} ${locale} ${theme} effort menu, contrast ${ratio.toFixed(2)} (${JSON.stringify(measure)})`);
    };
    for (const locale of ['zh-CN', 'en-US']) for (const theme of ['light', 'dark']) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => { document.documentElement.setAttribute('data-theme', '${theme}'); return true; })`);
      for (const width of [1440, 1180, 1100, 900, 375]) {
        await fx.resize(width, width > 400 ? 800 : 740); await fx.evaluate(`document.querySelector('#railList li[data-session-id="${ids['首页']}"] .steward-board-thread-title').click(), true`); await sleep(400);
        const wrong = await out();
        const lane = () => on(`return [...document.querySelectorAll('#messages > .message, #promptInput, #threadChips')].map(node => {
          const r = node.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join(' ');
        })`);
        const closed = await lane();
        for (const kind of ['model', 'permission']) {
          await menuOf(kind); await open(kind); wrong.push(...await out());
          if (kind === 'model') await checkEffort(locale, theme, width);
          if (kind === 'model' && width === 375) {
            ok(await on(`const menu = document.querySelector('.look-say [data-kind="model"]'), row = menu.querySelector('.look-option[data-model-id]');
              if (!row) return false;
              const aside = document.createElement('span'); aside.className = 'look-aside'; aside.textContent = 'A'.repeat(80);
              const original = row.querySelector('.look-aside'); original?.remove(); row.append(aside);
              const fits = row.querySelector('.look-option-name').offsetWidth > 0 && menu.scrollWidth <= menu.clientWidth;
              aside.remove(); if (original) row.append(original); return fits;`), 'D1e a long service label leaves room for the model in ' + locale);
          }
          await fx.escape();
          if (kind === 'model') ok(await on(`return document.activeElement.dataset.chip === 'model' && document.activeElement.getAttribute('aria-expanded') === 'false'`), `D1b ${width} Escape returns to the model`);
        }
        if (width > 760 && theme === 'light') {
          const list = await on(`const used = $('railUsedToday'), live = $('railLive'), stop = $('railStopAllBtn'), label = $('newSessionBtnLabel'), was = [used.textContent, live.hidden, stop.hidden];
            used.textContent = used.textContent.replace(/[\\d.,KM]+$/, '') + '345.6K'; live.hidden = stop.hidden = false;
            const right = node => node.getBoundingClientRect().right, seen = { word: label.textContent, label: label.offsetWidth, cut: label.offsetWidth > 1 && label.scrollWidth > label.clientWidth,
              over: Math.round(right($('newSessionBtn')) - right(document.querySelector('.look-nav'))), used: used.scrollWidth - used.clientWidth, stop: Math.round(right(stop) - right(document.querySelector('.look-foot'))), text: used.textContent };
            [used.textContent, live.hidden, stop.hidden] = was; return seen;`);
          ok(list.word && !list.cut && list.over <= 4 && list.used <= 0 && list.stop <= 0 && (width > 1119 ? list.label > 20 : list.label === 1), `D1f ${width} ${locale} the list cuts no word: ＋ stands alone where there is no room, and what was used today is all there (${JSON.stringify(list)})`);
        }
        if (width !== 1100 && theme === 'light') {
          const opened = await go('lookResultBtn'), beside = await lane();
          if (width === 1440) {
            await menuOf('model'); await open('model'); await fx.escape();
            ok((await side()).startsWith('artifacts,false,true,') && await on(`return document.activeElement.dataset.chip === 'model'`),
              `D1d ${locale} Escape closes only the model menu and leaves results open`);
          }
          await go('lookShutBtn');
          ok(opened.startsWith('artifacts,') && (width < 1120 || closed.join() === beside.join()) && closed.join() === (await lane()).join(),
            `D1c ${width} ${locale} the talk stays in place when results open beside it or cover it (${closed} / ${beside})`);
        }
        await on(`$('threadNameBtn').click(); return 1`); await sleep(120); wrong.push(...await out()); await fx.escape();
        const tidy = await on(`const n = $('threadNameBtn').getBoundingClientRect(), s = [...document.querySelectorAll('.look-sides button')].find(node => node.checkVisibility()).getBoundingClientRect(), h = $('threadHead').getBoundingClientRect(); return { high: h.top + h.height, clear: s.left - n.right, wide: document.documentElement.scrollWidth }`);
        ok(!wrong.length && tidy.high === 48 && tidy.clear >= 0 && tidy.wide <= width, `D1 ${width} ${locale} ${theme}: one line, nothing out of the window${wrong.length ? ' → ' + wrong.join() : ''} (${JSON.stringify(tidy)})`);
      }
      if (locale === 'en-US') { await on(`$('threadNameBtn').click(); return 1`); await sleep(100); const words = await on(`return [$('threadMenu'), $('lookSides'), document.querySelector('.look-say .steward-chips')].map(node => node.innerText).join(' ').replace(${JSON.stringify(LONG)}, '').replace('首页', '')`); await fx.escape(); ok(!/[\u4e00-\u9fff]/.test(words) && words.includes(en['look.thread.rename']), 'D2 English: no Chinese word is left'); }
    }
    ok((await hit('#lookResultBtn')) !== '' && await on(`const r = $('lookResultBtn').getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + 18)?.id === 'lookResultBtn' && document.elementFromPoint(40, 24)?.id === 'railOpenBtn' && document.elementFromPoint(120, 24)?.closest('#threadNameBtn') !== null`), 'D3 as narrow as a phone the word for the list, the name and 成果 stand in one line, and each can be pressed');
    const oneLine = await on(`const box = $('promptInput'), was = box.placeholder; box.placeholder = ${JSON.stringify(en['look.box.midway'] + ' ' + en['look.box.midway'])}; box.dispatchEvent(new Event('input', { bubbles: true })); const high = document.querySelector('.chat-pane .composer-box').offsetHeight; box.placeholder = was; return high`);
    ok(oneLine === 52 || oneLine === 56, `D3b what stands in the empty box never makes it higher (${oneLine})`);
    await on(`$('lookResultBtn').click(); return 1`); await sleep(400); ok(await on(`const r = $('toolPane').getBoundingClientRect(), s = $('lookShutBtn').getBoundingClientRect(); return r.left === 0 && r.width === innerWidth && document.elementFromPoint(s.left + 8, s.top + 18)?.id === 'lookShutBtn'`), 'D4 there 成果 takes the whole width, and 收起 can be pressed');
    await on(`$('lookShutBtn').click(); return 1`);
    // While it runs and somebody writes, both lines carry the most: no word lies on another, and what it asks about can still be read.
    const crowded = () => on(`const rows = [[...document.querySelectorAll('.app-topbar button, #threadNameBtn, .look-sides button')], [...document.querySelectorAll('.look-say button, .look-say select')]].map(row => row.filter(node => node.checkVisibility()).map(node => { const r = node.getBoundingClientRect(); return { name: node.id || node.dataset.chip, left: Math.round(r.left), right: Math.round(r.right) }; }).sort((one, two) => one.left - two.left)); const words = document.querySelector('.look-say [data-chip="permission"] .steward-chip-value'), stop = rows[0].find(one => one.name === 'railStopAllBtn'), result = rows[0].find(one => one.name === 'lookResultBtn'); return { on: rows.flatMap(row => row.slice(1).filter((one, i) => one.left < row[i].right).map(one => one.name)), reads: words.clientWidth >= 60 || words.scrollWidth <= words.clientWidth, gap: stop ? result.left - stop.right : null, out: rows.flat().filter(one => one.left < 0 || one.right > innerWidth).map(one => one.name), third: rows[1].map(one => one.name).join() }`);
    await fx.request('PATCH', '/api/sessions/' + ids['检查'], { permissionMode: 'auto', confirm: true }); await on(`$('railOpenBtn').click(); return 1`); await sleep(300); await press('检查'); await shown('检查'); await sleep(400);
    await on(`$('promptInput').focus(); return 1`); await fx.cdp.send('Input.insertText', { text: 'hang' }); await fx.enter(); await fx.waitForEval(`document.getElementById('talkStopBtn').checkVisibility() && window.state.streaming || null`, 200); await fx.cdp.send('Input.insertText', { text: 'one more' });
    for (const [locale, width] of [['en-US', 375], ['zh-CN', 375], ['zh-CN', 900], ['en-US', 900], ['en-US', 1440]]) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => true)`); await fx.resize(width, width > 400 ? 800 : 740); await sleep(300); const now = await crowded();
      await menuOf('model'); await open('model'); await checkEffort(locale, 'dark', width, true); await fx.escape();
      ok(!now.on.length && !now.out.length && now.reads && (width > 400 || now.gap >= 8) && now.third.includes('steerDeliveryMode'), `D5 ${width} ${locale}, running, with words in the box: nothing lies on anything (${JSON.stringify(now)})`);
    }
    ok(await on(`const mode = $('steerDeliveryMode'); return mode.title === mode.selectedOptions[0].textContent && mode.title.length > 0`), 'D5b the choice that is cut there says all of itself when one points at it');
    await menuOf('model'); await open('model');
    await on(`document.querySelector('.look-seg [data-level="low"]').click(); return 1`);
    ok(await fx.waitForEval(`window.state.streaming && window.state.currentSession.threadEffort === 'low' && document.querySelector('.look-seg [data-level="low"]')?.getAttribute('aria-pressed') === 'true' || null`, 100),
      'D5c a change while the model is answering is saved without ending the turn');
    await fx.escape();
    await on(`$('talkStopBtn').click(); return 1`); await fx.waitForEval(`!window.state.streaming || null`, 300); await fx.resize(375, 740);
    ok((await fx.request('GET', '/api/sessions/' + ids['检查'] + '?view=head')).json.session.threadEffort === 'low', 'D5d stopping the turn keeps the new setting');
    await on(`if ($('agentTeamBtn').getAttribute('aria-pressed') !== 'true') $('agentTeamBtn').click(); return 1`); await sleep(300); const asked = await crowded(); await on(`$('agentTeamBtn').click(); return 1`);
    ok(!asked.on.length && !asked.out.length && asked.reads && asked.third.includes('agentTeamBtn'), `D6 the same when helpers were asked for (${JSON.stringify(asked)})`);
    // The long catalog is local to this paint. No service is changed or contacted.
    const catalog = await on(`
      const config = window.state.config, before = config.providers, name = 'VeryLongName'.repeat(12);
      const trigger = document.querySelector('.look-say [data-chip="model"]'), menu = document.querySelector('.look-say [data-kind="model"]');
      const fits = () => menu.scrollWidth <= menu.clientWidth + 1 && menu.getBoundingClientRect().right <= innerWidth;
      try {
        config.providers = [{ id: 'many', label: name, baseUrl: 'https://many.example', model: 'entry-0',
          models: Array.from({ length: 100 }, (_, i) => ({ id: 'entry-' + i, label: name + i })) },
          { id: 'second', label: name + '-second', baseUrl: 'https://second.example', model: 'entry-0', models: [{ id: 'entry-0', label: name + '0' }] }];
        trigger.click();
        const rows = [...menu.querySelectorAll('[data-model-id]')], short = fits() && rows.length === 101 &&
          rows.every(row => row.title.includes(name) && row.querySelector('.look-option-name').clientWidth > 40);
        const field = menu.querySelector('input'), list = menu.querySelector('.look-models'), levels = menu.querySelector('.look-levels'), scrolls = list.scrollHeight > list.clientHeight && (!levels || levels.getBoundingClientRect().bottom <= innerHeight) && document.activeElement === field;
        field.value = 'entry-99'; field.dispatchEvent(new Event('input')); const once = [...list.querySelectorAll('[data-model-id]')].map(row => row.dataset.modelId).join() === 'entry-99';
        menu.querySelector('[data-chip-action="all"]').click();
        const input = menu.querySelector('input'), wide = fits() && document.activeElement === input;
        input.value = 'entry-99'; input.dispatchEvent(new Event('input'));
        return { short, scrolls, once, wide, found: fits() && Boolean(menu.querySelector('[data-model-id="entry-99"]')) && !menu.querySelector('[data-model-id="entry-98"]') };
      } finally {
        config.providers = before;
        if (!menu.hidden) trigger.click();
      }`);
    ok(catalog.short && catalog.scrolls && catalog.once && catalog.wide && catalog.found, `D7 English at 375 px, long names and a hundred models remain searchable (${JSON.stringify(catalog)})`);
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
