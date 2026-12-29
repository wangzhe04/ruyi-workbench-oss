'use strict';
// The steward's settings page (3.2.1): a new scheduled task never takes over the thread and the permission of the last one,
// a task keeps the thread it belongs to, the list says when it cannot be shown, an edited memory leaves the page alone, and
// the activity log speaks the time of this computer. The page module runs as it is, on the form of index.html.
process.env.TZ = 'Asia/Shanghai';
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { install, make, markup, tick, PUBLIC } = require('../lib/page-dom');
const load = name => import(pathToFileURL(path.join(PUBLIC, 'js', name)).href);
const texts = Object.fromEntries(['zh-CN', 'en-US'].map(name => [name, JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales', name + '.json'), 'utf8'))]));
let zh = texts['zh-CN'];
const t = (key, params = {}) => String(zh[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => params[name] ?? '');
const index = require('../lib/drawn-index.js').drawnIndex(PUBLIC);
const group = index.slice(index.indexOf('<section class="steward-settings-group" id="cfgStewardGroupSchedule"'));
const SCHEDULE = group.slice(0, group.indexOf('</section>') + '</section>'.length);
const $ = id => document.getElementById(id), form = name => $('cfgStewardSchedule' + name);
const refused = (code, message = code, params = {}) => Object.assign(new Error(JSON.stringify({ ok: false, error: { code, message, params } })), { status: 409 });
const TASK = { id: 'task_1', title: 'Weekly report', schedule: { kind: 'weekly', at: '18:30', days: [6], tz: 'local' }, payload: { kind: 'prompt', text: 'Write the report' },
  target: { mode: 'existing-session', sessionId: 'sess_old' }, autonomy: { permissionMode: 'auto' }, policy: { onMissed: 'skip', graceMinutes: 5 }, state: {}, nextRunAt: '2026-12-26T10:30:00.000Z' };

let page;
beforeEach(async () => {
  install();
  make('div', { id: 'stab-steward' }); make('div', { id: 'settingsModal' });
  markup(SCHEDULE);
  make('div', { id: 'cfgStewardMemoryPanel' }); make('div', { id: 'cfgStewardDecisions' });
  make('select', { id: 'cfgStewardDecisionsThread' }); make('input', { id: 'cfgStewardDecisionsDate' });
  const calls = [];
  const state = { config: { stewardEnabledV1: true, schedulerEnabledV1: true } };
  page = { calls, state, answers: {
    '/api/scheduler/tasks': () => ({ ok: true, tasks: [TASK] }),
    '/api/missions?limit=50': () => ({ ok: true, missions: [{ sessionId: 'sess_new', title: 'Newest thread' }] }),
    '/api/missions?sessionIds=sess_old': () => ({ ok: true, missions: [{ sessionId: 'sess_old', title: 'Old thread' }] }),
    '/api/playbooks': () => ({ ok: true, playbooks: [] }) } };
  const api = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push([options.method || 'GET', url, body]);
    const answer = page.answers[url];
    return answer ? answer(body) : { ok: true };
  };
  const { createStewardSettingsDomain } = await load('steward-settings.js');
  page.domain = createStewardSettingsDomain({ api, state, t });
  page.domain.bindStewardSettings();
});
const press = async (label, within = form('')) => { within.querySelectorAll('button').find(button => button.textContent === label).click(); await tick(); };
const submit = async () => { form('Form').dispatchEvent(new Event('submit')); await tick(); };
const openNew = async () => { form('NewBtn').click(); await tick(); };
const values = () => ({ title: form('Title').value, text: form('Text').value, kind: form('Kind').value, payload: form('PayloadKind').value, target: form('Target').value, permission: form('Permission').value,
  missed: form('OnMissed').value, grace: form('Grace').value, days: form('DaysBlock').querySelectorAll('input').filter(day => day.checked).length });

test('a new task starts empty after another one was edited or created', async () => {
  await openNew();
  const empty = values();
  form('CancelBtn').click();
  await page.domain.loadSchedule();
  await press(t('settings.steward.schedule.edit'));
  assert.equal(form('Title').value, 'Weekly report');
  assert.equal(form('Permission').value, 'auto');
  form('CancelBtn').click();
  await openNew();
  assert.deepEqual(values(), empty, 'after an edit that was given up');
  form('Title').value = 'Second'; form('Text').value = 'Say it'; form('PayloadKind').value = 'prompt'; form('Permission').value = 'auto';
  await submit();
  const created = page.calls.find(([method]) => method === 'POST')[2];
  assert.equal(created.title, 'Second');
  assert.deepEqual(created.target, { mode: 'new-session' });
  await openNew();
  assert.deepEqual(values(), empty, 'after one was created');
});

test('what is not filled in is named before anything is sent, a wrong cron line and a time that has passed too', async () => {
  const said = () => form('FormError').textContent, need = name => t('settings.steward.schedule.form.failed', { reason: t('settings.steward.schedule.form.needs.' + name) });
  try {
    for (const name of ['zh-CN', 'en-US']) {
      zh = texts[name];
      await openNew(); page.calls.length = 0;
      const tryIt = async expected => { await submit(); assert.equal(said(), expected); assert.doesNotMatch(said(), /required|title |schedule\.|\[/); };
      form('Title').value = ''; form('Text').value = ''; await tryIt(need('title'));
      form('Title').value = 'Report'; form('Kind').value = 'once'; form('Date').value = ''; await tryIt(need('date')); form('Date').value = '20261-01-01'; await tryIt(need('date'));
      form('Kind').value = 'weekly'; for (const day of form('DaysBlock').querySelectorAll('input')) day.checked = false; await tryIt(need('days'));
      form('Kind').value = 'monthly'; form('Dom').value = '45'; await tryIt(need('dayOfMonth')); form('Dom').value = ''; await tryIt(need('dayOfMonth'));
      form('Kind').value = 'daily'; form('At').value = ''; await tryIt(need('at'));
      form('At').value = '09:00'; await tryIt(need('text'));
      form('Text').value = 'Write it'; form('PayloadKind').value = 'prompt'; form('Target').value = 'existing-session'; form('SessionId').selectedIndex = -1; await tryIt(need('thread'));
      form('Target').value = 'new-session'; page.answers['/api/scheduler/tasks/preview'] = () => ({ ok: true, times: [], timezone: 'local' });
      form('PreviewBtn').click(); await tick();
      assert.deepEqual(page.calls.map(([, url]) => url), ['/api/scheduler/tasks/preview'], 'only what is complete is sent');
      const failed = key => t('settings.steward.schedule.form.failed', { reason: t(key) });
      page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.invalid_cron', 'cron field out of range'); };
      form('Kind').value = 'cron'; form('Cron').value = '99 9 * * *'; await tryIt(failed('settings.steward.schedule.form.cronInvalid'));
      page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.already_past', 'in the past'); };
      form('Kind').value = 'once'; form('Date').value = '2020-01-01'; await tryIt(failed('settings.steward.schedule.form.past'));
      page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.capacity_exceeded', 'at most 200 scheduler tasks', { max: 200 }); };
      await tryIt(failed('error.code.schedulerCapacityExceeded'));
      // The two codes that stand for "no code": the reason is in the message and must not be lost.
      page.answers['/api/scheduler/tasks'] = () => { throw refused('api.request_failed', 'the file with the tasks is locked'); };
      await submit(); assert.equal(said(), t('settings.steward.schedule.form.failed', { reason: 'the file with the tasks is locked' }));
      form('CancelBtn').click();
    }
  } finally { zh = texts['zh-CN']; }
});

test('the scheduled tasks open on "New", not in a number that is saved at once', async () => {
  page.domain.openPanel('schedule'); await tick();
  assert.equal(document.activeElement.id, 'cfgStewardScheduleNewBtn');
  assert.equal($('cfgStewardQuietSnoozeMinutes'), null, 'the minutes are not in this group any more');
  const fold = index.slice(index.indexOf('id="settingsFoldReminders"'));
  assert.ok(fold.slice(0, fold.indexOf('</details>')).includes('id="cfgStewardQuietSnoozeMinutes"'), 'they are among the reminders');
});

test('the day offered for a new task is the tomorrow of this computer', async () => {
  const real = Date.now; Date.now = () => Date.parse('2026-12-24T23:30:00.000Z');   // 25 December, 07:30 in Shanghai
  try { await openNew(); assert.equal(form('Date').value, '2026-12-26'); } finally { Date.now = real; }
});

test('a new task that was begun and put aside is still there', async () => {
  await openNew();
  form('Title').value = 'Half written';
  $('settingsModal').dispatchEvent(new Event('ruyi:modalclosed'));
  await openNew();
  assert.equal(form('Title').value, 'Half written');
});

test('a task keeps its thread, also when that thread is not among the recent ones', async () => {
  await page.domain.loadSchedule();
  for (const found of [true, false]) {
    if (!found) page.answers['/api/missions?sessionIds=sess_old'] = () => ({ ok: true, missions: [] });
    await press(t('settings.steward.schedule.edit'));
    assert.equal(form('SessionId').value, 'sess_old');
    assert.deepEqual(form('SessionId').options.map(option => option.textContent), ['Newest thread', found ? 'Old thread' : 'sess_old']);
    form('Title').value = 'Weekly report, renamed';
    await submit();
    assert.equal(page.calls.findLast(([method]) => method === 'PATCH')[2].target.sessionId, 'sess_old');
  }
});

test('the list says that it is switched off or cannot be read, and comes back with the switch', async () => {
  const list = () => form('').textContent, turn = on => { page.state.config = { ...page.state.config, schedulerEnabledV1: on }; document.dispatchEvent(new CustomEvent('ruyi:config-changed')); };
  const tasks = page.answers['/api/scheduler/tasks'], off = () => { throw refused('scheduler.disabled'); };
  page.answers['/api/scheduler/tasks'] = off;
  page.state.config.schedulerEnabledV1 = false;
  await page.domain.loadSchedule();
  assert.equal(list(), t('error.code.schedulerDisabled'));
  dispatchEvent(new Event('i18n:change'));
  assert.equal(list(), t('error.code.schedulerDisabled'), 'also after the language was changed');
  page.answers['/api/scheduler/tasks'] = tasks;
  turn(true); await tick();
  assert.match(list(), /Weekly report/);
  const before = page.calls.length;
  turn(true); await tick();
  assert.equal(page.calls.length, before, 'another setting is no reason to ask again');
  page.answers['/api/scheduler/tasks'] = off;
  turn(false); await tick();
  assert.equal(list(), t('error.code.schedulerDisabled'));
  page.answers['/api/scheduler/tasks'] = () => { throw refused('scheduler.unavailable'); };
  await page.domain.loadSchedule();
  assert.equal(list(), t('error.code.schedulerUnavailable'));
  page.answers['/api/scheduler/tasks'] = () => { throw refused('api.request_failed', 'the file with the tasks is locked'); };
  await page.domain.loadSchedule();
  assert.equal(list(), 'the file with the tasks is locked');
  page.answers['/api/scheduler/tasks'] = () => ({ ok: true, tasks: [] });
  await page.domain.loadSchedule();
  assert.equal(list(), t('settings.steward.schedule.empty'));
});

async function memories() {
  const kind = (await load('steward-chips.js')).STEWARD_MEMORY_KINDS?.[0] || 'preference';
  const entries = [{ id: 'm1', text: 'one', updatedAt: 'v1' }, { id: 'm2', text: 'two', updatedAt: 'v1' }];
  page.answers['/api/steward/memory'] = () => ({ ok: true, groups: { [kind]: entries.map(entry => ({ ...entry })) } });
  $('cfgStewardMemoryPanel');
  page.domain.openPanel('memory'); await tick();
  return { entries, boxes: () => $('cfgStewardMemoryPanel').querySelectorAll('textarea') };
}
test('after one memory was changed, the next one keeps the cursor and the words', async () => {
  const { boxes } = await memories(), [first, second] = boxes(), sent = [];
  page.answers['/api/steward/memory/edit'] = body => { sent.push(body); return { ok: true, entry: { id: body.id, text: body.text, updatedAt: 'v2' } }; };
  first.focus(); first.value = 'one, changed';
  second.focus(); second.value = 'two, chan';
  await tick();
  assert.ok(second.isConnected);
  assert.equal(document.activeElement, second);
  assert.equal(second.value, 'two, chan');
  second.blur(); await tick();
  first.focus(); first.value = 'one, again'; first.blur(); await tick();
  assert.deepEqual(sent.map(body => [body.id, body.text, body.version]), [['m1', 'one, changed', 'v1'], ['m2', 'two, chan', 'v1'], ['m1', 'one, again', 'v2']]);
});
test('translation keeps a second memory edit while the first save is pending', async () => {
  const { boxes } = await memories(), [box] = boxes(), sent = [], pending = Promise.withResolvers();
  page.answers['/api/steward/memory/edit'] = async body => {
    sent.push([body.text, body.version]);
    if (sent.length === 1) await pending.promise;
    return { ok: true, entry: { text: body.text, updatedAt: 'v' + (sent.length + 1) } };
  };
  box.focus(); box.value = 'first'; box.blur();
  box.focus(); box.value = 'second';
  try {
    zh = texts['en-US'];
    globalThis.dispatchEvent(new Event('i18n:change'));
    assert.ok(box.isConnected && document.activeElement === box);
    assert.equal(box.getAttribute('aria-label'), t('settings.steward.memory.editLabel'));
    assert.ok(box.parentNode.textContent.includes(t('settings.steward.memory.delete')));
    pending.resolve(); await tick();
    box.blur(); await tick();
    assert.deepEqual(sent, [['first', 'v1'], ['second', 'v2']]);
  } finally { pending.resolve(); zh = texts['zh-CN']; }
});
test('a change that was refused keeps the words of the person', async () => {
  const { boxes, entries } = await memories();
  page.answers['/api/steward/memory/edit'] = () => { entries[0].text = 'written elsewhere'; entries[0].updatedAt = 'v9'; throw refused('version_conflict'); };
  const [first] = boxes();
  first.focus(); first.value = 'my words'; first.blur(); await tick();
  globalThis.dispatchEvent(new Event('i18n:change'));
  assert.equal(boxes()[0].value, 'my words');
  const sent = [];
  page.answers['/api/steward/memory/edit'] = body => { sent.push(body); return { ok: true, entry: { id: 'm1', text: body.text, updatedAt: 'v10' } }; };
  boxes()[0].focus(); boxes()[0].blur(); await tick();
  assert.equal(sent.length, 0, 'focus alone cannot overwrite the other edit');
  assert.match(first.parentNode.textContent, /written elsewhere/);
  await press(t('settings.steward.memory.replace'), first.parentNode);
  assert.deepEqual([sent[0].text, sent[0].version], ['my words', 'v9'], 'and can be saved over the other version');
});

test('the activity log shows and filters by the day of this computer', async () => {
  page.answers['/api/steward/decisions?limit=50'] = () => ({ ok: true, total: 1, rows: [{ seq: 1, at: '2026-12-23T23:30:00.000Z', tool: 'steward_thread_new', targetSessionId: 'sess_1' }] });
  page.domain.openPanel('decisions'); await tick();
  const shown = () => $('cfgStewardDecisions').querySelectorAll('tbody td').map(cell => cell.textContent)[0];
  assert.equal(shown(), '2026-12-24 07:30:00');
  const filter = day => { $('cfgStewardDecisionsDate').value = day; $('cfgStewardDecisionsDate').dispatchEvent(new Event('change')); };
  filter('2026-12-24'); assert.equal(shown(), '2026-12-24 07:30:00');
  filter('2026-12-23'); assert.equal(shown(), undefined);
  assert.equal($('cfgStewardDecisions').textContent, t('palette.empty'), 'there is something, only not on that day');
  page.answers['/api/steward/decisions?limit=50'] = () => ({ ok: true, total: 0, rows: [] });
  filter(''); page.domain.openPanel('decisions'); await tick();
  assert.equal($('cfgStewardDecisions').textContent, t('settings.steward.decisions.empty'));
});

test('the three limits for all threads say that they need the steward, and cannot be set while it is off', async () => {
  for (const id of ['settingsSecSpend', 'settingsSecTurns', 'settingsSecParallel']) { const from = index.indexOf(`id="${id}"`); markup('<section ' + index.slice(from, index.indexOf('</section>', from) + '</section>'.length)); }
  make('input', { id: 'stewardBoardMax' });
  const limits = ['cfgStewardGlobalMaxCostPerDay', 'cfgStewardGlobalMaxTurnsPerHour', 'cfgStewardMaxParallelThreads'];
  const said = id => $(id).closest('.field-block').querySelectorAll('[data-i18n="settings.limits.stewardOnly"]').filter(line => !line.hidden).length;
  const { createStewardBoard } = await load('steward-board.js');
  const board = createStewardBoard({ api: async () => ({ ok: true, running: [], queue: [], maxParallel: 5 }), state: page.state, t, isStewardMode: () => false });
  for (const on of [false, true, false]) {
    page.state.config.stewardEnabledV1 = on;
    page.domain.fillStewardSettings(); await board.refreshBoard();
    assert.deepEqual(limits.map(id => [$(id).disabled, said(id)]), limits.map(() => [!on, on ? 0 : 1]), 'steward on: ' + on);
    assert.equal($('stewardBoardMax').disabled, !on, 'the same limit above the list of threads');
    assert.equal($('stewardBoardMax').title, t(on ? 'stewardShell.board.maxParallelHint' : 'settings.limits.stewardOnly'));
    assert.equal($('cfgSubagentMaxPerTurn').disabled, false, 'other limits work without it');
  }
  for (const file of ['zh-CN', 'en-US']) assert.ok(JSON.parse(fs.readFileSync(path.join(PUBLIC, `locales/${file}.json`), 'utf8'))['settings.limits.stewardOnly']);
});

test('the switch of the steward frees and locks the limit above the list of threads at once', async () => {
  make('input', { id: 'cfgStewardEnabled', type: 'checkbox' }); make('input', { id: 'stewardBoardMax' });
  const { createStewardSettingsDomain } = await load('steward-settings.js'), { createStewardBoard } = await load('steward-board.js');
  const heard = {}, stream = { on: (name, listener) => (heard[name] ??= []).push(listener), publishLocal: (name, data) => (heard[name] || []).forEach(listener => listener(data)) };
  const api = async () => ({ ok: true, running: [], queue: [], maxParallel: 5 });
  const domain = createStewardSettingsDomain({ api, state: page.state, t, saveConfigPartial: async patch => { Object.assign(page.state.config, patch); return true; } });
  domain.bindStewardSettings(); domain.setEventStream(stream);
  createStewardBoard({ api, state: page.state, t, isStewardMode: () => false }).setEventStream(stream);
  for (const on of [false, true, false]) {
    $('cfgStewardEnabled').checked = on; $('cfgStewardEnabled').dispatchEvent(new Event('change')); await tick();
    assert.equal(page.state.config.stewardEnabledV1, on);
    assert.equal($('stewardBoardMax').disabled, !on, 'steward on: ' + on);
    assert.equal($('stewardBoardMax').title, t(on ? 'stewardShell.board.maxParallelHint' : 'settings.limits.stewardOnly'));
  }
});

test('W1 rejected save keeps the next editor and its draft', async () => {
  const { boxes } = await memories(), [first, second] = boxes();
  page.answers['/api/steward/memory/edit'] = () => { throw refused('text_too_long', 'too long', { max: 300 }); };
  first.focus(); first.value = 'A'.repeat(301); second.focus(); second.value = 'unfinished';
  await tick();
  assert.equal(boxes()[1].value, 'unfinished');
  assert.equal(document.activeElement, second);
  assert.equal(first.getAttribute('aria-invalid'), 'true');
  assert.match(first.parentNode.textContent, /300/);
});
test('W20 distinguish a manual edit, a known thread and missing attribution', async () => {
  const { boxes, entries } = await memories();
  page.state.sessions = [{ id: 's1', title: 'Project A' }];
  Object.assign(entries[0], { sourceSessionId: 'user_panel', sourceSeq: 0 });
  Object.assign(entries[1], { sourceSessionId: 's1', sourceSeq: 4 });
  entries.push({ id: 'm3', text: 'three' });
  page.domain.openPanel('memory'); await tick();
  const titles = boxes().map(box => box.parentNode.querySelectorAll('span').find(x => x.textContent === t('settings.steward.memory.source')).title);
  assert.match(titles[0], /手动/);
  assert.match(titles[1], /Project A.*4/);
  assert.doesNotMatch(titles[2], /0|undefined/);
});
test('W9 delete only the selected rejected note', async () => {
  const { boxes, entries } = await memories();
  entries[0].state = 'vetoed';
  page.domain.openPanel('memory'); await tick();
  const row = boxes()[0].parentNode, group = row.parentNode;
  await press('删除', row);
  await press('确认删除', row);
  assert.deepEqual(page.calls.find(([method,url]) => method === 'POST' && url.endsWith('/memory/clear'))?.[2], { confirm: 'delete', id: 'm1', version: 'v1' });
  assert.equal(boxes().length, 1);
  await press('删除', boxes()[0].parentNode);
  await press('确认删除', boxes()[0].parentNode);
  assert.equal(group.isConnected, false, 'no empty group');
});
