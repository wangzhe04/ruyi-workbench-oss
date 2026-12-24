'use strict';
// An answer that says a sentence, uses a tool and then gives the result under a heading. The page draws two paragraphs with
// the step between them. The stored text is one piece: Copy, the exports and the next turn read it. In Claude Code and Kimi
// Code threads its parts were glued together ("…文件。## 结论"), and the heading and the table were none any more.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { ENGINES, startEngines } = require('../lib/turn-end-fixture');

const SAYS = '我先看一下文件。', ANSWER = '## 结论\n\n| 项 | 值 |\n|--|--|\n| a | 1 |';
let engines;
before(async () => { engines = await startEngines(); });
after(() => engines.close());
const stored = turn => turn.session.messages.findLast(m => m.role === 'assistant');

for (const engine of ENGINES) test(engine + ': an empty line stands between what was said before and after a step', async () => {
  const turn = await engines.run(engine, { script: { says: SAYS }, answer: ANSWER });
  assert.equal(stored(turn).content, SAYS + '\n\n' + ANSWER);
  // The page has its own two paragraphs: they get no empty lines of their own.
  assert.deepEqual(stored(turn).segments.filter(s => s.type === 'text').map(s => s.text), [SAYS, ANSWER]);
});

for (const engine of ['claude', 'kimi']) test(engine + ': line breaks that are there count, and a turn without a step stays as it was', async () => {
  const broken = await engines.run(engine, { script: { says: SAYS + '\n' }, answer: '\n' + ANSWER });
  assert.equal(stored(broken).content, SAYS + '\n\n' + ANSWER);
  const plain = await engines.run(engine, { script: { says: '一句', file: false }, answer: '接着说' });
  assert.equal(stored(plain).content, '一句接着说');
  const silent = await engines.run(engine, { script: {}, answer: ANSWER });
  assert.equal(stored(silent).content, ANSWER, 'nothing was said before the step');
});
