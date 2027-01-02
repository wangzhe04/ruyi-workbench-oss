'use strict';
// 4.0, the new look: three pages that said too much. Usage without alarm, a memory with nothing in it, the desktop control in the settings.
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { openPage } = require('../lib/page-dom');
const day = (date, inTok) => ({ date, inTok, outTok: 0 });
let usage = {}, memories = [];
const page = openPage({ api: url => (url.startsWith('/api/usage/') ? { ok: true, totals: { inTok: 5, outTok: 1, turns: 1 }, ...usage } : url.startsWith('/api/memory') ? { ok: true, memories, core: {} } : { ok: true }) });
const { document: doc } = page, $ = id => doc.getElementById(id);
let t, look;
before(async () => { page.fromIndex(); ({ t } = await page.load('i18n.js')); look = await page.load('look.js'); await (await page.load('i18n.js')).setLocale('en-US'); });
beforeEach(() => { doc.documentElement.setAttribute('data-look', 'next'); });

test('usage: a single day is a number, several are bars; one row is marked, so that it needs no bar', async () => {
  const { createUsageDashboardDomain } = await page.load('usage-dashboard.js'), dash = createUsageDashboardDomain(), show = async data => { usage = data; await $('usageRefreshBtn').onclick(); return $('usagePanel'); }; dash.bindUsageDashboard();
  let panel = await show({ byEngine: [{ engine: 'openai', inTok: 5 }], byProvider: [{ label: 'A', inTok: 3 }, { label: 'B', inTok: 2 }], byDay: [day('2027-01-02', 6)] });
  const bars = () => Boolean(panel.querySelector('.usage-trend svg'));
  assert.equal(bars(), false); assert.match(panel.querySelector('.usage-trend-cap').textContent, /2027-01-02.*6/); assert.deepEqual([...panel.querySelectorAll('.usage-group[data-kind]')].map(one => [one.dataset.kind, one.classList.contains('is-one')]), [['engine', true], ['provider', false]]);
  panel = await show({ byDay: [day('2027-01-01', 3), day('2027-01-02', 6)] }); assert.equal(bars(), true);
  doc.documentElement.removeAttribute('data-look'); panel = await show({ byDay: [day('2027-01-02', 6)] }); assert.equal(bars(), true, 'the old look is as it was');
});

test('a memory with nothing in it: one sentence and the way in; what was looked for is not taken away', async () => {
  const { createSkillsMemoryDomain } = await page.load('skills-memory.js'), { state } = await page.load('state.js'), i18n = await page.load('i18n.js'); state.currentSession = { id: 's', messages: [] }; memories = [];
  const domain = createSkillsMemoryDomain({ currentWorkspace: () => 'C:\\A' }); domain.bindSkillsMemory(); await domain.openMemoryToolbox();
  const box = $('tab-memory'), list = $('memoryToolboxList'), says = () => [box.classList.contains('is-none'), list.textContent];
  assert.deepEqual(says(), [true, t('memory.toolbox.none') + t('memory.toolbox.add')]);
  await i18n.setLocale('zh-CN'); globalThis.window.dispatchEvent(new Event('i18n:change')); assert.equal(list.textContent, t('memory.toolbox.none') + t('memory.toolbox.add')); await i18n.setLocale('en-US');
  const find = async word => { $('memoryToolboxSearch').value = word; $('memoryToolboxSearch').dispatchEvent(new Event('input')); };
  await find('tea'); assert.equal(says()[0], false, 'the field one types in stays'); $('memoryToolboxSearch').focus(); await find(''); assert.equal(says()[0], true); assert.equal(doc.activeElement, list.querySelector('button'), 'the field is gone: the keyboard is at the way in');
  doc.documentElement.removeAttribute('data-look'); doc.dispatchEvent(new Event(look.LOOK_EVENT)); assert.match(list.textContent, new RegExp(t('memory.toolbox.empty')), 'the old look is as it was');
  doc.documentElement.setAttribute('data-look', 'next'); memories = [{ id: 'm', name: 'Tea', description: 'green', type: 'user', scope: 'global' }]; await domain.openMemoryToolbox(); assert.equal(says()[0], false); assert.match(says()[1], /Tea/);
});

test('the desktop control: whether it runs in one sentence, and the switch says so at once', async () => {
  const { desktopState } = await page.load('look-settings-desktop.js'), health = detail => [{ id: 'desktop-control', ok: detail.startsWith('ready'), detail }], hint = (name, more) => t('health.item.desktop-control.hint.' + name, more);
  const says = (detail, more = {}, config = {}) => desktopState({ config, status: { health: health(detail), ...more } });
  assert.equal(says('ready: 108 desktop tools bridged'), hint('ready', { count: 108 })); assert.equal(says('unreachable: no answer'), hint('unreachable'));
  assert.equal(says('ready: 108 desktop tools bridged', {}, { desktopMcp: { enabled: false } }), hint('disabled'), 'switched off a moment ago');
  assert.equal(says('disabled: off', {}, { desktopMcp: { enabled: true } }), hint('preparing'), 'switched on a moment ago');
  assert.equal(says('not-installed: nothing', { desktopMcp: { probing: true } }), hint('preparing')); assert.equal(desktopState({}), hint('preparing'), 'nothing known yet');
  assert.equal(says('ready: 108 desktop tools bridged', {}, { allowDesktopTools: false }), t('look.desk.notAllowed'), 'it runs, but the AI may not use it'); assert.equal(says('unreachable: no answer', {}, { allowDesktopTools: false }), hint('unreachable'));
});

test('the desktop control: the command stands under "Advanced", and goes back where it was', async () => {
  const { desktopSettings } = await page.load('look-settings-desktop.js'), { createMoves } = await page.load('look-moves.js'), section = $('settingsSecDesktop'), was = section.innerHTML, went = [], visit = createMoves(doc);
  desktopSettings(visit, { config: {}, status: {} }, (...to) => went.push(to));
  assert.ok($('cfgDesktopMcpStatus').closest('.look-desk-more')); assert.equal(section.querySelector('.look-desk-more').open, false); assert.ok(!section.querySelector(':scope > .prov-hint'));
  section.querySelector('button').click(); assert.deepEqual(went, [['security', 'setcat_allowDesktopTools']]);
  visit.back(); assert.equal(section.innerHTML, was);
});

test('a request that was refused or not answered in time says so in words', async () => {
  const { createStateCards } = await page.load('turn-pieces.js'), { el } = await page.load('util.js'), cards = createStateCards({ el, t, tCount: t, humanizeToolName: name => name, permissionView: () => null });
  const says = note => cards.narrativeSemanticCard({ type: 'permission', status: 'denied', toolName: 'powershell_run', requestId: 'r', note }).querySelector('.narrative-state-note').textContent;
  assert.equal(says('permission prompt timed out'), t('narrative.reason.timedOut')); assert.equal(says('denied by user'), t('narrative.reason.denied')); assert.equal(says('the folder is not his'), 'the folder is not his');
});
