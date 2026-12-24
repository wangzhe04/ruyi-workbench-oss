'use strict';
// 151 阶段 1 · U3：维护期输入框闸门 —— 状态判读、禁用/放开 #promptInput、说明文案、失败触发复查、交接断连不误放开。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const load = () => import('data:text/javascript;base64,' + fs.readFileSync(path.join(root, 'ruyi-workbench/app/public/js/work-data-maintenance-gate.js')).toString('base64'));
const catalogs = Object.fromEntries(['zh-CN', 'en-US'].map(l => [l, JSON.parse(fs.readFileSync(path.join(root, 'ruyi-workbench/app/public/locales', l + '.json'), 'utf8'))]));
const tFor = lang => (key, params = {}) => { assert.ok(Object.hasOwn(catalogs[lang], key), 'missing ' + key); return catalogs[lang][key].replace(/{{\s*(\w+)\s*}}/g, (m, k) => (params[k] == null ? m : String(params[k]))); };
const job = (state, operation = 'enable') => ({ id: 'a'.repeat(48), operation, state, cancellable: false, takeover: true, retry: false });

function dom() {
  const nodes = new Map();
  const make = tag => ({ tagName: tag, id: '', className: '', hidden: false, disabled: false, dataset: {}, attributes: {}, textContent: '', children: [],
    setAttribute(k, v) { this.attributes[k] = String(v); }, insertBefore(node) { this.children.unshift(node); if (node.id) nodes.set(node.id, node); return node; } });
  const composer = make('section'); composer.className = 'composer';
  const input = make('textarea'); input.id = 'promptInput'; input.closest = sel => (sel === '.composer' ? composer : null); nodes.set('promptInput', input);
  return { composer, input, doc: { getElementById: id => nodes.get(id) || null, createElement: make } };
}
function win() {
  const listeners = new Map();
  return { addEventListener: (name, fn) => listeners.set(name, fn), emit: (name, detail) => listeners.get(name)?.({ detail }) };
}

test('status phases map to a gate reason; open (or unknown) phases never block the composer', async () => {
  const { maintenanceGateState } = await load();
  assert.equal(maintenanceGateState(null), null);
  assert.equal(maintenanceGateState({ maintenance: { phase: 'open' }, job: job('queued') }), null);
  assert.equal(maintenanceGateState({ maintenance: { phase: 'future' } }), null);
  assert.deepEqual(maintenanceGateState({ maintenance: { phase: 'waiting' }, job: job('draining', 'export') }), { reason: 'draining', operation: 'export' });
  assert.deepEqual(maintenanceGateState({ maintenance: { phase: 'idle' }, job: job('handoff') }), { reason: 'handoff', operation: 'enable' });
  assert.deepEqual(maintenanceGateState({ maintenance: { phase: 'retired', accepting: false }, job: job('handoff') }), { reason: 'handoff', operation: 'enable' });
  assert.deepEqual(maintenanceGateState({ maintenance: { phase: 'retired' }, job: job('uncertain') }), { reason: 'uncertain', operation: 'enable' });
  assert.deepEqual(maintenanceGateState({ maintenance: { phase: 'retired' }, job: job('failed', 'restore') }), { reason: 'failed', operation: 'restore' });
  assert.deepEqual(maintenanceGateState({ maintenance: { phase: 'retired' }, job: { operation: 'rm -rf', state: 'failed' } }), { reason: 'failed', operation: '' });
});

test('gate disables the input with a reason, keeps it across a dropped connection, and re-enables when the successor is open', async () => {
  const { createMaintenanceGate } = await load();
  const { input, composer, doc } = dom(); const w = win();
  const replies = [{ ok: true, maintenance: { phase: 'retired' }, job: job('handoff') }, 'network', { ok: true, maintenance: { phase: 'open' }, job: null }];
  const calls = [];
  const api = async route => { calls.push(route); const next = replies.shift(); if (next === 'network') throw new TypeError('Failed to fetch'); return next; };
  const gate = createMaintenanceGate({ api, apiErrorInfo: e => ({ code: e.code || '', message: e.message || '' }), t: tFor('zh-CN'), doc, win: w, pollMs: 1e9 });
  assert.equal(gate.noteFailure({ code: 'session.not_found' }), false, 'unrelated failures do not poll'); assert.equal(calls.length, 0);
  assert.equal(gate.noteFailure({ code: 'work_data_setup.takeover_committed' }), true);
  await gate.check();
  assert.equal(input.disabled, true); assert.equal(input.dataset.maintenance, 'handoff');
  const notice = composer.children[0];
  assert.equal(notice.id, 'maintenanceComposerNotice'); assert.equal(notice.hidden, false); assert.equal(notice.attributes.role, 'status');
  assert.match(notice.textContent, /正在交接给新进程（启用加密）/); assert.match(notice.textContent, /重启如意/);
  await gate.check(); assert.equal(input.disabled, true, 'a dropped connection during handoff keeps the gate closed');
  await gate.check(); assert.equal(input.disabled, false); assert.equal(input.dataset.maintenance, undefined); assert.equal(notice.hidden, true);
  assert.deepEqual(calls, Array(3).fill('/api/data-backup/status?brief=1'));
});

