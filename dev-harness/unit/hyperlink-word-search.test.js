'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

test('an explicit library search reaches words beyond 24 threads, including summary-only links', async () => {
  const cwd = __dirname, rows = Array.from({ length: 25 }, (_, i) => ({ thread: 'thread_' + i, round: 1, run: i.toString(16).padStart(32, '0') }));
  const sessions = new Map(rows.map(({ thread, run }) => [thread, { id: thread, cwd, messages: [
    { role: 'user', turnSeq: 1, content: 'word-' + thread },
    { role: 'assistant', turnSeq: 1, turnSummary: { works: [{ run }] } }
  ] }]));
  let elapsed = 0, cost = 0;
  const page = vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src/13bq-hyperlink-page.js'), 'utf8') + '\nHyperLinkPage', {
    path, process: { platform: process.platform }, setTimeout, clearTimeout, SESSION_LOAD_OMIT_PROVIDER: true,
    RuyiHyperLink: { scopeStamp: () => '' }, safeSessionId: id => sessions.has(id), sessionPath: id => id,
    Date: { now: () => elapsed }, fsp: { stat: async () => { elapsed += cost; return { size: 1, mtimeMs: 1 }; }, realpath: async dir => dir },
    loadSession: async id => sessions.get(id) || { id, cwd, messages: [] }, listSessions: async () => [...sessions.values()],
    readConfig: async () => ({}), nativeToolGate: () => 'allow', resolvePermissionMode: () => ''
  });
  const query = 'word-thread_24', { ctx } = await page.standing('here', { action: 'library', query }, true);
  const hits = async items => [...(await ctx.said(items)).values()].filter(entry => entry.words === query).length;
  assert.deepEqual([await hits(rows), await hits([{ run: rows.at(-1).run, operation: 'generate' }])], [1, 1]);
  const ordinary = await page.standing('here', { action: 'library' }, true);
  assert.equal((await ordinary.ctx.said(rows)).size, 24);
  cost = 1000;
  await ctx.said(rows);
  assert.equal(elapsed, 2000, 'no more reads start after the lookup budget expires');
});
