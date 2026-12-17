'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readFileSync } = require('node:fs');
const root = path.resolve(__dirname,'../../ruyi-workbench/app/public');
const model = import(pathToFileURL(path.join(root,'js/hyperlink-model.js')).href);
const run = 'a'.repeat(32), sourceSha256 = 'a'.repeat(64);
const preview = {ref:'rlink:'+run+':1', candidate:1, type:'video', role:'preview', sha256:'b'.repeat(64),
  sourceSha256, sourceFps:30, sourceStart:30, sourceEnd:60, frames:30, fps:30, frameAligned:true};
const item = {run, ref:'rlink:'+run+':0', sha256:sourceSha256, type:'motion.clip', role:'master', state:'done',
  candidate:1, frames:240, fps:30, joints:77, previews:[preview]};

test('preview matching requires a bound master, correct candidate and a measured source range', async () => {
  const {matchingPreviews,validClip} = await model;
  assert.deepEqual(matchingPreviews(item),[preview]);
  assert.equal(validClip({...item,state:'partial'}),true);
  for (const patch of [{state:'invalid'},{state:'failed'},{candidate:2},{frames:59},{run:'b'.repeat(32)},
    {sha256:'c'.repeat(64)},{fps:60},{role:'source'},{joints:null},{ref:'<script>'}]) {
    assert.deepEqual(matchingPreviews({...item,...patch}),[]);
  }
  for (const patch of [{candidate:2},{sourceSha256:null},{sourceEnd:30},{sourceStart:-1},{fps:0},
    {sourceFps:24},{type:'audio'},{ref:'motions/job/preview.mp4'},{sha256:'not a digest'}]) {
    assert.deepEqual(matchingPreviews({...item,previews:[{...preview,...patch}]}),[]);
  }
});

test('source offsets, short proxy and mismatched clocks cannot overstate synchronized coverage', async () => {
  const {coverage,sharedRange,videoSeconds} = await model;
  assert.deepEqual(coverage(preview),{start:30,end:60,fps:30});
  assert.deepEqual(coverage({...preview,fps:60}),{start:30,end:45,fps:30});
  assert.equal(videoSeconds(preview,45),.5);
  assert.deepEqual(sharedRange([preview,{...preview,sourceStart:40,sourceEnd:70}]),{start:40,end:60,fps:30});
  assert.equal(sharedRange([preview,{...preview,sourceStart:60,sourceEnd:90}]),null);
  assert.equal(sharedRange([preview,{...preview,sourceFps:24}]),null);
});

test('contact measurements preserve uncertainty and distinguish pair counts, lengths and thresholds', async () => {
  const {candidateMetrics} = await model;
  assert.deepEqual(candidateMetrics({metrics:{contactPairs:120,maxContactStepMetres:null}}),[]);
  const metrics = {maxContactDriftMetres:.09,maxContactStepMetres:.003,maxPenetrationMetres:null,
    contactPairs:30,contactChannelPairs:120,peakRotationDegrees:0};
  const result = candidateMetrics({metrics,quality:{limits:{maxContactDriftMetres:.02}}});
  assert.deepEqual(result.map(m => m.value),[90,3,0,30,120]);
  assert.equal(result[0].exceeds,true);
  assert.equal(result[1].unit,'mm');
  assert.equal(result[2].unit,'°');
});

test('verification requires a successful editor check and a fresh done state, never the package alone', async () => {
  const {editorVerified} = await model;
  const r = {state:'done',delivery:'editor_asset_reloaded',editor:{reloaded:true,tracks:42},
    checks:[{name:'editor_asset_reload',status:'passed'}]};
  assert.equal(editorVerified(r),true);
  for (const patch of [{delivery:'ue_package_only'},{editor:{}},{state:'failed'},{checks:[]}]) assert.equal(editorVerified({...r,...patch}),false);
});

test('partial batch cards name the shortfall in both locales and do not certify the whole batch', async () => {
  const {hyperlinkSummary} = await import(pathToFileURL(path.join(root,'js/chat-render-primitives.js')).href);
  for (const locale of ['zh-CN','en-US']) {
    const labels = JSON.parse(readFileSync(path.join(root,'locales',locale+'.json'),'utf8'));
    const t = (id,vars) => labels[id].replace(/{{(\w+)}}/g,(_,key)=>vars[key]);
    const rlink = {schema:'ruyi.hyperlink.v1', profile:'motion',state:'partial',
      artifacts:[item], quality:{acceptedCount:3,targetAccepted:4,passed:false}};
    const lines = hyperlinkSummary('toolbox_kimodo__kimodo_generate',{ok:true,rlink},t);
    assert.equal(lines[0],t('hl.shortfall',{accepted:3,target:4}));
    assert.equal(lines.length,2);
  }
});
