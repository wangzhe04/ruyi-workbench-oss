'use strict';

// Windows: node sr6-desktop-restart.cjs <extracted corrected Slim> <fresh run directory>
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { ready, stop, until, verifyActive, script } = require('../lib/desktop-app-lifetime.cjs');
const { sameProcess, processRows } = require('../lib/windows-lifetime-processes.cjs');
const { requestJson } = require('../lib/lifetime-loopback-json.cjs');
const { releaseEnvironment } = require('../lib/release-checks.js');
const { modelHomeIdentity, privateDirectories, createLegacyControl, assertRetainedHomes } = require('../lib/resident-restart-homes.cjs');
const binding = require('../../docs/optimization-plan/evidence/semantic-retrieval-20261116/sr6-verification-timing-20261204/binding.json');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

async function main() {
  assert.equal(process.platform, 'win32');
  assert.equal(process.argv.length, 4);
  const pkg = fs.realpathSync(process.argv[2]), out = path.resolve(process.argv[3]);
  fs.mkdirSync(out);
  const exe = path.join(pkg, 'RuyiDesktop.exe');
  for (const [name,digest] of Object.entries(binding.runtimeBindings)) {
    assert.equal(sha(fs.readFileSync(path.join(pkg,name))), digest);
  }
  const lock = JSON.parse(fs.readFileSync(path.join(pkg,'resources/gemma2/portable-lock.json')));
  const model = { node:{file:path.join(pkg,lock.node.file)}, workerFile:path.join(pkg,lock.workerFile) };
  const apps = [], commonHome = path.join(out, 'isolated-user'), project = path.join(out, 'project'), events = [];
  fs.mkdirSync(project);
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:SystemRoot|WINDIR|ComSpec|PATH|PATHEXT|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE)$/i.test(key)));
  async function open(name, previous, root, retained) {
    const data = path.join(out, name), env = releaseEnvironment(commonHome, data, inherited);
    Object.assign(env, { WCW_TEST_NO_NET_ANCHORS:'1', WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--force-renderer-accessibility' });
    if (!previous) {
      fs.mkdirSync(data);
      fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({ configSchema:14, locale:'en-US', semanticRetrievalV1:true,
        workDataEncryptionV1:false, defaultWorkspace:project, providers:[], stewardEnabledV1:false, schedulerEnabledV1:false,
        autoImportClaudeCodeMcp:false, importAgentInstructions:false, includeWorkbenchMcp:false, externalMcpServers:[],
        desktopMcp:{enabled:false,autodetect:false} }));
    }
    const child = spawn(exe, [], {cwd:pkg,env,stdio:'ignore'});
    const app = {exe, data, temp:env.TEMP, child};
    apps.push(app);
    child.once('error', error => { app.error = error; });
    child.once('close', (code,signal) => { app.exit = {code,signal}; });
    if (previous) await until('replacement discovery file from the new service',45000,() => {
      if (app.error || app.exit) throw app.error || Error('replacement exited early');
      const file = path.join(data,'runtime.json');
      return fs.existsSync(file) && JSON.parse(fs.readFileSync(file)).token !== previous.runtime.token;
    });
    await ready(app, model, root, retained);
    return app;
  }
  function identities(app) {
    const mark = modelHomeIdentity(app.homeRoot, app.home);
    return { processes:app.originals.map(({pid,parent,created,image}) => ({pid,parent,created,name:path.basename(image)})),
      window:{hwnd:app.window.hwnd,created:app.nativeCreated,loadedAtOwnedOrigin:
        app.window.documents.some(d=>d.origin==='http://127.0.0.1:'+app.runtime.port)},
      homeDirectory:{volume:mark.volume,id:mark.id,ownerFileId:mark.ownerId},
      ownerMarkerSha256:mark.ownerSha256, privateDirectories:privateDirectories(app.homeRoot, app.home) };
  }
  const journal = app => fs.readdirSync(path.join(app.data,'gemma2-resident-owners')).map(name =>
    sha(fs.readFileSync(path.join(app.data,'gemma2-resident-owners',name))));
  const checkpoint = (name, fields) => events.push({at:new Date().toISOString(),name,...fields});
  try {
    const a = await open('A',null,null,[]), root = a.homeRoot;
    const b = await open('B',null,root,[a.home]);
    assert.notEqual(a.window.hwnd,b.window.hwnd);
    assert.notEqual(a.runtime.port,b.runtime.port);
    assert.notEqual(a.runtime.token,b.runtime.token);
    const initialA = identities(a), initialB = identities(b), aJournal = journal(a), bJournal = journal(b);
    assert.notDeepEqual(initialA.homeDirectory,initialB.homeDirectory);
    assert.equal(aJournal.length,1); assert.equal(bJournal.length,1);
    assert.equal(new Set([...a.originals,...b.originals].map(row => row.pid)).size,8);
    const legacy = createLegacyControl(root);
    await verifyActive(a,root);
    await verifyActive(b,root);
    checkpoint('both-ready', {a:initialA,b:initialB,aJournal,bJournal,distinctListeners:true,distinctTokens:true,legacyDigest:legacy.digest});
    const abrupt = await stop(a,true,root);
    assert.equal(abrupt.homeRetained,true);
    assert.deepEqual(identities(a),initialA);
    assert.deepEqual(journal(a),aJournal);
    async function proveSurvivor() {
      await verifyActive(b,root);
      assert.deepEqual(identities(b),initialB);
      assert.deepEqual(journal(b),bJournal);
      assertRetainedHomes(root,[legacy]);
    }
    await proveSurvivor();
    checkpoint('A-killed-B-original', {abrupt, liveBSame:true, retiredAJournal:aJournal, legacyDigest:legacy.digest});
    const replacement = await open('A',a,root,[b.home,legacy.identity.home]);
    assert.notEqual(replacement.home,a.home);
    assert.ok(!fs.existsSync(path.join(root,a.home)));
    const replacementJournal = journal(replacement);
    assert.equal(replacementJournal.length,1);
    assert.notEqual(replacementJournal[0],aJournal[0]);
    await proveSurvivor();
    checkpoint('A-restarted-on_original_data', {replacement:identities(replacement),replacementJournal,retiredAAbsent:true,
      liveBSame:true,legacyDigest:legacy.digest});
    const replacementExit = await stop(replacement,false,root);
    assert.equal(journal(replacement).length,0);
    await proveSurvivor();
    const bApi = (route,input) => requestJson('http://127.0.0.1:'+b.runtime.port,b.runtime.token,route,input,15000);
    assert.equal((await bApi('/api/config',{semanticRetrievalV1:false})).status,200);
    await until('only the original B worker exits',15000,async () =>
      !(await processRows([b.originals[2].pid])).some(p=>sameProcess(p,b.originals[2])));
    const status = await bApi('/api/status');
    assert.equal(status.status,200);
    assert.equal(status.value.semanticRuntime?.state,'off');
    const alive = await processRows(b.originals.map(row=>row.pid), b.child.pid);
    const retained = [b.originals[0],b.originals[1],b.originals[3]];
    assert.ok(retained.every(original=>alive.some(p=>sameProcess(p,original))));
    assert.equal(alive.filter(p=>p.parent===b.runtime.pid && p.commandLine?.toLowerCase().includes(model.workerFile.toLowerCase())).length,0);
    const win = JSON.parse(await script(path.resolve(__dirname,'../fixtures/desktop-app-window.ps1'),
      ['-OwnerPid',String(b.child.pid),'-Created',b.nativeCreated,'-Image',b.exe]));
    assert.deepEqual(win,b.window);
    assert.equal(fs.existsSync(path.join(root,b.home)),false);
    assert.equal(journal(b).length,0);
    assertRetainedHomes(root,[legacy]);
    checkpoint('B-disabled-while-window-stays-open',{runtimeState:'off',sameWindow:true,
      activeOriginalPids:retained.map(p=>p.pid),retiredWorker:b.originals[2].pid,workerCount:0,homeCount:0,journalCount:0});
    const survivorExit = await stop(b,false,root);
    assert.equal(journal(b).length,0);
    assertRetainedHomes(root,[legacy]);
    assert.deepEqual(fs.readdirSync(root),[legacy.identity.home]);
    checkpoint('both-gracefully-closed', {replacementExit, survivorExit, testHomes:0, ownerEntries:0, retainedLegacy:1,legacyDigest:legacy.digest});
    fs.writeFileSync(path.join(out,'dual-restart.json'), JSON.stringify({slimZipSha256:binding.slimZipSha256,
      runnerSha256:sha(fs.readFileSync(__filename)), desktopExeSha256:binding.runtimeBindings['RuyiDesktop.exe'], events},null,2)+'\n',{flag:'wx'});
  } finally {
    for (const app of apps) if (!app.exit && app.child.pid && app.child.exitCode === null && app.child.signalCode === null) app.child.kill();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
