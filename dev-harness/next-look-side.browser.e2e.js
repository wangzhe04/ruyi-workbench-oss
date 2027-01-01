#!/usr/bin/env node
'use strict';
require('./lib/self-isolate-home.js');
const { createRunner } = require('./lib/harness');
const { contrast } = require('./lib/css-colour');
const { en, openNextLookPage, zh } = require('./lib/next-look-page');
const t = createRunner('NEXT LOOK SIDE BROWSER');
const { ok } = t;

// A turn with two new files and one edit. Exercise the real preview and comparison renderers with fixed responses.
function sample() {
  const talk = window.state.currentSession, path = name => talk.cwd + '/' + name;
  const filesChanged = ['report.txt', 'sheet.xlsx', 'details.txt'].map((name, i) =>
    ({ path: path(name), op: i === 2 ? 'modify' : 'create', entrySeq: i, revertible: i !== 0 }));
  const toolCalls = ['file_read', 'file_write'].map((name, i) => ({ id: String(i), name, input: { path: filesChanged[i].path } }));
  talk.messages.push({ role: 'assistant', toolCalls, usage: { durationMs: 130000, costUsd: 0.04 },
    turnSummary: { turnSeq: 2, filesChanged, artifacts: [filesChanged[0]] } });
  const entries = filesChanged.slice(1).map(file => ({ ...file, turnSeq: 2, currentBytes: 12 }));
  entries.unshift({ ...entries[1], entrySeq: 0 });
  const original = window.fetch;
  window.fetch = (input, init) => {
    const url = new URL(input.url || input, location.href);
    const reply = data => Promise.resolve(Response.json({ ok: true, ...data }));
    if (url.pathname === '/api/sessions/' + encodeURIComponent(talk.id) && url.searchParams.get('view') === 'transcript') return reply({ session: talk });
    const journal = talk.messages.at(-1)?.checkpoints || entries;
    if (url.pathname === '/api/checkpoints') return reply({ entries: journal });
    if (url.pathname === '/api/checkpoints/diff') return reply({ isText: true, path: journal[0]?.path,
      before: url.searchParams.get('entrySeq') === '0' && !url.searchParams.has('review') ? 'before' : 'intermediate', after: 'after' });
    if (url.pathname === '/api/file/preview' && url.searchParams.has('playback')) {
      if (url.searchParams.has('version')) return reply({ version: 'two' });
      if (talk.messages.at(-1).turnSummary.turnSeq === 5) return Promise.resolve(new Response(null, { status: 413 }));
      // One second of silence, 8-bit mono at 8 kHz.
      const wav = new Uint8Array(8044).fill(128, 44);
      wav.set(new TextEncoder().encode('RIFF')); wav.set(new TextEncoder().encode('WAVEfmt '), 8);
      wav.set(new TextEncoder().encode('data'), 36);
      const view = new DataView(wav.buffer);
      for (const [at, value] of [[4, 8036], [16, 16], [24, 8000], [28, 8000], [40, 8000]]) view.setUint32(at, value, true);
      for (const [at, value] of [[20, 1], [22, 1], [32, 1], [34, 8]]) view.setUint16(at, value, true);
      return Promise.resolve(new Response(wav, { headers: { 'content-type': 'audio/wav', 'x-file-version': 'one' } }));
    }
    if (url.pathname === '/api/file/preview') return reply({ kind: 'text', content: 'Page A\fPage B' });
    if (url.pathname === '/api/file/office') {
      if (url.searchParams.get('path')?.endsWith('.docx')) return reply({ kind: 'office', blocks: [
        { type: 'heading', level: 1, text: 'Quarterly sales' }, { type: 'paragraph', text: 'Sales figures' },
        { type: 'table', rows: [['Region', 'Amount'], ['East', '128']] },
      ] });
      const rows = Array.from({ length: 101 }, (_, r) => Array.from({ length: 15 }, (_, c) => 'Row ' + r + ' cell ' + c));
      return reply({ kind: 'office', blocks: [{ type: 'sheet', name: 'Sheet', rows, omittedRows: 35 }] });
    }
    return original(input, init);
  };
  return true;
}

