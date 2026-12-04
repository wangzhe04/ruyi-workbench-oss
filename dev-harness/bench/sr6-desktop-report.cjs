'use strict';

// Capture the private ownership journal while the fixture is live. Publish only the
// non-secret evidence after the same desktop exits; verify the resulting archive offline.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const net = require('node:net');
const { modelHomeIdentity, privateDirectories } = require('../lib/resident-restart-homes.cjs');
const { processRows, sameProcess } = require('../lib/windows-lifetime-processes.cjs');
const { script } = require('../lib/desktop-app-lifetime.cjs');
const binding = require('../../docs/optimization-plan/evidence/semantic-retrieval-20261116/sr6-verification-timing-20261204/binding.json');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', {flag:'wx'});
const fields = ['workingSetBytes', 'privateCommitBytes'];
const roles = ['tree', 'desktop', 'service', 'model', 'webview', 'other'];
const rawNames = ['protocol.json', 'receipt.json', 'ownership.json', 'window.json', 'shutdown.json', 'phases.jsonl', 'samples.jsonl', 'requests.jsonl'];
const stages = [['idle-before', 0], ['serial', 1], ['parallel-two', 2], ['parallel-four', 4], ['idle-after', 0]];

function recordOwner(run) {
  const base = path.join(run, 'evidence'), ready = read(path.join(base, 'receipt.json')).ready;
  const registry = path.join(run, 'data/gemma2-resident-owners'), names = fs.readdirSync(registry);
  assert.equal(names.length, 1);
  const bytes = fs.readFileSync(path.join(registry, names[0])), row = JSON.parse(bytes);
  assert.equal(names[0], 'resident-owner-' + row.token + '-' + sha(bytes) + '.json');
  const temp = path.join(run, 'home/Temp'), profiles = fs.readdirSync(temp).filter(file => file.startsWith('ruyi-gemma2-'));
  assert.equal(profiles.length, 1);
  const root = path.join(temp, profiles[0], 'resident-homes');
  assert.deepEqual(fs.readdirSync(root), [row.token]);
  const marker = modelHomeIdentity(root, row.token);
  assert.equal(marker.ownerSha256, ready.ownerMarkerSha256);
  assert.equal(row.proof.markerHash, marker.ownerSha256);
  assert.deepEqual(privateDirectories(root, row.token), ready.directoryIds);
  for (const [key, idx] of [['service', 1], ['worker', 2]]) {
    const original = ready.originals[idx];
    assert.equal(row[key].pid, original.pid);
    assert.equal(BigInt(row[key].creationFileTime) / 10n * 10n, BigInt(original.created));
  }
  const runtime = read(path.join(run, 'data/runtime.json'));
  assert.equal(runtime.pid, row.service.pid);
  assert.equal(runtime.host, '127.0.0.1');
  write(path.join(run, 'listener.json'), { port:runtime.port }); // local only
  write(path.join(base, 'ownership.json'), { at:new Date().toISOString(), journalEntries:1,
    homeEntries:1, markerSha256:marker.ownerSha256, journalSha256:sha(bytes), service:row.service, worker:row.worker });
}

async function recordWindow(run) {
  const base = path.join(run, 'evidence'), originals = read(path.join(base, 'receipt.json')).ready.originals;
  const runtime = read(path.join(run, 'data/runtime.json'));
  assert.equal(runtime.pid, originals[1].pid);
  assert.equal(runtime.host, '127.0.0.1');
  const rows = await processRows([originals[0].pid], originals[0].pid);
  const desktop = rows.find(p => sameProcess(p,originals[0]));
  assert.equal(path.basename(desktop.image), 'RuyiDesktop.exe');
  const desktopHash = sha(fs.readFileSync(desktop.image));
  assert.equal(desktopHash,binding.runtimeBindings['RuyiDesktop.exe']);
  const win = JSON.parse(await script(path.resolve(__dirname,'../fixtures/desktop-app-window.ps1'),
    ['-OwnerPid',String(desktop.pid),'-Created',desktop.nativeCreated,'-Image',desktop.image]));
  assert.ok(win.hwnd !== '0' && win.title.endsWith('Ruyi Workbench'));
  const origin = 'http://127.0.0.1:' + runtime.port;
  const docs = win.documents.filter(d => /Ruyi Workbench|如意工作台/i.test(d.name) && d.origin === origin);
  assert.ok(docs.length);
  write(path.join(base,'window.json'), { at:new Date().toISOString(), pid:desktop.pid,
    created:desktop.created, nativeCreated:desktop.nativeCreated, exeSha256:desktopHash, hwnd:win.hwnd,
    titleSha256:sha(win.title), workbenchTitleMatched:true, documentNameHashes:docs.map(d => sha(d.name)),
    documentOriginSha256:sha(origin), registeredLoopbackOriginMatched:true });
}

