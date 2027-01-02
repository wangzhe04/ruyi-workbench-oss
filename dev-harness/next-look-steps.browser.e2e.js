#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
// 4.0 in a real browser: the steps of a long turn in the new look (public/js/look-steps.js), in the answer and at the right. The turns are real ones; the model is played by the test.
//   A 「做了 17 步」: one press gives every step in one flat list, one more press what a step was given and what came back; a step that failed says why at once
//   B the same rows at the right, while the turn runs and after it, and what is open there stays open
//   C a very long output: the press does not hold up the page
//   P the progress: one quiet line among the steps, while the turn runs and after it; no card and no step of its own
//   H the line over an answer, held at the top while one reads: solid, with an edge, only there
//   K a card that is drawn anew while one reads in it
//   S the grey line under an answer: when, how long, who; seen without a pointer, one for each answer
//   D Escape, one layer after the other; the page of today gets its cards back as they were
// RUYI_SHOT_DIR=<folder>: pictures of it.
const fs = require('fs'), path = require('path');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { en, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK STEPS BROWSER'), { ok } = t;
const q = JSON.stringify, LONG = '合并三季度销售明细', HUGE = '读一份很大的表', PLAN = '逐笔核对三季度回款';
const GOALS = ['流水和订单都读进来', '120 笔回款逐笔对上', '对不上的写明原因', '一页小结'], JOBS = ['按订单号匹配', '金额差一分以内算对上', '对不上的列成表'];
const call = (name, input) => ({ name, input }), plan = (...states) => call('todo_write', { items: JOBS.map((text, i) => ({ text, status: states[i] || 'pending' })) }), reach = id => call('mission_update', { milestones: [{ id, status: 'done' }] }), read = file => call('file_read', { path: file }), say = text => ({ text });
// Seventeen steps, as in the walk through the page: four folds, one of them with a step that fails.
const script = work => ({
  [LONG]: [say('先看看有哪些表。'), call('file_list', { path: work }), read(path.join(work, '华东.csv')), read(path.join(work, '华南.csv')), read(path.join(work, '华北.csv')),
    say('三张表的列名不一样，先统一。'), call('file_search', { pattern: '金额', root: work }), read(path.join(work, '去年三季度.csv')), read(path.join(work, '二季度.csv')), read(path.join(work, '客户名单.csv')),
    say('去年的格式找不到，按二季度的来。'), read(path.join(work, '华东.csv')), read(path.join(work, '华南.csv')), read(path.join(work, '华北.csv')),
    say('南京和合肥降得最多，再查一下是哪些客户没续单。'), ...['华东.csv', '华南.csv', '华北.csv', '二季度.csv', '客户名单.csv'].map(one => read(path.join(work, one))), call('file_write', { path: path.join(work, '小结.md'), content: '# 三季度\n' }),
    { wait: 'end' }, say('三季度销售额 1,633 万元，环比增长 0.4%。\n\n三张表共 120 笔订单，没有重复。')],
  [PLAN]: [plan('in_progress'), reach('m1'), read(path.join(work, '华东.csv')), read(path.join(work, '华南.csv')), plan('done', 'in_progress'), { wait: 'first' }, say('先对华东的。'), read(path.join(work, '华北.csv')), reach('m2'), plan('done', 'done', 'in_progress'), { wait: 'second' }, say('前两步对完了，还差对不上的那几笔。')],
  [HUGE]: [read(path.join(work, '流水.txt')), say('看完了。')],
});
const doors = {}, closed = name => new Promise(go => { doors[name] = go; }), at = {};
let scripts = {}, calls = 0;
async function provider(ctx) {
  const said = q(ctx.messages.filter(one => one.role === 'user').map(one => one.content)), key = ctx.body.tools?.length && Object.keys(scripts).find(one => said.includes(one));
  if (!key) { ctx.text('好。'); return ctx.stop(); }
  for (;;) {
    const step = scripts[key][at[key] = (at[key] ?? -1) + 1];
    if (!step) { ctx.text('好。'); return ctx.stop(); }
    if (step.wait) { await closed(step.wait); continue; }
    if (step.name) return ctx.toolCall(step.name, step.input, 'call_' + (calls += 1));
    ctx.text(step.text);
    if (at[key] === scripts[key].length - 1) return ctx.stop();
  }
}

(async () => {
  let fx = null;
  try {
    const ids = {};
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-steps-', width: 1440, height: 900, provider, config: { theme: 'light', uiMode: undefined, newLook: true, permissionMode: 'bypass', toolLoadingMode: 'full' }, prepare: async f => {
      for (const name of ['华东', '华南', '华北', '二季度', '客户名单']) fs.writeFileSync(path.join(f.work, name + '.csv'), '城市,客户,金额\n' + Array.from({ length: 40 }, (_, i) => `南京,${name}客户${i},${i * 100}`).join('\n'));
      fs.writeFileSync(path.join(f.work, '流水.txt'), Array.from({ length: 12000 }, (_, i) => `第 ${i} 笔 2026-09-30 华东 南京 云川机电 12,000.00 元 已到账`).join('\n'));
      scripts = script(f.work);
      for (const title of [LONG, HUGE, PLAN]) ids[title] = (await f.request('POST', '/api/sessions', { title, cwd: f.work }))?.json?.session?.id;
      await f.request('POST', '/api/mission', { sessionId: ids[PLAN], action: 'start', mission: { goal: PLAN, milestones: GOALS.map((desc, i) => ({ id: 'm' + (i + 1), desc })) } });
    } });
    const on = body => fx.evaluate(`(() => { const $ = id => document.getElementById(id), all = (kind, host = document) => [...host.querySelectorAll(kind)], seen = node => Boolean(node?.checkVisibility()); ${body} })()`);
    const until = async (body, tries = 300) => { for (let i = 0; i < tries; i++) { const got = await on(body); if (got) return got; await sleep(50); } return null; };
    const hit = async (x, y) => { for (const type of ['mousePressed', 'mouseReleased']) await fx.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); await sleep(60); };
    // A real press in the middle of what is seen of it.
    const press = async (selector, i = 0) => { const where = await on(`const node = all(${q(selector)}).filter(seen).at(${i}); if (!node) return null; node.scrollIntoView({ block: 'nearest' }); const r = node.getBoundingClientRect(); return [r.left + Math.min(r.width / 2, 60), r.top + Math.min(r.height / 2, 16)]`); if (where) await hit(...where); return Boolean(where); };
    const dir = process.env.RUYI_SHOT_DIR, shot = async name => { if (!dir) return; fs.mkdirSync(dir, { recursive: true }); await sleep(250); let png = null; for (let i = 0; i < 4 && !png; i++) png = await fx.screenshot().catch(() => sleep(500)); if (png) fs.writeFileSync(path.join(dir, name + '.png'), png); };
    const shots = async (name, widths = [1440, 1100, 375]) => {
      if (dir) for (const theme of ['light', 'dark']) for (const width of widths) { await on(`document.documentElement.dataset.theme = '${theme}'; return 1`); await fx.resize(width, width > 400 ? 900 : 740); await shot(`${name}-${width}-${theme}`); }
      await on(`document.documentElement.dataset.theme = 'light'; return 1`); await fx.resize(1440, 900);
    };
    const open = async title => { await until(`return Boolean(document.querySelector('#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title'))`); await on(`document.querySelector('#railList li[data-session-id="${ids[title]}"] .steward-board-thread-title').click(); return 1`); await until(`return window.state.currentSession?.id === '${ids[title]}' && !$('messages').inert`); };
    const ask = text => on(`const box = $('promptInput'); box.value = ${q(text)}; box.dispatchEvent(new Event('input', { bubbles: true })); $('sendBtn').click(); return 1`);

    /* ═════ B at the right, while it runs ═════ */
    await fx.setLens('classic'); await open(LONG); await ask(LONG);
    await until(`return $('lookProcessBtn').checkVisibility()`); await press('#lookProcessBtn');
    ok(await until(`return all('#toolPane .look-step').length === 17 && !document.querySelector('#toolPane .is-running')`), 'B1 every step of the turn is a row at the right, as it is done');
    const SIDE = '#toolPane .look-steps > li';
    ok(await on(`const row = all('${SIDE}')[5]; return row.querySelector('.rail-mark').dataset.mark === 'fail' && /\\S{4}/.test(row.querySelector('em')?.textContent || '') && seen(row.querySelector('em'))`), `B2 the one that failed says why, without a press (${await on(`return all('${SIDE}')[5]?.innerText`)})`);
    await press(SIDE + ' > .look-step', 2);
    const opened = () => on(`const row = all('${SIDE}')[2]; return { open: row.querySelector('.look-step').getAttribute('aria-expanded'), text: [...row.querySelectorAll('.tool-card[open] .tc-body pre')].filter(seen).map(pre => pre.textContent).join('|') }`);
    let card = await opened(); ok(card.open === 'true' && card.text.includes('华南.csv') && card.text.includes('华南客户30'), `B3 a press on a row: what the step was given and what came back (${card.text.slice(0, 90)})`);
    await on(`window.rowSeen = all('${SIDE}')[2]; return 1`);
    await shots('running-side', [1440, 375]);
    await sleep(1500); doors.end(); await until(`return !window.state.streaming && Boolean(document.querySelector('#messages .look-progress button'))`);
    ok(await until(`return /17/.test(document.querySelector('#toolPane .look-sum').textContent)`), 'B4 the turn is over'); await sleep(1500);
    card = await opened(); ok(card.open === 'true' && card.text.includes('华南客户30') && await on(`return all('${SIDE}')[2] === window.rowSeen`), 'B5 and the open step is still open, in its place');

    /* ═════ A in the answer ═════ */
    const LINE = '#messages .look-progress button', STEPS = '#messages .look-steps > li:not(.is-remark)';
    ok(await on(`return document.querySelector('${LINE}').innerText.trim()`) === zh['chat.processDone.other'].replace('{{count}}', 17) + ' · ' + zh['chat.processDone.failed.one'], 'A1 one line says how many steps there were');
    await shots('shut', [1440]);
    await press('#lookShutBtn'); await press(LINE);
    const list = await on(`const rows = all('${STEPS}'), lines = rows.map(row => row.querySelector('.look-step').getBoundingClientRect()); return { rows: rows.filter(seen).length, folds: all('#messages .tool-group, #messages .narrative-process-group, #messages .turn-record').filter(seen).length, left: new Set(lines.map(r => Math.round(r.left))).size,
      words: rows.map(row => row.querySelector('b').textContent + ' ' + (row.querySelector('span')?.textContent || '')), why: rows.map(row => row.querySelector('em')?.textContent || '').filter(Boolean), low: lines.some((r, i) => i && r.top < lines[i - 1].bottom - 1), over: lines.some(r => r.right > innerWidth) }`);
    ok(list.rows === 17 && list.folds === 0 && list.left === 1 && !list.low && !list.over, `A2 one press: seventeen rows below one another, and no folds in between (${q({ ...list, words: 0 })})`);
    const said = await on(`const answer = document.querySelector('#messages .assistant .look-lead'), line = document.querySelector('#messages .look-progress'); return { remarks: all('#messages .look-steps > .is-remark').map(row => row.textContent.trim()), still: all('#messages .look-steps > .is-remark > button').every(node => node.disabled), loose: all('#messages .assistant .turn-narrative > .bubble').filter(seen).length }`);
    ok(said.remarks.length === 4 && said.remarks[0].startsWith('先看看') && said.still && said.loose === 1, `A2 what was said on the way stands among the steps, and below them only the answer (${q(said)})`);
    ok(list.words[5].endsWith('去年三季度.csv') && list.why.length === 1, `A3 each says what it did and to which file, and the failed one why (${q(list.words.slice(4, 7))} ${list.why})`);
    const side = await on(`return all('${SIDE}').map(row => row.querySelector('b').textContent + ' ' + (row.querySelector('span')?.textContent || ''))`); ok(q(list.words) === q(side), `A4 the same rows as at the right (${q(side.filter((one, i) => one !== list.words[i]))} ${q(list.words.filter((one, i) => one !== side[i]))})`);
    await shots('open');
    await press(STEPS + ' > .look-step', 5);
    const failed = await on(`const row = all('${STEPS}')[5]; return { text: [...row.querySelectorAll('pre')].filter(seen).map(pre => pre.textContent).join('|'), open: all('#messages .tool-card[open]').length, head: seen(row.querySelector('.tool-card > summary')), bar: seen(row.querySelector('.tc-detail-sum')) }`);
    ok(failed.text.includes('去年三季度.csv') && failed.open === 1 && !failed.head && !failed.bar, `A5 one press more: its arguments and its result, and no third one (${q(failed)})`);
    await shots('one-open');
    for (const theme of ['light', 'dark']) {
      const pairs = await on(`document.documentElement.dataset.theme = '${theme}'; const ground = getComputedStyle(document.querySelector('.messages .look-progress')).backgroundColor; return all('#messages .look-steps .look-step > :is(b, span, small, em), #messages .look-steps .tc-label').filter(seen).map(node => [getComputedStyle(node).color, ground])`);
      const weak = Math.min(...pairs.map(([ink, ground]) => contrast(ink, ground, {}, theme === 'light' ? '#fff' : '#12151c'))); ok(pairs.length > 30 && weak >= 4.5, `A6 ${theme}: every word of it can be read, ${weak.toFixed(1)} : 1`);
    }
    await on(`document.documentElement.dataset.theme = 'light'; return 1`);

    /* ═════ D Escape; the page of today ═════ */
    await on(`all('${STEPS}')[5].querySelector('.copy-code').focus(); return 1`);
    await fx.escape(); ok(await on(`const row = all('${STEPS}')[5].querySelector('.look-step'); return row.getAttribute('aria-expanded') === 'false' && document.activeElement === row && seen(row)`), 'D1 Escape shuts the step');
    await fx.escape(); ok(await on(`return document.activeElement === document.querySelector('${LINE}') && !all('${STEPS}').some(seen)`), 'D2 and once more the list');
    await fx.enter(); await press(STEPS + ' > .look-step', 2); ok(await on(`return all('${STEPS}').filter(seen).length === 17 && Boolean(all('${STEPS}')[2].querySelector('.tool-card[open]'))`), 'D3 Enter opens it again');
    const look = async next => { await on(`return import('/js/look.js').then(m => { m.applyLook(${next}); return 1; })`).catch(() => null); await sleep(300); };
    await look(false);
    const today = await on(`const host = document.querySelector('#messages .assistant .turn-narrative'); return { list: Boolean(document.querySelector('#messages .look-steps')), cards: all('.tool-card', host).map(card => card.querySelector('.tc-arg').title.split(/[\\\\/]/).pop()), open: all('.tool-card[open]', host).length, marks: all('[data-look-step]').length, folds: all('.tool-group, .narrative-process-group', host).filter(seen).length }`);
    ok(!today.list && today.cards.length === 17 && today.cards[5] === '去年三季度.csv' && today.open === 1 && !today.marks && today.folds > 1, `D4 the page of today: the cards in their folds and their order, as they were (${q({ ...today, cards: today.cards.length })})`);
    await look(true); ok(await on(`return all('${STEPS}').filter(seen).length === 17 && Boolean(all('${STEPS}')[2].querySelector('.tool-card[open]'))`), 'D5 and back in the new look the list is as it was left');
    await fx.reload(); await open(LONG); await until(`return Boolean(document.querySelector('${LINE}'))`);
    await press(LINE); ok(await on(`return all('${STEPS}').filter(seen).length === 17 && all('${STEPS}')[5].querySelector('em')?.textContent === ${q(list.why[0])}`), 'D6 an answer out of the store says the same');

    /* ═════ C a very long output ═════ */
    await open(HUGE); await ask(HUGE); await until(`return !window.state.streaming && Boolean(document.querySelector('#messages .look-progress button'))`, 600); await sleep(1000);
    // From the press to the next picture, with everything that has to be laid out for it.
    const time = selector => fx.evaluate(`new Promise(done => { const node = [...document.querySelectorAll(${q(selector)})].filter(one => one.checkVisibility()).at(0); const from = performance.now(); node.click(); document.body.offsetHeight; requestAnimationFrame(() => setTimeout(() => done(Math.round(performance.now() - from)), 0)); })`);
    const first = await time(LINE), chars = await on(`return all('${STEPS} .tool-card[open] :is(pre, .tc-res-text)').filter(seen).reduce((sum, node) => sum + (node.children.length ? 0 : node.textContent.length), 0)`);
    ok(chars > 500 && chars < 45000 && first < 400, `C1 the only step is open at once, with the beginning of what came back: ${chars} letters in ${first} ms`);
    await press('#lookProcessBtn'); await until(`return Boolean(document.querySelector('${SIDE}'))`); const second = await time(SIDE + ' > .look-step');
    ok(second < 400 && await on(`return Boolean(document.querySelector('${SIDE} .tool-card[open]'))`), `C2 the same at the right: ${second} ms`);
    await shots('long-output', [1440]);

    /* ═════ P the progress ═════ */
    await open(PLAN); await ask(PLAN);
    // What is seen of the steps of the turn that runs: the words of a line, or the heading of a fold.
    const live = () => on(`return all('#messages .live-turn .turn-narrative > *, #messages .message:last-child .turn-narrative > *').filter(seen).map(node => node.dataset.lookPlan ? '「' + node.dataset.lookPlan + '」' : node.innerText.split('\\n')[0].trim()).filter((one, i, list) => one && list.indexOf(one) === i)`);
    await until(`return window.state.currentSession.todos?.[1]?.status === 'in_progress'`); await until(`return !document.querySelector('#messages .tc-statusbar.running')`); await sleep(400);
    let lines = await live(), quiet = lines.filter(one => one.startsWith('「'));
    ok(quiet.length === 1 && quiet[0] === `「进度 1/4 · ${JOBS[1]}」` && !lines.some(one => one.includes(zh['narrative.mission']) || one.includes(zh['tools.verb.todo_write'])), `P1 while it runs: one quiet line, no card of the milestones and no row about what is planned (${q(lines)})`);
    const calm = await on(`const line = all('#messages [data-look-plan]').filter(seen).filter(node => node.matches('.tool-card, .tool-group, .narrative-mission'))[0], style = getComputedStyle(line), r = line.getBoundingClientRect(); return { border: style.borderLeftWidth, ground: style.backgroundColor, high: r.height, ink: getComputedStyle(line.querySelector('summary, .narrative-state-head')).color }`);
    ok(calm.border === '0px' && /, 0\)$/.test(calm.ground) && calm.high === 32 && contrast(calm.ink, '#fff', {}, '#fff') >= 4.5, `P2 no box and no colour (${q(calm)})`);
    await shots('progress-live'); doors.first(); await until(`return window.state.currentSession.todos?.[2]?.status === 'in_progress'`); await sleep(500);
    lines = await live(); quiet = lines.filter(one => one.startsWith('「'));
    ok(quiet.length === 1 && quiet[0] === `「进度 2/4 · ${JOBS[2]}」`, `P3 it moves on, and is still one (${q(lines)})`);
    doors.second(); await until(`return !window.state.streaming && Boolean(document.querySelector('${LINE}'))`); await sleep(1500);
    ok(await on(`return document.querySelector('${LINE}').innerText.trim()`) === zh['look.answer.done.other'].replace('{{count}}', 3) && (await live()).join() === '前两步对完了，还差对不上的那几笔。', `P4 the answer: three steps of work, and nothing else above its words (${q(await live())})`);
    await press(LINE); const told = kind => on(`return all('${kind}').filter(seen).map(row => row.innerText.replace(/\\s+/g, ' ').trim())`), rows = await told(STEPS);
    ok(q(rows) === q([`进度 ${JOBS[0]}`, '读取文件 华东.csv', '读取文件 华南.csv', `进度 ${JOBS[1]}`, '读取文件 华北.csv', `进度 2/4 ${JOBS[2]}`]), `P5 in the list each change of it is one quiet row (${q(rows)})`);
    if (!await on(`return seen(document.querySelector('${SIDE}'))`)) await press('#lookProcessBtn'); await until(`return seen(document.querySelector('${SIDE}'))`); await sleep(300);
    ok(q(await told(SIDE)) === q(rows) && (await on(`return document.querySelector('#toolPane .look-sum strong').textContent`)) === zh['chat.processDone.other'].replace('{{count}}', 3), `P6 the same at the right, with the same number (${q(await told(SIDE))})`);
    ok(await on(`return document.getElementById('toolPane').textContent.split(${q(JOBS[0])}).length <= 3`), 'P7 and the list of what is planned stands there once');
    await press(STEPS + ' > .look-step', 5); ok(await on(`return all('${STEPS}')[5].querySelectorAll('.tool-card[open]').length === 2`), 'P8 a press on it: what was written'); await shots('progress-done'); await press('#lookShutBtn');

    /* ═════ H the line held at the top ═════ */
    const held = () => on(`const box = $('messages'), line = all('#messages .look-progress').at(-1), r = line.getBoundingClientRect(), edge = getComputedStyle(line, '::after'), under = [0, 0.5, 1].map(part => document.elementFromPoint(r.left + r.width * part + (part === 1 ? -2 : 2), r.bottom - 2)); return { on: line.classList.contains('is-held'), gap: Math.round(r.top - box.getBoundingClientRect().top), edge: edge.content !== 'none' && edge.backgroundImage === 'none' ? edge.height : '', ground: getComputedStyle(line).backgroundColor, page: getComputedStyle(box.closest('.chat-pane') || box).backgroundColor, covered: under.every(node => line.contains(node)) }`);
    await open(LONG); await press(LINE); await on(`$('messages').scrollTop = 0; return 1`); await sleep(400); let line = await held(); ok(!line.on && !line.edge && line.gap > 0, `H1 in its place it has no edge (${q(line)})`);
    await on(`const box = $('messages'), row = all('${STEPS}')[6]; box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - 15; return 1`); await sleep(400); line = await held();
    ok(line.on && line.edge === '1px' && line.gap === 0 && line.covered && !/, 0\)$/.test(line.ground), `H2 held at the top: solid, with a fine edge, and the rows run under it (${q(line)})`); await shots('line-held');
    await on(`$('messages').scrollTop = 0; return 1`); await sleep(400); ok(!(await held()).on, 'H3 and none when it is back'); await press(LINE); await open(PLAN);

    /* ═════ K a card drawn anew ═════ */
    const kept = await fx.evaluate(`(async () => {
      const { createStepList } = await import('/js/look-steps.js'), host = document.body.appendChild(document.createElement('div')), list = createStepList(); host.append(list.node);
      const card = state => { const node = document.createElement('details'), lines = 'one line of it\\n'.repeat(200); node.className = 'tool-card'; node.innerHTML = '<div class="tc-body"><pre style="height:80px;overflow:auto"></pre><pre></pre></div>'; const [first, second] = node.querySelectorAll('pre'); first.textContent = lines; second.textContent = state; return node; };
      const step = state => [{ key: 'a', verb: 'run', state, signature: state, cards: () => [card(state)] }]; list.paint(step('running')); list.node.querySelector('button').click();
      const before = list.node.querySelector('pre'); before.scrollTop = 300; getSelection().setBaseAndExtent(before.firstChild, 4, before.firstChild, 8);
      list.paint(step('done')); const after = list.node.querySelector('pre'), said = { anew: after !== before, top: after.scrollTop, words: getSelection().toString(), there: after.contains(getSelection().anchorNode), result: after.nextSibling.textContent }; getSelection().removeAllRanges(); host.remove(); return said; })()`);
    ok(kept.anew && kept.top === 300 && kept.words === 'line' && kept.there && kept.result === 'done', `K1 a step comes to its end while one reads in it: what is marked and scrolled stays so (${q(kept)})`);

    /* ═════ S the grey line ═════ */
    const sign = () => on(`const nodes = all('#messages .look-sign').filter(seen), r = nodes[0]?.getBoundingClientRect(), more = all('#messages .message.assistant .look-more').at(-1).getBoundingClientRect(); return { words: nodes.map(node => node.textContent), high: r?.height, beside: r && Math.abs(r.top - more.top) < 2, ink: r && getComputedStyle(nodes[0]).color, bare: nodes[0]?.closest('.msg-actions') && getComputedStyle(nodes[0].closest('.msg-actions')).opacity }`);
    line = await sign();
    ok(line.words.length === 1 && /^\d{1,2}:\d\d · \d+ (秒|分) · Fake$/.test(line.words[0]) && line.high === 32 && line.beside && line.bare === '1' && contrast(line.ink, '#fff', {}, '#fff') >= 4.5, `S1 when it was there, how long it took, which model; the service is not named, there is only one (${q(line)})`);
    await open(LONG); line = await sign(); ok(line.words.length === 1 && line.beside && line.high === 32, `S2 an answer with files has it below them, beside the two buttons (${q(line)})`); await shots('files-and-line');
    const was = line.words[0]; await fx.cdp.send('Page.reload'); await sleep(1500); await until(`return Boolean(document.querySelector('#railList li[data-session-id="${ids[LONG]}"]'))`); await open(LONG); await until(`return all('#messages .look-sign').some(seen)`); ok((await sign()).words.join() === was, `S3 the same when it is read again from what is stored (${q(await sign())})`);

    /* ═════ English ═════ */
    await fx.evaluate(`import('/js/i18n.js').then(m => m.setLocale('en-US'))`); await sleep(300); await open(LONG); await press(LINE); ok(await on(`return all('${STEPS} small').map(node => node.textContent).join()`) === en['audit.bit.failed'], 'E1 in English (' + await on(`return all('${STEPS} small').map(node => node.textContent).join()`) + ')'); await shots('open-english', [1440]);
    ok(fx.exceptions.length === 0, `Z no error on the page${fx.exceptions.length ? ': ' + fx.exceptions.slice(0, 3).join(' | ') : ''}`);
  } catch (error) { t.fail('fatal: ' + (error && error.stack || error)); }
  finally { if (fx) await fx.close(); }
  t.done({ exit: true });
})();
