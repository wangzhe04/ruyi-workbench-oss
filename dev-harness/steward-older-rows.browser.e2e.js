#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// A page that stays open all day: what is far above the end of his talk leaves the page again, behind the button "Show earlier talk", and the same button brings it back. In both looks.
//   A the person stands at the end: about sixty rows stay, and nothing in sight moves by a pixel; what waits for an answer stays; a button stands where rows are missing
//   B the button brings them back as they were, each once and in its place, down to the visits before; whoever reads further up loses nothing; back at the end they leave again
//   C marked words keep their row; going to the workbench and coming back (to the end of his talk, whatever is filled in afterwards), and a reload
//   D a thread: what was opened with "Expand all" goes behind "earlier" again when the person stands at the end (in the workbench and in the drawer of the old look)
// Most of his words are put into the answers of the server on their way to the page; each arrival is a real round of his.
const fs = require('fs'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');

const t = createRunner('STEWARD OLDER ROWS BROWSER'), { ok } = t;
const WORK = 'sess_olderwork', LONG = 'sess_olderlong', MOST = 62, said = value => JSON.stringify(value).slice(0, 600);
const zh = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'ruyi-workbench', 'app', 'public', 'locales', 'zh-CN.json'), 'utf8'));

function seed(home, work) {
  const folder = path.join(home, 'sessions'), old = new Date().setHours(new Date().getHours() - 9); fs.mkdirSync(folder, { recursive: true });
  const put = (id, title, rows, more = {}) => {
    const history = rows.map(({ role, content }) => ({ role, content })), turnSeq = rows.at(-1).turnSeq;
    fs.writeFileSync(path.join(folder, id + '.json'), JSON.stringify({ id, title, titleSource: 'user', cwd: work, engineRoute: { engine: 'openai', providerId: 'fake', model: 'fake-model' }, storageVersion: 2, createdAt: rows[0].createdAt, updatedAt: rows.at(-1).createdAt,
      turnSeq, seenTurnSeq: turnSeq, messageCount: rows.length, providerHistoryCount: history.length, messages: [], providerHistory: [], ...more }));
    for (const [kind, all] of [['messages', rows], ['provider', history]]) fs.writeFileSync(path.join(folder, `${id}.${kind}.ndjson`), all.map(row => JSON.stringify(row) + '\n').join(''));
  };
  const talk = (turns, text) => Array.from({ length: turns * 2 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: text(i), turnSeq: 1 + (i >> 1), createdAt: new Date(old + i * 1000).toISOString() }));
  put(WORK, '整理合同', talk(3, i => (i % 2 ? `## 第 ${1 + (i >> 1)} 次的结果\n\n` + '- 合同一份，金额对得上\n'.repeat(4) : '接着整理')));
  put(LONG, '很长的一条', talk(150, i => `第 ${i} 条。` + '一段普通的话，占一点地方。'.repeat(3)));
  put('steward', '管家', talk(4, i => (i % 2 ? `昨天答的第 ${i} 句` : `昨天问的第 ${i} 句`)), { kind: 'steward', permissionMode: 'steward' });
}

