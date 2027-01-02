'use strict';
require('./lib/self-isolate-home.js');
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const {startBrowserFixture} = require('./lib/browser-fixture');
const {createRunner} = require('./lib/harness');
const {video} = require('./lib/reference-media-fixtures');
const suite = createRunner('HYPERLINK PROJECT BROWSER');
const {ok} = suite;
const run = 'aa01bc87'.repeat(4), jobId = '9'.repeat(32), reader = '6'.repeat(32);
const mediaHash = createHash('sha256').update(video).digest('hex');
const lateHash = createHash('sha256').update(Buffer.alloc(4)).digest('hex');
function take(n) {
  const sha256 = String(n).repeat(64);
  const preview = {ref:'rlink:'+reader+':'+n,candidate:n,type:'video',role:'preview',sha256:mediaHash,
    sourceSha256:sha256,sourceFps:30,sourceStart:0,sourceEnd:30,fps:30,frames:30,joints:15,frameAligned:true,bytes:video.length};
  return {run,jobId,ref:'rlink:'+run+':'+n,sha256,type:'motion.clip',role:'master',state:'partial',operation:'kimodo_generate',
    catalog:{revision:0,tags:[],category:'',favorite:false},
    digest:'d'.repeat(64),candidate:n,frames:120,fps:30,joints:77,skeleton:'somaskel77',seed:41+n,batch:1,sample:n,fidelity:'generated',
    quality:{passed:false,acceptedCount:3,targetAccepted:4,limits:{maxContactDriftMetres:.10}},
    metrics:{maxRootStepMetres:.023,peakRotationDegrees:38.346,maxContactDriftMetres:.09,maxContactStepMetres:.003,contactPairs:30,contactChannelPairs:120},
    seams:[{startFrame:8,endExclusive:25,peakPair:[11,12],rotationPeakPair:[13,14],contactPeakPair:[16,17]}],
    previews:[n === 3 ? {...preview,candidate:1} : preview]};
}
const takes = [take(1),take(2),take(3)];
takes[0].bytes=4;
takes[1].scope='masters';
// This small fixture exercises unequal source offsets and clock arithmetic.
// The opt-in real-engine test also checks rendered video frame timestamps.
Object.assign(takes[1].previews[0],{sourceStart:3,sourceEnd:33});
takes[2].bytes=128*1024*1024+1;
takes[2].quality={passed:true,acceptedCount:3,targetAccepted:3};
takes[2].reviewUnavailable={candidate:3,reason:'preview_failed'};
takes[2].checks=[{name:'preview_unavailable',status:'not_verified'}];
const transfer={schema:'ruyi.hyperlink.selection.v1',track:'walk',revision:5,primary:'a1',
  assets:[{key:'a1',profile:'motion',role:'master',type:'motion.clip',sha256:takes[2].sha256,bytes:333}],
  layers:[{key:'a1',lane:'main',atMs:0,inMs:0,outMs:4000}]};
const sorted=v=>Array.isArray(v)?v.map(sorted):!v || typeof v!=='object'?v:
  Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])]));
transfer.checksum=createHash('sha256').update(JSON.stringify(sorted(transfer))).digest('hex');
takes[0].profile={startSupport:'left',endSupport:'both',turnDegrees:-43,horizontalPathMetres:2.4,averageSpeedMetresPerSecond:.6};
takes[0].labels=['walk'];
takes[0].metrics.contactEvidence={status:'sparse',supportedFrames:15,sustainedFrames:5,coverage:.125,longestRunFrames:3};
takes[0].metrics.driftWindow=[12,24];
takes[0].timing={lane:'cpu',totalMs:1200,firstPreviewMs:920,workerQueueMs:0,analysisMs:67,
  rounds:[{seed:42,samples:3,inferenceMs:816}]};
takes[0].analysis={sourceStart:8,sourceEnd:26,fps:30,status:'failed',issues:[
  {metric:'maxContactDriftMetres',value:.091,limit:.04,frames:[13,18]}],metrics:{maxContactDriftMetres:.091},
  targets:[{joint:'left-foot',frame:19,errorMetres:.019,toleranceMetres:.02,passed:true}]};
const toe={status:'measured',points:6,minimumMetres:.0032539419127161073,firstPeakFrame:89,
  side:'right',joint:'right-toe-end',groundMetres:0,maxPenetrationMetres:0};
const unmeasured={status:'unavailable',points:4,minimumMetres:null,firstPeakFrame:null,side:null,joint:null,
  groundMetres:0,maxPenetrationMetres:null};
Object.assign(takes[0].analysis.metrics,{groundMetres:null,footClearance:{...toe,firstPeakFrame:18,groundMetres:null,maxPenetrationMetres:null}});
const constraint={index:1,startFrame:10,endFrame:15,joint:'left-foot',mode:'contact',toleranceMetres:.005,
  status:'failed',measuredFrames:5,missingFrames:0,violatedFrames:2,peakFrame:13,maxContactErrorMetres:.025,
  maxPenetrationMetres:.002,maxHoverMetres:.025,hoverFrame:13,penetrationFrame:11};
takes[0].analysis.scene={schema:'ruyi.motion.scene.v1',unit:'m',up:'Y',status:'failed',constraints:[constraint]};
takes[0].analysis.scene.constraints.push({index:2,joint:'pelvis',mode:'avoid',startFrame:21,endFrame:23,
  status:'failed',toleranceMetres:0,measuredFrames:2,missingFrames:0,violatedFrames:0,violatedIntervals:1,
  peakFrame:21,peakFraction:.5,maxPenetrationMetres:.006,penetrationFraction:.5,penetrationFrame:21});
takes[0].scene={schema:'ruyi.motion.scene.v1',unit:'m',up:'Y',status:'passed',constraints:[
  {...constraint,status:'passed',violatedFrames:0,maxContactErrorMetres:.002,maxHoverMetres:.002}],
  repair:{requested:true,status:'applied',affectedFrames:10,maxCorrectionMetres:.024,
    before:{failedCount:1,unknownCount:0,maxHoverMetres:.025},after:{failedCount:0,unknownCount:0,maxHoverMetres:.002}}};
takes[1].delivery='scene_unmet';
takes[1].scene={schema:'ruyi.motion.scene.v1',unit:'m',up:'Y',status:'inconclusive',constraints:[
  {...constraint,startFrame:133,endFrame:138,measuredFrames:0,missingFrames:5,violatedFrames:null,status:'inconclusive',
    peakFrame:null,maxContactErrorMetres:null,maxPenetrationMetres:null,maxHoverMetres:null}]};
takes[0].promptBatch={count:3,frames:[120,120,120],modelLoads:1,reuses:2};
takes[0].loop={periodFrames:59,terminalClosureKey:true,before:{mode:'travel',rootGapMetres:.02},after:{mode:'travel',rootGapMetres:.001}};
takes[0].repair={fixedSupport:true,evaluationSpace:'travel',status:'applied',
  stages:[{stage:'ground_lift',status:'accepted'},{stage:'foot_lock',status:'rejected',reason:'regressed_maxContactDriftMetres'}],
  before:{maxPenetrationMetres:.004},after:{maxPenetrationMetres:0},delivered:{maxPenetrationMetres:0}};
const human={schema:'ruyi.motion.biomechanics.v1',activity:'walk',style:'neutral',status:'failed',eligible:false,
  score:99.35,hardFailures:1,unknownCount:0,softWarnings:0,sourceStart:8,sourceEnd:26,
  highlights:[{metric:'leftKneeFlexion',kind:'hard',action:'review_angle',status:'failed',peakFrame:20,
    value:71.446,limit:10,bound:'maxDegrees'}],
  support:{source:'fk_velocity_height',status:'estimated',leftFraction:1/3,rightFraction:1/3,doubleFraction:0,
    airFraction:1/3,transitions:2,truncated:false,runs:[{state:'left',startFrame:8,endFrame:14},
      {state:'none',startFrame:14,endFrame:20},{state:'right',startFrame:20,endFrame:26}]},
  angles:[{metric:'leftKneeFlexion',measuredFrames:18,minDegrees:2.92,minFrame:11,maxDegrees:71.446,maxFrame:20,spanDegrees:68.526,
    peakSpeedDegreesPerSecond:458.16,speedPeakFrame:19,maxChangeDegreesPerFrame:15.272,changePeakFrame:19},
    {metric:'rightAnkleTwist',measuredFrames:18,minDegrees:-179,minFrame:12,maxDegrees:179,maxFrame:13,spanDegrees:2}]};
human.limits=[{...human.highlights[0],violatedFrames:9}];
takes[0].analysis.biomechanics=human;
const obstacle={index:1,startFrame:10,endFrame:21,joint:'left-arm',mode:'avoid',toleranceMetres:.005,measuredFrames:11,missingFrames:0,
  status:'failed',violatedFrames:0,violatedIntervals:1,unresolvedIntervals:0,peakFrame:15,peakFraction:.5,
  peakSegment:[4,5],maxPenetrationMetres:.016,maxReachErrorMetres:null,boxMin:[-1,0,1],boxMax:[1,2,2],radiusMetres:.06};
takes[0].analysis.space={schema:'ruyi.motion.space.v1',interpolation:'linear_joint_positions',unit:'m',up:'Y',
  status:'failed',failedCount:2,unknownCount:0,constraints:[obstacle,
    {index:2,joint:'left-hand',mode:'reach',startFrame:23,endFrame:25,toleranceMetres:.001,measuredFrames:2,
      missingFrames:0,status:'failed',violatedFrames:0,violatedIntervals:1,unresolvedIntervals:0,peakFrame:23,
      peakFraction:.5,maxReachErrorMetres:.016453,minReachMetres:.01645,maxReachMetres:.55833,reason:'out_of_reach'}]};
takes[1].biomechanics={...human,status:'measured',eligible:true,hardFailures:0,sourceStart:0,sourceEnd:120,
  support:{source:'fk_velocity_height',status:'sparse'},angles:undefined,limits:undefined,highlights:[]};
takes[1].ranking={candidate:2,status:'measured',eligible:true,score:99.35,rank:1};
takes[0].checks=[{name:'artifact_integrity',status:'passed'}];
takes[1].checks=[{name:'artifact_integrity',status:'passed'},{name:'scene_constraints',status:'inconclusive'},{name:'space_constraints',status:'failed'}];
takes[1].space={schema:'ruyi.motion.space.v1',interpolation:'linear_joint_positions',unit:'m',up:'Y',
  status:'failed',failedCount:1,unknownCount:0,constraints:[{...obstacle,index:1,startFrame:27,endFrame:38,peakFrame:29,peakFraction:.3}]};
takes[2].spaceSummary={status:'inconclusive',failedCount:0,unknownCount:1,maxPenetrationMetres:null,maxReachErrorMetres:null};
const imports = [{run:'e'.repeat(32),jobId:'f'.repeat(32),operation:'motion_editor_import',state:'done',
  delivery:'editor_asset_reloaded',editor:{reloaded:true,tracks:78,sampledFrames:[0,59,119]},checks:[{name:'editor_asset_reload',status:'passed'}]},
  {run:'c'.repeat(32),jobId:'1'.repeat(32),operation:'motion_editor_import',state:'failed'}];
imports[0].editor.targetRig={profile:'a'.repeat(64),skinnedMeshes:2,mapped:60,scale:1,rootMotion:'travel',
  maxPositionErrorMetres:.02,maxRotationErrorDegrees:.3,supportFrames:57,heightOffsetMetres:-.013,supportHeightP95Metres:.003};
imports.push({run:'b'.repeat(32),jobId:'2'.repeat(32),operation:'motion_editor_playback',state:'done',
  delivery:'editor_playback_verified',checks:[{name:'editor_asset_reload',status:'passed'}],editor:{engine:'godot',reloaded:true,
    profile:'b'.repeat(64),sha256:'c'.repeat(64),revision:'e'.repeat(64),names:['walk','stop'],framesChecked:77,
    blendFrames:6,transitions:1,skinnedMeshes:1,maxRootStepMetres:.04,peakRotationDegrees:15,
    seams:[{name:'stop',startFrame:41,endFrame:47,maxRootStepMetres:.036,peakRotationDegrees:13}]}});
imports.push({run:'7'.repeat(32),jobId,operation:'kimodo_generate',state:'done',scope:'masters',artifacts:[takes[1]]});
const trialJob={run:'4'.repeat(32),state:'done',operation:'motion_audition',audition:{
  schema:'ruyi.motion.audition.v1',count:2,eligibleCount:1,status:'passed',recommendedIndex:2,reviewRequired:true,candidates:[
    {index:2,status:'passed',eligible:true,score:99.35,issueCount:0,issues:[],checks:{biomechanics:'passed'},
      ref:takes[1].ref,sha256:takes[1].sha256,frames:120},
    {index:1,status:'failed',eligible:false,score:99.35,issueCount:2,frames:120,sha256:takes[0].sha256,
      checks:{biomechanics:'failed',space:'failed'},issues:[
        {metric:'leftKneeFlexion',action:'review_angle',frames:[20,21]},
        {metric:'spacePenetrationMetres',action:'review_space_collision',frames:[15,17]}]}]}};
imports.push(trialJob);
const styleReview={schema:'ruyi.motion.reference.v1',sourceSha256:'5'.repeat(64),status:'ready',advisoryOnly:true,
  weight:.35,frames:60,fps:30,joints:77,skeleton:'somaskel77',angleCount:40};
const similar={status:'compared',score:90,phaseOffsetFraction:.0625,components:{pose:90,dynamics:90,tempo:90,phase:90,support:null}};
imports.push({run:'3'.repeat(32),state:'done',operation:'motion_audition',audition:{
  schema:'ruyi.motion.audition.v1',count:2,eligibleCount:1,status:'passed',recommendedIndex:2,reference:styleReview,
  reviewRequired:true,candidates:[
    {...trialJob.audition.candidates[0],score:80,selectionScore:83.5,reference:similar},
    {...trialJob.audition.candidates[1],score:100,selectionScore:100,ref:takes[0].ref,issueCount:1,
      issues:[{metric:'carriedBox',action:'review_carried_box',value:.031,limit:.01,frames:[17,19]}],
      metrics:{carriedBoxPenetrationMetres:.031,carriedBoxMeasuredFrames:60,carriedBoxPeakFrame:17,
        carriedBoxPeakFraction:.375,carriedBoxObstacle:2},
      checks:{biomechanics:'passed',criteria:'failed'},
      reference:{...similar,phaseOffsetFraction:-.125,score:100,components:{pose:100,dynamics:100,tempo:100,phase:100,support:100}}}
  ]}});
const signals={startSpeedMetresPerSecond:4.849087,middleSpeedMetresPerSecond:3.612747,endSpeedMetresPerSecond:.294064,
  brakingFraction:.939357,apexMetres:.000856,sidewaysFraction:.048029,forwardFraction:.987063,absTurnDegrees:5.641081,
  footLiftMetres:.062099,stepAlternations:6,doubleSupportFraction:.266667,supportStatus:'estimated'};
const stop={activity:'stop',status:'supported',score:96.035,signals,reasons:['travelling','slowing']};
const moving={activity:'stop',status:'conflict',score:0,signals:{...signals,brakingFraction:0,endSpeedMetresPerSecond:5},
  reasons:['travelling','still_moving']};
const best=trialJob.audition.candidates[0];
imports.push({run:'8'.repeat(32),state:'done',operation:'motion_audition',audition:{...trialJob.audition,
  intent:'stop',eligibleCount:2,candidates:[{...best,intent:stop,score:61},
    {...best,index:1,intent:moving,ref:takes[0].ref,sha256:takes[0].sha256,score:100}]}});
imports.push({run:'9'.repeat(32),state:'done',operation:'motion_audition',audition:{...trialJob.audition,
  intent:'stop',recommendedIndex:null,candidates:[{...best,intent:moving},{...trialJob.audition.candidates[1],
    intent:stop,issues:[{metric:'brakingMinFraction',action:'review_intent',value:.939357,limit:.95,frames:null}],
    issueCount:1,checks:{criteria:'failed'}}]}});
const comparison={schema:'ruyi.motion.rig-comparison.v1',framesChecked:120,supportFrames:57,supportRuns:6,
  wristOffsetP95Metres:.04436,wristOffsetMaxMetres:.04951,wristPeakFrame:28,wristPeakSide:'left',
  ankleOffsetP95Metres:.04645,ankleOffsetMaxMetres:.04663,anklePeakFrame:29,anklePeakSide:'left',
  nativePositionMaxMetres:.0000006,nativePeakFrame:54,supportHeightP95Metres:.00478,
  supportHeightMaxMetres:.01333,supportPeakFrame:56,supportPeakJoint:'right-toes',
  scaledSourceDriftMetres:.00792,targetDriftMetres:.00892,driftPeakFrame:17,driftPeakJoint:'left-toes',driftWindow:[13,23]};
const locked={schema:'ruyi.motion.foot-lock.v1',status:'applied',reason:'improved',adjustedFrames:26,adjustedRuns:2,
  maxCorrectionMetres:.00482,maxRotationDegrees:1.879,beforeDriftMetres:.01182,afterDriftMetres:.00892};
const targetRig={...imports[0].editor.targetRig,comparison,footLock:locked};
const nativeReadback={...imports[0].editor,targetRig,placement:{xMetres:1.5,zMetres:-.7,yawDegrees:12.5},characterScale:1.12,engine:'godot',frames:120,fps:30,
  source:{ref:takes[0].ref,sha256:takes[0].sha256,frames:120,fps:30}};
imports.push({...imports[0],run:'d'.repeat(32),editor:nativeReadback});
imports.push({...imports[0],run:'5'.repeat(32),editor:{...nativeReadback,source:undefined,targetRig:{...targetRig,
  footLock:{...locked,status:'rejected',reason:'quality_guard',adjustedFrames:0,adjustedRuns:0,
    maxCorrectionMetres:0,maxRotationDegrees:0,beforeDriftMetres:.008919}}}});
imports.push({run:'0'.repeat(32),state:'done',operation:'motion_audition',audition:{...trialJob.audition,
  status:'inconclusive',eligibleCount:0,recommendedIndex:null,candidates:[
    {...best,eligible:false,status:'inconclusive',checks:{criteria:'inconclusive'},issueCount:1,
      metrics:{trajectoryErrorMetres:null,trajectoryPeakFrame:null,trajectoryMeasuredFrames:0},
      issues:[{metric:'trajectoryXZ',action:'missing_evidence',value:null,limit:.05,frames:null}]},
    {...trialJob.audition.candidates[1],ref:takes[0].ref,issueCount:1,checks:{criteria:'failed'},
      metrics:{trajectoryErrorMetres:.10376,trajectoryPeakFrame:13,trajectoryMeasuredFrames:60},
      issues:[{metric:'trajectoryXZ',action:'review_trajectory',value:.10376,limit:.05,frames:[13,14]}]}
  ]}});
const cycleClosure={schema:'ruyi.motion.target-cycle.v1',status:'applied',reason:'improved',
  periodFrames:56,adjustedTracks:2,maxCorrectionDegrees:.0054526705,
  beforeAngularVelocityGapDegreesPerSecond:.3271696357,afterAngularVelocityGapDegreesPerSecond:.0003911956,
  nativeBoundaryErrorDegrees:.0000092623};
imports.push({...imports[0],run:'6'.repeat(32),editor:{...nativeReadback,frames:57,source:undefined,
  targetRig:{...targetRig,comparison:{...comparison,framesChecked:57},footLock:undefined,cycleClosure}}});
imports.push({run:'a'.repeat(32),state:'done',operation:'motion_audition',audition:{...trialJob.audition,
  status:'inconclusive',eligibleCount:0,recommendedIndex:null,candidates:[
    {...best,eligible:false,status:'inconclusive',checks:{criteria:'inconclusive'},issueCount:1,
      metrics:{forwardFraction:null,gripErrorMetres:null,gripPeakFrame:null,gripPeakFraction:null,
        footClearance:unmeasured,maxSixPointPenetrationMetres:null},
      issues:[{metric:'forwardMinFraction',action:'missing_evidence',value:null,limit:0,frames:null}]},
    {...trialJob.audition.candidates[1],ref:takes[0].ref,issueCount:2,checks:{criteria:'failed'},
      metrics:{forwardFraction:-.98755,gripErrorMetres:1.116227,gripPeakFrame:0,gripPeakFraction:.647528,
        maxSixPointPenetrationMetres:.03393095328821327,footClearance:{...toe,firstPeakFrame:68,
          minimumMetres:-.03393095328821327,maxPenetrationMetres:.03393095328821327}},
      issues:[{metric:'grip',action:'review_grip',value:1.116227,limit:.339588,frames:[0,2]},
        {metric:'forwardMinFraction',action:'review_intent',value:-.98755,limit:.7,frames:null}]}
  ]}});
