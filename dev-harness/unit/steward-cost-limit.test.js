'use strict';
// Plan 170, item 5: no daily limit on cost unless somebody sets one, and a limit that was reached is written down: when, and why.
//
// Why the old code is red: the settings began with 5 for the steward and 50 for all threads ([1] [2]), and reaching a limit left nothing behind but a
// line of the technical log ([3] [4]) - a steward that looks after threads overnight stopped in the evening, and in the morning nobody could tell.
require('../lib/self-isolate-home');
const { test, before, after, beforeEach } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { pathToFileURL } = require('node:url');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cost-')); process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const api = require('../lib/server-internals').loadServerInternals(['paths', 'normalizeConfig', 'defaultConfig', 'stewardCircuitCheck', 'stewardArbiterBudget', 'stewardArbiter', 'stewardRunnerRuntime', 'stewardDecisionsRead'], { withEval: true });
const KEYS = ['stewardMaxCostPerDay', 'stewardGlobalMaxCostPerDay'], both = config => KEYS.map(key => config[key]);
const read = raw => { const { config, persisted } = api.normalizeConfig(raw); return { now: both(config), stored: both(persisted) }; };
let spent = 0;
before(() => api.__eval('spent => { usageTodayCost = async () => ({ cost: spent(), currency: "CNY" }); }')(() => spent));
beforeEach(() => { spent = 0; api.stewardArbiter.costCache = { at: 0, value: null }; });
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
const rows = async tool => (await api.stewardDecisionsRead({ limit: 200 })).rows.filter(row => new RegExp('^' + tool).test(row.tool)).reverse();
const restart = () => api.__eval('typeof stewardCostStops === "undefined" ? null : stewardCostStops.clear()');

test('[1] nobody set a limit: there is none, and none is written into the settings', () => {
  const none = { now: [0, 0], stored: [undefined, undefined] };
  assert.deepEqual(both(api.defaultConfig()), [0, 0]);
  assert.deepEqual(read(null), none, 'a new installation');
  assert.deepEqual(read({ configSchema: 14, locale: 'zh-CN', configExplicitKeysV1: ['locale'] }), none, 'an installation of 3.0 to 3.3, and one that was back in 3.3: those write only what somebody changed');
  for (const configSchema of [11, 12]) assert.deepEqual(read({ configSchema, stewardMaxCostPerDay: 1, stewardGlobalMaxCostPerDay: 20 }), none, '2.7 and 2.8 wrote every number into the file, and 1 and 20 were theirs');
});

test('[2] a number of one\'s own stays, also when it is the old one, and also no limit', () => {
  const set = (steward, all, more = {}) => read({ configSchema: 14, stewardMaxCostPerDay: steward, stewardGlobalMaxCostPerDay: all, ...more });
  assert.deepEqual(set(5, 50, { configExplicitKeysV1: KEYS }), { now: [5, 50], stored: [5, 50] });
  assert.deepEqual(set(5, 50), { now: [5, 50], stored: [5, 50] }, 'written into the file by hand');
  for (const configSchema of [11, 12]) assert.deepEqual(set(5, 50, { configSchema }), { now: [5, 50], stored: [5, 50] }, '5 and 50 began with 3.1: in a file of 2.7 or 2.8 somebody wrote them');
  assert.deepEqual(set(1, 20), { now: [1, 20], stored: [1, 20] }, 'since 3.0 a file holds only what somebody changed');
  assert.deepEqual(set(0, 0, { configExplicitKeysV1: KEYS }), { now: [0, 0], stored: [0, 0] });
  assert.deepEqual(set(1, 20, { configSchema: 11, configExplicitKeysV1: KEYS }).now, [1, 20], 'back from a visit to a version before the list');
});

test('[3] the steward: one line when it stops, none again after a restart, one when it goes on', async () => {
  const check = (limit, trigger = 'inbox') => api.stewardCircuitCheck({ stewardMaxTurnsPerHour: 100, stewardMaxCostPerDay: limit }, trigger);
  spent = 5.2; api.stewardRunnerRuntime.queue = [{}, {}, {}];
  assert.equal(await check(0), null, 'no limit, however much was spent'); assert.deepEqual(await rows('steward_cost'), []);
  const [first, second] = await Promise.all([check(5), check(5, 'user')]);
  assert.deepEqual([first.kind, first.limit, first.spent, second.since], ['cost_per_day', 5, 5.2, first.since]);
  restart(); const later = await check(5);
  const [stopped, ...more] = await rows('steward_cost');
  assert.deepEqual([stopped.tool, stopped.args, more], ['steward_cost_stopped', { spent: '5.2 CNY', limit: 5, waiting: 3 }, []]);
  assert.ok(Math.abs(Date.parse(first.since) - Date.parse(stopped.at)) < 2000); assert.equal(later.since, stopped.at, 'the time is the one of the stop and not of the last look');
  const at = new Date(stopped.at); assert.match(later.detail, new RegExp(`${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')} 起停着`));
  assert.equal(await check(20), null); assert.equal(await check(20), null);
  assert.deepEqual((await rows('steward_cost')).map(row => row.tool), ['steward_cost_stopped', 'steward_cost_over']);
  spent = 21; await check(20); assert.equal((await rows('steward_cost')).length, 3, 'the next limit is a stop of its own');
  api.stewardRunnerRuntime.queue = [];
});

test('[4] all threads together: the same, by itself', async () => {
  const look = async limit => { api.stewardArbiter.costCache = { at: 0, value: null }; return api.stewardArbiterBudget({ stewardGlobalMaxCostPerDay: limit }); };
  spent = 50; assert.equal(await look(0), null);
  assert.equal((await look(50)).axis, 'cost_per_day'); await look(50);
  assert.deepEqual((await rows('threads_cost')).map(row => [row.tool, row.args.limit]), [['threads_cost_stopped', 50]]);
  spent = 0; assert.equal(await look(50), null, 'the next day');
  assert.deepEqual((await rows('threads_cost')).map(row => row.tool), ['threads_cost_stopped', 'threads_cost_over']);
});

test('[5] the page says it in both languages, and 0 as no limit', async () => {
  const { costStopWords, STEWARD_TOOL_LABEL_KEYS } = await import(pathToFileURL(path.resolve(__dirname, '../../ruyi-workbench/app/public/js/steward-chips.js')));
  const written = [...await rows('steward_cost'), ...await rows('threads_cost')]; assert.ok(written.length >= 5);
  for (const lang of ['zh-CN', 'en-US']) {
    const words = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../../ruyi-workbench/app/public/locales/${lang}.json`), 'utf8')), t = (key, params = {}) => words[key].replace(/\{\{(\w+)\}\}/g, (all, name) => name in params ? params[name] : all);
    for (const row of written) for (const text of [t(STEWARD_TOOL_LABEL_KEYS[row.tool]), costStopWords(row, t)]) assert.ok(text && !/\{\{|undefined|NaN/.test(text), text);
    assert.match(costStopWords(written[0], t), /5\.2 CNY.*5.*3/); assert.match(words['settings.limits.usdNote'], /^0 /);
  }
  assert.equal(costStopWords({ tool: 'steward_thread_new', args: {} }, key => key), '');
});
