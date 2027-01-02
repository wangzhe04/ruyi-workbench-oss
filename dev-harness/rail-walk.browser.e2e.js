#!/usr/bin/env node
'use strict';
// The list on the left and the board, as a person with many threads finds them (4.0): the threads behind the first part are not lost, the thread opened from
// elsewhere is brought into sight, the board names each thread's own service and counts like the numbers on top, a search result says where and when.
require('./lib/self-isolate-home.js');
const fs = require('node:fs'), path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');

const t = createRunner('RAIL WALK BROWSER'), { ok } = t;
const OLD = 75, RECENT = 10, DAY = 86400000;
const idOf = n => 'sess_walk_' + String(n).padStart(3, '0');
const LONG = '把三季度六个城市的销售额按客户拆开再和二季度逐家对一遍写成两页季报';
const RELAY = { engine: 'openai', providerId: 'relay', model: 'relay-model' }, FAKE = { engine: 'openai', providerId: 'fake', model: 'fake-model' };

// A head written into the data folder before the server starts: n counts back in time. The newest ten are the window of 13e (cards); the rest has none.
function seed(fx, n, more = {}) {
  const dir = path.join(fx.home, 'sessions'), id = idOf(n);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date(Date.now() - (n < RECENT ? 2 * DAY + n * 60000 : 30 * DAY + n * 3600000)).toISOString();
  const rows = [{ role: 'user', content: more.said || '看一下 ' + n }, { role: 'assistant', content: '好了。' }];
  const { said, ...head } = more;
  fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ id, title: '线程 ' + n, titleSource: 'user', cwd: path.join(fx.work, '客户甲'), createdAt: stamp, updatedAt: stamp,
    storageVersion: 2, messageCount: rows.length, turnSeq: 1, seenTurnSeq: 1, messages: [], providerHistory: [], providerHistoryCount: 0, ...head }, null, 2));
  fs.writeFileSync(path.join(dir, id + '.messages.ndjson'), rows.map(row => JSON.stringify({ ...row, createdAt: stamp, turnSeq: 1 })).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, id + '.provider.ndjson'), '');
  fs.utimesSync(path.join(dir, id + '.json'), new Date(stamp), new Date(stamp));
}
const seedAll = fx => {
  for (let n = 0; n < RECENT + OLD; n++) seed(fx, n, n === 0 ? { engineRoute: RELAY, permissionMode: 'acceptEdits' }
    : n === 1 ? { permissionMode: 'acceptEdits' }
    : n === 2 ? { engineRoute: RELAY, seenTurnSeq: 0, stewardLastTurn: { seq: 1, ok: false, aborted: false, errorClass: 'provider_no_credit' } }
    : n === 3 ? { title: LONG, said: '报价单里的铜价要按九月的均价算' }
    : n === 4 ? { engineRoute: FAKE }
    : {});
};