const footfalls={stepContext:'source_2off_2on_v1',steps:2,stepSupportStatus:'estimated',stepFrames:[60,93]};
const firstPhase={index:1,startFrame:0,endFrame:60,status:'passed',checks:{criteria:'passed'},issueCount:0,issues:[],
  metrics:{steps:0,stepSupportStatus:'estimated',stepFrames:[]},
  gesture:{kind:'look-up',hand:null,status:'supported',reason:'head_pitch',metrics:{peakFrame:31,holdFrames:18,peakPitchDegrees:22.72}}};
const lastPhase={index:2,startFrame:60,endFrame:120,status:'passed',checks:{criteria:'passed'},issueCount:0,issues:[],
  metrics:footfalls,intent:stop,gesture:{kind:'wave',hand:'left',status:'conflict',reason:'opposite_hand',
    metrics:{peakFrame:78,holdFrames:24,maxHeight:.51,maxForward:.41,maxReach:.93,heightDrop:-.15,lateralSpan:.25,reversals:0,handUp:-.826512}}};
const segmented={...trialJob.audition,count:1,recommendedIndex:null,phaseCount:2,phasesSha256:'a'.repeat(64)};
imports.push({run:'10'.repeat(16),state:'done',operation:'motion_audition',audition:{...segmented,
  candidates:[{...best,index:1,checks:{phases:'passed'},phaseIntentStatus:'supported',phaseGestureStatus:'conflict',
    phases:[firstPhase,lastPhase]}]}});
const incompleteIssue={phaseIndex:2,metric:'phaseWindow',action:'missing_evidence',value:null,frames:null};
imports.push({run:'11'.repeat(16),state:'done',operation:'motion_audition',audition:{...segmented,status:'inconclusive',eligibleCount:0,
  candidates:[{...best,index:1,checks:{phases:'inconclusive'},status:'inconclusive',eligible:false,issueCount:1,issues:[incompleteIssue],
    phaseGestureStatus:'inconclusive',phases:[firstPhase,{index:2,startFrame:60,endFrame:135,status:'inconclusive',
      checks:{criteria:'inconclusive'},metrics:{},issueCount:1,issues:[incompleteIssue],
      gesture:{kind:'look-up',hand:null,status:'inconclusive',reason:'window_outside_motion',metrics:{}}}]}]}});
const single={stepFoot:'right',takeoffFrame:64,landingFrame:85,swingLiftMetres:.045517,swingTravelMetres:.618133,stanceDriftMetres:0};
const stepPhase={index:2,startFrame:60,endFrame:120,status:'passed',checks:{criteria:'passed'},issueCount:0,issues:[],
  metrics:{...footfalls,steps:1,stepFrames:[85],footClearance:toe,maxSixPointPenetrationMetres:0},
  intent:{activity:'step',status:'supported',score:90,reasons:['single_step'],
    signals:{...stop.signals,...single}}};
imports.push({run:'12'.repeat(16),state:'done',operation:'motion_audition',audition:{...segmented,recommendedIndex:1,
  candidates:[{...best,index:1,checks:{phases:'passed'},phaseIntentStatus:'supported',phaseGestureStatus:'supported',
    phases:[firstPhase,stepPhase]}]}});

