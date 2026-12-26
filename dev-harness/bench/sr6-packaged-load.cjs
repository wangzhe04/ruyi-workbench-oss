'use strict';
// Windows: node sr6-packaged-load.cjs <extracted Slim> <new output directory> [--smoke|--soak|--stages|--soak-stages|--stages-control].
// The preload observes the bundled worker pipes without changing any request or reply.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const { releaseEnvironment } = require('../lib/release-checks');
const { requestJson } = require('../lib/lifetime-loopback-json.cjs');
const { processRows, sameProcess, processIdentity } = require('../lib/windows-lifetime-processes.cjs');
const { killOwnTree } = require('../lib/kill-own-tree');
const { getFreePort } = require('../free-port');

const utc = () => new Date().toISOString();
const mono = () => process.hrtime.bigint().toString();
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const numberedQuery = sequence => 'Where at the station are the raincoats kept for reservation ' + sequence + '?';
const append = (file, value) => fs.appendFileSync(file, JSON.stringify({ at: utc(), monoNs: mono(), ...value }) + '\n');
const records = file => fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s));
const percentile = (values, fraction) => values.length
  ? [...values].sort((a, b) => a - b)[Math.ceil(values.length * fraction) - 1] : null;

function observe() {
  const { SR6_WORKER: worker, SR6_TRACE: trace } = process.env;
  assert.ok(worker && trace);
  if (process.env.SR6_STAGE_TRACE) {
    require('./sr6-search-stage-trace.cjs').install({ server: process.argv[1], output: process.env.SR6_STAGE_TRACE,
      positiveControlHash: process.env.SR6_STAGE_CONTROL_HASH });
  }
  const spawn = cp.spawn;
  cp.spawn = function (command, args, options) {
    const child = spawn.apply(this, arguments);
    if (path.resolve(args?.[0] || '').toLowerCase() !== worker.toLowerCase()) return child;
    const id = child.pid;
    append(trace, { event: 'start', pid: id, home: path.basename(options.cwd) });
    const write = child.stdin.write;
    child.stdin.write = function (chunk) {
      const value = JSON.parse(String(chunk));
      append(trace, { event: 'input', pid: id, id: value.requestId, role: value.role, hashes: value.texts.map(sha) });
      return write.apply(this, arguments);
    };
    readline.createInterface({ input: child.stdout }).on('line', line => {
      const reply = JSON.parse(line);
      const vectors = reply.vectors || [];
      append(trace, { event: 'reply', pid: id, id: reply.requestId, ok: reply.ok,
        fingerprint: reply.modelFingerprint, reason: reply.reason, vectorCount: vectors.length,
        valid: vectors.every(v => v.length === 768 && v.every(Number.isFinite) && Math.abs(Math.hypot(...v) - 1) <= 1e-4),
        vectorHashes: vectors.map(v => sha(Buffer.from(new Float64Array(v).buffer))),
        workerMs: reply.metrics?.workerEncodeMs });
    });
    child.once('close', (code, signal) => append(trace, { event: 'close', pid: id, code, signal }));
    return child;
  };
  // Windows cannot deliver an external SIGTERM. Use EOF on the test's private pipe.
  process.stdin.once('end', () => {
    assert.ok(process.listenerCount('SIGTERM'));
    process.emit('SIGTERM');
  });
  process.stdin.resume();
}

function seed(data, project) {
  const sessions = path.join(data, 'sessions');
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ configSchema: 14, semanticRetrievalV1: true,
    workDataEncryptionV1: false, autoImportClaudeCodeMcp: false, importAgentInstructions: false,
    includeWorkbenchMcp: false, externalMcpServers: [], desktopMcp: { enabled: false, autodetect: false },
    providers: [], stewardEnabledV1: false, schedulerEnabledV1: false, defaultWorkspace: project }));
  const id = 'sess-sr6-load', stamp = '2026-12-01T00:00:00.000Z';
  fs.writeFileSync(path.join(sessions, id + '.json'), JSON.stringify({ id, storageVersion: 2, title: 'Station notes',
    summary: '', cwd: project, pinned: false, createdAt: stamp, updatedAt: stamp, turnSeq: 1,
    messageCount: 2, providerHistoryCount: 0, messages: [], providerHistory: [] }));
  const messages = [{ role: 'user', content: 'Where can I leave raincoats at the station?' },
    { role: 'assistant', content: 'The station stores raincoats on the rack beside the stairs.' }];
  fs.writeFileSync(path.join(sessions, id + '.messages.ndjson'),
    messages.map(m => JSON.stringify({ ...m, createdAt: stamp, turnSeq: 1 })).join('\n') + '\n');
}

