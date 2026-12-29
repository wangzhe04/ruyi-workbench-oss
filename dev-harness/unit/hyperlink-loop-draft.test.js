'use strict';
// The three loop options beside "Ask AI for a loop" in the interval panel of hyperlink-actions.js:
// defaults keep the sentence verbatim, set fields only add their own natural clause, the frame count
// is a clamped 0-30 integer that understands full-width digits, and a new take resets all three.
require('../lib/self-isolate-home.js');
const { test, before, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');

const page = openPage();
const { document } = page;
let mountIntervals, i18n;
const hosts = [];

const itemA = { ref: 'rlink:' + 'a'.repeat(32) + ':0', run: 'a'.repeat(32), frames: 90, fps: 30, operation: 'kimodo_generate', state: 'done' };
const itemB = { ref: 'rlink:' + 'b'.repeat(32) + ':0', run: 'b'.repeat(32), frames: 60, fps: 30, operation: 'kimodo_generate', state: 'done' };

const LOCALES = ['zh-CN', 'en-US'];
const joiner = locale => (locale === 'zh-CN' ? '' : ' ');
function wording(locale, item, extra = []) {
  const ref = item.ref, end = item.frames;
  if (!extra.length) return locale === 'zh-CN'
    ? `请核对 HyperLink 原始动作 ${ref} 的源帧 [0, ${end})，分析首尾支撑和速度差，建议保留位移或原地循环。待我确认后再用 motion_loop 生成独立版本，并报告闭合前后误差。`
    : `Review source frames [0, ${end}) in HyperLink clip ${ref}. Check support and endpoint velocity gaps. Recommend a traveling or in-place loop. Wait for my confirmation before using motion_loop to create a separate version and report closure errors before and after.`;
  const tail = extra.join(joiner(locale));
  return locale === 'zh-CN'
    ? `请核对 HyperLink 原始动作 ${ref} 的源帧 [0, ${end})，分析首尾支撑和速度差，建议保留位移或原地循环。${tail}待我确认后再用 motion_loop 生成独立版本，并报告闭合前后误差。`
    : `Review source frames [0, ${end}) in HyperLink clip ${ref}. Check support and endpoint velocity gaps. Recommend a traveling or in-place loop. ${tail} Wait for my confirmation before using motion_loop to create a separate version and report closure errors before and after.`;
}
function clauses(locale) {
  return locale === 'zh-CN' ? {
    travel: '循环请保留位移。', inPlace: '循环请做成原地模式，去掉位移。',
    trim: n => `首尾两端最多各挪动 ${n} 帧。`,
    left: '请固定左脚作为支撑脚。', right: '请固定右脚作为支撑脚。', both: '两只脚都要固定。',
  } : {
    travel: 'Keep the travel in the loop.', inPlace: 'Make it an in-place loop without travel.',
    trim: n => `Allow shifting either endpoint by at most ${n} frames.`,
    left: 'Keep the left foot fixed.', right: 'Keep the right foot fixed.', both: 'Keep both feet fixed.',
  };
}

before(async () => {
  i18n = await page.load('i18n.js');
  await i18n.setLocale('zh-CN');
  ({ mountIntervals } = await page.load('hyperlink-actions.js'));
});
afterEach(() => { for (const host of hosts.splice(0)) host.remove(); });

function mount(item = itemA, host = document.createElement('div'), drafts = [], queries = []) {
  if (!host.parentNode) { document.body.append(host); hosts.push(host); }
  const ctx = { signal: new AbortController().signal, draft: value => drafts.push(value),
    query: async (...args) => { queries.push(args); return { ok: true }; } };
  mountIntervals(host, item, ctx, () => true);
  const wrap = host.querySelector('[data-loop-options]');
  assert.ok(wrap, 'the three loop controls render');
  const mode = wrap.querySelector('[name="loopMode"]');
  const trim = wrap.querySelector('[name="loopTrim"]');
  const foot = wrap.querySelector('[name="loopFoot"]');
  const ask = page.button(i18n.t('hl.askLoop'), wrap);
  assert.ok(mode && trim && foot && ask, 'two selects, the frame field and the loop button exist');
  return { host, wrap, mode, trim, foot, ask, drafts, queries };
}

test('all defaults: verbatim original sentence in zh-CN and en-US, labelled controls, nothing starts', async () => {
  for (const locale of LOCALES) {
    await i18n.setLocale(locale);
    const view = mount();
    assert.equal(view.mode.value, '');
    assert.equal(view.trim.value, '');
    assert.equal(view.foot.value, '');
    for (const [control, key] of [[view.mode, 'hl.loopMode'], [view.trim, 'hl.loopTrim'], [view.foot, 'hl.loopFoot']]) {
      assert.equal(control.getAttribute('aria-label'), i18n.t(key));
      const label = control.closest('label');
      assert.ok(label && label.classList.contains('hl-field') && label.textContent.includes(i18n.t(key)), key + ' has a visible label');
    }
    assert.equal(view.ask.type, 'button');
    assert.equal(view.ask.textContent, i18n.t('hl.askLoop'));
    view.ask.click();
    assert.deepEqual(view.drafts, [wording(locale, itemA)]);
    assert.deepEqual(view.queries, [], 'no project query is sent');
    assert.deepEqual(page.calls, [], 'no request is sent to the server');
  }
});

test('each grid on its own and all three together add only their own words in both languages', async () => {
  for (const locale of LOCALES) {
    await i18n.setLocale(locale);
    const c = clauses(locale);
    const cases = [
      [v => page.choose(v.mode, 'travel'), [c.travel]],
      [v => page.choose(v.mode, 'inPlace'), [c.inPlace]],
      [v => page.type(v.trim, '5'), [c.trim(5)]],
      [v => page.choose(v.foot, 'left'), [c.left]],
      [v => page.choose(v.foot, 'right'), [c.right]],
      [v => page.choose(v.foot, 'both'), [c.both]],
      [v => { page.choose(v.mode, 'inPlace'); page.type(v.trim, '12'); page.choose(v.foot, 'both'); },
        [c.inPlace, c.trim(12), c.both]],
      [v => { page.choose(v.mode, 'travel'); page.type(v.trim, '0'); page.choose(v.foot, 'right'); },
        [c.travel, c.trim(0), c.right]],
    ];
    for (const [fill, extra] of cases) {
      const view = mount();
      fill(view);
      view.ask.click();
      assert.deepEqual(view.drafts, [wording(locale, itemA, extra)]);
      assert.equal(view.queries.length, 0);
      assert.equal(page.calls.length, 0);
    }
  }
});

test('frame count: integers only, clamped to 0-30, full-width digits accepted, empty stays AI-decides', async () => {
  for (const locale of LOCALES) {
    await i18n.setLocale(locale);
    const c = clauses(locale);
    const cases = [
      ['0', '0'], ['30', '30'], ['31', '30'], ['999', '30'], ['-5', '0'], ['-３', '0'],
      ['０', '0'], ['１２', '12'], ['３５', '30'], ['1.5', '1'], ['abc', ''], ['', ''],
    ];
    for (const [typed, value] of cases) {
      const view = mount();
      page.type(view.trim, typed);
      assert.equal(view.trim.value, value, `typed ${JSON.stringify(typed)}`);
      view.ask.click();
      const expected = value === '' ? wording(locale, itemA) : wording(locale, itemA, [c.trim(Number(value))]);
      assert.deepEqual(view.drafts, [expected], `sentence for ${JSON.stringify(typed)}`);
      assert.equal(view.queries.length, 0);
      assert.equal(page.calls.length, 0);
    }
  }
});

test('switching to another take or closing and reopening the panel resets all three to defaults', async () => {
  for (const locale of LOCALES) {
    await i18n.setLocale(locale);
    const first = mount(itemA);
    page.choose(first.mode, 'inPlace');
    page.type(first.trim, '８');
    page.choose(first.foot, 'left');
    first.ask.click();
    assert.equal(first.drafts.length, 1);
    const firstSentence = first.drafts[0];
    assert.notEqual(firstSentence, wording(locale, itemA));

    // A take switch in the window replaces the pane and mounts a fresh interval panel for the new item.
    first.host.replaceChildren();
    const second = mount(itemB, first.host, first.drafts, first.queries);
    assert.ok(!first.mode.isConnected && !first.trim.isConnected && !first.foot.isConnected, 'old controls are gone');
    assert.equal(second.mode.value, '');
    assert.equal(second.trim.value, '');
    assert.equal(second.foot.value, '');
    second.ask.click();
    assert.deepEqual(second.drafts, [firstSentence, wording(locale, itemB)]);

    // Close and reopen: another fresh panel starts at defaults and old detached controls cannot change it.
    page.type(first.trim, '20');
    const reopened = mount(itemA);
    reopened.ask.click();
    assert.deepEqual(reopened.drafts, [wording(locale, itemA)]);
    assert.equal(reopened.queries.length, 0);
    assert.equal(page.calls.length, 0);
  }
});
