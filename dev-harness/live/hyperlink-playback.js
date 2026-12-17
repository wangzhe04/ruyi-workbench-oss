'use strict';
// Opt-in local integration. Pass the Motion runtime Python, Godot 4 and the kimodo source directory.
// node dev-harness/live/hyperlink-playback.js <python> <godot> <kimodo-source> [<compose-job-A> <compose-job-B>]
// No installed registry, real projects, model weights or network credentials are required.
const assert = require('node:assert/strict');
const {execFileSync,fork} = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {releaseEnvironment} = require('../lib/release-checks');
const {loadServerInternals} = require('../lib/server-internals');

const token = () => crypto.randomBytes(16).toString('hex');
const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const write = (file, value) => fs.writeFileSync(file,JSON.stringify(value),{flag:'wx'});
const checked = r => { assert.equal(r?.ok,true,JSON.stringify(r)?.slice(0,420)); return r; };

// Copy only published artifacts and their signed-off delivery records into
// the private test engine. Never modify the actual studio or run its scripts.
function stageDelivery(studio,job) {
  const id=path.basename(job);
  assert.match(id,/^[0-9a-f]{32}$/);
  const dest=path.join(studio,'jobs',id);
  fs.mkdirSync(dest,{recursive:true});
  function copy(name) {
    const file=path.join(job,name);
    assert(fs.lstatSync(file).isFile() && fs.realpathSync.native(file)===file);
    fs.copyFileSync(file,path.join(dest,name),fs.constants.COPYFILE_EXCL);
  }
  copy('delivery.json');
  copy('status.json');
  const row=JSON.parse(fs.readFileSync(path.join(dest,'status.json'),'utf8'));
  assert.equal(row.id,id);
  assert.equal(row.state,'done');
  assert.equal(row.rlink.operation,'motion_compose');
  for (const item of row.rlink.artifacts) {
    const name=path.posix.basename(item.path);
    assert.match(name,/^[a-zA-Z0-9_-]+\.(?:npz|json|blend|fbx|py|ue\.json)$/);
    assert.equal(item.path,'jobs/'+id+'/'+name);
    copy(name);
    assert.equal(digest(path.join(dest,name)),item.sha256);
  }
  return id;
}

function prepare(root, python, godot, source, jobs) {
  const [data, home, cwd, registry, stage] = ['data','home','project','registry','kimodo'].map(x=>path.join(root,x));
  const components = path.join(registry,'components'), studio = path.join(stage,'studio');
  const inbox = path.join(studio,'inbox'), output = path.join(cwd,'RuyiMotion');
  for (const dir of [data,home,cwd,components,inbox]) fs.mkdirSync(dir,{recursive:true});
  for (const key of Object.keys(process.env)) {
    if (/KEY|TOKEN|AUTH|SECRET|PASSWORD|CREDENTIAL|^PYTHON(?:HOME|PATH)$/i.test(key)) delete process.env[key];
  }
  Object.assign(process.env,releaseEnvironment(home,data),{
    RUYI_HYPERLINK:'1', RUYI_TOOLBOX_HOME:registry, RUYI_TOOLBOX_COMPONENTS_DIR:components,
    OMP_NUM_THREADS:'2', MKL_NUM_THREADS:'2', HF_HUB_OFFLINE:'1', TRANSFORMERS_OFFLINE:'1'
  });
  if (process.platform==='win32') process.env.PATH = path.join(process.env.SystemRoot,'System32');
  for (const file of fs.readdirSync(source,{withFileTypes:true})) {
    if (file.isFile() && /^(?:[^/\\]+\.(?:py|gd)|models\.json)$/.test(file.name))
      fs.copyFileSync(path.join(source,file.name),path.join(stage,file.name));
  }
  const flags = ['-I','-B','-X','utf8'];
  const run = (exe, args) => execFileSync(exe,args,{cwd:stage,windowsHide:true,timeout:120000,stdio:['ignore','pipe','pipe']});
  const marker = path.join(cwd,'project.godot');
  fs.writeFileSync(marker,'config_version=5\n[application]\nconfig/name="Ruyi Playback Test"\n',{flag:'wx'});
  run(godot,['--headless','--path',cwd,'--script',path.join(stage,'test_motion_editor_character.gd')]);
  const character = path.join(cwd,'Walker.tscn'), original = digest(character);
  run(python,[...flags,'motion_editor.py','grant','hero','godot',marker,'--editor',godot,
    '--character','res://Walker.tscn','--trust-and-write']);
  if (!jobs.length) run(python,[...flags,'-c',[
    'import numpy as np',
    'from scipy.spatial.transform import Rotation',
    'for name, length, distance in [("start", 31, .4), ("stride", 46, 1.15)]:',
    '    t = np.linspace(0., 1., length)',
    '    q = np.tile(np.eye(3), (length, 30, 1, 1))',
    '    q[:, 0] = Rotation.from_euler("y", .35 * t[:, None]).as_matrix()',
    '    q[:, 11] = Rotation.from_euler("z", .4 * np.sin(t[:, None] * np.pi)).as_matrix()',
    '    p = np.column_stack((.05 * t, 1. + .04 * np.sin(np.pi * t), distance * t))',
    '    np.savez("studio/inbox/" + name + ".npz", local_rot_mats=q, root_positions=p)'
  ].join('\n')]);
  write(path.join(components,'kimodo.json'),{schema:1,id:'kimodo',kind:'mcp',version:'2.0.0',
    run:{cwd:stage,command:python,args:[...flags,path.join(stage,'plugin.py'),'serve']}});
  write(path.join(data,'config.json'),{
    privacyModeV1:'off', desktopMcp:{enabled:false,autodetect:false}, externalMcpServers:[],
    stewardEnabledV1:false, schedulerEnabledV1:false, autoImportMcpServers:false, defaultWorkspace:cwd,
    toolbox:{autoDiscover:true,disabled:[]}, bridgedToolTiers:{motion_editor_import:'read',motion_editor_playback:'read'}
  });
  return {cwd, studio, output, character, original, ids:jobs.map(job=>stageDelivery(studio,job))};
}

