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

// Claude Code prints an answer piece by piece while it is written. A helper that works at the same time prints its steps
// in between; such a line names the call that the helper belongs to.
const piece = text => ({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } });
const whole = text => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
const step = (id, helperOf = null) => [
  { type: 'assistant', parent_tool_use_id: helperOf, message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: 'a.txt' } }] } },
  { type: 'user', parent_tool_use_id: helperOf, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'text' }] } }];

test('claude: a step of a helper does not break a sentence that is being written', async () => {
  const rows = [piece('现在我来总'), ...step('h1', 'task-1'), piece('结一'), ...step('h2', 'task-1'), piece('下。'), whole('现在我来总结一下。')];
  const turn = await engines.run('claude', { script: { rows, file: false }, answer: ANSWER });
  assert.ok(stored(turn).content.startsWith('现在我来总结一下。'), JSON.stringify(stored(turn).content.slice(0, 40)));
});

test('claude: an answer that comes piece by piece has its empty line after a step, also when it starts with a line break', async () => {
  const rows = [piece('我先看'), piece('一下文件。'), whole(SAYS), ...step('r1'), piece('\n'), piece('## 结'), piece('论'), whole('\n## 结论'), ...step('r2'), piece('完'), piece('了。'), whole('完了。')];
  const turn = await engines.run('claude', { script: { rows, file: false }, answer: '' });
  assert.equal(stored(turn).content, SAYS + '\n\n## 结论\n\n完了。');
});
