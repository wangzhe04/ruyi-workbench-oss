'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildVolatileParts } = require('../../ruyi-workbench/app/server.js');

for (const locale of ['zh-CN', 'en-US']) {
  test('selected skills provide relevant text without a step protocol (' + locale + ')', () => {
    const entries = ['Some guidance. '.repeat(500), 'Use helper.md'].map((detail, i) => ({
      kind: 'skill', id: 'guide-' + i, name: 'Guide', dir: 'C:/guides/' + i, detail, sessionSelected: true,
    }));
    const prompt = buildVolatileParts({}, [], {}, { locale }, '', entries, [], null, null, null, [], {}, { skillChars: 100 });
    assert.match(prompt, /\[guide-0\] PARTIAL/);
    assert.match(prompt, /\[guide-1\]\nUse helper\.md/);
    assert.match(prompt, locale === 'zh-CN' ? /缺少必要信息时再用 skill_read/ : /skill_read only for missing information/);
    assert.match(prompt, locale === 'zh-CN' ? /不能当工具调用/ : /Never call them as tools/);
    assert.doesNotMatch(prompt, /ONE AT A TIME|skill_step|逐项检查|Review each session selection/);
  });
}