async function exercise(app,fixture) {
  const {cwd,studio,output,character,original,ids} = fixture;
  const ctx = {workingDir:cwd, session:{id:'rlink-playback-test',cwd,mcpServers:['toolbox-kimodo']},
    config:await app.readConfig()};
  const mcp = (name,args,tier='exec') => app.invokeAdaptiveMcpTool(tier,'toolbox_kimodo__'+name,args,ctx);
  const lookup = (action,run) => app.toolCall('hyperlink',{action,run},ctx);
  const inspect = async asset => checked(await mcp('motion_editor_inspect',{project:'hero',...(asset?{asset}:{})}));
  const fileStamp = file => [digest(file),fs.statSync(file,{bigint:true}).mtimeNs];
  async function perform(name,args) {
    const submission = {...args,idempotencyKey:token()};
    const accepted = checked(await mcp(name,{...submission,rlinkWait:0}));
    assert.match(accepted.id,/^[a-f0-9]{32}$/);
    const done = checked(await mcp('kimodo_status',{id:accepted.id,rlinkWait:300}));
    assert.equal(done.state,'done',JSON.stringify(done).slice(0,390));
    const row = checked(await lookup('inspect',done.rlink.run)).receipt;
    assert.equal(row.operation,name);
    assert.equal(row.jobId,done.id);
    assert.equal(row.state,'done');
    if (name==='motion_compose') {
      // Inbox filenames are private. Workbench keeps the input digests only.
      assert.deepEqual(row.sources,Object.values(args.expectedSources));
      assert(!JSON.stringify(row).includes('inbox/'));
    } else assert.deepEqual(row.sourceHashes,args.expectedSources);
    assert(!JSON.stringify(row).includes(path.basename(path.dirname(cwd))));
    for (const item of row.artifacts) assert.equal(item.sha256,digest(path.join(studio,item.path)));
    const file = row.editor && path.join(output,row.editor.asset+'.tscn');
    const stamp = file && fileStamp(file);
    if (file) {
      assert.equal(stamp[0],row.editor.sha256);
      assert.equal(row.editor.reloaded,true);
      assert(row.checks.some(c=>c.name==='editor_asset_reload' && c.status==='passed'));
    }
    const same = checked(await mcp(name,{...submission,rlinkWait:300}));
    assert.equal(same.id,done.id);
    assert.equal(same.rlink.run,row.run);
    if (stamp) assert.deepEqual(fileStamp(file),stamp);
    console.log('PASS',name,row.delivery,done.id);
    return row;
  }
  const initial = await inspect();
  assert.equal(initial.count,0);
  assert.deepEqual(initial.collections,[]);
  assert.equal(initial.targetRig.mapped,21);
  const masters = [], imports = [];
  for (const [index,name] of ['start','stride'].entries()) {
    const source = 'inbox/'+name+'.npz';
    const compose = ids.length ? checked(await mcp('kimodo_status',{id:ids[index]})).rlink :
      await perform('motion_compose',{clips:[{source}],unreal:false,blender:true,
      expectedSources:{[source]:digest(path.join(studio,source))}});
    masters.push(compose);
    const master = compose.artifacts.find(a=>a.role==='master');
    const download=await app.RuyiHyperLink.master({ref:master.ref,sha256:master.sha256},ctx,ctx.config);
    assert(download?.bytes.equals(fs.readFileSync(path.join(studio,master.path))));
    console.log('PASS verified master download',compose.jobId,master.frames,master.sha256);
    const args = {project:'hero',source:master.path,expectedRevision:(await inspect()).revision,
      expectedSources:{[master.path]:master.sha256}};
    for (const tier of ['read','edit'])
      assert.equal((await mcp('motion_editor_import',args,tier)).code,'tier-mismatch');
    const row = await perform('motion_editor_import',args);
    assert.equal(row.delivery,'editor_asset_reloaded');
    assert.equal(row.editor.frames,master.frames);
    assert.equal(row.editor.targetRig.profile,initial.targetRig.profile);
    assert(row.editor.targetRig.maxPositionErrorMetres<=.002 && row.editor.targetRig.maxRotationErrorDegrees<=.25);
    assert.equal((await inspect(row.editor.asset)).verifiedAsset.sha256,row.editor.sha256);
    imports.push(row);
  }
  const prior = await inspect();
  assert.equal(prior.count,2);
  const names = ['Start','Stride','Return'], sequence = [imports[0],imports[1],imports[0]];
  const actions = sequence.map((item,i)=>({name:names[i],asset:item.editor.asset,source:item.artifacts[0].path}));
  const pins = Object.fromEntries(imports.map(item=>[item.artifacts[0].path,item.artifacts[0].sha256]));
  const spec = {project:'hero',actions,expectedSources:pins,blendFrames:6,expectedRevision:prior.revision};
  for (const tier of ['read','edit'])
    assert.equal((await mcp('motion_editor_playback',spec,tier)).code,'tier-mismatch');
  for (const invalid of [{expectedRevision:'f'.repeat(64)}, {expectedSources:{...pins,[actions[0].source]:'0'.repeat(64)}},
    {actions:[actions[1],actions[0],actions[1]]}, {actions:[{...actions[0],asset:actions[1].asset},...actions.slice(1)]}])
    assert.equal((await mcp('motion_editor_playback',{...spec,...invalid,idempotencyKey:token()})).ok,false);
  assert.equal((await inspect()).revision,prior.revision);
  const set = await perform('motion_editor_playback',spec);
  assert.equal(set.delivery,'editor_playback_verified');
  assert.equal(set.editor.profile,initial.targetRig.profile);
  assert.equal(set.editor.skinnedMeshes,1);
  const [a,b]=imports.map(item=>item.editor.frames);
  if (!ids.length) assert.deepEqual([a,b],[31,46]);
  assert.equal(set.editor.framesChecked,2*a+b-12);
  assert.equal(set.editor.transitions,2);
  assert.deepEqual(set.editor.names,names);
  assert.deepEqual(set.editor.sourceAssets,sequence.map(({editor})=>({asset:editor.asset,sha256:editor.sha256})));
  assert.deepEqual(set.editor.seams.map(s=>[s.name,s.startFrame,s.endFrame]),[['Stride',a-6,a],['Return',a+b-12,a+b-6]]);
  const after = await inspect(set.editor.asset);
  assert.equal(after.verifiedCollection.sha256,set.editor.sha256);
  assert.deepEqual(after.collections,[set.editor.asset]);
  assert.equal(after.revision,set.editor.revision);
  assert.equal(after.count,2);
  const graph = checked(await lookup('graph',set.run));
  assert.equal(graph.focus,set.run);
  assert.deepEqual(new Set(graph.upstream),new Set([...masters,...imports].map(row=>row.run)));
  for (const [i,item] of imports.entries()) {
    for (const [source,target] of [[masters[i],item],[item,set]])
      assert(graph.edges.some(edge=>edge.kind==='input' && edge.from===source.run && edge.to===target.run));
  }
  const status = checked(await mcp('kimodo_status',{id:set.jobId}));
  assert.equal(status.state,'done');
  assert.equal(status.rlink.run,set.run);
  const file = path.join(output,set.editor.asset+'.tscn'), before = fileStamp(file);
  assert.equal((await inspect()).revision,after.revision);
  // A new request with the current revision must independently reload the same
  // owned library, even when a client no longer has its previous request key.
  const repeated = await perform('motion_editor_playback',{...spec,expectedRevision:after.revision});
  assert.notEqual(repeated.jobId,set.jobId);
  assert.deepEqual(repeated.editor,set.editor);
  assert.equal((await inspect()).revision,after.revision);
  assert.equal(digest(character),original);
  assert.deepEqual(fileStamp(file),before);
  assert.equal(fs.readdirSync(output).filter(n=>/^Ruyi(?:Set)?_.*\.tscn$/.test(n)).length,3);
  ctx.session.mcpServers = [];
  assert.equal((await lookup('inspect',set.run)).ok,false);
  assert.equal((await lookup('graph',set.run)).ok,false);
  ctx.session.mcpServers = ['toolbox-kimodo'];
  console.log('PASS native Godot playback,',set.editor.framesChecked,'frames, 2 transitions, 4 input edges, replay without duplicate writes');
  if (ids.length) console.log('TARGETS',JSON.stringify(imports.map(item=>item.editor.targetRig)));
  // Deliberately alter just the disposable library. A valid historical receipt
  // must not cause a modified file to be accepted as a fresh verification.
  fs.appendFileSync(file,'\n; changed in the integration fixture\n');
  for (const row of [set,repeated]) {
    const invalid = await mcp('kimodo_status',{id:row.jobId});
    assert.equal(invalid.ok,false);
    assert.equal(invalid.state,'invalid');
    assert.equal(checked(await lookup('inspect',row.run)).receipt.state,'invalid');
  }
  assert.equal((await mcp('motion_editor_inspect',{project:'hero',asset:set.editor.asset})).ok,false);
  assert.equal(digest(character),original);
  console.log('PASS modified native file invalidates both playback receipts');
}

