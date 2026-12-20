'use strict';
// Windows: node sr6-entry-closure.cjs <extracted Slim> <new output directory> [entry ...]
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const { releaseEnvironment } = require('../lib/release-checks');
const { requestJson } = require('../lib/lifetime-loopback-json.cjs');
const { processRows, sameProcess } = require('../lib/windows-lifetime-processes.cjs');
const { modelHomeIdentity, privateDirectories } = require('../lib/resident-restart-homes.cjs');
const { getFreePort } = require('../free-port');
const binding = require('../../docs/optimization-plan/evidence/semantic-retrieval-20261116/sr6-verification-timing-20261204/binding.json');

const entries = ['node', 'cmd-hidden', 'cmd-console', 'exe', 'legacy-exe', 'baked-exe'];
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const trace = dir => fs.readFileSync(path.join(dir, 'observer.tsv'), 'utf8').trim().split(/\r?\n/);
const win = process.env.SystemRoot;
const ps = path.join(win, 'System32/WindowsPowerShell/v1.0/powershell.exe');
const exec = promisify(cp.execFile);

async function until(label, read, timeout = 50000) {
  const end = Date.now() + timeout;
  do { const result = await read(); if (result) return result; await delay(100); } while (Date.now() < end);
  throw Error('timed out: ' + label);
}

// --open is part of both production .cmd paths. Suppress only the request to open
// a synthetic URL in the user's default browser; leave all worker operations real.
function suppressBrowser() {
  const original = cp.spawn;
  cp.spawn = function(command, args, options) {
    if (command === 'cmd.exe' && args?.length === 4 && args[0] === '/c' && args[1] === 'start' &&
        args[2] === '' && args[3] === 'http://127.0.0.1:' + process.env.PORT + '/') {
      fs.appendFileSync(path.join(process.env.SR6_ENTRY_SCENE, 'open.txt'), process.pid + '\n');
      return original.call(this, process.execPath, ['-e', ''], { ...options, env: { SystemRoot: win } });
    }
    return original.apply(this, arguments);
  };
}

function seed(dir) {
  const data = path.join(dir, 'data');
  fs.mkdirSync(path.join(data, 'sessions'), { recursive: true });
  const title = 'SR6 station raincoats';
  const id = 'sess-sr6-entry', stamp = '2026-12-01T00:00:00.000Z';
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({configSchema:14, semanticRetrievalV1:true,
    workDataEncryptionV1:false, autoImportClaudeCodeMcp:false, importAgentInstructions:false,
    includeWorkbenchMcp:false, externalMcpServers:[], desktopMcp:{enabled:false,autodetect:false},
    providers:[], stewardEnabledV1:false, schedulerEnabledV1:false, defaultWorkspace:dir}));
  fs.writeFileSync(path.join(data, 'sessions', id + '.json'), JSON.stringify({id, storageVersion:2,
    title, summary:'', cwd:dir, createdAt:stamp, updatedAt:stamp, turnSeq:1, messageCount:1,
    providerHistoryCount:0, messages:[], providerHistory:[]}));
  fs.writeFileSync(path.join(data, 'sessions', id + '.messages.ndjson'), JSON.stringify({
    role:'user', content:'Station raincoats are stored by the stairs.', createdAt:stamp, turnSeq:1}) + '\n');
  fs.writeFileSync(path.join(data, 'sessions', id + '.provider.ndjson'), '');
}

