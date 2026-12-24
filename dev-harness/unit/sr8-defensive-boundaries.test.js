'use strict';

const assert = require('node:assert/strict');
const { EventEmitter, getEventListeners, setMaxListeners } = require('node:events');
const { posix: path } = require('node:path');
const { setImmediate: nextTurn } = require('node:timers/promises');
const { test } = require('node:test');
const vm = require('node:vm');
const { loadPrimitives } = require('../lib/privacy-test-fixture');
const { bracedBlock, constBlock, functionBlock } = require('../lib/source-slice');
const { readServerSource } = require('../src-reader');

function controlledPrivacyWorker() {
  const workers = [];
  class Worker extends EventEmitter {
    constructor(program, options) {
      super();
      this.program = program;
      this.options = options;
      this.stdout = { resume() {} };
      this.stderr = { resume() {} };
      this.terminated = false;
      workers.push(this);
      queueMicrotask(() => this.emit('message', { ready: true }));
    }
    postMessage(job) { this.job = job; }
    finish() {
      this.emit('message', { ok: true, rows: this.job.inputs.map(() => []) });
    }
    async terminate() { this.terminated = true; }
  }
  const { PrivacyRegex } = loadPrimitives({
    require: name => name === 'node:worker_threads' ? { Worker } : require(name),
  });
  return { regex: PrivacyRegex, workers };
}

const rule = { id: 'label', kind: 'regex', value: 'sample-label', flags: '', category: 'INTERNAL' };

test('a stalled privacy worker is stopped at its budget and its error contains only the rule identity', async () => {
  const { regex, workers } = controlledPrivacyWorker();
  const sample = 'benign private fixture';
  const pending = assert.rejects(regex.scan([rule], [sample]), error => {
    assert.equal(error.code, 'privacy.regex_timeout');
    assert.equal(error.ruleId, rule.id);
    assert.ok(!error.message.includes(sample));
    return true;
  });
  await nextTurn();
  workers[0].emit('message', { progress: rule.id });
  assert.ok(!workers[0].program.includes(sample));
  assert.ok(!workers[0].program.includes(rule.value));
  assert.deepEqual(structuredClone(workers[0].options.resourceLimits), { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 8, stackSizeMb: 2 });
  await pending;
  assert.equal(workers[0].terminated, true);
  assert.equal(regex.activeJobs(), 0);
  const next = regex.scan([rule], ['another sample']);
  await nextTurn();
  workers[1].finish();
  assert.equal((await next).get('another sample').length, 0);
});

test('privacy worker cancellation frees an active slot and preserves the order of waiting jobs', async () => {
  const { regex, workers } = controlledPrivacyWorker();
  const active = new AbortController();
  const abandoned = new AbortController();
  const first = assert.rejects(regex.scan([rule], ['first'], { signal: active.signal }), { code: 'privacy.regex_aborted' });
  const second = regex.scan([rule], ['second']);
  const cancelled = assert.rejects(regex.scan([rule], ['abandoned'], { signal: abandoned.signal }), { code: 'privacy.regex_aborted' });
  const third = regex.scan([rule], ['third']);
  const fourth = regex.scan([rule], ['fourth']);
  await nextTurn();
  assert.equal(regex.activeJobs(), 2);
  assert.equal(regex.queued(), 3);
  abandoned.abort();
  await cancelled;
  assert.equal(regex.activeJobs(), 2);
  assert.equal(regex.queued(), 2);
  active.abort();
  await first;
  await nextTurn();
  assert.deepEqual(structuredClone(workers[2].job.inputs), ['third']);
  workers[1].finish();
  await second;
  await nextTurn();
  assert.deepEqual(structuredClone(workers[3].job.inputs), ['fourth']);
  workers[2].finish();
  workers[3].finish();
  await Promise.all([third, fourth]);
  assert.equal(regex.queued(), 0);
  assert.equal(regex.activeJobs(), 0);
  assert.equal(workers.every(worker => worker.terminated), true);
});

test('the privacy worker queue refuses another job at capacity without starting a worker', async () => {
  const { regex, workers } = controlledPrivacyWorker();
  const active = new AbortController();
  const queued = new AbortController();
  setMaxListeners(regex.LIMITS.queue, queued.signal);
  const jobs = Array.from({ length: regex.LIMITS.jobs + regex.LIMITS.queue }, (_, i) => {
    const signal = i < regex.LIMITS.jobs ? active.signal : queued.signal;
    return assert.rejects(regex.scan([rule], [`sample ${i}`], { signal }), { code: 'privacy.regex_aborted' });
  });
  await nextTurn();
  assert.equal(regex.queued(), regex.LIMITS.queue);
  await assert.rejects(regex.scan([rule], ['additional request']), { code: 'privacy.regex_busy' });
  assert.equal(workers.length, regex.LIMITS.jobs);
  queued.abort();
  active.abort();
  await Promise.all(jobs);
  assert.equal(regex.activeJobs(), 0);
  assert.equal(regex.queued(), 0);
  assert.equal(getEventListeners(active.signal, 'abort').length, 0);
  assert.equal(getEventListeners(queued.signal, 'abort').length, 0);
});

