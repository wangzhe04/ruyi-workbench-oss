'use strict';
// The activity record: desktop steps and workbench entries in one true order, and a chosen source that is really asked
// for. The storage page: the days somebody types are the ones "Clean now" works with. Server rules run in the real
// server.js, the page module in a small page (lib/page-dom.js).
process.env.TZ = 'Asia/Shanghai';   // the desktop component writes local time without a zone; in UTC nothing would show
require('../lib/self-isolate-home.js');
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const server = loadServerInternals(['desktopAuditEntriesFromResult', 'collectAudit', 'normalizeStoragePolicy'], { withEval: true });
const { openPage } = require('../lib/page-dom');

const desktop = times => ({ ok: true, records: times.map(ts => ({ ts, tool: 'click', ok: true, args: '{}' })) });
const workbench = times => times.map(ts => ({ ts, source: 'workbench', type: 'turn_end', summary: '', detail: {} }));
async function record(source, options = {}) {
  globalThis.auditCase = source;
  server.__eval('readDesktopAudit = async () => ({ entries: desktopAuditEntriesFromResult(globalThis.auditCase.desktop), available: true }); readWorkbenchAudit = async () => [...globalThis.auditCase.workbench];');
  return (await server.collectAudit({}, { limit: 200, ...options })).entries;
}
test('desktop steps of the morning stand below what the workbench did at noon', async () => {
  assert.equal(new Date('2026-12-24T08:00:00').toISOString(), '2026-12-24T00:00:00.000Z', 'the time zone of this test');
  const rows = await record({ desktop: desktop(['2026-12-24T08:00:00', '2026-12-24T14:30:00']), workbench: workbench(['2026-12-24T05:00:00.000Z']) });
  assert.deepEqual(rows.map(row => [row.source, row.ts]), [
    ['desktop', '2026-12-24T06:30:00.000Z'], ['workbench', '2026-12-24T05:00:00.000Z'], ['desktop', '2026-12-24T00:00:00.000Z']]);
});
test('200 desktop steps of the morning do not push out the newer workbench entries', async () => {
  const rows = await record({ desktop: desktop(Array(200).fill('2026-12-24T08:00:00')), workbench: workbench(Array(5).fill('2026-12-24T05:00:00.000Z')) });
  assert.deepEqual([rows.length, rows.filter(row => row.source === 'workbench').length], [200, 5]);
});
test('a time with a zone, a line that has none and an unreadable one are kept as they are meant', () => {
  const rows = server.desktopAuditEntriesFromResult({ records: [{ ts: '2026-12-24T08:00:00+01:00' }, { raw: 'x' }, { ts: 'yesterday' }] });
  assert.deepEqual(rows.map(row => row.ts), ['2026-12-24T07:00:00.000Z', '', 'yesterday']);
});

const page = openPage(), node = id => page.document.getElementById(id);
const boxes = { logsKeepDays: 'storagePolicyLogsDays', agentRunEventsCompressDays: 'storagePolicyCompressDays', webcacheMaxEntries: 'storagePolicyWebcacheMax', engineTranscriptDays: 'storagePolicyTranscriptDays' };
let domain, t, entries, held, policy, cleaned, failSave, recordOf = () => ({ ok: true, entries: [], threads: {}, older: '', keepDays: 30 });
const opened = [];
before(async () => {
  page.fromIndex();
  const i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  t = i18n.t;
  domain = (await page.load('operations-observability.js')).createOperationsObservabilityDomain({ openSession: id => opened.push(id) });
  domain.bindOperationsObservability();
});
beforeEach(() => {
  page.calls.length = 0;
  held = null;
  failSave = false;
  cleaned = [];
  policy = server.normalizeStoragePolicy({});
  page.api = async (url, { body }) => {
    if (url.startsWith('/api/audit')) {
      const asked = new URL(url, 'http://x').searchParams, source = asked.get('source');
      if (held) await held;
      if (asked.get('view') === 'record') return recordOf(asked.get('before') || '');
      return { ok: true, sources: { workbench: true, desktop: true }, entries: entries.filter(row => !source || row.source === source).slice(0, 200) };
    }
    if (url === '/api/storage/policy') { if (failSave) return Response.json({ ok: false, error: 'disk full' }, { status: 500 }); policy = server.normalizeStoragePolicy({ ...policy, ...body }); return { ok: true, policy }; }
    if (url === '/api/storage/clean') { cleaned.push(policy.logsKeepDays); return { ok: true, actions: [{}], freedBytes: 5 }; }
    if (url === '/api/storage/summary') return { ok: true, totalBytes: 1, stores: {}, policy };
    return { ok: true };
  };
});

const shown = () => node('auditList').querySelectorAll('.audit-type').map(row => row.textContent);
test('choosing a source asks for that source, so its records are found behind 200 others', async () => {
  entries = [...Array(200).fill({ source: 'workbench', type: 'turn_end', ts: '2026-12-24T05:00:00.000Z' }), { source: 'desktop', type: 'click', ts: '2026-12-23T05:00:00.000Z' }];
  domain.openAuditTab(true);
  page.choose(node('auditSourceFilter'), 'workbench');
  await page.wait(20);
  assert.equal(shown().length, 200);
  page.choose(node('auditSourceFilter'), 'desktop');
  await page.wait(20);
  assert.deepEqual(shown(), ['click']);
  assert.equal(node('auditTypeFilter').hidden, false);
  // Chosen while an answer is still on the way: the answer for the other source is not taken for this one.
  let arrive;
  held = new Promise(resolve => { arrive = resolve; });
  node('auditRefreshBtn').click();
  page.choose(node('auditSourceFilter'), 'workbench');
  arrive();
  await page.wait(30);
  assert.equal(shown().length, 200);
  page.choose(node('auditSourceFilter'), 'record');
  await page.wait(20);
});

