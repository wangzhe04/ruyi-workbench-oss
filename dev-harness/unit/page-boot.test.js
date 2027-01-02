'use strict';
// 3.5 (快2), the page: list and last thread do not wait for slow settings, and "still looking" is not shown as "not installed".
const { test } = require('node:test'), assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');
const load = name => import(pathToFileURL(path.join(__dirname, '../../ruyi-workbench/app/public/js', name)).href);
globalThis.window ||= globalThis;

async function start({ settings, threads = [{ id: 'a' }], refused = null, headStart = 5 }) {
  const { createBootData } = await load('boot-failure.js');
  const done = [], note = name => async () => { done.push(name); };
  const boot = createBootData({
    bootStep: async (step, run) => { try { return await run(); } catch (error) { error.bootStep ||= step; throw error; } }, bootStepSync: (step, run) => run(),
    readSettings: async () => { await settings; done.push('settings'); },
    readThreads: async () => { if (refused) throw refused; done.push('list'); }, threadToOpen: () => threads[0] || null, openThread: note('thread'),
    drawEmpty: () => done.push('empty'), drawAgain: () => done.push('again'), alongside: () => {}, headStart });
  return { done, boot: boot() };
}
const hold = () => { let go, fail; const promise = new Promise((resolve, reject) => { go = resolve; fail = reject; }); promise.catch(() => {}); return { promise, go, fail }; };
const until = async look => { for (let i = 0; i < 200; i++) { if (look()) return; await new Promise(go => setTimeout(go, 5)); } throw Error('never came'); };

test('quick settings come first: everything is drawn once, in the right language', async () => {
  const { done, boot } = await start({ settings: null, headStart: 2000 }); await boot;
  assert.deepEqual(done, ['settings', 'list', 'thread']);
});
test('slow settings: list and thread are there without them, and are drawn again when they come', async () => {
  const settings = hold(), { done, boot } = await start({ settings: settings.promise });
  await until(() => done.includes('thread')); assert.deepEqual(done, ['list', 'thread']);
  settings.go(); await boot; assert.deepEqual(done, ['list', 'thread', 'settings', 'again']);
});
test('a first start has nothing to show early: the guide waits for the settings', async () => {
  const settings = hold(), { done, boot } = await start({ settings: settings.promise, threads: [] });
  await until(() => done.includes('list')); await new Promise(go => setTimeout(go, 20)); assert.deepEqual(done, ['list']);
  settings.go(); await boot; assert.deepEqual(done, ['list', 'settings', 'empty']);
});
test('a step that fails is still reported by its name, the settings also when they fail late', async () => {
  const settings = hold(), late = await start({ settings: settings.promise });
  await until(() => late.done.includes('thread')); settings.fail(Error('gone'));
  await assert.rejects(late.boot, error => error.bootStep === 'refreshStatus · GET /api/status');
  await assert.rejects((await start({ settings: null, refused: Error('500') })).boot, error => error.bootStep === 'refreshSessions · GET /api/sessions');
});

test('the page asks again until the programs are found, one question at a time', async () => {
  const { createAgentCliFollow } = await load('boot-failure.js');
  const state = { status: { agentCliSearching: true } }, taken = []; let asked = 0;
  const follow = createAgentCliFollow({ state, pause: 1, api: async () => { asked += 1; if (asked === 1) throw Error('busy'); return asked < 3 ? { agentCliSearching: true } : {}; },
    take: fresh => { taken.push(fresh); state.status = {}; } });
  const running = follow(); assert.equal(follow(), running); await running;
  assert.deepEqual([asked, taken], [3, [{}]], 'the answer is handed on as it is: it is not read a second time as a whole');
  await follow(); assert.equal(asked, 3, 'nothing is looked for: nothing is asked');
});

