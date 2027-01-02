#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture, sleep } = require('./lib/browser-fixture');
const { en, zh } = require('./lib/next-look-page');

const t = createRunner('NEXT LOOK ANSWERS BROWSER'), { ok } = t;
const ids = {}, files = ['report.md', 'totals.txt', 'regional-quarterly-sales-and-revenue-comparison-notes.md', 'index.txt', 'Q3 quarterly.md'];
const table = '| Area | Last | Now | Change |\n|---|---|---|---|\n' + '| East | 412 | 455 | +10.4% |\n'.repeat(6);
let work, finishLive, finishPeer, finishStop;
const liveGate = new Promise(resolve => { finishLive = resolve; });
const peerGate = new Promise(resolve => { finishPeer = resolve; });
const stopGate = new Promise(resolve => { finishStop = resolve; });
async function prepare(fx) {
  work = fx.work;
  for (const key of ['pair', 'rows', 'live']) {
    const cwd = path.join(work, key);
    fs.mkdirSync(cwd);
    if (key === 'rows') for (const file of files.slice(3)) fs.writeFileSync(path.join(cwd, file), 'Before\n');
    ids[key] = (await fx.request('POST', '/api/sessions', { title: key, cwd })).json.session.id;
    if (key !== 'live') await fx.request('POST', '/api/chat/stream', { sessionId: ids[key], message: 'make-' + key, cwd }, 60000);
  }
}
async function provider(ctx) {
  const last = ctx.messages.findLastIndex(m => m.role === 'user');
  if (JSON.stringify(ctx.messages[last]?.content || '').includes('stop-mid-answer')) {
    if (!ctx.messages.slice(last).some(m => m.role === 'tool')) {
      return ctx.toolCall('file_read', { path: path.join(work, 'live', files[0]) }, 'read_report');
    }
    ctx.text('Checking the report. The totals'); await stopGate;
    ctx.stop(); return;
  }
  if (JSON.stringify(ctx.messages[last]?.content || '').includes('from-elsewhere')) {
    ctx.text('Checking the report.'); await peerGate;
    ctx.text(' Nothing changed.'); ctx.stop(); return;
  }
  const key = /make-(pair|rows|live)/.exec(JSON.stringify(ctx.messages[last]?.content))?.[1];
  if (!key) { ctx.text('OK'); ctx.stop(); return; }
  const n = ctx.messages.slice(last).filter(m => m.role === 'tool').length;
  if (n < ({ pair: 2, rows: 5, live: 1 })[key]) {
    return ctx.toolCall('file_write', { path: path.join(work, key, files[n]), content: 'After ' + n + '\n' }, 'write_' + n);
  }
  if (key === 'live') await liveGate;
  ctx.text('The report is ready. Sales rose by 0.4%.\n\n' + table + '\n\n' + 'Review the figures.\n\n'.repeat(key === 'rows' ? 14 : 1));
  ctx.stop();
}

async function foldedWarnings() {
  const { el } = await import('/js/util.js'), { icon } = await import('/js/icons.js');
  const { t, tCount } = await import('/js/i18n.js');
  const { presentMessage, releaseMessage } = await import('/js/look-answers.js');
  const { createChatRenderPrimitives } = await import('/js/chat-render-primitives.js');
  const { createSessionExperienceDomain } = await import('/js/session-experience.js');
  const { createStateCards } = await import('/js/turn-pieces.js');   // before the cards are made: the one with a conflict opens itself a moment later
  const { toolCard } = createChatRenderPrimitives({ el, icon, t, tCount, humanizeToolName: name => name });
  const row = el('article', 'message assistant'), main = el('div', 'msg-main');
  const conflict = toolCard({ name: 'powershell', result: { folderNote: { files: ['draft.txt'] } } });
  const cached = toolCard({ name: 'web_fetch', result: { fromCache: true } });
  const refused = toolCard({ name: 'powershell', isError: true, result: { ok: false } });
  const { narrativeSemanticCard } = createStateCards({ el, t, tCount, humanizeToolName: () => 'Run' });
  for (let i = 0; i < 3; i++) main.append(narrativeSemanticCard({ type: 'permission', status: 'denied', toolName: 'run', requestId: 'r' + i, note: 'denied by user', input: { command: 'list' } }));
  main.append(conflict.d, cached.d, refused.d, createSessionExperienceDomain().turnSummaryCard({ commands: 2 }));
  row.append(main);
  document.getElementById('messages').append(row);
  try {
    presentMessage(row);
    await Promise.resolve();
    const fold = main.querySelector('.look-refusals'), shown = () => [...main.querySelectorAll('.narrative-permission')].filter(node => node.checkVisibility());   // what a closed fold holds has its boxes all the same
    if (shown().length || !fold?.innerText.includes(t('look.refusals', { n: 3 }))) return false;
    fold.querySelector('summary').click();
    if (shown().length !== 3) return false;
    const warning = conflict.d.querySelector('[data-folder-note]').textContent;
    return !conflict.d.getClientRects().length && !cached.d.getClientRects().length
      && main.innerText.includes(warning) && main.innerText.includes(cached.staleHost.textContent)
      && main.querySelector('.look-command').innerText === tCount('changes.commandCount', 2) + ' · ' + t('changes.commandNotRevertible');
  } finally { releaseMessage(row); row.remove(); }
}

