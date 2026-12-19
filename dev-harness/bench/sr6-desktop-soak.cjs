'use strict';

// Windows: node sr6-desktop-soak.cjs <extracted corrected Slim> <fresh run directory> [--smoke]
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { launch, ready, verifyActive, stop, until, script } = require('../lib/desktop-app-lifetime.cjs');
const { sampleTree } = require('../lib/desktop-resource-samples.cjs');
const { modelHomeIdentity, privateDirectories } = require('../lib/resident-restart-homes.cjs');
const { requestJson } = require('../lib/lifetime-loopback-json.cjs');
const { processRows } = require('../lib/windows-lifetime-processes.cjs');

const binding = require('../../docs/optimization-plan/evidence/semantic-retrieval-20261116/sr6-verification-timing-20261204/binding.json');
const counterScript = path.resolve(__dirname, '../fixtures/desktop-resource-snapshot.ps1');
const stages = [['idle-before', 0], ['serial', 1], ['parallel-two', 2], ['parallel-four', 4], ['idle-after', 0]];
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const utc = () => new Date().toISOString();
const mono = () => process.hrtime.bigint().toString();

function seedSessions(data, cwd) {
  const dir = path.join(data, 'sessions'), stamp = '2026-12-01T00:00:00.000Z';
  fs.mkdirSync(dir);
  for (const [id, title, question, answer] of [
    ['sess-sr6-desktop-load', 'Station notes', 'Where can I leave raincoats at the station?', 'The station stores raincoats on the rack beside the stairs.'],
    ['sess-sr6-desktop-library', 'Library notes', 'Where does the library store its telescopes?', 'The library stores its telescopes in the blue cabinet.']
  ]) {
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ id, storageVersion: 2, title,
    summary: '', cwd, pinned: false, createdAt: stamp, updatedAt: stamp, turnSeq: 1,
    messageCount: 2, providerHistoryCount: 0, messages: [], providerHistory: [] }));
    const messages = [{ role: 'user', content: question }, { role: 'assistant', content: answer }];
    fs.writeFileSync(path.join(dir, id + '.messages.ndjson'), messages.map(message =>
      JSON.stringify({ ...message, createdAt: stamp, turnSeq: 1 })).join('\n') + '\n');
    fs.writeFileSync(path.join(dir, id + '.provider.ndjson'), '');
  }
}

