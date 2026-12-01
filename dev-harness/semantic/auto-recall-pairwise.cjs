'use strict';
// 152 文末「成对判别」的离线测量（2026-12-01，开发用）。不接进发送路径，产品也不带大模型；只回答「本机小模型逐对判别准不准、多慢」。
// 用法：node auto-recall-pairwise.cjs <新结果.json> <ollama 模型名> <auto-recall-eval 报告.json>...
// 提名对：每题按基线记忆头分数取前 5 中 ≥0.70、且不在基线记忆段里的至多 3 条（与 C-n3 臂同一候选池，按报告里的 top 近似）。
// 标签：该记忆是否在题目的 relevant 里。只调用 127.0.0.1:11434 的本机 Ollama，temperature 0。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const corpus = require('./auto-recall-dev-corpus.cjs');

const memo = new Map([...corpus.targets, ...corpus.fillers()].map(m => [m.id, m]));
const PROMPT = (memory, message) => [
  'You decide whether a saved memory should be shown to an assistant before it replies to the user.',
  'Answer "yes" only if the memory states a fact or preference that directly answers or governs the user\'s message.',
  'Answer "no" if the memory is merely on a related topic but does not contain what the message asks for, or concerns a different person or thing.',
  '',
  'Memory: ' + memory.name + ' — ' + memory.description,
  'User message: ' + message,
  '',
  'Answer with exactly one word: yes or no.',
].join('\n');

async function judge(model, memory, message) {
  const start = performance.now();
  const response = await fetch('http://127.0.0.1:11434/api/generate', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, prompt: PROMPT(memory, message), stream: false, think: false, options: { temperature: 0, num_predict: 4 } }),
  });
  assert.equal(response.status, 200, 'ollama status ' + response.status);
  const body = await response.json();
  const text = String(body.response || '').trim().toLowerCase();
  return { yes: /^yes\b/.test(text), raw: text.slice(0, 20), ms: performance.now() - start };
}

async function main() {
  const [output, model, ...inputs] = process.argv.slice(2);
  assert.ok(output && model && inputs.length && !fs.existsSync(output), 'usage: auto-recall-pairwise.cjs <new.json> <model> <report.json>...');
  const pairs = new Map();
  for (const file of inputs) {
    const report = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const row of report.rows) {
      if (!row.top) continue;
      const shown = new Set(row.arms['A-baseline'].shown);
      for (const nominee of row.top.filter(t => t.score >= 0.70 && !shown.has(t.id)).slice(0, 3)) {
        const key = row.id + '|' + nominee.id;
        if (!pairs.has(key)) pairs.set(key, { query: row.id, text: row.text, group: row.group, ambiguous: row.ambiguous, memory: nominee.id, applicable: row.relevant.includes(nominee.id), sizes: [] });
        pairs.get(key).sizes.push(report.size);
      }
    }
  }
  await judge(model, memo.get('z01'), '你好'); // 预热，不计入
  const rows = [];
  for (const pair of pairs.values()) rows.push({ ...pair, ...(await judge(model, memo.get(pair.memory), pair.text)) });
  const count = f => rows.filter(f).length;
  const ms = rows.map(r => r.ms).sort((a, b) => a - b);
  const summary = { model, pairs: rows.length, applicable: count(r => r.applicable), keptApplicable: count(r => r.applicable && r.yes),
    inapplicable: count(r => !r.applicable), rejectedInapplicable: count(r => !r.applicable && !r.yes),
    latencyMs: { median: ms[Math.ceil(ms.length * 0.5) - 1], p95: ms[Math.ceil(ms.length * 0.95) - 1] } };
  fs.writeFileSync(output, JSON.stringify({ kind: '152-auto-recall-pairwise-dev', summary, rows }, null, 1) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(summary));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