async function recordShutdown(run) {
  const base = path.join(run, 'evidence');
  assert.equal(read(path.join(base, 'receipt.json')).closed.exit.code, 0);
  const registry = path.join(run, 'data/gemma2-resident-owners');
  const entries = fs.readdirSync(registry);
  assert.equal(entries.length, 0, 'graceful close removed the ownership journal entry');
  const {port} = read(path.join(run, 'listener.json'));
  const listener = await new Promise((resolve, reject) => {
    const s = net.connect({host:'127.0.0.1',port});
    s.once('connect', () => { s.destroy(); reject(Error('loopback listener still accepts connections')); });
    s.setTimeout(3000, () => s.destroy(Error('listener check timed out')));
    s.once('error', error => error.code === 'ECONNREFUSED' ? resolve(error.code) : reject(error));
  });
  const temp = path.join(run, 'home/Temp');
  const profiles = fs.readdirSync(temp).filter(file => file.startsWith('ruyi-gemma2-'));
  assert.equal(profiles.length, 1);
  const sharedProfileFiles = fs.readdirSync(path.join(temp, profiles[0])).sort();
  const residentHomes = fs.readdirSync(path.join(temp, profiles[0], 'resident-homes'));
  assert.equal(residentHomes.length, 0);
  write(path.join(base, 'shutdown.json'), { at:new Date().toISOString(), listener,journalEntries:entries.length,
    residentHomes:residentHomes.length, sharedProfileFiles, desktopUserDataPresent:fs.existsSync(path.join(run, 'data/desktop/EBWebView')),
    runtimeFilePresent:fs.existsSync(path.join(run, 'data/runtime.json')) });
}