async function main() {
  assert.equal(process.platform, 'win32');
  const source = fs.realpathSync(process.argv[2]), out = path.resolve(process.argv[3]);
  const relativeOut = path.relative(source, out);
  assert.ok(relativeOut.startsWith('..'+path.sep) || path.isAbsolute(relativeOut), 'output must be outside the package tree');
  const modes = process.argv.slice(4).length ? process.argv.slice(4) : entries;
  assert.ok(modes.every(m => entries.includes(m)) && modes.length === new Set(modes).size);
  fs.mkdirSync(out); // refusal to reuse a scene is important for both PID and file evidence
  const pkg = path.join(out, 'slim'), system = path.join(out, 'fixture-windows');
  const node = path.join(pkg, 'runtime/node/node.exe'), server = path.join(pkg, 'app/server.js');
  const named = path.join(pkg, 'Ruyi.exe'), legacy = path.join(pkg, 'WinClaudeWorkbench.exe');
  const start = path.join(pkg, 'Start-Workbench.cmd'), launch = path.join(pkg, 'resources/scripts/launch-workbench.ps1');
  const observer = path.join(system, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const fixture = path.resolve(__dirname, '../fixtures/sr6-entry-observer.cs');
  fs.mkdirSync(path.dirname(observer), { recursive: true });
  // OpenSSL, Winsock and Windows PowerShell Start-Process resolve these
  // system components against SystemRoot. Use local copies from this host.
  for (const file of ['rsaenh.dll','bcryptprimitives.dll','mswsock.dll','windows.storage.dll']) {
    fs.copyFileSync(path.join(win,'System32',file),path.join(system,'System32',file));
  }
  cp.execFileSync(path.join(win, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'), [
    '/nologo', '/target:exe', '/platform:x64', '/out:' + observer, fixture], { windowsHide: true });
  fs.cpSync(source, pkg, {recursive:true, filter:file => path.relative(source, file) !== 'RuyiDesktop.exe'});
  const worker = path.join(pkg, json(path.join(pkg, 'resources/gemma2/portable-lock.json')).workerFile);
  const shared = path.join(out, 'shared-tmp');
  fs.mkdirSync(shared);
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    /^(?:SystemRoot|WINDIR|ComSpec|PATH|PATHEXT|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i.test(k)));
  const report = { startedAt:new Date().toISOString(), platform:os.release(), packageFiles:{},
    slimZipSha256:binding.slimZipSha256, modelFingerprint:binding.modelFingerprint,
    tools:{ runner:sha(__filename), observer:sha(fixture) }, cases:[] };
  for (const file of [start, launch, node, server, named, worker]) {
    const relative = path.relative(pkg, file).split(path.sep).join('/');
    report.packageFiles[relative] = sha(file);
    assert.equal(report.packageFiles[relative], sha(path.join(source, relative)));
  }
  for (const [file,hash] of Object.entries(binding.runtimeBindings)) {
    assert.equal(sha(path.join(source,file)),hash);
  }
  const save = () => fs.writeFileSync(path.join(out, 'receipt.json'), JSON.stringify(report, null, 2)+'\n');
  const cleanups = new Set();
  const launchers = new Set();

  async function launchService(mode, dir, previous = null) {
    const port = await getFreePort(), data = path.join(dir, 'data');
    const env = {...releaseEnvironment(path.join(dir, 'home'), data, inherited), SystemRoot:system,
      TEMP:shared, TMP:shared, SR6_REAL_WINDOWS:win, SR6_ENTRY_SCENE:dir, PORT:String(port),
      WCW_TEST_NO_NET_ANCHORS:'1'};
    let binary = node, args = [server, 'serve'];
    const cmd = mode.startsWith('cmd-'), exe = mode.endsWith('exe');
    if (cmd) {
      binary = process.env.ComSpec;
      args = ['/d', '/c', 'Start-Workbench.cmd'];
      for (const key of Object.keys(env)) if (key.toUpperCase() === 'PATH') delete env[key];
      env.PATH = [path.join(win,'System32'), ...(mode === 'cmd-hidden' ? [path.dirname(ps)] : [])].join(';');
      env.NODE_OPTIONS = '--require="' + __filename.split(path.sep).join('/') + '"';
    } else if (exe) {
      binary = ps;
      args = ['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',launch,'-Port',String(port),'-NoOpen'];
    }
    const log = fs.openSync(path.join(dir, 'launcher.log'), 'a');
    let launcher;
    try { launcher = cp.spawn(binary,args,{cwd:pkg,env,stdio:['ignore',log,log],windowsHide:true}); }
    finally { fs.closeSync(log); }
    launchers.add(launcher);
    let launchError = null, terminal = null;
    launcher.once('error', e => { launchError = e; });
    launcher.once('exit', code => { terminal = {code}; launchers.delete(launcher); });
    const published = path.join(data, 'runtime.json'), url = 'http://127.0.0.1:' + port;
    const runtime = await until(mode + ' runtime publication', () => {
      if (launchError) throw launchError;
      if (terminal && terminal.code !== 0) throw Error(mode+' launcher exit '+terminal.code);
      if (!fs.existsSync(published)) return false;
      const value = json(published);
      return value.port === port && value.pid !== previous && value;
    });
    assert.equal(runtime.host,'127.0.0.1'); assert.equal(runtime.launchMode,exe?'exe':'node');
    const owner = (await processRows([runtime.pid],runtime.pid)).find(r => r.pid===runtime.pid);
    const expected = exe ? (mode==='legacy-exe' ? legacy : named) : node;
    assert.equal(owner.image.toLowerCase(),expected.toLowerCase());
    const control = {pid:owner.pid, image:owner.image, nativeCreated:owner.nativeCreated};
    cleanups.add(control);
    if (mode==='cmd-console') assert.equal(owner.parent,launcher.pid);
    if (mode==='cmd-hidden') assert.notEqual(owner.parent,launcher.pid);
    if (cmd) assert.ok(owner.commandLine.includes('serve --open'));
    if (mode==='node') assert.equal(owner.pid,launcher.pid);
    if (exe || mode==='cmd-hidden') await until('successful wrapper exit',()=>terminal?.code===0);
    const api = (route,input) => requestJson(url,runtime.token,route,input,30000);
    const status = async () => (await api('/api/status')).value.semanticRuntime?.state;
    const search = () => api('/api/sessions/search?q='+encodeURIComponent('SR6 station raincoats'));
    await until(mode+' real Gemma ready',async()=>await status()==='ready');
    await until(mode+' complete search',async()=>{
      const response=await search();
      return response.status===200 && response.value.semantic?.status==='ready' && response.value.semantic?.coverage==='complete'
        && response.value.semantic.modelFingerprint===binding.modelFingerprint && response.value.results?.some(v=>v.id==='sess-sr6-entry');
    });
    if (cmd) assert.ok(fs.readFileSync(path.join(dir,'open.txt'),'utf8').trim().split('\n').includes(String(owner.pid)));
    const journal = path.join(data,'gemma2-resident-owners');
    const receipts = fs.readdirSync(journal).filter(name=>name.startsWith('resident-owner-'))
      .map(name=>({name,value:json(path.join(journal,name))})).filter(r=>r.value.service.pid===owner.pid);
    assert.equal(receipts.length,1);
    const {name,value} = receipts[0];
    const model = (await processRows([value.worker.pid],owner.pid)).find(r=>r.pid===value.worker.pid);
    const liveWorker = (await processRows([value.worker.pid],value.worker.pid)).find(r=>r.pid===value.worker.pid);
    assert.equal(value.service.creationFileTime,owner.nativeCreated);
    assert.equal(value.worker.creationFileTime,liveWorker.nativeCreated);
    assert.equal(model.parent,owner.pid);
    assert.equal(model.image.toLowerCase(),node.toLowerCase());
    assert.ok(model.commandLine.toLowerCase().includes(worker.toLowerCase()));
    const homes = fs.readdirSync(shared).filter(p=>p.startsWith('ruyi-gemma2-'))
      .map(p=>path.join(shared,p,'resident-homes',value.token)).filter(p=>fs.existsSync(p));
    assert.equal(homes.length,1);
    const receipt = path.join(journal,name), marker = path.join(homes[0],'OWNER.json');
    assert.equal(json(marker).token,value.token);
    return {dir, api, status, search, control, owner, model, homes:homes[0], receipt, marker,
      homeIdentity:modelHomeIdentity(path.dirname(homes[0]),value.token),folders:privateDirectories(path.dirname(homes[0]),value.token),
      nativeProof:{service:value.service,worker:value.worker}, receiptHash:sha(receipt),
      markerHash:sha(marker), launcherPid:launcher.pid, signal:terminal?.code ?? null};
  }

  async function terminate(control) {
    // Get-Process holds this specific process handle. Recheck its creation and
    // image immediately before termination, including on failure cleanup.
    await exec(ps,['-NoProfile','-NonInteractive','-Command',[
      "$ErrorActionPreference='Stop'; $p=Get-Process -Id "+control.pid+" -ErrorAction SilentlyContinue",
      "if ($p) { $null=$p.Handle; if ($p.StartTime.ToFileTimeUtc().ToString() -ne '"+control.nativeCreated+
        "' -or $p.Path -ne '"+control.image.replaceAll("'","''")+"') { throw 'owner changed' }; $p.Kill(); $p.WaitForExit() }"
    ].join('\n')],{windowsHide:true,timeout:15000});
    cleanups.delete(control);
  }
  const identity = row=>({pid:row.pid,parent:row.parent,created:row.created});
  const config = async (s,on)=>assert.equal((await s.api('/api/config',{semanticRetrievalV1:on})).status,200);
  const unchanged = s=>{
    const root=path.dirname(s.homes), token=path.basename(s.homes);
    assert.deepEqual(modelHomeIdentity(root,token),s.homeIdentity);
    assert.deepEqual(privateDirectories(root,token),s.folders);
    assert.equal(sha(s.marker),s.markerHash);assert.equal(sha(s.receipt),s.receiptHash);
  };
  async function gone(row) {
    await until('Windows confirms original PID and creation absent',async()=>
      !(await processRows([row.pid])).some(r=>sameProcess(r,row)),15000);
  }
  async function stopObserved(s) {
    await config(s,false); await gone(s.model);
    const runtimeState=await s.status(); assert.equal(runtimeState,'off');
    const rows=await processRows([s.owner.pid],s.owner.pid);
    assert.ok(rows.some(r=>sameProcess(r,s.owner)));
    assert.equal(rows.filter(r=>r.parent===s.owner.pid && r.commandLine?.toLowerCase().includes(worker.toLowerCase())).length,0);
    assert.deepEqual(fs.readdirSync(path.dirname(s.receipt)),[]);
    assert.ok(!fs.existsSync(s.homes) && !fs.existsSync(s.receipt));
    const result={runtimeState,serviceAlive:true,originalWorkerAbsent:true,modelProcesses:0,homeRemoved:true,journalEntries:0};
    await terminate(s.control); await gone(s.owner);
    return result;
  }
  try {
    const foreignDir=path.join(out,'other-owner'); seed(foreignDir);
    const foreign=await launchService('node',foreignDir);
    report.otherOwner={service:identity(foreign.owner),model:identity(foreign.model),nativeProof:foreign.nativeProof,
      markerSha256:foreign.markerHash,ownerReceiptSha256:foreign.receiptHash};
    for (const mode of modes) {
      if (mode==='legacy-exe') fs.renameSync(named,legacy); // private package copy
      const dir=path.join(out,mode);seed(dir);
      const unusedOverlay=path.join(dir,'held-server.js');
      if (mode==='baked-exe') fs.renameSync(server,unusedOverlay);
      console.log(mode+' starting');
      const old=await launchService(mode,dir);
      assert.equal(path.dirname(old.homes),path.dirname(foreign.homes),'shared model home parent');
      const fault = ['cmd-hidden','exe'].includes(mode) ? 'unavailable' : 'no-creation';
      const arm=path.join(dir,'fault.txt');
      fs.writeFileSync(arm,fault+' '+old.model.pid,{flag:'wx'});
      await config(old,false);
      await gone(old.model);
      assert.deepEqual(trace(dir).filter(s=>!s.endsWith('\tforwarded')),[old.model.pid+'\t'+fault]);
      const before=trace(dir);
      await config(old,true);
      const status=await old.status(), fallback=await old.search();
      assert.equal(status,'unavailable'); assert.equal(fallback.status,200);
      assert.equal(fallback.value.semantic?.status,'unavailable'); assert.equal(fallback.value.semantic?.coverage,'partial');
      assert.ok(fallback.value.results?.some(v=>v.id==='sess-sr6-entry'),'known lexical hit is available');
      assert.deepEqual(trace(dir),before,'no new model identity probe on re-enable or search');
      const children=await processRows([old.owner.pid],old.owner.pid);
      assert.ok(children.some(r=>sameProcess(r,old.owner)));
      assert.equal(children.filter(r=>r.parent===old.owner.pid && r.commandLine?.toLowerCase().includes(worker.toLowerCase())).length,0);
      unchanged(old); unchanged(foreign); assert.equal(await foreign.status(),'ready');
      await terminate(old.control); await gone(old.owner); unchanged(old);
      fs.unlinkSync(arm);
      const count=trace(dir).length;
      const recovered=await launchService(mode,dir,old.owner.pid);
      const observed=trace(dir).slice(count);
      for (const id of [old.owner.pid,old.model.pid]) assert.ok(observed.includes(id+'\tforwarded'));
      assert.ok(!fs.existsSync(old.homes) && !fs.existsSync(old.receipt));
      unchanged(foreign);
      const release=await stopObserved(recovered); unchanged(foreign);
      const surviving=await processRows([foreign.owner.pid,foreign.model.pid]);
      for (const original of [foreign.owner,foreign.model]) assert.ok(surviving.some(r=>sameProcess(r,original)));
      if (mode==='legacy-exe') fs.renameSync(legacy,named);
      if (mode==='baked-exe') fs.renameSync(unusedOverlay,server);
      report.cases.push({mode, fault, original:{service:identity(old.owner),model:identity(old.model),
        nativeProof:old.nativeProof,markerSha256:old.markerHash,ownerReceiptSha256:old.receiptHash,
        launcherPid:old.launcherPid,wrapperNaturalExitCode:old.signal}, observerBeforeRecovery:before,
        afterReenable:{runtimeState:status,searchStatus:fallback.value.semantic?.status,searchCoverage:fallback.value.semantic?.coverage,
          lexicalHit:true,modelProcesses:0,additionalIdentityProbes:0,originalProofPreserved:true,foreignProofPreserved:true},
        recovery:{service:identity(recovered.owner),model:identity(recovered.model),nativeProof:recovered.nativeProof,observer:observed,
          oldHomeAndReceiptRemoved:true,searchCoverage:'complete',ordinaryDisable:release,foreignProofPreserved:true,
          foreignOriginalProcessesAlive:true}});
      save(); console.log(mode+' passed');
    }
    assert.equal(await foreign.status(),'ready');report.otherOwner.ordinaryDisable=await stopObserved(foreign);
    report.finishedAt=new Date().toISOString();save();
  } catch (error) {
    for (const child of launchers) if (child.pid && child.exitCode===null && child.signalCode===null) child.kill();
    // A detached shell can exit before publishing any runtime.json. Only this
    // run can have launched images from its newly created private package.
    const names=[node,named,legacy].map(file=>"'"+file.replaceAll("'","''")+"'").join(',');
    await exec(ps,['-NoProfile','-NonInteractive','-Command',[
      "$ErrorActionPreference='Stop'; $images=@("+names+")",
      "foreach($p in @(Get-Process -Name node,Ruyi,WinClaudeWorkbench -ErrorAction SilentlyContinue)) { try {",
      "if ($p.Path -and $images -contains $p.Path) { $null=$p.Handle; if (!$p.HasExited -and $images -contains $p.Path) { $p.Kill(); $p.WaitForExit() } }",
      "} finally { $p.Dispose() } }"
    ].join('\n')],{windowsHide:true,timeout:20000});
    throw error;
  } finally {
    for (const control of [...cleanups]) await terminate(control);
  }
}
if (require.main===module) main().catch(e=>{console.error(e);process.exitCode=1;});
else suppressBrowser();
