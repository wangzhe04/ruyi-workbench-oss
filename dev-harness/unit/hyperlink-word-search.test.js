'use strict';
const { test } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = file => fs.readFileSync(path.join(__dirname, '../../ruyi-workbench/app/src', file + '.js'), 'utf8');

test('explicit searches cover the whole request and later instructions without changing the displayed words', async () => {
  const run = 'e'.repeat(32), row = { run, thread: 'there', round: 2 }, a = { ref: 'rlink:' + run + ':0' };
  const session = { id: 'there', cwd: __dirname, messages: [
    { role: 'user', turnSeq: 2, content: 'Start ' + 'x'.repeat(1990) + ' Boundary Finish' },
    { role: 'user', turnSeq: 2, content: [{ text: 'Add SPARKLE' }] },
    { role: 'user', turnSeq: 1, content: 'unrelated' },
    { role: 'user', turnSeq: 2, content: 'imported', meta: { imported: true } },
    { role: 'user', turnSeq: 2, content: 'driver', source: 'mission-driver' },
    { role: 'user', turnSeq: 2, content: 'wakeup', meta: { origin: 'agent_wake' } },
    { role: 'assistant', turnSeq: 2, content: 'response', turnSummary: { works: [{ run }] } }
  ] };
  const { page, names } = vm.runInNewContext(['04jbf-hyperlink-findings','04jbm-page-sentences','04jbn-hyperlink-names','13bq-hyperlink-page'].map(source).join('\n') + '\n;({page:HyperLinkPage,names:HyperLinkNames})', {
    path, process: { platform: process.platform }, setTimeout, clearTimeout, SESSION_LOAD_OMIT_PROVIDER: true,
    RuyiHyperLinkModules: { ids: () => [] },
    RuyiHyperLink: { scopeStamp: () => '' }, safeSessionId: () => true, sessionPath: id => id,
    fsp: { stat: async () => ({ size: 1, mtimeMs: 1 }), realpath: async dir => dir },
    loadSession: async id => id === session.id ? session : { id, cwd: __dirname, messages: [] }, listSessions: async () => [session],
    readConfig: async () => ({}), nativeToolGate: () => 'allow', resolvePermissionMode: () => ''
  });
  for (const [id, receipt] of [['here', row], ['there', row], ['here', { run, operation: 'generate' }]]) {
    const lookup = async query => {
      const { ctx } = await page.standing(id, { action: 'library', query }, true);
      return (await names.called([{ row: receipt, a }], () => null, ctx.said))(receipt, a);
    };
    const usual = await lookup();
    assert.ok(usual.said.length <= 160);
    for (const [query, expected] of [['start boundary finish sparkle', true], ['SPARKLE', true], ['unrelated imported response driver wakeup', false]]) {
      const result = await lookup(query), text = names.findable(result, receipt, a).join(' ').toLowerCase();
      assert.equal(JSON.stringify(result), JSON.stringify(usual));
      for (const word of query.toLowerCase().split(' ')) assert.equal(text.includes(word), expected, word);
    }
  }
});

test('an explicit library search reaches words beyond 24 threads, including summary-only links', async () => {
  const cwd = __dirname, rows = Array.from({ length: 25 }, (_, i) => ({ thread: 'thread_' + i, round: 1, run: i.toString(16).padStart(32, '0') }));
  const sessions = new Map(rows.map(({ thread, run }) => [thread, { id: thread, cwd, messages: [
    { role: 'user', turnSeq: 1, content: 'word-' + thread },
    { role: 'assistant', turnSeq: 1, turnSummary: { works: [{ run }] } }
  ] }]));
  let elapsed = 0, cost = 0;
  const page = vm.runInNewContext(source('13bq-hyperlink-page') + '\nHyperLinkPage', {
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
