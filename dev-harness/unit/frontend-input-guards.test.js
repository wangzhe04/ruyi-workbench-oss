#!/usr/bin/env node
'use strict';

// 前端 bug 扫查批:三处「写错一个字符就静默失效」的前端小锁。
//
//   ① 输入法组合守卫:中文输入法选字时按回车/Esc,keydown 照样派发(isComposing=true,keyCode=229)。
//      文本框上的「回车提交 / Esc 关闭」不认这一条,就会把半截拼音当命令执行、提交、或把整个浮层关掉。
//      这是结构性判据(处理器挂在各模块的 DOM 接线里,运行时拿不到),所以按 source-slice 切出处理器体来断言;
//      另有一道发现式扫描:public/ 下任何新写的 `key === 'Enter'` 要么自带守卫,要么是按钮类控件的
//      Enter/空格激活、或 Ctrl/⌘+Enter 组合键,否则红。
//   ② 工作流「提议池」两处的 i18n 插值名必须与语言包占位符一致({{iters}})—— 语言包是运行时 JSON,直接读值。
//   ③ 已决行的任务摘要把空白压成一个空格:正则是 /\s+/,不是 /s+/(后者把字母 s 换成空格)。
//   ④ 全局快捷键:Esc 不误停回合、Ctrl+K 不在别的弹窗底下开面板。

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { bracedBlock, sliceBlock } = require('../lib/source-slice');

const { PUBLIC } = require('../lib/page-dom');
const read = rel => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');

const IME_GUARD = /isComposing[\s\S]*keyCode\s*[!=]==\s*229|keyCode\s*[!=]==\s*229[\s\S]*isComposing/;

// [文件, 处理器起点标记, 终点标记?] —— 无终点时切该处理器的函数体(起点之后第一个 { 的配对 });
// 守卫写在分支条件里的(全局 Esc),用 sliceBlock 切到给定终点。
const GUARDED_HANDLERS = [
  ['app.js', "$('paletteInput').addEventListener('keydown', e =>"],                 // 命令面板:回车执行
  ['app.js', "else if (e.key === 'Escape'", '{'],                                     // 全局 Esc:关模态/停回合
  ['js/navigation-controls.js', "inp.addEventListener('keydown', e =>"],             // 会话重命名
  ['js/navigation-controls.js', "custom.addEventListener('keydown', e =>"],          // 上下文窗口自定义上限
  ['js/skills-memory.js', "search.addEventListener('keydown', event =>"],            // 技能搜索
  ['js/look-settings.js', "listen(search, 'keydown', event =>"],                     // 设置搜索
  ['js/workspace-preferences.js', "input.addEventListener('keydown', e =>"],         // 粘贴工作区路径
  ['js/provider-settings.js', "addInput.addEventListener('keydown', e =>"],          // 设置里加工作区
  ['js/onboarding-wizard.js', 'pathInput.onkeydown = e =>'],                          // 首启向导路径
  ['js/popover.js', 'const onKey = e =>'],                                            // 浮层 Esc
  ['js/steward-chips.js', 'menu.onkeydown = event =>'],                               // 管家菜单(焦点可在搜索框)
  ['js/look-works.js', "input.addEventListener('keydown',e =>"],                   // 作品架搜索
  ['js/motion-drag-timeline.js', "input.addEventListener('keydown',e=>"],             // 时间轴帧号
  ['js/motion-drag.js', "window.addEventListener('keydown',e=>"],                     // 拖动中的回车/Esc
];

