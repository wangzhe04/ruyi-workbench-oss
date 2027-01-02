#!/usr/bin/env node
'use strict';
// The list on the left as it was agreed on the sample (4.0): what is going on stands on top, the rest by day or by folder, each thread in one place, and
// nothing moves under the mouse or the keyboard. Goes through it as a person would: presses, several at once, put away and back, move, delete, keys.
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { NAMED, MARKER, idOf, taskId, seed, takeOver, change } = require('./lib/rail-world');

const t = createRunner('RAIL NOW BROWSER'), { ok } = t;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  let fx = null;
  try {
    const provider = { id: 'fake', label: 'Fake', type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/fake', apiKey: 'browser-fixture-auth-only', model: 'fake-model', models: [{ id: 'fake-model', label: 'fake-model' }] };
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-rail-now-', width: 1440, height: 900, beforeServe: one => seed(one), config: { theme: 'light', newLook: true, threadIndexRecent: 60, providers: [provider] } });
    await fx.setLens('classic'); await takeOver(fx);
    const tools = `const $$ = s => [...document.querySelectorAll(s)], rail = document.getElementById('railList'), txt = n => (n?.textContent || '').replace(/\\s+/g, ' ').trim(), lines = (from = rail) => [...from.querySelectorAll('li.steward-board-thread')],
      nameOf = li => txt(li.querySelector('.steward-board-thread-title, .rail-job-words')), part = key => rail.querySelector('[data-group="' + key + '"]'), names = key => part(key) ? lines(part(key)).map(nameOf) : null, line = id => rail.querySelector('li[data-session-id="' + id + '"]'), side = li => txt(li?.querySelector('.rail-word')),
      toasts = () => $$('.toast').map(txt).join(' | ');`;
    const ev = body => fx.evaluate(`(() => { ${tools} ${body} })()`), until = (expr, tries = 200) => fx.waitForEval(`(() => { ${tools} return (${expr}) || null; })()`, tries);
    const mouse = (type, x, y, modifiers = 0) => fx.cdp.send('Input.dispatchMouseEvent', { type, x, y, modifiers, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) });
    const spot = selector => fx.evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return null; node.scrollIntoView({ block: 'nearest' }); const box = node.getBoundingClientRect(), x = box.left + Math.min(box.width / 2, 90), y = box.top + box.height / 2, hit = document.elementFromPoint(x, y); return { x, y, hit: Boolean(hit) && !node.disabled && (node.contains(hit) || hit.contains(node)), on: hit?.className || hit?.tagName || '' }; })()`);
    const point = async selector => { let at = null; for (let i = 0; i < 20 && !at?.hit; i += 1) { if (i) await sleep(100); at = await spot(selector); } if (!at?.hit) throw new Error('cannot be pressed: ' + selector + ' ' + JSON.stringify(at)); await mouse('mouseMoved', at.x, at.y); return at; };   // the page may still be drawing, or what was pressed before is still on its way
    const press = async (selector, modifiers = 0) => { const at = await point(selector); await mouse('mousePressed', at.x, at.y, modifiers); await mouse('mouseReleased', at.x, at.y, modifiers); await sleep(60); };
    const leave = async () => { await mouse('mouseMoved', 900, 420); await sleep(80); }, title = n => `#railList li[data-session-id="${idOf(n)}"] .steward-board-thread-title`, task = name => `#railList li[data-mission-id="${taskId(name)}"] .rail-job-fold`;
    const undo = async words => { const note = `$$('.toast').find(one => txt(one).includes(${JSON.stringify(words)}))?.querySelector('button')`; await until(note); await ev(`${note}.click(); return 1`); };
    const CTRL = 2, SHIFT = 8, head = () => ev(`return txt(document.getElementById('sessionTitle'))`);
    await until(`lines().length > 30 && names('now')?.length === 8 && rail.querySelector('[data-mark="pin"]')`);   // what is pinned is known a moment later

    /* ── 1. as on the sample ── */
    const first = await ev(`return { parts: [...rail.children].map(one => one.dataset.group), heads: $$('#railList .rail-day h3').map(txt), now: names('now'), side: lines(part('now')).map(side), more: lines(part('now')).map(li => txt(li.querySelector('.rail-more'))), high: lines(part('now')).map(li => li.getBoundingClientRect().height), pinned: names('pinned'), today: names('d:0'), order: txt(part('d:0').querySelector('.rail-order')), tail: txt(rail.lastElementChild), counts: txt(document.getElementById('railCounts')) }`);
    ok(same(first.parts, ['now', 'pinned', 'd:0', 'd:1', 'd:2', 'd:3', 'tail']) && same(first.heads, ['现在8', '置顶', '今天', '昨天', '这周', '更早']), 'now on top, then by day ' + JSON.stringify([first.parts, first.heads]));
    ok(same(first.now, ['首页改版：标题和首屏', '清理重复的扫描件', '给客户甲的报价单第三版', '论文第四章翻译', '上线检查', '合同编号核对', '回款核对', '渠道毛利']), 'what waits, what has failed, what runs, what stands in line ' + first.now);
    ok(same(first.side, ['等你 12 分', '等你 26 分', '等你 41 分', '失败', '180/312', '7 分', '84/120', '排队']), 'each says how long or how far ' + first.side);
    ok(first.more[0] === '首页标题用哪一句？' && first.more[3] && first.more.slice(4).every(text => !text) && first.high.slice(0, 4).every(h => h > 48) && first.high.slice(4).every(h => h <= 36), 'two lines for what waits or failed, one for the others ' + JSON.stringify([first.more, first.high]));
    ok(same(first.pinned, ['差旅标准问答']) && same(first.today, ['三季度销售', '提成计算表', '发版说明', '官网改版', '论文翻译', '周会纪要']), 'what is pinned has a heading of its own, then today: tasks and threads by time ' + [first.pinned, first.today]);
    ok(first.order === '按时间' && /^更早的 \d+ 条$/.test(first.tail), 'the order stands beside the first day, the last line says how many more ' + [first.order, first.tail]);
    const once = await ev(`const ids = lines().map(li => li.dataset.sessionId).filter(Boolean); return { twice: ids.length - new Set(ids).size, tasks: lines().filter(li => li.dataset.missionId).map(li => nameOf(li) + txt(li.querySelector('.rail-job-number')) + side(li)) }`);
    ok(once.twice === 0, 'no thread stands twice'); ok(same(once.tasks, ['三季度销售2运行', '官网改版4等你', '论文翻译3失败', '合同归档1等你']), 'a task says how many threads open beneath it, and the worst that one of its threads is at ' + once.tasks);

    /* ── 2. press: a thread, a task ── */
    await press(title(0)); ok(Boolean(await until(`txt(document.getElementById('sessionTitle')) === '首页改版：标题和首屏'`)), 'a press opens the thread ' + await head());
    await press(task('论文翻译')); ok(same(await ev(`return lines().filter(li => li.classList.contains('is-kid')).map(nameOf)`), ['论文第三章翻译', '论文第二章翻译', '论文第一章翻译']), 'a task opens on a press');
    await press(task('论文翻译')); ok(await ev(`return lines().every(li => !li.classList.contains('is-kid'))`), 'and folds on the next');

    /* ── 3. under the mouse nothing moves ── */
    await point(title(1)); const tops = `Object.fromEntries(lines().filter(li => li.dataset.sessionId).map(li => [li.dataset.sessionId, Math.round(li.getBoundingClientRect().top)]))`, before = await ev(`return ${tops}`);
    await change(fx, { 0: 'run', 4: 'quiet', 9: 'wait' });
    ok(Boolean(await until(`side(line('${idOf(9)}')).startsWith('等你') && !side(line('${idOf(0)}')).startsWith('等你')`)), 'the words change at once');
    const during = await ev(`return { tops: ${tops}, now: names('now').length, count: txt(document.querySelector('.look-count[data-kind="run"] strong')) }`);
    ok(same(before, during.tops) && during.now === 8, 'and no line has moved ' + JSON.stringify(Object.keys(before).filter(id => before[id] !== during.tops[id]))); ok(during.count === '3', 'the numbers on top are right meanwhile ' + during.count);
    await leave(); ok(Boolean(await until(`names('now')[0] === '清理重复的扫描件' && names('now').includes('提成计算表') && !names('now').includes('上线检查')`)), 'when the mouse leaves, each goes to its place ' + await ev(`return names('now')`));
    await change(fx, { 0: 'wait', 4: 'run', 9: 'quiet' }); await until(`names('now')[0] === '首页改版：标题和首屏'`);

    /* ── 3b. but one that begins to wait is there at once, also out of a folded task; the line under the mouse stays under it ── */
    await point(title(10)); const held = `Math.round(line('${idOf(10)}').getBoundingClientRect().top)`, stood = await ev(`return ${held}`); ok(!await ev(`return Boolean(line('${idOf(15)}'))`), 'its task is folded');
    await change(fx, { 15: 'wait' }); ok(Boolean(await until(`line('${idOf(15)}') && side(line('${idOf(15)}')).startsWith('等你') && names('now').at(-1) === '论文第三章翻译'`)), 'a thread in a folded task asks something: it stands on top now ' + await ev(`return names('now')`));
    const moved = await ev(`let pane = rail; while (pane && !/auto|scroll/.test(getComputedStyle(pane).overflowY)) pane = pane.parentElement; return { by: ${held} - ${stood}, over: line('${idOf(10)}').matches(':hover'), pane: [pane?.id || pane?.className, pane?.scrollTop, pane?.scrollHeight, pane?.clientHeight] }`); ok(Math.abs(moved.by) < 2 && moved.over, 'the line under the mouse is still under it ' + JSON.stringify(moved));
    await change(fx, { 15: 'quiet' }); await leave(); await until(`!names('now').includes('论文第三章翻译')`);

    /* ── 4. a failed one that was looked at goes back to its day ── */
    await press(title(3)); await until(`txt(document.getElementById('sessionTitle')) === '论文第四章翻译'`);
    ok(Boolean(await until(`txt(document.querySelector('.look-count[data-kind="fail"] strong')) === '0'`, 400)), 'looked at, it is no longer counted'); ok(await ev(`return names('now').includes('论文第四章翻译')`), 'it stays while the mouse is there');
    await leave(); ok(Boolean(await until(`!names('now').includes('论文第四章翻译') && lines(part('d:0')).some(li => li.dataset.sessionId === '${idOf(3)}' && li.classList.contains('is-kid'))`)), 'then it stands in its task ' + await ev(`return names('d:0')`));
    ok(await ev(`return side(line('${idOf(3)}'))`) === '失败 22:22', 'and still says that it failed ' + await ev(`return side(line('${idOf(3)}'))`));

    /* ── 5. by folder, and back ── */
    await press('.rail-order'); ok(same(await ev(`return $$('.popover [role^="menuitem"]').map(one => txt(one) + one.getAttribute('aria-checked'))`), ['按时间true', '按文件夹false', '显示文件夹名false']), 'the order has a small menu');
    await press('.popover [role^="menuitem"]:nth-child(2)'); await leave();
    const folders = await ev(`return { heads: $$('#railList .rail-day h3').map(txt), sales: names('f:' + $$('#railList [data-group^="f:"]').map(one => one.dataset.group).find(key => key.endsWith('/sales')).slice(2)), tasks: $$('#railList .rail-job').length }`);
    ok(same(folders.heads.slice(0, 4), ['现在7', '文件夹', 'thesis', 'sales']) && folders.tasks === 0 && same(folders.sales, ['三季度销售季报', '提成计算表', '客户去重', '价目表核对']), 'each thread stands in its folder ' + JSON.stringify(folders));
    await fx.reload(); ok(Boolean(await until(`txt(document.querySelector('.rail-order')) === '按文件夹'`)), 'kept when the page is loaded again');
    await press('.rail-order'); await press('.popover [role^="menuitem"]:nth-child(1)'); await press('.rail-order'); await press('.popover [role^="menuitem"]:last-child'); await leave();
    ok(Boolean(await until(`txt(line('${idOf(10)}').querySelector('.rail-where')) === 'app' && txt(line('${idOf(22)}').querySelector('.rail-where')) === 'quote-a'`)), 'the folder stands beside the name when one wants it');
    await press('.rail-order'); await press('.popover [role^="menuitem"]:last-child'); await leave(); ok(await ev(`return txt(line('${idOf(10)}').querySelector('.rail-where')) === '' && txt(line('${idOf(23)}').querySelector('.rail-where')) === 'quote-b'`), 'else only where two begin alike');

    /* ── 6. older ones ── */
    const had = await ev(`return { rows: lines().length, left: Number(txt(rail.lastElementChild).replace(/\\D/g, '')) }`); await press('.rail-older');
    ok(Boolean(await until(`lines().length > ${had.rows} + 40 || !document.querySelector('.rail-older')`)), 'the last line brings the next part'); const now = await ev(`return { rows: lines().length, left: Number(txt(document.querySelector('.rail-older')).replace(/\\D/g, '')) }`);
    ok(now.rows - had.rows === had.left - now.left, 'and its number goes down by as many ' + JSON.stringify([had, now]));

    /* ── 7. several at once ── */
    await press(title(9), CTRL); await press(title(10), CTRL); await press(title(16)); ok(await ev(`return txt(document.querySelector('.rail-picks-count')) === '已选 3' && !document.querySelector('.look-foot').getClientRects().length`), 'three are chosen, the bar stands where the foot was');
    await fx.key('Escape', { keyCode: 27 }); ok(await ev(`return !document.querySelector('.rail-picks') && Boolean(document.querySelector('.look-foot').getClientRects().length)`), 'Escape ends it');
    await press(title(17), CTRL); await press(title(23), SHIFT); ok(await ev(`return Number(txt(document.querySelector('.rail-picks-count')).replace(/\\D/g, '')) === lines(part('d:1')).filter(li => li.classList.contains('is-picked')).length && lines(part('d:1')).filter(li => li.dataset.sessionId && !li.classList.contains('is-picked')).length === 1`), 'Shift takes all from there to here ' + await ev(`return txt(document.querySelector('.rail-picks-count'))`));
    await press('.rail-picks [data-pick="end"]'); await point(title(9)); await press(`#railList li[data-session-id="${idOf(9)}"] .rail-tick`); ok(await ev(`return line('${idOf(9)}').classList.contains('is-picked') && line('${idOf(9)}').querySelector('.rail-tick').getAttribute('aria-checked') === 'true'`), 'the box that stands in place of the mark chooses, too');
    ok(await head() === '论文第四章翻译', 'choosing opens nothing');

    /* ── 8. put away, and back ── */
    await press(title(10)); await press('.rail-picks [data-pick="archive"]');
    ok(Boolean(await until(`!line('${idOf(9)}') && !line('${idOf(10)}') && !document.querySelector('.rail-picks')`)), 'put away: they are gone from the list'); ok(Boolean(await until(`toasts().includes('已归档 2 条')`)), 'and that is said ' + await ev(`return toasts()`));   // what runs stays: the service says so (rail-real)
    await undo('已归档 2 条'); ok(Boolean(await until(`line('${idOf(9)}') && line('${idOf(10)}')`)), 'taken back at once');
    await press(title(9), CTRL); await press('.rail-picks [data-pick="archive"]'); await until(`!line('${idOf(9)}')`); await leave();
    ok(Boolean(await until(`txt(document.getElementById('railArchivedBtn')) === '已归档 1'`)), '「更多」 says how many were put away ' + await ev(`return txt(document.getElementById('railArchivedBtn'))`));
    await press('#appGearBtn'); await press('#railArchivedBtn'); ok(Boolean(await until(`names('away')?.includes('提成计算表') && rail.children.length === 1`)), 'and shows them'); await leave();
    const menuOf = n => ev(`return [...line('${idOf(n)}').querySelectorAll('.steward-board-actions [data-action]')].map(one => one.dataset.action + ' ' + txt(one)).filter(one => /^(pick|archive) /.test(one)).join()`);
    ok(await menuOf(9) === 'pick 选择,archive 放回列表', 'the menu of a line says what it does there ' + await menuOf(9));
    await press(title(9), CTRL); ok(await ev(`return txt(document.querySelector('.rail-picks [data-pick="back"]')) === '放回列表'`), 'there one can put them back'); await press('.rail-picks [data-pick="back"]'); await until(`!names('away')?.includes('提成计算表')`);