(async () => {
  let fx = null;
  try {
    const provider = (id, label, model) => ({ id, label, type: 'openai-compat', baseUrl: 'http://127.0.0.1:9/' + id, apiKey: 'browser-fixture-auth-only', model, models: [{ id: model, label: model }] });
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-rail-walk-', width: 1440, height: 900, beforeServe: seedAll,
      config: { newLook: true, threadIndexRecent: RECENT, providers: [provider('fake', 'Fake', 'fake-model'), provider('relay', '公司中转站', 'relay-model')] } });
    await fx.setLens('classic');
    const ev = body => fx.evaluate(`(() => { const $$ = s => [...document.querySelectorAll(s)], rail = document.getElementById('railList'), txt = n => (n?.textContent || '').trim();
      const lines = () => $$('#railList li.steward-board-thread[data-session-id]'), older = () => $$('#railList > :last-child > .rail-older'); ${body} })()`);
    const until = (expr, tries = 300) => fx.waitForEval(`(() => { const $$ = s => [...document.querySelectorAll(s)], txt = n => (n?.textContent || '').trim();
      const lines = () => $$('#railList li.steward-board-thread[data-session-id]'), older = () => $$('#railList > :last-child > .rail-older'); return (${expr}) || null; })()`, tries);

    /* ── 1. the older threads ── */
    ok(Boolean(await until(`lines().length >= ${RECENT} && older().length === 1`)), 'the list draws the current threads and one line below them');
    const start = await ev(`return { rows: lines().length, older: older().map(txt), last: txt(rail.lastElementChild) }`);
    ok(start.rows === RECENT && start.older[0] === `更早的 ${OLD} 条` && start.last === start.older[0], 'the last line says how many older threads there are ' + JSON.stringify(start));
    await ev(`older()[0].focus(); return true`); await fx.enter();
    ok(Boolean(await until(`lines().length === ${RECENT + 60}`)), 'Enter loads the next part');
    await sleep(300);
    const part = await ev(`return { older: older().map(txt), folded: $$('#railList .rail-gh-toggle').length, focus: document.activeElement.closest('li.steward-board-thread')?.dataset.sessionId || document.activeElement.className }`);
    ok(part.older.join('|') === `更早的 ${OLD - 60} 条` && !part.folded, 'the last line says what is left after the first part ' + JSON.stringify(part.older));
    ok(part.focus === idOf(RECENT), 'the keyboard stands on the first of the new lines ' + part.focus);
    await ev(`older()[0].click(); return true`);
    ok(Boolean(await until(`lines().length === ${RECENT + OLD} && !older().length`)), 'all of them are there, and no further line');
    const made = (await fx.request('POST', '/api/sessions', { title: '刚开的一条', cwd: fx.work }))?.json?.session?.id;
    await ev(`document.activeElement.blur(); rail.parentElement.scrollTop = 0; return true`);
    ok(Boolean(await until(`lines().some(li => li.dataset.sessionId === '${made}') && lines().length === ${RECENT + OLD + 1}`, 600)), 'after an event the opened part stays open');

    /* ── 2. the board ── */
    await fx.evaluate(`(() => { const real = window.fetch; window.fetch = (input, init) => String(input).includes('/api/steward/arbiter') && !init?.method
      ? Promise.resolve(new Response(JSON.stringify({ ok: true, running: [{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }], queue: [], maxParallel: 5 }), { headers: { 'content-type': 'application/json' } })) : real(input, init); return true; })()`);
    await fx.setLens('steward'); await sleep(800); await fx.setLens('classic');
    const wide = () => fx.evaluate(`new Promise(done => { const seen = [], side = document.getElementById('sidebar'), t0 = performance.now(); document.getElementById('railBoardBtn').click();
      const step = () => { seen.push(side.offsetWidth); performance.now() - t0 < 400 ? requestAnimationFrame(step) : done({ widths: [...new Set(seen)].length, left: document.querySelector('.app-frame').classList.contains('is-turning') }); }; requestAnimationFrame(step); })`);
    const opened = await wide(); ok(opened.widths === 1 && !opened.left, 'the list takes its new width at once: its lines are not broken anew while it grows ' + JSON.stringify(opened));
    ok(Boolean(await until(`document.querySelector('.app-frame.rail-board') && $$('.steward-board-service').length`)), 'the board is open');
    const board = await ev(`const line = id => lines().find(li => li.dataset.sessionId === id), chip = id => txt(line(id)?.querySelector('[data-chip="model"] .steward-chip-value'));
      return { service: txt(line('${idOf(0)}').querySelector('.steward-board-service')), model: chip('${idOf(0)}'), unknown: line('${idOf(1)}').querySelector('[data-chip="model"]') === null,
        permission: Boolean(line('${idOf(1)}').querySelector('[data-chip="permission"]')),
        usual: [txt(line('${idOf(4)}').querySelector('.steward-board-service')), chip('${idOf(4)}')].join(' '), running: txt(document.getElementById('stewardBoardRunning')) }`);
    ok(board.service === '公司中转站' && board.model === 'relay-model', 'a card names the service and model of its own thread ' + JSON.stringify(board));
    ok(board.unknown && board.permission, 'a thread whose answerer nobody knows names no model');
    ok(board.usual === 'Fake fake-model', 'the service that answers by default is named, too: else it looks like "nobody knows" ' + board.usual);
    await ev(`window.state.config.providers.find(one => one.id === 'relay').label = '新中转站'; return true`);
    await fx.request('PATCH', '/api/sessions/' + idOf(5), { title: '改了名字' });
    ok(Boolean(await until(`txt(lines().find(li => li.dataset.sessionId === '${idOf(0)}')?.querySelector('.steward-board-service')) === '新中转站'`, 600)), 'a service that has another name now has it on its cards, too');
    await ev(`const relay = window.state.config.providers.find(one => one.id === 'relay'); relay.label = '公司中转站'; relay.models.push({ id: 'fake-model', label: 'fake-model' }); return true`);
    await fx.request('PATCH', '/api/sessions/' + idOf(5), { title: '又改了名字' });
    const named = `(() => { const card = id => { const li = lines().find(one => one.dataset.sessionId === id), service = li.querySelector('.steward-board-service'); return [txt(li.querySelector('[data-chip="model"] .steward-chip-value')), getComputedStyle(service).display !== 'none' ? txt(service) : ''].join('|'); }; return [card('${idOf(4)}'), card('${idOf(0)}')].join(' '); })()`;
    ok(Boolean(await until(`${named} === 'fake-model · Fake| relay-model|公司中转站'`, 600)), 'two services have this model: the chip names the service, and it is not named a second time beside it ' + await until(named));
    ok(board.running === '在跑 0', 'the board counts what runs as the numbers on top do, not the places that are held ' + board.running);
    await ev(`document.getElementById('railBoardBtn').click(); return true`);

    /* ── 4. whose credit ── */
    ok(Boolean(await until(`!document.querySelector('.app-frame.rail-board') && txt(lines().find(li => li.dataset.sessionId === '${idOf(2)}')?.querySelector('.rail-more')) === '公司中转站的余额用完了'`)), 'the reason under the failed line names the service');

    /* ── 6. a cut name ── */
    const tip = await ev(`const li = lines().find(li => li.dataset.sessionId === '${idOf(3)}'), title = li.querySelector('.steward-board-thread-title'); return { cut: title.scrollWidth > title.clientWidth, tip: title.closest('[title]').title }`);
    ok(tip.cut && tip.tip === LONG + ' · 客户甲', 'a cut name can be read whole, and its folder');

    /* ── 3. opened from elsewhere ── */
    const sight = id => `(() => { const li = lines().find(li => li.dataset.sessionId === '${id}'); if (!li) return false; const pane = [...(function* () { for (let up = li.parentElement; up; up = up.parentElement) if (up.scrollHeight > up.clientHeight) yield up; })()];
      const box = li.getBoundingClientRect(); return pane.every(up => box.top >= up.getBoundingClientRect().top - 1 && box.bottom <= up.getBoundingClientRect().bottom + 1); })()`;
    const palette = async name => {
      await fx.key('k', { code: 'KeyK', keyCode: 75, modifiers: 2 }); await sleep(500);
      await fx.cdp.send('Input.insertText', { text: name }); await sleep(700); await fx.key('Enter', { code: 'Enter', keyCode: 13 });
    };
    await fx.resize(1440, 460);   // a low window: what is opened stands below the edge
    await fx.reload(); await fx.setLens('classic');
    await until(`lines().length >= ${RECENT}`);
    await fx.evaluate(`(() => { const real = window.fetch; window.__asked = []; window.fetch = (input, init) => { if (String(input).includes('/api/missions')) window.__asked.push(String(input)); return real(input, init); }; return true; })()`);
    await palette('线程 70');
    ok(Boolean(await until(`window.state.currentSession?.id === '${idOf(70)}' && ${sight(idOf(70))}`, 600)), 'a thread that the list did not hold is loaded and in sight after Ctrl+K');
    const after = await ev(`return { rows: lines().length, older: older().map(txt) }`), asked = await fx.evaluate(`window.__asked.some(url => url.includes('&with=${idOf(70)}&'))`);
    ok(asked && after.rows === RECENT + 2 && after.older[0] === `更早的 ${OLD - 1} 条`, 'it was asked for by name, only that one was added, and the number below is one less ' + JSON.stringify(after));
    await ev(`document.getElementById('railBoardBtn').click(); return true`);
    const more = await until(`document.querySelector('.app-frame.rail-board') && document.querySelector('#railList > :last-child > .rail-older')?.textContent`);
    ok(more === `更早的 ${OLD - 1} 条`, 'the board says at its end how many threads are not there ' + more);
    await ev(`document.getElementById('railBoardBtn').click(); return true`); await until(`!document.querySelector('.app-frame.rail-board')`);
    const scroller = `[...document.querySelectorAll('#railList, #railList *')].concat((() => { const all = []; for (let up = document.getElementById('railList').parentElement; up; up = up.parentElement) all.push(up); return all; })()).find(node => node.scrollTop > 0)`;
    await ev(`const li = lines()[0]; li.querySelector('.steward-board-thread-title').click(); return true`); await sleep(900);
    const before = await fx.evaluate(`(${scroller})?.scrollTop || 0`);
    await ev(`lines()[1].querySelector('.steward-board-thread-title').click(); return true`); await sleep(900);
    ok(before === await fx.evaluate(`(${scroller})?.scrollTop || 0`), 'pressing a line does not move the list');
    await fx.resize(1440, 900);

    /* ── 5. search ── */
    await ev(`document.getElementById('railSeekBtn').click(); return true`); await sleep(300);
    await fx.cdp.send('Input.insertText', { text: '铜价' });
    ok(Boolean(await until(`$$('#railList mark.rail-search-mark').length`, 900)), 'the found words are marked');
    const found = await ev(`const li = lines().find(li => li.dataset.sessionId === '${idOf(3)}'); return { line: txt(li?.querySelector('.rail-search-snippet')), mark: txt(li?.querySelector('mark')) }`);
    ok(/^客户甲 · \d+\/\d+ · /.test(found.line) && found.mark === '铜价', 'the second line says folder, day and the text that was found ' + JSON.stringify(found));

    /* ── 7. the old look is as it was ── */
    await ev(`const box = document.getElementById('sessionSearch'); box.value = ''; box.dispatchEvent(new Event('input', { bubbles: true })); return true`);
    await until(`lines().length >= ${RECENT} && !$$('#railList mark').length`);
    await fx.evaluate(`import('/js/look.js').then(look => look.applyLook(false)).then(() => true)`);
    await until(`!document.querySelector('.look-rail') && document.querySelector('#railList [data-group="earlier"]')`);
    await ev(`const head = $$('#railList [data-group="earlier"] .rail-gh-toggle')[0]; if (head && head.getAttribute('aria-expanded') !== 'true') head.click(); return true`); await sleep(900);
    const plain = await ev(`const li = lines().find(li => li.dataset.sessionId === '${idOf(2)}'), tip = lines().map(one => one.querySelector('.steward-board-thread-title').title).filter(Boolean);
      return { rows: lines().length, chips: $$('#railList .steward-board-chips').length, service: $$('#railList .steward-board-service').length, height: Math.round(li?.getBoundingClientRect().height || 0), tips: tip.filter(one => one.includes('\\n')).length }`);
    const given = (await fx.request('GET', '/api/missions?limit=200')).json.missions.length;
    ok(plain.rows === given && given < RECENT + 5, 'the older threads stay behind in the new look ' + plain.rows + ' of ' + given);
    ok(plain.service === 0 && plain.chips <= 2 && plain.height > 0 && plain.height < 60 && plain.tips === 0, 'a line of the old look has one row, no service and its old tooltip ' + JSON.stringify(plain));
    ok(!fx.exceptions.length, 'no page errors ' + fx.exceptions.slice(0, 2).join(' '));
  } catch (error) { t.fail('fatal ' + (error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
