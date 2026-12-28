#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { sleep } = require('./lib/browser-fixture');
const { SCANS, en, openAskingThreads, zh } = require('./lib/asking-threads');
const t = createRunner('NEXT LOOK COUNT BROWSER'), { ok } = t;
const scan = '清掉两年前的旧扫描件', other = '三张销售表合成周报';

// Measured in the open thread, on the same pending request at each width.
function measure(piece) {
  const one = selector => piece.querySelector(selector), rect = node => node.getBoundingClientRect();
  const names = one('.look-names'), rows = [...names.children], pair = [...piece.querySelectorAll('.look-pair button')];
  const texts = [...piece.querySelectorAll('.look-asked-title, .look-asked-lost, .look-asked-note, .look-names span, .look-asked-links button, .look-pair button, .look-asked-hold')];
  const page = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const colours = texts.map(node => {
    let ground = node;
    while (ground && getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)') ground = ground.parentElement;
    return [getComputedStyle(node).color, ground ? getComputedStyle(ground).backgroundColor : page, page];
  });
  const fits = texts.every(node => rect(node).left >= 0 && rect(node).right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1);
  const buttons = texts.filter(node => node.matches('button'));
  return {
    colours, fits, title: one('.look-asked-title').textContent, lost: one('.look-asked-lost')?.textContent,
    note: one('.look-asked-note')?.textContent, columns: new Set(rows.map(node => rect(node).left)).size,
    names: rows.map(node => node.getAttribute('aria-label')), list: names.getAttribute('role'), label: names.getAttribute('aria-label'),
    low: Math.min(...buttons.map(node => rect(node).height)), same: rect(pair[0]).width === rect(pair[1]).width,
    order: rect(one('.look-asked-lost')).bottom <= rect(names).top && rect(names).bottom <= rect(pair[0]).top,
    all: one('[data-focus="all"]').getAttribute('aria-expanded'), width: rect(names).width
  };
}