const median = xs => {
  assert.ok(xs.length);
  const sorted = [...xs].sort((a,b) => a-b), middle = Math.floor(xs.length / 2);
  return xs.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const p95 = xs => [...xs].sort((a,b) => a-b)[Math.ceil(xs.length * .95) - 1];
function counters(frame, role, field) {
  if (role === 'tree') return frame.totals[field];
  return frame.processes.filter(row => {
    const isView = /^msedgewebview2(?:#\d+)?$/i.test(row.name);
    if (role === 'webview') return isView;
    if (role === 'other') return row.role === 'descendant' && !isView;
    return row.role === role;
  }).reduce((sum,row) => sum + row[field], 0);
}

function report(contents) {
  const json = name => JSON.parse(contents[name + '.json']);
  const jsonl = name => contents[name + '.jsonl'].toString().trim().split('\n').map(s => JSON.parse(s));
  const plan = json('protocol'), receipt = json('receipt'), owner = json('ownership'), window = json('window'), shutdown = json('shutdown');
  assert.deepEqual(plan.runtimeBindings, binding.runtimeBindings);
  assert.equal(plan.slimZipBinding, binding.slimZipSha256);
  assert.deepEqual([plan.cycles, plan.durationMs, plan.sampleEveryMs, plan.mode], [6,120000,15000,'natural-hour']);
  assert.deepEqual(plan.stages, stages);
  assert.ok(receipt.ready.readyWindow && receipt.originalHomeAndSubdirectoriesPreservedUntilClose);
  assert.deepEqual(receipt.closed.exit, {code:0,signal:null});
  assert.equal(receipt.closed.homeRetained, false);
  assert.equal(shutdown.journalEntries + shutdown.residentHomes + receipt.closed.residentHomesRemaining, 0);
  assert.equal(shutdown.listener, 'ECONNREFUSED');
  assert.equal(shutdown.runtimeFilePresent, receipt.closed.runtimeFilePresent);
  const originals = receipt.ready.originals;
  assert.equal(owner.journalEntries, 1);
  assert.equal(owner.markerSha256, receipt.ready.ownerMarkerSha256);
  assert.equal(owner.worker.pid, originals[2].pid);
  assert.equal(owner.service.pid, originals[1].pid);
  assert.equal(BigInt(owner.worker.creationFileTime) / 10n * 10n, BigInt(originals[2].created));
  assert.equal(BigInt(owner.service.creationFileTime) / 10n * 10n, BigInt(originals[1].created));
  assert.equal(window.pid, originals[0].pid);
  assert.equal(window.created, originals[0].created);
  assert.equal(BigInt(window.nativeCreated) / 10n * 10n, BigInt(originals[0].created));
  assert.ok(window.hwnd !== '0' && window.documentNameHashes.length && window.workbenchTitleMatched && window.registeredLoopbackOriginMatched);
  assert.equal(window.exeSha256, plan.runtimeBindings['RuyiDesktop.exe']);
  assert.deepEqual(receipt.ready.crossSession.map(x => x.target), ['sess-sr6-desktop-load','sess-sr6-desktop-library']);
  assert.ok(receipt.ready.crossSession.every(x => x.originalWorkerPid === originals[2].pid && x.fingerprint === binding.modelFingerprint));

  const phases = jsonl('phases'), samples = jsonl('samples'), requests = jsonl('requests');
  assert.deepEqual(phases.map(p => [p.cycle,p.stage,p.lanes]),
    Array.from({length:6}, (_,i) => stages.map(([s,n]) => [i+1,s,n])).flat());
  const phaseSet = new Set(phases.map(p => p.cycle + '/' + p.stage));
  assert.ok([...requests,...samples].every(r => phaseSet.has(r.cycle + '/' + r.stage)));
  const ids = new Set(), allSlots = new Set(), states = {}, requestSeq = requests.map(r => r.seq).sort((a,b) => a-b);
  assert.ok(requestSeq.every((value,i) => value === i+1));
  const perPhase = [];
  for (const [index,p] of phases.entries()) {
    if (index) assert.ok(BigInt(p.beginMono) >= BigInt(phases[index-1].endMono), 'distinct non-overlapping phases');
    const frames = samples.filter(r => r.stage === p.stage && r.cycle === p.cycle);
    const attempts = requests.filter(r => r.stage === p.stage && r.cycle === p.cycle);
    const phaseMs = Number(BigInt(p.endMono) - BigInt(p.beginMono)) / 1e6;
    assert.ok(phaseMs >= p.durationMs - 1 && p.durationMs === plan.durationMs);
    assert.ok(frames.length >= 6, 'at least six samples per two-minute phase');
    assert.ok(p.lanes ? attempts.length > 0 : attempts.length === 0);
    for (const frame of frames) {
      assert.ok(Date.parse(frame.sampledUtc) >= Date.parse(p.beginUtc) - 1000 &&
        Date.parse(frame.sampledUtc) <= Date.parse(p.endUtc) + 1000);
      assert.ok(frame.processes.length >= 5);
      const byRole = name => frame.processes.find(row => row.role === name);
      ['desktop','service','model','webview-browser'].forEach((name,i) => {
        const row = byRole(name);
        assert.ok(row.pid === originals[i].pid && BigInt(row.born)/10n*10n === BigInt(originals[i].created));
      });
      for (const row of frame.processes) ids.add(row.pid + ':' + row.born);
      for (const field of fields) assert.equal(frame.totals[field], frame.processes.reduce((sum,row) => sum + row[field],0));
    }
    for (const r of attempts) {
      assert.ok(r.lane >= 0 && r.lane < p.lanes && r.slot >= 0 && r.slot * 1000 < p.durationMs);
      assert.ok(Number.isFinite(r.ms) && r.ms > 0);
      // Slot pacing uses the monotonic clock; UTC stamps on Windows can step slightly.
      assert.ok(Date.parse(r.at) >= Date.parse(p.beginUtc) + r.slot * 1000 - 1000);
      assert.ok(Date.parse(r.at) < Date.parse(p.beginUtc) + p.durationMs + 1000);
      const key = [p.cycle,p.stage,r.lane,r.slot].join('/');
      assert.ok(!allSlots.has(key)); allSlots.add(key);
      const state = [r.http,r.status,r.coverage,r.error].filter(x => x != null).join('/');
      states[state] = (states[state] || 0) + 1;
    }
    perPhase.push({ cycle:p.cycle, stage:p.stage, samples:frames.length, requests:attempts.length,
      p95RequestMs:attempts.length ? Math.round(p95(attempts.map(r => r.ms))) : null });
  }
  assert.equal(receipt.closed.allSampledIdentitiesExited, ids.size);
  const recoveries = phases.filter(p => p.stage === 'idle-after').map(p => {
    const frames = samples.filter(r => r.stage === p.stage && r.cycle === p.cycle &&
      Date.parse(r.sampledUtc) >= Date.parse(p.beginUtc) + 60000 && Date.parse(r.sampledUtc) < Date.parse(p.beginUtc) + p.durationMs);
    assert.ok(frames.length >= 3, 'late recovery has at least three actual counter snapshots');
    return { cycle:p.cycle, samples:frames.length, medians:Object.fromEntries(roles.map(role =>
      [role,Object.fromEntries(fields.map(field => [field,median(frames.map(f => counters(f,role,field)))]))])) };
  });
  const last = recoveries.at(-1), first = recoveries[0];
  const change = Object.fromEntries(roles.map(role => [role,Object.fromEntries(fields.map(field =>
    [field,last.medians[role][field]-first.medians[role][field]]))]));
  const elapsedSeconds = Number(BigInt(phases.at(-1).endMono)-BigInt(phases[0].beginMono))/1e9;
  assert.ok(elapsedSeconds >= 3600);
  const sampleTimes = samples.map(s => Date.parse(s.sampledUtc));
  const sampleGaps = sampleTimes.slice(1).map((time,i) => time-sampleTimes[i]);
  assert.ok(sampleGaps.every(gap => gap > 0));
  return { fingerprint:binding.modelFingerprint, beginUtc:phases[0].beginUtc, endUtc:phases.at(-1).endUtc, elapsedSeconds,
    nominalSlots:5040, firstRequests:requests.length, skippedSlots:5040-requests.length, states,
    p95RequestMs:Math.round(p95(requests.map(r => r.ms))), maxRequestMs:Math.round(Math.max(...requests.map(r => r.ms))),
    processTreeSamples:samples.length, sampledIdentities:ids.size, sampledProcessCount:[Math.min(...samples.map(s => s.processes.length)), Math.max(...samples.map(s => s.processes.length))],
    peakTreeBytes:Object.fromEntries(fields.map(field => [field,Math.max(...samples.map(s => s.totals[field]))])),
    sampleCoverageMs:{firstAfterBegin:sampleTimes[0]-Date.parse(phases[0].beginUtc),lastBeforeEnd:Date.parse(phases.at(-1).endUtc)-sampleTimes.at(-1),maxGap:Math.max(...sampleGaps)},
    availableSystemPhysicalBytes:[Math.min(...samples.map(s => s.availablePhysicalBytes)),Math.max(...samples.map(s => s.availablePhysicalBytes))],
    crossSessionWarm:true, originalsRetained:true, gracefulExit:receipt.closed.exit, remainingOriginals:0,
    remainingSampledIdentities:0, remainingHomeCount:shutdown.residentHomes, remainingOwnerEntries:shutdown.journalEntries,
    remainingSharedProfileFiles:shutdown.sharedProfileFiles, desktopUserDataPresent:shutdown.desktopUserDataPresent,
    runtimeFilePresent:shutdown.runtimeFilePresent, listenerAfterClose:shutdown.listener,
    phases:perPhase, lateRecoveryBaselines:recoveries, cycleSixMinusOneLateRecoveryMedianBytes:change };
}

function verifyDual(dir) {
  const result = read(path.join(dir,'dual-restart.json'));
  assert.equal(result.slimZipSha256,binding.slimZipSha256);
  assert.equal(result.desktopExeSha256,binding.runtimeBindings['RuyiDesktop.exe']);
  assert.equal(result.runnerSha256,sha(fs.readFileSync(path.join(__dirname,'sr6-desktop-restart.cjs'))));
  const [both,killed,restarted,disabled,closed] = result.events;
  assert.deepEqual(result.events.map(e=>e.name),['both-ready','A-killed-B-original','A-restarted-on_original_data',
    'B-disabled-while-window-stays-open','both-gracefully-closed']);
  assert.ok(result.events.every((e,i)=>Number.isFinite(Date.parse(e.at)) && (!i || Date.parse(e.at)>=Date.parse(result.events[i-1].at))));
  const ids = app => app.processes.map(p=>p.pid+':'+p.created);
  for (const app of [both.a,both.b,restarted.replacement]) {
    assert.equal(new Set(ids(app)).size,4);
    assert.deepEqual(app.processes.map(p=>p.name.toLowerCase()),['ruyidesktop.exe','node.exe','node.exe','msedgewebview2.exe']);
    assert.ok(app.window.hwnd!=='0' && app.window.loadedAtOwnedOrigin);
    assert.equal(BigInt(app.window.created)/10n*10n,BigInt(app.processes[0].created));
  }
  assert.equal(new Set([...ids(both.a),...ids(both.b),...ids(restarted.replacement)]).size,12);
  assert.ok(both.distinctListeners && both.distinctTokens && both.a.window.hwnd!==both.b.window.hwnd);
  assert.deepEqual(killed.abrupt,{exit:{code:null,signal:'SIGTERM'},homeRetained:true});
  assert.ok(killed.liveBSame && restarted.liveBSame && restarted.retiredAAbsent);
  assert.deepEqual(killed.retiredAJournal,both.aJournal);
  const journals = [...both.aJournal,...both.bJournal,...restarted.replacementJournal];
  assert.equal(journals.length,3);assert.equal(new Set(journals).size,3);
  assert.equal(new Set([both.a,both.b,restarted.replacement].map(app=>app.ownerMarkerSha256)).size,3);
  assert.ok([killed,restarted,closed].every(e=>e.legacyDigest===both.legacyDigest));
  assert.equal(disabled.runtimeState,'off');assert.equal(disabled.sameWindow,true);
  assert.deepEqual(disabled.activeOriginalPids,[0,1,3].map(index=>both.b.processes[index].pid));
  assert.equal(disabled.retiredWorker,both.b.processes[2].pid);
  assert.deepEqual([disabled.workerCount,disabled.homeCount,disabled.journalCount],[0,0,0]);
  assert.deepEqual(closed.replacementExit,{exit:{code:0,signal:null},homeRetained:false});
  assert.deepEqual(closed.survivorExit,closed.replacementExit);
  assert.deepEqual([closed.testHomes,closed.ownerEntries,closed.retainedLegacy],[0,0,1]);
  console.log('Verified native dual restart, live sibling, disabled model and graceful exits');
}

async function main() {
  const [mode, arg1, arg2] = process.argv.slice(2);
  if (mode === '--live-owner') return recordOwner(path.resolve(arg1));
  if (mode === '--live-window') return recordWindow(path.resolve(arg1));
  if (mode === '--after-close') return recordShutdown(path.resolve(arg1));
  if (mode === '--verify-dual') return verifyDual(path.resolve(arg1));
  assert.ok(mode === '--publish' || mode === '--verify');
  const publish = mode === '--publish', dir = path.resolve(publish ? arg2 : arg1);
  const contents = Object.fromEntries(rawNames.map(name => [name, publish ? fs.readFileSync(path.join(arg1,'evidence',name))
    : name.endsWith('.jsonl') ? zlib.gunzipSync(fs.readFileSync(path.join(dir,name+'.gz'))) : fs.readFileSync(path.join(dir,name))]));
  const summary = report(contents);
  if (publish) {
    fs.mkdirSync(dir, {recursive:true});
    for (const [name,bytes] of Object.entries(contents)) {
      const gz = name.endsWith('.jsonl');
      fs.writeFileSync(path.join(dir, name + (gz ? '.gz' : '')), gz ? zlib.gzipSync(bytes,{level:9}) : bytes, {flag:'wx'});
    }
    write(path.join(dir,'summary.json'),summary);
  } else assert.deepEqual(summary,read(path.join(dir,'summary.json')));
  console.log(JSON.stringify({ requests:summary.firstRequests, states:summary.states, samples:summary.processTreeSamples,
    seconds:summary.elapsedSeconds, delta:summary.cycleSixMinusOneLateRecoveryMedianBytes }));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
