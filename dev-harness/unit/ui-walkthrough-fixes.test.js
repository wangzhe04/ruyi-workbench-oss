#!/usr/bin/env node
'use strict';

// 新用户走查（Use2）界面修复的纯函数与静态契约快通道。真浏览器那一半由走查时在 Use3 工作台逐条看过；
// 这里钉住不依赖浏览器的部分：
//   · toolCardName：留在 `tool_call` 上的调用（目标或参数读不出来）显示它想调的那个工具名；
//   · artifacts：已不存在的产物被去掉，正文点名且目录里确有其物的交付物被并入（纯函数，目录实况由调用方给）；
//   · preferredClip：动作库首开不落在失败的候选上，取最新一条完成且未失败的；
//   · schedulerIsOn / stewardIsOn / readScheduleTasks：功能关着（或配置没到）就不去问 409 的接口；
//   · 新文案键两语言齐全、英文零中文、docs/i18n 镜像逐字节相同。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const PUBLIC = path.join(ROOT, 'ruyi-workbench', 'app', 'public');
const JS = path.join(PUBLIC, 'js');
const read = file => fs.readFileSync(file, 'utf8');

// 这些前端模块在加载时碰 window/document（state.js 挂 window.state）。给一个最小的宿主就够 import。
globalThis.window = globalThis.window || globalThis;
globalThis.document = globalThis.document || { documentElement: { setAttribute() {} }, addEventListener() {}, getElementById: () => null };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
globalThis.addEventListener = globalThis.addEventListener || (() => {});
const load = name => import(pathToFileURL(path.join(JS, name)).href);

describe('toolCardName：失败的 tool_call 卡显示想调的工具', () => {
  it('留在 tool_call 上的调用取 input.name；其它卡与取不到时保持原名', async () => {
    const { toolCardName } = await load('chat-render-primitives.js');
    assert.equal(toolCardName('tool_call', { name: 'read', arguments: {} }), 'read');
    assert.equal(toolCardName('tool_call', '{"name":" file_read "}'), 'file_read');
    assert.equal(toolCardName('tool_call', {}), 'tool_call');
    assert.equal(toolCardName('tool_call', null), 'tool_call');
    assert.equal(toolCardName('tool_call', { name: 'x'.repeat(200) }), 'tool_call');
    assert.equal(toolCardName('file_read', { name: 'other' }), 'file_read');
  });
});

describe('artifacts：去掉已不存在的、并入交付物', () => {
  const WORK = 'D:\\w\\work';
  const key = p => p.replace(/\\/g, '/').toLowerCase();
  const listing = (...names) => new Set(names.map(n => key(WORK + '\\' + n)));
  it('mentionedDeliverables 只认交付物扩展名，绝对路径与裸文件名都认，同轮去重', async () => {
    const { mentionedDeliverables } = await load('artifact-changes.js');
    const session = { messages: [
      { role: 'user', content: 'x.mp4' },
      { role: 'assistant', turnSummary: { turnSeq: 2 }, content: '见 [a](D:/w/work/a.mp4) 与 `sheet.png`，脚本 run.py 和 D:\\w\\work\\r.md；再说一次 sheet.png。bad.exe' },
    ] };
    const found = mentionedDeliverables(session).map(m => `${m.turnSeq}:${m.ref}`);
    assert.deepEqual(found.sort(), ['2:D:/w/work/a.mp4', '2:D:\\w\\work\\r.md', '2:sheet.png'].sort());
  });
  it('相对工作目录、带文件夹的写法也认：反引号里可以有空格，.. 与网址不认', async () => {
    const { mentionedDeliverables, resolveArtifactGroups, pathKey } = await load('artifact-changes.js');
    const session = { messages: [{ role: 'assistant', turnSummary: { turnSeq: 3 }, content: '已存到 `资料/门店业绩分析.xlsx`，另有 资料\\周会纪要_2026-12-18.docx、`资料/Q3 报告.pdf` 和 ./out/a.csv。不在：`../secret.pdf`、https://x.com/资料/web.pdf' }] };
    const mentions = mentionedDeliverables(session);
    const listings = new Map([[pathKey(WORK + '\\资料'), listing('资料\\门店业绩分析.xlsx', '资料\\周会纪要_2026-12-18.docx', '资料\\Q3 报告.pdf', '资料\\web.pdf')], [pathKey(WORK + '\\out'), listing('out\\a.csv')]]);
    const out = resolveArtifactGroups([], mentions, listings, WORK).flatMap(g => g.items.map(i => i.path)).sort();
    assert.deepEqual(out, ['out\\a.csv', '资料\\Q3 报告.pdf', '资料\\周会纪要_2026-12-18.docx', '资料\\门店业绩分析.xlsx'].map(n => WORK + '\\' + n).sort());
  });
  it('resolveArtifactGroups：缺失的产物被去掉，点名且确有其物的并入，目录读不出来时不下结论', async () => {
    const { resolveArtifactGroups, pathKey } = await load('artifact-changes.js');
    const groups = [{ turnSeq: 1, items: [
      { path: WORK + '\\gone.py', kind: 'other', turnSeq: 1 },
      { path: WORK + '\\kept.json', kind: 'other', turnSeq: 1 },
    ] }];
    const mentions = [
      { turnSeq: 2, ref: 'film.mp4' },            // 裸名，在工作目录里
      { turnSeq: 2, ref: 'claimed.png' },         // 模型说了但文件不在
      { turnSeq: 2, ref: WORK + '\\report.md' },  // 绝对路径，确有其物
    ];
    const listings = new Map([[pathKey(WORK), listing('kept.json', 'film.mp4', 'report.md')]]);
    const out = resolveArtifactGroups(groups, mentions, listings, WORK);
    const names = out.flatMap(g => g.items.map(i => `${g.turnSeq}:${i.path.split('\\').pop()}:${i.kind}`)).sort();
    assert.deepEqual(names, ['1:kept.json:other', '2:film.mp4:other', '2:report.md:md']);
    const unknown = resolveArtifactGroups(groups, mentions, new Map([[pathKey(WORK), null]]), WORK);
    assert.deepEqual(unknown.flatMap(g => g.items.map(i => i.path.split('\\').pop())).sort(), ['gone.py', 'kept.json']);
  });
});

