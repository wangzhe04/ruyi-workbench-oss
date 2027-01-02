'use strict';
// 4.0: money limits nothing and is not kept. Settings about money of the versions before are dropped unread, whatever is in them, and limits of any
// size stop neither the steward nor the threads. What keeps something from running without end stays: turns per hour.
require('../lib/self-isolate-home');
const { test, before, beforeEach, after } = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-cost-')); process.env.RUYI_HOME = process.env.WIN_CLAUDE_WORKBENCH_HOME = root;
const api = require('../lib/server-internals').loadServerInternals(['paths', 'normalizeConfig', 'defaultConfig', 'sanitizeProvider', 'readConfig', 'normalizeMissionContainer',
  'stewardArbiterBlocked', 'stewardArbiterGrant', 'stewardRunClaimedTurn',
  'stewardCircuitCheck', 'stewardArbiterBudget', 'stewardArbiter', 'stewardArbiterState', 'stewardRunnerRuntime', 'stewardAppendDecision', 'stewardDecisionsRead', 'stewardNormalizeMissionChange', 'stewardConfigTierFor'], { withEval: true });
const MONEY = ['stewardMaxCostPerDay', 'stewardGlobalMaxCostPerDay', 'usageBudget', 'claudePricing'];
const PRICES = { inputPerM: 3, outputPerM: 15, currency: 'USD' };
const OLD = { stewardMaxCostPerDay: 0.01, stewardGlobalMaxCostPerDay: 0.01, usageBudget: { monthly: 1, currency: 'CNY' }, claudePricing: PRICES };

before(() => {
  const usage = path.join(root, 'usage'); fs.mkdirSync(usage, { recursive: true });
  const ts = new Date().toISOString(), row = { ts, sessionId: 'steward', engine: 'openai', provider: 'p', model: 'm', inTok: 10, outTok: 5, cachedInTok: 0, cost: 9999, currency: 'CNY', costTrusted: true, turnSeq: 1, kind: 'aux', note: 'steward' };
  fs.writeFileSync(path.join(usage, ts.slice(0, 7) + '.jsonl'), JSON.stringify(row) + '\n');
});
beforeEach(() => { api.stewardArbiter.turns = []; api.stewardRunnerRuntime.turns = []; });
after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

test('old settings about money are read without an error and are gone, other unknown ones stay', () => {
  for (const key of MONEY) assert.ok(!(key in api.defaultConfig()), key);
  const odd = { stewardMaxCostPerDay: 'much', stewardGlobalMaxCostPerDay: {}, usageBudget: 'bad', claudePricing: [] };
  for (const configSchema of [11, 12, 15, 99]) for (const values of [OLD, odd]) {
    const { config, persisted } = api.normalizeConfig({ configSchema, ...values, locale: 'en-US', unknownFutureKey: 1, configExplicitKeysV1: [...MONEY, 'locale'] });
    for (const key of MONEY) assert.ok(!(key in config) && !(key in persisted) && !config.configExplicitKeysV1.includes(key), `${configSchema} ${key}`);
    assert.deepEqual([persisted.locale, persisted.unknownFutureKey], ['en-US', 1]);
    assert.deepEqual(api.normalizeConfig(persisted).changed, false, 'the cleaned file is not written again');
  }
  assert.ok(!('pricing' in api.sanitizeProvider({ id: 'p', label: 'P', baseUrl: 'https://p.example/v1', pricing: { ...PRICES, models: [{ model: 'm', inputPerM: 1 }] } })));
  for (const key of MONEY) assert.equal(api.stewardConfigTierFor(key), 'forbidden', 'the steward cannot write one back');
});

test('the file on the disk is cleaned at the first reading', async () => {
  fs.mkdirSync(path.dirname(api.paths.config), { recursive: true });
  fs.writeFileSync(api.paths.config, JSON.stringify({ configSchema: 15, locale: 'en-US', ...OLD, configExplicitKeysV1: ['locale', ...MONEY] }));
  const config = await api.readConfig();
  for (const key of MONEY) assert.ok(!(key in config), key);
  const file = JSON.parse(fs.readFileSync(api.paths.config, 'utf8'));
  assert.deepEqual([file.locale, ...MONEY.map(key => key in file)], ['en-US', false, false, false, false]);
});

test('a mission of an older version loads without its limit on cost', () => {
  const mission = api.normalizeMissionContainer({ schema: 1, missionId: 'mission_1', title: 'T', budget: { maxCost: 5, currency: 'CNY' }, sessionIds: ['sess_1'] });
  assert.deepEqual([mission.title, mission.sessionIds, 'budget' in mission], ['T', ['sess_1'], false]);
});