await leave(); ok(Boolean(await until(`names('d:0')?.includes('提成计算表')`)), 'the last one was put back: the list itself again, and it stands in its day ' + JSON.stringify(await ev(`return [names('away'), names('d:0')]`)));
    await ev(`document.getElementById('railBoardBtn').click(); return 1`); await until(`document.querySelector('.app-frame.rail-board')`); await sleep(200); await ev(`document.getElementById('railBoardBtn').click(); return 1`); await until(`!document.querySelector('.app-frame.rail-board') && line('${idOf(9)}')`);
    ok(await menuOf(9) === 'pick 选择,archive 归档', 'the same after a look at the board ' + await menuOf(9));

    /* ── 9. to a task ── */
    await press(title(9), CTRL); await press(title(10)); await press('.rail-picks [data-pick="move"]'); ok(same(await ev(`return $$('.rail-tasks-menu .look-item').map(txt).sort()`), ['三季度销售', '论文翻译', '合同归档', '官网改版'].sort()), 'the tasks that are there ' + await ev(`return $$('.rail-tasks-menu .look-item').map(txt)`));
    await ev(`$$('.rail-tasks-menu .look-item').find(one => txt(one) === '三季度销售').click(); return 1`); await leave(); ok(Boolean(await until(`txt(rail.querySelector('li[data-mission-id="${taskId('三季度销售')}"] .rail-job-number')) === '4' && !names('d:0').includes('提成计算表')`, 400)), 'two threads are in the task now');
    await undo('移到「三季度销售」'); ok(Boolean(await until(`names('d:0').includes('提成计算表') && txt(rail.querySelector('li[data-mission-id="${taskId('三季度销售')}"] .rail-job-number')) === '2'`, 400)), 'taken back');

    /* ── 10. delete ── */
    await press(title(10), CTRL); await press(title(16)); await press(title(5)); await press('.rail-picks [data-pick="delete"]'); ok(Boolean(await until(`txt(document.querySelector('.confirm-panel .confirm-body')).includes('2 条')`)), 'it asks once, with the number of those that will go ' + await ev(`return txt(document.querySelector('.confirm-panel'))`));
    await ev(`document.querySelector('.confirm-panel [data-confirm="cancel"]').click(); return 1`); await sleep(300); ok(await ev(`return Boolean(line('${idOf(10)}')) && txt(document.querySelector('.rail-picks-count')) === '已选 3'`), 'no: nothing has happened, and they are still chosen');
    await press('.rail-picks [data-pick="delete"]'); await until(`document.querySelector('.confirm-panel [data-confirm="ok"]')`); await ev(`document.querySelector('.confirm-panel [data-confirm="ok"]').click(); return 1`);
    ok(Boolean(await until(`!line('${idOf(10)}') && !line('${idOf(16)}') && line('${idOf(5)}')`, 400)), 'yes: two are gone, the one that runs is there'); ok((await fx.request('GET', '/api/sessions/' + idOf(10)))?.status === 404 && (await fx.request('GET', '/api/sessions/' + idOf(5)))?.status === 200, 'for the server, too');
    await leave();

    /* ── 11. one number alone ── */
    await press('.look-count[data-kind="wait"]'); ok(same(await ev(`return [lines().map(nameOf), $$('#railList .rail-day').length]`), [['首页改版：标题和首屏', '清理重复的扫描件', '给客户甲的报价单第三版'], 0]), 'only what waits for the person'); await press('.look-count[data-kind="wait"]'); ok(await ev(`return names('now').length > 3`), 'pressed again: all');

    /* ── 12. the keyboard ── */
    await ev(`document.activeElement.blur(); return 1`); await leave();
    const key = async (name, keyCode, modifiers = 0) => { await fx.key(name, { keyCode, modifiers }); await sleep(40); }, at = () => ev(`const one = document.activeElement, li = one.closest('li'); return li ? nameOf(li) : one.className`);
    ok(await ev(`return $$('#railList [tabindex="0"]').filter(one => !one.matches('.rail-tick') && one.matches('.steward-board-thread-title, .rail-job-fold, .rail-older')).length`) === 1, 'one line of the list has the Tab key');
    await ev(`rail.querySelector('.steward-board-thread-title').focus(); return 1`); await key('ArrowDown', 40); ok(await at() === '清理重复的扫描件', 'down goes to the next line ' + await at());
    await key('End', 35); ok(await ev(`const all = $$('#railList .steward-board-thread-title, #railList .rail-job-fold, #railList .rail-older'); return document.activeElement === all.at(-1)`), 'End goes to the last'); await key('Home', 36); ok(await at() === '首页改版：标题和首屏', 'Home to the first');
    await ev(`rail.querySelector('li[data-mission-id="${taskId('论文翻译')}"] .rail-job-fold').focus(); return 1`); if (await ev(`return document.activeElement.getAttribute('aria-expanded')`) === 'true') await key('ArrowLeft', 37);
    await key('ArrowRight', 39); const wide = await ev(`return document.activeElement.getAttribute('aria-expanded')`); await key('ArrowRight', 39); const kid = await at(); await key('ArrowLeft', 37); const up = await at(); await key('ArrowLeft', 37);
    ok(wide === 'true' && kid.startsWith('论文第') && up === '论文翻译' && await ev(`return document.activeElement.getAttribute('aria-expanded')`) === 'false', 'right opens a task and goes in, left goes back and folds it ' + [wide, kid, up]);
    await change(fx, { 24: 'wait' }); await until(`side(line('${idOf(24)}')).startsWith('等你')`); ok(!await ev(`return names('now').includes('服务器巡检脚本')`), 'while the keyboard is in the list nothing moves, too');
    await ev(`line('${idOf(17)}').querySelector('.steward-board-thread-title').focus(); return 1`); await key(' ', 32, CTRL); await key('ArrowDown', 40, SHIFT); ok(await ev(`return lines().filter(li => li.classList.contains('is-picked')).length`) === (await ev(`return lines(part('d:1')).indexOf(line('${idOf(17)}')) + 1 < lines(part('d:1')).length && lines(part('d:1'))[lines(part('d:1')).indexOf(line('${idOf(17)}')) + 1].dataset.sessionId ? 2 : 1`)), 'Ctrl with the space bar chooses, Shift with an arrow goes on choosing');
    await key('Escape', 27); ok(!await ev(`return Boolean(document.querySelector('.rail-picks'))`), 'Escape ends it');
    const tick = n => ev(`line('${idOf(n)}').querySelector('.rail-tick').focus(); return 1`), box = n => ev(`const li = line('${idOf(n)}'); return [document.activeElement === li.querySelector('.rail-tick'), li.querySelector('.rail-tick').getAttribute('aria-checked'), li.querySelector('.steward-board-thread-title').getAttribute('aria-label').endsWith('，已选')].join()`);
    await ev(`line('${idOf(17)}').querySelector('.steward-board-thread-title').focus(); return 1`); await key(' ', 32, CTRL); await tick(22); await key(' ', 32); const ticked = await box(22); await key(' ', 32); ok(ticked === 'true,true,true' && await box(22) === 'true,false,false', 'on the small box the space bar alone does it, and the name of the line says so at once ' + [ticked, await box(22)]);
    await tick(17); await key(' ', 32); ok(await ev(`return !document.querySelector('.rail-picks') && document.activeElement === line('${idOf(17)}').querySelector('.steward-board-thread-title')`), 'the last one let go: the boxes are gone, and the keyboard is still on its line');
    await ev(`line('${idOf(17)}').querySelector('.steward-board-thread-title').focus(); return 1`); await fx.enter(); ok(Boolean(await until(`txt(document.getElementById('sessionTitle')) === '库存盘点核对'`)), 'Enter opens the thread');
    const spoken = await ev(`return { here: line('${idOf(17)}').querySelector('.steward-board-thread-title').getAttribute('aria-current'), wait: line('${idOf(0)}').querySelector('.steward-board-thread-title').getAttribute('aria-label'), task: rail.querySelector('li[data-mission-id="${taskId('官网改版')}"] .rail-job-fold').getAttribute('aria-label'), part: part('now').getAttribute('aria-labelledby') && document.getElementById(part('now').getAttribute('aria-labelledby')).tagName }`);
    ok(spoken.here === 'true' && spoken.wait === '首页改版：标题和首屏，等你 12 分，首页标题用哪一句？' && spoken.task === '官网改版，4 条线程，等你' && spoken.part === 'H3', 'who hears the page is told the same ' + JSON.stringify(spoken));
    await ev(`document.activeElement.blur(); document.getElementById('prompt')?.focus(); return 1`); ok(Boolean(await until(`names('now').includes('服务器巡检脚本')`)), 'the keyboard is elsewhere: each goes to its place');

    /* ── 13. what did not change is not drawn again ── */
    await leave(); await ev(`window.__seen = new Set(); window.__how = []; window.__watch = new MutationObserver(all => { for (const one of all) { window.__how.push([one.type, one.attributeName || '', one.target.className || one.target.nodeName, one.attributeName ? one.target.getAttribute(one.attributeName) : txt(one.target).slice(0, 30), one.addedNodes.length, one.removedNodes.length].join(' ')); const li = (one.target.nodeType === 1 ? one.target : one.target.parentElement)?.closest('li'); if (li) window.__seen.add(li.dataset.sessionId || li.dataset.missionId); for (const node of [...one.addedNodes, ...one.removedNodes]) if (node.dataset) window.__seen.add(node.dataset.sessionId || node.dataset.missionId || node.dataset.group || ''); } }); window.__watch.observe(rail, { subtree: true, childList: true, attributes: true, characterData: true }); return 1`);
    for (let still = 0, had = -1; still < 5;) { const n = await ev(`return window.__how.length`); still = n === had ? still + 1 : 0; had = n; await sleep(120); } await ev(`window.__seen.clear(); window.__how.length = 0; return 1`);   // what came before has come to its end
    await change(fx, { 4: { activeTurn: true, steps: [200, 312], since: new Date().toISOString() } }); await until(`side(line('${idOf(4)}')) === '200/312'`); await sleep(200);
    const touched = (await ev(`return [...window.__seen]`)).filter(id => id !== MARKER); ok(same(touched, [idOf(4)]), 'one thread says something new: no other line is touched ' + JSON.stringify([touched.slice(0, 5), touched.length, touched.length > 1 ? await ev(`return window.__how.slice(0, 14)`) : '']));

    /* ── 14. the old look has none of it ── */
    await fx.request('POST', '/api/session/archive', { sessionIds: [idOf(11)], archived: true }); const old = (await fx.request('GET', '/api/missions?limit=200'))?.json; ok(old.missions.some(row => row.sessionId === idOf(11)) && old.archived === undefined, 'who does not ask gets the thread that was put away, too');
    ok(NAMED.length === 32 && !fx.exceptions.length, 'the page raised no error ' + JSON.stringify(fx.exceptions.slice(0, 2)));
  } catch (error) { t.fail('fatal ' + (error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
