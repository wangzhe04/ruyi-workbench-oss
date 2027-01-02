'use strict';
// 3.5 面6: the sentence about the rights below the box speaks of the thread that is on the page, as it is now (public/js/thread-head.js, steward-chips.js, quiet-choices.js).
//   1 the answer to a change that comes when another thread is on the page already belongs to the thread it was made for; an older answer does not undo a newer one
//   2 the same thread read anew, the steward told to leave it alone, another window: the sentence and the menu say what holds now
//   3 the same for the settings that a thread without a level of its own goes by
//   4 what the program says of it when something is changed (02 updateSessionMeta, 13r)
//   5 Settings that are open: the switches of the steward follow another window, so that the next switch pressed here does not bring back what was switched off there
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-rights-in-sight-'));
Object.assign(process.env, { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), RUYI_HOME: path.join(root, 'data'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'data') });
fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });
const { openPage, PUBLIC, tick } = require('../lib/page-dom');
const program = require('../lib/server-internals').loadServerInternals(['updateSessionMeta', 'saveSession', 'createSession', 'mutateConfig', 'readConfig', 'eventStreamRing', 'activeChildren', 'choicesAt', 'followNeedsYes', 'applyConfigPatch']);
const zh = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'locales/zh-CN.json'), 'utf8'));
const page = openPage({ api: () => ({ ok: true }) });
const t = (key, params = {}) => String(zh[key] ?? `[${key}]`).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name] ?? ''));
const byApi = { engine: 'openai', providerId: 'p', model: 'm1' }, byOther = { engine: 'openai', providerId: 'q', model: 'q1' };

// The head of the workbench in the new look, with a server whose answers the test gives itself, in its own order.
async function head(session, settings = {}) {
  page.document.body.replaceChildren(); page.document.documentElement.setAttribute('data-look', 'next');
  const say = page.add('div', '', 'look-say'), host = page.add('div', 'threadChips', '', say); page.add('button', 'talkStopBtn').hidden = true; page.add('h1', 'sessionTitle');
  const state = { currentSession: session, status: {}, config: { permissionMode: 'default', activeProvider: 'p', providers: [{ id: 'p', label: 'P', model: 'm1' }, { id: 'q', label: 'Q', model: 'q1' }], stewardEnabledV1: true, stewardExemptDelegationV1: true, stewardAutoActions: { answer: true }, ...settings } };
  const asked = [], api = (url, options = {}) => new Promise((resolve, reject) => { asked.push({ url, body: options.body ? JSON.parse(options.body) : null, answer: got => { resolve(got); return tick(); }, refuse: got => { reject(new Error(JSON.stringify(got))); return tick(); } }); });
  const { createThreadHead } = await page.load('thread-head.js'), thread = createThreadHead({ api, t, state, openSettings() {} });
  const hears = {}; thread.follow({ on: (name, run) => { hears[name] = run; } }); thread.bindThreadHead();
  const menu = kind => host.querySelector(`[data-kind="${kind}"]`);
  const open = kind => { thread.chips.closeMenu(); thread.chips.open(kind); return menu(kind).textContent; };
  const press = (kind, words) => { const one = [...menu(kind).querySelectorAll('button')].find(node => node.textContent.includes(words)); assert.ok(one, `a button that says ${words}: ${menu(kind).textContent}`); one.click(); };
  return { state, thread, asked, heard: hears['thread.choices'], settings: hears['config.written'], open, press, menu, says: kind => host.querySelector(`[data-chip="${kind}"]`).textContent, change: () => asked.filter(one => one.body && one.url.startsWith('/api/sessions/')) };
}
const at = second => new Date(Date.UTC(2026, 11, 27, 12, 0, second)).toISOString();

test('the answer to a change belongs to the thread it was made for, also when another one is on the page by then', async () => {
  const a = { id: 'a', updatedAt: at(1), engineRoute: byApi, permissionMode: 'default' }, b = { id: 'b', updatedAt: at(1), engineRoute: byOther, permissionMode: 'plan' };
  const one = await head(a); one.open('permission'); one.press('permission', zh['look.rights.acceptEdits']); const [late] = one.change(); assert.equal(late.url, '/api/sessions/a');
  one.state.currentSession = b; one.thread.render(); assert.ok(one.says('permission').includes(zh['look.rights.plan']));
  await late.answer({ ok: true, session: { ...a, permissionMode: 'acceptEdits' } });
  assert.ok(one.says('permission').includes(zh['look.rights.plan']), `b plans first; below the box stands: ${one.says('permission')}`);
  one.open('permission'); assert.equal(one.menu('permission').querySelector('[aria-checked="true"]').dataset.permissionMode, 'plan'); assert.ok(one.says('model').includes('q1'), one.says('model'));
  // An older answer that comes last: both changes were made, the second one holds.
  one.press('permission', zh['look.rights.default']); one.open('permission'); one.press('permission', zh['look.rights.acceptEdits']); const [, first, second] = one.change();
  await second.answer({ ok: true, session: { ...b, updatedAt: at(3), permissionMode: 'acceptEdits' } }); await first.answer({ ok: true, session: { ...b, updatedAt: at(2), permissionMode: 'default' } });
  assert.ok(one.says('permission').includes(zh['look.rights.acceptEdits']), one.says('permission')); assert.equal(one.state.currentSession.permissionMode, 'acceptEdits');
});