async function answerOpenings() {
  const { el } = await import('/js/util.js'), { t } = await import('/js/i18n.js');
  const { presentMessage, releaseMessage } = await import('/js/look-answers.js');
  const { createStoredCrew } = await import('/js/turn-crew.js');
  const { createPlanCard } = await import('/js/turn-plan.js');
  const { createStateCards } = await import('/js/turn-pieces.js');
  const plan = createPlanCard({ el, t, renderMarkdown: s => s, highlightIn() {} });
  const rejected = { type: 'subagent', task: 'Check', status: 'rejected' };
  const team = { type: 'workflow', workflowId: 'run', status: 'done', nodeCount: 1, succeeded: 1, failed: 0 };
  const task = { type: 'subagent', task: 'Check', workflowId: 'run', agentKey: 'a' };
  const crew = createStoredCrew({ el, t }).storedCrew({ records: [], tools: new Map(), over: true, segments: [
    rejected, team, { ...task, toolCallId: 'first', status: 'error', error: 'Timed out' }, { ...task, toolCallId: 'second', status: 'done' },
  ] });
  const expired = el('div', 'turn-narrative'), failed = el('details', 'tool-card');
  failed.append(el('span', 'tc-status err', t('status.error')));
  expired.append(failed, createStateCards({ el, t }).narrativeQuestionCard({ status: 'cancelled' }));
  const read = (text, card, code) => {
    const row = el('article', 'message assistant'), main = el('div', 'msg-main');
    const bubble = el('div', 'bubble md'), p = el('p', '', text);
    if (code) p.append(el('code', '', code), '.');
    bubble.append(p);
    main.append(el('details', 'tool-card'), bubble);
    if (card) main.prepend(card);
    row.append(main);
    document.getElementById('messages').append(row);
    try {
      presentMessage(row);
      return [main.querySelector('.look-progress button').innerText.trim(), !!main.querySelector('[data-mark="done"]'), p.querySelector('.look-lead')?.textContent || ''];
    } finally { releaseMessage(row); row.remove(); }
  };
  const words = '结果是：“已经修复完成。”接下来运行测试。';
  return [
    read(words), read('Updated the files, e.g. ', null, 'app.js'),
    read(words, plan({ planId: 'p', status: 'pending' }, { over: true }).card),
    read(words, crew.helper(rejected)),
    read(words, crew.team(team)), read(words, expired),
    read('“All changes saved.” is incorrect. More.'), read('Click “Delete all?” only to erase the entire folder.'),
  ];
}