describe('输入法组合守卫', () => {
  for (const [file, marker, end] of GUARDED_HANDLERS) {
    it(`${file} · ${marker}`, () => {
      const src = read(file);
      assert.ok(src.includes(marker), `标记在源码里找不到:${marker}`);
      const block = end ? sliceBlock(src, marker, end) : bracedBlock(src, marker);
      assert.ok(block.length > 20, `切到了处理器(${block.length} 字)`);
      assert.match(block, IME_GUARD, `${file} 这一处缺 isComposing / keyCode 229 守卫`);
    });
  }

  it('public/ 下每一处 key === \'Enter\' 都带守卫,或属于按钮激活/组合键', () => {
    const files = ['app.js', ...fs.readdirSync(path.join(PUBLIC, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)];
    const guardedStarts = new Map();
    for (const [file, marker, end] of GUARDED_HANDLERS) {
      if (end) continue; // 分支条件式守卫只管那一分支,不代表整段处理器
      const src = read(file);
      const at = src.indexOf(marker);
      const block = bracedBlock(src, marker);
      if (at >= 0 && block) (guardedStarts.get(file) || guardedStarts.set(file, []).get(file)).push([at, at + block.length]);
    }
    const offenders = [];
    for (const file of files) {
      const src = read(file);
      const re = /key\s*===\s*'Enter'/g;
      let m;
      while ((m = re.exec(src))) {
        const lineStart = src.lastIndexOf('\n', m.index) + 1;
        const lineEnd = src.indexOf('\n', m.index);
        const line = src.slice(lineStart, lineEnd < 0 ? src.length : lineEnd);
        if (/isComposing/.test(line)) continue;                                   // 同一行自带守卫
        if (/'Enter'\s*\|\|\s*\w+\.key\s*===\s*' '/.test(line)) continue;       // 按钮类控件的 Enter/空格激活
        if (/ctrlKey|metaKey/.test(line)) continue;                               // Ctrl/⌘+Enter 组合键
        if ((guardedStarts.get(file) || []).some(([a, b]) => m.index >= a && m.index <= b)) continue; // 处理器顶部统一守卫
        if (/steward-chips\.js$/.test(file) && /return\s+Boolean\(event\)/.test(line)) continue;       // isSubmitEnter 本体(同行判 isComposing)
        offenders.push(`${file}: ${line.trim().slice(0, 120)}`);
      }
    }
    assert.deepEqual(offenders, [], '新写的回车处理器要加 `e.isComposing || e.keyCode === 229` 守卫');
  });
});

// 组合根 app.js 进不了 Node：把那一个 keydown 处理器原样切出来，配上记账的假件跑它的行为。
describe('全局快捷键（app.js）', () => {
  function press(event, { open = [], covered = false, shows = '', streaming = true, prompt = false, sideOpen = false, beside = false } = {}) {
    const block = bracedBlock(read('app.js'), "window.addEventListener('keydown', e =>");
    assert.ok(block.length > 400, '切到了处理器');
    const did = [], note = name => (...args) => { did.push(name + (args.length && typeof args[0] === 'string' ? ':' + args[0] : '')); };
    let handler = null;
    vm.runInNewContext(block + ');', {
      window: { addEventListener: (type, fn) => { handler = fn; } },
      document: {
        querySelectorAll: () => open,
        querySelector: selector => (selector === '.app-shell.tools-open' ? (sideOpen ? {} : null) : shows && selector.includes(shows) ? {} : /^#paletteModal ~ |^\.modal-backdrop:not/.test(selector) ? (covered ? {} : null) : { classList: { contains: () => false } }),
      },
      state: { streaming }, escBelongsToOtherField: () => false, exitRightFullscreen: () => false,
      isNextLook: () => sideOpen || beside, threadBeside: () => beside,
      $: id => id === 'lookShutBtn' ? { getClientRects: () => [{}], click: note('closeSide') } : null,
      escapePrompt: () => { did.push('escapePrompt'); return prompt; },
      openPalette: note('openPalette'), startFromRail: note('startFromRail'), closeModal: note('closeModal'), closeToolDrawer: note('closeToolDrawer'), escStop: note('escStop'), openModal: note('openModal'),
    });
    handler({ preventDefault() { did.push('preventDefault'); }, target: null, ...event });
    return did.filter(name => name !== 'escapePrompt');
  }
  const esc = { key: 'Escape' };
  it('Esc：小窗或刚收走的窗口用掉了这一下，就不停回合；按住不放的那一串也不停；单独一下交给 esc-stop.js（先说一句，再按才停）', () => {
    assert.deepEqual(press(esc, { prompt: true }), []);
    assert.deepEqual(press(esc, { sideOpen: true }), ['closeSide']);
    assert.deepEqual(press(esc, { sideOpen: true, prompt: true }), []);
    assert.deepEqual(press(esc, { sideOpen: true, beside: true }), ['closeSide'], '管家旁边的线程：先收它的成果／过程');
    assert.deepEqual(press(esc, { beside: true, streaming: false }), [], '线程自己由 js/thread-beside.js 收，不在这里再收一次');
    assert.deepEqual(press({ ...esc, repeat: true }), []);
    assert.deepEqual(press(esc), ['escStop']);
    assert.deepEqual(press(esc, { open: [{ id: 'helpModal' }], prompt: true }), ['closeModal:helpModal'], '开着的弹窗在最上面');
  });
  it('Ctrl+K：别的弹窗盖在上面时面板不在底下打开（也不让浏览器接手这个键）；没盖着照旧', () => {
    assert.deepEqual(press({ key: 'k', ctrlKey: true }, { covered: true }), ['preventDefault']);
    assert.deepEqual(press({ key: 'k', ctrlKey: true }), ['preventDefault', 'openPalette']);
  });
  it('看大图、看放大的流程图时，Ctrl+K 与 Ctrl+N 都不在底下动手；开着弹窗时 Ctrl+N 不在它底下换线程', () => {
    for (const [cls, file] of [['.attachment-viewer-backdrop', 'js/chat-static-renderer.js'], ['.mermaid-lightbox', 'js/mermaid-runtime.js']]) {
      assert.ok(read(file).includes(`'${cls.slice(1)}'`), cls + ' 是那一层真用的类名');
      for (const key of ['k', 'n']) assert.deepEqual(press({ key, ctrlKey: true }, { shows: cls }), ['preventDefault'], key + ' ' + cls);
    }
    assert.deepEqual(press({ key: 'n', ctrlKey: true }, { covered: true }), ['preventDefault']);
    assert.deepEqual(press({ key: 'n', ctrlKey: true }), ['preventDefault', 'startFromRail']);
  });
  it('Ctrl+K 那条选择器认得的正是「排在面板后面的弹窗」：静态弹窗都是面板的兄弟，设置页在它前面', () => {
    const html = read('index.html');
    const at = [...html.matchAll(/^    <div class="modal-backdrop[^"]*" id="(\w+)">/gm)].map(m => m[1]);
    assert.equal(at.length, (html.match(/class="modal-backdrop/g) || []).length, '全都直接挂在 body 下');
    assert.deepEqual([at.indexOf('settingsModal') < at.indexOf('paletteModal'), at.indexOf('helpModal') > at.indexOf('paletteModal')], [true, true]);
  });
});

describe('工作流提议池', () => {
  it('workflow.pool.cost 的调用点都按语言包占位符 {{iters}} 传参', () => {
    for (const locale of ['zh-CN', 'en-US']) {
      const table = JSON.parse(read(`locales/${locale}.json`));
      assert.match(String(table['workflow.pool.cost'] || ''), /\{\{iters\}\}/, `${locale} 语言包占位符`);
    }
    let sites = 0;
    for (const file of ['js/workbench.js', 'js/agent-workflows.js']) {
      const src = read(file);
      let from = 0;
      for (;;) {
        const at = src.indexOf("t('workflow.pool.cost', {", from);
        if (at < 0) break;
        const marker = "t('workflow.pool.cost', ";
        const params = bracedBlock(src.slice(at), marker).slice(marker.length);
        assert.match(params, /^\{\s*iters:/, `${file} 的 workflow.pool.cost 传的是 ${params}`);
        sites += 1;
        from = at + 1;
      }
    }
    assert.ok(sites >= 2, `两处提议卡都找到了(${sites})`);
  });

  it('已决行压空白用 /\\s+/,public/ 里不再有 /s+/ 这种漏了反斜杠的正则', () => {
    const files = ['app.js', ...fs.readdirSync(path.join(PUBLIC, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)];
    const bad = files.filter(file => /\.replace\(\/s\+\/g/.test(read(file)));
    assert.deepEqual(bad, []);
    // 行为本身:同一条正则对多行任务文本的效果
    const task = 'check  sources\n\tand  tests';
    assert.equal(task.replace(/\s+/g, ' '), 'check sources and tests');
  });
});
