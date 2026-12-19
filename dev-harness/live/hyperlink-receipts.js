'use strict';
// Replay supplied local engine status.json responses at the Workbench MCP
// boundary. Tests the host's interpretation, not the underlying files. Opt in
// with trusted synthetic/benchmark receipts only. No provider or networking.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {releaseEnvironment}=require('../lib/release-checks');
const {loadServerInternals}=require('../lib/server-internals');
async function main() {
  const input=process.argv.slice(2);
  assert(input.length>0 && input.length<256);
  const temp=fs.realpathSync.native(os.tmpdir()),root=fs.mkdtempSync(path.join(temp,'ruyi-rlink-replay-'));
  const [data,registry,project]=['data','components','project'].map(name=>path.join(root,name));
  for (const dir of [data,registry,project]) fs.mkdirSync(dir);
  Object.assign(process.env,releaseEnvironment(path.join(root,'home'),data),{
    RUYI_TOOLBOX_HOME:root,RUYI_TOOLBOX_COMPONENTS_DIR:registry,RUYI_HYPERLINK:'1'});
  const config={privacyModeV1:'off',toolbox:{autoDiscover:true,disabled:[]},desktopMcp:{enabled:false,autodetect:false},
    externalMcpServers:[],autoImportMcpServers:false,stewardEnabledV1:false,schedulerEnabledV1:false};
  fs.writeFileSync(path.join(data,'config.json'),JSON.stringify(config));
  fs.writeFileSync(path.join(registry,'kimodo.json'),JSON.stringify({
    schema:1,id:'kimodo',kind:'mcp',version:'2.0.0',run:{cwd:root,command:process.execPath,args:['--version']}}));
  const app=loadServerInternals(['RuyiHyperLink','resolveExternalMcpServers','mcpClients','mcpEntryFingerprint',
    'mcpClientFingerprints','flushWorkbenchLogs']);
  const serverId='toolbox-kimodo';
  const ctx={session:{id:'replay',cwd:project,mcpServers:[serverId]},config,workingDir:project,canPoll:()=>true};
  const entry=app.resolveExternalMcpServers(config).find(r=>r.id===serverId);
  let response;
  const client={id:serverId,toolboxKimodo:true,tools:[{name:'kimodo_status'}],async callTool(){return response;}};
  app.mcpClients.set(serverId,client);
  app.mcpClientFingerprints.set(serverId,app.mcpEntryFingerprint(entry));
  try {
    for (const file of input) {
      const raw=JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
      const {id,state,rlink:manifest,scope}=raw;
      assert(['done','partial'].includes(state) && manifest);
      response={...raw,ok:true};
      const result=await app.RuyiHyperLink.call(client,{serverId,toolName:'kimodo_status'},{id,...(scope?{scope}:{})},ctx);
      assert.equal(result.rlink?.state,state,manifest.operation+' '+id+' '+(result.code||''));
      const item=(await app.RuyiHyperLink.inspect({action:'inspect',run:result.rlink.run},ctx,config)).receipt;
      assert.equal(item.operation,manifest.operation);
      assert.equal(item.artifacts.length,manifest.artifacts.length);
      if (manifest.settings?.timeMap) {
        const master=item.artifacts.find(a=>a.role==='master' && a.type==='motion.clip');
        assert.deepEqual(item.settings.timeMap,manifest.settings.timeMap);
        assert.deepEqual(master.timeMap,manifest.artifacts.find(a=>a.path===master.path).timeMap);
        assert.equal(master.sourceSha256,item.sourceHashes[item.sources[0]]);
        assert.equal(item.delivery==='time_map_reverted',master.timeMap.status==='reverted');
        const short=await app.RuyiHyperLink.inspect({action:'inspect',run:item.run,query:'motion'},ctx,config);
        assert.equal(short.receipt.masters[0].timeMap.status,master.timeMap.status);
        assert.equal(short.receipt.masters[0].sourceSha256,master.sourceSha256);
      }
      if (manifest.audition?.timeMapSuggestion)
        assert.deepEqual(item.audition.timeMapSuggestion,manifest.audition.timeMapSuggestion);
      if (manifest.operation==='kimodo_review' && raw.result?.source==='video') {
        const info=await app.RuyiHyperLink.inspect({action:'inspect',run:item.run,query:'motion'},ctx,config);
        assert(info.ok && info.receipt.summaryOnly && info.receipt.reviewRequired && info.receipt.proxy);
        assert.deepEqual(info.receipt.facingEvidence,raw.result.facingEvidence||{status:'unavailable',reviewRequired:true});
        assert(!JSON.stringify(info.receipt).includes('inbox/'));
      }
      if (manifest.audition || manifest.analysis || manifest.editor?.targetRig) {
        const short=await app.RuyiHyperLink.inspect({action:'inspect',run:item.run,
          query:'motion:leftKneeFlexion,upperSpineTwist'},ctx,config);
        assert(short.ok && short.receipt.summaryOnly && short.receipt.reviewRequired);
        assert.equal(short.receipt.run,item.run);
        assert.equal(short.receipt.artifacts,undefined);
        if (manifest.audition) {
          assert.equal(short.receipt.audition.recommendedIndex,manifest.audition.recommendedIndex);
          assert.equal(short.receipt.audition.shortlist.length,Math.min(manifest.audition.count,3));
          assert.equal(short.receipt.audition.omittedCount,Math.max(0,manifest.audition.count-3));
          if (manifest.audition.timeMapSuggestion)
            assert.equal(short.receipt.audition.timeMapSuggestion.reason,manifest.audition.timeMapSuggestion.reason);
          if (manifest.audition.reference) assert.equal(short.receipt.audition.reference.sourceSha256,manifest.audition.reference.sourceSha256);
        }
        if (manifest.editor?.targetRig) {
          assert.deepEqual(short.receipt.editor.targetRig,item.editor.targetRig);
          for (const field of ['footLock','cycleClosure','comparison'])
            assert.deepEqual(item.editor.targetRig?.[field],manifest.editor.targetRig[field]);
        }
        if (manifest.analysis?.biomechanics?.angles) {
          for (const k of ['leftKneeFlexion','upperSpineTwist']) {
            const original=manifest.analysis.biomechanics.angles.find(r=>r.metric===k);
            const measured=short.receipt.analysis.biomechanics.angles[k];
            assert.equal(measured?.maxDegrees,original?.maxDegrees);
            assert.equal(measured?.maxFrame,original?.maxFrame);
          }
        }
        console.log('BYTES',manifest.operation,Buffer.byteLength(JSON.stringify(item)),Buffer.byteLength(JSON.stringify(short.receipt)));
      }
      if (manifest.promptBatch) assert.deepEqual(item.promptBatch,manifest.promptBatch);
      if (manifest.analysis) {
        assert.equal(item.analysis.status,manifest.analysis.status);
        assert.equal(item.analysis.scene?.status,manifest.analysis.scene?.status);
        if (manifest.analysis.space) assert.deepEqual(item.analysis.space,manifest.analysis.space);
        if (manifest.analysis.biomechanics) assert.deepEqual(item.analysis.biomechanics,manifest.analysis.biomechanics);
      }
      if (manifest.audition) {
        const report={...item.audition,candidates:item.audition.candidates.map(({ref,...row})=>row)};
        if (item.audition.reference) {
          const {ref,...source}=item.audition.reference;
          if (ref) assert.match(ref,/^rlink:[a-f0-9]{32}:\d+$/);
          report.reference=source;
        }
        assert.deepEqual(report,manifest.audition);
        assert(!item.audition.candidates.some(r=>r.ref && !/^rlink:[a-f0-9]{32}:\d+$/.test(r.ref)));
      }
      if (manifest.ranking) assert.deepEqual(item.ranking,manifest.ranking);
      for (const [i,a] of manifest.artifacts.entries()) {
        const local=item.artifacts[i];
        assert.equal(local.sha256,a.sha256);
        if (a.scene) {
          assert.equal(local.scene.status,a.scene.status);
          assert.equal(local.scene.constraints.length,a.scene.constraints.length);
          if (!a.space && !a.biomechanics) assert.equal(item.delivery==='scene_unmet',a.scene.status!=='passed');
        }
        for (const k of ['biomechanics','space','spaceSummary','sceneSummary'])
          if (a[k]) assert.deepEqual(local[k],a[k]);
      }
      console.log('PASS',id,item.operation,item.state,item.delivery,manifest.analysis?.status||'');
    }
  } finally {
    app.mcpClients.delete(serverId);
    await app.flushWorkbenchLogs();
    if (path.dirname(root)===temp && path.basename(root).startsWith('ruyi-rlink-replay-') && fs.realpathSync.native(root)===root)
      fs.rmSync(root,{recursive:true,force:true,maxRetries:5});
  }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