// In the page: his record gets words that the server never had (window.hisWords), and Date.now() can be put forward (window.later): the page waits for somebody to rest at the end.
const PAGE = `(() => {
  const words = window.hisWords = [], now = Date.now.bind(Date), real = window.fetch; window.later = 0; Date.now = () => now() + window.later;
  window.fetch = async (url, init) => {
    const at = String(url?.url || url), reply = await real(url, init); if (!at.includes('/api/sessions/steward?') || !reply.ok) return reply;
    const since = new URL(at, location.href).searchParams.get('since') || '', body = await reply.json(); if (!body.session) return new Response(JSON.stringify(body), { status: reply.status });
    body.session.messages = [...body.session.messages, ...words.filter(m => m.createdAt > since)].sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)); return new Response(JSON.stringify(body), { status: reply.status });
  };
  // n times: a result of a thread and his words about it, every fourth time a word of the person and the answer. waits: the number of the one that has a button to be pressed.
  let count = 0; window.heSays = (n, waits = -1) => { const from = now() - n * 5; for (let i = 0; i < n; i++) { const k = count++, at = j => new Date(from + i * 5 + j).toISOString(), own = k % 4 === 3;
    const say = 'WORD-' + k + ' ' + (own ? '好，记下了。' : '那条线程又做完一段，') + '结果看过了。'.repeat(1 + k % 5), stamp = { say, why: '', actions: [], parsed: true, acts: k === waits ? [{ kind: 'tool', label: '接着办', tool: 'steward_thread_rename', args: { sessionId: '${WORK}', title: '合同' }, about: '整理合同' }] : [] };
    words.push(own ? { role: 'user', content: 'ASKED-' + k + ' 先记一下。', createdAt: at(1) } : { role: 'user', content: '[收件箱] 这是工作台的 1 条系统事件', meta: { origin: 'inbox', inboxSeqs: [k] }, createdAt: at(1) },
      { role: 'assistant', content: JSON.stringify({ say }), createdAt: at(2), steward: { ...stamp, trigger: own ? { kind: 'user' } : { kind: 'inbox', sessionId: '${WORK}', title: '整理合同', turnSeq: 1 + k % 3 } } }); } return count; };
})()`;
// What stands on the page of his talk.
const TALK = `(() => { const feed = document.getElementById('stewardFeed'), all = [...feed.children], rows = all.filter(r => r.matches('.steward-msg')), box = feed.querySelector(':scope > .steward-earlier'), at = rows.map(r => r.dataset.createdAt).filter(Boolean), view = feed.getBoundingClientRect();
  const words = all.map(r => r.querySelector(':scope > .steward-say')?.textContent.match(/(?:WORD|ASKED)-\\d+/)?.[0]).filter(Boolean);
  return { rows: rows.length, words, order: at.every((one, i) => !i || at[i - 1] <= one), twice: words.length - new Set(words).size, results: feed.querySelectorAll('.steward-deliverable').length, els: feed.querySelectorAll('*').length,
    box: box ? { at: all.indexOf(box), word: box.querySelector('button')?.textContent || '', next: box.nextElementSibling?.querySelector('.steward-say')?.textContent.slice(0, 10) || '', lines: box.querySelectorAll('.steward-earlier-rows > *').length } : null,
    groups: rows.filter((r, i) => { const mine = n => n?.matches('.steward-msg-user'), a = r.previousElementSibling, b = r.nextElementSibling, same = n => Boolean(n?.matches('.steward-msg')) && mine(n) === mine(r); return r.matches('.is-group-start') === same(a) || r.matches('.is-group-end') === same(b); }).length,
    heads: rows.filter(r => r.matches('.is-thread-start') && !r.querySelector('.steward-thread-head')).length + (box?.nextElementSibling?.matches('.is-thread:not(.is-thread-start)') ? 1 : 0), end: Math.round(feed.scrollHeight - feed.scrollTop - feed.clientHeight), top: Math.round(feed.scrollTop),
    waits: rows.filter(r => [...r.querySelectorAll('.steward-act:not(:disabled)')].some(b => b.textContent === '接着办')).map(r => r.textContent.match(/WORD-\\d+/)?.[0]),
    seen: rows.filter(r => { const q = r.getBoundingClientRect(); return q.bottom > view.top && q.top < view.bottom; }).map(r => r.textContent.match(/(?:WORD|ASKED)-\\d+/)?.[0]).filter(Boolean) }; })()`;

