'use strict';
require('./lib/self-isolate-home');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRunner } = require('./lib/harness');
const { startBrowserFixture } = require('./lib/browser-fixture');
const { startFakeProvider, textFrames, toolCallFrames } = require('./lib/fake-openai-provider');
const { setTimeout: delay } = require('node:timers/promises');
const t = createRunner('THREAD WORKSPACE GROUP');
const groupRoute = '/api/session/workspace-group', marker = 'ONLY-THE-WRITER-SHOULD-SEE-CONTENT';
const normal = 'code-change.js', sensitive = 'client-secrets.txt', old = 'before-enrollment.js';
async function until(read) {
  for (let n = 0; n < 150; n++) { const value = await read(); if (value) return value; await delay(40); }
  throw Error('timed out waiting for group action');
}
async function main() {
  let fx, fake;
  const sessions = {}, requests = new Map();
  const files = { PRE_JOIN: [old], LATE_EDIT:[old], WRITE_BOTH: [normal, sensitive], BEFORE_LEAVE: ['before-leave.js'], AFTER_LEAVE: ['after-leave.js'], PRIVATE: ['sensitiveworkleaf.txt'], ALIAS:['alias-check.js'] };
  const cliEnv = {WCW_FAKE_CLAUDE:path.resolve(__dirname,'../ruyi-workbench/tools/fake-claude.js')};
  try {
    fake = await startFakeProvider({handler: r => {
      if (!r.stream) return textFrames('Summary');
      const lastIndex = r.messages.findLastIndex(m => m.role === 'user');
      const prompt = String(r.messages[lastIndex]?.content || '');
      const tag = prompt.match(/TEST_([A-Z_]+)/)?.[1] || '';
      const outputs = r.messages.slice(lastIndex + 1).filter(m => m.role === 'tool');
      if (tag === 'MERGE') {
        const steps = [
          ['file_write',{path:normal,content:'stale'}],
          ['file_read',{path:normal,limit:3}],
          ['file_write',{path:normal,content:'partial overwrite'}],
          ['file_read',{path:normal}],
          ['file_write',{path:normal,content:'merged'}],
        ];
        if (steps[outputs.length]) {
          const [name,args] = steps[outputs.length];
          return toolCallFrames(name, args, 'merge_'+outputs.length);
        }
        assert.ok(outputs[0].content.includes('workspace_file_changed'));
        assert.equal(JSON.parse(outputs[1].content).truncated, true);
        assert.ok(outputs[2].content.includes('workspace_file_changed'));
        assert.ok(outputs[3].content.includes(marker));
      }
      if (tag === 'AFTER_REVOKE_WRITE') {
        if (!outputs.length) return toolCallFrames('file_write', {path:'before-leave.js',content:'stale'}, 'revoked_write');
        assert.equal(JSON.parse(outputs[0].content).code, 'workspace_file_changed');
      }
      if (files[tag]?.[outputs.length]) return toolCallFrames('file_write', {path:files[tag][outputs.length], content:tag==='LATE_EDIT'?'late-arrival':marker}, 'call_'+tag+'_'+outputs.length);
      requests.set(tag, JSON.stringify(r.messages));
      return textFrames('Finished '+tag);
    }});
    fx = await startBrowserFixture({ok:t.ok,prefix:'ruyi-thread-workspace-',serverEnv:cliEnv,
      beforeServe:f=>{cliEnv.WCW_FAKE_STDIN_CAPTURE=path.join(f.root,'cli-stdin.txt');},
      config:{ newLook: false,activeProvider:'fake',permissionMode:'bypass',semanticRetrievalV1:false,folderNewsV1:false,   // the group alone; what threads of one folder hear without it: folder-news.e2e.js
        providers:[{id:'fake',type:'openai-compat',baseUrl:fake.url,apiKey:'synthetic',model:'local'}]},
      prepare:async f => {
        const other = path.join(f.root,'different-folder');
        fs.mkdirSync(other);
        const alias=path.join(f.root,'workspace-alias');
        fs.symlinkSync(f.work,alias,process.platform==='win32'?'junction':'dir');
        for (const [tag, cwd] of [['writer',f.work],['reader',f.work],['outside',f.work],['otherGroup',f.work],['otherRoot',other],['alias',alias]]) {
          sessions[tag] = (await f.request('POST','/api/sessions',{title:'Group fixture '+tag,cwd})).json.session.id;
        }
      }});
    const call = async (tag,operation,group) => (await fx.request('POST',groupRoute,{sessionId:sessions[tag],operation,group})).json;
    const turn = async (tag, label) => {
      const res = await fx.request('POST','/api/chat/stream',{sessionId:sessions[tag],message:'TEST_'+label},30000);
      const events = res.text.trim().split('\n').map(line=>JSON.parse(line));
      assert.ok(events.some(e=>e.type==='result' && e.ok===true), 'finished '+label);
      assert.ok(requests.has(label),'captured '+label);
      return requests.get(label);
    };
    assert.equal((await call('outside','status')).group,'');
    await fx.setLens('classic');
    const joinFromRail = async tag => {
      const button = `document.querySelector('[data-session-action="workspace-group"][data-session-id="${sessions[tag]}"]')`;
      await until(()=>fx.evaluate(`Boolean(${button})`));
      await fx.evaluate(`${button}.click(), true`);
      await until(()=>fx.evaluate('Boolean(document.querySelector("[data-group-action=join]"))'));
      await fx.evaluate(`(() => {const b=document.querySelector('[data-group-action="join"]');
        const dialog=b.closest('.modal'); dialog.querySelector('input').value='one'; b.click(); return true})()`);
      await until(async ()=>(await call(tag,'status')).group==='one');
      await until(()=>fx.evaluate('Boolean(document.querySelector("[data-group-action=leave]"))'));
      await fx.evaluate(`document.querySelector('[data-group-action="leave"]').parentElement.querySelector('button').click(),true`);
    };
    await joinFromRail('writer');
    await turn('writer','PRE_JOIN');
    await joinFromRail('reader');
    assert.deepEqual((await call('reader','status')).recent,[]);
    await call('otherGroup','join','different');
    await call('otherRoot','join','one');
    await turn('writer','WRITE_BOTH');
    assert.equal(fs.readFileSync(path.join(fx.work,normal),'utf8'),marker);
    assert.equal(fs.readFileSync(path.join(fx.work,sensitive),'utf8'),marker);
    const status=await call('reader','status');
    assert.equal(status.members,2);
    assert.deepEqual(status.recent.map(row=>[row.op,row.path]),[['create',normal],['create','[protected path]']]);
    assert.ok(status.recent.every(row=>Object.keys(row).sort().join(',')==='by,op,path'));
    t.ok(true,'two ordinary threads explicitly join from the rail; only subsequent native writes arrive as operation and relative path');
    const exposed = await turn('reader','RECEIVE');
    assert.ok(exposed.includes(normal) && exposed.includes('[protected path]'));
    assert.ok(![old,sensitive,marker, sessions.writer].some(v=>exposed.includes(v)));
    const disk = fs.readFileSync(path.join(fx.home,'sessions',sessions.reader+'.provider.ndjson'),'utf8');
    assert.ok(!disk.includes(normal) && !disk.includes(marker));
    t.ok(true,'peer model sees a transient notice; contents, hidden names, writer session ID and pre-join paths stay absent');
    await turn('reader','LATE_EDIT');
    assert.equal(fs.readFileSync(path.join(fx.work,old),'utf8'),'late-arrival');
    await turn('reader','MERGE');
    assert.equal(fs.readFileSync(path.join(fx.work,normal),'utf8'),'merged');
    t.ok(true,'a same-group blind or partial-read replacement is rejected until the other thread reads the full current version');
    await fx.request('PATCH','/api/sessions/'+sessions.reader,{engineRoute:{engine:'agent',agentCliType:'claude',model:''}});
    await fx.request('POST','/api/chat/stream',{sessionId:sessions.reader,message:'Inspect workspace updates'},30000);
    const cliText = fs.readFileSync(cliEnv.WCW_FAKE_STDIN_CAPTURE,'utf8');
    assert.ok(cliText.includes(normal) && cliText.includes('[protected path]') && !cliText.includes(sensitive));
    await fx.request('PATCH','/api/sessions/'+sessions.reader,{engineRoute:{engine:'openai',providerId:'fake',model:'local'}});
    t.ok(true,'a real CLI subprocess receives only the filtered change notice over stdin');
    for (const tag of ['outside','otherGroup','otherRoot']) {
      assert.deepEqual((await call(tag,'status')).recent,[]);
      assert.ok(!(await turn(tag,tag.toUpperCase())).includes(normal));
    }
    t.ok(true,'unenrolled threads, a different named group and the same name in a different physical folder receive nothing');
    await turn('writer','BEFORE_LEAVE');
    await call('writer','leave');
    assert.deepEqual((await call('reader','status')).recent,[]);
    await turn('reader','AFTER_REVOKE_WRITE');
    assert.equal(fs.readFileSync(path.join(fx.work,'before-leave.js'),'utf8'),marker);
    await turn('writer','AFTER_LEAVE');
    assert.ok(!(await turn('reader','AFTER_REVOKE')).includes('after-leave.js'));
    await call('writer','join','one');
    assert.deepEqual((await call('reader','status')).recent,[]);
    t.ok(true,'leaving withdraws old notices, stops future notices, and rejoining does not restore them');
    await fx.request('POST','/api/privacy/encryption',{enabled:true});
    const privacy = await fx.request('POST','/api/privacy/settings',{mode:'enhanced',technical:false,
      rules:[{id:'redact-leaf',kind:'literal',value:'sensitiveworkleaf',category:'INTERNAL'}]});
    assert.equal(privacy.json.ok,true);
    await turn('writer','PRIVATE');
    const privateStatus = JSON.stringify((await call('reader','status')).recent);
    const privateBody = await turn('reader','PRIVATE_RECEIVE');
    assert.ok(fs.existsSync(path.join(fx.work,'sensitiveworkleaf.txt')));
    assert.ok(privateStatus.includes('create') && !privateStatus.includes('sensitiveworkleaf'));
    assert.ok(!privateBody.includes('sensitiveworkleaf') && !privateBody.includes('[[RUYI_PVT:INTERNAL:'));
    t.ok(true,'the privacy rule also protects an otherwise ordinary project-specific name');
    const other=path.join(fx.root,'different-folder');
    assert.equal((await fx.request('PATCH','/api/sessions/'+sessions.writer,{cwd:other})).json.ok,true);
    assert.deepEqual((await call('reader','status')).recent,[]);
    assert.ok(!(await turn('reader','MOVED')).includes('近期同组线程的文件操作'));
    await call('alias','join','one');
    await turn('alias','ALIAS');
    assert.ok((await call('reader','status')).recent.some(row=>row.path==='alias-check.js'));
    const link=path.join(fx.root,'workspace-alias');
    fs.unlinkSync(link);
    fs.symlinkSync(other,link,process.platform==='win32'?'junction':'dir');
    assert.deepEqual((await call('reader','status')).recent,[]);
    t.ok(true,'editing the sender workspace or redirecting its directory alias revokes old paths before the sender acts again');
  } finally { if (fx) await fx.close(); if (fake) await fake.close(); }
}
main().catch(e=>t.fail(e.stack)).finally(()=>t.done());