describe('preferredClip：动作库首开不落在失败的候选上', () => {
  it('跳过 quality_gate 失败、分析失败和未完成的，全都不行才回第一条', async () => {
    const { preferredClip } = await load('hyperlink-model.js');
    const bad = { state: 'done', analysis: { status: 'failed' } };
    const gate = { state: 'done', quality_gate: 'fail' };
    const part = { state: 'partial' };
    const good = { state: 'done', quality_gate: 'pass', analysis: { status: 'measured' }, id: 'good' };
    const unevaluated = { state: 'done', quality_gate: 'not_evaluated', id: 'ne' };
    assert.equal(preferredClip([bad, gate, part, good, unevaluated]).id, 'good');
    assert.equal(preferredClip([bad, unevaluated]).id, 'ne');
    assert.equal(preferredClip([bad, gate]), bad);
    assert.equal(preferredClip([]), undefined);
  });
});

describe('关着的功能不被轮询', () => {
  it('开关与配置未到都不问；readScheduleTasks 关着时零请求', async () => {
    const { schedulerIsOn, stewardIsOn, readScheduleTasks } = await load('rail-pocket.js');
    assert.equal(schedulerIsOn(null), false);
    assert.equal(schedulerIsOn({}), false, '开机时 state.config 是空对象');
    assert.equal(schedulerIsOn({ schedulerEnabledV1: false }), false);
    assert.equal(schedulerIsOn({ schedulerEnabledV1: true }), true);
    assert.equal(stewardIsOn({ stewardEnabledV1: false }), false);
    assert.equal(stewardIsOn({ stewardEnabledV1: true }), true);
    let calls = 0;
    const api = async () => { calls += 1; return { tasks: [] }; };
    assert.deepEqual(await readScheduleTasks(api, { schedulerEnabledV1: false }), []);
    assert.equal(calls, 0);
    await readScheduleTasks(api, { schedulerEnabledV1: true });
    assert.equal(calls, 1);
  });
});

describe('新增文案键', () => {
  const KEYS = ['stepBar.stale', 'settings.steward.offNotice', 'settings.steward.offNoticeGo'];
  const zh = JSON.parse(read(path.join(PUBLIC, 'locales', 'zh-CN.json')));
  const en = JSON.parse(read(path.join(PUBLIC, 'locales', 'en-US.json')));
  it('两语言齐全、占位符一致、英文零中文', () => {
    for (const key of KEYS) {
      assert.ok(typeof zh[key] === 'string' && zh[key], `zh 缺 ${key}`);
      assert.ok(typeof en[key] === 'string' && en[key], `en 缺 ${key}`);
      const slots = value => (value.match(/\{\{\w+\}\}/g) || []).sort().join();
      assert.equal(slots(zh[key]), slots(en[key]), `${key} 占位符不一致`);
      assert.ok(!/[\u4e00-\u9fff]/.test(en[key]), `${key} 英文里有中文`);
    }
  });
  it('docs/i18n 镜像逐字节相同', () => {
    for (const lang of ['zh-CN', 'en-US']) {
      assert.equal(read(path.join(PUBLIC, 'locales', lang + '.json')), read(path.join(ROOT, 'docs', 'i18n', 'locales', lang + '.json')));
    }
  });
});