test('panel status events drive the gate without extra polling; internal_error carrying a maintenance code also triggers a check', async () => {
  const { createMaintenanceGate, isMaintenanceFailureCode } = await load();
  const { input, composer, doc } = dom(); const w = win(); let calls = 0;
  const gate = createMaintenanceGate({ api: async () => { calls++; return { maintenance: { phase: 'open' } }; }, apiErrorInfo: e => e, t: tFor('en-US'), doc, win: w, pollMs: 1e9 });
  w.emit('workdata:status', { maintenance: { phase: 'retired' }, job: job('failed', 'disable') });
  assert.equal(input.disabled, true); assert.equal(calls, 0);
  assert.match(composer.children[0].textContent, /did not finish \(Switch to plain-text storage\)|did not finish/);
  assert.ok(!/[㐀-鿿]/.test(composer.children[0].textContent));
  w.emit('workdata:status', { maintenance: { phase: 'open' }, job: null });
  assert.equal(input.disabled, false);
  assert.equal(gate.noteFailure({ code: 'api.internal_error', message: 'work_data.maintenance_busy' }), true);
  for (const code of ['work_data.maintenance_busy', 'work_data_setup.busy', 'work_data_setup.takeover_committed', 'work_data_store.switch_unavailable']) assert.ok(isMaintenanceFailureCode(code), code);
  for (const code of ['work_data_setup.path_invalid', 'privacy.busy', '', null]) assert.ok(!isMaintenanceFailureCode(code), String(code));
});

test('a change that is reported while an older question is on its way: the old answer does not have the last word', async () => {
  const { createMaintenanceGate } = await load(), open = { maintenance: { phase: 'open' }, job: null }, switched = { maintenance: { phase: 'idle' }, job: null, restart: { reason: 'switched', target: 'D:\\neu', desktop: false } };
  for (const [before, after] of [[open, switched], [switched, open]]) {
    const { input, doc } = dom(), w = win(); let answer, calls = 0;
    const gate = createMaintenanceGate({ api: () => { calls++; return calls === 1 ? new Promise(resolve => { answer = resolve; }) : after; }, apiErrorInfo: e => e, t: tFor('zh-CN'), doc, win: w, pollMs: 1e9 });
    const asked = gate.check(); w.emit('workdata:status', after); assert.equal(input.disabled, after === switched, 'the report counts at once');
    answer(before); assert.equal((await asked)?.reason, after === switched ? 'restart' : undefined); assert.deepEqual([calls, input.disabled], [2, after === switched]);
    w.emit('workdata:status', open);
  }
});

test('gate never re-enables an input it did not disable', async () => {
  const { createMaintenanceGate } = await load();
  const { input, doc } = dom(); const w = win(); input.disabled = true;
  createMaintenanceGate({ api: async () => ({}), apiErrorInfo: e => e, t: tFor('zh-CN'), doc, win: w, pollMs: 1e9 });
  w.emit('workdata:status', { maintenance: { phase: 'open' } });
  assert.equal(input.disabled, true);
});

// ── 151 阶段 1E：管家壳输入框 #stewardComposerInput 接同一个闸门 ─────────────────────────────
function shells() {
  const base = dom(); const make = tag => base.doc.createElement(tag);
  const stewardComposer = make('div'); stewardComposer.className = 'steward-composer';
  const steward = make('textarea'); steward.id = 'stewardComposerInput'; steward.closest = sel => (sel === '.steward-composer' ? stewardComposer : null);
  const byId = base.doc.getElementById;
  base.doc.getElementById = id => (id === 'stewardComposerInput' ? steward : id === 'stewardMaintenanceComposerNotice' ? stewardComposer.children.find(n => n.id === id) || null : byId(id));
  return { ...base, steward, stewardComposer };
}

