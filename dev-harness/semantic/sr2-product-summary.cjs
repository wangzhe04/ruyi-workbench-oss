const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {sr2Accepted}=require('../lib/semantic-release-gates.cjs');
const assert = require('node:assert/strict');
const {corpusHash} = require('./sr2-full-corpus.cjs');
const dir=process.argv[2];
const load=name=>JSON.parse(fs.readFileSync(path.join(dir,name)));
const q = load('quality-once.json');
const full = q.mode === 'quality-full';
const performanceFile = full ? 'hot.json' : 'performance.json';
const p = load(performanceFile);
const sustained = full ? null : load('sustained.json');
const recovery = full ? null : load('sustained-retry.json');
assert.ok(q.completed && p.completed && p.samples.length === 20);
assert.equal(q.samples.length, full ? 224 : 268);
if (full) {
  assert.equal(q.fixtureSha256, corpusHash);
  const freeze = load('freeze.json');
  assert.equal(q.freezeSha256, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,'freeze.json'))).digest('hex'));
  assert.equal(p.mode, 'hot');
  assert.equal(p.availableCpus, 2);
  assert.equal(p.freezeSha256, q.freezeSha256);
  for (const run of [p,q]) {
    assert.equal(run.serverSha256, freeze.serverSha256);
    assert.equal(run.model, freeze.model);
    assert.equal(run.encryptedSource, true);
    assert.equal(run.privacy, 'enhanced');
  }
  assert.ok(q.samples.every(row => /^[a-f0-9]{64}$/.test(row.querySha256)));
  assert.equal(new Set(q.samples.map(row => row.querySha256)).size, 224);
  for (const [name,count] of Object.entries({'zh-zh':32,'en-zh':32,'zh-en':32,'en-en':32,'negative-ood':96})) {
    assert.equal(q.samples.filter(row => row.group === name).length,count);
  }
} else {
  assert.ok(sustained.completed && recovery.completed && recovery.samples.length === 20 && sustained.samples.length === 20);
}
function group(xs){
 const n=xs.length, hits=xs.filter(x=>x.rank>0).length;
 return {n,hits,recallAt5:hits/n,mrr:xs.reduce((s,x)=>s+(x.rank>0?1/x.rank:0),0)/n,anyResult:xs.filter(x=>x.hits>0).length,errors:xs.filter(x=>x.error).length,complete:xs.filter(x=>x.coverage==='complete').length};
}
const groups=Object.fromEntries([...new Set(q.samples.map(x=>x.group))].map(k=>[k,group(q.samples.filter(x=>x.group===k))]));
const pos=group(q.samples.filter(x=>x.kind==='positive')), ood=groups['negative-ood'];
function perf(x){
 const s=x.samples,enc=s.filter(r=>r.encodeMs?.length===1).map(r=>r.encodeMs[0]);
 const percentile=xs=>xs.length?xs.slice().sort((a,b)=>a-b)[Math.ceil(xs.length*.95)-1]:null;
 return {fragments:Math.min(...s.map(r=>r.fragments||0)),complete:s.filter(r=>r.coverage==='complete').length,errors:s.filter(r=>r.error).length,availableEncodes:enc.length,totalP95:percentile(s.map(r=>r.ms).filter(Number.isFinite)),encodeP95:percentile(enc),cachedRange:[Math.min(...s.map(r=>r.cached||0)),Math.max(...s.map(r=>r.cached||0))],prewarmMs:x.prewarmMs,indexBuildMs:x.indexBuildMs,coldReadyMs:x.coldReadyMs};
}
const details=perf(p);
const receipt={schema:1,kind:'semantic-sr2-acceptance',realModel:true,encryptedSource:true,frozenBeforeEvaluation:true,fixtureSha256:q.fixtureSha256,quality:{noAnswerCount:ood.n,chineseRecallAt5:groups['zh-zh'].recallAt5,zhEnRecallAt5:groups['zh-en'].recallAt5,enZhRecallAt5:groups['en-zh'].recallAt5,mrr:pos.mrr,noAnswerFalsePositiveRate:ood.errors?null:ood.anyResult/ood.n,completeCoverage:q.samples.every(r=>r.coverage==='complete')},performance:{fragments:details.fragments,warmSamplesMs:p.samples.map(r=>r.ms??null),warmQueryEncodeSamplesMs:p.samples.map(r=>r.encodeMs?.length===1?r.encodeMs[0]:null),completeCoverage:details.complete===20,includesSourceAndPrivacy:true,coldReadyMs:p.coldReadyMs,indexBuildMs:p.indexBuildMs,prewarmMs:p.prewarmMs},rawEvidence:(full ? ['freeze.json','quality-once.json',performanceFile] : ['quality.json','quality-once.json','performance.json','sustained.json','sustained-recovery.json','sustained-retry.json','freeze.json','execution-amendment.json']).map(n=>({path:path.relative(path.resolve(__dirname,'../..'),path.resolve(dir,n)).split(path.sep).join('/'),sha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(dir,n))).digest('hex')}))};
const summary={passed:sr2Accepted(receipt),groups,positive:pos,qualityComplete:q.samples.filter(r=>r.coverage==='complete').length,qualityErrors:q.samples.filter(r=>r.error).length,initial:details,...(full ? {byCategory:Object.fromEntries([...new Set(q.samples.map(row=>row.category))].map(name => [name,group(q.samples.filter(row=>row.category===name))]))} : {sustained:perf(sustained),sustainedRecovery:perf(recovery)})};
for(const [file,obj] of [['acceptance.json',receipt],['summary.json',summary]]) fs.writeFileSync(path.join(dir,file),JSON.stringify(obj,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(summary));
