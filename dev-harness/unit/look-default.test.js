'use strict';
// 4.0: the new look is the look (config.newLook). Who gets it, who keeps the one before, who is told, and what the very first byte of the page says.
//   The settings of 3.5 below are what the real 3.5.0 wrote in each case (dev run of the tag, 2027-01-02): it keeps only what somebody has set, so "never chose" and
//   "switched on once and off again" are two different files. Its browser noted "the old one" for both; that note is not asked any more.
const { test, after, before } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-look-default-')); Object.assign(process.env, { WIN_CLAUDE_WORKBENCH_HOME: root, RUYI_HOME: root });
const S = require('../lib/server-internals').loadServerInternals(['normalizeConfig', 'readConfig', 'serveStatic', 'mutateConfig', 'invalidateConfigReads', 'flushWorkbenchLogs', 'paths', 'CONFIG_SCHEMA']);
after(async () => { await S.flushWorkbenchLogs({ allowFailure: true }); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
const KEYS = ['activeProvider', 'defaultWorkspace', 'locale', 'permissionMode', 'providers', 'theme', 'useClaudeCode', 'workspaces'];
const of35 = (look, more = {}) => ({ configSchema: 15, configExplicitKeysV1: [...KEYS, ...(look === undefined ? [] : ['newLook'])].sort(), version: '3.5.0', useClaudeCode: false, permissionMode: 'default', theme: 'dark', locale: 'zh-CN',
  activeProvider: '', workspaces: [], subagentBudgetMigrated: true, searchBackendMigrated: true, ...(look === undefined ? {} : { newLook: look }), ...more });

test('who gets which look, and who is told that the page has changed', () => {
  const says = raw => { const { config, persisted } = S.normalizeConfig(raw); return [config.newLook, config.newLookSince === 'due', persisted.newLook, persisted.newLookSince === 'due']; };
  assert.equal(S.CONFIG_SCHEMA, 16);
  assert.deepEqual(says(null), [true, false, undefined, false], 'a new installation: new, and there is nothing to go back to');
  assert.deepEqual(says({}), [true, false, undefined, false], 'an empty file');
  assert.deepEqual(says(of35()), [true, true, undefined, true], '3.5, never chose: new, told, and the choice stays open');
  assert.deepEqual(says(of35(false)), [false, false, false, false], '3.5, on once and off again: the old one stays, without a word');
  assert.deepEqual(says(of35(true)), [true, false, true, false], '3.5, chose it: nothing changes for them');
  assert.deepEqual(says({ configSchema: 12, version: '2.8.0', theme: 'dark', permissionMode: 'auto' }), [true, true, undefined, true], 'older than the two looks: as 3.5');
  assert.deepEqual(says({ configSchema: 15, newLook: true }), [true, false, undefined, false], 'the preview as it is seeded');
  assert.deepEqual(says({ ...of35(true), version: '4.0.0-preview.4' }), [true, false, true, false], 'the preview after its first start');
  assert.deepEqual(says(of35(undefined, { newLook: false })), [false, false, false, false], 'written into the file by hand');
  for (const odd of [{ newLook: { toString: null } }, { newLook: true, newLookSince: { toString: null } }, { newLook: true, newLookSince: 5 }]) { const { config } = S.normalizeConfig(odd); assert.deepEqual([config.newLook, config.newLookSince], [true, '']); }
});

test('a second start tells nobody a second day, and a choice outlives the way back to 3.5', () => {
  const first = S.normalizeConfig(of35()).persisted, since = '2027-01-01T08:00:00.000Z', again = S.normalizeConfig({ ...first, newLookSince: since }).config;
  assert.equal(again.newLookSince, since); assert.equal(S.normalizeConfig({ ...first, newLookSince: 'soon' }).config.newLookSince, '');
  const shut = S.normalizeConfig({ ...first, newLookSince: undefined, configExplicitKeysV1: first.configExplicitKeysV1.filter(key => key !== 'newLookSince') }); assert.equal(shut.config.newLookSince, '', 'clicked away: it does not come back'); assert.equal(shut.config.newLook, true);
  const gone = S.normalizeConfig({ ...first, newLookSince: '' }).persisted; assert.deepEqual([S.normalizeConfig(gone).config.newLookSince, S.normalizeConfig({ ...gone, configSchema: 15 }).config.newLookSince], ['', ''], 'nor after 3.5 was there in between');
  const back = S.normalizeConfig({ ...first, newLook: false, configExplicitKeysV1: [...first.configExplicitKeysV1, 'newLook'] }).persisted; assert.equal(back.newLook, false);
  assert.deepEqual([S.normalizeConfig({ ...back, configSchema: 15 }).config.newLook, S.normalizeConfig({ ...back, configSchema: 15 }).config.newLookSince], [false, first.newLookSince], '3.5 in between writes its own number: the word of the person stays');
});

test('the page comes with its mark: nothing has to be read, and nothing is painted in the wrong look', async () => {
  const head = async () => { const { status, body } = await S.serveStatic('/', { headers: { 'user-agent': 'Mozilla/5.0' }, socket: { remoteAddress: '127.0.0.1' } }); assert.equal(status, 200); return /<html[^>]*>/.exec(body)[0]; };
  const as = async raw => { fs.mkdirSync(path.dirname(S.paths.config), { recursive: true }); if (raw) fs.writeFileSync(S.paths.config, typeof raw === 'string' ? raw : JSON.stringify(raw)); else fs.rmSync(S.paths.config, { force: true }); S.invalidateConfigReads(); return head(); };
  const next = '<html lang="zh-CN" class="is-app" data-look="next">', old = '<html lang="zh-CN" class="is-app">';
  assert.equal(await as(of35()), next); assert.equal(await as(of35(false)), old); assert.equal(await as(of35(true)), next);
  await S.mutateConfig(config => { config.newLook = false; }); assert.equal(await head(), old, 'switched off a moment ago'); await S.mutateConfig(config => { config.newLook = true; }); assert.equal(await head(), next);
});

test('a module that never comes does not leave the page empty: what is there can be seen after twenty seconds', () => {
  const timers = [], marks = {}, document = { readyState: 'loading', addEventListener() {}, documentElement: { setAttribute: (name, value) => { marks[name] = value; } } };
  require('node:vm').runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/early.js'), 'utf8'), { window: {}, document, Set, Map, setTimeout: (run, ms) => timers.push([run, ms]) });
  assert.deepEqual([timers.map(([, ms]) => ms), marks], [[20000], {}]); timers[0][0](); assert.deepEqual(marks, { 'data-stands': '' });
});

let page, note;
before(async () => { page = require('../lib/page-dom').openPage({ api: async () => ({ ok: true }) }); page.fromIndex(); await (await page.load('i18n.js')).setLocale('zh-CN'); note = await page.load('look-note.js'); });
test('the line of the first day: on that day only, and gone after one click', async () => {
  const at = Date.parse('2027-01-02T08:00:00Z'), config = { newLook: true, newLookSince: '2027-01-02T08:00:00.000Z' }, hour = 3600000;
  assert.deepEqual([note.sayNewLook(config, at), note.sayNewLook(config, at + 23 * hour), note.sayNewLook(config, at + 24 * hour), note.sayNewLook(config, at - hour)], [24 * hour, hour, 0, 0]);
  assert.deepEqual([{ newLook: true }, { newLook: true, newLookSince: '' }, { ...config, newLook: false }, null].map(one => note.sayNewLook(one, at)), [0, 0, 0, 0]);
  assert.ok(note.sayNewLook({ newLook: true, newLookSince: 'due' }, at) > 0, 'no page has shown it yet, however long ago the program was started');
  const { document: doc } = page, { CONFIG_CHANGED_EVENT } = await page.load('util.js'), { t } = await page.load('i18n.js'), bar = doc.getElementById('lookNoteBar'), state = { config: {} }, sent = []; let works = true;
  doc.documentElement.setAttribute('data-look', 'next');
  const save = async patch => { sent.push(patch); if (works) { Object.assign(state.config, patch); doc.dispatchEvent(new Event(CONFIG_CHANGED_EVENT)); } return works; }, tell = more => { state.config = { newLook: true, newLookSince: new Date().toISOString(), ...more }; doc.dispatchEvent(new Event(CONFIG_CHANGED_EVENT)); };
  note.bindLookNote({ state, save }); assert.equal(bar.hidden, true, 'nothing is known yet'); tell(); assert.equal(bar.hidden, false);
  assert.deepEqual([...bar.children].slice(0, 3).map(one => one.textContent), [t('look.note'), t('look.note.back'), t('look.note.place')]);
  const [back, shut] = bar.querySelectorAll('button'), press = async one => { one.click(); await page.wait(); };
  works = false; await press(shut); assert.equal(bar.hidden, false, 'not saved: it stays'); works = true; await press(shut); assert.equal(bar.hidden, true); assert.deepEqual(sent.at(-1), { newLookSince: '' });
  tell({ newLookSince: 'due' }); await page.wait(); assert.equal(bar.hidden, false); assert.ok(Math.abs(Date.now() - Date.parse(state.config.newLookSince)) < 60000, 'the day begins with the first page that shows it');
  state.config.newLookSince = new Date(Date.now() - 24 * hour + 30).toISOString(); doc.dispatchEvent(new Event(CONFIG_CHANGED_EVENT)); assert.equal(bar.hidden, false); await new Promise(done => setTimeout(done, 1200)); assert.equal(bar.hidden, true, 'a window that stays open longer than the day');
  tell(); await press(back); assert.equal(bar.hidden, true); assert.deepEqual(sent.at(-1), { newLookSince: '', newLook: false });
  doc.documentElement.removeAttribute('data-look'); tell(); assert.equal(bar.hidden, true, 'never in the look before');
});
