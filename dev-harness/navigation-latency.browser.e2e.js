'use strict';
require('./lib/self-isolate-home');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startBrowserFixture } = require('./lib/browser-fixture');

function seed({ home, work }) {
  const sessions = path.join(home, 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  for (let i = 0; i < 200; i++) {
    const id = 'fixture-session-' + i;
    const at = new Date(Date.now() - i * 60000).toISOString();
    const row = { id, schemaVersion: 4, missionId: id, kind: 'quick_ask', title: 'Session ' + i, cwd: work, createdAt: at, updatedAt: at, storageVersion: 2,
      messages: [], providerHistory: [], messageCount: 0, providerHistoryCount: 0, turnSeq: 1 };
    fs.writeFileSync(path.join(sessions, id + '.json'), JSON.stringify(row));
    fs.writeFileSync(path.join(sessions, id + '.messages.ndjson'), '');
    fs.writeFileSync(path.join(sessions, id + '.provider.ndjson'), '');
  }
}

async function switchViews() {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const root = document.documentElement;
  const rows = [];
  for (const lens of ['classic', 'steward', 'classic', 'steward', 'classic']) {
    if (root.dataset.shellMode === lens) continue;
    const start = performance.now();
    document.querySelector('#lensSeg [data-lens="' + lens + '"]').click();
    const animated = Boolean(root.dataset.vt);
    while (root.dataset.shellMode !== lens && performance.now() - start < 5000) await frame();
    await frame();
    const visible = Math.round(performance.now() - start);
    while (root.dataset.vt && performance.now() - start < 5000) await frame();
    if (root.dataset.shellMode !== lens || root.dataset.vt) throw Error('view switch did not finish');
    rows.push({lens, visible, animated, settled: Math.round(performance.now() - start)});
  }
  return rows;
}

async function newThread(delay) {
  const oldId = localStorage.getItem('wcw.lastSession');
  const oldContent = document.querySelector('#messages').firstElementChild;
  const original = window.fetch;
  let listFinished = false;
  window.fetch = async (...args) => {
    const url = new URL(args[0].url || args[0], location.href);
    if (url.pathname === '/api/sessions' && (args[1]?.method || 'GET') === 'GET') {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      const res = await original(...args);
      listFinished = true;
      return res;
    }
    return original(...args);
  };
  try {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const start = performance.now();
    document.querySelector('#newSessionBtn').click();
    while (oldId === localStorage.getItem('wcw.lastSession') || document.querySelector('#messages').firstElementChild === oldContent || document.activeElement?.id !== 'promptInput') {
      if (performance.now() - start > 8000) throw Error('new thread never received focus');
      await frame();
    }
    const focusMs = Math.round(performance.now() - start);
    const focusBeforeList = !listFinished;
    while (!listFinished && performance.now() - start < 8000) await frame();
    return {focusMs, focusBeforeList, listFinished, settled: Math.round(performance.now() - start)};
  } finally { window.fetch = original; }
}

(async () => {
  const pkg = process.argv[2];
  const fx = await startBrowserFixture({ prefix: 'ruyi-navigation-latency-', beforeServe: seed,
    workbenchRoot: pkg || process.env.RUYI_TEST_WORKBENCH_ROOT, config: { newLook: false, uiMode: 'pro' } });
  try {
    assert.ok(await fx.setLens('classic'));
    assert.ok(await fx.waitForEval("document.querySelector('#sessionTitle')?.textContent.startsWith('Session ')", 500));
    const list = (await fx.request('GET', '/api/sessions')).json;
    assert.ok(list.sessions.length >= 200);
    const switches = await fx.evaluate('(' + switchViews + ')()');
    console.log('switch ' + JSON.stringify(switches));
    assert.ok(switches.length >= 4);
    if (!pkg) assert.ok(switches.every(row => !row.animated));
    const immediate = await fx.evaluate('(' + newThread + ')(0)');
    const slowList = await fx.evaluate('(' + newThread + ')(650)');
    console.log('new-thread ' + JSON.stringify({immediate, slowList}));
    assert.ok(slowList.listFinished);
    if (!pkg) assert.ok(slowList.focusBeforeList);
    console.log('NAVIGATION LATENCY BROWSER: ALL PASS');
  } finally { await fx.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