test('the steward composer is gated with its own notice and gets back exactly the state its owners asked for', async t => {
  const { createMaintenanceGate, setComposerDisabled, maintenanceBlocked } = await load();
  const s = shells(); const w = win(); t.after(() => w.emit('workdata:status', { maintenance: { phase: 'open' }, job: null })); // 断言失败时也清掉复查计时器
  s.steward.disabled = true; // 进壳前:HTML 里是 disabled,等「先接模型」判定
  createMaintenanceGate({ api: async () => ({}), apiErrorInfo: e => e, t: tFor('zh-CN'), doc: s.doc, win: w, pollMs: 1e9 });
  w.emit('workdata:status', { maintenance: { phase: 'waiting' }, job: job('draining', 'export') });
  assert.equal(s.steward.disabled, true); assert.equal(s.steward.dataset.maintenance, 'draining'); assert.equal(maintenanceBlocked(s.steward), true);
  const notice = s.stewardComposer.children[0];
  assert.equal(notice.id, 'stewardMaintenanceComposerNotice'); assert.equal(notice.hidden, false); assert.equal(notice.attributes.role, 'status');
  assert.match(notice.textContent, /导出完整恢复包/);
  assert.equal(s.composer.children[0].id, 'maintenanceComposerNotice', 'the workbench composer keeps its own notice');
  // 维护期间管家壳判定「模型接上了」想放开输入框:只记下意愿,不提前放开。
  setComposerDisabled(s.steward, false);
  assert.equal(s.steward.disabled, true, 'an owner cannot re-open a gated input');
  w.emit('workdata:status', { maintenance: { phase: 'open' }, job: null });
  assert.equal(s.steward.disabled, false, 'released to what the owner asked for during the gate');
  assert.equal(s.steward.dataset.maintenance, undefined); assert.equal(s.steward.dataset.maintenancePrior, undefined); assert.equal(notice.hidden, true);
  // 反过来:维护期间掉了模型(owner 想置灰),闸门放开时不能把它放开。
  w.emit('workdata:status', { maintenance: { phase: 'retired' }, job: job('failed') });
  setComposerDisabled(s.steward, true);
  w.emit('workdata:status', { maintenance: { phase: 'open' }, job: null });
  assert.equal(s.steward.disabled, true, 'the gate does not erase the need-a-model disable');
  // 闸门开着时 owner 写入照常直达。
  setComposerDisabled(s.steward, false); assert.equal(s.steward.disabled, false);
  w.emit('i18n:change'); assert.equal(s.steward.disabled, false);
});

test('a steward send failure with a maintenance code makes the gate check status', async t => {
  const { createMaintenanceGate, reportMaintenanceFailure } = await load();
  const s = shells(); const w = win(); const calls = []; t.after(() => w.emit('workdata:status', { maintenance: { phase: 'open' }, job: null }));
  createMaintenanceGate({ api: async route => { calls.push(route); return { maintenance: { phase: 'retired' }, job: job('handoff') }; }, apiErrorInfo: e => e || {}, t: tFor('en-US'), doc: s.doc, win: w, pollMs: 1e9 });
  w.emit('workdata:failure', { error: { code: 'session.not_found' } }); assert.equal(calls.length, 0);
  w.emit('workdata:failure', { error: { code: 'api.internal_error', message: 'work_data.maintenance_busy' } });
  await new Promise(setImmediate);
  assert.deepEqual(calls, ['/api/data-backup/status?brief=1']); assert.equal(s.steward.disabled, true); assert.equal(s.steward.dataset.maintenance, 'handoff');
  assert.ok(!/[㐀-鿿]/.test(s.stewardComposer.children[0].textContent));
  w.emit('workdata:status', { maintenance: { phase: 'open' }, job: null }); // 放开闸门,清掉复查计时器
  assert.equal(s.steward.disabled, false);
  const fired = []; const target = { dispatchEvent: event => { fired.push(event); return true; } };
  assert.equal(reportMaintenanceFailure({ code: 'x' }, target), typeof CustomEvent === 'function');
  if (typeof CustomEvent === 'function') { assert.equal(fired[0].type, 'workdata:failure'); assert.deepEqual(fired[0].detail, { error: { code: 'x' } }); }
  assert.equal(reportMaintenanceFailure({}, null), false);
});