(async () => {
  let fx;
  try {
    fx = await startBrowserFixture({ok,prefix:'ruyi-hl-project-',config:{ newLook: false,stewardEnabledV1:false,uiMode:'pro'},prepare:async f=>{
      f.sid=(await f.request('POST','/api/sessions',{cwd:f.work,title:'HyperLink'})).json.session.id;
    }});
    const evaluate = fx.evaluate;
    const wait = expression => fx.waitForEval(expression,180);
    // 页面在重画时,元素会有一瞬间不在:先等它出现,再点。等不到就说是哪一个。
    const click = async selector => { const at='document.querySelector('+JSON.stringify(selector)+')'; if(!await wait('!!'+at))throw Error('nothing to click: '+selector); return evaluate(at+'.click()'); };
    const type = async (selector,value) => { if(!await wait('!!document.querySelector('+JSON.stringify(selector)+')'))throw Error('nothing to type into: '+selector); return evaluate(`(() => {
      const input=document.querySelector(${JSON.stringify(selector)});
      input.value=${JSON.stringify(value)};
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`); };
    const screenshot = async name => {
      const dir = process.env.RUYI_HYPERLINK_UI_EVIDENCE;
      if (!dir || !path.isAbsolute(dir)) return;
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,name+'.png'),await fx.screenshot());
    };
    if (!await wait('state?.currentSession?.id === '+JSON.stringify(fx.sid))) throw Error('thread did not open');
    await evaluate(`(() => {
      const request = window.fetch.bind(window);
      const items = ${JSON.stringify(takes)}, history = ${JSON.stringify(imports)};
      const transfer = ${JSON.stringify(transfer)};
      const media=Uint8Array.from(atob('${video.toString('base64')}'), c=>c.charCodeAt(0));
      window.hlTest={calls:[],views:[],urls:new Set(),corrupt:false,chosen:0,rev:1,edit:true,events:[{event:'beat',atMs:440}],masters:0};
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{async write(entries){
        if (hlTest.copyBlocked) throw Error('blocked');
        if (entries.length!==1 || entries[0].types.join()!=='text/plain') throw Error('unexpected clipboard type');
        hlTest.copied=await (await entries[0].getType('text/plain')).text();
      }}});
      hlTest.attach=(body=transfer)=>{
        const input=document.querySelector('[data-group=restoreTrack] input[type=file]');
        const files=new DataTransfer();
        files.items.add(new File([JSON.stringify(body)],'transfer.json',{type:'application/json'}));
        input.files=files.files;
        input.dispatchEvent(new Event('change',{bubbles:true}));
      };
      const store=URL.createObjectURL.bind(URL),release=URL.revokeObjectURL.bind(URL);
      URL.createObjectURL=blob=>{
        const url=store(blob);
        if (blob.type==='video/mp4') hlTest.urls.add(url);
        if (blob.type==='application/octet-stream') hlTest.masters++;
        return url;
      };
      URL.revokeObjectURL=url=>{ hlTest.urls.delete(url); release(url); };
      window.fetch=async (url,opts)=>{
        if (!String(url).startsWith('/api/hyperlink/')) return request(url,opts);
        const data=JSON.parse(opts.body);
        if (opts.method!=='POST' || !opts.headers['x-wcw-token'] || data.sessionId!==state.currentSession.id) throw Error('authentication');
        // The 3D view reads the file of the take that is shown. Those reads are kept apart from what a person asks for.
        if (url==='/api/hyperlink/master' && !hlTest.download) hlTest.views.push(data.ref); else hlTest.calls.push(data);
        if (url==='/api/hyperlink/master') {
          if (hlTest.download==='stale') return Response.json({ok:false,code:'rlink.stale'},{status:409});
          if (hlTest.download==='hold') {
            hlTest.signal=opts.signal;
            await new Promise(resolve=>hlTest.resume=resolve);
          }
          const headers={'Content-Type':hlTest.download==='mime'?'text/plain':'application/octet-stream'};
          if (hlTest.download==='large') headers['Content-Length']='134217729';
          return new Response(new Uint8Array(hlTest.download==='long'?5:4),{headers});
        }
        if (url==='/api/hyperlink/preview') {
          const bytes=media.slice();
          if (hlTest.corrupt) bytes[0]^=1;
          return new Response(bytes,{headers:{'Content-Type':'video/mp4'}});
        }
        const json=details=>Response.json({ok:true,...details});
        if (hlTest.reject) return json({ok:false,code:hlTest.reject});
        if (data.action==='modules') return json({modules:[{id:'motion',name:'Motion Engine',source:'builtin',available:true,panel:'motion',halves:['tasks','files']}]});
        if (data.action==='brief' && data.brief.costs) {
          const ids=data.brief.costs;
          if (hlTest.slowCosts) await new Promise(resolve=>hlTest.endCosts=resolve);
          if (ids.includes('b'.repeat(64))) return Response.json({ok:false,error:{code:'rlink.brief',
            message:'PRIVATE COST FAILURE'}},{status:400});
          const main={generations:1,candidates:2,repairs:0,reviews:0,auditions:1,frameSteps:7560};
          const zero=Object.fromEntries(Object.keys(main).map(k=>[k,0]));
          const edit=ids.length===2;
          const briefs=[{id:ids[0],kind:'sequence',jobs:2,reserved:main,measuredJobs:2,engineMs:1600}];
          if (edit) briefs.push({id:ids[1],kind:'timing',jobs:1,reserved:{...zero,repairs:1},measuredJobs:0,engineMs:null});
          return json({executed:false,costs:{schema:'ruyi.motion.costs.v1',briefs,jobs:briefs.length+1,reviewRequired:true,
            reserved:{...main,repairs:edit?1:0},states:{done:2,partial:0,failed:0,cancelled:0,unresolved:edit?1:0},
            providerTokens:hlTest.badCosts?0:null,providerBilling:'not_attributed',engine:{measuredJobs:2,missingJobs:edit?1:0,
              complete:!edit,summedMs:1600,stages:[{name:'inferenceMs',ms:721.3,observations:1}]},
            batch:{reported:1,modelLoads:1,reuses:1},timingEdits:{proposals:0,trials:0,rolledBack:0},
            auditions:{checks:2,distinctSources:2,passedAtLeastOnce:1,supportedAtLeastOnce:0,recommendedAtLeastOnce:0},
            generation:{distinctOutputs:2,passedAtLeastOnce:1,supportedAtLeastOnce:0,
              reservedFrameStepsPerPass:7560,reservedFrameStepsPerSupported:null}}});
        }
        if (data.action==='brief' && data.brief.id==='6'.repeat(64)) {
          const proposal=structuredClone(hlTest.savedSequence);
          const source=proposal.matches[0];
          delete proposal.next;
          Object.assign(proposal,{stage:'stop',step:2,reasons:['timing_suggested'],audition:{run:'a'.repeat(32),
            measuredRef:source.ref,measuredSha256:source.sha256,measuredCandidate:source.candidate,
            phases:[{index:1,status:'passed',intent:'conflict'},{index:2,status:'passed',gesture:'supported'}]}});
          proposal.budget.used.auditions=1;
          const keys=[[11,11],[12,12],[18,18.52083],[24,24.66667],[30,31.0625],[36,37.83333],
            [42,45.10417],[48,53],[56,58.5],[61,58.5],[84,84]].map(([frame,sourceFrame])=>({frame,sourceFrame}));
          proposal.timeMapSuggestion={schema:'ruyi.motion.time-map-suggestion.v1',advisoryOnly:true,reviewRequired:true,
            sourceRef:source.ref,sourceSha256:hlTest.badAdvice?'b'.repeat(64):source.sha256,phaseIndex:1,
            authorization:{startFrame:0,endFrame:120,maxRootOffsetMetres:.35},trialCount:1,rechecked:true,
            status:'proposed',reason:'improved_stop',trialStatus:'passed',phaseIntentStatus:'weak',phaseGestureStatus:'supported',
            before:{status:'conflict',score:0,endSpeedMetresPerSecond:1.260481,brakingFraction:.79368},
            after:{status:'supported',score:76.327,endSpeedMetresPerSecond:.479588,brakingFraction:.921499},
            timeMap:{startFrame:0,endFrame:120,keys},holdFrames:6,holdSourceFrame:58.5,maxRootOffsetMetres:.311323};
          return json(proposal);
        }
        if (data.action==='brief' && data.brief.id==='7'.repeat(64)) {
          const candidate='rlink:'+'2'.repeat(32)+':1';
          const phases=['idle','step','run','stop','turn'].map((activity,i)=>({index:i+1,reviewRequired:true,
            activity,startFrame:[0,60,120,180,255][i],endFrame:[60,120,180,255,315][i]}));
          const limits={generations:1,candidates:1,reviews:1,auditions:2,repairs:0,frameSteps:7560};
          return json({briefId:data.brief.id,executed:false,step:4,stage:'stop',candidate,reviewRequired:true,
            reasons:['preview_incomplete','insufficient_budget'],budget:{limits,used:{...limits,auditions:1}},
            estimate:{frames:315,candidates:0,steps:24,previewCap:0,frameSteps:0,unit:'frame_steps',providerTokens:null,reviewsNeeded:2},
            coverage:{frames:315,full:false,reviewedFrames:240,pending:[{startFrame:240,endFrame:315}]},
            previews:[{ref:'rlink:'+'3'.repeat(32)+':2',startFrame:0,endFrame:hlTest.changedCoverage?236:240,full:false}],
            sequence:{frames:315,transition:5,phases},matches:[],
            audition:{run:'3'.repeat(32),eligible:1,total:1,measuredRef:candidate,measuredSha256:'3'.repeat(64),measuredCandidate:1,
              shortlist:[{ref:candidate,status:'passed',footClearance:{...${JSON.stringify(toe)},firstPeakFrame:225}}],
              phases:phases.map(p=>p.index===2?{index:2,status:'passed',intent:'supported',steps:1,stepFrames:[85],
                footClearance:${JSON.stringify(toe)},
                step:{reason:'single_step',...${JSON.stringify(single)}}}:{index:p.index,status:'measured',intent:p.index===5?'weak':'supported'})}});
        }
        if (data.action==='brief' && data.brief.id==='5'.repeat(64)) {
          const pick=items[1],cut=Math.floor(pick.frames/2);
          const limits={generations:1,candidates:2,reviews:2,auditions:3,repairs:1,frameSteps:pick.frames*48};
          const draft=(n,ref,sha256,previews)=>({version:n,ref,sha256,frames:pick.frames,status:'failed',draft:true,previews,full:previews.length>0});
          return json({briefId:data.brief.id,executed:false,step:4,stage:'compare',reviewRequired:true,reasons:['show_all'],matches:[],
            budget:{limits,used:{...limits,reviews:1,repairs:0,auditions:1}},
            estimate:{frames:pick.frames,candidates:0,steps:24,previewCap:1,frameSteps:0,unit:'frame_steps',providerTokens:null,reviewsNeeded:1},
            sequence:{frames:pick.frames,transition:5,phases:[{index:1,activity:'walk',startFrame:0,endFrame:cut,reviewRequired:true},
              {index:2,activity:'general',startFrame:cut,endFrame:pick.frames,customPrompt:true,reviewRequired:true}]},
            audition:{run:'3'.repeat(32),eligible:0,total:2,measuredRef:pick.ref,measuredSha256:pick.sha256,
              phases:[{index:1,status:'passed',intent:'supported'},{index:2,status:'failed',issue:'riseMaxMetres'}]},
            versions:[draft(1,pick.ref,pick.sha256,[{ref:'rlink:'+'3'.repeat(32)+':2',startFrame:0,endFrame:pick.frames}]),
              {...draft(2,'rlink:'+'4'.repeat(32)+':1','4'.repeat(64),[]),intent:{status:'conflict',reasons:['still_moving']},delivery:'targets_unmet'}],
            next:{tool:'kimodo_review',arguments:{private:'DO_NOT_USE'}}});
        }
        if (data.action==='brief' && (data.brief.phases || data.brief.id==='8'.repeat(64))) {
          if (data.brief.id) return json(hlTest.savedSequence);
          const {phases,transition,steps,samples,budget}=data.brief;
          let frames=0;
          const group=phases.map((r,i)=>{
            const startFrame=frames;
            frames+=Math.floor(r.seconds*30+1e-8);
            return {index:i+1,activity:r.activity,gesture:r.gesture,hand:r.hand,startFrame,endFrame:frames,reviewRequired:true};
          });
          const candidates=budget.generations?samples:0;
          const estimate={frames,steps,candidates,frameSteps:frames*candidates*steps,
            unit:'frame_steps',providerTokens:null,previewCap:budget.reviews};
          const matches=items.filter(m=>m.frames===frames && (!data.brief.refs || data.brief.refs.includes(m.ref))).slice(0,2)
            .map(m=>({ref:m.ref,sha256:m.sha256,frames:m.frames,fps:m.fps,candidate:m.candidate,previews:1,verified:false}));
          const sequence={frames,transition,phases:group};
          const used=Object.fromEntries(Object.keys(budget).map(k=>[k,0]));
          const proposal={sequence,estimate,step:1,briefId:'8'.repeat(64),executed:false,budget:{limits:budget,used},matches,
            stage:matches.length?'audition':candidates?'generate':'stop',reasons:[matches.length?'verify_existing':'no_match','INJECT_ME']};
          if (proposal.stage!=='stop') {
            proposal.next={tool:matches.length?'motion_audition':'kimodo_generate',arguments:{private:'DO_NOT_USE'}};
            if (data.brief.suggestTimeMap) proposal.briefId='6'.repeat(64);
            if (data.brief.patch) {
              proposal.stage='generate';
              proposal.reasons=['local_edit'];
              proposal.next.tool='kimodo_generate';
              estimate.generatedFrames=data.brief.patch.endFrame-data.brief.patch.startFrame;
              estimate.frameSteps=estimate.generatedFrames*steps;
            } else if (data.brief.timeMap) {
              proposal.stage='repair';
              proposal.reasons=['local_edit'];
              proposal.next.tool='motion_compose';
            } else hlTest.savedSequence=structuredClone(proposal);
          }
          if (hlTest.badSequence) sequence.phases[0].reviewRequired=false;
          return json(proposal);
        }
        if (data.action==='brief' && (data.brief.actions || data.brief.id)) {
          if (hlTest.holdSet) await new Promise(resolve=>hlTest.finishSet=resolve);
          const id=data.brief.id, pick=items[1];
          const quote={unit:'frame_steps',providerTokens:null,steps:24,candidates:0,frameSteps:0,previewCap:0};
          const zero={generations:0,candidates:0,auditions:0,frameSteps:0,repairs:0,reviews:0};
          const meta={executed:false,reviewRequired:true,step:1,stockCount:0,briefId:'d'.repeat(64),
            coverage:{scanned:40,total:85,considered:0,truncated:true}};
          if (id==='a'.repeat(64)) {
            return json({briefId:id,stage:'audition',executed:false,reasons:['verify_existing'],step:1,
              budget:{limits:{...zero,auditions:1},used:zero},estimate:{...quote,frames:120},
              matches:[{ref:pick.ref,sha256:pick.sha256,candidate:2,frames:120,fps:30,previews:1,verified:false}],
              next:{tool:'motion_audition',arguments:{value:'DO_NOT_USE'}}});
          }
          if (id==='f'.repeat(64)) return json({ok:false,code:'rlink.brief'});
          if (id==='c'.repeat(64)) {
            const first={source:'library',activity:'walk',frames:120,audition:'4'.repeat(32),status:'shortlisted',
              ref:pick.ref,sha256:pick.sha256,candidate:hlTest.changedOrdinal?1:2,intent:'supported',score:95};
            const second={activity:'run',frames:120,audition:'3'.repeat(32),source:'library',status:'intent_unconfirmed'};
            return json({...meta,briefId:hlTest.wrongId?'0'.repeat(64):id,stage:'stop',step:3,stockCount:2,
              reasons:['intent_unconfirmed','insufficient_budget'],coverage:{...meta.coverage,considered:2},
              budget:{limits:{...zero,auditions:2},used:{...zero,auditions:2}},last:{run:second.audition},
              estimate:{...quote,frames:120,candidates:1,frameSteps:2880},missing:['run'],items:[first,second]});
          }
          if (id) return json(hlTest.savedSet);
          const {actions,steps,budget}=data.brief;
          const group=actions.map(r=>({activity:r.activity,status:'pending',frames:Math.floor(r.seconds*30+1e-8)}));
          const missing=actions.map(r=>r.activity),frames=group.reduce((n,r)=>n+r.frames,0);
          const estimate={...quote,frames,steps,candidates:actions.length,frameSteps:frames*steps};
          const fits=budget.generations && budget.candidates>=actions.length && budget.auditions>=actions.length && budget.frameSteps>=estimate.frameSteps;
          const proposal={...meta,estimate,items:group,missing,budget:{limits:budget,used:zero},
            stage:fits?'generate':'stop',reasons:[fits?'no_match':'insufficient_budget']};
          if (fits) {
            proposal.next={tool:'kimodo_generate',arguments:{prompt:'DO_NOT_USE',path:'PRIVATE_FILE'}};
            hlTest.savedSet=proposal;
          }
          if (hlTest.badSet) proposal.items[0].status='shortlisted';
          return json(proposal);
        }
        if (data.action==='brief') {
          const {budget,constrained,space,samples,steps,seconds}=data.brief;
          if (hlTest.holdBrief) await new Promise(resolve=>hlTest.finishBrief=resolve);
          const frames=Math.floor(seconds*30+1e-8);
          const limits={frameSteps:frames*budget.candidates*steps,...budget};
          const candidates=!budget.auditions || !budget.generations?0:Math.min(samples,budget.candidates,Math.floor(limits.frameSteps/(frames*steps)));
          const frameSteps=frames*candidates*steps;
          const used=Object.fromEntries(Object.keys(limits).map(k=>[k,0]));
          const reasons=constrained && !space?['missing_space']:!budget.auditions?['insufficient_budget']:[];
          const source=data.brief.refs || data.brief.referenceRef?items[0]:items[1];
          const style=items.find(i=>i.ref===data.brief.referenceRef);
          const hit={ref:source.ref,sha256:source.sha256,candidate:source.candidate,frames:source.frames,fps:source.fps,verified:false,previews:1};
          return json({executed:!!hlTest.badBrief,briefId:'a'.repeat(64),stage:reasons.length?'blocked':'audition',
            reference:style && {ref:style.ref,sha256:hlTest.changedStyle?source.sha256:style.sha256,frames:style.frames,advisoryOnly:true},
            reasons:reasons.length?reasons:['verify_existing','INJECT_ME'],
            matches:reasons.length?[]:hlTest.badMatches?[{...hit,ref:items[1].ref},{...hit,verified:true},{...hit,ref:'INJECT_ME'}]:[hit],
            budget:{limits,used},estimate:{frames,candidates,steps,frameSteps,unit:'frame_steps',previewCap:limits.reviews,providerTokens:null},
            next:{tool:hlTest.allowReview?'motion_audition':'kimodo_generate',arguments:{sensitive:'INJECT_ME'}}});
        }
        if (data.action==='studio') return json({studio:'TEST_STUDIO',referenceWorker:{engine:'2.0.0',registered:'0.1.0'},
          grants:[{engine:'ue',alias:'test_project',writable:false}],
          items:data.scan?[{id:'a'.repeat(32),path:'jobs/fixture/motion.npz',sha256:'b'.repeat(64),quality_gate:'fail'}]:[]});
        if (data.action==='library') {
          if (hlTest.blank) return json({items:[],total:0,editAllowed:true});
          if (hlTest.download==='hold') items[0].sha256='${lateHash}';
          const results=items.filter(i=>(!data.startSupport || data.startSupport===i.profile?.startSupport) &&
            (!data.skeleton || data.skeleton===i.skeleton) && (!data.query || i.labels?.includes(data.query) ||
              i.ref===data.query || i.catalog.category===data.query || i.catalog.tags.includes(data.query)) &&
            (!data.favorite || i.catalog.favorite) && (!data.loopMode || data.loopMode===i.loop?.after?.mode) &&
            (data.speedMin==null || i.profile?.averageSpeedMetresPerSecond>=data.speedMin) &&
            (data.speedMax==null || i.profile?.averageSpeedMetresPerSecond<=data.speedMax));
          if (hlTest.staleTrial) return json({items:results.map(r=>({...r,sha256:'e'.repeat(64)})),total:results.length});
          if (hlTest.changedRate) return json({items:results.map(r=>({...r,fps:60})),total:results.length});
          return json({items:results,total:results.length,offset:0,editAllowed:hlTest.edit});
        }
        if (data.action==='compare') {
          const candidates=[data.ref,data.otherRef].map(ref=>items.find(a=>a.ref===ref));
          if (hlTest.changed) candidates[0]={...candidates[0],sha256:'f'.repeat(64)};
          return json({candidates});
        }
        if (data.action==='impact') return json({nodes:[history[0]],downstream:[history[0].run],needsRepair:[history[1].run],reusable:['2'.repeat(32)]});
        if (data.action==='rebuild') return json({tasks:[{run:history[0].run,action:'recompose'}],reused:[history[1].run]});
        const plan={id:'8'.repeat(32),updated:Date.now(),state:'review',done:1,total:2,blocked:1,
          ref:items[0].ref,replacement:items[1].ref,track:'walk',expectedRevision:1};
        if (data.action==='plans') return json({items:[plan],total:1});
        if (data.action==='plan' && data.offset===24) return json({plan:{...plan,total:25,offset:24,partial:false,
          nodes:[{run:history[0].run,operation:'motion_analyze',state:'waiting',parents:[history[1].run],reason:'blocked'}]}});
        if (data.action==='plan') return json({plan:{...plan,total:25,offset:0,partial:true,nodes:[
          {run:history[0].run,operation:'motion_compose',state:'reuse'},
          {run:history[1].run,operation:'motion_editor_import',state:'review',reason:'authorization_required'}]}});
        if (data.action==='tracks' && hlTest.blank) return json({tracks:[],total:0,editAllowed:true});
        if (data.action==='tracks') return json({tracks:[{track:'walk',revision:hlTest.rev,ref:items[0].ref,layers:2}],total:1,editAllowed:hlTest.edit});
        const current=items[hlTest.chosen], revision=data.revision||hlTest.rev;
        const dialogue={index:1,ref:'rlink:'+history[0].run+':3',sha256:'e'.repeat(64),lane:'speech',type:'transcript',
          atMs:0,inMs:0,outMs:2000,endMs:2000,precision:'chunk',
          cues:[{index:0,startMs:100,endMs:880,sourceStartMs:100,sourceEndMs:880}]};
        if (hlTest.energy) {
          Object.assign(dialogue,{type:'audio',precision:'energy',lane:'audio'});
          if (hlTest.energy==='empty') dialogue.cues=[];
        }
        if (data.action==='media') return json({items:[{...dialogue,durationMs:2000,cueCount:dialogue.cues.length}],total:1});
        if (data.action==='suggest') {
          if (data.suggestion?.mode==='dialogue') {
            const s=data.suggestion;
            if (hlTest.beatIssue) return Response.json({ok:false,error:{code:'rlink.timing',
              params:{reason:hlTest.beatIssue,beatIndex:1},message:'PRIVATE_DETAIL'}},{status:400});
            const p={mode:'dialogue',cueLayer:dialogue.index,cueRef:dialogue.ref,cueSha256:dialogue.sha256,
              precision:dialogue.precision,revision,latestRevision:hlTest.rev,startMs:100,endMs:2110,frames:60,
              beats:[{...s.beats[0],cueMs:100,targetMs:100,sourceFrame:0,endFrame:30,errorMs:0},
                {...s.beats[1],cueMs:880,targetMs:1110,sourceFrame:30,endFrame:60,errorMs:-10}],
              brief:{phases:[{activity:'interaction',seconds:1,gesture:'stop-hand',hand:'right'},
                {activity:'interaction',seconds:1,gesture:'lower-hand',hand:'left'}],
                transition:5,budget:{generations:0,candidates:0,reviews:0,repairs:0,auditions:1,frameSteps:0}},
              next:{tool:'PRIVATE_DETAIL',arguments:{prompt:'PRIVATE_DETAIL'}}};
            if (hlTest.wrongBeat==='identity') p.cueSha256='c'.repeat(64);
            if (hlTest.wrongBeat==='budget') p.brief.budget.generations=1;
            if (hlTest.wrongBeat==='clock') p.beats[1].errorMs=0;
            if (hlTest.wrongBeat==='revision') p.latestRevision++;
            if (hlTest.delayBeat) await new Promise(resolve=>hlTest.releaseBeat=resolve);
            return json(p);
          }
          if (data.suggestion?.mode==='anchors') {
            if (hlTest.blockPoints) return json({ok:false,code:'rlink.dependency'});
            const s=data.suggestion;
            if (hlTest.lockPoints) {
              const points=s.anchors.map(a=>({...a,cueMs:a.edge==='start'?100:880,
                frameMs:Math.round(a.sourceFrame*1000/30),errorMs:-100,outsideTolerance:true}));
              const conflicts=[{motionIndex:0,lock:'dependency',deltaMs:0,minimumFreeErrorMs:0,minimumErrorMs:100,points}];
              const params={revision,latestRevision:hlTest.rev,precision:dialogue.precision,
                toleranceMs:s.toleranceMs,minimumErrorMs:100,conflicts};
              if (hlTest.lockPoints==='stale') params.latestRevision++;
              return Response.json({ok:false,error:{code:'rlink.dependency',params,message:'PRIVATE_DETAIL'}},{status:400});
            }
            const proposal={...s,revision,latestRevision:hlTest.rev,editAllowed:hlTest.edit,proposalId:'a'.repeat(64),
              precision:dialogue.precision,cueRef:dialogue.ref,cueSha256:dialogue.sha256,items:[],total:0,partial:false,
              maxErrorMs:0,affected:[0],shifts:[{motionIndex:0,motionRef:current.ref,motionSha256:current.sha256,
                fromMs:0,toMs:100,deltaMs:100,maxErrorMs:0}],
              anchors:s.anchors.map(a=>({...a,errorMs:0,cueMs:a.edge==='start'?100:880,frameMs:100+Math.round(a.sourceFrame*1000/30)}))};
            if (hlTest.wrongPoints) proposal.shifts[0].motionSha256='a'.repeat(64);
            if (hlTest.delayPoints) await new Promise(resolve=>hlTest.releasePoints=resolve);
            return json(proposal);
          }
          if (data.mode==='motion') return json({ok:false,code:'rlink.dependency'});
          const event={cueIndex:0,startMs:100,endMs:880};
          const proposal={...data,revision,latestRevision:hlTest.rev,editAllowed:hlTest.edit,
            cueRef:dialogue.ref,cueSha256:dialogue.sha256,precision:dialogue.precision,proposalId:'a'.repeat(64),affected:[],
            items:[{...event,kind:'start',event:'voice_start',atMs:100},{...event,kind:'gesture',event:'gesture',atMs:490},
              {...event,kind:'end',event:'voice_end',atMs:879}],total:3,partial:false};
          if (hlTest.energy==='active') for (const e of proposal.items) e.event=e.event.replace('voice_','sound_');
          if (hlTest.damagedPlan) proposal.cueSha256='c'.repeat(64);
          if (hlTest.latePlan) await new Promise(resolve=>hlTest.finishPlan=resolve);
          return json(proposal);
        }
        if (data.action==='align') {
          if (hlTest.blocked) return json({ok:false,code:'rlink.dependency'});
          const a=data.anchor, cueMs=100, frameMs=cueMs+a.offsetMs, fromMs=hlTest.anchor?.toMs || 0;
          const toMs=frameMs-Math.round(a.sourceFrame*1000/30), deltaMs=toMs-fromMs;
          hlTest.proposed={...a,revision,latestRevision:hlTest.rev,manual:true,motionRef:current.ref,motionSha256:current.sha256,
            cueRef:dialogue.ref,cueSha256:dialogue.sha256,precision:dialogue.precision,frameMs,cueMs,deltaMs,fromMs,toMs,affected:[0]};
          return json(hlTest.proposed);
        }
        if (data.action==='selected') return json(data.track==='walk' ? {revision,latestRevision:hlTest.rev,run:current.run,
          ref:current.ref,digest:current.digest,state:'partial',layers:2,editAllowed:hlTest.edit} : {revision:0,latestRevision:0,editAllowed:hlTest.edit});
        if (data.action==='rebind') {
          const choices=[current,{...current,ref:'rlink:'+current.run+':9'}].map(({ref,run})=>({ref,run}));
          const selected=choices.find(c=>c.ref===data.bindings?.a1);
          return json({ready:!!selected,editAllowed:hlTest.edit,selection:selected && {...selected,digest:current.digest},
            items:[{...transfer.assets[0],state:hlTest.missing?'missing':selected?'bound':'ambiguous',ref:selected?.ref,choices}]});
        }
        if (data.action==='select') {
          if (!hlTest.edit) throw Error('read-only select');
          if (data.catalog) {
            const source=items.find(i=>i.ref===data.ref);
            if (!source || source.digest!==data.digest || source.run!==data.run || data.track!=='library' ||
              data.preserveLayers || data.layers) throw Error('candidate binding');
            if (hlTest.conflict || source.catalog.revision!==data.expectedRevision) return json({ok:false,code:'rlink.conflict'});
            const catalog={...data.catalog,revision:source.catalog.revision+1};
            if (!hlTest.wrongCard) source.catalog=catalog;
            return json({ref:hlTest.wrongCard?items[1].ref:data.ref,run:data.run,catalog,scope:'catalog_only'});
          }
          if (hlTest.conflict || data.expectedRevision!==hlTest.rev) return json({ok:false,code:'rlink.conflict'});
          if (data.planFrom) return json({plan});
          if (data.marker) hlTest.events.push(data.marker);
          if (data.addLayer) hlTest.mediaLayer=data.addLayer;
          if (data.anchor) hlTest.anchor=hlTest.proposed;
          hlTest.chosen=items.findIndex(a=>a.ref===data.ref);
          return json({revision:++hlTest.rev});
        }
        if (data.action==='timeline') {
          const start=data.startMs||0,end=data.endMs||4000;
          const anchor=!hlTest.energy && revision===hlTest.rev ? hlTest.anchor : undefined;
          return json({revision,latestRevision:hlTest.rev,durationMs:4000,window:[start,end],events:hlTest.events,anchor,tracks:[
            {index:0,lane:'main',ref:current.ref,sha256:current.sha256,atMs:anchor?.toMs || 0,inMs:0,outMs:4000,fps:30,
              endMs:4000,type:'motion.clip',sourceFrames:[Math.floor(.03*start),Math.ceil(.03*end)],seams:[{startMs:400,endMs:600}]},
            dialogue,...(!hlTest.energy && hlTest.mediaLayer?[{...dialogue,index:2,lane:hlTest.mediaLayer.lane}]:[])
          ]});
        }
        if (data.action==='list') return json({items:history,total:history.length});
        if (data.action==='inspect') return json({receipt:history.find(r=>r.run===data.run)});
        throw Error('unmatched action: '+data.action);
      };
    })()`);
    if (!await evaluate("!!document.querySelector('#toolPane [data-tab=artifacts]')?.getClientRects().length")) await click('#toggleToolsBtn');
    await click('#toolPane [data-tab=artifacts]');
    ok(await wait("document.querySelector('#tab-artifacts')?.classList.contains('active') && !!document.querySelector('#hyperlinkProjectBtn')?.getClientRects().length"),
      'project entry is visible from the workbench artifact panel');
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelectorAll('.hl-entry').length===3") ,'three bound masters listed');
    ok(await evaluate("document.querySelector('.hl-pane').textContent.includes('3 / 4') && document.querySelector('.hl-metrics').textContent.includes('90 mm')"), 'partial batch and continuous-contact drift visible');
    ok(await evaluate("document.querySelector('.hl-pane').textContent.includes('连续支撑样本较少') && document.querySelector('.hl-metrics').textContent.includes('12.5 %')"),
      'weak support retains coverage and warns against drawing conclusions from drift');
    ok(await evaluate("document.querySelector('.hl-pane').textContent.includes('提示词 1 / 3')"),
      'batch slot requires matching candidate identity and frame count');
    await click('[data-go=evidence]');
    ok(await evaluate("document.querySelector('[data-group=analysis]')?.open && document.querySelector('[data-group=body]')?.open && document.querySelector('[data-go=evidence]').textContent.includes('8–25')"),
      'the candidate header identifies partial analysis coverage and opens its failing evidence directly');
    await click('[data-group=body] summary');
    await click('[data-group=analysis] summary');
    ok(await evaluate("hlTest.calls[0].action==='library' && hlTest.calls.every(c=>['library','modules','covers'].includes(c.action)) && hlTest.views.every(ref=>ref==="+JSON.stringify(takes[0].ref)+")"),
      'opening only reads: the list, the modules, the kept small pictures and the file of the take that is shown, never a film and never a tool');
    for (const error of ['wrongHash','long','large','mime','stale']) {
      await evaluate('hlTest.download='+JSON.stringify(error));
      await click('[data-download=master]');
      ok(await wait("!!document.querySelector('.hl-download [role=alert]') && !hlTest.masters && hlTest.calls.at(-1).sha256==='1'.repeat(64) && hlTest.calls.at(-1).ref.endsWith(':1')"),
        'no master download URL after '+error);
    }
    await evaluate("hlTest.download=''");
    await click('[data-copy=ref]');
    ok(await wait("hlTest.copied==="+JSON.stringify(takes[0].ref)),'copy button writes only the selected reference');
    await evaluate("hlTest.copyBlocked=true");
    await click('[data-copy=ref]');
    ok(await wait("document.activeElement.readOnly && document.activeElement.selectionStart===0 && document.activeElement.selectionEnd===hlTest.copied.length"),
      'without clipboard access the exact reference is selected for manual copying');
    await click('[data-group=selectVersion] summary');
    await type('[data-group=selectVersion] input','walk');
    await click('[data-group=selectVersion] form button');
    await click('[data-group=selectVersion] .hl-stack .hl-stack .hl-tools button:nth-child(2)');
    ok(await evaluate("document.querySelector('[data-group=selectVersion] input').value==='walk_copy' && !document.querySelector('[data-group=selectVersion] .primary') && !hlTest.calls.some(c=>c.action==='select')"),
      'choosing another track for an existing selection only suggests a name');
    await click('.hl-entry');
    await click('.hl-player button');
    ok(await wait("document.querySelector('.hl-player video')?.readyState>=2"), 'real local H.264 preview loads after digest check');
    if (!await evaluate("!!document.querySelector('.hl-player video')")) throw Error(await evaluate("document.querySelector('.hl-pane').textContent"));
    const proxyText=['zh-CN','en-US'].map(l=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'../ruyi-workbench/app/public/locales',l+'.json'),'utf8'))['hl.proxy']);
    ok(await evaluate("(async()=>{const label=(await import('/js/i18n.js')).t('hl.proxy');return "+JSON.stringify(proxyText)+
      ".includes(label) && [...document.querySelectorAll('.hl-media .hl-tools *')].some(n=>!n.childElementCount && n.textContent===label);})()"),
      'a 15-point preview is labelled as a proxy of the full skeleton');
    await click('.hl-player-controls button:nth-of-type(3)');
    ok(await wait("Math.abs(document.querySelector('.hl-player video').currentTime-1/30)<.005"), 'single-step uses zero-based source frames');
    await screenshot('review-dark');
    await click('[data-group=interval] summary');
    await click('.hl-measurements button');
    ok(await wait("document.querySelector('.hl-scrub')?.value==='12' && document.querySelectorAll('[data-group=interval] input')[1].value==='23'"),
      'master drift window jumps to the original start and displays the inclusive last frame');
    await click('[data-group=analysis] summary');
    await click('[data-group=analysis] [data-sole=measured] summary');
    ok(await evaluate("['未指定地面','右脚趾尖','第 18 帧','3.254 mm'].every(s=>document.querySelector('[data-group=analysis] [data-sole]').innerText.includes(s)) && !document.querySelector('[data-group=analysis] [data-sole]').innerText.includes('穿入 0 mm')"),
      'a cropped analysis keeps the absolute low point but never invents ground clearance');
    await click('[data-group=analysis] [data-sole-frame="18"]');
    ok(await wait("document.querySelector('.hl-scrub')?.value==='18' && [...document.querySelectorAll('[data-group=interval][open] input[type=number]')].map(f=>f.value).join()==='18,18'"),
      'the foot point jumps to one original frame without applying a crop offset twice');
    await click('[data-group=analysis] .hl-tools button');
    ok(await wait("document.querySelector('.hl-scrub')?.value==='13' && document.querySelector('[data-group=interval]').open"),
      'range-specific issue links to the recorded source frame');
    await click('[data-group=analysis] [data-group=scene] summary');
    await click('[data-group=analysis] [data-peak=maxPenetrationMetres]');
    ok(await wait("document.querySelector('.hl-scrub').value==='11' && document.querySelectorAll('[data-group=interval] input')[1].value==='11'"),
      'the scene penetration peak opens a single absolute source frame');
    await click('[data-group=analysis] [data-peak=maxHoverMetres]');
    ok(await wait("document.querySelector('.hl-scrub').value==='13' && document.querySelector('[data-group=analysis] [data-peak=maxHoverMetres]').textContent.includes('25 mm')"),
      'hover evidence and its own source frame remain distinct from penetration');
    await click('[data-group=analysis] [data-group=scene] li:nth-child(2) [data-peak=maxPenetrationMetres]');
    ok(await wait("document.querySelector('.hl-scrub').value==='21' && document.querySelectorAll('[data-group=interval] input')[1].value==='22' && ['帧间穿入 1 次','6 mm','50%'].every(t=>document.querySelector('[data-group=analysis] [data-group=scene] li:nth-child(2)').textContent.includes(t))"),
      'a collision between sampled poses opens both source frames even when neither endpoint is inside');
    await click('[data-group=analysis] [data-group=body] summary');
    ok(await evaluate("(()=>{const n=document.querySelector('[data-group=body]');return n.textContent.includes('硬性要求未达标 1 项') && n.textContent.includes('左膝屈曲') && !n.textContent.includes('99.4') && n.querySelectorAll('.hl-support-band span').length===3})()"),
      'a high soft score never hides a failed knee limit and support segments preserve source order');
    await click('[data-inspect=leftKneeFlexion]');
    ok(await wait("document.querySelector('.hl-scrub').value==='20' && document.querySelectorAll('[data-group=interval] input')[1].value==='20'"),
      'joint issue seeks a single absolute source frame');
    await click('[data-inspect=peakSpeedDegreesPerSecond]');
    ok(await wait("document.querySelector('.hl-scrub').value==='18' && document.querySelectorAll('[data-group=interval] input')[1].value==='19'"),
      'angular speed covers both contributing frames');
    await evaluate("document.querySelector('.hl-angle select').selectedIndex=1;document.querySelector('.hl-angle select').dispatchEvent(new Event('change'))");
    ok(await evaluate("document.querySelector('.hl-joint-map [transform]')?.getAttribute('transform')==='translate(30 151)'"),
      'the front locator follows the selected ankle on the correct side');
    ok(await evaluate("document.querySelector('.hl-angle').textContent.includes('角度跨度 2°') && !document.querySelector('.hl-angle').textContent.includes('358°')"),
      'wrapped angle shows the measured continuous span');
    await evaluate("document.querySelector('.hl-footing select').selectedIndex=1");
    await click('[data-inspect=support]');
    ok(await wait("document.querySelector('.hl-scrub').value==='14' && document.querySelectorAll('[data-group=interval] input')[1].value==='19'"),
      'a run of no detected support can be inspected without classifying the motion');
    await click('[data-group=analysis] [data-group=space] summary');
    await click('[data-group=spaceGeometry] summary');
    ok(await evaluate("['帧间穿入 1 次','16 mm','50%','4–5'].every(k=>document.querySelector('[data-group=space]').textContent.includes(k))"),
      'between-frame collisions distinguish interpolation, millimetres and segment indices');
    await click('[data-inspect=space]');
    ok(await wait("document.querySelector('.hl-scrub').value==='15' && document.querySelectorAll('[data-group=interval] input')[1].value==='16'"),
      'an interpolated peak selects both original frames');
    await click('[data-group=analysis] [data-group=space] li:nth-child(2) [data-inspect=space]');
    ok(await wait("document.querySelector('.hl-scrub').value==='23' && document.querySelectorAll('[data-group=interval] input')[1].value==='24' && ['帧间超出可达范围','16.5 mm','50%'].every(t=>document.querySelector('[data-group=analysis] [data-group=space] li:nth-child(2)').textContent.includes(t))"),
      'an out-of-reach interval has its own finding and both source frames');
    await evaluate("document.querySelector('[data-group=space]').scrollIntoView({block:'center'})");
    await screenshot('space-interpolation');
    await click('.hl-pane > [data-group=scene] summary');
    ok(await evaluate("document.querySelector('.hl-pane > [data-group=scene]').textContent.includes('24 mm') && document.querySelector('.hl-pane > [data-group=scene] table').textContent.includes('25 mm')"),
      'master scene correction distinguishes attempted displacement and before/after measurements');
    await evaluate("document.querySelector('.hl-pane > [data-group=scene]').scrollIntoView({block:'center'})");
    await screenshot('scene-correction');
    await click('[data-group=loopEvidence] summary');
    ok(await evaluate("document.querySelector('[data-group=loopEvidence]').textContent.includes('20 mm') && document.querySelector('[data-group=loopEvidence]').textContent.includes('59')"),
      'loop evidence reports a closure error and period');
    await click('[data-group=repairEvidence] summary');
    ok(await evaluate("document.querySelector('[data-group=repairEvidence]').textContent.includes('4 mm') && document.querySelector('[data-group=repairEvidence]').textContent.includes('已撤回')"),
      'repair distinguishes rejected stages from delivered measurements');
    await click('[data-group=timing] summary');
    ok(await evaluate("['CPU','1.2 s','920 ms','816 ms'].every(s=>document.querySelector('[data-group=timing]').textContent.includes(s))"),
      'job timing keeps first preview and round inference times distinct');
    await click('.hl-search [aria-expanded]');
    await type('.hl-search input[type=search]','walk');
    await type('.hl-advanced input[type=text]','somaskel77');
    await type('.hl-advanced input[type=number]',130);
    await type('.hl-advanced .hl-field:nth-child(3) input',120);
    await click('.hl-search button');
    ok(await evaluate("!document.querySelector('.hl-advanced [role=alert]').hidden && hlTest.calls.filter(c=>c.action==='library').length===1"),
      'invalid frame filters stay local');
    await type('.hl-advanced input[type=number]',90);
    await type('.hl-advanced select','left');
    await click('.hl-search button');
    ok(await wait("document.querySelectorAll('.hl-entry').length===1 && (c=>c.query==='walk' && c.framesMin===90 && c.framesMax===120 && c.startSupport==='left')(hlTest.calls.findLast(c=>c.action==='library'))"),
      'library combines text, frame and support filters');
    await screenshot('library-dark');
    await click('.hl-search button:nth-of-type(3)');
    if (!await wait("document.querySelectorAll('.hl-entry').length===3")) throw Error('reset filters');
    await click('.hl-entry:nth-child(3)');
    ok(await evaluate("hlTest.urls.size===0 && !document.querySelector('.hl-player') && document.querySelector('.hl-pane').textContent.includes('还没有成片')"), 'switch revokes the blob and mismatched candidate is unavailable');
    ok(await evaluate("document.querySelector('.hl-pane').textContent.includes('主动作可用，预览生成失败') && !document.querySelector('.hl-pane').textContent.includes('未达目标')"),
      'a rendering failure does not turn an accepted master into an insufficient batch');
    ok(await evaluate("document.querySelector('[data-download=master]').disabled && document.querySelector('.hl-download').textContent.includes('128 MiB')"),
      'oversized receipt provides recovery without requesting bytes');
    await click('.hl-entry:nth-child(2)');
    ok(await evaluate("document.querySelector('.hl-entry[aria-pressed=true]').textContent.includes('仅核验主动作') && document.querySelector('.hl-pane').textContent.includes('附属输出待确认')"),
      'master-only verification is explicit in both the rail and candidate details');
    ok(await evaluate("document.querySelector('.hl-entry[aria-pressed=true]').textContent.includes('场景约束未满足') && document.querySelector('[data-group=scene]').textContent.includes('缺失 5 帧') && !document.querySelector('[data-peak]')"),
      'missing scene samples retain an inconclusive status without offering invalid frame jumps');
    ok(await evaluate("document.querySelector('.hl-entry[aria-pressed=true]').textContent.includes('同批偏好排序 1') && document.querySelector('.hl-entry[aria-pressed=true]').textContent.includes('空间要求未满足') && !document.querySelector('.hl-footing') && document.querySelector('[data-group=body]').textContent.includes('连续支撑样本较少')"),
      'the matched ranking never suppresses a simultaneous spatial warning or invents missing support percentages');
    await evaluate('hlTest.corrupt=true');
    await click('.hl-player button');
    ok(await wait("!!document.querySelector('.hl-player [role=alert]') && !hlTest.urls.size"), 'changed video bytes never become a playback URL');
    await evaluate('hlTest.corrupt=false');
    await click('.hl-player button');
    ok(await wait("document.querySelector('.hl-player video')?.readyState>=2"), 'manual retry can recover playback');
    await click('[data-group=interval] summary');
    await click('.hl-peaks button:nth-child(4)');
    ok(await wait("document.querySelector('.hl-scrub')?.value==='16'"),'contact peak selects its source start');
    await click('[data-group=interval] .hl-tools button:nth-of-type(2)');
    ok(await wait("document.querySelectorAll('[data-group=interval] .hl-jobs li').length===3 && hlTest.calls.at(-1).startFrame===16 && hlTest.calls.at(-1).endFrame===18"),'impact uses half-open range and distinguishes affected, reusable and repair jobs');
    await type('[data-group=interval] input',81);
    await click('[data-group=interval] .hl-tools button:nth-of-type(2)');
    ok(await evaluate("!document.querySelector('[data-group=interval] .hl-jobs') && hlTest.calls.filter(c=>c.action==='impact').length===1"),'inverted selection clears stale impact and never sends a request');
    await click('.hl-entry');
    await click('.hl-pinning button');
    await click('.hl-entry:nth-child(2)');
    await evaluate('hlTest.changed=true');
    await click('.hl-pinning .primary');
    ok(await wait("!!document.querySelector('.hl-error [role=alert]') && !document.querySelector('.hl-compare')"),'altered A digest blocks comparison');
    await evaluate('hlTest.changed=false');
    await click('.hl-pinning .primary');
    ok(await wait("!!document.querySelector('.hl-compare') && !hlTest.urls.size"), 'A and B measurements load before either video');
    ok(await evaluate("document.querySelector('.hl-pane').textContent.includes('B · 仅主动作已核验')"),'comparison still identifies master-only scope');
    await click('.hl-player button');
    ok(await wait("document.querySelectorAll('.hl-player video').length===2 && hlTest.urls.size===2"),'both bound previews are verified and loaded');
    ok(await evaluate("document.querySelector('.hl-scrub').min==='3' && document.querySelector('.hl-scrub').max==='29'"),
      'different offsets clip the playhead to the actual intersection');
    await click('.hl-player-controls button:nth-of-type(3)');
    ok(await wait("[...document.querySelectorAll('.hl-player video')].every((v,i)=>Math.abs(v.currentTime-(i?1:4)/30)<.005)"),
      'next frame maps source frame 4 to different video timestamps');
    await type('.hl-jump input',30);
    await click('.hl-jump button');
    ok(await evaluate("!document.querySelector('.hl-jump input').validity.valid && document.querySelector('.hl-scrub').value==='4'"),
      'jump rejects a source frame outside the overlap');
    await type('.hl-jump input',17);
    await click('.hl-jump button');
    ok(await wait("[...document.querySelectorAll('.hl-player video')].every((v,i)=>Math.abs(v.currentTime-(i?14:17)/30)<.005)"),
      'direct source-frame jump respects each preview start offset');
    ok(await evaluate("!!document.querySelector('[data-inspect=A]') && !document.querySelector('[data-inspect=B]') && document.querySelector('.hl-pair-peaks').textContent.includes('分别打开')"),
      'an interpolated interval cut by shared coverage is unavailable in paired review');
    await click('[data-inspect=A]');
    ok(await wait("[...document.querySelectorAll('.hl-player video')].every((v,i)=>Math.abs(v.currentTime-(i?17:20)/30)<.005)"),
      'joint flags seek both previews using each offset');
    await click('[data-inspect=A]:nth-child(2)');
    ok(await wait("[...document.querySelectorAll('.hl-player video')].every((v,i)=>Math.abs(v.currentTime-(i?12:15)/30)<.005)"),
      'interpolated collision comparison begins at the earlier measured source frame');
    await screenshot('comparison-dark');
    await click('[data-group=rebuild] summary');
    await click('[data-group=rebuild] button');
    ok(await wait("document.querySelectorAll('.hl-jobs li').length===2"),'rebuild estimate shows recomposition and reuse separately');
    ok(await wait("document.querySelector('[data-group=createPlan]')?.open && document.querySelector('[data-group=createPlan] input').value==='walk'"),
      'the unique track using A is suggested after estimating');
    await type('[data-group=createPlan] input','walk');
    await click('[data-group=createPlan] form button');
    if (!await wait("!!document.querySelector('[data-group=createPlan] .primary')")) throw Error('missing save plan');
    await click('[data-group=createPlan] .primary');
    ok(await wait("hlTest.calls.at(-1).planFrom?.endsWith(':1') && hlTest.calls.at(-1).ref.endsWith(':2') && !hlTest.calls.at(-1).preserveLayers && hlTest.rev===1"), 'saving a plan does not select the replacement');
    await click('[data-group=createPlan] .hl-stack .hl-stack button');
    ok(await wait("document.querySelector('[data-group=plans]')?.open && hlTest.calls.at(-1).planId==='8'.repeat(32)"),
      'saved plan shortcut addresses its exact ID');
    ok(await wait("document.querySelector('.hl-jobs')?.textContent.includes('需授权') && !hlTest.urls.size"),'multi-step plan shows required editor approval and releases comparison media');
    await screenshot('plan-dark');
    await click('[data-group=plans] .hl-tools button');
    ok(await wait("document.querySelector('.hl-jobs')?.textContent.includes('依赖受阻') && hlTest.calls.at(-1).offset===24"),'expanded plan advances through the server node pages');
    await click('.hl-timeline > button');
    ok(await wait("document.querySelector('[data-group=plans]')?.open===false && hlTest.calls.at(-1).action==='plans'"),
      'plan detail can return to the full list');
    await click('[data-group=plans] summary');
    ok(await wait("!!document.querySelector('.hl-jobs li')"),'a listed plan can be manually expanded');
    await click('[data-section=studio]');
    ok(await wait("document.querySelector('.hl-content')?.textContent.includes('test_project') && document.querySelector('.hl-content')?.textContent.includes('0.1.0')"),'studio shows engine mapping and granted alias');
    await evaluate("Array.from(document.querySelectorAll('.hl-content button')).find(b=>b.dataset.go==='scan')?.click()");
    ok(await wait("document.querySelector('.hl-content')?.textContent.includes('质量未通过') && document.querySelector('.hl-content input')?.checked===false"),'a failed master is marked and never checked automatically');
    await click('[data-section=library]');
    if (!await wait("document.querySelectorAll('.hl-entry').length===3")) throw Error('missing candidates');
    await click('.hl-entry:nth-child(3)');
    await click('[data-group=selectVersion] summary');
    await type('[data-group=selectVersion] input','walk');
    await click('[data-group=selectVersion] form button');
    if (!await wait("!!document.querySelector('[data-group=selectVersion] .primary')")) throw Error('missing select button');
    await evaluate('hlTest.conflict=true');
    await click('[data-group=selectVersion] .primary');
    ok(await wait("!!document.querySelector('[data-group=selectVersion] [role=alert]') && !document.querySelector('[data-group=selectVersion] .primary') && hlTest.rev===1"), 'revision race blocks save without an automatic retry');
    await evaluate('hlTest.conflict=false');
    await click('[data-group=selectVersion] form button');
    if (!await wait("!!document.querySelector('[data-group=selectVersion] .primary')")) throw Error('missing new selection after review');
    await click('[data-group=selectVersion] .primary');
    ok(await wait("hlTest.rev===2 && hlTest.chosen===2 && hlTest.calls.at(-1).preserveLayers===true && hlTest.calls.at(-1).expectedRevision===1"), 'existing timeline preserved when explicitly choosing an unreviewed accepted take');
    await click('[data-group=selectVersion] .hl-stack .hl-stack button');
    ok(await wait("document.querySelectorAll('.hl-channel').length===2 && !!document.querySelector('.hl-events button') && !!document.querySelector('.hl-cue')"),'timeline shows clip, speech cues and events');
    await evaluate('hlTest.damagedPlan=true');
    await click('[data-group=orchestrate] summary');
    ok(await wait("!!document.querySelector('.hl-proposals [role=alert]') && !document.querySelector('[data-preview=suggestion]')"),
      'mismatched ASR evidence cannot enter the preview');
    await evaluate('hlTest.damagedPlan=false;hlTest.latePlan=true');
    await click('.hl-suggest button');
    if (!await wait("typeof hlTest.finishPlan==='function'")) throw Error('expected a held plan');
    await type('.hl-suggest input[type=number]',200);
    await evaluate("hlTest.finishPlan();hlTest.latePlan=false;new Promise(resolve=>requestAnimationFrame(resolve))");
    ok(await evaluate("!document.querySelector('.hl-proposals button')"),'stale response cannot re-enable preview after edits');
    await evaluate("const mode=document.querySelectorAll('.hl-suggest select')[1];mode.value='motion';mode.dispatchEvent(new Event('change'))");
    await click('.hl-suggest button');
    ok(await wait("document.querySelector('.hl-proposals [role=alert]')?.textContent.includes('依赖') && !!document.querySelector('.hl-proposals button')"),
      'a dependent motion can be left unchanged while planning events');
    await click('.hl-proposals button');
    ok(await wait("!!document.querySelector('[data-preview=suggestion]') && hlTest.calls.at(-1).mode==='events' && hlTest.calls.at(-1).pauseMs===200"),
      'event-only fallback retains the chosen pause threshold');
    await click('[data-preview=suggestion]');
    ok(await evaluate("document.querySelector('.hl-proposals').textContent.includes('区块') && document.querySelector('.hl-proposals').textContent.includes('词级') && document.querySelectorAll('.hl-event-preview li').length===3 && hlTest.rev===2"),
      'ASR cue suggestions disclose coarse timing and estimated gesture positions');
    await evaluate("hlTest.conflict=true");
    await click('.hl-proposals .primary');
    ok(await wait("!!document.querySelector('.hl-proposals [role=alert]') && !document.querySelector('.hl-proposals .primary') && hlTest.rev===2 && hlTest.calls.at(-1).suggestion?.proposalId==='a'.repeat(64) && !hlTest.calls.at(-1).layers && !hlTest.calls.at(-1).suggestion.items"),
      'publishing an old proposal cannot bypass version checks or replay browser-supplied event rows');
    await evaluate("hlTest.conflict=false");
    await click('.hl-events button');
    ok(await wait("document.querySelector('.hl-window input[max=\"4000\"]')?.value==='940'"), 'marker focuses the bounded timeline window');
    await click('[data-group=addMarker] summary');
    await type('[data-group=addMarker] input[type=text]','step.left');
    await type('[data-group=addMarker] input[type=number]',307);
    await click('[data-group=addMarker] form button');
    ok(await wait("document.querySelectorAll('.hl-events button').length===2 && hlTest.rev===3 && hlTest.events[1].atMs===307 && document.querySelector('.hl-track select option:checked').textContent.includes('3')"),'saving marker appends to the current version and refreshes the track identity');
    await screenshot('timeline-dark');
    await click('.hl-cues [aria-pressed]');
    await type('.hl-pair input',0);
    await evaluate('hlTest.blocked=true');
    await click('.hl-pair button');
    ok(await wait("document.querySelector('[data-group=cueIntervals] [role=alert]')?.textContent.includes('依赖') && !document.querySelector('[data-group=cueIntervals] .primary')"),
      'dependent layers cannot be moved without review');
    await evaluate('hlTest.blocked=false');
    await click('.hl-pair button');
    ok(await wait("!!document.querySelector('[data-group=cueIntervals] .primary') && hlTest.rev===3 && document.querySelector('[data-group=cueIntervals]').textContent.includes('区块')"),
      'preview keeps the current revision and marks the timestamp as a decoder chunk');
    await type('.hl-pair input',1);
    ok(await evaluate("!document.querySelector('[data-group=cueIntervals] .primary')"),'editing a frame invalidates the prior alignment confirmation');
    await click('.hl-pair button');
    if (!await wait("!!document.querySelector('[data-group=cueIntervals] .primary')")) throw Error('missing alignment confirmation');
    await click('[data-group=cueIntervals] .primary');
    ok(await wait("document.querySelector('.hl-anchor')?.textContent.includes('67') && hlTest.rev===4 && hlTest.anchor.sourceFrame===1"),
      'manual anchor keeps its original source frame and rounded shift');
    await click('[data-group=addMedia] summary');
    if (!await wait("!!document.querySelector('[data-group=addMedia] form button')")) throw Error('missing registered media');
    await click('[data-group=addMedia] form button');
    ok(await wait("document.querySelectorAll('.hl-channel').length===3 && hlTest.rev===5 && hlTest.mediaLayer.ref.endsWith(':3')"),
      'adding registered media preserves previous layers');
    await type('.hl-revision input',1);
    await click('.hl-revision button');
    ok(await wait("!!document.querySelector('.hl-channel') && !!document.querySelector('.hl-revision .hl-warn') && !document.querySelector('[data-group=addMarker], [data-group=addMedia], .hl-cues [aria-pressed]')"), 'past revisions cannot be modified');
    await click('.hl-history-action button');
    ok(await wait("!!document.querySelector('.hl-history-action .primary') && hlTest.rev===5 && !document.querySelector('[data-group=orchestrate]')"),
      'an older version requires a separate restore confirmation and cannot be replanned in place');
    await click('.hl-history-action .hl-tools button:last-child');
    ok(await evaluate("!document.querySelector('.hl-history-action .primary') && !hlTest.calls.some(c=>c.restoreRevision)"),
      'declining restore does not send a write request');
    await click('[data-group=restoreTrack] summary');
    await evaluate("hlTest.attach({content:'untrusted text'})");
    ok(await wait("!!document.querySelector('[data-group=restoreTrack] [role=alert]') && !hlTest.calls.some(c=>c.action==='rebind') && !document.querySelector('.hl-project').textContent.includes('untrusted text')"),
      'unrelated JSON rejected locally before the binding request');
    await evaluate("hlTest.missing=true;hlTest.attach()");
    ok(await wait("!!document.querySelector('[data-group=restoreTrack] .hl-jobs li') && !document.querySelector('.hl-restore')"),
      'missing assets cannot advance to the target track');
    await evaluate("hlTest.missing=false;hlTest.attach()");
    ok(await wait("document.querySelector('[data-group=restoreTrack] select')?.options.length===3 && !document.querySelector('.hl-restore')"),
      'same-digest choices are explicit, never resolved by recency');
    await evaluate("document.querySelector('[data-group=restoreTrack] select').selectedIndex=1");
    await click('[data-group=restoreTrack] button');
    ok(await wait("document.querySelector('.hl-restore input')?.value==='walk_copy'"),'rebound selection defaults to a separate track');
    await type('.hl-restore input','walk');
    await click('.hl-restore button');
    if (!await wait("!!document.querySelector('[data-group=restoreTrack] .primary')")) throw Error('missing explicit transfer save');
    await evaluate('hlTest.conflict=true');
    await click('[data-group=restoreTrack] .primary');
    ok(await wait("!!document.querySelector('[data-group=restoreTrack] [role=alert]') && hlTest.calls.at(-1).bindings.a1.endsWith(':3') && hlTest.calls.at(-1).expectedRevision===5 && hlTest.rev===5"),
      'an existing track cannot be overwritten after a revision conflict and the chosen reference is pinned');
    await evaluate('hlTest.conflict=false');
    await evaluate('hlTest.edit=false');
    await click('[data-section=library]');
    if (!await wait("!!document.querySelector('[data-group=selectVersion]')")) throw Error('missing library after history');
    ok(await evaluate("!!document.querySelector('[data-group=catalog]') && !document.querySelector('.hl-catalog')"),
      'read-only catalog offers no edits and does not expose user-authored labels to an agent');
    await click('[data-group=selectVersion] summary');
    await type('[data-group=selectVersion] input','new');
    await click('[data-group=selectVersion] form button');
    ok(await wait("!!document.querySelector('[data-group=selectVersion] .hl-stack .hl-stack button') && !document.querySelector('[data-group=selectVersion] .primary')"),'read-only threads offer drafts instead of a save button');
    await evaluate('hlTest.edit=true');
    await click('.hl-nav [data-section=history]');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('工程已回读验证') && !hlTest.urls.size"), 'project reload evidence requires a verified receipt');
    await click('[data-group=rig] summary');
    ok(await evaluate("['57','-13 mm','P95 3 mm'].every(s=>document.querySelector('[data-group=rig]').textContent.includes(s))"),
      'retargeted support evidence keeps signed height offsets and percentiles');
    await click('.hl-entry:nth-child(12)');
    ok(await wait("!!document.querySelector('[data-group=rigCycle]:not([open])')"),
      'character loop adjustment is available on demand for explicit native reports');
    await click('[data-group=rigCycle] summary');
    ok(await evaluate("['微调 2 条轨道','0.005453°','0.32717°','0.000391°','56 帧','0.000009°','仍需审片'].every(t=>document.querySelector('[data-group=rigCycle]').innerText.includes(t))"),
      'loop readback keeps the small corrections and technical velocity gap distinct from visual review');
    await click('.hl-entry:nth-child(10)');
    ok(await wait("document.querySelector('[data-group=rigComparison]')?.textContent.includes('未采用') && !document.querySelector('[data-group=rigComparison]').textContent.includes('修正前') && !document.querySelector('[data-rig-peak]')"),
      'a rejected correction and an unbound character cannot claim an improvement or open an arbitrary source');
    await click('.hl-entry:nth-child(9)');
    ok(await wait("document.querySelector('[data-group=rigComparison]')?.textContent.includes('角色锁脚已应用') && ['26 帧','11.82 mm','8.92 mm','7.92 mm','4.78 mm','44.36 mm','120 帧','<0.001 mm'].every(s=>document.querySelector('[data-group=rigComparison]').textContent.includes(s)) && !document.querySelector('[data-group=rig]').textContent.includes('P95 3 mm') && document.querySelector('.hl-media').textContent.includes('角色站位 · X 1.5 米 · Z -0.7 米 · 绕 Y 轴转 12.5°') && document.querySelector('.hl-media').textContent.includes('角色比例 · 标准骨架的 1.12 倍')"),
      'native character readback separates planned adjustment, scaled source drift and measured drift from legacy height samples');
    await click('[data-group=rigPeaks] summary');
    ok(await evaluate("document.querySelector('[data-rig-peak=drift]')?.textContent.includes('左脚趾') && document.querySelector('[data-rig-peak=height]').textContent.includes('右脚趾') && document.querySelector('[data-rig-peak=window]').textContent.includes('13–22')"),
      'the peak joint and exact sustained interval stay attached to each diagnostic');
    await evaluate('hlTest.changedRate=true');
    await click('[data-rig-peak=window]');
    ok(await wait("!!document.querySelector('.hl-content [role=alert]') && !document.querySelector('.hl-pane')"),
      'a changed source frame rate rejects the time-based jump even if the stored digest is the same');
    await evaluate('hlTest.changedRate=false');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(9)')")) throw Error('missing character diagnosis after stale metadata');
    await click('.hl-entry:nth-child(9)');
    if (!await wait("!!document.querySelector('[data-rig-peak=window]')")) throw Error('missing support span');
    await click('[data-group=rigPeaks] summary');
    await click('[data-rig-peak=window]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='1' && document.querySelector('.hl-scrub')?.value==='13' && document.querySelectorAll('[data-group=interval] input')[1].value==='22'"),
      'the support interval opens the bound source on its first frame with the full inclusive range selected');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(9)')")) throw Error('missing character diagnostic');
    await click('.hl-entry:nth-child(9)');
    if (!await wait("!!document.querySelector('[data-rig-peak=drift]')")) throw Error('missing character source');
    await click('[data-group=rigPeaks] summary');
    await click('[data-rig-peak=drift]');
    ok(await wait("document.querySelector('.hl-scrub')?.value==='17' && document.querySelectorAll('[data-group=interval] input')[1].value==='17'"),
      'the target drift peak itself can be examined separately from the contact span');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(5)')")) throw Error('missing audition after character checks');
    await click('.hl-entry:nth-child(5)');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('可供复核 1 / 2 条') && document.querySelectorAll('[data-trial]').length===1 && document.querySelector('.hl-audition li:first-child').textContent.includes('输入 2')"),
      'the audition displays the original source index and only offers an exact linked take');
    await click('.hl-audition li:nth-child(2) summary');
    ok(await evaluate("document.querySelector('.hl-audition li:nth-child(2)').textContent.includes('源帧 15–16') && !document.querySelector('.hl-audition li:nth-child(2)').textContent.includes('偏好分')"),
      'failed audition evidence retains the affected frames and suppresses a misleading score');
    await evaluate('hlTest.staleTrial=true');
    await click('[data-trial]');
    ok(await wait("!!document.querySelector('.hl-content [role=alert]') && !document.querySelector('.hl-pane')"),
      'a changed digest prevents the audition opening another file at the same reference');
    await evaluate('hlTest.staleTrial=false');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(5)')")) throw Error('missing audition');
    await click('.hl-entry:nth-child(5)');
    if (!await wait("!!document.querySelector('[data-trial]')")) throw Error('missing original take');
    await click('[data-trial]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && document.querySelector('.hl-meta').textContent.includes('2'.repeat(64))"),
      'the selected audition source reopens the exact take and digest');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(4)')")) throw Error('missing job history');
    await click('.hl-entry:nth-child(6)');
    ok(await wait("!!document.querySelector('[data-group=styleReference]') && document.querySelector('.hl-audition li:first-child').textContent.includes('参考分 90') && !document.querySelector('.hl-audition li:nth-child(2) .hl-tools').textContent.includes('优先复核')"),
      'reference similarity informs preference without promoting an infeasible candidate');
    await click('[data-group=styleReference] summary');
    await click('.hl-audition li:first-child summary');
    ok(await evaluate("['综合偏好 83.5','滞后 6.25%','—'].every(s=>document.querySelector('.hl-audition li:first-child').textContent.includes(s)) && document.querySelector('[data-group=styleReference]').textContent.includes('35%')"),
      'style weighting, phase sign and unavailable support remain distinct');
    await click('.hl-audition li:nth-child(2) summary');
    ok(await evaluate("['障碍物 2','31 mm','10 mm','37.5%','提前 12.5%','不参与推荐'].every(s=>document.querySelector('.hl-audition li:nth-child(2)').textContent.includes(s))"),
      'carried prop collision names the obstacle, tolerance, interval and failed candidate despite a perfect reference score');
    await evaluate("document.querySelector('[data-trial-issue]').scrollIntoView({block:'center'})");
    await screenshot('trial-prop');
    await click('[data-trial-issue]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='1' && document.querySelector('.hl-scrub')?.value==='17' && document.querySelectorAll('[data-group=interval] input')[1].value==='18'"),
      'a prop collision opens exactly the original master and both frames bounding the interpolated peak');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(4)')")) throw Error('missing history after bound collision');
    await click('.hl-entry:nth-child(7)');
    ok(await wait("document.querySelector('.hl-audition li:first-child')?.textContent.includes('停步 · 特征吻合') && document.querySelector('.hl-audition li:first-child').textContent.includes('优先复核') && !document.querySelector('.hl-audition li:last-child').textContent.includes('优先复核')"),
      'a stop gets priority over an otherwise higher-scoring candidate that keeps travelling');
    await click('.hl-audition li:first-child [data-group=trialChecks] summary');
    await click('.hl-audition li:first-child [data-group=cueSignals] summary');
    ok(await evaluate("['4.849 → 3.613 → 0.294 m/s','93.94%','明显减速','26.67%','前进 98.71%'].every(t=>document.querySelector('.hl-audition li:first-child').innerText.includes(t))"),
      'speed windows, braking percentage, support and the underlying movement cue are visible');
    await click('.hl-entry:nth-child(8)');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('暂无推荐') && !document.querySelector('.hl-audition').textContent.includes('优先复核') && document.querySelector('.hl-audition li:last-child').textContent.includes('下限 95%')"),
      'no clip is recommended when a feasible take conflicts and the matching take misses a hard limit');
    await click('.hl-entry:nth-child(11)');
    ok(await wait("document.querySelector('.hl-audition li:first-child')?.textContent.includes('缺少有效的水平路径测量') && !document.querySelector('.hl-audition li:first-child [data-trial-issue]')"),
      'missing route measurements never appear as zero path error or a jump to frame zero');
    await click('.hl-audition li:last-child [data-group=trialChecks] summary');
    ok(await evaluate("['已测 60 帧','103.8 mm','50 mm','第 13 帧'].every(t=>document.querySelector('[data-trial-issue]').innerText.includes(t))"),
      'a failed route exposes its measured frame count, peak error and threshold');
    await click('[data-trial-issue]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='1' && document.querySelector('.hl-scrub')?.value==='13' && document.querySelectorAll('[data-group=interval] input')[1].value==='13'"),
      'route evidence opens exactly the measured error frame in the original motion');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(4)')")) throw Error('missing history after route finding');
    await click('.hl-entry:nth-child(13)');
    ok(await wait("document.querySelector('.hl-audition li:first-child')?.textContent.includes('前进占比 · 未测得') && !document.querySelector('.hl-audition li:first-child [data-trial-issue]')"),
      'unmeasured direction and missing grip cannot appear as measured zero or frame zero');
    ok(await evaluate("document.querySelector('[data-sole=unavailable]')?.textContent.includes('缺少趾尖') && !document.querySelector('[data-sole=unavailable] button')"),
      'four points are inconclusive, with no zero depth or frame shortcut');
    await click('.hl-audition li:last-child [data-group=trialChecks] summary');
    await click('.hl-audition [data-sole=measured] summary');
    ok(await evaluate("['穿入 33.931 mm','最低 Y 坐标 -33.931 mm','右脚趾尖','第 68 帧'].every(s=>document.querySelector('.hl-audition [data-sole=measured]').innerText.includes(s))"),
      'a positive penetration and a negative absolute Y remain distinct');
    ok(await evaluate("['双手间距误差','1116.2 mm','64.753%','倒退 -98.76%','前进 70%'].every(t=>document.querySelector('.hl-audition li:last-child').innerText.includes(t))"),
      'grip interpolation and a signed backwards result remain distinct from the forward acceptance limit');
    await click('[data-trial-issue]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='1' && document.querySelector('.hl-scrub')?.value==='0' && document.querySelectorAll('[data-group=interval] input')[1].value==='1'"),
      'an interpolated grip miss opens the bound take on both bracketing frames');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(4)')")) throw Error('missing history after grip finding');
    await click('.hl-entry:nth-child(14)');
    ok(await wait("document.querySelectorAll('[data-trial-phase]').length===2 && document.querySelector('.hl-pane').innerText.includes('暂无推荐') && document.querySelector('.hl-audition li:first-child').textContent.includes('指定检查') && !document.querySelector('.hl-audition').textContent.includes('优先复核')"),
      'a gesture conflict with passed hard checks and supported movement cues prevents recommendation');
    await click('[data-group=trialChecks] summary');
    await click('[data-trial-phase="1"] summary');
    await click('[data-trial-phase="1"] [data-group=gestureMeasures] summary');
    ok(await evaluate("['22.72°','视线方向','估算落脚次数 · 0'].every(t=>document.querySelector('[data-trial-phase]').innerText.includes(t))"),
      'an upward head measurement is distinct from gaze and a real zero-footfall interval remains visible');
    await click('[data-trial-phase="2"] summary');
    await click('[data-trial-phase="2"] [data-group=gestureMeasures] summary');
    ok(await evaluate("['另一侧手','左手','挥手','-0.15','臂长','第 78 帧','第 60 帧','首次落脚帧'].every(t=>document.querySelector('[data-trial-phase]:last-of-type').innerText.includes(t))"),
      'phase evidence shows handedness, absolute gesture peak, signed measurements and contact at the phase boundary');
    await click('[data-footfall="60"]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && document.querySelectorAll('[data-group=interval] input')[0]?.value==='60' && document.querySelectorAll('[data-group=interval] input')[1]?.value==='60'"),
      'a boundary footfall opens exactly one frame of the bound source');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(15)')")) throw Error('missing phase evidence history');
    await click('.hl-entry:nth-child(15)');
    ok(await wait("document.querySelector('.hl-audition')?.textContent.includes('原动作过短') && !document.querySelector('[data-trial-phase]:last-of-type button')"),
      'missing tail evidence cannot synthesize a gesture or a source jump');
    await click('.hl-entry:nth-child(16)');
    ok(await wait("!!document.querySelector('[data-step-reason=single_step]')"),
      'a single foot transfer uses the step-specific receipt instead of the walking cue');
    await click('[data-group=trialChecks] summary');
    await click('[data-trial-phase="2"] summary');
    ok(await evaluate("['右脚','第 64 帧','第 85 帧','45.5 毫米','618.1 毫米','漂移 0 毫米'].every(t=>document.querySelector('[data-trial-phase]:last-of-type').innerText.includes(t))"),
      'a single transfer distinguishes the swing foot, height, distance, and an observed zero support drift');
    await click('[data-trial-phase="2"] [data-sole=measured] summary');
    ok(await evaluate("['穿入 0 mm','第 89 帧'].every(s=>document.querySelector('[data-trial-phase] + [data-trial-phase] [data-sole]')?.innerText.includes(s))"),
      'a measured zero inside a single-step phase has a real toe-tip frame');
    await click('[data-step=takeoff]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && [...document.querySelectorAll('[data-group=interval][open] input[type=number]')].map(f=>f.value).join()==='64,64'"),
      'the step lift button seeks one absolute source frame without changing the selected version');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(16)')")) throw Error('missing step history');
    await click('.hl-entry:nth-child(14)');
    if (!await wait("!!document.querySelector('[data-trial-phase] [data-group=gestureMeasures]') && !document.querySelector('.hl-pane').textContent.includes('原动作过短')")) throw Error('phase evidence not restored');
    await click('[data-group=trialChecks] summary');
    await click('[data-trial-phase="2"] summary');
    await click('[data-trial-phase="2"] [data-trial-issue]:nth-of-type(2)');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && document.querySelectorAll('[data-group=interval] input')[0]?.value==='78' && document.querySelectorAll('[data-group=interval] input')[1]?.value==='78'"),
      'a gesture peak opens the right source and absolute frame without selecting a version');
    await click('[data-section=history]');
    if (!await wait("!!document.querySelector('.hl-entry:nth-child(4)')")) throw Error('missing history after gesture finding');
    await click('.hl-entry:nth-child(4)');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]').textContent.includes('仅核验主动作') && document.querySelector('.hl-head')?.textContent.includes('仅核验主动作') && !document.querySelector('.hl-head').textContent.includes('已完成')"),
      'history never presents a master-only record as whole-job completion');
    await click('.hl-entry:nth-child(3)');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('walk → stop') && !!document.querySelector('[data-group=transitionEvidence]') && !document.querySelector('.hl-media button')"),
      'verified editor action set has its own evidence and never offers a single-asset retry');
    await click('.hl-entry:nth-child(2)');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('待核验')"),'failed editor write remains unverified');
    await evaluate("document.querySelector('#promptInput').value='Keep me'");
    await click('.hl-pane .hl-media button');
    ok(await evaluate("!document.querySelector('.hl-dialog') && document.querySelector('#promptInput').value.startsWith('Keep me\\n') && document.querySelector('#promptInput').value.includes('"+imports[1].jobId+"')"), 'verification only appends to the draft in this thread');
    await evaluate(`(async()=>{const {setLocale}=await import('/js/i18n.js');await setLocale('en-US');document.documentElement.dataset.theme='light';})()`);
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelector('.hl-pane')?.textContent.includes('Peak contact drift')"),'English metric labels');
    await fx.resize(390,780);
    ok(await evaluate("[...document.querySelectorAll('.hl-dialog, .hl-nav, .hl-pane, .hl-entry, .hl-media, .hl-head')].every(n=>n.scrollWidth<=n.clientWidth+1)"), 'narrow controls and measurements fit');
    await screenshot('review-narrow');
    await click('[data-go=evidence]');
    ok(await evaluate("['Left knee flexion','Peak speed','Front view'].every(t=>document.querySelector('.hl-angle').textContent.includes(t)) && [...document.querySelectorAll('.hl-angle, .hl-angle select, .hl-footing, .hl-footing .hl-tools')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'joint locator and support sequence fit English mobile controls');
    await evaluate("document.querySelector('.hl-angle').scrollIntoView({block:'center'})");
    await screenshot('body-narrow');
    await evaluate('hlTest.edit=false');
    await click('[data-section=timeline]');
    if (!await wait("!!document.querySelector('.hl-cues [aria-pressed]')")) throw Error('missing cue on narrow screen');
    await fx.resize(320,660);
    await evaluate("hlTest.previousPrompt=document.querySelector('#promptInput').value;hlTest.before=hlTest.calls.length");
    await click('[data-group=beatPlan] summary');
    if (!await wait("document.querySelectorAll('.hl-beats [data-beat]').length===2")) throw Error('no beat planner');
    const runBeats='.hl-beats button[type=submit]';
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.querySelector('.hl-beats').innerText.includes('Speaker and meaning are unknown')"),
      'opening the ASR planner is local and makes no speaker or semantic claims');
    for (let i=2;i<8;i++) await click('[data-add=beat]');
    ok(await evaluate("document.querySelector('[data-add=beat]').disabled && document.querySelectorAll('.hl-beats [data-beat]').length===8"),
      'user-authored beats are capped at eight');
    for (let i=8;i>2;i--) await click('.hl-beats [data-beat="'+i+'"] button');
    ok(await evaluate("document.querySelector('.hl-beats [data-beat] button').disabled && document.querySelectorAll('.hl-beats [data-beat]').length===2"),
      'removing beats always keeps two visible timing choices');
    await type('.hl-beats [data-beat="2"] [name=action]','left:lower-hand');
    await type('.hl-beats [data-beat="2"] [name=offsetMs]',230);
    await type('.hl-beats [name=endMs]',2110);
    for (const reason of ['order','outside','duration','long','short']) {
      await evaluate("hlTest.beatIssue='"+reason+"'");
      await click(runBeats);
      ok(await wait("!!document.querySelector('.hl-beat-result [data-issue="+reason+"]') && !document.querySelector('[data-apply=beats]') && !document.querySelector('.hl-dialog').textContent.includes('PRIVATE_DETAIL')"),
        'typed timing failure '+reason+' stays editable without offering a draft');
    }
    await evaluate("hlTest.beatIssue=false");
    for (const flag of ['identity','budget','revision','clock']) {
      await evaluate("hlTest.wrongBeat='"+flag+"'");
      await click(runBeats);
      ok(await wait("!!document.querySelector('.hl-beat-result [role=alert]') && !document.querySelector('[data-apply=beats]')"),
        'an unexpected '+flag+' cannot become a timed preflight');
    }
    await evaluate("hlTest.wrongBeat=false;hlTest.delayBeat=true");
    await click(runBeats);
    if (!await wait("!!hlTest.releaseBeat")) throw Error('missing deferred beats');
    await type('.hl-beats [name=endMs]',2180);
    await evaluate("hlTest.delayBeat=false;hlTest.releaseBeat()");
    ok(await evaluate("!document.querySelector('[data-apply=beats]') && !document.querySelector('.hl-beat-result [role=alert]')"),
      'changing the shot range suppresses late responses');
    await type('.hl-beats [name=endMs]',2110);
    await click(runBeats);
    ok(await wait("!!document.querySelector('[data-apply=beats]') && document.querySelector('.hl-beat-result').innerText.includes('-10 ms') && [...document.querySelectorAll('.hl-beats, .hl-beat-row, .hl-beat-result, .hl-beat-result .hl-line')].every(el=>el.scrollWidth<=el.clientWidth+1)"),
      'ASR beats display the signed frame rounding error on a 320px screen');
    ok(await evaluate("hlTest.calls.slice(hlTest.before).every(c=>c.action==='suggest' && c.suggestion?.mode==='dialogue' && Object.keys(c.suggestion.beats[1]).sort().join()==='action,cueIndex,edge,hand,offsetMs') && !document.querySelector('.hl-dialog').textContent.includes('PRIVATE_DETAIL')"),
      'only timing fields and explicit action choices are sent to the project');
    await evaluate("hlTest.before=hlTest.calls.length");
    await click('[data-apply=beats]');
    ok(await wait("document.querySelector('.hl-sequence [name=preset]')?.value==='beats' && document.querySelector('.hl-sequence [data-phase=\"2\"] [name=gesture]').value==='left:lower-hand' && hlTest.calls.length===hlTest.before && document.querySelector('#promptInput').value===hlTest.previousPrompt && hlTest.rev===5 && !document.querySelector('.hl-dialog').textContent.includes('PRIVATE_DETAIL')"),
      'handing off under read-only permissions leaves the prompt and ledger unchanged');
    await fx.resize(390,780);
    await click('[data-section=timeline]');
    if (!await wait("!!document.querySelector('.hl-cues [aria-pressed]')")) throw Error('missing ASR after timed draft');
    await click('[data-group=orchestrate] summary');
    if (!await wait("!!document.querySelector('[data-preview=suggestion]')")) throw Error('missing ASR suggestions');
    await click('[data-preview=suggestion]');
    ok(await evaluate("document.querySelector('.hl-proposals .primary').textContent.includes('Ask AI') && [...document.querySelectorAll('.hl-proposals, .hl-suggest, .hl-event-preview, .hl-proposal-lane')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'read-only English proposal preview fits narrow screens and offers a draft');
    await click('.hl-proposals .primary');
    ok(await wait("!document.querySelector('.hl-dialog') && document.querySelector('#promptInput').value.includes('proposalId') && hlTest.rev===5"),
      'read-only planning drafts the exact proposal without submitting');
    await click('#hyperlinkProjectBtn');
    await click('[data-section=timeline]');
    if (!await wait("!!document.querySelector('.hl-cues [aria-pressed]')")) throw Error('missing cue after draft');
    await click('[data-group=restoreTrack] summary');
    await evaluate("hlTest.attach()");
    if (!await wait("!!document.querySelector('[data-group=restoreTrack] select')")) throw Error('missing ambiguity picker');
    ok(await evaluate("[...document.querySelectorAll('[data-group=restoreTrack], .hl-jobs, .hl-line')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'ambiguous references fit the narrow transfer view');
    await click('[data-group=restoreTrack] summary');
    await click('.hl-cues [aria-pressed]');
    await click('.hl-pair button');
    ok(await wait("document.querySelector('[data-group=cueIntervals] .primary')?.textContent.includes('Ask AI')"),
      'read-only timeline projects the timing but offers a draft only');
    ok(await evaluate("[...document.querySelectorAll('.hl-timeline, .hl-channel, .hl-pair, .hl-cues, .hl-window')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'narrow English timeline and anchor fields fit');
    await evaluate("document.querySelector('.hl-pair').scrollIntoView({block:'center'})");
    await screenshot('alignment-narrow');
    await click('[data-group=cueIntervals] .primary');
    ok(await wait("!document.querySelector('.hl-dialog') && hlTest.rev===5 && document.querySelector('#promptInput').value.includes('cueIndex=0')"),
      'read-only alignment appends an exact cue request without saving or sending');
    await evaluate("hlTest.energy='empty'");
    await click('#hyperlinkProjectBtn');
    await click('[data-section=timeline]');
    ok(await wait("document.querySelector('.hl-timeline')?.innerText.includes('no sound regions') && !document.querySelector('.hl-cues, [data-group=orchestrate], [data-group=beatPlan]')"),
      'silence gives no cue pairing or activity-based proposal');
    await click('[data-group=addMedia] summary');
    ok(await wait("document.querySelector('[data-group=addMedia]')?.innerText.includes('No usable sound activity') && !!document.querySelector('[data-group=addMedia] form button')"),
      'silent audio can still be added as a media layer');
    await evaluate("hlTest.energy='spoof'");
    await click('.hl-refresh');
    if (!await wait("!!document.querySelector('[data-group=orchestrate]')")) throw Error('missing sound fixture');
    await click('[data-group=orchestrate] summary');
    ok(await wait("!!document.querySelector('.hl-proposals [role=alert]') && !document.querySelector('[data-preview=suggestion]')"),
      'voice markers cannot be confirmed against sound activity');
    await evaluate("hlTest.energy='active'");
    await click('.hl-suggest button');
    if (!await wait("!!document.querySelector('[data-preview=suggestion]')")) throw Error('missing sound preview');
    await click('[data-preview=suggestion]');
    ok(await evaluate("['Estimated sound activity','Sound starts','Sound ends','Gesture'].every(t=>document.querySelector('[data-group=orchestrate]').innerText.includes(t)) && !/speech|voice|dialogue|transcript/i.test(document.querySelector('[data-group=orchestrate]').innerText) && document.querySelector('.hl-proposals .primary').innerText.includes('Ask AI') && hlTest.rev===5"),
      'English energy suggestions use sound labels, preserve read-only permissions and avoid speech claims');
    await click('.hl-cues [aria-pressed]');
    ok(await evaluate("document.querySelector('.hl-pair').innerText.includes('Sound boundary') && [...document.querySelectorAll('.hl-pair option')].some(o=>o.textContent==='Move audio layer') && [...document.querySelectorAll('.hl-proposals,.hl-suggest,.hl-pair,.hl-channel')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'sound-specific manual controls and estimated regions fit English mobile');
    const selectEdge=async(index,value)=>evaluate("(()=>{const s=document.querySelectorAll('.hl-pair select')["+index+"];s.value="+JSON.stringify(value)+";s.dispatchEvent(new Event('change',{bubbles:true}))})()");
    await selectEdge(1,'cue');
    ok(await evaluate("document.querySelector('[data-add-point]').hidden"),'moving the timing source stays a single-point edit');
    await selectEdge(1,'motion');
    await type('.hl-pair input',0);
    await click('[data-add-point]');
    await selectEdge(0,'end');
    await type('.hl-pair input',21);
    await type('.hl-pair .hl-field:nth-child(4) input',-80);
    await click('[data-add-point]');
    ok(await evaluate("!document.querySelector('.hl-points form button').disabled && document.querySelectorAll('.hl-points li').length===2"),
      'an explicit negative offset lets a second assigned frame share the shift');
    await evaluate("hlTest.lockPoints='active';hlTest.previousPrompt=document.querySelector('#promptInput').value");
    await click('.hl-points form button');
    ok(await wait("document.querySelectorAll('.hl-conflicts [data-lock=dependency] [data-outside=true]').length===2 && ['Estimated sound activity','Dependent layer protected','100 ms','0 ms','-100 ms','Over limit'].every(t=>document.querySelector('.hl-conflicts').innerText.includes(t)) && !document.querySelector('.hl-points .primary')"),
      'a protected batch exposes the minimum held and free errors without a draft');
    await click('.hl-conflicts [data-adjust-point="21"]');
    ok(await evaluate("document.activeElement===document.querySelector('.hl-adjust-point input') && [...document.querySelectorAll('.hl-conflicts,.hl-conflicts .hl-line,.hl-conflicts .hl-channel,.hl-adjust-point')].every(n=>n.scrollWidth<=n.clientWidth+1) && !document.querySelector('.hl-points').innerText.includes('PRIVATE_DETAIL')"),
      'point corrections stay keyboard-accessible on a narrow screen without exposing raw error text');
    await type('.hl-adjust-point input',0);
    await click('.hl-adjust-point button[type=submit]');
    ok(await evaluate("!document.querySelector('.hl-adjust-point [role=alert]').hidden && document.querySelector('.hl-points input').value==='0' && hlTest.rev===5"),
      'an invalid correction keeps the two pending points and tolerance intact');
    await click('.hl-adjust-point button[type=button]');
    ok(await evaluate("document.activeElement===document.querySelector('.hl-conflicts [data-adjust-point=\"21\"]') && !document.querySelector('.hl-adjust-point')"),
      'cancelling the local adjustment restores focus to the original point');
    await evaluate("hlTest.lockPoints='stale'");
    await click('.hl-points form button');
    ok(await wait("!!document.querySelector('.hl-points [role=alert]') && !document.querySelector('.hl-conflicts, .hl-points .primary') && !document.querySelector('.hl-points').innerText.includes('PRIVATE_DETAIL') && hlTest.rev===5 && document.querySelector('#promptInput').value===hlTest.previousPrompt"),
      'stale protected details never become actionable or overwrite the prompt');
    await evaluate('hlTest.lockPoints=false');
    for (const flag of ['blockPoints','wrongPoints']) {
      await evaluate('hlTest.'+flag+'=true');
      await click('.hl-points form button');
      ok(await wait("!!document.querySelector('.hl-points [role=alert]') && !document.querySelector('.hl-points .primary')"),
        'batch '+flag+' cannot turn into a confirmation or a draft');
      await evaluate('hlTest.'+flag+'=false');
    }
    await evaluate('hlTest.delayPoints=true');
    await click('.hl-points form button');
    if (!await wait("!!hlTest.releasePoints")) throw Error('missing deferred sync reply');
    await type('.hl-points input',1);
    await evaluate('hlTest.delayPoints=false;hlTest.releasePoints()');
    ok(await evaluate("!document.querySelector('.hl-points .primary') && !document.querySelector('.hl-points .hl-proposal-preview')"),
      'a response for an outdated tolerance cannot be acted on');
    await click('.hl-points form button');
    ok(await wait("document.querySelector('.hl-points .primary')?.innerText.includes('Ask AI') && [...document.querySelectorAll('.hl-points,.hl-points .hl-line,.hl-points .hl-proposal-preview,.hl-points .hl-group')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'multi-point sync fits the narrow English view and respects read-only mode');
    await evaluate("hlTest.previousPrompt=document.querySelector('#promptInput').value;hlTest.before=hlTest.calls.length");
    await click('.hl-points .primary');
    ok(await wait("!document.querySelector('.hl-dialog') && hlTest.calls.length===hlTest.before && hlTest.rev===5 && document.querySelector('#promptInput').value.startsWith(hlTest.previousPrompt) && ['anchors','toleranceMs','-80','proposalId'].every(t=>document.querySelector('#promptInput').value.includes(t))"),
      'an explicit read-only draft keeps previous input and the exact points without transmitting or saving');
    await evaluate("hlTest.energy=null;hlTest.edit=true");
    await click('#hyperlinkProjectBtn');
    if (!await wait("!!document.querySelector('.hl-pane')")) throw Error('reopen after anchor draft');
    await click('[data-group=catalog] summary');
    await type('.hl-catalog [name=tags]','a,b,c,d,e,f,g,h,i');
    await click('.hl-catalog button');
    ok(await evaluate("!!document.querySelector('[data-group=catalog] [role=alert]') && !hlTest.calls.some(c=>c.catalog)"),
      'more than eight tags cannot leave the browser');
    for (const flag of ['conflict','wrongCard']) {
      await type('.hl-catalog [name=category]','步行');
      await type('.hl-catalog [name=tags]','Turn,TURN，慢速');
      await evaluate('hlTest.'+flag+'=true');
      await click('.hl-catalog button');
      ok(await wait("document.querySelector('.hl-catalog button')?.disabled && !!document.querySelector('[data-group=catalog] .hl-stack .hl-stack button') && !document.querySelector('.hl-labels') && hlTest.rev===5"),
        'a catalog '+flag+' fails closed without replacing or cross-binding candidate metadata');
      await evaluate('hlTest.'+flag+'=false');
      await click('.hl-refresh');
      if (!await wait("!!document.querySelector('[data-group=catalog]')")) throw Error('catalog reload failed');
      await click('[data-group=catalog] summary');
    }
    await type('.hl-catalog [name=category]','步行');
    await type('.hl-catalog [name=tags]','Turn,TURN，慢速');
    await click('.hl-catalog input[type=checkbox]');
    await click('.hl-catalog button');
    ok(await wait("document.querySelector('.hl-entry .hl-labels')?.textContent.includes('步行') && !document.querySelector('.hl-entry:nth-child(2) .hl-labels') && hlTest.calls.findLast(c=>c.action==='select').catalog.tags.length===2 && hlTest.rev===5"),
      'favorite and deduplicated tags apply only to one candidate without affecting the active revision');
    await click('.hl-search [aria-expanded]');
    await type('.hl-advanced [name=speedMin]',.7);
    await type('.hl-advanced [name=speedMax]',.6);
    await click('.hl-search button');
    ok(await evaluate("!document.querySelector('.hl-advanced [role=alert]').hidden && !hlTest.calls.some(c=>c.speedMin!=null)"),
      'inverted decimal speeds cannot be submitted');
    await type('.hl-advanced [name=speedMin]',.55);
    await type('.hl-advanced [name=loopMode]','travel');
    await type('.hl-search input[type=search]','慢速');
    await click('.hl-advanced input[type=checkbox]');
    await click('.hl-search button');
    ok(await wait("document.querySelectorAll('.hl-entry').length===1 && (c=>c.favorite && c.loopMode==='travel' && c.speedMin===.55 && c.speedMax===.6)(hlTest.calls.findLast(c=>c.action==='library'))"),
      'speed, loop mode, favorite and tag filters are applied in the same request');
    await evaluate("hlTest.previousPrompt=document.querySelector('#promptInput').value;hlTest.before=hlTest.calls.length;");
    await click('[data-section=brief]');
    if (!await wait("!!document.querySelector('.hl-ask textarea') && document.querySelector('.hl-ask .primary').disabled")) throw Error('describing the motion comes first');
    await click('[data-mode=single]');
    ok(await evaluate("hlTest.calls.length===hlTest.before && !document.querySelector('.hl-brief [name=reuse]').checked && !document.querySelector('.hl-brief [name=query]').value"),
      'opening the preflight neither runs tools nor silently preselects the viewed motion or its private tags');
    await type('.hl-brief [name=effort]','stock');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.activeElement.name==='query' && !document.querySelector('.hl-brief form [role=alert]').hidden"),
      'stock-only planning requires a source or lookup before any network request');
    await click('[data-section=library]');
    if (!await wait("!!document.querySelector('[data-go=brief]')")) throw Error('missing quick preflight');
    await evaluate("hlTest.before=hlTest.calls.length");
    await click('[data-go=brief]');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.querySelector('[name=reuse]').checked && !document.querySelector('.hl-brief [name=query]').value && document.activeElement.name==='effort'"),
      'the direct entry carries only the current master and starts no work');
    await click('.hl-brief .primary');
    ok(await wait("hlTest.calls.at(-1).brief?.budget.generations===0 && hlTest.calls.at(-1).brief.budget.frameSteps===0 && document.querySelector('.hl-estimate')?.textContent.includes('0 frame-steps') && !document.querySelector('.hl-estimate .hl-warn')"),
      'a stock-only preset uses no generation work or warnings about a missing new candidate');
    await type('.hl-brief [name=effort]','one');
    ok(await evaluate("!document.querySelector('.hl-estimate') && document.querySelector('[name=repairs]').readOnly && document.querySelector('[name=repairs]').value==='0' && document.querySelector('[name=samples]').value==='1'"),
      'the single-take preset updates visible limits and invalidates previous results');
    await type('.hl-brief [name=effort]','custom');
    ok(await evaluate("!document.querySelector('[name=repairs]').readOnly && document.querySelector('[name=repairs]').value==='1' && document.querySelector('[name=samples]').value==='2' && document.querySelector('[name=frameSteps]').value===''"),
      'manual settings, including the automatic frame-step cap, survive multiple temporary presets');
    await evaluate("hlTest.before=hlTest.calls.length");
    await type('.hl-brief [name=activity]','slide');
    await click('[data-group=cueLimits] summary');
    await type('.hl-brief [name=sidewaysMinFraction]',101);
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.activeElement.name==='sidewaysMinFraction' && !document.querySelector('.hl-brief form [role=alert]').hidden"),
      'invalid percentages stay local and focus the numeric input');
    await type('.hl-brief [name=sidewaysMinFraction]',80);
    await click('[data-group=routeTitle] summary');
    await type('[name=routeMode]','linear');
    await type('[name=toX]',1.5);
    await type('[name=toZ]',2);
    await type('[name=toleranceCm]',5);
    await type('[name=viaX]',.5);
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.activeElement.name==='viaZ' && !document.querySelector('.hl-route-plot svg')"),
      'partial waypoints neither render a route nor start a plan');
    await type('[name=viaZ]',1);
    ok(await evaluate("document.querySelector('.hl-route-plot')?.innerText.includes('0 → 29 → 59') && document.querySelector('.hl-route-plot svg polyline').getAttribute('points').split(' ').length===3 && [...document.querySelectorAll('[data-group=routeTitle],.hl-route-plot,[data-group=routeTitle] .hl-field')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the narrow map plots three scaled waypoints and the actual middle source frame');
    await evaluate("document.querySelector('[data-group=routeTitle]').scrollIntoView({block:'center'})");
    await screenshot('route-mobile');
    await type('.hl-brief [name=style]','expressive');
    await click('[data-group=briefAdvanced] summary');
    await type('.hl-brief [name=forwardMaxFraction]',-101);
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.activeElement.name==='forwardMaxFraction' && !document.querySelector('.hl-brief form [role=alert]').hidden"),
      'invalid signed travel limits are rejected before network use');
    await type('.hl-brief [name=forwardMaxFraction]',-50);
    await type('.hl-brief [name=forwardMinFraction]',0);
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.activeElement.name==='forwardMaxFraction' && document.querySelector('.hl-brief form [role=alert]').innerText.includes('cannot exceed')"),
      'an inverted travel range treats an explicit zero as a real bound');
    await type('.hl-brief [name=forwardMinFraction]','');
    await click('.hl-brief form [data-group=soleTitle] summary');
    await type('.hl-brief [name=groundMetres]',0);
    await type('.hl-brief [name=soleMm]',2.5);
    await type('.hl-brief [name=constraints]','{"criteria":{"maxSixPointPenetrationMetres":2.5}}');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.querySelector('.hl-brief form [role=alert]').textContent.includes('millimetres')"),
      'conflicting metre and millimetre inputs are rejected locally');
    await type('.hl-brief [name=constraints]','{"criteria":{"sidewaysMinFraction":0.5}}');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.querySelector('.hl-brief form [role=alert]').textContent.includes('different values')"),
      'advanced constraints cannot silently overwrite visible acceptance requirements');
    await type('.hl-brief [name=constraints]','{"rootPath":[{"frame":0,"x":0,"z":0},{"frame":59,"x":0,"z":1}]}');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.querySelector('.hl-brief form [role=alert]').textContent.includes('path or tolerance conflicts')"),
      'conflicting advanced paths never replace a visible route');
    await type('.hl-brief [name=constraints]','{"briefId":"untrusted"}');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && !document.querySelector('.hl-brief form [role=alert]').hidden"),
      'constraint text cannot alter the preflight identity or inject a tool call');
    await type('.hl-brief [name=constraints]','');
    await click('.hl-brief [name=constrained]');
    await click('.hl-brief .primary');
    ok(await wait("document.querySelector('.hl-brief-result')?.textContent.includes('working area') && !document.querySelector('[data-match]') && !document.querySelector('[data-draft=brief]')"),
      'a missing required volume blocks reuse and describes the correction');
    ok(await evaluate("hlTest.calls.at(-1).brief.criteria.sidewaysMinFraction===.8 && hlTest.calls.at(-1).brief.criteria.forwardMaxFraction===-.5 && !('cues' in hlTest.calls.at(-1).brief)"),
      'a percentage input is passed once to the exact criterion in fractional units');
    ok(await evaluate("hlTest.calls.at(-1).brief.criteria.maxSixPointPenetrationMetres===.0025 && hlTest.calls.at(-1).brief.groundMetres===0"),
      'a 2.5 mm limit is sent in metres on an explicit zero plane');
    ok(await evaluate("(()=>{const b=hlTest.calls.at(-1).brief;return b.pathMode==='linear' && b.pathToleranceMetres===.05 && b.rootPath[1].frame===29 && b.rootPath[2].z===2 && !('route' in b)})()"),
      'visible route coordinates and centimetres project to an exact frame path and metre tolerance');
    await click('[data-copy=brief]');
    ok(await wait("document.querySelector('.hl-brief-result textarea[readonly]')?.value.includes('working area') && document.activeElement.selectionStart===0 && document.activeElement.selectionEnd===document.activeElement.value.length"),
      'a blocked preflight offers a selected, read-only manual summary when clipboard access is unavailable');
    await evaluate("hlTest.copyBlocked=false");
    await type('.hl-brief [name=forwardMaxFraction]','');
    await type('[name=routeMode]','off');
    await click('[data-group=routeTitle] summary');
    await click('[data-group=briefAdvanced] button');
    await click('[data-group=briefBudget] summary');
    await type('.hl-brief [name=auditions]',0);
    await click('.hl-brief .primary');
    ok(await wait("document.querySelector('.hl-brief-result')?.textContent.includes('budget is too low') && hlTest.calls.at(-1).brief.budget.auditions===0"),
      'an explicit zero budget is preserved');
    await type('.hl-brief [name=auditions]',2);
    await evaluate("hlTest.holdBrief=true");
    await click('.hl-brief .primary');
    if (!await wait("typeof hlTest.finishBrief==='function'")) throw Error('held preflight');
    await type('.hl-brief [name=seconds]',2.5);
    await evaluate("hlTest.holdBrief=false;hlTest.finishBrief();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    ok(await evaluate("!document.querySelector('[data-match]') && !document.querySelector('.hl-brief .primary').disabled"),
      'changing inputs discards delayed recommendations');
    await evaluate("hlTest.badBrief=true");
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('.hl-estimate')"),
      'an allegedly executed preflight is never presented as a read-only estimate');
    await evaluate("hlTest.badBrief=false;hlTest.reject='rlink.brief'");
    await click('.hl-brief .primary');
    ok(await wait("document.querySelector('.hl-brief-result [role=alert]')?.textContent.includes('Unsupported preflight')"),
      'preflight errors are localized');
    await evaluate("hlTest.reject=null;hlTest.badMatches=true");
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('[data-match]') && !document.querySelector('[data-draft=brief]')"),
      'bad references or forged verification claims invalidate the complete preflight');
    await evaluate("hlTest.badMatches=false");
    await click('.hl-brief .primary');
    ok(await wait("document.querySelectorAll('[data-match]').length===1 && document.querySelector('.hl-estimate')?.textContent.includes('3600') && document.querySelector('[data-match]').dataset.match.endsWith(':1')"),
      'only safe unverified match references and a correct frame-step product are shown');
    ok(await evaluate("!document.querySelector('[data-draft=brief]') && document.querySelector('[data-match]').textContent.includes('Take 1')"),
      'a mismatched proposed tool is never accepted and artifact offsets are not shown as candidate ordinals');
    ok(await evaluate("(()=>{const b=hlTest.calls.at(-1).brief;return b.refs[0].endsWith(':1') && b.activity==='slide' && b.style==='expressive' && b.budget.auditions===2 && b.biomechanics.limits[0].maxDegrees===140 && b.space[0].mode==='inside' && !('constraints' in b) && !document.querySelector('.hl-dialog').textContent.includes('INJECT_ME') && hlTest.calls.slice(hlTest.before).every(c=>c.action==='brief') && document.querySelector('#promptInput').value===hlTest.previousPrompt})()"),
      'preflight checks use one explicit candidate and parsed constraints, never author or send prompts');
    await click('[data-group=briefUsage] summary');
    ok(await evaluate("[...document.querySelectorAll('.hl-brief, .hl-brief .hl-field, .hl-brief-result, .hl-brief-limit, .hl-nav')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'preflight constraints and usage fit a narrow English window');
    await screenshot('preflight-narrow');
    await fx.resize(1280,900);
    await click('[data-group=briefAdvanced] summary');
    await evaluate("document.querySelector('.hl-brief').scrollTop=0");
    await screenshot('preflight');
    await click('.hl-brief [name=reuse]');
    await click('.hl-brief .primary');
    if (!await wait("document.querySelector('[data-match]')?.dataset.match.endsWith(':2')")) throw Error('missing tag match');
    await click('[data-match]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2'"),
      'the match opens its exact candidate even when viewing a differently filtered library');
    await click('[data-section=brief]');
    ok(await evaluate("!document.querySelector('[name=reuse]').checked && document.querySelector('.hl-brief [name=seconds]').value==='2.5' && !document.querySelector('.hl-estimate')"),
      'returning preserves input settings without silently applying a previous checkbox or estimate to a new take');
    await click('[data-group=briefAdvanced] summary');
    await type('[name=referenceRef]',takes[1].ref);
    await click('[name=reuse]');
    await click('.hl-brief .primary');
    ok(await evaluate("document.querySelector('.hl-brief form [role=alert]').textContent.includes('different take') && !hlTest.calls.at(-1).brief"),
      'reference and candidate cannot be the same source even before a server round trip');
    await click('[name=reuse]');
    await type('.hl-brief [name=skeleton]','smplx22');
    await click('.hl-brief .primary');
    ok(await evaluate("document.querySelector('.hl-brief form [role=alert]').textContent.includes('skeletons differ') && !hlTest.calls.at(-1).brief"),
      'a skeleton mismatch prompts for a compatible style source');
    await type('.hl-brief [name=skeleton]','');
    await evaluate('hlTest.staleTrial=true');
    await click('.hl-brief .primary');
    ok(await wait("document.querySelector('.hl-brief-result [role=alert]')?.textContent.includes('reference changed') && hlTest.calls.at(-1).action==='library' && !document.querySelector('[data-draft=brief]')"),
      'changed reference bytes invalidate a preflight before sending a plan');
    await evaluate('hlTest.staleTrial=false');
    await type('.hl-brief [name=purpose]','passage');
    await type('.hl-brief [name=query]','PrivateQuery');
    await type('.hl-brief [name=constraints]','{"rootPath":[{"frame":0,"x":0,"z":0},{"frame":75,"x":0,"z":1}]}');
    await click('.hl-brief .primary');
    ok(await evaluate("!document.querySelector('.hl-brief form [role=alert]').hidden && !hlTest.calls.at(-1).brief"),
      'root trajectory samples must be strictly ordered inside the requested duration');
    await type('.hl-brief [name=constraints]','');
    await click('[data-group=briefAdvanced] button');
    await evaluate("hlTest.allowReview=true;hlTest.changedStyle=true");
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('[data-draft=brief]') && hlTest.calls.at(-1).action==='brief'"),
      'a changed style source in the response blocks the draft even after the local reference check');
    await evaluate("hlTest.changedStyle=false");
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-draft=brief]') && hlTest.calls.at(-1).brief.purpose==='passage' && hlTest.calls.at(-1).brief.rootPath[1].frame===74 && hlTest.calls.at(-1).brief.referenceRef.endsWith(':2')"),
      'passage example fits the requested duration and returns an explicit review action');
    await evaluate("document.querySelector('.hl-brief-result h4').textContent='INJECT_ME'");
    await click('[data-copy=brief]');
    ok(await wait("hlTest.copied?.includes('No work submitted') && hlTest.copied.includes('3600') && !['INJECT_ME','PrivateQuery','rootPath','boxMin','rlink:','a'.repeat(32),'2'.repeat(16)].some(s=>hlTest.copied.includes(s)) && document.querySelector('#promptInput').value===hlTest.previousPrompt"),
      'the copied summary uses only localized costs, limits and reasons, with no IDs, tags, free text or model input');
    await click('[data-draft=brief]');
    ok(await wait("!document.querySelector('.hl-dialog') && document.querySelector('#promptInput').value.startsWith(hlTest.previousPrompt) && document.querySelector('#promptInput').value.includes('a'.repeat(64)) && !['INJECT_ME','PrivateQuery','rootPath','boxMin'].some(s=>document.querySelector('#promptInput').value.includes(s))"),
      'a review draft appends only the validated ID without forwarding raw constraints, search terms or tool arguments');
    await click('#hyperlinkProjectBtn');
    if (!await wait("!!document.querySelector('.hl-pane')")) throw Error('missing panel after review draft');
    await fx.escape();
    ok(await wait("!document.querySelector('.hl-dialog')"),'Escape closes the dialog');
    await evaluate("hlTest.blank=true;hlTest.before=hlTest.calls.length;document.querySelector('#hyperlinkProjectBtn').focus()");
    await fx.enter();
    if (!await wait("!!document.querySelector('.hl-empty [data-go=brief]')")) {
      throw Error('empty project action missing '+await evaluate("[document.activeElement.id,!!document.querySelector('.hl-dialog'),hlTest.calls.at(-1)?.action].join('/')"));
    }
    await fx.resize(320,568);
    await click('.hl-empty [data-go=brief]');
    ok(await wait("!!document.querySelector('.hl-brief') && !document.querySelector('.hl-estimate') && !document.querySelector('[name=reuse]') && hlTest.calls.length>hlTest.before && hlTest.calls.slice(hlTest.before).every(c=>['library','modules'].includes(c.action))"),
      'an empty project can plan its first motion without a model call or automatic check');
    await evaluate("hlTest.before=hlTest.calls.length;hlTest.previousPrompt=document.querySelector('#promptInput').value");
    await click('[data-mode=set]');
    ok(await evaluate("document.querySelectorAll('.hl-set-row input:checked').length===5 && document.querySelector('[name=stopSeconds]').valueAsNumber===2.5 && document.querySelector('.hl-brief').innerText.includes('7560') && hlTest.calls.length===hlTest.before"),
      'opening a five-action set estimates the cap locally and starts nothing');
    for (const key of ['walk','run','stop','turn']) await click('.hl-set-row [name='+key+']');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.activeElement.name==='walk' && !document.querySelector('.hl-brief form [role=alert]').hidden"),
      'a one-action set is rejected before any query');
    await click('[data-preset=game]');
    await type('[name=turnSeconds]',10.01);
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.before && document.activeElement.name==='turnSeconds'"),
      'the individual duration field is focused on an out-of-range edit');
    await type('[name=turnSeconds]',3);
    await click('[name=jump]');
    await click('[name=slide]');
    await click('[data-group=briefBudget] summary');
    await type('[name=auditions]',14);
    await click('[data-group=briefBudget] [data-group=soleTitle] summary');
    await type('.hl-brief [name=groundMetres]',-.125);
    await type('.hl-brief [name=soleMm]',0);
    await type('[name=frameSteps]',1000);
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result .hl-halt') && document.querySelectorAll('.hl-set-item').length===7 && document.querySelector('.hl-estimate').textContent.includes('11160') && !document.querySelector('[data-draft=brief]') && hlTest.calls.at(-1).brief.budget.frameSteps===1000"),
      'a cost quote above a manual cap cannot initiate a partial generation');
    ok(await evaluate("hlTest.calls.at(-1).brief.actions.every(a=>a.groundMetres===-.125 && a.criteria.maxSixPointPenetrationMetres===0)"),
      'each requested move independently receives the explicit zero penetration limit');
    await type('.hl-brief [name=groundMetres]','');
    await type('.hl-brief [name=soleMm]','');
    await type('[name=effort]','stock');
    await click('.hl-brief .primary');
    ok(await wait("document.querySelector('.hl-brief-result')?.textContent.includes('Generation is disabled') && hlTest.calls.at(-1).brief.budget.auditions===7 && hlTest.calls.at(-1).brief.budget.frameSteps===0 && !document.querySelector('[data-group=briefId]')"),
      'stock-only checks reserve one trial per action with no work or lookup for a stopped draft');
    await type('[name=effort]','reuse');
    ok(await evaluate("document.querySelector('[name=frameSteps]').valueAsNumber===1000 && document.querySelector('[name=turnSeconds]').valueAsNumber===3"),
      'explicit limits and changed lengths survive the stock-only preset');
    await click('[data-preset=game]');
    await type('[name=frameSteps]','');
    await evaluate("hlTest.holdSet=true");
    await click('.hl-brief .primary');
    if (!await wait("typeof hlTest.finishSet==='function'")) throw Error('held action set');
    await click('[data-mode=single]');
    await evaluate("hlTest.holdSet=false;hlTest.finishSet();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");
    ok(await evaluate("!document.querySelector('.hl-set-item, [data-draft=brief]') && !!document.querySelector('[name=activity]')"),
      'a superseded set cannot populate a single preflight after a mode switch');
    await click('[data-mode=set]');
    await evaluate('hlTest.badSet=true');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('.hl-set-item, [data-draft=brief]')"),
      'early shortlist claims without an exact master or audition are rejected');
    await evaluate('hlTest.badSet=false');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-draft=brief]') && document.querySelectorAll('.hl-set-item').length===5 && document.querySelector('.hl-brief-result').textContent.includes('Coverage is partial') && document.querySelector('.hl-estimate').innerText.includes('7560') && hlTest.calls.slice(hlTest.before).every(c=>c.action==='brief' && !c.brief.referenceRef && !c.brief.prompt && !c.brief.refs && !c.brief.returnNext)"),
      'the five-clip request contains independent durations and transparent partial inventory coverage');
    await click('[data-group=briefUsage] summary');
    ok(await evaluate("[...document.querySelectorAll('.hl-brief-modes,.hl-brief,.hl-set-grid,.hl-set-row,.hl-set-list,.hl-set-item,.hl-brief-result,.hl-brief-result dd')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the set, budget and action results fit a 320-pixel English viewport');
    await screenshot('set-gap-mobile');
    await click('[data-mode=lookup]');
    ok(await evaluate("document.querySelector('.hl-brief [name=id]').value==='d'.repeat(64) && !document.querySelector('[data-draft=brief]') && !hlTest.calls.at(-1).brief.id"),
      'lookup suggests the last safe ID and waits for a user gesture');
    await type('.hl-brief [name=id]','not a plan');
    await click('.hl-brief .primary');
    ok(await evaluate("document.activeElement.name==='id' && !hlTest.calls.at(-1).brief.id"),
      'invalid identifiers stay local');
    await type('.hl-brief [name=id]','f'.repeat(64));
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && document.querySelector('.hl-brief-result').innerText.includes('expired')"),
      'lookup gives a recovery step for an expired plan');
    await type('.hl-brief [name=id]','a'.repeat(64));
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-match]') && !!document.querySelector('[data-draft=brief]') && !document.querySelector('[data-copy=brief]') && Object.keys(hlTest.calls.at(-1).brief).join()==='id'"),
      'a single lookup can open evidence but cannot invent an original request for the copy summary');
    await type('.hl-brief [name=id]','c'.repeat(64));
    await evaluate("hlTest.wrongId=true;hlTest.blank=false");
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('[data-match],[data-view=clip]')"),
      'mismatched IDs cannot show or act on a previous result');
    await evaluate("hlTest.wrongId=false;hlTest.changedOrdinal=true");
    await click('.hl-brief .primary');
    if (!await wait("!!document.querySelector('[data-view=clip]')")) throw Error('missing partial result');
    await click('[data-view=clip]');
    ok(await wait("!!document.querySelector('.hl-content [role=alert]') && !document.querySelector('.hl-pane')"),
      'a changed candidate ordinal is rejected even at the same reference and digest');
    await evaluate("hlTest.changedOrdinal=false");
    await click('[data-section=brief]');
    await click('.hl-brief .primary');
    ok(await wait("document.querySelectorAll('[data-view=clip]').length===1 && document.querySelectorAll('[data-view=trial]').length===2 && !document.querySelector('[data-draft=brief]') && document.querySelector('[data-activity=run]').innerText.includes('Action unconfirmed')"),
      'a stopped plan retains only exact shortlisted assets and links both trial records');
    await click('[data-activity=walk] [data-view=trial]');
    ok(await wait("!!document.querySelector('.hl-audition') && hlTest.calls.at(-1).run==='4'.repeat(32)"),
      'a trial link opens the action-specific evaluation');
    await click('[data-section=brief]');
    await click('.hl-brief .primary');
    if (!await wait("!!document.querySelector('[data-view=clip]')")) throw Error('lost set ID');
    await click('[data-view=clip]');
    ok(await wait("document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2' && document.querySelector('.hl-meta')?.textContent.includes('2'.repeat(64))"),
      'the assigned master reopens on its exact identity');
    await click('[data-go=brief]');
    ok(await evaluate("document.querySelector('[data-mode=single]').getAttribute('aria-pressed')==='true' && document.querySelector('[name=reuse]')?.checked"),
      'choosing one library clip explicitly returns to single preflight');
    await evaluate("hlTest.sequenceStart=hlTest.calls.length");
    await click('[data-mode=sequence]');
    ok(await evaluate("document.querySelectorAll('.hl-sequence [data-phase]').length===5 && ['315','7560','2 previews'].every(v=>document.querySelector('.hl-sequence').innerText.includes(v)) && hlTest.calls.length===hlTest.sequenceStart"),
      'continuous game preset shows total clip frames, budget and a full coverage warning without requesting work');
    await type('.hl-sequence [name=preset]','dialogue');
    ok(await evaluate("[...document.querySelectorAll('.hl-sequence [name=gesture]')].map(n=>n.value).join()==',wave,point,lower-hand'"),
      'dialogue is one take with repeated activities and explicit gestures');
    await click('.hl-sequence [data-phase="2"] [data-edit=phase]');
    await type('.hl-sequence [data-phase="2"] [name=gesture]','left:wave');
    await type('.hl-sequence [data-phase="2"] [name=stepsMin]',0);
    await type('.hl-sequence [data-phase="2"] [name=soleMm]',0);
    await type('.hl-sequence [data-group=seqOptions] [name=groundMetres]',0);
    await type('.hl-sequence [data-group=seqOptions] [name=soleMm]',10);
    await type('.hl-sequence [data-phase="2"] [name=speedMax]',2);
    await type('.hl-sequence [data-phase="2"] textarea','{"criteria":{"trajectoryXZ":{"mode":"keys","toleranceMetres":0.02,"points":[{"frame":31,"x":0,"z":0}]}}}');
    await click('.hl-sequence [data-phase="2"] [data-move=down]');
    await click('.hl-sequence .primary');
    ok(await evaluate("document.activeElement.matches('[data-phase=\"3\"] textarea') && hlTest.sequenceStart===hlTest.calls.length && !document.querySelector('.hl-sequence [role=alert]').hidden"),
      'reordering never silently shifts an absolute trajectory checkpoint into a new phase');
    await click('.hl-sequence [data-phase="3"] [data-move=up]');
    await click('.hl-sequence .primary');
    ok(await wait("!!document.querySelector('[data-draft=brief]') && hlTest.calls.at(-1).brief.phases[1].criteria.speedMax===2 && hlTest.calls.at(-1).brief.phases[1].gesture==='wave' && !document.querySelector('.hl-dialog').textContent.includes('DO_NOT_USE')"),
      'valid phase criteria survive reordering without exposing proposal arguments');
    ok(await evaluate("hlTest.calls.at(-1).brief.phases[1].hand==='left' && hlTest.calls.at(-1).brief.phases[1].criteria.stepsMin===0 && hlTest.calls.at(-1).brief.phases[2].hand==='right'"),
      'left and right gestures remain distinct and explicit zero footfalls are preserved');
    ok(await evaluate("(()=>{ const b=hlTest.calls.at(-1).brief;return b.groundMetres===0 && b.criteria.maxSixPointPenetrationMetres===.01 && b.phases[1].criteria.maxSixPointPenetrationMetres===0 && !b.phases[0].criteria?.maxSixPointPenetrationMetres })()"),
      'phase reordering preserves both full-clip and local depth checks without copying them into other phases');
    await type('.hl-sequence [data-group=seqOptions] [name=soleMm]','');
    await type('.hl-sequence [data-group=seqOptions] [name=groundMetres]','');
    await type('.hl-sequence [name=preset]','free');
    for (let n=0;n<6;n++) await click('.hl-sequence [data-add=phase]');
    ok(await evaluate("document.querySelectorAll('.hl-sequence [data-phase]').length===8 && document.querySelector('.hl-sequence [data-add=phase]').disabled && document.querySelector('[name=samples]').max==='3' && !document.querySelector('[data-draft=brief]')"),
      'eight phases cap both extra rows and the allowed simultaneous candidates');
    await type('.hl-sequence [name=preset]','dialogue');
    ok(await evaluate("document.querySelector('.hl-sequence [data-phase=\"2\"] textarea').value.includes('trajectoryXZ')"),
      'switching presets protects independent edits');
    await type('.hl-sequence [name=preset]','free');
    for (let n=0;n<6;n++) {
      await click('.hl-sequence [data-phase="1"] [data-edit=phase]');
      await click('.hl-sequence [data-phase="1"] [data-move=delete]');
    }
    await click('.hl-sequence [data-group=seqOptions] summary');
    await evaluate("hlTest.sequenceRef=document.querySelector('.hl-sequence [name=whole]').options[1].value");
    await type('.hl-sequence [name=whole]',await evaluate('hlTest.sequenceRef'));
    await click('.hl-sequence .primary');
    ok(await evaluate("document.activeElement.name==='whole' && hlTest.calls.length===hlTest.sequenceStart+1"),
      'a whole clip with a different duration cannot be submitted as an exact match');
    await type('.hl-sequence [name=effort]','stock');
    await type('.hl-sequence [data-phase="2"] [name=seconds]',3);
    await type('.hl-sequence [data-phase="2"] [name=gesture]','look-up');
    await evaluate('hlTest.badSequence=true');
    await click('.hl-sequence .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('[data-draft=brief],[data-open-phase]')"),
      'a missing phase review requirement is rejected before a handoff or a clip link');
    await evaluate('hlTest.badSequence=false');
    await click('.hl-sequence .primary');
    ok(await wait("document.querySelectorAll('[data-open-phase]').length===2 && !!document.querySelector('[data-draft=brief]') && hlTest.calls.at(-1).brief.refs[0]===hlTest.sequenceRef && Object.entries(hlTest.calls.at(-1).brief.budget).every(([k,v])=>k==='auditions'?v===3:v===0)"),
      'stock-only sequences link exact pending ranges and disable generation, repair and preview budgets');
    ok(await evaluate("!('hand' in hlTest.calls.at(-1).brief.phases[1])"),
      'head-only gestures omit the hand');
    await click('.hl-sequence [data-phase="1"] [data-edit=phase]');
    ok(await evaluate("[...document.querySelectorAll('.hl-brief-modes,.hl-brief,.hl-sequence,.hl-phase-list,.hl-phase-line,.hl-phase-edit,.hl-brief-result,.hl-brief-base,.hl-brief .hl-field')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'phase order, constraints, stock source and results fit a 320-pixel English viewport');
    await screenshot('sequence-en-mobile');
    await click('[data-mode=lookup]');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-open-phase]') && hlTest.calls.at(-1).brief.id==='8'.repeat(64) && hlTest.calls.slice(hlTest.sequenceStart).every(c=>c.action==='brief' && !c.brief.prompt && !c.brief.actions && !c.brief.referenceRef) && document.querySelector('#promptInput').value===hlTest.previousPrompt"),
      'sequence continuation is read-only and preserves the thread and other preflight modes');
    await click('[data-open-phase="2"]');
    ok(await wait("[...document.querySelectorAll('[data-group=interval][open] input[type=number]')].slice(0,2).map(n=>n.value).join()==='30,119' && document.querySelector('.hl-entry[aria-pressed=true]')?.dataset.candidate==='2'"),
      'a whole-take phase opens the second candidate at its exact source interval');
    await click('[data-section=brief]');
    await click('[data-mode=lookup]');
    await type('.hl-brief [name=id]','5'.repeat(64));
    await click('.hl-brief .primary');
    ok(await wait("document.querySelectorAll('[data-version]').length===2 && ['Draft','Full preview'].every(s=>document.querySelector('[data-version=\"1\"]').innerText.includes(s)) && ['No preview yet','Conflicting cues','Still moving at the end','Some effector targets are unmet'].every(s=>document.querySelector('[data-version=\"2\"]').innerText.includes(s)) && document.querySelector('.hl-brief-result').innerText.includes('Custom text') && !document.querySelector('.hl-brief-result').innerText.includes('DO_NOT_USE')"),
      'a requested comparison lists every version as a draft and marks phases with their own text');
    ok(await evaluate("[...document.querySelectorAll('.hl-phase-list li,.hl-brief-result')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'the version list fits a compact screen');
    await type('.hl-brief [name=id]','7'.repeat(64));
    await click('.hl-brief .primary');
    ok(await wait("document.querySelector('[data-coverage=partial]')?.innerText.includes('240–314') && document.querySelectorAll('[data-phase-result]').length===5 && document.querySelectorAll('[data-open-phase]').length===5 && !document.querySelector('[name=stockClip],[data-draft=brief]')"),
      'measured phase results remain bound to the assessed source and label the exact preview gap without asking for another generation');
    ok(await evaluate("['Right foot','64','85','45.5 mm','618.1 mm'].every(s=>document.querySelector('[data-phase-result=\"2\"]').innerText.includes(s)) && !!document.querySelector('[data-phase-result] button[data-step=landing]')"),
      'the projected sequence shows the same measured step and frame links as the full report');
    ok(await evaluate("document.querySelector('.hl-brief-result [data-sole=measured] button[data-sole-frame=\"225\"]') && !!document.querySelector('[data-phase-result=\"2\"] button[data-sole-frame=\"89\"]')"),
      'full and local low-point links remain independent on a verified generated master');
    ok(await evaluate("[...document.querySelectorAll('.hl-brief-modes,.hl-phase-list li,.hl-brief-result,.hl-brief .hl-tools')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'measured state badges and the partial-coverage warning fit a compact screen');
    await evaluate('hlTest.usageStart=hlTest.calls.length');
    await click('[data-group=costTitle] summary');
    await type('[data-cost=ids]','PRIVATE_NOT_AN_ID');
    ok(await evaluate("document.querySelector('[data-cost=read]').disabled && hlTest.usageStart===hlTest.calls.length"),
      'the usage disclosure is lazy and does not post a private value that is not an ID');
    await type('[data-cost=ids]','');
    await evaluate("(()=>{ const f=document.querySelector('[data-cost=recent]'); f.value='8'.repeat(64);f.dispatchEvent(new Event('change'));})()");
    ok(await evaluate("document.querySelector('[data-cost=ids]').value==='8'.repeat(64) && hlTest.usageStart===hlTest.calls.length"),
      'recent receipts from this panel can be added without reading or executing them');
    await type('[data-cost=ids]',['8'.repeat(64),'8'.repeat(64),'7'.repeat(64)].join('\n'));
    await click('[data-cost=read]');
    ok(await wait("!!document.querySelector('[data-group=costJobs]') && hlTest.calls.at(-1).brief.costs.join()==='7'.repeat(64)+','+'8'.repeat(64) && Object.keys(hlTest.calls.at(-1).brief).join()==='costs' && document.querySelector('[data-cost=result]').innerText.includes('Unresolved') && document.querySelector('[data-cost=result]').innerText.includes('1.6 s')"),
      'one usage read de-duplicates IDs, keeps reservations, and flags incomplete timing');
    for (const name of ['costJobs','costGenerated','costClocks','costBreakdown']) await click('[data-group='+name+'] summary');
    ok(await evaluate("['7560','721.3 ms','1 / 2','0 / 2','—','Provider tokens'].every(v=>document.querySelector('[data-cost=result]').innerText.includes(v)) && [...document.querySelectorAll('[data-cost=result] dd,[data-cost=result] details,[data-cost=result] .hl-metrics,[data-group=costTitle]')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'partial clocks, separate technical passes, and a missing denominator fit the narrow English panel');
    await type('[data-cost=ids]','b'.repeat(64));
    await click('[data-cost=read]');
    ok(await wait("!!document.querySelector('[data-cost=result] [role=alert]') && !document.querySelector('[data-cost=result] dd') && !document.querySelector('.hl-dialog').textContent.includes('PRIVATE COST FAILURE')"),
      'an unavailable receipt clears the previous total without exposing host details');
    await type('[data-cost=ids]','');
    await evaluate('hlTest.badCosts=true');
    await click('[data-cost=read]');
    ok(await wait("!!document.querySelector('[data-cost=result] [role=alert]') && !document.querySelector('[data-cost=result] dd')"),
      'invented zero provider usage cannot become attributed spend');
    await evaluate('hlTest.badCosts=false;hlTest.slowCosts=true');
    await click('[data-cost=read]');
    if (!await wait("!!hlTest.endCosts")) throw Error('no delayed budget request');
    await type('[data-cost=ids]','7'.repeat(64));
    await evaluate('hlTest.slowCosts=false;hlTest.endCosts()');
    ok(await evaluate("!document.querySelector('[data-cost=result] dd') && !document.querySelector('[data-cost=read]').disabled && document.querySelector('#promptInput').value===hlTest.previousPrompt"),
      'an edited group cannot accept an old usage response or change the prompt');
    await evaluate('hlTest.changedCoverage=true');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('[data-open-phase],[data-draft=brief]')"),
      'a gap cannot be understated when the final preview has been shortened');
    await click('[data-mode=sequence]');
    await type('.hl-sequence [data-phase="1"] [name=activity]','stop');
    await type('.hl-sequence [data-phase="1"] [name=seconds]',2);
    await type('.hl-sequence [data-phase="2"] [name=activity]','general');
    await type('.hl-sequence [data-phase="2"] [name=seconds]',2);
    await click('[data-group=localTiming] summary');
    await type('[data-time=mode]','suggest');
    await evaluate('hlTest.localStart=hlTest.calls.length');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.localStart && !document.querySelector('.hl-sequence [role=alert]').hidden && document.activeElement.dataset.time==='seqGround'"),
      'the source ground is required for retiming and is never assumed to be zero');
    await type('[data-time=seqGround]',0);
    await type('[data-time=mapMaxOffset]',.35);
    await type('[data-time=last]',59);
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.localStart && !document.querySelector('[data-draft=brief]')"),
      'stop advice leaves at least one frame after the stop before consulting the host');
    await type('[data-time=last]',119);
    await evaluate('hlTest.staleTrial=true');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && hlTest.calls.length===hlTest.localStart+1 && hlTest.calls.at(-1).action==='library'"),
      'a matching source reference with a changed hash cannot start a timing preflight');
    await evaluate('hlTest.staleTrial=false');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-time=request]') && !!document.querySelector('[data-draft=brief]') && hlTest.calls.at(-1).brief.suggestTimeMap.endFrame===120 && Object.entries(hlTest.calls.at(-1).brief.budget).every(([k,v])=>v===(k==='auditions'?1:0))"),
      'stop advice reserves only one audition on one exact source and does not start it');
    await click('[data-mode=lookup]');
    await evaluate('hlTest.badAdvice=true');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('.hl-brief-result [role=alert]') && !document.querySelector('[data-advice],[data-time=load]')"),
      'a stale suggestion cannot attach to a different source with the same number of frames');
    await evaluate('hlTest.badAdvice=false');
    await click('.hl-brief .primary');
    ok(await wait("document.querySelector('[data-advice=proposed]')?.innerText.includes('58.5') && !!document.querySelector('[data-time=load]') && !document.querySelector('[data-draft=brief]')"),
      'a validated CPU estimate shows fractional hold timing without promoting it to an authorized edit');
    await evaluate('hlTest.loadStart=hlTest.calls.length');
    await click('[data-time=load]');
    ok(await evaluate("hlTest.loadStart===hlTest.calls.length && document.querySelector('[data-time=mode]').value==='keys' && document.querySelectorAll('[data-time=mapOut]').length===11 && document.activeElement.dataset.time==='mapOut' && document.querySelector('[data-time=seqGround]').value==='0' && document.querySelector('[name=whole]').value===hlTest.sequenceRef && !document.querySelector('[data-draft=brief]')"),
      'loading a suggestion preserves the editable source and checks without posting a new plan');
    ok(await evaluate("[...document.querySelectorAll('.hl-map-keys li,.hl-map-keys label,.hl-route-plot,[data-group=localTiming]')].every(n=>n.scrollWidth<=n.clientWidth+1)"),
      'manual keys, removal buttons and timing curve fit a narrow screen');
    await type('[data-time=mapOrigin]',45);
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.loadStart===hlTest.calls.length && !document.querySelector('[data-draft=brief]')"),
      'backwards source time is rejected locally even with other valid keys');
    await type('[data-time=mapOrigin]',11);
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-time=request]') && !!document.querySelector('[data-draft=brief]') && hlTest.calls.at(-1).brief.timeMap.keys[8].sourceFrame===58.5 && !hlTest.calls.at(-1).brief.suggestTimeMap && hlTest.calls.at(-1).brief.budget.repairs===1 && hlTest.calls.at(-1).brief.budget.generations===0 && document.querySelector('#promptInput').value===hlTest.previousPrompt"),
      'an explicit new preflight requests one timing edit without generation or prompt mutation');
    await click('[data-mode=lookup]');
    await type('.hl-brief [name=id]','6'.repeat(64));
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-advice=proposed]') && !document.querySelector('[data-time=load]')"),
      'the earlier advice remains readable but cannot overwrite an edited form');
    await click('[data-mode=sequence]');
    await type('[data-time=mode]','patch');
    await type('[data-time=part]','right-arm');
    await type('[data-time=first]',20);
    await type('[data-time=last]',49);
    await type('[data-time=prompt]','PRIVATE PATCH\nSECOND LINE');
    await evaluate('hlTest.patchStart=hlTest.calls.length');
    await click('.hl-brief .primary');
    ok(await evaluate("hlTest.calls.length===hlTest.patchStart && document.activeElement.dataset.time==='prompt' && !document.querySelector('[data-time=attach]')"),
      'multi-line patch text cannot become a run or draft');
    await type('[data-time=prompt]','Raise the right hand. PRIVATE PATCH');
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-time=attach]') && hlTest.calls.at(-1).prompt.endsWith('PRIVATE PATCH') && !hlTest.calls.at(-1).brief.prompt && hlTest.calls.at(-1).brief.budget.frameSteps===720 && !document.querySelector('#promptInput').value.includes('PRIVATE PATCH')"),
      'patch text stays separate from the bounded preflight and thread until expressly attached');
    await click('[data-group=patchInclude] summary');
    await evaluate("document.querySelector('[data-time=review]').textContent='MUTATED'");
    await click('[data-time=attach]');
    ok(await evaluate("!!document.querySelector('.hl-dialog') && !document.querySelector('[data-time=attach]') && document.querySelector('#promptInput').value===hlTest.previousPrompt"),
      'altering the displayed prompt prevents use of the explicit attach action');
    await click('[data-mode=lookup]');
    ok(await evaluate("!document.querySelector('.hl-dialog').textContent.includes('PRIVATE PATCH')"),
      'switching to another preflight removes body-edit text');
    await type('.hl-brief [name=id]','d'.repeat(64));
    await click('.hl-brief .primary');
    ok(await wait("!!document.querySelector('[data-draft=brief]') && !document.querySelector('.hl-dialog').textContent.includes('DO_NOT_USE') && document.querySelector('#promptInput').value===hlTest.previousPrompt && hlTest.calls.slice(hlTest.before).every(c=>!['select','create'].includes(c.action))"),
      'reading a set performs no selection, prompt editing or accidental execution');
    await click('[data-draft=brief]');
    ok(await wait("!document.querySelector('.hl-dialog') && document.querySelector('#promptInput').value.startsWith(hlTest.previousPrompt) && document.querySelector('#promptInput').value.includes('d'.repeat(64)) && !['DO_NOT_USE','PRIVATE_FILE'].some(v=>document.querySelector('#promptInput').value.includes(v))"),
      'a set draft appends only the checked ID for review');
    await fx.resize(1280,900);
    await evaluate("hlTest.blank=true;document.querySelector('#hyperlinkProjectBtn').focus()");
    await fx.enter();
    if (!await wait("!!document.querySelector('.hl-empty')")) throw Error('empty project after set review');
    await fx.resize(320,568);
    await click('[data-section=timeline]');
    if (!await wait("!!document.querySelector('[data-group=restoreTrack] summary')")) throw Error('empty timeline missing');
    await evaluate("document.querySelector('.hl-dialog .modal-head button').focus()");
    await fx.tab(true);
    ok(await evaluate("document.activeElement.matches('[data-group=restoreTrack]:not([open]) > summary')"),
      'reverse Tab lands on the final collapsed summary and skips its hidden file input');
    await fx.tab();
    ok(await evaluate("document.activeElement.matches('.hl-dialog .modal-head button')"),
      'forward Tab wraps from the final summary without leaking to the workbench');
    await fx.tab(true);
    await fx.enter();
    await fx.tab();
    ok(await evaluate("document.activeElement.matches('[data-group=restoreTrack][open] input[type=file]')"),
      'the file input becomes a tab stop only after expansion');
    await fx.resize(1280,900);
    // Drafting the lookup leaves edits in other preflight modes.
    await evaluate(`import('/js/i18n.js').then(({t})=>{
      hlTest.savedConfirm=window.confirm;
      hlTest.discards=0;
      window.confirm=message=>message===t('modal.discardConfirm') && ++hlTest.discards===1;
    })`);
    try { await fx.escape(); }
    finally { await evaluate('window.confirm=hlTest.savedConfirm; delete hlTest.savedConfirm'); }
    ok(await evaluate('hlTest.discards===1'),'Escape asks once before discarding the other unfinished plans');
    ok(await wait("!document.querySelector('.hl-dialog') && document.activeElement.id==='hyperlinkProjectBtn'"),
      'Escape returns to the keyboard launcher');
    await evaluate('hlTest.blank=false');
    await evaluate("hlTest.reject='rlink.disabled'");
    await click('#hyperlinkProjectBtn');
    ok(await wait("document.querySelector('.hl-content [role=alert]')?.textContent.includes('Check privacy mode')"), 'a refused history gets a reason instead of an empty list');
    await fx.escape();
    await evaluate('hlTest.reject=null');
    await click('#hyperlinkProjectBtn');
    ok(await wait("!!document.querySelector('.hl-player button')"), 'workspace can reopen after a refusal');
    await click('[data-draft=delivery]');
    ok(await wait("!document.querySelector('.hl-dialog') && document.querySelector('#promptInput').value.includes('"+takes[0].ref+"') && document.querySelector('#promptInput').value.includes('"+takes[0].sha256+"')"),
      'delivery draft includes only the exact identity and never submits');
    await evaluate("hlTest.download='hold'");
    await click('#hyperlinkProjectBtn');
    if (!await wait("!!document.querySelector('[data-download=master]')")) throw Error('reopen after delivery draft');
    await click('[data-download=master]');
    if (!await wait("typeof hlTest.resume==='function'")) throw Error('held request');
    await evaluate("state.currentSession.cwd += '-other'; document.querySelector('#workspacePicker').title='changed'");
    ok(await wait("!document.querySelector('.hl-dialog') && !hlTest.urls.size"),'changing folders releases all project state');
    await evaluate("hlTest.resume(); new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    ok(await evaluate("!hlTest.masters && hlTest.signal.aborted && hlTest.calls.at(-1).sha256==='"+lateHash+"'"),
      'workspace change cancels the download even if the returning bytes match the digest');
    ok(!fx.exceptions.length&&!fx.consoleErrors.length,'browser clean '+JSON.stringify([...fx.exceptions,...fx.consoleErrors]));
  } catch (e) { suite.fail(e.stack+' '+JSON.stringify(fx?.exceptions)); }
  finally { if (fx) await fx.close(); }
  suite.done({exit:true});
})();
