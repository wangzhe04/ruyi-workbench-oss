'use strict';
// For new-look-first-day.browser.e2e.js and new-look-kept.browser.e2e.js: a folder as somebody has it on the morning of 4.0, and every picture that is painted while the page comes up.
// The settings of 3.5 are what the real 3.5.0 writes (unit/look-default.test.js). RUYI_SHOT_DIR: pictures.
const fs = require('node:fs'), path = require('node:path');
const { startBrowserFixture, sleep } = require('./browser-fixture');
const q = JSON.stringify;
const texts = lang => JSON.parse(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/public/locales', lang + '.json'), 'utf8')), zh = texts('zh-CN'), en = texts('en-US');
const KEYS = ['activeProvider', 'autoImportClaudeCodeMcp', 'defaultWorkspace', 'includeWorkbenchMcp', 'locale', 'permissionMode', 'providers', 'stewardPollMs', 'theme', 'useClaudeCode', 'workspaces'];
const of35 = look => ({ configSchema: 15, version: '3.5.0', configExplicitKeysV1: [...KEYS, ...(look === undefined ? [] : ['newLook'])].sort(), newLook: look, theme: 'light', useClaudeCode: false, subagentBudgetMigrated: true, searchBackendMigrated: true });

// What is painted, picture by picture, from the first one on. `other`: a piece that only the other look shows is in sight.
const WATCH = `try { localStorage.setItem('wcw.newLook', '0'); } catch {}
  window.__seen = []; const look = () => { const html = document.documentElement, seen = node => Boolean(node && node.getClientRects().length && getComputedStyle(node).visibility === 'visible');
    if (document.body) window.__seen.push([html.getAttribute('data-look') || 'old', innerWidth > 760 && seen(document.getElementById('appTopbar')) ? 'top line' : '', html.hasAttribute('data-stands') ? '' : ['#sidebar .rail-search, #sidebar input, #sidebar button', '.tool-pane', '.app-shell .thread-head', '#stewardHeader'].filter(one => [...document.querySelectorAll(one)].some(seen)).map(one => 'old places ' + one).join(),
        /\\[[a-z]+(\\.[A-Za-z]+)+\\]/.test(document.body.innerText) ? 'a bare key' : '', 'box at ' + Math.floor(([...document.querySelectorAll('.app-shell .composer-box, #stewardComposerInput')].find(seen)?.getBoundingClientRect().bottom || 0) / 8) * 8].join(' '));
    if (window.__seen.length < 4000) requestAnimationFrame(look); }; requestAnimationFrame(look);`;
const HOST = `window.chrome = window.chrome || {}; window.chrome.webview = { postMessage() {}, addEventListener() {}, removeEventListener() {} };`;

function createFirstDay(ok) {
  const dir = process.env.RUYI_SHOT_DIR, open = [];
  const start = async (name, config, more = {}) => { const fx = await startBrowserFixture({ ok, prefix: 'ruyi-look-day-', width: 1440, height: 900, config: { newLook: undefined, ...config }, ...more }); open.push(fx); fx.shot = async at => { if (!dir) return; fs.mkdirSync(dir, { recursive: true }); await sleep(300); fs.writeFileSync(path.join(dir, `${name}-${at}.png`), await fx.screenshot()); }; return fx; };
  const on = (fx, body) => fx.evaluate(`(() => { const $ = id => document.getElementById(id); ${body} })()`), until = (fx, expr, tries = 200) => fx.waitForEval(`(() => { const $ = id => document.getElementById(id); return (${expr}) || null; })()`, tries);
  const up = fx => until(fx, `window.state?.config?.newLook !== undefined && document.readyState === 'complete' && !document.querySelector('.is-opening')`, 400), config = async fx => (await fx.request('GET', '/api/status')).json.config;
  // On a busy computer the page before still stands there a while after the word to load it again, and looks as if it were ready.
  const anew = async (fx, how) => { await fx.evaluate('window.__before = true'); await fx.cdp.send('Page.reload', how); return await until(fx, '!window.__before', 400) && up(fx); };
  // The page comes up as from a slow disk, in both kinds of window. want: 'next' | 'old'.
  async function paints(fx, want, name) {
    for (const [host, lens] of [['browser', 'steward'], ['desktop', 'classic']]) {
      await fx.setLens(lens); await sleep(300);
      const ids = []; for (const source of host === 'desktop' ? [HOST, WATCH] : [WATCH]) ids.push((await fx.cdp.send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier);
      await fx.cdp.send('Network.enable'); await fx.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: 3000 * 1024, uploadThroughput: 3000 * 1024 });
      const stands = await anew(fx, { ignoreCache: true }); await sleep(400);
      const seen = await on(fx, 'return window.__seen'), kinds = [...new Set(seen)], first = await fx.evaluate(`performance.getEntriesByType('paint')[0]?.startTime > 0`);
      ok(stands && first && seen.length > 3 && seen.every(one => one.split(' ')[0] === want) && (want === 'old' || kinds.length === 1 && !/top line|old places|a bare key/.test(kinds[0])), `${name} ${host}, ${lens}: every picture from the first one on is in the ${want === 'old' ? 'old' : 'new'} look${want === 'old' ? '' : ', nothing stands in its old place and the box never moves'} (${seen.length}: ${q(kinds).slice(0, 300)})`);
      await fx.cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); for (const identifier of ids) await fx.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    }
  }
  const line = fx => on(fx, `const bar = $('lookNoteBar'); return bar.hidden || !bar.getClientRects().length ? '' : [...bar.children].map(one => one.textContent).join('|')`), says = words => ['look.note', 'look.note.back', 'look.note.place'].map(key => words[key]).join('|') + '|×';
  const press = (fx, n) => on(fx, `$('lookNoteBar').querySelectorAll('button')[${n}].click(); return 1`), reload = async fx => { await anew(fx, {}); await sleep(400); };
  return { start, open, on, until, up, config, paints, line, says, press, reload };
}
module.exports = { createFirstDay, en, of35, q, zh };