test('after a switch or a move the message box says that Ruyi has to be opened again, in both languages', async () => {
  const { maintenanceGateState, maintenanceGateText } = await load(), closed = { maintenance: { phase: 'idle' }, job: null };
  assert.equal(maintenanceGateState(closed).reason, 'draining', 'a backup in its last seconds');
  for (const lang of ['zh-CN', 'en-US']) for (const desktop of [true, false]) for (const reason of ['switched', 'moved', 'moving', 'set-place']) {
    const gate = maintenanceGateState({ ...closed, restart: { reason, target: 'D:\\neu', variable: 'RUYI_HOME', desktop } }), text = maintenanceGateText(gate, tFor(lang));
    assert.equal(gate.reason, 'restart'); assert.match(text, lang === 'en-US' ? /open(ed)? (Ruyi|it) again|start it again/ : /重新打开|重新启动|再打开/); assert.doesNotMatch(text, /{{|自动恢复|comes back/); if (reason !== 'moving') assert.ok(text.includes('D:\\neu'));
  }
  assert.equal(maintenanceGateState({ maintenance: { phase: 'open' }, restart: { reason: 'switched' } }), null);
});

test('during the last step of a backup or a move the message box names it, and says that it comes back only where it does', async () => {
  const { maintenanceGateState, maintenanceGateText } = await load(), closed = { phase: 'waiting', accepting: false };
  for (const [kind, reason] of Object.entries({ backup: 'backup', restore: 'backup', remove: 'backup', switch: 'moving', home: 'moving', convert: 'moving' })) {
    const running = { kind, state: 'running', phase: kind === 'home' || kind === 'convert' ? 'exchanging' : 'settling' }, gate = maintenanceGateState({ maintenance: closed, job: running }); assert.deepEqual(gate, { reason, operation: kind });
    assert.equal(maintenanceGateState({ maintenance: { phase: 'open', accepting: true }, job: running }), null, 'as long as new work is taken in, the box stays free');
    for (const [lang, comesBack] of [['zh-CN', /自动恢复/], ['en-US', /comes back/]]) {
      const text = maintenanceGateText(gate, tFor(lang)); assert.ok(text.includes(catalogs[lang]['dataBackup.job.' + kind]) && !/{{|undefined/.test(text), text);
      assert.equal(comesBack.test(text), reason === 'backup', 'after a switch or a move Ruyi has to be opened again: ' + text);
    }
  }
  // A job that has ended is not the reason any more, and that Ruyi has to be opened again goes before everything else.
  assert.equal(maintenanceGateState({ maintenance: closed, job: { kind: 'backup', state: 'done' } }).reason, 'draining');
  assert.equal(maintenanceGateState({ maintenance: { phase: 'idle' }, job: { kind: 'switch', state: 'running' }, restart: { reason: 'switched', target: 'D:\\neu' } }).reason, 'restart');
});

// 13bo copies inside the pause, from before the first file until the exchange: with a lot of data that is minutes.
test('while data is moved back or converted the message box names the step it is at, and speaks of the last one only at the exchange', async () => {
  const { maintenanceGateState, maintenanceGateText } = await load(), last = { 'zh-CN': /最后一步|几秒/, 'en-US': /last step|few seconds/ };
  const at = (kind, phase) => maintenanceGateState({ maintenance: { phase: 'idle', accepting: false }, job: { kind, state: 'running', phase, progress: { files: 120, totalFiles: 48000 } } });
  for (const kind of ['home', 'convert']) for (const lang of ['zh-CN', 'en-US']) {
    for (const [phase, step] of [['settling', 'starting'], ['copying', 'copying'], ['checking', 'checking'], ['something new', 'starting'], [undefined, 'starting']]) {
      const gate = at(kind, phase), text = maintenanceGateText(gate, tFor(lang)); assert.deepEqual(gate, { reason: 'copying', operation: kind, step });
      for (const part of ['dataBackup.job.' + kind, 'dataBackup.phase.' + step]) assert.ok(text.includes(catalogs[lang][part]), text);
      assert.doesNotMatch(text, last[lang]); assert.doesNotMatch(text, /{{|undefined|自动恢复|comes back/);
    }
    assert.match(maintenanceGateText(at(kind, 'exchanging'), tFor(lang)), last[lang]);
  }
  // What a refused message says is read during that time, too: a few seconds is true for a backup only.
  for (const [lang, both] of [['zh-CN', /备份只暂停几秒.*搬动数据要等它做完/], ['en-US', /backup pauses it for a few seconds only, a move until it is done/]])
    for (const key of ['error.code.workDataSetupBusy', 'error.code.workDataMaintenanceBusy']) assert.match(catalogs[lang][key], both);
});