test('Git read-only preparation neutralizes configured filters and rejects failed config discovery', async () => {
  const source = readServerSource();
  const flags = constBlock(source, 'GIT_READ_ONLY_FLAGS');
  const guard = functionBlock(source, 'gitReadOnlyGuard');
  assert.ok(flags && guard);
  const invocations = [];
  let reply = { ok: true, stdout: 'filter.preview.clean\nsample\0filter.preview.smudge\nsample\0hook.look.command\nsample\0hook.look.event\nstatus\0' };
  let copy = { ok: true, top: 'synthetic-workspace' };
  const prepare = vm.runInNewContext(`${flags}\n${guard}\ngitReadOnlyGuard`, {
    process: { execPath: '/app/program' },
    gitWorkingCopy: async () => copy,
    runGit: async (args, cwd, timeout) => { invocations.push({ args, cwd, timeout }); return reply; },
  });
  const result = await prepare('synthetic-workspace', 500);
  assert.equal(result.ok, true);
  assert.deepEqual(structuredClone(result.names), ['preview']);
  for (const value of ['filter.preview.clean=', 'filter.preview.smudge=', 'filter.preview.process=', 'filter.preview.required=false',
    'hook.look.enabled=false', 'hook.look.event=', 'core.hooksPath=/app/program', 'safe.bareRepository=explicit']) {
    assert.ok(result.flags.includes(value));
  }
  assert.deepEqual(structuredClone(invocations.map(row => row.args.slice(0, 4))), [['-C', 'synthetic-workspace', 'config', '-z']]);
  reply = { ok: false, code: 2 };
  assert.equal((await prepare('synthetic-workspace', 500)).ok, false);
  reply = { ok: true, stdout: 'hook.a=b.command\nsample\0' };
  assert.equal((await prepare('synthetic-workspace', 500)).refused, true);
  copy = { ok: false, redirected: true };
  assert.equal(await prepare('synthetic-workspace', 500), copy);
});

function archivePreflight({ denyPath, totalLimit = 100 }) {
  const source = readServerSource();
  const boundary = functionBlock(source, 'pathWithinRoot');
  const tool = bracedBlock(source, '  archive_unzip:');
  assert.ok(boundary && tool);
  const checked = [];
  const unexpected = () => assert.fail('Preflight must finish before touching output or inflating data');
  const records = [{ name: 'summary.txt', uncompSize: 8 }, { name: 'notes.txt', uncompSize: 8 }];
  const extract = vm.runInNewContext(`${boundary}\n({${tool}}).archive_unzip.handler`, {
    path,
    process: { platform: 'linux' },
    ZIP_MAX_ENTRIES: 20,
    ZIP_MAX_TOTAL: totalLimit,
    resolveFileToolPath: async value => path.resolve('/workspace', value),
    guardFileToolPath: async (file, _ctx, options) => {
      checked.push([file, options.write]);
      if (file === denyPath) return { ok: false, code: 'fixture-denied', error: 'Destination denied in fixture' };
      return { ok: true };
    },
    fsp: { stat: async file => ({ isDirectory: () => file === '/workspace/reports', size: 1 }), readFile: async () => Buffer.alloc(0), mkdir: unexpected, writeFile: unexpected },
    zipReadCentralDir: () => records,
    zipReadEntryDataAsync: unexpected,
    journalSessionCtx: unexpected,
  });
  return { extract, checked };
}

test('archive extraction checks all output permissions before writing the first file', async () => {
  const { extract, checked } = archivePreflight({ denyPath: '/workspace/reports/notes.txt' });
  const response = await extract({ src: 'input.zip', destDir: 'reports' }, { config: {} });
  assert.equal(response.code, 'fixture-denied');
  assert.equal(response.filesExtracted, 0);
  assert.deepEqual(checked, [['/workspace/input.zip', false], ['/workspace/reports', true],
    ['/workspace/reports/summary.txt', true], ['/workspace/reports/notes.txt', true]]);
});

test('archive size preflight rejects excess declared bytes without decoding entries', async () => {
  const { extract, checked } = archivePreflight({ totalLimit: 10 });
  const response = await extract({ src: 'input.zip', destDir: 'reports' }, { config: {} });
  assert.equal(response.ok, false);
  assert.match(response.error, /声明的解压总大小/);
  assert.deepEqual(checked, [['/workspace/input.zip', false], ['/workspace/reports', true]]);
});
