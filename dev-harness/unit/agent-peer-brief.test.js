'use strict';
// 2026-12-22 用户:「主 agent 调用时,最好……给子 agent 合规的 Prompt,避免出现过多的资源冲突」。分工这一段由程序给,不靠主会话的模型记得写。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { agentPeerBrief: brief } = require('../lib/server-internals').loadServerInternals(['agentPeerBrief']);
const node = (id, task, more) => ({ id, task, toolTier: 'exec', dependsOn: [], ...more });

test('each helper is told what the others that may run beside it are doing', () => {
  const nodes = [node('a', '修好 src/date.js 的补零'), node('b', '给 src/util.js 加 four'), node('sum', '汇总', { dependsOn: ['a', 'b'] })];
  const text = brief(nodes, nodes[0]);
  assert.match(text, /- b:给 src\/util\.js 加 four/);
  assert.doesNotMatch(text, /sum/, '下游还没开始,不列');
  assert.equal(brief(nodes, nodes[2]), '', '上游的结果本来就会注入,单独在跑的不加一个字');
  assert.equal(brief([nodes[0]], nodes[0]), '');
});

test('two helpers that both write the same file are warned, readers and different files are not', () => {
  const nodes = [node('a', '把结论写进 report.md'), node('b', '统计 b.csv 并追加到 ./report.md'), node('c', '读 report.md 找错别字', { toolTier: 'read' }), node('d', '生成 other.md')];
  assert.match(brief(nodes, nodes[0]), /你和 b 的任务都要写 report\.md/);
  assert.doesNotMatch(brief(nodes, nodes[0]), /你和 [cd] 的任务/);
  assert.doesNotMatch(brief(nodes, nodes[3]), /的任务都要写/);
});

test('a large team, a cycle and odd input stay short and never throw', () => {
  const nodes = Array.from({ length: 40 }, (_, i) => node('n' + i, 'x'.repeat(5000)));
  assert.ok(brief(nodes, nodes[0]).length < 1300); assert.match(brief(nodes, nodes[0]), /另有 31 个/);
  const loop = [node('a', 't', { dependsOn: ['b'] }), node('b', 't', { dependsOn: ['a'] })];
  assert.equal(brief(loop, loop[0]), ''); assert.equal(brief(null, node('a', 't')), ''); assert.equal(typeof brief([{ id: 'x' }, node('a', '')], node('a', '')), 'string');
});