async function run() {
  assert.equal(process.platform, 'win32');
  const smoke = process.argv[4] === '--smoke';
  assert.equal(process.argv.length, smoke ? 5 : 4);
  const pkg = fs.realpathSync(process.argv[2]), out = path.resolve(process.argv[3]);
  fs.mkdirSync(out);
  const evidence = path.join(out, 'evidence');
  fs.mkdirSync(evidence);
  const write = (name, value) => fs.writeFileSync(path.join(evidence, name + '.json'), JSON.stringify(value, null, 2) + '\n');
  const append = (name, value) => fs.appendFileSync(path.join(evidence, name + '.jsonl'), JSON.stringify(value) + '\n');
  const hashes = Object.fromEntries(Object.keys(binding.runtimeBindings).map(file =>
    [file, hash(fs.readFileSync(path.join(pkg, file)))]));
  assert.deepEqual(hashes, binding.runtimeBindings, 'corrected Slim runtime fingerprints');
  const lock = JSON.parse(fs.readFileSync(path.join(pkg, 'resources/gemma2/portable-lock.json')));
  const model = { node: { file: path.join(pkg, lock.node.file) }, workerFile: path.join(pkg, lock.workerFile) };
  const cycles = smoke ? 1 : 6, durationMs = smoke ? 3000 : 120000, sampleEveryMs = smoke ? 2000 : 15000;
  const tools = [__filename, counterScript, require.resolve('../lib/desktop-app-lifetime.cjs'),
    require.resolve('../lib/desktop-resource-samples.cjs'), require.resolve('../lib/windows-lifetime-processes.cjs'),
    require.resolve('../lib/lifetime-loopback-json.cjs'), path.resolve(__dirname, '../fixtures/desktop-app-window.ps1')];
  write('protocol', { mode: smoke ? 'smoke' : 'natural-hour', sealedUtc: utc(), cycles, durationMs, sampleEveryMs,
    stages, laneIntervalMs: 1000, missedSlots: 'Skip elapsed slots; one outstanding request per lane and no retries.',
    entry: 'Packaged RuyiDesktop.exe with its visible WebView document and default bundled Gemma. Search load enters the authenticated desktop service over loopback.',
    environment: 'Shared Windows host, synthetic isolated user/data/temp; available physical memory includes unrelated work.',
    counters: 'Creation-bound process tree. Working set sums can count shared pages more than once; private commit is summed across distinct PIDs.',
    slimZipBinding: binding.slimZipSha256, runtimeBindings: hashes,
    tools: Object.fromEntries(tools.map(file => [path.basename(file), hash(fs.readFileSync(file))])) });
  const app = launch(out, path.join(pkg, 'RuyiDesktop.exe'), null, null, seedSessions);
  const observed = new Map();
  const receipt = {};
  try {
    await ready(app, model, null, []);
    const initialHome = modelHomeIdentity(app.homeRoot, app.home);
    const initialChildren = privateDirectories(app.homeRoot, app.home);
    const api = route => requestJson('http://127.0.0.1:' + app.runtime.port, app.runtime.token, route, undefined, 15000);
    const search = query => api('/api/sessions/search?q=' + encodeURIComponent(query));
    const crossSession = [];
    for (const [id, query] of [['sess-sr6-desktop-load', 'Where can I leave raincoats at the station?'],
      ['sess-sr6-desktop-library', 'Where does the library store its telescopes?']]) {
      const result = await until('warm search hit for ' + id, 60000, async () => {
        const reply = await search(query);
        return reply.status === 200 && reply.value.semantic?.coverage === 'complete' &&
          reply.value.semantic.status === 'ready' && reply.value.results?.some(row => row.id === id) && reply.value;
      });
      assert.equal(result.semantic.modelFingerprint, binding.modelFingerprint);
      await verifyActive(app, app.homeRoot);
      crossSession.push({ target: id, at: utc(), fingerprint: result.semantic.modelFingerprint, originalWorkerPid: app.originals[2].pid });
    }
    await verifyActive(app, app.homeRoot);
    receipt.ready = { at: utc(), originals: app.originals.map(({pid,parent,created,image}) =>
      ({ pid, parent, created, executable: path.basename(image) })), readyWindow: true, warmSearchComplete: true,
      crossSession, ownerMarkerSha256: initialHome.ownerSha256, directoryIds: initialChildren };
    write('receipt', receipt);
    let sequence = 0;
    for (let cycle = 1; cycle <= cycles; cycle++) for (const [stage, lanes] of stages) {
      const start = performance.now(), deadline = start + durationMs, beginUtc = utc(), beginMono = mono();
      console.log(beginUtc, cycle, stage);
      const waitUntil = time => delay(Math.max(0, Math.ceil(time - performance.now())));
      async function sample() {
        for (let due = start; due < deadline; due += sampleEveryMs) {
          await waitUntil(due);
          if (performance.now() >= deadline) break;
          const tree = sampleTree(JSON.parse(await script(counterScript)), app.originals, observed);
          append('samples', { cycle, stage, ...tree });
        }
      }
      async function laneRun(lane) {
        let slot = 0;
        while (slot * 1000 < durationMs) {
          await waitUntil(start + slot * 1000);
          if (performance.now() >= deadline) break;
          const seq = ++sequence, at = utc(), startQuery = performance.now();
          let http = null, status = null, coverage = null, error = null;
          try {
            const result = await search('Where at the station are the raincoats kept for reservation ' + seq + '?');
            http = result.status;
            status = result.value.semantic?.status ?? null;
            coverage = result.value.semantic?.coverage ?? null;
          } catch (e) { error = e.code || e.name; }
          append('requests', { cycle, stage, lane, slot, seq, at, ms: performance.now() - startQuery, http, status, coverage, error });
          slot = Math.max(slot + 1, Math.ceil((performance.now() - start) / 1000));
        }
      }
      await Promise.all([sample(), waitUntil(deadline), ...Array.from({length: lanes}, (_, i) => laneRun(i))]);
      append('phases', { cycle, stage, lanes, beginUtc, endUtc: utc(), beginMono, endMono: mono(), durationMs });
    }
    await verifyActive(app, app.homeRoot);
    assert.deepEqual(modelHomeIdentity(app.homeRoot, app.home), initialHome);
    assert.deepEqual(privateDirectories(app.homeRoot, app.home), initialChildren);
    receipt.originalHomeAndSubdirectoriesPreservedUntilClose = true;
    receipt.closed = await stop(app, false, app.homeRoot);
    await until('all sampled creation identities exited', 20000, async () => {
      const live = await processRows([...new Set([process.pid, ...[...observed.values()].map(row => row.pid)])]);
      assert.ok(live.some(row => row.pid === process.pid));
      return [...observed.values()].every(row => !live.some(p => p.pid === row.pid && p.created === String(BigInt(row.born) / 10n * 10n)));
    });
    receipt.closed.allSampledIdentitiesExited = observed.size;
    receipt.closed.residentHomesRemaining = fs.readdirSync(app.homeRoot).length;
    assert.equal(receipt.closed.residentHomesRemaining, 0);
    receipt.closed.runtimeFilePresent = fs.existsSync(path.join(app.data, 'runtime.json'));
    receipt.closed.at = utc();
    write('receipt', receipt);
  } catch (error) {
    if (!app.exit && app.child.pid && app.child.exitCode === null && app.child.signalCode === null) app.child.kill();
    throw error;
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; });
