'use strict';
// 2026-10: the learned window cap (a context-400 saw the real limit) applies to automatic agent nodes,
// including nodes that never name a model. The seed has to land before server.js is loaded because the
// calibration store reads (and caches) `<data>/context-calibration.json` on its first read.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-ctxwincap-'));
process.env.RUYI_HOME = HOME_DIR;
process.env.WIN_CLAUDE_WORKBENCH_HOME = HOME_DIR;
fs.writeFileSync(path.join(HOME_DIR, 'context-calibration.json'), JSON.stringify({
  schema: 1, factors: {}, windowCaps: { 'ds/deepseek-chat': { cap: 200000 } },
}, null, 2), 'utf8');

const { loadServerInternals } = require('../lib/server-internals');
const { agentNodeContextWindow, noteWindowOvershoot, noteEstimateSample, estimateFactor, cacheContextLength, cachedContextLength } = loadServerInternals([
  'agentNodeContextWindow', 'noteWindowOvershoot', 'noteEstimateSample', 'estimateFactor', 'cacheContextLength', 'cachedContextLength',
]);
// 远端形态的地址:本件钉的是超窗学习与端点隔离;本机端点的窗口口径(不抬 1M)由 unit/local-context-window 单独钉。
const provider = { id: 'ds', baseUrl: 'https://ds-a.example.invalid/v1', model: 'deepseek-chat', models: [{ id: 'deepseek-chat' }] };
const manual = { contextWindowOverrides: { [JSON.stringify(['openai', 'ds', 'deepseek-chat'])]: 1000000 } };

test('an agent node shares the pinned window and returns to the learned cap on Auto', () => {
  assert.equal(agentNodeContextWindow({ engine: 'openai' }, provider, {}), 1000000, 'unscoped RC.8 observations cannot be attributed to the current URL');
  noteWindowOvershoot(provider, provider.model, 222223);
  assert.equal(agentNodeContextWindow({ engine: 'openai', model: 'deepseek-chat' }, provider, manual), 1000000);
  assert.equal(agentNodeContextWindow({ engine: 'openai' }, provider, manual), 1000000,
    'a node without its own model must use the provider model for the cap lookup too');
  assert.equal(agentNodeContextWindow({ engine: 'openai' }, provider, {}), 200000);
});

test('a node naming another model is not clamped by that provider/model cap', () => {
  const other = { ...provider, model: 'deepseek-flash' };
  assert.equal(agentNodeContextWindow({ engine: 'openai', model: 'deepseek-flash' }, other, {}), 1000000);
});

test('editing an endpoint isolates samples and in-flight probes even when id and model stay the same', () => {
  const next = { ...provider, baseUrl: 'https://ds-b.example.invalid/v1' };
  noteWindowOvershoot(provider, provider.model, 200000);
  for (let i = 0; i < 3; i++) noteEstimateSample(provider, provider.model, 1000, 1600);
  cacheContextLength(provider, provider.model, 300000);
  assert.equal(estimateFactor(next, next.model), 1);
  assert.equal(cachedContextLength(next, next.model), undefined);
  assert.equal(agentNodeContextWindow({ engine: 'openai' }, next, {}), 1000000);
  assert.equal(agentNodeContextWindow({ engine: 'openai' }, { ...provider, baseUrl: provider.baseUrl + '/' }, {}), 180000);
  assert.ok(estimateFactor(provider, provider.model) > 1.5);
});
