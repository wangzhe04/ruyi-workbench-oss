'use strict';
// 31 版(D):设置页里跟不上自适应思考模型的几处旧东西。
//   [L1] 「交错思维 beta」(cfgBeta)与「思考预算 MAX_THINKING_TOKENS」(cfgThinkBudget)只对不认自适应思考的老模型 / 老 CLI 有意义,
//        从「命令行引擎」段挪进 Agent CLI 页的专家段(.settings-expert-only);控件 id 与设置键一个没动(dom-contract / settings-ia 钉 id)。
//   [L2] 专家段的标题与说明两份语言包(public 与 docs/i18n 镜像)都有。
//   [L3] 自定义模型的占位示例换成现行模型 id(修前是 claude-opus-4-8)。
//   [L4] ctxWindowGuess 的注释与返回值一致(修前写「= 128K」,代码返回 1M —— 用户 2026-09-22 拍板的 1M 兜底)。
// 结构性判据(放在哪一段、注释写了什么)只能读源码:切片走 lib/source-slice,返回值按运行时求值。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { sliceBlock, functionBlock } = require('../lib/source-slice');

const REPO = path.resolve(__dirname, '../..');
const PUBLIC = path.join(REPO, 'ruyi-workbench', 'app', 'public');
const html = require('../lib/drawn-index.js').drawnIndex(PUBLIC);
const LOCALES = [
  path.join(PUBLIC, 'locales', 'zh-CN.json'), path.join(PUBLIC, 'locales', 'en-US.json'),
  path.join(REPO, 'docs', 'i18n', 'locales', 'zh-CN.json'), path.join(REPO, 'docs', 'i18n', 'locales', 'en-US.json'),
].map(file => ({ file, json: JSON.parse(fs.readFileSync(file, 'utf8')) }));
const count = (text, needle) => text.split(needle).length - 1;

test('[L1] 两项老模型思考设置挪进 Agent CLI 页的专家段,id 不变', () => {
  for (const id of ['cfgBeta', 'cfgThinkBudget', 'cfgThinkingEffort', 'cfgPartial', 'cfgExtraModels']) {
    assert.equal(count(html, `id="${id}"`), 1, `${id} 恰好一处(DOM id 稳定)`);
  }
  const claudeTab = sliceBlock(html, '<div class="settings-tab" id="stab-claude">', '<!-- ===== Agent roles ===== -->');
  assert.ok(claudeTab.length > 1000, '切到了 Agent CLI 页');
  const legacy = sliceBlock(claudeTab, 'id="settingsSecCliLegacyThinking"', '</section>');
  assert.ok(legacy.length > 100, '专家段在 Agent CLI 页里');
  const open = claudeTab.slice(claudeTab.lastIndexOf('<section', claudeTab.indexOf('id="settingsSecCliLegacyThinking"')), claudeTab.indexOf('id="settingsSecCliLegacyThinking"'));
  assert.match(open, /class="settings-section settings-expert-only"/, '段是专家项');
  assert.match(legacy, /data-agent-cli-only="claude"/, '只在 Claude Code 引擎下显示(与修前两项同一口径)');
  assert.match(legacy, /id="cfgBeta"/);
  assert.match(legacy, /id="cfgThinkBudget"/);
  const engine = sliceBlock(claudeTab, 'id="settingsSecCliEngine"', '</section>');
  assert.ok(engine.length > 500, '切到了「命令行引擎」段');
  assert.doesNotMatch(engine, /id="cfgBeta"|id="cfgThinkBudget"/, '命令行引擎段不再摆这两项');
  assert.match(engine, /id="cfgThinkingEffort"/, '思考强度(自适应模型的正经开关)留在主段');
  // 设置键没删:前端读写仍是 betaInterleavedThinking / thinkingBudget
  const settingsJs = fs.readFileSync(path.join(PUBLIC, 'js', 'provider-settings.js'), 'utf8');
  const beta = require(path.join(PUBLIC, 'js', 'settings-catalog.js')).formFields().find(f => f.id === 'cfgBeta');
  assert.deepEqual([beta.key, beta.type], ['betaInterleavedThinking', 'check']);
  assert.match(settingsJs, /digitsOrEmptyPatch\('cfgThinkBudget', 'thinkingBudget'\)/);
});

test('[L2] 专家段的标题与说明在四份语言包里都有', () => {
  for (const key of ['settings.agentCli.sectionLegacyThinking', 'settings.agentCli.legacyThinkingHint']) {
    assert.match(html, new RegExp(`data-i18n="${key.replace(/\./g, '\\.')}"`), `index.html 引用 ${key}`);
    for (const { file, json } of LOCALES) assert.ok(typeof json[key] === 'string' && json[key].trim(), `${path.relative(REPO, file)} 有 ${key}`);
  }
});

test('[L3] 自定义模型的占位示例是现行模型 id', () => {
  const textarea = sliceBlock(html, '<textarea id="cfgExtraModels"', '</textarea>');
  assert.ok(textarea, '切到了自定义模型输入框');
  assert.doesNotMatch(textarea, /claude-opus-4-8/);
  // The example a person reads is the one of the language files; it names no model that could grow old.
  assert.match(textarea, /data-i18n-attr="placeholder:settings\.extraModelsPlaceholder"/);
  for (const locale of ['zh-CN', 'en-US']) assert.doesNotMatch(JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', locale + '.json'), 'utf8'))['settings.extraModelsPlaceholder'], /claude-/);
});

test('[L4] ctxWindowGuess 的注释与返回值一致', () => {
  const src = fs.readFileSync(path.join(PUBLIC, 'js', 'chat-render-primitives.js'), 'utf8');
  const fn = functionBlock(src, 'ctxWindowGuess');
  assert.ok(fn.length > 500, '切到了 ctxWindowGuess');
  const guess = vm.runInNewContext('(' + fn + ')');
  for (const model of ['deepseek-chat', 'deepseek-reasoner', 'kimi-k3-256k', 'claude-haiku-4-5']) assert.equal(guess(model) >= 1000000, true, `${model} 兜底 ≥ 1M`);
  const stale = fn.split(/\r?\n/).filter(line => /return 1000000;/.test(line) && /=\s*128K|=\s*256K/.test(line));
  assert.deepEqual(stale, [], '返回 1M 的分支不再在注释里写 128K / 256K');
});
