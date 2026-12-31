'use strict';
// 62 号第三轮 E04：候选按 sessionId 保留身份，重名的两条要能分辨（标签带时间／尾段，选中的仍是原话标题）。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const moduleHref = pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/steward-composer.js')).href;

test('same title from two sessions stays two selectable rows', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const rows = stewardCandidateRows([
    { sessionId: 'sess-a', title: '周报-W36', updatedAt: '2026-10-16T09:30:00.000Z' },
    { sessionId: 'sess-b', title: '周报-W36', updatedAt: '2026-10-15T21:00:00.000Z' },
  ]);
  assert.deepEqual(rows.map(row => row.sessionId), ['sess-a', 'sess-b']);
  assert.equal(rows[0].title, '周报-W36');
  assert.notEqual(rows[0].label, rows[1].label, 'duplicate titles must be distinguishable');
  for (const row of rows) {
    assert.ok(row.label.startsWith('周报-W36 · '), 'label keeps the original title first');
    assert.ok(!row.label.includes('Invalid Date'));
  }
  assert.ok(rows[0].updatedAt && rows[1].updatedAt);
});

test('one session seen twice collapses, first title wins', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const rows = stewardCandidateRows([{ sessionId: 'sess-a', title: '甲' },
    { sessionId: 'sess-a', title: '旧标题' }, { sessionId: 'sess-b', title: '乙' }]);
  assert.deepEqual(rows.map(row => row.sessionId), ['sess-a', 'sess-b']);
  assert.equal(rows[0].title, '甲');
  assert.equal(rows[1].label, '乙', 'unique titles keep the plain label');
});

test('a label collision without a timestamp still disambiguates by session tail', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const rows = stewardCandidateRows([
    { sessionId: 'sess-aaa111', title: '月度复盘' },
    { sessionId: 'sess-bbb222', title: '月度复盘' },
  ]);
  assert.equal(rows[0].label, '月度复盘 · aaa111');
  assert.equal(rows[1].label, '月度复盘 · bbb222');
});

test('identical tails or malformed timestamps still yield distinct, literal labels', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const rows = stewardCandidateRows([
    { sessionId: 'aaaaaa-111111', title: '同名' },
    { sessionId: 'bbbbbb-111111', title: '同名' },
    { sessionId: 'sess-badtime', title: '同名', updatedAt: 'not-a-date' },
  ]);
  assert.equal(rows.length, 3);
  assert.equal(new Set(rows.map(row => row.label)).size, 3, 'every row keeps a unique label');
  assert.ok(rows.every(row => !row.label.includes('Invalid Date')));
  assert.ok(rows[0].label !== rows[1].label, 'identical tails fall back to the full session id');
});

test('every thread is a row, ids are required and a thread without a name is called like in the other lists', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const many = Array.from({ length: 126 }, (_, index) => ({ sessionId: 'sess-' + index, title: '任务 ' + index }));
  assert.equal(stewardCandidateRows(many).length, 126);
  const rows = stewardCandidateRows([{ sessionId: 'sess-x', title: 'New session' }, { title: '没有 id' }], { untitled: '未命名线程' });
  assert.deepEqual(rows.map(row => [row.sessionId, row.title]), [['sess-x', '未命名线程']]);
  assert.equal(stewardCandidateRows([{ sessionId: 'sess-y', title: 'New session', displayTitle: '报价单' }], { untitled: '未命名线程' })[0].title, '报价单');
});

test('the ones that wait for the person or run come first, then the most recently used, each with the name of its folder', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const rows = stewardCandidateRows([
    { sessionId: 'old-quiet', title: 'a', updatedAt: '2026-01-01T00:00:00Z', state: 'done' },
    { sessionId: 'new-quiet', title: 'b', updatedAt: '2026-12-01T00:00:00Z', cwd: 'C:\\work\\三季度销售' },
    { sessionId: 'runs', title: 'c', updatedAt: '2026-01-02T00:00:00Z', state: 'running' },
    { sessionId: 'waits', title: 'd', updatedAt: '2026-01-01T00:00:00Z', state: 'needs_you' },
  ]);
  assert.deepEqual(rows.map(row => row.sessionId), ['waits', 'runs', 'new-quiet', 'old-quiet']);
  assert.equal(rows[2].folder, '三季度销售');
});

test('what is typed after "@" finds threads by name and folder, several words in any order', async () => {
  const { stewardCandidateRows, stewardFilterRows, stewardPickerQuery } = await import(moduleHref);
  assert.deepEqual(stewardPickerQuery('请 @合同 归档', 8), { start: 2, end: 8, query: '合同 归档' });
  assert.equal(stewardPickerQuery('mail me@host', 12), null, 'an address is not a search');
  assert.equal(stewardPickerQuery('@a\nb', 4), null);
  assert.equal(stewardPickerQuery('nothing', 7), null);
  const rows = stewardCandidateRows([
    { sessionId: 's1', title: '扫描件识别', cwd: '/w/合同归档' },
    { sessionId: 's2', title: 'Quarterly Report', cwd: '/w/sales' },
  ]);
  assert.deepEqual(stewardFilterRows(rows, '归档 扫描').map(row => row.sessionId), ['s1']);
  assert.deepEqual(stewardFilterRows(rows, 'SALES report').map(row => row.sessionId), ['s2']);
  assert.deepEqual(stewardFilterRows(rows, '归档 report'), []);
  assert.equal(stewardFilterRows(rows, ' ').length, 2);
});

test('two same-title rows created in the same minute still get distinct labels', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const rows = stewardCandidateRows([
    { sessionId: 'sess-aaa111', title: '周报-W36', updatedAt: '2026-10-16T09:30:10.000Z' },
    { sessionId: 'sess-bbb222', title: '周报-W36', updatedAt: '2026-10-16T09:30:40.000Z' },
  ]);
  assert.notEqual(rows[0].label, rows[1].label, 'same minute must not collapse the labels');
  assert.ok(rows.every(row => row.label.endsWith(' · ' + row.sessionId.slice(-6))));
});

test('the picker label never becomes the selected title', async () => {
  const { stewardCandidateRows } = await import(moduleHref);
  const [first, second] = stewardCandidateRows([
    { sessionId: 'sess-a', title: '同一句', updatedAt: '2026-10-16T09:30:00.000Z' },
    { sessionId: 'sess-b', title: '同一句', updatedAt: '2026-10-16T10:30:00.000Z' },
  ]);
  assert.equal(first.title, '同一句');
  assert.equal(second.title, '同一句');
  assert.ok(first.label !== first.title && second.label !== second.title);
});