describe('接线（结构性判据）', () => {
  it('任务条在回合结束时重画并区分停更；管家关着点视角钮会广播；设置页关着时不提供停机', () => {
    assert.match(read(path.join(JS, 'session-experience.js')), /stepBar\.stale/);
    assert.match(read(path.join(JS, 'chat-stream-runtime.js')), /renderStepBar\(state\.currentSession && state\.currentSession\.todos\)/);
    assert.match(read(path.join(JS, 'app-frame.js')), /steward:unavailable/);
    assert.match(read(path.join(JS, 'steward-settings.js')), /cfgStop\.hidden = !enabled/);
    assert.match(read(path.join(JS, 'navigation-controls.js')), /i18n:change[\s\S]{0,200}buildSettingsJumpList/);
  });
});

describe('侧栏「它最后说」', () => {
  const load = name => import(require('url').pathToFileURL(path.join(JS, name)).href);
  it('写完答案又跑一次检查才收尾:答案仍是这一条的,不退回上一回合', async () => {
    const drawer = await load('steward-drawer.js');
    const answer = '合同审完了，有三处要改。'.repeat(12);
    const turnOf = (text, last) => ({ role: 'assistant', content: text, segments: [{ type: 'text', text }, ...(last ? [{ type: 'tool', name: 'powershell_run' }] : [])] });
    assert.equal(drawer.stewardLastDeliverable([turnOf('PDF 已导出。'), turnOf(answer, true)]), answer);
    assert.equal(drawer.stewardLastDeliverable([turnOf('PDF 已导出。'), turnOf('我去查一下。', true)]), 'PDF 已导出。');
  });
  it('文件名和小数里的点不断句', async () => {
    const { lastSaySentences } = await load('steward-drawer.js');
    assert.equal(lastSaySentences('已改 `周会记录.md`，共 3.5 页。第二句。第三句。第四句。'), '已改 `周会记录.md`，共 3.5 页。第二句。第三句。');
    assert.equal(lastSaySentences('Saved report.pdf. Second one. Third! Fourth.'), 'Saved report.pdf. Second one. Third!');
    // 3.3: the number of a list item is no end of a sentence; every item is one sentence with its number.
    assert.equal(lastSaySentences('Here is the answer.\n\n1. first\n2. second'), 'Here is the answer.\n\n1. first\n2. second');
    assert.equal(lastSaySentences('好了。\n\n1. 第一步\n2. 第二步。\n3. 第三步'), '好了。\n\n1. 第一步\n2. 第二步。');
    assert.equal(lastSaySentences('Step\n10. ten!\n11. eleven\n12. twelve'), 'Step\n10. ten!\n11. eleven');
    assert.equal(lastSaySentences('Done.\n\n- a\n- b'), 'Done.\n\n- a\n- b');
  });
});

describe('线程头的名字与右栏抽屉（走查 1、2）', () => {
  it('线程头走 threadShownTitle：占位不覆盖好名字，名字一到就换', async () => {
    const { rememberDisplayTitle, sessionHeadTitle } = await load('thread-facts.js');
    const store = new Map();
    const session = { id: 's1', title: '你好，你能帮我做什么？' };
    assert.equal(sessionHeadTitle(store, session, '未命名线程'), '你好，你能帮我做什么？');
    assert.equal(rememberDisplayTitle(store, 's1', '助手能力咨询'), true);
    assert.equal(sessionHeadTitle(store, session, '未命名线程'), '助手能力咨询');
    assert.equal(rememberDisplayTitle(store, 's1', 'New session'), false);   // 索引帧的占位不能把线程头打回去
    assert.equal(sessionHeadTitle(store, session, '未命名线程'), '助手能力咨询');
    assert.equal(sessionHeadTitle(new Map(), { id: 's2', title: 'New session' }, '未命名线程'), '未命名线程');
  });
  it('线程头只在 paintSessionTitle 一处写，thread.state 不再覆盖 session.title', () => {
    const src = read(path.join(JS, 'session-experience.js'));
    assert.ok(/function paintSessionTitle\(/.test(src));
    assert.ok(!/state\.currentSession\.title = data\.title/.test(src));
    assert.ok(!/\$\('sessionTitle'\)\.textContent = isUntitledTitle/.test(src));
  });
  it('在跑的线程行不印过期的「N 分钟前」', () => {
    const src = read(path.join(JS, 'steward-board.js'));
    assert.ok(/function railRowAgo\(row\)/.test(src));
    assert.ok(!/const ago = railAgoLabel\(row\.updatedAt\)/.test(src));
  });
  it('右栏抽屉只盖到输入区上沿（--side-clear）', () => {
    assert.ok(/\.app-shell \.tool-pane \{ bottom: var\(--side-clear, 0px\); \}/.test(read(path.join(PUBLIC, 'css', 'layout.css'))));
    assert.ok(/syncSideClearance/.test(read(path.join(JS, 'app-frame.js'))));
  });
});