async function main() {
  assert.equal(process.platform, 'win32');
  const mode = process.argv[4], smoke = mode === '--smoke', control = mode === '--stages-control';
  const soak = mode === '--soak' || mode === '--soak-stages';
  const stages = mode === '--stages' || mode === '--soak-stages' || control;
  assert.equal(process.argv.length, smoke || soak || stages ? 5 : 4,
    'expected the extracted Slim, a new output directory and optional --smoke, --soak, --stages, --soak-stages or --stages-control');
  const paced = soak || stages;
  const pkg = fs.realpathSync(process.argv[2]), out = path.resolve(process.argv[3]);
  fs.mkdirSync(out); // refuse reuse so every query and process identity belongs to one run
  const stageProbe = path.join(__dirname, 'sr6-search-stage-trace.cjs');
  const stageTools = stages ? { runnerSha256: sha(fs.readFileSync(__filename)), probeSha256: sha(fs.readFileSync(stageProbe)) } : null;
  const node = path.join(pkg, 'runtime/node/node.exe'), server = path.join(pkg, 'app/server.js');
  const portable = path.join(pkg, 'resources/gemma2/portable-lock.json'), lock = JSON.parse(fs.readFileSync(portable));
  const worker = fs.realpathSync(path.join(pkg, lock.workerFile)), trace = path.join(out, 'worker.jsonl');
  const data = path.join(out, 'data'), home = path.join(out, 'home'), project = path.join(out, 'project');
  fs.mkdirSync(project);
  seed(data, project);
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    /^(SystemRoot|WINDIR|ComSpec|PATH|PATHEXT|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i.test(k)));
  const port = await getFreePort(), url = 'http://127.0.0.1:' + port;
  const env = { ...releaseEnvironment(home, data, inherited), PORT: String(port), WCW_NO_BROWSER: '1',
    WCW_TEST_NO_NET_ANCHORS: '1', SR6_WORKER: worker, SR6_TRACE: trace };
  if (stages) env.SR6_STAGE_TRACE = path.join(out, 'stages.jsonl');
  if (control) env.SR6_STAGE_CONTROL_HASH = sha(numberedQuery(2));
  const child = cp.spawn(node, ['--require', __filename, server, 'serve'], {
    cwd: pkg, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const log = fs.createWriteStream(path.join(out, 'service.log'), { flags: 'wx' });
  child.stdout.pipe(log, { end: false }); child.stderr.pipe(log, { end: false });
  let closed = false;
  const terminal = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => { closed = true; log.end(); resolve({ code, signal }); });
  });
  const sampleFile = path.join(out, 'samples.jsonl'), queryFile = path.join(out, 'queries.jsonl');
  const phases = [], requests = [], samples = [];
  async function awaitReady(read, timeout) {
    const before = performance.now();
    while (performance.now() - before < timeout) {
      assert.ok(!closed, 'packaged service exited early');
      const value = await read();
      if (value) return value;
      await delay(100);
    }
    throw Error('timed out waiting for fixture readiness');
  }
  try {
    const runtimeFile = path.join(data, 'runtime.json');
    const runtime = await awaitReady(() => fs.existsSync(runtimeFile) && JSON.parse(fs.readFileSync(runtimeFile, 'utf8')), 45000);
    assert.equal(runtime.pid, child.pid);
    assert.equal(runtime.port, port);
    assert.equal(runtime.host, '127.0.0.1');
    assert.equal(runtime.launchMode, 'node');
    const api = route => requestJson(url, runtime.token, route, undefined, 15000);
    await awaitReady(async () => (await api('/api/status')).value.semanticRuntime?.state === 'ready', 60000);
    // Since 3.3 the search by meaning is a request of its own (part=related): it says its state and how much of the library was compared.
    const search = async q => {
      const reply = await api('/api/sessions/search?part=related&limit=10&q=' + encodeURIComponent(q)), { state, count = {} } = reply.value || {};
      const whole = state === 'ready' && count.sessions > 0 && count.prepared === count.sessions && !count.unsearched;
      return { status: reply.status, value: { ...reply.value, semantic: { status: state, coverage: whole ? 'complete' : 'partial' } } };
    };
    const complete = response => response.status === 200 && response.value.semantic?.status === 'ready'
      && response.value.semantic?.coverage === 'complete';
    await awaitReady(async () => complete(await search('Warm search for station raincoats')), 60000);
    const launched = records(trace).filter(e => e.event === 'start');
    assert.equal(launched.length, 1, 'one warm packaged worker');
    const identities = await processRows([child.pid], child.pid);
    const cli = identities.find(row => row.pid === child.pid), model = identities.find(row => row.pid === launched[0].pid);
    assert.equal(cli.parent, process.pid);
    assert.equal(cli.image.toLowerCase(), node.toLowerCase());
    assert.equal(model.parent, child.pid);
    assert.equal(model.image.toLowerCase(), node.toLowerCase());
    assert.ok(model.commandLine.toLowerCase().includes(worker.toLowerCase()));
    const originals = [cli, model].map(processIdentity);
    const profiles = fs.readdirSync(env.TEMP).filter(s => s.startsWith('ruyi-gemma2-'));
    assert.equal(profiles.length, 1);
    const resident = path.join(env.TEMP, profiles[0], 'resident-homes');
    assert.ok(fs.readdirSync(resident).includes(launched[0].home));
    const powershell = path.join(env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    const statScript = path.resolve(__dirname, '../fixtures/desktop-resource-snapshot.ps1');
    const starts = new Map(), snapshot = async phase => {
      const { stdout } = await promisify(cp.execFile)(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', statScript],
        { windowsHide: true, timeout: 20000, maxBuffer: 8 * 1024 * 1024 });
      const frame = JSON.parse(stdout), seen = originals.map(identity => frame.rows.find(row => row.pid === identity.pid));
      const counters = seen.map((row, index) => {
        if (!row || row.parent !== originals[index].parent) return null;
        if (!starts.has(row.pid)) starts.set(row.pid, row.born);
        if (row.born !== starts.get(row.pid)) return null;
        return row;
      });
      const value = { phase, at: frame.startedUtc, availablePhysicalBytes: frame.availablePhysicalBytes, service: counters[0], model: counters[1] };
      samples.push(value); append(sampleFile, value);
    };
    let sequence = 0;
    async function phase(name, lanes, duration, singleRequest = false) {
      const begin = utc(), beginMonoNs = mono(), startMs = performance.now(), until = startMs + duration;
      console.log(name + ' started ' + begin);
      let stopped = false;
      const sampler = (async () => {
        do {
          await snapshot(name);
          if (!stopped) await delay(Math.min(5000, Math.max(1, until - performance.now())));
        } while (!stopped && performance.now() < until);
      })();
      const stream = async (_, lane) => {
        let slot = 0;
        while (performance.now() < until) {
          if (paced) {
            const scheduled = startMs + slot * 1000;
            if (scheduled >= until) break;
            const wait = scheduled - performance.now();
            if (wait > 0) await delay(Math.ceil(wait));
            if (performance.now() >= until) break;
          }
          const query = numberedQuery(++sequence);
          const start = performance.now(), at = utc(), startMonoNs = mono();
          let status, coverage, http, error;
          try {
            const result = await search(query);
            http = result.status; status = result.value.semantic?.status; coverage = result.value.semantic?.coverage;
          } catch (e) { error = e.code || e.name; }
          const r = { phase: name, hash: sha(query), lane, started: at, ended: utc(), startMonoNs, endMonoNs: mono(),
            ms: performance.now() - start, http, status, coverage, error };
          if (paced) {
            r.slot = slot;
            slot = Math.max(slot + 1, Math.ceil((performance.now() - startMs) / 1000));
          }
          requests.push(r); append(queryFile, r);
          if (singleRequest) break;
        }
      };
      try {
        await Promise.all([sampler, lanes ? Promise.all(Array.from({ length: lanes }, stream)) : delay(duration)]);
      } finally { stopped = true; }
      const record = { name, lanes, durationMs: duration, begin, end: utc(), beginMonoNs, endMonoNs: mono() };
      if (singleRequest) record.maxRequestsPerLane = 1;
      phases.push(record);
      if (paced) append(path.join(out, 'phases.jsonl'), record);
    }
    if (smoke) await phase('serial', 1, 5000);
    else if (control) {
      await phase('control-baseline', 1, 5000, true);
      await phase('control-delayed', 1, 5000, true);
    }
    else if (mode === '--stages') {
      // The earlier soak saw eight of nine timeouts at two lanes. Keep the same one-second offer interval.
      await phase('serial', 1, 60000);
      await phase('parallel-two', 2, 240000);
      await phase('parallel-four', 4, 120000);
    }
    else if (soak) {
      for (let cycle = 1; cycle <= 6; cycle++) {
        for (const [stage, lanes] of [['idle-before', 0], ['serial', 1], ['parallel-two', 2], ['parallel-four', 4], ['idle-after', 0]]) {
          await phase('cycle-' + cycle + '-' + stage, lanes, 120000);
        }
      }
    } else {
      await phase('idle-before', 0, 65000);
      await phase('serial', 1, 90000);
      await phase('parallel-two', 2, 120000);
      await phase('parallel-four', 4, 180000);
      await phase('idle-after', 0, 65000);
    }
    child.stdin.end();
    const exit = await Promise.race([terminal, delay(30000, null, { ref: false })]);
    assert.ok(exit, 'the direct service must close after its private graceful signal');
    const remainingRows = await processRows(originals.map(i => i.pid));
    const retained = originals.filter(identity => remainingRows.some(row => sameProcess(row, identity)));
    const wire = records(trace), inputs = new Map(), physical = new Map(), replies = new Set();
    const fingerprint = require(path.join(pkg, 'resources/gemma2/embeddinggemma2-live-contract.cjs')).fingerprint(lock);
    assert.equal(new Set(requests.map(r => r.hash)).size, requests.length);
    for (const event of wire) {
      const key = event.pid + '/' + event.id;
      if (event.event === 'input') { assert.ok(!inputs.has(key)); inputs.set(key, event); }
      const input = inputs.get(key);
      if (event.event !== 'reply' || !event.id) continue;
      assert.ok(input && !replies.has(key), 'the reply belongs to exactly one observed input');
      replies.add(key);
      if (!event.ok || input.role !== 'query') continue;
      assert.ok(event.pid === model.pid && event.fingerprint === fingerprint && event.valid && input.hashes.length === event.vectorCount);
      for (const hash of input.hashes) {
        const observations = physical.get(hash) || [];
        observations.push({ began: BigInt(input.monoNs), ended: BigInt(event.monoNs) });
        physical.set(hash, observations);
      }
    }
    const stats = phases.map(p => {
      const rows = requests.filter(r => r.phase === p.name), values = samples.filter(s => s.phase === p.name);
      const states = {};
      for (const r of rows) {
        const key = r.error || [r.http, r.status, r.coverage].join('/');
        states[key] = (states[key] || 0) + 1;
      }
      function role(name) {
        const observed = values.map(s => s[name]).filter(Boolean);
        if (!observed.length) return null;
        const first = observed[0], last = observed.at(-1);
        return { samples: observed.length, workingSetPeak: Math.max(...observed.map(s => s.workingSetBytes)),
          workingSetFirst: first.workingSetBytes, workingSetLast: last.workingSetBytes, privatePeak: Math.max(...observed.map(s => s.privateCommitBytes)),
          cpuMs: (last.userTime100ns + last.kernelTime100ns - first.userTime100ns - first.kernelTime100ns) / 10000 };
      }
      const activity = wire.filter(e => e.event === 'input' && BigInt(e.monoNs) >= BigInt(p.beginMonoNs) && BigInt(e.monoNs) < BigInt(p.endMonoNs));
      const verified = rows.filter(r => {
        const matches = physical.get(r.hash) || [];
        return r.http === 200 && r.status === 'ready' && r.coverage === 'complete' && matches.length === 1
          && BigInt(r.startMonoNs) <= matches[0].began && matches[0].ended <= BigInt(r.endMonoNs);
      }).length;
      return { ...p, samples: values.length, service: role('service'), model: role('model'),
        queryBatches: activity.filter(e => e.role === 'query').length, documentBatches: activity.filter(e => e.role === 'document').length,
        requests: rows.length, states, completeWithPhysicalQuery: verified,
        latencyP95Ms: percentile(rows.map(r => r.ms), .95) };
    });
    const result = { serverSha256: sha(fs.readFileSync(server)), nodeSha256: sha(fs.readFileSync(node)), portableLockSha256: sha(fs.readFileSync(portable)),
      workerSha256: sha(fs.readFileSync(worker)), distinctModelFingerprints: [...new Set(wire.map(r => r.fingerprint).filter(Boolean))],
      originals, workerStarts: wire.filter(r => r.event === 'start'), workerCloses: wire.filter(r => r.event === 'close'), stats,
      serviceExit: exit, remainingOriginalIdentities: retained, remainingResidentHomes: fs.readdirSync(resident) };
    if (paced) result.remainingOwnerReceipts = fs.readdirSync(path.join(data, 'gemma2-resident-owners'));
    if (stages) {
      const byHash = new Map(requests.map(request => [request.hash, request]));
      const measured = records(env.SR6_STAGE_TRACE).filter(row => byHash.has(row.hash));
      assert.equal(measured.length, requests.length, 'one stage trace per measured HTTP request');
      assert.equal(new Set(measured.map(row => row.hash)).size, measured.length, 'unique stage traces');
      for (const row of measured) {
        const request = byHash.get(row.hash);
        assert.equal(row.http, request.http);
        assert.equal(row.closedEarly, false);
        assert.ok(row.events.length && row.events.every((event, index, events) =>
          /^\d+$/.test(event.monoNs) && (!index || BigInt(event.monoNs) >= BigInt(events[index - 1].monoNs))));
        assert.equal(row.events[0].stage, 'http.begin');
        assert.equal(row.events.at(-1).stage, 'http.finish');
        assert.ok(row.events.some(event => event.stage === 'request.budget'), 'search budget captured');
        const emitted = row.events.filter(event => event.stage === 'result.http');
        assert.equal(emitted.length, 1, 'captured the service result');
        assert.equal(emitted[0].status, request.status, 'emitted status matches the HTTP response');
        const delays = row.events.filter(event => event.stage.startsWith('control.')).map(event => event.stage);
        assert.deepEqual(delays, row.hash === env.SR6_STAGE_CONTROL_HASH ?
          ['control.verify-wait.begin', 'control.verify-wait.end'] : []);
      }
      assert.equal(sha(fs.readFileSync(__filename)), stageTools.runnerSha256, 'runner changed during capture');
      assert.equal(sha(fs.readFileSync(stageProbe)), stageTools.probeSha256, 'stage probe changed during capture');
      result.stageCapture = { measuredRequests: measured.length, ...stageTools };
      if (control) {
        assert.equal(requests.length, 2);
        assert.equal(stats[0].completeWithPhysicalQuery, 1, 'the undelayed control produced a complete search');
        const delayed = requests[1], matches = physical.get(delayed.hash) || [];
        assert.equal(delayed.hash, env.SR6_STAGE_CONTROL_HASH);
        assert.deepEqual([delayed.http, delayed.status, delayed.coverage], [200, 'timeout', 'partial']);
        assert.equal(matches.length, 1);
        assert.ok(matches[0].began >= BigInt(delayed.startMonoNs) && matches[0].ended <= BigInt(delayed.endMonoNs));
        result.stageCapture.positiveControlHash = delayed.hash;
      }
    }
    fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
    assert.deepEqual(exit, { code: 0, signal: null });
    assert.equal(retained.length, 0);
    assert.equal(result.remainingResidentHomes.length, 0);
    if (paced) assert.equal(result.remainingOwnerReceipts.length, 0);
    assert.ok(stats.every(s => s.samples >= (smoke || control ? 1 : 2) && s.model?.samples === s.samples && s.service?.samples === s.samples));
    assert.equal(result.workerStarts.length, 1);
    assert.equal(result.workerCloses.length, 1);
    assert.equal(result.distinctModelFingerprints.length, 1);
    assert.ok(stats.every(p => p.lanes ? p.requests > 0 : p.queryBatches === 0));
    assert.ok(stats.every(p => p.completeWithPhysicalQuery === (p.states['200/ready/complete'] || 0)));
    assert.ok(stats.some(p => p.completeWithPhysicalQuery > 0), 'at least one complete physical query');
    console.log('Trace and process identity checks complete.');
  } finally {
    if (!closed) {
      child.stdin.end();
      await Promise.race([terminal, delay(15000, null, { ref: false })]);
      if (!closed) { killOwnTree(child); await terminal; }
    }
  }
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
else observe();
