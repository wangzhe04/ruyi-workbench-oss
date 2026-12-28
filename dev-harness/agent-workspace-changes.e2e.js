'use strict';
require('./lib/self-isolate-home.js');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { createRunner } = require('./lib/harness');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { requestJson } = require('./lib/lifetime-loopback-json.cjs');
const { releaseEnvironment } = require('./lib/release-checks');
const { killOwnTree } = require('./lib/kill-own-tree');
const { getFreePort } = require('./free-port');

const t = createRunner('AGENT SHARED WORKSPACE FILE CHANGES');
async function until(label, read, timeout = 20000) {
  const end = Date.now() + timeout;
  do { const value = await read(); if (value) return value; await delay(25); } while (Date.now() < end);
  throw Error(label + ' timed out');
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ruyi-agent-workspace-'));
  const data = path.join(dir,'data'), project = path.join(dir,'project');
  fs.mkdirSync(data); fs.mkdirSync(project);
  fs.writeFileSync(path.join(project,'shared.txt'), 'original');
  fs.writeFileSync(path.join(project,'shared-patch.txt'), 'left = pending\nright = pending\n');
  fs.writeFileSync(path.join(project,'overlap.txt'), 'value = pending\n');
  fs.writeFileSync(path.join(project,'remove.txt'), 'old');
  const entered = new Set(), patchEntered = new Map(), received = new Map(), reports = [], ordinary = new Set(), ordinaryIds = new Map();
  let changedByA = false, otherCommitted = false;
  let retryWithCurrentText = false;
  const shared = { ready: false, written: false, childConflict: false, parentConflict: false };
  const fake = await startFakeProvider({async handler(r) {
    // Auxiliary requests can quote the task. Only the actual chat turns may
    // enter a file barrier or simulate an external edit.
    if (!r.stream && !r.tools.length) return textFrames('ok');
    const task = r.messages.filter(m => m.role === 'user').map(m => typeof m.content === 'string' ? m.content : JSON.stringify(m.content)).join('\n');
    const notice = '同组节点的文件变更';
    const results = r.messages.filter(m => m.role === 'tool').map(m => ({ ...m,
      content: m.content.split(/\n\n(?:同组节点的文件变更|同会话代理的文件变更|Files that other conversations)/)[0] }));
    const allText = r.messages.map(m => m.content).join('\n');
    // A parent follow-up can contain both children’s task names in a notice.
    const across = task.match(/ACROSS-RUNS-(WRITER|PEER|PARENT)/)?.[1];
    if (across === 'WRITER') {
      if (!results.length) {
        await until('second run starts', () => shared.ready);
        return toolCallFrames('file_write',{path:'across.txt',content:'first run'},'write_across');
      }
      shared.written = JSON.parse(results.at(-1).content).ok;
      return textFrames('done');
    }
    if (across === 'PEER') {
      shared.ready = true;
      if (!results.length) {
        await until('first run wrote', () => shared.written);
        return toolCallFrames('file_write',{path:'across.txt',content:'stale peer'},'write_peer');
      }
      shared.childConflict = JSON.parse(results.at(-1).content).code === 'workspace_file_changed' && allText.includes(notice) && allText.includes('across.txt');
      return textFrames('done');
    }
    if (across === 'PARENT') {
      if (results.length < 2) {
        const tag = results.length ? 'PEER' : 'WRITER';
        return toolCallFrames('orchestrate_agents',{background:true,nodes:[{id:'same',task:'ACROSS-RUNS-'+tag,toolTier:'edit'}]},'start_'+tag);
      }
      if (results.length === 2) {
        await until('simultaneous child write', () => shared.written);
        // Let the peer finish its stale write before testing the parent.
        // Two concurrent model calls for this path can otherwise hit the
        // short resource_busy lease before the persistent version check.
        await until('peer version check', () => shared.childConflict);
        return toolCallFrames('file_write',{path:'across.txt',content:'stale parent'},'write_parent');
      }
      shared.parentConflict = JSON.parse(results.at(-1).content).code === 'workspace_file_changed' && allText.includes('同会话代理的文件变更') && allText.includes('across.txt');
      return textFrames('done');
    }
    const thread = ['THREAD-ONE','THREAD-TWO','THREAD-ALONE','UNDO-FIRST','UNDO-SECOND','UNDO-LEGACY','UNDO-CHAIN'].find(tag => task.includes(tag));
    if (thread?.startsWith('UNDO-')) {
      const count = r.messages.filter(m=>m.role==='tool').length;
      if (thread==='UNDO-LEGACY') return count ? textFrames('done') : toolCallFrames('file_write',{path:'legacy.js',content:'legacy'},'legacy');
      if (thread==='UNDO-CHAIN') return count >= 2 ? textFrames('done') :
        toolCallFrames('file_write',{path:'chain.js',content:'revision-'+count},'rev'+count);
      if (!count) return toolCallFrames('file_write',{path:'guarded.js',content:thread},'primary');
      if (thread==='UNDO-FIRST' && count===1) return toolCallFrames('file_write',{path:'untouched.js',content:'undo this'},'secondary');
      return textFrames('done');
    }
    if (thread === 'THREAD-ALONE') {
      fs.writeFileSync(path.join(project,'solo-control.js'),'// single-thread external edit\n');
      return textFrames('done');
    }
    if (thread) {
      ordinary.add(thread);
      await until('two independent session owners in the same working directory', () => ordinary.size === 2);
      if (thread === 'THREAD-TWO') {
        if (!r.messages.some(m => m.role === 'tool')) return toolCallFrames('file_write',{path:'peer-change.js',content:'// second thread\n'},'thread_write');
        otherCommitted = true;
      } else await until('other ordinary session wrote its file', () => otherCommitted);
      return textFrames('done');
    }
    const node = ['TIER-DONE','TIER-NOTHING','LEFT-NODE','RIGHT-NODE','PATCH-LEFT','PATCH-RIGHT','OVERLAP-LEFT','OVERLAP-RIGHT','SEPARATE-RUN','PRIVATE-WRITER','PRIVATE-READER','DELETE-WRITER','DELETE-READER','DENIED-LEFT','DENIED-RIGHT'].find(n => task.includes(n));
    if (!node) return textFrames('ok');
    const replies = results;
    const updates = r.messages.filter(m => ['user','tool'].includes(m.role) && String(m.content).includes(notice));
    const notices = updates.map(m => {
      const offset = m.content.indexOf(notice);
      assert.ok(m.role === 'tool' || m.content.slice(0,offset).includes(node),'peer path notice follows a result or the assigned task');
      return m.content.slice(offset);
    });
    assert.ok(notices.join('').split('shared.txt').length <= 2, 'only one copy per request');
    received.set(node, [...(received.get(node) || []), ...notices]);
    if (node === 'SEPARATE-RUN' || node === 'PRIVATE-READER') return textFrames('done');
    const call = (tool, args) => toolCallFrames(tool,args,node + '-' + replies.length);
    if (node.startsWith('TIER-')) {
      if (!replies.length) return call('powershell_run', { command: 'Get-Date' });
      if (replies.length === 1) reports.push({ node, result: JSON.parse(replies[0].content) });
      if (replies.length === 1 && node === 'TIER-DONE') return call('file_write', { path: 'tier-done.txt', content: 'delivered' });
      return textFrames('Done. The shell was refused.');
    }
    if (node.startsWith('DENIED-')) {
      const file = node.toLowerCase() + '.txt';
      const args = { path: file, content: 'should not be written' };
      if (!replies.length) return node === 'DENIED-RIGHT'
        ? call('tool_invoke_edit', { name: 'file_write', arguments: args }) : call('file_write', args);
      if (replies.length === 1) return call('file_read', { path: 'overlap.txt' });
      reports.push({ node, result: JSON.parse(replies[0].content) });
      return textFrames('Done.'); // A later read and a normal finish cannot turn a refused write into success.
    }
    if (node.startsWith('PATCH-') || node.startsWith('OVERLAP-')) {
      const overlap = node.startsWith('OVERLAP-');
      const file = overlap ? 'overlap.txt' : 'shared-patch.txt';
      if (!replies.length) return call('file_read',{path:file});
      if (replies.length === 1) {
        const current = JSON.parse(replies[0].content).content;
        const side = node.endsWith('-LEFT') ? 'left' : 'right';
        if (overlap && /^value = (left|right)\n$/.test(current)) {
          return call('file_edit', { path: file, oldText: retryWithCurrentText ? current.trimEnd() : 'value = pending', newText: 'value = ' + side });
        }
        assert.match(current, overlap ? /^value = pending/ : /left = pending\s+right = pending/);
        if (!patchEntered.has(file)) patchEntered.set(file, new Set());
        const readers = patchEntered.get(file);
        readers.add(node);
        await until('both nodes read the same initial revision', () => readers.size === 2);
        // Preserve the same stale input in both calls, but wait for the first
        // edit's actual result so a short resource_busy lease cannot mask the
        // disjoint-text merge or the overlapping-text conflict.
        if (side === 'right') {
          const first = overlap ? 'OVERLAP-LEFT' : 'PATCH-LEFT';
          await until('first edit committed to ' + file, () => reports.some(r => r.node === first && r.result.ok));
        }
        const oldText = (overlap ? 'value' : side) + ' = pending';
        const newText = overlap ? 'value = ' + side : side + ' = done';
        return call('file_edit',{path:file,oldText,newText});
      }
      reports.push({node,result:JSON.parse(replies.at(-1).content)});
      return textFrames('done');
    }
    if (node === 'DELETE-WRITER') return replies.length ? textFrames('done') : call('file_delete',{path:'remove.txt'});
    if (node === 'DELETE-READER') {
      if (replies.length) reports.push({node,count:replies.length,result:JSON.parse(replies.at(-1).content)});
      if (replies.length === 1) return call('file_read',{path:'remove.txt'});
      if (replies.length < 3) return call('file_write',{path:'remove.txt',content:'currently intended replacement'});
      return textFrames('done');
    }
    if (node === 'PRIVATE-WRITER') return replies.length ? textFrames('done') : call('file_write',{path:'sensitiveworkleaf.txt',content:'synthetic'});
    if (!replies.length) {
      entered.add(node);
      await until('both nodes active with independent file leases', () => entered.size === 2);
      return call('file_write',{path:node === 'LEFT-NODE' ? 'left.txt' : 'right.txt',content:'private-file-content-marker'});
    }
    const result = JSON.parse(replies.at(-1).content);
    reports.push({node, count:replies.length, result});
    if (node === 'LEFT-NODE') {
      if (replies.length === 1) return call('file_write',{path:'shared.txt', content:'left edit'});
      changedByA = result.ok === true;
      return textFrames('done');
    }
    if (replies.length === 1) {
      await until('left write observed through the real tool result', () => changedByA);
      return call('file_write',{path:'shared.txt',content:'stale overwrite'});
    }
    if (replies.length === 2) return call('file_read',{path:'shared.txt'});
    if (replies.length === 3) return call('tool_invoke_edit', {
      name: 'file_edit', arguments: { path: 'shared.txt', oldText: result.content, newText: result.content + ' plus right edit' },
    });
    return textFrames('done');
  }});
  let child;
  try {
    fs.writeFileSync(path.join(data,'config.json'),JSON.stringify({configSchema:14,permissionMode:'bypass',
      toolLoadingMode:'full',defaultWorkspace:project,subagentMaxPerTurn:4,subagentMaxConcurrent:2,subagentBudgetMigrated:true,
      semanticRetrievalV1:false,workDataEncryptionV1:false,stewardEnabledV1:false,schedulerEnabledV1:false,
      autoImportClaudeCodeMcp:false,importAgentInstructions:false,includeWorkbenchMcp:false,externalMcpServers:[],
      desktopMcp:{enabled:false,autodetect:false},activeProvider:'fake',providers:[{id:'fake',label:'Fixture',
        type:'openai-compat',baseUrl:fake.url,apiKey:'fixture-credential-42637-internal',model:'test-model',models:[{id:'test-model',label:'test-model'}]}]}));
    const pkg = path.resolve(__dirname,'../ruyi-workbench'), port = await getFreePort();
    const isolatedEnv = {...releaseEnvironment(path.join(dir,'user'),data),WCW_TEST_NO_NET_ANCHORS:'1',WCW_NO_BROWSER:'1',
      RUYI_WORKSPACE_BASELINE_BUDGET_MS:'15000'}; // a hosted machine may need more than the normal 2 seconds for its first git call
    const unscoped = execFileSync(process.execPath,['-e',
      "require(process.argv[1]).toolCall('file_write',{path:'direct.txt',content:'direct'}).then(result=>process.stdout.write(JSON.stringify(result)))",
      path.join(pkg,'app/server.js')],{cwd:pkg,env:isolatedEnv,encoding:'utf8',windowsHide:true,timeout:15000});
    t.ok(JSON.parse(unscoped).ok && fs.readFileSync(path.join(project,'direct.txt'),'utf8') === 'direct',
      'standalone native tool dispatch without a session preserves its file write path');
    async function launch(previousToken) {
      child = spawn(process.execPath,[path.join(pkg,'app/server.js'),'serve','--port',String(port)],{cwd:pkg,
        env:isolatedEnv,stdio:'ignore',windowsHide:true});
      return until('private service startup',() => {
        if (child.exitCode !== null) throw Error('test server exited');
        const file = path.join(data,'runtime.json'), current = fs.existsSync(file) && JSON.parse(fs.readFileSync(file));
        return current && current.pid === child.pid && current.token !== previousToken && current;
      });
    }
    let runtime = await launch();
    async function restart() {
      const previousExit = new Promise(resolve=>child.once('close',resolve));
      killOwnTree(child); await previousExit;
      runtime = await launch(runtime.token);
    }
    const api = async (route, body) => (await requestJson('http://127.0.0.1:' + port,runtime.token,route,body)).value;
    const created = await api('/api/sessions',{title:'workspace fixture',cwd:project});
    assert.ok(created?.session?.id,'fixture session creation: '+JSON.stringify(created));
    const sid = created.session.id;
    async function setPermissionMode(permissionMode) {
      const origin = 'http://127.0.0.1:' + port;
      const response = await fetch(origin + '/api/sessions/' + sid, {
        method: 'PATCH', headers: { 'content-type': 'application/json', 'x-wcw-token': runtime.token, origin },
        body: JSON.stringify({ permissionMode, confirm: true }),
      });
      const value = await response.json();
      assert.equal(value.ok, true, JSON.stringify(value));
    }
    async function run(nodes, expectedStatus = 'succeeded') {
      const response = await api('/api/agent-workflow/launch',{sessionId:sid,token:runtime.token,async:true,nodes});
      assert.equal(response.accepted,true,JSON.stringify(response));
      const state = await until('workflow completion',async () => {
        const row = (await api('/api/agent-runs/'+response.runId+'?sessionId='+sid)).run;
        return row && !row.live && ['succeeded','failed','partial','stopped'].includes(row.status) && row;
      },45000);
      assert.equal(state.status,expectedStatus,JSON.stringify(state.nodes.map(n => [n.id,n.status,n.error])));
      return state;
    }
    const parentId = (await api('/api/sessions',{title:'two background runs',cwd:project})).session.id;
    const response = await fetch('http://127.0.0.1:'+port+'/api/chat/stream',{method:'POST',headers:{
      'content-type':'application/json','x-wcw-token':runtime.token},body:JSON.stringify({sessionId:parentId,cwd:project,
      message:'ACROSS-RUNS-PARENT'}),signal:AbortSignal.timeout(45000)});
    const stream = await response.text();
    assert.ok(shared.parentConflict,stream.slice(-1500));
    await until('other child rejected stale write', () => shared.childConflict);
    t.ok(fs.readFileSync(path.join(project,'across.txt'),'utf8') === 'first run',
      'parent and second background run see the change and cannot overwrite it even with identical node ids');
    await run([{id:'left',task:'LEFT-NODE',toolTier:'edit',resources:['file:left.txt']},
      {id:'right',task:'RIGHT-NODE',toolTier:'edit',resources:['file:right.txt']}]);
    t.ok(entered.size === 2 && ['left','right'].every(n => fs.readFileSync(path.join(project,n+'.txt'),'utf8') === 'private-file-content-marker'),
      'same-workspace nodes enter concurrently with distinct file declarations and both write their own files');
    t.ok(reports.some(r => r.node === 'RIGHT-NODE' && r.result.code === 'workspace_file_changed') &&
      fs.readFileSync(path.join(project,'shared.txt'),'utf8') === 'left edit plus right edit',
      'a stale whole-file overwrite is rejected and a read of the latest revision permits the merged update');
    const notes = received.get('RIGHT-NODE') || [];
    t.ok(notes.some(s => s.includes('shared.txt') && s.includes('"node":"left"')) &&
      notes.every(s => !s.includes(project) && !s.includes('private-file-content-marker')),
      'recipient model sees the confirmed peer operation and relative path, with no file body or absolute workspace');
    t.ok(notes.filter(s => s.includes('shared.txt')).length >= 3,
      'the peer update stays through the read and the edit');
    await run([{id:'patch-left',task:'PATCH-LEFT',toolTier:'edit'},
      {id:'patch-right',task:'PATCH-RIGHT',toolTier:'edit'}]);
    t.ok(reports.filter(r=>r.node.startsWith('PATCH-') && r.result.ok).length===2 &&
      fs.readFileSync(path.join(project,'shared-patch.txt'),'utf8') === 'left = done\nright = done\n',
      'two agents can edit different sections of the same file after both read its initial revision');
    const conflict = await run([{id:'overlap-left',task:'OVERLAP-LEFT',toolTier:'edit'},
      {id:'overlap-right',task:'OVERLAP-RIGHT',toolTier:'edit'}], 'partial');
    const overlapping = reports.filter(r=>r.node.startsWith('OVERLAP-'));
    const winner = overlapping.find(r=>r.result.ok)?.node.split('-').at(-1).toLowerCase();
    t.ok(overlapping.length===2 && overlapping.filter(r=>r.result.code==='not_found').length===1 &&
      fs.readFileSync(path.join(project,'overlap.txt'),'utf8') === 'value = ' + winner + '\n',
      'two edits of the same original text produce one successful edit and one conflict without overwriting the winner');
    assert.deepEqual(conflict.nodes.map(n => n.status).sort(), ['failed', 'succeeded']);
    const conflicted = conflict.nodes.find(n => n.status === 'failed');
    assert.equal(conflicted.errorClass, 'workspace_file_conflict');
    async function retryConflict(expectedStatus, previousAttempt) {
      const route = '/api/agent-runs/' + conflict.id;
      const retry = await api(route, { sessionId: sid, action: 'retry_node', nodeId: conflicted.id });
      assert.equal(retry.ok, true, JSON.stringify(retry));
      const run = await until('conflict retry completion', async () => {
        const row = (await api(route + '?sessionId=' + sid)).run;
        return row && !row.live && row.nodes.find(n => n.id === conflicted.id).attempts > previousAttempt && row;
      });
      assert.equal(run.status, expectedStatus);
      return run.nodes.find(n => n.id === conflicted.id);
    }
    const staleRetry = await retryConflict('partial', conflicted.attempts);
    assert.equal(staleRetry.errorClass, 'workspace_file_conflict');
    assert.equal(fs.readFileSync(path.join(project,'overlap.txt'),'utf8'), 'value = ' + winner + '\n');
    retryWithCurrentText = true;
    const recovered = await retryConflict('succeeded', staleRetry.attempts);
    assert.equal(recovered.errorClass, undefined);
    assert.equal(fs.readFileSync(path.join(project,'overlap.txt'),'utf8'), 'value = ' + conflicted.id.split('-').at(-1) + '\n');
    const tier = await run([{id:'tier-done',task:'TIER-DONE',toolTier:'edit'},{id:'tier-nothing',task:'TIER-NOTHING',toolTier:'edit'}], 'partial');
    assert.deepEqual(tier.nodes.map(n => [n.id, n.status]), [['tier-done', 'succeeded'], ['tier-nothing', 'failed']]);
    assert.match(tier.nodes[0].result, /powershell_run 超出本代理的 toolTier/);
    t.ok(reports.filter(r => r.node.startsWith('TIER-') && r.result.code === 'tool_tier_exceeded').length === 2 && fs.readFileSync(path.join(project, 'tier-done.txt'), 'utf8') === 'delivered',
      'a helper that was refused a shell but delivered its file succeeds; one that delivered nothing fails');
    await setPermissionMode('default');
    const denied = await run([{id:'denied-left',task:'DENIED-LEFT',toolTier:'edit'},
      {id:'denied-right',task:'DENIED-RIGHT',toolTier:'edit'}], 'failed');
    assert.deepEqual(denied.nodes.map(n => [n.status, n.errorClass]), [
      ['failed', 'permission_denied'], ['failed', 'permission_denied'],
    ]);
    assert.equal(reports.filter(r => r.node.startsWith('DENIED-') && r.result.ok === false).length, 2);
    assert.ok(['denied-left.txt', 'denied-right.txt'].every(file => !fs.existsSync(path.join(project, file))));
    await setPermissionMode(null);
    await run([{id:'other',task:'SEPARATE-RUN',toolTier:'read'}]);
    t.ok(received.has('SEPARATE-RUN') && received.get('SEPARATE-RUN').length === 0, 'another run in the same directory receives no prior group notices');
    await run([{id:'deleter',task:'DELETE-WRITER',toolTier:'edit'},
      {id:'recreator',task:'DELETE-READER',toolTier:'edit',dependsOn:['deleter']}]);
    assert.deepEqual(reports.filter(r => r.node === 'DELETE-READER').map(r => r.result.code || r.result.ok),
      ['workspace_file_changed','not_found',true]);
    t.ok(fs.readFileSync(path.join(project,'remove.txt'),'utf8') === 'currently intended replacement',
      'a deleted file cannot be recreated blindly; observing its absence authorizes the new write');
    async function ordinaryTurn(tag) {
      const id = (await api('/api/sessions',{title:tag,cwd:project})).session.id;
      ordinaryIds.set(tag,id);
      const response = await fetch('http://127.0.0.1:'+port+'/api/chat/stream',{method:'POST',headers:{
        'content-type':'application/json','x-wcw-token':runtime.token},body:JSON.stringify({sessionId:id,cwd:project,
        message:'请修改工作区内 JavaScript 源代码，测试并修复这个 bug。' + tag}),signal:AbortSignal.timeout(35000)});
      assert.equal(response.status,200);
      await response.text();
      const index = path.join(data,'checkpoints',id,'index.json');
      return fs.existsSync(index) ? JSON.parse(fs.readFileSync(index)) : [];
    }
    const [one,two] = await Promise.all([ordinaryTurn('THREAD-ONE'),ordinaryTurn('THREAD-TWO')]);
    t.ok(ordinary.size === 2 && two.some(r => r.tool === 'file_write' && path.basename(r.path) === 'peer-change.js') &&
      !one.some(r => path.basename(r.path) === 'peer-change.js'),
      'two independent threads run in the same directory and only the actual writer owns the file checkpoint');
    const solo = await ordinaryTurn('THREAD-ALONE');
    t.ok(solo.some(r => r.tool === 'turn_baseline' && path.basename(r.path) === 'solo-control.js'),
      'a subsequent uncontested code turn still captures its external filesystem change');
    const original = await ordinaryTurn('UNDO-FIRST');
    await restart();
    await ordinaryTurn('UNDO-SECOND');
    await restart();
    const source = ordinaryIds.get('UNDO-FIRST'), turnSeq = original.find(e=>path.basename(e.path)==='guarded.js').turnSeq;
    const stored = JSON.parse(fs.readFileSync(path.join(data,'checkpoints',source,'index.json'),'utf8'));
    const prior = stored.find(row=>path.basename(row.path)==='guarded.js');
    assert.match(prior?.afterImage?.sha256,/^[0-9a-f]{64}$/);
    assert.match(prior?.physicalTarget,/^[0-9a-f]{64}$/);
    const undo = await api('/api/checkpoints/rollback',{sessionId:source,turnSeq});
    t.ok(undo.failed?.some(e=>path.basename(e.path)==='guarded.js' && e.reason.includes('workspace_file_changed')) &&
      undo.reverted?.some(e=>path.basename(e.path)==='untouched.js') && !fs.existsSync(path.join(project,'untouched.js')) &&
      fs.readFileSync(path.join(project,'guarded.js'),'utf8')==='UNDO-SECOND',
      'ordinary whole-turn rollback restores independent files and retains a later native edit by another thread');
    await restart();
    const afterRestart = await api('/api/checkpoints/rollback',{sessionId:source,turnSeq});
    t.ok(afterRestart.ok===false && afterRestart.failed?.some(e=>e.reason.includes('workspace_file_changed')) &&
      fs.readFileSync(path.join(project,'guarded.js'),'utf8')==='UNDO-SECOND',
      'restarting the workbench preserves the conflict and the later thread file');
    const history = await ordinaryTurn('UNDO-CHAIN'), chainId = ordinaryIds.get('UNDO-CHAIN');
    fs.writeFileSync(path.join(project,'chain.js'),'revision-0');
    const chain = await api('/api/checkpoints/rollback',{sessionId:chainId,turnSeq:history[0].turnSeq});
    t.ok(chain.ok===false && chain.failed.length===2 && fs.readFileSync(path.join(project,'chain.js'),'utf8')==='revision-0',
      'a later mismatch blocks older checkpoints for that path even when their expected bytes match');
    const legacy = await ordinaryTurn('UNDO-LEGACY'), legacyId = ordinaryIds.get('UNDO-LEGACY');
    const legacyIndex = path.join(data,'checkpoints',legacyId,'index.json');
    for (const row of legacy) { delete row.afterImage; delete row.physicalTarget; delete row.mutationId; }
    fs.writeFileSync(legacyIndex,JSON.stringify(legacy));
    fs.writeFileSync(path.join(project,'legacy.js'),'new independent edit');
    const unknown = await api('/api/checkpoints/rollback',{sessionId:legacyId,turnSeq:legacy[0].turnSeq});
    t.ok(unknown.ok===false && unknown.failed.some(e=>e.reason.includes('workspace_file_changed')) &&
      fs.readFileSync(path.join(project,'legacy.js'),'utf8')==='new independent edit',
      'ordinary rollback keeps a legacy file when the checkpoint has no reliable after image');
    const encryption = await api('/api/privacy/encryption',{enabled:true}); assert.notEqual(encryption.ok,false,JSON.stringify(encryption));
    const privatePolicy = await api('/api/privacy/settings',{mode:'enhanced',technical:false,
      rules:[{id:'private-leaf',kind:'literal',value:'sensitiveworkleaf',category:'INTERNAL'}]});
    assert.notEqual(privatePolicy.ok,false,JSON.stringify(privatePolicy));
    await run([{id:'writer',task:'PRIVATE-WRITER',toolTier:'edit'},
      {id:'reader',task:'PRIVATE-READER',toolTier:'read',dependsOn:['writer']}]);
    const protectedUpdates = received.get('PRIVATE-READER') || [];
    t.ok(fs.existsSync(path.join(project,'sensitiveworkleaf.txt')) && protectedUpdates.some(s => s.includes('"op":"create"')) &&
      protectedUpdates.every(s => !s.includes('sensitiveworkleaf') && !s.includes('[[RUYI_PVT:')),
      'privacy policy projects the source and receiving scopes before exposing a workspace-relative file notice');
    assert.deepEqual(fake.errors,[]);
  } finally {
    if (child) {
      const exited = child.exitCode === null ? new Promise(resolve => child.once('close',resolve)) : Promise.resolve();
      killOwnTree(child); await exited;
    }
    await fake.close();
    if (!t.failures) {
      assert.equal(path.dirname(fs.realpathSync(dir)),fs.realpathSync(os.tmpdir()));
      fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:120});
    }
  }
}
main().catch(e => t.fail(e.stack || String(e))).finally(() => t.done({exit:true}));