(async () => {
  let w;
  try {
    const move = '移出扫描件';
    w = await openAskingThreads({ ok, prefix: 'ruyi-count-', threads: [scan, other, move] });
    const { fx, dirs, piece, pending, until, goTo } = w;
    const paths = SCANS.map(file => '扫描件/' + file), first = path.join(dirs[scan], paths[0]);
    fs.truncateSync(first, 7 * 1024 * 1024);
    const old = new Date(); old.setFullYear(old.getFullYear() - 3);
    for (const file of paths) fs.utimesSync(path.join(dirs[scan], file), old, old);
    await fx.setLens('classic'); await goTo(scan, '删');
    const [request] = await pending(), impact = request.fileImpact;
    ok(!request.revertible && !impact?.partial && impact?.unmodifiedTwoYears && impact.bytes === fs.statSync(first).size + 22 &&
      JSON.stringify(impact.paths) === JSON.stringify(paths), 'the pending request lists the 23 files in order, including the oversize file');
    const bounds = () => piece(`return [piece.querySelector('.look-asked-title'),piece.querySelector('.look-names'),$('promptInput')].map(node => {
      const r = node.getBoundingClientRect(); return [r.x,r.y,r.width,r.height].join(); }).join('|')`);
    for (const [locale, words] of [['zh-CN', zh], ['en-US', en]]) for (const theme of ['light', 'dark']) {
      await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('${locale}')).then(() => { document.documentElement.setAttribute('data-theme','${theme}'); return true; })`);
      for (const width of [1440, 1180, 900, 375]) {
        await fx.resize(width, width === 375 ? 780 : 900); await sleep(320);
        const label = [locale, theme, width].join(' '), m = await piece(`return (${measure})(piece)`);
        const ratio = Math.min(...m.colours.map(([ink, bg, page]) => contrast(ink, bg, {}, page)));
        ok(m.title === words['look.ask.delete.in'].replace('{{folder}}', '扫描件').replace('{{n}}', '23') &&
          m.lost === words['look.ask.lost.deleted'] && m.note.includes('7.0 MB') && m.order, label + ' consequence, recovery, size and names in order');
        ok(m.note.includes(words['look.ask.oldFiles'].replace('{{size}}', '7.0 MB')), label + ' the age comes from all 23 modification times');
        ok(m.all === 'false' && m.label === words['look.ask.checkedNames'] && m.list === 'list' &&
          JSON.stringify(m.names) === JSON.stringify(paths.slice(0, 6)), label + ' six full accessible names');
        ok(m.fits && m.same && m.low >= 32 && m.columns === (width === 375 ? 1 : 2) && ratio >= 4.5,
          label + ' equal answers, no overflow, targets at least 32 px, minimum contrast ' + ratio.toFixed(2));
        const before = await bounds(), side = width === 375 ? 'lookResultBtn' : 'lookProcessBtn';
        await piece(`$('${side}').click(); return true`); await sleep(300);
        const open = await piece(`return $('${side}').getAttribute('aria-expanded')`), during = await bounds();
        await piece(`$('lookShutBtn').click(); return true`); await sleep(300);
        const back = await piece(`return document.activeElement.id`);
        ok(open === 'true' && back === side && before === during && before === await bounds(), label + ' the title, list and composer stay put, focus returns to ' + side);
      }
    }
    const key = async name => { await piece(`piece.querySelector('[data-focus="${name}"]').focus(); return true`); await fx.enter(); };
    await key('all');
    ok(await piece(`const list = piece.querySelector('.look-names.is-all');
      return innerWidth === 375 && list.children.length === 23 && list.getBoundingClientRect().height <= 164 &&
        [...list.children].every(row => row.scrollWidth <= row.clientWidth + 1) &&
        piece.querySelector('.look-pair').getBoundingClientRect().bottom <= $('messages').getBoundingClientRect().bottom`),
      'on a phone the whole list scrolls in one column and both answers stay visible');
    await key('all');
    await fx.resize(1440, 900); await sleep(350);
    await key('all');
    const full = await piece(`const list = piece.querySelector('.look-names'), more = piece.querySelector('[data-focus="all"]');
      return list.children.length === 23 && list.tabIndex === 0 && list.id === more.getAttribute('aria-controls') &&
        more.getAttribute('aria-expanded') === 'true' && list.getBoundingClientRect().height <= 192 && list.scrollHeight > list.clientHeight &&
        piece.querySelector('.look-pair').getBoundingClientRect().bottom <= $('messages').getBoundingClientRect().bottom`);
    ok(full, 'the keyboard opens the scrollable list without displacing the answers');
    await piece(`const list = piece.querySelector('.look-names'); list.scrollTop = list.scrollHeight; return true`);
    await sleep(100);
    await w.press(other); await w.shown(other);
    ok(await until('!piece && !card'), 'switching threads leaves the running request in its own thread');
    await goTo(scan);
    ok(await piece(`const list = piece.querySelector('.look-names.is-all');
      return piece.dataset.id === '${request.id}' && list?.scrollTop > 0 && list.lastChild.title === ${JSON.stringify(paths.at(-1))}`),
      'coming back keeps the expanded list at its previous position');
    await key('raw'); await fx.escape();
    ok(await piece(`return !!piece.querySelector('.look-names.is-all') && !piece.querySelector('.is-raw') && document.activeElement.dataset.focus === 'raw'`), 'Escape returns to the details button first');
    await piece(`piece.querySelector('.look-names').focus(); return true`); await fx.escape();
    ok(await piece(`return piece.querySelector('.look-names').children.length === 6 && document.activeElement.dataset.focus === 'all'`), 'Escape returns to the list button');
    await key('yes'); await fx.key('1', { keyCode: 49 }); await fx.key('2', { keyCode: 50 });
    ok((await pending())[0]?.id === request.id && paths.every(file => fs.existsSync(path.join(dirs[scan], file))), 'Enter and numbers grant nothing');
    await fx.reload(); await fx.setLens('classic'); await goTo(scan);
    ok(await piece(`return piece.dataset.id === '${request.id}' && piece.querySelector('.look-asked-note').textContent.includes('7.0 MB')`), 'reload retains the same count and size');
    await fx.request('POST', '/api/config', { newLook: false });
    await fx.evaluate(`import('/js/util.js').then(m => { window.state.config.newLook = false; m.announceConfigChanged('test'); return true; })`);
    ok(await until(`!piece && document.querySelector('.permission-modal .perm-revert.no') && [...document.querySelectorAll('.permission-modal .perm-plain')].some(node => node.textContent.includes('23') && node.textContent.includes('${SCANS[0]}'))`), 'the classic prompt has the count, first name and recovery warning');
    ok(await piece(`const files = document.querySelector('.permission-modal .perm-files');
      files.querySelector('summary').click();
      return files.open && files.querySelector('pre').textContent === ${JSON.stringify(paths.join('\n'))}`), 'the classic prompt expands to the same checked names in order');
    await fx.request('POST', '/api/config', { newLook: true });
    await fx.evaluate(`import('/js/util.js').then(m => { window.state.config.newLook = true; m.announceConfigChanged('test'); return true; })`);
    await until(`piece?.dataset.id === '${request.id}'`); await key('all');
    await piece(`piece.querySelector('.look-names').focus(); return true`);
    await fx.request('POST', '/api/permission/decision', { requestId: request.id, behavior: 'deny' });
    ok(await until(`!piece && !card && document.activeElement.id === 'promptInput'`) &&
      !(await pending()).some(iv => iv.id === request.id) && paths.every(file => fs.existsSync(path.join(dirs[scan], file))),
      'a denial from another client returns focus, closes the list and leaves every file intact');
    await goTo(other, '删');
    const next = await w.asked(other);
    ok(next?.fileImpact?.paths.length === paths.length && !next.fileImpact.partial, 'the second thread has its own review');
    const changed = path.join(dirs[other], paths.at(-1));
    fs.appendFileSync(changed, ' changed');
    await fx.request('POST', '/api/permission/decision', { requestId: next.id, behavior: 'allow' });
    ok(await w.heard('workspace_file_changed') && paths.every(file => fs.existsSync(path.join(dirs[other], file))) &&
      fs.readFileSync(changed, 'utf8') === 'x changed', 'a change during the wait stops the approved batch before the first deletion');
    await goTo(scan, '原地复制');
    const copy = await w.asked(scan);
    const counts = [en, zh].map(table => table['look.ask.files.overwrite'].replace('{{count}}', '1'));
    ok(copy.fileImpact?.kind !== 'overwrite' && await piece(`return !${JSON.stringify(counts)}.some(text => piece.innerText.includes(text))`),
      'copying onto the same file counts no replacement');
    await fx.request('POST', '/api/permission/decision', { requestId: copy.id, behavior: 'deny' });
    w.run(move, '移动');
    const question = await w.asked(move), source = path.join(dirs[move], paths[0]);
    ok(question.revertible && question.fileImpact?.kind !== 'overwrite', 'a small move to a new path offers recovery');
    fs.truncateSync(source, 7000000);
    w.tools.length = 0;
    await fx.request('POST', '/api/permission/decision', { requestId: question.id, behavior: 'allow' });
    ok(await w.heard('workspace_file_changed') && fs.statSync(source).size === 7000000 && !fs.existsSync(path.join(dirs[move], '移出.pdf')),
      'a move stops if the source grows beyond the checkpoint during approval');
    ok(!fx.exceptions.length, 'no page errors ' + fx.exceptions.slice(0, 2).join(' '));
  } catch (error) { t.fail('fatal ' + (error.stack || error)); }
  finally { if (w) await w.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
