'use strict';
require('../lib/self-isolate-home');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { loadServerInternals } = require('../lib/server-internals');
const { releaseEnvironment } = require('../lib/release-checks');

const temp = path.resolve(os.tmpdir()), root = fs.mkdtempSync(path.join(temp,'ruyi-cli-attempt-'));
const cwd = path.join(root,'worktree'), data = path.join(root,'data'), fake = path.join(root,'cli.cjs');
const count = path.join(root,'calls.txt');
fs.mkdirSync(cwd); fs.mkdirSync(data);
Object.assign(process.env,releaseEnvironment(path.join(root,'home'),data),{WCW_FAKE_CLAUDE:fake});
const config = {defaultWorkspace:cwd,privacyModeV1:'off',permissionMode:'default',desktopMcp:{enabled:false,autodetect:false},
  toolbox:{autoDiscover:false},autoImportMcpServers:false,externalMcpServers:[],includeWorkbenchMcp:false};
fs.writeFileSync(path.join(data,'config.json'),JSON.stringify(config));
// A real child. No provider, network or installed CLI. The first retry fixture
// exits without a result or tool call, so the normal transient retry path runs.
fs.writeFileSync(fake,[
  "const fs=require('node:fs'), file=require('node:path').join(__dirname,'calls.txt');",
  "process.stdin.once('data', data => {",
  "  const first=!fs.existsSync(file); fs.appendFileSync(file,'x');",
  "  if(first && String(data).includes('transient')) return process.stderr.write('HTTP 503 service unavailable',()=>process.exit(1));",
  "  process.stdout.write(JSON.stringify({type:'assistant',message:{content:[{type:'tool_use',id:'probe',name:'Read',input:{}}]}})+'\\n');",
  "  process.stdout.write(JSON.stringify({type:'result',subtype:'success',is_error:false,result:'ok'})+'\\n',()=>process.exit(0));",
  "});"
].join('\n'));
const I = loadServerInternals(['runSubAgent','resourceLeases','resourceWaiters','resourceBlockers','normalizeAgentResources',
  'acquireResourceLease','releaseResourceLease','createWorkflowResourcePool','flushWorkbenchLogs'], { withEval:true });
const specs = (...names) => I.normalizeAgentResources(names,cwd);
const blockers = name => I.resourceBlockers('peer',specs(name)).length;
const owned = () => [...I.resourceLeases.values()].filter(r=>r.group==='crew:a').flatMap(r=>r.resources);
const run = opts => I.runSubAgent({engine:'claude',parentSession:{id:'session',cwd},config,agentKey:'a',subagentId:'sub_a',
  resourceGroup:'crew:a',task:'say ok',toolTier:'read',maxIters:2,ctrl:new AbortController(),onEvent:()=>{},...opts});
after(async()=>{
  await I.flushWorkbenchLogs();
  if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-cli-attempt-')) {
    fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
});

test('each spawn protects the real cwd; retry backoff keeps only the declared file',async()=>{
  const observations = [];
  let peer;
  try {
    const result = await run({task:'transient',resources:['file:declared'],toolTier:'edit',onEvent(event) {
      if (event.type==='subagent' && event.state==='start') observations.push(['prepare',blockers('file:other')]);
      if (event.type==='agent_resource' && event.state==='acquired') observations.push(['spawn',
        owned().find(r=>r.type==='workspace')?.mode,!!blockers('read:file:other')]);
      if (event.type==='subagent' && event.state==='retry') {
        observations.push(['backoff',!!blockers('file:declared'),!!blockers('file:other')]);
        peer = I.acquireResourceLease('peer',specs('file:other'));
      }
      if (event.type==='agent_resource' && event.state==='waiting') {
        observations.push(['retry waits',fs.readFileSync(count,'utf8')]);
        peer.then(token=>I.releaseResourceLease(token));
      }
    }});
    assert.equal(result.ok,true,JSON.stringify(result));
    assert.deepEqual(observations,[['prepare',0],['spawn','write',true],['backoff',true,false],
      ['retry waits','x'],['spawn','write',true]]);
    assert.equal(fs.readFileSync(count,'utf8'),'xx');
  } finally { if (peer) I.releaseResourceLease(await peer); }
  assert.equal(I.resourceLeases.size,0);
  assert.equal(I.resourceWaiters.length,0);
});

test('only the final capped read permission shares the cwd; auto and bypass remain exclusive',async()=>{
  for (const [mode,expected] of [['default','read'],['auto','write'],['bypass','write']]) {
    const seen = [];
    const result = await run({permModeOverride:mode,onEvent(event) {
      if (event.type==='tool_use') seen.push([
        owned().find(r=>r.type==='workspace')?.mode,!!blockers('read:file:sibling'),!!blockers('file:sibling')]);
    }});
    assert.equal(result.ok,true,JSON.stringify(result));
    assert.deepEqual(seen,[[expected,expected==='write',true]],mode);
    assert.equal(I.resourceLeases.size,0);
  }
});

test('a direct desktop helper waits for the desktop before starting and can be stopped there', async () => {
  const file = path.join(root, 'desktop.json'), ctrl = new AbortController();
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { 'ai-computer-control': {} } }));
  const holder = await I.acquireResourceLease('other', specs('desktop'));
  const replace = I.__eval('fn => { const was = generateAgentNodeMcpConfig; generateAgentNodeMcpConfig = fn; return was; }');
  const original = replace(async () => file);
  let waited = false;
  try {
    const pending = run({ ctrl, toolTier:'exec', permModeOverride:'bypass', onEvent(event) {
      if (event.type === 'agent_resource' && event.state === 'waiting') {
        waited = true;
        setImmediate(() => ctrl.abort());
      }
    } });
    await assert.rejects(pending, { name:'AbortError' });
    assert.ok(waited);
    assert.equal(owned().length, 0);
    assert.equal(I.resourceWaiters.length, 0);
  } finally { replace(original); I.releaseResourceLease(holder); }
});

test('a blocked spawn parks atomically and stop cancels before any child can start',async()=>{
  const ctrl = new AbortController(), pool = I.createWorkflowResourcePool(1), slot = pool.admit();
  const holder = await I.acquireResourceLease('other',specs('file:contested'));
  const before = fs.existsSync(count) ? fs.readFileSync(count,'utf8') : '';
  const events = [];
  let parked, partial;
  try {
    const pending = run({ctrl,resourceSlot:slot,resources:['file:declared'],onEvent(event) {
      if (event.type!=='agent_resource') return;
      events.push(event.state);
      if (event.state==='waiting') setImmediate(()=>{
        parked = pool.parked(); partial = owned().length; ctrl.abort();
      });
    }});
    await assert.rejects(pending,{name:'AbortError'});
    assert.deepEqual(events,['waiting','released']);
    assert.equal(parked,1);
    assert.equal(partial,0);
    assert.equal(I.resourceWaiters.length,0);
    assert.equal(fs.existsSync(count) ? fs.readFileSync(count,'utf8') : '',before);
  } finally { slot.finish(); I.releaseResourceLease(holder); }
  assert.equal(pool.available(),1);
  assert.equal(I.resourceLeases.size,0);
});