test('an answer that comes after what another window did later does not undo it', async () => {
  const a = { id: 'a', updatedAt: at(1), engineRoute: byApi, permissionMode: 'default' }, one = await head(a); one.open('permission'); one.press('permission', zh['look.rights.acceptEdits']); const [mine] = one.change();
  // The program has made this change first (8), then the one of the other window (9); that one is told before this one is answered. Nothing else tells them apart while a turn runs.
  one.heard({ sessionId: 'a', updatedAt: at(1), choicesAt: 9, permissionMode: 'plan', engineRoute: byApi, stewardWatch: null }); assert.ok(one.says('permission').includes(zh['look.rights.plan']));
  await mine.answer({ ok: true, choicesAt: 8, session: { ...a, permissionMode: 'acceptEdits' } }); assert.ok(one.says('permission').includes(zh['look.rights.plan']), one.says('permission')); assert.equal(one.state.currentSession.permissionMode, 'plan');
  one.heard({ sessionId: 'a', updatedAt: at(1), choicesAt: 8, permissionMode: 'acceptEdits', engineRoute: byApi, stewardWatch: null }); assert.equal(one.state.currentSession.permissionMode, 'plan', 'nor does the news of it that comes late');
  // The same with a look at another thread in between: what was said of this one is not forgotten, and neither is what was said of it meanwhile.
  one.open('permission'); one.press('permission', zh['look.rights.default']); const slow = one.change().at(-1); one.heard({ sessionId: 'a', updatedAt: at(1), choicesAt: 12, permissionMode: 'plan', engineRoute: byApi, stewardWatch: null });
  const shows = session => { one.state.currentSession = session; one.thread.render(); return one.says('permission'); }; shows({ id: 'b', updatedAt: at(1), engineRoute: byApi }); assert.ok(shows({ ...a, permissionMode: 'plan' }).includes(zh['look.rights.plan']));
  await slow.answer({ ok: true, choicesAt: 11, session: { ...a, permissionMode: 'default' } }); assert.ok(one.says('permission').includes(zh['look.rights.plan']), one.says('permission'));
  shows({ id: 'b', updatedAt: at(1), engineRoute: byApi }); one.heard({ sessionId: 'a', updatedAt: at(1), choicesAt: 13, permissionMode: 'acceptEdits', engineRoute: byApi, stewardWatch: null }); assert.ok(shows({ ...a, permissionMode: 'plan' }).includes(zh['look.rights.acceptEdits']), 'read before, shown after');
  one.open('permission'); one.press('permission', zh['look.rights.default']); await one.change().at(-1).answer({ ok: true, choicesAt: 14, session: { ...a, permissionMode: 'default' } }); assert.ok(one.says('permission').includes(zh['look.rights.default']));
});

