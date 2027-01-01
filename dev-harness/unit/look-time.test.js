'use strict';
// 4.0: the times of the new look (public/js/look-time.js), short enough for the end of a line.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');
const times = import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/look-time.js')).href);
const zh = require('../../ruyi-workbench/app/public/locales/zh-CN.json'), t = (key, { n }) => zh[key].replace('{{n}}', n);
const NOW = new Date(2026, 11, 31, 14, 30).getTime(), on = (...day) => new Date(...day).toISOString();

test('when it was: the clock today, the day this year, the year before', async () => {
  const { clockOf } = await times;
  assert.deepEqual([on(2026, 11, 31, 9, 5), on(2026, 11, 30, 23, 59), on(2025, 11, 3, 8, 0), '', 'x', null].map(iso => clockOf(iso, NOW)), ['9:05', '12/30', '2025/12/3', '', '', '']);
  assert.equal(clockOf(on(2026, 11, 30, 21, 0), new Date(2027, 0, 1, 9, 0).getTime()), '12/30', 'two days ago is no other year on the first of January');
});
test('the clock with it, for a line that stands alone', async () => {
  const { momentOf } = await times;
  assert.deepEqual([on(2026, 11, 31, 9, 5), on(2026, 11, 30, 23, 59), on(2025, 11, 3, 8, 0), '', null].map(iso => momentOf(iso, NOW)), ['9:05', '12/30 23:59', '2025/12/3 8:00', '', '']);
});
test('how long: one number, the smaller unit is left out', async () => {
  const { spanOf } = await times;
  assert.deepEqual([0, 1400, 42000, 60000, 12.9 * 60000, 60 * 60000, 47.9 * 3600000, 48 * 3600000].map(ms => spanOf(ms, t)), ['0 秒', '1 秒', '42 秒', '1 分', '12 分', '1 小时', '47 小时', '2 天']);
});
test('how long it goes on: nothing in the first minute, nothing without a beginning or with one that lies ahead', async () => {
  const { sinceOf } = await times, ago = ms => new Date(NOW - ms).toISOString();
  assert.deepEqual([ago(59000), ago(60000), ago(4 * 60000), '', undefined, ago(-60000)].map(iso => sinceOf(iso, t, NOW)), ['', '1 分', '4 分', '', '', '']);
});
