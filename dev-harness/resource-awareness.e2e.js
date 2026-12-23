'use strict';
require('./lib/self-isolate-home.js'); // 121 换机器：直跑时家目录自隔离——服务启动会从真机 ~/.claude.json 导入 MCP 并把 externalMcpServers 同步回真机 CLI 配置，两个方向都要断（见 lib 头注）

const path = require('path');
const {
  normalizeAgentResource,
  normalizeAgentResources,
  remapAgentResources,
  agentResourcesConflict,
  inferToolResources,
  acquireResourceLease,
  releaseResourceLease,
  resourceBlockers,
} = require('../ruyi-workbench/app/server.js');

let failures = 0;
function ok(condition, label) {
  if (condition) console.log('PASS ' + label);
  else { failures += 1; console.error('FAIL ' + label); }
}

(async () => {
  const cwd = path.resolve(__dirname, 'resource-fixture');
  const file = normalizeAgentResource('file:' + path.join(cwd, 'src', 'a.js'), cwd);
  const sameOffice = normalizeAgentResource('office:' + path.join(cwd, 'src', 'a.js'), cwd);
  const workspace = normalizeAgentResource('workspace:' + cwd, cwd);
  const other = normalizeAgentResource('file:' + path.join(cwd, 'other', 'b.js'), cwd);
  const readA = normalizeAgentResource('read:file:' + path.join(cwd, 'src', 'a.js'), cwd);
  const readB = normalizeAgentResource('read:office:' + path.join(cwd, 'src', 'a.js'), cwd);

  ok(agentResourcesConflict(file, sameOffice), 'file and Office aliases for the same path conflict');
  ok(agentResourcesConflict(workspace, file), 'workspace lease conflicts with descendant file');
  ok(agentResourcesConflict(workspace, other), 'workspace lease covers every descendant path');
  ok(!agentResourcesConflict(readA, readB), 'two shared readers may overlap');
  ok(agentResourcesConflict(file, readA), 'writer conflicts with shared reader');
  const remapped = remapAgentResources(['workspace:' + cwd, 'file:' + path.join(cwd, 'src', 'a.js'), 'desktop'], cwd, path.join(cwd, 'isolated'));
  ok(remapped[0].includes(path.join(cwd, 'isolated')) && remapped[1].includes(path.join(cwd, 'isolated', 'src', 'a.js')) && remapped[2] === 'desktop', 'worktree isolation remaps filesystem resources but preserves global resources');
  ok(!agentResourcesConflict(
    normalizeAgentResource('browser:profile-a', cwd),
    normalizeAgentResource('browser:profile-b', cwd)
  ), 'different browser profiles may overlap');
  ok(agentResourcesConflict(
    normalizeAgentResource('browser:profile-a', cwd),
    normalizeAgentResource('browser:PROFILE-A', cwd)
  ), 'same browser profile is exclusive and case-normalized');

  const desktop = inferToolResources('acc__hotkey', { keys: 'ctrl+l' }, { toolName: 'hotkey' }, cwd, 'exec');
  ok(desktop.some(r => r.type === 'desktop'), 'desktop hotkey is automatically recognized');
  const moved = inferToolResources('file_move', { source: path.join(cwd, 'a'), destination: path.join(cwd, 'b') }, null, cwd, 'edit');
  ok(moved.filter(r => r.type === 'file' && r.mode === 'write').length === 2, 'file move locks source and destination');
  const copied = inferToolResources('file_copy', {items:[{from:'a',to:'b'},{from:'b',to:'c'}]}, null, cwd, 'edit');
  ok(copied.some(r => r.target === path.join(cwd,'a') && r.mode === 'read') &&
    copied.filter(r => r.mode === 'write').map(r => r.target).sort().join('|') === [path.join(cwd,'b'),path.join(cwd,'c')].sort().join('|'),
    'batch copy leases each actual destination and shares source reads');
  const deleted = inferToolResources('file_delete', {paths:['src'],recursive:true}, null, cwd, 'edit');
  ok(deleted.some(r => agentResourcesConflict(r,file)) && !deleted.some(r => agentResourcesConflict(r,other)),
    'recursive deletion covers the specified subtree and permits unrelated sibling file work');
  const shell = inferToolResources('shell_start', { cwd }, null, cwd, 'exec');
  ok(shell.some(r => r.type === 'workspace' && r.mode === 'write'), 'shell execution locks its workspace');

  const write = name => inferToolResources('file_write', {path:name}, null, cwd, 'edit');
  const read = name => inferToolResources('file_read', {path:name}, null, cwd, 'read');
  const clashes = (a,b) => a.some(x=>b.some(y=>agentResourcesConflict(x,y)));
  const proxyWrite = inferToolResources('tool_invoke_edit', {name:'file_edit',arguments:{path:'a'}}, null, cwd, 'edit');
  ok(clashes(proxyWrite, read('a')) && !clashes(proxyWrite, write('b')), 'proxy calls acquire the concrete file lease');
  for (const name of ['powershell_run','script_run','shell_send']) {
    ok(clashes(inferToolResources(name, {}, null, cwd, 'exec'), write('a')), name+' reserves the workspace');
  }
  const archive = inferToolResources('archive_unzip', {src:'in.zip',destDir:'out'}, null,cwd,'edit');
  ok(clashes(archive, write('out/file')) && !clashes(archive, write('other/file')), 'archive output protects descendants only');
  const owners = await Promise.all(Array.from({length:32}, (_,n)=>acquireResourceLease('writer-'+n,write('f'+n))));
  const ctrl = new AbortController();
  const waiting = acquireResourceLease('another-writer', write('f1'),ctrl.signal).then(()=>false, e=>e.name==='AbortError');
  const independent = await acquireResourceLease('elsewhere',read('another'));
  ctrl.abort();
  ok(await waiting && !!independent, '32 independent writers progress while a same-file waiter can cancel');
  owners.forEach(releaseResourceLease);
  releaseResourceLease(independent);
  // A colleague that reserved one document for its whole task does not close the folder to everybody who looks into it.
  const list = inferToolResources('file_list', { root: cwd }, null, cwd, 'read'), shellRun = inferToolResources('powershell_run', {}, null, cwd, 'exec');
  // Nor to its commands: what they changed is looked up afterwards (12 toolCall). Nobody looks up what a commit took along.
  const commit = inferToolResources('git_commit', {}, null, cwd, 'exec');
  const task = await acquireResourceLease('crew:one', write('mine.txt'), undefined, undefined, undefined, undefined, { lifetime: true });
  ok(!resourceBlockers('crew:two', list).length && !resourceBlockers('crew:two', shellRun).length && resourceBlockers('crew:two', commit).length === 1 && resourceBlockers('crew:two', read('mine.txt')).length === 1,
    'a whole-task document lease lets others list the folder and run commands in it, not commit it or read that document');
  const look = await acquireResourceLease('crew:two', list, undefined, undefined, undefined, undefined, { yieldOnBusy: true });
  ok(!!look, 'listing the folder goes ahead at once'); releaseResourceLease(look);
  const writing = await acquireResourceLease('crew:one', write('mine.txt'));
  const refused = await acquireResourceLease('crew:two', list, undefined, undefined, undefined, undefined, { yieldOnBusy: true }).catch(error => error);
  ok(refused.code === 'resource_busy' && refused.brief === true, 'the write itself still keeps a listing out while it lasts');
  releaseResourceLease(writing); releaseResourceLease(task);
  const folder = await acquireResourceLease('crew:one', normalizeAgentResources(['workspace:' + cwd], cwd), undefined, undefined, undefined, undefined, { lifetime: true });
  const closed = await acquireResourceLease('crew:two', list, undefined, undefined, undefined, undefined, { yieldOnBusy: true }).catch(error => error);
  ok(closed.code === 'resource_busy' && closed.brief === false, 'a folder reserved as a whole for a task stays closed');
  releaseResourceLease(folder);
  const exclusive = normalizeAgentResources(['desktop'], cwd);
  const first = await acquireResourceLease('agent-a', exclusive);
  let secondAcquired = false;
  const secondPromise = acquireResourceLease('agent-b', exclusive).then(token => { secondAcquired = true; return token; });
  await new Promise(resolve => setTimeout(resolve, 40));
  ok(!secondAcquired && resourceBlockers('agent-b', exclusive).length === 1, 'conflicting agent waits while lease is held');
  releaseResourceLease(first);
  const second = await secondPromise;
  ok(secondAcquired, 'waiting agent resumes immediately after release');
  releaseResourceLease(second);

  const shared = normalizeAgentResources(['read:file:' + path.join(cwd, 'shared.txt')], cwd);
  const sr1 = await acquireResourceLease('reader-a', shared);
  const sr2 = await acquireResourceLease('reader-b', shared);
  ok(!!sr1 && !!sr2, 'shared readers acquire concurrently');
  releaseResourceLease(sr1); releaseResourceLease(sr2);

  const sharedPath = path.join(cwd, 'fair.txt');
  const fairRead = normalizeAgentResources(['read:file:' + sharedPath], cwd);
  const fairWrite = normalizeAgentResources(['file:' + sharedPath], cwd);
  const heldReader = await acquireResourceLease('fair-reader-1', fairRead);
  let writerToken = '', lateReaderToken = '';
  const queuedWriter = acquireResourceLease('fair-writer', fairWrite).then(token => { writerToken = token; return token; });
  const lateReader = acquireResourceLease('fair-reader-2', fairRead).then(token => { lateReaderToken = token; return token; });
  await new Promise(resolve => setTimeout(resolve, 30));
  ok(!writerToken && !lateReaderToken, 'late reader queues behind an already-waiting writer');
  releaseResourceLease(heldReader); await queuedWriter;
  await new Promise(resolve => setTimeout(resolve, 20));
  ok(!!writerToken && !lateReaderToken, 'writer receives the lease before the late reader');
  releaseResourceLease(writerToken); await lateReader; releaseResourceLease(lateReaderToken);

  for (const reason of ['abort', 'timeout']) {
    const holder = await acquireResourceLease('cancel-reader', fairRead);
    const controller = new AbortController();
    const writerExit = acquireResourceLease('cancel-writer', fairWrite, controller.signal, null, reason === 'timeout' ? 30 : 0)
      .catch(error => error);
    const reader = acquireResourceLease('waiting-reader', fairRead, null, null, 250).catch(error => error);
    const keepAlive = setTimeout(() => {}, 300);
    if (reason === 'abort') controller.abort();
    try {
      const error = await writerExit;
      ok(reason === 'abort' ? error.name === 'AbortError' : error.code === 'RESOURCE_TIMEOUT', 'queued writer exits on ' + reason);
      const token = await reader;
      ok(typeof token === 'string' && token.length > 0, 'compatible reader advances after writer ' + reason + ' while the original reader still holds its lease');
      if (typeof token === 'string') releaseResourceLease(token);
    } finally {
      clearTimeout(keepAlive);
      releaseResourceLease(holder);
    }
  }

  const ownDeclared = await acquireResourceLease('same-agent', normalizeAgentResources(['workspace:' + cwd], cwd));
  const ownTool = await acquireResourceLease('same-agent', normalizeAgentResources(['file:' + path.join(cwd, 'nested.txt')], cwd));
  ok(!!ownTool, 'tool-level lock does not deadlock against its node declaration');
  releaseResourceLease(ownTool); releaseResourceLease(ownDeclared);

  if (failures) { console.error(`RESOURCE AWARENESS E2E: ${failures} FAIL`); process.exitCode = 1; }
  else console.log('RESOURCE AWARENESS E2E: ALL PASS');
})().catch(err => { console.error(err.stack || err); process.exitCode = 1; });
