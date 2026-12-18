'use strict';
require('../lib/self-isolate-home.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { readFileSync, readdirSync } = require('node:fs');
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

test('support coverage distinguishes unknown evidence from zero support and bounds master diagnostics', async () => {
  const {candidateMetrics,metricRanges,contactSignal}=await model;
  const metrics={maxContactDriftMetres:0,contactEvidence:{status:'unavailable'}};
  assert.deepEqual(candidateMetrics({metrics}),[]);
  metrics.contactEvidence={status:'no_support',supportedFrames:0,sustainedFrames:0,coverage:0,longestRunFrames:0};
  assert.deepEqual(candidateMetrics({metrics}).map(m=>m.value),[0,0,0,0]);
  metrics.contactEvidence={status:'sparse',supportedFrames:6,sustainedFrames:3,coverage:.125,longestRunFrames:3};
  assert.equal(contactSignal(metrics).status,'sparse');
  assert.equal(candidateMetrics({metrics}).find(m=>m.key==='contactCoverage').value,12.5);
  assert.deepEqual(metricRanges({frames:60,metrics:{peakPair:[5,6],rotationPeakPair:[20,21],contactPeakPair:[59,60],
    accelerationFrame:10,penetrationFrame:60,driftWindow:[8,24],pathWindow:[1,62]}}),[
    {key:'peakPair',start:5,end:7},{key:'rotationPeakPair',start:20,end:22},
    {key:'driftWindow',start:8,end:24},{key:'accelerationFrame',start:10,end:11}]);
});

test('verification requires a successful editor check and a fresh done state, never the package alone', async () => {
  const {editorVerified} = await model;
  const r = {state:'done',delivery:'editor_asset_reloaded',editor:{reloaded:true,tracks:42},
    checks:[{name:'editor_asset_reload',status:'passed'}]};
  assert.equal(editorVerified(r),true);
  for (const patch of [{delivery:'ue_package_only'},{editor:{}},{state:'failed'},{checks:[]}]) assert.equal(editorVerified({...r,...patch}),false);
});

test('native rig evidence requires full coverage and distinguishes missing foot drift from zero',async()=>{
  const {rigEvidence}=await model;
  const c={schema:'ruyi.motion.rig-comparison.v1',framesChecked:60,supportFrames:55,supportRuns:9,
    wristOffsetP95Metres:.04568,wristOffsetMaxMetres:.04747,wristPeakSide:'left',wristPeakFrame:15,
    ankleOffsetP95Metres:.04525,ankleOffsetMaxMetres:.04637,anklePeakSide:'left',anklePeakFrame:26,
    nativePositionMaxMetres:.0000009,nativePeakFrame:34,supportHeightP95Metres:.01101,
    supportHeightMaxMetres:.01355,supportPeakFrame:38,supportPeakJoint:'left-foot',
    scaledSourceDriftMetres:.0178,targetDriftMetres:.02665,driftPeakFrame:21,driftPeakJoint:'right-toes',driftWindow:[0,23]};
  const source={ref:item.ref,sha256:item.sha256,frames:60,fps:30};
  const read=(changes={},more={},rootMotion='travel')=>rigEvidence({engine:'godot',frames:60,fps:30,reloaded:true,
    targetRig:{comparison:{...c,...changes},rootMotion},source,...more});
  assert.deepEqual(read(),{comparison:c,source});
  for (const bad of [{ref:'unsafe'},{sha256:'path'},{frames:61},{fps:29}]) {
    assert.equal(read({},{source:{...source,...bad}}).source,null);
  }
  for (const change of [{engine:'ue'},{frames:59},{fps:60},{reloaded:false}]) assert.equal(read({},change),null);
  for (const change of [{nativePeakFrame:-1},{nativePositionMaxMetres:.0021},{wristPeakSide:'other'},{anklePeakFrame:60},
    {wristOffsetP95Metres:.1},{supportHeightMaxMetres:-1},{supportPeakJoint:'head'},{supportFrames:61},
    {driftWindow:[0,21]},{driftWindow:[20,61]},{driftWindow:[21,22]},{supportRuns:0},{supportFrames:0},
    {driftPeakJoint:'left-hand'},{targetDriftMetres:null}]) assert.equal(read(change),null);
  const noDrift={scaledSourceDriftMetres:null,targetDriftMetres:null,driftPeakFrame:null,driftPeakJoint:null,driftWindow:null};
  assert.equal(read({},{},'inPlace'),null);
  assert.equal(read(noDrift,{},'inPlace').comparison.targetDriftMetres,null);
  assert.equal(read({...noDrift,supportRuns:0}).comparison.driftWindow,null);
  assert.equal(read({...noDrift,supportFrames:0,supportRuns:0,supportHeightP95Metres:null,
    supportHeightMaxMetres:null,supportPeakFrame:null,supportPeakJoint:null}).comparison.supportPeakFrame,null);
});

test('character foot locking reports improvement only when supported by the native target readback',async()=>{
  const {footLockEvidence}=await model;
  const c={framesChecked:60,supportRuns:9,targetDriftMetres:.02665,nativePositionMaxMetres:.0000008};
  const applied={schema:'ruyi.motion.foot-lock.v1',status:'applied',reason:'improved',adjustedFrames:53,adjustedRuns:2,
    beforeDriftMetres:.03608,afterDriftMetres:.02665,maxCorrectionMetres:.01006,maxRotationDegrees:1.527};
  const read=patch=>footLockEvidence({rootMotion:'travel',footLock:{...applied,...patch}},c);
  assert.equal(footLockEvidence(null,c),null);
  assert.equal(footLockEvidence({rootMotion:'travel',footLock:applied},{...c,nativePositionMaxMetres:.000101}),null);
  assert.deepEqual(read(),applied);
  for (const change of [{status:'skipped'},{reason:'unreachable'},{adjustedFrames:0},{adjustedRuns:10},
    {afterDriftMetres:.02664},{beforeDriftMetres:.02},{maxCorrectionMetres:.035},{maxRotationDegrees:6}]) {
    assert.equal(read(change),null);
  }
  const inactive={status:'skipped',reason:'no_extra_drift',adjustedFrames:0,adjustedRuns:0,
    beforeDriftMetres:.026649,maxCorrectionMetres:0,maxRotationDegrees:0};
  assert.equal(read(inactive).status,'skipped');
  assert.equal(read({...inactive,status:'rejected',reason:'quality_guard'}).status,'rejected');
  assert.equal(footLockEvidence({rootMotion:'inPlace',footLock:applied},c),null);
  assert.equal(footLockEvidence({rootMotion:'travel',footLock:{...applied,...inactive,reason:'no_sustained_contact',
    beforeDriftMetres:null,afterDriftMetres:null}},{...c,targetDriftMetres:null,supportRuns:0}).status,'skipped');
});

test('paired review requires aligned motion and uses the widest intersecting source spans', async () => {
  const {bestPair, semanticScore} = await model;
  const later = {...preview,sourceStart:45,sourceEnd:75};
  const b = {...item,ref:'rlink:'+run+':2',previews:[later]};
  assert.deepEqual(bestPair(item,b)?.span,{start:45,end:60,fps:30});
  assert.equal(bestPair(item,item),null);
  assert.equal(bestPair(item,{...b,previews:[{...later,frameAligned:false}]}),null);
  assert.equal(bestPair(item,{...b,previews:[{...later,frames:25}]}),null);
  assert.deepEqual(bestPair(item,{...b,previews:[later,{...preview,sourceStart:35,sourceEnd:65}]})?.span,{start:35,end:60,fps:30});
  assert.deepEqual(semanticScore({score:{run,cosine:0}}),{run,value:'0.000'});
  assert.equal(semanticScore({score:{run,cosine:5}}),null);
  assert.equal(semanticScore({score:{cosine:-.2}}),null);
});

test('peak pairs are consecutive inside a measured seam and the last visible frame is inclusive', async () => {
  const {markers,editRange} = await model;
  const seams = [{startFrame:24,endExclusive:33,peakPair:[23,24],rotationPeakPair:[27,28],contactPeakPair:[32,33]},
    {startFrame:27,endExclusive:300},{startFrame:70,endExclusive:77,peakPair:[71,74]}];
  assert.deepEqual(markers({...item,seams}),[{start:24,end:33,peaks:[{key:'rotationPeakPair',start:27,end:29}]},
    {start:70,end:77,peaks:[]}]);
  assert.deepEqual(editRange(0,0,240),{startFrame:0,endFrame:1});
  assert.deepEqual(editRange(10,239,240),{startFrame:10,endFrame:240});
  for (const [a,b] of [[0,240],[0,Infinity],[-1,24],[24,23],[4.1,31],[null,1]]) assert.equal(editRange(a,b,240),null);
});

test('new tracks start with one explicit layer, replacements keep layers and plans cannot change revisions', async () => {
  const {selection} = await model;
  const take = {...item,digest:'b'.repeat(64),state:'partial'};
  const previous = {...take,ref:'rlink:'+run+':4'};
  const existing = {revision:3,latestRevision:3,ref:previous.ref};
  const args = {track:'walk',ref:take.ref,digest:take.digest,run:take.run,expectedRevision:3};
  assert.deepEqual(selection(take,'walk',{revision:0,latestRevision:0}),{
    ...args,expectedRevision:0,layers:[{ref:take.ref,atMs:0,lane:'main'}]});
  assert.deepEqual(selection(take,'walk',existing),{...args,preserveLayers:true});
  assert.deepEqual(selection(take,'walk',existing,previous),{...args,planFrom:previous.ref});
  for (const name of ['','ABC','../x','123','a'.repeat(41)]) assert.equal(selection(take,name,existing),null);
  for (const patch of [{revision:4},{latestRevision:4},{ref:take.ref}]) assert.equal(selection(take,'walk',{...existing,...patch}),null);
  for (const patch of [{ref:'rlink:'+run+':5'},{fps:60},{joints:30},{frames:239}]) assert.equal(selection(take,'walk',existing,{...previous,...patch}),null);
  assert.equal(selection(item,'walk',existing),null);
});

test('library filters reject invalid bounds and avoid silently normalizing unrecognized support phases', async () => {
  const {libraryFilter}=await model;
  assert.deepEqual(libraryFilter({query:'  walk ',framesMin:'60',startSupport:'unknown',framesMax:'',endSupport:''}),
    {query:'walk',framesMin:60,startSupport:'unknown'});
  assert.deepEqual(libraryFilter({speedMin:'0',speedMax:'1.125',loopMode:'travel',favorite:true}),
    {speedMin:0,speedMax:1.125,loopMode:'travel',favorite:true});
  for (const input of [{framesMin:'1.1'},{framesMin:3,framesMax:'2'},{startSupport:'ground'},{skeleton:'../../file'},
    {speedMin:1,speedMax:0.9},{speedMin:-1},{speedMax:'Infinity'},{speedMax:1001},{loopMode:'bad'}]) {
    assert.equal(libraryFilter(input),null);
  }
});

test('catalog editing binds a single take and independent revision, with Unicode-normalized unique tags',async()=>{
  const {validCatalog,editCatalog,catalogRequest,matchesCatalog}=await model;
  const catalog={revision:3,category:'行走',favorite:false,tags:[]};
  const clip={...item,digest:'5'.repeat(64),catalog};
  const next=editCatalog('  Walk  ','Left，Ｌｅｆｔ, left 、 脚步 - 1,转身',true);
  assert.deepEqual(next,{category:'Walk',favorite:true,tags:['Left','脚步 - 1','转身']});
  for (const value of ['0,1,2,3,4,5,6,7,8','a'.repeat(25),'<svg>','../folder','_name','line\nbreak']) {
    assert.equal(editCatalog('',value,false),null);
  }
  assert.equal(validCatalog({...catalog,tags:['turn','Turn']}),false);
  assert.equal(catalogRequest({...clip,catalog:{...catalog,unavailable:true}},next),null);
  assert.equal(catalogRequest({...clip,ref:'rlink:'+'b'.repeat(32)+':1'},next),null);
  const args=catalogRequest(clip,next);
  assert.deepEqual(args,{track:'library',run:clip.run,digest:clip.digest,ref:clip.ref,expectedRevision:3,catalog:next});
  const response={ref:clip.ref,run:clip.run,scope:'catalog_only',catalog:{...next,revision:4}};
  assert.equal(matchesCatalog(response,args),true);
  for (const patch of [{ref:'rlink:'+run+':2'},{run:'c'.repeat(32)},{scope:'selection_only'},
    {catalog:{...next,revision:3}},{catalog:{...next,revision:4,favorite:false}}]) {
    assert.equal(matchesCatalog({...response,...patch},args),false);
  }
});

test('character loop readback separates tiny approved corrections from skipped and rejected cases',async()=>{
  const {cycleEvidence}=await model;
  const c={framesChecked:57};
  const applied={schema:'ruyi.motion.target-cycle.v1',status:'applied',reason:'improved',adjustedTracks:2,
    maxCorrectionDegrees:.00545267,periodFrames:56,beforeAngularVelocityGapDegreesPerSecond:.327169636,
    afterAngularVelocityGapDegreesPerSecond:.000391196,nativeBoundaryErrorDegrees:.000009262};
  const read=(patch={},extra={})=>cycleEvidence({...extra,cycleClosure:{...applied,...patch}},c);
  assert.deepEqual(read(),applied);
  const skipped={status:'skipped',reason:'already_closed',adjustedTracks:0,maxCorrectionDegrees:0,
    beforeAngularVelocityGapDegreesPerSecond:.00244,afterAngularVelocityGapDegreesPerSecond:.00245};
  assert.equal(read(skipped).status,'skipped');
  assert.equal(read({...skipped,reason:'target_not_closed',status:'rejected'}).status,'rejected');
  const none={periodFrames:null,beforeAngularVelocityGapDegreesPerSecond:null,afterAngularVelocityGapDegreesPerSecond:null,
    nativeBoundaryErrorDegrees:null};
  assert.equal(read({...skipped,...none,reason:'not_motion_loop'}).status,'skipped');
  assert.equal(read({...skipped,...none,status:'rejected',reason:'source_not_closed'}).status,'rejected');
  for(const patch of [{periodFrames:57},{status:'skipped'},{reason:'quality_guard'},{adjustedTracks:7},{adjustedTracks:0},
    {maxCorrectionDegrees:.01001},{beforeAngularVelocityGapDegreesPerSecond:.05},{afterAngularVelocityGapDegreesPerSecond:.051},
    {nativeBoundaryErrorDegrees:.0011},{nativeBoundaryErrorDegrees:null},{...skipped,adjustedTracks:1},
    {...skipped,reason:'not_motion_loop'},{...skipped,afterAngularVelocityGapDegreesPerSecond:.06}]) {
    assert.equal(read(patch),null);
  }
  assert.equal(read({},{footLock:{}}),null);
});

test('motion reports and problem links retain the exact analysis scope and clock', async () => {
  const {checkedAnalysis,issueRange}=await model;
  const report={sourceStart:8,sourceEnd:24,status:'failed',fps:30};
  assert.deepEqual(checkedAnalysis({...item,analysis:report}),{report,full:false});
  assert.equal(checkedAnalysis({...item,analysis:{...report,fps:60}}),null);
  assert.equal(checkedAnalysis({...item,analysis:{...report,sourceEnd:241}}),null);
  assert.equal(checkedAnalysis({...item,analysis:{...report,sourceStart:0,sourceEnd:240}}).full,true);
  assert.deepEqual(issueRange({frames:[9,20]},report),{start:9,end:20});
  for(const frames of [null,[7,20],[8,25],[20,18],[1]]) assert.equal(issueRange({frames},report),null);
});

test('cue pairing keeps source boundaries through clipped windows and requires matching preview identity', async () => {
  const {cuePlacement,alignedEdit}=await model;
  const motion={index:0,ref:item.ref,sha256:sourceSha256,atMs:200,inMs:100,outMs:2000,fps:30};
  const cue={index:1,startMs:900,endMs:980,sourceStartMs:600,sourceEndMs:1000};
  const layer={index:1,ref:'rlink:'+run+':9',sha256:'c'.repeat(64),atMs:260,inMs:100,outMs:2000,
    type:'transcript',precision:'chunk',cues:[cue]};
  const anchor={motionIndex:0,sourceFrame:12,cueLayer:1,cueIndex:1,edge:'start',offsetMs:0,move:'motion'};
  const picked={ref:item.ref,sha256:sourceSha256,frame:12};
  assert.deepEqual(cuePlacement(motion,layer,cue,'start',picked),{min:3,max:59,frame:12,retained:true,atMs:760});
  assert.equal(cuePlacement(motion,layer,cue,'end',null).atMs,1160);
  for(const patch of [{ref:'other'},{sha256:'c'.repeat(64)},{frame:60},{frame:2}]) {
    assert.deepEqual(cuePlacement(motion,layer,cue,'start',{...picked,...patch}),{min:3,max:59,frame:19,retained:false,atMs:760});
  }
  assert.equal(cuePlacement(motion,{...layer,inMs:700},cue,'start',picked),null);
  const reply={...anchor,revision:3,latestRevision:3,manual:true,motionRef:item.ref,cueRef:layer.ref,motionSha256:sourceSha256,
    cueSha256:layer.sha256,frameMs:760,cueMs:760,precision:'chunk',fromMs:200,toMs:460,deltaMs:260};
  assert.equal(alignedEdit(reply,{revision:3},motion,layer,anchor),true);
  const audio={...layer,type:'audio',precision:'energy'};
  assert.equal(alignedEdit({...reply,precision:'energy'},{revision:3},motion,audio,anchor),true);
  assert.equal(alignedEdit(reply,{revision:3},motion,audio,anchor),false);
  for(const patch of [{latestRevision:4},{motionSha256:'b'.repeat(64)},{edge:'end'},{cueMs:500},{deltaMs:99},
    {precision:'cue'},{manual:false},{sourceFrame:13}]) {
    assert.equal(alignedEdit({...reply,...patch},{revision:3},motion,layer,anchor),false);
  }
});

test('editor action set checks require an intact transition sequence and reload evidence', async () => {
  const {playbackVerified}=await model;
  const editor={engine:'godot',reloaded:true,profile:'b'.repeat(64),sha256:'c'.repeat(64),revision:'d'.repeat(64),
    names:['walk','stop'],framesChecked:77,blendFrames:6,skinnedMeshes:1,transitions:1,
    seams:[{name:'stop',startFrame:41,endFrame:47}]};
  const r={state:'done',operation:'motion_editor_playback',delivery:'editor_playback_verified',editor,
    checks:[{name:'editor_asset_reload',status:'passed'}]};
  assert.equal(playbackVerified(r),true);
  for (const patch of [{transitions:3},{names:['walk','<script>']},{seams:[]},{blendFrames:5},{reloaded:false}]) {
    assert.equal(playbackVerified({...r,editor:{...editor,...patch}}),false);
  }
  assert.equal(playbackVerified({...r,checks:[]}),false);
  assert.equal(playbackVerified({...r,state:'failed'}),false);
});

test('scene windows, unsupported samples and prompt sequence identities cannot create false evidence',async()=>{
  const {sceneEvidence,promptBatch}=await model;
  const row={index:1,startFrame:10,endFrame:15,joint:'pelvis',mode:'avoid',toleranceMetres:.005,
    status:'failed',measuredFrames:5,missingFrames:0,violatedFrames:2,peakFrame:13,maxPenetrationMetres:.025};
  const scene={schema:'ruyi.motion.scene.v1',unit:'m',up:'Y',status:'failed',constraints:[row]};
  assert.deepEqual(sceneEvidence(scene,8,25)[0].peaks,[{key:'maxPenetrationMetres',value:.025,frame:13}]);
  for(const patch of [{index:0},{status:'passed'},{peakFrame:15},{measuredFrames:4},{violatedFrames:null},
    {mode:'invalid'},{joint:'abc'},{maxPenetrationMetres:null},{maxPenetrationMetres:0}]) {
    assert.equal(sceneEvidence({...scene,constraints:[{...row,...patch}]},8,25),null);
  }
  const unavailable={...row,status:'inconclusive',measuredFrames:0,missingFrames:5,peakFrame:null,
    violatedFrames:null,maxPenetrationMetres:null};
  assert.deepEqual(sceneEvidence({...scene,status:'inconclusive',constraints:[unavailable]},17,25)[0].peaks,[]);
  const prompt={count:2,modelLoads:1,reuses:1,frames:[60,120]};
  assert.equal(promptBatch({candidate:2,frames:120,promptBatch:prompt}),prompt);
  assert.equal(promptBatch({candidate:1,frames:120,promptBatch:prompt}),null);
  assert.equal(promptBatch({promptBatch:{...prompt,reuses:0}}),null);
});

test('scene collisions can fall entirely between two sampled frames',async()=>{
  const {sceneEvidence}=await model;
  const row={index:1,joint:'pelvis',mode:'avoid',startFrame:45,endFrame:47,toleranceMetres:0,status:'failed',
    measuredFrames:2,missingFrames:0,violatedFrames:0,violatedIntervals:1,peakFrame:45,peakFraction:.5,
    maxPenetrationMetres:.006,penetrationFrame:45,penetrationFraction:.5};
  const scene={schema:'ruyi.motion.scene.v1',unit:'m',up:'Y',status:'failed'};
  const read=patch=>sceneEvidence({...scene,constraints:[{...row,...patch}]},0,60);
  assert.deepEqual(read()[0].peaks,[{key:'maxPenetrationMetres',value:.006,frame:45,fraction:.5}]);
  for (const patch of [{peakFrame:46,penetrationFrame:46},{peakFraction:0},{penetrationFraction:.6},
    {peakFraction:1,penetrationFraction:1},{position:[0,0,0]},{violatedIntervals:0},{violatedIntervals:2},
    {missingFrames:1,measuredFrames:1},{status:'passed'}]) assert.equal(read(patch),null);
  const contact=read({mode:'contact',maxContactErrorMetres:.006})[0];
  assert.equal(contact.peaks.every(r=>r.fraction===.5),true);
});

test('speech plans bind exact source timing, visible revision, event capacity and the proposed motion',async()=>{
  const {validSuggestion}=await model;
  const head={revision:2,layers:2}, m={index:0,ref:item.ref,sha256:sourceSha256,atMs:0,inMs:0,outMs:2000,fps:30};
  const s={index:1,ref:'rlink:'+run+':3',sha256:'d'.repeat(64),type:'subtitle',precision:'cue',
    cues:[{index:0,startMs:600,endMs:950,sourceStartMs:600,sourceEndMs:950},
      {index:1,startMs:1200,endMs:1500,sourceStartMs:1200,sourceEndMs:1500}]};
  const opts={cueLayer:1,mode:'events',startMs:0,endMs:2000,pauseMs:200};
  const span={startMs:600,endMs:950,cueIndex:0};
  const events=[
    {...span,kind:'start',event:'voice_start',atMs:600},
    {...span,kind:'gesture',event:'gesture',atMs:775},
    {...span,kind:'pause',event:'voice_pause',atMs:950,pauseMs:250},
    {startMs:1200,endMs:1500,cueIndex:1,kind:'end',event:'voice_end',atMs:1499}];
  const p={...opts,proposalId:'c'.repeat(64),precision:s.precision,cueRef:s.ref,cueSha256:s.sha256,items:events,
    total:4,partial:false,affected:[],revision:2,latestRevision:2};
  assert.equal(validSuggestion(p,head,s,null,opts),true);
  assert.equal(validSuggestion({...p,partial:true,items:events.slice(0,2)},{...head,layers:46},s,null,opts),true);
  assert.equal(validSuggestion({...p,partial:true,items:[]},{...head,layers:48},s,null,opts),true);
  for (const patch of [{cueRef:item.ref},{cueSha256:sourceSha256},{revision:1},{latestRevision:3},{partial:true},
    {precision:'chunk'},{startMs:1},{pauseMs:250},{items:[events[0]]},{affected:[0]},{proposalId:'unknown'}]) {
    assert.equal(validSuggestion({...p,...patch},head,s,null,opts),false);
  }
  for (const patch of [{atMs:777},{event:'untrusted'},{cueIndex:-1},{endMs:500}]) {
    const items=events.map(e=>e.kind==='gesture'?{...e,...patch}:e);
    assert.equal(validSuggestion({...p,items},head,s,null,opts),false);
  }
  const options={...opts,mode:'motion',motionIndex:0,sourceFrame:1};
  const shift={motionIndex:0,motionRef:m.ref,motionSha256:m.sha256,fromMs:0,toMs:567,deltaMs:567,sourceFrame:1};
  const moved={...p,mode:'motion',shift,affected:[0]};
  assert.equal(validSuggestion(moved,head,s,m,options),true);
  for (const patch of [{motionRef:s.ref},{motionSha256:s.sha256},{sourceFrame:0},{toMs:555},{deltaMs:0},{fromMs:1}]) {
    assert.equal(validSuggestion({...moved,shift:{...shift,...patch}},head,s,m,options),false);
  }
});

test('sound regions are usable only on a measured audio layer and cannot authorize voice events',async()=>{
  const {timedLayer,validSuggestion}=await model;
  const layer={index:1,ref:'rlink:'+run+':3',sha256:'e'.repeat(64),type:'audio',precision:'energy',cueCount:2,
    cues:[{index:0,startMs:600,endMs:1000,sourceStartMs:600,sourceEndMs:1000},
      {index:1,startMs:1800,endMs:2200,sourceStartMs:1800,sourceEndMs:2200}]};
  const head={revision:2,layers:2}, opts={mode:'events',cueLayer:1,startMs:0,endMs:4000,pauseMs:500};
  const p={...opts,proposalId:'a'.repeat(64),precision:'energy',cueRef:layer.ref,cueSha256:layer.sha256,items:[
    {startMs:600,endMs:1000,cueIndex:0,kind:'start',event:'sound_start',atMs:600},
    {startMs:600,endMs:1000,cueIndex:0,kind:'gesture',event:'gesture',atMs:800},
    {startMs:600,endMs:1000,cueIndex:0,kind:'pause',event:'sound_pause',atMs:1000,pauseMs:800},
    {startMs:1800,endMs:2200,cueIndex:1,kind:'end',event:'sound_end',atMs:2199}],
    total:4,partial:false,affected:[],revision:2,latestRevision:2};
  assert.equal(timedLayer(layer),true);
  assert.equal(validSuggestion(p,head,layer,null,opts),true);
  for (const patch of [{precision:'cue'},{type:'transcript'},{type:'subtitle'},{cueCount:0},{cues:[]},{cues:null},
    {cues:[{...layer.cues[0],sourceEndMs:0}]},{cues:[{...layer.cues[0],startMs:1100}]}]) {
    assert.equal(timedLayer({...layer,...patch}),false);
    assert.equal(validSuggestion(p,head,{...layer,...patch},null,opts),false);
  }
  for (const i of [0,2,3]) {
    const items=p.items.map((r,j)=>j===i?{...r,event:r.event.replace('sound_','voice_')}:r);
    assert.equal(validSuggestion({...p,items},head,layer,null,opts),false);
  }
  assert.equal(validSuggestion({...p,precision:'cue'},head,{...layer,type:'subtitle',precision:'cue'},null,opts),false);
});

test('multi-point preview binds each clock and source even when the server groups interleaved clips',async()=>{
  const {measurePoints,anchorEvidenceValid,validPointPlan}=await import(pathToFileURL(path.join(root,'js/hyperlink-anchor-model.js')).href);
  const head={revision:7,layers:3};
  const m={index:0,ref:item.ref,sha256:item.sha256,atMs:0,inMs:0,outMs:2000,fps:30};
  const b={...m,index:2,ref:'rlink:'+run+':2',sha256:'b'.repeat(64),atMs:200,inMs:100};
  const layer={index:1,ref:'rlink:'+run+':3',sha256:'d'.repeat(64),type:'audio',precision:'energy',
    atMs:100,inMs:100,outMs:2000,cues:[{index:0,startMs:700,endMs:800,sourceStartMs:600,sourceEndMs:1000}]};
  const a={motionIndex:0,sourceFrame:1,cueIndex:0,edge:'start',offsetMs:0};
  const c={...a,motionIndex:2,sourceFrame:6,offsetMs:10};
  const d={...a,sourceFrame:12,edge:'end'};
  const opts={mode:'anchors',cueLayer:1,toleranceMs:17,anchors:[a,c,d]};
  const proposal={mode:'anchors',cueLayer:1,precision:'energy',proposalId:'c'.repeat(64),
    cueRef:layer.ref,cueSha256:layer.sha256,toleranceMs:17,maxErrorMs:17,revision:7,latestRevision:7,
    items:[],total:0,partial:false,affected:[0,2],anchors:[
      {...a,cueMs:600,frameMs:616,errorMs:16},{...d,cueMs:1000,frameMs:983,errorMs:-17},
      {...c,cueMs:600,frameMs:610,errorMs:0}],shifts:[
      {motionIndex:0,motionRef:m.ref,motionSha256:m.sha256,fromMs:0,toMs:583,deltaMs:583,maxErrorMs:17},
      {motionIndex:2,motionRef:b.ref,motionSha256:b.sha256,fromMs:200,toMs:510,deltaMs:310,maxErrorMs:0}]};
  const check=(patch={},source=layer,options=opts)=>validPointPlan({...proposal,...patch},head,source,[m,b],options);
  assert.equal(measurePoints(layer,[m,b],opts.anchors).minimumMs,17);
  assert.equal(anchorEvidenceValid(proposal),true);
  assert.equal(check(),true);
  for (const [type,precision] of [['subtitle','cue'],['transcript','chunk']]) {
    assert.equal(check({precision},{...layer,type,precision}),true);
  }
  for (const patch of [{proposalId:'bad'},{revision:6},{latestRevision:8},{mode:'events'},{precision:'cue'},{cueLayer:0},
    {cueSha256:m.sha256},{cueRef:b.ref},{total:1},{items:[{}]},{partial:true},{affected:[0]},{affected:[2,0]},
    {anchors:[]},{anchors:null},{anchors:[proposal.anchors[0],proposal.anchors[0]]},{shifts:[]},
    {shift:{}},{maxErrorMs:16},{toleranceMs:16},{toleranceMs:1001}]) {
    assert.equal(check(patch),false,JSON.stringify(patch));
  }
  for (const patch of [{sourceFrame:2},{cueIndex:3},{edge:'end'},{motionIndex:2},{frameMs:600},{errorMs:-16},
    {cueMs:599,frameMs:615},{offsetMs:3},{sourceFrame:null},{edge:'unknown'}]) {
    assert.equal(check({anchors:[{...proposal.anchors[0],...patch},...proposal.anchors.slice(1)]}),false);
  }
  for (const patch of [{motionRef:b.ref},{motionSha256:b.sha256},{motionIndex:2},{fromMs:1,toMs:584},
    {toMs:0},{deltaMs:16},{maxErrorMs:15}]) {
    assert.equal(check({shifts:[{...proposal.shifts[0],...patch},proposal.shifts[1]]}),false);
  }
  for (const anchors of [[a],[a,a],[a,{...d,sourceFrame:60}],[a,{...d,offsetMs:-60001}],Array(25).fill(a)]) {
    assert.equal(check({},layer,{...opts,anchors}),false);
  }
  assert.equal(check({},layer,{...opts,toleranceMs:18}),false);
  assert.equal(check({},{...layer,inMs:700}),false);
  assert.equal(measurePoints(layer,[m],[{...a,sourceFrame:30}]).minimumMs,400);
});

test('read-only conflict reports verify held and free timing against every pending frame',async()=>{
  const {pointConflicts}=await import(pathToFileURL(path.join(root,'js/hyperlink-anchor-model.js')).href);
  const head={revision:7};
  const m={index:0,ref:item.ref,sha256:item.sha256,atMs:0,inMs:0,outMs:2000,fps:30};
  const b={...m,index:2,ref:'rlink:'+run+':2',sha256:'b'.repeat(64),atMs:200,inMs:100};
  const layer={index:1,ref:'rlink:'+run+':3',sha256:'d'.repeat(64),type:'audio',precision:'energy',
    atMs:100,inMs:100,outMs:2000,cues:[{index:0,startMs:700,endMs:800,sourceStartMs:600,sourceEndMs:1000}]};
  const a={motionIndex:0,sourceFrame:1,cueIndex:0,edge:'start',offsetMs:0};
  const c={...a,motionIndex:2,sourceFrame:6,offsetMs:10},d={...a,sourceFrame:12,edge:'end'};
  const opts={mode:'anchors',cueLayer:1,toleranceMs:16,anchors:[a,c,d]};
  const free={motionIndex:0,lock:'none',deltaMs:583,minimumErrorMs:17,minimumFreeErrorMs:17,points:[
    {...a,cueMs:600,frameMs:616,errorMs:16,outsideTolerance:false},
    {...d,cueMs:1000,frameMs:983,errorMs:-17,outsideTolerance:true}]};
  const manual={...free,lock:'manual',deltaMs:0,minimumErrorMs:600,points:[
    {...a,cueMs:600,frameMs:33,errorMs:-567,outsideTolerance:true},
    {...d,cueMs:1000,frameMs:400,errorMs:-600,outsideTolerance:true}]};
  const dependent={motionIndex:2,lock:'dependency',deltaMs:0,minimumErrorMs:310,minimumFreeErrorMs:0,
    points:[{...c,cueMs:600,frameMs:300,errorMs:-310,outsideTolerance:true}]};
  const params={revision:7,latestRevision:7,precision:'energy',toleranceMs:16,minimumErrorMs:17,conflicts:[free]};
  const check=(patch={},code='rlink.timing',options=opts)=>
    pointConflicts({params:{...params,...patch},code},head,layer,[m,b],options);
  const result=check();
  assert.equal(result.maximum,17);
  assert.deepEqual(result.conflicts[0].points.map(p=>[p.a,p.outside]),[[a,false],[d,true]]);
  const locked=check({minimumErrorMs:600,conflicts:[manual,dependent]},'rlink.anchor');
  assert.deepEqual(locked.conflicts.map(g=>[g.motionIndex,g.minimum,g.free,g.deltaMs]),[[0,600,17,0],[2,310,0,0]]);
  assert.equal(check({minimumErrorMs:310,conflicts:[dependent,free]},'rlink.dependency').maximum,310);
  for (const patch of [{revision:6},{latestRevision:8},{toleranceMs:17},{precision:'cue'},{minimumErrorMs:16},
    {minimumErrorMs:18},{conflicts:[free,free]},{conflicts:[null]},{conflicts:[]},{conflicts:[dependent]}]) {
    assert.equal(check(patch),null);
  }
  for (const patch of [{motionIndex:2},{lock:'manual'},{lock:['none']},{lock:'toString'},{minimumFreeErrorMs:16},
    {deltaMs:584},{minimumErrorMs:16},{points:[free.points[0],free.points[0]]},{points:[free.points[0]]}]) {
    assert.equal(check({conflicts:[{...free,...patch}]}),null);
  }
  for (const patch of [{sourceFrame:2},{cueIndex:2},{edge:'end'},{offsetMs:1},{cueMs:599},{frameMs:617},
    {errorMs:-16},{outsideTolerance:true},{outsideTolerance:0}]) {
    assert.equal(check({conflicts:[{...free,points:[{...free.points[0],...patch},free.points[1]]}]}),null);
  }
  assert.equal(check({},'rlink.anchor'),null);
  assert.equal(check({minimumErrorMs:600,conflicts:[{...manual,deltaMs:1}]},'rlink.anchor'),null);
  assert.equal(check({minimumErrorMs:310,conflicts:[dependent]},'rlink.dependency'),null);
  assert.equal(check({},'rlink.timing',{...opts,anchors:[a,d,d]}),null);
  assert.equal(check({},'rlink.timing',{...opts,cueLayer:0}),null);
});

test('track-copy names skip visible collisions, including a full-length source ending in _copy',async()=>{
  const {copyTrackName,trackName}=await model;
  assert.equal(copyTrackName('walk'), 'walk_copy');
  assert.equal(copyTrackName('walk',[{track:'walk_copy'},{track:'walk_copy2'}]),'walk_copy3');
  const long='a'.repeat(35)+'_copy';
  const name=copyTrackName(long,[]);
  assert.notEqual(name,long);
  assert.equal(trackName(name),true);
});

test('transfer checksums are order independent and every selected reference remains pinned', async () => {
  const {checkedManifest,bindSelection}=await model;
  const body={schema:'ruyi.hyperlink.selection.v1',assets:[
    {key:'a1',type:'motion.clip',role:'master',profile:'motion',sha256:sourceSha256,bytes:1200},
    {key:'a2',type:'subtitle',role:'source',profile:'asset',sha256:'d'.repeat(64),bytes:200}],
    primary:'a1',track:'walk',revision:4,layers:[
      {lane:'main',atMs:567,key:'a1',inMs:0,outMs:2000},{lane:'marks',event:'beat',atMs:322},
      {lane:'subtitle',atMs:0,key:'a2',inMs:0,outMs:1500}]};
  const sort=v=>Array.isArray(v)?v.map(sort):!v || typeof v!=='object'?v:
    Object.fromEntries(Object.keys(v).sort().map(k=>[k,sort(v[k])]));
  const sign=o=>({...o,checksum:createHash('sha256').update(JSON.stringify(sort(o))).digest('hex')});
  const manifest=sign(body);
  assert.equal(await checkedManifest(manifest),true);
  assert.equal(await checkedManifest(sort(manifest)),true);
  const master={...body.assets[0],candidate:2,frames:120,fps:30};
  const review={key:'a2',profile:'motion',type:'video',role:'preview',sha256:'f'.repeat(64),bytes:1234,
    sourceKey:'a1',sourceSha256:master.sha256,candidate:2,sourceStart:1,sourceEnd:120,sourceFps:30};
  const linked=(a,b)=>sign({...body,assets:[a,b]});
  assert.equal(await checkedManifest(linked(master,review)),true);
  assert.equal(await checkedManifest(sign({...body,primary:'a1',
    assets:[{...review,key:'a1',sourceKey:'a2'},{...master,key:'a2'}],
    layers:[{key:'a1',lane:'review',atMs:0,inMs:0,outMs:1000}]})),true);
  for (const patch of [{candidate:1},{candidate:9},{candidate:'2'},{profile:'asset'},{sourceKey:'a2'},
    {sourceKey:'a3'},{sourceSha256:review.sha256},{role:'source'},{sourceEnd:121},{sourceFps:24}]) {
    assert.equal(await checkedManifest(linked(master,{...review,...patch})),false);
  }
  assert.equal(await checkedManifest(linked({...master,candidate:0},review)),false);
  for(const bad of [{...manifest,track:'tampered'},sign({...body,layers:[]}),sign({...body,rawText:'untrusted'}),
    sign({...body,assets:body.assets.slice().reverse()}),sign({...body,primary:'a9'}),null]) {
    assert.equal(await checkedManifest(bad),false);
  }
  const reply={ready:true,selection:{run,digest:'a'.repeat(64),ref:item.ref},
    items:body.assets.map((row,i)=>({...row,ref:'rlink:'+run+':'+i,state:'bound'}))};
  assert.deepEqual(bindSelection(manifest,reply).bindings,{a1:item.ref,a2:'rlink:'+run+':1'});
  assert.equal(bindSelection(manifest,{...reply,ready:false}),null);
  assert.equal(bindSelection(manifest,{...reply,selection:{...reply.selection,ref:reply.items[1].ref}}),null);
  for(const patch of [{state:'ambiguous'},{sha256:sourceSha256},{type:'audio'},{ref:'../motion'}]) {
    assert.equal(bindSelection(manifest,{...reply,items:[reply.items[0],{...reply.items[1],...patch}]}),null);
  }
});

const anatomy=import(pathToFileURL(path.join(root,'js/hyperlink-body-model.js')).href);
test('kinematic evidence stays in its source range and ranking belongs to this take and prompt',async()=>{
  const {bodyEvidence,bodyRank,bioIssue}=await anatomy;
  const issue={metric:'rightAnkleSwing',kind:'soft',status:'failed',action:'review_reversal',peakFrame:14,value:9,limit:4};
  const bio={schema:'ruyi.motion.biomechanics.v1',activity:'slide',style:'neutral',status:'measured',score:91.5,
    eligible:true,hardFailures:0,softWarnings:1,unknownCount:0,sourceStart:0,sourceEnd:240,highlights:[issue]};
  const clip={...item,biomechanics:bio,ranking:{rank:1,status:bio.status,score:bio.score,eligible:true,candidate:1}};
  assert.deepEqual(bodyEvidence(bio,0,240).highlights,[{row:issue,start:13,end:16}]);
  assert.equal(bodyEvidence(bio,1,240),null);
  for (const patch of [{score:101},{sourceEnd:239},{hardFailures:1},{eligible:false},{status:'unknown'},
    {highlights:[{...issue,peakFrame:239}]},{highlights:[{...issue,kind:'hard'}]}]) {
    assert.equal(bodyEvidence({...bio,...patch},0,240),null);
  }
  assert.equal(bodyRank(clip),1);
  for (const patch of [{candidate:2},{promptBatch:{}},{frames:60},{ranking:{...clip.ranking,score:90}}]) {
    assert.equal(bodyRank({...clip,...patch}),null);
  }
  for (const action of ['review_change','review_speed']) {
    assert.equal(bioIssue({...issue,action,peakFrame:10},10,22),null);
    assert.equal(bioIssue({...issue,action,peakFrame:11},10,22).start,10);
  }
  assert.equal(bioIssue({...issue,metric:'untrusted'},0,30),null);
});

test('a support sequence requires frame continuity, exact shares and a reliable signal',async()=>{
  const {supportInfo}=await anatomy;
  const s={source:'fk_velocity_height',status:'estimated',leftFraction:.25,rightFraction:0,doubleFraction:0,airFraction:.75,
    transitions:1,truncated:false,runs:[{state:'left',startFrame:10,endFrame:12},{state:'none',startFrame:12,endFrame:18}]};
  assert.equal(supportInfo(s,10,18).runs.length,2);
  assert.equal(supportInfo({...s,truncated:true},10,18).runs,undefined);
  assert.equal(supportInfo({...s,leftFraction:.5,airFraction:.5},10,18).runs,undefined);
  assert.equal(supportInfo(s,9,18).runs,undefined);
  assert.equal(supportInfo({...s,airFraction:0},10,18),null);
  for(const status of ['sparse','unavailable','no_support']) assert.equal(supportInfo({...s,status},10,18),null);
});

test('swept collisions use bracketing frames while uncertain and missing intervals cannot pass',async()=>{
  const {spaceEvidence,compactCheck}=await anatomy;
  const row={index:1,joint:'right-arm',mode:'avoid',startFrame:11,endFrame:20,status:'failed',toleranceMetres:.01,
    measuredFrames:9,missingFrames:0,violatedFrames:0,violatedIntervals:1,unresolvedIntervals:0,peakFrame:18,
    peakFraction:.5,maxPenetrationMetres:.014,maxReachErrorMetres:null};
  const s={schema:'ruyi.motion.space.v1',unit:'m',up:'Y',interpolation:'linear_joint_positions',
    status:'failed',failedCount:1,unknownCount:0,constraints:[row]};
  assert.deepEqual(spaceEvidence(s,10,20),[{row,key:'maxPenetrationMetres',start:18,end:20}]);
  const reach={...row,joint:'left-hand',mode:'reach',maxReachErrorMetres:.01645,maxPenetrationMetres:null};
  assert.deepEqual(spaceEvidence({...s,constraints:[reach]},10,20),[{row:reach,key:'maxReachErrorMetres',start:18,end:20}]);
  assert.equal(spaceEvidence({...s,constraints:[{...reach,measuredFrames:1,missingFrames:8}]},10,20),null);
  for (const patch of [{peakFrame:19},{peakFraction:1},{peakFrame:10},{mode:'inside'},{violatedIntervals:0},
    {missingFrames:1},{maxPenetrationMetres:0},{status:'passed'},{joint:'untrusted'}]) {
    assert.equal(spaceEvidence({...s,constraints:[{...row,...patch}]},10,20),null);
  }
  const missing={...row,status:'inconclusive',measuredFrames:0,missingFrames:9,peakFrame:null,peakFraction:null,
    violatedFrames:null,violatedIntervals:0,maxPenetrationMetres:null};
  const pending={...s,failedCount:0,unknownCount:1,status:'inconclusive'};
  assert.equal(spaceEvidence({...pending,constraints:[missing]},0,10)[0].start,undefined);
  assert.equal(spaceEvidence({...s,constraints:[missing]},0,10),null);
  assert.equal(spaceEvidence({...pending,constraints:[{...row,unresolvedIntervals:1,violatedIntervals:0,
    status:'inconclusive',maxPenetrationMetres:.003}]},10,20)[0].row.unresolvedIntervals,1);
  assert.equal(compactCheck({...pending,status:'passed'}),null);
});

test('CPU auditions preserve input numbers, eligibility and explicit review before use',async()=>{
  const {auditionEvidence}=await anatomy;
  const first={index:2,eligible:true,status:'passed',score:91,issueCount:0,issues:[],sha256:item.sha256,ref:item.ref};
  const other={index:1,eligible:false,status:'failed',score:95,issueCount:1,issues:[{action:'review_path'}],sha256:'c'.repeat(64)};
  const r={schema:'ruyi.motion.audition.v1',status:'passed',count:2,eligibleCount:1,recommendedIndex:2,
    reviewRequired:true,candidates:[first,other]};
  assert.equal(auditionEvidence(r).recommendedIndex,2);
  for(const patch of [{status:'failed'},{reviewRequired:false},{eligibleCount:2},{recommendedIndex:1},
    {candidates:[first,first]},{candidates:[{...first,ref:'untrusted'},other]},
    {candidates:[first,{...other,eligible:true}]}]) assert.equal(auditionEvidence({...r,...patch}),null);
});

test('movement cues rank below hard checks but can leave compatible inventory without a recommendation',async()=>{
  const {cueEvidence,auditionEvidence,cueSignals}=await anatomy;
  const signals={...Object.fromEntries(cueSignals.map(k=>[k,0])),supportStatus:'estimated',brakingFraction:.94};
  const intent={activity:'stop',status:'supported',score:96.035,signals,reasons:['travelling','slowing']};
  const first={index:2,eligible:true,status:'passed',score:61,issueCount:0,issues:[],sha256:item.sha256,ref:item.ref,frames:60,intent};
  const other={...first,index:1,score:100,sha256:'b'.repeat(64),intent:{...intent,status:'conflict',score:10,reasons:['still_moving']}};
  const trial={schema:'ruyi.motion.audition.v1',count:2,eligibleCount:2,status:'passed',recommendedIndex:2,
    reviewRequired:true,intent:'stop',candidates:[first,other]};
  assert.equal(auditionEvidence(trial),trial);
  assert.equal(auditionEvidence({...trial,candidates:[other,first]}),null);
  assert.equal(auditionEvidence({...trial,recommendedIndex:1}),null);
  const conflict={...trial,candidates:[other],count:1,eligibleCount:1,recommendedIndex:null};
  assert.equal(auditionEvidence(conflict),conflict);
  assert.equal(auditionEvidence({...conflict,recommendedIndex:1}),null);
  const uncertain={...intent,status:'inconclusive',score:null,reasons:['missing_evidence'],
    signals:{...signals,supportStatus:'sparse',doubleSupportFraction:null}};
  assert.equal(cueEvidence('stop',{...first,intent:uncertain}),uncertain);
  for (const forwardFraction of [undefined,null,-1,-.98755,0,.98706,1]) {
    const sample={...intent,signals:{...signals,forwardFraction}};
    if (forwardFraction===undefined) delete sample.signals.forwardFraction;
    assert.equal(cueEvidence('stop',{...first,intent:sample}),sample);
  }
  for (const p of [{activity:'walk'},{reasons:[]},{reasons:['user text']},{status:'weak'},{score:100.1},
    {signals:{...signals,forwardFraction:-1.0001}},{signals:{...signals,forwardFraction:'0'}},
    {score:null},{signals:{...signals,brakingFraction:1.1}},{signals:{...signals,stepAlternations:60}},
    {signals:{...signals,supportStatus:'sparse'}},{signals:{...signals,absTurnDegrees:-1}}]) {
    assert.equal(cueEvidence('stop',{...first,intent:{...intent,...p}}),null);
  }
});

test('reference scores combine available measurements only and preserve failed eligibility',async()=>{
  const {referenceEvidence,styleComparison}=await anatomy;
  const reference={schema:'ruyi.motion.reference.v1',weight:.35,status:'ready',advisoryOnly:true,sourceSha256:'c'.repeat(64),
    frames:120,fps:30,joints:77,angleCount:40};
  const similarity={status:'compared',score:90,phaseOffsetFraction:.0625,
    components:{pose:95,dynamics:90,tempo:89,phase:82,support:null}};
  const candidate={sha256:item.sha256,eligible:false,status:'failed',score:80,selectionScore:83.5,reference:similarity};
  const candidates=[candidate];
  assert.equal(referenceEvidence({reference,candidates}),reference);
  assert.equal(styleComparison(reference,candidate),similarity);
  assert.equal(candidate.eligible,false);
  assert.equal(styleComparison(reference,{...candidate,score:null,selectionScore:90}),similarity);
  assert.equal(styleComparison(reference,{...candidate,selectionScore:90}),null);
  assert.equal(styleComparison({...reference,status:'inconclusive'},candidate),null);
  for (const patch of [{status:'inconclusive'},{score:null},{score:105},{phaseOffsetFraction:.1251},
    {phaseOffsetFraction:-.126},{components:{...similarity.components,pose:false}},{components:{}}]) {
    assert.equal(styleComparison(reference,{...candidate,reference:{...similarity,...patch}}),null);
  }
  for (const patch of [{advisoryOnly:false},{sourceSha256:item.sha256},{angleCount:41},{weight:.65},{frames:0}]) {
    assert.equal(referenceEvidence({reference:{...reference,...patch},candidates}),null);
  }
});

test('measured path peaks require the reported frame and distinguish zero error from absent measurements',async()=>{
  const {trajectoryEvidence}=await anatomy;
  const metrics={trajectoryErrorMetres:.10376,trajectoryMeasuredFrames:60,trajectoryPeakFrame:13};
  const issue={action:'review_trajectory',metric:'trajectoryXZ',frames:[13,14],limit:.05,value:.10376};
  const read=(changes,override)=>trajectoryEvidence({frames:60,metrics:{...metrics,...changes},issues:[{...issue,...override}]});
  assert.deepEqual(read(),{error:.10376,start:13,measured:60,limit:.05});
  assert.equal(trajectoryEvidence({frames:60,metrics:{},issues:[]}),null);
  assert.deepEqual(trajectoryEvidence({frames:60,metrics:{trajectoryErrorMetres:0,trajectoryMeasuredFrames:1,trajectoryPeakFrame:0},
    issues:[]}),{error:0,start:0,measured:1,limit:undefined});
  for (const changes of [{trajectoryErrorMetres:-1},{trajectoryPeakFrame:60},{trajectoryMeasuredFrames:61},
    {trajectoryPeakFrame:null,trajectoryMeasuredFrames:0,trajectoryErrorMetres:null}]) assert.deepEqual(read(changes),{missing:true});
  for (const changes of [{frames:[12,14]},{frames:[13,15]},{action:'missing_evidence'},{value:.1},{limit:.12}]) {
    assert.deepEqual(read({},changes),{missing:true});
  }
});

test('carried object evidence distinguishes unmeasured, zero, frame and between-frame peaks',async()=>{
  const {propEvidence}=await anatomy;
  const metrics={carriedBoxPenetrationMetres:.035,carriedBoxMeasuredFrames:20,
    carriedBoxPeakFrame:18,carriedBoxPeakFraction:.375,carriedBoxObstacle:1};
  const read=extra=>propEvidence({frames:20,metrics:{...metrics,...extra}});
  assert.deepEqual(read(),{loss:.035,start:18,end:20,fraction:.375,obstacle:1});
  assert.deepEqual(read({carriedBoxPeakFrame:19,carriedBoxPeakFraction:0}),{loss:.035,start:19,end:20,fraction:0,obstacle:1});
  assert.equal(propEvidence({metrics:{}}),null);
  assert.deepEqual(read({carriedBoxPenetrationMetres:0}),{loss:0});
  for (const patch of [{carriedBoxPenetrationMetres:null},{carriedBoxMeasuredFrames:0},{carriedBoxMeasuredFrames:21},
    {carriedBoxPeakFrame:19},{carriedBoxPeakFraction:1},{carriedBoxPeakFraction:-.001},
    {carriedBoxObstacle:0},{carriedBoxObstacle:25}]) assert.deepEqual(read(patch),{missing:true});
});

test('motion cards report simultaneous failures and distinguish audition findings from approval',async()=>{
  const {hyperlinkSummary}=await import(pathToFileURL(path.join(root,'js/chat-render-primitives.js')).href);
  const link={schema:'ruyi.hyperlink.v1',profile:'motion',state:'done',operation:'motion_analyze',artifacts:[],
    delivery:'space_unmet',checks:[{name:'biomechanics_limits',status:'failed'},{name:'space_constraints',status:'failed'},
      {name:'scene_constraints',status:'inconclusive'}]};
  const labels=hyperlinkSummary('toolbox_kimodo__motion_analyze',{ok:true,rlink:link},key=>key);
  assert.ok(labels.includes('hl.bodyUnmet') && labels.includes('hl.spaceUnmet') && labels.some(k=>k.includes('hl.scene')));
  const trial={...link,operation:'motion_audition',checks:[],delivery:null,audition:{reviewRequired:true,count:4,eligibleCount:1}};
  assert.deepEqual(hyperlinkSummary('toolbox_kimodo__motion_audition',{ok:true,rlink:trial},key=>key),['hl.trialCount']);
  Object.assign(trial.audition,{intent:'turn',recommendedIndex:null});
  assert.deepEqual(hyperlinkSummary('toolbox_kimodo__motion_audition',{ok:true,rlink:trial},key=>key),['hl.trialCount','hl.cueNoPick']);
  trial.audition.eligibleCount=5;
  assert.deepEqual(hyperlinkSummary('toolbox_kimodo__motion_audition',{ok:true,rlink:trial},key=>key),[]);
});

const preflight=import(pathToFileURL(path.join(root,'js/hyperlink-brief-model.js')).href);
test('preflight carries only known numeric constraints, an explicit take and the original zero caps',async()=>{
  const {briefParams,briefConstraints,defaultBudget}=await preflight;
  const valid={activity:'stop',style:'neutral',seconds:2.25,samples:2,steps:24,query:'  abc ',constrained:true,
    budget:{...defaultBudget,generations:0,frameSteps:0},ref:item.ref,loopMode:'travel',skeleton:'somaskel77',
    constraints:JSON.stringify({groundMetres:0,scene:[{mode:'contact',joint:'left-foot',position:[0,0,.2]}],
      space:[{mode:'inside',joint:'body',boxMin:[-1,-1,-1],boxMax:[1,2,1],radiusMetres:.06}],
      biomechanics:{limits:[{metric:'trunkLean',kind:'hard',maxDegrees:45}]}})};
  const body=briefParams({...valid,arguments:{tool:'test'},expectedRevision:3});
  assert.equal(body.query,'abc');
  assert.equal(body.groundMetres,0);
  assert.equal(body.budget.generations,0);
  assert.equal(body.budget.frameSteps,0);
  assert.deepEqual(body.refs,[item.ref]);
  assert.equal(body.space[0].mode,'inside');
  assert.equal(body.biomechanics.limits[0].maxDegrees,45);
  assert.equal('arguments' in body || 'expectedRevision' in body || 'constraints' in body,false);
  for (const invalid of [{activity:'unsupported'},{style:'other'},{seconds:.99},{seconds:10.01},{steps:0},{steps:1001},
    {samples:1.5},{samples:9},{query:'x'.repeat(129)},{budget:{...defaultBudget,frameSteps:3600001}},
    {budget:{...defaultBudget,auditions:9}},{ref:'rlink:bad:1'},{skeleton:'local/path'},{loopMode:'other'}]) {
    assert.equal(briefParams({...valid,...invalid}),null);
  }
  for (const raw of ['{"__proto__":{"tool":"x"}}','{"arguments":{}}','{"groundMetres":1e900}','{"space":[]}',
    '{"limits":{"path":"test"}}','{"biomechanics":{"limits":[{"kind":"hard","metric":"path","maxDegrees":2}]}}',
    '{"limits":{"maxPenetrationMetres":-1}}','{"biomechanics":{"limits":[{"kind":"hard","metric":"trunkLean","maxDegrees":200}]}}',
    '{"space":[{"mode":"reach","joint":"body","position":[0,0,0]}]}',
    '{"scene":[{"mode":"contact","joint":"left-hand","position":[0,0,1],"boxMin":false}]}',
    '{"space":[{"mode":"inside","joint":"body","boxMin":[1],"boxMax":[1,2,3]}]}','[1]','invalid',' '.repeat(16385)]) {
    assert.equal(briefConstraints(raw),null);
  }
});

test('purpose-specific fields validate ordered paths, targets, fixed anchors, grips and loop criteria',async()=>{
  const {briefParams,briefConstraints,defaultBudget,purposes}=await preflight;
  const target={joint:'left-hand',frame:20,position:[-.3,1,.5],falloffFrames:1,toleranceMetres:.015};
  const fixed={joint:'left-hand',anchor:[-.2,1.5,.2],maxMetres:.65};
  const path=[{frame:0,x:0,z:0},{frame:59,x:0,z:2}];
  const criteria={framesMin:60,framesMax:60,speedMin:.3,speedMax:3,pathMinMetres:1,pathMaxMetres:3,
    turnMinDegrees:-20,turnMaxDegrees:20,displacementMinMetres:1,riseMinMetres:-.5,riseMaxMetres:.5,
    maxLoopContactMismatch:2,grip:{distanceMetres:.4,toleranceMetres:.03,startFrame:19,endFrame:23}};
  const vals={activity:'walk',style:'neutral',seconds:2,samples:2,steps:24,query:'',constrained:false,
    loopMode:'travel',skeleton:'somaskel77',budget:defaultBudget,
    constraints:JSON.stringify({targets:[target],fixedReach:[fixed],rootPath:path,criteria})};
  for (const purpose of purposes) {
    const brief=briefParams({...vals,purpose});
    assert.equal(brief.purpose??'general',purpose);
    assert.deepEqual(brief.criteria,criteria);
    assert.deepEqual(brief.rootPath,path);
  }
  for (const change of [{loopMode:''},{purpose:'unknown'},{lockFeet:'yes'},{skeleton:'arbitrary'},
    {seconds:1.99},{constraints:'{"device":"auto"}'}]) assert.equal(briefParams({...vals,...change}),null);
  for (const obj of [{rootPath:path.toReversed()},{rootPath:[path[0],path[0]]},{rootPath:[path[0],{...path[1],y:2}]},
    {targets:[target,target]},{targets:[{...target,position:[1,2]}]},{targets:[{...target,falloffFrames:0}]},
    {fixedReach:[{...fixed,anchor:null}]},{fixedReach:[{...fixed,maxMetres:11}]},
    {criteria:{...criteria,speedMin:5}},{criteria:{...criteria,grip:{...criteria.grip,toleranceMetres:2}}},
    {criteria:{...criteria,framesMax:10.5}},{criteria:{...criteria,maxLoopContactMismatch:5}}]) {
    assert.equal(briefConstraints(JSON.stringify(obj),2,'travel'),null);
  }
});

test('a reference must be a different, integrity-checked master on a compatible skeleton',async()=>{
  const {referenceSource,referenceProblem,referenceProof,briefParams,defaultBudget}=await preflight;
  const clip={...item,skeleton:'somaskel77',fidelity:'generated',checks:[{name:'artifact_integrity',status:'passed'}]};
  const source=referenceSource(clip);
  const other={...clip,ref:'rlink:'+run+':2',sha256:'b'.repeat(64)};
  const proof={ref:source.ref,sha256:source.sha256,frames:source.frames,advisoryOnly:true};
  assert.equal(referenceProblem(source,other,''),'');
  assert.equal(referenceProblem(source,{...other,ref:item.ref},''),'duplicate_reference');
  assert.equal(referenceProblem(source,{...other,sha256:item.sha256},''),'duplicate_reference');
  assert.equal(referenceProblem(source,{...other,skeleton:'smplx22'},''),'skeleton_mismatch');
  assert.equal(referenceProblem(source,null,'smplx22'),'skeleton_mismatch');
  assert.equal(referenceProof({reference:proof},source),true);
  assert.equal(referenceProof({stage:'blocked'},source),true);
  assert.equal(referenceProof({stage:'audition'},source),false);
  assert.equal(referenceProof({reference:proof},null),false);
  for (const patch of [{ref:other.ref},{sha256:other.sha256},{frames:99},{advisoryOnly:false}]) {
    assert.equal(referenceProof({reference:{...proof,...patch}},source),false);
  }
  for (const patch of [{skeleton:'g1skel34'},{frames:2},{frames:3601},{fps:60},{role:'preview'},
    {checks:[]},{checks:[{name:'artifact_integrity',status:'failed'}]},{fidelity:'estimated'}]) {
    assert.equal(referenceSource({...clip,...patch}),null);
  }
  for (const fidelity of ['generated','native_skeleton','retargeted']) {
    assert.equal(referenceSource({...clip,fidelity}).ref,clip.ref);
  }
  const fields={activity:'walk',style:'neutral',seconds:2,samples:1,steps:24,query:'',constraints:'',
    ref:other.ref,referenceRef:item.ref,budget:defaultBudget,constrained:false};
  assert.equal(briefParams(fields).referenceRef,item.ref);
  for (const patch of [{referenceRef:other.ref},{referenceRef:'untrusted'},{skeleton:'g1skel34'}]) {
    assert.equal(briefParams({...fields,...patch}),null);
  }
});

test('a preflight shortlist cannot swap, duplicate or prematurely clear a candidate',async()=>{
  const {shortlistValid}=await preflight;
  const hit={ref:item.ref,sha256:item.sha256,candidate:1,frames:item.frames,fps:item.fps,previews:1,verified:false};
  const other={...hit,ref:'rlink:'+run+':2',sha256:'b'.repeat(64),candidate:2};
  assert.equal(shortlistValid([hit],item,other),true);
  assert.equal(shortlistValid([other],item),false);
  assert.equal(shortlistValid([hit,other]),true);
  assert.equal(shortlistValid([hit,{...other,sha256:hit.sha256}]),false);
  assert.equal(shortlistValid([hit],null,{...other,sha256:item.sha256}),false);
  assert.equal(shortlistValid([other],null,other),false);
  for (const patch of [{sha256:other.sha256},{sha256:undefined},{ref:'other'},{candidate:2},{candidate:undefined},
    {verified:true},{previews:-1},{frames:item.frames+1},{fps:60}]) {
    assert.equal(shortlistValid([{...hit,...patch}],item),false);
  }
});

test('carried boxes accept only bounded geometry and positive time windows',async()=>{
  const {briefConstraints}=await preflight;
  const obstacle={boxMin:[-.3,0,.5],boxMax:[.7,1,2]};
  const box={anchor:'both-hands',sizeMetres:[.45,.35,.3],offsetMetres:[0,-.1,.1],startFrame:0,endFrame:60,
    toleranceMetres:.012,obstacles:[obstacle]};
  const parse=patch=>briefConstraints(JSON.stringify({criteria:{carriedBox:{...box,...patch}}}),2);
  assert.deepEqual(parse().criteria.carriedBox,box);
  for (const patch of [{anchor:'head'},{sizeMetres:[0,1,1]},{sizeMetres:[1,1,10.001]},{offsetMetres:[1,1,-10.1]},
    {startFrame:60},{startFrame:3.4},{endFrame:9601},{toleranceMetres:.251},{rotate:true},{obstacles:[]},
    {obstacles:Array(25).fill(obstacle)},{obstacles:[{...obstacle,boxMax:[-.3,1,2]}]},
    {obstacles:[{...obstacle,source:'file'}]}]) assert.equal(parse(patch),null);
});

test('grip checks preserve missing evidence, measured zero and both sides of an interpolated peak',async()=>{
  const {gripEvidence}=await anatomy;
  const metrics={gripErrorMetres:1.11623,gripPeakFrame:0,gripPeakFraction:.647528};
  const issue={metric:'grip',action:'review_grip',value:1.11623,limit:.33958,frames:[0,2]};
  const read=(patch={},issues=[issue])=>gripEvidence({frames:3,metrics:{...metrics,...patch},issues});
  assert.deepEqual(read(),{error:1.11623,start:0,end:2,fraction:.647528,limit:.33958});
  assert.equal(read({gripPeakFraction:undefined,gripErrorMetres:0},[]).error,0);
  assert.equal(read({gripPeakFraction:0,gripErrorMetres:.3},[]).end,1);
  assert.equal(read({gripErrorMetres:null,gripPeakFrame:null,gripPeakFraction:null},[]).missing,true);
  for(const patch of [{gripPeakFrame:2},{gripErrorMetres:0},{gripPeakFraction:1},{gripPeakFraction:null},{gripPeakFraction:-1}]) {
    assert.equal(read(patch).missing,true);
  }
  assert.equal(read({},[{...issue,frames:[0,1]}]).missing,true);
});

test('optional numerical criteria accept percentages locally and reject ambiguous advanced settings',async()=>{
  const {briefParams,briefConstraints,defaultBudget,cueConstraints}=await preflight;
  const fields={activity:'stop',style:'neutral',seconds:2,samples:2,steps:24,query:'',constraints:'',
    cues:{startSpeedMin:1,endSpeedMax:.5,brakingMinFraction:70},budget:defaultBudget,constrained:false};
  const wanted={startSpeedMin:1,endSpeedMax:.5,brakingMinFraction:.7};
  assert.deepEqual(briefParams(fields).criteria,wanted);
  assert.deepEqual(briefParams({...fields,constraints:'{"criteria":{"brakingMinFraction":0.7,"framesMin":3}}'}).criteria,{...wanted,framesMin:3});
  assert.equal(briefParams({...fields,constraints:'{"criteria":{"brakingMinFraction":0.8}}'}),null);
  assert.equal(briefParams({...fields,activity:'idle'}),null);
  assert.equal(briefParams({...fields,cues:{}}).criteria,undefined);
  assert.deepEqual(cueConstraints('slide',{sidewaysMinFraction:81.5}),{sidewaysMinFraction:.815});
  assert.deepEqual(cueConstraints('turn',{absTurnMinDegrees:0}),{absTurnMinDegrees:0});
  assert.deepEqual(cueConstraints('jump',{apexMinMetres:.2}),{apexMinMetres:.2});
  assert.deepEqual(cueConstraints('walk',{forwardMinFraction:-100,forwardMaxFraction:-75}),
    {forwardMinFraction:-1,forwardMaxFraction:-.75});
  assert.deepEqual(cueConstraints('general',{forwardMaxFraction:0}),{forwardMaxFraction:0});
  assert.equal(cueConstraints('turn',{forwardMaxFraction:-10},{forwardMinFraction:0}),null);
  assert.equal(cueConstraints('stop',{forwardMinFraction:-101}),null);
  assert.equal(cueConstraints('walk',{forwardMinFraction:0,forwardMaxFraction:-1}),null);
  assert.equal(briefParams({...fields,cues:{forwardMinFraction:70}}).criteria.forwardMinFraction,.7);
  assert.equal(briefConstraints('{"criteria":{"forwardMinFraction":-0.75,"forwardMaxFraction":0}}').criteria.forwardMaxFraction,0);
  assert.equal(briefConstraints('{"criteria":{"forwardMinFraction":0.75,"forwardMaxFraction":0}}'),null);
  for (const invalid of [{brakingMinFraction:101},{startSpeedMin:NaN},{endSpeedMax:-.001},{startSpeedMin:'3'},{other:true}]) {
    assert.equal(briefParams({...fields,cues:invalid}),null);
  }
  for (const criteria of [{brakingMinFraction:70},{startSpeedMin:1001},{endSpeedMax:-1},{sidewaysMinFraction:1.01},
    {apexMinMetres:1001},{absTurnMinDegrees:36001}]) assert.equal(briefConstraints(JSON.stringify({criteria})),null);
});

test('horizontal path guidance is separate from key and per-frame acceptance, with a shared coordinate model',async()=>{
  const {briefParams,briefConstraints,defaultBudget,routeSettings}=await preflight;
  const route={fromX:0,fromZ:0,toX:1,toZ:2,mode:'guide'};
  const rootPath=[{frame:0,x:0,z:0},{frame:59,x:1,z:2}];
  const fields={activity:'walk',style:'neutral',seconds:2,samples:2,steps:24,query:'',constraints:'',
    budget:defaultBudget,constrained:false};
  const read=changes=>briefParams({...fields,route:{...route,...changes}});
  assert.deepEqual(routeSettings(route,2),{rootPath});
  assert.deepEqual(routeSettings({...route,mode:'off'},2),{});
  assert.equal(read().pathToleranceMetres,undefined);
  const keys=read({mode:'keys',toleranceCm:0});
  assert.equal(keys.pathToleranceMetres,0);
  const linear=read({mode:'linear',viaX:1,viaZ:.5,toleranceCm:5});
  assert.deepEqual(linear.rootPath,[rootPath[0],{frame:29,x:1,z:.5},rootPath[1]]);
  assert.equal(linear.pathMode,'linear');
  assert.equal(linear.pathToleranceMetres,.05);
  assert.equal('route' in linear || 'toleranceCm' in linear,false);
  for (const changes of [{fromX:10001},{toZ:NaN},{viaX:0},{viaZ:0},{mode:'linear'},{mode:'keys',toleranceCm:-.01},
    {mode:'keys',toleranceCm:100001},{mode:'unsupported'}]) assert.equal(read(changes),null);
  const trajectoryXZ={points:rootPath,mode:'keys',toleranceMetres:.05};
  const parse=obj=>briefConstraints(JSON.stringify(obj),2);
  const criteria={trajectoryXZ};
  assert.deepEqual(parse({criteria,rootPath,pathToleranceMetres:.05}).criteria,criteria);
  assert.ok(parse({criteria:{trajectoryXZ:{...trajectoryXZ,points:[rootPath[1]]}}}));
  for (const obj of [{criteria,rootPath,pathToleranceMetres:.051},{criteria,rootPath,pathMode:'linear',pathToleranceMetres:.05},
    {criteria,rootPath:[rootPath[0],{...rootPath[1],z:3}]},{pathToleranceMetres:0},{rootPath,pathMode:'keys'},
    {rootPath:[rootPath[0]]},{rootPath,pathToleranceMetres:null},{rootPath,pathToleranceMetres:1001}]) {
    assert.equal(parse(obj),null);
  }
  for(const patch of [{points:[]},{points:[rootPath[0],rootPath[0]]},{points:[{...rootPath[1],frame:60}]},
    {points:[{...rootPath[0],y:0}]},{mode:'other'},{toleranceMetres:-1},{device:'unsafe'}]) {
    assert.equal(parse({criteria:{trajectoryXZ:{...trajectoryXZ,...patch}}}),null);
  }
  assert.equal(routeSettings(route,2,{criteria}),null);
  assert.ok(routeSettings({...route,mode:'keys',toleranceCm:5},2,{criteria}));
});

test('compute presets derive temporary ceilings from the original limits without re-enabling disabled work',async()=>{
  const {defaultBudget,presetLimits}=await preflight;
  const manual={samples:4,budget:{...defaultBudget,repairs:0,reviews:0,frameSteps:571}};
  const copy=structuredClone(manual);
  assert.deepEqual(presetLimits('stock',manual),{samples:1,budget:{generations:0,candidates:0,repairs:0,reviews:0,auditions:1,frameSteps:0}});
  assert.deepEqual(presetLimits('one',manual),{samples:1,budget:{generations:1,candidates:1,repairs:0,reviews:0,auditions:2,frameSteps:571}});
  assert.deepEqual(presetLimits('custom',manual),copy);
  assert.deepEqual(copy,manual);
  const zero={samples:2,budget:{generations:0,candidates:0,repairs:0,reviews:0,auditions:0,frameSteps:0}};
  for (const mode of ['stock','one']) assert.deepEqual(presetLimits(mode,zero).budget,zero.budget);
  for (const options of [{...manual,samples:0},{...manual,budget:{...manual.budget,reviews:-1}},
    {...manual,budget:{...manual.budget,frameSteps:NaN}},{samples:1}]) assert.equal(presetLimits('stock',options),null);
  assert.equal(presetLimits('other',manual),null);
});

test('copy allowlist rechecks the master and builds reports only from safe labels and bounded numbers',async()=>{
  const {projectCopyText,defaultBudget}=await preflight;
  const ref={kind:'ref',item,ref:item.ref,sha256:item.sha256};
  assert.equal(projectCopyText(ref),item.ref);
  for (const change of [{kind:'arbitrary'},{sha256:'d'.repeat(64)},{item:{...item,role:'source'}},
    ...['C:/Private/example','file:///tmp/input','rlink:00:1',item.ref+'/file',item.ref+'\n'].map(path=>({item:{...item,ref:path},ref:path}))]) {
    assert.equal(projectCopyText({...ref,...change}),null);
  }
  const secret='never-export-this';
  const label=(key,values)=>key+' '+Object.values(values||{}).join(' ');
  const limits={...defaultBudget,frameSteps:2880};
  const request={activity:'walk',query:secret,criteria:{private:secret},steps:24,samples:2,budget:defaultBudget};
  const data={stage:'audition',briefId:'f'.repeat(64),matches:[{path:secret,ref:item.ref}],executed:false,
    reasons:['verify_existing',secret],next:{arguments:{value:secret}},
    estimate:{unit:'frame_steps',frames:60,steps:24,candidates:2,frameSteps:2880,previewCap:1,providerTokens:null},
    budget:{limits,used:Object.fromEntries(Object.keys(limits).map(k=>[k,0]))}};
  const source={kind:'brief',data,request};
  const content=projectCopyText(source,label);
  assert.ok(content.includes('2880') && content.includes('activity.walk') && content.includes('briefReason.verify_existing'));
  for (const deny of [secret,data.briefId,item.ref,item.sha256]) assert.equal(content.includes(deny),false);
  for (const change of [{kind:'unknown'},{request:{...request,activity:secret}},{data:{...data,stage:secret}},
    {data:{...data,executed:true}},{data:{...data,estimate:{...data.estimate,frameSteps:secret}}}]) {
    assert.equal(projectCopyText({...source,...change},label),null);
  }
});

test('preflight projections reject active execution, changed budgets and malformed workload arithmetic',async()=>{
  const {defaultBudget,checkedBrief}=await preflight;
  const limits={...defaultBudget,frameSteps:2880};
  const request={steps:24,samples:2,budget:defaultBudget};
  const valid={briefId:'f'.repeat(64),executed:false,stage:'audition',matches:[],reasons:['verify_existing'],
    budget:{limits,used:Object.fromEntries(Object.keys(limits).map(k=>[k,0]))},
    estimate:{unit:'frame_steps',frames:60,candidates:2,steps:24,frameSteps:2880,previewCap:1,providerTokens:null}};
  assert.ok(checkedBrief(valid,request));
  for (const [key,stage] of [['generations','generate'],['auditions','audition'],['repairs','repair'],['reviews','review']]) {
    const noMore={...valid.budget,limits:{...limits,[key]:0}};
    assert.equal(checkedBrief({...valid,stage,budget:noMore},null),false);
  }
  const zero={...valid,budget:{...valid.budget,limits:{...limits,generations:0}},
    estimate:{...valid.estimate,candidates:0,frameSteps:0}};
  assert.equal(checkedBrief(zero,null),true);
  assert.equal(checkedBrief({...zero,stage:'generate'},null),false);
  for (const patch of [{executed:true},{briefId:'old'},{stage:'dispatch'},{reasons:undefined},{matches:null},
    {budget:{limits:{...limits,generations:2},used:valid.budget.used}},{budget:{limits,used:{}}},
    ...[{providerTokens:0},{frames:61},{frameSteps:0},{candidates:3,frameSteps:4320},{steps:48,frameSteps:5760},
      {unit:'tokens'},{previewCap:-1}].map(p=>({estimate:{...valid.estimate,...p}}))]) {
    assert.equal(checkedBrief({...valid,...patch},request),false);
  }
});

test('footfall evidence distinguishes sparse samples, estimated zero and cross-boundary events',async()=>{
  const {footfalls}=await anatomy;
  const metrics={steps:0,stepSupportStatus:'estimated',stepFrames:[]};
  assert.equal(footfalls(metrics,0,60).n,0);
  assert.equal(footfalls({...metrics,steps:null,stepSupportStatus:'sparse'},0,60).n,null);
  assert.equal(footfalls({},0,60),null);
  const crossing={...metrics,steps:3,stepFrames:[30,42,59],stepContext:'source_2off_2on_v1'};
  assert.deepEqual(footfalls(crossing,30,60,120).events,crossing.stepFrames);
  assert.equal(footfalls(crossing,30,60,60),false);
  assert.equal(footfalls(crossing,30,60),false);
  for (const change of [{stepFrames:[30,30,50]},{stepFrames:[30,29,59]},{stepFrames:[30,35,60]},
    {steps:4},{steps:null},{stepContext:undefined},{stepSupportStatus:'unavailable'}]) {
    assert.equal(footfalls({...crossing,...change},30,60,120),false);
  }
  assert.equal(footfalls({...metrics,steps:20,stepFrames:Array.from({length:12},(_,i)=>i+3)},0,90).n,20);
});

test('phase impressions can block a recommendation without rewriting independent hard checks',async()=>{
  const {auditionEvidence,cueSignals,gestureEvidence}=await anatomy;
  const signals={...Object.fromEntries(cueSignals.map(k=>[k,0])),supportStatus:'estimated'};
  const intent={activity:'idle',status:'supported',score:99,signals,reasons:['quiet_root']};
  const metrics={peakFrame:16,holdFrames:10,maxHeight:.52,maxForward:.41,maxReach:.9,heightDrop:-.12,lateralSpan:.6,reversals:4,handUp:null};
  const gesture={kind:'wave',hand:'left',status:'supported',reason:'lateral_reversals',metrics};
  const a={index:1,startFrame:0,endFrame:30,checks:{criteria:'passed'},status:'passed',
    metrics:{steps:0,stepSupportStatus:'estimated',stepFrames:[]},issueCount:0,issues:[],intent,gesture};
  const b={index:2,startFrame:30,endFrame:60,checks:{},status:'measured',metrics:{},issueCount:0,issues:[],
    gesture:{kind:'look-up',hand:null,status:'supported',reason:'head_pitch',metrics:{peakFrame:37,holdFrames:5,peakPitchDegrees:23}}};
  const candidate={index:1,eligible:true,status:'passed',checks:{phases:'passed'},score:80,issueCount:0,issues:[],
    sha256:item.sha256,ref:item.ref,frames:60,phaseIntentStatus:'supported',phaseGestureStatus:'supported',phases:[a,b]};
  const r={schema:'ruyi.motion.audition.v1',count:1,eligibleCount:1,status:'passed',recommendedIndex:1,phaseCount:2,
    reviewRequired:true,phasesSha256:'2'.repeat(64),candidates:[candidate]};
  assert.equal(auditionEvidence(r),r);
  const wrongHand={...gesture,status:'conflict',reason:'opposite_hand'};
  const conflicting={...candidate,phaseGestureStatus:'conflict',phases:[{...a,gesture:wrongHand},b]};
  assert.equal(auditionEvidence({...r,candidates:[conflicting]}),null);
  assert.ok(auditionEvidence({...r,recommendedIndex:null,candidates:[conflicting]}));
  const unavailable={kind:'look-up',hand:null,status:'inconclusive',reason:'head_orientation_unknown',metrics:{}};
  assert.ok(gestureEvidence(unavailable,30,60,60));
  assert.equal(gestureEvidence({...unavailable,metrics:{peakFrame:0}},30,60,60),null);
  const stopHand={kind:'stop-hand',hand:'right',status:'supported',reason:'sustained_raise',metrics:{
    peakFrame:270,holdFrames:27,reversals:0,maxHeight:-.110352,maxForward:.816494,maxReach:.978934,
    heightDrop:.101222,lateralSpan:.1903,handUp:.606138}};
  assert.equal(gestureEvidence(stopHand,240,300,300),stopHand);
  assert.equal(gestureEvidence({...stopHand,metrics:{...stopHand.metrics,handUp:1.1}},240,300,300),null);
  for (const patch of [{hand:null},{kind:'other'},{reason:'head_pitch'},{metrics:{...metrics,peakFrame:30}},
    {metrics:{...metrics,holdFrames:31}},{metrics:{...metrics,maxReach:-.5}},{metrics:{...metrics,reversals:1.1}}]) {
    assert.equal(gestureEvidence({...gesture,...patch},0,30,60),null);
  }
  for (const patch of [{intent:'walk'},{phasesSha256:null},{phaseCount:1},{phaseCount:3},
    ...[{phaseGestureStatus:'weak'},{phaseIntentStatus:'conflict'},{checks:{phases:'failed'}},
      {phases:[b,a]},{phases:[a,{...b,startFrame:29}]},{phases:[a,{...b,endFrame:61}]},
      {phases:[a,{...b,metrics:{trajectoryPeakFrame:6}}]}].map(v=>({candidates:[{...candidate,...v}]}))]) {
    assert.equal(auditionEvidence({...r,...patch}),null);
  }
});

test('a missing tail is explicit and issue ranges cannot escape their phase',async()=>{
  const {auditionEvidence}=await anatomy;
  const issue={phaseIndex:2,metric:'phaseWindow',value:null,frames:null,action:'missing_evidence'};
  const p={index:1,startFrame:0,endFrame:30,checks:{criteria:'passed'},status:'passed',issueCount:0,issues:[],metrics:{}};
  const q={index:2,startFrame:30,endFrame:60,checks:{criteria:'inconclusive'},status:'inconclusive',issueCount:1,issues:[issue],metrics:{}};
  const c={index:1,eligible:false,status:'inconclusive',checks:{phases:'inconclusive'},score:null,issueCount:1,issues:[issue],
    sha256:item.sha256,frames:50,phases:[p,q]};
  const r={schema:'ruyi.motion.audition.v1',count:1,eligibleCount:0,status:'inconclusive',recommendedIndex:null,phaseCount:2,
    reviewRequired:true,phasesSha256:'2'.repeat(64),candidates:[c]};
  assert.ok(auditionEvidence(r));
  for (const patch of [{phaseIndex:3},{frames:[49,51]},{frames:[0,1]},{frames:[30,31]}]) {
    const changed={...issue,...patch};
    assert.equal(auditionEvidence({...r,candidates:[{...c,issues:[changed],phases:[p,{...q,issues:[changed]}]}]}),null);
  }
});

const sequence=import(pathToFileURL(path.join(root,'js/hyperlink-sequence-model.js')).href);
const dialogue=import(pathToFileURL(path.join(root,'js/hyperlink-dialogue-model.js')).href);

test('timed beats retain the project origin, a lead-in, handedness and the single-step check',async()=>{
  const {beatEdges,checkedBeats,beatDraft}=await dialogue;
  const {sequenceRequest}=await sequence;
  const head={revision:7};
  const layer={index:2,ref:item.ref,sha256:item.sha256,type:'subtitle',precision:'cue',atMs:400,inMs:200,outMs:6300,
    sourceWindowMs:[200,6300],cues:[[1000,1500],[2200,3500],[4800,6000]].map(([start,end],index)=>
      ({index,startMs:start+200,endMs:end+200,sourceStartMs:start,sourceEndMs:end,text:'private text'}))};
  const input={mode:'dialogue',cueLayer:2,startMs:200,beats:[
    {cueIndex:0,edge:'start',offsetMs:0,action:'stop-hand',hand:'left'},
    {cueIndex:1,edge:'start',offsetMs:-10,action:'step'},
    {cueIndex:1,edge:'end',offsetMs:15,action:'lower-hand'},
    {cueIndex:2,edge:'start',action:'look-up'}]};
  const phases=[{activity:'idle',seconds:1},{activity:'interaction',gesture:'stop-hand',hand:'left',seconds:1.2},
    {activity:'walk',seconds:1.3,criteria:{stepsMin:1,stepsMax:1}},
    {activity:'interaction',gesture:'lower-hand',hand:'right',seconds:1.3},
    {activity:'interaction',gesture:'look-up',seconds:1.2}];
  const budget={auditions:1,candidates:0,generations:0,reviews:0,repairs:0,frameSteps:0};
  const brief={phases,budget,transition:5,criteria:{stepsMin:1,stepsMax:1}};
  const beats=[
    {...input.beats[0],cueMs:1200,targetMs:1200,sourceFrame:30,endFrame:66,errorMs:0},
    {...input.beats[1],cueMs:2400,targetMs:2390,sourceFrame:66,endFrame:105,errorMs:10},
    {...input.beats[2],hand:'right',cueMs:3700,targetMs:3715,sourceFrame:105,endFrame:144,errorMs:-15},
    {...input.beats[3],offsetMs:0,cueMs:5000,targetMs:5000,sourceFrame:144,endFrame:180,errorMs:0}];
  const out={mode:'dialogue',cueLayer:2,cueRef:layer.ref,cueSha256:layer.sha256,precision:'cue',startMs:200,endMs:6200,
    frames:180,beats,brief,revision:7,latestRevision:7};
  const check=(patch={},ask=input,s=layer)=>checkedBeats({...out,...patch},head,s,ask);
  assert.deepEqual(beatEdges(layer).map(e=>e.cueMs),[1200,1700,2400,3700,5000,6200]);
  assert.deepEqual(beatEdges({...layer,inMs:1100,outMs:5500}).map(e=>e.cueMs),[800,1500,2800,4100]);
  assert.equal(beatEdges({...layer,cues:[layer.cues[0],layer.cues[0]]}).length,0);
  const result=check({brief:{...brief,next:'private',query:'private'},next:{arguments:'private'}});
  const draft=beatDraft(result);
  assert.equal(draft.fields.effort,'stock');
  assert.equal(draft.fields.auditions,1);
  assert.equal(draft.drafts.beats[2].stepsMin,1);
  assert.deepEqual(result.beats.map(b=>b.errorMs),[0,10,-15,0]);
  const base={...draft.fields,phases:draft.drafts.beats,steps:24,style:'neutral',
    caps:{auditions:draft.fields.auditions},skeleton:'somaskel77',samples:1,query:''};
  const converted=sequenceRequest(base).brief;
  assert.deepEqual(converted.phases,phases);
  const revised=phases.map((p,i)=>i===2?{...p,activity:'step'}:p);
  const stepResult=check({brief:{...brief,phases:revised}});
  assert.equal(stepResult.phases[2].activity,'step');
  assert.deepEqual(sequenceRequest({...base,phases:stepResult.phases}).brief.phases,revised);
  assert.equal(check({brief:{...brief,phases:revised.map((p,i)=>i===2?{...p,criteria:{stepsMin:0,stepsMax:1}}:p)}}),null);
  assert.deepEqual(converted.budget,budget);
  assert.deepEqual(converted.criteria,brief.criteria);
  assert.equal(check({brief:{...brief,criteria:undefined}}),null);
  assert.equal(check({brief:{...brief,criteria:{stepsMin:1,stepsMax:3}}}),null);
  assert.equal(sequenceRequest({...base,wholeStepsMin:2}).error,'beatStepsError');
  assert.equal(sequenceRequest({...base,wholeStepsMax:1.5}).error,'beatStepsError');
  const raised=sequenceRequest({...base,wholeStepsMax:3}).brief;
  assert.deepEqual(raised.criteria,{stepsMin:1,stepsMax:3});
  assert.deepEqual(raised.phases[2].criteria,{stepsMin:1,stepsMax:1});
  assert.deepEqual(sequenceRequest({...base,wholeStepsMin:undefined}).brief.criteria,{stepsMax:1});
  assert.equal(sequenceRequest({...base,wholeStepsMin:undefined,wholeStepsMax:undefined}).brief.criteria,undefined);
  draft.drafts.beats[0].seconds=8;
  assert.equal(result.phases[0].seconds,1);
  assert.doesNotMatch(JSON.stringify(draft),/private|next|arguments/);
  for (const [type,precision] of [['transcript','chunk'],['audio','energy']]) {
    assert.equal(check({precision},input,{...layer,type,precision}).precision,precision);
  }
  for (const patch of [{revision:6},{latestRevision:8},{mode:'events'},{precision:'chunk'},{cueLayer:1},
    {cueRef:preview.ref},{cueSha256:'c'.repeat(64)},{startMs:199},{endMs:6201},{frames:181},{beats:beats.slice(1)},
    {brief:{...brief,phases:phases.slice(1)}},{brief:{...brief,transition:4}},
    {brief:{...brief,budget:{...budget,frameSteps:1}}},{brief:{...brief,budget:{...budget,auditions:2}}}]) {
    assert.equal(check(patch),null);
  }
  for (const patch of [{cueIndex:2},{edge:'end'},{cueMs:2360},{offsetMs:0},{targetMs:2400},{hand:'left'},
    {action:'pause'},{sourceFrame:65},{endFrame:106},{errorMs:-10}]) {
    assert.equal(check({beats:beats.map((b,i)=>i===1?{...b,...patch}:b)}),null);
  }
  for (const patch of [{criteria:{stepsMin:0,stepsMax:1}},{criteria:undefined},{seconds:1.299},
    {scene:[]},{activity:'idle'},{gesture:'wave'},{handoff:'private'}]) {
    assert.equal(check({brief:{...brief,phases:phases.map((p,i)=>i===2?{...p,...patch}:p)}}),null);
  }
  assert.equal(check({},{...input,startMs:undefined}),null);
  assert.equal(check({},{...input,endMs:6201}),null);
  assert.equal(check({},input,{...layer,inMs:1100}),null);
  assert.equal(check({},{...input,beats:input.beats.map((b,i)=>i===3?{...b,hand:'right'}:b)}),null);
});

test('continuous takes use an absolute shared clock and charge no extra transition frames',async()=>{
  const {sequenceLayout,sequenceRequest,sequencePresets,sampleLimit}=await sequence;
  const {game,dialogue,free}=sequencePresets;
  const base={phases:game,steps:24,style:'neutral',effort:'reuse',skeleton:'somaskel77',samples:1,transition:5,query:''};
  assert.deepEqual(sequenceLayout(game).phases.map(p=>[p.startFrame,p.endFrame]),[[0,60],[60,120],[120,180],[180,255],[255,315]]);
  assert.equal(sequenceLayout(dialogue).frames,180);
  const plan=sequenceRequest({...base,query:'  stock  ',referenceRef:'private',prompt:'private',gestures:['ignored']}).brief;
  assert.equal(plan.budget.frameSteps,7560);
  assert.equal(plan.query,'stock');
  assert.doesNotMatch(JSON.stringify(plan),/private|ignored/);
  assert.equal(sequenceRequest({...base,transition:29,samples:4}).brief.budget.frameSteps,30240);
  assert.deepEqual(sequenceRequest({...base,effort:'stock',caps:{generations:3,repairs:3,reviews:3,auditions:2}}).brief.budget,
    {generations:0,candidates:0,frameSteps:0,reviews:0,repairs:0,auditions:2});
  assert.equal(sequenceRequest({...base,caps:{frameSteps:0}}).brief.budget.frameSteps,0);
  assert.equal(sequenceLayout([{...free[0],seconds:1.999},free[1]]).frames,89);
  const long=Array.from({length:3},()=>({activity:'walk',seconds:10}));
  assert.ok(sequenceRequest({...base,phases:long}).brief);
  assert.equal(sequenceRequest({...base,phases:long,caps:{reviews:4}}).brief.budget.reviews,4);
  assert.equal(sequenceRequest({...base,phases:long,caps:{reviews:5}}).error,'seqInvalid');
  assert.equal(sequenceRequest({...base,phases:long,steps:1000,samples:8}).brief.budget.frameSteps,3600000);
  const space=[{joint:'body',mode:'inside',radiusMetres:.06,boxMin:[-1,-1,-1],boxMax:[1,2,1],startFrame:45,endFrame:75}];
  const across=sequenceRequest({...base,groundMetres:0,wholeJson:JSON.stringify({space})}).brief;
  assert.deepEqual(across.space,space);
  assert.equal(across.groundMetres,0);
  for (const change of [{wholeJson:'{"prompt":"not allowed"}'},{wholeJson:'{"budget":{}}'},{groundMetres:Infinity},
      {wholeJson:JSON.stringify({space:[{...space[0],startFrame:300,endFrame:320}]})}]) {
    assert.equal(sequenceRequest({...base,...change}).error,'seqWholeCheck');
  }
  assert.equal(sequenceRequest({...base,phases:[...long,free[1]]}).error,'seqDuration');
  for (const n of [2,3,4,5,6,7,8]) assert.equal(sampleLimit(n),Math.min(8,Math.floor(24/n)));
  for (const patch of [{phases:[]},{phases:[free[0]]},{phases:[...game,...dialogue]},
    ...[{activity:'dance'},{gesture:'outside'},{seconds:.99},{seconds:10.01},{seconds:NaN}].map(p=>({phases:[{...free[0],...p},free[1]]})),
    {samples:5},{samples:1.5},{transition:0},{transition:30},{transition:1.5},{style:'invalid'},
    {query:'x'.repeat(129)},{steps:0},{steps:1001},{caps:{generations:4}},{caps:{auditions:-1}},{caps:{unknown:1}}]) {
    assert.equal(sequenceRequest({...base,...patch}).error,'seqInvalid');
  }
});

test('phase checks stay inside the authored interval and are never moved with a reordered phase',async()=>{
  const {sequenceRequest,sequencePresets}=await sequence;
  const [a,b]=sequencePresets.free;
  const base={steps:24,style:'neutral',effort:'reuse',skeleton:'somaskel77',samples:1,transition:5,query:''};
  const params=(json,other={})=>sequenceRequest({...base,phases:[a,{...b,json:JSON.stringify(json),...other}]});
  const trajectoryXZ={points:[{frame:30,x:0,z:0},{frame:59,x:0,z:2}],mode:'linear',toleranceMetres:.1};
  const valid={criteria:{trajectoryXZ,stepsMin:0,stepsMax:2,grip:{distanceMetres:.3,toleranceMetres:.1,startFrame:30,endFrame:60}}};
  const result=params(valid,{speedMin:.1,speedMax:2,gesture:'point'});
  assert.deepEqual(result.brief.phases[1],{...b,gesture:'point',hand:'right',criteria:{...valid.criteria,speedMin:.1,speedMax:2}});
  assert.equal(params({},{gesture:'point',hand:'left'}).brief.phases[1].hand,'left');
  assert.ok(!Object.hasOwn(params({},{gesture:'look-up'}).brief.phases[1],'hand'));
  assert.equal(params({},{hand:'left'}).error,'seqInvalid');
  assert.equal(params({},{gesture:'look-up',hand:'right'}).error,'seqInvalid');
  assert.equal(params({},{gesture:'wave',hand:'both'}).error,'seqInvalid');
  assert.equal(params({},{stepsMin:1.5}).error,'seqCondition');
  assert.equal(params({},{stepsMin:2,stepsMax:1}).error,'seqCondition');
  assert.deepEqual(params({},{stepsMin:0,stepsMax:2}).brief.phases[1].criteria,{stepsMin:0,stepsMax:2});
  assert.equal(sequenceRequest({...base,phases:[{...b,json:JSON.stringify(valid)},a]}).phase,0);
  for (const json of [{prompt:'private'},{rootPath:trajectoryXZ.points},{criteria:{stepsMin:.5}},
    {criteria:{stepsMax:9601}},{criteria:{stepsMin:3,stepsMax:2}},
    {criteria:{trajectoryXZ:{...trajectoryXZ,points:[{frame:29,x:0,z:1}]}}},
    {criteria:{grip:{...valid.criteria.grip,startFrame:29}}},{criteria:{grip:{...valid.criteria.grip,endFrame:61}}},
    {targets:[{joint:'left-hand',position:[0,0,0],frame:4,toleranceMetres:.02}]}]) {
    assert.deepEqual(params(json),{error:'seqCondition',phase:1});
  }
  assert.equal(params({criteria:{speedMin:.2}},{speedMin:.1}).error,'seqCondition');
  assert.equal(params({},{speedMin:.5,speedMax:.4}).error,'seqCondition');
});

test('sequence IDs, whole clip identities, per-phase reviews and budget bounds are enforced on receipt',async()=>{
  const {sequenceLayout,sequenceRequest,sequencePresets,checkedSequence}=await sequence;
  const {checkedBrief}=await preflight;
  const {checkedLookup}=await actionSet;
  const source={ref:'rlink:'+run+':1',candidate:2,sha256:'2'.repeat(64),frames:60,fps:30,skeleton:'somaskel77'};
  const base={phases:[{activity:'idle',seconds:1,gesture:'wave'},sequencePresets.free[1]],steps:24,style:'neutral',
    effort:'stock',skeleton:source.skeleton,samples:1,transition:5,query:'',source};
  const brief=sequenceRequest(base).brief;
  assert.deepEqual(brief.refs,[source.ref]);
  for (const patch of [{frames:61},{skeleton:'smplx22'},{fps:60},{ref:'private'},{sha256:'x'}]) {
    assert.equal(sequenceRequest({...base,source:{...source,...patch}}).error,'seqSourceMismatch');
  }
  assert.equal(sequenceRequest({...base,query:'stock'}).error,'seqSourceMismatch');
  const seq=sequenceLayout(brief.phases);
  seq.transition=5;
  for (const p of seq.phases) p.reviewRequired=true;
  const match={...source,verified:false,previews:1};
  const data={briefId:'d'.repeat(64),sequence:seq,step:1,executed:false,stage:'audition',matches:[match],reasons:[],
    budget:{limits:brief.budget,used:{...brief.budget,auditions:0}},
    estimate:{unit:'frame_steps',providerTokens:null,previewCap:0,steps:24,frames:60,candidates:0,frameSteps:0}};
  const id={id:data.briefId};
  assert.ok(checkedSequence(data,brief,source));
  assert.ok(checkedSequence(data,id));
  assert.ok(!checkedBrief(data));
  assert.ok(!checkedLookup(data,id.id));
  assert.ok(!checkedSequence(data,brief));
  assert.ok(!checkedSequence(data,{id:'b'.repeat(64)}));
  for (const patch of [{reviewRequired:false},{index:0},{startFrame:1},{endFrame:31},{activity:'run'},{gesture:'look-up'},{hand:'left'},{hand:undefined}]) {
    assert.ok(!checkedSequence({...data,sequence:{...seq,phases:[{...seq.phases[0],...patch},seq.phases[1]]}},brief,source));
  }
  for (const patch of [{sequence:{...seq,transition:4}},{sequence:{...seq,frames:90}},{items:[]},{executed:true},
    {stage:'generate'},{estimate:{...data.estimate,frameSteps:1}},{budget:{...data.budget,limits:{...brief.budget,reviews:1}}},
    ...[{verified:true},{ref:'rlink:'+run+':0'},{sha256:'0'.repeat(64)},{candidate:1},{frames:59},{fps:25}]
      .map(change=>({matches:[{...match,...change}]}))]) assert.ok(!checkedSequence({...data,...patch},brief,source));
});

test('preview coverage proves an ordered prefix and separates the remaining interval from manual approval',async()=>{
  const {previewCoverage}=await preflight;
  const ref='rlink:'+run+':1';
  const head={ref,startFrame:0,endFrame:240,full:false},tail={ref:'rlink:'+run+':2',startFrame:240,endFrame:315,full:false};
  const coverage={frames:315,reviewedFrames:240,full:false,pending:[{startFrame:240,endFrame:315}]};
  const data={candidate:'rlink:'+run+':0',stage:'stop',coverage,previews:[head]};
  assert.equal(previewCoverage(data,315),coverage);
  const full={...coverage,full:true,reviewedFrames:315,pending:[]};
  assert.equal(previewCoverage({...data,stage:'ready',coverage:full,previews:[head,tail]}),full);
  assert.equal(previewCoverage(data,320),false);
  for (const patch of [{stage:'ready'},{coverage:full},{coverage:{...coverage,pending:[]}},
    {coverage:{...coverage,pending:[{startFrame:241,endFrame:315}]}},
    {coverage:{...coverage,reviewedFrames:241}},{candidate:'private'},{previews:[tail,head]},
    {previews:[{...head,endFrame:242}]},{previews:[{...head,startFrame:1}]},{previews:[{...head,full:true}]}]) {
    assert.equal(previewCoverage({...data,...patch}),false);
  }
  assert.equal(previewCoverage({coverage:{scanned:12,total:36,considered:3,truncated:true}}),null);
});

test('a take with phase text and drafts renders, but a draft never reads as an accepted version',async()=>{
  const {checkedSequence}=await sequence;
  const {versionRows}=await preflight;
  const ref=n=>'rlink:'+run+':'+n, film=n=>({ref:ref(n+4),startFrame:0,endFrame:60});
  const phases=[{index:1,startFrame:0,endFrame:30,activity:'walk',reviewRequired:true},
    {index:2,startFrame:30,endFrame:60,activity:'general',customPrompt:true,reviewRequired:true}];
  const version=(n,extra={})=>({version:n,ref:ref(n-1),sha256:String(n).repeat(64),frames:60,status:'failed',draft:true,
    issues:[{metric:'riseMaxMetres'}],previews:[film(n)],full:true,...extra});
  const limits={generations:1,candidates:2,repairs:1,reviews:2,auditions:3,frameSteps:2880};
  const data={briefId:'d'.repeat(64),executed:false,stage:'compare',step:3,reasons:['show_all'],matches:[],
    sequence:{frames:60,transition:5,phases},
    budget:{limits,used:{...limits,reviews:1,repairs:0,auditions:1}},
    estimate:{unit:'frame_steps',providerTokens:null,previewCap:1,steps:24,frames:60,candidates:0,frameSteps:0,reviewsNeeded:1},
    audition:{run,eligible:0,total:2,measuredRef:ref(0),measuredSha256:'1'.repeat(64),
      phases:[{index:1,status:'passed',intent:'supported'},{index:2,status:'failed',issue:'riseMaxMetres'}]},
    versions:[version(1),version(2,{previews:[],full:false})]};
  const id={id:data.briefId};
  assert.equal(checkedSequence(data,id),true);
  assert.equal(versionRows(data).length,2);
  const ask={phases:[{activity:'walk',seconds:1},{activity:'general',seconds:1,prompt:'The person kneels.'}],transition:5,steps:24,samples:2};
  assert.equal(checkedSequence(data,ask),true);
  assert.equal(checkedSequence(data,{...ask,phases:ask.phases.map(({prompt,...p})=>p)}),false);
  const stopped={...data,stage:'stop',reasons:['hard_failure']};
  assert.equal(checkedSequence(stopped,id),true);
  for (const patch of [{versions:undefined},{versions:[]},{audition:undefined},{candidate:ref(0)},{stage:'ready'},
    {budget:{limits,used:{...data.budget.used,reviews:2}}},{sequence:{...data.sequence,phases:[phases[0],{...phases[1],customPrompt:'text'}]}},
    ...[{draft:false},{status:'measured'},{version:2},{ref:ref(1)},{sha256:'x'},{previews:[]},{full:'yes'},
      {previews:[{...film(1),startFrame:3}]}].map(p=>({versions:[version(1,p),data.versions[1]]}))])
    assert.equal(checkedSequence({...data,...patch},id),false,JSON.stringify(patch));
  const good=version(1,{status:'passed',draft:false});
  const ready={stage:'ready',candidate:good.ref,audition:{eligible:1,total:2},versions:[good,version(2)]};
  assert.equal(versionRows(ready).length,2);
  assert.equal(versionRows({...ready,candidate:ref(1)}),null);
  assert.deepEqual(versionRows({stage:'review'}),[]);
  const part=[{...film(1),endFrame:30}], lost={state:'cancelled',startFrame:30,endFrame:60};
  // One row at a time contradicts its clip, the other row or the audition.
  for (const [why,patch] of Object.entries({
    'a partial preview marked full':{previews:part}, 'a complete preview marked partial':{full:false},
    'a preview past the end of the clip':{previews:[{...film(1),endFrame:63}]}, 'no clip length':{frames:undefined},
    'the file of the other version':{sha256:'2'.repeat(64)}, 'the preview of the other version':{previews:[film(2)]},
    'a master as its own preview':{previews:[{...film(1),ref:good.ref}]},
    'an approved take that missed a phase':{missedPhases:[{index:2,status:'failed'}]},
    'an approved take of another action':{intent:{status:'conflict',reasons:['still_moving']}},
    'an unknown reason':{intent:{status:'weak',reasons:['made up']}},
    'a supported take with a warning':{intent:{status:'supported',reasons:[]}},
    'a lost preview on a complete version':{previewFailed:lost}
  })) assert.equal(versionRows({...ready,versions:[{...good,...patch},version(2)]}),null,why);
  for (const [why,audition] of Object.entries({
    'more versions than takes':{eligible:1,total:1}, 'fewer versions than takes':{eligible:1,total:3},
    'a choice without an eligible take':{eligible:0,total:2}, 'no counts':{},
    'other measured bytes':{eligible:1,total:2,measuredRef:good.ref,measuredSha256:'3'.repeat(64)},
    'a take outside the list':{eligible:1,total:2,measuredRef:ref(9),measuredSha256:'3'.repeat(64)},
    'a passed take with a failed phase':{eligible:1,total:2,measuredRef:good.ref,measuredSha256:good.sha256,phases:[{status:'failed'}]}
  })) assert.equal(versionRows({...ready,audition}),null,why);
  const two=[good,version(2,{status:'passed',draft:false})];
  assert.equal(versionRows({...ready,versions:two}),null,'more approved takes than eligible ones');
  assert.equal(versionRows({...ready,audition:{eligible:2,total:2},versions:two}).length,2);
  const broken=version(1,{previews:part,full:false,previewFailed:lost}), cut={stage:'stop',audition:{eligible:0,total:2}};
  for (const state of ['cancelled','not_submitted'])
    assert.equal(versionRows({...cut,versions:[{...broken,previewFailed:{...lost,state}},version(2,{delivery:'targets_unmet'})]}).length,2);
  assert.equal(versionRows({...cut,versions:[broken,version(2,{delivery:'made_up'})]}),null);
  for (const [why,rows] of Object.entries({
    'two lost previews':[broken,version(2,{previews:[],full:false,previewFailed:{...lost,startFrame:0}})],
    'a lost window that was delivered':[{...broken,previewFailed:{...lost,startFrame:0}},version(2)],
    'a lost window past the clip':[{...broken,previewFailed:{...lost,endFrame:61}},version(2)],
    'a running job called lost':[{...broken,previewFailed:{...lost,state:'running'}},version(2)]
  })) assert.equal(versionRows({...cut,versions:rows}),null,why);
  assert.equal(versionRows({...cut,stage:'compare',versions:[broken,version(2)]}),null);
});

test('a one-step phase fixes one landing and never changes ordinary walking or a whole-clip activity',async()=>{
  const {sequenceRequest,phaseActivities}=await sequence;
  const {activities,cueActivities}=await preflight;
  assert.ok(phaseActivities.includes('step') && !activities.includes('step') && !cueActivities.includes('step'));
  const input={query:'',style:'neutral',samples:1,steps:24,transition:5,skeleton:'somaskel77',effort:'stock'};
  const request=p=>sequenceRequest({...input,phases:[{activity:'step',seconds:2,...p},{activity:'walk',seconds:1}]});
  const {brief}=request({speedMin:.3});
  assert.deepEqual(brief.phases[0].criteria,{stepsMin:1,stepsMax:1,speedMin:.3});
  assert.equal(brief.phases[1].criteria,undefined);
  assert.equal(brief.budget.generations,0);
  for (const p of [{stepsMin:0},{stepsMax:2},{json:'{"criteria":{"stepsMin":2}}'}])
    assert.equal(request(p).error,'seqCondition');
});

test('single-step evidence checks support, foot identity, absolute lift/landing, and explicit inconclusive cases',async()=>{
  const {stepEvidence,stepScores}=await sequence;
  const {cueEvidence}=await anatomy;
  const span={startFrame:45,endFrame:99};
  const values={stepFoot:'right',takeoffFrame:64,landingFrame:85,swingLiftMetres:.045517,
    swingTravelMetres:.618133,stanceDriftMetres:0};
  const signals={startSpeedMetresPerSecond:.101278,middleSpeedMetresPerSecond:.325467,endSpeedMetresPerSecond:.204978,
    brakingFraction:0,apexMetres:0,sidewaysFraction:.19554,absTurnDegrees:7.670456,footLiftMetres:0,stepAlternations:0,
    doubleSupportFraction:.611111,forwardFraction:.701161,supportStatus:'estimated',...values};
  const intent={activity:'step',status:'supported',score:90,reasons:['single_step'],signals};
  const source={...span,status:'passed',checks:{criteria:'passed'},metrics:{steps:1,stepFrames:[85]},intent};
  const candidate={frames:54,total:270,intent};
  assert.ok(!cueEvidence('step',candidate));
  assert.equal(cueEvidence('step',candidate,source),intent);
  for (const patch of [{stepFoot:'both'},{takeoffFrame:20},{landingFrame:86},{landingFrame:100},{takeoffFrame:83},
    {swingTravelMetres:0},{stanceDriftMetres:null},{supportStatus:'sparse'}]) {
    const changed={...intent,signals:{...signals,...patch}};
    assert.ok(!cueEvidence('step',{...candidate,intent:changed},{...source,intent:changed}));
  }
  const projection={steps:1,stepFrames:[85],status:'passed',intent:'supported',step:{reason:'single_step',...values}};
  assert.ok(stepEvidence(span,projection,270));
  for (const reason of ['subtle_step','in_place','stance_unsteady','sliding_foot']) {
    const intent=reason==='sliding_foot'?'conflict':'weak';
    assert.ok(stepEvidence(span,{...projection,intent,step:{...values,reason}},270));
  }
  for (const [reason,n] of [['step_count',3],['apex_contact',2],['two_foot_takeoff',1],['ground_conflict',1],
    ['missing_evidence',null],['support_uncertain',null],['step_window',0]]) {
    const problem={steps:n,status:n===1?'passed':'failed',intent:stepScores[reason]===null?'inconclusive':'conflict',step:{reason}};
    assert.ok(stepEvidence(span,problem,270));
    assert.ok(!stepEvidence(span,{...problem,step:{reason,stepFoot:'left'}},270));
  }
  assert.ok(!stepEvidence(span,{...projection,intent:'conflict',step:{reason:'apex_contact'}},270));
});

test('sequence inspection binds the measured master and names only conflicts on valid phases',async()=>{
  const {sequenceRequest,sequenceLayout,sequencePresets,checkedSequence,measuredSource}=await sequence;
  const request=sequenceRequest({phases:sequencePresets.game,query:'',style:'neutral',samples:1,
    steps:24,transition:5,skeleton:'somaskel77',effort:'reuse'}).brief;
  const seq=sequenceLayout(request.phases);
  seq.transition=5;
  for (const p of seq.phases) p.reviewRequired=true;
  const measured={run,measuredRef:'rlink:'+run+':1',measuredSha256:'1'.repeat(64),measuredCandidate:2,
    phases:seq.phases.map(p=>({index:p.index,status:'measured',intent:'supported'}))};
  const data={stage:'stop',step:3,briefId:'d'.repeat(64),executed:false,sequence:seq,reasons:['insufficient_budget'],
    matches:[],budget:{limits:request.budget,used:{...request.budget,auditions:1}},
    estimate:{frames:315,steps:24,candidates:0,frameSteps:0,previewCap:0,reviewsNeeded:2,unit:'frame_steps',providerTokens:null},
    audition:measured};
  const lookup={id:data.briefId};
  assert.ok(checkedSequence(data,lookup));
  assert.deepEqual(measuredSource(data),{ref:measured.measuredRef,sha256:measured.measuredSha256,candidate:2,frames:315,fps:30});
  assert.equal(measuredSource({...data,audition:{...measured,measuredSha256:undefined}}),null);
  const known={...measuredSource(data),verified:false,previews:0};
  assert.ok(checkedSequence({...data,matches:[known]},lookup));
  for (const patch of [{candidate:1},{sha256:'0'.repeat(64)}]) assert.ok(!checkedSequence({...data,matches:[{...known,...patch}]},lookup));
  const blocked={...data,stage:'blocked',audition:undefined,reasons:['route_step_conflict'],
    phaseBlockers:[{index:2,reasons:['route_step_conflict']}]};
  assert.ok(checkedSequence(blocked,request));
  for (const p of [{index:0},{index:6},{reasons:['unknown']}]) {
    assert.ok(!checkedSequence({...blocked,phaseBlockers:[{...blocked.phaseBlockers[0],...p}]},request));
  }
  for (const patch of [{step:20},{step:19,next:{}},{candidate:'rlink:'+run+':2'},{estimate:{...data.estimate,reviewsNeeded:1}},
    {stage:'ready',audition:{...measured,phases:measured.phases.map(p=>({...p,intent:'conflict'}))}},
    {audition:{...measured,phases:measured.phases.slice(1)}}]) assert.ok(!checkedSequence({...data,...patch},lookup));
});

const actionSet=import(pathToFileURL(path.join(root,'js/hyperlink-set-model.js')).href);

test('independent game clips share one budget without sharing single-clip settings',async()=>{
  const {setParams,setFrames,gamePreset,setActivities}=await actionSet;
  const actions=Object.entries(gamePreset).map(([activity,seconds])=>({activity,seconds}));
  const base={actions,effort:'reuse',steps:24,skeleton:'somaskel77'};
  const plan=setParams({...base,ref:'private',constraints:'private',actions:actions.map(r=>({...r,prompt:'private'}))});
  assert.deepEqual(plan,{actions,steps:24,skeleton:base.skeleton,
    budget:{generations:1,candidates:5,frameSteps:7560,auditions:10,repairs:0,reviews:0}});
  assert.deepEqual(setParams({...base,effort:'stock'}).budget,
    {generations:0,candidates:0,frameSteps:0,auditions:5,repairs:0,reviews:0});
  assert.deepEqual(setParams({...base,caps:{auditions:2,candidates:1,frameSteps:1800}}).budget,
    {generations:1,candidates:1,frameSteps:1800,auditions:2,repairs:0,reviews:0});
  assert.equal(setFrames(2.499),74);
  for (const key of ['auditions','candidates','frameSteps']) {
    const limited=setParams({...base,caps:{[key]:0}}).budget;
    assert.equal(limited[key],0);
    assert.equal(limited.generations+limited.candidates+limited.frameSteps,0);
  }
  assert.deepEqual(setParams({...base,actions:setActivities.map(activity=>({activity,seconds:10})),steps:1000}).budget,
    {generations:1,candidates:7,auditions:14,frameSteps:2100000,repairs:0,reviews:0});
  for (const patch of [{actions:[]},{actions:[actions[0]]},{actions:[...actions,actions[0]]},
    {actions:[...actions,{activity:'dance',seconds:1}]},{steps:.1},{steps:0},{steps:1001},
    {effort:'unknown'},{skeleton:'invalid'},{caps:{generations:2}},{caps:{candidates:8}},
    {caps:{auditions:15}},{caps:{frameSteps:-1}},{caps:{frameSteps:3600001}},{caps:{auditions:NaN}},
    ...[.99,10.01,null,NaN,Infinity,'3'].map(seconds=>({actions:[...actions,{activity:'jump',seconds}]}))]) {
    assert.equal(setParams({...base,...patch}),null);
  }
});

test('set preflight distinguishes the cost of missing clips from work allowed under the remaining budget',async()=>{
  const {checkedSet,setParams}=await actionSet;
  const args={actions:[{activity:'walk',seconds:2},{activity:'stop',seconds:2.5}],steps:24,skeleton:'somaskel77'};
  const request=setParams({...args,effort:'reuse'}), stock=setParams({...args,effort:'stock'});
  const used=Object.fromEntries(Object.keys(request.budget).map(k=>[k,0]));
  const estimate={unit:'frame_steps',providerTokens:null,previewCap:0,steps:24,candidates:2,frames:135,frameSteps:3240};
  const data={briefId:'d'.repeat(64),executed:false,step:1,reviewRequired:true,stage:'generate',reasons:['no_match'],
    items:[{activity:'walk',frames:60,status:'pending'},{activity:'stop',frames:75,status:'pending'}],
    coverage:{scanned:0,total:0,considered:0,truncated:false},stockCount:0,
    estimate,missing:['walk','stop'],budget:{limits:request.budget,used},next:{tool:'kimodo_generate'}};
  const id={id:data.briefId};
  assert.ok(checkedSet(data,request));
  assert.ok(checkedSet(data,id));
  assert.equal(checkedSet(data,{id:'e'.repeat(64)}),false);
  const stopped={...data,stage:'stop',reasons:['insufficient_budget'],next:undefined,budget:{limits:stock.budget,used}};
  assert.ok(checkedSet(stopped,stock));
  assert.equal(checkedSet({...data,budget:stopped.budget},stock),false);
  const noCost={...estimate,candidates:0,frames:undefined,frameSteps:0};
  assert.ok(checkedSet({...data,stage:'blocked',next:undefined,estimate:noCost,missing:undefined,
    blockers:[{activity:'stop',reason:'intent_conflict'}]},request));
  for (const patch of [{executed:true},{step:2},{reviewRequired:false},{stage:'shortlist',next:undefined},
    {next:{tool:'motion_editor_import'}},{matches:[]},{items:[]},{items:[...data.items].reverse()},
    {missing:['walk','walk']},{missing:['jump','stop']},{coverage:{...data.coverage,total:41}},
    {coverage:{scanned:41,total:41,considered:0,truncated:false}},{stockCount:1},
    {budget:{limits:{...request.budget,frameSteps:3241},used}},
    {budget:{limits:request.budget,used:{...used,repairs:1}}},
    ...[{frames:74},{candidates:1},{steps:25},{frameSteps:3241},{previewCap:1},{providerTokens:0}].map(p=>({estimate:{...estimate,...p}}))]) {
    assert.equal(checkedSet({...data,...patch},request),false);
  }
});

test('set lookup permits only globally assigned, distinct, evidence-backed clips and exact single IDs',async()=>{
  const {checkedSet,checkedLookup,setParams}=await actionSet;
  const request=setParams({actions:[{activity:'walk',seconds:2},{activity:'turn',seconds:2}],
    steps:24,skeleton:'somaskel77',effort:'stock'});
  const used={...request.budget,auditions:2};
  const rows=['walk','turn'].map((activity,i)=>({activity,frames:60,status:'shortlisted',intent:'supported',
    ref:'rlink:'+run+':'+i,sha256:['a','b'][i].repeat(64),candidate:i+1,score:97.1,source:'library',audition:String(i).repeat(32)}));
  const data={briefId:'e'.repeat(64),executed:false,step:3,reviewRequired:true,stage:'shortlist',reasons:['review_required'],
    items:rows,coverage:{scanned:40,total:61,considered:12,truncated:true},stockCount:12,budget:{limits:request.budget,used},
    estimate:{unit:'frame_steps',providerTokens:null,previewCap:0,steps:24,candidates:0,frameSteps:0}};
  const id={id:data.briefId};
  assert.ok(checkedSet(data,id));
  assert.equal(checkedLookup(data,id.id),false);
  for (const patch of [{ref:rows[0].ref},{ref:'file:///tmp'},{sha256:rows[0].sha256},{sha256:undefined},
    {score:101},{frames:0},{candidate:9},{candidate:0},{source:'unknown'},{audition:'old'},
    {intent:'weak'},{status:'matching'},{status:'pending'},{activity:'walk'}]) {
    assert.equal(checkedSet({...data,items:[rows[0],{...rows[1],...patch}]},id),false);
  }
  const waiting={...data,stage:'audition',checking:'turn',step:2,next:{tool:'motion_audition'},
    budget:{limits:request.budget,used:{...used,auditions:1}},items:[
      {activity:'walk',frames:60,status:'matching',source:'library',audition:run},
      {activity:'turn',frames:60,status:'pending'}]};
  assert.ok(checkedSet(waiting,id));
  assert.equal(checkedSet({...waiting,checking:'walk'},id),false);
  assert.equal(checkedSet({...waiting,checking:'run'},id),false);
  assert.equal(checkedSet({...waiting,items:[rows[0],waiting.items[1]],reasons:['verify_existing']},id),false);
  assert.equal(checkedSet({...data,stage:'stop',items:[waiting.items[0],rows[1]]},id),false);
  assert.equal(checkedSet({...data,items:[rows[0],{...rows[1],audition:rows[0].audition}]},id),false);
  assert.equal(checkedSet({...data,items:[rows[0],{...rows[1],source:'generated'}]},id),false);
  assert.equal(checkedSet({...data,step:2,budget:waiting.budget},id),false);
  const after={...data,step:4,items:[rows[0],{...rows[1],source:'generated'}],
    budget:{used:{...used,generations:1,candidates:1,frameSteps:1440},
      limits:{...used,generations:1,candidates:2,frameSteps:2880}}};
  assert.ok(checkedSet(after,id));
  assert.equal(checkedSet({...after,budget:{...after.budget,used:{...after.budget.used,frameSteps:0}}},id),false);
  const {items,...base}=data;
  const single={...base,stage:'ready',matches:[],estimate:{...base.estimate,frames:60}};
  assert.ok(checkedLookup(single,id.id));
  assert.equal(checkedLookup(single,'d'.repeat(64)),false);
  assert.equal(checkedLookup({...single,reference:{advisoryOnly:false}},id.id),false);
  assert.equal(checkedLookup({...single,matches:[{ref:rows[0].ref}]},id.id),false);
});

test('project view labels, message parameters and documentation mirrors stay in sync', async () => {
  const entries=(directory,language)=>Object.fromEntries(Object.entries(JSON.parse(
    readFileSync(path.join(directory,language+'.json'),'utf8'))).filter(([key])=>key.startsWith('hl.')));
  const read=language=>{
    const ui=entries(path.join(root,'locales'),language);
    assert.deepEqual(entries(path.resolve(__dirname,'../../docs/i18n/locales'),language),ui);
    return ui;
  };
  const zh=read('zh-CN'),en=read('en-US');
  const {activities,styles,stages,budgetMax,reasonCodes,angleMetrics,purposes,efforts}=await preflight;
  assert(reasonCodes.includes('pin_source_unavailable') && ['show_all','versions_unseen','preview_failed'].every(k=>reasonCodes.includes(k)) && stages.includes('compare'));
  const {styleComponents,styleReasons,cueSignals,cueStates,cueReasons}=await anatomy;
  const {cueKeys,cueBounds,routeModes}=await preflight;
  const {footLockReasons,cycleReasons,soleJoints}=await model;
  const {setStates,setStages}=await actionSet;
  const {sequencePresets,gestures,stepScores}=await sequence;
  const {gestureReasons}=await anatomy;
  const {beatIssues}=await dialogue;
  const {costKinds,costClocks,costStates}=await usage;
  const {timeReasons}=await timing;
  for (const [section,names] of Object.entries({activity:[...activities,'step'],style:styles,briefStage:stages,
    stepReason:Object.keys(stepScores),stepFrame:['takeoff','landing'],
    costKind:costKinds,timing:costClocks,costState:costStates,soleJoint:soleJoints,
    mapAdviceReason:timeReasons,mapChoice:['regression','accepted','missing_evidence','no_change'],
    setState:setStates,setStage:setStages,setSource:['library','generated'],briefMode:['single','set','sequence','lookup'],
    seqPreset:[...Object.keys(sequencePresets),'beats'],seqGesture:gestures,beatIssue:beatIssues,
    gestureReason:Object.values(gestureReasons).flat(),seqHand:['left','right'],
    pointLock:['none','manual','dependency'],pointAdvice:['none','manual','dependency'],
    gestureMetric:['peakPitchDegrees','holdFrames','maxHeight','maxForward','maxReach','heightDrop','lateralSpan','reversals','handUp'],
    routeMode:routeModes,routeHint:routeModes,routeField:['fromX','fromZ','viaX','viaZ','toX','toZ','toleranceCm'],
    rigLockState:Object.keys(footLockReasons),rigLockReason:[...footLockReasons.skipped,...footLockReasons.rejected],
    rigCycleState:Object.keys(cycleReasons),rigCycleReason:[...cycleReasons.skipped,...cycleReasons.rejected],
    rigMetric:['wrist','ankle','height','native'],joint:['left','right'].flatMap(s=>['foot','toes','ankle','wrist'].map(k=>s+'-'+k)),
    cueSignal:cueSignals,cueState:cueStates,cueReason:cueReasons,cueHelp:Object.keys(cueKeys),cueLimit:Object.keys(cueBounds),
    effort:efforts,effortHint:efforts.filter(k=>k!=='custom'),
    stylePart:styleComponents,styleReason:styleReasons,refSource:['A','current','saved'],
    purpose:purposes,purposeTip:purposes.filter(k=>k!=='general'),
    budget:Object.keys(budgetMax),briefReason:reasonCodes,bioMetric:angleMetrics})) {
    for (const name of names) assert.ok(zh['hl.'+section+'.'+name],section+' '+name);
  }
  assert.deepEqual(Object.keys(zh).sort(),Object.keys(en).sort());
  const vars=s=>(s.match(/{{[a-zA-Z0-9_]+}}/g)||[]).sort();
  for(const key of Object.keys(zh)) {
    assert.ok(zh[key]?.trim() && en[key]?.trim(),key);
    assert.deepEqual(vars(zh[key]),vars(en[key]),key);
  }
  const js=path.join(root,'js');
  for(const file of readdirSync(js).filter(name=>name.startsWith('hyperlink-') && name.endsWith('.js'))) {
    for(const m of readFileSync(path.join(js,file),'utf8').matchAll(/\b(?:text|group|label|numberField)\(\s*'([a-zA-Z][\w.-]*)'/g)) {
      if (!m[1].endsWith('.')) assert.ok(zh['hl.'+m[1]],file+' '+m[1]);
    }
  }
});

test('a failed preview preserves master availability and permits a separate verified review', async () => {
  const {reviewFailure,matchingPreviews,validClip}=await model;
  const {hyperlinkSummary}=await import(pathToFileURL(path.join(root,'js/chat-render-primitives.js')).href);
  const failed={...item,state:'partial',reviewUnavailable:{candidate:1,reason:'preview_failed'}};
  assert.equal(validClip(failed),true);
  assert.equal(reviewFailure(failed).applies,true);
  assert.equal(reviewFailure({...failed,candidate:2}).applies,false);
  assert.deepEqual(matchingPreviews(failed),[]);
  const later={...preview,ref:'rlink:'+'f'.repeat(32)+':1'};
  assert.deepEqual(matchingPreviews({...failed,previews:[preview,later]}),[later]);
  for (const quality of [undefined,{passed:true,acceptedCount:1,targetAccepted:1}]) {
    const rlink={...failed,schema:'ruyi.hyperlink.v1',profile:'motion',quality,artifacts:[item],
      checks:[{name:'preview_unavailable',status:'not_verified'}]};
    const labels=hyperlinkSummary('toolbox_kimodo__kimodo_generate',{ok:true,rlink},key=>key);
    assert.equal(labels[0],'hl.masterPreviewFailed');
    assert.ok(!labels.includes('hl.shortfall'));
    const direct={ok:false,state:'partial',code:'motion.partial',rlink:{...rlink,operation:'kimodo_generate'}};
    assert.deepEqual(hyperlinkSummary('toolbox_kimodo__kimodo_status',direct,key=>key),labels);
    for (const patch of [{state:'failed'},{code:'rlink.stale_response'},{rlink:{...rlink,state:'invalid'}}]) {
      assert.deepEqual(hyperlinkSummary('toolbox_kimodo__kimodo_status',{...direct,...patch},key=>key),[]);
    }
  }
});

const timing=import(pathToFileURL(path.join(root,'js/hyperlink-timing-model.js')).href);

test('timing keys preserve the endpoints and reject extrema hidden between output frames',async()=>{
  const {timeCurve}=await timing;
  const map={startFrame:0,endFrame:5,keys:[{frame:2,sourceFrame:2.5}]};
  const shape=timeCurve(map,5);
  assert.deepEqual([shape.samples[0],shape.samples[2],shape.samples[4]],[0,2.5,4]);
  assert.ok(Math.abs(shape.maxRate-1.3912037037037037)<1e-12);
  assert.equal(shape.maxShiftFrames,.5);
  assert.equal(shape.holdFrames,0);
  const keys=(...tuples)=>tuples.map(([frame,sourceFrame])=>({frame,sourceFrame}));
  for (const [patch,error] of [
    [{startFrame:-1},'mapWindow'],[{endFrame:4},'mapWindow'],[{endFrame:61},'mapWindow'],
    [{keys:[]},'mapCount'],[{keys:Array(17).fill(map.keys[0])},'mapCount'],
    [{keys:keys([0,1])},'mapBounds'],[{keys:keys([3,4])},'mapBounds'],[{keys:keys([1.1,1.5])},'mapBounds'],
    [{keys:keys([2,NaN])},'mapBounds'],[{keys:keys([1,1],[1,2])},'mapOrder'],
    [{keys:keys([1,2],[2,1])},'mapOrder'],[{keys:keys([2,2])},'mapUnchanged'],
    // Both secants are below 2× but the derivative reaches 2.17×.
    [{keys:keys([1,1.8])},'mapRate'],[{endFrame:30,keys:keys([3,.1])},'mapRate']
  ]) assert.equal(timeCurve({...map,...patch},60).error,error);
  const interior=Array.from({length:16},(_,i)=>({frame:i+4,sourceFrame:i+4.1}));
  assert.equal(timeCurve({...map,endFrame:30,keys:interior},30).samples.length,30);
});

const sourceTake={...item,operation:'kimodo_generate',fidelity:'generated',skeleton:'somaskel77',frames:120,
  checks:[{name:'artifact_integrity',status:'passed'}]};
const stopLayout={frames:120,phases:[{index:1,activity:'stop',startFrame:0,endFrame:60},
  {index:2,activity:'general',startFrame:60,endFrame:120}]};

test('local timing budgets are independent, single-source, bounded and never generate',async()=>{
  const {timeCurve,timingSource,timingRequest,stopPhase}=await timing;
  const {inventorySource}=await preflight;
  const source=inventorySource(sourceTake);
  assert.ok(timingSource(source));
  assert.ok(timingSource({...source,operation:'motion_keyframe',fidelity:'native_skeleton'}));
  for (const patch of [{operation:'motion_editor_import'},{fps:29},{joints:30},{fidelity:'contains_estimated_pose'},
    {frames:901},{frames:29},{sha256:'invalid'},{delivery:'time_map_reverted'},{timeMap:{status:'reverted'}}])
    assert.ok(!timingSource({...source,...patch}));
  assert.equal(inventorySource({...sourceTake,delivery:'time_map_reverted'}),null);
  const base={seconds:4,refs:[source.ref],steps:24,samples:2,criteria:{speedMax:5}};
  const options={mode:'keys',startFrame:30,endFrame:60,groundMetres:0,keys:[{frame:40,sourceFrame:40.5}]};
  const req=timingRequest(base,source,null,options).brief;
  assert.equal(timeCurve(req.timeMap,120).samples[10],40.5);
  assert.deepEqual(req.budget,{generations:0,candidates:0,auditions:1,repairs:1,reviews:0,frameSteps:0});
  assert.equal(req.criteria.speedMax,5);
  assert.equal(req.samples,1);
  for (const patch of [{seconds:3},{skeleton:'somaskel30'},{lockFeet:true},{rootPath:[]},{patch:{}},{query:'X'},
    {refs:[source.ref,source.ref]},{refs:[]},{groundMetres:1},{suggestTimeMap:{}},{referenceRef:'other'}])
    assert.ok(timingRequest({...base,...patch},source,null,options).error);
  const group={phases:[{activity:'stop',seconds:2},{activity:'general',seconds:2}],refs:[source.ref]};
  const ask={mode:'suggest',startFrame:0,endFrame:61,maxRootOffsetMetres:.35,groundMetres:0};
  const valid=timingRequest(group,source,stopLayout,ask).brief;
  assert.deepEqual(valid.budget,{...req.budget,repairs:0});
  assert.deepEqual(valid.suggestTimeMap,{startFrame:0,endFrame:61,maxRootOffsetMetres:.35});
  assert.ok(!valid.timeMap);
  for (const patch of [{endFrame:60},{startFrame:1},{groundMetres:undefined},{groundMetres:10001},{endFrame:121},
    {maxRootOffsetMetres:0},{maxRootOffsetMetres:1.01},{maxRootOffsetMetres:NaN}])
    assert.ok(timingRequest(group,source,stopLayout,{...ask,...patch}).error);
  for (const patch of [{frames:601},{frames:60},{phases:[]},{phases:[...stopLayout.phases,stopLayout.phases[0]]}])
    assert.equal(stopPhase({...stopLayout,...patch}),null);
});

test('a proposed stop is a rechecked trial tied to the window, hash and six-frame hold',async()=>{
  const {timeSuggestion,timingReceipt,timeReasons}=await timing;
  const authorization={startFrame:0,endFrame:120,maxRootOffsetMetres:.35};
  const keys=[[11,11],[12,12],[18,18.52083],[24,24.66667],[30,31.0625],[36,37.83333],
    [42,45.10417],[48,53],[56,58.5],[61,58.5],[84,84]].map(([frame,sourceFrame])=>({frame,sourceFrame}));
  const common={schema:'ruyi.motion.time-map-suggestion.v1',advisoryOnly:true,reviewRequired:true,
    sourceRef:item.ref,sourceSha256,authorization,phaseIndex:1};
  const advice={...common,status:'proposed',reason:'improved_stop',trialCount:1,rechecked:true,
    timeMap:{startFrame:0,endFrame:120,keys},holdFrames:6,holdSourceFrame:58.5,maxRootOffsetMetres:.311323,
    trialStatus:'passed',phaseIntentStatus:'weak',before:{status:'conflict',score:0,endSpeedMetresPerSecond:1.260481,
      brakingFraction:.79368},after:{status:'supported',score:76.327,endSpeedMetresPerSecond:.479588,brakingFraction:.921499}};
  assert.ok(timeSuggestion(advice,stopLayout,sourceTake));
  for (const patch of [{sourceSha256:'c'.repeat(64)},{trialCount:0},{trialCount:7},{advisoryOnly:false},{phaseIndex:2},
    {holdFrames:5},{holdSourceFrame:59},{phaseIntentStatus:'conflict'},{rechecked:false},{maxRootOffsetMetres:.4},
    {authorization:{...authorization,endFrame:119}},{after:{...advice.after,score:69}},
    {after:{...advice.after,endSpeedMetresPerSecond:1.1}},{timeMap:{...advice.timeMap,keys:keys.slice(0,8)}}])
    assert.equal(timeSuggestion({...advice,...patch},stopLayout,sourceTake),false);
  for (const reason of timeReasons) {
    const trialCount=['guard_rejected','offset_limit','no_progress','constraints_unmet'].includes(reason)?1:0;
    const unavailable={...common,status:'unavailable',trialCount,reason,rechecked:reason==='constraints_unmet'};
    assert.ok(timeSuggestion(unavailable,stopLayout,sourceTake));
    assert.ok(!timeSuggestion({...unavailable,timeMap:advice.timeMap},stopLayout,sourceTake));
  }
  const data={matches:[sourceTake],sequence:stopLayout,timeMapSuggestion:advice,
    stage:'stop',estimate:{frames:120},reasons:['timing_suggested'],
    audition:{measuredRef:item.ref,measuredSha256:sourceSha256}};
  assert.ok(timingReceipt(data,{refs:[sourceTake.ref],suggestTimeMap:authorization}));
  for (const patch of [{matches:[{...sourceTake,sha256:'c'.repeat(64)}]},{matches:[],audition:null},
    {audition:{...data.audition,measuredSha256:'d'.repeat(64)}},{stage:'ready'},{reasons:['timing_unavailable']},
    {timeMap:{}},{patch:{}},{timeMapSuggestion:null}]) assert.ok(!timingReceipt({...data,...patch}));
});

test('timing guards distinguish delivery, rollback, missing measurements and support loss',async()=>{
  const {timeEvidence,mapMetrics,timingReceipt}=await timing;
  const original={contactPairs:11,contactStatus:'estimated',doubleSupportFrames:5,
    ...Object.fromEntries(mapMetrics.map(k=>[k,.01]))};
  const report={schema:'ruyi.motion.time-map.v1',interpolation:'monotone_cubic',status:'applied',reason:'accepted',
    startFrame:30,endFrame:60,guardStartFrame:29,guardEndFrame:61,holdFrames:0,maxShiftFrames:.5,
    maxRootOffsetMetres:.02,lostSupportFrames:0,lostSupportRuns:0,regressions:[],minRate:.6,maxRate:1.4,
    before:original,trial:{...original,maxRootStepMetres:.009}};
  assert.ok(timeEvidence(report,120));
  const worse={...report,status:'reverted',reason:'regression',trial:{...original,maxPenetrationMetres:.012},
    regressions:['maxPenetrationMetres']};
  const sparse={...report,status:'reverted',reason:'missing_evidence',trial:{...original,contactStatus:'sparse'}};
  assert.ok(timeEvidence(worse,120));
  assert.ok(timeEvidence(sparse,120));
  assert.ok(timeEvidence({...worse,lostSupportFrames:1,regressions:[...worse.regressions,'lostSupportFrames']},120));
  for (const patch of [{trial:worse.trial}, {trial:sparse.trial},{status:'reverted'},
    {regressions:['maxPenetrationMetres']},{maxRate:2.01},{minRate:-.1},{guardStartFrame:28},{lostSupportRuns:1}])
    assert.ok(!timeEvidence({...report,...patch},120));
  const receipt={timeMap:{...worse,sourceRef:item.ref,sourceSha256,ref:'rlink:'+run+':2'},
    stage:'stop',reasons:['time_map_reverted'],
    matches:[sourceTake],estimate:{frames:120}};
  assert.ok(timingReceipt(receipt));
  assert.ok(!timingReceipt({...receipt,timeMap:{...receipt.timeMap,ref:item.ref}}));
});

test('a body redo charges the chosen window, keeps the original checks and isolates the user description',async()=>{
  const {timingRequest,patchPrompt,patchParts}=await timing;
  const base={seconds:4,refs:[item.ref],samples:2,steps:30,limits:{maxRootStepMetres:.25}};
  const options={mode:'patch',startFrame:30,endFrame:60,bodyPart:'right-arm',blendFrames:15,
    strength:.8,steps:24,prompt:'  Raise the right arm.  '};
  const {brief,prompt}=timingRequest(base,sourceTake,null,options);
  assert.equal(prompt,'Raise the right arm.');
  assert.ok(!JSON.stringify(brief).includes(prompt));
  assert.deepEqual(brief.patch,{startFrame:30,endFrame:60,bodyPart:'right-arm',blendFrames:15,strength:.8});
  assert.equal(brief.samples,1);
  assert.deepEqual(brief.limits,base.limits);
  assert.deepEqual(brief.budget,{generations:1,candidates:1,repairs:0,reviews:0,auditions:1,frameSteps:720});
  for (const bodyPart of patchParts) assert.ok(timingRequest(base,sourceTake,null,{...options,bodyPart}).brief);
  for (const bad of [null,10,'','  ','抬右手','a'.repeat(421),'raise\nhand','turn\u202Eback','prefix\0suffix','motion\u2028second'])
    assert.equal(patchPrompt(bad),null);
  for (const bad of [{startFrame:31},{endFrame:121},{strength:0},{strength:1.01},{steps:null},{steps:1.2},
    {steps:1001},{blendFrames:16},{blendFrames:1},{prompt:'中文'},{bodyPart:'unknown'}])
    assert.ok(timingRequest(base,sourceTake,null,{...options,...bad}).error);
  assert.ok(timingRequest(base,{...sourceTake,joints:30,skeleton:'somaskel30'},null,options).error);
  assert.ok(timingRequest(base,{...sourceTake,joints:22,skeleton:'smplx22'},null,options).brief);
  const long={...sourceTake,frames:315};
  const sequence={phases:[{activity:'walk',seconds:5},{activity:'turn',seconds:5.5}],refs:[item.ref]};
  assert.equal(timingRequest(sequence,long,{frames:315},{...options,endFrame:315,startFrame:14}).error,'patchWindow');
  assert.equal(timingRequest(sequence,long,{frames:315},{...options,endFrame:315,startFrame:15,blendFrames:120})
    .brief.budget.frameSteps,7200);
});

test('body edit receipts reject changed sources, excess budgets, expanded billing windows and mismatched results',async()=>{
  const {timingRequest,patchEvidence}=await timing;
  const {checkedBrief,projectCopyText}=await preflight;
  const {brief}=timingRequest({seconds:4,refs:[item.ref],activity:'general'},sourceTake,null,
    {mode:'patch',startFrame:12,endFrame:60,bodyPart:'right-arm',blendFrames:10,strength:.8,steps:24,prompt:'Lift the right arm.'});
  const limits=brief.budget,used=Object.fromEntries(Object.keys(limits).map(k=>[k,0]));
  const estimate={unit:'frame_steps',frames:120,generatedFrames:48,candidates:1,steps:24,frameSteps:1152,previewCap:0,providerTokens:null};
  const quote={briefId:'e'.repeat(64),estimate,executed:false,stage:'generate',matches:[sourceTake],reasons:['local_edit'],
    budget:{limits,used},next:{tool:'kimodo_generate',arguments:{private:'FORBIDDEN'}}};
  assert.ok(checkedBrief(quote,brief));
  const report=projectCopyText({kind:'brief',request:brief,data:quote},(key,v)=>JSON.stringify([key,v]));
  assert.ok(report.includes('1152') && !report.includes('Lift') && !report.includes('FORBIDDEN'));
  for (const change of [{generatedFrames:49},{generatedFrames:undefined},{frameSteps:2880},{frames:121},
    {generatedFrames:121},{generatedFrames:29},{candidates:0}])
    assert.ok(!checkedBrief({...quote,estimate:{...estimate,...change}},brief));
  for (const change of [{generations:2},{candidates:2},{repairs:1},{frameSteps:2880}])
    assert.ok(!checkedBrief({...quote,budget:{limits:{...limits,...change},used}},null));
  const patch={...brief.patch,sourceRef:item.ref,sourceSha256,ref:'rlink:'+run+':1',generatedFrames:48,preservedFrames:72};
  assert.ok(patchEvidence(patch,120));
  const result={...quote,patch,stage:'audition',estimate:{...estimate,candidates:0,frameSteps:0},
    budget:{limits,used:{...used,candidates:1,generations:1,frameSteps:1152}}};
  assert.ok(checkedBrief(result,brief));
  assert.ok(checkedBrief(result,null));
  for (const change of [{sourceRef:patch.ref},{sourceSha256:'e'.repeat(64)},{ref:item.ref},
    {generatedFrames:60},{preservedFrames:60},{blendFrames:29},{bodyPart:'unknown'}])
    assert.ok(!checkedBrief({...result,patch:{...patch,...change}},null));
  assert.ok(!checkedBrief({...result,patch:{...patch,bodyPart:'head'}},brief));
});

test('six-point evidence retains signed Y, missing planes, true zero depth and absolute frame bounds',async()=>{
  const {soleEvidence,checkedAnalysis}=await model;
  const v={status:'measured',points:6,minimumMetres:-.03393095328821327,firstPeakFrame:68,side:'right',
    joint:'right-toe-end',groundMetres:0,maxPenetrationMetres:.03393095328821327};
  const inspect=changes=>soleEvidence({...v,...changes},63,90,77);
  assert.deepEqual(inspect({}),v);
  assert.ok(inspect({groundMetres:null,maxPenetrationMetres:null}));
  assert.ok(inspect({minimumMetres:.0032539419127161073,firstPeakFrame:89,maxPenetrationMetres:0}));
  assert.ok(inspect({groundMetres:-.1,maxPenetrationMetres:0}));
  for (const change of [{firstPeakFrame:62},{firstPeakFrame:90},{firstPeakFrame:68.5},{side:'left'},
    {joint:'right-knee'},{groundMetres:null},{groundMetres:-.1},{minimumMetres:null},
    {maxPenetrationMetres:0},{status:'failed'},{points:4},{unknown:0}]) assert.equal(inspect(change),null);
  const missing={status:'unavailable',points:4,minimumMetres:null,firstPeakFrame:null,side:null,joint:null,
    groundMetres:0,maxPenetrationMetres:null};
  for (const n of [22,30,34]) {
    assert.equal(soleEvidence(v,63,90,n),null);
    assert.deepEqual(soleEvidence(missing,63,90,n),missing);
    assert.equal(soleEvidence({...missing,maxPenetrationMetres:0},63,90,n),null);
  }
  const analysis={sourceStart:63,sourceEnd:90,status:'measured',metrics:{groundMetres:0,footClearance:v}};
  const clip={frames:270,joints:77,analysis};
  assert.ok(checkedAnalysis(clip));
  assert.ok(!checkedAnalysis({...clip,analysis:{...analysis,sourceStart:69}}));
  assert.ok(!checkedAnalysis({...clip,analysis:{...analysis,metrics:{...analysis.metrics,groundMetres:.1}}}));
});

test('six-point trial checks bind a first minimum to its point, window and exact measured or missing depth',async()=>{
  const {auditionEvidence}=await anatomy;
  const {shortlistSoles}=await preflight;
  const v={status:'measured',points:6,minimumMetres:-.038751040480411,firstPeakFrame:55,side:'right',
    joint:'right-toe-end',groundMetres:0,maxPenetrationMetres:.038751040480411};
  const issue={metric:'maxSixPointPenetrationMetres',value:v.maxPenetrationMetres,limit:0,
    joint:v.joint,action:'review_foot_clearance',frames:[55,56]};
  const candidate={index:1,frames:270,joints:77,status:'failed',eligible:false,score:50,issueCount:1,issues:[issue],
    checks:{criteria:'failed'},sha256:sourceSha256,metrics:{footClearance:v,maxSixPointPenetrationMetres:issue.value}};
  const trial={schema:'ruyi.motion.audition.v1',reviewRequired:true,count:1,status:'failed',eligibleCount:0,recommendedIndex:null};
  const inspect=patch=>auditionEvidence({...trial,candidates:[{...candidate,...patch}]});
  assert.ok(inspect({}));
  for (const change of [{frames:[54,55]},{frames:[55,57]},{joint:'left-toe-end'},{value:.04},{action:'review_intent'}])
    assert.ok(!inspect({issues:[{...issue,...change}]}));
  for (const metrics of [{footClearance:v},{maxSixPointPenetrationMetres:0},
    {...candidate.metrics,maxSixPointPenetrationMetres:0},{}]) assert.ok(!inspect({metrics}));
  const check=(row,match=item)=>shortlistSoles({matches:[match],audition:{run,shortlist:[
    {ref:item.ref,status:'failed',footClearance:v,...row}]}});
  assert.equal(check({})[0].source.sha256,item.sha256);
  assert.equal(check({}, {...item,frames:55}),null);
  assert.equal(check({ref:'private'}),null);
  assert.equal(check({footClearance:{...v,groundMetres:null,maxPenetrationMetres:null}}),null);
});

test('optional six-point controls preserve existing units and independent per-clip and per-phase checks',async()=>{
  const {briefParams,briefConstraints,defaultBudget}=await preflight;
  const {setParams}=await actionSet;
  const {sequenceRequest}=await sequence;
  const common={skeleton:'somaskel77',steps:24,style:'neutral',seconds:2,activity:'idle',query:'',samples:1,
    effort:'stock',constrained:false,budget:defaultBudget,constraints:''};
  assert.equal(briefParams(common).criteria,undefined);
  const limits={groundMetres:0,soleMm:2.5};
  const criteria={maxSixPointPenetrationMetres:.0025};
  assert.deepEqual(briefParams({...common,...limits}).criteria,criteria);
  assert.ok(briefParams({...common,...limits,constraints:JSON.stringify({criteria,groundMetres:0})}));
  for (const patch of [{soleMm:-1},{soleMm:10000.1},{soleMm:NaN},{groundMetres:10001},
    {constraints:'{"groundMetres":0.1}'},{constraints:'{"criteria":{"maxSixPointPenetrationMetres":2.5}}'}])
    assert.equal(briefParams({...common,...limits,...patch}),null);
  // Decimal millimetres must reach the same double that JSON gives for the same metres.
  for (const [mm,json] of [[2.1,'0.0021'],[4.1,'0.0041'],[0.3,'0.0003'],[999.9,'0.9999'],[0.1,'0.0001']]) {
    const metres=JSON.parse(json);
    assert.deepEqual(briefParams({...common,groundMetres:0,soleMm:mm}).criteria,{maxSixPointPenetrationMetres:metres});
    assert.ok(briefParams({...common,groundMetres:0,soleMm:mm,
      constraints:JSON.stringify({criteria:{maxSixPointPenetrationMetres:metres}})}),String(mm));
  }
  // One correctly rounded division is exactly the double JSON parses from that decimal text.
  for (let tenths=0;tenths<=100000;tenths++) {
    const mm=tenths/10,metres=tenths/10000;
    if (briefParams({...common,groundMetres:0,soleMm:mm}).criteria.maxSixPointPenetrationMetres!==metres)
      assert.fail('mm '+mm);
  }
  assert.ok(briefConstraints('{"criteria":{"maxSixPointPenetrationMetres":10}}',2));
  assert.equal(briefConstraints('{"criteria":{"maxSixPointPenetrationMetres":10.1}}',2),null);
  const actions=[{activity:'idle',seconds:2},{activity:'walk',seconds:1}];
  const set=setParams({...common,...limits,actions});
  assert.equal(set.budget.frameSteps,0);
  assert.deepEqual(set.actions,actions.map(row=>({...row,groundMetres:0,criteria})));
  const v={...common,...limits,wholeStepsMin:1,wholeStepsMax:1,transition:5,
    phases:[actions[0],{activity:'step',seconds:1,soleMm:0}]};
  const req=sequenceRequest(v).brief;
  assert.deepEqual(req.criteria,{...criteria,stepsMin:1,stepsMax:1});
  assert.deepEqual(req.phases[1].criteria,{maxSixPointPenetrationMetres:0,stepsMin:1,stepsMax:1});
  assert.equal(req.phases[0].criteria,undefined);
  assert.equal(req.groundMetres,0);
  assert.equal(sequenceRequest({...v,wholeJson:'{"criteria":{"maxSixPointPenetrationMetres":0}}'}).error,'seqWholeCheck');
  assert.equal(sequenceRequest({...v,phases:[actions[0],{...v.phases[1],soleMm:-1}]}).error,'seqCondition');
});

const usage=import(pathToFileURL(path.join(root,'js/hyperlink-cost-model.js')).href);

test('cost lookup accepts only one to twelve distinct IDs and never includes arbitrary constraints',async()=>{
  const {costIds}=await usage;
  const ids=Array.from({length:13},(_,i)=>i.toString(16).repeat(64));
  assert.deepEqual(costIds(ids[0]),[ids[0]]);
  assert.deepEqual(costIds(ids[0],[ids[1],ids[1],ids[0],ids[2]].join('，')),ids.slice(0,3));
  assert.deepEqual(costIds(ids[0],ids.slice(0,12).join('\n')),ids.slice(0,12));
  for (const bad of [ids.join(','),'private',null,'A'.repeat(64),'x'.repeat(2200),ids[1]+'?token=x'])
    assert.equal(costIds(ids[0],bad),null);
  assert.equal(costIds(''),null);
});

test('aggregated costs distinguish missing clocks, zero jobs, deduplicated outcomes, and actual reservations',async()=>{
  const {checkedCosts}=await usage;
  const ids=['a'.repeat(64),'b'.repeat(64)];
  const empty={generations:0,repairs:0,reviews:0,auditions:0,candidates:0,frameSteps:0};
  const main={...empty,generations:1,candidates:3,auditions:1,frameSteps:4320};
  const briefs=[{kind:'sequence',id:ids[0],jobs:2,reserved:main,measuredJobs:1,engineMs:1250.3},
    {kind:'timing',id:ids[1],jobs:2,reserved:{...empty,repairs:1,auditions:1},measuredJobs:0,engineMs:null}];
  const c={schema:'ruyi.motion.costs.v1',briefs,jobs:4,providerTokens:null,providerBilling:'not_attributed',reviewRequired:true,
    states:{done:2,partial:1,failed:0,cancelled:0,unresolved:1},reserved:{...main,repairs:1,auditions:2},
    engine:{measuredJobs:1,missingJobs:3,complete:false,summedMs:1250.3,stages:[{name:'inferenceMs',observations:1,ms:1000}]},
    batch:{reported:1,modelLoads:1,reuses:2},timingEdits:{proposals:0,trials:0,rolledBack:1},
    auditions:{checks:4,distinctSources:3,passedAtLeastOnce:2,supportedAtLeastOnce:1,recommendedAtLeastOnce:1},
    generation:{distinctOutputs:3,passedAtLeastOnce:2,supportedAtLeastOnce:1,reservedFrameStepsPerPass:2160,reservedFrameStepsPerSupported:4320}};
  const inspect=(changes,overrides={})=>checkedCosts({executed:false,costs:{...c,...changes},...overrides},ids);
  assert.deepEqual(inspect({}),c);
  for (const change of [{providerTokens:0},{reviewRequired:false},{providerBilling:'estimated'},
    {briefs:briefs.slice().reverse()},{briefs:[briefs[0],briefs[0]]},{jobs:5},{states:{...c.states,partial:2}},
    {reserved:{...c.reserved,frameSteps:1000}},{timingEdits:{...c.timingEdits,rolledBack:2}},
    {engine:{...c.engine,complete:true}},{engine:{...c.engine,missingJobs:0}},{engine:{...c.engine,summedMs:1251}},
    {engine:{...c.engine,stages:[...c.engine.stages,...c.engine.stages]}},
    {engine:{...c.engine,stages:[{name:'secret',observations:1,ms:1}]}},
    {generation:{...c.generation,reservedFrameStepsPerPass:1440}},{auditions:{...c.auditions,passedAtLeastOnce:4}},
    {briefs:[briefs[0],{...briefs[1],engineMs:0}]}
  ]) assert.equal(inspect(change),null);
  assert.equal(inspect({},{executed:true}),null);
  assert.equal(inspect({},{next:{tool:'kimodo_generate'}}),null);
  const zero={...c,briefs:ids.map(id=>({id,kind:'advice',reserved:empty,jobs:0,measuredJobs:0,engineMs:null})),
    reserved:empty,jobs:0,states:{done:0,partial:0,failed:0,cancelled:0,unresolved:0},
    batch:{reported:0,modelLoads:null,reuses:null},timingEdits:{proposals:0,trials:0,rolledBack:0},
    engine:{measuredJobs:0,missingJobs:0,summedMs:null,complete:false,stages:[]},
    auditions:{checks:0,distinctSources:0,passedAtLeastOnce:0,supportedAtLeastOnce:0,recommendedAtLeastOnce:0},
    generation:{distinctOutputs:0,passedAtLeastOnce:0,supportedAtLeastOnce:0,reservedFrameStepsPerPass:null,reservedFrameStepsPerSupported:null}};
  assert.deepEqual(inspect(zero),zero);
  assert.equal(inspect({...zero,generation:{...zero.generation,reservedFrameStepsPerPass:0}}),null);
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