test('however much was spent, neither the steward nor a thread is stopped, and the turns of an hour still count', async () => {
  const limits = { stewardMaxTurnsPerHour: 2, stewardGlobalMaxTurnsPerHour: 2, stewardMaxCostPerDay: 0.01, stewardGlobalMaxCostPerDay: 0.01 };
  for (const trigger of ['inbox', 'user']) assert.equal(await api.stewardCircuitCheck(limits, trigger), null, trigger);
  assert.equal(api.stewardArbiterBudget(limits), null);
  assert.ok(!('day' in await api.stewardArbiterState(limits)));
  api.stewardRunnerRuntime.turns = [Date.now(), Date.now()]; api.stewardArbiter.turns = [Date.now(), Date.now()];
  assert.deepEqual([(await api.stewardCircuitCheck(limits, 'inbox')).kind, await api.stewardCircuitCheck(limits, 'user')], ['turns_per_hour', null]);
  assert.deepEqual(api.stewardArbiterBudget(limits), { axis: 'turns_per_hour', spent: 2, limit: 2 });
});

test('typed and spoken thread messages use a slot but neither spend nor wait for automatic turns', async () => {
  const cfg = { stewardGlobalMaxTurnsPerHour: 1, stewardMaxParallelThreads: 1 };
  const entry = (source, spoken = false) => ({ sessionId: 'sess_123456789abcdef0', cwdKey: 'one', executionOwner: { source, userWords: [{ content: 'hello', meta: { spoken } }] } });
  const automatic = entry('scheduler', true);
  api.stewardArbiterGrant(automatic).release();
  for (const source of ['scheduler', 'agent_wake', 'thread_relay', 'steward', 'unknown']) {
    assert.equal((await api.stewardArbiterBlocked(entry(source, true), cfg)).budget.axis, 'turns_per_hour', source);
  }
  for (const spoken of [false, true]) {
    const message = entry('http', spoken);
    assert.equal(await api.stewardArbiterBlocked(message, cfg), null);
    api.stewardArbiter.queue.push({ ...automatic, sessionId: 'sess_aaaaaaaaaaaaaaaa', wait: { budget: api.stewardArbiterBudget(cfg) } });
    try { assert.equal(await api.stewardArbiterBlocked(message, cfg), null, 'an automatic turn waiting for next hour does not own the folder'); }
    finally { api.stewardArbiter.queue.pop(); }
    const slot = api.stewardArbiterGrant(message);
    try {
      const another = { ...entry('http'), sessionId: 'sess_0123456789abcdef' };
      assert.ok((await api.stewardArbiterBlocked(another, cfg)).lock);
      assert.ok((await api.stewardArbiterBlocked({ ...another, cwdKey: 'two' }, cfg)).slot);
    } finally { slot.release(); }
    assert.equal(api.stewardArbiterBudget(cfg).spent, 1);
  }
});

test('speaking or writing directly to the steward leaves the inbox its own allowance', async () => {
  const restore = api.__eval(`(() => {
    const saved = { ensureStewardSession, stewardPersonActs, runSessionTurn };
    ensureStewardSession = async () => ({ok: true, session: {id: STEWARD_SESSION_ID}, route: {}});
    stewardPersonActs = async () => {};
    runSessionTurn = async () => ({ok: false, error: 'stand-in'});
    return () => { ({ensureStewardSession, stewardPersonActs, runSessionTurn} = saved); };
  })()`);
  try {
    for (const spoken of [false, true]) {
      const reply = await api.stewardRunClaimedTurn('user', { message: 'hello' }, {}, { spoken }, null, () => {}, []);
      assert.equal(reply.error, 'steward.turn_failed');
    }
    assert.equal(await api.stewardCircuitCheck({ stewardMaxTurnsPerHour: 1 }, 'inbox'), null);
  } finally { restore(); }
});

test('what older versions noted when a limit on money was reached is not told any more', async () => {
  api.stewardAppendDecision({ tool: 'steward_cost_stopped', args: { spent: '5.2 CNY', limit: 5 }, mayAct: 'propose', basis: { auto: true, origin: 'day-cost', reason: '今天花了 5.2 CNY,到了上限 5' } });
  api.stewardAppendDecision({ tool: 'steward_thread_new', args: { title: 'x' }, mayAct: 'auto', basis: {}, cost: 3 });
  const { rows } = await api.stewardDecisionsRead({ limit: 200 });
  assert.deepEqual(rows.map(row => [row.tool, 'cost' in row]), [['steward_thread_new', false]]);
  const change = axis => api.stewardNormalizeMissionChange({ seq: 1, ts: new Date().toISOString(), sessionId: 'sess_1', type: 'budget_tripped', detail: { axis, spent: 60, budget: 50 } });
  assert.deepEqual([change('steward_cost_per_day'), change('')?.kind], [null, 'budget']);
});