function geometry() {
  const box = selector => document.querySelector(selector).getBoundingClientRect();
  const pane = box('#toolPane'), bar = box('#lookSides'), talk = box('.chat-pane .composer-box');
  const labels = [...document.querySelectorAll('#lookSides button, .tool-pane > .tool-tabs button, .look-book button, .look-facts button')]
    .filter(node => node.checkVisibility({ visibilityProperty: true }));
  const wrong = labels.filter(node => {
    const r = node.getBoundingClientRect();
    return r.height < 32 || r.left < pane.left - 1 || r.right > pane.right + 1 || !(node.getAttribute('aria-label') || node.innerText.trim());
  }).map(node => node.className);
  const colours = [...labels, ...document.querySelectorAll('.look-sum > *, .look-index h3, .look-page-no')]
    .filter(node => node.getClientRects().length).map(node => {
      let ground = node;
      while (ground.parentElement && getComputedStyle(ground).backgroundColor === 'rgba(0, 0, 0, 0)') ground = ground.parentElement;
      return [getComputedStyle(node).color, getComputedStyle(ground).backgroundColor];
    });
  const header = Math.abs(bar.left - pane.left) <= 1 && bar.width === pane.width && bar.height === 48 &&
    document.elementFromPoint(bar.right - 2, bar.top + 2)?.id === 'lookSides' &&
    getComputedStyle(document.getElementById('lookSides')).backgroundColor === getComputedStyle(document.getElementById('toolPane')).backgroundColor;
  const clear = innerWidth >= 1120 ? pane.left >= talk.right + 23 && pane.width >= 268
    : innerWidth > 760 ? pane.bottom <= talk.top && Math.abs(pane.width - Math.max(360, box('.chat-pane').width / 2)) <= 1 && Boolean(document.elementFromPoint(pane.left - 24, pane.top + 240)?.closest('.chat-pane')) : pane.left === 0 && pane.bottom === innerHeight;
  return { header, clear, wrong, colours, width: pane.width, gap: pane.left - talk.right };
}

function scrollSheet() {
  const preview = document.getElementById('lookPreview');
  if (!preview?.querySelector('.fp-office table')) return { rendered: false };
  const wrap = preview.querySelector('.fp-body-wrap'), note = preview.querySelector('.fp-office-note');
  wrap.scrollLeft = 10000;
  wrap.scrollTop = wrap.scrollHeight;
  const r = wrap.getBoundingClientRect();
  const pinned = ['tr:last-child td', 'table ~ .muted', 'table ~ button'].every(selector => {
    const item = wrap.querySelector(selector)?.getBoundingClientRect();
    return item && Math.abs(item.left - r.left) <= 2 && item.right <= r.right + 1;
  });
  return { pinned, left: wrap.scrollLeft, width: note.offsetWidth, height: note.offsetHeight, rendered: true };
}

