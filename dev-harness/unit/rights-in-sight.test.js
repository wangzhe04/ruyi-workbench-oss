'use strict';
// 3.5 面6: the sentence about the rights below the box speaks of the thread that is on the page, as it is now (public/js/thread-head.js, steward-chips.js, quiet-choices.js).
//   1 the answer to a change that comes when another thread is on the page already belongs to the thread it was made for; an older answer does not undo a newer one
//   2 the same thread read anew, the steward told to leave it alone, another window: the sentence and the menu say what holds now
//   3 the same for the settings that a thread without a level of its own goes by
//   4 what the program says of it when something is changed (02 updateSessionMeta, 13r)
const { after, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-rights-in-sight-'));
Object.assign(process.env, { HOME: path.join(root, 'home'), USERPROFILE: path.join(root, 'home'), RUYI_HOME: path.join(root, 'data'), WIN_CLAUDE_WORKBENCH_HOME: path.join(root, 'data') });
fs.mkdirSync(process.env.RUYI_HOME, { recursive: true });
after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } });
const { openPage, PUBLIC, tick } = require('../lib/page-dom');
const program = require('../lib/server-internals').loadServerInternals(['updateSessionMeta', 'saveSession', 'createSession', 'mutateConfig', 'readConfig', 'eventStreamRing', 'activeChildren']);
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
  assert.ok(event('follows', true).endsWith(now)); assert.ok(!told().includes('Claude Code'), 'nor does the line above the box say it any longer');
  event('refuses', true); sayRights(bar, null); assert.ok(one.says('permission').endsWith(now), 'the turn is over');
  // While it runs the menu says so beforehand; for a service of one's own it is the next step.
  assert.ok(!one.open('permission').includes(zh['look.rights.running.cli'])); page.document.getElementById('talkStopBtn').hidden = false; assert.ok(one.open('permission').includes(zh['look.rights.running.cli']));
  one.state.currentSession = { ...a, updatedAt: at(2), engineRoute: byApi }; one.thread.render(); assert.ok(!one.open('permission').includes(zh['look.rights.running.cli']));
});

test('the program tells every window what holds from now on, also while a turn runs, and says nothing of keys', async () => {
  const told = name => program.eventStreamRing.filter(frame => frame.event === name).map(frame => frame.data), made = await program.createSession({ title: 'x', cwd: root }), id = made.id;
  await program.updateSessionMeta(id, { title: 'y' }); assert.deepEqual(told('thread.choices'), [], 'a new name is no choice');
  await program.updateSessionMeta(id, { permissionMode: 'plan', engineRoute: byApi }); const [one] = told('thread.choices');
  assert.deepEqual([one.sessionId, one.permissionMode, one.engineRoute, one.stewardWatch], [id, 'plan', byApi, null]); assert.ok(one.updatedAt >= made.updatedAt);
  // While a turn runs the file waits until it is over; the choice holds at once, and is told at once.
  program.activeChildren.set(id, { session: { id } });
  try { await program.updateSessionMeta(id, { permissionMode: null, stewardWatch: false }); const last = told('thread.choices').at(-1); assert.deepEqual([last.permissionMode, last.stewardWatch], [null, false]); } finally { program.activeChildren.delete(id); }
  await program.mutateConfig(config => { config.permissionMode = 'plan'; config.providers = [{ id: 'p', label: 'P', baseUrl: 'https://api.example.com', apiKey: 'sk-secret-of-the-test', model: 'm1' }]; return config; });
  const { rights } = told('config.written').at(-1), config = await program.readConfig(); assert.equal(rights.permissionMode, 'plan'); assert.ok(!JSON.stringify(told('config.written')).includes('secret'));
  for (const [key, value] of Object.entries(rights)) assert.deepEqual(value, config[key], `${key} is what the settings say`);
  for (const key of ['activeProvider', 'agentCliType', 'stewardEnabledV1', 'stewardExemptDelegationV1', 'stewardAutoActions']) assert.ok(key in rights, `${key}: the menu of the rights speaks of it`);
});
