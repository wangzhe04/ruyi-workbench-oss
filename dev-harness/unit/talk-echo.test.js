'use strict';
// Live talk: a stop that was said while Ruyi was reading aloud. What the recognizer wrote stands here as it wrote it (three voices, echo 10 to 25 dB below the person).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');
let heardStop, scrap;
before(async () => { ({ heardStop, scrap } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-echo.js')).href)); });
const READ = '第三季度的合计是一百二十万元，比上个季度多了百分之八。增长主要来自华东和华南两个大区。';

test('its own voice stands in front of the stop, and it is a stop all the same', () => {
  for (const text of ['120等一下。', '合计停一下。', '合计是停一下。', '100万别念了。', '第三，停一下。', '第三，等一下。', '停。', '等一下。', '三停。', '合计平。', '120瓶。', '一庭。', '婷ing.', '停ing。', '别点了。', '别你了。', '别野了。', '是120等一下。', '100停以下。', '一下。', '一频。', '点点了。', '年年了。', '别脸了。', '合计别动。', '120助手。', '三停ing。']) assert.notEqual(heardStop(text, READ).stop, '', text);
});

test('a sentence is a sentence, and what was read aloud is no stop', () => {
  for (const text of ['华北的退货率是多少', '把第三季度的合计改成加粗', '停车场在哪里', '别改了', '不要删了', '第三季度的合计是120万元。', '增长主要来自华东。', '好的', '继续', '一瓶水多少钱', '先别改标题了吧']) assert.equal(heardStop(text, READ).stop, '', text);
  assert.equal(heardStop('这首歌很好听', '这首歌很好听，推荐给你。').stop, ''); assert.equal(heardStop('120瓶。', '').stop, '', 'nothing was being read');
});

test('what only sounds like a stop is perhaps one: then the words stay on the page', () => {
  for (const text of ['平。', '120瓶。', '两瓶', '120以下', '一下。', '别你了。']) assert.equal(heardStop(text, READ).stop, 'perhaps', text);
  for (const text of ['停。', '别点了。', '120等一下。', '合计停一下。', '120 Stop.', '合计 Stop, change it']) assert.equal(heardStop(text, READ).stop, 'sure', text);
});

test('what is said after the stop is kept', () => {
  assert.equal(heardStop('120等一下，先把标题改短', READ, true).rest, '先把标题改短'); assert.equal(heardStop('合计停一下把标题改短', READ, true).rest, '把标题改短');
  assert.equal(heardStop('等一下，先把标题改短', READ, false).rest, '先把标题改短'); assert.equal(heardStop('120等一下。', READ, false).rest, ''); assert.equal(heardStop('把标题改短', READ, false).rest, '把标题改短'); assert.equal(heardStop('合计停一下，把标题改短', READ, false).rest, '把标题改短', 'in one breath');
  for (const text of ['是一百二十万，把标题改短', '第三季度停车场，另算', '合计多少？']) assert.equal(heardStop(text, READ, false).rest, text); assert.equal(heardStop('一下先把标题改短。', READ, true).rest, '先把标题改短。');
  const own = '合计别动，那个文件夹我自己来'; assert.deepEqual(heardStop('别动，那个文件夹我自己来', READ), { stop: 'sure', rest: '别动，那个文件夹我自己来' }, 'what belongs to the word is not cut off from it'); assert.equal(heardStop(own, READ, true).rest, own);
  assert.deepEqual(heardStop('助手。', ''), { stop: '', rest: '助手。' }, 'nothing is read and nothing works: a word like any other'); assert.deepEqual(heardStop('助手。', '', false, true), { stop: 'perhaps', rest: '' });
});

test('a scrap under its own voice is no sentence for a thread; a yes, a no and a short order are', () => {
  for (const text of ['20万。', '120。', '天。', '百分之八', '白岁。']) assert.equal(scrap(text, READ), true, text);
  for (const text of ['好的', '不要', '可以', '改短点', '再加一行', '华北呢？']) assert.equal(scrap(text, READ), false, text);
  assert.equal(scrap('20万', ''), false);
});