// Measure the rendered text on its nearest opaque background.
function measure() {
  const box = document.getElementById('messages'), row = box.querySelector('.assistant');
  const rect = selector => row.querySelector(selector).getBoundingClientRect();
  const lead = row.querySelector('.look-lead'), line = rect('.look-progress'), tray = rect('.look-files');
  const rgb = color => color.match(/[\d.]+/g).map(Number);
  const luminance = c => c.slice(0, 3).reduce((total, x, i) => {
    x /= 255;
    return total + [.2126, .7152, .0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
  }, 0);
  const weak = [], small = [];
  for (const node of row.querySelectorAll('button, summary, .look-ext, .ts-op, .look-lead, th, td, .look-changes strong')) {
    if (!node.getClientRects().length || !node.checkVisibility() || node.closest('[hidden]')) continue;
    const r = node.getBoundingClientRect();
    if (node.matches('button, summary') && (r.height < 32 || !(node.getAttribute('aria-label') || node.innerText.trim()))) small.push(node.className);
    if (!node.innerText.trim() || node.hasAttribute('data-look-copy')) continue;
    let ground;
    for (let up = node; up; up = up.parentElement) {
      const back = rgb(getComputedStyle(up).backgroundColor);
      if (back.length === 3 || back[3] === 1) { ground = back; break; }
    }
    const a = luminance(rgb(getComputedStyle(node).color)), b = luminance(ground || [255, 255, 255]);
    if ((Math.max(a, b) + .05) / (Math.min(a, b) + .05) < 4.5) weak.push(node.className || node.tagName);
  }
  const titles = [...row.querySelectorAll('.look-made .look-filename, .look-rows .look-filename')].map(n => n.getBoundingClientRect());
  return { weak, small, top: line.top - box.getBoundingClientRect().top, h: line.height, font: parseFloat(getComputedStyle(lead).fontSize),
    label: row.querySelector('.look-progress button').innerText.trim(), first: lead.textContent, x: rect('.look-lead').left,
    w: rect('table').width, files: tray.width, wide: box.scrollWidth > box.clientWidth || tray.right > innerWidth,
    stacked: titles[1].top > titles[0].top, count: titles.length,
    bare: ![...row.querySelectorAll('.avatar,.msg-head,.usage-line,.tool-card')].some(n => n.getClientRects().length) };
}

(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({ ok, prefix: 'ruyi-next-answers-', config: { newLook: true, uiMode: 'pro', permissionMode: 'bypass' }, prepare, provider });
    await fx.setLens('classic');
    const ev = code => fx.evaluate(code);
    const wait = async code => { if (!await fx.waitForEval(code, 250)) throw Error(code); };
    const enter = async selector => {
      await ev('document.querySelector(' + JSON.stringify(selector) + ').focus(), true');
      await fx.enter(); await sleep(100);
    };
    const visit = async key => {
      const selector = '#railList [data-session-id="' + ids[key] + '"] .steward-board-thread-title';
      await ev('document.querySelector(' + JSON.stringify(selector) + ').click(), true');
      await wait('window.state.currentSession?.id === ' + JSON.stringify(ids[key]) + ' && !window.state.openingThread');
      if (key !== 'live') await wait('!!document.querySelector("#messages .look-files")');
      await sleep(220);
    };
    const positions = () => ev("[...document.querySelectorAll('#messages .look-lead, #messages table, #messages .look-files, #messages .look-progress')].map(n => {const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join()}).join('|')");
    for (const [locale, words] of [['zh-CN', zh], ['en-US', en]]) {
      await ev("import('/js/i18n.js').then(m => m.setLocale('" + locale + "')).then(() => true)");
      for (const width of [1440, 1180, 900, 375]) {
        await fx.resize(width, width === 375 ? 812 : 900);
        for (const key of ['pair', 'rows']) {
          await visit(key);
          for (const theme of ['light', 'dark']) {
            await ev("document.documentElement.dataset.theme = '" + theme + "'");
            const m = await ev('(' + measure + ')()'), narrow = width === 375, rows = key === 'rows';
            const info = [locale, theme, width, key, JSON.stringify(m)].join(' ');
            ok(m.bare && m.first === 'The report is ready.' && m.label === words['look.answer.done.other'].replace('{{count}}', rows ? 5 : 2)
              && m.font === (narrow ? 19 : 20) && m.h === (narrow ? 40 : 32) && (!rows || Math.abs(m.top - 4) <= 1), 'A opening ' + info);
            ok(!m.wide && m.count === (rows ? 3 : 2) && m.stacked === (narrow || rows) && m.files === m.w + (narrow ? 16 : 0)
              && (width === 900 || Math.abs(m.x + m.w / 2 - width / 2) <= 1) && !m.weak.length && !m.small.length, 'B layout, contrast and names ' + info);
          }
        }
        const before = await positions();
        await ev("document.getElementById('lookResultBtn').click(), true"); await sleep(350);
        const during = await positions();
        const side = await ev("document.getElementById('toolPane').getBoundingClientRect().left"), edge = await ev("Math.max(...[...document.querySelectorAll('#messages .look-lead, #messages .look-files')].map(n => n.getBoundingClientRect().right))");
        await ev("document.getElementById('lookShutBtn').click(), true"); await sleep(350);
        ok(before === during && before === await positions() && (width < 1120 || side >= edge + 16), 'C the answer stays still at ' + width + ' ' + locale + ' ' + [edge, side]);
        if (width === 1180) {
          await ev("document.getElementById('railBoardBtn').click(), true");
          await wait("!!document.querySelector('.app-frame.rail-board')");
          await ev("document.getElementById('lookResultBtn').click(), true"); await sleep(350);
          ok(await ev("document.getElementById('toolPane').clientWidth >= 300 && document.getElementById('lookShutBtn').getBoundingClientRect().right <= innerWidth"), 'C the wide board leaves room for results');
          await ev("document.getElementById('lookShutBtn').click(), document.getElementById('railBoardBtn').click(), true"); await sleep(350);
        }
        await ev("document.getElementById('messages').scrollTop = 10000"); await sleep(100);
        ok(await ev("Math.abs(document.querySelector('#messages .look-progress').getBoundingClientRect().top - document.getElementById('messages').getBoundingClientRect().top) <= 1"), 'D steps stay above the files');
      }
    }

    ok(await ev(`(() => {
      const name = document.querySelector('#messages .look-rows .look-filename[title$="notes.md"]');
      const file = name.closest('.turn-summary-file'), end = name.lastElementChild;
      const action = document.querySelector('#messages .look-first-diff');
      return name.firstElementChild.scrollWidth > name.firstElementChild.clientWidth && end.textContent.endsWith('notes.md')
        && end.getBoundingClientRect().right <= file.querySelector('.ts-file-actions').getBoundingClientRect().left
        && !action.hidden && action.getAttribute('aria-label') === document.querySelector('.look-changes .ts-diff').getAttribute('aria-label');
    })()`), 'D a narrow row keeps the filename ending and the first available comparison');
    await enter('#messages .look-changes summary');
    const names = await ev(`[...document.querySelectorAll('#messages .look-filename')].map(name => {
      const pen = document.createElement('canvas').getContext('2d'), s = getComputedStyle(name), line = document.createRange(); pen.font = [s.fontWeight, s.fontSize, s.fontFamily].join(' ');
      const shown = [...name.children].reduce((sum, half) => (line.selectNodeContents(half), sum + line.getBoundingClientRect().width), 0);
      return [name.textContent.slice(-20), +(pen.measureText(name.textContent).width - shown).toFixed(1)];
    })`);
    ok(names.some(([name]) => name.endsWith('Q3 quarterly.md')) && names.every(([, lost]) => lost < 1), 'D a name is as long as it is written, its spaces too ' + JSON.stringify(names));
    ok(await ev(`[...document.querySelectorAll('#messages .look-changes .ts-file-actions button')].every(button => {
      const r = button.getBoundingClientRect();
      return r.width > 0 && r.left >= 0 && r.right <= innerWidth && button.scrollWidth <= button.clientWidth + 1;
    })`), 'E narrow change commands stay on screen');
    await enter('#messages .look-changes .look-filename');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.look-changes .look-filename[aria-expanded=false]') && document.querySelector('.look-changes').open"), 'E Escape leaves the list open');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.look-changes > summary') && !document.querySelector('.look-changes').open"), 'E second Escape returns to the list heading');
    await enter('#messages .assistant .look-more');
    ok(await ev("!!document.activeElement.closest('.look-answer-menu') && document.querySelector('.look-answer-menu').innerText.includes(" + JSON.stringify(en['privacy.copy.plain']) + ")"), 'F the copy options are reachable');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.assistant .look-more')"), 'F Escape gives the focus back');
    await enter('#messages .look-progress button');
    ok(await ev("document.querySelectorAll('#messages .look-steps > li').length > 0 && [...document.querySelectorAll('#messages .look-steps > li')].every(row => row.getClientRects().length) && ![...document.querySelectorAll('#messages :is(.turn-record, .tool-group, .narrative-process-group)')].some(node => node.getClientRects().length)"), 'G every step is one press away, without folds');
    await fx.escape();
    await fx.resize(1440, 900);
    ok(await ev('(' + foldedWarnings + ')()'), 'G folded steps keep conflicts, cache warnings and neutral command counts visible');
    const openings = await ev('(' + answerOpenings + ')()');
    ok(JSON.stringify(openings) === JSON.stringify([
      ['Done, 1 step', true, '结果是：“已经修复完成。”'], ['Done, 1 step', true, ''],
      ['Stopped after 1 step', false, ''], ['1 step · Failed', false, ''],
      ['Done, 1 step', true, '结果是：“已经修复完成。”'], ['2 steps · 1 did not work', false, '结果是：“已经修复完成。”'],
      ['Done, 1 step', true, '“All changes saved.” is incorrect.'], ['Done, 1 step', true, 'Click “Delete all?” only to erase the entire folder.'],
    ]), 'G quoted text, inline code, plans, questions and helper outcomes ' + JSON.stringify(openings));
    await enter('#messages .user .look-more');
    ok(await ev(`(() => {
      if (!document.querySelector('.look-answer-menu')) return false;
      document.addEventListener('ruyi:thread-opening', () => {
        window.menuDismissed = document.getElementById('messages').inert && !document.querySelector('.look-answer-menu');
      }, { once: true });
      return true;
    })()`), 'G the question menu opens from the keyboard');
    await visit('pair');
    ok(await ev('window.menuDismissed'), 'G switching threads closes the question menu before the new transcript arrives');
    await enter('.look-made button.ts-undo');
    await wait("!!document.querySelector('.confirm-panel [data-confirm=ok]')");
    await enter('.confirm-panel [data-confirm=ok]');
    await wait("!!document.querySelector('.look-made .reverted')");
    ok(await ev("!document.querySelector('.look-made .reverted .ts-file-action, .look-made .reverted button.ts-undo, .look-made .reverted .ts-diff')"), 'H a reverted creation has no stale actions');
    await enter('.look-made button.ts-undo');
    await wait("!!document.querySelector('.confirm-panel [data-confirm=ok]')");
    const turnSeq = await ev('window.state.currentSession.messages.find(m => m.turnSummary).turnSummary.turnSeq');
    const undone = await fx.request('POST', '/api/checkpoints/rollback', { sessionId: ids.pair, turnSeq });
    ok(undone.json.ok && undone.json.reverted?.length === 1 && files.slice(0, 2).every(file => !fs.existsSync(path.join(work, 'pair', file))), 'H the second window undid the remaining file');
    await enter('.confirm-panel [data-confirm=ok]');
    await wait("document.querySelectorAll('.look-made .reverted').length === 2");
    ok(await ev("!document.querySelector('.look-made .ts-file-action, .look-made button.ts-undo, .look-made .ts-diff')"), 'H stale confirmation reloads the saved file state');
    await visit('rows');
    await enter('#messages .look-changes summary');
    await enter('#messages .look-changes button.ts-undo');
    await wait("!!document.querySelector('.confirm-panel [data-confirm=ok]')");
    await enter('.confirm-panel [data-confirm=ok]');
    await wait("!!document.querySelector('.look-changes .reverted')");
    ok(await ev("document.querySelector('.look-first-diff').getAttribute('aria-label') === document.querySelector('.look-changes .ts-diff').getAttribute('aria-label')"), 'H the comparison follows the available change');
    ok(await ev("document.querySelector('.look-changes strong').textContent") === en['look.answer.changed.one'], 'H the count follows the remaining file');
    await ev(`(() => {
      const open = window.open;
      try { window.open = () => null; document.querySelector('.look-first-diff').click(); }
      finally { window.open = open; }
      return true;
    })()`);
    await wait("!!document.querySelector('.ts-diff-preview [data-checkpoint-restore=review]')");
    await enter('.ts-diff-preview [data-checkpoint-restore=review]');
    await enter('.ts-diff-preview [data-checkpoint-restore=confirm]');
    await wait("document.querySelectorAll('.look-changes .reverted').length === 2");
    ok(await ev("document.querySelector('.look-first-diff').hidden && !document.querySelector('.look-changes button.ts-undo, .look-changes button.ts-diff')"),
      'H reviewed restore retires the last comparison and its undo action');
    await enter('#messages button.ts-undo-all');
    await wait("!!document.querySelector('.confirm-panel [data-confirm=ok]')");
    await enter('.confirm-panel [data-confirm=ok]');
    await wait("document.querySelectorAll('.look-files .reverted').length === 5");
    ok(await ev("document.querySelector('.look-first-diff').hidden && !document.querySelector('.look-files button.ts-undo, .look-files .ts-diff')"), 'H no comparison or undo remains after undoing everything');

    await fx.resize(375, 812);
    await visit('live');
    ok(await ev("!document.querySelector('#messages .look-progress, #messages .look-files')"), 'I an empty thread has no stale results');
    await ev("document.getElementById('promptInput').focus(), true");
    await fx.cdp.send('Input.insertText', { text: 'make-live' }); await fx.enter();
    await wait("!!document.querySelector('#messages .turn-activity:not(.hidden) .ta-parts[data-elapsed]')");
    await wait("!!document.querySelector('#messages .live-turn .tool-card')");
    await visit('pair');
    ok(await ev("!document.querySelector('#messages .turn-activity') && !!document.querySelector('#messages .look-files')"), 'I the running line belongs to its own thread');
    await visit('live');
    await wait("!!document.querySelector('#messages .live-turn .look-running')");
    ok(await ev("document.querySelectorAll('#turnActivityBar').length === 1 && document.querySelectorAll('#messages .tool-card').length === 1"), 'I one clock and one step after replay');
    finishLive();
    await wait("!window.state.streaming && !!document.querySelector('#messages .look-lead')");
    ok(await ev("document.querySelectorAll('#messages .look-progress').length === 1 && !document.querySelector('#messages .turn-activity') && !!document.querySelector('.look-made .look-ext')"), 'I the clock gives way to the finished steps');
    await enter('#messages .look-progress button');
    ok(await ev(`(() => {
      const detail = document.querySelector('#messages .tc-detail');
      detail.querySelector('.copy-code').focus();
      return !detail.querySelector('summary').checkVisibility() && !document.querySelector('#messages .tool-card > summary').checkVisibility() && document.activeElement.matches('.tc-detail .copy-code');
    })()`), 'I the only step is open at once, without a second heading');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.look-step[aria-expanded=false]') && !document.querySelector('#messages .tool-card[open]')"), 'I Escape shuts the step and focuses its row');
    await fx.escape();
    ok(await ev("document.activeElement.matches('.look-progress button[aria-expanded=false]')"), 'I Escape returns to the collapsed steps');
    const peer = fx.request('POST', '/api/chat/stream', { sessionId: ids.live, message: 'from-elsewhere', cwd: path.join(work, 'live') }, 60000);
    try {
      await wait("document.querySelector('#messages .assistant:last-child[data-turn-of]')?.textContent.includes('Checking the report.')");
      ok(await ev("document.querySelectorAll('#messages .turn-activity:not(.hidden), #messages [data-live] .look-progress').length === 1 && !document.querySelector('#messages button.ts-undo').getClientRects().length"), 'I a turn from a second client suspends undo');
    } finally { finishPeer(); await peer; }
    await wait("!window.state.streaming && !document.querySelector('#messages .live-turn') && document.querySelector('#messages button.ts-undo')?.getClientRects().length");
    ok(await ev("document.querySelectorAll('#messages .look-files').length === 1"), 'I following another client leaves one set of results');
    await ev("document.getElementById('promptInput').focus(), true");
    await fx.cdp.send('Input.insertText', { text: 'stop-mid-answer' }); await fx.enter();
    await wait("document.querySelector('#messages .live-turn')?.textContent.includes('The totals')");
    await ev("document.getElementById('talkStopBtn').click(), true");
    await wait("!window.state.streaming && !!document.querySelector('#messages .assistant[data-message-key] .turn-stopped')");
    finishStop();
    await visit('pair'); await visit('live');
    const stopped = '#messages .assistant:has(.turn-stopped)';
    await wait(`!!document.querySelector('${stopped} .look-progress')`);
    ok(await ev(`(() => {
      const row = document.querySelector('${stopped}');
      return row.textContent.includes('The totals') && row.querySelector('.turn-stopped-resume').checkVisibility()
        && row.querySelectorAll('.msg-actions').length === 1 && !row.querySelector('.look-lead, [data-mark="done"], .turn-activity');
    })()`), 'I the interrupted answer stays readable after reopening and still offers Resume');
    ok(fx.exceptions.length === 0, 'J no page errors ' + fx.exceptions.slice(0, 3).join(' '));
  } catch (error) { t.fail(error.stack || String(error)); }
  finally { finishLive(); finishPeer(); finishStop(); if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