async function worker([root,python,godot,source,...jobs]) {
  assert.equal(path.dirname(root),fs.realpathSync.native(os.tmpdir()));
  assert(path.basename(root).startsWith('rlink-playback-') && fs.readdirSync(root).length===0);
  const fixture = prepare(root,python,godot,source,jobs);
  const app = loadServerInternals(['readConfig','invokeAdaptiveMcpTool','toolCall','killAllMcpClients','RuyiHyperLink']);
  try { await exercise(app,fixture); }
  finally { app.killAllMcpClients(); }
}

async function main() {
  const args = process.argv.slice(2);
  assert([3,5].includes(args.length),'Provide the Motion runtime Python, Godot 4 binary, kimodo source and optionally two compose job directories');
  const [python,godot,source,...jobs] = args.map(p=>fs.realpathSync.native(path.resolve(p)));
  assert(fs.statSync(python).isFile() && fs.statSync(godot).isFile());
  assert(fs.statSync(path.join(source,'test_motion_editor_character.gd')).isFile());
  const parent = fs.realpathSync.native(os.tmpdir()), root = fs.mkdtempSync(path.join(parent,'rlink-playback-'));
  try {
    // Keep the test home confined to a child process. On Windows the shell
    // may recreate AppData cache folders during process teardown.
    await new Promise((resolve,reject)=>{
      const child = fork(__filename,[],{windowsHide:true});
      child.once('error',reject);
      child.once('close',(code,signal)=>code===0 ? resolve() : reject(new Error('Playback worker failed: '+(signal||code))));
      child.send([root,python,godot,source,...jobs]);
    });
  } finally {
    if (path.dirname(root)===parent && path.basename(root).startsWith('rlink-playback-') &&
        fs.realpathSync.native(root)===root)
      await fs.promises.rm(root,{recursive:true,force:true,maxRetries:12,retryDelay:200});
  }
}

function failed(error) { console.error(error); process.exitCode=1; }
if (process.send && process.argv.length===2) {
  process.once('message',args=>{
    process.disconnect();
    worker(args).catch(failed);
  });
} else main().then(()=>console.log('RUYI HYPERLINK PLAYBACK E2E: ALL PASS')).catch(failed);
