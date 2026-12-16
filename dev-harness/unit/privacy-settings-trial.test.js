#!/usr/bin/env node
'use strict';

// 3.1 发布前（设置 → 权限与安全 → 隐私 →「试一段文字」）：试验结果给人看的那一层。
// 修前：样本里直接印内部代号 [[RUYI_PVT:EMAIL:<32 位 hex>]]，命中行印 `/ · 3–27 · EMAIL · builtin.email`，
// 草稿与已保存设置一模一样时也说「规则尚未保存」。这里钉 js/privacy-settings.js 的两个纯函数（真模块，import 进来）：
//   ① privacyTrialView：代号拆成 mask 段（只带类别，不带 hex）、命中按类别计数、技术行（位置/区间/类别码/规则编号）单列；
//   ② privacyTrialStatusKey：「尚未保存」只给草稿；四个键在两份目录里都在，措辞与「是不是草稿」对得上。
// 界面接线（折叠的技术细节、页脚随滚动换人）由 dev-harness/privacy-settings-ux.browser.e2e.js 在真浏览器里钉。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PUBLIC = path.resolve(__dirname, '..', '..', 'ruyi-workbench', 'app', 'public');
const MODULE_PATH = path.join(PUBLIC, 'js', 'privacy-settings.js');
let modulePromise;
const load = () => (modulePromise ||= import(pathToFileURL(MODULE_PATH).href));
const catalog = lang => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', lang + '.json'), 'utf8'));
const token = (category, seed) => `[[RUYI_PVT:${category}:${seed.repeat(32).slice(0, 32)}]]`;

describe('privacy-settings 试验结果', () => {
  it('① 代号换成只带类别的 mask 段，原样文字照留，段里不再出现内部代号', async () => {
    const { privacyTrialView } = await load();
    const view = privacyTrialView({
      protectedSample: `邮箱：${token('EMAIL', 'a')}；电话 ${token('PHONE', 'b')}${token('EMAIL', 'c')} 结束`,
      matches: [],
    });
    assert.deepEqual(view.segments, [
      { kind: 'text', text: '邮箱：' }, { kind: 'mask', category: 'EMAIL' },
      { kind: 'text', text: '；电话 ' }, { kind: 'mask', category: 'PHONE' }, { kind: 'mask', category: 'EMAIL' },
      { kind: 'text', text: ' 结束' },
    ]);
    assert.ok(view.segments.every(segment => !JSON.stringify(segment).includes('RUYI_PVT')));
    assert.ok(view.segments.every(segment => !/[a-f0-9]{32}/.test(JSON.stringify(segment))), 'mask 段不带 hex');
  });

  it('① 不认识的类别给空串（界面写「其他敏感信息」）；不完整的代号是普通文字', async () => {
    const { privacyTrialView } = await load();
    const view = privacyTrialView({ protectedSample: `${token('FUTURE', 'd')}|[[RUYI_PVT:EMAIL:abc]]`, matches: [{ category: 'FUTURE', start: 0, end: 5, ruleIds: ['x'] }] });
    assert.deepEqual(view.segments, [{ kind: 'mask', category: '' }, { kind: 'text', text: '|[[RUYI_PVT:EMAIL:abc]]' }]);
    assert.deepEqual(view.hits, [{ category: '', count: 1 }]);
  });

  it('① 命中按类别计数（按首次出现排），位置/区间/类别码/规则编号只进技术行', async () => {
    const { privacyTrialView } = await load();
    const view = privacyTrialView({
      protectedSample: 'x',
      matches: [
        { pointer: '', start: 3, end: 27, category: 'EMAIL', ruleIds: ['builtin.email'] },
        { pointer: '/customer/id', start: 0, end: 18, category: 'INTERNAL', ruleIds: ['example-customer'] },
        { pointer: '', start: 40, end: 64, category: 'EMAIL', ruleIds: ['scope.learned-exact', 'builtin.email'] },
      ],
    });
    assert.deepEqual(view.hits, [{ category: 'EMAIL', count: 2 }, { category: 'INTERNAL', count: 1 }]);
    assert.deepEqual(view.technical, [
      '/ · 3–27 · EMAIL · builtin.email',
      '/customer/id · 0–18 · INTERNAL · example-customer',
      '/ · 40–64 · EMAIL · scope.learned-exact, builtin.email',
    ]);
    assert.ok(!JSON.stringify(view.hits).includes('builtin') && !JSON.stringify(view.hits).includes('scope.'), '计数行不带规则编号');
  });

  it('① 坏输入不抛：缺字段、非数组、非整数区间都落成可读的占位', async () => {
    const { privacyTrialView } = await load();
    assert.deepEqual(privacyTrialView(null), { segments: [], hits: [], technical: [] });
    assert.deepEqual(privacyTrialView({ protectedSample: 7, matches: 'x' }), { segments: [], hits: [], technical: [] });
    const view = privacyTrialView({ protectedSample: '', matches: [{ start: 'a', end: -1, ruleIds: [1, ''] }, null] });
    assert.deepEqual(view.technical, ['/ · ?–? · ? · ?', '/ · ?–? · ? · ?']);
    assert.deepEqual(view.hits, [{ category: '', count: 2 }]);
  });

  it('② 「尚未保存」只给草稿：四种组合各有自己的键，两份目录都在，措辞对得上', async () => {
    const { privacyTrialStatusKey } = await load();
    assert.equal(privacyTrialStatusKey(true, true), 'privacy.tested');
    assert.equal(privacyTrialStatusKey(true, false), 'privacy.testedSaved');
    assert.equal(privacyTrialStatusKey(false, true), 'privacy.noMatches');
    assert.equal(privacyTrialStatusKey(false, false), 'privacy.noMatchesSaved');
    const zh = catalog('zh-CN'), en = catalog('en-US');
    for (const key of ['privacy.tested', 'privacy.noMatches']) {
      assert.match(zh[key], /尚未保存/, 'zh 草稿措辞 ' + key);
      assert.match(en[key], /not been saved/, 'en 草稿措辞 ' + key);
    }
    for (const key of ['privacy.testedSaved', 'privacy.noMatchesSaved']) {
      assert.doesNotMatch(zh[key], /尚未保存/, 'zh 已保存措辞 ' + key);
      assert.doesNotMatch(en[key], /not been saved/, 'en 已保存措辞 ' + key);
      assert.match(zh[key], /已保存的设置/);
      assert.match(en[key], /saved settings/);
    }
  });

  it('② 新增的人话键在两份目录里成对存在，且不含内部代号', async () => {
    const zh = catalog('zh-CN'), en = catalog('en-US');
    for (const key of ['privacy.masked', 'privacy.categoryUnknown', 'privacy.hitCount.one', 'privacy.hitCount.other', 'privacy.trialTechnical',
      'privacy.trialTechnicalHelp', 'privacy.unsavedElsewhere', 'privacy.ruleEntryPendingElsewhere']) {
      assert.equal(typeof zh[key], 'string', 'zh ' + key);
      assert.equal(typeof en[key], 'string', 'en ' + key);
      assert.ok(!zh[key].includes('RUYI_PVT') && !en[key].includes('RUYI_PVT'), key);
    }
    assert.equal(zh['privacy.masked'].replace('{{category}}', zh['privacy.category.EMAIL']), '«已保护：邮箱»');
    for (const category of ['INTERNAL', 'CREDENTIAL', 'EMAIL', 'PHONE', 'IDENTITY', 'PAYMENT', 'PATH']) {
      assert.equal(typeof zh['privacy.category.' + category], 'string');
      assert.equal(typeof en['privacy.category.' + category], 'string');
    }
  });
});
