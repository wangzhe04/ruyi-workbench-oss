#!/usr/bin/env node
// Unit tests for pure helper functions in app.js:
//   - thinkingCharCount()  — char count for thinking transcripts
//   - thinkingSummaryLabel() — collapsed label "思考过程 · N 字"
//   - assemblePlaybookPrompt() — {key} placeholder substitution
//   - ctxWindowGuess() — context-window size by model name
//
// These are browser-side functions, extracted from source for isolated testing.
// Uses Node built-in test runner, zero dependencies.
'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

// ── Extract functions from app.js source ──
const fs = require('fs');
const path = require('path');
const appSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'app.js'), 'utf8');

function extractFn(name) {
  const re = new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`, 'm');
  const m = appSrc.match(re);
  if (!m) throw new Error(`Could not extract ${name} from app.js`);
  // Wrap in a callable function
  return new Function(...getParams(m[0]), getBody(m[0]));
}

function getParams(src) {
  const m = src.match(/function \w+\(([^)]*)\)/);
  return m[1].split(',').map(s => s.trim()).filter(Boolean);
}

function getBody(src) {
  const start = src.indexOf('{') + 1;
  const end = src.lastIndexOf('}');
  return src.slice(start, end);
}

// Re-implement from source (simpler than eval-based extraction for some)
function thinkingCharCount(text) { return String(text || '').length; }
function thinkingSummaryLabel(text) { const n = thinkingCharCount(text); return n > 0 ? `思考过程 · ${n} 字` : '思考过程'; }

// 2026-10:不再手抄 —— 直接从前端源码把真函数取出来求值(与 steward-playbook-run 同一把尺子),副本与真身不会再漂。
const { functionBlock } = require('../lib/source-slice.js');
const assemblePlaybookPrompt = new Function(functionBlock(fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js', 'session-experience.js'), 'utf8'), 'assemblePlaybookPrompt') + ';return assemblePlaybookPrompt;')();

// 2026-12:不再手抄 —— 手抄副本与前端真身已经漂开(副本里 haiku 200K、前端已是 1M)。从
// public/js/chat-render-primitives.js 把真函数切出来求值。第二参数 local = 本机 / 局域网端点:用名称表原值(与服务端
// 10 contextWindowFromTable(model, localProvider) 同口径,未知 32768);不传 = 远端:名称猜测至少 1M。
// 逐行 / 逐名与服务端比对的差分锁在 unit/local-context-window.test.js [L5]。
const ctxWindowGuess = require('node:vm').runInNewContext('(' + functionBlock(fs.readFileSync(path.join(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public', 'js', 'chat-render-primitives.js'), 'utf8'), 'ctxWindowGuess') + ')');
const localGuess = model => ctxWindowGuess(model, true);

// ── Tests ──

describe('thinkingCharCount', () => {
  it('counts ASCII characters', () => {
    assert.equal(thinkingCharCount('hello'), 5);
  });
  it('counts CJK characters', () => {
    assert.equal(thinkingCharCount('你好世界'), 4);
  });
  it('returns 0 for empty string', () => {
    assert.equal(thinkingCharCount(''), 0);
  });
  it('returns 0 for null/undefined', () => {
    assert.equal(thinkingCharCount(null), 0);
    assert.equal(thinkingCharCount(undefined), 0);
  });
  it('counts mixed content', () => {
    assert.equal(thinkingCharCount('abc你好123'), 8);
  });
  it('counts emoji (as code units)', () => {
    // Emoji may be 2 code units; this tests the implementation detail
    const len = thinkingCharCount('🎉🎊');
    assert.ok(len >= 2); // at least 2 chars
  });
});

describe('thinkingSummaryLabel', () => {
  it('returns label with char count for non-empty text', () => {
    assert.equal(thinkingSummaryLabel('hello'), '思考过程 · 5 字');
  });
  it('returns plain label for empty text', () => {
    assert.equal(thinkingSummaryLabel(''), '思考过程');
  });
  it('returns plain label for null', () => {
    assert.equal(thinkingSummaryLabel(null), '思考过程');
  });
  it('handles CJK text', () => {
    assert.equal(thinkingSummaryLabel('你好'), '思考过程 · 2 字');
  });
  it('handles whitespace-only text', () => {
    assert.equal(thinkingSummaryLabel('   '), '思考过程 · 3 字');
  });
});

describe('assemblePlaybookPrompt', () => {
  it('substitutes declared keys', () => {
    const pb = { promptTemplate: 'Analyze {file} with {tool}', inputs: [{ key: 'file' }, { key: 'tool' }] };
    const result = assemblePlaybookPrompt(pb, { file: 'app.js', tool: 'eslint' });
    assert.equal(result, 'Analyze app.js with eslint');
  });
  it('leaves undeclared placeholders as-is', () => {
    const pb = { promptTemplate: 'Analyze {file} at {unknown}', inputs: [{ key: 'file' }] };
    const result = assemblePlaybookPrompt(pb, { file: 'app.js' });
    assert.equal(result, 'Analyze app.js at {unknown}');
  });
  it('handles missing values gracefully', () => {
    const pb = { promptTemplate: 'Analyze {file}', inputs: [{ key: 'file' }] };
    const result = assemblePlaybookPrompt(pb, {});
    assert.equal(result, 'Analyze ');
  });
  it('handles null values', () => {
    const pb = { promptTemplate: 'Analyze {file}', inputs: [{ key: 'file' }] };
    const result = assemblePlaybookPrompt(pb, { file: null });
    assert.equal(result, 'Analyze ');
  });
  it('handles missing promptTemplate', () => {
    const pb = { inputs: [{ key: 'file' }] };
    const result = assemblePlaybookPrompt(pb, { file: 'x' });
    assert.equal(result, '');
  });
  it('handles empty inputs array', () => {
    const pb = { promptTemplate: 'No placeholders', inputs: [] };
    const result = assemblePlaybookPrompt(pb, {});
    assert.equal(result, 'No placeholders');
  });
  it('substitutes all occurrences of a key', () => {
    const pb = { promptTemplate: '{x} and {x} again', inputs: [{ key: 'x' }] };
    const result = assemblePlaybookPrompt(pb, { x: 'A' });
    assert.equal(result, 'A and A again');
  });
  it('does not re-substitute a {key} that appears inside a value (single pass)', () => {
    const pb = { promptTemplate: '{notes} -> {output}', inputs: [{ key: 'notes' }, { key: 'output' }] };
    assert.equal(assemblePlaybookPrompt(pb, { notes: 'write to {output}', output: 'out.md' }), 'write to {output} -> out.md');
  });
  it('handles special regex chars in key name', () => {
    const pb = { promptTemplate: 'Use {file.name}', inputs: [{ key: 'file.name' }] };
    const result = assemblePlaybookPrompt(pb, { 'file.name': 'test.js' });
    assert.equal(result, 'Use test.js');
  });
  it('XSS: values are NOT escaped (textContent expected in caller)', () => {
    // This is a design choice — the caller must use textContent, not innerHTML
    const pb = { promptTemplate: 'Run {cmd}', inputs: [{ key: 'cmd' }] };
    const result = assemblePlaybookPrompt(pb, { cmd: '<script>alert(1)</script>' });
    assert.equal(result, 'Run <script>alert(1)</script>');
    // NOTE: caller MUST use textContent when rendering this into the DOM
  });
});

// 本机 / 局域网端点:表里写的值(下面这些断言就是修前手抄副本里的「原值」,现在由真函数的 local 分支给出)。
describe('ctxWindowGuess (local / LAN endpoint: table values as written)', () => {
  it('returns 200000 for haiku', () => {
    assert.equal(localGuess('claude-3.5-haiku'), 200000);
  });
  it('returns 1000000 for opus-4 / sonnet-5 / sonnet-4', () => {
    assert.equal(localGuess('claude-opus-4'), 1000000);
    assert.equal(localGuess('claude-sonnet-5'), 1000000);
    assert.equal(localGuess('claude-sonnet-4'), 1000000);
  });
  it('returns 1000000 for deepseek-v4 and deepseek-flash, 131072 for other deepseek', () => {
    assert.equal(localGuess('deepseek-v4'), 1000000);
    assert.equal(localGuess('deepseek-flash'), 1000000);
    assert.equal(localGuess('deepseek-chat'), 131072);
    assert.equal(localGuess('deepseek-reasoner'), 131072);
  });
  it('returns 262144 for kimi / moonshot', () => {
    assert.equal(localGuess('kimi-k2'), 262144);
    assert.equal(localGuess('moonshot-v1'), 262144);
  });
  it('returns current model-specific windows for MiMo/Qwen/GLM/MiniMax/Ollama', () => {
    assert.equal(localGuess('mimo-v2.5'), 1000000);
    assert.equal(localGuess('mimo-v2.5-asr'), 32768); // 不匹配 mimo-v2.5 精确档,落到本机保守兜底
    assert.equal(localGuess('qwen3.8-flash'), 1000000);
    assert.equal(localGuess('qwen3.6-max-preview'), 262144);
    assert.equal(localGuess('qwen3.5-27b'), 32768);
    assert.equal(localGuess('qwen3.5-omni-plus'), 65536);
    assert.equal(localGuess('qwen-plus'), 1000000);
    assert.equal(localGuess('qwen-turbo'), 131072);
    assert.equal(localGuess('qwen-max'), 32768);
    assert.equal(localGuess('glm-5.2'), 1000000);
    assert.equal(localGuess('glm-4.6'), 202752);
    assert.equal(localGuess('glm-4'), 131072);
    assert.equal(localGuess('MiniMax-M3'), 1000000);
    assert.equal(localGuess('gemma4:e2b-it-qat'), 131072);
    assert.equal(localGuess('llama3.1:8b'), 131072);
  });
  it('returns 10000000 for qwen-long, 131072 for other qwen', () => {
    assert.equal(localGuess('qwen-long'), 10000000);
    assert.equal(localGuess('qwen-72b'), 131072);
  });
  it('returns current windows for GPT families', () => {
    assert.equal(localGuess('gpt-4o'), 128000);
    assert.equal(localGuess('gpt-4.1'), 128000);
    assert.equal(localGuess('gpt-5.6-sol'), 1050000);
    assert.equal(localGuess('gpt-5.5-pro'), 1050000);
    assert.equal(localGuess('gpt-5.4-mini'), 400000);
    assert.equal(localGuess('gpt-5.2'), 400000);
    assert.equal(localGuess('gpt-5.1-chat-latest'), 128000);
    assert.equal(localGuess('o3-mini'), 200000);
    assert.equal(localGuess('o4-mini'), 200000);
  });
  it('returns the conservative 32768 for unknown / empty / null on a local endpoint', () => {
    assert.equal(localGuess('some-random-model'), 32768);
    assert.equal(localGuess(''), 32768);
    assert.equal(localGuess(null), 32768);
  });
  it('case-insensitive matching', () => {
    assert.equal(localGuess('DeepSeek-V4'), 1000000);
    assert.equal(localGuess('CLAUDE-SONNET-5'), 1000000);
  });
});

// 远端(用户 2026-09-22 拍板,与服务端 CONTEXT_WINDOW_FALLBACK 同步):名称猜测至少 1M,更大的保留原值。
describe('ctxWindowGuess (remote endpoint: name guesses are at least 1M)', () => {
  it('lifts every table hit below 1M to 1M', () => {
    for (const model of ['claude-3.5-haiku', 'deepseek-chat', 'kimi-k2', 'qwen3.5-27b', 'gpt-4o', 'o3-mini', 'gemma4:e2b-it-qat', 'llama3.1:8b']) {
      assert.equal(ctxWindowGuess(model), 1000000, model);
    }
  });
  it('keeps table values above 1M', () => {
    assert.equal(ctxWindowGuess('qwen-long'), 10000000);
    assert.equal(ctxWindowGuess('gpt-5.6-sol'), 1050000);
    assert.equal(ctxWindowGuess('kimi-k3'), 1048576);
  });
  it('returns 1000000 for unknown / empty / null', () => {
    assert.equal(ctxWindowGuess('some-random-model'), 1000000);
    assert.equal(ctxWindowGuess(''), 1000000);
    assert.equal(ctxWindowGuess(null), 1000000);
  });
});