test('what was done: who, what and in which thread, with a way into the thread and a way back in time', async () => {
  const act = (ts, more) => ({ ts, what: 'turn', by: 'you', how: 'done', ...more });
  const days = { '': { older: '2026-12-23', entries: [act('2026-12-24T05:00:00Z', { sessionId: 's1', command: 2 }), act('2026-12-23T05:00:00Z', { what: 'thread_mode', mode: 'plan', by: 'steward', sessionId: 'gone' })] },
    '2026-12-23': { older: '', entries: [act('2026-12-20T05:00:00Z', { what: 'connector', did: 'added', name: '<b>notes</b>', by: 'ruyi' })] } };
  recordOf = before => ({ ok: true, threads: { s1: 'Invoices' }, keepDays: 30, ...days[before] });
  node('auditRefreshBtn').click(); await page.wait(20);
  const list = node('auditList'), rows = () => list.querySelectorAll('.act-row').map(row => row.querySelectorAll('.act-who, .act-thread, .act-what').map(part => part.textContent).join(' | '));
  assert.deepEqual(rows(), ['你 | Invoices | 开始了一轮，已经做完。用到：命令 2 次。', '管家 | 已删除的线程 | 把这条线程的权限改成“只做计划”。']);
  assert.deepEqual([node('auditIntro').hidden, node('auditTypeFilter').hidden, node('auditOlderBtn').hidden], [false, true, false]);
  assert.match(node('auditIntroText').textContent, /从 3\.4 版开始，每条至少保留 30 天/);
  list.querySelectorAll('button')[0].click();
  assert.deepEqual([opened, list.querySelectorAll('button').length], [['s1'], 1], 'a deleted thread is no way in');
  // Further back; and when the newest are read again after a turn, what was fetched before stays, and so do the rows.
  node('auditOlderBtn').click(); await page.wait(20);
  assert.deepEqual([rows().length, rows()[2], node('auditOlderBtn').hidden], [3, '如意自己 | 加了连接器“<b>notes</b>”。', true]);
  const kept = list.querySelectorAll('.act-row')[2];
  days[''].entries.unshift(act('2026-12-24T06:00:00Z', { sessionId: 's1' }));
  domain.openAuditTab(true); await page.wait(20);
  assert.deepEqual([rows().length, rows()[0], list.querySelectorAll('.act-row')[3] === kept, node('auditOlderBtn').hidden], [4, '你 | Invoices | 开始了一轮，已经做完。只是查看和回答。', true, true]);
  // Nothing there says so, and says that there may be more behind it.
  days[''] = { older: '2026-12-10', entries: [] };
  node('auditRefreshBtn').click(); await page.wait(20);
  assert.deepEqual([list.textContent, node('auditOlderBtn').hidden], ['这几天没有记录。', false]);
  days[''] = { older: '', entries: [] };
  node('auditRefreshBtn').click(); await page.wait(20);
  assert.match(list.textContent, /从 3\.4 版开始/);
});

const form = () => Object.values(boxes).map(id => String(node(id).value));
async function storage() { node('storageRefreshBtn').click(); await page.wait(20); }
test('"Clean now" works with the days that were just typed', async () => {
  await storage();
  assert.deepEqual(form(), ['30', '14', '0', '30']);
  page.type(node(boxes.logsKeepDays), '7');
  node('storageCleanBtn').click();
  await page.wait(40);
  assert.deepEqual([cleaned, policy.logsKeepDays, form()], [[7], 7, ['7', '14', '0', '30']]);
  // Nothing typed: nothing to save.
  page.calls.length = 0;
  node('storageCleanBtn').click();
  await page.wait(40);
  assert.deepEqual([cleaned, page.calls.some(call => call.url === '/api/storage/policy')], [[7, 7], false]);
});
test('when the typed days cannot be saved nothing is cleaned, and Refresh leaves them in the box', async () => {
  policy = server.normalizeStoragePolicy({ logsKeepDays: 60 });
  await storage();
  page.type(node(boxes.logsKeepDays), '90');
  failSave = true;
  node('storageCleanBtn').click();
  await page.wait(40);
  assert.deepEqual([cleaned, node('storageCleanBtn').disabled], [[], false]);
  await storage();
  assert.deepEqual(form(), ['90', '14', '0', '30']);
  failSave = false;
  node('storagePolicySaveBtn').click();
  await page.wait(20);
  assert.equal(policy.logsKeepDays, 90);
});
test('an emptied box keeps the saved value instead of setting it to nothing', async () => {
  await storage();
  for (const id of Object.values(boxes)) page.type(node(id), '');
  node('storagePolicySaveBtn').click();
  await page.wait(20);
  assert.deepEqual([policy, form()], [server.normalizeStoragePolicy({}), ['30', '14', '0', '30']]);
});

test('S5 a stale form sends only the retention period that was edited', async () => {
  await storage();
  policy = { ...policy, engineTranscriptDays: 0 };
  page.type(node(boxes.logsKeepDays), '60');
  node('storagePolicySaveBtn').click();
  await page.wait(40);
  assert.deepEqual([policy.logsKeepDays, policy.engineTranscriptDays], [60, 0]);
});