(async () => {
  let fx;
  try {
    const page = await openNextLookPage({ ok, prefix: 'ruyi-next-look-side-', config: { newLook: true } });
    fx = page.fx;
    const read = fn => fx.evaluate('(' + fn.toString() + ')()');
    const enter = async selector => {
      await fx.evaluate('document.querySelector(' + JSON.stringify(selector) + ').focus(),true');
      await fx.enter();
    };
    const wait = condition => fx.waitForEval(condition, 100);
    const position = () => read(() => ['#threadNameBtn', '#messages .message', '.chat-pane .composer-box', '#promptInput'].map(selector => {
      const r = document.querySelector(selector).getBoundingClientRect();
      return [r.left, r.top, r.width, r.height].join();
    }).join('|'));
    await fx.setLens('classic');
    await page.press('独自一条');
    await wait("document.querySelector('#messages .message') && window.state.currentSession?.id === '" + page.ids['独自一条'] + "'");
    await read(sample);
    for (const [language, words] of [['zh-CN', zh], ['en-US', en]]) {
      await fx.evaluate("import('/js/i18n.js').then(m => m.setLocale('" + language + "')).then(() => true)");
      for (const theme of ['light', 'dark']) {
        await fx.evaluate("document.documentElement.dataset.theme = '" + theme + "'");
        for (const width of [1440, 1280, 1180, 1120, 900, 375]) {
          await fx.resize(width, width === 375 ? 812 : 900);
          const id = [language, theme, width].join(' ');
          const before = await position();
          await enter('#lookResultBtn');
          const pages = await wait("document.querySelectorAll('.look-page').length === 2");
          const index = await read(() => ({
            labels: [...document.querySelectorAll('.look-index h3')].map(node => node.textContent),
            rows: document.querySelectorAll('.look-file').length,
            active: document.querySelector('.look-file[aria-current]')?.getAttribute('aria-label'),
            undo: Boolean(document.querySelector('[data-action="changes.revert"]')),
            name: document.getElementById('toolPane').getAttribute('aria-labelledby'),
          }));
          ok(pages && index.labels.join() === [words['look.side.made'], words['look.side.edited']].join() && index.rows === 3 &&
            index.active?.endsWith('report.txt') && !index.undo && index.name === 'lookResultBtn', id + ' groups, page breaks and no speculative undo');
          const results = await read(geometry);
          const during = await position();
          if (theme === 'light' && language === 'zh-CN' && width === 1440) {
            await enter('[data-action="look.side.large"]');
            ok(await wait("document.activeElement.closest('.look-enlarged') && document.querySelector('.look-enlarged #lookPreview') !== null"), 'The same preview is enlarged');
            await fx.escape();
            ok(await wait("document.activeElement.dataset.action === 'look.side.large' && !!document.querySelector('.look-desk #lookPreview')"), 'Escape returns to Enlarge');
            await enter('.look-side-more');
            ok(await wait("document.querySelectorAll('.look-links button').length === 3"), 'Refresh, artifacts and change history are reachable');
            await fx.escape();
            ok(await wait("document.activeElement.matches('.look-side-more')"), 'Escape closes only the menu');
            await enter('.look-file:last-child');
            ok(await wait("document.querySelector('.cdiff-line.del') && document.querySelector('.cdiff-line.add') && !!document.querySelector('.look-legend')"), 'Inline comparison of saved changes');
            ok(await read(() => document.querySelector('#lookPreview .cdiff-line.del').textContent.includes('before')),
              'The preview compares the file with its contents before both edits');
            ok(await read(() => document.querySelector('.look-file[aria-current] .look-delta')?.textContent === document.querySelector('.cdiff-delta').textContent),
              'The selected file reports the line counts from its comparison');
            await enter('[data-action="changes.revert"]');
            ok(await wait("!!document.querySelector('.modal-backdrop .confirm-foot')"), 'Undo asks first');
            await fx.escape();
            ok(await wait("document.activeElement.dataset.action === 'changes.revert'"), 'Cancelling returns to Undo');
          }
          if (width === 375 || width === 1440) {
            await enter('.look-file[title$="sheet.xlsx"]');
            await wait("document.querySelector('#lookPreview[aria-busy=false]') !== null");
            const sheet = await read(scrollSheet);
            ok(sheet.rendered && sheet.pinned && sheet.left > 100 && sheet.width >= 240 && sheet.height > 0,
              id + ' wide sheet controls, first column and note ' + JSON.stringify(sheet));
          }
          await enter('.look-file[title$="report.txt"]');
          await enter('#lookProcessBtn');
          const process = await read(geometry);
          const facts = await read(() => ({
            count: document.querySelectorAll('.look-steps li').length,
            text: document.querySelector('.look-overview').innerText,
            links: [...document.querySelectorAll('.look-facts button')].map(node => node.dataset.page),
            tabs: [...document.querySelectorAll('.tool-pane > .tool-tabs button')].filter(node => node.getClientRects().length).map(node => (node.dataset.tab || 'steps') + (node.getAttribute('aria-selected') === 'true' ? '*' : '')),
          }));
          ok(facts.count === 2 && facts.text.includes(words['tools.verb.file_read']) && !facts.text.includes('$') &&
            facts.links.join() === 'agent-runs' && facts.tabs.join() === 'steps*,files,audit,usage,memory', id + ' steps without a cost, and all detail pages ' + JSON.stringify(facts));
          for (const [name, view] of [['Results', results], ['Details', process]]) {
            const min = Math.min(...view.colours.map(([fg, bg]) => contrast(fg, bg, {}, bg)));
            ok(view.clear && view.header && !view.wrong.length && min >= 4.5, id + ' ' + name + ' positions, opaque header, names, sizes and contrast ' +
              JSON.stringify({ ...view, colours: min.toFixed(2) }));
          }
          if (width === 1440) {
            const covered = await read(() => {
              const pane = document.getElementById('toolPane'), bar = document.getElementById('lookSides');
              const list = pane.querySelector('.look-steps'), row = list.firstElementChild;
              const rows = Array.from({ length: 40 }, () => row.cloneNode(true));
              list.append(...rows); pane.scrollTop = 300;
              const r = bar.getBoundingClientRect(), top = document.elementFromPoint(r.left + 60, r.top + 44);
              const solid = pane.scrollTop > 100 && bar.contains(top) && getComputedStyle(bar).backgroundColor === getComputedStyle(pane).backgroundColor;
              rows.forEach(node => node.remove()); pane.scrollTop = 0;
              return solid;
            });
            ok(covered, id + ' scrolled content cannot show or receive clicks through the top 48 pixels');
            await read(() => { document.querySelector('.look-steps-tab').focus(); return true; });
            await fx.key('ArrowRight', { keyCode: 39 });
            ok(await wait("document.activeElement.matches('[data-tab=files][aria-selected=true]') && document.getElementById('tab-files').getClientRects().length > 0 && !document.querySelector('.look-steps').getClientRects().length"), 'The arrow opens the file tree beside the steps');
            await fx.key('End', { keyCode: 35 });
            ok(await wait("document.activeElement.matches('[data-tab=memory][aria-selected=true]') && document.querySelectorAll('.tool-pane > .tool-tabs [aria-selected=true]').length === 1"), 'End opens the last page');
            await fx.key('Home', { keyCode: 36 });
            ok(await wait("document.activeElement.matches('.look-steps-tab[aria-selected=true]') && document.querySelector('.look-steps').getClientRects().length > 0 && !document.querySelector('.tool-section.active').getClientRects().length"), 'Home returns to the steps');
            await enter('.look-facts [data-page="agent-runs"]');
            ok(await wait("document.activeElement.matches('[data-tab=agent-runs][aria-selected=true]') && document.getElementById('tab-agent-runs').getClientRects().length > 0"), 'The workflows open with a tab of their own');
            await enter('.look-steps-tab');
            ok(await read(() => !document.querySelector('[data-tab=agent-runs]').getClientRects().length && !document.querySelector('.look-back').getClientRects().length), 'and it goes with them');
          }
          await fx.escape();
          const returned = await wait("document.getElementById('lookShutBtn').hidden && document.activeElement.id === '" + (width === 375 ? 'threadNameBtn' : 'lookProcessBtn') + "'");
          ok(returned && before === await position() && (width < 1120 || during === before), id + ' close, focus and unchanged conversation');
        }
      }
    }
    // English on a phone. One long list, one preview and a keyboard trip to its last file and back.
    await read(() => {
      const talk = window.state.currentSession;
      const filesChanged = Array.from({ length: 100 }, (_, i) => ({
        path: talk.cwd + '/' + 'Quarterly sales report '.repeat(7) + i + '.txt', op: 'modify',
      }));
      filesChanged[0] = { path: talk.cwd + '/report.docx', op: 'modify' };
      talk.messages.push({ role: 'assistant', turnSummary: { turnSeq: 3, filesChanged },
        segments: [{ type: 'subagent', status: 'done' }], toolCalls: filesChanged.map(file => ({ name: 'file_read', input: { path: file.path } })) });
      return true;
    });
    await enter('#lookResultBtn');
    ok(await wait("document.querySelectorAll('.look-file').length === 103"), 'All rows are reachable');
    const lastFile = '.look-file[title$=" 99.txt"]';
    await enter(lastFile);
    const visible = () => read(() => {
      const list = document.querySelector('.look-index'), active = list.querySelector('[aria-current]'), cut = active.querySelector('.look-cut');
      const row = active.getBoundingClientRect(), box = list.getBoundingClientRect();
      return row.top >= box.top - 1 && row.bottom <= box.bottom + 1 && cut.textContent.includes('…') && cut.textContent.endsWith('99.txt') &&
        cut.scrollWidth <= cut.clientWidth && active.getAttribute('aria-label') === active.title &&
        document.querySelectorAll('#lookPreview').length === 1 && document.querySelector('.look-actions').getBoundingClientRect().bottom <= innerHeight;
    });
    ok(await visible(), 'The selection fits with its ending and a full accessible name');
    await enter('#lookProcessBtn');
    ok(await read(() => {
      const steps = document.querySelector('.look-steps'), pane = document.getElementById('toolPane');
      return steps.children.length === 100 && pane.scrollWidth <= pane.clientWidth &&
        document.querySelector('.look-facts button').textContent.includes('Helpers');
    }), 'Three-digit steps and helper status fit without horizontal scrolling');
    await enter('#lookResultBtn');
    await wait("document.querySelector('.look-file[aria-current]')?.title.endsWith(' 99.txt')");
    ok(await visible(), 'Returning to Results brings the selected file back into view');
    await enter('.look-file[title$="report.docx"]');
    ok(await wait("!!document.querySelector('.look-preview.is-document .fp-office table')"), 'Word text and a table share a single preview');
    ok(await read(() => {
      const heading = document.querySelector('.look-preview .fp-office h1'), text = heading.nextElementSibling;
      return parseFloat(getComputedStyle(heading).fontSize) > parseFloat(getComputedStyle(text).fontSize) &&
        heading.getBoundingClientRect().right <= innerWidth && text.scrollWidth <= text.clientWidth;
    }), 'Document title and body fit the phone width');
    await fx.escape();
    await fx.resize(1440, 900);
    await enter('#lookResultBtn');
    await enter('#rightResizeHandle'); await enter('#rightResizeHandle');
    ok(await wait("!!document.querySelector('.app-shell.tools-fullscreen')"), 'The keyboard can enlarge the panel');
    await fx.resize(900, 760);
    await wait("document.getElementById('lookShutBtn').hidden");
    await enter('#lookResultBtn');
    ok(await read(() => {
      const pane = document.getElementById('toolPane').getBoundingClientRect();
      return !document.querySelector('.tools-fullscreen') && pane.right <= innerWidth &&
        Math.abs(pane.width - Math.max(360, document.querySelector('.chat-pane').getBoundingClientRect().width / 2)) <= 1;
    }), 'A desktop fullscreen panel becomes a drawer within the narrow window');
    await read(() => {
      const talk = window.state.currentSession, path = talk.cwd + '/report.txt';
      const edit = { path, turnSeq: 4, entrySeq: 0, op: 'modify', currentBytes: null };
      const gone = { ...edit, op: 'delete', entrySeq: 1 };
      talk.messages.push({ role: 'assistant', checkpoints: [edit, gone], turnSummary: { turnSeq: 4, cwd: talk.cwd,
        filesChanged: [{ path: 'report.txt', op: 'delete', revertible: false }, gone, { path: talk.cwd + '/clip.wav', op: 'create' }] } });
      document.dispatchEvent(new CustomEvent('ruyi:side-refresh'));
      return true;
    });
    await wait("!!document.querySelector('.look-file[title$=\"clip.wav\"]')");
    await enter('.look-file[title$="report.txt"]');
    await wait("document.querySelector('[data-action=\"changes.revert\"]')?.disabled === false");
    await enter('[data-action="changes.revert"]');
    ok(await wait("document.querySelector('.confirm-body')?.textContent.includes('start of turn 4')"),
      'Undo of an edit and deletion describes the start of the turn');
    await fx.escape();
    await read(() => {
      const msg = window.state.currentSession.messages.at(-1);
      msg.turnSummary.filesChanged[1].reverted = true;
      msg.checkpoints = [];
      document.dispatchEvent(new CustomEvent('ruyi:side-refresh'));
      return true;
    });
    ok(await wait("document.querySelector('.look-file[aria-current]')?.textContent === 'report.txt' && !!document.querySelector('[data-action=\"file.open\"]') && !!document.querySelector('[data-action=\"look.side.reveal\"]')"),
      'The restored result is available again under its earlier name');
    await enter('.look-file[title$="clip.wav"]');
    await wait("document.querySelector('#lookPreview audio')?.readyState >= 1");
    await read(() => {
      const player = document.querySelector('#lookPreview audio'), talk = window.state.currentSession;
      player.dataset.original = 'yes'; player.currentTime = 0.5;
      talk.messages.push({ role: 'assistant', turnSummary: { turnSeq: 5, filesChanged: [{ path: talk.cwd + '/clip.wav', op: 'modify' }] } });
      document.dispatchEvent(new CustomEvent('ruyi:side-refresh', { detail: { quiet: true } }));
      return true;
    });
    await wait("!!document.querySelector('.reference-newer button')");
    await enter('.reference-newer button');
    ok(await wait("document.querySelector('.reference-newer')?.textContent.includes(" + JSON.stringify(en['media.size']) + ") && document.querySelector('#lookPreview audio[data-original]')?.currentTime >= 0.49"),
      'A rejected replacement leaves the original audio at the selected position');
    await fx.escape();
    // A file that only the change history knows: the number on the word and the list are read the same way.
    await read(() => {
      const talk = window.state.currentSession, path = name => talk.cwd + '/' + name;
      talk.messages.length = 0;
      talk.messages.push({ role: 'assistant', turnSummary: { turnSeq: 9, filesChanged: [{ path: path('report.md'), op: 'modify', entrySeq: 0 }] },
        checkpoints: ['report.md', 'sales.csv'].map((name, i) => ({ path: path(name), op: 'modify', entrySeq: i, turnSeq: 9 - i, currentBytes: 12 })) });
      talk.todos = [{ id: '1', text: '完成数字', status: 'done' }, { id: '2', text: '核对数字', status: 'done' }];
      document.dispatchEvent(new CustomEvent('ruyi:side-refresh', {}));
      return true;
    });
    ok(await wait("document.getElementById('lookResultBtn').textContent === " + JSON.stringify(en['look.side.results'].replace('{{n}}', '2'))),
      'While the list is shut the number counts what the list will hold');
    await enter('#lookResultBtn');
    ok(await wait("document.querySelectorAll('.look-file').length === 2 && document.getElementById('lookResultBtn').textContent === " + JSON.stringify(en['look.side.results'].replace('{{n}}', '2'))),
      'The list holds as many as the word says');
    await fx.escape();
    // All steps done and no turn running: the whole list stands under Process.
    await fx.evaluate("import('/js/i18n.js').then(m => m.setLocale('zh-CN')).then(() => true)");
    await enter('#lookProcessBtn');
    ok(await wait("document.querySelectorAll('.look-goals-fold:not([hidden]) li').length === 2 && document.querySelector('.look-goals-fold').textContent.includes('核对数字') && document.getElementById('toolPane').textContent.split('核对数字').length === 2"), 'The finished list is under Process, once');
    await fx.escape();
    ok(!fx.exceptions.length, 'No browser errors ' + fx.exceptions.slice(0, 3).join(' | '));
  } catch (error) { t.fail('fatal ' + (error.stack || error)); }
  finally { if (fx) await fx.close({ keepRoot: t.failures > 0 }); }
  t.done({ exit: true });
})();