async function oneLook(look) {
  const name = look ? 'the new look' : 'the old look';
  const fx = await startBrowserFixture({ ok, prefix: 'ruyi-older-rows-', width: 1400, height: 900, beforeServe: ({ home, work }) => seed(home, work),
    config: { theme: 'light', uiMode: undefined, newLook: look, stewardProviderId: 'fake', stewardConversationRetention: 'forever', stewardVisitIdleMinutes: 600, desktopMcp: { enabled: false, autodetect: false } },
    provider: ctx => { ctx.text(/^quick/m.test(String(ctx.messages.findLast(m => m.role === 'user')?.content || '')) ? 'done' : JSON.stringify({ say: '好，看着。', why: '', acts: [], actions: [] })); ctx.stop(); } });
  try {
    const ev = expr => fx.evaluate(expr), shown = () => ev(TALK), until = (expr, n = 200) => fx.waitForEval(`(() => { const shown = ${TALK}; return ${expr} ? shown : null; })()`, n);
    await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE }); await fx.reload(); await fx.setLens('steward');
    await fx.waitForEval(`document.getElementById('stewardComposerInput')?.disabled === false || null`);
    // One more round of his, asked for in another window: it brings all that is new in his record to this page.
    const round = async () => { const answer = await fx.request('POST', '/api/steward/message', { message: 'look again' }, 60000); return answer.status; };
    const says = async (...n) => { await sleep(900); await ev(`window.heSays(${n})`); };   // his words get times after those of the last real round
    const toEnd = () => ev(`(() => { const f = document.getElementById('stewardFeed'); f.scrollTop = f.scrollHeight; return true; })()`), rest = async () => { await sleep(150); await ev('window.later += 11000'); };
    const settled = async (n = 60) => { let was = -1, same = 0; for (let i = 0; i < n && same < 5; i++) { const { rows } = await shown(); same = rows === was ? same + 1 : 0; was = rows; await sleep(400); } return shown(); };
    await round(); await until('shown.rows >= 2');
    // A screen of 125 percent, as many laptops have it; the other look at 100. And three sentences that the person writes here one after the other, before the long day: two wait in line.
    if (look) await fx.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1.25, mobile: false });
    await ev(`(() => { const i = document.getElementById('stewardComposerInput'); for (const n of [999, 998, 997]) { i.value = 'ASKED-' + n + ' here'; i.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('stewardComposerSend').click(); } return true; })()`);
    await until(`shown.words.length === 3 && document.querySelectorAll('#stewardFeed > .steward-msg-user ~ .steward-msg-ruyi[data-created-at]').length >= 3`); await sleep(500);
    await fx.setLens('classic'); await sleep(500); await fx.setLens('steward'); await sleep(1500); const own = await shown(); ok(own.words.sort().join() === 'ASKED-997,ASKED-998,ASKED-999', `A00 ${name}: three sentences written one after the other stand there once each after a look at the workbench (${own.words})`); await toEnd();

    /* ═════ A ═════ */
    await says(80, 4); await round(); const many = await until(`shown.words.includes('WORD-79')`); await sleep(600); await toEnd(); await sleep(400);
    await ev(`(() => { document.getElementById('stewardFeed').scrollTop -= 300; return true; })()`); await sleep(200); await toEnd(); await sleep(200);
    ok(many && many.rows > 90 && many.waits.join() === 'WORD-4' && many.results > 50, `A0 ${name}: a long day stands on the page (${said({ rows: many?.rows, results: many?.results, waits: many?.waits })})`);
    // The place of everything in sight, in every picture from shown on.
    await ev(`(() => { const feed = document.getElementById('stewardFeed'), view = feed.getBoundingClientRect(), lines = [...feed.querySelectorAll(':scope > .steward-msg .steward-say')].filter(n => { const r = n.getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom; }).map(n => [n, n.getBoundingClientRect().top]);
      const out = window.moved = { most: 0, frames: 0, lines: lines.length, on: true }, look = () => { for (const [n, top] of lines) out.most = Math.max(out.most, n.isConnected ? Math.abs(n.getBoundingClientRect().top - top) : 9999); out.frames += 1; if (out.on) requestAnimationFrame(look); }; look(); return true; })()`);
    const before = await shown(); await sleep(2500); const early = await shown(); await rest(); const less = await settled(), moved = await ev('(window.moved.on = false, window.moved)');
    ok(early.rows === before.rows, `A1 ${name}: nothing leaves while somebody has only just scrolled to the end (${before.rows}, ${early.rows})`);
    ok(less.rows <= MOST + 2 && less.rows >= 58 && less.words.at(-1) === 'WORD-79', `A2 ${name}: about sixty rows stay (${before.rows} → ${less.rows}, elements ${before.els} → ${less.els})`);
    ok(moved.frames > 20 && moved.lines > 1 && moved.most === 0 && less.end <= 1, `A3 ${name}: nothing in sight moves by a pixel meanwhile (${said(moved)}, ${less.end} from the end)`);
    ok(less.waits.join() === 'WORD-4', `A4 ${name}: what waits for an answer stays (${less.waits})`);
    const next = less.box?.next.trim().split(' ')[0]; ok(less.box?.word === zh['stewardShell.away.earlier'] && less.words[less.words.indexOf(next) - 1] === 'WORD-4' && less.words.indexOf(next) === 1 && !less.words.includes('ASKED-999'), `A5 ${name}: the button stands where rows are missing (${said(less.box)}, ${less.words.slice(0, 4)})`);
    ok(!less.groups && !less.heads && less.order && !less.twice, `A6 ${name}: the edges of the groups and the heads of the threads are right (${said([less.groups, less.heads, less.order, less.twice])})`);

    /* ═════ B ═════ */
    const press = async () => { await ev(`document.querySelector('#stewardFeed > .steward-earlier > button').scrollIntoView({ block: 'center' }), true`); await sleep(200);
      const at = await ev(`(() => { const r = document.querySelector('#stewardFeed > .steward-earlier > button').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }); };
    await press(); const back = await until(`shown.words.length >= ${less.words.length + 25}`); await sleep(500); const there = await shown(), last = back && back.words[back.words.indexOf(next) - 1];
    ok(back && back.order && !back.twice && back.results > less.results + 10 && !back.groups && !back.heads, `B1 ${name}: one press brings back about thirty, with their results, in order and each once (${said({ words: [less.words.length, back?.words.length], results: [less.results, back?.results], twice: back?.twice, order: back?.order, groups: back?.groups })})`);
    ok(there.seen.includes(last), `B2 ${name}: the last of them is in sight, with what followed it below (${last} in ${there.seen})`);
    await says(6); await round(); const grown = await until(`shown.words.includes('WORD-85')`); await rest(); await sleep(2500); const still = await shown();
    ok(grown && still.rows === grown.rows && still.top > 0 && still.end > 300, `B3 ${name}: nothing leaves while somebody reads further up (${grown?.rows}, ${still.rows})`);
    await ev(`document.querySelector('#stewardFeed > .steward-earlier > button').focus(), true`); const keysAt = (await shown()).words.length; await fx.enter(); await until(`shown.words.length > ${keysAt}`); await sleep(300);
    ok(await ev(`document.activeElement === document.querySelector('#stewardFeed > .steward-earlier > button')`), `B3a ${name}: pressed on the keyboard, the button keeps the focus`);
    // Pressed until nothing of this visit is missing any more.
    const whole = async (number, what) => {
      for (let i = 0; i < 9 && (await shown()).box?.at > 1; i++) { const had = (await shown()).words.length; await press(); await until(`shown.words.length > ${had} || shown.box?.lines`); await sleep(300); }
      const all = await shown(), every = await ev(`new Set(window.hisWords.map(m => (m.steward?.say || m.content).match(/(?:WORD|ASKED)-\\d+/)?.[0]).filter(Boolean)).size + 3`);
      ok(all.words.length === every && all.words[0] === 'ASKED-999' && !all.twice && all.order && !all.groups, `${number} ${name}: ${what}: the whole visit is there, each once (${said([all.words.length, every, all.twice, all.order, all.groups])})`);
    };
    await whole('B4', 'pressed again');
    await press(); const lines = await until('shown.box?.lines === 8'); ok(lines && lines.box.at === 0, `B5 ${name}: then the button leads to the visits before this one (${said(lines?.box || (await shown()).box)})`);
    await toEnd(); await rest(); const again = await settled(); ok(again.rows <= MOST + 2 && again.box?.lines === 0 && again.box.at > 0 && again.end <= 1, `B6 ${name}: back at the end they leave again, and so do the lines of the earlier visits (${said({ rows: again.rows, box: again.box, end: again.end })})`);

    /* ═════ C ═════ */
    await says(24); await round(); await until(`shown.words.includes('WORD-109')`); const kept = (await shown()).words[3];
    await ev(`(() => { const row = [...document.querySelectorAll('#stewardFeed > .steward-msg')].find(r => r.textContent.includes('${kept} ')), range = document.createRange(); range.selectNodeContents(row.querySelector('.steward-say')); getSelection().removeAllRanges(); getSelection().addRange(range); return true; })()`);
    await toEnd(); await rest(); const marked = await settled(); ok(marked.words.includes(kept) && marked.rows <= MOST + 3, `C1 ${name}: a row with marked words stays, the others leave (${kept}, ${marked.rows})`);
    await ev('getSelection().removeAllRanges()'); await says(18); await round(); await until(`shown.words.includes('WORD-127')`); await toEnd(); await rest(); await settled(); await whole('C1b', 'the row that left later than younger ones');
    await toEnd(); await rest(); await settled(); await fx.setLens('classic'); await sleep(500); await says(12); await round(); await sleep(1500); await fx.setLens('steward');
    const home = await until(`shown.words.includes('WORD-139')`); await sleep(1200); const landed = (await shown()).end; await rest(); const short = await settled();
    ok(home && home.rows < 110 && !home.twice && home.order && short.rows <= MOST + 2 && !short.twice && short.order && short.end <= 1, `C2 ${name}: he spoke on while the person was in the workbench: what had left stays away, nothing stands there twice (${said([home?.rows, short.rows, short.twice, short.order, short.end])})`);
    ok(landed <= 1, `C2a ${name}: whoever comes back to the end stands at the end, also when the results have been filled in a moment later (${landed} px above it)`);
    const words = await ev('window.hisWords'); await fx.reload(); await ev(`(window.hisWords.push(...${JSON.stringify(words)}), true)`); await fx.setLens('classic'); await sleep(400); await fx.setLens('steward');
    const anew = await until(`shown.words.includes('WORD-139')`); ok(anew && anew.words.length > 150 && !anew.twice && anew.order, `C3 ${name}: a page that is loaded anew shows the visit as ever (${said([anew?.words.length, anew?.twice, anew?.order])})`);

    /* ═════ D ═════ */
    const quick = () => fx.request('POST', '/api/chat/stream', { sessionId: LONG, message: 'quick ' + Date.now(), cwd: fx.work }, 60000);
    const inTalk = place => ev(`(() => { const list = document.querySelector('${place}'), box = list.id === 'messages' ? list : document.getElementById('stewardDrawerPages').parentElement; return { rows: list.querySelectorAll('[data-message-key]').length, last: list.textContent.match(/quick \\d+/g)?.length || 0, more: list.querySelector('.load-earlier')?.textContent || '', end: Math.round(box.scrollHeight - box.scrollTop - box.clientHeight) }; })()`);
    const open = async (place, all) => { await ev(`document.querySelector('${place} ${all}').click(), true`); await sleep(600); const opened = await inTalk(place); await ev(`(() => { const list = document.querySelector('${place}'), box = list.id === 'messages' ? list : document.getElementById('stewardDrawerPages').parentElement; box.scrollTop = box.scrollHeight; return true; })()`); await sleep(1500); return opened; };
    const after = async (place, n) => { for (let i = 0; i < n; i++) { const had = (await inTalk(place)).last; await quick(); await fx.waitForEval(`(document.querySelector('${place}').textContent.match(/quick \\d+/g)?.length || 0) > ${had} || null`, 150); await sleep(700); } return inTalk(place); };
    await fx.setLens('classic'); await fx.waitForEval(`document.querySelector('#railList li[data-session-id="${LONG}"] .steward-board-thread-title') ? 1 : null`, 200);
    await ev(`document.querySelector('#railList li[data-session-id="${LONG}"] .steward-board-thread-title').click(), true`); await fx.waitForEval(`window.state.currentSession?.id === '${LONG}' && document.querySelectorAll('#messages [data-message-key]').length > 50 || null`, 200); await sleep(700);
    const opened = await open('#messages', '.load-all'), less2 = await after('#messages', 3); ok(opened.rows >= 300 && less2.rows <= 124 && less2.more && less2.end <= 2, `D1 ${name}: a thread that was opened as a whole goes behind "earlier" again, a piece with each turn (${said([opened, less2])})`);
    await ev(`document.querySelector('#messages .load-earlier').click(), true`); await sleep(600); const up = await inTalk('#messages'), upAfter = await after('#messages', 1); ok(up.rows > 200 && upAfter.rows >= up.rows && upAfter.end > 300, `D2 ${name}: whoever reads further up keeps it (${said([up, upAfter])})`);
    if (!look) {
      await fx.setLens('steward'); await sleep(800); await ev(`document.querySelector('#railList li[data-session-id="${LONG}"] .steward-board-thread-title').click(), true`); await sleep(1500); await ev(`document.getElementById('stewardPageTabProcess').click(), true`);
      const list = '#stewardProcessList'; await fx.waitForEval(`document.querySelectorAll('${list} [data-message-key]').length > 50 || null`, 200); const wide = await open(list, '.load-earlier'), narrow = await after(list, 3);
      ok(wide.rows > 200 && narrow.rows <= 124 && narrow.more && narrow.end < 48, `D3 ${name}: the same in the drawer beside him (${said([wide, narrow])})`);
    }
    ok(!fx.exceptions.length, `E1 ${name}: no errors on the page (${said(fx.exceptions.slice(0, 2))})`);
    if (process.env.RUYI_SHOTS) { fs.mkdirSync(process.env.RUYI_SHOTS, { recursive: true }); await fx.setLens('steward'); await sleep(800); await toEnd(); await rest(); await settled(); await ev(`document.querySelector('#stewardFeed > .steward-earlier')?.scrollIntoView({ block: 'center' }), true`); await sleep(500); fs.writeFileSync(path.join(process.env.RUYI_SHOTS, `older-${look ? 'next' : 'old'}.png`), await fx.screenshot()); }
  } finally { await fx.close(); }
}

(async () => {
  for (const look of process.env.RUYI_LOOK ? [process.env.RUYI_LOOK === 'next'] : [true, false]) { try { await oneLook(look); } catch (error) { t.fail(error.stack || error); } }
  t.done();
})();
