'use strict';
// Live talk: a stop that was said while Ruyi was reading aloud. What the recognizer wrote stands here as it wrote it (three voices, echo 10 to 25 dB below the person).
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');
let stopWhileReading, afterStopWhileReading, scrap;
before(async () => { ({ stopWhileReading, afterStopWhileReading, scrap } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/talk-echo.js')).href)); });
const READ = '第三季度的合计是一百二十万元，比上个季度多了百分之八。增长主要来自华东和华南两个大区。';

test('its own voice stands in front of the stop, and it is a stop all the same', () => {
  for (const text of ['120等一下。', '合计停一下。', '合计是停一下。', '100万别念了。', '第三，停一下。', '第三，等一下。', '停。', '等一下。', '三停。', '合计平。', '120瓶。', '一庭。', '婷ing.', '停ing。', '别点了。', '别你了。', '别野了。', '是120等一下。', '100停以下。', '一下。', '一频。', '点点了。', '合计别动。', '120助手。', '三停ing。', '年年了。', '别脸了。']) assert.notEqual(stopWhileReading(text, READ), null, text);
});

test('a sentence is a sentence, and what was read aloud is no stop', () => {
  for (const text of ['华北的退货率是多少', '把第三季度的合计改成加粗', '停车场在哪里', '别改了', '不要删了', '第三季度的合计是120万元。', '增长主要来自华东。', '好的', '继续', '一瓶水多少钱', '先别改标题了吧']) assert.equal(stopWhileReading(text, READ), null, text);
  assert.equal(stopWhileReading('这首歌很好听', '这首歌很好听，推荐给你。'), null); assert.equal(stopWhileReading('120瓶。', ''), null, 'nothing was being read');
});

test('what is said after the stop is kept', () => {
  assert.equal(afterStopWhileReading('120等一下，先把标题改短', READ, true), '先把标题改短'); assert.equal(afterStopWhileReading('合计停一下把标题改短', READ, true), '把标题改短');
  assert.equal(afterStopWhileReading('等一下，先把标题改短', READ, false), '先把标题改短'); assert.equal(afterStopWhileReading('120等一下。', READ, false), ''); assert.equal(afterStopWhileReading('把标题改短', READ, false), '把标题改短'); assert.equal(afterStopWhileReading('一下先把标题改短。', READ, true), '先把标题改短。');
  assert.equal(afterStopWhileReading('合计别动，那个文件夹我自己来', READ, true), '合计别动，那个文件夹我自己来', 'what belongs to the word is not cut off from it');
  assert.equal(afterStopWhileReading('合计停一下，打开文件', READ, false), '打开文件', 'its own voice, a stop, a sentence');
  assert.equal(afterStopWhileReading('助手。', '', false), '助手。', 'nothing is read and nothing works: a word like any other'); assert.equal(afterStopWhileReading('助手。', '', false, true), '');
});

test('a scrap under its own voice is no sentence for a thread; a yes, a no and a short order are', () => {
  for (const text of ['20万。', '120。', '天。', '百分之八', '白岁。']) assert.equal(scrap(text, READ), true, text);
  for (const text of ['好的', '不要', '可以', '改短点', '再加一行', '华北呢？']) assert.equal(scrap(text, READ), false, text);
  assert.equal(scrap('20万', ''), false);
});