test('provisional lists survive a long desktop search and slow capabilities, then stop reading', async t => {
  const { followPendingListing } = await load('boot-failure.js');
  const delays = [], probing = { desktopMcp: { probing: true } }, ready = { skills: ['ready'] };
  t.mock.method(globalThis, 'setTimeout', (go, ms) => { delays.push(ms); queueMicrotask(go); });
  let asked = 0, taken = null;
  const read = async () => {
    asked++;
    if (asked === 42) throw Error('busy');
    return asked < 45 ? probing : asked < 50 ? { capabilitiesPending: true } : ready;
  };
  const follow = first => followPendingListing({}, first, read, () => true, fresh => { taken = fresh; });
  await follow(ready);
  assert.equal(delays.length, 0);
  await follow(probing);
  assert.equal(taken, ready);
  assert.equal(asked, 50);
  assert.equal(delays[0], 1500);
  assert.ok(delays.at(-1) >= 5000);
});

test('a hidden page asks less and superseded lists never read or apply late answers', async t => {
  const { followPendingListing } = await load('boot-failure.js');
  const delays = [], first = { capabilitiesPending: true };
  const previous = globalThis.document;
  globalThis.document = { hidden: true };
  t.after(() => { globalThis.document = previous; });
  t.mock.method(globalThis, 'setTimeout', (go, ms) => { delays.push(ms); queueMicrotask(go); });
  let asked = 0, current = true;
  const follow = () => followPendingListing({}, first, async () => { asked++; current = false; return {}; }, () => current, () => assert.fail('stale'));
  await follow(); await follow();
  assert.equal(asked, 1);
  assert.ok(delays[0] > 1500);
  assert.equal(delays.length, 1);
});

test('one status search serves late lists and leaves settings alone', async t => {
  const { followDesktopMcpProbe, followPendingListing } = await load('boot-failure.js');
  const first = { desktopMcp: { probing: true } }, state = { status: { ...first, config: 'draft' } };
  const delays = [], calls = [];
  t.mock.method(globalThis, 'setTimeout', (go, ms) => { delays.push(ms); queueMicrotask(go); });
  let asked = 0;
  const follow = () => followDesktopMcpProbe(state, async () => ++asked < 47 ? first : { desktopMcp: { enabled: true }, config: 'old' }, () => calls.push('draw'));
  const search = follow();
  assert.equal(follow(), search);
  await followPendingListing(state, first, async () => { calls.push('read'); return {}; }, () => true, () => calls.push('list'));
  assert.deepEqual(calls, ['draw', 'read', 'list']);
  assert.equal(state.status.config, 'draft');
  assert.ok(delays.at(-1) > delays[0]);
  assert.equal(state.desktopProbeFollow, null);
  await follow();
  assert.equal(asked, 47);
});

test('closing the page cancels the next desktop status check', async t => {
  const { followDesktopMcpProbe } = await load('boot-failure.js');
  const state = { status: { desktopMcp: { probing: true } } }, page = new EventTarget();
  globalThis.addEventListener = page.addEventListener.bind(page);
  globalThis.removeEventListener = page.removeEventListener.bind(page);
  t.after(() => { delete globalThis.addEventListener; delete globalThis.removeEventListener; });
  const search = followDesktopMcpProbe(state, () => assert.fail('closed'), () => assert.fail('closed'));
  page.dispatchEvent(new Event('pagehide'));
  await search;
  assert.equal(state.desktopProbeFollow, null);
});

test('three states, not two', async () => {
  const { agentCliState } = await load('agent-cli-registry.js'), { describeHealthItem, summarizeHealth } = await load('health-i18n.js');
  assert.equal(agentCliState({}, { agentCliSearching: true }, 'claude'), 'searching');
  assert.equal(agentCliState({}, { detectedClaudePath: 'x' }, 'claude'), 'ready');
  assert.equal(agentCliState({}, { detectedClaudePath: 'x' }, 'kimi'), 'missing');
  const row = { id: 'agent-cli', ok: false, detail: 'Claude Code: (detecting…)' };
  assert.equal(describeHealthItem(row, key => key).hint, 'health.item.agent-cli.hint.searching');
  assert.equal(summarizeHealth([row]).total, 0, 'nothing for the person to do');
});
