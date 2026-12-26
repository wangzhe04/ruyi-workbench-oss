'use strict';
// 162 号文 删1:只有测试在用的函数从产品里拿掉了;两处扫「存着的子代理运行」的代码合成一处,挑出来的东西和原来一样。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
require('../lib/self-isolate-home');
const { loadServerInternals } = require('../lib/server-internals');

const GONE = ['shrinkFencedSection', 'clampAppendWithSkills', 'zipWrite', 'zipReadEntryData', 'killOwnProcessTree', 'SCHEDULER_DESCRIBE_KEYS',
  'collectBridgedWriteTarget', 'parseAgentCliEvent', 'rankRelevantMemories', 'providerLaunchVectorKey', 'STEWARD_SAY_TARGET',
  'STEWARD_WAIT_REASONS', 'STEWARD_WAIT_LABELS', 'STEWARD_EXEMPT_DELEGATION_GATES'];
const app = loadServerInternals(['paths', 'autoResumeInterruptedRuns', 'markInterruptedAgentRuns'], { withEval: true });

test('nothing is left in the product that only a test called', () => {
  assert.deepEqual(GONE.filter(name => app.__eval(`typeof ${name} !== 'undefined'`)), []);
});

// The stored runs both starts look through: every run of every session folder with a proper name; a folder whose runs cannot be
// read gives nothing. Each is stopped at its first step here (syncRunEventSeq throws), so the table is what was picked.
test('the two passes at start pick the same stored runs as before', async () => {
  const runs = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-less-runs-'));
  for (const name of ['sess_one', 'sess_two', 'sess_locked', 'not a session']) fs.mkdirSync(path.join(runs, name));
  fs.writeFileSync(path.join(runs, 'sess_file'), 'a file, not a folder');
  const picked = global.__picked = [];
  global.__stored = {
    sess_one: [{ id: 'i1', status: 'interrupted' }, { id: 'r1', status: 'running' }, null, { id: 'd1', status: 'succeeded' }],
    sess_two: [{ id: 'p2', status: 'paused' }, { id: 'i2', status: 'interrupted' }, { id: 'w2', status: 'waiting_pool' }],
  };
  app.__eval(`paths.agentRuns = ${JSON.stringify(runs)};
    listAgentRuns = async id => { if (id === 'sess_locked') throw Object.assign(new Error('x'), { code: 'work_data.locked' }); return __stored[id] || []; };
    readConfig = async () => ({ autonomyAutoResume: true }); agentRunPermissionMode = async () => 'bypass';
    classifyRunResumeTier = () => ({ tier: 'auto_resumable', reasons: [] }); logEvent = event => __picked.push('log ' + event.sessionId + ' ' + event.kind);
    syncRunEventSeq = async run => { __picked.push(run.id); throw new Error('stop here'); };
    saveAgentRun = async () => {}; appendAgentRunEvent = () => {};`);
  try {
    // The ids that were picked, and how often the unreadable session was reported.
    const look = async pass => { picked.length = 0; await pass(); return [picked.filter(x => !x.startsWith('log ')).sort(), picked.filter(x => x === 'log sess_locked agent_run_recovery_blocked').length]; };
    assert.deepEqual(await look(app.autoResumeInterruptedRuns), [['i1', 'i2'], 1]);
    assert.deepEqual(await look(app.markInterruptedAgentRuns), [['p2', 'r1', 'w2'], 1]);
    app.__eval(`paths.agentRuns = ${JSON.stringify(path.join(runs, 'gone'))};`);
    assert.deepEqual(await look(app.autoResumeInterruptedRuns), [[], 0]);
    assert.deepEqual(await look(app.markInterruptedAgentRuns), [[], 0]);
  } finally { delete global.__picked; delete global.__stored; fs.rmSync(runs, { recursive: true, force: true }); }
});
