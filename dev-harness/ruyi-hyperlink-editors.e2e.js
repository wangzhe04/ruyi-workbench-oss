'use strict';
// Opt-in live test. One NEW native asset per trusted alias. Use DISPOSABLE editor projects.
// node dev-harness/ruyi-hyperlink-editors.e2e.js <registry-root> <compose-job> <alias> [alias...]
// Without live arguments this only verifies Workbench's non-downgradable editor permission floor.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {releaseEnvironment} = require('./lib/release-checks');
const {loadServerInternals} = require('./lib/server-internals');

async function main() {
  const [live, job, ...projects] = process.argv.slice(2);
  if (live) {
    assert.match(job || '', /^[0-9a-f]{32}$/);
    assert(projects.length > 0 && projects.every(x => /^[a-z][a-z0-9_-]{0,31}$/.test(x)));
  }
  const parent = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(parent, 'rlink-editor-'));
  const [data, home, cwd, registry] = ['data','home','project','registry'].map(name => path.join(root,name));
  const components = path.join(registry,'components');
  for (const dir of [data,home,cwd,components]) fs.mkdirSync(dir,{recursive:true});
  if (live) fs.copyFileSync(path.resolve(live,'components','kimodo.json'),path.join(components,'kimodo.json'));
  Object.assign(process.env,releaseEnvironment(home,data),{
    RUYI_TOOLBOX_HOME:registry, RUYI_TOOLBOX_COMPONENTS_DIR:components
  });
  // This probe uses absolute paths from the isolated component. Avoid discovering
  // unrelated CLI launchers on PATH and installing their caches in the test home.
  if (process.platform==='win32') process.env.PATH = path.join(process.env.SystemRoot,'System32');
  const downgraded = {bridgedToolTiers:{motion_editor_import:'read',motion_editor_playback:'read'}};
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({
    privacyModeV1:'off', desktopMcp:{enabled:false,autodetect:false}, externalMcpServers:[],
    stewardEnabledV1:false, schedulerEnabledV1:false, autoImportMcpServers:false, defaultWorkspace:cwd,
    ...downgraded
  }));
  const app = loadServerInternals(['readConfig','bridgedToolTier','invokeAdaptiveMcpTool','toolCall','killAllMcpClients']);
  const ctx = {workingDir:cwd, session:{id:'rlink-editor-test',cwd,mcpServers:['toolbox-kimodo']},
    config:await app.readConfig()};
  const mcp = (name,args,tier='exec') => app.invokeAdaptiveMcpTool(tier,'toolbox_kimodo__'+name,args,ctx);
  const check = r => { assert.equal(r?.ok,true,JSON.stringify(r)?.slice(0,480)); return r; };
  const lookup = run => app.toolCall('hyperlink',{action:'inspect',run},ctx);
  try {
    assert.equal(app.bridgedToolTier('motion_editor_import',downgraded,{}),'exec');
    assert.equal(app.bridgedToolTier('motion_editor_playback',downgraded,{}),'exec');
    assert.equal(app.bridgedToolTier('motion_editor_playback',downgraded),'exec');
    console.log('PASS editor import tier rejects a read override');
    if (!live) return;
    const source = check(await mcp('kimodo_status',{id:job}));
    assert.equal(source.rlink.delivery,'ue_package_only');
    const master = source.rlink.artifacts.find(x => x.type === 'motion.clip');
    assert.match(master.sha256,/^[a-f0-9]{64}$/);
    const listed = check(await mcp('motion_editor_inspect',{}));
    const unknown = 'missing_' + crypto.randomBytes(8).toString('hex');
    assert.equal((await mcp('motion_editor_inspect',{project:unknown})).ok,false);
    for (const project of projects) {
      const current = check(await mcp('motion_editor_inspect',{project}));
      assert(listed.projects.some(x => x.project===project && x.writable && x.engine===current.engine));
      const args = {project,expectedRevision:current.revision,source:master.path,
        expectedSources:{[master.path]:master.sha256}, idempotencyKey:crypto.randomBytes(16).toString('hex')};
      const submit = (values = args, tier) => mcp('motion_editor_import',values,tier);
      for (const tier of ['read','edit']) assert.equal((await submit(args,tier)).code,'tier-mismatch');
      ctx.session.mcpServers = [];
      assert.equal((await submit()).ok,false);
      ctx.session.mcpServers = ['toolbox-kimodo'];
      for (const bad of [{project:unknown},{expectedRevision:'0'.repeat(64)},
                         {expectedSources:{[master.path]:'0'.repeat(64)}},{editor:'not-allowed'}]) {
        assert.equal((await submit({...args,...bad,idempotencyKey:crypto.randomBytes(16).toString('hex')})).ok,false);
      }
      assert.equal(check(await mcp('motion_editor_inspect',{project})).revision,current.revision);
      let result = check(await submit({...args,rlinkWait:300}));
      if (result.pending) result = check(await mcp('kimodo_status',{id:result.id,rlinkWait:300}));
      assert.equal(result.state,'done',JSON.stringify(result).slice(0,380));
      const row = check(await lookup(result.rlink.run)).receipt;
      assert.equal(row.operation,'motion_editor_import');
      assert.equal(row.delivery,'editor_asset_reloaded');
      assert.equal(row.sourceHashes[master.path],master.sha256);
      assert(row.checks.some(c=>c.name==='editor_asset_reload' && c.status==='passed'));
      assert.equal(row.editor.reloaded,true);
      assert.equal(row.editor.engine,current.engine);
      assert.equal(row.editor.project,project);
      assert.equal(row.editor.frames,master.frames);
      assert.equal(row.editor.asset,'Ruyi_'+result.id);
      assert.match(row.editor.sha256,/^[a-f0-9]{64}$/);
      assert(!JSON.stringify(row).includes(path.resolve(live)));
      const after = check(await mcp('motion_editor_inspect',{project,asset:row.editor.asset}));
      assert.equal(after.verifiedAsset.sha256,row.editor.sha256);
      assert.equal(after.count,current.count+1);
      assert.equal(after.revision,after.verifiedAsset.revision);
      assert.equal(check(await submit()).id,result.id);
      assert.equal(check(await mcp('motion_editor_inspect',{project})).count,after.count);
      ctx.session.mcpServers = [];
      assert.equal((await lookup(result.rlink.run)).ok,false);
      ctx.session.mcpServers = ['toolbox-kimodo'];
      console.log('PASS native editor reload',current.engine,row.editor.asset,row.editor.frames,row.editor.tracks);
    }
  } finally {
    app.killAllMcpClients();
    if (path.basename(root).startsWith('rlink-editor-') && path.dirname(root)===parent) {
      await fs.promises.rm(root,{recursive:true,force:true,maxRetries:12,retryDelay:200});
    }
  }
}

main().then(()=>console.log('RUYI HYPERLINK EDITORS E2E: ALL PASS')).catch(e=>{ console.error(e); process.exitCode=1; });
