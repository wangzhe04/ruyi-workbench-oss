'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {functionBlock}=require('../lib/source-slice');
const src=fs.readFileSync(path.join(__dirname,'../../ruyi-workbench/app/src/04k-hyperlink.js'),'utf8');
const {outcome,verdict,localTerminal}=Function('fsp','path','idPattern',
  ['outcome','verdict','studioJson','localTerminal'].map(n=>functionBlock(src,n)).join('\n')+
  '\nreturn {outcome,verdict,localTerminal}')(fs.promises,path,/^[a-f0-9]{32}$/);
const base={profile:'motion',state:'done'};
test('a high numerical score cannot hide a phase conflict',()=>{
  const row={...base,audition:{status:'passed',candidates:[
    {index:1,score:99.76,eligible:true,phases:[{index:2,gesture:{status:'conflict'}}]}]}};
  const answer=outcome({ok:true,eligibility:{status:'passed',eligible:1,recommendedIndex:1}},row);
  assert.equal(answer.quality_gate,'fail');
  assert.equal(answer.eligibility.status,'failed');
  assert.equal(answer.eligibility.eligible,0);
  assert.equal(answer.eligibility.recommendedIndex,null);
  assert.equal(answer.conflicts[0].phase,2);
  row.audition.candidates.push({index:2,eligible:true});
  assert.equal(outcome({eligibility:{}},row).eligibility.status,'passed_with_conflicts');
});
test('delivery, gate, evidence and review budget are separate',()=>{
  const result=verdict(base,{keys:{passed:false,warnings:Array(6).fill('private text')}});
  assert.equal(result.execution_state,'done');
  assert.equal(result.quality_gate,'fail');
  assert.deepEqual(result.warnings,[{kind:'engine',count:6}]);
  assert.equal(verdict(base).quality_gate,'not_evaluated');
  assert.equal(verdict(base,{keys:{passed:true}}).quality_gate,'pass');
  assert.match(outcome({reasons:['insufficient_budget','review_required']},base).nextActions[0],/Preview/);
  const look=[{frame:15,side:'left',kind:'hidden-hand'},{frame:15,limb:'left-arm',kind:'depth'}];
  assert.equal(outcome({result:{look}},base).occlusions.length,1);
});
function scratch(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ruyi-motion-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('local terminal hints only apply to the matching in-flight job', async t=>{
  const cwd=scratch(t), jobId='b'.repeat(32),dir=path.join(cwd,'studio/jobs',jobId);
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'status.json');
  fs.writeFileSync(file,JSON.stringify({id:jobId,state:'done'}));
  assert.equal(await localTerminal({cwd},{jobId,state:'running'}),'done');
  assert.equal(await localTerminal({cwd},{jobId,state:'invalid'}),undefined);
  fs.writeFileSync(file,JSON.stringify({id:'a'.repeat(32),state:'done'}));
  assert.equal(await localTerminal({cwd},{jobId,state:'running'}),undefined);
});
test('offline switch restores previous registration and leaves same-name conflicts alone',t=>{
  const dir=scratch(t),reg=path.join(dir,'components'),a=path.join(dir,'a'),b=path.join(dir,'b');
  for (const d of [reg,path.join(a,'studio'),path.join(b,'studio')]) fs.mkdirSync(d,{recursive:true});
  const env={...process.env,RUYI_HOME:dir,RUYI_TOOLBOX_HOME:dir};
  const file=path.join(reg,'kimodo.json'),dest=path.join(b,'studio/take');
  fs.writeFileSync(file,'{"version":"old"}');
  fs.writeFileSync(path.join(a,'studio/take'),'source');
  const tool=require.resolve('../../ruyi-workbench/tools/motion-studio');
  const check=require('node:child_process').spawnSync(process.execPath,['-e',
    'const [tool,a,b]=process.argv.slice(1), helper=require(tool);'+
    'helper.switchComponents([{id:"kimodo",version:"new"}],helper.plan(a,b),()=>{throw Error("health check")})',tool,a,b],{env,encoding:'utf8'});
  assert.match(check.stderr,/Error: health check/);
  assert.equal(fs.existsSync(dest),false);
  assert.equal(fs.readFileSync(file,'utf8'),'{"version":"old"}');
  fs.writeFileSync(dest,'different');
  assert.throws(()=>require(tool).plan(a,b),/同名/);
  assert.equal(fs.readFileSync(dest,'utf8'),'different');
});
test('measured project geometry is converted from centimetres, missing measurements fail closed',()=>{
  const {adapt}=require('../../ruyi-workbench/tools/motion-studio');
  const request={poses:[{frame:16,leftHand:{space:'door'}}],objects:[{name:'door'}],
    obstacles:['door-leaf','sill','seat'].map(name=>({name}))};
  const box={min:[0,0,0],max:[12,15,100]};
  const input={axes:'motion-y-up',unit:'cm',skeleton:'sample',characterScale:1,seat:box,sill:box,door:box,hinge:[0,0,80]};
  assert.throws(()=>adapt(request,input));
  const draft=adapt(request,{...input,handles:{16:[100,0,0]}});
  assert.equal(draft.reviewRequired,true);
  assert.deepEqual(draft.request.poses[0].leftHand.position,[1,0,0]);
  assert.deepEqual(draft.request.objects[0].origin,[0,0,.8]);
});