test('the same thread read anew, and the steward told to leave it alone: the menu says what holds now', async () => {
  const a = { id: 'a', updatedAt: at(1), engineRoute: byApi, permissionMode: 'auto' }, one = await head(a);
  assert.ok(one.open('permission').includes(zh['look.rights.nods.what'])); one.thread.chips.closeMenu();
  one.state.currentSession = { ...a, updatedAt: at(2), stewardWatch: false }; one.thread.render();
  assert.ok(!one.open('permission').includes(zh['look.rights.nods.what']), 'he has been told to leave it alone: he says yes to nothing'); one.thread.chips.closeMenu();
  one.state.currentSession = { ...a, updatedAt: at(3), permissionMode: 'plan' }; one.thread.render(); assert.ok(one.says('permission').includes(zh['look.rights.plan']), one.says('permission'));
  // Taken back to the default: nothing is left of the level it had.
  one.open('permission'); one.press('permission', zh['look.rights.follow'].split(/[：{]/)[0]); await one.change().at(-1).answer({ ok: true, session: { id: 'a', updatedAt: at(4), engineRoute: byApi } });
  assert.ok(one.says('permission').includes(zh['look.rights.default'])); assert.equal(one.state.currentSession.permissionMode, undefined);
  // A copy that was read before the change and arrives after it does not bring the old level back; a newer one does.
  one.state.currentSession = { ...a, updatedAt: at(3), permissionMode: 'plan' }; one.thread.render(); assert.ok(one.says('permission').includes(zh['look.rights.default']), one.says('permission')); assert.equal(one.state.currentSession.permissionMode, undefined);
  one.state.currentSession = { ...a, updatedAt: at(5), permissionMode: 'plan' }; one.thread.render(); assert.ok(one.says('permission').includes(zh['look.rights.plan']));
});

test('what another window changes is said here, too: of this thread, and of the settings it goes by', async () => {
  const a = { id: 'a', updatedAt: at(1), engineRoute: byApi }, one = await head(a), says = () => one.says('permission');
  one.heard({ sessionId: 'b', updatedAt: at(2), permissionMode: 'bypass', engineRoute: byOther, stewardWatch: null }); assert.ok(says().includes(zh['look.rights.default']), 'another thread is another thread');
  one.heard({ sessionId: 'a', updatedAt: at(2), permissionMode: 'bypass', engineRoute: byOther, stewardWatch: null }); assert.ok(says().includes(zh['look.rights.bypass.you']), says()); assert.ok(one.says('model').includes('q1')); assert.equal(one.state.currentSession.permissionMode, 'bypass');
  one.open('permission'); one.heard({ sessionId: 'a', updatedAt: at(3), permissionMode: null, engineRoute: byApi, stewardWatch: false });
  assert.ok(says().includes(zh['look.rights.default'])); assert.equal(one.menu('permission').hidden, true, 'a menu with the old choices does not stay open');
  one.settings({ rights: { permissionMode: 'bypass' } }); assert.ok(says().includes(zh['look.rights.bypass.you']), 'it goes by the default, and that is another one now');
  one.settings({ rights: { permissionMode: 'auto' } }); assert.ok(!one.open('permission').includes(zh['look.rights.nods.what'])); one.heard({ sessionId: 'a', updatedAt: at(4), permissionMode: null, engineRoute: byApi, stewardWatch: true }); assert.ok(one.open('permission').includes(zh['look.rights.nods.what']));
  one.settings({ rights: { stewardExemptDelegationV1: false } }); assert.ok(!one.open('permission').includes(zh['look.rights.nods.what']) && one.menu('permission').textContent.includes(zh['look.rights.nodsOff']));
  one.settings({ rights: { toolAllowRules: { file_write: 'allow' } } }); assert.ok(one.open('permission').includes(zh['look.rights.waived'])); one.settings({ rights: { toolAllowRules: {} } }); assert.equal(one.menu('permission').hidden, true, 'nor one with the old exceptions'); assert.ok(!one.open('permission').includes(zh['look.rights.waived']));
  one.open('permission'); one.settings({ rights: { useClaudeCode: false } });
  assert.equal(one.menu('permission').hidden, true, 'close stale choices when the switch changes in another window');
  one.settings({}); one.settings(null); one.heard(null); assert.ok(says().includes(zh['look.rights.auto.you']));
});

test('a turn of Claude Code that does not go by the new level yet: the sentence says from when on it holds', async () => {
  const cli = { engine: 'agent', agentCliType: 'claude', model: '' }, a = { id: 'a', updatedAt: at(1), engineRoute: cli, permissionMode: 'default' }, one = await head(a);
  const { createTurnActivity, describeTurnActivity } = await page.load('turn-activity.js'), { sayRights } = await page.load('chat-stream-runtime.js'), bar = page.add('div', 'turnActivityBar'), turn = createTurnActivity();
  const event = (state, level) => { turn.consume({ type: 'cli_rights', agentCliType: 'claude', agentCliLabel: 'Claude Code', state, ...(level ? { level } : {}) }); sayRights(bar, turn.snapshot()); return one.says('permission'); }, told = () => describeTurnActivity(turn.snapshot(), t).notices.map(notice => notice.text).join();
  const now = zh['look.rights.default'], later = t('look.rights.next', { level: now }); assert.notEqual(later, now); assert.ok(later.includes(now));
  turn.start(); assert.ok(!one.says('permission').includes(later));
  assert.ok(event('kept', false).endsWith(now), 'a switch that it did not take is not the level'); assert.ok(told().includes('Claude Code'));
  assert.ok(event('kept', true).endsWith(later), one.says('permission')); assert.ok(event('refuses', true).endsWith(later), 'it refuses in this turn; it asks from the next one on');
  for (let i = 0; i < 6; i++) turn.consume({ type: 'failover', to: 'x' + i }); assert.ok(event('kept', false).endsWith(later), 'and other news do not take that back');
  // Until it has answered nobody knows: the sentence says that it is being told, and no line above the box says that it will not take it.
  assert.ok(event('follows', true).endsWith(now)); assert.ok(event('asked', true).endsWith(t('look.rights.telling', { level: now })), one.says('permission')); assert.ok(!told().includes('Claude Code'));
  // Which model answers the next turn does not change who is at work in this one.
  event('refuses', true); one.state.currentSession = { ...a, updatedAt: at(1), engineRoute: byApi }; one.thread.render(); assert.ok(one.says('permission').endsWith(later), one.says('permission')); one.state.currentSession = { ...a }; one.thread.render();
  assert.ok(event('follows', true).endsWith(now)); assert.ok(!told().includes('Claude Code'), 'nor does the line above the box say it any longer');
  event('refuses', true); sayRights(bar, null); assert.ok(one.says('permission').endsWith(now), 'the turn is over');
  // A read only folder, and a program that does not take up the check before each change: said once, beside what else is said of the level, until it takes it up.
  const check = (state, bare) => { turn.consume({ type: 'cli_rights', agentCliType: 'claude', agentCliLabel: 'Claude Code', state, bare }); return told(); }, bareLine = t('turnActivity.notice.cliCheckBare', { p1: 'Claude Code' }), rulesLine = t('turnActivity.notice.cliCheckRules', { p1: 'Claude Code' });
  assert.ok(check('unchecked', true).includes(bareLine)); event('follows', true); assert.ok(told().includes(bareLine), 'the level has nothing to do with it'); assert.ok(check('unchecked', false).includes(rulesLine) && !told().includes(bareLine)); assert.ok(!check('checked', false).includes('Claude Code'));
  // While it runs the menu says so beforehand; for a service of one's own it is the next step.
  assert.ok(!one.open('permission').includes(zh['look.rights.running.cli'])); page.document.getElementById('talkStopBtn').hidden = false; assert.ok(one.open('permission').includes(zh['look.rights.running.cli']));
  one.state.currentSession = { ...a, updatedAt: at(2), engineRoute: byApi }; one.thread.render(); assert.ok(!one.open('permission').includes(zh['look.rights.running.cli']), 'nobody has said who is at work: the thread says it');
  turn.start(); turn.consume({ type: 'process', state: 'running', pid: 7, interactive: true }); sayRights(bar, turn.snapshot()); assert.ok(one.open('permission').includes(zh['look.rights.running.cli']) && one.menu('permission').textContent.includes(zh['look.rights.running.other']), 'Claude Code is at work, another model comes next: the menu speaks of that one');
  const both = { ...a, permissionMode: 'auto' }; one.state.currentSession = { ...both, updatedAt: at(3), engineRoute: byApi }; one.thread.render(); assert.ok(one.says('permission').endsWith(t('look.rights.next', { level: zh['look.rights.auto.you'] })), one.says('permission'));
  one.state.currentSession = { ...both, updatedAt: at(4) }; one.thread.render(); assert.ok(one.says('permission').endsWith(zh['look.rights.auto.self'])); assert.ok(!one.open('permission').includes(zh['look.rights.running.other']));
  one.state.currentSession = { ...a, updatedAt: at(3) }; one.thread.render(); turn.reset(); turn.start(); turn.consume({ type: 'process', state: 'running', pid: null, engine: 'openai' }); sayRights(bar, turn.snapshot()); assert.ok(!one.open('permission').includes(zh['look.rights.running.cli']), 'and the other way round');
});

test('the effort echo can precede the answer, a change elsewhere can follow it', async () => {
  const a = { id: 'a', engineRoute: byApi }, one = await head(a);
  const tray = page.add('div', 'toastTray');
  one.open('model'); one.press('model', 'High');
  const save = one.change().at(-1);
  assert.deepEqual(save.body, { threadEffort: 'high' });
  const echo = { sessionId: a.id, choicesAt: 8, engineRoute: byApi, threadEffort: 'high' };
  one.heard(echo);
  await save.answer({ ok: true, session: { ...a, threadEffort: 'high' }, choicesAt: 8 });
  assert.equal(tray.childElementCount, 1);
  assert.ok(one.says('model').includes(' · High'));
  assert.equal(one.menu('model').hidden, false);
  assert.equal(one.menu('model').querySelector('[data-level="high"]').getAttribute('aria-pressed'), 'true');
  one.heard({ ...echo, choicesAt: 9, threadEffort: '' }); one.heard(echo);
  assert.equal(one.menu('model').hidden, true);
  assert.equal(a.threadEffort, '');
  assert.ok(!one.says('model').includes(' · '), one.says('model'));
});

test('the chosen level pressed again: the default of a model nobody knows works, none is marked, and the keyboard stays on the button', async () => {
  const a = { id: 'a', engineRoute: byApi, threadEffort: 'high' }, one = await head(a), high = () => one.menu('model').querySelector('[data-level="high"]');
  one.open('model'); assert.equal(high().getAttribute('aria-pressed'), 'true'); high().focus(); high().click();
  assert.deepEqual(one.change()[0].body, { threadEffort: '' }); await one.change()[0].answer({ ok: true, choicesAt: 3, session: { ...a, threadEffort: '' } });
  assert.equal(one.menu('model').hidden, false); assert.equal(high().getAttribute('aria-pressed'), 'false'); assert.equal(page.document.activeElement, high());
});

test('an old effort receipt stays out of another thread and a new service invalidates the open menu', async () => {
  const a = { id: 'a', engineRoute: byApi }, one = await head(a);
  const tray = page.add('div', 'toastTray');
  one.open('model'); one.press('model', 'High');
  one.state.currentSession = { id: 'b' }; one.thread.render();
  one.open('model');
  await one.change()[0].answer({ ok: true, choicesAt: 8, session: { ...a, threadEffort: 'high' } });
  assert.equal(tray.childElementCount, 0);
  assert.equal(one.menu('model').hidden, false);
  assert.equal(one.menu('model').querySelector('[aria-pressed="true"]'), null, 'no level chosen, and nobody knows the default of this service');
  one.settings({ rights: { activeProvider: 'q' } });
  assert.equal(one.menu('model').hidden, true);
  assert.ok(one.says('model').includes('q1'));
  one.open('model');
  assert.equal(one.menu('model').querySelector('[aria-checked="true"]').dataset.modelId, 'q1');
  one.thread.chips.closeMenu();
});

test('a save arriving before its echo retires a menu reopened with the previous effort', async () => {
  const a = { id: 'a', engineRoute: byApi, threadEffort: 'low' }, one = await head(a);
  one.open('model'); one.press('model', 'High');
  one.open('model');
  assert.equal(one.menu('model').querySelector('[aria-pressed="true"]').dataset.level, 'low');
  await one.change()[0].answer({ ok: true, choicesAt: 8, session: { ...a, threadEffort: 'high' } });
  assert.equal(one.menu('model').hidden, true);
  one.open('model');
  one.heard({ sessionId: 'a', engineRoute: byApi, threadEffort: 'high', choicesAt: 8 });
  assert.equal(one.menu('model').querySelector('[aria-pressed="true"]').dataset.level, 'high');
  one.thread.chips.closeMenu();
});

test('a model change in another window follows the service only for an unpinned model', async () => {
  const route = { ...byApi, model: '' }, one = await head({ id: 'a', engineRoute: route }, { newLook: true });
  const change = async model => {
    await program.mutateConfig(config => {
      config.newLook = true;
      config.lastUsedEngineRoute = { ...route, model };
      config.providers = [{ id: 'p', baseUrl: 'https://private.example', model }];
    });
    one.settings(program.eventStreamRing.filter(row => row.event === 'config.written').at(-1).data);
  };
  assert.ok(one.says('model').includes('m1'));
  await change('m2');
  assert.ok(one.says('model').includes('m2'), one.says('model'));
  one.heard({ sessionId: 'a', choicesAt: 1, engineRoute: route, threadEffort: 'high' });
  assert.ok(one.says('model').includes('m2') && one.says('model').includes(' · High'));
  assert.equal(one.state.currentSession.engineRoute.model, '');
  one.heard({ sessionId: 'a', choicesAt: 2, engineRoute: byApi });
  await change('m3');
  assert.ok(one.says('model').includes('m1'));
});

test('thinking Off in another window replaces effort controls without erasing the choice', async () => {
  const a = { id: 'a', engineRoute: byApi, threadEffort: 'max' }, one = await head(a, { newLook: true });
  const change = async anthropicThinking => {
    await program.mutateConfig(config => {
      config.newLook = true;
      config.providers = [{ id: 'p', baseUrl: 'https://private.example', model: 'm1', apiStyle: 'anthropic', anthropicThinking }];
    });
    one.settings(program.eventStreamRing.filter(row => row.event === 'config.written').at(-1).data);
  };
  one.open('model');
  await change('off');
  assert.ok(one.says('model').includes(zh['look.think.off']), one.says('model'));
  assert.ok(one.open('model').includes(zh['look.think.off.hint']));
  assert.equal(one.menu('model').querySelector('[data-level]'), null);
  await change('adaptive');
  assert.equal(one.menu('model').hidden, true);
  assert.ok(one.says('model').includes(' · Max'));
  assert.equal(a.threadEffort, 'max');
});

test('a service that another window renamed, added or removed is read anew, once, and not after a change made here', async () => {
  const one = await head({ id: 'a', engineRoute: byApi }), named = { p: 'P', q: 'Q' }; let asked = 0;
  const count = () => { asked += 1; }; globalThis.addEventListener('ruyi:settings-refresh', count);
  const save = async services => {
    await program.mutateConfig(config => { config.providers = Object.entries(services).map(([id, label]) => ({ id, label, baseUrl: 'https://private.example/' + id, model: 'm1' })); });
    one.settings(program.eventStreamRing.filter(row => row.event === 'config.written').at(-1).data);
  };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  try {
    await save(named); await wait(700); assert.equal(asked, 0, 'the same services');
    for (const [what, services] of Object.entries({ renamed: { ...named, p: 'Work' }, added: { ...named, r: 'R' }, removed: { p: 'P' } })) { asked = 0; await save(services); await save(services); await wait(700); assert.equal(asked, 1, what); }
    asked = 0; await save({ ...named, r: 'R' }); one.state.config.providers.push({ id: 'r', label: 'R', model: 'm1' }); await wait(700); assert.equal(asked, 0, 'the answer to the change came meanwhile');
  } finally { globalThis.removeEventListener('ruyi:settings-refresh', count); }
});

test('service and CLI defaults from another window reach only threads that follow them', async () => {
  const a = { id: 'a', engineRoute: byApi }, one = await head(a, { newLook: true });
  const change = async reasoningEffort => {
    await program.mutateConfig(config => {
      config.newLook = true;
      config.claudeThinkingEffort = 'low';
      config.providers = [{ id: 'p', baseUrl: 'https://private.example', model: 'm1', reasoningEffort }];
    });
    const frame = program.eventStreamRing.filter(row => row.event === 'config.written').at(-1).data;
    assert.ok(!JSON.stringify(frame).includes('private.example'));
    one.settings(frame);
  };
  one.open('model');
  await change('high');
  assert.equal(one.menu('model').hidden, true);
  assert.ok(one.says('model').includes(' · High'));
  assert.equal(one.state.config.providers[0].label, 'P');
  one.heard({ sessionId: 'a', choicesAt: 1, engineRoute: byApi, threadEffort: '' });
  await change('low');
  assert.ok(!one.says('model').includes(' · '), one.says('model'));
  one.heard({ sessionId: 'a', choicesAt: 2, engineRoute: { engine: 'agent', agentCliType: 'claude' } });
  assert.ok(one.says('model').includes(' · Low'));
  one.open('model');
  one.settings({ rights: { newLook: false } });
  assert.equal(one.menu('model').hidden, true);
});

test('a failed effort change permits retry, and a competing choice closes the old menu', async () => {
  const a = { id: 'a', engineRoute: byApi, threadEffort: 'low' }, one = await head(a);
  one.open('model'); one.press('model', 'High'); one.press('model', 'Low');
  assert.equal(one.change().length, 1);
  await one.change()[0].refuse({ code: 'session.invalid_effort' });
  assert.equal(a.threadEffort, 'low');
  one.press('model', 'High');
  assert.equal(one.change().length, 2);
  one.heard({ sessionId: a.id, engineRoute: byApi, threadEffort: '', choicesAt: 3 });
  assert.equal(one.menu('model').hidden, true);
  one.open('permission');
  await one.change()[1].answer({ ok: true, choicesAt: 2, session: { ...a, threadEffort: 'high' } });
  assert.equal(a.threadEffort, '');
  assert.equal(one.menu('permission').hidden, false);
});

test('a partial save explains what persisted, and late errors stay out of another thread', async () => {
  const a = { id: 'a', engineRoute: byApi }, one = await head(a);
  const tray = page.add('div', 'toastTray');
  one.open('model'); one.press('model', 'High');
  await one.change()[0].answer({ ok: true, session: { ...a, threadEffort: 'high' }, choicesAt: 3, effortDefaultSaved: false });
  assert.ok(tray.textContent.includes(zh['look.think.threadOnly']));
  assert.equal(a.threadEffort, 'high');
  one.press('model', 'Low');
  one.state.currentSession = { id: 'b', engineRoute: byApi }; one.thread.render();
  tray.replaceChildren();
  await one.change()[1].refuse({ code: 'session.effort_unavailable' });
  assert.equal(tray.childElementCount, 0);
});

test('a restored choice has a newer stamp even when the file is older, and leaves typing alone', async () => {
  const session = { id: 'a', updatedAt: at(4), desktopTools: true, engineRouteScope: 'thread', engineRoute: byOther };
  const one = await head(session), input = page.add('textarea', 'promptInput');
  input.value = 'unfinished';
  one.heard({ sessionId: 'a', updatedAt: at(1), choicesAt: 3, desktopTools: false, engineRouteScope: null, engineRoute: byApi, permissionMode: 'plan' });
  one.heard({ sessionId: 'a', updatedAt: at(4), choicesAt: 2, engineRoute: byOther, permissionMode: 'auto' });
  assert.deepEqual([session.desktopTools, session.engineRouteScope, session.engineRoute, session.permissionMode, input.value], [false, undefined, byApi, 'plan', 'unfinished']);
  assert.ok(one.says('permission').includes(zh['look.rights.plan']));
});

test('the program tells every window what holds from now on, also while a turn runs, and says nothing of keys', async () => {
  const told = name => program.eventStreamRing.filter(frame => frame.event === name).map(frame => frame.data), made = await program.createSession({ title: 'x', cwd: root }), id = made.id;
  await program.updateSessionMeta(id, { title: 'y' }); assert.deepEqual(told('thread.choices'), [], 'a new name is no choice');
  await program.updateSessionMeta(id, { permissionMode: 'plan', engineRoute: byApi }); const [one] = told('thread.choices');
  assert.deepEqual([one.sessionId, one.permissionMode, one.engineRoute, one.stewardWatch], [id, 'plan', byApi, null]); assert.ok(one.updatedAt >= made.updatedAt);
  // While a turn runs the file waits until it is over; the choice holds at once, and is told at once.
  program.activeChildren.set(id, { session: { id } });
  try {
    // Two changes in the same turn: neither the news nor the answer brings back what the file still says.
    await program.updateSessionMeta(id, { engineRoute: byOther }); await program.updateSessionMeta(id, { threadEffort: 'max' }); await program.updateSessionMeta(id, { stewardWatch: true }); const answer = await program.updateSessionMeta(id, { permissionMode: 'acceptEdits' }), both = told('thread.choices').at(-1);
    for (const one of [answer, both]) assert.equal(one.threadEffort, 'max');
    for (const one of [answer, both]) assert.deepEqual([one.permissionMode, one.engineRoute, one.stewardWatch], ['acceptEdits', byOther, true]);
    const stamps = told('thread.choices').map(frame => frame.choicesAt); assert.deepEqual(stamps, [...new Set(stamps)].sort((x, y) => x - y)); assert.equal(program.choicesAt(answer), both.choicesAt, 'the answer carries the number of its own change'); assert.ok(both.choicesAt >= Date.now() - 60000, 'and goes on counting upwards after a start');
    await program.updateSessionMeta(id, { permissionMode: null, stewardWatch: false }); const last = told('thread.choices').at(-1); assert.deepEqual([last.permissionMode, last.stewardWatch], [null, false]); } finally { program.activeChildren.delete(id); }
  await program.mutateConfig(config => { config.permissionMode = 'plan'; config.providers = [{ id: 'p', label: 'P', baseUrl: 'https://api.example.com', apiKey: 'sk-secret-of-the-test', model: 'm1' }]; return config; });
  const { rights } = told('config.written').at(-1), config = await program.readConfig(); assert.equal(rights.permissionMode, 'plan'); assert.ok(!JSON.stringify(told('config.written')).includes('secret'));
  assert.equal(rights.useClaudeCode, config.useClaudeCode);
  for (const [key, value] of Object.entries(rights)) assert.deepEqual(value, config[key], `${key} is what the settings say`);
  // Going back to the default is judged at the moment it is made, not a moment before: the default may have been changed in between (session-permission-mode.e2e ⑤ has the rest).
  await program.updateSessionMeta(id, { permissionMode: 'default' }); const yes = followNeeds => program.updateSessionMeta(id, { permissionMode: null }, { assertCurrent: followNeeds }), before = program.followNeedsYes({ permissionMode: null });
  await program.mutateConfig(config => { config.permissionMode = 'bypass'; return config; }); await assert.rejects(yes(before), error => error.code === 'permission.confirm_required' && error.permissionMode === 'bypass');
  assert.equal(told('thread.choices').at(-1).permissionMode, 'default', 'nothing was changed'); await assert.rejects(yes(program.followNeedsYes({ permissionMode: null, confirm: true, follows: 'auto' }))); await yes(program.followNeedsYes({ permissionMode: null, confirm: true, follows: 'bypass' })); assert.equal(told('thread.choices').at(-1).permissionMode, null);
  assert.equal(typeof program.followNeedsYes({ permissionMode: [] }), 'function', 'whatever the program takes for "no level"');
  await program.applyConfigPatch({ stewardAutoActions: { answer: false } }, { by: 'you' }); const actions = (await program.applyConfigPatch({ stewardAutoActions: { retry: false } }, { by: 'you' })).stewardAutoActions; assert.deepEqual([actions.answer, actions.retry, actions.newThread], [false, false, true], 'one switch is one switch: the others stay as they are now');
  for (const key of ['toolAllowRules', 'activeProvider', 'agentCliType', 'stewardEnabledV1', 'stewardExemptDelegationV1', 'stewardAutoActions']) assert.ok(key in rights, `${key}: the menu of the rights speaks of it`);
});

test('Settings that are open follow another window: the next switch pressed here does not switch on again what was switched off there', async () => {
  page.document.body.replaceChildren(); page.fromIndex(); page.document.documentElement.setAttribute('data-look', 'next');
  const saved = [], state = { status: {}, config: { stewardEnabledV1: true, stewardExemptDelegationV1: true, permissionMode: 'default', providers: [{ id: 'p', label: 'P', model: 'm1' }], activeProvider: 'p', stewardAutoActions: { retry: true, resume: null, relay: false, newThread: true, answer: true, schedule: true, continueUnfinished: true } } };
  const { createStewardSettingsDomain } = await page.load('steward-settings.js'), { announceConfigChanged } = await page.load('util.js'), at = id => page.document.getElementById(id);
  const settings = createStewardSettingsDomain({ api: async () => ({ ok: true }), t, state, saveConfigPartial: async patch => { saved.push(patch); return true; } }); settings.bindStewardSettings(); settings.fillStewardSettings();
  assert.equal(at('cfgStewardAutoAnswer').checked, true); at('cfgStewardMaxTurnsPerHour').value = '7';
  Object.assign(state.config, { permissionMode: 'plan', stewardExemptDelegationV1: false, stewardAutoActions: { ...state.config.stewardAutoActions, answer: false } }); announceConfigChanged('push');
  assert.deepEqual([at('cfgStewardAutoAnswer').checked, at('cfgStewardExemptDelegation').checked, at('cfgStewardDefaultPermission').value], [false, false, 'plan']); assert.equal(at('cfgStewardMaxTurnsPerHour').value, '7', 'a number that is being typed stays');
  page.choose(at('cfgStewardAutoRetry'), false); await page.wait(); assert.deepEqual(saved.at(-1), { stewardAutoActions: { retry: false } }, 'only what was pressed: the others may have been changed elsewhere this very moment'); page.choose(at('cfgStewardAutoContinue'), false); await page.wait(); assert.deepEqual(saved.at(-1), { stewardAutoActions: { continueUnfinished: false } });
  Object.assign(state.config, { stewardEnabledV1: false }); announceConfigChanged('push'); assert.equal(at('cfgStewardMaxParallelThreads').disabled, true, 'the limits belong to the steward, and he is off'); Object.assign(state.config, { stewardEnabledV1: true }); announceConfigChanged('push'); assert.equal(at('cfgStewardMaxParallelThreads').disabled, false);
  // The question before a wide level says that he answers only where he does (13k stewardAnswerGate).
  const asks = mode => { page.choose(at('cfgStewardDefaultPermission'), mode); return at('cfgStewardPermissionConfirmList').textContent; }, he = [zh['stewardShell.permission.confirm2'], zh['stewardShell.permission.bypassConfirm1'], zh['look.rights.answers']];
  for (const mode of ['auto', 'bypass']) assert.ok(!he.some(words => asks(mode).includes(words)), asks(mode)); assert.ok(asks('bypass').includes(zh['look.rights.bypass.does']));
  state.config.stewardAutoActions.answer = true; assert.ok(asks('auto').includes(zh['stewardShell.permission.confirm2']) && asks('bypass').includes(zh['stewardShell.permission.bypassConfirm1']));
  // A question that is open when its reasons change is not left standing.
  assert.equal(at('cfgStewardPermissionConfirm').hidden, false); page.fire(at('stewardShieldBtn'), 'click'); at('stewardShieldMenu').querySelector('[data-permission-mode="auto"]').click(); assert.ok(at('stewardShieldMenu').textContent.includes(zh['stewardShell.permission.confirm2']));
  state.config.stewardAutoActions = { ...state.config.stewardAutoActions, answer: false }; announceConfigChanged('push'); assert.deepEqual([at('cfgStewardPermissionConfirm').hidden, at('stewardShieldMenu').hidden], [true, true]);
  state.config.useClaudeCode = false;
  state.sessions = [{ id: 'other', usesClaudeCode: true, permissionMode: null }];
  assert.ok(asks('auto').includes(zh['look.rights.everywhere.self']));
  page.fire(at('stewardShieldBtn'), 'click');
  assert.ok(at('stewardShieldMenu').textContent.includes(zh['look.rights.everywhere.cli']));
  at('stewardShieldMenu').querySelector('[data-permission-mode="auto"]').click();
  assert.ok(at('stewardShieldMenu').textContent.includes(zh['look.rights.everywhere.self']));
  page.document.documentElement.removeAttribute('data-look');
  assert.ok(asks('auto').includes(zh['look.rights.everywhere.self']));
});
